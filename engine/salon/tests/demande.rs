// Demande de contact scellée, clé de demandes certifiée, entrée d'annuaire signée et invitation QR
// (conception messagerie 2026-12-14 §6). Vecteurs communs : engine/vectors/demande-v2.json,
// PRODUIT PAR CE MOTEUR, rejoué par le site, les apps et le serveur Go (section `entrees`).
//
// Régénérer (après un changement voulu, relu) :
//   SHH_GEN_DEMANDE=1 cargo test -p shhdrop-salon --test demande
// Le scellement HPKE tire son aléa d'encapsulation dans le fournisseur (aucun aléa injectable sans
// la feature de test de hpke-rs, jamais activée) : les demandes scellées (`ouvertures`) sont
// tirées une fois à la génération, puis gardées. Sans la variable, `vecteurs_demande` refait tout
// le reste (clés, certificats, entrées, QR, messages, refus) et reprend les demandes scellées du
// fichier : il échoue si le fichier n'est plus exactement celui que produit le moteur, puis ouvre
// chaque demande scellée et vérifie son contenu et son empreinte. HKDF, HMAC, l'énoncé du
// certificat, l'entrée d'annuaire (signée ici par ed25519-dalek directement, comme le fera le
// serveur), la boîte et la forme du QR sont recalculés à part, sans le code du moteur.
use ed25519_dalek::{Signer, SigningKey};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::kdf::sha256;
use shhdrop_salon::{
    CleIdentite, Demande, ETIQUETTE_DEMANDES, INFO_DEMANDE, MESSAGE_DEMANDE_MAX, PREFIXE_QR,
    PSEUDO_ENTREE_MAX, TAILLE_CLE_DEMANDES, TAILLE_DEMANDE, boite_demandes, certifier_cle_demandes,
    cle_demandes_publique, invitation_qr, lire_entree_signee, lire_invitation_qr, message_demande,
    ouvrir_demande, preuve_qr, sceller_demande, verifier_cle_demandes, verifier_cle_jetons,
    verifier_demande, verifier_preuve_qr,
};

const FILE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../vectors/demande-v2.json");

/// Clair : 16 384 − 1 120 (enc X-Wing) − 16 (étiquette AES-256-GCM).
const TAILLE_CLAIR: usize = 15_248;
/// Octets fixes du clair : version (1) ‖ ik (32) ‖ présence (1) ‖ preuve QR (32) ‖ 3 × u16.
const EN_TETE_CLAIR: usize = 72;
/// 2026-12-14 en jours depuis le 1er janvier 1970.
const JOUR: u32 = 20_801;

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

fn jour_de(v: &Value) -> u32 {
    u32::try_from(v.as_u64().unwrap()).unwrap()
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

fn seize(label: &str) -> [u8; 16] {
    derive(label)[..16].try_into().unwrap()
}

/// `IK` et certificat de la clé de demandes du destinataire des vecteurs (« graine/b »).
fn ik_b() -> [u8; 32] {
    cle("graine/b").ik()
}

fn cert_b() -> [u8; 64] {
    certifier_cle_demandes(&cle("graine/b")).unwrap()
}

/// Boîte de demandes du destinataire des vecteurs, liée à chaque demande par l'AAD.
fn boite_b() -> [u8; 16] {
    boite_demandes(&derive("boite/b"))
}

/// HMAC-SHA-256 écrit à part (RFC 2104), avec SHA-256 seul.
fn hmac(cle: &[u8], msg: &[u8]) -> [u8; 32] {
    assert!(cle.len() <= 64);
    let mut k = [0u8; 64];
    k[..cle.len()].copy_from_slice(cle);
    let ipad: Vec<u8> = k.iter().map(|b| b ^ 0x36).collect();
    let opad: Vec<u8> = k.iter().map(|b| b ^ 0x5c).collect();
    let i = Sha256::new()
        .chain_update(&ipad)
        .chain_update(msg)
        .finalize();
    Sha256::new()
        .chain_update(&opad)
        .chain_update(i)
        .finalize()
        .into()
}

/// HKDF-SHA-256 à sel vide, 32 octets (RFC 5869), écrit à part.
fn hkdf32(ikm: &[u8], info: &[u8]) -> [u8; 32] {
    let prk = hmac(&[0u8; 32], ikm);
    hmac(&prk, &[info, &[1]].concat())
}

/// Clé du serveur des vecteurs (seule la section `entrees` en dépend ; le serveur Go la rejoue).
fn serveur() -> SigningKey {
    SigningKey::from_bytes(&derive("serveur"))
}

/// Entrée d'annuaire signée, écrite à part : longueur ‖ pseudo ‖ ik ‖ jour ‖ Ed25519(serveur,
/// « shhgone/v1/annuaire » ‖ longueur ‖ pseudo ‖ ik ‖ jour).
fn entree(pseudo: &[u8], ik: &[u8; 32], jour: u32) -> Vec<u8> {
    let corps = [&[pseudo.len() as u8][..], pseudo, ik, &jour.to_be_bytes()].concat();
    let sig = serveur()
        .sign(&[&b"shhgone/v1/annuaire"[..], &corps].concat())
        .to_bytes();
    [&corps[..], &sig].concat()
}

/// Énoncé du certificat de la clé de demandes, écrit à part.
fn enonce_cle(pk: &[u8]) -> Vec<u8> {
    [&b"shhgone/v2/cle-demandes"[..], pk].concat()
}

// ------------------------------------------------------------------------- sections

fn constants() -> Value {
    json!({
        "etiquette_annuaire": "shhgone/v1/annuaire",
        "etiquette_boite": "shhgone/v1/boite-demandes",
        "etiquette_cle_demandes": "shhgone/v2/cle-demandes",
        "etiquette_cle_jetons": "shhgone/v1/cle-jetons",
        "etiquette_demandes": ETIQUETTE_DEMANDES,
        "etiquette_preuve_qr": "shhgone/v1/demande/qr",
        "info_demande": String::from_utf8(INFO_DEMANDE.to_vec()).unwrap(),
        "message_max_graphemes": MESSAGE_DEMANDE_MAX,
        "message_max_octets": 3500,
        "prefixe_qr": PREFIXE_QR,
        "pseudo_entree_max_octets": PSEUDO_ENTREE_MAX,
        "suite": "0x0011",
        "taille_clair": TAILLE_CLAIR,
        "taille_cle_demandes": TAILLE_CLE_DEMANDES,
        "taille_demande": TAILLE_DEMANDE,
        "taille_en_tete_clair": EN_TETE_CLAIR,
        "taille_enc": 1120,
        "taille_qr_octets": 64,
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
                    "ikm": hex(&hkdf32(&graine, ETIQUETTE_DEMANDES.as_bytes())),
                    "cle_demandes": hex(&cle_demandes_publique(&c).unwrap()),
                    "sig_cle_demandes": hex(&certifier_cle_demandes(&c).unwrap()),
                })
            })
            .collect(),
    )
}

