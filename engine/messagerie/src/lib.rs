//! Logique du client de la messagerie Shhgone, commune aux apps (iOS, Android) : ce que le site
//! fait en TypeScript dans `web/src/messagerie/`, porté ici pour que les apps n'aient qu'à brancher
//! leur réseau, leur stockage et leurs écrans. Machines à états pures : des événements entrent, des
//! actions sortent ; ni réseau, ni horloge, ni stockage ; aléa du système. Voir `README.md`.
#![forbid(unsafe_code)]

mod adieux;
pub mod annuaire;
pub mod app;
pub mod appels;
pub mod canaux;
pub mod coffres;
pub mod compte;
pub mod contacts;
pub mod contrats;
pub mod conversations;
pub mod discussions;
mod espace;
pub mod fichiers;
mod fil;
mod garde;
pub mod hors_ligne;
pub mod inscription;
pub mod maintenance;
mod passes;
pub mod preuve;
pub mod profil;
pub mod protocole;
mod regles;
mod relais;
pub mod session;
pub mod suppression;
mod transport;

/// Aléa du système.
pub fn hasard() -> shhdrop_core::aes::Alea {
    shhdrop_core::aes::Alea::new(Box::new(|b| {
        getrandom::fill(b).map_err(|_| shhdrop_core::Error::AleatoireIndisponible)
    }))
}

pub use garde::{
    Appareil, Blocage, Conv, Depart, Envoi, EtatEnvoi, Garde, Groupe, REFUSES, Refuse, Secret,
    echeance,
};
pub use regles::{Decision, Ik, Regles, decider};
pub use relais::Relais;
pub use transport::{
    Action, Contexte, ECHECS_RECU_MAX, Erreur, Etape, Evenement, Issue, Raison, Resultat, Signal,
    SurFichier, Transport,
};
