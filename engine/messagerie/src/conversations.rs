//! Conversations à deux sur les boîtes, portées de `web/src/messagerie/conversations.ts`, sous la
//! forme du transport : des [`Evenement`]s entrent par [`Conversations::traiter`], des [`Action`]s
//! sortent. Cette machine tient le [`Transport`], l'état gardé et les conversations MLS du salon
//! (dont l'aléa est celui d'OpenMLS : les identifiants et les trames ne sont pas reproductibles).
//!
//! Première part : une opération à la fois par boîte, dans l'ordre ; changement de l'état MLS,
//! puis état gardé rangé d'un bloc ([`Action::Ranger`], réponse [`Evenement::Range`]), puis
//! seulement dépôt (« gardé avant envoyé ») ; une opération ratée oublie la conversation en
//! mémoire, relue de l'état rangé à la suivante. Étapes du transport répondues ici ; message
//! envoyé, profil dû, Commit de soi après une heure si des messages sont passés, copies en clair
//! effacées à l'échéance, [`Conversations::remise`].
//!
//! Le rangement est chiffré par l'app (trousseau du système) : elle écrit les octets de
//! [`Action::Ranger`] seulement si la version gardée est encore `version`, sinon répond
//! `Conflit`. Pas encore porté (parts suivantes) : retour par le point et rechiffrement au retour
//! de l'autre, demandes en cours, trames volatiles des appels, blocage. D'ici là : une demande
//! pas encore acceptée n'est pas ouverte ; une trame qui demanderait un retour échoue (la boîte
//! finit suspendue, rien n'est perdu) ; `Trou` et `Volatile` sont répondus sans effet.
use crate::garde::{Conv, Envoi, EtatEnvoi, Garde, Secret, echeance};
use crate::protocole::{Id, IdBoite};
use crate::regles::Ik;
use crate::transport::{self, Contexte, Etape, Issue, Raison, Signal, Transport};
use serde_json::{Value, json};
use shhdrop_salon::{
    Conversation, EN_TETE4_CONTROLE, EnTete4, Enveloppe, Error, IdentiteCompte, Message, Minuteur,
    Recu, Regle, decoder, effacer_json, encoder, nouvel_id,
};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use zeroize::Zeroizing;

const HEURE: u64 = 3_600_000;
const TIC: u64 = 60_000;
const ATTENTE_MIN: u64 = 1000;
const ATTENTE_MAX: u64 = 60_000;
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
    /// dû, abonnée, profil déposé, puis mise à jour.
    Rejoindre {
        demande: u64,
        conversation: Box<Conversation>,
    },
    /// Message (enveloppe du salon) pour `ik`, minuteur de [`MINUTEURS_ENVOI`].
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
    Ecrire { donnees: Secret, minuteur: u8 },
    MettreAJour,
    Retirer { id: Id, refus: Option<Raison> },
    Recevoir { rang: u64, trame: Vec<u8> },
    AJour,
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
}

enum Attente {
    Remise(u64),
    Rangement(u64),
}

