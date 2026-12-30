//! Départ d'une identité ajoutée, supprimée ou finie (conception des identités §6). Tout ce que
//! l'appareil garde d'elle laisse la place, d'un bloc, à une note : sa boîte de demandes et un
//! message `fin` déjà scellé par discussion. Puis elle quitte le coffre, puis le serveur, et ses
//! contacts sont prévenus. Chaque pas est refait jusqu'à sa réponse, aussi après un arrêt de
//! l'app ; à la fin, la note est effacée.
use super::commun::Commun;
use super::{Action, Ecriture, Recue};
use crate::adieux::{ATTENTE_MAX, ATTENTE_MIN, Adieux, champ};
use crate::annuaire;
use crate::coffres::IdIdentite;
use crate::conversations::{self, Adieu, Cx};
use crate::garde::Secret;
use serde_json::{Value, json};
use shhdrop_core::encoding::b64u;
use shhdrop_salon::effacer_json;
use zeroize::Zeroizing;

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
    adieux: Adieux,
    etape: Etape,
    /// Numéro de l'écriture ou de la requête en cours.
    en_cours: Option<u64>,
    /// Après un échec : pas avant cette heure.
    reprise: Option<u64>,
    attente: u64,
}

/// Secret de sa boîte de demandes ; `None` : jamais inscrite, le serveur ne la connaît pas.
type Boite = Option<Zeroizing<[u8; 32]>>;

fn lire_note(octets: &[u8]) -> Option<(Boite, Adieux)> {
    let mut v: Value = serde_json::from_slice(octets).ok()?;
    let boite = champ(&v["boite"]).and_then(|b| b.try_into().ok());
    let adieux = Adieux::de_json(&v["adieux"]);
    effacer_json(&mut v);
    Some((boite.map(Zeroizing::new), adieux.unwrap_or_default()))
}

impl Depart {
    pub fn nouveau(id: IdIdentite, demandes: Vec<u64>, boite: Boite, adieux: Vec<Adieu>) -> Self {
        Self {
            id,
            demandes,
            boite,
            adieux: Adieux::nouveau(adieux),
            etape: Etape::Note,
            en_cours: None,
            reprise: None,
            attente: ATTENTE_MIN,
        }
    }

    /// Note gardée ; illisible : l'identité quitte au moins le coffre.
    pub fn repris(id: IdIdentite, note: &Secret) -> Self {
        let vide = Self::nouveau(id, Vec::new(), None, Vec::new());
        let (boite, adieux) = lire_note(note).unwrap_or_default();
        Self {
            etape: Etape::Coffre,
            boite,
            adieux,
            ..vide
        }
    }

    pub fn note_rangee(&self) -> bool {
        !matches!(self.etape, Etape::Note)
    }

    fn note(&self) -> Secret {
        let mut v = json!({
            "boite": self.boite.as_ref().map(|b| b64u(&**b)),
            "adieux": self.adieux.en_json(),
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
            aux_adieux(&mut self.adieux, out, |x, out| x.avancer(cx, out));
            if !self.adieux.finis() {
                return;
            }
            self.etape = Etape::Fin;
            aux_adieux(&mut self.adieux, out, |x, out| x.fermer(cx, out));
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
        aux_adieux(&mut self.adieux, out, |x, out| x.recevoir(cx, e, out));
        self.avancer(commun, cx, out);
    }

    pub fn heure(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        if matches!(self.etape, Etape::Adieux) {
            aux_adieux(&mut self.adieux, out, |x, out| x.heure(cx, out));
        }
        self.avancer(commun, cx, out);
    }

    pub fn reseau_revenu(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        (self.reprise, self.attente) = (None, ATTENTE_MIN);
        if matches!(self.etape, Etape::Adieux) {
            aux_adieux(&mut self.adieux, out, |x, out| x.reseau_revenu(cx, out));
        }
        self.avancer(commun, cx, out);
    }

    pub fn fermer(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        aux_adieux(&mut self.adieux, out, |x, out| x.fermer(cx, out));
    }
}

fn aux_adieux(
    x: &mut Adieux,
    out: &mut Vec<Action>,
    f: impl FnOnce(&mut Adieux, &mut Vec<conversations::Action>),
) {
    let mut l = Vec::new();
    f(x, &mut l);
    out.extend(l.into_iter().map(|a| match a {
        conversations::Action::Reveiller { a } => Action::Reveiller { a },
        a => Action::Conversations(a),
    }));
}
