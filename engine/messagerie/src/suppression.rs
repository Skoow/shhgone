//! Compte supprimé (D42-236) : ce que la personne a écrit s'efface chez ses contacts, puis tout ici.
//!
//! La machine de tête est fermée ([`crate::app::Evenement::Fermer`]) sans rien effacer du disque ;
//! celle-ci prend sa place avec ce que l'appareil garde de chaque identité. Le compte n'existe plus :
//! pas de coffre, et le jeton de session ne sert plus qu'aux laissez-passer des boîtes, 6 lots en tout.
//!
//! 1. Conversations relues tant que le serveur répond, [`RELEVE_MS`] au plus : un message scellé
//!    sous des clés que l'autre n'a plus serait illisible pour lui.
//! 2. Un message `adieu` scellé pour chaque conversation ; une note qui ne porte qu'eux remplace, d'un
//!    bloc, tout ce que l'appareil garde ([`Action::Note`]).
//! 3. Messages déposés, refaits jusqu'à la réponse, aussi après un arrêt de l'app
//!    ([`Suppression::reprendre`]) ; [`DUREE_MS`] au plus : passé ce délai, rien de ce que la personne
//!    a écrit n'existe plus nulle part.
//!
//! App arrêtée avant la note : le serveur redit que le compte est supprimé, tout recommence.
use crate::adieux::Adieux;
use crate::annuaire::Requete;
use crate::app::Soi;
use crate::contacts::Recue;
use crate::conversations::{self, Conversations, Cx, Enregistrement};
use crate::garde::{Appareil, JOUR, Secret, entier};
use crate::passes::{Passes, Sortie};
use serde_json::{Value, json};
use shhdrop_core::encoding::b64u;
use shhdrop_salon::{IdentiteCompte, MessageConv, effacer_json};
use std::collections::{BTreeSet, VecDeque};

const RELEVE_MS: u64 = 10_000;
const DUREE_MS: u64 = 7 * JOUR;
/// Avant de refaire une écriture ratée.
const ATTENTE_NOTE: u64 = 5_000;

/// Le serveur dit que le compte est supprimé. Lui seul : un téléphone déconnecté (`effacer`), banni ou
/// à la session finie n'efface rien chez les autres.
pub fn annoncee(statut: u16, corps: &[u8]) -> bool {
    let v = || serde_json::from_slice::<Value>(corps).ok();
    statut == 401 && v().is_some_and(|v| v["error"] == "supprime")
}

/// Ce que l'appareil garde d'une identité, déchiffré par l'app.
pub struct Gardee {
    pub soi: Soi,
    pub appareil: Option<Secret>,
    pub enregistrements: Vec<Enregistrement>,
    /// Identité déjà en train de partir : sa note ([`crate::contacts::Action::Depart`]).
    pub depart: Option<Secret>,
}

pub enum Evenement {
    /// `Ouverte`, `Recu`, `Fermee` et `Range` ; les autres sont ignorés.
    Conversations {
        soi: Soi,
        evenement: conversations::Evenement,
    },
    /// Réponse à [`Action::Requete`] ; `None` : pas de réponse.
    Reponse {
        requete: u64,
        reponse: Option<Recue>,
    },
    /// Réponse à [`Action::Note`].
    NoteRangee {
        ecriture: u64,
        ok: bool,
    },
    Heure,
    ReseauRevenu,
}

pub enum Action {
    /// `Connecter`, `Fermer`, `Envoyer`, `Ranger` ou `Effacer`, chaque identité sur sa connexion.
    Conversations {
        soi: Soi,
        action: conversations::Action,
    },
    /// Envoyer la requête, avec le jeton de session d'avant.
    Requete { requete: u64, quoi: Requete },
    /// `octets` : les garder, chiffrés, à la place de tout ce que l'appareil garde (jeton de session
    /// à part), d'un bloc. Absents : effacer la note, puis se déconnecter du serveur ; c'est fini.
    Note {
        ecriture: u64,
        octets: Option<Secret>,
    },
    /// Envoyer [`Evenement::Heure`] à `a` ; remplace le réveil demandé avant.
    Reveiller { a: u64 },
}

