//! Credential MLS de compte et conversation à deux (plan messagerie étape 1, tâche 2) : la
//! credential d'une feuille est le certificat d'appareil (132 octets) signé par la clé d'identité
//! du compte ; la clé de signature MLS est la clé d'appareil certifiée, jamais `IK`.
use openmls::prelude::tls_codec::{Deserialize as _, Serialize as _};
use openmls::prelude::*;
use openmls_basic_credential::SignatureKeyPair;
use shhdrop_core::KLien;
use shhdrop_core::KMdp;
use shhdrop_salon::{
    CleIdentite, Conversation, EN_TETE4_CONTROLE, EnTete4, Error, Fournisseur, IdentiteCompte,
    MAX_CHARGE, Minuteur, Recu, Salon, TAILLE_CERTIFICAT, certifier, cles_boite, cles_salon,
    creer_conversation, jeton_lecture, key_package_compte, key_package_compte_ordinaire,
    lire_credential_compte, nouvelle_identite, ouvrir4, rejoindre_conversation, sceller_controle4,
    sceller4,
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
        .leaf_node_capabilities(Capabilities::new(
            None,
            Some(&[suite]),
            None,
            None,
            Some(&[CredentialType::Basic]),
        ))
        .build(suite, &f, sig, cwk)
        .unwrap();
    MlsMessageOut::from(kp.key_package().clone())
        .tls_serialize_detached()
        .unwrap()
}

fn msg(m: &[u8]) -> Recu {
    Recu::Message {
        donnees: zeroize::Zeroizing::new(m.to_vec()),
        minuteur: None,
    }
}

