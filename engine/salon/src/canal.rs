//! Canal (conception `docs/conception/specs/2027-01-01-canaux-design.md`) : des administrateurs publient, les abonnés
//! ne savent pas qui sont les autres. Aucune crypto ici : HKDF, HMAC et SHA-256, AES-256-GCM de `shhdrop_core`, Ed25519
//! (`verify_strict`), HPKE de la suite 0x0011 comme `demande.rs`.
//!
//! - **Secret** `s` (32, pour toujours) : boîte et trames (`cles_boite`), clé de l'avis. **Identifiant** : SHA-256(
//!   « …/id » ‖ `s` ‖ clé du fondateur). Il est dans chaque énoncé signé et chaque donnée authentifiée.
//! - **Clé d'un membre** ([`CleCanal`]) : Ed25519, tirée de sa clé d'appareil et de `s` ; son identité signe
//!   « …/certificat » ‖ id ‖ clé. Jeton de la boîte : [`IdentiteCompte::jeton_membre`].
//! - **Clé du canal** `k`, de numéro `v` ; **secret des administrateurs** `a`, de rang `i`.
//! - **Clé de remise** (1 284) : clé HPKE ‖ numéro (u32) ‖ signature du membre sur « …/remise » ‖ id ‖ ce qui précède.
//! - **Colis** : enc ‖ chiffré (`k`, et pour un administrateur `a` ‖ `i`) ‖ auteur (32) ‖ signature sur « …/colis-signe » ‖ id
//!   ‖ `v` ‖ SHA-256(clé HPKE) ‖ SHA-256(enc ‖ chiffré) ; `info` = « …/colis » ‖ id ‖ `v`.
//! - **Publication** : « SHK1 » ‖ `v` ‖ nonce ‖ AES-GCM(HKDF(`k`), auteur ‖ signature ‖ longueur (u16) ‖ bloc ‖ texte) ;
//!   signature sur « …/publie » ‖ id ‖ `v` ‖ SHA-256(texte) ‖ SHA-256(bloc).
//! - **Bloc de l'auteur** (1 232) : HPKE vers la clé du serveur (`ik` ‖ certificat), `info` = « …/auteur » ‖ id ‖ clé de l'auteur.
//!   Un abonné ne l'ouvre pas ; le serveur ne le reçoit que d'un signalement ([`Publication::preuve`]). Vide : des totaux.
//! - **Suite** ([`Chaine`]) : geste (u8) ‖ sujet ‖ `v` ‖ auteur ‖ signature sur « …/suite » ‖ id ‖ SHA-256(étapes d'avant) ‖
//!   geste ‖ sujet ‖ `v`.
//! - **Avis, accueil** : signés, puis scellés (HKDF(`s`), HKDF(lien)), multiples de 4 096 octets.
//!
//! Entiers gros-boutistes. Toute lecture refusée rend `canal_invalide`, sans détail.
use crate::conversation::{IdentiteCompte, en_postcard};
use crate::demande::{
    SUITE, TAILLE_CLE_DEMANDES, TAILLE_ENC, VIGNETTE_MAX, paire, vignette_valide,
};
use crate::emoji::dans_la_liste;
use crate::error::{Error, Result};
use crate::identite::CleIdentite;
use crate::texte::{nettoyer_nom_salon, verifier_pseudo};
use crate::trame4::{EnTete4, MAX_MORCEAUX_MESSAGE, Minuteur, Morceau, Recollage4};
use crate::trame4::{ouvrir4, sceller_morceaux4};
use crate::transport::ClesBoite;
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use hmac::{Hmac, KeyInit, Mac};
use openmls_rust_crypto::RustCrypto;
use openmls_traits::crypto::OpenMlsCrypto;
use openmls_traits::types::HpkeCiphertext;
use sha2::Sha256;
use shhdrop_core::aes::{CleAes, NONCE_LEN, TAG_LEN};
use shhdrop_core::kdf::{hkdf, sha256};
use zeroize::Zeroizing;

pub const ABONNES_MAX: usize = 1_000;
pub const ADMINISTRATEURS_MAX: usize = 10;
/// Nominations et retraits d'administrateurs, pour toute la vie d'un canal.
pub const ETAPES_MAX: usize = 64;
pub const TAILLE_CLE_REMISE: usize = TAILLE_CLE_DEMANDES + 4 + 64;
pub const TAILLE_COLIS_ABONNE: usize = TAILLE_ENC + 32 + TAG_LEN + 96;
pub const TAILLE_COLIS_ADMINISTRATEUR: usize = TAILLE_COLIS_ABONNE + 33;
pub const TAILLE_FICHE_SCELLEE: usize = 1 + NONCE_LEN + TAILLE_FICHE + TAG_LEN;
pub const TAILLE_DEMANDE_CANAL: usize = 12_288;
pub const TAILLE_REPONSES: usize = 4_096;
pub const TAILLE_BLOC_AUTEUR: usize = TAILLE_ENC + 32 + 64 + TAG_LEN;
pub const TAILLE_PREUVE_CANAL: usize = 32 + 32 + 8 + 32 + 64 + TAILLE_BLOC_AUTEUR;
/// Avis et accueil : multiples de cette taille, [`BLOC_MAX`] au plus.
pub const BLOC: usize = 4_096;
pub const BLOC_MAX: usize = 8 * BLOC;

const PSEUDO_MAX: usize = 64;
const TAILLE_FICHE: usize = 32 * 3 + 64 + 1 + PSEUDO_MAX;
const TAILLE_ETAPE: usize = 1 + 32 + 8 + 32 + 64;
const TAILLE_ANCIEN: usize = NONCE_LEN + 32 + TAG_LEN;
const NOMMER: u8 = 1;
const RETIRER: u8 = 2;
const MARQUE: &[u8; 4] = b"SHK1";

