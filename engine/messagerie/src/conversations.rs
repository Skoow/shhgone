//! Conversations à deux sur les boîtes, sous la forme du transport : des [`Evenement`]s entrent par
//! [`Conversations::traiter`], des [`Action`]s sortent. Cette machine tient le [`Transport`], l'état gardé et les
//! conversations MLS du salon (dont l'aléa est celui d'OpenMLS : les identifiants et les trames ne sont pas
//! reproductibles).
//!
//! Une opération à la fois par boîte, dans l'ordre ; changement de l'état MLS, puis état gardé
//! rangé d'un bloc ([`Action::Ranger`], réponse [`Evenement::Range`]), puis seulement dépôt
//! (« gardé avant envoyé ») ; une opération ratée oublie la conversation en mémoire, relue de
//! l'état rangé à la suivante. Étapes du transport répondues ici ; message envoyé, profil dû,
//! Commit de soi après une heure si des messages sont passés, copies en clair effacées à
//! l'échéance, [`Conversations::remise`].
//!
//! Point de reprise posé après chaque Commit fusionné, et après un rattrapage tant que le
//! serveur ne l'a pas pris. Retour par le point (`S_conv` du coffre
//! privé, [`Ouverture::coffre`]) d'une conversation acceptée sans état lisible, après un trou,
//! un Commit manqué, ou reprise par un autre appareil du compte pendant notre absence : le
//! retour tient la file de sa boîte (seuls passent l'effacement des copies en clair et le retrait
//! d'un envoi accusé ou refusé), au plus 7 jours
//! après le premier échec gardé ou jusqu'à trois « boîte inconnue » de suite, puis la
//! conversation est gardée `perdue`. Au retour de l'autre, nos messages de l'époque quittée
//! sont rechiffrés et renvoyés.
//!
//! **Groupes** (`conversations/groupes.rs`) : même boîte, même état gardé, même retour par le point ;
//! `ik` est alors l'identifiant du groupe.
//!
//! Le rangement est chiffré par l'app (trousseau du système) : elle écrit les octets de
//! [`Action::Ranger`] seulement si la version gardée est encore `version`, sinon répond
//! `Conflit`.
//!
//! **Canaux** : tenus par [`crate::canaux`], sur la même connexion ; `ik` est alors l'identifiant du canal.
mod groupes;
pub mod liens;

use self::groupes::{Succession, depart, pas_dus, periode};
use crate::canaux::{self, Canaux, Moi, Sortie};
use crate::fil::SEPT_JOURS;
use crate::garde::{
    Blocage, Conv, Depart, Envoi, EtatEnvoi, Garde, Groupe, PreuveCanal, Secret, echeance,
};
use crate::protocole::{self, Code, Id, IdBoite, Jeton, Place};
use crate::regles::Ik;
use crate::relais::Relais;
use crate::transport::{
    self, Contexte, Etape, Issue, Raison, Resultat, Signal, SurFichier, Transport, VOLATILES_MAX,
};
use serde_json::{Value, json};
use shhdrop_core::kdf::sha256;
use shhdrop_salon::{
    Age, CleIdentite, Conversation, EN_TETE4_CONTROLE, EnTete4, Enveloppe, EnveloppeConv, Error,
    GesteGroupe, IdentiteCompte, Message, MessageConv, Minuteur, Parle, Recu, Regle, cles_boite,
    decoder, decoder_conv, effacer_json, encoder, encoder_conv, entrer_groupe, id_groupe, lire_age,
    lire_entree_signee, nouvel_id, revenir,
};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use zeroize::Zeroizing;

/// Code du minuteur « 1 heure ».
const UNE_HEURE: u8 = 3;
const HEURE: u64 = 3_600_000;
/// En ms.
const JOUR: u64 = 24 * HEURE;
const TIC: u64 = 60_000;
const ATTENTE_MIN: u64 = 1000;
const ATTENTE_MAX: u64 = 60_000;
const ATTENTE_RETOUR: u64 = HEURE;
/// Durée d'un retour par le point, depuis son premier échec gardé : le temps que l'autre rouvre
/// son app, qui pose le point manquant.
const RETOUR_MAX: u64 = 7 * JOUR;
/// « Boîte inconnue » de suite avant de tenir la conversation pour perdue.
const INCONNUES: u8 = 3;
/// Âge auquel une demande jamais acceptée est abandonnée.
pub const ABANDON_DEMANDE: u64 = 29 * 24 * HEURE;
/// Essais de la création de la boîte, puis du dépôt de la demande, sur coupure ou limite.
const ESSAIS: u32 = 5;
/// Écritures de l'état ratées de suite (hors `Conflit`) avant l'arrêt `Stockage`.
const ECHECS: u32 = 3;
/// Trames d'un dépôt, au plus (serveur).
const TRAMES_DEPOT: usize = 16;
/// Enveloppes reçues retenues par conversation (doublons d'un retour).
const VUS: usize = 1000;
/// Envois expirés retenus par conversation.
const EXPIRES: usize = 100;
/// Une sonnerie dure 30 s et attend 20 s au plus avant de partir : plus vieille, elle a été retenue.
const SONNERIE_VIEILLE: u64 = 60_000;
/// Minuteurs proposés à l'envoi : Dès lu, 1 h, 1 jour, 7 jours.
pub const MINUTEURS_ENVOI: [u8; 4] = [1, 3, 4, 5];

/// Ce que l'appelant fournit à chaque événement.
pub struct Cx {
    /// Horloge monotone (ms) : réveils, reconnexion.
    pub t: u64,
    /// Heure du serveur (ms depuis 1970), tenue par [`crate::app::App`] : jamais celle du téléphone.
    pub maintenant: u64,
    /// Tirage neuf du générateur du système (délai de reconnexion).
    pub alea: u16,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Statut {
    Ouverte,
    /// L'état gardé appartient à un autre.
    Conflit,
    /// Un autre appareil du compte a repris une conversation : rouvrir ici la reprend.
    AutreAppareil,
    /// État impossible à ranger, trois fois de suite.
    Stockage,
    Fermee,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Erreur {
    Arretee(Statut),
    /// Un enregistrement est celui d'un autre compte : tout effacer, puis rouvrir sans rien.
    AutreCompte,
    ConversationInconnue,
    Perdue,
    /// Point de reprise attendu (jusqu'à 7 jours) : rien n'est gardé, à redemander.
    RetourEnCours,
    NonAcceptee,
    MinuteurRefuse,
    /// Rangement refusé ou raté.
    Rangement,
    /// Écriture du coffre privé ratée.
    Coffre,
    /// Coffre privé plein : effacer des contacts d'abord.
    CoffrePlein,
    /// Création de la boîte ou dépôt de la demande : réseau coupé, cinq fois.
    Reseau,
    /// Création de la boîte ou dépôt de la demande refusés (pas de jeton compris) ; relais
    /// refusé.
    Refuse,
    /// Jeton refusé par le serveur à la création de la boîte ou d'un fichier.
    Jeton,
    /// Message d'appel qui ne peut pas partir maintenant (hors ligne, rattrapage, retour) :
    /// l'app réessaie.
    PasMaintenant,
    /// Le serveur n'a pas, ou plus, ce fichier pour nous.
    FichierAbsent,
    /// Pas de place au serveur, ou un autre gros fichier y attend déjà dans cette conversation.
    FichierPlein,
    /// Il manque ce nombre de jetons d'espace : les contacts refont l'envoi avec eux.
    EspaceManque(u8),
    /// Lien de canal ou de groupe retiré, remplacé ou fini ; demande d'entrée qui n'attend plus.
    LienInconnu,
    /// Le canal ou le groupe a tous ses membres, ou trop de demandes attendent dans ce canal.
    CanalPlein,
    /// Trop de demandes attendent dans ce groupe : réessayer plus tard.
    TropDeDemandes,
    /// [`shhdrop_salon::LIENS_MAX`] liens de groupe déjà posés.
    TropDeLiens,
    DejaMembre,
    /// Geste réservé aux administrateurs.
    NonAdministrateur,
    /// Le dernier administrateur en nomme un autre avant de partir, ou ferme le canal.
    DernierAdministrateur,
    Moteur(Error),
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Remise {
    Envoi,
    Depose,
    PasEncoreRemis,
    /// Dépôt refusé par le serveur, ou envoi gardé d'une boîte refusée à l'abonnement.
    RefuseBoite,
    RefuseTrame,
    BoiteSuspendue,
    /// Minuteur fini avant la remise.
    Expire,
    Perdue,
}

pub struct Enregistrement {
    pub boite: IdBoite,
    pub version: u64,
    /// Octets déchiffrés par l'app.
    pub octets: Secret,
}

pub struct Ouverture {
    /// Identité d'appareil (celle de nos feuilles).
    pub identite: IdentiteCompte,
    /// Signe « on s'est parlé » à qui nous acceptons ; aucune : compte en cours de suppression.
    pub cle: Option<CleIdentite>,
    /// Dit à qui nous acceptons.
    pub age: Option<Age>,
    /// Pseudo du compte, dit dans les groupes.
    pub pseudo: String,
    /// Empreinte du compte, écrite dans chaque enregistrement (`c`).
    pub compte: String,
    pub enregistrements: Vec<Enregistrement>,
    /// Conversations du coffre privé.
    pub coffre: Vec<AuCoffre>,
    /// Canaux du coffre privé.
    pub canaux: Vec<canaux::AuCoffre>,
    /// `blocages` de l'enregistrement de l'appareil.
    pub blocages: Vec<Blocage>,
}

pub struct AuCoffre {
    pub ik: Ik,
    pub s_conv: Zeroizing<[u8; 32]>,
    /// L'autre est un contact (conversation acceptée) ; sinon : demande en cours.
    pub contact: bool,
}

/// Écriture du coffre privé demandée à l'app.
#[derive(Clone)]
pub enum Coffre {
    /// Demande faite : `S_conv` de sa conversation, à la place de celui du même `ik`.
    Conversation {
        ik: Ik,
        s_conv: Zeroizing<[u8; 32]>,
    },
    /// Demande ratée ou abandonnée : `S_conv` retiré s'il est encore celui-là.
    Retirer {
        ik: Ik,
        s_conv: Zeroizing<[u8; 32]>,
    },
    /// Acceptation vue chez celui qui a demandé : contact et `S_conv`, d'une seule écriture.
    Contact {
        ik: Ik,
        pseudo: String,
        jetable: bool,
        hors: bool,
        verifie: bool,
        s_conv: Zeroizing<[u8; 32]>,
        /// Signée par lui, vérifiée : de quoi le signaler.
        parle: Parle,
        /// De création de son identité, attesté.
        mois: Option<u32>,
    },
    /// L'autre a fermé la boîte : mention « Tu as été bloqué » à garder pour `ik`, et ce `S_conv`
    /// retiré s'il y est encore.
    Bloque {
        ik: Ik,
        s_conv: Option<Zeroizing<[u8; 32]>>,
    },
    /// La boîte n'existe plus, sans annonce de fermeture (purgée) : ce `S_conv` retiré s'il y est
    /// encore, aucune mention.
    Terminee {
        ik: Ik,
        s_conv: Option<Zeroizing<[u8; 32]>>,
    },
    /// Nous bloquons `ik` : ajoutée aux bloqués, contact retiré, et ce `S_conv` retiré s'il y est
    /// encore (plus de retour par le point) ; `nom` : nom affiché donné à
    /// [`Evenement::Bloquer`] (vide après un arrêt de l'app).
    Bloquer {
        ik: Ik,
        s_conv: Option<Zeroizing<[u8; 32]>>,
        nom: String,
    },
    /// À la place du même canal, sauf s'il porte un secret des administrateurs plus récent.
    Canal(canaux::AuCoffre),
    RetirerCanal {
        id: Ik,
    },
}

/// Issue du dépôt de la demande à l'annuaire, fait par l'app.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Depot {
    Ok,
    /// Coupure : la demande est peut-être arrivée.
    Reseau,
    Limite,
    Refus,
}

/// Demande envoyée : pas encore acceptée, ou abandonnée depuis l'ouverture (son état est effacé).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Sortante {
    /// Déposée, ou en train de l'être.
    EnAttente,
    /// Dépôt jamais confirmé (réseau coupé, app tuée) : à redemander, la nouvelle la remplace.
    /// Peut-être arrivée quand même : son acceptation compte toujours.
    PasEnvoyee,
    Abandonnee,
}

pub enum Evenement {
    Ouverte {
        connexion: u64,
    },
    Recu {
        connexion: u64,
        octets: Vec<u8>,
    },
    Fermee {
        connexion: u64,
        code: u16,
    },
    /// L'heure d'un [`Action::Reveiller`] est passée.
    Heure,
    ReseauRevenu,
    ArrierePlan,
    PremierPlan,
    /// Réponse à [`Action::Ranger`].
    Range {
        ecriture: u64,
        issue: Issue,
    },
    /// Réponse à [`Action::Message`] : faux, rien n'est rangé et la trame sera relue.
    Remis {
        remise: u64,
        ok: bool,
    },
    /// Conversation acceptée (`S_conv` déjà au coffre avec le contact) : gardée avec le profil dû (et avant lui
    /// `entree`, notre entrée d'annuaire signée, si l'autre a scanné notre QR), abonnée, profil déposé, puis mise à
    /// jour ; son `S_conv` est retenu comme ceux de [`Ouverture::coffre`].
    Rejoindre {
        demande: u64,
        conversation: Box<Conversation>,
        entree: Option<Vec<u8>>,
    },
    /// Conversation créée pour une demande (`pseudo` : celui de la recherche, vide par un QR ; `qr` : QR de l'autre
    /// scanné, `annuaire` : clé qui signe l'entrée qu'il enverra). `S_conv` au coffre ([`Action::Coffre`]),
    /// conversation gardée « pas encore acceptée », boîte créée contre un jeton ([`Action::Jeton`]), demande déposée
    /// ([`Action::DeposerDemande`]), puis abonnée, point posé. Coupure ou limite : création et dépôt refaits, cinq fois
    /// au plus. Refus sans dépôt peut-être arrivé : `S_conv` retiré du coffre ; dépôt peut-être arrivé : gardé, la
    /// demande reste en cours.
    Creer {
        demande: u64,
        conversation: Box<Conversation>,
        qr: bool,
        pseudo: String,
        jetable: bool,
        hors: bool,
        annuaire: Option<[u8; 32]>,
    },
    /// Groupe neuf dont nous sommes le seul membre et l'administrateur, créé comme une demande :
    /// `S_conv` au coffre, état gardé, boîte contre un jeton, point. Fin : [`Action::Reponse`],
    /// après [`Action::Rentre`] qui porte son identifiant.
    CreerGroupe {
        demande: u64,
        nom: String,
    },
    /// Entrer dans le groupe où nous invite un message [`MessageConv::Groupe`]. Répondu dès que
    /// c'est gardé ; entrés pour de bon à [`Action::Rentre`], ou [`Action::Terminee`] : plus invités.
    EntrerGroupe {
        demande: u64,
        s_conv: Zeroizing<[u8; 32]>,
        /// Jeton d'accès de l'invitation.
        acces: Jeton,
    },
    /// Gestes d'administrateur, d'un seul Commit ; gardés et refaits jusqu'à ce qu'il passe. Un
    /// compte invité reçoit l'invitation dans notre discussion à deux, qui doit exister (redite
    /// s'il est déjà invité). Sans administrer : chaque [`GesteGroupe::Inviter`] devient une proposition au
    /// compte ; son accord le présente aux administrateurs, et l'invitation part une fois l'un d'eux d'accord.
    Gerer {
        demande: u64,
        ik: Ik,
        gestes: Vec<GesteGroupe>,
    },
    /// Quitter le groupe `ik`. Dernier administrateur : le plus ancien membre présent le devient
    /// d'abord. Seul membre : la boîte est fermée. Fin : [`Action::Terminee`].
    QuitterGroupe {
        demande: u64,
        ik: Ik,
    },
    /// Réponse à [`Action::Coffre`].
    CoffreEcrit {
        ecriture: u64,
        /// Ratée : [`Erreur::CoffrePlein`] ou [`Erreur::Coffre`].
        resultat: Result<(), Erreur>,
    },
    /// Le coffre privé a changé hors de la messagerie (autre appareil, contact retiré) : ses
    /// conversations, toutes.
    CoffreChange {
        coffre: Vec<AuCoffre>,
        canaux: Vec<canaux::AuCoffre>,
    },
    /// Réponse à [`Action::Jeton`] : un jeton `demande` neuf, ou aucun.
    Jeton {
        demande: u64,
        jeton: Option<Vec<u8>>,
    },
    /// Réponse à [`Action::DeposerDemande`].
    DemandeDeposee {
        demande: u64,
        issue: Depot,
    },
    /// Bloquer `ik` : boîte gardée dans `blocages` ([`Action::Blocages`]), coffre écrit
    /// ([`Coffre::Bloquer`]), conversation effacée ici, boîte fermée au serveur, rejoué à chaque
    /// ouverture jusqu'à sa réponse. Répondu dès que c'est gardé et effacé. `nom` : nom affiché
    /// de l'autre, pour la page « Personnes bloquées ».
    Bloquer {
        demande: u64,
        ik: Ik,
        nom: String,
    },
    /// Demande reçue bloquée, sa conversation jamais rejointe : sa boîte, et toute autre gardée
    /// avec ce compte, sont fermées. Réservé à [`crate::contacts`].
    BloquerDemande {
        demande: u64,
        conversation: Box<Conversation>,
    },
    /// Photo du profil en petit, ou aucune ([`shhdrop_salon::vignette_valide`]) : déposée à chaque
    /// contact qui n'a pas celle-ci, maintenant ou à l'entretien (D42-253).
    Vignette(Option<Vec<u8>>),
    /// Réponse à [`Action::Blocages`].
    BlocagesRanges {
        ecriture: u64,
        ok: bool,
    },
    /// Message d'appel (un des `Message::Appel*`) pour le contact `ik` : trame volatile, perdue
    /// si l'autre n'écoute pas ([`Erreur::PasMaintenant`] s'il ne peut pas partir) ; le dernier mot
    /// (`AppelFin`, `AppelRefus`) est déposé comme un message.
    SignalerAppel {
        demande: u64,
        ik: Ik,
        message: Box<Message>,
    },
    /// Identifiants du relais pour un appel avec `ik`, rendus par [`Action::Relais`].
    Relais {
        demande: u64,
        ik: Ik,
    },
    /// Fichier d'un message échangé avec `ik` ; fin par [`Action::Fichier`].
    Fichier {
        demande: u64,
        ik: Ik,
        fichier: Id,
        quoi: SurFichier,
        /// Jetons d'espace, mis par les contacts pour [`SurFichier::Creer`].
        jetons: Vec<Vec<u8>>,
    },
    /// Message (enveloppe du salon) pour `ik`, minuteur de [`MINUTEURS_ENVOI`] ; retenu pendant
    /// un retour.
    Ecrire {
        demande: u64,
        ik: Ik,
        donnees: Secret,
        minuteur: u8,
        /// Envoi à vider du serveur s'il y attend encore.
        retire: Option<Id>,
    },
    /// Messages `ids` (identifiants d'enveloppe) supprimés ou, avec `par`, modifiés : leurs copies
    /// en clair, leurs modifications et leurs réactions quittent la boîte d'envoi et les messages
    /// gardés pour un renvoi ; ce qui n'était pas déposé ne part plus. `par` : l'enveloppe qui
    /// prend la place de la copie (un renvoi porte le texte modifié). Une copie déjà échue n'est
    /// plus reconnaissable : ses trames partent.
    Oublier {
        demande: u64,
        ik: Ik,
        ids: Vec<Id>,
        par: Option<Secret>,
    },
    Canal(canaux::Evenement),
    Lien(liens::Evenement),
    Fermer,
}

pub enum Action {
    Connecter {
        connexion: u64,
    },
    Fermer {
        connexion: u64,
    },
    Envoyer {
        connexion: u64,
        octets: Vec<u8>,
    },
    /// Envoyer [`Evenement::Heure`] à `a` (horloge monotone) ; remplace le réveil demandé avant.
    Reveiller {
        a: u64,
    },
    /// Écrire `octets` (à chiffrer) pour `boite` si sa version gardée est `version`, puis
    /// répondre [`Evenement::Range`] ; la version suivante est `version + 1`. `fin` : première
    /// échéance de ses copies en clair (ms, heure du serveur), gardée à côté pour
    /// [`crate::hors_ligne::copies`].
    Ranger {
        ecriture: u64,
        boite: IdBoite,
        octets: Secret,
        version: u64,
        fin: Option<u64>,
    },
    /// Message de l'autre, à remettre avant que son curseur soit rangé : remis au moins une
    /// fois ; l'app écarte un doublon par l'`id` de l'enveloppe.
    Message {
        remise: u64,
        ik: Ik,
        /// Membre du groupe `ik` qui écrit ; `None` : à deux.
        auteur: Option<Ik>,
        donnees: Secret,
        minuteur: u8,
        /// D'un canal : de quoi la signaler.
        preuve: Option<PreuveCanal>,
    },
    /// Membres, rôles, nom ou minuteur du groupe `ik` : à relire ([`Conversations::fiche`]).
    Groupe {
        ik: Ik,
    },
    /// L'autre a repris la conversation par le point, peut-être d'un autre téléphone (D42-199) :
    /// comme [`Action::Message`], à garder avant de répondre [`Evenement::Remis`].
    Revenu {
        remise: u64,
        ik: Ik,
    },
    /// Nous avons repris la conversation par le point.
    Rentre {
        ik: Ik,
    },
    /// Revenus dans un groupe qui avançait sans nous : des messages, de nous ou des autres, se sont
    /// peut-être perdus.
    Manque {
        ik: Ik,
    },
    /// Effacer l'enregistrement de `boite`, puis répondre [`Evenement::Range`].
    Effacer {
        ecriture: u64,
        boite: IdBoite,
    },
    /// Écrire le coffre privé, puis répondre [`Evenement::CoffreEcrit`].
    Coffre {
        ecriture: u64,
        quoi: Coffre,
    },
    /// Écrire `blocages` dans l'enregistrement de l'appareil, puis répondre
    /// [`Evenement::BlocagesRanges`].
    Blocages {
        ecriture: u64,
        blocages: Vec<Blocage>,
    },
    /// Message d'appel reçu du contact `ik`. `tard` : sonnerie écrite il y a plus de
    /// [`SONNERIE_VIEILLE`] (retenue par le serveur), à dire sans sonner.
    Appel {
        ik: Ik,
        message: Box<Message>,
        tard: bool,
    },
    /// Réponse à [`Evenement::Relais`] (`credential` : secret de courte durée).
    Relais {
        demande: u64,
        resultat: Result<Relais, Erreur>,
    },
    /// Réponse à [`Evenement::Fichier`] ; rien pour [`SurFichier::Finir`].
    Fichier {
        demande: u64,
        resultat: Result<Option<Place>, Erreur>,
    },
    /// Donner un jeton `demande` neuf par [`Evenement::Jeton`].
    Jeton {
        demande: u64,
    },
    /// Déposer la demande à l'annuaire, puis répondre [`Evenement::DemandeDeposee`].
    DeposerDemande {
        demande: u64,
    },
    /// Fin d'un [`Evenement::Rejoindre`] ou d'un [`Evenement::Creer`] (`Ok(None)`), ou d'un
    /// [`Evenement::Ecrire`] (l'`id` de l'envoi, gardé avant d'être déposé).
    Reponse {
        demande: u64,
        resultat: Result<Option<Id>, Erreur>,
    },
    /// Réponse à [`canaux::Evenement::OuvrirLien`] ou [`liens::Evenement::Ouvrir`] : identifiant et nom.
    AccueilCanal {
        demande: u64,
        resultat: Result<(Ik, String), Erreur>,
    },
    /// Réponse à [`liens::Evenement::Poser`] : le secret du lien.
    LienGroupe {
        demande: u64,
        resultat: Result<Zeroizing<[u8; 16]>, Erreur>,
    },
    Signaler(Signal),
    /// La conversation avec `ik` est effacée parce que sa boîte n'existe plus, sans annonce de
    /// fermeture, ou que l'autre identité a pris fin : « Conversation terminée », rien ne dit s'il
    /// y a eu blocage. Compte de l'autre supprimé (`adieu`) : de même, mais mes messages y restent
    /// lisibles.
    Terminee {
        ik: Ik,
    },
    Statut(Statut),
}

/// Ce qui reste à dire d'une conversation dont l'état est effacé.
pub struct Adieu {
    pub id: Id,
    pub ecriture: Jeton,
    /// Notre jeton dans un groupe ou un canal.
    pub membre: Option<Jeton>,
    pub quoi: DernierMot,
}

pub enum DernierMot {
    /// Scellé d'avance : message `fin`, `adieu` ou `depart`, ou Commit qui nomme notre remplaçant.
    Trames(Vec<Vec<u8>>),
    /// Liste d'un groupe, avec ce remplaçant.
    Liste {
        epoque: u64,
        membres: Vec<(Jeton, bool)>,
    },
    /// Groupe où nous étions seuls, canal dont nous étions le seul administrateur.
    Fermer,
    /// Corps du départ.
    QuitterCanal(Vec<u8>),
}

/// Par qui une conversation finit.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Par {
    /// Nous bloquons.
    Nous,
    /// L'autre a fermé la boîte (« Tu as été bloqué »).
    Autre,
    /// Boîte disparue sans annonce, message `fin` ou `adieu` (« Conversation terminée »).
    Purge,
}

