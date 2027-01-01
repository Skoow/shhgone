//! Canal : formats, droits de chacun, et ce que tentent un abonné, un ancien administrateur et le serveur.
//! Vecteurs communs `engine/vectors/canal-v1.json` ; `SHH_GEN_CANAL=1` les refait.
use ed25519_dalek::{Signer, SigningKey};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use shhdrop_core::aes::CleAes;
use shhdrop_core::kdf::hkdf;
use shhdrop_salon::{
    Avis, BLOC, Canal, Chaine, CleCanal, CleIdentite, Cles, DemandeCanal, ETAPES_MAX, Error, Fiche,
    IdentiteCompte, Minuteur, Recollage, Reponse, SecretAdministrateurs, TAILLE_BLOC_AUTEUR,
    TAILLE_CLE_REMISE, TAILLE_COLIS_ABONNE, TAILLE_COLIS_ADMINISTRATEUR, TAILLE_DEMANDE_CANAL,
    TAILLE_FICHE_SCELLEE, TAILLE_PREUVE_CANAL, TAILLE_REPONSES, Total, cle_publication, cles_boite,
    ecrire_totaux, jeton_lien_canal, lire_remise, lire_totaux, ouvrir_accueil, ouvrir_colis_canal,
    ouvrir_publication, ouvrir_reponses, publier, sceller_accueil, sceller_auteur,
    sceller_colis_canal, sceller_reponses, secret_lien_canal, tirer_secret, trames_publication,
};
use zeroize::Zeroizing;

const FICHIER: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../vectors/canal-v1.json");

fn refus<T>(r: Result<T, Error>) {
    assert_eq!(r.err(), Some(Error::CanalInvalide));
}

/// Un compte dans le canal : identité, clé de canal, fiche, aléa de sa clé de remise.
struct Compte {
    cle: CleCanal,
    fiche: Fiche,
    alea: [u8; 32],
}

fn cle(n: u8) -> CleCanal {
    CleCanal::depuis_graine(&[n; 32])
}

fn compte(c: &Canal, n: u8) -> Compte {
    let ik = CleIdentite::depuis_graine(&[n + 100; 32]);
    let nom = format!("membre{n}");
    let fiche = Fiche::nouvelle(c, &ik, &cle(n), [n; 32], &nom).unwrap();
    Compte {
        cle: cle(n),
        fiche,
        alea: [n + 50; 32],
    }
}

fn canal() -> Canal {
    Canal::nouveau(&[9; 32], cle(1).publique())
}

fn secret(rang: u8) -> SecretAdministrateurs {
    SecretAdministrateurs {
        rang,
        a: Zeroizing::new([7; 32]),
    }
}

fn avis(c: &Canal, n: u64, chaine: Chaine) -> Avis {
    Avis {
        n,
        v: 1,
        jour_cle: 20_819,
        cle_due: false,
        minuteur: Minuteur::SeptJours,
        lien: 2,
        fin_lien: 500_000,
        nom: "Club de lecture".into(),
        photo: Some([&b"RIFF1234WEBP"[..], &[3; 7_000]].concat()),
        membres: 3,
        liste: secret(0).empreinte_liste(c, &[]),
        cle_reponse: secret(0).cle_reponse().unwrap(),
        anciens: vec![],
        chaine,
    }
}

/// Clé de lecture du serveur, d'une graine de 32 octets 42.
fn cle_serveur() -> Vec<u8> {
    SecretAdministrateurs {
        rang: 0,
        a: Zeroizing::new([42; 32]),
    }
    .cle_reponse()
    .unwrap()
}

fn bloc(c: &Canal, m: &Compte) -> Vec<u8> {
    let o = sceller_auteur(c, &m.fiche, &cle_serveur()).unwrap();
    assert_eq!(o.len(), TAILLE_BLOC_AUTEUR);
    o
}

fn publie(c: &Canal, m: &Compte, k: &[u8; 32], texte: &[u8]) -> shhdrop_salon::Result<Vec<u8>> {
    publier(c, &m.cle, 4, k, texte, &bloc(c, m))
}

