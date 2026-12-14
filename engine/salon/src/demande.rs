//! Demande de contact scellée et invitation QR (conception messagerie 2026-12-14 §6, étape 1,
//! tâche 3). Aucune crypto ici : HPKE (RFC 9180) de la suite 0x004E par le fournisseur d'OpenMLS
//! (`openmls_rust_crypto`, hpke-rs sur RustCrypto : KEM X-Wing, HKDF-SHA-384, AES-256-GCM),
//! HKDF-SHA-256 et SHA-256 du moteur (`shhdrop_core::kdf`), base64url de `shhdrop_core::encoding`.
//!
//! - **Clé de demandes** : IKM = HKDF-SHA-256(sel vide, IKM = graine d'identité,
//!   info = « shhgone/v1/demandes », 32 octets), puis `DeriveKeyPair(IKM)` du KEM X-Wing
//!   (hpke-rs : SHAKE256(IKM, 32) → graine X-Wing). Clé publique : 1 216 octets.
//! - **Demande scellée** (`TAILLE_DEMANDE` = 16 384 octets, toujours) : `enc` (1 120) ‖
//!   AES-256-GCM(clair, 15 248 + 16), HPKE mode base, `info` = « shhgone/v1/demande/scellee »,
//!   AAD vide. Clair (15 248 octets) : version (1, = 1) ‖ `ik` (32) ‖ longueur de l'entrée signée
//!   (u16 gros-boutiste) ‖ entrée signée ‖ longueur du Welcome (u16) ‖ Welcome ‖ longueur du
//!   message (u16) ‖ message (UTF-8) ‖ zéros jusqu'au bout. Lecture stricte : version, longueurs
//!   dans le clair, zéros de bourrage, Welcome non vide, message déjà conforme à la règle.
//! - **Empreinte** d'une demande = SHA-256(les 16 384 octets scellés), pour reconnaître une
//!   demande rejouée (même dépôt copié par le serveur).
//! - **Message** (`message_demande`) : vide (aucun message) ou `preparer_texte` (règle du texte du
//!   salon, blancs rognés), puis refus : saut de ligne (seul contrôle que `nettoyer_texte` garde),
//!   lien (« :// » ou « www. » dans la forme NFKC en minuscules) ; 200 graphèmes au plus (et
//!   3 500 octets UTF-8 au plus, borne de `nettoyer_texte`).
//! - **Invitation QR** : « shg1: » ‖ base64url sans bourrage(`ik` (32) ‖ clé de demandes (1 216) ‖
//!   secret (16)) ; 1 264 octets, 1 691 caractères. Ni clé d'appareil ni rien qui ouvre une
//!   liaison d'appareil : ce format ne sert qu'à demander un contact.
use crate::error::{Error, Result};
use crate::identite::CleIdentite;
use crate::texte::preparer_texte;
use openmls_rust_crypto::RustCrypto;
use openmls_traits::crypto::OpenMlsCrypto;
use openmls_traits::types::{Ciphersuite, HpkeCiphertext};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::kdf::{hkdf, sha256};
use unicode_normalization::UnicodeNormalization;
use unicode_segmentation::UnicodeSegmentation;
use zeroize::Zeroizing;

/// Taille fixe d'une demande scellée.
pub const TAILLE_DEMANDE: usize = 16_384;
/// Taille de la clé publique de demandes (X-Wing : ML-KEM-768 1 184 ‖ X25519 32).
pub const TAILLE_CLE_DEMANDES: usize = 1_216;
/// Message d'une demande : 200 graphèmes au plus (UAX #29).
pub const MESSAGE_DEMANDE_MAX: usize = 200;
/// Préfixe d'une invitation QR.
pub const PREFIXE_QR: &str = "shg1:";
/// Étiquette HKDF de la clé de demandes.
pub const ETIQUETTE_DEMANDES: &str = "shhgone/v1/demandes";
/// `info` HPKE d'une demande scellée.
pub const INFO_DEMANDE: &[u8] = b"shhgone/v1/demande/scellee";

/// `enc` d'X-Wing.
const TAILLE_ENC: usize = 1_120;
/// Étiquette AES-256-GCM.
const TAILLE_TAG: usize = 16;
/// Clair d'une demande : 16 384 − 1 120 − 16.
const TAILLE_CLAIR: usize = TAILLE_DEMANDE - TAILLE_ENC - TAILLE_TAG;
/// Version du clair.
const VERSION: u8 = 1;
/// Octets fixes du clair : version, `ik`, trois longueurs.
const EN_TETE_CLAIR: usize = 1 + 32 + 3 * 2;
/// Octets du QR après le préfixe : `ik` ‖ clé de demandes ‖ secret.
const TAILLE_QR: usize = 32 + TAILLE_CLE_DEMANDES + 16;

