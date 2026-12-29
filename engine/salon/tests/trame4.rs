// Trame `SHC4` des boîtes de conversation (plan de l'étape 2, tâche 2 ; conception messagerie
// 2026-12-14 §8). Vecteurs communs : engine/vectors/shc4-v1.json, écrits par le test unitaire
// `trame4::tests::vecteurs_ecrits` (SHH_GEN_TRANSPORT=1 : la forme à nonce donné est interne).
// Ici, chaque trame du fichier est refaite par une formule écrite à part (XChaCha20-Poly1305 de
// RustCrypto appelé directement) et chaque refus est parcouru, couche comprise. Le minuteur est
// scellé (décision du propriétaire du 15 décembre) : seul le bit volatil est en clair.
use chacha20poly1305::XChaCha20Poly1305;
use chacha20poly1305::aead::{AeadInOut, KeyInit};
use serde_json::Value;
use shhdrop_core::kdf::sha256;
use shhdrop_core::{KLien, KMdp};
use shhdrop_salon::{
    ClesBoite, EN_TETE_CONTROLE, EN_TETE4_CONTROLE, EnTete4, MAX_MLS, Minuteur, cles_boite,
    cles_salon, lire_en_tete4, ouvrir4, sceller, sceller_controle4, sceller4, taille4,
};

const FILE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../vectors/shc4-v1.json");

const MINUTEURS: [Minuteur; 7] = [
    Minuteur::Controle,
    Minuteur::DesLu,
    Minuteur::CinqMinutes,
    Minuteur::UneHeure,
    Minuteur::UnJour,
    Minuteur::SeptJours,
    Minuteur::TrenteJours,
];

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).expect("hex"))
        .collect()
}

fn s(v: &Value) -> &str {
    v.as_str().expect("chaîne")
}

fn cles(label: &str) -> ClesBoite {
    cles_boite(&sha256(format!("test/trame4/{label}").as_bytes()))
}

/// En-têtes valides : contrôle (jamais volatil) et chaque minuteur, volatil ou non.
fn en_tetes() -> Vec<EnTete4> {
    let mut v = vec![EN_TETE4_CONTROLE];
    for &minuteur in &MINUTEURS[1..] {
        for volatile in [false, true] {
            v.push(EnTete4 { volatile, minuteur });
        }
    }
    v
}

/// Trame scellée d'après le format, sans le moteur : `"SHC4"` ‖ drapeaux ‖ nonce ‖
/// XChaCha20-Poly1305(k, nonce, mot ‖ charge ‖ zéros), mot = minuteur << 12 | `len`, données
/// authentifiées `"SHC4"` ‖ drapeaux ‖ boîte.
fn a_part(
    k: &[u8; 32],
    boite: &[u8],
    drapeaux: u8,
    minuteur: u16,
    nonce: &[u8],
    charge: &[u8],
) -> Vec<u8> {
    let mut o = vec![0u8; taille4(drapeaux) - 45];
    o[..2].copy_from_slice(&((minuteur << 12) | charge.len() as u16).to_be_bytes());
    o[2..2 + charge.len()].copy_from_slice(charge);
    let aad = [b"SHC4".as_slice(), &[drapeaux], boite].concat();
    let tag = XChaCha20Poly1305::new(k.into())
        .encrypt_inout_detached(nonce.try_into().unwrap(), &aad, o.as_mut_slice().into())
        .unwrap();
    [b"SHC4".as_slice(), &[drapeaux], nonce, &o, &tag].concat()
}

fn refus_en_tete(t: &[u8]) {
    assert_eq!(
        lire_en_tete4(t).unwrap_err().to_string(),
        "en_tete_invalide"
    );
    let c = cles("a");
    assert_eq!(ouvrir4(&c, t).unwrap_err().to_string(), "trame_corrompue");
}

#[test]
fn aller_retour() {
    let c = cles("a");
    for e in en_tetes() {
        for n in [0usize, 1, 4093] {
            let charge: Vec<u8> = (0..n).map(|i| (i % 251) as u8 + 1).collect();
            let t = sceller4(&c, e, &charge).unwrap();
            assert_eq!(lire_en_tete4(&t).unwrap(), e.volatile);
            let (lu, o) = ouvrir4(&c, &t).unwrap();
            assert_eq!(lu, e);
            assert_eq!(&*o, &charge);
        }
    }
}

