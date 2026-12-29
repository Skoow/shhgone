//! Enveloppe de taille fixe (spec §39) : toute trame fait 4 140 octets, quel que soit le
//! message. `"SHC3"` ‖ drapeaux (1) ‖ nonce (24) ‖ XChaCha20-Poly1305(`K_trame`, nonce, `O`) où
//! `O` (4 095 octets) = `len` (2, gros-boutiste) ‖ charge ‖ zéros. Données authentifiées :
//! `"SHC3"` ‖ drapeaux ‖ tag du salon (16) : un en-tête modifié ou une trame d'un autre salon
//! ne s'ouvre pas. Toute ouverture ratée donne la seule erreur `trame_corrompue`.
use crate::cles::ClesSalon;
use crate::error::{Error, Result};
use crate::message::{Enveloppe, Message, est_volatile};
use chacha20poly1305::aead::{AeadInOut, KeyInit};
use chacha20poly1305::{Tag, XChaCha20Poly1305, XNonce};
use zeroize::Zeroizing;

pub const TAILLE_TRAME: usize = 4140;
pub const TAILLE_O: usize = 4095;
pub const MAX_CHARGE: usize = 4093;

const MARQUE: &[u8; 4] = b"SHC3";
const DEBUT_NONCE: usize = 5;
const DEBUT_CHIFFRE: usize = DEBUT_NONCE + 24;
const TAILLE_TAG_AEAD: usize = 16;
const _: () = assert!(DEBUT_CHIFFRE + TAILLE_O + TAILLE_TAG_AEAD == TAILLE_TRAME);

/// Règle d'effacement du message (2 bits des drapeaux ; spec v3 §5) : 0 jusqu'à la
/// fin du salon ou à son renouvellement ; 1, 2, 3 : effacé par le serveur 30 s, 5 min ou 1 h
/// après la dernière lecture des lecteurs attendus (`0x0E`, qui fait foi ; `effacement::etat`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Regle {
    Desactive = 0,
    DesLu = 1,
    CinqMinutes = 2,
    UneHeure = 3,
}

impl Regle {
    pub(crate) fn depuis_bits(b: u8) -> Self {
        match b & 3 {
            0 => Regle::Desactive,
            1 => Regle::DesLu,
            2 => Regle::CinqMinutes,
            _ => Regle::UneHeure,
        }
    }
}

/// Partie lisible sans clé (le serveur la lit pour sa rétention) mais authentifiée.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EnTete {
    pub volatile: bool,
    pub regle: Regle,
}

impl EnTete {
    /// Octet `drapeaux` de la trame (aussi les données authentifiées MLS de son message).
    pub(crate) fn drapeaux(self) -> u8 {
        u8::from(self.volatile) | ((self.regle as u8) << 1)
    }
}

/// En-tête de toute trame de contrôle MLS (Commit, Welcome, KeyPackage) : non volatile, règle
/// « désactivé » (le serveur les garde jusqu'à la fin du salon).
pub const EN_TETE_CONTROLE: EnTete = EnTete {
    volatile: false,
    regle: Regle::Desactive,
};

/// En-tête de la trame d'une enveloppe : volatile = `est_volatile(message)`, règle = `e.regle`.
pub fn en_tete_de(e: &Enveloppe) -> EnTete {
    EnTete {
        volatile: est_volatile(&e.message),
        regle: e.regle,
    }
}

/// Contrôle à la réception (spec v3 §3.2.1) : l'en-tête, lu en clair par le serveur, dit ce que dit
/// le contenu chiffré. `None` : message de contrôle MLS, qui exige `EN_TETE_CONTROLE`. `Some(e)` :
/// même règle que `e.regle` et même bit volatil que `est_volatile`, sauf pour une sorte inconnue de
/// ce moteur (`Message::Inconnu`), dont le bit volatil est libre (une version future en décide).
/// Tout écart : `message_invalide`.
pub fn en_tete_coherent(en_tete: EnTete, contenu: Option<&Enveloppe>) -> Result<()> {
    let ok = match contenu {
        None => en_tete == EN_TETE_CONTROLE,
        Some(e) => {
            en_tete.regle == e.regle
                && (matches!(e.message, Message::Inconnu { .. })
                    || en_tete.volatile == est_volatile(&e.message))
        }
    };
    if ok {
        Ok(())
    } else {
        Err(Error::MessageInvalide)
    }
}

/// Lit l'en-tête sans clé : taille, marque, bits réservés à zéro.
pub fn lire_en_tete(trame: &[u8]) -> Result<EnTete> {
    if trame.len() != TAILLE_TRAME || &trame[..4] != MARQUE {
        return Err(Error::EnTeteInvalide);
    }
    let d = trame[4];
    if d & !0b111 != 0 {
        return Err(Error::EnTeteInvalide);
    }
    Ok(EnTete {
        volatile: d & 1 == 1,
        regle: Regle::depuis_bits(d >> 1),
    })
}