fn remise(c: &Canal, m: &Compte) -> shhdrop_salon::Remise {
    let o = m.cle.remise(c, 1, &m.alea).unwrap();
    assert_eq!(o.len(), TAILLE_CLE_REMISE);
    lire_remise(c, &m.cle.publique(), &o).unwrap()
}

fn cles_abonne(k: u8) -> Cles {
    Cles {
        k: Zeroizing::new([k; 32]),
        a: None,
    }
}

#[test]
fn colis_a_son_destinataire_seulement() {
    let c = canal();
    let (chef, abonne, autre) = (compte(&c, 1), compte(&c, 2), compte(&c, 3));
    let pour = remise(&c, &abonne);
    let suite = Chaine::default();
    let o = sceller_colis_canal(&c, &chef.cle, 4, &pour, &cles_abonne(5)).unwrap();
    assert_eq!(o.len(), TAILLE_COLIS_ABONNE);
    let lu = ouvrir_colis_canal(&c, &suite, 4, &abonne.alea, &o).unwrap();
    assert!(*lu.k == [5; 32] && lu.a.is_none());
    // Autre destinataire, autre numéro, autre canal.
    refus(ouvrir_colis_canal(&c, &suite, 4, &autre.alea, &o));
    refus(ouvrir_colis_canal(&c, &suite, 5, &abonne.alea, &o));
    let ailleurs = Canal::nouveau(&[8; 32], cle(1).publique());
    refus(ouvrir_colis_canal(&ailleurs, &suite, 4, &abonne.alea, &o));
    // Un abonné ne distribue pas de clé.
    let faux = sceller_colis_canal(&c, &autre.cle, 4, &pour, &cles_abonne(6)).unwrap();
    refus(ouvrir_colis_canal(&c, &suite, 4, &abonne.alea, &faux));
    for i in [
        0,
        1_119,
        1_120,
        1_170,
        o.len() - 97,
        o.len() - 65,
        o.len() - 1,
    ] {
        let mut x = o.clone();
        x[i] ^= 1;
        refus(ouvrir_colis_canal(&c, &suite, 4, &abonne.alea, &x));
    }
    refus(ouvrir_colis_canal(&c, &suite, 4, &abonne.alea, &o[1..]));
    let a = Cles {
        k: Zeroizing::new([5; 32]),
        a: Some(secret(3)),
    };
    let o = sceller_colis_canal(&c, &chef.cle, 4, &pour, &a).unwrap();
    assert_eq!(o.len(), TAILLE_COLIS_ADMINISTRATEUR);
    let lu = ouvrir_colis_canal(&c, &suite, 4, &abonne.alea, &o).unwrap();
    assert!(lu.a == Some(secret(3)));
}

/// Le serveur met sa clé à la place de celle d'un abonné, ou remet à l'un celle d'un autre.
#[test]
fn cle_de_remise_signee_par_le_membre() {
    let c = canal();
    let (a, b) = (compte(&c, 2), compte(&c, 3));
    let o = a.cle.remise(&c, 7, &a.alea).unwrap();
    assert_eq!(lire_remise(&c, &a.cle.publique(), &o).unwrap().numero, 7);
    refus(lire_remise(&c, &b.cle.publique(), &o));
    let neuf = b.cle.remise(&c, 7, &b.alea).unwrap();
    let melange = [&neuf[..1_216], &o[1_216..]].concat();
    refus(lire_remise(&c, &a.cle.publique(), &melange));
    let mut x = o.clone();
    x[1_219] ^= 1;
    refus(lire_remise(&c, &a.cle.publique(), &x));
}

#[test]
fn publication_d_un_administrateur_seulement() {
    let c = canal();
    let (chef, abonne) = (compte(&c, 1), compte(&c, 2));
    let (suite, k) = (Chaine::default(), [5; 32]);
    let o = publie(&c, &chef, &k, b"bonjour").unwrap();
    assert_eq!(cle_publication(&o).unwrap(), 4);
    let p = ouvrir_publication(&c, &suite, &k, &o).unwrap();
    assert_eq!(
        (&p.texte[..], p.auteur),
        (&b"bonjour"[..], chef.cle.publique())
    );
    // Un abonné a la clé : il chiffre, mais ne peut pas signer pour un administrateur.
    let faux = publie(&c, &abonne, &k, b"bonjour").unwrap();
    refus(ouvrir_publication(&c, &suite, &k, &faux));
    refus(ouvrir_publication(&c, &suite, &[6; 32], &o));
    for i in 0..o.len() {
        let mut x = o.clone();
        x[i] ^= 1;
        refus(ouvrir_publication(&c, &suite, &k, &x));
    }
    (0..o.len()).for_each(|n| refus(ouvrir_publication(&c, &suite, &k, &o[..n])));
}

