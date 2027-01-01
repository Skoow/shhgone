//! Moteur Shhdrop, commun au site (WebAssembly) et aux apps : clés du compte, pseudo, jetons anonymes, chiffrement et
//! format des fichiers. Aucune dépendance au navigateur, à l'horloge, aux fichiers ni au réseau ; l'aléa et
//! l'AES-GCM viennent de la plateforme.
#![forbid(unsafe_code)]

#[cfg(not(target_arch = "wasm32"))]
pub mod aes;
#[cfg(not(target_arch = "wasm32"))]
pub mod cles;
pub mod compte;
pub mod encoding;
mod error;
#[cfg(not(target_arch = "wasm32"))]
pub mod fichier;
pub mod format;
#[cfg(feature = "jetons")]
pub mod jetons;
pub mod kdf;
mod keys;
pub mod texte;

pub use error::{Error, Result};
pub use keys::{KLien, KMdp};
