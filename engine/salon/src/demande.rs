//! Demande de contact scellée, clé de demandes certifiée, entrée d'annuaire signée et invitation
//! QR (conception messagerie 2026-12-14 §6, étape 1, tâche 3). Aucune crypto ici : HPKE
//! (RFC 9180) de la suite 0x0011 par le fournisseur d'OpenMLS (`openmls_rust_crypto`, hpke-rs sur
//! RustCrypto : KEM X-Wing, HKDF-SHA-384, AES-256-GCM), Ed25519 (`ed25519-dalek`, `verify_strict`),
//! HMAC-SHA-256 (`hmac`), HKDF-SHA-256 et SHA-256 du moteur (`shhdrop_core::kdf`), base64url de
//! `shhdrop_core::encoding`.
//!
//! - **Clé de demandes** : ikm = HKDF-SHA-256(sel vide, graine d'identité,
//!   info = « shhgone/v2/demandes », 32 octets), puis `DeriveKeyPair(ikm)` du KEM X-Wing
//!   (hpke-rs 0.8.3, draft-ietf-hpke-pq : graine X-Wing = SHAKE256(ikm ‖ « HPKE-v1 » ‖ « KEM » ‖
//!   0x647a ‖ 0x000d ‖ « DeriveKeyPair » ‖ 0x0020, 32)). Clé publique : 1 216 octets. Clé **statique** :
//!   pas de confidentialité persistante pour les demandes (qui obtient un jour la graine d'identité
//!   ouvre toutes les demandes gardées) ; rotation prévue à l'étape 2.
//! - **Certificat de la clé de demandes** : sig = Ed25519(`IK`, « shhgone/v2/cle-demandes » ‖ clé
//!   de demandes) (64 octets). `sceller_demande` le vérifie lui-même avec l'`IK` attendue (seul
//!   chemin de scellement) : le serveur ne peut pas substituer sa propre clé.
//! - **Boîte de demandes** : identifiant de 16 octets = SHA-256(« shhgone/v1/boite-demandes » ‖
//!   `s_boite`)[..16], `s_boite` (32) étant un secret du compte.
//! - **Entrée d'annuaire signée** (faite par le serveur) : longueur du pseudo (u8) ‖ pseudo (UTF-8,
//!   1 à 64 octets) ‖ `ik` (32) ‖ jour (u32 gros-boutiste) ‖ sig (64), sig = Ed25519(clé du
//!   serveur, « shhgone/v1/annuaire » ‖ longueur ‖ pseudo ‖ `ik` ‖ jour) ; jour : jours depuis
//!   1970 UTC. Valable pour une demande déposée de son jour − 1 à son jour + 2.
//! - **Demande scellée** (`TAILLE_DEMANDE` = 16 384 octets, toujours) : `enc` (1 120) ‖
//!   AES-256-GCM(clair, 15 248 + 16), HPKE mode base, `info` = « shhgone/v2/demande/scellee »,
//!   AAD = identifiant de la boîte de demandes visée (16 octets ; lot du 20 décembre 2026) : une
//!   demande recopiée dans la boîte d'un autre compte ne s'ouvre pas. Sans cela, un compte qui
//!   publie l'`ik`, la clé de demandes et le certificat d'un autre sous son propre pseudo
//!   pourrait faire suivre à ce dernier les demandes faites pour lui : l'expéditeur parlerait à
//!   l'un en croyant parler à l'autre. Clair (15 248 octets) : version (1, = 1) ‖ `ik` (32) ‖ présence de la preuve QR
//!   (1 : 0 ou 1) ‖ preuve QR (32, zéros si absente) ‖ longueur de l'entrée signée (u16
//!   gros-boutiste) ‖ entrée signée ‖ longueur du Welcome (u16) ‖ Welcome ‖ longueur du message
//!   (u16) ‖ message (UTF-8) ‖ zéros jusqu'au bout. Lecture stricte : version, présence 0 ou 1
//!   (et 32 zéros si 0), longueurs dans le clair, zéros de bourrage, Welcome non vide, message déjà
//!   conforme à la règle.
//! - **Clé de jetons de l'annuaire** (publiée par le serveur, GET /api/directory/token-keys) :
//!   sig = Ed25519(clé du serveur, « shhgone/v1/cle-jetons » ‖ sorte (u8 : 1 recherche, 2 demande)
//!   ‖ jour (u32 gros-boutiste, jours depuis 1970 du jour de Paris) ‖ SPKI). L'appareil n'utilise
//!   une clé de jetons que si `verifier_cle_jetons` l'accepte.
//! - **Preuve QR** = HMAC-SHA-256(clé = secret du QR (16), « shhgone/v1/demande/qr » ‖ `ik` de
//!   l'expéditeur) : montre que l'expéditeur a scanné le QR (contact accepté des deux côtés).
//! - **Empreinte** d'une demande = SHA-256(les 16 384 octets scellés), pour reconnaître une
//!   demande rejouée (même dépôt copié par le serveur).
//! - **Message** (`message_demande`) : vide (aucun message) ou `preparer_texte` (règle du texte du
//!   salon, blancs rognés), puis refus : saut de ligne (seul contrôle que `nettoyer_texte` garde),
//!   lien (« :// » ou « www. » dans la forme NFKC en minuscules) ; 200 graphèmes au plus (et
//!   3 500 octets UTF-8 au plus, borne de `nettoyer_texte`).
//! - **Invitation QR** : « shg1: » ‖ base64url sans bourrage(`ik` (32) ‖ boîte (16) ‖ secret (16)) ;
//!   64 octets, 91 caractères. Qui scanne obtient du serveur la clé de demandes et son certificat
//!   par la boîte, puis les vérifie avec l'`ik` du QR (`verifier_cle_demandes`). Ni clé d'appareil
//!   ni rien qui ouvre une liaison d'appareil : ce format ne sert qu'à demander un contact.
//!
//! Étiquettes (aucune n'est le préfixe d'une autre, test `etiquettes_sans_prefixe`) : `shhgone/v1/…`
//! « identite/appareil », « boite-demandes », « annuaire », « demande/qr », « cle-jetons » ; et
//! `shhgone/v2/…` « demandes », « cle-demandes », « demande/scellee ». Ces trois-là portent la
//! **version de la clé de demandes** : elle dépend d'un brouillon IETF (KEM X-Wing, `DeriveKeyPair`
//! de draft-ietf-hpke-pq). v1 : suite 0x004E d'OpenMLS 0.9 (retirée le 24 décembre 2026) ; v2 : suite
//! 0x0011 d'OpenMLS 0.10. Une clé, un certificat ou une demande d'une autre version ne se vérifie
//! pas et ne s'ouvre pas (`cle_demandes_invalide`, `demande_invalide`) : le prochain changement de
//! suite est une montée de ce numéro, ici et dans le serveur (`EtiquetteCleDemandes`).
use crate::error::{Error, Result};
use crate::identite::CleIdentite;
use crate::texte::preparer_texte;
use ed25519_dalek::{Signature, Signer, VerifyingKey};
use hmac::{Hmac, KeyInit, Mac};
use openmls_rust_crypto::RustCrypto;
use openmls_traits::crypto::OpenMlsCrypto;
use openmls_traits::types::{Ciphersuite, HpkeCiphertext};
use sha2::Sha256;
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::kdf::{hkdf, sha256};
use unicode_normalization::UnicodeNormalization;
use unicode_segmentation::UnicodeSegmentation;
use zeroize::Zeroizing;

