//! Fichier d'une conversation : scellé et ouvert segment par segment, sans jamais le tenir entier.
mod support;

use serde_json::Value;
use shhdrop_core::aes::Alea;
use shhdrop_core::fichier::{Fichier, cle, ouvrir, plage};
use shhdrop_core::format::{CHUNK_CT, HEADER, bucket_for, segment_count};
use shhdrop_core::kdf::sha256;
use shhdrop_core::{Error, Result};
use support::{alea, hex, unhex};

static R: [u8; 32] = [1; 32];
static K: [u8; 32] = [2; 32];
const MIO: usize = 1 << 20;

fn clair(taille: usize) -> Vec<u8> {
    (0..taille).map(|i| (i / 7 % 251) as u8).collect()
}

fn fichier(taille: usize) -> Fichier<'static> {
    Fichier {
        r: &R,
        k: &K,
        nom: "plan.pdf",
        mime: "application/pdf",
        taille: taille as u64,
    }
}

fn part(x: &[u8], n: u32) -> &[u8] {
    let (a, z) = plage(x.len() as u64, n);
    &x[a as usize..z as usize]
}

fn sceller(p: &Alea, x: &[u8]) -> (u32, Vec<Vec<u8>>) {
    let palier = bucket_for(x.len() as u64).unwrap();
    let f = fichier(x.len());
    let l = (0..segment_count(palier)).map(|n| f.sceller(p, n, part(x, n), None).unwrap().0);
    (palier, l.collect())
}

#[test]
fn rouvert_segment_par_segment() {
    for taille in [0, 1, 983_040, 5 * MIO + 3] {
        let p = alea(3);
        let x = clair(taille);
        let (palier, l) = sceller(&p, &x);
        let k = cle(&R, palier, taille as u64, l.last().unwrap()).unwrap();
        assert_eq!(*k, K);
        let mut lu = Vec::new();
        for (n, s) in l.iter().enumerate() {
            let o = ouvrir(&R, &k, palier, taille as u64, n as u32, s).unwrap();
            lu.extend_from_slice(&o);
        }
        assert_eq!(lu, x);
    }
}

/// Reprise : mêmes données, même chiffré. Le bourrage, lui, est retiré au hasard, jamais des zéros.
#[test]
fn rescelle_a_l_identique_ou_refuse() {
    let (a, b) = (alea(3), alea(4));
    let mut x = clair(MIO);
    let f = fichier(MIO);
    let (s, e) = f.sceller(&a, 0, &x, None).unwrap();
    let (t, _) = f.sceller(&b, 0, &x, Some(&e)).unwrap();
    let donnees = HEADER + 16 * 65_552;
    assert_eq!(s[..donnees], t[..donnees]);
    assert_ne!(s[donnees..donnees + 64], t[donnees..donnees + 64]);
    assert_ne!(s[donnees..donnees + 64], [0; 64]);
    // Fichier changé depuis : deux clairs sous un même nonce, jamais émis.
    x[9] ^= 1;
    let r = f.sceller(&a, 0, &x, Some(&e));
    assert_eq!(r.unwrap_err(), Error::LectureIncomplete);
    let r = f.sceller(&a, 0, &x[1..], None);
    assert_eq!(r.unwrap_err(), Error::LectureIncomplete);
    let r = f.sceller(&a, 99, &[], None);
    assert_eq!(r.unwrap_err(), Error::SegmentInvalide);
}

#[test]
fn tout_ecart_est_refuse() {
    let p = alea(3);
    let taille = 9 * MIO as u64;
    let x = clair(9 * MIO);
    let (palier, l) = sceller(&p, &x);
    let dernier = l.last().unwrap();
    let corrompu = |r: Result<()>| assert_eq!(r.unwrap_err(), Error::PaquetCorrompu);
    let manifeste = |r: &[u8; 32], palier, taille, s: &[u8]| cle(r, palier, taille, s).map(|_| ());
    corrompu(manifeste(&[9; 32], palier, taille, dernier));
    corrompu(manifeste(&R, palier, taille - 1, dernier));
    corrompu(manifeste(&R, 400, taille, dernier));
    corrompu(manifeste(&R, 0, taille, dernier));
    corrompu(manifeste(&R, palier, taille, &l[0]));
    let mut faux = dernier.clone();
    *faux.last_mut().unwrap() ^= 1;
    corrompu(manifeste(&R, palier, taille, &faux));

    let lire = |n, s: &[u8]| ouvrir(&R, &K, palier, taille, n, s).map(|_| ());
    lire(1, &l[1]).unwrap();
    corrompu(lire(2, &l[1]));
    corrompu(lire(1, &l[1][1..]));
    corrompu(lire(9, &l[1]));
    for i in [HEADER - 1, HEADER, 3 * MIO] {
        let mut faux = l[0].clone();
        faux[i] ^= 1;
        corrompu(lire(0, &faux));
    }
}

/// Mêmes octets qu'un programme indépendant (`engine/vectors/fichier-v1.py`), bourrage à part.
#[test]
fn scelle_comme_les_vecteurs() {
    let v: Value = serde_json::from_str(include_str!("../../vectors/fichier-v1.json")).unwrap();
    let cas = v["cas"].as_array().unwrap();
    assert_eq!(cas.len(), 6);
    for c in cas {
        let s = |x: &str| c[x].as_str().unwrap();
        let taille = c["taille"].as_u64().unwrap();
        let (r, k) = (unhex(s("r")), unhex(s("k")));
        let f = Fichier {
            r: &r[..].try_into().unwrap(),
            k: &k[..].try_into().unwrap(),
            nom: s("nom"),
            mime: s("mime"),
            taille,
        };
        assert_eq!(bucket_for(taille).unwrap(), c["palier"]);
        let segments = c["segments"].as_array().unwrap();
        assert_eq!(
            segment_count(bucket_for(taille).unwrap()) as usize,
            segments.len()
        );
        let (p, x) = (alea(3), clair(taille as usize));
        for (n, a) in segments.iter().enumerate() {
            let (octets, _) = f.sceller(&p, n as u32, part(&x, n as u32), None).unwrap();
            assert_eq!(octets.len(), a["taille"]);
            let debut = &octets[..a["debut"].as_u64().unwrap() as usize];
            assert_eq!(hex(&sha256(debut)), a["sha256_debut"], "{n}");
            let dernier = n + 1 == segments.len();
            let fin = &octets[octets.len() - if dernier { CHUNK_CT } else { 0 }..];
            assert_eq!(hex(&sha256(fin)), a["sha256_fin"], "{n}");
        }
    }
}
