//! Fichier d'une conversation, scellé et ouvert segment par segment : l'hôte lit et écrit le disque par plages, rien
//! n'est gardé ici d'un segment à l'autre. Vecteurs : `engine/vectors/fichier-v1.json`.
//!
//! - `r` (32 octets, dans le message qui annonce le fichier) donne la clé du manifeste, HKDF(« shhdrop/v2/contenu »), et
//!   l'engagement de l'en-tête, HMAC-SHA-256(« shhdrop/v2/engagement »).
//! - `k` (32 octets, dans le manifeste) donne la clé des morceaux, HKDF(« shhdrop/v2/element »).
//!
//! Un segment peut être scellé de nouveau (reprise après une coupure) sous les mêmes clés et les
//! mêmes nonces : permis seulement si les octets sont les mêmes. L'hôte garde donc l'empreinte de
//! chaque segment avant de l'envoyer et la redonne ; un fichier changé entre-temps est refusé.
use crate::aes::{Alea, CleAes};
use crate::encoding::{b64u, unb64u};
use crate::error::{Error, Result};
use crate::format::{
    CHUNK, CHUNK_CT, HEADER, SEG_CHUNKS, bucket_for, header, nonce, segment_count, segment_size,
};
use crate::kdf::{hkdf, sha256};
use hmac::{KeyInit, Mac};
use serde_json::Value;
use subtle::ConstantTimeEq;
use zeroize::{Zeroize, Zeroizing};

const AD_MORCEAU: &[u8] = b"shhdrop/v2/element-ad";
/// Octets du fichier par segment ; le dernier en a moins.
pub const SEG_CLAIR: u64 = SEG_CHUNKS as u64 * CHUNK as u64;

/// Fichier à envoyer. `r` et `k` : tirés une fois au hasard pour lui, jamais pour un autre.
pub struct Fichier<'a> {
    pub r: &'a [u8; 32],
    pub k: &'a [u8; 32],
    pub nom: &'a str,
    pub mime: &'a str,
    pub taille: u64,
}

/// Octets du fichier `[début, fin)` que porte le segment `n` ; vide : manifeste ou bourrage seuls.
pub fn plage(taille: u64, n: u32) -> (u64, u64) {
    let a = (u64::from(n) * SEG_CLAIR).min(taille);
    (a, (a + SEG_CLAIR).min(taille))
}

/// Segments qui portent des octets du fichier ; aucun pour un fichier vide.
pub fn segments_utiles(taille: u64) -> u64 {
    taille.div_ceil(SEG_CLAIR)
}

fn cle_manifeste(r: &[u8; 32]) -> CleAes {
    CleAes::new(&hkdf(r, "shhdrop/v2/contenu"))
}

fn cle_morceaux(k: &[u8; 32]) -> CleAes {
    CleAes::new(&hkdf(k, "shhdrop/v2/element"))
}

fn entete(r: &[u8; 32]) -> Result<[u8; HEADER]> {
    // HMAC accepte toute longueur de clé : l'erreur ne peut pas arriver.
    let mac = <hmac::Hmac<sha2::Sha256> as KeyInit>::new_from_slice(r);
    let mut mac = mac.map_err(|_| Error::ChiffrementEchec)?;
    mac.update(b"shhdrop/v2/engagement");
    Ok(header(&mac.finalize().into_bytes().into()))
}

/// Premier morceau du segment `n`.
fn premier(n: u32) -> u64 {
    u64::from(n) * u64::from(SEG_CHUNKS)
}

