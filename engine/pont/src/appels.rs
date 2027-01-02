//! Appels à deux (conception `docs/conception/specs/2027-01-01-appels-app-design.md`) : ce que l'écran et le média
//! disent, en événements du moteur, et l'inverse. Le média (micro, caméra, WebRTC) n'est pas ici.

use crate::trame::{Recu, Sortie};
use serde_json::{Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_messagerie::Ik;
use shhdrop_messagerie::app::{App, Evenement as E, Soi};
use shhdrop_messagerie::appels::{
    Action, Autre, Candidat, Copie, Description, Enregistre, Etat, EtatLien, Evenement, Fin, Issue,
    Lien, Paire, Qui, Son, Vue,
};
use shhdrop_messagerie::contrats::{Constat, Coupe, Micro};
use zeroize::Zeroizing;

/// Au-delà, les plus anciens manqués d'une app verrouillée s'oublient.
const MANQUES_MAX: usize = 100;

#[derive(Default)]
pub struct Appels {
    /// Correspondants dont un appel vit peut-être.
    avec: Vec<Qui>,
    /// Manqués pas encore dits à l'écran, avec leur heure.
    manques: Vec<(Qui, bool, u64)>,
}

/// Un correspondant que le média redit tel qu'on le lui a donné.
fn qui(r: &Recu) -> Option<Qui> {
    let identite = match r.mot("identite") {
        Some(id) => Some(unb64u(id).ok()?.try_into().ok()?),
        None => None,
    };
    qui_de(r, identite)
}

fn qui_de(r: &Recu, identite: Soi) -> Option<Qui> {
    let ik = unb64u(r.mot("ik")?).ok()?.try_into().ok()?;
    Some(Qui { identite, ik })
}

/// Ce que dit le média ; `None` : mal formé.
pub fn media(r: &mut Recu) -> Option<E> {
    let paire = || r.entier("paire");
    let e = match r.mot("quoi")? {
        "media" => Evenement::Media {
            essai: r.entier("essai")?,
            camera: r.vrai("camera"),
        },
        "decrit" => Evenement::Decrit {
            qui: qui(r)?,
            paire: paire()?,
            sorte: if r.vrai("offre")? {
                Description::Offre
            } else {
                Description::Reponse
            },
            sdp: r.mot("sdp")?.to_owned(),
        },
        "candidat" => Evenement::Candidat {
            qui: qui(r)?,
            paire: paire()?,
            candidat: Candidat {
                candidat: r.mot("candidat")?.to_owned(),
                mid: r.mot("mid").map(str::to_owned),
                ligne: r.entier("ligne").and_then(|l| l.try_into().ok()),
            },
        },
        "lien" => Evenement::Lien {
            qui: qui(r)?,
            paire: paire()?,
            etat: match r.mot("etat")? {
                "lie" => EtatLien::Lie,
                "coupe" => EtatLien::Coupe,
                "echec" => EtatLien::Echec,
                "ferme" => EtatLien::Ferme,
                _ => return None,
            },
        },
        "constat" => {
            return Some(E::Constat(Constat {
                micro: match r.mot("micro")? {
                    "ferme" => Micro::Ferme,
                    "muet" => Micro::Muet,
                    "ouvert" => Micro::Ouvert,
                    _ => return None,
                },
                camera: r.vrai("camera")?,
                son: match r.mot("son") {
                    Some("retour") => Some(Son::Retour),
                    Some("sonnerie") => Some(Son::Sonnerie),
                    Some("occupe") => Some(Son::Occupe),
                    Some("indisponible") => Some(Son::Indisponible),
                    Some("fin") => Some(Son::Fin),
                    Some(_) => return None,
                    None => None,
                },
            }));
        }
        _ => return None,
    };
    Some(E::Appels(e))
}

/// Geste de la personne. Seul « appeler » attend la réponse du moteur.
pub fn geste(demande: u64, quoi: &str, soi: Soi, r: &Recu) -> Option<Evenement> {
    let qui = qui_de(r, soi)?;
    Some(match quoi {
        "appeler" => Evenement::Appeler {
            demande,
            qui,
            video: r.vrai("video")?,
            direct: r.vrai("direct")?,
        },
        "decrocher" => Evenement::Decrocher {
            qui,
            video: r.vrai("video")?,
            direct: r.vrai("direct")?,
        },
        "raccrocher" => Evenement::Raccrocher { qui },
        "refuser" => Evenement::Refuser { qui },
        "micro" => Evenement::Micro {
            qui,
            actif: r.vrai("oui")?,
        },
        "camera" => Evenement::Camera {
            qui,
            active: r.vrai("oui")?,
        },
        "enregistrer" => Evenement::Enregistrer {
            qui,
            oui: r.vrai("oui")?,
        },
        "accorder" => Evenement::Accorder {
            qui,
            oui: r.vrai("oui")?,
        },
        _ => return None,
    })
}

fn son(s: Son) -> &'static str {
    match s {
        Son::Retour => "retour",
        Son::Sonnerie => "sonnerie",
        Son::Occupe => "occupe",
        Son::Indisponible => "indisponible",
        Son::Fin => "fin",
    }
}

