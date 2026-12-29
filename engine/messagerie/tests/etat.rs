//! État gardé (`src/garde.rs`) : scénarios repris de `web/src/messagerie/etat.test.ts` (la part
//! pure : forme JSON, champs absents, échéances, purge des clairs, sortie d'un envoi), attentes
//! écrites à la main, enregistrés dans `engine/vectors/etat-messagerie-v1.json` puis rejoués à
//! partir du fichier seul.
use serde_json::{Value, json};
use shhdrop_messagerie::protocole::Id;
use shhdrop_messagerie::{Appareil, Conv, Envoi, REFUSES, Raison, Refuse, Secret, echeance};

const FICHIER: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../vectors/etat-messagerie-v1.json"
);
const T: u64 = 1_700_000_000_000;
const CLAIR: &str = "cmVuZGV6LXZvdXMgYSBsYSBnYXJlIGEgbWlkaQ";

/// La conversation de `etat.test.ts` (trames de 8 octets au lieu de 4 140), telle que le site
/// l'écrit.
fn complete() -> Value {
    json!({
        "ik_autre": "oaGhoaGhoaGhoaGhoaGhoaGhoaGhoaGhoaGhoaGhoaE",
        "boite": "AQEBAQEBAQEBAQEBAQEBAQ",
        "ecriture": "4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eE",
        "lecture": "0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dE",
        "mls": "TU1NTU3FxcXFxcXFxcXFxcXFxcXFxcXFxcXFxcXFxcXFxcXFxU1NTU1N",
        "curseur": 7,
        "envois": [
            { "id": "00".repeat(16), "trames": ["cXFxcXFxcXE", "cnJycnJycnI"], "depuis": T, "echeance": T + 300_000, "epoque": 3, "clair": CLAIR, "minuteur": 2, "profil": false },
            { "id": "ff".repeat(16), "trames": ["c3Nzc3Nzc3M"], "depuis": T + 1, "echeance": T + 1, "epoque": 4, "clair": null, "minuteur": 0, "profil": false },
        ],
        "accepte": false,
        "qr": true,
        "actif": true,
        "maj": T + 2,
        "pseudo": "bob",
        "profil": true,
        "retenus": [{ "id": "11".repeat(16), "trames": ["dHR0dHR0dHQ"], "depuis": T + 3, "echeance": 1_702_592_000_003u64, "epoque": 5, "clair": CLAIR, "minuteur": 1, "profil": true }],
        "recents": [{ "id": "33".repeat(16), "trames": [], "depuis": T + 4, "echeance": T + 3_600_004, "epoque": 5, "clair": CLAIR, "minuteur": 3, "profil": false }],
        "expires": ["44".repeat(16)],
        "refuses": [{ "id": "55".repeat(16), "raison": "boite" }],
        "vus": ["22".repeat(16)],
        "perdue": true,
        "cree": 1_699_000_000_000u64,
        "retour_depuis": 1_699_500_000_000u64,
    })
}

fn appareil_complet() -> Value {
    json!({ "identite": "HR0dHR0d", "kps": ["a2tra2s"], "vues": ["ab".repeat(32)], "decisions": 3, "publies": ["bGxsbGxsbA"] })
}

fn blocages() -> Value {
    json!([{ "boite": "33".repeat(16), "lecture": "REREREREREREREREREREREREREREREREREREREREREQ" }])
}

fn blocages_avec_ecriture() -> Value {
    json!([{ "boite": "33".repeat(16), "lecture": "REREREREREREREREREREREREREREREREREREREREREQ", "ecriture": "4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eE" }])
}

fn sans(mut v: Value, cles: &[&str]) -> Value {
    for c in cles {
        v.as_object_mut().unwrap().remove(*c);
    }
    v
}

fn avec(mut v: Value, cle: &str, x: Value) -> Value {
    v[cle] = x;
    v
}

/// `complete()` dont le premier envoi a `cle` changée (`None` : retirée).
fn envoi_change(cle: &str, x: Option<Value>) -> Value {
    let mut v = complete();
    let e = v["envois"][0].as_object_mut().unwrap();
    match x {
        Some(x) => e.insert(cle.into(), x),
        None => e.remove(cle),
    };
    v
}

