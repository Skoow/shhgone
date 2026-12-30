//! Départ d'une identité ajoutée, supprimée ou finie (conception des identités §6). Tout ce que
//! l'appareil garde d'elle laisse la place, d'un bloc, à une note : sa boîte de demandes et un
//! message `fin` déjà scellé par discussion. Puis elle quitte le coffre, puis le serveur, et ses
//! contacts sont prévenus. Chaque pas est refait jusqu'à sa réponse, aussi après un arrêt de
//! l'app ; à la fin, la note est effacée.
use super::commun::Commun;
use super::{Action, Ecriture, Recue};
use crate::annuaire;
use crate::coffres::IdIdentite;
use crate::conversations::{self, Adieu, Cx};
use crate::garde::{Garde, Secret};
use crate::protocole::Code;
use crate::transport::{self, Contexte, Erreur, Transport};
use serde_json::{Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_salon::effacer_json;
use std::collections::VecDeque;
use zeroize::Zeroizing;

const ATTENTE_MIN: u64 = 60_000;
const ATTENTE_MAX: u64 = 3_600_000;

enum Etape {
    /// Note à ranger à la place de tout le reste.
    Note,
    Coffre,
    Serveur,
    Adieux,
    /// Note à effacer.
    Fin,
}

pub(super) struct Depart {
    pub id: IdIdentite,
    /// Demandes de suppression à répondre une fois la note rangée.
    pub demandes: Vec<u64>,
    boite: Boite,
    adieux: VecDeque<Adieu>,
    etape: Etape,
    /// Numéro de l'écriture ou de la requête en cours.
    en_cours: Option<u64>,
    transport: Transport,
    /// Après un échec : pas avant cette heure.
    reprise: Option<u64>,
    attente: u64,
}

/// Secret de sa boîte de demandes ; `None` : jamais inscrite, le serveur ne la connaît pas.
type Boite = Option<Zeroizing<[u8; 32]>>;

fn lire_note(octets: &[u8]) -> Option<(Boite, VecDeque<Adieu>)> {
    let mut v: Value = serde_json::from_slice(octets).ok()?;
    let champ = |v: &Value| unb64u(v.as_str()?).ok();
    let adieu = |v: &Value| {
        let trames = v["trames"].as_array()?.iter().map(champ);
        Some(Adieu {
            id: champ(&v["id"])?.try_into().ok()?,
            ecriture: champ(&v["ecriture"])?.try_into().ok()?,
            trames: trames.collect::<Option<_>>()?,
        })
    };
    let boite = champ(&v["boite"]).and_then(|b| b.try_into().ok());
    let adieux: Option<VecDeque<_>> = v["adieux"].as_array()?.iter().map(adieu).collect();
    effacer_json(&mut v);
    Some((boite.map(Zeroizing::new), adieux.unwrap_or_default()))
}

impl Depart {
    pub fn nouveau(id: IdIdentite, demandes: Vec<u64>, boite: Boite, adieux: Vec<Adieu>) -> Self {
        Self {
            id,
            demandes,
            boite,
            adieux: adieux.into(),
            etape: Etape::Note,
            en_cours: None,
            transport: Transport::new(),
            reprise: None,
            attente: ATTENTE_MIN,
        }
    }

    /// Note gardée ; illisible : l'identité quitte au moins le coffre.
    pub fn repris(id: IdIdentite, note: &Secret) -> Self {
        let (boite, adieux) = lire_note(note).unwrap_or_default();
        Self {
            etape: Etape::Coffre,
            ..Self::nouveau(id, Vec::new(), boite, adieux.into())
        }
    }

    pub fn note_rangee(&self) -> bool {
        !matches!(self.etape, Etape::Note)
    }

    fn note(&self) -> Secret {
        let adieu = |a: &Adieu| {
            let trames: Vec<String> = a.trames.iter().map(|t| b64u(t)).collect();
            json!({ "id": b64u(&a.id), "ecriture": b64u(&a.ecriture), "trames": trames })
        };
        let mut v = json!({
            "boite": self.boite.as_ref().map(|b| b64u(&**b)),
            "adieux": self.adieux.iter().map(adieu).collect::<Vec<_>>(),
        });
        let octets = Zeroizing::new(v.to_string().into_bytes());
        effacer_json(&mut v);
        octets
    }

    /// Le pas suivant, si rien n'est en cours.
    pub fn avancer(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        if self.en_cours.is_some() || self.reprise.is_some_and(|a| a > cx.t) {
            return;
        }
        self.reprise = None;
        if matches!(self.etape, Etape::Coffre) {
            // Coffre pas encore lu : l'inscription le lit.
            let Some(p) = commun.prive() else {
                return;
            };
            if p.ajoutee(self.id).is_some() {
                self.en_cours = Some(commun.ecrire(Some(self.id), Ecriture::Retrait, out));
                return;
            }
            self.etape = Etape::Serveur;
        }
        if matches!(self.etape, Etape::Serveur) {
            if let Some(b) = &self.boite {
                self.en_cours = Some(commun.demander(annuaire::supprimer_identite(b), out));
                return;
            }
            self.etape = Etape::Adieux;
        }
        if matches!(self.etape, Etape::Adieux) {
            if let Some(a) = self.adieux.front() {
                let e = transport::Evenement::Deposer {
                    id: a.id,
                    ecriture: a.ecriture,
                    trames: a.trames.clone(),
                };
                self.en_cours = Some(0);
                return self.transport(commun, cx, e, out);
            }
            self.etape = Etape::Fin;
            self.transport(commun, cx, transport::Evenement::Fermer, out);
        }
        let octets = matches!(self.etape, Etape::Note).then(|| self.note());
        let ecriture = commun.suivant();
        self.en_cours = Some(ecriture);
        out.push(Action::Depart { ecriture, octets });
    }

    /// Fin du pas en cours ; faux : refait plus tard.
    fn fait(&mut self, commun: &mut Commun, cx: &Cx, ok: bool, out: &mut Vec<Action>) {
        self.en_cours = None;
        if !ok {
            let a = cx.t + self.attente;
            self.attente = (self.attente * 2).min(ATTENTE_MAX);
            self.reprise = Some(a);
            return out.push(Action::Reveiller { a });
        }
        self.attente = ATTENTE_MIN;
        self.avancer(commun, cx, out);
    }

    /// Vrai : la note est effacée, le départ est fini.
    pub fn note_faite(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        ecriture: u64,
        ok: bool,
        out: &mut Vec<Action>,
    ) -> bool {
        if self.en_cours != Some(ecriture) {
            return false;
        }
        if ok && matches!(self.etape, Etape::Fin) {
            return true;
        }
        if ok {
            self.etape = Etape::Coffre;
        }
        self.fait(commun, cx, ok, out);
        false
    }

    pub fn coffre_fait(&mut self, commun: &mut Commun, cx: &Cx, n: u64, out: &mut Vec<Action>) {
        if matches!(self.etape, Etape::Coffre) && self.en_cours == Some(n) {
            let ok = commun.jeu(Some(self.id)).is_none();
            self.fait(commun, cx, ok, out);
        }
    }

    pub fn reponse(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        requete: u64,
        reponse: Option<&Recue>,
        out: &mut Vec<Action>,
    ) {
        if matches!(self.etape, Etape::Serveur) && self.en_cours == Some(requete) {
            let ok = reponse.is_some_and(|r| annuaire::lire_rien(&r.http(cx)).is_ok());
            if ok {
                self.etape = Etape::Adieux;
            }
            self.fait(commun, cx, ok, out);
        }
    }

    /// Vie de sa connexion ; le reste ne la concerne plus.
    pub fn conversations(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        e: conversations::Evenement,
        out: &mut Vec<Action>,
    ) {
        use conversations::Evenement as C;
        use transport::Evenement as T;
        let e = match e {
            C::Ouverte { connexion } => T::Ouverte { connexion },
            C::Recu { connexion, octets } => T::Recu { connexion, octets },
            C::Fermee { connexion, code } => T::Fermee { connexion, code },
            _ => return,
        };
        self.transport(commun, cx, e, out);
    }

    pub fn heure(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        self.transport(commun, cx, transport::Evenement::Heure, out);
        self.avancer(commun, cx, out);
    }

    pub fn reseau_revenu(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        (self.reprise, self.attente) = (None, ATTENTE_MIN);
        self.avancer(commun, cx, out);
    }

    pub fn fermer(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        self.transport(commun, cx, transport::Evenement::Fermer, out);
    }

    fn transport(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        e: transport::Evenement,
        out: &mut Vec<Action>,
    ) {
        use conversations::Action as C;
        use transport::Action as T;
        let garde = Garde::default();
        let contexte = Contexte {
            garde: &garde,
            t: cx.t,
            alea: cx.alea,
        };
        for a in self.transport.traiter(&contexte, e) {
            out.push(match a {
                T::Connecter { connexion } => Action::Conversations(C::Connecter { connexion }),
                T::Fermer { connexion } => Action::Conversations(C::Fermer { connexion }),
                T::Envoyer { connexion, octets } => {
                    Action::Conversations(C::Envoyer { connexion, octets })
                }
                T::Reveiller { a } => Action::Reveiller { a },
                T::Reponse { id, resultat } => {
                    if self.adieux.front().is_some_and(|a| a.id == id) {
                        self.adieu_fait(commun, cx, resultat.err(), out);
                    }
                    continue;
                }
                _ => continue,
            });
        }
    }

    /// Refusé pour de bon (boîte disparue ou fermée) : il n'y a plus personne à prévenir.
    fn adieu_fait(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        e: Option<Erreur>,
        out: &mut Vec<Action>,
    ) {
        let ok = match e {
            Some(Erreur::Refus(c)) => !matches!(c, Code::Limite | Code::BoitePleine),
            e => e.is_none(),
        };
        if ok {
            self.adieux.pop_front();
        }
        self.fait(commun, cx, ok, out);
    }
}
