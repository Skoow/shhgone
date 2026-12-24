//! Description du groupe, clé de retour et colis de rotation (conception salon à entrée libre,
//! `docs/conception/specs/2026-12-08-salon-entree-libre-design.md` §6). Aucune crypto ici :
//! XChaCha20-Poly1305 de RustCrypto (comme les trames), HKDF-SHA-256 du moteur, HPKE (RFC 9180,
//! X-Wing, HKDF-SHA-384, AES-256-GCM : HPKE de la suite 0x0011) et Ed25519 du fournisseur
//! d'OpenMLS (`openmls_rust_crypto`, RustCrypto).
//!
//! - **Description** : `"SHD4"` (4) ‖ nonce (24) ‖ XChaCha20-Poly1305(`K_desc`, nonce, `O`,
//!   AD = « shhdrop/v4/salon/description » ‖ `tag_salon` (16) ‖ `R_d` (8, gros-boutiste)) ;
//!   `O` = longueur du GroupInfo (4) ‖ GroupInfo ‖ longueur du carnet (2) ‖ carnet ‖ zéros ;
//!   65 536 octets en tout, toujours. Le serveur la garde sans pouvoir l'ouvrir.
//! - **Carnet** : nombre de profils (1) puis, pour chacun, siège (1) ‖ couleur (1) ‖ longueur du
//!   pseudonyme (1) ‖ pseudonyme (UTF-8) ‖ signature Ed25519 de sa feuille (64) (énoncé du
//!   profil, `groupe.rs`).
//! - **Clé de retour** : paire HPKE tirée d'une graine de 32 octets gardée par son titulaire
//!   (IKM = HKDF(graine, « shhdrop/v4/salon/retour/hpke »)) ; seule la clé publique (1 216
//!   octets) quitte l'appareil, avec la signature de la feuille MLS du titulaire.
//! - **Colis** : HPKE mode base vers la clé de retour d'un siège (info = « shhdrop/v4/salon/colis »
//!   ‖ clé de rôle ‖ siège ‖ `n`), clair = `n` (4) ‖ `K_maître_s'` (32), puis Ed25519 de la clé de
//!   rôle sur « shhdrop/v4/salon/colis-signe » ‖ 0x00 ‖ clé de rôle ‖ siège ‖ `n` ‖ enc ‖
//!   chiffré ; 1 120 + 52 + 64 = 1 236 octets, toujours.
use crate::cles::hkdf_retour;
use crate::error::{Error, Result};
use crate::message::ProfilSigne;
use chacha20poly1305::aead::{AeadInOut, KeyInit};
use chacha20poly1305::{Tag, XChaCha20Poly1305, XNonce};
use openmls_rust_crypto::RustCrypto;
use openmls_traits::crypto::OpenMlsCrypto;
use openmls_traits::signatures::Signer;
use openmls_traits::types::{Ciphersuite, HpkeCiphertext, SignatureScheme};
use zeroize::{Zeroize, Zeroizing};

/// Taille fixe d'une description scellée.
pub const TAILLE_DESCRIPTION: usize = 65_536;
/// Taille d'une clé publique de retour (X-Wing : ML-KEM-768 1 184 ‖ X25519 32).
pub const TAILLE_CLE_RETOUR: usize = 1_216;
/// Taille d'un colis de rotation.
pub const TAILLE_COLIS: usize = 1_236;
/// Taille d'une signature Ed25519.
pub const TAILLE_SIGNATURE: usize = 64;

const MAGIE: &[u8; 4] = b"SHD4";
const DOM_DESCRIPTION: &[u8] = b"shhdrop/v4/salon/description";
const DOM_RETOUR: &[u8] = b"shhdrop/v4/salon/retour";
const DOM_COLIS: &[u8] = b"shhdrop/v4/salon/colis";
const DOM_COLIS_SIGNE: &[u8] = b"shhdrop/v4/salon/colis-signe";
const TAILLE_NONCE: usize = 24;
const TAILLE_TAG: usize = 16;
/// Place de `O` dans la description : 65 536 − 4 − 24 − 16 = 65 492 octets.
pub const TAILLE_O_DESCRIPTION: usize = TAILLE_DESCRIPTION - 4 - TAILLE_NONCE - TAILLE_TAG;
/// `enc` d'X-Wing.
const TAILLE_ENC: usize = 1_120;
/// Clair du colis (`n` ‖ `K_maître_s'`) et son étiquette AES-GCM.
const TAILLE_CLAIR_COLIS: usize = 36;
const TAILLE_CHIFFRE_COLIS: usize = TAILLE_CLAIR_COLIS + 16;

