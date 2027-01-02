//! Lien d'un groupe (`src/conversations/liens.rs`), contre le même faux serveur, aux règles de
//! `server/internal/boites/lien_groupe.go`.
use super::*;
use shhdrop_messagerie::conversations::liens::Evenement as E;
use shhdrop_messagerie::protocole;
use shhdrop_salon::{GesteGroupe, Graine, LienPose, TAILLE_DEMANDE_GROUPE, TAILLE_REPONSE_GROUPE};

const C: usize = 2;
const D: usize = 3;
const JOUR: u64 = 24 * HEURE;
const DEMANDE: u8 = 0x1B;
const ATTENTE: u8 = 0x1A;
const REPONDRE: u8 = 0x18;
const PREUVE: &[u8] = b"preuve";

type Lien = Zeroizing<[u8; 16]>;

#[derive(Default)]
pub struct Liens {
    /// Empreinte du lien → groupe, fin, pour une personne, accueil (vide : déjà servi).
    poses: BTreeMap<[u8; 32], (IdBoite, u32, bool, Vec<u8>)>,
    /// Empreinte de qui demande → groupe, marque, heure, demande ou réponse.
    pub demandes: BTreeMap<[u8; 32], (IdBoite, u64, u64, Vec<u8>)>,
    marque: u64,
    /// Dernière demande reçue, pour la rejouer.
    derniere: Vec<u8>,
    /// Serveur menteur : une page pleine de plus, toujours ; pages rendues.
    sans_fin: Option<u32>,
}

impl Serveur {
    fn par_lien(&self, jeton: &[u8], heure: u64) -> Option<(IdBoite, &[u8])> {
        let h = protocole::empreinte_lien(jeton.try_into().unwrap());
        let (b, fin, _, a) = self.liens.poses.get(&h)?;
        (u64::from(*fin) > heure && !a.is_empty()).then_some((*b, a))
    }

