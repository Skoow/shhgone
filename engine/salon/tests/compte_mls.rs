//! Credential MLS de compte et conversation à deux (plan messagerie étape 1, tâche 2) : la
//! credential d'une feuille est le certificat d'appareil (132 octets) signé par la clé d'identité
//! du compte ; la clé de signature MLS est la clé d'appareil certifiée, jamais `IK`.
use openmls::prelude::tls_codec::{Deserialize as _, Serialize as _};
use openmls::prelude::*;
use openmls_basic_credential::SignatureKeyPair;
use shhdrop_core::KLien;
use shhdrop_core::KMdp;
use shhdrop_salon::{
    CleIdentite, Error, Fournisseur, IdentiteCompte, Salon, TAILLE_CERTIFICAT, certifier,
    cles_salon, creer_conversation, key_package_compte, key_package_compte_ordinaire,
    lire_credential_compte, nouvelle_identite, rejoindre_conversation,
};

const JOUR: u32 = 20_436;
const SUITE: Ciphersuite = Ciphersuite::MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519;

fn cle(n: u8) -> CleIdentite {
    CleIdentite::depuis_graine(&[n; 32])
}

fn identite(n: u8) -> IdentiteCompte {
    IdentiteCompte::nouvelle(&cle(n), JOUR).unwrap()
}

/// KeyPackage fabriqué hors du moteur : suite, credential (octets) et paire de signature choisies.
fn kp_brut(suite: Ciphersuite, credential: Vec<u8>, sig: &SignatureKeyPair) -> Vec<u8> {
    let f = Fournisseur::default();
    let cwk = CredentialWithKey {
        credential: BasicCredential::new(credential).into(),
        signature_key: sig.public().into(),
    };
    let kp = KeyPackage::builder()
        .key_package_lifetime(Lifetime::init(0, u64::MAX))
        .leaf_node_capabilities(Capabilities::new(None, Some(&[suite]), None, None, None))
        .build(suite, &f, sig, cwk)
        .unwrap();
    MlsMessageOut::from(kp.key_package().clone())
        .tls_serialize_detached()
        .unwrap()
}

fn paire(suite: Ciphersuite) -> (SignatureKeyPair, [u8; 32]) {
    let sig = SignatureKeyPair::new(suite.signature_algorithm()).unwrap();
    let cle: [u8; 32] = sig.public().try_into().unwrap();
    (sig, cle)
}

#[test]
fn conversation_a_deux() {
    let (a, b) = (identite(1), identite(2));
    let (ik_a, ik_b) = (cle(1).ik(), cle(2).ik());
    // La clé d'appareil est certifiée par IK, et n'est pas IK.
    assert_eq!(a.certificat().ik(), &ik_a);
    assert_ne!(a.certificat().appareil(), &ik_a);
    assert_eq!(a.certificat().jour(), JOUR);
    // Deux identités du même compte : deux clés d'appareil différentes.
    assert_ne!(
        identite(1).certificat().appareil(),
        a.certificat().appareil()
    );

    let kp_b = key_package_compte(&b).unwrap();
    let (mut ca, welcome) = creer_conversation(&a, &kp_b, &ik_b).unwrap();
    let mut cb = rejoindre_conversation(&b, &welcome, &ik_a).unwrap();
    assert_eq!(ca.ik_autre(), &ik_b);
    assert_eq!(cb.ik_autre(), &ik_a);

    let m = ca.envoyer(&a, b"bonjour").unwrap();
    assert_eq!(cb.recevoir(&m).unwrap(), b"bonjour");
    let r = cb.envoyer(&b, b"salut").unwrap();
    assert_eq!(ca.recevoir(&r).unwrap(), b"salut");
    // Rejoué : refusé (clé de message déjà consommée).
    assert!(ca.recevoir(&r).is_err());
    // Envoyer avec une autre identité que celle de sa feuille : refusé.
    assert_eq!(ca.envoyer(&b, b"x").unwrap_err(), Error::NonMembre);

    // KeyPackage de dernier recours : le même sert une seconde conversation.
    let c = identite(3);
    let (mut cc, welcome2) = creer_conversation(&c, &kp_b, &ik_b).unwrap();
    let mut cb2 = rejoindre_conversation(&b, &welcome2, &cle(3).ik()).unwrap();
    let m = cc.envoyer(&c, b"autre").unwrap();
    assert_eq!(cb2.recevoir(&m).unwrap(), b"autre");
    // Le message d'une conversation ne s'ouvre pas dans l'autre.
    let m = ca.envoyer(&a, b"seul").unwrap();
    assert!(cb2.recevoir(&m).is_err());

    // Welcome fait pour un autre KeyPackage : refusé.
    let d = identite(4);
    let _ = key_package_compte(&d).unwrap();
    assert!(rejoindre_conversation(&d, &welcome, &ik_a).is_err());
}

