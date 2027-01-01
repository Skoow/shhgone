//! Requêtes du compte et vie de sa session (conception du compte par passkey §3.7, §3.8 ; formes de
//! `web/src/account/api.test.ts` et de `server/internal/api`).
use p256::ecdsa::{Signature, SigningKey, signature::Signer, signature::Verifier};
use serde_json::{Value, json};
use shhdrop_core::aes::CleAes;
use shhdrop_core::compte::cle_profil;
use shhdrop_core::encoding::b64u;
use shhdrop_messagerie::annuaire::{Corps, Erreur, Methode, Reponse, Requete};
use shhdrop_messagerie::coffres::{self, Langue, Profil, Sorte};
use shhdrop_messagerie::compte::{self, Appareil, Entree, Geste, Ouvre, Preuve};
use shhdrop_messagerie::session::{Ordre, Veille, refusee};
use zeroize::Zeroizing;

const JOUR: u64 = 86_400_000;
const FIN: u64 = 1_798_700_040;

fn rep(statut: u16, corps: &[u8]) -> Reponse<'_> {
    let date_ms = None;
    Reponse {
        statut,
        date_ms,
        corps,
    }
}

fn erreur(statut: u16, code: &str) -> Erreur {
    let code = code.to_owned();
    Erreur::Serveur { statut, code }
}

fn corps(q: &Requete) -> Value {
    match &q.corps {
        Corps::Json(o) => serde_json::from_slice(o).unwrap(),
        _ => panic!("pas de corps JSON"),
    }
}

fn poste(q: &Requete, route: &str, session: bool, attendu: Value) {
    assert_eq!(q.route, format!("account{route}"));
    assert!(q.methode == Methode::Post && q.session == session && q.jeton.is_none());
    assert_eq!(corps(q), attendu);
}

const PREUVE: Preuve = Preuve {
    altcha: "preuve",
    hp: "",
    shown_at: "1.2",
};

fn appareil(defi: &[u8]) -> (SigningKey, Appareil) {
    let k = SigningKey::from_slice(&[7; 32]).unwrap();
    let s: Signature = k.sign(&compte::a_signer(defi));
    let cle = k.verifying_key().to_sec1_point(false);
    let cle = cle.as_bytes().try_into().unwrap();
    let a = Appareil::signe(cle, s.to_der().as_bytes()).unwrap();
    (k, a)
}

/// La puce du téléphone signe en DER, le serveur lit `r ‖ s`, sur l'étiquette, un zéro et le défi.
#[test]
fn preuve_de_l_appareil() {
    let m = [b"shhdrop/v3/compte/appareil\0", &[9; 32][..]].concat();
    assert_eq!(compte::a_signer(&[9; 32]), m);
    let (k, a) = appareil(&[9; 32]);
    let q = compte::recuperer(&[1; 32], &PREUVE, &a);
    let sig = shhdrop_core::encoding::unb64u(corps(&q)["appareil"]["sig"].as_str().unwrap());
    let sig = Signature::from_slice(&sig.unwrap()).unwrap();
    assert!(k.verifying_key().verify(&m, &sig).is_ok());
    assert!(Appareil::signe([4; 65], b"pas du DER").is_none());
    assert_eq!(
        compte::defi_recup("preuve"),
        shhdrop_core::kdf::sha256(b"preuve")
    );
}