fn lectures() -> Vec<Value> {
    let ancienne = {
        let mut v = sans(
            complete(),
            &["expires", "refuses", "perdue", "cree", "retour_depuis"],
        );
        for l in ["envois", "retenus", "recents"] {
            for e in v[l].as_array_mut().unwrap() {
                let e = e.as_object_mut().unwrap();
                e.remove("echeance");
                e.remove("profil");
            }
        }
        v
    };
    // Sans `echeance` : celle du minuteur ; sans `profil` : un message ; sans `cree` : `maj`.
    let relue = {
        let mut v = complete();
        v["retenus"][0]["profil"] = json!(false);
        v["expires"] = json!([]);
        v["refuses"] = json!([]);
        v["perdue"] = json!(false);
        v["cree"] = json!(T + 2);
        v["retour_depuis"] = Value::Null;
        v
    };
    let vide = {
        let mut v = complete();
        for (c, x) in [
            ("envois", json!([])),
            ("retenus", Value::Null),
            ("recents", json!([])),
            ("expires", Value::Null),
            ("refuses", Value::Null),
            ("vus", json!([])),
            ("mls", json!("")),
            ("pseudo", json!("")),
            ("retour_depuis", Value::Null),
        ] {
            v[c] = x;
        }
        v
    };
    let vide_relue = avec(
        avec(vide.clone(), "expires", json!([])),
        "refuses",
        json!([]),
    );
    let minimale = avec(
        avec(vide_relue.clone(), "lecture", json!("")),
        "retour_depuis",
        json!(T + 3),
    );
    let en_trop = avec(
        avec(complete(), "c", json!("empreinte")),
        "inconnu",
        json!({ "x": 1 }),
    );
    vec![
        json!({ "nom": "complete", "json": complete(), "relu": complete() }),
        json!({ "nom": "champs_absents_lus_par_defaut", "json": ancienne, "relu": relue }),
        json!({ "nom": "listes_vides_et_nuls", "json": vide, "relu": vide_relue }),
        json!({ "nom": "cles_inconnues_ignorees", "json": en_trop, "relu": complete() }),
        json!({ "nom": "minimale_sans_lecture_ni_mls", "json": minimale, "relu": minimale }),
    ]
}

fn appareils() -> Vec<Value> {
    let vide = json!({ "identite": null, "kps": [], "vues": [], "decisions": 0, "publies": [] });
    vec![
        json!({ "nom": "vide", "json": vide, "relu": vide }),
        json!({ "nom": "complet", "json": appareil_complet(), "relu": appareil_complet() }),
        json!({ "nom": "cles_inconnues_ignorees", "json": avec(appareil_complet(), "c", json!("x")), "relu": appareil_complet() }),
        json!({ "nom": "blocages_avec_ecriture", "json": avec(appareil_complet(), "blocages", blocages_avec_ecriture()), "relu": avec(appareil_complet(), "blocages", blocages_avec_ecriture()) }),
        json!({ "nom": "blocages", "json": avec(appareil_complet(), "blocages", blocages()), "relu": avec(appareil_complet(), "blocages", blocages()) }),
        json!({ "nom": "blocages_vides_pas_ecrits", "json": avec(appareil_complet(), "blocages", json!([])), "relu": appareil_complet() }),
    ]
}

