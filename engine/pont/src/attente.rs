//! Gestes que le serveur n'a pas encore pris : gardés avant d'être tentés, refaits à son retour
//! (`docs/conception/specs/2027-01-02-hors-reseau-design.md`). Les messages ont leur propre file, dans le moteur.
use crate::trame::{Recu, Secret};
use serde_json::{Value, json};
use shhdrop_core::encoding::unb64u;
use shhdrop_messagerie::Ik;
use std::collections::BTreeMap;

const GESTES_MAX: usize = 100;
/// Une vidéo de Moment et quelques photos de groupe.
const OCTETS_MAX: usize = 48 << 20;
const VIE_MS: u64 = 30 * 24 * 3_600_000;
/// Sans réponse après ce temps, l'écran apprend que le geste attend.
const PATIENCE: u64 = 3_000;

/// Un geste gardé ; `cible` : les gestes de même cible se font dans l'ordre ; `sujet` : le dernier de même sujet vaut seul.
struct Geste {
    message: Secret,
    quoi: String,
    cible: String,
    sujet: Option<String>,
    quand: u64,
}

/// Un geste tenté, par son numéro de demande.
pub struct Vol {
    pub cle: u64,
    /// L'écran attend encore une réponse.
    pub ecran: bool,
    /// Jusqu'à quand les suivants l'attendent.
    fin: Option<u64>,
}

#[derive(Default)]
pub struct Attente {
    gestes: BTreeMap<u64, Geste>,
    vols: BTreeMap<u64, Vol>,
    /// Le réseau a manqué : plus rien ne part avant qu'il ait répondu.
    pub arret: bool,
}

pub enum Accueil {
    /// À tenter tout de suite.
    Libre(u64),
    /// Un geste de même cible attend déjà.
    Derriere(u64),
    /// Il défait un geste qui n'était pas parti : ni l'un ni l'autre ne part.
    Annule,
    Plein,
}

/// Cible et sujet ; rien : ce geste ne se garde pas.
fn place(quoi: &str, r: &Recu) -> Option<(String, Option<String>)> {
    let mot = |k| r.mot(k).unwrap_or_default().to_owned();
    let (cible, sujet) = match quoi {
        "bloquer" | "debloquer" => (mot("ik"), "bloquer".to_owned()),
        "accepter" | "refuser" | "bloquer_demande" => (
            format!("depot {}", r.entier("depot")?),
            "demande".to_owned(),
        ),
        "ajouter" => (mot("pseudo"), quoi.to_owned()),
        "ajouter_lien" => (mot("texte"), quoi.to_owned()),
        "verrou" | "masquer_vu" | "introuvable" | "supprimer" => (String::new(), quoi.to_owned()),
        "hors_ligne" | "prolonger_identite" | "supprimer_identite" => {
            (mot("identite"), quoi.to_owned())
        }
        "publier_moment" | "supprimer_moment" => (mot("m"), "moment".to_owned()),
        "signaler_moment" | "contester_moment" => (mot("m"), quoi.to_owned()),
        "inviter" => return Some((mot("ik"), None)),
        "ajouter_contact"
        | "ajouter_membre"
        | "reconnaitre"
        | "admettre_canal"
        | "retirer"
        | "nommer"
        | "renommer_groupe"
        | "minuteur_groupe"
        | "photo_groupe"
        | "membres_invitent"
        | "accord_groupe"
        | "quitter"
        | "fermer_canal"
        | "lien_canal"
        | "nommer_lien"
        | "repondre_groupe"
        | "admettre"
        | "accepter_invitation" => {
            let sur = ["qui", "id", "lien"].map(mot).concat();
            (mot("ik"), format!("{quoi} {sur}"))
        }
        _ => return None,
    };
    Some((cible, Some(sujet)))
}

/// Communs à toutes les identités : gardés avec la première.
pub fn commun(quoi: &str) -> bool {
    matches!(
        quoi,
        "verrou" | "masquer_vu" | "hors_ligne" | "prolonger_identite" | "supprimer_identite"
    )
}