const ID: &[u8] = b"shhgone/v1/canal/id";
const SIGNATURE: &str = "shhgone/v1/canal/signature";
const CERTIFICAT: &[u8] = b"shhgone/v1/canal/certificat";
const REMISE: &[u8] = b"shhgone/v1/canal/remise";
const COLIS: &[u8] = b"shhgone/v1/canal/colis";
const COLIS_SIGNE: &[u8] = b"shhgone/v1/canal/colis-signe";
const PUBLIE: &[u8] = b"shhgone/v1/canal/publie";
const AUTEUR: &[u8] = b"shhgone/v1/canal/auteur";
const PUBLICATION: &str = "shhgone/v1/canal/publication";
const SUITE_ADMINISTRATEURS: &[u8] = b"shhgone/v1/canal/suite";
const AVIS: &str = "shhgone/v1/canal/avis";
const FICHE: &str = "shhgone/v1/canal/fiche";
const LISTE: &str = "shhgone/v1/canal/liste";
const REPONSE: &str = "shhgone/v1/canal/reponse";
const ANCIEN: &str = "shhgone/v1/canal/ancien";
const DEMANDE: &[u8] = b"shhgone/v1/canal/demande";
const LIEN: &[u8] = b"shhgone/v1/canal/lien";
const TIRAGE: &str = "shhgone/v1/canal/lien/tirage/";
const JETON_LIEN: &str = "shhgone/v1/canal/lien/jeton";
const ACCUEIL: &str = "shhgone/v1/canal/accueil";

type Cle = Zeroizing<[u8; 32]>;
pub(crate) const REFUS: Error = Error::CanalInvalide;

pub fn tirer_secret() -> Result<Cle> {
    let mut s = Zeroizing::new([0; 32]);
    getrandom::fill(&mut *s).map_err(|_| Error::MlsInterne)?;
    Ok(s)
}

pub(crate) fn sceller(cle: &[u8; 32], ad: &[u8], clair: &[u8]) -> Result<Vec<u8>> {
    let mut nonce = [0; NONCE_LEN];
    getrandom::fill(&mut nonce).map_err(|_| Error::MlsInterne)?;
    let mut o = Vec::with_capacity(NONCE_LEN + clair.len() + TAG_LEN);
    o.extend_from_slice(&nonce);
    let r = CleAes::new(cle).sceller(&nonce, ad, clair, &mut o);
    r.map(|()| o).map_err(|_| Error::MlsInterne)
}

pub(crate) fn ouvrir(cle: &[u8; 32], ad: &[u8], o: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    let (nonce, c) = o.split_first_chunk().ok_or(REFUS)?;
    let mut clair = Zeroizing::new(Vec::with_capacity(c.len()));
    let r = CleAes::new(cle).ouvrir(nonce, ad, c, &mut clair);
    r.map(|()| clair).map_err(|_| REFUS)
}

pub(crate) fn hpke_sceller(cle: &[u8], info: &[u8], clair: &[u8]) -> Result<Vec<u8>> {
    let ct = RustCrypto::default()
        .hpke_seal(SUITE.hpke_config(), cle, info, &[], clair)
        .map_err(|_| REFUS)?;
    Ok([ct.kem_output.as_slice(), ct.ciphertext.as_slice()].concat())
}

pub(crate) fn hpke_ouvrir(alea: &[u8; 32], info: &[u8], o: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    let (enc, c) = o.split_at_checked(TAILLE_ENC).ok_or(REFUS)?;
    let ct = HpkeCiphertext {
        kem_output: enc.to_vec().into(),
        ciphertext: c.to_vec().into(),
    };
    RustCrypto::default()
        .hpke_open(SUITE.hpke_config(), &ct, &paire(alea)?.0, info, &[])
        .map(Zeroizing::new)
        .map_err(|_| REFUS)
}

pub(crate) fn verifier(cle: &[u8; 32], enonce: &[u8], sig: &[u8; 64]) -> Result<()> {
    let c = VerifyingKey::from_bytes(cle).map_err(|_| REFUS)?;
    let r = c.verify_strict(enonce, &Signature::from_bytes(sig));
    r.map_err(|_| REFUS)
}

/// Lecture en avançant ; tout manque est un refus.
pub(crate) struct Lu<'a>(pub(crate) &'a [u8]);

impl<'a> Lu<'a> {
    pub(crate) fn n<const N: usize>(&mut self) -> Result<[u8; N]> {
        let (x, r) = self.0.split_first_chunk::<N>().ok_or(REFUS)?;
        self.0 = r;
        Ok(*x)
    }

    fn octet(&mut self) -> Result<u8> {
        self.n::<1>().map(|x| x[0])
    }

    fn u16(&mut self) -> Result<usize> {
        self.n().map(|x| usize::from(u16::from_be_bytes(x)))
    }

    fn u64(&mut self) -> Result<u64> {
        self.n().map(u64::from_be_bytes)
    }

    pub(crate) fn octets(&mut self, n: usize) -> Result<&'a [u8]> {
        let (x, r) = self.0.split_at_checked(n).ok_or(REFUS)?;
        self.0 = r;
        Ok(x)
    }

    pub(crate) fn champ(&mut self) -> Result<&'a [u8]> {
        let n = self.u16()?;
        self.octets(n)
    }

    /// Le reste n'est que du bourrage.
    pub(crate) fn fin(self) -> Result<()> {
        self.0.iter().all(|&b| b == 0).then_some(()).ok_or(REFUS)
    }
}

pub(crate) fn champ(o: &mut Vec<u8>, x: &[u8]) {
    o.extend_from_slice(&(x.len() as u16).to_be_bytes());
    o.extend_from_slice(x);
}

/// Secret et fondateur d'un canal.
#[derive(Clone)]
pub struct Canal {
    s: Cle,
    fondateur: [u8; 32],
    id: [u8; 32],
}

impl Canal {
    pub fn nouveau(s: &[u8; 32], fondateur: [u8; 32]) -> Self {
        Self {
            s: Zeroizing::new(*s),
            fondateur,
            id: sha256(&[ID, s, &fondateur].concat()),
        }
    }

    pub fn id(&self) -> &[u8; 32] {
        &self.id
    }

    pub fn secret(&self) -> &[u8; 32] {
        &self.s
    }

    pub fn fondateur(&self) -> &[u8; 32] {
        &self.fondateur
    }
}

/// Clé de signature d'un membre, pour un seul canal.
pub struct CleCanal(SigningKey);

impl CleCanal {
    /// La graine est la clé privée ; l'appelant efface la sienne.
    pub fn depuis_graine(graine: &[u8; 32]) -> Self {
        Self(SigningKey::from_bytes(graine))
    }

    pub fn publique(&self) -> [u8; 32] {
        self.0.verifying_key().to_bytes()
    }

    fn signer(&self, enonce: &[u8]) -> [u8; 64] {
        self.0.sign(enonce).to_bytes()
    }

    /// Clé publique de l'aléa `alea`, à déposer au serveur ; `numero` ne redescend jamais.
    pub fn remise(&self, c: &Canal, numero: u32, alea: &[u8; 32]) -> Result<Vec<u8>> {
        let mut o = paire(alea)?.1;
        o.extend_from_slice(&numero.to_be_bytes());
        let sig = self.signer(&[REMISE, &c.id, &o].concat());
        o.extend_from_slice(&sig);
        Ok(o)
    }
}

