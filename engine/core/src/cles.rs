//! Clés scellées sur l'appareil, pour les apps (`native`) : clé du compte sous une passkey ou sous la
//! clé de récupération (conception du compte par passkey §5.1), clé du contenu sous la clé du compte
//! (D42-251, `engine/vectors/contenu-v1.json`), nom d'une passkey. Dérivations et données
//! authentifiées : `compte`. Nonces tirés ici, au hasard.
use crate::compte::{
    CRED_ID_MAX, Cle, CleRecup, ENVELOPPE_LEN, ad_enveloppe_prf, ad_enveloppe_recup, kek_prf,
};
use crate::error::{Error, Result};
use crate::kdf::{hkdf, sha256};
use crate::native::{RustCrypto, pret};
use crate::platform::{Key, NONCE_LEN, Platform};
use std::rc::Rc;
use zeroize::Zeroizing;

/// Nonce (12) ‖ clé chiffrée (32) ‖ étiquette (16).
pub type Enveloppe = [u8; ENVELOPPE_LEN];

pub fn tirer<const N: usize>(p: &RustCrypto) -> Result<Zeroizing<[u8; N]>> {
    let mut o = Zeroizing::new([0; N]);
    p.random(&mut *o)?;
    Ok(o)
}

/// AES-256-GCM : nonce ‖ chiffré ‖ étiquette.
pub fn sceller(p: &Rc<RustCrypto>, cle: Cle, ad: &[u8], clair: &[u8]) -> Result<Vec<u8>> {
    let nonce = tirer::<NONCE_LEN>(p)?;
    let cle = pret(Key::import(p, cle))?;
    let c = pret(cle.seal_batch(ad, &[*nonce], clair, clair.len()))?;
    Ok([&nonce[..], &c].concat())
}

fn envelopper(p: &Rc<RustCrypto>, kek: Cle, ad: &[u8], cle: &[u8; 32]) -> Result<Enveloppe> {
    let e = sceller(p, kek, ad, cle)?;
    e.try_into().map_err(|_| Error::ChiffrementEchec)
}

fn developper(p: &Rc<RustCrypto>, kek: Cle, ad: &[u8], e: &Enveloppe) -> Result<Cle> {
    let (nonce, c) = e.split_first_chunk().ok_or(Error::PaquetCorrompu)?;
    let kek = pret(Key::import(p, kek))?;
    let clair = pret(kek.open_batch(ad, &[*nonce], c, c.len()))?;
    let mut cle = Cle::default();
    cle.copy_from_slice(&clair);
    Ok(cle)
}

/// Clé du compte sous la sortie PRF de la passkey `cred_id`.
pub fn enveloppe_prf(
    p: &Rc<RustCrypto>,
    h: &[u8; 16],
    cred_id: &[u8],
    prf: &[u8; 32],
    k_compte: &[u8; 32],
) -> Result<Enveloppe> {
    envelopper(p, kek_prf(prf), &ad_enveloppe_prf(h, cred_id)?, k_compte)
}

/// La première enveloppe qui s'ouvre ; aucune : la clé de récupération est à demander.
pub fn compte_par_prf(
    p: &Rc<RustCrypto>,
    h: &[u8; 16],
    cred_id: &[u8],
    prf: &[u8; 32],
    enveloppes: &[Enveloppe],
) -> Result<Cle> {
    let ad = ad_enveloppe_prf(h, cred_id)?;
    let mut l = enveloppes.iter();
    l.find_map(|e| developper(p, kek_prf(prf), &ad, e).ok())
        .ok_or(Error::PaquetCorrompu)
}

pub fn enveloppe_recup(
    p: &Rc<RustCrypto>,
    h: &[u8; 16],
    recup: &CleRecup,
    k_compte: &[u8; 32],
) -> Result<Enveloppe> {
    envelopper(p, recup.kek(), &ad_enveloppe_recup(h), k_compte)
}

pub fn compte_par_recup(
    p: &Rc<RustCrypto>,
    h: &[u8; 16],
    recup: &CleRecup,
    e: &Enveloppe,
) -> Result<Cle> {
    developper(p, recup.kek(), &ad_enveloppe_recup(h), e)
}

fn kek_contenu(k_compte: &[u8; 32]) -> Cle {
    hkdf(k_compte, "shhgone/v1/compte/contenu")
}

fn ad_contenu(h: &[u8; 16]) -> Vec<u8> {
    [&b"SHH-CCNT1"[..], h].concat()
}

/// Clé du contenu de cet appareil ([`tirer`]), à garder à côté du contenu.
pub fn sceller_contenu(
    p: &Rc<RustCrypto>,
    k_compte: &[u8; 32],
    h: &[u8; 16],
    k_contenu: &[u8; 32],
) -> Result<Enveloppe> {
    envelopper(p, kek_contenu(k_compte), &ad_contenu(h), k_contenu)
}

pub fn ouvrir_contenu(
    p: &Rc<RustCrypto>,
    k_compte: &[u8; 32],
    h: &[u8; 16],
    e: &Enveloppe,
) -> Result<Cle> {
    developper(p, kek_contenu(k_compte), &ad_contenu(h), e)
}

/// Clair du nom d'une passkey : longueur ‖ nom ‖ zéros.
const NOM_CLAIR: usize = 36;

/// Nom d'une passkey montré par le site (`web/src/account/device.ts`), 35 octets au plus ; `cle` :
/// [`crate::compte::cle_appareil`].
pub fn etiquette_passkey(
    p: &Rc<RustCrypto>,
    cle: &[u8; 32],
    h: &[u8; 16],
    cred_id: &[u8],
    nom: &str,
) -> Result<[u8; 64]> {
    if !(1..=CRED_ID_MAX).contains(&cred_id.len()) {
        return Err(Error::CredIdInvalide);
    }
    let nom = &nom[..nom.floor_char_boundary(NOM_CLAIR - 1)];
    let mut clair = [0; NOM_CLAIR];
    clair[0] = nom.len() as u8;
    clair[1..=nom.len()].copy_from_slice(nom.as_bytes());
    let lien = sha256(&[&[1], cred_id].concat());
    let ad = [&b"SHH-CETQ2"[..], h, &lien].concat();
    let e = sceller(p, Zeroizing::new(*cle), &ad, &clair)?;
    e.try_into().map_err(|_| Error::ChiffrementEchec)
}