fn donnees_associees(drapeaux: u8, tag: &[u8; 16]) -> [u8; 21] {
    let mut aad = [0u8; 21];
    aad[..4].copy_from_slice(MARQUE);
    aad[4] = drapeaux;
    aad[5..].copy_from_slice(tag);
    aad
}

/// Scelle `o` (déjà complet, 4 095 octets) : sépare la mise en forme de `O` du chiffrement,
/// pour que les tests fabriquent des `O` invalides.
fn sceller_o(
    cles: &ClesSalon,
    en_tete: EnTete,
    o: &mut [u8; TAILLE_O],
    nonce: &[u8; 24],
) -> [u8; TAILLE_TRAME] {
    let d = en_tete.drapeaux();
    let chiffre = XChaCha20Poly1305::new(cles.k_trame().into());
    let aad = donnees_associees(d, cles.tag());
    let tag_aead = chiffre
        .encrypt_inout_detached(nonce.into(), &aad, o.as_mut_slice().into())
        // Seule une entrée de plus de 2^38 octets échoue : exclue (4 095 octets).
        .expect("chiffrement de 4 095 octets");
    let mut trame = [0u8; TAILLE_TRAME];
    trame[..4].copy_from_slice(MARQUE);
    trame[4] = d;
    trame[DEBUT_NONCE..DEBUT_CHIFFRE].copy_from_slice(nonce);
    trame[DEBUT_CHIFFRE..DEBUT_CHIFFRE + TAILLE_O].copy_from_slice(o);
    trame[DEBUT_CHIFFRE + TAILLE_O..].copy_from_slice(&tag_aead);
    trame
}

/// Scelle `charge` (au plus 4 093 octets) dans une trame de 4 140 octets, sous un nonce de 24
/// octets tiré ici (getrandom : aléa du système ; `crypto.getRandomValues` dans le navigateur).
/// Les trames du groupe se font par `Salon` (`envoyer`, `ajouter`…), qui fixe l'en-tête.
pub fn sceller(cles: &ClesSalon, en_tete: EnTete, charge: &[u8]) -> Result<[u8; TAILLE_TRAME]> {
    let mut nonce = [0u8; 24];
    getrandom::fill(&mut nonce).map_err(|_| Error::MlsInterne)?;
    sceller_avec_nonce(cles, en_tete, charge, &nonce)
}

/// Forme à nonce donné, interne au moteur : seuls ses tests (vecteurs fixes) choisissent le nonce,
/// jamais un appelant (un nonce réutilisé avec la même clé casserait XChaCha20-Poly1305).
pub(crate) fn sceller_avec_nonce(
    cles: &ClesSalon,
    en_tete: EnTete,
    charge: &[u8],
    nonce: &[u8; 24],
) -> Result<[u8; TAILLE_TRAME]> {
    if charge.len() > MAX_CHARGE {
        return Err(Error::TropGrand);
    }
    let mut o = Zeroizing::new([0u8; TAILLE_O]);
    o[..2].copy_from_slice(&(charge.len() as u16).to_be_bytes());
    o[2..2 + charge.len()].copy_from_slice(charge);
    Ok(sceller_o(cles, en_tete, &mut o, nonce))
}

/// Ouvre une trame. Toute cause d'échec (taille, marque, bits réservés, authentification,
/// `len`, bourrage non nul) donne `TrameCorrompue`. La charge rendue est effacée à la
/// destruction.
pub fn ouvrir(cles: &ClesSalon, trame: &[u8]) -> Result<(EnTete, Zeroizing<Vec<u8>>)> {
    let corrompue = Error::TrameCorrompue;
    let en_tete = lire_en_tete(trame).map_err(|_| corrompue)?;
    let nonce: &XNonce = trame[DEBUT_NONCE..DEBUT_CHIFFRE]
        .try_into()
        .map_err(|_| corrompue)?;
    let tag_aead: &Tag = trame[DEBUT_CHIFFRE + TAILLE_O..]
        .try_into()
        .map_err(|_| corrompue)?;
    let mut o = Zeroizing::new([0u8; TAILLE_O]);
    o.copy_from_slice(&trame[DEBUT_CHIFFRE..DEBUT_CHIFFRE + TAILLE_O]);
    let aad = donnees_associees(trame[4], cles.tag());
    XChaCha20Poly1305::new(cles.k_trame().into())
        .decrypt_inout_detached(nonce, &aad, o.as_mut_slice().into(), tag_aead)
        .map_err(|_| corrompue)?;
    let len = usize::from(u16::from_be_bytes([o[0], o[1]]));
    if len > MAX_CHARGE || o[2 + len..].iter().any(|&b| b != 0) {
        return Err(corrompue);
    }
    Ok((en_tete, Zeroizing::new(o[2..2 + len].to_vec())))
}

