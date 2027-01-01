//! Vecteurs communs des textes scellés pour le propriétaire (`engine/vectors/texte-scelle-v1.json`), ouverts aussi par
//! `server/internal/lecture`. `SHH_GEN_TEXTE=1` les refait : l'encapsulation est tirée au hasard, les octets changent.
use openmls_rust_crypto::RustCrypto;
use openmls_traits::crypto::OpenMlsCrypto;
use openmls_traits::types::{Ciphersuite, HpkeCiphertext};
use serde_json::{Value, json};
use shhdrop_salon::{
    INFO_TEXTE_CONTESTATION, INFO_TEXTE_SIGNALEMENT, Motif, TAILLE_TEXTE_SCELLE,
    TEXTE_SIGNALEMENT_MAX, sceller_contestation, sceller_signalement,
};

const FICHIER: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../vectors/texte-scelle-v1.json"
);
const SUITE: Ciphersuite = Ciphersuite::MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519;
const GRAINE: [u8; 32] = [7; 32];
const IK: [u8; 32] = [9; 32];
const JOUR: u32 = 20_819;
const TEXTES: [&str; 2] = ["Il me menace.\nTous les soirs, à 20 h.", ""];

fn hex(o: &[u8]) -> String {
    o.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex(s: &str) -> Vec<u8> {
    let octet = |i| u8::from_str_radix(&s[i..i + 2], 16).unwrap();
    (0..s.len()).step_by(2).map(octet).collect()
}

fn paire() -> (Vec<u8>, [u8; 1_216]) {
    let p = RustCrypto::default()
        .derive_hpke_keypair(SUITE.hpke_config(), &GRAINE)
        .unwrap();
    (p.private.as_ref().to_vec(), p.public.try_into().unwrap())
}

fn ouvrir(info: &[u8], blob: &[u8]) -> Option<Vec<u8>> {
    let ct = HpkeCiphertext {
        kem_output: blob[..1_120].to_vec().into(),
        ciphertext: blob[1_120..].to_vec().into(),
    };
    let c = RustCrypto::default();
    c.hpke_open(SUITE.hpke_config(), &ct, &paire().0, info, &[])
        .ok()
}

/// Le clair, réécrit à part.
fn clair(motif: u8, texte: &str) -> Vec<u8> {
    let n = (texte.len() as u16).to_be_bytes();
    let mut c = [&[1][..], &IK, &[motif], &JOUR.to_be_bytes(), &n].concat();
    c.extend_from_slice(texte.as_bytes());
    c.resize(15_248, 0);
    c
}

#[test]
fn vecteurs_texte_scelle() {
    let (_, cle) = paire();
    let s = sceller_signalement(&cle, &IK, Motif::Arnaque, JOUR, TEXTES[0]).unwrap();
    let c = sceller_contestation(&cle, &IK, JOUR, TEXTES[1]).unwrap();
    if std::env::var("SHH_GEN_TEXTE").is_ok() {
        let v = json!({
            "graine": hex(&GRAINE),
            "cle_publique": hex(&cle),
            "ik": hex(&IK),
            "jour": JOUR,
            "motif": 2,
            "texte_signalement": TEXTES[0],
            "signalement": hex(&s[..]),
            "texte_contestation": TEXTES[1],
            "contestation": hex(&c[..]),
        });
        let v = serde_json::to_string_pretty(&v).unwrap() + "\n";
        std::fs::write(FICHIER, v).unwrap();
    }
    let v: Value =
        serde_json::from_str(&std::fs::read_to_string(FICHIER).expect("SHH_GEN_TEXTE=1")).unwrap();
    assert_eq!(v["cle_publique"], hex(&cle));
    let garde = |nom: &str| unhex(v[nom].as_str().unwrap());
    for (info, autre, motif, texte, neuf, garde) in [
        (
            INFO_TEXTE_SIGNALEMENT,
            INFO_TEXTE_CONTESTATION,
            2,
            TEXTES[0],
            &s,
            garde("signalement"),
        ),
        (
            INFO_TEXTE_CONTESTATION,
            INFO_TEXTE_SIGNALEMENT,
            0,
            TEXTES[1],
            &c,
            garde("contestation"),
        ),
    ] {
        for blob in [&neuf[..], &garde] {
            assert_eq!(blob.len(), TAILLE_TEXTE_SCELLE);
            assert_eq!(ouvrir(info, blob), Some(clair(motif, texte)));
            assert_eq!(ouvrir(autre, blob), None, "l'un pris pour l'autre");
        }
    }
}

#[test]
fn texte_borne() {
    let (_, cle) = paire();
    let sceller = |t: &str| sceller_signalement(&cle, &IK, Motif::Autre, JOUR, t).map(|_| ());
    assert!(sceller(&"é".repeat(TEXTE_SIGNALEMENT_MAX)).is_ok());
    assert!(sceller(&"é".repeat(TEXTE_SIGNALEMENT_MAX + 1)).is_err());
    assert!(sceller("   ").is_err());
    // Une clé publique fausse est refusée, jamais un texte envoyé en clair.
    assert!(sceller_signalement(&[0xFF; 1_216], &IK, Motif::Autre, JOUR, "x").is_err());
}
