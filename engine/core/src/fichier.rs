//! Fichier d'une conversation : un paquet « SHH2 » d'un seul élément, au morceau 0, au palier
//! canonique. Chaque segment se scelle et s'ouvre seul : l'hôte lit et écrit le disque par plages,
//! rien n'est gardé ici d'un segment à l'autre.
//!
//! Un segment peut être scellé de nouveau (reprise après une coupure) sous les mêmes clés et les
//! mêmes nonces : permis seulement si les octets sont les mêmes. L'hôte garde donc l'empreinte de
//! chaque segment avant de l'envoyer et la redonne ; un fichier changé entre-temps est refusé.
use crate::elements::{
    ELEMENT_AD, ElementSealer, FinalEntry, SEG_PLAIN, chunks_for, seal_final_forme,
};
use crate::envelope::content_keys;
use crate::error::{Error, Result};
use crate::format::{
    CHUNK, CHUNK_CT, HEADER, Palier, SEG_CHUNKS, bucket_for, header, nonce, segment_count,
    segment_size,
};
use crate::kdf::{hkdf, sha256};
use crate::keys::Seed;
use crate::manifest::Kind;
use crate::native::{RustCrypto, pret};
use crate::platform::{Key, Platform, SecretBuf};
use crate::reader::lire_manifeste;
use std::rc::Rc;
use subtle::ConstantTimeEq;
use zeroize::Zeroizing;

/// Fichier à envoyer. `r` et `k` : tirés une fois au hasard pour lui, jamais pour un autre.
pub struct Fichier<'a> {
    pub r: &'a Seed,
    pub k: &'a [u8; 32],
    pub nom: &'a str,
    pub mime: &'a str,
    pub taille: u64,
}

/// Octets du fichier `[début, fin)` que porte le segment `n` ; vide : manifeste ou bourrage seuls.
pub fn plage(taille: u64, n: u32) -> (u64, u64) {
    let a = (u64::from(n) * SEG_PLAIN).min(taille);
    (a, (a + SEG_PLAIN).min(taille))
}

impl Fichier<'_> {
    /// Segment `n` prêt à envoyer, et son empreinte. `clair` : exactement la [`plage`] ; `deja` :
    /// l'empreinte gardée s'il a déjà été scellé. `lecture_incomplete` : le fichier a changé.
    pub fn sceller(
        &self,
        p: &Rc<RustCrypto>,
        n: u32,
        clair: &[u8],
        deja: Option<&[u8; 32]>,
    ) -> Result<(Vec<u8>, [u8; 32])> {
        let palier = bucket_for(self.taille)?;
        let taille = segment_size(palier, n).ok_or(Error::SegmentInvalide)?;
        let el = pret(ElementSealer::avec_cle(
            p,
            Zeroizing::new(*self.k),
            self.taille,
            0,
            Palier::Gratuit,
        ))?;
        let mut s = match el.pieces().get(n as usize) {
            Some(_) => pret(el.piece(n as usize, clair))?,
            None if clair.is_empty() => vec![0; if n == 0 { HEADER } else { 0 }],
            None => return Err(Error::LectureIncomplete),
        };
        let mut fin = Vec::new();
        if n == 0 || n + 1 == segment_count(palier) {
            let keys = pret(content_keys(p, self.r))?;
            let e = FinalEntry::file(&el, None, self.nom.to_owned(), self.mime.to_owned());
            let e = [e];
            let f = seal_final_forme(&e, &keys, None, None, Palier::Gratuit, None, false);
            let f = pret(f)?;
            if n == 0 {
                s[..HEADER].copy_from_slice(&f.header);
            }
            if n + 1 == segment_count(palier) {
                fin = f.tail;
            }
        }
        let donnees = s.len();
        s.resize(taille, 0);
        let bourrage = taille - fin.len();
        s[bourrage..].copy_from_slice(&fin);
        // Le bourrage change à chaque fois : hors de l'empreinte.
        let empreinte = sha256(&[sha256(&s[..donnees]), sha256(&fin)].concat());
        if deja.is_some_and(|d| *d != empreinte) {
            return Err(Error::LectureIncomplete);
        }
        p.random(&mut s[donnees..bourrage])?;
        Ok((s, empreinte))
    }
}

/// Clé du fichier reçu, lue dans son dernier segment. `palier` et `taille` : ceux du message, que
/// le manifeste doit confirmer.
pub fn cle(
    p: &Rc<RustCrypto>,
    r: &Seed,
    palier: u32,
    taille: u64,
    dernier: &[u8],
) -> Result<Zeroizing<[u8; 32]>> {
    let n = segment_count(palier).checked_sub(1);
    if n.and_then(|n| segment_size(palier, n)) != Some(dernier.len())
        || bucket_for(taille) != Ok(palier)
    {
        return Err(Error::PaquetCorrompu);
    }
    let keys = pret(content_keys(p, r))?;
    let fin = &dernier[dernier.len() - CHUNK_CT..];
    let nonces = [nonce(u64::from(palier) - 1, true)];
    let h = header(&keys.engagement);
    let clair = pret(keys.k_contenu.open_batch(&h, &nonces, fin, CHUNK_CT))?;
    match &lire_manifeste(&clair, palier)?.items[..] {
        [e] if e.kind == Kind::File && e.offset == 0 && e.size == taille => {
            e.k.clone().ok_or(Error::PaquetCorrompu)
        }
        _ => Err(Error::PaquetCorrompu),
    }
}

/// Octets du fichier (sa [`plage`]) portés par le segment `n`, authentifiés morceau par morceau.
pub fn ouvrir(
    p: &Rc<RustCrypto>,
    r: &Seed,
    k: &[u8; 32],
    palier: u32,
    taille: u64,
    n: u32,
    segment: &[u8],
) -> Result<SecretBuf> {
    if segment_size(palier, n) != Some(segment.len()) || bucket_for(taille) != Ok(palier) {
        return Err(Error::PaquetCorrompu);
    }
    let mut s = segment;
    if n == 0 {
        let (h, reste) = s.split_at(HEADER);
        if !bool::from(h.ct_eq(&header(&pret(content_keys(p, r))?.engagement))) {
            return Err(Error::PaquetCorrompu);
        }
        s = reste;
    }
    let (a, z) = plage(taille, n);
    let morceaux = chunks_for(z - a)?;
    if morceaux == 0 {
        return Ok(SecretBuf::default());
    }
    let premier = u64::from(n) * u64::from(SEG_CHUNKS);
    let nonces: Vec<_> = (premier..premier + morceaux)
        .map(|g| nonce(g, false))
        .collect();
    let cle = pret(Key::import(p, hkdf::<32>(k, "shhdrop/v2/element")))?;
    let ct = &s[..morceaux as usize * CHUNK_CT];
    let mut clair = pret(cle.open_batch(ELEMENT_AD, &nonces, ct, CHUNK_CT))?;
    debug_assert_eq!(clair.len(), morceaux as usize * CHUNK);
    clair.truncate((z - a) as usize);
    Ok(clair)
}
