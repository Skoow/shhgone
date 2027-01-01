//! Discussions cachées : lesquelles, le code qui les montre, et la pause après des codes faux (D42-285). Sur cet appareil
//! seulement.
use shhdrop_core::Error;
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::kdf::argon2id;
use shhdrop_messagerie::Ik;
use std::collections::BTreeSet;

/// Codes faux de suite sans pause.
const ESSAIS: u32 = 5;
const MINUTE: u64 = 60_000;
const PAUSE_MAX: u64 = 60;

#[derive(Default)]
pub struct Cachees {
    pub qui: BTreeSet<Ik>,
    /// Sel, empreinte (il sert peut-être ailleurs) et nombre de chiffres, pour autant de cases.
    code: Option<([u8; 16], [u8; 32], u8)>,
    faux: u32,
    /// Fin de la pause, à l'heure du serveur.
    jusque: u64,
    pub montrees: bool,
}

/// 4 ou 6 chiffres.
pub fn valable(code: &str) -> bool {
    matches!(code.len(), 4 | 6) && code.bytes().all(|c| c.is_ascii_digit())
}

impl Cachees {
    pub fn lire(o: &[u8]) -> Option<Self> {
        let v: serde_json::Value = serde_json::from_slice(o).ok()?;
        fn de<const N: usize>(v: &serde_json::Value) -> Option<[u8; N]> {
            unb64u(v.as_str()?).ok()?.try_into().ok()
        }
        let code = &v["code"];
        Some(Self {
            qui: v["qui"].as_array()?.iter().filter_map(de).collect(),
            code: de(&code[0])
                .zip(de(&code[1]))
                .zip(code[2].as_u64())
                .map(|((sel, e), n)| (sel, e, n as u8)),
            faux: v["faux"].as_u64()?.try_into().ok()?,
            jusque: v["jusque"].as_u64()?,
            montrees: false,
        })
    }

    pub fn en_octets(&self) -> Vec<u8> {
        let qui: Vec<_> = self.qui.iter().map(|ik| b64u(ik)).collect();
        let code = self
            .code
            .map(|(sel, e, n)| serde_json::json!([b64u(&sel), b64u(&e), n]));
        serde_json::json!({ "qui": qui, "code": code, "faux": self.faux, "jusque": self.jusque })
            .to_string()
            .into_bytes()
    }

    /// Chiffres du code ; 0 : aucun code.
    pub fn chiffres(&self) -> u8 {
        self.code.map_or(0, |(_, _, n)| n)
    }

    pub fn poser(&mut self, code: &str, sel: [u8; 16]) -> Result<(), Error> {
        self.code = Some((sel, *argon2id(code.as_bytes(), &sel)?, code.len() as u8));
        (self.faux, self.jusque) = (0, 0);
        Ok(())
    }

    /// Vrai : ce code peut s'essayer, une fois ce compte rangé. Compté faux d'avance, il l'est encore si l'app est tuée avant
    /// la réponse. Sans l'heure du serveur, rien ne s'essaie : la pause pourrait courir.
    pub fn compter(&mut self, heure: Option<u64>) -> bool {
        let Some(h) = heure.filter(|h| *h >= self.jusque && self.code.is_some()) else {
            return false;
        };
        self.faux = self.faux.saturating_add(1);
        if let Some(n) = self.faux.checked_sub(ESSAIS) {
            self.jusque = h + PAUSE_MAX.min(1 << n.min(6)) * MINUTE;
        }
        true
    }

    /// Vrai : le bon.
    pub fn essayer(&mut self, code: &str) -> bool {
        let bon = self
            .code
            .is_some_and(|(sel, e, _)| argon2id(code.as_bytes(), &sel).is_ok_and(|x| *x == e));
        if bon {
            (self.faux, self.jusque, self.montrees) = (0, 0, true);
        }
        bon
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const H: u64 = 1_800_000_000_000;

    fn relue(c: &Cachees) -> Cachees {
        Cachees::lire(&c.en_octets()).unwrap()
    }

    #[test]
    fn de_4_ou_6_chiffres() {
        for (code, oui) in [
            ("1234", true),
            ("123456", true),
            ("12345", false),
            ("123", false),
            ("1234567", false),
            ("12a4", false),
            ("١٢٣٤", false),
            ("", false),
        ] {
            assert_eq!(valable(code), oui, "{code}");
        }
    }

    #[test]
    fn cinq_codes_faux_puis_une_pause_qui_grandit_meme_relue() {
        let mut c = Cachees::default();
        assert!(!c.compter(Some(H)), "aucun code : rien à essayer");
        c.poser("4817", [3; 16]).unwrap();
        for _ in 0..4 {
            assert!(c.compter(Some(H)) && !c.essayer("0000"));
            c = relue(&c);
        }
        let mut h = H;
        for minutes in [1, 2, 4, 8, 16, 32, 60, 60] {
            assert!(c.compter(Some(h)) && !c.essayer("0000"));
            c = relue(&c);
            let fin = h + minutes * MINUTE;
            assert!(!c.compter(Some(fin - 1)) && !c.compter(None));
            h = fin;
        }
        assert!(c.compter(Some(h)) && c.essayer("4817") && c.montrees);
        c = relue(&c);
        assert!(!c.montrees, "recachées au démarrage");
        for _ in 0..4 {
            assert!(c.compter(Some(H)), "le bon code remet le compte à zéro");
        }
    }

    #[test]
    fn le_code_ne_s_ecrit_pas() {
        let mut c = Cachees::default();
        c.poser("481736", [3; 16]).unwrap();
        c.qui.insert([7; 32]);
        let o = c.en_octets();
        assert!(!o.windows(6).any(|x| x == b"481736"));
        let d = relue(&c);
        assert!(d.qui == c.qui && d.chiffres() == 6);
    }
}
