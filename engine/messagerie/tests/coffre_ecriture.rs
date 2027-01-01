// Lecture et écriture d'un coffre : scénarios repris de `web/src/account/vaults.test.ts`
// (« écritures : fusion sur 409, gen plus petit refusé »). Le faux serveur garde le JSON en clair :
// le chiffrement est le travail de l'app (`tests/coffres.rs`).
use shhdrop_messagerie::coffres::{
    Action, Coffre, Contact, Contenu, Echec, Ecrit, Erreur as Forme, ErreurEcriture as Erreur,
    Evenement, Langue, Liste, Lu, Prive, Profil, VERSION_MAX,
};
use std::collections::BTreeMap;
use zeroize::Zeroizing;

struct Serveur {
    version: u64,
    json: Vec<u8>,
    lectures: u32,
    envois: u32,
}

impl Serveur {
    fn nouveau<T: Contenu>(version: u64, valeur: &T) -> Self {
        Serveur {
            version,
            json: valeur.en_json().unwrap().to_vec(),
            lectures: 0,
            envois: 0,
        }
    }

    fn lire(&mut self) -> Lu {
        self.lectures += 1;
        Lu::Coffre {
            version: self.version,
            json: Some(Zeroizing::new(self.json.clone())),
        }
    }

    fn ecrire(&mut self, si_version: u64, version: u64, json: &[u8]) -> Ecrit {
        self.envois += 1;
        if si_version != self.version {
            return Ecrit::Conflit(Some(self.version));
        }
        (self.version, self.json) = (version, json.to_vec());
        Ecrit::Ok(version)
    }
}

struct Appareil<T> {
    m: Coffre<T>,
    retenus: Vec<u64>,
    faits: BTreeMap<u64, Result<(), Erreur>>,
    demande: u64,
}

impl<T: Contenu> Appareil<T> {
    fn nouveau(m: Coffre<T>) -> Self {
        Appareil {
            m,
            retenus: Vec::new(),
            faits: BTreeMap::new(),
            demande: 0,
        }
    }

    /// Appareil qui a lu le coffre du serveur.
    fn lu(srv: &mut Serveur) -> Self {
        let mut a = Self::nouveau(Coffre::ouvrir(0, None));
        assert_eq!(a.relire(srv), Ok(()));
        a
    }

    /// Fait ce que l'action demande ; rend la réponse à donner à la machine.
    fn repondre(&mut self, srv: &mut Serveur, a: Action) -> Option<Evenement<T>> {
        match a {
            Action::Lire { requete } => Some(Evenement::Lu {
                requete,
                resultat: srv.lire(),
            }),
            Action::Sceller {
                requete,
                si_version,
                version,
                json,
            } => Some(Evenement::Ecrit {
                requete,
                resultat: srv.ecrire(si_version, version, &json),
            }),
            Action::Retenir { rangement, version } => {
                self.retenus.push(version);
                Some(Evenement::Retenu {
                    rangement,
                    ok: true,
                })
            }
            Action::Fait { demande, resultat } => {
                self.faits.insert(demande, resultat);
                None
            }
        }
    }

    fn derouler(&mut self, srv: &mut Serveur, mut actions: Vec<Action>) {
        while !actions.is_empty() {
            let mut suite = Vec::new();
            for a in actions {
                if let Some(e) = self.repondre(srv, a) {
                    suite.extend(self.m.traiter(e));
                }
            }
            actions = suite;
        }
    }

    fn lancer(&mut self, f: impl Fn(&mut T) + Send + 'static) -> (u64, Vec<Action>) {
        self.demande += 1;
        let e = Evenement::Ecrire {
            demande: self.demande,
            modification: Box::new(move |v| {
                f(v);
                true
            }),
        };
        (self.demande, self.m.traiter(e))
    }

    fn ecrire(
        &mut self,
        srv: &mut Serveur,
        f: impl Fn(&mut T) + Send + 'static,
    ) -> Result<(), Erreur> {
        let (d, actions) = self.lancer(f);
        self.derouler(srv, actions);
        self.faits.remove(&d).unwrap()
    }