/// Refusés par le site comme par le moteur.
fn refus() -> Vec<Value> {
    let mut l = Vec::new();
    let mut conv = |nom: String, json: Value| {
        l.push(json!({ "nom": nom, "sorte": "conversation", "json": json }))
    };
    for c in [
        "ik_autre", "boite", "ecriture", "lecture", "mls", "curseur", "envois", "accepte", "qr",
        "actif", "maj", "pseudo", "profil", "retenus", "recents", "vus",
    ] {
        conv(format!("sans_{c}"), sans(complete(), &[c]));
    }
    for (nom, cle, x) in [
        ("curseur_negatif", "curseur", json!(-1)),
        ("curseur_fractionnaire", "curseur", json!(1.5)),
        ("curseur_en_texte", "curseur", json!("7")),
        ("curseur_2_53", "curseur", json!(9_007_199_254_740_992u64)),
        ("accepte_en_texte", "accepte", json!("true")),
        ("pseudo_nul", "pseudo", Value::Null),
        ("perdue_nulle", "perdue", Value::Null),
        ("cree_nul", "cree", Value::Null),
        ("retour_depuis_en_texte", "retour_depuis", json!("1")),
        ("envois_pas_une_liste", "envois", json!({})),
        ("recents_nuls", "recents", Value::Null),
        ("mls_en_nombre", "mls", json!(1)),
        ("base64_standard", "mls", json!("a+bc")),
        ("base64_bourre", "mls", json!("YWI=")),
        ("base64_longueur_1_mod_4", "mls", json!("YWJjZ")),
        ("base64_bits_de_bourrage", "mls", json!("YWJ")),
        ("expires_nombre", "expires", json!([1])),
        ("vus_nombre", "vus", json!([1])),
        (
            "refus_raison_inconnue",
            "refuses",
            json!([{ "id": "55".repeat(16), "raison": "limite" }]),
        ),
        ("refus_sans_id", "refuses", json!([{ "raison": "boite" }])),
        ("refus_nul", "refuses", json!([null])),
        ("envoi_nul", "envois", json!([null])),
    ] {
        conv(nom.into(), avec(complete(), cle, x));
    }
    for (nom, cle, x) in [
        ("envoi_minuteur_7", "minuteur", Some(json!(7))),
        ("envoi_sans_minuteur", "minuteur", None),
        ("envoi_profil_nul", "profil", Some(Value::Null)),
        ("envoi_echeance_nulle", "echeance", Some(Value::Null)),
        ("envoi_sans_clair", "clair", None),
        ("envoi_id_en_nombre", "id", Some(json!(1))),
        ("envoi_sans_trames", "trames", None),
        ("envoi_trame_en_nombre", "trames", Some(json!([1]))),
        ("envoi_sans_depuis", "depuis", None),
        ("envoi_sans_epoque", "epoque", None),
    ] {
        conv(nom.into(), envoi_change(cle, x));
    }
    for (nom, json) in [
        ("sans_identite", sans(appareil_complet(), &["identite"])),
        (
            "kps_pas_une_liste",
            avec(appareil_complet(), "kps", json!("a2tra2s")),
        ),
        ("vues_nombre", avec(appareil_complet(), "vues", json!([1]))),
        (
            "blocage_sans_lecture",
            avec(
                appareil_complet(),
                "blocages",
                json!([{ "boite": "33".repeat(16) }]),
            ),
        ),
        (
            "blocage_ecriture_trop_courte",
            avec(
                appareil_complet(),
                "blocages",
                json!([{ "boite": "33".repeat(16), "lecture": "REREREREREREREREREREREREREREREREREREREREREQ", "ecriture": "4eHh" }]),
            ),
        ),
        (
            "decisions_negatives",
            avec(appareil_complet(), "decisions", json!(-1)),
        ),
        ("sans_decisions", sans(appareil_complet(), &["decisions"])),
        (
            "publies_base64_bourre",
            avec(appareil_complet(), "publies", json!(["YWI="])),
        ),
        ("sans_publies", sans(appareil_complet(), &["publies"])),
    ] {
        l.push(json!({ "nom": nom, "sorte": "appareil", "json": json }));
    }
    l
}

/// Refusés par le moteur seulement : tailles exactes, identifiants en hex minuscule de 16 octets,
/// entiers écrits en entiers. Le site n'écrit rien de tel.
fn refus_moteur() -> Vec<Value> {
    let conv =
        |nom: &str, json: Value| json!({ "nom": nom, "sorte": "conversation", "json": json });
    vec![
        conv(
            "ik_autre_31_octets",
            avec(
                complete(),
                "ik_autre",
                json!("oaGhoaGhoaGhoaGhoaGhoaGhoaGhoaGhoaGhoaGhoQ"),
            ),
        ),
        conv(
            "boite_15_octets",
            avec(complete(), "boite", json!("AQEBAQEBAQEBAQEBAQEB")),
        ),
        conv("ecriture_vide", avec(complete(), "ecriture", json!(""))),
        conv("lecture_vide", avec(complete(), "lecture", json!(""))),
        conv("curseur_7_0", avec(complete(), "curseur", json!(7.0))),
        conv(
            "envoi_id_pas_hex",
            envoi_change("id", Some(json!("z".repeat(32)))),
        ),
        conv(
            "envoi_id_majuscules",
            envoi_change("id", Some(json!("AB".repeat(16)))),
        ),
        conv(
            "envoi_id_15_octets",
            envoi_change("id", Some(json!("ab".repeat(15)))),
        ),
        conv("vus_pas_hex", avec(complete(), "vus", json!(["message"]))),
        conv(
            "expires_17_octets",
            avec(complete(), "expires", json!(["44".repeat(17)])),
        ),
        json!({ "nom": "vues_majuscules", "sorte": "appareil", "json": avec(appareil_complet(), "vues", json!(["AB".repeat(32)])) }),
        json!({ "nom": "vues_impaires", "sorte": "appareil", "json": avec(appareil_complet(), "vues", json!(["abc"])) }),
    ]
}