/// Suite du salon (0x0011) : son HPKE pour la clé de retour et les colis.
const SUITE: Ciphersuite = Ciphersuite::MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519;

fn ad_description(tag: &[u8; 16], r_d: u64) -> Vec<u8> {
    let mut ad = Vec::with_capacity(DOM_DESCRIPTION.len() + 24);
    ad.extend_from_slice(DOM_DESCRIPTION);
    ad.extend_from_slice(tag);
    ad.extend_from_slice(&r_d.to_be_bytes());
    ad
}

/// Scelle une description sous un nonce tiré ici (getrandom).
pub fn sceller_description(
    k_desc: &[u8; 32],
    tag: &[u8; 16],
    r_d: u64,
    group_info: &[u8],
    carnet: &[u8],
) -> Result<Vec<u8>> {
    let mut nonce = [0u8; TAILLE_NONCE];
    getrandom::fill(&mut nonce).map_err(|_| Error::MlsInterne)?;
    sceller_description_avec_nonce(k_desc, tag, r_d, group_info, carnet, &nonce)
}

/// Forme à nonce donné, interne au moteur : seuls ses tests (vecteurs fixes) choisissent le
/// nonce, jamais un appelant (un nonce réutilisé avec la même clé casserait XChaCha20-Poly1305).
pub(crate) fn sceller_description_avec_nonce(
    k_desc: &[u8; 32],
    tag: &[u8; 16],
    r_d: u64,
    group_info: &[u8],
    carnet: &[u8],
    nonce: &[u8; TAILLE_NONCE],
) -> Result<Vec<u8>> {
    let gi = u32::try_from(group_info.len()).map_err(|_| Error::TropGrand)?;
    let ca = u16::try_from(carnet.len()).map_err(|_| Error::TropGrand)?;
    if 4 + group_info.len() + 2 + carnet.len() > TAILLE_O_DESCRIPTION {
        return Err(Error::TropGrand);
    }
    let mut d = Vec::with_capacity(TAILLE_DESCRIPTION);
    d.extend_from_slice(MAGIE);
    d.extend_from_slice(nonce);
    let debut = d.len();
    d.extend_from_slice(&gi.to_be_bytes());
    d.extend_from_slice(group_info);
    d.extend_from_slice(&ca.to_be_bytes());
    d.extend_from_slice(carnet);
    d.resize(debut + TAILLE_O_DESCRIPTION, 0);
    let tag_aead = XChaCha20Poly1305::new(k_desc.into())
        .encrypt_inout_detached(
            nonce.into(),
            &ad_description(tag, r_d),
            (&mut d[debut..]).into(),
        )
        .map_err(|_| Error::MlsInterne)?;
    d.extend_from_slice(&tag_aead);
    debug_assert_eq!(d.len(), TAILLE_DESCRIPTION);
    Ok(d)
}

/// GroupInfo et carnet d'une description (octets TLS du GroupInfo, carnet encore à lire).
pub struct DescriptionOuverte {
    pub group_info: Vec<u8>,
    pub carnet: Vec<u8>,
}