enum Sorte {
    /// Conversation neuve à garder, puis ces pas.
    Garder(Box<Conv>, VecDeque<Pas>),
    /// Demande jamais acceptée échue (`inconnue` : sa boîte, à tout âge) ; `signale` : montrée
    /// abandonnée, si une autre conversation ne l'a pas remplacée.
    Abandonner {
        inconnue: bool,
        signale: bool,
    },
    /// État changé en mémoire, à ranger : point pris par le serveur (ou refusé), demande déposée.
    Regarder,
    /// Conversation finie : effacée.
    Finir(Par),
    /// Conversation en double ([`Conversations::en_double`]) : quittée, puis effacée.
    Dedoubler,
    /// Photo du profil due à l'autre.
    Vignette,
    Appel(Secret),
    Volatile(Vec<u8>),
    Profil,
    Ecrire {
        donnees: Secret,
        minuteur: u8,
        /// Envoi à vider du serveur s'il y attend encore.
        retire: Option<Id>,
    },
    Oublier {
        ids: Vec<Id>,
        par: Option<Secret>,
    },
    MettreAJour,
    Gerer(Vec<GesteGroupe>),
    /// Accepter la demande de cette ligne, avec sa réponse.
    Admettre(GesteGroupe, Jeton, Vec<u8>),
    Partir,
    /// Groupe à garder, `S_conv` au coffre d'abord.
    Entrer(Box<Conv>, Zeroizing<[u8; 32]>),
    Retirer {
        id: Id,
        refus: Option<Raison>,
    },
    Recevoir {
        rang: u64,
        trame: Vec<u8>,
    },
    Relire,
    AJour,
    Trou,
    /// Le serveur a déjà le point d'un autre pour notre époque : peut-être une autre copie du groupe.
    Verifier,
    /// Conversation acceptée sans état lisible ici.
    Retour(Ik),
    Purger,
}

#[derive(Clone, Copy)]
enum Fin {
    Rien,
    Reponse(u64),
    Etape(u64),
    Creation(u64),
    Bloquer(u64),
    /// Entrés par un lien : notre demande s'efface.
    Entree(IdBoite),
    /// Lien de groupe créé, à rendre à l'app.
    Lien(u64),
}

struct Op {
    sorte: Sorte,
    fin: Fin,
}

/// Ce qui reste à faire d'une opération une fois son état rangé.
enum Pas {
    Abonner,
    Profil,
    Deposer(Id),
    MettreAJour,
    Point,
    /// Gestes d'administrateur pas encore faits.
    Gerer,
    /// Départ du groupe, là où il en est.
    Partir,
    Lecteurs,
    /// Accueil du lien, à poser.
    Lien,
    /// Réponses aux demandes acceptées.
    Reponses,
    /// Invitation au groupe de cette boîte, pour ce compte.
    Inviter(Ik),
    /// Lui proposer d'entrer, sans administrer.
    Proposer(Ik),
    /// L'autre est d'accord : le présenter aux administrateurs du groupe de cette boîte.
    Presenter(IdBoite),
    /// Dire [`Action::Groupe`].
    Fiche,
    /// Dire [`Action::Rentre`] : la conversation reprise est rangée.
    Rentre,
    /// Dire [`Action::Manque`].
    Manque,
    /// Premier échec du retour gardé : borne jugée, puis attente.
    Retour,
    /// Conversation perdue : libérée, point et transport arrêtés.
    Lacher,
    /// Dire [`Action::Terminee`].
    Terminee,
    Volatil(Vec<u8>),
    /// Vrai : sonnerie trop vieille.
    Appel(Box<Message>, bool),
}

enum Attente {
    Remise(u64),
    Coffre(u64),
    Rangement(u64),
}

/// À faire avant de ranger : message à remettre, ou coffre à écrire.
enum Avant {
    Message(Ik, Option<Ik>, Secret, u8),
    Revenu(Ik),
    Coffre(Coffre),
    /// Remis, puis le coffre écrit.
    Dernier(Ik, Secret, Coffre),
}

enum Etat {
    Coffre(u64),
    Rangement,
    Jeton,
    Boite(Id),
    Depot,
    /// Nouvel essai à cette heure : du dépôt, sinon de la création.
    Sommeil(u64, bool),
}

/// Demande en cours de création.
struct Creation {
    boite: IdBoite,
    ik: Ik,
    s_conv: Zeroizing<[u8; 32]>,
    c: Box<Conversation>,
    g: Option<Box<Conv>>,
    ecriture: Jeton,
    lecture: Jeton,
    essai: u32,
    attente: u64,
    /// Un dépôt est peut-être arrivé.
    ambigu: bool,
    etat: Etat,
}

/// Opération lancée.
enum Lance {
    Rien,
    /// État à ranger, ce qui se fait avant, et ce qui suit le rangement.
    Ranger(Box<Conv>, Option<Avant>, VecDeque<Pas>),
    /// Enregistrement à effacer, après ce retrait du coffre.
    Effacer(Box<Conv>, Option<Coffre>, bool),
    /// Point d'une époque après `apres` à lire ; `curseur` : rang déjà traité.
    Retour {
        ik: Ik,
        apres: Option<u64>,
        curseur: Option<u64>,
        doute: Option<u64>,
    },
}

type Reponse = Result<Resultat, transport::Erreur>;

enum Phase {
    Lecture(Id),
    Creation(Id, Box<Conversation>, Vec<u8>),
    /// Réponses reçues, traitées dès qu'aucun rangement n'est en cours pour la boîte.
    Lu(Reponse),
    Cree(Box<Conversation>, Vec<u8>, Reponse),
    Rangement,
    Sommeil(u64),
}

struct Retour {
    ik: Ik,
    s_conv: Zeroizing<[u8; 32]>,
    ecriture: Jeton,
    /// Notre jeton dans un groupe ; `None` : à deux.
    membre: Option<Jeton>,
    /// Morceaux du point déjà lus.
    morceaux: Vec<Vec<u8>>,
    apres: Option<u64>,
    /// Époque d'un point de groupe illisible : un administrateur peut le remplacer par une plus basse.
    illisible: Option<u64>,
    curseur: Option<u64>,
    /// Nous sommes peut-être dans une copie à part du groupe : seul un point d'une autre copie, de cette époque au plus,
    /// nous fait revenir.
    doute: Option<u64>,
    fin: Fin,
    attente: u64,
    /// De suite ; pour un groupe, aussi les points qui ne nous admettent pas.
    inconnues: u8,
    /// Premier échec gardé (heure du serveur).
    debut: Option<u64>,
    /// A déjà attendu : [`Evenement::Ecrire`] est refusé jusqu'à la fin du retour.
    endormi: bool,
    phase: Phase,
}

/// Boîte à recréer dans une base neuve du serveur.
enum Recreation {
    /// Numéro de [`Action::Jeton`].
    Jeton(u64),
    Boite(Id),
    Sommeil(u64),
}

enum Pose {
    /// Et les morceaux qui suivent.
    Demande(Id, VecDeque<Vec<u8>>),
    Sommeil(u64),
}

struct Cours {
    fin: Fin,
    purge: bool,
    /// L'opération rend l'`id` de son premier dépôt.
    rend: bool,
    attente: Attente,
    /// État à ranger, puis à tenir pour gardé.
    conv: Conv,
    pas: VecDeque<Pas>,
    rendu: Option<Id>,
    /// Écriture du coffre attendue.
    coffre: Option<Coffre>,
    /// Enregistrement à effacer au lieu d'être rangé ; vrai : demande montrée abandonnée.
    efface: Option<bool>,
}

pub struct Conversations {
    transport: Transport,
    canaux: Canaux,
    liens: liens::Liens,
    identite: IdentiteCompte,
    cle: Option<CleIdentite>,
    age: Option<Age>,
    pseudo: String,
    /// Photo du profil en petit ; `None` : pas encore dite.
    vignette: Option<Option<Vec<u8>>>,
    compte: String,
    garde: Garde,
    versions: BTreeMap<IdBoite, u64>,
    convs: BTreeMap<IdBoite, Conversation>,
    files: BTreeMap<IdBoite, VecDeque<Op>>,
    cours: BTreeMap<IdBoite, Cours>,
    /// Boîtes refusées à l'abonnement (jusqu'au rattrapage suivant), suspendues.
    refusees: BTreeSet<IdBoite>,
    suspendues: BTreeSet<IdBoite>,
    /// Boîtes rattrapées depuis l'ouverture : ce qui suit arrive en direct.
    rattrapees: BTreeSet<IdBoite>,
    /// Époque où le point a confirmé notre copie du groupe : ce qui reste illisible est abîmé.
    confirmees: BTreeMap<IdBoite, u64>,
    coffre: BTreeMap<Ik, Zeroizing<[u8; 32]>>,
    contacts: BTreeSet<Ik>,
    /// Demandes faites, et demandes abandonnées, depuis l'ouverture.
    demandees: BTreeSet<Ik>,
    abandonnees: BTreeSet<Ik>,
    creations: BTreeMap<u64, Creation>,
    blocages: Vec<Blocage>,
    /// Boîtes bloquées d'ici depuis l'ouverture : leur fermeture n'est pas un blocage subi.
    bloquees: BTreeSet<IdBoite>,
    /// Noms affichés des comptes bloqués depuis l'ouverture.
    noms: BTreeMap<Ik, String>,
    /// Boîtes fermées par l'autre depuis l'ouverture.
    finies: BTreeMap<IdBoite, Par>,
    /// Boîtes dont le serveur a répondu à la fermeture.
    closes: BTreeSet<IdBoite>,
    /// Écritures de `blocages` attendues ; avec la demande et les boîtes d'un blocage.
    listes: BTreeMap<u64, Option<(u64, Vec<IdBoite>)>>,
    /// Requêtes d'une fermeture au serveur, et l'attente avant de la refaire ; nouvel essai :
    /// heure, attente.
    fermetures: BTreeMap<Id, (IdBoite, u64)>,
    refermer: BTreeMap<IdBoite, (u64, u64)>,
    /// Boîtes refusées à l'abonnement dont on vérifie qu'elles n'existent plus.
    verifs: BTreeMap<Id, IdBoite>,
    relais: BTreeMap<Id, u64>,
    fichiers: BTreeMap<Id, u64>,
    retours: BTreeMap<IdBoite, Retour>,
    /// Points de reprise à poser : attente avant le prochain essai, et où il en est.
    points: BTreeMap<IdBoite, (u64, Pose)>,
    /// Remplacements de lecteurs en route.
    lecteurs: BTreeMap<Id, IdBoite>,
    /// Base du serveur, dite à la connexion.
    base: Option<[u8; 16]>,
    /// Boîtes à recréer : attente avant le prochain essai, et où il en est.
    recreations: BTreeMap<IdBoite, (u64, Recreation)>,
    statut: Statut,
    echecs: u32,
    numero: u64,
    reveil_transport: Option<u64>,
    tic: u64,
    purge: Option<u64>,
    attente_purge: u64,
    reveil: Option<u64>,
}

fn clairs(g: &Conv) -> impl Iterator<Item = &Envoi> {
    let retenus = g.retenus.iter().flatten();
    g.envois.iter().chain(&g.recents).chain(retenus)
}

/// Enregistrement lu ; `Ok(None)` : illisible (la conversation reviendra par le coffre privé).
fn lire(octets: &[u8], compte: &str) -> Result<Option<Conv>, Erreur> {
    let Ok(mut v) = serde_json::from_slice::<Value>(octets) else {
        return Ok(None);
    };
    let r = match v.get("c") {
        _ if !v.is_object() => Ok(None),
        Some(c) if c == compte => Ok(Conv::de_json(&v)),
        _ => Err(Erreur::AutreCompte),
    };
    effacer_json(&mut v);
    r
}

fn ecrit(c: &Conv, compte: &str) -> Secret {
    let mut v = c.en_json();
    v["c"] = json!(compte);
    let octets = Zeroizing::new(serde_json::to_vec(&v).unwrap_or_default());
    effacer_json(&mut v);
    octets
}

/// Première échéance des copies en clair.
fn fin_des_copies(c: &Conv) -> Option<u64> {
    let l = clairs(c).filter(|e| e.clair.is_some());
    l.map(|e| e.echeance).min()
}

/// Enregistrement sans ses copies en clair échues à `maintenant`, et la prochaine échéance ; `None` :
/// illisible, ou rien d'échu.
pub(crate) fn purger_copies(
    octets: &[u8],
    compte: &str,
    maintenant: u64,
) -> Option<(Secret, Option<u64>)> {
    let mut c = lire(octets, compte).ok()??;
    let purge = c.purger_clairs(maintenant);
    purge.then(|| (ecrit(&c, compte), fin_des_copies(&c)))
}

/// Conversations pas ouvertes (sans réseau) : l'enregistrement `e` sans ses copies en clair échues à
/// `maintenant`. Changé : à écrire (`ecriture`), et ses octets d'avant ; puis la prochaine échéance.
pub(crate) fn purger_garde(
    e: &mut Enregistrement,
    compte: &str,
    maintenant: u64,
    ecriture: u64,
) -> (Option<(Action, Secret)>, Option<u64>) {
    let Some((octets, fin)) = purger_copies(&e.octets, compte, maintenant) else {
        let c = lire(&e.octets, compte).ok().flatten();
        return (None, c.and_then(|c| fin_des_copies(&c)));
    };
    let avant = std::mem::replace(&mut e.octets, octets.clone());
    let version = e.version;
    e.version += 1;
    let ranger = Action::Ranger {
        ecriture,
        boite: e.boite,
        octets,
        version,
        fin,
    };
    (Some((ranger, avant)), fin)
}

fn jeton_neuf() -> Option<Jeton> {
    let mut j = [0; 32];
    for moitie in j.chunks_mut(16) {
        moitie.copy_from_slice(&nouvel_id().ok()?);
    }
    Some(j)
}

fn passagere(e: transport::Erreur) -> bool {
    use transport::Erreur::{Refus, Reseau};
    matches!(e, Reseau | Refus(Code::Limite | Code::BoitePleine))
}

/// Ce que chaque envoi rechiffré est devenu ; rien : retiré, son minuteur est fini.
type Devenus = Vec<(Id, Option<Id>)>;

fn noter(x: &mut Conv, devenus: Devenus) {
    for (avant, apres) in devenus {
        match apres {
            Some(apres) => x.refait(avant, apres),
            None => x.expires.push(avant),
        }
    }
    let trop = x.expires.len().saturating_sub(EXPIRES);
    x.expires.drain(..trop);
}

impl Retour {
    fn neuve(&self, cx: &Cx, boite: IdBoite) -> Conv {
        let g = minimale(cx, self.ik, boite, self.ecriture);
        if self.membre.is_some() {
            groupes::vierge(g)
        } else {
            g
        }
    }
}

/// Demande d'une boîte neuve pour `c`, ses lecteurs ou, au nom de `membre`, la liste du groupe.
fn boite_neuve(
    c: &Conversation,
    ecriture: Jeton,
    membre: Option<Jeton>,
    jeton: Vec<u8>,
) -> Option<(Id, transport::Evenement)> {
    let id = nouvel_id().ok()?;
    let e = match membre {
        None => transport::Evenement::Creer {
            id,
            ecriture,
            lecteurs: c.lecteurs(),
            jeton,
        },
        Some(membre) => transport::Evenement::Lister {
            id,
            ecriture,
            membre,
            epoque: c.epoque(),
            membres: c.places().ok()?,
            jeton,
        },
    };
    Some((id, e))
}

/// Conversation acceptée sans état ici : les seules clés de sa boîte (`mls` vide) ; notre profil
/// reste dû (l'autre peut ne jamais l'avoir eu).
fn minimale(cx: &Cx, ik: Ik, boite: IdBoite, ecriture: Jeton) -> Conv {
    Conv {
        ik_autre: ik,
        boite,
        ecriture,
        lecture: [0; 32],
        mls: Secret::default(),
        curseur: 0,
        envois: Vec::new(),
        accepte: true,
        demandee: false,
        quittee: false,
        quittee_par_lui: false,
        vignette: None,
        qr: false,
        actif: false,
        maj: 0,
        pseudo: String::new(),
        annuaire: None,
        jetable: false,
        hors: false,
        profil: true,
        entree: None,
        retenus: None,
        recents: Vec::new(),
        expires: Vec::new(),
        refaits: Vec::new(),
        refuses: Vec::new(),
        vus: Vec::new(),
        perdue: false,
        cree: cx.maintenant,
        retour_depuis: None,
        point_du: false,
        pas_deposee: false,
        base: None,
        groupe: None,
    }
}

/// Retrait d'une demande ratée : `S_conv` hors du coffre, enregistrement effacé, sans la
/// montrer abandonnée.
const RETIRER_DEMANDE: Sorte = Sorte::Abandonner {
    inconnue: true,
    signale: false,
};

/// Demande jamais acceptée, trop vieille.
fn echue(cx: &Cx, g: &Conv) -> bool {
    !g.accepte && cx.maintenant.saturating_sub(g.cree) >= ABANDON_DEMANDE
}

/// Raccroché, refusé ou occupé : le seul message d'appel déposé, donc confirmé et jamais perdu.
fn est_dernier_mot(m: &Message) -> bool {
    matches!(m, Message::AppelFin { .. } | Message::AppelRefus { .. })
}

fn dernier_mot(donnees: &[u8]) -> Option<Message> {
    let e = decoder(donnees).ok()?;
    Some(e.message).filter(est_dernier_mot)
}

fn jour(cx: &Cx) -> u32 {
    (cx.maintenant / JOUR) as u32
}

/// `id` d'un message du salon.
fn id_de(donnees: &[u8]) -> Option<Id> {
    decoder(donnees).ok().map(|e| e.id)
}

fn parle(donnees: &[u8]) -> Option<(Parle, Option<Age>)> {
    match decoder_conv(donnees).ok()??.message {
        MessageConv::Parle(p, age) => Some((p, age)),
        _ => None,
    }
}

/// Un nom quitté revient à tous après ce délai (serveur, `pseudos_liberes`).
const NOM_RESERVE_JOURS: u64 = 30;

/// Nom que porte l'entrée d'annuaire signée pour `ik`, s'il n'a pas pu passer à un autre depuis.
fn nom_signe(cx: &Cx, donnees: &[u8], cle: &[u8; 32], ik: &Ik) -> Option<String> {
    let MessageConv::Entree { signee } = decoder_conv(donnees).ok()??.message else {
        return None;
    };
    nom_de_l_entree(cx.maintenant, &signee, cle, ik)
}

/// De même, pour une entrée reçue ailleurs que dans une discussion.
pub(crate) fn nom_de_l_entree(
    maintenant: u64,
    signee: &[u8],
    cle: &[u8; 32],
    ik: &Ik,
) -> Option<String> {
    let e = lire_entree_signee(signee, cle).ok()?;
    let recente = maintenant / JOUR < u64::from(e.jour) + NOM_RESERVE_JOURS;
    (e.ik == *ik && recente).then_some(e.pseudo)
}

/// Lié au téléphone de l'autre ou au nôtre : message protégé, preuve du téléphone.
fn est_du_telephone(donnees: &[u8]) -> bool {
    use MessageConv::{Protege, Telephone};
    matches!(decoder_conv(donnees), Ok(Some(e)) if matches!(e.message, Protege { .. } | Telephone { .. }))
}

/// Nos messages remis des dernières époques et ceux en attente, dans l'ordre où ils ont été écrits.
fn a_redire(g: &Conv) -> Vec<Envoi> {
    let remis = |e: &&Envoi| !g.envois.iter().any(|v| v.id == e.id);
    let l = g.recents.iter().filter(remis).chain(&g.envois);
    let mut l: Vec<Envoi> = l.filter(|e| e.clair.is_some()).cloned().collect();
    l.sort_by_key(|e| e.depuis);
    l
}

fn noter_vu(x: &mut Conv, id: Id) {
    x.vus.push(id);
    let trop = x.vus.len().saturating_sub(VUS);
    x.vus.drain(..trop);
}

fn est(donnees: &[u8], message: &MessageConv) -> bool {
    matches!(decoder_conv(donnees), Ok(Some(e)) if e.message == *message)
}

/// Groupe où il est d'accord pour entrer.
fn accord(donnees: &[u8]) -> Option<Ik> {
    match decoder_conv(donnees).ok()??.message {
        MessageConv::GroupeAccord { groupe } => Some(groupe),
        _ => None,
    }
}

/// Compte proposé au groupe, et l'empreinte de son jeton d'accès.
fn candidat(donnees: &[u8]) -> Option<(Ik, Jeton)> {
    match decoder_conv(donnees).ok()??.message {
        MessageConv::GroupeCandidat { ik, acces, .. } => Some((ik, acces)),
        _ => None,
    }
}