/// Suite des conversations (0x004E) : son HPKE pour les demandes.
const SUITE: Ciphersuite = Ciphersuite::MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519;

/// Contenu d'une demande de contact : `IK` de l'expéditeur, son entrée d'annuaire signée par le
/// serveur (vide : pseudo « non vérifié »), le Welcome de la conversation à deux et un message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Demande {
    pub ik: [u8; 32],
    pub entree_signee: Vec<u8>,
    pub welcome: Vec<u8>,
    /// 200 graphèmes au plus, texte seul (`message_demande`) ; vide : aucun message.
    pub message: String,
}

/// Invitation QR lue : `IK`, clé de demandes et secret à usage unique.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InvitationQr {
    pub ik: [u8; 32],
    pub cle_demandes: Vec<u8>,
    pub secret: [u8; 16],
}

/// Règle du message d'une demande (voir l'en-tête du module) : rend le texte nettoyé. Refus :
/// `texte_invalide` (blancs seuls, saut de ligne), `lien_interdit`, `texte_trop_long`.
pub fn message_demande(s: &str) -> Result<String> {
    if s.is_empty() {
        return Ok(String::new());
    }
    let t = preparer_texte(s)?;
    if t.chars().any(char::is_control) {
        return Err(Error::TexteInvalide);
    }
    let forme: String = t.nfkc().collect::<String>().to_lowercase();
    if forme.contains("://") || forme.contains("www.") {
        return Err(Error::LienInterdit);
    }
    if t.graphemes(true).count() > MESSAGE_DEMANDE_MAX {
        return Err(Error::TexteTropLong);
    }
    Ok(t)
}

/// Paire HPKE de demandes tirée de la graine d'identité (privée effacée à la destruction).
fn paire_demandes(cle: &CleIdentite) -> Result<(Zeroizing<Vec<u8>>, Vec<u8>)> {
    let ikm = hkdf::<32>(cle.graine(), ETIQUETTE_DEMANDES);
    let paire = RustCrypto::default()
        .derive_hpke_keypair(SUITE.hpke_config(), &*ikm)
        .map_err(|_| Error::MlsInterne)?;
    if paire.public.len() != TAILLE_CLE_DEMANDES {
        return Err(Error::MlsInterne);
    }
    let prive = Zeroizing::new(paire.private.as_ref().to_vec());
    Ok((prive, paire.public))
}

/// Clé publique de demandes (1 216 octets) du compte.
pub fn cle_demandes_publique(cle: &CleIdentite) -> Result<Vec<u8>> {
    paire_demandes(cle).map(|(_, p)| p)
}

/// Scelle une demande pour la clé de demandes `cle_pub_b` (aléa d'encapsulation tiré par le
/// fournisseur). Le message est passé par `message_demande` : la demande ouverte porte le texte
/// nettoyé. Refus : règle du message, Welcome vide ou clé de mauvaise taille ou illisible
/// (`demande_invalide`), contenu qui ne tient pas dans le clair (`trop_grand`).
pub fn sceller_demande(d: &Demande, cle_pub_b: &[u8]) -> Result<[u8; TAILLE_DEMANDE]> {
    let message = message_demande(&d.message)?;
    if d.welcome.is_empty() || cle_pub_b.len() != TAILLE_CLE_DEMANDES {
        return Err(Error::DemandeInvalide);
    }
    let champs = [&d.entree_signee[..], &d.welcome[..], message.as_bytes()];
    if EN_TETE_CLAIR + champs.iter().map(|c| c.len()).sum::<usize>() > TAILLE_CLAIR {
        return Err(Error::TropGrand);
    }
    let mut clair = Zeroizing::new(Vec::with_capacity(TAILLE_CLAIR));
    clair.push(VERSION);
    clair.extend_from_slice(&d.ik);
    for c in champs {
        // Chaque champ fait moins de `TAILLE_CLAIR` (< 2^16) octets : vérifié ci-dessus.
        let l = u16::try_from(c.len()).map_err(|_| Error::TropGrand)?;
        clair.extend_from_slice(&l.to_be_bytes());
        clair.extend_from_slice(c);
    }
    clair.resize(TAILLE_CLAIR, 0);
    let ct = RustCrypto::default()
        .hpke_seal(SUITE.hpke_config(), cle_pub_b, INFO_DEMANDE, &[], &clair)
        .map_err(|_| Error::DemandeInvalide)?;
    let (enc, chiffre) = (ct.kem_output.as_slice(), ct.ciphertext.as_slice());
    if enc.len() != TAILLE_ENC || chiffre.len() != TAILLE_CLAIR + TAILLE_TAG {
        return Err(Error::MlsInterne);
    }
    let mut blob = [0u8; TAILLE_DEMANDE];
    blob[..TAILLE_ENC].copy_from_slice(enc);
    blob[TAILLE_ENC..].copy_from_slice(chiffre);
    Ok(blob)
}

