//! Nom privé d'un lien de groupe (D42-303) : il reste au coffre de qui a posé le lien, sans un octet au serveur ni aux
//! autres administrateurs.

use super::{Json, chaine, fixe, objet, tableau};
use serde_json::value::RawValue;
use shhdrop_salon::nettoyer_nom_salon;
use std::collections::BTreeSet;
use zeroize::Zeroizing;

/// Une demande attend sept jours au plus : le nom se lit encore après la fin de son lien.
const DEMANDE_H: u32 = 7 * 24;
/// Tous groupes ensemble ; au-delà, le premier à finir s'oublie.
const NOMS_MAX: usize = 400;

pub type SecretLien = Zeroizing<[u8; 16]>;

#[derive(Clone, PartialEq, Eq)]
pub struct NomLien {
    pub lien: SecretLien,
    pub nom: String,
    /// Fin du lien, en heures depuis 1970.
    pub fin: u32,
}

pub(super) fn valides(l: &[NomLien]) -> bool {
    l.iter().map(|x| *x.lien).collect::<BTreeSet<_>>().len() == l.len()
        && l.iter().all(|x| !x.nom.is_empty())
}

pub(super) fn lire(v: &RawValue) -> Option<Vec<NomLien>> {
    let un = |v: &RawValue| {
        let o = objet(v.get())?;
        Some(NomLien {
            lien: fixe(o.get("lien")?)?,
            nom: chaine(o.get("nom")?)?,
            fin: serde_json::from_str(o.get("fin")?.get()).ok()?,
        })
    };
    let l = tableau(v)?.into_iter().map(un);
    l.collect::<Option<Vec<_>>>().filter(|l| valides(l))
}

pub(super) fn ecrire(j: &mut Json, l: &[NomLien]) {
    j.brut(",\"liens\":");
    j.liste(l, |j, x| {
        j.brut("{\"lien\":");
        j.hex(&*x.lien);
        j.brut(",\"nom\":");
        j.texte(&x.nom);
        j.brut(&format!(",\"fin\":{}}}", x.fin));
    });
}

/// Nom posé, remplacé, ou retiré s'il est vide, de la longueur d'un nom de groupe au plus ; `heure` : celle du serveur.
/// Faux : nom refusé.
pub(crate) fn nommer(l: &mut Vec<NomLien>, neuf: &NomLien, heure: u32) -> bool {
    l.retain(|x| x.lien != neuf.lien && x.fin.saturating_add(DEMANDE_H) > heure);
    if neuf.nom.trim().is_empty() {
        return true;
    }
    let Ok(nom) = nettoyer_nom_salon(&neuf.nom) else {
        return false;
    };
    if l.len() >= NOMS_MAX
        && let Some(i) = (0..l.len()).min_by_key(|i| l[*i].fin)
    {
        l.remove(i);
    }
    l.push(NomLien {
        nom,
        ..neuf.clone()
    });
    true
}
