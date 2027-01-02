//! Un groupe de cinq appareils au hasard : entrées, départs, retraits, changements de clés, coupures et messages
//! croisés. La graine fixe le déroulé ; les clés, tirées par le moteur, n'y changent rien.
use super::*;
use shhdrop_salon::GesteGroupe;

const APPAREILS: usize = 5;
const TOURS: usize = 60;

/// SplitMix64.
struct Hasard(u64);

impl Hasard {
    fn sous(&mut self, n: usize) -> usize {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        ((z ^ (z >> 31)) % n as u64) as usize
    }
}

struct Ecrit {
    demande: u64,
    auteur: usize,
    texte: String,
    sejours: [usize; APPAREILS],
    invites: [usize; APPAREILS],
    /// Membres et invités que voyait l'auteur.
    vus: Vec<(usize, bool)>,
    /// Partis, retirés ou jamais invités, aussi chez A.
    hors: [bool; APPAREILS],
    manques: [u32; APPAREILS],
}

impl Monde {
    fn geste(&mut self, i: usize, g: Ik, geste: GesteGroupe) {
        self.demander_gestes(i, g, vec![geste]);
    }

    /// A, ses discussions et un groupe. L'app parcourt ses boîtes par identifiant : toujours dans cet ordre, pour que la
    /// graine suffise à rejouer un déroulé.
    fn range() -> (Self, Ik) {
        let place = |b: &IdBoite| usize::from(b[0] / 32);
        loop {
            let (mut m, boite) = Self::nouveau();
            if place(&boite) != 0 {
                continue;
            }
            for i in 2..APPAREILS {
                m.ajouter_ami(i, |b| place(b) == i - 1);
            }
            let (g, boite) = m.creer_groupe("0");
            if place(&boite) >= APPAREILS - 1 {
                return (m, g);
            }
        }
    }

    /// Traite `n` événements : un appareil au hasard, mais les siens dans l'ordre.
    fn avancer_au_hasard(&mut self, h: &mut Hasard, n: usize) {
        for _ in 0..n {
            let mut qui: Vec<usize> = self.file.iter().map(|x| x.0).collect();
            qui.sort_unstable();
            qui.dedup();
            if qui.is_empty() {
                return;
            }
            let i = qui[h.sous(qui.len())];
            let k = self.file.iter().position(|x| x.0 == i).unwrap();
            let (_, e) = self.file.remove(k).unwrap();
            self.traiter(i, e);
        }
    }

    fn laisser_passer(&mut self, ms: u64) {
        self.t += ms;
        for i in 0..self.apps.len() {
            if self.apps[i].reveil.is_some_and(|r| r <= self.t) {
                self.apps[i].reveil = None;
                self.file.push_back((i, Evenement::Heure));
            }
        }
    }

    fn vue(&self, i: usize, g: &Ik) -> Option<Vec<(usize, bool, bool)>> {
        self.apps[i].m.as_ref()?.fiche(g)?;
        Some(self.membres(i, *g))
    }
}

