// Demande de contact scellée et invitation QR (conception messagerie 2026-12-14 §6). Vecteurs
// communs : engine/vectors/demande-v1.json, PRODUIT PAR CE MOTEUR, rejoué par le site et les apps.
//
// Régénérer (après un changement voulu, relu) :
//   SHH_GEN_DEMANDE=1 cargo test -p shhdrop-salon --test demande
// Le scellement HPKE tire son aléa d'encapsulation dans le fournisseur (aucun aléa injectable sans
// la feature de test de hpke-rs, jamais activée) : les demandes scellées (`ouvertures`) sont
// tirées une fois à la génération, puis gardées. Sans la variable, `vecteurs_demande` refait tout
// le reste (clés, QR, messages, refus) et reprend les demandes scellées du fichier : il échoue si
// le fichier n'est plus exactement celui que produit le moteur, puis ouvre chaque demande scellée
// et vérifie son contenu et son empreinte (SHA-256 recalculé à part).
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::kdf::{hkdf, sha256};
use shhdrop_salon::{
    CleIdentite, Demande, ETIQUETTE_DEMANDES, INFO_DEMANDE, MESSAGE_DEMANDE_MAX, PREFIXE_QR,
    TAILLE_CLE_DEMANDES, TAILLE_DEMANDE, cle_demandes_publique, invitation_qr, lire_invitation_qr,
    message_demande, ouvrir_demande, sceller_demande,
};

const FILE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../vectors/demande-v1.json");

/// Clair : 16 384 − 1 120 (enc X-Wing) − 16 (étiquette AES-256-GCM).
const TAILLE_CLAIR: usize = 15_248;
/// Octets fixes du clair : version (1) ‖ ik (32) ‖ trois longueurs u16.
const EN_TETE_CLAIR: usize = 39;

// ------------------------------------------------------------------------- outils

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex(s: &str) -> Vec<u8> {
    assert!(s.len().is_multiple_of(2), "hex de longueur impaire");
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).expect("hex"))
        .collect()
}

fn arr<const N: usize>(v: &Value) -> [u8; N] {
    unhex(s(v)).try_into().expect("taille")
}

fn s(v: &Value) -> &str {
    v.as_str().expect("chaîne")
}

/// Entrée fixe : SHA-256(UTF-8(« shhgone/vecteurs/demande-v1/ » + étiquette)).
fn derive(label: &str) -> [u8; 32] {
    sha256(format!("shhgone/vecteurs/demande-v1/{label}").as_bytes())
}

/// Octets fixes de longueur `n` : `derive(label)` répété, le dernier tronqué.
fn octets(label: &str, n: usize) -> Vec<u8> {
    derive(label).iter().copied().cycle().take(n).collect()
}

fn cle(label: &str) -> CleIdentite {
    CleIdentite::depuis_graine(&derive(label))
}

fn err(e: shhdrop_salon::Error) -> Value {
    json!({ "error": e.to_string() })
}

// ------------------------------------------------------------------------- sections

fn constants() -> Value {
    json!({
        "etiquette_demandes": ETIQUETTE_DEMANDES,
        "info_demande": String::from_utf8(INFO_DEMANDE.to_vec()).unwrap(),
        "message_max_graphemes": MESSAGE_DEMANDE_MAX,
        "message_max_octets": 3500,
        "prefixe_qr": PREFIXE_QR,
        "suite": "0x004e",
        "taille_clair": TAILLE_CLAIR,
        "taille_cle_demandes": TAILLE_CLE_DEMANDES,
        "taille_demande": TAILLE_DEMANDE,
        "taille_enc": 1120,
        "taille_qr_octets": 32 + TAILLE_CLE_DEMANDES + 16,
        "version_clair": 1,
    })
}

fn cles() -> Value {
    Value::Array(
        ["graine/a", "graine/b"]
            .iter()
            .map(|label| {
                let graine = derive(label);
                let c = CleIdentite::depuis_graine(&graine);
                json!({
                    "label": label,
                    "graine": hex(&graine),
                    "ik": hex(&c.ik()),
                    "ikm": hex(&*hkdf::<32>(&graine, ETIQUETTE_DEMANDES)),
                    "cle_demandes": hex(&cle_demandes_publique(&c).unwrap()),
                })
            })
            .collect(),
    )
}