impl IdentiteCompte {
    /// Notre clé dans le canal de secret `s` ; la même tant que dure la clé d'appareil, gardée au coffre.
    pub fn cle_canal(&self, s: &[u8; 32]) -> Result<CleCanal> {
        let paire = en_postcard(&self.signataire)?;
        let (cle, _): (&[u8], _) =
            postcard::take_from_bytes(&paire).map_err(|_| Error::MlsInterne)?;
        let ikm = Zeroizing::new([cle, s].concat());
        Ok(CleCanal::depuis_graine(&hkdf(&ikm, SIGNATURE)))
    }
}

/// Clé HPKE d'un membre, signée par lui.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Remise {
    pub numero: u32,
    cle: Vec<u8>,
}

/// `membre` : clé de sa fiche.
pub fn lire_remise(c: &Canal, membre: &[u8; 32], o: &[u8]) -> Result<Remise> {
    if o.len() != TAILLE_CLE_REMISE {
        return Err(REFUS);
    }
    let (corps, sig) = o.split_last_chunk::<64>().ok_or(REFUS)?;
    verifier(membre, &[REMISE, &c.id, corps].concat(), sig)?;
    let (cle, numero) = corps.split_last_chunk::<4>().ok_or(REFUS)?;
    Ok(Remise {
        numero: u32::from_be_bytes(*numero),
        cle: cle.to_vec(),
    })
}

/// Secret des administrateurs et son rang : autant de retraits d'administrateurs avant lui.
#[derive(Clone, PartialEq, Eq)]
pub struct SecretAdministrateurs {
    pub rang: u8,
    pub a: Cle,
}

impl SecretAdministrateurs {
    fn alea(&self) -> Cle {
        hkdf(&*self.a, REPONSE)
    }

    /// Clé HPKE des demandes et des réponses.
    pub fn cle_reponse(&self) -> Result<Vec<u8>> {
        Ok(paire(&self.alea())?.1)
    }

    /// Tirage du lien de numéro `n` : chaque administrateur le retrouve, et il change avec leur secret.
    pub fn tirage_lien(&self, n: u16) -> [u8; 16] {
        let h: Cle = hkdf(&*self.a, &format!("{TIRAGE}{n}"));
        let mut t = [0; 16];
        t.copy_from_slice(&h[..16]);
        t
    }

    /// Le suivant, et de quoi retrouver celui-ci avec lui.
    pub fn suivant(&self, c: &Canal) -> Result<(Self, [u8; TAILLE_ANCIEN])> {
        let rang = self.rang.checked_add(1).ok_or(REFUS)?;
        let a = tirer_secret()?;
        let o = sceller(
            &hkdf(&*a, ANCIEN),
            &[&c.id[..], &[self.rang]].concat(),
            &*self.a,
        )?;
        let o = o.try_into().map_err(|_| Error::MlsInterne)?;
        Ok((Self { rang, a }, o))
    }

    /// Celui de rang `rang`, par les `anciens` de l'avis.
    pub fn ancien(&self, c: &Canal, anciens: &[[u8; TAILLE_ANCIEN]], rang: u8) -> Result<Self> {
        let mut x = self.clone();
        while x.rang > rang {
            let r = x.rang - 1;
            let o = anciens.get(usize::from(r)).ok_or(REFUS)?;
            let a = ouvrir(&hkdf(&*x.a, ANCIEN), &[&c.id[..], &[r]].concat(), o)?;
            x.a.copy_from_slice(&a);
            x.rang = r;
        }
        (x.rang == rang).then_some(x).ok_or(REFUS)
    }

    /// Empreinte de la liste entière, dans l'avis : un membre ajouté ou remis par le serveur la change.
    pub fn empreinte_liste(&self, c: &Canal, fiches: &[Fiche]) -> [u8; 32] {
        let mut l: Vec<_> = fiches.iter().map(Fiche::octets).collect();
        l.sort_unstable();
        let mut m = <Hmac<Sha256> as KeyInit>::new_from_slice(&*hkdf::<32>(&*self.a, LISTE))
            .unwrap_or_else(|_| unreachable!("HMAC : clé de toute longueur"));
        m.update(&c.id);
        l.iter().for_each(|f| m.update(f));
        m.finalize().into_bytes().into()
    }
}

/// Ce qu'un administrateur sait d'un membre ; aucun abonné n'en reçoit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Fiche {
    /// Empreinte de son jeton : sa ligne au serveur.
    pub l: [u8; 32],
    pub cle: [u8; 32],
    pub ik: [u8; 32],
    pub cert: [u8; 64],
    /// Dit par lui ; l'administrateur qui l'accepte l'a comparé à l'annuaire.
    pub pseudo: String,
}

impl Fiche {
    pub fn nouvelle(
        c: &Canal,
        ik: &CleIdentite,
        cle: &CleCanal,
        l: [u8; 32],
        pseudo: &str,
    ) -> Result<Self> {
        let publique = cle.publique();
        let cert = ik.signataire().sign(&enonce_certificat(&c.id, &publique));
        Ok(Self {
            l,
            cle: publique,
            ik: ik.ik(),
            cert: cert.to_bytes(),
            pseudo: verifier_pseudo(pseudo)?,
        })
    }

    fn octets(&self) -> [u8; TAILLE_FICHE] {
        let p = self.pseudo.as_bytes();
        let mut o = [0; TAILLE_FICHE];
        o[..32].copy_from_slice(&self.l);
        o[32..64].copy_from_slice(&self.cle);
        o[64..96].copy_from_slice(&self.ik);
        o[96..160].copy_from_slice(&self.cert);
        o[160] = p.len() as u8;
        o[161..161 + p.len()].copy_from_slice(p);
        o
    }

    fn lire(c: &Canal, o: &[u8; TAILLE_FICHE]) -> Result<Self> {
        let mut r = Lu(o);
        let (l, cle, ik, cert) = (r.n()?, r.n()?, r.n()?, r.n()?);
        let n = r.octet()?;
        let pseudo = core::str::from_utf8(r.octets(n.into())?).map_err(|_| REFUS)?;
        r.fin()?;
        if verifier_pseudo(pseudo).ok().as_deref() != Some(pseudo) {
            return Err(REFUS);
        }
        verifier(&ik, &enonce_certificat(&c.id, &cle), &cert)?;
        Ok(Self {
            l,
            cle,
            ik,
            cert,
            pseudo: pseudo.to_owned(),
        })
    }