/// La preuve se vérifie avec ce qu'elle porte ; le serveur la relit dans `server/internal/annuaire`.
#[test]
fn preuve_sans_le_texte_ni_le_nom() {
    let c = canal();
    let chef = compte(&c, 1);
    let o = publie(&c, &chef, &[5; 32], b"insulte").unwrap();
    let p = ouvrir_publication(&c, &Chaine::default(), &[5; 32], &o).unwrap();
    let preuve = p.preuve(&c).unwrap();
    assert_eq!(preuve.len(), TAILLE_PREUVE_CANAL);
    for x in [
        &b"insulte"[..],
        &chef.fiche.ik,
        chef.fiche.pseudo.as_bytes(),
    ] {
        assert!(!preuve.windows(x.len()).any(|w| w == x));
    }
    let t = publier(&c, &chef.cle, 4, &[5; 32], &ecrire_totaux(7, &[]), &[]).unwrap();
    let t = ouvrir_publication(&c, &Chaine::default(), &[5; 32], &t).unwrap();
    refus(t.preuve(&c));
}

/// Une app modifiée qui ne dit pas qui publie, ou qui reprend le bloc d'un autre message.
#[test]
fn message_sans_bloc_refuse() {
    let (c, k) = (canal(), [5; 32]);
    let chef = compte(&c, 1);
    refus(publier(&c, &chef.cle, 4, &k, b"bonjour", &[]));
    refus(publier(&c, &chef.cle, 4, &k, b"bonjour", &[1; 1_231]));
    refus(publier(
        &c,
        &chef.cle,
        4,
        &k,
        &ecrire_totaux(7, &[]),
        &bloc(&c, &chef),
    ));
}

/// Tout ce qu'un abonné reçoit et sait ouvrir : ni identité, ni certificat, ni pseudo d'un administrateur.
#[test]
fn un_abonne_ne_trouve_aucun_administrateur() {
    let (c, k) = (canal(), [5; 32]);
    let [a, b, abonne] = [1, 2, 3].map(|n| compte(&c, n));
    let mut suite = Chaine::default();
    suite
        .ajouter(&c, &a.cle, b.cle.publique(), true, 1)
        .unwrap();
    let un = avis(&c, 2, suite.clone());
    let clair = |cle: &[u8], etiquette: &str, ad: &[u8], o: &[u8]| {
        let cle = hkdf::<32>(cle, etiquette);
        let (nonce, x) = o.split_first_chunk().unwrap();
        let mut clair = Zeroizing::new(Vec::with_capacity(x.len()));
        CleAes::new(&cle).ouvrir(nonce, ad, x, &mut clair).unwrap();
        clair
    };
    let o = un.sceller(&c, &b.cle).unwrap();
    let e = "shhgone/v1/canal/avis";
    let avis = clair(c.secret(), e, e.as_bytes(), &o);
    let o = sceller_accueil(&c, &b.cle, &[3; 16], &un).unwrap();
    let e = "shhgone/v1/canal/accueil";
    let lien = secret_lien_canal(&c, &[3; 16]);
    let accueil = clair(&*lien, e, e.as_bytes(), &o);
    let o = publie(&c, &b, &k, b"bonjour").unwrap();
    let ad = [&b"SHK1"[..], c.id(), &4u64.to_be_bytes()].concat();
    let publication = clair(&k, "shhgone/v1/canal/publication", &ad, &o[12..]);
    let colis = sceller_colis_canal(&c, &a.cle, 4, &remise(&c, &abonne), &cles_abonne(5)).unwrap();
    for recu in [&*avis, &*accueil, &*publication, &colis] {
        for m in [&a, &b] {
            let f = &m.fiche;
            for x in [&f.ik[..], &f.cert, &f.l, f.pseudo.as_bytes()] {
                assert!(!recu.windows(x.len()).any(|w| w == x));
            }
        }
    }
}