fn id(x: u8) -> Id {
    [x; 16]
}

fn clair() -> Option<Secret> {
    Some(Secret::new(b"rendez-vous a la gare a midi".to_vec()))
}

fn envoi(x: u8, minuteur: u8, trames: &[u8]) -> Envoi {
    Envoi {
        id: id(x),
        trames: trames.iter().map(|t| vec![*t; 8]).collect(),
        depuis: T,
        echeance: echeance(minuteur, T).unwrap(),
        epoque: 2,
        clair: if minuteur == 0 { None } else { clair() },
        minuteur,
        profil: false,
        retire: None,
    }
}

/// Le dépôt à vider suit l'envoi d'une relance à l'autre.
#[test]
fn depot_a_vider_garde_avec_l_envoi() {
    let e = Envoi {
        retire: Some(id(9)),
        ..envoi(1, 2, &[7])
    };
    let c = base(vec![e.clone(), envoi(2, 2, &[8])], None, vec![]);
    let lu = Conv::de_json(&c.en_json()).unwrap();
    assert_eq!(lu.envois[0].retire, e.retire);
    assert_eq!(lu.envois[1].retire, None);
}

fn base(envois: Vec<Envoi>, retenus: Option<Vec<Envoi>>, recents: Vec<Envoi>) -> Conv {
    Conv {
        envois,
        retenus,
        recents,
        ..Conv::de_json(&complete()).unwrap()
    }
}

fn purges() -> Vec<Value> {
    let mut l = Vec::new();
    let mut cas = |nom: &str, c: &Conv, t: u64, attendu: Option<&Conv>| {
        let mut x = c.clone();
        assert_eq!(x.purger_clairs(t), attendu.is_some(), "{nom}");
        assert!(x == *attendu.unwrap_or(c), "{nom}");
        l.push(json!({ "nom": nom, "conv": c.en_json(), "t": t, "attendu": attendu.map(Conv::en_json) }));
    };

    // À l'échéance, le clair part, les trames chiffrées restent ; un Commit reste tel quel.
    let c = base(
        vec![envoi(0xa, 2, &[0x71]), envoi(0xb, 0, &[0x72])],
        None,
        vec![],
    );
    let mut a = c.clone();
    a.envois[0].clair = None;
    cas("envoi_avant_l_echeance", &c, T + 299_999, None);
    cas(
        "envoi_non_remis_perd_son_clair_et_garde_ses_trames",
        &c,
        T + 300_000,
        Some(&a),
    );

    // Maintenant plus de 5 min sous `depuis` vaut échéance passée.
    let c = base(vec![envoi(0xa, 6, &[0x71])], None, vec![envoi(0xb, 6, &[])]);
    let mut a = c.clone();
    a.envois[0].clair = None;
    a.recents.clear();
    cas("horloge_reculee_de_5_min", &c, T - 300_000, None);
    cas("horloge_reculee_efface", &c, T - 300_001, Some(&a));

    let paire = || vec![envoi(0xa, 2, &[]), envoi(0xb, 3, &[])];
    let c = base(vec![], Some(paire()), paire());
    let a = base(
        vec![],
        Some(vec![envoi(0xb, 3, &[])]),
        vec![envoi(0xb, 3, &[])],
    );
    cas("retenus_suivent_la_meme_regle", &c, T + 300_000, Some(&a));
    cas(
        "retenus_et_recents_tous_echus",
        &c,
        T + 3_600_000,
        Some(&base(vec![], Some(vec![]), vec![])),
    );

    let c = base(vec![], None, vec![envoi(0xa, 1, &[])]);
    cas(
        "des_lu_jamais_dans_recents",
        &c,
        T,
        Some(&base(vec![], None, vec![])),
    );

    // Un « Dès lu » de l'utilisateur quitte les retenus avec la boîte d'envoi ; le profil y reste.
    let profil = Envoi {
        profil: true,
        ..envoi(0xc, 1, &[])
    };
    let retenus = vec![envoi(0xa, 1, &[]), envoi(0xb, 1, &[]), profil.clone()];
    let c = base(vec![envoi(0xa, 1, &[])], Some(retenus.clone()), vec![]);
    let a = base(
        vec![envoi(0xa, 1, &[])],
        Some(vec![envoi(0xa, 1, &[]), profil.clone()]),
        vec![],
    );
    cas("des_lu_retenu_jusqu_a_l_accuse", &c, T, Some(&a));
    let c = base(vec![], Some(retenus), vec![]);
    cas(
        "des_lu_sorti_de_la_boite_d_envoi",
        &c,
        T,
        Some(&base(vec![], Some(vec![profil]), vec![])),
    );
    l
}

