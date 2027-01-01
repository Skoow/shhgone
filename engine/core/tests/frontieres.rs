//! Règle aux frontières wasm : un état gardé ou un message en clair venu de JavaScript entre par `&Uint8Array`, recopié
//! dans un tampon `Zeroizing`. Reçu en `&[u8]`, wasm-bindgen libérerait sa copie sans l'effacer. Limite : un texte
//! (`&str` : pseudo, titre, nom) est copié sans effacement, et JavaScript garde de toute façon la même chaîne.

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
