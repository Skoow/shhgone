//! « C'est bien toi ? » : un cas par façon de se faire passer pour une personne reconnue (D42-190, D42-197).
use p256::ecdsa::{Signature, SigningKey, signature::Signer};
use shhdrop_messagerie::preuve::{Defi, Reconnue, Reponse, Verdict, enonce};

const MOI: [u8; 32] = [1; 32];
const LINA: [u8; 32] = [2; 32];

fn cle(graine: u8) -> SigningKey {
    SigningKey::from_slice(&[graine; 32]).unwrap()
}
fn publique(c: &SigningKey) -> [u8; 65] {
    c.verifying_key()
        .to_sec1_point(false)
        .as_bytes()
        .try_into()
        .unwrap()
}
fn signe(c: &SigningKey, m: &[u8]) -> Vec<u8> {
    let s: Signature = c.sign(m);
    s.to_der().as_bytes().to_vec()
}
fn reconnue() -> Reconnue {
    Reconnue::nouvelle(LINA, publique(&cle(10)), Some(publique(&cle(20)))).unwrap()
}
fn defi() -> Defi {
    Defi::neuf(MOI, reconnue()).unwrap()
}
fn par_visage(d: &Defi, telephone: &SigningKey, visage: &SigningKey) -> Reponse {
    let t = publique(telephone);
    let m = enonce(d.nonce(), &MOI, &LINA, &t, true);
    Reponse {
        telephone: t,
        par_telephone: signe(telephone, &m),
        par_visage: Some(signe(visage, &m)),
    }
}
fn visage_change(d: &Defi, telephone: &SigningKey) -> Reponse {
    let t = publique(telephone);
    let m = enonce(d.nonce(), &MOI, &LINA, &t, false);
    Reponse {
        telephone: t,
        par_telephone: signe(telephone, &m),
        par_visage: None,
    }
}

#[test]
fn son_telephone_et_son_visage_confirment() {
    let d = defi();
    let r = par_visage(&d, &cle(10), &cle(20));
    assert_eq!(d.juger(&r), Verdict::Confirmee);
}

#[test]
fn compte_restaure_sur_un_autre_telephone_avec_un_autre_visage() {
    let d = defi();
    let r = par_visage(&d, &cle(11), &cle(21));
    assert_eq!(d.juger(&r), Verdict::AutreTelephone);
}

#[test]
fn autre_telephone_qui_annonce_la_cle_de_l_ancien() {
    let d = defi();
    let t = publique(&cle(10));
    let m = enonce(d.nonce(), &MOI, &LINA, &t, true);
    let r = Reponse {
        telephone: t,
        par_telephone: signe(&cle(11), &m),
        par_visage: Some(signe(&cle(21), &m)),
    };
    assert_eq!(d.juger(&r), Verdict::AutreTelephone);
}

#[test]
fn visage_ajoute_dit_par_le_telephone() {
    let d = defi();
    let r = visage_change(&d, &cle(10));
    assert_eq!(d.juger(&r), Verdict::VisageChange);
}

#[test]
fn visage_ajoute_cache_par_une_app_modifiee() {
    let d = defi();
    let r = par_visage(&d, &cle(10), &cle(21));
    assert_eq!(d.juger(&r), Verdict::VisageChange);
}

#[test]
fn visage_cree_apres_la_reconnaissance_ne_compte_pas() {
    let sans = Reconnue::nouvelle(LINA, publique(&cle(10)), None).unwrap();
    let d = Defi::neuf(MOI, sans).unwrap();
    let r = par_visage(&d, &cle(10), &cle(20));
    assert_eq!(d.juger(&r), Verdict::VisageChange);
}

#[test]
fn ancienne_reponse_rejouee() {
    let ancien = defi();
    let r = par_visage(&ancien, &cle(10), &cle(20));
    assert_eq!(defi().juger(&r), Verdict::AutreTelephone);
}

#[test]
fn reponse_faite_pour_quelqu_un_d_autre() {
    let d = defi();
    let t = publique(&cle(10));
    let m = enonce(d.nonce(), &[9; 32], &LINA, &t, true);
    let r = Reponse {
        telephone: t,
        par_telephone: signe(&cle(10), &m),
        par_visage: Some(signe(&cle(20), &m)),
    };
    assert_eq!(d.juger(&r), Verdict::AutreTelephone);
}

#[test]
fn a_la_reconnexion_seul_le_meme_telephone_garde_la_coche() {
    let r = reconnue();
    assert!(r.meme_telephone(&LINA, &publique(&cle(10))));
    assert!(
        !r.meme_telephone(&LINA, &publique(&cle(11))),
        "restauré ailleurs"
    );
    assert!(
        !r.meme_telephone(&[3; 32], &publique(&cle(10))),
        "autre compte, même téléphone"
    );
}

#[test]
fn cles_et_signatures_illisibles() {
    assert!(Reconnue::nouvelle(LINA, [0; 65], None).is_none());
    assert!(Reconnue::nouvelle(LINA, publique(&cle(10)), Some([4; 65])).is_none());
    let d = defi();
    let r = Reponse {
        telephone: publique(&cle(10)),
        par_telephone: vec![],
        par_visage: Some(vec![0x30; 200]),
    };
    assert_eq!(d.juger(&r), Verdict::AutreTelephone);
}

#[test]
fn meme_cle_pour_le_telephone_et_le_visage_refusee() {
    assert!(Reconnue::nouvelle(LINA, publique(&cle(10)), Some(publique(&cle(10)))).is_none());
}

/// Les puces d'Apple et d'Android ne normalisent pas `s` : la forme haute doit passer.
#[test]
fn signature_a_s_haut_acceptee() {
    let d = defi();
    let t = publique(&cle(10));
    let m = enonce(d.nonce(), &MOI, &LINA, &t, true);
    let haut = |c: &SigningKey| {
        let s: Signature = c.sign(&m);
        let (r, bas) = (s.r(), s.s());
        let h = Signature::from_scalars(r.to_bytes(), (-*bas).to_bytes()).unwrap();
        [
            s.to_der().as_bytes().to_vec(),
            h.to_der().as_bytes().to_vec(),
        ]
    };
    for (a, b) in haut(&cle(10)).into_iter().zip(haut(&cle(20))) {
        let e = Defi::avec_nonce(MOI, reconnue(), *d.nonce());
        let r = Reponse {
            telephone: t,
            par_telephone: a,
            par_visage: Some(b),
        };
        assert_eq!(e.juger(&r), Verdict::Confirmee);
    }
}

/// Octets signés, figés : les apps iOS et Android signent exactement cet énoncé.
#[test]
fn enonce_fige() {
    let m = enonce(&[7; 32], &MOI, &LINA, &[4; 65], true);
    assert_eq!(m.len(), 24 + 1 + 32 + 32 + 32 + 65);
    assert_eq!(&m[..24], b"shhgone/v1/preuve/visage");
    assert_eq!(m[24], 1);
    assert_eq!((m[25], m[57], m[89], m[121]), (7, 1, 2, 4));
    assert_eq!(enonce(&[7; 32], &MOI, &LINA, &[4; 65], false)[24], 0);
}
