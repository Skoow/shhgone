//! Pont entre l'app Flutter et le moteur (conception `docs/conception/specs/2026-12-31-pont-app-moteur-design.md`).
//! Une tête ([`tete::Tete`]) tient le compte, ses clés et la machine du moteur ; l'hôte, en Dart, ne
//! fait que du réseau, du stockage d'octets scellés et des minuteurs, dans l'ordre des actions rendues.
#![deny(unsafe_code)]

mod appels;
mod attente;
mod cachees;
mod coffret;
mod depart;
mod ffi;
mod flux;
mod pieces;
mod porte;
mod tete;
mod trame;
mod vues;

pub use ffi::{shh_fermer, shh_liberer, shh_ouvrir, shh_traiter};