    fn relire(&mut self, srv: &mut Serveur) -> Result<(), Erreur> {
        self.demande += 1;
        let d = self.demande;
        let actions = self.m.traiter(Evenement::Relire { demande: d });
        self.derouler(srv, actions);
        self.faits.remove(&d).unwrap()
    }
}

fn contact(n: u8) -> Contact {
    Contact::nouveau([n; 32], format!("c{n}"), false, 1)
}

fn ajouter(n: u8) -> impl Fn(&mut Prive) {
    move |p| p.premiere.contacts.push(contact(n))
}

fn iks(p: &Prive) -> Vec<u8> {
    p.premiere.contacts.iter().map(|c| c.ik()[0]).collect()
}

fn au_serveur(srv: &Serveur) -> Vec<u8> {
    iks(&Prive::de_json(&srv.json).unwrap())
}

fn profil() -> Profil {
    Profil {
        pseudo: "Lea".into(),
        photo: None,
        langue: Langue::Fr,
        theme: None,
        verrou: None,
        pass: None,
        cle_verifiee: None,
        identites: Vec::new(),
        telephone: None,
        vignette: None,
        inconnus: Default::default(),
    }
}

#[test]
fn coffre_prive_deux_appareils_ecrivent_en_meme_temps_les_deux_ajouts_restent() {
    let mut srv = Serveur::nouveau(1, &Prive::default());
    let mut a = Appareil::<Prive>::lu(&mut srv);
    let mut b = Appareil::<Prive>::lu(&mut srv);
    let (da, de_a) = a.lancer(ajouter(1));
    let (db, de_b) = b.lancer(ajouter(2));
    a.derouler(&mut srv, de_a);
    b.derouler(&mut srv, de_b);
    assert_eq!(
        (a.faits.remove(&da), b.faits.remove(&db)),
        (Some(Ok(())), Some(Ok(())))
    );
    assert_eq!(
        (srv.version, au_serveur(&srv), srv.envois),
        (3, vec![1, 2], 3)
    );
    assert_eq!((iks(b.m.valeur().unwrap()), b.m.version()), (vec![1, 2], 3));
    assert_eq!((iks(a.m.valeur().unwrap()), a.m.version()), (vec![1], 2));
    assert_eq!(a.relire(&mut srv), Ok(()));
    assert_eq!((iks(a.m.valeur().unwrap()), a.m.version()), (vec![1, 2], 3));
    assert_eq!((a.retenus, b.retenus), (vec![1, 2, 3], vec![1, 2, 3]));
}

#[test]
fn coffre_de_profil_deux_ecritures_concurrentes_de_champs_differents_fusionnees() {
    let mut srv = Serveur::nouveau(4, &profil());
    let mut a = Appareil::<Profil>::lu(&mut srv);
    let mut b = Appareil::<Profil>::lu(&mut srv);
    let (_, de_a) = a.lancer(|p| p.pseudo = "Léa".into());
    let (db, de_b) = b.lancer(|p| p.langue = Langue::En);
    a.derouler(&mut srv, de_a);
    b.derouler(&mut srv, de_b);
    assert_eq!(b.faits.remove(&db), Some(Ok(())));
    let attendu = Profil {
        pseudo: "Léa".into(),
        langue: Langue::En,
        ..profil()
    };
    assert_eq!(
        (Profil::de_json(&srv.json), srv.version),
        (Ok(attendu.clone()), 6)
    );
    assert_eq!(b.m.valeur(), Some(&attendu));
}

