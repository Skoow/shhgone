//! Groupes (`src/conversations/groupes.rs`), entre trois appareils ou plus et le même faux serveur.
use super::*;
use shhdrop_messagerie::Depart;
use shhdrop_salon::{FicheGroupe, GesteGroupe, decoder_conv};

const C: usize = 2;

impl Monde {
    /// A a une discussion avec chacun des `n - 1` autres, qui ne se connaissent pas.
    fn etoile(n: usize) -> Self {
        let (mut m, _) = Self::nouveau();
        for i in 2..n {
            m.ajouter_ami(i);
        }
        m
    }

    /// Un appareil de plus, numéro `i`, identité `i + 1`, lié à A.
    fn ajouter_ami(&mut self, i: usize) {
        assert_eq!(self.ajouter_app(B), i);
        let n = i as u8 + 1;
        let id = identite(n);
        let kp = key_package_compte(&id).unwrap();
        let a = IdentiteCompte::importer(&self.apps[A].identite).unwrap();
        let (ca, w) = creer_conversation(&a, &kp, &ik(n)).unwrap();
        let c = rejoindre_conversation(&id, &w, &ik(1)).unwrap();
        self.apps[i].identite = id.exporter().unwrap().to_vec();
        self.apps[i].coffre.clear();
        self.apps[i].ik_autre = ik(1);
        self.ouvrir(i);
        let d = self.creer(ca, false, "ami");
        assert_eq!(self.apps[A].reponses[&d], Ok(None));
        self.apps[i].coffre.push((ik(1), *c.s_conv(), true));
        let d = self.ev(i, |demande| Evenement::Rejoindre {
            demande,
            conversation: Box::new(c),
            entree: None,
        });
        assert_eq!(self.apps[i].reponses[&d], Ok(None));
    }

    fn creer_groupe(&mut self, nom: &str) -> (Ik, IdBoite) {
        let nom = nom.to_owned();
        let d = self.ev(A, |demande| Evenement::CreerGroupe { demande, nom });
        assert_eq!(self.apps[A].reponses[&d], Ok(None));
        let (g, s, _) = *self.apps[A].coffre.last().unwrap();
        assert_eq!(g, id_groupe(&s));
        (g, *cles_boite(&s).boite())
    }

    fn gerer(&mut self, i: usize, g: Ik, gestes: Vec<GesteGroupe>) -> Result<Option<Id>, Erreur> {
        let d = self.ev(i, |demande| Evenement::Gerer {
            demande,
            ik: g,
            gestes,
        });
        self.apps[i].reponses[&d]
    }

    /// `S_conv` et nom de la dernière invitation reçue par `i`.
    fn invitation(&self, i: usize) -> Option<([u8; 32], String)> {
        self.apps[i]
            .recus
            .iter()
            .rev()
            .find_map(|(d, _)| match decoder_conv(d).ok()??.message {
                MessageConv::Groupe { s_conv, nom } => Some((*s_conv.as_bytes(), nom)),
                _ => None,
            })
    }

    fn entrer(&mut self, i: usize) {
        let s = self.invitation(i).unwrap().0;
        let d = self.ev(i, |demande| Evenement::EntrerGroupe {
            demande,
            s_conv: Zeroizing::new(s),
        });
        assert_eq!(self.apps[i].reponses[&d], Ok(None));
    }

    fn inviter_et_entrer(&mut self, g: Ik, qui: &[usize]) {
        let gestes = qui.iter().map(|i| GesteGroupe::Inviter(ik(*i as u8 + 1)));
        assert_eq!(self.gerer(A, g, gestes.collect()), Ok(None));
        for i in qui {
            self.entrer(*i);
        }
    }

    /// Groupe de A, B et C.
    fn trio() -> (Self, Ik, IdBoite) {
        let mut m = Self::etoile(3);
        let (g, boite) = m.creer_groupe("Vacances");
        m.inviter_et_entrer(g, &[B, C]);
        (m, g, boite)
    }

    fn ecrire_a(&mut self, i: usize, g: Ik, texte: &str) -> Result<Option<Id>, Erreur> {
        let donnees = encoder(&Enveloppe {
            id: shhdrop_salon::nouvel_id().unwrap(),
            heure_ms: T0 + self.t,
            regle: Regle::Desactive,
            message: Message::Texte { x: texte.into() },
        });
        let d = self.ev(i, |demande| Evenement::Ecrire {
            demande,
            ik: g,
            donnees: donnees.unwrap(),
            minuteur: 5,
            retire: None,
        });
        self.apps[i].reponses[&d]
    }

