// Vecteurs communs : engine/vectors/protege-v1.json, PRODUIT PAR CE MOTEUR, rejoué par les apps.
//
// Régénérer (après un changement voulu, relu) :
//   SHH_GEN_PROTEGE=1 cargo test -p shhdrop-salon --lib messages_conv
// Sans la variable, `vecteurs_protege` échoue si le fichier n'est plus exactement celui que
// produit le moteur, puis rejoue chaque cas à partir de ses seules entrées. Le coffre de
// référence `REFERENCE` a été calculé par un programme indépendant (Python : `cryptography`
// pour Argon2id, PyNaCl pour XChaCha20-Poly1305) et écrit ici à la main.
use super::*;
use crate::message::{Message, decoder};
use serde_json::json;
use shhdrop_core::kdf::sha256;

const FILE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../vectors/protege-v1.json");

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex(v: &Value) -> Vec<u8> {
    let s = v.as_str().expect("chaîne hex");
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).expect("hex"))
        .collect()
}

fn arr<const N: usize>(v: &Value) -> [u8; N] {
    unhex(v).try_into().expect("taille")
}

fn s(v: &Value) -> &str {
    v.as_str().expect("chaîne")
}

/// Entrée fixe : SHA-256(UTF-8(« shhgone/vecteurs/protege-v1/ » + étiquette)), tronqué à `N`.
fn derive<const N: usize>(label: &str) -> [u8; N] {
    sha256(format!("shhgone/vecteurs/protege-v1/{label}").as_bytes())[..N]
        .try_into()
        .unwrap()
}

const T: u64 = 1_798_070_400_000;

fn texte_c(x: &str) -> Contenu {
    Contenu::Texte {
        x: Zeroizing::new(x.into()),
    }
}

fn piece_c(label: &str, palier: u32, mime: &str, taille: u64) -> Contenu {
    Contenu::Piece {
        r: Graine::new(derive(&format!("r/{label}"))),
        piece: derive(&format!("piece/{label}")),
        palier,
        mime: mime.into(),
        taille,
    }
}

fn clair(c: &Contenu) -> String {
    let mut w = plafond();
    ecrire_contenu(&mut w, c).unwrap();
    String::from_utf8(w.0.to_vec()).unwrap()
}

fn env(label: &str, message: MessageConv) -> EnveloppeConv {
    EnveloppeConv {
        id: derive(&format!("id/{label}")),
        heure_ms: T,
        regle: Regle::UneHeure,
        message,
    }
}

fn protege(genre: Genre, duree_ms: Option<u32>, coffre: Coffre) -> MessageConv {
    MessageConv::Protege {
        secours: "Message protégé".into(),
        genre,
        duree_ms,
        coffre,
    }
}

fn cle_telephone() -> [u8; 65] {
    let mut cle = [4; 65];
    cle[1..33].copy_from_slice(&derive::<32>("telephone_x"));
    cle[33..].copy_from_slice(&derive::<32>("telephone_y"));
    cle
}

fn preuve(par_visage: Option<Vec<u8>>) -> MessageConv {
    MessageConv::PreuveReponse {
        cible: derive("id/preuve_demande"),
        telephone: cle_telephone(),
        par_telephone: vec![0x30; 70],
        par_visage,
    }
}

fn telephone(n: usize) -> MessageConv {
    let (cle, signature) = (cle_telephone(), vec![0x30; n]);
    MessageConv::Telephone { cle, signature }
}

fn parle() -> Parle {
    Parle {
        jour: 20_819,
        sig: [0x5A; 64],
    }
}

fn entree(n: usize) -> MessageConv {
    let signee = vec![1; n];
    MessageConv::Entree { signee }
}

fn vignette(image: Option<Vec<u8>>) -> MessageConv {
    MessageConv::Vignette { image }
}

fn jpeg(taille: usize) -> Vec<u8> {
    let mut v = vec![9; taille];
    v[..3].copy_from_slice(&[0xFF, 0xD8, 0xFF]);
    v
}

/// Seule la vignette dépasse une charge, jusqu'à sa borne ; un autre format est refusé.
#[test]
fn vignette_bornee_et_seule_a_depasser_une_charge() {
    let e = env("vignette", vignette(Some(jpeg(VIGNETTE_MAX))));
    let o = encoder_conv(&e).unwrap();
    assert!(o.len() > MAX_CHARGE);
    assert_eq!(decoder_conv(&o), Ok(Some(e)));
    for mauvaise in [jpeg(VIGNETTE_MAX + 1), vec![], b"GIF89a".to_vec()] {
        let e = env("vignette", vignette(Some(mauvaise)));
        assert_eq!(encoder_conv(&e).unwrap_err(), Error::MessageInvalide);
    }
    let x = "a".repeat(MAX_CHARGE);
    let long = json_de(&env("q", MessageConv::Question { x: "b".into() }));
    let long = long.replace("\"b\"", &format!("\"{x}\""));
    assert_eq!(
        decoder_conv(long.as_bytes()).unwrap_err(),
        Error::MessageInvalide
    );
}

fn sondage(reponses: &[&str], fin_ms: u64) -> MessageConv {
    MessageConv::Sondage(Sondage {
        question: "Dimanche, on fait quoi ?".into(),
        reponses: reponses.iter().map(|r| (*r).into()).collect(),
        plusieurs: true,
        cache: false,
        fin_ms,
    })
}

fn vote(choix: &[u8]) -> MessageConv {
    let cible = derive("id/sondage");
    let choix = choix.to_vec();
    MessageConv::Vote { cible, choix }
}

fn invitation(nom: &str) -> MessageConv {
    let s_conv = Graine::new(derive("groupe"));
    let acces = Graine::new(derive("groupe-acces"));
    let nom = nom.into();
    MessageConv::Groupe { s_conv, acces, nom }
}

fn candidat(nom: &str) -> MessageConv {
    MessageConv::GroupeCandidat {
        ik: derive("candidat"),
        acces: derive("groupe-acces"),
        nom: nom.into(),
    }
}

fn proposition(nom: &str) -> MessageConv {
    MessageConv::GroupeProposition {
        groupe: derive("id/groupe"),
        nom: nom.into(),
    }
}

#[test]
fn invitation_sondage_et_vote_bornes() {
    let fin = T + VOTE_MAX_MS;
    let longue = "é".repeat(REPONSE_MAX);
    let six = [longue.as_str(); REPONSES_MAX];
    for m in [
        invitation("Vacances 🌊"),
        proposition("Vacances 🌊"),
        candidat("Carole"),
        candidat(""),
        sondage(&["Le lac", "Un ciné"], T + 1),
        sondage(&six, fin),
        vote(&[]),
        vote(&[0, 5]),
    ] {
        let e = env("bonne", m);
        assert_eq!(decoder_conv(&encoder_conv(&e).unwrap()), Ok(Some(e)));
    }
    let long = "a".repeat(REPONSE_MAX + 1);
    for m in [
        invitation(""),
        invitation(" a"),
        proposition(""),
        candidat(" a"),
        sondage(&["seule"], fin),
        sondage(&["a"; REPONSES_MAX + 1], fin),
        sondage(&["a", ""], fin),
        sondage(&["a", "b\nc"], fin),
        sondage(&["a", &long], fin),
        sondage(&["a", "b"], T),
        sondage(&["a", "b"], fin + 1),
        vote(&[1, 1]),
        vote(&[2, 1]),
        vote(&[6]),
    ] {
        let e = env("mauvaise", m);
        assert_eq!(encoder_conv(&e).unwrap_err(), Error::MessageInvalide);
    }
}

