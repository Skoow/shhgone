//! AES-256-GCM de RustCrypto (`aes-gcm`) et aléa des apps. Le site prend les deux de WebCrypto.
use crate::error::{Error, Result};
use aes_gcm::aead::{AeadInOut, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce, Tag};
use core::cell::RefCell;
use zeroize::{Zeroize, Zeroizing};

pub const TAG_LEN: usize = 16;
pub const NONCE_LEN: usize = 12;

type Tirage = Box<dyn FnMut(&mut [u8]) -> Result<()>>;

/// Générateur du système, ou tirages connus dans les essais.
pub struct Alea(RefCell<Tirage>);

impl Alea {
    pub fn new(tirage: Tirage) -> Self {
        Self(RefCell::new(tirage))
    }

    /// `aleatoire_indisponible` si la source échoue : jamais de zéros à la place.
    pub fn remplir(&self, out: &mut [u8]) -> Result<()> {
        (self.0.borrow_mut())(out)
    }
}

// La clé et ses tours sont effacés à la destruction : vérifié à la compilation.
const _: fn() = || {
    fn efface<T: zeroize::ZeroizeOnDrop>() {}
    efface::<Aes256Gcm>();
};

/// Clé dans une boîte : jamais déplacée, donc jamais copiée sans être effacée.
pub struct CleAes(Box<Aes256Gcm>);

impl CleAes {
    pub fn new(cle: &[u8; 32]) -> Self {
        Self(Box::new(Aes256Gcm::new(cle.into())))
    }

    /// Ajoute à `out` le chiffré de `clair`, puis son étiquette. L'appelant réserve la place : le clair y passe avant d'être
    /// chiffré sur place, et une réallocation en laisserait une copie.
    pub fn sceller(
        &self,
        nonce: &[u8; NONCE_LEN],
        ad: &[u8],
        clair: &[u8],
        out: &mut Vec<u8>,
    ) -> Result<()> {
        debug_assert!(out.capacity() - out.len() >= clair.len() + TAG_LEN);
        let debut = out.len();
        out.extend_from_slice(clair);
        let bloc = &mut out[debut..];
        match (self.0).encrypt_inout_detached(&Nonce::from(*nonce), ad, bloc.into()) {
            Ok(tag) => out.extend_from_slice(&tag),
            Err(_) => {
                out[debut..].zeroize();
                return Err(Error::ChiffrementEchec);
            }
        }
        Ok(())
    }

    /// Ajoute à `out` le clair de `chiffre` (étiquette à la fin). Une seule erreur, `paquet_corrompu`.
    pub fn ouvrir(
        &self,
        nonce: &[u8; NONCE_LEN],
        ad: &[u8],
        chiffre: &[u8],
        out: &mut Zeroizing<Vec<u8>>,
    ) -> Result<()> {
        let (c, tag) = chiffre
            .split_last_chunk::<TAG_LEN>()
            .ok_or(Error::PaquetCorrompu)?;
        debug_assert!(out.capacity() - out.len() >= c.len());
        let debut = out.len();
        out.extend_from_slice(c);
        let bloc = &mut out[debut..];
        (self.0)
            .decrypt_inout_detached(&Nonce::from(*nonce), ad, bloc.into(), &Tag::from(*tag))
            .map_err(|_| Error::PaquetCorrompu)
    }
}
