//! Identité du compte (conception messagerie 2026-12-14 §5) : clé d'identité Ed25519 (`IK`),
//! certificat d'appareil signé par elle, code de sécurité d'une paire de comptes.
//!
//! La graine de la clé d'identité vit dans le coffre privé ; elle n'est jamais envoyée au
//! serveur. Ed25519 : `ed25519-dalek` (signature déterministe RFC 8032, vérification
//! `verify_strict`) ; SHA-512 : `sha2`. Vecteurs communs : `engine/vectors/identite-v1.json`.
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use sha2::{Digest, Sha512};
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

use crate::error::{Error, Result};

/// Préfixe de l'énoncé signé par la clé d'identité pour certifier une clé d'appareil.
pub const ETIQUETTE_CERTIFICAT: &[u8] = b"shhgone/v1/identite/appareil";
/// Certificat encodé : `ik` (32) ‖ `appareil` (32) ‖ `jour` (u32 gros-boutiste) ‖ `sig` (64).
pub const TAILLE_CERTIFICAT: usize = 32 + 32 + 4 + 64;
/// Longueur du code de sécurité (deux côtés de 30 chiffres).
pub const CODE_SECURITE_CHIFFRES: usize = 60;

/// Version du code de sécurité (u16 gros-boutiste en tête de l'entrée, comme Signal).
const CODE_VERSION: u16 = 0;
/// Itérations de SHA-512 par côté (valeur de Signal).
const CODE_ITERATIONS: usize = 5200;

/// Clé d'identité du compte : graine Ed25519 de 32 octets, effacée à la destruction.
#[derive(Zeroize, ZeroizeOnDrop)]
pub struct CleIdentite {
    graine: [u8; 32],
}

impl CleIdentite {
    /// Clé tirée d'une graine de 32 octets (RFC 8032 : la graine est la clé privée). La graine
    /// est copiée : l'appelant efface lui-même son tampon d'origine (`zeroize`) dès qu'il n'en a
    /// plus besoin.
    pub fn depuis_graine(graine: &[u8; 32]) -> Self {
        Self { graine: *graine }
    }

    /// Clé publique `IK` (32 octets).
    pub fn ik(&self) -> [u8; 32] {
        self.signataire().verifying_key().to_bytes()
    }

    /// Graine, interne au moteur : seule la dérivation de la clé de demandes (`demande.rs`) la
    /// lit. Jamais rendue hors du moteur.
    pub(crate) fn graine(&self) -> &[u8; 32] {
        &self.graine
    }

    /// Paire de signature, effacée à la destruction (`ed25519-dalek`, feature `zeroize`).
    pub(crate) fn signataire(&self) -> SigningKey {
        SigningKey::from_bytes(&self.graine)
    }
}

/// Graine d'une clé d'identité neuve (32 octets, aléa du système : getrandom,
/// `crypto.getRandomValues` dans le navigateur), dans un tampon effacé à la destruction.
/// L'appelant la range dans le coffre privé, seul endroit où elle est gardée.
pub fn graine_identite_neuve() -> Result<Zeroizing<[u8; 32]>> {
    let mut g = Zeroizing::new([0u8; 32]);
    getrandom::fill(&mut g[..]).map_err(|_| Error::MlsInterne)?;
    Ok(g)
}

impl core::fmt::Debug for CleIdentite {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str("CleIdentite(…)")
    }
}

/// Certificat `IK → clé d'appareil`, avec le jour (fourni par l'appelant : le jour du serveur,
/// jamais l'horloge de l'appareil). Un `Certificat` n'existe que signé par `certifier` ou
/// vérifié par `lire_certificat` : ses champs ne se modifient pas.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Certificat {
    ik: [u8; 32],
    appareil: [u8; 32],
    jour: u32,
    sig: [u8; 64],
}

impl Certificat {
    pub fn ik(&self) -> &[u8; 32] {
        &self.ik
    }

    pub fn appareil(&self) -> &[u8; 32] {
        &self.appareil
    }

    pub fn jour(&self) -> u32 {
        self.jour
    }

    pub fn sig(&self) -> &[u8; 64] {
        &self.sig
    }

    /// Encodage de 132 octets : `ik ‖ appareil ‖ jour (u32 BE) ‖ sig`.
    pub fn octets(&self) -> [u8; TAILLE_CERTIFICAT] {
        let mut o = [0u8; TAILLE_CERTIFICAT];
        o[..32].copy_from_slice(&self.ik);
        o[32..64].copy_from_slice(&self.appareil);
        o[64..68].copy_from_slice(&self.jour.to_be_bytes());
        o[68..].copy_from_slice(&self.sig);
        o
    }
}