/// Cas de certificat : étiquette, `ik` attendue, clé de demandes, signature.
type CasCle = (&'static str, [u8; 32], Vec<u8>, [u8; 64]);

/// Certificat de clé de demandes refusé (`cle_demandes_invalide`).
fn refus_cle_demandes() -> Value {
    let (a, b) = (cle("graine/a"), cle("graine/b"));
    let (pk_a, pk_b) = (
        cle_demandes_publique(&a).unwrap(),
        cle_demandes_publique(&b).unwrap(),
    );
    let (sig_a, sig_b) = (
        certifier_cle_demandes(&a).unwrap(),
        certifier_cle_demandes(&b).unwrap(),
    );
    let mut modifiee = pk_a.clone();
    modifiee[600] ^= 1;
    let mut sig_modifiee = sig_a;
    sig_modifiee[63] ^= 1;
    let mut hors_courbe = [0u8; 32];
    hors_courbe[0] = 2;
    // Point neutre (petit ordre) et R = B, S = 1 : [S]B − [k]A = B pour tout message. Une
    // vérification Ed25519 sans le contrôle de petit ordre (ed25519.Verify de Go) l'accepte ;
    // verify_strict la refuse : le serveur doit la refuser aussi.
    let mut neutre = [0u8; 32];
    neutre[0] = 1;
    let mut sig_neutre = [0x66u8; 64];
    sig_neutre[0] = 0x58;
    sig_neutre[32..].fill(0);
    sig_neutre[32] = 1;
    // Certificat de la version 1 (étiquette d'avant le 24 décembre 2026) sur la clé d'aujourd'hui.
    let sig_v1 = SigningKey::from_bytes(&derive("graine/a"))
        .sign(&[&b"shhgone/v1/cle-demandes"[..], &pk_a].concat())
        .to_bytes();
    let cas: Vec<CasCle> = vec![
        ("certificat_version_1", a.ik(), pk_a.clone(), sig_v1),
        ("sig_autre_ik", a.ik(), pk_a.clone(), sig_b),
        ("cle_autre_ik", a.ik(), pk_b.clone(), sig_a),
        ("ik_attendue_autre", b.ik(), pk_a.clone(), sig_a),
        ("cle_modifiee", a.ik(), modifiee, sig_a),
        ("sig_modifiee", a.ik(), pk_a.clone(), sig_modifiee),
        ("cle_courte", a.ik(), pk_a[1..].to_vec(), sig_a),
        ("cle_longue", a.ik(), [&pk_a[..], &[0]].concat(), sig_a),
        ("ik_hors_courbe", hors_courbe, pk_a.clone(), sig_a),
        ("ik_petit_ordre", neutre, pk_a, sig_neutre),
    ];
    Value::Array(
        cas.into_iter()
            .map(|(label, ik, pk, sig)| {
                json!({
                    "label": label,
                    "ik": hex(&ik),
                    "cle_demandes": hex(&pk),
                    "sig": hex(&sig),
                    "error": verifier_cle_demandes(&ik, &pk, &sig).unwrap_err().to_string(),
                })
            })
            .collect(),
    )
}

fn boites() -> Value {
    Value::Array(
        ["boite/a", "boite/b"]
            .iter()
            .map(|label| {
                let sb = derive(label);
                json!({"label": label, "s_boite": hex(&sb), "boite": hex(&boite_demandes(&sb))})
            })
            .collect(),
    )
}

fn preuves_qr() -> Value {
    Value::Array(
        [("a", "secret/a", "graine/a"), ("b", "secret/b", "graine/b")]
            .iter()
            .map(|(label, sec, g)| {
                let (secret, ik) = (seize(sec), cle(g).ik());
                json!({
                    "label": label,
                    "secret": hex(&secret),
                    "ik": hex(&ik),
                    "preuve": hex(&preuve_qr(&secret, &ik)),
                })
            })
            .collect(),
    )
}

/// Entrées d'annuaire signées par la clé de serveur fixe (`serveur_graine`).
fn entrees() -> Value {
    let ik = cle("graine/a").ik();
    let p64 = "b".repeat(64);
    let cas: Vec<(&str, &[u8], u32)> = vec![
        ("chloe", "Chloé".as_bytes(), JOUR),
        ("un_octet", b"a", 0),
        ("64_octets", p64.as_bytes(), u32::MAX),
    ];
    let liste: Vec<Value> = cas
        .into_iter()
        .map(|(label, pseudo, jour)| {
            let o = entree(pseudo, &ik, jour);
            let e = lire_entree_signee(&o, &serveur().verifying_key().to_bytes()).unwrap();
            json!({
                "label": label,
                "pseudo_hex": hex(e.pseudo.as_bytes()),
                "ik": hex(&e.ik),
                "jour": e.jour,
                "octets": hex(&o),
            })
        })
        .collect();
    json!({
        "serveur_graine": hex(&derive("serveur")),
        "serveur_cle": hex(&serveur().verifying_key().to_bytes()),
        "cas": liste,
    })
}

/// Entrées refusées (`entree_invalide`) avec la clé de serveur des vecteurs.
fn refus_entree() -> Value {
    let ik = cle("graine/a").ik();
    let o = entree("Chloé".as_bytes(), &ik, JOUR);
    let flip = |i: usize| {
        let mut f = o.clone();
        f[i] ^= 1;
        f
    };
    let autre_serveur = {
        let corps = &o[..o.len() - 64];
        let sig = SigningKey::from_bytes(&derive("serveur/autre"))
            .sign(&[&b"shhgone/v1/annuaire"[..], corps].concat())
            .to_bytes();
        [corps, &sig].concat()
    };
    let cas: Vec<(&str, Vec<u8>)> = vec![
        ("vide", vec![]),
        ("court", o[..o.len() - 1].to_vec()),
        ("long", [&o[..], &[0]].concat()),
        ("longueur_bit", flip(0)),
        ("pseudo_bit", flip(1)),
        ("ik_bit", flip(7)),
        ("jour_bit", flip(39)),
        ("sig_bit", flip(o.len() - 1)),
        ("autre_serveur", autre_serveur),
        ("pseudo_vide_signe", entree(b"", &ik, JOUR)),
        ("pseudo_65_signe", entree(&[b'b'; 65], &ik, JOUR)),
        ("pseudo_non_utf8_signe", entree(&[0xC3, 0x28], &ik, JOUR)),
        (
            "pseudo_controle_signe",
            entree("a\u{0007}b".as_bytes(), &ik, JOUR),
        ),
        (
            "pseudo_inversion_signe",
            entree("a\u{202E}b".as_bytes(), &ik, JOUR),
        ),
        ("pseudo_saut_de_ligne_signe", entree(b"a\nb", &ik, JOUR)),
    ];
    let pub_s = serveur().verifying_key().to_bytes();
    Value::Array(
        cas.into_iter()
            .map(|(label, o)| {
                json!({
                    "label": label,
                    "octets": hex(&o),
                    "error": lire_entree_signee(&o, &pub_s).unwrap_err().to_string(),
                })
            })
            .collect(),
    )
}

/// Signature d'une clé de jetons par la clé de serveur des vecteurs, écrite à part :
/// Ed25519(« shhgone/v1/cle-jetons » ‖ sorte ‖ jour (u32 BE) ‖ spki).
fn sig_cle_jetons(sk: &SigningKey, sorte: u8, jour: u32, spki: &[u8]) -> [u8; 64] {
    let m = [
        &b"shhgone/v1/cle-jetons"[..],
        &[sorte],
        &jour.to_be_bytes(),
        spki,
    ]
    .concat();
    sk.sign(&m).to_bytes()
}

/// Clés de jetons signées par la clé de serveur des vecteurs (le serveur Go refait les mêmes
/// signatures, Ed25519 étant déterministe).
fn cles_jetons() -> Value {
    let cas: [(&str, u8, u32); 3] = [
        ("recherche", 1, JOUR),
        ("demande", 2, JOUR),
        ("demande_j7", 2, JOUR + 7),
    ];
    let pub_s = serveur().verifying_key().to_bytes();
    Value::Array(
        cas.into_iter()
            .map(|(label, sorte, jour)| {
                let spki = octets(&format!("spki/{label}"), 342);
                let sig = sig_cle_jetons(&serveur(), sorte, jour, &spki);
                verifier_cle_jetons(&pub_s, sorte, jour, &spki, &sig).unwrap();
                json!({
                    "label": label,
                    "sorte": sorte,
                    "jour": jour,
                    "spki": hex(&spki),
                    "sig": hex(&sig),
                })
            })
            .collect(),
    )
}

/// Clés de jetons refusées (`cle_jetons_invalide`) avec la clé de serveur des vecteurs.
fn refus_cles_jetons() -> Value {
    let spki = octets("spki/recherche", 342);
    let sig = sig_cle_jetons(&serveur(), 1, JOUR, &spki);
    let mut sig_bit = sig;
    sig_bit[63] ^= 1;
    let mut spki_bit = spki.clone();
    spki_bit[0] ^= 1;
    let autre = sig_cle_jetons(
        &SigningKey::from_bytes(&derive("serveur/autre")),
        1,
        JOUR,
        &spki,
    );
    let pub_s = serveur().verifying_key().to_bytes();
    let cas = |label: &str, sorte: u8, jour: u32, spki: &[u8], sig: &[u8; 64]| {
        json!({
            "label": label,
            "sorte": sorte,
            "jour": jour,
            "spki": hex(spki),
            "sig": hex(sig),
            "error": verifier_cle_jetons(&pub_s, sorte, jour, spki, sig)
                .unwrap_err()
                .to_string(),
        })
    };
    json!([
        cas("autre_sorte", 2, JOUR, &spki, &sig),
        cas("autre_jour", 1, JOUR + 1, &spki, &sig),
        cas("spki_bit", 1, JOUR, &spki_bit, &sig),
        cas("sig_bit", 1, JOUR, &spki, &sig_bit),
        cas("autre_serveur", 1, JOUR, &spki, &autre),
    ])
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
        "preuve_qr": d.preuve_qr.map(|p| hex(&p)),
    })
}

