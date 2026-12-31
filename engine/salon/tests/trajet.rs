// Trajet des proches sur 72 h (décisions du 24 décembre 2026, §9 bis). Vecteurs communs :
// engine/vectors/trajet-v1.json, PRODUIT PAR CE MOTEUR, à rejouer par les apps.
//
// Régénérer (après un changement voulu, relu) :
//   SHH_GEN_TRAJET=1 cargo test -p shhdrop-salon --test trajet
// Sans la variable, `vecteurs_trajet` échoue si le fichier n'est plus exactement celui que produit
// le moteur. Les autres tests vérifient les mêmes cas par des valeurs écrites à la main et par une
// formule à part (haversine, avec le sinus et le cosinus de la bibliothèque standard).
//
// Banc (72 h à un point toutes les 10 s), en mode optimisé :
//   CARGO_PROFILE_TEST_OPT_LEVEL=3 cargo test -p shhdrop-salon --test trajet -- --ignored --nocapture
use serde_json::{Map, Value, json};
use shhdrop_core::encoding::b64u;
use shhdrop_salon::trajet::{
    AVANCE_MAX_S, BATTERIE_FIN, Batterie, CAP_ECART_DEG, CAP_TENU_S, Curseur, DUREE_ARRET_S,
    DUREE_S, ENVOI_S, Endroit, Etape, Etat, Fenetre, INTERVALLE_S, LOT_MAX, MODE_MIN_S, Mode,
    PAS_M, POINTS_MAX, PRECISION_MAX, Periode, Position, RAYON_ARRET_M, RAYON_ENDROIT_M, REPOS_S,
    Relecture, Reseau, SILENCE_S, SORTE_PARTAGE_DEBUT, SORTE_PARTAGE_FIN, SORTE_POSITION,
    SORTE_REGARD, SORTIE_ENDROIT_M, SorteEtape, Suivi, TAILLE_POSITION, TOLERANCE_M, TROU_S,
    Trajet, a_envoyer, a_noter, cap_tenu, distance_m, ecart_envoi, ecrire_lot, fenetre, lire_lot,
    sur_place,
};
use shhdrop_salon::{Error, Message, decoder};

const FILE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../vectors/trajet-v1.json");
/// 25 décembre 2026, 13 h 33 min 20 s UTC.
const T0: u32 = 1_798_205_600;
const INVALIDE: &str = "trajet_invalide";

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).expect("hex"))
        .collect()
}

fn pos(t: u32, lat: i32, lon: i32, precision: u8, mode: Mode) -> Position {
    Position {
        t,
        lat,
        lon,
        precision,
        mode,
        etat: Etat::default(),
    }
}

fn batterie(pct: u8, charge: bool) -> Option<Batterie> {
    Some(Batterie { pct, charge })
}

fn avec(p: Position, etat: Etat) -> Position {
    Position { etat, ..p }
}

fn sur(p: Position, reseau: Reseau) -> Position {
    avec(p, Etat { reseau, ..p.etat })
}

fn a_plat(e: &Etat) -> [u8; 7] {
    let b = e.batterie.map_or(255, |b| b.pct + 128 * u8::from(b.charge));
    let v = e.vitesse_kmh.unwrap_or(u16::MAX).to_be_bytes();
    let a = e.altitude_m.unwrap_or(i16::MIN).to_be_bytes();
    let c = e.cap_deg.map_or(255, |c| (c / 2) as u8);
    [b, e.reseau as u8, v[0], v[1], a[0], a[1], c]
}

/// Point simple : 8 m de précision, à pied.
fn pt(t: u32, lat: i32, lon: i32) -> Position {
    pos(t, lat, lon, 8, Mode::Pied)
}

fn trajet(points: &[Position]) -> Trajet {
    Trajet::lire(&[&[1u8][..], &ecrire_lot_libre(points)].concat()).expect("trajet")
}

/// Octets des points, sans l'octet de version et sans contrôle (pour écrire des cas refusés).
fn ecrire_lot_libre(points: &[Position]) -> Vec<u8> {
    points
        .iter()
        .flat_map(|p| {
            [
                &p.t.to_be_bytes()[..],
                &p.lat.to_be_bytes(),
                &p.lon.to_be_bytes(),
                &[p.precision, p.mode as u8],
                &a_plat(&p.etat),
            ]
            .concat()
        })
        .collect()
}

fn tout(points: &[Position]) -> Relecture {
    trajet(points).relecture(Fenetre {
        debut: 0,
        fin: u64::MAX,
    })
}

// ------------------------------------------------------------------------- scénario

struct Marche(Vec<Position>);

impl Marche {
    fn pas(&mut self, dt: u32, dlat: i32, dlon: i32, mode: Mode) {
        let d = *self.0.last().unwrap();
        self.0
            .push(pos(d.t + dt, d.lat + dlat, d.lon + dlon, 8, mode));
    }
}

/// Une journée : 5 min à pied vers le nord (bruit de 2 m d'un côté à l'autre), 6 min d'arrêt,
/// 4 min de tram vers l'est (20 s de mode « inconnu » au milieu), 20 min sans point, 5 min de
/// vélo avec un virage, puis 10 min d'arrêt.
fn journee() -> Vec<Position> {
    let mut m = Marche(vec![pt(T0, 485_800_000, 77_500_000)]);
    for i in 0..25 {
        m.pas(12, 1400, if i % 2 == 0 { 300 } else { -300 }, Mode::Pied);
    }
    m.pas(300, 50, 30, Mode::Pied);
    m.pas(60, 100, -40, Mode::Pied);
    for i in 0..24 {
        let mode = if i == 10 || i == 11 {
            Mode::Inconnu
        } else {
            Mode::Rail
        };
        m.pas(10, 0, 16_300, mode);
    }
    m.pas(1200, -200_000, 300_000, Mode::Velo);
    for _ in 0..18 {
        m.pas(10, -3200, -3400, Mode::Velo);
    }
    for _ in 0..12 {
        m.pas(10, 0, -6800, Mode::Velo);
    }
    m.pas(300, 20, 10, Mode::Velo);
    m.pas(300, -10, 20, Mode::Inconnu);
    m.0
}

// ------------------------------------------------------------------------- formule à part

/// Haversine, même rayon.
fn haversine(a: &Position, b: &Position) -> f64 {
    let rad = |x: i32| (f64::from(x) / 1e7).to_radians();
    let (la, lb) = (rad(a.lat), rad(b.lat));
    let h = ((lb - la) / 2.0).sin().powi(2)
        + la.cos() * lb.cos() * ((rad(b.lon) - rad(a.lon)) / 2.0).sin().powi(2);
    2.0 * 6_371_008.8 * h.sqrt().asin()
}

#[test]
fn distance_proche_de_haversine() {
    let cas = [
        (pt(0, 0, 0), pt(0, 0, 10_000_000)),
        (
            pt(0, 485_800_000, 77_500_000),
            pt(0, 485_900_000, 77_650_000),
        ),
        (
            pt(0, -338_600_000, 1_512_000_000),
            pt(0, -338_700_000, 1_512_300_000),
        ),
        (
            pt(0, 699_000_000, 189_000_000),
            pt(0, 699_200_000, 189_900_000),
        ),
        (
            pt(0, 100_000, 1_799_990_000),
            pt(0, -100_000, -1_799_990_000),
        ),
        (pt(0, 899_990_000, 0), pt(0, 899_990_000, 10_000_000)),
        (
            pt(0, 485_800_000, 77_500_000),
            pt(0, 485_800_000, 77_500_000),
        ),
    ];
    for (a, b) in cas {
        let (d, h) = (distance_m(&a, &b), haversine(&a, &b));
        assert!((d - h).abs() <= h * 1e-3 + 1e-6, "{a:?} {b:?} : {d} / {h}");
        assert_eq!(d, distance_m(&b, &a));
    }
    // Un degré de latitude : 111 195 m.
    let d = distance_m(&pt(0, 0, 0), &pt(0, 10_000_000, 0));
    assert_eq!(d.round(), 111_195.0);
}

// ------------------------------------------------------------------------- format

#[test]
fn suite_ecrite_a_la_main() {
    let p = [
        pos(T0, 485_800_000, 77_500_000, 8, Mode::Pied),
        avec(
            pos(T0 + 10, -900_000_000, -1_800_000_000, 255, Mode::Rail),
            Etat {
                batterie: batterie(38, true),
                reseau: Reseau::G4,
                vitesse_kmh: Some(300),
                altitude_m: Some(-3),
                cap_deg: Some(270),
            },
        ),
    ];
    let octets = ecrire_lot(&p).unwrap();
    assert_eq!(
        hex(&octets),
        concat!(
            "01",
            "6b2e70a01cf4b840049e8e600801",
            "ff00ffff8000ff",
            "6b2e70aaca5b170094b62e00ff05",
            "a604012cfffd87"
        )
    );
    assert_eq!(octets.len(), 1 + 2 * TAILLE_POSITION);
    assert_eq!(lire_lot(&octets).unwrap(), p);
    assert_eq!(trajet(&p).ecrire()[..], octets[..]);
}