/// Le moteur range lui-même ces gestes dès qu'il les prend, conversations ouvertes.
fn au_moteur(quoi: &str) -> bool {
    matches!(
        quoi,
        "inviter"
            | "retirer"
            | "nommer"
            | "renommer_groupe"
            | "minuteur_groupe"
            | "photo_groupe"
            | "membres_invitent"
            | "accord_groupe"
            | "quitter"
            | "fermer_canal"
            | "admettre_canal"
            | "lien_canal"
            | "admettre"
    )
}

/// « Absent » veut dire que c'est déjà fait, ou que son objet n'existe plus : rien à en dire.
fn sans_objet(quoi: &str, erreur: &str) -> bool {
    erreur == "deja"
        || erreur == "absent" && !matches!(quoi, "ajouter" | "ajouter_lien" | "ajouter_membre")
}

fn defait(avant: &str, apres: &str) -> bool {
    matches!(
        (avant, apres),
        ("bloquer", "debloquer")
            | ("debloquer", "bloquer")
            | ("publier_moment", "supprimer_moment")
    )
}

fn nom(cle: u64) -> String {
    format!("g/{cle:016x}")
}

type Ecrits = Vec<(String, Option<Secret>)>;

impl Attente {
    pub fn garde(quoi: &str, r: &Recu) -> bool {
        place(quoi, r).is_some()
    }

    /// Relit un geste du disque.
    pub fn relire(&mut self, nom: &str, message: Secret) {
        let cle = nom
            .strip_prefix("g/")
            .and_then(|x| u64::from_str_radix(x, 16).ok());
        let lu = || {
            let r = Recu::lire(&message)?;
            let quoi = r.mot("e")?.to_owned();
            let (cible, sujet) = place(&quoi, &r)?;
            Some((quoi, cible, sujet, r.entier("quand")?))
        };
        if let (Some(cle), Some((quoi, cible, sujet, quand))) = (cle, lu()) {
            let g = Geste {
                message,
                quoi,
                cible,
                sujet,
                quand,
            };
            self.gestes.insert(cle, g);
        }
    }

    /// Prend un geste ; ce qu'il y a à écrire sur le disque part avec lui.
    pub fn accueillir(&mut self, quoi: &str, r: &mut Recu, quand: u64) -> (Accueil, Ecrits) {
        let Some((cible, sujet)) = place(quoi, r) else {
            return (Accueil::Plein, Vec::new());
        };
        r.poser_entier("quand", quand);
        let message = r.en_octets();
        let partis: Vec<u64> = self.vols.values().map(|v| v.cle).collect();
        let memes = self.gestes.iter().filter(|(c, g)| {
            sujet.is_some() && g.sujet == sujet && g.cible == cible && !partis.contains(c)
        });
        let memes: Vec<u64> = memes.map(|(c, _)| *c).collect();
        let annule = memes.iter().any(|c| defait(&self.gestes[c].quoi, quoi));
        let mut ecrits: Ecrits = memes.iter().map(|c| (nom(*c), None)).collect();
        for c in &memes {
            self.gestes.remove(c);
        }
        if annule {
            return (Accueil::Annule, ecrits);
        }
        let pris: usize = self.gestes.values().map(|g| g.message.len()).sum();
        if self.gestes.len() >= GESTES_MAX || pris + message.len() > OCTETS_MAX {
            return (Accueil::Plein, ecrits);
        }
        let derriere = self
            .gestes
            .iter()
            .any(|(c, g)| g.cible == cible && !partis.contains(c));
        let cle = self.gestes.last_key_value().map_or(1, |(c, _)| c + 1);
        ecrits.push((nom(cle), Some(message.clone())));
        let g = Geste {
            message,
            quoi: quoi.to_owned(),
            cible,
            sujet,
            quand,
        };
        self.gestes.insert(cle, g);
        let a = if derriere {
            Accueil::Derriere(cle)
        } else {
            Accueil::Libre(cle)
        };
        (a, ecrits)
    }

    pub fn partir(&mut self, n: u64, cle: u64, ecran: bool, t: u64) -> Option<u64> {
        // Une publication dure le temps de l'envoi : l'écran le suit jusqu'au bout.
        let long = self
            .gestes
            .get(&cle)
            .is_some_and(|g| g.quoi == "publier_moment");
        let fin = (!long).then_some(t + PATIENCE);
        self.vols.insert(n, Vol { cle, ecran, fin });
        fin
    }

