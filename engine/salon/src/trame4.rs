//! Trame `SHC4` des boîtes de conversation (conception messagerie 2026-12-14 §8 ; plan de
//! l'étape 2, décisions 6 et 7). Même enveloppe que `SHC3` (XChaCha20-Poly1305), sous `k_trame` de
//! la boîte, données authentifiées `"SHC4"` ‖ drapeaux ‖ boîte (16). Drapeaux en clair : bit 0
//! volatil (le serveur relaie sans ranger), bits 1-2 palier de taille (`TAILLES4` ; décision du
//! propriétaire du 29 décembre 2026 : la trame suit ce qu'elle porte, le serveur ne voit que le
//! palier), bits 3-7 à zéro. Le minuteur est scellé (décision du propriétaire du 15 décembre : le
//! serveur n'en a aucun usage) : `O` = mot (u16 gros-boutiste : bit 15 à zéro, bits 12-14 minuteur,
//! bits 0-11 `len`) ‖ charge ‖ zéros. Une trame de contrôle (Commit, Welcome) n'est jamais
//! volatile. Toute ouverture ratée donne la seule erreur `trame_corrompue`.
use crate::error::{Error, Result};
use crate::trame::{DONNEES_MORCEAU, MAX_CHARGE, TAILLE_TRAME, decouper, lire_morceau};
use crate::transport::ClesBoite;
use chacha20poly1305::XChaCha20Poly1305;
use chacha20poly1305::aead::{AeadInOut, KeyInit};
use zeroize::Zeroizing;

const MARQUE: &[u8; 4] = b"SHC4";
const DEBUT_NONCE: usize = 5;
const DEBUT_CHIFFRE: usize = DEBUT_NONCE + 24;
const TAILLE_TAG: usize = 16;

/// Taille d'une trame selon son palier (bits 1-2 des drapeaux). Palier 0 : seule taille d'avant.
pub const TAILLES4: [usize; 4] = [TAILLE_TRAME, 512, 1024, 2048];

/// Taille annoncée par les drapeaux d'une trame.
pub fn taille4(drapeaux: u8) -> usize {
    TAILLES4[usize::from(drapeaux >> 1 & 3)]
}

/// Plus petit palier qui porte `n` octets de charge.
fn palier(n: usize) -> u8 {
    let tient = |p: &u8| n + 2 + DEBUT_CHIFFRE + TAILLE_TAG <= TAILLES4[usize::from(*p)];
    [1, 2, 3].into_iter().find(tient).unwrap_or(0)
}

/// Effacement du message (3 bits ; conception §8). `Controle` : trame de contrôle MLS.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Minuteur {
    Controle = 0,
    DesLu = 1,
    CinqMinutes = 2,
    UneHeure = 3,
    UnJour = 4,
    SeptJours = 5,
    TrenteJours = 6,
}

impl Minuteur {
    /// Minuteur de numéro `b` (0 à 6), sinon `None` : seule table des numéros.
    pub fn depuis(b: u16) -> Option<Self> {
        Some(match b {
            0 => Minuteur::Controle,
            1 => Minuteur::DesLu,
            2 => Minuteur::CinqMinutes,
            3 => Minuteur::UneHeure,
            4 => Minuteur::UnJour,
            5 => Minuteur::SeptJours,
            6 => Minuteur::TrenteJours,
            _ => return None,
        })
    }
}

/// Volatil en clair (authentifié), minuteur scellé.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EnTete4 {
    pub volatile: bool,
    pub minuteur: Minuteur,
}

pub const EN_TETE4_CONTROLE: EnTete4 = EnTete4 {
    volatile: false,
    minuteur: Minuteur::Controle,
};

/// Seule lecture sans clé : la trame est-elle volatile ?
pub fn lire_en_tete4(t: &[u8]) -> Result<bool> {
    if t.len() < DEBUT_NONCE || &t[..4] != MARQUE || t[4] > 7 || t.len() != taille4(t[4]) {
        return Err(Error::EnTeteInvalide);
    }
    Ok(t[4] & 1 == 1)
}

fn donnees_associees(d: u8, boite: &[u8; 16]) -> [u8; 21] {
    let mut aad = [0u8; 21];
    aad[..4].copy_from_slice(MARQUE);
    aad[4] = d;
    aad[5..].copy_from_slice(boite);
    aad
}