/// Ouvre une description : taille, magie, AEAD (sous `K_desc`, avec `tag_salon` et `R_d`), format
/// de `O` (longueurs, zéros de remplissage). Sinon `description_invalide`.
pub fn ouvrir_description(
    k_desc: &[u8; 32],
    tag: &[u8; 16],
    r_d: u64,
    blob: &[u8],
) -> Result<DescriptionOuverte> {
    let refus = Err(Error::DescriptionInvalide);
    if blob.len() != TAILLE_DESCRIPTION || &blob[..4] != MAGIE {
        return refus;
    }
    let nonce = &blob[4..4 + TAILLE_NONCE];
    let debut = 4 + TAILLE_NONCE;
    let mut o = Zeroizing::new(blob[debut..debut + TAILLE_O_DESCRIPTION].to_vec());
    let (Ok(nonce), Ok(tag_aead)) = (
        <&XNonce>::try_from(nonce),
        <&Tag>::try_from(&blob[debut + TAILLE_O_DESCRIPTION..]),
    ) else {
        return refus;
    };
    if XChaCha20Poly1305::new(k_desc.into())
        .decrypt_inout_detached(
            nonce,
            &ad_description(tag, r_d),
            o.as_mut_slice().into(),
            tag_aead,
        )
        .is_err()
    {
        return refus;
    }
    let gi = u32::from_be_bytes([o[0], o[1], o[2], o[3]]) as usize;
    if gi > TAILLE_O_DESCRIPTION - 6 {
        return refus;
    }
    let fin_gi = 4 + gi;
    let ca = u16::from_be_bytes([o[fin_gi], o[fin_gi + 1]]) as usize;
    let fin = fin_gi + 2 + ca;
    if fin > TAILLE_O_DESCRIPTION || o[fin..].iter().any(|&b| b != 0) {
        return refus;
    }
    Ok(DescriptionOuverte {
        group_info: o[4..fin_gi].to_vec(),
        carnet: o[fin_gi + 2..fin].to_vec(),
    })
}

/// Carnet binaire des profils (au plus 255 ; pseudonymes de 1 à 255 octets).
pub fn encoder_carnet(profils: &[ProfilSigne]) -> Result<Vec<u8>> {
    let n = u8::try_from(profils.len()).map_err(|_| Error::TropGrand)?;
    let mut c = vec![n];
    for p in profils {
        let l = u8::try_from(p.pseudo.len()).map_err(|_| Error::TropGrand)?;
        if l == 0 {
            return Err(Error::MessageInvalide);
        }
        c.extend_from_slice(&[p.siege, p.couleur, l]);
        c.extend_from_slice(p.pseudo.as_bytes());
        c.extend_from_slice(&p.sig);
    }
    Ok(c)
}

/// Lit un carnet binaire ; format faux : `description_invalide`. Les signatures ne sont pas
/// vérifiées ici (`Salon`, contre les feuilles du groupe).
pub fn decoder_carnet(c: &[u8]) -> Result<Vec<ProfilSigne>> {
    let refus = Err(Error::DescriptionInvalide);
    let Some((&n, mut reste)) = c.split_first() else {
        return refus;
    };
    let mut profils = Vec::with_capacity(n as usize);
    for _ in 0..n {
        let [siege, couleur, l, ..] = *reste else {
            return refus;
        };
        let l = l as usize;
        if l == 0 || reste.len() < 3 + l + TAILLE_SIGNATURE {
            return refus;
        }
        let Ok(pseudo) = core::str::from_utf8(&reste[3..3 + l]) else {
            return refus;
        };
        let mut sig = [0u8; 64];
        sig.copy_from_slice(&reste[3 + l..3 + l + TAILLE_SIGNATURE]);
        profils.push(ProfilSigne {
            siege,
            pseudo: pseudo.to_owned(),
            couleur,
            sig,
        });
        reste = &reste[3 + l + TAILLE_SIGNATURE..];
    }
    if !reste.is_empty() {
        return refus;
    }
    Ok(profils)
}

/// Paire HPKE de retour tirée de la graine (privée effacée à la destruction).
fn paire_retour(graine: &[u8; 32]) -> Result<(Zeroizing<Vec<u8>>, Vec<u8>)> {
    let ikm = hkdf_retour(graine);
    let paire = RustCrypto::default()
        .derive_hpke_keypair(SUITE.hpke_config(), &*ikm)
        .map_err(|_| Error::MlsInterne)?;
    if paire.public.len() != TAILLE_CLE_RETOUR {
        return Err(Error::MlsInterne);
    }
    let prive = Zeroizing::new(paire.private.as_ref().to_vec());
    Ok((prive, paire.public))
}

/// Clé publique de retour (1 216 octets) tirée de la graine.
pub fn cle_retour(graine: &[u8; 32]) -> Result<Vec<u8>> {
    paire_retour(graine).map(|(_, p)| p)
}

