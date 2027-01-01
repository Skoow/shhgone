//! Signaler quelqu'un (conception `docs/conception/specs/2026-12-31-blocages-design.md`). Signatures
//! Ed25519 des clés d'identité, vérifiées par le serveur (`server/internal/annuaire/signalements.go`) ;
//! vecteurs communs `engine/vectors/signalement-v1.json`.
//!
//! - **« On s'est parlé »** ([`Parle`]), signée par X et remise à Y dans sa demande, ou avant d'accepter
//!   celle de Y : « shhgone/v1/parle » ‖ jour (u32 gros-boutiste, depuis 1970 UTC) ‖ `ik` X ‖ `ik` Y. Sans
//!   elle, personne ne peut signaler X. Y peut la montrer : elle dit que X lui a parlé, jamais ce qu'il a dit.
//! - **Signalement** de X par Y : « shhgone/v1/signalement » ‖ jour ‖ `ik` X ‖ `ik` Y ‖ motif (u8) ‖
//!   SHA-256(texte scellé).
use crate::identite::CleIdentite;
use ed25519_dalek::{Signature, Signer, VerifyingKey};
use shhdrop_core::kdf::sha256;

pub const ETIQUETTE_PARLE: &[u8] = b"shhgone/v1/parle";
pub const ETIQUETTE_SIGNALEMENT: &[u8] = b"shhgone/v1/signalement";
/// Texte scellé d'un signalement, toujours de cette taille.
pub const TAILLE_TEXTE_SCELLE: usize = 16_384;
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