/// Le serveur a rendu une copie plus ancienne (`comptes.db` restaurée) : jamais lue ; le contenu de
/// l'appareil est remis au-dessus du plus grand numéro vu, par une relecture comme par une écriture.
#[test]
fn serveur_revenu_en_arriere_le_contenu_de_l_appareil_est_remis() {
    let mut srv = Serveur::nouveau(5, &Prive::default());
    let mut a = Appareil::<Prive>::lu(&mut srv);
    assert_eq!(a.ecrire(&mut srv, ajouter(1)), Ok(()));
    let ancien = || Serveur::nouveau(2, &Prive::default());

    let mut srv = ancien();
    assert_eq!(a.relire(&mut srv), Ok(()));
    assert_eq!((srv.version, au_serveur(&srv), srv.envois), (7, vec![1], 1));
    assert_eq!((iks(a.m.valeur().unwrap()), a.m.version()), (vec![1], 7));

    let mut srv = ancien();
    assert_eq!(a.ecrire(&mut srv, ajouter(2)), Ok(()));
    assert_eq!((srv.version, au_serveur(&srv)), (8, vec![1, 2]));
    // Conflit d'abord, puis tout de suite sur le numéro annoncé : la vieille copie n'est pas lue.
    assert_eq!((srv.envois, srv.lectures), (2, 0));
    assert_eq!(a.retenus, [5, 6, 7, 8]);
    assert_eq!(a.relire(&mut srv), Ok(()));
    assert_eq!(srv.envois, 2);
}

/// De même à l'ouverture, avec la copie gardée au plus grand numéro vu ; sans elle, ou illisible :
/// refusé, rien n'est écrit. Copie jamais montrée avant que le serveur l'ait reprise.
#[test]
fn serveur_revenu_en_arriere_a_l_ouverture_la_copie_gardee_est_remise() {
    let mut p = Prive::default();
    ajouter(1)(&mut p);
    let copie = || Some(Zeroizing::new(p.en_json().unwrap().to_vec()));
    let mut srv = Serveur::nouveau(2, &Prive::default());
    for copie in [None, Some(Zeroizing::new(b"{".to_vec()))] {
        let mut b = Appareil::<Prive>::nouveau(Coffre::ouvrir(7, copie));
        assert_eq!(b.relire(&mut srv), Err(Erreur::Recule));
        assert!(b.m.valeur().is_none() && b.retenus.is_empty());
        assert_eq!((srv.version, srv.envois), (2, 0));
    }
    let mut b = Appareil::<Prive>::nouveau(Coffre::ouvrir(7, copie()));
    assert!(b.m.valeur().is_none());
    assert_eq!(b.ecrire(&mut srv, ajouter(2)), Err(Erreur::NonLu));
    let e = b.m.traiter(Evenement::Relire { demande: 90 });
    let Some(Action::Lire { requete }) = e.into_iter().next() else {
        panic!("lecture attendue");
    };
    let a = b.m.traiter(Evenement::Lu {
        requete,
        resultat: srv.lire(),
    });
    assert!(b.m.valeur().is_none());
    b.derouler(&mut srv, a);
    assert_eq!(b.faits.remove(&90), Some(Ok(())));
    assert_eq!((srv.version, au_serveur(&srv)), (8, vec![1]));
    assert_eq!((iks(b.m.valeur().unwrap()), b.m.version()), (vec![1], 8));

    // Rien de perdu : la copie ne sert pas, le coffre du serveur est lu.
    let mut srv = Serveur::nouveau(9, &Prive::default());
    let mut b = Appareil::<Prive>::nouveau(Coffre::ouvrir(7, copie()));
    assert_eq!(b.relire(&mut srv), Ok(()));
    assert_eq!((iks(b.m.valeur().unwrap()), srv.envois), (vec![], 0));
}