    /// Données, ou code du refus.
    fn lien(&mut self, entier: &[u8], heure: u64) -> Result<Vec<u8>, u8> {
        let (membre, m) = au_nom(entier);
        let corps = &m[17..];
        self.liens.demandes.retain(|_, d| d.2 + 7 * 24 > heure);
        match m[0] {
            ATTENTE if corps.len() == 33 => {
                let l = empreinte_lecteur(corps[1..].try_into().unwrap());
                let (.., o) = self.liens.demandes.get(&l).ok_or(1)?;
                let lue = o.len() == TAILLE_REPONSE_GROUPE;
                return Ok(if lue { o.clone() } else { vec![] });
            }
            ATTENTE => return Ok(self.par_lien(corps, heure).ok_or(1)?.1.to_vec()),
            DEMANDE => {
                self.liens.derniere = m.to_vec();
                let (boite, _) = self.par_lien(&corps[..32], heure).ok_or(1)?;
                let l: [u8; 32] = corps[32..64].try_into().unwrap();
                let autres = self.liens.demandes.iter().filter(|(x, d)| {
                    **x != l && d.0 == boite && d.3.len() == TAILLE_DEMANDE_GROUPE
                });
                if self.boites[&boite].lecteurs.contains_key(&l) {
                    return Err(8);
                }
                if autres.count() >= 100 {
                    return Err(11);
                }
                let demande = &corps[64..64 + TAILLE_DEMANDE_GROUPE];
                let suite = &corps[64 + TAILLE_DEMANDE_GROUPE..];
                let n = 2 + usize::from(u16::from_be_bytes(suite[..2].try_into().unwrap()));
                assert_eq!(&suite[2..n], PREUVE);
                assert!(suite.len() > n, "sans jeton");
                let h = protocole::empreinte_lien(corps[..32].try_into().unwrap());
                let pose = self.liens.poses.get_mut(&h).unwrap();
                if pose.2 {
                    pose.3.clear();
                }
                self.liens.marque += 1;
                let d = (boite, self.liens.marque, heure, demande.to_vec());
                self.liens.demandes.insert(l, d);
                return Ok(vec![]);
            }
            _ => {}
        }
        let boite = boite_de(corps[..32].try_into().unwrap());
        let corps = &corps[32..];
        let x = self.boites.get(&boite).ok_or(1)?;
        if x.groupe.is_none() || !x.administre(&membre.unwrap()) {
            return Err(1);
        }
        match m[0] {
            0x14 => {
                assert_eq!((corps[0], corps.len()), (3, 9));
                let apres = u64::from_be_bytes(corps[1..].try_into().unwrap());
                if let Some(n) = &mut self.liens.sans_fin {
                    *n += 1;
                    assert!(*n < 1_000, "lecture sans fin");
                    let une = |i: u64| {
                        [
                            &(apres + i).to_be_bytes()[..],
                            &[7; 32],
                            &[1; TAILLE_DEMANDE_GROUPE],
                        ]
                        .concat()
                    };
                    return Ok((1..=5).flat_map(une).collect());
                }
                let l = self.liens.demandes.iter().filter(|(_, d)| {
                    d.0 == boite && d.1 > apres && d.3.len() == TAILLE_DEMANDE_GROUPE
                });
                let mut l: Vec<_> = l.collect();
                l.sort_by_key(|(_, d)| d.1);
                let l = l.into_iter().take(5);
                Ok(
                    l.flat_map(|(l, d)| [&d.1.to_be_bytes()[..], l, &d.3].concat())
                        .collect(),
                )
            }
            0x17 if corps[0] == 0 => {
                let gardes = corps[1..].as_chunks::<32>().0;
                assert!(gardes.len() <= 20);
                let garde = |h: &[u8; 32], p: &(IdBoite, u32, bool, Vec<u8>)| {
                    p.0 != boite || p.3.is_empty() || gardes.contains(h)
                };
                self.liens.poses.retain(|h, p| garde(h, p));
                Ok(vec![])
            }
            0x17 => {
                let corps = &corps[1..];
                let fin = u32::from_be_bytes(corps[32..36].try_into().unwrap());
                let h = u32::try_from(heure).unwrap();
                let (seul, accueil) = (corps[36] == 1, corps[37..].to_vec());
                let bon = fin > h && fin <= h + if seul { 7 } else { 30 } * 24 + 1;
                if !bon || accueil.len() % 4096 != 0 || accueil.len() > 32_768 {
                    return Err(8);
                }
                let h = corps[..32].try_into().unwrap();
                let servi = |p: &(IdBoite, u32, bool, Vec<u8>)| p.3.is_empty();
                if !self.liens.poses.get(&h).is_some_and(servi) {
                    self.liens.poses.insert(h, (boite, fin, seul, accueil));
                }
                Ok(vec![])
            }
            _ => {
                let l: [u8; 32] = corps[..32].try_into().unwrap();
                if corps.len() == 32 {
                    self.liens.demandes.remove(&l);
                    return Ok(vec![]);
                }
                assert_eq!(corps.len(), 32 + TAILLE_REPONSE_GROUPE);
                if !x.lecteurs.contains_key(&l) {
                    return Err(8);
                }
                let d = self.liens.demandes.get_mut(&l).ok_or(8)?;
                d.3 = corps[32..].to_vec();
                d.2 = heure;
                Ok(vec![])
            }
        }
    }
}

impl Monde {
    pub fn du_lien(&mut self, i: usize, entier: &[u8]) {
        let (_, m) = au_nom(entier);
        *self.serveur.vues.entry(m[0]).or_default() += 1;
        let heure = (T0 + self.t) / HEURE;
        let r = match self.serveur.requetes.get(&m[0]) {
            Some(Retenue::Echec) => {
                // Arrivée, sans que l'app le sache.
                let _ = self.serveur.lien(entier, heure);
                return self.couper(i, 1006);
            }
            Some(Retenue::Pleine) => Err(2),
            Some(_) => Err(1),
            None => self.serveur.lien(entier, heure),
        };
        let id = &m[1..17];
        self.envoyer_a(
            i,
            match r {
                Ok(d) => [&[0x87][..], id, &d].concat(),
                Err(code) => [&[0x83][..], id, &[code]].concat(),
            },
        );
    }

