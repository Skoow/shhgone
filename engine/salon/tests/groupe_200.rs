//! Groupe de 200 membres, arbre plein (chacun a fait un Commit) : Welcome, Commits et point de
//! reprise passent par les formats de la boîte, avec des retraits et des retours. Avant les
//! morceaux de point et les 255 morceaux de trame, un groupe s'arrêtait à 64 Ko : 46 membres, ou
//! environ 24 une fois que chacun avait écrit.
use openmls::prelude::tls_codec::Deserialize as _;
use openmls::prelude::*;
use openmls_basic_credential::SignatureKeyPair;
use shhdrop_salon::{
    CleIdentite, ClesBoite, DONNEES_MORCEAU, Fournisseur, MAX_MORCEAUX_POINT, MAX_MORCEAUX4,
    TAILLE_POINT, certifier, cles_boite, ouvrir_point_groupe, sceller_controle4,
    sceller_point_groupe,
};

const SUITE: Ciphersuite = Ciphersuite::MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519;
const MEMBRES: u32 = 200;

struct Membre {
    f: Fournisseur,
    s: SignatureKeyPair,
    c: CredentialWithKey,
}

fn capacites() -> Capabilities {
    let basique = [CredentialType::Basic];
    Capabilities::new(None, Some(&[SUITE]), Some(&[]), None, Some(&basique))
}

/// Feuille de la taille réelle : certificat d'appareil de 132 octets.
fn membre(n: u32) -> Membre {
    let f = Fournisseur::default();
    let s = SignatureKeyPair::new(SUITE.signature_algorithm()).unwrap();
    s.store(f.storage()).unwrap();
    let mut graine = [0u8; 32];
    graine[..4].copy_from_slice(&n.to_be_bytes());
    let cle = CleIdentite::depuis_graine(&graine);
    let cert = certifier(&cle, s.public().try_into().unwrap(), 20_436).octets();
    let c = CredentialWithKey {
        credential: BasicCredential::new(cert.to_vec()).into(),
        signature_key: s.public().into(),
    };
    Membre { f, s, c }
}

fn octets(m: &impl tls_codec::Serialize) -> Vec<u8> {
    m.tls_serialize_detached().unwrap()
}

/// Passe par les trames : au plus `MAX_MORCEAUX4`.
fn trames(c: &ClesBoite, mls: &[u8]) {
    let t = sceller_controle4(c, mls).unwrap();
    assert!(t.len() <= MAX_MORCEAUX4);
    assert!(t.len() * DONNEES_MORCEAU >= mls.len().min(DONNEES_MORCEAU));
}

/// Point posé puis relu ; rend sa taille.
fn point(c: &ClesBoite, g: &MlsGroup, m: &Membre) -> (Vec<u8>, usize) {
    let gi = octets(&g.export_group_info(m.f.crypto(), &m.s, true).unwrap());
    let l = sceller_point_groupe(c, g.epoch().as_u64(), &gi).unwrap();
    assert!(l.len() <= MAX_MORCEAUX_POINT && l.iter().all(|p| p.len() == TAILLE_POINT));
    let (e, lu) = ouvrir_point_groupe(c, &l).unwrap();
    assert_eq!((e, lu.as_slice()), (g.epoch().as_u64(), gi.as_slice()));
    (gi, l.len())
}

fn entrer(welcome: &[u8], m: &Membre) -> MlsGroup {
    let MlsMessageBodyIn::Welcome(w) = MlsMessageIn::tls_deserialize_exact(welcome)
        .unwrap()
        .extract()
    else {
        panic!("Welcome attendu")
    };
    let c = MlsGroupJoinConfig::builder()
        .use_ratchet_tree_extension(true)
        .wire_format_policy(PURE_CIPHERTEXT_WIRE_FORMAT_POLICY)
        .build();
    StagedWelcome::new_from_welcome(&m.f, &c, w, None)
        .unwrap()
        .into_group(&m.f)
        .unwrap()
}

