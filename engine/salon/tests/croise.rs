//! Test croisé natif ↔ WebAssembly : ce moteur, compilé en natif, échange avec le même
//! moteur compilé en WebAssembly et chargé par Chromium (web/ui-e2e/salon-moteur.spec.ts). MLS
//! tire son aléa en interne : les Welcome, Commits et messages ne peuvent pas être écrits à
//! l'avance, ils sont produits ici en cours de test, échangés par fichiers JSON (hex) dans le
//! dossier `SHH_CROISE_DIR` donné par le test Playwright, qui joue le serveur (numéros `seq`).
//!
//! Groupes v4 (salon à entrée libre, D42-113) : plus de KeyPackage ni de Welcome, l'arrivant
//! entre par la description déposée (GroupInfo scellé sous `K_desc`) et un external commit.
//! Salon 1 : A (natif, créateur, siège 0) dépose sa description, B (wasm, siège 1) entre par elle.
//! Salon 2 : C (wasm, créateur, siège 0) dépose la sienne, D (natif, siège 1) entre par elle.
//! Tout voyage en trames de 4 140 octets faites par `Salon` (en-tête tiré du contenu) et lues par
//! `recevoir_trame` ; chaque enveloppe reçue est réencodée et comparée octet pour octet à celle
//! de l'expéditeur ; clés SFrame et codes de vérification comparés des deux côtés.
//!
//! Échange : `wasm-1.json` (clés, nonces d'arrivée) → `natif-1.json` (description de A) →
//! `wasm-2.json` (external commit de B, description de C) → `natif-2.json` (A lit l'entrée de B
//! et écrit ; D entre) → `wasm-3.json` (B lit, écrit, renouvelle ; C lit l'entrée de D et écrit)
//! → `natif-3.json` (A et D lisent ; D répond). Sans `SHH_CROISE_DIR`, le test ne fait rien
//! (`cargo test`).
use serde_json::{Value, json};
use shhdrop_core::{KLien, KMdp};
use shhdrop_salon::{
    ClesSalon, Enveloppe, Error, Evenement, Graine, Message, RefPiece, Regle, Salon, cles_salon,
    encoder, identite_createur, nouvelle_identite, ouvrir,
};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

#[path = "support/morceaux.rs"]
mod morceaux;
use morceaux::{RecevoirT, Trames};

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).expect("hex"))
        .collect()
}

fn champ(v: &Value, k: &str) -> Vec<u8> {
    unhex(v[k].as_str().unwrap_or_else(|| panic!("champ {k} absent")))
}

/// Trames d'un champ `t_…` : tableau de trames en hex (plusieurs pour un Commit ou un Welcome
/// découpé en morceaux, D42-48).
fn trames(v: &Value, k: &str) -> Vec<Vec<u8>> {
    v[k].as_array()
        .unwrap_or_else(|| panic!("champ {k} absent"))
        .iter()
        .map(|x| unhex(x.as_str().expect("hex")))
        .collect()
}

fn hexs(t: &(impl Trames + ?Sized)) -> Value {
    Value::Array(
        t.liste()
            .into_iter()
            .map(|x| Value::String(hex(x)))
            .collect(),
    )
}

fn fixe<const N: usize>(v: &Value, k: &str) -> [u8; N] {
    champ(v, k).try_into().expect("longueur")
}

