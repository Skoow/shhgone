//! Requêtes de l'annuaire : ce qui part, octet pour octet, et ce qui est accepté en réponse
//! (mêmes règles que `web/src/contacts/api.ts`).
use serde_json::{Value, json};
use shhdrop_messagerie::annuaire::{
    self, CleJetons, Corps, Depot, Ecriture, Erreur, Fiche, Invitation, Methode, Niveau, Reponse,
    Requete, Sorte,
};
use shhdrop_salon::LienNeuf;
use zeroize::Zeroizing;

/// 5 janvier 1970, 12 h.
const DATE: u64 = 4 * 86_400_000 + 43_200_000;
const INVALIDE: Erreur = Erreur::ReponseInvalide;

fn json_de(r: &Requete) -> Value {
    match &r.corps {
        Corps::Json(o) => serde_json::from_slice(o).unwrap(),
        _ => panic!("corps JSON attendu"),
    }
}

fn ok(corps: &Value) -> (u16, Option<u64>, Vec<u8>) {
    (200, Some(DATE), corps.to_string().into_bytes())
}

fn rep(r: &(u16, Option<u64>, Vec<u8>)) -> Reponse<'_> {
    Reponse {
        statut: r.0,
        date_ms: r.1,
        corps: &r.2,
    }
}

/// `f` sur la réponse `corps` (200, datée).
fn lire<T>(corps: Value, f: impl Fn(&Reponse) -> Result<T, Erreur>) -> Result<T, Erreur> {
    f(&rep(&ok(&corps)))
}

fn avec(mut v: Value, cle: &str, x: Value) -> Value {
    v[cle] = x;
    v
}

fn sans(mut v: Value, cle: &str) -> Value {
    v.as_object_mut().unwrap().remove(cle);
    v
}

/// base64url de `n` octets `o`.
fn b(o: u8, n: usize) -> String {
    shhdrop_core::encoding::b64u(&vec![o; n])
}

#[test]
fn requetes_avec_session_seulement_pour_entree_keypackages_et_jetons() {
    let e = Ecriture {
        pseudo: "alice",
        ik: &[1; 32],
        cle_demandes: &[2; 5],
        jour_cle: 20_812,
        cert_cle: &[3; 64],
        s_boite: &[4; 32],
        niveau: Niveau::Trouvable,
    };
    let r = annuaire::ecrire_entree(&e);
    assert!((r.methode, r.route.as_str(), r.session) == (Methode::Put, "directory/entry", true));
    assert!(r.jeton.is_none());
    assert_eq!(
        json_de(&r),
        json!({
            "pseudo": "alice", "ik": b(1, 32), "cle_demandes": b(2, 5), "jour_cle": 20_812,
            "cert_cle": b(3, 64), "s_boite": b(4, 32), "niveau": "trouvable",
        })
    );
    let introuvable = Ecriture {
        niveau: Niveau::Introuvable,
        ..e
    };
    assert_eq!(
        json_de(&annuaire::ecrire_entree(&introuvable))["niveau"],
        "introuvable"
    );

    let r = annuaire::poser_key_packages(&[vec![5; 3], vec![6; 2]], 0);
    assert!(
        (r.methode, r.route.as_str(), r.session) == (Methode::Post, "directory/keypackages", true)
    );
    assert_eq!(
        json_de(&r),
        json!({ "kps": [b(5, 3), b(6, 2)], "dernier_recours": 0 })
    );

    let r = annuaire::emettre_jetons(&[vec![vec![7; 4]], vec![], vec![], vec![]]);
    assert!((r.methode, r.route.as_str(), r.session) == (Methode::Post, "directory/tokens", true));
    assert_eq!(
        json_de(&r),
        json!({ "recherche": [b(7, 4)], "demande": [] })
    );
}

