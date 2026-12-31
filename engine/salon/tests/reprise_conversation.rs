//! État exporté d'une conversation et d'une identité, point de reprise `SHP1` et retour par
//! commit externe (plan de l'étape 2, tâche 4).
use openmls::prelude::tls_codec::{Deserialize as _, Serialize as _};
use openmls::prelude::*;
use openmls_basic_credential::SignatureKeyPair;
use shhdrop_salon::{
    CleIdentite, Conversation, EN_TETE4_CONTROLE, EnTete4, Error, Fournisseur, IdentiteCompte,
    MAX_CHARGE, Minuteur, Recu, TAILLE_POINT, certifier, creer_conversation, key_package_compte,
    key_package_compte_ordinaire, ouvrir_point, rejoindre_conversation, revenir, sceller_controle4,
    sceller_point,
};

use std::collections::BTreeSet;

const JOUR: u32 = 20_436;
const SUITE: Ciphersuite = Ciphersuite::MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519;

const DE_NOUS: Recu = Recu::Commit {
    de_nous: true,
    notre_abandonne: false,
    externe: false,
};
const DE_L_AUTRE: Recu = Recu::Commit {
    de_nous: false,
    notre_abandonne: false,
    externe: false,
};
/// Écho de notre retour, et retour de l'autre (commit externe).
const RETOUR_DE_NOUS: Recu = Recu::Commit {
    de_nous: true,
    notre_abandonne: false,
    externe: true,
};
const RETOUR_DE_L_AUTRE: Recu = Recu::Commit {
    de_nous: false,
    notre_abandonne: false,
    externe: true,
};

fn cle(n: u8) -> CleIdentite {
    CleIdentite::depuis_graine(&[n; 32])
}

fn identite(n: u8) -> IdentiteCompte {
    IdentiteCompte::nouvelle(&cle(n), JOUR).unwrap()
}

fn msg(m: &[u8]) -> Recu {
    Recu::Message {
        donnees: zeroize::Zeroizing::new(m.to_vec()),
        minuteur: None,
    }
}

fn deux() -> (IdentiteCompte, IdentiteCompte, Conversation, Conversation) {
    let (a, b) = (identite(1), identite(2));
    let kp_b = key_package_compte(&b).unwrap();
    let (ca, w) = creer_conversation(&a, &kp_b, &cle(2).ik()).unwrap();
    let cb = rejoindre_conversation(&b, &w, &cle(1).ik()).unwrap();
    (a, b, ca, cb)
}

fn appliquer(auteur: &mut Conversation, autre: &mut Conversation, c: &[u8]) {
    assert_eq!(auteur.recevoir(c), Ok(DE_NOUS));
    assert_eq!(autre.recevoir(c), Ok(DE_L_AUTRE));
}

/// Commit externe `c` de `auteur` (retour), appliqué des deux côtés.
fn revenu(auteur: &mut Conversation, autre: &mut Conversation, c: &[u8]) {
    assert_eq!(auteur.recevoir(c), Ok(RETOUR_DE_NOUS));
    assert_eq!(autre.recevoir(c), Ok(RETOUR_DE_L_AUTRE));
}

fn echange(a: &IdentiteCompte, b: &IdentiteCompte, ca: &mut Conversation, cb: &mut Conversation) {
    let m = ca.envoyer(a, b"de A").unwrap();
    assert_eq!(cb.recevoir(&m), Ok(msg(b"de A")));
    let m = cb.envoyer(b, b"de B").unwrap();
    assert_eq!(ca.recevoir(&m), Ok(msg(b"de B")));
}

fn relu(c: &Conversation) -> Conversation {
    Conversation::importer(&c.exporter().unwrap()).unwrap()
}

#[test]
fn export_import_aller_retour() {
    let (a, b, mut ca, mut cb) = deux();
    echange(&a, &b, &mut ca, &mut cb);
    let mut ca2 = relu(&ca);
    drop(ca);
    assert_eq!(ca2.epoque(), 1);
    assert_eq!(ca2.ik_autre(), &cle(2).ik());
    assert_eq!(ca2.s_conv(), cb.s_conv());
    assert_eq!(ca2.cles().boite(), cb.cles().boite());
    echange(&a, &b, &mut ca2, &mut cb);
    let c = ca2.mettre_a_jour(&a).unwrap();
    appliquer(&mut ca2, &mut cb, &c);
    echange(&a, &b, &mut ca2, &mut cb);
    // Même état, mêmes octets.
    assert_eq!(*ca2.exporter().unwrap(), *relu(&ca2).exporter().unwrap());
}

