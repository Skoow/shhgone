//! Contenu des discussions à deux : fils, gestes sur un message, minuteurs, messages protégés et
//! questions, non-lus, ordre des discussions, recherche. Même forme que les autres machines : des
//! [`Evenement`]s entrent par [`Discussions::traiter`], des [`Action`]s sortent ; les messages
//! passent par [`crate::conversations`] (réception, boîte d'envoi). Le transport, le chiffrement
//! et le stockage n'y sont pas.
//!
//! **Tout message reçu est hostile.** L'autre ne peut que : ajouter un message ; modifier un des siens que je n'ai pas
//! vu ; dire qu'il a enregistré une photo ou fait une capture ; réagir (une réaction, la même deux fois la retire) ;
//! épingler ; supprimer un message pour nous deux, ou nettoyer toute la discussion ; accuser la lecture d'un des miens ;
//! répondre une fois à ma question ; juger ma réponse à la sienne ; me demander une preuve (une à la fois), répondre
//! une fois à la mienne. Un identifiant déjà vu, une cible absente ou déjà effacée : rien ne se passe.
//!
//! **Vie d'un message.** Pas vu : 7 jours après l'envoi. Vu : le minuteur part à la lecture, sans
//! dépasser ces 7 jours. L'expéditeur part de l'heure de lecture dite par l'accusé, bornée entre
//! l'envoi et maintenant : l'autre peut raccourcir la vie de mon message, jamais l'allonger.
//! Épingler ne garde rien : seulement l'identifiant.
//!
//! **Rangement.** Un enregistrement par message et un de tête par discussion
//! ([`Action::Ranger`]) : un message effacé est un enregistrement effacé. Rien n'est répondu, ni
//! remis aux conversations, avant d'être rangé ; un rangement raté est refait, et la réponse
//! attend. Un essai de code est donc gardé avant que l'app sache s'il était bon, et un message
//! protégé ouvert n'est déjà plus sur le disque quand son contenu est rendu.
//!
//! **Groupes.** `discussions/groupes.rs` : mêmes fils, avec l'auteur de chaque message.
//!
//! **Fichiers.** [`crate::fichiers`] : la ligne est là tout de suite, son message part quand le
//! fichier est entier au serveur.
mod groupes;

use crate::conversations::{self, Cx, MINUTEURS_ENVOI};
use crate::fichiers;
use crate::fichiers::{A_LA_FOIS, Original, Pas, Transfert, Transit};
use crate::fil::{
    self, Avant, Confie, Du, Fil, Quoi, SEPT_JOURS, Sortant, enveloppe, enveloppe_texte, piece,
};
pub use crate::fil::{
    Corps, Etat, GROS_MS, Invite, LIGNES_MAX, Ligne, Note, PETIT_MAX, Piece, Sondage, TAILLE_MAX,
    Tenue, Texte,
};
use crate::garde::{JOUR, PreuveCanal, Secret};
use crate::preuve::{
    ATTENTE_PREUVE_MS, ClePub, DELAI_PREUVE_MS, Defi, Reconnue, Reponse, Verdict, enonce_telephone,
    signe,
};
use crate::protocole::{Id, Place};
use crate::regles::Ik;
use crate::transport::SurFichier;
use shhdrop_core::compte::contient_cle_recup;
use shhdrop_core::format::bucket_for;
use shhdrop_salon::{
    Capture, Coche, Coffre, Contenu, EnveloppeConv, Error, Genre, Geste, Graine, Lecture, Message,
    MessageConv, QuestionPosee, QuestionRecue, Regle, SortePiece, TENTATIVES, cle_recherche,
    code_valide, decoder, decoder_conv, encoder_conv, id_groupe, nettoyer_nom, nouvel_id,
    ouvrir_code, preparer_texte, sceller_code,
};
use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};
use zeroize::{Zeroize, Zeroizing};

/// Avant de refaire un rangement raté.
const ATTENTE_RANGEMENT: u64 = 5_000;
/// Avant de redonner aux conversations un envoi qu'elles ne peuvent pas prendre maintenant.
const ATTENTE_ENVOI: u64 = 60_000;
/// Délai de preuve dépassé d'autant : l'app était figée, il repart.
const FIGEE_MS: u64 = 5_000;
/// Réponse de la puce à [`Action::Signer`] : passé ce délai, les messages partent sans la preuve.
const ATTENTE_SIGNATURE: u64 = 10_000;
/// Identifiants par accusé de lecture (borne du format).
const IDS_MAX: usize = 50;
/// Minuteur d'une demande de preuve : 24 h après avoir été vue.
const UN_JOUR: u8 = 4;
/// « C'est bien toi ? » pas encore vue : on peut la remplacer par une autre après ce délai.
const REDEMANDER_MS: u64 = 5 * 60_000;
/// Envois en attente par discussion ; au-delà, un nouveau message est refusé.
pub const SORTIE_MAX: usize = 500;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Refus {
    /// Message absent, ou déjà effacé.
    Absent,
    /// Pas permis sur ce message : pas le sien, déjà vu, protégé, question déjà répondue…
    Interdit,
    MinuteurRefuse,
    /// Fichier de plus de 2 Go, ou gros dans un canal ([`PETIT_MAX`], comme `MorceauxCanal` du serveur).
    TropGros,
    /// Trop d'envois en attente.
    Pleine,
    /// Le code n'est pas fait de 4 chiffres : pas un essai.
    CodeInvalide,
    /// Le texte contient une clé de récupération : jamais envoyée (D42-176).
    CleRecup,
    /// Mauvais code ; `reste` : essais restants, 0 : message effacé.
    MauvaisCode {
        reste: u8,
    },
    Moteur(Error),
}

/// Mon geste qui n'est jamais parti ([`Action::GestePerdu`]).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum GestePerdu {
    Modification,
    Reaction,
    /// Suppression pour les deux, nettoyage, épingle, réponse ou verdict d'une question, réponse
    /// à « C'est bien toi ? ».
    Autre,
}

/// Qui écrit dans un groupe, prouvé par MLS.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Auteur {
    pub ik: Ik,
    /// Je l'ai bloqué : ses messages ne se montrent pas (D42-151), ce qu'il a vu compte.
    pub bloque: bool,
}

/// Message à envoyer. Les textes sont nettoyés ici ([`preparer_texte`]).
pub enum Neuf {
    Texte {
        x: Texte,
        cite: Option<Id>,
    },
    /// Photo, vocal ou fichier. `piece` : tiré au hasard par l'app (`nouvel_id`), qui le garde déjà
    /// chiffré sous ce nom, et n'y touche plus ; une seule fois. [`PETIT_MAX`] octets au plus.
    Fichier {
        piece: Id,
        nom: Texte,
        mime: String,
        taille: u64,
        sorte: SortePiece,
        duree_ms: Option<u32>,
    },
    /// Document plus grand, [`TAILLE_MAX`] octets au plus : il reste où il est.
    Gros {
        piece: Id,
        nom: Texte,
        mime: String,
        taille: u64,
        original: Original,
    },
    /// `secours` : texte montré par une version qui ne connaît pas les messages protégés.
    /// `code` absent : Face ID ou empreinte.
    Protege {
        genre: Genre,
        duree_ms: Option<u32>,
        contenu: Contenu,
        code: Option<Texte>,
        secours: String,
    },
    Question(Texte),
    /// Dans un groupe seulement. `duree_ms` : 7 jours au plus.
    Sondage {
        question: Texte,
        reponses: Vec<Texte>,
        plusieurs: bool,
        cache: bool,
        duree_ms: u64,
    },
    /// Dans mes notes seulement ([`Acte::Lister`]).
    Liste {
        texte: Texte,
        coches: Vec<bool>,
    },
}

/// Geste sur un message.
pub enum Acte {
    /// La même réaction une seconde fois la retire.
    Reagir(String),
    Modifier(Texte),
    Supprimer {
        pour_deux: bool,
    },
    /// Message écrit seulement, 24 h, un seul à la fois : le précédent n'est plus épinglé. Faux : retirer
    /// l'épingle.
    Epingler(bool),
    /// Mes notes : en garder une en haut, avant toutes les autres.
    Haut(bool),
    /// Mes notes : remplace celle-ci par une liste à cocher. `texte` : un titre, vide ou non, puis une ligne
    /// par case.
    Lister {
        texte: Texte,
        coches: Vec<bool>,
    },
    Cocher {
        rang: usize,
        oui: bool,
    },
    /// Fin de l'écoute d'un vocal protégé, fermeture d'une photo protégée.
    Termine,
    /// Fichier reçu : le télécharger, jusqu'au bout même app tuée ; redit, sans attendre.
    Telecharger,
    /// En pause ; ce qui est reçu reste.
    Arreter,
    /// Photo reçue enregistrée sur le téléphone : l'autre le voit dans la discussion (D42-166).
    Enregistree,
    /// Rangs des réponses à un sondage ; vide : je retire mon vote.
    Voter(Vec<u8>),
    /// Réponse à une question reçue.
    Repondre(Texte),
    /// Réponse reçue à ma question : acceptée ou refusée.
    Juger(bool),
    /// Proposition d'entrer dans un groupe : oui. Un refus se tait : la supprimer suffit.
    Accepter,
}

pub enum Evenement {
    /// [`conversations::Action::Message`].
    Recu {
        remise: u64,
        ik: Ik,
        /// Membre du groupe `ik` ; `None` : à deux.
        auteur: Option<Auteur>,
        donnees: Secret,
        minuteur: u8,
        /// Clé du téléphone de l'autre, s'il a le bouclier.
        telephone: Option<ClePub>,
        /// D'un canal : de quoi la signaler.
        preuve: Option<PreuveCanal>,
    },
    /// Membres présents du groupe `ik`, moi compris ([`conversations::Conversations::fiche`]) : à chaque
    /// [`conversations::Action::Groupe`], quand j'y entre, et à l'ouverture.
    Membres { ik: Ik, membres: Vec<Ik> },
    /// `ik` est un canal : avant sa première publication. L'auteur d'une publication y est la clé qui l'a
    /// signée, jamais un compte.
    Canal { ik: Ik },
    /// Issue d'un [`Action::Ecrire`] ou d'un [`Action::Oublier`].
    Donne {
        demande: u64,
        resultat: Result<Option<Id>, conversations::Erreur>,
    },
    /// Réponse à [`Action::Serveur`].
    Serveur {
        demande: u64,
        resultat: Result<Option<Place>, conversations::Erreur>,
    },
    /// Réponse à [`Action::Fichier`], même après une panne.
    Fichier {
        demande: u64,
        reponse: fichiers::Reponse,
    },
    /// Réseau revenu, ou app de retour : les fichiers reprennent sans attendre.
    Reseau,
    /// Le geste pris par les conversations sous `envoi` ([`Discussions::gestes`]) est déposé, ou
    /// `perdu` pour toujours.
    GesteFini { ik: Ik, envoi: Id, perdu: bool },
    /// Mon message `id`, refusé par le serveur : pas parti, à renvoyer.
    Refuse { ik: Ik, id: Id },
    /// Réponse à [`Action::Ranger`] et à [`Action::Effacer`].
    Range { ecriture: u64, ok: bool },
    /// L'heure d'un [`Action::Reveiller`] est passée ; aussi quand l'heure du serveur avance et au
    /// retour au premier plan.
    Heure,
    Envoyer {
        demande: u64,
        ik: Ik,
        quoi: Neuf,
        minuteur: u8,
    },
    Agir {
        demande: u64,
        ik: Ik,
        id: Id,
        acte: Acte,
    },
    /// Message protégé reçu, après Face ID (`code` absent) ou avec le code saisi. Argon2id : une
    /// fraction de seconde, à ne pas faire sur le fil de l'écran. Fin : [`Action::Contenu`], ou le
    /// refus.
    Ouvrir {
        demande: u64,
        ik: Ik,
        id: Id,
        code: Option<Texte>,
    },
    /// Messages affichés (1 s à l'écran) : plus « non lus », accusés, leur minuteur part. Un
    /// message protégé n'est vu qu'à son ouverture.
    Vus { ik: Ik, ids: Vec<Id> },
    /// Discussion quittée : ses messages protégés ouverts sont effacés.
    Quitter { ik: Ik },
    /// App en arrière-plan : comme [`Evenement::Quitter`], pour toutes les discussions (D42-165).
    ArrierePlan,
    /// Capture d'écran de la discussion `ik`, ou écran filmé, tentée ou réussie : l'autre le voit (D42-169, D42-201).
    /// Dans le doute, l'app dit « réussie ».
    Capture { demande: u64, ik: Ik, quoi: Capture },
    /// « Nettoyer la discussion ».
    Nettoyer {
        demande: u64,
        ik: Ik,
        pour_deux: bool,
    },
    /// « Renvoyer », comme un nouveau message : le mien, `id`, pas parti ou effacé sans avoir été vu ;
    /// sans `id`, tous ceux effacés sans avoir été vus (D42-117).
    Renvoyer {
        demande: u64,
        ik: Ik,
        id: Option<Id>,
    },
    /// Discussion épinglée en haut de la liste, sur ce téléphone.
    EpinglerDiscussion { demande: u64, ik: Ik, pose: bool },
    /// La coche du contact est tombée, c'est écrit (réponse à [`Action::Suspect`]).
    SuspectNote { ik: Ik },
    /// Une personne vient de reconnaître le contact : mes demandes d'avant, qui jugeaient l'ancien
    /// téléphone, s'en vont.
    Reconfirmee { ik: Ik },
    /// L'autre est revenu dans la discussion, peut-être d'un autre téléphone : à prouver
    /// (D42-199). `reconnu` : il a le bouclier. Fin : [`Action::Remis`].
    Revenu {
        remise: Option<u64>,
        ik: Ik,
        reconnu: bool,
    },
    /// Je suis revenu moi-même dans la discussion : son retour a pu m'échapper.
    Rentre { ik: Ik, reconnu: bool },
    /// Des messages de ce groupe se sont peut-être perdus.
    Manque { ik: Ik },
    /// Photo d'une demande qui vient d'être acceptée.
    Vignette { ik: Ik, vignette: Vec<u8> },
    /// Toutes les boîtes de `ik` sont relues jusqu'au bout, ou ne le sont plus : dit pour chaque
    /// discussion de [`Discussions::attentes`]. Un délai de preuve ne court que boîtes à jour, et
    /// repart quand elles le redeviennent.
    Boite { ik: Ik, a_jour: bool },
    /// L'app vient d'être déverrouillée : mon téléphone se prouve de nouveau, avec mon prochain
    /// message de chaque discussion. Rien ne part avant : mes contacts ne savent pas que je l'ouvre.
    Deverrouillee,
    /// Réponse à [`Action::Signer`] : clé publique du téléphone et signature ; `None` : la puce n'a
    /// pas signé, le message part quand même. Sans réponse en 10 s, il part aussi ; la preuve arrivée ensuite le suit.
    Signe {
        demande: u64,
        preuve: Option<(ClePub, Vec<u8>)>,
    },
    /// « C'est bien toi ? » : une ligne du fil ([`Corps::PreuvePosee`]), avec les coches d'un message ;
    /// une sans réponse à la fois. `moi` : mon `IK`.
    DemanderPreuve {
        demande: u64,
        ik: Ik,
        moi: Ik,
        reconnue: Reconnue,
    },
    /// Réponse à la demande `id` ([`Corps::PreuveRecue`]), signée par la puce. Un refus ne donne rien ici.
    Prouver {
        demande: u64,
        ik: Ik,
        id: Id,
        reponse: Reponse,
    },
    /// La conversation n'existe plus (blocage, boîte disparue) : rien n'en reste.
    Oublier { ik: Ik },
}

