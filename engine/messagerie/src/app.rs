//! Machine de tête : le compte ouvert sur un appareil. Elle réunit le coffre de profil
//! ([`CoffreProfil`]), les contacts ([`Contacts`], qui tiennent le coffre privé et les
//! conversations), les appels ([`Appels`]) et le contenu des discussions ([`Discussions`])
//! derrière un seul `traiter` et un seul réveil. C'est elle que les apps appellent.
//!
//! - **Ouverture** ([`Evenement::Ouvrir`]), dans l'ordre : coffre de profil lu (le pseudo du
//!   compte vient de lui), coffre privé lu, inscription à l'annuaire au niveau gardé au coffre
//!   (« trouvable » pour un compte qui n'en a pas encore), conversations, appels et discussions
//!   ouverts.
//!   Une étape ratée arrête l'ouverture ([`Action::Ouverte`]) ; la refaire reprend.
//! - **Réveil** : [`Action::Reveiller`] porte la plus proche échéance des organes ; à
//!   [`Evenement::Heure`], chacun la reçoit ; une heure donnée trop tôt ne fait rien.
//! - **Appels** : les messages d'appel passent par les conversations, sans l'app ; un message
//!   d'appel ne vient jamais de l'app. Un contact bloqué, ou dont la conversation n'existe plus
//!   (bloqué par lui, boîte disparue, contact retiré ailleurs), n'a plus d'appel : celui en cours
//!   s'arrête, rien n'en reste.
//! - **Discussions** : les messages vont des conversations aux discussions et retour sans l'app,
//!   qui ne voit que des lignes et des gestes. Une discussion dont la conversation n'existe plus
//!   est effacée (D42-143, D42-150) ; perdue (panne), elle reste lisible.
//! - **Identités ajoutées** : chacune a ses conversations et ses discussions, ouvertes par
//!   [`Evenement::OuvrirIdentite`] ou à la création, lâchées dès qu'elle quitte le coffre
//!   (finie, supprimée) ; hors ligne, elles se lisent encore. Un seul appel à la fois pour toutes
//!   ([`Qui`]). La photo d'une identité partie quitte le coffre de profil ; si cette écriture rate, elle y reste.
//! - **Garde-fous** ([`crate::contrats`]) : l'app dit ce que le téléphone fait vraiment
//!   ([`Evenement::Constat`]) ; un écart est coupé tout de suite, puis de force. Les écarts qui durent
//!   sont gardés sur l'appareil ([`Action::Ecarts`]), jamais envoyés.
//! - **« Se déconnecter »** ([`Evenement::Fermer`]) : appels raccrochés, conversations fermées,
//!   coffres lâchés ; la machine ne garde plus rien et ne traite plus rien.
//!
//! - **Heure** (D42-218) : celle du serveur, jamais celle du téléphone ([`Moment`]). La plus tardive
//!   des dates reçues, plus le temps passé depuis à l'horloge monotone : une réponse lente ou
//!   rejouée ne la recule pas ; un saut de plus de 5 min attend d'être confirmé. Rien n'est ouvert
//!   avant la première.
//! - **Sans réseau après une relance** : l'app garde cette heure avec le compteur du
//!   téléphone et l'identifiant de son démarrage ([`Action::Ancre`]). Même démarrage : l'heure est
//!   exacte, les fils gardés se lisent dès [`Evenement::Ouvrir`], ce qui est échu en est parti avant,
//!   le reste part à son heure ; ce qu'on écrit attend l'ouverture. Téléphone redémarré, ou compteur
//!   qui recule : [`Erreur::SansHeure`], rien ne se montre jusqu'au réseau, mais l'effacement
//!   continue à l'heure au moins ([`crate::hors_ligne`]). Le serveur ne peut alors rien vérifier
//!   (session, compte) : rien d'autre n'est ouvert.
//!
//! Les demandes de l'app sont numérotées sous 2^62 : au-dessus, les numéros sont ceux de la
//! machine.
use crate::annuaire::Niveau;
use crate::appels::{self, Appels, Qui, Vue};
use crate::coffres::{
    self, Bouclier, Coffre, ErreurEcriture, IdIdentite, Prive, Profil, Telephone,
};
use crate::contacts::{self, Contacts, Geste};
use crate::contrats::{self, Constat, Contrat, Coupe, Ecarts, Veilleur};
use crate::conversations::{self, Conversations, Cx, Enregistrement};
use crate::discussions::{self, Discussions};
use crate::fil::{Etat, Ligne};
use crate::garde::{Secret, liste, octets};
use crate::hors_ligne::{ANCRE_MS, Ancre};
use crate::preuve::ClePub;
use crate::profil::{self, Changement, CoffreProfil};
use crate::protocole::IdBoite;
use crate::regles::Ik;
use crate::transport::Issue;
use serde_json::{Value, json};
use shhdrop_core::encoding::b64u;
use shhdrop_salon::effacer_json;
use std::collections::{BTreeMap, BTreeSet};
use zeroize::Zeroizing;

/// Numéros de la machine : messages d'appel et identifiants du relais demandés aux
/// conversations.
const TETE: u64 = 1 << 62;
/// Étapes de l'ouverture.
const OUVERTURE: u64 = TETE | 1 << 61;
/// Envois des discussions demandés aux conversations.
const FIL: u64 = TETE | 1 << 60;
/// Bouclier perdu, à écrire au coffre.
const BOUCLIER: u64 = TETE | 1 << 58;
/// Copies en clair effacées, conversations pas ouvertes.
const PURGE: u64 = TETE | 1 << 57;
/// Avant de refaire une de ces écritures.
const ATTENTE_PURGE: u64 = 5_000;
/// Photo d'une identité partie, retirée du profil.
const PHOTO: u64 = TETE | 1 << 59;

/// Ce téléphone, déclaré au coffre de profil.
const TELEPHONE: u64 = TETE | 1 << 56;

/// Une identité : aucune pour la première.
pub type Soi = Option<IdIdentite>;

/// Ce que l'app fournit à chaque événement. L'horloge murale du téléphone n'y est pas.
#[derive(Clone, Copy)]
pub struct Moment {
    /// Horloge monotone (ms), qui compte aussi la veille : `mach_continuous_time` sur iOS,
    /// `SystemClock.elapsedRealtime` sur Android ; jamais `Stopwatch` de Dart, qui s'y arrête.
    pub t: u64,
    /// En-tête `Date` (ms depuis 1970) de la dernière réponse du serveur depuis le lancement de
    /// l'app, celle que porte l'événement comprise : annuaire, coffres, ouverture du WebSocket. Une
    /// ancienne, redite, ne gêne pas.
    pub date_ms: Option<u64>,
    /// Tirage neuf du générateur du système ([`Cx::alea`]).
    pub alea: u16,
}

pub struct Ouverture {
    /// Coffre de profil : [`Coffre::ouvrir`] avec le plus grand numéro et la copie gardés sur l'appareil,
    /// ou [`Coffre::creer`] avec le profil d'un compte neuf.
    pub profil: Coffre<Profil>,
    /// Coffre privé, de même.
    pub prive: Coffre<Prive>,
    /// Enregistrement de l'appareil déchiffré par l'app ; absent ou illisible : vide.
    pub appareil: Option<Secret>,
    /// Empreinte du compte (enregistrements des conversations).
    pub compte: String,
    pub enregistrements: Vec<Enregistrement>,
    /// Enregistrements des discussions, déchiffrés par l'app.
    pub discussions: Vec<discussions::Enregistrement>,
    /// Hôte du site : seul émetteur de jetons accepté.
    pub hote: String,
    /// Réserve de jetons gardée, déchiffrée par l'app ; absente ou illisible : vide.
    pub jetons: Option<Secret>,
    /// Notes de départ gardées (`contacts::Action::Depart`), déchiffrées par l'app.
    pub departs: Vec<(IdIdentite, Secret)>,
    /// Écarts gardés ([`Action::Ecarts`]) ; absents : aucun.
    pub ecarts: Vec<u8>,
    /// Ce téléphone ([`Telephone::declare`]), montré sur le site.
    pub telephone: Telephone,
    /// [`Action::Ancre`] gardée, déchiffrée par l'app ; absente ou illisible : vide.
    pub ancre: Option<Secret>,
    /// [`Action::HorsLigne`] gardé, de même.
    pub hors_ligne: Option<Secret>,
    /// Identifiant du démarrage du téléphone : `kern.bootsessionuuid` sur iOS,
    /// `Settings.Global.BOOT_COUNT` sur Android ; `None` s'il est inconnu : rien ne se montre sans
    /// réseau. Jamais l'heure du démarrage : elle suit l'horloge murale.
    pub demarrage: Option<String>,
}

