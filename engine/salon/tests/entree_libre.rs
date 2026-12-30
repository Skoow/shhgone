//! Salon à entrée libre (conception `2026-12-08-salon-entree-libre-design.md`) : entrée par la
//! description déposée et un external commit, sans membre en ligne ; course entre arrivants ;
//! reprise sans état ; rotation par colis ; refus. Le « serveur » des tests garde un journal
//! numéroté (`seq`) d'annonces et de trames ; chaque membre le lit jusqu'où il en est (un membre
//! hors ligne ne lit rien, puis rattrape) ; un arrivant reçoit la liste au rang `R_d` puis tout
//! ce qui suit.
use shhdrop_core::{KLien, KMdp};
use shhdrop_salon::{
    ClesSalon, Enveloppe, Error, Evenement, Message, ProfilSigne, Regle, Salon, TAILLE_DESCRIPTION,
    cle_publique_role, cles_depuis_maitre, cles_salon, identite_createur, nouvelle_identite,
};
use std::collections::{HashMap, HashSet, VecDeque};

const GESTION: [u8; 32] = [0x47; 32];

fn cles() -> ClesSalon {
    cles_salon(&KLien::from_bytes([1; 32]), &KMdp::from_bytes([2; 32]))
}

fn nonce(siege: u8, n: u8) -> [u8; 16] {
    let mut x = [0xB0 ^ n; 16];
    x[0] = siege;
    x[1] = n;
    x
}

fn env(k: u32) -> Enveloppe {
    Enveloppe {
        id: [k as u8; 16],
        heure_ms: 1_700_000_000_000 + u64::from(k),
        regle: Regle::Desactive,
        message: Message::Texte {
            x: format!("message {k}"),
        },
    }
}

#[derive(Clone)]
enum Ev {
    Annonce(u8, [u8; 16]),
    Parti(u8),
    Exclu(Option<u8>, u32),
    Trame(u8, Vec<u8>),
}

struct Membre {
    s: Salon,
    /// Clés courantes (index dans `Serveur::cles`).
    k: usize,
    curseur: u64,
}

struct Serveur {
    log: Vec<(u64, Ev)>,
    seq: u64,
    desc: Option<(u64, Vec<u8>)>,
    m: Vec<Option<Membre>>,
    cles: Vec<ClesSalon>,
}

/// Résultat d'une trame lue par un membre : rang et événement.
type Lu = Vec<(u64, Result<Evenement, Error>)>;

impl Serveur {
    fn creer() -> Serveur {
        let mut sv = Serveur {
            log: Vec::new(),
            seq: 0,
            desc: None,
            m: (0..20).map(|_| None).collect(),
            cles: vec![cles()],
        };
        sv.seq += 1;
        sv.log.push((1, Ev::Annonce(0, nonce(0, 0))));
        let id = identite_createur(0, nonce(0, 0), &GESTION).unwrap();
        let mut s = Salon::creer(id, &sv.cles[0], true).unwrap();
        s.remplacer_annonces(0, &[(0, nonce(0, 0))]);
        sv.m[0] = Some(Membre {
            s,
            k: 0,
            curseur: 1,
        });
        sv.deposer(0);
        sv
    }

    fn membre(&mut self, siege: u8) -> &mut Membre {
        self.m[siege as usize].as_mut().unwrap()
    }

    fn salon(&mut self, siege: u8) -> &mut Salon {
        &mut self.membre(siege).s
    }

    /// Liste des sièges occupés au rang `p` (journal rejoué).
    fn liste_a(&self, p: u64) -> Vec<(u8, [u8; 16])> {
        let mut l: Vec<(u8, [u8; 16])> = Vec::new();
        for (seq, e) in &self.log {
            if *seq > p {
                break;
            }
            match e {
                Ev::Annonce(s, n) => {
                    l.retain(|a| a.0 != *s);
                    l.push((*s, *n));
                }
                Ev::Parti(s) | Ev::Exclu(Some(s), _) => l.retain(|a| a.0 != *s),
                _ => {}
            }
        }
        l
    }

    fn ajouter(&mut self, e: Ev) -> u64 {
        self.seq += 1;
        self.log.push((self.seq, e));
        self.seq
    }

    /// Le membre lit le journal jusqu'au bout.
    fn sync(&mut self, siege: u8) -> Lu {
        self.sync_jusqua(siege, u64::MAX)
    }

    /// Le membre lit le journal jusqu'au rang `fin` compris.
    fn sync_jusqua(&mut self, siege: u8, fin: u64) -> Lu {
        let log: Vec<(u64, Ev)> = self.log.iter().filter(|x| x.0 <= fin).cloned().collect();
        let m = self.m[siege as usize].as_mut().unwrap();
        let cles = &self.cles[m.k];
        let mut lu = Vec::new();
        for (seq, e) in log {
            if seq <= m.curseur {
                continue;
            }
            m.curseur = seq;
            match e {
                Ev::Annonce(s, n) => m.s.annoncer(s, n),
                Ev::Parti(s) => m.s.marquer_parti(s),
                Ev::Exclu(s, r) => m.s.marquer_exclu(s, r),
                Ev::Trame(de, t) => lu.push((seq, m.s.recevoir_trame(cles, &t, seq, de))),
            }
        }
        lu
    }

    /// Dernier événement non `Ignore` lu.
    fn sync_dernier(&mut self, siege: u8) -> Result<Evenement, Error> {
        let lu = self.sync(siege);
        lu.into_iter()
            .map(|x| x.1)
            .rfind(|r| r != &Ok(Evenement::Ignore))
            .unwrap_or(Ok(Evenement::Ignore))
    }

    fn envoyer_trames(&mut self, de: u8, t: Vec<Vec<u8>>) {
        for f in t {
            self.ajouter(Ev::Trame(de, f));
        }
    }

    /// Dépôt de la description (règle du serveur : `R_d` plus grand que celui gardé).
    fn deposer(&mut self, siege: u8) -> bool {
        let k = self.membre(siege).k;
        let (r_d, d) = {
            let cles = &self.cles[k];
            self.m[siege as usize]
                .as_ref()
                .unwrap()
                .s
                .description(cles, &[])
                .unwrap()
        };
        assert_eq!(d.len(), TAILLE_DESCRIPTION);
        if self.desc.as_ref().is_some_and(|x| x.0 >= r_d && r_d != 0) {
            return false;
        }
        self.desc = Some((r_d, d));
        true
    }

