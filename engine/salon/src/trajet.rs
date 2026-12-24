//! Trajet des proches sur 72 h (décisions du 24 décembre 2026, §9 bis, D42-153) : format des
//! points, purge, étapes, arrêts et relecture. Logique pure : ni horloge (l'heure est un
//! paramètre, en secondes Unix), ni réseau, ni carte. Le serveur ne lit jamais un trajet : les
//! points voyagent dans des messages chiffrés ordinaires.
//!
//! Point (14 octets, gros-boutiste) : heure (u32, secondes) ‖ latitude (i32, 1e-7 degré) ‖
//! longitude (i32, 1e-7 degré) ‖ précision (u8, mètres, 255 = 255 m ou plus) ‖ mode (u8, 0 à 5).
//! Suite de points : `0x01` ‖ points, heures croissantes d'au moins `INTERVALLE_S`. La même forme
//! sert au lot d'un message (`LOT_MAX` points), au trajet gardé sur le téléphone et au trajet
//! enregistré (`POINTS_MAX`).
//!
//! Sortes de message nouvelles, dans l'enveloppe de `message.rs` : `position`, avec `"p"` (lot
//! en base64url) ; `partage_debut` et `partage_fin`, sans champ. Un moteur qui ne les connaît pas
//! les lit comme `Message::Inconnu` et les ignore.
//!
//! Les distances sont en flottants IEEE 754, avec seulement +, −, ×, ÷ et la racine carrée
//! (arrondis exacts, mêmes bits sur tout appareil) : le cosinus est un polynôme écrit ici, jamais
//! celui de la bibliothèque du système. L'interpolation est en entiers.
//!
//! Limites : la précision dépend du téléphone (un point à plus de `PRECISION_MAX` mètres n'est
//! pas gardé) ; le mode de déplacement est une estimation du téléphone, redite telle quelle ; un
//! point faux mais annoncé précis est tracé ; entre deux points gardés le tracé est une ligne
//! droite. Les points d'un `Trajet` et d'une `Relecture` sont effacés de la mémoire à leur
//! destruction ; les copies de l'appelant ne le sont pas.
use crate::error::{Error, Result};
use zeroize::{DefaultIsZeroes, Zeroize, Zeroizing};

pub const SORTE_POSITION: &str = "position";
pub const SORTE_PARTAGE_DEBUT: &str = "partage_debut";
pub const SORTE_PARTAGE_FIN: &str = "partage_fin";

/// Durée de garde : un point de 72 h ou plus est effacé.
pub const DUREE_S: u64 = 72 * 3600;
/// Collecte : 10 s au moins entre deux points (GPS à 1 Hz inutile à pied, et six fois moins de
/// données qu'un point par seconde et demie).
pub const INTERVALLE_S: u64 = 10;
/// Collecte : pas de point tant qu'on n'a pas bougé de 15 m (au-dessus du bruit d'un GPS de
/// téléphone à l'arrêt, 5 à 10 m).
pub const PAS_M: f64 = 15.0;
/// Collecte : à l'arrêt, un point toutes les 5 min (dit que le partage vit, donne la durée de
/// l'arrêt).
pub const REPOS_S: u64 = 300;
/// Un point annoncé à plus de 100 m (antenne ou Wi-Fi, pas le GPS) ferait sauter le tracé.
pub const PRECISION_MAX: u8 = 100;
/// Avance tolérée de l'horloge de l'expéditeur sur la nôtre.
pub const AVANCE_MAX_S: u64 = 120;
/// Points d'un message : tient dans `JSON_MAX` (1 + 200 × 14 octets, 3 735 caractères).
pub const LOT_MAX: usize = 200;
/// Points d'un trajet : 72 h et l'avance tolérée, à un point toutes les 10 s.
pub const POINTS_MAX: usize = ((DUREE_S + AVANCE_MAX_S) / INTERVALLE_S) as usize;
pub const TAILLE_POSITION: usize = 14;

