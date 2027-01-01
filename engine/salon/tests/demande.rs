// Demande de contact scellée, clé de demandes tournante et certifiée, entrée d'annuaire signée et
// invitation QR (conception messagerie 2026-12-14 §6). Vecteurs communs :
// engine/vectors/demande-v3.json, PRODUIT PAR CE MOTEUR, rejoué par le site, les apps et le
// serveur Go (sections `entrees`, `cles_demandes`, `refus_cle_demandes`, `cles_jetons`, `boites`).
//
// Régénérer (après un changement voulu, relu) :
//   SHH_GEN_DEMANDE=1 cargo test -p shhdrop-salon --test demande
// Le scellement HPKE tire son aléa d'encapsulation dans le fournisseur (aucun aléa injectable sans
// la feature de test de hpke-rs, jamais activée) : les demandes scellées (`ouvertures`, et celle de
// l'ancien format dans `refus_ouverture`) sont tirées une fois à la génération, puis gardées. Sans
// la variable, `vecteurs_demande` refait tout le reste (trousseaux, clés, certificats, entrées,
// QR, messages, refus) et reprend les demandes scellées du fichier : il échoue si le fichier n'est
// plus exactement celui que produit le moteur, puis ouvre chaque demande scellée et vérifie son
// contenu et son empreinte. HMAC, l'énoncé du certificat, l'entrée d'annuaire (signée ici par
// ed25519-dalek directement, comme le fait le serveur), la boîte, l'état gardé du trousseau et la
// forme du QR sont recalculés à part, sans le code du moteur.
use ed25519_dalek::{Signer, SigningKey};
use openmls_rust_crypto::RustCrypto;
use openmls_traits::crypto::OpenMlsCrypto;
use openmls_traits::types::Ciphersuite;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use shhdrop_core::aes::CleAes;
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::kdf::{hkdf, sha256};
use shhdrop_salon::{
    CleDemandes, CleIdentite, Demande, GARDE_CLE_JOURS, INFO_DEMANDE, MESSAGE_DEMANDE_MAX,
    PREFIXE_QR, PSEUDO_ENTREE_MAX, Parle, ROTATION_CLE_JOURS, TAILLE_CLE_DEMANDES, TAILLE_DEMANDE,
    TOLERANCE_JOURS, Trousseau, VALIDITE_CLE_JOURS, boite_demandes, invitation_qr, jeton_lien,
    jeton_qr, lire_entree_signee, lire_invitation_qr, lire_lien, message_demande, ouvrir_lien,
    preuve_qr, sceller_demande, sceller_lien, verifier_cle_demandes, verifier_cle_jetons,
    verifier_demande, verifier_preuve_qr,
};

const FILE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../vectors/demande-v3.json");

/// Clair : 16 384 − 1 120 (enc X-Wing) − 16 (étiquette AES-256-GCM).
const TAILLE_CLAIR: usize = 15_248;
/// Octets fixes du clair : version (1) ‖ ik (32) ‖ présence (1) ‖ preuve QR (32) ‖ 3 × u16.
const EN_TETE_CLAIR: usize = 140;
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

/// `IK` du destinataire des vecteurs (« graine/b »).
fn ik_b() -> [u8; 32] {
    cle("graine/b").ik()
}

/// Trousseau de l'expéditeur des vecteurs : une clé, du jour `JOUR`.
fn trousseau_a() -> Trousseau {
    Trousseau::nouveau(&derive("alea/a0"), JOUR)
}

/// Trousseau du destinataire avant sa rotation : une clé, du jour `JOUR` − 7.
fn trousseau_b_avant() -> Trousseau {
    Trousseau::nouveau(&derive("alea/b0"), JOUR - 7)
}

/// Trousseau du destinataire : clé courante du jour `JOUR`, publiée ce jour-là, et l'ancienne.
fn trousseau_b() -> Trousseau {
    let mut t = trousseau_b_avant();
    assert!(t.tourner(&derive("alea/b1"), JOUR));
    t.publiee(JOUR);
    t
}

/// Trousseau du destinataire 32 jours plus tard : l'ancienne clé est effacée.
fn trousseau_b_apres() -> Trousseau {
    let mut t = trousseau_b();
    assert!(t.tourner(&derive("alea/b2"), JOUR + 32));
    t
}

fn cd_a() -> CleDemandes {
    trousseau_a()
        .cle_certifiee(&cle("graine/a"), &boite_a())
        .unwrap()
}

/// Clé de demandes courante du destinataire (jour `JOUR`).
fn cd_b() -> CleDemandes {
    trousseau_b()
        .cle_certifiee(&cle("graine/b"), &boite_b())
        .unwrap()
}

/// Ancienne clé de demandes du destinataire (jour `JOUR` − 7).
fn cd_b_ancienne() -> CleDemandes {
    trousseau_b_avant()
        .cle_certifiee(&cle("graine/b"), &boite_b())
        .unwrap()
}

fn trousseau_de(v: &Value) -> Trousseau {
    Trousseau::importer(&unhex(s(v))).unwrap()
}

fn cle_demandes_de(c: &Value) -> CleDemandes {
    CleDemandes {
        cle: unhex(s(&c["cle_demandes"])),
        jour: jour_de(&c["jour"]),
        cert: arr(&c["sig"]),
    }
}

/// Scelle un clair sans le moteur (HPKE de la suite 0x0011), sous l'`info` donnée.
fn sceller_a_part(clair: &[u8], pk: &[u8], info: &[u8], boite: &[u8; 16]) -> Vec<u8> {
    let suite = Ciphersuite::MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519;
    let ct = RustCrypto::default()
        .hpke_seal(suite.hpke_config(), pk, info, boite, clair)
        .unwrap();
    [ct.kem_output.as_slice(), ct.ciphertext.as_slice()].concat()
}