#[test]
fn requetes_sans_session() {
    let (boite, s_boite, fenetre) = ([8; 16], [9; 32], [10; 16]);
    let route = |suite: &str| format!("requests/{}{suite}", b(8, 16));
    let sans_session = |r: &Requete, methode: Methode, route: &str| {
        assert!((r.methode, r.route.as_str(), r.session) == (methode, route, false));
    };

    for (r, route) in [
        (annuaire::cle_annuaire(), "directory/key"),
        (annuaire::cles_jetons(), "directory/token-keys"),
    ] {
        sans_session(&r, Methode::Get, route);
        assert!(r.corps == Corps::Aucun && r.jeton.is_none());
    }

    let r = annuaire::ouvrir_fenetre(&[11; 6]);
    sans_session(&r, Methode::Post, "directory/window");
    assert_eq!(json_de(&r), json!({ "jeton": b(11, 6) }));

    let r = annuaire::rechercher("bob", &fenetre);
    sans_session(&r, Methode::Post, "directory/search");
    assert_eq!(
        json_de(&r),
        json!({ "pseudo": "bob", "fenetre": b(10, 16) })
    );

    let r = annuaire::suggerer("bob", &fenetre);
    sans_session(&r, Methode::Post, "directory/suggest");
    assert_eq!(json_de(&r), json!({ "debut": "bob", "fenetre": b(10, 16) }));

    for (par, champ, valeur) in [
        (Invitation::Qr(&[15; 32]), "qr", b(15, 32)),
        (Invitation::Nom("bob"), "pseudo", "bob".into()),
    ] {
        let r = annuaire::cle_par_boite(&boite, &par, &[12; 6]);
        sans_session(&r, Methode::Post, &route("/key"));
        assert_eq!(json_de(&r), json!({ "jeton": b(12, 6), champ: valeur }));
        assert!(r.jeton.is_none());
    }
    let r = annuaire::poser_qr(&boite, &s_boite, &[15; 32], true);
    sans_session(&r, Methode::Post, &route("/qr"));
    let attendu = json!({ "s_boite": b(9, 32), "qr": b(15, 32), "garde": true });
    assert_eq!(json_de(&r), attendu);

    let l = LienNeuf {
        secret: Zeroizing::new([18; 16]),
        jeton: [16; 32],
        bloc: [17; 80],
    };
    let r = annuaire::poser_lien(&boite, &s_boite, &l);
    sans_session(&r, Methode::Post, &route("/link"));
    let attendu = json!({ "s_boite": b(9, 32), "lien": b(16, 32), "bloc": b(17, 80) });
    assert_eq!(json_de(&r), attendu);
    let r = annuaire::etat_lien(&boite, &s_boite, true);
    sans_session(&r, Methode::Post, &route("/links"));
    assert_eq!(json_de(&r), json!({ "s_boite": b(9, 32), "couper": true }));
    let r = annuaire::ouvrir_lien(&[16; 32], &[12; 6]);
    sans_session(&r, Methode::Post, "links");
    assert_eq!(json_de(&r), json!({ "jeton": b(12, 6), "lien": b(16, 32) }));

    // Dépôt : octets bruts, jeton dans l'en-tête.
    let r = annuaire::deposer(&boite, &[13; 40], &[14; 6]);
    sans_session(&r, Methode::Post, &route(""));
    assert!(r.corps == Corps::Brut(vec![13; 40]) && r.jeton == Some(vec![14; 6]));

    let r = annuaire::relever(&boite, &s_boite, None);
    sans_session(&r, Methode::Post, &route("/read"));
    assert_eq!(json_de(&r), json!({ "s_boite": b(9, 32) }));
    let r = annuaire::relever(&boite, &s_boite, Some((20_812, 7)));
    assert_eq!(
        json_de(&r),
        json!({ "s_boite": b(9, 32), "apres": { "jour": 20_812, "n": 7 } })
    );

    let r = annuaire::acquitter(&boite, &s_boite, &[3, 9]);
    sans_session(&r, Methode::Post, &route("/ack"));
    assert_eq!(json_de(&r), json!({ "s_boite": b(9, 32), "n": [3, 9] }));
}

