//! Conversations à deux sur les boîtes, portées de `web/src/messagerie/conversations.ts`, sous la
//! forme du transport : des [`Evenement`]s entrent par [`Conversations::traiter`], des [`Action`]s
//! sortent. Cette machine tient le [`Transport`], l'état gardé et les conversations MLS du salon
//! (dont l'aléa est celui d'OpenMLS : les identifiants et les trames ne sont pas reproductibles).
//!
//! Une opération à la fois par boîte, dans l'ordre ; changement de l'état MLS, puis état gardé
//! rangé d'un bloc ([`Action::Ranger`], réponse [`Evenement::Range`]), puis seulement dépôt
//! (« gardé avant envoyé ») ; une opération ratée oublie la conversation en mémoire, relue de
//! l'état rangé à la suivante. Étapes du transport répondues ici ; message envoyé, profil dû,
//! Commit de soi après une heure si des messages sont passés, copies en clair effacées à
//! l'échéance, [`Conversations::remise`].
//!
//! Point de reprise posé après chaque Commit fusionné. Retour par le point (`S_conv` du coffre
//! privé, [`Ouverture::coffre`]) d'une conversation acceptée sans état lisible, après un trou,
//! un Commit manqué, ou reprise par un autre appareil du compte pendant notre absence : le
//! retour tient la file de sa boîte (seuls passent l'effacement des copies en clair et le retrait
//! d'un envoi accusé ou refusé), au plus 24 h
//! après le premier échec gardé ou jusqu'à trois « boîte inconnue » de suite, puis la
//! conversation est gardée `perdue`. Au retour de l'autre, nos messages de l'époque quittée
//! sont rechiffrés et renvoyés.
//!
//! Le rangement est chiffré par l'app (trousseau du système) : elle écrit les octets de
//! [`Action::Ranger`] seulement si la version gardée est encore `version`, sinon répond
//! `Conflit`. Pas encore porté (parts suivantes) : demandes en cours, trames volatiles des
//! appels, blocage. D'ici là : une demande pas encore acceptée n'est pas ouverte ; `Volatile`
//! est répondu sans effet.
use crate::garde::{Conv, Envoi, EtatEnvoi, Garde, Secret, echeance};
use crate::protocole::{Code, Id, IdBoite, Jeton};
use crate::regles::Ik;
use crate::transport::{self, Contexte, Etape, Issue, Raison, Resultat, Signal, Transport};
use serde_json::{Value, json};
use shhdrop_salon::{
    Conversation, EN_TETE4_CONTROLE, EnTete4, Enveloppe, Error, IdentiteCompte, Message, Minuteur,
    Recu, Regle, cles_boite, decoder, effacer_json, encoder, nouvel_id, revenir,
};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use zeroize::Zeroizing;

const HEURE: u64 = 3_600_000;
const TIC: u64 = 60_000;
const ATTENTE_MIN: u64 = 1000;
const ATTENTE_MAX: u64 = 60_000;
const ATTENTE_RETOUR: u64 = HEURE;
/// Durée d'un retour par le point, depuis son premier échec gardé.
const RETOUR_MAX: u64 = 86_400_000;
/// « Boîte inconnue » de suite avant de tenir la conversation pour perdue.
const INCONNUES: u8 = 3;
/// Écritures de l'état ratées de suite (hors `Conflit`) avant l'arrêt `Stockage`.
const ECHECS: u32 = 3;
/// Enveloppes reçues retenues par conversation (doublons d'un retour).
const VUS: usize = 1000;
/// Envois expirés retenus par conversation.
const EXPIRES: usize = 100;
/// Minuteurs proposés à l'envoi : Dès lu, 1 h, 1 jour, 7 jours.
pub const MINUTEURS_ENVOI: [u8; 4] = [1, 3, 4, 5];