#[test]
fn suite_des_administrateurs() {
    let c = canal();
    let [a, b, d] = [1, 2, 3].map(|n| compte(&c, n));
    let [pa, pb, pd] = [&a, &b, &d].map(|m| m.cle.publique());
    let mut s = Chaine::default();
    // Un abonné ne nomme pas, pas même lui ; le dernier ne part pas ; personne n'est nommé deux fois.
    refus(s.ajouter(&c, &b.cle, pb, true, 1));
    refus(s.ajouter(&c, &a.cle, pa, false, 1));
    refus(s.ajouter(&c, &a.cle, pa, true, 1));
    s.ajouter(&c, &a.cle, pb, true, 2).unwrap();
    s.ajouter(&c, &b.cle, pd, true, 3).unwrap();
    // Le fondateur est retiré par celui qu'il a nommé.
    s.ajouter(&c, &b.cle, pa, false, 5).unwrap();
    assert_eq!(s.administrateurs(&c).unwrap(), [pb, pd]);
    refus(s.ajouter(&c, &a.cle, pb, false, 6));
    // Ses publications d'avant valent encore ; aucune sous la clé faite sans lui.
    assert!(s.administrait(&c, &pa, 4) && !s.administrait(&c, &pa, 5));
    assert!(!s.administrait(&c, &pb, 1) && s.administrait(&c, &pb, 2));
    // D'un autre canal : rien ne vaut.
    let ailleurs = Canal::nouveau(&[8; 32], pa);
    refus(s.administrateurs(&ailleurs));
    while s.ajouter(&c, &b.cle, pa, true, 6).is_ok() {
        if s.ajouter(&c, &b.cle, pa, false, 7).is_err() {
            break;
        }
    }
    refus(s.ajouter(&c, &d.cle, pa, false, 7));
    assert_eq!(ETAPES_MAX, 64);
}

#[test]
fn avis_signe_numerote_et_de_la_meme_suite() {
    let c = canal();
    let [a, b, d] = [1, 2, 3].map(|n| compte(&c, n));
    let un = avis(&c, 1, Chaine::default());
    let o = un.sceller(&c, &a.cle).unwrap();
    assert_eq!(o.len() % BLOC, 0);
    let lu = Avis::ouvrir(&c, &o, None).unwrap();
    assert!(lu == un);
    assert!(Avis::ouvrir(&c, &o, Some(&lu)).unwrap() == un);
    // Un abonné connaît le secret du canal : il ne signe pas un avis pour autant.
    refus(Avis::ouvrir(&c, &un.sceller(&c, &b.cle).unwrap(), None));
    // Même numéro, autre contenu.
    let mut double = un.clone();
    double.membres = 900;
    let double = double.sceller(&c, &a.cle).unwrap();
    refus(Avis::ouvrir(&c, &double, Some(&lu)));

    let mut s = Chaine::default();
    s.ajouter(&c, &a.cle, b.cle.publique(), true, 1).unwrap();
    let deux = avis(&c, 2, s.clone());
    let deux_o = deux.sceller(&c, &b.cle).unwrap();
    let deux = Avis::ouvrir(&c, &deux_o, Some(&lu)).unwrap();
    // Retour en arrière.
    refus(Avis::ouvrir(&c, &o, Some(&deux)));
    // Le fondateur est retiré, puis tente une autre suite avec l'aide du serveur.
    let mut t = s.clone();
    t.ajouter(&c, &b.cle, a.cle.publique(), false, 2).unwrap();
    let mut trois = avis(&c, 3, t);
    trois.v = 2;
    let trois = Avis::ouvrir(&c, &trois.sceller(&c, &b.cle).unwrap(), Some(&deux)).unwrap();
    let mut u = s.clone();
    u.ajouter(&c, &a.cle, d.cle.publique(), true, 9).unwrap();
    let mut faux = avis(&c, 9, u);
    faux.v = 9;
    refus(Avis::ouvrir(
        &c,
        &faux.sceller(&c, &a.cle).unwrap(),
        Some(&trois),
    ));
    let mut meme = trois.clone();
    meme.n = 4;
    refus(Avis::ouvrir(
        &c,
        &meme.sceller(&c, &a.cle).unwrap(),
        Some(&trois),
    ));
}