enum Etape {
    Relire { limite: u64 },
    Note,
    Adieux,
    Fin,
}

struct Identite {
    soi: Soi,
    conversations: Option<Conversations>,
    adieux: Adieux,
}

pub struct Suppression {
    etape: Etape,
    identites: Vec<Identite>,
    /// Heure du serveur.
    fin: u64,
    ecriture: u64,
    en_cours: bool,
    /// Écriture ratée : pas avant cette heure.
    reprise: Option<u64>,
    reveils: BTreeSet<u64>,
    reveil: Option<u64>,
    passes: Passes,
    requete: u64,
}

fn lire(note: &[u8]) -> Option<(u64, Vec<Identite>)> {
    let mut v: Value = serde_json::from_slice(note).ok()?;
    let lues = || {
        let l = v["identites"].as_array()?.iter().map(|x| {
            Some(Identite {
                soi: match &x["soi"] {
                    Value::Null => None,
                    s => Some(crate::adieux::champ(s)?.try_into().ok()?),
                },
                conversations: None,
                adieux: Adieux::de_json(&x["adieux"])?,
            })
        });
        Some((entier(&v["fin"])?, l.collect::<Option<_>>()?))
    };
    let r = lues();
    effacer_json(&mut v);
    r
}

/// Messages d'une identité déjà en train de partir.
fn scelles(note: &[u8]) -> Option<Adieux> {
    let mut v: Value = serde_json::from_slice(note).ok()?;
    let l = Adieux::de_json(&v["adieux"]);
    effacer_json(&mut v);
    l
}

impl Suppression {
    /// `cx.maintenant` : l'heure de la réponse qui annonce la suppression ; `hote` : celui du site.
    pub fn nouvelle(cx: &Cx, hote: String, compte: &str, l: Vec<Gardee>) -> (Self, Vec<Action>) {
        let limite = cx.t + RELEVE_MS;
        let mut m = Self::avec(hote, Etape::Relire { limite }, cx.maintenant + DUREE_MS);
        m.reveils.insert(limite);
        let mut out = Vec::new();
        for g in l {
            m.identites.push(Identite {
                soi: g.soi,
                conversations: None,
                adieux: g.depart.and_then(|n| scelles(&n)).unwrap_or_default(),
            });
            let a = g.appareil.and_then(|o| serde_json::from_slice(&o).ok());
            let Some(a) = a.and_then(|mut v: Value| {
                let a = Appareil::de_json(&v);
                effacer_json(&mut v);
                a
            }) else {
                continue;
            };
            let identite = a.identite.and_then(|e| IdentiteCompte::importer(&e).ok());
            let Some(identite) = identite else { continue };
            let o = conversations::Ouverture {
                identite,
                cle: None,
                age: None,
                pseudo: String::new(),
                compte: compte.to_owned(),
                enregistrements: g.enregistrements,
                coffre: Vec::new(),
                canaux: Vec::new(),
                blocages: a.blocages,
            };
            if let Ok((c, actions)) = Conversations::ouvrir(cx, o) {
                let i = m.identites.len() - 1;
                m.identites[i].conversations = Some(c);
                m.des_conversations(cx, i, actions, &mut out);
            }
        }
        m.suivre(cx, &mut out);
        (m, out)
    }

    /// App relancée avec une note gardée ; illisible : elle est effacée.
    pub fn reprendre(cx: &Cx, hote: String, note: &[u8]) -> (Self, Vec<Action>) {
        let (fin, identites) = lire(note).unwrap_or_default();
        let mut m = Self::avec(hote, Etape::Adieux, fin);
        m.identites = identites;
        let mut out = Vec::new();
        m.suivre(cx, &mut out);
        (m, out)
    }