    /// Arrivée (0x02) au siège : le serveur l'annonce ; l'arrivant reçoit la liste au rang
    /// `R_d` de la description courante et lit tout ce qui suit.
    fn arriver(&mut self, siege: u8, n: u8) {
        self.ajouter(Ev::Annonce(siege, nonce(siege, n)));
        self.nouveau(siege, nouvelle_identite(siege, nonce(siege, n)).unwrap());
    }

    fn nouveau(&mut self, siege: u8, id: shhdrop_salon::Identite) {
        let r_d = self.desc.as_ref().unwrap().0;
        let p = r_d.max(1);
        let k = self.cles.len() - 1;
        let mut s = Salon::creer(id, &self.cles[k], false).unwrap();
        s.remplacer_annonces(0, &self.liste_a(p));
        self.m[siege as usize] = Some(Membre { s, k, curseur: p });
        self.sync(siege);
    }

    /// Construit l'external commit de l'arrivant (description courante) et l'envoie.
    fn tenter(&mut self, siege: u8) -> Result<(), Error> {
        let (r_d, d) = self.desc.clone().unwrap();
        let k = self.membre(siege).k;
        let t = {
            let cles = &self.cles[k];
            self.m[siege as usize]
                .as_mut()
                .unwrap()
                .s
                .entrer_par_description(cles, r_d, &d)?
        };
        self.envoyer_trames(siege, t);
        Ok(())
    }

    /// Entrée complète d'un arrivant (déjà annoncé) : external commit, écho, dépôt.
    fn entrer(&mut self, siege: u8) {
        self.tenter(siege).unwrap();
        match self.sync_dernier(siege) {
            Ok(Evenement::Entree { .. }) => {}
            autre => panic!("siège {siege} : {autre:?}"),
        }
        self.deposer(siege);
    }

    /// Message de `de`, lu par tous les membres en ligne `lecteurs`.
    fn message(&mut self, de: u8, k: u32, lecteurs: &[u8]) {
        let kc = self.membre(de).k;
        let t = {
            let cles = &self.cles[kc];
            self.m[de as usize]
                .as_mut()
                .unwrap()
                .s
                .envoyer(cles, &env(k))
                .unwrap()
        };
        self.ajouter(Ev::Trame(de, t.to_vec()));
        assert_eq!(self.sync_dernier(de), Ok(Evenement::Ignore));
        for &l in lecteurs {
            match self.sync_dernier(l) {
                Ok(Evenement::Message {
                    de_siege,
                    enveloppe,
                    ..
                }) => {
                    assert_eq!((de_siege, enveloppe), (de, env(k)), "lecteur {l}")
                }
                autre => panic!("lecteur {l} : {autre:?}"),
            }
        }
    }

    /// Commit de `de` (déjà préparé), puis écho chez lui.
    fn commit(&mut self, de: u8, t: Vec<Vec<u8>>) {
        self.envoyer_trames(de, t);
        match self.sync_dernier(de) {
            Ok(Evenement::CommitAccepte { .. }) => {}
            autre => panic!("auteur {de} : {autre:?}"),
        }
    }

    fn renouveler(&mut self, de: u8) {
        let k = self.membre(de).k;
        let t = {
            let cles = &self.cles[k];
            self.m[de as usize]
                .as_mut()
                .unwrap()
                .s
                .renouveler(cles)
                .unwrap()
        };
        self.commit(de, t);
    }
}

/// Le créateur est membre d'office ; un invité entre alors que personne n'est en ligne (le
/// créateur ne lit rien pendant ce temps) ; le créateur, de retour, voit l'arrivée et lit.
#[test]
fn invite_entre_createur_hors_ligne() {
    let mut sv = Serveur::creer();
    assert!(sv.salon(0).est_v4());
    assert_eq!(sv.salon(0).membres(), vec![0]);
    sv.arriver(1, 0);
    sv.entrer(1);
    assert_eq!(sv.salon(1).membres(), vec![0, 1]);
    // Un deuxième invité, toujours sans le créateur.
    sv.arriver(2, 0);
    sv.entrer(2);
    sv.sync(1);
    assert_eq!(sv.salon(1).membres(), vec![0, 1, 2]);
    // Le créateur revient et rattrape : deux arrivées.
    let lu = sv.sync(0);
    let ev: Vec<_> = lu
        .into_iter()
        .map(|x| x.1)
        .filter(|r| r != &Ok(Evenement::Ignore))
        .collect();
    assert_eq!(
        ev,
        vec![
            Ok(Evenement::Membres {
                ajoutes: vec![1],
                retires: vec![],
                createur_revenu: false
            }),
            Ok(Evenement::Membres {
                ajoutes: vec![2],
                retires: vec![],
                createur_revenu: false
            }),
        ]
    );
    assert_eq!(sv.salon(0).epoque(), sv.salon(2).epoque());
    sv.message(0, 1, &[1, 2]);
    sv.message(2, 2, &[0, 1]);
    // Codes de vérification : la clé de rôle du créateur.
    assert_eq!(
        sv.salon(2).empreinte(0).unwrap(),
        shhdrop_salon::code_verification(&cle_publique_role(&GESTION))
    );
}

/// Deux arrivants sur la même description : le premier Commit de l'époque (ordre `seq`) gagne ;
/// le second voit le gagnant dans sa file, perd (`entree_perdue`), relit la description déposée
/// par le gagnant et entre. Les membres ignorent le Commit perdant.
#[test]
fn deux_arrivants_a_la_fois() {
    let mut sv = Serveur::creer();
    sv.arriver(1, 0);
    sv.arriver(2, 0);
    sv.tenter(1).unwrap();
    sv.tenter(2).unwrap();
    assert!(matches!(sv.sync_dernier(1), Ok(Evenement::Entree { .. })));
    assert_eq!(sv.sync_dernier(2), Err(Error::EntreePerdue));
    let e0 = sv.salon(0).epoque();
    sv.sync(0);
    assert_eq!(
        sv.salon(0).epoque(),
        e0.map(|e| e + 1),
        "le perdant est ignoré"
    );
    assert!(sv.deposer(1));
    sv.entrer(2);
    sv.sync(0);
    sv.sync(1);
    assert_eq!(sv.salon(0).membres(), vec![0, 1, 2]);
    sv.message(1, 1, &[0, 2]);
}