#[test]
fn lectures_refusees() {
    let bon = ecrire_lot(&[pt(T0, 1, 2), pt(T0 + 10, 3, 4)])
        .unwrap()
        .to_vec();
    let change = |i: usize, o: u8| {
        let mut v = bon.clone();
        v[i] = o;
        v
    };
    let refus: Vec<Vec<u8>> = vec![
        vec![],
        vec![1],
        bon[1..].to_vec(),
        bon[..bon.len() - 1].to_vec(),
        change(0, 0),
        change(0, 2),
        change(14, 7),
        // batterie à 101 %, réseau inconnu du format, cap de 360°
        change(15, 101),
        change(15, 128 + 101),
        change(16, 6),
        change(21, 180),
        change(21, 254),
        // 90,0000001° et −180,0000001°
        [&[1][..], &ecrire_lot_libre(&[pt(T0, 900_000_001, 0)])].concat(),
        [&[1][..], &ecrire_lot_libre(&[pt(T0, 0, -1_800_000_001)])].concat(),
        [
            &[1][..],
            &ecrire_lot_libre(&[pt(T0, 0, 0), pt(T0 + 9, 0, 0)]),
        ]
        .concat(),
        [&[1][..], &ecrire_lot_libre(&[pt(T0, 0, 0), pt(T0, 0, 0)])].concat(),
        [
            &[1][..],
            &ecrire_lot_libre(&[pt(T0 + 10, 0, 0), pt(T0, 0, 0)]),
        ]
        .concat(),
    ];
    for r in &refus {
        assert_eq!(
            lire_lot(r).unwrap_err(),
            Error::TrajetInvalide,
            "{}",
            hex(r)
        );
    }
    // Un trajet peut être vide, pas un lot ; ni l'un ni l'autre ne dépasse sa borne.
    assert!(Trajet::lire(&[1]).unwrap().points().is_empty());
    let suite =
        |n: usize| -> Vec<Position> { (0..n).map(|i| pt(T0 + 10 * i as u32, 0, 0)).collect() };
    let brut = |n: usize| [&[1][..], &ecrire_lot_libre(&suite(n))].concat();
    assert_eq!(lire_lot(&brut(LOT_MAX)).unwrap().len(), LOT_MAX);
    assert!(lire_lot(&brut(LOT_MAX + 1)).is_err());
    assert!(ecrire_lot(&suite(LOT_MAX + 1)).is_err());
    assert!(ecrire_lot(&[]).is_err());
    assert_eq!(
        Trajet::lire(&brut(POINTS_MAX)).unwrap().points().len(),
        POINTS_MAX
    );
    assert!(Trajet::lire(&brut(POINTS_MAX + 1)).is_err());
}

/// Le lot le plus long tient dans un message (`JSON_MAX` = 3 900 octets), et un moteur qui ne
/// connaît pas ces sortes les ignore sans erreur.
#[test]
fn sortes_nouvelles_ignorees_par_un_ancien_moteur() {
    let lot: Vec<Position> = (0..LOT_MAX as u32)
        .map(|i| pt(T0 + 10 * i, 485_800_000, 77_500_000))
        .collect();
    let json = message_position(&lot);
    assert!(json.len() <= shhdrop_salon::JSON_MAX, "{}", json.len());
    for (sorte, json) in [
        (SORTE_POSITION, json),
        (SORTE_PARTAGE_DEBUT, message_sans_champ(SORTE_PARTAGE_DEBUT)),
        (SORTE_PARTAGE_FIN, message_sans_champ(SORTE_PARTAGE_FIN)),
        (SORTE_REGARD, message_sans_champ(SORTE_REGARD)),
    ] {
        let e = decoder(json.as_bytes()).unwrap();
        assert_eq!(
            e.message,
            Message::Inconnu {
                sorte: sorte.into(),
                x: None
            }
        );
    }
}

fn message_position(lot: &[Position]) -> String {
    format!(
        "{{\"v\":3,\"id\":\"{}\",\"t\":{},\"e\":0,\"k\":\"{SORTE_POSITION}\",\"p\":\"{}\"}}",
        b64u(&[7; 16]),
        u64::from(lot[lot.len() - 1].t) * 1000,
        b64u(&ecrire_lot(lot).unwrap())
    )
}

fn message_sans_champ(sorte: &str) -> String {
    format!(
        "{{\"v\":3,\"id\":\"{}\",\"t\":{},\"e\":0,\"k\":\"{sorte}\"}}",
        b64u(&[7; 16]),
        u64::from(T0) * 1000
    )
}

// ------------------------------------------------------------------------- ajout et purge

#[test]
fn purge_a_72_h_pile() {
    let m = u64::from(T0);
    let vieux = T0 - DUREE_S as u32;
    let mut t = trajet(&[pt(vieux - 10, 1, 1), pt(vieux, 2, 2), pt(vieux + 10, 3, 3)]);
    t.purger(m - 1);
    assert_eq!(t.points().len(), 2, "71 h 59 min 59 s : gardé");
    t.purger(m);
    assert_eq!(t.points(), [pt(vieux + 10, 3, 3)], "72 h pile : effacé");
    t.purger(m + 9);
    assert_eq!(t.points().len(), 1);
    t.purger(m + 10);
    assert!(t.points().is_empty());
    // Un lot en retard : ses points de 72 h ou plus ne sont pas gardés, sans erreur.
    let mut t = Trajet::new();
    let n = t
        .ajouter(&[pt(vieux, 1, 1), pt(vieux + 10, 2, 2)], m)
        .unwrap();
    assert_eq!((n, t.points()), (1, &[pt(vieux + 10, 2, 2)][..]));
}

#[test]
fn ajouts_refuses_sans_rien_changer() {
    let m = u64::from(T0);
    let base = [pt(T0 - 100, 1, 1), pt(T0 - 50, 2, 2)];
    let trop: Vec<Position> = (0..=LOT_MAX as u32)
        .map(|i| pt(T0 - 4000 + 10 * i, 0, 0))
        .collect();
    let mut t = Trajet::new();
    assert_eq!(t.ajouter(&trop, m).unwrap_err(), Error::TrajetInvalide);
    assert_eq!(t.ajouter(&trop[1..], m).unwrap(), LOT_MAX);
    let refus: Vec<Vec<Position>> = vec![
        vec![],
        vec![pt(T0 - 50, 3, 3)],
        vec![pt(T0 - 41, 3, 3)],
        vec![pt(T0 - 60, 3, 3)],
        vec![pt(T0 - 40, 3, 3), pt(T0 - 31, 4, 4)],
        vec![pt(T0 + AVANCE_MAX_S as u32 + 1, 3, 3)],
        vec![pt(T0, 900_000_001, 0)],
        vec![pt(T0, -900_000_001, 0)],
        vec![pt(T0, 0, 1_800_000_001)],
        vec![pt(T0, i32::MIN, 0)],
    ];
    for lot in &refus {
        let mut t = trajet(&base);
        assert_eq!(
            t.ajouter(lot, m).unwrap_err(),
            Error::TrajetInvalide,
            "{lot:?}"
        );
        assert_eq!(t.points(), base);
    }
    let mut t = trajet(&base);
    let bon = [
        pt(T0 - 40, 3, 3),
        pos(T0 - 30, 4, 4, PRECISION_MAX, Mode::Velo),
        pos(T0 - 20, 5, 5, PRECISION_MAX + 1, Mode::Velo),
        pt(T0 + AVANCE_MAX_S as u32, 900_000_000, -1_800_000_000),
    ];
    assert_eq!(
        t.ajouter(&bon, m).unwrap(),
        3,
        "le point imprécis est écarté"
    );
    assert_eq!(t.points().len(), 5);
    assert_eq!(t.points()[3].mode, Mode::Velo);
}

/// 72 h à un point toutes les 10 s, reçus par lots : jamais plus de `POINTS_MAX`, et ce que le
/// téléphone garde se relit.
#[test]
fn trajet_plein() {
    let mut t = Trajet::new();
    let lots: Vec<Position> = (0..2 * POINTS_MAX as u32)
        .map(|i| pt(T0 + 10 * i, (i % 1000) as i32, 0))
        .collect();
    for lot in lots.chunks(LOT_MAX) {
        let m = u64::from(lot[lot.len() - 1].t) - AVANCE_MAX_S;
        assert_eq!(t.ajouter(lot, m).unwrap(), lot.len());
        assert!(t.points().len() <= POINTS_MAX);
    }
    assert_eq!(t.points().len(), POINTS_MAX);
    assert_eq!(Trajet::lire(&t.ecrire()).unwrap().points(), t.points());
}

