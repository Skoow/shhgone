//! Règle aux frontières wasm : un état gardé ou un message en clair venu de JavaScript entre par
//! `&Uint8Array`, recopié dans un tampon `Zeroizing`. Reçu en `&[u8]`, wasm-bindgen en ferait une
//! copie rendue à l'allocateur sans être effacée (mesuré le 22 décembre 2026 : 4 318 octets d'un
//! seul tenant de l'état d'un salon encore dans la mémoire du module après `free()`).
//! Limite qui reste : un texte (`&str`, pseudonyme, titre, nom) est copié par wasm-bindgen sans
//! effacement ; JavaScript garde déjà la même chaîne, qu'on ne sait pas effacer non plus.

const SITE: &str = include_str!("../../wasm/src/lib.rs");

/// Paramètres qui peuvent entrer en tranche : identifiants publics.
const PUBLICS: &[&str] = &["h", "cred_id"];

#[test]
fn toute_tranche_recue_est_publique() {
    let mut vus = 0;
    for f in SITE.split("pub fn ").skip(1) {
        let (f, _) = f.split_once('{').expect("corps");
        for p in f.split([',', '(', ')']).map(str::trim) {
            let Some((param, ty)) = p.split_once(": ") else {
                continue;
            };
            if ty.contains("[u8]") || ty.contains("Vec<u8>") {
                vus += 1;
                assert!(PUBLICS.contains(&param), "{p} dans {f}");
            }
        }
    }
    assert!(vus >= 3, "{vus} tranches lues");
}