fn json_de(e: &EnveloppeConv) -> String {
    String::from_utf8(encoder_conv(e).unwrap().to_vec()).unwrap()
}

/// Les quatre coffres à code des vecteurs : (étiquette, genre, contenu, code).
fn cas_coffres() -> Vec<(&'static str, Genre, Contenu, &'static str)> {
    vec![
        (
            "texte",
            Genre::Texte,
            texte_c("Le code de la porte est 4812."),
            "1234",
        ),
        (
            "texte_unicode",
            Genre::Texte,
            texte_c("« Été » \"ici\"\n👩‍👧 à 18 h"),
            "0000",
        ),
        (
            "vocal",
            Genre::Vocal,
            piece_c("vocal", 16, "audio/ogg", 48_213),
            "9999",
        ),
        (
            "photo",
            Genre::Photo,
            piece_c("photo", 80, "image/jpeg", 2_400_117),
            "0420",
        ),
    ]
}

fn coffre_de(label: &str, genre: Genre, c: &Contenu, code: &str) -> Coffre {
    sceller_code_avec(
        &derive(&format!("id/{label}")),
        genre,
        c,
        code,
        derive(&format!("sel/{label}")),
        derive(&format!("nonce/{label}")),
    )
    .unwrap()
}

fn champs(coffre: &Coffre) -> (&[u8; 16], &[u8; 24], &[u8]) {
    let Coffre::Code {
        sel,
        nonce,
        chiffre,
    } = coffre
    else {
        panic!("coffre à code attendu")
    };
    (sel, nonce, chiffre)
}

// ------------------------------------------------------------------------- vecteurs

fn constants() -> Value {
    json!({
        "tentatives": TENTATIVES,
        "affichage_ms": AFFICHAGE_MS,
        "taille_code": TAILLE_CODE,
        "etiquette": String::from_utf8(ETIQUETTE_PROTEGE.to_vec()).unwrap(),
        "argon2id": {"ops": 3, "mem": 67_108_864},
        "json_max": JSON_MAX,
    })
}

fn coffres() -> Value {
    Value::Array(
        cas_coffres()
            .iter()
            .map(|(label, genre, c, code)| {
                let coffre = coffre_de(label, *genre, c, code);
                let (sel, nonce, chiffre) = champs(&coffre);
                json!({
                    "label": label,
                    "id": hex(&derive::<16>(&format!("id/{label}"))),
                    "genre": genre.nom(),
                    "code": code,
                    "sel": hex(sel),
                    "nonce": hex(nonce),
                    "clair": clair(c),
                    "cle": hex(&*cle_code(code, sel).unwrap()),
                    "chiffre": hex(chiffre),
                })
            })
            .collect(),
    )
}