// ---------------------------------------------------------------- morceaux (D42-48)
//
// Un message MLS de contrôle (Commit, Welcome) plus grand qu'une charge (4 093 octets : la suite
// post-quantique le dépasse dès deux membres, jusqu'à environ 20 Ko à dix, 40 à 60 Ko à vingt)
// part en plusieurs trames de même taille, consécutives dans la file de l'expéditeur. Charge
// d'un morceau : `0xF5` ‖ identifiant (8 octets aléatoires) ‖ numéro (1) ‖ nombre de morceaux
// (1) ‖ données. Un message MLS entier commence toujours par sa version (`0x00 0x01`) : jamais
// par `0xF5`. Forme unique : 2 à 16 morceaux (8 avant les salons de 20 places, D42-102), chacun
// plein (4 082 octets) sauf le dernier (1 à 4 082) ; un
// message qui tient dans une charge n'est jamais découpé. En-tête de contrôle seulement
// (non volatil, « désactivé ») : les messages des gens tiennent toujours dans une trame.
// Le serveur ne voit rien de plus : des trames de 4 140 octets, comme toutes les autres.

pub(crate) const MARQUE_MORCEAU: u8 = 0xF5;
pub(crate) const EN_TETE_MORCEAU: usize = 1 + 8 + 1 + 1;
/// Données d'un morceau plein.
pub const DONNEES_MORCEAU: usize = MAX_CHARGE - EN_TETE_MORCEAU;
/// Morceaux d'un message, au plus : 16 depuis les salons de 20 places (D42-102 ; 8 avant). Au pire
/// (arbre plein, 20 feuilles et 19 nœuds parents à clé ML-KEM-768 + X25519 de 1 216 octets), le
/// Welcome d'un ajout de 4 arrivants (`AJOUTS_MAX`) fait environ 59 Ko et le Commit environ
/// 38 Ko ; 8 morceaux (32 656 octets) n'y suffisaient plus.
pub const MAX_MORCEAUX: usize = 16;
/// Message MLS de contrôle, au plus (16 morceaux pleins : 65 312 octets).
pub const MAX_MLS: usize = DONNEES_MORCEAU * MAX_MORCEAUX;
/// Expéditeurs dont un message est en cours de recollage, au plus (au-delà, le plus ancien est
/// oublié) : un par siège d'un salon de 20 places (16 avant D42-102) ; la mémoire reste bornée
/// (20 × 65 312 octets, environ 1,3 Mo) quoi qu'envoie un membre malveillant.
const MAX_EN_COURS: usize = 20;

/// Charges des trames d'un message MLS `mls` : une seule s'il tient (le message lui-même), sinon
/// ses morceaux sous l'identifiant `id`. Plus de `max` morceaux : `trop_grand`.
pub(crate) fn decouper(mls: &[u8], id: [u8; 8], max: usize) -> Result<Vec<Zeroizing<Vec<u8>>>> {
    if mls.len() <= MAX_CHARGE {
        return Ok(vec![Zeroizing::new(mls.to_vec())]);
    }
    let n = mls.len().div_ceil(DONNEES_MORCEAU);
    if n > max {
        return Err(Error::TropGrand);
    }
    Ok(mls
        .chunks(DONNEES_MORCEAU)
        .enumerate()
        .map(|(i, d)| {
            let mut c = Zeroizing::new(Vec::with_capacity(EN_TETE_MORCEAU + d.len()));
            c.push(MARQUE_MORCEAU);
            c.extend_from_slice(&id);
            c.push(i as u8);
            c.push(n as u8);
            c.extend_from_slice(d);
            c
        })
        .collect())
}

/// Trames scellées (en-tête de contrôle) d'un message MLS de contrôle, découpé s'il le faut ;
/// identifiant des morceaux tiré ici (getrandom). Les trames du groupe se font par `Salon`
/// (`ajouter`, `retirer`, `renouveler`) ; publique comme `sceller`, pour les tests.
pub fn sceller_controle(cles: &ClesSalon, mls: &[u8]) -> Result<Vec<Vec<u8>>> {
    let mut id = [0u8; 8];
    getrandom::fill(&mut id).map_err(|_| Error::MlsInterne)?;
    decouper(mls, id, MAX_MORCEAUX)?
        .iter()
        .map(|c| sceller(cles, EN_TETE_CONTROLE, c).map(|t| t.to_vec()))
        .collect()
}