/// Une date est entière en secondes : l'heure gardée peut retarder d'autant.
const DATE_MS: u64 = 1000;
/// Avance d'une réponse sur l'heure connue qui n'est plus un simple retard de la précédente.
const SAUT_MS: u64 = 5 * 60_000;
const CONFIRME_MS: u64 = 60_000;
/// Écart entre deux réponses d'accord.
const ACCORD_MS: u64 = 10_000;

/// De quoi montrer les fils gardés sans réseau ([`Action::HorsLigne`]).
#[derive(Default)]
struct HorsLigne {
    /// Pseudo de chaque contact, toutes identités comprises : le coffre privé est au serveur.
    noms: BTreeMap<Ik, String>,
    /// Coches « Vu » coupées : un accusé écrit sans réseau respecte ce choix.
    vu_masque: bool,
}

impl HorsLigne {
    fn en_octets(&self, compte: &str) -> Secret {
        let noms = self.noms.iter().map(|(ik, x)| json!([b64u(ik), x]));
        let mut v = json!({
            "c": compte,
            "noms": noms.collect::<Vec<_>>(),
            "vu_masque": self.vu_masque,
        });
        let octets = Secret::new(v.to_string().into_bytes());
        effacer_json(&mut v);
        octets
    }

    /// `None` : illisible ou d'un autre compte.
    fn lire(o: &[u8], compte: &str) -> Option<Self> {
        let mut v: Value = serde_json::from_slice(o).ok()?;
        let lu = Self::de_json(&v, compte);
        effacer_json(&mut v);
        lu
    }

    fn de_json(v: &Value, compte: &str) -> Option<Self> {
        let nom = |x: &Value| {
            let ik = octets(x.get(0)?)?.try_into().ok()?;
            Some((ik, x.get(1)?.as_str()?.to_owned()))
        };
        (v.get("c")? == compte).then_some(HorsLigne {
            noms: liste(v.get("noms")?, nom)?.into_iter().collect(),
            vu_masque: v.get("vu_masque")?.as_bool()?,
        })
    }
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Erreur {
    /// Coffre de profil illisible (hors ligne, session expirée, numéro en retour arrière…).
    Profil(ErreurEcriture),
    /// Coffre privé ou inscription.
    Contacts(contacts::Erreur),
    /// Aucune réponse datée du serveur, et téléphone redémarré depuis la dernière : l'heure exacte
    /// est inconnue, l'app attend le réseau. Garder la machine et ses réveils : elle efface encore.
    SansHeure,
    /// Ouverture déjà en cours, ou déjà faite.
    EnCours,
    Ferme,
}

pub enum Evenement {
    /// Ouvre le compte ; fin par [`Action::Ouverte`].
    Ouvrir {
        demande: u64,
    },
    /// Refusés (rien ne se passe), `De` compris : `Heure`, `Fermer`, `OuvrirIdentite`
    /// ([`Evenement::OuvrirIdentite`]), et pour les conversations `Heure`,
    /// `ReseauRevenu`, `ArrierePlan`, `PremierPlan`, `Fermer`, `SignalerAppel`, `Relais`,
    /// `Fichier`, `Ecrire`, `Oublier`, `Remis`, que la machine donne elle-même.
    Contacts(contacts::Evenement),
    /// `contacts::Evenement::OuvrirIdentite`, avec les discussions gardées de l'identité. Compte pas
    /// ouvert : `IdentiteAbsente`, et ses fils se lisent si l'heure est connue ; à refaire une fois
    /// le compte ouvert, avec les enregistrements relus.
    OuvrirIdentite {
        demande: u64,
        id: IdIdentite,
        appareil: Option<Secret>,
        enregistrements: Vec<Enregistrement>,
        discussions: Vec<discussions::Enregistrement>,
    },
    /// Refusé : `Fermer`.
    Profil(profil::Evenement),
    /// Gestes (`Appeler`, `Decrocher`, `Refuser`, `Raccrocher`, `Micro`, `Camera`) et ce que
    /// l'app rend du micro et de WebRTC (`Media`, `Decrit`, `Candidat`, `Lien`) ; les autres
    /// sont refusés.
    Appels(appels::Evenement),
    /// Refusés : `Recu`, `Donne`, `Serveur`, `Reseau`, `Heure`, `ArrierePlan`, `Oublier`.
    Discussions(discussions::Evenement),
    /// De même, pour une identité ajoutée ; ignoré si elle n'est pas ouverte.
    DiscussionsDe {
        id: IdIdentite,
        evenement: discussions::Evenement,
    },
    /// Ce que le téléphone fait à cet instant, toutes les actions reçues finies : lu auprès du
    /// système, jamais déduit de ce que l'app a demandé. Deux fois par seconde tant qu'un appel est
    /// connu, qu'un micro ou une caméra est pris ou qu'un son d'appel est joué, et à chacun de ces
    /// changements ; aussi après « Se déconnecter ».
    Constat(Constat),
    /// L'heure d'un [`Action::Reveiller`] est passée.
    Heure,
    ReseauRevenu,
    /// L'app n'est plus à l'écran (pas pour la fenêtre de Face ID) : les messages protégés ouverts
    /// sont effacés.
    ArrierePlan,
    /// Le coffre privé est relu.
    PremierPlan,
    /// Verrou d'ouverture levé par la personne (D42-199) : [`discussions::Evenement::Deverrouillee`].
    Deverrouillee,
    /// « Se déconnecter ».
    Fermer,
}

pub enum Action {
    /// Fin d'un [`Evenement::Ouvrir`].
    Ouverte {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    /// Jamais `Reveiller` ; des conversations, `De` compris, jamais `Reveiller`, `Appel` ni
    /// `Message`. `Depart` : les discussions de l'identité s'effacent aussi, d'un bloc avec le reste.
    Contacts(contacts::Action),
    /// Coffre de profil : `Lire`, `Sceller`, `Retenir`, et `Fait` pour les demandes de l'app.
    Profil(coffres::Action),
    /// Jamais `Reveiller`, `Signaler` ni `Relais`.
    Appels(appels::Action),
    /// Jamais `Remis`, `Ecrire`, `Oublier`, `Serveur` ni `Reveiller`.
    Discussions(discussions::Action),
    DiscussionsDe {
        id: IdIdentite,
        action: discussions::Action,
    },
    /// Couper ce que le téléphone fait en trop. Aucune réponse : le [`Evenement::Constat`] suivant.
    Couper(Coupe),
    /// Garder ces écarts à la place des précédents, sur l'appareil seulement ; effacés par
    /// « Se déconnecter ».
    Ecarts { octets: Vec<u8> },
    /// Garder ces octets, chiffrés, à la place des précédents ; effacés par « Se déconnecter ».
    HorsLigne { octets: Secret },
    /// De même : l'heure et le compteur, sans nom ni contenu, sous une clé à part, lisible téléphone
    /// verrouillé ([`crate::hors_ligne::reprendre`]). Une fois par heure au moins, et en quittant
    /// l'app.
    Ancre { octets: Secret },
    /// Envoyer [`Evenement::Heure`] à `a` (horloge monotone) ; remplace le réveil demandé avant.
    Reveiller { a: u64 },
}

/// Ce qui ouvre les contacts, en attendant le pseudo.
struct Depart {
    prive: Coffre<Prive>,
    appareil: Option<Secret>,
    enregistrements: Vec<Enregistrement>,
    hote: String,
    jetons: Option<Secret>,
    departs: Vec<(IdIdentite, Secret)>,
}

pub struct App {
    /// Heure du serveur moins l'horloge monotone (ms) ; 0 : inconnue.
    ecart: u64,
    /// Saut pas encore confirmé : compteur, et `ecart` dit.
    saut: Option<(u64, u64)>,
    profil: CoffreProfil,
    depart: Option<Depart>,
    contacts: Option<Contacts>,
    appels: Option<Appels>,
    compte: String,
    /// Enregistrements des discussions, jusqu'à leur ouverture.
    gardees: BTreeMap<Soi, Vec<discussions::Enregistrement>>,
    /// Copies en clair des identités ajoutées, jusqu'à leur ouverture complète.
    copies: BTreeMap<IdIdentite, Vec<Enregistrement>>,
    /// Leurs effacements en cours d'écriture, et les octets d'avant.
    purges: BTreeMap<u64, (Soi, IdBoite, Secret)>,
    purge: u64,
    /// Cachées tant que l'heure exacte est inconnue.
    discussions: BTreeMap<Soi, Discussions>,
    /// Boucliers posés ou perdus, en cours d'écriture au coffre.
    boucliers: BTreeMap<u64, Qui>,
    /// Clé de puce de chaque identité, depuis l'ouverture : jamais la même pour deux.
    puces: BTreeMap<Soi, ClePub>,
    /// Ouverture en cours.
    ouverture: Option<u64>,
    /// Échéances des contacts (plusieurs), des conversations, des appels, des discussions ; celle
    /// dite à l'app.
    reveils: BTreeSet<u64>,
    reveils_conv: BTreeMap<Soi, u64>,
    reveil_appels: Option<u64>,
    reveils_fil: BTreeMap<Soi, u64>,
    reveil: Option<u64>,
    veilleur: Veilleur,
    ecarts: Ecarts,
    telephone: Telephone,
    demarrage: Option<String>,
    /// Heure que l'appareil gardait, reprise au premier événement.
    gardee: Option<Ancre>,
    ancre: Ancre,
    /// Compteur à la dernière écriture de `ancre` depuis ce démarrage.
    posee: Option<u64>,
    hors_ligne: HorsLigne,
    ferme: bool,
}

impl App {
    pub fn nouvelle(o: Ouverture) -> Self {
        let gardee = o.ancre.and_then(|x| Ancre::lire(&x, &o.compte));
        let hors_ligne = o.hors_ligne.and_then(|x| HorsLigne::lire(&x, &o.compte));
        Self {
            ecart: 0,
            saut: None,
            profil: CoffreProfil::ouvrir(o.profil),
            depart: Some(Depart {
                prive: o.prive,
                appareil: o.appareil,
                enregistrements: o.enregistrements,
                hote: o.hote,
                jetons: o.jetons,
                departs: o.departs,
            }),
            contacts: None,
            appels: None,
            compte: o.compte,
            gardees: BTreeMap::from([(None, o.discussions)]),
            copies: BTreeMap::new(),
            purges: BTreeMap::new(),
            purge: PURGE,
            discussions: BTreeMap::new(),
            boucliers: BTreeMap::new(),
            puces: BTreeMap::new(),
            ouverture: None,
            reveils: BTreeSet::new(),
            reveils_conv: BTreeMap::new(),
            reveil_appels: None,
            reveils_fil: BTreeMap::new(),
            reveil: None,
            veilleur: Veilleur::default(),
            ecarts: Ecarts::lire(&o.ecarts),
            telephone: o.telephone,
            demarrage: o.demarrage,
            gardee,
            ancre: Ancre::default(),
            posee: None,
            hors_ligne: hors_ligne.unwrap_or_default(),
            ferme: false,
        }
    }