    /// Pour la liste gardée au serveur.
    pub fn sceller(&self, c: &Canal, a: &SecretAdministrateurs) -> Result<Vec<u8>> {
        let ad = [&c.id[..], &self.l].concat();
        let o = sceller(&hkdf(&*a.a, FICHE), &ad, &self.octets())?;
        Ok([&[a.rang][..], &o].concat())
    }

    /// Fiche de la ligne `l` ; `a` : le secret courant, `anciens` : ceux de l'avis.
    pub fn ouvrir(
        c: &Canal,
        a: &SecretAdministrateurs,
        anciens: &[[u8; TAILLE_ANCIEN]],
        l: &[u8; 32],
        o: &[u8],
    ) -> Result<Self> {
        let (&rang, o) = o.split_first().ok_or(REFUS)?;
        let a = a.ancien(c, anciens, rang)?;
        let clair = ouvrir(&hkdf(&*a.a, FICHE), &[&c.id[..], l].concat(), o)?;
        let f = Self::lire(c, clair[..].try_into().map_err(|_| REFUS)?)?;
        (f.l == *l).then_some(f).ok_or(REFUS)
    }
}

fn enonce_certificat(id: &[u8; 32], cle: &[u8; 32]) -> Vec<u8> {
    [CERTIFICAT, id, cle].concat()
}

/// Nominations et retraits d'administrateurs depuis le fondateur, chacun signé par un administrateur du moment.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Chaine(Vec<[u8; TAILLE_ETAPE]>);

/// Un temps d'administration : clé, première clé du canal, première clé qui n'en est plus.
type Passage = ([u8; 32], u64, Option<u64>);

struct Etape {
    geste: u8,
    sujet: [u8; 32],
    v: u64,
    auteur: [u8; 32],
    sig: [u8; 64],
}

impl Etape {
    fn lire(o: &[u8; TAILLE_ETAPE]) -> Result<Self> {
        let mut r = Lu(o);
        Ok(Self {
            geste: r.octet()?,
            sujet: r.n()?,
            v: r.u64()?,
            auteur: r.n()?,
            sig: r.n()?,
        })
    }
}

impl Chaine {
    fn enonce(&self, c: &Canal, geste: u8, sujet: &[u8; 32], v: u64) -> Vec<u8> {
        let avant = sha256(&self.0.concat());
        let v = v.to_be_bytes();
        [SUITE_ADMINISTRATEURS, &c.id, &avant, &[geste], sujet, &v].concat()
    }

    /// Nomme `sujet`, ou le retire (`nomme` faux) : ses publications valent jusqu'à la clé `v` non comprise.
    /// Un administrateur peut se retirer, jamais le dernier.
    pub fn ajouter(
        &mut self,
        c: &Canal,
        par: &CleCanal,
        sujet: [u8; 32],
        nomme: bool,
        v: u64,
    ) -> Result<()> {
        let geste = if nomme { NOMMER } else { RETIRER };
        let sig = par.signer(&self.enonce(c, geste, &sujet, v));
        let e = [
            &[geste][..],
            &sujet,
            &v.to_be_bytes(),
            &par.publique(),
            &sig,
        ]
        .concat();
        let mut neuve = self.clone();
        neuve.0.push(e.try_into().map_err(|_| Error::MlsInterne)?);
        neuve.administrateurs(c)?;
        *self = neuve;
        Ok(())
    }

    /// Administrateurs d'aujourd'hui, dans l'ordre des nominations ; toute la suite est vérifiée.
    pub fn administrateurs(&self, c: &Canal) -> Result<Vec<[u8; 32]>> {
        let passages = self.passages(c)?.into_iter();
        Ok(passages.filter(|p| p.2.is_none()).map(|p| p.0).collect())
    }

    fn passages(&self, c: &Canal) -> Result<Vec<Passage>> {
        if self.0.len() > ETAPES_MAX {
            return Err(REFUS);
        }
        let mut l = vec![(c.fondateur, 0, None)];
        let mut avant = Self::default();
        for o in &self.0 {
            let e = Etape::lire(o)?;
            let present =
                |k: &[u8; 32], l: &[Passage]| l.iter().position(|p| p.0 == *k && p.2.is_none());
            if present(&e.auteur, &l).is_none() {
                return Err(REFUS);
            }
            verifier(&e.auteur, &avant.enonce(c, e.geste, &e.sujet, e.v), &e.sig)?;
            let en_place = l.iter().filter(|p| p.2.is_none()).count();
            match (e.geste, present(&e.sujet, &l)) {
                (NOMMER, None) if en_place < ADMINISTRATEURS_MAX => l.push((e.sujet, e.v, None)),
                (RETIRER, Some(i)) if en_place > 1 => l[i].2 = Some(e.v),
                _ => return Err(REFUS),
            }
            avant.0.push(*o);
        }
        Ok(l)
    }

    /// `auteur` administrait le canal sous la clé `v`.
    pub fn administrait(&self, c: &Canal, auteur: &[u8; 32], v: u64) -> bool {
        let Ok(l) = self.passages(c) else {
            return false;
        };
        l.iter()
            .any(|p| p.0 == *auteur && p.1 <= v && p.2.is_none_or(|fin| v < fin))
    }

    fn prolonge(&self, avant: &Self) -> bool {
        self.0.starts_with(&avant.0)
    }

    fn ecrire(&self, o: &mut Vec<u8>) {
        o.push(self.0.len() as u8);
        self.0.iter().for_each(|e| o.extend_from_slice(e));
    }

    fn lire(r: &mut Lu) -> Result<Self> {
        let n = r.octet()?;
        (0..n).map(|_| r.n()).collect::<Result<_>>().map(Self)
    }
}

/// Ce que tous les membres savent du canal.
#[derive(Clone, PartialEq, Eq)]
pub struct Avis {
    /// Monte d'un à chaque changement, quel qu'il soit.
    pub n: u64,
    /// Numéro de la clé du canal, et jour où elle a été faite.
    pub v: u64,
    pub jour_cle: u32,
    /// Un abonné a été retiré ou est parti depuis : clé neuve avant de publier.
    pub cle_due: bool,
    pub minuteur: Minuteur,
    /// Numéro du lien, 0 : aucun ([`SecretAdministrateurs::tirage_lien`]), et sa fin en heures depuis 1970, 0 : sans
    /// fin.
    pub lien: u16,
    pub fin_lien: u32,
    pub nom: String,
    /// À redessiner par l'app avant de la montrer.
    pub photo: Option<Vec<u8>>,
    pub membres: u16,
    pub liste: [u8; 32],
    pub cle_reponse: Vec<u8>,
    pub anciens: Vec<[u8; TAILLE_ANCIEN]>,
    /// Clés des administrateurs seulement : aucun abonné n'apprend qui ils sont.
    pub chaine: Chaine,
}

