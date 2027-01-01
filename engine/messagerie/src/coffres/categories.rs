//! « Catégories » des discussions d'une identité (D42-268) : elles ne quittent pas le coffre privé.

use super::{Inconnus, Json, chaine, champ, fixe, iks, objet, tableau};
use crate::regles::Ik;
use serde_json::value::RawValue;
use shhdrop_salon::{nettoyer_nom_salon, nouvel_id};
use std::collections::BTreeSet;

/// « Conversations » et « Groupes » comprises, « Toutes » non.
pub const CATEGORIES_MAX: usize = 8;
/// Lettres d'un nom ; ce qui joint les morceaux d'un émoji ne compte pas.
pub const NOM_CATEGORIE_MAX: usize = 20;
/// Listes fermées de l'app (D42-280) : un code ne change jamais de sens ; 0 : aucun choisi.
pub const ICONES: u8 = 64;
pub const COULEURS: u8 = 16;

pub type IdCategorie = [u8; 8];

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Categorie {
    pub id: IdCategorie,
    /// Vide, pour une catégorie automatique seulement : son nom d'origine, dans la langue de l'app.
    pub nom: String,
    /// Au-delà des listes : choisies par une version future, à montrer comme 0.
    pub icone: u8,
    pub couleur: u8,
    /// Personnes et groupes rangés ; aucun pour une catégorie automatique.
    pub membres: Vec<Ik>,
    pub inconnus: Inconnus,
}

impl Categorie {
    /// Toutes les discussions à deux, sans rien y ranger.
    pub const CONVERSATIONS: IdCategorie = [0, 0, 0, 0, 0, 0, 0, 1];
    /// Tous les groupes.
    pub const GROUPES: IdCategorie = [0, 0, 0, 0, 0, 0, 0, 2];

    /// Catégorie à poser ([`GesteCategorie::Poser`]), d'un `id` neuf.
    pub fn nouvelle(nom: String, membres: Vec<Ik>) -> shhdrop_salon::Result<Self> {
        let mut id = [0; 8];
        id.copy_from_slice(&nouvel_id()?[..8]);
        Ok(Categorie {
            nom,
            membres,
            ..Self::automatique(id)
        })
    }

    pub fn automatique(id: IdCategorie) -> Self {
        Categorie {
            id,
            nom: String::new(),
            icone: 0,
            couleur: 0,
            membres: Vec::new(),
            inconnus: Inconnus::default(),
        }
    }

    pub fn est_automatique(&self) -> bool {
        [Self::CONVERSATIONS, Self::GROUPES].contains(&self.id)
    }
}

/// Un geste ne dit que ce qu'il change : deux appareils qui changent chacun autre chose gardent
/// tous les deux leurs changements.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum GesteCategorie {
    /// Création, ou retour d'une catégorie supprimée, au rang `rang` (au-delà : la dernière).
    /// Refusé au-delà de [`CATEGORIES_MAX`] ; déjà là : rien.
    Poser { categorie: Categorie, rang: usize },
    /// Nom, icône et couleur remplacés s'ils sont donnés, discussions ajoutées et retirées. Refusé si elle n'est plus
    /// là.
    Modifier {
        id: IdCategorie,
        nom: Option<String>,
        icone: Option<u8>,
        couleur: Option<u8>,
        ajoutes: Vec<Ik>,
        retires: Vec<Ik>,
    },
    /// Les discussions restent. Plus là : rien.
    Supprimer { id: IdCategorie },
    /// Refusé si elle n'est plus là.
    Deplacer { id: IdCategorie, rang: usize },
}

/// Ce qu'une version future écrirait (nom plus long, plus de catégories) se lit.
fn valide(c: &Categorie) -> bool {
    match c.est_automatique() {
        true => c.membres.is_empty(),
        false => !c.nom.is_empty(),
    }
}

pub(super) fn valides(l: &[Categorie]) -> bool {
    l.iter().map(|c| c.id).collect::<BTreeSet<_>>().len() == l.len() && l.iter().all(valide)
}

pub(super) fn par_defaut() -> Vec<Categorie> {
    [Categorie::CONVERSATIONS, Categorie::GROUPES]
        .map(Categorie::automatique)
        .into()
}

