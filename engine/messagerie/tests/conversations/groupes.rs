//! Groupes (`src/conversations/groupes.rs`), entre trois appareils ou plus et le même faux serveur.
use super::*;
use shhdrop_messagerie::{Depart, protocole};
use shhdrop_salon::{FicheGroupe, GesteGroupe, decoder_conv};

const C: usize = 2;

impl Monde {
    /// A a une discussion avec chacun des `n - 1` autres, qui ne se connaissent pas.
    pub(super) fn etoile(n: usize) -> Self {
        let (mut m, _) = Self::nouveau();
        for i in 2..n {
            m.ajouter_ami(i, |_| true);
        }
        m
    }

    /// Un appareil de plus, numéro `i`, identité `i + 1`, lié à A par une boîte qui convient.
    pub(super) fn ajouter_ami(&mut self, i: usize, convient: impl Fn(&IdBoite) -> bool) {
        assert_eq!(self.ajouter_app(B), i);
        let n = i as u8 + 1;
        let id = identite(n);
        self.apps[i].graine = n;
        let kp = key_package_compte(&id).unwrap();
        let a = IdentiteCompte::importer(&self.apps[A].identite).unwrap();
        let (ca, w) = loop {
            let (c, w) = creer_conversation(&a, &kp, &ik(n)).unwrap();
            if convient(c.cles().boite()) {
                break (c, w);
            }
        };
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

    pub(super) fn creer_groupe(&mut self, nom: &str) -> (Ik, IdBoite) {
        let nom = nom.to_owned();
        let d = self.ev(A, |demande| Evenement::CreerGroupe { demande, nom });
        assert_eq!(self.apps[A].reponses[&d], Ok(None));
        let (g, s, _) = *self.apps[A].coffre.last().unwrap();
        assert_eq!(g, id_groupe(&s));
        (g, *cles_boite(&s).boite())
    }

    pub(super) fn gerer(
        &mut self,
        i: usize,
        g: Ik,
        gestes: Vec<GesteGroupe>,
    ) -> Result<Option<Id>, Erreur> {
        let d = self.demander_gestes(i, g, gestes);
        self.apps[i].reponses[&d]
    }

    pub(super) fn demander_gestes(&mut self, i: usize, g: Ik, gestes: Vec<GesteGroupe>) -> u64 {
        self.ev(i, |demande| Evenement::Gerer {
            demande,
            ik: g,
            gestes,
        })
    }

    /// `S_conv`, jeton d'accès et nom de la dernière invitation reçue par `i`.
    pub(super) fn invitation(&self, i: usize) -> Option<([u8; 32], [u8; 32], String)> {
        self.apps[i]
            .recus
            .iter()
            .rev()
            .find_map(|(d, _)| match decoder_conv(d).ok()??.message {
                MessageConv::Groupe { s_conv, acces, nom } => {
                    Some((*s_conv.as_bytes(), *acces.as_bytes(), nom))
                }
                _ => None,
            })
    }

    pub(super) fn accepter_invitation(&mut self, i: usize) -> u64 {
        let (s, acces, _) = self.invitation(i).unwrap();
        self.ev(i, |demande| Evenement::EntrerGroupe {
            demande,
            acces,
            s_conv: Zeroizing::new(s),
        })
    }

    fn entrer(&mut self, i: usize) {
        let d = self.accepter_invitation(i);
        assert_eq!(self.apps[i].reponses[&d], Ok(None));
    }

    pub(super) fn inviter_et_entrer(&mut self, g: Ik, qui: &[usize]) {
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

    pub(super) fn demander_d_ecrire(&mut self, i: usize, g: Ik, texte: &str) -> u64 {
        let donnees = encoder(&Enveloppe {
            id: shhdrop_salon::nouvel_id().unwrap(),
            heure_ms: T0 + self.t,
            regle: Regle::Desactive,
            message: Message::Texte { x: texte.into() },
        });
        self.ev(i, |demande| Evenement::Ecrire {
            demande,
            ik: g,
            donnees: donnees.unwrap(),
            minuteur: 5,
            retire: None,
        })
    }

    fn ecrire_a(&mut self, i: usize, g: Ik, texte: &str) -> Result<Option<Id>, Erreur> {
        let d = self.demander_d_ecrire(i, g, texte);
        self.apps[i].reponses[&d]
    }

    /// Auteurs du texte `texte` reçu par `i` dans `g`.
    pub(super) fn lu(&self, i: usize, g: Ik, texte: &str) -> Vec<Ik> {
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
    pub(super) fn dire_a(&mut self, i: usize, g: Ik, lecteurs: &[usize], texte: &str) {
        assert!(self.ecrire_a(i, g, texte).is_ok());
        for j in lecteurs {
            assert_eq!(self.lu(*j, g, texte), [ik(i as u8 + 1)], "{texte} chez {j}");
        }
    }

    pub(super) fn fiche(&self, i: usize, g: Ik) -> FicheGroupe {
        self.moteur(i).fiche(&g).unwrap()
    }

    /// Numéro d'appareil, administrateur, présent.
    pub(super) fn membres(&self, i: usize, g: Ik) -> Vec<(usize, bool, bool)> {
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
    assert_eq!(m.invitation(B).unwrap().2, "Vacances");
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

/// Une app modifiée qui se dit d'accord sans qu'on lui ait rien proposé n'est présentée à personne ;
/// proposée, elle l'est une fois.
#[test]
fn accord_sans_proposition() {
    let mut m = Monde::etoile(3);
    let (groupe, _) = m.creer_groupe("Vacances");
    m.inviter_et_entrer(groupe, &[B]);
    let accord = |m: &mut Monde, n: u8| {
        let donnees = encoder_conv(&EnveloppeConv {
            id: [n; 16],
            heure_ms: T0 + m.t,
            regle: Regle::Desactive,
            message: MessageConv::GroupeAccord { groupe },
        });
        let d = m.ev(C, |demande| Evenement::Ecrire {
            demande,
            ik: ik(1),
            donnees: donnees.unwrap(),
            minuteur: 5,
            retire: None,
        });
        assert!(m.apps[C].reponses[&d].is_ok());
        let candidat = |d: &[u8]| {
            let e = decoder_conv(d).unwrap();
            matches!(e, Some(e) if matches!(e.message, MessageConv::GroupeCandidat { .. }))
        };
        m.apps[B].recus.iter().filter(|(d, _)| candidat(d)).count()
    };
    assert_eq!(accord(&mut m, 1), 0);
    // A n'administre plus : il propose, comme tout membre.
    let nommer = |n, administrateur| GesteGroupe::Nommer {
        ik: ik(n),
        administrateur,
    };
    let gestes = vec![nommer(2, true), nommer(1, false)];
    m.gerer(A, groupe, gestes).unwrap();
    m.gerer(A, groupe, vec![GesteGroupe::Inviter(ik(3))])
        .unwrap();
    assert_eq!(m.membres(A, groupe).len(), 2);
    assert_eq!(accord(&mut m, 2), 1);
    assert_eq!(accord(&mut m, 2), 1);
}

/// Groupe de A, membre, et B, administrateur ; C, que seul A connaît, dit son accord.
fn proposer(reglages: Vec<GesteGroupe>) -> (Monde, Ik) {
    let mut m = Monde::etoile(3);
    let (groupe, _) = m.creer_groupe("Vacances");
    m.inviter_et_entrer(groupe, &[B]);
    let nommer = |n, administrateur| GesteGroupe::Nommer {
        ik: ik(n),
        administrateur,
    };
    m.gerer(A, groupe, vec![nommer(2, true), nommer(1, false)])
        .unwrap();
    m.gerer(A, groupe, vec![GesteGroupe::Inviter(ik(3))])
        .unwrap();
    m.gerer(B, groupe, reglages).unwrap();
    let donnees = encoder_conv(&EnveloppeConv {
        id: [1; 16],
        heure_ms: T0 + m.t,
        regle: Regle::Desactive,
        message: MessageConv::GroupeAccord { groupe },
    });
    m.ev(C, |demande| Evenement::Ecrire {
        demande,
        ik: ik(1),
        donnees: donnees.unwrap(),
        minuteur: 5,
        retire: None,
    });
    (m, groupe)
}

fn candidats(m: &Monde, i: usize) -> usize {
    let l = m.apps[i].recus.iter();
    l.filter(|(d, _)| {
        let e = decoder_conv(d).unwrap();
        matches!(e, Some(e) if matches!(e.message, MessageConv::GroupeCandidat { .. }))
    })
    .count()
}

/// Par défaut, un administrateur accepte ; sans ce réglage, son app le fait, et elle seule.
#[test]
fn accord_de_l_app() {
    let (mut m, g) = proposer(vec![]);
    assert_eq!((candidats(&m, B), m.membres(B, g).len()), (1, 2));
    assert!(m.invitation(C).is_none());
    // Changé après coup : les propositions d'avant attendent encore une personne.
    m.gerer(B, g, vec![GesteGroupe::Accord(false)]).unwrap();
    assert_eq!(m.membres(B, g).len(), 2);

    let (mut m, g) = proposer(vec![GesteGroupe::Accord(false)]);
    assert_eq!(m.membres(B, g).len(), 3);
    m.entrer(C);
    m.dire_a(C, g, &[A, B], "entré sans attendre");
}

/// Membres qui n'invitent pas : leur app refuse, et celle des autres ignore une app modifiée.
#[test]
fn membres_sans_invitation() {
    for accord in [true, false] {
        let reglages = vec![
            GesteGroupe::MembresInvitent(false),
            GesteGroupe::Accord(accord),
        ];
        let (mut m, g) = proposer(reglages);
        assert_eq!((candidats(&m, B), m.membres(B, g).len()), (0, 2));
        let inviter = vec![GesteGroupe::Inviter(ik(3))];
        assert_eq!(m.gerer(A, g, inviter), Err(Erreur::NonAdministrateur));
        let ouvrir = vec![GesteGroupe::MembresInvitent(true)];
        assert!(m.gerer(A, g, ouvrir).is_err());
        m.dire_a(A, g, &[B], "toujours là");
    }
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
    let mut image = vec![9; 7_500];
    image[..3].copy_from_slice(&[0xFF, 0xD8, 0xFF]);
    let photo = vec![GesteGroupe::Photo(Some(image.clone()))];
    assert_eq!(m.gerer(B, g, photo.clone()), refus);
    // Changée sans réseau, app relancée : elle part au retour.
    m.hors_ligne(A);
    m.ev(A, |demande| Evenement::Gerer {
        demande,
        ik: g,
        gestes: photo,
    });
    m.tuer(A);
    m.apps[A].en_ligne = true;
    m.ouvrir(A);
    m.avancer(MINUTE);
    assert!((0..3).all(|i| m.fiche(i, g).photo.as_ref() == Some(&image)));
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

/// B prend sa place alors que l'entrée de C est déjà dans la boîte, sans que le point la dise encore : il la lit, et
/// refait la sienne.
#[test]
fn deux_entrees_en_meme_temps() {
    let mut m = Monde::etoile(3);
    let (g, _) = m.creer_groupe("Vacances");
    let inviter = [2, 3].map(|n| GesteGroupe::Inviter(ik(n)));
    m.gerer(A, g, inviter.into()).unwrap();
    m.retenir(POSER_POINT, Retenue::Attente);
    m.entrer(C);
    let (s, acces, _) = m.invitation(B).unwrap();
    m.ev(B, |demande| Evenement::EntrerGroupe {
        demande,
        acces,
        s_conv: Zeroizing::new(s),
    });
    m.lacher(POSER_POINT);
    m.avancer(MINUTE);
    for i in [A, B, C] {
        assert_eq!(m.membres(i, g).len(), 3, "vus par {i}");
    }
    m.dire_a(B, g, &[A, C], "tous là");
}

/// Gestes faits hors ligne qui ne tiennent pas dans un seul Commit : nommer qui l'on vient d'inviter, réinviter qui l'on
/// vient de retirer. Ils se suivent, et tous les membres les acceptent.
#[test]
fn gestes_qui_se_suivent() {
    for (premier, second) in [
        (
            GesteGroupe::Inviter(ik(4)),
            GesteGroupe::Nommer {
                ik: ik(4),
                administrateur: true,
            },
        ),
        (GesteGroupe::Retirer(ik(3)), GesteGroupe::Inviter(ik(3))),
    ] {
        let (mut m, g, _) = Monde::trio();
        m.ajouter_ami(3, |_| true);
        let chef = GesteGroupe::Nommer {
            ik: ik(2),
            administrateur: true,
        };
        m.gerer(A, g, vec![chef]).unwrap();
        let i = if premier == GesteGroupe::Retirer(ik(3)) {
            C
        } else {
            3
        };
        m.hors_ligne(A);
        m.demander_gestes(A, g, vec![premier]);
        m.demander_gestes(A, g, vec![second]);
        // Un Commit passé avant les défait : ils sont refaits ensemble.
        m.gerer(B, g, vec![GesteGroupe::Renommer("Été".into())])
            .unwrap();
        m.en_ligne(A);
        assert_eq!(m.membres(A, g).last(), Some(&(i, i == 3, false)));
        assert_eq!(m.membres(B, g), m.membres(A, g));
        m.entrer(i);
        m.dire_a(i, g, &[A, B], "entré");
    }
}

/// Une liste partie avant l'entrée de B arrive après : le serveur lui garde la place prise avec son invitation, et son
/// message passe.
#[test]
fn liste_partie_avant_l_entree() {
    let mut m = Monde::etoile(4);
    let (g, boite) = m.creer_groupe("Vacances");
    m.inviter_et_entrer(g, &[C]);
    let chef = GesteGroupe::Nommer {
        ik: ik(3),
        administrateur: true,
    };
    m.gerer(A, g, vec![chef, GesteGroupe::Inviter(ik(2))])
        .unwrap();
    m.retenir(LISTER, Retenue::Attente);
    m.gerer(A, g, vec![GesteGroupe::Inviter(ik(4))]).unwrap();
    m.gerer(C, g, vec![GesteGroupe::Renommer("Été".into())])
        .unwrap();
    m.entrer(B);
    m.dire_a(B, g, &[A, C], "entré");
    let (_, _, liste) = m.serveur.en_attente.remove(0);
    m.serveur.repondre(&liste);
    m.ecrire_a(B, g, "me voilà").unwrap();
    m.lacher(LISTER);
    m.avancer(MINUTE);
    assert_eq!(m.lu(A, g, "me voilà"), [ik(2)]);
    assert_eq!(m.disque(B, &boite)["refuses"], json!([]));
}

/// B entre avec la liste de A, qui ne sait pas encore que C vient de changer les clés et pose un point déjà dépassé.
fn cles_changees_avant_la_liste(depuis_la_fin: bool) -> (Monde, Ik) {
    let mut m = Monde::etoile(3);
    let (g, _) = m.creer_groupe("Vacances");
    m.inviter_et_entrer(g, &[C]);
    let nommer = GesteGroupe::Nommer {
        ik: ik(3),
        administrateur: true,
    };
    m.gerer(A, g, vec![nommer]).unwrap();
    m.serveur.depuis_la_fin = depuis_la_fin;
    m.retenir(LISTER, Retenue::Attente);
    m.gerer(A, g, vec![GesteGroupe::Inviter(ik(2))]).unwrap();
    m.serveur.retenir = true;
    m.gerer(C, g, vec![GesteGroupe::Renommer("Été".into())])
        .unwrap();
    m.lacher(LISTER);
    m.entrer(B);
    (m, g)
}

fn ensemble(m: &mut Monde, g: Ik) {
    for i in [A, B, C] {
        assert_eq!((m.membres(i, g).len(), &*m.fiche(i, g).nom), (3, "Été"));
    }
    m.dire_a(B, g, &[A, C], "tous là");
}

#[test]
fn entre_malgre_un_changement_de_cles() {
    let (mut m, g) = cles_changees_avant_la_liste(false);
    m.liberer();
    m.avancer(MINUTE);
    ensemble(&mut m, g);
}

/// B a manqué un Commit et se croit dans le groupe : ce qu'il ne lit pas le lui apprend, il revient et redit.
#[test]
fn copie_a_part_reparee() {
    let (mut m, g) = cles_changees_avant_la_liste(true);
    m.ecrire_a(B, g, "seul").unwrap();
    m.liberer();
    m.avancer(MINUTE);
    m.ecrire_a(C, g, "ici").unwrap();
    m.ecrire_a(A, g, "là").unwrap();
    m.avancer(MINUTE);
    ensemble(&mut m, g);
    // Des messages ont pu se perdre entre-temps : il le dit.
    assert_eq!([A, B, C].map(|i| m.apps[i].manques), [0, 1, 0]);
    for i in [A, C] {
        assert_eq!(m.lu(i, g, "seul"), [ik(2)]);
    }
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

/// La liste n'est pas arrivée tout de suite et ne connaît pas encore C, déjà entré : écarté, il reprend sa
/// place avec son invitation.
#[test]
fn liste_en_retard() {
    let mut m = Monde::etoile(3);
    let (g, boite) = m.creer_groupe("Vacances");
    m.inviter_et_entrer(g, &[B]);
    m.retenir(LISTER, Retenue::Attente);
    m.gerer(A, g, vec![GesteGroupe::Inviter(ik(3))]).unwrap();
    m.lacher(LISTER);
    let avant = m.serveur.boites[&boite].clone();
    m.entrer(C);
    let x = m.serveur.boites.get_mut(&boite).unwrap();
    (x.lecteurs, x.administrateurs) = (avant.lecteurs, avant.administrateurs);
    m.serveur.ecarter(&boite);
    m.couper(C, 1006);
    m.vider();
    m.avancer(2 * MINUTE);
    m.dire_a(C, g, &[A, B], "toujours là");
    m.dire_a(A, g, &[B, C], "vu");
}

/// Empreintes de la boîte, chacune avec son rôle.
fn inscrits(m: &Monde, boite: &IdBoite) -> Vec<([u8; 32], bool)> {
    let x = &m.serveur.boites[boite];
    let role = |l: &[u8; 32]| (*l, x.administrateurs.contains(l));
    x.lecteurs.keys().map(role).collect()
}

impl Monde {
    /// Empreinte du jeton de `i` dans le groupe de secret `s`.
    fn empreinte(&self, i: usize, s: &[u8; 32]) -> [u8; 32] {
        let id = IdentiteCompte::importer(&self.apps[i].identite).unwrap();
        empreinte_lecteur(&id.jeton_membre(s).unwrap())
    }
}

/// Attaque : retiré, ou invité qui a dit non. Le jeton de chacun quitte la boîte, et ce qu'il garde
/// (`S_conv`, jeton d'accès) n'y ouvre plus rien.
#[test]
fn jetons_ecartes_avec_le_membre() {
    let (mut m, g, boite) = Monde::trio();
    let (s, acces, _) = m.invitation(B).unwrap();
    let (a, b, c) = (m.empreinte(A, &s), m.empreinte(B, &s), m.empreinte(C, &s));
    let mut tous = vec![(a, true), (b, false), (c, false)];
    tous.sort_unstable();
    assert_eq!(inscrits(&m, &boite), tous);
    m.gerer(A, g, vec![GesteGroupe::Retirer(ik(2))]).unwrap();
    tous.retain(|x| x.0 != b);
    assert_eq!(inscrits(&m, &boite), tous);

    // Invité de nouveau, puis invitation retirée sans réponse.
    m.gerer(A, g, vec![GesteGroupe::Inviter(ik(2))]).unwrap();
    let inscrit = |m: &Monde| m.serveur.boites[&boite].lit(&acces);
    assert!(inscrit(&m));
    m.gerer(A, g, vec![GesteGroupe::Retirer(ik(2))]).unwrap();
    assert!(!inscrit(&m));

    // Son app modifiée : avec l'écriture seule, son ancien jeton ou son invitation.
    let ecriture = *cles_boite(&s).ecriture();
    let jeton = {
        let id = IdentiteCompte::importer(&m.apps[B].identite).unwrap();
        *id.jeton_membre(&s).unwrap()
    };
    for membre in [None, Some(jeton), Some(acces)] {
        let id = [7; 16];
        for x in [
            protocole::lire_point(&id, &ecriture),
            protocole::poser_point(&id, &ecriture, &[0; 100]),
            protocole::lister(&id, &ecriture, 99, &[(b, true)], &[]).unwrap(),
            protocole::prendre_place(&id, &ecriture, &b),
        ] {
            let r = m.serveur.repondre(&protocole::au_nom(membre.as_ref(), x));
            assert_eq!((r[0], r[17]), (0x83, 1));
        }
    }
    m.dire_a(C, g, &[A], "entre nous");
}

/// Attaque : `S_conv` et les clés publiques ne donnent le jeton de personne, et l'app ne dit au serveur
/// aucun jeton d'un autre.
#[test]
fn chacun_ne_connait_que_son_jeton() {
    let (m, _, boite) = Monde::trio();
    for i in [A, B, C] {
        let s = m.invitation(B).unwrap().0;
        let sien = m.apps[i].lecture(&boite);
        assert_eq!(empreinte_lecteur(&sien), m.empreinte(i, &s));
        let c = Conv::de_json(&m.disque(i, &boite)).unwrap();
        let c = Conversation::importer(&c.mls).unwrap();
        for calculable in c.lecteurs() {
            assert!(!m.serveur.boites[&boite].lit(&calculable));
        }
    }
}

/// Seul un administrateur dit la liste : ni l'entrée ni le retour d'un membre ne la changent.
#[test]
fn seul_un_administrateur_dit_la_liste() {
    let (mut m, g, boite) = Monde::trio();
    // Création, puis invitation de B et de C.
    assert_eq!((m.vues(LISTER), m.vues(PLACE)), (2, 2));
    m.rouvrir(B);
    m.dire_a(B, g, &[A, C], "revenu");
    assert_eq!(m.vues(LISTER), 2);
    let r = m.gerer(B, g, vec![GesteGroupe::Retirer(ik(3))]);
    assert!(r.is_err());
    assert_eq!(m.serveur.boites[&boite].lecteurs.len(), 3);
}

/// Attaque : un administrateur retiré connaît les jetons d'accès qu'il a donnés. Ils partent avec lui.
#[test]
fn invitations_d_un_administrateur_retire() {
    let (mut m, g, boite) = Monde::trio();
    m.ajouter_ami(3, |_| true);
    let nommer = |i: usize| GesteGroupe::Nommer {
        ik: ik(i as u8 + 1),
        administrateur: true,
    };
    m.gerer(A, g, vec![nommer(B), GesteGroupe::Inviter(ik(4))])
        .unwrap();
    let acces = m.invitation(3).unwrap().1;
    assert!(m.serveur.boites[&boite].lit(&acces));
    m.gerer(B, g, vec![GesteGroupe::Retirer(ik(1))]).unwrap();
    let x = &m.serveur.boites[&boite];
    assert!(!x.lit(&acces) && x.lecteurs.len() == 2);
    m.entrer(3);
    m.avancer(HEURE);
    m.sans_groupe(3, g, &boite);
}

/// Nommé, il agit avant que la liste qui le nomme n'arrive : la sienne est refusée, puis redite.
#[test]
fn nomme_avant_la_liste() {
    let (mut m, g, boite) = Monde::trio();
    m.retenir(LISTER, Retenue::Attente);
    let nommer = GesteGroupe::Nommer {
        ik: ik(2),
        administrateur: true,
    };
    m.gerer(A, g, vec![nommer]).unwrap();
    let tenue = std::mem::take(&mut m.serveur.en_attente);
    m.tuer(A);
    m.serveur.requetes.remove(&LISTER);
    m.gerer(B, g, vec![GesteGroupe::Retirer(ik(3))]).unwrap();
    assert_eq!(m.serveur.boites[&boite].lecteurs.len(), 3);
    for (_, _, liste) in tenue {
        assert_eq!(m.serveur.repondre(&liste)[0], 0x87);
    }
    m.avancer(2 * MINUTE);
    assert_eq!(m.serveur.boites[&boite].lecteurs.len(), 2);
    let c = Conv::de_json(&m.disque(B, &boite)).unwrap();
    assert!(!c.groupe.unwrap().lecteurs_dus);
}

/// Deux retraits à la suite, listes arrivées à l'envers : l'ancienne est refusée.
#[test]
fn listes_a_l_envers() {
    let (mut m, g, boite) = Monde::trio();
    let nommer = GesteGroupe::Nommer {
        ik: ik(2),
        administrateur: true,
    };
    m.ajouter_ami(3, |_| true);
    m.gerer(A, g, vec![nommer, GesteGroupe::Inviter(ik(4))])
        .unwrap();
    m.entrer(3);
    m.retenir(LISTER, Retenue::Attente);
    m.gerer(A, g, vec![GesteGroupe::Retirer(ik(3))]).unwrap();
    m.gerer(B, g, vec![GesteGroupe::Retirer(ik(4))]).unwrap();
    m.serveur.en_attente.reverse();
    m.lacher(LISTER);
    let s = m.invitation(B).unwrap().0;
    let mut l = vec![(m.empreinte(A, &s), true), (m.empreinte(B, &s), true)];
    l.sort_unstable();
    assert_eq!(inscrits(&m, &boite), l);
    m.avancer(MINUTE);
    assert_eq!(inscrits(&m, &boite), l);
    m.dire_a(A, g, &[B], "à deux");
}

/// Dernier administrateur, il ne part qu'une fois son remplaçant connu du serveur.
#[test]
fn depart_apres_la_liste() {
    let (mut m, g, boite) = Monde::trio();
    m.retenir(LISTER, Retenue::Attente);
    m.quitter(A, g);
    assert!(m.moteur(A).fiche(&g).is_some());
    m.lacher(LISTER);
    m.avancer(MINUTE);
    m.sans_groupe(A, g, &boite);
    let s = m.invitation(B).unwrap().0;
    let mut l = vec![(m.empreinte(B, &s), true), (m.empreinte(C, &s), false)];
    l.sort_unstable();
    assert_eq!(inscrits(&m, &boite), l);
}

/// Base du serveur perdue pour de bon : la boîte revient par l'administrateur, contre un jeton ; les autres
/// attendent sans en demander.
#[test]
fn boite_recreee_par_un_administrateur() {
    let (mut m, g, boite) = Monde::trio();
    let creees = m.serveur.creees;
    m.hors_ligne(A);
    m.serveur.boites.clear();
    m.serveur.base = [9; 16];
    for i in [B, C] {
        m.couper(i, 1006);
    }
    m.vider();
    m.avancer(5 * MINUTE);
    assert!(!m.serveur.boites.contains_key(&boite));
    m.en_ligne(A);
    m.avancer(10 * MINUTE);
    assert!(m.serveur.boites[&boite].groupe.is_some());
    assert_eq!(m.serveur.boites[&boite].lecteurs.len(), 3);
    assert!(m.serveur.creees > creees);
    m.dire_a(C, g, &[A, B], "revenue");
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
        m.ajouter_ami(n, |_| true);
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
        let (s, acces, _) = m.invitation(B).unwrap();
        m.apps[B].tuer_au_rangement = Some(n);
        m.ev(B, |demande| Evenement::EntrerGroupe {
            demande,
            acces,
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

/// App modifiée : trames illisibles à l'époque du groupe. Chacun relit le point une fois, se sait dans la bonne copie et
/// n'en sort pas.
#[test]
fn trames_illisibles_sans_effet() {
    let (mut m, g, boite) = Monde::trio();
    let id = IdentiteCompte::importer(&m.apps[B].identite).unwrap();
    let c = Conv::de_json(&m.disque(B, &boite)).unwrap();
    let mut conv = Conversation::importer(&c.mls).unwrap();
    let mut mls = conv.envoyer(&id, &enveloppe("illisible")).unwrap();
    *mls.last_mut().unwrap() ^= 1;
    let en_tete = EnTete4 {
        volatile: false,
        minuteur: Minuteur::SeptJours,
    };
    m.tuer(B);
    let (commits, lectures) = (m.serveur.boites[&boite].rang, m.vues(LIRE_POINT));
    for _ in 0..20 {
        for t in conv.sceller(en_tete, &mls).unwrap() {
            m.injecter(boite, t.to_vec());
        }
    }
    assert_eq!(m.serveur.boites[&boite].rang, commits + 20);
    assert_eq!(m.vues(LIRE_POINT), lectures + 2);
    assert_eq!([A, C].map(|i| m.apps[i].manques), [0, 0]);
    m.dire_a(A, g, &[C], "toujours là");
}

/// App modifiée : elle dit cent fois qu'elle part. Un seul retrait est gardé, dans l'état de l'administrateur.
#[test]
fn depart_repete() {
    let (mut m, g, boite) = Monde::trio();
    let id = IdentiteCompte::importer(&m.apps[B].identite).unwrap();
    let c = Conv::de_json(&m.disque(B, &boite)).unwrap();
    let mut conv = Conversation::importer(&c.mls).unwrap();
    m.tuer(B);
    m.tuer(A);
    for _ in 0..100 {
        let clair = encoder(&Enveloppe {
            id: shhdrop_salon::nouvel_id().unwrap(),
            heure_ms: T0 + m.t,
            regle: Regle::Desactive,
            message: Message::Depart,
        });
        let mls = conv.envoyer(&id, &clair.unwrap()).unwrap();
        let en_tete = EnTete4 {
            volatile: false,
            minuteur: Minuteur::SeptJours,
        };
        for t in conv.sceller(en_tete, &mls).unwrap() {
            m.injecter(boite, t.to_vec());
        }
    }
    m.serveur.retenir = true;
    m.ouvrir(A);
    let c = Conv::de_json(&m.disque(A, &boite)).unwrap();
    assert_eq!(c.groupe.unwrap().gestes, [GesteGroupe::Retirer(ik(2))]);
    m.liberer();
    assert_eq!(m.membres(C, g), [(A, true, true), (C, false, true)]);
}

/// Époque d'un faux point : personne ne l'atteindra.
const LOIN: u64 = 1 << 52;

impl Monde {
    /// App modifiée de `i` : elle pose un faux point, et dit si le serveur l'a gardé.
    fn faux_point(&mut self, i: usize, boite: &IdBoite) -> bool {
        let id = IdentiteCompte::importer(&self.apps[i].identite).unwrap();
        let s = self.invitation(i).unwrap().0;
        let mut point = vec![0xFA; shhdrop_salon::TAILLE_POINT];
        point[..4].copy_from_slice(b"SHP1");
        point[4..12].copy_from_slice(&LOIN.to_be_bytes());
        let cles = cles_boite(&s);
        assert_eq!(cles.boite(), boite);
        let jeton = id.jeton_membre(&s).unwrap();
        let m = [
            &[0x0F][..],
            &*jeton,
            &[POSER_POINT],
            &[i as u8; 16],
            cles.ecriture(),
            &point,
        ]
        .concat();
        self.serveur.repondre(&m)[0] == 0x87
    }
}

/// Attaque : un membre pose un faux point avant d'être retiré. Le retrait remet le vrai : B revient.
#[test]
fn faux_point_d_un_membre_retire() {
    let (mut m, g, boite) = Monde::trio();
    assert!(m.faux_point(C, &boite));
    assert_eq!(m.point(&boite), Some(LOIN));
    m.gerer(A, g, vec![GesteGroupe::Retirer(ik(3))]).unwrap();
    assert_eq!(m.point(&boite), Some(m.epoque(A, &boite)));
    assert!(!m.faux_point(C, &boite));
    m.rouvrir(B);
    m.dire_a(B, g, &[A], "revenu");
}

/// Le même, posé entre le Commit du retrait et la liste qui le dit au serveur.
#[test]
fn faux_point_avant_la_liste() {
    let (mut m, g, boite) = Monde::trio();
    m.retenir(LISTER, Retenue::Attente);
    m.gerer(A, g, vec![GesteGroupe::Retirer(ik(3))]).unwrap();
    assert!(m.faux_point(C, &boite));
    m.lacher(LISTER);
    assert_eq!(m.point(&boite), Some(m.epoque(A, &boite)));
    m.rouvrir(B);
    m.dire_a(B, g, &[A], "revenu");
}

/// Le même, sans administrateur en ligne : B garde le groupe et attend. L'administrateur revient, écrit, et
/// sa clé du jour remet le point : B le lit, bien que son époque soit plus basse.
#[test]
fn faux_point_sans_administrateur() {
    let (mut m, g, boite) = Monde::trio();
    m.hors_ligne(A);
    assert!(m.faux_point(C, &boite));
    m.rouvrir(B);
    m.avancer(3 * HEURE);
    m.dire_a(C, g, &[], "sans administrateur");
    assert_eq!(m.point(&boite), Some(LOIN));
    assert!(m.moteur(B).fiche(&g).is_none() && m.apps[B].p4.terminees.is_empty());
    m.en_ligne(A);
    assert!(m.ecrire_a(A, g, "me voilà").is_ok());
    m.avancer(25 * HEURE);
    assert!(m.point(&boite) < Some(LOIN));
    m.dire_a(B, g, &[A, C], "revenu");
}