/// Un membre en ligne fait un renouvellement pendant qu'un arrivant entre : dans les deux ordres,
/// un seul gagne, l'autre rejoue.
#[test]
fn arrivant_contre_renouvellement() {
    // Le renouvellement d'abord : l'arrivant perd.
    let mut sv = Serveur::creer();
    sv.arriver(1, 0);
    sv.entrer(1);
    sv.sync(0);
    sv.arriver(2, 0);
    let t = sv.salon(0).renouveler(&cles()).unwrap();
    sv.envoyer_trames(0, t);
    sv.tenter(2).unwrap();
    assert!(matches!(
        sv.sync_dernier(0),
        Ok(Evenement::CommitAccepte { .. })
    ));
    assert_eq!(sv.sync_dernier(2), Err(Error::EntreePerdue));
    sv.sync(1);
    sv.deposer(0);
    sv.entrer(2);
    sv.sync(0);
    sv.sync(1);
    sv.message(2, 1, &[0, 1]);
    // L'arrivant d'abord : le renouvellement du membre perd (`CommitPerdu`).
    let mut sv = Serveur::creer();
    sv.arriver(1, 0);
    sv.entrer(1);
    sv.sync(0);
    sv.arriver(2, 0);
    sv.tenter(2).unwrap();
    let t = sv.salon(0).renouveler(&cles()).unwrap();
    sv.envoyer_trames(0, t);
    assert!(matches!(sv.sync_dernier(2), Ok(Evenement::Entree { .. })));
    assert_eq!(
        sv.sync_dernier(0),
        Ok(Evenement::CommitPerdu {
            ajoutes: vec![2],
            retires: vec![],
            createur_revenu: false
        })
    );
    sv.sync(1);
    sv.message(0, 1, &[1, 2]);
}

/// Reprise sans état (0x0A, nouveau nonce) : nouvelle feuille par external commit, l'ancienne
/// est à retirer ; `envoyer` est refusé jusqu'au Commit qui la retire, fait aussitôt.
#[test]
fn reprise_sans_etat() {
    let mut sv = Serveur::creer();
    sv.arriver(1, 0);
    sv.entrer(1);
    sv.arriver(2, 0);
    sv.entrer(2);
    sv.sync(0);
    sv.sync(1);
    // Le siège 2 recharge sans état : reprise.
    sv.ajouter(Ev::Annonce(2, nonce(2, 1)));
    sv.nouveau(2, nouvelle_identite(2, nonce(2, 1)).unwrap());
    sv.tenter(2).unwrap();
    assert!(matches!(sv.sync_dernier(2), Ok(Evenement::Entree { .. })));
    assert_eq!(sv.salon(2).a_retirer(), vec![2]);
    assert_eq!(
        sv.salon(2).envoyer(&cles(), &env(1)).err(),
        Some(Error::RetraitEnAttente)
    );
    assert_eq!(
        sv.sync_dernier(0),
        Ok(Evenement::Membres {
            ajoutes: vec![2],
            retires: vec![],
            createur_revenu: false
        })
    );
    sv.sync(1);
    sv.renouveler(2);
    sv.sync(0);
    sv.sync(1);
    assert_eq!(sv.salon(0).membres(), vec![0, 1, 2]);
    assert!(sv.salon(0).a_retirer().is_empty());
    sv.message(2, 2, &[0, 1]);
}

/// Pendant une reprise, un siège a deux feuilles : il ne compte qu'une fois parmi les membres,
/// son code est celui de la nouvelle feuille, et `retirer(siège)` n'emporte que l'ancienne, du
/// créateur comme d'un autre membre.
#[test]
fn retrait_pendant_une_reprise() {
    for auteur in [0, 1] {
        let mut sv = Serveur::creer();
        for s in [1, 2] {
            sv.arriver(s, 0);
            sv.entrer(s);
        }
        sv.sync(0);
        sv.sync(1);
        sv.ajouter(Ev::Annonce(2, nonce(2, 1)));
        sv.nouveau(2, nouvelle_identite(2, nonce(2, 1)).unwrap());
        sv.entrer(2);
        sv.sync(0);
        sv.sync(1);
        let cle = sv.salon(2).cle_publique_feuille().try_into().unwrap();
        let code = shhdrop_salon::code_verification(cle);
        for s in 0..3 {
            assert_eq!(sv.salon(s).membres(), vec![0, 1, 2], "chez {s}");
            assert_eq!(sv.salon(s).empreinte(2).unwrap(), code, "chez {s}");
        }
        let t = sv.salon(auteur).retirer(&cles(), 2).unwrap();
        sv.commit(auteur, t);
        for s in 0..3 {
            sv.sync(s);
            assert_eq!(sv.salon(s).membres(), vec![0, 1, 2], "chez {s}");
            assert!(sv.salon(s).a_retirer().is_empty(), "chez {s}");
        }
        sv.message(2, 1, &[0, 1]);
    }
}

/// Le profil signé vaut pour une arrivée et un groupe, pas seulement pour une clé : le créateur
/// revient avec la même clé de rôle, son ancienne signature et celle qu'il fait dans un autre
/// salon sont écartées du carnet ; la nouvelle y reste.
#[test]
fn profil_du_createur_lie_a_l_arrivee_et_au_groupe() {
    let profil = |s: &Salon| ProfilSigne {
        siege: 0,
        pseudo: "Alba".into(),
        couleur: 2,
        sig: s.signer_profil("Alba", 2).unwrap(),
    };
    let mut sv = Serveur::creer();
    sv.arriver(1, 0);
    sv.entrer(1);
    sv.sync(0);
    let ancien = profil(sv.salon(0));
    sv.ajouter(Ev::Annonce(0, nonce(0, 1)));
    sv.nouveau(0, identite_createur(0, nonce(0, 1), &GESTION).unwrap());
    sv.entrer(0);
    let autres = cles_salon(&KLien::from_bytes([3; 32]), &KMdp::from_bytes([2; 32]));
    let id = identite_createur(0, nonce(0, 1), &GESTION).unwrap();
    let ailleurs = profil(&Salon::creer(id, &autres, true).unwrap());
    let nouveau = profil(sv.salon(0));
    for (p, attendu) in [
        (ancien, vec![]),
        (ailleurs, vec![]),
        (nouveau.clone(), vec![nouveau]),
    ] {
        let t = sv
            .salon(0)
            .envoyer(
                &cles(),
                &Enveloppe {
                    message: Message::Carnet { profils: vec![p] },
                    ..env(1)
                },
            )
            .unwrap();
        sv.ajouter(Ev::Trame(0, t.to_vec()));
        sv.sync(0);
        let Ok(Evenement::Message { enveloppe, .. }) = sv.sync_dernier(1) else {
            panic!("carnet non lu");
        };
        assert_eq!(enveloppe.message, Message::Carnet { profils: attendu });
    }
}

