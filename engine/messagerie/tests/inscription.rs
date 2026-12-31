//! Compte créé dans l'app (conception du compte par passkey §3.1, §5.2) : ce qui part, ce qui ne part
//! jamais, clé notée puis vérifiée, réponse finale perdue.
use p256::ecdsa::{Signature, SigningKey, signature::Signer};
use serde_json::{Value, json};
use shhdrop_core::cles::{compte_par_prf, compte_par_recup, ouvrir_contenu, sceller_contenu};
use shhdrop_core::compte::{CleRecup, entree_prf};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::kdf::sha256;
use shhdrop_messagerie::annuaire::{self, Corps, Reponse, Requete};
use shhdrop_messagerie::coffres::Langue;
use shhdrop_messagerie::compte::{self, Appareil, Entree, Preuve};
use shhdrop_messagerie::crypto;
use shhdrop_messagerie::inscription::{Erreur, Fin, Inscription, Prf};

const H: [u8; 16] = [4; 16];
const ETAPE: [u8; 32] = [5; 32];
const PRF: [u8; 32] = [6; 32];
const ID: &[u8] = b"une passkey";

fn rep(statut: u16, corps: &Value) -> (u16, Vec<u8>) {
    (statut, corps.to_string().into_bytes())
}

fn lue(r: &(u16, Vec<u8>)) -> Reponse<'_> {
    Reponse {
        statut: r.0,
        date_ms: None,
        corps: &r.1,
    }
}

fn corps(q: &Requete) -> Value {
    assert!(!q.session);
    match &q.corps {
        Corps::Json(o) => serde_json::from_slice(o).unwrap(),
        _ => panic!("pas de corps JSON"),
    }
}

fn debut() -> Inscription {
    let r = rep(
        200,
        &json!({ "etape": b64u(&ETAPE), "options": {
            "rp": { "id": "shh.test", "name": "Shhgone" }, "challenge": "AAAA",
            "user": { "id": b64u(&H), "name": "", "displayName": "" },
            "extensions": { "credProps": true, "prf": { "eval": { "first": "AAAA" } } } } }),
    );
    Inscription::ouvrir(&lue(&r)).unwrap()
}

/// Réponse du système à la création, ou à un geste.
fn cred(id: &[u8], prf: Value) -> Vec<u8> {
    json!({ "id": b64u(id), "rawId": b64u(id), "type": "public-key",
        "response": { "attestationObject": "AA" }, "clientExtensionResults": { "prf": prf } })
    .to_string()
    .into_bytes()
}

fn sortie(prf: &[u8]) -> Value {
    json!({ "enabled": true, "results": { "first": b64u(prf) } })
}

fn appareil() -> Appareil {
    let k = SigningKey::from_slice(&[7; 32]).unwrap();
    let s: Signature = k.sign(&compte::a_signer(&ETAPE));
    let cle = k.verifying_key().to_sec1_point(false);
    Appareil::signe(cle.as_bytes().try_into().unwrap(), s.to_der().as_bytes()).unwrap()
}

/// Prête à finir : clé vérifiée.
fn prete() -> Inscription {
    let mut i = debut();
    i.pseudo("Alice_1").unwrap();
    let r = i.passkey(&cred(ID, sortie(&PRF))).unwrap();
    assert!(matches!(r, Prf::Recue));
    let cle = i.cle();
    assert!(i.verifier(&cle));
    i
}

fn finir(i: &Inscription) -> Requete {
    i.fin("iPhone", Langue::Fr, &appareil()).unwrap()
}

fn octets<const N: usize>(v: &Value) -> [u8; N] {
    unb64u(v.as_str().unwrap()).unwrap().try_into().unwrap()
}

