//! Clés scellées sur l'appareil (`cles.rs`) : clé du contenu (`engine/vectors/contenu-v1.json`, écrit
//! par un programme indépendant), enveloppes de la clé du compte, nom d'une passkey (`etiquette-v2.json`).
mod support;

use serde_json::Value;
use shhdrop_core::Error;
use shhdrop_core::cles::{
    compte_par_prf, compte_par_recup, enveloppe_prf, enveloppe_recup, etiquette_passkey,
    ouvrir_contenu, sceller_contenu, tirer,
};
use shhdrop_core::compte::CleRecup;
use support::{hex, no_random, platform, replay, unhex};
use zeroize::Zeroizing;

fn arr<const N: usize>(v: &Value) -> [u8; N] {
    unhex(v.as_str().unwrap()).try_into().unwrap()
}

fn vecteurs(octets: &str) -> Value {
    serde_json::from_str(octets).unwrap()
}

#[test]
fn cle_du_contenu_scellee_et_rouverte_comme_les_vecteurs() {
    let v = vecteurs(include_str!("../../vectors/contenu-v1.json"));
    for c in v["cas"].as_array().unwrap() {
        let (k, h) = (arr(&c["k_compte"]), arr(&c["h"]));
        let p = replay(vec![unhex(c["nonce"].as_str().unwrap())]);
        let s = sceller_contenu(&p, &k, &h, &arr(&c["k_contenu"])).unwrap();
        assert_eq!(hex(&s), c["scellee"]);
        assert_eq!(
            hex(&*ouvrir_contenu(&p, &k, &h, &s).unwrap()),
            c["k_contenu"]
        );
    }
    let refus = v["refus"].as_array().unwrap();
    assert_eq!(refus.len(), 7);
    for c in refus {
        let (k, h) = (arr(&c["k_compte"]), arr(&c["h"]));
        let r = ouvrir_contenu(&platform(1), &k, &h, &arr(&c["scellee"]));
        assert_eq!(r.err(), Some(Error::PaquetCorrompu), "{}", c["nom"]);
    }
}

/// Aucun octet changé ne passe, et deux scellements ne partagent pas leur nonce.
#[test]
fn cle_du_contenu_changee_refusee() {
    let p = platform(2);
    let (k, h, c) = ([1; 32], [2; 16], tirer::<32>(&p).unwrap());
    let s = sceller_contenu(&p, &k, &h, &c).unwrap();
    for i in 0..s.len() {
        let mut x = s;
        x[i] ^= 0x80;
        assert!(ouvrir_contenu(&p, &k, &h, &x).is_err(), "octet {i}");
    }
    assert_ne!(sceller_contenu(&p, &k, &h, &c).unwrap()[..12], s[..12]);
    let r = sceller_contenu(&no_random(), &k, &h, &c);
    assert_eq!(r.err(), Some(Error::AleatoireIndisponible));
    let r = tirer::<32>(&no_random());
    assert_eq!(r.err(), Some(Error::AleatoireIndisponible));
}

#[test]
fn cle_du_compte_rouverte_par_sa_passkey_ou_par_la_cle_de_recuperation_seulement() {
    let p = platform(3);
    let (h, id, prf, k) = ([4; 16], &b"passkey"[..], [5; 32], [6; 32]);
    let e = enveloppe_prf(&p, &h, id, &prf, &k).unwrap();
    let autre = enveloppe_prf(&p, &h, id, &[7; 32], &k).unwrap();
    let ouvre = |h, id, prf, l: &[_]| compte_par_prf(&p, h, id, prf, l).ok().map(|k| *k);
    // Passkey à plusieurs sorties : la première enveloppe qui s'ouvre.
    assert_eq!(ouvre(&h, id, &prf, &[autre, e]), Some(k));
    assert_eq!(ouvre(&h, id, &prf, &[]), None);
    assert_eq!(ouvre(&h, id, &prf, &[autre]), None);
    assert_eq!(ouvre(&[0; 16], id, &prf, &[e]), None);
    assert_eq!(ouvre(&h, b"autre", &prf, &[e]), None);

    let recup = |r| CleRecup::new(Zeroizing::new([r; 16]));
    let e = enveloppe_recup(&p, &h, &recup(8), &k).unwrap();
    let ouvre = |h, r, e| compte_par_recup(&p, h, &recup(r), e).ok().map(|k| *k);
    assert_eq!(ouvre(&h, 8, &e), Some(k));
    assert_eq!(ouvre(&h, 9, &e), None);
    assert_eq!(ouvre(&[0; 16], 8, &e), None);
    // Une enveloppe de clé du contenu n'en est pas une de clé du compte.
    assert_eq!(
        ouvre(&h, 8, &sceller_contenu(&p, &k, &h, &k).unwrap()),
        None
    );
}

#[test]
fn nom_de_passkey_comme_le_site() {
    let v = vecteurs(include_str!("../../vectors/etiquette-v2.json"));
    let (cle, h, c) = (arr(&v["k_etiquette"]), arr(&v["h"]), &v["cas"][0]);
    let lien = unhex(c["lien"].as_str().unwrap());
    let sceller = |nom: &str| {
        let p = replay(vec![unhex(c["nonce"].as_str().unwrap())]);
        etiquette_passkey(&p, &cle, &h, &lien[1..], nom).unwrap()
    };
    assert_eq!(hex(&sceller(c["nom"].as_str().unwrap())), c["etiquette"]);
    // 35 octets au plus, coupés sur un caractère.
    assert_eq!(sceller(&"é".repeat(18)), sceller(&"é".repeat(17)));
}