/// Ce que l'appelant fournit à chaque événement.
pub struct Cx {
    /// Horloge monotone (ms) : réveils, reconnexion.
    pub t: u64,
    /// Horloge de l'appareil (ms) : mise en boîte, échéances.
    pub maintenant: u64,
    /// Tirage neuf du générateur du système (délai de reconnexion).
    pub alea: u16,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Statut {
    Ouverte,
    /// L'état gardé appartient à un autre (`autre_onglet` sur le site).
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
    /// Point de reprise attendu (jusqu'à 24 h) : rien n'est gardé, à redemander.
    RetourEnCours,
    NonAcceptee,
    MinuteurRefuse,
    /// Rangement refusé ou raté.
    Rangement,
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
    /// Pseudo du compte, porté par le profil.
    pub pseudo: String,
    /// Empreinte du compte, écrite dans chaque enregistrement (`c`).
    pub compte: String,
    pub enregistrements: Vec<Enregistrement>,
    /// Conversations acceptées du coffre privé (celles des contacts) : `IK` de l'autre, `S_conv`.
    pub coffre: Vec<(Ik, Zeroizing<[u8; 32]>)>,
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
    /// Conversation acceptée (`S_conv` déjà au coffre avec le contact) : gardée avec le profil
    /// dû, abonnée, profil déposé, puis mise à jour ; son `S_conv` est retenu comme ceux de
    /// [`Ouverture::coffre`].
    Rejoindre {
        demande: u64,
        conversation: Box<Conversation>,
    },
    /// Message (enveloppe du salon) pour `ik`, minuteur de [`MINUTEURS_ENVOI`] ; retenu pendant
    /// un retour.
    Ecrire {
        demande: u64,
        ik: Ik,
        donnees: Secret,
        minuteur: u8,
    },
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
    /// répondre [`Evenement::Range`] ; la version suivante est `version + 1`.
    Ranger {
        ecriture: u64,
        boite: IdBoite,
        octets: Secret,
        version: u64,
    },
    /// Message de l'autre, à remettre avant que son curseur soit rangé : remis au moins une
    /// fois ; l'app écarte un doublon par l'`id` de l'enveloppe.
    Message {
        remise: u64,
        ik: Ik,
        donnees: Secret,
        minuteur: u8,
    },
    /// Fin d'un [`Evenement::Rejoindre`] (`Ok(None)`) ou d'un [`Evenement::Ecrire`] (l'`id` de
    /// l'envoi, gardé avant d'être déposé).
    Reponse {
        demande: u64,
        resultat: Result<Option<Id>, Erreur>,
    },
    Signaler(Signal),
    Statut(Statut),
}

enum Sorte {
    Rejoindre(Box<Conv>),
    Profil,
    Ecrire {
        donnees: Secret,
        minuteur: u8,
    },
    MettreAJour,
    Retirer {
        id: Id,
        refus: Option<Raison>,
    },
    Recevoir {
        rang: u64,
        trame: Vec<u8>,
    },
    AJour,
    Trou,
    /// Conversation acceptée sans état lisible ici.
    Retour(Ik),
    Purger,
}

#[derive(Clone, Copy)]
enum Fin {
    Rien,
    Reponse(u64),
    Etape(u64),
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
    /// Premier échec du retour gardé : borne jugée, puis attente.
    Retour,
    /// Conversation perdue : libérée, point et transport arrêtés.
    Lacher,
}

enum Attente {
    Remise(u64),
    Rangement(u64),
}

/// Opération lancée.
enum Lance {
    Rien,
    /// État à ranger, message à remettre avant, et ce qui suit le rangement.
    Ranger(Box<Conv>, Option<(Ik, Secret, u8)>, VecDeque<Pas>),
    /// Point d'une époque après `apres` à lire ; `curseur` : rang déjà traité.
    Retour {
        ik: Ik,
        apres: Option<u64>,
        curseur: Option<u64>,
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
    apres: Option<u64>,
    curseur: Option<u64>,
    fin: Fin,
    attente: u64,
    inconnues: u8,
    /// Premier échec gardé (horloge de l'appareil).
    debut: Option<u64>,
    /// A déjà attendu : [`Evenement::Ecrire`] est refusé jusqu'à la fin du retour.
    endormi: bool,
    phase: Phase,
}

enum Pose {
    Demande(Id),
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
}

pub struct Conversations {
    transport: Transport,
    identite: IdentiteCompte,
    pseudo: String,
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
    coffre: BTreeMap<Ik, Zeroizing<[u8; 32]>>,
    retours: BTreeMap<IdBoite, Retour>,
    /// Points de reprise à poser : attente avant le prochain essai, et où il en est.
    points: BTreeMap<IdBoite, (u64, Pose)>,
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

fn passagere(e: transport::Erreur) -> bool {
    use transport::Erreur::{Refus, Reseau};
    matches!(e, Reseau | Refus(Code::Limite | Code::BoitePleine))
}

fn expirer(x: &mut Conv, echus: Vec<Id>) {
    x.expires.extend(echus);
    let trop = x.expires.len().saturating_sub(EXPIRES);
    x.expires.drain(..trop);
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
        qr: false,
        actif: false,
        maj: 0,
        pseudo: String::new(),
        profil: true,
        retenus: None,
        recents: Vec::new(),
        expires: Vec::new(),
        refuses: Vec::new(),
        vus: Vec::new(),
        perdue: false,
        cree: cx.maintenant,
        retour_depuis: None,
    }
}

/// Enveloppe du salon lue : profil ou non, et son `id`.
fn enveloppe(donnees: &[u8]) -> Option<(bool, Id)> {
    let e = decoder(donnees).ok()?;
    Some((matches!(e.message, Message::Profil { .. }), e.id))
}

impl Conversations {
    pub fn ouvrir(cx: &Cx, o: Ouverture) -> Result<(Self, Vec<Action>), Erreur> {
        let mut m = Self {
            transport: Transport::new(),
            identite: o.identite,
            pseudo: o.pseudo,
            compte: o.compte,
            garde: Garde::default(),
            versions: BTreeMap::new(),
            convs: BTreeMap::new(),
            files: BTreeMap::new(),
            cours: BTreeMap::new(),
            refusees: BTreeSet::new(),
            suspendues: BTreeSet::new(),
            rattrapees: BTreeSet::new(),
            coffre: o.coffre.into_iter().collect(),
            retours: BTreeMap::new(),
            points: BTreeMap::new(),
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
            if !g.accepte || g.perdue {
                continue;
            }
            if !m.charger(&boite) {
                m.ajouter(cx, boite, Sorte::Retour(ik), Fin::Rien, &mut out);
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
        // Conversations du coffre sans état ici : elles reviennent par le point.
        let l = m.coffre.iter().map(|(ik, s)| (*ik, *cles_boite(s).boite()));
        for (ik, boite) in l.collect::<Vec<_>>() {
            if !m.garde.convs.contains_key(&boite) {
                m.ajouter(cx, boite, Sorte::Retour(ik), Fin::Rien, &mut out);
            }
        }
        m.entretenir(cx, &mut out);
        let out = m.rendre(out);
        Ok((m, out))
    }

    pub fn statut(&self) -> Statut {
        self.statut
    }

    /// Où en est l'envoi `id` ; `maintenant` : horloge de l'appareil.
    pub fn remise(&self, id: &Id, maintenant: u64) -> Remise {
        for (boite, g) in &self.garde.convs {
            let en_file = g.envois.iter().any(|e| e.id == *id);
            if g.expires.contains(id) {
                return Remise::Expire;
            }
            if let Some(r) = g.refuses.iter().find(|r| r.id == *id) {
                return match r.raison {
                    Raison::Boite => Remise::RefuseBoite,
                    Raison::Trame => Remise::RefuseTrame,
                };
            }
            if en_file && g.perdue {
                return Remise::Perdue;
            }
            if en_file && self.refusees.contains(boite) {
                return Remise::RefuseBoite;
            }
            if en_file && self.suspendues.contains(boite) {
                return Remise::BoiteSuspendue;
            }
        }
        match self.garde.etat_envoi(id, maintenant) {
            EtatEnvoi::Envoi => Remise::Envoi,
            EtatEnvoi::Depose => Remise::Depose,
            EtatEnvoi::PasEncoreRemis => Remise::PasEncoreRemis,
        }
    }

    pub fn traiter(&mut self, cx: &Cx, e: Evenement) -> Vec<Action> {
        let mut out = Vec::new();
        let ouverte = self.statut == Statut::Ouverte;
        let reseau = |e| ouverte.then_some(e);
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
            } => {
                self.rejoindre(cx, demande, *conversation, &mut out);
                None
            }
            Evenement::Ecrire {
                demande,
                ik,
                donnees,
                minuteur,
            } => {
                self.ecrire_message(cx, demande, ik, donnees, minuteur, &mut out);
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
            Pose::Demande(_) => None,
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
        let du = |p: &(u64, Pose)| matches!(p.1, Pose::Sommeil(a) if a <= cx.t);
        let l = self.points.iter().filter(|(_, p)| du(p));
        for (boite, attente) in l.map(|(b, p)| (*b, p.0)).collect::<Vec<_>>() {
            self.poser_point(cx, boite, (attente * 2).min(ATTENTE_MAX), out);
        }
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
        let sorte = match quoi {
            Etape::Retirer { id, refus } => Sorte::Retirer { id, refus },
            Etape::Recevoir { rang, trame } => Sorte::Recevoir { rang, trame },
            Etape::AJour => {
                self.refusees.remove(&boite);
                self.rattrapees.insert(boite);
                Sorte::AJour
            }
            Etape::Trou => Sorte::Trou,
            Etape::Refus => {
                self.refusees.insert(boite);
                return self.fait(cx, etape, Issue::Ok, out);
            }
            Etape::Volatile { .. } | Etape::TropDeBoites | Etape::EnvoiRefuse { .. } => {
                return self.fait(cx, etape, Issue::Ok, out);
            }
        };
        self.ajouter(cx, boite, sorte, Fin::Etape(etape), out);
    }

    fn signaler(&mut self, cx: &Cx, s: Signal, out: &mut Vec<Action>) {
        match s {
            Signal::Conflit => return self.arreter(cx, Statut::Conflit, out),
            Signal::BoiteSuspendue(b) => {
                self.suspendues.insert(b);
            }
            Signal::BoiteReprise(boite) => {
                self.suspendues.remove(&boite);
                if let Some(g) = self
                    .garde
                    .convs
                    .get(&boite)
                    .filter(|_| self.convs.contains_key(&boite))
                {
                    let e = transport::Evenement::Abonner {
                        boite,
                        lecture: g.lecture,
                        depuis: g.curseur,
                    };
                    self.transport(cx, e, out);
                }
            }
            Signal::BoiteFermee(_) | Signal::Fermeture(_) => {}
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
        self.transport(cx, transport::Evenement::Fermer, out);
        let en_cours = std::mem::take(&mut self.cours).into_values().map(|c| c.fin);
        let en_file = std::mem::take(&mut self.files)
            .into_values()
            .flatten()
            .map(|o| o.fin);
        for fin in en_cours.chain(en_file).collect::<Vec<_>>() {
            if let Fin::Reponse(demande) = fin {
                out.push(Action::Reponse {
                    demande,
                    resultat: Err(Erreur::Arretee(s)),
                });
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
            // d'un envoi accusé ou refusé.
            let passe = |o: &Op| matches!(o.sorte, Sorte::Purger | Sorte::Retirer { .. });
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
                Ok(Lance::Ranger(conv, remettre, pas)) => {
                    let attente = Attente::Rangement(0);
                    let cours = Cours {
                        fin: op.fin,
                        purge,
                        rend,
                        attente,
                        conv: *conv,
                        pas,
                        rendu: None,
                    };
                    self.cours.insert(boite, cours);
                    match remettre {
                        Some(a) => self.remettre(boite, a, out),
                        None => self.ranger(cx, boite, out),
                    }
                }
                Ok(Lance::Retour { ik, apres, curseur }) => {
                    self.retour(cx, boite, ik, apres, curseur, op.fin, out)
                }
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
        };
        match sorte {
            Sorte::Rejoindre(g) => return Ok(ranger(*g, [Pas::Abonner, Pas::Profil].into())),
            Sorte::Retour(ik) => return Ok(retour(ik)),
            _ => {}
        }
        let Some(g) = self.garde.convs.get(&boite).cloned() else {
            return match sorte {
                Sorte::Ecrire { .. } | Sorte::Profil | Sorte::MettreAJour => {
                    Err(Erreur::ConversationInconnue)
                }
                _ => Ok(Lance::Rien),
            };
        };
        let rien = VecDeque::new;
        match sorte {
            Sorte::Purger => return Ok(ranger(g, rien())),
            Sorte::Retirer { id, refus } => {
                let mut x = g;
                x.sortir(&id, refus);
                return Ok(ranger(x, rien()));
            }
            Sorte::Recevoir { rang, trame } => return self.recevoir(cx, boite, g, rang, &trame),
            // Demande en cours : pas de retour ; retour déjà fait : il attend l'écho de son
            // commit.
            Sorte::Trou if !g.accepte || g.retenus.is_some() => return Ok(Lance::Rien),
            Sorte::Trou => {
                self.convs.remove(&boite);
                return Ok(retour(g.ik_autre));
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
            // Rejugé à l'exécution : un retour a pu tenir la file des heures.
            Sorte::MettreAJour if cx.maintenant.saturating_sub(g.maj) < HEURE => Ok(Lance::Rien),
            Sorte::MettreAJour => Ok(match self.mettre_a_jour(cx, boite, &g)? {
                Some((x, id)) => ranger(x, [Pas::Deposer(id)].into()),
                None => Lance::Rien,
            }),
            Sorte::Ecrire { donnees, minuteur } => {
                if !g.accepte {
                    return Err(Erreur::NonAcceptee);
                }
                let envoi = self.chiffrer(cx, boite, donnees, minuteur)?;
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
            Sorte::AJour => self.a_jour(cx, boite, g),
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
        Ok(Envoi {
            id: nouvel_id().map_err(Erreur::Moteur)?,
            trames: trames.iter().map(|t| t.to_vec()).collect(),
            depuis: cx.maintenant,
            echeance,
            epoque: c.epoque(),
            clair: Some(clair),
            minuteur,
            profil: false,
        })
    }

    /// Profil dû mis en boîte (le premier message de B, qui porte l'acceptation), puis mise à
    /// jour.
    fn profil(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        g: &Conv,
    ) -> Result<Option<(Conv, VecDeque<Pas>)>, Erreur> {
        if !g.profil {
            return Ok(None);
        }
        let envoi = self.envoi_profil(cx, boite)?;
        let id = envoi.id;
        let mut x = g.clone();
        x.envois.push(envoi);
        x.actif = true;
        x.profil = false;
        Ok(Some((
            self.garder(boite, g, x)?,
            [Pas::Deposer(id), Pas::MettreAJour].into(),
        )))
    }

    fn envoi_profil(&mut self, cx: &Cx, boite: IdBoite) -> Result<Envoi, Erreur> {
        let message = Message::Profil {
            pseudo: self.pseudo.clone(),
            couleur: 0,
            avatar: None,
        };
        let e = Enveloppe {
            id: nouvel_id().map_err(Erreur::Moteur)?,
            heure_ms: cx.maintenant,
            regle: Regle::Desactive,
            message,
        };
        let clair = encoder(&e).map_err(Erreur::Moteur)?;
        Ok(Envoi {
            profil: true,
            ..self.chiffrer(cx, boite, clair, 1)?
        })
    }

    /// Commit de soi mis en boîte ; `None` : un Commit attend déjà sa fusion.
    fn mettre_a_jour(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        g: &Conv,
    ) -> Result<Option<(Conv, Id)>, Erreur> {
        let c = self
            .convs
            .get_mut(&boite)
            .ok_or(Erreur::ConversationInconnue)?;
        let commit = match c.mettre_a_jour(&self.identite) {
            Err(Error::CommitEnCours) => return Ok(None),
            r => r.map_err(Erreur::Moteur)?,
        };
        let envoi = self.sceller(cx, boite, &commit)?;
        let id = envoi.id;
        let mut x = g.clone();
        x.envois.push(envoi);
        x.actif = false;
        x.maj = cx.maintenant;
        Ok(Some((self.garder(boite, g, x)?, id)))
    }

    fn sceller(&mut self, cx: &Cx, boite: IdBoite, commit: &[u8]) -> Result<Envoi, Erreur> {
        let c = self.conv(boite)?;
        let trames = c
            .sceller(EN_TETE4_CONTROLE, commit)
            .map_err(Erreur::Moteur)?;
        Ok(Envoi {
            id: nouvel_id().map_err(Erreur::Moteur)?,
            trames: trames.iter().map(|t| t.to_vec()).collect(),
            depuis: cx.maintenant,
            echeance: cx.maintenant,
            epoque: c.epoque(),
            clair: None,
            minuteur: 0,
            profil: false,
        })
    }

    /// Clairs de `l` rechiffrés à l'époque courante (un par clair, dans l'ordre), et les
    /// messages dont le minuteur est fini (sans clair), à retirer au lieu d'être rechiffrés.
    fn rechiffrer(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        l: &[Envoi],
    ) -> Result<(Vec<Envoi>, Vec<Id>), Erreur> {
        let mut faits: Vec<&Secret> = Vec::new();
        let (mut refaits, mut echus) = (Vec::new(), Vec::new());
        for e in l {
            match &e.clair {
                Some(clair) if !e.echu(cx.maintenant) => {
                    if !faits.contains(&clair) {
                        faits.push(clair);
                        let refait = self.chiffrer(cx, boite, clair.clone(), e.minuteur)?;
                        refaits.push(Envoi {
                            depuis: e.depuis,
                            echeance: e.echeance,
                            profil: e.profil,
                            ..refait
                        });
                    }
                }
                _ if e.minuteur != 0 => echus.push(e.id),
                _ => {}
            }
        }
        Ok((refaits, echus))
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
        let mut a_remettre = None;
        match r {
            Recu::Message { donnees, minuteur } => {
                x.actif = true;
                let env = enveloppe(&donnees);
                let doublon = env.is_some_and(|(_, id)| g.vus.contains(&id));
                if let Some((_, id)) = env.filter(|_| !doublon) {
                    x.vus.push(id);
                    let trop = x.vus.len().saturating_sub(VUS);
                    x.vus.drain(..trop);
                }
                if !doublon && !env.is_some_and(|(profil, _)| profil) {
                    a_remettre = Some((g.ik_autre, donnees, minuteur.map_or(0, |m| m as u8)));
                }
            }
            Recu::Commit {
                de_nous,
                notre_abandonne,
                externe,
            } => {
                if externe && !de_nous {
                    // Retour de l'autre par le point : il n'a jamais eu l'époque quittée ; nos
                    // messages de cette époque, en attente ou déjà remis, sont rechiffrés et
                    // renvoyés.
                    let ep = self.conv(boite)?.epoque();
                    let l = g.envois.iter().chain(&g.recents);
                    let vieux: Vec<Envoi> = l.filter(|e| e.epoque < ep).cloned().collect();
                    let (refaits, echus) = self.rechiffrer(cx, boite, &vieux)?;
                    x.envois.retain(|e| e.epoque >= ep);
                    pas.extend(refaits.iter().map(|e| Pas::Deposer(e.id)));
                    x.envois.extend(refaits);
                    expirer(&mut x, echus);
                } else if notre_abandonne {
                    x.envois.retain(|e| e.minuteur != 0);
                }
                if notre_abandonne {
                    pas.push_back(Pas::MettreAJour);
                }
                if de_nous {
                    x.retenus = None;
                }
                pas.push_back(Pas::Point);
            }
            Recu::EnCours | Recu::Ignore => {}
        }
        let x = self.garder(boite, &g, x)?;
        Ok(Lance::Ranger(Box::new(x), a_remettre, pas))
    }

    /// Rattrapage fini : messages en attente de plus d'une époque de retard rechiffrés depuis
    /// leur clair (rangés en dernier), Commits d'une époque passée retirés.
    fn a_jour(&mut self, cx: &Cx, boite: IdBoite, g: Conv) -> Result<Lance, Erreur> {
        let epoque = self.conv(boite)?.epoque();
        let vieux = |e: &Envoi| e.epoque + u64::from(e.minuteur != 0) < epoque;
        let l: Vec<Envoi> = g.envois.iter().filter(|e| vieux(e)).cloned().collect();
        if l.is_empty() {
            return Ok(Lance::Rien);
        }
        let (refaits, echus) = self.rechiffrer(cx, boite, &l)?;
        let mut x = g.clone();
        x.envois.retain(|e| !vieux(e));
        x.envois.extend(refaits);
        expirer(&mut x, echus);
        let x = self.garder(boite, &g, x)?;
        Ok(Lance::Ranger(Box::new(x), None, VecDeque::new()))
    }

    fn remettre(
        &mut self,
        boite: IdBoite,
        (ik, donnees, minuteur): (Ik, Secret, u8),
        out: &mut Vec<Action>,
    ) {
        self.numero += 1;
        if let Some(c) = self.cours.get_mut(&boite) {
            c.attente = Attente::Remise(self.numero);
        }
        out.push(Action::Message {
            remise: self.numero,
            ik,
            donnees,
            minuteur,
        });
    }

    fn remis(&mut self, cx: &Cx, remise: u64, ok: bool, out: &mut Vec<Action>) {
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
            return self.ranger(cx, boite, out);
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
        c.conv.purger_clairs(cx.maintenant);
        let mut v = c.conv.en_json();
        v["c"] = json!(self.compte);
        let octets = Zeroizing::new(serde_json::to_vec(&v).unwrap_or_default());
        effacer_json(&mut v);
        self.numero += 1;
        c.attente = Attente::Rangement(self.numero);
        let version = self.versions.get(&boite).copied().unwrap_or(0);
        out.push(Action::Ranger {
            ecriture: self.numero,
            boite,
            octets,
            version,
        });
    }

    fn range(&mut self, cx: &Cx, ecriture: u64, issue: Issue, out: &mut Vec<Action>) {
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
                Pas::MettreAJour => self
                    .mettre_a_jour(cx, boite, &g)
                    .map(|r| r.map(|(x, id)| (x, [Pas::Deposer(id)].into()))),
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
                Pas::Lacher => {
                    self.convs.remove(&boite);
                    self.points.remove(&boite);
                    self.transport(cx, transport::Evenement::Oublier { boite }, out);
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
                Fin::Rien => {}
                Fin::Reponse(demande) => out.push(Action::Reponse {
                    demande,
                    resultat: Err(e),
                }),
                Fin::Etape(etape) => self.fait(cx, etape, Issue::Echec, out),
            }
        }
    }

    // ------------------------------------------------------------ point de reprise, retour

    /// Point de reprise de l'époque courante, renvoyé (attente doublée jusqu'à 60 s) tant que
    /// l'erreur est passagère ; refus du moteur (Commit en attente : le point suit sa fusion) ou
    /// du serveur : abandonné jusqu'au Commit suivant.
    fn poser_point(&mut self, cx: &Cx, boite: IdBoite, attente: u64, out: &mut Vec<Action>) {
        self.points.remove(&boite);
        let (Some(c), Some(g)) = (self.convs.get(&boite), self.garde.convs.get(&boite)) else {
            return;
        };
        let (Ok(point), Ok(id)) = (c.point(&self.identite), nouvel_id()) else {
            return;
        };
        let ecriture = g.ecriture;
        self.points.insert(boite, (attente, Pose::Demande(id)));
        let e = transport::Evenement::PoserPoint {
            id,
            ecriture,
            point,
        };
        self.transport(cx, e, out);
    }

    fn reponse(&mut self, cx: &Cx, id: Id, resultat: Reponse, out: &mut Vec<Action>) {
        let pose = |p: &(u64, Pose)| matches!(p.1, Pose::Demande(i) if i == id);
        if let Some(boite) = self.points.iter().find(|(_, p)| pose(p)).map(|(b, _)| *b) {
            match self.points.get_mut(&boite) {
                Some(p) if resultat.is_err_and(passagere) => p.1 = Pose::Sommeil(cx.t + p.0),
                _ => {
                    self.points.remove(&boite);
                }
            }
            return;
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
        let r = Retour {
            ik,
            s_conv: s_conv.clone(),
            ecriture: *cles.ecriture(),
            apres,
            curseur,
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
                let ecriture = r.ecriture;
                self.transport(cx, transport::Evenement::LirePoint { id, ecriture }, out);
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
        let Some(r) = self.retours.get_mut(&boite) else {
            return;
        };
        let mut compte = true;
        match std::mem::replace(&mut r.phase, Phase::Rangement) {
            Phase::Lu(Ok(Resultat::PointInconnu)) => r.inconnues += 1,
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
                if let Some((c, commit)) = revenue
                    && let (Ok(lecture), Ok(id)) = (c.lecture(), nouvel_id())
                {
                    let e = transport::Evenement::Creer {
                        id,
                        ecriture: r.ecriture,
                        lecteurs: vec![lecture, c.lecture_autre()],
                        jeton: Vec::new(),
                    };
                    r.phase = Phase::Creation(id, Box::new(c), commit);
                    return self.transport(cx, e, out);
                }
            }
            Phase::Lu(Ok(_)) => r.inconnues = 0,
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
        let (ik, ecriture) = (r.ik, r.ecriture);
        let g = self.garde.convs.get(&boite).cloned();
        let g = g.unwrap_or_else(|| minimale(cx, ik, boite, ecriture));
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

    /// Retour sans point utilisable : fini (sa `fin` rendue, la conversation est perdue) après
    /// trois « boîte inconnue » de suite ou 24 h ; sinon nouvelle lecture après l'attente.
    fn borner(&mut self, cx: &Cx, boite: IdBoite) -> Option<Fin> {
        let r = self.retours.get_mut(&boite)?;
        let depuis = cx
            .maintenant
            .saturating_sub(r.debut.unwrap_or(cx.maintenant));
        if r.inconnues >= INCONNUES || depuis >= RETOUR_MAX {
            return self.retours.remove(&boite).map(|r| r.fin);
        }
        r.endormi = true;
        r.phase = Phase::Sommeil(cx.t + r.attente);
        None
    }

    /// Lecteurs reposés : gardés d'un bloc, la conversation, notre commit externe, puis nos
    /// messages en attente ou retenus d'un retour perdu, rechiffrés à l'époque atteinte, puis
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
        let g = g.unwrap_or_else(|| minimale(cx, r.ik, boite, r.ecriture));
        let attente: Vec<Envoi> = g
            .envois
            .iter()
            .chain(g.retenus.iter().flatten())
            .cloned()
            .collect();
        let (mut refaits, echus) = self.rechiffrer(cx, boite, &attente)?;
        if g.profil {
            refaits.push(self.envoi_profil(cx, boite)?);
        }
        let externe = self.sceller(cx, boite, commit)?;
        let c = self.conv(boite)?;
        let mut x = Conv {
            lecture: c.lecture().map_err(Erreur::Moteur)?,
            mls: c.exporter().map_err(Erreur::Moteur)?,
            curseur: r.curseur.unwrap_or(g.curseur),
            actif: g.actif || !refaits.is_empty(),
            maj: externe.depuis,
            profil: false,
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
        x.envois = [vec![externe], refaits].concat();
        expirer(&mut x, echus);
        let depots = x.envois.iter().map(|e| Pas::Deposer(e.id));
        let pas = [Pas::Abonner].into_iter().chain(depots).collect();
        Ok((x, pas))
    }

    // ------------------------------------------------------------ demandes de l'app

    fn rejoindre(&mut self, cx: &Cx, demande: u64, c: Conversation, out: &mut Vec<Action>) {
        let (ik, cles) = (*c.ik_autre(), c.cles());
        let nouvelle = || -> Result<Conv, Error> {
            Ok(Conv {
                lecture: c.lecture()?,
                mls: c.exporter()?,
                ..minimale(cx, ik, *cles.boite(), *cles.ecriture())
            })
        };
        let resultat = match nouvelle() {
            _ if self.statut != Statut::Ouverte => Err(Erreur::Arretee(self.statut)),
            Err(e) => Err(Erreur::Moteur(e)),
            Ok(g) => {
                let boite = g.boite;
                self.coffre.insert(ik, Zeroizing::new(*c.s_conv()));
                self.convs.insert(boite, c);
                let sorte = Sorte::Rejoindre(Box::new(g));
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
        donnees: Secret,
        minuteur: u8,
        out: &mut Vec<Action>,
    ) {
        let boite = self
            .garde
            .convs
            .iter()
            .find(|(_, g)| g.accepte && g.ik_autre == ik);
        let resultat = match boite {
            _ if !MINUTEURS_ENVOI.contains(&minuteur) => Err(Erreur::MinuteurRefuse),
            _ if self.statut != Statut::Ouverte => Err(Erreur::Arretee(self.statut)),
            None => Err(Erreur::ConversationInconnue),
            Some((b, _)) if self.retours.get(b).is_some_and(|r| r.endormi) => {
                Err(Erreur::RetourEnCours)
            }
            Some((boite, _)) => {
                let sorte = Sorte::Ecrire { donnees, minuteur };
                return self.ajouter(cx, *boite, sorte, Fin::Reponse(demande), out);
            }
        };
        out.push(Action::Reponse { demande, resultat });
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

    /// Commit de soi des conversations acceptées et actives, une heure après le précédent.
    fn entretenir(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let due = |g: &Conv| {
            g.accepte && g.actif && !g.perdue && cx.maintenant.saturating_sub(g.maj) >= HEURE
        };
        let l: Vec<IdBoite> = self
            .garde
            .convs
            .iter()
            .filter(|(_, g)| due(g))
            .map(|(b, _)| *b)
            .collect();
        for boite in l {
            let deja = |f: &VecDeque<Op>| f.iter().any(|o| matches!(o.sorte, Sorte::MettreAJour));
            if !self.files.get(&boite).is_some_and(deja) {
                self.ajouter(cx, boite, Sorte::MettreAJour, Fin::Rien, out);
            }
        }
    }
}
