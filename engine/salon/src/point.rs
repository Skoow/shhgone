//! Point de reprise `SHP1` d'une boîte (plan de l'étape 2, décision 13) : GroupInfo MLS avec
//! l'arbre, scellé sous `k_point` à 65 536 octets, l'époque en clair (le serveur garde le plus
//! haut). `"SHP1"` ‖ époque (u64 gros-boutiste) ‖ nonce (24) ‖ XChaCha20-Poly1305(`len` (u32) ‖
//! GroupInfo ‖ zéros) ; données authentifiées `"SHP1"` ‖ époque ‖ boîte (16). Toute ouverture
//! ratée donne la seule erreur `point_invalide`.
use crate::error::{Error, Result};
use crate::transport::ClesBoite;
use chacha20poly1305::XChaCha20Poly1305;
use chacha20poly1305::aead::{AeadInOut, KeyInit};
use zeroize::Zeroizing;

pub const TAILLE_POINT: usize = 65_536;

const MARQUE: &[u8; 4] = b"SHP1";
const DEBUT_NONCE: usize = 12;
const DEBUT_CHIFFRE: usize = DEBUT_NONCE + 24;
const FIN_CHIFFRE: usize = TAILLE_POINT - 16;
const TAILLE_CLAIR: usize = FIN_CHIFFRE - DEBUT_CHIFFRE;

fn donnees_associees(epoque: &[u8], boite: &[u8; 16]) -> [u8; 28] {
    let mut aad = [0u8; 28];
    aad[..4].copy_from_slice(MARQUE);
    aad[4..12].copy_from_slice(epoque);
    aad[12..].copy_from_slice(boite);
    aad
}

/// `TropGrand` si le GroupInfo dépasse 65 480 octets. Nonce tiré ici (getrandom).
pub fn sceller_point(c: &ClesBoite, epoque: u64, group_info: &[u8]) -> Result<Vec<u8>> {
    if group_info.len() > TAILLE_CLAIR - 4 {
        return Err(Error::TropGrand);
    }
    let mut p = vec![0u8; TAILLE_POINT];
    p[..4].copy_from_slice(MARQUE);
    p[4..DEBUT_NONCE].copy_from_slice(&epoque.to_be_bytes());
    getrandom::fill(&mut p[DEBUT_NONCE..DEBUT_CHIFFRE]).map_err(|_| Error::MlsInterne)?;
    let clair = &mut p[DEBUT_CHIFFRE..FIN_CHIFFRE];
    clair[..4].copy_from_slice(&(group_info.len() as u32).to_be_bytes());
    clair[4..4 + group_info.len()].copy_from_slice(group_info);
    let (tete, reste) = p.split_at_mut(DEBUT_CHIFFRE);
    let (chiffre, tag) = reste.split_at_mut(TAILLE_CLAIR);
    let t = XChaCha20Poly1305::new(c.k_point().into())
        .encrypt_inout_detached(
            tete[DEBUT_NONCE..]
                .try_into()
                .map_err(|_| Error::MlsInterne)?,
            &donnees_associees(&tete[4..DEBUT_NONCE], c.boite()),
            chiffre.into(),
        )
        // Seule une entrée de plus de 2^38 octets échoue : exclue (65 484 octets).
        .expect("chiffrement de 65 484 octets");
    tag.copy_from_slice(&t);
    Ok(p)
}

/// Époque en clair et GroupInfo.
pub fn ouvrir_point(c: &ClesBoite, p: &[u8]) -> Result<(u64, Zeroizing<Vec<u8>>)> {
    let invalide = Error::PointInvalide;
    if p.len() != TAILLE_POINT || &p[..4] != MARQUE {
        return Err(invalide);
    }
    let mut clair = Zeroizing::new(p[DEBUT_CHIFFRE..FIN_CHIFFRE].to_vec());
    XChaCha20Poly1305::new(c.k_point().into())
        .decrypt_inout_detached(
            p[DEBUT_NONCE..DEBUT_CHIFFRE]
                .try_into()
                .map_err(|_| invalide)?,
            &donnees_associees(&p[4..DEBUT_NONCE], c.boite()),
            clair.as_mut_slice().into(),
            p[FIN_CHIFFRE..].try_into().map_err(|_| invalide)?,
        )
        .map_err(|_| invalide)?;
    let len = u32::from_be_bytes([clair[0], clair[1], clair[2], clair[3]]) as usize;
    if len > TAILLE_CLAIR - 4 || clair[4 + len..].iter().any(|&b| b != 0) {
        return Err(invalide);
    }
    let mut e = [0u8; 8];
    e.copy_from_slice(&p[4..DEBUT_NONCE]);
    Ok((
        u64::from_be_bytes(e),
        Zeroizing::new(clair[4..4 + len].to_vec()),
    ))
}