// ------------------------------------------------------------------------- collecte

#[test]
fn collecte() {
    let d = pt(T0, 485_800_000, 77_500_000);
    let a = |dt: u32, dlat: i32, precision: u8, mode: Mode| {
        a_noter(
            Some(&d),
            &pos(T0 + dt, d.lat + dlat, d.lon, precision, mode),
        )
    };
    assert!(a_noter(None, &d));
    assert!(!a_noter(
        None,
        &pos(T0, 0, 0, PRECISION_MAX + 1, Mode::Pied)
    ));
    // 1 350 unités de latitude : 15,01 m ; 1 340 : 14,90 m.
    assert!(a(10, 1350, 8, Mode::Pied));
    assert!(!a(10, 1340, 8, Mode::Pied));
    assert!(!a(9, 5000, 8, Mode::Pied), "moins de 10 s");
    assert!(a(10, 0, 8, Mode::Velo), "changement de mode");
    assert!(!a(299, 0, 8, Mode::Pied));
    assert!(a(300, 0, 8, Mode::Pied), "point de repos");
    assert!(!a(300, 0, 101, Mode::Pied));
    assert!(!a_noter(Some(&pt(T0 + 500, 0, 0)), &d), "heure qui recule");
    // Réseau perdu ou revenu, batterie presque vide : l'instant est noté, sans attendre 15 m.
    let e = |dt: u32, reseau, pct| {
        let b = Etat {
            batterie: batterie(pct, false),
            reseau,
            ..Etat::default()
        };
        avec(pt(T0 + dt, d.lat, d.lon), b)
    };
    let (avant, note) = (e(0, Reseau::G4, 6), |p: &Position, q| a_noter(Some(p), &q));
    assert!(note(&avant, e(10, Reseau::Aucun, 6)));
    assert!(!note(&avant, e(9, Reseau::Aucun, 6)));
    assert!(note(&e(0, Reseau::Aucun, 6), e(10, Reseau::Wifi, 6)));
    assert!(!note(&avant, e(10, Reseau::G5, 6)), "4G vers 5G");
    assert!(note(&avant, e(10, Reseau::G4, 5)));
    assert!(
        !note(&e(0, Reseau::G4, 5), e(10, Reseau::G4, 4)),
        "une fois"
    );
}

// ------------------------------------------------------------------------- fenêtres

#[test]
fn fenetres() {
    // T0 : 13 h 33 min 20 s UTC. À Paris (UTC + 1 h) : 14 h 33 min 20 s.
    let m = u64::from(T0);
    let minuit_paris = m - 14 * 3600 - 33 * 60 - 20;
    let f = |p, d| fenetre(p, m, d).unwrap();
    assert_eq!(
        f(Periode::Aujourdhui, 3600),
        Fenetre {
            debut: minuit_paris,
            fin: m + AVANCE_MAX_S
        }
    );
    assert_eq!(
        f(Periode::ApresMidi, 3600),
        Fenetre {
            debut: minuit_paris + 12 * 3600,
            fin: m + AVANCE_MAX_S
        }
    );
    assert_eq!(
        f(Periode::H72, 3600),
        Fenetre {
            debut: m - DUREE_S + 1,
            fin: m + AVANCE_MAX_S
        }
    );
    // À New York (UTC − 5 h) il est 8 h 33 : l'après-midi n'a pas commencé.
    let ny = f(Periode::ApresMidi, -5 * 3600);
    assert!(ny.debut > ny.fin);
    // À Tokyo (UTC + 9 h) il est 22 h 33 : l'après-midi est fini depuis 18 h.
    let tokyo = f(Periode::ApresMidi, 9 * 3600);
    assert_eq!(tokyo.fin - tokyo.debut, 6 * 3600 - 1);
    assert_eq!(tokyo.fin, m - 4 * 3600 - 33 * 60 - 20 - 1);
    assert!(fenetre(Periode::H72, m, 18 * 3600).is_ok());
    assert!(fenetre(Periode::H72, m, 18 * 3600 + 1).is_err());
    assert!(fenetre(Periode::H72, m, i32::MIN).is_err());
    assert!(fenetre(Periode::H72, 1 << 32, 0).is_err());
    assert_eq!(f(Periode::H72, 0).debut, m - DUREE_S + 1);
    assert_eq!(fenetre(Periode::Aujourdhui, 10, -3600).unwrap().debut, 0);
    assert_eq!(fenetre(Periode::ApresMidi, 10, -3600).unwrap().fin, 0);
    // La fenêtre de 72 h ne montre rien de ce que la purge efface.
    let t = trajet(&[
        pt(T0 - DUREE_S as u32, 1, 1),
        pt(T0 - DUREE_S as u32 + 10, 2, 2),
    ]);
    assert_eq!(t.dans(f(Periode::H72, 0)).len(), 1);
    assert!(t.dans(ny).is_empty());
}

// ------------------------------------------------------------------------- relecture

#[test]
fn journee_etapes_et_arrets() {
    let p = journee();
    let r = tout(&p);
    let sortes: Vec<SorteEtape> = r.etapes().iter().map(|e| e.sorte).collect();
    assert_eq!(
        sortes,
        [
            SorteEtape::Deplacement(Mode::Pied),
            SorteEtape::Arret,
            SorteEtape::Deplacement(Mode::Rail),
            SorteEtape::SansDonnees,
            SorteEtape::Deplacement(Mode::Velo),
            SorteEtape::Arret,
        ]
    );
    let e = r.etapes();
    let heures = |e: &Etape| (r.points()[e.debut].t - T0, r.points()[e.fin].t - T0);
    // L'arrêt commence dès qu'on entre dans son rayon de 40 m : 24 s avant le dernier pas.
    assert_eq!(heures(&e[0]), (0, 276));
    assert_eq!(heures(&e[1]), (276, 660));
    assert_eq!(heures(&e[2]), (660, 900));
    assert_eq!(heures(&e[3]), (900, 2100));
    assert_eq!(heures(&e[4]), (2100, 2400));
    assert_eq!(heures(&e[5]), (2400, 3000));
    // Le bruit de 2 m de la marche et la ligne droite du tram sont retirés ; le virage du vélo reste.
    assert_eq!((e[0].fin - e[0].debut, e[2].fin - e[2].debut), (1, 1));
    assert_eq!(e[4].fin - e[4].debut, 2);
    assert_eq!(r.points()[e[4].debut + 1].t - T0, 2280, "le virage");
    assert_eq!(r.points().len(), 8);
    // 23 pas de 1 400 unités au nord ; 24 pas de 16 300 unités à l'est.
    assert_eq!(e[0].distance_m, 358);
    assert_eq!(e[2].distance_m, 2878);
    assert_eq!((e[1].distance_m, e[3].distance_m), (0, 0));
    let velo: f64 = r.points()[e[4].debut..=e[4].fin]
        .windows(2)
        .map(|w| haversine(&w[0], &w[1]))
        .sum();
    assert_eq!(e[4].distance_m, 1384);
    assert!((velo - 1384.0).abs() < 1.0, "{velo}");
    assert_eq!(r.depart(), Some(&p[0]));
    assert_eq!(r.arrivee(), p.last());
    for etape in e.windows(2) {
        assert_eq!(etape[0].fin, etape[1].debut);
    }
}

#[test]
fn journee_curseur() {
    let p = journee();
    let r = tout(&p);
    let c = |dt: u32| r.a_l_instant(u64::from(T0 + dt));
    assert_eq!(r.a_l_instant(u64::from(T0) - 1), None);
    assert_eq!(c(3001), None);
    let depart = c(0).unwrap();
    assert_eq!(
        (depart.lat, depart.lon, depart.point),
        (p[0].lat, p[0].lon, 0)
    );
    // À mi-chemin de la marche (138 s sur 276) : la moitié de 23 pas de 1 400 unités.
    let mi = c(138).unwrap();
    assert_eq!(mi.lat, p[0].lat + 23 * 1400 / 2);
    assert_eq!(
        (mi.sorte, mi.etape, mi.point),
        (SorteEtape::Deplacement(Mode::Pied), 0, 0)
    );
    assert_eq!(c(400).unwrap().sorte, SorteEtape::Arret);
    // Tram : 16 300 unités de longitude toutes les 10 s, même pendant le flottement du mode.
    let tram = c(775).unwrap();
    assert_eq!(tram.sorte, SorteEtape::Deplacement(Mode::Rail));
    assert_eq!(
        (tram.lat, tram.lon),
        (p[27].lat, p[27].lon + 16_300 * 115 / 10)
    );
    // Sans données : le marqueur attend sur le dernier point connu, puis saute au suivant.
    let trou = c(1500).unwrap();
    assert_eq!(trou.sorte, SorteEtape::SansDonnees);
    assert_eq!((trou.lat, trou.lon), (p[51].lat, p[51].lon));
    assert_eq!(
        (c(2099).unwrap().lat, c(2100).unwrap().lat),
        (p[51].lat, p[52].lat)
    );
    // À l'instant d'un point partagé par deux étapes, le marqueur est déjà dans la suivante.
    assert_eq!((c(2099).unwrap().etape, c(2100).unwrap().etape), (3, 4));
    let fin = c(3000).unwrap();
    assert_eq!(
        (fin.lat, fin.lon, fin.etape, fin.point),
        (p[84].lat, p[84].lon, 5, 7)
    );
    // Le marqueur n'avance jamais à reculons dans les points.
    let mut avant = 0;
    for dt in 0..=3000 {
        let k = c(dt).unwrap();
        assert!(k.point >= avant && k.etape < 6);
        avant = k.point;
    }
}