/// Un serveur qui annonce toujours moins et refuse toujours : trois envois, puis l'erreur ; il n'a
/// pas fait accepter sa copie.
#[test]
fn serveur_qui_recule_sans_cesse_trois_envois_puis_l_erreur() {
    let mut srv = Serveur::nouveau(5, &Prive::default());
    let mut a = Appareil::<Prive>::lu(&mut srv);
    assert_eq!(a.ecrire(&mut srv, ajouter(1)), Ok(()));
    let mut actions = a.m.traiter(Evenement::Relire { demande: 90 });
    let mut envois = 0;
    while let Some(x) = actions.pop() {
        actions = match x {
            Action::Lire { requete } => a.m.traiter(Evenement::Lu {
                requete,
                resultat: Serveur::nouveau(2, &Prive::default()).lire(),
            }),
            Action::Sceller {
                requete,
                si_version,
                version,
                ..
            } => {
                assert_eq!((si_version, version), (2, 7));
                envois += 1;
                a.m.traiter(Evenement::Ecrit {
                    requete,
                    resultat: Ecrit::Conflit(Some(2)),
                })
            }
            Action::Fait { resultat, .. } => {
                assert_eq!(resultat, Err(Erreur::Conflit));
                vec![]
            }
            Action::Retenir { .. } => panic!("rien de neuf à retenir"),
        };
    }
    assert_eq!(envois, 3);
    assert_eq!((iks(a.m.valeur().unwrap()), a.m.version()), (vec![1], 6));
}

#[test]
fn lecture_lente_croisee_par_des_ecritures_l_une_apres_l_autre_cinq_ecritures_a_la_fois_passent() {
    let mut srv = Serveur::nouveau(1, &Prive::default());
    let mut a = Appareil::<Prive>::lu(&mut srv);
    a.demande = 10;
    let lecture = a.m.traiter(Evenement::Relire { demande: 10 });
    assert!(matches!(lecture[..], [Action::Lire { .. }]));
    let mut demandes = Vec::new();
    for n in 1..=5 {
        let (d, actions) = a.lancer(ajouter(n));
        assert!(actions.is_empty());
        demandes.push(d);
    }
    assert_eq!(srv.envois, 0);
    a.derouler(&mut srv, lecture);
    assert_eq!(a.faits.remove(&10), Some(Ok(())));
    for d in demandes {
        assert_eq!(a.faits.remove(&d), Some(Ok(())));
    }
    assert_eq!(
        (srv.version, au_serveur(&srv), srv.envois),
        (6, vec![1, 2, 3, 4, 5], 5)
    );
    assert_eq!((a.m.version(), srv.lectures), (6, 2));
}

#[test]
fn conflit_a_chaque_essai_trois_envois_puis_l_erreur_numero_rendu_inattendu_refuse() {
    let mut srv = Serveur::nouveau(1, &Prive::default());
    let mut a = Appareil::<Prive>::lu(&mut srv);
    let (d, mut actions) = a.lancer(ajouter(1));
    let (mut envois, mut lectures) = (0, 0);
    while let Some(x) = actions.pop() {
        assert!(actions.is_empty());
        let e = match x {
            Action::Sceller {
                requete,
                si_version,
                version,
                ..
            } => {
                assert_eq!((si_version, version), (1, 2));
                envois += 1;
                Evenement::Ecrit {
                    requete,
                    resultat: Ecrit::Conflit(None),
                }
            }
            Action::Lire { requete } => {
                lectures += 1;
                Evenement::Lu {
                    requete,
                    resultat: srv.lire(),
                }
            }
            Action::Fait { demande, resultat } => {
                assert_eq!((demande, resultat), (d, Err(Erreur::Conflit)));
                break;
            }
            Action::Retenir { .. } => panic!("rien à retenir"),
        };
        actions = a.m.traiter(e);
    }
    assert_eq!((envois, lectures), (3, 2));
    assert_eq!((iks(a.m.valeur().unwrap()), a.m.version()), (vec![], 1));
    // Numéro rendu qui n'est pas le suivant : refusé, la valeur ne change pas.
    for rendu in [1, 3] {
        let (d, actions) = a.lancer(ajouter(1));
        let [Action::Sceller { requete, .. }] = actions[..] else {
            panic!("un envoi attendu");
        };
        let fin = a.m.traiter(Evenement::Ecrit {
            requete,
            resultat: Ecrit::Ok(rendu),
        });
        a.derouler(&mut srv, fin);
        assert_eq!(a.faits.remove(&d), Some(Err(Erreur::ReponseInvalide)));
        assert_eq!((iks(a.m.valeur().unwrap()), a.m.version()), (vec![], 1));
    }
    assert_eq!(a.retenus, [1]);
}

