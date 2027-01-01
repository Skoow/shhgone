// Coffres du compte : forme scellée rejouée sur `engine/vectors/compte-v3.json` (les mêmes vecteurs
// que le site, `web/src/account/vaults.test.ts`) et contenu, scénarios repris de ce fichier.
// AES-256-GCM n'est qu'ici, comme le fera l'app.
use aes_gcm::aead::{AeadInOut, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce, Tag};
use serde_json::{Value, json};
use shhdrop_core::kdf::sha256;
use shhdrop_messagerie::annuaire::Niveau;
use shhdrop_messagerie::canaux::AuCoffre;
use shhdrop_messagerie::coffres::{
    Ajoutee, Bloque, Bouclier, Categorie, Contact, Conversation, Duree, Erreur, Jeu, Langue, Liste,
    PhotoAjoutee, Prive, Profil, Sorte, Telephone, Theme, VERSION_MAX, Verrou, clair, decouper,
    donnees_authentifiees, json_du_clair, mois_de, sceller,
};
use shhdrop_messagerie::preuve::{self, Reconnue};
use shhdrop_salon::SecretAdministrateurs;
use shhdrop_salon::{Parle, VIGNETTE_MAX};
use zeroize::Zeroizing;

const FICHIER: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../vectors/compte-v3.json");

fn vecteurs() -> Value {
    serde_json::from_slice(&std::fs::read(FICHIER).unwrap()).unwrap()
}