#[test]
fn liste_que_le_serveur_ne_change_pas() {
    let c = canal();
    let l: Vec<_> = (1..=4).map(|n| compte(&c, n).fiche).collect();
    let a = secret(0);
    let e = a.empreinte_liste(&c, &l);
    let envers: Vec<_> = l.iter().rev().cloned().collect();
    assert_eq!(a.empreinte_liste(&c, &envers), e);
    assert_ne!(a.empreinte_liste(&c, &l[1..]), e);
    let plus = [&l[..], &[compte(&c, 5).fiche]].concat();
    assert_ne!(a.empreinte_liste(&c, &plus), e);

    let o = l[0].sceller(&c, &a).unwrap();
    assert_eq!(o.len(), TAILLE_FICHE_SCELLEE);
    assert_eq!(Fiche::ouvrir(&c, &a, &[], &l[0].l, &o).unwrap(), l[0]);
    // La fiche d'un autre à cette ligne.
    refus(Fiche::ouvrir(&c, &a, &[], &l[1].l, &o));
    // Après deux retraits d'administrateurs : lisible avec le secret neuf, pas l'inverse.
    let (b, w0) = a.suivant(&c).unwrap();
    let (d, w1) = b.suivant(&c).unwrap();
    assert_eq!(Fiche::ouvrir(&c, &d, &[w0, w1], &l[0].l, &o).unwrap(), l[0]);
    let neuve = l[0].sceller(&c, &d).unwrap();
    refus(Fiche::ouvrir(&c, &a, &[w0, w1], &l[0].l, &neuve));
    refus(Fiche::ouvrir(&c, &d, &[w1, w0], &l[0].l, &o));
}

#[test]
fn demande_d_entree() {
    let c = canal();
    let (m, autre) = (compte(&c, 2), compte(&c, 3));
    let d = DemandeCanal {
        fiche: m.fiche.clone(),
        remise: m.cle.remise(&c, 1, &m.alea).unwrap(),
        entree_signee: vec![4; 165],
        vignette: Some([&[0xFF, 0xD8, 0xFF][..], &[1; 7_497]].concat()),
    };
    let a = secret(0);
    let o = d.sceller(&c, &a.cle_reponse().unwrap()).unwrap();
    assert_eq!(o.len(), TAILLE_DEMANDE_CANAL);
    assert_eq!(DemandeCanal::ouvrir(&c, &a, &m.fiche.l, &o).unwrap(), d);
    // Une autre ligne que la sienne, un autre secret.
    refus(DemandeCanal::ouvrir(&c, &a, &autre.fiche.l, &o));
    let (b, _) = a.suivant(&c).unwrap();
    refus(DemandeCanal::ouvrir(&c, &b, &m.fiche.l, &o));
    // L'identité d'un autre, sans sa signature.
    let mut vole = d.clone();
    vole.fiche.ik = autre.fiche.ik;
    let o = vole.sceller(&c, &a.cle_reponse().unwrap()).unwrap();
    refus(DemandeCanal::ouvrir(&c, &a, &m.fiche.l, &o));
}