/// Le créateur revient sans état (même clé de rôle) : un seul Commit retire son ancienne feuille
/// (retrait automatique d'OpenMLS), `createur_revenu` chez tous.
#[test]
fn createur_revient_sans_etat() {
    let mut sv = Serveur::creer();
    sv.arriver(1, 0);
    sv.entrer(1);
    sv.sync(0);
    sv.ajouter(Ev::Annonce(0, nonce(0, 1)));
    sv.nouveau(0, identite_createur(0, nonce(0, 1), &GESTION).unwrap());
    sv.tenter(0).unwrap();
    assert!(matches!(sv.sync_dernier(0), Ok(Evenement::Entree { .. })));
    assert_eq!(
        sv.sync_dernier(1),
        Ok(Evenement::Membres {
            ajoutes: vec![0],
            retires: vec![0],
            createur_revenu: true
        })
    );
    assert!(sv.salon(0).a_retirer().is_empty());
    sv.message(0, 1, &[1]);
    // Le rôle est rendu : le créateur peut retirer un membre.
    assert!(sv.salon(0).retirer(&cles(), 1).is_ok());
}

/// Salon vide : tous les membres reviennent sans état, dans n'importe quel ordre, sans le
/// créateur.
#[test]
fn salon_vide_puis_retours_sans_createur() {
    let mut sv = Serveur::creer();
    for s in 1..4 {
        sv.arriver(s, 0);
        sv.entrer(s);
    }
    for s in [3, 1, 2] {
        sv.ajouter(Ev::Annonce(s, nonce(s, 1)));
        sv.nouveau(s, nouvelle_identite(s, nonce(s, 1)).unwrap());
        sv.entrer(s);
        sv.renouveler(s);
        sv.deposer(s);
    }
    for s in [1, 2, 3] {
        sv.sync(s);
    }
    assert_eq!(sv.salon(1).membres(), vec![0, 1, 2, 3]);
    sv.message(3, 1, &[1, 2]);
    sv.sync(0);
    assert_eq!(sv.salon(0).membres(), vec![0, 1, 2, 3]);
    sv.message(0, 2, &[1, 2, 3]);
}

/// Refus à la construction : description d'un autre salon, `R_d` changé, octet changé, groupe
/// d'un autre créateur que celui annoncé.
#[test]
fn description_refusee() {
    let mut sv = Serveur::creer();
    sv.arriver(1, 0);
    let (r_d, d) = sv.desc.clone().unwrap();
    let refus = Some(Error::DescriptionInvalide);
    let autres = cles_salon(&KLien::from_bytes([3; 32]), &KMdp::from_bytes([2; 32]));
    assert_eq!(
        sv.salon(1).entrer_par_description(&autres, r_d, &d).err(),
        refus
    );
    assert_eq!(
        sv.salon(1)
            .entrer_par_description(&cles(), r_d + 1, &d)
            .err(),
        refus
    );
    let mut x = d.clone();
    x[500] ^= 1;
    assert_eq!(
        sv.salon(1).entrer_par_description(&cles(), r_d, &x).err(),
        refus
    );
    // Créateur annoncé à un autre siège.
    let mut y = Salon::creer(nouvelle_identite(1, nonce(1, 0)).unwrap(), &cles(), false).unwrap();
    y.remplacer_annonces(1, &[(0, nonce(0, 0)), (1, nonce(1, 0))]);
    assert_eq!(y.entrer_par_description(&cles(), r_d, &d).err(), refus);
    // Sans liste complète.
    let mut z = Salon::creer(nouvelle_identite(1, nonce(1, 0)).unwrap(), &cles(), false).unwrap();
    assert_eq!(z.entrer_par_description(&cles(), r_d, &d).err(), refus);
    // La bonne entre toujours.
    sv.entrer(1);
}

/// Refus chez les membres : siège attesté ≠ credential ; arrivée non annoncée ou partie ;
/// external commit hors de l'en-tête de contrôle.
#[test]
fn external_commit_refuse() {
    // Siège attesté autre que celui de la credential.
    let mut sv = Serveur::creer();
    sv.arriver(1, 0);
    let (r_d, d) = sv.desc.clone().unwrap();
    let t = sv
        .salon(1)
        .entrer_par_description(&cles(), r_d, &d)
        .unwrap();
    sv.arriver(2, 0);
    sv.envoyer_trames(2, t);
    assert_eq!(sv.sync_dernier(0), Err(Error::MessageInvalide));
    assert_eq!(sv.salon(0).membres(), vec![0]);
    // Arrivée partie entre la construction et l'écho : refusée par les membres, perdue chez
    // l'arrivant (même politique au même rang).
    let mut sv = Serveur::creer();
    sv.arriver(1, 0);
    let (r_d, d) = sv.desc.clone().unwrap();
    let t = sv
        .salon(1)
        .entrer_par_description(&cles(), r_d, &d)
        .unwrap();
    sv.ajouter(Ev::Parti(1));
    sv.envoyer_trames(1, t);
    assert_eq!(sv.sync_dernier(0), Err(Error::CommitRefuse));
    assert_eq!(sv.sync_dernier(1), Err(Error::EntreePerdue));
    assert_eq!(sv.salon(0).membres(), vec![0]);
    // Arrivée jamais annoncée (le serveur fait entrer un siège sans 0x02) : refusée.
    let mut sv = Serveur::creer();
    let (r_d, d) = sv.desc.clone().unwrap();
    let mut x = Salon::creer(nouvelle_identite(5, nonce(5, 0)).unwrap(), &cles(), false).unwrap();
    x.remplacer_annonces(0, &[(0, nonce(0, 0)), (5, nonce(5, 0))]);
    let t = x.entrer_par_description(&cles(), r_d, &d).unwrap();
    sv.envoyer_trames(5, t);
    assert_eq!(sv.sync_dernier(0), Err(Error::CommitRefuse));
    // Clé de rôle à un autre siège que celui du créateur : refusée avant tout envoi.
    let mut sv = Serveur::creer();
    sv.ajouter(Ev::Annonce(3, nonce(3, 0)));
    sv.nouveau(3, identite_createur(3, nonce(3, 0), &GESTION).unwrap());
    assert_eq!(sv.tenter(3), Err(Error::DescriptionInvalide));
}

