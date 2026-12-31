//! Moteur Shhdrop : clés du compte, pseudo, jetons anonymes, chiffrement et format des fichiers,
//! communs au site (WebAssembly) et aux apps. Aucune dépendance au navigateur, à l'horloge, aux fichiers ni au réseau :
//! l'aléa et l'AES-GCM sont fournis par la plateforme.
#![forbid(unsafe_code)]

#[cfg(not(target_arch = "wasm32"))]
pub mod cles;
pub mod compte;
pub mod elements;
pub mod encoding;
pub mod envelope;
mod error;
#[cfg(not(target_arch = "wasm32"))]
pub mod fichier;
pub mod format;
#[cfg(feature = "jetons")]
pub mod jetons;
pub mod kdf;
mod keys;
pub mod manifest;
#[cfg(not(target_arch = "wasm32"))]
pub mod native;
pub mod platform;
pub mod reader;
pub mod texte;

pub use error::{Error, Result};
pub use keys::{KLien, KMdp, Seed};
