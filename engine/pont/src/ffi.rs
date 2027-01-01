//! Les quatre fonctions que l'app appelle. Seul fichier qui touche des pointeurs.
//!
//! Une tête est un numéro : faux ou déjà fermé, il ne désigne rien. Aucune panique ne sort d'ici ; la
//! tête qui a paniqué est lâchée. Un tampon rendu commence par sa longueur (`u32` petit-boutiste).
#![allow(unsafe_code)]
use crate::tete::Tete;
use crate::trame::{Recu, Secret, Sortie};
use std::collections::BTreeMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use zeroize::Zeroize;

type Une = Arc<Mutex<Etat>>;

/// Ce qui est gardé arrive en plusieurs fois, puis `demarrer`.
enum Etat {
    Attend(Vec<(String, Secret)>),
    Vit(Box<Tete>),
}

impl Default for Etat {
    fn default() -> Self {
        Self::Attend(Vec::new())
    }
}

static TETES: Mutex<(u64, BTreeMap<u64, Une>)> = Mutex::new((0, BTreeMap::new()));
#[cfg(not(test))]
static MUET: std::sync::Once = std::sync::Once::new();

/// Têtes ouvertes en même temps, au plus : une pour l'app, d'autres pour les essais.
const MAX: usize = 16;

fn prendre<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

fn oublier(tete: u64) -> Option<Une> {
    prendre(&TETES).1.remove(&tete)
}

/// Une tête neuve ; 0 : trop sont ouvertes.
#[unsafe(no_mangle)]
pub extern "C" fn shh_ouvrir() -> u64 {
    // Le message d'une panique pourrait citer un contenu : jamais écrit.
    #[cfg(not(test))]
    MUET.call_once(|| std::panic::set_hook(Box::new(|_| {})));
    let mut l = prendre(&TETES);
    if l.1.len() >= MAX {
        return 0;
    }
    l.0 += 1;
    let n = l.0;
    l.1.insert(n, Une::default());
    n
}

/// Un événement entre, les actions sortent (à rendre par [`shh_liberer`]). Nul : tête inconnue, message
/// refusé, ou tête lâchée après une panique.
///
/// # Safety
///
/// `octets` désigne `n` octets lisibles, que personne n'écrit pendant l'appel ; nul si `n` vaut 0.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn shh_traiter(tete: u64, octets: *const u8, n: usize) -> *mut u8 {
    if octets.is_null() || n > isize::MAX as usize {
        return std::ptr::null_mut();
    }
    // SAFETY : non nul, et l'appelant garantit `n` octets lisibles et stables ; `n` tient dans `isize`.
    let o = unsafe { std::slice::from_raw_parts(octets, n) };
    proteger(tete, |t| traiter(t, o))
}

/// Une panique dans `f` lâche la tête.
fn proteger(tete: u64, f: impl FnOnce(&mut Etat) -> Option<Secret>) -> *mut u8 {
    let Some(une) = prendre(&TETES).1.get(&tete).cloned() else {
        return std::ptr::null_mut();
    };
    match catch_unwind(AssertUnwindSafe(|| f(&mut prendre(&une)))) {
        Ok(r) => r.map_or(std::ptr::null_mut(), rendre),
        Err(_) => {
            oublier(tete);
            std::ptr::null_mut()
        }
    }
}

fn traiter(etat: &mut Etat, o: &[u8]) -> Option<Secret> {
    let mut r = Recu::lire(o)?;
    match etat {
        Etat::Vit(t) => t.traiter(r),
        Etat::Attend(l) if r.mot("e")? == "gardes" => {
            l.extend(r.gardes()?);
            Some(Sortie::default().en_octets())
        }
        Etat::Attend(l) => {
            let mut t = Box::new(Tete::demarrer(&mut r, std::mem::take(l))?);
            let o = t.suite();
            *etat = Etat::Vit(t);
            Some(o)
        }
    }
}

fn rendre(o: Secret) -> *mut u8 {
    let mut b = Vec::with_capacity(4 + o.len());
    b.extend_from_slice(&(o.len() as u32).to_le_bytes());
    b.extend_from_slice(&o);
    Box::into_raw(b.into_boxed_slice()).cast()
}