fn sorties() -> Vec<Value> {
    let mut l = Vec::new();
    let mut cas = |nom: &str, c: &Conv, x: Id, refus: Option<Raison>, attendu: &Conv| {
        let mut s = c.clone();
        s.sortir(&x, refus);
        assert!(s == *attendu, "{nom}");
        let refus = refus.map(|r| if r == Raison::Boite { "boite" } else { "trame" });
        l.push(json!({ "nom": nom, "conv": c.en_json(), "id": hex(&x), "refus": refus, "attendu": attendu.en_json() }));
    };
    let un = || vec![envoi(0xa, 3, &[])];
    let c = base(
        vec![envoi(0xa, 3, &[0x71]), envoi(0xb, 3, &[0x72])],
        Some(un()),
        un(),
    );
    let reste = vec![envoi(0xb, 3, &[0x72])];
    cas(
        "accuse",
        &c,
        id(0xa),
        None,
        &base(reste.clone(), Some(un()), un()),
    );
    let mut a = base(reste, Some(vec![]), vec![]);
    a.refuses.push(Refuse {
        id: id(0xa),
        raison: Raison::Trame,
    });
    cas(
        "refuse_par_le_serveur",
        &c,
        id(0xa),
        Some(Raison::Trame),
        &a,
    );
    cas("envoi_inconnu", &c, id(0xc), None, &c);

    // Les REFUSES derniers.
    let refuse = |i: usize| Refuse {
        id: [i as u8; 16],
        raison: Raison::Boite,
    };
    let mut c = base(vec![], None, vec![]);
    c.refuses = (0..REFUSES).map(refuse).collect();
    let mut a = c.clone();
    a.refuses = (1..=REFUSES).map(refuse).collect();
    cas(
        "refus_gardes_les_100_derniers",
        &c,
        [REFUSES as u8; 16],
        Some(Raison::Boite),
        &a,
    );
    l
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn document() -> Value {
    let durees = [
        0,
        2_592_000_000u64,
        300_000,
        3_600_000,
        86_400_000,
        604_800_000,
        2_592_000_000,
    ];
    let echeances: Vec<Value> = (0..7)
        .map(|m| json!({ "minuteur": m, "depuis": T, "echeance": T + durees[m] }))
        .collect();
    json!({
        "about": "État de la messagerie gardé sur l'appareil (engine/messagerie/src/garde.rs, porté de web/src/messagerie/etat.ts), produit par le moteur Rust (engine/messagerie/tests/etat.rs, SHH_GEN_ETAT_MESSAGERIE=1). Octets en base64url sans bourrage, identifiants en hex minuscule, entiers en nombres JSON (tous sous 2^53). Voir engine/vectors/README.md.",
        "echeances": echeances,
        "conversations": lectures(),
        "appareils": appareils(),
        "refus": refus(),
        "refus_moteur": refus_moteur(),
        "purges": purges(),
        "sorties": sorties(),
    })
}

fn liste<'a>(v: &'a Value, cle: &str) -> &'a Vec<Value> {
    v[cle].as_array().unwrap_or_else(|| panic!("{cle}"))
}

fn nom(x: &Value) -> &str {
    x["nom"].as_str().expect("nom")
}

fn entier(v: &Value) -> u64 {
    v.as_u64().expect("entier")
}

