// Identité du compte (conception messagerie 2026-12-14 §5) : clé d'identité Ed25519, certificat
// d'appareil, code de sécurité. Vecteurs communs : engine/vectors/identite-v1.json, PRODUIT PAR CE
// MOTEUR, rejoué par le site et les apps.
//
// Régénérer (après un changement voulu, relu) :
//   SHH_GEN_IDENTITE=1 cargo test -p shhdrop-salon --test identite
// Sans la variable, `vecteurs_identite` échoue si le fichier n'est plus exactement celui que
// produit le moteur, puis rejoue chaque cas à partir de ses seules entrées. Le code de sécurité est
// recalculé par une formule écrite à part (sha2 directement) ; un certificat et un code de
// référence ont été calculés par un programme indépendant (Python : `hashlib`, `cryptography`) et
// sont écrits ici à la main.
use ed25519_dalek::{Verifier, VerifyingKey};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha512};
use shhdrop_core::kdf::sha256;
use shhdrop_salon::{
    CODE_SECURITE_CHIFFRES, CleIdentite, ETIQUETTE_CERTIFICAT, Error, TAILLE_CERTIFICAT, certifier,
    code_securite, lire_certificat,
};

const FILE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../vectors/identite-v1.json");

// ------------------------------------------------------------------------- outils

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex(s: &str) -> Vec<u8> {
    assert!(s.len().is_multiple_of(2), "hex de longueur impaire : {s}");
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).expect("hex"))
        .collect()
}

fn arr<const N: usize>(v: &Value) -> [u8; N] {
    unhex(v.as_str().expect("chaîne hex"))
        .try_into()
        .expect("taille")
}

/// Entrée fixe : SHA-256(UTF-8(« shhgone/vecteurs/identite-v1/ » + étiquette)).
fn derive(label: &str) -> [u8; 32] {
    sha256(format!("shhgone/vecteurs/identite-v1/{label}").as_bytes())
}

/// 2026-12-14 en jours depuis le 1er janvier 1970.
const JOUR: u32 = 20_801;

/// Un côté du code de sécurité, écrit à part : h = 0x0000 ‖ ik ; 5 200 fois h = SHA-512(h ‖ ik) ;
/// 6 morceaux de 5 octets (u40 gros-boutiste) mod 100 000 sur 5 chiffres.
fn cote(ik: &[u8; 32]) -> String {
    let mut h: Vec<u8> = [&[0u8, 0][..], ik].concat();
    for _ in 0..5200 {
        h = Sha512::new()
            .chain_update(&h)
            .chain_update(ik)
            .finalize()
            .to_vec();
    }
    h[..30]
        .chunks(5)
        .map(|c| {
            let n = c.iter().fold(0u64, |a, &b| (a << 8) | u64::from(b));
            format!("{:05}", n % 100_000)
        })
        .collect()
}

/// Énoncé signé, écrit à part.
fn enonce(ik: &[u8], appareil: &[u8], jour: u32) -> Vec<u8> {
    [
        b"shhgone/v1/identite/appareil".as_slice(),
        ik,
        appareil,
        &jour.to_be_bytes(),
    ]
    .concat()
}

// ------------------------------------------------------------------------- tests unitaires

#[test]
fn certificat_aller_retour() {
    let cle = CleIdentite::depuis_graine(&derive("graine/a"));
    let appareil = derive("appareil/a");
    let c = certifier(&cle, &appareil, JOUR);
    let o = c.octets();
    assert_eq!(o.len(), TAILLE_CERTIFICAT);
    assert_eq!(&o[..32], &cle.ik());
    assert_eq!(&o[32..64], &appareil);
    assert_eq!(&o[64..68], &JOUR.to_be_bytes());
    let lu = lire_certificat(&o).unwrap();
    assert_eq!(lu, c);
    assert_eq!(lu.ik(), &cle.ik());
    assert_eq!(lu.appareil(), &appareil);
    assert_eq!(lu.jour(), JOUR);
    // Signature vérifiable à part sur l'énoncé écrit à la main.
    let vk = VerifyingKey::from_bytes(&cle.ik()).unwrap();
    let sig = ed25519_dalek::Signature::from_bytes(lu.sig());
    vk.verify_strict(&enonce(&cle.ik(), &appareil, JOUR), &sig)
        .unwrap();
}