    fn lier(&mut self, i: usize, e: impl FnOnce(u64) -> E) -> Option<Result<Option<Id>, Erreur>> {
        let d = self.ev(i, |demande| Evenement::Lien(e(demande)));
        self.apps[i].reponses.get(&d).copied()
    }

    /// Pour plusieurs personnes.
    fn poser(&mut self, i: usize, ik: Ik, jours: u16) -> Result<Lien, Erreur> {
        self.poser_pour(i, ik, jours, false)
    }

    fn poser_pour(&mut self, i: usize, ik: Ik, jours: u16, seul: bool) -> Result<Lien, Erreur> {
        let d = self.ev(i, |demande| {
            Evenement::Lien(E::Poser {
                demande,
                ik,
                jours,
                seul,
            })
        });
        self.apps[i].p4.liens[&d].clone()
    }

    fn couper_lien(&mut self, i: usize, ik: Ik, lien: &Lien) -> Result<(), Erreur> {
        let lien = lien.clone();
        let r = self.lier(i, |demande| E::Couper { demande, ik, lien });
        r.unwrap().map(|_| ())
    }

    fn liens(&self, i: usize, g: Ik) -> Vec<Lien> {
        let l = self.moteur(i).liens_groupe(&g);
        l.into_iter().map(|l| l.lien).collect()
    }

    fn ouvrir_lien(&mut self, i: usize, lien: &Lien) -> Result<(Ik, String), Erreur> {
        let lien = lien.clone();
        let d = self.ev(i, |demande| Evenement::Lien(E::Ouvrir { demande, lien }));
        self.apps[i].p4.accueils[&d].clone()
    }

    fn demander_entree(&mut self, i: usize, lien: &Lien) -> Result<(), Erreur> {
        let lien = lien.clone();
        let entree = vec![i as u8; 9];
        let r = self.lier(i, |demande| E::Demander {
            demande,
            lien,
            entree,
            preuve: PREUVE.to_vec(),
        });
        r.unwrap().map(|_| ())
    }

    /// Lignes et auteurs des demandes vues par `i`.
    fn attendent(&self, i: usize, g: Ik) -> Vec<([u8; 32], Ik)> {
        let l = self.moteur(i).demandes_groupe(&g);
        l.map(|(l, d)| (*l, d.0.ik)).collect()
    }

    /// Liens par lesquels arrivent les demandes vues par `i`.
    fn amenees(&self, i: usize, g: Ik) -> Vec<Lien> {
        let l = self.moteur(i).demandes_groupe(&g);
        l.map(|(_, d)| d.1.clone()).collect()
    }

    fn repondre(&mut self, i: usize, ik: Ik, l: [u8; 32], oui: bool) -> Result<(), Erreur> {
        let r = self.lier(i, |demande| E::Repondre {
            demande,
            ik,
            l,
            oui,
        });
        r.unwrap().map(|_| ())
    }

    fn devant(&mut self, i: usize) {
        self.ev(i, |_| Evenement::PremierPlan);
    }

    /// A et B dans le groupe, B sans droit ; C, dehors ; lien posé par A.
    fn lie(n: usize) -> (Self, Ik, IdBoite, Lien) {
        let mut m = Self::etoile(n);
        let (g, boite) = m.creer_groupe("Vacances");
        m.inviter_et_entrer(g, &[B]);
        let lien = m.poser(A, g, 7).unwrap();
        (m, g, boite, lien)
    }

    fn presents(&self, i: usize, g: Ik) -> usize {
        let f = self.moteur(i).fiche(&g).unwrap();
        f.membres.iter().filter(|m| m.pseudo.is_some()).count()
    }

    /// Demandes en attente gardées par `i` : une seule forme d'enregistrement.
    fn gardees(&self, i: usize) -> usize {
        let l = self.apps[i].disque.values();
        l.filter(|(_, o)| serde_json::from_slice::<Value>(o).unwrap()["demande_groupe"].is_array())
            .count()
    }
}