pub(super) fn lire(v: &RawValue) -> Option<Vec<Categorie>> {
    let code = |v: &RawValue| serde_json::from_str(v.get()).ok();
    let une = |v: &RawValue| {
        let o = objet(v.get())?;
        Some(Categorie {
            id: *fixe(o.get("id")?)?,
            nom: champ(&o, "nom", chaine).ok()?.unwrap_or_default(),
            icone: champ(&o, "icone", code).ok()?.unwrap_or_default(),
            couleur: champ(&o, "couleur", code).ok()?.unwrap_or_default(),
            membres: champ(&o, "membres", iks).ok()?.unwrap_or_default(),
            inconnus: Inconnus::de(&o, &["id", "nom", "icone", "couleur", "membres"]),
        })
    };
    let l = tableau(v)?.into_iter().map(une);
    l.collect::<Option<Vec<_>>>().filter(|l| valides(l))
}

pub(super) fn ecrire(j: &mut Json, l: &[Categorie]) {
    j.brut(",\"categories\":");
    j.liste(l, |j, c| {
        j.brut("{\"id\":");
        j.hex(&c.id);
        if !c.nom.is_empty() {
            j.brut(",\"nom\":");
            j.texte(&c.nom);
        }
        for (k, code) in [("icone", c.icone), ("couleur", c.couleur)] {
            if code > 0 {
                j.brut(&format!(",\"{k}\":{code}"));
            }
        }
        j.iks("membres", &c.membres);
        c.inconnus.ecrire(j);
        j.brut("}");
    });
}

fn nom(s: &str) -> Option<String> {
    let nom = nettoyer_nom_salon(s).ok()?;
    let lettres = |c: &char| !matches!(c, '\u{200D}' | '\u{FE0F}');
    (nom.chars().filter(lettres).count() <= NOM_CATEGORIE_MAX).then_some(nom)
}

fn placer(l: &mut Vec<Categorie>, c: Categorie, rang: usize) {
    l.insert(rang.min(l.len()), c);
}

/// Faux : le geste ne s'applique pas.
pub(super) fn appliquer(l: &mut Vec<Categorie>, geste: &GesteCategorie) -> bool {
    use GesteCategorie as G;
    let ou = |id: &IdCategorie| l.iter().position(|c| c.id == *id);
    match geste {
        G::Poser { categorie, rang } => {
            if ou(&categorie.id).is_some() {
                return true;
            }
            let mut c = categorie.clone();
            if !(c.est_automatique() && c.nom.is_empty()) {
                let Some(nom) = nom(&c.nom) else {
                    return false;
                };
                c.nom = nom;
            }
            if l.len() >= CATEGORIES_MAX || c.icone >= ICONES || c.couleur >= COULEURS {
                return false;
            }
            placer(l, c, *rang);
            true
        }
        G::Modifier {
            id,
            nom: neuf,
            icone,
            couleur,
            ajoutes,
            retires,
        } => {
            let Some(c) = l.iter_mut().find(|c| c.id == *id) else {
                return false;
            };
            if let Some(neuf) = neuf {
                let Some(nom) = nom(neuf) else {
                    return false;
                };
                c.nom = nom;
            }
            c.icone = icone.unwrap_or(c.icone);
            c.couleur = couleur.unwrap_or(c.couleur);
            if icone.is_some_and(|i| i >= ICONES) || couleur.is_some_and(|i| i >= COULEURS) {
                return false;
            }
            c.membres.extend(ajoutes);
            c.membres.retain(|ik| !retires.contains(ik));
            true
        }
        G::Supprimer { id } => {
            l.retain(|c| c.id != *id);
            true
        }
        G::Deplacer { id, rang } => {
            let Some(i) = ou(id) else {
                return false;
            };
            let c = l.remove(i);
            placer(l, c, *rang);
            true
        }
    }
}

/// Seulement des discussions de `ici`, une fois chacune ; rien dans une automatique.
pub(super) fn nettoyer(l: &mut [Categorie], ici: &BTreeSet<Ik>) {
    for c in l {
        let (auto, mut vus) = (c.est_automatique(), BTreeSet::new());
        c.membres
            .retain(|ik| !auto && ici.contains(ik) && vus.insert(*ik));
    }
}
