//! Demande de contact scellée, clé de demandes certifiée, entrée d'annuaire signée et invitation
//! QR (conception messagerie 2026-12-14 §6). Aucune crypto ici : HPKE
//! (RFC 9180) de la suite 0x0011 par le fournisseur d'OpenMLS (`openmls_rust_crypto`, hpke-rs sur
//! RustCrypto : KEM X-Wing, HKDF-SHA-384, AES-256-GCM), Ed25519 (`ed25519-dalek`, `verify_strict`),
//! HMAC-SHA-256 (`hmac`), HKDF-SHA-256 et SHA-256 du moteur (`shhdrop_core::kdf`), base64url de
//! `shhdrop_core::encoding`.
//!
//! - **Clé de demandes** (tournante) : paire X-Wing tirée **au hasard**, jamais
//!   de la graine d'identité : `DeriveKeyPair(aléa)` du KEM de la suite (hpke-rs 0.8.3,
//!   draft-ietf-hpke-pq), `aléa` étant 32 octets du générateur du système donnés par l'appelant.
//!   Clé publique : 1 216 octets. Le **trousseau** (`Trousseau`) garde l'aléa de la clé courante
//!   et des anciennes : nouvelle clé après `ROTATION_CLE_JOURS` (7) jours, ancienne gardée
//!   `GARDE_CLE_JOURS` (31) jours après la publication de sa remplaçante (une demande vit 30 jours
//!   sur le serveur), puis effacée : les demandes scellées pour elle ne s'ouvrent plus, même avec
//!   le trousseau. Limite : tant qu'une clé est gardée, qui la vole ouvre les demandes scellées
//!   pour elle ; une personne qui n'ouvre pas l'app ne change pas de clé.
//! - **Certificat de la clé de demandes** : sig = Ed25519(`IK`, « shhgone/v4/cle-demandes » ‖ boîte
//!   de demandes (16) ‖ jour (u32 gros-boutiste, jours depuis 1970 UTC, jour de création) ‖ clé de demandes) (64 octets).
//!   La boîte est propre à une entrée d'annuaire, qui en tient seule le secret : recopié sous un autre pseudo, le
//!   certificat ne vaut ni pour le serveur ni pour qui écrit (D42-278).
//!   `sceller_demande` le vérifie lui-même avec l'`IK` attendue (seul chemin de scellement) : le
//!   serveur ne peut pas substituer sa propre clé. Il refuse aussi (`cle_demandes_perimee`) une clé
//!   de plus de `VALIDITE_CLE_JOURS` (30) jours ou datée de l'avenir, à `TOLERANCE_JOURS` (1) jour
//!   près, à l'heure du serveur (D42-218) : un serveur ne peut pas resservir longtemps une ancienne
//!   clé, sauf à mentir sur l'heure.
//! - **Boîte de demandes** : identifiant de 16 octets = SHA-256(« shhgone/v1/boite-demandes » ‖
//!   `s_boite`)[..16], `s_boite` (32) étant un secret du compte.
//! - **Entrée d'annuaire signée** (faite par le serveur) : longueur du pseudo (u8) ‖ pseudo (UTF-8,
//!   1 à 64 octets) ‖ `ik` (32) ‖ jour (u32 gros-boutiste) ‖ sig (64), sig = Ed25519(clé du
//!   serveur, « shhgone/v1/annuaire » ‖ longueur ‖ pseudo ‖ `ik` ‖ jour) ; jour : jours depuis
//!   1970 UTC. Valable pour une demande déposée de son jour − 1 à son jour + 2.
//! - **Demande scellée** (`TAILLE_DEMANDE` = 16 384 octets, toujours) : `enc` (1 120) ‖
//!   AES-256-GCM(clair, 15 248 + 16), HPKE mode base, `info` = « shhgone/v3/demande/scellee »,
//!   AAD = identifiant de la boîte de demandes visée (16 octets) : une
//!   demande recopiée dans la boîte d'un autre compte ne s'ouvre pas. Clair (15 248 octets) : version (1, = 2) ‖ `ik` (32) ‖ preuve
//!   « on s'est parlé » ([`Parle`], jour (4) ‖ signature (64)) ‖ présence de la preuve QR
//!   (1 : 0 ou 1) ‖ preuve QR (32, zéros si absente) ‖ longueur de l'entrée signée (u16
//!   gros-boutiste) ‖ entrée signée ‖ longueur du Welcome (u16) ‖ Welcome ‖ longueur du message
//!   (u16) ‖ message (UTF-8) ‖ vignette du profil s'il y en a une (longueur (u16) ‖ image ; D42-253)
//!   ‖ âge attesté s'il y en a un ([`lire_age`] ; longueur de la vignette, 0 sans elle, puis 68 (u16) ‖ âge ; D42-303)
//!   ‖ zéros jusqu'au bout. Une vignette hors des règles (`vignette_valide`) est ignorée, la demande
//!   reste. Lecture stricte : version, présence 0 ou 1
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
//! - **Invitation par lien** (D42-264, D42-282) : 16 octets, 22 caractères base64url après le « # » d'une adresse du site (le
//!   navigateur ne l'envoie pas au serveur) : `secret` = SHA-256(« lien/secret » ‖ `ik` (32) ‖ boîte (16) ‖ tirage (16)),
//!   16 premiers octets. Jeton et clé = HKDF-SHA-256(`secret`, « lien/jeton » ou « lien/cle »), 32 octets. Le serveur
//!   garde l'empreinte du jeton et le bloc AES-256-GCM(clé, nonce nul, `ik` ‖ boîte ‖ tirage), 80 octets ; une clé ne
//!   scelle que ce bloc. Qui ouvre refait `secret` : ni le serveur, ni quelqu'un qui a lu le lien et le repose, ne
//!   peut y mettre une autre personne.
//!
//! Étiquettes (aucune n'est le préfixe d'une autre, test `etiquettes_sans_prefixe`) : `shhgone/v1/…`
//! « identite/appareil », « boite-demandes », « annuaire », « age », « demande/qr », « qr-affiche », « lien/secret », « lien/jeton », « lien/cle », « cle-jetons »,
//! « parle », « signalement », « texte/signalement », « texte/contestation » ; `shhgone/v4/cle-demandes` ; `shhgone/v3/demande/scellee`. Ces deux-là portent la **version de la clé
//! de demandes**. Une
//! clé, un certificat ou une demande d'une autre version ne se vérifie pas et ne s'ouvre pas
//! (`cle_demandes_invalide`, `demande_invalide`) : le prochain changement de suite ou de format est
//! une montée de ce numéro, ici et dans le serveur (`EtiquetteCleDemandes`).
use crate::error::{Error, Result};
use crate::identite::CleIdentite;
use crate::signalement::{Parle, TAILLE_PARLE};
use crate::texte::preparer_texte;
use ed25519_dalek::{Signature, Signer, VerifyingKey};
use hmac::{Hmac, KeyInit, Mac};
use openmls_rust_crypto::RustCrypto;
use openmls_traits::crypto::OpenMlsCrypto;
use openmls_traits::types::{Ciphersuite, HpkeCiphertext};
use sha2::Sha256;
use shhdrop_core::aes::CleAes;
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
/// Vignette de la photo du profil : 128 points de côté, réduite par l'app (D42-253).
pub const VIGNETTE_MAX: usize = 7_500;
/// Préfixe d'une invitation QR.
pub const PREFIXE_QR: &str = "shg1:";
/// Ce que le serveur garde d'un lien : `ik`, boîte et tirage, scellés.
pub const TAILLE_BLOC_LIEN: usize = 32 + 16 + 16 + TAILLE_TAG;
/// `info` HPKE d'une demande scellée.
pub const INFO_DEMANDE: &[u8] = b"shhgone/v3/demande/scellee";
/// Énoncé signé par l'`IK` pour certifier la clé de demandes (préfixe, suivi de la boîte, du jour et de la clé).
pub const ETIQUETTE_CLE_DEMANDES: &[u8] = b"shhgone/v4/cle-demandes";
/// Une nouvelle clé de demandes après ce nombre de jours.
pub const ROTATION_CLE_JOURS: u32 = 7;
/// Une clé de demandes sert à sceller jusqu'à ce nombre de jours après sa création.
pub const VALIDITE_CLE_JOURS: u32 = 30;
/// Écart admis sur le jour d'une clé de demandes.
pub const TOLERANCE_JOURS: u32 = 1;
/// Une ancienne clé privée est gardée ce nombre de jours après la publication de sa remplaçante.
pub const GARDE_CLE_JOURS: u32 = 31;
/// Préfixe haché avec `s_boite` pour l'identifiant de la boîte de demandes.
pub const ETIQUETTE_BOITE: &[u8] = b"shhgone/v1/boite-demandes";
/// Énoncé signé par le serveur pour une entrée d'annuaire (préfixe).
pub const ETIQUETTE_ANNUAIRE: &[u8] = b"shhgone/v1/annuaire";
/// Énoncé signé par le serveur pour l'âge d'une identité (préfixe, suivi de l'`ik` et du mois).
pub const ETIQUETTE_AGE: &[u8] = b"shhgone/v1/age";
/// Message HMAC de la preuve QR (préfixe, suivi de l'`ik` de l'expéditeur).
pub const ETIQUETTE_PREUVE_QR: &[u8] = b"shhgone/v1/demande/qr";
/// Message HMAC du jeton d'un QR affiché.
pub const ETIQUETTE_JETON_QR: &[u8] = b"shhgone/v1/qr-affiche";
/// Préfixe haché avec le contenu d'un lien d'invitation : son secret.
pub const ETIQUETTE_LIEN: &[u8] = b"shhgone/v1/lien/secret";
/// `info` HKDF du jeton d'un lien.
pub const ETIQUETTE_JETON_LIEN: &str = "shhgone/v1/lien/jeton";
/// `info` HKDF de la clé du bloc d'un lien.
pub const ETIQUETTE_CLE_LIEN: &str = "shhgone/v1/lien/cle";
/// Énoncé signé par le serveur pour publier une clé de jetons (préfixe).
pub const ETIQUETTE_CLE_JETONS: &[u8] = b"shhgone/v1/cle-jetons";
/// Pseudo d'une entrée d'annuaire : 64 octets UTF-8 au plus.
pub const PSEUDO_ENTREE_MAX: usize = 64;

