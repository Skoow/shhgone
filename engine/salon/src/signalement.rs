//! Signaler quelqu'un (conception `docs/conception/specs/2026-12-31-blocages-design.md`). Signatures
//! Ed25519 des clés d'identité, vérifiées par le serveur (`server/internal/annuaire/signalements.go`) ;
//! vecteurs communs `engine/vectors/signalement-v1.json`.
//!
//! - **« On s'est parlé »** ([`Parle`]), signée par X et remise à Y dans sa demande, ou avant d'accepter
//!   celle de Y : « shhgone/v1/parle » ‖ jour (u32 gros-boutiste, depuis 1970 UTC) ‖ `ik` X ‖ `ik` Y. Sans
//!   elle, personne ne peut signaler X. Y peut la montrer : elle dit que X lui a parlé, jamais ce qu'il a dit.
//! - **Signalement** de X par Y : « shhgone/v1/signalement » ‖ jour ‖ `ik` X ‖ `ik` Y ‖ motif (u8) ‖
//!   SHA-256(texte scellé).
//! - **Lire son propre blocage** : « shhgone/v1/limite » ‖ jour ‖ `ik`. **Le contester** :
//!   « shhgone/v1/contestation » ‖ jour ‖ `ik` ‖ SHA-256(texte scellé).
//! - **Texte scellé** vers la clé du propriétaire, seul à le lire : HPKE mode base de la suite des demandes de contact, `info` =
//!   « shhgone/v1/texte/signalement » ou « shhgone/v1/texte/contestation », AAD vide : `enc` (1 120) ‖ chiffré (15 248 + 16). Clair :
//!   version (1) ‖ `ik` visée, ou de qui conteste (32) ‖ motif (u8 ; 0 : contestation) ‖ jour (u32) ‖ longueur (u16) ‖ texte UTF-8 ‖
//!   nombre de photos (u8) ‖ graine (32) ‖ taille (u32) de chacune ‖ zéros. Vecteurs `engine/vectors/texte-scelle-v1.json`, ouverts par `server/internal/lecture`.
use crate::demande::{SUITE, TAILLE_CLAIR, TAILLE_CLE_DEMANDES, TAILLE_ENC};
use crate::error::{Error, Result};
use crate::identite::CleIdentite;
use crate::texte::preparer_texte;
use crate::traces::photo_sobre;
use ed25519_dalek::{Signature, Signer, VerifyingKey};
use openmls_rust_crypto::RustCrypto;
use openmls_traits::crypto::OpenMlsCrypto;
use shhdrop_core::aes::Alea;
use shhdrop_core::fichier::Fichier;
use shhdrop_core::kdf::sha256;
use unicode_segmentation::UnicodeSegmentation;
use zeroize::Zeroizing;

pub const ETIQUETTE_PARLE: &[u8] = b"shhgone/v1/parle";
pub const ETIQUETTE_SIGNALEMENT: &[u8] = b"shhgone/v1/signalement";
pub const ETIQUETTE_LIMITE: &[u8] = b"shhgone/v1/limite";
pub const ETIQUETTE_CONTESTATION: &[u8] = b"shhgone/v1/contestation";
/// Texte scellé d'un signalement ou d'une contestation, toujours de cette taille.
pub const TAILLE_TEXTE_SCELLE: usize = 16_384;
pub const INFO_TEXTE_SIGNALEMENT: &[u8] = b"shhgone/v1/texte/signalement";
pub const INFO_TEXTE_CONTESTATION: &[u8] = b"shhgone/v1/texte/contestation";
/// Graphèmes d'un texte au plus.
pub const TEXTE_SIGNALEMENT_MAX: usize = 1_000;
/// Photos d'un signalement, et octets d'une photo (JPEG) au plus.
pub const PHOTOS_SIGNALEMENT: usize = 3;
pub const PHOTO_SIGNALEMENT_MAX: usize = 15 * 65_536;
/// Jour ‖ signature.
pub const TAILLE_PARLE: usize = 68;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Motif {
    Harcelement = 1,
    Arnaque,
    FauxNom,
    Sexuel,
    Enfant,
    Autre,
    /// Et le suivant : pour un Moment public seulement.
    Violence,
    SansAccord,
}