/// Scelle `o` déjà formé : les tests fabriquent ainsi des `O` invalides, ou une autre boîte.
fn sceller_o(
    k_trame: &[u8; 32],
    boite: &[u8; 16],
    d: u8,
    o: &mut [u8],
    nonce: &[u8; 24],
) -> Vec<u8> {
    let tag = XChaCha20Poly1305::new(k_trame.into())
        .encrypt_inout_detached(nonce.into(), &donnees_associees(d, boite), (&mut *o).into())
        // Seule une entrée de plus de 2^38 octets échoue : exclue (4 095 octets au plus).
        .expect("chiffrement d'une trame");
    [&MARQUE[..], &[d], nonce, o, &tag].concat()
}

/// Nonce tiré ici (getrandom ; `crypto.getRandomValues` dans le navigateur).
pub fn sceller4(c: &ClesBoite, e: EnTete4, charge: &[u8]) -> Result<Vec<u8>> {
    let mut nonce = [0u8; 24];
    getrandom::fill(&mut nonce).map_err(|_| Error::MlsInterne)?;
    sceller4_avec_nonce(c, e, charge, &nonce)
}

/// Forme à nonce donné, réservée aux vecteurs : un nonce réutilisé sous la même clé casserait
/// XChaCha20-Poly1305.
pub(crate) fn sceller4_avec_nonce(
    c: &ClesBoite,
    e: EnTete4,
    charge: &[u8],
    nonce: &[u8; 24],
) -> Result<Vec<u8>> {
    if e.volatile && e.minuteur == Minuteur::Controle {
        return Err(Error::EnTeteInvalide);
    }
    if charge.len() > MAX_CHARGE {
        return Err(Error::TropGrand);
    }
    let p = palier(charge.len());
    let d = p << 1 | u8::from(e.volatile);
    let mut o = Zeroizing::new(vec![0u8; taille4(d) - DEBUT_CHIFFRE - TAILLE_TAG]);
    let mot = ((e.minuteur as u16) << 12) | charge.len() as u16;
    o[..2].copy_from_slice(&mot.to_be_bytes());
    o[2..2 + charge.len()].copy_from_slice(charge);
    Ok(sceller_o(c.k_trame(), c.boite(), d, &mut o, nonce))
}

pub fn ouvrir4(c: &ClesBoite, t: &[u8]) -> Result<(EnTete4, Zeroizing<Vec<u8>>)> {
    let corrompue = Error::TrameCorrompue;
    let volatile = lire_en_tete4(t).map_err(|_| corrompue)?;
    let fin = t.len() - TAILLE_TAG;
    let mut o = Zeroizing::new(t[DEBUT_CHIFFRE..fin].to_vec());
    XChaCha20Poly1305::new(c.k_trame().into())
        .decrypt_inout_detached(
            t[DEBUT_NONCE..DEBUT_CHIFFRE]
                .try_into()
                .map_err(|_| corrompue)?,
            &donnees_associees(t[4], c.boite()),
            o.as_mut_slice().into(),
            t[fin..].try_into().map_err(|_| corrompue)?,
        )
        .map_err(|_| corrompue)?;
    let mot = u16::from_be_bytes([o[0], o[1]]);
    let minuteur = Minuteur::depuis(mot >> 12).ok_or(corrompue)?;
    let len = usize::from(mot & 0x0FFF);
    if (volatile && minuteur == Minuteur::Controle)
        || len > o.len() - 2
        || o[2 + len..].iter().any(|&b| b != 0)
    {
        return Err(corrompue);
    }
    let e = EnTete4 { volatile, minuteur };
    Ok((e, Zeroizing::new(o[2..2 + len].to_vec())))
}

/// Trames d'un message MLS de contrôle, découpé en 1 à 255 morceaux (format de `SHC3`), à
/// déposer dans l'ordre, par 16 au plus.
pub fn sceller_controle4(c: &ClesBoite, mls: &[u8]) -> Result<Vec<Vec<u8>>> {
    sceller_morceaux4(c, EN_TETE4_CONTROLE, mls, MAX_MORCEAUX4)
}

/// Trames d'un message MLS sous le même en-tête, `max` au plus.
pub(crate) fn sceller_morceaux4(
    c: &ClesBoite,
    e: EnTete4,
    mls: &[u8],
    max: usize,
) -> Result<Vec<Vec<u8>>> {
    let mut id = [0u8; 8];
    getrandom::fill(&mut id).map_err(|_| Error::MlsInterne)?;
    decouper(mls, id, max)?
        .iter()
        .map(|m| sceller4(c, e, m))
        .collect()
}