/// Copie d'un message de `ids`, remplacée par `par` ou à retirer (faux), comme ses modifications ;
/// ses réactions restent s'il est remplacé.
fn oublier(e: &mut Envoi, ids: &[Id], par: Option<&Secret>) -> bool {
    let clair = e.clair.as_ref();
    let conv = clair.and_then(|c| decoder_conv(c).ok().flatten());
    if let Some(MessageConv::QuestionReponse { cible, .. }) = conv.map(|c| c.message)
        && ids.contains(&cible)
    {
        return false;
    }
    let Some(v) = e.clair.as_ref().and_then(|c| decoder(c).ok()) else {
        return true;
    };
    match &v.message {
        Message::Modif { cible, .. } => !ids.contains(cible),
        Message::Reaction { cible, .. } => par.is_some() || !ids.contains(cible),
        _ if !ids.contains(&v.id) => true,
        _ => {
            e.clair = par.cloned();
            par.is_some()
        }
    }
}

impl Conversations {
    pub fn ouvrir(cx: &Cx, o: Ouverture) -> Result<(Self, Vec<Action>), Erreur> {
        let mut m = Self {
            transport: Transport::new(),
            canaux: Canaux::nouveaux(o.compte.clone()),
            liens: liens::Liens::default(),
            identite: o.identite,
            cle: o.cle,
            age: o.age,
            pseudo: o.pseudo,
            vignette: None,
            compte: o.compte,
            garde: Garde::default(),
            versions: BTreeMap::new(),
            convs: BTreeMap::new(),
            files: BTreeMap::new(),
            cours: BTreeMap::new(),
            refusees: BTreeSet::new(),
            suspendues: BTreeSet::new(),
            rattrapees: BTreeSet::new(),
            confirmees: BTreeMap::new(),
            contacts: o
                .coffre
                .iter()
                .filter(|x| x.contact)
                .map(|x| x.ik)
                .collect(),
            coffre: o.coffre.into_iter().map(|x| (x.ik, x.s_conv)).collect(),
            demandees: BTreeSet::new(),
            abandonnees: BTreeSet::new(),
            creations: BTreeMap::new(),
            bloquees: o.blocages.iter().map(|b| b.boite).collect(),
            blocages: o.blocages,
            noms: BTreeMap::new(),
            finies: BTreeMap::new(),
            closes: BTreeSet::new(),
            listes: BTreeMap::new(),
            fermetures: BTreeMap::new(),
            refermer: BTreeMap::new(),
            verifs: BTreeMap::new(),
            relais: BTreeMap::new(),
            fichiers: BTreeMap::new(),
            retours: BTreeMap::new(),
            points: BTreeMap::new(),
            lecteurs: BTreeMap::new(),
            base: None,
            recreations: BTreeMap::new(),
            statut: Statut::Ouverte,
            echecs: 0,
            numero: 0,
            reveil_transport: None,
            tic: cx.t + TIC,
            purge: None,
            attente_purge: ATTENTE_MIN,
            reveil: None,
        };
        for e in o.enregistrements {
            let moi = Moi {
                identite: &m.identite,
                cle: m.cle.as_ref(),
                pseudo: &m.pseudo,
                vignette: None,
            };
            if m.canaux.reprendre(&moi, &e.octets, e.version) || m.liens.reprendre(&m.compte, &e) {
                continue;
            }
            m.versions.insert(e.boite, e.version);
            if let Some(g) = lire(&e.octets, &m.compte)? {
                m.garde.convs.insert(e.boite, g);
            }
        }
        let mut out = Vec::new();
        m.purger(cx, &mut out);
        let ouvertes: Vec<IdBoite> = m.garde.convs.keys().copied().collect();
        for boite in ouvertes {
            let g = &m.garde.convs[&boite];
            let (lecture, curseur, profil, ik) = (g.lecture, g.curseur, g.profil, g.ik_autre);
            // Perdue ; demande échue (abandonnée par l'entretien). Une demande remplacée est
            // écoutée jusque-là : son profil remet son `S_conv` au coffre.
            let (accepte, ecartee) = (g.accepte, g.perdue || echue(cx, g));
            if m.bloquees.contains(&boite) {
                // Bloquée, coupée avant l'effacement.
                m.ajouter(cx, boite, Sorte::Finir(Par::Nous), Fin::Rien, &mut out);
                continue;
            }
            let groupe = g.groupe.is_some();
            if !accepte && (g.perdue || groupe) {
                // Demande ratée dont le `S_conv` n'a pas pu quitter le coffre, groupe pas fini de créer.
                m.ajouter(cx, boite, RETIRER_DEMANDE, Fin::Rien, &mut out);
            }
            // Perdue sans rien pour la remplacer : bloquée ou disparue, le point le dit.
            if accepte && ecartee && groupe {
                m.ajouter(cx, boite, Sorte::Retour(ik), Fin::Rien, &mut out);
            } else if accepte && ecartee && !m.en_conversation(&ik) && m.sortante(&ik).is_none() {
                m.verifier(cx, boite, &mut out);
            }
            if ecartee || groupe && !accepte {
                continue;
            }
            if !m.charger(&boite) {
                if accepte {
                    m.ajouter(cx, boite, Sorte::Retour(ik), Fin::Rien, &mut out);
                }
                continue;
            }
            m.transport(
                cx,
                transport::Evenement::Abonner {
                    boite,
                    lecture,
                    depuis: curseur,
                },
                &mut out,
            );
            if profil {
                m.ajouter(cx, boite, Sorte::Profil, Fin::Rien, &mut out);
            }
        }
        // Conversations du coffre sans état ici : celles d'un contact reviennent par le point ; un groupe où nous
        // entrions par un lien, par la réponse, encore au serveur.
        let revient = |ik: &Ik| m.contacts.contains(ik) && !m.liens.attend(ik);
        let l = m.coffre.iter().filter(|(ik, _)| revient(ik));
        let l = l.map(|(ik, s)| (*ik, *cles_boite(s).boite()));
        for (ik, boite) in l.collect::<Vec<_>>() {
            if !m.garde.convs.contains_key(&boite) {
                m.ajouter(cx, boite, Sorte::Retour(ik), Fin::Rien, &mut out);
            }
        }
        for boite in m.bloquees.clone() {
            m.fermer_boite(cx, boite, ATTENTE_MIN, &mut out);
        }
        m.entretenir(cx, &mut out);
        m.relire_liens(cx, &mut out);
        // Compte en cours de suppression : sans coffre, les canaux ne servent qu'à leurs adieux.
        if m.cle.is_some() {
            m.aux_canaux(cx, &mut out, |c, moi, l| c.coffre(cx, moi, &o.canaux, l));
        }
        let out = m.rendre(out);
        Ok((m, out))
    }

    pub fn canaux(&self) -> &Canaux {
        &self.canaux
    }

    fn aux_canaux<T>(
        &mut self,
        cx: &Cx,
        out: &mut Vec<Action>,
        f: impl FnOnce(&mut Canaux, &Moi, &mut Vec<Sortie>) -> T,
    ) -> T {
        let moi = Moi {
            identite: &self.identite,
            cle: self.cle.as_ref(),
            pseudo: &self.pseudo,
            vignette: self.vignette.as_ref().and_then(Option::as_deref),
        };
        let mut l = Vec::new();
        let r = f(&mut self.canaux, &moi, &mut l);
        for s in l {
            match s {
                Sortie::Transport(e) => self.transport(cx, e, out),
                Sortie::Action(a) => out.push(a),
            }
        }
        r
    }

    pub fn statut(&self) -> Statut {
        self.statut
    }

    /// Une conversation avec ce compte : utilisable, ou demandée depuis l'ouverture ?
    pub fn avec(&self, ik: &Ik) -> bool {
        self.demandees.contains(ik) || self.en_conversation(ik)
    }

    /// Toutes les boîtes de `ik` à jour : s'il nous avait bloqués, ce serait su.
    pub(crate) fn suivie(&self, ik: &Ik) -> bool {
        let au_coffre = self.coffre.get(ik).map(|s| *cles_boite(s).boite());
        let ici = self.garde.convs.values();
        let ici = ici.filter(|g| g.ik_autre == *ik && !g.perdue);
        (ici.map(|g| g.boite).chain(au_coffre)).all(|b| self.transport.pret(&b))
    }

    /// Une conversation avec ce compte, même perdue : son fil reste lisible.
    pub(crate) fn gardee(&self, ik: &Ik) -> bool {
        let ici = |g: &Conv| g.ik_autre == *ik;
        self.avec(ik) || self.canaux.avec(ik) || self.garde.convs.values().any(ici)
    }

    /// Conversation sortie du coffre, et plus aucune étape en route : il ne doit rien en rester.
    pub(crate) fn soldee(&self, ik: &Ik) -> bool {
        let l = self.garde.convs.iter().filter(|(_, g)| g.ik_autre == *ik);
        let mut l = l.map(|(b, _)| b);
        let en_cours = l.any(|b| self.files.contains_key(b) || self.cours.contains_key(b));
        !self.coffre.contains_key(ik) && !en_cours
    }

    /// Une conversation acceptée et pas perdue avec ce compte, gardée ici.
    pub(crate) fn vivante(&self, ik: &Ik) -> bool {
        let mut ici = self.garde.convs.values();
        ici.any(|g| g.ik_autre == *ik && g.accepte && !g.perdue)
    }

    /// Demandes croisées acceptées des deux côtés à la fois : deux conversations avec le même
    /// compte. Celle de la plus petite boîte reste, la même chez chacun. Rien : `boite` n'est
    /// pas en trop.
    fn en_double(&self, boite: &IdBoite, g: &Conv) -> Option<&Conv> {
        let vivante = |x: &Conv| x.accepte && !x.perdue;
        let autre = |x: &&Conv| x.ik_autre == g.ik_autre && vivante(x);
        let mut avant = self.garde.convs.range(..*boite).map(|x| x.1);
        avant.find(autre).filter(|_| vivante(g))
    }

    /// Une conversation utilisable avec ce compte : acceptée et pas perdue, ici ou au coffre ?
    /// Un contact dont la conversation est terminée, perdue ou redemandée n'en a pas.
    pub fn en_conversation(&self, ik: &Ik) -> bool {
        if self.vivante(ik) {
            return true;
        }
        let s_conv = self.coffre.get(ik).filter(|_| self.contacts.contains(ik));
        s_conv.is_some_and(|s| {
            let boite = *cles_boite(s).boite();
            !self.garde.convs.contains_key(&boite)
                && !self.creations.values().any(|c| c.boite == boite)
        })
    }

    /// Identité d'appareil du compte : la seule poignée, lue aussi par les contacts.
    pub fn identite(&self) -> &IdentiteCompte {
        &self.identite
    }

    /// Demande envoyée à `ik`, sinon `None`.
    pub fn sortante(&self, ik: &Ik) -> Option<Sortante> {
        let en_cours = |(b, g): &(&IdBoite, &Conv)| {
            !g.accepte && !g.perdue && g.ik_autre == *ik && self.courante(b, g)
        };
        if let Some((b, g)) = self.garde.convs.iter().find(en_cours) {
            let en_route = self.creations.values().any(|c| c.boite == *b);
            return Some(if g.pas_deposee && !en_route {
                Sortante::PasEnvoyee
            } else {
                Sortante::EnAttente
            });
        }
        self.abandonnees
            .contains(ik)
            .then_some(Sortante::Abandonnee)
    }

    /// Boîte de la conversation avec `ik` : l'acceptée, sinon la demande en cours, sinon la perdue.
    fn boite_de(&self, ik: &Ik) -> Option<IdBoite> {
        let de = |accepte: bool, perdue: bool| {
            let mut l = self.garde.convs.iter();
            l.find(|(b, g)| {
                g.ik_autre == *ik
                    && (g.accepte, g.perdue) == (accepte, perdue)
                    && self.courante(b, g)
            })
            .map(|(b, _)| *b)
        };
        de(true, false)
            .or_else(|| de(false, false))
            .or_else(|| de(true, true))
    }

    /// Demande en cours encore la nôtre (son `S_conv` est celui du coffre) ; sinon remplacée ou
    /// ratée.
    fn courante(&self, boite: &IdBoite, g: &Conv) -> bool {
        let au_coffre = |s: &Zeroizing<[u8; 32]>| cles_boite(s).boite() == boite;
        g.accepte || self.coffre.get(&g.ik_autre).is_some_and(au_coffre)
    }

    /// Le message `id` (celui de son enveloppe) attend encore dans la boîte d'envoi pour `ik`.
    pub(crate) fn attend(&self, ik: &Ik, id: &Id) -> bool {
        let est = |e: &Envoi| {
            let clair = e.clair.as_ref();
            clair.and_then(|c| id_de(c)) == Some(*id)
        };
        let l = self.garde.convs.values().filter(|g| g.ik_autre == *ik);
        l.flat_map(|g| &g.envois).any(est) || self.canaux.attend(id)
    }

    /// Où en est l'envoi `id` ; `maintenant` : heure du serveur.
    pub fn remise(&self, id: &Id, maintenant: u64) -> Remise {
        for (boite, g) in &self.garde.convs {
            let id = &g.actuel(id);
            if g.expires.contains(id) {
                return Remise::Expire;
            }
            if let Some(r) = g.refuses.iter().find(|r| r.id == *id) {
                return match r.raison {
                    Raison::Boite => Remise::RefuseBoite,
                    Raison::Trame => Remise::RefuseTrame,
                };
            }
            if !g.envois.iter().any(|e| e.id == *id) {
                continue;
            }
            if g.perdue {
                return Remise::Perdue;
            }
            if self.refusees.contains(boite) {
                return Remise::RefuseBoite;
            }
            if self.suspendues.contains(boite) {
                return Remise::BoiteSuspendue;
            }
            return match self.garde.etat_envoi(id, maintenant) {
                EtatEnvoi::Envoi => Remise::Envoi,
                EtatEnvoi::PasEncoreRemis => Remise::PasEncoreRemis,
                EtatEnvoi::Depose => Remise::Depose,
            };
        }
        if self.canaux.attend(id) {
            return Remise::Envoi;
        }
        Remise::Depose
    }

    /// L'envoi `id` est déposé (`Some(false)`) ou ne partira jamais (`Some(true)`).
    pub(crate) fn fini(&self, id: &Id) -> Option<bool> {
        for g in self.garde.convs.values() {
            let id = g.actuel(id);
            if g.expires.contains(&id) || g.refuses.iter().any(|r| r.id == id) {
                return Some(true);
            }
            if g.envois.iter().any(|e| e.id == id) {
                return g.perdue.then_some(true);
            }
        }
        (!self.canaux.attend(id)).then_some(false)
    }

    /// Le serveur a refusé un envoi à `ik`.
    pub(crate) fn a_refuse(&self, ik: &Ik) -> bool {
        let mut l = self.garde.convs.values();
        l.any(|g| g.ik_autre == *ik && !g.refuses.is_empty())
    }

    /// Le serveur a refusé l'envoi `id` : il ne partira jamais.
    pub(crate) fn refuse(&self, id: &Id) -> bool {
        let mut l = self.garde.convs.values();
        l.any(|g| g.refuses.iter().any(|r| r.id == g.actuel(id)))
    }

    pub fn traiter(&mut self, cx: &Cx, e: Evenement) -> Vec<Action> {
        let mut out = Vec::new();
        let ouverte = self.statut == Statut::Ouverte;
        let reseau = |e| ouverte.then_some(e);
        if ouverte && matches!(e, Evenement::ReseauRevenu | Evenement::PremierPlan) {
            self.refinir(cx, &mut out);
        }
        if ouverte && matches!(e, Evenement::ArrierePlan | Evenement::PremierPlan) {
            let devant = matches!(e, Evenement::PremierPlan);
            self.aux_canaux(cx, &mut out, |c, _, l| c.plan(cx, devant, l));
        }
        let devant = ouverte && matches!(e, Evenement::PremierPlan);
        let pour_transport = match e {
            Evenement::Ouverte { connexion } => reseau(transport::Evenement::Ouverte { connexion }),
            Evenement::Recu { connexion, octets } => {
                reseau(transport::Evenement::Recu { connexion, octets })
            }
            Evenement::Fermee { connexion, code } => {
                reseau(transport::Evenement::Fermee { connexion, code })
            }
            Evenement::ReseauRevenu => reseau(transport::Evenement::ReseauRevenu),
            Evenement::ArrierePlan => reseau(transport::Evenement::ArrierePlan),
            Evenement::PremierPlan => reseau(transport::Evenement::PremierPlan),
            Evenement::Heure => {
                self.heure(cx, &mut out);
                None
            }
            Evenement::Vignette(v) => {
                self.vignette = Some(v);
                self.montrer_photo_a_tous(cx, &mut out);
                None
            }
            Evenement::Range { ecriture, issue } => {
                self.range(cx, ecriture, issue, &mut out);
                None
            }
            Evenement::Remis { remise, ok } => {
                self.remis(cx, remise, ok, &mut out);
                None
            }
            Evenement::Rejoindre {
                demande,
                conversation,
                entree,
            } => {
                self.rejoindre(cx, demande, *conversation, entree, &mut out);
                None
            }
            Evenement::Creer {
                demande,
                conversation,
                qr,
                pseudo,
                jetable,
                hors,
                annuaire,
            } => {
                let de = (pseudo, jetable, hors, annuaire);
                self.creer(cx, demande, *conversation, qr, de, &mut out);
                None
            }
            Evenement::CreerGroupe { demande, nom } => {
                self.creer_un_groupe(cx, demande, &nom, &mut out);
                None
            }
            Evenement::EntrerGroupe {
                demande,
                s_conv,
                acces,
            } => {
                self.entrer(cx, Fin::Reponse(demande), s_conv, acces, &mut out);
                None
            }
            Evenement::Gerer {
                demande,
                ik,
                gestes,
            } => {
                self.demander_gestes(cx, demande, ik, gestes, &mut out);
                None
            }
            Evenement::QuitterGroupe { demande, ik } => {
                self.quitter(cx, demande, ik, &mut out);
                None
            }
            Evenement::CoffreEcrit { ecriture, resultat } => {
                self.coffre_ecrit(cx, ecriture, resultat, &mut out);
                None
            }
            Evenement::CoffreChange { coffre, canaux } => {
                self.contacts = coffre.iter().filter(|x| x.contact).map(|x| x.ik).collect();
                self.coffre = coffre.into_iter().map(|x| (x.ik, x.s_conv)).collect();
                // Blocage écrit, mais sa réponse s'était perdue : fini dès que le coffre le dit.
                if ouverte {
                    self.refinir(cx, &mut out);
                    self.aux_canaux(cx, &mut out, |c, moi, l| c.coffre(cx, moi, &canaux, l));
                }
                None
            }
            Evenement::Jeton { demande, jeton } => {
                self.jeton(cx, demande, jeton, &mut out);
                None
            }
            Evenement::DemandeDeposee { demande, issue } => {
                self.demande_deposee(cx, demande, issue, &mut out);
                None
            }
            Evenement::Bloquer { demande, ik, nom } => {
                self.bloquer(demande, ik, nom, &mut out);
                None
            }
            Evenement::BloquerDemande {
                demande,
                conversation: c,
            } => {
                let (ecriture, boite) = (*c.cles().ecriture(), *c.cles().boite());
                let b = c.lecture().ok().map(|lecture| Blocage {
                    boite,
                    lecture,
                    ecriture: Some(ecriture),
                });
                self.fermer_tout(demande, *c.ik_autre(), b, &mut out);
                None
            }
            Evenement::BlocagesRanges { ecriture, ok } => {
                self.blocages_ranges(cx, ecriture, ok, &mut out);
                None
            }
            Evenement::SignalerAppel {
                demande,
                ik,
                message,
            } => {
                self.signaler_appel(cx, demande, ik, *message, &mut out);
                None
            }
            Evenement::Relais { demande, ik } => {
                let boite = self
                    .boite_de(&ik)
                    .filter(|b| self.statut == Statut::Ouverte && !self.est_groupe(b));
                match (boite, nouvel_id()) {
                    (Some(boite), Ok(id)) => {
                        self.relais.insert(id, demande);
                        self.transport(cx, transport::Evenement::Relais { id, boite }, &mut out);
                    }
                    _ => out.push(Action::Relais {
                        demande,
                        resultat: Err(Erreur::ConversationInconnue),
                    }),
                }
                None
            }
            Evenement::Fichier {
                demande,
                ik,
                fichier,
                quoi,
                jetons,
            } => {
                let id = match quoi {
                    SurFichier::Creer { .. } => Ok(fichier),
                    _ => nouvel_id(),
                };
                let canal = self.canaux.acces(&ik);
                let acces = canal.map(|c| (c.1, c.2));
                let boite = canal.map(|c| c.0).or_else(|| self.boite_de(&ik));
                let erreur = match (boite, id) {
                    _ if self.statut != Statut::Ouverte => Some(Erreur::Arretee(self.statut)),
                    _ if canal.is_some() && !self.canaux.fichier_permis(&ik, quoi) => {
                        Some(Erreur::NonAdministrateur)
                    }
                    (Some(boite), Ok(id)) => {
                        self.fichiers.insert(id, demande);
                        let e = transport::Evenement::Fichier {
                            id,
                            boite,
                            fichier,
                            quoi,
                            acces,
                            jetons,
                        };
                        self.transport(cx, e, &mut out);
                        None
                    }
                    (Some(_), Err(e)) => Some(Erreur::Moteur(e)),
                    (None, _) if self.en_conversation(&ik) => Some(Erreur::RetourEnCours),
                    (None, _) => Some(Erreur::ConversationInconnue),
                };
                out.extend(erreur.map(|e| Action::Fichier {
                    demande,
                    resultat: Err(e),
                }));
                None
            }
            Evenement::Ecrire {
                demande,
                ik,
                donnees,
                minuteur,
                retire,
            } => {
                if ouverte && self.canaux.avec(&ik) {
                    self.aux_canaux(cx, &mut out, |c, _, l| {
                        c.ecrire(cx, demande, &ik, donnees, l);
                    });
                    return self.rendre(out);
                }
                let sorte = Sorte::Ecrire {
                    donnees,
                    minuteur,
                    retire,
                };
                self.ecrire_message(cx, demande, ik, minuteur, sorte, &mut out);
                None
            }
            Evenement::Oublier {
                demande,
                ik,
                ids,
                par,
            } => {
                let resultat = match self.boite_de(&ik) {
                    _ if self.statut != Statut::Ouverte => Err(Erreur::Arretee(self.statut)),
                    None if self.canaux.avec(&ik) => {
                        self.canaux.oublier(&ids, par.as_ref());
                        Ok(None)
                    }
                    None => Err(Erreur::ConversationInconnue),
                    Some(boite) => {
                        let sorte = Sorte::Oublier { ids, par };
                        self.ajouter(cx, boite, sorte, Fin::Reponse(demande), &mut out);
                        return self.rendre(out);
                    }
                };
                out.push(Action::Reponse { demande, resultat });
                None
            }
            Evenement::Canal(e) => {
                if ouverte {
                    self.aux_canaux(cx, &mut out, |c, moi, l| c.traiter(cx, moi, e, l));
                } else if let Some(demande) = e.demande() {
                    let resultat = Err(Erreur::Arretee(self.statut));
                    out.push(Action::Reponse { demande, resultat });
                }
                None
            }
            Evenement::Lien(e) => {
                self.sur_lien(cx, e, &mut out);
                None
            }
            Evenement::Fermer => {
                self.arreter(cx, Statut::Fermee, &mut out);
                None
            }
        };
        if let Some(e) = pour_transport {
            self.transport(cx, e, &mut out);
        }
        if devant {
            self.relire_liens(cx, &mut out);
        }
        self.rendre(out)
    }