/// Ouvertures du coffre « texte » (code 1234) : `attendu` = « ouvert », « mauvais_code » ou
/// « message_invalide ».
fn ouvertures() -> Value {
    let id: IdMessage = derive("id/texte");
    let sel: [u8; 16] = derive("sel/texte");
    let nonce: [u8; 24] = derive("nonce/texte");
    let (_, genre, c, code) = cas_coffres().remove(0);
    let bon = coffre_de("texte", genre, &c, code);
    let (_, _, chiffre) = champs(&bon);
    let change = |i: usize| {
        let mut v = chiffre.to_vec();
        v[i] ^= 1;
        Coffre::Code {
            sel,
            nonce,
            chiffre: v,
        }
    };
    let brut = |clair: &str| {
        chiffrer(
            &id,
            genre,
            Zeroizing::new(clair.as_bytes().to_vec()),
            code,
            sel,
            nonce,
        )
        .unwrap()
    };
    let autre_id: IdMessage = derive("id/vocal");
    let mut sel_change = bon.clone();
    if let Coffre::Code { sel, .. } = &mut sel_change {
        sel[0] ^= 1;
    }
    let mut nonce_change = bon.clone();
    if let Coffre::Code { nonce, .. } = &mut nonce_change {
        nonce[23] ^= 1;
    }
    let mut cas: Vec<(&str, IdMessage, Genre, Coffre, &str)> = vec![
        ("bon_code", id, genre, bon.clone(), code),
        ("code_voisin", id, genre, bon.clone(), "1235"),
        ("code_0000", id, genre, bon.clone(), "0000"),
        ("chiffre_change", id, genre, change(0), code),
        ("tag_change", id, genre, change(chiffre.len() - 1), code),
        ("sel_change", id, genre, sel_change, code),
        ("nonce_change", id, genre, nonce_change, code),
        ("autre_message", autre_id, genre, bon.clone(), code),
        ("autre_genre", id, Genre::Photo, bon.clone(), code),
        (
            "tag_seul",
            id,
            genre,
            {
                let (s, n, c) = champs(&bon);
                Coffre::Code {
                    sel: *s,
                    nonce: *n,
                    chiffre: c[c.len() - TAG..].to_vec(),
                }
            },
            code,
        ),
        (
            "clair_cle_en_trop",
            id,
            genre,
            brut(r#"{"x":"a","y":1}"#),
            code,
        ),
        (
            "clair_texte_non_nettoye",
            id,
            genre,
            brut(r#"{"x":"a\t"}"#),
            code,
        ),
        (
            "clair_cle_repetee",
            id,
            genre,
            brut(r#"{"x":"a","x":"a"}"#),
            code,
        ),
        (
            "clair_piece_pour_texte",
            id,
            genre,
            brut(&clair(&piece_c("vocal", 16, "audio/ogg", 1))),
            code,
        ),
        ("clair_pas_json", id, genre, brut("a"), code),
    ];
    for (label, code) in [
        ("code_vide", ""),
        ("code_3_chiffres", "123"),
        ("code_5_chiffres", "12345"),
        ("code_lettre", "12a4"),
        ("code_espace", " 123"),
        ("code_signe", "+123"),
        ("code_chiffres_pleine_chasse", "１２３４"),
        ("code_chiffres_arabes", "١٢٣٤"),
    ] {
        cas.push((label, id, genre, bon.clone(), code));
    }
    Value::Array(
        cas.into_iter()
            .map(|(label, id, genre, coffre, code)| {
                let (sel, nonce, chiffre) = champs(&coffre);
                json!({
                    "label": label,
                    "id": hex(&id),
                    "genre": genre.nom(),
                    "sel": hex(sel),
                    "nonce": hex(nonce),
                    "chiffre": hex(chiffre),
                    "code": code,
                    "attendu": match ouvrir_code(&id, genre, &coffre, code) {
                        Ok(Some(_)) => "ouvert".to_string(),
                        Ok(None) => "mauvais_code".to_string(),
                        Err(e) => e.to_string(),
                    },
                })
            })
            .collect(),
    )
}

fn valides() -> Vec<(&'static str, EnveloppeConv)> {
    let c = cas_coffres();
    let code = |i: usize| coffre_de(c[i].0, c[i].1, &c[i].2, c[i].3);
    let cible: IdMessage = derive("id/cible");
    vec![
        (
            "protege_face_texte",
            env(
                "face_texte",
                protege(Genre::Texte, None, Coffre::Face(c[1].2.clone())),
            ),
        ),
        (
            "protege_face_vocal",
            env(
                "face_vocal",
                protege(Genre::Vocal, Some(12_500), Coffre::Face(c[2].2.clone())),
            ),
        ),
        (
            "protege_face_photo",
            env(
                "face_photo",
                protege(Genre::Photo, None, Coffre::Face(c[3].2.clone())),
            ),
        ),
        (
            "protege_code_texte",
            env("texte", protege(Genre::Texte, None, code(0))),
        ),
        (
            "protege_code_texte_unicode",
            env("texte_unicode", protege(Genre::Texte, None, code(1))),
        ),
        (
            "protege_code_vocal",
            env("vocal", protege(Genre::Vocal, Some(0), code(2))),
        ),
        (
            "protege_code_photo",
            env("photo", protege(Genre::Photo, None, code(3))),
        ),
        (
            "question",
            env(
                "question",
                MessageConv::Question {
                    x: "Où s'est-on vus la première fois ?".into(),
                },
            ),
        ),
        (
            "question_reponse",
            env(
                "reponse",
                MessageConv::QuestionReponse {
                    cible,
                    x: "Au marché de Noël".into(),
                },
            ),
        ),
        (
            "verdict_accepte",
            env(
                "verdict_oui",
                MessageConv::QuestionVerdict {
                    cible,
                    accepte: true,
                },
            ),
        ),
        (
            "verdict_refuse",
            env(
                "verdict_non",
                MessageConv::QuestionVerdict {
                    cible,
                    accepte: false,
                },
            ),
        ),
        (
            "protege_echec",
            env("echec", MessageConv::ProtegeEchec { cible }),
        ),
        (
            "epingle",
            env("epingle", MessageConv::Epingle { cible, pose: true }),
        ),
        (
            "epingle_retiree",
            env("epingle_non", MessageConv::Epingle { cible, pose: false }),
        ),
        ("nettoyage", env("nettoyage", MessageConv::Nettoyage)),
        (
            "vu_discret",
            env("vu_discret", MessageConv::VuDiscret { ids: vec![cible] }),
        ),
        (
            "capture",
            env("capture", MessageConv::Capture(Capture::Ordinaire)),
        ),
        (
            "ecran_filme",
            env("capture", MessageConv::Capture(Capture::Filmee)),
        ),
        (
            "capture_protege_bloquee",
            env(
                "capture",
                MessageConv::Capture(Capture::Protege {
                    nature: Nature::Message,
                    reussie: false,
                }),
            ),
        ),
        (
            "capture_unique_reussie",
            env(
                "capture",
                MessageConv::Capture(Capture::Unique {
                    nature: Nature::Photo,
                    reussie: true,
                }),
            ),
        ),
        ("fin", env("fin", MessageConv::Fin)),
        ("adieu", env("adieu", MessageConv::Adieu)),
        (
            "preuve_demande",
            env(
                "preuve_demande",
                MessageConv::PreuveDemande {
                    nonce: derive("nonce_preuve"),
                },
            ),
        ),
        (
            "preuve_visage",
            env("preuve_visage", preuve(Some(vec![0x30; 72]))),
        ),
        ("preuve_visage_change", env("preuve_change", preuve(None))),
        ("telephone", env("telephone", telephone(71))),
        ("entree", env("entree", entree(102 + 3))),
        ("parle", env("parle", MessageConv::Parle(parle(), None))),
        (
            "parle_age",
            env("parle_age", MessageConv::Parle(parle(), Some([0x6B; 68]))),
        ),
        ("vignette", env("vignette", vignette(Some(jpeg(2_000))))),
        ("vignette_retiree", env("vignette_retiree", vignette(None))),
        ("groupe", env("groupe", invitation("Vacances 🌊"))),
        (
            "groupe_proposition",
            env("groupe_proposition", proposition("Vacances 🌊")),
        ),
        (
            "groupe_accord",
            env(
                "groupe_accord",
                MessageConv::GroupeAccord {
                    groupe: derive("id/groupe"),
                },
            ),
        ),
        (
            "groupe_candidat",
            env("groupe_candidat", candidat("Carole")),
        ),
        (
            "sondage",
            env("sondage", sondage(&["Le lac", "Un ciné"], T + VOTE_MAX_MS)),
        ),
        ("vote", env("vote", vote(&[0, 1]))),
        ("vote_retire", env("vote_retire", vote(&[]))),
    ]
}

/// Texte de secours lu par un moteur qui ne connaît pas la sorte (`decoder`).
fn secours(json: &str) -> Value {
    match decoder(json.as_bytes()).unwrap().message {
        Message::Inconnu { x, .. } => json!(x),
        m => panic!("sorte connue de message.rs : {m:?}"),
    }
}

fn messages_valides() -> Value {
    Value::Array(
        valides()
            .iter()
            .map(|(label, e)| {
                let j = json_de(e);
                json!({"label": label, "secours": secours(&j), "json": j})
            })
            .collect(),
    )
}

/// Messages refusés : chaque cas change un message valide (`avant` remplacé par `apres`).
fn messages_refuses() -> Value {
    let v = valides();
    let j = |label: &str| json_de(&v.iter().find(|(l, _)| *l == label).unwrap().1);
    let face = j("protege_face_texte");
    let vocal = j("protege_face_vocal");
    let photo = j("protege_face_photo");
    let code = j("protege_code_texte");
    let question = j("question");
    let reponse = j("question_reponse");
    let verdict = j("verdict_accepte");
    let echec = j("protege_echec");
    let epingle = j("epingle");
    let nettoyage = j("nettoyage");
    let (vu_discret, capture, fin) = (j("vu_discret"), j("capture"), j("fin"));
    let trop = format!(r#""ids":[{}"#, r#""AAAAAAAAAAAAAAAAAAAAAA","#.repeat(50));
    let (_, _, chiffre) = {
        let c = cas_coffres();
        let k = coffre_de(c[0].0, c[0].1, &c[0].2, c[0].3);
        let (a, b, c) = champs(&k);
        (*a, *b, c.to_vec())
    };
    let c_b64 = b64u(&chiffre);
    let cas: Vec<(&str, &str, &str, String)> = vec![
        ("version", &face, r#""v":3"#, r#""v":4"#.into()),
        (
            "cle_en_trop",
            &face,
            r#""g":"texte""#,
            r#""g":"texte","y":1"#.into(),
        ),
        (
            "cle_repetee",
            &face,
            r#""g":"texte""#,
            r#""g":"texte","g":"texte""#.into(),
        ),
        (
            "secours_absent",
            &face,
            r#""x":"Message protégé","#,
            String::new(),
        ),
        (
            "secours_non_nettoye",
            &face,
            r#""x":"Message protégé""#,
            r#""x":"Message\tprotégé""#.into(),
        ),
        (
            "genre_inconnu",
            &face,
            r#""g":"texte""#,
            r#""g":"fichier""#.into(),
        ),
        (
            "genre_majuscule",
            &face,
            r#""g":"texte""#,
            r#""g":"Texte""#.into(),
        ),
        (
            "verrou_inconnu",
            &face,
            r#""d":"face""#,
            r#""d":"question""#.into(),
        ),
        ("verrou_absent", &face, r#""d":"face","#, String::new()),
        ("duree_absente", &face, r#""duree_ms":null,"#, String::new()),
        (
            "duree_sur_un_texte",
            &face,
            r#""duree_ms":null"#,
            r#""duree_ms":1000"#.into(),
        ),
        (
            "duree_decimale",
            &vocal,
            r#""duree_ms":12500"#,
            r#""duree_ms":12500.0"#.into(),
        ),
        (
            "duree_trop_grande",
            &vocal,
            r#""duree_ms":12500"#,
            r#""duree_ms":4294967296"#.into(),
        ),
        (
            "vocal_sans_duree",
            &vocal,
            r#""duree_ms":12500"#,
            r#""duree_ms":null"#.into(),
        ),
        (
            "photo_avec_duree",
            &photo,
            r#""duree_ms":null"#,
            r#""duree_ms":1"#.into(),
        ),
        (
            "face_contenu_chaine",
            &face,
            r#""c":{"#,
            r#""c":"a","z":{"#.into(),
        ),
        (
            "face_texte_pour_vocal",
            &vocal,
            r#""g":"vocal""#,
            r#""g":"texte""#.into(),
        ),
        (
            "face_piece_pour_texte",
            &photo,
            r#""g":"photo""#,
            r#""g":"texte""#.into(),
        ),
        (
            "face_contenu_cle_en_trop",
            &photo,
            r#""palier":80"#,
            r#""palier":80,"nom":"a.jpg""#.into(),
        ),
        (
            "face_palier_inconnu",
            &photo,
            r#""palier":80"#,
            r#""palier":5"#.into(),
        ),
        (
            "face_mime_vide",
            &photo,
            r#""mime":"image/jpeg""#,
            r#""mime":"""#.into(),
        ),
        (
            "face_taille_trop_grande",
            &photo,
            r#""taille":2400117"#,
            r#""taille":9007199254740992"#.into(),
        ),
        (
            "face_avec_sel",
            &face,
            r#""d":"face""#,
            r#""d":"face","sel":"AAAAAAAAAAAAAAAAAAAAAA""#.into(),
        ),
        (
            "code_contenu_en_clair",
            &face,
            r#""d":"face""#,
            r#""d":"code""#.into(),
        ),
        ("code_sel_absent", &code, r#""sel":""#, r#""sell":""#.into()),
        (
            "code_sel_court",
            &code,
            r#""sel":""#,
            r#""sel":"AAAA","z":""#.into(),
        ),
        (
            "code_nonce_court",
            &code,
            r#""n":""#,
            r#""n":"AAAA","z":""#.into(),
        ),
        (
            "code_chiffre_b64_invalide",
            &code,
            &c_b64,
            format!("{c_b64}="),
        ),
        (
            "code_chiffre_tag_seul",
            &code,
            &c_b64,
            b64u(&chiffre[..TAG]),
        ),
        ("code_chiffre_vide", &code, &c_b64, String::new()),
        (
            "question_vide",
            &question,
            r#""x":"Où s'est-on vus la première fois ?""#,
            r#""x":"""#.into(),
        ),
        (
            "question_sans_texte",
            &question,
            r#","x":"Où s'est-on vus la première fois ?""#,
            String::new(),
        ),
        (
            "question_cle_en_trop",
            &question,
            r#""k":"question""#,
            r#""k":"question","cible":"AAAAAAAAAAAAAAAAAAAAAA""#.into(),
        ),
        (
            "reponse_sans_cible",
            &reponse,
            r#""cible":""#,
            r#""cibles":""#.into(),
        ),
        (
            "reponse_cible_courte",
            &reponse,
            r#""cible":""#,
            r#""cible":"AAAA","z":""#.into(),
        ),
        (
            "reponse_non_nettoyee",
            &reponse,
            r#""x":"Au marché de Noël""#,
            r#""x":"Au marché\rde Noël""#.into(),
        ),
        (
            "verdict_nombre",
            &verdict,
            r#""ok":true"#,
            r#""ok":1"#.into(),
        ),
        (
            "verdict_chaine",
            &verdict,
            r#""ok":true"#,
            r#""ok":"true""#.into(),
        ),
        ("verdict_absent", &verdict, r#","ok":true"#, String::new()),
        (
            "verdict_avec_texte",
            &verdict,
            r#""ok":true"#,
            r#""ok":true,"x":"oui""#.into(),
        ),
        (
            "echec_sans_cible",
            &echec,
            r#","cible":""#,
            r#","c":""#.into(),
        ),
        (
            "echec_avec_motif",
            &echec,
            r#""k":"protege_echec""#,
            r#""k":"protege_echec","motif":"code""#.into(),
        ),
        (
            "epingle_nombre",
            &epingle,
            r#""ok":true"#,
            r#""ok":1"#.into(),
        ),
        ("epingle_sans_ok", &epingle, r#","ok":true"#, String::new()),
        (
            "nettoyage_avec_cible",
            &nettoyage,
            r#""k":"nettoyage""#,
            r#""k":"nettoyage","cible":"AAAAAAAAAAAAAAAAAAAAAA""#.into(),
        ),
        ("vu_discret_51_ids", &vu_discret, r#""ids":["#, trop),
        (
            "vu_discret_sans_ids",
            &vu_discret,
            r#""ids":"#,
            r#""i":"#.into(),
        ),
        (
            "capture_avec_cible",
            &capture,
            r#""k":"capture""#,
            r#""k":"capture","cible":"AAAAAAAAAAAAAAAAAAAAAA""#.into(),
        ),
        (
            "capture_sans_issue",
            &capture,
            r#""k":"capture""#,
            r#""k":"capture","q":"protege","g":"message""#.into(),
        ),
        (
            "ecran_filme_avec_nature",
            &capture,
            r#""k":"capture""#,
            r#""k":"capture","q":"filme","g":"photo","r":true"#.into(),
        ),
        (
            "capture_sans_sorte",
            &capture,
            r#""k":"capture""#,
            r#""k":"capture","r":true"#.into(),
        ),
        (
            "capture_inconnue",
            &capture,
            r#""k":"capture""#,
            r#""k":"capture","q":"photo","g":"photo","r":true"#.into(),
        ),
        (
            "capture_sans_nature",
            &capture,
            r#""k":"capture""#,
            r#""k":"capture","q":"unique","r":true"#.into(),
        ),
        (
            "capture_nature_inconnue",
            &capture,
            r#""k":"capture""#,
            r#""k":"capture","q":"unique","g":"gif","r":true"#.into(),
        ),
        (
            "fin_avec_raison",
            &fin,
            r#""k":"fin""#,
            r#""k":"fin","x":"bloque""#.into(),
        ),
    ];
    Value::Array(
        cas.into_iter()
            .map(|(label, base, avant, apres)| {
                assert_eq!(base.matches(avant).count(), 1, "{label}");
                let j = base.replace(avant, &apres);
                json!({
                    "label": label,
                    "json": j,
                    "error": decoder_conv(j.as_bytes()).unwrap_err().to_string(),
                })
            })
            .collect(),
    )
}

/// Sortes des autres modules : `decoder_conv` rend « rien » (à lire par `decoder`).
fn messages_autres() -> Value {
    let id = b64u(&derive::<16>("id/autre"));
    json!([
        {"label": "texte", "json": format!(r#"{{"v":3,"id":"{id}","t":{T},"e":3,"k":"texte","x":"Salut"}}"#)},
        {"label": "reponse_a_un_message", "json": format!(r#"{{"v":3,"id":"{id}","t":{T},"e":3,"k":"reponse","cible":"{id}","x":"Oui"}}"#)},
        {"label": "sorte_future", "json": format!(r#"{{"v":3,"id":"{id}","t":{T},"e":3,"k":"avenir","x":"Sondage"}}"#)},
    ])
}

fn geste(g: &str) -> Geste {
    let heure = |t: &str| t.parse::<u64>().expect("heure");
    match g.split_once('@') {
        Some(("ouvert", t)) => Geste::Ouvert {
            maintenant_ms: heure(t),
        },
        Some(("horloge", t)) => Geste::Horloge {
            maintenant_ms: heure(t),
        },
        None if g == "code_faux" => Geste::CodeFaux,
        None if g == "termine" => Geste::Termine,
        None if g == "quitte" => Geste::Quitte,
        _ => panic!("geste inconnu : {g}"),
    }
}

fn etat_lecture(l: Lecture) -> String {
    match l {
        Lecture::Ferme { rates } => format!("ferme:{rates}"),
        Lecture::Ouvert { fin_ms: Some(f) } => format!("ouvert:{f}"),
        Lecture::Ouvert { fin_ms: None } => "ouvert".into(),
        Lecture::Efface => "efface".into(),
        Lecture::Echec => "echec".into(),
    }
}

fn jouer_lecture(genre: Genre, gestes: &[&str]) -> Vec<String> {
    let mut l = Lecture::NEUF;
    gestes
        .iter()
        .map(|g| {
            l = l.suite(genre, geste(g));
            etat_lecture(l)
        })
        .collect()
}

/// Gestes joués depuis « ferme:0 » ; `etats` : l'état après chaque geste. « ouvert:<fin> » :
/// texte ouvert, effacé à `fin` ; « ouvert » : vocal ou photo.
fn lectures() -> Value {
    let cas: Vec<(&str, Genre, Vec<&str>)> = vec![
        (
            "texte_30_secondes",
            Genre::Texte,
            vec![
                "ouvert@1000",
                "horloge@1000",
                "horloge@30999",
                "horloge@31000",
                "horloge@40000",
            ],
        ),
        (
            "texte_horloge_en_retard",
            Genre::Texte,
            vec!["ouvert@1000", "horloge@999999"],
        ),
        (
            "texte_quitte",
            Genre::Texte,
            vec!["ouvert@1000", "quitte", "ouvert@2000"],
        ),
        (
            "texte_termine_sans_effet",
            Genre::Texte,
            vec!["ouvert@1000", "termine", "horloge@31000"],
        ),
        (
            "texte_heure_max",
            Genre::Texte,
            vec![
                "ouvert@18446744073709551615",
                "horloge@18446744073709551615",
            ],
        ),
        (
            "vocal_fin_d_ecoute",
            Genre::Vocal,
            vec!["ouvert@1000", "horloge@999999", "termine", "termine"],
        ),
        ("vocal_quitte", Genre::Vocal, vec!["ouvert@1000", "quitte"]),
        (
            "photo_fermee",
            Genre::Photo,
            vec!["ouvert@1000", "horloge@31000", "termine"],
        ),
        ("photo_quitte", Genre::Photo, vec!["ouvert@1000", "quitte"]),
        (
            "ferme_reste_ferme",
            Genre::Texte,
            vec!["horloge@999999", "termine", "quitte"],
        ),
        (
            "code_faux",
            Genre::Texte,
            vec![
                "code_faux",
                "quitte",
                "code_faux",
                "code_faux",
                "ouvert@1000",
                "code_faux",
                "horloge@999999",
                "quitte",
            ],
        ),
        (
            "code_faux_vocal",
            Genre::Vocal,
            vec!["code_faux", "ouvert@1000"],
        ),
        (
            "code_faux_apres_ouverture",
            Genre::Photo,
            vec!["ouvert@1000", "code_faux", "termine", "code_faux"],
        ),
    ];
    Value::Array(
        cas.into_iter()
            .map(|(label, genre, gestes)| {
                json!({
                    "label": label,
                    "genre": genre.nom(),
                    "etats": jouer_lecture(genre, &gestes),
                    "gestes": gestes,
                })
            })
            .collect(),
    )
}

fn coche(c: &str) -> Coche {
    match c {
        "aucune" => Coche::Aucune,
        "verte" => Coche::Verte,
        "grise" => Coche::Grise,
        _ => panic!("coche inconnue : {c}"),
    }
}

fn nom_coche(c: Coche) -> &'static str {
    match c {
        Coche::Aucune => "aucune",
        Coche::Verte => "verte",
        Coche::Grise => "grise",
    }
}

/// Question chez celui qui la pose : `etats` après chaque geste (« reponse », « juger:oui »,
/// « juger:non »), sous la forme « état/coche » ; un jugement sans objet ne change rien.
fn jouer_posee(depart: &str, gestes: &[&str]) -> Vec<String> {
    let mut q = QuestionPosee::Attente;
    let mut c = coche(depart);
    gestes
        .iter()
        .map(|g| {
            match *g {
                "reponse" => q = q.reponse(),
                "juger:oui" | "juger:non" => {
                    if let Some((q2, c2)) = q.juger(*g == "juger:oui", c) {
                        (q, c) = (q2, c2);
                    }
                }
                _ => panic!("geste inconnu : {g}"),
            }
            let e = match q {
                QuestionPosee::Attente => "attente",
                QuestionPosee::AJuger => "a_juger",
                QuestionPosee::Effacee => "effacee",
            };
            format!("{e}/{}", nom_coche(c))
        })
        .collect()
}

/// Question chez celui qui la reçoit : gestes « repondre », « verdict:oui », « verdict:non ».
fn jouer_recue(gestes: &[&str]) -> Vec<String> {
    let mut q = QuestionRecue::Attente;
    gestes
        .iter()
        .map(|g| {
            match *g {
                "repondre" => q = q.repondre().unwrap_or(q),
                "verdict:oui" => q = q.verdict(true),
                "verdict:non" => q = q.verdict(false),
                _ => panic!("geste inconnu : {g}"),
            }
            match q {
                QuestionRecue::Attente => "attente",
                QuestionRecue::Repondue => "repondue",
                QuestionRecue::Acceptee => "acceptee",
                QuestionRecue::Refusee => "refusee",
            }
            .to_string()
        })
        .collect()
}

fn questions() -> Value {
    let posee: Vec<(&str, &str, Vec<&str>)> = vec![
        ("acceptee", "verte", vec!["reponse", "juger:oui"]),
        ("refusee_coche_verte", "verte", vec!["reponse", "juger:non"]),
        ("refusee_sans_coche", "aucune", vec!["reponse", "juger:non"]),
        ("refusee_coche_grise", "grise", vec!["reponse", "juger:non"]),
        (
            "jugement_sans_reponse",
            "verte",
            vec!["juger:non", "juger:oui"],
        ),
        (
            "deuxieme_reponse_ignoree",
            "verte",
            vec!["reponse", "reponse", "juger:oui", "reponse", "juger:non"],
        ),
    ];
    let recue: Vec<(&str, Vec<&str>)> = vec![
        ("acceptee", vec!["repondre", "verdict:oui"]),
        ("refusee", vec!["repondre", "verdict:non"]),
        (
            "une_seule_reponse",
            vec!["repondre", "repondre", "verdict:non", "repondre"],
        ),
        (
            "verdict_sans_reponse",
            vec!["verdict:non", "verdict:oui", "repondre"],
        ),
        (
            "deuxieme_verdict_ignore",
            vec!["repondre", "verdict:oui", "verdict:non"],
        ),
    ];
    json!({
        "posee": posee.into_iter().map(|(label, c, g)| json!({
            "label": label, "coche": c, "etats": jouer_posee(c, &g), "gestes": g,
        })).collect::<Vec<_>>(),
        "recue": recue.into_iter().map(|(label, g)| json!({
            "label": label, "etats": jouer_recue(&g), "gestes": g,
        })).collect::<Vec<_>>(),
    })
}

fn coches() -> Value {
    Value::Array(
        ["aucune", "verte", "grise"]
            .into_iter()
            .map(|c| json!({"coche": c, "apres_suspect": nom_coche(coche(c).suspect())}))
            .collect(),
    )
}

fn build() -> Value {
    let mut m = Map::new();
    m.insert(
        "about".into(),
        "Message protégé et question jugée par l'expéditeur de Shhgone (conception 2026-12-24-messagerie-decisions-design.md §3, D42-130 à D42-133 ; §8, D42-147), produit par le moteur Rust (engine/salon/src/messages_conv/tests.rs, SHH_GEN_PROTEGE=1). \
Messages : JSON strict de message.rs, sortes « protege », « question », « question_reponse », « question_verdict », « protege_echec », « epingle », « nettoyage », « vu_discret », « capture », « fin », « preuve_demande », « preuve_reponse », « telephone », « entree », « vignette ». \
Coffre à code : chiffre = XChaCha20-Poly1305(cle, nonce, clair) ‖ tag (16), cle = Argon2id v0x13 (code de 4 chiffres ASCII, sel de 16 octets, 3 passes, 64 Mio, 1 fil, 32 octets), données authentifiées = « shhgone/v1/protege » ‖ id (16) ‖ nom du genre ; dans le message : sel, n (nonce) et c (chiffre) en base64url sans bourrage. \
Entrées fixes : SHA-256(UTF-8(« shhgone/vecteurs/protege-v1/ » + étiquette)), tronqué (id/…, sel/… : 16 octets ; nonce/… : 24 ; r/… : 32 ; piece/… : 16). Hex minuscule ; voir engine/vectors/README.md."
            .into(),
    );
    m.insert("constants".into(), constants());
    m.insert("coffres".into(), coffres());
    m.insert("ouvertures".into(), ouvertures());
    m.insert(
        "messages".into(),
        json!({"valides": messages_valides(), "refuses": messages_refuses(), "autres": messages_autres()}),
    );
    m.insert("lectures".into(), lectures());
    m.insert("questions".into(), questions());
    m.insert("coches".into(), coches());
    Value::Object(m)
}

fn liste<'a>(v: &'a Value, cle: &str) -> &'a Vec<Value> {
    v[cle].as_array().expect("liste")
}

fn chaines(v: &Value) -> Vec<&str> {
    v.as_array().expect("liste").iter().map(s).collect()
}

#[test]
fn vecteurs_protege() {
    let built = build();
    let mut text = serde_json::to_string_pretty(&built).unwrap();
    text.push('\n');
    if std::env::var_os("SHH_GEN_PROTEGE").is_some() {
        std::fs::write(FILE, &text).unwrap();
    }
    let lu = std::fs::read_to_string(FILE).expect("engine/vectors/protege-v1.json");
    assert!(lu == text, "protege-v1.json n'est plus celui du moteur");
    let v: Value = serde_json::from_str(&lu).unwrap();

    for c in liste(&v, "coffres") {
        let label = s(&c["label"]);
        let id: IdMessage = arr(&c["id"]);
        let genre = Genre::depuis_nom(s(&c["genre"])).unwrap();
        let sel: [u8; 16] = arr(&c["sel"]);
        let code = s(&c["code"]);
        assert_eq!(
            cle_code(code, &sel).unwrap().to_vec(),
            unhex(&c["cle"]),
            "{label}"
        );
        let coffre = Coffre::Code {
            sel,
            nonce: arr(&c["nonce"]),
            chiffre: unhex(&c["chiffre"]),
        };
        let contenu = ouvrir_code(&id, genre, &coffre, code)
            .unwrap()
            .expect(label);
        assert_eq!(clair(&contenu), s(&c["clair"]), "{label}");
        assert_eq!(
            sceller_code_avec(&id, genre, &contenu, code, sel, arr(&c["nonce"])).unwrap(),
            coffre,
            "{label}"
        );
    }

    for c in liste(&v, "ouvertures") {
        let coffre = Coffre::Code {
            sel: arr(&c["sel"]),
            nonce: arr(&c["nonce"]),
            chiffre: unhex(&c["chiffre"]),
        };
        let genre = Genre::depuis_nom(s(&c["genre"])).unwrap();
        let r = match ouvrir_code(&arr(&c["id"]), genre, &coffre, s(&c["code"])) {
            Ok(Some(_)) => "ouvert".to_string(),
            Ok(None) => "mauvais_code".to_string(),
            Err(e) => e.to_string(),
        };
        assert_eq!(r, s(&c["attendu"]), "{}", c["label"]);
    }

    let m = &v["messages"];
    for c in liste(m, "valides") {
        let j = s(&c["json"]);
        let e = decoder_conv(j.as_bytes()).unwrap().expect(j);
        assert_eq!(json_de(&e), j);
        assert_eq!(secours(j), c["secours"], "{}", c["label"]);
    }
    for c in liste(m, "refuses") {
        let r = decoder_conv(s(&c["json"]).as_bytes());
        assert_eq!(r.unwrap_err().to_string(), s(&c["error"]), "{}", c["label"]);
    }
    for c in liste(m, "autres") {
        assert_eq!(
            decoder_conv(s(&c["json"]).as_bytes()),
            Ok(None),
            "{}",
            c["label"]
        );
    }

    for c in liste(&v, "lectures") {
        let genre = Genre::depuis_nom(s(&c["genre"])).unwrap();
        assert_eq!(
            jouer_lecture(genre, &chaines(&c["gestes"])),
            chaines(&c["etats"]),
            "{}",
            c["label"]
        );
    }
    for c in liste(&v["questions"], "posee") {
        assert_eq!(
            jouer_posee(s(&c["coche"]), &chaines(&c["gestes"])),
            chaines(&c["etats"]),
            "{}",
            c["label"]
        );
    }
    for c in liste(&v["questions"], "recue") {
        assert_eq!(
            jouer_recue(&chaines(&c["gestes"])),
            chaines(&c["etats"]),
            "{}",
            c["label"]
        );
    }
    for c in liste(&v, "coches") {
        assert_eq!(
            nom_coche(coche(s(&c["coche"])).suspect()),
            s(&c["apres_suspect"])
        );
    }
}

/// Ce que les vecteurs doivent contenir, écrit à la main (le fichier vient du moteur).
#[test]
fn attendus_ecrits_a_la_main() {
    let v = ouvertures();
    let attendu = |label: &str| -> Vec<String> {
        liste(&json!({"l": v}), "l")
            .iter()
            .filter(|c| c["label"] == label)
            .map(|c| s(&c["attendu"]).to_string())
            .collect()
    };
    assert_eq!(attendu("bon_code"), ["ouvert"]);
    for l in [
        "code_voisin",
        "code_0000",
        "chiffre_change",
        "tag_change",
        "sel_change",
        "nonce_change",
        "autre_message",
        "autre_genre",
    ] {
        assert_eq!(attendu(l), ["mauvais_code"], "{l}");
    }
    for l in [
        "tag_seul",
        "clair_cle_en_trop",
        "clair_texte_non_nettoye",
        "clair_cle_repetee",
        "clair_piece_pour_texte",
        "clair_pas_json",
    ] {
        assert_eq!(attendu(l), ["message_invalide"], "{l}");
    }
    for l in [
        "code_vide",
        "code_3_chiffres",
        "code_5_chiffres",
        "code_lettre",
        "code_espace",
        "code_signe",
        "code_chiffres_pleine_chasse",
        "code_chiffres_arabes",
    ] {
        assert_eq!(attendu(l), ["message_invalide"], "{l}");
    }
    for c in liste(&json!({"l": messages_refuses()}), "l") {
        assert_eq!(c["error"], "message_invalide", "{}", c["label"]);
    }

    assert_eq!(TENTATIVES, 3);
    assert_eq!(AFFICHAGE_MS, 30_000);
    let t = Genre::Texte;
    assert_eq!(
        jouer_lecture(t, &["ouvert@1000", "horloge@30999", "horloge@31000"]),
        ["ouvert:31000", "ouvert:31000", "efface"]
    );
    assert_eq!(
        jouer_lecture(t, &["code_faux", "code_faux", "ouvert@1"]),
        ["ferme:1", "ferme:2", "ouvert:30001"]
    );
    // Quitter la discussion ne rend pas d'essai.
    assert_eq!(
        jouer_lecture(
            t,
            &["code_faux", "quitte", "code_faux", "code_faux", "ouvert@1"]
        ),
        ["ferme:1", "ferme:1", "ferme:2", "echec", "echec"]
    );
    assert_eq!(
        jouer_lecture(t, &["ouvert@5", "quitte"]),
        ["ouvert:30005", "efface"]
    );
    assert_eq!(jouer_lecture(t, &["quitte"]), ["ferme:0"]);
    assert_eq!(
        jouer_lecture(Genre::Vocal, &["ouvert@5", "horloge@99999", "termine"]),
        ["ouvert", "ouvert", "efface"]
    );
    assert_eq!(
        Lecture::Ouvert {
            fin_ms: Some(31_000)
        }
        .reste_ms(1_000),
        Some(30_000)
    );
    assert_eq!(
        Lecture::Ouvert {
            fin_ms: Some(31_000)
        }
        .reste_ms(40_000),
        Some(0)
    );
    assert_eq!(Lecture::NEUF.reste_ms(0), None);
    assert_eq!(
        Lecture::Ferme { rates: 255 }.suite(t, Geste::CodeFaux),
        Lecture::Echec
    );

    assert_eq!(
        jouer_posee("verte", &["reponse", "juger:non"]),
        ["a_juger/verte", "effacee/grise"]
    );
    assert_eq!(
        jouer_posee("verte", &["reponse", "juger:oui"]),
        ["a_juger/verte", "effacee/verte"]
    );
    assert_eq!(QuestionPosee::Attente.juger(false, Coche::Verte), None);
    assert_eq!(
        jouer_recue(&["repondre", "verdict:non"]),
        ["repondue", "refusee"]
    );
    assert_eq!(QuestionRecue::Repondue.repondre(), None);
    assert_eq!(Coche::Aucune.suspect(), Coche::Aucune);
    assert_eq!(Coche::Grise.suspect(), Coche::Grise);
}

/// Coffre calculé hors du moteur (voir l'en-tête) : id = 00 01 … 0f, sel = 10 … 1f, nonce = 20 … 37,
/// code « 1234 », clair `{"x":"Bonjour"}`, genre texte.
const REFERENCE: &str = "945153b5adbd60a5d55febbdd1ce2148d9348bc32f2f636666651325441ba5";
const REFERENCE_CLE: &str = "88110f96d63c6d63c49e5e072e40918ee308e211c40c4e162dddb5d370b5655d";

#[test]
fn reference_independante() {
    let id: IdMessage = core::array::from_fn(|i| i as u8);
    let sel: [u8; 16] = core::array::from_fn(|i| 0x10 + i as u8);
    let nonce: [u8; 24] = core::array::from_fn(|i| 0x20 + i as u8);
    let c = sceller_code_avec(&id, Genre::Texte, &texte_c("Bonjour"), "1234", sel, nonce).unwrap();
    assert_eq!(hex(&*cle_code("1234", &sel).unwrap()), REFERENCE_CLE);
    assert_eq!(hex(champs(&c).2), REFERENCE);
}

#[test]
fn code_quatre_chiffres() {
    for ok in ["0000", "1234", "9999"] {
        assert!(code_valide(ok));
    }
    for ko in [
        "",
        "123",
        "12345",
        "12 4",
        "-123",
        "12.4",
        "abcd",
        "１２３４",
    ] {
        assert!(!code_valide(ko), "{ko:?}");
    }
    let id = [1u8; 16];
    for ko in ["123", "12345", "abcd"] {
        assert_eq!(
            sceller_code(&id, Genre::Texte, &texte_c("a"), ko),
            Err(Error::MessageInvalide)
        );
    }
}

#[test]
fn sceller_tire_sel_et_nonce() {
    let id = [1u8; 16];
    let c = texte_c("Rendez-vous à 18 h");
    let a = sceller_code(&id, Genre::Texte, &c, "4812").unwrap();
    let b = sceller_code(&id, Genre::Texte, &c, "4812").unwrap();
    assert_ne!(champs(&a).0, champs(&b).0);
    assert_ne!(champs(&a).1, champs(&b).1);
    assert_ne!(champs(&a).2, champs(&b).2);
    assert_eq!(
        ouvrir_code(&id, Genre::Texte, &a, "4812"),
        Ok(Some(c.clone()))
    );
    assert_eq!(ouvrir_code(&id, Genre::Texte, &a, "4813"), Ok(None));
    assert_eq!(
        ouvrir_code(&id, Genre::Texte, &Coffre::Face(c), "4812"),
        Err(Error::MessageInvalide)
    );
}

#[test]
fn preuve_bornee() {
    for (n, ok) in [(0, false), (7, false), (8, true), (72, true), (73, false)] {
        let m = |t: usize, v: usize| {
            let MessageConv::PreuveReponse {
                cible, telephone, ..
            } = preuve(None)
            else {
                unreachable!()
            };
            let (par_telephone, par_visage) = (vec![0x30; t], Some(vec![0x30; v]));
            encoder_conv(&env(
                "p",
                MessageConv::PreuveReponse {
                    cible,
                    telephone,
                    par_telephone,
                    par_visage,
                },
            ))
        };
        assert_eq!(m(n, 70).is_ok(), ok, "téléphone {n}");
        assert_eq!(m(70, n).is_ok(), ok, "visage {n}");
        let t = encoder_conv(&env("p", telephone(n)));
        assert_eq!(t.is_ok(), ok, "téléphone seul {n}");
    }
    let j = json_de(&env("p", preuve(None)));
    for (a, b) in [
        (r#""sv":null"#, r#""sv":"""#),
        (r#","sv":null"#, ""),
        (r#""tel":"B"#, r#""tel":"BB"#),
    ] {
        assert!(j.contains(a));
        assert!(decoder_conv(j.replace(a, b).as_bytes()).is_err(), "{b}");
    }
}

#[test]
fn encodeur_refuse() {
    let c = cas_coffres();
    let face = |genre, duree_ms, i: usize| {
        env("x", protege(genre, duree_ms, Coffre::Face(c[i].2.clone())))
    };
    let ko = [
        face(Genre::Texte, Some(1), 0),
        face(Genre::Vocal, None, 2),
        face(Genre::Photo, Some(1), 3),
        face(Genre::Texte, None, 2),
        face(Genre::Vocal, Some(1), 0),
        env(
            "x",
            protege(Genre::Texte, None, Coffre::Face(texte_c("a\t"))),
        ),
        env("x", protege(Genre::Texte, None, Coffre::Face(texte_c("")))),
        env(
            "x",
            protege(
                Genre::Photo,
                None,
                Coffre::Face(Contenu::Piece {
                    r: Graine::new([0; 32]),
                    piece: [0; 16],
                    palier: 5,
                    mime: "image/jpeg".into(),
                    taille: 1,
                }),
            ),
        ),
        env(
            "x",
            protege(
                Genre::Texte,
                None,
                Coffre::Code {
                    sel: [0; 16],
                    nonce: [0; 24],
                    chiffre: vec![0; TAG],
                },
            ),
        ),
        env(
            "x",
            MessageConv::Protege {
                secours: String::new(),
                genre: Genre::Texte,
                duree_ms: None,
                coffre: Coffre::Face(texte_c("a")),
            },
        ),
        env("x", MessageConv::Question { x: String::new() }),
        env(
            "x",
            MessageConv::QuestionReponse {
                cible: [0; 16],
                x: "a\u{0}".into(),
            },
        ),
        EnveloppeConv {
            heure_ms: MAX_SAFE + 1,
            ..env("x", MessageConv::ProtegeEchec { cible: [0; 16] })
        },
    ];
    for e in ko {
        assert_eq!(encoder_conv(&e), Err(Error::MessageInvalide), "{e:?}");
    }
}

/// Un texte protégé par code grossit d'un tiers (base64url) : plus long texte ASCII qui tient.
#[test]
fn texte_par_code_borne() {
    let id: IdMessage = derive("id/x");
    let tient = |n: usize| {
        let coffre = chiffrer(
            &id,
            Genre::Texte,
            Zeroizing::new(clair(&texte_c(&"a".repeat(n))).into_bytes()),
            "1234",
            [0; 16],
            [0; 24],
        )
        .unwrap();
        encoder_conv(&env("x", protege(Genre::Texte, None, coffre)))
    };
    assert_eq!(tient(2_700).map(|j| j.len() <= JSON_MAX), Ok(true));
    assert_eq!(tient(2_800), Err(Error::TropGrand));
    // Par Face ID, la borne est celle d'un texte ordinaire, moins l'enveloppe.
    let face = |n: usize| {
        encoder_conv(&env(
            "x",
            protege(Genre::Texte, None, Coffre::Face(texte_c(&"a".repeat(n)))),
        ))
    };
    assert!(face(2_000).is_ok());
}

#[test]
fn decodeur_bornes() {
    assert_eq!(decoder_conv(b""), Err(Error::MessageInvalide));
    assert_eq!(decoder_conv(b"[]"), Err(Error::MessageInvalide));
    assert_eq!(
        decoder_conv(&vec![b' '; MAX_CHARGE + 1]),
        Err(Error::MessageInvalide)
    );
}