/// `enc` d'X-Wing.
pub(crate) const TAILLE_ENC: usize = 1_120;
/// Étiquette AES-256-GCM.
const TAILLE_TAG: usize = 16;
/// Clair d'une demande : 16 384 − 1 120 − 16.
pub(crate) const TAILLE_CLAIR: usize = TAILLE_DEMANDE - TAILLE_ENC - TAILLE_TAG;
/// Version du clair.
const VERSION: u8 = 2;
/// Octets fixes du clair : version, `ik`, [`Parle`], présence et preuve QR, trois longueurs.
const EN_TETE_CLAIR: usize = 1 + 32 + TAILLE_PARLE + 1 + 32 + 3 * 2;
/// Une clé par lien, un seul bloc par clé.
const NONCE_LIEN: [u8; 12] = [0; 12];

/// Suite des conversations (0x0011) : son HPKE pour les demandes.
pub(crate) const SUITE: Ciphersuite = Ciphersuite::MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519;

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
    /// De lui à nous, à vérifier ([`Parle::vaut`]) : une demande sans elle se jette.
    pub parle: Parle,
    /// Entrée d'annuaire de l'expéditeur signée par le serveur ; vide : pseudo « non vérifié ».
    pub entree_signee: Vec<u8>,
    /// Welcome MLS de la conversation à deux.
    pub welcome: Vec<u8>,
    /// 200 graphèmes au plus, texte seul (`message_demande`) ; vide : aucun message.
    pub message: String,
    /// Preuve d'un QR scanné (`preuve_qr`), à vérifier avec le secret du QR donné.
    pub preuve_qr: Option<[u8; 32]>,
    /// Photo du profil en petit. L'app la redessine avant de la montrer.
    pub vignette: Option<Vec<u8>>,
    /// À vérifier ([`lire_age`]).
    pub age: Option<Age>,
}

/// Mois de création d'une identité, signé par le serveur ([`lire_age`]).
pub type Age = [u8; 68];

/// JPEG ou WebP par ses premiers octets, [`VIGNETTE_MAX`] octets au plus ; l'image n'est pas décodée.
pub fn vignette_valide(v: &[u8]) -> bool {
    let webp = v.starts_with(b"RIFF") && v.get(8..12) == Some(b"WEBP");
    v.len() <= VIGNETTE_MAX && (webp || v.starts_with(&[0xFF, 0xD8, 0xFF]))
}

/// Invitation lue, d'un QR ou d'un lien : `IK`, boîte de demandes et secret à usage unique.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InvitationLue {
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
    /// Identité jetable, à dire à la personne.
    pub jetable: bool,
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

/// Clé de demandes publiée par un compte : clé publique, jour de création, certificat de l'`IK`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CleDemandes {
    pub cle: Vec<u8>,
    pub jour: u32,
    pub cert: [u8; 64],
}

/// Paire HPKE de demandes d'un aléa de 32 octets (privée effacée à la destruction).
pub(crate) fn paire(alea: &[u8; 32]) -> Result<(Zeroizing<Vec<u8>>, Vec<u8>)> {
    let paire = RustCrypto::default()
        .derive_hpke_keypair(SUITE.hpke_config(), alea)
        .map_err(|_| Error::MlsInterne)?;
    if paire.public.len() != TAILLE_CLE_DEMANDES {
        return Err(Error::MlsInterne);
    }
    let prive = Zeroizing::new(paire.private.as_ref().to_vec());
    Ok((prive, paire.public))
}

fn enonce_cle_demandes(boite: &[u8; 16], jour: u32, cle_demandes: &[u8]) -> Vec<u8> {
    [
        ETIQUETTE_CLE_DEMANDES,
        boite,
        &jour.to_be_bytes(),
        cle_demandes,
    ]
    .concat()
}

/// Une clé du trousseau : son aléa, son jour de création et, pour une ancienne, le jour où sa
/// remplaçante a été publiée (`None` : pas encore).
struct Cle {
    alea: Zeroizing<[u8; 32]>,
    jour: u32,
    remplacee: Option<u32>,
}

/// Octets d'une clé dans l'état gardé : aléa (32) ‖ jour (4) ‖ jour de remplacement (4).
const TAILLE_CLE_GARDEE: usize = 40;
/// Version de l'état gardé.
const VERSION_TROUSSEAU: u8 = 1;
/// Jour de remplacement d'une clé pas encore remplacée, dans l'état gardé.
const PAS_REMPLACEE: u32 = u32::MAX;

/// Clés de demandes d'un compte : la courante (publiée dans l'annuaire) et les anciennes encore
/// gardées. Logique pure : le jour (jours depuis 1970 UTC, heure du serveur) et l'aléa (32
/// octets du générateur du système) sont donnés par l'appelant. Ordre d'usage :
/// `tourner`, garder l'état (`exporter`), publier `cle_certifiee` dans l'annuaire, `publiee`,
/// garder l'état. L'état est écrit **avant** la publication : une clé publiée n'est jamais perdue.
pub struct Trousseau {
    /// La courante d'abord, puis les anciennes, de la plus récente à la plus ancienne.
    cles: Vec<Cle>,
}

impl Trousseau {
    /// Trousseau neuf : une clé, créée au jour `jour`.
    pub fn nouveau(alea: &[u8; 32], jour: u32) -> Self {
        Self {
            cles: vec![Cle {
                alea: Zeroizing::new(*alea),
                jour,
                remplacee: None,
            }],
        }
    }