    /// Heure du serveur (ms depuis 1970) à l'heure monotone `t`, pour les heures affichées ; rien
    /// avant sa première réponse.
    pub fn heure(&self, t: u64) -> Option<u64> {
        (self.ecart > 0).then(|| t.saturating_add(self.ecart))
    }

    /// Saut d'heure vers `lu` : cru seulement si une réponse d'au moins [`CONFIRME_MS`] plus tard dit
    /// la même chose (redite, une date retarde, donc ne confirme rien). L'erreur d'une réponse
    /// n'efface donc rien ; une heure crue ne recule jamais.
    fn confirme(&mut self, t: u64, lu: u64) -> bool {
        match self.saut {
            Some((depuis, dit)) if lu.abs_diff(dit) <= ACCORD_MS => t >= depuis + CONFIRME_MS,
            _ => {
                self.saut = Some((t, lu));
                false
            }
        }
    }

    /// Avec l'heure du serveur, au moins si l'exacte est inconnue ; vrai : elle vient d'avancer.
    fn dater(&mut self, m: &Moment) -> (Cx, bool) {
        if let Some(mut a) = self.gardee.take() {
            self.posee = a.reprendre(m.t, &self.demarrage).then_some(a.t);
            self.ecart = if a.exacte { a.ecart } else { 0 };
            self.ancre = a;
        }
        let avant = self.ecart;
        // Une date est toujours un peu en retard (trajet, seconde entière) : la plus tardive est la
        // plus juste.
        let lu = m.date_ms.map_or(0, |d| d.saturating_sub(m.t));
        if avant == 0 || lu <= avant + SAUT_MS || self.confirme(m.t, lu) {
            self.ecart = avant.max(lu);
        }
        let cx = Cx {
            t: m.t,
            maintenant: (self.heure(m.t)).unwrap_or_else(|| self.ancre.heure(m.t)),
            alea: m.alea,
        };
        (cx, self.ecart > avant)
    }

    /// Profil lu ou écrit en dernier ; rien avant l'ouverture ni après « Se déconnecter ».
    pub fn profil(&self) -> Option<&Profil> {
        self.profil.valeur()
    }

    /// Pseudo du contact `ik` gardé sur l'appareil, pour les fils lus sans réseau.
    pub fn nom_garde(&self, ik: &Ik) -> Option<&str> {
        let noms = (self.ecart > 0).then_some(&self.hors_ligne.noms);
        noms?.get(ik).map(String::as_str)
    }

    /// Coffre privé à montrer : lu en dernier, ou celui que l'appareil garde, sans réseau, si l'heure est exacte.
    pub fn prive(&self) -> Option<&Prive> {
        let garde = || self.depart.as_ref()?.prive.gardee();
        let p = self
            .contacts
            .as_ref()
            .map_or_else(garde, Contacts::prive_garde);
        p.filter(|_| self.ecart > 0)
    }

    /// Contacts, une fois le profil lu : coffre privé, conversations, QR, code de sécurité.
    pub fn contacts(&self) -> Option<&Contacts> {
        self.contacts.as_ref()
    }

    /// Appel avec `qui` à l'heure `t` (horloge monotone), s'il y en a un.
    pub fn appel(&self, qui: &Qui, t: u64) -> Option<Vue> {
        self.appels.as_ref()?.de(qui, t)
    }

    /// Ce que le téléphone peut faire au plus ([`Appels::permis`]) ; sans compte ouvert : rien.
    pub fn permis(&self) -> Constat {
        let m = self.appels.as_ref();
        m.map_or(Constat::default(), Appels::permis)
    }

    /// Contrats que l'état de la machine rompt : toujours vide, sinon c'est un bug.
    pub fn contrats(&self, t: u64) -> Vec<Contrat> {
        if self.ferme {
            let vide = self.contacts.is_none() && self.appels.is_none();
            let vide = vide && self.discussions.is_empty() && self.profil.valeur().is_none();
            let vide = vide && self.boucliers.is_empty() && self.veilleur.durees.is_empty();
            return if vide && self.ecarts.liste().is_empty() {
                Vec::new()
            } else {
                vec![Contrat::Deconnecter]
            };
        }
        let m = self.appels.as_ref();
        let mut l = m.map_or(Vec::new(), |m| contrats::appels(m, t));
        let cx = Cx {
            t,
            maintenant: self.heure(t).unwrap_or(0),
            alea: 0,
        };
        l.extend(self.contrats_messages(&cx));
        l
    }

    fn contrats_messages(&self, cx: &Cx) -> Vec<Contrat> {
        let mut l = Vec::new();
        let p = self.contacts.as_ref().and_then(Contacts::prive);
        for (soi, d) in &self.discussions {
            let (Some(c), Some(p)) = (self.conversations(*soi), p) else {
                continue;
            };
            l.extend(contrats::messages(d, c, cx));
            let reste = |ik| c.en_conversation(ik) || d.avec().any(|x| x == ik);
            if p.bloques.iter().any(|ik| reste(ik) && c.soldee(ik)) {
                l.push(Contrat::Bloquer);
            }
        }
        l
    }

