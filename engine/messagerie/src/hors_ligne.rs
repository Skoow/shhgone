//! Sans réseau (D42-227) : l'heure que le téléphone sait encore, et l'effacement app fermée.
//!
//! **Heure exacte** : même démarrage du téléphone, compteur qui n'a pas reculé ; les fils se lisent.
//! **Heure au moins** : téléphone redémarré, ou démarrage inconnu. Dernière heure gardée, plus ce que
//! le compteur prouve depuis, cumulée d'un redémarrage à l'autre. La durée éteinte manque : elle ne
//! fait qu'effacer, en retard, jamais trop tôt ; rien ne se montre.
//!
//! **Ménage**, app fermée, par n'importe quel réveil du téléphone, sans réseau, passkey ni
//! déverrouillage. L'app range avec chaque enregistrement son échéance (`fin`), hors du contenu :
//! [`reprendre`] donne l'heure ; si aucune échéance n'est passée, c'est fini, rien n'a été ouvert.
//! Sinon, dans une transaction par lot : [`fil`] pour les lignes échues d'une discussion (sa tête et
//! [`LOT`] lignes au plus), [`copies`] pour chaque conversation échue. Tout se recalcule de ce qui
//! est gardé : refait, coupé ou lancé deux fois, le résultat est le même.
use crate::conversations::{self, Cx};
use crate::discussions::{self, Rangement};
use crate::garde::{JOUR, Secret, entier};
use serde_json::{Value, json};

/// L'heure est gardée au moins aussi souvent : ce qu'un redémarrage peut perdre du temps compté.
pub const ANCRE_MS: u64 = 3_600_000;
/// Vie d'une ligne de l'historique d'appels, tenu par l'app : celle du message le plus long.
pub const APPELS_MS: u64 = 7 * JOUR;
/// Lignes échues données au plus à [`fil`], pour borner la mémoire.
pub const LOT: usize = 200;

/// Heure gardée ([`crate::app::Action::Ancre`]).
#[derive(Clone, Default)]
pub(crate) struct Ancre {
    /// Heure du serveur moins le compteur du téléphone (ms), à `t` ; 0 : inconnue.
    pub ecart: u64,
    pub t: u64,
    /// Faux : heure au moins.
    pub exacte: bool,
    pub demarrage: Option<String>,
}

impl Ancre {
    pub fn en_octets(&self, compte: &str) -> Secret {
        let v = json!({
            "c": compte,
            "demarrage": self.demarrage,
            "ecart": self.ecart,
            "t": self.t,
            "exacte": self.exacte,
        });
        Secret::new(v.to_string().into_bytes())
    }

    /// `None` : illisible ou d'un autre compte.
    pub fn lire(o: &[u8], compte: &str) -> Option<Self> {
        let v: Value = serde_json::from_slice(o).ok()?;
        (v.get("c")? == compte).then_some(Ancre {
            ecart: entier(v.get("ecart")?)?,
            t: entier(v.get("t")?)?,
            exacte: v.get("exacte")?.as_bool()?,
            demarrage: v.get("demarrage")?.as_str().map(str::to_owned),
        })
    }

    /// Au compteur `t` de ce `demarrage` ; vrai : ce qui est gardé vaut encore tel quel.
    pub fn reprendre(&mut self, t: u64, demarrage: &Option<String>) -> bool {
        let meme = demarrage.is_some() && *demarrage == self.demarrage;
        if meme && t >= self.t {
            return true;
        }
        let autre = demarrage.is_some() && self.demarrage.is_some() && !meme;
        let ecoule = match t.checked_sub(self.t) {
            // Peut-être le système seul relancé (Android) : le compteur, lui, a continué.
            Some(depuis) => depuis,
            None if autre => t,
            // Compteur qui recule sans redémarrage prouvé : rien n'est sûr.
            None => 0,
        };
        if self.ecart > 0 {
            self.ecart = (self.ecart + self.t + ecoule).saturating_sub(t);
        }
        self.exacte = false;
        self.poser(t, demarrage);
        false
    }

    pub fn poser(&mut self, t: u64, demarrage: &Option<String>) {
        self.t = t;
        self.demarrage.clone_from(demarrage);
    }

    /// Heure du serveur (ms), exacte ou au moins ; 0 : inconnue.
    pub fn heure(&self, t: u64) -> u64 {
        if self.ecart > 0 { t + self.ecart } else { 0 }
    }
}

/// Heure d'un ménage.
#[derive(Clone, Copy)]
pub struct Heure {
    t: u64,
    maintenant: u64,
}

impl Heure {
    /// Est échu ce dont la `fin` n'est pas après cette heure du serveur (ms).
    pub fn maintenant(&self) -> u64 {
        self.maintenant
    }

    /// Compteur du prochain ménage, sachant la prochaine échéance gardée ; aucune : aucun.
    pub fn revenir_a(&self, fin: Option<u64>) -> Option<u64> {
        let dans = fin?.saturating_sub(self.maintenant);
        Some(self.t + dans.min(ANCRE_MS))
    }

    fn cx(&self) -> Cx {
        Cx {
            t: self.t,
            maintenant: self.maintenant,
            alea: 0,
        }
    }
}

/// Heure au compteur `t` ([`crate::app::Moment::t`]) de ce `demarrage`, et l'ancre à garder si elle a
/// changé, à écrire d'abord ; `None` : heure inconnue, rien à effacer.
pub fn reprendre(
    ancre: &[u8],
    compte: &str,
    t: u64,
    demarrage: &Option<String>,
) -> Option<(Heure, Option<Secret>)> {
    let mut a = Ancre::lire(ancre, compte).filter(|a| a.ecart > 0)?;
    let vaut = a.reprendre(t, demarrage) && t < a.t + ANCRE_MS;
    let garder = (!vaut).then(|| {
        a.poser(t, demarrage);
        a.en_octets(compte)
    });
    let maintenant = a.heure(t);
    Some((Heure { t, maintenant }, garder))
}

/// Lignes échues d'une discussion, avec sa tête : ce qui est à écrire d'un bloc.
pub fn fil(
    h: &Heure,
    compte: &str,
    tete: Option<&[u8]>,
    lignes: &[(u64, Secret)],
) -> Vec<Rangement> {
    discussions::menage(&h.cx(), compte, tete, lignes)
}

/// Enregistrement échu d'une conversation : ses octets sans les copies en clair échues, à écrire à la
/// place **sans changer sa version** (l'app ouverte peut le tenir), et sa nouvelle `fin`. `None` :
/// rien à écrire.
pub fn copies(h: &Heure, compte: &str, octets: &[u8]) -> Option<(Secret, Option<u64>)> {
    conversations::purger_copies(octets, compte, h.maintenant)
}