    /// Efface les anciennes clés remplacées depuis plus de `GARDE_CLE_JOURS` jours, puis fait une
    /// nouvelle clé courante de `alea` si la courante a `ROTATION_CLE_JOURS` jours ou plus, ou est
    /// datée de plus de `TOLERANCE_JOURS` jour dans l'avenir (heure reculée : le serveur la
    /// refuserait). Vrai si une nouvelle clé a été faite : elle est à publier (`a_publier`). Sans
    /// rotation, `alea` n'est pas utilisé. 255 clés au plus (jamais atteint sans heure
    /// déréglée) : au-delà, la courante reste.
    pub fn tourner(&mut self, alea: &[u8; 32], auj: u32) -> bool {
        let a = u64::from(auj);
        // La courante n'est jamais remplacée : elle reste.
        self.cles.retain(|c| {
            c.remplacee
                .is_none_or(|r| a <= u64::from(r) + u64::from(GARDE_CLE_JOURS))
        });
        let j = u64::from(self.cles[0].jour);
        let due = a >= j + u64::from(ROTATION_CLE_JOURS) || j > a + u64::from(TOLERANCE_JOURS);
        if !due || self.cles.len() == usize::from(u8::MAX) {
            return false;
        }
        self.cles.insert(
            0,
            Cle {
                alea: Zeroizing::new(*alea),
                jour: auj,
                remplacee: None,
            },
        );
        true
    }

    /// Vrai si une ancienne clé attend encore la publication de sa remplaçante : l'entrée
    /// d'annuaire est à réécrire avec `cle_certifiee`.
    pub fn a_publier(&self) -> bool {
        self.cles[1..].iter().any(|c| c.remplacee.is_none())
    }

    /// La clé courante vient d'être acceptée par le serveur, au jour `auj` : les anciennes clés
    /// qu'elle remplace sont gardées encore `GARDE_CLE_JOURS` jours.
    pub fn publiee(&mut self, auj: u32) {
        for c in &mut self.cles[1..] {
            c.remplacee.get_or_insert(auj);
        }
    }

    /// Clé courante, son jour et son certificat par l'`IK` du compte pour sa boîte de demandes, à publier dans l'annuaire.
    pub fn cle_certifiee(&self, cle: &CleIdentite, boite: &[u8; 16]) -> Result<CleDemandes> {
        let c = &self.cles[0];
        let (_, publique) = paire(&c.alea)?;
        let cert = cle
            .signataire()
            .sign(&enonce_cle_demandes(boite, c.jour, &publique))
            .to_bytes();
        Ok(CleDemandes {
            cle: publique,
            jour: c.jour,
            cert,
        })
    }

    /// Ouvre une demande relevée dans la boîte `boite` du compte, par la clé courante puis par
    /// les anciennes encore gardées ; rend la demande et son empreinte (SHA-256 des 16 384 octets
    /// scellés). Toute erreur : `demande_invalide`, sans détail. La demande rendue n'est **pas
    /// authentifiée** : voir `Demande` (`verifier_demande` puis `rejoindre_conversation` avec
    /// `ik_attendue = demande.ik`).
    pub fn ouvrir_demande(&self, blob: &[u8], boite: &[u8; 16]) -> Result<(Demande, [u8; 32])> {
        let refus = Error::DemandeInvalide;
        if blob.len() != TAILLE_DEMANDE {
            return Err(refus);
        }
        let ct = HpkeCiphertext {
            kem_output: blob[..TAILLE_ENC].to_vec().into(),
            ciphertext: blob[TAILLE_ENC..].to_vec().into(),
        };
        let crypto = RustCrypto::default();
        for c in &self.cles {
            let (prive, _) = paire(&c.alea)?;
            let Ok(clair) = crypto.hpke_open(SUITE.hpke_config(), &ct, &prive, INFO_DEMANDE, boite)
            else {
                continue;
            };
            let clair = Zeroizing::new(clair);
            if clair.len() != TAILLE_CLAIR {
                return Err(refus);
            }
            return Ok((lire_clair(&clair).ok_or(refus)?, sha256(blob)));
        }
        Err(refus)
    }

    /// État à garder chiffré sur l'appareil (SECRET) : version (1) ‖ nombre de clés (u8) ‖ pour
    /// chacune, aléa (32) ‖ jour (u32 gros-boutiste) ‖ jour de remplacement (u32, 0xFFFFFFFF :
    /// pas encore) ; la courante d'abord.
    pub fn exporter(&self) -> Zeroizing<Vec<u8>> {
        let mut o = Zeroizing::new(Vec::with_capacity(2 + self.cles.len() * TAILLE_CLE_GARDEE));
        // 255 clés au plus (`tourner`).
        o.extend_from_slice(&[VERSION_TROUSSEAU, self.cles.len() as u8]);
        for c in &self.cles {
            o.extend_from_slice(&*c.alea);
            o.extend_from_slice(&c.jour.to_be_bytes());
            o.extend_from_slice(&c.remplacee.unwrap_or(PAS_REMPLACEE).to_be_bytes());
        }
        o
    }

    /// Relit un état gardé. Refus (`etat_illisible`) : version, taille, aucune clé, clé courante
    /// marquée remplacée.
    pub fn importer(etat: &[u8]) -> Result<Self> {
        let refus = Error::EtatIllisible;
        let [VERSION_TROUSSEAU, n, reste @ ..] = etat else {
            return Err(refus);
        };
        let (blocs, []) = reste.as_chunks::<TAILLE_CLE_GARDEE>() else {
            return Err(refus);
        };
        if *n == 0 || blocs.len() != usize::from(*n) {
            return Err(refus);
        }
        let cles: Vec<Cle> = blocs
            .iter()
            .map(|c| {
                let lu = |i: usize| u32::from_be_bytes([c[i], c[i + 1], c[i + 2], c[i + 3]]);
                let mut alea = Zeroizing::new([0u8; 32]);
                alea.copy_from_slice(&c[..32]);
                Cle {
                    alea,
                    jour: lu(32),
                    remplacee: Some(lu(36)).filter(|&r| r != PAS_REMPLACEE),
                }
            })
            .collect();
        if cles[0].remplacee.is_some() {
            return Err(refus);
        }
        Ok(Self { cles })
    }
}

/// Vérifie une clé de demandes pour l'`IK` attendue et la boîte `boite` où la demande ira, au jour `auj` du serveur. Refus
/// `cle_demandes_invalide` : clé de mauvaise taille, `ik` hors de la courbe, certificat faux, d'une
/// autre `IK`, d'une autre boîte, d'un autre jour ou d'une autre version (`verify_strict`) ; puis
/// `cle_demandes_perimee` : clé de plus de `VALIDITE_CLE_JOURS` jours ou datée de l'avenir, à
/// `TOLERANCE_JOURS` jour près. `sceller_demande` l'appelle lui-même.
pub fn verifier_cle_demandes(
    ik: &[u8; 32],
    c: &CleDemandes,
    boite: &[u8; 16],
    auj: u32,
) -> Result<()> {
    let refus = Error::CleDemandesInvalide;
    if c.cle.len() != TAILLE_CLE_DEMANDES {
        return Err(refus);
    }
    VerifyingKey::from_bytes(ik)
        .map_err(|_| refus)?
        .verify_strict(
            &enonce_cle_demandes(boite, c.jour, &c.cle),
            &Signature::from_bytes(&c.cert),
        )
        .map_err(|_| refus)?;
    let (j, a, t) = (
        u64::from(c.jour),
        u64::from(auj),
        u64::from(TOLERANCE_JOURS),
    );
    if j > a + t || a > j + u64::from(VALIDITE_CLE_JOURS) + t {
        return Err(Error::CleDemandesPerimee);
    }
    Ok(())
}

/// Identifiant de la boîte de demandes : SHA-256(« shhgone/v1/boite-demandes » ‖ `s_boite`)[..16].
pub fn boite_demandes(s_boite: &[u8; 32]) -> [u8; 16] {
    let h = sha256(&Zeroizing::new([ETIQUETTE_BOITE, &s_boite[..]].concat()));
    let mut b = [0u8; 16];
    b.copy_from_slice(&h[..16]);
    b
}

/// Jeton d'un QR affiché : HMAC-SHA-256(clé = `secret`, « shhgone/v1/qr-affiche »). Déposé par qui
/// affiche, présenté par qui scanne : le serveur refuse un ancien QR sans connaître `secret`.
pub fn jeton_qr(secret: &[u8; 16]) -> [u8; 32] {
    let mut m = cle_qr(secret);
    m.update(ETIQUETTE_JETON_QR);
    m.finalize().into_bytes().into()
}

/// Preuve QR : HMAC-SHA-256(clé = `secret`, « shhgone/v1/demande/qr » ‖ `ik_expediteur`).
pub fn preuve_qr(secret: &[u8; 16], ik_expediteur: &[u8; 32]) -> [u8; 32] {
    mac_preuve(secret, ik_expediteur)
        .finalize()
        .into_bytes()
        .into()
}

