//! Transport des boîtes : une seule connexion WebSocket par appareil, sans session. Porté de
//! `web/src/messagerie/transport.ts`, même comportement, sous forme de machine pure : chaque
//! [`Evenement`] entre par [`Transport::traiter`] avec l'heure, un tirage et l'état gardé, et rend
//! des [`Action`]s. Ni réseau, ni horloge, ni stockage, ni aléa ici.
//!
//! - Abonnement de toutes les boîtes à chaque connexion, par messages de 64, depuis le curseur
//!   gardé ; au-delà de 1 024 boîtes, les suivantes sont signalées `TropDeBoites`. Le serveur
//!   compte chaque abonnement d'une connexion, boîtes lâchées comprises, et ferme celle qui abonne
//!   deux fois la même boîte : boîte déjà abonnée sur cette connexion, ou plafond atteint avec
//!   1 024 boîtes vivantes au plus → connexion renouvelée (pas sur le site).
//! - Création, dépôt sans abonnement, pose et lecture du point, relais d'appel : requêtes à identifiant, envoyées dès la
//!   connexion ouverte (ouverte au besoin) ; connexion perdue avant la réponse : `Reseau`.
//! - Boîte relue jusqu'à `0x85`, puis étape `AJour`, puis seulement renvoi des envois gardés.
//!   Curseur au-delà du rang de `0x85` : étape `Relire` (curseur 0), connexion renouvelée, rien
//!   d'acquitté.
//! - Une file en ordre par boîte : un seul dépôt à la fois, le premier envoi gardé ; le suivant
//!   part à l'accusé. Dépôts étalés comme le seau du serveur (10 par seconde, rafale 30).
//! - Trame reçue : rang 0 → étape `Volatile`, ni curseur ni acquittement ; rang ≤ curseur
//!   ignoré ; identique à une trame d'un envoi gardé → `Retirer` ; puis `Recevoir` ; puis
//!   acquittement du dernier rang du lot. `Recevoir` en échec : rien d'acquitté, connexion coupée,
//!   boîte relue depuis son curseur ; [`ECHECS_RECU_MAX`] échecs de suite (hors `Reseau`) : boîte
//!   suspendue, signalée, sans couper, jusqu'au retour de l'app au premier plan (`BoiteReprise` :
//!   à réabonner ; sur le site : jusqu'au prochain lancement).
//! - Accusé → `Retirer`, dépôt suivant ; refus « boîte pleine » ou « limite » → même envoi
//!   redéposé plus tard ; refus « boîte » ou « trame » → `Retirer` avec la raison, `EnvoiRefuse`,
//!   dépôt suivant.
//! - Coupure : reconnexion après un délai tiré entre la moitié et le tout de 1 s doublée jusqu'à
//!   60 s, remise à 1 s si la connexion a duré 15 s ; pas ouverte en 15 s : abandonnée ; fermée en
//!   4003 ou 4007 : signalée et comptée comme un échec. Réseau revenu, ou app revenue au premier
//!   plan après 30 s : la connexion attendue est ouverte aussitôt, celle qui est ouverte est
//!   renouvelée.
//! - Boîte fermée (`0x88` à l'abonnement ou en direct, refus 9 d'un dépôt ou d'une requête,
//!   `FermerBoite` réussi ; pas sur le site) : lâchée pour de bon, signalée `BoiteFermee` une
//!   fois, plus jamais abonnée ni servie ; ce qui en arrive encore est ignoré.
//! - Étape en `Conflit` (l'état gardé appartient à un autre) : arrêt définitif, signalé.
use crate::garde::Garde;
use crate::protocole::{self, Code, Id, IdBoite, Jeton, LOT, MAX_ABONNEMENTS, Place, Recu};
use crate::relais::{Relais, lire_relais};
use shhdrop_salon::boite_de;
use std::collections::{BTreeMap, BTreeSet, VecDeque};

/// `Recevoir` en échec pour une même boîte, de suite (hors `Reseau`), avant de la suspendre.
pub const ECHECS_RECU_MAX: u32 = 3;

/// Trames volatiles d'une boîte en attente d'une étape ou d'une écriture : au-delà, jetées. Un
/// appel en envoie 12 d'un coup, puis 1,5 par seconde : 34 s d'attente tiennent.
pub(crate) const VOLATILES_MAX: usize = 64;

const ATTENTE_MIN: u64 = 1000;
const ATTENTE_MAX: u64 = 60_000;
const STABLE_MS: u64 = 15_000;
const CACHEE_MS: u64 = 30_000;
const OUVERTURE_MS: u64 = 15_000;
const RELANCE_PLEINE_MS: u64 = 60_000;
const RELANCE_LIMITE_MS: u64 = 1000;
/// Seau des dépôts en centièmes de jeton : 10 jetons par seconde, soit un centième par ms.
const DEPOT_RAFALE: u64 = 3000;
const DEPOT_MS: u64 = 100;

/// Ce que l'appelant fournit à chaque événement.
pub struct Contexte<'a> {
    pub garde: &'a Garde,
    /// Horloge monotone (ms).
    pub t: u64,
    /// Tirage neuf du générateur du système (délai de reconnexion).
    pub alea: u16,
}