#[test]
fn demande_acceptee_par_le_lien() {
    let (mut m, g, _, lien) = Monde::lie(3);
    assert_eq!(m.ouvrir_lien(C, &lien), Ok((g, "Vacances".into())));
    assert_eq!(m.gardees(C), 0, "regarder ne demande rien");
    m.demander_entree(C, &lien).unwrap();
    assert_eq!(
        m.moteur(C).demandes_faites().collect::<Vec<_>>(),
        [(&g, "Vacances")]
    );
    assert!(m.attendent(A, g).is_empty());
    m.devant(A);
    let [(l, qui)] = m.attendent(A, g)[..] else {
        panic!()
    };
    assert_eq!(qui, ik(3));
    assert!(m.attendent(B, g).is_empty(), "B n'administre pas");

    m.repondre(A, g, l, true).unwrap();
    assert!(m.attendent(A, g).is_empty());
    assert!(m.moteur(C).fiche(&g).is_none());
    m.devant(C);
    assert_eq!((m.presents(C, g), m.presents(A, g)), (3, 3));
    assert_eq!(m.gardees(C), 0);
    assert!(m.serveur.liens.demandes.is_empty());
    m.dire_a(C, g, &[A, B], "par le lien");
    m.dire_a(A, g, &[B, C], "bienvenue");
    assert!(matches!(
        m.demander_entree(C, &lien),
        Err(Erreur::DejaMembre)
    ));
    assert!(matches!(
        m.demander_entree(B, &lien),
        Err(Erreur::DejaMembre)
    ));
}

/// Sans rien faire : l'administrateur et qui demande relisent d'eux-mêmes.
#[test]
fn relus_app_ouverte() {
    let (mut m, g, _, lien) = Monde::lie(3);
    m.demander_entree(C, &lien).unwrap();
    m.avancer(11 * MINUTE);
    let l = m.attendent(A, g)[0].0;
    m.repondre(A, g, l, true).unwrap();
    m.avancer(11 * MINUTE);
    assert_eq!(m.presents(A, g), 3);
}

#[test]
fn demande_refusee() {
    let (mut m, g, _, lien) = Monde::lie(3);
    m.demander_entree(C, &lien).unwrap();
    m.devant(A);
    let l = m.attendent(A, g)[0].0;
    m.repondre(A, g, l, false).unwrap();
    assert!(m.attendent(A, g).is_empty());
    m.devant(C);
    assert_eq!(
        (m.moteur(C).demandes_faites().count(), m.gardees(C)),
        (0, 0)
    );
    // Une seconde demande est encore possible.
    m.demander_entree(C, &lien).unwrap();
    m.devant(A);
    assert_eq!(m.attendent(A, g).len(), 1);
}

#[test]
fn demande_sans_reponse() {
    let (mut m, _, _, lien) = Monde::lie(3);
    m.demander_entree(C, &lien).unwrap();
    m.avancer(8 * JOUR);
    assert_eq!(
        (m.moteur(C).demandes_faites().count(), m.gardees(C)),
        (0, 0)
    );
}