#[test]
fn ouvrir_une_session_par_passkey_cle_ou_code() {
    poste(&compte::connecter(), "/signin/begin", false, json!({}));
    let (_, a) = appareil(&[5; 32]);
    let preuve_a = corps(&compte::recuperer(&[1; 32], &PREUVE, &a))["appareil"].clone();
    // La sortie PRF, comme tout autre résultat d'extension, ne part jamais.
    let credential = json!({ "id": "AA", "response": { "signature": "BB", "userHandle": null },
        "authenticatorAttachment": null,
        "clientExtensionResults": { "prf": { "enabled": true, "results": { "first": "SECRET" } },
            "credProps": { "rk": true, "x": 1 }, "autre": "SECRET" } });
    let credential = credential.to_string();
    let q = compte::connecter_fin(&[5; 32], credential.as_bytes(), &PREUVE, &a).unwrap();
    let propre = json!({ "id": "AA", "response": { "signature": "BB" },
        "clientExtensionResults": { "prf": { "enabled": true }, "credProps": { "rk": true } } });
    let attendu = json!({ "etape": b64u(&[5; 32]), "credential": propre, "persistante": true,
        "altcha": "preuve", "hp": "", "shown_at": "1.2", "appareil": preuve_a });
    poste(&q, "/signin/finish", false, attendu);
    let faux = compte::connecter_fin(&[5; 32], b"[]", &PREUVE, &a);
    assert!(faux.is_err_and(|e| e == Erreur::ReponseInvalide));
    let attendu = json!({ "a_r": b64u(&[1; 32]), "persistante": true, "altcha": "preuve", "hp": "",
        "shown_at": "1.2", "appareil": preuve_a });
    let q = compte::recuperer(&[1; 32], &PREUVE, &a);
    poste(&q, "/recovery", false, attendu);
    let attendu = json!({ "jeton": b64u(&[3; 32]), "code": "01234567" });
    let q = compte::entrer_par_code(&[3; 32], "01234567");
    poste(&q, "/signin/code", false, attendu);
}

/// Compte banni : le numéro toujours, le nom seulement avec la clé du compte, et rien d'inventé.
#[test]
fn compte_banni_dit_son_numero_et_son_nom() {
    let (cle, h) = ([3; 32], [4; 16]);
    let profil = Profil::nouveau("Lea_4821".to_owned(), Langue::Fr);
    let clair = coffres::clair(&profil.en_json().unwrap()).unwrap();
    let ad = coffres::donnees_authentifiees(Sorte::Profil, &h, 7).unwrap();
    let mut c = Vec::with_capacity(clair.len() + 16);
    let aes = CleAes::new(&cle_profil(&cle));
    aes.sceller(&[1; 12], &ad, &clair, &mut c).unwrap();
    let blob = coffres::sceller(Sorte::Profil, 7, &[1; 12], &c).unwrap();
    let base =
        json!({ "error": "banni", "id": "B-7KQ2-M9XA-4C1FZ", "motif": 6, "efface": "2027-01-09" });
    let avec = |extra: Value| {
        let mut v = base.clone();
        let o = v.as_object_mut().unwrap();
        o.extend(extra.as_object().unwrap().clone());
        v.to_string().into_bytes()
    };
    let coffre = json!({ "h": b64u(&h), "cred_id": "AAE", "enveloppes": [b64u(&[6; 60])],
        "blob_profil": b64u(&blob), "gen_profil": 7 });
    let corps = avec(coffre.clone());
    let b = compte::lire_banni(&rep(403, &corps)).unwrap();
    assert_eq!(
        (&*b.numero, b.motif, b.efface.as_deref()),
        ("B-7KQ2-M9XA-4C1FZ", 6, Some("2027-01-09"))
    );
    let x = b.coffre.unwrap();
    assert!(
        x.h == h && matches!(&x.par, Ouvre::Passkey { enveloppes, .. } if enveloppes.len() == 1)
    );
    let cle = Zeroizing::new(cle);
    assert_eq!(x.profil(&cle).unwrap().pseudo, "Lea_4821");
    assert!(x.profil(&Zeroizing::new([5; 32])).is_none());
    // Compte effacé, ou coffre abîmé : le numéro reste.
    for extra in [json!({}), json!({ "h": "AA" })] {
        let corps = avec(extra);
        assert!(compte::lire_banni(&rep(403, &corps)).is_some_and(|b| b.coffre.is_none()));
    }
    for (statut, extra) in [
        (200, json!({})),
        (403, json!({ "error": "identifiants" })),
        (403, json!({ "id": "B-7KQ2-M9XA" })),
        (403, json!({ "id": "B-7KQ2-M9XA-<b>12" })),
        (403, json!({ "motif": 11 })),
    ] {
        assert!(compte::lire_banni(&rep(statut, &avec(extra))).is_none());
    }
}