    pub fn arriver(&mut self, n: u64) -> Option<Vol> {
        self.vols.remove(&n)
    }

    /// Les demandes que l'écran attend encore ; plus rien n'est en route.
    pub fn lacher(&mut self) -> Vec<(u64, Vol)> {
        std::mem::take(&mut self.vols).into_iter().collect()
    }

    /// Ce que l'écran apprend d'un geste gardé.
    pub fn attend(&self, cle: u64) -> Value {
        let Some(g) = self.gestes.get(&cle) else {
            return Value::Null;
        };
        let m = (g.quoi == "publier_moment").then_some(&g.cible);
        json!({ "attend": true, "m": m })
    }

    /// Retire un geste ; rend ce qu'il était.
    pub fn oter(&mut self, cle: u64) -> Option<(String, String)> {
        let g = self.gestes.remove(&cle)?;
        Some((g.quoi, nom(cle)))
    }

    /// Noms de tout ce qui est gardé.
    pub fn noms(&self) -> impl Iterator<Item = String> + use<'_> {
        self.gestes.keys().map(|c| nom(*c))
    }

    pub fn oter_quoi(&mut self, quoi: &str) -> Option<String> {
        let cle = self
            .gestes
            .iter()
            .find(|(_, g)| g.quoi == quoi)
            .map(|(c, _)| *c)?;
        self.oter(cle).map(|x| x.1)
    }

    /// Vrai : ce refus se dit.
    pub fn se_dit(quoi: &str, erreur: &str) -> bool {
        !sans_objet(quoi, erreur)
    }

    /// Demandes sans réponse depuis trop longtemps, pour l'écran ; `moteur` : il tient ses conversations. Rend aussi ce
    /// qui quitte le disque, et la prochaine échéance.
    pub fn patienter(&mut self, t: u64, moteur: bool) -> (Vec<(u64, Value)>, Ecrits, Option<u64>) {
        let (mut dits, mut ecrits) = (Vec::new(), Vec::new());
        let dus: Vec<u64> = (self.vols.iter())
            .filter(|(_, v)| v.fin.is_some_and(|f| f <= t))
            .map(|(n, _)| *n)
            .collect();
        for n in dus {
            let Some(v) = self.vols.get_mut(&n) else {
                continue;
            };
            v.fin = None;
            let (cle, ecran) = (v.cle, std::mem::take(&mut v.ecran));
            if ecran {
                dits.push((n, self.attend(cle)));
            }
            if moteur && self.gestes.get(&cle).is_some_and(|g| au_moteur(&g.quoi)) {
                ecrits.extend(self.oter(cle).map(|(_, nom)| (nom, None)));
            }
        }
        (dits, ecrits, self.vols.values().filter_map(|v| v.fin).min())
    }

    /// Le plus ancien geste à refaire, un à la fois ; trop vieux : rendu sans message.
    pub fn prochain(&self, maintenant: u64) -> Option<(u64, Option<&Secret>)> {
        if self.arret || self.vols.values().any(|v| v.fin.is_some()) {
            return None;
        }
        let parti = |c: &u64| self.vols.values().any(|v| v.cle == *c);
        let l = self.gestes.iter();
        let (cle, g) = { l }.find(|(c, g)| !parti(c) && g.quoi != "supprimer")?;
        let vivant = maintenant.saturating_sub(g.quand) < VIE_MS;
        Some((*cle, vivant.then_some(&g.message)))
    }

    pub fn a_supprimer(&self) -> bool {
        self.gestes.values().any(|g| g.quoi == "supprimer")
    }

    fn lus(&self) -> impl Iterator<Item = (&str, Recu)> {
        let l = self
            .gestes
            .values()
            .filter(|g| g.quoi != "publier_moment" && g.quoi != "photo_groupe");
        l.filter_map(|g| Some((&*g.quoi, Recu::lire(&g.message)?)))
    }

    /// Personnes bloquées ici, que le serveur ne sait pas encore, avec leur nom.
    pub fn bloques(&self) -> BTreeMap<Ik, String> {
        let l = self.lus().filter(|(quoi, _)| *quoi == "bloquer");
        let l = l.filter_map(|(_, r)| {
            let ik = unb64u(r.mot("ik")?).ok()?.try_into().ok()?;
            Some((ik, r.mot("nom").unwrap_or_default().to_owned()))
        });
        l.collect()
    }

    /// Demandes reçues déjà tranchées.
    pub fn tranchees(&self) -> Vec<u64> {
        let l = self
            .gestes
            .values()
            .filter(|g| g.sujet.as_deref() == Some("demande"));
        l.filter_map(|g| g.cible.strip_prefix("depot ")?.parse().ok())
            .collect()
    }

    /// Réglages choisis, pour la vue.
    pub fn reglages(&self) -> Vec<(&'static str, Value)> {
        let l = self.lus().filter_map(|(quoi, r)| {
            let oui = r.vrai("oui")?;
            match quoi {
                "verrou" => Some(("verrou", json!([oui, r.entier("delai")?]))),
                "masquer_vu" => Some(("vu_masque", json!(oui))),
                "introuvable" => Some(("introuvable", json!(oui))),
                _ => None,
            }
        });
        l.collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn recu(v: Value) -> Recu {
        let j = v.to_string().into_bytes();
        Recu::lire(&[&(j.len() as u32).to_le_bytes()[..], &j].concat()).unwrap()
    }

    fn pose(a: &mut Attente, v: Value) -> (Accueil, Ecrits) {
        let quoi = v["e"].as_str().unwrap().to_owned();
        a.accueillir(&quoi, &mut recu(v), 1)
    }

    #[test]
    fn le_dernier_vaut_seul_et_le_contraire_annule() {
        let mut a = Attente::default();
        for oui in [true, false] {
            pose(&mut a, json!({ "e": "masquer_vu", "oui": oui }));
        }
        assert_eq!(a.reglages(), [("vu_masque", json!(false))]);
        pose(&mut a, json!({ "e": "bloquer", "ik": "x" }));
        let (r, ecrits) = pose(&mut a, json!({ "e": "debloquer", "ik": "x" }));
        assert!(matches!(r, Accueil::Annule) && ecrits.len() == 1 && ecrits[0].1.is_none());
        assert_eq!(a.gestes.len(), 1);
    }

    #[test]
    fn un_geste_ne_double_pas_celui_qui_attend_sur_la_meme_cible() {
        let mut a = Attente::default();
        let nom = |x: &str| json!({ "e": "renommer_groupe", "ik": x, "texte": "n" });
        assert!(matches!(pose(&mut a, nom("g")).0, Accueil::Libre(1)));
        let retire = json!({ "e": "retirer", "ik": "g", "qui": "q" });
        assert!(matches!(pose(&mut a, retire).0, Accueil::Derriere(2)));
        assert!(matches!(pose(&mut a, nom("h")).0, Accueil::Libre(3)));
        // En route, il ne se remplace plus.
        a.partir(9, 1, true, 0);
        pose(&mut a, nom("g"));
        assert_eq!(a.gestes.len(), 4);
        assert!(a.prochain(1).is_none(), "un à la fois");
        a.arriver(9);
        assert_eq!(a.prochain(1).map(|x| x.0), Some(1));
        assert!(a.prochain(VIE_MS + 1).unwrap().1.is_none(), "trop vieux");
    }

    #[test]
    fn borne_en_nombre_et_relu_du_disque() {
        let (mut a, mut disque) = (Attente::default(), Vec::new());
        for i in 0..=GESTES_MAX {
            let (r, l) = pose(
                &mut a,
                json!({ "e": "bloquer", "ik": i.to_string(), "nom": "b" }),
            );
            assert_eq!(matches!(r, Accueil::Plein), i == GESTES_MAX);
            disque.extend(l);
        }
        let mut b = Attente::default();
        for (nom, o) in disque {
            b.relire(&nom, o.unwrap());
        }
        assert_eq!(b.gestes.len(), GESTES_MAX);
        b.relire("g/zz", Secret::default());
        b.relire("g/1f", Secret::default());
        assert_eq!(b.gestes.len(), GESTES_MAX, "illisible : ignoré");
    }
}