/// Énoncé signé : `ETIQUETTE_CERTIFICAT ‖ ik ‖ appareil ‖ jour (u32 BE)` (champs de taille fixe).
fn enonce(ik: &[u8; 32], appareil: &[u8; 32], jour: u32) -> Vec<u8> {
    let mut m = Vec::with_capacity(ETIQUETTE_CERTIFICAT.len() + 68);
    m.extend_from_slice(ETIQUETTE_CERTIFICAT);
    m.extend_from_slice(ik);
    m.extend_from_slice(appareil);
    m.extend_from_slice(&jour.to_be_bytes());
    m
}

/// Certifie la clé publique d'un appareil (Ed25519, 32 octets) pour le jour donné.
pub fn certifier(cle: &CleIdentite, appareil: &[u8; 32], jour: u32) -> Certificat {
    let signataire = cle.signataire();
    let ik = signataire.verifying_key().to_bytes();
    let sig = signataire.sign(&enonce(&ik, appareil, jour)).to_bytes();
    Certificat {
        ik,
        appareil: *appareil,
        jour,
        sig,
    }
}

/// Lit et vérifie un certificat de 132 octets. Refus (`CertificatInvalide`, sans détail) : taille
/// fausse, `ik` qui n'est pas un point de la courbe, signature fausse au sens de `verify_strict`
/// (clé de petit ordre, `R` de petit ordre et `S` non canonique refusés). La clé d'appareil n'est
/// pas vérifiée ici : elle l'est par MLS quand elle signe.
pub fn lire_certificat(octets: &[u8]) -> Result<Certificat> {
    let o: &[u8; TAILLE_CERTIFICAT] = octets.try_into().map_err(|_| Error::CertificatInvalide)?;
    let mut ik = [0u8; 32];
    ik.copy_from_slice(&o[..32]);
    let mut appareil = [0u8; 32];
    appareil.copy_from_slice(&o[32..64]);
    let jour = u32::from_be_bytes([o[64], o[65], o[66], o[67]]);
    let mut sig = [0u8; 64];
    sig.copy_from_slice(&o[68..]);
    let cle = VerifyingKey::from_bytes(&ik).map_err(|_| Error::CertificatInvalide)?;
    cle.verify_strict(&enonce(&ik, &appareil, jour), &Signature::from_bytes(&sig))
        .map_err(|_| Error::CertificatInvalide)?;
    Ok(Certificat {
        ik,
        appareil,
        jour,
        sig,
    })
}

/// Un côté du code de sécurité (30 chiffres), construction « NumericFingerprint » de Signal sans
/// identifiant stable à part : `h = version (u16 BE, 0) ‖ ik`, puis 5 200 fois
/// `h = SHA-512(h ‖ ik)` ; les 30 premiers octets de `h` en 6 morceaux de 5, chacun lu en entier
/// non signé de 40 bits gros-boutiste, modulo 100 000, écrit sur 5 chiffres (zéros à gauche).
fn cote_code(ik: &[u8; 32]) -> String {
    let mut h = [0u8; 64];
    let mut n = 2 + 32;
    h[..2].copy_from_slice(&CODE_VERSION.to_be_bytes());
    h[2..n].copy_from_slice(ik);
    for _ in 0..CODE_ITERATIONS {
        let d = Sha512::new()
            .chain_update(&h[..n])
            .chain_update(ik)
            .finalize();
        h.copy_from_slice(&d);
        n = 64;
    }
    let mut s = String::with_capacity(30);
    for c in h[..30].as_chunks::<5>().0 {
        let v = c.iter().fold(0u64, |a, &b| (a << 8) | u64::from(b));
        s.push_str(&format!("{:05}", v % 100_000));
    }
    s
}

/// Code de sécurité d'une paire de comptes (60 chiffres) : les côtés de `ik_a` et `ik_b`
/// (`cote_code`, 30 chiffres chacun) triés dans l'ordre lexicographique puis mis bout à bout, pour
/// que les deux comptes affichent le même code (`code_securite(a, b) == code_securite(b, a)`).
pub fn code_securite(ik_a: &[u8; 32], ik_b: &[u8; 32]) -> String {
    let (a, b) = (cote_code(ik_a), cote_code(ik_b));
    if a <= b { a + &b } else { b + &a }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn graine_neuve_aleatoire() {
        let a = graine_identite_neuve().unwrap();
        let b = graine_identite_neuve().unwrap();
        assert_ne!(*a, *b);
        assert_ne!(*a, [0u8; 32]);
        assert_eq!(CleIdentite::depuis_graine(&a).ik().len(), 32);
    }
}