pub enum Action {
    /// À donner aux conversations ([`conversations::Evenement::Remis`]).
    Remis { remise: u64 },
    /// À donner aux conversations ([`conversations::Evenement::Ecrire`]), puis répondre
    /// [`Evenement::Donne`].
    Ecrire {
        demande: u64,
        ik: Ik,
        donnees: Secret,
        minuteur: u8,
        retire: Option<Id>,
    },
    /// À donner aux conversations ([`conversations::Evenement::Oublier`]), puis répondre
    /// [`Evenement::Donne`].
    Oublier {
        demande: u64,
        ik: Ik,
        ids: Vec<Id>,
        par: Option<Secret>,
    },
    /// À donner aux conversations ([`conversations::Evenement::Fichier`]), puis répondre
    /// [`Evenement::Serveur`].
    Serveur {
        demande: u64,
        ik: Ik,
        piece: Id,
        quoi: SurFichier,
    },
    /// Octets de la pièce `piece` de la discussion `ik` à lire, écrire, envoyer ou recevoir, puis
    /// répondre [`Evenement::Fichier`].
    Fichier {
        demande: u64,
        ik: Ik,
        piece: Id,
        quoi: fichiers::Quoi,
    },
    /// Téléchargement commencé ([`fichiers::Quoi::Telecharger`]) qui ne finira pas : effacer ce qui en est écrit.
    Jeter { ik: Ik, piece: Id },
    /// Écrire d'un bloc, chiffrés par l'app, les enregistrements de la discussion `ik`, dans l'ordre
    /// des actions, puis répondre [`Evenement::Range`]. L'écran de `ik` est à relire. Une pièce que
    /// plus aucun enregistrement ne nomme est à effacer du téléphone.
    Ranger {
        ecriture: u64,
        ik: Ik,
        lignes: Vec<Rangement>,
    },
    /// Effacer tous les enregistrements de `ik`, puis répondre [`Evenement::Range`].
    Effacer { ecriture: u64, ik: Ik },
    /// Fin d'une demande ; [`Evenement::Envoyer`] : l'identifiant du message.
    Reponse {
        demande: u64,
        resultat: Result<Option<Id>, Refus>,
    },
    /// Contenu d'un message protégé ouvert, rendu une seule fois : à lâcher dès que la ligne a
    /// quitté le fil.
    Contenu {
        demande: u64,
        ik: Ik,
        id: Id,
        contenu: Contenu,
    },
    /// La coche verte du contact devient grise ([`Coche::suspect`]) : à écrire, puis répondre
    /// [`Evenement::SuspectNote`] ; redit à chaque ouverture jusque-là.
    Suspect { ik: Ik },
    /// Invitation dans un groupe déjà accepté : [`conversations::Evenement::EntrerGroupe`], que
    /// [`crate::app`] fait elle-même. Sa ligne reste, à toucher si l'app est tuée avant.
    Entrer { s_conv: Graine, acces: Graine },
    /// Mon geste ne partira jamais, à dire à la personne. Modification ou réaction : le message
    /// `id` est redevenu comme avant ; un autre geste n'est pas défait.
    GestePerdu {
        ik: Ik,
        id: Option<Id>,
        geste: GestePerdu,
    },
    /// Signer `enonce` (ECDSA P-256, SHA-256, DER) avec la clé du téléphone, dans sa puce, propre à cette
    /// identité, sans rien demander à la personne, puis répondre [`Evenement::Signe`].
    Signer {
        demande: u64,
        ik: Ik,
        enonce: Vec<u8>,
    },
    /// Envoyer [`Evenement::Heure`] à `a` (horloge monotone) ; remplace le réveil d'avant.
    Reveiller { a: u64 },
}

/// Un enregistrement à écrire, à la place de celui de même `cle`. `fin` et `piece` se rangent à côté,
/// pour le ménage app fermée ([`crate::hors_ligne`]).
pub struct Rangement {
    /// `None` : la tête.
    pub cle: Option<u64>,
    /// `None` : à effacer.
    pub octets: Option<Secret>,
    /// Quand le message s'efface (ms, heure du serveur) ; rien pour la tête, une note, un message que
    /// j'ai épinglé.
    pub fin: Option<u64>,
    /// Pièce que le message nomme.
    pub piece: Option<[u8; 16]>,
}

/// Enregistrement déchiffré par l'app ; `cle` : celle de [`Action::Ranger`].
pub struct Enregistrement {
    pub ik: Ik,
    pub cle: Option<u64>,
    pub octets: Secret,
}

/// Une discussion dans la liste.
pub struct Resume<'a> {
    pub ik: Ik,
    pub epinglee: bool,
    pub non_lus: usize,
    /// Dernier message (ms, heure du serveur), même effacé depuis.
    pub activite: u64,
    pub dernier: Option<&'a Ligne>,
}

/// Envoi en cours : la preuve de mon téléphone, qui n'est pas dans la file.
const PREUVE: u64 = 0;

/// À faire une fois l'état rangé.
enum Apres {
    Remis(u64),
    Reponse(u64, Result<Option<Id>, Refus>),
    Contenu(u64, Id, Contenu),
    GestePerdu(Option<Id>, GestePerdu),
    Entrer(Graine, Graine),
}

/// Rangement en cours.
struct Ecriture {
    ik: Ik,
    lignes: Vec<u64>,
    /// La tête, avec les envois jusqu'à ce numéro.
    tete: Option<u64>,
    apres: Vec<Apres>,
}

#[derive(Default)]
struct Discussion {
    fil: Fil,
    /// Lignes à mettre dans mes notes.
    a_noter: Vec<(Id, Texte)>,
    /// Elles y sont ; leur retrait d'ici s'écrit après.
    notee: bool,
    apres: Vec<Apres>,
    /// Rangement raté : pas avant cette heure.
    refaire: Option<u64>,
    /// Demande faite aux conversations, et l'envoi qu'elle porte.
    en_cours: Option<(u64, u64)>,
    /// Prochain envoi : pas avant cette heure.
    attente: u64,
    /// Toutes ses boîtes relues jusqu'au bout ([`Evenement::Boite`]).
    a_jour: bool,
    /// [`Action::Suspect`] donnée.
    suspect_dit: bool,
    /// Mon téléphone s'est prouvé depuis le dernier déverrouillage ou retour.
    prouve: bool,
    /// Le prouver sans attendre un message.
    vite: bool,
    signature: Signature,
    /// Fichier que le serveur finit, et pas avant quelle heure le prochain.
    fin: Option<(u64, Id)>,
    attente_fin: u64,
}

/// Preuve de mon téléphone en route.
#[derive(Default)]
enum Signature {
    #[default]
    Rien,
    /// Demandée à la puce : demande, message qui la portera, son heure, et attendue jusqu'à
    /// (horloge monotone).
    Demandee(u64, Id, u64, u64),
    Prete(Secret),
}

/// « Notes pour moi » : rangées comme une discussion, sans personne en face ; rien n'en part. Cette clé
/// n'est celle d'aucun compte : aucun point de la courbe ne s'écrit ainsi.
pub const NOTES: Ik = [0xFD; 32];

pub struct Discussions {
    /// Mon `IK` ; rien : conversations pas ouvertes, tout ce qui leur est destiné attend.
    moi: Option<Ik>,
    compte: String,
    discussions: BTreeMap<Ik, Discussion>,
    ecritures: BTreeMap<u64, Ecriture>,
    /// Discussions à effacer du disque : écriture en cours, sinon heure du prochain essai.
    effacements: BTreeMap<Ik, Result<u64, u64>>,
    /// Fichiers en route, par message.
    transits: BTreeMap<(Ik, Id), Transit>,
    numero: u64,
    reveil: Option<u64>,
    vu_masque: bool,
}

fn rangements(f: &Fil, lignes: &[u64], tete: bool, compte: &str) -> Vec<Rangement> {
    let une = |n: &u64| {
        let octets = f.ranger_ligne(*n, compte);
        let l = f.lignes.get(n).filter(|_| octets.is_some());
        Rangement {
            cle: Some(*n),
            octets,
            fin: l.map(Ligne::fin).filter(|f| *f < u64::MAX),
            piece: l.and_then(Ligne::piece).map(|p| p.piece),
        }
    };
    let tete = tete.then(|| Rangement {
        cle: None,
        octets: f.ranger_tete(compte),
        fin: None,
        piece: None,
    });
    lignes.iter().map(une).chain(tete).collect()
}

/// App fermée : effet du temps sur ces lignes, comme [`Discussion::echus`] le ferait dans le fil
/// entier.
pub(crate) fn menage(
    cx: &Cx,
    compte: &str,
    tete: Option<&[u8]>,
    lignes: &[(u64, Secret)],
) -> Vec<Rangement> {
    let mut d = Discussion::default();
    if let Some(o) = tete
        && d.fil.lire_tete(o, compte).is_none()
    {
        d.fil.tete_touchee = true;
    }
    for (n, o) in lignes {
        if d.fil.lire_ligne(*n, o, compte).is_none() {
            d.fil.touchees.insert(*n);
        }
    }
    d.echus(cx);
    let touchees: Vec<u64> = d.fil.touchees.iter().copied().collect();
    rangements(&d.fil, &touchees, d.fil.tete_touchee, compte)
}

fn ecrire(donnees: Secret, minuteur: u8) -> Quoi {
    Quoi::Ecrire {
        donnees,
        minuteur,
        message: false,
        retire: None,
    }
}

/// Geste sans contenu : son minuteur ne sert qu'à le renvoyer si l'autre a changé de téléphone.
fn geste(cx: &Cx, m: MessageConv) -> Result<Quoi, Refus> {
    Ok(ecrire(enveloppe_conv(cx, neuf()?, m)?, SEPT_JOURS))
}

/// Minuteur de ce qui accompagne un message reçu ; celui d'un message hostile peut ne pas partir.
fn minuteur_de(l: &Ligne) -> u8 {
    if MINUTEURS_ENVOI.contains(&l.minuteur) {
        l.minuteur
    } else {
        SEPT_JOURS
    }
}

/// Minuteur d'un geste sur le message `l` : il peut partir tant que `l` existe (sa copie est oubliée
/// avec lui) ; « Dès lu », aucune copie n'est gardée une fois déposé.
fn minuteur_geste(l: &Ligne) -> u8 {
    if l.minuteur == 1 { 1 } else { SEPT_JOURS }
}

/// Geste fait par la personne et sans état d'avant ; les autres partent d'eux-mêmes, ou un geste
/// suivant les remplace.
fn geste_voulu(q: &Quoi) -> bool {
    use MessageConv as M;
    let Quoi::Ecrire { donnees, .. } = q else {
        return false;
    };
    let conv = decoder_conv(donnees).ok().flatten().map(|e| e.message);
    let salon = || decoder(donnees).ok().map(|e| e.message);
    match conv {
        Some(m) => matches!(
            m,
            M::Nettoyage
                | M::Epingle { .. }
                | M::QuestionReponse { .. }
                | M::QuestionVerdict { .. }
                | M::PreuveReponse { .. }
        ),
        None => matches!(salon(), Some(Message::Retrait { .. })),
    }
}

/// Ma demande peut encore être jugée : attendue, ou marquée « sans réponse » trop tôt.
fn preuve_reste(l: &Ligne) -> bool {
    let tard = |v| matches!(v, Verdict::SansReponse | Verdict::EncoreSansReponse);
    preuve_attendue(l) || matches!(l.corps, Corps::PreuvePosee { verdict: Some(v), .. } if tard(v))
}

/// Jusqu'à quand ma demande vue attend sa réponse.
fn delai(l: &Ligne) -> Option<u64> {
    match l.corps {
        Corps::PreuvePosee {
            limite,
            verdict: None,
            ..
        } => limite,
        _ => None,
    }
}

/// Fin d'un délai donné à l'autre pour se prouver.
fn delai_preuve(cx: &Cx) -> Option<u64> {
    Some(cx.maintenant.saturating_add(ATTENTE_PREUVE_MS))
}

/// Ma demande « C'est bien toi ? », attendue ou jugée.
fn ma_preuve(l: &Ligne) -> bool {
    matches!(l.corps, Corps::PreuvePosee { .. })
}

/// Une copie peut rester pour un renvoi : mon message, mon geste, ou ma réponse à sa question.
fn copie(l: &Ligne) -> bool {
    l.moi || l.geste || matches!(l.corps, Corps::QuestionRecue { .. })
}

/// Ma demande de preuve attend encore.
fn preuve_attendue(l: &Ligne) -> bool {
    matches!(l.corps, Corps::PreuvePosee { verdict: None, .. })
        && !matches!(l.etat, Etat::Echec | Etat::NonVu)
}

/// Demande de l'autre à laquelle je peux encore répondre : pas vue, ou vue depuis moins de 30 s.
fn preuve_ouverte(l: &Ligne, maintenant: u64) -> bool {
    let attend = matches!(
        l.corps,
        Corps::PreuveRecue {
            repondue: false,
            ..
        }
    );
    attend && (l.vu).is_none_or(|vu| maintenant < vu.saturating_add(DELAI_PREUVE_MS))
}

/// Retrait d'un message dans l'état `etat` : son dépôt est vidé du serveur s'il y est encore.
fn retirer_chez_lui(donnees: Secret, etat: Etat) -> Quoi {
    Quoi::Ecrire {
        donnees,
        minuteur: SEPT_JOURS,
        message: false,
        retire: match etat {
            Etat::Confie(envoi) => Some(envoi),
            _ => None,
        },
    }
}

fn neuf() -> Result<Id, Refus> {
    nouvel_id().map_err(Refus::Moteur)
}

impl Piece {
    fn neuve(
        piece: Id,
        nom: &str,
        mime: String,
        taille: u64,
        sorte: SortePiece,
        original: Option<Original>,
    ) -> Result<Self, Refus> {
        let palier = bucket_for(taille).ok();
        Ok(Self {
            r: graine()?,
            piece,
            palier: palier.ok_or(Refus::TropGros)?,
            nom: Zeroizing::new(nettoyer_nom(nom)),
            mime,
            taille,
            sorte,
            duree_ms: None,
            transfert: Transfert::Envoi {
                k: graine()?,
                scelles: Vec::new(),
                pret: false,
                original,
            },
        })
    }
}

fn graine() -> Result<Graine, Refus> {
    fil::graine().map_err(Refus::Moteur)
}

fn enveloppe_conv(cx: &Cx, id: Id, message: MessageConv) -> Result<Secret, Refus> {
    let mut e = EnveloppeConv {
        id,
        heure_ms: cx.maintenant,
        regle: Regle::Desactive,
        message,
    };
    let r = encoder_conv(&e).map_err(Refus::Moteur);
    if let MessageConv::Question { x } | MessageConv::QuestionReponse { x, .. } = &mut e.message {
        x.zeroize();
    }
    r
}

fn preparer(x: &str) -> Result<Texte, Refus> {
    if contient_cle_recup(x) {
        return Err(Refus::CleRecup);
    }
    preparer_texte(x).map(Zeroizing::new).map_err(Refus::Moteur)
}

/// Un titre, vide ou non, puis une ligne par case ; l'écran limite la longueur d'une ligne.
fn preparer_liste(x: &str, coches: &[bool]) -> Result<Texte, Refus> {
    let (titre, lignes) = x.split_once('\n').ok_or(Refus::Interdit)?;
    if lignes.split('\n').count() != coches.len() {
        return Err(Refus::Interdit);
    }
    let mut l = Zeroizing::new(String::new());
    if !titre.trim().is_empty() {
        l.push_str(&preparer(titre)?);
    }
    for x in lignes.split('\n') {
        l.push('\n');
        l.push_str(&preparer(x)?);
    }
    preparer(&l)?;
    Ok(l)
}