fn messages() -> Value {
    let cas: Vec<(&str, String)> = vec![
        ("vide", String::new()),
        ("simple", "Salut, c'est Chloé 👋".into()),
        (
            "rogne_et_nettoye",
            "  \u{0001}sa\u{202E}lut\u{E0041}\t ".into(),
        ),
        ("nfc", "e\u{0301}te\u{0301}".into()),
        ("heure_point", "à 10:30. ok".into()),
        ("max_200", "a".repeat(200)),
        ("max_200_emoji", "👋🏽".repeat(200)),
        ("trop_long_201", "a".repeat(201)),
        ("trop_long_201_emoji", "👋🏽".repeat(201)),
        ("trop_d_octets", "👨\u{200D}👩\u{200D}👧".repeat(200)),
        ("blancs", "   ".into()),
        ("saut_de_ligne", "a\nb".into()),
        ("crlf", "a\r\nb".into()),
        ("lien_https", "va sur https://exemple.fr".into()),
        ("lien_majuscules", "HTTP://X".into()),
        ("lien_www", "www.exemple.fr".into()),
        ("lien_www_majuscules", "WWW.exemple.fr".into()),
        ("lien_pleine_chasse", "ｗｗｗ．exemple．fr".into()),
        ("lien_invisible", "a\u{200B}://b".into()),
    ];
    Value::Array(
        cas.into_iter()
            .map(|(label, entree)| {
                let mut o = Map::new();
                o.insert("label".into(), label.into());
                o.insert("in_hex".into(), hex(entree.as_bytes()).into());
                match message_demande(&entree) {
                    Ok(m) => o.insert("out_hex".into(), hex(m.as_bytes()).into()),
                    Err(e) => o.insert("error".into(), e.to_string().into()),
                };
                Value::Object(o)
            })
            .collect(),
    )
}

fn demande_json(d: &Demande) -> Value {
    json!({
        "ik": hex(&d.ik),
        "entree_signee": hex(&d.entree_signee),
        "welcome": hex(&d.welcome),
        "message_hex": hex(d.message.as_bytes()),
    })
}

fn demande_de(v: &Value) -> Demande {
    Demande {
        ik: arr(&v["ik"]),
        entree_signee: unhex(s(&v["entree_signee"])),
        welcome: unhex(s(&v["welcome"])),
        message: String::from_utf8(unhex(s(&v["message_hex"]))).unwrap(),
    }
}

/// Demandes à sceller (pour la clé de demandes de « graine/b ») : contenu → contenu ouvert.
fn demandes() -> Vec<(&'static str, Demande)> {
    let ik_a = cle("graine/a").ik();
    let simple = Demande {
        ik: ik_a,
        entree_signee: octets("entree/a", 180),
        welcome: octets("welcome/a", 3_000),
        message: "Salut, c'est Chloé 👋".into(),
    };
    let sans = Demande {
        ik: ik_a,
        entree_signee: vec![],
        welcome: octets("welcome/b", 1),
        message: String::new(),
    };
    // Clair rempli à l'octet près : 200 « é » (400 octets), Welcome du reste.
    let message = "é".repeat(200);
    let pleine = Demande {
        ik: ik_a,
        entree_signee: octets("entree/c", 300),
        welcome: octets(
            "welcome/c",
            TAILLE_CLAIR - EN_TETE_CLAIR - 300 - message.len(),
        ),
        message,
    };
    vec![
        ("simple", simple),
        ("sans_message_ni_entree", sans),
        ("pleine", pleine),
    ]
}

/// Demandes scellées : reprises du fichier (`ancien`) si présentes, sinon scellées maintenant.
fn ouvertures(ancien: Option<&Value>) -> Value {
    let pk_b = cle_demandes_publique(&cle("graine/b")).unwrap();
    Value::Array(
        demandes()
            .into_iter()
            .map(|(label, d)| {
                let garde = ancien
                    .and_then(|a| a["ouvertures"].as_array())
                    .and_then(|l| l.iter().find(|o| o["label"] == label))
                    .map(|o| s(&o["blob_b64u"]).to_owned());
                let blob = match garde {
                    Some(b) => unb64u(&b).unwrap(),
                    None => sceller_demande(&d, &pk_b).unwrap().to_vec(),
                };
                json!({
                    "label": label,
                    "graine": hex(&derive("graine/b")),
                    "demande": demande_json(&d),
                    "blob_b64u": b64u(&blob),
                    "empreinte": hex(&Sha256::digest(&blob)),
                })
            })
            .collect(),
    )
}

