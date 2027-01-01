//! Format d'un fichier chiffré (« SHH2 ») : en-tête en clair, puis morceaux AES-256-GCM. Clair : le fichier, des zéros
//! jusqu'à la fin de son dernier morceau, du bourrage, et le manifeste seul dans le dernier morceau.
use crate::error::{Error, Result};

/// Octets de clair d'un morceau.
pub const CHUNK: usize = 65_536;
/// Octets d'un morceau chiffré (clair et étiquette).
pub const CHUNK_CT: usize = CHUNK + 16;
/// En-tête en clair du segment 0.
pub const HEADER: usize = 48;
/// Morceaux par segment.
pub const SEG_CHUNKS: u32 = 64;
/// Paliers en morceaux : chacun garde le dernier pour le manifeste.
pub const BUCKETS: [u32; 11] = [1, 16, 80, 160, 400, 800, 1600, 4000, 8000, 16385, 32769];
/// Plus grand fichier, en octets ; son palier en contient un peu plus.
pub const TAILLE_MAX: u64 = 2_000_000_000;
/// Plus grand entier exact en JSON (2^53 − 1).
pub const MAX_SAFE: u64 = (1 << 53) - 1;

/// Le plus petit palier qui contient `taille` octets : le serveur ne voit que lui.
pub fn bucket_for(taille: u64) -> Result<u32> {
    if taille > TAILLE_MAX {
        return Err(Error::TropGros);
    }
    BUCKETS
        .into_iter()
        .find(|&b| taille <= u64::from(b - 1) * CHUNK as u64)
        .ok_or(Error::TropGros)
}

/// Segments d'un palier.
pub const fn segment_count(palier: u32) -> u32 {
    palier.div_ceil(SEG_CHUNKS)
}

/// Octets chiffrés du segment `n`, en-tête compris pour le premier ; `None` hors du palier.
pub fn segment_size(palier: u32, n: u32) -> Option<usize> {
    if n >= segment_count(palier) {
        return None;
    }
    let morceaux = (palier - n * SEG_CHUNKS).min(SEG_CHUNKS) as usize;
    Some((if n == 0 { HEADER } else { 0 }) + morceaux * CHUNK_CT)
}

/// « SHH2 », version 2, 11 octets nuls, engagement.
pub fn header(engagement: &[u8; 32]) -> [u8; HEADER] {
    let mut h = [0; HEADER];
    h[..5].copy_from_slice(b"SHH2\x02");
    h[16..].copy_from_slice(engagement);
    h
}

/// Nonce du morceau `n` : indice gros-boutiste sur 11 octets, puis 1 pour le dernier.
pub fn nonce(n: u64, dernier: bool) -> [u8; 12] {
    let mut iv = [0; 12];
    iv[3..11].copy_from_slice(&n.to_be_bytes());
    iv[11] = u8::from(dernier);
    iv
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paliers_a_un_octet_pres() {
        assert_eq!(bucket_for(0), Ok(1));
        for l in BUCKETS.windows(2) {
            let plein = u64::from(l[0] - 1) * CHUNK as u64;
            assert_eq!(bucket_for(plein), Ok(l[0]));
            assert_eq!(bucket_for(plein + 1), Ok(l[1]));
        }
        assert_eq!(bucket_for(TAILLE_MAX), Ok(32_769));
        for trop in [TAILLE_MAX + 1, 2 << 30, MAX_SAFE, u64::MAX] {
            assert_eq!(bucket_for(trop), Err(Error::TropGros));
        }
    }

    #[test]
    fn segments_d_un_palier() {
        for b in BUCKETS {
            let l: Vec<_> = (0..segment_count(b)).map(|n| segment_size(b, n)).collect();
            let total: usize = l.into_iter().map(Option::unwrap).sum();
            assert_eq!(total, HEADER + b as usize * CHUNK_CT);
            assert_eq!(segment_size(b, segment_count(b)), None);
        }
        assert_eq!(segment_size(0, 0), None);
        assert_eq!(segment_size(16, u32::MAX), None);
    }
}