/// Deux liens à la fois : chaque demande dit le sien ; supprimé, un lien ne mène plus nulle part, l'autre reste, et les
/// demandes déjà là aussi.
#[test]
fn plusieurs_liens() {
    let (mut m, g, _, un) = Monde::lie(4);
    let deux = m.poser(A, g, 30).unwrap();
    let vus = m.moteur(A).liens_groupe(&g);
    let fins = vus.iter().map(|l| u64::from(l.fin) - T0 / HEURE);
    assert_eq!(fins.collect::<Vec<_>>(), [7 * 24, 30 * 24]);
    assert!(vus.iter().all(|l| !l.seul));
    assert_eq!(m.liens(A, g), [un.clone(), deux.clone()]);
    assert_eq!(m.serveur.liens.poses.len(), 2);

    m.demander_entree(C, &un).unwrap();
    m.demander_entree(D, &deux).unwrap();
    m.devant(A);
    let l = m.attendent(A, g);
    let mut par: Vec<_> = l.iter().map(|x| x.1).zip(m.amenees(A, g)).collect();
    par.sort_by_key(|x| x.0 != ik(3));
    assert_eq!(par, [(ik(3), un.clone()), (ik(4), deux.clone())]);

    m.couper_lien(A, g, &un).unwrap();
    m.couper_lien(A, g, &un).unwrap();
    assert!(matches!(m.ouvrir_lien(D, &un), Err(Erreur::LienInconnu)));
    assert_eq!(m.ouvrir_lien(D, &deux).unwrap().0, g);
    assert_eq!(m.liens(A, g), [deux]);
    m.devant(A);
    for (l, _) in m.attendent(A, g) {
        m.repondre(A, g, l, true).unwrap();
    }
    m.devant(C);
    m.devant(D);
    assert_eq!(m.presents(A, g), 4);
    for (jours, seul) in [(0, false), (1, false), (0, true), (30, true)] {
        let r = m.poser_pour(A, g, jours, seul);
        assert!(matches!(r, Err(Erreur::Refuse)), "{jours}, {seul}");
    }
}

/// 20 au plus, des deux sortes ; un lien fini laisse sa place au suivant.
#[test]
fn vingt_liens() {
    let (mut m, g, _, _) = Monde::lie(3);
    let fin = u32::try_from(T0 / HEURE).unwrap() + 7 * 24;
    let pose = |n: u8| {
        GesteGroupe::Lien(LienPose {
            graine: Graine::new([n; 32]),
            fin,
            seul: n % 2 == 0,
        })
    };
    m.gerer(A, g, (1..20).map(pose).collect()).unwrap();
    assert!(matches!(m.poser(A, g, 7), Err(Erreur::TropDeLiens)));
    assert_eq!((m.liens(A, g).len(), m.serveur.liens.poses.len()), (20, 20));
    m.avancer(7 * JOUR);
    let neuf = m.poser(A, g, 7).unwrap();
    assert_eq!(m.liens(A, g), [neuf]);
    assert_eq!(m.serveur.liens.poses.len(), 1);
}

/// Créé puis supprimé hors ligne : rien ne reste au serveur.
#[test]
fn lien_cree_et_coupe_hors_ligne() {
    let (mut m, g, _, _) = Monde::lie(3);
    m.hors_ligne(A);
    let neuf = m.poser(A, g, 7).unwrap();
    m.couper_lien(A, g, &neuf).unwrap();
    m.en_ligne(A);
    m.avancer(HEURE);
    assert!(m.ouvrir_lien(C, &neuf).is_err());
    assert_eq!((m.liens(A, g).len(), m.serveur.liens.poses.len()), (1, 1));
}

/// Pour une personne : la première demande le tue au serveur, puis à l'écran des administrateurs ; les autres liens
/// restent.
#[test]
fn lien_pour_une_personne() {
    let (mut m, g, _, plusieurs) = Monde::lie(4);
    let un = m.poser_pour(A, g, 7, true).unwrap();
    let deux = m.poser_pour(A, g, 7, true).unwrap();
    m.demander_entree(C, &un).unwrap();
    assert!(matches!(
        m.demander_entree(D, &un),
        Err(Erreur::LienInconnu)
    ));
    // Le nom change avant que l'administrateur lise : l'accueil reposé ne le ranime pas.
    m.gerer(A, g, vec![GesteGroupe::Renommer("Été".into())])
        .unwrap();
    assert!(m.ouvrir_lien(D, &un).is_err());
    m.devant(A);
    assert_eq!(m.amenees(A, g), [un]);
    assert_eq!(m.liens(A, g), [plusieurs.clone(), deux.clone()]);
    m.demander_entree(D, &deux).unwrap();
    m.devant(A);
    let l = m.attendent(A, g);
    assert_eq!(l.len(), 2);
    assert_eq!(m.liens(A, g), [plusieurs]);
    for (l, _) in l {
        m.repondre(A, g, l, true).unwrap();
    }
    m.devant(C);
    m.devant(D);
    assert_eq!(m.presents(A, g), 4);
}