/// Opération lancée : `None` si rien n'est à ranger ; sinon l'état à ranger, le message à
/// remettre avant, et ce qui suit le rangement.
type Lance = Option<(Conv, Option<(Ik, Secret, u8)>, VecDeque<Pas>)>;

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
            let (lecture, curseur, profil) = (g.lecture, g.curseur, g.profil);
            let ecoutee = g.accepte && !g.perdue;
            if !ecoutee || !m.charger(&boite) {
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
        let a = [
            self.reveil_transport,
            ouverte.then_some(self.tic),
            self.purge,
        ]
        .into_iter()
        .flatten()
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
                // Aucune requête dans cette part ; un envoi rejeté reste gardé, déposé au
                // prochain abonnement de sa boîte.
                transport::Action::Reponse { .. }
                | transport::Action::EnvoiRejete { .. }
                | transport::Action::VolatilPerdu { .. } => {}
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
                Sorte::AJour
            }
            Etape::Refus => {
                self.refusees.insert(boite);
                return self.fait(cx, etape, Issue::Ok, out);
            }
            Etape::Volatile { .. }
            | Etape::Trou
            | Etape::TropDeBoites
            | Etape::EnvoiRefuse { .. } => {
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
            let Some(op) = self.files.get_mut(&boite).and_then(VecDeque::pop_front) else {
                self.files.remove(&boite);
                return;
            };
            let purge = matches!(op.sorte, Sorte::Purger);
            let rend = matches!(op.sorte, Sorte::Ecrire { .. });
            match self.lancer(cx, boite, op.sorte) {
                Ok(Some((conv, remettre, pas))) => {
                    let attente = Attente::Rangement(0);
                    let cours = Cours {
                        fin: op.fin,
                        purge,
                        rend,
                        attente,
                        conv,
                        pas,
                        rendu: None,
                    };
                    self.cours.insert(boite, cours);
                    match remettre {
                        Some(a) => self.remettre(boite, a, out),
                        None => self.ranger(cx, boite, out),
                    }
                }
                Ok(None) => self.finir(cx, op.fin, None, out),
                Err(e) => self.echouer(cx, boite, op.fin, purge, e, out),
            }
        }
    }

    fn lancer(&mut self, cx: &Cx, boite: IdBoite, sorte: Sorte) -> Result<Lance, Erreur> {
        if let Sorte::Rejoindre(g) = sorte {
            return Ok(Some((*g, None, [Pas::Abonner, Pas::Profil].into())));
        }
        let Some(g) = self.garde.convs.get(&boite).cloned() else {
            return match sorte {
                Sorte::Retirer { .. } | Sorte::Recevoir { .. } | Sorte::AJour | Sorte::Purger => {
                    Ok(None)
                }
                _ => Err(Erreur::ConversationInconnue),
            };
        };
        let rien = VecDeque::new;
        match sorte {
            Sorte::Purger => return Ok(Some((g, None, rien()))),
            Sorte::Retirer { id, refus } => {
                let mut x = g;
                x.sortir(&id, refus);
                return Ok(Some((x, None, rien())));
            }
            Sorte::Recevoir { rang, trame } => return self.recevoir(boite, g, rang, &trame),
            _ => {}
        }
        if g.perdue {
            return Err(Erreur::Perdue);
        }
        if !self.charger(&boite) {
            return Err(Erreur::ConversationInconnue);
        }
        match sorte {
            Sorte::Profil => Ok(self.profil(cx, boite, &g)?.map(|(x, pas)| (x, None, pas))),
            Sorte::MettreAJour if cx.maintenant.saturating_sub(g.maj) < HEURE => Ok(None),
            Sorte::MettreAJour => Ok(self
                .mettre_a_jour(cx, boite, &g)?
                .map(|(x, id)| (x, None, [Pas::Deposer(id)].into()))),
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
                Ok(Some((
                    self.garder(boite, &g, x)?,
                    None,
                    [Pas::Deposer(id)].into(),
                )))
            }
            Sorte::AJour => self.a_jour(cx, boite, g),
            _ => Ok(None),
        }
    }

    fn conv(&mut self, boite: IdBoite) -> Result<&mut Conversation, Erreur> {
        self.convs
            .get_mut(&boite)
            .ok_or(Erreur::ConversationInconnue)
    }

    /// `x` avec l'état MLS courant ; les messages qu'il met en boîte vont aussi aux récents, qui
    /// ne gardent que ceux de l'époque courante.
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
        x.recents.retain(|e| e.epoque >= epoque);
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
        let envoi = Envoi {
            profil: true,
            ..self.chiffrer(cx, boite, clair, 1)?
        };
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
        let trames = c
            .sceller(EN_TETE4_CONTROLE, &commit)
            .map_err(Erreur::Moteur)?;
        let envoi = Envoi {
            id: nouvel_id().map_err(Erreur::Moteur)?,
            trames: trames.iter().map(|t| t.to_vec()).collect(),
            depuis: cx.maintenant,
            echeance: cx.maintenant,
            epoque: c.epoque(),
            clair: None,
            minuteur: 0,
            profil: false,
        };
        let id = envoi.id;
        let mut x = g.clone();
        x.envois.push(envoi);
        x.actif = false;
        x.maj = cx.maintenant;
        Ok(Some((self.garder(boite, g, x)?, id)))
    }

    fn recevoir(
        &mut self,
        boite: IdBoite,
        g: Conv,
        rang: u64,
        trame: &[u8],
    ) -> Result<Lance, Erreur> {
        // Sans état lisible : retour par le point (part suivante).
        if !self.charger(&boite) {
            return Err(Erreur::ConversationInconnue);
        }
        let r = match self.conv(boite)?.recevoir_trame(rang, trame) {
            Ok(r) => r,
            // Retour par le point (part suivante) : rien n'est rangé, la trame sera relue.
            Err(e @ (Error::EntreePerdue | Error::EpoquePerdue | Error::AutreAppareil)) => {
                return Err(Erreur::Moteur(e));
            }
            // Illisible, hostile, ou refus imprévu du moteur : seul son curseur compte.
            Err(_) => {
                self.convs.remove(&boite);
                return Ok(Some((Conv { curseur: rang, ..g }, None, VecDeque::new())));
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
                ..
            } => {
                if notre_abandonne {
                    x.envois.retain(|e| e.minuteur != 0);
                    pas.push_back(Pas::MettreAJour);
                }
                if de_nous {
                    x.retenus = None;
                }
            }
            Recu::EnCours | Recu::Ignore => {}
        }
        Ok(Some((self.garder(boite, &g, x)?, a_remettre, pas)))
    }

    /// Rattrapage fini : messages en attente de plus d'une époque de retard rechiffrés depuis
    /// leur clair (rangés en dernier), Commits d'une époque passée retirés.
    fn a_jour(&mut self, cx: &Cx, boite: IdBoite, g: Conv) -> Result<Lance, Erreur> {
        let epoque = self.conv(boite)?.epoque();
        let vieux = |e: &Envoi| e.epoque + u64::from(e.minuteur != 0) < epoque;
        if !g.envois.iter().any(vieux) {
            return Ok(None);
        }
        let mut x = g.clone();
        x.envois.retain(|e| !vieux(e));
        let mut faits: Vec<&Secret> = Vec::new();
        for e in g.envois.iter().filter(|e| vieux(e) && e.minuteur != 0) {
            match &e.clair {
                Some(clair) if !e.echu(cx.maintenant) => {
                    if !faits.contains(&clair) {
                        faits.push(clair);
                        let refait = self.chiffrer(cx, boite, clair.clone(), e.minuteur)?;
                        x.envois.push(Envoi {
                            depuis: e.depuis,
                            echeance: e.echeance,
                            profil: e.profil,
                            ..refait
                        });
                    }
                }
                _ => x.expires.push(e.id),
            }
        }
        let trop = x.expires.len().saturating_sub(EXPIRES);
        x.expires.drain(..trop);
        Ok(Some((self.garder(boite, &g, x)?, None, VecDeque::new())))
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
        self.convs.remove(&boite);
        if purge && self.statut == Statut::Ouverte {
            self.purge = Some(cx.t + self.attente_purge);
            self.attente_purge = (self.attente_purge * 2).min(ATTENTE_MAX);
        }
        match fin {
            Fin::Rien => {}
            Fin::Reponse(demande) => out.push(Action::Reponse {
                demande,
                resultat: Err(e),
            }),
            Fin::Etape(etape) => self.fait(cx, etape, Issue::Echec, out),
        }
    }

    // ------------------------------------------------------------ demandes de l'app

    fn rejoindre(&mut self, cx: &Cx, demande: u64, c: Conversation, out: &mut Vec<Action>) {
        let nouvelle = || -> Result<Conv, Error> {
            Ok(Conv {
                ik_autre: *c.ik_autre(),
                boite: *c.cles().boite(),
                ecriture: *c.cles().ecriture(),
                lecture: c.lecture()?,
                mls: c.exporter()?,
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
            })
        };
        let resultat = match nouvelle() {
            _ if self.statut != Statut::Ouverte => Err(Erreur::Arretee(self.statut)),
            Err(e) => Err(Erreur::Moteur(e)),
            Ok(g) => {
                let boite = g.boite;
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