/// Un Commit que tous refusent (son auteur est parti avant), rangé avant celui d'un arrivant :
/// les membres font entrer l'arrivant, qui se croit perdant (`entree_perdue`). Il recommence avec
/// la description redéposée et entre, une seule fois parmi les membres.
#[test]
fn commit_refuse_dans_la_file() {
    let mut sv = Serveur::creer();
    sv.arriver(1, 0);
    sv.arriver(2, 0);
    let (r_d, d) = sv.desc.clone().unwrap();
    let t = sv
        .salon(1)
        .entrer_par_description(&cles(), r_d, &d)
        .unwrap();
    sv.ajouter(Ev::Parti(1));
    sv.envoyer_trames(1, t);
    sv.tenter(2).unwrap();
    assert_eq!(sv.sync_dernier(2), Err(Error::EntreePerdue));
    sv.sync(0);
    assert_eq!(
        sv.salon(0).membres(),
        vec![0, 2],
        "accepté chez les membres"
    );
    sv.deposer(0);
    sv.entrer(2);
    sv.sync(0);
    assert_eq!(sv.salon(0).membres(), vec![0, 2]);
    sv.message(2, 1, &[0]);
}

/// Rotation après une exclusion (§7.6) : clés de retour publiées, colis du créateur pour chaque
/// restant (jamais pour l'exclu), nouveau groupe et sa description ; chaque restant, en ligne ou
/// plus tard, ouvre son colis, passe à la nouvelle invitation et entre sans rien taper. L'exclu
/// n'ouvre le colis de personne ; l'ancienne description ne le mène qu'à l'ancien groupe.
#[test]
fn rotation_par_colis() {
    let mut sv = Serveur::creer();
    for s in 1..4 {
        sv.arriver(s, 0);
        sv.entrer(s);
    }
    sv.sync(0);
    let graines: Vec<[u8; 32]> = (0..4).map(|s| [0x30 + s as u8; 32]).collect();
    // Chaque invité publie sa clé de retour (clé, clé de sa feuille, signature).
    let mut publiees = Vec::new();
    for s in 1..4u8 {
        sv.sync(s);
        let (cle, sig) = sv.salon(s).cle_retour_signee(&graines[s as usize]).unwrap();
        publiees.push((s, cle, sig));
    }
    // Le créateur exclut le siège 2 : n = 1.
    let k_maitre = [0x77u8; 32];
    let cles2 = cles_depuis_maitre(&k_maitre);
    let n = 1;
    // Clé de la feuille : celle de l'identité du siège (publiée par son titulaire).
    let feuille =
        |sv: &mut Serveur, s: u8| -> Vec<u8> { sv.salon(s).cle_publique_feuille().to_vec() };
    let mut colis = Vec::new();
    for (s, cle, sig) in &publiees {
        let cf = feuille(&mut sv, *s);
        let r = sv
            .salon(0)
            .colis(Some(2), *s, &nonce(*s, 0), cle, &cf, sig, n, &k_maitre);
        if *s == 2 {
            assert_eq!(
                r.err(),
                Some(Error::CommitRefuse),
                "jamais de colis pour l'exclu"
            );
        } else {
            colis.push((*s, r.unwrap()));
        }
    }
    // Signature fausse : refusée.
    let (_, cle1, mut sig1) = publiees[0].clone();
    sig1[0] ^= 1;
    let cf1 = feuille(&mut sv, 1);
    assert_eq!(
        sv.salon(0)
            .colis(Some(2), 1, &nonce(1, 0), &cle1, &cf1, &sig1, n, &k_maitre)
            .err(),
        Some(Error::ColisInvalide)
    );
    let g2 = sv.salon(0).preparer_rotation(&cles2, n).unwrap();
    sv.cles.push(cles2);
    let (r2, d2) = g2.description(&sv.cles[1], &[]).unwrap();
    // Le serveur : rotation, exclu révoqué, description et colis rangés, puis 0x09.
    let (r_a, ancienne) = sv.desc.clone().unwrap();
    sv.desc = Some((r2, d2));
    let rang = sv.ajouter(Ev::Exclu(Some(2), n));
    {
        let c = sv.membre(0);
        c.s = g2;
        c.k = 1;
    }
    // Les restants (1 en ligne, 3 plus tard) : colis, nouvelle invitation, entrée. Contrat de
    // l'appelant : les trames qui suivent le 0x09 attendent le passage à la nouvelle invitation
    // (elles sont sous les nouvelles clés) ; le siège 3 voit donc l'entrée du siège 1 dans sa
    // file, et la description qu'il lit (pas encore redéposée par le siège 1) le fait perdre.
    for (s, c) in &colis {
        let s = *s;
        sv.sync_jusqua(s, rang);
        let (nn, k) = sv.salon(s).ouvrir_colis(&graines[s as usize], c).unwrap();
        assert_eq!((nn, *k), (n, k_maitre));
        // Le colis d'un autre siège n'ouvre rien.
        let autre = if s == 1 { 3 } else { 1 };
        assert!(
            sv.salon(autre)
                .ouvrir_colis(&graines[autre as usize], c)
                .is_err()
        );
        let m = sv.m[s as usize].take().unwrap();
        let neuf = m.s.rejoindre_rotation(&sv.cles[1], nn).unwrap();
        sv.m[s as usize] = Some(Membre {
            s: neuf,
            k: 1,
            curseur: m.curseur,
        });
        if s == 3 {
            sv.tenter(3).unwrap();
            assert_eq!(sv.sync_dernier(3), Err(Error::EntreePerdue));
            assert!(sv.deposer(1));
        }
        sv.tenter(s).unwrap();
        assert!(matches!(sv.sync_dernier(s), Ok(Evenement::Entree { .. })));
        if s == 1 {
            // Le siège 1 entre mais ne redépose pas encore (page fermée aussitôt).
            continue;
        }
        sv.deposer(s);
    }
    sv.sync(0);
    sv.sync(1);
    assert_eq!(sv.salon(0).membres(), vec![0, 1, 3]);
    sv.message(3, 1, &[0, 1]);
    // L'exclu apprend la rotation (n) comme les autres : aucun colis ne s'ouvre pour lui.
    sv.sync_jusqua(2, rang);
    for (s, c) in &colis {
        assert_eq!(
            sv.salon(2).ouvrir_colis(&graines[2], c).err(),
            Some(Error::ColisInvalide),
            "colis du siège {s}"
        );
    }
    let mut x = Salon::creer(nouvelle_identite(2, nonce(2, 1)).unwrap(), &cles(), false).unwrap();
    x.remplacer_annonces(0, &[(0, nonce(0, 0)), (1, nonce(1, 0)), (3, nonce(3, 0))]);
    let (r_d2, d2) = sv.desc.clone().unwrap();
    assert_eq!(
        x.entrer_par_description(&cles(), r_d2, &d2).err(),
        Some(Error::DescriptionInvalide),
        "nouvelle description, anciennes clés"
    );
    // L'ancienne description, avec une liste où il se dit encore admis (client modifié) : ses
    // trames sont scellées sous les anciennes clés, aucun membre ne les ouvre.
    x.annoncer(2, nonce(2, 1));
    let t = x.entrer_par_description(&cles(), r_a, &ancienne).unwrap();
    sv.envoyer_trames(2, t);
    for s in [0, 1, 3] {
        assert_eq!(sv.sync_dernier(s), Err(Error::TrameCorrompue), "chez {s}");
        assert_eq!(sv.salon(s).membres(), vec![0, 1, 3]);
    }
}

