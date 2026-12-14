//! Credential MLS de compte et conversation à deux (conception messagerie 2026-12-14 §5, §10 ;
//! plan étape 1, tâche 2). À part de `groupe.rs` (salons : identité siège ‖ nonce, trames,
//! politique), dont seules les briques communes sont reprises (suite, durée de vie sans horloge,
//! lecture des KeyPackages et des messages MLS).
//!
//! **Credential** : `BasicCredential` dont l'identité est le certificat d'appareil (132 octets,
//! `identite.rs`), et dont la clé de signature MLS est la clé d'appareil certifiée, tirée au hasard
//! pour chaque `IdentiteCompte`. La clé d'identité `IK` ne signe jamais rien dans MLS : elle ne
//! signe que le certificat. Une feuille n'est admise que si son certificat est valide, que sa clé
//! de signature est la clé d'appareil certifiée et que l'`IK` certifiante est celle attendue par
//! l'appelant (celle de la demande de contact, point d'attention 3 du plan).
//!
//! **Conversation** : groupe MLS de deux membres exactement, suite 0x004E, `PURE_CIPHERTEXT`,
//! arbre dans le Welcome, identifiant de groupe tiré au hasard (32 octets). À cette étape, seuls
//! des messages applicatifs y passent : tout Commit ou proposition reçu est refusé sans être
//! gardé ni fusionné.
use openmls::prelude::tls_codec::Serialize as _;
use openmls::prelude::*;
use openmls_basic_credential::SignatureKeyPair;

use crate::error::{Error, Result};
use crate::groupe::{
    SUITE, erreur_reception, lire_key_package, lire_mls, serialiser, vie_sans_horloge,
};
use crate::identite::{Certificat, CleIdentite, TAILLE_CERTIFICAT, certifier, lire_certificat};
use crate::stockage::Fournisseur;

/// Taille de l'identifiant d'un groupe de conversation (aléatoire).
const TAILLE_ID_CONVERSATION: usize = 32;

/// Capacités des feuilles de compte : la suite 0x004E seulement, et `extensions` (dernier recours
/// pour le KeyPackage). Aucune extension des salons (nom, v4) : un groupe de conversation n'est
/// jamais un salon.
fn capacites_compte(extensions: &[ExtensionType]) -> Capabilities {
    Capabilities::new(None, Some(&[SUITE]), Some(extensions), None, None)
}

/// Identité MLS d'un appareil du compte : paire Ed25519 tirée au hasard (clé d'appareil), son
/// certificat signé par `IK`, et le stockage des clés privées de ses KeyPackages (en mémoire). La
/// clé privée (`SignatureKeyPair`, `SecretVLBytes`) est effacée à la destruction par `tls_codec`.
pub struct IdentiteCompte {
    signataire: SignatureKeyPair,
    certificat: Certificat,
    fournisseur: Fournisseur,
}

impl IdentiteCompte {
    /// Nouvelle clé d'appareil (aléa du système), certifiée par `cle` pour le jour `jour` (jour
    /// du serveur depuis le 1er janvier 1970 UTC, jamais l'horloge de l'appareil).
    pub fn nouvelle(cle: &CleIdentite, jour: u32) -> Result<Self> {
        let signataire =
            SignatureKeyPair::new(SUITE.signature_algorithm()).map_err(|_| Error::MlsInterne)?;
        let appareil: [u8; 32] = signataire
            .public()
            .try_into()
            .map_err(|_| Error::MlsInterne)?;
        let certificat = certifier(cle, &appareil, jour);
        Ok(IdentiteCompte {
            signataire,
            certificat,
            fournisseur: Fournisseur::default(),
        })
    }

    /// Certificat de la clé d'appareil (public).
    pub fn certificat(&self) -> &Certificat {
        &self.certificat
    }

    /// Credential MLS : `BasicCredential` = certificat (132 octets), `signature_key` = clé
    /// d'appareil.
    fn credential(&self) -> CredentialWithKey {
        CredentialWithKey {
            credential: BasicCredential::new(self.certificat.octets().to_vec()).into(),
            signature_key: self.signataire.public().into(),
        }
    }
}

impl core::fmt::Debug for IdentiteCompte {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str("IdentiteCompte(…)")
    }
}