    /// Ajoute le réveil si la prochaine échéance a changé.
    fn rendre(&mut self, mut out: Vec<Action>) -> Vec<Action> {
        let ouverte = self.statut == Statut::Ouverte;
        let sommeil = |p: &Phase| match p {
            Phase::Sommeil(a) => Some(*a),
            _ => None,
        };
        let retours = self.retours.values().filter_map(|r| sommeil(&r.phase));
        let points = self.points.values().filter_map(|p| match p.1 {
            Pose::Sommeil(a) => Some(a),
            Pose::Demande(..) => None,
        });
        let recreations = self.recreations.values().filter_map(|x| match x.1 {
            Recreation::Sommeil(a) => Some(a),
            _ => None,
        });
        let refermer = self.refermer.values().map(|x| x.0);
        let creations = self.creations.values().filter_map(|c| match c.etat {
            Etat::Sommeil(a, _) => Some(a),
            _ => None,
        });
        let a = [
            self.reveil_transport,
            ouverte.then_some(self.tic),
            self.purge,
        ]
        .into_iter()
        .flatten()
        .chain(retours)
        .chain(points)
        .chain(creations)
        .chain(refermer)
        .chain(recreations)
        .chain(self.canaux.reveil().filter(|_| ouverte))
        .min();
        if a != self.reveil {
            self.reveil = a;
            out.extend(a.map(|a| Action::Reveiller { a }));
        }
        out
    }

    fn heure(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        self.reveil = None;
        if self.reveil_transport.is_some_and(|a| a <= cx.t) {
            self.reveil_transport = None;
            self.transport(cx, transport::Evenement::Heure, out);
        }
        if self.statut != Statut::Ouverte {
            return;
        }
        if self.purge.is_some_and(|a| a <= cx.t) {
            self.purger(cx, out);
        }
        if self.tic <= cx.t {
            self.tic = cx.t + TIC;
            self.entretenir(cx, out);
        }
        let du = |r: &Retour| matches!(r.phase, Phase::Sommeil(a) if a <= cx.t);
        let l = self.retours.iter().filter(|(_, r)| du(r)).map(|(b, _)| *b);
        for boite in l.collect::<Vec<_>>() {
            if let Some(r) = self.retours.get_mut(&boite) {
                r.attente = (r.attente * 2).min(ATTENTE_RETOUR);
            }
            self.lire_point(cx, boite, out);
            self.suivante(cx, boite, out);
        }
        let l = self.refermer.iter().filter(|(_, x)| x.0 <= cx.t);
        for (boite, attente) in l.map(|(b, x)| (*b, x.1)).collect::<Vec<_>>() {
            self.fermer_boite(cx, boite, attente, out);
        }
        let du = |c: &Creation| matches!(c.etat, Etat::Sommeil(a, _) if a <= cx.t);
        let l = self.creations.iter().filter(|(_, c)| du(c));
        for (d, depot) in l
            .map(|(d, c)| (*d, matches!(c.etat, Etat::Sommeil(_, true))))
            .collect::<Vec<_>>()
        {
            if depot {
                self.deposer_demande(d, out);
            } else {
                self.demander_jeton(d, out);
            }
        }
        let du = |p: &(u64, Pose)| matches!(p.1, Pose::Sommeil(a) if a <= cx.t);
        let l = self.points.iter().filter(|(_, p)| du(p));
        for (boite, attente) in l.map(|(b, p)| (*b, p.0)).collect::<Vec<_>>() {
            self.poser_point(cx, boite, (attente * 2).min(ATTENTE_MAX), out);
        }
        let du = |x: &(u64, Recreation)| matches!(x.1, Recreation::Sommeil(a) if a <= cx.t);
        let l = self.recreations.iter().filter(|(_, x)| du(x));
        for (boite, attente) in l.map(|(b, x)| (*b, x.0)).collect::<Vec<_>>() {
            self.recreer(cx, boite, (attente * 2).min(ATTENTE_RETOUR), out);
        }
        self.aux_canaux(cx, out, |c, _, l| c.heure(cx, l));
    }

    fn transport(&mut self, cx: &Cx, e: transport::Evenement, out: &mut Vec<Action>) {
        let contexte = Contexte {
            garde: &self.garde,
            t: cx.t,
            alea: cx.alea,
        };
        for a in self.transport.traiter(&contexte, e) {
            match a {
                transport::Action::Connecter { connexion } => {
                    out.push(Action::Connecter { connexion })
                }
                transport::Action::Fermer { connexion } => out.push(Action::Fermer { connexion }),
                transport::Action::Envoyer { connexion, octets } => {
                    out.push(Action::Envoyer { connexion, octets })
                }
                transport::Action::Reveiller { a } => self.reveil_transport = Some(a),
                transport::Action::Etape { etape, boite, quoi } => {
                    self.etape(cx, etape, boite, quoi, out)
                }
                transport::Action::Signaler(s) => self.signaler(cx, s, out),
                transport::Action::Base(id) => self.base_lue(cx, id, out),
                transport::Action::Reponse { id, resultat } => self.reponse(cx, id, resultat, out),
                // Un envoi rejeté reste gardé, déposé au prochain abonnement de sa boîte.
                transport::Action::EnvoiRejete { .. } | transport::Action::VolatilPerdu { .. } => {}
            }
        }
    }

    fn fait(&mut self, cx: &Cx, etape: u64, issue: Issue, out: &mut Vec<Action>) {
        self.transport(cx, transport::Evenement::Fait { etape, issue }, out);
    }

    fn etape(&mut self, cx: &Cx, etape: u64, boite: IdBoite, quoi: Etape, out: &mut Vec<Action>) {
        if self.canaux.tient(&boite) {
            return self.aux_canaux(cx, out, |c, _, l| c.etape(cx, etape, &boite, quoi, l));
        }
        let a_jour = matches!(quoi, Etape::AJour);
        let sorte = match quoi {
            Etape::Retirer { id, refus } => Sorte::Retirer { id, refus },
            Etape::Recevoir { rang, trame } => Sorte::Recevoir { rang, trame },
            Etape::AJour => {
                self.refusees.remove(&boite);
                self.recreations.remove(&boite);
                self.rattrapees.insert(boite);
                Sorte::AJour
            }
            Etape::Relire => Sorte::Relire,
            Etape::Trou => Sorte::Trou,
            Etape::Refus if self.deplacee(&boite) => {
                if !self.recreations.contains_key(&boite) {
                    self.recreer(cx, boite, ATTENTE_MIN, out);
                }
                return self.fait(cx, etape, Issue::Ok, out);
            }
            // Groupe déjà quitté au coffre, app tuée avant de l'effacer d'ici.
            Etape::Refus
                if self.est_groupe(&boite)
                    && !(self.coffre).contains_key(&self.garde.convs[&boite].ik_autre) =>
            {
                self.terminer(cx, boite, Par::Purge, out);
                return self.fait(cx, etape, Issue::Ok, out);
            }
            // Retirés, ou entrés pendant qu'une liste partait sans nous : le point le dit.
            Etape::Refus if self.est_groupe(&boite) => {
                Sorte::Retour(self.garde.convs[&boite].ik_autre)
            }
            Etape::Refus => {
                self.refusees.insert(boite);
                self.verifier(cx, boite, out);
                Sorte::Abandonner {
                    inconnue: true,
                    signale: true,
                }
            }
            // Sans accusé : répondue tout de suite, lue à son tour dans la file de la boîte.
            Etape::Volatile { trame } => {
                self.fait(cx, etape, Issue::Ok, out);
                let volatile = |o: &&Op| matches!(o.sorte, Sorte::Volatile(_));
                let file = self.files.get(&boite);
                if file.is_some_and(|f| f.iter().filter(volatile).count() >= VOLATILES_MAX) {
                    return;
                }
                return self.ajouter(cx, boite, Sorte::Volatile(trame), Fin::Rien, out);
            }
            Etape::TropDeBoites | Etape::EnvoiRefuse { .. } => {
                return self.fait(cx, etape, Issue::Ok, out);
            }
        };
        self.ajouter(cx, boite, sorte, Fin::Etape(etape), out);
        if a_jour {
            self.relire_lien(cx, boite, out);
        }
    }

    fn signaler(&mut self, cx: &Cx, s: Signal, out: &mut Vec<Action>) {
        match s {
            Signal::BoiteFermee(b) if self.canaux.tient(&b) => {
                return self.aux_canaux(cx, out, |c, _, l| c.fermee(cx, &b, l));
            }
            Signal::BoiteReprise(b) if self.canaux.tient(&b) => {
                return self.aux_canaux(cx, out, |c, _, l| c.reprise(&b, l));
            }
            Signal::Conflit => return self.arreter(cx, Statut::Conflit, out),
            Signal::BoiteSuspendue(b) => {
                self.suspendues.insert(b);
            }
            Signal::BoiteReprise(boite) => {
                self.suspendues.remove(&boite);
                // Les réceptions ratées qui l'ont suspendue l'ont aussi sortie de la mémoire.
                let suivie = self.garde.convs.get(&boite).is_some_and(|g| !g.perdue)
                    && !self.bloquees.contains(&boite)
                    && !self.retours.contains_key(&boite)
                    && self.charger(&boite);
                if let Some(g) = self.garde.convs.get(&boite).filter(|_| suivie) {
                    let e = transport::Evenement::Abonner {
                        boite,
                        lecture: g.lecture,
                        depuis: g.curseur,
                    };
                    self.transport(cx, e, out);
                }
            }
            // Fermée par l'autre : conversation finie, mention gardée.
            Signal::BoiteFermee(b) => {
                if self.garde.convs.contains_key(&b) && !self.bloquees.contains(&b) {
                    let par = if self.est_groupe(&b) {
                        Par::Purge
                    } else {
                        Par::Autre
                    };
                    self.terminer(cx, b, par, out);
                }
            }
            Signal::Fermeture(_) | Signal::CleDifferente => {}
        }
        out.push(Action::Signaler(s));
    }

    fn arreter(&mut self, cx: &Cx, s: Statut, out: &mut Vec<Action>) {
        if self.statut != Statut::Ouverte {
            return;
        }
        self.statut = s;
        self.purge = None;
        // Avant le transport : une lecture de point coupée par l'arrêt n'est pas comptée.
        self.retours.clear();
        self.points.clear();
        self.recreations.clear();
        for demande in std::mem::take(&mut self.creations).into_keys() {
            out.push(Action::Reponse {
                demande,
                resultat: Err(Erreur::Arretee(s)),
            });
        }
        for (demande, _) in std::mem::take(&mut self.listes).into_values().flatten() {
            out.push(Action::Reponse {
                demande,
                resultat: Err(Erreur::Arretee(s)),
            });
        }
        self.aux_canaux(cx, out, |c, _, l| c.arreter(Erreur::Arretee(s), l));
        self.arreter_liens(Erreur::Arretee(s), out);
        self.refermer.clear();
        self.verifs.clear();
        self.lecteurs.clear();
        self.transport(cx, transport::Evenement::Fermer, out);
        let en_cours = std::mem::take(&mut self.cours).into_values().map(|c| c.fin);
        let en_file = std::mem::take(&mut self.files)
            .into_values()
            .flatten()
            .map(|o| o.fin);
        for fin in en_cours.chain(en_file).collect::<Vec<_>>() {
            match fin {
                Fin::Reponse(demande) | Fin::Bloquer(demande) => out.push(Action::Reponse {
                    demande,
                    resultat: Err(Erreur::Arretee(s)),
                }),
                Fin::Lien(d) => out.push(liens::rate(d, Erreur::Arretee(s))),
                _ => {}
            }
        }
        self.convs.clear();
        out.push(Action::Statut(s));
    }

    /// Conversation de `boite` en mémoire, importée de l'état gardé au besoin.
    fn charger(&mut self, boite: &IdBoite) -> bool {
        if self.convs.contains_key(boite) {
            return true;
        }
        let c = self.garde.convs.get(boite).filter(|g| !g.mls.is_empty());
        match c.map(|g| Conversation::importer(&g.mls)) {
            Some(Ok(c)) => {
                self.convs.insert(*boite, c);
                true
            }
            _ => false,
        }
    }

    // ------------------------------------------------------------ file des opérations

    fn ajouter(&mut self, cx: &Cx, boite: IdBoite, sorte: Sorte, fin: Fin, out: &mut Vec<Action>) {
        self.files
            .entry(boite)
            .or_default()
            .push_back(Op { sorte, fin });
        self.suivante(cx, boite, out);
    }

    fn suivante(&mut self, cx: &Cx, boite: IdBoite, out: &mut Vec<Action>) {
        while !self.cours.contains_key(&boite) {
            let retour = self.retours.get(&boite).map(|r| &r.phase);
            if matches!(retour, Some(Phase::Lu(_) | Phase::Cree(..))) {
                self.avancer_retour(cx, boite, out);
                continue;
            }
            // Un retour tient la file, sauf pour l'effacement des copies en clair et le retrait
            // d'un envoi accusé, refusé ou supprimé.
            let passe = |o: &Op| {
                matches!(
                    o.sorte,
                    Sorte::Purger | Sorte::Retirer { .. } | Sorte::Oublier { .. }
                )
            };
            let op = match self.files.get_mut(&boite) {
                Some(f) if retour.is_some() => f.iter().position(passe).and_then(|i| f.remove(i)),
                Some(f) => f.pop_front(),
                None => None,
            };
            let Some(op) = op else {
                if self.files.get(&boite).is_some_and(VecDeque::is_empty) {
                    self.files.remove(&boite);
                }
                return;
            };
            let purge = matches!(op.sorte, Sorte::Purger);
            let rend = matches!(op.sorte, Sorte::Ecrire { .. });
            match self.lancer(cx, boite, op.sorte) {
                Ok(Lance::Effacer(conv, coffre, signale)) => {
                    let cours = Cours {
                        fin: op.fin,
                        purge,
                        rend,
                        attente: Attente::Rangement(0),
                        conv: *conv,
                        pas: VecDeque::new(),
                        rendu: None,
                        coffre: None,
                        efface: Some(signale),
                    };
                    self.cours.insert(boite, cours);
                    match coffre {
                        Some(q) => self.au_coffre(boite, q, out),
                        None => self.ranger(cx, boite, out),
                    }
                }
                Ok(Lance::Ranger(conv, avant, pas)) => {
                    let attente = Attente::Rangement(0);
                    let cours = Cours {
                        fin: op.fin,
                        purge,
                        rend,
                        attente,
                        conv: *conv,
                        pas,
                        rendu: None,
                        coffre: None,
                        efface: None,
                    };
                    self.cours.insert(boite, cours);
                    match avant {
                        Some(Avant::Message(ik, auteur, donnees, minuteur)) => {
                            let remise = self.remettre(boite);
                            out.push(Action::Message {
                                remise,
                                ik,
                                auteur,
                                donnees,
                                minuteur,
                                preuve: None,
                            });
                        }
                        Some(Avant::Dernier(ik, donnees, coffre)) => {
                            let remise = self.remettre(boite);
                            if let Some(c) = self.cours.get_mut(&boite) {
                                c.coffre = Some(coffre);
                            }
                            out.push(Action::Message {
                                remise,
                                ik,
                                auteur: None,
                                donnees,
                                minuteur: 0,
                                preuve: None,
                            });
                        }
                        Some(Avant::Revenu(ik)) => {
                            let remise = self.remettre(boite);
                            out.push(Action::Revenu { remise, ik });
                        }
                        Some(Avant::Coffre(q)) => self.au_coffre(boite, q, out),
                        None => self.ranger(cx, boite, out),
                    }
                }
                Ok(Lance::Retour {
                    ik,
                    apres,
                    curseur,
                    doute,
                }) => self.retour(cx, boite, ik, apres, curseur, doute, op.fin, out),
                Ok(Lance::Rien) => self.finir(cx, op.fin, None, out),
                Err(e) => {
                    self.echouer(cx, boite, op.fin, purge, e, out);
                    if let Erreur::Arretee(s) = e {
                        self.arreter(cx, s, out);
                    }
                }
            }
        }
    }

    /// État `conv` à ranger pour `boite`, puis `pas`.
    fn ecrire(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        fin: Fin,
        conv: Conv,
        pas: VecDeque<Pas>,
        out: &mut Vec<Action>,
    ) {
        let cours = Cours {
            fin,
            purge: false,
            rend: false,
            attente: Attente::Rangement(0),
            conv,
            pas,
            rendu: None,
            coffre: None,
            efface: None,
        };
        self.cours.insert(boite, cours);
        self.ranger(cx, boite, out);
    }

    fn lancer(&mut self, cx: &Cx, boite: IdBoite, sorte: Sorte) -> Result<Lance, Erreur> {
        let ranger = |x: Conv, pas: VecDeque<Pas>| Lance::Ranger(Box::new(x), None, pas);
        let retour = |ik| Lance::Retour {
            ik,
            apres: None,
            curseur: None,
            doute: None,
        };
        match sorte {
            Sorte::Garder(g, pas) => return Ok(ranger(*g, pas)),
            Sorte::Retour(ik) => return Ok(retour(ik)),
            Sorte::Entrer(g, s_conv) => {
                let ik = g.ik_autre;
                let coffre = Avant::Coffre(Coffre::Conversation { ik, s_conv });
                return Ok(Lance::Ranger(g, Some(coffre), VecDeque::new()));
            }
            _ => {}
        }
        let Some(g) = self.garde.convs.get(&boite).cloned() else {
            return match sorte {
                Sorte::Ecrire { .. }
                | Sorte::Profil
                | Sorte::Vignette
                | Sorte::MettreAJour
                | Sorte::Admettre(..)
                | Sorte::Gerer(_) => Err(Erreur::ConversationInconnue),
                _ => Ok(Lance::Rien),
            };
        };
        let rien = VecDeque::new;
        match sorte {
            Sorte::Purger | Sorte::Regarder => return Ok(ranger(g, rien())),
            Sorte::Retirer { id, refus } => {
                let mut x = g;
                x.sortir(&id, refus);
                let part = x.groupe.as_ref().is_some_and(|y| y.depart != Depart::Non);
                return Ok(ranger(x, part.then_some(Pas::Partir).into_iter().collect()));
            }
            Sorte::Oublier { ids, par } => {
                let mut x = g;
                let listes = [
                    Some(&mut x.envois),
                    Some(&mut x.recents),
                    x.retenus.as_mut(),
                ];
                for l in listes.into_iter().flatten() {
                    l.retain_mut(|e| oublier(e, &ids, par.as_ref()));
                }
                return Ok(ranger(x, rien()));
            }
            Sorte::Recevoir { rang, trame } => return self.recevoir(cx, boite, g, rang, &trame),
            Sorte::Relire => {
                return Ok(Lance::Ranger(
                    Box::new(Conv { curseur: 0, ..g }),
                    None,
                    [].into(),
                ));
            }
            // Demande en cours : pas de retour ; retour déjà fait : il attend l'écho de son
            // commit.
            Sorte::Abandonner { inconnue, .. } if g.accepte || !(inconnue || echue(cx, &g)) => {
                return Ok(Lance::Rien);
            }
            Sorte::Finir(par) => return Ok(self.finale(boite, g, par)),
            Sorte::Volatile(_) if g.groupe.is_some() => return Ok(Lance::Rien),
            Sorte::Volatile(_) if !g.accepte || g.retenus.is_some() => return Ok(Lance::Rien),
            Sorte::Volatile(_) if !self.contacts.contains(&g.ik_autre) => return Ok(Lance::Rien),
            // Blocage en cours : aucun appel d'un compte bloqué ne sonne.
            Sorte::Volatile(_) if self.bloquees.contains(&boite) => return Ok(Lance::Rien),
            Sorte::Abandonner { signale, .. } => {
                let signale = signale && self.courante(&boite, &g);
                let s = self
                    .coffre
                    .get(&g.ik_autre)
                    .filter(|_| self.courante(&boite, &g));
                let coffre = s.map(|s| Coffre::Retirer {
                    ik: g.ik_autre,
                    s_conv: s.clone(),
                });
                return Ok(Lance::Effacer(Box::new(g), coffre, signale));
            }
            Sorte::Trou if !g.accepte || g.retenus.is_some() => return Ok(Lance::Rien),
            // Une époque de retard admise : notre dernier point a pu ne pas être posé.
            Sorte::Trou => {
                self.charger(&boite);
                let epoque = self.convs.remove(&boite).map(|c| c.epoque());
                return Ok(Lance::Retour {
                    ik: g.ik_autre,
                    apres: epoque.and_then(|e| e.checked_sub(2)),
                    curseur: None,
                    doute: None,
                });
            }
            _ => {}
        }
        if g.perdue {
            return Err(Erreur::Perdue);
        }
        if !self.charger(&boite) {
            return Err(Erreur::ConversationInconnue);
        }
        match sorte {
            Sorte::Profil => Ok(match self.profil(cx, boite, &g)? {
                Some((x, pas)) => ranger(x, pas),
                None => Lance::Rien,
            }),
            Sorte::Vignette => Ok(match self.montrer_photo(cx, boite, &g)? {
                Some((x, pas)) => ranger(x, pas),
                None => Lance::Rien,
            }),
            // Rejugé à l'exécution : un retour a pu tenir la file des heures.
            Sorte::MettreAJour if cx.maintenant.abs_diff(g.maj) < periode(&g) => Ok(Lance::Rien),
            Sorte::MettreAJour => Ok(match self.mettre_a_jour(cx, boite, &g)? {
                Some((x, pas)) => ranger(x, pas),
                None => Lance::Rien,
            }),
            Sorte::Gerer(gestes) => self.gerer_et_inviter(cx, boite, g, gestes),
            Sorte::Admettre(geste, l, reponse) => {
                let mut x = g;
                if let Some(y) = &mut x.groupe {
                    y.reponses.retain(|r| r.0 != l);
                    y.reponses.push((l, reponse));
                }
                self.gerer_et_inviter(cx, boite, x, vec![geste])
            }
            Sorte::Partir => {
                let mut x = g;
                if let Some(y) = x.groupe.as_mut().filter(|y| y.depart == Depart::Non) {
                    y.depart = Depart::Voulu;
                }
                Ok(ranger(x, [Pas::Partir].into()))
            }
            Sorte::Ecrire {
                donnees,
                minuteur,
                retire,
            } => {
                if !g.accepte {
                    return Err(Erreur::NonAcceptee);
                }
                if (g.groupe.as_ref()).is_some_and(|y| y.depart != Depart::Non) {
                    return Err(Erreur::ConversationInconnue);
                }
                let envoi = Envoi {
                    retire: retire.map(|id| g.actuel(&id)),
                    ..self.chiffrer(cx, boite, donnees, minuteur)?
                };
                let id = envoi.id;
                let mut x = g.clone();
                x.actif = true;
                if let Some(r) = &mut x.retenus {
                    r.push(envoi.clone());
                }
                x.envois.push(envoi);
                let x = self.garder(boite, &g, x)?;
                Ok(ranger(x, [Pas::Deposer(id)].into()))
            }
            Sorte::Appel(clair) => {
                let en_tete = EnTete4 {
                    volatile: true,
                    minuteur: Minuteur::DesLu,
                };
                let c = self
                    .convs
                    .get_mut(&boite)
                    .ok_or(Erreur::ConversationInconnue)?;
                let mls = c.envoyer(&self.identite, &clair).map_err(Erreur::Moteur)?;
                let trames = c.sceller(en_tete, &mls).map_err(Erreur::Moteur)?;
                let trame = trames.first().ok_or(Erreur::PasMaintenant)?.to_vec();
                // État rangé avant l'envoi : une clé de message ne sert qu'une fois. Un appel compte
                // comme un message : les clés de la conversation sont renouvelées.
                let x = Conv {
                    actif: true,
                    ..g.clone()
                };
                let x = self.garder(boite, &g, x)?;
                Ok(ranger(x, [Pas::Volatil(trame)].into()))
            }
            Sorte::Volatile(trame) => {
                // Tout ce qui n'est pas un message : refusé, l'état rangé est relu.
                let Recu::Message { donnees, .. } = self
                    .conv(boite)?
                    .recevoir_trame(0, &trame)
                    .map_err(Erreur::Moteur)?
                else {
                    return Err(Erreur::PasMaintenant);
                };
                let x = self.garder(boite, &g, g.clone())?;
                let appel = |m: &Message| {
                    matches!(
                        m,
                        Message::AppelPresent { .. }
                            | Message::AppelFin { .. }
                            | Message::AppelSignal { .. }
                            | Message::AppelSonne { .. }
                            | Message::AppelRefus { .. }
                    )
                };
                let e = decoder(&donnees).ok().filter(|e| appel(&e.message));
                let pas = e.map(|e| {
                    let tard = matches!(e.message, Message::AppelSonne { .. })
                        && cx.maintenant > e.heure_ms.saturating_add(SONNERIE_VIEILLE);
                    Pas::Appel(Box::new(e.message), tard)
                });
                Ok(ranger(x, pas.into_iter().collect()))
            }
            Sorte::Verifier if g.retenus.is_none() => {
                let epoque = self.conv(boite)?.epoque();
                Ok(Lance::Retour {
                    ik: g.ik_autre,
                    apres: epoque.checked_sub(1),
                    curseur: Some(g.curseur),
                    doute: Some(epoque),
                })
            }
            Sorte::AJour => self.a_jour(cx, boite, g),
            Sorte::Dedoubler => self.dedoubler(cx, boite, g),
            _ => Ok(Lance::Rien),
        }
    }