#[test]
fn certificat_signature_fausse_refusee() {
    let cle = CleIdentite::depuis_graine(&derive("graine/a"));
    let o = certifier(&cle, &derive("appareil/a"), JOUR).octets();
    for i in [68, 99, 100, 131] {
        let mut f = o;
        f[i] ^= 0x01;
        assert_eq!(lire_certificat(&f), Err(Error::CertificatInvalide), "{i}");
    }
    // Appareil ou jour changé : la signature ne les couvre plus.
    for i in [32, 63, 64, 67] {
        let mut f = o;
        f[i] ^= 0x80;
        assert_eq!(lire_certificat(&f), Err(Error::CertificatInvalide), "{i}");
    }
    // Signature d'une autre clé d'identité sur le même énoncé.
    let autre = certifier(
        &CleIdentite::depuis_graine(&derive("graine/b")),
        &derive("appareil/a"),
        JOUR,
    )
    .octets();
    let mut f = o;
    f[68..].copy_from_slice(&autre[68..]);
    assert_eq!(lire_certificat(&f), Err(Error::CertificatInvalide));
    // Tailles fausses.
    for n in [0, 131, 133] {
        let mut v = o.to_vec();
        v.resize(n, 0);
        assert_eq!(lire_certificat(&v), Err(Error::CertificatInvalide), "{n}");
    }
}

#[test]
fn certificat_ik_changee_refusee() {
    let a = CleIdentite::depuis_graine(&derive("graine/a"));
    let b = CleIdentite::depuis_graine(&derive("graine/b"));
    let o = certifier(&a, &derive("appareil/a"), JOUR).octets();
    // IK remplacée par celle d'un autre compte, signature gardée.
    let mut f = o;
    f[..32].copy_from_slice(&b.ik());
    assert_eq!(lire_certificat(&f), Err(Error::CertificatInvalide));
    // Un bit de l'IK changé.
    for i in [0, 17, 31] {
        let mut f = o;
        f[i] ^= 0x01;
        assert_eq!(lire_certificat(&f), Err(Error::CertificatInvalide), "{i}");
    }
}

/// `verify_strict` : clé d'identité de petit ordre (point neutre) refusée, alors que la
/// vérification simple d'Ed25519 accepterait R = neutre, S = 0 pour tout message.
#[test]
fn certificat_cle_petit_ordre_refusee() {
    let mut neutre = [0u8; 32];
    neutre[0] = 1;
    let mut o = [0u8; TAILLE_CERTIFICAT];
    o[..32].copy_from_slice(&neutre);
    o[32..64].copy_from_slice(&derive("appareil/a"));
    o[64..68].copy_from_slice(&JOUR.to_be_bytes());
    o[68..100].copy_from_slice(&neutre);
    let vk = VerifyingKey::from_bytes(&neutre).unwrap();
    let sig = ed25519_dalek::Signature::from_bytes(&o[68..].try_into().unwrap());
    let m = enonce(&neutre, &o[32..64], JOUR);
    assert!(
        vk.verify(&m, &sig).is_ok(),
        "témoin : verify simple accepte"
    );
    assert_eq!(lire_certificat(&o), Err(Error::CertificatInvalide));
}

/// RFC 8032 §7.1, test 1 : graine → clé publique.
#[test]
fn cle_rfc8032() {
    let g: [u8; 32] = arr(&json!(
        "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60"
    ));
    assert_eq!(
        hex(&CleIdentite::depuis_graine(&g).ik()),
        "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"
    );
}