fn demande_de(v: &Value) -> Demande {
    Demande {
        ik: arr(&v["ik"]),
        entree_signee: unhex(s(&v["entree_signee"])),
        welcome: unhex(s(&v["welcome"])),
        message: String::from_utf8(unhex(s(&v["message_hex"]))).unwrap(),
        preuve_qr: v["preuve_qr"].as_str().map(|_| arr(&v["preuve_qr"])),
    }
}

/// Demandes à sceller (pour la clé de demandes de « graine/b »).
fn demandes() -> Vec<(&'static str, Demande)> {
    let ik_a = cle("graine/a").ik();
    let simple = Demande {
        ik: ik_a,
        entree_signee: entree("Chloé".as_bytes(), &ik_a, JOUR),
        welcome: octets("welcome/a", 3_000),
        message: "Salut, c'est Chloé 👋".into(),
        preuve_qr: None,
    };
    let qr = Demande {
        ik: ik_a,
        entree_signee: entree("Chloé".as_bytes(), &ik_a, JOUR),
        welcome: octets("welcome/q", 2_500),
        message: "vu au café".into(),
        preuve_qr: Some(preuve_qr(&seize("secret/a"), &ik_a)),
    };
    let sans = Demande {
        ik: ik_a,
        entree_signee: vec![],
        welcome: octets("welcome/b", 1),
        message: String::new(),
        preuve_qr: None,
    };
    // Clair rempli à l'octet près : 200 « é » (400 octets), Welcome du reste.
    let message = "é".repeat(200);
    let entree_c = entree("b".repeat(64).as_bytes(), &ik_a, JOUR);
    let pleine = Demande {
        ik: ik_a,
        welcome: octets(
            "welcome/c",
            TAILLE_CLAIR - EN_TETE_CLAIR - entree_c.len() - message.len(),
        ),
        entree_signee: entree_c,
        message,
        preuve_qr: Some(preuve_qr(&seize("secret/b"), &ik_a)),
    };
    vec![
        ("simple", simple),
        ("avec_preuve_qr", qr),
        ("sans_message_ni_entree", sans),
        ("pleine", pleine),
    ]
}