/// Attend le fichier écrit par le test Playwright (écrit à côté puis renommé : jamais lu à moitié).
fn attendre(dir: &Path, nom: &str) -> Value {
    let p = dir.join(nom);
    let debut = Instant::now();
    while !p.exists() {
        assert!(
            debut.elapsed() < Duration::from_secs(120),
            "{nom} jamais écrit"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    serde_json::from_slice(&std::fs::read(&p).unwrap()).unwrap()
}

fn ecrire(dir: &Path, nom: &str, v: &Value) {
    let tmp = dir.join(format!("{nom}.tmp"));
    std::fs::write(&tmp, serde_json::to_vec(v).unwrap()).unwrap();
    std::fs::rename(tmp, dir.join(nom)).unwrap();
}

fn cles(v: &Value, n: u8) -> ClesSalon {
    cles_salon(
        &KLien::from_bytes(fixe(v, &format!("k_lien_{n}"))),
        &KMdp::from_bytes(fixe(v, &format!("k_mdp_{n}"))),
    )
}

/// Message attendu de `de` : l'enveloppe reçue, réencodée, est l'octet près celle envoyée.
fn message(ev: Evenement, de: u8, attendu: &Value, k: &str) {
    match ev {
        Evenement::Message {
            de_siege,
            enveloppe,
            ..
        } => {
            assert_eq!(de_siege, de, "{k}");
            assert_eq!(
                hex(&encoder(&enveloppe).unwrap()),
                attendu[k].as_str().unwrap(),
                "{k}"
            );
        }
        autre => panic!("{k} : {autre:?}"),
    }
}

fn empreintes(s: &Salon) -> Value {
    json!([s.empreinte(0).unwrap(), s.empreinte(1).unwrap()])
}

/// Secret de gestion du créateur A (salon 1) : sa clé de rôle en est tirée.
const GESTION_A: [u8; 32] = [0x47; 32];

fn membres_ajoutes(ev: Result<Evenement, Error>, siege: u8, k: &str) {
    assert_eq!(
        ev,
        Ok(Evenement::Membres {
            ajoutes: vec![siege],
            retires: vec![],
            createur_revenu: false,
        }),
        "{k}"
    );
}

#[test]
fn croise_natif() {
    let Some(dir) = std::env::var_os("SHH_CROISE_DIR").map(PathBuf::from) else {
        eprintln!(
            "croise_natif : SHH_CROISE_DIR absent, rien à faire (lancé par salon-moteur.spec.ts)"
        );
        return;
    };
    let w1 = attendre(&dir, "wasm-1.json");
    let (k1, k2) = (cles(&w1, 1), cles(&w1, 2));
    let (na, nb, nc, nd) = (
        fixe::<16>(&w1, "n_a"),
        fixe::<16>(&w1, "n_b"),
        fixe::<16>(&w1, "n_c"),
        fixe::<16>(&w1, "n_d"),
    );

    // Salon 1 : A crée le groupe (v4) sous sa clé de rôle, voit l'arrivée de B (rang 1) et dépose
    // sa description.
    let mut a = Salon::creer(identite_createur(0, na, &GESTION_A).unwrap(), &k1, true).unwrap();
    assert!(a.est_v4());
    a.remplacer_annonces(0, &[(0, na)]);
    a.annoncer(1, nb);
    let (rd1, desc1) = a.description(&k1, &[]).unwrap();
    ecrire(
        &dir,
        "natif-1.json",
        &json!({ "rd_1": rd1, "desc_1": hex(&desc1) }),
    );

    // Salon 1 : l'external commit de B (rang 2) ; A écrit (rang 3).
    // Salon 2 : D (natif) entre par la description de C (external commit, rang 2).
    let w2 = attendre(&dir, "wasm-2.json");
    membres_ajoutes(
        a.recevoir_t(&k1, &trames(&w2, "t_ext_b"), 2, 1),
        1,
        "entrée de B vue par A",
    );
    assert_eq!(a.membres(), vec![0, 1]);
    assert_eq!(a.epoque(), Some(1));
    let env1 = Enveloppe {
        id: [1; 16],
        heure_ms: 1_700_000_000_001,
        regle: Regle::CinqMinutes,
        message: Message::Texte {
            x: "Bonjour du natif, é 😀\nligne 2".into(),
        },
    };
    let m1 = a.envoyer(&k1, &env1).unwrap();
    assert_eq!(a.recevoir_t(&k1, &m1, 3, 0), Ok(Evenement::Ignore));

    let mut d = Salon::creer(nouvelle_identite(1, nd).unwrap(), &k2, false).unwrap();
    d.remplacer_annonces(0, &[(0, nc), (1, nd)]);
    let rd2 = w2["rd_2"].as_u64().expect("rd_2");
    let t_ext_d = d
        .entrer_par_description(&k2, rd2, &champ(&w2, "desc_2"))
        .unwrap();
    assert!(matches!(
        d.recevoir_t(&k2, &t_ext_d, 2, 1),
        Ok(Evenement::Entree { .. })
    ));
    assert_eq!(d.membres(), vec![0, 1]);
    assert_eq!(d.epoque(), Some(1));
    ecrire(
        &dir,
        "natif-2.json",
        &json!({
            "t_m1": hexs(&m1),
            "env1": hex(&encoder(&env1).unwrap()),
            "sframe_1": hex(&*a.exporter_sframe().unwrap()),
            "empreintes_1": empreintes(&a),
            "t_ext_d": hexs(&t_ext_d),
            "sframe_d": hex(&*d.exporter_sframe().unwrap()),
            "empreintes_d": empreintes(&d),
        }),
    );

    // Salon 1 : B (wasm) a écrit deux messages autour d'un renouvellement (rangs 4, 5, 6).
    let w3 = attendre(&dir, "wasm-3.json");
    message(
        a.recevoir_t(&k1, &trames(&w3, "t_m2"), 4, 1).unwrap(),
        1,
        &w3,
        "env2",
    );
    assert_eq!(
        a.recevoir_t(&k1, &trames(&w3, "t_c"), 5, 1),
        Ok(Evenement::Membres {
            ajoutes: vec![],
            retires: vec![],
            createur_revenu: false,
        })
    );
    assert_eq!(a.epoque(), Some(2));
    message(
        a.recevoir_t(&k1, &trames(&w3, "t_m3"), 6, 1).unwrap(),
        1,
        &w3,
        "env3",
    );
    assert_eq!(
        hex(&*a.exporter_sframe().unwrap()),
        w3["sframe_b"].as_str().unwrap()
    );

    // Salon 2 : D lit le message de C (rang 3) et répond (rang 4).
    assert_eq!(empreintes(&d), w3["empreintes_2"]);
    message(
        d.recevoir_t(&k2, &trames(&w3, "t_m4"), 3, 0).unwrap(),
        0,
        &w3,
        "env4",
    );
    let env5 = Enveloppe {
        id: [5; 16],
        heure_ms: 1_700_000_000_005,
        regle: Regle::Desactive,
        message: Message::Profil {
            pseudo: "Dede".into(),
            couleur: 3,
            avatar: Some(RefPiece {
                r: Graine::new([0x55; 32]),
                piece: [0x66; 16],
                palier: 16,
            }),
        },
    };
    let m5 = d.envoyer(&k2, &env5).unwrap();
    assert_eq!(d.recevoir_t(&k2, &m5, 4, 1), Ok(Evenement::Ignore));
    ecrire(
        &dir,
        "natif-3.json",
        &json!({
            "t_m5": hexs(&m5),
            "env5": hex(&encoder(&env5).unwrap()),
        }),
    );
}