/// Lit un champ préfixé par sa longueur (u16 gros-boutiste) ; rend le champ et la suite.
fn champ(o: &[u8]) -> Option<(&[u8], &[u8])> {
    let (l, reste) = o.split_first_chunk::<2>()?;
    let l = usize::from(u16::from_be_bytes(*l));
    (l <= reste.len()).then(|| reste.split_at(l))
}

/// Clair d'une demande (15 248 octets) → demande, selon la lecture stricte de l'en-tête du module.
fn lire_clair(c: &[u8]) -> Option<Demande> {
    let (&version, reste) = c.split_first()?;
    let (ik, reste) = reste.split_first_chunk::<32>()?;
    let (entree_signee, reste) = champ(reste)?;
    let (welcome, reste) = champ(reste)?;
    let (message, bourrage) = champ(reste)?;
    let message = core::str::from_utf8(message).ok()?;
    let conforme = message_demande(message).is_ok_and(|m| m == message);
    (version == VERSION && !welcome.is_empty() && conforme && bourrage.iter().all(|&b| b == 0))
        .then(|| Demande {
            ik: *ik,
            entree_signee: entree_signee.to_vec(),
            welcome: welcome.to_vec(),
            message: message.to_owned(),
        })
}

/// Ouvre une demande avec la clé de demandes du compte ; rend la demande et son empreinte
/// (SHA-256 des 16 384 octets scellés). Toute erreur : `demande_invalide`, sans détail.
pub fn ouvrir_demande(cle: &CleIdentite, blob: &[u8]) -> Result<(Demande, [u8; 32])> {
    if blob.len() != TAILLE_DEMANDE {
        return Err(Error::DemandeInvalide);
    }
    let (prive, _) = paire_demandes(cle)?;
    let ct = HpkeCiphertext {
        kem_output: blob[..TAILLE_ENC].to_vec().into(),
        ciphertext: blob[TAILLE_ENC..].to_vec().into(),
    };
    let clair = Zeroizing::new(
        RustCrypto::default()
            .hpke_open(SUITE.hpke_config(), &ct, &prive, INFO_DEMANDE, &[])
            .map_err(|_| Error::DemandeInvalide)?,
    );
    if clair.len() != TAILLE_CLAIR {
        return Err(Error::DemandeInvalide);
    }
    let d = lire_clair(&clair).ok_or(Error::DemandeInvalide)?;
    Ok((d, sha256(blob)))
}

/// Invitation QR du compte avec un secret à usage unique.
pub fn invitation_qr(cle: &CleIdentite, secret: &[u8; 16]) -> Result<String> {
    let mut o = Vec::with_capacity(TAILLE_QR);
    o.extend_from_slice(&cle.ik());
    o.extend_from_slice(&cle_demandes_publique(cle)?);
    o.extend_from_slice(secret);
    Ok(format!("{PREFIXE_QR}{}", b64u(&o)))
}