    /// Auteurs du texte `texte` reçu par `i` dans `g`.
    fn lu(&self, i: usize, g: Ik, texte: &str) -> Vec<Ik> {
        let a = &self.apps[i];
        let l = a.recus.iter().zip(&a.p4.auteurs);
        l.filter(|((d, _), (k, _))| {
            *k == g
                && matches!(decoder(d), Ok(Enveloppe { message: Message::Texte { x }, .. }) if x == texte)
        })
        .filter_map(|(_, (_, auteur))| *auteur)
        .collect()
    }

    /// `i` écrit, chacun des `lecteurs` lit une fois, de lui.
    fn dire_a(&mut self, i: usize, g: Ik, lecteurs: &[usize], texte: &str) {
        assert!(self.ecrire_a(i, g, texte).is_ok());
        for j in lecteurs {
            assert_eq!(self.lu(*j, g, texte), [ik(i as u8 + 1)], "{texte} chez {j}");
        }
    }

    fn fiche(&self, i: usize, g: Ik) -> FicheGroupe {
        self.moteur(i).fiche(&g).unwrap()
    }

    /// Numéro d'appareil, administrateur, présent.
    fn membres(&self, i: usize, g: Ik) -> Vec<(usize, bool, bool)> {
        let n = |x: &Ik| (0..self.apps.len()).find(|i| ik(*i as u8 + 1) == *x);
        let l = self.fiche(i, g).membres;
        l.iter()
            .map(|m| (n(&m.ik).unwrap(), m.administrateur, m.pseudo.is_some()))
            .collect()
    }

    fn quitter(&mut self, i: usize, g: Ik) {
        let d = self.ev(i, |demande| Evenement::QuitterGroupe { demande, ik: g });
        assert_eq!(self.apps[i].reponses[&d], Ok(None));
    }

    /// Plus rien du groupe chez `i`.
    fn sans_groupe(&self, i: usize, g: Ik, boite: &IdBoite) {
        assert_eq!(self.moteur(i).fiche(&g), None);
        assert!(!self.apps[i].disque.contains_key(boite));
        assert!(!self.apps[i].coffre.iter().any(|x| x.0 == g));
        assert_eq!(self.apps[i].p4.terminees, [g]);
    }

    fn en_attente(&self, i: usize, boite: &IdBoite) -> usize {
        self.disque(i, boite)["envois"].as_array().unwrap().len()
    }
}

#[test]
fn groupe_cree_invite_accepte_ecrit() {
    let mut m = Monde::etoile(3);
    let (g, boite) = m.creer_groupe("Vacances");
    assert_eq!(m.membres(A, g), [(A, true, true)]);
    assert_eq!((m.serveur.creees, m.apps[A].rentres), (2 + 1 - 1, 1));
    assert_eq!(m.point(&boite), Some(0));

    let gestes = vec![GesteGroupe::Inviter(ik(2)), GesteGroupe::Inviter(ik(3))];
    assert_eq!(m.gerer(A, g, gestes), Ok(None));
    // Invités, pas entrés : ils n'ont que l'invitation, par la discussion à deux.
    let l = [(A, true, true), (B, false, false), (C, false, false)];
    assert_eq!(m.membres(A, g), l);
    assert_eq!(m.invitation(B).unwrap().1, "Vacances");
    assert_eq!(m.moteur(B).fiche(&g), None);
    m.ecrire_a(A, g, "avant").unwrap();
    assert!(m.lu(B, g, "avant").is_empty());

    m.entrer(B);
    assert_eq!(m.apps[B].rentres, 1);
    let l = [(A, true, true), (B, false, true), (C, false, false)];
    assert_eq!((m.membres(A, g), m.membres(B, g)), (l.into(), l.into()));
    m.dire_a(B, g, &[A], "entré");
    assert!(m.lu(B, g, "avant").is_empty(), "rien d'avant son entrée");
    m.entrer(C);
    m.dire_a(C, g, &[A, B], "moi aussi");
    m.dire_a(A, g, &[B, C], "bienvenue");
    let f = m.fiche(C, g);
    assert_eq!((f.nom.as_str(), f.membres.len()), ("Vacances", 3));
    for i in [A, B, C] {
        assert_eq!(m.en_attente(i, &boite), 0);
        assert_eq!(m.apps[i].revenus, 0);
    }
}

