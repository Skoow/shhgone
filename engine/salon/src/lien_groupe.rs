//! Lien d'un groupe (conception `docs/conception/specs/2027-01-01-membres-et-lien-de-groupe-design.md` §2). Mêmes
//! fonctions que le canal (`canal.rs`), aucune primitive en plus.
//!
//! - **Graine** (32), dans le contexte signé du groupe : clé HPKE des demandes, HKDF(graine, « …/demandes »), et tirage,
//!   HKDF(graine, « …/tirage »), 16 octets.
//! - **Secret du lien** (16, dans l'adresse) : SHA-256(« …/lien » ‖ id ‖ SHA-256(clé des demandes) ‖ tirage), coupé. Il engage la
//!   clé : le serveur ne peut pas mettre la sienne. Jeton présenté au serveur : HKDF(secret, « …/lien/jeton »).
//! - **Accueil** : AES-GCM(HKDF(secret, « …/accueil »), id ‖ tirage ‖ nom ‖ clé des demandes), multiple de 4 096 octets.
//! - **Demande** (12 288) : HPKE vers la clé des demandes, `info` = « …/demande » ‖ id ; clair : certificat ‖ signature de la clé
//!   d'appareil ‖ secret de réponse (32) ‖ entrée d'annuaire ‖ vignette. Signé : « …/demande » ‖ id ‖ SHA-256(clé des demandes) ‖
//!   `l` ‖ tout le clair sauf la signature et le bourrage. Rejouée pour un autre groupe, un autre lien ou une autre ligne, elle
//!   est refusée.
//! - **Réponse** (512) : AES-GCM(HKDF(secret de réponse, « …/reponse »), `S_conv` ‖ nom), AD = « …/reponse » ‖ id ‖ `l`.
//!
//! Champs précédés de leur longueur (u16). `S_conv` n'est que dans la réponse. Toute lecture refusée rend
//! `canal_invalide`.
use crate::canal::{
    BLOC_MAX, Lu, REFUS, bourrer, champ, hpke_ouvrir, hpke_sceller, ouvrir, sceller, tirer_secret,
    verifier,
};
use crate::conversation::IdentiteCompte;
use crate::demande::{TAILLE_CLE_DEMANDES, TAILLE_ENC, paire, vignette_valide};
use crate::error::{Error, Result};
use crate::groupe_conv::id_groupe;
use crate::identite::{TAILLE_CERTIFICAT, lire_certificat};
use crate::message::Graine;
use crate::texte::nettoyer_nom_salon;
use openmls_traits::signatures::Signer;
use shhdrop_core::aes::{NONCE_LEN, TAG_LEN};
use shhdrop_core::kdf::{hkdf, sha256};
use zeroize::Zeroizing;

pub const TAILLE_DEMANDE_GROUPE: usize = 12_288;
pub const TAILLE_REPONSE_GROUPE: usize = 512;
const CLAIR_DEMANDE: usize = TAILLE_DEMANDE_GROUPE - TAILLE_ENC - TAG_LEN;
const CLAIR_REPONSE: usize = TAILLE_REPONSE_GROUPE - NONCE_LEN - TAG_LEN;

const LIEN: &[u8] = b"shhgone/v1/groupe/lien";
const DEMANDES: &str = "shhgone/v1/groupe/lien/demandes";
const TIRAGE: &str = "shhgone/v1/groupe/lien/tirage";
const JETON: &str = "shhgone/v1/groupe/lien/jeton";
const ACCUEIL: &str = "shhgone/v1/groupe/accueil";
const DEMANDE: &[u8] = b"shhgone/v1/groupe/demande";
const REPONSE: &str = "shhgone/v1/groupe/reponse";

type Id = [u8; 32];

/// Graine d'un lien neuf.
pub fn graine_lien_groupe() -> Result<Graine> {
    Ok(Graine::new(*tirer_secret()?))
}

fn secret(id: &Id, cle: &[u8], tirage: &[u8; 16]) -> Zeroizing<[u8; 16]> {
    let h = Zeroizing::new(sha256(&[LIEN, id, &sha256(cle), tirage].concat()));
    let mut s = Zeroizing::new([0; 16]);
    s.copy_from_slice(&h[..16]);
    s
}

/// Jeton présenté au serveur, qui n'en garde que l'empreinte.
pub fn jeton_lien_groupe(secret: &[u8; 16]) -> [u8; 32] {
    *hkdf(secret, JETON)
}