#[test]
fn reponses_signees_et_bornees() {
    let c = canal();
    let (m, autre) = (compte(&c, 2), compte(&c, 3));
    let (a, pk) = (secret(0), secret(0).cle_reponse().unwrap());
    let r = |n: u8| Reponse {
        cible: [n; 16],
        emojis: vec!["👍".into()],
        choix: vec![0, 2],
    };
    let l: Vec<_> = (0..60).map(r).collect();
    let o = sceller_reponses(&c, &m.cle, &m.fiche.l, &pk, 8, &l).unwrap();
    assert_eq!(o.len(), TAILLE_REPONSES);
    assert_eq!(ouvrir_reponses(&c, &a, &m.fiche, &o).unwrap(), (8, l));
    // Posées par le serveur à la ligne d'un autre.
    refus(ouvrir_reponses(&c, &a, &autre.fiche, &o));
    // Deux fois la même publication, deux fois la même réaction, pas une réaction, choix en désordre.
    let scelle = |l: &[Reponse]| sceller_reponses(&c, &m.cle, &m.fiche.l, &pk, 9, l);
    refus(scelle(&[r(1), r(1)]));
    for (emojis, choix) in [
        (vec!["👍", "👍"], vec![]),
        (vec!["a"], vec![]),
        (vec![], vec![1, 1]),
        (vec![], vec![6]),
    ] {
        refus(scelle(&[Reponse {
            cible: [1; 16],
            emojis: emojis.into_iter().map(String::from).collect(),
            choix,
        }]));
    }
    let trop: Vec<_> = (0..200).map(r).collect();
    assert_eq!(scelle(&trop).err(), Some(Error::TropGrand));
}

#[test]
fn lien_bon_quand_les_administrateurs_changent() {
    let c = canal();
    let [a, b] = [1, 2].map(|n| compte(&c, n));
    let t = [3; 16];
    let s = secret_lien_canal(&c, &t);
    let mut av = avis(&c, 1, Chaine::default());
    let x = ouvrir_accueil(&s, &sceller_accueil(&c, &a.cle, &t, &av).unwrap()).unwrap();
    assert!(x.canal.id() == c.id() && x.nom == "Club de lecture");
    av.chaine
        .ajouter(&c, &a.cle, b.cle.publique(), true, 1)
        .unwrap();
    av.chaine
        .ajouter(&c, &b.cle, a.cle.publique(), false, 2)
        .unwrap();
    let o = sceller_accueil(&c, &b.cle, &t, &av).unwrap();
    assert!(ouvrir_accueil(&s, &o).is_ok());
    // Ancien administrateur, abonné, autre lien.
    refus(ouvrir_accueil(
        &s,
        &sceller_accueil(&c, &a.cle, &t, &av).unwrap(),
    ));
    refus(ouvrir_accueil(&[1; 16], &o));
    // Un autre canal derrière le même lien : il ne l'ouvre pas.
    let faux = Canal::nouveau(&[8; 32], a.cle.publique());
    let o = sceller_accueil(&faux, &a.cle, &t, &avis(&faux, 1, Chaine::default())).unwrap();
    refus(ouvrir_accueil(&s, &o));
}

#[test]
fn trames_recollees() {
    let c = canal();
    let b = cles_boite(c.secret());
    for n in [10, 3_000, 9_000] {
        let o = publie(&c, &compte(&c, 1), &[5; 32], &vec![b'a'; n]).unwrap();
        let t = trames_publication(&b, Minuteur::UnJour, &o).unwrap();
        let mut r = Recollage::default();
        let recu: Vec<_> = (1..).zip(&t).map(|(i, t)| r.recevoir(&b, i, t)).collect();
        assert_eq!(recu.last().unwrap().as_deref(), Some(&o[..]));
        assert!(recu[..t.len() - 1].iter().all(Option::is_none));
    }
}

/// Deux canaux d'un même compte n'ont rien en commun.
#[test]
fn rien_de_commun_entre_deux_canaux() {
    let id = IdentiteCompte::nouvelle(&CleIdentite::depuis_graine(&[1; 32]), 20_819).unwrap();
    let (s, t) = (tirer_secret().unwrap(), tirer_secret().unwrap());
    let p = |s| id.cle_canal(s).unwrap().publique();
    assert_eq!(p(&s), p(&s));
    assert_ne!(p(&s), p(&t));
}

fn hex(o: &[u8]) -> String {
    o.iter().map(|x| format!("{x:02x}")).collect()
}

fn octets(v: &Value) -> Vec<u8> {
    let s = v.as_str().unwrap();
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}

