//! Règle aux frontières wasm : un état gardé ou un message en clair venu de JavaScript entre par
//! `&Uint8Array`, recopié dans un tampon `Zeroizing`. Reçu en `&[u8]`, wasm-bindgen en ferait une
//! copie rendue à l'allocateur sans être effacée (mesuré le 22 décembre 2026 : 4 318 octets d'un
//! seul tenant de l'état d'un salon encore dans la mémoire du module après `free()`).
//! Limite qui reste : un texte (`&str`, pseudonyme, titre, nom) est copié par wasm-bindgen sans
//! effacement ; JavaScript garde déjà la même chaîne, qu'on ne sait pas effacer non plus.

const SALON: &str = include_str!("../../salon-wasm/src/lib.rs");
const PARTAGE: &str = include_str!("../../wasm/src/lib.rs");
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
        (SALON, "", "trousseau_tourner", "etat"),
        (SALON, "", "trousseau_tourner", "alea"),
        (SALON, "", "cle_demandes_courante", "etat"),
        (SALON, "", "ouvrir_demande", "etat"),
    ] {
        assert_eq!(type_de(source, dans, f, param), "&Uint8Array", "{dans} {f}");
    }
}

/// Paramètres qui peuvent entrer en tranche : chiffrés, clés publiques, signatures, identifiants.
const PUBLICS: &[&str] = &[
    // Salon et conversation.
    "trame",
    "cle",
    "blob",
    "colis",
    "key_package",
    "corps",
    "appareil",
    "o",
    "ik",
    "ik_a",
    "ik_b",
    "ik_autre",
    "ik_attendue",
    "cle_demandes",
    "sig",
    "cle_b",
    "cert_b",
    "boite",
    "boite_b",
    "cle_serveur",
    "preuve",
    "spki",
    "mls",
    "kp",
    "welcome",
    "point",
    // Carnet d'une description déjà ouverte : pseudonymes et couleurs signés, que l'écran affiche.
    "c",
    // Partages et jetons.
    "salt",
    "h",
    "cred_id",
    "engagement",
    "id",
    "header",
    "e",
    "seg0",
    "reponse",
    // `b64u` : essais de parité seulement ; le site encode lui-même (web/src/engine/pure.ts).
    "b",
];

#[test]
fn toute_tranche_recue_est_publique() {
    for (nom, source, attendus) in [
        ("salon", SALON, 40),
        ("partage", PARTAGE, 12),
        ("jetons", JETONS, 3),
    ] {
        let mut vus = 0;
        for f in source.split("pub fn ").skip(1) {
            let (f, _) = f.split_once('{').expect("corps");
            for p in f.split([',', '(', ')']).map(str::trim) {
                let Some((param, ty)) = p.split_once(": ") else {
                    continue;
                };
                if ty.contains("[u8]") || ty.contains("Vec<u8>") {
                    vus += 1;
                    assert!(PUBLICS.contains(&param), "{nom} : {p} dans {f}");
                }
            }
        }
        assert!(vus >= attendus, "{nom} : {vus} tranches lues");
    }
}