fn basculer(r: &mut Option<String>, emoji: &str) {
    *r = (r.as_deref() != Some(emoji)).then(|| emoji.to_owned());
}

impl Discussion {
    fn ligne(&self, id: &Id) -> Result<&Ligne, Refus> {
        self.fil.ligne(id).ok_or(Refus::Absent)
    }

    fn ordinaire(&self, id: &Id) -> Result<&Ligne, Refus> {
        let l = self.ligne(id)?;
        l.ordinaire().then_some(l).ok_or(Refus::Interdit)
    }

    /// Message que mes gestes peuvent viser : mon fichier pas encore parti, ils arriveraient avant lui.
    fn visable(&self, id: &Id) -> Result<&Ligne, Refus> {
        let l = self.ordinaire(id)?;
        (!l.en_envoi()).then_some(l).ok_or(Refus::Interdit)
    }

    /// Message neuf au bas du fil, à envoyer ; sans `donnees` : quand son fichier sera au serveur.
    fn envoyer(&mut self, cx: &Cx, id: Id, corps: Corps, donnees: Option<Secret>, minuteur: u8) {
        self.fil.ajouter(Ligne {
            id,
            moi: true,
            heure: cx.maintenant,
            depuis: cx.maintenant,
            minuteur,
            corps,
            etat: Etat::Attente,
            modifie: false,
            vu: None,
            vu_discret: false,
            non_lu: false,
            ma_reaction: None,
            sa_reaction: None,
            auteur: None,
            reactions: Vec::new(),
            geste: false,
            preuve: None,
            epingle: None,
            note: None,
        });
        if let Some(donnees) = donnees {
            self.sortir_message(id, donnees, minuteur);
        }
    }

    fn sortir_message(&mut self, id: Id, donnees: Secret, minuteur: u8) {
        let quoi = Quoi::Ecrire {
            donnees,
            minuteur,
            message: true,
            retire: None,
        };
        self.fil.sortir(Some(id), quoi);
    }

    fn neuf(&mut self, cx: &Cx, quoi: Neuf, minuteur: u8) -> Result<Option<Id>, Refus> {
        if !MINUTEURS_ENVOI.contains(&minuteur) {
            return Err(Refus::MinuteurRefuse);
        }
        if self.fil.sortie.len() >= SORTIE_MAX {
            return Err(Refus::Pleine);
        }
        let (id, t) = (neuf()?, cx.maintenant);
        let (corps, donnees) = match quoi {
            Neuf::Texte { x, cite } => {
                if let Some(l) = cite.and_then(|c| self.fil.ligne(&c))
                    && !l.ordinaire()
                {
                    return Err(Refus::Interdit);
                }
                let x = preparer(&x)?;
                let donnees = enveloppe_texte(id, t, &x, cite).map_err(Refus::Moteur)?;
                (Corps::Texte { x, cite }, Some(donnees))
            }
            Neuf::Fichier {
                piece,
                nom,
                mime,
                taille,
                sorte,
                duree_ms,
            } if taille <= PETIT_MAX => {
                let p = Piece {
                    duree_ms,
                    ..Piece::neuve(piece, &nom, mime, taille, sorte, None)?
                };
                (self.a_envoyer(id, t, p)?, None)
            }
            Neuf::Fichier { .. } => return Err(Refus::TropGros),
            Neuf::Gros {
                piece,
                nom,
                mime,
                taille,
                original,
            } => {
                if taille <= PETIT_MAX {
                    return Err(Refus::Interdit);
                }
                if self.fil.canal {
                    return Err(Refus::TropGros);
                }
                let sorte = SortePiece::Fichier;
                let p = Piece::neuve(piece, &nom, mime, taille, sorte, Some(original))?;
                (self.a_envoyer(id, t, p)?, None)
            }
            Neuf::Protege {
                genre,
                duree_ms,
                contenu,
                code,
                secours,
            } => {
                let contenu = match contenu {
                    Contenu::Texte { x } => Contenu::Texte { x: preparer(&x)? },
                    c => c,
                };
                let coffre = match &code {
                    Some(c) if !code_valide(c) => return Err(Refus::CodeInvalide),
                    Some(c) => sceller_code(&id, genre, &contenu, c).map_err(Refus::Moteur)?,
                    None => Coffre::Face(contenu),
                };
                let message = MessageConv::Protege {
                    secours,
                    genre,
                    duree_ms,
                    coffre,
                };
                let corps = Corps::Protege {
                    genre,
                    duree_ms,
                    code: code.is_some(),
                    lecture: Lecture::NEUF,
                    enveloppe: None,
                };
                (corps, Some(enveloppe_conv(cx, id, message)?))
            }
            Neuf::Question(x) => {
                let x = preparer(&x)?;
                let message = MessageConv::Question { x: x.to_string() };
                let corps = Corps::QuestionPosee {
                    x,
                    etat: QuestionPosee::Attente,
                    reponse: None,
                };
                (corps, Some(enveloppe_conv(cx, id, message)?))
            }
            Neuf::Sondage { .. } | Neuf::Liste { .. } => return Err(Refus::Interdit),
        };
        self.envoyer(cx, id, corps, donnees, minuteur);
        Ok(Some(id))
    }

    /// Mon message `id` quitte le fil et la boîte d'envoi ; vrai : l'autre l'a peut-être.
    fn retirer(&mut self, id: &Id) -> bool {
        let parti = self.fil.parti(id);
        let copie = self.fil.retirer(id).is_some_and(|l| copie(&l));
        if copie && parti {
            let ids = vec![*id];
            self.fil.sortir(None, Quoi::Oublier { ids, par: None });
        }
        parti
    }

    fn agir(&mut self, cx: &Cx, id: Id, acte: Acte) -> Result<(), Refus> {
        let t = cx.maintenant;
        match acte {
            Acte::Reagir(emoji) => {
                let l = self.visable(&id)?;
                let (minuteur, avant) = (minuteur_geste(l), l.ma_reaction.clone());
                let message = Message::Reaction {
                    cible: id,
                    emoji: emoji.clone(),
                };
                let donnees = enveloppe(neuf()?, t, message).map_err(Refus::Moteur)?;
                if let Some(l) = self.fil.changer(&id) {
                    basculer(&mut l.ma_reaction, &emoji);
                }
                let avant = Avant::Reaction { avant, emoji };
                self.fil.sortir_geste(id, ecrire(donnees, minuteur), avant);
            }
            Acte::Modifier(x) => {
                let l = self.ordinaire(&id)?;
                let (heure, minuteur, modifie) = (l.heure, minuteur_geste(l), l.modifie);
                let Corps::Texte { x: ancien, cite } = &l.corps else {
                    return Err(Refus::Interdit);
                };
                let (ancien, cite) = (ancien.clone(), *cite);
                let vu = l.vu.is_some() && !self.fil.canal;
                if !l.moi || vu || l.etat == Etat::Echec {
                    return Err(Refus::Interdit);
                }
                let x = preparer(&x)?;
                let remplace = enveloppe_texte(id, heure, &x, cite).map_err(Refus::Moteur)?;
                if self.fil.parti(&id) {
                    let modif = Message::Modif {
                        cible: id,
                        x: x.to_string(),
                    };
                    let modif = enveloppe(neuf()?, t, modif).map_err(Refus::Moteur)?;
                    let (ids, par) = (vec![id], Some(remplace));
                    self.fil.sortir(Some(id), Quoi::Oublier { ids, par });
                    let x = ancien;
                    let avant = self.fil.reprendre_texte(&id);
                    let avant = avant.unwrap_or(Avant::Texte { x, modifie });
                    self.fil.sortir_geste(id, ecrire(modif, minuteur), avant);
                } else {
                    self.fil.remplacer(&id, remplace);
                }
                if let Some(l) = self.fil.changer(&id) {
                    l.corps = Corps::Texte { x, cite };
                    l.modifie = true;
                }
            }
            Acte::Supprimer { pour_deux } => {
                let Ligne { etat, moi, .. } = *self.ligne(&id)?;
                let message = Message::Retrait { cible: id };
                let donnees = enveloppe(neuf()?, t, message).map_err(Refus::Moteur)?;
                let a_finir = self.fil.a_finir.len();
                match (self.retirer(&id), pour_deux) {
                    (true, true) => self.fil.sortir(None, retirer_chez_lui(donnees, etat)),
                    // L'autre garde le message, et peut encore vouloir son fichier.
                    (true, false) if moi => self.fil.a_finir.truncate(a_finir),
                    _ => {}
                }
            }
            Acte::Epingler(pose) => {
                if !self.visable(&id)?.ecrit() {
                    return Err(Refus::Interdit);
                }
                if !pose && self.fil.epingle.is_none_or(|(i, _)| i != id) {
                    return Ok(());
                }
                let g = geste(cx, MessageConv::Epingle { cible: id, pose })?;
                self.fil.epingle_note = pose.then(neuf).transpose()?;
                let fin = t.saturating_add(JOUR);
                self.fil.epingler(true, pose.then_some((id, fin)));
                // Part même si ce message est supprimé avant : elle remplace la précédente.
                self.fil.sortir(None, g);
            }
            Acte::Voter(_) | Acte::Haut(_) | Acte::Lister { .. } | Acte::Cocher { .. } => {
                return Err(Refus::Interdit);
            }
            Acte::Termine => self.lire(&id, Geste::Termine)?,
            Acte::Telecharger | Acte::Arreter => {
                let oui = matches!(acte, Acte::Telecharger);
                let recu = |p: &Piece| matches!(p.transfert, Transfert::Reception { .. });
                if !self.ordinaire(&id)?.piece().is_some_and(recu) {
                    return Err(Refus::Interdit);
                }
                if let Some(l) = self.fil.changer(&id)
                    && let Corps::Piece(p) = &mut l.corps
                    && let gros = p.gros()
                    && let Transfert::Reception { voulue, faits, .. } = &mut p.transfert
                {
                    *voulue = oui;
                    if gros && !oui {
                        *faits = 0;
                    }
                }
            }
            Acte::Enregistree => {
                let l = self.ordinaire(&id)?;
                if l.moi || !matches!(l.corps, Corps::Piece(_)) || l.pas_recue() {
                    return Err(Refus::Interdit);
                }
                let message = Message::PieceTelechargee { ids: vec![id] };
                let donnees = enveloppe(neuf()?, t, message).map_err(Refus::Moteur)?;
                self.fil.sortir(None, ecrire(donnees, SEPT_JOURS));
            }
            Acte::Repondre(x) => {
                let l = self.ligne(&id)?;
                let Corps::QuestionRecue { etat, .. } = &l.corps else {
                    return Err(Refus::Interdit);
                };
                let suite = etat.repondre().ok_or(Refus::Interdit)?;
                let minuteur = minuteur_de(l);
                let x = preparer(&x)?.to_string();
                let message = MessageConv::QuestionReponse { cible: id, x };
                let donnees = enveloppe_conv(cx, neuf()?, message)?;
                self.fil.sortir(Some(id), ecrire(donnees, minuteur));
                if let Some(Ligne {
                    corps: Corps::QuestionRecue { etat, .. },
                    ..
                }) = self.fil.changer(&id)
                {
                    *etat = suite;
                }
            }
            Acte::Accepter => {
                let Some(Ligne {
                    corps:
                        Corps::Invitation {
                            quoi: Invite::Proposee { groupe, acceptee },
                            ..
                        },
                    ..
                }) = self.fil.changer(&id)
                else {
                    return Err(Refus::Interdit);
                };
                if !std::mem::replace(acceptee, true) {
                    let accord = MessageConv::GroupeAccord { groupe: *groupe };
                    let accord = geste(cx, accord)?;
                    self.fil.sortir(None, accord);
                }
            }
            Acte::Juger(accepte) => {
                let Corps::QuestionPosee { etat, .. } = &self.ligne(&id)?.corps else {
                    return Err(Refus::Interdit);
                };
                let juge = etat.juger(accepte, Coche::Verte);
                let (_, coche) = juge.ok_or(Refus::Interdit)?;
                let verdict = MessageConv::QuestionVerdict { cible: id, accepte };
                let verdict = geste(cx, verdict)?;
                self.retirer(&id);
                self.fil.sortir(None, verdict);
                self.fil.suspect |= coche == Coche::Grise;
            }
        }
        Ok(())
    }

    /// Mon geste sur `cible` est perdu : la ligne redevient comme avant lui. `rang` : ceux des
    /// `gestes` d'avant lui, qui ne changent pas.
    fn defaire(&mut self, cible: Id, avant: Avant, rang: usize) {
        let geste = match avant {
            Avant::Texte { x, modifie } => {
                if let Some(l) = self.fil.changer(&cible)
                    && let Corps::Texte { x: texte, .. } = &mut l.corps
                {
                    (*texte, l.modifie) = (x, modifie);
                }
                GestePerdu::Modification
            }
            Avant::Reaction {
                avant: mut etat, ..
            } => {
                let confies = self.fil.gestes.iter_mut().skip(rang);
                let confies = confies.filter(|g| g.cible == cible);
                let sortie = self.fil.sortie.iter_mut();
                let sortie = sortie.filter(|s| s.cible == Some(cible));
                let suivants = confies.map(|g| &mut g.avant);
                for a in suivants.chain(sortie.filter_map(|s| s.avant.as_mut())) {
                    if let Avant::Reaction { avant, emoji } = a {
                        avant.clone_from(&etat);
                        basculer(&mut etat, emoji);
                    }
                }
                if let Some(l) = self.fil.changer(&cible) {
                    l.ma_reaction = etat;
                }
                GestePerdu::Reaction
            }
        };
        self.apres.push(Apres::GestePerdu(Some(cible), geste));
    }

    /// Message protégé reçu, fermé : ouvert par Face ID (`None`) ou par ce code.
    fn ouvrir(
        &mut self,
        cx: &Cx,
        id: Id,
        code: Option<Texte>,
        discret: bool,
    ) -> Result<Contenu, Refus> {
        let Corps::Protege {
            genre,
            lecture: Lecture::Ferme { rates },
            enveloppe: Some(env),
            ..
        } = &self.ligne(&id)?.corps
        else {
            return Err(Refus::Interdit);
        };
        let (genre, rates) = (*genre, *rates);
        let Ok(Some(EnveloppeConv {
            message: MessageConv::Protege { coffre, .. },
            ..
        })) = decoder_conv(env)
        else {
            return Err(Refus::Interdit);
        };
        let contenu = match (coffre, code) {
            (Coffre::Face(c), None) => Some(c),
            (Coffre::Code { .. }, Some(c)) if !code_valide(&c) => {
                return Err(Refus::CodeInvalide);
            }
            (c, Some(code)) => ouvrir_code(&id, genre, &c, &code).map_err(Refus::Moteur)?,
            _ => return Err(Refus::Interdit),
        };
        let Some(contenu) = contenu else {
            self.lire(&id, Geste::CodeFaux)?;
            let reste = TENTATIVES.saturating_sub(rates.saturating_add(1));
            if reste == 0 {
                let echec = geste(cx, MessageConv::ProtegeEchec { cible: id })?;
                self.fil.sortir(None, echec);
                if let Some(l) = self.fil.changer(&id) {
                    l.vu = Some(cx.maintenant);
                    l.non_lu = false;
                }
            }
            return Err(Refus::MauvaisCode { reste });
        };
        self.accuser(cx, vec![id], discret)?;
        let maintenant_ms = cx.t;
        self.lire(&id, Geste::Ouvert { maintenant_ms })?;
        Ok(contenu)
    }