#[test]
fn suivi() {
    let p = journee();
    let fin = u64::from(p[84].t);
    let r = tout(&p);
    // Immobile, le téléphone n'envoie rien : le silence ne change rien, `vu` dit son âge.
    let arrive = Some(Suivi::Arrive {
        depuis: T0 + 2400,
        vu: p[84].t,
    });
    assert_eq!(r.suivi(fin), arrive);
    assert_eq!(r.suivi(fin + 86_400), arrive);
    // Pendant le tram : deux envois manqués avant de dire « sans nouvelles ».
    let r = tout(&p[..40]);
    let dernier = u64::from(p[39].t);
    let muet = |batterie_vide| {
        Some(Suivi::SansNouvelles {
            depuis: p[39].t,
            batterie_vide,
        })
    };
    assert_eq!(r.suivi(dernier + SILENCE_S), Some(Suivi::EnRoute));
    assert_eq!(r.suivi(dernier + SILENCE_S + 1), muet(false));
    // Batterie presque vide au dernier signe : c'est la raison, dite dès le premier envoi manqué,
    // même à l'arrêt. En charge, non.
    let fini = |q: &[Position], pct, charge| {
        let mut q = q.to_vec();
        q.last_mut().unwrap().etat.batterie = batterie(pct, charge);
        tout(&q)
    };
    assert_eq!(
        fini(&p[..40], 5, false).suivi(dernier + TROU_S),
        Some(Suivi::EnRoute)
    );
    assert_eq!(
        fini(&p[..40], 5, false).suivi(dernier + TROU_S + 1),
        muet(true)
    );
    assert_eq!(
        fini(&p[..40], 5, true).suivi(dernier + TROU_S + 1),
        Some(Suivi::EnRoute)
    );
    assert_eq!(
        fini(&p[..40], 6, false).suivi(dernier + SILENCE_S + 1),
        muet(false)
    );
    assert_eq!(
        fini(&p, 3, false).suivi(fin + TROU_S + 1),
        Some(Suivi::SansNouvelles {
            depuis: p[84].t,
            batterie_vide: true
        })
    );
    assert_eq!(tout(&p[..1]).suivi(u64::from(T0)), Some(Suivi::EnRoute));
    assert_eq!(tout(&p[..1]).a_l_instant(u64::from(T0)), None);
    assert!(tout(&p[..1]).etapes().is_empty());
    assert_eq!(tout(&[]).suivi(0), None);
    assert_eq!(tout(&[]).depart(), None);
}

#[test]
fn seuils_d_arret() {
    let ici = |t: u32, dlat: i32| pt(T0 + t, 485_800_000 + dlat, 77_500_000);
    let arret = |p: &[Position]| {
        tout(p)
            .etapes()
            .iter()
            .any(|e| e.sorte == SorteEtape::Arret)
    };
    // 3 min pile au même endroit : arrêt ; 2 min 59 s : non.
    assert!(arret(&[ici(0, 0), ici(180, 0)]));
    assert!(!arret(&[ici(0, 0), ici(179, 0)]));
    // 3 590 unités de latitude : 39,9 m (dans le rayon) ; 3 610 : 40,1 m (dehors).
    assert!(arret(&[ici(0, 0), ici(180, 3590)]));
    assert!(!arret(&[ici(0, 0), ici(180, 3610)]));
    // Un feu rouge de 2 min sur un trajet en voiture n'est pas un arrêt.
    let mut m = Marche(vec![pos(T0, 485_800_000, 77_500_000, 8, Mode::Voiture)]);
    for i in 0..30 {
        let (dt, d) = if i == 15 { (120, 100) } else { (10, 12_000) };
        m.pas(dt, d, 0, Mode::Voiture);
    }
    let r = tout(&m.0);
    assert_eq!(r.etapes().len(), 1);
    assert_eq!(r.etapes()[0].sorte, SorteEtape::Deplacement(Mode::Voiture));
    // 15 min pile entre deux points : encore un déplacement ; une seconde de plus : sans données.
    let trou = |dt: u32| tout(&[ici(0, 0), ici(dt, 90_000)]).etapes()[0].sorte;
    assert_eq!(trou(900), SorteEtape::Deplacement(Mode::Pied));
    assert_eq!(trou(901), SorteEtape::SansDonnees);
    // Un arrêt ne traverse pas un trou.
    assert!(!arret(&[ici(0, 0), ici(901, 0)]));
}

/// Immobile, le téléphone dort : au départ, il note qu'il n'a pas bougé jusque-là.
#[test]
fn immobile_sans_un_point() {
    let ici = |t: u32, dlat: i32, mode| pos(T0 + t, 485_800_000 + dlat, 77_500_000, 8, mode);
    let s = |p: &[Position]| tout(p).etapes().iter().map(|e| e.sorte).collect::<Vec<_>>();
    let nuit = [
        ici(0, 0, Mode::Pied),
        ici(28_800, 100, Mode::Immobile),
        ici(28_860, 9_000, Mode::Pied),
        ici(28_920, 18_000, Mode::Pied),
    ];
    assert_eq!(
        s(&nuit),
        [SorteEtape::Arret, SorteEtape::Deplacement(Mode::Pied)]
    );
    // Sans ce point, ou s'il est ailleurs : on ne sait pas.
    assert_eq!(s(&[nuit[0], nuit[2]])[0], SorteEtape::SansDonnees);
    assert_eq!(
        s(&[nuit[0], ici(28_800, 90_000, Mode::Immobile)]),
        [SorteEtape::SansDonnees]
    );
    // Un feu rouge de 90 s n'est ni un arrêt ni un mode : l'étape continue, au début aussi.
    let v = Mode::Voiture;
    let feu = [
        ici(0, 0, v),
        ici(60, 90_000, v),
        ici(150, 90_010, Mode::Immobile),
        ici(210, 180_000, v),
    ];
    assert_eq!(s(&feu), [SorteEtape::Deplacement(v)]);
    assert_eq!(s(&feu[1..]), [SorteEtape::Deplacement(v)]);
    assert_eq!(s(&feu[1..3]), [SorteEtape::Deplacement(Mode::Inconnu)]);
}

/// Le chemin fait sans réseau : du premier point sans réseau au premier qui en a.
#[test]
fn coupures_de_reseau() {
    let p = |i: u32, r| sur(pt(T0 + 10 * i, 5000 * i as i32, 0), r);
    let (non, oui) = (Reseau::Aucun, Reseau::G4);
    let suite = [
        p(0, oui),
        p(1, non),
        p(2, non),
        p(3, oui),
        p(4, Reseau::Inconnu),
        p(5, non),
    ];
    assert_eq!(
        tout(&suite).coupures(),
        [(T0 + 10, T0 + 30), (T0 + 50, T0 + 50)],
        "la dernière dure encore"
    );
    assert!(tout(&suite[3..5]).coupures().is_empty());
    assert!(tout(&[]).coupures().is_empty());
}

#[test]
fn dernier_point_a_une_heure() {
    let t = trajet(&[pt(T0, 1, 1), pt(T0 + 60, 2, 2)]);
    let a = |dt: i64| t.a_l_heure((i64::from(T0) + dt) as u64).map(|p| p.lat);
    assert_eq!(
        (a(-1), a(0), a(59), a(60), a(9999)),
        (None, Some(1), Some(1), Some(2), Some(2))
    );
}

