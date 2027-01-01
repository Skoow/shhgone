//! Ce que l'appareil garde, scellé : chaque enregistrement sous un nom qui ne dit rien, lié à ce nom.
use crate::trame::Secret;
use shhdrop_core::Error;
use shhdrop_core::aes::CleAes;
use shhdrop_core::cles;
use shhdrop_core::encoding::b64u;
use shhdrop_core::kdf::hkdf;
use shhdrop_messagerie::hasard;
use zeroize::Zeroizing;

pub type Cle = Zeroizing<[u8; 32]>;

pub fn tirer() -> Result<Cle, Error> {
    cles::tirer(&hasard())
}

/// Enregistrements sous une des deux clés du trousseau.
pub struct Coffret {
    /// Début de chaque nom : ce qui est à cette clé s'efface sans l'avoir.
    pub etiquette: String,
    sceau: Cle,
    noms: Cle,
}

fn ad(range: &str) -> Vec<u8> {
    [b"SHH-LOCL1", range.as_bytes()].concat()
}

impl Coffret {
    pub fn nouveau(cle: &[u8; 32]) -> Self {
        Self {
            etiquette: b64u(&*hkdf::<8>(cle, "shhgone/v1/local/etiquette")),
            sceau: hkdf(cle, "shhgone/v1/local/sceau"),
            noms: hkdf(cle, "shhgone/v1/local/noms"),
        }
    }

    /// Nom sur le disque.
    pub fn range(&self, nom: &str) -> String {
        let o = hkdf::<16>(&*self.noms, &format!("shhgone/v1/local/nom/{nom}"));
        format!("{}.{}", self.etiquette, b64u(&*o))
    }

    pub fn sceller(&self, nom: &str, octets: &[u8]) -> Result<Secret, Error> {
        let mut clair = Zeroizing::new(Vec::with_capacity(2 + nom.len() + octets.len()));
        clair.extend_from_slice(&(nom.len() as u16).to_be_bytes());
        clair.extend_from_slice(nom.as_bytes());
        clair.extend_from_slice(octets);
        let o = cles::sceller(&hasard(), self.sceau.clone(), &ad(&self.range(nom)), &clair)?;
        Ok(Zeroizing::new(o))
    }

    /// Vrai nom et octets ; `None` : d'une autre clé, altéré ou déplacé.
    pub fn ouvrir(&self, range: &str, scelle: &[u8]) -> Option<(String, Secret)> {
        let (nonce, c) = scelle.split_first_chunk()?;
        let mut clair = Zeroizing::new(Vec::with_capacity(c.len()));
        let aes = CleAes::new(&self.sceau);
        aes.ouvrir(nonce, &ad(range), c, &mut clair).ok()?;
        let (n, reste) = clair.split_first_chunk()?;
        let (nom, octets) = reste.split_at_checked(u16::from_be_bytes(*n).into())?;
        let nom = str::from_utf8(nom).ok()?.to_owned();
        Some((nom, Zeroizing::new(octets.to_vec())))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn un_enregistrement_ne_s_ouvre_qu_a_sa_place() {
        let (a, b) = (Coffret::nouveau(&[1; 32]), Coffret::nouveau(&[2; 32]));
        let s = a.sceller("f/alice/3", b"bonjour").unwrap();
        let range = a.range("f/alice/3");
        let (nom, o) = a.ouvrir(&range, &s).unwrap();
        assert_eq!((nom.as_str(), &o[..]), ("f/alice/3", &b"bonjour"[..]));
        assert!(a.ouvrir(&a.range("f/alice/4"), &s).is_none(), "déplacé");
        assert!(b.ouvrir(&range, &s).is_none(), "autre clé");
        for i in 0..s.len() {
            let mut x = s.clone();
            x[i] ^= 1;
            assert!(a.ouvrir(&range, &x).is_none(), "altéré en {i}");
            assert!(a.ouvrir(&range, &s[..i]).is_none(), "coupé à {i}");
        }
    }

    #[test]
    fn le_disque_ne_dit_rien() {
        let a = Coffret::nouveau(&[1; 32]);
        let s = a.sceller("f/alice/3", b"bonjour").unwrap();
        for mot in [&b"alice"[..], b"bonjour"] {
            assert!(!s.windows(mot.len()).any(|x| x == mot));
        }
        assert_eq!(a.range("f/alice/3").len(), 11 + 1 + 22);
        assert_ne!(a.range("x"), Coffret::nouveau(&[2; 32]).range("x"));
        assert_ne!(s, a.sceller("f/alice/3", b"bonjour").unwrap(), "nonce neuf");
    }
}
