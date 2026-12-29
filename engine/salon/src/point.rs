//! Point de reprise `SHP1` d'une boîte (plan de l'étape 2, décision 13) : GroupInfo MLS avec
//! l'arbre, scellé sous `k_point` à 65 536 octets, l'époque en clair (le serveur garde le plus
//! haut). `"SHP1"` ‖ époque (u64 gros-boutiste) ‖ nonce (24) ‖ XChaCha20-Poly1305(`len` (u32) ‖
//! GroupInfo ‖ zéros) ; données authentifiées `"SHP1"` ‖ époque ‖ boîte (16). Toute ouverture
//! ratée donne la seule erreur `point_invalide`.
//!
//! Grand groupe : un GroupInfo qui ne tient pas part en 2 à 16 morceaux de même taille, `"SHP2"` ‖
//! époque ‖ numéro (u8) ‖ nombre (u8) ‖ nonce ‖ XChaCha20-Poly1305 (même clair, données
//! authentifiées `"SHP2"` ‖ époque ‖ numéro ‖ nombre ‖ boîte).
use crate::error::{Error, Result};
use crate::transport::ClesBoite;
use chacha20poly1305::XChaCha20Poly1305;
use chacha20poly1305::aead::{AeadInOut, KeyInit};
use zeroize::Zeroizing;

pub const TAILLE_POINT: usize = 65_536;

/// Morceaux d'un point, au plus : 1 Mo, pour 557 536 octets à 200 membres (mesuré).
pub const MAX_MORCEAUX_POINT: usize = 16;

const DEBUT_EPOQUE: usize = 4;
const FIN_EPOQUE: usize = 12;
const FIN_CHIFFRE: usize = TAILLE_POINT - 16;

/// En-tête en clair : marque ‖ époque, puis numéro ‖ nombre s'il y a plusieurs morceaux.
fn en_tete(epoque: u64, i: u8, n: u8) -> Vec<u8> {
    let mut t = if n == 1 { *b"SHP1" } else { *b"SHP2" }.to_vec();
    t.extend_from_slice(&epoque.to_be_bytes());
    if n > 1 {
        t.extend_from_slice(&[i, n]);
    }
    t
}

fn donnees_associees(tete: &[u8], boite: &[u8; 16]) -> Vec<u8> {
    [tete, boite].concat()
}

/// Un morceau : `d` et ses zéros. Nonce tiré ici (getrandom).
fn sceller_un(c: &ClesBoite, tete: &[u8], d: &[u8]) -> Result<Vec<u8>> {
    let clair = tete.len() + 24;
    let mut p = vec![0u8; TAILLE_POINT];
    p[..tete.len()].copy_from_slice(tete);
    getrandom::fill(&mut p[tete.len()..clair]).map_err(|_| Error::MlsInterne)?;
    p[clair..clair + 4].copy_from_slice(&(d.len() as u32).to_be_bytes());
    p[clair + 4..clair + 4 + d.len()].copy_from_slice(d);
    let (debut, reste) = p.split_at_mut(clair);
    let (chiffre, tag) = reste.split_at_mut(FIN_CHIFFRE - clair);
    let t = XChaCha20Poly1305::new(c.k_point().into())
        .encrypt_inout_detached(
            debut[tete.len()..]
                .try_into()
                .map_err(|_| Error::MlsInterne)?,
            &donnees_associees(tete, c.boite()),
            chiffre.into(),
        )
        // Seule une entrée de plus de 2^38 octets échoue : exclue (moins de 65 536 octets).
        .expect("chiffrement d'un morceau de point");
    tag.copy_from_slice(&t);
    Ok(p)
}

fn ouvrir_un(c: &ClesBoite, tete: &[u8], p: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    let invalide = Error::PointInvalide;
    let debut = tete.len() + 24;
    if p.len() != TAILLE_POINT || !p.starts_with(tete) {
        return Err(invalide);
    }
    let mut clair = Zeroizing::new(p[debut..FIN_CHIFFRE].to_vec());
    XChaCha20Poly1305::new(c.k_point().into())
        .decrypt_inout_detached(
            p[tete.len()..debut].try_into().map_err(|_| invalide)?,
            &donnees_associees(tete, c.boite()),
            clair.as_mut_slice().into(),
            p[FIN_CHIFFRE..].try_into().map_err(|_| invalide)?,
        )
        .map_err(|_| invalide)?;
    let len = u32::from_be_bytes([clair[0], clair[1], clair[2], clair[3]]) as usize;
    if len > clair.len() - 4 || clair[4 + len..].iter().any(|&b| b != 0) {
        return Err(invalide);
    }
    Ok(Zeroizing::new(clair[4..4 + len].to_vec()))
}

/// `GroupInfo` par morceau.
fn place(n: u8) -> usize {
    FIN_CHIFFRE - en_tete(0, 0, n).len() - 24 - 4
}

/// Point d'une conversation à deux : `TropGrand` si le GroupInfo dépasse 65 480 octets.
pub fn sceller_point(c: &ClesBoite, epoque: u64, group_info: &[u8]) -> Result<Vec<u8>> {
    if group_info.len() > place(1) {
        return Err(Error::TropGrand);
    }
    sceller_un(c, &en_tete(epoque, 0, 1), group_info)
}

/// Point d'un groupe : un seul morceau `SHP1` s'il tient, sinon 2 à 16 `SHP2`.
pub fn sceller_point_groupe(c: &ClesBoite, epoque: u64, group_info: &[u8]) -> Result<Vec<Vec<u8>>> {
    if group_info.len() <= place(1) {
        return Ok(vec![sceller_point(c, epoque, group_info)?]);
    }
    let l = group_info.chunks(place(2));
    if l.len() > MAX_MORCEAUX_POINT {
        return Err(Error::TropGrand);
    }
    let n = l.len() as u8;
    (0..n)
        .zip(l)
        .map(|(i, d)| sceller_un(c, &en_tete(epoque, i, n), d))
        .collect()
}

fn epoque(p: &[u8]) -> Result<u64> {
    p.get(DEBUT_EPOQUE..FIN_EPOQUE)
        .and_then(|e| e.try_into().ok())
        .map(u64::from_be_bytes)
        .ok_or(Error::PointInvalide)
}

/// Époque en clair et GroupInfo.
pub fn ouvrir_point(c: &ClesBoite, p: &[u8]) -> Result<(u64, Zeroizing<Vec<u8>>)> {
    let e = epoque(p)?;
    Ok((e, ouvrir_un(c, &en_tete(e, 0, 1), p)?))
}

/// Tous les morceaux d'un point, dans l'ordre ; un morceau d'un autre point (époque, numéro,
/// nombre, boîte) est refusé.
pub fn ouvrir_point_groupe(c: &ClesBoite, l: &[Vec<u8>]) -> Result<(u64, Zeroizing<Vec<u8>>)> {
    if l.is_empty() || l.len() > MAX_MORCEAUX_POINT {
        return Err(Error::PointInvalide);
    }
    let (e, n) = (epoque(&l[0])?, l.len() as u8);
    let mut gi = Zeroizing::new(Vec::with_capacity(l.len() * TAILLE_POINT));
    for (i, p) in (0..n).zip(l) {
        gi.extend_from_slice(&ouvrir_un(c, &en_tete(e, i, n), p)?);
    }
    Ok((e, gi))
}
