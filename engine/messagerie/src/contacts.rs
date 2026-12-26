//! Contacts de la messagerie, portés de `web/src/contacts/contacts.ts` (conception messagerie
//! 2026-12-14 §5, §6). Même forme que les conversations, qu'elle tient :
//! `Contacts::traiter(&Cx, Evenement) -> Vec<Action>`. L'app envoie les requêtes décrites
//! ([`Action::Requete`], [`crate::annuaire`]), lit et écrit le coffre privé du serveur, dont elle
//! ne voit que des octets à déchiffrer ou à chiffrer ([`Action::Coffre`]), écrit l'enregistrement
//! de l'appareil ([`Action::Appareil`], dont cette machine est le seul auteur : les `blocages`
//! des conversations y passent), et rend chaque réponse.
//!
//! Le coffre privé vit ici ([`coffres::Coffre`]) : chaque écriture est une modification rejouée
//! sur le coffre du serveur s'il a changé ailleurs ; celles que les conversations demandent y
//! passent aussi. Lu une première fois à l'inscription, relu sur [`Evenement::RelireCoffre`].
//!
//! Part 2 : **inscription à l'annuaire** ([`Evenement::Inscrire`]), dans cet ordre :
//! 1. identité, boîte de demandes et secret du QR tirés s'ils manquent, écrits au coffre avec le
//!    niveau et le code, avant toute requête ;
//! 2. trousseau des clés de demandes tourné au jour de l'appareil (neuf s'il manque), gardé au
//!    coffre **avant** la publication de la clé neuve ;
//! 3. entrée écrite (`PUT /entry`), relue et vérifiée avec la clé de l'annuaire : même `ik`, même
//!    pseudo ; puis gardée au coffre, avec le trousseau marqué publié ;
//! 4. identité d'appareil : celle de l'enregistrement de l'appareil si elle est de cette graine,
//!    sinon celle du coffre (enregistrement perdu, nouvel appareil), sinon neuve (certificat au
//!    jour du serveur), écrite au coffre d'abord ; dans ces deux cas, gardée avec 20 KeyPackages
//!    neufs (clés privées comprises) avant leur publication ;
//! 5. KeyPackages gardés pas encore publiés : publiés, puis oubliés ;
//! 6. conversations ouvertes avec cette identité.
//!
//! Une étape ratée arrête l'inscription ([`Action::Reponse`]) ; la refaire reprend là où l'état
//! gardé en est. Secrets : la graine d'identité, le trousseau et le secret du QR ne quittent
//! jamais l'appareil ; `s_boite` ne part que vers le serveur, comme preuve de propriété de la
//! boîte. Rien n'est journalisé.
use crate::annuaire::{self, Fiche, Niveau, Reponse as ReponseHttp, Requete, Sorte};
use crate::coffres::{self, Bloque, Contact, Ecrit, ErreurEcriture, Lu, Prive};
use crate::conversations::{self, AuCoffre, Conversations, Cx, Enregistrement};
use crate::garde::{Appareil, Blocage, Secret};
use crate::regles::Ik;
use serde_json::{Value, json};
use shhdrop_core::compte::contient_cle_recup;
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::jetons;
use shhdrop_salon::{
    CleDemandes, CleIdentite, Demande, Error, IdentiteCompte, Trousseau, boite_demandes,
    cle_unicite, code_securite, creer_conversation, effacer_json, graine_identite_neuve,
    invitation_qr, key_package_compte, key_package_compte_ordinaire, lire_entree_signee,
    lire_invitation_qr, nouvel_id, preuve_qr, sceller_demande, verifier_cle_demandes,
    verifier_cle_jetons,
};
use std::collections::VecDeque;

mod demandes;
pub use demandes::DemandeRecue;
use zeroize::Zeroizing;

/// KeyPackages publiés : 1 de dernier recours (rang 0) et 19 ordinaires.
const KP_ORDINAIRES: usize = 19;
const JOUR_MS: u64 = 86_400_000;
/// Réserve pleine de jetons, recherche puis demande : 2 fenêtres de recherche, 2 demandes entières
/// (KeyPackage, boîte, dépôt). Gardée sur l'appareil : une ouverture ne demande que ce qui manque
/// (le serveur en émet 100 et 150 par compte et par jour).
const PLEIN: [usize; 2] = [2, 6];
/// Attente avant de regarnir la réserve après une dépense : 1 min, plus jusqu'à 4 min 22 s tirées
/// au hasard, pour que l'émission ne suive pas la dépense.
const REGARNIR_MS: u64 = 60_000;
/// Attente après la frappe avant une suggestion (une rafale = une requête).
const ATTENTE_MS: u64 = 300;
const INVALIDE: Erreur = Erreur::Annuaire(annuaire::Erreur::ReponseInvalide);
/// Demandes que cette machine fait elle-même aux conversations : numéros à partir de 2^63 (ceux
/// de l'app restent en dessous).
const INTERNE: u64 = 1 << 63;

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Erreur {
    /// Requête sans réponse.
    Reseau,
    Annuaire(annuaire::Erreur),
    /// Lecture ou écriture du coffre privé ratée : hors ligne, session expirée, numéro en retour
    /// arrière, trousseau changé ailleurs (`Refusee`)…
    Coffre(ErreurEcriture),
    /// Écriture de l'enregistrement de l'appareil ratée.
    Rangement,
    Moteur(Error),
    Conversations(conversations::Erreur),
    /// Une inscription est déjà en cours.
    EnCours,
    /// Code d'un compte « avec code » : 4 chiffres exactement ; aucun code pour les autres niveaux.
    CodeInvalide,
    /// Jeton refusé par la bibliothèque (clé, demande ou signature aveugle fausse).
    Jeton,
    /// `ik` ou boîte rendue par le serveur autre que celle du QR.
    IkDifferente,
    /// Identité, boîte ou secret du QR absents du coffre (jamais inscrit), ou pas d'inscription
    /// dans cette ouverture.
    IdentiteAbsente,
    /// Demande vers son propre compte.
    MemeCompte,
    /// Une conversation existe déjà avec ce compte, ou une demande vers lui est en cours.
    DejaDemande,
    /// Le message contient une clé de récupération : jamais envoyée (D42-176).
    CleRecup,
    /// Compte disparu depuis la recherche.
    Absent,
    /// Demande reçue inconnue, ou déjà en cours de décision.
    DemandeInconnue,
    /// Ce compte nous a bloqués (« Tu as été bloqué ») : aucune demande vers lui.
    BloquePar,
    /// Nous avons bloqué ce compte : à débloquer d'abord.
    Bloque,
    Ferme,
}

/// Fiche d'une recherche (`pseudo` : celui cherché, que l'annuaire a reconnu) ou d'un QR
/// (`secret_qr` : SECRET du QR scanné, pour la preuve jointe à la demande ; `fiche.kp` : pris au
/// scan ; un QR ne porte pas de pseudo).
pub struct Resultat {
    pub fiche: Fiche,
    pub pseudo: Option<String>,
    pub secret_qr: Option<Zeroizing<[u8; 16]>>,
}

/// Écriture du coffre privé, rejouée telle quelle sur le coffre du serveur après un conflit.
enum Ecriture {
    /// `identite`, `boite` et `qr` posés s'ils manquent encore ; niveau et code remplacés (`code`
    /// absent : retiré).
    Inscription {
        neuf: Option<Neuf>,
        niveau: Niveau,
        code: Option<String>,
    },
    /// Trousseau `apres`, seulement si celui du coffre est encore `avant` ; sinon refusée.
    Trousseau {
        avant: Option<Secret>,
        apres: Secret,
    },
    /// Entrée signée ; et le trousseau marqué publié (`avant`, `apres`), s'il est encore `avant`
    /// (sinon il reste, l'entrée est écrite tout de même).
    Entree {
        entree: Vec<u8>,
        trousseau: Option<(Secret, Secret)>,
    },
    /// Identité d'appareil exportée, sans KeyPackage.
    Appareil { identite: Secret },
    /// Demande acceptée : contact écrit à la place de celui de même `ik` (`depuis` : jour du
    /// serveur), `ik` retirée des refusés, conversation `{ ik, s_conv }` écrite ; `qr` : secret
    /// du QR remplacé (le QR scanné a servi).
    Contact {
        ik: Ik,
        pseudo: String,
        verifie: bool,
        depuis: u32,
        s_conv: Zeroizing<[u8; 32]>,
        qr: Option<Zeroizing<[u8; 16]>>,
    },
    /// `ik` ajoutée aux refusés.
    Refus { ik: Ik },
    /// `ik` ajoutée aux bloqués (avec le pseudo de sa demande et le jour du serveur), retirée
    /// des refusés.
    Blocage { ik: Ik, pseudo: String, depuis: u32 },
    /// Demandée par les conversations, au jour du serveur.
    Conversations(conversations::Coffre, u32),
    /// `ik` retirée des bloqués ; refusée si elle n'y est plus.
    Deblocage { ik: Ik },
    /// Discussion quittée après « Tu as été bloqué » : mention et contact retirés ; refusée sans
    /// mention.
    Depart { ik: Ik },
    /// Coches « Vu » coupées ou non.
    VuMasque(bool),
}

struct Neuf {
    identite: Zeroizing<[u8; 32]>,
    boite: Zeroizing<[u8; 32]>,
    qr: Zeroizing<[u8; 16]>,
}

fn ajouter(l: &mut Vec<Ik>, ik: Ik) {
    if !l.contains(&ik) {
        l.push(ik);
    }
}

/// `ik` aux bloqués : plus refusée, plus contact, plus de mention « Tu as été bloqué » ; ce que la
/// page « Personnes bloquées » en montre est ajouté s'il n'y est pas déjà.
fn bloquer(p: &mut Prive, ik: Ik, pseudo: String, nom: String, depuis: u32) {
    ajouter(&mut p.bloques, ik);
    p.premiere.refuses.retain(|i| *i != ik);
    p.premiere.contacts.retain(|x| *x.ik() != ik);
    p.bloque_par.retain(|i| *i != ik);
    if !p.bloques_infos.iter().any(|x| x.ik == ik) {
        p.bloques_infos.push(Bloque {
            ik,
            pseudo,
            nom,
            depuis,
        });
    }
}

/// Contact à la place de celui de même `ik` ; il n'est plus refusé, et sa mention « Tu as été
/// bloqué » s'en va.
fn poser_contact(p: &mut Prive, c: Contact) {
    p.premiere.contacts.retain(|x| x.ik() != c.ik());
    p.premiere.refuses.retain(|i| i != c.ik());
    p.bloque_par.retain(|i| i != c.ik());
    p.premiere.contacts.push(c);
}

fn poser_conversation(p: &mut Prive, ik: Ik, s_conv: &Zeroizing<[u8; 32]>) {
    p.premiere.conversations.retain(|x| x.ik != ik);
    let s_conv = s_conv.clone();
    p.premiere
        .conversations
        .push(coffres::Conversation { ik, s_conv });
}