/// Taille fixe d'une demande scellée.
pub const TAILLE_DEMANDE: usize = 16_384;
/// Taille de la clé publique de demandes (X-Wing : ML-KEM-768 1 184 ‖ X25519 32).
pub const TAILLE_CLE_DEMANDES: usize = 1_216;
/// Message d'une demande : 200 graphèmes au plus (UAX #29).
pub const MESSAGE_DEMANDE_MAX: usize = 200;
/// Préfixe d'une invitation QR.
pub const PREFIXE_QR: &str = "shg1:";
/// Étiquette HKDF de la clé de demandes.
pub const ETIQUETTE_DEMANDES: &str = "shhgone/v2/demandes";
/// `info` HPKE d'une demande scellée.
pub const INFO_DEMANDE: &[u8] = b"shhgone/v2/demande/scellee";
/// Énoncé signé par l'`IK` pour certifier la clé de demandes (préfixe).
pub const ETIQUETTE_CLE_DEMANDES: &[u8] = b"shhgone/v2/cle-demandes";
/// Préfixe haché avec `s_boite` pour l'identifiant de la boîte de demandes.
pub const ETIQUETTE_BOITE: &[u8] = b"shhgone/v1/boite-demandes";
/// Énoncé signé par le serveur pour une entrée d'annuaire (préfixe).
pub const ETIQUETTE_ANNUAIRE: &[u8] = b"shhgone/v1/annuaire";
/// Message HMAC de la preuve QR (préfixe, suivi de l'`ik` de l'expéditeur).
pub const ETIQUETTE_PREUVE_QR: &[u8] = b"shhgone/v1/demande/qr";
/// Énoncé signé par le serveur pour publier une clé de jetons (préfixe).
pub const ETIQUETTE_CLE_JETONS: &[u8] = b"shhgone/v1/cle-jetons";
/// Pseudo d'une entrée d'annuaire : 64 octets UTF-8 au plus.
pub const PSEUDO_ENTREE_MAX: usize = 64;

/// `enc` d'X-Wing.
const TAILLE_ENC: usize = 1_120;
/// Étiquette AES-256-GCM.
const TAILLE_TAG: usize = 16;
/// Clair d'une demande : 16 384 − 1 120 − 16.
const TAILLE_CLAIR: usize = TAILLE_DEMANDE - TAILLE_ENC - TAILLE_TAG;
/// Version du clair.
const VERSION: u8 = 1;
/// Octets fixes du clair : version, `ik`, présence et preuve QR, trois longueurs.
const EN_TETE_CLAIR: usize = 1 + 32 + 1 + 32 + 3 * 2;
/// Octets du QR après le préfixe : `ik` ‖ boîte ‖ secret.
const TAILLE_QR: usize = 32 + 16 + 16;

/// Suite des conversations (0x0011) : son HPKE pour les demandes.
const SUITE: Ciphersuite = Ciphersuite::MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519;

/// Contenu d'une demande de contact.
///
/// **Rien n'y est authentifié par l'ouverture seule** : HPKE en mode base prouve seulement que la
/// demande a été faite pour notre clé, par n'importe qui. `ik`, `entree_signee`, `message` et
/// `preuve_qr` ne valent que lorsque **les deux** vérifications passent : `verifier_demande`
/// (entrée signée par le serveur, pour la même `ik`) **et** `rejoindre_conversation(welcome,
/// ik_attendue = ik)` (credential de l'autre membre certifiée par `ik`, deux membres exactement).
/// Avant, ne rien afficher comme venant de ce compte.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Demande {
    /// `IK` annoncée par l'expéditeur (non authentifiée seule, voir plus haut).
    pub ik: [u8; 32],
    /// Entrée d'annuaire de l'expéditeur signée par le serveur ; vide : pseudo « non vérifié ».
    pub entree_signee: Vec<u8>,
    /// Welcome MLS de la conversation à deux.
    pub welcome: Vec<u8>,
    /// 200 graphèmes au plus, texte seul (`message_demande`) ; vide : aucun message.
    pub message: String,
    /// Preuve d'un QR scanné (`preuve_qr`), à vérifier avec le secret du QR donné.
    pub preuve_qr: Option<[u8; 32]>,
}

/// Invitation QR lue : `IK`, boîte de demandes et secret à usage unique.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InvitationQr {
    pub ik: [u8; 32],
    pub boite: [u8; 16],
    pub secret: [u8; 16],
}

/// Entrée d'annuaire lue et vérifiée.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EntreeSignee {
    pub pseudo: String,
    pub ik: [u8; 32],
    pub jour: u32,
}

/// Règle du message d'une demande (voir l'en-tête du module) : rend le texte nettoyé. Refus :
/// `texte_invalide` (blancs seuls, saut de ligne), `lien_interdit`, `texte_trop_long`.
pub fn message_demande(s: &str) -> Result<String> {
    if s.is_empty() {
        return Ok(String::new());
    }
    let t = preparer_texte(s)?;
    if t.chars().any(char::is_control) {
        return Err(Error::TexteInvalide);
    }
    let forme: String = t.nfkc().collect::<String>().to_lowercase();
    if forme.contains("://") || forme.contains("www.") {
        return Err(Error::LienInterdit);
    }
    if t.graphemes(true).count() > MESSAGE_DEMANDE_MAX {
        return Err(Error::TexteTropLong);
    }
    Ok(t)
}

/// Paire HPKE de demandes tirée de la graine d'identité (privée effacée à la destruction).
fn paire_demandes(cle: &CleIdentite) -> Result<(Zeroizing<Vec<u8>>, Vec<u8>)> {
    let ikm = hkdf::<32>(cle.graine(), ETIQUETTE_DEMANDES);
    let paire = RustCrypto::default()
        .derive_hpke_keypair(SUITE.hpke_config(), &*ikm)
        .map_err(|_| Error::MlsInterne)?;
    if paire.public.len() != TAILLE_CLE_DEMANDES {
        return Err(Error::MlsInterne);
    }
    let prive = Zeroizing::new(paire.private.as_ref().to_vec());
    Ok((prive, paire.public))
}

/// Clé publique de demandes (1 216 octets) du compte.
pub fn cle_demandes_publique(cle: &CleIdentite) -> Result<Vec<u8>> {
    paire_demandes(cle).map(|(_, p)| p)
}