/// Demandes scellées : reprises du fichier (`ancien`) si présentes, sinon scellées maintenant.
/// ALÉATOIRES : un rejeu les ouvre, il ne doit jamais les resceller pour comparer.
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
                    None => sceller_demande(&d, &ik_b(), &pk_b, &cert_b(), &boite_b())
                        .unwrap()
                        .to_vec(),
                };
                json!({
                    "label": label,
                    "graine": hex(&derive("graine/b")),
                    "boite": hex(&boite_b()),
                    "demande": demande_json(&d),
                    "blob_b64u": b64u(&blob),
                    "empreinte": hex(&Sha256::digest(&blob)),
                })
            })
            .collect(),
    )
}

/// `verifier_demande` sur les demandes de `ouvertures` (clé de serveur des vecteurs), au jour du
/// dépôt `jour_depot`, plus une demande dont l'entrée valide est celle d'une autre `IK` et les
/// bornes d'âge acceptées (entrée de 2 jours, entrée du lendemain).
fn verifications() -> Value {
    let pub_s = serveur().verifying_key().to_bytes();
    let mut cas: Vec<_> = demandes().into_iter().map(|(l, d)| (l, d, JOUR)).collect();
    let (_, mut autre) = demandes().remove(0);
    autre.entree_signee = entree("Chloé".as_bytes(), &cle("graine/b").ik(), JOUR);
    cas.push(("entree_autre_ik", autre, JOUR));
    let (_, simple) = demandes().remove(0);
    cas.push(("entree_de_2_jours", simple.clone(), JOUR + 2));
    cas.push(("entree_du_lendemain", simple, JOUR - 1));
    Value::Array(
        cas.into_iter()
            .map(|(label, d, jour_depot)| {
                let mut o = Map::new();
                o.insert("label".into(), label.into());
                o.insert("demande".into(), demande_json(&d));
                o.insert("jour_depot".into(), jour_depot.into());
                match verifier_demande(&d, &pub_s, jour_depot) {
                    Ok(e) => o.insert(
                        "entree".into(),
                        json!({"pseudo_hex": hex(e.pseudo.as_bytes()), "ik": hex(&e.ik), "jour": e.jour}),
                    ),
                    Err(e) => o.insert("error".into(), e.to_string().into()),
                };
                Value::Object(o)
            })
            .collect(),
    )
}