#[test]
fn credential_certificat_faux_refuse() {
    let (sig, appareil) = paire(SUITE);
    let cert = certifier(&cle(2), &appareil, JOUR).octets();
    let bon: Credential = BasicCredential::new(cert.to_vec()).into();
    assert_eq!(
        lire_credential_compte(&bon, &appareil).unwrap(),
        certifier(&cle(2), &appareil, JOUR)
    );

    // Signature du certificat abîmée.
    let mut faux = cert;
    faux[TAILLE_CERTIFICAT - 1] ^= 1;
    let c: Credential = BasicCredential::new(faux.to_vec()).into();
    assert_eq!(
        lire_credential_compte(&c, &appareil),
        Err(Error::CertificatInvalide)
    );
    // Certificat juste, mais la clé de signature MLS n'est pas la clé d'appareil certifiée.
    let (_, autre) = paire(SUITE);
    assert_eq!(
        lire_credential_compte(&bon, &autre),
        Err(Error::CertificatInvalide)
    );
    assert_eq!(
        lire_credential_compte(&bon, &appareil[..31]),
        Err(Error::CertificatInvalide)
    );
    // Credential d'une autre taille (siège ‖ nonce des salons) : refusée.
    let salon: Credential = BasicCredential::new(vec![0; 17]).into();
    assert_eq!(
        lire_credential_compte(&salon, &appareil),
        Err(Error::CertificatInvalide)
    );

    // Dans un KeyPackage : certificat faux, ou certificat d'une autre clé que la feuille.
    let a = identite(1);
    let ik_b = cle(2).ik();
    let kp = kp_brut(SUITE, faux.to_vec(), &sig);
    assert_eq!(
        creer_conversation(&a, &kp, &ik_b).unwrap_err(),
        Error::CertificatInvalide
    );
    let (sig2, _) = paire(SUITE);
    let kp = kp_brut(SUITE, cert.to_vec(), &sig2);
    assert_eq!(
        creer_conversation(&a, &kp, &ik_b).unwrap_err(),
        Error::CertificatInvalide
    );
    // Le même certificat avec sa vraie clé : accepté.
    let kp = kp_brut(SUITE, cert.to_vec(), &sig);
    assert!(creer_conversation(&a, &kp, &ik_b).is_ok());
}

/// Point d'attention 3 : certificat valide, mais d'une autre `IK` que celle attendue.
#[test]
fn credential_autre_ik_refusee() {
    let (a, b) = (identite(1), identite(2));
    let (ik_a, ik_b, ik_c) = (cle(1).ik(), cle(2).ik(), cle(3).ik());
    let kp_b = key_package_compte(&b).unwrap();
    assert_eq!(
        creer_conversation(&a, &kp_b, &ik_c).unwrap_err(),
        Error::CertificatInvalide
    );
    let (_, welcome) = creer_conversation(&a, &kp_b, &ik_b).unwrap();
    assert_eq!(
        rejoindre_conversation(&b, &welcome, &ik_c).unwrap_err(),
        Error::CertificatInvalide
    );
    // Le vrai : accepté (le refus n'a pas grillé le KeyPackage).
    assert!(rejoindre_conversation(&b, &welcome, &ik_a).is_ok());

    // KeyPackage dont la clé d'appareil est certifiée par une autre IK (C) que celle de la
    // demande (B) : refusé.
    let (sig, appareil) = paire(SUITE);
    let kp = kp_brut(
        SUITE,
        certifier(&cle(3), &appareil, JOUR).octets().to_vec(),
        &sig,
    );
    assert_eq!(
        creer_conversation(&a, &kp, &ik_b).unwrap_err(),
        Error::CertificatInvalide
    );
}