/// État exporté à l'époque 1 ; B avance de 3 Commits ; l'état relu rattrape par les trames.
#[test]
fn import_ancien_rattrape() {
    let (a, b, mut ca, mut cb) = deux();
    let ancien = ca.exporter().unwrap();
    let mut trames = Vec::new();
    for _ in 0..3 {
        let c = cb.mettre_a_jour(&b).unwrap();
        trames.extend(cb.sceller(EN_TETE4_CONTROLE, &c).unwrap());
        appliquer(&mut cb, &mut ca, &c);
    }
    let mut ca2 = Conversation::importer(&ancien).unwrap();
    assert_eq!(ca2.epoque(), 1);
    let mut commits = 0;
    for (i, t) in trames.iter().enumerate() {
        match ca2.recevoir_trame(100 + i as u64, t).unwrap() {
            Recu::EnCours => {}
            r => {
                assert_eq!(r, DE_L_AUTRE);
                commits += 1;
            }
        }
    }
    assert_eq!((commits, ca2.epoque()), (3, 4));
    echange(&a, &b, &mut ca2, &mut cb);
}

#[test]
fn export_commit_en_attente() {
    let (a, b, mut ca, mut cb) = deux();
    let c = ca.mettre_a_jour(&a).unwrap();
    let mut ca2 = relu(&ca);
    assert_eq!(ca2.mettre_a_jour(&a), Err(Error::CommitEnCours));
    appliquer(&mut ca2, &mut cb, &c);
    assert_eq!(ca2.epoque(), 2);
    echange(&a, &b, &mut ca2, &mut cb);
    // Commit en attente perdu face à celui de B, après relecture : jeté, puis refait.
    ca2.mettre_a_jour(&a).unwrap();
    let c_b = cb.mettre_a_jour(&b).unwrap();
    let mut ca3 = relu(&ca2);
    assert_eq!(cb.recevoir(&c_b), Ok(DE_NOUS));
    assert_eq!(
        ca3.recevoir(&c_b),
        Ok(Recu::Commit {
            de_nous: false,
            notre_abandonne: true,
            externe: false
        })
    );
    echange(&a, &b, &mut ca3, &mut cb);
    let c = ca3.mettre_a_jour(&a).unwrap();
    appliquer(&mut ca3, &mut cb, &c);
}

/// Exporté entre deux trames d'un même message de contrôle : le recollage reprend.
#[test]
fn export_recollage_en_cours() {
    let (a, b, mut ca, mut cb) = deux();
    // 3 trames (plus de deux charges), recollées par-delà l'export : le message entier est lu,
    // puis refusé (applicatif en trames de contrôle).
    let m = cb.envoyer(&b, &vec![7u8; 2 * MAX_CHARGE]).unwrap();
    let t = sceller_controle4(cb.cles(), &m).unwrap();
    assert_eq!(t.len(), 3);
    assert_eq!(ca.recevoir_trame(5, &t[0]), Ok(Recu::EnCours));
    let mut ca2 = relu(&ca);
    assert_eq!(ca2.recevoir_trame(6, &t[1]), Ok(Recu::EnCours));
    assert_eq!(ca2.recevoir_trame(7, &t[2]), Err(Error::EnTeteInvalide));
    // Un Commit découpé, exporté après sa première trame.
    let c = cb.mettre_a_jour(&b).unwrap();
    let t = cb.sceller(EN_TETE4_CONTROLE, &c).unwrap();
    assert!(t.len() >= 2);
    assert_eq!(ca2.recevoir_trame(8, &t[0]), Ok(Recu::EnCours));
    let mut ca3 = relu(&ca2);
    // Rang déjà passé : ignoré, le message en cours reste.
    assert_eq!(ca3.recevoir_trame(8, &t[0]), Ok(Recu::Ignore));
    for (i, x) in t.iter().enumerate().skip(1) {
        let attendu = if i + 1 < t.len() {
            Recu::EnCours
        } else {
            DE_L_AUTRE
        };
        assert_eq!(ca3.recevoir_trame(8 + i as u64, x), Ok(attendu));
    }
    assert_eq!(cb.recevoir(&c), Ok(DE_NOUS));
    echange(&a, &b, &mut ca3, &mut cb);
}