    /// Écarts constatés sur cet appareil : contrat et heure, pour un message d'aide que la personne
    /// envoie elle-même.
    pub fn ecarts(&self) -> &[(Contrat, u64)] {
        self.ecarts.liste()
    }

    /// Contenu des discussions, une fois le compte ouvert, ou sans réseau si l'heure est exacte.
    pub fn discussions(&self) -> Option<&Discussions> {
        self.visibles(None)
    }

    /// Discussions d'une identité ajoutée ouverte.
    pub fn discussions_de(&self, id: IdIdentite) -> Option<&Discussions> {
        self.visibles(Some(id))
    }

    fn visibles(&self, soi: Soi) -> Option<&Discussions> {
        self.discussions.get(&soi).filter(|_| self.ecart > 0)
    }

    /// Bouclier à montrer : perdu dès qu'une preuve échoue, avant même que le coffre soit écrit ;
    /// caché tant qu'un contact revenu n'a pas prouvé son téléphone.
    pub fn bouclier(&self, identite: Soi, ik: &Ik) -> Option<&Bouclier> {
        let b = self.au_coffre(identite, ik)?;
        let d = self.discussions.get(&identite);
        if d.is_some_and(|d| d.suspect(ik)) {
            return Some(&Bouclier::Perdu);
        }
        let cache = *b != Bouclier::Perdu && d.is_some_and(|d| d.attend_telephone(ik));
        (!cache).then_some(b)
    }

    fn au_coffre(&self, identite: Soi, ik: &Ik) -> Option<&Bouclier> {
        let l = &self.prive()?.jeu(identite)?.contacts;
        l.iter().find(|c| c.ik() == ik)?.bouclier()
    }

    fn telephone_reconnu(&self, identite: Soi, ik: &Ik) -> Option<ClePub> {
        match self.au_coffre(identite, ik)? {
            Bouclier::Reconnue(r) => Some(*r.telephone()),
            Bouclier::Perdu => None,
        }
    }

    pub fn traiter(&mut self, m: &Moment, e: Evenement) -> Vec<Action> {
        use contacts::Evenement as C;
        use conversations::Evenement as V;
        let (cx, avance) = self.dater(m);
        let cx = &cx;
        let mut out = Vec::new();
        if self.ferme {
            match e {
                Evenement::Ouvrir { demande } => {
                    let resultat = Err(Erreur::Ferme);
                    out.push(Action::Ouverte { demande, resultat });
                }
                // Micro ouvert pendant qu'on se déconnectait.
                Evenement::Appels(appels::Evenement::Media {
                    essai,
                    camera: Some(_),
                }) => out.push(Action::Appels(appels::Action::Lacher { essai })),
                Evenement::Constat(fait) => {
                    let r = self.veilleur.constater(cx.t, &fait, &Constat::default());
                    out.extend(r.map(|r| Action::Couper(r.coupe)));
                }
                _ => {}
            }
            return out;
        }
        // Ce qui vient d'échoir s'en va avant tout, même si le réveil n'est pas venu (app figée).
        if avance {
            self.sonner(cx, &mut out);
        } else if self.reveil.is_some_and(|a| a <= cx.t) {
            self.purger(cx, &mut out);
            self.a_chacune(cx, || discussions::Evenement::Heure, &mut out);
        }
        let premier_plan = matches!(e, Evenement::PremierPlan);
        let arriere_plan = matches!(e, Evenement::ArrierePlan);
        match e {
            Evenement::Ouvrir { demande } => self.ouvrir(cx, demande, &mut out),
            Evenement::Contacts(e) => {
                let (soi, e) = match e {
                    C::De { id, evenement } => (Some(id), *evenement),
                    e => (None, e),
                };
                if let C::Conversations(V::Range { ecriture, issue }) = &e
                    && let Some(p) = self.purges.remove(ecriture)
                {
                    if *issue != Issue::Ok {
                        self.purge_ratee(cx, p);
                    }
                } else if permis(&e) {
                    // Bloquer : l'appel avec lui s'arrête tout de suite, rien n'en reste.
                    if let C::Conversations(V::Bloquer { ik, .. })
                    | C::Signaler {
                        ik,
                        puis: Some(Geste::Bloquer { .. }),
                        ..
                    } = &e
                    {
                        let qui = Qui {
                            identite: soi,
                            ik: *ik,
                        };
                        self.aux_appels(cx, appels::Evenement::Oublier { qui }, &mut out);
                    }
                    if let C::Reconnaitre { demande, reconnue } = &e {
                        let (identite, ik) = (soi, *reconnue.ik());
                        self.boucliers.insert(*demande, Qui { identite, ik });
                    }
                    self.aux_contacts(cx, soi, e, &mut out);
                }
            }
            Evenement::OuvrirIdentite {
                demande,
                id,
                appareil,
                enregistrements,
                discussions,
            } => {
                let ouvert = self.appels.is_some();
                let neuve = !self.discussions.contains_key(&Some(id));
                let lire = neuve && cx.maintenant > 0 && (!ouvert || self.encore_la(id));
                if lire {
                    self.gardees.insert(Some(id), discussions);
                    self.ouvrir_discussions(cx, Some(id), None, &mut out);
                }
                // Pas avant le compte : ses messages n'auraient pas de discussion où arriver.
                if !ouvert {
                    if lire {
                        self.copies.insert(id, enregistrements);
                        self.purger(cx, &mut out);
                        self.garder(cx, false, &mut out);
                        self.reveiller(&mut out);
                    }
                    let resultat = Err(contacts::Erreur::IdentiteAbsente);
                    let a = contacts::Action::Identite { demande, resultat };
                    out.push(Action::Contacts(a));
                    return out;
                }
                self.copies.remove(&id);
                let e = C::OuvrirIdentite {
                    demande,
                    id,
                    appareil,
                    enregistrements,
                };
                self.aux_contacts(cx, None, e, &mut out);
            }
            Evenement::Profil(profil::Evenement::Fermer) => {}
            Evenement::Profil(e) => self.au_profil(cx, e, &mut out),
            Evenement::Appels(e) => {
                use appels::Evenement as A;
                let permis = matches!(
                    e,
                    A::Appeler { .. }
                        | A::Decrocher { .. }
                        | A::Refuser { .. }
                        | A::Raccrocher { .. }
                        | A::Micro { .. }
                        | A::Camera { .. }
                        | A::Enregistrer { .. }
                        | A::Accorder { .. }
                        | A::Media { .. }
                        | A::Taire { .. }
                        | A::Decrit { .. }
                        | A::Candidat { .. }
                        | A::Lien { .. }
                );
                if permis {
                    self.aux_appels(cx, e, &mut out);
                }
            }
            Evenement::Constat(fait) => self.constater(cx, &fait, &mut out),
            Evenement::Discussions(e) => self.geste(cx, None, e, &mut out),
            Evenement::DiscussionsDe { id, evenement } => {
                self.geste(cx, Some(id), evenement, &mut out)
            }
            Evenement::Heure => self.sonner(cx, &mut out),
            Evenement::ReseauRevenu => {
                self.aux_conversations(cx, || V::ReseauRevenu, &mut out);
                self.a_chacune(cx, || discussions::Evenement::Reseau, &mut out);
            }
            Evenement::ArrierePlan => {
                self.a_chacune(cx, || discussions::Evenement::ArrierePlan, &mut out);
                self.aux_conversations(cx, || V::ArrierePlan, &mut out);
            }
            Evenement::PremierPlan => {
                self.aux_conversations(cx, || V::PremierPlan, &mut out);
                self.a_chacune(cx, || discussions::Evenement::Reseau, &mut out);
                self.declarer(cx, &mut out);
            }
            Evenement::Deverrouillee => {
                self.a_chacune(cx, || discussions::Evenement::Deverrouillee, &mut out)
            }
            Evenement::Fermer => self.fermer(cx, &mut out),
        }
        self.suivre(cx, &mut out);
        self.garder(cx, arriere_plan, &mut out);
        self.veiller(cx, premier_plan, &mut out);
        self.reveiller(&mut out);
        out
    }