/// Renommé : tous les accueils sont refaits. Fini : il ne mène plus nulle part.
#[test]
fn lien_fini_et_nom_change() {
    let (mut m, g, _, court) = Monde::lie(3);
    let long = m.poser(A, g, 30).unwrap();
    m.gerer(A, g, vec![GesteGroupe::Renommer("Été".into())])
        .unwrap();
    for l in [&court, &long] {
        assert_eq!(m.ouvrir_lien(C, l).unwrap().1, "Été");
    }
    m.avancer(7 * JOUR);
    assert!(matches!(m.ouvrir_lien(C, &court), Err(Erreur::LienInconnu)));
    assert_eq!(m.ouvrir_lien(C, &long).unwrap().0, g);
}

/// Une app modifiée : un membre sans droit ne change ni le lien ni les demandes ; une demande rejouée, recopiée
/// ou inventée n'ouvre rien.
#[test]
fn app_modifiee() {
    let (mut m, g, boite, lien) = Monde::lie(4);
    assert!(m.poser(B, g, 7).is_err() && m.couper_lien(B, g, &lien).is_err());
    assert!(m.liens(B, g).is_empty());
    m.demander_entree(C, &lien).unwrap();
    m.devant(A);
    let l = m.attendent(A, g)[0].0;
    assert!(m.repondre(B, g, l, true).is_err());
    assert!(m.repondre(A, g, [7; 32], true).is_err());

    // D remet la demande de C sous sa propre ligne : illisible, refusée d'office.
    let (.., demande) = m.serveur.liens.demandes[&l].clone();
    m.serveur
        .liens
        .demandes
        .insert([9; 32], (boite, 99, T0 / HEURE, demande));
    m.serveur.liens.demandes.insert(
        [8; 32],
        (boite, 98, T0 / HEURE, vec![3; TAILLE_DEMANDE_GROUPE]),
    );
    m.devant(A);
    assert_eq!(m.attendent(A, g), [(l, ik(3))]);
    assert_eq!(m.serveur.liens.demandes.keys().collect::<Vec<_>>(), [&l]);

    // Acceptée, entrée, puis rejouée par le serveur : C est là, rien ne revient.
    m.repondre(A, g, l, true).unwrap();
    m.devant(C);
    let rejouee = m.serveur.liens.derniere.clone();
    m.serveur.lien(&rejouee, T0 / HEURE).unwrap();
    m.devant(A);
    assert!(m.attendent(A, g).is_empty() && m.serveur.liens.demandes.is_empty());
    // Retiré, puis rejouée : au plus une demande à juger, jamais une entrée.
    m.gerer(A, g, vec![GesteGroupe::Retirer(ik(3))]).unwrap();
    m.serveur.lien(&rejouee, T0 / HEURE).unwrap();
    m.devant(A);
    assert_eq!((m.attendent(A, g).len(), m.presents(A, g)), (1, 2));
}

/// Un administrateur retiré ne pose plus, ne lit plus, n'accepte plus.
#[test]
fn administrateur_retire() {
    let (mut m, g, _, lien) = Monde::lie(3);
    let nommer = |n, administrateur| GesteGroupe::Nommer {
        ik: ik(n),
        administrateur,
    };
    m.gerer(A, g, vec![nommer(2, true)]).unwrap();
    m.demander_entree(C, &lien).unwrap();
    m.devant(B);
    let l = m.attendent(B, g)[0].0;
    assert_eq!(m.liens(B, g), std::slice::from_ref(&lien));
    m.gerer(A, g, vec![nommer(2, false)]).unwrap();
    assert!(m.repondre(B, g, l, true).is_err());
    assert!(m.couper_lien(B, g, &lien).is_err());
    m.devant(B);
    assert!(m.attendent(B, g).is_empty());
    assert!(m.liens(B, g).is_empty());

    // Accepté par B juste avant que son retrait passe : sa réponse ne part pas, la demande reste à juger.
    m.gerer(A, g, vec![nommer(2, true)]).unwrap();
    m.devant(B);
    m.hors_ligne(B);
    m.ev(B, |demande| {
        Evenement::Lien(E::Repondre {
            demande,
            ik: g,
            l,
            oui: true,
        })
    });
    m.gerer(A, g, vec![GesteGroupe::Retirer(ik(2))]).unwrap();
    m.en_ligne(B);
    m.avancer(HEURE);
    m.devant(C);
    assert!(m.moteur(C).fiche(&g).is_none());
    m.devant(A);
    assert_eq!((m.attendent(A, g).len(), m.presents(A, g)), (1, 1));
}