/// Valeurs calculées par un programme indépendant (Python : `cryptography`, `hashlib`).
#[test]
fn references_independantes() {
    let c = certifier(
        &CleIdentite::depuis_graine(&derive("graine/a")),
        &derive("appareil/a"),
        JOUR,
    );
    assert_eq!(
        hex(&c.octets()),
        "4093c1d3ef433be422bf7968ed27c8f3d024c23bc04d6fb667e6f25ff075c337\
         c43502a04f235b62e5748b48644ee16ccb0247e24ce9d4be4b7292c51af76750\
         00005141\
         48efc8ab0dd2f10d7fc05eca9ddabcd5a806942babdcc481cda9bcdbb9272530\
         a5b47d58f31de5b3ffb9263ac23c64abbf6364b95e5874709a332c6bf4fa7102"
    );
    let (a, b) = (derive("ik/a"), derive("ik/b"));
    assert_eq!(
        code_securite(&a, &b),
        "327312944426653930874051094563449347069208170464645544791521"
    );
    assert_eq!(
        code_securite(&[0; 32], &[0; 32]),
        "366908533262376250093740718126366908533262376250093740718126"
    );
}

#[test]
fn code_symetrique() {
    let (a, b) = (derive("ik/a"), derive("ik/b"));
    assert_eq!(code_securite(&a, &b), code_securite(&b, &a));
    let (c, d) = (derive("ik/c"), derive("ik/d"));
    assert_eq!(code_securite(&c, &d), code_securite(&d, &c));
    assert_ne!(code_securite(&a, &b), code_securite(&a, &c));
}

#[test]
fn code_60_chiffres() {
    for (a, b) in [
        (derive("ik/a"), derive("ik/b")),
        ([0; 32], [0xff; 32]),
        ([0; 32], [0; 32]),
    ] {
        let c = code_securite(&a, &b);
        assert_eq!(c.len(), CODE_SECURITE_CHIFFRES);
        assert!(c.bytes().all(|x| x.is_ascii_digit()), "{c}");
        let (x, y) = (cote(&a), cote(&b));
        let (p, q) = if x <= y { (x, y) } else { (y, x) };
        assert_eq!(c, format!("{p}{q}"));
    }
}

// ------------------------------------------------------------------------- vecteurs

fn constants() -> Value {
    json!({
        "etiquette_certificat": String::from_utf8(ETIQUETTE_CERTIFICAT.to_vec()).unwrap(),
        "taille_certificat": TAILLE_CERTIFICAT,
        "code_version": 0,
        "code_iterations": 5200,
        "code_chiffres": CODE_SECURITE_CHIFFRES,
    })
}

fn cles() -> Value {
    let mut v = vec![json!({
        "label": "rfc8032_test1",
        "graine": "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
        "ik": "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
    })];
    for l in ["a", "b"] {
        let g = derive(&format!("graine/{l}"));
        v.push(json!({
            "label": l,
            "graine": hex(&g),
            "ik": hex(&CleIdentite::depuis_graine(&g).ik()),
        }));
    }
    Value::Array(v)
}

fn certificats() -> Value {
    let mut v = Vec::new();
    for (label, g, a, jour) in [
        ("a_jour", "graine/a", "appareil/a", JOUR),
        ("a_jour_0", "graine/a", "appareil/a", 0),
        ("a_jour_max", "graine/a", "appareil/b", u32::MAX),
        ("b_jour", "graine/b", "appareil/b", JOUR),
    ] {
        let g = derive(g);
        let a = derive(a);
        let c = certifier(&CleIdentite::depuis_graine(&g), &a, jour);
        v.push(json!({
            "label": label,
            "graine": hex(&g),
            "appareil": hex(&a),
            "jour": jour,
            "octets": hex(&c.octets()),
        }));
    }
    Value::Array(v)
}

