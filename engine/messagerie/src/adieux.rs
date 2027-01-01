//! Derniers messages d'une identité, scellés d'avance et déposés un à la fois sur une connexion à
//! elle, sans les conversations, déjà effacées. Refait jusqu'à la réponse du serveur, de plus en plus
//! tard.
use crate::conversations::{Action, Adieu, Cx, Evenement};
use crate::garde::Garde;
use crate::protocole::Code;
use crate::transport::{self, Contexte, Erreur, Transport};
use serde_json::{Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use std::collections::VecDeque;

pub(crate) const ATTENTE_MIN: u64 = 60_000;
pub(crate) const ATTENTE_MAX: u64 = 3_600_000;

pub(crate) struct Adieux {
    l: VecDeque<Adieu>,
    transport: Transport,
    en_vol: bool,
    /// Après un échec : pas avant cette heure.
    reprise: Option<u64>,
    attente: u64,
}

pub(crate) fn champ(v: &Value) -> Option<Vec<u8>> {
    unb64u(v.as_str()?).ok()
}

impl Default for Adieux {
    fn default() -> Self {
        Self::nouveau(Vec::new())
    }
}

impl Adieux {
    pub fn nouveau(l: Vec<Adieu>) -> Self {
        Self {
            l: l.into(),
            transport: Transport::new(),
            en_vol: false,
            reprise: None,
            attente: ATTENTE_MIN,
        }
    }

    pub fn en_json(&self) -> Value {
        let adieu = |a: &Adieu| {
            let trames: Vec<String> = a.trames.iter().map(|t| b64u(t)).collect();
            let membre = a.membre.map(|m| b64u(&m));
            json!({ "id": b64u(&a.id), "ecriture": b64u(&a.ecriture), "membre": membre, "trames": trames })
        };
        self.l.iter().map(adieu).collect()
    }

    pub fn de_json(v: &Value) -> Option<Self> {
        let adieu = |v: &Value| {
            let trames = v["trames"].as_array()?.iter().map(champ);
            Some(Adieu {
                id: champ(&v["id"])?.try_into().ok()?,
                ecriture: champ(&v["ecriture"])?.try_into().ok()?,
                membre: match v.get("membre") {
                    None | Some(Value::Null) => None,
                    Some(m) => Some(champ(m)?.try_into().ok()?),
                },
                trames: trames.collect::<Option<_>>()?,
            })
        };
        let l = v.as_array()?.iter().map(adieu).collect::<Option<_>>()?;
        Some(Self::nouveau(l))
    }

    pub fn finis(&self) -> bool {
        self.l.is_empty()
    }

    /// Le suivant, si rien n'est en route.
    pub fn avancer(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        if self.en_vol || self.reprise.is_some_and(|a| a > cx.t) {
            return;
        }
        self.reprise = None;
        if let Some(a) = self.l.front() {
            let e = transport::Evenement::Deposer {
                id: a.id,
                ecriture: a.ecriture,
                membre: a.membre,
                trames: a.trames.clone(),
            };
            self.en_vol = true;
            self.transport(cx, e, out);
        }
    }

    /// Vie de sa connexion ; le reste ne la concerne pas.
    pub fn recevoir(&mut self, cx: &Cx, e: Evenement, out: &mut Vec<Action>) {
        use transport::Evenement as T;
        let e = match e {
            Evenement::Ouverte { connexion } => T::Ouverte { connexion },
            Evenement::Recu { connexion, octets } => T::Recu { connexion, octets },
            Evenement::Fermee { connexion, code } => T::Fermee { connexion, code },
            _ => return,
        };
        self.transport(cx, e, out);
    }

    pub fn heure(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        self.transport(cx, transport::Evenement::Heure, out);
        self.avancer(cx, out);
    }

    pub fn reseau_revenu(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        (self.reprise, self.attente) = (None, ATTENTE_MIN);
        self.avancer(cx, out);
    }

    pub fn fermer(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        self.transport(cx, transport::Evenement::Fermer, out);
    }

    fn transport(&mut self, cx: &Cx, e: transport::Evenement, out: &mut Vec<Action>) {
        use transport::Action as T;
        let garde = Garde::default();
        let contexte = Contexte {
            garde: &garde,
            t: cx.t,
            alea: cx.alea,
        };
        for a in self.transport.traiter(&contexte, e) {
            out.push(match a {
                T::Connecter { connexion } => Action::Connecter { connexion },
                T::Fermer { connexion } => Action::Fermer { connexion },
                T::Envoyer { connexion, octets } => Action::Envoyer { connexion, octets },
                T::Reveiller { a } => Action::Reveiller { a },
                T::Reponse { id, resultat } => {
                    if self.l.front().is_some_and(|a| a.id == id) {
                        self.fait(cx, resultat.err(), out);
                    }
                    continue;
                }
                _ => continue,
            });
        }
    }

    /// Refusé pour de bon (boîte disparue ou fermée) : il n'y a plus personne à prévenir.
    fn fait(&mut self, cx: &Cx, e: Option<Erreur>, out: &mut Vec<Action>) {
        self.en_vol = false;
        let refait = match e {
            Some(Erreur::Refus(c)) => matches!(c, Code::Limite | Code::BoitePleine),
            e => e.is_some(),
        };
        if refait {
            let a = cx.t + self.attente;
            self.attente = (self.attente * 2).min(ATTENTE_MAX);
            self.reprise = Some(a);
            return out.push(Action::Reveiller { a });
        }
        self.l.pop_front();
        self.attente = ATTENTE_MIN;
        self.avancer(cx, out);
    }
}