#[test]
fn kp_suite_0x004e_seulement() {
    let b = identite(2);
    let kp = key_package_compte(&b).unwrap();
    // MLSMessage : version (2) ‖ wire_format (2) ‖ KeyPackage : version (2) ‖ suite (2).
    assert_eq!(&kp[6..8], &[0x00, 0x4E]);
    let MlsMessageBodyIn::KeyPackage(lu) =
        MlsMessageIn::tls_deserialize_exact(&kp).unwrap().extract()
    else {
        panic!("KeyPackage attendu");
    };
    let lu = lu
        .validate(Fournisseur::default().crypto(), ProtocolVersion::Mls10)
        .unwrap();
    assert!(lu.last_resort());
    assert_eq!(lu.ciphersuite(), SUITE);
    assert_eq!(lu.life_time().not_before(), 0, "durée de vie sans horloge");
    assert_eq!(lu.life_time().not_after(), u64::MAX);
    assert_eq!(
        lu.leaf_node().signature_key().as_slice(),
        b.certificat().appareil()
    );

    // Autre suite (0x0001), credential de compte juste : refusé.
    let autre = Ciphersuite::MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519;
    let (sig, appareil) = paire(autre);
    let kp = kp_brut(
        autre,
        certifier(&cle(2), &appareil, JOUR).octets().to_vec(),
        &sig,
    );
    assert_eq!(
        creer_conversation(&identite(1), &kp, &cle(2).ik()).unwrap_err(),
        Error::MlsInvalide
    );
    // Octets quelconques : refusés.
    assert_eq!(
        creer_conversation(&identite(1), &[0; 8], &cle(2).ik()).unwrap_err(),
        Error::MlsInvalide
    );
    assert_eq!(
        rejoindre_conversation(&b, &[0; 8], &cle(1).ik()).unwrap_err(),
        Error::MlsInvalide
    );
}

/// Les salons gardent leur identité (siège ‖ nonce) : création et KeyPackage inchangés.
#[test]
fn salon_existant_inchange() {
    let cles = cles_salon(&KLien::from_bytes([1; 32]), &KMdp::from_bytes([2; 32]));
    let mut s = Salon::creer(nouvelle_identite(3, [7; 16]).unwrap(), &cles, false).unwrap();
    assert!(s.key_package(&cles).is_ok());
    assert!(Salon::creer(nouvelle_identite(0, [8; 16]).unwrap(), &cles, true).is_ok());
}

/// KeyPackage ordinaire (annuaire, tâche 6) : sans `last_resort`, même suite et même durée de vie ;
/// il ouvre une conversation, puis ses clés privées sont effacées : un second Welcome fait pour
/// lui est refusé.
#[test]
fn kp_ordinaire_usage_unique() {
    let b = identite(2);
    let ik_b = cle(2).ik();
    let kp = key_package_compte_ordinaire(&b).unwrap();
    assert_eq!(&kp[6..8], &[0x00, 0x4E]);
    let MlsMessageBodyIn::KeyPackage(lu) =
        MlsMessageIn::tls_deserialize_exact(&kp).unwrap().extract()
    else {
        panic!("KeyPackage attendu");
    };
    let lu = lu
        .validate(Fournisseur::default().crypto(), ProtocolVersion::Mls10)
        .unwrap();
    assert!(!lu.last_resort());
    assert_eq!(lu.life_time().not_before(), 0, "durée de vie sans horloge");
    assert_eq!(lu.life_time().not_after(), u64::MAX);
    assert_eq!(
        lu.leaf_node().signature_key().as_slice(),
        b.certificat().appareil()
    );

    let a = identite(1);
    let (mut ca, w1) = creer_conversation(&a, &kp, &ik_b).unwrap();
    let mut cb = rejoindre_conversation(&b, &w1, &cle(1).ik()).unwrap();
    let m = ca.envoyer(&a, b"une fois").unwrap();
    assert_eq!(cb.recevoir(&m).unwrap(), b"une fois");
    // Le même KeyPackage, servi une seconde fois (serveur malveillant) : refusé à l'entrée.
    let c = identite(3);
    let (_, w2) = creer_conversation(&c, &kp, &ik_b).unwrap();
    assert!(rejoindre_conversation(&b, &w2, &cle(3).ik()).is_err());
    // Le KeyPackage de dernier recours, lui, sert encore.
    let dr = key_package_compte(&b).unwrap();
    let (_, w3) = creer_conversation(&c, &dr, &ik_b).unwrap();
    assert!(rejoindre_conversation(&b, &w3, &cle(3).ik()).is_ok());
}
