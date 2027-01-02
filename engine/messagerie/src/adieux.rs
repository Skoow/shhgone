//! Derniers messages d'une identité, scellés d'avance et déposés un à la fois sur une connexion à
//! elle, sans les conversations, déjà effacées. Refait jusqu'à la réponse du serveur, de plus en plus
//! tard.
use crate::conversations::{Action, Adieu, Cx, DernierMot, Evenement};
use crate::garde::Garde;
use crate::protocole::{Code, SurCanal, canal};
use crate::transport::{self, Contexte, Erreur, Transport};
use serde_json::{Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_salon::boite_de;
use std::collections::VecDeque;

pub(crate) const ATTENTE_MIN: u64 = 5_000;
const ATTENTE_MAX: u64 = 3_600_000;

/// Heure du nouvel essai, un quart de l'attente de plus au hasard : tous les téléphones ne reviennent pas ensemble. L'attente double.
pub(crate) fn apres_echec(cx: &Cx, attente: &mut u64) -> u64 {
    let a = cx.t + *attente + *attente * u64::from(cx.alea) / (4 << 16);
    *attente = (*attente * 2).min(ATTENTE_MAX);
    a
}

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
            let membre = a.membre.map(|m| b64u(&m));
            let mut v =
                json!({ "id": b64u(&a.id), "ecriture": b64u(&a.ecriture), "membre": membre });
            match &a.quoi {
                DernierMot::Trames(l) => v["trames"] = l.iter().map(|t| b64u(t)).collect(),
                DernierMot::Liste { epoque, membres } => {
                    let l = membres.iter().map(|(l, chef)| json!([b64u(l), chef]));
                    v["epoque"] = json!(epoque);
                    v["liste"] = l.collect();
                }
                DernierMot::Fermer => v["fermer"] = json!(true),
                DernierMot::QuitterCanal(x) => v["quitter"] = json!(b64u(x)),
            }
            v
        };
        self.l.iter().map(adieu).collect()
    }

    pub fn de_json(v: &Value) -> Option<Self> {
        let adieu = |v: &Value| {
            let quoi = if let Some(l) = v["trames"].as_array() {
                DernierMot::Trames(l.iter().map(champ).collect::<Option<_>>()?)
            } else if let Some(l) = v["liste"].as_array() {
                let l = (l.iter()).map(|x| Some((champ(&x[0])?.try_into().ok()?, x[1].as_bool()?)));
                DernierMot::Liste {
                    epoque: v["epoque"].as_u64()?,
                    membres: l.collect::<Option<_>>()?,
                }
            } else {
                let quitter = champ(&v["quitter"]).map(DernierMot::QuitterCanal);
                quitter.or_else(|| v["fermer"].as_bool().map(|_| DernierMot::Fermer))?
            };
            Some(Adieu {
                id: champ(&v["id"])?.try_into().ok()?,
                ecriture: champ(&v["ecriture"])?.try_into().ok()?,
                membre: match v.get("membre") {
                    None | Some(Value::Null) => None,
                    Some(m) => Some(champ(m)?.try_into().ok()?),
                },
                quoi,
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
            let (id, ecriture, membre) = (a.id, a.ecriture, a.membre);
            let e = match &a.quoi {
                DernierMot::Trames(l) => transport::Evenement::Deposer {
                    id,
                    ecriture,
                    membre,
                    trames: l.clone(),
                    retire: None,
                },
                DernierMot::Liste { epoque, membres } => transport::Evenement::Lister {
                    id,
                    ecriture,
                    membre: membre.unwrap_or_default(),
                    epoque: *epoque,
                    membres: membres.clone(),
                    jeton: Vec::new(),
                },
                DernierMot::Fermer => transport::Evenement::FermerBoite {
                    id,
                    boite: boite_de(&ecriture),
                    lecture: membre.unwrap_or_default(),
                },
                DernierMot::QuitterCanal(x) => {
                    let membre = membre.unwrap_or_default();
                    transport::Evenement::Canal {
                        id,
                        boite: boite_de(&ecriture),
                        m: canal(&id, &ecriture, &membre, SurCanal::Quitter, x),
                    }
                }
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
            let a = apres_echec(cx, &mut self.attente);
            self.reprise = Some(a);
            return out.push(Action::Reveiller { a });
        }
        self.l.pop_front();
        self.attente = ATTENTE_MIN;
        self.avancer(cx, out);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Jamais deux essais à moins de 5 s, et de plus en plus loin : une heure au plus, au hasard près.
    #[test]
    fn essais_de_plus_en_plus_espaces() {
        for alea in [0, u16::MAX] {
            let mut x = Adieux::nouveau(vec![Adieu {
                id: [1; 16],
                ecriture: [2; 32],
                membre: None,
                quoi: DernierMot::Fermer,
            }]);
            let mut cx = Cx {
                t: 0,
                maintenant: 0,
                alea,
            };
            let mut ecarts = Vec::new();
            for _ in 0..14 {
                x.en_vol = true;
                x.fait(&cx, Some(Erreur::Reseau), &mut Vec::new());
                let a = x.reprise.unwrap();
                ecarts.push(a - cx.t);
                cx.t = a;
            }
            assert!((5_000..6_250).contains(&ecarts[0]), "{ecarts:?}");
            assert!(ecarts.windows(2).all(|l| l[0] <= l[1]), "{ecarts:?}");
            let fin = ecarts[13];
            assert!((ATTENTE_MAX..ATTENTE_MAX * 5 / 4).contains(&fin), "{fin}");
        }
    }
}