/// Ouverture refusée (`demande_invalide`) : demande scellée n° `ouverture`, un octet changé
/// (`xor_octet` : indice, XOR 0x01), ou tronquée / allongée de zéros (`longueur`), ou ouverte avec
/// une autre graine.
fn refus_ouverture() -> Value {
    let b = hex(&derive("graine/b"));
    let a = hex(&derive("graine/a"));
    let mut v = vec![json!({"label": "autre_compte", "ouverture": 0, "graine": a})];
    for (label, i) in [
        ("enc_premier", 0),
        ("enc_dernier", 1119),
        ("chiffre_premier", 1120),
        ("chiffre_milieu", 8192),
        ("etiquette_dernier", TAILLE_DEMANDE - 1),
    ] {
        v.push(json!({"label": label, "ouverture": 0, "graine": b, "xor_octet": i}));
    }
    for (label, n) in [
        ("vide", 0),
        ("court", TAILLE_DEMANDE - 1),
        ("long", TAILLE_DEMANDE + 1),
    ] {
        v.push(json!({"label": label, "ouverture": 0, "graine": b, "longueur": n}));
    }
    for c in &mut v {
        c["error"] = "demande_invalide".into();
    }
    Value::Array(v)
}

/// Scellement refusé avant tout chiffrement (donc déterministe).
fn refus_scellement() -> Value {
    let pk_b = cle_demandes_publique(&cle("graine/b")).unwrap();
    let (_, base) = demandes().remove(0);
    let mut cas: Vec<(&str, Demande, Vec<u8>)> = Vec::new();
    let (_, mut pleine) = demandes().remove(2);
    pleine.welcome.push(0x00);
    cas.push(("un_octet_de_trop", pleine, pk_b.clone()));
    cas.push((
        "welcome_vide",
        Demande {
            welcome: vec![],
            ..base.clone()
        },
        pk_b.clone(),
    ));
    cas.push((
        "message_trop_long",
        Demande {
            message: "a".repeat(201),
            ..base.clone()
        },
        pk_b.clone(),
    ));
    cas.push((
        "message_lien",
        Demande {
            message: "www.exemple.fr".into(),
            ..base.clone()
        },
        pk_b.clone(),
    ));
    cas.push(("cle_courte", base.clone(), pk_b[1..].to_vec()));
    cas.push(("cle_longue", base, [&pk_b[..], &[0]].concat()));
    Value::Array(
        cas.into_iter()
            .map(|(label, d, pk)| {
                json!({
                    "label": label,
                    "demande": demande_json(&d),
                    "cle_demandes": hex(&pk),
                    "error": sceller_demande(&d, &pk).unwrap_err().to_string(),
                })
            })
            .collect(),
    )
}

fn qr() -> Value {
    Value::Array(
        [("a", "secret/a"), ("b", "secret/b")]
            .iter()
            .map(|(g, sec)| {
                let graine = derive(&format!("graine/{g}"));
                let secret: [u8; 16] = derive(sec)[..16].try_into().unwrap();
                json!({
                    "label": g,
                    "graine": hex(&graine),
                    "secret": hex(&secret),
                    "qr": invitation_qr(&CleIdentite::depuis_graine(&graine), &secret).unwrap(),
                })
            })
            .collect(),
    )
}

fn refus_qr() -> Value {
    let c = cle("graine/a");
    let qr = invitation_qr(&c, &[0x5A; 16]).unwrap();
    let corps = &qr[PREFIXE_QR.len()..];
    let o = unb64u(corps).unwrap();
    // `ik` hors de la courbe, sans longue suite de zéros (règle anti-détecteur de secrets) : la
    // première valeur de SHA-256(« …/hors_courbe/n ») que la décompression refuse.
    let mut hors_courbe = o.clone();
    let y = (0..)
        .map(|n| derive(&format!("hors_courbe/{n}")))
        .find(|y| ed25519_dalek::VerifyingKey::from_bytes(y).is_err())
        .unwrap();
    hors_courbe[..32].copy_from_slice(&y);
    // Dernier caractère à bits de bourrage non nuls (1 264 octets : 2 bits de bourrage).
    let mut bits = corps.to_owned();
    let dernier = bits.pop().unwrap();
    let alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let i = alphabet.find(dernier).unwrap();
    bits.push(alphabet.as_bytes()[i | 1] as char);
    let cas: Vec<(&str, String)> = vec![
        ("vide", String::new()),
        ("prefixe_seul", PREFIXE_QR.into()),
        ("sans_prefixe", corps.into()),
        ("prefixe_majuscules", format!("SHG1:{corps}")),
        ("autre_version", format!("shg2:{corps}")),
        ("espace_devant", format!(" {qr}")),
        ("saut_de_ligne", format!("{qr}\n")),
        ("bourrage", format!("{qr}=")),
        ("base64_standard", format!("{qr}+")),
        ("bits_de_bourrage", format!("shg1:{bits}")),
        ("court", format!("shg1:{}", b64u(&o[1..]))),
        ("long", format!("shg1:{}", b64u(&[&o[..], &[0]].concat()))),
        ("ik_hors_courbe", format!("shg1:{}", b64u(&hors_courbe))),
    ];
    Value::Array(
        cas.into_iter()
            .map(|(label, q)| {
                assert!(lire_invitation_qr(&q).is_err(), "{label}");
                json!({
                    "label": label,
                    "qr": q,
                    "error": lire_invitation_qr(&q).unwrap_err().to_string(),
                })
            })
            .collect(),
    )
}