#[test]
fn entree_ouverte_ou_code_demande() {
    let commun = json!({ "session": b64u(&[2; 32]), "h": b64u(&[4; 16]), "blob_profil": "AQ",
        "gen_profil": 3, "blob_prive": "Ag", "gen_prive": 4 });
    let avec = |extra: Value| {
        let mut v = commun.clone();
        v.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        v.to_string().into_bytes()
    };
    let lire = |statut, c: &[u8]| compte::lire_entree(&rep(statut, c));
    let passkey = avec(json!({ "cred_id": "AAE", "enveloppes": [b64u(&[6; 60])] }));
    let Ok(Entree::Ouverte(o)) = lire(200, &passkey) else {
        panic!("connexion refusée")
    };
    assert_eq!((o.session.as_str(), o.h), (&*b64u(&[2; 32]), [4; 16]));
    assert_eq!((o.profil, o.prive), ((vec![1], 3), (vec![2], 4)));
    let Ouvre::Passkey {
        cred_id,
        enveloppes,
    } = o.par
    else {
        panic!("ouverte par la clé")
    };
    assert_eq!((cred_id, enveloppes), (vec![0, 1], vec![[6; 60]]));
    let Ok(Entree::Ouverte(o)) = lire(200, &avec(json!({ "env_r": b64u(&[8; 60]) }))) else {
        panic!("clé refusée")
    };
    assert!(matches!(o.par, Ouvre::Cle { enveloppe } if enveloppe == [8; 60]));

    let code = json!({ "code_demande": true, "jeton": b64u(&[3; 32]), "fin": FIN }).to_string();
    let Ok(Entree::Code { jeton, fin_ms }) = lire(202, code.as_bytes()) else {
        panic!("code pas demandé")
    };
    assert_eq!((*jeton, fin_ms), ([3; 32], FIN * 1000));

    // Une réponse n'est jamais complétée : longueurs, nombre d'enveloppes, champs absents.
    let env = b64u(&[6; 60]);
    for faux in [
        avec(json!({})),
        avec(json!({ "env_r": b64u(&[8; 59]) })),
        avec(json!({ "cred_id": "", "enveloppes": [] })),
        avec(json!({ "cred_id": "AA", "enveloppes": [env, env, env, env, env] })),
        avec(json!({ "session": "AA", "env_r": b64u(&[8; 60]) })),
    ] {
        assert!(lire(200, &faux).is_err_and(|e| e == Erreur::ReponseInvalide));
    }
    for (statut, c) in [(403, "code"), (404, "not_found"), (403, "identifiants")] {
        let r = lire(statut, json!({ "error": c }).to_string().as_bytes());
        assert!(r.is_err_and(|e| e == erreur(statut, c)));
    }
}

#[test]
fn code_pour_un_nouveau_telephone() {
    poste(&compte::code_telephone(), "/phone/code", true, json!({}));
    let lire = |c: &str| compte::lire_code(&rep(200, c.as_bytes()));
    let r = lire(&json!({ "code": "01234567", "fin": FIN }).to_string());
    assert_eq!(r, Ok(("01234567".to_owned(), FIN * 1000)));
    for faux in ["1234567", "012345678", "0123456a"] {
        let r = lire(&json!({ "code": faux, "fin": FIN }).to_string());
        assert_eq!(r, Err(Erreur::ReponseInvalide));
    }
}

fn etat(demande: Value) -> String {
    json!({ "h": "AA", "cree_le": "2026-12-30", "telephone": { "depuis": "2026-12", "passkey": "" },
        "passkey_restante": "", "site": { "depuis": "2026-12" }, "demande": demande,
        "attend": false, "cle_a_changer": true, "gen_profil": 1 })
    .to_string()
}