/// Description à 20 membres : tient dans la taille fixe, carnet plein compris.
#[test]
fn description_vingt_membres() {
    let mut sv = Serveur::creer();
    for s in 1..20 {
        sv.arriver(s, 0);
        sv.entrer(s);
    }
    for s in 0..20 {
        sv.sync(s);
        sv.renouveler(s);
    }
    for s in 0..20 {
        sv.sync(s);
    }
    let profils: Vec<ProfilSigne> = (0..20u8)
        .map(|s| {
            let pseudo = "Ééééééééééééééééééééééé".to_string();
            let sig = sv.salon(s).signer_profil(&pseudo, 1).unwrap();
            ProfilSigne {
                siege: s,
                pseudo,
                couleur: 1,
                sig,
            }
        })
        .collect();
    let (r_d, d) = sv.salon(0).description(&cles(), &profils).unwrap();
    assert_eq!(d.len(), TAILLE_DESCRIPTION);
    // Un arrivant lit les 20 profils… s'il y a un siège libre : le siège 5 part puis revient.
    sv.ajouter(Ev::Parti(5));
    sv.desc = Some((r_d, d));
    sv.ajouter(Ev::Annonce(5, nonce(5, 1)));
    sv.nouveau(5, nouvelle_identite(5, nonce(5, 1)).unwrap());
    sv.entrer(5);
    let p = sv.salon(5).profils_entree();
    assert_eq!(p.len(), 20);
}

/// Un arrivant ne lit jamais un message envoyé avant son arrivée (rappel du propriétaire du
/// 9 décembre), même servi depuis `R_d` : la description ne porte que l'époque courante et les
/// clés publiques de l'arbre ; l'external commit lui donne les secrets de l'époque suivante
/// seulement. Les messages d'entre `R_d` et son entrée, rejoués, ne donnent aucun `Message`.
#[test]
fn arrivant_ne_lit_pas_l_historique() {
    let mut sv = Serveur::creer();
    sv.arriver(1, 0);
    sv.entrer(1);
    sv.sync(0);
    // Messages après la description déposée par 1 (R_d), avant l'arrivée de 2.
    sv.message(0, 1, &[1]);
    sv.message(1, 2, &[0]);
    sv.arriver(2, 0);
    sv.tenter(2).unwrap();
    let lu = sv.sync(2);
    for (seq, r) in &lu {
        match r {
            Ok(Evenement::Message { .. }) => panic!("message d'avant l'arrivée lu (rang {seq})"),
            Ok(Evenement::Entree { rejoues }) => {
                for (s, x) in rejoues {
                    assert!(
                        !matches!(x, Ok(Evenement::Message { .. })),
                        "message d'avant l'arrivée rejoué (rang {s})"
                    );
                }
            }
            _ => {}
        }
    }
    assert!(
        lu.iter()
            .any(|x| matches!(x.1, Ok(Evenement::Entree { .. })))
    );
    // Après son entrée, il lit ce qui est envoyé.
    sv.sync(0);
    sv.sync(1);
    sv.message(0, 3, &[1, 2]);
}

/// Page rechargée entre l'envoi de notre Commit et son écho : l'état gardé est d'avant lui. À deux
/// et à trois, il est en retard (`epoque_perdue`) ; revenu sans état, tous se lisent.
#[test]
fn etat_garde_d_avant_notre_commit() {
    for n in [1, 2] {
        let mut sv = Serveur::creer();
        for s in 1..=n {
            sv.arriver(s, 0);
            sv.entrer(s);
        }
        for s in 0..=n {
            sv.sync(s);
        }
        let c = cles();
        let garde = sv.salon(1).exporter().unwrap();
        let curseur = sv.membre(1).curseur;
        let t = sv.salon(1).renouveler(&c).unwrap();
        assert_eq!(sv.salon(1).exporter().err(), Some(Error::CommitEnCours));
        sv.envoyer_trames(1, t);
        sv.membre(1).s = Salon::importer(&garde, &c).unwrap();
        sv.membre(1).curseur = curseur;
        assert_eq!(sv.sync_dernier(1), Err(Error::EpoquePerdue), "{n}");
        sv.sync(0);
        sv.deposer(0);
        sv.arriver(1, 1);
        sv.entrer(1);
        sv.renouveler(1);
        let autres: Vec<u8> = (0..=n).filter(|&s| s != 1).collect();
        for &s in &autres {
            sv.sync(s);
        }
        sv.message(1, 1, &autres);
        sv.message(0, 2, &[1]);
    }
}