    fn conv(&mut self, boite: IdBoite) -> Result<&mut Conversation, Erreur> {
        self.convs
            .get_mut(&boite)
            .ok_or(Erreur::ConversationInconnue)
    }

    /// `x` avec l'état MLS courant ; les messages qu'il met en boîte vont aussi aux récents, qui
    /// gardent ceux de l'époque courante et de la précédente.
    fn garder(&mut self, boite: IdBoite, g: &Conv, mut x: Conv) -> Result<Conv, Erreur> {
        let c = self.conv(boite)?;
        x.mls = c.exporter().map_err(Erreur::Moteur)?;
        let epoque = c.epoque();
        let neuf = |e: &&Envoi| e.clair.is_some() && !g.envois.iter().any(|v| v.id == e.id);
        let neufs: Vec<Envoi> = x.envois.iter().filter(neuf).cloned().collect();
        x.recents.extend(neufs.into_iter().map(|e| Envoi {
            trames: Vec::new(),
            ..e
        }));
        x.recents.retain(|e| e.epoque + 1 >= epoque);
        Ok(x)
    }

    /// Message `clair` (enveloppe du salon) chiffré à l'époque courante.
    fn chiffrer(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        clair: Secret,
        minuteur: u8,
    ) -> Result<Envoi, Erreur> {
        let en_tete = Minuteur::depuis(u16::from(minuteur))
            .filter(|m| *m != Minuteur::Controle)
            .map(|minuteur| EnTete4 {
                volatile: false,
                minuteur,
            });
        let (Some(en_tete), Some(echeance)) = (en_tete, echeance(minuteur, cx.maintenant)) else {
            return Err(Erreur::MinuteurRefuse);
        };
        let c = self
            .convs
            .get_mut(&boite)
            .ok_or(Erreur::ConversationInconnue)?;
        let mls = c.envoyer(&self.identite, &clair).map_err(Erreur::Moteur)?;
        let trames = c.sceller(en_tete, &mls).map_err(Erreur::Moteur)?;
        // L'ordre des renvois : jamais avant le précédent, même si l'heure a un peu reculé d'un
        // lancement de l'app à l'autre.
        let g = self.garde.convs.get(&boite).into_iter();
        let l = g.flat_map(|g| g.envois.iter().chain(&g.recents));
        let precedent = l.map(|e| e.depuis).max();
        Ok(Envoi {
            id: nouvel_id().map_err(Erreur::Moteur)?,
            trames: trames.iter().map(|t| t.to_vec()).collect(),
            depuis: cx.maintenant.max(precedent.unwrap_or(0)),
            echeance,
            epoque: c.epoque(),
            clair: Some(clair),
            minuteur,
            profil: false,
            retire: None,
        })
    }

    /// Acceptation due mise en boîte (le premier message de B), puis mise à jour.
    fn profil(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        g: &Conv,
    ) -> Result<Option<(Conv, VecDeque<Pas>)>, Erreur> {
        if !g.profil {
            return Ok(None);
        }
        let mut x = g.clone();
        let mut envois = Vec::new();
        if let Some(signee) = x.entree.take() {
            envois.push(self.envoi_conv(cx, boite, MessageConv::Entree { signee })?);
        }
        envois.extend(self.acceptation(cx, boite, &g.ik_autre)?);
        if let Some(Some(v)) = self.vignette.clone() {
            x.vignette = Some(sha256(&v));
            let image = Some(v);
            envois.push(self.envoi_conv(cx, boite, MessageConv::Vignette { image })?);
        }
        let depots = envois.iter().map(|e| Pas::Deposer(e.id));
        let pas = depots.chain([Pas::MettreAJour]).collect();
        x.envois.extend(envois);
        x.actif = true;
        x.profil = false;
        Ok(Some((self.garder(boite, g, x)?, pas)))
    }

    fn empreinte_vignette(&self) -> Option<[u8; 32]> {
        self.vignette.as_ref()?.as_deref().map(sha256)
    }

    /// L'autre n'a pas notre photo d'aujourd'hui, d'empreinte `e`.
    fn vignette_due(&self, boite: &IdBoite, g: &Conv, e: Option<[u8; 32]>) -> bool {
        let ouverte = self.vignette.is_some()
            && g.vignette != e
            && g.accepte
            && g.groupe.is_none()
            && !g.perdue
            && !g.profil
            && self.en_double(boite, g).is_none();
        ouverte && !self.bloquees.contains(boite)
    }

    fn montrer_photo(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        g: &Conv,
    ) -> Result<Option<(Conv, VecDeque<Pas>)>, Erreur> {
        let image = self.vignette.clone().flatten();
        let e = self.empreinte_vignette();
        if !self.vignette_due(&boite, g, e) {
            return Ok(None);
        }
        let mut x = g.clone();
        x.vignette = e;
        let envoi = self.envoi_conv(cx, boite, MessageConv::Vignette { image })?;
        let pas = [Pas::Deposer(envoi.id)].into();
        x.envois.push(envoi);
        x.actif = true;
        Ok(Some((self.garder(boite, g, x)?, pas)))
    }

    fn montrer_photo_a_tous(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let e = self.empreinte_vignette();
        let dues = self.garde.convs.iter();
        let dues = dues.filter(|(b, g)| self.vignette_due(b, g, e));
        for boite in dues.map(|(b, _)| *b).collect::<Vec<_>>() {
            let deja = |f: &VecDeque<Op>| f.iter().any(|o| matches!(o.sorte, Sorte::Vignette));
            if !self.files.get(&boite).is_some_and(deja) {
                self.ajouter(cx, boite, Sorte::Vignette, Fin::Rien, out);
            }
        }
    }

    fn acceptation(&mut self, cx: &Cx, boite: IdBoite, ik: &Ik) -> Result<Option<Envoi>, Erreur> {
        let Some(cle) = &self.cle else {
            return Ok(None);
        };
        let message = MessageConv::Parle(Parle::signer(cle, jour(cx), ik), self.age);
        self.envoi_conv(cx, boite, message).map(Some)
    }

    /// Message de présentation ou de service, jamais montré.
    fn envoi_conv(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        message: MessageConv,
    ) -> Result<Envoi, Erreur> {
        let e = EnveloppeConv {
            id: nouvel_id().map_err(Erreur::Moteur)?,
            heure_ms: cx.maintenant,
            regle: Regle::Desactive,
            message,
        };
        let clair = encoder_conv(&e).map_err(Erreur::Moteur)?;
        self.envoi_presentation(cx, boite, clair)
    }

    fn envoi_presentation(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        clair: Secret,
    ) -> Result<Envoi, Erreur> {
        Ok(Envoi {
            profil: true,
            retire: None,
            ..self.chiffrer(cx, boite, clair, 1)?
        })
    }

    /// Commit de soi mis en boîte ; `None` : un Commit attend déjà sa fusion.
    fn mettre_a_jour(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        g: &Conv,
    ) -> Result<Option<(Conv, VecDeque<Pas>)>, Erreur> {
        let c = self
            .convs
            .get_mut(&boite)
            .ok_or(Erreur::ConversationInconnue)?;
        let commit = match c.mettre_a_jour(&self.identite) {
            Err(Error::CommitEnCours) => return Ok(None),
            r => r.map_err(Erreur::Moteur)?,
        };
        self.commettre(cx, boite, g, g.clone(), &commit).map(Some)
    }

    /// Notre Commit `commit` mis en boîte.
    fn commettre(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        g: &Conv,
        mut x: Conv,
        commit: &[u8],
    ) -> Result<(Conv, VecDeque<Pas>), Erreur> {
        let envois = self.sceller(cx, boite, commit)?;
        let pas = envois.iter().map(|e| Pas::Deposer(e.id)).collect();
        x.envois.extend(envois);
        x.actif = false;
        x.maj = cx.maintenant;
        Ok((self.garder(boite, g, x)?, pas))
    }

    /// Un envoi par dépôt : 16 trames au plus chacun.
    fn sceller(&mut self, cx: &Cx, boite: IdBoite, commit: &[u8]) -> Result<Vec<Envoi>, Erreur> {
        let c = self.conv(boite)?;
        let trames = c
            .sceller(EN_TETE4_CONTROLE, commit)
            .map_err(Erreur::Moteur)?;
        let epoque = c.epoque();
        let envoi = |trames: &[Vec<u8>]| {
            Ok(Envoi {
                id: nouvel_id().map_err(Erreur::Moteur)?,
                trames: trames.to_vec(),
                depuis: cx.maintenant,
                echeance: cx.maintenant,
                epoque,
                clair: None,
                minuteur: 0,
                profil: false,
                retire: None,
            })
        };
        trames.chunks(TRAMES_DEPOT).map(envoi).collect()
    }

    /// Clairs de `l` rechiffrés à l'époque courante (un par clair, dans l'ordre), et les
    /// messages à retirer au lieu d'être rechiffrés : minuteur fini (sans clair), ou liés au téléphone
    /// (`est_du_telephone`) si la conversation vient d'être reprise (`reprise`), peut-être d'un autre
    /// téléphone (D42-200).
    fn rechiffrer(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        l: &[Envoi],
        reprise: bool,
    ) -> Result<(Vec<Envoi>, Devenus), Erreur> {
        let mut faits: Vec<(&Secret, Id)> = Vec::new();
        let (mut refaits, mut devenus) = (Vec::new(), Vec::new());
        for e in l {
            match &e.clair {
                Some(clair) if !e.echu(cx.maintenant) && !(reprise && est_du_telephone(clair)) => {
                    if let Some((_, id)) = faits.iter().find(|f| f.0 == clair) {
                        devenus.push((e.id, Some(*id)));
                    } else {
                        let refait = self.chiffrer(cx, boite, clair.clone(), e.minuteur)?;
                        faits.push((clair, refait.id));
                        devenus.push((e.id, Some(refait.id)));
                        refaits.push(Envoi {
                            depuis: e.depuis,
                            echeance: e.echeance,
                            profil: e.profil,
                            retire: e.retire,
                            ..refait
                        });
                    }
                }
                _ if e.minuteur != 0 => devenus.push((e.id, None)),
                _ => {}
            }
        }
        Ok((refaits, devenus))
    }

    fn recevoir(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        g: Conv,
        rang: u64,
        trame: &[u8],
    ) -> Result<Lance, Erreur> {
        let seul = |g: Conv| Lance::Ranger(Box::new(Conv { curseur: rang, ..g }), None, [].into());
        let retour = |apres| Lance::Retour {
            ik: g.ik_autre,
            apres,
            curseur: Some(rang),
            doute: None,
        };
        if !self.charger(&boite) {
            return Ok(if g.accepte { retour(None) } else { seul(g) });
        }
        let c = self.conv(boite)?;
        let r = match c.recevoir_trame(rang, trame) {
            Ok(r) => r,
            Err(e) => {
                let ep = c.epoque();
                self.convs.remove(&boite);
                return match e {
                    // Un Commit de l'autre est passé avant notre retour : point d'une époque
                    // plus haute.
                    Error::EntreePerdue if g.accepte => Ok(retour(ep.checked_sub(1))),
                    Error::AutreCopie if g.accepte && self.confirmees.get(&boite) != Some(&ep) => {
                        Ok(Lance::Retour {
                            ik: g.ik_autre,
                            apres: ep.checked_sub(1),
                            curseur: Some(rang),
                            doute: Some(u64::MAX),
                        })
                    }
                    // Commit manqué (trame d'une époque à venir).
                    Error::EpoquePerdue if g.accepte => Ok(retour(Some(ep))),
                    // Un autre appareil du compte est revenu par le point : relu au rattrapage
                    // (on vient d'ouvrir), on reprend la conversation ; en direct, on s'arrête,
                    // rien d'écrit (un seul appareil à la fois).
                    Error::AutreAppareil if g.accepte => {
                        if self.rattrapees.contains(&boite) {
                            Err(Erreur::Arretee(Statut::AutreAppareil))
                        } else {
                            Ok(retour(Some(ep)))
                        }
                    }
                    // Illisible, hostile, ou refus imprévu du moteur : seul son curseur compte.
                    _ => Ok(seul(g)),
                };
            }
        };
        let mut x = g.clone();
        x.curseur = rang;
        let mut pas = VecDeque::new();
        let mut avant = None;
        match r {
            Recu::Message { donnees, minuteur } => {
                x.actif = true;
                let id = id_de(&donnees);
                let doublon = id.is_some_and(|id| g.vus.contains(&id));
                if let Some(id) = id.filter(|_| !doublon) {
                    noter_vu(&mut x, id);
                }
                let parle = parle(&donnees);
                // Sans elle, il ne serait pas signalable : l'acceptation ne compte pas.
                let accepte = (parle.clone().filter(|_| !g.accepte)).filter(|(p, _)| {
                    let nous = self.cle.as_ref().map(CleIdentite::ik);
                    nous.is_some_and(|nous| p.vaut(&g.ik_autre, &nous, jour(cx)))
                });
                if let Some(cle) = g.annuaire
                    && let Some(nom) = nom_signe(cx, &donnees, &cle, &g.ik_autre)
                {
                    x.pseudo = nom;
                }
                x.accepte |= accepte.is_some();
                if self.en_double(&boite, &g).is_some() && est(&donnees, &MessageConv::Fin) {
                    x.quittee_par_lui = true;
                } else if let Some((parle, age)) = accepte
                    && self.en_double(&boite, &x).is_none()
                {
                    // Acceptation : contact et `S_conv` au coffre avant l'état.
                    avant = Some(Avant::Coffre(Coffre::Contact {
                        ik: g.ik_autre,
                        pseudo: g.pseudo.clone(),
                        jetable: g.jetable,
                        hors: g.hors,
                        verifie: g.qr,
                        s_conv: Zeroizing::new(*self.conv(boite)?.s_conv()),
                        parle,
                        mois: age
                            .zip(g.annuaire)
                            .and_then(|(a, cle)| lire_age(&a, &g.ik_autre, &cle).ok()),
                    }));
                } else if !doublon
                    && g.accepte
                    && [MessageConv::Adieu, MessageConv::Fin]
                        .iter()
                        .any(|m| est(&donnees, m))
                {
                    // Compte de l'autre supprimé (`adieu` : ses messages s'effacent) ou une de ses identités (`fin` :
                    // chacun à son heure) : la conversation est finie. Notre blocage en cours l'emporte.
                    if !self.bloquees.contains(&boite) {
                        let coffre = self.coffre_final(boite, &g, Par::Purge);
                        x.perdue = true;
                        avant = Some(Avant::Dernier(g.ik_autre, donnees, coffre));
                        pas.extend([Pas::Lacher, Pas::Terminee]);
                    }
                } else if !doublon
                    && g.accepte
                    && let Some(mot) = dernier_mot(&donnees)
                {
                    if self.contacts.contains(&g.ik_autre) && !self.bloquees.contains(&boite) {
                        pas.push_back(Pas::Appel(Box::new(mot), false));
                    }
                } else if g.accepte
                    && let Some(groupe) = accord(&donnees)
                {
                    let sur =
                        self.contacts.contains(&g.ik_autre) && !self.bloquees.contains(&boite);
                    let groupe = self.a_propose(&groupe, &g.ik_autre).filter(|_| sur);
                    pas.extend(groupe.filter(|_| !doublon).map(Pas::Presenter));
                } else if !doublon && parle.is_none() && g.accepte {
                    let minuteur = minuteur.map_or(0, |m| m as u8);
                    avant = Some(Avant::Message(g.ik_autre, None, donnees, minuteur));
                }
            }
            Recu::MessageGroupe {
                auteur,
                donnees,
                minuteur,
            } => {
                x.actif = true;
                let e = decoder(&donnees).ok().filter(|e| !g.vus.contains(&e.id));
                match e.map(|e| (e.id, e.message)) {
                    None => {}
                    Some((_, Message::Depart)) => {
                        pas.extend(self.membre_parti(boite, &mut x, auteur))
                    }
                    Some((id, _)) => {
                        noter_vu(&mut x, id);
                        let proposition = candidat(&donnees);
                        if proposition.is_some() && !self.proposition_permise(&boite, &auteur) {
                            return Ok(seul(x));
                        }
                        if let (Some(c), Some(y)) = (proposition, &mut x.groupe)
                            && let Some(geste) = self.accepter_seule(&boite, auteur, c)
                        {
                            y.gestes.push(geste);
                            if self.transport.pret(&boite) {
                                pas.push_back(Pas::Gerer);
                            }
                        }
                        let minuteur = minuteur.map_or(0, |m| m as u8);
                        avant = Some(Avant::Message(g.ik_autre, Some(auteur), donnees, minuteur));
                    }
                }
            }
            Recu::Exclu => {
                self.finies.insert(boite, Par::Purge);
                return Ok(self.finale(boite, g, Par::Purge));
            }
            Recu::Commit {
                de_nous,
                notre_abandonne,
                ..
            } if g.groupe.is_some() => {
                pas = self.commit_groupe(&mut x, de_nous, notre_abandonne);
                // Pendant le rattrapage : une seule fois, à la fin (`a_jour`).
                if self.transport.pret(&boite) {
                    let en_vol = self.transport.en_vol(&boite);
                    self.rajeunir(cx, boite, &mut x, en_vol)?;
                    pas.extend(pas_dus(&x));
                }
            }
            Recu::Commit {
                de_nous,
                notre_abandonne,
                externe,
            } => {
                if externe && !de_nous {
                    avant = g.accepte.then_some(Avant::Revenu(g.ik_autre));
                    // Peut-être un téléphone neuf, sans notre photo.
                    x.vignette = None;
                    // Retour de l'autre par le point : il n'a jamais eu l'époque quittée ; nos
                    // messages de cette époque, en attente ou déjà remis, sont rechiffrés et
                    // renvoyés.
                    let ep = self.conv(boite)?.epoque();
                    let remis = |e: &&Envoi| !g.envois.iter().any(|v| v.id == e.id);
                    let l = g.recents.iter().filter(remis).chain(&g.envois);
                    let mut vieux: Vec<Envoi> = l.filter(|e| e.epoque < ep).cloned().collect();
                    vieux.sort_by_key(|e| e.depuis);
                    let (refaits, devenus) = self.rechiffrer(cx, boite, &vieux, true)?;
                    x.envois.retain(|e| e.epoque >= ep);
                    pas.extend(refaits.iter().map(|e| Pas::Deposer(e.id)));
                    x.envois.extend(refaits);
                    noter(&mut x, devenus);
                } else {
                    if notre_abandonne {
                        x.envois.retain(|e| e.minuteur != 0);
                    }
                    // Pendant le rattrapage : une seule fois, à la fin (`a_jour`).
                    if self.transport.pret(&boite) {
                        let en_vol = self.transport.en_vol(&boite);
                        self.rajeunir(cx, boite, &mut x, en_vol)?;
                    }
                }
                if notre_abandonne {
                    pas.push_back(Pas::MettreAJour);
                }
                if de_nous {
                    x.retenus = None;
                }
                x.point_du = true;
                pas.push_back(Pas::Point);
            }
            Recu::EnCours | Recu::Ignore => {}
        }
        let x = self.garder(boite, &g, x)?;
        Ok(Lance::Ranger(Box::new(x), avant, pas))
    }

    /// Le serveur répond, et tout n'est pas encore relu : un message scellé maintenant le serait
    /// peut-être sous des clés que l'autre n'a plus.
    pub(crate) fn en_retard(&self) -> bool {
        let mut l = self.garde.convs.iter();
        let relues = l.all(|(b, g)| !g.accepte || g.perdue || self.transport.pret(b));
        let calme = self.cours.is_empty() && self.files.is_empty();
        self.transport.relie() && !(relues && calme)
    }