/// Boîte de demandes de l'expéditeur des vecteurs.
fn boite_a() -> [u8; 16] {
    boite_demandes(&derive("boite/a"))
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

/// La même entrée, marquée jetable et signée de nouveau.
fn jetable(mut o: Vec<u8>) -> Vec<u8> {
    o.truncate(o.len() - 64);
    o[0] |= 0x80;
    let sig = serveur().sign(&[&b"shhgone/v1/annuaire"[..], &o].concat());
    [&o[..], &sig.to_bytes()].concat()
}

/// Énoncé du certificat de la clé de demandes, écrit à part.
fn enonce_cle(boite: &[u8; 16], jour: u32, pk: &[u8]) -> Vec<u8> {
    [
        &b"shhgone/v4/cle-demandes"[..],
        boite,
        &jour.to_be_bytes(),
        pk,
    ]
    .concat()
}

// ------------------------------------------------------------------------- sections

fn constants() -> Value {
    json!({
        "etiquette_annuaire": "shhgone/v1/annuaire",
        "etiquette_boite": "shhgone/v1/boite-demandes",
        "etiquette_cle_demandes": "shhgone/v4/cle-demandes",
        "etiquette_cle_jetons": "shhgone/v1/cle-jetons",
        "etiquette_preuve_qr": "shhgone/v1/demande/qr",
        "garde_cle_jours": GARDE_CLE_JOURS,
        "info_demande": String::from_utf8(INFO_DEMANDE.to_vec()).unwrap(),
        "message_max_graphemes": MESSAGE_DEMANDE_MAX,
        "message_max_octets": 3500,
        "prefixe_qr": PREFIXE_QR,
        "pseudo_entree_max_octets": PSEUDO_ENTREE_MAX,
        "rotation_cle_jours": ROTATION_CLE_JOURS,
        "suite": "0x0011",
        "taille_clair": TAILLE_CLAIR,
        "taille_cle_demandes": TAILLE_CLE_DEMANDES,
        "taille_demande": TAILLE_DEMANDE,
        "taille_en_tete_clair": EN_TETE_CLAIR,
        "taille_enc": 1120,
        "taille_qr_octets": 64,
        "tolerance_jours": TOLERANCE_JOURS,
        "validite_cle_jours": VALIDITE_CLE_JOURS,
        "version_clair": 2,
        "version_trousseau": 1,
    })
}

/// Clé de demandes certifiée, jugée pour la boîte `boite` au jour `auj` de l'appareil.
fn cas_cle(label: &str, ik: &[u8; 32], c: &CleDemandes, boite: &[u8; 16], auj: u32) -> Value {
    let mut o = Map::new();
    o.insert("label".into(), label.into());
    o.insert("ik".into(), hex(ik).into());
    o.insert("cle_demandes".into(), hex(&c.cle).into());
    o.insert("boite".into(), hex(boite).into());
    o.insert("jour".into(), c.jour.into());
    o.insert("sig".into(), hex(&c.cert).into());
    o.insert("auj".into(), auj.into());
    if let Err(e) = verifier_cle_demandes(ik, c, boite, auj) {
        o.insert("error".into(), e.to_string().into());
    }
    Value::Object(o)
}

/// Clés de demandes bien certifiées : acceptées du jour de l'appareil − 31 à + 1, sinon
/// « cle_demandes_perimee ».
fn cles_demandes() -> Value {
    let (a, b) = (cle("graine/a"), cle("graine/b"));
    let (ca, cb, cv) = (cd_a(), cd_b(), cd_b_ancienne());
    let (ax, bx) = (boite_a(), boite_b());
    let fin = Trousseau::nouveau(&derive("alea/a0"), u32::MAX)
        .cle_certifiee(&a, &boite_a())
        .unwrap();
    json!([
        cas_cle("a", &a.ik(), &ca, &ax, JOUR),
        cas_cle("b", &b.ik(), &cb, &bx, JOUR),
        cas_cle("b_ancienne", &b.ik(), &cv, &bx, JOUR),
        cas_cle("du_lendemain", &a.ik(), &ca, &ax, JOUR - 1),
        cas_cle("de_30_jours", &a.ik(), &ca, &ax, JOUR + 30),
        cas_cle("de_31_jours", &a.ik(), &ca, &ax, JOUR + 31),
        cas_cle("jour_max", &a.ik(), &fin, &ax, u32::MAX),
        cas_cle("du_surlendemain", &a.ik(), &ca, &ax, JOUR - 2),
        cas_cle("de_32_jours", &a.ik(), &ca, &ax, JOUR + 32),
        cas_cle("jour_max_vue_du_jour_zero", &a.ik(), &fin, &ax, 0),
        cas_cle("vue_du_jour_max", &a.ik(), &ca, &ax, u32::MAX),
    ])
}

/// Certificat de clé de demandes refusé (`cle_demandes_invalide`), au jour de la clé.
fn refus_cle_demandes() -> Value {
    let (a, b) = (cle("graine/a"), cle("graine/b"));
    let (ca, cb) = (cd_a(), cd_b());
    let avec = |f: &dyn Fn(&mut CleDemandes)| {
        let mut c = ca.clone();
        f(&mut c);
        c
    };
    let mut hors_courbe = [0u8; 32];
    hors_courbe[0] = 2;
    // Point neutre (petit ordre) et R = B, S = 1 : [S]B − [k]A = B pour tout message. Une vérification Ed25519 sans
    // contrôle de petit ordre (ed25519.Verify de Go) l'accepte : le serveur doit le refuser comme verify_strict.
    let mut neutre = [0u8; 32];
    neutre[0] = 1;
    let mut sig_neutre = [0x66u8; 64];
    sig_neutre[0] = 0x58;
    sig_neutre[32..].fill(0);
    sig_neutre[32] = 1;
    let sk_a = SigningKey::from_bytes(&derive("graine/a"));
    let boite = boite_a();
    // Anciens formats sur la clé actuelle : version 2 (sans jour), version 3 (sans boîte).
    let sig_v2 = sk_a
        .sign(&[&b"shhgone/v2/cle-demandes"[..], &ca.cle].concat())
        .to_bytes();
    let sig_v3 = sk_a
        .sign(
            &[
                &b"shhgone/v3/cle-demandes"[..],
                &ca.jour.to_be_bytes(),
                &ca.cle,
            ]
            .concat(),
        )
        .to_bytes();
    // Étiquette de la version 4 sans le jour, puis sans la boîte.
    let sig_sans_jour = sk_a
        .sign(&[&b"shhgone/v4/cle-demandes"[..], &boite, &ca.cle].concat())
        .to_bytes();
    let sig_sans_boite = sk_a
        .sign(
            &[
                &b"shhgone/v4/cle-demandes"[..],
                &ca.jour.to_be_bytes(),
                &ca.cle,
            ]
            .concat(),
        )
        .to_bytes();
    let cas: Vec<(&str, [u8; 32], CleDemandes)> = vec![
        ("certificat_version_2", a.ik(), avec(&|c| c.cert = sig_v2)),
        (
            "certificat_sans_jour",
            a.ik(),
            avec(&|c| c.cert = sig_sans_jour),
        ),
        ("certificat_version_3", a.ik(), avec(&|c| c.cert = sig_v3)),
        (
            "certificat_sans_boite",
            a.ik(),
            avec(&|c| c.cert = sig_sans_boite),
        ),
        ("boite_autre", a.ik(), ca.clone()),
        ("jour_autre", a.ik(), avec(&|c| c.jour += 1)),
        ("sig_autre_ik", a.ik(), avec(&|c| c.cert = cb.cert)),
        ("cle_autre_ik", a.ik(), avec(&|c| c.cle = cb.cle.clone())),
        ("ik_attendue_autre", b.ik(), ca.clone()),
        ("cle_modifiee", a.ik(), avec(&|c| c.cle[600] ^= 1)),
        ("sig_modifiee", a.ik(), avec(&|c| c.cert[63] ^= 1)),
        (
            "cle_courte",
            a.ik(),
            avec(&|c| c.cle.drain(..1).for_each(drop)),
        ),
        ("cle_longue", a.ik(), avec(&|c| c.cle.push(0))),
        ("ik_hors_courbe", hors_courbe, ca.clone()),
        ("ik_petit_ordre", neutre, avec(&|c| c.cert = sig_neutre)),
    ];
    Value::Array(
        cas.into_iter()
            .map(|(label, ik, c)| {
                let boite = if label == "boite_autre" {
                    boite_b()
                } else {
                    boite
                };
                let v = cas_cle(label, &ik, &c, &boite, c.jour);
                assert_eq!(v["error"], "cle_demandes_invalide", "{label}");
                v
            })
            .collect(),
    )
}

/// Une étape de la vie d'un trousseau : `nouveau`, `tourner` ou `publiee` au jour `jour` ;
/// `alea` : aléa donné (utilisé seulement si une clé est faite) ; `tourne` : une clé a été faite ;
/// `etat` : état gardé après l'étape ; `a_publier` ; `cle` : clé courante certifiée par
/// « graine/b ».
fn rotation() -> Value {
    let b = cle("graine/b");
    let j = JOUR - 7;
    let etapes: [(&str, &str, u32); 12] = [
        ("nouveau", "alea/b0", j),
        ("tourner", "alea/r1", j + 6),
        ("tourner", "alea/b1", j + 7),
        ("tourner", "alea/r2", j + 7),
        ("publiee", "", j + 9),
        ("tourner", "alea/r3", j + 14),
        ("tourner", "alea/r4", j + 40),
        ("publiee", "", j + 40),
        ("tourner", "alea/r5", j + 41),
        ("tourner", "alea/r6", j + 71),
        ("tourner", "alea/r7", j + 72),
        ("tourner", "alea/r8", j + 38),
    ];
    let mut t: Option<Trousseau> = None;
    Value::Array(
        etapes
            .into_iter()
            .map(|(op, alea, jour)| {
                let mut o = Map::new();
                o.insert("op".into(), op.into());
                o.insert("jour".into(), jour.into());
                match op {
                    "nouveau" => {
                        o.insert("alea".into(), hex(&derive(alea)).into());
                        t = Some(Trousseau::nouveau(&derive(alea), jour));
                    }
                    "tourner" => {
                        o.insert("alea".into(), hex(&derive(alea)).into());
                        let tourne = t.as_mut().unwrap().tourner(&derive(alea), jour);
                        o.insert("tourne".into(), tourne.into());
                    }
                    _ => t.as_mut().unwrap().publiee(jour),
                }
                let t = t.as_ref().unwrap();
                let c = t.cle_certifiee(&b, &boite_b()).unwrap();
                o.insert("etat".into(), hex(&t.exporter()).into());
                o.insert("a_publier".into(), t.a_publier().into());
                o.insert(
                    "cle".into(),
                    json!({"jour": c.jour, "cle_demandes": hex(&c.cle), "sig": hex(&c.cert)}),
                );
                Value::Object(o)
            })
            .collect(),
    )
}

/// États gardés refusés (`etat_illisible`).
fn refus_trousseau() -> Value {
    let e = trousseau_b().exporter().to_vec();
    let avec = |f: &dyn Fn(&mut Vec<u8>)| {
        let mut x = e.clone();
        f(&mut x);
        x
    };
    let cas: Vec<(&str, Vec<u8>)> = vec![
        ("vide", vec![]),
        ("version_seule", vec![1]),
        ("aucune_cle", vec![1, 0]),
        ("version_2", avec(&|x| x[0] = 2)),
        ("court", avec(&|x| x.truncate(x.len() - 1))),
        ("long", avec(&|x| x.push(0))),
        ("une_cle_de_moins_annoncee", avec(&|x| x[1] = 1)),
        ("une_cle_de_plus_annoncee", avec(&|x| x[1] = 3)),
        (
            "courante_remplacee",
            avec(&|x| x[38..42].copy_from_slice(&JOUR.to_be_bytes())),
        ),
    ];
    Value::Array(
        cas.into_iter()
            .map(|(label, o)| {
                let e = match Trousseau::importer(&o) {
                    Err(e) => e.to_string(),
                    Ok(_) => panic!("{label} accepté"),
                };
                json!({"label": label, "etat": hex(&o), "error": e})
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
    let cas: Vec<(&str, Vec<u8>)> = vec![
        ("chloe", entree("Chloé".as_bytes(), &ik, JOUR)),
        ("un_octet", entree(b"a", &ik, 0)),
        ("64_octets", entree(p64.as_bytes(), &ik, u32::MAX)),
        ("jetable", jetable(entree(b"velo", &ik, JOUR))),
    ];
    let liste: Vec<Value> = cas
        .into_iter()
        .map(|(label, o)| {
            let e = lire_entree_signee(&o, &serveur().verifying_key().to_bytes()).unwrap();
            json!({
                "label": label,
                "pseudo_hex": hex(e.pseudo.as_bytes()),
                "ik": hex(&e.ik),
                "jour": e.jour,
                "jetable": e.jetable,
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
        ("marque_enlevee", {
            let mut f = jetable(o.clone());
            f[0] ^= 0x80;
            f
        }),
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
    let mut o = json!({
        "ik": hex(&d.ik),
        "parle": hex(&d.parle.octets()),
        "entree_signee": hex(&d.entree_signee),
        "welcome": hex(&d.welcome),
        "message_hex": hex(d.message.as_bytes()),
        "preuve_qr": d.preuve_qr.map(|p| hex(&p)),
    });
    if let Some(v) = &d.vignette {
        o["vignette"] = hex(v).into();
    }
    o
}

fn demande_de(v: &Value) -> Demande {
    Demande {
        ik: arr(&v["ik"]),
        parle: Parle::lire(&unhex(s(&v["parle"])).try_into().unwrap()),
        entree_signee: unhex(s(&v["entree_signee"])),
        welcome: unhex(s(&v["welcome"])),
        message: String::from_utf8(unhex(s(&v["message_hex"]))).unwrap(),
        preuve_qr: v["preuve_qr"].as_str().map(|_| arr(&v["preuve_qr"])),
        vignette: v["vignette"].as_str().map(unhex),
        age: None,
    }
}

/// Demandes à sceller (pour la clé de demandes de « graine/b »).
fn demandes() -> Vec<(&'static str, Demande)> {
    let ik_a = cle("graine/a").ik();
    let parle = Parle::signer(&cle("graine/a"), JOUR, &cle("graine/b").ik());
    let simple = Demande {
        ik: ik_a,
        parle: parle.clone(),
        entree_signee: entree("Chloé".as_bytes(), &ik_a, JOUR),
        welcome: octets("welcome/a", 3_000),
        message: "Salut, c'est Chloé 👋".into(),
        preuve_qr: None,
        vignette: None,
        age: None,
    };
    let qr = Demande {
        ik: ik_a,
        parle: parle.clone(),
        entree_signee: entree("Chloé".as_bytes(), &ik_a, JOUR),
        welcome: octets("welcome/q", 2_500),
        message: "vu au café".into(),
        preuve_qr: Some(preuve_qr(&seize("secret/a"), &ik_a)),
        vignette: None,
        age: None,
    };
    let sans = Demande {
        ik: ik_a,
        parle: parle.clone(),
        entree_signee: vec![],
        welcome: octets("welcome/b", 1),
        message: String::new(),
        preuve_qr: None,
        vignette: None,
        age: None,
    };
    // Clair rempli à l'octet près : 200 « é » (400 octets), Welcome du reste.
    let message = "é".repeat(200);
    let entree_c = entree("b".repeat(64).as_bytes(), &ik_a, JOUR);
    let pleine = Demande {
        ik: ik_a,
        parle,
        welcome: octets(
            "welcome/c",
            TAILLE_CLAIR - EN_TETE_CLAIR - entree_c.len() - message.len(),
        ),
        entree_signee: entree_c,
        message,
        preuve_qr: Some(preuve_qr(&seize("secret/b"), &ik_a)),
        vignette: None,
        age: None,
    };
    let vignette = Demande {
        vignette: Some([&[0xFF, 0xD8, 0xFF][..], &octets("vignette/a", 3_000)].concat()),
        ..simple.clone()
    };
    vec![
        ("simple", simple),
        ("avec_preuve_qr", qr),
        ("sans_message_ni_entree", sans),
        ("pleine", pleine),
        ("avec_vignette", vignette),
    ]
}

/// Demande scellée gardée dans le fichier (`ancien`), section `section`, cas `label`.
fn gardee(ancien: Option<&Value>, section: &str, label: &str) -> Option<Vec<u8>> {
    ancien
        .and_then(|a| a[section].as_array())
        .and_then(|l| l.iter().find(|o| o["label"] == label))
        .and_then(|o| o["blob_b64u"].as_str())
        .map(|b| unb64u(b).unwrap())
}

/// Demandes scellées : reprises du fichier (`ancien`) si présentes, sinon scellées maintenant,
/// pour la clé courante du destinataire ; la dernière (`ancienne_cle`), pour sa clé d'avant la
/// rotation, 7 jours plus tôt. Toutes s'ouvrent avec son trousseau (`trousseau`).
/// ALÉATOIRES : un rejeu les ouvre, il ne doit jamais les resceller pour comparer.
fn ouvertures(ancien: Option<&Value>) -> Value {
    let (_, simple) = demandes().remove(0);
    let cas = demandes()
        .into_iter()
        .map(|(l, d)| (l, d, cd_b(), JOUR))
        .chain([("ancienne_cle", simple, cd_b_ancienne(), JOUR - 7)]);
    Value::Array(
        cas.map(|(label, d, c, auj)| {
            let blob = gardee(ancien, "ouvertures", label).unwrap_or_else(|| {
                sceller_demande(&d, &ik_b(), &c, &boite_b(), auj)
                    .unwrap()
                    .to_vec()
            });
            json!({
                "label": label,
                "trousseau": hex(&trousseau_b().exporter()),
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

/// Ouverture refusée (`demande_invalide`) avec le trousseau `trousseau` : demande scellée
/// n° `ouverture`, un octet changé (`xor_octet` : indice, `xor` : masque), ou tronquée / allongée
/// de zéros (`longueur`), ou ouverte par un autre compte, par le trousseau d'avant la rotation,
/// par celui qui a effacé l'ancienne clé, ou relevée dans une autre boîte (demande recopiée sous
/// un autre compte) ; ou demande de l'ancien format (`blob_b64u`, `info` de la version 2, pour la
/// clé courante : ALÉATOIRE, gardée comme les ouvertures).
fn refus_ouverture(ancien: Option<&Value>) -> Value {
    let b = hex(&trousseau_b().exporter());
    let mut v = vec![
        json!({"label": "autre_compte", "ouverture": 0, "trousseau": hex(&trousseau_a().exporter())}),
        json!({"label": "autre_boite", "ouverture": 0, "boite": hex(&boite_demandes(&derive("boite/a")))}),
        json!({"label": "avant_la_rotation", "ouverture": 0, "trousseau": hex(&trousseau_b_avant().exporter())}),
        json!({"label": "ancienne_cle_effacee", "ouverture": 5, "trousseau": hex(&trousseau_b_apres().exporter())}),
    ];
    for (label, i, x) in [
        ("enc_premier", 0, 1),
        ("enc_dernier", 1119, 1),
        ("enc_dernier_bit_haut", 1119, 0x80),
        ("chiffre_premier", 1120, 1),
        ("chiffre_milieu", 8192, 1),
        ("etiquette_dernier", TAILLE_DEMANDE - 1, 1),
    ] {
        v.push(json!({"label": label, "ouverture": 0, "xor_octet": i, "xor": x}));
    }
    for (label, n) in [
        ("vide", 0),
        ("court", TAILLE_DEMANDE - 1),
        ("long", TAILLE_DEMANDE + 1),
    ] {
        v.push(json!({"label": label, "ouverture": 0, "longueur": n}));
    }
    let v2 = gardee(ancien, "refus_ouverture", "format_version_2").unwrap_or_else(|| {
        let mut clair = vec![1u8];
        clair.extend_from_slice(&cle("graine/a").ik());
        clair.extend_from_slice(&[0; 33]);
        clair.extend_from_slice(&[0, 0, 0, 1, 0x57, 0, 0]);
        clair.resize(TAILLE_CLAIR, 0);
        sceller_a_part(
            &clair,
            &cd_b().cle,
            b"shhgone/v2/demande/scellee",
            &boite_b(),
        )
    });
    v.push(json!({"label": "format_version_2", "blob_b64u": b64u(&v2)}));
    for c in &mut v {
        if c.get("trousseau").is_none() {
            c["trousseau"] = b.clone().into();
        }
        if c.get("boite").is_none() {
            c["boite"] = hex(&boite_b()).into();
        }
        c["error"] = "demande_invalide".into();
    }
    Value::Array(v)
}

/// Cas de scellement refusé vers la boîte de B (`boite_autre` : vers celle de A) : étiquette, demande, `IK` attendue, clé
/// de demandes, jour de l'appareil.
type CasScellement = (&'static str, Demande, [u8; 32], CleDemandes, u32);

/// Scellement refusé avant tout chiffrement (donc déterministe). La clé est vérifiée en premier
/// (`cle_demandes_invalide`) : clé substituée par le serveur, certificat d'une autre `IK`, d'un
/// autre jour ou de l'ancien format, taille fausse ; puis son âge (`cle_demandes_perimee`).
fn refus_scellement() -> Value {
    let a = cle("graine/a");
    let (ik, cb, ca) = (ik_b(), cd_b(), cd_a());
    let avec = |f: &dyn Fn(&mut CleDemandes)| {
        let mut c = cb.clone();
        f(&mut c);
        c
    };
    let (_, base) = demandes().remove(0);
    let (_, mut pleine) = demandes().remove(3);
    pleine.welcome.push(0x00);
    let sig_v2 = SigningKey::from_bytes(&derive("graine/b"))
        .sign(&[&b"shhgone/v2/cle-demandes"[..], &cb.cle].concat())
        .to_bytes();
    let cas: Vec<CasScellement> = vec![
        ("un_octet_de_trop", pleine, ik, cb.clone(), JOUR),
        (
            "welcome_vide",
            Demande {
                welcome: vec![],
                ..base.clone()
            },
            ik,
            cb.clone(),
            JOUR,
        ),
        (
            "message_trop_long",
            Demande {
                message: "a".repeat(201),
                ..base.clone()
            },
            ik,
            cb.clone(),
            JOUR,
        ),
        (
            "message_lien",
            Demande {
                message: "www.exemple.fr".into(),
                ..base.clone()
            },
            ik,
            cb.clone(),
            JOUR,
        ),
        (
            "certificat_faux",
            base.clone(),
            ik,
            avec(&|c| c.cert[0] ^= 1),
            JOUR,
        ),
        (
            "certificat_version_2",
            base.clone(),
            ik,
            avec(&|c| c.cert = sig_v2),
            JOUR,
        ),
        (
            "jour_modifie",
            base.clone(),
            ik,
            avec(&|c| c.jour -= 1),
            JOUR,
        ),
        ("cle_substituee", base.clone(), ik, ca.clone(), JOUR),
        (
            "cle_substituee_cert_b",
            base.clone(),
            ik,
            avec(&|c| c.cle = ca.cle.clone()),
            JOUR,
        ),
        ("ik_attendue_autre", base.clone(), a.ik(), cb.clone(), JOUR),
        ("boite_autre", base.clone(), ik, cb.clone(), JOUR),
        (
            "cle_courte",
            base.clone(),
            ik,
            avec(&|c| c.cle.drain(..1).for_each(drop)),
            JOUR,
        ),
        (
            "cle_longue",
            base.clone(),
            ik,
            avec(&|c| c.cle.push(0)),
            JOUR,
        ),
        ("cle_de_32_jours", base.clone(), ik, cb.clone(), JOUR + 32),
        ("cle_du_surlendemain", base, ik, cb.clone(), JOUR - 2),
    ];
    Value::Array(
        cas.into_iter()
            .map(|(label, d, ik, c, auj)| {
                let boite = if label == "boite_autre" {
                    boite_a()
                } else {
                    boite_b()
                };
                json!({
                    "label": label,
                    "demande": demande_json(&d),
                    "ik": hex(&ik),
                    "cle_demandes": hex(&c.cle),
                    "jour": c.jour,
                    "sig": hex(&c.cert),
                    "boite": hex(&boite),
                    "auj": auj,
                    "error": sceller_demande(&d, &ik, &c, &boite, auj).unwrap_err().to_string(),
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
                    "jeton_qr": hex(&jeton_qr(&secret)),
                })
            })
            .collect(),
    )
}

/// `bloc` : 80 octets rendus par le serveur ; ceux des refus gardent le même lien.
fn liens() -> Value {
    let (c, sb) = (cle("graine/a"), derive("boite/a"));
    let (boite, alea) = (boite_demandes(&sb), seize("lien/a"));
    let l = sceller_lien(&c, &boite, &alea).unwrap();
    let autre = sceller_lien(&c, &boite, &seize("lien/b")).unwrap();
    let mut altere = l.bloc;
    altere[0] ^= 1;
    json!({
        "graine": hex(&derive("graine/a")),
        "boite": hex(&boite),
        "tirage": hex(&alea),
        "lien": b64u(&*l.secret),
        "jeton": hex(&l.jeton),
        "bloc": hex(&l.bloc),
        "refus_bloc": {
            "altere": hex(&altere),
            "autre_lien": hex(&autre.bloc),
            "court": hex(&l.bloc[1..]),
            "long": hex(&[&l.bloc[..], &[0]].concat()),
        },
    })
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
Clé de demandes (tournante) : paire X-Wing tirée au hasard, jamais de la graine d'identité : DeriveKeyPair(aléa) du KEM de la suite MLS 0x0011 (hpke-rs 0.8.3, draft-ietf-hpke-pq : graine X-Wing = SHAKE256(aléa ‖ « HPKE-v1 » ‖ « KEM » ‖ 0x647a ‖ 0x000d ‖ « DeriveKeyPair » ‖ 0x0020, 32)), aléa de 32 octets donné par l'appelant ; clé publique 1 216 octets. \
Certificat de la clé de demandes : sig = Ed25519(IK, « shhgone/v4/cle-demandes » ‖ boîte de demandes (16) ‖ jour de création (u32 gros-boutiste, jours depuis 1970 UTC) ‖ clé de demandes), vérifié par verify_strict avec l'IK attendue et la boîte où la demande ira par sceller_demande lui-même (sceller_demande(demande, ik_b, cle_b = { clé, jour, sig }, boite_b, auj), avant tout autre contrôle) ; clé de 1 216 octets exactement ; sinon « cle_demandes_invalide » ; puis âge au jour auj de l'appareil qui scelle : auj − 31 ≤ jour ≤ auj + 1 (30 jours de validité, 1 jour d'écart d'horloge), sinon « cle_demandes_perimee » (cles_demandes ; refus_cle_demandes). Le serveur refuse à l'écriture une clé de plus de 8 jours ou de plus d'un jour dans l'avenir. \
Trousseau (rotation, refus_trousseau) : clés d'un compte, la courante d'abord. tourner(aléa, auj) efface les anciennes dont la remplaçante est publiée depuis plus de 31 jours (auj > jour de publication + 31), puis fait une nouvelle clé courante du jour auj si auj ≥ jour de la courante + 7, ou si la courante est datée de plus d'un jour dans l'avenir (jour > auj + 1) ; publiee(auj) note la publication pour les anciennes qui l'attendaient ; une ancienne dont la remplaçante n'est pas publiée n'est jamais effacée. État gardé : 0x01 ‖ nombre de clés (u8, 1 à 255) ‖ par clé : aléa (32) ‖ jour (u32 gros-boutiste) ‖ jour de publication de la remplaçante (u32, 0xFFFFFFFF : pas encore ; toujours pour la courante) ; sinon « etat_illisible ». Une demande s'ouvre par la courante puis par les anciennes gardées. \
Boîte de demandes : SHA-256(« shhgone/v1/boite-demandes » ‖ s_boite (32))[..16]. \
Entrée d'annuaire signée par le serveur : longueur du pseudo (u8, 1 à 64, bit haut 0x80 posé pour une identité jetable) ‖ pseudo (UTF-8) ‖ ik (32) ‖ jour (u32 gros-boutiste) ‖ sig (64), sig = Ed25519(clé du serveur, « shhgone/v1/annuaire » ‖ longueur ‖ pseudo ‖ ik ‖ jour), verify_strict ; pseudo refusé si preparer_texte le changerait ou s'il garde un contrôle ; sinon « entree_invalide ». verifier_demande(demande, cle_serveur, jour_depot) : entrée valide ET entrée.ik = demande.ik ET jour_depot − 2 ≤ jour de l'entrée ≤ jour_depot + 1 (jour du dépôt, rendu par le relevé de la boîte) ; entrée vide, fausse ou hors d'âge : même erreur, la demande reste affichée « non vérifié ». \
Clé de jetons de l'annuaire (recherche : sorte 1, demande : sorte 2) : sig = Ed25519(clé du serveur, « shhgone/v1/cle-jetons » ‖ sorte (u8) ‖ jour (u32 gros-boutiste) ‖ SPKI), verify_strict ; sinon « cle_jetons_invalide ». \
Preuve QR = HMAC-SHA-256(clé = secret du QR (16), « shhgone/v1/demande/qr » ‖ ik de l'expéditeur). \
Demande scellée (16 384 octets) : enc (1 120) ‖ chiffré (15 264), HPKE RFC 9180 mode base, KEM X-Wing, KDF HKDF-SHA-384, AEAD AES-256-GCM, info « shhgone/v3/demande/scellee », AAD = identifiant (16) de la boîte de demandes où elle est déposée (une demande recopiée dans la boîte d'un autre compte ne s'ouvre pas). \
Clair (15 248 octets) : version (0x01) ‖ ik (32) ‖ présence de la preuve QR (0 ou 1) ‖ preuve (32, zéros si absente) ‖ u16 gros-boutiste + entrée signée ‖ u16 + Welcome ‖ u16 + message UTF-8 ‖ (facultatif, D42-253 : u16 + vignette du profil) ‖ zéros. Vignette : JPEG (ff d8 ff) ou WebP (« RIFF », 4 octets, « WEBP »), 7 500 octets au plus, sinon ignorée. Lecture stricte (version, présence, preuve nulle si absente, longueurs, zéros, Welcome non vide, message déjà conforme), sinon « demande_invalide ». La demande ouverte n'est authentifiée qu'après verifier_demande ET l'entrée dans la conversation par le Welcome avec ik_attendue = ik. \
Empreinte = SHA-256(16 384 octets scellés). \
Message : vide (aucun) ou règle du texte du salon (preparer_texte : NFC, contrôles sauf \\n, inversions de sens et étiquettes retirés, NFC, blancs rognés, 3 500 octets au plus), puis « texte_invalide » s'il reste un contrôle (\\n), « lien_interdit » si la forme NFKC en minuscules contient « :// » ou « www. », « texte_trop_long » au-delà de 200 graphèmes (UAX #29). \
Invitation QR : « shg1: » ‖ base64url sans bourrage (strict) de ik (32) ‖ boîte (16) ‖ secret (16) = 64 octets ; lecture : préfixe exact, 64 octets pile, ik point de la courbe, sinon « invitation_invalide ». \
Les demandes scellées (ouvertures, et format_version_2 de refus_ouverture) sont ALÉATOIRES (aléa HPKE non injectable) : tirées une fois puis gardées ; un rejeu les ouvre et ne doit jamais les resceller pour comparer. Le reste est refait à l'identique. Versions d'avant (demande-v1.json, demande-v2.json : clé tirée de la graine d'identité, certificat sans jour) retirées le 24 décembre 2026 : leurs certificats et leurs demandes sont refusés. Entrées fixes : SHA-256(UTF-8(« shhgone/vecteurs/demande-v1/ » + étiquette)), répété pour les octets plus longs, 16 premiers octets pour les secrets. Hex minuscule ; voir engine/vectors/README.md."
            .into(),
    );
    m.insert("constants".into(), constants());
    m.insert("cles_demandes".into(), cles_demandes());
    m.insert("refus_cle_demandes".into(), refus_cle_demandes());
    m.insert("rotation".into(), rotation());
    m.insert("refus_trousseau".into(), refus_trousseau());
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
    m.insert("refus_ouverture".into(), refus_ouverture(ancien));
    m.insert("refus_scellement".into(), refus_scellement());
    m.insert("qr".into(), qr());
    m.insert("refus_qr".into(), refus_qr());
    m.insert("lien".into(), liens());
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
    let fichier = std::fs::read_to_string(FILE).expect("demande-v3.json (SHH_GEN_DEMANDE=1)");
    let v: Value = serde_json::from_str(&fichier).unwrap();
    assert_eq!(
        fichier,
        text(&build(Some(&v))),
        "demande-v3.json n'est plus celui du moteur"
    );

    // Rejeu à partir des seules entrées.
    for c in v["cles_demandes"].as_array().unwrap() {
        let (ik, k, auj) = (arr(&c["ik"]), cle_demandes_de(c), jour_de(&c["auj"]));
        let boite = arr(&c["boite"]);
        match verifier_cle_demandes(&ik, &k, &boite, auj) {
            Ok(()) => assert!(c.get("error").is_none(), "{}", c["label"]),
            Err(e) => assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]),
        }
        // Signature vérifiée à part sur l'énoncé écrit à la main ; fenêtre recalculée à part.
        ed25519_dalek::VerifyingKey::from_bytes(&ik)
            .unwrap()
            .verify_strict(
                &enonce_cle(&boite, k.jour, &k.cle),
                &ed25519_dalek::Signature::from_bytes(&k.cert),
            )
            .unwrap();
        let (j, a) = (i64::from(k.jour), i64::from(auj));
        assert_eq!(
            (a - 31..=a + 1).contains(&j),
            c.get("error").is_none(),
            "{}",
            c["label"]
        );
    }
    for c in v["refus_cle_demandes"].as_array().unwrap() {
        let (ik, boite) = (arr(&c["ik"]), arr(&c["boite"]));
        let e = verifier_cle_demandes(&ik, &cle_demandes_de(c), &boite, jour_de(&c["auj"]))
            .unwrap_err();
        assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]);
    }
    let b = cle("graine/b");
    let mut t: Option<Trousseau> = None;
    let mut attendu: Vec<u8> = Vec::new();
    for c in v["rotation"].as_array().unwrap() {
        let jour = jour_de(&c["jour"]);
        // État gardé refait à part : la courante d'abord, 40 octets par clé.
        match s(&c["op"]) {
            "nouveau" => {
                let alea: [u8; 32] = arr(&c["alea"]);
                t = Some(Trousseau::nouveau(&alea, jour));
                attendu = [&alea[..], &jour.to_be_bytes(), &[0xFF; 4]].concat();
            }
            "tourner" => {
                let alea: [u8; 32] = arr(&c["alea"]);
                let tourne = t.as_mut().unwrap().tourner(&alea, jour);
                assert_eq!(tourne, c["tourne"].as_bool().unwrap());
                let gardees: Vec<u8> = attendu
                    .chunks(40)
                    .enumerate()
                    .filter(|(i, k)| {
                        let r = u32::from_be_bytes(k[36..].try_into().unwrap());
                        *i == 0 || r == u32::MAX || u64::from(jour) <= u64::from(r) + 31
                    })
                    .flat_map(|(_, k)| k.to_vec())
                    .collect();
                attendu = if tourne {
                    [&alea[..], &jour.to_be_bytes(), &[0xFF; 4], &gardees].concat()
                } else {
                    gardees
                };
            }
            "publiee" => {
                t.as_mut().unwrap().publiee(jour);
                for k in attendu.chunks_mut(40).skip(1) {
                    if k[36..] == [0xFF; 4] {
                        k[36..].copy_from_slice(&jour.to_be_bytes());
                    }
                }
            }
            op => panic!("{op}"),
        }
        let t = t.as_ref().unwrap();
        let etat = [&[1, (attendu.len() / 40) as u8][..], &attendu].concat();
        assert_eq!(hex(&t.exporter()), s(&c["etat"]));
        assert_eq!(hex(&etat), s(&c["etat"]));
        assert_eq!(t.a_publier(), c["a_publier"].as_bool().unwrap());
        let k = trousseau_de(&c["etat"])
            .cle_certifiee(&b, &boite_b())
            .unwrap();
        assert_eq!(k, cle_demandes_de(&c["cle"]));
        assert_eq!(k, t.cle_certifiee(&b, &boite_b()).unwrap());
    }
    for c in v["refus_trousseau"].as_array().unwrap() {
        match Trousseau::importer(&unhex(s(&c["etat"]))) {
            Err(e) => assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]),
            Ok(_) => panic!("{} accepté", c["label"]),
        }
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
        assert_eq!(e.jetable, c["jetable"].as_bool().unwrap());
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
        let (d, empreinte) = trousseau_de(&c["trousseau"])
            .ouvrir_demande(&blob, &arr(&c["boite"]))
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
        let mut blob = match c["blob_b64u"].as_str() {
            Some(b) => unb64u(b).unwrap(),
            None => {
                let i = c["ouverture"].as_u64().unwrap() as usize;
                unb64u(s(&ouv[i]["blob_b64u"])).unwrap()
            }
        };
        if let Some(x) = c["xor_octet"].as_u64() {
            blob[x as usize] ^= c["xor"].as_u64().unwrap() as u8;
        }
        if let Some(n) = c["longueur"].as_u64() {
            blob.resize(n as usize, 0);
        }
        let e = trousseau_de(&c["trousseau"])
            .ouvrir_demande(&blob, &arr(&c["boite"]))
            .unwrap_err();
        assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]);
    }
    // La demande de l'ancien format est bien scellée pour la clé courante : ouverte à part sous
    // l'`info` de la version 2, elle rend son clair ; seule l'`info` la fait refuser.
    let v2 = v["refus_ouverture"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["label"] == "format_version_2")
        .unwrap();
    let blob = unb64u(s(&v2["blob_b64u"])).unwrap();
    let suite = Ciphersuite::MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519;
    let paire = RustCrypto::default()
        .derive_hpke_keypair(suite.hpke_config(), &derive("alea/b1"))
        .unwrap();
    let ct = openmls_traits::types::HpkeCiphertext {
        kem_output: blob[..1120].to_vec().into(),
        ciphertext: blob[1120..].to_vec().into(),
    };
    let clair = RustCrypto::default()
        .hpke_open(
            suite.hpke_config(),
            &ct,
            &paire.private,
            b"shhgone/v2/demande/scellee",
            &boite_b(),
        )
        .unwrap();
    assert_eq!(clair.len(), TAILLE_CLAIR);
    for c in v["refus_scellement"].as_array().unwrap() {
        let e = sceller_demande(
            &demande_de(&c["demande"]),
            &arr(&c["ik"]),
            &cle_demandes_de(c),
            &arr(&c["boite"]),
            jour_de(&c["auj"]),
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
        assert_eq!(jeton_qr(&secret), arr(&c["jeton_qr"]));
    }
    for c in v["refus_qr"].as_array().unwrap() {
        let e = lire_invitation_qr(s(&c["qr"])).unwrap_err();
        assert_eq!(e.to_string(), s(&c["error"]), "{}", c["label"]);
    }

    let c = &v["lien"];
    let (boite, tirage): ([u8; 16], [u8; 16]) = (arr(&c["boite"]), arr(&c["tirage"]));
    let k = CleIdentite::depuis_graine(&arr(&c["graine"]));
    // Calcul écrit à part : le lien engage son contenu, puis jeton et clé du bloc en sont tirés.
    let clair = [&k.ik()[..], &boite, &tirage].concat();
    let h = sha256(&[&b"shhgone/v1/lien/secret"[..], &clair].concat());
    assert_eq!(s(&c["lien"]), b64u(&h[..16]));
    let secret = lire_lien(s(&c["lien"])).unwrap();
    assert_eq!(
        *hkdf::<32>(&h[..16], "shhgone/v1/lien/jeton"),
        arr(&c["jeton"])
    );
    assert_eq!(jeton_lien(&secret), arr(&c["jeton"]));
    let mut bloc = Vec::with_capacity(80);
    CleAes::new(&hkdf(&h[..16], "shhgone/v1/lien/cle"))
        .sceller(&[0; 12], &[], &clair, &mut bloc)
        .unwrap();
    assert_eq!(s(&c["bloc"]), hex(&bloc));
    let i = ouvrir_lien(&secret, &bloc).unwrap();
    assert_eq!((i.ik, i.boite, i.secret), (k.ik(), boite, *secret));
    for (nom, b) in c["refus_bloc"].as_object().unwrap() {
        let e = ouvrir_lien(&secret, &unhex(s(b))).unwrap_err();
        assert_eq!(e.to_string(), "invitation_invalide", "{nom}");
    }
}

/// Une demande scellée ouverte deux fois donne la même empreinte (rejeu reconnu), et une
/// nouvelle demande au même contenu en donne une autre.
#[test]
fn demande_rejouee_meme_empreinte() {
    let (t, c) = (trousseau_b(), cd_b());
    let (_, d) = demandes().remove(0);
    let blob = sceller_demande(&d, &ik_b(), &c, &boite_b(), JOUR).unwrap();
    let (_, e1) = t.ouvrir_demande(&blob, &boite_b()).unwrap();
    let (_, e2) = t.ouvrir_demande(&blob, &boite_b()).unwrap();
    assert_eq!(e1, e2);
    let autre = sceller_demande(&d, &ik_b(), &c, &boite_b(), JOUR).unwrap();
    assert_ne!(t.ouvrir_demande(&autre, &boite_b()).unwrap().1, e1);
}

/// Âge attesté : vecteurs écrits à part (`age-v1.py`), que le serveur signe à l'identique.
#[test]
fn age_des_vecteurs() {
    let v: Value = serde_json::from_str(include_str!("../../vectors/age-v1.json")).unwrap();
    let octets = |x: &Value| unhex(x.as_str().unwrap());
    let tab = |x: &Value| <[u8; 32]>::try_from(octets(x)).unwrap();
    let (cle, ik) = (tab(&v["serveur_cle"]), tab(&v["ik"]));
    let cas = v["cas"].as_array().unwrap();
    assert_eq!(cas.len(), 3);
    for c in cas {
        let lu = shhdrop_salon::lire_age(&octets(&c["octets"]), &ik, &cle).unwrap();
        assert_eq!(u64::from(lu), c["mois"].as_u64().unwrap());
    }
    let refus = v["refus"].as_array().unwrap();
    assert_eq!(refus.len(), 8);
    for c in refus {
        let lu = shhdrop_salon::lire_age(&octets(&c["octets"]), &ik, &cle);
        assert_eq!(
            lu,
            Err(shhdrop_salon::Error::EntreeInvalide),
            "{}",
            c["nom"]
        );
    }
}