/// Arrivées, départs, courses, messages, états gardés relus trop tard : au hasard (graines fixes),
/// puis tous finissent dans le même groupe et se lisent.
#[test]
fn salon_au_hasard() {
    for graine in 1..=4 {
        let (mut sim, mut a) = (Sim::nouveau(), Alea(graine));
        for _ in 0..3 {
            for _ in 0..70 {
                sim.pas(&mut a);
            }
            sim.converger();
            if sim.orphelin {
                break;
            }
        }
    }
}

struct Alea(u64);
impl Alea {
    fn suivant(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn n(&mut self, n: usize) -> usize {
        (self.suivant() % n as u64) as usize
    }
}

/// Un salon mené au hasard comme par l'app : `file`, trames prêtes et pas encore parties ;
/// `cliches`, états gardés ; `ancien`, sièges revenus d'un état gardé.
struct Sim {
    sv: Serveur,
    file: HashMap<u8, VecDeque<Vec<u8>>>,
    arrivees: HashMap<u8, u8>,
    cliches: HashMap<u8, (Vec<u8>, u64)>,
    ancien: HashSet<u8>,
    msgs: HashMap<[u8; 16], (u8, u32)>,
    k: u32,
    /// Plus personne n'a l'état du groupe : l'app le refonde.
    orphelin: bool,
}

impl Sim {
    fn nouveau() -> Sim {
        Sim {
            sv: Serveur::creer(),
            file: HashMap::new(),
            arrivees: HashMap::new(),
            cliches: HashMap::new(),
            ancien: HashSet::new(),
            msgs: HashMap::new(),
            k: 0,
            orphelin: false,
        }
    }
    fn presents(&self) -> Vec<u8> {
        (0..20u8)
            .filter(|&i| self.sv.m[i as usize].is_some())
            .collect()
    }
    fn dedans(&mut self, s: u8) -> bool {
        self.sv.salon(s).epoque().is_some()
    }
    fn lire(&mut self, s: u8, fin: u64) {
        let lu = self.sv.sync_jusqua(s, fin);
        let (mut depot, mut retard) = (false, false);
        for (_, r) in lu {
            match r {
                Ok(Evenement::Message {
                    de_siege,
                    enveloppe,
                    ..
                }) => {
                    let (de, k) = self.msgs[&enveloppe.id];
                    assert_eq!(de, de_siege);
                    let Message::Texte { x } = &enveloppe.message else {
                        panic!()
                    };
                    assert_eq!(x, &format!("message {k}"));
                }
                Ok(Evenement::CommitAccepte { .. }) => depot = true,
                Ok(_) => {}
                Err(e) => {
                    // État relu en retard sur le groupe : reprise, comme l'app.
                    retard |= e == Error::EpoquePerdue && self.ancien.contains(&s);
                    assert!(
                        self.ancien.contains(&s) || !matches!(e, Error::MessageInvalide),
                        "{e:?} sans état ancien"
                    );
                    assert!(
                        !matches!(
                            e,
                            Error::MlsInterne | Error::TrameCorrompue | Error::AttentePleine
                        ),
                        "{e:?}"
                    );
                }
            }
        }
        if depot {
            self.deposer(s)
        }
        if retard {
            self.arrivee(s)
        }
    }
    fn arrivee(&mut self, s: u8) {
        let g = self.arrivees.entry(s).or_insert(0);
        *g += 1;
        let n = nonce(s, *g);
        self.file.remove(&s);
        self.cliches.remove(&s);
        self.ancien.remove(&s);
        self.sv.ajouter(Ev::Annonce(s, n));
        let id = if s == 0 {
            identite_createur(0, n, &GESTION).unwrap()
        } else {
            nouvelle_identite(s, n).unwrap()
        };
        self.sv.nouveau(s, id);
    }
    fn sortir(&mut self, s: u8, t: Vec<Vec<u8>>) {
        self.file.entry(s).or_default().extend(t);
    }
    fn vider_une(&mut self, s: u8) {
        if let Some(f) = self.file.get_mut(&s).and_then(|q| q.pop_front()) {
            self.sv.ajouter(Ev::Trame(s, f));
        }
    }
    fn tenter(&mut self, s: u8) {
        let (r_d, d) = self.sv.desc.clone().unwrap();
        let c = cles();
        if let Ok(t) = self.sv.salon(s).entrer_par_description(&c, r_d, &d) {
            self.sortir(s, t);
        }
    }
    fn deposer(&mut self, s: u8) {
        let c = cles();
        if let Ok((r, d)) = self.sv.salon(s).description(&c, &[])
            && self.sv.desc.as_ref().is_none_or(|x| x.0 < r)
        {
            self.sv.desc = Some((r, d));
        }
    }
    fn message(&mut self, s: u8) -> bool {
        self.k += 1;
        let mut e = env(self.k);
        e.id[..4].copy_from_slice(&self.k.to_le_bytes());
        match self.sv.salon(s).envoyer(&cles(), &e) {
            Ok(t) => {
                self.msgs.insert(e.id, (s, self.k));
                self.sortir(s, vec![t.to_vec()]);
                true
            }
            Err(_) => false,
        }
    }
    fn pas(&mut self, a: &mut Alea) {
        let p = self.presents();
        let s = p[a.n(p.len())];
        let op = a.n(16);
        let c = cles();
        match op {
            0 => {
                let n = 1 + a.n(6) as u8;
                if !p.contains(&n) {
                    self.arrivee(n)
                }
            }
            1 => {
                if s != 0 && a.n(2) == 0 {
                    self.sv.ajouter(Ev::Parti(s));
                    self.sv.m[s as usize] = None;
                    self.file.remove(&s);
                    self.cliches.remove(&s);
                    self.ancien.remove(&s);
                }
            }
            2 => {
                if a.n(if s == 0 { 12 } else { 3 }) == 0 {
                    self.arrivee(s)
                }
            }
            3 | 4 => {
                if !self.dedans(s) && !self.sv.salon(s).entree_en_cours() {
                    self.tenter(s)
                }
            }
            5 | 6 => {
                let fin = self.sv.membre(s).curseur + 1 + a.n(12) as u64;
                self.lire(s, fin)
            }
            7 => self.lire(s, u64::MAX),
            8 => {
                if let Ok(t) = self.sv.salon(s).renouveler(&c) {
                    self.sortir(s, t)
                }
            }
            9 => {
                if let Some(&x) = self.sv.salon(s).a_retirer().first()
                    && let Ok(t) = self.sv.salon(s).retirer(&c, x)
                {
                    self.sortir(s, t)
                }
            }
            10 => {
                let nom = format!("n{}", a.n(5));
                if let Ok(t) = self.sv.salon(0).renommer(&c, &nom) {
                    self.sortir(0, t)
                }
            }
            11 => {
                self.message(s);
            }
            12 => {
                self.lire(s, u64::MAX);
                self.deposer(s)
            }
            13 => {
                for _ in 0..1 + a.n(8) {
                    self.vider_une(s)
                }
            }
            14 => {
                if let Ok(o) = self.sv.salon(s).exporter() {
                    let relu = Salon::importer(&o, &c).expect("relire son propre état");
                    assert_eq!(relu.exporter().unwrap(), o);
                    if a.n(2) == 0 {
                        self.sv.membre(s).s = relu;
                    } else {
                        let cur = self.sv.membre(s).curseur;
                        self.cliches.insert(s, (o.to_vec(), cur));
                    }
                }
            }
            _ => {
                if let Some((o, cur)) = self.cliches.remove(&s) {
                    // Arrêt brutal : l'app repart d'un état plus ancien, ce qui n'était pas parti est perdu.
                    self.sv.m[s as usize] = Some(Membre {
                        s: Salon::importer(&o, &c).unwrap(),
                        k: 0,
                        curseur: cur,
                    });
                    self.file.remove(&s);
                    self.ancien.insert(s);
                }
            }
        }
    }
    fn converger(&mut self) {
        let c = cles();
        for tour in 0..60 {
            for s in self.presents() {
                while self.file.get(&s).is_some_and(|q| !q.is_empty()) {
                    self.vider_une(s)
                }
            }
            for s in self.presents() {
                self.lire(s, u64::MAX)
            }
            let p = self.presents();
            let ep: Vec<Option<u64>> = p.iter().map(|&s| self.sv.salon(s).epoque()).collect();
            let max = ep.iter().flatten().max().copied();
            if ep.iter().all(|e| *e == max)
                && p.iter().all(|&s| {
                    self.sv.salon(s).membres() == p
                        && self.sv.salon(s).a_retirer().is_empty()
                        && !self.sv.salon(s).renouvellement_requis()
                })
            {
                break;
            }
            assert!(
                tour < 59,
                "pas de convergence : présents {p:?} époques {ep:?} membres {:?}",
                p.iter()
                    .map(|&s| (s, self.sv.salon(s).membres(), self.sv.salon(s).a_retirer()))
                    .collect::<Vec<_>>()
            );
            if max.is_none() && tour > 5 {
                // Plus personne n'a l'état du groupe et la description est dépassée : groupe orphelin
                // (l'app le refonde, `planifierOrphelin`).
                self.orphelin = true;
                return;
            }
            // En retard après un état ancien : reprise, comme l'app.
            for (&s, e) in p.iter().zip(&ep) {
                if e.is_some() && *e != max {
                    assert!(
                        self.ancien.contains(&s),
                        "siège {s} en retard sans état ancien : {ep:?}"
                    );
                    self.arrivee(s);
                }
            }
            if let Some(&s) = p
                .iter()
                .zip(&ep)
                .find(|(s, e)| {
                    **e == max
                        && max.is_some()
                        && self.sv.m[**s as usize].as_ref().unwrap().s.epoque() == max
                })
                .map(|x| x.0)
            {
                self.deposer(s);
                let x = self.sv.salon(s).a_retirer();
                let r = self.sv.salon(s).renouvellement_requis();
                let t = if let Some(&x) = x.first() {
                    Some(self.sv.salon(s).retirer(&c, x))
                } else if r {
                    Some(self.sv.salon(s).renouveler(&c))
                } else {
                    None
                };
                if let Some(t) = t {
                    let t = t.unwrap_or_else(|e| panic!("commit de {s} : {e:?}"));
                    self.sortir(s, t);
                    continue;
                }
            }
            for s in self.presents() {
                if !self.dedans(s) && !self.sv.salon(s).entree_en_cours() {
                    self.tenter(s);
                    break;
                }
                if self.dedans(s)
                    && self.sv.salon(s).renouvellement_requis()
                    && let Ok(t) = self.sv.salon(s).renouveler(&c)
                {
                    self.sortir(s, t);
                    break;
                }
            }
        }
        // Tous d'accord : codes, noms, et chacun lit chacun.
        let p = self.presents();
        let codes: Vec<_> = p
            .iter()
            .map(|&s| {
                (
                    self.sv.salon(s).code_salon().unwrap(),
                    self.sv.salon(s).nom(),
                    *self.sv.salon(s).exporter_sframe().unwrap(),
                )
            })
            .collect();
        assert!(codes.windows(2).all(|w| w[0] == w[1]), "{codes:?}");
        for &s in &p {
            assert!(self.message(s), "siège {s} n'écrit pas");
            self.vider_une(s);
            let k = self.k;
            for &l in &p {
                let r = self.sv.sync_dernier(l);
                if l != s {
                    assert!(
                        matches!(&r, Ok(Evenement::Message { de_siege, enveloppe, .. }) if *de_siege == s && enveloppe.message == env(k).message),
                        "{s} -> {l} : {r:?}"
                    );
                } else {
                    assert_eq!(r, Ok(Evenement::Ignore));
                }
            }
        }
    }
}
