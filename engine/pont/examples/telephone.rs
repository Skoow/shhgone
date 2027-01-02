//! Essais seulement : ce que le système d'un téléphone fait pour l'app, puce et passkeys, en mémoire.
//! L'essai de l'hôte Dart (`app/test/hote/`) lance un processus par téléphone.
//!
//! Argument : l'origine des passkeys. Une question JSON par ligne (`puce`, `signer`, `creer`, `obtenir`),
//! une réponse base64url par ligne, vide si rien ne convient.
use p256::ecdsa::signature::Signer;
use p256::ecdsa::{Signature, SigningKey};
use serde_json::{Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::kdf::sha256;
use std::collections::BTreeMap;
use std::io::{BufRead, Write};

fn alea() -> [u8; 32] {
    let mut b = [0; 32];
    getrandom::fill(&mut b).unwrap();
    b
}

fn cle() -> SigningKey {
    SigningKey::from_slice(&alea()).unwrap()
}

fn publique(c: &SigningKey) -> Vec<u8> {
    c.verifying_key().to_sec1_point(false).as_bytes().to_vec()
}

fn signer(c: &SigningKey, o: &[u8]) -> Vec<u8> {
    let s: Signature = c.sign(o);
    s.to_der().as_bytes().to_vec()
}

struct Passkey {
    id: [u8; 32],
    cle: SigningKey,
    /// Sa sortie PRF : le moteur n'a qu'une entrée.
    prf: [u8; 32],
    h: Value,
}

/// Présente, vérifiée, sauvegardable et sauvegardée.
const DRAPEAUX: u8 = 0x01 | 0x04 | 0x08 | 0x10;

impl Passkey {
    fn reponse(&self, mut r: Value, client: &[u8], resultats: Value) -> Vec<u8> {
        r["clientDataJSON"] = json!(b64u(client));
        let v = json!({ "id": b64u(&self.id), "rawId": b64u(&self.id), "type": "public-key",
            "authenticatorAttachment": "platform", "response": r, "clientExtensionResults": resultats });
        v.to_string().into_bytes()
    }

    fn creer(options: &Value) -> Self {
        Self {
            id: alea(),
            cle: cle(),
            prf: alea(),
            h: options["user"]["id"].clone(),
        }
    }

    fn attestation(&self, options: &Value, client: &[u8]) -> Vec<u8> {
        let p = publique(&self.cle);
        // {1: 2, 3: -7, -1: 1, -2: x, -3: y}
        let mut cose = vec![0xA5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 32];
        cose.extend_from_slice(&p[1..33]);
        cose.extend_from_slice(&[0x22, 0x58, 32]);
        cose.extend_from_slice(&p[33..]);
        let rp = sha256(options["rp"]["id"].as_str().unwrap().as_bytes());
        let drapeaux = [DRAPEAUX | 0x40, 0, 0, 0, 0];
        let donnees = [&rp[..], &drapeaux, &[0; 16], &[0, 32], &self.id, &cose].concat();
        // {"fmt": "none", "attStmt": {}, "authData": …}
        let mut att = b"\xA3\x63fmt\x64none\x67attStmt\xA0\x68authData\x59".to_vec();
        att.extend_from_slice(&(donnees.len() as u16).to_be_bytes());
        att.extend_from_slice(&donnees);
        let r = json!({ "attestationObject": b64u(&att), "transports": ["internal", "hybrid"] });
        // Comme un iPhone : la sortie PRF vient avec un geste, pas avec la création.
        let prf = json!({ "credProps": { "rk": true }, "prf": { "enabled": true } });
        self.reponse(r, client, prf)
    }

    fn geste(&self, options: &Value, client: &[u8]) -> Vec<u8> {
        let rp = sha256(options["rpId"].as_str().unwrap().as_bytes());
        let donnees = [&rp[..], &[DRAPEAUX, 0, 0, 0, 0]].concat();
        let s = signer(&self.cle, &[&donnees[..], &sha256(client)].concat());
        let r = json!({ "authenticatorData": b64u(&donnees), "signature": b64u(&s), "userHandle": self.h });
        let prf = json!({ "prf": { "results": { "first": b64u(&self.prf) } } });
        self.reponse(r, client, prf)
    }

    fn convient(&self, options: &Value) -> bool {
        let l = options["allowCredentials"].as_array();
        l.is_none_or(|l| l.is_empty() || l.iter().any(|x| x["id"] == b64u(&self.id)))
    }
}

fn main() {
    let origine = std::env::args().nth(1).expect("origine");
    let (mut puces, mut l) = (BTreeMap::new(), Vec::<Passkey>::new());
    for ligne in std::io::stdin().lock().lines() {
        let q: Value = serde_json::from_str(&ligne.unwrap()).unwrap();
        let o: Value = serde_json::from_str(q["o"].as_str().unwrap_or("null")).unwrap_or_default();
        let client = |sorte: &str| {
            let v = json!({ "type": sorte, "challenge": o["challenge"], "origin": origine,
                "crossOrigin": false });
            v.to_string().into_bytes()
        };
        let nom = q["cle"].as_str().unwrap_or_default().to_owned();
        let r = match q["q"].as_str().unwrap() {
            "puce" => publique(puces.entry(nom).or_insert_with(cle)),
            "signer" => {
                let puce = puces.entry(nom).or_insert_with(cle);
                signer(puce, &unb64u(q["o"].as_str().unwrap()).unwrap())
            }
            "oublier" => {
                puces.remove(&nom);
                Vec::new()
            }
            "creer" => {
                l.push(Passkey::creer(&o));
                l[l.len() - 1].attestation(&o, &client("webauthn.create"))
            }
            _ => {
                let p = l.iter().rev().find(|p| p.convient(&o));
                p.map_or(Vec::new(), |p| p.geste(&o, &client("webauthn.get")))
            }
        };
        let mut s = std::io::stdout().lock();
        writeln!(s, "{}", b64u(&r)).unwrap();
        s.flush().unwrap();
    }
}