#[test]
fn envois() {
    let m = Mode::Voiture;
    let p = |dt: u32, mode| pos(T0 + dt, 4500 * dt as i32, 0, 8, mode);
    let envoi = |envoye: Option<Position>, attente: &[Position], dt: u64, regarde| {
        a_envoyer(
            envoye.as_ref(),
            attente,
            u64::from(T0) + dt,
            ENVOI_S,
            regarde,
        )
    };
    let e = Some(p(0, m));
    assert!(!envoi(e, &[], 99_999, true), "rien à dire");
    assert!(envoi(None, &[p(0, m)], 0, false), "début du partage");
    assert!(envoi(e, &[p(10, m)], 10, true), "un proche regarde");
    // En route : un paquet par `ENVOI_S`.
    assert!(!envoi(e, &[p(10, m), p(899, m)], 899, false));
    assert!(envoi(e, &[p(10, m), p(899, m)], 900, false));
    // Arrivée : dite après 3 min sans bouger, sans attendre ; puis plus rien.
    let ici = |dt, mode| Position {
        lat: 90_000,
        ..p(dt, mode)
    };
    let arret = [p(10, m), ici(20, m), ici(200, Mode::Immobile)];
    assert!(!envoi(e, &arret, 199, false));
    assert!(envoi(e, &arret, 200, false));
    assert!(!envoi(
        Some(arret[2]),
        &[ici(500, Mode::Immobile)],
        90_000,
        false
    ));
    // Départ après une nuit : dit au premier point en mouvement.
    assert!(envoi(
        Some(arret[2]),
        &[ici(30_000, Mode::Immobile), p(30_010, m)],
        30_010,
        false
    ));
    // Batterie presque vide : une dernière fois, même à l'arrêt.
    let b = |q: Position, pct, charge| {
        let batterie = batterie(pct, charge);
        avec(q, Etat { batterie, ..q.etat })
    };
    let i = |dt| ici(dt, Mode::Immobile);
    let (haut, bas) = (Some(b(i(200), 6, false)), b(i(500), 5, false));
    assert!(envoi(haut, &[bas], 500, false));
    assert!(
        !envoi(Some(bas), &[b(i(800), 4, false)], 800, false),
        "une fois"
    );
    assert!(!envoi(haut, &[b(i(500), 5, true)], 500, false), "en charge");
    // L'écart varie de 13 à 17 min.
    let ecarts: Vec<u64> = [0, 240, 241, u32::MAX].map(ecart_envoi).to_vec();
    assert_eq!(ecarts, [780, 1020, 780, 780 + u64::from(u32::MAX) % 241]);
}

#[test]
fn boussole_tenue() {
    let s = |v: &[(u32, u16)]| v.to_vec();
    // Tenue 5 s, à 40° près : la moyenne, arrondie à 2° ; à travers le nord aussi.
    assert_eq!(cap_tenu(&s(&[(0, 80), (2, 100), (5, 90)])), Some(90));
    assert_eq!(cap_tenu(&s(&[(0, 350), (3, 10), (5, 0)])), Some(0));
    assert_eq!(cap_tenu(&s(&[(0, 358), (5, 359)])), Some(358));
    assert_eq!(
        cap_tenu(&s(&[(0, 90), (4, 90)])),
        None,
        "pas assez longtemps"
    );
    assert_eq!(
        cap_tenu(&s(&[(0, 90), (3, 131), (5, 90)])),
        None,
        "ça tourne"
    );
    assert_eq!(
        cap_tenu(&s(&[(0, 50), (3, 100), (5, 90)])),
        None,
        "50° en tout"
    );
    // Seules les 5 dernières secondes comptent.
    assert_eq!(cap_tenu(&s(&[(0, 200), (3, 90), (8, 90)])), Some(90));
    assert_eq!(cap_tenu(&[]), None);
    assert_eq!(cap_tenu(&s(&[(0, 360), (5, 90)])), None, "hors du cadran");
    assert_eq!((CAP_TENU_S, CAP_ECART_DEG), (5, 40));
}

#[test]
fn endroits_nommes() {
    // 9 000 unités de latitude : 100,08 m.
    let maison = Endroit {
        lat: 485_800_000,
        lon: 77_500_000,
    };
    let p = |dt: u32, dlat: i32, mode| pos(T0 + dt, maison.lat + dlat, maison.lon, 8, mode);
    let m = Mode::Voiture;
    // Passer devant n'est pas arriver ; rester 3 min, si.
    let passe = [
        p(0, -20_000, m),
        p(60, 0, m),
        p(120, 5_000, m),
        p(180, 20_000, m),
    ];
    assert!(!sur_place(&passe[..3], &maison, false));
    assert!(!sur_place(&passe, &maison, false));
    let reste = [p(0, -20_000, m), p(60, 0, m), p(239, 900, Mode::Pied)];
    assert!(!sur_place(&reste, &maison, false));
    assert!(sur_place(
        &[&reste[..], &[p(240, 900, Mode::Pied)]].concat(),
        &maison,
        false
    ));
    assert!(
        !sur_place(&[p(0, 9_000, m), p(500, 9_000, m)], &maison, false),
        "à plus de 100 m"
    );
    // Parti : à plus de 150 m, incertitude déduite. Un GPS qui saute ne fait pas partir.
    let loin = |dlat, precision| {
        [Position {
            precision,
            ..p(900, dlat, m)
        }]
    };
    assert!(sur_place(&loin(13_000, 8), &maison, true));
    assert!(!sur_place(&loin(15_000, 8), &maison, true));
    assert!(sur_place(&loin(15_000, 60), &maison, true));
    assert!(
        sur_place(&[], &maison, true),
        "aucun point : rien ne change"
    );
    assert!(!sur_place(&[], &maison, false));
    // Un iPhone n'en surveille que quelques-uns : les plus proches.
    let e = |dlat| Endroit {
        lat: maison.lat + dlat,
        ..maison
    };
    let tous = [e(90_000), e(-500), e(3_000), e(-70_000)];
    let ici = p(0, 0, m);
    assert_eq!(Endroit::plus_proches(&tous, &ici, 3), [1, 2, 3]);
    assert_eq!(Endroit::plus_proches(&tous, &ici, 20), [1, 2, 3, 0]);
    assert_eq!((RAYON_ENDROIT_M, SORTIE_ENDROIT_M), (100.0, 150.0));
}

#[test]
fn changement_de_mode() {
    let suite = |modes: &[(u32, Mode)]| {
        let mut m = Marche(vec![pt(T0, 485_800_000, 77_500_000)]);
        for &(n, mode) in modes {
            for _ in 0..n {
                m.pas(10, 5000, 0, mode);
            }
        }
        tout(&m.0)
            .etapes()
            .iter()
            .map(|e| e.sorte)
            .collect::<Vec<_>>()
    };
    let d = SorteEtape::Deplacement;
    assert_eq!(
        suite(&[(12, Mode::Pied), (6, Mode::Course), (12, Mode::Voiture)]),
        [d(Mode::Pied), d(Mode::Course), d(Mode::Voiture)]
    );
    // 50 s d'un autre mode : flottement, repris par le déplacement d'avant ; 60 s : une étape.
    assert_eq!(
        suite(&[(12, Mode::Pied), (5, Mode::Inconnu), (12, Mode::Pied)]),
        [d(Mode::Pied)]
    );
    assert_eq!(
        suite(&[(12, Mode::Pied), (6, Mode::Inconnu), (12, Mode::Pied)]),
        [d(Mode::Pied), d(Mode::Inconnu), d(Mode::Pied)]
    );
    // Au tout début, il prend le mode d'après ; seul, il reste.
    assert_eq!(
        suite(&[(2, Mode::Inconnu), (12, Mode::Velo)]),
        [d(Mode::Velo)]
    );
    assert_eq!(suite(&[(2, Mode::Course)]), [d(Mode::Course)]);
    assert_eq!(MODE_MIN_S, 60);
}

#[test]
fn antimeridien() {
    let p = [
        pos(T0, 100_000, 1_799_990_000, 8, Mode::Voiture),
        pos(T0 + 20, 100_000, -1_799_990_000, 8, Mode::Voiture),
    ];
    let r = tout(&p);
    assert_eq!(r.etapes()[0].distance_m, 222);
    let c = |dt: u32| r.a_l_instant(u64::from(T0 + dt)).unwrap().lon;
    assert_eq!(c(5), 1_799_995_000);
    assert_eq!(c(10).abs(), 1_800_000_000);
    assert_eq!(c(15), -1_799_995_000);
}