fn derouler(graine: u64) {
    eprintln!("graine {graine}");
    let mut h = Hasard(graine);
    let (mut m, g) = Monde::range();
    m.inviter_et_entrer(g, &[B, 2]);
    m.melange = true;
    let (mut sejours, mut invites) = ([0; APPAREILS], [0; APPAREILS]);
    let mut tues = [false; APPAREILS];
    let mut hors = [false, false, false, true, true];
    // Retours de A dans le groupe quand chacun l'a quitté.
    let mut quittes = [None; APPAREILS];
    let mut ecrits: Vec<Ecrit> = Vec::new();
    for tour in 0..TOURS {
        let i = h.sous(APPAREILS);
        let chef = m.vue(i, &g).is_some_and(|l| l.contains(&(i, true, true)));
        let geste = h.sous(12);
        eprintln!("{tour} : {i} fait {geste}, vu {:?}", m.vue(i, &g));
        match geste {
            0..5 => {
                if let Some(l) = m.vue(i, &g) {
                    let texte = format!("{tour} de {i}");
                    let chez_a = m.vue(A, &g).unwrap_or_default();
                    let chez_a: Vec<usize> = chez_a.iter().map(|x| x.0).collect();
                    let demande = m.demander_d_ecrire(i, g, &texte);
                    ecrits.push(Ecrit {
                        demande,
                        auteur: i,
                        texte,
                        sejours,
                        invites,
                        vus: l.iter().map(|x| (x.0, x.2)).collect(),
                        hors: std::array::from_fn(|j| hors[j] && !chez_a.contains(&j)),
                        manques: std::array::from_fn(|j| m.apps[j].manques),
                    });
                }
            }
            5 | 6 => {
                let absents: Vec<usize> = match m.vue(A, &g) {
                    Some(l) => (1..APPAREILS)
                        .filter(|j| l.iter().all(|x| x.0 != *j))
                        .collect(),
                    None => vec![],
                };
                if !absents.is_empty() {
                    let j = absents[h.sous(absents.len())];
                    (sejours[j], invites[j], hors[j]) = (sejours[j] + 1, invites[j] + 1, false);
                    m.geste(A, g, GesteGroupe::Inviter(ik(j as u8 + 1)))
                }
            }
            7 if i != A && m.vue(i, &g).is_some() => {
                (sejours[i], hors[i]) = (sejours[i] + 1, true);
                quittes[i] = Some(m.apps[A].manques);
                m.ev(i, |demande| Evenement::QuitterGroupe { demande, ik: g });
            }
            8 => {
                let j = 1 + h.sous(APPAREILS - 1);
                if m.vue(A, &g).is_some_and(|l| l.iter().any(|x| x.0 == j)) {
                    (sejours[j], hors[j]) = (sejours[j] + 1, true);
                    m.geste(A, g, GesteGroupe::Retirer(ik(j as u8 + 1)))
                }
            }
            9 if chef => m.geste(i, g, GesteGroupe::Renommer(tour.to_string())),
            9 => {
                let nommer = GesteGroupe::Nommer {
                    ik: ik(i as u8 + 1),
                    administrateur: true,
                };
                m.geste(A, g, nommer);
            }
            10 => match m.apps[i].en_ligne {
                true => m.hors_ligne(i),
                false => {
                    m.apps[i].en_ligne = true;
                    m.ev(i, |_| Evenement::ReseauRevenu);
                }
            },
            _ => {
                tues[i] = true;
                m.tuer(i);
                m.file.retain(|x| x.0 != i);
                m.ouvrir(i);
            }
        }
        for (j, sejour) in sejours.iter_mut().enumerate().skip(1) {
            if m.invitation(j).is_some() && m.vue(j, &g).is_none() && h.sous(3) == 0 {
                // Un message d'avant, écrit sans savoir qu'il était retiré, ne compte plus.
                *sejour += 1;
                m.accepter_invitation(j);
            }
        }
        if h.sous(4) == 0 {
            m.laisser_passer([1_000, MINUTE, HEURE][h.sous(3)]);
        }
        let n = h.sous(30);
        m.avancer_au_hasard(&mut h, n);
    }
    m.melange = false;
    m.vider();
    for i in 0..APPAREILS {
        m.en_ligne(i);
    }
    m.avancer(3 * HEURE);

    let attendu = m.vue(A, &g).unwrap();
    let mut partis = Vec::new();
    let mut presents: Vec<usize> = attendu.iter().filter(|x| x.2).map(|x| x.0).collect();
    for (i, quitte) in quittes.iter().enumerate() {
        match presents.contains(&i) {
            true => {
                // Départ dit pendant que A était dans une copie à part : A ne l'a pas lu, et sait qu'il en manque.
                if quitte.is_some_and(|n| n < m.apps[A].manques) && m.vue(i, &g).is_none() {
                    partis.push(i);
                    continue;
                }
                assert_eq!(m.vue(i, &g).as_ref(), Some(&attendu), "chez {i}");
                assert_eq!(m.fiche(i, g).nom, m.fiche(A, g).nom, "chez {i}");
            }
            false => assert_eq!(m.vue(i, &g), None, "chez {i}"),
        }
    }
    presents.retain(|i| !partis.contains(i));
    for i in &presents {
        let autres: Vec<usize> = presents.iter().copied().filter(|j| j != i).collect();
        m.dire_a(*i, g, &autres, &format!("fin de {i}"));
    }
    for e in &ecrits {
        for j in (0..APPAREILS).filter(|j| *j != e.auteur) {
            let n = m.lu(j, g, &e.texte).len();
            let meme = |i: usize| e.sejours[i] == sejours[i] && presents.contains(&i);
            let quoi = format!("« {} » chez {j}, {n} fois", e.texte);
            // App tuée entre la remise d'un message et son rangement, ou membre parti puis revenu : remis de nouveau,
            // l'historique le reconnaît.
            assert!(n <= 1 || tues[j] || e.sejours[j] != sejours[j], "{quoi}");
            // Refusé, l'auteur le voit ; revenu d'une copie à part, il l'apprend, comme le lecteur.
            let pris = match m.apps[e.auteur].reponses.get(&e.demande) {
                Some(Ok(Some(id))) => m.remise(e.auteur, id) != Remise::RefuseBoite,
                _ => false,
            };
            let dit = [j, e.auteur]
                .iter()
                .any(|i| m.apps[*i].manques > e.manques[*i]);
            if pris && !dit && e.vus.contains(&(j, true)) && meme(j) && meme(e.auteur) {
                assert!(n > 0, "{quoi}");
            }
            if e.hors[j] && e.vus.iter().all(|x| x.0 != j) && e.invites[j] == invites[j] {
                assert_eq!(n, 0, "{quoi}");
            }
        }
    }
}

/// `GRAINE=n` rejoue un déroulé, `GRAINES=n` en essaie davantage.
#[test]
fn groupe_au_hasard() {
    let lire = |nom| std::env::var(nom).ok().and_then(|v: String| v.parse().ok());
    match lire("GRAINE") {
        Some(graine) => derouler(graine),
        None => (0..lire("GRAINES").unwrap_or(12)).for_each(derouler),
    }
}
