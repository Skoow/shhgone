//! Rejoue `engine/vectors/primitives-v1.json` : base64url, HKDF, SHA-256 et Argon2id.
mod support;

use serde_json::Value;
use shhdrop_core::Error;
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::kdf::{argon2id, hkdf, sha256};
use support::unhex;

fn vectors() -> Value {
    serde_json::from_str(include_str!("../../vectors/primitives-v1.json")).unwrap()
}

/// Compare un résultat au cas : `result` attendu, ou `error` (message exact).
fn check<T: PartialEq + std::fmt::Debug>(
    case: &Value,
    got: Result<T, Error>,
    want: impl Fn(&Value) -> T,
) {
    match (&case["error"], got) {
        (Value::String(e), Err(g)) => assert_eq!(g.to_string(), *e, "{case}"),
        (Value::String(e), Ok(g)) => panic!("{case} : attendu l'erreur {e}, obtenu {g:?}"),
        (_, Ok(g)) => assert_eq!(g, want(&case["result"]), "{case}"),
        (_, Err(g)) => panic!("{case} : erreur inattendue {g}"),
    }
}

#[test]
fn encoding() {
    let v = vectors();
    let b = v["encoding"]["b64u"].as_array().unwrap();
    assert!(!b.is_empty());
    for c in b {
        let bytes = unhex(c["bytes"].as_str().unwrap());
        assert_eq!(b64u(&bytes), c["b64u"].as_str().unwrap(), "{c}");
    }
    let u = v["encoding"]["unb64u"].as_array().unwrap();
    assert!(!u.is_empty());
    for c in u {
        let got = unb64u(c["input"].as_str().unwrap());
        check(c, got, |_| unhex(c["bytes"].as_str().unwrap()));
    }
}

#[test]
fn hkdf_cases() {
    let v = vectors();
    let cases = v["hkdf"].as_array().unwrap();
    assert!(!cases.is_empty());
    for c in cases {
        let ikm = unhex(c["ikm"].as_str().unwrap());
        let info = c["info"].as_str().unwrap();
        // Longueur fixée à la compilation : une branche par longueur des vecteurs.
        let okm = match c["len"].as_u64().unwrap() {
            16 => hkdf::<16>(&ikm, info).to_vec(),
            32 => hkdf::<32>(&ikm, info).to_vec(),
            42 => hkdf::<42>(&ikm, info).to_vec(),
            n => panic!("longueur HKDF absente du test : {n}"),
        };
        assert_eq!(okm, unhex(c["okm"].as_str().unwrap()), "{c}");
    }
}

#[test]
fn sha256_cases() {
    let v = vectors();
    let cases = v["sha256"].as_array().unwrap();
    assert!(!cases.is_empty());
    for c in cases {
        let d = sha256(&unhex(c["input"].as_str().unwrap()));
        assert_eq!(d.to_vec(), unhex(c["digest"].as_str().unwrap()), "{c}");
    }
}

#[test]
fn argon2id_cases() {
    let v = vectors();
    let cases = v["argon2id"].as_array().unwrap();
    assert_eq!(cases.len(), 2);
    for c in cases {
        let sel = hexf(c, "salt").try_into().unwrap();
        let k = argon2id(&hexf(c, "password_utf8"), &sel).unwrap();
        assert_eq!(k.to_vec(), hexf(c, "key"), "{c}");
    }
}

fn hexf(c: &Value, f: &str) -> Vec<u8> {
    unhex(
        c[f].as_str()
            .unwrap_or_else(|| panic!("champ {f} absent : {c}")),
    )
}