/// `a` ajoute `n` ; le nouveau venu devient l'auteur suivant : l'arbre se remplit.
fn ajouter(c: &ClesBoite, a: Membre, mut g: MlsGroup, n: u32) -> (Membre, MlsGroup) {
    let m = membre(n);
    let kp = KeyPackage::builder()
        .leaf_node_capabilities(capacites())
        .build(SUITE, &m.f, &m.s, m.c.clone())
        .unwrap();
    let (commit, welcome, _) = g
        .add_members(&a.f, &a.s, &[kp.key_package().clone()])
        .unwrap();
    g.merge_pending_commit(&a.f).unwrap();
    if n % 50 == 49 {
        trames(c, &octets(&commit));
        trames(c, &octets(&welcome));
    }
    let g = entrer(&octets(&welcome), &m);
    (m, g)
}

#[test]
fn deux_cents_membres_retraits_et_retours() {
    let c = cles_boite(&[7; 32]);
    let mut a = membre(0);
    let config = MlsGroupCreateConfig::builder()
        .ciphersuite(SUITE)
        .capabilities(capacites())
        .use_ratchet_tree_extension(true)
        .wire_format_policy(PURE_CIPHERTEXT_WIRE_FORMAT_POLICY)
        .build();
    let mut g = MlsGroup::new(&a.f, &a.s, &config, a.c.clone()).unwrap();
    for n in 1..MEMBRES {
        (a, g) = ajouter(&c, a, g, n);
    }
    assert_eq!(g.members().count(), 200);
    let (gi, n) = point(&c, &g, &a);
    assert!(n > 8, "arbre plein attendu : {} octets", gi.len());

    // La moitié part : les nœuds vidés font le plus gros Commit suivant.
    let nous = g.own_leaf_index();
    let partis: Vec<_> = g
        .members()
        .map(|m| m.index)
        .filter(|i| *i != nous && i.u32() % 2 == 1)
        .collect();
    let (commit, _, _) = g.remove_members(&a.f, &a.s, &partis).unwrap();
    g.merge_pending_commit(&a.f).unwrap();
    trames(&c, &octets(&commit));
    point(&c, &g, &a);

    // Puis revient, jusqu'à 200.
    for n in 0..partis.len() as u32 {
        (a, g) = ajouter(&c, a, g, MEMBRES + n);
    }
    assert_eq!(g.members().count(), 200);
    point(&c, &g, &a);
}

#[test]
fn point_en_morceaux() {
    let c = cles_boite(&[7; 32]);
    let gi: Vec<u8> = (0..200_000u32).map(|i| i as u8).collect();
    let l = sceller_point_groupe(&c, 9, &gi).unwrap();
    assert_eq!(l.len(), 4);
    assert!(
        l.iter()
            .all(|p| &p[..4] == b"SHP2" && p[4..12] == 9u64.to_be_bytes())
    );
    // Petit groupe : le point d'une conversation à deux, inchangé.
    assert_eq!(&sceller_point_groupe(&c, 9, b"x").unwrap()[0][..4], b"SHP1");
    // Morceau manquant, déplacé, d'une autre époque, d'une autre boîte ou abîmé : refusé.
    assert!(ouvrir_point_groupe(&c, &l[..3]).is_err());
    let echange = [l[1].clone(), l[0].clone(), l[2].clone(), l[3].clone()];
    assert!(ouvrir_point_groupe(&c, &echange).is_err());
    let autre = sceller_point_groupe(&c, 10, &gi).unwrap();
    let melange = [l[0].clone(), autre[1].clone(), l[2].clone(), l[3].clone()];
    assert!(ouvrir_point_groupe(&c, &melange).is_err());
    assert!(ouvrir_point_groupe(&cles_boite(&[8; 32]), &l).is_err());
    let mut x = l.clone();
    x[2][500] ^= 1;
    assert!(ouvrir_point_groupe(&c, &x).is_err());
    assert!(ouvrir_point_groupe(&c, &[]).is_err());
    assert!(sceller_point_groupe(&c, 9, &vec![0; 1 << 20]).is_err());
}
