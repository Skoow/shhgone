//! Vecteurs communs au moteur et au serveur (`engine/vectors/signalement-v1.json`, rejoués par
//! `server/internal/annuaire/signalements_test.go`). `SHH_GEN_SIGNALEMENT=1` les refait.
use ed25519_dalek::{Signer, SigningKey};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use shhdrop_salon::{
    CleIdentite, Motif, Parle, TAILLE_TEXTE_SCELLE, signer_contestation, signer_limite,
    signer_signalement,
};

const FICHIER: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../vectors/signalement-v1.json"
);
const JOUR: u32 = 20_819;

fn hex(o: &[u8]) -> String {
    o.iter().map(|x| format!("{x:02x}")).collect()
}

fn cle(n: u8) -> CleIdentite {
    CleIdentite::depuis_graine(&[n; 32])
}

/// Les énoncés réécrits à part.
fn attendu() -> Value {
    let (x, y) = (
        SigningKey::from_bytes(&[1; 32]),
        SigningKey::from_bytes(&[2; 32]),
    );
    let (ikx, iky) = (x.verifying_key().to_bytes(), y.verifying_key().to_bytes());
    let jour = JOUR.to_be_bytes();
    let parle = [&b"shhgone/v1/parle"[..], &jour, &ikx, &iky].concat();
    let texte = [0xA5; TAILLE_TEXTE_SCELLE];
    let h = Sha256::digest(texte);
    let signale = [&b"shhgone/v1/signalement"[..], &jour, &ikx, &iky, &[2], &h].concat();
    let limite = [&b"shhgone/v1/limite"[..], &jour, &ikx].concat();
    let conteste = [&b"shhgone/v1/contestation"[..], &jour, &ikx, &h].concat();
    json!({
        "graine_x": hex(&[1; 32]),
        "graine_y": hex(&[2; 32]),
        "ik_x": hex(&ikx),
        "ik_y": hex(&iky),
        "jour": JOUR,
        "enonce_parle": hex(&parle),
        "parle": hex(&x.sign(&parle).to_bytes()),
        "motif": 2,
        "octet_texte": "a5",
        "taille_texte": TAILLE_TEXTE_SCELLE,
        "enonce_signalement": hex(&signale),
        "signalement": hex(&y.sign(&signale).to_bytes()),
        "enonce_limite": hex(&limite),
        "limite": hex(&x.sign(&limite).to_bytes()),
        "enonce_contestation": hex(&conteste),
        "contestation": hex(&x.sign(&conteste).to_bytes()),
    })
}

#[test]
fn vecteurs_signalement() {
    let v = attendu();
    if std::env::var("SHH_GEN_SIGNALEMENT").is_ok() {
        let s = serde_json::to_string_pretty(&v).unwrap() + "\n";
        std::fs::write(FICHIER, s).unwrap();
    }
    let garde = std::fs::read_to_string(FICHIER).expect("SHH_GEN_SIGNALEMENT=1");
    assert_eq!(serde_json::from_str::<Value>(&garde).unwrap(), v);

    let (x, y) = (cle(1), cle(2));
    let parle = Parle::signer(&x, JOUR, &y.ik());
    assert_eq!(v["parle"], hex(&parle.sig));
    let texte = [0xA5; TAILLE_TEXTE_SCELLE];
    let s = signer_signalement(&y, JOUR, &x.ik(), Motif::Arnaque, &texte);
    assert_eq!(v["signalement"], hex(&s));
    assert_eq!(v["limite"], hex(&signer_limite(&x, JOUR)));
    let c = signer_contestation(&x, JOUR, &texte);
    assert_eq!(v["contestation"], hex(&c));
}

#[test]
fn motif_lu_strictement() {
    let l: Vec<_> = (0..12).filter_map(Motif::lire).collect();
    assert_eq!(
        l.iter().map(|m| *m as u8).collect::<Vec<_>>(),
        [1, 2, 3, 4, 5, 6, 7, 8]
    );
    assert_eq!(Motif::lire(257), None);
}

#[test]
fn parle_d_un_autre_refusee() {
    let (x, y, z) = (cle(1), cle(2), cle(3));
    let p = Parle::signer(&x, JOUR, &y.ik());
    assert!(p.vaut(&x.ik(), &y.ik(), JOUR));
    assert!(p.vaut(&x.ik(), &y.ik(), JOUR + 4_000));
    assert_eq!(Parle::lire(&p.octets()), p);
    assert!(!p.vaut(&y.ik(), &x.ik(), JOUR), "à l'envers");
    assert!(!p.vaut(&x.ik(), &z.ik(), JOUR), "remise à un autre");
    assert!(!p.vaut(&z.ik(), &y.ik(), JOUR), "signée par un autre");
    assert!(!p.vaut(&x.ik(), &y.ik(), JOUR - 2), "jour à venir");
    let autre_jour = Parle {
        jour: JOUR - 1,
        ..p.clone()
    };
    assert!(!autre_jour.vaut(&x.ik(), &y.ik(), JOUR));
    // Clé de petit ordre : elle « signerait » n'importe quoi.
    let mut neutre = [0; 32];
    neutre[0] = 1;
    let mut sig = [0; 64];
    sig[0] = 1;
    assert!(!Parle { jour: JOUR, sig }.vaut(&neutre, &y.ik(), JOUR));
}
