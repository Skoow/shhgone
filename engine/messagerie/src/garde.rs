//! État de la messagerie gardé sur l'appareil, porté de `web/src/messagerie/etat.ts` : par
//! conversation, ce que le transport relit pour déposer et se réabonner, l'état MLS exporté, le
//! curseur, la boîte d'envoi et les copies en clair gardées un temps ; pour l'appareil, l'identité
//! et les KeyPackages. Même forme JSON que le site (`engine/vectors/etat-messagerie-v1.json`).
//!
//! Le transport ne l'écrit jamais : il demande un retrait par une étape
//! ([`crate::Etape::Retirer`]) et relit l'état à l'appel suivant (« gardé avant envoyé »). Le
//! rangement chiffré et l'écriture conditionnelle (un seul détenteur) sont à l'app.
//!
//! SECRETS : l'identité, l'état MLS (qui contient `S_conv`) et le clair des envois, effacés de la
//! mémoire quand ils sont lâchés. L'arbre JSON, le temps du chiffrement, ne l'est pas.
use crate::protocole::{ENTIER_MAX, Id, IdBoite, Jeton};
use crate::transport::Raison;
use serde_json::{Map, Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_salon::{
    GesteGroupe, Graine, LienPose, Minuteur, Motif, Parle, TAILLE_PREUVE_CANAL, TAILLE_TEXTE_SCELLE,
};
use std::collections::BTreeMap;
use zeroize::Zeroizing;

/// Sans accusé depuis ce délai, un envoi est « pas encore remis ».
const REMIS_MS: u64 = 10_000;
pub(crate) const JOUR: u64 = 86_400_000;
/// Durée de chaque minuteur ; 1 (« Dès lu ») : borne de la boîte d'envoi ; 0 : Commit, sans clair.
/// 2 (5 min) et 6 (30 jours) ne partent plus, mais restent lus dans un état gardé.
const DUREES: [u64; 7] = [0, 30 * JOUR, 300_000, 3_600_000, JOUR, 7 * JOUR, 30 * JOUR];
/// Refus gardés par conversation, les plus récents.
pub const REFUSES: usize = 100;
/// Plus que d'envois en attente dans une discussion.
const REFAITS: usize = 1_000;

pub type Secret = Zeroizing<Vec<u8>>;

/// Échéance d'un envoi mis en boîte à `depuis` ; `None` : minuteur inconnu.
pub fn echeance(minuteur: u8, depuis: u64) -> Option<u64> {
    Some(depuis.saturating_add(*DUREES.get(usize::from(minuteur))?))
}

#[derive(Clone, PartialEq, Eq)]
pub struct Envoi {
    pub id: Id,
    /// Trames `SHC4` scellées, 1 à 16 ; aucune pour une copie des récents.
    pub trames: Vec<Vec<u8>>,
    /// Mise en boîte d'envoi (ms, heure du serveur).
    pub depuis: u64,
    pub echeance: u64,
    /// Époque de la conversation à la mise en boîte.
    pub epoque: u64,
    /// Le message ; `None` pour un Commit ou après l'échéance.
    pub clair: Option<Secret>,
    /// 0 : Commit.
    pub minuteur: u8,
    /// Le profil déposé à l'acceptation, pas un message de l'utilisateur.
    pub profil: bool,
    /// Dépôt à vider du serveur : le message que celui-ci efface.
    pub retire: Option<Id>,
}

impl Envoi {
    pub fn echu(&self, t: u64) -> bool {
        t >= self.echeance
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Refuse {
    pub id: Id,
    pub raison: Raison,
}

/// Départ d'un groupe.
#[derive(Clone, Copy, PartialEq, Eq, Default)]
pub enum Depart {
    #[default]
    Non,
    Voulu,
    /// Notre dernier message : déposé, tout s'efface.
    Dit(Id),
}

/// Ce qu'un groupe garde de plus qu'une discussion à deux.
#[derive(Clone, PartialEq, Eq, Default)]
pub struct Groupe {
    /// Gestes d'administrateur pas encore faits : les `en_vol` premiers sont dans notre Commit en
    /// attente ; perdu, il est refait.
    pub gestes: Vec<GesteGroupe>,
    pub en_vol: usize,
    pub depart: Depart,
    /// Liste des membres à dire au serveur : notre Commit l'a changée.
    pub lecteurs_dus: bool,
    /// Jeton d'accès reçu avec l'invitation, à échanger contre le nôtre ; gardé : une liste partie avant
    /// notre entrée le remet en place.
    pub acces: Option<Jeton>,
    /// Comptes que nous avons proposés sans administrer, jusqu'à leur invitation.
    pub proposes: Vec<[u8; 32]>,
    /// Lien ou nom changé par notre Commit, à dire au serveur.
    pub lien_du: bool,
    /// Réponses aux demandes acceptées, sous leur ligne, jusqu'à ce que le serveur les ait prises.
    pub reponses: Vec<(Jeton, Vec<u8>)>,
}

impl Groupe {
    fn en_json(&self) -> Value {
        let geste = |g: &GesteGroupe| match g {
            GesteGroupe::Inviter(ik) => json!(["inviter", b64u(ik)]),
            GesteGroupe::Admettre { ik, acces, par } => {
                json!(["admettre", b64u(ik), b64u(acces), b64u(par)])
            }
            GesteGroupe::Retirer(ik) => json!(["retirer", b64u(ik)]),
            GesteGroupe::Nommer { ik, administrateur } => {
                json!(["nommer", b64u(ik), administrateur])
            }
            GesteGroupe::Renommer(nom) => json!(["renommer", nom]),
            GesteGroupe::Photo(p) => json!(["photo", p.as_ref().map(|p| b64u(p))]),
            GesteGroupe::Minuteur(m) => json!(["minuteur", *m as u8]),
            GesteGroupe::Lien(l) => {
                let l = l
                    .as_ref()
                    .map(|l| (b64u(l.graine.as_bytes()), l.fin, l.seul));
                let (graine, fin, seul) = l.unwrap_or_default();
                json!(["lien", graine, fin, seul])
            }
            GesteGroupe::LienServi(g) => json!(["lien_servi", b64u(g.as_bytes())]),
            GesteGroupe::FinLien(fin) => json!(["fin_lien", fin]),
            GesteGroupe::MembresInvitent(oui) => json!(["membres_invitent", oui]),
            GesteGroupe::Accord(oui) => json!(["accord", oui]),
        };
        let mut j = json!({
            "gestes": self.gestes.iter().map(geste).collect::<Vec<_>>(),
            "en_vol": self.en_vol,
            "depart": match self.depart {
                Depart::Non => json!(false),
                Depart::Voulu => json!(true),
                Depart::Dit(id) => json!(hex(&id)),
            },
            "lecteurs_dus": self.lecteurs_dus,
        });
        if let Some(a) = &self.acces {
            j["acces"] = b64u(a).into();
        }
        if !self.proposes.is_empty() {
            j["proposes"] = self.proposes.iter().map(|ik| b64u(ik)).collect();
        }
        if self.lien_du {
            j["lien_du"] = true.into();
        }
        if !self.reponses.is_empty() {
            let l = self.reponses.iter();
            j["reponses"] = l.map(|(l, o)| json!([b64u(l), b64u(o)])).collect();
        }
        j
    }

    fn de_json(j: &Value) -> Option<Self> {
        let geste = |v: &Value| {
            let x = v.get(1)?;
            Some(match v.get(0)?.as_str()? {
                "inviter" => GesteGroupe::Inviter(tab(x)?),
                "admettre" => GesteGroupe::Admettre {
                    ik: tab(x)?,
                    acces: tab(v.get(2)?)?,
                    par: tab(v.get(3)?)?,
                },
                "retirer" => GesteGroupe::Retirer(tab(x)?),
                "nommer" => GesteGroupe::Nommer {
                    ik: tab(x)?,
                    administrateur: v.get(2)?.as_bool()?,
                },
                "renommer" => GesteGroupe::Renommer(x.as_str()?.to_owned()),
                "photo" => GesteGroupe::Photo(if x.is_null() { None } else { Some(octets(x)?) }),
                "minuteur" => GesteGroupe::Minuteur(Minuteur::depuis(entier(x)?.try_into().ok()?)?),
                "lien" if x == "" => GesteGroupe::Lien(None),
                "lien" => {
                    let fin = entier(v.get(2)?)?.try_into().ok()?;
                    GesteGroupe::Lien(Some(LienPose {
                        graine: Graine::new(tab(x)?),
                        fin,
                        seul: v.get(3)?.as_bool()?,
                    }))
                }
                "lien_servi" => GesteGroupe::LienServi(Graine::new(tab(x)?)),
                "fin_lien" => GesteGroupe::FinLien(entier(x)?.try_into().ok()?),
                "membres_invitent" => GesteGroupe::MembresInvitent(x.as_bool()?),
                "accord" => GesteGroupe::Accord(x.as_bool()?),
                _ => return None,
            })
        };
        Some(Self {
            gestes: liste(j.get("gestes")?, geste)?,
            en_vol: entier(j.get("en_vol")?)?.try_into().ok()?,
            depart: match j.get("depart")? {
                Value::Bool(false) => Depart::Non,
                Value::Bool(true) => Depart::Voulu,
                v => Depart::Dit(id(v)?),
            },
            lecteurs_dus: j.get("lecteurs_dus")?.as_bool()?,
            acces: match j.get("acces") {
                Some(a) => Some(tab(a)?),
                None => None,
            },
            proposes: j
                .get("proposes")
                .map_or(Some(Vec::new()), |l| liste(l, tab))?,
            lien_du: j.get("lien_du").map_or(Some(false), Value::as_bool)?,
            reponses: j.get("reponses").map_or(Some(Vec::new()), |l| {
                liste(l, |v| Some((tab(v.get(0)?)?, octets(v.get(1)?)?)))
            })?,
        })
    }
}

#[derive(Clone, PartialEq, Eq)]
pub struct Conv {
    /// L'autre compte, ou l'identifiant du groupe.
    pub ik_autre: [u8; 32],
    pub boite: IdBoite,
    pub ecriture: Jeton,
    pub lecture: Jeton,
    /// État MLS exporté.
    pub mls: Secret,
    pub curseur: u64,
    /// Dans l'ordre de dépôt.
    pub envois: Vec<Envoi>,
    pub accepte: bool,
    /// Créée par nous, pour une demande.
    pub demandee: bool,
    /// En double avec une autre du même compte, qui reste : nous n'écrivons plus ici, `fin` déposé ;
    /// lui non plus, son `fin` lu.
    pub quittee: bool,
    pub quittee_par_lui: bool,
    /// Demande envoyée par le QR de l'autre (« vérifié » à l'acceptation).
    pub qr: bool,
    /// Messages depuis notre dernier Commit ; `maj` : son heure (ms, heure du serveur).
    pub actif: bool,
    pub maj: u64,
    /// Pseudo de l'autre donné par l'annuaire à la demande, sinon vide.
    pub pseudo: String,
    /// Demande par le QR : clé de l'annuaire, pour lire l'entrée signée de l'autre, qui le nomme.
    pub annuaire: Option<[u8; 32]>,
    /// Son identité est jetable, dit par l'annuaire à la demande.
    pub jetable: bool,
    /// Demande faite à un membre d'un groupe commun : son acceptation n'en fait pas un contact ajouté.
    pub hors: bool,
    /// Profil à déposer (acceptation gardée, profil pas encore mis en boîte).
    pub profil: bool,
    /// Notre entrée d'annuaire signée, à déposer avant le profil : l'autre nous a ajouté par QR.
    pub entree: Option<Vec<u8>>,
    /// Retour par le point en cours : messages mis en boîte depuis, gardés même remis, pour être
    /// rechiffrés si ce retour est perdu.
    pub retenus: Option<Vec<Envoi>>,
    /// Messages mis en boîte à l'époque courante, gardés même remis (clair, sans trames).
    pub recents: Vec<Envoi>,
    /// Envois retirés à l'échéance de leur minuteur sans avoir été remis, les plus récents.
    pub expires: Vec<Id>,
    /// Envois rechiffrés : identifiant rendu à l'écriture, le seul que les discussions connaissent,
    /// et celui d'aujourd'hui ; les [`REFAITS`] plus récents.
    pub refaits: Vec<(Id, Id)>,
    /// Envois dont le dépôt a été refusé par le serveur, les [`REFUSES`] plus récents.
    pub refuses: Vec<Refuse>,
    /// Enveloppes reçues, les plus récentes : un message rechiffré déjà lu n'est pas rendu deux fois.
    pub vus: Vec<Id>,
    /// Retour par le point impossible : plus abonnée, ses envois restent.
    pub perdue: bool,
    /// Création (ms, heure du serveur).
    pub cree: u64,
    /// Premier échec du retour par le point en cours (ms, heure du serveur).
    pub retour_depuis: Option<u64>,
    /// Point du dernier Commit pas encore pris par le serveur.
    pub point_du: bool,
    /// Demande dont l'annuaire n'a pas confirmé le dépôt.
    pub pas_deposee: bool,
    /// Base du serveur où la boîte a été vue vivante.
    pub base: Option<[u8; 16]>,
    /// Empreinte de la vignette que l'autre a de nous ; `None` : aucune.
    pub vignette: Option<[u8; 32]>,
    /// `None` : discussion à deux.
    pub groupe: Option<Groupe>,
}

impl Conv {
    /// Notre jeton dans la boîte d'un groupe ; `None` : à deux, l'écriture seule suffit.
    pub fn membre(&self) -> Option<Jeton> {
        self.groupe.as_ref().map(|_| self.lecture)
    }

    /// Identifiant d'aujourd'hui de l'envoi rendu sous `id`.
    pub(crate) fn actuel(&self, id: &Id) -> Id {
        let refait = self.refaits.iter().find(|(connu, _)| connu == id);
        refait.map_or(*id, |(_, actuel)| *actuel)
    }

    pub(crate) fn refait(&mut self, avant: Id, apres: Id) {
        match self.refaits.iter_mut().find(|(_, a)| *a == avant) {
            Some(x) => x.1 = apres,
            None => self.refaits.push((avant, apres)),
        }
        let trop = self.refaits.len().saturating_sub(REFAITS);
        self.refaits.drain(..trop);
    }

    /// Copies en clair échues effacées à `t` : clair retiré des envois (leurs trames restent),
    /// récents et retenus échus retirés ; un « Dès lu » de l'utilisateur jamais dans les récents,
    /// ni dans les retenus une fois sorti de la boîte d'envoi. Rend `false` si rien n'a changé.
    pub fn purger_clairs(&mut self, t: u64) -> bool {
        let mut change = false;
        for e in &mut self.envois {
            if e.clair.is_some() && e.echu(t) {
                e.clair = None;
                change = true;
            }
        }
        let avant = (self.recents.len(), self.retenus.as_ref().map(Vec::len));
        self.recents.retain(|e| e.minuteur != 1 && !e.echu(t));
        if let Some(r) = &mut self.retenus {
            let envois = &self.envois;
            r.retain(|e| {
                !e.echu(t) && (e.minuteur != 1 || e.profil || envois.iter().any(|v| v.id == e.id))
            });
        }
        change || avant != (self.recents.len(), self.retenus.as_ref().map(Vec::len))
    }

    /// Envoi `id` sorti de la file ; refusé par le serveur (`refus`), ses copies en clair aussi,
    /// et le refus gardé.
    pub fn sortir(&mut self, id: &Id, refus: Option<Raison>) {
        self.envois.retain(|e| e.id != *id);
        let Some(raison) = refus else { return };
        self.recents.retain(|e| e.id != *id);
        if let Some(r) = &mut self.retenus {
            r.retain(|e| e.id != *id);
        }
        self.refuses.push(Refuse { id: *id, raison });
        let trop = self.refuses.len().saturating_sub(REFUSES);
        self.refuses.drain(..trop);
    }

    pub fn en_json(&self) -> Value {
        let minimal = self.mls.is_empty() && self.lecture == [0; 32];
        let mut j = json!({
            "ik_autre": b64u(&self.ik_autre),
            "boite": b64u(&self.boite),
            "ecriture": b64u(&self.ecriture),
            "lecture": if minimal { String::new() } else { b64u(&self.lecture) },
            "mls": b64u(&self.mls),
            "curseur": self.curseur,
            "envois": en_envois(&self.envois),
            "accepte": self.accepte,
            "qr": self.qr,
            "actif": self.actif,
            "maj": self.maj,
            "pseudo": self.pseudo,
            "profil": self.profil,
            "retenus": self.retenus.as_deref().map(en_envois),
            "recents": en_envois(&self.recents),
            "expires": en_ids(&self.expires),
            "refuses": self.refuses.iter().map(|r| json!({
                "id": hex(&r.id),
                "raison": match r.raison { Raison::Boite => "boite", Raison::Trame => "trame" },
            })).collect::<Vec<_>>(),
            "vus": en_ids(&self.vus),
            "perdue": self.perdue,
            "cree": self.cree,
            "retour_depuis": self.retour_depuis,
        });
        for (nom, oui) in [
            ("jetable", self.jetable),
            ("hors", self.hors),
            ("point_du", self.point_du),
            ("pas_deposee", self.pas_deposee),
            ("demandee", self.demandee),
            ("quittee", self.quittee),
            ("quittee_par_lui", self.quittee_par_lui),
        ] {
            if oui {
                j[nom] = true.into();
            }
        }
        if let Some(base) = &self.base {
            j["base"] = hex(base).into();
        }
        if !self.refaits.is_empty() {
            let l = self.refaits.iter();
            j["refaits"] = l.map(|(a, b)| json!([hex(a), hex(b)])).collect();
        }
        if let Some(cle) = &self.annuaire {
            j["annuaire"] = b64u(cle).into();
        }
        if let Some(entree) = &self.entree {
            j["entree"] = b64u(entree).into();
        }
        if let Some(e) = &self.vignette {
            j["vignette"] = b64u(e).into();
        }
        if let Some(g) = &self.groupe {
            j["groupe"] = g.en_json();
        }
        j
    }

    /// `None` : enregistrement illisible (la conversation revient par le coffre privé). Champs
    /// absents des enregistrements anciens lus comme sur le site.
    pub fn de_json(j: &Value) -> Option<Self> {
        let j = j.as_object()?;
        let maj = entier(j.get("maj")?)?;
        let vrai = |nom| j.get(nom).map_or(Some(false), Value::as_bool);
        let mls = Zeroizing::new(octets(j.get("mls")?)?);
        // Enregistrement minimal (retour sans état ici) : ni état MLS, ni jeton de lecture.
        let lecture = match j.get("lecture")? {
            Value::String(l) if l.is_empty() && mls.is_empty() => [0; 32],
            l => tab(l)?,
        };
        Some(Self {
            ik_autre: tab(j.get("ik_autre")?)?,
            boite: tab(j.get("boite")?)?,
            ecriture: tab(j.get("ecriture")?)?,
            lecture,
            mls,
            curseur: entier(j.get("curseur")?)?,
            envois: liste(j.get("envois")?, de_envoi)?,
            accepte: j.get("accepte")?.as_bool()?,
            qr: j.get("qr")?.as_bool()?,
            actif: j.get("actif")?.as_bool()?,
            maj,
            pseudo: j.get("pseudo")?.as_str()?.to_owned(),
            annuaire: j
                .get("annuaire")
                .map(tab)
                .map_or(Some(None), |t| t.map(Some))?,
            jetable: j.get("jetable").and_then(Value::as_bool).unwrap_or(false),
            hors: j.get("hors").and_then(Value::as_bool).unwrap_or(false),
            profil: j.get("profil")?.as_bool()?,
            entree: j
                .get("entree")
                .map(octets)
                .map_or(Some(None), |t| t.map(Some))?,
            retenus: match j.get("retenus")? {
                Value::Null => None,
                v => Some(liste(v, de_envoi)?),
            },
            recents: liste(j.get("recents")?, de_envoi)?,
            expires: ou_vide(j, "expires", id)?,
            refaits: ou_vide(j, "refaits", |v| Some((id(v.get(0)?)?, id(v.get(1)?)?)))?,
            refuses: ou_vide(j, "refuses", de_refus)?,
            vus: liste(j.get("vus")?, id)?,
            perdue: vrai("perdue")?,
            cree: j.get("cree").map_or(Some(maj), entier)?,
            retour_depuis: match j.get("retour_depuis") {
                None | Some(Value::Null) => None,
                Some(v) => Some(entier(v)?),
            },
            point_du: vrai("point_du")?,
            pas_deposee: vrai("pas_deposee")?,
            demandee: vrai("demandee")?,
            quittee: vrai("quittee")?,
            quittee_par_lui: vrai("quittee_par_lui")?,
            base: j.get("base").map_or(Some(None), |v| id(v).map(Some))?,
            vignette: j.get("vignette").map_or(Some(None), |v| tab(v).map(Some))?,
            groupe: j
                .get("groupe")
                .map_or(Some(None), |v| Groupe::de_json(v).map(Some))?,
        })
    }
}

/// `kps` : KeyPackages faits mais pas encore publiés ; `vues` : empreintes des demandes vues ;
/// `decisions` : demandes tranchées depuis la dernière publication des KeyPackages ; `publies` :
/// KeyPackages du dernier lot publié ; `blocages` : boîtes des identités bloquées, à fermer au
/// serveur (rejouées jusqu'à sa réponse ; clé absente : aucune, et elle n'est écrite que s'il y
/// en a) ; `signalements` : à envoyer, la personne déjà bloquée ou refusée (même règle).
#[derive(Clone, Default, PartialEq, Eq)]
pub struct Appareil {
    /// Identité d'appareil exportée, avec les clés privées de ses KeyPackages.
    pub identite: Option<Secret>,
    pub kps: Vec<Vec<u8>>,
    pub vues: Vec<Vec<u8>>,
    pub decisions: u64,
    pub publies: Vec<Vec<u8>>,
    pub blocages: Vec<Blocage>,
    pub signalements: Vec<Signale>,
}

/// Publication de canal prouvée au serveur (`Publication::preuve`).
pub type PreuveCanal = Box<[u8; TAILLE_PREUVE_CANAL]>;

/// Ce qui prouve que la personne signalée nous a écrit.
#[derive(Clone, PartialEq, Eq)]
pub enum Origine {
    Parle(Parle),
    Canal(PreuveCanal),
}

/// Signalement pas encore reçu par le serveur, avec la preuve que le contact effacé portait.
#[derive(Clone, PartialEq, Eq)]
pub struct Signale {
    /// D'un canal : la clé de publication, pas une identité.
    pub ik: [u8; 32],
    pub origine: Origine,
    pub motif: Motif,
    /// Déjà scellé.
    pub texte: Box<[u8; TAILLE_TEXTE_SCELLE]>,
    /// Jour (depuis 1970) du geste.
    pub jour: u32,
    /// Photos scellées, gardées par l'app : à envoyer une fois le signalement reçu.
    pub photos: u8,
}

/// Boîte à fermer, avec notre jeton de lecture (la conversation, elle, est déjà effacée).
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Blocage {
    pub boite: IdBoite,
    pub lecture: Jeton,
    /// Pour redevenir lecteur si `lecture` ne l'est plus ; absent d'un enregistrement d'avant.
    pub ecriture: Option<Jeton>,
}

impl Appareil {
    pub fn en_json(&self) -> Value {
        let b64 = |l: &[Vec<u8>]| l.iter().map(|x| b64u(x)).collect::<Vec<_>>();
        let mut v = json!({
            "identite": self.identite.as_ref().map(|i| b64u(i)),
            "kps": b64(&self.kps),
            "vues": self.vues.iter().map(|x| hex(x)).collect::<Vec<_>>(),
            "decisions": self.decisions,
            "publies": b64(&self.publies),
        });
        if !self.blocages.is_empty() {
            let l = self.blocages.iter();
            v["blocages"] = l
                .map(|b| {
                    let mut v = json!({ "boite": hex(&b.boite), "lecture": b64u(&b.lecture) });
                    if let Some(e) = &b.ecriture {
                        v["ecriture"] = b64u(e).into();
                    }
                    v
                })
                .collect();
        }
        if !self.signalements.is_empty() {
            let l = self.signalements.iter().map(|s| {
                let (parle, canal) = match &s.origine {
                    Origine::Parle(p) => (Some(b64u(&p.octets())), None),
                    Origine::Canal(p) => (None, Some(b64u(&p[..]))),
                };
                json!({
                    "ik": hex(&s.ik),
                    "parle": parle,
                    "canal": canal,
                    "motif": s.motif as u8,
                    "texte": b64u(&s.texte[..]),
                    "jour": s.jour,
                    "photos": s.photos,
                })
            });
            v["signalements"] = l.collect();
        }
        v
    }

    pub fn de_json(j: &Value) -> Option<Self> {
        let j = j.as_object()?;
        Some(Self {
            identite: match j.get("identite")? {
                Value::Null => None,
                v => Some(Zeroizing::new(octets(v)?)),
            },
            kps: liste(j.get("kps")?, octets)?,
            vues: liste(j.get("vues")?, |v| de_hex(v.as_str()?))?,
            decisions: entier(j.get("decisions")?)?,
            publies: liste(j.get("publies")?, octets)?,
            blocages: ou_vide(j, "blocages", |v| {
                Some(Blocage {
                    boite: id(v.get("boite")?)?,
                    lecture: tab(v.get("lecture")?)?,
                    ecriture: match v.get("ecriture") {
                        Some(e) => Some(tab(e)?),
                        None => None,
                    },
                })
            })?,
            signalements: ou_vide(j, "signalements", |v| {
                Some(Signale {
                    ik: de_hex(v.get("ik")?.as_str()?)?.try_into().ok()?,
                    origine: match v.get("canal") {
                        Some(x) if !x.is_null() => Origine::Canal(octets(x)?.try_into().ok()?),
                        _ => Origine::Parle(Parle::lire(&tab(v.get("parle")?)?)),
                    },
                    motif: Motif::lire(entier(v.get("motif")?)?)?,
                    texte: octets(v.get("texte")?)?.try_into().ok()?,
                    jour: entier(v.get("jour")?)?.try_into().ok()?,
                    photos: match v.get("photos") {
                        Some(n) => entier(n)?.try_into().ok()?,
                        None => 0,
                    },
                })
            })?,
        })
    }
}

#[derive(Clone, Default, PartialEq, Eq)]
pub struct Garde {
    pub convs: BTreeMap<IdBoite, Conv>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum EtatEnvoi {
    Envoi,
    Depose,
    PasEncoreRemis,
}

impl Garde {
    pub(crate) fn envoi(&self, boite: &IdBoite, id: &Id) -> Option<&Envoi> {
        self.convs.get(boite)?.envois.iter().find(|e| e.id == *id)
    }

    /// `maintenant` : heure du serveur (ms), celle de `depuis`.
    pub fn etat_envoi(&self, id: &Id, maintenant: u64) -> EtatEnvoi {
        match self
            .convs
            .values()
            .find_map(|c| c.envois.iter().find(|e| e.id == *id))
        {
            None => EtatEnvoi::Depose,
            Some(e) if maintenant >= e.depuis.saturating_add(REMIS_MS) => EtatEnvoi::PasEncoreRemis,
            Some(_) => EtatEnvoi::Envoi,
        }
    }
}

pub(crate) fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// Hex minuscule seulement : un identifiant n'a qu'une écriture.
fn de_hex(s: &str) -> Option<Vec<u8>> {
    let chiffre = |c: u8| match c {
        b'0'..=b'9' => Some(c - b'0'),
        b'a'..=b'f' => Some(c - b'a' + 10),
        _ => None,
    };
    let s = s.as_bytes();
    if !s.len().is_multiple_of(2) {
        return None;
    }
    s.chunks(2)
        .map(|p| Some(chiffre(p[0])? << 4 | chiffre(p[1])?))
        .collect()
}

pub(crate) fn id(v: &Value) -> Option<Id> {
    de_hex(v.as_str()?)?.try_into().ok()
}

pub(crate) fn octets(v: &Value) -> Option<Vec<u8>> {
    unb64u(v.as_str()?).ok()
}

pub(crate) fn tab<const N: usize>(v: &Value) -> Option<[u8; N]> {
    octets(v)?.try_into().ok()
}

pub(crate) fn entier(v: &Value) -> Option<u64> {
    v.as_u64().filter(|n| *n <= ENTIER_MAX)
}

pub(crate) fn liste<T>(v: &Value, f: impl Fn(&Value) -> Option<T>) -> Option<Vec<T>> {
    v.as_array()?.iter().map(f).collect()
}

/// Liste absente ou nulle (enregistrement ancien) : vide.
fn ou_vide<T>(
    j: &Map<String, Value>,
    cle: &str,
    f: impl Fn(&Value) -> Option<T>,
) -> Option<Vec<T>> {
    match j.get(cle) {
        None | Some(Value::Null) => Some(Vec::new()),
        Some(v) => liste(v, f),
    }
}

pub(crate) fn en_ids(l: &[Id]) -> Vec<String> {
    l.iter().map(|x| hex(x)).collect()
}

fn en_envois(l: &[Envoi]) -> Vec<Value> {
    let en = |e: &Envoi| {
        let mut v = json!({
            "id": hex(&e.id),
            "trames": e.trames.iter().map(|t| b64u(t)).collect::<Vec<_>>(),
            "depuis": e.depuis,
            "echeance": e.echeance,
            "epoque": e.epoque,
            "clair": e.clair.as_ref().map(|c| b64u(c)),
            "minuteur": e.minuteur,
            "profil": e.profil,
        });
        if let Some(r) = &e.retire {
            v["retire"] = json!(hex(r));
        }
        v
    };
    l.iter().map(en).collect()
}

fn de_envoi(v: &Value) -> Option<Envoi> {
    let e = v.as_object()?;
    let minuteur = u8::try_from(entier(e.get("minuteur")?)?).ok()?;
    let depuis = entier(e.get("depuis")?)?;
    // Écrit avant les champs `echeance` et `profil` : celle de son minuteur, message de l'utilisateur.
    let prevue = echeance(minuteur, depuis)?;
    Some(Envoi {
        id: id(e.get("id")?)?,
        retire: match e.get("retire") {
            Some(r) => Some(id(r)?),
            None => None,
        },
        trames: liste(e.get("trames")?, octets)?,
        depuis,
        echeance: e.get("echeance").map_or(Some(prevue), entier)?,
        epoque: entier(e.get("epoque")?)?,
        clair: match e.get("clair")? {
            Value::Null => None,
            v => Some(Zeroizing::new(octets(v)?)),
        },
        minuteur,
        profil: e.get("profil").map_or(Some(false), Value::as_bool)?,
    })
}

fn de_refus(v: &Value) -> Option<Refuse> {
    let raison = match v.get("raison")?.as_str()? {
        "boite" => Raison::Boite,
        "trame" => Raison::Trame,
        _ => return None,
    };
    Some(Refuse {
        id: id(v.get("id")?)?,
        raison,
    })
}