/// Morceau (charge qui commence par `MARQUE_MORCEAU`) → identifiant, numéro, nombre, données ;
/// `None` s'il est mal formé : 2 à `max` morceaux, numéro inférieur au nombre, chacun plein sauf le
/// dernier (1 à `DONNEES_MORCEAU` octets).
pub(crate) fn lire_morceau(c: &[u8], max: usize) -> Option<([u8; 8], u8, u8, &[u8])> {
    if c.len() <= EN_TETE_MORCEAU {
        return None;
    }
    let id: [u8; 8] = c[1..9].try_into().ok()?;
    let (i, n, d) = (c[9], c[10], &c[EN_TETE_MORCEAU..]);
    if !(2..=max).contains(&usize::from(n)) || i >= n {
        return None;
    }
    let plein = if i + 1 < n {
        d.len() == DONNEES_MORCEAU
    } else {
        d.len() <= DONNEES_MORCEAU
    };
    plein.then_some((id, i, n, d))
}

struct EnCours {
    siege: u8,
    id: [u8; 8],
    total: u8,
    suivant: u8,
    octets: Zeroizing<Vec<u8>>,
}

/// Recollage des morceaux, par siège attesté de l'expéditeur (ses morceaux se suivent dans
/// l'ordre du serveur, d'autres trames pouvant s'intercaler entre eux).
#[derive(Default)]
pub(crate) struct Recollage {
    en_cours: Vec<EnCours>,
}

/// Morceau en cours tel que gardé : siège, identifiant, total, suivant attendu, octets reçus.
pub(crate) type EnCoursBrut<'a> = (u8, [u8; 8], u8, u8, &'a [u8]);

