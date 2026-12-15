// Secrets de transport d'une conversation (conception messagerie 2026-12-14 §5 et §7, plan de
// l'étape 2, décisions 3 et 4). Vecteurs communs : engine/vectors/transport-v1.json, PRODUIT PAR
// CE MOTEUR, rejoué par le site, les apps et le serveur (qui recalcule `v` et `boite` à partir du
// jeton d'écriture).
//
// Régénérer (après un changement voulu, relu) :
//   SHH_GEN_TRANSPORT=1 cargo test -p shhdrop-salon --test transport
// Sans la variable, `vecteurs_transport` échoue si le fichier n'est plus exactement celui que
// produit le moteur, puis rejoue chaque cas à partir de ses seules entrées avec une formule écrite
// à part (HKDF et HMAC refaits sur `hmac` directement). Un cas a été calculé par un programme
// indépendant (Python : `hmac`, `hashlib`) et est écrit ici à la main.
use hmac::{Hmac, KeyInit, Mac};
use serde_json::{Map, Value, json};
use sha2::Sha256;
use shhdrop_core::kdf::sha256;
use shhdrop_salon::{boite_de, cles_boite, empreinte_lecteur, jeton_lecture, verif_ecriture};

const FILE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../vectors/transport-v1.json");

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

fn s(v: &Value) -> &str {
    v.as_str().expect("chaîne")
}

/// Entrée fixe : SHA-256(UTF-8(« shhgone/vecteurs/transport-v1/ » + étiquette)).
fn derive(label: &str) -> [u8; 32] {
    sha256(format!("shhgone/vecteurs/transport-v1/{label}").as_bytes())
}

// ------------------------------------------------------------------------- formule à part

fn hmac256(cle: &[u8], msg: &[u8]) -> [u8; 32] {
    let mut m = <Hmac<Sha256> as KeyInit>::new_from_slice(cle).unwrap();
    m.update(msg);
    m.finalize().into_bytes().into()
}

/// HKDF-SHA-256 (RFC 5869), sel vide (32 zéros), 32 octets : un seul bloc.
fn hkdf32(ikm: &[u8], info: &str) -> [u8; 32] {
    let prk = hmac256(&[0; 32], ikm);
    hmac256(&prk, &[info.as_bytes(), &[1]].concat())
}

fn h(prefixe: &str, x: &[u8]) -> [u8; 32] {
    sha256(&[prefixe.as_bytes(), x].concat())
}

// ------------------------------------------------------------------------- propriétés

#[test]
fn boite_auto_certifiee() {
    for label in ["a", "b", "c"] {
        let c = cles_boite(&derive(label));
        assert_eq!(boite_de(c.ecriture()), *c.boite());
        assert_eq!(
            c.boite()[..],
            h("shhgone/v1/boite/id", &verif_ecriture(c.ecriture()))[..16]
        );
    }
}

#[test]
fn cles_distinctes() {
    let c = cles_boite(&derive("a"));
    let v = verif_ecriture(c.ecriture());
    let sorties: [&[u8; 32]; 4] = [c.k_trame(), c.k_point(), c.ecriture(), &v];
    for (i, x) in sorties.iter().enumerate() {
        for y in &sorties[i + 1..] {
            assert_ne!(x, y);
        }
        assert_ne!(x[..16], c.boite()[..]);
    }
    let d = cles_boite(&derive("b"));
    assert_ne!(c.k_trame(), d.k_trame());
    assert_ne!(c.boite(), d.boite());
}

#[test]
fn jeton_lecture_par_feuille() {
    let s_conv = derive("a");
    let (fa, fb) = (derive("feuille/a"), derive("feuille/b"));
    let (ja, jb) = (jeton_lecture(&s_conv, &fa), jeton_lecture(&s_conv, &fb));
    assert_ne!(ja, jb);
    assert_ne!(ja, jeton_lecture(&derive("b"), &fa));
    assert_ne!(empreinte_lecteur(&ja), empreinte_lecteur(&jb));
    assert_ne!(empreinte_lecteur(&ja), ja);
}