fn enonce_cle_demandes(cle_demandes: &[u8]) -> Vec<u8> {
    [ETIQUETTE_CLE_DEMANDES, cle_demandes].concat()
}

/// Certificat de la clé de demandes du compte : Ed25519(`IK`, « shhgone/v2/cle-demandes » ‖
/// clé de demandes).
pub fn certifier_cle_demandes(cle: &CleIdentite) -> Result<[u8; 64]> {
    let pk = cle_demandes_publique(cle)?;
    Ok(cle.signataire().sign(&enonce_cle_demandes(&pk)).to_bytes())
}

/// Vérifie le certificat d'une clé de demandes pour l'`IK` attendue (`verify_strict`). Refus
/// (`cle_demandes_invalide`) : clé de mauvaise taille, `ik` hors de la courbe, signature fausse ou
/// d'une autre `IK`. À appeler avant `sceller_demande`.
pub fn verifier_cle_demandes(ik: &[u8; 32], cle_demandes: &[u8], sig: &[u8; 64]) -> Result<()> {
    let refus = Error::CleDemandesInvalide;
    if cle_demandes.len() != TAILLE_CLE_DEMANDES {
        return Err(refus);
    }
    VerifyingKey::from_bytes(ik)
        .map_err(|_| refus)?
        .verify_strict(
            &enonce_cle_demandes(cle_demandes),
            &Signature::from_bytes(sig),
        )
        .map_err(|_| refus)
}

/// Identifiant de la boîte de demandes : SHA-256(« shhgone/v1/boite-demandes » ‖ `s_boite`)[..16].
pub fn boite_demandes(s_boite: &[u8; 32]) -> [u8; 16] {
    let h = sha256(&Zeroizing::new([ETIQUETTE_BOITE, &s_boite[..]].concat()));
    let mut b = [0u8; 16];
    b.copy_from_slice(&h[..16]);
    b
}

/// Preuve QR : HMAC-SHA-256(clé = `secret`, « shhgone/v1/demande/qr » ‖ `ik_expediteur`).
pub fn preuve_qr(secret: &[u8; 16], ik_expediteur: &[u8; 32]) -> [u8; 32] {
    mac_preuve(secret, ik_expediteur)
        .finalize()
        .into_bytes()
        .into()
}

fn mac_preuve(secret: &[u8; 16], ik_expediteur: &[u8; 32]) -> Hmac<Sha256> {
    // HMAC accepte une clé de toute longueur : `new_from_slice` ne peut pas échouer ici.
    let mut m = <Hmac<Sha256> as KeyInit>::new_from_slice(secret)
        .unwrap_or_else(|_| unreachable!("HMAC : clé de toute longueur"));
    m.update(ETIQUETTE_PREUVE_QR);
    m.update(ik_expediteur);
    m
}

/// Vrai si `preuve` est la preuve QR de `ik_expediteur` pour `secret` (comparaison à temps
/// constant, `Mac::verify`).
pub fn verifier_preuve_qr(secret: &[u8; 16], ik_expediteur: &[u8; 32], preuve: &[u8; 32]) -> bool {
    mac_preuve(secret, ik_expediteur)
        .verify_slice(preuve)
        .is_ok()
}

/// Énoncé signé d'une entrée d'annuaire : « shhgone/v1/annuaire » ‖ longueur (u8) ‖ pseudo ‖ `ik`
/// ‖ jour (u32 gros-boutiste). `pseudo` fait 1 à 64 octets (vérifié par l'appelant).
pub(crate) fn enonce_entree(pseudo: &[u8], ik: &[u8; 32], jour: u32) -> Vec<u8> {
    let mut m = Vec::with_capacity(ETIQUETTE_ANNUAIRE.len() + 1 + pseudo.len() + 36);
    m.extend_from_slice(ETIQUETTE_ANNUAIRE);
    m.push(pseudo.len() as u8);
    m.extend_from_slice(pseudo);
    m.extend_from_slice(ik);
    m.extend_from_slice(&jour.to_be_bytes());
    m
}

/// Lit et vérifie une entrée d'annuaire signée par la clé du serveur (`verify_strict`). Refus
/// (`entree_invalide`) : taille, pseudo vide, de plus de 64 octets ou non UTF-8, pseudo que
/// `preparer_texte` changerait (contrôle, inversion de sens, étiquette, blancs autour, forme non
/// NFC) ou qui garde un saut de ligne, clé du serveur hors de la courbe, signature fausse.
pub fn lire_entree_signee(octets: &[u8], cle_serveur: &[u8; 32]) -> Result<EntreeSignee> {
    let refus = Error::EntreeInvalide;
    let (&l, reste) = octets.split_first().ok_or(refus)?;
    let l = usize::from(l);
    if !(1..=PSEUDO_ENTREE_MAX).contains(&l) || reste.len() != l + 32 + 4 + 64 {
        return Err(refus);
    }
    let (pseudo, reste) = reste.split_at(l);
    let (ik, reste) = reste.split_first_chunk::<32>().ok_or(refus)?;
    let (jour, sig) = reste.split_first_chunk::<4>().ok_or(refus)?;
    let sig: &[u8; 64] = sig.try_into().map_err(|_| refus)?;
    let jour = u32::from_be_bytes(*jour);
    VerifyingKey::from_bytes(cle_serveur)
        .map_err(|_| refus)?
        .verify_strict(
            &enonce_entree(pseudo, ik, jour),
            &Signature::from_bytes(sig),
        )
        .map_err(|_| refus)?;
    // Même filtre que le texte d'un message (`preparer_texte`) : un pseudo signé qui porte un
    // contrôle, une inversion de sens, une étiquette ou des blancs autour est refusé.
    let pseudo = core::str::from_utf8(pseudo).map_err(|_| refus)?;
    if preparer_texte(pseudo).ok().as_deref() != Some(pseudo)
        || pseudo.chars().any(char::is_control)
    {
        return Err(refus);
    }
    Ok(EntreeSignee {
        pseudo: pseudo.to_owned(),
        ik: *ik,
        jour,
    })
}

/// Vérifie la signature d'une clé de jetons de l'annuaire (voir l'en-tête du module,
/// `verify_strict`), sinon `cle_jetons_invalide`.
pub fn verifier_cle_jetons(
    cle_serveur: &[u8; 32],
    sorte: u8,
    jour: u32,
    spki: &[u8],
    sig: &[u8; 64],
) -> Result<()> {
    let refus = Error::CleJetonsInvalide;
    let m = [ETIQUETTE_CLE_JETONS, &[sorte], &jour.to_be_bytes(), spki].concat();
    VerifyingKey::from_bytes(cle_serveur)
        .map_err(|_| refus)?
        .verify_strict(&m, &Signature::from_bytes(sig))
        .map_err(|_| refus)
}