#[test]
fn etat_illisible() {
    let (_a, _b, ca, _cb) = deux();
    let e = ca.exporter().unwrap();
    // Version 1 : état gardé avant le 24 décembre 2026 (OpenMLS 0.9, suite 0x004E), écarté.
    let (mut ancienne, mut future) = (e.to_vec(), e.to_vec());
    assert_eq!(e[0], 2);
    (ancienne[0], future[0]) = (1, 3);
    for x in [&[][..], &[1][..], &ancienne, &future, &e[..e.len() - 1]] {
        assert_eq!(Conversation::importer(x).unwrap_err(), Error::EtatIllisible);
    }
    let i = identite(1).exporter().unwrap();
    let (mut ancienne, mut future) = (i.to_vec(), i.to_vec());
    assert_eq!(i[0], 2);
    (ancienne[0], future[0]) = (1, 3);
    for x in [&[][..], &ancienne, &future, &i[..i.len() - 1], &e] {
        assert_eq!(
            IdentiteCompte::importer(x).unwrap_err(),
            Error::EtatIllisible
        );
    }
}

/// Les clés privées des KeyPackages publiés avant l'export sont relues : leurs Welcome s'ouvrent.
#[test]
fn identite_export_import() {
    let (a, b) = (identite(1), identite(2));
    let kp = key_package_compte(&b).unwrap();
    let kp_ordinaire = key_package_compte_ordinaire(&b).unwrap();
    let b2 = IdentiteCompte::importer(&b.exporter().unwrap()).unwrap();
    drop(b);
    assert_eq!(b2.certificat().ik(), &cle(2).ik());
    for k in [&kp, &kp_ordinaire] {
        let (mut ca, w) = creer_conversation(&a, k, &cle(2).ik()).unwrap();
        let mut cb = rejoindre_conversation(&b2, &w, &cle(1).ik()).unwrap();
        echange(&a, &b2, &mut ca, &mut cb);
    }
    // L'identité relue publie et rejoint encore.
    let kp = key_package_compte(&b2).unwrap();
    let (_, w) = creer_conversation(&a, &kp, &cle(2).ik()).unwrap();
    assert!(rejoindre_conversation(&b2, &w, &cle(1).ik()).is_ok());
}

#[test]
fn point_taille_fixe() {
    let (a, b, mut ca, mut cb) = deux();
    let p = ca.point(&a).unwrap().remove(0);
    assert_eq!(p.len(), TAILLE_POINT);
    assert_eq!(&p[..4], b"SHP1");
    assert_eq!(&p[4..12], &1u64.to_be_bytes());
    let (e, gi) = ouvrir_point(cb.cles(), &p).unwrap();
    assert_eq!(e, 1);
    assert!(!gi.is_empty());
    // Seulement avec l'identité de notre feuille, et sans Commit en attente.
    assert_eq!(ca.point(&b).unwrap_err(), Error::NonMembre);
    let c = ca.mettre_a_jour(&a).unwrap();
    assert_eq!(ca.point(&a).unwrap_err(), Error::CommitEnCours);
    appliquer(&mut ca, &mut cb, &c);
    let p = cb.point(&b).unwrap().remove(0);
    assert_eq!(p.len(), TAILLE_POINT);
    assert_eq!(ouvrir_point(ca.cles(), &p).unwrap().0, 2);
    // Bornes de la charge.
    let max = TAILLE_POINT - 4 - 8 - 24 - 16 - 4;
    let p = sceller_point(ca.cles(), 9, &vec![1; max]).unwrap();
    assert_eq!(p.len(), TAILLE_POINT);
    assert_eq!(*ouvrir_point(ca.cles(), &p).unwrap().1, vec![1; max]);
    assert_eq!(
        sceller_point(ca.cles(), 9, &vec![1; max + 1]).unwrap_err(),
        Error::TropGrand
    );
    for n in [0, TAILLE_POINT - 1, TAILLE_POINT + 1] {
        assert_eq!(
            ouvrir_point(ca.cles(), &vec![0; n]).unwrap_err(),
            Error::PointInvalide
        );
    }
}

#[test]
fn point_autre_boite_refuse() {
    let (a, _b, ca, _cb) = deux();
    let (_, _, cx, _) = deux();
    let p = ca.point(&a).unwrap().remove(0);
    assert_eq!(
        ouvrir_point(cx.cles(), &p).unwrap_err(),
        Error::PointInvalide
    );
    // Époque en clair changée, marque changée, octet chiffré changé : refusés.
    for i in [0, 11, 40, TAILLE_POINT - 1] {
        let mut q = p.clone();
        q[i] ^= 1;
        assert_eq!(
            ouvrir_point(ca.cles(), &q).unwrap_err(),
            Error::PointInvalide
        );
    }
    assert!(ouvrir_point(ca.cles(), &p).is_ok());
}