/// La trame prend le plus petit palier qui porte sa charge ; le palier est authentifié.
#[test]
fn taille_par_palier() {
    let c = cles("a");
    for (n, taille) in [
        (0usize, 512),
        (465, 512),
        (466, 1024),
        (977, 1024),
        (978, 2048),
        (2001, 2048),
        (2002, 4140),
        (4093, 4140),
    ] {
        let t = sceller4(&c, EN_TETE4_CONTROLE, &vec![9; n]).unwrap();
        assert_eq!((t.len(), taille4(t[4])), (taille, taille));
        assert_eq!(&*ouvrir4(&c, &t).unwrap().1, &vec![9; n]);
        assert_eq!(&t[..4], b"SHC4");
    }
    let e = sceller4(&c, EN_TETE4_CONTROLE, &[1; 4094]).unwrap_err();
    assert_eq!(e.to_string(), "trop_grand");
    refus_en_tete(&sceller4(&c, EN_TETE4_CONTROLE, b"x").unwrap()[..511]);
    refus_en_tete(&[&sceller4(&c, EN_TETE4_CONTROLE, b"x").unwrap()[..], &[0]].concat());
}

#[test]
fn autre_boite_refusee() {
    let c = cles("a");
    let e = EnTete4 {
        volatile: false,
        minuteur: Minuteur::UneHeure,
    };
    let nonce = [3u8; 24];
    let bonne = a_part(c.k_trame(), c.boite(), 0, 3, &nonce, b"salut");
    assert_eq!(&*ouvrir4(&c, &bonne).unwrap().1, b"salut");
    let mut autre = *c.boite();
    autre[0] ^= 1;
    let t = a_part(c.k_trame(), &autre, 0, 3, &nonce, b"salut");
    assert!(!lire_en_tete4(&t).unwrap());
    assert_eq!(ouvrir4(&c, &t).unwrap_err().to_string(), "trame_corrompue");
    let t = sceller4(&c, e, b"salut").unwrap();
    assert_eq!(
        ouvrir4(&cles("b"), &t).unwrap_err().to_string(),
        "trame_corrompue"
    );
}

#[test]
fn shc3_refusee() {
    let salon = cles_salon(&KLien::from_bytes([1; 32]), &KMdp::from_bytes([2; 32]));
    refus_en_tete(&sceller(&salon, EN_TETE_CONTROLE, b"salut").unwrap());
}

#[test]
fn bits_reserves_refuses() {
    let c = cles("a");
    let t = sceller4(&c, EN_TETE4_CONTROLE, b"x").unwrap();
    for bit in 3..8 {
        let mut x = t.clone();
        x[4] |= 1 << bit;
        refus_en_tete(&x);
    }
}

/// Le minuteur est scellé : la partie en clair est la même quel qu'il soit.
#[test]
fn minuteur_invisible_au_serveur() {
    let c = cles("a");
    for volatile in [false, true] {
        let clair: Vec<_> = MINUTEURS[1..]
            .iter()
            .map(|&minuteur| {
                let t = sceller4(&c, EnTete4 { volatile, minuteur }, b"x").unwrap();
                assert_eq!(lire_en_tete4(&t).unwrap(), volatile);
                (t[..5].to_vec(), ouvrir4(&c, &t).unwrap().0.minuteur)
            })
            .collect();
        assert!(clair.iter().all(|(e, _)| *e == clair[0].0));
        let lus: Vec<_> = clair.iter().map(|x| x.1).collect();
        assert_eq!(lus, MINUTEURS[1..]);
    }
}

#[test]
fn minuteur_7_refuse() {
    let c = cles("a");
    for m in [7u16, 8 | 3] {
        let t = a_part(c.k_trame(), c.boite(), 0, m, &[3; 24], b"x");
        assert!(!lire_en_tete4(&t).unwrap());
        assert_eq!(ouvrir4(&c, &t).unwrap_err().to_string(), "trame_corrompue");
    }
}

#[test]
fn volatil_controle_refuse() {
    let c = cles("a");
    let t = a_part(c.k_trame(), c.boite(), 1, 0, &[3; 24], b"x");
    assert!(lire_en_tete4(&t).unwrap());
    assert_eq!(ouvrir4(&c, &t).unwrap_err().to_string(), "trame_corrompue");
    let e = EnTete4 {
        volatile: true,
        minuteur: Minuteur::Controle,
    };
    assert_eq!(
        sceller4(&c, e, b"x").unwrap_err().to_string(),
        "en_tete_invalide"
    );
}