/// Lit la credential d'une feuille de compte. Refus (`CertificatInvalide`, sans détail) :
/// credential autre que basique, certificat faux (`lire_certificat`), ou clé d'appareil
/// certifiée différente de `cle_signature` (la clé de signature MLS de la feuille). L'`IK` n'est
/// pas comparée ici : l'appelant la compare à celle qu'il attend.
pub fn lire_credential_compte(c: &Credential, cle_signature: &[u8]) -> Result<Certificat> {
    if c.credential_type() != CredentialType::Basic {
        return Err(Error::CertificatInvalide);
    }
    let basique = BasicCredential::try_from(c.clone()).map_err(|_| Error::CertificatInvalide)?;
    if basique.identity().len() != TAILLE_CERTIFICAT {
        return Err(Error::CertificatInvalide);
    }
    let certificat = lire_certificat(basique.identity())?;
    if certificat.appareil().as_slice() != cle_signature {
        return Err(Error::CertificatInvalide);
    }
    Ok(certificat)
}

/// Certificat d'une feuille, vérifié et d'`IK` égale à `ik_attendue`.
fn certificat_attendu(
    credential: &Credential,
    cle_signature: &[u8],
    ik_attendue: &[u8; 32],
) -> Result<Certificat> {
    let c = lire_credential_compte(credential, cle_signature)?;
    if c.ik() != ik_attendue {
        return Err(Error::CertificatInvalide);
    }
    Ok(c)
}

/// KeyPackage de dernier recours (comme `Salon::key_package`) : OpenMLS ne l'efface pas au
/// premier Welcome lu, il sert à plusieurs demandes et un faux Welcome ne le grille pas. Ses clés
/// privées restent dans `id`. Octets MLS (`MLSMessage`), suite 0x004E, durée de vie sans horloge.
pub fn key_package_compte(id: &IdentiteCompte) -> Result<Vec<u8>> {
    construire_key_package(id, true)
}

/// KeyPackage ordinaire (à usage unique) : publié d'avance avec celui de dernier recours, rendu
/// une seule fois par l'annuaire (recherche ou QR), puis effacé du serveur ; OpenMLS efface ses
/// clés privées de `id` au premier Welcome lu. Mêmes octets MLS, suite et durée de vie que
/// `key_package_compte`, sans l'extension `last_resort`.
pub fn key_package_compte_ordinaire(id: &IdentiteCompte) -> Result<Vec<u8>> {
    construire_key_package(id, false)
}

fn construire_key_package(id: &IdentiteCompte, dernier_recours: bool) -> Result<Vec<u8>> {
    let mut b = KeyPackage::builder().key_package_lifetime(vie_sans_horloge());
    b = if dernier_recours {
        b.leaf_node_capabilities(capacites_compte(&[ExtensionType::LastResort]))
            .mark_as_last_resort()
    } else {
        b.leaf_node_capabilities(capacites_compte(&[]))
    };
    let paquet = b
        .build(SUITE, &id.fournisseur, &id.signataire, id.credential())
        .map_err(|_| Error::MlsInterne)?;
    serialiser(&MlsMessageOut::from(paquet.key_package().clone()))
}

/// Conversation à deux d'un compte : groupe MLS, avec le certificat de l'autre membre.
pub struct Conversation {
    fournisseur: Fournisseur,
    groupe: MlsGroup,
    autre: Certificat,
}

impl core::fmt::Debug for Conversation {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str("Conversation(…)")
    }
}