#[test]
fn commence_puis_reserve_le_pseudo() {
    let p = Preuve {
        altcha: "preuve",
        hp: "",
        shown_at: "1.2",
    };
    let q = compte::inscrire(&p);
    assert_eq!(q.route, "account/signup/begin");
    let attendu = json!({ "altcha": "preuve", "hp": "", "shown_at": "1.2" });
    assert_eq!(corps(&q), attendu);

    let mut i = debut();
    assert_eq!(*i.etape(), ETAPE);
    assert_eq!(i.options().err(), Some(Erreur::TropTot));
    let q = i.pseudo(" Alice_1 ").unwrap();
    assert_eq!(q.route, "account/username/check");
    // La casse choisie reste sur l'appareil ; le serveur a la forme en minuscules.
    let attendu = json!({ "etape": b64u(&ETAPE), "p_canon": "allcel", "pseudo": "alice_1" });
    assert_eq!(corps(&q), attendu);
    assert_eq!(i.pseudo("admin").err(), Some(Erreur::PseudoReserve));
    let court = Erreur::Moteur(shhdrop_core::Error::PseudoLongueur);
    assert_eq!(i.pseudo("ab").err(), Some(court));
    assert_eq!(i.options().err(), Some(Erreur::TropTot));
    i.pseudo("Alice_1").unwrap();
    for libre in [true, false] {
        let r = rep(200, &json!({ "libre": libre }));
        assert_eq!(Inscription::lire_pseudo(&lue(&r)), Ok(libre));
    }
    assert!(Inscription::lire_pseudo(&lue(&rep(200, &json!({})))).is_err());

    // Le nom du compte entre dans les options ici ; l'entrée PRF est celle du moteur.
    let o: Value = serde_json::from_str(&i.options().unwrap()).unwrap();
    assert_eq!(o["user"]["name"], "Alice_1");
    assert_eq!(o["user"]["displayName"], "Alice_1");
    assert_eq!(o["extensions"]["credProps"], true);
    assert_eq!(o["extensions"]["prf"]["eval"]["first"], b64u(&entree_prf()));

    // Sans identifiant de compte de 16 octets, ou options d'une autre forme : rien ne commence.
    for (h, ext) in [("AAAA".to_owned(), json!({})), (b64u(&H), json!("x"))] {
        let o = json!({ "user": { "id": h }, "extensions": ext });
        let r = rep(200, &json!({ "etape": b64u(&ETAPE), "options": o }));
        assert!(Inscription::ouvrir(&lue(&r)).is_err());
    }
}

#[test]
fn fin_porte_des_enveloppes_que_la_personne_seule_rouvre() {
    let mut i = debut();
    i.pseudo("Alice_1").unwrap();
    i.passkey(&cred(ID, sortie(&PRF))).unwrap();
    let cle = i.cle();
    assert!(i.verifier(&cle));
    let q = finir(&i);
    assert_eq!(q.route, "account/signup/finish");
    let c = corps(&q);
    let champs: Vec<_> = c.as_object().unwrap().keys().map(String::as_str).collect();
    let attendus = [
        "appareil",
        "blob_prive",
        "blob_profil",
        "cred_etiquette",
        "credential",
        "env",
        "env_r",
        "etape",
        "p_canon",
        "persistante",
        "pseudo",
        "v_r",
    ];
    assert_eq!(champs, attendus);
    assert_eq!(
        c["credential"]["clientExtensionResults"],
        json!({ "prf": { "enabled": true } })
    );

    let p = crypto();
    let recup = CleRecup::lire(&cle).unwrap();
    let k = compte_par_prf(&p, &H, ID, &PRF, &[octets(&c["env"])]).unwrap();
    assert_eq!(
        compte_par_recup(&p, &H, &recup, &octets(&c["env_r"])).unwrap(),
        k
    );
    assert_eq!(octets(&c["v_r"]), sha256(&*recup.acces()));

    // Ni la sortie PRF, ni la clé du compte, ni la clé de récupération, ni le pseudo tel qu'écrit.
    let Corps::Json(brut) = &q.corps else {
        unreachable!()
    };
    let brut = String::from_utf8_lossy(brut);
    let secrets = [
        &PRF[..],
        &*k,
        recup.octets(),
        &*recup.acces(),
        &*recup.kek(),
    ];
    for s in secrets {
        assert!(!brut.contains(&b64u(s)));
    }
    assert!(!brut.contains(&*cle) && !brut.contains(&*recup.texte()) && !brut.contains("Alice"));

    // Compte créé : la clé du contenu de l'appareil se scelle sous celle du compte.
    let r = rep(201, &json!({ "session": b64u(&[2; 32]), "h": b64u(&H) }));
    let Fin::Cree(cree) = i.lire_fin(Some(&lue(&r))) else {
        panic!("compte pas créé")
    };
    assert_eq!((&**cree.session, cree.h), (&*b64u(&[2; 32]), H));
    assert_eq!(cree.k_compte, k);
    let e = sceller_contenu(&p, &cree.k_compte, &H, &[9; 32]).unwrap();
    assert_eq!(*ouvrir_contenu(&p, &k, &H, &e).unwrap(), [9; 32]);
    // Plus tard, le geste de passkey rouvre la clé du compte.
    let env = [octets(&c["env"])];
    assert_eq!(compte::rouvrir(&H, &cred(ID, sortie(&PRF)), &env), Some(k));
    assert_eq!(compte::rouvrir(&H, &cred(ID, sortie(&[0; 32])), &env), None);
    assert_eq!(compte::rouvrir(&H, &cred(ID, json!({})), &env), None);
}

