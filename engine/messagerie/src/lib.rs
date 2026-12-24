//! Logique du client de la messagerie Shhgone, commune aux apps (iOS, Android) : ce que le site
//! fait en TypeScript dans `web/src/messagerie/`, porté ici pour que les apps n'aient qu'à brancher
//! leur réseau, leur stockage et leurs écrans. Machines à états pures : des événements entrent, des
//! actions sortent ; ni réseau, ni horloge, ni stockage, ni aléa caché. Voir `README.md`.
#![forbid(unsafe_code)]

mod garde;
pub mod protocole;
mod relais;
mod transport;

pub use garde::{Conv, Envoi, EtatEnvoi, Garde};
pub use relais::Relais;
pub use transport::{
    Action, Contexte, ECHECS_RECU_MAX, Erreur, Etape, Evenement, Issue, Raison, Resultat, Signal,
    Transport,
};