/// Énoncé signé de la clé de retour : « shhdrop/v4/salon/retour » ‖ 0x00 ‖ clé de rôle (32) ‖
/// siège ‖ `nonce_arrivee` (16) ‖ clé publique (1 216).
pub fn enonce_retour(cle_role: &[u8; 32], siege: u8, nonce: &[u8; 16], cle: &[u8]) -> Vec<u8> {
    let mut e = Vec::with_capacity(DOM_RETOUR.len() + 50 + cle.len());
    e.extend_from_slice(DOM_RETOUR);
    e.push(0);
    e.extend_from_slice(cle_role);
    e.push(siege);
    e.extend_from_slice(nonce);
    e.extend_from_slice(cle);
    e
}

/// Vérifie une signature Ed25519 (fournisseur d'OpenMLS).
pub(crate) fn verifier_ed25519(cle: &[u8], donnees: &[u8], sig: &[u8]) -> bool {
    sig.len() == TAILLE_SIGNATURE
        && cle.len() == 32
        && RustCrypto::default()
            .verify_signature(SignatureScheme::ED25519, donnees, cle, sig)
            .is_ok()
}

fn info_colis(cle_role: &[u8; 32], siege: u8, n: u32) -> Vec<u8> {
    let mut i = Vec::with_capacity(DOM_COLIS.len() + 37);
    i.extend_from_slice(DOM_COLIS);
    i.extend_from_slice(cle_role);
    i.push(siege);
    i.extend_from_slice(&n.to_be_bytes());
    i
}

fn enonce_colis(cle_role: &[u8; 32], siege: u8, n: u32, enc_chiffre: &[u8]) -> Vec<u8> {
    let mut e = Vec::with_capacity(DOM_COLIS_SIGNE.len() + 38 + enc_chiffre.len());
    e.extend_from_slice(DOM_COLIS_SIGNE);
    e.push(0);
    e.extend_from_slice(cle_role);
    e.push(siege);
    e.extend_from_slice(&n.to_be_bytes());
    e.extend_from_slice(enc_chiffre);
    e
}

/// Colis de rotation pour le siège `siege` (clé de retour `cle` déjà vérifiée par l'appelant),
/// signé par la clé de rôle (`signataire`, dont la clé publique est `cle_role`).
pub(crate) fn sceller_colis(
    signataire: &impl Signer,
    cle_role: &[u8; 32],
    siege: u8,
    n: u32,
    cle: &[u8],
    k_maitre: &[u8; 32],
) -> Result<Vec<u8>> {
    if cle.len() != TAILLE_CLE_RETOUR {
        return Err(Error::ColisInvalide);
    }
    let mut clair = Zeroizing::new([0u8; TAILLE_CLAIR_COLIS]);
    clair[..4].copy_from_slice(&n.to_be_bytes());
    clair[4..].copy_from_slice(k_maitre);
    let ct = RustCrypto::default()
        .hpke_seal(
            SUITE.hpke_config(),
            cle,
            &info_colis(cle_role, siege, n),
            &[],
            &*clair,
        )
        .map_err(|_| Error::MlsInterne)?;
    let (enc, chiffre) = (ct.kem_output.as_slice(), ct.ciphertext.as_slice());
    if enc.len() != TAILLE_ENC || chiffre.len() != TAILLE_CHIFFRE_COLIS {
        return Err(Error::MlsInterne);
    }
    let mut colis = Vec::with_capacity(TAILLE_COLIS);
    colis.extend_from_slice(enc);
    colis.extend_from_slice(chiffre);
    let sig = signataire
        .sign(&enonce_colis(cle_role, siege, n, &colis))
        .map_err(|_| Error::MlsInterne)?;
    if sig.len() != TAILLE_SIGNATURE {
        return Err(Error::MlsInterne);
    }
    colis.extend_from_slice(&sig);
    Ok(colis)
}