/// Crée la conversation avec le titulaire du KeyPackage `kp_autre`, dont la feuille doit être
/// certifiée par `ik_attendue` ; rend la conversation et le Welcome (octets MLS) à lui remettre.
/// Refus : octets illisibles, autre suite ou durée de vie, KeyPackage de notre propre clé
/// d'appareil (`MlsInvalide`) ; credential fausse, d'une autre `IK`, ou `ik_attendue` égale à
/// notre `IK` (`CertificatInvalide`).
pub fn creer_conversation(
    id: &IdentiteCompte,
    kp_autre: &[u8],
    ik_attendue: &[u8; 32],
) -> Result<(Conversation, Vec<u8>)> {
    // Conversation avec soi-même (autre appareil du même compte compris) : refusée ; « Notes
    // pour moi » est une fonction à part.
    if ik_attendue == id.certificat.ik() {
        return Err(Error::CertificatInvalide);
    }
    let fournisseur = Fournisseur::default();
    let MlsMessageBodyIn::KeyPackage(kp) = lire_mls(kp_autre)? else {
        return Err(Error::MlsInvalide);
    };
    let kp = lire_key_package(kp, kp_autre, fournisseur.crypto())?;
    let feuille = kp.leaf_node();
    let autre = certificat_attendu(
        feuille.credential(),
        feuille.signature_key().as_slice(),
        ik_attendue,
    )?;
    let mut gid = [0u8; TAILLE_ID_CONVERSATION];
    getrandom::fill(&mut gid).map_err(|_| Error::MlsInterne)?;
    let config = MlsGroupCreateConfig::builder()
        .lifetime(vie_sans_horloge())
        .ciphersuite(SUITE)
        .capabilities(capacites_compte(&[]))
        .use_ratchet_tree_extension(true)
        .wire_format_policy(PURE_CIPHERTEXT_WIRE_FORMAT_POLICY)
        .max_past_epochs(1)
        .build();
    let mut groupe = MlsGroup::new_with_group_id(
        &fournisseur,
        &id.signataire,
        &config,
        GroupId::from_slice(&gid),
        id.credential(),
    )
    .map_err(|_| Error::MlsInterne)?;
    // Même clé d'appareil des deux côtés (son propre KeyPackage) : refusé par OpenMLS.
    let (_commit, welcome, _) = groupe
        .add_members(&fournisseur, &id.signataire, &[kp])
        .map_err(|_| Error::MlsInvalide)?;
    groupe
        .merge_pending_commit(&fournisseur)
        .map_err(|_| Error::MlsInterne)?;
    let welcome = welcome
        .tls_serialize_detached()
        .map_err(|_| Error::MlsInterne)?;
    Ok((
        Conversation {
            fournisseur,
            groupe,
            autre,
        },
        welcome,
    ))
}

/// Entre dans la conversation par un Welcome fait pour un KeyPackage de `id`. Refus
/// (`MlsInvalide`) : octets illisibles, Welcome d'une autre suite ou pour un autre KeyPackage,
/// identifiant de groupe d'une autre taille, extensions de contexte, autre chose que deux
/// membres dont nous ; credential de l'autre membre fausse ou d'une autre `IK` que `ik_attendue`
/// (`CertificatInvalide`), ou `ik_attendue` égale à notre `IK` (`CertificatInvalide`). Un refus ne grille pas le KeyPackage (dernier recours).
pub fn rejoindre_conversation(
    id: &IdentiteCompte,
    welcome: &[u8],
    ik_attendue: &[u8; 32],
) -> Result<Conversation> {
    // Conversation avec soi-même (autre appareil du même compte compris) : refusée ; « Notes
    // pour moi » est une fonction à part.
    if ik_attendue == id.certificat.ik() {
        return Err(Error::CertificatInvalide);
    }
    let MlsMessageBodyIn::Welcome(welcome) = lire_mls(welcome)? else {
        return Err(Error::MlsInvalide);
    };
    // Suite contrôlée avant toute vérification de signature.
    if welcome.ciphersuite() != SUITE {
        return Err(Error::MlsInvalide);
    }
    let config = MlsGroupJoinConfig::builder()
        .use_ratchet_tree_extension(true)
        .wire_format_policy(PURE_CIPHERTEXT_WIRE_FORMAT_POLICY)
        .max_past_epochs(1)
        .build();
    // Les clés privées du KeyPackage sont lues dans le stockage de `id` ; l'état du groupe est
    // rangé dans celui de la conversation.
    let prepare = StagedWelcome::new_from_welcome(&id.fournisseur, &config, welcome, None)
        .map_err(|_| Error::MlsInvalide)?;
    let contexte = prepare.group_context();
    if contexte.ciphersuite() != SUITE
        || contexte.group_id().as_slice().len() != TAILLE_ID_CONVERSATION
        || contexte.extensions().iter().next().is_some()
    {
        return Err(Error::MlsInvalide);
    }
    let membres: Vec<Member> = prepare.members().collect();
    let nous = prepare.own_leaf_index();
    if membres.len() != 2 {
        return Err(Error::MlsInvalide);
    }
    let mut autre = None;
    for m in &membres {
        if m.index == nous {
            if m.signature_key != id.signataire.public()
                || m.credential != id.credential().credential
            {
                return Err(Error::MlsInvalide);
            }
        } else {
            autre = Some(certificat_attendu(
                &m.credential,
                &m.signature_key,
                ik_attendue,
            )?);
        }
    }
    let autre = autre.ok_or(Error::MlsInvalide)?;
    let fournisseur = Fournisseur::default();
    let groupe = prepare
        .into_group(&fournisseur)
        .map_err(|_| Error::MlsInterne)?;
    Ok(Conversation {
        fournisseur,
        groupe,
        autre,
    })
}