    fn avec(hote: String, etape: Etape, fin: u64) -> Self {
        Self {
            etape,
            identites: Vec::new(),
            fin,
            ecriture: 0,
            en_cours: false,
            reprise: None,
            reveils: BTreeSet::new(),
            reveil: None,
            passes: Passes::nouveau(hote, None),
            requete: 0,
        }
    }

    pub fn traiter(&mut self, cx: &Cx, e: Evenement) -> Vec<Action> {
        let mut out = Vec::new();
        match e {
            Evenement::Conversations { soi, evenement } => {
                let mut l = Vec::new();
                let entres = self.passes.entrer(cx, soi, evenement, &mut l);
                self.dire_passes(l, &mut out);
                if let Some(i) = self.identites.iter().position(|x| x.soi == soi) {
                    for e in entres {
                        self.a_l_identite(cx, i, e, &mut out);
                    }
                }
            }
            Evenement::Reponse { requete, reponse } if self.passes.attend(requete) => {
                let r = reponse.as_ref().map(|r| r.http(cx));
                self.passes.reponse(cx, r.as_ref());
            }
            Evenement::Reponse { .. } => {}
            Evenement::NoteRangee { ecriture, ok }
                if self.en_cours && ecriture == self.ecriture =>
            {
                self.en_cours = false;
                if !ok {
                    self.reprise = Some(cx.t + ATTENTE_NOTE);
                    self.reveils.insert(cx.t + ATTENTE_NOTE);
                } else if matches!(self.etape, Etape::Note) {
                    self.etape = Etape::Adieux;
                } else {
                    // Finie : plus rien à demander.
                    self.en_cours = true;
                }
            }
            Evenement::NoteRangee { .. } => {}
            Evenement::Heure => {
                self.reveils.retain(|a| *a > cx.t);
                self.reveil = None;
                for i in 0..self.identites.len() {
                    if self.identites[i].conversations.is_some() {
                        let e = conversations::Evenement::Heure;
                        self.a_l_identite(cx, i, e, &mut out);
                    } else if matches!(self.etape, Etape::Adieux) {
                        self.aux_adieux(cx, i, &mut out, |x, out| x.heure(cx, out));
                    }
                }
            }
            Evenement::ReseauRevenu => {
                self.passes.reessayer();
                for i in 0..self.identites.len() {
                    if matches!(self.etape, Etape::Adieux) {
                        self.aux_adieux(cx, i, &mut out, |x, out| x.reseau_revenu(cx, out));
                    }
                }
            }
        }
        self.suivre(cx, &mut out);
        out
    }

    fn a_l_identite(
        &mut self,
        cx: &Cx,
        i: usize,
        e: conversations::Evenement,
        out: &mut Vec<Action>,
    ) {
        match &mut self.identites[i].conversations {
            Some(c) => {
                let actions = c.traiter(cx, e);
                self.des_conversations(cx, i, actions, out);
            }
            None => self.aux_adieux(cx, i, out, |x, out| x.recevoir(cx, e, out)),
        }
    }

    fn aux_adieux(
        &mut self,
        cx: &Cx,
        i: usize,
        out: &mut Vec<Action>,
        f: impl FnOnce(&mut Adieux, &mut Vec<conversations::Action>),
    ) {
        let mut l = Vec::new();
        f(&mut self.identites[i].adieux, &mut l);
        for a in l {
            self.dire(cx, i, a, out);
        }
    }

    /// Ni coffre où écrire, ni discussion où remettre : répondu ici.
    fn des_conversations(
        &mut self,
        cx: &Cx,
        i: usize,
        actions: Vec<conversations::Action>,
        out: &mut Vec<Action>,
    ) {
        use conversations::{Action as C, Evenement as V};
        let mut l = VecDeque::from(actions);
        while let Some(a) = l.pop_front() {
            let e = match a {
                C::Message { remise, .. } | C::Revenu { remise, .. } => {
                    V::Remis { remise, ok: true }
                }
                C::Coffre { ecriture, .. } => V::CoffreEcrit {
                    ecriture,
                    resultat: Ok(()),
                },
                a => {
                    self.dire(cx, i, a, out);
                    continue;
                }
            };
            if let Some(c) = &mut self.identites[i].conversations {
                l.extend(c.traiter(cx, e));
            }
        }
    }

