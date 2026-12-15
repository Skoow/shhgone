//! Secrets de transport d'une conversation (conception messagerie 2026-12-14 §5 et §7 ; plan de
//! l'étape 2, décisions 3 et 4). Aucune crypto ici : HKDF-SHA-256 et SHA-256 de
//! `shhdrop_core::kdf`, HMAC-SHA-256 de `hmac`.
//!
//! - `k_trame`, `k_point`, `ecriture` = HKDF(`S_conv`, « shhgone/v1/boite/trame | point |
//!   ecriture »), sans sel, 32 octets.
//! - **Boîte auto-certifiée** : `v` = SHA-256(« shhgone/v1/boite/verif » ‖ `ecriture`), `boite` =
//!   SHA-256(« shhgone/v1/boite/id » ‖ `v`)[..16]. Le serveur les recalcule à partir du jeton
//!   d'écriture : personne ne réserve la boîte d'un autre.
//! - **Lecteur** : jeton = HMAC-SHA-256(HKDF(`S_conv`, « shhgone/v1/boite/lecture »), clé de
//!   signature de la feuille) ; le serveur ne garde que SHA-256(« shhgone/v1/boite/lecteur » ‖
//!   jeton).
//!
//! Le serveur reçoit `ecriture` et les jetons de lecture, jamais `S_conv`, `k_trame` ni `k_point`.
use hmac::{Hmac, KeyInit, Mac};
use sha2::Sha256;
use shhdrop_core::kdf::{hkdf, sha256};
use zeroize::Zeroizing;

const TRAME: &str = "shhgone/v1/boite/trame";
const POINT: &str = "shhgone/v1/boite/point";
const ECRITURE: &str = "shhgone/v1/boite/ecriture";
const LECTURE: &str = "shhgone/v1/boite/lecture";
const VERIF: &[u8] = b"shhgone/v1/boite/verif";
const ID: &[u8] = b"shhgone/v1/boite/id";
const LECTEUR: &[u8] = b"shhgone/v1/boite/lecteur";

/// Clés de la boîte d'une conversation, tirées de `S_conv` ; secrets effacés à la destruction.
pub struct ClesBoite {
    k_trame: Zeroizing<[u8; 32]>,
    k_point: Zeroizing<[u8; 32]>,
    ecriture: Zeroizing<[u8; 32]>,
    boite: [u8; 16],
}

impl ClesBoite {
    /// Clé des trames `SHC4`.
    pub fn k_trame(&self) -> &[u8; 32] {
        &self.k_trame
    }

    /// Clé du point de reprise `SHP1`.
    pub fn k_point(&self) -> &[u8; 32] {
        &self.k_point
    }

    /// Jeton d'écriture, montré au serveur.
    pub fn ecriture(&self) -> &[u8; 32] {
        &self.ecriture
    }

    pub fn boite(&self) -> &[u8; 16] {
        &self.boite
    }
}

pub fn cles_boite(s_conv: &[u8; 32]) -> ClesBoite {
    let ecriture = hkdf::<32>(s_conv, ECRITURE);
    ClesBoite {
        k_trame: hkdf::<32>(s_conv, TRAME),
        k_point: hkdf::<32>(s_conv, POINT),
        boite: boite_de(&ecriture),
        ecriture,
    }
}

/// `v` = SHA-256(« shhgone/v1/boite/verif » ‖ `ecriture`).
pub fn verif_ecriture(ecriture: &[u8; 32]) -> [u8; 32] {
    sha256(&[VERIF, ecriture].concat())
}

/// Identifiant de la boîte = SHA-256(« shhgone/v1/boite/id » ‖ `v`)[..16].
pub fn boite_de(ecriture: &[u8; 32]) -> [u8; 16] {
    let h = sha256(&[ID, &verif_ecriture(ecriture)].concat());
    let mut b = [0u8; 16];
    b.copy_from_slice(&h[..16]);
    b
}

/// Jeton de lecture d'une feuille : HMAC-SHA-256(HKDF(`S_conv`, « shhgone/v1/boite/lecture »),
/// clé de signature de la feuille).
pub fn jeton_lecture(s_conv: &[u8; 32], cle_signature: &[u8]) -> [u8; 32] {
    let cle = hkdf::<32>(s_conv, LECTURE);
    let mut m = <Hmac<Sha256> as KeyInit>::new_from_slice(&*cle)
        .unwrap_or_else(|_| unreachable!("HMAC : clé de toute longueur"));
    m.update(cle_signature);
    m.finalize().into_bytes().into()
}

/// Empreinte gardée par le serveur = SHA-256(« shhgone/v1/boite/lecteur » ‖ jeton).
pub fn empreinte_lecteur(jeton: &[u8; 32]) -> [u8; 32] {
    sha256(&[LECTEUR, jeton].concat())
}