fn refus() -> Value {
    let o = certifier(
        &CleIdentite::depuis_graine(&derive("graine/a")),
        &derive("appareil/a"),
        JOUR,
    )
    .octets();
    let b = CleIdentite::depuis_graine(&derive("graine/b")).ik();
    let flip = |i: usize| {
        let mut f = o;
        f[i] ^= 0x01;
        f.to_vec()
    };
    let mut ik_b = o;
    ik_b[..32].copy_from_slice(&b);
    // S + L (non canonique) : refusé.
    let mut s_plus_l = o;
    let l: [u8; 32] = arr(&json!(
        "edd3f55c1a631258d69cf7a2def9de1400000000000000000000000000000010"
    ));
    let mut retenue = 0u16;
    for i in 0..32 {
        let t = u16::from(s_plus_l[100 + i]) + u16::from(l[i]) + retenue;
        s_plus_l[100 + i] = t as u8;
        retenue = t >> 8;
    }
    // IK de petit ordre (point neutre), R neutre, S = 0.
    let mut neutre = [0u8; TAILLE_CERTIFICAT];
    neutre[0] = 1;
    neutre[32..64].copy_from_slice(&derive("appareil/a"));
    neutre[64..68].copy_from_slice(&JOUR.to_be_bytes());
    neutre[68] = 1;
    // IK valide, R de petit ordre (point neutre, 01 00…00), S = 0 : refusé par `verify_strict`.
    let mut r_petit_ordre = o;
    r_petit_ordre[68..].fill(0);
    r_petit_ordre[68] = 1;
    // IK qui n'est pas un point de la courbe (y = 2 n'a pas de x).
    let mut hors_courbe = o;
    hors_courbe[..32].fill(0);
    hors_courbe[0] = 2;
    assert!(VerifyingKey::from_bytes(&hors_courbe[..32].try_into().unwrap()).is_err());
    let cas: Vec<(&str, Vec<u8>)> = vec![
        ("vide", vec![]),
        ("court", o[..131].to_vec()),
        ("long", [&o[..], &[0]].concat()),
        ("ik_bit", flip(0)),
        ("ik_autre_compte", ik_b.to_vec()),
        ("appareil_bit", flip(40)),
        ("jour_bit", flip(67)),
        ("r_bit", flip(68)),
        ("s_bit", flip(131)),
        ("s_non_canonique", s_plus_l.to_vec()),
        ("ik_petit_ordre", neutre.to_vec()),
        ("r_petit_ordre", r_petit_ordre.to_vec()),
        ("ik_hors_courbe", hors_courbe.to_vec()),
    ];
    Value::Array(
        cas.into_iter()
            .map(|(label, b)| {
                json!({
                    "label": label,
                    "octets": hex(&b),
                    "error": lire_certificat(&b).unwrap_err().to_string(),
                })
            })
            .collect(),
    )
}

fn codes() -> Value {
    let cas = [
        ("a_b", derive("ik/a"), derive("ik/b")),
        ("b_a", derive("ik/b"), derive("ik/a")),
        ("meme", derive("ik/a"), derive("ik/a")),
        ("zero_ff", [0; 32], [0xff; 32]),
        (
            "cles_a_b",
            CleIdentite::depuis_graine(&derive("graine/a")).ik(),
            CleIdentite::depuis_graine(&derive("graine/b")).ik(),
        ),
    ];
    Value::Array(
        cas.iter()
            .map(|(label, a, b)| {
                json!({
                    "label": label,
                    "ik_a": hex(a),
                    "ik_b": hex(b),
                    "code": code_securite(a, b),
                })
            })
            .collect(),
    )
}

fn build() -> Value {
    let mut m = Map::new();
    m.insert(
        "about".into(),
        "Identité du compte Shhgone (conception 2026-12-14-messagerie-design.md §5), produit par le moteur Rust (engine/salon/tests/identite.rs, SHH_GEN_IDENTITE=1). \
Clé d'identité : Ed25519 (RFC 8032), graine de 32 octets → ik. \
Certificat d'appareil (132 octets) : ik (32) ‖ appareil (32) ‖ jour (u32 gros-boutiste) ‖ sig (64), sig = Ed25519(graine, « shhgone/v1/identite/appareil » ‖ ik ‖ appareil ‖ jour) ; lecture : taille exacte, ik point valide, verify_strict (petit ordre et S non canonique refusés), sinon « certificat_invalide ». \
Code de sécurité (NumericFingerprint de Signal, sans identifiant stable à part) : pour chaque ik, h = 0x0000 (version u16 gros-boutiste) ‖ ik, puis 5 200 fois h = SHA-512(h ‖ ik) ; les 30 premiers octets en 6 morceaux de 5, chacun lu en entier non signé de 40 bits gros-boutiste, modulo 100 000, sur 5 chiffres (zéros à gauche) → 30 chiffres par côté ; code = les deux côtés triés (ordre lexicographique) mis bout à bout, 60 chiffres. \
Entrées fixes : SHA-256(UTF-8(« shhgone/vecteurs/identite-v1/ » + étiquette)). Hex minuscule ; voir engine/vectors/README.md."
            .into(),
    );
    m.insert("constants".into(), constants());
    m.insert("cles".into(), cles());
    m.insert("certificats".into(), certificats());
    m.insert("refus".into(), refus());
    m.insert("codes".into(), codes());
    Value::Object(m)
}