/// A a perdu son état ; B a posé un point ; A revient avec son identité, `S_conv` et l'`IK` de B
/// (coffre privé) : sa feuille est remplacée, B l'accepte, la conversation reprend.
#[test]
fn retour_par_point() {
    let (a, b, mut ca, mut cb) = deux();
    let c = cb.mettre_a_jour(&b).unwrap();
    appliquer(&mut cb, &mut ca, &c);
    let s_conv = *ca.s_conv();
    drop(ca);
    let p = cb.point(&b).unwrap().remove(0);
    let (mut ca2, commit) = revenir(&a, &s_conv, &cle(2).ik(), &p).unwrap();
    assert_eq!(ca2.s_conv(), &s_conv);
    assert_eq!(ca2.cles().boite(), cb.cles().boite());
    assert_eq!(ca2.ik_autre(), &cle(2).ik());
    assert_eq!(ca2.epoque(), 3);
    // Pas de second Commit ni de point avant l'écho du retour.
    assert_eq!(ca2.mettre_a_jour(&a), Err(Error::CommitEnCours));
    assert_eq!(ca2.point(&a).unwrap_err(), Error::CommitEnCours);
    let t = ca2.sceller(EN_TETE4_CONTROLE, &commit).unwrap();
    let mut dernier = (Recu::Ignore, Recu::Ignore);
    for (rang, x) in (40..).zip(&t) {
        dernier = (
            cb.recevoir_trame(rang, x).unwrap(),
            ca2.recevoir_trame(rang, x).unwrap(),
        );
    }
    assert_eq!(dernier, (RETOUR_DE_L_AUTRE, RETOUR_DE_NOUS));
    assert_eq!(cb.epoque(), 3);
    assert_eq!(cb.ik_autre(), &cle(1).ik());
    echange(&a, &b, &mut ca2, &mut cb);
    let c = ca2.mettre_a_jour(&a).unwrap();
    appliquer(&mut ca2, &mut cb, &c);
    echange(&a, &b, &mut ca2, &mut cb);
    // Rejoué : ignoré des deux côtés.
    assert_eq!(cb.recevoir(&commit), Ok(Recu::Ignore));
    assert_eq!(ca2.recevoir(&commit), Ok(Recu::Ignore));
    // L'état exporté pendant l'attente de l'écho garde cette attente.
    let p = cb.point(&b).unwrap().remove(0);
    let (r, commit) = revenir(&a, &s_conv, &cle(2).ik(), &p).unwrap();
    let mut r = relu(&r);
    assert_eq!(r.mettre_a_jour(&a), Err(Error::CommitEnCours));
    revenu(&mut r, &mut cb, &commit);
    echange(&a, &b, &mut r, &mut cb);
}

/// Un Commit de B passe avant le retour de A : le retour a perdu, A recommence par le point.
#[test]
fn retour_perdu_recommence() {
    let (a, b, ca, mut cb) = deux();
    let s_conv = *ca.s_conv();
    drop(ca);
    let p = cb.point(&b).unwrap().remove(0);
    let (mut ca2, retour) = revenir(&a, &s_conv, &cle(2).ik(), &p).unwrap();
    let vieux = cb.envoyer(&b, b"avant").unwrap();
    let c = cb.mettre_a_jour(&b).unwrap();
    assert_eq!(cb.recevoir(&c), Ok(DE_NOUS));
    // Ordre de la boîte : message et Commit de B, puis le retour de A.
    assert_eq!(ca2.recevoir(&vieux), Ok(Recu::Ignore));
    assert_eq!(ca2.recevoir(&c), Err(Error::EntreePerdue));
    assert_eq!(cb.recevoir(&retour), Ok(Recu::Ignore));
    let p = cb.point(&b).unwrap().remove(0);
    let (mut ca3, retour) = revenir(&a, &s_conv, &cle(2).ik(), &p).unwrap();
    revenu(&mut ca3, &mut cb, &retour);
    echange(&a, &b, &mut ca3, &mut cb);
}