/// Ce qui ne dépend d'aucun tirage que celui du bloc de l'auteur, récrit à part.
fn attendu(bloc: &[u8]) -> Value {
    let (fondateur, ik) = (
        SigningKey::from_bytes(&[1; 32]),
        SigningKey::from_bytes(&[101; 32]),
    );
    let pk = fondateur.verifying_key().to_bytes();
    let sha = |l: &[&[u8]]| -> [u8; 32] { Sha256::digest(l.concat()).into() };
    let id = sha(&[b"shhgone/v1/canal/id", &[9; 32], &pk]);
    let cert = ik
        .sign(&[&b"shhgone/v1/canal/certificat"[..], &id, &pk].concat())
        .to_bytes();
    let (v, h) = (4u64.to_be_bytes(), sha(&[b"bonjour"]));
    let sig = fondateur
        .sign(&[&b"shhgone/v1/canal/publie"[..], &id, &v, &h, &sha(&[bloc])].concat())
        .to_bytes();
    let preuve = [&id[..], &pk, &v, &h, &sig, bloc].concat();
    json!({
        "secret": hex(&[9; 32]),
        "graine_fondateur": hex(&[1; 32]),
        "graine_identite": hex(&[101; 32]),
        "fondateur": hex(&pk),
        "ik": hex(&ik.verifying_key().to_bytes()),
        "id": hex(&id),
        "certificat": hex(&cert),
        "graine_serveur": hex(&*hkdf::<32>(&[42; 32], "shhgone/v1/canal/reponse")),
        "bloc": hex(bloc),
        "v": 4,
        "texte": "bonjour",
        "signature": hex(&sig),
        "preuve": hex(&preuve),
        "tirage_lien": hex(&[3; 16]),
        "tirage_lien_2": hex(&secret(0).tirage_lien(2)),
        "totaux": hex(&ecrire_totaux(7, &totaux())),
        "secret_lien": hex(&sha(&[b"shhgone/v1/canal/lien", &[9; 32], &pk, &[3; 16]])[..16]),
    })
}

#[test]
fn vecteurs_canal() {
    let c = canal();
    let (chef, m) = (compte(&c, 1), compte(&c, 2));
    let a = secret(0);
    if std::env::var("SHH_GEN_CANAL").is_ok() {
        let av = avis(&c, 1, Chaine::default());
        let o = m.cle.remise(&c, 1, &m.alea).unwrap();
        let colis = sceller_colis_canal(&c, &chef.cle, 4, &remise(&c, &m), &cles_abonne(5));
        let demande = DemandeCanal {
            fiche: m.fiche.clone(),
            remise: o.clone(),
            entree_signee: vec![4; 165],
            vignette: None,
        };
        let r = [Reponse {
            cible: [1; 16],
            emojis: vec!["👍".into()],
            choix: vec![1],
        }];
        let reponses =
            sceller_reponses(&c, &m.cle, &m.fiche.l, &a.cle_reponse().unwrap(), 2, &r).unwrap();
        let bloc = bloc(&c, &chef);
        let mut v = attendu(&bloc);
        v["scelles"] = json!({
            "k": hex(&[5; 32]),
            "a": hex(&[7; 32]),
            "graine_membre": hex(&[2; 32]),
            "alea_remise": hex(&m.alea),
            "remise": hex(&o),
            "colis": hex(&colis.unwrap()),
            "publication": hex(&publier(&c, &chef.cle, 4, &[5; 32], b"bonjour", &bloc).unwrap()),
            "avis": hex(&av.sceller(&c, &chef.cle).unwrap()),
            "accueil": hex(&sceller_accueil(&c, &chef.cle, &[3; 16], &av).unwrap()),
            "fiche": hex(&m.fiche.sceller(&c, &a).unwrap()),
            "reponses": hex(&reponses),
            "demande": hex(&demande.sceller(&c, &a.cle_reponse().unwrap()).unwrap()),
            "jeton_lien": hex(&jeton_lien_canal(&secret_lien_canal(&c, &[3; 16]))),
            "liste": hex(&a.empreinte_liste(&c, &[chef.fiche.clone(), m.fiche.clone()])),
        });
        std::fs::write(FICHIER, serde_json::to_string_pretty(&v).unwrap() + "\n").unwrap();
    }
    let garde = std::fs::read_to_string(FICHIER).expect("SHH_GEN_CANAL=1");
    let mut garde: Value = serde_json::from_str(&garde).unwrap();
    let s = garde.as_object_mut().unwrap().remove("scelles").unwrap();
    assert_eq!(garde, attendu(&octets(&garde["bloc"])));

    assert_eq!(hex(c.id()), garde["id"]);
    assert_eq!(hex(&chef.fiche.cert), garde["certificat"]);
    assert_eq!(hex(&*secret_lien_canal(&c, &[3; 16])), garde["secret_lien"]);
    let suite = Chaine::default();
    let p = ouvrir_publication(&c, &suite, &[5; 32], &octets(&s["publication"])).unwrap();
    assert_eq!(hex(&p.preuve(&c).unwrap()), garde["preuve"]);
    assert_eq!(hex(&m.cle.remise(&c, 1, &m.alea).unwrap()), s["remise"]);
    let k = ouvrir_colis_canal(&c, &suite, 4, &m.alea, &octets(&s["colis"])).unwrap();
    assert_eq!(*k.k, [5; 32]);
    let av = Avis::ouvrir(&c, &octets(&s["avis"]), None).unwrap();
    assert!(av == avis(&c, 1, Chaine::default()));
    let lien = octets(&garde["secret_lien"]).try_into().unwrap();
    assert!(ouvrir_accueil(&lien, &octets(&s["accueil"])).is_ok());
    assert_eq!(hex(&jeton_lien_canal(&lien)), s["jeton_lien"]);
    let d = DemandeCanal::ouvrir(&c, &a, &m.fiche.l, &octets(&s["demande"])).unwrap();
    assert_eq!(d.fiche, m.fiche);
    let f = Fiche::ouvrir(&c, &a, &[], &m.fiche.l, &octets(&s["fiche"])).unwrap();
    assert_eq!(f, m.fiche);
    assert_eq!(
        ouvrir_reponses(&c, &a, &f, &octets(&s["reponses"]))
            .unwrap()
            .0,
        2
    );
    let l = a.empreinte_liste(&c, &[chef.fiche, m.fiche]);
    assert_eq!(hex(&l), s["liste"]);
}