/// Le lien, vu d'un administrateur.
pub struct LienGroupe {
    id: Id,
    alea: Zeroizing<[u8; 32]>,
    cle: Vec<u8>,
    tirage: [u8; 16],
}

impl LienGroupe {
    pub fn nouveau(id: Id, graine: &Graine) -> Result<Self> {
        let alea = hkdf(graine.as_bytes(), DEMANDES);
        Ok(Self {
            id,
            cle: paire(&alea)?.1,
            alea,
            tirage: *hkdf(graine.as_bytes(), TIRAGE),
        })
    }

    pub fn secret(&self) -> Zeroizing<[u8; 16]> {
        secret(&self.id, &self.cle, &self.tirage)
    }

    /// À refaire quand le nom change.
    pub fn accueil(&self, nom: &str) -> Result<Vec<u8>> {
        let mut o = Zeroizing::new([&self.id[..], &self.tirage].concat());
        champ(&mut o, nom.as_bytes());
        champ(&mut o, &self.cle);
        bourrer(&mut o)?;
        sceller(&hkdf(&*self.secret(), ACCUEIL), ACCUEIL.as_bytes(), &o)
    }

    /// Demande de la ligne `l`.
    pub fn ouvrir(&self, l: &[u8; 32], o: &[u8]) -> Result<DemandeGroupe> {
        if o.len() != TAILLE_DEMANDE_GROUPE {
            return Err(REFUS);
        }
        let clair = hpke_ouvrir(&self.alea, &[DEMANDE, &self.id].concat(), o)?;
        let mut r = Lu(&clair);
        let certificat = lire_certificat(r.octets(TAILLE_CERTIFICAT)?).map_err(|_| REFUS)?;
        let sig = r.n()?;
        let signe = r.0;
        let reponse = Graine::new(r.n()?);
        let entree_signee = r.champ()?.to_vec();
        let vignette = Some(r.champ()?.to_vec()).filter(|v| vignette_valide(v));
        let signe = &signe[..signe.len() - r.0.len()];
        r.fin()?;
        let enonce = enonce(&self.id, &self.cle, l, &certificat.octets(), signe);
        verifier(certificat.appareil(), &enonce, &sig)?;
        Ok(DemandeGroupe {
            ik: *certificat.ik(),
            reponse,
            entree_signee,
            vignette,
        })
    }
}

/// Ce que montre un lien avant la demande d'entrée. Le nom n'est pas signé : qui tient le lien et le serveur peut le
/// changer, jamais l'identifiant ni la clé.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AccueilGroupe {
    pub id: Id,
    pub nom: String,
    cle: Vec<u8>,
}

pub fn ouvrir_accueil_groupe(lien: &[u8; 16], o: &[u8]) -> Result<AccueilGroupe> {
    if o.len() > BLOC_MAX {
        return Err(REFUS);
    }
    let clair = ouvrir(&hkdf(lien, ACCUEIL), ACCUEIL.as_bytes(), o)?;
    let mut r = Lu(&clair);
    let (id, tirage) = (r.n()?, r.n()?);
    let nom = core::str::from_utf8(r.champ()?).map_err(|_| REFUS)?;
    let cle = r.champ()?.to_vec();
    r.fin()?;
    let conforme = cle.len() == TAILLE_CLE_DEMANDES
        && *secret(&id, &cle, &tirage) == *lien
        && nettoyer_nom_salon(nom).as_deref() == Ok(nom);
    let nom = nom.to_owned();
    conforme
        .then_some(AccueilGroupe { id, nom, cle })
        .ok_or(REFUS)
}

/// Demande d'entrée, ouverte par un administrateur : `ik` l'a signée.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DemandeGroupe {
    pub ik: [u8; 32],
    /// Secret qui scelle la réponse.
    pub reponse: Graine,
    /// À vérifier (`lire_entree_signee`) ; vide : pseudo « non vérifié ».
    pub entree_signee: Vec<u8>,
    /// À redessiner par l'app avant de la montrer.
    pub vignette: Option<Vec<u8>>,
}

fn enonce(
    id: &Id,
    cle: &[u8],
    l: &[u8; 32],
    certificat: &[u8],
    reste: &[u8],
) -> Zeroizing<Vec<u8>> {
    Zeroizing::new([DEMANDE, id, &sha256(cle), l, certificat, reste].concat())
}