/// Message reçu par trame : il porte le minuteur scellé de la trame.
fn msg_trame(m: &[u8], minuteur: Minuteur) -> Recu {
    Recu::Message {
        donnees: zeroize::Zeroizing::new(m.to_vec()),
        minuteur: Some(minuteur),
    }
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
    assert_eq!(cb.recevoir(&m), Ok(msg(b"bonjour")));
    let r = cb.envoyer(&b, b"salut").unwrap();
    assert_eq!(ca.recevoir(&r), Ok(msg(b"salut")));
    // Envoyer avec une autre identité que celle de sa feuille : refusé.
    assert_eq!(ca.envoyer(&b, b"x").unwrap_err(), Error::NonMembre);

    // KeyPackage de dernier recours : le même sert une seconde conversation.
    let c = identite(3);
    let (mut cc, welcome2) = creer_conversation(&c, &kp_b, &ik_b).unwrap();
    let mut cb2 = rejoindre_conversation(&b, &welcome2, &cle(3).ik()).unwrap();
    let m = cc.envoyer(&c, b"autre").unwrap();
    assert_eq!(cb2.recevoir(&m), Ok(msg(b"autre")));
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
fn kp_suite_0x0011_seulement() {
    let b = identite(2);
    let kp = key_package_compte(&b).unwrap();
    // MLSMessage : version (2) ‖ wire_format (2) ‖ KeyPackage : version (2) ‖ suite (2).
    assert_eq!(&kp[6..8], &[0x00, 0x11]);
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
        Error::SuiteRefusee
    );
    // Ancien code de la même suite (0x004E, OpenMLS 0.9, retiré le 24 décembre 2026) : OpenMLS
    // ne le connaît plus, le KeyPackage est refusé à la lecture, avant toute signature.
    let mut ancien = key_package_compte(&b).unwrap();
    ancien[7] = 0x4E;
    assert_eq!(
        creer_conversation(&identite(1), &ancien, &cle(2).ik()).unwrap_err(),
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
    assert_eq!(&kp[6..8], &[0x00, 0x11]);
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
    assert_eq!(cb.recevoir(&m), Ok(msg(b"une fois")));
    // Le même KeyPackage, servi une seconde fois (serveur malveillant) : refusé à l'entrée.
    let c = identite(3);
    let (_, w2) = creer_conversation(&c, &kp, &ik_b).unwrap();
    assert!(rejoindre_conversation(&b, &w2, &cle(3).ik()).is_err());
    // Le KeyPackage de dernier recours, lui, sert encore.
    let dr = key_package_compte(&b).unwrap();
    let (_, w3) = creer_conversation(&c, &dr, &ik_b).unwrap();
    assert!(rejoindre_conversation(&b, &w3, &cle(3).ik()).is_ok());
}

/// Renouvellement des KeyPackages (plan du transport, tâche 10) : seules les clés privées des
/// KeyPackages gardés restent dans l'identité, exportée puis relue ; un Welcome fait pour un
/// KeyPackage retiré (ordinaire ou de dernier recours) est refusé, ceux des gardés s'ouvrent.
#[test]
fn key_packages_elagues() {
    let b = identite(2);
    let ik_b = cle(2).ik();
    let vieux = [
        key_package_compte(&b).unwrap(),
        key_package_compte_ordinaire(&b).unwrap(),
    ];
    let neufs = [
        key_package_compte(&b).unwrap(),
        key_package_compte_ordinaire(&b).unwrap(),
    ];
    let avant = b.exporter().unwrap().len();
    b.garder_key_packages(&[&neufs[0], &neufs[1]]).unwrap();
    let b = IdentiteCompte::importer(&b.exporter().unwrap()).unwrap();
    assert!(b.exporter().unwrap().len() < avant);
    let c = identite(3);
    for kp in &vieux {
        let (_, w) = creer_conversation(&c, kp, &ik_b).unwrap();
        assert!(rejoindre_conversation(&b, &w, &cle(3).ik()).is_err());
    }
    for kp in &neufs {
        let (_, w) = creer_conversation(&c, kp, &ik_b).unwrap();
        assert!(rejoindre_conversation(&b, &w, &cle(3).ik()).is_ok());
    }
    // Un octet faux : refus, rien n'est retiré.
    let mut faux = neufs[1].clone();
    faux[20] ^= 1;
    assert!(b.garder_key_packages(&[&faux]).is_err());
    let (_, w) = creer_conversation(&c, &neufs[0], &ik_b).unwrap();
    assert!(rejoindre_conversation(&b, &w, &cle(3).ik()).is_ok());
}

// ------------------------------------------------- étape 2 : Commits et trames (tâche 3)

fn deux() -> (IdentiteCompte, IdentiteCompte, Conversation, Conversation) {
    let (a, b) = (identite(1), identite(2));
    let kp_b = key_package_compte(&b).unwrap();
    let (ca, w) = creer_conversation(&a, &kp_b, &cle(2).ik()).unwrap();
    let cb = rejoindre_conversation(&b, &w, &cle(1).ik()).unwrap();
    (a, b, ca, cb)
}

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

/// Le Commit `c` relu par son auteur puis reçu par l'autre (ordre de la boîte).
fn appliquer(auteur: &mut Conversation, autre: &mut Conversation, c: &[u8]) {
    assert_eq!(auteur.recevoir(c), Ok(DE_NOUS));
    assert_eq!(autre.recevoir(c), Ok(DE_L_AUTRE));
}

fn echange(a: &IdentiteCompte, b: &IdentiteCompte, ca: &mut Conversation, cb: &mut Conversation) {
    let m = ca.envoyer(a, b"de A").unwrap();
    assert_eq!(cb.recevoir(&m), Ok(msg(b"de A")));
    let m = cb.envoyer(b, b"de B").unwrap();
    assert_eq!(ca.recevoir(&m), Ok(msg(b"de B")));
}

#[test]
fn s_conv_identique_des_deux_cotes() {
    let (a, _b, mut ca, mut cb) = deux();
    assert_eq!(ca.epoque(), 1);
    assert_eq!(cb.epoque(), 1);
    assert_eq!(ca.s_conv(), cb.s_conv());
    let s = *ca.s_conv();
    assert_eq!(ca.cles().boite(), cles_boite(&s).boite());
    assert_eq!(ca.cles().ecriture(), cb.cles().ecriture());
    // Une autre conversation entre les mêmes comptes : un autre secret.
    let (_, _, cx, _) = deux();
    assert_ne!(cx.s_conv(), &s);
    // Inchangé après une mise à jour.
    let c = ca.mettre_a_jour(&a).unwrap();
    appliquer(&mut ca, &mut cb, &c);
    assert_eq!(ca.epoque(), 2);
    assert_eq!(ca.s_conv(), &s);
    assert_eq!(cb.s_conv(), &s);
}

#[test]
fn mise_a_jour_des_deux_cotes() {
    let (a, b, mut ca, mut cb) = deux();
    let c = ca.mettre_a_jour(&a).unwrap();
    // Un seul Commit en attente à la fois.
    assert_eq!(ca.mettre_a_jour(&a), Err(Error::CommitEnCours));
    // Seulement avec l'identité de notre feuille.
    assert_eq!(cb.mettre_a_jour(&a), Err(Error::NonMembre));
    appliquer(&mut ca, &mut cb, &c);
    echange(&a, &b, &mut ca, &mut cb);
    let c = cb.mettre_a_jour(&b).unwrap();
    appliquer(&mut cb, &mut ca, &c);
    assert_eq!((ca.epoque(), cb.epoque()), (3, 3));
    assert_eq!(ca.ik_autre(), &cle(2).ik());
    assert_eq!(cb.ik_autre(), &cle(1).ik());
    echange(&a, &b, &mut ca, &mut cb);
}

/// Ordre de la boîte : Commit de A, puis Commit de B (fait à la même époque).
#[test]
fn commits_croises_premier_gagne() {
    let (a, b, mut ca, mut cb) = deux();
    let c_a = ca.mettre_a_jour(&a).unwrap();
    let c_b = cb.mettre_a_jour(&b).unwrap();
    assert_eq!(ca.recevoir(&c_a), Ok(DE_NOUS));
    assert_eq!(ca.recevoir(&c_b), Ok(Recu::Ignore));
    assert_eq!(
        cb.recevoir(&c_a),
        Ok(Recu::Commit {
            de_nous: false,
            notre_abandonne: true,
            externe: false
        })
    );
    // Le nôtre, relu après coup : d'une époque passée.
    assert_eq!(cb.recevoir(&c_b), Ok(Recu::Ignore));
    assert_eq!((ca.epoque(), cb.epoque()), (2, 2));
    echange(&a, &b, &mut ca, &mut cb);
    // B refait sa mise à jour.
    let c = cb.mettre_a_jour(&b).unwrap();
    appliquer(&mut cb, &mut ca, &c);
    echange(&a, &b, &mut ca, &mut cb);
}

#[test]
fn rejeu_ignore() {
    let (a, b, mut ca, mut cb) = deux();
    let m = ca.envoyer(&a, b"une fois").unwrap();
    assert_eq!(cb.recevoir(&m), Ok(msg(b"une fois")));
    assert_eq!(cb.recevoir(&m), Ok(Recu::Ignore));
    // Notre propre message, relu par la boîte : ignoré.
    assert_eq!(ca.recevoir(&m), Ok(Recu::Ignore));
    let c = cb.mettre_a_jour(&b).unwrap();
    appliquer(&mut cb, &mut ca, &c);
    assert_eq!(ca.recevoir(&c), Ok(Recu::Ignore));
    assert_eq!(cb.recevoir(&c), Ok(Recu::Ignore));
    echange(&a, &b, &mut ca, &mut cb);
    // Tout un lot relu dans l'ordre (rejeu du serveur) : ignoré, même loin derrière le dernier lu.
    let lot: Vec<_> = (0..10u8).map(|k| ca.envoyer(&a, &[k]).unwrap()).collect();
    for (k, m) in lot.iter().enumerate() {
        assert_eq!(cb.recevoir(m), Ok(msg(&[k as u8])));
    }
    for (k, m) in lot.iter().enumerate() {
        assert_eq!(cb.recevoir(m), Ok(Recu::Ignore), "message {k}");
    }
    echange(&a, &b, &mut ca, &mut cb);
}

/// Un message manqué n'empêche pas de lire le suivant. Un message en retard se lit encore s'il a
/// moins de 256 messages d'écart avec le dernier lu ; plus vieux, sa clé est effacée : ignoré.
#[test]
fn message_manque_ou_en_retard() {
    let (a, b, mut ca, mut cb) = deux();
    let m: Vec<_> = (0..260u16)
        .map(|k| ca.envoyer(&a, &k.to_be_bytes()).unwrap())
        .collect();
    for (k, lu) in [(3, true), (259, true), (2, false), (3, false), (4, true)] {
        let attendu = match lu {
            true => msg(&(k as u16).to_be_bytes()),
            false => Recu::Ignore,
        };
        assert_eq!(cb.recevoir(&m[k]), Ok(attendu), "message {k}");
    }
    echange(&a, &b, &mut ca, &mut cb);
}

/// A écrit avec son Commit en attente, B écrit croisé avec ce Commit : rangés après lui, les
/// deux messages (époque 1) sont lus à l'époque 2.
#[test]
fn message_epoque_precedente_lu() {
    let (a, b, mut ca, mut cb) = deux();
    let c = ca.mettre_a_jour(&a).unwrap();
    let m_a = ca.envoyer(&a, b"pendant").unwrap();
    let m_b = cb.envoyer(&b, b"croise").unwrap();
    appliquer(&mut ca, &mut cb, &c);
    assert_eq!(cb.recevoir(&m_a), Ok(msg(b"pendant")));
    assert_eq!(ca.recevoir(&m_a), Ok(Recu::Ignore));
    assert_eq!(ca.recevoir(&m_b), Ok(msg(b"croise")));
    assert_eq!(cb.recevoir(&m_b), Ok(Recu::Ignore));
}

#[test]
fn commit_ancien_ignore() {
    let (a, b, mut ca, mut cb) = deux();
    let vieux = ca.envoyer(&a, b"vieux").unwrap();
    let c1 = ca.mettre_a_jour(&a).unwrap();
    appliquer(&mut ca, &mut cb, &c1);
    let c2 = cb.mettre_a_jour(&b).unwrap();
    appliquer(&mut cb, &mut ca, &c2);
    // Commits d'époques passées, rejoués par le serveur : ignorés, sans erreur.
    assert_eq!(cb.recevoir(&c1), Ok(Recu::Ignore));
    assert_eq!(ca.recevoir(&c1), Ok(Recu::Ignore));
    // Message de l'époque 1, reçu à l'époque 3 : ignoré (plus d'une époque de retard).
    assert_eq!(cb.recevoir(&vieux), Ok(Recu::Ignore));
    assert_eq!((ca.epoque(), cb.epoque()), (3, 3));
    echange(&a, &b, &mut ca, &mut cb);
}

/// Commit découpé en plusieurs trames (rangs consécutifs), un rang rejoué au milieu.
#[test]
fn trames_recollees() {
    let (a, b, mut ca, mut cb) = deux();
    let c = ca.mettre_a_jour(&a).unwrap();
    let t = ca.sceller(EN_TETE4_CONTROLE, &c).unwrap();
    assert!(t.len() >= 2, "Commit de {} octets", c.len());
    for (i, x) in t.iter().enumerate() {
        let rang = 10 + i as u64;
        let attendu_b = if i + 1 < t.len() {
            Recu::EnCours
        } else {
            DE_L_AUTRE
        };
        let attendu_a = if i + 1 < t.len() {
            Recu::EnCours
        } else {
            DE_NOUS
        };
        assert_eq!(cb.recevoir_trame(rang, x), Ok(attendu_b));
        assert_eq!(ca.recevoir_trame(rang, x), Ok(attendu_a));
        if i == 0 {
            // Rang déjà passé du message en cours : ignoré sans l'oublier.
            assert_eq!(cb.recevoir_trame(rang, x), Ok(Recu::Ignore));
        }
    }
    assert_eq!((ca.epoque(), cb.epoque()), (2, 2));
    // Message ordinaire : une seule trame ; volatil : rang 0, jamais recollé.
    let e = EnTete4 {
        volatile: false,
        minuteur: Minuteur::UnJour,
    };
    let m = cb.envoyer(&b, b"texte").unwrap();
    let t = cb.sceller(e, &m).unwrap();
    assert_eq!(t.len(), 1);
    assert_eq!(
        ca.recevoir_trame(20, &t[0]),
        Ok(msg_trame(b"texte", Minuteur::UnJour))
    );
    let v = EnTete4 {
        volatile: true,
        minuteur: Minuteur::DesLu,
    };
    let m = cb.envoyer(&b, b"vite").unwrap();
    let t = cb.sceller(v, &m).unwrap();
    assert_eq!(
        ca.recevoir_trame(0, &t[0]),
        Ok(msg_trame(b"vite", Minuteur::DesLu))
    );
    let trente = EnTete4 {
        volatile: false,
        minuteur: Minuteur::TrenteJours,
    };
    let m = cb.envoyer(&b, b"long").unwrap();
    let t = cb.sceller(trente, &m).unwrap();
    assert_eq!(
        ca.recevoir_trame(21, &t[0]),
        Ok(msg_trame(b"long", Minuteur::TrenteJours))
    );
    // Plus d'une charge (vignette) : trois morceaux au plus, recollés ; volatil, jamais.
    let grand = vec![7; 2 * MAX_CHARGE];
    let m = cb.envoyer(&b, &grand).unwrap();
    assert_eq!(cb.sceller(v, &m), Err(Error::TropGrand));
    let t = cb.sceller(trente, &m).unwrap();
    assert_eq!(t.len(), 3);
    assert_eq!(ca.recevoir_trame(30, &t[0]), Ok(Recu::EnCours));
    assert_eq!(ca.recevoir_trame(31, &t[1]), Ok(Recu::EnCours));
    let lu = msg_trame(&grand, Minuteur::TrenteJours);
    assert_eq!(ca.recevoir_trame(32, &t[2]), Ok(lu));
    let m = cb.envoyer(&b, &[0; 3 * MAX_CHARGE]).unwrap();
    assert_eq!(cb.sceller(trente, &m), Err(Error::TropGrand));
    // Trame d'une autre conversation : corrompue.
    let (x, _, mut cx, _) = deux();
    let m = cx.envoyer(&x, b"x").unwrap();
    let t = cx.sceller(e, &m).unwrap();
    assert_eq!(ca.recevoir_trame(22, &t[0]), Err(Error::TrameCorrompue));
}

const UN_JOUR: EnTete4 = EnTete4 {
    volatile: false,
    minuteur: Minuteur::UnJour,
};

/// L'en-tête suit le contenu : Commit en trames de contrôle seulement (donc jamais volatil),
/// message applicatif jamais en contrôle ; à l'envoi comme à la réception.
#[test]
fn en_tete_selon_contenu() {
    let (a, b, mut ca, mut cb) = deux();
    let volatil = EnTete4 {
        volatile: true,
        minuteur: Minuteur::DesLu,
    };
    let c = ca.mettre_a_jour(&a).unwrap();
    let m = cb.envoyer(&b, b"texte").unwrap();
    for e in [UN_JOUR, volatil] {
        assert_eq!(ca.sceller(e, &c), Err(Error::EnTeteInvalide));
    }
    assert_eq!(
        cb.sceller(EN_TETE4_CONTROLE, &m),
        Err(Error::EnTeteInvalide)
    );

    // Message applicatif en trame de contrôle : refusé.
    let t = sceller_controle4(cb.cles(), &m).unwrap();
    assert_eq!(ca.recevoir_trame(10, &t[0]), Err(Error::EnTeteInvalide));
    // Commit dont la dernière trame n'est pas de contrôle : refusé, rien n'est appliqué.
    let t = ca.sceller(EN_TETE4_CONTROLE, &c).unwrap();
    let n = t.len();
    let (_, fin) = ouvrir4(ca.cles(), &t[n - 1]).unwrap();
    let fausse = sceller4(ca.cles(), UN_JOUR, &fin[..]).unwrap();
    for (i, x) in t[..n - 1].iter().enumerate() {
        assert_eq!(cb.recevoir_trame(20 + i as u64, x), Ok(Recu::EnCours));
    }
    let r = cb.recevoir_trame(20 + n as u64 - 1, &fausse);
    assert_eq!(r, Err(Error::EnTeteInvalide));
    assert_eq!(cb.epoque(), 1);
    // Les vraies trames, rangées ensuite : appliquées.
    for (i, x) in t.iter().enumerate() {
        let attendu = if i + 1 < n { Recu::EnCours } else { DE_L_AUTRE };
        assert_eq!(cb.recevoir_trame(40 + i as u64, x), Ok(attendu));
        let attendu = if i + 1 < n { Recu::EnCours } else { DE_NOUS };
        assert_eq!(ca.recevoir_trame(40 + i as u64, x), Ok(attendu));
    }
    echange(&a, &b, &mut ca, &mut cb);
}

/// Morceau d'un message de contrôle dans une trame qui n'est pas de contrôle (rangée ou
/// volatile) : refusé tout de suite, jamais recollé ; le Commit entier suit ensuite.
#[test]
fn morceau_volatile_refuse() {
    let (a, _, mut ca, mut cb) = deux();
    let c = ca.mettre_a_jour(&a).unwrap();
    let t = ca.sceller(EN_TETE4_CONTROLE, &c).unwrap();
    let (_, debut) = ouvrir4(ca.cles(), &t[0]).unwrap();
    let volatil = EnTete4 {
        volatile: true,
        minuteur: Minuteur::DesLu,
    };
    let x = sceller4(ca.cles(), volatil, &debut[..]).unwrap();
    assert_eq!(cb.recevoir_trame(0, &x), Err(Error::EnTeteInvalide));
    for (i, x) in t.iter().enumerate() {
        let attendu = if i + 1 < t.len() {
            Recu::EnCours
        } else {
            DE_L_AUTRE
        };
        assert_eq!(cb.recevoir_trame(20 + i as u64, x), Ok(attendu));
    }
    assert_eq!(cb.epoque(), 2);
}

/// Jetons de lecture : celui de notre feuille chez nous est `lecture_autre` chez l'autre.
#[test]
fn jetons_de_lecture() {
    let (a, b, ca, cb) = deux();
    assert_eq!(
        ca.lecture().unwrap(),
        jeton_lecture(ca.s_conv(), a.certificat().appareil())
    );
    assert_eq!(ca.lecture().unwrap(), cb.lecture_autre());
    assert_eq!(cb.lecture().unwrap(), ca.lecture_autre());
    assert_eq!(
        cb.lecture().unwrap(),
        jeton_lecture(cb.s_conv(), b.certificat().appareil())
    );
    assert_ne!(ca.lecture().unwrap(), cb.lecture().unwrap());
}

const VECTEUR: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../vectors/retrogradation-v1.json"
);

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}

