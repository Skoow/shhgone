//! Aide des tests : remise d'une trame ou d'une suite de trames (Commit et Welcome découpés en
//! morceaux, D42-48). Les tests parlent en « rangs de test » ; le n-ième morceau du rang `s` est
//! remis au rang serveur `s × 16 + n` (16 morceaux au plus, `MAX_MORCEAUX` depuis D42-102) : les rangs restent croissants, et
//! un même rang de test donne toujours les mêmes rangs serveur. Chaque morceau avant le dernier
//! doit rendre `Ignore` (ou une erreur, rendue aussitôt) ; le résultat est celui du dernier.
#![allow(dead_code)]
use super::{ClesSalon, Error, Evenement, Salon, ouvrir};

/// Une trame, ou les trames d'un message découpé.
pub trait Trames {
    fn liste(&self) -> Vec<&[u8]>;
}
impl Trames for [u8] {
    fn liste(&self) -> Vec<&[u8]> {
        vec![self]
    }
}
impl<const N: usize> Trames for [u8; N] {
    fn liste(&self) -> Vec<&[u8]> {
        vec![&self[..]]
    }
}
impl Trames for Vec<u8> {
    fn liste(&self) -> Vec<&[u8]> {
        vec![&self[..]]
    }
}
impl Trames for Vec<Vec<u8>> {
    fn liste(&self) -> Vec<&[u8]> {
        self.iter().map(|t| &t[..]).collect()
    }
}
impl Trames for [Vec<u8>] {
    fn liste(&self) -> Vec<&[u8]> {
        self.iter().map(|t| &t[..]).collect()
    }
}

/// Rang serveur du premier morceau d'un rang de test.
pub fn rang(s: u64) -> u64 {
    s * 16
}

pub trait RecevoirT {
    fn recevoir_t<T: Trames + ?Sized>(
        &mut self,
        cles: &ClesSalon,
        t: &T,
        seq: u64,
        de: u8,
    ) -> Result<Evenement, Error>;
}

impl RecevoirT for Salon {
    fn recevoir_t<T: Trames + ?Sized>(
        &mut self,
        cles: &ClesSalon,
        t: &T,
        seq: u64,
        de: u8,
    ) -> Result<Evenement, Error> {
        let l = t.liste();
        assert!(!l.is_empty() && l.len() <= 16, "{} trames", l.len()); // MAX_MORCEAUX : rangs s × 16 à s × 16 + 15
        let dernier = l.len() - 1;
        let mut r = Ok(Evenement::Ignore);
        for (k, f) in l.into_iter().enumerate() {
            r = self.recevoir_trame(cles, f, rang(seq) + k as u64, de);
            // Un morceau refusé (trame illisible pour ce membre, morceau mal formé) : son erreur.
            if k < dernier && r.is_err() {
                return r;
            }
            if k < dernier {
                assert_eq!(r, Ok(Evenement::Ignore), "morceau {k}");
            }
        }
        r
    }
}

/// Message MLS entier d'une trame ou d'une suite de morceaux (ouverts sous `cles`, recollés).
pub fn recoller(cles: &ClesSalon, t: &(impl Trames + ?Sized)) -> Vec<u8> {
    let l = t.liste();
    let mut out = Vec::new();
    for f in &l {
        let c = ouvrir(cles, f).unwrap().1;
        if l.len() == 1 {
            return c.to_vec();
        }
        assert_eq!(c[0], 0xF5, "morceau attendu");
        out.extend_from_slice(&c[11..]);
    }
    out
}