    /// Chacun fait ce qui est dû. Conversations, appels et discussions redisent leur échéance à
    /// chaque heure reçue.
    fn sonner(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        self.reveil = None;
        self.reveil_appels = None;
        self.reveils_conv.clear();
        self.reveils_fil.clear();
        self.reveils.retain(|a| *a > cx.t);
        self.purger(cx, out);
        self.aux_contacts(cx, None, contacts::Evenement::Heure, out);
        self.aux_conversations(cx, || conversations::Evenement::Heure, out);
        self.aux_appels(cx, appels::Evenement::Heure, out);
        self.a_chacune(cx, || discussions::Evenement::Heure, out);
    }

    // ------------------------------------------------------------ garde-fous

    fn noter(&mut self, cx: &Cx, contrat: Contrat, out: &mut Vec<Action>) {
        let octets = self.ecarts.noter(contrat, cx.maintenant);
        out.extend(octets.map(|octets| Action::Ecarts { octets }));
    }

    fn constater(&mut self, cx: &Cx, fait: &Constat, out: &mut Vec<Action>) {
        let permis = self.permis();
        let Some(r) = self.veilleur.constater(cx.t, fait, &permis) else {
            return;
        };
        out.push(Action::Couper(r.coupe));
        if let Some(contrat) = r.contrat {
            self.noter(cx, contrat, out);
        }
        let qui = self.appels.as_ref().and_then(Appels::en_cours);
        if let Some(qui) = qui.filter(|_| r.raccroche) {
            self.aux_appels(cx, appels::Evenement::Raccrocher { qui }, out);
        }
    }

    /// Après chaque événement : contrats des appels ; ceux des messages au premier plan.
    fn veiller(&mut self, cx: &Cx, premier_plan: bool, out: &mut Vec<Action>) {
        let Some(m) = &self.appels else {
            return;
        };
        let mut rompus = contrats::appels(m, cx.t);
        let trop = self.veilleur.durer(m, cx.t);
        if premier_plan {
            rompus.extend(self.contrats_messages(cx));
        }
        if let Some((contrat, qui)) = trop {
            rompus.push(contrat);
            let sonnerie = self.appel(&qui, cx.t).and_then(|v| v.sonnerie);
            self.aux_appels(cx, appels::Evenement::Oublier { qui }, out);
            let manque = sonnerie.map(|video| appels::Action::Manque { qui, video });
            out.extend(manque.map(Action::Appels));
        }
        for contrat in rompus {
            self.noter(cx, contrat, out);
        }
    }

    // ------------------------------------------------------------ ouverture

    fn ouvrir(&mut self, cx: &Cx, demande: u64, out: &mut Vec<Action>) {
        if self.ouverture.is_some() || self.appels.is_some() {
            let resultat = Err(Erreur::EnCours);
            return out.push(Action::Ouverte { demande, resultat });
        }
        self.ouverture = Some(demande);
        if cx.maintenant > 0 && self.discussions.is_empty() {
            self.ouvrir_discussions(cx, None, None, out);
            self.purger(cx, out);
        }
        if self.profil.valeur().is_some() {
            return self.profil_lu(cx, out);
        }
        let demande = OUVERTURE;
        self.au_profil(cx, profil::Evenement::Relire { demande }, out);
    }

    /// Le pseudo est connu : contacts ouverts, coffre privé lu.
    fn profil_lu(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        if self.ecart == 0 {
            return self.ouverte(Err(Erreur::SansHeure), out);
        }
        let pseudo = self.profil.valeur().map(|p| p.pseudo.clone());
        if let (Some(pseudo), Some(d)) = (pseudo, self.depart.take()) {
            self.contacts = Some(Contacts::ouvrir(contacts::Ouverture {
                coffre: d.prive,
                appareil: d.appareil,
                pseudo,
                compte: self.compte.clone(),
                enregistrements: d.enregistrements,
                hote: d.hote,
                jetons: d.jetons,
                departs: d.departs,
            }));
            self.montrer_photos(cx, out);
        }
        if self.contacts.as_ref().is_some_and(|c| c.prive().is_some()) {
            return self.prive_lu(cx, out);
        }
        let demande = OUVERTURE;
        self.aux_contacts(cx, None, contacts::Evenement::RelireCoffre { demande }, out);
    }

    /// Inscription au niveau du coffre privé ; compte qui n'en a pas : « trouvable », le défaut.
    fn prive_lu(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let Some(p) = self.contacts.as_ref().and_then(Contacts::prive) else {
            return;
        };
        let e = contacts::Evenement::Inscrire {
            demande: OUVERTURE,
            niveau: p.premiere.niveau.unwrap_or(Niveau::Trouvable),
        };
        self.aux_contacts(cx, None, e, out);
    }

    fn inscrit(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let m = self.contacts.as_ref().and_then(Contacts::conversations);
        let Some(ik) = m.map(|m| *m.identite().certificat().ik()) else {
            return;
        };
        self.appels = Some(Appels::ouvrir(ik));
        self.ouvrir_discussions(cx, None, Some(ik), out);
        self.ouverte(Ok(()), out);
        self.declarer(cx, out);
    }

    /// À l'ouverture et à chaque premier plan ; le coffre dit s'il y a lieu d'écrire. Un raté se refait
    /// au suivant.
    fn declarer(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        if self.appels.is_none() {
            return;
        }
        let telephone = Telephone {
            vu: Some(cx.maintenant / 60_000),
            ..self.telephone.clone()
        };
        let e = profil::Evenement::Changer {
            demande: TELEPHONE,
            quoi: Changement::Telephone(telephone),
        };
        self.au_profil(cx, e, out);
    }

    /// Sans `moi` : à lire seulement, les conversations ne sont pas ouvertes.
    fn ouvrir_discussions(&mut self, cx: &Cx, soi: Soi, moi: Option<Ik>, out: &mut Vec<Action>) {
        let actions = match (self.discussions.get_mut(&soi), moi) {
            (Some(m), Some(moi)) => m.reprendre(cx, moi),
            (Some(_), None) => return,
            (None, _) => {
                let l = self.gardees.remove(&soi).unwrap_or_default();
                let (mut m, actions) = Discussions::ouvrir(cx, moi, self.compte.clone(), l);
                m.masquer_vu(self.hors_ligne.vu_masque);
                self.discussions.insert(soi, m);
                actions
            }
        };
        self.des_discussions(cx, soi, actions, out);
        // L'app a pu s'arrêter entre un changement et la discussion.
        let groupes = moi.and_then(|_| self.conversations(soi));
        let groupes = groupes.map_or(Vec::new(), |m| m.groupes().copied().collect());
        for ik in groupes {
            self.membres(cx, soi, ik, out);
        }
    }

    /// Conversations pas encore ouvertes : leurs copies en clair s'effacent à l'heure aussi.
    fn purger(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        if cx.maintenant == 0 {
            return;
        }
        let premiere = self.depart.iter_mut();
        let premiere = premiere.map(|d| (None, &mut d.enregistrements));
        let ajoutees = self.copies.iter_mut().map(|(id, l)| (Some(*id), l));
        for (soi, l) in premiere.chain(ajoutees) {
            for e in l {
                self.purge += 1;
                let (n, h) = (self.purge, cx.maintenant);
                let (a, fin) = conversations::purger_garde(e, &self.compte, h, n);
                out.extend(a.map(|(a, avant)| {
                    self.purges.insert(n, (soi, e.boite, avant));
                    let action = contacts::Action::Conversations(a);
                    Action::Contacts(match soi {
                        None => action,
                        Some(id) => contacts::Action::De {
                            id,
                            action: Box::new(action),
                        },
                    })
                }));
                let reveil = |fin: u64| cx.t + fin.saturating_sub(cx.maintenant);
                self.reveils.extend(fin.map(reveil));
            }
        }
    }

