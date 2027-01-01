//! Lien d'un groupe (`src/conversations/liens.rs`), contre le même faux serveur, aux règles de
//! `server/internal/boites/lien_groupe.go`.
use super::*;
use shhdrop_messagerie::conversations::liens::Evenement as E;
use shhdrop_messagerie::protocole;
use shhdrop_salon::{GesteGroupe, TAILLE_DEMANDE_GROUPE, TAILLE_REPONSE_GROUPE};

const C: usize = 2;
const D: usize = 3;
const JOUR: u64 = 24 * HEURE;
const DEMANDE: u8 = 0x1B;
const ATTENTE: u8 = 0x1A;
const REPONDRE: u8 = 0x18;

type Lien = Zeroizing<[u8; 16]>;

#[derive(Default)]
pub struct Liens {
    /// Groupe → empreinte du lien, fin, accueil.
    poses: BTreeMap<IdBoite, ([u8; 32], u32, Vec<u8>)>,
    /// Empreinte de qui demande → groupe, marque, heure, demande ou réponse.
    pub demandes: BTreeMap<[u8; 32], (IdBoite, u64, u64, Vec<u8>)>,
    marque: u64,
    /// Dernière demande reçue, pour la rejouer.
    derniere: Vec<u8>,
}

impl Serveur {
    fn par_lien(&self, jeton: &[u8], heure: u64) -> Option<(IdBoite, &[u8])> {
        let h = protocole::empreinte_lien(jeton.try_into().unwrap());
        let vivant = |fin: u32| fin == 0 || u64::from(fin) > heure;
        let mut l = self.liens.poses.iter();
        let (b, (_, _, a)) = l.find(|(_, (x, fin, _))| *x == h && vivant(*fin))?;
        Some((*b, a))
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
                if autres.count() >= 50 {
                    return Err(2);
                }
                let demande = &corps[64..64 + TAILLE_DEMANDE_GROUPE];
                assert!(
                    !corps[64 + TAILLE_DEMANDE_GROUPE..].is_empty(),
                    "sans jeton"
                );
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
            0x17 if corps.is_empty() => {
                self.liens.poses.remove(&boite);
                Ok(vec![])
            }
            0x17 => {
                let fin = u32::from_be_bytes(corps[32..36].try_into().unwrap());
                let h = u32::try_from(heure).unwrap();
                let accueil = corps[36..].to_vec();
                let bon = fin == 0 || fin > h && fin <= h + 30 * 24 + 1;
                if !bon || accueil.len() % 4096 != 0 || accueil.len() > 32_768 {
                    return Err(8);
                }
                let pose = (corps[..32].try_into().unwrap(), fin, accueil);
                self.liens.poses.insert(boite, pose);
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

    fn poser(&mut self, i: usize, ik: Ik, jours: Option<u16>, neuf: bool) -> Result<(), Erreur> {
        let r = self.lier(i, |demande| E::Poser {
            demande,
            ik,
            jours,
            neuf,
        });
        r.unwrap().map(|_| ())
    }

    fn lien(&self, i: usize, g: Ik) -> Lien {
        self.moteur(i).lien_groupe(&g).unwrap().0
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
        });
        r.unwrap().map(|_| ())
    }

