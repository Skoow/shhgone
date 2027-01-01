//! Lien d'un groupe : formats, et ce que tentent une app modifiée, un ancien administrateur et le serveur.
//! Vecteurs communs `engine/vectors/lien-groupe-v1.json` ; `SHH_GEN_LIEN_GROUPE=1` les refait.
use serde_json::{Value, json};
use shhdrop_core::aes::CleAes;
use shhdrop_core::kdf::hkdf;
use shhdrop_salon::{
    AccueilGroupe, BLOC, CleIdentite, Error, Graine, IdentiteCompte, LienGroupe,
    TAILLE_DEMANDE_GROUPE, TAILLE_REPONSE_GROUPE, empreinte_lecteur, graine_lien_groupe, id_groupe,
    jeton_lien_groupe, ouvrir_accueil_groupe, ouvrir_reponse_groupe, sceller_reponse_groupe,
};
use zeroize::Zeroizing;

const FICHIER: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../vectors/lien-groupe-v1.json"
);
const S_CONV: [u8; 32] = [9; 32];
const NOM: &str = "Club de lecture";

fn refus<T>(r: Result<T, Error>) {
    assert_eq!(r.err(), Some(Error::CanalInvalide));
}

fn identite(n: u8) -> IdentiteCompte {
    IdentiteCompte::nouvelle(&CleIdentite::depuis_graine(&[n; 32]), 20_819).unwrap()
}

fn lien(graine: u8) -> LienGroupe {
    LienGroupe::nouveau(id_groupe(&S_CONV), &Graine::new([graine; 32])).unwrap()
}

fn accueil(l: &LienGroupe) -> AccueilGroupe {
    ouvrir_accueil_groupe(&l.secret(), &l.accueil(NOM).unwrap()).unwrap()
}

fn vignette() -> Vec<u8> {
    [&b"RIFF1234WEBP"[..], &[3; 7_000]].concat()
}

#[test]
fn ouvrir_le_lien() {
    let l = lien(1);
    let s = l.secret();
    let o = l.accueil(NOM).unwrap();
    assert_eq!(o.len(), BLOC);
    let a = ouvrir_accueil_groupe(&s, &o).unwrap();
    assert_eq!((a.id, a.nom.as_str()), (id_groupe(&S_CONV), NOM));
    // Ni l'adresse ni l'accueil ne portent le secret du groupe.
    let clair = {
        let mut c = Zeroizing::new(Vec::with_capacity(o.len()));
        let (nonce, x) = o.split_first_chunk().unwrap();
        let cle = CleAes::new(&hkdf(&*s, "shhgone/v1/groupe/accueil"));
        cle.ouvrir(nonce, b"shhgone/v1/groupe/accueil", x, &mut c)
            .unwrap();
        c
    };
    assert!(!clair.windows(8).any(|x| x == &S_CONV[..8]));
    // Graine neuve : autre adresse, autre jeton ; l'ancienne n'ouvre pas le nouvel accueil.
    let neuf = lien(2);
    assert_ne!(*neuf.secret(), *s);
    assert_ne!(jeton_lien_groupe(&neuf.secret()), jeton_lien_groupe(&s));
    refus(ouvrir_accueil_groupe(&s, &neuf.accueil(NOM).unwrap()));
    // Le serveur, même avec le lien, ne met ni sa clé, ni un autre groupe.
    let cle = hkdf(&*s, "shhgone/v1/groupe/accueil");
    for (i, quoi) in [
        (0, "groupe"),
        (40, "tirage"),
        (32 + 16 + 2 + 15 + 40, "clé"),
    ] {
        let mut c = clair.clone();
        c[i] ^= 1;
        let mut o = Vec::with_capacity(c.len() + 28);
        o.extend_from_slice(&[5; 12]);
        let r = CleAes::new(&cle).sceller(&[5; 12], b"shhgone/v1/groupe/accueil", &c, &mut o);
        r.unwrap();
        let r = ouvrir_accueil_groupe(&s, &o);
        assert_eq!(r.err(), Some(Error::CanalInvalide), "{quoi}");
    }
    refus(ouvrir_accueil_groupe(&s, &[]));
    assert_ne!(graine_lien_groupe().unwrap(), graine_lien_groupe().unwrap());
}