/// Message de B chiffré à l'époque que le retour de A quitte (B hors ligne, ou déposé entre la
/// lecture du point et le commit externe) : A n'a jamais eu cette époque, il l'ignore. B voit un
/// commit externe (`externe`), rechiffre son message à la nouvelle époque, A le lit.
#[test]
fn retour_message_de_l_epoque_quittee_rechiffre() {
    let (a, b, ca, mut cb) = deux();
    let s_conv = *ca.s_conv();
    drop(ca);
    let p = cb.point(&b).unwrap().remove(0);
    let vieux = cb.envoyer(&b, b"hors ligne").unwrap();
    let (mut ca2, retour) = revenir(&a, &s_conv, &cle(2).ik(), &p).unwrap();
    revenu(&mut ca2, &mut cb, &retour);
    assert_eq!(ca2.recevoir(&vieux), Ok(Recu::Ignore));
    let m = cb.envoyer(&b, b"hors ligne").unwrap();
    assert_eq!(ca2.recevoir(&m), Ok(msg(b"hors ligne")));
    echange(&a, &b, &mut ca2, &mut cb);
}

/// Ancien téléphone de B, remplacé par son retour : ce qu'il écrit encore à l'époque quittée n'est
/// plus lu (il porterait le nom de B : message, appel), relecture de l'état comprise.
#[test]
fn ancien_appareil_plus_lu_apres_le_retour_de_l_autre() {
    let (a, b, mut ca, mut ancien) = deux();
    let s_conv = *ca.s_conv();
    let p = ca.point(&a).unwrap().remove(0);
    let (mut neuf, retour) = revenir(&b, &s_conv, &cle(1).ik(), &p).unwrap();
    revenu(&mut neuf, &mut ca, &retour);
    let m = ancien.envoyer(&b, b"c'est B").unwrap();
    assert_eq!(relu(&ca).recevoir(&m), Ok(Recu::Ignore));
    assert_eq!(ca.recevoir(&m), Ok(Recu::Ignore));
    echange(&a, &b, &mut ca, &mut neuf);
}

/// Commit de l'autre manqué : ses messages suivants sont d'une époque à venir (`EpoquePerdue`),
/// jamais ignorés en silence.
#[test]
fn commit_manque_epoque_perdue() {
    let (a, b, mut ca, mut cb) = deux();
    let c = cb.mettre_a_jour(&b).unwrap();
    assert_eq!(cb.recevoir(&c), Ok(DE_NOUS));
    let m = cb.envoyer(&b, b"apres").unwrap();
    assert_eq!(ca.recevoir(&m), Err(Error::EpoquePerdue));
    let c2 = cb.mettre_a_jour(&b).unwrap();
    assert_eq!(cb.recevoir(&c2), Ok(DE_NOUS));
    assert_eq!(ca.recevoir(&c2), Err(Error::EpoquePerdue));
    let _ = a;
}

/// État gardé d'avant notre Commit, déjà dans la boîte : signalé, sinon un second Commit ferait
/// bifurquer la conversation en silence.
#[test]
fn etat_garde_d_avant_notre_commit() {
    let (a, _, ca, _) = deux();
    let mut avant = relu(&ca);
    let mut ca = ca;
    let c = ca.mettre_a_jour(&a).unwrap();
    assert_eq!(avant.recevoir(&c), Err(Error::EpoquePerdue));
    // Même avec un autre Commit de nous déjà en attente.
    let mut avant = relu(&avant);
    avant.mettre_a_jour(&a).unwrap();
    assert_eq!(avant.recevoir(&c), Err(Error::EpoquePerdue));
}

/// Autre appareil du même compte (même identité d'appareil, gardée au coffre) revenu par le
/// point : son commit externe retire notre feuille. `AutreAppareil`, état inchangé ; l'autre
/// membre l'applique comme un retour.
#[test]
fn retour_d_un_autre_appareil() {
    let (a, b, mut ca, mut cb) = deux();
    let s_conv = *ca.s_conv();
    let p = cb.point(&b).unwrap().remove(0);
    let (mut ca2, retour) = revenir(&a, &s_conv, &cle(2).ik(), &p).unwrap();
    assert_eq!(ca.recevoir(&retour), Err(Error::AutreAppareil));
    assert_eq!(ca.epoque(), 1);
    revenu(&mut ca2, &mut cb, &retour);
    echange(&a, &b, &mut ca2, &mut cb);
}