    /// L'identité finit : ce dernier message pour chaque conversation acceptée. Perdue, en retour par
    /// le point ou bloquée : rien, l'autre garde une discussion muette. Groupe : notre départ, après la
    /// nomination d'un remplaçant si nous étions seuls à administrer.
    pub(crate) fn adieux(&mut self, cx: &Cx, message: &MessageConv) -> Vec<Adieu> {
        let l = self.garde.convs.iter().filter(|(b, g)| {
            g.accepte && !g.perdue && g.retenus.is_none() && !self.bloquees.contains(*b)
        });
        let l: Vec<_> = (l.map(|(b, g)| (*b, g.ecriture, g.membre()))).collect();
        let adieu = |(boite, ecriture, membre): (IdBoite, Jeton, Option<Jeton>)| {
            let clair = if membre.is_some() {
                depart(cx)
            } else {
                encoder_conv(&EnveloppeConv {
                    id: nouvel_id().ok()?,
                    heure_ms: cx.maintenant,
                    regle: Regle::Desactive,
                    message: message.clone(),
                })
            };
            if !self.charger(&boite) {
                return None;
            }
            // Scellé avant le Commit, déposé après : lu à l'époque d'avant.
            let e = self.chiffrer(cx, boite, clair.ok()?, SEPT_JOURS).ok()?;
            let depart = (e.id, DernierMot::Trames(e.trames));
            let mots = match self.succession(&boite) {
                Succession::Seuls if membre.is_some() => vec![(e.id, DernierMot::Fermer)],
                Succession::A(ik) => {
                    let mut l = self.passer_la_main(cx, boite, ik).unwrap_or_default();
                    l.push(depart);
                    l
                }
                _ => vec![depart],
            };
            let dit = |(id, quoi)| Adieu {
                id,
                ecriture,
                membre,
                quoi,
            };
            Some(mots.into_iter().map(dit).collect::<Vec<_>>())
        };
        let mut l: Vec<Adieu> = l.into_iter().filter_map(adieu).flatten().collect();
        l.extend(self.canaux.adieux());
        l
    }

    /// Coffre, puis effacement. Par l'autre : mention gardée ; par nous : bloqué, contact retiré.
    fn finale(&self, boite: IdBoite, g: Conv, par: Par) -> Lance {
        let coffre = self.coffre_final(boite, &g, par);
        Lance::Effacer(Box::new(g), Some(coffre), false)
    }

    fn coffre_final(&self, boite: IdBoite, g: &Conv, par: Par) -> Coffre {
        let ik = g.ik_autre;
        let de_la_boite = |s: &&Zeroizing<[u8; 32]>| *cles_boite(s).boite() == boite;
        let s_conv = self.coffre.get(&ik).filter(de_la_boite).cloned();
        match par {
            _ if g.groupe.is_some() => Coffre::Terminee { ik, s_conv },
            Par::Autre => Coffre::Bloque { ik, s_conv },
            Par::Purge => Coffre::Terminee { ik, s_conv },
            Par::Nous => Coffre::Bloquer {
                ik,
                s_conv,
                nom: self.noms.get(&ik).cloned().unwrap_or_default(),
            },
        }
    }

    /// Rattrapage fini : envois en attente remis à l'époque courante ; point dû posé. Base neuve : ce
    /// que l'autre n'a peut-être jamais eu est redéposé (il écarte ce qu'il a déjà lu), et le point aussi.
    fn a_jour(&mut self, cx: &Cx, boite: IdBoite, g: Conv) -> Result<Lance, Erreur> {
        let mut x = g.clone();
        x.base = self.base.or(g.base);
        if self.deplacee(&boite) {
            if g.groupe.is_some() {
                // Plusieurs auteurs mêleraient leurs morceaux : le point suit le prochain Commit.
                (x.actif, x.maj) = (true, 0);
            } else {
                x.point_du = true;
            }
            let (refaits, devenus) = self.rechiffrer(cx, boite, &a_redire(&g), false)?;
            x.envois.retain(|e| e.clair.is_none());
            x.envois.extend(refaits);
            noter(&mut x, devenus);
        }
        let point = x.point_du && !self.points.contains_key(&boite);
        let mut pas = pas_dus(&x);
        if !self.rajeunir(cx, boite, &mut x, None)? && !point && pas.is_empty() && x.base == g.base
        {
            return Ok(Lance::Rien);
        }
        let x = self.garder(boite, &g, x)?;
        if point && g.groupe.is_none() {
            pas.push_back(Pas::Point);
        }
        Ok(Lance::Ranger(Box::new(x), None, pas))
    }

    /// Le premier message en attente d'une époque passée et tous ceux qui le suivent, rechiffrés
    /// depuis leur clair dans le même ordre ; Commits d'une époque passée retirés. L'autre lit une
    /// époque de retard au plus, et son prochain Commit peut arriver avant nos messages : on
    /// n'attend pas la deuxième. Sans clair (minuteur fini), un message part tel quel tant qu'il a
    /// une chance d'être lu. `en_vol` : envoi que le serveur a peut-être déjà, laissé tel quel.
    fn rajeunir(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        x: &mut Conv,
        en_vol: Option<Id>,
    ) -> Result<bool, Erreur> {
        let epoque = self.conv(boite)?.epoque();
        let clair = |e: &Envoi| e.clair.is_some() && !e.echu(cx.maintenant);
        let vieux = |e: &Envoi| {
            let retard = u64::from(e.minuteur != 0 && !clair(e));
            e.epoque + retard < epoque && Some(e.id) != en_vol
        };
        let Some(debut) = x.envois.iter().position(vieux) else {
            return Ok(false);
        };
        for e in x.envois.split_off(debut) {
            if vieux(&e) || clair(&e) {
                let (refait, devenus) = self.rechiffrer(cx, boite, &[e], false)?;
                x.envois.extend(refait);
                noter(x, devenus);
            } else {
                x.envois.push(e);
            }
        }
        Ok(true)
    }

    /// Conversation en double, toujours lue. Celui qui a créé l'autre sait en premier que les deux
    /// sont acceptées : il y dépose `fin`, son dernier message ici ; l'autre répond de même. Chacun
    /// l'efface quand tout est lu et déposé, ou au bout de 29 jours.
    fn dedoubler(&mut self, cx: &Cx, boite: IdBoite, g: Conv) -> Result<Lance, Erreur> {
        let Some(reste) = self.en_double(&boite, &g) else {
            return Ok(Lance::Rien);
        };
        let lue = g.quittee && g.quittee_par_lui && g.envois.is_empty();
        if lue || cx.maintenant.saturating_sub(g.cree) >= ABANDON_DEMANDE {
            return Ok(Lance::Effacer(Box::new(g), None, false));
        }
        if g.quittee || !(reste.demandee || g.quittee_par_lui) {
            return Ok(Lance::Rien);
        }
        // Une acceptation arrivée pendant l'autre a pu laisser celui-ci au coffre.
        let (ik, mls) = (g.ik_autre, reste.mls.clone());
        let reste = Conversation::importer(&mls).map_err(Erreur::Moteur)?;
        let s_conv = Zeroizing::new(*reste.s_conv());
        let envoi = self.envoi_conv(cx, boite, MessageConv::Fin)?;
        let id = envoi.id;
        let mut x = g.clone();
        x.envois.push(envoi);
        x.quittee = true;
        let x = self.garder(boite, &g, x)?;
        let coffre = Avant::Coffre(Coffre::Conversation { ik, s_conv });
        let pas = [Pas::Deposer(id)].into();
        Ok(Lance::Ranger(Box::new(x), Some(coffre), pas))
    }

    fn remettre(&mut self, boite: IdBoite) -> u64 {
        self.numero += 1;
        if let Some(c) = self.cours.get_mut(&boite) {
            c.attente = Attente::Remise(self.numero);
        }
        self.numero
    }

    fn au_coffre(&mut self, boite: IdBoite, quoi: Coffre, out: &mut Vec<Action>) {
        self.numero += 1;
        if let Some(c) = self.cours.get_mut(&boite) {
            c.attente = Attente::Coffre(self.numero);
            c.coffre = Some(quoi.clone());
        }
        out.push(Action::Coffre {
            ecriture: self.numero,
            quoi,
        });
    }

    /// Le coffre tel que l'app vient de l'écrire.
    fn noter(&mut self, quoi: Coffre) {
        match quoi {
            Coffre::Canal(_) | Coffre::RetirerCanal { .. } => {}
            Coffre::Conversation { ik, s_conv } => {
                if id_groupe(&s_conv) == ik {
                    self.contacts.insert(ik);
                }
                self.coffre.insert(ik, s_conv);
            }
            Coffre::Retirer { ik, s_conv } => {
                if self.coffre.get(&ik) == Some(&s_conv) {
                    self.coffre.remove(&ik);
                }
            }
            Coffre::Contact { ik, s_conv, .. } => {
                self.coffre.insert(ik, s_conv);
                self.contacts.insert(ik);
            }
            Coffre::Bloque { ik, s_conv }
            | Coffre::Terminee { ik, s_conv }
            | Coffre::Bloquer { ik, s_conv, .. } => {
                if s_conv.is_some() && self.coffre.get(&ik) == s_conv.as_ref() {
                    self.coffre.remove(&ik);
                    self.contacts.remove(&ik);
                }
            }
        }
    }

    fn coffre_ecrit(
        &mut self,
        cx: &Cx,
        ecriture: u64,
        resultat: Result<(), Erreur>,
        out: &mut Vec<Action>,
    ) {
        if canaux::NUMEROS.contains(&ecriture) {
            return self.aux_canaux(cx, out, |c, _, l| c.coffre_ecrit(cx, ecriture, resultat, l));
        }
        let creation = |c: &Creation| matches!(c.etat, Etat::Coffre(n) if n == ecriture);
        if let Some(d) = self
            .creations
            .iter()
            .find(|(_, c)| creation(c))
            .map(|(d, _)| *d)
        {
            return self.creation_au_coffre(cx, d, resultat, out);
        }
        let attendue = |c: &Cours| matches!(c.attente, Attente::Coffre(n) if n == ecriture);
        let Some(boite) = self
            .cours
            .iter()
            .find(|(_, c)| attendue(c))
            .map(|(b, _)| *b)
        else {
            return;
        };
        let Err(e) = resultat else {
            if let Some(q) = self.cours.get_mut(&boite).and_then(|c| c.coffre.take()) {
                self.noter(q);
            }
            return self.ranger(cx, boite, out);
        };
        if let Some(c) = self.cours.remove(&boite) {
            self.echouer(cx, boite, c.fin, c.purge, e, out);
        }
        self.suivante(cx, boite, out);
    }

    fn remis(&mut self, cx: &Cx, remise: u64, ok: bool, out: &mut Vec<Action>) {
        if canaux::NUMEROS.contains(&remise) {
            return self.aux_canaux(cx, out, |c, _, l| c.remis(cx, remise, ok, l));
        }
        let attendue = |c: &Cours| matches!(c.attente, Attente::Remise(n) if n == remise);
        let Some(boite) = self
            .cours
            .iter()
            .find(|(_, c)| attendue(c))
            .map(|(b, _)| *b)
        else {
            return;
        };
        if ok {
            return match self.cours.get_mut(&boite).and_then(|c| c.coffre.take()) {
                Some(q) => self.au_coffre(boite, q, out),
                None => self.ranger(cx, boite, out),
            };
        }
        if let Some(c) = self.cours.remove(&boite) {
            self.echouer(cx, boite, c.fin, c.purge, Erreur::Rangement, out);
        }
        self.suivante(cx, boite, out);
    }

    /// Copies en clair échues effacées, puis état donné à ranger.
    fn ranger(&mut self, cx: &Cx, boite: IdBoite, out: &mut Vec<Action>) {
        let Some(c) = self.cours.get_mut(&boite) else {
            return;
        };
        self.numero += 1;
        c.attente = Attente::Rangement(self.numero);
        if c.efface.is_some() {
            return out.push(Action::Effacer {
                ecriture: self.numero,
                boite,
            });
        }
        c.conv.purger_clairs(cx.maintenant);
        let (octets, fin) = (ecrit(&c.conv, &self.compte), fin_des_copies(&c.conv));
        let version = self.versions.get(&boite).copied().unwrap_or(0);
        out.push(Action::Ranger {
            ecriture: self.numero,
            boite,
            octets,
            version,
            fin,
        });
    }

    fn range(&mut self, cx: &Cx, ecriture: u64, issue: Issue, out: &mut Vec<Action>) {
        if canaux::NUMEROS.contains(&ecriture) {
            if issue == Issue::Conflit && self.canaux.range_attendu(ecriture) {
                return self.arreter(cx, Statut::Conflit, out);
            }
            return self.aux_canaux(cx, out, |c, _, l| c.range(cx, ecriture, issue, l));
        }
        if self.entree_rangee(cx, ecriture, issue, out) {
            return;
        }
        let attendue = |c: &Cours| matches!(c.attente, Attente::Rangement(n) if n == ecriture);
        let Some(boite) = self
            .cours
            .iter()
            .find(|(_, c)| attendue(c))
            .map(|(b, _)| *b)
        else {
            return;
        };
        if issue != Issue::Ok {
            if issue != Issue::Conflit {
                self.echecs += 1;
            }
            // Contact déjà au coffre, mais l'autre n'en sait rien avant notre profil : sans ces
            // premières écritures, rien ne partirait entre nous avant la prochaine ouverture.
            let garde = self.garde.convs.get(&boite);
            let neuve = |c: &Cours| c.conv.accepte && garde.is_none_or(|g| g.profil);
            let retenter = issue != Issue::Conflit && self.echecs < ECHECS;
            if retenter && self.cours.get(&boite).is_some_and(neuve) {
                return self.ranger(cx, boite, out);
            }
            let Some(c) = self.cours.remove(&boite) else {
                return;
            };
            self.echouer(cx, boite, c.fin, c.purge, Erreur::Rangement, out);
            if issue == Issue::Conflit {
                self.arreter(cx, Statut::Conflit, out);
            } else if self.echecs >= ECHECS {
                self.arreter(cx, Statut::Stockage, out);
            }
            return self.suivante(cx, boite, out);
        }
        self.echecs = 0;
        if let Some(signale) = self.cours.get(&boite).and_then(|c| c.efface) {
            // Demande abandonnée : état effacé, boîte lâchée ; une nouvelle demande au même
            // compte est permise.
            self.versions.remove(&boite);
            self.convs.remove(&boite);
            self.points.remove(&boite);
            self.refusees.remove(&boite);
            self.transport(cx, transport::Evenement::Oublier { boite }, out);
            if let Some(g) = self.garde.convs.remove(&boite) {
                self.demandees.remove(&g.ik_autre);
                if signale {
                    self.abandonnees.insert(g.ik_autre);
                }
                let groupe = g.accepte && g.groupe.is_some();
                if groupe || self.finies.get(&boite) == Some(&Par::Purge) {
                    out.push(Action::Terminee { ik: g.ik_autre });
                }
            }
            if let Some(c) = self.cours.remove(&boite) {
                self.finir(cx, c.fin, None, out);
            }
            self.debloquer(boite, out);
            return self.suivante(cx, boite, out);
        }
        *self.versions.entry(boite).or_insert(0) += 1;
        if let Some(c) = self.cours.get_mut(&boite) {
            if c.purge {
                self.attente_purge = ATTENTE_MIN;
            }
            self.garde.convs.insert(boite, c.conv.clone());
        }
        self.planifier(cx, None);
        self.poursuivre(cx, boite, out);
    }

    /// Ce qui suit un rangement, jusqu'au rangement suivant ou à la fin de l'opération.
    fn poursuivre(&mut self, cx: &Cx, boite: IdBoite, out: &mut Vec<Action>) {
        while let Some(pas) = self.cours.get_mut(&boite).and_then(|c| c.pas.pop_front()) {
            let Some(g) = self.garde.convs.get(&boite).cloned() else {
                break;
            };
            let suite = match pas {
                Pas::Abonner => {
                    let e = transport::Evenement::Abonner {
                        boite,
                        lecture: g.lecture,
                        depuis: g.curseur,
                    };
                    self.transport(cx, e, out);
                    Ok(None)
                }
                Pas::Deposer(id) => {
                    if let Some(c) = self.cours.get_mut(&boite).filter(|c| c.rend) {
                        c.rendu.get_or_insert(id);
                    }
                    self.transport(cx, transport::Evenement::Envoyer { boite, id }, out);
                    Ok(None)
                }
                Pas::Profil => self.profil(cx, boite, &g),
                Pas::MettreAJour => self.mettre_a_jour(cx, boite, &g),
                Pas::Gerer => self.gerer(cx, boite, &g, &[]),
                Pas::Partir => self.partir(cx, boite, &g, out),
                Pas::Lecteurs => {
                    self.poser_lecteurs(cx, boite, out);
                    Ok(None)
                }
                Pas::Lien => {
                    self.poser_lien(cx, boite, out);
                    Ok(None)
                }
                Pas::Reponses => {
                    self.envoyer_reponses(cx, boite, out);
                    Ok(None)
                }
                Pas::Inviter(ik) => {
                    self.inviter(cx, boite, ik, out);
                    Ok(None)
                }
                Pas::Proposer(ik) => {
                    self.proposer(cx, boite, ik, out);
                    Ok(None)
                }
                Pas::Presenter(groupe) => {
                    self.presenter(cx, groupe, &g, out);
                    Ok(None)
                }
                Pas::Fiche => {
                    out.push(Action::Groupe { ik: g.ik_autre });
                    Ok(None)
                }
                Pas::Point => {
                    self.poser_point(cx, boite, ATTENTE_MIN, out);
                    Ok(None)
                }
                Pas::Retour => Ok(self.borner(cx, boite).map(|fin| {
                    if let Some(c) = self.cours.get_mut(&boite) {
                        c.fin = fin;
                    }
                    (Conv { perdue: true, ..g }, [Pas::Lacher].into())
                })),
                Pas::Volatil(trame) => {
                    self.transport(cx, transport::Evenement::Volatil { boite, trame }, out);
                    Ok(None)
                }
                Pas::Appel(message, tard) => {
                    out.push(Action::Appel {
                        ik: g.ik_autre,
                        message,
                        tard,
                    });
                    Ok(None)
                }
                Pas::Rentre => {
                    out.push(Action::Rentre { ik: g.ik_autre });
                    Ok(None)
                }
                Pas::Manque => {
                    out.push(Action::Manque { ik: g.ik_autre });
                    Ok(None)
                }
                Pas::Terminee => {
                    out.push(Action::Terminee { ik: g.ik_autre });
                    Ok(None)
                }
                Pas::Lacher => {
                    self.convs.remove(&boite);
                    self.demandees.remove(&g.ik_autre);
                    self.points.remove(&boite);
                    self.transport(cx, transport::Evenement::Oublier { boite }, out);
                    if self.finies.contains_key(&boite) && g.groupe.is_some() {
                        self.terminer(cx, boite, Par::Purge, out);
                    }
                    Ok(None)
                }
            };
            // Arrêtée pendant le pas (conflit vu par le transport) : l'opération est déjà rendue.
            let Some(c) = self.cours.get_mut(&boite) else {
                return;
            };
            match suite {
                Ok(None) => {}
                Ok(Some((conv, mut pas))) => {
                    c.conv = conv;
                    pas.append(&mut c.pas);
                    c.pas = pas;
                    return self.ranger(cx, boite, out);
                }
                Err(e) => {
                    let (fin, purge) = (c.fin, c.purge);
                    self.cours.remove(&boite);
                    self.echouer(cx, boite, fin, purge, e, out);
                    return self.suivante(cx, boite, out);
                }
            }
        }
        if let Some(c) = self.cours.remove(&boite) {
            self.finir(cx, c.fin, c.rendu, out);
        }
        self.suivante(cx, boite, out);
    }

    fn finir(&mut self, cx: &Cx, fin: Fin, rendu: Option<Id>, out: &mut Vec<Action>) {
        match fin {
            Fin::Rien => {}
            Fin::Reponse(demande) => out.push(Action::Reponse {
                demande,
                resultat: Ok(rendu),
            }),
            Fin::Etape(etape) => self.fait(cx, etape, Issue::Ok, out),
            Fin::Creation(d) => self.demander_jeton(d, out),
            Fin::Entree(demande) => self.effacer_entree(demande, out),
            Fin::Lien(demande) => self.rendre_lien(demande, Ok(()), out),
            Fin::Bloquer(demande) => out.push(Action::Reponse {
                demande,
                resultat: Ok(None),
            }),
        }
    }

    /// Opération ratée : la conversation en mémoire est oubliée, relue de l'état rangé.
    fn echouer(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        fin: Fin,
        purge: bool,
        e: Erreur,
        out: &mut Vec<Action>,
    ) {
        if purge && self.statut == Statut::Ouverte {
            self.purge = Some(cx.t + self.attente_purge);
            self.attente_purge = (self.attente_purge * 2).min(ATTENTE_MAX);
        }
        // L'effacement des copies en clair ne touche ni la conversation ni un retour en cours.
        let mut fins = vec![fin];
        if !purge {
            self.convs.remove(&boite);
            fins.extend(self.retours.remove(&boite).map(|r| r.fin));
        }
        for fin in fins {
            match fin {
                // La réponse se relit au serveur.
                Fin::Rien | Fin::Entree(_) => {}
                Fin::Reponse(demande) | Fin::Bloquer(demande) => out.push(Action::Reponse {
                    demande,
                    resultat: Err(e),
                }),
                Fin::Etape(etape) => self.fait(cx, etape, Issue::Echec, out),
                Fin::Creation(d) => self.rater_creation(cx, d, e, true, out),
                Fin::Lien(demande) => self.rendre_lien(demande, Err(e), out),
            }
        }
    }

    // ------------------------------------------------------------ point de reprise, retour

    /// Point de reprise de l'époque courante, renvoyé (attente doublée jusqu'à 60 s) tant que
    /// l'erreur est passagère ; refus du moteur (Commit en attente : le point suit sa fusion) ou
    /// du serveur : abandonné jusqu'au Commit suivant.
    fn poser_point(&mut self, cx: &Cx, boite: IdBoite, attente: u64, out: &mut Vec<Action>) {
        self.points.remove(&boite);
        // Un retour en cours pose son point lui-même, à sa fin.
        if !self.retours.contains_key(&boite) {
            self.charger(&boite);
        }
        let (Some(c), Some(g)) = (self.convs.get(&boite), self.garde.convs.get(&boite)) else {
            return;
        };
        // Un groupe n'a le point que de l'auteur de son dernier Commit : les morceaux de deux auteurs
        // ne feraient pas un point. Ceux du même se refont à l'identique. La liste d'abord : un membre
        // retiré n'y est plus quand le point arrive, et ne le remplace pas par un faux.
        if (g.groupe.as_ref()).is_some_and(|y| !g.point_du || y.lecteurs_dus) {
            return;
        }
        let cles = (g.ecriture, g.membre());
        if let Ok(point) = c.point(&self.identite) {
            self.poser_morceau(cx, boite, attente, cles, point.into(), out);
        }
    }

    fn poser_morceau(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        attente: u64,
        (ecriture, membre): (Jeton, Option<Jeton>),
        mut morceaux: VecDeque<Vec<u8>>,
        out: &mut Vec<Action>,
    ) {
        let (Some(point), Ok(id)) = (morceaux.pop_front(), nouvel_id()) else {
            return;
        };
        self.points
            .insert(boite, (attente, Pose::Demande(id, morceaux)));
        let e = transport::Evenement::PoserPoint {
            id,
            ecriture,
            membre,
            point,
        };
        self.transport(cx, e, out);
    }

