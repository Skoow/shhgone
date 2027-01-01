//! Réglages d'OpenMLS communs aux conversations et aux groupes, et lectures MLS. À part, les calculs que seules les
//! sections `nom`, `role` et `empreinte` de `salon-v4.json` emploient : extensions du nom, clé de rôle, code.
use crate::cles::graine_role;
use crate::error::{Error, Result};
use crate::texte::nettoyer_nom_salon;
use crate::trame4::MAX_MLS4;
use openmls::framing::errors::{MessageDecryptionError, SecretTreeError};
use openmls::prelude::tls_codec::{Deserialize as _, Serialize as _};
use openmls::prelude::*;
use shhdrop_core::kdf::sha256;

/// Suite MLS (D42-48, D42-49) : X25519 et ML-KEM-768 (« X-Wing »), AES-256-GCM, SHA-384, Ed25519. 0x0011 est un code de
/// draft-ietf-mls-pq-ciphersuites-08, encore provisoire : il peut changer à la normalisation (`ETAT_VERSION`, étiquettes
/// de `demande.rs`). Les signatures Ed25519 ne résistent pas à un ordinateur quantique, le chiffrement si.
pub(crate) const SUITE: Ciphersuite = Ciphersuite::MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519;

/// Extension du contexte qui porte un nom (usage privé, RFC 9420 §17.3) : octets UTF-8, déjà nettoyés.
const EXTENSION_NOM: u16 = 0xF5A1;
const TYPE_NOM: ExtensionType = ExtensionType::Unknown(EXTENSION_NOM);

/// Extension sans donnée, exigée par le contexte d'un groupe v4.
const EXTENSION_V4: u16 = 0xF5A2;
const TYPE_V4: ExtensionType = ExtensionType::Unknown(EXTENSION_V4);

/// Extensions du contexte d'un groupe v4 : `required_capabilities` (`EXTENSION_NOM` et
/// `EXTENSION_V4`, aucune proposition, aucune credential), puis le nom s'il y en a un. Forme
/// unique ; `nom_salon_invalide` si `nom` n'est pas déjà nettoyé.
fn contexte_v4(nom: Option<&str>) -> Result<Extensions<GroupContext>> {
    let mut e = vec![Extension::RequiredCapabilities(
        RequiredCapabilitiesExtension::new(&[TYPE_NOM, TYPE_V4], &[], &[]),
    )];
    if let Some(nom) = nom {
        if nettoyer_nom_salon(nom).as_deref() != Ok(nom) {
            return Err(Error::NomSalonInvalide);
        }
        e.push(Extension::Unknown(
            EXTENSION_NOM,
            UnknownExtension(nom.as_bytes().to_vec()),
        ));
    }
    Extensions::from_vec(e).map_err(|_| Error::MlsInterne)
}

/// Octets (TLS) des extensions du contexte d'un groupe v4 (vecteurs communs, section `nom`).
pub fn extensions_v4(nom: Option<&str>) -> Result<Vec<u8>> {
    contexte_v4(nom)?
        .tls_serialize_detached()
        .map_err(|_| Error::MlsInterne)
}

/// Extensions du contexte qui portent `nom` (forme unique) : `required_capabilities` (le seul
/// type `EXTENSION_NOM`, aucune proposition, aucune credential : toute feuille ajoutée ensuite
/// doit le connaître), puis `EXTENSION_NOM` (octets UTF-8 du nom). `nom_salon_invalide` si `nom`
/// n'est pas déjà sous sa forme nettoyée.
fn contexte_nom(nom: &str) -> Result<Extensions<GroupContext>> {
    if nettoyer_nom_salon(nom).as_deref() != Ok(nom) {
        return Err(Error::NomSalonInvalide);
    }
    Extensions::from_vec(vec![
        Extension::RequiredCapabilities(RequiredCapabilitiesExtension::new(&[TYPE_NOM], &[], &[])),
        Extension::Unknown(EXTENSION_NOM, UnknownExtension(nom.as_bytes().to_vec())),
    ])
    .map_err(|_| Error::MlsInterne)
}

/// Octets (TLS, RFC 9420) des extensions du contexte qui portent `nom` : vecteurs communs
/// (`salon-v4.json`, section `nom`) ; les apps doivent écrire exactement ces octets.
pub fn extensions_nom(nom: &str) -> Result<Vec<u8>> {
    contexte_nom(nom)?
        .tls_serialize_detached()
        .map_err(|_| Error::MlsInterne)
}

/// Préfixe du code de vérification (spec v3 §9, point 4).
const VERIF: &[u8] = b"shhdrop/v2/salon/verif";

/// Code de vérification d'une clé publique Ed25519 (spec v3 §9, point 4) : SHA-256(« shhdrop/v2/salon/verif »
/// ‖ clé), cinq `u32` gros-boutistes pris modulo 100 000, 5 chiffres chacun, séparés par une espace
/// (25 chiffres, 10^25 ≈ 2^83 codes ; avec 20 chiffres, ≈ 2^66, fabriquer une
/// clé du même code serait à la portée d'un État).
pub fn code_verification(cle_publique: &[u8; 32]) -> String {
    let mut entree = VERIF.to_vec();
    entree.extend_from_slice(cle_publique);
    let h = sha256(&entree);
    let groupes: Vec<String> = h[..20]
        .as_chunks::<4>()
        .0
        .iter()
        .map(|c| format!("{:05}", u32::from_be_bytes(*c) % 100_000))
        .collect();
    groupes.join(" ")
}