/// Vérifie l'entrée signée d'une demande ouverte : signée par le serveur, pour l'`ik` de la
/// demande **et** récente : jour de l'entrée de `jour_depot` − 2 à `jour_depot` + 1
/// (`jour_depot` : jour du dépôt rendu par le relevé, gardé par le serveur ; jamais l'horloge de
/// l'appareil ; une demande relevée tard reste ainsi vérifiée). Le serveur
/// libère aussitôt un pseudo quitté : sans cette borne, l'ancienne entrée « bob ↔ ik » ferait
/// passer pour vérifié un pseudo repris depuis par un autre compte. Sinon `entree_invalide`.
/// Une entrée **vide**, **fausse** (signature, format, autre `ik`) ou **trop ancienne** rend la
/// **même** erreur : l'interface montre alors le pseudo comme « non vérifié » **sans rejeter la
/// demande** (qui reste soumise à `rejoindre_conversation`). Ne suffit pas seule : voir `Demande`.
pub fn verifier_demande(
    d: &Demande,
    cle_serveur: &[u8; 32],
    jour_depot: u32,
) -> Result<EntreeSignee> {
    let e = lire_entree_signee(&d.entree_signee, cle_serveur)?;
    let (jour, auj) = (u64::from(e.jour), u64::from(jour_depot));
    if e.ik != d.ik || jour + 2 < auj || jour > auj + 1 {
        return Err(Error::EntreeInvalide);
    }
    Ok(e)
}

/// Scelle une demande pour la clé de demandes `cle_pub_b` du compte `ik_b`, à déposer dans sa boîte
/// `boite_b` (liée par l'AAD). Le certificat
/// `cert_b` est vérifié ici (`verifier_cle_demandes`) **avant tout** : une clé substituée (par le
/// serveur) ou non certifiée par `ik_b` est refusée (`cle_demandes_invalide`) ; il n'y a pas
/// d'autre chemin de scellement. Aléa d'encapsulation tiré par le fournisseur. Le message est
/// passé par `message_demande` : la demande ouverte porte le texte nettoyé. Autres refus : règle
/// du message, Welcome vide (`demande_invalide`), contenu qui ne tient pas dans le clair
/// (`trop_grand`).
pub fn sceller_demande(
    d: &Demande,
    ik_b: &[u8; 32],
    cle_pub_b: &[u8],
    cert_b: &[u8; 64],
    boite_b: &[u8; 16],
) -> Result<[u8; TAILLE_DEMANDE]> {
    verifier_cle_demandes(ik_b, cle_pub_b, cert_b)?;
    let message = message_demande(&d.message)?;
    if d.welcome.is_empty() {
        return Err(Error::DemandeInvalide);
    }
    let champs = [&d.entree_signee[..], &d.welcome[..], message.as_bytes()];
    if EN_TETE_CLAIR + champs.iter().map(|c| c.len()).sum::<usize>() > TAILLE_CLAIR {
        return Err(Error::TropGrand);
    }
    let mut clair = Zeroizing::new(Vec::with_capacity(TAILLE_CLAIR));
    clair.push(VERSION);
    clair.extend_from_slice(&d.ik);
    clair.push(u8::from(d.preuve_qr.is_some()));
    clair.extend_from_slice(&d.preuve_qr.unwrap_or([0; 32]));
    for c in champs {
        // Chaque champ fait moins de `TAILLE_CLAIR` (< 2^16) octets : vérifié ci-dessus.
        let l = u16::try_from(c.len()).map_err(|_| Error::TropGrand)?;
        clair.extend_from_slice(&l.to_be_bytes());
        clair.extend_from_slice(c);
    }
    clair.resize(TAILLE_CLAIR, 0);
    let ct = RustCrypto::default()
        .hpke_seal(
            SUITE.hpke_config(),
            cle_pub_b,
            INFO_DEMANDE,
            boite_b,
            &clair,
        )
        .map_err(|_| Error::DemandeInvalide)?;
    let (enc, chiffre) = (ct.kem_output.as_slice(), ct.ciphertext.as_slice());
    if enc.len() != TAILLE_ENC || chiffre.len() != TAILLE_CLAIR + TAILLE_TAG {
        return Err(Error::MlsInterne);
    }
    let mut blob = [0u8; TAILLE_DEMANDE];
    blob[..TAILLE_ENC].copy_from_slice(enc);
    blob[TAILLE_ENC..].copy_from_slice(chiffre);
    Ok(blob)
}

/// Lit un champ préfixé par sa longueur (u16 gros-boutiste) ; rend le champ et la suite.
fn champ(o: &[u8]) -> Option<(&[u8], &[u8])> {
    let (l, reste) = o.split_first_chunk::<2>()?;
    let l = usize::from(u16::from_be_bytes(*l));
    (l <= reste.len()).then(|| reste.split_at(l))
}

/// Clair d'une demande (15 248 octets) → demande, selon la lecture stricte de l'en-tête du module.
fn lire_clair(c: &[u8]) -> Option<Demande> {
    let (&version, reste) = c.split_first()?;
    let (ik, reste) = reste.split_first_chunk::<32>()?;
    let (&presence, reste) = reste.split_first()?;
    let (preuve, reste) = reste.split_first_chunk::<32>()?;
    let preuve_qr = match presence {
        0 if *preuve == [0; 32] => None,
        1 => Some(*preuve),
        _ => return None,
    };
    let (entree_signee, reste) = champ(reste)?;
    let (welcome, reste) = champ(reste)?;
    let (message, bourrage) = champ(reste)?;
    let message = core::str::from_utf8(message).ok()?;
    let conforme = message_demande(message).is_ok_and(|m| m == message);
    (version == VERSION && !welcome.is_empty() && conforme && bourrage.iter().all(|&b| b == 0))
        .then(|| Demande {
            ik: *ik,
            entree_signee: entree_signee.to_vec(),
            welcome: welcome.to_vec(),
            message: message.to_owned(),
            preuve_qr,
        })
}

/// Ouvre une demande relevée dans la boîte `boite` du compte, avec sa clé de demandes ; rend la
/// demande et son empreinte
/// (SHA-256 des 16 384 octets scellés). Toute erreur : `demande_invalide`, sans détail. La demande
/// rendue n'est **pas authentifiée** : voir `Demande` (`verifier_demande` puis
/// `rejoindre_conversation` avec `ik_attendue = demande.ik`).
pub fn ouvrir_demande(
    cle: &CleIdentite,
    blob: &[u8],
    boite: &[u8; 16],
) -> Result<(Demande, [u8; 32])> {
    if blob.len() != TAILLE_DEMANDE {
        return Err(Error::DemandeInvalide);
    }
    let (prive, _) = paire_demandes(cle)?;
    let ct = HpkeCiphertext {
        kem_output: blob[..TAILLE_ENC].to_vec().into(),
        ciphertext: blob[TAILLE_ENC..].to_vec().into(),
    };
    let clair = Zeroizing::new(
        RustCrypto::default()
            .hpke_open(SUITE.hpke_config(), &ct, &prive, INFO_DEMANDE, boite)
            .map_err(|_| Error::DemandeInvalide)?,
    );
    if clair.len() != TAILLE_CLAIR {
        return Err(Error::DemandeInvalide);
    }
    let d = lire_clair(&clair).ok_or(Error::DemandeInvalide)?;
    Ok((d, sha256(blob)))
}