/// Entrée valide mais hors de son âge (`entree_invalide`) : jour de l'entrée + 2 < jour du
/// dépôt, ou jour de l'entrée > jour du dépôt + 1.
fn refus_age_entree() -> Value {
    let pub_s = serveur().verifying_key().to_bytes();
    let (_, d) = demandes().remove(0);
    Value::Array(
        [
            ("de_3_jours", JOUR + 3),
            ("du_surlendemain", JOUR - 2),
            ("jour_max", u32::MAX),
            ("jour_zero", 0),
        ]
        .into_iter()
        .map(|(label, jour_depot)| {
            json!({
                "label": label,
                "demande": demande_json(&d),
                "jour_depot": jour_depot,
                "error": verifier_demande(&d, &pub_s, jour_depot).unwrap_err().to_string(),
            })
        })
        .collect(),
    )
}

/// Ouverture refusée (`demande_invalide`) : demande scellée n° `ouverture`, un octet changé
/// (`xor_octet` : indice, `xor` : masque), ou tronquée / allongée de zéros (`longueur`), ou ouverte
/// avec une autre graine, ou relevée dans une autre boîte (demande recopiée sous un autre compte).
fn refus_ouverture() -> Value {
    let b = hex(&derive("graine/b"));
    let a = hex(&derive("graine/a"));
    let mut v = vec![
        json!({"label": "autre_compte", "ouverture": 0, "graine": a}),
        json!({"label": "autre_boite", "ouverture": 0, "graine": b, "boite": hex(&boite_demandes(&derive("boite/a")))}),
    ];
    for (label, i, x) in [
        ("enc_premier", 0, 1),
        ("enc_dernier", 1119, 1),
        ("enc_dernier_bit_haut", 1119, 0x80),
        ("chiffre_premier", 1120, 1),
        ("chiffre_milieu", 8192, 1),
        ("etiquette_dernier", TAILLE_DEMANDE - 1, 1),
    ] {
        v.push(json!({"label": label, "ouverture": 0, "graine": b, "xor_octet": i, "xor": x}));
    }
    for (label, n) in [
        ("vide", 0),
        ("court", TAILLE_DEMANDE - 1),
        ("long", TAILLE_DEMANDE + 1),
    ] {
        v.push(json!({"label": label, "ouverture": 0, "graine": b, "longueur": n}));
    }
    for c in &mut v {
        if c.get("boite").is_none() {
            c["boite"] = hex(&boite_b()).into();
        }
        c["error"] = "demande_invalide".into();
    }
    Value::Array(v)
}