#[test]
fn plus_grand_numero_retenu_avant_que_la_valeur_serve_jamais_pour_un_coffre_illisible() {
    let mut avec = Prive::default();
    avec.premiere.contacts.push(contact(9));
    let mut srv = Serveur::nouveau(3, &avec);
    let mut a = Appareil::<Prive>::nouveau(Coffre::ouvrir(0, None));
    // Coffre qui ne se déchiffre pas, puis contenu refusé : rien n'est retenu.
    for json in [None, Some(Zeroizing::new(b"{\"v\":1,\"pass\":1}".to_vec()))] {
        let lecture = a.m.traiter(Evenement::Relire { demande: 1 });
        let [Action::Lire { requete }] = lecture[..] else {
            panic!("une lecture attendue");
        };
        let resultat = Lu::Coffre { version: 99, json };
        let fin = a.m.traiter(Evenement::Lu { requete, resultat });
        a.derouler(&mut srv, fin);
        assert_eq!(
            a.faits.remove(&1),
            Some(Err(Erreur::Forme(Forme::Illisible)))
        );
        assert!(a.retenus.is_empty() && a.m.valeur().is_none());
    }
    // Lu : retenu d'abord, la valeur ne sert qu'après.
    let lecture = a.m.traiter(Evenement::Relire { demande: 2 });
    let [Action::Lire { requete }] = lecture[..] else {
        panic!("une lecture attendue");
    };
    let garde = a.m.traiter(Evenement::Lu {
        requete,
        resultat: srv.lire(),
    });
    let [
        Action::Retenir {
            rangement,
            version: 3,
        },
    ] = garde[..]
    else {
        panic!("un rangement attendu");
    };
    assert!(a.m.valeur().is_none());
    // Réponse d'un autre rangement : ignorée.
    assert!(
        a.m.traiter(Evenement::Retenu {
            rangement: rangement + 7,
            ok: true
        })
        .is_empty()
    );
    let fin = a.m.traiter(Evenement::Retenu {
        rangement,
        ok: true,
    });
    assert!(matches!(
        fin[..],
        [Action::Fait {
            demande: 2,
            resultat: Ok(())
        }]
    ));
    assert_eq!((iks(a.m.valeur().unwrap()), a.m.version()), (vec![9], 3));
    // Écrit : retenu aussi ; rangement raté : erreur, la valeur d'avant reste, et l'écriture
    // suivante rattrape le serveur.
    let (d, actions) = a.lancer(ajouter(1));
    let [
        Action::Sceller {
            requete,
            si_version: 3,
            version: 4,
            ref json,
        },
    ] = actions[..]
    else {
        panic!("un envoi attendu");
    };
    let resultat = srv.ecrire(3, 4, json);
    let garde = a.m.traiter(Evenement::Ecrit { requete, resultat });
    let [
        Action::Retenir {
            rangement,
            version: 4,
        },
    ] = garde[..]
    else {
        panic!("un rangement attendu");
    };
    assert_eq!(iks(a.m.valeur().unwrap()), [9]);
    let fin = a.m.traiter(Evenement::Retenu {
        rangement,
        ok: false,
    });
    assert!(matches!(
        fin[..],
        [Action::Fait {
            resultat: Err(Erreur::Rangement),
            ..
        }]
    ));
    assert_eq!(
        (iks(a.m.valeur().unwrap()), a.m.version(), d),
        (vec![9], 3, 1)
    );
    assert_eq!(a.ecrire(&mut srv, ajouter(2)), Ok(()));
    assert_eq!(
        (au_serveur(&srv), srv.version, a.retenus.clone()),
        (vec![9, 1, 2], 5, vec![4, 5])
    );
}