/// Conversation de `ik` retirée si son `S_conv` est encore celui-là.
fn retirer_conversation(p: &mut Prive, ik: &Ik, s_conv: Option<&Zeroizing<[u8; 32]>>) {
    p.premiere
        .conversations
        .retain(|x| x.ik != *ik || Some(&x.s_conv) != s_conv);
}

impl Ecriture {
    /// Faux : elle ne s'applique plus à ce coffre.
    fn appliquer(&self, p: &mut Prive) -> bool {
        match self {
            Ecriture::Inscription { neuf, niveau, code } => {
                if let Some(n) = neuf {
                    p.premiere
                        .identite
                        .get_or_insert_with(|| n.identite.clone());
                    p.premiere.boite.get_or_insert_with(|| n.boite.clone());
                    p.premiere.qr.get_or_insert_with(|| n.qr.clone());
                }
                p.premiere.niveau = Some(*niveau);
                p.premiere.code = code.clone();
            }
            Ecriture::Trousseau { avant, apres } => {
                if p.premiere.demandes != *avant {
                    return false;
                }
                p.premiere.demandes = Some(apres.clone());
            }
            Ecriture::Entree { entree, trousseau } => {
                p.premiere.entree = Some(entree.clone());
                if let Some((avant, apres)) = trousseau
                    && p.premiere.demandes.as_ref() == Some(avant)
                {
                    p.premiere.demandes = Some(apres.clone());
                }
            }
            Ecriture::Appareil { identite } => p.premiere.appareil = Some(identite.clone()),
            Ecriture::Contact {
                ik,
                pseudo,
                verifie,
                depuis,
                s_conv,
                qr,
            } => {
                poser_contact(p, Contact::nouveau(*ik, pseudo.clone(), *verifie, *depuis));
                poser_conversation(p, *ik, s_conv);
                if qr.is_some() {
                    p.premiere.qr = qr.clone();
                }
            }
            Ecriture::Refus { ik } => ajouter(&mut p.premiere.refuses, *ik),
            Ecriture::Blocage { ik, pseudo, depuis } => {
                bloquer(p, *ik, pseudo.clone(), String::new(), *depuis)
            }
            Ecriture::Conversations(quoi, jour) => {
                use conversations::Coffre as C;
                match quoi {
                    C::Conversation { ik, s_conv } => poser_conversation(p, *ik, s_conv),
                    C::Retirer { ik, s_conv } => retirer_conversation(p, ik, Some(s_conv)),
                    C::Contact {
                        ik,
                        pseudo,
                        verifie,
                        s_conv,
                    } => {
                        poser_contact(p, Contact::nouveau(*ik, pseudo.clone(), *verifie, *jour));
                        poser_conversation(p, *ik, s_conv);
                    }
                    C::Bloque { ik, s_conv } => {
                        ajouter(&mut p.bloque_par, *ik);
                        retirer_conversation(p, ik, s_conv.as_ref());
                    }
                    C::Terminee { ik, s_conv } => retirer_conversation(p, ik, s_conv.as_ref()),
                    C::Bloquer { ik, s_conv, nom } => {
                        let contact = p.premiere.contacts.iter().find(|x| x.ik() == ik);
                        let pseudo = contact.map(|x| x.pseudo().to_owned()).unwrap_or_default();
                        bloquer(p, *ik, pseudo, nom.clone(), *jour);
                        retirer_conversation(p, ik, s_conv.as_ref());
                    }
                }
            }
            Ecriture::Deblocage { ik } => {
                if !p.bloques.contains(ik) {
                    return false;
                }
                p.bloques.retain(|i| i != ik);
                p.bloques_infos.retain(|b| b.ik != *ik);
            }
            Ecriture::VuMasque(oui) => p.vu_masque = *oui,
            Ecriture::Depart { ik } => {
                if !p.bloque_par.contains(ik) {
                    return false;
                }
                p.bloque_par.retain(|i| i != ik);
                p.premiere.contacts.retain(|x| x.ik() != ik);
            }
        }
        true
    }
}

/// Conversations du coffre ; `contact` : l'autre est dans les contacts (acceptée).
fn conversations_de(p: &Prive) -> Vec<AuCoffre> {
    let un = |c: &coffres::Conversation| AuCoffre {
        ik: c.ik,
        s_conv: c.s_conv.clone(),
        contact: p.premiere.contacts.iter().any(|x| *x.ik() == c.ik),
    };
    p.premiere.conversations.iter().map(un).collect()
}

pub struct Ouverture {
    /// Coffre privé : [`coffres::Coffre::ouvrir`] avec le plus grand numéro de version retenu
    /// sur l'appareil, ou [`coffres::Coffre::creer`] pour un compte neuf.
    pub coffre: coffres::Coffre<Prive>,
    /// Enregistrement de l'appareil déchiffré par l'app ; absent ou illisible : vide.
    pub appareil: Option<Secret>,
    /// Pseudo affiché du compte (coffre de profil).
    pub pseudo: String,
    /// Empreinte du compte (enregistrements des conversations).
    pub compte: String,
    pub enregistrements: Vec<Enregistrement>,
    /// Hôte du site : seul émetteur de jetons accepté.
    pub hote: String,
    /// Réserve de jetons gardée ([`Action::Jetons`]), déchiffrée par l'app ; absente ou
    /// illisible : vide.
    pub jetons: Option<Secret>,
}

pub enum Evenement {
    /// Entrée d'annuaire du compte (`code` à 4 chiffres pour [`Niveau::Code`]), identité créée si
    /// elle manque, conversations ouvertes : voir l'en-tête du module. Le coffre privé est lu
    /// d'abord s'il ne l'a pas encore été.
    Inscrire {
        demande: u64,
        niveau: Niveau,
        code: Option<String>,
    },
    /// Recherche par pseudo exact ; `code` envoyé seulement s'il a été saisi. Fin :
    /// [`Action::Trouve`] (`None` : personne).
    Chercher {
        demande: u64,
        pseudo: String,
        code: Option<String>,
    },
    /// Suggestions (comptes « trouvables ») 300 ms après la dernière frappe, à partir de 3
    /// caractères. Fin : [`Action::Suggestions`].
    Suggerer { demande: u64, debut: String },
    /// Fiche du compte d'un QR scanné (`texte` : SECRET, il porte le secret du QR). Fin :
    /// [`Action::Trouve`].
    ChercherQr {
        demande: u64,
        texte: Zeroizing<String>,
    },
    /// Demande de contact au compte d'une fiche (`message` : une ligne, 200 graphèmes, sans lien) :
    /// coffre relu, entrée réécrite si elle est illisible ou d'avant le jour de la fiche, KeyPackage
    /// pris (un jeton de demande, sauf QR), `S_conv` au coffre, boîte de la conversation créée (un
    /// jeton), demande scellée déposée (un jeton), conversation gardée « pas encore acceptée ».
    /// Une à la fois. Fin : [`Action::Demandee`].
    Demander {
        demande: u64,
        a: Resultat,
        message: String,
    },
    /// Relève de la boîte de demandes, coffre privé relu d'abord : les demandes en attente d'une
    /// décision ([`Action::Relevees`]). Une à la fois.
    Relever { demande: u64 },
    /// Décisions sur la demande reçue `n`, l'une après l'autre : coffre écrit, empreinte gardée
    /// sur l'appareil, puis accusé de relève ; fin : [`Action::Tranchee`]. Accepter : conversation
    /// donnée aux conversations (`Rejoindre`).
    Accepter { demande: u64, n: u64 },
    /// Sans réponse : sa demande suivante sera « seconde ».
    Refuser { demande: u64, n: u64 },
    /// Ses demandes suivantes sont jetées sans réponse.
    Bloquer { demande: u64, n: u64 },
    /// Réponse à [`Action::Reveiller`].
    Heure,
    /// Réponse à [`Action::Requete`] ; `None` : pas de réponse (réseau).
    Reponse {
        requete: u64,
        reponse: Option<Recue>,
    },
    /// Réponse à [`coffres::Action::Lire`].
    CoffreLu { requete: u64, resultat: Lu },
    /// Réponse à [`coffres::Action::Sceller`].
    CoffreEcrit { requete: u64, resultat: Ecrit },
    /// Réponse à [`coffres::Action::Retenir`].
    CoffreRetenu { rangement: u64, ok: bool },
    /// Le coffre privé a peut-être changé ailleurs (autre appareil, site) : il est relu, les
    /// conversations suivent. Fin : [`Action::CoffreRelu`].
    RelireCoffre { demande: u64 },
    /// « Débloquer » : `ik` quitte les bloqués du coffre ; ni les messages ni le contact ne
    /// reviennent, ses demandes suivantes sont de nouveau montrées. Plus bloquée (débloquée
    /// ailleurs) : `Coffre(Refusee)`. Fin : [`Action::CoffreModifie`].
    Debloquer { demande: u64, ik: Ik },
    /// Quitter la discussion d'un compte qui nous a bloqués : sa mention « Tu as été bloqué » et
    /// le contact quittent le coffre. Sans mention : `Coffre(Refusee)`. Fin :
    /// [`Action::CoffreModifie`].
    Quitter { demande: u64, ik: Ik },
    /// Coches « Vu » coupées ou rallumées, dans les deux sens (D42-168). Fin :
    /// [`Action::CoffreModifie`].
    MasquerVu { demande: u64, oui: bool },
    /// Réponse à [`Action::Appareil`].
    AppareilRange { ecriture: u64, ok: bool },
    /// Réponse à [`Action::Jetons`].
    JetonsRanges { ecriture: u64, ok: bool },
    /// Pour les conversations (ignoré tant qu'elles ne sont pas ouvertes). Leurs réponses
    /// `CoffreEcrit`, `Jeton`, `BlocagesRanges`, leur `CoffreChange` et ce qui fait une
    /// conversation (`Creer`, `Rejoindre`, `DemandeDeposee`, `Remplacee`) sont donnés ici : venus
    /// de l'app, ils sont refusés (rien ne se passe). `PremierPlan` : le coffre privé est relu.
    Conversations(conversations::Evenement),
    /// « Se déconnecter » : conversations fermées, identité lâchée.
    Fermer,
}

/// Réponse HTTP rendue par l'app (`date_ms` : en-tête `Date`, s'il se lit).
pub struct Recue {
    pub statut: u16,
    pub date_ms: Option<u64>,
    pub corps: Vec<u8>,
}