/// Calculé par Python (hmac, hashlib), indépendamment de ce dépôt :
/// s_conv = 32 × 0x01, clé de feuille = 32 × 0x02.
#[test]
fn reference_independante() {
    let c = cles_boite(&[1; 32]);
    assert_eq!(hex(c.k_trame()), REF_K_TRAME);
    assert_eq!(hex(c.k_point()), REF_K_POINT);
    assert_eq!(hex(c.ecriture()), REF_ECRITURE);
    assert_eq!(hex(&verif_ecriture(c.ecriture())), REF_V);
    assert_eq!(hex(c.boite()), REF_BOITE);
    let j = jeton_lecture(&[1; 32], &[2; 32]);
    assert_eq!(hex(&j), REF_JETON);
    assert_eq!(hex(&empreinte_lecteur(&j)), REF_LECTEUR);
}

const REF_K_TRAME: &str = "3383b7518e68dde99ef60fd35c0fbfaa0be07bd3eaed008b237732830bf7784a";
const REF_K_POINT: &str = "9bce99f150b0a7aedbbecd86103f7e6d458e238bb936ed493902179abdc10d93";
const REF_ECRITURE: &str = "f8d9ea8fe705335f14960b933f5c1e0712bdbca97e91df5012c9cf121d10db33";
const REF_V: &str = "22910a4480a1d558b818768c80a1550ee7cbbc471702b8852eff0e7e43660607";
const REF_BOITE: &str = "e6387868bbbae5aa3485e055358ccb43";
const REF_JETON: &str = "a16f309aba16a0888bcddb0f7d7cb341c25fd231a08fae7e67769154025dc47d";
const REF_LECTEUR: &str = "81046bf0b1aa87b1d129c8f705ab5f9da8ed5c9473a1918af0f254b78d3423a2";

// ------------------------------------------------------------------------- vecteurs

fn constants() -> Value {
    json!({
        "info_trame": "shhgone/v1/boite/trame",
        "info_point": "shhgone/v1/boite/point",
        "info_ecriture": "shhgone/v1/boite/ecriture",
        "info_lecture": "shhgone/v1/boite/lecture",
        "prefixe_verif": "shhgone/v1/boite/verif",
        "prefixe_boite": "shhgone/v1/boite/id",
        "prefixe_lecteur": "shhgone/v1/boite/lecteur",
    })
}

fn boites() -> Value {
    let cas: [(&str, [u8; 32]); 4] = [
        ("zeros", [0; 32]),
        ("uns", [0xff; 32]),
        ("a", derive("s_conv/a")),
        ("b", derive("s_conv/b")),
    ];
    Value::Array(
        cas.iter()
            .map(|(label, s_conv)| {
                let c = cles_boite(s_conv);
                json!({
                    "label": label,
                    "s_conv": hex(s_conv),
                    "k_trame": hex(c.k_trame()),
                    "k_point": hex(c.k_point()),
                    "ecriture": hex(c.ecriture()),
                    "v": hex(&verif_ecriture(c.ecriture())),
                    "boite": hex(c.boite()),
                })
            })
            .collect(),
    )
}

fn lecteurs() -> Value {
    let s_a = derive("s_conv/a");
    let cas: [(&str, [u8; 32], Vec<u8>); 3] = [
        ("feuille_a", s_a, derive("feuille/a").to_vec()),
        ("feuille_b", s_a, derive("feuille/b").to_vec()),
        (
            "autre_conversation",
            derive("s_conv/b"),
            derive("feuille/a").to_vec(),
        ),
    ];
    Value::Array(
        cas.iter()
            .map(|(label, s_conv, cle)| {
                let j = jeton_lecture(s_conv, cle);
                json!({
                    "label": label,
                    "s_conv": hex(s_conv),
                    "cle_signature": hex(cle),
                    "jeton": hex(&j),
                    "empreinte": hex(&empreinte_lecteur(&j)),
                })
            })
            .collect(),
    )
}