/// Une invitation sans réponse ne laisse rien ; retirée, elle n'ouvre plus rien.
#[test]
fn invitation_retiree() {
    let mut m = Monde::etoile(3);
    let (g, boite) = m.creer_groupe("Vacances");
    m.gerer(A, g, vec![GesteGroupe::Inviter(ik(2))]).unwrap();
    assert!(!m.apps[B].coffre.iter().any(|x| x.0 == g));
    m.gerer(A, g, vec![GesteGroupe::Retirer(ik(2))]).unwrap();
    m.entrer(B);
    m.avancer(HEURE);
    m.sans_groupe(B, g, &boite);
    assert_eq!((m.apps[B].rentres, m.membres(A, g).len()), (0, 1));
    // Invité à nouveau.
    m.gerer(A, g, vec![GesteGroupe::Inviter(ik(2))]).unwrap();
    m.entrer(B);
    m.dire_a(B, g, &[A], "me voilà");
}

#[test]
fn nom_et_administrateurs() {
    let (mut m, g, _) = Monde::trio();
    let renommer = |n: &str| vec![GesteGroupe::Renommer(n.into())];
    let nommer = |i: usize, administrateur| {
        let ik = ik(i as u8 + 1);
        vec![GesteGroupe::Nommer { ik, administrateur }]
    };
    let refus = Err(Erreur::Moteur(shhdrop_salon::Error::CommitRefuse));
    assert_eq!(m.gerer(B, g, renommer("À moi")), refus);
    assert_eq!(m.gerer(A, g, nommer(A, false)), refus);
    assert_eq!(m.gerer(A, g, nommer(B, true)), Ok(None));
    assert_eq!(m.gerer(B, g, renommer("Été")), Ok(None));
    assert_eq!(m.gerer(B, g, nommer(A, false)), Ok(None));
    assert_eq!(m.gerer(A, g, renommer("Hiver")), refus);
    for i in [A, B, C] {
        assert_eq!(m.fiche(i, g).nom, "Été");
        let l = [(A, false, true), (B, true, true), (C, false, true)];
        assert_eq!(m.membres(i, g), l);
    }
    // Seuls les contacts de qui invite.
    let r = m.gerer(B, g, vec![GesteGroupe::Inviter(ik(9))]);
    assert_eq!(r, Err(Erreur::ConversationInconnue));
}

#[test]
fn membre_retire() {
    let (mut m, g, boite) = Monde::trio();
    m.gerer(A, g, vec![GesteGroupe::Retirer(ik(2))]).unwrap();
    assert_eq!(m.serveur.boites[&boite].lecteurs.len(), 2);
    m.dire_a(A, g, &[C], "entre nous");
    assert!(m.lu(B, g, "entre nous").is_empty());
    m.avancer(HEURE);
    m.sans_groupe(B, g, &boite);
    let r = m.ecrire_a(B, g, "encore là");
    assert_eq!(r, Err(Erreur::ConversationInconnue));
    // Son invitation d'avant ne le fait plus entrer.
    m.apps[B].p4.terminees.clear();
    m.entrer(B);
    m.avancer(HEURE);
    m.sans_groupe(B, g, &boite);
    assert_eq!(m.membres(C, g).len(), 2);
}

/// Retiré pendant qu'il était hors ligne : le serveur ne le laisse plus lire, le point ne l'admet plus.
#[test]
fn membre_retire_hors_ligne() {
    let (mut m, g, boite) = Monde::trio();
    m.hors_ligne(B);
    m.gerer(A, g, vec![GesteGroupe::Retirer(ik(2))]).unwrap();
    m.en_ligne(B);
    m.avancer(HEURE);
    m.sans_groupe(B, g, &boite);
    m.dire_a(C, g, &[A], "sans lui");
}

#[test]
fn quitter() {
    let (mut m, g, boite) = Monde::trio();
    m.quitter(B, g);
    m.sans_groupe(B, g, &boite);
    assert_eq!(m.membres(C, g), [(A, true, true), (C, false, true)]);
    m.dire_a(C, g, &[A], "il est parti");
    // Dernier administrateur : C le devient, puis le retire.
    m.quitter(A, g);
    m.sans_groupe(A, g, &boite);
    assert_eq!(m.membres(C, g), [(C, true, true)]);
    assert!(!m.serveur.boites[&boite].fermee);
    m.quitter(C, g);
    m.sans_groupe(C, g, &boite);
    assert!(m.serveur.boites[&boite].fermee);
}