/// Morceaux d'un message d'une boîte, au plus : groupe de 200 membres dont l'arbre est plein
/// (Welcome de 557 627 octets, mesuré ; test `groupe_200`).
pub const MAX_MORCEAUX4: usize = 255;
/// Plus grand message MLS d'une boîte.
pub(crate) const MAX_MLS4: usize = MAX_MORCEAUX4 * DONNEES_MORCEAU;
/// Morceaux d'un message applicatif, au plus : une vignette en prend trois.
pub(crate) const MAX_MORCEAUX_MESSAGE: usize = 3;
/// Octets reçus des messages en cours de recollage, au plus. L'auteur d'un morceau n'est pas
/// connu avant la fin : la borne compte les octets, pas les messages. Chasser celui d'un autre
/// demande 64 dépôts pleins entre deux des siens, et le serveur en accepte 60 par minute et par boîte.
const MAX_OCTETS_EN_COURS4: usize = 4 * MAX_MLS4;

struct EnCours4 {
    rang: u64,
    id: [u8; 8],
    total: u8,
    suivant: u8,
    octets: Zeroizing<Vec<u8>>,
}

/// Morceau en cours tel que gardé : dernier rang, identifiant, total, suivant attendu, octets.
pub(crate) type EnCours4Brut<'a> = (u64, [u8; 8], u8, u8, &'a [u8]);

/// Ce que donne un morceau reçu.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Morceau {
    /// Message MLS entier.
    Entier(Zeroizing<Vec<u8>>),
    EnCours,
    /// Rejoué, mal formé ou sans début.
    Ignore,
}

/// Ajoute `d` ; un tampon trop petit est remplacé, l'ancien effacé.
fn agrandir(o: &mut Zeroizing<Vec<u8>>, d: &[u8]) {
    if o.capacity() < o.len() + d.len() {
        let mut neuf = Zeroizing::new(Vec::with_capacity(2 * (o.len() + d.len())));
        neuf.extend_from_slice(o);
        *o = neuf;
    }
    o.extend_from_slice(d);
}

/// Recollage des morceaux d'une boîte, par identifiant : un message de plus de 16 morceaux part
/// en plusieurs dépôts, entre lesquels d'autres trames peuvent passer.
#[derive(Default)]
pub(crate) struct Recollage4 {
    /// Du moins récemment avancé au plus récent.
    en_cours: Vec<EnCours4>,
}

impl Recollage4 {
    /// Les morceaux d'un message se suivent à des rangs croissants. Un message recollé qui
    /// tiendrait dans une charge est ignoré (forme unique). Place dépassée : celui qui n'avance plus
    /// depuis le plus longtemps est oublié.
    pub(crate) fn ajouter(&mut self, rang: u64, morceau: &[u8]) -> Morceau {
        let Some((id, i, n, d)) = lire_morceau(morceau, MAX_MORCEAUX4) else {
            return Morceau::Ignore;
        };
        let connu = self.en_cours.iter().position(|e| e.id == id);
        // Début rangé une deuxième fois : dépôt refait, le message repart de zéro.
        if i == 0 && connu.is_none_or(|k| rang > self.en_cours[k].rang) {
            if let Some(k) = connu {
                self.en_cours.remove(k);
            }
            self.en_cours.push(EnCours4 {
                rang: 0,
                id,
                total: n,
                suivant: 0,
                octets: Zeroizing::default(),
            });
        }
        let Some(k) = self.en_cours.iter().position(|e| e.id == id) else {
            return Morceau::Ignore;
        };
        let e = &self.en_cours[k];
        if e.total != n || e.suivant != i || rang <= e.rang {
            return Morceau::Ignore;
        }
        let mut e = self.en_cours.remove(k);
        agrandir(&mut e.octets, d);
        e.suivant += 1;
        e.rang = rang;
        if e.suivant < e.total {
            self.en_cours.push(e);
            while self.octets() > MAX_OCTETS_EN_COURS4 {
                self.en_cours.remove(0);
            }
            return Morceau::EnCours;
        }
        if e.octets.len() > MAX_CHARGE {
            Morceau::Entier(e.octets)
        } else {
            Morceau::Ignore
        }
    }