#[test]
fn une_erreur_autre_qu_un_conflit_passe_telle_quelle_sans_nouvel_essai_hors_ligne_session_expiree_autre()
 {
    let mut srv = Serveur::nouveau(1, &Prive::default());
    let mut a = Appareil::<Prive>::lu(&mut srv);
    let (d, actions) = a.lancer(ajouter(1));
    let [Action::Sceller { requete, .. }] = actions[..] else {
        panic!("un envoi attendu");
    };
    // Réponse d'une autre requête : ignorée.
    let autre = Evenement::Ecrit {
        requete: requete + 9,
        resultat: Ecrit::Ok(2),
    };
    assert!(a.m.traiter(autre).is_empty());
    let fin = a.m.traiter(Evenement::Ecrit {
        requete,
        resultat: Ecrit::Echec(Echec::Session),
    });
    assert!(matches!(
        fin[..],
        [Action::Fait {
            resultat: Err(Erreur::Echec(Echec::Session)),
            ..
        }]
    ));
    assert_eq!(
        (iks(a.m.valeur().unwrap()), a.m.version(), d),
        (vec![], 1, 2)
    );
    let lecture = a.m.traiter(Evenement::Relire { demande: 5 });
    let [Action::Lire { requete }] = lecture[..] else {
        panic!("une lecture attendue");
    };
    assert!(
        a.m.traiter(Evenement::Lu {
            requete: requete + 9,
            resultat: Lu::Echec(Echec::Autre)
        })
        .is_empty()
    );
    let fin = a.m.traiter(Evenement::Lu {
        requete,
        resultat: Lu::Echec(Echec::HorsLigne),
    });
    assert!(matches!(
        fin[..],
        [Action::Fait {
            demande: 5,
            resultat: Err(Erreur::Echec(Echec::HorsLigne))
        }]
    ));
    // Conflit, puis relecture ratée : l'erreur, sans autre envoi.
    let (_, actions) = a.lancer(ajouter(1));
    let [Action::Sceller { requete, .. }] = actions[..] else {
        panic!("un envoi attendu");
    };
    let lecture = a.m.traiter(Evenement::Ecrit {
        requete,
        resultat: Ecrit::Conflit(Some(1)),
    });
    let [Action::Lire { requete }] = lecture[..] else {
        panic!("une lecture attendue");
    };
    let fin = a.m.traiter(Evenement::Lu {
        requete,
        resultat: Lu::Echec(Echec::Autre),
    });
    assert!(matches!(
        fin[..],
        [Action::Fait {
            resultat: Err(Erreur::Echec(Echec::Autre)),
            ..
        }]
    ));
    assert_eq!(a.ecrire(&mut srv, ajouter(3)), Ok(()));
    assert_eq!(au_serveur(&srv), [3]);
}