/// Lit une invitation QR : préfixe exact, base64url strict, 1 264 octets pile, `ik` point de la
/// courbe. Sinon `invitation_invalide`.
pub fn lire_invitation_qr(s: &str) -> Result<InvitationQr> {
    let refus = Error::InvitationInvalide;
    let corps = s.strip_prefix(PREFIXE_QR).ok_or(refus)?;
    let o = unb64u(corps).map_err(|_| refus)?;
    let o: &[u8; TAILLE_QR] = o.as_slice().try_into().map_err(|_| refus)?;
    let (ik, reste) = o.split_first_chunk::<32>().ok_or(refus)?;
    let (cle_demandes, secret) = reste.split_at(TAILLE_CLE_DEMANDES);
    ed25519_dalek::VerifyingKey::from_bytes(ik).map_err(|_| refus)?;
    Ok(InvitationQr {
        ik: *ik,
        cle_demandes: cle_demandes.to_vec(),
        secret: secret.try_into().map_err(|_| refus)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conversation::{IdentiteCompte, creer_conversation, key_package_compte};

    fn cle(n: u8) -> CleIdentite {
        CleIdentite::depuis_graine(&[n; 32])
    }

    fn demande(message: &str) -> Demande {
        Demande {
            ik: cle(1).ik(),
            entree_signee: vec![0xE5; 180],
            welcome: vec![0x57; 4_000],
            message: message.to_owned(),
        }
    }

    #[test]
    fn demande_aller_retour() {
        let b = cle(2);
        let pk = cle_demandes_publique(&b).unwrap();
        assert_eq!(pk.len(), TAILLE_CLE_DEMANDES);
        // Déterministe : même graine, même clé ; autre graine, autre clé.
        assert_eq!(pk, cle_demandes_publique(&cle(2)).unwrap());
        assert_ne!(pk, cle_demandes_publique(&cle(3)).unwrap());
        let d = demande("Salut, c'est Chloé 👋");
        let blob = sceller_demande(&d, &pk).unwrap();
        let (o, empreinte) = ouvrir_demande(&b, &blob).unwrap();
        assert_eq!(o, d);
        assert_eq!(empreinte, sha256(&blob));
        // Même demande scellée deux fois : blobs et empreintes différents (aléa HPKE) ; le même
        // blob ouvert deux fois : même empreinte (demande rejouée reconnue).
        let blob2 = sceller_demande(&d, &pk).unwrap();
        assert_ne!(blob, blob2);
        assert_eq!(ouvrir_demande(&b, &blob).unwrap().1, empreinte);
        // Message nettoyé à l'envoi ; message vide permis ; entrée signée vide permise.
        let mut d = demande("  bonjour\u{202E}  ");
        d.entree_signee.clear();
        let (o, _) = ouvrir_demande(&b, &sceller_demande(&d, &pk).unwrap()).unwrap();
        assert_eq!(o.message, "bonjour");
        assert!(o.entree_signee.is_empty());
        let (o, _) = ouvrir_demande(&b, &sceller_demande(&demande(""), &pk).unwrap()).unwrap();
        assert_eq!(o.message, "");
    }

    /// Un vrai Welcome (conversation à deux, suite 0x004E) tient dans une demande.
    #[test]
    fn demande_avec_vrai_welcome() {
        let a = IdentiteCompte::nouvelle(&cle(1), 20_801).unwrap();
        let b = IdentiteCompte::nouvelle(&cle(2), 20_801).unwrap();
        let kp_b = key_package_compte(&b).unwrap();
        let (_, welcome) = creer_conversation(&a, &kp_b, &cle(2).ik()).unwrap();
        let d = Demande {
            welcome,
            ..demande("hello")
        };
        let pk = cle_demandes_publique(&cle(2)).unwrap();
        let (o, _) = ouvrir_demande(&cle(2), &sceller_demande(&d, &pk).unwrap()).unwrap();
        assert_eq!(o, d);
    }

    #[test]
    fn demande_taille_fixe() {
        let pk = cle_demandes_publique(&cle(2)).unwrap();
        let petite = sceller_demande(&demande(""), &pk).unwrap();
        // Contenu le plus grand possible : remplit le clair à l'octet près.
        let mut d = demande(&"é".repeat(MESSAGE_DEMANDE_MAX));
        let reste = TAILLE_CLAIR - EN_TETE_CLAIR - d.entree_signee.len() - d.message.len();
        d.welcome = vec![1; reste];
        let pleine = sceller_demande(&d, &pk).unwrap();
        assert_eq!(petite.len(), TAILLE_DEMANDE);
        assert_eq!(pleine.len(), TAILLE_DEMANDE);
        assert_eq!(ouvrir_demande(&cle(2), &pleine).unwrap().0, d);
        // Un octet de plus : refusé avant tout chiffrement.
        d.welcome.push(1);
        assert_eq!(sceller_demande(&d, &pk), Err(Error::TropGrand));
        // Welcome plus grand qu'un u16.
        d.welcome = vec![1; 70_000];
        assert_eq!(sceller_demande(&d, &pk), Err(Error::TropGrand));
        // Welcome vide : refusé.
        d.welcome.clear();
        assert_eq!(sceller_demande(&d, &pk), Err(Error::DemandeInvalide));
    }

    #[test]
    fn demande_message_trop_long_refuse() {
        let pk = cle_demandes_publique(&cle(2)).unwrap();
        // 200 graphèmes : permis (émojis composés comptés un par un) ; 201 : refusé.
        assert!(sceller_demande(&demande(&"a".repeat(200)), &pk).is_ok());
        let salut = "👋🏽"; // un graphème, 8 octets
        assert!(message_demande(&salut.repeat(200)).is_ok());
        assert_eq!(
            sceller_demande(&demande(&"a".repeat(201)), &pk),
            Err(Error::TexteTropLong)
        );
        assert_eq!(
            message_demande(&salut.repeat(201)),
            Err(Error::TexteTropLong)
        );
        // Borne d'octets de `nettoyer_texte` (3 500) : 200 émojis « famille » (18 octets) refusés.
        let famille = "👨\u{200D}👩\u{200D}👧";
        assert_eq!(
            message_demande(&famille.repeat(200)),
            Err(Error::TexteTropLong)
        );
        // Comptés après nettoyage : 200 lettres et des contrôles retirés passent.
        let s = format!("{}\u{0007}\u{202E}", "a".repeat(200));
        assert_eq!(message_demande(&s).unwrap(), "a".repeat(200));
    }

    #[test]
    fn demande_lien_ou_controle_refuse() {
        for s in [
            "va sur https://exemple.fr",
            "HTTP://X",
            "www.exemple.fr",
            "WWW.exemple.fr",
            "ｗｗｗ．exemple．fr",
            "ftp://a",
            "a\u{200B}://b",
        ] {
            assert_eq!(message_demande(s), Err(Error::LienInterdit), "{s:?}");
        }
        // Saut de ligne : seul contrôle gardé par `nettoyer_texte`, refusé ici (une ligne).
        assert_eq!(message_demande("a\nb"), Err(Error::TexteInvalide));
        assert_eq!(message_demande("a\r\nb"), Err(Error::TexteInvalide));
        // Blancs seuls : refusés ; vide : aucun message.
        assert_eq!(message_demande("   "), Err(Error::TexteInvalide));
        assert_eq!(message_demande("").unwrap(), "");
        // Contrôles, inversions de sens, étiquettes : retirés comme dans `texte.rs`.
        assert_eq!(
            message_demande("\u{0001}sa\u{202E}lut\u{E0041}\t").unwrap(),
            "salut"
        );
        // Un point ou deux-points seuls ne sont pas des liens.
        assert_eq!(message_demande("à 10:30. ok").unwrap(), "à 10:30. ok");
        // Le refus vaut aussi au scellement.
        let pk = cle_demandes_publique(&cle(2)).unwrap();
        assert_eq!(
            sceller_demande(&demande("www.x.fr"), &pk),
            Err(Error::LienInterdit)
        );
    }

    #[test]
    fn demande_mauvaise_cle_refusee() {
        let pk = cle_demandes_publique(&cle(2)).unwrap();
        let blob = sceller_demande(&demande("salut"), &pk).unwrap();
        // Autre compte.
        assert_eq!(
            ouvrir_demande(&cle(3), &blob).unwrap_err(),
            Error::DemandeInvalide
        );
        // Un bit changé dans enc, dans le chiffré, dans l'étiquette ; tailles fausses.
        for i in [
            0,
            TAILLE_ENC - 1,
            TAILLE_ENC,
            TAILLE_DEMANDE / 2,
            TAILLE_DEMANDE - 1,
        ] {
            let mut b = blob;
            b[i] ^= 1;
            assert_eq!(
                ouvrir_demande(&cle(2), &b).unwrap_err(),
                Error::DemandeInvalide
            );
        }
        assert_eq!(
            ouvrir_demande(&cle(2), &blob[1..]).unwrap_err(),
            Error::DemandeInvalide
        );
        let mut long = blob.to_vec();
        long.push(0);
        assert_eq!(
            ouvrir_demande(&cle(2), &long).unwrap_err(),
            Error::DemandeInvalide
        );
        // Clé publique de mauvaise taille au scellement.
        assert_eq!(
            sceller_demande(&demande("x"), &pk[1..]),
            Err(Error::DemandeInvalide)
        );
    }

    /// Clairs mal formés, chiffrés pour de bon : chacun est refusé à l'ouverture.
    #[test]
    fn demande_clair_mal_forme_refuse() {
        let b = cle(2);
        let pk = cle_demandes_publique(&b).unwrap();
        let bon = clair(&demande("salut"));
        assert!(ouvrir_demande(&b, &sceller_clair(&bon, &pk)).is_ok());
        let mut cas: Vec<Vec<u8>> = Vec::new();
        let mut c = bon.clone();
        c[0] = 2; // version
        cas.push(c);
        let mut c = bon.clone();
        *c.last_mut().unwrap() = 1; // bourrage non nul
        cas.push(c);
        let mut c = bon.clone();
        c[33..35].copy_from_slice(&u16::MAX.to_be_bytes()); // longueur hors du clair
        cas.push(c);
        cas.push(clair(&Demande {
            welcome: vec![],
            ..demande("x")
        }));
        cas.push(clair(&demande("www.x.fr"))); // message hors règle
        cas.push(clair(&demande(" a"))); // message non rogné
        let mut c = clair(&demande("ab"));
        let fin = EN_TETE_CLAIR + 180 + 4_000;
        c[fin..fin + 2].copy_from_slice(&[0xC3, 0x28]); // UTF-8 invalide
        cas.push(c);
        for (i, c) in cas.iter().enumerate() {
            assert_eq!(
                ouvrir_demande(&b, &sceller_clair(c, &pk)).unwrap_err(),
                Error::DemandeInvalide,
                "cas {i}"
            );
        }
    }

    /// Clair encodé sans règle du message (pour fabriquer des cas refusés).
    fn clair(d: &Demande) -> Vec<u8> {
        let mut c = vec![VERSION];
        c.extend_from_slice(&d.ik);
        for champ in [&d.entree_signee[..], &d.welcome, d.message.as_bytes()] {
            c.extend_from_slice(&(champ.len() as u16).to_be_bytes());
            c.extend_from_slice(champ);
        }
        c.resize(TAILLE_CLAIR, 0);
        c
    }

    fn sceller_clair(c: &[u8], pk: &[u8]) -> Vec<u8> {
        let ct = RustCrypto::default()
            .hpke_seal(SUITE.hpke_config(), pk, INFO_DEMANDE, &[], c)
            .unwrap();
        [ct.kem_output.as_slice(), ct.ciphertext.as_slice()].concat()
    }

    #[test]
    fn qr_aller_retour() {
        let c = cle(4);
        let secret = [0x5A; 16];
        let qr = invitation_qr(&c, &secret).unwrap();
        assert!(qr.starts_with(PREFIXE_QR));
        assert_eq!(qr.len(), PREFIXE_QR.len() + 1_686);
        let i = lire_invitation_qr(&qr).unwrap();
        assert_eq!(i.ik, c.ik());
        assert_eq!(i.cle_demandes, cle_demandes_publique(&c).unwrap());
        assert_eq!(i.secret, secret);
        // La clé lue scelle une demande que le titulaire ouvre.
        let blob = sceller_demande(&demande("vu au café"), &i.cle_demandes).unwrap();
        assert!(ouvrir_demande(&c, &blob).is_ok());
        // Refus : préfixe absent ou autre, majuscules, longueur ± 1, bourrage, alphabet.
        let corps = &qr[PREFIXE_QR.len()..];
        let octets = unb64u(corps).unwrap();
        for s in [
            corps.to_owned(),
            format!("SHG1:{corps}"),
            format!("shg2:{corps}"),
            format!(" {qr}"),
            format!("{qr}="),
            format!("{qr}\n"),
            qr.replace('-', "+"),
            format!("shg1:{}", b64u(&octets[1..])),
            format!("shg1:{}", b64u(&[&octets[..], &[0]].concat())),
            String::new(),
            PREFIXE_QR.to_owned(),
        ] {
            if s == qr {
                continue;
            }
            assert_eq!(
                lire_invitation_qr(&s),
                Err(Error::InvitationInvalide),
                "{s:.12}"
            );
        }
        // `ik` qui n'est pas un point de la courbe.
        let mut faux = octets.clone();
        faux[..32].fill(0);
        faux[0] = 2;
        assert_eq!(
            lire_invitation_qr(&format!("shg1:{}", b64u(&faux))),
            Err(Error::InvitationInvalide)
        );
    }
}