fn cle_avis(c: &Canal) -> Cle {
    hkdf(&*c.s, AVIS)
}

/// Clair complété : le scellé fait un multiple de [`BLOC`].
pub(crate) fn bourrer(o: &mut Vec<u8>) -> Result<()> {
    let plein = (o.len() + NONCE_LEN + TAG_LEN).next_multiple_of(BLOC);
    if plein > BLOC_MAX {
        return Err(Error::TropGrand);
    }
    o.resize(plein - NONCE_LEN - TAG_LEN, 0);
    Ok(())
}

/// Scellé, puis tailles : rien d'autre à dire au serveur. `champs` signés par `par`.
fn signer_sceller(
    cle: &[u8; 32],
    etiquette: &str,
    c: &Canal,
    par: &CleCanal,
    champs: &[u8],
) -> Result<Vec<u8>> {
    let mut o = Zeroizing::new(Vec::with_capacity(BLOC_MAX));
    champ(&mut o, champs);
    o.extend_from_slice(&par.publique());
    o.extend_from_slice(&par.signer(&[etiquette.as_bytes(), &c.id, champs].concat()));
    bourrer(&mut o)?;
    sceller(cle, etiquette.as_bytes(), &o)
}

impl Avis {
    pub fn sceller(&self, c: &Canal, par: &CleCanal) -> Result<Vec<u8>> {
        let photo = self.photo.as_deref().unwrap_or_default();
        if self.nom != nettoyer_nom_salon(&self.nom)? || photo.len() > VIGNETTE_MAX {
            return Err(REFUS);
        }
        let mut o = Vec::new();
        o.extend_from_slice(&self.n.to_be_bytes());
        o.extend_from_slice(&self.v.to_be_bytes());
        o.extend_from_slice(&self.jour_cle.to_be_bytes());
        o.push(u8::from(self.cle_due));
        o.push(self.minuteur as u8);
        o.extend_from_slice(&self.lien.to_be_bytes());
        o.extend_from_slice(&self.fin_lien.to_be_bytes());
        o.extend_from_slice(&self.membres.to_be_bytes());
        o.extend_from_slice(&self.liste);
        champ(&mut o, &self.cle_reponse);
        champ(&mut o, self.nom.as_bytes());
        champ(&mut o, photo);
        o.push(self.anciens.len() as u8);
        self.anciens.iter().for_each(|a| o.extend_from_slice(a));
        self.chaine.ecrire(&mut o);
        signer_sceller(&cle_avis(c), AVIS, c, par, &o)
    }

    /// `connu` : le dernier avis reçu. Refusé : plus ancien, d'une suite qui n'est pas la même, ou signé par un
    /// autre qu'un administrateur.
    pub fn ouvrir(c: &Canal, o: &[u8], connu: Option<&Self>) -> Result<Self> {
        if o.len() > BLOC_MAX {
            return Err(REFUS);
        }
        let clair = ouvrir(&cle_avis(c), AVIS.as_bytes(), o)?;
        let (champs, auteur) = lire_signe(AVIS, c, &clair)?;
        let mut r = Lu(champs);
        let (n, v) = (r.u64()?, r.u64()?);
        let jour_cle = u32::from_be_bytes(r.n()?);
        let drapeaux = r.octet()?;
        let minuteur = Minuteur::depuis(r.octet()?.into()).ok_or(REFUS)?;
        let lien = u16::from_be_bytes(r.n()?);
        let fin_lien = u32::from_be_bytes(r.n()?);
        let membres = u16::from_be_bytes(r.n()?);
        let liste = r.n()?;
        let cle_reponse = r.champ()?.to_vec();
        let nom = core::str::from_utf8(r.champ()?).map_err(|_| REFUS)?;
        let photo = r.champ()?;
        let anciens = (0..r.octet()?).map(|_| r.n()).collect::<Result<Vec<_>>>()?;
        let chaine = Chaine::lire(&mut r)?;
        let en_place = chaine.administrateurs(c)?;
        let conforme = r.0.is_empty()
            && n > 0
            && v > 0
            && drapeaux < 2
            && minuteur != Minuteur::Controle
            && (1..=ABONNES_MAX).contains(&membres.into())
            && cle_reponse.len() == TAILLE_CLE_DEMANDES
            && nettoyer_nom_salon(nom).ok().as_deref() == Some(nom)
            && (photo.is_empty() || vignette_valide(photo))
            && en_place.contains(&auteur)
            && connu.is_none_or(|a| n >= a.n && v >= a.v && chaine.prolonge(&a.chaine));
        let avis = Self {
            n,
            v,
            jour_cle,
            cle_due: drapeaux & 1 != 0,
            minuteur,
            lien,
            fin_lien,
            nom: nom.to_owned(),
            photo: Some(photo.to_vec()).filter(|p| !p.is_empty()),
            membres,
            liste,
            cle_reponse,
            anciens,
            chaine,
        };
        // Même numéro : le même avis, pas un autre.
        let conforme = conforme && connu.is_none_or(|a| n > a.n || *a == avis);
        conforme.then_some(avis).ok_or(REFUS)
    }
}

fn lire_signe<'a>(etiquette: &str, c: &Canal, clair: &'a [u8]) -> Result<(&'a [u8], [u8; 32])> {
    let mut r = Lu(clair);
    let champs = r.champ()?;
    let (auteur, sig) = (r.n()?, r.n()?);
    r.fin()?;
    let enonce = [etiquette.as_bytes(), &c.id, champs].concat();
    verifier(&auteur, &enonce, &sig).map(|()| (champs, auteur))
}

/// Ce que porte un colis.
pub struct Cles {
    pub k: Cle,
    /// Pour un administrateur seulement.
    pub a: Option<SecretAdministrateurs>,
}

fn lie_colis(etiquette: &[u8], c: &Canal, v: u64) -> Vec<u8> {
    [etiquette, &c.id, &v.to_be_bytes()].concat()
}

