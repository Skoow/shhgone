//! Banc seulement (`app/outils/banc_test.dart`) : remplit de messages ce que garde un faux téléphone.
//!
//! Entrée : une ligne JSON `{"cle", "ami", "deja", "fils": [["ik", combien]…]}`, puis un enregistrement par ligne (nom, espace,
//! octets en base64url). Sortie : les enregistrements à ajouter, copies du premier message reçu de l'ami.
#![allow(dead_code)]
#[path = "../src/coffret.rs"]
mod coffret;
mod trame {
    pub type Secret = zeroize::Zeroizing<Vec<u8>>;
}

use serde_json::{Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use std::io::{BufRead, Write};

const MOTS: [&str; 8] = [
    "demain", "on", "se", "retrouve", "devant", "la", "gare", "vers",
];

fn main() {
    let mut entree = std::io::stdin().lock().lines();
    let q: Value = serde_json::from_str(&entree.next().unwrap().unwrap()).unwrap();
    let cle: [u8; 32] = unb64u(q["cle"].as_str().unwrap())
        .unwrap()
        .try_into()
        .unwrap();
    let c = coffret::Coffret::nouveau(&cle);
    let ami = q["ami"].as_str().unwrap();
    let modele = entree.find_map(|l| {
        let l = l.unwrap();
        let (range, o) = l.split_once(' ')?;
        let (nom, o) = c.ouvrir(range, &unb64u(o).ok()?)?;
        let v: Value = serde_json::from_slice(&o).ok()?;
        (nom.starts_with(&format!("f/{ami}/")) && v["etat"] == "recu").then_some(v)
    });
    let modele = modele.expect("un message reçu");
    let mut sortie = std::io::BufWriter::new(std::io::stdout().lock());
    let deja = q["deja"].as_u64().unwrap();
    let mut id = deja;
    for f in q["fils"].as_array().unwrap() {
        let (ik, combien) = (f[0].as_str().unwrap(), f[1].as_u64().unwrap());
        for n in 0..combien {
            id += 1;
            let mut v = modele.clone();
            v["id"] = json!(format!("{id:032x}"));
            v["non_lu"] = json!(false);
            let mots: Vec<_> = (0..4 + id % 20)
                .map(|i| MOTS[(i * id % 8) as usize])
                .collect();
            v["corps"]["x"] = json!(format!("{} {id}", mots.join(" ")));
            if ik != ami {
                v["auteur"] = json!(ami);
            }
            // Après les vraies lignes, qui portent les premiers numéros.
            let nom = format!("f/{ik}/{}", 1000 + deja + n);
            let o = c.sceller(&nom, v.to_string().as_bytes()).unwrap();
            writeln!(sortie, "{} {}", c.range(&nom), b64u(&o)).unwrap();
        }
    }
}