/// Clé publique de rôle (Ed25519) tirée de `S_gestion`.
pub fn cle_publique_role(s_gestion: &[u8; 32]) -> [u8; 32] {
    let graine = graine_role(s_gestion);
    ed25519_dalek::SigningKey::from_bytes(&graine)
        .verifying_key()
        .to_bytes()
}

/// Durée de vie de toute feuille de KeyPackage : sans borne, pour qu'aucune décision du groupe
/// ne dépende de l'horloge d'un membre (un membre en retard d'une heure divergerait sinon).
pub(crate) fn vie_sans_horloge() -> Lifetime {
    Lifetime::init(0, u64::MAX)
}

fn vie_acceptee(kp: &KeyPackage) -> bool {
    let v = kp.life_time();
    (v.not_before(), v.not_after()) == (0, u64::MAX)
}

/// Suite annoncée par le KeyPackage que portent ces octets MLS (pas encore vérifié) : en TLS,
/// `MLSMessage` = version (2) ‖ wire_format (2) ‖ `KeyPackage` = version (2) ‖ cipher_suite (2)…
/// (RFC 9420 §6, §10). Lue dans les octets reçus, sans réencoder.
pub(crate) fn suite_annoncee(mls: &[u8]) -> Option<[u8; 2]> {
    mls.get(6..8)?.try_into().ok()
}

/// KeyPackage reçu (`kp`, lu dans les octets MLS `mls`) : suite 0x0011 (contrôlée **avant** toute
/// vérification de signature : une autre suite atteindrait P-256/P-384, jamais utilisées ici),
/// valide (signature), durée de vie sans horloge.
pub(crate) fn lire_key_package(
    kp: KeyPackageIn,
    mls: &[u8],
    crypto: &impl OpenMlsCrypto,
) -> Result<KeyPackage> {
    if suite_annoncee(mls) != Some(u16::from(SUITE).to_be_bytes()) {
        return Err(Error::MlsInvalide);
    }
    let kp = kp
        .validate(crypto, ProtocolVersion::Mls10)
        .map_err(|_| Error::MlsInvalide)?;
    if kp.ciphersuite() != SUITE || !vie_acceptee(&kp) {
        return Err(Error::MlsInvalide);
    }
    Ok(kp)
}

/// Un message retenu reste lisible après 256 plus récents (signaux d'appel compris), et 10 000
/// jamais remis n'empêchent pas de lire la suite. Défaut d'OpenMLS : 5 et 1 000.
pub(crate) fn cles_en_retard() -> SenderRatchetConfiguration {
    SenderRatchetConfiguration::new(256, 10_000)
}

pub(crate) fn config_jonction() -> MlsGroupJoinConfig {
    MlsGroupJoinConfig::builder()
        .use_ratchet_tree_extension(true)
        .wire_format_policy(PURE_CIPHERTEXT_WIRE_FORMAT_POLICY)
        .sender_ratchet_configuration(cles_en_retard())
        .max_past_epochs(1)
        .build()
}

/// Message MLS d'une boîte : 255 morceaux au plus.
pub(crate) fn lire_mls4(octets: &[u8]) -> Result<MlsMessageBodyIn> {
    if octets.len() > MAX_MLS4 {
        return Err(Error::TropGrand);
    }
    MlsMessageIn::tls_deserialize_exact(octets)
        .map(MlsMessageIn::extract)
        .map_err(|_| Error::MlsInvalide)
}

pub(crate) fn serialiser(m: &MlsMessageOut) -> Result<Vec<u8>> {
    m.tls_serialize_detached().map_err(|_| Error::MlsInterne)
}

/// Erreurs d'OpenMLS à la réception : l'époque perdue est distinguée, le reste est une entrée
/// invalide (aucune panique, aucun détail de plus).
pub(crate) fn erreur_reception<E>(e: ProcessMessageError<E>) -> Error {
    match e {
        ProcessMessageError::ValidationError(
            ValidationError::WrongEpoch
            | ValidationError::NoPastEpochData
            | ValidationError::UnableToDecrypt(MessageDecryptionError::SecretTreeError(
                SecretTreeError::TooDistantInThePast,
            )),
        ) => Error::EpoquePerdue,
        ProcessMessageError::GroupStateError(MlsGroupStateError::UseAfterEviction) => {
            Error::NonMembre
        }
        _ => Error::MlsInvalide,
    }
}

/// Octets TLS d'un GroupInfo.
pub(crate) fn lire_group_info(
    octets: &[u8],
) -> Option<openmls::messages::group_info::VerifiableGroupInfo> {
    match MlsMessageIn::tls_deserialize_exact(octets).map(MlsMessageIn::extract) {
        Ok(MlsMessageBodyIn::GroupInfo(g)) => Some(g),
        _ => None,
    }
}
