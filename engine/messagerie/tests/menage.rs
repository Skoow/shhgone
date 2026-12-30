//! Ménage app fermée ([`shhdrop_messagerie::hors_ligne`]) : mémoire et temps, pour tenir dans une
//! extension d'iPhone (24 Mo, 30 s) ; et aucune horloge ni fuseau dans le moteur.
use serde_json::{Value, json};
use shhdrop_core::encoding::b64u;
use shhdrop_messagerie::Secret;
use shhdrop_messagerie::conversations::Cx;
use shhdrop_messagerie::discussions::{Action, Discussions, Evenement, Neuf, Rangement};
use shhdrop_messagerie::hors_ligne::{LOT, copies, fil, reprendre};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::time::Instant;
use zeroize::Zeroizing;

/// Mémoire prise par le fil d'exécution à cet instant, et au plus : les essais voisins ne comptent pas.
struct Compteur;
thread_local! {
    static PRISE: Cell<isize> = const { Cell::new(0) };
    static MAX: Cell<isize> = const { Cell::new(0) };
}

// SAFETY : tout est rendu tel quel par l'allocateur du système.
unsafe impl GlobalAlloc for Compteur {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        PRISE.set(PRISE.get() + l.size() as isize);
        MAX.set(MAX.get().max(PRISE.get()));
        unsafe { System.alloc(l) }
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        PRISE.set(PRISE.get() - l.size() as isize);
        unsafe { System.dealloc(p, l) }
    }
}

#[global_allocator]
static MEMOIRE: Compteur = Compteur;

/// Mémoire prise en plus, au plus, par `f`, et sa durée (ms).
fn mesurer<T>(f: impl FnOnce() -> T) -> (T, usize, f64) {
    let avant = PRISE.get();
    MAX.set(avant);
    let t = Instant::now();
    let r = f();
    let ms = t.elapsed().as_secs_f64() * 1000.0;
    (r, (MAX.get() - avant) as usize, ms)
}

const COMPTE: &str = "compte";
const H: u64 = 1_800_000_000_000;
const HEURE: u64 = 3_600_000;
const MIO: usize = 1 << 20;

fn ancre(t: u64) -> Vec<u8> {
    let v = json!({ "c": COMPTE, "demarrage": "1", "ecart": H - t, "t": t, "exacte": true });
    v.to_string().into_bytes()
}

/// Une discussion rangée par le moteur : sa tête, et `n` lignes de `taille` octets de texte.
fn discussion(n: u64, taille: usize) -> (Vec<u8>, Vec<(u64, Secret)>) {
    let cx = Cx {
        t: 0,
        maintenant: H,
        alea: 0,
    };
    let (mut d, _) = Discussions::ouvrir(&cx, None, COMPTE.to_owned(), Vec::new());
    let x = Zeroizing::new("é".repeat(taille / 2));
    let e = Evenement::Envoyer {
        demande: 1,
        ik: [1; 32],
        quoi: Neuf::Texte { x, cite: None },
        minuteur: 3,
    };
    let l = d.traiter(&cx, e).into_iter().find_map(|a| match a {
        Action::Ranger { lignes, .. } => Some(lignes),
        _ => None,
    });
    let mut l = l.expect("rangée").into_iter();
    let mut suivant = || -> Value {
        let r: Rangement = l.next().unwrap();
        serde_json::from_slice(&r.octets.unwrap()).unwrap()
    };
    let (mut ligne, mut tete) = (suivant(), suivant());
    tete["sortie"] = json!([]);
    tete["passes"] = (0..1000).map(|i| json!(format!("{i:032x}"))).collect();
    (ligne["etat"], ligne["vu"]) = (json!("recu"), json!(H));
    let lignes = (0..n).map(|i| {
        ligne["id"] = json!(format!("ff{i:030x}"));
        (i, Zeroizing::new(ligne.to_string().into_bytes()))
    });
    let lignes = lignes.collect();
    (tete.to_string().into_bytes(), lignes)
}

/// Rien d'échu : une petite ancre lue, aucun contenu, presque rien en mémoire.
#[test]
fn rien_a_faire_presque_gratuit() {
    let (a, demarrage) = (ancre(7), Some("1".to_owned()));
    let (h, memoire, ms) = mesurer(|| reprendre(&a, COMPTE, 7 + HEURE - 1, &demarrage).unwrap());
    let (h, garder) = h;
    assert!(garder.is_none() && h.maintenant() == H + HEURE - 1);
    let t = 7 + HEURE - 1;
    assert_eq!(h.revenir_a(None), None);
    assert_eq!(h.revenir_a(Some(H + HEURE)), Some(t + 1));
    assert_eq!(h.revenir_a(Some(H + 24 * HEURE)), Some(t + HEURE));
    println!("rien à faire : {memoire} octets, {ms:.3} ms");
    assert!(memoire < 4096);
}