impl Appels {
    /// Ce que le média doit faire, dans l'ordre. Les clés et le mot de passe du relais voyagent en morceaux, effacés
    /// après usage.
    pub fn faire(&mut self, s: &mut Sortie, a: Action, heure: u64) {
        let v = match a {
            Action::Media { essai, video, .. } => {
                json!({ "quoi": "ouvrir_micro", "essai": essai, "video": video })
            }
            Action::Lacher { essai } => json!({ "quoi": "lacher", "essai": essai }),
            Action::Permis { jusqu_a } => json!({ "quoi": "permis", "jusqu_a": jusqu_a }),
            Action::Copier { essai, quoi } => {
                let faire = match quoi {
                    Copie::Commencer => "commencer",
                    Copie::Garder => "garder",
                    Copie::Jeter => "jeter",
                };
                json!({ "quoi": "copier", "essai": essai, "faire": faire })
            }
            Action::Son(x) => json!({ "quoi": "son", "son": x.map(son) }),
            Action::Paire { qui, paire, quoi } => {
                let mut v = match quoi {
                    Paire::Ouvrir {
                        essai,
                        relais,
                        direct,
                        offre,
                        cle,
                    } => {
                        let passe = s.poser(Zeroizing::new(relais.credential.into_bytes()));
                        let cle = s.poser(Zeroizing::new(cle.to_vec()));
                        json!({ "quoi": "paire", "essai": essai, "direct": direct, "offre": offre,
                            "urls": relais.urls, "nom": relais.username, "passe": passe, "cle": cle })
                    }
                    Paire::Distante { sorte, sdp, cle } => {
                        let cle = s.poser(Zeroizing::new(cle.to_vec()));
                        json!({ "quoi": "distante", "offre": sorte == Description::Offre, "sdp": sdp,
                            "cle": cle })
                    }
                    Paire::Candidat(c) => json!({ "quoi": "candidat", "candidat": c.candidat,
                        "mid": c.mid, "ligne": c.ligne }),
                    Paire::Fermer => json!({ "quoi": "fermer" }),
                };
                v["ik"] = json!(b64u(&qui.ik));
                v["identite"] = json!(qui.identite.map(|id| b64u(&id)));
                v["paire"] = json!(paire);
                v
            }
            Action::Manque { qui, video } => {
                if self.manques.len() == MANQUES_MAX {
                    self.manques.remove(0);
                }
                return self.manques.push((qui, video, heure));
            }
            Action::Change { qui } => {
                if !self.avec.contains(&qui) {
                    self.avec.push(qui);
                }
                return;
            }
            // Faits par la machine de tête, ou par qui a demandé.
            Action::Appele { .. }
            | Action::Relais { .. }
            | Action::Signaler { .. }
            | Action::Reveiller { .. } => return,
        };
        dire(s, v);
    }

    /// Les appels de cette identité.
    pub fn vues(&mut self, app: &App, soi: Soi, t: u64) -> Vec<Value> {
        self.avec.retain(|q| app.appel(q, t).is_some());
        let l = self.avec.iter().filter(|q| q.identite == soi);
        l.filter_map(|q| Some(vue(&q.ik, &app.appel(q, t)?)))
            .collect()
    }

    /// Identité dont un appel vit : il sonne, appelle ou se tient.
    pub fn vivant(&self, app: &App, t: u64) -> Option<Soi> {
        let vit = |q: &&Qui| {
            let v = app.appel(q, t);
            v.is_some_and(|v| v.sonnerie.is_some() || matches!(v.etat, Etat::Entree | Etat::Dans))
        };
        self.avec.iter().find(vit).map(|q| q.identite)
    }

    /// Ceux d'une autre identité attendent qu'elle se montre.
    pub fn manques(&mut self, soi: Soi) -> Option<Value> {
        let l = self.manques.extract_if(.., |x| x.0.identite == soi);
        let l: Vec<_> = l.collect();
        let un = |(q, video, h): &(Qui, bool, u64)| json!({ "ik": b64u(&q.ik), "video": video, "heure": h });
        (!l.is_empty())
            .then(|| json!({ "a": "manques", "l": l.iter().map(un).collect::<Vec<_>>() }))
    }
}

pub fn couper(s: &mut Sortie, c: Coupe) {
    dire(
        s,
        json!({ "quoi": "couper", "micro": c.micro, "camera": c.camera, "son": c.son,
            "force": c.force }),
    );
}

fn dire(s: &mut Sortie, mut v: Value) {
    v["a"] = json!("media");
    s.dire(v);
}

fn vue(ik: &Ik, v: &Vue) -> Value {
    let etat = match v.etat {
        Etat::Aucun => "aucun",
        Etat::SansNous => "sans_nous",
        Etat::Entree => "entree",
        Etat::Dans => "dans",
    };
    let autre = |a: Autre| {
        let lien = match a.lien {
            Lien::Connexion => "connexion",
            Lien::Lie => "lie",
            Lien::Coupe => "coupe",
        };
        json!({ "video": a.video, "muet": a.muet, "masque": a.masque, "lien": lien })
    };
    let issue = v.issue.map(|i| match i {
        Issue::Refus => "refus",
        Issue::Occupe => "occupe",
        Issue::Absent => "absent",
    });
    let erreur = v.erreur.map(|e| match e {
        Fin::Micro => "micro",
        Fin::Relais => "relais",
        Fin::Duree => "duree",
        Fin::Seul => "seul",
    });
    let enregistre = v.enregistre.map(|e| match e {
        Enregistre::Attend => "attend",
        Enregistre::Demande => "demande",
        Enregistre::Moi => "moi",
        Enregistre::Autre => "autre",
        Enregistre::RefusMoi => "refus_moi",
        Enregistre::RefusAutre => "refus_autre",
    });
    json!({ "ik": b64u(ik), "etat": etat, "enregistre": enregistre, "sonnerie": v.sonnerie, "appele": v.appele,
        "autre": v.autre.map(autre), "issue": issue, "erreur": erreur, "debut": v.debut,
        "fin_proche": v.fin_proche, "micro": v.micro, "camera": v.camera })
}
