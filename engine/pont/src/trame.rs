//! Forme d'un message, la même dans les deux sens : longueur du JSON (`u32` petit-boutiste), JSON, puis
//! des morceaux d'octets (`u32` longueur, octets), que le JSON désigne par leur rang.
use serde_json::{Map, Value};
use shhdrop_salon::effacer_json;
use zeroize::Zeroizing;

pub type Secret = Zeroizing<Vec<u8>>;

const TAILLE_MAX: usize = 32 << 20;
const MORCEAUX_MAX: usize = 4096;

/// Événement reçu de l'hôte. Un champ absent, de mauvais type, ou un rang hors des morceaux : `None`.
pub struct Recu {
    champs: Map<String, Value>,
    morceaux: Vec<Secret>,
}

fn bloc(o: &[u8]) -> Option<(&[u8], &[u8])> {
    let (n, o) = o.split_first_chunk()?;
    o.split_at_checked(u32::from_le_bytes(*n) as usize)
}

/// Textes, clés et codes de la personne.
impl Drop for Recu {
    fn drop(&mut self) {
        self.champs.values_mut().for_each(effacer_json);
    }
}

impl Recu {
    pub fn lire(o: &[u8]) -> Option<Self> {
        if o.len() > TAILLE_MAX {
            return None;
        }
        let (json, mut reste) = bloc(o)?;
        let Ok(Value::Object(champs)) = serde_json::from_slice(json) else {
            return None;
        };
        let mut morceaux = Vec::new();
        while !reste.is_empty() && morceaux.len() < MORCEAUX_MAX {
            let (m, r) = bloc(reste)?;
            morceaux.push(Zeroizing::new(m.to_vec()));
            reste = r;
        }
        reste.is_empty().then_some(Self { champs, morceaux })
    }

    /// Une demande sans autre champ que son nom.
    pub fn vide(quoi: &str) -> Self {
        let champs = [("e".to_owned(), quoi.into())].into_iter().collect();
        Self {
            champs,
            morceaux: Vec::new(),
        }
    }

    pub fn mot(&self, k: &str) -> Option<&str> {
        self.champs.get(k)?.as_str()
    }

    pub fn poser(&mut self, k: &str, v: String) {
        self.champs.insert(k.to_owned(), Value::String(v));
    }

    pub fn poser_entier(&mut self, k: &str, v: u64) {
        self.champs.insert(k.to_owned(), v.into());
    }

    /// Le message entier, relisible par [`Self::lire`].
    pub fn en_octets(&self) -> Secret {
        let json = serde_json::to_vec(&self.champs).unwrap_or_default();
        en_blocs(&Zeroizing::new(json), &self.morceaux)
    }

    pub fn entier(&self, k: &str) -> Option<u64> {
        self.champs.get(k)?.as_u64()
    }

    pub fn vrai(&self, k: &str) -> Option<bool> {
        self.champs.get(k)?.as_bool()
    }

    pub fn liste(&self, k: &str) -> Option<&[Value]> {
        Some(self.champs.get(k)?.as_array()?)
    }

    /// Le morceau désigné par `k` ; vide si `k` l'a déjà pris.
    pub fn octets(&mut self, k: &str) -> Option<Secret> {
        let rang = self.entier(k)?;
        self.morceau(rang)
    }

    /// Enregistrements du disque : des noms, chacun suivi du rang de ses octets.
    pub fn gardes(&mut self) -> Option<Vec<(String, Secret)>> {
        let l = self.liste("l")?.iter().map(|x| {
            let rang = x.get(1)?.as_u64()?;
            Some((x.get(0)?.as_str()?.to_owned(), rang))
        });
        let l: Vec<_> = l.collect::<Option<_>>()?;
        l.into_iter()
            .map(|(range, rang)| Some((range, self.morceau(rang)?)))
            .collect()
    }

    fn morceau(&mut self, rang: u64) -> Option<Secret> {
        let m = self.morceaux.get_mut(usize::try_from(rang).ok()?)?;
        Some(std::mem::take(m))
    }
}

/// Actions à rendre à l'hôte, dans l'ordre.
#[derive(Default)]
pub struct Sortie {
    actions: Vec<Value>,
    morceaux: Vec<Secret>,
}

impl Sortie {
    pub fn dire(&mut self, action: Value) {
        self.actions.push(action);
    }

    /// Rang à écrire dans l'action.
    pub fn poser(&mut self, o: Secret) -> usize {
        self.morceaux.push(o);
        self.morceaux.len() - 1
    }

    pub fn en_octets(self) -> Secret {
        let mut actions = Value::Array(self.actions);
        let json = Zeroizing::new(actions.to_string());
        effacer_json(&mut actions);
        en_blocs(json.as_bytes(), &self.morceaux)
    }
}

fn en_blocs(json: &[u8], morceaux: &[Secret]) -> Secret {
    let taille: usize = morceaux.iter().map(|m| 4 + m.len()).sum();
    let mut o = Zeroizing::new(Vec::with_capacity(4 + json.len() + taille));
    for b in [json].into_iter().chain(morceaux.iter().map(|m| &m[..])) {
        o.extend_from_slice(&(b.len() as u32).to_le_bytes());
        o.extend_from_slice(b);
    }
    o
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn message(json: &str, morceaux: &[&[u8]]) -> Vec<u8> {
        let mut o = Vec::new();
        for b in [json.as_bytes()].iter().chain(morceaux) {
            o.extend((b.len() as u32).to_le_bytes());
            o.extend(*b);
        }
        o
    }

    #[test]
    fn lit_ses_champs_et_ses_morceaux() {
        let o = message(r#"{"e":"x","n":7,"o":1,"v":true,"l":[1]}"#, &[b"", b"abc"]);
        let mut r = Recu::lire(&o).unwrap();
        assert_eq!((r.mot("e"), r.entier("n")), (Some("x"), Some(7)));
        assert_eq!((r.vrai("v"), r.liste("l").unwrap().len()), (Some(true), 1));
        assert_eq!(r.octets("o").unwrap()[..], *b"abc");
        assert_eq!(r.octets("n").map(|_| ()), None, "rang absent");
        assert_eq!(r.mot("n"), None, "mauvais type");
    }

    #[test]
    fn refuse_ce_qui_est_mal_forme() {
        let bon = message("{}", &[b"abc"]);
        assert!(Recu::lire(&bon).is_some());
        for n in 0..bon.len() {
            let entier = n == message("{}", &[]).len();
            assert_eq!(Recu::lire(&bon[..n]).is_some(), entier, "coupé à {n}");
        }
        for o in [
            &message("[]", &[])[..],
            &message("{", &[]),
            &[0xFF; 8],
            &[0; 4],
        ] {
            assert!(Recu::lire(o).is_none());
        }
        let vides = vec![&b""[..]; MORCEAUX_MAX + 1];
        assert!(Recu::lire(&message("{}", &vides)).is_none());
        assert!(Recu::lire(&vec![0; TAILLE_MAX + 1]).is_none());
    }

    #[test]
    fn ce_qui_sort_se_relit() {
        let mut s = Sortie::default();
        let rang = s.poser(Zeroizing::new(b"abc".to_vec()));
        s.dire(json!({ "o": rang }));
        let o = s.en_octets();
        let (json, reste) = bloc(&o).unwrap();
        assert_eq!(json, br#"[{"o":0}]"#);
        assert_eq!(bloc(reste), Some((&b"abc"[..], &b""[..])));
    }
}