    /// Geste sur un message protégé reçu : le contenu quitte la ligne dès qu'elle n'est plus
    /// fermée, la ligne quitte le fil une fois lue.
    fn lire(&mut self, id: &Id, geste: Geste) -> Result<(), Refus> {
        let Some(Ligne {
            moi: false,
            corps:
                Corps::Protege {
                    genre,
                    lecture,
                    enveloppe,
                    ..
                },
            ..
        }) = self.fil.changer(id)
        else {
            return Err(Refus::Interdit);
        };
        *lecture = lecture.suite(*genre, geste);
        match lecture {
            Lecture::Ferme { .. } => {}
            Lecture::Efface => {
                self.fil.retirer(id);
            }
            _ => *enveloppe = None,
        }
        Ok(())
    }

    /// Minuteur de ces messages reçus parti maintenant, dit à l'app de l'autre ; `discret` : sans
    /// qu'elle montre « Vu ».
    fn accuser(&mut self, cx: &Cx, ids: Vec<Id>, discret: bool) -> Result<(), Refus> {
        for ids in ids.chunks(IDS_MAX) {
            let (neuf, t, l) = (neuf()?, cx.maintenant, ids.to_vec());
            let vu = if discret {
                enveloppe_conv(cx, neuf, MessageConv::VuDiscret { ids: l })?
            } else {
                enveloppe(neuf, t, Message::Vu { ids: l }).map_err(Refus::Moteur)?
            };
            self.fil.sortir(None, ecrire(vu, SEPT_JOURS));
            for id in ids {
                if let Some(l) = self.fil.changer(id) {
                    l.vu = Some(cx.maintenant);
                    l.non_lu = false;
                }
            }
        }
        Ok(())
    }

    fn vus(&mut self, cx: &Cx, ids: Vec<Id>, discret: bool) {
        let mut a_dire = Vec::new();
        for id in ids {
            let Some(l) = self.fil.ligne(&id) else {
                continue;
            };
            let muet =
                matches!(l.corps, Corps::Protege { .. }) || l.corps.systeme() || l.pas_recue();
            if !l.moi && l.vu.is_none() && !muet && !a_dire.contains(&id) {
                a_dire.push(id);
            } else if l.non_lu
                && let Some(l) = self.fil.changer(&id)
            {
                l.non_lu = false;
            }
        }
        // Seul l'aléa du système peut manquer : ces messages restent non lus, redits plus tard.
        let _ = self.accuser(cx, a_dire, discret);
    }

    fn quitter(&mut self) {
        let ouvert = |l: &&Ligne| {
            matches!(&l.corps, Corps::Protege { lecture, .. }
                if matches!(lecture, Lecture::Ouvert { .. }))
        };
        let l = self.fil.lignes.values().filter(ouvert);
        for id in l.map(|l| l.id).collect::<Vec<_>>() {
            let _ = self.lire(&id, Geste::Quitte);
        }
    }

    /// Tout le fil effacé ; `garder` (demandé par l'autre) : mes messages qu'il n'a pas encore pu
    /// recevoir restent, les lignes qui disent ce qu'il a enregistré ou capturé, et mes « C'est bien
    /// toi ? » : les effacer serait un moyen de ne pas répondre.
    /// Mes fichiers restent au serveur si l'autre garde leurs messages.
    fn nettoyer(&mut self, garder: bool, pour_deux: bool) {
        let reste = |l: &Ligne| l.corps.systeme() || ma_preuve(l);
        let part = |l: &&Ligne| !garder || self.fil.parti(&l.id) && !reste(l);
        let l = self.fil.lignes.values().filter(part);
        let mut ids: Vec<Id> = l.map(|l| l.id).collect();
        ids.retain(|i| {
            let (parti, a_finir) = (self.fil.parti(i), self.fil.a_finir.len());
            let l = self.fil.retirer(i);
            if parti && !pour_deux && l.as_ref().is_some_and(|l| l.moi) {
                self.fil.a_finir.truncate(a_finir);
            }
            l.is_some_and(|l| copie(&l)) && parti
        });
        if !ids.is_empty() {
            self.fil.sortir(None, Quoi::Oublier { ids, par: None });
        }
    }

    /// L'autre a nettoyé pour nous deux. Mes messages qu'il n'a pas vus ont pu lui arriver après :
    /// retirés chez lui aussi.
    fn nettoyer_pour_lui(&mut self, cx: &Cx) {
        let non_vus = |l: &&Ligne| l.moi && l.vu.is_none();
        let l = self.fil.lignes.values().filter(non_vus);
        let l: Vec<_> = l.map(|l| (l.id, l.etat)).collect();
        self.nettoyer(true, true);
        for (cible, etat) in l {
            if self.fil.ligne(&cible).is_some() {
                continue;
            }
            // Seul l'aléa du système peut manquer.
            let retrait = neuf().and_then(|id| {
                enveloppe(id, cx.maintenant, Message::Retrait { cible }).map_err(Refus::Moteur)
            });
            if let Ok(donnees) = retrait {
                self.fil.sortir(None, retirer_chez_lui(donnees, etat));
            }
        }
    }

    /// Compte de l'autre supprimé : rien de ce qu'il a écrit ne reste, pas même sur mes messages.
    fn adieu(&mut self) {
        let l = self.fil.lignes.values().filter(|l| !l.corps.systeme());
        let l: Vec<_> = l.map(|l| (l.id, l.moi)).collect();
        for (id, moi) in l {
            if !moi {
                self.retirer(&id);
            } else if let Some(l) = self.fil.changer(&id) {
                l.sa_reaction = None;
                if let Corps::QuestionPosee { etat, reponse, .. } = &mut l.corps
                    && reponse.take().is_some()
                {
                    *etat = QuestionPosee::Attente;
                    l.non_lu = false;
                }
            }
        }
        self.fil.epingler(false, None);
    }

    fn a_envoyer(&self, id: Id, t: u64, p: Piece) -> Result<Corps, Refus> {
        if self.fil.nomme(&p.piece) {
            return Err(Refus::Interdit);
        }
        // Type ou durée refusés : dit maintenant, pas une fois le fichier envoyé.
        enveloppe(id, t, p.message()).map_err(Refus::Moteur)?;
        Ok(Corps::Piece(Box::new(p)))
    }

    fn renvoyer(&mut self, cx: &Cx, un: Option<Id>) -> Result<(), Refus> {
        let a_renvoyer = |l: &&Ligne| {
            let garde = matches!(l.corps, Corps::Texte { .. } | Corps::Piece(_));
            garde
                && match un {
                    Some(id) => {
                        let perimee = |p: &Piece| matches!(p.transfert, Transfert::Perimee(_));
                        l.id == id
                            && (matches!(l.etat, Etat::NonVu | Etat::Echec)
                                || l.piece().is_some_and(perimee))
                    }
                    None => l.etat == Etat::NonVu,
                }
        };
        let l = self.fil.lignes.values().filter(a_renvoyer);
        for id in l.map(|l| l.id).collect::<Vec<_>>() {
            let (neuf, t) = (neuf()?, cx.maintenant);
            let l = self.ligne(&id)?;
            let donnees = match &l.corps {
                Corps::Texte { x, cite } => {
                    Some(enveloppe_texte(neuf, t, x, *cite).map_err(Refus::Moteur)?)
                }
                _ => None,
            };
            if let Some(mut l) = self.fil.retirer(&id) {
                if let Corps::Piece(p) = &mut l.corps {
                    match &mut p.transfert {
                        Transfert::Envoi {
                            original: Some(o), ..
                        }
                        | Transfert::Perimee(o) => {
                            let date = o.date;
                            p.cles_neuves(date).map_err(Refus::Moteur)?;
                        }
                        // Le même fichier, sous les mêmes clés ; ce que le serveur a encore n'est pas refait.
                        Transfert::Envoi { pret, .. } => {
                            *pret = false;
                            self.fil.a_finir.retain(|x| *x != p.piece);
                        }
                        _ => {}
                    }
                }
                self.envoyer(cx, neuf, l.corps, donnees, l.minuteur);
            }
        }
        Ok(())
    }

    // ------------------------------------------------------------ messages reçus

    /// `reconnu` : clé reconnue de l'autre ; `entre` : son `IK`, la mienne.
    fn recevoir(
        &mut self,
        cx: &Cx,
        donnees: Secret,
        minuteur: u8,
        reconnu: Option<ClePub>,
        entre: Option<(Ik, Ik)>,
    ) {
        match decoder_conv(&donnees) {
            Ok(Some(EnveloppeConv {
                id,
                heure_ms,
                message: MessageConv::Telephone { cle, signature },
                ..
            })) => {
                let Some((lui, moi)) = entre else { return };
                let enonce = enonce_telephone(&id, heure_ms, &lui, &moi);
                let bonne = signe(&cle, &enonce, &signature);
                if bonne {
                    self.fil.telephone = Some(cle);
                }
                if let Some(r) = reconnu {
                    self.fil.du = None;
                    self.fil.suspect |= !bonne || r != cle;
                }
                self.fil.tete_touchee = true;
            }
            Ok(Some(e)) => self.recevoir_conv(cx, e, donnees, minuteur),
            Ok(None) => {
                if let Ok(e) = decoder(&donnees) {
                    self.recevoir_salon(cx, e.id, e.heure_ms, e.message, minuteur);
                }
            }
            Err(_) => {}
        }
    }

    /// Ligne de mon app, sauf si la dernière le dit déjà.
    fn dire(&mut self, cx: &Cx, corps: Corps) {
        let derniere = self.fil.lignes.values().next_back();
        if derniere.is_none_or(|l| l.corps != corps)
            && let Ok(id) = neuf()
        {
            self.arrivee(cx, id, cx.maintenant, corps, SEPT_JOURS);
        }
    }

    fn arrivee(&mut self, cx: &Cx, id: Id, heure: u64, corps: Corps, minuteur: u8) {
        if self.fil.par_id.contains_key(&id) || self.fil.passes.contains(&id) {
            return;
        }
        let non_lu = !corps.systeme();
        let l = Ligne {
            id,
            moi: false,
            heure: heure.min(cx.maintenant),
            depuis: cx.maintenant,
            minuteur,
            corps,
            etat: Etat::Recu,
            modifie: false,
            vu: None,
            vu_discret: false,
            non_lu,
            ma_reaction: None,
            sa_reaction: None,
            auteur: None,
            reactions: Vec::new(),
            geste: false,
            preuve: None,
            epingle: None,
            note: None,
        };
        self.arrive(cx, l);
    }

    fn arrive(&mut self, cx: &Cx, l: Ligne) {
        let non_lu = l.non_lu;
        if !l.echue(cx.maintenant) {
            self.fil.ajouter(l);
            if let Some(du) = self.fil.du.as_mut().filter(|_| non_lu) {
                du.limite = du.limite.or(delai_preuve(cx));
            }
        }
    }

    /// Mes messages `ids` ne seront plus vus : « pas vu », et la boîte d'envoi lâche les siens.
    fn jamais_vus(&mut self, mut ids: Vec<Id>) {
        ids.retain(|id| {
            let parti = self.fil.parti(id);
            self.fil.lacher(id);
            if let Some(l) = self.fil.changer(id) {
                l.etat = Etat::NonVu;
                // « Dès lu », message protégé, question : aucune copie n'est gardée.
                if l.minuteur == 1 || !matches!(l.corps, Corps::Texte { .. } | Corps::Piece(_)) {
                    let corps = std::mem::replace(&mut l.corps, Corps::Vide);
                    self.fil.finir(&corps);
                }
            }
            parti
        });
        if !ids.is_empty() {
            self.fil.sortir(None, Quoi::Oublier { ids, par: None });
        }
    }

    /// Une conversation vient d'être reprise par l'un de nous : chacun prouve son téléphone, et
    /// mes messages protégés pas encore ouverts ne suivent pas (D42-200).
    fn a_prouver(&mut self, reconnu: bool, cache: bool) {
        let secret = |l: &&Ligne| {
            let protege = matches!(l.corps, Corps::Protege { .. });
            protege && l.moi && l.vu.is_none() && l.etat != Etat::NonVu
        };
        let l = self.fil.lignes.values().filter(secret).map(|l| l.id);
        self.jamais_vus(l.collect());
        self.reprouver();
        self.vite = true;
        self.fil.telephone = None;
        self.fil.tete_touchee = true;
        if reconnu {
            let avant = self.fil.du;
            self.fil.du = Some(Du {
                cache: cache || avant.is_some_and(|d| d.cache),
                limite: avant.and_then(|d| d.limite),
            });
        }
    }

    fn recevoir_salon(&mut self, cx: &Cx, id: Id, heure: u64, m: Message, minuteur: u8) {
        let texte = |x, cite| Corps::Texte {
            x: Zeroizing::new(x),
            cite,
        };
        match m {
            Message::Texte { x } | Message::Inconnu { x: Some(x), .. } => {
                self.arrivee(cx, id, heure, texte(x, None), minuteur)
            }
            Message::Reponse { cible, x } => {
                self.arrivee(cx, id, heure, texte(x, Some(cible)), minuteur)
            }
            Message::Modif { cible, x } => {
                let x = Zeroizing::new(x);
                let modifiable =
                    |l: &Ligne| !l.moi && l.vu.is_none() && matches!(l.corps, Corps::Texte { .. });
                if self.fil.ligne(&cible).is_some_and(modifiable)
                    && let Some(l) = self.fil.changer(&cible)
                    && let Corps::Texte { x: avant, .. } = &mut l.corps
                {
                    *avant = x;
                    l.modifie = true;
                }
            }
            Message::Reaction { cible, emoji } => {
                let connue = self.fil.par_id.contains_key(&id) || self.fil.passes.contains(&id);
                if self.ordinaire(&cible).is_ok()
                    && !connue
                    && let Some(l) = self.fil.changer(&cible)
                {
                    basculer(&mut l.sa_reaction, &emoji);
                    self.fil.passe(id);
                }
            }
            Message::Retrait { cible } => {
                if let Some(l) = self.fil.ligne(&cible) {
                    if !ma_preuve(l) && !l.corps.systeme() {
                        self.retirer(&cible);
                    }
                } else if !self.fil.passes.contains(&cible) {
                    // Retrait arrivé avant son message : celui-ci ne sera pas montré.
                    self.fil.passe(cible);
                }
            }
            Message::Vu { ids } => self.lus(cx, ids, heure, false),
            Message::PieceTelechargee { ids } => {
                if let [cible] = ids[..] {
                    let corps = Corps::Enregistree { cible };
                    self.fil.telechargee(&cible);
                    let piece = |l: &Ligne| l.moi && matches!(l.corps, Corps::Piece(_));
                    if self.fil.ligne(&cible).is_some_and(piece)
                        && !self.fil.lignes.values().any(|l| l.corps == corps)
                    {
                        self.arrivee(cx, id, heure, corps, SEPT_JOURS);
                    }
                }
            }
            m @ Message::Piece { .. } => {
                // Une pièce n'a qu'un message : un second écrirait dans le même fichier.
                if let Some(p) = piece(m).filter(|p| !self.fil.nomme(&p.piece)) {
                    self.arrivee(cx, id, heure, Corps::Piece(Box::new(p)), minuteur);
                }
            }
            _ => {}
        }
    }

    /// Mes messages `ids` vus par l'autre à `heure`.
    fn lus(&mut self, cx: &Cx, ids: Vec<Id>, heure: u64, discret: bool) {
        // Protégé et ouvert : plus rien à renvoyer.
        let mut ouverts = Vec::new();
        for id in ids {
            let attend = |l: &Ligne| l.moi && l.vu.is_none() && l.etat != Etat::NonVu;
            if self.fil.ligne(&id).is_some_and(attend)
                && let Some(l) = self.fil.changer(&id)
            {
                l.vu = Some(heure.clamp(l.heure, cx.maintenant.max(l.heure)));
                l.vu_discret = discret;
                if matches!(l.corps, Corps::Protege { .. }) {
                    ouverts.push(id);
                }
            }
        }
        if !ouverts.is_empty() {
            let (ids, par) = (ouverts, None);
            self.fil.sortir(None, Quoi::Oublier { ids, par });
        }
    }