#[test]
fn retour_autre_ik_refuse() {
    let (a, b, ca, cb) = deux();
    let s_conv = *ca.s_conv();
    let p = cb.point(&b).unwrap().remove(0);
    // L'autre membre n'est pas celui que le coffre attend.
    assert_eq!(
        revenir(&a, &s_conv, &cle(3).ik(), &p).unwrap_err(),
        Error::CertificatInvalide
    );
    // Avec soi-même.
    assert_eq!(
        revenir(&a, &s_conv, &cle(1).ik(), &p).unwrap_err(),
        Error::CertificatInvalide
    );
    // Avec une autre identité que celles du groupe (aucune feuille à remplacer).
    assert_eq!(
        revenir(&identite(3), &s_conv, &cle(2).ik(), &p).unwrap_err(),
        Error::NonMembre
    );
    // Époque en clair qui n'est pas celle du GroupInfo.
    let (_, gi) = ouvrir_point(cb.cles(), &p).unwrap();
    let faux = sceller_point(cb.cles(), 7, &gi).unwrap();
    assert_eq!(
        revenir(&a, &s_conv, &cle(2).ik(), &faux).unwrap_err(),
        Error::PointInvalide
    );
    // Mauvais secret : le point ne s'ouvre pas.
    assert_eq!(
        revenir(&a, &[9; 32], &cle(2).ik(), &p).unwrap_err(),
        Error::PointInvalide
    );
}

fn group_info(p: &[u8], c: &Conversation) -> openmls::messages::group_info::VerifiableGroupInfo {
    let (_, gi) = ouvrir_point(c.cles(), p).unwrap();
    match MlsMessageIn::tls_deserialize_exact(&gi[..])
        .unwrap()
        .extract()
    {
        MlsMessageBodyIn::GroupInfo(g) => g,
        _ => panic!("GroupInfo attendu"),
    }
}

/// Nouvel appareil du même compte (autre clé d'appareil) : il n'a pas de feuille à remplacer.
/// `revenir` refuse ; un commit externe fait sans retrait (OpenMLS directement) ajouterait un
/// troisième membre : B le refuse sans rien changer.
#[test]
fn retour_sans_retrait_refuse() {
    let (a, b, mut ca, mut cb) = deux();
    let s_conv = *ca.s_conv();
    let p = cb.point(&b).unwrap().remove(0);
    let a2 = identite(1);
    assert_eq!(
        revenir(&a2, &s_conv, &cle(2).ik(), &p).unwrap_err(),
        Error::NonMembre
    );
    let sig = SignatureKeyPair::new(SUITE.signature_algorithm()).unwrap();
    let appareil: [u8; 32] = sig.public().try_into().unwrap();
    let cwk = CredentialWithKey {
        credential: BasicCredential::new(certifier(&cle(1), &appareil, JOUR).octets().to_vec())
            .into(),
        signature_key: sig.public().into(),
    };
    let f = Fournisseur::default();
    let (g, paquet) = MlsGroup::external_commit_builder()
        .build_group(&f, group_info(&p, &cb), cwk)
        .unwrap()
        .leaf_node_parameters(
            LeafNodeParameters::builder()
                .with_capabilities(Capabilities::new(
                    None,
                    Some(&[SUITE]),
                    None,
                    None,
                    Some(&[CredentialType::Basic]),
                ))
                .build(),
        )
        .load_psks(f.storage())
        .unwrap()
        .build(f.rand(), f.crypto(), &sig, |_| true)
        .unwrap()
        .finalize(&f)
        .unwrap();
    assert_eq!(g.members().count(), 3);
    let commit = paquet.commit().tls_serialize_detached().unwrap();
    assert_eq!(cb.recevoir(&commit), Err(Error::CommitRefuse));
    assert_eq!(cb.epoque(), 1);
    echange(&a, &b, &mut ca, &mut cb);
}

/// GroupInfo d'un groupe 0x0001, scellé sous les bonnes clés : refusé, suite lue d'abord.
#[test]
fn point_autre_suite_refuse() {
    let (a, _b, ca, _cb) = deux();
    let ancienne = Ciphersuite::MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519;
    let f = Fournisseur::default();
    let sig = SignatureKeyPair::new(ancienne.signature_algorithm()).unwrap();
    let cwk = CredentialWithKey {
        credential: BasicCredential::new(b"x".to_vec()).into(),
        signature_key: sig.public().into(),
    };
    let config = MlsGroupCreateConfig::builder()
        .ciphersuite(ancienne)
        .use_ratchet_tree_extension(true)
        .build();
    let g = MlsGroup::new(&f, &sig, &config, cwk).unwrap();
    let gi = g
        .export_group_info(f.crypto(), &sig, true)
        .unwrap()
        .tls_serialize_detached()
        .unwrap();
    let p = sceller_point(ca.cles(), 0, &gi).unwrap();
    assert_eq!(
        revenir(&a, ca.s_conv(), &cle(2).ik(), &p).unwrap_err(),
        Error::SuiteRefusee
    );
}