/// Message MLS de `n` octets (commence par la version, jamais par la marque des morceaux).
fn mls(n: usize) -> Vec<u8> {
    let mut v: Vec<u8> = (0..n).map(|i| (i % 251) as u8).collect();
    v[0] = 0;
    v
}

#[test]
fn commit_16_morceaux() {
    let c = cles("a");
    let ts = sceller_controle4(&c, &mls(4093)).unwrap();
    assert_eq!(ts.len(), 1);
    assert_eq!(&*ouvrir4(&c, &ts[0]).unwrap().1, &mls(4093));
    let ts = sceller_controle4(&c, &mls(MAX_MLS)).unwrap();
    assert_eq!(ts.len(), 16);
    for (i, t) in ts.iter().enumerate() {
        let (e, o) = ouvrir4(&c, t).unwrap();
        assert_eq!(e, EN_TETE4_CONTROLE);
        assert_eq!((o[0], o[9], o[10]), (0xF5, i as u8, 16));
    }
}

#[test]
fn morceaux_17_trop_grand() {
    let e = sceller_controle4(&cles("a"), &mls(255 * 4082 + 1)).unwrap_err();
    assert_eq!(e.to_string(), "trop_grand");
}

#[test]
fn vecteurs_shc4() {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(FILE).expect("shc4-v1.json"))
        .expect("JSON de shc4-v1.json");
    let c = &v["constants"];
    assert_eq!(c["tailles"], serde_json::json!([4140, 512, 1024, 2048]));
    assert_eq!(c["max_charge"], 4093);

    let trames = v["trames"].as_array().unwrap();
    assert!(trames.len() >= 10);
    for t in trames {
        let label = s(&t["label"]);
        let s_conv: [u8; 32] = unhex(s(&t["s_conv"])).try_into().unwrap();
        let cl = cles_boite(&s_conv);
        assert_eq!(hex(cl.boite()), s(&t["boite"]), "{label}");
        let e = EnTete4 {
            volatile: t["en_tete"]["volatile"].as_bool().unwrap(),
            minuteur: MINUTEURS[t["en_tete"]["minuteur"].as_u64().unwrap() as usize],
        };
        assert_eq!(
            u8::from(e.volatile),
            t["drapeaux"].as_u64().unwrap() as u8 & 1,
            "{label}"
        );
        let charge = unhex(s(&t["charge"]));
        let attendu = unhex(s(&t["trame"]));
        let refaite = a_part(
            cl.k_trame(),
            cl.boite(),
            t["drapeaux"].as_u64().unwrap() as u8,
            e.minuteur as u16,
            &unhex(s(&t["nonce"])),
            &charge,
        );
        assert_eq!(refaite, attendu, "{label}");
        assert_eq!(lire_en_tete4(&attendu).unwrap(), e.volatile, "{label}");
        let (lu, o) = ouvrir4(&cl, &attendu).unwrap();
        assert_eq!((lu, &*o), (e, &charge), "{label}");
    }

    let refus = v["refus"].as_array().unwrap();
    let (mut en_tete, mut aead) = (0, 0);
    for r in refus {
        let label = s(&r["label"]);
        let s_conv: [u8; 32] = unhex(s(&r["s_conv"])).try_into().unwrap();
        let t = unhex(s(&r["trame"]));
        let lu = lire_en_tete4(&t);
        match s(&r["couche"]) {
            "en-tete" => {
                en_tete += 1;
                assert_eq!(s(&r["error"]), "en_tete_invalide", "{label}");
                assert_eq!(lu.unwrap_err().to_string(), "en_tete_invalide", "{label}");
            }
            "aead" => {
                aead += 1;
                assert_eq!(s(&r["error"]), "trame_corrompue", "{label}");
                assert!(lu.is_ok(), "{label}");
            }
            x => panic!("{label} : couche inconnue {x}"),
        }
        assert_eq!(
            ouvrir4(&cles_boite(&s_conv), &t).unwrap_err().to_string(),
            "trame_corrompue",
            "{label}"
        );
    }
    assert_eq!(en_tete + aead, refus.len());
    assert!(en_tete >= 10 && aead >= 10);
    assert!(refus.iter().any(|r| r["label"] == "autre_boite_refusee"));
}