#[test]
fn trop_de_demandes() {
    let (mut m, g, boite, lien) = Monde::lie(3);
    for n in 0..100 {
        let d = (boite, n + 1, T0 / HEURE, vec![1; TAILLE_DEMANDE_GROUPE]);
        m.serveur.liens.demandes.insert([n as u8; 32], d);
    }
    m.serveur.liens.marque = 100;
    assert!(matches!(
        m.demander_entree(C, &lien),
        Err(Erreur::TropDeDemandes)
    ));
    assert_eq!(m.gardees(C), 0);
    // Toutes les pages sont lues ; les fausses demandes rendent leurs places.
    m.devant(A);
    m.avancer(HEURE);
    assert!(m.serveur.liens.demandes.is_empty());
    m.demander_entree(C, &lien).unwrap();
    m.devant(A);
    assert_eq!(m.attendent(A, g).len(), 1);
}

#[test]
fn demandes_sans_fin() {
    let (mut m, ..) = Monde::lie(3);
    m.serveur.liens.sans_fin = Some(0);
    m.devant(A);
    m.avancer(60_000);
    let n = m.serveur.liens.sans_fin.unwrap();
    assert!((40..100).contains(&n), "{n}");
}

/// Invités compris, un groupe plein n'accepte plus ; une place rendue, si.
#[test]
fn groupe_plein() {
    let (mut m, g, _, lien) = Monde::lie(3);
    let par = ik(1);
    let admis = |n: u8| GesteGroupe::Admettre {
        ik: ik(n),
        acces: [n; 32],
        par,
    };
    m.gerer(A, g, (4..=201).map(admis).collect()).unwrap();
    m.demander_entree(C, &lien).unwrap();
    m.devant(A);
    let l = m.attendent(A, g)[0].0;
    assert!(matches!(m.repondre(A, g, l, true), Err(Erreur::CanalPlein)));
    m.gerer(A, g, vec![GesteGroupe::Retirer(ik(4))]).unwrap();
    m.repondre(A, g, l, true).unwrap();
    m.devant(C);
    assert_eq!(m.presents(A, g), 3);
}

/// Réponse du serveur perdue : la demande est peut-être là, on l'attend ; refaite, l'ancienne réponse s'ouvre encore.
#[test]
fn demande_coupee_puis_refaite() {
    let (mut m, g, _, lien) = Monde::lie(3);
    m.retenir(DEMANDE, Retenue::Echec);
    assert!(matches!(m.demander_entree(C, &lien), Err(Erreur::Reseau)));
    m.serveur.requetes.clear();
    m.avancer(MINUTE);
    assert_eq!(m.moteur(C).demandes_faites().count(), 1);
    m.rouvrir(C);
    m.demander_entree(C, &lien).unwrap();
    m.devant(A);
    let l = m.attendent(A, g)[0].0;
    m.repondre(A, g, l, true).unwrap();
    // Refusée parce que déjà dans la liste : la première réponse vaut toujours.
    let _ = m.demander_entree(C, &lien);
    m.devant(C);
    assert_eq!(m.presents(A, g), 3);
}

/// La réponse de l'administrateur n'arrive pas du premier coup.
#[test]
fn reponse_reprise() {
    for mode in [Retenue::Echec, Retenue::Pleine, Retenue::Inconnue] {
        let (mut m, g, _, lien) = Monde::lie(3);
        m.demander_entree(C, &lien).unwrap();
        m.devant(A);
        let l = m.attendent(A, g)[0].0;
        m.retenir(REPONDRE, mode);
        m.repondre(A, g, l, true).unwrap();
        m.ouvrir(A);
        m.serveur.requetes.clear();
        m.avancer(5 * MINUTE);
        m.devant(C);
        assert_eq!(m.presents(A, g), 3);
    }
}