/// Chaque point retiré est à `TOLERANCE_M` au plus du tracé gardé (mesuré par haversine sur des
/// points pris tous les mètres le long du segment), et les points gardés viennent du trajet.
#[test]
fn simplification_dans_la_tolerance() {
    let p = promenade(3000);
    let r = tout(&p);
    let trace = r.points();
    assert!(trace.len() < p.len() / 2, "{} sur {}", trace.len(), p.len());
    let mut k = 0;
    for q in &p {
        if trace[k + 1].t <= q.t && k + 2 < trace.len() {
            k += 1;
        }
        if trace[k].t == q.t || trace[k + 1].t == q.t {
            continue;
        }
        let (a, b) = (trace[k], trace[k + 1]);
        let n = haversine(&a, &b).ceil().max(1.0) as i64;
        let plus_pres = (0..=n)
            .map(|i| {
                let entre = |x: i32, y: i32| (i64::from(x) + (i64::from(y - x)) * i / n) as i32;
                haversine(q, &pt(0, entre(a.lat, b.lat), entre(a.lon, b.lon)))
            })
            .fold(f64::MAX, f64::min);
        // Dans un arrêt, seuls ses deux bouts sont gardés : les autres points sont dans son rayon.
        let etape = r.etapes().iter().find(|e| e.fin > k).unwrap();
        let max = match etape.sorte {
            SorteEtape::Deplacement(_) => TOLERANCE_M,
            _ => RAYON_ARRET_M,
        };
        assert!(plus_pres <= max + 1.0, "{q:?} à {plus_pres} m");
    }
    for q in trace {
        assert!(p.contains(q));
    }
}

/// Une ligne droite de 3 000 points : la simplification va par blocs de 1 024 points, dont les
/// bouts restent.
#[test]
fn longue_ligne_droite() {
    let p: Vec<Position> = (0..3000)
        .map(|i| {
            pos(
                T0 + 10 * i,
                485_800_000,
                77_500_000 + 30_000 * i as i32,
                8,
                Mode::Voiture,
            )
        })
        .collect();
    let r = tout(&p);
    let heures: Vec<u32> = r.points().iter().map(|q| (q.t - T0) / 10).collect();
    assert_eq!(heures, [0, 1024, 2048, 2999]);
    assert_eq!(r.etapes().len(), 1);
}

/// Promenade fixe (xorshift32) : un point toutes les 10 s, des lignes droites, des virages, du
/// bruit de quelques mètres et un arrêt de 10 min toutes les 400 points.
fn promenade(n: usize) -> Vec<Position> {
    let mut x: u32 = 0x2545_f491;
    let mut alea = move || {
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        x
    };
    let (mut lat, mut lon) = (485_800_000i32, 77_500_000i32);
    let (mut dlat, mut dlon) = (1200i32, 0i32);
    (0..n)
        .map(|i| {
            if alea() % 30 == 0 {
                (dlat, dlon) = match alea() % 4 {
                    0 => (1200, 0),
                    1 => (0, 1800),
                    2 => (-1200, 0),
                    _ => (0, -1800),
                };
            }
            if i % 400 < 340 {
                lat += dlat;
                lon += dlon;
            }
            let bruit = |a: u32| (a % 61) as i32 - 30;
            pos(
                T0 + 10 * i as u32,
                lat + bruit(alea()),
                lon + bruit(alea()),
                8,
                if dlat != 0 { Mode::Pied } else { Mode::Velo },
            )
        })
        .collect()
}

// ------------------------------------------------------------------------- banc

/// 72 h à un point toutes les 10 s (25 920 points). À lancer en mode optimisé (voir en tête).
#[test]
#[ignore = "banc : mesure, pas un test"]
fn banc_72h() {
    use std::time::Instant;
    let p = promenade((DUREE_S / INTERVALLE_S) as usize);
    let m = u64::from(p[p.len() - 1].t);
    let mesure = |nom: &str, f: &mut dyn FnMut() -> usize| {
        let debut = Instant::now();
        let mut n = 0;
        for _ in 0..20 {
            n = f();
        }
        println!("{nom} : {:?} ({n})", debut.elapsed() / 20);
    };
    mesure("ajouter (130 lots)", &mut || {
        let mut t = Trajet::new();
        for lot in p.chunks(LOT_MAX) {
            t.ajouter(lot, m).unwrap();
        }
        t.points().len()
    });
    let t = trajet(&p);
    let f = fenetre(Periode::H72, m, 0).unwrap();
    let octets = t.ecrire();
    mesure("ecrire", &mut || t.ecrire().len());
    mesure("lire", &mut || {
        Trajet::lire(&octets).unwrap().points().len()
    });
    mesure("relecture (étapes, arrêts, simplification)", &mut || {
        t.relecture(f).points().len()
    });
    let r = t.relecture(f);
    println!("étapes : {}", r.etapes().len());
    mesure("10 000 curseurs", &mut || {
        (0..10_000u64)
            .filter_map(|i| r.a_l_instant(u64::from(p[0].t) + i * 25))
            .count()
    });
    // Pire cas de la simplification (quadratique) : des dents qui rapetissent, chaque coupe ne
    // retire qu'un point. Aucun téléphone ne produit ce trajet ; une app modifiée le pourrait.
    let dents: Vec<Position> = (0..p.len() as i32)
        .map(|i| {
            let dent = (p.len() as i32 - i) * 2000 * (i % 2 * 2 - 1);
            pos(T0 + 10 * i as u32, dent, 10 * i, 8, Mode::Velo)
        })
        .collect();
    let d = trajet(&dents);
    let debut = Instant::now();
    let n = d.relecture(f).points().len();
    println!("relecture, pire cas : {:?} ({n})", debut.elapsed());
}

// ------------------------------------------------------------------------- vecteurs

fn pj(p: &Position) -> Value {
    let e = p.etat;
    json!([
        p.t,
        p.lat,
        p.lon,
        p.precision,
        p.mode as u8,
        e.batterie.map(|b| b.pct),
        e.batterie.is_some_and(|b| b.charge),
        e.reseau as u8,
        e.vitesse_kmh,
        e.altitude_m,
        e.cap_deg
    ])
}

fn pjs(p: &[Position]) -> Value {
    Value::Array(p.iter().map(pj).collect())
}

fn sorte_j(s: SorteEtape) -> Value {
    match s {
        SorteEtape::Deplacement(m) => json!({ "deplacement": m as u8 }),
        SorteEtape::Arret => json!("arret"),
        SorteEtape::SansDonnees => json!("sans_donnees"),
    }
}

fn curseur_j(c: Option<Curseur>) -> Value {
    c.map_or(Value::Null, |c| {
        json!({ "lat": c.lat, "lon": c.lon, "sorte": sorte_j(c.sorte), "etape": c.etape, "point": c.point })
    })
}

fn suivi_j(s: Option<Suivi>) -> Value {
    match s {
        None => Value::Null,
        Some(Suivi::EnRoute) => json!("en_route"),
        Some(Suivi::Arrive { depuis, vu }) => json!({ "arrive": depuis, "vu": vu }),
        Some(Suivi::SansNouvelles {
            depuis,
            batterie_vide,
        }) => {
            json!({ "sans_nouvelles": depuis, "batterie_vide": batterie_vide })
        }
    }
}

fn constantes() -> Value {
    json!({
        "duree_s": DUREE_S,
        "intervalle_s": INTERVALLE_S,
        "pas_m": PAS_M,
        "repos_s": REPOS_S,
        "precision_max": PRECISION_MAX,
        "avance_max_s": AVANCE_MAX_S,
        "lot_max": LOT_MAX,
        "points_max": POINTS_MAX,
        "taille_position": TAILLE_POSITION,
        "tolerance_m": TOLERANCE_M,
        "rayon_arret_m": RAYON_ARRET_M,
        "duree_arret_s": DUREE_ARRET_S,
        "trou_s": TROU_S,
        "mode_min_s": MODE_MIN_S,
        "silence_s": SILENCE_S,
        "batterie_fin": BATTERIE_FIN,
        "cap_tenu_s": CAP_TENU_S,
        "cap_ecart_deg": CAP_ECART_DEG,
        "rayon_endroit_m": RAYON_ENDROIT_M,
        "sortie_endroit_m": SORTIE_ENDROIT_M,
        "modes": ["inconnu", "pied", "course", "velo", "voiture", "rail", "immobile"],
        "reseaux": ["inconnu", "aucun", "wifi", "3g", "4g", "5g"],
        "sortes": [SORTE_POSITION, SORTE_PARTAGE_DEBUT, SORTE_PARTAGE_FIN, SORTE_REGARD],
    })
}