pub fn sceller_colis_canal(
    c: &Canal,
    par: &CleCanal,
    v: u64,
    pour: &Remise,
    cles: &Cles,
) -> Result<Vec<u8>> {
    let mut clair = Zeroizing::new(Vec::with_capacity(65));
    clair.extend_from_slice(&*cles.k);
    if let Some(a) = &cles.a {
        clair.extend_from_slice(&*a.a);
        clair.push(a.rang);
    }
    let mut o = hpke_sceller(&pour.cle, &lie_colis(COLIS, c, v), &clair)?;
    let sig = par.signer(&enonce_colis(c, v, &pour.cle, &o));
    o.extend_from_slice(&par.publique());
    o.extend_from_slice(&sig);
    Ok(o)
}

fn enonce_colis(c: &Canal, v: u64, cle: &[u8], scelle: &[u8]) -> Vec<u8> {
    [
        &lie_colis(COLIS_SIGNE, c, v)[..],
        &sha256(cle),
        &sha256(scelle),
    ]
    .concat()
}

/// Colis de la clé `v`, fait pour notre clé d'aléa `alea` par un administrateur de ce moment.
pub fn ouvrir_colis_canal(
    c: &Canal,
    chaine: &Chaine,
    v: u64,
    alea: &[u8; 32],
    colis: &[u8],
) -> Result<Cles> {
    if ![TAILLE_COLIS_ABONNE, TAILLE_COLIS_ADMINISTRATEUR].contains(&colis.len()) {
        return Err(REFUS);
    }
    let (o, sig) = colis.split_last_chunk::<64>().ok_or(REFUS)?;
    let (scelle, auteur) = o.split_last_chunk::<32>().ok_or(REFUS)?;
    if !chaine.administrait(c, auteur, v) {
        return Err(REFUS);
    }
    verifier(auteur, &enonce_colis(c, v, &paire(alea)?.1, scelle), sig)?;
    let clair = hpke_ouvrir(alea, &lie_colis(COLIS, c, v), scelle)?;
    let mut r = Lu(&clair);
    let k = Zeroizing::new(r.n()?);
    let a = if r.0.is_empty() {
        None
    } else {
        let a = Zeroizing::new(r.n()?);
        Some(SecretAdministrateurs {
            rang: r.octet()?,
            a,
        })
    };
    Ok(Cles { k, a })
}

/// Publication ouverte : son auteur administrait le canal et l'a signée.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Publication {
    pub v: u64,
    pub auteur: [u8; 32],
    pub sig: [u8; 64],
    pub bloc: Vec<u8>,
    pub texte: Zeroizing<Vec<u8>>,
}

/// Qui publie, pour le serveur seul et seulement si un signalement le lui apporte. Un faux ne se voit que là.
pub fn sceller_auteur(c: &Canal, auteur: &Fiche, cle_serveur: &[u8]) -> Result<Vec<u8>> {
    let info = [AUTEUR, &c.id, &auteur.cle].concat();
    hpke_sceller(cle_serveur, &info, &[&auteur.ik[..], &auteur.cert].concat())
}

fn enonce_publie(id: &[u8; 32], v: u64, texte: &[u8], bloc: &[u8]) -> Vec<u8> {
    let v = v.to_be_bytes();
    [PUBLIE, id, &v, &sha256(texte), &sha256(bloc)].concat()
}

/// Un message porte le bloc de son auteur ([`sceller_auteur`]), des totaux n'en portent pas.
fn bloc_attendu(texte: &[u8], bloc: &[u8]) -> Result<()> {
    let n = if texte.starts_with(TOTAUX) {
        0
    } else {
        TAILLE_BLOC_AUTEUR
    };
    (bloc.len() == n).then_some(()).ok_or(REFUS)
}

pub fn publier(
    c: &Canal,
    par: &CleCanal,
    v: u64,
    k: &[u8; 32],
    texte: &[u8],
    bloc: &[u8],
) -> Result<Vec<u8>> {
    bloc_attendu(texte, bloc)?;
    let sig = par.signer(&enonce_publie(&c.id, v, texte, bloc));
    let mut clair = Zeroizing::new(Vec::with_capacity(98 + bloc.len() + texte.len()));
    clair.extend_from_slice(&par.publique());
    clair.extend_from_slice(&sig);
    champ(&mut clair, bloc);
    clair.extend_from_slice(texte);
    let o = sceller(&hkdf(k, PUBLICATION), &lie_colis(MARQUE, c, v), &clair)?;
    Ok([&MARQUE[..], &v.to_be_bytes(), &o].concat())
}

/// Numéro de la clé d'une publication, à chercher avant de l'ouvrir.
pub fn cle_publication(o: &[u8]) -> Result<u64> {
    Lu(o.strip_prefix(MARQUE).ok_or(REFUS)?).u64()
}

pub fn ouvrir_publication(
    c: &Canal,
    chaine: &Chaine,
    k: &[u8; 32],
    o: &[u8],
) -> Result<Publication> {
    let v = cle_publication(o)?;
    let clair = ouvrir(&hkdf(k, PUBLICATION), &lie_colis(MARQUE, c, v), &o[12..])?;
    let mut r = Lu(&clair);
    let (auteur, sig) = (r.n()?, r.n()?);
    let (bloc, texte) = (r.champ()?, r.0);
    bloc_attendu(texte, bloc)?;
    verifier(&auteur, &enonce_publie(&c.id, v, texte, bloc), &sig)?;
    chaine
        .administrait(c, &auteur, v)
        .then(|| Publication {
            v,
            auteur,
            sig,
            bloc: bloc.to_vec(),
            texte: Zeroizing::new(texte.to_vec()),
        })
        .ok_or(REFUS)
}

impl Publication {
    /// Pour un signalement : de quoi prouver au serveur, sans le texte, que `auteur` l'a publié, et le lui nommer : id ‖
    /// clé ‖ `v` ‖ SHA-256(texte) ‖ signature ‖ bloc. Des totaux ne se signalent pas.
    pub fn preuve(&self, c: &Canal) -> Result<[u8; TAILLE_PREUVE_CANAL]> {
        let o = [
            &c.id[..],
            &self.auteur,
            &self.v.to_be_bytes(),
            &sha256(&self.texte),
            &self.sig,
            &self.bloc,
        ];
        o.concat().try_into().map_err(|_| REFUS)
    }
}

/// Demande d'entrée, ouverte par un administrateur.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DemandeCanal {
    pub fiche: Fiche,
    /// Octets de [`CleCanal::remise`], déjà vérifiés.
    pub remise: Vec<u8>,
    /// Entrée d'annuaire du demandeur, à vérifier (`lire_entree_signee`) ; vide : pseudo « non vérifié ».
    pub entree_signee: Vec<u8>,
    /// À redessiner par l'app avant de la montrer.
    pub vignette: Option<Vec<u8>>,
}