    /// Écriture ratée : l'enregistrement est repris comme avant, et l'effacement refait bientôt.
    fn purge_ratee(&mut self, cx: &Cx, (soi, boite, avant): (Soi, IdBoite, Secret)) {
        let l = match soi {
            None => self.depart.as_mut().map(|d| &mut d.enregistrements),
            Some(id) => self.copies.get_mut(&id),
        };
        if let Some(e) = l.and_then(|l| l.iter_mut().find(|e| e.boite == boite)) {
            (e.octets, e.version) = (avant, e.version - 1);
            self.reveils.insert(cx.t + ATTENTE_PURGE);
        }
    }

    /// De quoi relire et effacer sans réseau : l'heure quand elle a changé, en quittant l'app
    /// (`partir`), sinon chaque [`ANCRE_MS`] ; les noms et le réglage quand ils changent.
    fn garder(&mut self, cx: &Cx, partir: bool, out: &mut Vec<Action>) {
        if self.ferme || cx.maintenant == 0 {
            return;
        }
        let a = &mut self.ancre;
        let mut poser = partir || self.posee.is_none_or(|p| cx.t >= p + ANCRE_MS);
        if self.ecart > 0 && (!a.exacte || self.ecart >= a.ecart + DATE_MS) {
            (a.ecart, a.exacte, poser) = (self.ecart, true, true);
        }
        if poser {
            a.poser(cx.t, &self.demarrage);
            self.posee = Some(cx.t);
            let octets = a.en_octets(&self.compte);
            out.push(Action::Ancre { octets });
        }
        let Some(p) = self.contacts.as_ref().and_then(Contacts::prive) else {
            return;
        };
        let g = &mut self.hors_ligne;
        let ajoutees = p.identites.iter().map(|x| &x.jeu);
        let contacts = [&p.premiere].into_iter().chain(ajoutees);
        let contacts = contacts.flat_map(|j| &j.contacts);
        let noms = contacts.map(|c| (*c.ik(), c.pseudo().to_owned())).collect();
        if g.noms != noms || g.vu_masque != p.vu_masque {
            (g.noms, g.vu_masque) = (noms, p.vu_masque);
            let octets = g.en_octets(&self.compte);
            out.push(Action::HorsLigne { octets });
        }
    }

    fn encore_la(&self, id: IdIdentite) -> bool {
        let p = self.contacts.as_ref().and_then(Contacts::prive);
        p.is_some_and(|p| p.ajoutee(id).is_some())
    }

    /// Identité ajoutée ouverte par les contacts : ses discussions et ses appels suivent.
    fn identite_ouverte(&mut self, cx: &Cx, id: IdIdentite, out: &mut Vec<Action>) {
        let m = self.contacts.as_ref().and_then(|c| c.conversations_de(id));
        let ik = m.map(|m| *m.identite().certificat().ik());
        if let (Some(ik), Some(a)) = (ik, &mut self.appels)
            && a.ajouter(id, ik)
        {
            self.ouvrir_discussions(cx, Some(id), Some(ik), out);
        }
    }

    fn ouverte(&mut self, resultat: Result<(), Erreur>, out: &mut Vec<Action>) {
        if let Some(demande) = self.ouverture.take() {
            out.push(Action::Ouverte { demande, resultat });
        }
    }

    // ------------------------------------------------------------ organes

    fn au_profil(&mut self, cx: &Cx, e: profil::Evenement, out: &mut Vec<Action>) {
        for a in self.profil.traiter(e) {
            match a {
                coffres::Action::Fait {
                    demande: OUVERTURE,
                    resultat,
                } => match resultat {
                    Ok(()) => self.profil_lu(cx, out),
                    // Aucune réponse, et l'heure gardée ne vaut plus.
                    Err(ErreurEcriture::Echec(coffres::Echec::HorsLigne)) if self.ecart == 0 => {
                        self.ouverte(Err(Erreur::SansHeure), out)
                    }
                    Err(e) => self.ouverte(Err(Erreur::Profil(e)), out),
                },
                coffres::Action::Fait {
                    demande: PHOTO | TELEPHONE,
                    ..
                } => {}
                a => out.push(Action::Profil(a)),
            }
        }
        self.montrer_photos(cx, out);
    }

    /// Photos du profil en petit, chacune à son identité seule.
    fn montrer_photos(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let Some(p) = self.profil.valeur().filter(|_| self.contacts.is_some()) else {
            return;
        };
        let ajoutees = p.identites.iter().map(|x| (Some(x.id), &x.vignette));
        let l = ajoutees.chain([(None, &p.vignette)]);
        let l = l.filter_map(|(soi, v)| Some((soi, v.clone()?))).collect();
        self.aux_contacts(cx, None, contacts::Evenement::Vignettes(l), out);
    }

    fn conversations(&self, soi: Soi) -> Option<&Conversations> {
        let c = self.contacts.as_ref()?;
        match soi {
            None => c.conversations(),
            Some(id) => c.conversations_de(id),
        }
    }

    /// `e` pour les conversations de chaque identité ouverte.
    fn aux_conversations(
        &mut self,
        cx: &Cx,
        e: impl Fn() -> conversations::Evenement,
        out: &mut Vec<Action>,
    ) {
        let p = self.contacts.as_ref().and_then(Contacts::prive);
        let ajoutees = p.into_iter().flat_map(|p| &p.identites).map(|x| Some(x.id));
        let ouvertes: Vec<Soi> = ajoutees
            .filter(|x| self.conversations(*x).is_some())
            .collect();
        for soi in [None].into_iter().chain(ouvertes) {
            self.aux_contacts(cx, soi, contacts::Evenement::Conversations(e()), out);
        }
    }

    /// `e` pour les discussions de chaque identité ouverte.
    fn a_chacune(
        &mut self,
        cx: &Cx,
        e: impl Fn() -> discussions::Evenement,
        out: &mut Vec<Action>,
    ) {
        let ouvertes: Vec<Soi> = self.discussions.keys().copied().collect();
        for soi in ouvertes {
            self.aux_discussions(cx, soi, e(), out);
        }
    }

    fn aux_contacts(&mut self, cx: &Cx, soi: Soi, e: contacts::Evenement, out: &mut Vec<Action>) {
        let Some(m) = &mut self.contacts else {
            return;
        };
        let e = match soi {
            None => e,
            Some(id) => contacts::Evenement::De {
                id,
                evenement: Box::new(e),
            },
        };
        for a in m.traiter(cx, e) {
            match a {
                contacts::Action::De { id, action } => {
                    self.des_contacts(cx, Some(id), *action, out)
                }
                a => self.des_contacts(cx, None, a, out),
            }
        }
        // Réglage changé ici ou sur un autre appareil : il vaut dès le coffre écrit ou relu.
        if let Some(p) = self.contacts.as_ref().and_then(Contacts::prive) {
            for m in self.discussions.values_mut() {
                m.masquer_vu(p.vu_masque);
            }
        }
    }

