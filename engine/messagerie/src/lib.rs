//! Logique du client de la messagerie Shhgone, commune aux apps (iOS, Android) : ce que le site
//! fait en TypeScript dans `web/src/messagerie/`, porté ici pour que les apps n'aient qu'à brancher
//! leur réseau, leur stockage et leurs écrans. Machines à états pures : des événements entrent, des
//! actions sortent ; ni réseau, ni horloge, ni stockage, ni aléa caché. Voir `README.md`.
#![forbid(unsafe_code)]

pub mod protocole;