#[test]
fn compte_neuf_premiere_ecriture_au_numero_1_contenu_refuse_ou_trop_grand_rien_n_est_envoye() {
    let mut srv = Serveur::nouveau(0, &Prive::default());
    let mut a = Appareil::nouveau(Coffre::creer(Prive::default()));
    assert_eq!(a.ecrire(&mut srv, ajouter(1)), Ok(()));
    assert_eq!(
        (
            srv.version,
            au_serveur(&srv),
            a.m.version(),
            a.retenus.clone()
        ),
        (1, vec![1], 1, vec![1])
    );
    // Doublon : refusé à l'écriture ; trop grand : de même. La valeur d'avant reste.
    assert_eq!(
        a.ecrire(&mut srv, ajouter(1)),
        Err(Erreur::Forme(Forme::Invalide))
    );
    let gros = |p: &mut Prive| {
        let e = Zeroizing::new(format!(r#"{{"id":"{}"}}"#, "a".repeat(262140)));
        p.pass = Liste::nouvelle(vec![e]).unwrap();
    };
    assert_eq!(
        a.ecrire(&mut srv, gros),
        Err(Erreur::Forme(Forme::TropGrand))
    );
    assert_eq!((srv.envois, iks(a.m.valeur().unwrap())), (1, vec![1]));
    // Dernier numéro que le site lit sans perte : plus aucune écriture.
    let mut fin = Serveur::nouveau(VERSION_MAX, &Prive::default());
    let mut b = Appareil::<Prive>::lu(&mut fin);
    let refus = Err(Erreur::Forme(Forme::NumeroInvalide));
    assert_eq!((b.ecrire(&mut fin, ajouter(1)), fin.envois), (refus, 0));
}

#[test]
fn ecriture_avant_la_premiere_lecture_refusee_fermer_refuse_tout_ce_qui_attend() {
    let mut srv = Serveur::nouveau(1, &Prive::default());
    let mut a = Appareil::<Prive>::nouveau(Coffre::ouvrir(0, None));
    assert_eq!(a.ecrire(&mut srv, ajouter(1)), Err(Erreur::NonLu));
    assert_eq!(a.relire(&mut srv), Ok(()));
    let (d1, envoi) = a.lancer(ajouter(1));
    let (d2, _) = a.lancer(ajouter(2));
    let fin = a.m.traiter(Evenement::Fermer);
    a.derouler(&mut srv, fin);
    assert_eq!(
        (a.faits.remove(&d1), a.faits.remove(&d2)),
        (Some(Err(Erreur::Ferme)), Some(Err(Erreur::Ferme)))
    );
    assert!(a.m.valeur().is_none());
    // La réponse de l'envoi en route n'a plus d'effet ; plus rien n'est accepté.
    let [Action::Sceller { requete, .. }] = envoi[..] else {
        panic!("un envoi attendu");
    };
    assert!(
        a.m.traiter(Evenement::Ecrit {
            requete,
            resultat: Ecrit::Ok(2)
        })
        .is_empty()
    );
    assert_eq!(a.ecrire(&mut srv, ajouter(3)), Err(Erreur::Ferme));
    assert_eq!(a.relire(&mut srv), Err(Erreur::Ferme));
    assert_eq!(srv.envois, 0);
}

/// Modification qui ne s'applique plus : rien n'est envoyé ; jugée de nouveau sur le coffre relu
/// après un conflit.
#[test]
fn modification_refusee_rien_n_est_ecrit_rejugee_sur_le_coffre_relu() {
    let mut srv = Serveur::nouveau(1, &Prive::default());
    let mut a = Appareil::<Prive>::lu(&mut srv);
    let mut b = Appareil::<Prive>::lu(&mut srv);
    // Ajoute le contact 2 seulement si le contact 1 n'y est pas.
    let sans_1 = |a: &mut Appareil<Prive>| {
        a.demande += 1;
        let modification = Box::new(|p: &mut Prive| {
            let libre = iks(p).is_empty();
            p.premiere.contacts.push(contact(2));
            libre
        });
        let e = Evenement::Ecrire {
            demande: a.demande,
            modification,
        };
        (a.demande, a.m.traiter(e))
    };
    assert_eq!(b.ecrire(&mut srv, ajouter(1)), Ok(()));
    // A ne le sait pas encore : envoi, conflit, relecture, refus sur le coffre relu.
    let (d, actions) = sans_1(&mut a);
    a.derouler(&mut srv, actions);
    assert_eq!(a.faits.remove(&d), Some(Err(Erreur::Refusee)));
    assert_eq!((srv.envois, au_serveur(&srv)), (2, vec![1]));
    assert_eq!((iks(a.m.valeur().unwrap()), a.m.version()), (vec![1], 2));
    // Refusée d'emblée : aucun envoi, la valeur reste ; la suivante passe.
    let (d, actions) = sans_1(&mut a);
    assert!(matches!(actions[..], [Action::Fait { .. }]));
    a.derouler(&mut srv, actions);
    assert_eq!(a.faits.remove(&d), Some(Err(Erreur::Refusee)));
    assert_eq!((srv.envois, iks(a.m.valeur().unwrap())), (2, vec![1]));
    assert_eq!(a.ecrire(&mut srv, ajouter(3)), Ok(()));
    assert_eq!(au_serveur(&srv), [1, 3]);
}