/// Ouvre le colis du siège `siege`, numéro `n` attendu : signature de la clé de rôle, HPKE avec
/// la clé de retour refaite depuis la graine, `n` du clair égal à `n`. Rend `K_maître_s'`.
/// Sinon `colis_invalide`.
pub fn ouvrir_colis(
    graine: &[u8; 32],
    cle_role: &[u8; 32],
    siege: u8,
    n: u32,
    colis: &[u8],
) -> Result<Zeroizing<[u8; 32]>> {
    let refus = Err(Error::ColisInvalide);
    if colis.len() != TAILLE_COLIS {
        return refus;
    }
    let (corps, sig) = colis.split_at(TAILLE_ENC + TAILLE_CHIFFRE_COLIS);
    if !verifier_ed25519(cle_role, &enonce_colis(cle_role, siege, n, corps), sig) {
        return refus;
    }
    let (prive, _) = paire_retour(graine)?;
    let ct = HpkeCiphertext {
        kem_output: corps[..TAILLE_ENC].to_vec().into(),
        ciphertext: corps[TAILLE_ENC..].to_vec().into(),
    };
    let Ok(mut clair) = RustCrypto::default().hpke_open(
        SUITE.hpke_config(),
        &ct,
        &prive,
        &info_colis(cle_role, siege, n),
        &[],
    ) else {
        return refus;
    };
    let ok = clair.len() == TAILLE_CLAIR_COLIS && clair[..4] == n.to_be_bytes();
    let mut k = Zeroizing::new([0u8; 32]);
    if ok {
        k.copy_from_slice(&clair[4..]);
    }
    clair.zeroize();
    if ok { Ok(k) } else { refus }
}

#[cfg(test)]
mod tests {
    use super::*;
    use openmls_basic_credential::SignatureKeyPair;

    const K: [u8; 32] = [7; 32];
    const TAG: [u8; 16] = [9; 16];

    #[test]
    fn description_aller_retour_et_refus() {
        let gi = vec![0xAB; 53_700];
        let carnet = vec![1, 3, 2, 3, b'a', b'b', b'c'];
        let mut carnet = carnet;
        carnet.extend_from_slice(&[5; 64]);
        let d = sceller_description(&K, &TAG, 42, &gi, &carnet).unwrap();
        assert_eq!(d.len(), TAILLE_DESCRIPTION);
        let o = ouvrir_description(&K, &TAG, 42, &d).unwrap();
        assert_eq!(o.group_info, gi);
        assert_eq!(o.carnet, carnet);
        // AD : autre R_d, autre salon, autre clé ; octet changé ; taille fausse.
        let refus = Some(Error::DescriptionInvalide);
        assert!(ouvrir_description(&K, &[8; 16], 42, &d).is_err());
        assert!(ouvrir_description(&[6; 32], &TAG, 42, &d).is_err());
        let mut x = d.clone();
        x[1000] ^= 1;
        assert!(ouvrir_description(&K, &TAG, 42, &x).is_err());
        assert!(ouvrir_description(&K, &TAG, 42, &d[..d.len() - 1]).is_err());
        assert_eq!(ouvrir_description(&K, &TAG, 43, &d).err(), refus);
        // Deux scellements du même contenu diffèrent (nonce tiré).
        assert_ne!(d, sceller_description(&K, &TAG, 42, &gi, &carnet).unwrap());
        // Trop grand.
        assert_eq!(
            sceller_description(&K, &TAG, 1, &vec![0; TAILLE_O_DESCRIPTION - 5], &[]).err(),
            Some(Error::TropGrand)
        );
        assert!(sceller_description(&K, &TAG, 1, &vec![0; TAILLE_O_DESCRIPTION - 6], &[]).is_ok());
    }

    #[test]
    fn description_remplissage_non_nul_refuse() {
        // Une description scellée avec des octets non nuls après le carnet est refusée.
        let nonce = [3; 24];
        let mut d = Vec::from(&MAGIE[..]);
        d.extend_from_slice(&nonce);
        let mut o = vec![0u8; TAILLE_O_DESCRIPTION];
        o[3] = 1; // GroupInfo de 1 octet
        o[4] = 0xAA;
        o[100] = 1; // remplissage non nul
        let t = XChaCha20Poly1305::new((&K).into())
            .encrypt_inout_detached(
                (&nonce).into(),
                &ad_description(&TAG, 1),
                o.as_mut_slice().into(),
            )
            .unwrap();
        d.extend_from_slice(&o);
        d.extend_from_slice(&t);
        assert_eq!(
            ouvrir_description(&K, &TAG, 1, &d).err(),
            Some(Error::DescriptionInvalide)
        );
    }