/// Rétrogradation : toute autre suite que 0x0011 est refusée, avant la credential.
#[test]
fn retrogradation_refusee() {
    let a = identite(1);
    let ancienne = Ciphersuite::MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519;
    // KeyPackage 0x0001 au certificat de B (vecteur, servi par les tests de bout en bout) ; un
    // KeyPackage est aléatoire : tiré une fois (SHH_GEN_RETROGRADATION=1, fichier effacé), puis
    // gardé.
    let graine_b = shhdrop_core::kdf::sha256(b"shhgone/vecteurs/retrogradation-v1/graine-b");
    let cle_b = CleIdentite::depuis_graine(&graine_b);
    if std::env::var_os("SHH_GEN_RETROGRADATION").is_some()
        && !std::path::Path::new(VECTEUR).exists()
    {
        let (sig, appareil) = paire(ancienne);
        let kp = kp_brut(
            ancienne,
            certifier(&cle_b, &appareil, JOUR).octets().to_vec(),
            &sig,
        );
        let v = serde_json::json!({
            "about": "KeyPackage MLS d'une autre suite (0x0001) au certificat valide de B (plan de l'étape 2, tâche 3 ; servi par une réponse d'annuaire interceptée, tâche 11), produit par le moteur Rust (engine/salon/tests/compte_mls.rs, écrit seulement si le fichier manque). Clé d'identité de B : graine = SHA-256(UTF-8(« shhgone/vecteurs/retrogradation-v1/graine-b »)). Le KeyPackage est aléatoire (clé d'appareil, clé HPKE) : tiré une fois, puis gardé. Toute création de conversation avec lui doit échouer avec « suite_refusee », suite lue avant la credential. Hex minuscule ; voir engine/vectors/README.md.",
            "graine_b": hex(&graine_b),
            "ik_b": hex(&cle_b.ik()),
            "jour": JOUR,
            "key_package": hex(&kp),
            "erreur": "suite_refusee",
        });
        let mut t = serde_json::to_string_pretty(&v).unwrap();
        t.push('\n');
        std::fs::write(VECTEUR, t).unwrap();
    }
    let v: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(VECTEUR).expect("retrogradation-v1.json"))
            .unwrap();
    assert_eq!(v["ik_b"], hex(&cle_b.ik()));
    let kp = unhex(v["key_package"].as_str().unwrap());
    assert_eq!(&kp[6..8], &[0x00, 0x01]);
    assert_eq!(
        creer_conversation(&a, &kp, &cle_b.ik())
            .unwrap_err()
            .to_string(),
        v["erreur"]
    );

    // Welcome d'un groupe 0x0001 : refusé, suite lue avant tout.
    let b = identite(2);
    let f = Fournisseur::default();
    let (sig_x, cle_x) = paire(ancienne);
    let cwk = CredentialWithKey {
        credential: BasicCredential::new(cle_x.to_vec()).into(),
        signature_key: sig_x.public().into(),
    };
    let config = MlsGroupCreateConfig::builder()
        .ciphersuite(ancienne)
        .use_ratchet_tree_extension(true)
        .build();
    let mut g = MlsGroup::new(&f, &sig_x, &config, cwk).unwrap();
    let (sig_y, cle_y) = paire(ancienne);
    let kp_y = KeyPackage::builder()
        .build(
            ancienne,
            &f,
            &sig_y,
            CredentialWithKey {
                credential: BasicCredential::new(cle_y.to_vec()).into(),
                signature_key: sig_y.public().into(),
            },
        )
        .unwrap();
    let (_, w, _) = g
        .add_members(&f, &sig_x, &[kp_y.key_package().clone()])
        .unwrap();
    g.merge_pending_commit(&f).unwrap();
    let w = w.tls_serialize_detached().unwrap();
    assert_eq!(
        rejoindre_conversation(&b, &w, &cle(1).ik()).unwrap_err(),
        Error::SuiteRefusee
    );

    // Message applicatif d'un autre groupe en 0x0001 : refusé (identifiant de groupe), jamais lu.
    let (_, _, mut ca, _) = deux();
    let m = g
        .create_message(&f, &sig_x, b"ancien")
        .unwrap()
        .tls_serialize_detached()
        .unwrap();
    assert_eq!(ca.recevoir(&m), Err(Error::MlsInvalide));

    // Nos KeyPackages n'annoncent que 0x0011.
    for kp in [
        key_package_compte(&b).unwrap(),
        key_package_compte_ordinaire(&b).unwrap(),
    ] {
        let MlsMessageBodyIn::KeyPackage(lu) =
            MlsMessageIn::tls_deserialize_exact(&kp).unwrap().extract()
        else {
            panic!("KeyPackage attendu");
        };
        let lu = lu
            .validate(Fournisseur::default().crypto(), ProtocolVersion::Mls10)
            .unwrap();
        assert_eq!(lu.ciphersuite(), SUITE);
        assert_eq!(
            lu.leaf_node().capabilities().ciphersuites(),
            &[SUITE.into()]
        );
    }
}
