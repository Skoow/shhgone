//! Clés du contenu d'un fichier (spec §29.2 du site), tirées de sa graine aléatoire :
//!
//! - R (graine) : 32 octets aléatoires, portée par le message chiffré qui annonce le fichier ;
//! - K_contenu = HKDF(R, « shhdrop/v2/contenu »), importée dans le fournisseur ;
//! - C_engagement = HMAC-SHA-256(R, « shhdrop/v2/engagement »), dans l'en-tête en clair.
//!
//! Les octets de la clé AES passent une seule fois par `aes_import`, puis sont mis à zéro.
//! K_contenu est rendue comme [`Key`] : oubliée chez le fournisseur à sa destruction, sur tous
//! les chemins.
use crate::error::{Error, Result};
use crate::kdf::hkdf;
use crate::keys::Seed;
use crate::platform::{Key, Platform};
use core::cell::Cell;
use hmac::{KeyInit, Mac};
use std::rc::Rc;
use subtle::ConstantTimeEq;
use zeroize::Zeroizing;

/// Clés de contenu d'un paquet : K_contenu (tenue par le fournisseur) et engagement (32 octets).
/// Construites seulement par [`content_keys`] et [`content_keys_checked`] (champ privé).
pub struct ContentKeys<P: Platform> {
    pub k_contenu: Key<P>,
    pub engagement: [u8; 32],
    /// Vrai dès que K_contenu a chiffré un manifeste (`elements::seal_final_forme`) : une K_contenu
    /// n'en chiffre qu'un, sous un nonce fixe (nonce(B − 1, dernier)).
    manifest_sealed: Cell<bool>,
}

impl<P: Platform> ContentKeys<P> {
    /// Réserve K_contenu pour l'unique manifeste ; `cle_deja_utilisee` la seconde fois.
    pub(crate) fn use_for_manifest(&self) -> Result<()> {
        if self.manifest_sealed.replace(true) {
            return Err(Error::CleDejaUtilisee);
        }
        Ok(())
    }
}

// Debug écrit à la main : sans exiger `P: Debug`, et sans aucun octet secret.
impl<P: Platform> core::fmt::Debug for ContentKeys<P> {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.debug_struct("ContentKeys")
            .field("k_contenu", &self.k_contenu)
            .field("engagement", &self.engagement)
            .finish()
    }
}

/// Nouvelle graine R : 32 octets de l'aléa de la plateforme.
pub fn new_seed(p: &impl Platform) -> Result<Seed> {
    let mut r = Zeroizing::new([0u8; 32]);
    p.random(&mut *r)?;
    Ok(Seed::from_bytes(*r))
}

/// C_engagement = HMAC-SHA-256(R, « shhdrop/v2/engagement »). L'état HMAC est effacé à sa
/// destruction (fonction `zeroize` de `hmac`).
fn engagement(r: &Seed) -> Result<[u8; 32]> {
    // HMAC accepte une clé de toute longueur : l'erreur est impossible, rendue sans panique.
    let mut mac = <hmac::Hmac<sha2::Sha256> as KeyInit>::new_from_slice(r.as_bytes())
        .map_err(|_| Error::ChiffrementEchec)?;
    mac.update(b"shhdrop/v2/engagement");
    Ok(mac.finalize().into_bytes().into())
}

/// K_contenu et C_engagement tirés de R.
pub async fn content_keys<P: Platform>(p: &Rc<P>, r: &Seed) -> Result<ContentKeys<P>> {
    let engagement = engagement(r)?;
    let raw = hkdf::<32>(r.as_bytes(), "shhdrop/v2/contenu");
    let k_contenu = Key::import(p, raw).await?;
    Ok(ContentKeys {
        k_contenu,
        engagement,
        manifest_sealed: Cell::new(false),
    })
}

/// Clés de contenu à l'ouverture : vérifie d'abord que `engagement` (lu dans l'en-tête en
/// clair) est bien HMAC(R, « shhdrop/v2/engagement »), en temps constant (`subtle`) ; sinon
/// `paquet_corrompu`.
pub async fn content_keys_checked<P: Platform>(
    p: &Rc<P>,
    r: &Seed,
    engagement_read: &[u8],
) -> Result<ContentKeys<P>> {
    // `ct_eq` sur des tranches de longueurs différentes rend faux (la longueur est publique).
    if !bool::from(engagement(r)?.as_slice().ct_eq(engagement_read)) {
        return Err(Error::PaquetCorrompu);
    }
    content_keys(p, r).await
}