    /// `de` : membre du groupe ; il ne retire que la sienne. `heure` : celle où il l'a posée, pour que
    /// le message parte en même temps des deux côtés.
    fn epingle_recue(&mut self, cx: &Cx, de: Option<Ik>, heure: u64, cible: Id, pose: bool) {
        // Message déjà effacé ici, ou épingle finie : l'autre n'épingle plus l'ancien pour autant.
        let fin = heure.min(cx.maintenant).saturating_add(JOUR);
        let la = pose && self.ligne(&cible).is_ok_and(Ligne::ecrit) && fin > cx.maintenant;
        if la {
            self.fil.epingle_de = de;
        } else if self.fil.epingle_de != de
            || !pose && self.fil.epingle_autre.is_none_or(|(i, _)| i != cible)
        {
            return;
        }
        self.fil.epingler(false, la.then_some((cible, fin)));
    }

    fn recevoir_conv(&mut self, cx: &Cx, e: EnveloppeConv, donnees: Secret, minuteur: u8) {
        match e.message {
            MessageConv::Protege {
                genre,
                duree_ms,
                coffre,
                ..
            } => {
                let corps = Corps::Protege {
                    genre,
                    duree_ms,
                    code: matches!(coffre, Coffre::Code { .. }),
                    lecture: Lecture::NEUF,
                    enveloppe: Some(donnees),
                };
                self.arrivee(cx, e.id, e.heure_ms, corps, minuteur)
            }
            MessageConv::Groupe { s_conv, acces, nom } => {
                let nom = Zeroizing::new(nom);
                let groupe = id_groupe(s_conv.as_bytes());
                let attendue = self.fil.lignes.values().find(|l| {
                    let acceptee = true;
                    let quoi = Invite::Proposee { groupe, acceptee };
                    matches!(&l.corps, Corps::Invitation { quoi: q, .. } if *q == quoi)
                });
                if let Some(id) = attendue.map(|l| l.id) {
                    self.retirer(&id);
                    self.apres
                        .push(Apres::Entrer(s_conv.clone(), acces.clone()));
                }
                let quoi = Invite::Recue { s_conv, acces };
                let corps = Corps::Invitation { nom, quoi };
                self.arrivee(cx, e.id, e.heure_ms, corps, minuteur)
            }
            MessageConv::GroupeProposition { groupe, nom } => {
                let nom = Zeroizing::new(nom);
                let acceptee = false;
                let quoi = Invite::Proposee { groupe, acceptee };
                let corps = Corps::Invitation { nom, quoi };
                self.arrivee(cx, e.id, e.heure_ms, corps, minuteur)
            }
            // L'accord est pour les conversations, un candidat ne se présente que dans un groupe.
            MessageConv::GroupeAccord { .. } | MessageConv::GroupeCandidat { .. } => {}
            MessageConv::Sondage(_) | MessageConv::Vote { .. } => {}
            MessageConv::Question { x } => {
                let corps = Corps::QuestionRecue {
                    x: Zeroizing::new(x),
                    etat: QuestionRecue::Attente,
                };
                self.arrivee(cx, e.id, e.heure_ms, corps, minuteur)
            }
            MessageConv::QuestionReponse { cible, x } => {
                let x = Zeroizing::new(x);
                let attend = |l: &Ligne| {
                    let etat = QuestionPosee::Attente;
                    matches!(&l.corps, Corps::QuestionPosee { etat: e, .. } if *e == etat)
                };
                if self.fil.ligne(&cible).is_some_and(attend)
                    && let Some(l) = self.fil.changer(&cible)
                    && let Corps::QuestionPosee { etat, reponse, .. } = &mut l.corps
                {
                    (*etat, *reponse) = (etat.reponse(), Some(x));
                    l.non_lu = true;
                    self.fil.activite = cx.maintenant;
                    self.fil.tete_touchee = true;
                }
            }
            MessageConv::QuestionVerdict { cible, accepte } => {
                if let Some(l) = self.fil.changer(&cible)
                    && let Corps::QuestionRecue { x, etat } = &mut l.corps
                {
                    *etat = etat.verdict(accepte);
                    if *etat == QuestionRecue::Refusee {
                        *x = Texte::default();
                    }
                }
            }
            // Même si le message n'est plus là : l'autre ne fait tomber que sa propre coche.
            MessageConv::ProtegeEchec { cible } => {
                self.fil.suspect = true;
                self.fil.tete_touchee = true;
                let protege = |l: &Ligne| l.moi && matches!(l.corps, Corps::Protege { .. });
                if self.fil.ligne(&cible).is_some_and(protege) {
                    self.retirer(&cible);
                }
            }
            MessageConv::Epingle { cible, pose } => {
                self.epingle_recue(cx, None, e.heure_ms, cible, pose)
            }
            MessageConv::Nettoyage => self.nettoyer_pour_lui(cx),
            MessageConv::Adieu => self.adieu(),
            MessageConv::VuDiscret { ids } => self.lus(cx, ids, e.heure_ms, true),
            MessageConv::Vignette { image } => {
                self.fil.vignette = image;
                self.fil.tete_touchee = true;
            }
            // Traités par les conversations et par `recevoir`.
            MessageConv::Fin
            | MessageConv::Telephone { .. }
            | MessageConv::Entree { .. }
            | MessageConv::Parle(..) => {}
            MessageConv::PreuveDemande { nonce } => {
                let connue = self.fil.par_id.contains_key(&e.id) || self.fil.passes.contains(&e.id);
                if connue {
                    return;
                }
                // Une seule demande à la fois : la nouvelle remplace celle qui attend, que l'autre
                // a retirée de son côté.
                let l = self.fil.lignes.values();
                let l = l.filter(|l| preuve_ouverte(l, cx.maintenant));
                for id in l.map(|l| l.id).collect::<Vec<_>>() {
                    self.fil.retirer(&id);
                }
                let corps = Corps::PreuveRecue {
                    nonce,
                    repondue: false,
                };
                self.arrivee(cx, e.id, e.heure_ms, corps, UN_JOUR);
            }
            MessageConv::PreuveReponse {
                cible,
                telephone,
                par_telephone,
                par_visage,
            } => {
                if self.fil.ligne(&cible).is_some_and(preuve_reste)
                    && let Some(l) = self.fil.changer(&cible)
                    && let Corps::PreuvePosee { defi, verdict, .. } = &mut l.corps
                {
                    let v = defi.juger(&Reponse {
                        telephone,
                        par_telephone,
                        par_visage,
                    });
                    *verdict = Some(v);
                    l.non_lu = true;
                    if !v.garde_la_coche() {
                        self.fil.suspect = true;
                        self.fil.tete_touchee = true;
                    }
                }
            }
            MessageConv::Capture(quoi) => {
                // Plusieurs de suite, pareilles : une seule ligne, qui compte. Une même capture remise
                // deux fois ne compte qu'une.
                let vue = self.fil.par_id.contains_key(&e.id) || self.fil.passes.contains(&e.id);
                let derniere = self.fil.lignes.last_key_value();
                let suite = derniere.filter(
                    |(_, l)| matches!(l.corps, Corps::Capture { quoi: q, .. } if q == quoi),
                );
                match suite.map(|(_, l)| l.id) {
                    _ if vue => {}
                    Some(id) => {
                        if let Some(Corps::Capture { fois, .. }) =
                            self.fil.changer(&id).map(|l| &mut l.corps)
                        {
                            *fois = fois.saturating_add(1);
                        }
                        self.fil.passe(e.id);
                    }
                    None => {
                        let corps = Corps::Capture { quoi, fois: 1 };
                        self.arrivee(cx, e.id, e.heure_ms, corps, SEPT_JOURS);
                    }
                }
            }
        }
    }

    fn prouvee(&mut self) {
        self.prouve = true;
        self.vite = false;
        self.signature = Signature::Rien;
    }

    /// Mon téléphone est de nouveau à prouver ; une signature jamais venue est redemandée.
    fn reprouver(&mut self) {
        if std::mem::take(&mut self.prouve) {
            self.signature = Signature::Rien;
        }
    }

    fn suspect_note(&mut self) {
        self.fil.suspect = false;
        self.fil.du = None;
        self.suspect_dit = false;
        self.fil.tete_touchee = true;
    }

    fn demander_preuve(&mut self, cx: &Cx, moi: Ik, r: Reconnue) -> Result<Id, Refus> {
        let mut attendues = self.fil.lignes.values().filter(|l| preuve_attendue(l));
        let ancienne = attendues.next().map(|l| (l.id, l.vu.is_some(), l.depuis));
        if ancienne.is_some_and(|(_, vue, depuis)| {
            vue || cx.maintenant < depuis.saturating_add(REDEMANDER_MS)
        }) {
            return Err(Refus::Interdit);
        }
        if self.fil.sortie.len() >= SORTIE_MAX {
            return Err(Refus::Pleine);
        }
        let id = neuf()?;
        let defi = Defi::neuf(moi, r).ok_or(Refus::Moteur(Error::MlsInterne))?;
        let nonce = *defi.nonce();
        let donnees = enveloppe_conv(cx, id, MessageConv::PreuveDemande { nonce })?;
        let corps = Corps::PreuvePosee {
            defi: Box::new(defi),
            limite: None,
            verdict: None,
        };
        if let Some((ancienne, ..)) = ancienne {
            self.retirer(&ancienne);
        }
        self.envoyer(cx, id, corps, Some(donnees), UN_JOUR);
        Ok(id)
    }

    fn prouver(&mut self, cx: &Cx, id: Id, r: Reponse) -> Result<(), Refus> {
        if !preuve_ouverte(self.ligne(&id)?, cx.maintenant) {
            return Err(Refus::Interdit);
        }
        let Reponse {
            telephone,
            par_telephone,
            par_visage,
        } = r;
        let m = MessageConv::PreuveReponse {
            cible: id,
            telephone,
            par_telephone,
            par_visage,
        };
        self.fil.sortir(None, geste(cx, m)?);
        if let Some(l) = self.fil.changer(&id)
            && let Corps::PreuveRecue { repondue, .. } = &mut l.corps
        {
            *repondue = true;
        }
        Ok(())
    }

    /// Mes demandes vues : le délai part.
    fn minuter_preuves(&mut self, cx: &Cx) {
        let vue = |l: &&Ligne| {
            preuve_attendue(l)
                && l.vu.is_some()
                && matches!(l.corps, Corps::PreuvePosee { limite: None, .. })
        };
        let l = self.fil.lignes.values().filter(vue);
        for id in l.map(|l| l.id).collect::<Vec<_>>() {
            if let Some(l) = self.fil.changer(&id)
                && let Corps::PreuvePosee { limite, .. } = &mut l.corps
            {
                *limite = delai_preuve(cx);
            }
        }
    }

    /// Demandes vues restées sans réponse ; la deuxième de suite fait tomber la coche.
    fn preuves_manquees(&mut self, t: u64) {
        if !self.fil.bilan().preuves {
            return;
        }
        let (mut manquees, mut avant) = (Vec::new(), None);
        for l in self.fil.lignes.values() {
            if let Corps::PreuvePosee {
                limite, verdict, ..
            } = &l.corps
            {
                if verdict.is_none() && limite.is_some_and(|f| f <= t) {
                    let v = if avant == Some(Verdict::SansReponse) {
                        Verdict::EncoreSansReponse
                    } else {
                        Verdict::SansReponse
                    };
                    manquees.push((l.id, v));
                    avant = Some(v);
                } else {
                    avant = *verdict;
                }
            }
        }
        for (id, v) in manquees {
            if let Some(l) = self.fil.changer(&id)
                && let Corps::PreuvePosee { verdict, .. } = &mut l.corps
            {
                *verdict = Some(v);
            }
            if !v.garde_la_coche() {
                self.fil.suspect = true;
                self.fil.tete_touchee = true;
            }
        }
    }

    // ------------------------------------------------------------ temps

    /// Heures jusqu'auxquelles l'autre peut se prouver.
    fn delais(&self) -> impl Iterator<Item = u64> {
        let l = self.fil.bilan().preuves.then(|| self.fil.lignes.values());
        let l = l.into_iter().flatten().filter_map(delai);
        l.chain(self.fil.du.and_then(|d| d.limite))
    }

    /// Sa preuve a pu nous manquer (app fermée ou figée, pas de réseau) : ses délais repartent.
    fn relancer_delais(&mut self, cx: &Cx) {
        let fin = delai_preuve(cx);
        let l = self.fil.lignes.values().filter(|l| delai(l).is_some());
        for id in l.map(|l| l.id).collect::<Vec<_>>() {
            if let Some(l) = self.fil.changer(&id)
                && let Corps::PreuvePosee { limite, .. } = &mut l.corps
            {
                *limite = fin;
            }
        }
        if let Some(d) = self.fil.du.as_mut().filter(|d| d.limite.is_some()) {
            d.limite = fin;
            self.fil.tete_touchee = true;
        }
    }

    /// Délais finis ; très en retard : l'app était figée, sa preuve attend peut-être au serveur.
    fn preuves_echues(&mut self, cx: &Cx) {
        let t = cx.maintenant;
        if self.delais().any(|f| f.saturating_add(FIGEE_MS) < t) {
            self.relancer_delais(cx);
        }
        self.preuves_manquees(t);
        if self.fil.du.and_then(|d| d.limite).is_some_and(|f| f <= t) {
            self.fil.du = None;
            self.fil.suspect = true;
            self.fil.tete_touchee = true;
        }
    }

    /// Ce qui est échu s'en va.
    fn echoir(&mut self, cx: &Cx) {
        let t = cx.maintenant;
        if self.a_jour {
            self.preuves_echues(cx);
        }
        if self.signature_attendue().is_some_and(|a| a <= cx.t) {
            (self.prouve, self.vite) = (true, false);
        }
        self.echus(cx);
        let ecrit = |f: &Fil, i: &Id| f.ligne(i).is_some_and(Ligne::ecrit);
        if let Some((id, fin)) = self.fil.epingle {
            if !ecrit(&self.fil, &id) {
                self.fil.epingler(true, None);
            } else if t >= fin && self.a_jour {
                self.finir_epingle(&id);
            }
        }
        if let Some((id, fin)) = self.fil.epingle_autre
            && (t >= fin || !ecrit(&self.fil, &id))
        {
            self.fil.epingler(false, None);
        }
    }

    /// Fin de mon épingle, les boîtes relues : son auteur ne l'a pas effacé avant. Le message entre dans
    /// mes notes et quitte la discussion si l'épingle l'emporte. Le mien, que
    /// personne n'a vu, attend encore.
    fn finir_epingle(&mut self, id: &Id) {
        let Some(l) = self.fil.ligne(id) else {
            return;
        };
        let (moi, geste) = (l.moi, l.geste);
        let reste = l.moi && l.vu.is_none() || l.epingle.is_some_and(|e| !e.emporte);
        if let (Corps::Texte { x, .. }, Some(note)) = (&l.corps, self.fil.epingle_note) {
            self.a_noter.push((note, x.clone()));
        }
        self.fil.epingler(true, None);
        if reste {
            return;
        }
        let a_finir = self.fil.a_finir.len();
        self.fil.retirer(id);
        if !moi {
            self.fil.a_finir.truncate(a_finir);
        }
        if geste {
            let (ids, par) = (vec![*id], None);
            self.fil.sortir(None, Quoi::Oublier { ids, par });
        }
    }

