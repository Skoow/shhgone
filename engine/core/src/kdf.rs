//! Dérivations (spec §29.2 du site) : HKDF-SHA-256 à sel vide, SHA-256, Argon2id (v0x13,
//! 3 passes, 64 Mio, 1 fil, 32 octets).
use crate::error::{Error, Result};
use zeroize::Zeroizing;

/// Passes et mémoire (Kio) d'Argon2id : fixes, aucun appelant ne les choisit.
const PASSES: u32 = 3;
const MEMOIRE: u32 = 65_536;

/// SHA-256.
pub fn sha256(data: &[u8]) -> [u8; 32] {
    use sha2::Digest;
    sha2::Sha256::digest(data).into()
}

/// HKDF-SHA-256 à sel vide (RFC 5869 : équivaut à un sel de 32 zéros), `N` octets.
///
/// La longueur est un paramètre de type : `N` au-delà de 255 × 32 = 8 160 octets (où HKDF
/// n'est pas défini) est refusé à la compilation, donc l'appel ne peut pas échouer :
///
/// ```compile_fail
/// let _ = shhdrop_core::kdf::hkdf::<8161>(b"", "");
/// ```
pub fn hkdf<const N: usize>(ikm: &[u8], info: &str) -> Zeroizing<[u8; N]> {
    const { assert!(N > 0 && N <= 255 * 32, "HKDF-SHA-256 : 1 à 8 160 octets") };
    let mut okm = Zeroizing::new([0u8; N]);
    // `expand` n'échoue que pour une longueur hors de 1..=8 160, exclue ci-dessus.
    let _ = hkdf::Hkdf::<sha2::Sha256>::new(None, ikm).expand(info.as_bytes(), &mut *okm);
    okm
}

/// Argon2id v0x13, 1 fil, sortie de 32 octets. Les 64 Mio de travail sont mis à zéro avant
/// d'être rendus (la crate `argon2` ne le fait pas elle-même).
pub fn argon2id(pw: &[u8], salt: &[u8; 16]) -> Result<Zeroizing<[u8; 32]>> {
    use argon2::{Algorithm, Argon2, Block, Params, Version};
    let params = Params::new(MEMOIRE, PASSES, 1, Some(32)).map_err(|_| Error::Argon2Echec)?;
    let blocks = params.block_count();
    let mut memory = Zeroizing::new(Vec::<Block>::new());
    // Mémoire refusée : une erreur, pas un arrêt brutal.
    memory
        .try_reserve_exact(blocks)
        .map_err(|_| Error::Argon2Echec)?;
    memory.resize(blocks, Block::new());
    let mut out = Zeroizing::new([0u8; 32]);
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into_with_memory(pw, salt, &mut *out, &mut memory[..])
        .map_err(|_| Error::Argon2Echec)?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    #[test]
    fn hkdf_rfc5869_cas_3() {
        let okm = hkdf::<42>(&[0x0b; 22], "");
        assert_eq!(
            hex(&*okm),
            "8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8"
        );
    }

    #[test]
    fn hkdf_32_octets() {
        assert_eq!(hkdf::<32>(&[1; 32], "x").len(), 32);
    }

    #[test]
    fn sha256_abc() {
        assert_eq!(
            hex(&sha256(b"abc")),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
}