fn hex(o: &[u8]) -> String {
    o.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex(s: &str) -> Vec<u8> {
    let c = |i: usize| u8::from_str_radix(&s[i..i + 2], 16).unwrap();
    (0..s.len() / 2).map(|i| c(2 * i)).collect()
}

fn octets(v: &Value) -> Vec<u8> {
    unhex(v.as_str().unwrap())
}

/// Ce que fait l'app : chiffré suivi de l'étiquette.
fn chiffrer(cle: &[u8], nonce: &[u8; 12], ad: &[u8], clair: &[u8]) -> Vec<u8> {
    let aes = Aes256Gcm::new(cle.try_into().unwrap());
    let mut c = clair.to_vec();
    let n = Nonce::from(*nonce);
    let t = aes.encrypt_inout_detached(&n, ad, (&mut c[..]).into());
    c.extend_from_slice(&t.unwrap());
    c
}

fn dechiffrer(cle: &[u8], nonce: &[u8; 12], ad: &[u8], chiffre: &[u8]) -> Option<Vec<u8>> {
    let aes = Aes256Gcm::new(cle.try_into().unwrap());
    let (c, t) = chiffre.split_at(chiffre.len() - 16);
    let mut c = c.to_vec();
    let t = Tag::try_from(t).unwrap();
    let n = Nonce::from(*nonce);
    aes.decrypt_inout_detached(&n, ad, (&mut c[..]).into(), &t)
        .ok()
        .map(|()| c)
}

fn texte(o: &[u8]) -> &str {
    std::str::from_utf8(o).unwrap()
}

fn ik(n: u8) -> [u8; 32] {
    [n; 32]
}

fn prive(v: Value) -> Result<Prive, Erreur> {
    Prive::de_json(v.to_string().as_bytes())
}

fn profil(v: Value) -> Result<Profil, Erreur> {
    Profil::de_json(v.to_string().as_bytes())
}

fn base() -> Value {
    json!({ "v": 1 })
}

fn avec(extra: Value) -> Value {
    let mut b = base();
    for (k, v) in extra.as_object().unwrap() {
        b[k] = v.clone();
    }
    b
}

fn jeu(premiere: Jeu) -> Prive {
    Prive {
        premiere,
        ..Prive::default()
    }
}

fn plein() -> Prive {
    Prive {
        bloques: vec![ik(4), ik(5)],
        premiere: Jeu {
            identite: Some(Zeroizing::new([0xab; 32])),
            contacts: vec![
                Contact::nouveau(ik(1), "Chloé".into(), true, 20_801),
                Contact::nouveau(ik(2), "Zoé".into(), false, 0),
            ],
            refuses: vec![ik(3)],
            boite: Some(Zeroizing::new([0xcd; 32])),
            qr: Some(Zeroizing::new([0xef; 16])),
            entree: Some([&unhex("0643686c6fc3a9")[..], &[0x11; 100]].concat()),
            niveau: Some(Niveau::Trouvable),
            ..Jeu::default()
        },
        ..Prive::default()
    }
}

fn cles(json: &[u8]) -> Vec<String> {
    // Ordre d'écriture : les noms de la racine, dans l'ordre du texte.
    let t = texte(json);
    let noms = [
        "v",
        "pass",
        "cle_verifiee",
        "identite",
        "contacts",
        "refuses",
        "bloques",
        "boite",
        "qr",
        "entree",
        "niveau",
        "conversations",
        "appareil",
        "demandes",
    ];
    let mut l: Vec<(usize, &str)> = noms
        .iter()
        .filter_map(|n| t.find(&format!("\"{n}\":")).map(|i| (i, *n)))
        .collect();
    l.sort();
    l.into_iter().map(|x| x.1.to_owned()).collect()
}

#[test]
fn vecteurs_communs_scelles_et_rouverts_octet_pour_octet() {
    let v = vecteurs();
    let mut vus = 0;
    for (section, sorte) in [
        ("coffre_prive", Sorte::Prive),
        ("coffre_profil", Sorte::Profil),
    ] {
        for c in v[section].as_array().unwrap() {
            vus += 1;
            let (cle, json) = (octets(&c["cle"]), octets(&c["json_hex"]));
            let h: [u8; 16] = octets(&c["h"]).try_into().unwrap();
            let nonce: [u8; 12] = octets(&c["nonce"]).try_into().unwrap();
            let version = c["gen"].as_u64().unwrap();
            let ad = donnees_authentifiees(sorte, &h, version).unwrap();
            assert_eq!(hex(&ad), c["ad"].as_str().unwrap());
            let clair = clair(&json).unwrap();
            assert_eq!(clair.len() as u64, c["palier"].as_u64().unwrap());
            let blob = sceller(sorte, version, &nonce, &chiffrer(&cle, &nonce, &ad, &clair));
            let blob = blob.unwrap();
            assert_eq!(blob.len() as u64, c["blob_len"].as_u64().unwrap());
            assert_eq!(hex(&sha256(&blob)), c["blob_sha256"].as_str().unwrap());
            if let Some(b) = c.get("blob") {
                assert_eq!(hex(&blob), b.as_str().unwrap());
            }
            let (n, chiffre) = decouper(sorte, &blob, version).unwrap();
            assert_eq!(n, nonce);
            let ouvert = dechiffrer(&cle, &n, &ad, chiffre).unwrap();
            assert_eq!(&json_du_clair(&ouvert).unwrap()[..], &json[..]);
        }
    }
    assert_eq!(vus, 5);
}

#[test]
fn refuse_autre_sorte_autre_h_autre_version_octet_change_taille_hors_palier() {
    let v = vecteurs();
    let c = &v["coffre_prive"][0];
    let (cle, blob) = (octets(&c["cle"]), octets(&c["blob"]));
    let h: [u8; 16] = octets(&c["h"]).try_into().unwrap();
    assert_eq!(decouper(Sorte::Profil, &blob, 1), Err(Erreur::Illisible));
    assert_eq!(decouper(Sorte::Prive, &blob, 2), Err(Erreur::Illisible));
    assert_eq!(
        decouper(Sorte::Prive, &blob[1..], 1),
        Err(Erreur::Illisible)
    );
    assert_eq!(decouper(Sorte::Prive, &[], 1), Err(Erreur::Illisible));
    let court = &blob[..blob.len() - 1];
    assert_eq!(decouper(Sorte::Prive, court, 1), Err(Erreur::Illisible));
    let (n, chiffre) = decouper(Sorte::Prive, &blob, 1).unwrap();
    let ad = |h: &[u8; 16], version| donnees_authentifiees(Sorte::Prive, h, version).unwrap();
    assert!(dechiffrer(&cle, &n, &ad(&h, 1), chiffre).is_some());
    assert!(dechiffrer(&cle, &n, &ad(&[0; 16], 1), chiffre).is_none());
    assert!(dechiffrer(&cle, &n, &ad(&h, 2), chiffre).is_none());
    let profil = donnees_authentifiees(Sorte::Profil, &h, 1).unwrap();
    assert!(dechiffrer(&cle, &n, &profil, chiffre).is_none());
    let mut change = chiffre.to_vec();
    change[100] ^= 1;
    assert!(dechiffrer(&cle, &n, &ad(&h, 1), &change).is_none());
}

#[test]
fn paliers_le_plus_petit_qui_tient_au_dela_trop_grand_clair_mal_forme_refuse() {
    for (n, palier) in [
        (0, 4096),
        (4092, 4096),
        (4093, 16384),
        (16380, 16384),
        (16381, 65536),
        (65533, 262144),
        (262140, 262144),
    ] {
        let json = vec![b'a'; n];
        let c = clair(&json).unwrap();
        assert_eq!(c.len(), palier, "{n}");
        assert_eq!(&json_du_clair(&c).unwrap()[..], &json[..]);
        let s = sceller(Sorte::Prive, 7, &[1; 12], &vec![0; palier + 16]).unwrap();
        assert_eq!(s.len(), palier + 45);
    }
    assert_eq!(clair(&vec![b'a'; 262141]).err(), Some(Erreur::TropGrand));
    // Chiffré hors palier, numéro de version que le site ne lirait pas.
    let hors = sceller(Sorte::Prive, 7, &[1; 12], &[0; 4096]);
    assert_eq!(hors, Err(Erreur::Invalide));
    let c = vec![0; 4112];
    let trop = sceller(Sorte::Prive, VERSION_MAX + 1, &[1; 12], &c);
    assert_eq!(trop, Err(Erreur::NumeroInvalide));
    assert!(sceller(Sorte::Prive, VERSION_MAX, &[1; 12], &c).is_ok());
    let ad = donnees_authentifiees(Sorte::Prive, &[0; 16], VERSION_MAX + 1);
    assert_eq!(ad, Err(Erreur::NumeroInvalide));
    // Clair : taille hors palier, longueur annoncée trop grande, bourrage non nul.
    let mut c = clair(b"{}").unwrap().to_vec();
    assert_eq!(json_du_clair(&c[1..]).err(), Some(Erreur::Illisible));
    c[4095] = 1;
    assert_eq!(json_du_clair(&c).err(), Some(Erreur::Illisible));
    c[4095] = 0;
    c[..4].copy_from_slice(&4093u32.to_be_bytes());
    assert_eq!(json_du_clair(&c).err(), Some(Erreur::Illisible));
}

// ------------------------------------------------------------ coffre de profil

fn lea() -> Profil {
    Profil {
        pseudo: "Léa \"L\"".into(),
        photo: None,
        langue: Langue::Fr,
        theme: None,
        verrou: None,
        pass: None,
        cle_verifiee: None,
        identites: Vec::new(),
        telephone: None,
        vignette: None,
        inconnus: Default::default(),
    }
}

#[test]
fn profil_aller_retour_exact_photo_comprise_forme_exacte() {
    let p = Profil {
        photo: Some((0..=255).collect()),
        langue: Langue::En,
        theme: Some(Theme::Sombre),
        pass: Some("pass-1".into()),
        ..lea()
    };
    assert_eq!(Profil::de_json(&p.en_json().unwrap()), Ok(p.clone()));
    let j = lea().en_json().unwrap();
    assert_eq!(
        texte(&j),
        r#"{"v":1,"pseudo":"Léa \"L\"","photo":null,"langue":"fr","reglages":{"proposer_profil":true},"pass":null}"#
    );
    // Une photo de 64 Ko tient dans le palier de 256 Kio.
    let grande = Profil {
        photo: Some(vec![7; 65536]),
        ..lea()
    };
    assert_eq!(clair(&grande.en_json().unwrap()).unwrap().len(), 262144);
}

#[test]
fn profil_proposer_profil_toujours_ecrit_vrai_un_ancien_false_se_lit_reglages_retires_ignores() {
    let ancien = json!({ "v": 1, "pseudo": "Lea", "langue": "fr",
        "reglages": { "proposer_profil": false, "garder_salons": true, "garder_recus": false } });
    let p = profil(ancien).unwrap();
    assert!(texte(&p.en_json().unwrap()).contains(r#""reglages":{"proposer_profil":true}"#));
    let faux =
        json!({ "v": 1, "pseudo": "Lea", "langue": "fr", "reglages": { "proposer_profil": 1 } });
    assert_eq!(profil(faux), Err(Erreur::Illisible));
    let faux = json!({ "v": 1, "pseudo": "Lea", "langue": "fr", "reglages": [] });
    assert_eq!(profil(faux), Err(Erreur::Illisible));
}

#[test]
fn profil_theme_ecrit_s_il_est_choisi_inconnu_lu_comme_absent_mauvais_type_refuse() {
    for (t, nom) in [(Theme::Clair, "light"), (Theme::Sombre, "dark")] {
        let p = Profil {
            theme: Some(t),
            ..lea()
        };
        let j = p.en_json().unwrap();
        assert!(texte(&j).contains(&format!(r#""proposer_profil":true,"theme":"{nom}"}}"#)));
        assert_eq!(Profil::de_json(&j), Ok(p));
    }
    let de = |theme: Value| {
        profil(json!({ "v": 1, "pseudo": "Lea", "langue": "fr", "reglages": { "theme": theme } }))
    };
    assert_eq!(de(json!("sepia")).unwrap().theme, None);
    assert_eq!(de(json!(3)), Err(Erreur::Illisible));
}

#[test]
fn profil_verrou_octet_pour_octet_comme_le_vecteur_delai_inconnu_lu_comme_absent_mauvaise_forme_refusee()
 {
    let v = vecteurs();
    let cas = v["coffre_profil"].as_array().unwrap();
    let cas = cas
        .iter()
        .find(|c| c["label"] == "reglages_verrou")
        .unwrap();
    let json = octets(&cas["json_hex"]);
    let p = Profil::de_json(&json).unwrap();
    let attendu = Verrou {
        actif: false,
        delai: 60_000,
    };
    assert_eq!((p.verrou, p.pseudo.as_str()), (Some(attendu), "Lea"));
    assert_eq!(&p.en_json().unwrap()[..], &json[..]);
    let de = |verrou: Value| {
        profil(json!({ "v": 1, "pseudo": "Lea", "langue": "fr", "reglages": { "verrou": verrou } }))
    };
    // 6 h, délai des apps : gardé.
    let long = de(json!({ "actif": true, "delai": 21_600_000 })).unwrap();
    let six_heures = Verrou {
        actif: true,
        delai: 21_600_000,
    };
    assert_eq!(long.verrou, Some(six_heures));
    assert!(texte(&long.en_json().unwrap()).contains(r#""delai":21600000"#));
    let futur = de(json!({ "actif": false, "delai": 7 })).unwrap();
    assert_eq!(futur.verrou, Some(Verrou::DEFAUT));
    // Apps : 15 min au départ (docs/regles-projet.md).
    let depart = Verrou {
        actif: true,
        delai: 900_000,
    };
    assert_eq!(Verrou::DEFAUT, depart);
    for mauvais in [
        json!({ "actif": 1, "delai": 0 }),
        json!({ "actif": true }),
        json!({ "actif": true, "delai": "0" }),
        json!(null),
        json!(true),
    ] {
        assert_eq!(de(mauvais.clone()), Err(Erreur::Illisible), "{mauvais}");
    }
    // Écrit : un délai inconnu devient le défaut ; sans verrou, rien n'est écrit.
    let p = Profil {
        verrou: Some(Verrou {
            actif: false,
            delai: 7,
        }),
        ..lea()
    };
    assert!(texte(&p.en_json().unwrap()).contains(r#""verrou":{"actif":true,"delai":900000}"#));
    assert!(!texte(&lea().en_json().unwrap()).contains("verrou"));
}

#[test]
fn profil_refus_a_l_ecriture_et_a_la_lecture_forme_minimale_des_vecteurs_acceptee() {
    let trop = Profil {
        photo: Some(vec![0; 65537]),
        ..lea()
    };
    assert_eq!(trop.en_json().err(), Some(Erreur::PhotoTropGrande));
    let vide = Profil {
        pseudo: String::new(),
        ..lea()
    };
    assert_eq!(vide.en_json().err(), Some(Erreur::Invalide));
    let v = vecteurs();
    let p = Profil::de_json(&octets(&v["coffre_profil"][0]["json_hex"])).unwrap();
    let attendu = Profil {
        pseudo: "Lea".into(),
        ..lea()
    };
    assert_eq!(p, attendu);
    let m = |extra: Value| {
        let mut b = json!({ "v": 1, "pseudo": "Lea", "langue": "fr" });
        for (k, v) in extra.as_object().unwrap() {
            b[k] = v.clone();
        }
        profil(b)
    };
    assert_eq!(m(json!({ "v": 2 })), Err(Erreur::Version));
    for mauvais in [
        json!({ "v": "1" }),
        json!({ "v": 1.5 }),
        json!({ "pseudo": "" }),
        json!({ "pseudo": 3 }),
        json!({ "langue": "de" }),
        json!({ "photo": 3 }),
        json!({ "photo": "*" }),
        json!({ "photo": "A".repeat(87384) }),
        json!({ "pass": 3 }),
    ] {
        assert_eq!(m(mauvais.clone()), Err(Erreur::Illisible), "{mauvais}");
    }
    assert_eq!(m(json!({ "photo": null, "pass": null })), Ok(attendu));
    assert_eq!(Profil::de_json(b"[]"), Err(Erreur::Illisible));
    assert_eq!(Profil::de_json(b"{\"v\":1"), Err(Erreur::Illisible));
    assert_eq!(Profil::de_json(&[0xff]), Err(Erreur::Illisible));
}

// ------------------------------------------------------------ coffre privé

#[test]
fn prive_vide_forme_exacte_du_vecteur_ancien_relu_et_reecrit_octet_pour_octet() {
    let v = vecteurs();
    let petit = octets(&v["coffre_prive"][0]["json_hex"]);
    assert_eq!(&Prive::default().en_json().unwrap()[..], &petit[..]);
    assert_eq!(
        &Prive::de_json(&petit).unwrap().en_json().unwrap()[..],
        &petit[..]
    );
    let ancien = r#"{"v":1,"pass":[{"id":"a","cle":"é\n"}],"cle_verifiee":"2026-11"}"#;
    let p = Prive::de_json(ancien.as_bytes()).unwrap();
    assert_eq!(
        p.pass.entrees().collect::<Vec<_>>(),
        [r#"{"id":"a","cle":"é\n"}"#]
    );
    assert_eq!(texte(&p.en_json().unwrap()), ancien);
    // Champ inconnu de la racine (version future) : gardé tel quel ; coffre plein, rien n'est
    // écrit plutôt que de le perdre.
    let futur = |n: usize| {
        let mut j = petit[..petit.len() - 1].to_vec();
        j.extend(format!(r#","x":"{}"}}"#, "a".repeat(n)).bytes());
        j
    };
    let j = futur(1000);
    assert_eq!(&Prive::de_json(&j).unwrap().en_json().unwrap()[..], &j[..]);
    let mut plein = Prive::de_json(&futur(262_000)).unwrap();
    plein.premiere.bloque_par = (0..9).map(ik).collect();
    assert_eq!(plein.en_json().err(), Some(Erreur::TropGrand));
    assert_eq!(prive(json!({ "v": 3 })).err(), Some(Erreur::Version));
}

#[test]
fn prive_entree_sans_id_texte_ou_id_en_double_refusee_cle_verifiee_au_mois() {
    for mauvais in [
        json!([{ "id": 1 }]),
        json!([{ "id": "" }]),
        json!([{ "x": "a" }]),
        json!([{ "id": "a" }, { "id": "a" }]),
        json!(["a"]),
        json!({}),
    ] {
        let lu = prive(avec(json!({ "pass": mauvais.clone() })));
        assert_eq!(lu.err(), Some(Erreur::Illisible), "{mauvais}");
    }
    let l =
        |e: &[&str]| Liste::nouvelle(e.iter().map(|x| Zeroizing::new((*x).to_owned())).collect());
    assert_eq!(
        l(&[r#"{"id":"a"}"#, r#"{"id":"a"}"#]).err(),
        Some(Erreur::Invalide)
    );
    assert_eq!(l(&[r#"{"id":""}"#]).err(), Some(Erreur::Invalide));
    assert_eq!(l(&["[]"]).err(), Some(Erreur::Invalide));
    let p = Prive {
        pass: l(&[r#"{"id":"a","n":1}"#, r#"{"id":"b"}"#]).unwrap(),
        cle_verifiee: Some("2026-11".into()),
        ..Prive::default()
    };
    assert_eq!(
        texte(&p.en_json().unwrap()),
        r#"{"v":1,"pass":[{"id":"a","n":1},{"id":"b"}],"cle_verifiee":"2026-11"}"#
    );
    for mois in [
        "2026-13", "2026-00", "1999-01", "2026-1", "2026-011", "3000-01", "2026/11",
    ] {
        let p = Prive {
            cle_verifiee: Some(mois.into()),
            ..Prive::default()
        };
        assert_eq!(p.en_json().err(), Some(Erreur::Invalide), "{mois}");
        let lu = prive(avec(json!({ "cle_verifiee": mois })));
        assert_eq!(lu.err(), Some(Erreur::Illisible), "{mois}");
    }
    assert_eq!(
        prive(avec(json!({ "cle_verifiee": 202611 }))).err(),
        Some(Erreur::Illisible)
    );
}

#[test]
fn prive_nouveaux_champs_ecrits_seulement_s_ils_existent_apres_les_anciens_aller_retour_exact() {
    let p = plein();
    let j = p.en_json().unwrap();
    assert_eq!(
        cles(&j),
        [
            "v", "identite", "contacts", "refuses", "bloques", "boite", "qr", "entree", "niveau"
        ]
    );
    let attendu = json!({
        "v": 1,
        "identite": "ab".repeat(32),
        "contacts": [
            { "ik": "01".repeat(32), "pseudo": "Chloé", "verifie": true, "depuis": 20801 },
            { "ik": "02".repeat(32), "pseudo": "Zoé", "verifie": false, "depuis": 0 },
        ],
        "refuses": ["03".repeat(32)],
        "bloques": ["04".repeat(32), "05".repeat(32)],
        "boite": "cd".repeat(32),
        "qr": "ef".repeat(16),
        "entree": format!("0643686c6fc3a9{}", "11".repeat(100)),
        "niveau": "trouvable",
    });
    assert_eq!(serde_json::from_slice::<Value>(&j).unwrap(), attendu);
    // Forme du site : ni espace ni retour à la ligne, contact dans l'ordre ik, pseudo, verifie, depuis.
    let debut = format!(
        r#""contacts":[{{"ik":"{}","pseudo":"Chloé","verifie":true,"depuis":20801}},"#,
        "01".repeat(32)
    );
    assert!(texte(&j).contains(&debut));
    let relu = Prive::de_json(&j).unwrap();
    assert_eq!(&relu.en_json().unwrap()[..], &j[..]);
    assert_eq!(relu.premiere.contacts, p.premiere.contacts);
    assert_eq!(
        (
            relu.premiere.contacts[0].pseudo(),
            relu.premiere.contacts[0].depuis()
        ),
        ("Chloé", 20_801)
    );
    assert_eq!(
        (
            relu.premiere.contacts[1].verifie(),
            relu.premiere.contacts[1].ik()
        ),
        (false, &ik(2))
    );
    assert_eq!(
        (relu.premiere.refuses, relu.bloques),
        (vec![ik(3)], vec![ik(4), ik(5)])
    );
    assert_eq!(relu.premiere.niveau, Some(Niveau::Trouvable));
    assert_eq!(relu.premiere.identite.map(|x| *x), Some([0xab; 32]));
    assert_eq!(relu.premiere.boite.map(|x| *x), Some([0xcd; 32]));
    assert_eq!(relu.premiere.qr.map(|x| *x), Some([0xef; 16]));
    assert_eq!(relu.premiere.entree, p.premiere.entree);
    for n in [Niveau::Trouvable, Niveau::Introuvable] {
        let p = jeu(Jeu {
            niveau: Some(n),
            ..Jeu::default()
        });
        assert_eq!(
            Prive::de_json(&p.en_json().unwrap())
                .unwrap()
                .premiere
                .niveau,
            Some(n)
        );
    }
    // Chaque champ absent : non écrit.
    for k in [
        "identite", "contacts", "refuses", "bloques", "boite", "qr", "entree", "niveau",
    ] {
        let mut sans = plein();
        match k {
            "identite" => sans.premiere.identite = None,
            "contacts" => sans.premiere.contacts.clear(),
            "refuses" => sans.premiere.refuses.clear(),
            "bloques" => sans.bloques.clear(),
            "boite" => sans.premiere.boite = None,
            "qr" => sans.premiere.qr = None,
            "entree" => sans.premiere.entree = None,
            _ => sans.premiere.niveau = None,
        }
        let j = sans.en_json().unwrap();
        assert!(!cles(&j).contains(&k.to_owned()), "{k}");
        assert_eq!(&Prive::de_json(&j).unwrap().en_json().unwrap()[..], &j[..]);
    }
}

#[test]
fn prive_champ_inconnu_d_un_contact_garde_tel_quel_a_la_reecriture() {
    let c = format!(
        r#"{{"ik":"{}","pseudo":"Chloé","verifie":true,"depuis":1,"cle":"x"}}"#,
        "01".repeat(32)
    );
    let json = format!(r#"{{"v":1,"contacts":[{c}]}}"#);
    let p = Prive::de_json(json.as_bytes()).unwrap();
    assert_eq!(
        (
            p.premiere.contacts[0].pseudo(),
            p.premiere.contacts[0].depuis()
        ),
        ("Chloé", 1)
    );
    assert_eq!(texte(&p.en_json().unwrap()), json);
    // Sans champ inconnu, il est réécrit dans la forme du site (1.0 devient 1).
    let json = json
        .replace(r#","cle":"x""#, "")
        .replace(r#""depuis":1"#, r#""depuis":1.0"#);
    let p = Prive::de_json(json.as_bytes()).unwrap();
    assert_eq!(texte(&p.en_json().unwrap()), json.replace("1.0", "1"));
}

#[test]
fn prive_trousseau_conversations_et_identite_d_appareil_apres_les_autres_champs_en_s_conv() {
    let p = Prive {
        premiere: Jeu {
            conversations: vec![
                Conversation {
                    ik: ik(1),
                    s_conv: Zeroizing::new([0x5c; 32]),
                },
                Conversation {
                    ik: ik(2),
                    s_conv: Zeroizing::new([0x6d; 32]),
                },
            ],
            appareil: Some(Zeroizing::new(vec![0x0a; 435])),
            demandes: Some(Zeroizing::new([&[1, 2][..], &[0xab; 80]].concat())),
            ..plein().premiere
        },
        ..plein()
    };
    let j = p.en_json().unwrap();
    assert_eq!(cles(&j)[9..], ["conversations", "appareil", "demandes"]);
    let o: Value = serde_json::from_slice(&j).unwrap();
    assert_eq!(
        o["conversations"][0],
        json!({ "ik": "01".repeat(32), "s_conv": "5c".repeat(32) })
    );
    assert_eq!(o["appareil"], "0a".repeat(435));
    assert_eq!(o["demandes"], format!("0102{}", "ab".repeat(80)));
    let relu = Prive::de_json(&j).unwrap();
    assert_eq!(&relu.en_json().unwrap()[..], &j[..]);
    assert_eq!(
        (
            relu.premiere.conversations[1].ik,
            *relu.premiere.conversations[1].s_conv
        ),
        (ik(2), [0x6d; 32])
    );
    assert_eq!(
        relu.premiere.appareil.map(|a| a.to_vec()),
        Some(vec![0x0a; 435])
    );
    assert_eq!(relu.premiere.demandes.map(|a| a.len()), Some(82));
}

#[test]
fn prive_lecture_stricte_hex_de_la_bonne_taille_ik_unique_champs_types() {
    let c = json!({ "ik": "01".repeat(32), "pseudo": "Chloé", "verifie": true, "depuis": 1 });
    let c_avec = |k: &str, v: Value| {
        let mut x = c.clone();
        x[k] = v;
        json!({ "contacts": [x] })
    };
    let j = json!({ "ik": "01".repeat(32), "s_conv": "5c".repeat(32) });
    for mauvais in [
        json!({ "identite": "ab".repeat(31) }),
        json!({ "identite": "AB".repeat(32) }),
        json!({ "identite": 12 }),
        json!({ "identite": null }),
        json!({ "boite": "cd".repeat(16) }),
        json!({ "qr": "ef".repeat(32) }),
        json!({ "entree": "abc" }),
        json!({ "entree": "zz" }),
        json!({ "entree": "" }),
        json!({ "entree": "11".repeat(101) }),
        json!({ "entree": "11".repeat(166) }),
        json!({ "niveau": "autre" }),
        json!({ "niveau": 1 }),
        json!({ "demandes": "0101" }),
        json!({ "demandes": format!("0101{}", "ab".repeat(39)) }),
        json!({ "demandes": format!("0101{}", "AB".repeat(40)) }),
        json!({ "demandes": format!("0101{}", "ab".repeat(40 * 256)) }),
        json!({ "demandes": 1 }),
        json!({ "niveau": "code" }),
        json!({ "contacts": {} }),
        json!({ "contacts": [c.clone(), c.clone()] }),
        c_avec("ik", json!("12")),
        c_avec("pseudo", json!(3)),
        c_avec("verifie", json!("oui")),
        c_avec("depuis", json!(-1)),
        c_avec("depuis", json!(4294967296u64)),
        c_avec("depuis", json!(1.5)),
        json!({ "contacts": [{ "ik": "01".repeat(32), "pseudo": "x", "verifie": true }] }),
        json!({ "refuses": ["01".repeat(32), "01".repeat(32)] }),
        json!({ "refuses": ["x"] }),
        json!({ "bloques": ["AB".repeat(32)] }),
        json!({ "bloques": "x" }),
        json!({ "conversations": {} }),
        json!({ "conversations": [j.clone(), j.clone()] }),
        json!({ "conversations": [{ "ik": "12", "s_conv": "5c".repeat(32) }] }),
        json!({ "conversations": [{ "ik": "01".repeat(32), "s_conv": "5C".repeat(32) }] }),
        json!({ "conversations": [{ "ik": "01".repeat(32), "sConv": "5c".repeat(32) }] }),
        json!({ "conversations": [{ "ik": "01".repeat(32), "s_conv": "5c".repeat(32), "x": 1 }] }),
        json!({ "appareil": "abc" }),
        json!({ "appareil": "" }),
        json!({ "appareil": "AB".repeat(40) }),
        json!({ "appareil": "ab".repeat(4097) }),
        json!({ "appareil": 3 }),
    ] {
        assert_eq!(
            prive(avec(mauvais.clone())).err(),
            Some(Erreur::Illisible),
            "{mauvais}"
        );
    }
    // Les bornes passent.
    for bon in [
        json!({ "entree": "11".repeat(102) }),
        json!({ "entree": "11".repeat(165) }),
        json!({ "appareil": "ab".repeat(4096) }),
        json!({ "demandes": format!("0101{}", "ab".repeat(40 * 255)) }),
        c_avec("depuis", json!(4294967295u64)),
    ] {
        assert!(prive(avec(bon.clone())).is_ok(), "{bon}");
    }
}

#[test]
fn prive_ecriture_refusee_doublon_taille_forme() {
    let invalide = |p: Prive| assert_eq!(p.en_json().err(), Some(Erreur::Invalide));
    let c = || Contact::nouveau(ik(1), "a".into(), false, 1);
    invalide(jeu(Jeu {
        contacts: vec![c(), c()],
        ..Jeu::default()
    }));
    invalide(jeu(Jeu {
        refuses: vec![ik(1), ik(1)],
        ..Jeu::default()
    }));
    invalide(Prive {
        bloques: vec![ik(1), ik(1)],
        ..Prive::default()
    });
    let conv = || Conversation {
        ik: ik(1),
        s_conv: Zeroizing::new([2; 32]),
    };
    invalide(jeu(Jeu {
        conversations: vec![conv(), conv()],
        ..Jeu::default()
    }));
    for n in [0, 101, 166] {
        invalide(jeu(Jeu {
            entree: Some(vec![1; n]),
            ..Jeu::default()
        }));
    }
    for n in [0, 4097] {
        invalide(jeu(Jeu {
            appareil: Some(Zeroizing::new(vec![1; n])),
            ..Jeu::default()
        }));
    }
    for n in [2, 41, 43, 2 + 40 * 256] {
        invalide(jeu(Jeu {
            demandes: Some(Zeroizing::new(vec![1; n])),
            ..Jeu::default()
        }));
    }
    // Listes vides : non écrites, la forme d'avant reste.
    let vide = Prive {
        pass: Liste::nouvelle(Vec::new()).unwrap(),
        ..Prive::default()
    };
    assert_eq!(
        &vide.en_json().unwrap()[..],
        &Prive::default().en_json().unwrap()[..]
    );
}

#[test]
fn prive_plein_256_kio_contacts_et_blocages_jusqu_a_la_limite_au_dela_trop_grand() {
    let contacts = |n: u32| {
        let ik = |i: u32| {
            let mut k = [0; 32];
            k[28..].copy_from_slice(&i.to_be_bytes());
            k
        };
        (0..n)
            .map(|i| Contact::nouveau(ik(i), "Camille".into(), false, 20_801))
            .collect()
    };
    // 115 octets par contact, virgule comprise.
    let un = jeu(Jeu {
        contacts: contacts(1),
        ..Jeu::default()
    });
    let (vide, un) = (
        Prive::default().en_json().unwrap().len(),
        un.en_json().unwrap().len(),
    );
    let par_contact = un - vide - r#","contacts":[]"#.len() + 1;
    let max = (262140 - vide - r#","contacts":[]"#.len() + 1) / par_contact;
    let plein = jeu(Jeu {
        contacts: contacts(max as u32),
        ..Jeu::default()
    });
    let j = plein.en_json().unwrap();
    assert_eq!(clair(&j).unwrap().len(), 262144);
    assert_eq!(Prive::de_json(&j).unwrap().premiere.contacts.len(), max);
    let trop = jeu(Jeu {
        contacts: contacts(max as u32 + 1),
        ..Jeu::default()
    });
    assert_eq!(trop.en_json().err(), Some(Erreur::TropGrand));
    // Une entrée trop grande à elle seule ; puis un coffre plein à 60 octets près, où un secret de
    // 32 octets (66 en hex) ne tient plus.
    let entree = |n: usize| Zeroizing::new(format!(r#"{{"id":"{}"}}"#, "a".repeat(n)));
    let avec = |n: usize, identite: bool| Prive {
        pass: Liste::nouvelle(vec![entree(n)]).unwrap(),
        premiere: Jeu {
            identite: identite.then(|| Zeroizing::new([1; 32])),
            ..Jeu::default()
        },
        ..Prive::default()
    };
    assert_eq!(avec(262140, false).en_json().err(), Some(Erreur::TropGrand));
    let n = 262140 - vide - 19 - 60;
    assert_eq!(avec(n, false).en_json().map(|j| j.len()), Ok(262080));
    assert_eq!(avec(n, true).en_json().err(), Some(Erreur::TropGrand));
}

// ------------------------------------------------------------ vecteurs communs du coffre privé

const COFFRE_PRIVE: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../vectors/coffre-prive-v1.json"
);

/// `engine/vectors/coffre-prive-v1.json`, écrit ici (un seul auteur), rejoué par le site
/// (`web/src/account/coffre-prive-vecteurs.test.ts`).
fn coffre_prive_v1() -> Value {
    let racine = r#""v":1"#;
    let k = |n: u8| hex(&ik(n));
    let contact = format!(
        r#"{{"ik":"{}","pseudo":"Chloé","verifie":true,"depuis":20801}}"#,
        k(1)
    );
    let messagerie = format!(
        concat!(
            r#","identite":"{}","contacts":[{},{{"ik":"{}","pseudo":"Zoé \"Z\"","verifie":false,"depuis":0}}]"#,
            r#","refuses":["{}"],"bloques":["{}","{}"],"boite":"{}","qr":"{}","entree":"0643686c6fc3a9{}""#,
            r#","niveau":"trouvable","conversations":[{{"ik":"{}","s_conv":"{}"}}]"#,
            r#","appareil":"{}","demandes":"0102{}","bloque_par":["{}","{}"]"#,
            r#","bloques_infos":[{{"ik":"{}","pseudo":"max","nom":"Max \"M\" é","depuis":20812}}"#,
            r#",{{"ik":"{}","pseudo":"","nom":"","depuis":0}}]"#
        ),
        "ab".repeat(32),
        contact,
        k(2),
        k(3),
        k(4),
        k(5),
        "cd".repeat(32),
        "ef".repeat(16),
        "11".repeat(100),
        k(1),
        "5c".repeat(32),
        "0a".repeat(40),
        "ab".repeat(80),
        k(6),
        k(7),
        k(4),
        k(8),
    );
    let cas = |label: &str, json: String, relu: Option<String>| {
        let relu = relu.unwrap_or_else(|| json.clone());
        json!({ "label": label, "json": json, "relu": relu })
    };
    let vide = format!("{{{racine}}}");
    // Une identité ajoutée porte les champs de la racine, sans les blocages.
    let jeu = |n: u8| {
        format!(
            concat!(
                r#""identite":"{}","contacts":[{}],"refuses":["{}"],"boite":"{}","qr":"{}","entree":"0643686c6fc3a9{}""#,
                r#","niveau":"trouvable","conversations":[{{"ik":"{}","s_conv":"{}"}}],"appareil":"{}","demandes":"0102{}""#
            ),
            k(n),
            contact,
            k(3),
            k(n + 1),
            hex(&[n; 16]),
            hex(&[n; 100]),
            k(1),
            k(n + 2),
            hex(&[n; 40]),
            hex(&[n; 40]),
        )
    };
    let identites = format!(
        concat!(
            r#""identites":[{{"id":"0101010101010101","sorte":"fixe","pseudo":"bruno_pro","nom":"Bruno \"pro\" é","hors_ligne":true,{}}}"#,
            r#",{{"id":"0202020202020202","sorte":"jetable","fin":1798761600000,"pseudo":"vente-velo","nom":"","#,
            r#"{},"cle":[1,null]}},{{"id":"0303030303030303","sorte":"jetable","fin":0,"pseudo":"neuve","nom":"Neuve"}}]"#
        ),
        jeu(20),
        jeu(30)
    );
    let futur = contact.replace("}", r#","cle":"x"}"#);
    let prive = vec![
        cas("vide", vide.clone(), None),
        cas(
            "ancien",
            r#"{"v":1,"pass":[{"id":"p","cle":"é"}],"cle_verifiee":"2026-11"}"#.into(),
            None,
        ),
        cas("messagerie", format!("{{{racine}{messagerie}}}"), None),
        cas(
            "bloque_par_seul",
            format!(r#"{{{racine},"bloque_par":["{}"]}}"#, k(9)),
            None,
        ),
        cas(
            "bloques_infos_seul",
            format!(
                r#"{{{racine},"bloques_infos":[{{"ik":"{}","pseudo":"max","nom":"Max","depuis":4294967295}}]}}"#,
                k(9)
            ),
            None,
        ),
        cas(
            "vu_masque",
            format!(r#"{{{racine},"vu_masque":true}}"#),
            None,
        ),
        cas(
            "identites",
            format!(
                r#"{{{racine}{messagerie},"vu_masque":true,{identites},"interdits":["{}","{}"],"x":1}}"#,
                k(9),
                k(6)
            ),
            None,
        ),
        cas(
            "bloque_par_d_une_ajoutee",
            format!(
                r#"{{{racine},"bloque_par":["{}"],"identites":[{{"id":"0101010101010101","sorte":"fixe","pseudo":"p","nom":"n","bloque_par":["{}"]}}]}}"#,
                k(9),
                k(6)
            ),
            None,
        ),
        cas(
            "scannes_seul",
            format!(r#"{{{racine},"scannes":["{}"]}}"#, k(9)),
            None,
        ),
        cas(
            "interdits_seul",
            format!(r#"{{{racine},"interdits":["{}"]}}"#, k(9)),
            None,
        ),
        cas(
            "contact_champ_inconnu_garde",
            format!(r#"{{{racine},"contacts":[{futur}]}}"#),
            None,
        ),
        cas(
            "contact_hors",
            format!(
                r#"{{{racine},"contacts":[{{"ik":"{}","pseudo":"Chloé","verifie":false,"depuis":20801,"hors":true}}]}}"#,
                k(1)
            ),
            None,
        ),
        cas(
            "champs_inconnus_de_la_racine_gardes_en_dernier",
            format!(
                r#"{{{racine},"bloque_par":["{}"],"w":{{"b":[1,null,"é"],"a":false}},"x":1}}"#,
                k(9)
            ),
            None,
        ),
        cas(
            "listes_vides_non_ecrites",
            format!(
                r#"{{{racine},"pass":[],"contacts":[],"refuses":[],"bloques":[],"conversations":[],"bloque_par":[],"bloques_infos":[]}}"#
            ),
            Some(vide),
        ),
        cas(
            "niveau_introuvable",
            format!(r#"{{{racine},"niveau":"introuvable"}}"#),
            None,
        ),
        cas(
            "categories",
            format!(
                concat!(
                    r#"{{{},"contacts":[{}],"conversations":[{{"ik":"{}","s_conv":"{}"}}]"#,
                    r#","categories":[{{"id":"0707070707070707","nom":"💼 Travail","icone":4,"couleur":3,"membres":["{}","{}"],"x":3}}"#,
                    r#",{{"id":"0000000000000002","nom":"Équipes","couleur":200}}]"#,
                    r#","identites":[{{"id":"0101010101010101","sorte":"fixe","pseudo":"p","nom":"n","categories":[]}}]}}"#
                ),
                racine,
                contact,
                k(2),
                "5c".repeat(32),
                k(1),
                k(2),
            ),
            None,
        ),
        cas(
            "liens_nommes",
            format!(
                r#"{{{racine},"liens":[{{"lien":"{}","nom":"Paul","fin":500000}},{{"lien":"{}","nom":"Été 🌻","fin":500168}}]}}"#,
                "0a".repeat(16),
                "0b".repeat(16),
            ),
            None,
        ),
    ];
    let profil = r#""v":1,"pseudo":"Léa","photo":"AQID","langue":"fr","reglages":{"proposer_profil":true,"theme":"dark"},"pass":null"#;
    let profils = vec![
        cas(
            "identites",
            format!(
                r#"{{{profil},"identites":[{{"id":"0101010101010101","photo":"BAUG"}},{{"id":"0202020202020202","photo":""}}],"x":{{"a":1}}}}"#
            ),
            None,
        ),
        cas("sans_identites", format!("{{{profil}}}"), None),
    ];
    let refus = |label: &str, champ: String| json!({ "label": label, "json": format!("{{{racine},{champ}}}") });
    let info = |reste: &str| format!(r#"{{"ik":"{}",{reste}}}"#, k(1));
    let refus = vec![
        json!({ "label": "version_inconnue", "json": r#"{"v":2}"#, "erreur": "coffre_version" }),
        refus("entree_sans_id", r#""pass":[{"x":1}]"#.into()),
        refus(
            "identite_31_octets",
            format!(r#""identite":"{}""#, "ab".repeat(31)),
        ),
        refus(
            "identite_majuscules",
            format!(r#""identite":"{}""#, "AB".repeat(32)),
        ),
        refus("qr_32_octets", format!(r#""qr":"{}""#, "ef".repeat(32))),
        refus(
            "entree_trop_courte",
            format!(r#""entree":"{}""#, "11".repeat(101)),
        ),
        refus("niveau_inconnu", r#""niveau":"autre""#.into()),
        refus("niveau_code_retire", r#""niveau":"code""#.into()),
        refus(
            "contact_en_double",
            format!(r#""contacts":[{contact},{contact}]"#),
        ),
        refus(
            "contact_depuis_fractionnaire",
            format!(r#""contacts":[{}]"#, contact.replace("20801", "1.5")),
        ),
        refus(
            "refuses_en_double",
            format!(r#""refuses":["{}","{}"]"#, k(1), k(1)),
        ),
        refus(
            "conversation_sconv",
            format!(
                r#""conversations":[{{"ik":"{}","sConv":"{}"}}]"#,
                k(1),
                "5c".repeat(32)
            ),
        ),
        refus(
            "conversation_champ_de_plus",
            format!(
                r#""conversations":[{{"ik":"{}","s_conv":"{}","x":1}}]"#,
                k(1),
                "5c".repeat(32)
            ),
        ),
        refus("appareil_vide", r#""appareil":"""#.into()),
        refus("demandes_sans_cle", r#""demandes":"0101""#.into()),
        refus(
            "bloque_par_en_double",
            format!(r#""bloque_par":["{}","{}"]"#, k(1), k(1)),
        ),
        refus(
            "bloque_par_majuscules",
            format!(r#""bloque_par":["{}"]"#, "AB".repeat(32)),
        ),
        refus(
            "bloque_par_pas_une_liste",
            format!(r#""bloque_par":"{}""#, k(1)),
        ),
        refus(
            "bloques_infos_en_double",
            format!(
                r#""bloques_infos":[{0},{0}]"#,
                info(r#""pseudo":"a","nom":"b","depuis":1"#)
            ),
        ),
        refus(
            "bloques_infos_sans_nom",
            format!(
                r#""bloques_infos":[{}]"#,
                info(r#""pseudo":"a","depuis":1"#)
            ),
        ),
        refus(
            "bloques_infos_champ_de_plus",
            format!(
                r#""bloques_infos":[{}]"#,
                info(r#""pseudo":"a","nom":"b","depuis":1,"x":1"#)
            ),
        ),
        refus(
            "bloques_infos_jour_pas_entier",
            format!(
                r#""bloques_infos":[{}]"#,
                info(r#""pseudo":"a","nom":"b","depuis":1.5"#)
            ),
        ),
        refus(
            "bloques_infos_jour_trop_grand",
            format!(
                r#""bloques_infos":[{}]"#,
                info(r#""pseudo":"a","nom":"b","depuis":4294967296"#)
            ),
        ),
        refus(
            "bloques_infos_pas_une_liste",
            format!(
                r#""bloques_infos":{}"#,
                info(r#""pseudo":"a","nom":"b","depuis":1"#)
            ),
        ),
    ];
    json!({
        "about": "Contenu du coffre privé (JSON v: 1), champs de la messagerie compris : `prive` (json lu puis réécrit = relu, octet pour octet, par le site et par le moteur des apps), `profil` (de même, pour le coffre de profil), `refus` (json refusé par les deux : coffre_illisible, sauf `erreur`). Auteur : engine/messagerie/tests/coffres.rs.",
        "prive": prive,
        "profil": profils,
        "refus": refus,
    })
}

#[test]
fn vecteurs_coffre_prive() {
    let v = coffre_prive_v1();
    let texte_v = format!("{}\n", serde_json::to_string_pretty(&v).unwrap());
    if std::env::var_os("SHH_GEN_COFFRE_PRIVE").is_some() {
        std::fs::write(COFFRE_PRIVE, &texte_v).unwrap();
    }
    let lu = std::fs::read_to_string(COFFRE_PRIVE).expect("coffre-prive-v1.json");
    assert_eq!(lu, texte_v, "coffre-prive-v1.json n'est plus celui du test");
    let v: Value = serde_json::from_str(&lu).unwrap();
    for c in v["prive"].as_array().unwrap() {
        let p = Prive::de_json(c["json"].as_str().unwrap().as_bytes());
        let relu = p.and_then(|p| p.en_json()).unwrap();
        assert_eq!(texte(&relu), c["relu"].as_str().unwrap(), "{}", c["label"]);
    }
    for c in v["profil"].as_array().unwrap() {
        let p = Profil::de_json(c["json"].as_str().unwrap().as_bytes());
        let relu = p.and_then(|p| p.en_json()).unwrap();
        assert_eq!(texte(&relu), c["relu"].as_str().unwrap(), "{}", c["label"]);
    }
    let messagerie = Prive::de_json(v["prive"][2]["json"].as_str().unwrap().as_bytes()).unwrap();
    assert_eq!(messagerie.premiere.bloque_par, [ik(6), ik(7)]);
    let max = Bloque {
        ik: ik(4),
        pseudo: "max".into(),
        nom: "Max \"M\" é".into(),
        depuis: 20812,
    };
    let sans = Bloque {
        ik: ik(8),
        pseudo: String::new(),
        nom: String::new(),
        depuis: 0,
    };
    assert_eq!(messagerie.bloques_infos, [max.clone(), sans]);
    let double = Prive {
        bloques_infos: vec![max.clone(), max],
        ..Prive::default()
    };
    assert_eq!(double.en_json().err(), Some(Erreur::Invalide));
    for c in v["refus"].as_array().unwrap() {
        let attendu = match c["erreur"].as_str() {
            Some("coffre_version") => Erreur::Version,
            _ => Erreur::Illisible,
        };
        let lu = Prive::de_json(c["json"].as_str().unwrap().as_bytes());
        assert_eq!(lu.err(), Some(attendu), "{}", c["label"]);
    }
    assert_eq!(
        (
            v["prive"].as_array().unwrap().len(),
            v["refus"].as_array().unwrap().len()
        ),
        (17, 24)
    );
}

#[test]
fn prive_bloque_par_ecrit_apres_demandes_s_il_n_est_pas_vide_doublon_refuse() {
    let p = Prive {
        premiere: Jeu {
            demandes: Some(Zeroizing::new(vec![1; 42])),
            bloque_par: vec![ik(8), ik(9)],
            ..Jeu::default()
        },
        ..Prive::default()
    };
    let j = p.en_json().unwrap();
    let fin = format!(
        r#","bloque_par":["{}","{}"]}}"#,
        "08".repeat(32),
        "09".repeat(32)
    );
    assert!(texte(&j).ends_with(&fin));
    assert_eq!(
        Prive::de_json(&j).unwrap().premiere.bloque_par,
        [ik(8), ik(9)]
    );
    let double = Prive {
        premiere: Jeu {
            bloque_par: vec![ik(8), ik(8)],
            ..Jeu::default()
        },
        ..Prive::default()
    };
    assert_eq!(double.en_json().err(), Some(Erreur::Invalide));
}

/// Canaux, après tout le reste : d'un abonné, puis d'un administrateur.
#[test]
fn prive_canaux_en_dernier_forme_exacte_doublon_et_rang_faux_refuses() {
    let un = |n: u8, a: Option<u8>| AuCoffre {
        s: Zeroizing::new([n; 32]),
        fondateur: [9; 32],
        a: a.map(|rang| SecretAdministrateurs {
            rang,
            a: Zeroizing::new([3; 32]),
        }),
    };
    let avec = |canaux| Prive {
        premiere: Jeu {
            canaux,
            ..Jeu::default()
        },
        ..Prive::default()
    };
    let j = avec(vec![un(1, None), un(2, Some(7))]).en_json().unwrap();
    let [s1, s2, f, a] = ["01", "02", "09", "03"].map(|x| x.repeat(32));
    let fin = format!(
        r#","canaux":[{{"s":"{s1}","fondateur":"{f}"}},{{"s":"{s2}","fondateur":"{f}","rang":7,"a":"{a}"}}]}}"#
    );
    assert!(texte(&j).ends_with(&fin), "{}", texte(&j));
    let l = Prive::de_json(&j).unwrap().premiere.canaux;
    assert!(l[0].a.is_none() && l[0].id() != l[1].id());
    assert!(l[1].a == un(2, Some(7)).a);
    for (bon, faux) in [
        ("\"rang\":7", "\"rang\":256"),
        ("\"rang\":7,", ""),
        (s2.as_str(), s1.as_str()),
    ] {
        let j = texte(&j).replace(bon, faux);
        assert!(Prive::de_json(j.as_bytes()).is_err(), "{faux}");
    }
    let double = avec(vec![un(1, None), un(1, Some(0))]);
    assert_eq!(double.en_json().err(), Some(Erreur::Invalide));
}

/// Vecteur « categories » : une discussion et un groupe rangés, une automatique renommée, l'autre
/// supprimée ; un champ d'une version future gardé.
#[test]
fn prive_categories_lues_rien_de_change_sans_elles() {
    let v = coffre_prive_v1();
    let cas = v["prive"].as_array().unwrap();
    let cas = cas.iter().find(|c| c["label"] == "categories").unwrap();
    let json = cas["json"].as_str().unwrap();
    let p = Prive::de_json(json.as_bytes()).unwrap();
    let l = p.categories(None);
    let vues: Vec<_> = l.iter().map(|c| (c.id, c.nom.as_str())).collect();
    let attendu = [([7; 8], "💼 Travail"), (Categorie::GROUPES, "Équipes")];
    assert_eq!(vues, attendu);
    assert_eq!(l[0].membres, [ik(1), ik(2)]);
    let codes: Vec<_> = l.iter().map(|c| (c.icone, c.couleur)).collect();
    assert_eq!(codes, [(4, 3), (0, 200)]);
    assert!(l[1].est_automatique() && !l[0].est_automatique());
    assert_eq!(texte(&p.en_json().unwrap()), json);

    assert!(p.categories(Some([1; 8])).is_empty());

    // Toutes supprimées : elles ne reviennent pas ; jamais touchées : les deux automatiques.
    let vide = Prive::de_json(br#"{"v":1,"categories":[]}"#).unwrap();
    assert!(vide.categories(None).is_empty());
    assert_eq!(
        texte(&vide.en_json().unwrap()),
        r#"{"v":1,"categories":[]}"#
    );
    let ids = |p: &Prive| p.categories(None).iter().map(|c| c.id).collect::<Vec<_>>();
    let autos = [Categorie::CONVERSATIONS, Categorie::GROUPES];
    assert_eq!(ids(&Prive::default()), autos);
    assert!(Prive::default().categories(Some([1; 8])).is_empty());
}

#[test]
fn prive_categories_lecture_stricte() {
    let lire = |l: &str| {
        let j = format!(r#"{{"v":1,"categories":{l}}}"#);
        Prive::de_json(j.as_bytes()).err()
    };
    let une = |id: &str, reste: &str| format!(r#"[{{"id":"{id}"{reste}}}]"#);
    let (a, k) = ("07".repeat(8), hex(&ik(1)));
    let bonne = format!(r#","nom":"a","membres":["{k}"]"#);
    assert_eq!(lire(&une(&a, &bonne)), None);
    assert_eq!(lire(&une("0000000000000001", "")), None);
    // Plus longue, ou plus nombreuses : une version future, pas un coffre abîmé.
    let long = format!(r#","nom":"{}""#, "a".repeat(60));
    assert_eq!(lire(&une(&a, &long)), None);
    let dix: Vec<_> = (0..10)
        .map(|i| format!(r#"{{"id":"{i:016x}","nom":"a"}}"#))
        .collect();
    assert_eq!(lire(&format!("[{}]", dix.join(","))), None);
    for l in [
        "{}".to_owned(),
        "[1]".to_owned(),
        une("07", &bonne),
        une(&a, ""),
        une(&a, r#","nom":"""#),
        une(&a, r#","nom":1"#),
        une(&a, r#","nom":"a","icone":-1"#),
        une(&a, r#","nom":"a","couleur":"3""#),
        une(&a, &format!(r#","nom":"a","membres":["{k}","{k}"]"#)),
        une(&a, r#","nom":"a","membres":["07"]"#),
        une("0000000000000002", &format!(r#","membres":["{k}"]"#)),
        format!("[{0},{0}]", une(&a, &bonne).trim_matches(['[', ']'])),
    ] {
        assert_eq!(lire(&l), Some(Erreur::Illisible), "{l}");
    }
}

#[test]
fn prive_categories_ecriture_refusee_comme_la_lecture() {
    let c = Categorie::nouvelle("a".into(), vec![]).unwrap();
    for l in [vec![c.clone(), c], vec![Categorie::automatique([7; 8])]] {
        let categories = Some(l);
        let p = jeu(Jeu {
            categories,
            ..Jeu::default()
        });
        assert_eq!(p.en_json().err(), Some(Erreur::Invalide));
    }
}

/// Le serveur ne voit qu'un palier : pour un compte courant, le même avec et sans catégories.
#[test]
fn prive_categories_dans_le_palier_du_coffre() {
    let palier = |contacts: u8, rangees: usize| {
        let un = |i| Contact::nouveau(ik(i), "Camille".into(), false, 20_801);
        let conv = |i| Conversation {
            ik: ik(i),
            s_conv: Zeroizing::new([i; 32]),
        };
        let p = jeu(Jeu {
            contacts: (0..contacts).map(un).collect(),
            conversations: (0..contacts).map(conv).collect(),
            appareil: Some(Zeroizing::new(vec![1; 300])),
            ..Jeu::default()
        });
        let j = p.en_json().unwrap();
        let mut t = texte(&j).strip_suffix('}').unwrap().to_owned();
        let membres: Vec<_> = (0..contacts)
            .map(|i| format!("\"{}\"", hex(&ik(i))))
            .collect();
        let une = |i| {
            let m = membres.join(",");
            format!(
                r#"{{"id":"{i:016x}","nom":"{}","membres":[{m}]}}"#,
                "é".repeat(20)
            )
        };
        let l: Vec<_> = (3..3 + rangees).map(une).collect();
        t += &format!(r#","categories":[{}]}}"#, l.join(","));
        let p = Prive::de_json(t.as_bytes()).unwrap();
        clair(&p.en_json().unwrap()).unwrap().len()
    };
    for (contacts, attendu) in [(5, 4096), (40, 16384), (150, 65536)] {
        assert_eq!([palier(contacts, 0), palier(contacts, 1)], [attendu; 2]);
    }
    // Huit catégories où tout le monde est rangé : 200 contacts tiennent encore.
    assert_eq!(palier(200, 8), 262144);
}

fn ajoutee(n: u8, duree: Duree) -> Ajoutee {
    Ajoutee {
        id: [n; 8],
        duree,
        prolongee: 0,
        pseudo: "neuve".into(),
        nom: "Neuve".into(),
        hors_ligne: false,
        jeu: Jeu::default(),
        inconnus: Default::default(),
    }
}

#[test]
fn prive_identites_ajoutees_lues_champ_par_champ() {
    let v = coffre_prive_v1();
    let cas = v["prive"].as_array().unwrap();
    let cas = cas.iter().find(|c| c["label"] == "identites").unwrap();
    let p = Prive::de_json(cas["json"].as_str().unwrap().as_bytes()).unwrap();
    assert_eq!(p.interdits, [ik(9), ik(6)]);
    let [pro, velo, neuve] = &p.identites[..] else {
        panic!("trois identités attendues");
    };
    assert_eq!(
        (pro.id, pro.duree, pro.hors_ligne),
        ([1; 8], Duree::Fixe, true)
    );
    assert_eq!(
        (pro.pseudo.as_str(), pro.nom.as_str()),
        ("bruno_pro", "Bruno \"pro\" é")
    );
    assert_eq!(
        velo.duree,
        Duree::Jetable {
            fin: 1_798_761_600_000
        }
    );
    assert!(!velo.hors_ligne);
    assert_eq!(velo.jeu.identite.as_ref().map(|x| **x), Some(ik(30)));
    assert_eq!(velo.jeu.contacts[0].pseudo(), "Chloé");
    assert_eq!(*velo.jeu.conversations[0].s_conv, ik(32));
    assert!(neuve.jeu.identite.is_none());
    assert_eq!(p.premiere.identite.as_ref().map(|x| **x), Some([0xab; 32]));
}

#[test]
fn prive_identites_lecture_stricte_une_fixe_deux_jetables_au_plus() {
    let fixe = json!({ "id": "01".repeat(8), "sorte": "fixe", "pseudo": "a", "nom": "A" });
    let jetable = |n: u8| json!({ "id": hex(&[n; 8]), "sorte": "jetable", "fin": 1, "pseudo": "a", "nom": "A" });
    let change = |k: &str, v: Value| {
        let mut x = jetable(1);
        x[k] = v;
        json!([x])
    };
    let sans = |k: &str| {
        let mut x = jetable(1);
        x.as_object_mut().unwrap().remove(k);
        json!([x])
    };
    for bon in [
        json!([]),
        json!([fixe, jetable(2), jetable(3)]),
        change("fin", json!(VERSION_MAX)),
    ] {
        assert!(prive(avec(json!({ "identites": bon }))).is_ok(), "{bon}");
    }
    let mut fixe2 = fixe.clone();
    fixe2["id"] = json!("02".repeat(8));
    for mauvais in [
        json!({}),
        json!([jetable(1), jetable(1)]),
        json!([fixe, fixe2]),
        json!([jetable(1), jetable(2), jetable(3)]),
        change("id", json!("01")),
        change("sorte", json!("autre")),
        change("sorte", json!("fixe")),
        change("fin", json!(-1)),
        change("fin", json!(1.5)),
        change("fin", json!(VERSION_MAX + 1)),
        change("hors_ligne", json!(1)),
        change("identite", json!("ab")),
        change("contacts", json!([1])),
        sans("id"),
        sans("fin"),
        sans("pseudo"),
        sans("nom"),
    ] {
        let lu = prive(avec(json!({ "identites": mauvais })));
        assert_eq!(lu.err(), Some(Erreur::Illisible), "{mauvais}");
    }
    let lu = prive(avec(
        json!({ "interdits": ["01".repeat(32), "01".repeat(32)] }),
    ));
    assert_eq!(lu.err(), Some(Erreur::Illisible));
}

#[test]
fn prive_identites_ecriture_refusee_comme_la_lecture() {
    let avec = |identites: Vec<Ajoutee>| Prive {
        identites,
        ..Prive::default()
    };
    let jetable = |n: u8| ajoutee(n, Duree::Jetable { fin: 1 });
    let mauvais_jeu = Ajoutee {
        jeu: Jeu {
            refuses: vec![ik(1), ik(1)],
            ..Jeu::default()
        },
        ..jetable(1)
    };
    for l in [
        vec![jetable(1), jetable(1)],
        vec![ajoutee(1, Duree::Fixe), ajoutee(2, Duree::Fixe)],
        vec![jetable(1), jetable(2), jetable(3)],
        vec![ajoutee(
            1,
            Duree::Jetable {
                fin: VERSION_MAX + 1,
            },
        )],
        vec![mauvais_jeu],
    ] {
        assert_eq!(avec(l).en_json().err(), Some(Erreur::Invalide));
    }
    let interdits = Prive {
        interdits: vec![ik(1), ik(1)],
        ..Prive::default()
    };
    assert_eq!(interdits.en_json().err(), Some(Erreur::Invalide));
}

/// Vignette la plus grande.
fn vignette(n: u8) -> Vec<u8> {
    let mut v = vec![n; VIGNETTE_MAX];
    v[..3].copy_from_slice(&[0xFF, 0xD8, 0xFF]);
    v
}

#[test]
fn profil_photos_des_identites_ajoutees_quatre_photos_tiennent_au_dela_refuse() {
    let photo = |n: u8, taille: usize| PhotoAjoutee {
        id: [n; 8],
        photo: vec![n; taille],
        vignette: Some(vignette(n)),
    };
    let plein = Profil {
        photo: Some(vec![7; 65536]),
        vignette: Some(vignette(7)),
        identites: (1..4).map(|n| photo(n, 32768)).collect(),
        ..lea()
    };
    let j = plein.en_json().unwrap();
    assert_eq!(clair(&j).unwrap().len(), 262144);
    assert_eq!(Profil::de_json(&j), Ok(plein));
    let avec = |identites| Profil { identites, ..lea() };
    assert_eq!(
        avec(vec![photo(1, 32769)]).en_json().err(),
        Some(Erreur::PhotoTropGrande)
    );
    for mauvaise in [
        vec![0xFF, 0xD8],
        vec![7; 10],
        [vignette(1), vec![0]].concat(),
    ] {
        let vignette = Some(mauvaise);
        assert_eq!(
            Profil { vignette, ..lea() }.en_json().err(),
            Some(Erreur::Vignette)
        );
    }
    let lue = profil(json!({ "v": 1, "pseudo": "Lea", "langue": "fr", "vignette": "AQID" }));
    assert_eq!(lue.unwrap().vignette, None);
    assert_eq!(
        avec(vec![photo(1, 1), photo(1, 1)]).en_json().err(),
        Some(Erreur::Invalide)
    );
    let lire = |identites: Value| {
        profil(json!({ "v": 1, "pseudo": "Lea", "langue": "fr", "identites": identites }))
    };
    let une = json!({ "id": "01".repeat(8), "photo": "AQID" });
    assert!(lire(json!([une])).is_ok());
    for mauvais in [
        json!({}),
        json!([une, une]),
        json!([{ "id": "01".repeat(8) }]),
        json!([{ "id": "01", "photo": "AQID" }]),
        json!([{ "id": "01".repeat(8), "photo": "a".repeat(43692) }]),
    ] {
        assert_eq!(lire(mauvais.clone()), Err(Erreur::Illisible), "{mauvais}");
    }
}

/// Clé publique d'une puce, tirée d'une graine.
fn puce(graine: u8) -> preuve::ClePub {
    let c = p256::ecdsa::SigningKey::from_slice(&[graine; 32]).unwrap();
    let p = c.verifying_key().to_sec1_point(false);
    p.as_bytes().try_into().unwrap()
}

/// D42-197 : téléphone et visage reconnus, ou bouclier perdu, gardés avec le contact ; un ancien
/// contact n'en a pas.
#[test]
fn prive_bouclier_garde_avec_le_contact() {
    let coffre = |suite: &str| {
        let c = format!(
            r#"{{"ik":"{}","pseudo":"Lina","verifie":false,"depuis":1{suite}}}"#,
            "01".repeat(32)
        );
        format!(r#"{{"v":1,"contacts":[{c}]}}"#)
    };
    let (t, v) = (hex(&puce(10)), hex(&puce(20)));
    let reconnue = |visage| Reconnue::nouvelle(ik(1), puce(10), visage).unwrap();
    for (suite, attendu) in [
        (String::new(), None),
        (
            format!(r#","telephone":"{t}""#),
            Some(Bouclier::Reconnue(reconnue(None))),
        ),
        (
            format!(r#","telephone":"{t}","visage":"{v}""#),
            Some(Bouclier::Reconnue(reconnue(Some(puce(20))))),
        ),
        (r#","perdu":true"#.into(), Some(Bouclier::Perdu)),
    ] {
        let json = coffre(&suite);
        let p = Prive::de_json(json.as_bytes()).unwrap();
        assert_eq!(p.premiere.contacts[0].bouclier(), attendu.as_ref());
        assert_eq!(texte(&p.en_json().unwrap()), json);
    }
    for hostile in [
        format!(r#","visage":"{v}""#),
        format!(r#","telephone":"{t}","visage":"{t}""#),
        format!(r#","telephone":"{}""#, "04".repeat(65)),
        format!(r#","telephone":"{t}","perdu":true"#),
        r#","perdu":false"#.into(),
    ] {
        assert!(
            Prive::de_json(coffre(&hostile).as_bytes()).is_err(),
            "{hostile}"
        );
    }
}

// ------------------------------------------------------------ le téléphone, la clé vérifiée

/// Vecteurs communs avec le site (`web/src/account/telephone.test.ts`) : un texte que le site
/// ignorerait n'est ni écrit ni relu.
#[test]
fn telephone_declare_champ_par_champ_comme_le_site_le_juge() {
    let v: Value = serde_json::from_str(include_str!("../../vectors/telephone-v1.json")).unwrap();
    let cas = v["cas"].as_array().unwrap();
    assert!(cas.len() > 15);
    for c in cas {
        let de = |k: &str| c["telephone"][k].as_str().unwrap_or("");
        let t = Telephone::declare(de("marque"), de("modele"), de("systeme"), de("app"));
        let p = profil(json!({ "v": 1, "pseudo": "Lea", "langue": "fr",
            "telephone": c["telephone"] }));
        let lu = p.unwrap().telephone;
        for (k, x) in [
            ("marque", &t.marque),
            ("modele", &t.modele),
            ("systeme", &t.systeme),
            ("app", &t.app),
        ] {
            let attendu = c["attendu"][k].as_str();
            assert_eq!(x.as_deref(), attendu, "{} : {k}", c["nom"]);
            let lu = lu.as_ref().and_then(|l| match k {
                "marque" => l.marque.as_deref(),
                "modele" => l.modele.as_deref(),
                "systeme" => l.systeme.as_deref(),
                _ => l.app.as_deref(),
            });
            assert_eq!(lu, attendu, "{} relu : {k}", c["nom"]);
        }
        // L'avenir se juge à l'affichage, sur le site : ici, seulement une vraie minute.
        if c["nom"] != "moment futur" {
            let vu = lu.and_then(|l| l.vu).is_some();
            assert_eq!(vu, c["attendu"]["vu"].is_string(), "{}", c["nom"]);
        }
    }
}

#[test]
fn profil_telephone_et_cle_verifiee_a_leur_place_faux_ignores() {
    let p = Profil {
        cle_verifiee: Some("2026-06".into()),
        telephone: Some(Telephone {
            vu: Some(1_798_649_280_000 / 60_000),
            ..Telephone::declare("Google", "Pixel 9", "", "1.2.0")
        }),
        ..lea()
    };
    let j = p.en_json().unwrap();
    assert!(texte(&j).ends_with(concat!(
        r#""pass":null,"cle_verifiee":"2026-06","telephone":{"marque":"Google","#,
        r#""modele":"Pixel 9","app":"1.2.0","vu":"2026-12-30T16:48Z"}}"#
    )));
    assert_eq!(Profil::de_json(&j), Ok(p));
    for faux in [json!("2026-13"), json!(202612), json!(null)] {
        let p = profil(json!({ "v": 1, "pseudo": "Lea", "langue": "fr", "cle_verifiee": faux }));
        assert_eq!(p.unwrap().cle_verifiee, None);
    }
    let invalide = Profil {
        cle_verifiee: Some("juin".into()),
        ..lea()
    };
    assert_eq!(invalide.en_json().err(), Some(Erreur::Invalide));
}

#[test]
fn rappel_de_la_cle_six_mois_apres_le_mois_de_la_derniere_preuve() {
    let jour = |j: u64| j * 86_400_000;
    // 30 juin, 1er juillet, 31 décembre 2026, 1er janvier 2027.
    for (j, mois) in [
        (20_634, "2026-06"),
        (20_635, "2026-07"),
        (20_818, "2026-12"),
        (20_819, "2027-01"),
    ] {
        assert_eq!(mois_de(jour(j)), mois);
    }
    let avec = |m: &str| Profil {
        cle_verifiee: Some(m.into()),
        ..lea()
    };
    assert!(!avec("2026-07").cle_a_verifier(jour(20_818)));
    assert!(avec("2026-07").cle_a_verifier(jour(20_819)));
    assert!(avec("2026-06").cle_a_verifier(jour(20_818)));
    assert!(!lea().cle_a_verifier(jour(20_819)));
}

/// Ce qu'un contact a signé pour nous suit le coffre ; une forme fausse rend le coffre illisible, comme
/// tout champ connu.
#[test]
fn preuve_de_parler_gardee_avec_le_contact() {
    let p = Parle::lire(&[7; 68]);
    let c = Contact::nouveau(ik(1), "a".into(), false, 1).avec_parle(p.clone());
    let j = jeu(Jeu {
        contacts: vec![c],
        ..Jeu::default()
    });
    let json = j.en_json().unwrap();
    let relu = Prive::de_json(&json).unwrap();
    assert_eq!(relu.premiere.contacts[0].parle(), Some(&p));
    let court = texte(&json).replace("\"parle\":\"Bw", "\"parle\":\"");
    assert_ne!(court.as_bytes(), &json[..]);
    assert!(Prive::de_json(court.as_bytes()).is_err());
}

/// Prolongations d'une jetable : écrites seulement s'il y en a, relues telles quelles.
#[test]
fn prive_jetable_prolongee() {
    let mut a = ajoutee(1, Duree::Jetable { fin: 1 });
    for (n, ecrit) in [(0, false), (2, true)] {
        a.prolongee = n;
        let p = Prive {
            identites: vec![a.clone()],
            ..Prive::default()
        };
        let j = p.en_json().unwrap();
        let texte = std::str::from_utf8(&j).unwrap();
        assert_eq!(texte.contains("\"prolongee\":2"), ecrit);
        assert_eq!(Prive::de_json(&j).unwrap().identites[0].prolongee, n);
    }
}