/// Deux inscriptions ne partagent ni clé, ni nonce.
#[test]
fn rien_de_commun_entre_deux_inscriptions() {
    let (a, b) = (corps(&finir(&prete())), corps(&finir(&prete())));
    for k in ["env", "env_r", "v_r", "cred_etiquette"] {
        assert_ne!(a[k], b[k], "{k}");
    }
}

#[test]
fn cle_verifiee_avant_la_fin_par_un_groupe_ou_en_entier() {
    let mut i = debut();
    i.pseudo("Alice").unwrap();
    i.passkey(&cred(ID, sortie(&PRF))).unwrap();
    let cle = i.cle();
    let n = i.groupe();
    assert!((1..=8).contains(&n));
    let groupes: Vec<_> = cle.split('-').collect();
    let bon = groupes[usize::from(n) - 1];
    let trop_tot = |i: &Inscription| i.fin("", Langue::Fr, &appareil()).err();
    let autre = CleRecup::new([1; 16].into()).affichage();
    for faux in ["", "0", &bon[..3], &format!("{bon}0"), &*autre] {
        assert!(!i.verifier(faux), "{faux}");
    }
    assert_eq!(trop_tot(&i), Some(Erreur::TropTot));
    // Minuscules, blancs, tirets, O pour 0, L pour 1.
    let tape = bon.to_lowercase().replace('0', "o").replace('1', "l");
    assert!(i.verifier(&format!(" {}-{}\n", &tape[..2], &tape[2..])));
    assert_eq!(trop_tot(&i), None);

    let mut i = debut();
    let cle = i.cle();
    assert!(i.verifier(&cle.replace('-', " ")));
    // Pas de passkey : trop tôt.
    assert_eq!(trop_tot(&i), Some(Erreur::TropTot));
}

/// Le gestionnaire annonce PRF sans la donner : un geste local de plus, sur cette passkey seulement.
#[test]
fn deuxieme_geste_si_la_creation_ne_donne_pas_la_sortie() {
    let mut i = debut();
    i.pseudo("Alice").unwrap();
    let Ok(Prf::Demander(o)) = i.passkey(&cred(ID, json!({ "enabled": true }))) else {
        panic!("deuxième geste pas demandé")
    };
    let o: Value = serde_json::from_str(&o).unwrap();
    assert_eq!(octets::<32>(&o["challenge"]).len(), 32);
    assert_eq!(o["rpId"], "shh.test");
    assert_eq!(o["userVerification"], "required");
    let permise = json!([{ "type": "public-key", "id": b64u(ID) }]);
    assert_eq!(o["allowCredentials"], permise);
    assert_eq!(o["extensions"]["prf"]["eval"]["first"], b64u(&entree_prf()));

    let autre = i.geste(&cred(b"autre", sortie(&PRF)));
    assert_eq!(autre.err(), Some(Erreur::Passkey));
    assert_eq!(i.geste(&cred(ID, sortie(&PRF))), Ok(true));
    let cle = i.cle();
    assert!(i.verifier(&cle));
    let env = octets(&corps(&finir(&i))["env"]);
    assert!(compte_par_prf(&crypto(), &H, ID, &PRF, &[env]).is_ok());
}

