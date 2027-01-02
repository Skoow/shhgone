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
    /// Le serveur a répondu depuis l'ouverture ou la dernière coupure : les gestes gardés peuvent partir.
    pub repond: bool,
    /// Dernier geste resté sans réponse : les autres passent avant qu'il se retente.
    rate: u64,
}

pub enum Accueil {
    /// À tenter tout de suite.
    Libre(u64),
    /// Un geste de même cible attend déjà.
    Derriere(u64),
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
        "verrou" | "masquer_vu" | "introuvable" => (String::new(), quoi.to_owned()),
        "supprimer" => (quoi.to_owned(), quoi.to_owned()),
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
        let restent = self.gestes.iter().filter(|(c, _)| !memes.contains(c));
        let (nombre, pris) = restent.fold((0, 0), |(n, o), (_, g)| (n + 1, o + g.message.len()));
        if nombre >= GESTES_MAX || pris + message.len() > OCTETS_MAX {
            return (Accueil::Plein, Vec::new());
        }
        // Le contraire d'un geste resté sans réponse part aussi : le serveur a pu prendre le premier.
        let mut ecrits: Ecrits = memes.iter().map(|c| (nom(*c), None)).collect();
        for c in &memes {
            self.gestes.remove(c);
        }
        // En route depuis peu, le précédent n'a rien d'un geste qui attend : le moteur les prend dans l'ordre.
        let frais = |c| self.vols.values().any(|v| v.cle == c && v.fin.is_some());
        let derriere = (self.gestes.iter()).any(|(c, g)| g.cible == cible && !frais(*c));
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

    pub fn est(&self, cle: u64, quoi: &str) -> bool {
        self.gestes.get(&cle).is_some_and(|g| g.quoi == quoi)
    }

    /// Resté sans réponse : il se garde, et rien ne repart avant que le serveur réponde.
    pub fn manquer(&mut self, cle: u64) {
        (self.repond, self.rate) = (false, cle);
    }

    /// Fait ; un geste plus ancien de même sujet, resté sans réponse, ne doit plus le défaire.
    pub fn faire(&mut self, cle: u64) -> Ecrits {
        let Some(g) = self.gestes.remove(&cle) else {
            return Vec::new();
        };
        let avant = self
            .gestes
            .range(..cle)
            .filter(|(_, x)| g.sujet.is_some() && x.sujet == g.sujet && x.cible == g.cible);
        let mut partis: Vec<u64> = avant.map(|(c, _)| *c).collect();
        self.gestes.retain(|c, _| !partis.contains(c));
        partis.push(cle);
        partis.into_iter().map(|c| (nom(c), None)).collect()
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

    /// Le geste à refaire, un à la fois, dans l'ordre pour une même cible ; trop vieux : rendu sans message.
    pub fn prochain(&self, maintenant: u64) -> Option<(u64, Option<&Secret>)> {
        if !self.repond || self.vols.values().any(|v| v.fin.is_some()) {
            return None;
        }
        let pret = |(c, g): &(&u64, &Geste)| {
            let parti = self.vols.values().any(|v| v.cle == **c);
            let mut avant = self.gestes.range(..**c);
            !parti && g.quoi != "supprimer" && !avant.any(|(_, x)| x.cible == g.cible)
        };
        let apres = self.gestes.range(self.rate + 1..).find(pret);
        let (cle, g) = apres.or_else(|| self.gestes.iter().find(pret))?;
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
    fn le_dernier_vaut_seul_et_son_contraire_part() {
        let mut a = Attente::default();
        for oui in [true, false] {
            pose(&mut a, json!({ "e": "masquer_vu", "oui": oui }));
        }
        assert_eq!(a.reglages(), [("vu_masque", json!(false))]);
        pose(&mut a, json!({ "e": "bloquer", "ik": "x" }));
        let (r, ecrits) = pose(&mut a, json!({ "e": "debloquer", "ik": "x" }));
        assert!(matches!(r, Accueil::Libre(_)) && ecrits.len() == 2 && ecrits[0].1.is_none());
        assert!(a.bloques().is_empty());
        assert_eq!(a.gestes.len(), 2);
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
        assert!(a.prochain(1).is_none(), "rien avant une réponse du serveur");
        a.repond = true;
        assert!(a.prochain(1).is_none(), "un à la fois");
        a.arriver(9);
        assert_eq!(a.prochain(1).map(|x| x.0), Some(1));
        assert!(a.prochain(VIE_MS + 1).unwrap().1.is_none(), "trop vieux");
    }

    #[test]
    fn sans_reponse_un_geste_ne_bloque_que_sa_cible_et_ne_defait_pas_le_suivant() {
        let mut a = Attente::default();
        pose(&mut a, json!({ "e": "bloquer", "ik": "x" }));
        a.partir(7, 1, true, 0);
        // Envoyé aussitôt derrière : le moteur les prend dans l'ordre.
        let (r, _) = pose(&mut a, json!({ "e": "debloquer", "ik": "x" }));
        assert!(matches!(r, Accueil::Libre(2)));
        pose(&mut a, json!({ "e": "bloquer", "ik": "y" }));
        a.arriver(7);
        a.manquer(1);
        a.repond = true;
        assert_eq!(a.prochain(1).map(|x| x.0), Some(3), "l'autre cible d'abord");
        assert_eq!(a.faire(2).len(), 2, "débloqué : le blocage ne revient pas");
        assert_eq!(a.faire(3).len(), 1);
        assert!(a.prochain(1).is_none());

        pose(&mut a, json!({ "e": "bloquer", "ik": "z" }));
        a.partir(8, 1, true, 0);
        a.patienter(PATIENCE, true);
        let (r, _) = pose(&mut a, json!({ "e": "debloquer", "ik": "z" }));
        assert!(matches!(r, Accueil::Derriere(2)), "le premier tarde");
        assert!(a.prochain(1).is_none(), "jamais avant lui");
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