fn suites() -> Value {
    let plein = |pct, charge, reseau, vitesse_kmh, altitude_m, cap_deg| Etat {
        batterie: batterie(pct, charge),
        reseau,
        vitesse_kmh,
        altitude_m,
        cap_deg,
    };
    let valides: [(&str, Vec<Position>); 4] = [
        (
            "etat_du_telephone",
            vec![
                avec(
                    pt(T0, 1, 2),
                    plein(100, true, Reseau::Wifi, Some(0), Some(0), Some(0)),
                ),
                avec(
                    pt(T0 + 10, 1, 2),
                    plein(
                        0,
                        false,
                        Reseau::Aucun,
                        Some(65_534),
                        Some(-32_767),
                        Some(358),
                    ),
                ),
                avec(
                    pt(T0 + 20, 1, 2),
                    plein(100, false, Reseau::G5, None, Some(32_767), None),
                ),
                avec(
                    pt(T0 + 30, 1, 2),
                    plein(1, true, Reseau::G3, Some(5), None, Some(90)),
                ),
            ],
        ),
        ("un_point", vec![pt(T0, 485_800_000, 77_500_000)]),
        (
            "bornes_du_globe",
            vec![
                pos(0, 900_000_000, 1_800_000_000, 0, Mode::Inconnu),
                pos(10, -900_000_000, -1_800_000_000, 255, Mode::Rail),
                pos(u32::MAX, 0, 0, 100, Mode::Voiture),
            ],
        ),
        (
            "chaque_mode",
            [
                Mode::Inconnu,
                Mode::Pied,
                Mode::Course,
                Mode::Velo,
                Mode::Voiture,
                Mode::Rail,
                Mode::Immobile,
            ]
            .iter()
            .enumerate()
            .map(|(i, &m)| pos(T0 + 10 * i as u32, -338_600_000, 1_512_000_000, 5, m))
            .collect(),
        ),
    ];
    let bon = ecrire_lot(&[pt(T0, 1, 2), pt(T0 + 10, 3, 4)])
        .unwrap()
        .to_vec();
    let change = |i: usize, o: u8| {
        let mut v = bon.clone();
        v[i] = o;
        v
    };
    let brut = |p: &[Position]| [&[1][..], &ecrire_lot_libre(p)].concat();
    let refusees: Vec<(&str, Vec<u8>)> = vec![
        ("vide", vec![]),
        ("aucun_point", vec![1]),
        ("octet_en_moins", bon[..bon.len() - 1].to_vec()),
        ("version_0", change(0, 0)),
        ("version_2", change(0, 2)),
        ("mode_7", change(14, 7)),
        ("batterie_101", change(15, 101)),
        ("batterie_126_en_charge", change(15, 254)),
        ("reseau_6", change(16, 6)),
        ("cap_360", change(21, 180)),
        ("latitude_trop_grande", brut(&[pt(T0, 900_000_001, 0)])),
        ("latitude_trop_petite", brut(&[pt(T0, -900_000_001, 0)])),
        ("longitude_trop_grande", brut(&[pt(T0, 0, 1_800_000_001)])),
        ("longitude_trop_petite", brut(&[pt(T0, 0, -1_800_000_001)])),
        ("meme_heure", brut(&[pt(T0, 0, 0), pt(T0, 0, 0)])),
        ("neuf_secondes", brut(&[pt(T0, 0, 0), pt(T0 + 9, 0, 0)])),
        ("heure_qui_recule", brut(&[pt(T0 + 10, 0, 0), pt(T0, 0, 0)])),
        (
            "131_points",
            brut(
                &(0..=LOT_MAX as u32)
                    .map(|i| pt(T0 + 10 * i, 0, 0))
                    .collect::<Vec<_>>(),
            ),
        ),
    ];
    json!({
        "valides": valides.iter().map(|(label, p)| json!({
            "label": label,
            "points": pjs(p),
            "octets": hex(&ecrire_lot(p).unwrap()),
            "relu": pjs(&lire_lot(&ecrire_lot(p).unwrap()).unwrap()),
        })).collect::<Vec<_>>(),
        "refusees": refusees.iter().map(|(label, o)| json!({
            "label": label,
            "octets": hex(o),
            "error": lire_lot(o).unwrap_err().to_string(),
        })).collect::<Vec<_>>(),
    })
}

fn distances() -> Value {
    let cas = [
        (pt(0, 0, 0), pt(0, 10_000_000, 0)),
        (pt(0, 0, 0), pt(0, 0, 10_000_000)),
        (
            pt(0, 485_800_000, 77_500_000),
            pt(0, 485_801_350, 77_500_000),
        ),
        (
            pt(0, 485_800_000, 77_500_000),
            pt(0, 485_900_000, 77_650_000),
        ),
        (
            pt(0, -338_600_000, 1_512_000_000),
            pt(0, -338_700_000, 1_512_300_000),
        ),
        (
            pt(0, 100_000, 1_799_990_000),
            pt(0, -100_000, -1_799_990_000),
        ),
        (pt(0, 899_990_000, 0), pt(0, 899_990_000, 10_000_000)),
    ];
    Value::Array(
        cas.iter()
            .map(|(a, b)| {
                json!({ "a": [a.lat, a.lon], "b": [b.lat, b.lon], "mm": (distance_m(a, b) * 1000.0).round() as u64 })
            })
            .collect(),
    )
}

fn collectes() -> Value {
    let d = pt(T0, 485_800_000, 77_500_000);
    let n = |dt: u32, dlat: i32, precision: u8, mode: Mode| {
        pos(T0 + dt, d.lat + dlat, d.lon, precision, mode)
    };
    let cas = [
        ("premier_point", None, d),
        (
            "premier_point_imprecis",
            None,
            pos(T0, 0, 0, 101, Mode::Pied),
        ),
        ("15_m", Some(d), n(10, 1350, 8, Mode::Pied)),
        ("moins_de_15_m", Some(d), n(10, 1340, 8, Mode::Pied)),
        ("moins_de_10_s", Some(d), n(9, 5000, 8, Mode::Pied)),
        ("changement_de_mode", Some(d), n(10, 0, 8, Mode::Velo)),
        ("repos_trop_tot", Some(d), n(299, 0, 8, Mode::Pied)),
        ("repos", Some(d), n(300, 0, 8, Mode::Pied)),
        ("repos_imprecis", Some(d), n(300, 0, 101, Mode::Pied)),
    ];
    Value::Array(
        cas.iter()
            .map(|(label, dernier, nouveau)| {
                json!({
                    "label": label,
                    "dernier": dernier.as_ref().map(pj),
                    "nouveau": pj(nouveau),
                    "noter": a_noter(dernier.as_ref(), nouveau),
                })
            })
            .collect(),
    )
}

fn ajouts() -> Value {
    let vieux = T0 - DUREE_S as u32;
    let base = vec![pt(T0 - 100, 1, 1), pt(T0 - 50, 2, 2)];
    let cas: Vec<(&str, Vec<Position>, Vec<Position>)> = vec![
        (
            "premier_lot",
            vec![],
            vec![pt(T0 - 20, 1, 1), pt(T0 - 10, 2, 2), pt(T0, 3, 3)],
        ),
        (
            "purge_a_72_h_pile",
            vec![pt(vieux - 10, 1, 1), pt(vieux, 2, 2), pt(vieux + 10, 3, 3)],
            vec![pt(T0, 4, 4)],
        ),
        (
            "lot_en_retard",
            vec![],
            vec![pt(vieux, 1, 1), pt(vieux + 10, 2, 2)],
        ),
        (
            "point_imprecis_ecarte",
            base.clone(),
            vec![
                pos(T0 - 40, 3, 3, 100, Mode::Velo),
                pos(T0 - 30, 4, 4, 101, Mode::Velo),
            ],
        ),
        ("avance_de_120_s", base.clone(), vec![pt(T0 + 120, 3, 3)]),
        ("avance_de_121_s", base.clone(), vec![pt(T0 + 121, 3, 3)]),
        ("lot_vide", base.clone(), vec![]),
        ("lot_rejoue", base.clone(), vec![pt(T0 - 50, 2, 2)]),
        ("neuf_secondes_apres", base.clone(), vec![pt(T0 - 41, 3, 3)]),
        ("dix_secondes_apres", base.clone(), vec![pt(T0 - 40, 3, 3)]),
        ("hors_du_globe", base.clone(), vec![pt(T0, 900_000_001, 0)]),
        (
            "refus_sans_rien_ajouter",
            base.clone(),
            vec![pt(T0 - 40, 3, 3), pt(T0 - 31, 4, 4)],
        ),
    ];
    Value::Array(
        cas.iter()
            .map(|(label, avant, lot)| {
                let mut t = trajet(avant);
                let r = t.ajouter(lot, u64::from(T0));
                let mut o = Map::new();
                o.insert("label".into(), json!(label));
                o.insert("avant".into(), pjs(avant));
                o.insert("maintenant".into(), json!(T0));
                o.insert("lot".into(), pjs(lot));
                match r {
                    Ok(n) => o.insert("ajoutes".into(), json!(n)),
                    Err(e) => o.insert("error".into(), json!(e.to_string())),
                };
                o.insert("apres".into(), pjs(t.points()));
                Value::Object(o)
            })
            .collect(),
    )
}