/// Messages, volatils, Commits, états gardés relus trop tard, retours par le point : au hasard
/// (graines fixes), puis les deux sont à la même époque et se lisent ; rien n'est perdu sans perte
/// d'état.
#[test]
fn conversation_au_hasard() {
    for graine in 1..=8 {
        let (a, b, ca, cb) = deux();
        let mut s = Sim {
            point: (ca.epoque(), ca.point(&a).unwrap().remove(0)),
            id: [a, b],
            c: [ca, cb],
            cur: [0; 2],
            log: vec![],
            vol: vec![],
            lus: Default::default(),
            attendus: Default::default(),
            restaure: [false; 2],
            cliche: [None, None],
            k: 0,
            calme: graine % 2 == 0,
            perdue: [false; 2],
        };
        let mut al = Alea(graine);
        for _ in 0..3 {
            for _ in 0..50 {
                if s.calme {
                    s.cliche = [None, None];
                }
                s.pas(&mut al);
            }
            s.converger();
        }
    }
}

struct Alea(u64);
impl Alea {
    fn suivant(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn n(&mut self, n: usize) -> usize {
        (self.suivant() % n as u64) as usize
    }
}

/// Deux appareils et leur boîte : `cur`, trames lues ; `vol`, volatiles en route ; `attendus`,
/// messages que l'autre doit lire ; `calme`, ni état ancien ni retour ; `perdue`, retour à refaire.
struct Sim {
    id: [IdentiteCompte; 2],
    c: [Conversation; 2],
    cur: [usize; 2],
    log: Vec<Vec<u8>>,
    vol: Vec<(usize, Vec<u8>)>,
    point: (u64, Vec<u8>),
    lus: [BTreeSet<Vec<u8>>; 2],
    attendus: [BTreeSet<Vec<u8>>; 2],
    restaure: [bool; 2],
    cliche: [Option<(Vec<u8>, usize)>; 2],
    k: u32,
    calme: bool,
    perdue: [bool; 2],
}

impl Sim {
    fn lire(&mut self, i: usize, fin: usize) {
        while !self.perdue[i] && self.cur[i] < fin.min(self.log.len()) {
            let r = self.cur[i];
            self.cur[i] += 1;
            let rang = r as u64 + 1;
            let t = self.log[r].clone();
            match self.c[i].recevoir_trame(rang, &t) {
                Ok(Recu::Message { donnees, .. }) => {
                    assert!(
                        self.lus[i].insert(donnees.to_vec()) || self.restaure[i],
                        "message en double"
                    );
                }
                Ok(Recu::Commit { .. }) => {
                    if let Ok(p) = self.c[i].point(&self.id[i])
                        && self.c[i].epoque() > self.point.0
                    {
                        self.point = (self.c[i].epoque(), p[0].clone());
                    }
                }
                Ok(_) => {}
                Err(e) => {
                    assert!(!matches!(e, Error::MlsInterne), "{e:?}");
                    // Contrat : le retour est à refaire sur un point plus haut, l'état est à jeter.
                    if e == Error::EntreePerdue || e == Error::EpoquePerdue && self.restaure[i] {
                        self.perdue[i] = true;
                    }
                }
            }
            // La même trame rejouée au même rang : jamais lue deux fois.
            if rang.is_multiple_of(3) {
                let x = self.c[i].recevoir_trame(rang, &t);
                assert!(
                    !matches!(x, Ok(Recu::Message { .. } | Recu::Commit { .. })),
                    "rejeu {x:?}"
                );
            }
        }
    }
    fn message(&mut self, i: usize, volatile: bool) -> bool {
        if self.perdue[i] {
            return false;
        }
        self.k += 1;
        let m = format!("m{} de {i}", self.k).into_bytes();
        let Ok(x) = self.c[i].envoyer(&self.id[i], &m) else {
            return false;
        };
        let t = self.c[i]
            .sceller(
                EnTete4 {
                    volatile,
                    minuteur: Minuteur::depuis(1).unwrap(),
                },
                &x,
            )
            .unwrap();
        assert_eq!(t.len(), 1);
        if volatile {
            self.vol.push((1 - i, t[0].clone()));
        } else {
            self.log.extend(t);
            if self.cur[i] + 1 == self.log.len() {
                self.attendus[1 - i].insert(m);
            }
        }
        true
    }
    fn commit(&mut self, i: usize) {
        if self.perdue[i] {
            return;
        }
        if let Ok(x) = self.c[i].mettre_a_jour(&self.id[i]) {
            self.log
                .extend(self.c[i].sceller(EN_TETE4_CONTROLE, &x).unwrap());
        }
    }
    fn retour(&mut self, i: usize) {
        self.perdue[i] = false;
        self.cliche[i] = None;
        let s = *self.c[i].s_conv();
        let (c, x) = revenir(&self.id[i], &s, &cle(2 - i as u8).ik(), &self.point.1).unwrap();
        self.c[i] = c;
        self.restaure[i] = true;
        self.log
            .extend(self.c[i].sceller(EN_TETE4_CONTROLE, &x).unwrap());
    }
    fn pas(&mut self, a: &mut Alea) {
        let i = a.n(2);
        let op = a.n(14);
        match op {
            0..=2 => {
                self.message(i, false);
            }
            3 => {
                self.message(i, true);
            }
            4 | 5 => {
                let f = self.cur[i] + 1 + a.n(6);
                self.lire(i, f)
            }
            6 | 7 => {
                let l = self.log.len();
                self.lire(i, l)
            }
            8 => self.commit(i),
            9 => {
                let o = self.c[i].exporter().unwrap();
                self.c[i] = Conversation::importer(&o).unwrap();
                assert_eq!(self.c[i].exporter().unwrap(), o);
                let o = self.id[i].exporter().unwrap();
                self.id[i] = IdentiteCompte::importer(&o).unwrap();
            }
            10 => {
                if !self.perdue[i] {
                    self.cliche[i] = Some((self.c[i].exporter().unwrap().to_vec(), self.cur[i]))
                }
            }
            11 => {
                if a.n(3) == 0
                    && let Some((o, c)) = self.cliche[i].take()
                {
                    self.c[i] = Conversation::importer(&o).unwrap();
                    self.cur[i] = c;
                    self.perdue[i] = false;
                    self.restaure[i] = true;
                }
            }
            12 => {
                if !self.vol.is_empty() {
                    let (d, t) = self.vol.remove(a.n(self.vol.len()));
                    let _ = self.c[d].recevoir_trame(0, &t);
                }
            }
            _ => {
                if a.n(5) == 0 && !self.calme {
                    self.retour(i)
                }
            }
        }
    }
    fn converger(&mut self) {
        for tour in 0.. {
            for i in 0..2 {
                let l = self.log.len();
                self.lire(i, l)
            }
            let e = [self.c[0].epoque(), self.c[1].epoque()];
            let l = [self.cur[0], self.cur[1]]
                .iter()
                .all(|c| *c == self.log.len());
            let (x, y) = (self.message(0, false), self.message(1, false));
            for i in 0..2 {
                let l = self.log.len();
                self.lire(i, l)
            }
            let k = self.k;
            let ok = |s: &Self, i: usize, k: u32| {
                s.lus[i].contains(format!("m{k} de {}", 1 - i).as_bytes())
            };
            if l && x && y && e[0] == e[1] && ok(self, 1, k - 1) && ok(self, 0, k) {
                break;
            }
            // Les deux ont perdu l'état et le dernier point est dépassé : on repart de la fin de la boîte.
            if self.perdue[0] && self.perdue[1] {
                self.cur = [self.log.len(); 2];
            }
            assert!(tour < 8, "pas de convergence {e:?} écrit {x} {y}");
            if e[0] != e[1] || !x || !y {
                let i = if !x {
                    0
                } else if !y {
                    1
                } else if e[0] < e[1] {
                    0
                } else {
                    1
                };
                assert!(
                    self.restaure[0] || self.restaure[1],
                    "retour nécessaire sans perte d'état : {e:?} {x} {y}"
                );
                self.retour(i);
            }
        }
        for i in 0..2 {
            if !self.restaure[0] && !self.restaure[1] {
                let m: Vec<_> = self.attendus[i]
                    .difference(&self.lus[i])
                    .map(|x| String::from_utf8_lossy(x).into_owned())
                    .collect();
                assert!(m.is_empty(), "perdus chez {i} : {m:?}");
            }
        }
    }
}