    fn dire(&mut self, cx: &Cx, i: usize, action: conversations::Action, out: &mut Vec<Action>) {
        use conversations::Action as C;
        match action {
            C::Reveiller { a } => {
                self.reveils.insert(a);
            }
            C::Connecter { .. }
            | C::Fermer { .. }
            | C::Envoyer { .. }
            | C::Ranger { .. }
            | C::Effacer { .. } => {
                let soi = self.identites[i].soi;
                let action = self.passes.sortir(cx, soi, action);
                out.extend(action.map(|action| Action::Conversations { soi, action }));
            }
            _ => {}
        }
    }

    fn dire_passes(&mut self, l: Vec<Sortie>, out: &mut Vec<Action>) {
        for s in l {
            match s {
                // Une clé différente n'a plus d'écran où se dire.
                Sortie::Boites(_, conversations::Action::Signaler(_)) => {}
                Sortie::Boites(soi, action) => out.push(Action::Conversations { soi, action }),
                Sortie::Requete(requete, quoi) => out.push(Action::Requete { requete, quoi }),
                Sortie::Reveiller(a) => {
                    self.reveils.insert(a);
                }
            }
        }
    }

    fn suivre(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        self.avancer(cx, out);
        let mut l = Vec::new();
        self.passes.avancer(cx, &mut self.requete, &mut l);
        self.dire_passes(l, out);
        let reveil = self.reveils.first().copied();
        if reveil != self.reveil {
            self.reveil = reveil;
            out.extend(reveil.map(|a| Action::Reveiller { a }));
        }
    }

    fn avancer(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        if let Etape::Relire { limite } = self.etape {
            let mut l = self
                .identites
                .iter()
                .filter_map(|x| x.conversations.as_ref());
            if cx.t < limite && l.any(Conversations::en_retard) {
                return;
            }
            for i in 0..self.identites.len() {
                let Some(mut c) = self.identites[i].conversations.take() else {
                    continue;
                };
                self.identites[i].adieux = Adieux::nouveau(c.adieux(cx, &MessageConv::Adieu));
                let l = c.traiter(cx, conversations::Evenement::Fermer);
                self.des_conversations(cx, i, l, out);
            }
            self.etape = Etape::Note;
        }
        if matches!(self.etape, Etape::Adieux) {
            for i in 0..self.identites.len() {
                self.aux_adieux(cx, i, out, |x, out| x.avancer(cx, out));
            }
            if cx.maintenant < self.fin && !self.identites.iter().all(|x| x.adieux.finis()) {
                return;
            }
            for i in 0..self.identites.len() {
                self.aux_adieux(cx, i, out, |x, out| x.fermer(cx, out));
            }
            self.etape = Etape::Fin;
            self.reveils.clear();
        }
        if self.en_cours || self.reprise.is_some_and(|a| a > cx.t) {
            return;
        }
        (self.reprise, self.en_cours) = (None, true);
        self.ecriture += 1;
        out.push(Action::Note {
            ecriture: self.ecriture,
            octets: matches!(self.etape, Etape::Note).then(|| self.note()),
        });
    }

    fn note(&self) -> Secret {
        let une = |x: &Identite| json!({ "soi": x.soi.map(|id| b64u(&id)), "adieux": x.adieux.en_json() });
        let l: Vec<Value> = self.identites.iter().map(une).collect();
        let mut v = json!({ "fin": self.fin, "identites": l });
        let octets = Secret::new(v.to_string().into_bytes());
        effacer_json(&mut v);
        octets
    }
}