pub enum Action {
    /// Envoyer la requête, puis répondre [`Evenement::Reponse`].
    Requete {
        requete: u64,
        quoi: Requete,
    },
    /// Coffre privé : `Lire` (réponse [`Evenement::CoffreLu`]), `Sceller` ([`Evenement::CoffreEcrit`])
    /// ou `Retenir` ([`Evenement::CoffreRetenu`]) ; jamais `Fait`. Le JSON est SECRET.
    Coffre(coffres::Action),
    /// Fin d'un [`Evenement::Debloquer`], d'un [`Evenement::Quitter`] ou d'un
    /// [`Evenement::MasquerVu`].
    CoffreModifie {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    /// Fin d'un [`Evenement::RelireCoffre`].
    CoffreRelu {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    /// Écrire l'enregistrement de l'appareil (JSON, SECRET, dans un tampon effacé), puis répondre
    /// [`Evenement::AppareilRange`].
    Appareil {
        ecriture: u64,
        octets: Secret,
    },
    /// Garder la réserve de jetons à la place de la précédente (JSON, dans un tampon effacé ;
    /// chiffrée par l'app comme l'enregistrement de l'appareil, effacée par « Se déconnecter »),
    /// puis répondre [`Evenement::JetonsRanges`]. Un jeton en est retiré avant d'être présenté.
    Jetons {
        ecriture: u64,
        octets: Secret,
    },
    /// Fin d'un [`Evenement::Inscrire`].
    Reponse {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    /// Fin d'un [`Evenement::Chercher`] ou d'un [`Evenement::ChercherQr`].
    Trouve {
        demande: u64,
        resultat: Result<Option<Resultat>, Erreur>,
    },
    /// Fin d'un [`Evenement::Suggerer`] ; `None` : remplacée par une frappe plus récente.
    Suggestions {
        demande: u64,
        resultat: Result<Option<Vec<String>>, Erreur>,
    },
    /// Fin d'un [`Evenement::Relever`].
    Relevees {
        demande: u64,
        resultat: Result<Vec<DemandeRecue>, Erreur>,
    },
    /// Fin d'un [`Evenement::Accepter`], [`Evenement::Refuser`] ou [`Evenement::Bloquer`].
    Tranchee {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    /// Fin d'un [`Evenement::Demander`].
    Demandee {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    /// Envoyer [`Evenement::Heure`] à `a` (horloge monotone) ; en plus du réveil des
    /// conversations, sans le remplacer.
    Reveiller {
        a: u64,
    },
    Conversations(conversations::Action),
}

/// Recherches et jetons : une tâche à la fois, dans l'ordre.
enum Tache {
    Chercher {
        pseudo: String,
        code: Option<String>,
    },
    /// Début de pseudo, sous sa forme canonique.
    Suggerer(String),
    Qr {
        ik: Ik,
        boite: [u8; 16],
        secret: Zeroizing<[u8; 16]>,
    },
    /// Jeton `demande` attendu par les conversations (création d'une boîte).
    Jeton,
    /// Réserve de jetons regarnie d'avance, sans rien dépenser.
    Reserve,
    /// KeyPackage du compte d'une fiche, pris par sa boîte ; même `ik` exigée.
    Kp { ik: Ik, boite: [u8; 16] },
    /// Demande scellée déposée dans la boîte de demandes.
    Depot { boite: [u8; 16], demande: Vec<u8> },
}

impl Tache {
    /// Jetons que la tâche dépense.
    fn sorte(&self) -> Sorte {
        match self {
            Tache::Chercher { .. } | Tache::Suggerer(_) => Sorte::Recherche,
            _ => Sorte::Demande,
        }
    }
}

/// Requête attendue par la tâche en cours.
enum Attente {
    Rien,
    Cle(u64),
    ClesJetons(u64),
    Emission(u64, Lot),
    Fenetre(u64),
    Requete(u64),
    /// Réserve en cours d'écriture, et le jeton qui en sort (aucun : réserve regarnie).
    Range(u64, Option<Vec<u8>>),
}

/// Demandes de jetons parties : de quoi finir les jetons à la réponse.
struct Lot {
    emetteur: String,
    /// Recherche, demande.
    sortes: [Demandes; 2],
}

/// Clé du jour d'une sorte de jetons, et états des demandes faites sous elle.
type Demandes = (Vec<u8>, Vec<Zeroizing<Vec<u8>>>);

struct Recherche {
    demande: u64,
    tache: Tache,
    attente: Attente,
    /// Fenêtre échue ou épuisée déjà rouverte une fois pour cette tâche.
    rouverte: bool,
}

enum Issue {
    Trouve(Option<Resultat>),
    Suggestions(Vec<String>),
    Jeton(Vec<u8>),
    Kp(Vec<u8>),
    Rien,
}

/// Demande de contact en cours d'envoi.
struct Envoi {
    demande: u64,
    /// Numéro de la création, chez les conversations.
    interne: u64,
    a: Resultat,
    message: String,
    /// Demande scellée, une fois la conversation créée.
    scellee: Vec<u8>,
}

/// Changement de l'enregistrement de l'appareil, appliqué à l'écriture.
enum Mutation {
    /// Identité gardée avec ses KeyPackages, avant leur publication.
    Garder(Secret, Vec<Vec<u8>>),
    KpsPublies,
    Blocages(Vec<Blocage>),
    /// Décision prise : empreinte gardée, une décision de plus ; identité réécrite s'il ne reste
    /// aucune demande en attente ; `neufs` : KeyPackages renouvelés, à publier.
    Decision {
        empreinte: [u8; 32],
        identite: Option<Secret>,
        neufs: Option<Vec<Vec<u8>>>,
    },
}

enum Suite {
    Inscription,
    /// Écriture de `blocages` demandée par les conversations.
    Blocages(u64),
    Decision,
    /// KeyPackages renouvelés publiés.
    KpsDecision,
}

enum Etape {
    /// Lecture ou écriture du coffre attendue.
    Coffre(u64),
    Entree(u64),
    /// Clé de l'annuaire attendue, pour vérifier cette entrée, reçue au jour du serveur.
    Cle(u64, Vec<u8>, u32),
    /// Écriture de l'enregistrement de l'appareil attendue.
    Appareil,
    Kps(u64),
}

/// Après une écriture du coffre.
#[derive(Clone, Copy)]
enum Puis {
    Debut,
    /// Demande de contact : coffre relu, entrée à joindre.
    Envoi,
    Trousseau,
    Entree,
    Identite,
    Garder,
}

struct Inscription {
    demande: u64,
    niveau: Niveau,
    code: Option<String>,
    /// Jour de l'appareil (jours depuis 1970, UTC) : âge des clés de demandes.
    auj: u32,
    etape: Etape,
    puis: Puis,
    /// Identité d'appareil neuve ou reprise du coffre, à garder avec ses KeyPackages.
    neuve: Option<IdentiteCompte>,
    /// Entrée réécrite pour la demande en cours d'envoi : rien d'autre, ni identité ni
    /// KeyPackages.
    pour_envoi: bool,
}

pub struct Contacts {
    coffre: coffres::Coffre<Prive>,
    /// Numéro de version du coffre que les conversations connaissent.
    version: u64,
    appareil: Appareil,
    pseudo: String,
    compte: String,
    enregistrements: Vec<Enregistrement>,
    id: Option<IdentiteCompte>,
    conversations: Option<Conversations>,
    cle_serveur: Option<[u8; 32]>,
    /// Dernier jour du serveur connu.
    jour: u32,
    inscription: Option<Inscription>,
    /// Une écriture de l'enregistrement de l'appareil à la fois, dans l'ordre.
    mutations: VecDeque<(Mutation, Suite)>,
    ecriture: Option<(u64, Appareil, Suite)>,
    numero: u64,
    ferme: bool,
    hote: String,
    /// Réserves de jetons : recherche, demande.
    jetons: [Vec<Vec<u8>>; 2],
    /// Jour (du serveur) des clés qui ont signé la réserve.
    jour_jetons: u32,
    /// La réserve gardée n'est plus celle-ci.
    a_garder: bool,
    /// Fenêtre de recherche en cours, partagée par la frappe.
    fenetre: Option<[u8; 16]>,
    recherche: Option<Recherche>,
    taches: VecDeque<(u64, Tache)>,
    /// Dernière frappe en attente : demande, début canonique, échéance.
    frappe: Option<(u64, String, u64)>,
    /// Échéance du prochain remplissage de la réserve.
    regarnir: Option<u64>,
    envoi: Option<Envoi>,
    demandes: demandes::Etat,
    /// Écritures du coffre demandées par les conversations : numéro ici, numéro chez elles.
    ecritures_conv: Vec<(u64, u64)>,
    /// Relectures du coffre demandées par l'app : numéro ici, demande.
    relectures: Vec<(u64, u64)>,
    /// Déblocages et départs demandés par l'app : numéro ici, demande.
    modifications: Vec<(u64, u64)>,
}

/// Début de pseudo sous la forme canonique du serveur : 3 à 48 caractères de son alphabet.
fn debut_valide(canon: &str) -> bool {
    let lettre = |c: u8| matches!(c, b'a'..=b'h' | b'j'..=b'l' | b'n'..=b'z' | b'2'..=b'9');
    (3..=48).contains(&canon.len()) && canon.bytes().all(lettre)
}

/// Identité exportée `e`, si elle est celle de l'`ik`.
fn importer(e: &[u8], ik: &Ik) -> Option<IdentiteCompte> {
    let x = IdentiteCompte::importer(e).ok()?;
    (x.certificat().ik() == ik).then_some(x)
}

impl Contacts {
    pub fn ouvrir(o: Ouverture) -> Self {
        let lu = |octets: Secret| {
            let mut v = serde_json::from_slice::<Value>(&octets).ok()?;
            let a = Appareil::de_json(&v);
            effacer_json(&mut v);
            a
        };
        let (jetons, jour_jetons) = o.jetons.and_then(lire_reserve).unwrap_or_default();
        Self {
            version: o.coffre.version(),
            coffre: o.coffre,
            appareil: o.appareil.and_then(lu).unwrap_or_default(),
            pseudo: o.pseudo,
            compte: o.compte,
            enregistrements: o.enregistrements,
            id: None,
            conversations: None,
            cle_serveur: None,
            jour: 0,
            inscription: None,
            mutations: VecDeque::new(),
            ecriture: None,
            numero: 0,
            ferme: false,
            hote: o.hote,
            jetons,
            jour_jetons,
            a_garder: false,
            fenetre: None,
            recherche: None,
            taches: VecDeque::new(),
            frappe: None,
            regarnir: None,
            envoi: None,
            demandes: demandes::Etat::default(),
            ecritures_conv: Vec::new(),
            relectures: Vec::new(),
            modifications: Vec::new(),
        }
    }

    /// Coffre privé tel qu'il a été lu ou écrit en dernier (contacts, bloqués, `bloque_par` :
    /// « Tu as été bloqué ») ; rien avant la première lecture. SECRET.
    pub fn prive(&self) -> Option<&Prive> {
        self.coffre.valeur()
    }

    /// Aucune demande vers un compte qui nous a bloqués, ni vers un compte bloqué d'ici.
    fn interdit(c: &Prive, ik: &Ik) -> Result<(), Erreur> {
        if c.bloque_par.contains(ik) {
            Err(Erreur::BloquePar)
        } else if c.bloques.contains(ik) {
            Err(Erreur::Bloque)
        } else {
            Ok(())
        }
    }

    /// Conversations du compte, une fois l'inscription faite.
    pub fn conversations(&self) -> Option<&Conversations> {
        self.conversations.as_ref()
    }

    /// Identité d'appareil : chez les conversations une fois ouvertes, sinon ici (inscription en
    /// cours).
    fn moi(&self) -> Option<&IdentiteCompte> {
        let m = self.conversations.as_ref();
        m.map(Conversations::identite).or(self.id.as_ref())
    }

    /// Code de sécurité avec un contact (60 chiffres), le même des deux côtés.
    pub fn code_securite(&self, ik: &Ik) -> Result<String, Erreur> {
        let nous = self.mon_ik()?;
        if nous == *ik {
            return Err(Erreur::MemeCompte);
        }
        Ok(code_securite(&nous, ik))
    }

    /// Dernier jour du serveur connu (0 : aucun).
    pub fn jour(&self) -> u32 {
        self.jour
    }

    /// Invitation QR du compte (« shg1: », SECRET : elle porte le secret du QR).
    pub fn mon_qr(&self) -> Result<Zeroizing<String>, Erreur> {
        let c = self.prive().ok_or(Erreur::IdentiteAbsente)?;
        let (Some(g), Some(s), Some(qr)) =
            (&c.premiere.identite, &c.premiere.boite, &c.premiere.qr)
        else {
            return Err(Erreur::IdentiteAbsente);
        };
        let cle = CleIdentite::depuis_graine(g);
        Ok(Zeroizing::new(invitation_qr(&cle, &boite_demandes(s), qr)))
    }

    pub fn traiter(&mut self, cx: &Cx, e: Evenement) -> Vec<Action> {
        let mut out = Vec::new();
        match e {
            Evenement::Inscrire {
                demande,
                niveau,
                code,
            } => self.inscrire(cx, demande, niveau, code, &mut out),
            Evenement::Chercher {
                demande,
                pseudo,
                code,
            } => {
                let code = code.filter(|c| !c.is_empty());
                self.file(cx, demande, Tache::Chercher { pseudo, code }, &mut out);
            }
            Evenement::Suggerer { demande, debut } => self.suggerer(cx, demande, &debut, &mut out),
            Evenement::ChercherQr { demande, texte } => match lire_invitation_qr(&texte) {
                Err(_) if self.ferme => out.push(Action::Trouve {
                    demande,
                    resultat: Err(Erreur::Ferme),
                }),
                Ok(q) => {
                    let tache = Tache::Qr {
                        ik: q.ik,
                        boite: q.boite,
                        secret: Zeroizing::new(q.secret),
                    };
                    self.file(cx, demande, tache, &mut out);
                }
                Err(e) => out.push(Action::Trouve {
                    demande,
                    resultat: Err(Erreur::Moteur(e)),
                }),
            },
            Evenement::Demander {
                demande,
                a,
                message,
            } => {
                if let Err(e) = self.demander_contact(cx, demande, a, message, &mut out) {
                    let resultat = Err(e);
                    out.push(Action::Demandee { demande, resultat });
                }
            }
            Evenement::Relever { demande } => self.relever(cx, demande, &mut out),
            Evenement::Accepter { demande, n } => {
                self.trancher(cx, Some(demande), n, demandes::Choix::Accepter, &mut out)
            }
            Evenement::Refuser { demande, n } => {
                self.trancher(cx, Some(demande), n, demandes::Choix::Refuser, &mut out)
            }
            Evenement::Bloquer { demande, n } => {
                self.trancher(cx, Some(demande), n, demandes::Choix::Bloquer, &mut out)
            }
            Evenement::Heure => {
                if let Some((demande, canon, _)) = self.frappe.take_if(|f| f.2 <= cx.t) {
                    self.file(cx, demande, Tache::Suggerer(canon), &mut out);
                }
                if self.regarnir.take_if(|a| *a <= cx.t).is_some() {
                    self.file(cx, 0, Tache::Reserve, &mut out);
                }
            }
            Evenement::Reponse { requete, reponse } => self.reponse(cx, requete, reponse, &mut out),
            Evenement::CoffreLu { requete, resultat } => {
                self.au_coffre(cx, coffres::Evenement::Lu { requete, resultat }, &mut out)
            }
            Evenement::CoffreEcrit { requete, resultat } => {
                let e = coffres::Evenement::Ecrit { requete, resultat };
                self.au_coffre(cx, e, &mut out)
            }
            Evenement::CoffreRetenu { rangement, ok } => {
                let e = coffres::Evenement::Retenu { rangement, ok };
                self.au_coffre(cx, e, &mut out)
            }
            Evenement::RelireCoffre { demande } => {
                self.numero += 1;
                self.relectures.push((self.numero, demande));
                let e = coffres::Evenement::Relire {
                    demande: self.numero,
                };
                self.au_coffre(cx, e, &mut out);
            }
            Evenement::Debloquer { demande, ik } => {
                self.modifier(cx, demande, Ecriture::Deblocage { ik }, &mut out)
            }
            Evenement::Quitter { demande, ik } => {
                self.modifier(cx, demande, Ecriture::Depart { ik }, &mut out)
            }
            Evenement::MasquerVu { demande, oui } => {
                self.modifier(cx, demande, Ecriture::VuMasque(oui), &mut out)
            }
            Evenement::AppareilRange { ecriture, ok } => {
                self.appareil_range(cx, ecriture, ok, &mut out)
            }
            Evenement::JetonsRanges { ecriture, ok } => {
                self.jetons_ranges(cx, ecriture, ok, &mut out)
            }
            Evenement::Conversations(e) => {
                use conversations::Evenement as C;
                let tenu_ici = matches!(
                    e,
                    C::CoffreEcrit { .. }
                        | C::CoffreChange { .. }
                        | C::Jeton { .. }
                        | C::BloquerDemande { .. }
                        | C::BlocagesRanges { .. }
                        | C::Creer { .. }
                        | C::Rejoindre { .. }
                        | C::DemandeDeposee { .. }
                        | C::Remplacee { .. }
                );
                let relire = matches!(e, C::PremierPlan) && self.conversations.is_some();
                if !tenu_ici {
                    self.vers_conversations(cx, e, &mut out);
                }
                if relire {
                    self.numero += 1;
                    let e = coffres::Evenement::Relire {
                        demande: self.numero,
                    };
                    self.au_coffre(cx, e, &mut out);
                }
            }
            Evenement::Fermer => {
                self.ferme = true;
                self.rater_envoi(Erreur::Ferme, &mut out);
                self.vers_conversations(cx, conversations::Evenement::Fermer, &mut out);
                self.conversations = None;
                self.id = None;
                self.rater(Erreur::Ferme, &mut out);
                self.fermer_recherches(cx, &mut out);
                self.fermer_demandes(&mut out);
                self.au_coffre(cx, coffres::Evenement::Fermer, &mut out);
            }
        }
        out
    }

    fn vers_conversations(&mut self, cx: &Cx, e: conversations::Evenement, out: &mut Vec<Action>) {
        if let Some(m) = &mut self.conversations {
            let actions = m.traiter(cx, e);
            self.des_conversations(cx, actions, out);
        }
    }

    /// Actions des conversations rendues à l'app ; `blocages` passe par l'enregistrement de
    /// l'appareil, tenu ici ; le jeton d'une création vient de la réserve ; leurs écritures du
    /// coffre se font ici, après le reste du lot.
    fn des_conversations(
        &mut self,
        cx: &Cx,
        actions: Vec<conversations::Action>,
        out: &mut Vec<Action>,
    ) {
        let mut ecritures = Vec::new();
        for a in actions {
            match a {
                conversations::Action::Jeton { demande } => {
                    self.file(cx, demande, Tache::Jeton, out);
                }
                conversations::Action::DeposerDemande { demande } if demande >= INTERNE => {
                    if let Some(e) = self.envoi.as_ref().filter(|e| e.interne == demande) {
                        let tache = Tache::Depot {
                            boite: e.a.fiche.boite,
                            demande: e.scellee.clone(),
                        };
                        self.file(cx, demande, tache, out);
                    }
                }
                conversations::Action::Reponse { demande, resultat } => {
                    // Jeton refusé à la création de la boîte : la réserve est jetée.
                    if resultat == Err(conversations::Erreur::Jeton) {
                        self.jeter(Sorte::Demande);
                    }
                    if demande < INTERNE {
                        let a = conversations::Action::Reponse { demande, resultat };
                        out.push(Action::Conversations(a));
                    } else if let Some(e) = self.envoi.take_if(|e| e.interne == demande) {
                        out.push(Action::Demandee {
                            demande: e.demande,
                            resultat: resultat.map(|_| ()).map_err(Erreur::Conversations),
                        });
                    } else {
                        let r = resultat.map(|_| ()).map_err(Erreur::Conversations);
                        self.rejointe(cx, demande, r, out);
                    }
                }
                conversations::Action::Blocages { ecriture, blocages } => {
                    let m = Mutation::Blocages(blocages);
                    self.ranger(m, Suite::Blocages(ecriture), out);
                }
                conversations::Action::Coffre { ecriture, quoi } => {
                    ecritures.push((ecriture, quoi));
                }
                a => out.push(Action::Conversations(a)),
            }
        }
        for (ecriture, quoi) in ecritures {
            self.numero += 1;
            self.ecritures_conv.push((self.numero, ecriture));
            let quoi = Ecriture::Conversations(quoi, self.jour);
            self.ecrire(cx, self.numero, quoi, out);
        }
    }

    // ------------------------------------------------------------ coffre privé

    /// Événement donné au coffre : ses actions vont à l'app, ses fins sont traitées ici.
    fn au_coffre(&mut self, cx: &Cx, e: coffres::Evenement<Prive>, out: &mut Vec<Action>) {
        for a in self.coffre.traiter(e) {
            match a {
                coffres::Action::Fait { demande, resultat } => {
                    let r = resultat.map_err(|e| match e {
                        ErreurEcriture::Ferme => Erreur::Ferme,
                        e => Erreur::Coffre(e),
                    });
                    self.coffre_fait(cx, demande, r, out)
                }
                a => out.push(Action::Coffre(a)),
            }
        }
    }

    /// Écriture `n` du coffre ; celui qui l'attend est déjà noté (elle peut finir aussitôt).
    fn ecrire(&mut self, cx: &Cx, n: u64, quoi: Ecriture, out: &mut Vec<Action>) {
        let e = coffres::Evenement::Ecrire {
            demande: n,
            modification: Box::new(move |p| quoi.appliquer(p)),
        };
        self.au_coffre(cx, e, out);
    }

    /// Écriture du coffre demandée par l'app.
    fn modifier(&mut self, cx: &Cx, demande: u64, quoi: Ecriture, out: &mut Vec<Action>) {
        self.numero += 1;
        self.modifications.push((self.numero, demande));
        self.ecrire(cx, self.numero, quoi, out);
    }

    /// Fin de la lecture ou de l'écriture `n` : les conversations suivent le coffre s'il a
    /// changé, ici ou ailleurs ; puis la suite de ce qui l'attendait.
    fn coffre_fait(&mut self, cx: &Cx, n: u64, r: Result<(), Erreur>, out: &mut Vec<Action>) {
        if self.version != self.coffre.version() {
            self.version = self.coffre.version();
            if let Some(coffre) = self.prive().map(conversations_de) {
                let e = conversations::Evenement::CoffreChange { coffre };
                self.vers_conversations(cx, e, out);
            }
        }
        if let Some(i) = self.ecritures_conv.iter().position(|x| x.0 == n) {
            let (_, ecriture) = self.ecritures_conv.remove(i);
            let ok = r.is_ok();
            let e = conversations::Evenement::CoffreEcrit { ecriture, ok };
            return self.vers_conversations(cx, e, out);
        }
        if let Some(i) = self.relectures.iter().position(|x| x.0 == n) {
            let (_, demande) = self.relectures.remove(i);
            return out.push(Action::CoffreRelu {
                demande,
                resultat: r,
            });
        }
        if let Some(i) = self.modifications.iter().position(|x| x.0 == n) {
            let (_, demande) = self.modifications.remove(i);
            return out.push(Action::CoffreModifie {
                demande,
                resultat: r,
            });
        }
        if self.releve_relue(cx, n, &r, out) {
            return;
        }
        let attendue = |i: &&mut Inscription| matches!(i.etape, Etape::Coffre(x) if x == n);
        let Some(i) = self.inscription.as_mut().filter(attendue) else {
            return self.coffre_decision(cx, n, r, out);
        };
        i.etape = Etape::Appareil;
        let puis = i.puis;
        match r {
            Ok(()) => self.suite(cx, puis, out),
            Err(e) => self.rater(e, out),
        }
    }

    // ------------------------------------------------------------ enregistrement de l'appareil

    fn ranger(&mut self, m: Mutation, suite: Suite, out: &mut Vec<Action>) {
        self.mutations.push_back((m, suite));
        self.ranger_suivante(out);
    }

    fn ranger_suivante(&mut self, out: &mut Vec<Action>) {
        if self.ecriture.is_some() {
            return;
        }
        let Some((m, suite)) = self.mutations.pop_front() else {
            return;
        };
        let mut a = self.appareil.clone();
        match m {
            Mutation::Garder(identite, kps) => {
                a.identite = Some(identite);
                a.publies = kps.clone();
                a.kps = kps;
                a.decisions = 0;
            }
            Mutation::KpsPublies => a.kps = Vec::new(),
            Mutation::Blocages(l) => a.blocages = l,
            Mutation::Decision {
                empreinte,
                identite,
                neufs,
            } => {
                a.vues.push(empreinte.to_vec());
                a.decisions += 1;
                if identite.is_some() {
                    a.identite = identite;
                }
                if let Some(n) = neufs {
                    a.kps = n.clone();
                    a.publies = n;
                    a.decisions = 0;
                }
            }
        }
        let mut v = a.en_json();
        let octets = Zeroizing::new(v.to_string().into_bytes());
        effacer_json(&mut v);
        self.numero += 1;
        self.ecriture = Some((self.numero, a, suite));
        out.push(Action::Appareil {
            ecriture: self.numero,
            octets,
        });
    }

    fn appareil_range(&mut self, cx: &Cx, ecriture: u64, ok: bool, out: &mut Vec<Action>) {
        let Some((_, a, suite)) = self.ecriture.take_if(|x| x.0 == ecriture) else {
            return;
        };
        if ok {
            self.appareil = a;
        }
        match suite {
            Suite::Blocages(ecriture) => {
                let e = conversations::Evenement::BlocagesRanges { ecriture, ok };
                self.vers_conversations(cx, e, out);
            }
            Suite::Inscription if ok => self.publier(cx, out),
            Suite::Inscription => self.rater(Erreur::Rangement, out),
            Suite::Decision => self.decision_rangee(cx, ok, out),
            Suite::KpsDecision => self.apres_publication(cx, out),
        }
        self.ranger_suivante(out);
    }

    // ------------------------------------------------------------ inscription

    fn rater(&mut self, e: Erreur, out: &mut Vec<Action>) {
        match self.inscription.take() {
            Some(i) if i.pour_envoi => self.rater_envoi(e, out),
            Some(i) => out.push(Action::Reponse {
                demande: i.demande,
                resultat: Err(e),
            }),
            None => {}
        }
    }

    fn rater_envoi(&mut self, e: Erreur, out: &mut Vec<Action>) {
        if let Some(x) = self.envoi.take() {
            out.push(Action::Demandee {
                demande: x.demande,
                resultat: Err(e),
            });
        }
    }

    /// Le résultat d'une étape : l'erreur arrête l'inscription.
    fn etape(&mut self, r: Result<(), Erreur>, out: &mut Vec<Action>) {
        if let Err(e) = r {
            self.rater(e, out);
        }
    }

    /// Lecture ou écriture du coffre `n` attendue par l'inscription, et sa suite.
    fn attendre_coffre(&mut self, puis: Puis) -> u64 {
        self.numero += 1;
        if let Some(i) = &mut self.inscription {
            i.etape = Etape::Coffre(self.numero);
            i.puis = puis;
        }
        self.numero
    }

    fn ecrire_coffre(&mut self, cx: &Cx, quoi: Ecriture, puis: Puis, out: &mut Vec<Action>) {
        let n = self.attendre_coffre(puis);
        self.ecrire(cx, n, quoi, out);
    }

    fn demander(&mut self, quoi: Requete, out: &mut Vec<Action>) -> u64 {
        self.numero += 1;
        out.push(Action::Requete {
            requete: self.numero,
            quoi,
        });
        self.numero
    }

    fn inscrire(
        &mut self,
        cx: &Cx,
        demande: u64,
        niveau: Niveau,
        code: Option<String>,
        out: &mut Vec<Action>,
    ) {
        let quatre = |c: &String| c.len() == 4 && c.bytes().all(|b| b.is_ascii_digit());
        let code_valide = match niveau {
            Niveau::Code => code.as_ref().is_some_and(quatre),
            _ => code.is_none(),
        };
        let refus = match () {
            () if self.ferme => Some(Erreur::Ferme),
            () if self.inscription.is_some() || self.envoi.is_some() => Some(Erreur::EnCours),
            () if !code_valide => Some(Erreur::CodeInvalide),
            () => None,
        };
        if let Some(e) = refus {
            return out.push(Action::Reponse {
                demande,
                resultat: Err(e),
            });
        }
        let auj = u32::try_from(cx.maintenant / JOUR_MS).unwrap_or(u32::MAX);
        self.inscription = Some(Inscription {
            demande,
            niveau,
            code,
            auj,
            etape: Etape::Appareil,
            puis: Puis::Trousseau,
            neuve: None,
            pour_envoi: false,
        });
        if self.prive().is_some() {
            return self.suite(cx, Puis::Debut, out);
        }
        let n = self.attendre_coffre(Puis::Debut);
        self.au_coffre(cx, coffres::Evenement::Relire { demande: n }, out);
    }

    /// Identité, boîte et secret du QR tirés s'ils manquent, écrits avec le niveau et le code.
    fn debut(&mut self, cx: &Cx, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let (Some(i), Some(c)) = (&self.inscription, self.prive()) else {
            return Ok(());
        };
        let (niveau, code) = (i.niveau, i.code.clone());
        let complet =
            c.premiere.identite.is_some() && c.premiere.boite.is_some() && c.premiere.qr.is_some();
        if complet && c.premiere.niveau == Some(niveau) && c.premiere.code == code {
            return self.trousseau(cx, out);
        }
        let neuf = || -> Result<Neuf, Error> {
            let mut qr = Zeroizing::new([0; 16]);
            *qr = nouvel_id()?;
            Ok(Neuf {
                identite: graine_identite_neuve()?,
                // 32 octets du générateur du système, comme une graine.
                boite: graine_identite_neuve()?,
                qr,
            })
        };
        let neuf = (!complet).then(neuf).transpose().map_err(Erreur::Moteur)?;
        let quoi = Ecriture::Inscription { neuf, niveau, code };
        self.ecrire_coffre(cx, quoi, Puis::Trousseau, out);
        Ok(())
    }

    fn suite(&mut self, cx: &Cx, puis: Puis, out: &mut Vec<Action>) {
        let r = match puis {
            Puis::Debut => self.debut(cx, out),
            Puis::Envoi => self.entree_du_jour(cx, out),
            Puis::Trousseau => self.trousseau(cx, out),
            Puis::Entree => self.entree(out),
            Puis::Identite => self.identite(cx, out),
            Puis::Garder => self.garder(out),
        };
        self.etape(r, out);
    }

    /// Graine d'identité, `s_boite` et trousseau du coffre (présents depuis l'étape 1).
    fn secrets(&self) -> Result<(CleIdentite, &[u8; 32], Trousseau), Erreur> {
        let c = self.prive().ok_or(Erreur::IdentiteAbsente)?;
        let (Some(g), Some(s), Some(t)) = (
            &c.premiere.identite,
            &c.premiere.boite,
            &c.premiere.demandes,
        ) else {
            return Err(Erreur::IdentiteAbsente);
        };
        let t = Trousseau::importer(t).map_err(Erreur::Moteur)?;
        Ok((CleIdentite::depuis_graine(g), s, t))
    }

    /// Trousseau tourné au jour de l'appareil (neuf s'il manque), gardé avant toute publication.
    fn trousseau(&mut self, cx: &Cx, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let Some(auj) = self.inscription.as_ref().map(|i| i.auj) else {
            return Ok(());
        };
        let alea = graine_identite_neuve().map_err(Erreur::Moteur)?;
        let avant = self.prive().and_then(|c| c.premiere.demandes.clone());
        let t = match &avant {
            None => Trousseau::nouveau(&alea, auj),
            Some(c) => {
                let mut t = Trousseau::importer(c).map_err(Erreur::Moteur)?;
                t.tourner(&alea, auj);
                t
            }
        };
        let apres = t.exporter();
        if avant.as_ref() == Some(&apres) {
            return self.entree(out);
        }
        let quoi = Ecriture::Trousseau { avant, apres };
        self.ecrire_coffre(cx, quoi, Puis::Entree, out);
        Ok(())
    }

    fn entree(&mut self, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let (cle, s_boite, t) = self.secrets()?;
        let k = t.cle_certifiee(&cle).map_err(Erreur::Moteur)?;
        let Some(i) = &self.inscription else {
            return Ok(());
        };
        let quoi = annuaire::ecrire_entree(&annuaire::Ecriture {
            pseudo: &self.pseudo,
            ik: &cle.ik(),
            cle_demandes: &k.cle,
            jour_cle: k.jour,
            cert_cle: &k.cert,
            s_boite,
            niveau: i.niveau,
            code: i.code.as_deref(),
        });
        let requete = self.demander(quoi, out);
        if let Some(i) = &mut self.inscription {
            i.etape = Etape::Entree(requete);
        }
        Ok(())
    }

    fn reponse(&mut self, cx: &Cx, requete: u64, r: Option<Recue>, out: &mut Vec<Action>) {
        let attendue = |i: &Inscription| matches!(i.etape, Etape::Entree(n) | Etape::Cle(n, ..) | Etape::Kps(n) if n == requete);
        let Some(i) = self.inscription.as_mut().filter(|i| attendue(i)) else {
            if self.reponse_demandes(cx, requete, r.as_ref(), out) {
                return;
            }
            return self.reponse_recherche(cx, requete, r, out);
        };
        let etape = std::mem::replace(&mut i.etape, Etape::Appareil);
        let Some(r) = r else {
            return self.rater(Erreur::Reseau, out);
        };
        let r = ReponseHttp {
            statut: r.statut,
            date_ms: r.date_ms,
            corps: &r.corps,
        };
        let suite = match etape {
            Etape::Entree(_) => annuaire::lire_entree(&r)
                .map_err(Erreur::Annuaire)
                .and_then(|(entree, jour)| self.entree_ecrite(cx, entree, jour, out)),
            Etape::Cle(_, entree, jour) => annuaire::lire_cle_annuaire(&r)
                .map_err(Erreur::Annuaire)
                .and_then(|cle| {
                    self.cle_serveur = Some(cle);
                    self.entree_ecrite(cx, entree, jour, out)
                }),
            Etape::Kps(_) => annuaire::lire_rien(&r).map_err(Erreur::Annuaire).map(|()| {
                self.ranger(Mutation::KpsPublies, Suite::Inscription, out);
            }),
            _ => Ok(()),
        };
        self.etape(suite, out);
    }

    /// Entrée rendue par le serveur : vérifiée (clé de l'annuaire, même `ik`, même pseudo), puis
    /// gardée au coffre avec le trousseau marqué publié.
    fn entree_ecrite(
        &mut self,
        cx: &Cx,
        entree: Vec<u8>,
        jour: u32,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        let Some(cle_serveur) = self.cle_serveur else {
            let requete = self.demander(annuaire::cle_annuaire(), out);
            if let Some(i) = &mut self.inscription {
                i.etape = Etape::Cle(requete, entree, jour);
            }
            return Ok(());
        };
        let invalide = Erreur::Annuaire(annuaire::Erreur::ReponseInvalide);
        let (cle, _, mut t) = self.secrets()?;
        let e = lire_entree_signee(&entree, &cle_serveur).map_err(|_| invalide.clone())?;
        if e.ik != cle.ik() || e.pseudo != self.pseudo {
            return Err(invalide);
        }
        self.jour = jour;
        let Some(auj) = self.inscription.as_ref().map(|i| i.auj) else {
            return Ok(());
        };
        // Clé acceptée : notée publiée (ses anciennes seront effacées 31 jours plus tard).
        let trousseau = t.a_publier().then(|| {
            let avant = t.exporter();
            t.publiee(auj);
            (avant, t.exporter())
        });
        let gardee = self.prive().and_then(|c| c.premiere.entree.as_ref());
        if trousseau.is_none() && gardee == Some(&entree) {
            return self.identite(cx, out);
        }
        let quoi = Ecriture::Entree { entree, trousseau };
        self.ecrire_coffre(cx, quoi, Puis::Identite, out);
        Ok(())
    }

    /// Identité d'appareil : gardée ici, sinon celle du coffre, sinon neuve (au coffre d'abord).
    fn identite(&mut self, cx: &Cx, out: &mut Vec<Action>) -> Result<(), Erreur> {
        if self.inscription.as_ref().is_some_and(|i| i.pour_envoi) {
            self.inscription = None;
            self.prendre_kp(cx, out);
            return Ok(());
        }
        if self.moi().is_some() {
            return self.publier_gardes(cx, out);
        }
        let (cle, ..) = self.secrets()?;
        let ik = cle.ik();
        let gardee = self
            .appareil
            .identite
            .as_ref()
            .and_then(|e| importer(e, &ik));
        if let Some(x) = gardee {
            self.id = Some(x);
            return self.publier_gardes(cx, out);
        }
        let du_coffre = self.prive().and_then(|c| c.premiere.appareil.as_ref());
        let du_coffre = du_coffre.and_then(|e| importer(e, &ik));
        let neuve = du_coffre.is_none();
        let x = match du_coffre {
            Some(x) => x,
            None => IdentiteCompte::nouvelle(&cle, self.jour).map_err(Erreur::Moteur)?,
        };
        let identite = x.exporter().map_err(Erreur::Moteur)?;
        if let Some(i) = &mut self.inscription {
            i.neuve = Some(x);
        }
        if neuve {
            self.ecrire_coffre(cx, Ecriture::Appareil { identite }, Puis::Garder, out);
            return Ok(());
        }
        self.garder(out)
    }

    /// Identité neuve ou reprise du coffre : gardée avec 20 KeyPackages neufs, avant leur
    /// publication.
    fn garder(&mut self, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let Some(x) = self.inscription.as_mut().and_then(|i| i.neuve.take()) else {
            return Ok(());
        };
        let mut kps = vec![key_package_compte(&x).map_err(Erreur::Moteur)?];
        for _ in 0..KP_ORDINAIRES {
            kps.push(key_package_compte_ordinaire(&x).map_err(Erreur::Moteur)?);
        }
        let identite = x.exporter().map_err(Erreur::Moteur)?;
        if let Some(i) = &mut self.inscription {
            i.neuve = Some(x);
        }
        self.ranger(Mutation::Garder(identite, kps), Suite::Inscription, out);
        Ok(())
    }

    /// Après une écriture de l'enregistrement de l'appareil : identité gardée, ou KeyPackages
    /// publiés oubliés.
    fn publier(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let Some(i) = &mut self.inscription else {
            return;
        };
        if let Some(x) = i.neuve.take() {
            self.id = Some(x);
        }
        let r = self.publier_gardes(cx, out);
        self.etape(r, out);
    }

    /// KeyPackages gardés pas encore publiés : publiés tels quels ; puis les conversations.
    fn publier_gardes(&mut self, cx: &Cx, out: &mut Vec<Action>) -> Result<(), Erreur> {
        if self.appareil.kps.is_empty() {
            return self.ouvrir_conversations(cx, out);
        }
        let quoi = annuaire::poser_key_packages(&self.appareil.kps, 0);
        let requete = self.demander(quoi, out);
        if let Some(i) = &mut self.inscription {
            i.etape = Etape::Kps(requete);
        }
        Ok(())
    }

    fn ouvrir_conversations(&mut self, cx: &Cx, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let Some(demande) = self.inscription.as_ref().map(|i| i.demande) else {
            return Ok(());
        };
        if self.conversations.is_none() {
            // Une seule poignée de l'identité : elle passe aux conversations ([`Self::moi`]).
            let Some(identite) = self.id.take() else {
                return Err(Erreur::IdentiteAbsente);
            };
            let o = conversations::Ouverture {
                identite,
                pseudo: self.pseudo.clone(),
                compte: self.compte.clone(),
                enregistrements: std::mem::take(&mut self.enregistrements),
                coffre: self.prive().map(conversations_de).unwrap_or_default(),
                blocages: self.appareil.blocages.clone(),
            };
            let (m, actions) = Conversations::ouvrir(cx, o).map_err(Erreur::Conversations)?;
            self.conversations = Some(m);
            self.des_conversations(cx, actions, out);
        }
        self.inscription = None;
        out.push(Action::Reponse {
            demande,
            resultat: Ok(()),
        });
        self.file(cx, 0, Tache::Reserve, out);
        Ok(())
    }

    // ------------------------------------------------------------ jetons et recherches

    fn reserve(&mut self, s: Sorte) -> &mut Vec<Vec<u8>> {
        &mut self.jetons[usize::from(s == Sorte::Demande)]
    }

    /// Réserve d'une sorte jetée ; la réserve gardée suit à la prochaine écriture.
    fn jeter(&mut self, s: Sorte) {
        self.a_garder |= !self.reserve(s).is_empty();
        self.reserve(s).clear();
    }

    /// Réserve gardée à la place de la précédente ; la tâche en cours attend la réponse.
    fn garder_jetons(&mut self, jeton: Option<Vec<u8>>, out: &mut Vec<Action>) {
        let b64 = |l: &Vec<Vec<u8>>| l.iter().map(|j| b64u(j)).collect::<Vec<_>>();
        let [r, d] = &self.jetons;
        let v = json!({ "jour": self.jour_jetons, "recherche": b64(r), "demande": b64(d) });
        self.numero += 1;
        self.a_garder = false;
        out.push(Action::Jetons {
            ecriture: self.numero,
            octets: Zeroizing::new(v.to_string().into_bytes()),
        });
        if let Some(x) = &mut self.recherche {
            x.attente = Attente::Range(self.numero, jeton);
        }
    }

    fn jetons_ranges(&mut self, cx: &Cx, ecriture: u64, ok: bool, out: &mut Vec<Action>) {
        let attendue =
            |x: &&mut Recherche| matches!(x.attente, Attente::Range(n, _) if n == ecriture);
        let Some(x) = self.recherche.as_mut().filter(attendue) else {
            return;
        };
        let Attente::Range(_, jeton) = std::mem::replace(&mut x.attente, Attente::Rien) else {
            return;
        };
        match jeton {
            None => self.finir(cx, Ok(Issue::Rien), out),
            Some(jeton) if ok => self.presenter(cx, jeton, out),
            // Pas retiré de la réserve gardée : jamais présenté.
            Some(_) => self.finir(cx, Err(Erreur::Rangement), out),
        }
    }

    fn suggerer(&mut self, cx: &Cx, demande: u64, debut: &str, out: &mut Vec<Action>) {
        if self.ferme {
            let resultat = Err(Erreur::Ferme);
            return out.push(Action::Suggestions { demande, resultat });
        }
        if let Some((demande, ..)) = self.frappe.take() {
            let resultat = Ok(None);
            out.push(Action::Suggestions { demande, resultat });
        }
        let canon = cle_unicite(debut);
        if !debut_valide(&canon) {
            let resultat = Ok(Some(Vec::new()));
            return out.push(Action::Suggestions { demande, resultat });
        }
        let a = cx.t + ATTENTE_MS;
        self.frappe = Some((demande, canon, a));
        out.push(Action::Reveiller { a });
    }

    fn file(&mut self, cx: &Cx, demande: u64, tache: Tache, out: &mut Vec<Action>) {
        if self.ferme {
            return self.rendre(cx, demande, &tache, Err(Erreur::Ferme), out);
        }
        self.taches.push_back((demande, tache));
        self.suivante(cx, out);
    }

    fn suivante(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        if self.recherche.is_some() {
            return;
        }
        let Some((demande, tache)) = self.taches.pop_front() else {
            return;
        };
        self.recherche = Some(Recherche {
            demande,
            tache,
            attente: Attente::Rien,
            rouverte: false,
        });
        self.avancer(cx, out);
    }

    fn attendre(
        &mut self,
        quoi: Requete,
        attente: impl FnOnce(u64) -> Attente,
        out: &mut Vec<Action>,
    ) {
        let n = self.demander(quoi, out);
        if let Some(r) = &mut self.recherche {
            r.attente = attente(n);
        }
    }

    /// La tâche en cours, avec ce qui est là : la fenêtre, sinon un jeton, sinon un lot de jetons
    /// demandé d'abord.
    fn avancer(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let Some(sorte) = self.recherche.as_ref().map(|r| r.tache.sorte()) else {
            return;
        };
        if sorte == Sorte::Recherche
            && let (Some(f), Some(r)) = (self.fenetre, &self.recherche)
        {
            let quoi = match &r.tache {
                Tache::Chercher { pseudo, code } => {
                    annuaire::rechercher(pseudo, code.as_deref(), &f)
                }
                Tache::Suggerer(canon) => annuaire::suggerer(canon, &f),
                _ => return,
            };
            return self.attendre(quoi, Attente::Requete, out);
        }
        // Jetons d'un jour passé, au jour du serveur (il n'accepte que les clés du jour et de la
        // veille) : l'horloge de l'appareil n'est pas crue.
        if self.jour_jetons < self.jour {
            self.jeter(Sorte::Recherche);
            self.jeter(Sorte::Demande);
        }
        let pleine = (0..2).all(|i| self.jetons[i].len() >= PLEIN[i]);
        match self.recherche.as_ref().map(|r| &r.tache) {
            Some(Tache::Reserve) if !pleine => return self.remplir(out),
            Some(Tache::Reserve) if self.a_garder => return self.garder_jetons(None, out),
            Some(Tache::Reserve) => return self.finir(cx, Ok(Issue::Rien), out),
            _ => {}
        }
        // Réserve vide : repli, des jetons émis juste avant la dépense.
        if self.reserve(sorte).is_empty() {
            return self.remplir(out);
        }
        let jeton = self.reserve(sorte).remove(0);
        if self.regarnir.is_none() {
            let a = cx.t + REGARNIR_MS + u64::from(cx.alea) * 4;
            self.regarnir = Some(a);
            out.push(Action::Reveiller { a });
        }
        // Retiré de la réserve gardée avant d'être présenté : jamais présenté deux fois.
        self.garder_jetons(Some(jeton), out);
    }

    fn presenter(&mut self, cx: &Cx, jeton: Vec<u8>, out: &mut Vec<Action>) {
        match self.recherche.as_ref().map(|r| &r.tache) {
            Some(Tache::Qr { boite, .. }) => {
                let quoi = annuaire::cle_par_boite(boite, &jeton);
                self.attendre(quoi, Attente::Requete, out);
            }
            Some(Tache::Kp { boite, .. }) => {
                let quoi = annuaire::cle_par_boite(boite, &jeton);
                self.attendre(quoi, Attente::Requete, out);
            }
            Some(Tache::Depot { boite, demande }) => {
                let quoi = annuaire::deposer(boite, demande, &jeton);
                self.attendre(quoi, Attente::Requete, out);
            }
            Some(Tache::Jeton) => self.finir(cx, Ok(Issue::Jeton(jeton)), out),
            _ => self.attendre(annuaire::ouvrir_fenetre(&jeton), Attente::Fenetre, out),
        }
    }

    /// Réserve regarnie jusqu'à [`PLEIN`], les deux sortes d'un coup, sous les clés du jour du
    /// serveur signées par la clé de l'annuaire.
    fn remplir(&mut self, out: &mut Vec<Action>) {
        match self.cle_serveur {
            None => self.attendre(annuaire::cle_annuaire(), Attente::Cle, out),
            Some(_) => self.attendre(annuaire::cles_jetons(), Attente::ClesJetons, out),
        }
    }

    fn reponse_recherche(
        &mut self,
        cx: &Cx,
        requete: u64,
        r: Option<Recue>,
        out: &mut Vec<Action>,
    ) {
        let attendue = |x: &Recherche| match x.attente {
            Attente::Rien => false,
            Attente::Cle(n)
            | Attente::ClesJetons(n)
            | Attente::Emission(n, _)
            | Attente::Fenetre(n)
            | Attente::Requete(n) => n == requete,
            Attente::Range(..) => false,
        };
        let Some(x) = self.recherche.as_mut().filter(|x| attendue(x)) else {
            return;
        };
        let attente = std::mem::replace(&mut x.attente, Attente::Rien);
        let (sorte, rouverte) = (x.tache.sorte(), x.rouverte);
        let dans_fenetre = sorte == Sorte::Recherche && matches!(attente, Attente::Requete(_));
        let suite = match &r {
            None => Err(Erreur::Reseau),
            Some(r) => {
                let r = ReponseHttp {
                    statut: r.statut,
                    date_ms: r.date_ms,
                    corps: &r.corps,
                };
                self.recue(cx, attente, &r, out)
            }
        };
        let Err(e) = suite else {
            return;
        };
        let code = match &e {
            Erreur::Annuaire(annuaire::Erreur::Serveur { code, .. }) => code.as_str(),
            _ => "",
        };
        // Jeton refusé (périmé) : la réserve est jetée.
        if code == "jeton" {
            self.jeter(sorte);
        }
        if dans_fenetre {
            self.fenetre = None;
            // Échue ou épuisée : une autre, une seule fois.
            if code == "fenetre" && !rouverte {
                if let Some(x) = &mut self.recherche {
                    x.rouverte = true;
                }
                return self.avancer(cx, out);
            }
        }
        self.finir(cx, Err(e), out);
    }

    fn recue(
        &mut self,
        cx: &Cx,
        attente: Attente,
        r: &ReponseHttp,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        match attente {
            Attente::Rien | Attente::Range(..) => {}
            Attente::Cle(_) => {
                self.cle_serveur = Some(annuaire::lire_cle_annuaire(r).map_err(Erreur::Annuaire)?);
                self.remplir(out);
            }
            Attente::ClesJetons(_) => {
                let (emetteur, cles) = annuaire::lire_cles_jetons(r).map_err(Erreur::Annuaire)?;
                let cle_serveur = self.cle_serveur.ok_or(INVALIDE)?;
                // Émetteur épinglé à l'hôte du site (comme les jetons des offres).
                if emetteur != self.hote {
                    return Err(INVALIDE);
                }
                let auj = cles.iter().map(|c| c.jour).min().ok_or(INVALIDE)?;
                // Clés d'un autre jour que la réserve : elle est jetée, jamais mêlée.
                // Clés d'avant le jour déjà vu du serveur : leurs jetons seraient jetés aussitôt.
                if auj < self.jour {
                    return Err(INVALIDE);
                }
                if auj != self.jour_jetons {
                    self.jeter(Sorte::Recherche);
                    self.jeter(Sorte::Demande);
                    self.jour_jetons = auj;
                }
                let mut requetes = [Vec::new(), Vec::new()];
                let mut sortes = [(Vec::new(), Vec::new()), (Vec::new(), Vec::new())];
                for (i, s) in [Sorte::Recherche, Sorte::Demande].into_iter().enumerate() {
                    let n = PLEIN[i].saturating_sub(self.jetons[i].len());
                    if n == 0 {
                        continue;
                    }
                    let du_jour = |c: &&annuaire::CleJetons| c.sorte == s && c.jour == auj;
                    let c = cles.iter().find(du_jour).ok_or(INVALIDE)?;
                    verifier_cle_jetons(&cle_serveur, i as u8 + 1, c.jour, &c.spki, &c.sig)
                        .map_err(Erreur::Moteur)?;
                    for _ in 0..n {
                        let d = jetons::preparer(&c.spki, &emetteur).map_err(|_| Erreur::Jeton)?;
                        requetes[i].push(d.requete);
                        sortes[i].1.push(d.etat);
                    }
                    sortes[i].0 = c.spki.clone();
                }
                let quoi = annuaire::emettre_jetons(&requetes[0], &requetes[1]);
                let lot = Lot { emetteur, sortes };
                self.attendre(quoi, |n| Attente::Emission(n, lot), out);
            }
            Attente::Emission(_, lot) => {
                let [r0, r1] = &lot.sortes;
                let (s0, s1) =
                    annuaire::lire_jetons(r, r0.1.len(), r1.1.len()).map_err(Erreur::Annuaire)?;
                let mut finis = [Vec::new(), Vec::new()];
                for (i, signatures) in [s0, s1].iter().enumerate() {
                    let (spki, etats) = &lot.sortes[i];
                    for (etat, sig) in etats.iter().zip(signatures) {
                        let j = jetons::finaliser(spki, &lot.emetteur, etat, sig);
                        finis[i].push(j.map_err(|_| Erreur::Jeton)?);
                    }
                }
                for (i, l) in finis.into_iter().enumerate() {
                    self.jetons[i].extend(l);
                }
                self.a_garder = true;
                self.avancer(cx, out);
            }
            Attente::Fenetre(_) => {
                self.fenetre = Some(annuaire::lire_fenetre(r).map_err(Erreur::Annuaire)?);
                self.avancer(cx, out);
            }
            Attente::Requete(_) => {
                let Some(x) = &self.recherche else {
                    return Ok(());
                };
                let fiche = |kp| annuaire::lire_fiche(r, kp).map_err(Erreur::Annuaire);
                let issue = match &x.tache {
                    Tache::Chercher { pseudo, .. } => {
                        Issue::Trouve(fiche(false)?.map(|fiche| Resultat {
                            fiche,
                            pseudo: Some(pseudo.clone()),
                            secret_qr: None,
                        }))
                    }
                    Tache::Suggerer(_) => {
                        Issue::Suggestions(annuaire::lire_suggestions(r).map_err(Erreur::Annuaire)?)
                    }
                    Tache::Qr { ik, boite, secret } => match fiche(true)? {
                        Some(f) if f.ik != *ik || f.boite != *boite => {
                            return Err(Erreur::IkDifferente);
                        }
                        f => Issue::Trouve(f.map(|fiche| Resultat {
                            fiche,
                            pseudo: None,
                            secret_qr: Some(secret.clone()),
                        })),
                    },
                    Tache::Kp { ik, .. } => match fiche(true)? {
                        None => return Err(Erreur::Absent),
                        Some(f) if f.ik != *ik => return Err(Erreur::IkDifferente),
                        Some(f) => Issue::Kp(f.kp.unwrap_or_default()),
                    },
                    Tache::Depot { .. } => {
                        annuaire::lire_rien(r).map_err(Erreur::Annuaire)?;
                        Issue::Rien
                    }
                    Tache::Jeton | Tache::Reserve => return Ok(()),
                };
                if let Issue::Trouve(Some(r)) = &issue {
                    self.jour = r.fiche.jour;
                }
                self.finir(cx, Ok(issue), out);
            }
        }
        Ok(())
    }

    fn finir(&mut self, cx: &Cx, resultat: Result<Issue, Erreur>, out: &mut Vec<Action>) {
        let Some(x) = self.recherche.take() else {
            return;
        };
        self.rendre(cx, x.demande, &x.tache, resultat, out);
        self.suivante(cx, out);
    }

    fn rendre(
        &mut self,
        cx: &Cx,
        demande: u64,
        tache: &Tache,
        resultat: Result<Issue, Erreur>,
        out: &mut Vec<Action>,
    ) {
        match (tache, resultat) {
            (Tache::Reserve, _) => {}
            (Tache::Kp { .. }, r) => {
                let suite = match r {
                    Ok(Issue::Kp(kp)) => self.creer(cx, kp, out),
                    Ok(_) => Ok(()),
                    Err(e) => Err(e),
                };
                if let Err(e) = suite {
                    self.rater_envoi(e, out);
                }
            }
            (Tache::Depot { .. }, r) => {
                use conversations::Depot;
                let limite = |e: &Erreur| matches!(e, Erreur::Annuaire(annuaire::Erreur::Serveur { code, .. }) if code == "limite");
                let issue = match &r {
                    Ok(_) => Depot::Ok,
                    Err(Erreur::Reseau) => Depot::Reseau,
                    Err(e) if limite(e) => Depot::Limite,
                    Err(_) => Depot::Refus,
                };
                let e = conversations::Evenement::DemandeDeposee { demande, issue };
                self.vers_conversations(cx, e, out);
            }
            (Tache::Jeton, r) => {
                let jeton = match r {
                    Ok(Issue::Jeton(j)) => Some(j),
                    _ => None,
                };
                let e = conversations::Evenement::Jeton { demande, jeton };
                self.vers_conversations(cx, e, out);
            }
            (Tache::Suggerer(_), r) => {
                let resultat = r.map(|i| match i {
                    Issue::Suggestions(l) => Some(l),
                    _ => None,
                });
                out.push(Action::Suggestions { demande, resultat });
            }
            (_, r) => {
                let resultat = r.map(|i| match i {
                    Issue::Trouve(x) => x,
                    _ => None,
                });
                out.push(Action::Trouve { demande, resultat });
            }
        }
    }

    /// « Se déconnecter » : tout ce qui attend est refusé, jetons et fenêtre lâchés.
    fn fermer_recherches(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        if let Some((demande, ..)) = self.frappe.take() {
            let resultat = Err(Erreur::Ferme);
            out.push(Action::Suggestions { demande, resultat });
        }
        let en_cours = self.recherche.take().map(|x| (x.demande, x.tache));
        let taches: Vec<_> = en_cours.into_iter().chain(self.taches.drain(..)).collect();
        for (demande, tache) in taches {
            self.rendre(cx, demande, &tache, Err(Erreur::Ferme), out);
        }
        self.jetons = [Vec::new(), Vec::new()];
        self.fenetre = None;
    }

    // ------------------------------------------------------------ envoi d'une demande

    fn mon_ik(&self) -> Result<Ik, Erreur> {
        let g = self.prive().and_then(|c| c.premiere.identite.as_ref());
        let g = g.ok_or(Erreur::IdentiteAbsente)?;
        Ok(CleIdentite::depuis_graine(g).ik())
    }

    fn demander_contact(
        &mut self,
        cx: &Cx,
        demande: u64,
        a: Resultat,
        message: String,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        if self.ferme {
            return Err(Erreur::Ferme);
        }
        let Some(m) = &self.conversations else {
            return Err(Erreur::IdentiteAbsente);
        };
        let f = &a.fiche;
        if self.mon_ik()? == f.ik {
            return Err(Erreur::MemeCompte);
        }
        // Dit avant « déjà demandé » : le contact reste au coffre sous la mention.
        self.prive().map_or(Ok(()), |c| Self::interdit(c, &f.ik))?;
        if m.avec(&f.ik) || self.envoi.as_ref().is_some_and(|e| e.a.fiche.ik == f.ik) {
            return Err(Erreur::DejaDemande);
        }
        if self.envoi.is_some() || self.inscription.is_some() {
            return Err(Erreur::EnCours);
        }
        if contient_cle_recup(&message) {
            return Err(Erreur::CleRecup);
        }
        // Clé de demandes jugée avant de prendre un KeyPackage : rien n'est dépensé pour rien.
        let cle = CleDemandes {
            cle: f.cle_demandes.clone(),
            jour: f.jour_cle,
            cert: f.cert_cle,
        };
        let auj = u32::try_from(cx.maintenant / JOUR_MS).unwrap_or(u32::MAX);
        verifier_cle_demandes(&f.ik, &cle, auj).map_err(Erreur::Moteur)?;
        let niveau = self.prive().and_then(|c| c.premiere.niveau);
        let niveau = niveau.ok_or(Erreur::IdentiteAbsente)?;
        self.numero += 1;
        self.envoi = Some(Envoi {
            demande,
            interne: INTERNE | self.numero,
            a,
            message,
            scellee: Vec::new(),
        });
        self.inscription = Some(Inscription {
            demande,
            niveau,
            code: None,
            auj,
            etape: Etape::Appareil,
            puis: Puis::Envoi,
            neuve: None,
            pour_envoi: true,
        });
        // Coffre relu d'abord : un autre appareil a pu changer niveau, code, entrée ou
        // conversations depuis.
        let n = self.attendre_coffre(Puis::Envoi);
        self.au_coffre(cx, coffres::Evenement::Relire { demande: n }, out);
        Ok(())
    }

    /// Coffre relu. Entrée à joindre : celle du coffre si elle se lit et date au moins du jour du
    /// serveur, sinon réécrite avec le niveau et le code du coffre (une entrée vieillie au dépôt
    /// serait jugée « non vérifié »).
    fn entree_du_jour(&mut self, cx: &Cx, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let (Some(e), Some(m), Some(c)) = (&self.envoi, &self.conversations, self.coffre.valeur())
        else {
            return Ok(());
        };
        // Bloqués, acceptée ou demandée, vu par un autre appareil entre-temps.
        Self::interdit(c, &e.a.fiche.ik)?;
        if m.avec(&e.a.fiche.ik) {
            return Err(Erreur::DejaDemande);
        }
        let jour = e.a.fiche.jour;
        let du_jour =
            |x: &Vec<u8>, cle: [u8; 32]| lire_entree_signee(x, &cle).is_ok_and(|x| x.jour >= jour);
        let lisible = match (&c.premiere.entree, self.cle_serveur) {
            (Some(x), Some(cle)) => du_jour(x, cle),
            _ => false,
        };
        let niveau = c.premiere.niveau.ok_or(Erreur::IdentiteAbsente)?;
        let code = c.premiere.code.clone();
        if lisible {
            self.inscription = None;
            self.prendre_kp(cx, out);
            return Ok(());
        }
        if let Some(i) = &mut self.inscription {
            (i.niveau, i.code) = (niveau, code);
        }
        self.trousseau(cx, out)
    }

    /// KeyPackage du compte demandé : celui du QR, sinon pris par sa boîte.
    fn prendre_kp(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let Some(e) = &self.envoi else {
            return;
        };
        let f = &e.a.fiche;
        let suite = match f.kp.clone() {
            Some(kp) => self.creer(cx, kp, out),
            None => {
                let tache = Tache::Kp {
                    ik: f.ik,
                    boite: f.boite,
                };
                self.file(cx, e.interne, tache, out);
                Ok(())
            }
        };
        if let Err(e) = suite {
            self.rater_envoi(e, out);
        }
    }

    /// Conversation créée pour le KeyPackage, demande scellée, puis création confiée aux
    /// conversations (`S_conv` au coffre, boîte, dépôt).
    fn creer(&mut self, cx: &Cx, kp: Vec<u8>, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let ik = self.mon_ik()?;
        let (Some(e), Some(m)) = (&mut self.envoi, &self.conversations) else {
            return Ok(());
        };
        let nous = m.identite();
        let f = &e.a.fiche;
        let entree_signee = self.coffre.valeur().and_then(|c| c.premiere.entree.clone());
        let entree_signee = entree_signee.ok_or(Erreur::IdentiteAbsente)?;
        let (conversation, welcome) =
            creer_conversation(nous, &kp, &f.ik).map_err(Erreur::Moteur)?;
        let d = Demande {
            ik,
            entree_signee,
            welcome,
            message: e.message.clone(),
            preuve_qr: e.a.secret_qr.as_ref().map(|s| preuve_qr(s, &ik)),
        };
        let cle = CleDemandes {
            cle: f.cle_demandes.clone(),
            jour: f.jour_cle,
            cert: f.cert_cle,
        };
        let auj = u32::try_from(cx.maintenant / JOUR_MS).unwrap_or(u32::MAX);
        let scellee = sceller_demande(&d, &f.ik, &cle, &f.boite, auj).map_err(Erreur::Moteur)?;
        e.scellee = scellee.to_vec();
        let creation = conversations::Evenement::Creer {
            demande: e.interne,
            conversation: Box::new(conversation),
            qr: e.a.secret_qr.is_some(),
            pseudo: e.a.pseudo.clone().unwrap_or_default(),
        };
        self.vers_conversations(cx, creation, out);
        Ok(())
    }
}

/// Réserve gardée : `{ jour, recherche, demande }`, jetons en base64url ; autre forme : rien.
fn lire_reserve(octets: Secret) -> Option<([Vec<Vec<u8>>; 2], u32)> {
    let v = serde_json::from_slice::<Value>(&octets).ok()?;
    let liste = |c: &str| {
        let l = v.get(c)?.as_array()?.iter();
        l.map(|j| {
            unb64u(j.as_str()?)
                .ok()
                .filter(|j| j.len() == jetons::JETON_LEN)
        })
        .collect::<Option<Vec<_>>>()
    };
    let jour = u32::try_from(v.get("jour")?.as_u64()?).ok()?;
    Some(([liste("recherche")?, liste("demande")?], jour))
}