fn totaux() -> Vec<Total> {
    vec![
        Total {
            cible: [1; 16],
            emojis: vec![("👍".into(), 999), ("🎉".into(), 1)],
            choix: vec![0, 300],
        },
        Total::default(),
    ]
}

#[test]
fn totaux_des_reponses() {
    let o = ecrire_totaux(7, &totaux());
    assert_eq!(lire_totaux(&o).unwrap(), Some((7, totaux())));
    assert_eq!(lire_totaux(b"{\"v\":1}").unwrap(), None);
    for n in 13..o.len() - 18 {
        refus(lire_totaux(&o[..n]));
    }
    let faux = Total {
        emojis: vec![("insulte".into(), 1)],
        ..Total::default()
    };
    refus(lire_totaux(&ecrire_totaux(7, &[faux])));
}

/// Octets au hasard, ou un message vrai abîmé : jamais de panique.
#[test]
fn octets_hostiles() {
    let c = canal();
    let chef = compte(&c, 1);
    let av = avis(&c, 1, Chaine::default());
    let vrai = av.sceller(&c, &chef.cle).unwrap();
    let mut x = 0x9E37_79B9_u32;
    let mut des = || {
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        x
    };
    for _ in 0..500 {
        let n = des() as usize % 11_000;
        let o: Vec<u8> = (0..n).map(|_| des() as u8).collect();
        let _ = Avis::ouvrir(&c, &o, None);
        let _ = ouvrir_accueil(&[1; 16], &o);
        let _ = ouvrir_publication(&c, &av.chaine, &[5; 32], &o);
        let _ = ouvrir_colis_canal(&c, &av.chaine, 1, &[1; 32], &o);
        let _ = lire_remise(&c, &chef.cle.publique(), &o);
        let _ = Fiche::ouvrir(&c, &secret(0), &[], &[1; 32], &o);
        let mut abime = vrai.clone();
        let i = des() as usize % abime.len();
        abime[i] ^= 1;
        refus(Avis::ouvrir(&c, &abime, None));
    }
}