/// Hors ligne, puis app fermée : le départ est gardé et se fait au retour.
#[test]
fn quitter_hors_ligne() {
    let (mut m, g, boite) = Monde::trio();
    m.hors_ligne(A);
    m.quitter(A, g);
    assert!(m.moteur(A).fiche(&g).is_some());
    m.tuer(A);
    m.apps[A].en_ligne = true;
    m.ouvrir(A);
    m.avancer(MINUTE);
    m.sans_groupe(A, g, &boite);
    assert_eq!(m.membres(C, g), [(B, true, true), (C, false, true)]);
}

/// Deux administrateurs au même moment : un seul Commit passe, l'autre est refait.
#[test]
fn deux_gestes_en_meme_temps() {
    let (mut m, g, boite) = Monde::trio();
    let nommer = GesteGroupe::Nommer {
        ik: ik(2),
        administrateur: true,
    };
    m.gerer(A, g, vec![nommer]).unwrap();
    m.serveur.retenir = true;
    m.gerer(A, g, vec![GesteGroupe::Renommer("Été".into())])
        .unwrap();
    m.gerer(B, g, vec![GesteGroupe::Retirer(ik(3))]).unwrap();
    m.liberer();
    for i in [A, B] {
        assert_eq!(m.fiche(i, g).nom, "Été");
        assert_eq!(m.membres(i, g), [(A, true, true), (B, true, true)]);
        assert_eq!(m.en_attente(i, &boite), 0);
        let c = Conv::de_json(&m.disque(i, &boite)).unwrap();
        let y = c.groupe.unwrap();
        assert!(y.gestes.is_empty() && !y.lecteurs_dus && y.depart == Depart::Non);
    }
    m.avancer(HEURE);
    m.sans_groupe(C, g, &boite);
    m.dire_a(B, g, &[A], "à deux");
}

/// Geste fait hors ligne, app fermée avant l'accusé.
#[test]
fn geste_garde() {
    let (mut m, g, boite) = Monde::trio();
    m.hors_ligne(A);
    m.gerer(A, g, vec![GesteGroupe::Renommer("Été".into())])
        .unwrap();
    m.gerer(A, g, vec![GesteGroupe::Retirer(ik(3))]).unwrap();
    m.tuer(A);
    m.dire_a(B, g, &[C], "pendant ce temps");
    m.apps[A].en_ligne = true;
    m.ouvrir(A);
    m.avancer(MINUTE);
    assert_eq!(m.lu(A, g, "pendant ce temps"), [ik(2)]);
    assert_eq!(m.fiche(B, g).nom, "Été");
    assert_eq!(m.membres(B, g).len(), 2);
    assert_eq!(m.serveur.boites[&boite].lecteurs.len(), 2);
    m.dire_a(B, g, &[A], "bien noté");
}

/// Nouveau téléphone, trou, état illisible : chacun revient par le point, sans qu'on l'invite.
#[test]
fn revenir_dans_le_groupe() {
    let (mut m, g, boite) = Monde::trio();
    m.rouvrir(B);
    let c = Conv::de_json(&m.disque(B, &boite)).unwrap();
    assert!(c.groupe.is_some() && !c.profil);
    m.dire_a(A, g, &[B, C], "te revoilà");
    m.dire_a(B, g, &[A, C], "oui");
    assert_eq!(m.membres(A, g).len(), 3);
    // B est revenu dans sa discussion avec A, qui le dit ; dans le groupe, rien.
    assert_eq!((m.apps[A].revenus, m.apps[C].revenus), (1, 0));

    m.hors_ligne(C);
    m.dire_a(A, g, &[B], "manqué");
    m.purger(&boite);
    m.en_ligne(C);
    m.dire_a(C, g, &[A, B], "après le trou");
    m.dire_a(A, g, &[B, C], "ordre");
    assert_eq!(m.membres(C, g)[0], (A, true, true));
    assert_eq!(m.serveur.boites[&boite].lecteurs.len(), 3);
}