/// Cas de scellement refusé : étiquette, demande, `IK` attendue, clé de demandes, certificat.
type CasScellement = (&'static str, Demande, [u8; 32], Vec<u8>, [u8; 64]);

/// Scellement refusé avant tout chiffrement (donc déterministe). Le certificat de la clé est
/// vérifié en premier (`cle_demandes_invalide`) : clé substituée par le serveur, certificat d'une
/// autre `IK`, taille fausse.
fn refus_scellement() -> Value {
    let (b, a) = (cle("graine/b"), cle("graine/a"));
    let pk_b = cle_demandes_publique(&b).unwrap();
    let pk_a = cle_demandes_publique(&a).unwrap();
    let (ik, cert) = (ik_b(), cert_b());
    let cert_a = certifier_cle_demandes(&a).unwrap();
    let (_, base) = demandes().remove(0);
    let (_, mut pleine) = demandes().remove(3);
    pleine.welcome.push(0x00);
    let mut cert_faux = cert;
    cert_faux[0] ^= 1;
    let cas: Vec<CasScellement> = vec![
        ("un_octet_de_trop", pleine, ik, pk_b.clone(), cert),
        (
            "welcome_vide",
            Demande {
                welcome: vec![],
                ..base.clone()
            },
            ik,
            pk_b.clone(),
            cert,
        ),
        (
            "message_trop_long",
            Demande {
                message: "a".repeat(201),
                ..base.clone()
            },
            ik,
            pk_b.clone(),
            cert,
        ),
        (
            "message_lien",
            Demande {
                message: "www.exemple.fr".into(),
                ..base.clone()
            },
            ik,
            pk_b.clone(),
            cert,
        ),
        ("certificat_faux", base.clone(), ik, pk_b.clone(), cert_faux),
        ("cle_substituee", base.clone(), ik, pk_a.clone(), cert_a),
        ("cle_substituee_cert_b", base.clone(), ik, pk_a, cert),
        (
            "ik_attendue_autre",
            base.clone(),
            a.ik(),
            pk_b.clone(),
            cert,
        ),
        ("cle_courte", base.clone(), ik, pk_b[1..].to_vec(), cert),
        ("cle_longue", base, ik, [&pk_b[..], &[0]].concat(), cert),
    ];
    Value::Array(
        cas.into_iter()
            .map(|(label, d, ik, pk, cert)| {
                json!({
                    "label": label,
                    "demande": demande_json(&d),
                    "ik": hex(&ik),
                    "cle_demandes": hex(&pk),
                    "cert": hex(&cert),
                    "boite": hex(&boite_b()),
                    "error": sceller_demande(&d, &ik, &pk, &cert, &boite_b()).unwrap_err().to_string(),
                })
            })
            .collect(),
    )
}

fn qr() -> Value {
    Value::Array(
        [("a", "boite/a", "secret/a"), ("b", "boite/b", "secret/b")]
            .iter()
            .map(|(g, sb, sec)| {
                let graine = derive(&format!("graine/{g}"));
                let boite = boite_demandes(&derive(sb));
                let secret = seize(sec);
                json!({
                    "label": g,
                    "graine": hex(&graine),
                    "boite": hex(&boite),
                    "secret": hex(&secret),
                    "qr": invitation_qr(&CleIdentite::depuis_graine(&graine), &boite, &secret),
                })
            })
            .collect(),
    )
}

fn refus_qr() -> Value {
    let c = cle("graine/a");
    let qr = invitation_qr(&c, &boite_demandes(&derive("boite/a")), &seize("secret/a"));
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
    // Dernier caractère à bits de bourrage non nuls (64 octets : 4 bits de bourrage).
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
        // Alphabet standard dans la boîte, longueur gardée : seul l'alphabet le fait refuser.
        (
            "base64_standard_plus",
            format!("shg1:{}+{}", &corps[..50], &corps[51..]),
        ),
        (
            "base64_standard_barre",
            format!("shg1:{}/{}", &corps[..50], &corps[51..]),
        ),
        ("bits_de_bourrage", format!("shg1:{bits}")),
        ("court", format!("shg1:{}", b64u(&o[1..]))),
        ("long", format!("shg1:{}", b64u(&[&o[..], &[0]].concat()))),
        ("ik_hors_courbe", format!("shg1:{}", b64u(&hors_courbe))),
    ];
    Value::Array(
        cas.into_iter()
            .map(|(label, q)| {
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
        "Demande de contact Shhgone (conception 2026-12-14-messagerie-design.md §6), produit par le moteur Rust (engine/salon/tests/demande.rs, SHH_GEN_DEMANDE=1). \
Clé de demandes : ikm = HKDF-SHA-256(sel vide, graine d'identité, info « shhgone/v2/demandes », 32 octets), puis DeriveKeyPair(ikm) du KEM X-Wing de la suite MLS 0x0011 (hpke-rs 0.8.3, draft-ietf-hpke-pq : graine X-Wing = SHAKE256(ikm ‖ « HPKE-v1 » ‖ « KEM » ‖ 0x647a ‖ 0x000d ‖ « DeriveKeyPair » ‖ 0x0020, 32)) ; clé publique 1 216 octets ; statique (pas de confidentialité persistante ; rotation à l'étape 2). \
Certificat de la clé de demandes : sig = Ed25519(IK, « shhgone/v2/cle-demandes » ‖ clé de demandes), vérifié par verify_strict avec l'IK attendue par sceller_demande lui-même (sceller_demande(demande, ik_b, cle_demandes_b, cert_b, boite_b), avant tout autre contrôle) ; clé de 1 216 octets exactement ; sinon « cle_demandes_invalide ». \
Boîte de demandes : SHA-256(« shhgone/v1/boite-demandes » ‖ s_boite (32))[..16]. \
Entrée d'annuaire signée par le serveur : longueur du pseudo (u8, 1 à 64) ‖ pseudo (UTF-8) ‖ ik (32) ‖ jour (u32 gros-boutiste) ‖ sig (64), sig = Ed25519(clé du serveur, « shhgone/v1/annuaire » ‖ longueur ‖ pseudo ‖ ik ‖ jour), verify_strict ; pseudo refusé si preparer_texte le changerait ou s'il garde un contrôle ; sinon « entree_invalide ». verifier_demande(demande, cle_serveur, jour_depot) : entrée valide ET entrée.ik = demande.ik ET jour_depot − 2 ≤ jour de l'entrée ≤ jour_depot + 1 (jour du dépôt, rendu par le relevé de la boîte) ; entrée vide, fausse ou hors d'âge : même erreur, la demande reste affichée « non vérifié ». \
Clé de jetons de l'annuaire (recherche : sorte 1, demande : sorte 2) : sig = Ed25519(clé du serveur, « shhgone/v1/cle-jetons » ‖ sorte (u8) ‖ jour (u32 gros-boutiste) ‖ SPKI), verify_strict ; sinon « cle_jetons_invalide ». \
Preuve QR = HMAC-SHA-256(clé = secret du QR (16), « shhgone/v1/demande/qr » ‖ ik de l'expéditeur). \
Demande scellée (16 384 octets) : enc (1 120) ‖ chiffré (15 264), HPKE RFC 9180 mode base, KEM X-Wing, KDF HKDF-SHA-384, AEAD AES-256-GCM, info « shhgone/v2/demande/scellee », AAD = identifiant (16) de la boîte de demandes où elle est déposée (une demande recopiée dans la boîte d'un autre compte ne s'ouvre pas). \
Clair (15 248 octets) : version (0x01) ‖ ik (32) ‖ présence de la preuve QR (0 ou 1) ‖ preuve (32, zéros si absente) ‖ u16 gros-boutiste + entrée signée ‖ u16 + Welcome ‖ u16 + message UTF-8 ‖ zéros. Lecture stricte (version, présence, preuve nulle si absente, longueurs, zéros, Welcome non vide, message déjà conforme), sinon « demande_invalide ». La demande ouverte n'est authentifiée qu'après verifier_demande ET l'entrée dans la conversation par le Welcome avec ik_attendue = ik. \
Empreinte = SHA-256(16 384 octets scellés). \
Message : vide (aucun) ou règle du texte du salon (preparer_texte : NFC, contrôles sauf \\n, inversions de sens et étiquettes retirés, NFC, blancs rognés, 3 500 octets au plus), puis « texte_invalide » s'il reste un contrôle (\\n), « lien_interdit » si la forme NFKC en minuscules contient « :// » ou « www. », « texte_trop_long » au-delà de 200 graphèmes (UAX #29). \
Invitation QR : « shg1: » ‖ base64url sans bourrage (strict) de ik (32) ‖ boîte (16) ‖ secret (16) = 64 octets ; lecture : préfixe exact, 64 octets pile, ik point de la courbe, sinon « invitation_invalide ». \
Les demandes scellées (ouvertures) sont ALÉATOIRES (aléa HPKE non injectable) : tirées une fois puis gardées ; un rejeu les ouvre et ne doit jamais les resceller pour comparer. Le reste est refait à l'identique. Entrées fixes (les mêmes que celles de demande-v1.json, remplacé le 24 décembre 2026) : SHA-256(UTF-8(« shhgone/vecteurs/demande-v1/ » + étiquette)), répété pour les octets plus longs, 16 premiers octets pour les secrets. Hex minuscule ; voir engine/vectors/README.md."
            .into(),
    );
    m.insert("constants".into(), constants());
    m.insert("cles".into(), cles());
    m.insert("refus_cle_demandes".into(), refus_cle_demandes());
    m.insert("boites".into(), boites());
    m.insert("preuves_qr".into(), preuves_qr());
    m.insert("entrees".into(), entrees());
    m.insert("refus_entree".into(), refus_entree());
    m.insert("cles_jetons".into(), cles_jetons());
    m.insert("refus_cles_jetons".into(), refus_cles_jetons());
    m.insert("messages".into(), messages());
    m.insert("ouvertures".into(), ouvertures(ancien));
    m.insert("verifications".into(), verifications());
    m.insert("refus_age_entree".into(), refus_age_entree());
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
        // Les demandes scellées du fichier sont gardées ; elles ne sont tirées que s'il manque.
        let ancien: Option<Value> = std::fs::read_to_string(FILE)
            .ok()
            .map(|t| serde_json::from_str(&t).unwrap());
        std::fs::write(FILE, text(&build(ancien.as_ref()))).unwrap();
    }
    let fichier = std::fs::read_to_string(FILE).expect("demande-v2.json (SHH_GEN_DEMANDE=1)");
    let v: Value = serde_json::from_str(&fichier).unwrap();
    assert_eq!(
        fichier,
        text(&build(Some(&v))),
        "demande-v2.json n'est plus celui du moteur"
    );

    // Rejeu à partir des seules entrées.
    for c in v["cles"].as_array().unwrap() {
        let graine: [u8; 32] = arr(&c["graine"]);
        let k = CleIdentite::depuis_graine(&graine);
        assert_eq!(hex(&k.ik()), s(&c["ik"]));
        // HKDF du vecteur recalculé à part (HMAC écrit à la main) ; le moteur s'en sert : la
        // clé publique qu'il rend est celle du vecteur.
        assert_eq!(hex(&hkdf32(&graine, b"shhgone/v2/demandes")), s(&c["ikm"]));
        let pk = cle_demandes_publique(&k).unwrap();
        assert_eq!(hex(&pk), s(&c["cle_demandes"]));
        let sig: [u8; 64] = arr(&c["sig_cle_demandes"]);
        verifier_cle_demandes(&k.ik(), &pk, &sig).unwrap();
        // Signature vérifiée à part sur l'énoncé écrit à la main.
        ed25519_dalek::VerifyingKey::from_bytes(&k.ik())
            .unwrap()
            .verify_strict(
                &enonce_cle(&pk),
                &ed25519_dalek::Signature::from_bytes(&sig),
            )
            .unwrap();
    }
    for c in v["refus_cle_demandes"].as_array().unwrap() {
        let e = verifier_cle_demandes(
            &arr(&c["ik"]),
            &unhex(s(&c["cle_demandes"])),
            &arr(&c["sig"]),
        )
        .unwrap_err();
        assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]);
    }
    for c in v["boites"].as_array().unwrap() {
        let sb: [u8; 32] = arr(&c["s_boite"]);
        let h = sha256(&[&b"shhgone/v1/boite-demandes"[..], &sb].concat());
        assert_eq!(hex(&h[..16]), s(&c["boite"]));
        assert_eq!(hex(&boite_demandes(&sb)), s(&c["boite"]));
    }
    for c in v["preuves_qr"].as_array().unwrap() {
        let (secret, ik): ([u8; 16], [u8; 32]) = (arr(&c["secret"]), arr(&c["ik"]));
        let p: [u8; 32] = arr(&c["preuve"]);
        assert_eq!(
            hmac(&secret, &[&b"shhgone/v1/demande/qr"[..], &ik].concat()),
            p
        );
        assert_eq!(preuve_qr(&secret, &ik), p);
        assert!(verifier_preuve_qr(&secret, &ik, &p));
    }
    let en = &v["entrees"];
    let pub_s: [u8; 32] = arr(&en["serveur_cle"]);
    assert_eq!(
        SigningKey::from_bytes(&arr(&en["serveur_graine"]))
            .verifying_key()
            .to_bytes(),
        pub_s
    );
    for c in en["cas"].as_array().unwrap() {
        let e = lire_entree_signee(&unhex(s(&c["octets"])), &pub_s).unwrap();
        assert_eq!(hex(e.pseudo.as_bytes()), s(&c["pseudo_hex"]));
        assert_eq!(hex(&e.ik), s(&c["ik"]));
        assert_eq!(u64::from(e.jour), c["jour"].as_u64().unwrap());
    }
    for c in v["refus_entree"].as_array().unwrap() {
        let e = lire_entree_signee(&unhex(s(&c["octets"])), &pub_s).unwrap_err();
        assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]);
    }
    for (section, ok) in [("cles_jetons", true), ("refus_cles_jetons", false)] {
        for c in v[section].as_array().unwrap() {
            let (sorte, jour) = (c["sorte"].as_u64().unwrap(), c["jour"].as_u64().unwrap());
            let (sorte, jour) = (u8::try_from(sorte).unwrap(), u32::try_from(jour).unwrap());
            let spki = unhex(s(&c["spki"]));
            let sig: [u8; 64] = arr(&c["sig"]);
            let r = verifier_cle_jetons(&pub_s, sorte, jour, &spki, &sig);
            if ok {
                r.unwrap();
                // Signature refaite à part sur l'énoncé écrit à la main.
                assert_eq!(
                    sig_cle_jetons(&serveur(), sorte, jour, &spki),
                    sig,
                    "{}",
                    c["label"]
                );
            } else {
                assert_eq!(r.unwrap_err().to_string(), s(&c["error"]), "{}", c["label"]);
            }
        }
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
        let (d, empreinte) = ouvrir_demande(
            &CleIdentite::depuis_graine(&arr(&c["graine"])),
            &blob,
            &arr(&c["boite"]),
        )
        .unwrap();
        assert_eq!(d, demande_de(&c["demande"]), "{}", c["label"]);
        assert_eq!(hex(&empreinte), s(&c["empreinte"]));
        assert_eq!(empreinte, <[u8; 32]>::from(Sha256::digest(&blob)));
    }
    for c in v["verifications"].as_array().unwrap() {
        let d = demande_de(&c["demande"]);
        match verifier_demande(&d, &pub_s, jour_de(&c["jour_depot"])) {
            Ok(e) => {
                assert_eq!(hex(e.pseudo.as_bytes()), s(&c["entree"]["pseudo_hex"]));
                assert_eq!(hex(&e.ik), s(&c["entree"]["ik"]));
            }
            Err(e) => assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]),
        }
    }
    for c in v["refus_age_entree"].as_array().unwrap() {
        let d = demande_de(&c["demande"]);
        let e = verifier_demande(&d, &pub_s, jour_de(&c["jour_depot"])).unwrap_err();
        assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]);
        // L'entrée elle-même est valide : seul son âge la refuse.
        lire_entree_signee(&d.entree_signee, &pub_s).unwrap();
    }
    for c in v["refus_ouverture"].as_array().unwrap() {
        let i = c["ouverture"].as_u64().unwrap() as usize;
        let mut blob = unb64u(s(&ouv[i]["blob_b64u"])).unwrap();
        if let Some(x) = c["xor_octet"].as_u64() {
            blob[x as usize] ^= c["xor"].as_u64().unwrap() as u8;
        }
        if let Some(n) = c["longueur"].as_u64() {
            blob.resize(n as usize, 0);
        }
        let e = ouvrir_demande(
            &CleIdentite::depuis_graine(&arr(&c["graine"])),
            &blob,
            &arr(&c["boite"]),
        )
        .unwrap_err();
        assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]);
    }
    for c in v["refus_scellement"].as_array().unwrap() {
        let e = sceller_demande(
            &demande_de(&c["demande"]),
            &arr(&c["ik"]),
            &unhex(s(&c["cle_demandes"])),
            &arr(&c["cert"]),
            &arr(&c["boite"]),
        )
        .unwrap_err();
        assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]);
    }
    for c in v["qr"].as_array().unwrap() {
        let k = CleIdentite::depuis_graine(&arr(&c["graine"]));
        let (boite, secret): ([u8; 16], [u8; 16]) = (arr(&c["boite"]), arr(&c["secret"]));
        assert_eq!(invitation_qr(&k, &boite, &secret), s(&c["qr"]));
        let i = lire_invitation_qr(s(&c["qr"])).unwrap();
        assert_eq!((i.ik, i.boite, i.secret), (k.ik(), boite, secret));
        // Forme écrite à part : préfixe, puis base64url de ik ‖ boîte ‖ secret.
        let o = [&k.ik()[..], &boite, &secret].concat();
        assert_eq!(s(&c["qr"]), format!("shg1:{}", b64u(&o)));
    }
    for c in v["refus_qr"].as_array().unwrap() {
        let e = lire_invitation_qr(s(&c["qr"])).unwrap_err();
        assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]);
    }
}

/// Une demande scellée ouverte deux fois donne la même empreinte (rejeu reconnu), et une
/// nouvelle demande au même contenu en donne une autre.
#[test]
fn demande_rejouee_meme_empreinte() {
    let b = cle("graine/b");
    let (_, d) = demandes().remove(0);
    let pk = cle_demandes_publique(&b).unwrap();
    let blob = sceller_demande(&d, &b.ik(), &pk, &cert_b(), &boite_b()).unwrap();
    let (_, e1) = ouvrir_demande(&b, &blob, &boite_b()).unwrap();
    let (_, e2) = ouvrir_demande(&b, &blob, &boite_b()).unwrap();
    assert_eq!(e1, e2);
    let autre = sceller_demande(&d, &b.ik(), &pk, &cert_b(), &boite_b()).unwrap();
    assert_ne!(ouvrir_demande(&b, &autre, &boite_b()).unwrap().1, e1);
}