fn cle_qr(secret: &[u8; 16]) -> Hmac<Sha256> {
    // HMAC accepte une clé de toute longueur : `new_from_slice` ne peut pas échouer ici.
    <Hmac<Sha256> as KeyInit>::new_from_slice(secret)
        .unwrap_or_else(|_| unreachable!("HMAC : clé de toute longueur"))
}

fn mac_preuve(secret: &[u8; 16], ik_expediteur: &[u8; 32]) -> Hmac<Sha256> {
    let mut m = cle_qr(secret);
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

/// Bit haut de la longueur du pseudo d'une entrée signée : identité jetable (D42-170).
const BIT_JETABLE: u8 = 0x80;

/// Lit et vérifie une entrée d'annuaire signée : longueur (u8, avec [`BIT_JETABLE`]) ‖ pseudo ‖ `ik` ‖
/// jour (u32 gros-boutiste) ‖ signature de « shhgone/v1/annuaire » et de ce qui précède, par la clé du serveur (`verify_strict`). Refus
/// (`entree_invalide`) : taille, pseudo vide, de plus de 64 octets ou non UTF-8, pseudo que
/// `preparer_texte` changerait (contrôle, inversion de sens, étiquette, blancs autour, forme non
/// NFC) ou qui garde un saut de ligne, clé du serveur hors de la courbe, signature fausse.
pub fn lire_entree_signee(octets: &[u8], cle_serveur: &[u8; 32]) -> Result<EntreeSignee> {
    let refus = Error::EntreeInvalide;
    let (&l, reste) = octets.split_first().ok_or(refus)?;
    let (jetable, l) = (l & BIT_JETABLE != 0, usize::from(l & !BIT_JETABLE));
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
            &[ETIQUETTE_ANNUAIRE, &octets[..octets.len() - 64]].concat(),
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
        jetable,
    })
}