fn build(ancien: Option<&Value>) -> Value {
    let mut m = Map::new();
    m.insert(
        "about".into(),
        "Demande de contact scellée et invitation QR Shhgone (conception 2026-12-14-messagerie-design.md §6), produit par le moteur Rust (engine/salon/tests/demande.rs, SHH_GEN_DEMANDE=1). \
Clé de demandes : ikm = HKDF-SHA-256(sel vide, graine d'identité, info « shhgone/v1/demandes », 32 octets), puis DeriveKeyPair(ikm) du KEM X-Wing de la suite MLS 0x004E (hpke-rs 0.7.0 : SHAKE256(ikm, 32) = graine X-Wing) ; clé publique 1 216 octets. \
Demande scellée (16 384 octets) : enc (1 120) ‖ chiffré (15 264), HPKE RFC 9180 mode base, KEM X-Wing, KDF HKDF-SHA-384, AEAD AES-256-GCM, info « shhgone/v1/demande/scellee », AAD vide. \
Clair (15 248 octets) : version (1, = 0x01) ‖ ik (32) ‖ u16 gros-boutiste + entrée signée ‖ u16 + Welcome ‖ u16 + message UTF-8 ‖ zéros. Lecture stricte (version, longueurs, zéros, Welcome non vide, message déjà conforme), sinon « demande_invalide ». \
Empreinte = SHA-256(16 384 octets scellés). \
Message : vide (aucun) ou règle du texte du salon (preparer_texte : NFC, contrôles sauf \\n, inversions de sens et étiquettes retirés, NFC, blancs rognés, 3 500 octets au plus), puis « texte_invalide » s'il reste un contrôle (\\n), « lien_interdit » si la forme NFKC en minuscules contient « :// » ou « www. », « texte_trop_long » au-delà de 200 graphèmes (UAX #29). \
Invitation QR : « shg1: » ‖ base64url sans bourrage (strict) de ik (32) ‖ clé de demandes (1 216) ‖ secret (16) ; lecture : préfixe exact, 1 264 octets pile, ik point de la courbe, sinon « invitation_invalide ». \
Aléa HPKE non injectable : les demandes scellées (ouvertures) sont tirées une fois puis gardées ; le reste est refait à l'identique. Entrées fixes : SHA-256(UTF-8(« shhgone/vecteurs/demande-v1/ » + étiquette)), répété pour les octets plus longs. Hex minuscule ; voir engine/vectors/README.md."
            .into(),
    );
    m.insert("constants".into(), constants());
    m.insert("cles".into(), cles());
    m.insert("messages".into(), messages());
    m.insert("ouvertures".into(), ouvertures(ancien));
    m.insert("refus_ouverture".into(), refus_ouverture());
    m.insert("refus_scellement".into(), refus_scellement());
    m.insert("qr".into(), qr());
    m.insert("refus_qr".into(), refus_qr());
    Value::Object(m)
}

fn text(v: &Value) -> String {
    let mut s = serde_json::to_string_pretty(v).unwrap();
    s.push('\n');
    s
}