impl Conversation {
    /// `IK` de l'autre membre (celle attendue à la création ou à l'entrée).
    pub fn ik_autre(&self) -> &[u8; 32] {
        self.autre.ik()
    }

    /// Chiffre un message applicatif (octets MLS, `PrivateMessage`). `id` doit être l'identité
    /// de notre feuille, sinon `NonMembre`.
    pub fn envoyer(&mut self, id: &IdentiteCompte, donnees: &[u8]) -> Result<Vec<u8>> {
        let nous = self.groupe.own_leaf_node().ok_or(Error::NonMembre)?;
        if nous.signature_key().as_slice() != id.signataire.public() {
            return Err(Error::NonMembre);
        }
        let m = self
            .groupe
            .create_message(&self.fournisseur, &id.signataire, donnees)
            .map_err(|_| Error::MlsInterne)?;
        serialiser(&m)
    }

    /// Déchiffre un message applicatif de l'autre membre. Tout autre contenu (Commit,
    /// proposition, message en clair, autre groupe) est refusé (`MlsInvalide`) sans être gardé.
    pub fn recevoir(&mut self, mls: &[u8]) -> Result<Vec<u8>> {
        let MlsMessageBodyIn::PrivateMessage(p) = lire_mls(mls)? else {
            return Err(Error::MlsInvalide);
        };
        let protocole = ProtocolMessage::from(p);
        if protocole.content_type() != ContentType::Application
            || protocole.group_id() != self.groupe.group_id()
        {
            return Err(Error::MlsInvalide);
        }
        let traite = self
            .groupe
            .process_message(&self.fournisseur, protocole)
            .map_err(erreur_reception)?;
        if !matches!(traite.sender(), Sender::Member(i) if *i != self.groupe.own_leaf_index()) {
            return Err(Error::MlsInvalide);
        }
        match traite.into_content() {
            ProcessedMessageContent::ApplicationMessage(a) => Ok(a.into_bytes()),
            _ => Err(Error::MlsInvalide),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::identite::CleIdentite;

    const JOUR: u32 = 20_436;

    fn cle(n: u8) -> CleIdentite {
        CleIdentite::depuis_graine(&[n; 32])
    }

    fn identite(n: u8) -> IdentiteCompte {
        IdentiteCompte::nouvelle(&cle(n), JOUR).unwrap()
    }

    fn paire() -> SignatureKeyPair {
        SignatureKeyPair::new(SUITE.signature_algorithm()).unwrap()
    }

    fn cwk(credential: Vec<u8>, sig: &SignatureKeyPair) -> CredentialWithKey {
        CredentialWithKey {
            credential: BasicCredential::new(credential).into(),
            signature_key: sig.public().into(),
        }
    }

    fn kp(octets: &[u8]) -> KeyPackage {
        let MlsMessageBodyIn::KeyPackage(k) = lire_mls(octets).unwrap() else {
            panic!("KeyPackage attendu");
        };
        lire_key_package(k, octets, Fournisseur::default().crypto()).unwrap()
    }

    /// Welcome d'un groupe fait directement par OpenMLS (hors `creer_conversation`) : créateur de
    /// credential et de clé choisies, membres ajoutés, extensions de contexte données.
    fn welcome_brut(
        createur: CredentialWithKey,
        sig: &SignatureKeyPair,
        membres: &[KeyPackage],
        extensions: Option<Extensions<GroupContext>>,
    ) -> Vec<u8> {
        let f = Fournisseur::default();
        let mut c = MlsGroupCreateConfig::builder()
            .lifetime(vie_sans_horloge())
            .ciphersuite(SUITE)
            .capabilities(capacites_compte(&[]))
            .use_ratchet_tree_extension(true)
            .wire_format_policy(PURE_CIPHERTEXT_WIRE_FORMAT_POLICY);
        if let Some(e) = extensions {
            c = c.with_group_context_extensions(e);
        }
        let mut g = MlsGroup::new_with_group_id(
            &f,
            sig,
            &c.build(),
            GroupId::from_slice(&[7; TAILLE_ID_CONVERSATION]),
            createur,
        )
        .unwrap();
        let (_, w, _) = g.add_members(&f, sig, membres).unwrap();
        w.tls_serialize_detached().unwrap()
    }

    fn deux() -> (IdentiteCompte, IdentiteCompte, Conversation, Conversation) {
        let (a, b) = (identite(1), identite(2));
        let kp_b = key_package_compte(&b).unwrap();
        let (ca, w) = creer_conversation(&a, &kp_b, &cle(2).ik()).unwrap();
        let cb = rejoindre_conversation(&b, &w, &cle(1).ik()).unwrap();
        (a, b, ca, cb)
    }

    /// `recevoir` refuse tout Commit et toute proposition, sans rien garder ni fusionner.
    #[test]
    fn commit_et_proposition_refuses() {
        let (_a, b, mut ca, mut cb) = deux();
        let epoque = ca.groupe.epoch();
        let p = cb
            .groupe
            .propose_self_update(
                &cb.fournisseur,
                &b.signataire,
                LeafNodeParameters::default(),
            )
            .unwrap()
            .0;
        let p = p.tls_serialize_detached().unwrap();
        assert_eq!(ca.recevoir(&p), Err(Error::MlsInvalide));
        cb.groupe
            .clear_pending_proposals(cb.fournisseur.storage())
            .unwrap();
        let c = cb
            .groupe
            .self_update(
                &cb.fournisseur,
                &b.signataire,
                LeafNodeParameters::default(),
            )
            .unwrap();
        let c = c.commit().tls_serialize_detached().unwrap();
        assert_eq!(ca.recevoir(&c), Err(Error::MlsInvalide));
        assert_eq!(ca.groupe.epoch(), epoque);
        assert_eq!(ca.groupe.pending_proposals().count(), 0);
        assert!(ca.groupe.pending_commit().is_none());
    }

    /// Entrée : feuille du créateur au certificat faux ou d'une autre clé d'appareil.
    #[test]
    fn welcome_createur_certificat_faux() {
        let b = identite(2);
        let ik_a = cle(1).ik();
        let sig = paire();
        let appareil: [u8; 32] = sig.public().try_into().unwrap();
        let cert = certifier(&cle(1), &appareil, JOUR).octets();
        let mut faux = cert;
        faux[TAILLE_CERTIFICAT - 1] ^= 1;
        let kp_b = kp(&key_package_compte(&b).unwrap());
        let w = welcome_brut(
            cwk(faux.to_vec(), &sig),
            &sig,
            std::slice::from_ref(&kp_b),
            None,
        );
        assert_eq!(
            rejoindre_conversation(&b, &w, &ik_a).unwrap_err(),
            Error::CertificatInvalide
        );
        let autre: [u8; 32] = paire().public().try_into().unwrap();
        let cert_autre = certifier(&cle(1), &autre, JOUR).octets();
        let w = welcome_brut(
            cwk(cert_autre.to_vec(), &sig),
            &sig,
            std::slice::from_ref(&kp_b),
            None,
        );
        assert_eq!(
            rejoindre_conversation(&b, &w, &ik_a).unwrap_err(),
            Error::CertificatInvalide
        );
        // Témoin : le même Welcome avec le bon certificat est accepté.
        let w = welcome_brut(cwk(cert.to_vec(), &sig), &sig, &[kp_b], None);
        assert!(rejoindre_conversation(&b, &w, &ik_a).is_ok());
    }

    /// Entrée : groupe de trois membres refusé.
    #[test]
    fn welcome_trois_membres() {
        let (a, b, c) = (identite(1), identite(2), identite(3));
        let kps = [
            kp(&key_package_compte(&b).unwrap()),
            kp(&key_package_compte(&c).unwrap()),
        ];
        let w = welcome_brut(a.credential(), &a.signataire, &kps, None);
        assert_eq!(
            rejoindre_conversation(&b, &w, &cle(1).ik()).unwrap_err(),
            Error::MlsInvalide
        );
    }

    /// Entrée : extensions de contexte refusées (ici `RequiredCapabilities` vide).
    #[test]
    fn welcome_extensions_contexte() {
        let (a, b) = (identite(1), identite(2));
        let kp_b = kp(&key_package_compte(&b).unwrap());
        let e = Extensions::single(Extension::RequiredCapabilities(
            RequiredCapabilitiesExtension::new(&[], &[], &[]),
        ))
        .unwrap();
        let w = welcome_brut(a.credential(), &a.signataire, &[kp_b], Some(e));
        assert_eq!(
            rejoindre_conversation(&b, &w, &cle(1).ik()).unwrap_err(),
            Error::MlsInvalide
        );
    }

    /// Entrée : notre feuille n'est pas celle de notre identité (KeyPackage rangé dans notre
    /// stockage mais signé par une autre clé, avec une autre credential).
    #[test]
    fn welcome_feuille_pas_la_notre() {
        let (a, b) = (identite(1), identite(2));
        let sig = paire();
        let appareil: [u8; 32] = sig.public().try_into().unwrap();
        let cert = certifier(&cle(2), &appareil, JOUR).octets().to_vec();
        let paquet = KeyPackage::builder()
            .key_package_lifetime(vie_sans_horloge())
            .leaf_node_capabilities(capacites_compte(&[ExtensionType::LastResort]))
            .mark_as_last_resort()
            .build(SUITE, &b.fournisseur, &sig, cwk(cert, &sig))
            .unwrap();
        let w = welcome_brut(
            a.credential(),
            &a.signataire,
            &[paquet.key_package().clone()],
            None,
        );
        assert_eq!(
            rejoindre_conversation(&b, &w, &cle(1).ik()).unwrap_err(),
            Error::MlsInvalide
        );
    }

    /// Conversation avec soi-même refusée des deux côtés.
    #[test]
    fn conversation_avec_soi_refusee() {
        let (a, b) = (identite(1), identite(2));
        let a2 = identite(1);
        let ik_a = cle(1).ik();
        // Autre appareil du même compte : refusé à la création…
        let kp_a2 = key_package_compte(&a2).unwrap();
        assert_eq!(
            creer_conversation(&a, &kp_a2, &ik_a).unwrap_err(),
            Error::CertificatInvalide
        );
        // … et à l'entrée.
        let kp_b = key_package_compte(&b).unwrap();
        let (_, w) = creer_conversation(&a, &kp_b, &cle(2).ik()).unwrap();
        assert_eq!(
            rejoindre_conversation(&b, &w, &cle(2).ik()).unwrap_err(),
            Error::CertificatInvalide
        );
    }

    /// OpenMLS refuse un KeyPackage qui porte notre propre clé d'appareil (certifiée ici par une
    /// autre `IK`, pour passer nos contrôles de credential).
    #[test]
    fn kp_de_notre_cle_refuse() {
        let a = identite(1);
        let ik_b = cle(2).ik();
        let cert = certifier(&cle(2), a.certificat().appareil(), JOUR)
            .octets()
            .to_vec();
        let f = Fournisseur::default();
        let paquet = KeyPackage::builder()
            .key_package_lifetime(vie_sans_horloge())
            .leaf_node_capabilities(capacites_compte(&[ExtensionType::LastResort]))
            .mark_as_last_resort()
            .build(SUITE, &f, &a.signataire, cwk(cert, &a.signataire))
            .unwrap();
        let octets = serialiser(&MlsMessageOut::from(paquet.key_package().clone())).unwrap();
        assert_eq!(
            creer_conversation(&a, &octets, &ik_b).unwrap_err(),
            Error::MlsInvalide
        );
    }
}