/// Passkey sans PRF : le compte se crée, la clé de récupération seule rouvrira.
#[test]
fn passkey_sans_prf() {
    let mut i = debut();
    i.pseudo("Alice").unwrap();
    for prf in [json!({}), json!({ "enabled": false })] {
        assert!(matches!(i.passkey(&cred(ID, prf)), Ok(Prf::Absente)));
    }
    let cle = i.cle();
    assert!(i.verifier(&cle));
    let c = corps(&finir(&i));
    assert_eq!(c["env"], "");
    let r = CleRecup::lire(&cle).unwrap();
    assert!(compte_par_recup(&crypto(), &H, &r, &octets(&c["env_r"])).is_ok());
    assert_eq!(i.passkey(b"[]").err(), Some(Erreur::Passkey));
    assert_eq!(
        i.passkey(&cred(b"", json!({}))).err(),
        Some(Erreur::Passkey)
    );
}

fn refus(statut: u16, code: &str) -> annuaire::Erreur {
    let code = code.to_owned();
    annuaire::Erreur::Serveur { statut, code }
}

/// Réponse perdue : la même étape ne crée qu'un compte ; disparue, la passkey dit s'il existe.
#[test]
fn reponse_finale_perdue() {
    let non = rep(404, &json!({ "error": "not_found" }));
    let mut i = prete();
    // Étape échue sans rien de perdu : tout recommencer.
    let r = i.lire_fin(Some(&lue(&non)));
    assert!(matches!(r, Fin::Refusee(e) if e == refus(404, "not_found")));

    let html = (502, b"<html>".to_vec());
    let coupee = (201, b"{\"session\":".to_vec());
    let autre = rep(
        201,
        &json!({ "session": b64u(&[2; 32]), "h": b64u(&[0; 16]) }),
    );
    let panne = rep(500, &json!({ "error": "internal" }));
    for perdue in [None, Some(html), Some(coupee), Some(autre), Some(panne)] {
        let mut i = prete();
        let avant = corps(&finir(&i));
        let r = perdue.as_ref().map(lue);
        assert!(matches!(i.lire_fin(r.as_ref()), Fin::Perdue));
        // Occupé, pseudo pris : rien n'est créé, on ne sait toujours pas pour la première.
        for (statut, code) in [(503, "busy"), (409, "pseudo_pris")] {
            let r = rep(statut, &json!({ "error": code }));
            let r = i.lire_fin(Some(&lue(&r)));
            assert!(matches!(r, Fin::Refusee(e) if e == refus(statut, code)));
        }
        let encore = corps(&finir(&i));
        for k in ["etape", "credential", "v_r", "pseudo"] {
            assert_eq!(avant[k], encore[k], "{k}");
        }
        assert!(matches!(i.lire_fin(Some(&lue(&non))), Fin::Connecter));
        let entree = |h: [u8; 16]| {
            let r = rep(
                200,
                &json!({ "session": b64u(&[3; 32]), "h": b64u(&h), "cred_id": b64u(ID),
                    "enveloppes": [], "blob_profil": "AQ", "gen_profil": 1, "blob_prive": "AQ",
                    "gen_prive": 1 }),
            );
            match compte::lire_entree(&lue(&r)) {
                Ok(Entree::Ouverte(o)) => o,
                _ => panic!("entrée refusée"),
            }
        };
        let cree = i.rejointe(&entree(H)).unwrap();
        assert_eq!(&**cree.session, b64u(&[3; 32]));
        let env = octets(&avant["env"]);
        let k = compte_par_prf(&crypto(), &H, ID, &PRF, &[env]).unwrap();
        assert_eq!(cree.k_compte, k);
        assert!(i.rejointe(&entree([0; 16])).is_err());
    }
}