/// App tuée avant chacun de ses rangements, puis rouverte, de chaque côté.
#[test]
fn coupee_partout() {
    for n in 1.. {
        let (mut m, g, boite, lien) = Monde::lie(3);
        m.apps[C].tuer_au_rangement = Some(n);
        let demande = |m: &mut Monde, i| {
            let lien = lien.clone();
            m.ev(i, |demande| {
                Evenement::Lien(E::Demander {
                    demande,
                    lien,
                    entree: vec![],
                    preuve: PREUVE.to_vec(),
                })
            });
        };
        demande(&mut m, C);
        if m.apps[C].m.is_none() {
            m.ouvrir(C);
            demande(&mut m, C);
        }
        m.devant(A);
        let l = m.attendent(A, g)[0].0;
        m.apps[A].tuer_au_rangement = Some(n);
        m.ev(A, |demande| {
            Evenement::Lien(E::Repondre {
                demande,
                ik: g,
                l,
                oui: true,
            })
        });
        m.avancer(2 * MINUTE);
        m.devant(C);
        m.avancer(2 * MINUTE);
        let mut tues = 0;
        while let Some(i) = [A, C].into_iter().find(|i| m.apps[*i].m.is_none()) {
            tues += 1;
            m.ouvrir(i);
            m.avancer(20 * MINUTE);
        }
        for i in [A, C] {
            m.apps[i].tuer_au_rangement = None;
        }
        // Tuée avant d'avoir gardé son oui : la demande attend toujours.
        if let Some((l, _)) = m.attendent(A, g).first().copied() {
            assert_eq!(n, 1);
            m.repondre(A, g, l, true).unwrap();
            m.avancer(20 * MINUTE);
        }
        assert_eq!((m.presents(A, g), m.gardees(C)), (3, 0), "{n}");
        m.dire_a(C, g, &[A, B], "entier");
        assert_eq!(m.disque(A, &boite)["groupe"].get("reponses"), None);
        if tues == 0 {
            assert!(n > 5);
            return;
        }
    }
}

/// Gestes faits hors ligne, app tuée : ils passent au retour, dans l'ordre.
#[test]
fn gestes_hors_ligne() {
    let (mut m, g, _, lien) = Monde::lie(3);
    m.hors_ligne(A);
    let reglages = vec![
        GesteGroupe::MembresInvitent(false),
        GesteGroupe::Accord(false),
    ];
    m.gerer(A, g, reglages).unwrap();
    let neuf = m.poser(A, g, 30).unwrap();
    m.couper_lien(A, g, &lien).unwrap();
    m.tuer(A);
    m.ouvrir(A);
    m.en_ligne(A);
    for i in [A, B] {
        let f = m.moteur(i).fiche(&g).unwrap();
        assert_eq!((f.membres_invitent, f.accord), (false, false));
    }
    assert_eq!(m.liens(A, g), std::slice::from_ref(&neuf));
    assert!(m.ouvrir_lien(C, &neuf).is_ok() && m.ouvrir_lien(C, &lien).is_err());
}

/// Base du serveur perdue : les liens sont reposés, aux mêmes adresses.
#[test]
fn lien_repose_apres_base_perdue() {
    let (mut m, g, _, lien) = Monde::lie(3);
    let deux = m.poser_pour(A, g, 7, true).unwrap();
    m.serveur.boites.clear();
    m.serveur.abonnes.clear();
    m.serveur.liens = Liens::default();
    m.serveur.base = [1; 16];
    for i in [A, B] {
        m.couper(i, 1006);
    }
    m.avancer(HEURE);
    for l in [&lien, &deux] {
        assert_eq!(m.ouvrir_lien(C, l).unwrap().0, g);
    }
}
