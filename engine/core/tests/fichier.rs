//! Fichier d'une conversation : scellé et ouvert segment par segment, sans jamais le tenir entier.
mod support;

use shhdrop_core::envelope::content_keys;
use shhdrop_core::fichier::{Fichier, cle, ouvrir, plage};
use shhdrop_core::format::{HEADER, bucket_for, segment_count, segment_size};
use shhdrop_core::native::RustCrypto;
use shhdrop_core::reader::{Reader, Segments};
use shhdrop_core::{Error, Result, Seed};
use std::rc::Rc;
use support::{block_on, platform};

static R: Seed = Seed::from_bytes([1; 32]);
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

fn sceller(p: &Rc<RustCrypto>, x: &[u8]) -> (u32, Vec<Vec<u8>>) {
    let palier = bucket_for(x.len() as u64).unwrap();
    let f = fichier(x.len());
    let l = (0..segment_count(palier)).map(|n| f.sceller(p, n, part(x, n), None).unwrap().0);
    (palier, l.collect())
}

struct Serveur(Vec<Vec<u8>>);
impl Segments for Serveur {
    async fn fetch(&self, n: u32) -> Result<Vec<u8>> {
        Ok(self.0[n as usize].clone())
    }
}

/// Le lecteur commun au site et aux apps relit ce qui est scellé un segment à la fois.
#[test]
fn relu_par_le_lecteur_commun() {
    for taille in [0, 1, 65_536, 983_040, 5 * MIO + 3, 9 * MIO] {
        let p = platform(3);
        let x = clair(taille);
        let (palier, l) = sceller(&p, &x);
        for (n, s) in l.iter().enumerate() {
            assert_eq!(Some(s.len()), segment_size(palier, n as u32));
        }
        let keys = block_on(content_keys(&p, &R)).unwrap();
        let r = block_on(Reader::open(&p, Serveur(l), palier, &keys)).unwrap();
        assert_eq!(r.manifest().items[0].name, "plan.pdf");
        assert_eq!(block_on(r.item(0)).unwrap(), x);
    }
}

#[test]
fn rouvert_segment_par_segment() {
    for taille in [0, 1, 983_040, 5 * MIO + 3] {
        let p = platform(3);
        let x = clair(taille);
        let (palier, l) = sceller(&p, &x);
        let k = cle(&p, &R, palier, taille as u64, l.last().unwrap()).unwrap();
        assert_eq!(*k, K);
        let mut lu = Vec::new();
        for (n, s) in l.iter().enumerate() {
            let o = ouvrir(&p, &R, &k, palier, taille as u64, n as u32, s).unwrap();
            lu.extend_from_slice(&o);
        }
        assert_eq!(lu, x);
    }
}

/// Reprise : mêmes données, même chiffré. Le bourrage, lui, est retiré au hasard, jamais des zéros.
#[test]
fn rescelle_a_l_identique_ou_refuse() {
    let (a, b) = (platform(3), platform(4));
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
    let p = platform(3);
    let taille = 9 * MIO as u64;
    let x = clair(9 * MIO);
    let (palier, l) = sceller(&p, &x);
    let dernier = l.last().unwrap();
    let corrompu = |r: Result<()>| assert_eq!(r.unwrap_err(), Error::PaquetCorrompu);
    let manifeste = |r: &Seed, palier, taille, s: &[u8]| cle(&p, r, palier, taille, s).map(|_| ());
    corrompu(manifeste(
        &Seed::from_bytes([9; 32]),
        palier,
        taille,
        dernier,
    ));
    corrompu(manifeste(&R, palier, taille - 1, dernier));
    corrompu(manifeste(&R, 400, taille, dernier));
    corrompu(manifeste(&R, 0, taille, dernier));
    corrompu(manifeste(&R, palier, taille, &l[0]));
    let mut faux = dernier.clone();
    *faux.last_mut().unwrap() ^= 1;
    corrompu(manifeste(&R, palier, taille, &faux));

    let lire = |n, s: &[u8]| ouvrir(&p, &R, &K, palier, taille, n, s).map(|_| ());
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