/// Mois de création attesté de l'identité `ik`, en mois depuis janvier 1970 UTC : mois (u32 gros-boutiste) ‖ signature du
/// serveur sur « shhgone/v1/age », `ik` et mois. Refus : `entree_invalide`.
pub fn lire_age(octets: &[u8], ik: &[u8; 32], cle_serveur: &[u8; 32]) -> Result<u32> {
    let refus = Error::EntreeInvalide;
    let (mois, sig) = octets.split_first_chunk::<4>().ok_or(refus)?;
    let sig: &[u8; 64] = sig.try_into().map_err(|_| refus)?;
    VerifyingKey::from_bytes(cle_serveur)
        .and_then(|c| {
            c.verify_strict(
                &[ETIQUETTE_AGE, ik, mois].concat(),
                &Signature::from_bytes(sig),
            )
        })
        .map_err(|_| refus)?;
    Ok(u32::from_be_bytes(*mois))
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

/// Scelle une demande pour la clé de demandes `cle_b` du compte `ik_b`, à déposer dans sa boîte
/// `boite_b` (liée par l'AAD), au jour `auj` du serveur. La clé est vérifiée ici
/// (`verifier_cle_demandes`) **avant tout** : une clé substituée (par le serveur) ou non certifiée
/// par `ik_b` est refusée (`cle_demandes_invalide`), une clé trop vieille ou de l'avenir aussi
/// (`cle_demandes_perimee`) ; il n'y a pas d'autre chemin de scellement. Aléa d'encapsulation tiré par le fournisseur. Le message est
/// passé par `message_demande` : la demande ouverte porte le texte nettoyé. Autres refus : règle
/// du message, Welcome vide (`demande_invalide`), contenu qui ne tient pas dans le clair
/// (`trop_grand`). Une vignette hors des règles, ou qui ne tient pas avec le message, est laissée :
/// l'autre la recevra dans la conversation.
pub fn sceller_demande(
    d: &Demande,
    ik_b: &[u8; 32],
    cle_b: &CleDemandes,
    boite_b: &[u8; 16],
    auj: u32,
) -> Result<[u8; TAILLE_DEMANDE]> {
    verifier_cle_demandes(ik_b, cle_b, boite_b, auj)?;
    let message = message_demande(&d.message)?;
    if d.welcome.is_empty() {
        return Err(Error::DemandeInvalide);
    }
    let champs = [&d.entree_signee[..], &d.welcome[..], message.as_bytes()];
    if EN_TETE_CLAIR + champs.iter().map(|c| c.len()).sum::<usize>() > TAILLE_CLAIR {
        return Err(Error::TropGrand);
    }
    let vignette = d.vignette.as_deref().filter(|v| vignette_valide(v));
    let mut clair = Zeroizing::new(Vec::with_capacity(TAILLE_CLAIR));
    clair.push(VERSION);
    clair.extend_from_slice(&d.ik);
    clair.extend_from_slice(&d.parle.octets());
    clair.push(u8::from(d.preuve_qr.is_some()));
    clair.extend_from_slice(&d.preuve_qr.unwrap_or([0; 32]));
    for c in champs {
        // Chaque champ fait moins de `TAILLE_CLAIR` (< 2^16) octets : vérifié ci-dessus.
        let l = u16::try_from(c.len()).map_err(|_| Error::TropGrand)?;
        clair.extend_from_slice(&l.to_be_bytes());
        clair.extend_from_slice(c);
    }
    let place = TAILLE_CLAIR - clair.len();
    let fin = d.age.map_or(0, |a| 2 + a.len());
    let vignette = vignette.filter(|v| 2 + v.len() + fin <= place);
    // L'âge suit la vignette, même vide.
    let age = d.age.as_ref().filter(|_| 2 + fin <= place);
    if vignette.is_some() || age.is_some() {
        let v = vignette.unwrap_or_default();
        clair.extend_from_slice(&(v.len() as u16).to_be_bytes());
        clair.extend_from_slice(v);
    }
    if let Some(a) = age {
        clair.extend_from_slice(&(a.len() as u16).to_be_bytes());
        clair.extend_from_slice(a);
    }
    clair.resize(TAILLE_CLAIR, 0);
    let ct = RustCrypto::default()
        .hpke_seal(
            SUITE.hpke_config(),
            &cle_b.cle,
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
    let (parle, reste) = reste.split_first_chunk::<TAILLE_PARLE>()?;
    let (&presence, reste) = reste.split_first()?;
    let (preuve, reste) = reste.split_first_chunk::<32>()?;
    let preuve_qr = match presence {
        0 if *preuve == [0; 32] => None,
        1 => Some(*preuve),
        _ => return None,
    };
    let (entree_signee, reste) = champ(reste)?;
    let (welcome, reste) = champ(reste)?;
    let (message, reste) = champ(reste)?;
    let (vignette, reste) = champ(reste).unwrap_or((&[], reste));
    let (age, bourrage) = champ(reste).unwrap_or((&[], reste));
    let message = core::str::from_utf8(message).ok()?;
    let conforme = message_demande(message).is_ok_and(|m| m == message);
    (version == VERSION && !welcome.is_empty() && conforme && bourrage.iter().all(|&b| b == 0))
        .then(|| Demande {
            ik: *ik,
            parle: Parle::lire(parle),
            entree_signee: entree_signee.to_vec(),
            welcome: welcome.to_vec(),
            message: message.to_owned(),
            preuve_qr,
            vignette: Some(vignette.to_vec()).filter(|v| vignette_valide(v)),
            age: age.try_into().ok(),
        })
}

/// Invitation QR du compte : sa boîte de demandes et un secret à usage unique.
pub fn invitation_qr(cle: &CleIdentite, boite: &[u8; 16], secret: &[u8; 16]) -> String {
    let o = [&cle.ik()[..], boite, secret].concat();
    format!("{PREFIXE_QR}{}", b64u(&o))
}

/// Lit une invitation QR : préfixe exact, base64url strict, 64 octets pile, `ik` point de la
/// courbe. Sinon `invitation_invalide`.
pub fn lire_invitation_qr(s: &str) -> Result<InvitationLue> {
    let refus = Error::InvitationInvalide;
    let corps = s.strip_prefix(PREFIXE_QR).ok_or(refus)?;
    let o = unb64u(corps).map_err(|_| refus)?;
    let (o, secret) = o.split_last_chunk::<16>().ok_or(refus)?;
    lire_contenu(o, *secret)
}

/// Lien d'invitation neuf : ce qui suit le « # » de l'adresse, et ce que le serveur garde.
pub struct LienNeuf {
    pub secret: Zeroizing<[u8; 16]>,
    pub jeton: [u8; 32],
    pub bloc: [u8; TAILLE_BLOC_LIEN],
}

/// Lien de la boîte `boite`, pour une seule personne ; `alea` : tirage neuf, jamais repris.
pub fn sceller_lien(cle: &CleIdentite, boite: &[u8; 16], alea: &[u8; 16]) -> Result<LienNeuf> {
    let clair = Zeroizing::new([&cle.ik()[..], boite, alea].concat());
    let secret = secret_lien(&clair);
    let mut bloc = Vec::with_capacity(TAILLE_BLOC_LIEN);
    let scelle = cle_lien(&secret).sceller(&NONCE_LIEN, &[], &clair, &mut bloc);
    scelle.map_err(|_| Error::MlsInterne)?;
    Ok(LienNeuf {
        jeton: jeton_lien(&secret),
        bloc: bloc.try_into().map_err(|_| Error::MlsInterne)?,
        secret,
    })
}

/// Jeton présenté au serveur, qui n'en garde que l'empreinte : HKDF-SHA-256(`secret`, « shhgone/v1/lien/jeton »).
pub fn jeton_lien(secret: &[u8; 16]) -> [u8; 32] {
    *hkdf(secret, ETIQUETTE_JETON_LIEN)
}

/// Secret d'un lien : 22 caractères base64url, rien avant ni après. Sinon `invitation_invalide`.
pub fn lire_lien(s: &str) -> Result<Zeroizing<[u8; 16]>> {
    let o = unb64u(s).ok().map(Zeroizing::new);
    let o = o.and_then(|o| <[u8; 16]>::try_from(&o[..]).ok());
    o.map(Zeroizing::new).ok_or(Error::InvitationInvalide)
}

/// Ouvre le bloc rendu par le serveur : `InvitationLue` de l'auteur du lien, ou `invitation_invalide` si le bloc est
/// altéré, d'un autre lien, ou reposé par quelqu'un qui connaît le lien sans en être l'auteur.
pub fn ouvrir_lien(secret: &[u8; 16], bloc: &[u8]) -> Result<InvitationLue> {
    let refus = Error::InvitationInvalide;
    let bloc: &[u8; TAILLE_BLOC_LIEN] = bloc.try_into().map_err(|_| refus)?;
    let mut clair = Zeroizing::new(Vec::with_capacity(TAILLE_BLOC_LIEN));
    cle_lien(secret)
        .ouvrir(&NONCE_LIEN, &[], bloc, &mut clair)
        .map_err(|_| refus)?;
    if *secret_lien(&clair) != *secret {
        return Err(refus);
    }
    lire_contenu(&clair[..48], *secret)
}

/// Le lien engage son contenu : SHA-256(« shhgone/v1/lien/secret » ‖ `ik` ‖ boîte ‖ tirage), 16 premiers octets.
fn secret_lien(clair: &[u8]) -> Zeroizing<[u8; 16]> {
    let h = Zeroizing::new(sha256(&[ETIQUETTE_LIEN, clair].concat()));
    let mut s = Zeroizing::new([0; 16]);
    s.copy_from_slice(&h[..16]);
    s
}

fn cle_lien(secret: &[u8; 16]) -> CleAes {
    CleAes::new(&hkdf(secret, ETIQUETTE_CLE_LIEN))
}

/// `ik` (point de la courbe) ‖ boîte, 48 octets pile.
fn lire_contenu(o: &[u8], secret: [u8; 16]) -> Result<InvitationLue> {
    let refus = Error::InvitationInvalide;
    let (ik, boite) = o.split_first_chunk::<32>().ok_or(refus)?;
    VerifyingKey::from_bytes(ik).map_err(|_| refus)?;
    let boite = boite.try_into().map_err(|_| refus)?;
    Ok(InvitationLue {
        ik: *ik,
        boite,
        secret,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conversation::{IdentiteCompte, creer_conversation, key_package_compte};
    use ed25519_dalek::SigningKey;

    /// Énoncé signé d'une entrée d'annuaire : « shhgone/v1/annuaire » ‖ longueur (u8) ‖ pseudo ‖ `ik`
    /// ‖ jour (u32 gros-boutiste). `pseudo` fait 1 à 64 octets (vérifié par l'appelant).
    fn enonce_entree(pseudo: &[u8], ik: &[u8; 32], jour: u32) -> Vec<u8> {
        let mut m = Vec::with_capacity(ETIQUETTE_ANNUAIRE.len() + 1 + pseudo.len() + 36);
        m.extend_from_slice(ETIQUETTE_ANNUAIRE);
        m.push(pseudo.len() as u8);
        m.extend_from_slice(pseudo);
        m.extend_from_slice(ik);
        m.extend_from_slice(&jour.to_be_bytes());
        m
    }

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

    /// Trousseau neuf du compte `n`, créé au jour `JOUR`.
    fn trousseau(n: u8) -> Trousseau {
        Trousseau::nouveau(&[n ^ 0xA5; 32], JOUR)
    }

    /// Clé de demandes courante du compte `n`.
    fn cd(n: u8) -> CleDemandes {
        trousseau(n).cle_certifiee(&cle(n), &BOITE).unwrap()
    }

    /// Scelle pour la clé `c`, présentée comme celle de `cle(2)`, au jour `JOUR`.
    fn sc(d: &Demande, c: &CleDemandes) -> Result<[u8; TAILLE_DEMANDE]> {
        sceller_demande(d, &cle(2).ik(), c, &BOITE, JOUR)
    }

    fn ouvrir(n: u8, blob: &[u8]) -> Result<(Demande, [u8; 32])> {
        trousseau(n).ouvrir_demande(blob, &BOITE)
    }

    fn demande(message: &str) -> Demande {
        Demande {
            ik: cle(1).ik(),
            parle: Parle::signer(&cle(1), JOUR, &cle(2).ik()),
            entree_signee: entree("Chloé", &cle(1).ik(), JOUR, &serveur()),
            welcome: vec![0x57; 4_000],
            message: message.to_owned(),
            preuve_qr: None,
            vignette: None,
            age: None,
        }
    }

    /// Valeurs calculées à part (HMAC-SHA-256 et HKDF, en Python).
    #[test]
    fn jetons_du_qr_et_du_lien() {
        let hex: String = jeton_qr(&[5; 16])
            .iter()
            .map(|o| format!("{o:02x}"))
            .collect();
        assert_eq!(
            hex,
            "0602732717ebf6776f38f47a175d50a7e96eed77e5876a24259c4529daf1582c"
        );
        let hex: String = jeton_lien(&[5; 16])
            .iter()
            .map(|o| format!("{o:02x}"))
            .collect();
        assert_eq!(
            hex,
            "d9d1100849a54735676a727fd1df33e27fbdc3b897a8fd7408c8b3ce499bc547"
        );
    }

    #[test]
    fn etiquettes_sans_prefixe() {
        let e: [&[u8]; 16] = [
            crate::identite::ETIQUETTE_CERTIFICAT,
            ETIQUETTE_CLE_DEMANDES,
            ETIQUETTE_BOITE,
            ETIQUETTE_ANNUAIRE,
            ETIQUETTE_AGE,
            INFO_DEMANDE,
            ETIQUETTE_PREUVE_QR,
            ETIQUETTE_JETON_QR,
            ETIQUETTE_LIEN,
            ETIQUETTE_JETON_LIEN.as_bytes(),
            ETIQUETTE_CLE_LIEN.as_bytes(),
            ETIQUETTE_CLE_JETONS,
            crate::signalement::ETIQUETTE_PARLE,
            crate::signalement::ETIQUETTE_SIGNALEMENT,
            crate::signalement::INFO_TEXTE_SIGNALEMENT,
            crate::signalement::INFO_TEXTE_CONTESTATION,
        ];
        for (i, a) in e.iter().enumerate() {
            assert!(a.starts_with(b"shhgone/v"));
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
        let pk = cd(2);
        assert_eq!(pk.cle.len(), TAILLE_CLE_DEMANDES);
        assert_eq!(pk.jour, JOUR);
        // Même aléa, même clé ; autre aléa, autre clé ; rien ne vient de la graine d'identité.
        assert_eq!(pk, cd(2));
        assert_ne!(pk.cle, cd(3).cle);
        let autre = Trousseau::nouveau(&[9; 32], JOUR);
        assert_ne!(autre.cle_certifiee(&cle(2), &BOITE).unwrap().cle, pk.cle);
        let d = demande("Salut, c'est Chloé 👋");
        let blob = sc(&d, &pk).unwrap();
        let (o, empreinte) = ouvrir(2, &blob).unwrap();
        assert_eq!(o, d);
        assert_eq!(empreinte, sha256(&blob));
        // Même demande scellée deux fois : blobs et empreintes différents (aléa HPKE) ; le même
        // blob ouvert deux fois : même empreinte (demande rejouée reconnue).
        let blob2 = sc(&d, &pk).unwrap();
        assert_ne!(blob, blob2);
        assert_eq!(ouvrir(2, &blob).unwrap().1, empreinte);
        // Message nettoyé à l'envoi ; message vide permis ; entrée signée vide permise.
        let mut d = demande("  bonjour\u{202E}  ");
        d.entree_signee.clear();
        let (o, _) = ouvrir(2, &sc(&d, &pk).unwrap()).unwrap();
        assert_eq!(o.message, "bonjour");
        assert!(o.entree_signee.is_empty());
        let (o, _) = ouvrir(2, &sc(&demande(""), &pk).unwrap()).unwrap();
        assert_eq!(o.message, "");
        // Avec preuve QR.
        let d = Demande {
            preuve_qr: Some(preuve_qr(&[9; 16], &cle(1).ik())),
            vignette: None,
            ..demande("vu au café")
        };
        let (o, _) = ouvrir(2, &sc(&d, &pk).unwrap()).unwrap();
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
        let (o, _) = ouvrir(2, &sc(&d, &cd(2)).unwrap()).unwrap();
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

    fn vignette(taille: usize) -> Vec<u8> {
        let mut v = vec![9; taille];
        v[..3].copy_from_slice(&[0xFF, 0xD8, 0xFF]);
        v
    }

    /// Vrai Welcome, pseudo le plus long, preuve QR, 200 lettres accentuées : la plus grande
    /// vignette tient. Un message fait d'émojis la laisse, la demande part.
    #[test]
    fn vignette_avec_vrai_welcome_et_message_plein() {
        let a = IdentiteCompte::nouvelle(&cle(1), JOUR).unwrap();
        let b = IdentiteCompte::nouvelle(&cle(2), JOUR).unwrap();
        let kp_b = key_package_compte(&b).unwrap();
        let (_, welcome) = creer_conversation(&a, &kp_b, &cle(2).ik()).unwrap();
        let mut d = Demande {
            welcome,
            entree_signee: entree(&"b".repeat(64), &cle(1).ik(), JOUR, &serveur()),
            preuve_qr: Some([7; 32]),
            vignette: Some(vignette(VIGNETTE_MAX)),
            age: Some([8; 68]),
            ..demande(&"é".repeat(MESSAGE_DEMANDE_MAX))
        };
        let (o, _) = ouvrir(2, &sc(&d, &cd(2)).unwrap()).unwrap();
        let champs = [d.entree_signee.len(), d.welcome.len(), d.message.len()];
        let reste = TAILLE_CLAIR - EN_TETE_CLAIR - 2 - champs.iter().sum::<usize>();
        println!("Welcome {}, reste {reste}", d.welcome.len());
        assert!(o == d, "reste {reste}");
        d.message = "👩‍👩‍👧".repeat(190);
        let (o, _) = ouvrir(2, &sc(&d, &cd(2)).unwrap()).unwrap();
        assert!(o.vignette.is_none() && o.message == d.message);
    }

    /// Avec ou sans vignette ; d'une autre longueur, il est ignoré et la demande reste.
    #[test]
    fn age_d_une_demande() {
        for v in [None, Some(vignette(900))] {
            let d = Demande {
                vignette: v,
                age: Some([8; 68]),
                ..demande("ab")
            };
            assert_eq!(ouvrir(2, &sc(&d, &cd(2)).unwrap()).unwrap().0, d);
        }
        let base = demande("ab");
        let debut = EN_TETE_CLAIR + base.entree_signee.len() + 4_000 + 2;
        let mut c = clair(&base);
        c[debut + 2..debut + 4].copy_from_slice(&3u16.to_be_bytes());
        c[debut + 4..debut + 7].copy_from_slice(&[1, 2, 3]);
        let blob = sceller_clair(&c, &cd(2).cle, INFO_DEMANDE);
        assert_eq!(ouvrir(2, &blob).unwrap().0, base);
    }

    /// App modifiée : vignette trop grande ou d'un autre format ignorée, la demande reste ; une
    /// longueur menteuse, elle, refuse la demande comme avant.
    #[test]
    fn vignette_hors_des_regles_ignoree() {
        let base = demande("ab");
        let debut = EN_TETE_CLAIR + base.entree_signee.len() + 4_000 + 2;
        let avec = |v: &[u8]| {
            let mut c = clair(&base);
            c[debut..debut + 2].copy_from_slice(&(v.len() as u16).to_be_bytes());
            c[debut + 2..debut + 2 + v.len()].copy_from_slice(v);
            ouvrir(2, &sceller_clair(&c, &cd(2).cle, INFO_DEMANDE))
        };
        for v in [
            vignette(VIGNETTE_MAX + 1),
            b"GIF89a".to_vec(),
            b"<svg onload=x>".to_vec(),
            b"RIFF\x04\0\0\0WAVE".to_vec(),
            vec![0xFF, 0xD8],
        ] {
            assert!(!vignette_valide(&v));
            assert_eq!(avec(&v).unwrap().0, base);
            // La nôtre n'est jamais envoyée ainsi.
            let d = Demande {
                vignette: Some(v),
                ..base.clone()
            };
            assert_eq!(ouvrir(2, &sc(&d, &cd(2)).unwrap()).unwrap().0, base);
        }
        let webp = b"RIFF\x04\0\0\0WEBP".to_vec();
        assert_eq!(avec(&webp).unwrap().0.vignette, Some(webp));
        let mut c = clair(&base);
        c[debut..debut + 2].copy_from_slice(&u16::MAX.to_be_bytes());
        let blob = sceller_clair(&c, &cd(2).cle, INFO_DEMANDE);
        assert_eq!(ouvrir(2, &blob).unwrap_err(), Error::DemandeInvalide);
    }

    #[test]
    fn demande_taille_fixe() {
        let pk = cd(2);
        let petite = sc(&demande(""), &pk).unwrap();
        // Contenu le plus grand possible : remplit le clair à l'octet près.
        let mut d = demande(&"é".repeat(MESSAGE_DEMANDE_MAX));
        d.preuve_qr = Some([7; 32]);
        let reste = TAILLE_CLAIR - EN_TETE_CLAIR - d.entree_signee.len() - d.message.len();
        d.welcome = vec![1; reste];
        let pleine = sc(&d, &pk).unwrap();
        assert_eq!(petite.len(), TAILLE_DEMANDE);
        assert_eq!(pleine.len(), TAILLE_DEMANDE);
        assert_eq!(ouvrir(2, &pleine).unwrap().0, d);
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
        let pk = cd(2);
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
        assert_eq!(sc(&demande("www.x.fr"), &cd(2)), Err(Error::LienInterdit));
    }

    #[test]
    fn demande_mauvaise_cle_refusee() {
        let pk = cd(2);
        let blob = sc(&demande("salut"), &pk).unwrap();
        // Autre compte.
        assert_eq!(ouvrir(3, &blob).unwrap_err(), Error::DemandeInvalide);
        // Autre boîte (demande recopiée sous un autre compte).
        assert_eq!(
            trousseau(2).ouvrir_demande(&blob, &[8; 16]).unwrap_err(),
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
                ouvrir(2, &b).unwrap_err(),
                Error::DemandeInvalide,
                "{i} {x}"
            );
        }
        assert_eq!(ouvrir(2, &blob[1..]).unwrap_err(), Error::DemandeInvalide);
        let mut long = blob.to_vec();
        long.push(0);
        assert_eq!(ouvrir(2, &long).unwrap_err(), Error::DemandeInvalide);
        // Clé publique de mauvaise taille au scellement.
        let mut courte = pk.clone();
        courte.cle.remove(0);
        assert_eq!(sc(&demande("x"), &courte), Err(Error::CleDemandesInvalide));
    }

    /// Clairs mal formés, chiffrés pour de bon : chacun est refusé à l'ouverture. Une demande de
    /// l'ancien format (`info` de la version 2) aussi.
    #[test]
    fn demande_clair_mal_forme_refuse() {
        let pk = cd(2).cle;
        let bon = clair(&demande("salut"));
        assert!(ouvrir(2, &sceller_clair(&bon, &pk, INFO_DEMANDE)).is_ok());
        assert_eq!(
            ouvrir(2, &sceller_clair(&bon, &pk, b"shhgone/v2/demande/scellee")).unwrap_err(),
            Error::DemandeInvalide
        );
        let mut cas: Vec<Vec<u8>> = Vec::new();
        let mut c = bon.clone();
        c[0] = 1; // version
        cas.push(c);
        let mut c = bon.clone();
        c[101] = 2; // présence de la preuve ni 0 ni 1
        cas.push(c);
        let mut c = bon.clone();
        c[108] = 1; // preuve absente mais non nulle
        cas.push(c);
        let mut c = bon.clone();
        *c.last_mut().unwrap() = 1; // bourrage non nul
        cas.push(c);
        let mut c = bon.clone();
        c[134..136].copy_from_slice(&u16::MAX.to_be_bytes()); // longueur hors du clair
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
                ouvrir(2, &sceller_clair(c, &pk, INFO_DEMANDE)).unwrap_err(),
                Error::DemandeInvalide,
                "cas {i}"
            );
        }
    }

    /// Clair encodé sans règle du message (pour fabriquer des cas refusés).
    fn clair(d: &Demande) -> Vec<u8> {
        let mut c = vec![VERSION];
        c.extend_from_slice(&d.ik);
        c.extend_from_slice(&d.parle.octets());
        c.push(u8::from(d.preuve_qr.is_some()));
        c.extend_from_slice(&d.preuve_qr.unwrap_or([0; 32]));
        for champ in [&d.entree_signee[..], &d.welcome, d.message.as_bytes()] {
            c.extend_from_slice(&(champ.len() as u16).to_be_bytes());
            c.extend_from_slice(champ);
        }
        c.resize(TAILLE_CLAIR, 0);
        c
    }

    fn sceller_clair(c: &[u8], pk: &[u8], info: &[u8]) -> Vec<u8> {
        let ct = RustCrypto::default()
            .hpke_seal(SUITE.hpke_config(), pk, info, &BOITE, c)
            .unwrap();
        [ct.kem_output.as_slice(), ct.ciphertext.as_slice()].concat()
    }

    #[test]
    fn cle_demandes_certifiee() {
        let (a, b) = (cle(1), cle(2));
        let c = cd(1);
        verifier_cle_demandes(&a.ik(), &c, &BOITE, JOUR).unwrap();
        let refus = Err(Error::CleDemandesInvalide);
        let avec = |f: &dyn Fn(&mut CleDemandes)| {
            let mut x = c.clone();
            f(&mut x);
            x
        };
        // Signature d'une autre IK sur la même clé ; clé d'une autre IK ; autre IK attendue.
        let cert_b = trousseau(1).cle_certifiee(&b, &BOITE).unwrap().cert;
        assert_eq!(
            verifier_cle_demandes(&a.ik(), &avec(&|x| x.cert = cert_b), &BOITE, JOUR),
            refus
        );
        let cle_b = cd(2).cle;
        assert_eq!(
            verifier_cle_demandes(&a.ik(), &avec(&|x| x.cle = cle_b.clone()), &BOITE, JOUR),
            refus
        );
        assert_eq!(verifier_cle_demandes(&b.ik(), &c, &BOITE, JOUR), refus);
        // Jour, clé ou signature modifiés ; tailles fausses.
        for f in [
            (&|x: &mut CleDemandes| x.jour += 1) as &dyn Fn(&mut CleDemandes),
            &|x| x.cle[600] ^= 1,
            &|x| x.cert[0] ^= 1,
            &|x| x.cle.truncate(1_215),
            &|x| x.cle.push(0),
        ] {
            assert_eq!(
                verifier_cle_demandes(&a.ik(), &avec(f), &BOITE, JOUR),
                refus
            );
        }
        // Autre boîte ; certificat de la version 3 (sans boîte) sur la même clé.
        assert_eq!(verifier_cle_demandes(&a.ik(), &c, &[0; 16], JOUR), refus);
        let v3 = a
            .signataire()
            .sign(&[&b"shhgone/v3/cle-demandes"[..], &JOUR.to_be_bytes(), &c.cle].concat())
            .to_bytes();
        assert_eq!(
            verifier_cle_demandes(&a.ik(), &avec(&|x| x.cert = v3), &BOITE, JOUR),
            refus
        );
        // `ik` hors de la courbe.
        let mut y = [0u8; 32];
        y[0] = 2;
        assert_eq!(verifier_cle_demandes(&y, &c, &BOITE, JOUR), refus);
    }

    /// Âge d'une clé bien certifiée : du jour de l'appareil − 31 à + 1, sinon périmée ; un
    /// certificat faux passe avant (`cle_demandes_invalide`).
    #[test]
    fn cle_demandes_perimee() {
        let (ik, c) = (cle(1).ik(), cd(1));
        for auj in [JOUR - 1, JOUR, JOUR + 30, JOUR + 31] {
            verifier_cle_demandes(&ik, &c, &BOITE, auj).unwrap();
        }
        for auj in [0, JOUR - 2, JOUR + 32, u32::MAX] {
            assert_eq!(
                verifier_cle_demandes(&ik, &c, &BOITE, auj),
                Err(Error::CleDemandesPerimee),
                "{auj}"
            );
        }
        // Bornes de u32 : pas de débordement.
        let t = Trousseau::nouveau(&[1; 32], u32::MAX);
        let c = t.cle_certifiee(&cle(1), &BOITE).unwrap();
        verifier_cle_demandes(&ik, &c, &BOITE, u32::MAX).unwrap();
        assert_eq!(
            verifier_cle_demandes(&ik, &c, &BOITE, 0),
            Err(Error::CleDemandesPerimee)
        );
        let mut faux = c;
        faux.cert[1] ^= 1;
        assert_eq!(
            verifier_cle_demandes(&ik, &faux, &BOITE, 0),
            Err(Error::CleDemandesInvalide)
        );
    }

    /// Le scellement vérifie lui-même la clé : une clé substituée (par le serveur), un certificat
    /// d'une autre `IK` ou une clé périmée sont refusés avant tout chiffrement.
    #[test]
    fn sceller_refuse_cle_non_certifiee() {
        let (b, c) = (cle(2), cle(3));
        let d = demande("salut");
        let (cd_b, cd_c) = (cd(2), cd(3));
        let refus = Err(Error::CleDemandesInvalide);
        let sceller = |ik: &[u8; 32], k: &CleDemandes| sceller_demande(&d, ik, k, &BOITE, JOUR);
        // Bon chemin.
        assert_eq!(ouvrir(2, &sceller(&b.ik(), &cd_b).unwrap()).unwrap().0, d);
        // Clé d'un autre compte (substituée), avec son propre certificat ou celui de B.
        assert_eq!(sceller(&b.ik(), &cd_c), refus);
        let melange = CleDemandes {
            cert: cd_b.cert,
            ..cd_c.clone()
        };
        assert_eq!(sceller(&b.ik(), &melange), refus);
        // `IK` attendue autre, clé modifiée.
        assert_eq!(sceller(&c.ik(), &cd_b), refus);
        let mut m = cd_b.clone();
        m.cle[0] ^= 1;
        assert_eq!(sceller(&b.ik(), &m), refus);
        // Clé trop vieille ou de l'avenir pour l'appareil qui scelle.
        for auj in [JOUR - 2, JOUR + 32] {
            assert_eq!(
                sceller_demande(&d, &b.ik(), &cd_b, &BOITE, auj),
                Err(Error::CleDemandesPerimee)
            );
        }
    }

    /// Rotation : rien avant 7 jours ; au 7e, une nouvelle clé, l'ancienne ouvre encore ses
    /// demandes ; 31 jours après la publication de la nouvelle, l'ancienne est effacée.
    #[test]
    fn trousseau_rotation() {
        let b = cle(2);
        let mut t = trousseau(2);
        let c0 = t.cle_certifiee(&b, &BOITE).unwrap();
        let blob0 = sc(&demande("avant"), &c0).unwrap();
        assert!(!t.tourner(&[1; 32], JOUR + 6));
        assert_eq!(t.cle_certifiee(&b, &BOITE).unwrap(), c0);
        assert!(!t.a_publier());
        assert!(t.tourner(&[1; 32], JOUR + 7));
        assert!(t.a_publier());
        let c1 = t.cle_certifiee(&b, &BOITE).unwrap();
        assert_eq!(c1.jour, JOUR + 7);
        assert_ne!(c1.cle, c0.cle);
        let blob1 = sceller_demande(&demande("après"), &b.ik(), &c1, &BOITE, JOUR + 7).unwrap();
        assert_eq!(t.ouvrir_demande(&blob0, &BOITE).unwrap().0.message, "avant");
        assert_eq!(t.ouvrir_demande(&blob1, &BOITE).unwrap().0.message, "après");
        // Le trousseau d'avant la rotation n'ouvre pas une demande faite pour la nouvelle clé.
        assert_eq!(ouvrir(2, &blob1).unwrap_err(), Error::DemandeInvalide);
        // Tant que la nouvelle clé n'est pas publiée, l'ancienne n'est jamais effacée.
        assert!(!t.tourner(&[2; 32], JOUR + 7));
        let mut hors_ligne = Trousseau::importer(&t.exporter()).unwrap();
        assert!(hors_ligne.tourner(&[2; 32], JOUR + 400));
        assert!(hors_ligne.ouvrir_demande(&blob0, &BOITE).is_ok());
        // Publiée au jour J + 9 : l'ancienne reste jusqu'à J + 40, effacée à J + 41.
        t.publiee(JOUR + 9);
        assert!(!t.a_publier());
        t.publiee(JOUR + 20);
        let mut u = Trousseau::importer(&t.exporter()).unwrap();
        u.tourner(&[3; 32], JOUR + 40);
        assert!(u.ouvrir_demande(&blob0, &BOITE).is_ok());
        u.tourner(&[4; 32], JOUR + 41);
        assert_eq!(
            u.ouvrir_demande(&blob0, &BOITE).unwrap_err(),
            Error::DemandeInvalide
        );
        assert!(u.ouvrir_demande(&blob1, &BOITE).is_ok());
        // Horloge reculée : une clé d'un jour dans l'avenir reste, de deux jours est remplacée.
        let mut r = trousseau(2);
        assert!(!r.tourner(&[5; 32], JOUR - 1));
        assert!(r.tourner(&[5; 32], JOUR - 2));
        assert_eq!(r.cle_certifiee(&b, &BOITE).unwrap().jour, JOUR - 2);
        assert!(r.ouvrir_demande(&blob0, &BOITE).is_ok());
    }

    #[test]
    fn trousseau_garde_et_relu() {
        let mut t = trousseau(2);
        t.tourner(&[1; 32], JOUR + 7);
        t.tourner(&[2; 32], JOUR + 14);
        t.publiee(JOUR + 14);
        t.tourner(&[3; 32], JOUR + 21);
        let e = t.exporter();
        assert_eq!(e.len(), 2 + 4 * 40);
        assert_eq!(e[..2], [1, 4]);
        // Courante : aléa, jour, pas remplacée ; la plus ancienne en dernier, remplacée à J + 14.
        assert_eq!(e[2..34], [3; 32]);
        assert_eq!(e[34..38], (JOUR + 21).to_be_bytes());
        assert_eq!(e[38..42], [0xFF; 4]);
        assert_eq!(e[e.len() - 40..e.len() - 8], [2 ^ 0xA5; 32]);
        assert_eq!(e[e.len() - 4..], (JOUR + 14).to_be_bytes());
        let u = Trousseau::importer(&e).unwrap();
        assert_eq!(u.exporter(), e);
        assert!(u.a_publier());
        let refus = |o: &[u8]| assert!(matches!(Trousseau::importer(o), Err(Error::EtatIllisible)));
        refus(&[]);
        refus(&[1]);
        refus(&[1, 0]);
        refus(&e[..e.len() - 1]);
        refus(&[&e[..], &[0]].concat());
        let mut f = e.to_vec();
        f[0] = 2; // version
        refus(&f);
        let mut f = e.to_vec();
        f[1] = 3; // nombre de clés
        refus(&f);
        let mut f = e.to_vec();
        f[38..42].copy_from_slice(&JOUR.to_be_bytes()); // courante remplacée
        refus(&f);
        // 255 clés au plus : la 256e rotation ne fait rien.
        let mut t = trousseau(2);
        for i in 1..=254u32 {
            assert!(t.tourner(&[7; 32], JOUR + 7 * i));
        }
        assert!(!t.tourner(&[7; 32], JOUR + 7 * 255));
        assert_eq!(
            Trousseau::importer(&t.exporter()).unwrap().exporter()[1],
            255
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
    fn lien_aller_retour() {
        let c = cle(4);
        let boite = boite_demandes(&[0x22; 32]);
        let l = sceller_lien(&c, &boite, &[0x5A; 16]).unwrap();
        let texte = b64u(&*l.secret);
        assert_eq!(texte.len(), 22);
        assert_eq!(lire_lien(&texte), Ok(l.secret.clone()));
        let i = ouvrir_lien(&l.secret, &l.bloc).unwrap();
        assert_eq!((i.ik, i.boite, i.secret), (c.ik(), boite, *l.secret));

        let refus = Err(Error::InvitationInvalide);
        for s in [
            String::new(),
            texte[1..].to_owned(),
            format!("{texte}A"),
            format!("{texte}=="),
            format!(" {texte}"),
            format!("#{texte}"),
            format!("{}+", &texte[..21]),
        ] {
            assert_eq!(lire_lien(&s).err(), refus.clone().err(), "{s}");
        }

        // Altéré où que ce soit, d'une autre taille, ou celui d'un autre lien.
        for n in 0..TAILLE_BLOC_LIEN {
            let mut b = l.bloc;
            b[n] ^= 1;
            assert_eq!(ouvrir_lien(&l.secret, &b), refus, "{n}");
        }
        for b in [&l.bloc[..79], &[&l.bloc[..], &[0]].concat(), &[]] {
            assert_eq!(ouvrir_lien(&l.secret, b), refus);
        }
        let autre = sceller_lien(&c, &boite, &[0x5B; 16]).unwrap();
        assert_eq!(ouvrir_lien(&l.secret, &autre.bloc), refus);
        assert_eq!(ouvrir_lien(&autre.secret, &l.bloc), refus);
    }

    /// Qui a lu le lien a la clé du bloc : il ne peut pas pour autant le reposer à son nom.
    #[test]
    fn lien_repose_par_un_autre() {
        let boite = boite_demandes(&[0x22; 32]);
        let l = sceller_lien(&cle(4), &boite, &[0x5A; 16]).unwrap();
        for clair in [
            [&cle(5).ik()[..], &boite, &[0x5A; 16]].concat(),
            [&cle(4).ik()[..], &[1; 16], &[0x5A; 16]].concat(),
            [&cle(4).ik()[..], &boite, &[0x5B; 16]].concat(),
        ] {
            let mut bloc = Vec::with_capacity(TAILLE_BLOC_LIEN);
            let k = cle_lien(&l.secret);
            k.sceller(&NONCE_LIEN, &[], &clair, &mut bloc).unwrap();
            let r = ouvrir_lien(&l.secret, &bloc);
            assert_eq!(r, Err(Error::InvitationInvalide));
        }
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