    fn des_contacts(&mut self, cx: &Cx, soi: Soi, a: contacts::Action, out: &mut Vec<Action>) {
        use contacts::Action as C;
        use conversations::Action as V;
        match a {
            C::Reveiller { a } => {
                self.reveils.insert(a);
            }
            C::CoffreRelu {
                demande: OUVERTURE,
                resultat,
            } => match resultat {
                Ok(()) => self.prive_lu(cx, out),
                Err(e) => self.ouverte(Err(Erreur::Contacts(e)), out),
            },
            C::Reponse {
                demande: OUVERTURE,
                resultat,
            } => match resultat {
                Ok(()) => self.inscrit(cx, out),
                Err(e) => self.ouverte(Err(Erreur::Contacts(e)), out),
            },
            C::CoffreModifie { demande, resultat } if self.boucliers.contains_key(&demande) => {
                use discussions::Evenement as D;
                let perdu = demande & BOUCLIER == BOUCLIER;
                if let (Some(Qui { identite, ik }), Ok(())) =
                    (self.boucliers.remove(&demande), &resultat)
                {
                    let e = if perdu {
                        D::SuspectNote { ik }
                    } else {
                        D::Reconfirmee { ik }
                    };
                    self.aux_discussions(cx, identite, e, out);
                }
                if !perdu {
                    out.push(Action::Contacts(C::CoffreModifie { demande, resultat }));
                }
            }
            C::Conversations(V::Reveiller { a }) => {
                self.reveils_conv.insert(soi, a);
            }
            C::Conversations(V::Appel { ik, message, tard }) => {
                let qui = Qui { identite: soi, ik };
                let e = if tard {
                    appels::Evenement::Tardif { qui, message }
                } else {
                    appels::Evenement::Recu { qui, message }
                };
                self.aux_appels(cx, e, out)
            }
            C::Conversations(V::Message {
                remise,
                ik,
                auteur,
                donnees,
                minuteur,
                preuve,
            }) => {
                if self.est_canal(soi, &ik) {
                    self.aux_discussions(cx, soi, discussions::Evenement::Canal { ik }, out);
                }
                let auteur = auteur.map(|ik| discussions::Auteur {
                    ik,
                    bloque: self.bloque(&ik),
                });
                let e = discussions::Evenement::Recu {
                    remise,
                    ik,
                    auteur,
                    donnees,
                    minuteur,
                    telephone: self.telephone_reconnu(soi, &ik),
                    preuve,
                };
                self.aux_discussions(cx, soi, e, out)
            }
            C::Conversations(V::Revenu { remise, ik }) => {
                // L'appel en cours est peut-être tenu par le téléphone qu'il vient de remplacer.
                let qui = Qui { identite: soi, ik };
                self.aux_appels(cx, appels::Evenement::Raccrocher { qui }, out);
                let e = discussions::Evenement::Revenu {
                    remise: Some(remise),
                    ik,
                    reconnu: self.telephone_reconnu(soi, &ik).is_some(),
                };
                self.aux_discussions(cx, soi, e, out)
            }
            C::Conversations(V::Groupe { ik }) => {
                self.membres(cx, soi, ik, out);
                out.push(Action::Contacts(match soi {
                    None => C::Conversations(V::Groupe { ik }),
                    Some(id) => C::De {
                        id,
                        action: Box::new(C::Conversations(V::Groupe { ik })),
                    },
                }));
            }
            C::Conversations(V::Manque { ik }) => {
                self.aux_discussions(cx, soi, discussions::Evenement::Manque { ik }, out)
            }
            C::Conversations(V::Rentre { ik }) => {
                self.membres(cx, soi, ik, out);
                let reconnu = self.telephone_reconnu(soi, &ik).is_some();
                self.aux_discussions(cx, soi, discussions::Evenement::Rentre { ik, reconnu }, out)
            }
            C::Conversations(V::Reponse { demande, resultat }) if demande & FIL == FIL => {
                let demande = demande ^ FIL;
                let e = discussions::Evenement::Donne { demande, resultat };
                self.aux_discussions(cx, soi, e, out)
            }
            C::Conversations(V::Fichier { demande, resultat }) => {
                let e = discussions::Evenement::Serveur { demande, resultat };
                self.aux_discussions(cx, soi, e, out)
            }
            C::Conversations(V::Reponse { demande, resultat }) if demande & TETE != 0 => {
                let (n, ok) = (demande ^ TETE, resultat.is_ok());
                self.aux_appels(cx, appels::Evenement::Signale { n, ok }, out)
            }
            C::Conversations(V::Relais { demande, resultat }) if demande & TETE != 0 => {
                let (essai, relais) = (demande ^ TETE, resultat.ok());
                self.aux_appels(cx, appels::Evenement::Relais { essai, relais }, out)
            }
            C::Vignette { ik, vignette } => {
                let e = discussions::Evenement::Vignette { ik, vignette };
                self.aux_discussions(cx, soi, e, out)
            }
            C::Identite { demande, resultat } => {
                if let Ok(id) = resultat {
                    self.identite_ouverte(cx, id, out);
                }
                out.push(Action::Contacts(C::Identite { demande, resultat }));
            }
            a => {
                let Some(id) = soi else {
                    return out.push(Action::Contacts(a));
                };
                // Départ fini : sa photo quitte le profil.
                let photos = self.profil.valeur().map_or(&[][..], |p| &p.identites);
                if matches!(a, C::Depart { octets: None, .. }) && photos.iter().any(|x| x.id == id)
                {
                    let e = profil::Evenement::Changer {
                        demande: PHOTO,
                        quoi: Changement::PhotoAjoutee(id, None),
                    };
                    self.au_profil(cx, e, out);
                }
                let action = Box::new(a);
                out.push(Action::Contacts(C::De { id, action }));
            }
        }
    }

    fn est_canal(&self, soi: Soi, ik: &Ik) -> bool {
        self.conversations(soi).is_some_and(|m| m.canaux().avec(ik))
    }

    fn bloque(&self, ik: &Ik) -> bool {
        let p = self.contacts.as_ref().and_then(Contacts::prive);
        p.is_some_and(|p| p.bloques.contains(ik))
    }

    /// Membres présents dits à la discussion ; rien si `ik` n'est pas un groupe.
    fn membres(&mut self, cx: &Cx, soi: Soi, ik: Ik, out: &mut Vec<Action>) {
        if self.est_canal(soi, &ik) {
            return self.aux_discussions(cx, soi, discussions::Evenement::Canal { ik }, out);
        }
        let Some(f) = self.conversations(soi).and_then(|m| m.fiche(&ik)) else {
            return;
        };
        let presents = f.membres.iter().filter(|m| m.pseudo.is_some());
        let membres = presents.map(|m| m.ik).collect();
        let e = discussions::Evenement::Membres { ik, membres };
        self.aux_discussions(cx, soi, e, out);
    }

    fn aux_appels(&mut self, cx: &Cx, e: appels::Evenement, out: &mut Vec<Action>) {
        use appels::Action as A;
        use contacts::Evenement::Conversations as C;
        use conversations::Evenement as V;
        let Some(m) = &mut self.appels else {
            return;
        };
        let mut l = m.traiter(cx, e);
        // En dernier : refusés aussitôt, ils rappellent les appels, dont le réveil est alors plus
        // récent que celui de cette liste.
        l.sort_by_key(|a| matches!(a, A::Signaler { .. } | A::Relais { .. }));
        for a in l {
            match a {
                A::Reveiller { a } => self.reveil_appels = Some(a),
                A::Signaler { n, qui, message } => {
                    let demande = TETE | n;
                    let e = V::SignalerAppel {
                        demande,
                        ik: qui.ik,
                        message,
                    };
                    self.aux_contacts(cx, qui.identite, C(e), out)
                }
                A::Relais { essai, qui } => {
                    let (demande, ik) = (TETE | essai, qui.ik);
                    self.aux_contacts(cx, qui.identite, C(V::Relais { demande, ik }), out)
                }
                a => out.push(Action::Appels(a)),
            }
        }
    }

    /// Un geste de l'app dans une discussion.
    fn geste(&mut self, cx: &Cx, soi: Soi, mut e: discussions::Evenement, out: &mut Vec<Action>) {
        use discussions::Evenement as D;
        match &mut e {
            // Dans un canal, la durée est la sienne.
            D::Envoyer { ik, minuteur, .. } if self.est_canal(soi, ik) => {
                let f = self.conversations(soi);
                let f = f.and_then(|m| m.canaux().fiche(ik, cx.maintenant));
                *minuteur = f.map_or(0, |f| f.minuteur);
            }
            D::Signe { preuve, .. } => *preuve = preuve.take_if(|(c, _)| self.puce_a_part(soi, *c)),
            D::Prouver {
                demande, reponse, ..
            } if !self.puce_a_part(soi, reponse.telephone) => {
                let (demande, resultat) = (*demande, Err(discussions::Refus::Interdit));
                let a = discussions::Action::Reponse { demande, resultat };
                return self.des_discussions(cx, soi, vec![a], out);
            }
            _ => {}
        }
        let permis = !matches!(
            e,
            D::Recu { .. }
                | D::Donne { .. }
                | D::Serveur { .. }
                | D::Reseau
                | D::GesteFini { .. }
                | D::Refuse { .. }
                | D::Heure
                | D::ArrierePlan
                | D::Oublier { .. }
                | D::SuspectNote { .. }
                | D::Reconfirmee { .. }
                | D::Revenu { .. }
                | D::Membres { .. }
                | D::Canal { .. }
                | D::Rentre { .. }
                | D::Manque { .. }
                | D::Boite { .. }
                | D::Deverrouillee
        );
        // Heure exacte inconnue : l'écran n'a pas de discussion.
        if permis && (self.ecart > 0 || matches!(e, D::Range { .. })) {
            self.aux_discussions(cx, soi, e, out);
        }
    }