impl AccueilGroupe {
    /// Notre demande, déposée sous l'empreinte `l` de notre jeton d'accès ([`IdentiteCompte::jeton_lien`]). Une
    /// vignette hors des règles est laissée.
    pub fn demander(
        &self,
        id: &IdentiteCompte,
        l: &[u8; 32],
        reponse: &Graine,
        entree_signee: &[u8],
        vignette: Option<&[u8]>,
    ) -> Result<Vec<u8>> {
        let mut reste = Zeroizing::new(reponse.as_bytes().to_vec());
        champ(&mut reste, entree_signee);
        champ(
            &mut reste,
            vignette.filter(|v| vignette_valide(v)).unwrap_or_default(),
        );
        let certificat = id.certificat().octets();
        let enonce = enonce(&self.id, &self.cle, l, &certificat, &reste);
        let sig = id.signataire.sign(&enonce).map_err(|_| Error::MlsInterne)?;
        let mut o = Zeroizing::new(Vec::with_capacity(CLAIR_DEMANDE));
        for x in [&certificat[..], &sig, &reste] {
            o.extend_from_slice(x);
        }
        if o.len() > CLAIR_DEMANDE {
            return Err(Error::TropGrand);
        }
        o.resize(CLAIR_DEMANDE, 0);
        hpke_sceller(&self.cle, &[DEMANDE, &self.id].concat(), &o)
    }
}

fn ad(id: &Id, l: &[u8; 32]) -> Vec<u8> {
    [REPONSE.as_bytes(), id, l].concat()
}

/// Réponse à la ligne `l`, une fois admise : le secret du groupe et son nom.
pub fn sceller_reponse_groupe(
    reponse: &Graine,
    l: &[u8; 32],
    s_conv: &[u8; 32],
    nom: &str,
) -> Result<Vec<u8>> {
    let mut o = Zeroizing::new(Vec::with_capacity(CLAIR_REPONSE));
    o.extend_from_slice(s_conv);
    champ(&mut o, nom.as_bytes());
    o.resize(CLAIR_REPONSE, 0);
    let cle = hkdf(reponse.as_bytes(), REPONSE);
    sceller(&cle, &ad(&id_groupe(s_conv), l), &o)
}

/// Secret du groupe `id` et son nom, dans la réponse à notre demande `l`.
pub fn ouvrir_reponse_groupe(
    reponse: &Graine,
    id: &Id,
    l: &[u8; 32],
    o: &[u8],
) -> Result<(Graine, String)> {
    if o.len() != TAILLE_REPONSE_GROUPE {
        return Err(REFUS);
    }
    let clair = ouvrir(&hkdf(reponse.as_bytes(), REPONSE), &ad(id, l), o)?;
    let mut r = Lu(&clair);
    let s_conv = Graine::new(r.n()?);
    let nom = core::str::from_utf8(r.champ()?).map_err(|_| REFUS)?;
    r.fin()?;
    let conforme =
        id_groupe(s_conv.as_bytes()) == *id && nettoyer_nom_salon(nom).as_deref() == Ok(nom);
    conforme.then(|| (s_conv, nom.to_owned())).ok_or(REFUS)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::identite::CleIdentite;

    /// Qui a pu ouvrir une demande (administrateur d'un autre groupe, ancien administrateur, membre qui tient le
    /// serveur) la scelle de nouveau ailleurs : la signature nomme le groupe, la clé des demandes et la ligne.
    #[test]
    fn demande_rejouee_ailleurs() {
        let a = IdentiteCompte::nouvelle(&CleIdentite::depuis_graine(&[2; 32]), 20_819).unwrap();
        let lien = |s: u8, g| LienGroupe::nouveau(id_groupe(&[s; 32]), &Graine::new([g; 32]));
        let l = [6; 32];
        let x = lien(8, 1).unwrap();
        let accueil = ouvrir_accueil_groupe(&x.secret(), &x.accueil("Nom").unwrap()).unwrap();
        let r = Graine::new([4; 32]);
        let recue = accueil.demander(&a, &l, &r, &[], None).unwrap();
        let clair = hpke_ouvrir(&x.alea, &[DEMANDE, &x.id].concat(), &recue).unwrap();
        for (s, g, l, bon) in [
            (8, 1, l, true),
            (9, 1, l, false),
            (8, 2, l, false),
            (8, 1, [7; 32], false),
        ] {
            let y = lien(s, g).unwrap();
            let o = hpke_sceller(&y.cle, &[DEMANDE, &y.id].concat(), &clair).unwrap();
            assert_eq!(y.ouvrir(&l, &o).is_ok(), bon, "{s} {g}");
        }
    }
}