    /// Lignes et auteurs des demandes vues par `i`.
    fn attendent(&self, i: usize, g: Ik) -> Vec<([u8; 32], Ik)> {
        let l = self.moteur(i).demandes_groupe(&g);
        l.map(|(l, d)| (*l, d.ik)).collect()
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
        m.poser(A, g, Some(7), false).unwrap();
        let lien = m.lien(A, g);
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

/// Remplacé ou coupé : l'ancien lien ne mène plus nulle part, mais les demandes déjà là restent.
#[test]
fn lien_remplace_et_coupe() {
    let (mut m, g, boite, lien) = Monde::lie(4);
    let fin = m.moteur(A).lien_groupe(&g).unwrap().1;
    assert_eq!(u64::from(fin), T0 / HEURE + 7 * 24);
    m.poser(A, g, Some(0), false).unwrap();
    assert_eq!(
        m.moteur(A).lien_groupe(&g),
        Some((lien.clone(), 0)),
        "même adresse"
    );
    assert_eq!(m.serveur.liens.poses[&boite].1, 0);

    m.demander_entree(C, &lien).unwrap();
    m.poser(A, g, Some(1), true).unwrap();
    let neuf = m.lien(A, g);
    assert_ne!(neuf, lien);
    assert!(matches!(m.ouvrir_lien(D, &lien), Err(Erreur::LienInconnu)));
    assert_eq!(m.ouvrir_lien(D, &neuf).unwrap().0, g);
    m.devant(A);
    let l = m.attendent(A, g)[0].0;
    m.repondre(A, g, l, true).unwrap();
    m.devant(C);
    assert_eq!(m.presents(A, g), 3);

    m.poser(A, g, None, false).unwrap();
    assert!(m.serveur.liens.poses.is_empty());
    assert!(m.moteur(A).lien_groupe(&g).is_none());
    assert!(matches!(
        m.demander_entree(D, &neuf),
        Err(Erreur::LienInconnu)
    ));
    assert_eq!(m.gardees(D), 0);
    assert!(matches!(m.poser(A, g, Some(3), false), Err(Erreur::Refuse)));
}

#[test]
fn lien_fini_et_nom_change() {
    let (mut m, g, boite, lien) = Monde::lie(3);
    m.gerer(A, g, vec![GesteGroupe::Renommer("Été".into())])
        .unwrap();
    assert_eq!(m.ouvrir_lien(C, &lien).unwrap().1, "Été");
    let pose = m.serveur.liens.poses[&boite].clone();
    m.avancer(7 * JOUR);
    assert!(matches!(m.ouvrir_lien(C, &lien), Err(Erreur::LienInconnu)));
    // Prolongé : la même adresse revit.
    m.poser(A, g, Some(30), false).unwrap();
    assert_ne!(m.serveur.liens.poses[&boite], pose);
    assert_eq!(m.ouvrir_lien(C, &lien).unwrap().0, g);
}

/// Une app modifiée : un membre sans droit ne change ni le lien ni les demandes ; une demande rejouée, recopiée
/// ou inventée n'ouvre rien.
#[test]
fn app_modifiee() {
    let (mut m, g, boite, lien) = Monde::lie(4);
    assert!(m.poser(B, g, Some(7), true).is_err());
    assert!(m.moteur(B).lien_groupe(&g).is_none());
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
    assert_eq!(m.lien(B, g), lien);
    m.gerer(A, g, vec![nommer(2, false)]).unwrap();
    assert!(m.repondre(B, g, l, true).is_err());
    assert!(m.poser(B, g, None, false).is_err());
    m.devant(B);
    assert!(m.attendent(B, g).is_empty());
    assert!(m.moteur(B).lien_groupe(&g).is_none());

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
    for n in 0..50 {
        let d = (boite, n + 1, T0 / HEURE, vec![1; TAILLE_DEMANDE_GROUPE]);
        m.serveur.liens.demandes.insert([n as u8; 32], d);
    }
    m.serveur.liens.marque = 50;
    assert!(matches!(
        m.demander_entree(C, &lien),
        Err(Erreur::CanalPlein)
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
    m.poser(A, g, Some(30), true).unwrap();
    m.poser(A, g, Some(0), false).unwrap();
    m.tuer(A);
    m.ouvrir(A);
    m.en_ligne(A);
    for i in [A, B] {
        let f = m.moteur(i).fiche(&g).unwrap();
        assert_eq!(
            (f.membres_invitent, f.accord, f.lien),
            (false, false, Some(0))
        );
    }
    let neuf = m.lien(A, g);
    assert_ne!(neuf, lien);
    assert!(m.ouvrir_lien(C, &neuf).is_ok() && m.ouvrir_lien(C, &lien).is_err());
}

/// Base du serveur perdue : le lien est reposé, à la même adresse.
#[test]
fn lien_repose_apres_base_perdue() {
    let (mut m, g, boite, lien) = Monde::lie(3);
    m.serveur.boites.clear();
    m.serveur.abonnes.clear();
    m.serveur.liens = Liens::default();
    m.serveur.base = [1; 16];
    for i in [A, B] {
        m.couper(i, 1006);
    }
    m.avancer(HEURE);
    assert!(m.serveur.liens.poses.contains_key(&boite));
    assert_eq!(m.ouvrir_lien(C, &lien).unwrap().0, g);
}