impl Motif {
    pub fn lire(n: u64) -> Option<Self> {
        use Motif::*;
        let l = [
            Harcelement,
            Arnaque,
            FauxNom,
            Sexuel,
            Enfant,
            Autre,
            Violence,
            SansAccord,
        ];
        l.into_iter().find(|m| *m as u64 == n)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Parle {
    pub jour: u32,
    pub sig: [u8; 64],
}

impl Parle {
    /// La nôtre, pour l'identité `lui`.
    pub fn signer(cle: &CleIdentite, jour: u32, lui: &[u8; 32]) -> Self {
        let sig = cle.signataire().sign(&enonce_parle(&cle.ik(), lui, jour));
        let sig = sig.to_bytes();
        Self { jour, sig }
    }

    /// Signée par `lui`, pour `nous`, au plus tard `auj` : le serveur refuse un jour à venir.
    pub fn vaut(&self, lui: &[u8; 32], nous: &[u8; 32], auj: u32) -> bool {
        let m = enonce_parle(lui, nous, self.jour);
        let sig = Signature::from_bytes(&self.sig);
        self.jour <= auj.saturating_add(1)
            && VerifyingKey::from_bytes(lui).is_ok_and(|c| c.verify_strict(&m, &sig).is_ok())
    }

    pub fn octets(&self) -> [u8; TAILLE_PARLE] {
        let mut o = [0; TAILLE_PARLE];
        o[..4].copy_from_slice(&self.jour.to_be_bytes());
        o[4..].copy_from_slice(&self.sig);
        o
    }

    pub fn lire(o: &[u8; TAILLE_PARLE]) -> Self {
        let (jour, sig) = o.split_at(4);
        Self {
            jour: u32::from_be_bytes([jour[0], jour[1], jour[2], jour[3]]),
            sig: std::array::from_fn(|i| sig[i]),
        }
    }
}

fn enonce_parle(x: &[u8; 32], y: &[u8; 32], jour: u32) -> Vec<u8> {
    [ETIQUETTE_PARLE, &jour.to_be_bytes(), x, y].concat()
}

/// Signature de notre signalement de `vise` ; `texte` : ce qui part au serveur, déjà scellé.
pub fn signer_signalement(
    cle: &CleIdentite,
    jour: u32,
    vise: &[u8; 32],
    motif: Motif,
    texte: &[u8],
) -> [u8; 64] {
    let (jour, ik) = (jour.to_be_bytes(), cle.ik());
    let m = [
        ETIQUETTE_SIGNALEMENT,
        &jour,
        vise,
        &ik,
        &[motif as u8],
        &sha256(texte),
    ];
    cle.signataire().sign(&m.concat()).to_bytes()
}

/// Signature qui prouve que `cle` demande son propre blocage.
pub fn signer_limite(cle: &CleIdentite, jour: u32) -> [u8; 64] {
    let m = [ETIQUETTE_LIMITE, &jour.to_be_bytes(), &cle.ik()].concat();
    cle.signataire().sign(&m).to_bytes()
}

/// Signature de la contestation `texte`, déjà scellé, de son propre blocage.
pub fn signer_contestation(cle: &CleIdentite, jour: u32, texte: &[u8]) -> [u8; 64] {
    let (jour, ik) = (jour.to_be_bytes(), cle.ik());
    let m = [ETIQUETTE_CONTESTATION, &jour, &ik, &sha256(texte)].concat();
    cle.signataire().sign(&m).to_bytes()
}

/// Ce qui ouvre une photo envoyée ; part dans le texte scellé, nulle part ailleurs.
pub struct PhotoSignalee {
    graine: Zeroizing<[u8; 32]>,
    taille: u32,
}

/// Photo jointe à un signalement, prête à envoyer : un fichier de conversation d'un segment, sans nom, toujours de la
/// même taille, et sans lieu ni appareil ([`Error::Traces`]). L'appareil ne sait plus l'ouvrir, une fois [`PhotoSignalee`] effacée.
pub fn sceller_photo(jpeg: &[u8]) -> Result<(PhotoSignalee, Vec<u8>)> {
    if jpeg.is_empty() || jpeg.len() > PHOTO_SIGNALEMENT_MAX {
        return Err(Error::TropGrand);
    }
    if !photo_sobre(jpeg) {
        return Err(Error::Traces);
    }
    let taille = jpeg.len() as u32;
    let alea = Alea::new(Box::new(|o| {
        getrandom::fill(o).map_err(|_| shhdrop_core::Error::AleatoireIndisponible)
    }));
    let (mut graine, mut k) = (Zeroizing::new([0; 32]), Zeroizing::new([0; 32]));
    let tirage = alea.remplir(&mut *graine).and(alea.remplir(&mut *k));
    tirage.map_err(|_| Error::MlsInterne)?;
    let f = Fichier {
        r: &graine,
        k: &k,
        nom: "",
        mime: "image/jpeg",
        taille: taille.into(),
    };
    let (o, _) = f
        .sceller(&alea, 0, jpeg, None)
        .map_err(|_| Error::MlsInterne)?;
    Ok((PhotoSignalee { graine, taille }, o))
}

/// Texte d'un signalement de `vise`, vide permis, et de quoi ouvrir ses `photos` (dans l'ordre de leur envoi), pour
/// `cle`, la clé publique du propriétaire.
pub fn sceller_signalement(
    cle: &[u8; TAILLE_CLE_DEMANDES],
    vise: &[u8; 32],
    motif: Motif,
    jour: u32,
    texte: &str,
    photos: &[PhotoSignalee],
) -> Result<Box<[u8; TAILLE_TEXTE_SCELLE]>> {
    let (info, motif) = (INFO_TEXTE_SIGNALEMENT, motif as u8);
    sceller(cle, info, vise, motif, jour, texte, photos)
}

/// Texte de la contestation de son propre blocage par `ik`, pour `cle`, la clé publique du propriétaire.
pub fn sceller_contestation(
    cle: &[u8; TAILLE_CLE_DEMANDES],
    ik: &[u8; 32],
    jour: u32,
    texte: &str,
) -> Result<Box<[u8; TAILLE_TEXTE_SCELLE]>> {
    sceller(cle, INFO_TEXTE_CONTESTATION, ik, 0, jour, texte, &[])
}

fn sceller(
    cle: &[u8; TAILLE_CLE_DEMANDES],
    info: &[u8],
    ik: &[u8; 32],
    motif: u8,
    jour: u32,
    texte: &str,
    photos: &[PhotoSignalee],
) -> Result<Box<[u8; TAILLE_TEXTE_SCELLE]>> {
    let texte = match texte {
        "" => String::new(),
        t => preparer_texte(t)?,
    };
    if texte.graphemes(true).count() > TEXTE_SIGNALEMENT_MAX {
        return Err(Error::TexteTropLong);
    }
    let longueur = u16::try_from(texte.len()).map_err(|_| Error::TexteTropLong)?;
    let mut clair = Zeroizing::new(Vec::with_capacity(TAILLE_CLAIR));
    clair.push(1);
    clair.extend_from_slice(ik);
    clair.push(motif);
    clair.extend_from_slice(&jour.to_be_bytes());
    clair.extend_from_slice(&longueur.to_be_bytes());
    clair.extend_from_slice(texte.as_bytes());
    clair.push(photos.len() as u8);
    for p in photos {
        clair.extend_from_slice(&*p.graine);
        clair.extend_from_slice(&p.taille.to_be_bytes());
    }
    if photos.len() > PHOTOS_SIGNALEMENT || clair.len() > TAILLE_CLAIR {
        return Err(Error::TexteTropLong);
    }
    clair.resize(TAILLE_CLAIR, 0);
    let ct = RustCrypto::default()
        .hpke_seal(SUITE.hpke_config(), cle, info, &[], &clair)
        .map_err(|_| Error::MlsInterne)?;
    let (enc, chiffre) = (ct.kem_output.as_slice(), ct.ciphertext.as_slice());
    let mut blob = Box::new([0; TAILLE_TEXTE_SCELLE]);
    if enc.len() != TAILLE_ENC || enc.len() + chiffre.len() != blob.len() {
        return Err(Error::MlsInterne);
    }
    blob[..TAILLE_ENC].copy_from_slice(enc);
    blob[TAILLE_ENC..].copy_from_slice(chiffre);
    Ok(blob)
}