pub enum Evenement {
    /// `depuis` : le curseur gardé. Boîte connue avec une autre lecture ou un autre `depuis` :
    /// réabonnée (connexion renouvelée).
    Abonner {
        boite: IdBoite,
        lecture: Jeton,
        depuis: u64,
    },
    /// Dépose l'envoi `id` de la boîte d'envoi gardée ; refus : [`Action::EnvoiRejete`].
    Envoyer {
        boite: IdBoite,
        id: Id,
    },
    /// Conversation perdue : trames en attente jetées, plus de dépôt, d'acquittement ni d'abonnement.
    Oublier {
        boite: IdBoite,
    },
    /// Base du serveur neuve ([`Action::Base`]) : ces boîtes sont relues depuis le début.
    Relire {
        boites: Vec<IdBoite>,
    },
    /// Trame volatile, relayée en direct, jamais rangée ; boîte pas prête : [`Action::VolatilPerdu`].
    Volatil {
        boite: IdBoite,
        trame: Vec<u8>,
    },
    /// Requêtes : `id` tiré au hasard par l'appelant (16 octets), réponse par [`Action::Reponse`].
    /// `jeton` vide : remplace les lecteurs d'une boîte existante.
    Creer {
        id: Id,
        ecriture: Jeton,
        lecteurs: Vec<Jeton>,
        jeton: Vec<u8>,
    },
    /// Membres d'un groupe et leur rôle, au nom de l'un d'eux ([`protocole::lister`]) ; réponse comme `Creer`.
    Lister {
        id: Id,
        ecriture: Jeton,
        membre: Jeton,
        epoque: u64,
        membres: Vec<(Jeton, bool)>,
        jeton: Vec<u8>,
    },
    /// Échange le jeton d'accès `acces` contre celui dont `l` est l'empreinte ; réponse comme `Creer`.
    PrendrePlace {
        id: Id,
        ecriture: Jeton,
        acces: Jeton,
        l: Jeton,
    },
    /// Dépôt sans abonnement ni envoi gardé : l'appelant le refait s'il se perd (même `id` :
    /// reconnu par le serveur). `membre`, ici et après : notre jeton dans un groupe, `None` à deux.
    Deposer {
        id: Id,
        ecriture: Jeton,
        membre: Option<Jeton>,
        trames: Vec<Vec<u8>>,
        /// Dépôt d'avant, à vider du serveur s'il y attend encore.
        retire: Option<Id>,
    },
    /// Demande sur un canal (`m` : [`protocole::canal`] et suivants) ; réponse : [`Resultat::Canal`].
    Canal {
        id: Id,
        boite: IdBoite,
        m: Vec<u8>,
    },
    PoserPoint {
        id: Id,
        ecriture: Jeton,
        membre: Option<Jeton>,
        point: Vec<u8>,
    },
    LireMorceau {
        id: Id,
        ecriture: Jeton,
        membre: Option<Jeton>,
        n: u8,
    },
    LirePoint {
        id: Id,
        ecriture: Jeton,
        membre: Option<Jeton>,
    },
    Relais {
        id: Id,
        boite: IdBoite,
    },
    /// `fichier` de la boîte `boite`, gardée, ou d'un canal (`acces` : son écriture et notre jeton) ; pour [`SurFichier::Creer`], `id` est `fichier`.
    Fichier {
        id: Id,
        boite: IdBoite,
        fichier: Id,
        quoi: SurFichier,
        acces: Option<(Jeton, Jeton)>,
        jetons: Vec<Vec<u8>>,
    },
    /// Ferme la boîte pour de bon (blocage) ; `lecture` : notre jeton, boîte abonnée ou non.
    FermerBoite {
        id: Id,
        boite: IdBoite,
        lecture: Jeton,
    },
    /// Vie de la connexion ouverte par [`Action::Connecter`] ; celles d'une autre sont ignorées.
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
    /// L'heure demandée par [`Action::Reveiller`] est atteinte.
    Heure,
    ReseauRevenu,
    ArrierePlan,
    PremierPlan,
    /// Fin de l'étape demandée par [`Action::Etape`].
    Fait {
        etape: u64,
        issue: Issue,
    },
    Fermer,
}

/// Demande au serveur sur un fichier.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum SurFichier {
    /// Le créer, gardé `jours` jours au plus (1 ou 7), ou en reprendre l'envoi.
    Creer { morceaux: u32, jours: u8 },
    /// Le lire.
    Ouvrir,
    /// De son auteur : effacé pour tous ; d'un lecteur : il l'a.
    Finir,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Issue {
    Ok,
    /// Écriture ratée : trame relue après reconnexion.
    Echec,
    /// Comme `Echec`, jamais compté vers la suspension.
    Reseau,
    /// L'état gardé appartient à un autre : arrêt.
    Conflit,
}

#[derive(Clone, PartialEq, Eq)]
pub enum Action {
    /// Ouvrir un WebSocket binaire sur [`protocole::CHEMIN`], sans paramètre ni sous-protocole.
    Connecter {
        connexion: u64,
    },
    /// Fermer (code 1000) ; plus aucun événement de cette connexion n'est attendu.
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
    /// À faire pour `boite`, puis répondre [`Evenement::Fait`] : rien d'autre ne se passe pour
    /// cette boîte d'ici là.
    Etape {
        etape: u64,
        boite: IdBoite,
        quoi: Etape,
    },
    Signaler(Signal),
    /// Identifiant de la base du serveur, avant toute réponse de cette connexion.
    Base([u8; 16]),
    Reponse {
        id: Id,
        resultat: Result<Resultat, Erreur>,
    },
    EnvoiRejete {
        boite: IdBoite,
        id: Id,
        erreur: Erreur,
    },
    VolatilPerdu {
        boite: IdBoite,
    },
}