/// Simplification : un point à moins de 10 m du tracé gardé est retiré (précision d'un GPS de
/// téléphone dehors ; invisible sur une carte à l'échelle d'une rue).
pub const TOLERANCE_M: f64 = 10.0;
/// Arrêt : rester à 40 m au plus du premier point (bruit du GPS en ville, entre immeubles)…
pub const RAYON_ARRET_M: f64 = 40.0;
/// … pendant 3 min au moins (plus long qu'un feu rouge, 2 min au plus).
pub const DUREE_ARRET_S: u64 = 180;
/// Plus de 15 min sans point (trois points de repos manqués) : « sans données », rien n'est tracé.
pub const TROU_S: u64 = 900;
/// Un mode tenu moins d'une minute entre deux autres est un flottement du téléphone.
pub const MODE_MIN_S: u64 = 60;

const VERSION: u8 = 1;
const BLOC: usize = 1024;
const LAT_MAX: i32 = 900_000_000;
const LON_MAX: i32 = 1_800_000_000;
const TOUR: i64 = 3_600_000_000;
const DECALAGE_MAX_S: i32 = 18 * 3600;
const JOUR_S: i64 = 86_400;
const RAD_PAR_UNITE: f64 = core::f64::consts::PI / 180.0 / 1e7;
/// Rayon moyen de la Terre (6 371 008,8 m).
const M_PAR_UNITE: f64 = 6_371_008.8 * RAD_PAR_UNITE;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[repr(u8)]
pub enum Mode {
    #[default]
    Inconnu = 0,
    Pied = 1,
    Course = 2,
    Velo = 3,
    Voiture = 4,
    /// Tram, métro ou train.
    Rail = 5,
}