const CLAIR_DEMANDE: usize = TAILLE_DEMANDE_CANAL - TAILLE_ENC - TAG_LEN;

impl DemandeCanal {
    /// Une vignette hors des règles est laissée.
    pub fn sceller(&self, c: &Canal, cle_reponse: &[u8]) -> Result<Vec<u8>> {
        lire_remise(c, &self.fiche.cle, &self.remise)?;
        let v = self.vignette.as_deref().filter(|v| vignette_valide(v));
        let mut o = Zeroizing::new(Vec::with_capacity(CLAIR_DEMANDE));
        o.extend_from_slice(&self.fiche.octets());
        o.extend_from_slice(&self.remise);
        champ(&mut o, &self.entree_signee);
        champ(&mut o, v.unwrap_or_default());
        if o.len() > CLAIR_DEMANDE {
            return Err(Error::TropGrand);
        }
        o.resize(CLAIR_DEMANDE, 0);
        hpke_sceller(cle_reponse, &[DEMANDE, &c.id].concat(), &o)
    }

    /// Demande de la ligne `l`.
    pub fn ouvrir(c: &Canal, a: &SecretAdministrateurs, l: &[u8; 32], o: &[u8]) -> Result<Self> {
        if o.len() != TAILLE_DEMANDE_CANAL {
            return Err(REFUS);
        }
        let clair = hpke_ouvrir(&a.alea(), &[DEMANDE, &c.id].concat(), o)?;
        let mut r = Lu(&clair);
        let fiche = Fiche::lire(c, &r.n()?)?;
        let remise = r.octets(TAILLE_CLE_REMISE)?.to_vec();
        lire_remise(c, &fiche.cle, &remise)?;
        let entree_signee = r.champ()?.to_vec();
        let vignette = Some(r.champ()?.to_vec()).filter(|v| vignette_valide(v));
        r.fin()?;
        (fiche.l == *l)
            .then_some(Self {
                fiche,
                remise,
                entree_signee,
                vignette,
            })
            .ok_or(REFUS)
    }
}

/// Réactions et choix d'un abonné sur une publication.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reponse {
    pub cible: [u8; 16],
    pub emojis: Vec<String>,
    /// Rangs choisis d'un sondage.
    pub choix: Vec<u8>,
}

const CLAIR_REPONSES: usize = TAILLE_REPONSES - TAILLE_ENC - TAG_LEN;
const REACTIONS_MAX: usize = 20;
const CHOIX_MAX: usize = crate::messages_conv::REPONSES_MAX;

fn enonce_reponses(c: &Canal, l: &[u8; 32], corps: &[u8]) -> Vec<u8> {
    [REPONSE.as_bytes(), &c.id, l, corps].concat()
}

/// Toutes les réponses vivantes d'un abonné, à la place des précédentes ; `numero` monte à chaque fois.
pub fn sceller_reponses(
    c: &Canal,
    cle: &CleCanal,
    l: &[u8; 32],
    cle_reponse: &[u8],
    numero: u64,
    reponses: &[Reponse],
) -> Result<Vec<u8>> {
    let mut corps = Zeroizing::new(numero.to_be_bytes().to_vec());
    corps.push(u8::try_from(reponses.len()).map_err(|_| Error::TropGrand)?);
    for r in reponses {
        corps.extend_from_slice(&r.cible);
        corps.push(r.emojis.len() as u8);
        for e in &r.emojis {
            corps.push(e.len() as u8);
            corps.extend_from_slice(e.as_bytes());
        }
        corps.push(r.choix.len() as u8);
        corps.extend_from_slice(&r.choix);
    }
    let sig = cle.signer(&enonce_reponses(c, l, &corps));
    let mut o = Zeroizing::new(Vec::with_capacity(CLAIR_REPONSES));
    o.extend_from_slice(&sig);
    champ(&mut o, &corps);
    if o.len() > CLAIR_REPONSES {
        return Err(Error::TropGrand);
    }
    o.resize(CLAIR_REPONSES, 0);
    lire_reponses(c, &cle.publique(), l, &o)?;
    hpke_sceller(cle_reponse, &[REPONSE.as_bytes(), &c.id].concat(), &o)
}

/// Réponses du membre `f` et leur numéro. `a` : le secret dont la clé a servi, le courant ou un ancien.
pub fn ouvrir_reponses(
    c: &Canal,
    a: &SecretAdministrateurs,
    f: &Fiche,
    o: &[u8],
) -> Result<(u64, Vec<Reponse>)> {
    if o.len() != TAILLE_REPONSES {
        return Err(REFUS);
    }
    let clair = hpke_ouvrir(&a.alea(), &[REPONSE.as_bytes(), &c.id].concat(), o)?;
    lire_reponses(c, &f.cle, &f.l, &clair)
}

fn lire_reponses(
    c: &Canal,
    cle: &[u8; 32],
    l: &[u8; 32],
    clair: &[u8],
) -> Result<(u64, Vec<Reponse>)> {
    let mut r = Lu(clair);
    let sig = r.n()?;
    let corps = r.champ()?;
    r.fin()?;
    verifier(cle, &enonce_reponses(c, l, corps), &sig)?;
    let mut r = Lu(corps);
    let numero = r.u64()?;
    let mut reponses: Vec<Reponse> = Vec::new();
    for _ in 0..r.octet()? {
        let cible = r.n()?;
        let mut emojis = Vec::new();
        for _ in 0..r.octet()? {
            let n = r.octet()?;
            let e = core::str::from_utf8(r.octets(n.into())?).map_err(|_| REFUS)?;
            if !dans_la_liste(e) || emojis.iter().any(|x| x == e) {
                return Err(REFUS);
            }
            emojis.push(e.to_owned());
        }
        let n = r.octet()?;
        let choix = r.octets(n.into())?.to_vec();
        let croissants = choix.windows(2).all(|w| w[0] < w[1]);
        if emojis.len() > REACTIONS_MAX
            || !croissants
            || choix.last().is_some_and(|&x| usize::from(x) >= CHOIX_MAX)
            || reponses.iter().any(|x| x.cible == cible)
        {
            return Err(REFUS);
        }
        reponses.push(Reponse {
            cible,
            emojis,
            choix,
        });
    }
    r.0.is_empty().then_some((numero, reponses)).ok_or(REFUS)
}