fn demande(geste: &str, accord: bool) -> Value {
    json!({ "geste": geste, "fin": FIN, "accord": accord, "passkey": "" })
}

/// La réponse renvoie ce que la personne a vu : geste, échéance, passkey visée.
#[test]
fn demande_lue_puis_reponse_a_celle_qui_a_ete_montree() {
    let q = compte::etat();
    assert!(q.methode == Methode::Get && q.session && q.corps == Corps::Aucun);
    assert_eq!(q.route, "account");
    let lire = |c: &str| compte::lire_etat(&rep(200, c.as_bytes()));
    let e = lire(&etat(Value::Null)).unwrap();
    assert!(e.demande.is_none() && !e.passkey && e.cle_a_changer);
    let retrait = json!({ "geste": "passkey_retrait", "fin": FIN, "accord": false,
        "passkey": "AAEC" });
    let d = lire(&etat(retrait)).unwrap().demande.unwrap();
    assert_eq!(
        (d.geste, &d.passkey[..]),
        (Geste::PasskeyRetrait, &[0, 1, 2][..])
    );
    for accepter in [true, false] {
        let attendu = json!({ "geste": "passkey_retrait", "fin": FIN, "passkey": "AAEC",
            "accepter": accepter });
        let q = compte::repondre(&d, accepter);
        poste(&q, "/request/answer", true, attendu);
    }
    for g in [
        "telephone",
        "telephone_passkey",
        "code",
        "supprimer",
        "cle",
        "passkey_ajout",
    ] {
        let d = lire(&etat(demande(g, true))).unwrap().demande.unwrap();
        assert!(d.accord);
        assert_eq!(corps(&compte::repondre(&d, true))["geste"], g);
    }
    // Un geste inconnu de cette version n'est pas tu : la réponse entière est refusée.
    for faux in [demande("autre", false), json!({ "geste": "code" })] {
        assert_eq!(lire(&etat(faux)).err(), Some(Erreur::ReponseInvalide));
    }
}