/// Dix identités, vingt discussions chacune, mille messages échus par discussion ; puis des textes au plus
/// long permis. La mémoire dépend du lot, jamais du nombre de messages.
#[test]
fn beaucoup_de_messages_memoire_bornee() {
    let demarrage = Some("1".to_owned());
    let (h, _) = reprendre(&ancre(7), COMPTE, 7 + 2 * HEURE, &demarrage).unwrap();
    for (tours, n, taille) in [(200, 1000, 200), (1, 1000, 3000)] {
        let (tete, lignes) = discussion(n, taille);
        let (mut max, mut total, mut effacees) = (0, 0.0, 0);
        for _ in 0..tours {
            let mut tete = Zeroizing::new(tete.clone());
            for lot in lignes.chunks(LOT) {
                let (l, memoire, ms) = mesurer(|| fil(&h, COMPTE, Some(&tete), lot));
                (max, total) = (memoire.max(max), total + ms);
                for r in l {
                    match (r.cle, r.octets) {
                        (Some(_), o) => effacees += u64::from(o.is_none()),
                        (None, o) => tete = o.unwrap(),
                    }
                }
            }
        }
        let lot: usize = lignes[..LOT].iter().map(|l| l.1.len()).sum();
        let (max, lot) = (max as f64 / MIO as f64, lot as f64 / MIO as f64);
        println!("{effacees} lignes de {taille} o : {total:.0} ms, {max:.1} Mio, lot {lot:.1} Mio");
        assert_eq!(effacees, tours * n);
        assert!(max + lot < 16.0);
    }
}

/// Une conversation chargée : mille copies à renvoyer, la moitié échue.
#[test]
fn copies_d_une_conversation_memoire_bornee() {
    let vecteurs = include_str!("../../vectors/etat-messagerie-v1.json");
    let vecteurs: Value = serde_json::from_str(vecteurs).unwrap();
    let mut c = vecteurs["conversations"][0]["json"].clone();
    let copie = |i: u64| {
        let texte = Zeroizing::new("x".repeat(3600).into_bytes());
        json!({
            "id": format!("{i:032x}"), "trames": [], "depuis": H, "epoque": 3, "minuteur": 3,
            "echeance": if i.is_multiple_of(2) { H + HEURE } else { H + 9 * HEURE },
            "clair": b64u(&texte), "profil": false,
        })
    };
    c["c"] = json!(COMPTE);
    c["envois"] = json!([]);
    c["retenus"] = Value::Null;
    c["recents"] = (0..1000).map(copie).collect();
    let octets = c.to_string().into_bytes();
    let demarrage = Some("1".to_owned());
    let (h, _) = reprendre(&ancre(7), COMPTE, 7 + HEURE, &demarrage).unwrap();
    let ((purge, fin), memoire, ms) = mesurer(|| copies(&h, COMPTE, &octets).unwrap());
    let mio = |n: usize| n as f64 / MIO as f64;
    println!(
        "copies : {ms:.0} ms, {:.1} Mio pour {:.1} Mio",
        mio(memoire),
        mio(octets.len())
    );
    assert_eq!(fin, Some(H + 9 * HEURE));
    let purge: Value = serde_json::from_slice(&purge).unwrap();
    assert_eq!(purge["recents"].as_array().unwrap().len(), 500);
    assert!(mio(memoire + octets.len()) < 24.0);
}

/// Le moteur ne lit aucune horloge et ne connaît aucun fuseau : changer l'heure ou le pays du
/// téléphone ne peut rien y changer.
#[test]
fn aucune_horloge_ni_fuseau_dans_le_moteur() {
    let racine = concat!(env!("CARGO_MANIFEST_DIR"), "/..");
    let interdits = [
        "SystemTime",
        "Instant",
        "std::time",
        "chrono",
        "jiff",
        "Local::",
        "clock_gettime",
        "gettimeofday",
        "localtime",
        "UtcOffset",
        "fuseau",
        "Date.now",
        "Date::now",
    ];
    let mut lus = 0;
    for crate_ in ["core", "salon", "messagerie"] {
        let mut dossiers = vec![std::path::PathBuf::from(format!("{racine}/{crate_}/src"))];
        while let Some(d) = dossiers.pop() {
            for f in std::fs::read_dir(d).unwrap().map(|f| f.unwrap().path()) {
                if f.is_dir() {
                    dossiers.push(f);
                    continue;
                }
                let source = std::fs::read_to_string(&f).unwrap();
                for mot in interdits {
                    assert!(!source.contains(mot), "{mot} dans {}", f.display());
                }
                lus += 1;
            }
        }
    }
    assert!(lus > 30);
}