#[test]
fn vecteurs_demande() {
    if std::env::var_os("SHH_GEN_DEMANDE").is_some() {
        std::fs::write(FILE, text(&build(None))).unwrap();
    }
    let fichier = std::fs::read_to_string(FILE).expect("demande-v1.json (SHH_GEN_DEMANDE=1)");
    let v: Value = serde_json::from_str(&fichier).unwrap();
    assert_eq!(
        fichier,
        text(&build(Some(&v))),
        "demande-v1.json n'est plus celui du moteur"
    );

    // Rejeu à partir des seules entrées.
    for c in v["cles"].as_array().unwrap() {
        let graine: [u8; 32] = arr(&c["graine"]);
        let k = CleIdentite::depuis_graine(&graine);
        assert_eq!(hex(&k.ik()), s(&c["ik"]));
        assert_eq!(hex(&*hkdf::<32>(&graine, ETIQUETTE_DEMANDES)), s(&c["ikm"]));
        assert_eq!(
            hex(&cle_demandes_publique(&k).unwrap()),
            s(&c["cle_demandes"])
        );
    }
    for c in v["messages"].as_array().unwrap() {
        let entree = String::from_utf8(unhex(s(&c["in_hex"]))).unwrap();
        match message_demande(&entree) {
            Ok(m) => assert_eq!(hex(m.as_bytes()), s(&c["out_hex"]), "{}", c["label"]),
            Err(e) => assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]),
        }
    }
    let ouv = v["ouvertures"].as_array().unwrap();
    for c in ouv {
        let blob = unb64u(s(&c["blob_b64u"])).unwrap();
        assert_eq!(blob.len(), TAILLE_DEMANDE);
        let (d, empreinte) =
            ouvrir_demande(&CleIdentite::depuis_graine(&arr(&c["graine"])), &blob).unwrap();
        assert_eq!(d, demande_de(&c["demande"]), "{}", c["label"]);
        assert_eq!(hex(&empreinte), s(&c["empreinte"]));
        assert_eq!(empreinte, <[u8; 32]>::from(Sha256::digest(&blob)));
    }
    for c in v["refus_ouverture"].as_array().unwrap() {
        let i = c["ouverture"].as_u64().unwrap() as usize;
        let mut blob = unb64u(s(&ouv[i]["blob_b64u"])).unwrap();
        if let Some(x) = c["xor_octet"].as_u64() {
            blob[x as usize] ^= 1;
        }
        if let Some(n) = c["longueur"].as_u64() {
            blob.resize(n as usize, 0);
        }
        let e = ouvrir_demande(&CleIdentite::depuis_graine(&arr(&c["graine"])), &blob).unwrap_err();
        assert_eq!(err(e), json!({"error": s(&c["error"])}), "{}", c["label"]);
    }
    for c in v["refus_scellement"].as_array().unwrap() {
        let e =
            sceller_demande(&demande_de(&c["demande"]), &unhex(s(&c["cle_demandes"]))).unwrap_err();
        assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]);
    }
    for c in v["qr"].as_array().unwrap() {
        let k = CleIdentite::depuis_graine(&arr(&c["graine"]));
        let secret: [u8; 16] = arr(&c["secret"]);
        assert_eq!(invitation_qr(&k, &secret).unwrap(), s(&c["qr"]));
        let i = lire_invitation_qr(s(&c["qr"])).unwrap();
        assert_eq!(i.ik, k.ik());
        assert_eq!(i.cle_demandes, cle_demandes_publique(&k).unwrap());
        assert_eq!(i.secret, secret);
        // Forme écrite à part : préfixe, puis base64url de ik ‖ clé de demandes ‖ secret.
        let o = [&k.ik()[..], &i.cle_demandes, &secret].concat();
        assert_eq!(s(&c["qr"]), format!("shg1:{}", b64u(&o)));
    }
    for c in v["refus_qr"].as_array().unwrap() {
        let e = lire_invitation_qr(s(&c["qr"])).unwrap_err();
        assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]);
    }
}

/// Une demande scellée du fichier ouverte deux fois donne la même empreinte (rejeu reconnu), et
/// une nouvelle demande au même contenu en donne une autre.
#[test]
fn demande_rejouee_meme_empreinte() {
    let b = cle("graine/b");
    let (_, d) = demandes().remove(0);
    let blob = sceller_demande(&d, &cle_demandes_publique(&b).unwrap()).unwrap();
    let (_, e1) = ouvrir_demande(&b, &blob).unwrap();
    let (_, e2) = ouvrir_demande(&b, &blob).unwrap();
    assert_eq!(e1, e2);
    let autre = sceller_demande(&d, &cle_demandes_publique(&b).unwrap()).unwrap();
    assert_ne!(ouvrir_demande(&b, &autre).unwrap().1, e1);
}