    /// Ce que j'écris ou dis pour moi ; rien ne part.
    fn noter(&mut self, cx: &Cx, quoi: Neuf) -> Result<Option<Id>, Refus> {
        let mut note = Note::default();
        let corps = match quoi {
            Neuf::Texte { x, cite } => Corps::Texte {
                x: preparer(&x)?,
                cite,
            },
            Neuf::Liste { texte, coches } => {
                let x = preparer_liste(&texte, &coches)?;
                note.coches = Some(coches);
                Corps::Texte { x, cite: None }
            }
            Neuf::Fichier {
                piece,
                nom,
                mime,
                taille,
                sorte,
                duree_ms,
            } if sorte == SortePiece::Vocal && taille <= PETIT_MAX && !self.fil.nomme(&piece) => {
                let p = Piece::neuve(piece, &nom, mime, taille, sorte, None)?;
                Corps::Piece(Box::new(Piece {
                    duree_ms,
                    transfert: Transfert::Recue,
                    ..p
                }))
            }
            _ => return Err(Refus::Interdit),
        };
        let id = neuf()?;
        self.envoyer(cx, id, corps, None, SEPT_JOURS);
        if let Some(l) = self.fil.changer(&id) {
            l.etat = Etat::Recu;
            l.note = Some(note);
        }
        Ok(Some(id))
    }

    fn agir_note(&mut self, id: &Id, acte: Acte) -> Result<(), Refus> {
        let l = self.ligne(id)?;
        match acte {
            Acte::Supprimer { .. } => {
                self.fil.retirer(id);
                return Ok(());
            }
            Acte::Haut(oui) => {
                let hautes = self.fil.lignes.values();
                let hautes = hautes.filter(|l| l.note.as_ref().is_some_and(|n| n.haut));
                for i in hautes.map(|l| l.id).collect::<Vec<_>>() {
                    self.noter_en(&i, |n| n.haut = false);
                }
                self.noter_en(id, |n| n.haut = oui);
            }
            Acte::Lister { texte, coches } if matches!(l.corps, Corps::Texte { .. }) => {
                let x = preparer_liste(&texte, &coches)?;
                if let Some(l) = self.fil.changer(id) {
                    l.corps = Corps::Texte { x, cite: None };
                }
                self.noter_en(id, |n| n.coches = Some(coches));
            }
            Acte::Cocher { rang, oui } => {
                let coches = l.note.as_ref().and_then(|n| n.coches.as_ref());
                if coches.is_none_or(|c| rang >= c.len()) {
                    return Err(Refus::Interdit);
                }
                self.noter_en(id, |n| {
                    if let Some(c) = n.coches.as_mut().and_then(|c| c.get_mut(rang)) {
                        *c = oui;
                    }
                });
            }
            _ => return Err(Refus::Interdit),
        }
        Ok(())
    }

    fn noter_en(&mut self, id: &Id, f: impl FnOnce(&mut Note)) {
        if let Some(n) = self.fil.changer(id).and_then(|l| l.note.as_mut()) {
            f(n);
        }
    }

    /// Gros fichiers que personne n'a téléchargés à temps.
    fn perimes(&mut self, t: u64) {
        let l = self.fil.lignes.values();
        let l = l.filter(|l| l.perime().is_some_and(|fin| fin <= t));
        for id in l.map(|l| l.id).collect::<Vec<_>>() {
            if let Some(l) = self.fil.changer(&id)
                && let Corps::Piece(p) = &mut l.corps
            {
                p.transfert = match &mut p.transfert {
                    Transfert::Envoi { original, .. } => match original.take() {
                        Some(o) => Transfert::Perimee(o),
                        None => continue,
                    },
                    _ => Transfert::Disparue,
                };
            }
        }
    }

    /// Messages échus.
    fn echus(&mut self, cx: &Cx) {
        let (t, maintenant_ms) = (cx.maintenant, cx.t);
        let b = self.fil.bilan();
        if t >= b.perime {
            self.perimes(t);
        }
        if t < b.fin && maintenant_ms < b.lecture {
            return;
        }
        let lu = |l: &Ligne| {
            matches!(&l.corps, Corps::Protege { lecture, .. }
                if lecture.reste_ms(maintenant_ms) == Some(0))
        };
        let echus = self.fil.lignes.values().filter(|l| lu(l) || l.echue(t));
        let (mut non_vus, mut gestes) = (Vec::new(), Vec::new());
        for id in echus.map(|l| l.id).collect::<Vec<_>>() {
            let Some(l) = self.fil.ligne(&id) else {
                continue;
            };
            if lu(l) {
                let _ = self.lire(&id, Geste::Horloge { maintenant_ms });
            } else {
                let vu = l.vu.is_some() || self.vu_par_un(&id);
                let non_vu = l.moi && !vu && l.etat != Etat::NonVu;
                if !non_vu {
                    let (moi, a_finir) = (l.moi, self.fil.a_finir.len());
                    gestes.extend(l.geste.then_some(id));
                    self.fil.retirer(&id);
                    // Jamais prise en 7 jours, le serveur ne l'a plus, sauf si l'autre l'a renvoyée.
                    if !moi {
                        self.fil.a_finir.truncate(a_finir);
                    }
                    continue;
                }
                non_vus.push(id);
            }
        }
        if !gestes.is_empty() {
            let (ids, par) = (gestes, None);
            self.fil.sortir(None, Quoi::Oublier { ids, par });
        }
        self.jamais_vus(non_vus.clone());
        // Leur jour d'affichage est déjà passé aussi.
        for id in non_vus {
            if self.fil.ligne(&id).is_some_and(|l| l.echue(t)) {
                self.fil.retirer(&id);
            }
        }
    }

    /// Les messages attendent la signature de la puce, jusqu'à cette heure.
    fn signature_attendue(&self) -> Option<u64> {
        match self.signature {
            Signature::Demandee(.., limite) if !self.prouve => Some(limite),
            _ => None,
        }
    }

    /// Prochaine heure (horloge monotone) où quelque chose est à faire.
    fn reveil(&self, cx: &Cx) -> Option<u64> {
        let monotone = |fin: u64| cx.t.saturating_add(fin.saturating_sub(cx.maintenant));
        let b = self.fil.bilan();
        // La mienne finit quand les boîtes sont relues ([`Evenement::Boite`]).
        let epingles = [
            self.fil.epingle.filter(|_| self.a_jour),
            self.fil.epingle_autre,
        ];
        let a_dire = self.vite || !self.fil.sortie.is_empty();
        let attente = a_dire && self.en_cours.is_none();
        let preuves = self.a_jour.then(|| self.delais()).into_iter().flatten();
        let lignes =
            (!self.fil.lignes.is_empty()).then(|| b.lecture.min(monotone(b.fin.min(b.perime))));
        lignes
            .into_iter()
            .chain(epingles.into_iter().flatten().map(|(_, fin)| monotone(fin)))
            .chain(preuves.map(monotone))
            .chain(self.signature_attendue())
            .chain(self.refaire.filter(|a| *a > cx.t))
            .chain((attente && self.attente > cx.t).then_some(self.attente))
            .chain(
                (!self.fil.a_finir.is_empty() && self.fin.is_none() && self.attente_fin > cx.t)
                    .then_some(self.attente_fin),
            )
            .min()
    }
}

impl Discussions {
    /// `compte` : empreinte du compte, écrite dans chaque enregistrement. Un enregistrement
    /// illisible ou d'un autre compte est effacé. Ce qui est échu part avant tout affichage. Sans
    /// `moi` : lisibles sans réseau, jusqu'à [`Discussions::reprendre`].
    pub fn ouvrir(
        cx: &Cx,
        moi: Option<Ik>,
        compte: String,
        l: Vec<Enregistrement>,
    ) -> (Self, Vec<Action>) {
        let mut m = Self {
            moi,
            compte,
            discussions: BTreeMap::new(),
            ecritures: BTreeMap::new(),
            effacements: BTreeMap::new(),
            transits: BTreeMap::new(),
            numero: 0,
            reveil: None,
            vu_masque: false,
        };
        let mut out = Vec::new();
        for e in l {
            let f = &mut m.discussions.entry(e.ik).or_default().fil;
            match e.cle {
                Some(n) if f.lire_ligne(n, &e.octets, &m.compte).is_none() => {
                    f.touchees.insert(n);
                }
                None if f.lire_tete(&e.octets, &m.compte).is_none() => f.tete_touchee = true,
                _ => {}
            }
        }
        for d in m.discussions.values_mut() {
            d.fil.perdus();
        }
        // Les identifiants d'une ancienne version mènent à la discussion d'origine : ils s'effacent.
        if let Some(d) = m.discussions.get_mut(&NOTES)
            && !d.fil.passes.is_empty()
        {
            d.fil.passes.clear();
            d.fil.tete_touchee = true;
        }
        m.suivre(cx, &mut out);
        (m, out)
    }

    /// Les conversations viennent de s'ouvrir, pour l'identité `moi`.
    pub fn reprendre(&mut self, cx: &Cx, moi: Ik) -> Vec<Action> {
        let mut out = Vec::new();
        self.moi = Some(moi);
        self.suivre(cx, &mut out);
        out
    }

    pub fn traiter(&mut self, cx: &Cx, e: Evenement) -> Vec<Action> {
        let mut out = Vec::new();
        match e {
            Evenement::Recu {
                remise,
                ik,
                auteur: Some(auteur),
                donnees,
                minuteur,
                preuve,
                ..
            } => {
                let d = self.discussions.entry(ik).or_default();
                d.echoir(cx);
                d.recevoir_groupe(cx, auteur, &donnees, minuteur, preuve);
                d.apres.push(Apres::Remis(remise));
            }
            Evenement::Canal { ik } => {
                if let Some(moi) = self.moi {
                    self.discussions.entry(ik).or_default().en_canal(moi);
                }
            }
            Evenement::Membres { ik, membres } => {
                let d = self.discussions.entry(ik).or_default();
                if let Some(moi) = self.moi {
                    d.membres(cx, moi, &membres);
                }
            }
            Evenement::Recu {
                remise,
                ik,
                auteur: None,
                donnees,
                minuteur,
                telephone,
                ..
            } => {
                let d = self.discussions.entry(ik).or_default();
                d.echoir(cx);
                let entre = self.moi.map(|moi| (ik, moi));
                d.recevoir(cx, donnees, minuteur, telephone, entre);
                d.minuter_preuves(cx);
                d.apres.push(Apres::Remis(remise));
            }
            Evenement::Revenu {
                remise,
                ik,
                reconnu,
            } => {
                let d = self.discussions.entry(ik).or_default();
                d.echoir(cx);
                d.a_prouver(reconnu, true);
                d.dire(cx, Corps::Retour);
                d.apres.extend(remise.map(Apres::Remis));
            }
            Evenement::Manque { ik } => {
                let d = self.discussions.entry(ik).or_default();
                d.echoir(cx);
                d.dire(cx, Corps::Manque);
            }
            Evenement::Rentre { ik, reconnu } => {
                let d = self.discussions.entry(ik).or_default();
                if d.fil.groupe.is_none() {
                    d.a_prouver(reconnu, false);
                }
                d.attente = 0;
            }
            Evenement::Vignette { ik, vignette } => {
                let f = &mut self.discussions.entry(ik).or_default().fil;
                f.vignette = Some(vignette);
                f.tete_touchee = true;
            }
            Evenement::Boite { ik, a_jour } => {
                if let Some(d) = self.discussions.get_mut(&ik) {
                    d.a_jour = a_jour;
                    if a_jour {
                        d.relancer_delais(cx);
                    }
                }
            }
            Evenement::Deverrouillee => {
                for d in self.discussions.values_mut() {
                    d.reprouver();
                }
            }
            Evenement::Signe { demande, preuve } => self.signe(demande, preuve),
            Evenement::Donne { demande, resultat } => self.donne(cx, demande, resultat),
            Evenement::Serveur { demande, resultat } => self.servi(cx, demande, resultat, &mut out),
            Evenement::Fichier { demande, reponse } => {
                if let Some(cle) = self.transit(demande) {
                    self.pas(cx, cle, &mut out, |t, p| t.reponse(cx.t, p, reponse));
                }
            }
            Evenement::Reseau => {
                self.reveil = None;
                self.transits.values_mut().for_each(Transit::reprendre);
                self.discussions
                    .values_mut()
                    .for_each(|d| d.attente_fin = 0);
            }
            Evenement::GesteFini { ik, envoi, perdu } => {
                if let Some(d) = self.discussions.get_mut(&ik)
                    && let Some(i) = d.fil.gestes.iter().position(|g| g.envoi == envoi)
                {
                    let g = d.fil.gestes.remove(i);
                    d.fil.tete_touchee = true;
                    if perdu {
                        d.defaire(g.cible, g.avant, i);
                    }
                }
            }
            Evenement::Refuse { ik, id } => {
                let d = self.discussions.get_mut(&ik);
                if let Some(l) = d.and_then(|d| d.fil.changer(&id)) {
                    l.etat = Etat::Echec;
                }
            }
            Evenement::Range { ecriture, ok } => self.range(cx, ecriture, ok, &mut out),
            Evenement::Heure => self.reveil = None,
            Evenement::Envoyer {
                demande,
                ik: NOTES,
                quoi,
                ..
            } => {
                let d = self.discussions.entry(NOTES).or_default();
                let r = d.noter(cx, quoi);
                d.apres.push(Apres::Reponse(demande, r));
            }
            Evenement::Agir {
                demande,
                ik: NOTES,
                id,
                acte,
            } => {
                let d = self.discussions.entry(NOTES).or_default();
                let r = d.agir_note(&id, acte).map(|()| None);
                d.apres.push(Apres::Reponse(demande, r));
            }
            Evenement::Nettoyer {
                demande, ik: NOTES, ..
            } => {
                let d = self.discussions.entry(NOTES).or_default();
                let l = d.fil.lignes.values().map(|l| l.id);
                for id in l.collect::<Vec<_>>() {
                    d.fil.retirer(&id);
                }
                d.apres.push(Apres::Reponse(demande, Ok(None)));
            }
            Evenement::Vus { ik: NOTES, ids } => {
                if let Some(d) = self.discussions.get_mut(&NOTES) {
                    for id in ids {
                        if let Some(l) = d.fil.changer(&id) {
                            l.non_lu = false;
                        }
                    }
                }
            }
            Evenement::Envoyer {
                demande,
                ik,
                quoi,
                minuteur,
            } => {
                let d = self.discussions.entry(ik).or_default();
                let r = match self.moi.filter(|_| d.fil.groupe.is_some()) {
                    Some(_) => d.neuf_groupe(cx, quoi, minuteur),
                    None => d.neuf(cx, quoi, minuteur),
                };
                d.apres.push(Apres::Reponse(demande, r));
            }
            Evenement::Agir {
                demande,
                ik,
                id,
                acte,
            } => {
                let d = self.discussions.entry(ik).or_default();
                // Un message échu que l'horloge n'a pas encore retiré n'existe plus.
                d.echoir(cx);
                if let (Acte::Telecharger, Some(t)) = (&acte, self.transits.get_mut(&(ik, id))) {
                    t.reprendre();
                }
                let r = match self.moi.filter(|_| d.fil.groupe.is_some()) {
                    Some(moi) => d.agir_groupe(cx, moi, id, acte),
                    None => d.agir(cx, id, acte),
                };
                let r = r.map(|()| None);
                d.apres.push(Apres::Reponse(demande, r));
            }
            Evenement::Ouvrir {
                demande,
                ik,
                id,
                code,
            } => {
                let d = self.discussions.entry(ik).or_default();
                d.echoir(cx);
                let a = match d.ouvrir(cx, id, code, self.vu_masque) {
                    Ok(contenu) => Apres::Contenu(demande, id, contenu),
                    Err(e) => Apres::Reponse(demande, Err(e)),
                };
                d.apres.push(a);
            }
            Evenement::Vus { ik, ids } => {
                if let Some(d) = self.discussions.get_mut(&ik) {
                    d.echoir(cx);
                    match self.moi.filter(|_| d.fil.groupe.is_some()) {
                        Some(moi) => d.vus_groupe(cx, moi, ids, self.vu_masque),
                        None => d.vus(cx, ids, self.vu_masque),
                    }
                }
            }
            Evenement::Quitter { ik } => {
                if let Some(d) = self.discussions.get_mut(&ik) {
                    d.quitter();
                }
            }
            Evenement::Capture { demande, ik, quoi } => {
                let d = self.discussions.entry(ik).or_default();
                let r = geste(cx, MessageConv::Capture(quoi)).map(|g| {
                    d.fil.sortir(None, g);
                    None
                });
                d.apres.push(Apres::Reponse(demande, r));
            }
            Evenement::ArrierePlan => {
                self.discussions.values_mut().for_each(Discussion::quitter);
            }
            Evenement::Nettoyer {
                demande,
                ik,
                pour_deux,
            } => {
                let d = self.discussions.entry(ik).or_default();
                let ordre = geste(cx, MessageConv::Nettoyage);
                let r = ordre.map(|ordre| {
                    d.nettoyer(false, pour_deux);
                    if pour_deux {
                        d.fil.sortir(None, ordre);
                    }
                    None
                });
                d.apres.push(Apres::Reponse(demande, r));
            }
            Evenement::Renvoyer { demande, ik, id } => {
                let d = self.discussions.entry(ik).or_default();
                d.echoir(cx);
                let r = d.renvoyer(cx, id).map(|()| None);
                d.apres.push(Apres::Reponse(demande, r));
            }
            Evenement::EpinglerDiscussion { demande, ik, pose } => {
                let d = self.discussions.entry(ik).or_default();
                d.fil.epinglee = pose;
                d.fil.tete_touchee = true;
                d.apres.push(Apres::Reponse(demande, Ok(None)));
            }
            Evenement::SuspectNote { ik } => {
                if let Some(d) = self.discussions.get_mut(&ik) {
                    d.suspect_note();
                }
            }
            Evenement::Reconfirmee { ik } => {
                if let Some(d) = self.discussions.get_mut(&ik) {
                    d.suspect_note();
                    let l = d.fil.lignes.values().filter(|l| preuve_reste(l));
                    for id in l.map(|l| l.id).collect::<Vec<_>>() {
                        d.retirer(&id);
                    }
                }
            }
            Evenement::DemanderPreuve {
                demande,
                ik,
                moi,
                reconnue,
            } => {
                let d = self.discussions.entry(ik).or_default();
                d.echoir(cx);
                let r = if reconnue.ik == ik {
                    d.demander_preuve(cx, moi, reconnue).map(Some)
                } else {
                    Err(Refus::Interdit)
                };
                d.apres.push(Apres::Reponse(demande, r));
            }
            Evenement::Prouver {
                demande,
                ik,
                id,
                reponse,
            } => {
                let d = self.discussions.entry(ik).or_default();
                d.echoir(cx);
                let r = d.prouver(cx, id, reponse).map(|()| None);
                d.apres.push(Apres::Reponse(demande, r));
            }
            Evenement::Oublier { ik } => {
                let d = self.discussions.remove(&ik);
                self.effacements.insert(ik, Err(cx.t));
                let mut apres: Vec<Apres> = d.into_iter().flat_map(|d| d.apres).collect();
                self.ecritures.retain(|_, e| {
                    let garde = e.ik != ik;
                    if !garde {
                        apres.append(&mut e.apres);
                    }
                    garde
                });
                for a in apres {
                    Self::finir(None, ik, a, &mut out);
                }
            }
        }
        self.suivre(cx, &mut out);
        out
    }