impl Fichier<'_> {
    /// Segment `n` prêt à envoyer, et son empreinte. `clair` : exactement la [`plage`] ; `deja` :
    /// l'empreinte gardée s'il a déjà été scellé. `lecture_incomplete` : le fichier a changé.
    pub fn sceller(
        &self,
        alea: &Alea,
        n: u32,
        clair: &[u8],
        deja: Option<&[u8; 32]>,
    ) -> Result<(Vec<u8>, [u8; 32])> {
        let palier = bucket_for(self.taille)?;
        let taille = segment_size(palier, n).ok_or(Error::SegmentInvalide)?;
        let (a, z) = plage(self.taille, n);
        if clair.len() as u64 != z - a {
            return Err(Error::LectureIncomplete);
        }
        let mut s = Vec::with_capacity(taille);
        if n == 0 {
            s.extend_from_slice(&entete(self.r)?);
        }
        let cle = cle_morceaux(self.k);
        let (pleins, reste) = clair.as_chunks::<CHUNK>();
        let mut g = premier(n);
        for m in pleins {
            cle.sceller(&nonce(g, false), AD_MORCEAU, m, &mut s)?;
            g += 1;
        }
        if !reste.is_empty() {
            let mut m = Zeroizing::new(vec![0; CHUNK]);
            m[..reste.len()].copy_from_slice(reste);
            cle.sceller(&nonce(g, false), AD_MORCEAU, &m, &mut s)?;
        }
        let mut fin = Vec::new();
        if n + 1 == segment_count(palier) {
            fin.reserve_exact(CHUNK_CT);
            let iv = nonce(u64::from(palier) - 1, true);
            cle_manifeste(self.r).sceller(&iv, &entete(self.r)?, &self.manifeste()?, &mut fin)?;
        }
        // Le bourrage change à chaque fois : hors de l'empreinte.
        let empreinte = sha256(&[sha256(&s), sha256(&fin)].concat());
        if deja.is_some_and(|d| *d != empreinte) {
            return Err(Error::LectureIncomplete);
        }
        let donnees = s.len();
        s.resize(taille - fin.len(), 0);
        alea.remplir(&mut s[donnees..])?;
        s.extend_from_slice(&fin);
        Ok((s, empreinte))
    }

    /// Clair du dernier morceau : zéros, JSON, sa longueur.
    fn manifeste(&self) -> Result<Zeroizing<Vec<u8>>> {
        // Un caractère échappé fait 6 octets au plus : aucune réallocation ne laisse de copie.
        let place = 200 + 6 * (self.nom.len() + self.mime.len());
        let mut json = Zeroizing::new(Vec::with_capacity(place));
        json.extend_from_slice(br#"{"v":2,"rights":"enregistrer","items":[{"kind":"file","name":"#);
        let chaine = |json: &mut Vec<u8>, s: &str| {
            serde_json::to_writer(json, s).map_err(|_| Error::ChiffrementEchec)
        };
        chaine(&mut json, self.nom)?;
        json.extend_from_slice(br#","mime":"#);
        chaine(&mut json, self.mime)?;
        json.extend_from_slice(format!(r#","size":{},"offset":0,"k":""#, self.taille).as_bytes());
        json.extend_from_slice(Zeroizing::new(b64u(self.k)).as_bytes());
        json.extend_from_slice(br#""}]}"#);
        debug_assert!(json.len() <= place);
        let debut = (CHUNK - 4).checked_sub(json.len());
        let debut = debut.ok_or(Error::ManifesteTropGros)?;
        let mut m = Zeroizing::new(vec![0; CHUNK]);
        m[debut..CHUNK - 4].copy_from_slice(&json);
        m[CHUNK - 4..].copy_from_slice(&(json.len() as u32).to_be_bytes());
        Ok(m)
    }
}

/// Clé du fichier reçu, lue dans son dernier segment. `palier` et `taille` : ceux du message, que
/// le manifeste doit confirmer.
pub fn cle(r: &[u8; 32], palier: u32, taille: u64, dernier: &[u8]) -> Result<Zeroizing<[u8; 32]>> {
    let (lue, k) = manifeste(r, palier, dernier)?;
    (lue == taille).then_some(k).ok_or(Error::PaquetCorrompu)
}

/// Taille et clé `k` d'un fichier reçu, lues dans son dernier segment.
pub fn manifeste(r: &[u8; 32], palier: u32, dernier: &[u8]) -> Result<(u64, Zeroizing<[u8; 32]>)> {
    let n = segment_count(palier).checked_sub(1);
    if n.and_then(|n| segment_size(palier, n)) != Some(dernier.len()) {
        return Err(Error::PaquetCorrompu);
    }
    let mut m = Zeroizing::new(Vec::with_capacity(CHUNK));
    let iv = nonce(u64::from(palier) - 1, true);
    let fin = &dernier[dernier.len() - CHUNK_CT..];
    cle_manifeste(r).ouvrir(&iv, &entete(r)?, fin, &mut m)?;
    let lu = lire_manifeste(&m).filter(|(taille, _)| bucket_for(*taille) == Ok(palier));
    lu.ok_or(Error::PaquetCorrompu)
}

fn lire_manifeste(m: &[u8]) -> Option<(u64, Zeroizing<[u8; 32]>)> {
    let (corps, l) = m.split_last_chunk::<4>()?;
    let debut = corps.len().checked_sub(u32::from_be_bytes(*l) as usize)?;
    let mut v: Value = serde_json::from_slice(&corps[debut..]).ok()?;
    let lu = taille_et_cle(&v);
    effacer(&mut v);
    lu
}

fn taille_et_cle(v: &Value) -> Option<(u64, Zeroizing<[u8; 32]>)> {
    let [e] = &v["items"].as_array()?[..] else {
        return None;
    };
    let juste = v["v"] == 2 && e["kind"] == "file" && e["offset"] == 0;
    let k = Zeroizing::new(unb64u(e["k"].as_str().filter(|_| juste)?).ok()?);
    Some((e["size"].as_u64()?, Zeroizing::new(k[..].try_into().ok()?)))
}

fn effacer(v: &mut Value) {
    match v {
        Value::String(s) => s.zeroize(),
        Value::Array(l) => l.iter_mut().for_each(effacer),
        Value::Object(o) => o.values_mut().for_each(effacer),
        _ => {}
    }
}

/// Octets du fichier (sa [`plage`]) portés par le segment `n`, authentifiés morceau par morceau.
pub fn ouvrir(
    r: &[u8; 32],
    k: &[u8; 32],
    palier: u32,
    taille: u64,
    n: u32,
    segment: &[u8],
) -> Result<Zeroizing<Vec<u8>>> {
    if segment_size(palier, n) != Some(segment.len()) || bucket_for(taille) != Ok(palier) {
        return Err(Error::PaquetCorrompu);
    }
    let mut s = segment;
    if n == 0 {
        let (h, reste) = s.split_at(HEADER);
        if !bool::from(h.ct_eq(&entete(r)?)) {
            return Err(Error::PaquetCorrompu);
        }
        s = reste;
    }
    let (a, z) = plage(taille, n);
    let morceaux = (z - a).div_ceil(CHUNK as u64) as usize;
    let mut clair = Zeroizing::new(Vec::with_capacity(morceaux * CHUNK));
    let cle = cle_morceaux(k);
    for (g, m) in (premier(n)..).zip(s.as_chunks::<CHUNK_CT>().0.iter().take(morceaux)) {
        cle.ouvrir(&nonce(g, false), AD_MORCEAU, m, &mut clair)?;
    }
    clair.truncate((z - a) as usize);
    Ok(clair)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::format::{BUCKETS, TAILLE_MAX};

    /// Fichier d'une app modifiée : manifeste authentique, un octet au-delà de la limite.
    #[test]
    fn fichier_trop_gros_refuse_a_la_reception() {
        let (r, k, palier) = ([1; 32], [2; 32], BUCKETS[BUCKETS.len() - 1]);
        let n = segment_count(palier) - 1;
        for (taille, attendu) in [(TAILLE_MAX, true), (TAILLE_MAX + 1, false)] {
            let f = Fichier {
                r: &r,
                k: &k,
                nom: "film",
                mime: "",
                taille,
            };
            assert_eq!(segment_size(palier, n), Some(CHUNK_CT));
            let mut segment = Vec::with_capacity(CHUNK_CT);
            let iv = nonce(u64::from(palier) - 1, true);
            cle_manifeste(&r)
                .sceller(
                    &iv,
                    &entete(&r).unwrap(),
                    &f.manifeste().unwrap(),
                    &mut segment,
                )
                .unwrap();
            assert_eq!(cle(&r, palier, taille, &segment).is_ok(), attendu);
        }
    }
}