impl Recollage {
    /// Messages en cours de recollage, pour l'état gardé sur l'appareil (`Salon::exporter`).
    pub(crate) fn brut(&self) -> Vec<EnCoursBrut<'_>> {
        self.en_cours
            .iter()
            .map(|e| (e.siege, e.id, e.total, e.suivant, e.octets.as_slice()))
            .collect()
    }

    /// Recollage refait depuis `brut` (`Salon::importer`) ; `None` si une entrée est incohérente.
    pub(crate) fn depuis_brut(l: &[EnCoursBrut<'_>]) -> Option<Recollage> {
        if l.len() > MAX_EN_COURS {
            return None;
        }
        let mut en_cours = Vec::with_capacity(l.len());
        for &(siege, id, total, suivant, octets) in l {
            let n = usize::from(total);
            if !(2..=MAX_MORCEAUX).contains(&n)
                || suivant == 0
                || suivant >= total
                || octets.len() != usize::from(suivant) * DONNEES_MORCEAU
                || en_cours.iter().any(|e: &EnCours| e.siege == siege)
            {
                return None;
            }
            let mut o = Zeroizing::new(Vec::with_capacity(n * DONNEES_MORCEAU));
            o.extend_from_slice(octets);
            en_cours.push(EnCours {
                siege,
                id,
                total,
                suivant,
                octets: o,
            });
        }
        Some(Recollage { en_cours })
    }

    /// Charge ouverte d'une trame du siège `siege`. Rend le message MLS entier : la charge
    /// elle-même si ce n'est pas un morceau, le message recollé à son dernier morceau ; `None`
    /// tant qu'il manque des morceaux, ou pour un morceau sans début connu (suite commencée
    /// avant notre arrivée, ou interrompue : ignorée, sans erreur). Morceau mal formé ou sous un
    /// autre en-tête que celui de contrôle : `message_invalide` (et son message est oublié).
    pub(crate) fn recevoir(
        &mut self,
        siege: u8,
        en_tete: EnTete,
        charge: Zeroizing<Vec<u8>>,
    ) -> Result<Option<Zeroizing<Vec<u8>>>> {
        if charge.first() != Some(&MARQUE_MORCEAU) {
            return Ok(Some(charge));
        }
        let pos = self.en_cours.iter().position(|e| e.siege == siege);
        let forme = if en_tete == EN_TETE_CONTROLE {
            lire_morceau(&charge, MAX_MORCEAUX)
        } else {
            None
        };
        let Some((id, i, n, d)) = forme else {
            if let Some(p) = pos {
                self.en_cours.remove(p);
            }
            return Err(Error::MessageInvalide);
        };
        if i == 0 {
            if let Some(p) = pos {
                self.en_cours.remove(p);
            }
            if self.en_cours.len() >= MAX_EN_COURS {
                self.en_cours.remove(0);
            }
            let mut octets = Zeroizing::new(Vec::with_capacity(usize::from(n) * DONNEES_MORCEAU));
            octets.extend_from_slice(d);
            self.en_cours.push(EnCours {
                siege,
                id,
                total: n,
                suivant: 1,
                octets,
            });
            return Ok(None);
        }
        let Some(p) = pos else {
            return Ok(None);
        };
        let e = &mut self.en_cours[p];
        // Morceau déjà reçu (le client renvoie les mêmes octets après une coupure, le serveur le
        // range une seconde fois) : sans effet, le message continue.
        if e.id == id && e.total == n && i < e.suivant {
            return Ok(None);
        }
        if e.id != id || e.total != n || e.suivant != i {
            self.en_cours.remove(p);
            return Ok(None);
        }
        e.octets.extend_from_slice(d);
        e.suivant += 1;
        if e.suivant < e.total {
            return Ok(None);
        }
        let octets = self.en_cours.remove(p).octets;
        // Forme unique : un message qui tient dans une charge n'est jamais découpé.
        if octets.len() <= MAX_CHARGE {
            return Err(Error::MessageInvalide);
        }
        Ok(Some(octets))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cles::cles_salon;
    use shhdrop_core::{KLien, KMdp};

    fn cles(n: u8) -> ClesSalon {
        cles_salon(&KLien::from_bytes([n; 32]), &KMdp::from_bytes([2; 32]))
    }

    const ET: EnTete = EnTete {
        volatile: false,
        regle: Regle::UneHeure,
    };
    const NONCE: [u8; 24] = [7; 24];

    #[test]
    fn aller_retour() {
        let c = cles(1);
        for n in [0usize, 1, 4093] {
            let charge: Vec<u8> = (0..n).map(|i| (i % 251) as u8 + 1).collect();
            let trame = sceller_avec_nonce(&c, ET, &charge, &NONCE).unwrap();
            let (et, o) = ouvrir(&c, &trame).unwrap();
            assert_eq!(et, ET);
            assert_eq!(&*o, &charge);
        }
        let et = EnTete {
            volatile: true,
            regle: Regle::DesLu,
        };
        let trame = sceller_avec_nonce(&c, et, b"x", &NONCE).unwrap();
        assert_eq!(ouvrir(&c, &trame).unwrap().0, et);
        assert_eq!(lire_en_tete(&trame).unwrap(), et);
    }

    #[test]
    fn taille_fixe() {
        let c = cles(1);
        for n in [0usize, 1, 100, 4093] {
            assert_eq!(
                sceller_avec_nonce(&c, ET, &vec![9; n], &NONCE)
                    .unwrap()
                    .len(),
                4140
            );
        }
        // Une charge de 0 octet ne laisse pas voir sa taille.
        let vide = sceller_avec_nonce(&c, ET, b"", &NONCE).unwrap();
        assert_eq!(&vide[..4], b"SHC3");
    }

    #[test]
    fn charge_trop_grande() {
        let c = cles(1);
        let e = sceller_avec_nonce(&c, ET, &vec![1; 4094], &NONCE).unwrap_err();
        assert_eq!(e, Error::TropGrand);
        assert_eq!(e.to_string(), "trop_grand");
    }

    #[test]
    fn en_tete_altere() {
        let c = cles(1);
        let trame = sceller_avec_nonce(&c, ET, b"salut", &NONCE).unwrap();
        for masque in [0b001u8, 0b010, 0b100, 0b110] {
            let mut t = trame;
            t[4] ^= masque;
            assert_eq!(ouvrir(&c, &t).unwrap_err().to_string(), "trame_corrompue");
        }
        let mut t = trame;
        t[0] ^= 1;
        assert_eq!(ouvrir(&c, &t).unwrap_err(), Error::TrameCorrompue);
        // Nonce, chiffré et étiquette AEAD aussi.
        for i in [10, 100, TAILLE_TRAME - 1] {
            let mut t = trame;
            t[i] ^= 1;
            assert_eq!(ouvrir(&c, &t).unwrap_err(), Error::TrameCorrompue);
        }
    }

    #[test]
    fn bits_reserves() {
        let c = cles(1);
        let mut t = sceller_avec_nonce(&c, ET, b"salut", &NONCE).unwrap();
        t[4] |= 0b1000;
        assert_eq!(ouvrir(&c, &t).unwrap_err().to_string(), "trame_corrompue");
        assert_eq!(
            lire_en_tete(&t).unwrap_err().to_string(),
            "en_tete_invalide"
        );
        t[4] = 0b1000_0000;
        assert_eq!(lire_en_tete(&t).unwrap_err(), Error::EnTeteInvalide);
    }

    #[test]
    fn mauvaise_taille() {
        let c = cles(1);
        let t = sceller_avec_nonce(&c, ET, b"salut", &NONCE).unwrap();
        for n in [4139usize, 4141, 0] {
            let mut v = t.to_vec();
            v.resize(n, 0);
            assert_eq!(ouvrir(&c, &v).unwrap_err(), Error::TrameCorrompue);
            assert_eq!(lire_en_tete(&v).unwrap_err(), Error::EnTeteInvalide);
        }
    }

    #[test]
    fn autre_salon() {
        let t = sceller_avec_nonce(&cles(1), ET, b"salut", &NONCE).unwrap();
        assert_eq!(ouvrir(&cles(2), &t).unwrap_err(), Error::TrameCorrompue);
        // Même K_trame mais autre tag : fabriqué en changeant seulement les AAD.
        let c = cles(1);
        let mut autre = cles(1);
        autre.tag_pour_test([0xAA; 16]);
        assert_eq!(c.k_trame(), autre.k_trame());
        assert_eq!(ouvrir(&autre, &t).unwrap_err(), Error::TrameCorrompue);
    }

    #[test]
    fn bourrage_non_nul() {
        let c = cles(1);
        let mut o = Zeroizing::new([0u8; TAILLE_O]);
        o[..2].copy_from_slice(&3u16.to_be_bytes());
        o[2..5].copy_from_slice(b"abc");
        // Contrôle : la même forme avec bourrage nul s'ouvre.
        let mut ok = o.clone();
        let t = sceller_o(&c, ET, &mut ok, &NONCE);
        assert_eq!(&*ouvrir(&c, &t).unwrap().1, b"abc");
        o[4000] = 1;
        let t = sceller_o(&c, ET, &mut o, &NONCE);
        assert_eq!(ouvrir(&c, &t).unwrap_err(), Error::TrameCorrompue);
    }

    #[test]
    fn len_impossible() {
        let c = cles(1);
        for len in [4094u16, 4095, 65535] {
            let mut o = Zeroizing::new([0u8; TAILLE_O]);
            o[..2].copy_from_slice(&len.to_be_bytes());
            let t = sceller_o(&c, ET, &mut o, &NONCE);
            assert_eq!(ouvrir(&c, &t).unwrap_err(), Error::TrameCorrompue);
        }
    }

    /// M5 : la forme publique tire le nonce (getrandom) ; deux trames de la même charge diffèrent.
    #[test]
    fn sceller_tire_son_nonce() {
        let c = cles(1);
        let a = sceller(&c, ET, b"salut").unwrap();
        let b = sceller(&c, ET, b"salut").unwrap();
        assert_ne!(a[DEBUT_NONCE..DEBUT_CHIFFRE], b[DEBUT_NONCE..DEBUT_CHIFFRE]);
        assert_eq!(&*ouvrir(&c, &a).unwrap().1, b"salut");
        assert_eq!(sceller(&c, ET, &[0; 4094]).unwrap_err(), Error::TropGrand);
        assert_ne!(crate::nouvel_id().unwrap(), crate::nouvel_id().unwrap());
    }

    /// I2 : l'en-tête d'une enveloppe suit son contenu ; tout écart est refusé.
    #[test]
    fn en_tete_lie_au_contenu() {
        use crate::message::{Enveloppe, Message};
        let regles = [
            Regle::Desactive,
            Regle::DesLu,
            Regle::CinqMinutes,
            Regle::UneHeure,
        ];
        let env = |regle, message| Enveloppe {
            id: [1; 16],
            heure_ms: 1,
            regle,
            message,
        };
        for regle in regles {
            for (message, volatile) in [
                (Message::Texte { x: "a".into() }, false),
                (Message::Ecrit, true),
            ] {
                let e = env(regle, message);
                assert_eq!(en_tete_de(&e), EnTete { volatile, regle });
                for v in [false, true] {
                    for r in regles {
                        let et = EnTete {
                            volatile: v,
                            regle: r,
                        };
                        let attendu = if (v, r) == (volatile, regle) {
                            Ok(())
                        } else {
                            Err(Error::MessageInvalide)
                        };
                        assert_eq!(en_tete_coherent(et, Some(&e)), attendu, "{et:?} {e:?}");
                    }
                }
            }
            // Sorte inconnue : le bit volatil est libre, la règle non.
            let e = env(
                regle,
                Message::Inconnu {
                    sorte: "appel".into(),
                    x: None,
                },
            );
            for v in [false, true] {
                assert_eq!(
                    en_tete_coherent(EnTete { volatile: v, regle }, Some(&e)),
                    Ok(())
                );
            }
        }
        // Contrôle MLS (Commit, Welcome, KeyPackage) : non volatil, désactivé, seulement.
        for v in [false, true] {
            for r in regles {
                let et = EnTete {
                    volatile: v,
                    regle: r,
                };
                let ok = et == EN_TETE_CONTROLE;
                assert_eq!(en_tete_coherent(et, None).is_ok(), ok, "{et:?}");
            }
        }
        assert_eq!(EN_TETE_CONTROLE.drapeaux(), 0);
    }

    /// La forme à nonce donné (interne) redonne chaque trame scellée de salon-v4.json.
    #[test]
    fn vecteurs_a_nonce_donne() {
        let v: serde_json::Value =
            serde_json::from_str(include_str!("../../vectors/salon-v4.json")).unwrap();
        let unhex = |s: &str| -> Vec<u8> {
            (0..s.len())
                .step_by(2)
                .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
                .collect()
        };
        let mut n = 0;
        for c in v["trames"]["seal"].as_array().unwrap() {
            let Some(attendu) = c["seal"]["trame_hex"].as_str() else {
                continue;
            };
            let cles = crate::cles_salon(
                &KLien::from_slice(&unhex(c["k_lien"].as_str().unwrap())).unwrap(),
                &KMdp::from_slice(&unhex(c["k_mdp"].as_str().unwrap())).unwrap(),
            );
            let et = EnTete {
                volatile: c["en_tete"]["volatile"].as_bool().unwrap(),
                regle: Regle::depuis_bits(c["en_tete"]["regle"].as_u64().unwrap() as u8),
            };
            let o = ouvrir(&cles, &unhex(attendu)).unwrap().1;
            let nonce: [u8; 24] = unhex(c["nonce"].as_str().unwrap()).try_into().unwrap();
            let t = sceller_avec_nonce(&cles, et, &o, &nonce).unwrap();
            assert_eq!(t.to_vec(), unhex(attendu), "{}", c["label"]);
            n += 1;
        }
        assert!(n > 5);
    }

    #[test]
    fn nonce_different_chiffre_different() {
        let c = cles(1);
        let a = sceller_avec_nonce(&c, ET, b"salut", &[1; 24]).unwrap();
        let b = sceller_avec_nonce(&c, ET, b"salut", &[2; 24]).unwrap();
        assert_ne!(a[DEBUT_CHIFFRE..], b[DEBUT_CHIFFRE..]);
    }

    // ------------------------------------------------------------ morceaux (D42-48)

    fn mls(n: usize) -> Vec<u8> {
        let mut v: Vec<u8> = (0..n).map(|i| (i % 251) as u8).collect();
        v[0] = 0;
        v
    }

    fn recoller(r: &mut Recollage, siege: u8, c: &[u8]) -> Result<Option<Vec<u8>>> {
        r.recevoir(siege, EN_TETE_CONTROLE, Zeroizing::new(c.to_vec()))
            .map(|o| o.map(|v| v.to_vec()))
    }

    #[test]
    fn morceaux_forme_unique() {
        assert_eq!(DONNEES_MORCEAU, 4082);
        assert_eq!(MAX_MLS, 65312);
        // Tient dans une charge : jamais découpé.
        for n in [1, 4093] {
            let c = decouper(&mls(n), [7; 8], MAX_MORCEAUX).unwrap();
            assert_eq!(c.len(), 1);
            assert_eq!(&c[0][..], &mls(n)[..]);
        }
        let c = decouper(&mls(4094), [7; 8], MAX_MORCEAUX).unwrap();
        assert_eq!(c.len(), 2);
        assert_eq!(c[0].len(), MAX_CHARGE);
        assert_eq!(&c[0][..11], &[0xF5, 7, 7, 7, 7, 7, 7, 7, 7, 0, 2]);
        assert_eq!(c[1].len(), 11 + 12);
        assert_eq!(
            decouper(&mls(MAX_MLS), [1; 8], MAX_MORCEAUX).unwrap().len(),
            16
        );
        assert_eq!(
            decouper(&mls(MAX_MLS + 1), [1; 8], MAX_MORCEAUX).unwrap_err(),
            Error::TropGrand
        );
    }

    #[test]
    fn morceaux_recolles_entre_d_autres_trames() {
        let m = mls(20_408);
        let c = decouper(&m, [3; 8], MAX_MORCEAUX).unwrap();
        assert_eq!(c.len(), 5);
        let mut r = Recollage::default();
        for (k, x) in c.iter().enumerate() {
            // Une trame d'un autre siège et un message entier du même siège s'intercalent.
            assert_eq!(recoller(&mut r, 2, &mls(50)).unwrap(), Some(mls(50)));
            assert_eq!(recoller(&mut r, 1, &mls(60)).unwrap(), Some(mls(60)));
            let o = recoller(&mut r, 1, x).unwrap();
            assert_eq!(o.is_some(), k == 4);
            if k == 4 {
                assert_eq!(o.unwrap(), m);
            }
        }
        assert!(r.en_cours.is_empty());
    }

    #[test]
    fn morceaux_desordre_ou_suite_tronquee_ignores() {
        let c = decouper(&mls(9_000), [3; 8], MAX_MORCEAUX).unwrap();
        let d = decouper(&mls(9_000), [4; 8], MAX_MORCEAUX).unwrap();
        let mut r = Recollage::default();
        // Suite commencée avant notre arrivée : ignorée.
        assert_eq!(recoller(&mut r, 1, &c[1]).unwrap(), None);
        assert_eq!(recoller(&mut r, 1, &c[2]).unwrap(), None);
        // Morceau sauté : le message est oublié.
        assert_eq!(recoller(&mut r, 1, &c[0]).unwrap(), None);
        assert_eq!(recoller(&mut r, 1, &c[2]).unwrap(), None);
        assert!(r.en_cours.is_empty());
        // Nouvelle suite (autre identifiant) : remplace l'ancienne.
        assert_eq!(recoller(&mut r, 1, &c[0]).unwrap(), None);
        assert_eq!(recoller(&mut r, 1, &d[0]).unwrap(), None);
        assert_eq!(recoller(&mut r, 1, &c[1]).unwrap(), None);
        assert!(r.en_cours.is_empty());
        // Morceaux d'un autre siège : jamais mêlés.
        assert_eq!(recoller(&mut r, 1, &c[0]).unwrap(), None);
        assert_eq!(recoller(&mut r, 2, &c[1]).unwrap(), None);
        assert_eq!(recoller(&mut r, 1, &c[1]).unwrap(), None);
        assert_eq!(recoller(&mut r, 1, &c[2]).unwrap(), Some(mls(9_000)));
    }

    #[test]
    fn morceau_en_double_sans_effet() {
        // Coupure avant l'accusé : le client renvoie le même morceau, rangé deux fois.
        let m = mls(12_000);
        let c = decouper(&m, [5; 8], MAX_MORCEAUX).unwrap();
        assert_eq!(c.len(), 3);
        let mut r = Recollage::default();
        for k in [0, 1, 1, 0, 1] {
            assert_eq!(recoller(&mut r, 1, &c[k]).unwrap(), None);
        }
        assert_eq!(recoller(&mut r, 1, &c[2]).unwrap(), Some(m));
        // Le dernier en double, après le message : sans début connu, ignoré.
        assert_eq!(recoller(&mut r, 1, &c[2]).unwrap(), None);
    }

    #[test]
    fn morceaux_d_un_message_qui_tient_refuses() {
        // 2 morceaux pour 4 083 octets : forme non unique, refusée au recollage.
        let mut a = vec![0xF5, 9, 9, 9, 9, 9, 9, 9, 9, 0, 2];
        a.extend_from_slice(&[0; DONNEES_MORCEAU]);
        let b = vec![0xF5, 9, 9, 9, 9, 9, 9, 9, 9, 1, 2, 7];
        let mut r = Recollage::default();
        assert_eq!(recoller(&mut r, 1, &a).unwrap(), None);
        assert_eq!(recoller(&mut r, 1, &b).unwrap_err(), Error::MessageInvalide);
    }

    #[test]
    fn morceaux_mal_formes_refuses() {
        let c = decouper(&mls(9_000), [3; 8], MAX_MORCEAUX).unwrap();
        let mut r = Recollage::default();
        let mut faux = |f: &dyn Fn(&mut Vec<u8>)| {
            let mut x = c[0].to_vec();
            f(&mut x);
            recoller(&mut r, 1, &x).unwrap_err()
        };
        assert_eq!(faux(&|x| x[10] = 1), Error::MessageInvalide); // un seul morceau
        assert_eq!(faux(&|x| x[10] = 17), Error::MessageInvalide); // plus de MAX_MORCEAUX (16)
        assert_eq!(faux(&|x| x[9] = 3), Error::MessageInvalide); // numéro hors de la suite
        assert_eq!(faux(&|x| x[9] = 255), Error::MessageInvalide); // numéro maximal
        assert_eq!(faux(&|x| x.truncate(100)), Error::MessageInvalide); // pas plein
        assert_eq!(faux(&|x| x.truncate(11)), Error::MessageInvalide); // vide
        // En-tête autre que celui de contrôle.
        let et = EnTete {
            volatile: true,
            regle: Regle::Desactive,
        };
        assert_eq!(
            r.recevoir(1, et, Zeroizing::new(c[0].to_vec()))
                .unwrap_err(),
            Error::MessageInvalide
        );
        // Mémoire bornée : 20 expéditeurs en cours au plus (un par siège).
        for s in 0..40u8 {
            assert_eq!(recoller(&mut r, s, &c[0]).unwrap(), None);
        }
        assert_eq!(r.en_cours.len(), MAX_EN_COURS);
    }
}