    fn reponse(&mut self, cx: &Cx, id: Id, resultat: Reponse, out: &mut Vec<Action>) {
        let aux_canaux =
            |c: &mut Canaux, moi: &Moi, l: &mut Vec<Sortie>| c.reponse(cx, moi, id, resultat, l);
        let Some(resultat) = self.aux_canaux(cx, out, aux_canaux) else {
            return;
        };
        let Some(resultat) = self.lien_repondu(cx, id, resultat, out) else {
            return;
        };
        let pose = |p: &(u64, Pose)| matches!(p.1, Pose::Demande(i, _) if i == id);
        if let Some(boite) = self.points.iter().find(|(_, p)| pose(p)).map(|(b, _)| *b) {
            if resultat.is_ok()
                && let Some((attente, Pose::Demande(_, suite))) = self.points.get_mut(&boite)
                && !suite.is_empty()
                && let Some(g) = self.garde.convs.get(&boite)
            {
                let (attente, suite) = (*attente, std::mem::take(suite));
                let cles = (g.ecriture, g.membre());
                return self.poser_morceau(cx, boite, attente, cles, suite, out);
            }
            let douteux =
                self.est_groupe(&boite) && resultat == Err(transport::Erreur::Refus(Code::Perime));
            match self.points.get_mut(&boite) {
                Some(p) if resultat.is_err_and(passagere) => p.1 = Pose::Sommeil(cx.t + p.0),
                _ => {
                    self.points.remove(&boite);
                    if let Some(g) = self.garde.convs.get_mut(&boite) {
                        g.point_du = false;
                        self.ajouter(cx, boite, Sorte::Regarder, Fin::Rien, out);
                        if douteux {
                            self.ajouter(cx, boite, Sorte::Verifier, Fin::Rien, out);
                        }
                        self.envoyer_reponses(cx, boite, out);
                    }
                }
            }
            return;
        }
        if let Some(boite) = self.lecteurs.remove(&id) {
            return self.lecteurs_poses(cx, boite, resultat, out);
        }
        if let Some((boite, attente)) = self.fermetures.remove(&id) {
            return self.fermeture_repondue(cx, boite, attente, resultat, out);
        }
        if let Some(boite) = self.verifs.remove(&id) {
            // La boîte n'existe plus (purgée) : conversation terminée, sans mention. Elle existe
            // encore : nos lecteurs ont été remplacés (autre appareil du compte), rien n'est
            // effacé.
            if matches!(resultat, Ok(Resultat::PointInconnu)) && !self.deplacee(&boite) {
                self.terminer(cx, boite, Par::Purge, out);
            }
            return;
        }
        let boite_de = |x: &(u64, Recreation)| matches!(x.1, Recreation::Boite(i) if i == id);
        let recreee = self.recreations.iter().find(|(_, x)| boite_de(x));
        if let Some((boite, attente)) = recreee.map(|(b, x)| (*b, x.0)) {
            return self.recreee(cx, boite, attente, resultat, out);
        }
        if let Some(demande) = self.relais.remove(&id) {
            let resultat = match resultat {
                Ok(Resultat::Relais(r)) => Ok(r),
                Err(transport::Erreur::Reseau) => Err(Erreur::Reseau),
                _ => Err(Erreur::Refuse),
            };
            return out.push(Action::Relais { demande, resultat });
        }
        if let Some(demande) = self.fichiers.remove(&id) {
            use transport::Erreur::{Refus, Reseau};
            let resultat = match resultat {
                Ok(Resultat::Fichier(place)) => Ok(Some(place)),
                Ok(Resultat::EspaceManque(n)) => Err(Erreur::EspaceManque(n)),
                Ok(_) => Ok(None),
                Err(Reseau) => Err(Erreur::Reseau),
                Err(Refus(Code::Fichier)) => Err(Erreur::FichierAbsent),
                Err(Refus(Code::BoitePleine)) => Err(Erreur::FichierPlein),
                Err(Refus(Code::Requete)) => Err(Erreur::Refuse),
                Err(Refus(Code::Jeton)) => Err(Erreur::Jeton),
                Err(Refus(Code::Fermee)) => Err(Erreur::Perdue),
                Err(_) => Err(Erreur::PasMaintenant),
            };
            return out.push(Action::Fichier { demande, resultat });
        }
        let creee = |c: &Creation| matches!(c.etat, Etat::Boite(i) if i == id);
        if let Some(d) = self
            .creations
            .iter()
            .find(|(_, c)| creee(c))
            .map(|(d, _)| *d)
        {
            return self.boite_creee(cx, d, resultat, out);
        }
        let attendue =
            |r: &Retour| matches!(r.phase, Phase::Lecture(i) | Phase::Creation(i, ..) if i == id);
        let Some((boite, r)) = self.retours.iter_mut().find(|(_, r)| attendue(r)) else {
            return;
        };
        r.phase = match std::mem::replace(&mut r.phase, Phase::Rangement) {
            Phase::Creation(_, c, commit) => Phase::Cree(c, commit, resultat),
            _ => Phase::Lu(resultat),
        };
        let boite = *boite;
        self.suivante(cx, boite, out);
    }

    /// Retour d'une conversation acceptée par le point de reprise d'une époque après `apres`.
    /// Sans son `S_conv` au coffre (coffre changé ailleurs) : seul le curseur avance.
    #[allow(clippy::too_many_arguments)]
    fn retour(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        ik: Ik,
        apres: Option<u64>,
        curseur: Option<u64>,
        doute: Option<u64>,
        fin: Fin,
        out: &mut Vec<Action>,
    ) {
        let g = self.garde.convs.get(&boite);
        let cles = self.coffre.get(&ik).map(|s| (s, cles_boite(s)));
        let Some((s_conv, cles)) = cles.filter(|(_, c)| *c.boite() == boite) else {
            return match (curseur, g.cloned()) {
                (Some(rang), Some(g)) => {
                    let x = Conv { curseur: rang, ..g };
                    self.ecrire(cx, boite, fin, x, VecDeque::new(), out)
                }
                _ => self.finir(cx, fin, None, out),
            };
        };
        let membre = match id_groupe(s_conv) == ik {
            true => self.identite.jeton_membre(s_conv).map(|j| Some(*j)),
            false => Ok(None),
        };
        let membre = match membre {
            Ok(m) => m,
            Err(e) => return self.echouer(cx, boite, fin, false, Erreur::Moteur(e), out),
        };
        let r = Retour {
            ik,
            s_conv: s_conv.clone(),
            ecriture: *cles.ecriture(),
            membre,
            morceaux: Vec::new(),
            apres,
            illisible: None,
            curseur,
            doute,
            fin,
            attente: ATTENTE_MIN,
            inconnues: 0,
            debut: g.and_then(|g| g.retour_depuis),
            endormi: false,
            phase: Phase::Rangement,
        };
        self.retours.insert(boite, r);
        self.lire_point(cx, boite, out);
    }

    fn lire_point(&mut self, cx: &Cx, boite: IdBoite, out: &mut Vec<Action>) {
        let Some(r) = self.retours.get_mut(&boite) else {
            return;
        };
        match nouvel_id() {
            Ok(id) => {
                r.phase = Phase::Lecture(id);
                let (ecriture, membre) = (r.ecriture, r.membre);
                let e = match r.morceaux.len() as u8 {
                    0 => transport::Evenement::LirePoint {
                        id,
                        ecriture,
                        membre,
                    },
                    n => transport::Evenement::LireMorceau {
                        id,
                        ecriture,
                        membre,
                        n,
                    },
                };
                self.prendre_place(cx, boite, ecriture, membre, out);
                self.transport(cx, e, out);
            }
            Err(e) => self.rater_retour(cx, boite, Erreur::Moteur(e), out),
        }
    }

    fn rater_retour(&mut self, cx: &Cx, boite: IdBoite, e: Erreur, out: &mut Vec<Action>) {
        if let Some(r) = self.retours.remove(&boite) {
            self.echouer(cx, boite, r.fin, false, e, out);
        }
    }

    /// Réponse du serveur à la lecture du point ou au remplacement des lecteurs. Sans vraie
    /// réponse (erreur passagère), on ne sait rien de la boîte : l'essai n'est pas compté.
    fn avancer_retour(&mut self, cx: &Cx, boite: IdBoite, out: &mut Vec<Action>) {
        let ailleurs = self.deplacee(&boite);
        let Some(r) = self.retours.get_mut(&boite) else {
            return;
        };
        let mut compte = true;
        match std::mem::replace(&mut r.phase, Phase::Rangement) {
            // Base neuve : l'autre n'a pas encore recréé la boîte.
            Phase::Lu(Ok(Resultat::PointInconnu)) if ailleurs => {}
            Phase::Lu(Ok(Resultat::PointInconnu)) => r.inconnues += 1,
            Phase::Lu(Ok(Resultat::Point { epoque, point })) if r.membre.is_some() => {
                let mut passe = r.apres.is_some_and(|a| epoque <= a)
                    || r.illisible == Some(epoque)
                    || r.doute.is_some_and(|max| epoque > max);
                let g = self.garde.convs.get(&boite);
                let ici = g.filter(|g| !g.mls.is_empty() && g.retenus.is_none());
                if !passe {
                    let mut e = r.morceaux.iter().map(|p| protocole::epoque_point(p));
                    if e.any(|e| e != Some(epoque)) {
                        // Remplacé pendant la lecture.
                        r.morceaux.clear();
                        return self.lire_point(cx, boite, out);
                    }
                    r.morceaux.push(point);
                    if r.morceaux.len() < protocole::morceaux_point(&r.morceaux[0]) {
                        return self.lire_point(cx, boite, out);
                    }
                    let point = std::mem::take(&mut r.morceaux);
                    let notre = ici.filter(|_| r.doute.is_some()).is_some_and(|g| {
                        let c = Conversation::importer(&g.mls);
                        c.and_then(|c| c.meme_copie(&point)) == Ok(true)
                    });
                    if notre {
                        self.confirmees.insert(boite, epoque);
                    }
                    passe = notre;
                    if !notre {
                        match entrer_groupe(&self.identite, &self.pseudo, &r.s_conv, &point) {
                            Ok((c, commit)) => return self.revenu(cx, boite, c, &commit, out),
                            // Point peut-être faux : il ne nous fait pas quitter le groupe.
                            Err(Error::NonMembre | Error::PointInvalide | Error::SuiteRefusee)
                                if r.doute.is_some() =>
                            {
                                passe = true;
                            }
                            // Retirés, ou le point qui nous admet n'est pas encore là.
                            Err(Error::NonMembre) => r.inconnues += 1,
                            Err(Error::PointInvalide | Error::SuiteRefusee) => {
                                r.illisible = Some(epoque);
                            }
                            Err(e) => return self.rater_retour(cx, boite, Erreur::Moteur(e), out),
                        }
                    }
                }
                // Trame d'une époque que personne n'a atteinte (membre malveillant), point de son Commit pas encore
                // posé, ou notre copie est la bonne : passée, sans quitter le groupe.
                if let (true, Some(rang), Some(g)) = (passe, r.curseur, ici) {
                    let x = Conv {
                        curseur: rang,
                        ..g.clone()
                    };
                    let fin = std::mem::replace(&mut r.fin, Fin::Rien);
                    self.retours.remove(&boite);
                    return self.ecrire(cx, boite, fin, x, VecDeque::new(), out);
                }
            }
            Phase::Lu(Ok(Resultat::Point { epoque, point })) => {
                r.inconnues = 0;
                let revenue = match r.apres {
                    Some(a) if epoque <= a => None,
                    _ => match revenir(&self.identite, &r.s_conv, &r.ik, &point) {
                        Ok(x) => Some(x),
                        Err(
                            Error::PointInvalide
                            | Error::SuiteRefusee
                            | Error::NonMembre
                            | Error::CertificatInvalide,
                        ) => {
                            r.apres = Some(epoque);
                            None
                        }
                        Err(e) => return self.rater_retour(cx, boite, Erreur::Moteur(e), out),
                    },
                };
                if let Some((c, commit)) = revenue {
                    return self.reposer(cx, boite, c, commit, out);
                }
            }
            Phase::Lu(Ok(_)) => {
                r.morceaux.clear();
                r.inconnues = 0;
            }
            Phase::Cree(c, commit, Ok(_)) => return self.revenu(cx, boite, *c, &commit, out),
            Phase::Lu(Err(e)) | Phase::Cree(_, _, Err(e)) => compte = !passagere(e),
            autre => {
                r.phase = autre;
                return;
            }
        }
        if !compte {
            r.endormi = true;
            r.phase = Phase::Sommeil(cx.t + r.attente.min(ATTENTE_MAX));
            return;
        }
        let g = self.garde.convs.get(&boite).cloned();
        let g = g.unwrap_or_else(|| r.neuve(cx, boite));
        if r.debut.is_none() {
            r.debut = Some(cx.maintenant);
            let x = Conv {
                retour_depuis: r.debut,
                ..g
            };
            self.ecrire(cx, boite, Fin::Rien, x, [Pas::Retour].into(), out);
        } else if let Some(fin) = self.borner(cx, boite) {
            let x = Conv { perdue: true, ..g };
            self.ecrire(cx, boite, fin, x, [Pas::Lacher].into(), out);
        }
    }

    /// Lecteurs de la conversation reprise `c`, avant de déposer son `commit`.
    fn reposer(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        c: Conversation,
        commit: Vec<u8>,
        out: &mut Vec<Action>,
    ) {
        let id = match nouvel_id() {
            Ok(id) => id,
            Err(e) => return self.rater_retour(cx, boite, Erreur::Moteur(e), out),
        };
        let Some(r) = self.retours.get_mut(&boite) else {
            return;
        };
        let e = transport::Evenement::Creer {
            id,
            ecriture: r.ecriture,
            lecteurs: c.lecteurs(),
            jeton: Vec::new(),
        };
        r.phase = Phase::Creation(id, Box::new(c), commit);
        self.transport(cx, e, out);
    }

    /// Retour sans point utilisable : fini (sa `fin` rendue, la conversation est perdue) après
    /// trois « boîte inconnue » de suite ou 7 jours ; sinon nouvelle lecture après l'attente.
    fn borner(&mut self, cx: &Cx, boite: IdBoite) -> Option<Fin> {
        let r = self.retours.get_mut(&boite)?;
        let depuis = cx
            .maintenant
            .saturating_sub(r.debut.unwrap_or(cx.maintenant));
        if r.inconnues >= INCONNUES && r.membre.is_some() {
            self.finies.insert(boite, Par::Purge);
        }
        if r.inconnues >= INCONNUES || depuis >= RETOUR_MAX {
            return self.retours.remove(&boite).map(|r| r.fin);
        }
        r.endormi = true;
        r.phase = Phase::Sommeil(cx.t + r.attente);
        None
    }

    /// Lecteurs reposés (à deux ; ceux d'un groupe sont déjà en place) : gardés d'un bloc, la conversation, notre
    /// commit externe, puis nos messages en attente ou retenus d'un retour perdu, rechiffrés à l'époque atteinte, puis
    /// notre profil s'il était dû ; puis abonnée, et déposés dans cet ordre.
    fn revenu(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        c: Conversation,
        commit: &[u8],
        out: &mut Vec<Action>,
    ) {
        let Some(r) = self.retours.remove(&boite) else {
            return;
        };
        self.convs.insert(boite, c);
        match self.revenue(cx, boite, &r, commit) {
            Ok((x, pas)) => self.ecrire(cx, boite, r.fin, x, pas, out),
            Err(e) => self.echouer(cx, boite, r.fin, false, e, out),
        }
    }

    fn revenue(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        r: &Retour,
        commit: &[u8],
    ) -> Result<(Conv, VecDeque<Pas>), Erreur> {
        let g = self.garde.convs.get(&boite).cloned();
        let g = g.unwrap_or_else(|| r.neuve(cx, boite));
        // L'autre avait changé d'époque sans nous : nos derniers messages remis lui étaient illisibles.
        // Un groupe lit encore plusieurs époques passées : rien à redire, sauf ce qui est resté dans une copie à part.
        let remis = |e: &&Envoi| {
            let garde = g.envois.iter().any(|v| v.id == e.id);
            r.curseur.is_some() && (r.membre.is_none() || r.doute.is_some()) && !garde
        };
        let l = g.recents.iter().filter(remis).chain(&g.envois);
        let attente: Vec<Envoi> = l.chain(g.retenus.iter().flatten()).cloned().collect();
        let (mut refaits, devenus) = self.rechiffrer(cx, boite, &attente, true)?;
        if g.profil {
            if let Some(signee) = g.entree.clone() {
                refaits.push(self.envoi_conv(cx, boite, MessageConv::Entree { signee })?);
            }
            refaits.extend(self.acceptation(cx, boite, &g.ik_autre)?);
        }
        let externe = self.sceller(cx, boite, commit)?;
        let c = self.conv(boite)?;
        let avancait = !g.mls.is_empty() && g.retenus.is_none();
        let groupe = g.groupe.clone().map(|y| Groupe {
            en_vol: 0,
            manque: y.manque || avancait,
            ..y
        });
        let mut x = Conv {
            groupe,
            lecture: r
                .membre
                .map_or_else(|| c.lecture(), Ok)
                .map_err(Erreur::Moteur)?,
            mls: c.exporter().map_err(Erreur::Moteur)?,
            curseur: r.curseur.unwrap_or(g.curseur),
            actif: g.actif || !refaits.is_empty(),
            maj: cx.maintenant,
            profil: false,
            entree: None,
            retenus: Some(refaits.clone()),
            perdue: false,
            retour_depuis: None,
            ..g
        };
        let sans_trames = |e: &Envoi| Envoi {
            trames: Vec::new(),
            ..e.clone()
        };
        x.recents = refaits.iter().map(sans_trames).collect();
        x.envois = [externe, refaits].concat();
        noter(&mut x, devenus);
        let depots = x.envois.iter().map(|e| Pas::Deposer(e.id));
        let pas = [Pas::Abonner].into_iter().chain(depots);
        let pas = pas.chain([Pas::Rentre]).collect();
        Ok((x, pas))
    }

    // ------------------------------------------------------------ demandes de l'app

    fn rejoindre(
        &mut self,
        cx: &Cx,
        demande: u64,
        c: Conversation,
        entree: Option<Vec<u8>>,
        out: &mut Vec<Action>,
    ) {
        let (ik, cles) = (*c.ik_autre(), c.cles());
        let nouvelle = || -> Result<Conv, Error> {
            Ok(Conv {
                lecture: c.lecture()?,
                mls: c.exporter()?,
                entree,
                ..minimale(cx, ik, *cles.boite(), *cles.ecriture())
            })
        };
        let resultat = match nouvelle() {
            _ if self.statut != Statut::Ouverte => Err(Erreur::Arretee(self.statut)),
            Err(e) => Err(Erreur::Moteur(e)),
            Ok(g) => {
                let boite = g.boite;
                self.coffre.insert(ik, Zeroizing::new(*c.s_conv()));
                self.contacts.insert(ik);
                self.convs.insert(boite, c);
                let sorte = Sorte::Garder(Box::new(g), [Pas::Abonner, Pas::Profil].into());
                return self.ajouter(cx, boite, sorte, Fin::Reponse(demande), out);
            }
        };
        out.push(Action::Reponse { demande, resultat });
    }

    fn ecrire_message(
        &mut self,
        cx: &Cx,
        demande: u64,
        ik: Ik,
        minuteur: u8,
        sorte: Sorte,
        out: &mut Vec<Action>,
    ) {
        let resultat = match self.boite_de(&ik) {
            _ if !MINUTEURS_ENVOI.contains(&minuteur) => Err(Erreur::MinuteurRefuse),
            _ if self.statut != Statut::Ouverte => Err(Erreur::Arretee(self.statut)),
            // Au coffre seulement : elle revient par son point.
            None if self.en_conversation(&ik) => Err(Erreur::RetourEnCours),
            None => Err(Erreur::ConversationInconnue),
            Some(b) if self.retours.get(&b).is_some_and(|r| r.endormi) => {
                Err(Erreur::RetourEnCours)
            }
            Some(boite) => {
                return self.ajouter(cx, boite, sorte, Fin::Reponse(demande), out);
            }
        };
        out.push(Action::Reponse { demande, resultat });
    }

    // ------------------------------------------------------------ demande

    fn creer(
        &mut self,
        cx: &Cx,
        demande: u64,
        c: Conversation,
        qr: bool,
        (pseudo, jetable, hors, annuaire): (String, bool, bool, Option<[u8; 32]>),
        out: &mut Vec<Action>,
    ) {
        let (ik, cles) = (*c.ik_autre(), c.cles());
        let (boite, ecriture) = (*cles.boite(), *cles.ecriture());
        let nouvelle = || -> Result<Conv, Error> {
            Ok(Conv {
                lecture: c.lecture()?,
                mls: c.exporter()?,
                accepte: false,
                demandee: true,
                qr,
                maj: cx.maintenant,
                pseudo,
                jetable,
                hors,
                annuaire,
                profil: false,
                point_du: true,
                pas_deposee: true,
                ..minimale(cx, ik, boite, ecriture)
            })
        };
        let g = match nouvelle() {
            _ if self.statut != Statut::Ouverte => Err(Erreur::Arretee(self.statut)),
            r => r.map_err(Erreur::Moteur),
        };
        let g = match g {
            Ok(g) => g,
            Err(e) => {
                return out.push(Action::Reponse {
                    demande,
                    resultat: Err(e),
                });
            }
        };
        self.abandonnees.remove(&ik);
        self.lancer_creation(demande, c, g, out);
    }

    fn lancer_creation(&mut self, demande: u64, c: Conversation, g: Conv, out: &mut Vec<Action>) {
        let (ik, boite, ecriture) = (g.ik_autre, g.boite, g.ecriture);
        let s_conv = Zeroizing::new(*c.s_conv());
        self.numero += 1;
        let creation = Creation {
            boite,
            ik,
            s_conv: s_conv.clone(),
            c: Box::new(c),
            ecriture,
            lecture: g.lecture,
            g: Some(Box::new(g)),
            essai: 1,
            attente: ATTENTE_MIN,
            ambigu: false,
            etat: Etat::Coffre(self.numero),
        };
        self.creations.insert(demande, creation);
        out.push(Action::Coffre {
            ecriture: self.numero,
            quoi: Coffre::Conversation { ik, s_conv },
        });
    }

    /// `S_conv` au coffre : la conversation « pas encore acceptée » est gardée, avant tout dépôt.
    fn creation_au_coffre(
        &mut self,
        cx: &Cx,
        d: u64,
        resultat: Result<(), Erreur>,
        out: &mut Vec<Action>,
    ) {
        let Some(c) = self.creations.get_mut(&d) else {
            return;
        };
        if let Err(e) = resultat {
            return self.rater_creation(cx, d, e, false, out);
        }
        let Some(g) = c.g.take() else {
            return;
        };
        c.etat = Etat::Rangement;
        let (ik, boite, s_conv) = (c.ik, c.boite, c.s_conv.clone());
        self.coffre.insert(ik, s_conv);
        let sorte = Sorte::Garder(g, VecDeque::new());
        self.ajouter(cx, boite, sorte, Fin::Creation(d), out);
    }

