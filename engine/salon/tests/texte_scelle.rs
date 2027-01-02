//! Vecteurs communs des textes scellés pour le propriétaire (`engine/vectors/texte-scelle-v1.json`), ouverts aussi par
//! `server/internal/lecture`. `SHH_GEN_TEXTE=1` les refait : l'encapsulation est tirée au hasard, les octets changent.
use openmls_rust_crypto::RustCrypto;
use openmls_traits::crypto::OpenMlsCrypto;
use openmls_traits::types::{Ciphersuite, HpkeCiphertext};
use serde_json::{Value, json};
use shhdrop_salon::{
    INFO_TEXTE_CONTESTATION, INFO_TEXTE_SIGNALEMENT, Motif, PHOTO_SIGNALEMENT_MAX,
    TAILLE_TEXTE_SCELLE, TEXTE_SIGNALEMENT_MAX, sceller_contestation, sceller_photo,
    sceller_signalement,
};

const FICHIER: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../vectors/texte-scelle-v1.json"
);
const SUITE: Ciphersuite = Ciphersuite::MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519;
const GRAINE: [u8; 32] = [7; 32];
const IK: [u8; 32] = [9; 32];
const JOUR: u32 = 20_819;
const TAILLE_PHOTO: u32 = 70_000;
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
fn clair(motif: u8, texte: &str, photos: &[u8]) -> Vec<u8> {
    let n = (texte.len() as u16).to_be_bytes();
    let mut c = [&[1][..], &IK, &[motif], &JOUR.to_be_bytes(), &n].concat();
    c.extend_from_slice(texte.as_bytes());
    c.extend_from_slice(photos);
    c.resize(15_248, 0);
    c
}

/// JPEG de `n` octets, sans trace : une image d'un seul balayage.
fn jpeg(n: usize) -> Vec<u8> {
    let (debut, fin) = (
        [&[0xFF, 0xD8, 0xFF, 0xDA, 0, 12][..], &[3; 10]].concat(),
        [0xFF, 0xD9],
    );
    let image = (0..n - debut.len() - fin.len()).map(|i| (i % 251) as u8);
    [&debut[..], &image.collect::<Vec<_>>(), &fin].concat()
}

#[test]
fn vecteurs_texte_scelle() {
    let (_, cle) = paire();
    let (photo, _) = sceller_photo(&jpeg(TAILLE_PHOTO as usize)).unwrap();
    let s = sceller_signalement(&cle, &IK, Motif::Arnaque, JOUR, TEXTES[0], &[photo]).unwrap();
    // Sa graine : 32 octets après le texte et le nombre de photos.
    let debut = 41 + TEXTES[0].len();
    let graine =
        |blob: &[u8]| ouvrir(INFO_TEXTE_SIGNALEMENT, blob).unwrap()[debut..debut + 32].to_vec();
    let c = sceller_contestation(&cle, &IK, JOUR, TEXTES[1]).unwrap();
    if std::env::var("SHH_GEN_TEXTE").is_ok() {
        let v = json!({
            "graine": hex(&GRAINE),
            "cle_publique": hex(&cle),
            "ik": hex(&IK),
            "jour": JOUR,
            "motif": 2,
            "texte_signalement": TEXTES[0],
            "photo_r": hex(&graine(&s[..])),
            "photo_taille": TAILLE_PHOTO,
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
    let gardee = unhex(v["signalement"].as_str().unwrap());
    assert_eq!(v["photo_r"], hex(&graine(&gardee)));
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
            let photos = match motif {
                0 => vec![],
                _ => [&[1][..], &graine(blob), &TAILLE_PHOTO.to_be_bytes()].concat(),
            };
            assert_eq!(ouvrir(info, blob), Some(clair(motif, texte, &photos)));
            assert_eq!(ouvrir(autre, blob), None, "l'un pris pour l'autre");
        }
    }
}

#[test]
fn texte_borne() {
    let (_, cle) = paire();
    let sceller = |t: &str| sceller_signalement(&cle, &IK, Motif::Autre, JOUR, t, &[]).map(|_| ());
    assert!(sceller(&"é".repeat(TEXTE_SIGNALEMENT_MAX)).is_ok());
    assert!(sceller(&"é".repeat(TEXTE_SIGNALEMENT_MAX + 1)).is_err());
    assert!(sceller("   ").is_err());
    // Une clé publique fausse est refusée, jamais un texte envoyé en clair.
    assert!(sceller_signalement(&[0xFF; 1_216], &IK, Motif::Autre, JOUR, "x", &[]).is_err());
}

/// La photo s'ouvre avec ce que porte le texte scellé, et elle a toujours la même taille.
#[test]
fn photo_scellee() {
    use shhdrop_core::fichier;
    let (_, cle) = paire();
    for n in [19, 65_537, PHOTO_SIGNALEMENT_MAX] {
        let jpeg = jpeg(n);
        let (photo, o) = sceller_photo(&jpeg).unwrap();
        assert_eq!(o.len(), 1_048_880);
        let s = sceller_signalement(&cle, &IK, Motif::Autre, JOUR, "", &[photo]).unwrap();
        let c = ouvrir(INFO_TEXTE_SIGNALEMENT, &s[..]).unwrap();
        let r = c[41..73].try_into().unwrap();
        let taille = u32::from_be_bytes(c[73..77].try_into().unwrap()).into();
        let k = fichier::cle(&r, 16, taille, &o).unwrap();
        assert!(*fichier::ouvrir(&r, &k, 16, taille, 0, &o).unwrap() == jpeg);
    }
    assert!(sceller_photo(&[]).is_err());
    assert!(sceller_photo(&vec![0; PHOTO_SIGNALEMENT_MAX + 1]).is_err());
    let quatre = [0; 4].map(|_| sceller_photo(&jpeg(19)).unwrap().0);
    assert!(sceller_signalement(&cle, &IK, Motif::Autre, JOUR, "", &quatre).is_err());
}

/// Une photo qui dit encore un lieu ou un appareil ne se joint pas.
#[test]
fn photo_avec_traces_refusee() {
    let photo = include_bytes!("../../../app/outils/essai.jpg");
    assert!(matches!(
        sceller_photo(photo),
        Err(shhdrop_salon::Error::Traces)
    ));
}