    /// Une clé partagée dirait aux contacts de deux identités que c'est la même personne : rien n'est
    /// envoyé avec elle.
    fn puce_a_part(&mut self, soi: Soi, cle: ClePub) -> bool {
        let libre = self.puces.iter().all(|(s, c)| *s == soi || *c != cle);
        if libre {
            self.puces.insert(soi, cle);
        }
        libre
    }

    fn aux_discussions(
        &mut self,
        cx: &Cx,
        soi: Soi,
        e: discussions::Evenement,
        out: &mut Vec<Action>,
    ) {
        if let Some(m) = self.discussions.get_mut(&soi) {
            let actions = m.traiter(cx, e);
            self.des_discussions(cx, soi, actions, out);
        }
    }

    fn des_discussions(
        &mut self,
        cx: &Cx,
        soi: Soi,
        actions: Vec<discussions::Action>,
        out: &mut Vec<Action>,
    ) {
        use contacts::Evenement::Conversations as C;
        use conversations::Evenement as V;
        use discussions::Action as D;
        for a in actions {
            let e = match a {
                D::Remis { remise } => V::Remis { remise, ok: true },
                D::Ecrire {
                    demande,
                    ik,
                    donnees,
                    minuteur,
                    retire,
                } => V::Ecrire {
                    demande: FIL | demande,
                    ik,
                    donnees,
                    minuteur,
                    retire,
                },
                D::Oublier {
                    demande,
                    ik,
                    ids,
                    par,
                } => V::Oublier {
                    demande: FIL | demande,
                    ik,
                    ids,
                    par,
                },
                D::Serveur {
                    demande,
                    ik,
                    piece,
                    quoi,
                } => V::Fichier {
                    demande,
                    ik,
                    fichier: piece,
                    quoi,
                    jetons: Vec::new(),
                },
                // Redite, l'invitation reste dans le fil : sa réponse ne sert à personne.
                D::Entrer { s_conv, acces } => V::EntrerGroupe {
                    demande: FIL,
                    s_conv: Zeroizing::new(*s_conv.as_bytes()),
                    acces: *acces.as_bytes(),
                },
                D::Reveiller { a } => {
                    self.reveils_fil.insert(soi, a);
                    continue;
                }
                D::Suspect { ik } => {
                    let n = self.boucliers.last_key_value().map_or(0, |(n, _)| n + 1);
                    let demande = BOUCLIER | n;
                    self.boucliers.insert(demande, Qui { identite: soi, ik });
                    let e = contacts::Evenement::PerdreBouclier { demande, ik };
                    self.aux_contacts(cx, soi, e, out);
                    continue;
                }
                a => {
                    out.push(match soi {
                        None => Action::Discussions(a),
                        Some(id) => Action::DiscussionsDe { id, action: a },
                    });
                    continue;
                }
            };
            self.aux_contacts(cx, soi, C(e), out);
        }
    }

    // ------------------------------------------------------------ après chaque événement

    /// Appels et discussions dont la conversation n'existe plus : oubliés ; discussions d'une
    /// identité fermée : lâchées.
    fn suivre(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let avec = |x: &&Qui| {
            self.conversations(x.identite)
                .is_some_and(|m| m.avec(&x.ik))
        };
        let appels = self.appels.iter().flat_map(Appels::avec);
        let partis: Vec<Qui> = appels.filter(|x| !avec(x)).copied().collect();
        for qui in partis {
            self.aux_appels(cx, appels::Evenement::Oublier { qui }, out);
        }
        let toutes = self.discussions.keys().flatten();
        let fermees: Vec<IdIdentite> = toutes
            .filter(|id| self.appels.is_some() && self.conversations(Some(**id)).is_none())
            .copied()
            .collect();
        for id in fermees {
            if let Some(a) = &mut self.appels {
                a.retirer(id);
            }
            // Hors ligne, ou pas encore rouverte : ses messages se lisent, et s'effacent à leur heure.
            if self.encore_la(id) {
                continue;
            }
            let d = self.discussions.remove(&Some(id));
            let l = d.map_or(Vec::new(), Discussions::fermer).into_iter();
            out.extend(l.map(|action| Action::DiscussionsDe { id, action }));
            self.reveils_conv.remove(&Some(id));
            self.reveils_fil.remove(&Some(id));
        }
        let boites: Vec<(Soi, Ik, bool)> = (self.discussions.iter())
            .flat_map(|(soi, d)| d.attentes().map(|(ik, a_jour)| (*soi, ik, a_jour)))
            .filter_map(|(soi, ik, avant)| {
                let m = self.conversations(soi);
                let a_jour = m.is_some_and(|m| m.suivie(&ik));
                (a_jour != avant).then_some((soi, ik, a_jour))
            })
            .collect();
        for (soi, ik, a_jour) in boites {
            let e = discussions::Evenement::Boite { ik, a_jour };
            self.aux_discussions(cx, soi, e, out);
        }
        let (mut parties, mut finis) = (Vec::<(Soi, Ik)>::new(), Vec::new());
        for (soi, d) in &self.discussions {
            if let Some(m) = self.conversations(*soi) {
                finis.extend(d.gestes().filter_map(|(ik, envoi)| {
                    let perdu = m.fini(&envoi)?;
                    Some((*soi, discussions::Evenement::GesteFini { ik, envoi, perdu }))
                }));
                for ik in d.avec().filter(|ik| m.a_refuse(ik)) {
                    let refusee = |l: &&Ligne| matches!(&l.etat, Etat::Confie(e) if m.refuse(e));
                    finis.extend(d.fil(ik).filter(refusee).map(|l| {
                        let (ik, id) = (*ik, l.id);
                        (*soi, discussions::Evenement::Refuse { ik, id })
                    }));
                }
                parties.extend(d.avec().filter(|ik| !m.gardee(ik)).map(|ik| (*soi, *ik)));
            }
        }
        for (soi, e) in finis {
            self.aux_discussions(cx, soi, e, out);
        }
        for (soi, ik) in parties {
            self.aux_discussions(cx, soi, discussions::Evenement::Oublier { ik }, out);
        }
    }

    /// Le réveil, s'il a changé.
    fn reveiller(&mut self, out: &mut Vec<Action>) {
        let ancre = self.posee.map(|p| p + ANCRE_MS);
        let l = [
            ancre.as_ref(),
            self.reveils.first(),
            self.reveils_conv.values().min(),
            self.reveil_appels.as_ref(),
            self.reveils_fil.values().min(),
        ];
        let reveil = l.into_iter().flatten().min().copied();
        if reveil != self.reveil {
            self.reveil = reveil;
            if let Some(a) = reveil {
                out.push(Action::Reveiller { a });
            }
        }
    }

    fn fermer(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        self.ouverte(Err(Erreur::Ferme), out);
        self.aux_appels(cx, appels::Evenement::Fermer, out);
        self.aux_contacts(cx, None, contacts::Evenement::Fermer, out);
        self.au_profil(cx, profil::Evenement::Fermer, out);
        (self.appels, self.contacts, self.depart) = (None, None, None);
        self.discussions.clear();
        self.gardees.clear();
        self.copies.clear();
        self.purges.clear();
        self.boucliers.clear();
        self.veilleur = Veilleur::default();
        self.ecarts.vider();
        self.hors_ligne = HorsLigne::default();
        self.ferme = true;
    }
}

/// Événements des contacts que l'app peut donner (voir [`Evenement::Contacts`]).
fn permis(e: &contacts::Evenement) -> bool {
    use contacts::Evenement as C;
    use conversations::Evenement as V;
    !matches!(
        e,
        C::Heure
            | C::Fermer
            | C::OuvrirIdentite { .. }
            | C::De { .. }
            | C::Conversations(
                V::Heure
                    | V::ReseauRevenu
                    | V::ArrierePlan
                    | V::PremierPlan
                    | V::Fermer
                    | V::SignalerAppel { .. }
                    | V::Relais { .. }
                    | V::Fichier { .. }
                    | V::Ecrire { .. }
                    | V::Oublier { .. }
                    | V::Remis { .. },
            )
    )
}