/// Compte entré par la clé : aucune passkey, le geste passe par sa création.
#[test]
fn geste_de_passkey_ou_passkey_a_creer() {
    let but = json!({ "but": "compte" });
    poste(&compte::geste(), "/reauth/begin", true, but);
    let c = json!({ "etape": b64u(&[5; 32]), "options": { "rpId": "x" } }).to_string();
    let c = compte::lire_geste(&rep(200, c.as_bytes()))
        .unwrap()
        .unwrap();
    assert_eq!((c.etape, c.options.as_str()), ([5; 32], r#"{"rpId":"x"}"#));
    let sans = br#"{"error":"sans_passkey"}"#;
    assert!(matches!(compte::lire_geste(&rep(403, sans)), Ok(None)));
    let recent = compte::lire_geste(&rep(403, br#"{"error":"recent"}"#));
    assert!(recent.is_err_and(|e| e == erreur(403, "recent")));

    let cred = br#"{"id":"AA","clientExtensionResults":{"prf":{"results":{"first":"S"}}}}"#;
    let vide = json!({ "id": "AA", "clientExtensionResults": {} });
    let q = compte::geste_fin(&[5; 32], cred).unwrap();
    let attendu = json!({ "but": "compte", "etape": b64u(&[5; 32]), "credential": vide });
    poste(&q, "/reauth/finish", true, attendu);
    let r = json!({ "enveloppes": [b64u(&[6; 60])] }).to_string();
    let r = compte::lire_enveloppes(&rep(200, r.as_bytes()));
    assert_eq!(r, Ok(vec![[6; 60]]));

    poste(&compte::creer_passkey(), "/passkeys/begin", true, json!({}));
    let q = compte::creer_passkey_fin(&[5; 32], cred, Some(&[6; 60]), Some(&[7; 64])).unwrap();
    let attendu = json!({ "etape": b64u(&[5; 32]), "credential": vide, "env": b64u(&[6; 60]),
        "etiquette": b64u(&[7; 64]) });
    poste(&q, "/passkeys/finish", true, attendu);
    let q = compte::creer_passkey_fin(&[5; 32], cred, None, None).unwrap();
    assert_eq!(
        (&corps(&q)["env"], &corps(&q)["etiquette"]),
        (&json!(""), &json!(""))
    );
    let env = json!({ "env": b64u(&[6; 60]) });
    poste(
        &compte::enveloppe(&[6; 60]),
        "/passkeys/envelope",
        true,
        env,
    );
}

#[test]
fn cle_de_recuperation_verifiee_ou_renouvelee_et_deconnexion() {
    let q = compte::enveloppe_cle();
    assert!(q.methode == Methode::Get && q.session && q.corps == Corps::Aucun);
    assert_eq!(q.route, "account/recovery/envelope");
    let r = json!({ "env_r": b64u(&[8; 60]) }).to_string();
    let r = compte::lire_enveloppe_cle(&rep(200, r.as_bytes()));
    assert_eq!(r, Ok([8; 60]));
    let q = compte::renouveler_cle(&[1; 32], &[8; 60]);
    let attendu = json!({ "v_r": b64u(&[1; 32]), "env_r": b64u(&[8; 60]) });
    poste(&q, "/recovery/renew", true, attendu);
    poste(&compte::deconnecter(), "/signout", true, json!({}));
}

/// Seul 401 dit quelque chose de la session ; rien n'efface sans le mot exact du serveur.
#[test]
fn session_refusee_ce_que_le_serveur_ordonne() {
    let de = |statut, c: &str| refusee(statut, c.as_bytes());
    assert_eq!(de(401, r#"{"error":"effacer"}"#), Some(Ordre::Effacer));
    assert_eq!(de(401, r#"{"error":"supprime"}"#), Some(Ordre::Supprimer));
    for c in [
        r#"{"error":"session"}"#,
        r#"{"error":"refus"}"#,
        "",
        "<html>",
    ] {
        assert_eq!(de(401, c), Some(Ordre::Reconnecter), "{c}");
    }
    for statut in [200, 403, 404, 429, 500, 503] {
        assert_eq!(de(statut, r#"{"error":"effacer"}"#), None);
        assert_eq!(de(statut, r#"{"error":"supprime"}"#), None);
    }
}

#[test]
fn demande_verrouille_une_fois_puis_part_avec_la_reponse_du_serveur() {
    let mut v = Veille::default();
    let vue = etat(demande("code", false));
    let vue = rep(200, vue.as_bytes());
    assert_eq!(v.etat(Some(&vue), Some(0)), Some(Ordre::Verrouiller));
    assert_eq!(v.demande().unwrap().geste, Geste::Code);
    // Relue : la personne a déjà ouvert le verrou.
    assert_eq!(v.etat(Some(&vue), Some(0)), None);
    // App tuée : la demande est gardée, et le mois du compte, jamais le jour.
    let mut v = Veille::lire(&v.en_octets());
    assert_eq!(v.cree.as_deref(), Some("2026-12"));
    assert_eq!(v.etat(Some(&vue), Some(0)), None);
    // Panne, bannissement, réponse illisible : la demande reste.
    for (statut, c) in [(503, "{}"), (403, r#"{"error":"banni"}"#), (200, "{}")] {
        assert_eq!(v.etat(Some(&rep(statut, c.as_bytes())), None), None);
        assert!(v.demande().is_some());
    }
    let autre = etat(demande("telephone", false));
    let autre = rep(200, autre.as_bytes());
    assert_eq!(v.etat(Some(&autre), Some(0)), Some(Ordre::Verrouiller));
    // Accordée : rien à répondre, pas de verrou.
    let accord = etat(demande("cle", true));
    assert_eq!(v.etat(Some(&rep(200, accord.as_bytes())), Some(0)), None);
    // Annulée sur le site.
    let rien = etat(Value::Null);
    assert_eq!(v.etat(Some(&rep(200, rien.as_bytes())), Some(0)), None);
    assert!(v.demande().is_none());
    assert!(Veille::lire(&v.en_octets()).demande().is_none());
    assert!(Veille::lire(b"illisible").demande().is_none());
    let efface = rep(401, br#"{"error":"effacer"}"#);
    assert_eq!(v.etat(Some(&efface), None), Some(Ordre::Effacer));
}

/// Réseau coupé après avoir vu la demande : les 24 h se comptent ici, à l'heure du serveur.
#[test]
fn sans_reseau_le_telephone_a_deconnecter_s_efface_a_l_echeance() {
    let fin = FIN * 1000;
    let vue = |geste: &str| {
        let e = etat(demande(geste, false));
        let mut v = Veille::default();
        v.etat(Some(&rep(200, e.as_bytes())), Some(fin - JOUR));
        v
    };
    for geste in ["telephone", "telephone_passkey"] {
        let mut v = vue(geste);
        assert_eq!(v.fin(), Some(fin));
        assert_eq!(v.etat(None, Some(fin - 1)), None);
        // Téléphone redémarré, heure inconnue : rien ne s'efface sur un doute.
        assert_eq!(v.etat(None, None), Some(Ordre::Fermer));
        assert_eq!(v.etat(None, Some(fin)), Some(Ordre::Effacer));
        // Le serveur répond : lui seul décide.
        let e = etat(demande(geste, false));
        assert_eq!(v.etat(Some(&rep(200, e.as_bytes())), Some(fin)), None);
        let e = etat(Value::Null);
        assert_eq!(v.etat(Some(&rep(200, e.as_bytes())), Some(fin)), None);
        assert_eq!(v.etat(None, Some(fin)), None);
    }
    // Supprimer le compte : le serveur le dit (`supprime`), pour effacer aussi chez les autres.
    for geste in [
        "supprimer",
        "code",
        "cle",
        "passkey_ajout",
        "passkey_retrait",
    ] {
        let mut v = vue(geste);
        let ordre = v.etat(None, Some(fin + JOUR));
        assert_eq!((v.fin(), ordre), (None, Some(Ordre::Fermer)));
    }
}

/// Téléphone volé mis en mode avion avant toute demande (D42-251) : 24 h après la dernière réponse du
/// serveur, le compte se ferme ; joint de nouveau, il se rouvre. Dans le doute, fermé.
#[test]
fn vingt_quatre_heures_sans_reseau_ferment_le_compte() {
    let t = FIN * 1000;
    let calme = etat(Value::Null);
    let calme = rep(200, calme.as_bytes());
    let mut v = Veille::default();
    assert_eq!(v.etat(None, Some(t)), Some(Ordre::Fermer), "jamais joint");
    assert_eq!(v.etat(Some(&calme), Some(t)), None);
    let mut v = Veille::lire(&v.en_octets());
    assert_eq!(v.etat(None, Some(t + JOUR - 1)), None);
    assert_eq!(v.etat(None, Some(t + JOUR)), Some(Ordre::Fermer));
    // Une panne du serveur ne prolonge rien.
    assert_eq!(v.etat(Some(&rep(503, b"{}")), Some(t + JOUR)), None);
    assert_eq!(v.etat(None, Some(t + JOUR)), Some(Ordre::Fermer));
    assert_eq!(v.etat(Some(&calme), Some(t + 2 * JOUR)), None);
    assert_eq!(v.etat(None, Some(t + 2 * JOUR + 1)), None);
    // Heure inconnue, ou note illisible.
    assert_eq!(v.etat(None, None), Some(Ordre::Fermer));
    let mut v = Veille::lire(b"illisible");
    assert_eq!(v.etat(None, Some(t)), Some(Ordre::Fermer));
}