    fn octets(&self) -> usize {
        self.en_cours.iter().map(|e| e.octets.len()).sum()
    }

    pub(crate) fn brut(&self) -> Vec<EnCours4Brut<'_>> {
        self.en_cours
            .iter()
            .map(|e| (e.rang, e.id, e.total, e.suivant, e.octets.as_slice()))
            .collect()
    }

    /// `None` si une entrée est incohérente.
    pub(crate) fn depuis_brut(l: &[EnCours4Brut<'_>]) -> Option<Self> {
        let mut en_cours = Vec::with_capacity(l.len());
        for &(rang, id, total, suivant, octets) in l {
            if suivant == 0
                || suivant >= total
                || octets.len() != usize::from(suivant) * DONNEES_MORCEAU
            {
                return None;
            }
            en_cours.push(EnCours4 {
                rang,
                id,
                total,
                suivant,
                octets: Zeroizing::new(octets.to_vec()),
            });
        }
        let r = Recollage4 { en_cours };
        (r.octets() <= MAX_OCTETS_EN_COURS4).then_some(r)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::trame::EN_TETE_MORCEAU;
    use crate::transport::cles_boite;
    use serde_json::{Map, Value, json};
    use shhdrop_core::kdf::sha256;

    const FICHIER: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../vectors/shc4-v1.json");

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    /// Entrée fixe : SHA-256(UTF-8(« shhgone/vecteurs/shc4-v1/ » + étiquette)).
    fn derive(label: &str) -> [u8; 32] {
        sha256(format!("shhgone/vecteurs/shc4-v1/{label}").as_bytes())
    }

    fn nonce(label: &str) -> [u8; 24] {
        derive(&format!("nonce/{label}"))[..24].try_into().unwrap()
    }

    fn mls(n: usize) -> Vec<u8> {
        let mut v: Vec<u8> = (0..n).map(|i| (i % 251) as u8).collect();
        v[0] = 0;
        v
    }

    fn morceaux(n: usize) -> Vec<Zeroizing<Vec<u8>>> {
        decouper(&mls(n), [4; 8], MAX_MORCEAUX4).unwrap()
    }

    #[test]
    fn recollage_255_morceaux() {
        let m = morceaux(DONNEES_MORCEAU * MAX_MORCEAUX4);
        assert_eq!(m.len(), 255);
        let mut r = Recollage4::default();
        for (i, c) in m[..254].iter().enumerate() {
            assert_eq!(r.ajouter(100 + i as u64, c), Morceau::EnCours);
        }
        assert_eq!(r.ajouter(400, &m[254]), Morceau::Entier(autre_mls(255)));
        assert!(r.brut().is_empty());
        let trop = mls(DONNEES_MORCEAU * MAX_MORCEAUX4 + 1);
        assert_eq!(
            decouper(&trop, [4; 8], MAX_MORCEAUX4).unwrap_err(),
            Error::TropGrand
        );
    }

    /// Un grand message part en plusieurs dépôts : d'autres trames, et le grand message d'un autre
    /// membre, peuvent s'intercaler.
    #[test]
    fn recollage_entrelace() {
        let m = morceaux(3 * DONNEES_MORCEAU);
        let autre = decouper(&mls(2 * DONNEES_MORCEAU), [5; 8], MAX_MORCEAUX4).unwrap();
        let mut r = Recollage4::default();
        assert_eq!(r.ajouter(10, &m[0]), Morceau::EnCours);
        assert_eq!(r.ajouter(12, &autre[0]), Morceau::EnCours);
        assert_eq!(r.ajouter(13, &m[1]), Morceau::EnCours);
        assert_eq!(r.ajouter(14, &autre[1]), Morceau::Entier(autre_mls(2)));
        // Rejoué, en désordre ou d'un rang passé : ignoré, rien n'est oublié.
        assert_eq!(r.ajouter(13, &m[0]), Morceau::Ignore);
        assert_eq!(r.ajouter(16, &m[1]), Morceau::Ignore);
        assert_eq!(r.ajouter(13, &m[2]), Morceau::Ignore);
        assert_eq!(r.ajouter(20, &m[2]), Morceau::Entier(autre_mls(3)));
        assert!(r.brut().is_empty());
        // Dépôt refait en entier : le message repart de son début.
        assert_eq!(r.ajouter(21, &m[0]), Morceau::EnCours);
        assert_eq!(r.ajouter(22, &m[1]), Morceau::EnCours);
        for (rang, c) in [(23, &m[0]), (24, &m[1])] {
            assert_eq!(r.ajouter(rang, c), Morceau::EnCours);
        }
        assert_eq!(r.ajouter(25, &m[2]), Morceau::Entier(autre_mls(3)));
        // Suite sans début : ignorée.
        assert_eq!(r.ajouter(30, &m[1]), Morceau::Ignore);
        assert!(r.brut().is_empty());
    }

    fn autre_mls(n: usize) -> Zeroizing<Vec<u8>> {
        Zeroizing::new(mls(n * DONNEES_MORCEAU))
    }

    /// Débuts bidon d'un autre membre entre deux dépôts d'un grand message : il arrive entier.
    #[test]
    fn debuts_bidon_ne_chassent_personne() {
        let m = morceaux(17 * DONNEES_MORCEAU);
        let mut r = Recollage4::default();
        for (i, c) in m[..16].iter().enumerate() {
            assert_eq!(r.ajouter(1 + i as u64, c), Morceau::EnCours);
        }
        for i in 0..960u64 {
            let mut id = [9; 8];
            id[..2].copy_from_slice(&(i as u16).to_be_bytes());
            let faux = decouper(&mls(2 * DONNEES_MORCEAU), id, MAX_MORCEAUX4).unwrap();
            assert_eq!(r.ajouter(100 + i, &faux[0]), Morceau::EnCours);
        }
        assert_eq!(r.ajouter(2000, &m[16]), Morceau::Entier(autre_mls(17)));
    }

    /// Messages jamais finis : ceux qui n'avancent plus sont oubliés, la mémoire reste bornée.
    #[test]
    fn recollage_borne() {
        let mut r = Recollage4::default();
        let mut rang = 0;
        for i in 0..5u8 {
            let m = decouper(&mls(255 * DONNEES_MORCEAU), [i; 8], MAX_MORCEAUX4).unwrap();
            for c in &m[..254] {
                rang += 1;
                assert_eq!(r.ajouter(rang, c), Morceau::EnCours);
            }
        }
        assert!(r.octets() <= MAX_OCTETS_EN_COURS4);
        let ids: Vec<u8> = r.brut().iter().map(|e| e.1[0]).collect();
        assert_eq!(ids, [1, 2, 3, 4]);
    }

    #[test]
    fn morceaux_mal_formes_ignores() {
        let m = morceaux(2 * DONNEES_MORCEAU + 5);
        let alterer = |c: &[u8], f: &dyn Fn(&mut Vec<u8>)| {
            let mut x = c.to_vec();
            f(&mut x);
            x
        };
        for mauvais in [
            alterer(&m[1], &|x| x[1] ^= 1),                   // autre identifiant
            alterer(&m[1], &|x| x[10] = 4),                   // autre total
            alterer(&m[1], &|x| x.push(0)),                   // morceau trop long
            alterer(&m[1], &|x| x.truncate(100)),             // pas plein
            alterer(&m[1], &|x| x[10] = 1),                   // un seul morceau
            alterer(&m[1], &|x| x[10] = 0),                   // aucun morceau
            alterer(&m[1], &|x| x[9] = 3),                    // numéro ≥ total
            alterer(&m[1], &|x| x[9] = 255),                  // numéro maximal
            alterer(&m[1], &|x| x.truncate(EN_TETE_MORCEAU)), // sans données
        ] {
            let mut r = Recollage4::default();
            assert_eq!(r.ajouter(1, &m[0]), Morceau::EnCours);
            assert_eq!(r.ajouter(2, &mauvais), Morceau::Ignore);
            assert_eq!(r.ajouter(3, &m[1]), Morceau::EnCours);
            assert!(matches!(r.ajouter(4, &m[2]), Morceau::Entier(_)));
        }
    }

    /// Forme unique : un message recollé qui tiendrait dans une charge (premier morceau plein,
    /// dernier de 1 à 11 octets) est oublié ; à 12 octets, il est rendu.
    #[test]
    fn forme_unique() {
        let plein = decouper(&mls(MAX_CHARGE + 1), [6; 8], MAX_MORCEAUX4).unwrap();
        assert_eq!(plein.len(), 2);
        assert_eq!(plein[1].len(), EN_TETE_MORCEAU + 12);
        let mut r = Recollage4::default();
        assert_eq!(r.ajouter(1, &plein[0]), Morceau::EnCours);
        let entier = Zeroizing::new(mls(MAX_CHARGE + 1));
        assert_eq!(r.ajouter(2, &plein[1]), Morceau::Entier(entier));
        for k in [1, 11] {
            let mut fin = plein[1].to_vec();
            fin.truncate(EN_TETE_MORCEAU + k);
            let mut r = Recollage4::default();
            assert_eq!(r.ajouter(1, &plein[0]), Morceau::EnCours);
            assert_eq!(r.ajouter(2, &fin), Morceau::Ignore);
            assert!(r.brut().is_empty());
        }
    }

    #[test]
    fn recollage_garde_et_relu() {
        let m = morceaux(3 * DONNEES_MORCEAU);
        let mut r = Recollage4::default();
        assert_eq!(r.ajouter(7, &m[0]), Morceau::EnCours);
        let octets = postcard::to_allocvec(&r.brut()).unwrap();
        let lu: Vec<EnCours4Brut<'_>> = postcard::from_bytes(&octets).unwrap();
        let mut r = Recollage4::depuis_brut(&lu).unwrap();
        // Même forme que l'état gardé avant les grands groupes (aucun ou un message en cours).
        assert_eq!(octets, postcard::to_allocvec(&lu.first()).unwrap());
        assert_eq!(r.ajouter(8, &m[1]), Morceau::EnCours);
        assert_eq!(r.ajouter(9, &m[2]), Morceau::Entier(autre_mls(3)));
        assert!(Recollage4::depuis_brut(&[]).unwrap().brut().is_empty());
        let d = vec![0u8; DONNEES_MORCEAU];
        for mauvais in [
            (7, [4; 8], 1, 1, &d[..]),
            (7, [4; 8], 0, 1, &d[..]),
            (7, [4; 8], 3, 0, &d[..0]),
            (
                7,
                [4; 8],
                3,
                3,
                &[d.clone(), d.clone(), d.clone()].concat()[..],
            ),
            (7, [4; 8], 3, 1, &d[1..]),
        ] {
            assert!(Recollage4::depuis_brut(&[mauvais]).is_none());
        }
    }

    #[test]
    fn nonce_tire() {
        let c = cles_boite(&derive("a"));
        let a = sceller4(&c, EN_TETE4_CONTROLE, b"x").unwrap();
        let b = sceller4(&c, EN_TETE4_CONTROLE, b"x").unwrap();
        assert_ne!(a[DEBUT_NONCE..DEBUT_CHIFFRE], b[DEBUT_NONCE..DEBUT_CHIFFRE]);
    }

    // ------------------------------------------------------------------ vecteurs

    fn en_tete(e: EnTete4) -> Value {
        json!({ "volatile": e.volatile, "minuteur": e.minuteur as u8 })
    }

    fn trame_cas(label: &str, conv: &str, e: EnTete4, charge: &[u8]) -> (Value, Vec<u8>) {
        let s_conv = derive(conv);
        let c = cles_boite(&s_conv);
        let n = nonce(label);
        let t = sceller4_avec_nonce(&c, e, charge, &n).unwrap();
        let v = json!({
            "label": label, "s_conv": hex(&s_conv), "boite": hex(c.boite()),
            "en_tete": en_tete(e), "drapeaux": t[4], "nonce": hex(&n),
            "charge": hex(charge), "trame": hex(&t),
        });
        (v, t)
    }

    fn refus(label: &str, couche: &str, s_conv: &[u8; 32], t: &[u8]) -> Value {
        let error = match couche {
            "en-tete" => "en_tete_invalide",
            _ => "trame_corrompue",
        };
        json!({ "label": label, "couche": couche, "error": error, "s_conv": hex(s_conv), "trame": hex(t) })
    }

    fn construire() -> Value {
        let charge =
            |n: usize, g: u8| -> Vec<u8> { (0..n).map(|i| (i as u8).wrapping_mul(g)).collect() };
        let e = |volatile, minuteur| EnTete4 { volatile, minuteur };
        let mut trames = vec![];
        let mut base = None;
        for (label, conv, et, ch) in [
            ("controle_vide", "conv/a", EN_TETE4_CONTROLE, vec![]),
            (
                "controle_plein",
                "conv/a",
                EN_TETE4_CONTROLE,
                charge(MAX_CHARGE, 7),
            ),
            ("des_lu", "conv/a", e(false, Minuteur::DesLu), charge(40, 3)),
            (
                "des_lu_volatil",
                "conv/a",
                e(true, Minuteur::DesLu),
                charge(12, 5),
            ),
            (
                "cinq_minutes",
                "conv/a",
                e(false, Minuteur::CinqMinutes),
                charge(300, 11),
            ),
            (
                "une_heure",
                "conv/a",
                e(false, Minuteur::UneHeure),
                charge(1000, 13),
            ),
            (
                "un_jour",
                "conv/a",
                e(false, Minuteur::UnJour),
                charge(1, 1),
            ),
            (
                "sept_jours",
                "conv/a",
                e(false, Minuteur::SeptJours),
                charge(2000, 17),
            ),
            (
                "sept_jours_volatil",
                "conv/a",
                e(true, Minuteur::SeptJours),
                charge(8, 19),
            ),
            (
                "trente_jours",
                "conv/a",
                e(false, Minuteur::TrenteJours),
                charge(500, 23),
            ),
            (
                "autre_conversation",
                "conv/b",
                e(false, Minuteur::UneHeure),
                charge(40, 3),
            ),
        ] {
            let (v, t) = trame_cas(label, conv, et, &ch);
            if label == "une_heure" {
                base = Some(t);
            }
            trames.push(v);
        }
        let base = base.unwrap();
        let s_conv = derive("conv/a");
        let c = cles_boite(&s_conv);
        let modifier = |f: &dyn Fn(&mut Vec<u8>)| {
            let mut t = base.to_vec();
            f(&mut t);
            t
        };
        let mut r = vec![
            refus(
                "taille_moins_un",
                "en-tete",
                &s_conv,
                &base[..base.len() - 1],
            ),
            refus(
                "taille_plus_un",
                "en-tete",
                &s_conv,
                &modifier(&|t| t.push(0)),
            ),
            refus("vide", "en-tete", &s_conv, &[]),
            refus(
                "marque_shc3",
                "en-tete",
                &s_conv,
                &modifier(&|t| t[3] = b'3'),
            ),
            refus(
                "marque_shc5",
                "en-tete",
                &s_conv,
                &modifier(&|t| t[3] = b'5'),
            ),
        ];
        for p in [0u8, 1, 2] {
            let t = modifier(&|t| t[4] = p << 1);
            r.push(refus(&format!("palier_faux_{p}"), "en-tete", &s_conv, &t));
        }
        for bit in 3..8 {
            let t = modifier(&|t| t[4] |= 1 << bit);
            r.push(refus(&format!("bit_reserve_{bit}"), "en-tete", &s_conv, &t));
        }
        // `O` fabriqués : mot (minuteur ‖ len) puis « salut ».
        let scelle = |d: u8, mot: u16, f: &dyn Fn(&mut [u8]), boite: &[u8; 16], label: &str| {
            let mut o = [0u8; 4095];
            o[..2].copy_from_slice(&mot.to_be_bytes());
            o[2..7].copy_from_slice(b"salut");
            f(&mut o);
            sceller_o(c.k_trame(), boite, d, &mut o, &nonce(label))
        };
        let rien = |_: &mut [u8]| {};
        let mut autre = *c.boite();
        autre[0] ^= 1;
        let heure = (Minuteur::UneHeure as u16) << 12;
        let autre_conv = trame_cas(
            "autre_conversation",
            "conv/b",
            e(false, Minuteur::UneHeure),
            b"x",
        )
        .1;
        r.extend([
            refus(
                "autre_boite_refusee",
                "aead",
                &s_conv,
                &scelle(0, heure | 5, &rien, &autre, "autre_boite"),
            ),
            refus("autre_conversation", "aead", &s_conv, &autre_conv),
            refus("volatil_ajoute", "aead", &s_conv, &modifier(&|t| t[4] |= 1)),
            refus(
                "nonce_altere",
                "aead",
                &s_conv,
                &modifier(&|t| t[DEBUT_NONCE] ^= 1),
            ),
            refus(
                "chiffre_altere",
                "aead",
                &s_conv,
                &modifier(&|t| t[DEBUT_CHIFFRE + 100] ^= 1),
            ),
            refus(
                "tag_altere",
                "aead",
                &s_conv,
                &modifier(&|t| *t.last_mut().unwrap() ^= 0x80),
            ),
            refus(
                "minuteur_7",
                "aead",
                &s_conv,
                &scelle(0, (7 << 12) | 5, &rien, c.boite(), "minuteur_7"),
            ),
            refus(
                "bit_15",
                "aead",
                &s_conv,
                &scelle(0, 0x8000 | heure | 5, &rien, c.boite(), "bit_15"),
            ),
            refus(
                "volatil_controle",
                "aead",
                &s_conv,
                &scelle(1, 5, &rien, c.boite(), "volatil_controle"),
            ),
            refus(
                "len_impossible",
                "aead",
                &s_conv,
                &scelle(0, heure | 4094, &rien, c.boite(), "len"),
            ),
            refus(
                "bourrage_non_nul",
                "aead",
                &s_conv,
                &scelle(0, heure | 5, &|o| o[4094] = 1, c.boite(), "bourrage"),
            ),
        ]);
        let mut m = Map::new();
        m.insert(
            "about".into(),
            "Trame SHC4 des boîtes de conversation Shhgone (conception 2026-12-14-messagerie-design.md §8 ; plan de l'étape 2, décisions 6 et 7), produit par le moteur Rust (engine/salon/src/trame4.rs, test unitaire vecteurs_ecrits, SHH_GEN_TRANSPORT=1). \
Trame de 512, 1 024, 2 048 ou 4 140 octets : « SHC4 » ‖ drapeaux (1) ‖ nonce (24) ‖ XChaCha20-Poly1305(k_trame, nonce, O) ; données authentifiées : « SHC4 » ‖ drapeaux ‖ boite (16). k_trame et boite viennent de s_conv (transport-v1.json). \
Drapeaux, seule partie en clair : bit 0 volatil, bits 1-2 palier (0 : 4 140, 1 : 512, 2 : 1 024, 3 : 2 048 octets ; le plus petit qui porte la charge à l'envoi), bits 3-7 à zéro. O (trame moins 45 octets) = mot (2, gros-boutiste : bit 15 à zéro, bits 12-14 minuteur, bits 0-11 len) ‖ charge ‖ zéros. Minuteur scellé (décision du propriétaire du 15 décembre : le serveur n'en a aucun usage) : 0 contrôle, 1 dès lu, 2 5 min, 3 1 h, 4 1 jour, 5 7 jours, 6 30 jours ; 2 et 6 retirés par le propriétaire le 16 décembre (le site ne les envoie plus, le moteur les ouvre encore) ; 7 refusé ; volatil avec le minuteur 0 refusé. \
trames : entrées (s_conv, en_tete, nonce, charge) → trame. refus : couche « en-tete » (refusée sans clé : en_tete_invalide, ce que le serveur rejoue) ou « aead » (en-tête valide, ouverture refusée avec les clés de s_conv : trame_corrompue, dont minuteur 7 et volatil avec le minuteur 0, invisibles du serveur) ; toute ouverture ratée donne trame_corrompue. \
Entrées fixes : SHA-256(UTF-8(« shhgone/vecteurs/shc4-v1/ » + étiquette)), nonce = SHA-256(… + « nonce/ » + étiquette)[0..24]. Hex minuscule ; voir engine/vectors/README.md."
                .into(),
        );
        m.insert(
            "constants".into(),
            json!({ "tailles": TAILLES4, "max_charge": MAX_CHARGE, "marque": "SHC4" }),
        );
        m.insert("trames".into(), Value::Array(trames));
        m.insert("refus".into(), Value::Array(r));
        Value::Object(m)
    }

    fn texte(v: &Value) -> String {
        let mut s = serde_json::to_string_pretty(v).unwrap();
        s.push('\n');
        s
    }

    #[test]
    fn vecteurs_ecrits() {
        let v = construire();
        if std::env::var_os("SHH_GEN_TRANSPORT").is_some() {
            std::fs::write(FICHIER, texte(&v)).unwrap();
        }
        let lu = std::fs::read_to_string(FICHIER).expect("engine/vectors/shc4-v1.json");
        assert_eq!(lu, texte(&v), "shc4-v1.json n'est plus celui du moteur");
    }
}