/// Efface et rend un tampon de [`shh_traiter`].
///
/// # Safety
///
/// `tampon` vient de [`shh_traiter`], n'a pas déjà été rendu et n'est plus lu ; nul : rien ne se passe.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn shh_liberer(tampon: *mut u8) {
    if tampon.is_null() {
        return;
    }
    // SAFETY : `rendre` a écrit la longueur au début d'une boîte de 4 octets et plus, sans alignement.
    let n = u32::from_le_bytes(unsafe { tampon.cast::<[u8; 4]>().read() }) as usize;
    let b = std::ptr::slice_from_raw_parts_mut(tampon, 4 + n);
    // SAFETY : même pointeur et même taille que la boîte abandonnée par `rendre`, rendue une seule fois.
    let mut b = unsafe { Box::from_raw(b) };
    b.zeroize();
}

/// Lâche une tête, ses clés effacées. Inconnue : rien ne se passe.
#[unsafe(no_mangle)]
pub extern "C" fn shh_fermer(tete: u64) {
    // La lâcher ne doit pas non plus laisser sortir une panique.
    let _ = catch_unwind(AssertUnwindSafe(|| drop(oublier(tete))));
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn message(v: &Value, morceaux: &[&[u8]]) -> Vec<u8> {
        let json = v.to_string();
        let l = [json.as_bytes()]
            .into_iter()
            .chain(morceaux.iter().copied());
        l.flat_map(|b| [&(b.len() as u32).to_le_bytes()[..], b].concat())
            .collect()
    }

    /// Actions rendues ; `None` : refusé.
    fn dire(tete: u64, o: &[u8]) -> Option<Vec<Value>> {
        // SAFETY : tranche valide ; le tampon rendu se lit avant d'être libéré, une fois.
        unsafe {
            let p = shh_traiter(tete, o.as_ptr(), o.len());
            if p.is_null() {
                return None;
            }
            let n = u32::from_le_bytes(p.cast::<[u8; 4]>().read()) as usize;
            let o = std::slice::from_raw_parts(p.add(4), n).to_vec();
            shh_liberer(p);
            let n = u32::from_le_bytes(o[..4].try_into().unwrap()) as usize;
            Some(serde_json::from_slice(&o[4..4 + n]).unwrap())
        }
    }

    fn demarrer() -> Vec<u8> {
        let v = json!({ "e": "demarrer", "t": 5, "hote": "localhost", "puce": 0 });
        message(&v, &[&[4; 65]])
    }

    #[test]
    fn un_telephone_neuf_montre_la_porte() {
        let n = shh_ouvrir();
        let l = dire(n, &demarrer()).unwrap();
        assert_eq!(
            (&l[0]["a"], &l[0]["chemin"]),
            (&json!("http"), &json!("/api/captcha"))
        );
        assert_eq!(l[1]["porte"], "bienvenue");
        let l = dire(n, &message(&json!({ "e": "ecrire", "n": 1, "t": 6 }), &[]));
        assert_eq!(l.unwrap()[0]["erreur"], "absent");
        shh_fermer(n);
        assert!(dire(n, &demarrer()).is_none());
    }

    #[test]
    fn rien_de_faux_ne_casse() {
        let n = shh_ouvrir();
        let bon = demarrer();
        for i in 0..bon.len() {
            assert!(dire(n, &bon[..i]).is_none(), "coupé à {i}");
        }
        assert!(dire(n, &bon).is_some());
        for v in [
            json!({}),
            json!({ "e": "http", "t": 9 }),
            json!({ "e": "ws", "t": 9, "c": 1, "o": 4 }),
            json!({ "e": "range", "t": 9, "n": 1, "ok": "oui" }),
            json!({ "e": 7, "t": 9 }),
        ] {
            assert!(dire(n, &message(&v, &[])).is_none(), "{v}");
        }
        for v in [
            json!({ "e": "range", "t": 9, "n": 777, "ok": true }),
            json!({ "e": "octets", "t": 9, "n": u64::MAX }),
            json!({ "e": "inconnu", "t": 9, "n": 3 }),
        ] {
            assert!(dire(n, &message(&v, &[])).is_some(), "{v}");
        }
        for faux in [0, u64::MAX] {
            assert!(dire(faux, &bon).is_none());
            shh_fermer(faux);
        }
        // SAFETY : nul est permis.
        unsafe {
            assert!(shh_traiter(n, std::ptr::null(), 9).is_null());
            shh_liberer(std::ptr::null_mut());
        }
        shh_fermer(n);
    }

    #[test]
    fn une_panique_lache_la_tete() {
        let n = shh_ouvrir();
        assert!(dire(n, &demarrer()).is_some());
        assert!(proteger(n, |_| panic!("essai")).is_null());
        assert!(dire(n, &message(&json!({ "e": "heure", "t": 9 }), &[])).is_none());
        shh_fermer(n);
    }
}