/// Base du serveur perdue : les boîtes reviennent vides, le premier Commit repose le point.
#[test]
fn base_perdue() {
    let (mut m, g, boite) = Monde::trio();
    let x = m.serveur.boites.get_mut(&boite).unwrap();
    (x.point, x.suite) = (None, BTreeMap::new());
    m.serveur.base = [9; 16];
    for i in [A, B, C] {
        m.couper(i, 1006);
    }
    m.vider();
    m.avancer(2 * MINUTE);
    assert!(m.point(&boite).is_some());
    m.rouvrir(C);
    m.avancer(MINUTE);
    m.dire_a(C, g, &[A, B], "revenu quand même");
}

/// Personne ne lit la boîte d'un groupe avec un appareil qu'on n'y a pas mis ; un membre qui
/// remplace les lecteurs n'écarte personne pour longtemps.
#[test]
fn lecteurs_remplaces_par_un_membre() {
    let (mut m, g, boite) = Monde::trio();
    let b = m.apps[B].lecture(&boite);
    let x = m.serveur.boites.get_mut(&boite).unwrap();
    x.lecteurs.retain(|l, _| *l == b);
    m.serveur.abonnes.retain(|a| a.1 != boite || a.3 == b);
    for i in [A, C] {
        m.couper(i, 1006);
    }
    m.vider();
    m.avancer(2 * MINUTE);
    m.dire_a(B, g, &[A, C], "toujours là");
}

/// Le minuteur du groupe s'applique à chaque message ; un message rejoué ne revient pas.
#[test]
fn minuteur_du_groupe() {
    let (mut m, g, _) = Monde::trio();
    m.gerer(A, g, vec![GesteGroupe::Minuteur(Minuteur::UnJour)])
        .unwrap();
    assert_eq!(m.fiche(C, g).minuteur, Minuteur::UnJour);
}

/// Ni appel ni blocage dans un groupe.
#[test]
fn gestes_a_deux_refuses() {
    let (mut m, g, boite) = Monde::trio();
    let d = m.ev(A, |demande| Evenement::Relais { demande, ik: g });
    let r = m.apps[A].p4.relais.remove(&d).unwrap();
    assert!(matches!(r, Err(Erreur::ConversationInconnue)));
    let d = m.ev(A, |demande| Evenement::SignalerAppel {
        demande,
        ik: g,
        message: Box::new(Message::AppelFin {
            appel: [1; 16],
            gratuit: true,
        }),
    });
    assert_eq!(m.apps[A].reponses[&d], Err(Erreur::PasMaintenant));
    assert!(!m.serveur.boites[&boite].fermee);
}

/// Assez de monde pour un point de plusieurs morceaux, par le vrai chemin : posé, lu, relu quand
/// il change en route.
#[test]
fn point_en_morceaux() {
    let mut m = Monde::etoile(2);
    let (g, boite) = m.creer_groupe("Village");
    m.inviter_et_entrer(g, &[B]);
    let mut n = 2;
    while m.serveur.boites[&boite].suite.is_empty() {
        m.ajouter_ami(n);
        // Dépôts espacés par le transport.
        m.avancer(5_000);
        m.inviter_et_entrer(g, &[n]);
        m.tuer(n);
        n += 1;
        assert!(n < 100);
    }
    m.rouvrir(B);
    m.dire_a(B, g, &[A], "revenu en morceaux");
    assert_eq!(m.membres(B, g).len(), n);
}

/// Pas de jeton : rien ne reste, ni au coffre ni sur l'appareil.
#[test]
fn groupe_sans_jeton() {
    let mut m = Monde::etoile(2);
    m.sans_jeton = true;
    let nom = "Vacances".to_owned();
    let d = m.ev(A, |demande| Evenement::CreerGroupe { demande, nom });
    assert!(m.apps[A].reponses[&d].is_err());
    assert_eq!((m.apps[A].coffre.len(), m.apps[A].disque.len()), (1, 1));
    let nom = String::new();
    let d = m.ev(A, |demande| Evenement::CreerGroupe { demande, nom });
    assert!(matches!(m.apps[A].reponses[&d], Err(Erreur::Moteur(_))));
}