#[test]
fn erreur_du_serveur_et_reponse_mal_formee() {
    let refus = |statut: u16, corps: &str| {
        let r = (statut, Some(DATE), corps.as_bytes().to_vec());
        annuaire::lire_rien(&rep(&r))
    };
    let serveur = |statut: u16, code: &str| {
        Err(Erreur::Serveur {
            statut,
            code: code.into(),
        })
    };
    assert_eq!(refus(409, r#"{"error":"pseudo"}"#), serveur(409, "pseudo"));
    assert_eq!(refus(401, r#"{"error":"jeton"}"#), serveur(401, "jeton"));
    // Corps absent, non JSON, ou code qui n'est pas un texte.
    for corps in ["", "<html>", r#"{"error":5}"#, "[]"] {
        assert_eq!(refus(503, corps), serveur(503, "http_503"));
    }
    assert_eq!(refus(301, "{}"), serveur(301, "http_301"));
    assert_eq!(refus(200, "{}"), Ok(()));
    assert_eq!(refus(204, "{}"), Ok(()));
    for corps in ["", "[]", "null", "3", "{", r#""x""#] {
        assert_eq!(refus(200, corps), Err(INVALIDE), "{corps}");
    }
}

#[test]
fn cle_entree_fenetre_suggestions() {
    assert_eq!(
        lire(json!({ "cle": b(1, 32) }), annuaire::lire_cle_annuaire),
        Ok([1; 32])
    );
    for faux in [json!({}), json!({ "cle": b(1, 31) }), json!({ "cle": 1 })] {
        assert_eq!(lire(faux, annuaire::lire_cle_annuaire), Err(INVALIDE));
    }
    // Bourrage, alphabet standard, bits de bourrage non nuls.
    for faux in ["AQ==", "+/8", "AR"] {
        let corps = json!({ "entree": faux });
        assert_eq!(lire(corps, annuaire::lire_entree), Err(INVALIDE), "{faux}");
    }

    assert_eq!(
        lire(json!({ "entree": b(2, 110) }), annuaire::lire_entree),
        Ok((vec![2; 110], 4))
    );
    // Jour du serveur : en-tête `Date`, obligatoire.
    for date in [None, Some(0), Some(u64::MAX)] {
        let r = (
            200,
            date,
            json!({ "entree": b(2, 110) }).to_string().into_bytes(),
        );
        assert_eq!(annuaire::lire_entree(&rep(&r)), Err(INVALIDE));
    }

    assert_eq!(
        lire(json!({ "fenetre": b(3, 16) }), annuaire::lire_fenetre),
        Ok([3; 16])
    );
    assert_eq!(
        lire(json!({ "fenetre": b(3, 15) }), annuaire::lire_fenetre),
        Err(INVALIDE)
    );

    assert_eq!(
        lire(
            json!({ "pseudos": ["bob", "bobby"] }),
            annuaire::lire_suggestions
        ),
        Ok(vec!["bob".to_owned(), "bobby".to_owned()])
    );
    assert_eq!(
        lire(json!({ "pseudos": [] }), annuaire::lire_suggestions),
        Ok(vec![])
    );
    for faux in [
        json!({}),
        json!({ "pseudos": "bob" }),
        json!({ "pseudos": ["bob", 1] }),
    ] {
        assert_eq!(lire(faux, annuaire::lire_suggestions), Err(INVALIDE));
    }
}

#[test]
fn cles_de_jetons() {
    let cle =
        json!({ "jour": "2026-12-25", "sorte": "recherche", "spki": b(4, 9), "sig": b(5, 64) });
    let corps = |cles: Value| json!({ "v": 1, "emetteur": "shhdrop.example", "cles": cles });
    let demande = avec(cle.clone(), "sorte", json!("demande"));
    // Sorte que cette version n'utilise pas : ignorée, les autres clés servent.
    let autre = avec(cle.clone(), "sorte", json!("autre"));
    assert_eq!(
        lire(
            corps(json!([cle, autre, demande])),
            annuaire::lire_cles_jetons
        ),
        Ok((
            "shhdrop.example".to_owned(),
            vec![
                CleJetons {
                    jour: 20_812,
                    sorte: Sorte::Recherche,
                    spki: vec![4; 9],
                    sig: [5; 64],
                },
                CleJetons {
                    jour: 20_812,
                    sorte: Sorte::Demande,
                    spki: vec![4; 9],
                    sig: [5; 64],
                },
            ]
        ))
    );
    for faux in [
        avec(corps(json!([])), "v", json!(2)),
        sans(corps(json!([])), "v"),
        avec(corps(json!([])), "emetteur", json!(1)),
        corps(json!({})),
        corps(json!([1])),
        corps(json!([avec(cle.clone(), "jour", json!("2026-02-30"))])),
        corps(json!([avec(cle.clone(), "jour", json!(20_812))])),
        corps(json!([sans(cle.clone(), "sorte")])),
        corps(json!([avec(cle.clone(), "sig", json!(b(5, 63)))])),
        corps(json!([sans(cle.clone(), "spki")])),
    ] {
        assert_eq!(
            lire(faux.clone(), annuaire::lire_cles_jetons),
            Err(INVALIDE),
            "{faux}"
        );
    }
}

#[test]
fn jetons_emis_dans_l_ordre_et_en_nombre() {
    let corps = json!({ "recherche": [b(1, 4), b(2, 4)], "demande": [b(3, 4)] });
    assert_eq!(
        lire(corps.clone(), |r| annuaire::lire_jetons(r, [2, 1, 0, 0])),
        Ok([
            vec![vec![1; 4], vec![2; 4]],
            vec![vec![3; 4]],
            vec![],
            vec![]
        ])
    );
    for (recherche, demande) in [(1, 1), (2, 0), (3, 1)] {
        let r = lire(corps.clone(), |r| {
            annuaire::lire_jetons(r, [recherche, demande, 0, 0])
        });
        assert_eq!(r, Err(INVALIDE));
    }
    for faux in [
        sans(corps.clone(), "demande"),
        avec(corps.clone(), "demande", json!(["="])),
        avec(corps.clone(), "demande", json!([1])),
    ] {
        assert_eq!(
            lire(faux, |r| annuaire::lire_jetons(r, [2, 1, 0, 0])),
            Err(INVALIDE)
        );
    }
}

#[test]
fn fiche_avec_ou_sans_keypackage() {
    let corps = json!({
        "trouve": true, "ik": b(1, 32), "cle_demandes": b(2, 12), "jour_cle": 20_800,
        "cert_cle": b(3, 64), "boite": b(4, 16),
    });
    let fiche = Fiche {
        ik: [1; 32],
        cle_demandes: vec![2; 12],
        jour_cle: 20_800,
        cert_cle: [3; 64],
        boite: [4; 16],
        jour: 4,
        jetable: false,
        kp: None,
    };
    let recherche = |v: Value| lire(v, |r| annuaire::lire_fiche(r, false));
    let par_boite = |v: Value| lire(v, |r| annuaire::lire_fiche(r, true));
    assert_eq!(recherche(corps.clone()), Ok(Some(fiche.clone())));
    let avec_kp = avec(corps.clone(), "kp", json!(b(5, 7)));
    assert_eq!(
        par_boite(avec_kp.clone()),
        Ok(Some(Fiche {
            jetable: false,
            kp: Some(vec![5; 7]),
            ..fiche
        }))
    );
    assert_eq!(recherche(json!({ "trouve": false })), Ok(None));
    assert_eq!(par_boite(json!({ "trouve": false })), Ok(None));
    // Un KeyPackage là où il n'en faut pas, ou absent là où il en faut un.
    assert_eq!(recherche(avec_kp), Err(INVALIDE));
    assert_eq!(par_boite(corps.clone()), Err(INVALIDE));
    for faux in [
        sans(corps.clone(), "trouve"),
        avec(corps.clone(), "trouve", json!(1)),
        avec(corps.clone(), "ik", json!(b(1, 31))),
        avec(corps.clone(), "cert_cle", json!(b(3, 65))),
        avec(corps.clone(), "boite", json!(b(4, 17))),
        sans(corps.clone(), "cle_demandes"),
        avec(corps.clone(), "jour_cle", json!(-1)),
        avec(corps.clone(), "jour_cle", json!(1u64 << 32)),
        avec(corps.clone(), "jour_cle", json!(1.5)),
        avec(corps.clone(), "jour_cle", json!("20800")),
    ] {
        assert_eq!(recherche(faux.clone()), Err(INVALIDE), "{faux}");
    }
    assert_eq!(
        recherche(avec(corps.clone(), "jour_cle", json!(u32::MAX))).map(|f| f.unwrap().jour_cle),
        Ok(u32::MAX)
    );
    // Sans en-tête `Date` : pas de jour du serveur.
    let r = (200, None, corps.to_string().into_bytes());
    assert_eq!(annuaire::lire_fiche(&rep(&r), false), Err(INVALIDE));
}

#[test]
fn releve_borne_et_qui_avance() {
    let depot = |n: u64, jour: u32| json!({ "n": n, "demande": b(n as u8, 5), "jour": jour });
    let lu = |n: u64, jour: u32| Depot {
        n,
        demande: vec![n as u8; 5],
        jour,
    };
    let releve = |l: Vec<Value>, apres| {
        lire(json!({ "demandes": l }), |r| {
            annuaire::lire_releve(r, apres)
        })
    };
    assert_eq!(releve(vec![], None), Ok((vec![], 4)));
    assert_eq!(releve(vec![], Some((3, 9))), Ok((vec![], 4)));
    assert_eq!(
        releve(vec![depot(1, 3), depot(2, 4)], None),
        Ok((vec![lu(1, 3), lu(2, 4)], 4))
    );
    // Lot plein accepté, un de plus refusé.
    let lot = |n: u64| (1..=n).map(|i| depot(i, 3)).collect::<Vec<_>>();
    assert_eq!(releve(lot(32), None).map(|x| x.0.len()), Ok(32));
    assert_eq!(releve(lot(33), None), Err(INVALIDE));
    // Le dernier dépôt doit venir après le curseur : jour plus grand, ou même jour et numéro plus
    // grand.
    assert!(releve(vec![depot(1, 4)], Some((3, 9))).is_ok());
    assert!(releve(vec![depot(10, 3)], Some((3, 9))).is_ok());
    assert_eq!(releve(vec![depot(9, 3)], Some((3, 9))), Err(INVALIDE));
    assert_eq!(releve(vec![depot(50, 2)], Some((3, 9))), Err(INVALIDE));
    for faux in [
        json!({ "n": -1, "demande": "AA", "jour": 3 }),
        json!({ "n": 1u64 << 53, "demande": "AA", "jour": 3 }),
        json!({ "n": 1, "demande": "AA", "jour": 1u64 << 32 }),
        json!({ "n": 1, "demande": "AA", "jour": -1 }),
        json!({ "n": 1, "demande": 5, "jour": 3 }),
        json!({ "n": 1, "jour": 3 }),
        json!(7),
    ] {
        assert_eq!(releve(vec![faux.clone()], None), Err(INVALIDE), "{faux}");
    }
    let invalide = lire(json!({ "demandes": {} }), |r| {
        annuaire::lire_releve(r, None)
    });
    assert_eq!(invalide, Err(INVALIDE));
    assert_eq!(
        releve(
            vec![json!({ "n": (1u64 << 53) - 1, "demande": "AA", "jour": 3 })],
            None
        )
        .map(|x| x.0[0].n),
        Ok((1 << 53) - 1)
    );
}