#[test]
fn demander_et_repondre() {
    let (a, lien) = (identite(2), lien(1));
    let accueil = accueil(&lien);
    let jeton = a.jeton_lien(&accueil.id).unwrap();
    assert_eq!(*jeton, *a.jeton_lien(&accueil.id).unwrap());
    let l = empreinte_lecteur(&jeton);
    let (r, entree, v) = (Graine::new([4; 32]), [8; 110], vignette());
    let o = accueil.demander(&a, &l, &r, &entree, Some(&v)).unwrap();
    assert_eq!(o.len(), TAILLE_DEMANDE_GROUPE);
    let d = lien.ouvrir(&l, &o).unwrap();
    assert_eq!(d.ik, *a.certificat().ik());
    assert_eq!(
        (d.entree_signee.as_slice(), d.vignette),
        (&entree[..], Some(v))
    );
    // Rejouée sur une autre ligne, ou abîmée.
    refus(lien.ouvrir(&[1; 32], &o));
    for i in [0, 1_119, 1_120, TAILLE_DEMANDE_GROUPE - 1] {
        let mut x = o.clone();
        x[i] ^= 1;
        refus(lien.ouvrir(&l, &x));
    }
    refus(lien.ouvrir(&l, &o[1..]));
    // Image hors des règles : laissée. Entrée trop longue : rien ne part.
    let o = accueil.demander(&a, &l, &r, &[], Some(b"GIF89a")).unwrap();
    assert_eq!(lien.ouvrir(&l, &o).unwrap().vignette, None);
    let trop = accueil.demander(&a, &l, &r, &[0; 11_000], None);
    assert_eq!(trop.err(), Some(Error::TropGrand));

    let o = sceller_reponse_groupe(&d.reponse, &l, &S_CONV, NOM).unwrap();
    assert_eq!(o.len(), TAILLE_REPONSE_GROUPE);
    let (s, nom) = ouvrir_reponse_groupe(&r, &accueil.id, &l, &o).unwrap();
    assert_eq!((*s.as_bytes(), nom.as_str()), (S_CONV, NOM));
    refus(ouvrir_reponse_groupe(&r, &accueil.id, &[1; 32], &o));
    refus(ouvrir_reponse_groupe(&r, &[1; 32], &l, &o));
    refus(ouvrir_reponse_groupe(
        &Graine::new([5; 32]),
        &accueil.id,
        &l,
        &o,
    ));
    // Un administrateur qui répond avec le secret d'un autre groupe.
    let autre = sceller_reponse_groupe(&r, &l, &[1; 32], NOM).unwrap();
    refus(ouvrir_reponse_groupe(&r, &accueil.id, &l, &autre));
}

/// Vecteurs : ce que donnent une graine et un groupe, puis un exemplaire de chaque bloc scellé, à ouvrir.
#[test]
fn vecteurs_communs() {
    let (a, lien) = (identite(2), lien(1));
    let id = id_groupe(&S_CONV);
    let l = [6; 32];
    let derives = json!({
        "lien": hex(&*lien.secret()),
        "jeton": hex(&jeton_lien_groupe(&lien.secret())),
    });
    if std::env::var_os("SHH_GEN_LIEN_GROUPE").is_some() {
        let r = Graine::new([4; 32]);
        let demande = accueil(&lien).demander(&a, &l, &r, &[8; 110], None);
        let v = json!({
            "about": "Lien d'un groupe : engine/salon/src/lien_groupe.rs, vectors/README.md",
            "groupe": hex(&id), "s_conv": hex(&S_CONV), "nom": NOM,
            "graine": hex(&[1; 32]), "secret_reponse": hex(&[4; 32]), "l": hex(&l),
            "ik": hex(a.certificat().ik()), "entree": hex(&[8; 110]),
            "derives": derives,
            "scelles": {
                "accueil": hex(&lien.accueil(NOM).unwrap()),
                "demande": hex(&demande.unwrap()),
                "reponse": hex(&sceller_reponse_groupe(&r, &l, &S_CONV, NOM).unwrap()),
            },
        });
        let o = serde_json::to_string_pretty(&v).unwrap() + "\n";
        std::fs::write(FICHIER, o).unwrap();
    }
    let v: Value = serde_json::from_str(&std::fs::read_to_string(FICHIER).unwrap()).unwrap();
    let o = |x: &Value| octets(x.as_str().unwrap());
    assert_eq!(v["derives"], derives);
    let s = &v["scelles"];
    let secret: [u8; 16] = o(&v["derives"]["lien"]).try_into().unwrap();
    let ouvert = ouvrir_accueil_groupe(&secret, &o(&s["accueil"])).unwrap();
    assert_eq!(ouvert, accueil(&lien));
    let d = lien.ouvrir(&l, &o(&s["demande"])).unwrap();
    assert_eq!(d.ik.as_slice(), o(&v["ik"]));
    assert_eq!(d.entree_signee, o(&v["entree"]));
    assert_eq!(d.reponse.as_bytes().as_slice(), o(&v["secret_reponse"]));
    let (s_conv, nom) = ouvrir_reponse_groupe(&d.reponse, &id, &l, &o(&s["reponse"])).unwrap();
    assert_eq!((*s_conv.as_bytes(), nom.as_str()), (S_CONV, NOM));
}

fn hex(o: &[u8]) -> String {
    o.iter().map(|b| format!("{b:02x}")).collect()
}

fn octets(s: &str) -> Vec<u8> {
    let l = s.as_bytes().chunks(2);
    l.map(|x| u8::from_str_radix(core::str::from_utf8(x).unwrap(), 16).unwrap())
        .collect()
}