/// App tuée avant chacun de ses rangements, puis rouverte : le groupe est entier, ou absent.
#[test]
fn creation_coupee_partout() {
    for n in 1.. {
        let mut m = Monde::etoile(2);
        m.apps[A].tuer_au_rangement = Some(n);
        let nom = "Vacances".to_owned();
        m.ev(A, |demande| Evenement::CreerGroupe { demande, nom });
        let fini = m.apps[A].m.is_some();
        m.ouvrir(A);
        // `S_conv` au coffre, boîte jamais créée : oublié après trois lectures sans réponse.
        m.avancer(4 * HEURE);
        let groupes: Vec<Ik> = m.moteur(A).groupes().copied().collect();
        assert_eq!(m.apps[A].coffre.len(), 1 + groupes.len(), "{n}");
        assert_eq!(m.apps[A].disque.len(), 1 + groupes.len(), "{n}");
        if let [g] = groupes[..] {
            m.inviter_et_entrer(g, &[B]);
            m.dire_a(B, g, &[A], "entier");
        }
        if fini {
            assert!(n > 2 && groupes.len() == 1);
            return;
        }
    }
}

#[test]
fn entree_coupee_partout() {
    for n in 1.. {
        let mut m = Monde::etoile(2);
        let (g, _) = m.creer_groupe("Vacances");
        m.gerer(A, g, vec![GesteGroupe::Inviter(ik(2))]).unwrap();
        let s = m.invitation(B).unwrap().0;
        m.apps[B].tuer_au_rangement = Some(n);
        m.ev(B, |demande| Evenement::EntrerGroupe {
            demande,
            s_conv: Zeroizing::new(s),
        });
        let fini = m.apps[B].m.is_some();
        m.ouvrir(B);
        m.avancer(MINUTE);
        if m.moteur(B).fiche(&g).is_none() {
            assert_eq!(n, 1, "rien de gardé : l'invitation est toujours là");
            m.entrer(B);
        }
        m.dire_a(B, g, &[A], "entré");
        m.dire_a(A, g, &[B], "oui");
        if fini {
            assert!(n > 2);
            return;
        }
    }
}

#[test]
fn gestes_et_depart_coupes_partout() {
    for n in 1.. {
        let (mut m, g, boite) = Monde::trio();
        m.apps[A].tuer_au_rangement = Some(n);
        let gestes = vec![GesteGroupe::Retirer(ik(3))];
        m.ev(A, |demande| Evenement::Gerer {
            demande,
            ik: g,
            gestes,
        });
        m.ev(A, |demande| Evenement::QuitterGroupe { demande, ik: g });
        let fini = m.apps[A].m.is_some();
        m.ouvrir(A);
        m.avancer(MINUTE);
        // Demande perdue avant d'être gardée : la personne la refait.
        if m.moteur(A).fiche(&g).is_some() {
            let _ = m.gerer(A, g, vec![GesteGroupe::Retirer(ik(3))]);
            m.quitter(A, g);
            m.avancer(MINUTE);
        }
        assert!(m.moteur(A).fiche(&g).is_none(), "{n}");
        assert!(!m.apps[A].disque.contains_key(&boite), "{n}");
        assert_eq!(m.membres(B, g), [(B, true, true)], "{n}");
        if fini {
            assert!(n > 3);
            return;
        }
    }
}

/// Un membre dépose une trame d'une époque à venir, que personne n'a : passée, sans quitter le
/// groupe ni boucler.
#[test]
fn trame_d_une_epoque_inventee() {
    let (mut m, g, boite) = Monde::trio();
    // B garde son Commit pour lui et écrit à l'époque d'après.
    let id = IdentiteCompte::importer(&m.apps[B].identite).unwrap();
    let c = Conv::de_json(&m.disque(B, &boite)).unwrap();
    let mut conv = Conversation::importer(&c.mls).unwrap();
    let commit = conv.mettre_a_jour(&id).unwrap();
    let controle = EnTete4 {
        volatile: false,
        minuteur: Minuteur::Controle,
    };
    for t in conv.sceller(controle, &commit).unwrap() {
        // Elle se fusionne chez lui seul.
        conv.recevoir_trame(9_999, &t).unwrap();
    }
    let clair = enveloppe("personne ne lit");
    let mls = conv.envoyer(&id, &clair).unwrap();
    let en_tete = EnTete4 {
        volatile: false,
        minuteur: Minuteur::DesLu,
    };
    let trames = conv.sceller(en_tete, &mls).unwrap();
    m.tuer(B);
    for t in trames {
        m.injecter(boite, t.to_vec());
    }
    m.avancer(2 * HEURE);
    m.dire_a(A, g, &[C], "toujours là");
    m.dire_a(C, g, &[A], "oui");
    assert!(m.apps[C].p4.terminees.is_empty());
}