#[derive(Clone, PartialEq, Eq)]
pub enum Etape {
    /// Retirer l'envoi de la boîte d'envoi gardée ; `refus` : avec ses copies en clair, refus gardé.
    Retirer { id: Id, refus: Option<Raison> },
    /// Trame de rang > curseur : `Ok` quand l'état (MLS et curseur) est écrit, trame illisible
    /// comprise.
    Recevoir { rang: u64, trame: Vec<u8> },
    /// Trame volatile d'une autre connexion.
    Volatile { trame: Vec<u8> },
    /// Fin du rattrapage, avant le renvoi des envois gardés.
    AJour,
    /// Curseur gardé au-delà du dernier rang de la boîte (rang menteur, ou serveur restauré) : remis
    /// à 0, la boîte est relue de ce qui n'est pas acquitté.
    Relire,
    /// `0x86` : retour par le point.
    Trou,
    /// `0x84` : boîte inconnue ou lecture refusée.
    Refus,
    /// Au-delà de 1 024 boîtes : pas abonnée sur cette connexion.
    TropDeBoites,
    /// Dépôt refusé pour de bon ; l'envoi est déjà retiré.
    EnvoiRefuse { id: Id, raison: Raison },
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Raison {
    Boite,
    Trame,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Signal {
    BoiteSuspendue(IdBoite),
    /// Suspension levée : à réabonner depuis le curseur gardé.
    BoiteReprise(IdBoite),
    /// Conversation finie pour de bon (fermée par l'un des deux) : à effacer de l'appareil.
    BoiteFermee(IdBoite),
    /// Connexion fermée en 4003 ou 4007.
    Fermeture(u16),
    /// La clé qui a signé un laissez-passer n'est pas celle que cette connexion annonce : rien n'a été
    /// présenté, un autre est demandé. Dit par [`crate::passes`], jamais par le transport.
    CleDifferente,
    /// Arrêt après un [`Issue::Conflit`] (`autre_onglet` sur le site).
    Conflit,
}

#[derive(Clone, PartialEq, Eq)]
pub enum Resultat {
    Boite(IdBoite),
    Depose,
    PointPose,
    Point {
        epoque: u64,
        point: Vec<u8>,
    },
    /// Boîte connue, aucun point encore.
    PointAbsent,
    /// Boîte effacée ou jeton faux.
    PointInconnu,
    Relais(Relais),
    Fichier(Place),
    /// Fichier pas créé : il manque ce nombre de jetons d'espace.
    EspaceManque(u8),
    FichierFini,
    BoiteFermee,
    Canal(Vec<u8>),
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Erreur {
    /// Connexion perdue avant la réponse : à refaire.
    Reseau,
    Ferme,
    Conflit,
    ReponseInvalide,
    NonAbonne,
    EnvoiAbsent,
    BoiteFermee,
    Refus(Code),
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Lien {
    Aucun,
    EnCours,
    Ouvert,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Fin {
    Ferme,
    Conflit,
}

impl Fin {
    fn erreur(self) -> Erreur {
        match self {
            Self::Ferme => Erreur::Ferme,
            Self::Conflit => Erreur::Conflit,
        }
    }
}

/// Échéance et numéro d'armement : à échéance égale, le premier armé sonne le premier.
type Minuteur = (u64, u64);

#[derive(Clone, Copy)]
enum Sonnerie {
    Reconnexion,
    Ouverture,
    Depot,
    Relance(u64),
}

enum Message {
    Trame {
        rang: u64,
        trame: Vec<u8>,
    },
    Accuse(Id),
    Refus(Id, u8),
    AbonnementRefuse,
    AJour(u64),
    Trou,
    /// Marque locale : boîte au-delà de [`MAX_ABONNEMENTS`].
    Trop,
}

/// Ce qui reste à faire quand l'étape en cours est faite.
enum Suite {
    Rien,
    Recevoir { rang: u64, trame: Vec<u8> },
    Recue(u64),
    Accuse(Id),
    Refus(Id, Raison),
    Pousser,
    Relire,
    AJour(u64),
}

struct Attente {
    etape: u64,
    /// L'étape traite une trame reçue : son échec compte vers la suspension.
    trame: bool,
    suite: Suite,
}

struct Boite {
    id: IdBoite,
    lecture: Jeton,
    curseur: u64,
    /// Messages à traiter, avec la connexion qui les a reçus.
    file: VecDeque<(u64, Message)>,
    attente: Option<Attente>,
    /// Faux : oubliée ou suspendue, gardée le temps que son étape en cours finisse.
    vivante: bool,
    /// Connexion sur laquelle la boîte est abonnée, et à jour (dépôts permis).
    abonnee: u64,
    pret: u64,
    /// Rang à acquitter, et dernier rang acquitté sur cette connexion.
    a_acquitter: u64,
    acquis: u64,
    /// Envoi déposé, ni accusé ni refusé ; relance après « boîte pleine » ou « limite ».
    en_vol: Option<Id>,
    relance: Option<Minuteur>,
    echecs: u32,
}

#[derive(Clone, Copy)]
enum Sorte {
    Creer,
    Deposer,
    PoserPoint,
    LirePoint,
    Relais,
    Fichier,
    FinirFichier,
    Fermer,
    Canal,
}

struct Requete {
    id: Id,
    sorte: Sorte,
    /// Boîte visée (celle du jeton d'écriture pour `0x05` à `0x07`).
    boite: IdBoite,
    m: Vec<u8>,
    /// Connexion sur laquelle elle est partie (0 : pas encore).
    conn: u64,
}

pub struct Transport {
    /// Par numéro de création (ordre des abonnements).
    boites: BTreeMap<u64, Boite>,
    par_id: BTreeMap<IdBoite, u64>,
    suspendues: BTreeSet<IdBoite>,
    fermees: BTreeSet<IdBoite>,
    /// Boîte de chaque dépôt envoyé.
    en_vol: BTreeMap<Id, IdBoite>,
    requetes: Vec<Requete>,
    a_acquitter: Vec<u64>,
    a_deposer: Vec<u64>,
    jetons: u64,
    jetons_a: u64,
    lien: Lien,
    /// Numéro de la connexion (0 : aucune encore).
    conn: u64,
    /// Boîtes abonnées sur cette connexion, lâchées comprises (le serveur les compte toutes).
    abonnees: BTreeSet<IdBoite>,
    attente: u64,
    reconnexion: Option<Minuteur>,
    ouverture: Option<Minuteur>,
    depot: Option<Minuteur>,
    ouverte: Option<u64>,
    cachee: Option<u64>,
    fin: Option<Fin>,
    /// Dernier numéro donné (boîtes, étapes, minuteurs).
    numero: u64,
    reveil: Option<u64>,
}

impl Default for Transport {
    fn default() -> Self {
        Self::new()
    }
}

impl Transport {
    pub fn new() -> Self {
        Self {
            boites: BTreeMap::new(),
            par_id: BTreeMap::new(),
            suspendues: BTreeSet::new(),
            fermees: BTreeSet::new(),
            en_vol: BTreeMap::new(),
            requetes: Vec::new(),
            a_acquitter: Vec::new(),
            a_deposer: Vec::new(),
            jetons: DEPOT_RAFALE,
            jetons_a: 0,
            lien: Lien::Aucun,
            conn: 0,
            abonnees: BTreeSet::new(),
            attente: ATTENTE_MIN,
            reconnexion: None,
            ouverture: None,
            depot: None,
            ouverte: None,
            cachee: None,
            fin: None,
            numero: 0,
            reveil: None,
        }
    }

    /// Boîte abonnée, à jour, connexion ouverte : une trame volatile peut partir.
    pub fn pret(&self, boite: &IdBoite) -> bool {
        self.lien == Lien::Ouvert && self.vivante(boite).is_some_and(|b| b.pret == self.conn)
    }

    /// Connexion ouverte, ou qui s'ouvre.
    pub(crate) fn relie(&self) -> bool {
        self.lien != Lien::Aucun
    }

    /// Envoi de `boite` parti, pas encore accusé.
    pub fn en_vol(&self, boite: &IdBoite) -> Option<Id> {
        self.boites.get(self.par_id.get(boite)?)?.en_vol
    }

    pub fn traiter(&mut self, cx: &Contexte, e: Evenement) -> Vec<Action> {
        let mut out = Vec::new();
        match e {
            Evenement::Abonner {
                boite,
                lecture,
                depuis,
            } => self.abonner(cx, boite, lecture, depuis, &mut out),
            Evenement::Envoyer { boite, id } => {
                let erreur = if let Some(f) = self.fin {
                    f.erreur()
                } else if self.fermees.contains(&boite) {
                    Erreur::BoiteFermee
                } else if cx.garde.envoi(&boite, &id).is_none() {
                    Erreur::EnvoiAbsent
                } else if let Some(&n) = self.par_id.get(&boite) {
                    self.pousser(cx, n, &mut out);
                    return self.rendre(out);
                } else if self.suspendues.contains(&boite) {
                    return out;
                } else {
                    Erreur::NonAbonne
                };
                out.push(Action::EnvoiRejete { boite, id, erreur });
            }
            Evenement::Oublier { boite } => {
                if let Some(&n) = self.par_id.get(&boite) {
                    self.lacher(n);
                    self.oter(n);
                }
            }
            Evenement::Relire { boites } => self.relire(cx, &boites, &mut out),
            Evenement::Volatil { boite, trame } => match cx.garde.convs.get(&boite) {
                Some(c) if self.pret(&boite) => {
                    let m = protocole::volatil(&c.ecriture, &trame);
                    self.envoyer(protocole::au_nom(c.membre().as_ref(), m), &mut out)
                }
                _ => out.push(Action::VolatilPerdu { boite }),
            },
            Evenement::Creer {
                id,
                ecriture,
                lecteurs,
                jeton,
            } => match protocole::creer(&id, &ecriture, &lecteurs, &jeton) {
                Some(m) => self.demander(cx, id, Sorte::Creer, boite_de(&ecriture), m, &mut out),
                None => out.push(self.trop_grande(id)),
            },
            Evenement::Lister {
                id,
                ecriture,
                membre,
                epoque,
                membres,
                jeton,
            } => match protocole::lister(&id, &ecriture, epoque, &membres, &jeton) {
                Some(m) => {
                    let m = protocole::au_nom(Some(&membre), m);
                    self.demander(cx, id, Sorte::Creer, boite_de(&ecriture), m, &mut out);
                }
                None => out.push(self.trop_grande(id)),
            },
            Evenement::PrendrePlace {
                id,
                ecriture,
                acces,
                l,
            } => {
                let m = protocole::prendre_place(&id, &ecriture, &l);
                let m = protocole::au_nom(Some(&acces), m);
                self.demander(cx, id, Sorte::Creer, boite_de(&ecriture), m, &mut out);
            }
            Evenement::Deposer {
                id,
                ecriture,
                membre,
                trames,
                retire,
            } => {
                let m = protocole::au_nom(
                    membre.as_ref(),
                    protocole::deposer(&id, &ecriture, &trames, retire.as_ref()),
                );
                self.demander(cx, id, Sorte::Deposer, boite_de(&ecriture), m, &mut out);
            }
            Evenement::PoserPoint {
                id,
                ecriture,
                membre,
                point,
            } => {
                let m = protocole::au_nom(
                    membre.as_ref(),
                    protocole::poser_point(&id, &ecriture, &point),
                );
                self.demander(cx, id, Sorte::PoserPoint, boite_de(&ecriture), m, &mut out);
            }
            Evenement::LireMorceau {
                id,
                ecriture,
                membre,
                n,
            } => {
                let m =
                    protocole::au_nom(membre.as_ref(), protocole::lire_morceau(&id, &ecriture, n));
                self.demander(cx, id, Sorte::LirePoint, boite_de(&ecriture), m, &mut out);
            }
            Evenement::LirePoint {
                id,
                ecriture,
                membre,
            } => {
                let m = protocole::au_nom(membre.as_ref(), protocole::lire_point(&id, &ecriture));
                self.demander(cx, id, Sorte::LirePoint, boite_de(&ecriture), m, &mut out);
            }
            Evenement::Relais { id, boite } => match self.vivante(&boite) {
                Some(b) => {
                    let m = protocole::relais(&id, &b.id, &b.lecture);
                    self.demander(cx, id, Sorte::Relais, boite, m, &mut out);
                }
                None => out.push(Action::Reponse {
                    id,
                    resultat: Err(Erreur::NonAbonne),
                }),
            },
            Evenement::Fichier {
                id,
                boite,
                fichier,
                quoi,
                acces,
                jetons,
            } => match acces.or_else(|| {
                let c = cx.garde.convs.get(&boite)?;
                Some((c.ecriture, c.lecture))
            }) {
                Some((ecriture, lecture)) => {
                    let (sorte, m) = match quoi {
                        SurFichier::Creer { morceaux, jours } => (
                            Sorte::Fichier,
                            protocole::creer_fichier(
                                &id, &ecriture, &lecture, morceaux, jours, &jetons,
                            ),
                        ),
                        _ => {
                            let finir = quoi == SurFichier::Finir;
                            let sorte = [Sorte::Fichier, Sorte::FinirFichier][usize::from(finir)];
                            let m =
                                protocole::ouvrir_fichier(&id, &boite, &lecture, &fichier, finir);
                            (sorte, m)
                        }
                    };
                    self.demander(cx, id, sorte, boite, m, &mut out);
                }
                None => out.push(Action::Reponse {
                    id,
                    resultat: Err(Erreur::NonAbonne),
                }),
            },
            Evenement::Canal { id, boite, m } => {
                self.demander(cx, id, Sorte::Canal, boite, m, &mut out)
            }
            Evenement::FermerBoite { id, boite, lecture } => {
                let m = protocole::fermer(&id, &boite, &lecture);
                self.demander(cx, id, Sorte::Fermer, boite, m, &mut out);
            }
            Evenement::Ouverte { connexion } => {
                if connexion == self.conn && self.lien == Lien::EnCours {
                    self.ouverture = None;
                    self.ouverte = Some(cx.t);
                    self.lien = Lien::Ouvert;
                    let toutes = self.par_id_dans_l_ordre();
                    self.abonner_sur(cx, toutes, &mut out);
                    for r in &mut self.requetes {
                        r.conn = connexion;
                        out.push(Action::Envoyer {
                            connexion,
                            octets: r.m.clone(),
                        });
                    }
                }
            }
            Evenement::Recu { connexion, octets } => {
                if connexion == self.conn && self.lien == Lien::Ouvert {
                    self.recu(cx, &octets, &mut out);
                }
            }
            Evenement::Fermee { connexion, code } => {
                if connexion == self.conn && self.lien != Lien::Aucun {
                    if code == 4003 || code == 4007 {
                        // Refus du serveur : l'attente continue de doubler.
                        self.ouverte = None;
                        out.push(Action::Signaler(Signal::Fermeture(code)));
                    }
                    self.perdue(cx, &mut out);
                }
            }
            Evenement::Heure => {
                self.reveil = None;
                while let Some(s) = self.sonnerie(cx.t) {
                    self.sonner(cx, s, &mut out);
                }
            }
            Evenement::ReseauRevenu => self.reveiller(cx, true, &mut out),
            Evenement::ArrierePlan => {
                if self.fin.is_none() {
                    self.cachee = Some(cx.t);
                }
            }
            Evenement::PremierPlan => {
                if self.fin.is_none() {
                    for b in std::mem::take(&mut self.suspendues) {
                        out.push(Action::Signaler(Signal::BoiteReprise(b)));
                    }
                }
                if let Some(c) = self.cachee.take() {
                    self.reveiller(cx, cx.t.saturating_sub(c) >= CACHEE_MS, &mut out);
                }
            }
            Evenement::Fait { etape, issue } => self.fait(cx, etape, issue, &mut out),
            Evenement::Fermer => self.arreter(Fin::Ferme, &mut out),
        }
        self.rendre(out)
    }

    /// Ajoute le réveil si la prochaine échéance a changé.
    fn rendre(&mut self, mut out: Vec<Action>) -> Vec<Action> {
        let a = [self.reconnexion, self.ouverture, self.depot]
            .into_iter()
            .chain(self.boites.values().map(|b| b.relance))
            .flatten()
            .min()
            .map(|m| m.0);
        if a.is_some() && a != self.reveil {
            self.reveil = a;
            out.extend(a.map(|a| Action::Reveiller { a }));
        }
        out
    }

    fn vivante(&self, boite: &IdBoite) -> Option<&Boite> {
        self.boites.get(self.par_id.get(boite)?)
    }

    fn par_id_dans_l_ordre(&self) -> Vec<u64> {
        let mut l: Vec<u64> = self.par_id.values().copied().collect();
        l.sort_unstable();
        l
    }

    fn minuteur(&mut self, a: u64) -> Minuteur {
        self.numero += 1;
        (a, self.numero)
    }

    fn envoyer(&self, octets: Vec<u8>, out: &mut Vec<Action>) {
        out.push(Action::Envoyer {
            connexion: self.conn,
            octets,
        });
    }

    fn fermer_lien(&mut self, out: &mut Vec<Action>) {
        if self.lien != Lien::Aucun {
            out.push(Action::Fermer {
                connexion: self.conn,
            });
        }
        self.lien = Lien::Aucun;
    }

    fn connecter(&mut self, cx: &Contexte, out: &mut Vec<Action>) {
        self.reconnexion = None;
        self.conn += 1;
        self.abonnees.clear();
        self.lien = Lien::EnCours;
        out.push(Action::Connecter {
            connexion: self.conn,
        });
        self.ouverture = Some(self.minuteur(cx.t + OUVERTURE_MS));
    }

    fn perdue(&mut self, cx: &Contexte, out: &mut Vec<Action>) {
        self.ouverture = None;
        self.lien = Lien::Aucun;
        let stable = |o: u64| cx.t.saturating_sub(o) >= STABLE_MS;
        if self.ouverte.take().is_some_and(stable) {
            self.attente = ATTENTE_MIN;
        }
        self.rejeter(Erreur::Reseau, false, out);
        if self.fin.is_some() {
            return;
        }
        // Délai entier, comme `setTimeout` qui tronque : attente − ⌈alea × moitié / 65 536⌉.
        let retire = (u64::from(cx.alea) * (self.attente / 2)).div_ceil(65_536);
        self.reconnexion = Some(self.minuteur(cx.t + self.attente - retire));
        self.attente = (self.attente * 2).min(ATTENTE_MAX);
    }

    /// Réseau ou app revenus (`renouvelle` : la connexion ouverte peut être morte).
    fn reveiller(&mut self, cx: &Contexte, renouvelle: bool, out: &mut Vec<Action>) {
        if self.fin.is_some() {
            return;
        }
        self.attente = ATTENTE_MIN;
        if self.lien == Lien::Aucun && self.reconnexion.is_some() {
            self.connecter(cx, out);
        } else if self.lien != Lien::Aucun && renouvelle {
            self.renouveler(cx, out);
        }
    }

    /// Ferme la connexion et en ouvre une neuve aussitôt (abonnements à refaire, requêtes parties
    /// rejetées `Reseau`).
    fn renouveler(&mut self, cx: &Contexte, out: &mut Vec<Action>) {
        self.fermer_lien(out);
        self.ouverte = None;
        self.rejeter(Erreur::Reseau, true, out);
        self.connecter(cx, out);
    }

    /// État gardé pas écrit : la boîte est relue depuis son curseur à la reconnexion.
    fn couper(&mut self, cx: &Contexte, out: &mut Vec<Action>) {
        self.fermer_lien(out);
        self.perdue(cx, out);
    }

    /// Requêtes rejetées (`parties` : seulement celles déjà envoyées).
    fn rejeter(&mut self, e: Erreur, parties: bool, out: &mut Vec<Action>) {
        self.requetes.retain(|r| {
            let rejetee = !parties || r.conn != 0;
            if rejetee {
                out.push(Action::Reponse {
                    id: r.id,
                    resultat: Err(e),
                });
            }
            !rejetee
        });
    }

    #[allow(clippy::too_many_arguments)]
    fn demander(
        &mut self,
        cx: &Contexte,
        id: Id,
        sorte: Sorte,
        boite: IdBoite,
        m: Vec<u8>,
        out: &mut Vec<Action>,
    ) {
        if let Some(f) = self.fin {
            return out.push(Action::Reponse {
                id,
                resultat: Err(f.erreur()),
            });
        }
        let ouvert = self.lien == Lien::Ouvert;
        if ouvert {
            self.envoyer(m.clone(), out);
        }
        self.requetes.push(Requete {
            id,
            sorte,
            boite,
            m,
            conn: if ouvert { self.conn } else { 0 },
        });
        if self.lien == Lien::Aucun && self.reconnexion.is_none() {
            self.connecter(cx, out);
        }
    }

    fn abonner(
        &mut self,
        cx: &Contexte,
        boite: IdBoite,
        lecture: Jeton,
        depuis: u64,
        out: &mut Vec<Action>,
    ) {
        if self.fin.is_some() || self.suspendues.contains(&boite) || self.fermees.contains(&boite) {
            return;
        }
        if let Some(b) = self.par_id.get(&boite).and_then(|n| self.boites.get_mut(n)) {
            if b.lecture == lecture && b.curseur == depuis {
                // Abonnement refusé sur cette connexion, boîte recréée depuis.
                if b.abonnee == 0 {
                    let n = self.par_id[&boite];
                    self.abonner_sur(cx, vec![n], out);
                }
                return;
            }
            b.lecture = lecture;
            b.curseur = depuis;
            b.a_acquitter = 0;
            if self.lien != Lien::Aucun {
                self.renouveler(cx, out);
            }
            return;
        }
        self.numero += 1;
        let n = self.numero;
        self.par_id.insert(boite, n);
        self.boites.insert(
            n,
            Boite {
                id: boite,
                lecture,
                curseur: depuis,
                file: VecDeque::new(),
                attente: None,
                vivante: true,
                abonnee: 0,
                pret: 0,
                a_acquitter: 0,
                acquis: 0,
                en_vol: None,
                relance: None,
                echecs: 0,
            },
        );
        if self.lien != Lien::Aucun {
            self.abonner_sur(cx, vec![n], out);
        } else if self.reconnexion.is_none() {
            self.connecter(cx, out);
        }
    }

    fn relire(&mut self, cx: &Contexte, boites: &[IdBoite], out: &mut Vec<Action>) {
        let mut avance = false;
        for boite in boites {
            let n = self.par_id.get(boite);
            let Some(b) = n.and_then(|n| self.boites.get_mut(n)) else {
                continue;
            };
            avance |= b.curseur != 0;
            b.file.clear();
            (b.curseur, b.a_acquitter) = (0, 0);
            if let Some(a) = &mut b.attente
                && matches!(a.suite, Suite::Recevoir { .. } | Suite::Recue(_))
            {
                a.suite = Suite::Rien;
            }
        }
        if avance {
            self.renouveler(cx, out);
        }
    }

    fn abonner_sur(&mut self, cx: &Contexte, mut l: Vec<u64>, out: &mut Vec<Action>) {
        if self.lien != Lien::Ouvert {
            return;
        }
        let place = (MAX_ABONNEMENTS - self.abonnees.len()).min(l.len());
        let deja = |n| {
            self.boites
                .get(n)
                .is_some_and(|b| self.abonnees.contains(&b.id))
        };
        if l.iter().any(deja) || (place < l.len() && self.par_id.len() <= MAX_ABONNEMENTS) {
            return self.renouveler(cx, out);
        }
        for n in l.split_off(place) {
            if let Some(b) = self.boites.get_mut(&n) {
                b.file.push_back((self.conn, Message::Trop));
            }
            self.pomper(cx, n, out);
        }
        for lot in l.chunks(LOT) {
            let mut abonnements = Vec::with_capacity(lot.len());
            for n in lot {
                if let Some(b) = self.boites.get_mut(n) {
                    b.abonnee = self.conn;
                    b.acquis = 0;
                    self.abonnees.insert(b.id);
                    abonnements.push((b.id, b.lecture, b.curseur));
                }
            }
            self.envoyer(protocole::abonner(&abonnements), out);
        }
    }

    fn recu(&mut self, cx: &Contexte, m: &[u8], out: &mut Vec<Action>) {
        let Some(r) = protocole::lire(m) else { return };
        let (boite, message) = match r {
            Recu::TrameInvalide => return self.couper(cx, out),
            Recu::Base(id) => return out.push(Action::Base(id)),
            // Gardé par les laissez-passer, avant le transport.
            Recu::Passes { .. } => return,
            Recu::Resultat { id, donnees } => return self.repondre(id, Ok(donnees), out),
            Recu::Accuse { id, .. } if self.partie(&id).is_some() => {
                return self.repondre(id, Ok(&[]), out);
            }
            Recu::Refus { id, code } if self.partie(&id).is_some() => {
                return self.repondre(id, Err(code), out);
            }
            Recu::Trame { boite, rang, trame } => (
                boite,
                Message::Trame {
                    rang,
                    trame: trame.to_vec(),
                },
            ),
            Recu::AbonnementRefuse(b) => (b, Message::AbonnementRefuse),
            Recu::AJour(b, rang) => (b, Message::AJour(rang)),
            Recu::Trou(b) => (b, Message::Trou),
            Recu::Fermee(b) => {
                if self.par_id.contains_key(&b) {
                    self.finir(b, out);
                }
                return;
            }
            Recu::Accuse { id, .. } => match self.en_vol.get(&id) {
                Some(b) => (*b, Message::Accuse(id)),
                None => return,
            },
            Recu::Refus { id, code } => match self.en_vol.get(&id) {
                Some(b) => (*b, Message::Refus(id, code)),
                None => return,
            },
        };
        let Some(&n) = self.par_id.get(&boite) else {
            return;
        };
        if let Some(b) = self.boites.get_mut(&n) {
            let volatile = |m: &Message| matches!(m, Message::Trame { rang: 0, .. });
            if volatile(&message)
                && b.file.iter().filter(|x| volatile(&x.1)).count() >= VOLATILES_MAX
            {
                return;
            }
            b.file.push_back((self.conn, message));
        }
        self.pomper(cx, n, out);
    }

    /// Requête partie sur cette connexion.
    fn partie(&self, id: &Id) -> Option<usize> {
        self.requetes
            .iter()
            .position(|r| r.id == *id && r.conn == self.conn)
    }

    fn trop_grande(&self, id: Id) -> Action {
        Action::Reponse {
            id,
            resultat: Err(self.fin.map_or(Erreur::Refus(Code::Requete), Fin::erreur)),
        }
    }

    /// Réponse à une requête : données de `0x87`, ou code de `0x83`.
    fn repondre(&mut self, id: Id, r: Result<&[u8], u8>, out: &mut Vec<Action>) {
        let Some(i) = self.partie(&id) else { return };
        let Requete { sorte, boite, .. } = self.requetes.remove(i);
        let invalide = Erreur::ReponseInvalide;
        let resultat = match (r, sorte) {
            (Ok(d), Sorte::Creer) => d.try_into().map(Resultat::Boite).map_err(|_| invalide),
            (Ok([]), Sorte::Deposer) => Ok(Resultat::Depose),
            (Ok([]), Sorte::PoserPoint) => Ok(Resultat::PointPose),
            (Ok([]), Sorte::Fermer) => Ok(Resultat::BoiteFermee),
            (Ok([]), Sorte::FinirFichier) => Ok(Resultat::FichierFini),
            (Ok(_), Sorte::Deposer | Sorte::PoserPoint | Sorte::Fermer | Sorte::FinirFichier) => {
                Err(invalide)
            }
            (Ok(d), Sorte::Canal) => Ok(Resultat::Canal(d.to_vec())),
            (Ok([2, n]), Sorte::Fichier) => Ok(Resultat::EspaceManque(*n)),
            (Ok(d), Sorte::Fichier) => {
                (protocole::lire_place(d).map(Resultat::Fichier)).ok_or(invalide)
            }
            (Ok(d), Sorte::LirePoint) => protocole::epoque_point(d)
                .map(|epoque| Resultat::Point {
                    epoque,
                    point: d.to_vec(),
                })
                .ok_or(invalide),
            (Ok(d), Sorte::Relais) => lire_relais(d).map(Resultat::Relais).ok_or(invalide),
            (Err(c), sorte) => match (Code::lire(c), sorte) {
                (Some(Code::NoPoint), Sorte::LirePoint) => Ok(Resultat::PointAbsent),
                (Some(Code::BoiteInconnue), Sorte::LirePoint) => Ok(Resultat::PointInconnu),
                (Some(c), _) => Err(Erreur::Refus(c)),
                (None, _) => Err(invalide),
            },
        };
        let fermee = matches!(
            resultat,
            Ok(Resultat::BoiteFermee) | Err(Erreur::Refus(Code::Fermee))
        );
        out.push(Action::Reponse { id, resultat });
        if fermee {
            self.finir(boite, out);
        }
    }

    /// Boîte fermée pour de bon : lâchée, plus jamais abonnée ni servie, signalée une fois.
    fn finir(&mut self, boite: IdBoite, out: &mut Vec<Action>) {
        if !self.fermees.insert(boite) {
            return;
        }
        if let Some(&n) = self.par_id.get(&boite) {
            self.lacher(n);
            self.oter(n);
        }
        out.push(Action::Signaler(Signal::BoiteFermee(boite)));
    }

    /// Traite la file de la boîte `n` jusqu'à une étape à attendre ; à la fin, acquitte.
    fn pomper(&mut self, cx: &Contexte, n: u64, out: &mut Vec<Action>) {
        while self.fin.is_none() {
            let Some(b) = self.boites.get_mut(&n) else {
                return;
            };
            if b.attente.is_some() {
                return;
            }
            let Some((conn, m)) = b.file.pop_front() else {
                break;
            };
            self.message(cx, n, conn, m, out);
        }
        if self.boites.get(&n).is_some_and(|b| b.attente.is_none()) {
            self.fin_de_file(n, out);
        }
    }

    fn fin_de_file(&mut self, n: u64, out: &mut Vec<Action>) {
        let Some(b) = self.boites.get(&n) else { return };
        let (du, vivante) = (b.a_acquitter > b.acquis, b.vivante);
        self.oter(n);
        if du {
            if vivante && !self.a_acquitter.contains(&n) {
                self.a_acquitter.push(n);
            }
            self.acquitter(out);
        }
    }

    /// Boîte lâchée dont plus aucune étape n'est attendue.
    fn oter(&mut self, n: u64) {
        if self
            .boites
            .get(&n)
            .is_some_and(|b| !b.vivante && b.attente.is_none())
        {
            self.boites.remove(&n);
        }
    }

    fn etape(&mut self, n: u64, quoi: Etape, trame: bool, suite: Suite, out: &mut Vec<Action>) {
        self.numero += 1;
        let etape = self.numero;
        let Some(b) = self.boites.get_mut(&n) else {
            return;
        };
        b.attente = Some(Attente {
            etape,
            trame,
            suite,
        });
        out.push(Action::Etape {
            etape,
            boite: b.id,
            quoi,
        });
    }

    fn message(&mut self, cx: &Contexte, n: u64, conn: u64, m: Message, out: &mut Vec<Action>) {
        let Some(b) = self.boites.get(&n) else { return };
        let (boite, curseur, en_vol) = (b.id, b.curseur, b.en_vol);
        match m {
            Message::Trame { rang: 0, trame } => {
                self.etape(n, Etape::Volatile { trame }, true, Suite::Rien, out)
            }
            Message::Trame { rang, trame } => {
                if rang > protocole::ENTIER_MAX || rang <= curseur {
                    return;
                }
                let garde = cx.garde.convs.get(&boite);
                let id = garde
                    .and_then(|c| c.envois.iter().find(|e| e.trames.contains(&trame)))
                    .map(|e| e.id);
                let suite = Suite::Recevoir { rang, trame };
                match id {
                    Some(id) => self.etape(n, Etape::Retirer { id, refus: None }, true, suite, out),
                    None => self.suite(cx, n, suite, true, out),
                }
            }
            Message::Accuse(id) => {
                self.en_vol.remove(&id);
                self.retirer(cx, n, id, None, Suite::Accuse(id), out);
            }
            Message::Refus(id, code) => {
                self.en_vol.remove(&id);
                if code == Code::Fermee as u8 {
                    return self.finir(boite, out);
                }
                if en_vol != Some(id) {
                    return;
                }
                let pleine = code == Code::BoitePleine as u8;
                if pleine || code == Code::Limite as u8 {
                    let ms = if pleine {
                        RELANCE_PLEINE_MS
                    } else {
                        RELANCE_LIMITE_MS
                    };
                    let relance = self.minuteur(cx.t + ms);
                    if let Some(b) = self.boites.get_mut(&n) {
                        b.en_vol = None;
                        b.relance = Some(relance);
                    }
                    return;
                }
                let raison = if code == Code::BoiteInconnue as u8 {
                    Raison::Boite
                } else {
                    Raison::Trame
                };
                self.retirer(cx, n, id, Some(raison), Suite::Refus(id, raison), out);
            }
            Message::AbonnementRefuse => {
                if conn == self.conn {
                    self.abonnees.remove(&boite);
                    if let Some(b) = self.boites.get_mut(&n) {
                        b.abonnee = 0;
                    }
                }
                self.etape(n, Etape::Refus, false, Suite::Rien, out)
            }
            Message::Trop => self.etape(n, Etape::TropDeBoites, false, Suite::Rien, out),
            Message::Trou => self.etape(n, Etape::Trou, false, Suite::Rien, out),
            Message::AJour(rang) => {
                if conn == self.conn && curseur > rang {
                    self.etape(n, Etape::Relire, false, Suite::Relire, out);
                } else if conn == self.conn {
                    self.etape(n, Etape::AJour, false, Suite::AJour(conn), out);
                }
            }
        }
    }

    /// Étape `Retirer` si l'envoi est gardé, puis `suite` ; sinon `suite` aussitôt.
    fn retirer(
        &mut self,
        cx: &Contexte,
        n: u64,
        id: Id,
        refus: Option<Raison>,
        suite: Suite,
        out: &mut Vec<Action>,
    ) {
        let gardee = self
            .boites
            .get(&n)
            .is_some_and(|b| cx.garde.envoi(&b.id, &id).is_some());
        if gardee {
            self.etape(n, Etape::Retirer { id, refus }, false, suite, out);
        } else {
            self.suite(cx, n, suite, false, out);
        }
    }

    fn suite(&mut self, cx: &Contexte, n: u64, suite: Suite, trame: bool, out: &mut Vec<Action>) {
        let (conn_ouverte, fini) = (self.conn, self.fin.is_some());
        let Some(b) = self.boites.get_mut(&n) else {
            return;
        };
        match suite {
            Suite::Rien => {}
            Suite::Recevoir { rang, trame: t } => {
                let quoi = Etape::Recevoir { rang, trame: t };
                self.etape(n, quoi, trame, Suite::Recue(rang), out);
            }
            Suite::Recue(rang) => {
                b.echecs = 0;
                b.curseur = rang;
                b.a_acquitter = rang;
            }
            Suite::Accuse(id) => {
                if b.en_vol == Some(id) {
                    b.en_vol = None;
                    self.pousser(cx, n, out);
                }
            }
            Suite::Refus(id, raison) => {
                b.en_vol = None;
                let quoi = Etape::EnvoiRefuse { id, raison };
                self.etape(n, quoi, trame, Suite::Pousser, out);
            }
            Suite::Pousser => self.pousser(cx, n, out),
            Suite::Relire => {
                b.file.clear();
                b.curseur = 0;
                b.a_acquitter = 0;
                if self.lien != Lien::Aucun {
                    self.renouveler(cx, out);
                }
            }
            Suite::AJour(conn) => {
                if conn != conn_ouverte || fini || b.abonnee != conn {
                    return;
                }
                b.pret = conn;
                b.a_acquitter = b.a_acquitter.max(b.curseur);
                b.en_vol = None;
                b.relance = None;
                self.pousser(cx, n, out);
            }
        }
    }

    fn fait(&mut self, cx: &Contexte, etape: u64, issue: Issue, out: &mut Vec<Action>) {
        let Some((&n, b)) = self
            .boites
            .iter_mut()
            .find(|(_, b)| b.attente.as_ref().is_some_and(|a| a.etape == etape))
        else {
            return;
        };
        let Some(a) = b.attente.take() else { return };
        if issue == Issue::Ok {
            self.suite(cx, n, a.suite, a.trame, out);
            return self.pomper(cx, n, out);
        }
        b.file.clear();
        let (boite, vivante) = (b.id, b.vivante);
        let compte = a.trame && issue == Issue::Echec;
        b.echecs += u32::from(vivante && compte);
        let suspendre = vivante && compte && b.echecs >= ECHECS_RECU_MAX;
        if issue == Issue::Conflit {
            self.arreter(Fin::Conflit, out);
        } else if suspendre {
            self.lacher(n);
            self.suspendues.insert(boite);
            out.push(Action::Signaler(Signal::BoiteSuspendue(boite)));
        } else if vivante && self.lien != Lien::Aucun {
            self.couper(cx, out);
        }
        self.fin_de_file(n, out);
    }

    /// Dépose le premier envoi gardé de la boîte `n`, si rien n'y est en vol ni en attente de
    /// relance (sinon : à l'accusé, à la relance).
    fn pousser(&mut self, cx: &Contexte, n: u64, out: &mut Vec<Action>) {
        let Some(b) = self.boites.get(&n) else { return };
        let Some(c) = cx.garde.convs.get(&b.id) else {
            return;
        };
        let Some(e) = c.envois.first() else { return };
        if self.lien != Lien::Ouvert
            || b.pret != self.conn
            || b.en_vol.is_some()
            || b.relance.is_some()
        {
            return;
        }
        self.jetons = DEPOT_RAFALE.min(self.jetons + cx.t.saturating_sub(self.jetons_a));
        self.jetons_a = cx.t;
        if self.jetons < 100 {
            if !self.a_deposer.contains(&n) {
                self.a_deposer.push(n);
            }
            if self.depot.is_none() {
                self.depot = Some(self.minuteur(cx.t + DEPOT_MS));
            }
            return;
        }
        self.jetons -= 100;
        self.en_vol.insert(e.id, b.id);
        let m = protocole::deposer(&e.id, &c.ecriture, &e.trames, e.retire.as_ref());
        self.envoyer(protocole::au_nom(c.membre().as_ref(), m), out);
        if let Some(b) = self.boites.get_mut(&n) {
            b.en_vol = Some(e.id);
        }
    }

    fn acquitter(&mut self, out: &mut Vec<Action>) {
        if self.lien != Lien::Ouvert {
            return;
        }
        for n in std::mem::take(&mut self.a_acquitter) {
            let Some(b) = self.boites.get_mut(&n) else {
                continue;
            };
            if b.a_acquitter <= b.acquis || b.abonnee != self.conn {
                continue;
            }
            b.acquis = b.a_acquitter;
            out.push(Action::Envoyer {
                connexion: self.conn,
                octets: protocole::lu(&b.id, &b.lecture, b.a_acquitter),
            });
        }
    }

    fn arreter(&mut self, fin: Fin, out: &mut Vec<Action>) {
        if self.fin.is_some() {
            return;
        }
        self.fin = Some(fin);
        self.rejeter(fin.erreur(), false, out);
        self.reconnexion = None;
        self.ouverture = None;
        self.depot = None;
        for b in self.boites.values_mut() {
            b.relance = None;
        }
        self.fermer_lien(out);
        if fin == Fin::Conflit {
            out.push(Action::Signaler(Signal::Conflit));
        }
    }

    /// Boîte retirée de cette connexion et des suivantes : trames en attente jetées, plus de dépôt
    /// ni d'acquittement (`abonnee` et `pret` à 0 : ni `acquitter` ni `pousser` ne la servent).
    fn lacher(&mut self, n: u64) {
        let Some(b) = self.boites.get_mut(&n) else {
            return;
        };
        self.par_id.remove(&b.id);
        b.vivante = false;
        b.file.clear();
        b.abonnee = 0;
        b.pret = 0;
        b.relance = None;
    }

    /// Minuteur échu le plus ancien.
    fn sonnerie(&self, t: u64) -> Option<Sonnerie> {
        [
            (self.reconnexion, Sonnerie::Reconnexion),
            (self.ouverture, Sonnerie::Ouverture),
            (self.depot, Sonnerie::Depot),
        ]
        .into_iter()
        .chain(
            self.boites
                .iter()
                .map(|(n, b)| (b.relance, Sonnerie::Relance(*n))),
        )
        .filter_map(|(m, s)| m.filter(|m| m.0 <= t).map(|m| (m, s)))
        .min_by_key(|(m, _)| *m)
        .map(|(_, s)| s)
    }

    fn sonner(&mut self, cx: &Contexte, s: Sonnerie, out: &mut Vec<Action>) {
        match s {
            Sonnerie::Reconnexion => self.connecter(cx, out),
            Sonnerie::Ouverture => self.couper(cx, out),
            Sonnerie::Depot => {
                self.depot = None;
                for n in std::mem::take(&mut self.a_deposer) {
                    self.pousser(cx, n, out);
                }
            }
            Sonnerie::Relance(n) => {
                if let Some(b) = self.boites.get_mut(&n) {
                    b.relance = None;
                }
                self.pousser(cx, n, out);
            }
        }
    }
}