fn build() -> Value {
    let mut m = Map::new();
    m.insert(
        "about".into(),
        "Secrets de transport d'une conversation Shhgone (conception 2026-12-14-messagerie-design.md §5 et §7 ; plan de l'étape 2, décisions 3 et 4), produit par le moteur Rust (engine/salon/tests/transport.rs, SHH_GEN_TRANSPORT=1). \
S_conv (32 octets) = exportateur MLS « shhgone/v1/s-conv » de l'époque 1. HKDF-SHA-256 sans sel, 32 octets : k_trame = HKDF(S_conv, « shhgone/v1/boite/trame »), k_point = HKDF(S_conv, « shhgone/v1/boite/point »), ecriture = HKDF(S_conv, « shhgone/v1/boite/ecriture »). \
v = SHA-256(« shhgone/v1/boite/verif » ‖ ecriture) ; boite = SHA-256(« shhgone/v1/boite/id » ‖ v)[0..16] : le serveur recalcule v et boite à partir du seul jeton d'écriture. \
Lecteur : jeton = HMAC-SHA-256(clé = HKDF(S_conv, « shhgone/v1/boite/lecture »), message = clé de signature de la feuille MLS) ; empreinte gardée par le serveur = SHA-256(« shhgone/v1/boite/lecteur » ‖ jeton). \
Le serveur ne reçoit que ecriture et les jetons de lecture, jamais S_conv, k_trame ni k_point. \
Entrées fixes : SHA-256(UTF-8(« shhgone/vecteurs/transport-v1/ » + étiquette)). Hex minuscule ; voir engine/vectors/README.md."
            .into(),
    );
    m.insert("constants".into(), constants());
    m.insert("boites".into(), boites());
    m.insert("lecteurs".into(), lecteurs());
    Value::Object(m)
}

fn text(v: &Value) -> String {
    let mut s = serde_json::to_string_pretty(v).unwrap();
    s.push('\n');
    s
}

#[test]
fn vecteurs_transport() {
    let built = build();
    if std::env::var_os("SHH_GEN_TRANSPORT").is_some() {
        std::fs::write(FILE, text(&built)).unwrap();
    }
    let raw = std::fs::read_to_string(FILE).expect("engine/vectors/transport-v1.json");
    let v: Value = serde_json::from_str(&raw).expect("JSON de transport-v1.json");
    assert_eq!(
        raw,
        text(&v),
        "transport-v1.json n'est pas sous forme canonique"
    );
    assert_eq!(v, built, "transport-v1.json n'est plus celui du moteur");

    // Rejeu à partir des seules entrées du fichier, par la formule écrite à part.
    let c = &v["constants"];
    for b in v["boites"].as_array().unwrap() {
        let s_conv: [u8; 32] = arr(&b["s_conv"]);
        let label = &b["label"];
        assert_eq!(
            hex(&hkdf32(&s_conv, s(&c["info_trame"]))),
            s(&b["k_trame"]),
            "{label}"
        );
        assert_eq!(
            hex(&hkdf32(&s_conv, s(&c["info_point"]))),
            s(&b["k_point"]),
            "{label}"
        );
        let ecriture = hkdf32(&s_conv, s(&c["info_ecriture"]));
        assert_eq!(hex(&ecriture), s(&b["ecriture"]), "{label}");
        let vv = h(s(&c["prefixe_verif"]), &ecriture);
        assert_eq!(hex(&vv), s(&b["v"]), "{label}");
        assert_eq!(
            hex(&h(s(&c["prefixe_boite"]), &vv)[..16]),
            s(&b["boite"]),
            "{label}"
        );
        // Ce que le serveur recalcule, à partir du seul jeton d'écriture.
        let e: [u8; 32] = arr(&b["ecriture"]);
        assert_eq!(hex(&verif_ecriture(&e)), s(&b["v"]), "{label}");
        assert_eq!(hex(&boite_de(&e)), s(&b["boite"]), "{label}");
    }
    for l in v["lecteurs"].as_array().unwrap() {
        let s_conv: [u8; 32] = arr(&l["s_conv"]);
        let cle = unhex(s(&l["cle_signature"]));
        let j = hmac256(&hkdf32(&s_conv, s(&c["info_lecture"])), &cle);
        assert_eq!(hex(&j), s(&l["jeton"]), "{}", l["label"]);
        assert_eq!(
            hex(&h(s(&c["prefixe_lecteur"]), &j)),
            s(&l["empreinte"]),
            "{}",
            l["label"]
        );
        assert_eq!(
            hex(&empreinte_lecteur(&j)),
            s(&l["empreinte"]),
            "{}",
            l["label"]
        );
    }
}