    fn donne(
        &mut self,
        cx: &Cx,
        demande: u64,
        resultat: Result<Option<Id>, conversations::Erreur>,
    ) {
        use conversations::Erreur as E;
        let attend = |d: &&mut Discussion| d.en_cours.is_some_and(|(n, _)| n == demande);
        let Some(d) = self.discussions.values_mut().find(attend) else {
            return;
        };
        let Some((_, n)) = d.en_cours.take() else {
            return;
        };
        if let Err(E::RetourEnCours | E::Rangement | E::Reseau | E::PasMaintenant | E::Arretee(_)) =
            resultat
        {
            d.attente = cx.t + ATTENTE_ENVOI;
            return;
        }
        if n == PREUVE {
            return d.prouvee();
        }
        // Retiré entre-temps : plus rien à noter.
        let Some(i) = d.fil.sortie.iter().position(|s| s.n == n) else {
            return;
        };
        d.fil.tete_touchee = true;
        let Some(s) = d.fil.sortie.remove(i) else {
            return;
        };
        if resultat.is_err() && s.avant.is_none() && geste_voulu(&s.quoi) {
            d.apres.push(Apres::GestePerdu(s.cible, GestePerdu::Autre));
        }
        let Some(cible) = s.cible else {
            return;
        };
        if matches!(s.quoi, Quoi::Ecrire { message: true, .. })
            && let Some(l) = d.fil.changer(&cible)
        {
            l.etat = match resultat {
                Ok(Some(envoi)) => Etat::Confie(envoi),
                _ => Etat::Echec,
            };
        }
        match (s.avant, resultat) {
            (Some(avant), Ok(Some(envoi))) => d.fil.gestes.push(Confie {
                envoi,
                cible,
                avant,
            }),
            (Some(avant), _) => d.defaire(cible, avant, d.fil.gestes.len()),
            (None, _) => {}
        }
    }

    fn signe(&mut self, demande: u64, preuve: Option<(ClePub, Vec<u8>)>) {
        let attendue =
            |d: &&mut Discussion| matches!(d.signature, Signature::Demandee(n, ..) if n == demande);
        let Some(d) = self.discussions.values_mut().find(attendue) else {
            return;
        };
        let Signature::Demandee(_, id, heure_ms, _) = d.signature else {
            return;
        };
        let donnees = preuve.and_then(|(cle, signature)| {
            let message = MessageConv::Telephone { cle, signature };
            let regle = Regle::Desactive;
            encoder_conv(&EnveloppeConv {
                id,
                heure_ms,
                regle,
                message,
            })
            .ok()
        });
        match donnees {
            Some(donnees) => {
                d.signature = Signature::Prete(donnees);
                // Trop tard pour le message : elle part tout de suite, l'autre l'attend encore.
                d.vite |= std::mem::take(&mut d.prouve);
            }
            None => d.prouvee(),
        }
    }

    // ------------------------------------------------------------ fichiers

    /// Message dont le fichier attend la réponse à `demande`.
    fn transit(&mut self, demande: u64) -> Option<(Ik, Id)> {
        let mut l = self.transits.iter_mut();
        let (cle, t) = l.find(|(_, t)| t.en_cours == Some(demande))?;
        t.en_cours = None;
        Some(*cle)
    }

    fn servi(
        &mut self,
        cx: &Cx,
        demande: u64,
        resultat: Result<Option<Place>, conversations::Erreur>,
        out: &mut Vec<Action>,
    ) {
        use conversations::Erreur as E;
        if let Some(cle) = self.transit(demande) {
            return self.pas(cx, cle, out, |t, p| t.place(cx.t, p, resultat));
        }
        let finit = |d: &&mut Discussion| d.fin.is_some_and(|f| f.0 == demande);
        let Some(d) = self.discussions.values_mut().find(finit) else {
            return;
        };
        let Some((_, piece)) = d.fin.take() else {
            return;
        };
        match resultat {
            Err(E::Reseau | E::PasMaintenant | E::RetourEnCours | E::Arretee(_) | E::Moteur(_)) => {
                d.attente_fin = cx.t + ATTENTE_ENVOI;
            }
            _ => {
                d.fil.a_finir.retain(|x| *x != piece);
                d.fil.tete_touchee = true;
            }
        }
    }

    /// Fait faire un pas au fichier du message `cle`, et ce que ce pas demande.
    fn pas(
        &mut self,
        cx: &Cx,
        cle: (Ik, Id),
        out: &mut Vec<Action>,
        f: impl FnOnce(&mut Transit, &mut Piece) -> Pas,
    ) {
        let (ik, id) = cle;
        let Some(t) = self.transits.get_mut(&cle) else {
            return;
        };
        let Some(d) = self.discussions.get_mut(&ik) else {
            return;
        };
        let Some(&n) = d.fil.par_id.get(&id) else {
            return;
        };
        let Some(l) = d.fil.ligne_mut(n) else {
            return;
        };
        let Corps::Piece(p) = &mut l.corps else {
            return;
        };
        let (pas, piece) = (f(t, p), p.piece);
        let recu = p.gros() && p.transfert == Transfert::Recue;
        match pas {
            Pas::Rien => return,
            Pas::Serveur(quoi) => {
                self.numero += 1;
                let demande = self.numero;
                t.en_cours = Some(demande);
                return out.push(Action::Serveur {
                    demande,
                    ik,
                    piece,
                    quoi,
                });
            }
            Pas::App(quoi) => {
                self.numero += 1;
                let demande = self.numero;
                t.en_cours = Some(demande);
                return out.push(Action::Fichier {
                    demande,
                    ik,
                    piece,
                    quoi,
                });
            }
            Pas::Change => {
                if matches!(p.transfert, Transfert::Recue | Transfert::Illisible) {
                    d.fil.a_finir.push(piece);
                    d.fil.tete_touchee = true;
                }
                // Il est chez la personne : son auteur n'a plus à l'attendre.
                if recu {
                    let message = Message::PieceTelechargee { ids: vec![id] };
                    let donnees = nouvel_id().and_then(|n| enveloppe(n, cx.maintenant, message));
                    if let Ok(donnees) = donnees {
                        d.fil.sortir(None, ecrire(donnees, SEPT_JOURS));
                    }
                }
            }
            Pas::Refait(avant) => {
                d.fil.a_finir.push(avant);
                d.fil.tete_touchee = true;
            }
            Pas::Echec => l.etat = Etat::Echec,
            Pas::Pret => {
                // Sa durée au serveur part de la fin de l'envoi.
                if p.gros() {
                    l.heure = cx.maintenant;
                }
                let (heure, minuteur) = (l.heure, l.minuteur);
                match enveloppe(id, heure, p.message()) {
                    Ok(donnees) => {
                        if let Transfert::Envoi { pret, .. } = &mut p.transfert {
                            *pret = true;
                        }
                        d.sortir_message(id, donnees, minuteur);
                    }
                    Err(_) => l.etat = Etat::Echec,
                }
            }
        }
        d.fil.touchees.insert(n);
    }

    /// Fichiers : un pas à chacun qui peut en faire un, les plus petits d'abord.
    fn transferer(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let mut l: Vec<(u64, (Ik, Id))> = Vec::new();
        for (ik, d) in self.discussions.iter().filter(|x| x.1.fil.bilan().en_route) {
            let routes = d.fil.lignes.values().filter(|l| l.en_route());
            l.extend(routes.filter_map(|l| Some((l.piece()?.taille, (*ik, l.id)))));
        }
        let gardes: BTreeSet<_> = l.iter().map(|x| x.1).collect();
        self.transits.retain(|cle, t| {
            let garde = gardes.contains(cle);
            if !garde && let Some(piece) = t.ouvert {
                out.push(Action::Jeter { ik: cle.0, piece });
            }
            garde
        });
        if self.moi.is_none() {
            return;
        }
        l.sort_unstable();
        for (_, cle) in l {
            let range = self.range_la(&cle.0);
            let actifs = self.transits.values().filter(|t| t.actif()).count();
            let t = self.transits.entry(cle).or_default();
            if t.en_cours.is_some() || t.attente > cx.t || !t.actif() && actifs >= A_LA_FOIS {
                continue;
            }
            self.pas(cx, cle, out, |t, p| t.avancer(cx.t, p, range));
        }
        let prets: Vec<Ik> = self.discussions.keys().copied().collect();
        for ik in prets {
            let range = self.range_la(&ik);
            if let Some(d) = self.discussions.get_mut(&ik)
                && let Some(piece) = d.fil.a_finir.first().copied()
                && range
                && d.fin.is_none()
                && d.attente_fin <= cx.t
            {
                self.numero += 1;
                let (demande, quoi) = (self.numero, SurFichier::Finir);
                d.fin = Some((demande, piece));
                out.push(Action::Serveur {
                    demande,
                    ik,
                    piece,
                    quoi,
                });
            }
        }
    }

    /// Tout ce que la discussion a changé est sur le disque.
    fn range_la(&self, ik: &Ik) -> bool {
        let f = self.discussions.get(ik).map(|d| &d.fil);
        f.is_some_and(|f| !f.tete_touchee && f.touchees.is_empty())
            && !self.ecritures.values().any(|e| e.ik == *ik)
    }

    // ------------------------------------------------------------ rangement

    /// `d` absente : la discussion a été effacée entre-temps.
    fn finir(d: Option<&Discussion>, ik: Ik, a: Apres, out: &mut Vec<Action>) {
        let absent = Err(Refus::Absent);
        out.push(match a {
            Apres::Remis(remise) => Action::Remis { remise },
            Apres::Reponse(demande, r) => Action::Reponse {
                demande,
                resultat: if d.is_some() { r } else { absent },
            },
            Apres::Contenu(demande, id, contenu) => match d.and_then(|d| d.fil.ligne(&id)) {
                Some(_) => Action::Contenu {
                    demande,
                    ik,
                    id,
                    contenu,
                },
                None => Action::Reponse {
                    demande,
                    resultat: absent,
                },
            },
            Apres::GestePerdu(id, geste) => Action::GestePerdu { ik, id, geste },
            Apres::Entrer(s_conv, acces) => Action::Entrer { s_conv, acces },
        });
    }

    /// Identité partie ou mise hors ligne : ce qu'on lui demandait encore finit là.
    pub(crate) fn fermer(self) -> Vec<Action> {
        let ici = self.discussions.into_iter().map(|(ik, d)| (ik, d.apres));
        let en_route = self.ecritures.into_values().map(|e| (e.ik, e.apres));
        let mut out = Vec::new();
        for (ik, apres) in ici.chain(en_route) {
            for a in apres {
                Self::finir(None, ik, a, &mut out);
            }
        }
        out.retain(|a| matches!(a, Action::Reponse { .. }));
        out
    }

    fn range(&mut self, cx: &Cx, ecriture: u64, ok: bool, out: &mut Vec<Action>) {
        if ok && self.effacements.values().any(|e| *e == Ok(ecriture)) {
            return self.effacements.retain(|_, e| *e != Ok(ecriture));
        }
        if let Some(e) = (self.effacements.values_mut()).find(|e| **e == Ok(ecriture)) {
            *e = Err(cx.t + ATTENTE_RANGEMENT);
            return;
        }
        let Some(e) = self.ecritures.remove(&ecriture) else {
            return;
        };
        let d = self.discussions.get_mut(&e.ik);
        match d {
            Some(d) if !ok => {
                d.fil.touchees.extend(e.lignes);
                d.fil.tete_touchee |= e.tete.is_some();
                d.apres.splice(..0, e.apres);
                d.refaire = Some(cx.t + ATTENTE_RANGEMENT);
            }
            d => {
                let d = d.map(|d| {
                    d.fil.garde = d.fil.garde.max(e.tete.unwrap_or(0));
                    &*d
                });
                for a in e.apres {
                    Self::finir(d, e.ik, a, out);
                }
            }
        }
    }