    fn demander_jeton(&mut self, d: u64, out: &mut Vec<Action>) {
        if let Some(c) = self.creations.get_mut(&d) {
            c.etat = Etat::Jeton;
            out.push(Action::Jeton { demande: d });
        }
    }

    fn jeton(&mut self, cx: &Cx, d: u64, jeton: Option<Vec<u8>>, out: &mut Vec<Action>) {
        if canaux::NUMEROS.contains(&d) {
            return self.aux_canaux(cx, out, |c, moi, l| c.jeton(cx, moi, d, jeton, l));
        }
        if self.entree_payee(cx, d, jeton.as_deref(), out) {
            return;
        }
        let attendu = |x: &(u64, Recreation)| matches!(x.1, Recreation::Jeton(n) if n == d);
        let boite = self.recreations.iter().find(|(_, x)| attendu(x));
        if let Some(boite) = boite.map(|(b, _)| *b) {
            return self.recreer_avec(cx, boite, jeton, out);
        }
        let Some(c) = self
            .creations
            .get_mut(&d)
            .filter(|c| matches!(c.etat, Etat::Jeton))
        else {
            return;
        };
        let membre = c.c.est_groupe().then_some(c.lecture);
        let e = jeton.and_then(|j| boite_neuve(&c.c, c.ecriture, membre, j));
        let Some((id, e)) = e else {
            return self.rater_creation(cx, d, Erreur::Refuse, true, out);
        };
        c.etat = Etat::Boite(id);
        self.transport(cx, e, out);
    }

    /// Nouvel essai après l'attente (doublée jusqu'à 60 s), cinq essais au plus.
    fn insister(c: &mut Creation, cx: &Cx, depot: bool) -> bool {
        if c.essai == ESSAIS {
            return false;
        }
        c.essai += 1;
        c.etat = Etat::Sommeil(cx.t + c.attente, depot);
        c.attente = (c.attente * 2).min(ATTENTE_MAX);
        true
    }

    fn boite_creee(&mut self, cx: &Cx, d: u64, resultat: Reponse, out: &mut Vec<Action>) {
        let Some(c) = self.creations.get_mut(&d) else {
            return;
        };
        use transport::Erreur::{Refus, Reseau};
        match resultat {
            Ok(_) if c.c.est_groupe() => self.creee(cx, d, out),
            Ok(_) => {
                (c.essai, c.attente) = (1, ATTENTE_MIN);
                self.deposer_demande(d, out);
            }
            Err(Reseau | Refus(Code::Limite)) if Self::insister(c, cx, false) => {}
            Err(Reseau) => self.rater_creation(cx, d, Erreur::Reseau, true, out),
            Err(Refus(Code::Jeton)) => self.rater_creation(cx, d, Erreur::Jeton, true, out),
            Err(_) => self.rater_creation(cx, d, Erreur::Refuse, true, out),
        }
    }

    fn deposer_demande(&mut self, d: u64, out: &mut Vec<Action>) {
        if let Some(c) = self.creations.get_mut(&d) {
            c.etat = Etat::Depot;
            out.push(Action::DeposerDemande { demande: d });
        }
    }

    fn demande_deposee(&mut self, cx: &Cx, d: u64, issue: Depot, out: &mut Vec<Action>) {
        let Some(c) = self
            .creations
            .get_mut(&d)
            .filter(|c| matches!(c.etat, Etat::Depot))
        else {
            return;
        };
        c.ambigu |= issue == Depot::Reseau;
        let retirer = !c.ambigu;
        match issue {
            Depot::Ok => {}
            Depot::Reseau | Depot::Limite if Self::insister(c, cx, true) => return,
            Depot::Reseau => return self.rater_creation(cx, d, Erreur::Reseau, retirer, out),
            _ => return self.rater_creation(cx, d, Erreur::Refuse, retirer, out),
        }
        self.creee(cx, d, out);
    }

    fn creee(&mut self, cx: &Cx, d: u64, out: &mut Vec<Action>) {
        let Some(c) = self.creations.remove(&d) else {
            return;
        };
        let groupe = c.c.est_groupe();
        if !groupe {
            self.demandees.insert(c.ik);
        }
        self.convs.insert(c.boite, *c.c);
        if let Some(g) = self.garde.convs.get_mut(&c.boite) {
            g.pas_deposee = false;
            g.accepte |= groupe;
            self.ajouter(cx, c.boite, Sorte::Regarder, Fin::Rien, out);
        }
        let e = transport::Evenement::Abonner {
            boite: c.boite,
            lecture: c.lecture,
            depuis: 0,
        };
        self.transport(cx, e, out);
        self.poser_point(cx, c.boite, ATTENTE_MIN, out);
        if groupe {
            out.push(Action::Rentre { ik: c.ik });
        }
        out.push(Action::Reponse {
            demande: d,
            resultat: Ok(None),
        });
    }

    /// Demande ratée ; `retirer` : aucun dépôt n'a pu arriver, son `S_conv` quitte le coffre
    /// (l'état gardé n'est plus celui d'une demande en cours).
    fn rater_creation(&mut self, cx: &Cx, d: u64, e: Erreur, retirer: bool, out: &mut Vec<Action>) {
        let Some(c) = self.creations.remove(&d) else {
            return;
        };
        out.push(Action::Reponse {
            demande: d,
            resultat: Err(e),
        });
        if !retirer || self.statut != Statut::Ouverte {
            return;
        }
        match self.garde.convs.get(&c.boite) {
            // Gardée « ratée » d'abord : si le coffre ne s'écrit pas, le retrait est rejoué à
            // l'ouverture suivante.
            Some(g) => {
                let g = Box::new(Conv {
                    perdue: true,
                    ..g.clone()
                });
                let sorte = Sorte::Garder(g, VecDeque::new());
                self.ajouter(cx, c.boite, sorte, Fin::Rien, out);
                self.ajouter(cx, c.boite, RETIRER_DEMANDE, Fin::Rien, out);
            }
            None => {
                let quoi = Coffre::Retirer {
                    ik: c.ik,
                    s_conv: c.s_conv,
                };
                self.noter(quoi.clone());
                self.numero += 1;
                out.push(Action::Coffre {
                    ecriture: self.numero,
                    quoi,
                });
            }
        }
    }

    // ------------------------------------------------------------ base du serveur perdue

    /// La boîte vivait dans une autre base du serveur, perdue depuis : inconnue, elle n'est pas finie.
    fn deplacee(&self, boite: &IdBoite) -> bool {
        let g = self.garde.convs.get(boite).and_then(|g| g.base);
        g.is_some() && self.base.is_some() && g != self.base
    }

    /// Les rangs d'une base neuve repartent de 1 : ses boîtes sont relues depuis le début.
    fn base_lue(&mut self, cx: &Cx, base: [u8; 16], out: &mut Vec<Action>) {
        self.base = Some(base);
        let l = self.garde.convs.iter().filter(|(_, g)| !g.perdue);
        let l = l.map(|(b, _)| *b).filter(|b| self.deplacee(b));
        let boites: Vec<IdBoite> = l.collect();
        for boite in &boites {
            let deja = self.garde.convs.get(boite).is_some_and(|g| g.curseur == 0);
            if !deja || self.cours.contains_key(boite) || self.files.contains_key(boite) {
                self.ajouter(cx, *boite, Sorte::Relire, Fin::Rien, out);
            }
        }
        self.transport(cx, transport::Evenement::Relire { boites }, out);
        self.attendre_reponses(cx, out);
    }

    /// Boîte recréée contre un jeton, celle de l'autre s'il l'a fait avant : le serveur ne remplace alors
    /// que les lecteurs, les mêmes. Celle d'un groupe revient par un administrateur : les autres se
    /// réabonnent.
    fn recreer(&mut self, cx: &Cx, boite: IdBoite, attente: u64, out: &mut Vec<Action>) {
        if self.est_groupe(&boite) && !self.administrons(&boite) {
            let a = Recreation::Sommeil(cx.t + attente);
            self.recreations.insert(boite, (attente, a));
            let g = &self.garde.convs[&boite];
            let e = transport::Evenement::Abonner {
                boite,
                lecture: g.lecture,
                depuis: g.curseur,
            };
            return self.transport(cx, e, out);
        }
        self.numero += 1;
        let demande = u64::MAX - self.numero;
        (self.recreations).insert(boite, (attente, Recreation::Jeton(demande)));
        out.push(Action::Jeton { demande });
    }

    fn recreer_avec(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        jeton: Option<Vec<u8>>,
        out: &mut Vec<Action>,
    ) {
        self.charger(&boite);
        let (Some(c), Some(g), Some(x)) = (
            self.convs.get(&boite),
            self.garde.convs.get(&boite),
            self.recreations.get_mut(&boite),
        ) else {
            self.recreations.remove(&boite);
            return;
        };
        let e = jeton.and_then(|j| boite_neuve(c, g.ecriture, g.membre(), j));
        let Some((id, e)) = e else {
            x.1 = Recreation::Sommeil(cx.t + x.0);
            return;
        };
        x.1 = Recreation::Boite(id);
        self.transport(cx, e, out);
    }

    fn recreee(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        attente: u64,
        resultat: Reponse,
        out: &mut Vec<Action>,
    ) {
        if resultat.is_ok()
            && let Some(g) = self.garde.convs.get_mut(&boite)
        {
            // Les liens ont disparu avec l'ancienne base.
            if let Some(y) = &mut g.groupe {
                y.lien_du = true;
            }
            self.recreations.remove(&boite);
            let e = transport::Evenement::Abonner {
                boite,
                lecture: g.lecture,
                depuis: 0,
            };
            return self.transport(cx, e, out);
        }
        // Réserve de jetons à jeter.
        if matches!(resultat, Err(transport::Erreur::Refus(Code::Jeton))) {
            out.push(Action::Reponse {
                demande: u64::MAX,
                resultat: Err(Erreur::Jeton),
            });
        }
        let a = Recreation::Sommeil(cx.t + attente);
        self.recreations.insert(boite, (attente, a));
    }

    // ------------------------------------------------------------ appels

    fn signaler_appel(
        &mut self,
        cx: &Cx,
        demande: u64,
        ik: Ik,
        message: Message,
        out: &mut Vec<Action>,
    ) {
        let pret = |b: &IdBoite| {
            let g = &self.garde.convs[b];
            g.accepte
                && !g.perdue
                && g.retenus.is_none()
                && !self.retours.contains_key(b)
                && self.transport.pret(b)
        };
        let boite = self.boite_de(&ik).filter(|_| self.contacts.contains(&ik));
        let boite = boite.filter(|b| !self.est_groupe(b));
        let depose = est_dernier_mot(&message);
        let clair = nouvel_id().ok().and_then(|id| {
            let e = Enveloppe {
                id,
                heure_ms: cx.maintenant,
                regle: Regle::Desactive,
                message,
            };
            encoder(&e).ok()
        });
        match (boite, clair) {
            _ if self.statut != Statut::Ouverte => {}
            (Some(_), Some(donnees)) if depose => {
                let sorte = Sorte::Ecrire {
                    donnees,
                    minuteur: UNE_HEURE,
                    retire: None,
                };
                return self.ecrire_message(cx, demande, ik, UNE_HEURE, sorte, out);
            }
            (Some(boite), Some(clair)) if pret(&boite) => {
                let sorte = Sorte::Appel(Zeroizing::new(clair.to_vec()));
                return self.ajouter(cx, boite, sorte, Fin::Reponse(demande), out);
            }
            _ => {}
        }
        out.push(Action::Reponse {
            demande,
            resultat: Err(Erreur::PasMaintenant),
        });
    }

    // ------------------------------------------------------------ blocage

    fn bloquer(&mut self, demande: u64, ik: Ik, nom: String, out: &mut Vec<Action>) {
        let boite = match self.boite_de(&ik) {
            _ if self.statut != Statut::Ouverte => Err(Erreur::Arretee(self.statut)),
            Some(b) if !self.est_groupe(&b) => Ok(b),
            _ => Err(Erreur::ConversationInconnue),
        };
        match boite {
            Ok(b) if !self.bloquees.contains(&b) => {
                self.noms.insert(ik, nom);
                self.fermer_tout(demande, ik, None, out);
            }
            r => out.push(Action::Reponse {
                demande,
                resultat: r.map(|_| None),
            }),
        }
    }

    /// Toutes les boîtes de `ik` gardées ici (la perdue et celle qui la remplace), et `demande_de`,
    /// celle d'une demande reçue, à fermer.
    fn fermer_tout(
        &mut self,
        demande: u64,
        ik: Ik,
        demande_de: Option<Blocage>,
        out: &mut Vec<Action>,
    ) {
        let l = self.garde.convs.values().filter(|g| g.ik_autre == ik);
        let l = l.map(|g| Blocage {
            boite: g.boite,
            // Pas encore connu ici : tiré, il deviendra celui du lecteur (`fermeture_repondue`).
            lecture: Some(g.lecture)
                .filter(|l| *l != [0; 32])
                .or_else(jeton_neuf)
                .unwrap_or_default(),
            ecriture: Some(g.ecriture),
        });
        let l = l.chain(demande_de);
        let l: Vec<Blocage> = l.filter(|b| !self.bloquees.contains(&b.boite)).collect();
        let boites: Vec<IdBoite> = l.iter().map(|b| b.boite).collect();
        self.bloquees.extend(&boites);
        self.blocages.extend(l);
        self.ranger_blocages(Some((demande, boites)), out);
    }

    fn ranger_blocages(&mut self, pour: Option<(u64, Vec<IdBoite>)>, out: &mut Vec<Action>) {
        self.numero += 1;
        self.listes.insert(self.numero, pour);
        out.push(Action::Blocages {
            ecriture: self.numero,
            blocages: self.blocages.clone(),
        });
    }

    fn blocages_ranges(&mut self, cx: &Cx, ecriture: u64, ok: bool, out: &mut Vec<Action>) {
        let Some(Some((demande, boites))) = self.listes.remove(&ecriture) else {
            return;
        };
        if !ok {
            self.blocages.retain(|b| !boites.contains(&b.boite));
            self.bloquees.retain(|b| !boites.contains(b));
            return out.push(Action::Reponse {
                demande,
                resultat: Err(Erreur::Rangement),
            });
        }
        let mut fin = Fin::Bloquer(demande);
        for boite in boites {
            self.retours.remove(&boite);
            let sorte = Sorte::Finir(Par::Nous);
            self.ajouter(
                cx,
                boite,
                sorte,
                std::mem::replace(&mut fin, Fin::Rien),
                out,
            );
            self.fermer_boite(cx, boite, ATTENTE_MIN, out);
        }
        self.finir(cx, fin, None, out);
    }

    fn fermer_boite(&mut self, cx: &Cx, boite: IdBoite, attente: u64, out: &mut Vec<Action>) {
        self.refermer.remove(&boite);
        if let Some(b) = self.blocages.iter().find(|b| b.boite == boite) {
            let lecture = b.lecture;
            let e = |id| transport::Evenement::FermerBoite { id, boite, lecture };
            self.demander_fermeture(cx, boite, attente, e, out);
        }
    }

    fn demander_fermeture(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        attente: u64,
        e: impl FnOnce(Id) -> transport::Evenement,
        out: &mut Vec<Action>,
    ) {
        if let Ok(id) = nouvel_id() {
            self.fermetures.insert(id, (boite, attente));
            self.transport(cx, e(id), out);
        }
    }

    /// Réponse du serveur à la fermeture. Fermée ou déjà fermée : c'est fait. « Inconnue » : la
    /// boîte n'existe plus, ou notre jeton de lecture n'est pas (ou plus) celui d'un lecteur ; le
    /// point le dit, et tant qu'elle existe nous en redevenons le seul lecteur, puis elle est
    /// fermée. Erreur passagère : redemandée après 1 s doublée jusqu'à 60 s. Autre erreur :
    /// rejouée à l'ouverture suivante.
    fn fermeture_repondue(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        attente: u64,
        resultat: Reponse,
        out: &mut Vec<Action>,
    ) {
        use transport::Erreur::{BoiteFermee, Refus};
        let b = self.blocages.iter().find(|b| b.boite == boite);
        let cles = b.and_then(|b| Some((b.ecriture?, b.lecture)));
        match (resultat, cles) {
            (Err(Refus(Code::BoiteInconnue)), Some((ecriture, _))) => {
                let e = |id| transport::Evenement::LirePoint {
                    id,
                    ecriture,
                    membre: None,
                };
                self.demander_fermeture(cx, boite, attente, e, out);
            }
            (Ok(Resultat::Point { .. } | Resultat::PointAbsent), Some((ecriture, lecture))) => {
                let e = |id| transport::Evenement::Creer {
                    id,
                    ecriture,
                    lecteurs: vec![lecture],
                    jeton: Vec::new(),
                };
                self.demander_fermeture(cx, boite, attente, e, out);
            }
            (
                Ok(Resultat::BoiteFermee | Resultat::PointInconnu)
                | Err(BoiteFermee | Refus(Code::Fermee | Code::BoiteInconnue)),
                _,
            ) => {
                self.closes.insert(boite);
                self.debloquer(boite, out);
            }
            (r, _)
                if self.statut == Statut::Ouverte
                    && r.as_ref().err().is_none_or(|e| passagere(*e)) =>
            {
                let suivante = (attente * 2).min(ATTENTE_MAX);
                self.refermer.insert(boite, (cx.t + attente, suivante));
            }
            _ => {}
        }
    }

    /// Boîte fermée au serveur et conversation effacée ici : le blocage quitte la liste.
    fn debloquer(&mut self, boite: IdBoite, out: &mut Vec<Action>) {
        let fait = self.closes.contains(&boite) && !self.garde.convs.contains_key(&boite);
        if fait && self.blocages.iter().any(|b| b.boite == boite) {
            self.blocages.retain(|b| b.boite != boite);
            self.ranger_blocages(None, out);
        }
    }

    /// Conversation finie sans nous : effacée. Boîte fermée par l'autre : mention gardée ; boîte
    /// disparue : aucune mention.
    fn terminer(&mut self, cx: &Cx, boite: IdBoite, par: Par, out: &mut Vec<Action>) {
        self.finies.insert(boite, par);
        self.retours.remove(&boite);
        self.ajouter(cx, boite, Sorte::Finir(par), Fin::Rien, out);
    }

    /// Conversations bloquées depuis l'ouverture, d'ici ou par l'autre : fin rejouée pour celles
    /// restées sur l'appareil (coffre pas écrit, effacement raté) ; rien pour les autres.
    fn refinir(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let d_ici = self.bloquees.iter().map(|b| (*b, Par::Nous));
        let subies = self.finies.iter().map(|(b, par)| (*b, *par));
        let l: Vec<(IdBoite, Par)> = d_ici.chain(subies).collect();
        for (boite, par) in l {
            self.retours.remove(&boite);
            self.ajouter(cx, boite, Sorte::Finir(par), Fin::Rien, out);
        }
    }

    /// Abonnement refusé d'une conversation acceptée : le point est lu pour savoir si la boîte
    /// existe encore.
    fn verifier(&mut self, cx: &Cx, boite: IdBoite, out: &mut Vec<Action>) {
        let g = self.garde.convs.get(&boite).filter(|g| g.accepte);
        let deja = self.verifs.values().any(|b| *b == boite) || self.bloquees.contains(&boite);
        if let (Some(g), false, Ok(id)) = (g, deja, nouvel_id()) {
            let ecriture = g.ecriture;
            self.verifs.insert(id, boite);
            let e = transport::Evenement::LirePoint {
                id,
                ecriture,
                membre: g.membre(),
            };
            self.transport(cx, e, out);
        }
    }

    // ------------------------------------------------------------ entretien

    /// Réveil sur la plus proche échéance d'une copie en clair, après `apres`.
    fn planifier(&mut self, cx: &Cx, apres: Option<u64>) {
        let a_venir = |e: &&Envoi| e.clair.is_some() && apres.is_none_or(|a| e.echeance > a);
        let convs = self.garde.convs.values();
        let prochaine = convs
            .flat_map(clairs)
            .filter(a_venir)
            .map(|e| e.echeance)
            .min();
        self.purge = prochaine
            .filter(|_| self.statut == Statut::Ouverte)
            .map(|e| cx.t + e.saturating_sub(cx.maintenant));
    }

    /// Conversations avec une copie échue rangées de nouveau (le rangement efface).
    fn purger(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        self.planifier(cx, Some(cx.maintenant));
        let echue = |g: &Conv| g.clone().purger_clairs(cx.maintenant);
        let l: Vec<IdBoite> = self
            .garde
            .convs
            .iter()
            .filter(|(_, g)| echue(g))
            .map(|(b, _)| *b)
            .collect();
        for boite in l {
            self.ajouter(cx, boite, Sorte::Purger, Fin::Rien, out);
        }
    }

    /// Demandes échues abandonnées ; conversations en double quittées ; Commit de soi des
    /// conversations acceptées et actives, une heure après le précédent.
    fn entretenir(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let l = self.garde.convs.iter().filter(|(_, g)| echue(cx, g));
        for boite in l.map(|(b, _)| *b).collect::<Vec<_>>() {
            let deja = |f: &VecDeque<Op>| {
                f.iter()
                    .any(|o| matches!(o.sorte, Sorte::Abandonner { .. }))
            };
            if !self.files.get(&boite).is_some_and(deja) {
                let sorte = Sorte::Abandonner {
                    inconnue: false,
                    signale: true,
                };
                self.ajouter(cx, boite, sorte, Fin::Rien, out);
            }
        }
        let due = |g: &Conv| {
            g.accepte && g.actif && !g.perdue && cx.maintenant.abs_diff(g.maj) >= periode(g)
        };
        let l: Vec<IdBoite> = self
            .garde
            .convs
            .iter()
            .filter(|(_, g)| due(g))
            .map(|(b, _)| *b)
            .collect();
        let doubles = self.garde.convs.iter();
        let doubles = doubles.filter(|(b, g)| self.en_double(b, g).is_some());
        for boite in doubles.map(|(b, _)| *b).collect::<Vec<_>>() {
            // Une opération en route : à la minute suivante.
            if !self.files.contains_key(&boite) && !self.cours.contains_key(&boite) {
                self.ajouter(cx, boite, Sorte::Dedoubler, Fin::Rien, out);
            }
        }
        for boite in l {
            let deja = |f: &VecDeque<Op>| f.iter().any(|o| matches!(o.sorte, Sorte::MettreAJour));
            if !self.files.get(&boite).is_some_and(deja) {
                self.ajouter(cx, boite, Sorte::MettreAJour, Fin::Rien, out);
            }
        }
        self.montrer_photo_a_tous(cx, out);
        let l = self.garde.convs.iter();
        let l = l.filter(|(b, g)| {
            let dus = g.groupe.as_ref().is_some_and(|y| y.lecteurs_dus);
            dus && self.transport.pret(b) && !self.lecteurs.values().any(|x| x == *b)
        });
        for boite in l.map(|(b, _)| *b).collect::<Vec<_>>() {
            self.poser_lecteurs(cx, boite, out);
        }
        self.entretenir_liens(cx, out);
    }
}