/// Invitation QR du compte : sa boîte de demandes et un secret à usage unique.
pub fn invitation_qr(cle: &CleIdentite, boite: &[u8; 16], secret: &[u8; 16]) -> String {
    let mut o = [0u8; TAILLE_QR];
    o[..32].copy_from_slice(&cle.ik());
    o[32..48].copy_from_slice(boite);
    o[48..].copy_from_slice(secret);
    format!("{PREFIXE_QR}{}", b64u(&o))
}

/// Lit une invitation QR : préfixe exact, base64url strict, 64 octets pile, `ik` point de la
/// courbe. Sinon `invitation_invalide`.
pub fn lire_invitation_qr(s: &str) -> Result<InvitationQr> {
    let refus = Error::InvitationInvalide;
    let corps = s.strip_prefix(PREFIXE_QR).ok_or(refus)?;
    let o = unb64u(corps).map_err(|_| refus)?;
    let o: &[u8; TAILLE_QR] = o.as_slice().try_into().map_err(|_| refus)?;
    let mut ik = [0u8; 32];
    ik.copy_from_slice(&o[..32]);
    VerifyingKey::from_bytes(&ik).map_err(|_| refus)?;
    let mut boite = [0u8; 16];
    boite.copy_from_slice(&o[32..48]);
    let mut secret = [0u8; 16];
    secret.copy_from_slice(&o[48..]);
    Ok(InvitationQr { ik, boite, secret })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conversation::{IdentiteCompte, creer_conversation, key_package_compte};
    use ed25519_dalek::SigningKey;

    const JOUR: u32 = 20_801;
    const BOITE: [u8; 16] = [7; 16];

    fn cle(n: u8) -> CleIdentite {
        CleIdentite::depuis_graine(&[n; 32])
    }

    /// Signataire du serveur pour les tests (le vrai est en Go, T5).
    fn serveur() -> SigningKey {
        SigningKey::from_bytes(&[0x53; 32])
    }

    fn entree(pseudo: &str, ik: &[u8; 32], jour: u32, sk: &SigningKey) -> Vec<u8> {
        let p = pseudo.as_bytes();
        let sig = sk.sign(&enonce_entree(p, ik, jour)).to_bytes();
        [&[p.len() as u8][..], p, ik, &jour.to_be_bytes(), &sig].concat()
    }

    /// Scelle pour la clé `pk`, présentée comme celle de `cle(2)` avec son certificat.
    fn sc(d: &Demande, pk: &[u8]) -> Result<[u8; TAILLE_DEMANDE]> {
        let b = cle(2);
        sceller_demande(d, &b.ik(), pk, &certifier_cle_demandes(&b).unwrap(), &BOITE)
    }

    fn demande(message: &str) -> Demande {
        Demande {
            ik: cle(1).ik(),
            entree_signee: entree("Chloé", &cle(1).ik(), JOUR, &serveur()),
            welcome: vec![0x57; 4_000],
            message: message.to_owned(),
            preuve_qr: None,
        }
    }

    #[test]
    fn etiquettes_sans_prefixe() {
        let e: [&[u8]; 8] = [
            crate::identite::ETIQUETTE_CERTIFICAT,
            ETIQUETTE_DEMANDES.as_bytes(),
            ETIQUETTE_CLE_DEMANDES,
            ETIQUETTE_BOITE,
            ETIQUETTE_ANNUAIRE,
            INFO_DEMANDE,
            ETIQUETTE_PREUVE_QR,
            ETIQUETTE_CLE_JETONS,
        ];
        for (i, a) in e.iter().enumerate() {
            assert!(a.starts_with(b"shhgone/v1/") || a.starts_with(b"shhgone/v2/"));
            for (j, b) in e.iter().enumerate() {
                assert!(i == j || !b.starts_with(a), "{a:?} préfixe de {b:?}");
            }
        }
    }

    /// Signature d'une clé de jetons, faite comme le serveur Go (Signataire.CleJetons).
    fn sig_cle_jetons(sorte: u8, jour: u32, spki: &[u8]) -> [u8; 64] {
        let m = [ETIQUETTE_CLE_JETONS, &[sorte], &jour.to_be_bytes(), spki].concat();
        serveur().sign(&m).to_bytes()
    }

    #[test]
    fn cle_jetons_signee() {
        let pk = serveur().verifying_key().to_bytes();
        let spki = [0x30; 342];
        let sig = sig_cle_jetons(1, JOUR, &spki);
        verifier_cle_jetons(&pk, 1, JOUR, &spki, &sig).unwrap();
    }

    #[test]
    fn demande_aller_retour() {
        let b = cle(2);
        let pk = cle_demandes_publique(&b).unwrap();
        assert_eq!(pk.len(), TAILLE_CLE_DEMANDES);
        // Déterministe : même graine, même clé ; autre graine, autre clé.
        assert_eq!(pk, cle_demandes_publique(&cle(2)).unwrap());
        assert_ne!(pk, cle_demandes_publique(&cle(3)).unwrap());
        let d = demande("Salut, c'est Chloé 👋");
        let blob = sc(&d, &pk).unwrap();
        let (o, empreinte) = ouvrir_demande(&b, &blob, &BOITE).unwrap();
        assert_eq!(o, d);
        assert_eq!(empreinte, sha256(&blob));
        // Même demande scellée deux fois : blobs et empreintes différents (aléa HPKE) ; le même
        // blob ouvert deux fois : même empreinte (demande rejouée reconnue).
        let blob2 = sc(&d, &pk).unwrap();
        assert_ne!(blob, blob2);
        assert_eq!(ouvrir_demande(&b, &blob, &BOITE).unwrap().1, empreinte);
        // Message nettoyé à l'envoi ; message vide permis ; entrée signée vide permise.
        let mut d = demande("  bonjour\u{202E}  ");
        d.entree_signee.clear();
        let (o, _) = ouvrir_demande(&b, &sc(&d, &pk).unwrap(), &BOITE).unwrap();
        assert_eq!(o.message, "bonjour");
        assert!(o.entree_signee.is_empty());
        let (o, _) = ouvrir_demande(&b, &sc(&demande(""), &pk).unwrap(), &BOITE).unwrap();
        assert_eq!(o.message, "");
        // Avec preuve QR.
        let d = Demande {
            preuve_qr: Some(preuve_qr(&[9; 16], &cle(1).ik())),
            ..demande("vu au café")
        };
        let (o, _) = ouvrir_demande(&b, &sc(&d, &pk).unwrap(), &BOITE).unwrap();
        assert_eq!(o, d);
        assert!(verifier_preuve_qr(&[9; 16], &o.ik, &o.preuve_qr.unwrap()));
    }

    /// Un vrai Welcome (conversation à deux, suite 0x0011) tient dans une demande ; la demande
    /// ouverte se vérifie (entrée du serveur, puis Welcome pour `ik`).
    #[test]
    fn demande_avec_vrai_welcome() {
        let a = IdentiteCompte::nouvelle(&cle(1), JOUR).unwrap();
        let b = IdentiteCompte::nouvelle(&cle(2), JOUR).unwrap();
        let kp_b = key_package_compte(&b).unwrap();
        let (_, welcome) = creer_conversation(&a, &kp_b, &cle(2).ik()).unwrap();
        let d = Demande {
            welcome,
            ..demande("hello")
        };
        let pk = cle_demandes_publique(&cle(2)).unwrap();
        let (o, _) = ouvrir_demande(&cle(2), &sc(&d, &pk).unwrap(), &BOITE).unwrap();
        assert_eq!(o, d);
        let e = verifier_demande(&o, &serveur().verifying_key().to_bytes(), JOUR).unwrap();
        assert_eq!((e.pseudo.as_str(), e.ik, e.jour), ("Chloé", o.ik, JOUR));
        crate::conversation::rejoindre_conversation(&b, &o.welcome, &o.ik).unwrap();
        // `ik` annoncée qui n'est pas celle du Welcome : refusée par `rejoindre_conversation`.
        let b2 = IdentiteCompte::nouvelle(&cle(2), JOUR).unwrap();
        let kp = key_package_compte(&b2).unwrap();
        let (_, w) = creer_conversation(&a, &kp, &cle(2).ik()).unwrap();
        assert!(crate::conversation::rejoindre_conversation(&b2, &w, &cle(3).ik()).is_err());
    }

    #[test]
    fn demande_taille_fixe() {
        let pk = cle_demandes_publique(&cle(2)).unwrap();
        let petite = sc(&demande(""), &pk).unwrap();
        // Contenu le plus grand possible : remplit le clair à l'octet près.
        let mut d = demande(&"é".repeat(MESSAGE_DEMANDE_MAX));
        d.preuve_qr = Some([7; 32]);
        let reste = TAILLE_CLAIR - EN_TETE_CLAIR - d.entree_signee.len() - d.message.len();
        d.welcome = vec![1; reste];
        let pleine = sc(&d, &pk).unwrap();
        assert_eq!(petite.len(), TAILLE_DEMANDE);
        assert_eq!(pleine.len(), TAILLE_DEMANDE);
        assert_eq!(ouvrir_demande(&cle(2), &pleine, &BOITE).unwrap().0, d);
        // Un octet de plus : refusé avant tout chiffrement.
        d.welcome.push(1);
        assert_eq!(sc(&d, &pk), Err(Error::TropGrand));
        // Welcome plus grand qu'un u16.
        d.welcome = vec![1; 70_000];
        assert_eq!(sc(&d, &pk), Err(Error::TropGrand));
        // Welcome vide : refusé.
        d.welcome.clear();
        assert_eq!(sc(&d, &pk), Err(Error::DemandeInvalide));
    }

    #[test]
    fn demande_message_trop_long_refuse() {
        let pk = cle_demandes_publique(&cle(2)).unwrap();
        // 200 graphèmes : permis (émoji à modificateur compté pour un) ; 201 : refusé.
        assert!(sc(&demande(&"a".repeat(200)), &pk).is_ok());
        let salut = "👋🏽"; // un graphème, 8 octets
        assert!(message_demande(&salut.repeat(200)).is_ok());
        assert_eq!(
            sc(&demande(&"a".repeat(201)), &pk),
            Err(Error::TexteTropLong)
        );
        assert_eq!(
            message_demande(&salut.repeat(201)),
            Err(Error::TexteTropLong)
        );
        // Borne d'octets de `nettoyer_texte` (3 500) : 200 émojis « famille » (18 octets) refusés.
        let famille = "👨\u{200D}👩\u{200D}👧";
        assert_eq!(
            message_demande(&famille.repeat(200)),
            Err(Error::TexteTropLong)
        );
        // Comptés après nettoyage : 200 lettres et des contrôles retirés passent.
        let s = format!("{}\u{0007}\u{202E}", "a".repeat(200));
        assert_eq!(message_demande(&s).unwrap(), "a".repeat(200));
    }

    #[test]
    fn demande_lien_ou_controle_refuse() {
        for s in [
            "va sur https://exemple.fr",
            "HTTP://X",
            "www.exemple.fr",
            "WWW.exemple.fr",
            "ｗｗｗ．exemple．fr",
            "ftp://a",
            "a\u{200B}://b",
        ] {
            assert_eq!(message_demande(s), Err(Error::LienInterdit), "{s:?}");
        }
        // Saut de ligne : seul contrôle gardé par `nettoyer_texte`, refusé ici (une ligne).
        assert_eq!(message_demande("a\nb"), Err(Error::TexteInvalide));
        assert_eq!(message_demande("a\r\nb"), Err(Error::TexteInvalide));
        // Blancs seuls : refusés ; vide : aucun message.
        assert_eq!(message_demande("   "), Err(Error::TexteInvalide));
        assert_eq!(message_demande("").unwrap(), "");
        // Contrôles, inversions de sens, étiquettes : retirés comme dans `texte.rs`.
        assert_eq!(
            message_demande("\u{0001}sa\u{202E}lut\u{E0041}\t").unwrap(),
            "salut"
        );
        // Un point ou deux-points seuls ne sont pas des liens.
        assert_eq!(message_demande("à 10:30. ok").unwrap(), "à 10:30. ok");
        // Le refus vaut aussi au scellement.
        let pk = cle_demandes_publique(&cle(2)).unwrap();
        assert_eq!(sc(&demande("www.x.fr"), &pk), Err(Error::LienInterdit));
    }

    #[test]
    fn demande_mauvaise_cle_refusee() {
        let pk = cle_demandes_publique(&cle(2)).unwrap();
        let blob = sc(&demande("salut"), &pk).unwrap();
        // Autre compte.
        assert_eq!(
            ouvrir_demande(&cle(3), &blob, &BOITE).unwrap_err(),
            Error::DemandeInvalide
        );
        // Un bit changé dans enc (dont le bit haut du dernier octet X25519), dans le chiffré,
        // dans l'étiquette ; tailles fausses.
        for (i, x) in [
            (0, 1),
            (TAILLE_ENC - 1, 1),
            (TAILLE_ENC - 1, 0x80),
            (TAILLE_ENC, 1),
            (TAILLE_DEMANDE / 2, 1),
            (TAILLE_DEMANDE - 1, 1),
        ] {
            let mut b = blob;
            b[i] ^= x;
            assert_eq!(
                ouvrir_demande(&cle(2), &b, &BOITE).unwrap_err(),
                Error::DemandeInvalide,
                "{i} {x}"
            );
        }
        assert_eq!(
            ouvrir_demande(&cle(2), &blob[1..], &BOITE).unwrap_err(),
            Error::DemandeInvalide
        );
        let mut long = blob.to_vec();
        long.push(0);
        assert_eq!(
            ouvrir_demande(&cle(2), &long, &BOITE).unwrap_err(),
            Error::DemandeInvalide
        );
        // Clé publique de mauvaise taille au scellement.
        assert_eq!(sc(&demande("x"), &pk[1..]), Err(Error::CleDemandesInvalide));
    }

    /// Clairs mal formés, chiffrés pour de bon : chacun est refusé à l'ouverture.
    #[test]
    fn demande_clair_mal_forme_refuse() {
        let b = cle(2);
        let pk = cle_demandes_publique(&b).unwrap();
        let bon = clair(&demande("salut"));
        assert!(ouvrir_demande(&b, &sceller_clair(&bon, &pk), &BOITE).is_ok());
        let mut cas: Vec<Vec<u8>> = Vec::new();
        let mut c = bon.clone();
        c[0] = 2; // version
        cas.push(c);
        let mut c = bon.clone();
        c[33] = 2; // présence de la preuve ni 0 ni 1
        cas.push(c);
        let mut c = bon.clone();
        c[40] = 1; // preuve absente mais non nulle
        cas.push(c);
        let mut c = bon.clone();
        *c.last_mut().unwrap() = 1; // bourrage non nul
        cas.push(c);
        let mut c = bon.clone();
        c[66..68].copy_from_slice(&u16::MAX.to_be_bytes()); // longueur hors du clair
        cas.push(c);
        cas.push(clair(&Demande {
            welcome: vec![],
            ..demande("x")
        }));
        cas.push(clair(&demande("www.x.fr"))); // message hors règle
        cas.push(clair(&demande(" a"))); // message non rogné
        let mut c = clair(&demande("ab"));
        let fin = EN_TETE_CLAIR + demande("ab").entree_signee.len() + 4_000;
        c[fin..fin + 2].copy_from_slice(&[0xC3, 0x28]); // UTF-8 invalide
        cas.push(c);
        for (i, c) in cas.iter().enumerate() {
            assert_eq!(
                ouvrir_demande(&b, &sceller_clair(c, &pk), &BOITE).unwrap_err(),
                Error::DemandeInvalide,
                "cas {i}"
            );
        }
    }

    /// Clair encodé sans règle du message (pour fabriquer des cas refusés).
    fn clair(d: &Demande) -> Vec<u8> {
        let mut c = vec![VERSION];
        c.extend_from_slice(&d.ik);
        c.push(u8::from(d.preuve_qr.is_some()));
        c.extend_from_slice(&d.preuve_qr.unwrap_or([0; 32]));
        for champ in [&d.entree_signee[..], &d.welcome, d.message.as_bytes()] {
            c.extend_from_slice(&(champ.len() as u16).to_be_bytes());
            c.extend_from_slice(champ);
        }
        c.resize(TAILLE_CLAIR, 0);
        c
    }

    fn sceller_clair(c: &[u8], pk: &[u8]) -> Vec<u8> {
        let ct = RustCrypto::default()
            .hpke_seal(SUITE.hpke_config(), pk, INFO_DEMANDE, &BOITE, c)
            .unwrap();
        [ct.kem_output.as_slice(), ct.ciphertext.as_slice()].concat()
    }

    #[test]
    fn cle_demandes_certifiee() {
        let (a, b) = (cle(1), cle(2));
        let pk = cle_demandes_publique(&a).unwrap();
        let sig = certifier_cle_demandes(&a).unwrap();
        verifier_cle_demandes(&a.ik(), &pk, &sig).unwrap();
        let refus = Err(Error::CleDemandesInvalide);
        // Signature d'une autre IK ; clé d'une autre IK ; autre IK attendue.
        assert_eq!(
            verifier_cle_demandes(&a.ik(), &pk, &certifier_cle_demandes(&b).unwrap()),
            refus
        );
        let pk_b = cle_demandes_publique(&b).unwrap();
        assert_eq!(verifier_cle_demandes(&a.ik(), &pk_b, &sig), refus);
        assert_eq!(verifier_cle_demandes(&b.ik(), &pk, &sig), refus);
        // Clé modifiée, signature modifiée, tailles fausses.
        let mut m = pk.clone();
        m[600] ^= 1;
        assert_eq!(verifier_cle_demandes(&a.ik(), &m, &sig), refus);
        let mut s = sig;
        s[0] ^= 1;
        assert_eq!(verifier_cle_demandes(&a.ik(), &pk, &s), refus);
        assert_eq!(verifier_cle_demandes(&a.ik(), &pk[1..], &sig), refus);
        assert_eq!(
            verifier_cle_demandes(&a.ik(), &[&pk[..], &[0]].concat(), &sig),
            refus
        );
        // `ik` hors de la courbe.
        let mut y = [0u8; 32];
        y[0] = 2;
        assert_eq!(verifier_cle_demandes(&y, &pk, &sig), refus);
    }

    /// Le scellement vérifie lui-même le certificat : une clé substituée (par le serveur) ou un
    /// certificat d'une autre `IK` sont refusés avant tout chiffrement.
    #[test]
    fn sceller_refuse_cle_non_certifiee() {
        let (b, c) = (cle(2), cle(3));
        let d = demande("salut");
        let (pk_b, pk_c) = (
            cle_demandes_publique(&b).unwrap(),
            cle_demandes_publique(&c).unwrap(),
        );
        let (cert_b, cert_c) = (
            certifier_cle_demandes(&b).unwrap(),
            certifier_cle_demandes(&c).unwrap(),
        );
        let refus = Err(Error::CleDemandesInvalide);
        // Bon chemin.
        let blob = sceller_demande(&d, &b.ik(), &pk_b, &cert_b, &BOITE).unwrap();
        assert_eq!(ouvrir_demande(&b, &blob, &BOITE).unwrap().0, d);
        // Clé d'un autre compte (substituée), avec son propre certificat ou celui de B.
        assert_eq!(sceller_demande(&d, &b.ik(), &pk_c, &cert_c, &BOITE), refus);
        assert_eq!(sceller_demande(&d, &b.ik(), &pk_c, &cert_b, &BOITE), refus);
        // Certificat faux, `IK` attendue autre, clé modifiée, taille fausse.
        let mut f = cert_b;
        f[0] ^= 1;
        assert_eq!(sceller_demande(&d, &b.ik(), &pk_b, &f, &BOITE), refus);
        assert_eq!(sceller_demande(&d, &c.ik(), &pk_b, &cert_b, &BOITE), refus);
        let mut m = pk_b.clone();
        m[0] ^= 1;
        assert_eq!(sceller_demande(&d, &b.ik(), &m, &cert_b, &BOITE), refus);
        assert_eq!(
            sceller_demande(&d, &b.ik(), &pk_b[1..], &cert_b, &BOITE),
            refus
        );
    }

    #[test]
    fn preuve_qr_et_boite() {
        let (s, ik) = ([3; 16], cle(1).ik());
        let p = preuve_qr(&s, &ik);
        assert!(verifier_preuve_qr(&s, &ik, &p));
        assert!(!verifier_preuve_qr(&[4; 16], &ik, &p));
        assert!(!verifier_preuve_qr(&s, &cle(2).ik(), &p));
        let mut f = p;
        f[31] ^= 1;
        assert!(!verifier_preuve_qr(&s, &ik, &f));
        let mut m = ETIQUETTE_BOITE.to_vec();
        m.extend_from_slice(&[5; 32]);
        assert_eq!(boite_demandes(&[5; 32])[..], sha256(&m)[..16]);
        assert_ne!(boite_demandes(&[5; 32]), boite_demandes(&[6; 32]));
    }

    #[test]
    fn entree_signee_lue_et_refusee() {
        let sk = serveur();
        let pub_s = sk.verifying_key().to_bytes();
        let ik = cle(1).ik();
        let o = entree("Chloé", &ik, JOUR, &sk);
        assert_eq!(o.len(), 1 + 6 + 32 + 4 + 64);
        let e = lire_entree_signee(&o, &pub_s).unwrap();
        assert_eq!(e.pseudo, "Chloé");
        assert_eq!((e.ik, e.jour), (ik, JOUR));
        // Pseudo de 1 et 64 octets.
        assert!(lire_entree_signee(&entree("a", &ik, 0, &sk), &pub_s).is_ok());
        let p64 = "b".repeat(64);
        assert!(lire_entree_signee(&entree(&p64, &ik, u32::MAX, &sk), &pub_s).is_ok());
        let refus = Err(Error::EntreeInvalide);
        // 65 octets, vide, non UTF-8 (signés pour de bon).
        let p65 = "b".repeat(65);
        assert_eq!(
            lire_entree_signee(&entree(&p65, &ik, 0, &sk), &pub_s),
            refus
        );
        assert_eq!(lire_entree_signee(&entree("", &ik, 0, &sk), &pub_s), refus);
        let p = [0xC3u8, 0x28];
        let sig = sk.sign(&enonce_entree(&p, &ik, 0)).to_bytes();
        let non_utf8 = [&[2u8][..], &p, &ik, &0u32.to_be_bytes(), &sig].concat();
        assert_eq!(lire_entree_signee(&non_utf8, &pub_s), refus);
        // Autre clé de serveur, chaque champ changé, tailles fausses.
        assert_eq!(
            lire_entree_signee(
                &o,
                &SigningKey::from_bytes(&[1; 32]).verifying_key().to_bytes()
            ),
            refus
        );
        for i in [0, 1, 7, 38, 39, 42, 43, o.len() - 1] {
            let mut f = o.clone();
            f[i] ^= 1;
            assert_eq!(lire_entree_signee(&f, &pub_s), refus, "{i}");
        }
        assert_eq!(lire_entree_signee(&o[1..], &pub_s), refus);
        assert_eq!(lire_entree_signee(&[&o[..], &[0]].concat(), &pub_s), refus);
        assert_eq!(lire_entree_signee(&[], &pub_s), refus);
        // Pseudo signé qui contient un contrôle, une inversion de sens, une étiquette, un saut de
        // ligne ou des blancs autour (même filtre que `preparer_texte`).
        for p in [
            "a\u{0007}b",
            "a\u{202E}b",
            "a\u{E0041}b",
            "a\nb",
            " ab",
            "a\u{2066}",
        ] {
            assert_eq!(
                lire_entree_signee(&entree(p, &ik, JOUR, &sk), &pub_s),
                refus,
                "{p:?}"
            );
        }
        // verifier_demande : entrée valide d'une autre IK, ou vide.
        let mut d = demande("x");
        verifier_demande(&d, &pub_s, JOUR).unwrap();
        d.entree_signee = entree("Chloé", &cle(3).ik(), JOUR, &sk);
        assert_eq!(verifier_demande(&d, &pub_s, JOUR), refus);
        d.entree_signee.clear();
        assert_eq!(verifier_demande(&d, &pub_s, JOUR), refus);
        // Âge de l'entrée : du jour du dépôt − 2 au jour du dépôt + 1 ; au-delà, refusée.
        let d = demande("x");
        for j in [JOUR - 1, JOUR, JOUR + 1, JOUR + 2] {
            verifier_demande(&d, &pub_s, j).unwrap();
        }
        for j in [0, JOUR - 2, JOUR + 3, u32::MAX] {
            assert_eq!(verifier_demande(&d, &pub_s, j), refus, "{j}");
        }
        // Bornes de u32 : pas de débordement.
        let mut d = demande("x");
        d.entree_signee = entree("Chloé", &cle(1).ik(), u32::MAX, &sk);
        verifier_demande(&d, &pub_s, u32::MAX).unwrap();
        assert_eq!(verifier_demande(&d, &pub_s, 0), refus);
        d.entree_signee = entree("Chloé", &cle(1).ik(), 0, &sk);
        verifier_demande(&d, &pub_s, 2).unwrap();
        assert_eq!(verifier_demande(&d, &pub_s, u32::MAX), refus);
    }

    #[test]
    fn qr_aller_retour() {
        let c = cle(4);
        let (boite, secret) = (boite_demandes(&[0x22; 32]), [0x5A; 16]);
        let qr = invitation_qr(&c, &boite, &secret);
        assert!(qr.starts_with(PREFIXE_QR));
        assert_eq!(qr.len(), PREFIXE_QR.len() + 86);
        let i = lire_invitation_qr(&qr).unwrap();
        assert_eq!((i.ik, i.boite, i.secret), (c.ik(), boite, secret));
        // Refus : préfixe absent ou autre, majuscules, longueur ± 1, bourrage, alphabet.
        let corps = &qr[PREFIXE_QR.len()..];
        let octets = unb64u(corps).unwrap();
        for s in [
            corps.to_owned(),
            format!("SHG1:{corps}"),
            format!("shg2:{corps}"),
            format!(" {qr}"),
            format!("{qr}="),
            format!("{qr}\n"),
            format!("{qr}+"),
            format!("shg1:{}", b64u(&octets[1..])),
            format!("shg1:{}", b64u(&[&octets[..], &[0]].concat())),
            String::new(),
            PREFIXE_QR.to_owned(),
        ] {
            assert_eq!(
                lire_invitation_qr(&s),
                Err(Error::InvitationInvalide),
                "{s:.12}"
            );
        }
        // `ik` qui n'est pas un point de la courbe.
        let mut faux = octets.clone();
        faux[..32].fill(0);
        faux[0] = 2;
        assert_eq!(
            lire_invitation_qr(&format!("shg1:{}", b64u(&faux))),
            Err(Error::InvitationInvalide)
        );
    }
}
