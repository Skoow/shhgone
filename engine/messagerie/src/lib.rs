//! Logique du client de la messagerie Shhgone, commune aux apps (iOS, Android) : ce que le site
//! fait en TypeScript dans `web/src/messagerie/`, porté ici pour que les apps n'aient qu'à brancher
//! leur réseau, leur stockage et leurs écrans. Machines à états pures : des événements entrent, des
//! actions sortent ; ni réseau, ni horloge, ni stockage ; aléa du système. Voir `README.md`.
#![forbid(unsafe_code)]

mod adieux;
pub mod annuaire;
pub mod app;
pub mod appels;
pub mod coffres;
pub mod compte;
pub mod contacts;
pub mod contrats;
pub mod conversations;
pub mod discussions;
pub mod fichiers;
mod fil;
mod garde;
pub mod hors_ligne;
pub mod inscription;
mod passes;
pub mod preuve;
pub mod profil;
pub mod protocole;
mod regles;
mod relais;
pub mod session;
pub mod suppression;
mod transport;

/// AES-256-GCM et aléa du système.
pub fn crypto() -> std::rc::Rc<shhdrop_core::native::RustCrypto> {
    let alea =
        |b: &mut [u8]| getrandom::fill(b).map_err(|_| shhdrop_core::Error::AleatoireIndisponible);
    std::rc::Rc::new(shhdrop_core::native::RustCrypto::new(Box::new(alea)))
}

pub use garde::{
    Appareil, Blocage, Conv, Envoi, EtatEnvoi, Garde, REFUSES, Refuse, Secret, echeance,
};
pub use regles::{Decision, Ik, Regles, decider};
pub use relais::Relais;
pub use transport::{
    Action, Contexte, ECHECS_RECU_MAX, Erreur, Etape, Evenement, Issue, Raison, Resultat, Signal,
    SurFichier, Transport,
};