/// Ce que tous voient des réponses à une publication : des nombres, jamais qui.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Total {
    pub cible: [u8; 16],
    pub emojis: Vec<(String, u16)>,
    /// Voix de chaque rang d'un sondage.
    pub choix: Vec<u16>,
}

/// Texte d'une publication qui porte des totaux : aucun message ne commence ainsi.
const TOTAUX: &[u8; 4] = b"SHT1";

/// `heure_ms` : les plus récents remplacent les autres, des anciens redits sont laissés.
pub fn ecrire_totaux(heure_ms: u64, l: &[Total]) -> Vec<u8> {
    let mut o = TOTAUX.to_vec();
    o.extend_from_slice(&heure_ms.to_be_bytes());
    for t in l {
        o.extend_from_slice(&t.cible);
        o.push(t.emojis.len() as u8);
        for (e, n) in &t.emojis {
            o.push(e.len() as u8);
            o.extend_from_slice(e.as_bytes());
            o.extend_from_slice(&n.to_be_bytes());
        }
        o.push(t.choix.len() as u8);
        t.choix
            .iter()
            .for_each(|n| o.extend_from_slice(&n.to_be_bytes()));
    }
    o
}

/// `None` : un message.
pub fn lire_totaux(texte: &[u8]) -> Result<Option<(u64, Vec<Total>)>> {
    let Some(o) = texte.strip_prefix(TOTAUX) else {
        return Ok(None);
    };
    let (mut r, mut l) = (Lu(o), Vec::new());
    let heure_ms = r.u64()?;
    while !r.0.is_empty() {
        let cible = r.n()?;
        let mut emojis = Vec::new();
        for _ in 0..r.octet()? {
            let n = r.octet()?;
            let e = core::str::from_utf8(r.octets(n.into())?).map_err(|_| REFUS)?;
            if !dans_la_liste(e) {
                return Err(REFUS);
            }
            emojis.push((e.to_owned(), u16::from_be_bytes(r.n()?)));
        }
        let choix = (0..r.octet()?).map(|_| r.n().map(u16::from_be_bytes));
        l.push(Total {
            cible,
            emojis,
            choix: choix.collect::<Result<_>>()?,
        });
    }
    Ok(Some((heure_ms, l)))
}

/// Ce que montre un lien avant la demande d'entrée.
#[derive(Clone)]
pub struct Accueil {
    pub canal: Canal,
    pub nom: String,
    pub cle_reponse: Vec<u8>,
    pub chaine: Chaine,
}

/// Secret d'un lien du canal : il engage le secret du canal et son fondateur, pas ses administrateurs, qui changent.
pub fn secret_lien_canal(c: &Canal, tirage: &[u8; 16]) -> Zeroizing<[u8; 16]> {
    let h = Zeroizing::new(sha256(&[LIEN, &*c.s, &c.fondateur, tirage].concat()));
    let mut s = Zeroizing::new([0; 16]);
    s.copy_from_slice(&h[..16]);
    s
}

/// Jeton présenté au serveur, qui n'en garde que l'empreinte.
pub fn jeton_lien_canal(secret: &[u8; 16]) -> [u8; 32] {
    *hkdf(secret, JETON_LIEN)
}

/// Accueil du lien de tirage `tirage`, à refaire quand le nom, les administrateurs ou leur secret changent.
pub fn sceller_accueil(
    c: &Canal,
    par: &CleCanal,
    tirage: &[u8; 16],
    avis: &Avis,
) -> Result<Vec<u8>> {
    let mut o = Zeroizing::new(Vec::new());
    o.extend_from_slice(tirage);
    o.extend_from_slice(&*c.s);
    o.extend_from_slice(&c.fondateur);
    champ(&mut o, avis.nom.as_bytes());
    champ(&mut o, &avis.cle_reponse);
    avis.chaine.ecrire(&mut o);
    let cle = hkdf(&*secret_lien_canal(c, tirage), ACCUEIL);
    signer_sceller(&cle, ACCUEIL, c, par, &o)
}

pub fn ouvrir_accueil(secret: &[u8; 16], o: &[u8]) -> Result<Accueil> {
    if o.len() > BLOC_MAX {
        return Err(REFUS);
    }
    let clair = ouvrir(&hkdf(secret, ACCUEIL), ACCUEIL.as_bytes(), o)?;
    let mut r = Lu(Lu(&clair).champ()?);
    let tirage = r.n()?;
    let s = Zeroizing::new(r.n()?);
    let canal = Canal::nouveau(&s, r.n()?);
    if *secret_lien_canal(&canal, &tirage) != *secret {
        return Err(REFUS);
    }
    let (_, auteur) = lire_signe(ACCUEIL, &canal, &clair)?;
    let nom = core::str::from_utf8(r.champ()?).map_err(|_| REFUS)?;
    let cle_reponse = r.champ()?.to_vec();
    let chaine = Chaine::lire(&mut r)?;
    let conforme = r.0.is_empty()
        && cle_reponse.len() == TAILLE_CLE_DEMANDES
        && nettoyer_nom_salon(nom).ok().as_deref() == Some(nom)
        && chaine.administrateurs(&canal)?.contains(&auteur);
    let nom = nom.to_owned();
    conforme
        .then_some(Accueil {
            canal,
            nom,
            cle_reponse,
            chaine,
        })
        .ok_or(REFUS)
}

/// Trames d'une publication, à déposer d'un seul bloc.
pub fn trames_publication(b: &ClesBoite, m: Minuteur, publication: &[u8]) -> Result<Vec<Vec<u8>>> {
    if m == Minuteur::Controle {
        return Err(Error::EnTeteInvalide);
    }
    let e = EnTete4 {
        volatile: false,
        minuteur: m,
    };
    sceller_morceaux4(b, e, publication, MAX_MORCEAUX_MESSAGE)
}

/// Recolle les trames d'une boîte de canal.
#[derive(Default)]
pub struct Recollage(Recollage4);

impl Recollage {
    /// Publication complète, encore scellée ; `None` : des trames manquent, ou celle-ci ne sert à rien.
    pub fn recevoir(&mut self, b: &ClesBoite, rang: u64, trame: &[u8]) -> Option<Vec<u8>> {
        let (e, charge) = ouvrir4(b, trame).ok()?;
        if e.volatile || e.minuteur == Minuteur::Controle {
            return None;
        }
        if charge.starts_with(MARQUE) {
            return Some(charge.to_vec());
        }
        match self.0.ajouter(rang, &charge) {
            Morceau::Entier(o) => Some(o.to_vec()),
            _ => None,
        }
    }
}