fn fenetres_j() -> Value {
    let cas = [
        ("aujourdhui", Periode::Aujourdhui, 3600),
        ("apres_midi", Periode::ApresMidi, 3600),
        ("72h", Periode::H72, 3600),
        ("apres_midi", Periode::ApresMidi, -5 * 3600),
        ("apres_midi", Periode::ApresMidi, 9 * 3600),
        ("aujourdhui", Periode::Aujourdhui, 0),
        ("aujourdhui", Periode::Aujourdhui, 5 * 3600 + 1800),
        ("aujourdhui", Periode::Aujourdhui, 18 * 3600),
        ("aujourdhui", Periode::Aujourdhui, 18 * 3600 + 1),
    ];
    Value::Array(
        cas.iter()
            .map(|&(nom, p, decalage)| {
                let mut o = Map::new();
                o.insert("periode".into(), json!(nom));
                o.insert("maintenant".into(), json!(T0));
                o.insert("decalage_s".into(), json!(decalage));
                match fenetre(p, u64::from(T0), decalage) {
                    Ok(f) => {
                        o.insert("debut".into(), json!(f.debut));
                        o.insert("fin".into(), json!(f.fin));
                    }
                    Err(e) => {
                        o.insert("error".into(), json!(e.to_string()));
                    }
                }
                Value::Object(o)
            })
            .collect(),
    )
}

fn relecture_j(label: &str, p: &[Position], f: Fenetre, suivis: &[u64], instants: &[u64]) -> Value {
    let t = trajet(p);
    let r = t.relecture(f);
    json!({
        "label": label,
        "points": pjs(p),
        "fenetre": { "debut": f.debut, "fin": f.fin },
        "enregistre": hex(&t.figer(f)),
        "trace": pjs(r.points()),
        "etapes": r.etapes().iter().map(|e| json!({
            "sorte": sorte_j(e.sorte), "debut": e.debut, "fin": e.fin, "distance_m": e.distance_m,
        })).collect::<Vec<_>>(),
        "depart": r.depart().map(pj),
        "arrivee": r.arrivee().map(pj),
        "suivi": suivis.iter().map(|&a| json!({ "a": a, "etat": suivi_j(r.suivi(a)) })).collect::<Vec<_>>(),
        "curseurs": instants.iter().map(|&t| json!({ "t": t, "curseur": curseur_j(r.a_l_instant(t)) })).collect::<Vec<_>>(),
    })
}

fn relectures() -> Value {
    let p = journee();
    let t0 = u64::from(T0);
    let fin = t0 + 3000;
    let partout = Fenetre {
        debut: 0,
        fin: u64::from(u32::MAX),
    };
    let dt = |v: &[u64]| v.iter().map(|d| t0 + d).collect::<Vec<_>>();
    json!([
        relecture_j(
            "journee",
            &p,
            partout,
            &[fin, fin + 86_400],
            &[
                &[t0 - 1][..],
                &dt(&[
                    0, 1, 138, 276, 400, 660, 775, 900, 1500, 2099, 2100, 2101, 2280, 2285, 2400,
                    2700, 3000, 3001
                ]),
            ]
            .concat(),
        ),
        relecture_j(
            "pendant_le_tram",
            &p,
            Fenetre {
                debut: t0 + 300,
                fin: t0 + 800
            },
            &dt(&[800, 830, 800 + SILENCE_S, 801 + SILENCE_S]),
            &dt(&[299, 300, 500, 795, 800, 801]),
        ),
        relecture_j("un_point", &p[..1], partout, &[t0, t0 + 901], &[t0]),
        relecture_j(
            "aucun_point",
            &p,
            Fenetre {
                debut: t0 + 5000,
                fin: t0 + 6000
            },
            &[t0],
            &[t0]
        ),
        relecture_j(
            "fenetre_vide",
            &p,
            Fenetre {
                debut: t0 + 10,
                fin: t0
            },
            &[t0],
            &[t0]
        ),
        relecture_j(
            "antimeridien",
            &[
                pos(T0, 100_000, 1_799_990_000, 8, Mode::Voiture),
                pos(T0 + 20, 100_000, -1_799_990_000, 8, Mode::Voiture),
            ],
            partout,
            &[t0 + 20],
            &dt(&[5, 10, 15]),
        ),
    ])
}

fn build() -> Value {
    let lot = &journee()[..8];
    json!({
        "about": "Trajet des proches sur 72 h de Shhgone (conception 2026-12-24-messagerie-decisions-design.md §9 bis, D42-153, D42-262), produit par le moteur Rust (engine/salon/tests/trajet.rs, SHH_GEN_TRAJET=1). \
    Point : [heure (secondes Unix), latitude (1e-7 degré), longitude (1e-7 degré), précision (mètres), mode (0 inconnu, 1 à pied, 2 course, 3 vélo, 4 voiture, 5 tram, métro ou train, 6 immobile depuis le point d'avant), batterie (%), en charge, réseau (indice dans `reseaux`), vitesse (km/h), altitude (mètres), cap de la boussole (degrés) ; null : inconnu]. \
    Octets d'une suite : 0x01 ‖ par point : heure (u32) ‖ latitude (i32) ‖ longitude (i32) ‖ précision (u8) ‖ mode (u8) ‖ batterie (u8 : %, + 128 en charge, 255 inconnue) ‖ réseau (u8) ‖ vitesse (u16, 65535 inconnue) ‖ altitude (i16, −32768 inconnue) ‖ cap / 2 (u8, 255 inconnu), gros-boutiste. \
    Distance : sqrt((Δlon × cos(latitude moyenne))² + Δlat²) × 6 371 008,8 m × π / 180, Δlon par le plus court côté, cosinus par la série de Taylor jusqu'à x^16 (aucune fonction de la bibliothèque du système) ; `mm` : arrondie au millimètre. \
    Étapes : `debut` et `fin` sont des indices dans `trace` (tracé simplifié) ; `curseur.point` aussi. `enregistre` : octets du trajet enregistré pour cette fenêtre. \
    Hex minuscule ; voir engine/vectors/README.md.",
        "constantes": constantes(),
        "suites": suites(),
        "distances": distances(),
        "collecte": collectes(),
        "ajouts": ajouts(),
        "fenetres": fenetres_j(),
        "relectures": relectures(),
        "message_position": { "lot": pjs(lot), "json": message_position(lot) },
    })
}

fn text(v: &Value) -> String {
    let mut s = serde_json::to_string_pretty(v).unwrap();
    s.push('\n');
    s
}

#[test]
fn vecteurs_trajet() {
    let built = build();
    if std::env::var_os("SHH_GEN_TRAJET").is_some() {
        std::fs::write(FILE, text(&built)).unwrap();
    }
    let raw = std::fs::read_to_string(FILE).expect("engine/vectors/trajet-v1.json");
    let v: Value = serde_json::from_str(&raw).expect("JSON de trajet-v1.json");
    assert_eq!(
        raw,
        text(&v),
        "trajet-v1.json n'est pas sous forme canonique"
    );
    assert_eq!(
        v, built,
        "trajet-v1.json n'est plus celui que produit le moteur"
    );
    // Quelques cas relus à la main dans le fichier, pour que le test ne compare pas le moteur
    // qu'à lui-même.
    for cas in v["suites"]["refusees"].as_array().unwrap() {
        assert_eq!(cas["error"], INVALIDE, "{}", cas["label"]);
        assert!(lire_lot(&unhex(cas["octets"].as_str().unwrap())).is_err());
    }
    assert_eq!(v["distances"][0]["mm"], 111_195_080);
    assert_eq!(v["distances"][1]["mm"], 111_195_080);
    let ajout = |label: &str| {
        v["ajouts"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["label"] == label)
            .unwrap_or_else(|| panic!("{label}"))
    };
    assert_eq!(
        ajout("purge_a_72_h_pile")["apres"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert_eq!(ajout("lot_en_retard")["ajoutes"], 1);
    assert_eq!(ajout("avance_de_120_s")["ajoutes"], 1);
    for refus in [
        "avance_de_121_s",
        "lot_vide",
        "lot_rejoue",
        "neuf_secondes_apres",
        "hors_du_globe",
        "refus_sans_rien_ajouter",
    ] {
        assert_eq!(ajout(refus)["error"], INVALIDE, "{refus}");
        assert_eq!(ajout(refus)["apres"], ajout(refus)["avant"], "{refus}");
    }
    assert_eq!(v["fenetres"][8]["error"], INVALIDE);
    let journee = &v["relectures"][0];
    assert_eq!(journee["etapes"].as_array().unwrap().len(), 6);
    assert_eq!(journee["etapes"][1]["sorte"], "arret");
    assert_eq!(journee["suivi"][0]["etat"]["arrive"], T0 + 2400);
    assert_eq!(v["relectures"][1]["suivi"][0]["etat"], "en_route");
}
