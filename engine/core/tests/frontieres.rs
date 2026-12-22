//! Règle aux frontières wasm : un état gardé ou un message en clair venu de JavaScript entre par
//! `&Uint8Array`, recopié dans un tampon `Zeroizing`. Reçu en `&[u8]`, wasm-bindgen en ferait une
//! copie rendue à l'allocateur sans être effacée (mesuré le 22 décembre 2026 : 4 318 octets d'un
//! seul tenant de l'état d'un salon encore dans la mémoire du module après `free()`).

const SALON: &str = include_str!("../../salon-wasm/src/lib.rs");
const JETONS: &str = include_str!("../../jetons-wasm/src/lib.rs");

/// Type du paramètre `param` de la première fonction `f` de `source` après `dans`.
fn type_de<'a>(source: &'a str, dans: &str, f: &str, param: &str) -> &'a str {
    let (_, source) = source.split_once(dans).expect(dans);
    let (_, signature) = source.split_once(&format!("pub fn {f}(")).expect(f);
    let (signature, _) = signature.split_once('{').expect(f);
    signature
        .split([',', ')'])
        .find_map(|p| p.trim().strip_prefix(param)?.strip_prefix(": "))
        .unwrap_or_else(|| panic!("{f} : {param}"))
}

#[test]
fn etats_et_clairs_jamais_en_tranche() {
    for (source, dans, f, param) in [
        (JETONS, "", "jeton_finaliser", "etat"),
        (SALON, "", "sceller", "charge"),
        (SALON, "impl JsSalon", "importer", "etat"),
        (SALON, "impl JsIdentiteCompte", "importer", "etat"),
        (SALON, "impl JsConversation", "importer", "etat"),
        (SALON, "impl JsConversation", "envoyer", "donnees"),
    ] {
        assert_eq!(type_de(source, dans, f, param), "&Uint8Array", "{dans} {f}");
    }
}