    /// Les messages dont mon épingle est finie entrent dans mes notes, une seule fois, sans rien de leur
    /// auteur ; l'heure est celle où elles y entrent.
    fn vers_notes(&mut self, cx: &Cx) {
        let mut l = Vec::new();
        for d in self.discussions.values_mut() {
            d.notee |= !d.a_noter.is_empty();
            l.append(&mut d.a_noter);
        }
        for (id, x) in l {
            let notes = &mut self.discussions.entry(NOTES).or_default().fil;
            // Le même texte épinglé de nouveau : rien dans une note ne dit de quel message elle vient.
            let meme =
                |l: &Ligne| !l.moi && matches!(&l.corps, Corps::Texte { x: y, .. } if *y == x);
            if notes.ligne(&id).is_some() || notes.lignes.iter().any(|(_, l)| meme(l)) {
                continue;
            }
            notes.ajouter(Ligne {
                id,
                moi: false,
                heure: cx.maintenant,
                depuis: cx.maintenant,
                minuteur: 0,
                corps: Corps::Texte { x, cite: None },
                etat: Etat::Recu,
                modifie: false,
                vu: None,
                vu_discret: false,
                non_lu: true,
                ma_reaction: None,
                sa_reaction: None,
                auteur: None,
                reactions: Vec::new(),
                geste: false,
                preuve: None,
                epingle: None,
                note: Some(Note::default()),
            });
        }
    }

    /// Après chaque événement : ce qui est échu, puis ce qui a changé à ranger, puis ce qui peut
    /// partir, puis le réveil.
    fn suivre(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        for (ik, e) in &mut self.effacements {
            if matches!(e, Err(a) if *a <= cx.t) {
                self.numero += 1;
                *e = Ok(self.numero);
                let (ecriture, ik) = (self.numero, *ik);
                out.push(Action::Effacer { ecriture, ik });
            }
        }
        for d in self.discussions.values_mut() {
            d.echoir(cx);
        }
        self.vers_notes(cx);
        self.transferer(cx, out);
        // Une écriture à la fois par discussion : un envoi part quand tout ce qui le précède est
        // rangé, jamais sur la foi d'une écriture plus récente alors que l'autre a raté.
        let occupees: BTreeSet<Ik> = self.ecritures.values().map(|e| e.ik).collect();
        let notes_rangees = !self.discussions.contains_key(&NOTES) || self.range_la(&NOTES);
        for (ik, d) in &mut self.discussions {
            // App tuée entre les deux : le message est encore là, et sa note ne se fait pas deux fois.
            d.notee &= !notes_rangees;
            if d.notee {
                continue;
            }
            if d.fil.suspect && !d.suspect_dit && self.moi.is_some() {
                d.suspect_dit = true;
                out.push(Action::Suspect { ik: *ik });
            }
            let f = &mut d.fil;
            let a_ranger = f.tete_touchee || !f.touchees.is_empty();
            if !occupees.contains(ik) {
                if !a_ranger {
                    for a in std::mem::take(&mut d.apres) {
                        Self::finir(Some(d), *ik, a, out);
                    }
                } else if d.refaire.is_none_or(|a| a <= cx.t) && !self.effacements.contains_key(ik)
                {
                    d.refaire = None;
                    self.numero += 1;
                    let lignes: Vec<u64> = std::mem::take(&mut f.touchees).into_iter().collect();
                    let tete = std::mem::take(&mut f.tete_touchee);
                    let l = rangements(f, &lignes, tete, &self.compte);
                    out.push(Action::Ranger {
                        ecriture: self.numero,
                        ik: *ik,
                        lignes: l,
                    });
                    let e = Ecriture {
                        ik: *ik,
                        lignes,
                        tete: tete.then_some(f.numero),
                        apres: std::mem::take(&mut d.apres),
                    };
                    self.ecritures.insert(self.numero, e);
                }
            }
            let f = &mut d.fil;
            let Some(moi) = &self.moi else {
                continue;
            };
            if d.en_cours.is_some() || d.attente > cx.t {
                continue;
            }
            let message = |s: &Sortant| matches!(s.quoi, Quoi::Ecrire { message: true, .. });
            // Dans un groupe, la preuve du téléphone n'est pas demandée.
            if f.groupe.is_none() && !d.prouve && (d.vite || f.sortie.front().is_some_and(message))
            {
                match &d.signature {
                    Signature::Demandee(..) => {}
                    Signature::Prete(donnees) => {
                        self.numero += 1;
                        d.en_cours = Some((self.numero, PREUVE));
                        out.push(Action::Ecrire {
                            demande: self.numero,
                            ik: *ik,
                            donnees: donnees.clone(),
                            minuteur: SEPT_JOURS,
                            retire: None,
                        });
                    }
                    Signature::Rien => {
                        if let Ok(id) = neuf() {
                            self.numero += 1;
                            let limite = cx.t + ATTENTE_SIGNATURE;
                            d.signature =
                                Signature::Demandee(self.numero, id, cx.maintenant, limite);
                            out.push(Action::Signer {
                                demande: self.numero,
                                ik: *ik,
                                enonce: enonce_telephone(&id, cx.maintenant, moi, ik),
                            });
                        }
                    }
                }
                continue;
            }
            if let Some(s) = f.sortie.front().filter(|s| s.n <= f.garde) {
                self.numero += 1;
                let (demande, ik) = (self.numero, *ik);
                d.en_cours = Some((demande, s.n));
                f.donne = f.donne.max(s.n);
                out.push(match s.quoi.clone() {
                    Quoi::Ecrire {
                        donnees,
                        minuteur,
                        retire,
                        ..
                    } => Action::Ecrire {
                        demande,
                        ik,
                        donnees,
                        minuteur,
                        retire,
                    },
                    Quoi::Oublier { ids, par } => Action::Oublier {
                        demande,
                        ik,
                        ids,
                        par,
                    },
                });
            }
        }
        let effacements = self.effacements.values().filter_map(|e| e.err());
        let discussions = self.discussions.values().filter_map(|d| d.reveil(cx));
        let transits = self.transits.values();
        let transits = transits.filter(|t| t.en_cours.is_none() && t.attente > cx.t);
        let transits = transits.map(|t| t.attente);
        let a = effacements.chain(discussions).chain(transits).min();
        if a != self.reveil {
            self.reveil = a;
            out.extend(a.map(|a| Action::Reveiller { a }));
        }
    }

    /// Coches « Vu » coupées par la personne (D42-168), dans les deux sens : ses lectures sont
    /// dites sans être montrées, et elle ne voit plus celles des autres.
    pub fn masquer_vu(&mut self, oui: bool) {
        self.vu_masque = oui;
    }

    // ------------------------------------------------------------ lectures

    /// Heure à laquelle l'autre a vu mon message, si elle se montre. [`Ligne::vu`] ne sert qu'à
    /// l'effacement. Une demande de preuve le montre toujours, « Vu » coupé ou non (D42-197).
    pub fn vu_montre(&self, l: &Ligne) -> Option<u64> {
        let preuve = matches!(l.corps, Corps::PreuvePosee { .. });
        l.vu.filter(|_| l.moi && (preuve || !l.vu_discret && !self.vu_masque))
    }

    /// Membres du groupe `ik` qui ont vu ce message et le disent ; vide si mes « Vu » sont coupés.
    pub fn vu_par(&self, ik: &Ik, id: &Id) -> Vec<Ik> {
        let d = self.discussions.get(ik).filter(|_| !self.vu_masque);
        d.map_or(Vec::new(), |d| d.vu_par(id))
    }

    /// Discussions, dans l'ordre de la liste (D42-126) : épinglées, puis non lues, puis les
    /// autres, la plus récente d'abord. Un contact sans aucun message n'y est pas.
    pub fn liste<'a>(&'a self) -> Vec<Resume<'a>> {
        let resume = |(ik, d): (&'a Ik, &'a Discussion)| Resume {
            ik: *ik,
            epinglee: d.fil.epinglee,
            non_lus: d.fil.bilan().non_lus,
            activite: d.fil.activite,
            dernier: d.fil.lignes.values().next_back(),
        };
        let l = self.discussions.iter().filter(|(ik, _)| **ik != NOTES);
        let mut l: Vec<_> = l.map(resume).collect();
        l.sort_by_key(|r| (!r.epinglee, r.non_lus == 0, Reverse(r.activite)));
        l
    }

    /// Mes gestes pris par les conversations, à suivre jusqu'à [`Evenement::GesteFini`].
    pub fn gestes(&self) -> impl Iterator<Item = (Ik, Id)> {
        let l = self.discussions.iter();
        l.flat_map(|(ik, d)| d.fil.gestes.iter().map(|g| (*ik, g.envoi)))
    }

    pub(crate) fn avec(&self) -> impl Iterator<Item = &Ik> {
        self.discussions.keys().filter(|ik| **ik != NOTES)
    }

    /// Un message parti de la discussion y est de nouveau.
    pub(crate) fn revenu(&self, ik: &Ik) -> bool {
        let d = self.discussions.get(ik);
        d.is_some_and(|d| d.fil.passes.iter().any(|id| d.fil.par_id.contains_key(id)))
    }

    /// Mon message `id` attend son fichier, ou est encore dans la file des envois.
    pub(crate) fn partira(&self, ik: &Ik, id: &Id) -> bool {
        let message = |s: &Sortant| {
            s.cible == Some(*id) && matches!(s.quoi, Quoi::Ecrire { message: true, .. })
        };
        let d = self.discussions.get(ik);
        d.is_some_and(|d| {
            d.fil.ligne(id).is_some_and(Ligne::en_envoi) || d.fil.sortie.iter().any(message)
        })
    }

    /// Fichier du message `id` : segments au serveur, ou reçus, sur combien. Rien au serveur tant
    /// qu'il n'a pas répondu depuis le lancement.
    pub fn progres(&self, ik: &Ik, id: &Id) -> Option<(u32, u32)> {
        let p = self.ligne(ik, id)?.piece()?;
        let t = self.transits.get(&(*ik, *id));
        Some(t.unwrap_or(&Transit::default()).progres(p))
    }

    /// Photo de l'autre en petit, telle que son app l'a mise : à redessiner avant de la montrer.
    pub fn vignette(&self, ik: &Ik) -> Option<&[u8]> {
        self.discussions.get(ik)?.fil.vignette.as_deref()
    }

    /// Bouclier tombé, pas encore écrit au coffre.
    pub fn suspect(&self, ik: &Ik) -> bool {
        self.discussions.get(ik).is_some_and(|d| d.fil.suspect)
    }

    /// Discussions où l'autre a un délai pour se prouver, ou où j'ai mis une épingle, et si ses boîtes sont crues à
    /// jour.
    pub fn attentes(&self) -> impl Iterator<Item = (Ik, bool)> {
        let attend = |d: &&Discussion| d.delais().next().is_some() || d.fil.epingle.is_some();
        let l = self.discussions.iter().filter(move |(_, d)| attend(d));
        l.map(|(ik, d)| (*ik, d.a_jour))
    }

    /// Téléphone d'où l'autre a écrit en dernier : celui qu'une personne reconnaît
    /// ([`Reconnue::nouvelle`]). Rien tant qu'il n'a rien écrit, ou s'il est revenu depuis.
    pub fn telephone(&self, ik: &Ik) -> Option<&ClePub> {
        self.discussions.get(ik)?.fil.telephone.as_ref()
    }

    /// Revenu dans la discussion, son téléphone pas encore prouvé : bouclier caché.
    pub fn attend_telephone(&self, ik: &Ik) -> bool {
        let d = self.discussions.get(ik);
        d.and_then(|d| d.fil.du).is_some_and(|du| du.cache)
    }

    /// Messages de la discussion, du plus ancien au plus récent.
    pub fn fil<'a>(&'a self, ik: &Ik) -> impl DoubleEndedIterator<Item = &'a Ligne> + use<'a> {
        let d = self.discussions.get(ik).into_iter();
        d.flat_map(|d| d.fil.lignes.values())
    }

    pub fn ligne(&self, ik: &Ik, id: &Id) -> Option<&Ligne> {
        self.discussions.get(ik)?.fil.ligne(id)
    }

    /// Lignes des discussions où il y a des invitations.
    pub fn invitations(&self) -> impl Iterator<Item = (&Ik, &Ligne)> {
        let l = self.discussions.iter();
        let l = l.filter(|x| x.1.fil.bilan().invitations);
        let l = l.flat_map(|(ik, d)| d.fil.lignes.values().map(move |l| (ik, l)));
        l.filter(|(_, l)| matches!(l.corps, Corps::Invitation { .. }))
    }

    /// Notes nées d'une épingle, pas encore vues.
    pub fn notes_neuves(&self) -> usize {
        self.fil(&NOTES).filter(|l| l.non_lu).count()
    }

    /// Premier message pas encore vu (D42-128).
    pub fn premier_non_lu(&self, ik: &Ik) -> Option<&Ligne> {
        self.fil(ik).find(|l| l.non_lu)
    }

    /// Message que j'ai épinglé, pour le bandeau.
    pub fn epingle(&self, ik: &Ik) -> Option<&Ligne> {
        let f = &self.discussions.get(ik)?.fil;
        f.ligne(&f.epingle?.0)
    }

    /// Message que l'autre a épinglé : dit sur la bulle seulement (D42-152) ; dans un groupe, la dernière
    /// épingle d'un autre membre.
    pub fn epingle_autre(&self, ik: &Ik) -> Option<&Ligne> {
        let f = &self.discussions.get(ik)?.fil;
        f.ligne(&f.epingle_autre?.0)
    }

    /// Dans un groupe, l'auteur de l'épingle [`Self::epingle_autre`].
    pub fn epingle_de(&self, ik: &Ik) -> Option<Ik> {
        self.discussions.get(ik)?.fil.epingle_de
    }

    /// Messages qui contiennent `mot`, sans regarder la casse ni les accents, du plus récent au
    /// plus ancien, dans une discussion ou dans toutes : textes, noms de fichiers, questions ;
    /// jamais un message protégé ni un message déjà effacé.
    pub fn chercher(&self, dans: Option<&Ik>, mot: &str) -> Vec<(Ik, Id)> {
        let mot = cle_recherche(mot.trim());
        if mot.is_empty() {
            return Vec::new();
        }
        let trouve = |l: &&Ligne| {
            let x = match &l.corps {
                Corps::Texte { x, .. }
                | Corps::QuestionPosee { x, .. }
                | Corps::QuestionRecue { x, .. } => x,
                Corps::Sondage(s) => &s.question,
                Corps::Piece(p) => &p.nom,
                Corps::Protege { .. }
                | Corps::Enregistree { .. }
                | Corps::PreuvePosee { .. }
                | Corps::PreuveRecue { .. }
                | Corps::Capture { .. }
                | Corps::Invitation { .. }
                | Corps::Retour
                | Corps::Manque
                | Corps::Vide => return false,
            };
            l.etat != Etat::NonVu && Zeroizing::new(cle_recherche(x)).contains(&mot)
        };
        let l = self.discussions.iter();
        let l = l.filter(|(ik, _)| dans.is_none_or(|d| d == *ik));
        let mut l: Vec<_> = l
            .flat_map(|(ik, d)| d.fil.lignes.values().filter(trouve).map(|l| (*ik, l)))
            .collect();
        l.sort_by_key(|(_, l)| Reverse(l.depuis));
        l.into_iter().map(|(ik, l)| (ik, l.id)).collect()
    }
}