fn text(v: &Value) -> String {
    let mut s = serde_json::to_string_pretty(v).unwrap();
    s.push('\n');
    s
}

fn s(v: &Value) -> &str {
    v.as_str().expect("chaîne")
}

#[test]
fn vecteurs_identite() {
    let built = build();
    if std::env::var_os("SHH_GEN_IDENTITE").is_some() {
        std::fs::write(FILE, text(&built)).unwrap();
    }
    let raw = std::fs::read_to_string(FILE).expect("engine/vectors/identite-v1.json");
    let v: Value = serde_json::from_str(&raw).expect("JSON de identite-v1.json");
    assert_eq!(
        raw,
        text(&v),
        "identite-v1.json n'est pas sous forme canonique"
    );
    assert_eq!(v, built, "identite-v1.json n'est plus celui du moteur");

    // Rejeu à partir des seules entrées du fichier.
    let c = &v["constants"];
    assert_eq!(
        s(&c["etiquette_certificat"]).as_bytes(),
        ETIQUETTE_CERTIFICAT
    );
    assert_eq!(c["taille_certificat"], 32 + 32 + 4 + 64);
    assert_eq!(c["code_chiffres"], 60);
    for k in v["cles"].as_array().unwrap() {
        let ik = CleIdentite::depuis_graine(&arr(&k["graine"])).ik();
        assert_eq!(hex(&ik), s(&k["ik"]), "{}", k["label"]);
    }
    for k in v["certificats"].as_array().unwrap() {
        let cle = CleIdentite::depuis_graine(&arr(&k["graine"]));
        let appareil: [u8; 32] = arr(&k["appareil"]);
        let jour = k["jour"].as_u64().unwrap() as u32;
        let o = unhex(s(&k["octets"]));
        assert_eq!(
            hex(&certifier(&cle, &appareil, jour).octets()),
            s(&k["octets"])
        );
        // Formule à part : préfixe et signature vérifiée sur l'énoncé écrit à la main.
        assert_eq!(&o[..32], &cle.ik());
        assert_eq!(&o[32..64], &appareil);
        assert_eq!(&o[64..68], &jour.to_be_bytes());
        VerifyingKey::from_bytes(&cle.ik())
            .unwrap()
            .verify_strict(
                &enonce(&cle.ik(), &appareil, jour),
                &ed25519_dalek::Signature::from_bytes(&o[68..].try_into().unwrap()),
            )
            .unwrap();
        let lu = lire_certificat(&o).unwrap();
        assert_eq!(lu.jour(), jour);
    }
    let refus = v["refus"].as_array().unwrap();
    assert!(refus.len() >= 13);
    for k in refus {
        let o = unhex(s(&k["octets"]));
        assert_eq!(
            lire_certificat(&o).unwrap_err().to_string(),
            s(&k["error"]),
            "{}",
            k["label"]
        );
    }
    for k in v["codes"].as_array().unwrap() {
        let (a, b): ([u8; 32], [u8; 32]) = (arr(&k["ik_a"]), arr(&k["ik_b"]));
        assert_eq!(code_securite(&a, &b), s(&k["code"]), "{}", k["label"]);
        let (x, y) = (cote(&a), cote(&b));
        let (p, q) = if x <= y { (x, y) } else { (y, x) };
        assert_eq!(format!("{p}{q}"), s(&k["code"]), "{}", k["label"]);
    }
}