impl Mode {
    fn depuis(o: u8) -> Option<Self> {
        Some(match o {
            0 => Mode::Inconnu,
            1 => Mode::Pied,
            2 => Mode::Course,
            3 => Mode::Velo,
            4 => Mode::Voiture,
            5 => Mode::Rail,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Position {
    /// Secondes Unix.
    pub t: u32,
    /// 1e-7 degré, de −90° à 90°.
    pub lat: i32,
    /// 1e-7 degré, de −180° à 180°.
    pub lon: i32,
    /// Rayon d'incertitude annoncé par le téléphone, en mètres (255 : 255 m ou plus).
    pub precision: u8,
    pub mode: Mode,
}

impl DefaultIsZeroes for Position {}

fn invalide<T>() -> Result<T> {
    Err(Error::TrajetInvalide)
}

/// Coordonnées dans le globe, heures croissantes d'au moins `INTERVALLE_S` après `avant`.
fn suite(mut avant: Option<u32>, points: &[Position]) -> Result<()> {
    for p in points {
        let ok = (-LAT_MAX..=LAT_MAX).contains(&p.lat)
            && (-LON_MAX..=LON_MAX).contains(&p.lon)
            && avant.is_none_or(|a| u64::from(p.t) >= u64::from(a) + INTERVALLE_S);
        if !ok {
            return invalide();
        }
        avant = Some(p.t);
    }
    Ok(())
}

fn ecrire(points: &[Position]) -> Zeroizing<Vec<u8>> {
    let mut o = Zeroizing::new(Vec::with_capacity(1 + points.len() * TAILLE_POSITION));
    o.push(VERSION);
    for p in points {
        o.extend_from_slice(&p.t.to_be_bytes());
        o.extend_from_slice(&p.lat.to_be_bytes());
        o.extend_from_slice(&p.lon.to_be_bytes());
        o.extend_from_slice(&[p.precision, p.mode as u8]);
    }
    o
}

fn lire(octets: &[u8], max: usize) -> Result<Vec<Position>> {
    let Some((&VERSION, corps)) = octets.split_first() else {
        return invalide();
    };
    let (blocs, []) = corps.as_chunks::<TAILLE_POSITION>() else {
        return invalide();
    };
    if blocs.len() > max {
        return invalide();
    }
    let points = blocs
        .iter()
        .map(
            |&[
                t0,
                t1,
                t2,
                t3,
                a0,
                a1,
                a2,
                a3,
                o0,
                o1,
                o2,
                o3,
                precision,
                mode,
            ]| {
                Some(Position {
                    t: u32::from_be_bytes([t0, t1, t2, t3]),
                    lat: i32::from_be_bytes([a0, a1, a2, a3]),
                    lon: i32::from_be_bytes([o0, o1, o2, o3]),
                    precision,
                    mode: Mode::depuis(mode)?,
                })
            },
        )
        .collect::<Option<Vec<_>>>()
        .map_or_else(invalide, Ok)?;
    suite(None, &points)?;
    Ok(points)
}

/// Lot d'un message `position` : 1 à `LOT_MAX` points. `trajet_invalide` sinon.
pub fn ecrire_lot(points: &[Position]) -> Result<Zeroizing<Vec<u8>>> {
    if !(1..=LOT_MAX).contains(&points.len()) {
        return invalide();
    }
    suite(None, points)?;
    Ok(ecrire(points))
}

/// Toute erreur est `trajet_invalide` (version, taille, mode, coordonnées, heures).
pub fn lire_lot(octets: &[u8]) -> Result<Vec<Position>> {
    let points = lire(octets, LOT_MAX)?;
    if points.is_empty() {
        return invalide();
    }
    Ok(points)
}

/// Collecte, sur le téléphone suivi : faut-il noter ce point ? Oui s'il est assez précis et que
/// c'est le premier, ou `REPOS_S` après le dernier noté, ou `INTERVALLE_S` après lui si on a
/// bougé de `PAS_M` ou changé de mode.
pub fn a_noter(dernier: Option<&Position>, nouveau: &Position) -> bool {
    if nouveau.precision > PRECISION_MAX {
        return false;
    }
    let Some(d) = dernier else { return true };
    let ecoule = u64::from(nouveau.t).saturating_sub(u64::from(d.t));
    ecoule >= REPOS_S
        || ecoule >= INTERVALLE_S && (nouveau.mode != d.mode || distance_m(d, nouveau) >= PAS_M)
}

/// Cosinus d'une latitude (en 1e-7 degré, de −90° à 90°) : série de Taylor jusqu'à x^16, erreur
/// sous 1e-12.
fn cosinus(lat: f64) -> f64 {
    let x = lat * RAD_PAR_UNITE;
    let x2 = x * x;
    [240.0, 182.0, 132.0, 90.0, 56.0, 30.0, 12.0, 2.0]
        .iter()
        .fold(1.0, |s, d| 1.0 - x2 / d * s)
}

/// Écart de longitude de `a` vers `b`, par le plus court côté du globe.
fn ecart_lon(a: i32, b: i32) -> i64 {
    let d = i64::from(b) - i64::from(a);
    if d > TOUR / 2 {
        d - TOUR
    } else if d < -TOUR / 2 {
        d + TOUR
    } else {
        d
    }
}

/// Distance en mètres, sur une sphère, par la projection équirectangulaire à la latitude
/// moyenne : à moins de 0,1 % de la distance vraie entre deux points d'un trajet (quelques kilomètres) ;
/// fausse pour deux points lointains de part et d'autre d'un pôle.
pub fn distance_m(a: &Position, b: &Position) -> f64 {
    let dy = (i64::from(b.lat) - i64::from(a.lat)) as f64;
    let dx = ecart_lon(a.lon, b.lon) as f64
        * cosinus((i64::from(a.lat) + i64::from(b.lat)) as f64 / 2.0);
    (dx * dx + dy * dy).sqrt() * M_PAR_UNITE
}

/// Bornes comprises, en secondes Unix ; vide si `debut > fin`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fenetre {
    pub debut: u64,
    pub fin: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Periode {
    /// Depuis minuit, heure locale.
    Aujourdhui,
    /// De 12 h à 18 h, heure locale ; vide avant midi.
    ApresMidi,
    H72,
}

/// `decalage_s` : heure locale moins UTC à `maintenant`, donné par le téléphone (le jour d'un
/// changement d'heure, minuit est décalé d'une heure). `trajet_invalide` au-delà de ±18 h ou
/// d'une heure hors d'un u32.
pub fn fenetre(p: Periode, maintenant: u64, decalage_s: i32) -> Result<Fenetre> {
    if maintenant > u64::from(u32::MAX) || !(-DECALAGE_MAX_S..=DECALAGE_MAX_S).contains(&decalage_s)
    {
        return invalide();
    }
    let local = maintenant as i64 + i64::from(decalage_s);
    let minuit = local - local.rem_euclid(JOUR_S) - i64::from(decalage_s);
    let utc = |h: i64| (minuit + h * 3600).max(0) as u64;
    let fin = maintenant + AVANCE_MAX_S;
    Ok(match p {
        Periode::Aujourdhui => Fenetre { debut: utc(0), fin },
        Periode::ApresMidi => Fenetre {
            debut: utc(12),
            fin: fin.min(utc(18).saturating_sub(1)),
        },
        Periode::H72 => Fenetre {
            debut: (maintenant + 1).saturating_sub(DUREE_S),
            fin,
        },
    })
}

/// Trajet d'une personne, gardé sur le téléphone : au plus 72 h, heures croissantes.
#[derive(Default)]
pub struct Trajet {
    points: Vec<Position>,
}

impl Drop for Trajet {
    fn drop(&mut self) {
        self.points.zeroize();
    }
}

impl Trajet {
    pub fn new() -> Self {
        Self::default()
    }

    /// Relit un trajet gardé (à purger ensuite) ou enregistré (jamais purgé).
    pub fn lire(octets: &[u8]) -> Result<Self> {
        Ok(Trajet {
            points: lire(octets, POINTS_MAX)?,
        })
    }

    pub fn ecrire(&self) -> Zeroizing<Vec<u8>> {
        ecrire(&self.points)
    }

    pub fn points(&self) -> &[Position] {
        &self.points
    }

    /// Efface tout point de 72 h ou plus.
    pub fn purger(&mut self, maintenant: u64) {
        let n = self
            .points
            .partition_point(|p| u64::from(p.t) + DUREE_S <= maintenant);
        if n > 0 {
            let reste = self.points.split_off(n);
            self.points.zeroize();
            self.points = reste;
        }
    }

    /// Purge, puis ajoute un lot reçu ; rend le nombre de points gardés (un point de 72 h ou
    /// plus, ou trop imprécis, est écarté sans erreur). `trajet_invalide`, sans rien ajouter, si
    /// le lot est vide, trop long, hors du globe, en avance de plus de `AVANCE_MAX_S`, ou pas
    /// `INTERVALLE_S` après le point précédent (lot rejoué ou arrivé dans le désordre).
    pub fn ajouter(&mut self, lot: &[Position], maintenant: u64) -> Result<usize> {
        self.purger(maintenant);
        let Some(dernier) = lot.last() else {
            return invalide();
        };
        if lot.len() > LOT_MAX || u64::from(dernier.t) > maintenant.saturating_add(AVANCE_MAX_S) {
            return invalide();
        }
        suite(self.points.last().map(|p| p.t), lot)?;
        let avant = self.points.len();
        // Jamais de réallocation par `Vec` : elle laisserait une copie non effacée.
        if avant + lot.len() > self.points.capacity() {
            let mut neuf = Vec::with_capacity((avant + lot.len()).next_power_of_two());
            neuf.extend_from_slice(&self.points);
            self.points.zeroize();
            self.points = neuf;
        }
        self.points.extend(
            lot.iter()
                .filter(|p| u64::from(p.t) + DUREE_S > maintenant && p.precision <= PRECISION_MAX),
        );
        Ok(self.points.len() - avant)
    }

    pub fn dans(&self, f: Fenetre) -> &[Position] {
        let a = self.points.partition_point(|p| u64::from(p.t) < f.debut);
        let b = self.points.partition_point(|p| u64::from(p.t) <= f.fin);
        &self.points[a..b.max(a)]
    }

    /// Trajet enregistré : copie figée de la fenêtre, que la personne garde (chiffrée par
    /// l'app). Elle se relit par `Trajet::lire` et n'est plus jamais purgée. Ni signée ni datée
    /// par un tiers : elle ne prouve pas à elle seule où la personne était.
    pub fn figer(&self, f: Fenetre) -> Zeroizing<Vec<u8>> {
        ecrire(self.dans(f))
    }

    pub fn relecture(&self, f: Fenetre) -> Relecture {
        Relecture::new(self.dans(f))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SorteEtape {
    Deplacement(Mode),
    Arret,
    /// Plus de `TROU_S` sans point : on ne sait pas par où la personne est passée.
    SansDonnees,
}

/// Du point `debut` au point `fin` de la relecture ; deux étapes voisines partagent un point.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Etape {
    pub sorte: SorteEtape,
    pub debut: usize,
    pub fin: usize,
    /// Longueur du tracé simplifié ; 0 pour un arrêt ou un trou.
    pub distance_m: u32,
}

/// Où est le marqueur à un instant de la relecture.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Curseur {
    pub lat: i32,
    pub lon: i32,
    pub sorte: SorteEtape,
    pub etape: usize,
    /// Dernier point déjà passé : le trait plein va jusqu'à lui, puis jusqu'au marqueur.
    pub point: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Suivi {
    EnRoute,
    /// À l'arrêt depuis cette heure.
    Arrive {
        depuis: u32,
    },
    /// Dernier point, à cette heure, vieux de plus de `TROU_S`.
    SansNouvelles {
        depuis: u32,
    },
}

/// Trajet prêt à être dessiné et rejoué : tracé simplifié et étapes.
pub struct Relecture {
    points: Vec<Position>,
    etapes: Vec<Etape>,
}

impl Drop for Relecture {
    fn drop(&mut self) {
        self.points.zeroize();
    }
}

/// Sorte de chaque intervalle entre deux points voisins.
fn sortes(p: &[Position]) -> Vec<SorteEtape> {
    let n = p.len();
    let trou = |i: usize| u64::from(p[i + 1].t - p[i].t) > TROU_S;
    let mut s: Vec<SorteEtape> = (0..n.saturating_sub(1))
        .map(|i| match trou(i) {
            true => SorteEtape::SansDonnees,
            false => SorteEtape::Deplacement(p[i + 1].mode),
        })
        .collect();
    // Arrêts : depuis chaque point, la plus longue suite qui reste dans le rayon. Une suite
    // trop courte dure moins de `DUREE_ARRET_S`, donc moins de 18 points : coût linéaire.
    let mut i = 0;
    while i + 1 < n {
        let mut j = i;
        while j + 1 < n && !trou(j) && distance_m(&p[i], &p[j + 1]) <= RAYON_ARRET_M {
            j += 1;
        }
        if u64::from(p[j].t - p[i].t) >= DUREE_ARRET_S {
            s[i..j].fill(SorteEtape::Arret);
            i = j;
        } else {
            i += 1;
        }
    }
    // Un mode tenu moins de `MODE_MIN_S` prend celui du déplacement d'avant, sinon d'après.
    let mut i = 0;
    while i < s.len() {
        let j = i + s[i..].iter().take_while(|&&x| x == s[i]).count();
        let deplacement = |k: usize| matches!(s.get(k), Some(SorteEtape::Deplacement(_)));
        if deplacement(i) && u64::from(p[j].t - p[i].t) < MODE_MIN_S {
            if i > 0 && deplacement(i - 1) {
                let v = s[i - 1];
                s[i..j].fill(v);
            } else if deplacement(j) {
                let v = s[j];
                s[i..j].fill(v);
            }
        }
        i = j;
    }
    s
}

/// Douglas-Peucker : les points à garder, les deux bouts toujours. Écart mesuré au segment (pas
/// à la droite), pour garder le bout d'un aller-retour. Par blocs de `BLOC` points, dont les bouts
/// sont gardés : le pire cas (quadratique, un tracé fabriqué) reste court.
fn simplifier(p: &[Position]) -> Vec<bool> {
    let c = cosinus(f64::from(p[0].lat)) * M_PAR_UNITE;
    let mut xy: Vec<(f64, f64)> = p
        .iter()
        .map(|q| {
            (
                ecart_lon(p[0].lon, q.lon) as f64 * c,
                (i64::from(q.lat) - i64::from(p[0].lat)) as f64 * M_PAR_UNITE,
            )
        })
        .collect();
    let dernier = p.len() - 1;
    let mut garde = vec![false; p.len()];
    garde[dernier] = true;
    let mut pile: Vec<(usize, usize)> = (0..dernier)
        .step_by(BLOC)
        .map(|a| (a, (a + BLOC).min(dernier)))
        .collect();
    for &(a, _) in &pile {
        garde[a] = true;
    }
    while let Some((a, b)) = pile.pop() {
        let (ax, ay) = xy[a];
        let (dx, dy) = (xy[b].0 - ax, xy[b].1 - ay);
        let l2 = dx * dx + dy * dy;
        let (mut max, mut loin) = (TOLERANCE_M * TOLERANCE_M, None);
        for (i, &(x, y)) in xy.iter().enumerate().take(b).skip(a + 1) {
            let (px, py) = (x - ax, y - ay);
            let u = if l2 == 0.0 {
                0.0
            } else {
                ((px * dx + py * dy) / l2).clamp(0.0, 1.0)
            };
            let (ex, ey) = (px - u * dx, py - u * dy);
            let e2 = ex * ex + ey * ey;
            if e2 > max {
                (max, loin) = (e2, Some(i));
            }
        }
        if let Some(k) = loin {
            garde[k] = true;
            pile.push((a, k));
            pile.push((k, b));
        }
    }
    xy.zeroize();
    garde
}

/// `a + d × num / den`, arrondi au plus proche.
fn entre(a: i32, d: i64, num: i64, den: i64) -> i64 {
    i64::from(a) + (d * num + den / 2).div_euclid(den)
}

impl Relecture {
    /// `p` : heures croissantes (une fenêtre d'un `Trajet`).
    fn new(p: &[Position]) -> Self {
        let s = sortes(p);
        let mut points = Vec::with_capacity(p.len());
        points.extend(p.first());
        let mut etapes = Vec::new();
        let mut i = 0;
        while i < s.len() {
            let j = i + s[i..].iter().take_while(|&&x| x == s[i]).count();
            let debut = points.len() - 1;
            let mut distance = 0.0;
            if let SorteEtape::Deplacement(_) = s[i] {
                let garde = simplifier(&p[i..=j]);
                for (q, _) in p[i + 1..=j].iter().zip(&garde[1..]).filter(|(_, g)| **g) {
                    distance += distance_m(&points[points.len() - 1], q);
                    points.push(*q);
                }
            } else {
                points.push(p[j]);
            }
            etapes.push(Etape {
                sorte: s[i],
                debut,
                fin: points.len() - 1,
                distance_m: distance.round() as u32,
            });
            i = j;
        }
        Relecture { points, etapes }
    }

    /// Tracé simplifié : le chemin entier, à dessiner en transparence.
    pub fn points(&self) -> &[Position] {
        &self.points
    }

    pub fn etapes(&self) -> &[Etape] {
        &self.etapes
    }

    pub fn depart(&self) -> Option<&Position> {
        self.points.first()
    }

    /// Dernier point connu. L'adresse est cherchée par le téléphone, jamais par notre serveur.
    pub fn arrivee(&self) -> Option<&Position> {
        self.points.last()
    }

    /// État à l'heure `a` (maintenant, pour un trajet en cours). `None` sans point.
    pub fn suivi(&self, a: u64) -> Option<Suivi> {
        let dernier = self.points.last()?;
        Some(if a.saturating_sub(u64::from(dernier.t)) > TROU_S {
            Suivi::SansNouvelles { depuis: dernier.t }
        } else if let Some(e) = self.etapes.last()
            && e.sorte == SorteEtape::Arret
        {
            Suivi::Arrive {
                depuis: self.points[e.debut].t,
            }
        } else {
            Suivi::EnRoute
        })
    }

    /// Marqueur à l'heure `t`, entre le départ et l'arrivée compris ; `None` hors de là ou avec
    /// moins de deux points. En ligne droite entre deux points ; dans un trou, il reste sur le
    /// dernier point connu.
    pub fn a_l_instant(&self, t: u64) -> Option<Curseur> {
        let p = &self.points;
        if p.len() < 2 || t < u64::from(p[0].t) || t > u64::from(p[p.len() - 1].t) {
            return None;
        }
        let i = (p.partition_point(|q| u64::from(q.t) <= t) - 1).min(p.len() - 2);
        let etape = self.etapes.partition_point(|e| e.fin <= i);
        let sorte = self.etapes[etape].sorte;
        let (a, b) = (p[i], p[i + 1]);
        let fait = |lat, lon, point| Curseur {
            lat,
            lon,
            sorte,
            etape,
            point,
        };
        if t == u64::from(b.t) {
            return Some(fait(b.lat, b.lon, i + 1));
        }
        if sorte == SorteEtape::SansDonnees {
            return Some(fait(a.lat, a.lon, i));
        }
        let (num, den) = (t as i64 - i64::from(a.t), i64::from(b.t - a.t));
        let lat = entre(a.lat, i64::from(b.lat) - i64::from(a.lat), num, den);
        let lon = entre(a.lon, ecart_lon(a.lon, b.lon), num, den);
        let lon = match lon {
            l if l > TOUR / 2 => l - TOUR,
            l if l < -TOUR / 2 => l + TOUR,
            l => l,
        };
        Some(fait(lat as i32, lon as i32, i))
    }
}