    /// Contenu quelconque scellé par un membre modifié (longueurs et carnet au hasard) : jamais de
    /// panique à l'ouverture ni à la lecture du carnet.
    #[test]
    fn contenu_hostile_sans_panique() {
        let mut x = 0x5EED_0001u32;
        let mut tirer = move || {
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            x
        };
        let nonce = [3; 24];
        let mut ouvertes = 0;
        for i in 0..300 {
            let mut o = vec![0u8; TAILLE_O_DESCRIPTION];
            // Longueurs au bord de la taille, puis carnet au hasard.
            let gi = match i % 3 {
                0 => TAILLE_O_DESCRIPTION as u32 - 10 + tirer() % 20,
                1 => tirer(),
                _ => tirer() % 40,
            };
            o[..4].copy_from_slice(&gi.to_be_bytes());
            let fin = 4 + gi as usize;
            if fin < TAILLE_O_DESCRIPTION - 300 {
                let ca = (tirer() % 260) as u16;
                o[fin..fin + 2].copy_from_slice(&ca.to_be_bytes());
                for b in &mut o[fin + 2..][..ca as usize] {
                    *b = tirer() as u8 % 80;
                }
            }
            let t = XChaCha20Poly1305::new((&K).into())
                .encrypt_inout_detached(
                    (&nonce).into(),
                    &ad_description(&TAG, 1),
                    o.as_mut_slice().into(),
                )
                .unwrap();
            let d = [&MAGIE[..], &nonce, &o, &t].concat();
            if let Ok(d) = ouvrir_description(&K, &TAG, 1, &d) {
                ouvertes += 1;
                let _ = decoder_carnet(&d.carnet);
            }
        }
        assert!(ouvertes >= 90, "{ouvertes} descriptions ouvertes");
    }

    #[test]
    fn carnet_aller_retour() {
        let p = vec![
            ProfilSigne {
                siege: 0,
                pseudo: "Élodie".into(),
                couleur: 3,
                sig: [1; 64],
            },
            ProfilSigne {
                siege: 19,
                pseudo: "b".into(),
                couleur: 9,
                sig: [2; 64],
            },
        ];
        let c = encoder_carnet(&p).unwrap();
        assert_eq!(decoder_carnet(&c).unwrap(), p);
        assert!(decoder_carnet(&c[..c.len() - 1]).is_err());
        let mut long = c.clone();
        long.push(0);
        assert!(decoder_carnet(&long).is_err());
        assert!(decoder_carnet(&[]).is_err());
        assert_eq!(decoder_carnet(&[0]).unwrap(), vec![]);
    }

    #[test]
    fn colis_aller_retour_et_refus() {
        let role = SignatureKeyPair::new(SignatureScheme::ED25519).unwrap();
        let cle_role: [u8; 32] = role.public().try_into().unwrap();
        let graine = [4u8; 32];
        let pk = cle_retour(&graine).unwrap();
        assert_eq!(pk.len(), TAILLE_CLE_RETOUR);
        assert_eq!(pk, cle_retour(&graine).unwrap(), "déterministe");
        assert_ne!(pk, cle_retour(&[5; 32]).unwrap());
        let km = [0x5A; 32];
        let c = sceller_colis(&role, &cle_role, 3, 7, &pk, &km).unwrap();
        assert_eq!(c.len(), TAILLE_COLIS);
        assert_eq!(*ouvrir_colis(&graine, &cle_role, 3, 7, &c).unwrap(), km);
        let refus = Some(Error::ColisInvalide);
        // Autre siège, autre n, autre graine, autre clé de rôle, octet changé, signature fausse.
        assert_eq!(ouvrir_colis(&graine, &cle_role, 4, 7, &c).err(), refus);
        assert_eq!(ouvrir_colis(&graine, &cle_role, 3, 8, &c).err(), refus);
        assert_eq!(ouvrir_colis(&[5; 32], &cle_role, 3, 7, &c).err(), refus);
        assert_eq!(ouvrir_colis(&graine, &[1; 32], 3, 7, &c).err(), refus);
        for i in [0, 1119, 1120, 1171, 1172, 1235] {
            let mut x = c.clone();
            x[i] ^= 1;
            assert_eq!(
                ouvrir_colis(&graine, &cle_role, 3, 7, &x).err(),
                refus,
                "octet {i}"
            );
        }
        // Signé par une autre clé que la clé de rôle.
        let autre = SignatureKeyPair::new(SignatureScheme::ED25519).unwrap();
        let faux = sceller_colis(&autre, &cle_role, 3, 7, &pk, &km).unwrap();
        assert_eq!(ouvrir_colis(&graine, &cle_role, 3, 7, &faux).err(), refus);
    }
}