/// Le fichier rejoué à partir de ses seules entrées.
fn rejouer(v: &Value) {
    for x in liste(v, "echeances") {
        let m = u8::try_from(entier(&x["minuteur"])).unwrap();
        assert_eq!(
            echeance(m, entier(&x["depuis"])),
            Some(entier(&x["echeance"]))
        );
    }
    assert_eq!(echeance(7, T), None);
    for x in liste(v, "conversations") {
        let c = Conv::de_json(&x["json"]).unwrap_or_else(|| panic!("{}", nom(x)));
        assert_eq!(c.en_json(), x["relu"], "{}", nom(x));
    }
    for x in liste(v, "appareils") {
        let a = Appareil::de_json(&x["json"]).unwrap_or_else(|| panic!("{}", nom(x)));
        assert_eq!(a.en_json(), x["relu"], "{}", nom(x));
    }
    for x in liste(v, "refus").iter().chain(liste(v, "refus_moteur")) {
        let lu = match x["sorte"].as_str() {
            Some("conversation") => Conv::de_json(&x["json"]).is_some(),
            Some("appareil") => Appareil::de_json(&x["json"]).is_some(),
            _ => panic!("sorte"),
        };
        assert!(!lu, "{}", nom(x));
    }
    for x in liste(v, "purges") {
        let mut c = Conv::de_json(&x["conv"]).expect("conv");
        let change = c.purger_clairs(entier(&x["t"]));
        assert_eq!(change, !x["attendu"].is_null(), "{}", nom(x));
        let attendu = if change { &x["attendu"] } else { &x["conv"] };
        assert_eq!(c.en_json(), *attendu, "{}", nom(x));
    }
    for x in liste(v, "sorties") {
        let mut c = Conv::de_json(&x["conv"]).expect("conv");
        let id: Id = std::array::from_fn(|i| {
            u8::from_str_radix(&x["id"].as_str().expect("id")[2 * i..2 * i + 2], 16).unwrap()
        });
        let refus = match x["refus"].as_str() {
            None => None,
            Some("boite") => Some(Raison::Boite),
            Some("trame") => Some(Raison::Trame),
            Some(_) => panic!("refus"),
        };
        c.sortir(&id, refus);
        assert_eq!(c.en_json(), x["attendu"], "{}", nom(x));
    }
}

/// Forme canonique : un cas par ligne.
fn texte(v: &Value) -> String {
    let sections = v.as_object().unwrap().iter().map(|(cle, x)| match x {
        Value::Array(l) => {
            let cas: Vec<String> = l.iter().map(Value::to_string).collect();
            format!("\"{cle}\": [\n{}\n]", cas.join(",\n"))
        }
        x => format!("\"{cle}\": {x}"),
    });
    format!("{{\n{}\n}}\n", sections.collect::<Vec<_>>().join(",\n"))
}

#[test]
fn vecteurs_etat_messagerie() {
    let texte = texte(&document());
    if std::env::var_os("SHH_GEN_ETAT_MESSAGERIE").is_some() {
        std::fs::write(FICHIER, &texte).unwrap();
    }
    let lu = std::fs::read_to_string(FICHIER).expect("etat-messagerie-v1.json");
    assert!(
        lu == texte,
        "etat-messagerie-v1.json n'est plus celui du moteur"
    );
    rejouer(&serde_json::from_str(&lu).unwrap());
}

/// Chaque lecture valide redonne exactement la structure : rien n'est perdu entre deux écritures.
#[test]
fn aller_retour() {
    let c = Conv::de_json(&complete()).unwrap();
    assert!(Conv::de_json(&c.en_json()) == Some(c.clone()));
    assert_eq!(
        (c.curseur, c.envois.len(), c.envois[0].trames.len()),
        (7, 2, 2)
    );
    assert_eq!(c.envois[0].trames[1], [0x72; 8]);
    assert_eq!(c.mls.len(), 42);
    assert_eq!(c.retenus.as_ref().map(Vec::len), Some(1));
    let a = Appareil::de_json(&appareil_complet()).unwrap();
    assert!(Appareil::de_json(&a.en_json()) == Some(a.clone()));
    assert_eq!(
        a.identite.as_deref().map(Vec::as_slice),
        Some(&[0x1d; 6][..])
    );
    assert!(Appareil::de_json(&Appareil::default().en_json()) == Some(Appareil::default()));
}
