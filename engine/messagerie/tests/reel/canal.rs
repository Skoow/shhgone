//! Canaux, face au vrai serveur : entrée acceptée, publications, réactions et votes comptés, retrait, changement
//! d'administrateurs, téléphone neuf, app tuée ; puis ce qu'une app modifiée et le serveur ne voient pas.
use super::*;
use shhdrop_messagerie::canaux::{self, FicheCanal, Geste};
use shhdrop_salon::empreinte_lecteur;

type K = canaux::Evenement;

fn de_canal(v: Voix, e: K) -> Evenement {
    de(v.soi, C::Conversations(V::Canal(e)))
}

impl Monde {
    fn canaux(&self, v: Voix) -> &canaux::Canaux {
        self.tels[v.tel].conversations(v.soi).unwrap().canaux()
    }

    fn fiche_canal(&self, v: Voix, ik: Ik) -> Option<FicheCanal> {
        self.canaux(v).fiche(&ik, self.heure(v))
    }

    fn gerer(&mut self, v: Voix, ik: Ik, gestes: Vec<Geste>) {
        self.faire(v.tel, "geste d'administrateur", |demande| {
            de_canal(
                v,
                K::Gerer {
                    demande,
                    ik,
                    gestes,
                },
            )
        });
    }

    /// 0 : la liste est en train d'être relue.
    fn administrateurs(&self, v: Voix, ik: Ik) -> usize {
        let l = self.canaux(v).membres(&ik).unwrap_or_default();
        l.iter().filter(|x| x.administre).count()
    }

    /// La publication `id` de `c`, signalée par `v` avec ce que l'app en garde.
    fn signaler_publication(&mut self, v: Voix, c: Voix, id: Id) {
        let l = self.ligne(v, c, id).unwrap();
        let (ik, canal) = (l.auteur.unwrap(), l.preuve.clone());
        assert!(canal.is_some());
        self.faire(v.tel, "publication signalée", |demande| {
            let e = contacts::Evenement::Signaler {
                demande,
                ik,
                motif: Motif::Arnaque,
                texte: Box::new([0xA5; TAILLE_TEXTE_SCELLE]),
                photos: 0,
                canal,
                puis: None,
            };
            de(v.soi, e)
        });
    }

    fn creer_canal(&mut self, v: Voix, nom: &str) -> Voix {
        let avant: Vec<_> = self.canaux(v).canaux().copied().collect();
        self.faire(v.tel, "canal créé", |demande| {
            let e = K::Creer {
                demande,
                nom: nom.into(),
                photo: None,
                minuteur: SEPT_JOURS,
            };
            de_canal(v, e)
        });
        let mut l = self.canaux(v).canaux();
        let ik = *l.find(|ik| !avant.contains(ik)).unwrap();
        Voix { ik, ..v }
    }

    fn lien_canal(&mut self, v: Voix, ik: Ik) -> Zeroizing<[u8; 16]> {
        self.gerer(v, ik, vec![Geste::Lien(Some(0))]);
        self.attendre("lien posé", |m| {
            let f = m.fiche_canal(v, ik).unwrap();
            let Some((lien, _)) = f.lien else {
                return false;
            };
            m.ouvrir_lien(v, lien).is_ok()
        });
        self.fiche_canal(v, ik).unwrap().lien.unwrap().0
    }

    fn ouvrir_lien(&mut self, v: Voix, lien: Zeroizing<[u8; 16]>) -> Result<String, String> {
        let e = |demande| de_canal(v, K::OuvrirLien { demande, lien });
        match self.demande(v.tel, "lien ouvert", e) {
            Rendu::Accueil(r) => r,
            _ => unreachable!(),
        }
    }

    /// Demande vue et acceptée par `chef`.
    fn entrer_canal(&mut self, v: Voix, chef: Voix, ik: Ik, lien: &Zeroizing<[u8; 16]>) {
        self.faire(v.tel, "demande d'entrée", |demande| {
            let e = K::Demander {
                demande,
                lien: lien.clone(),
                entree: Vec::new(),
            };
            de_canal(v, e)
        });
        assert!(!self.fiche_canal(v, ik).unwrap().entre);
        let l = self.attendre_demande(chef, ik, v);
        self.gerer(chef, ik, vec![Geste::Accepter(l)]);
        self.attendre("entré", |m| {
            m.rouvrir(v);
            m.fiche_canal(v, ik).is_some_and(|f| f.entre)
        });
    }

    fn attendre_demande(&mut self, chef: Voix, ik: Ik, v: Voix) -> [u8; 32] {
        let mut trouvee = None;
        self.attendre("demande vue", |m| {
            m.rouvrir(chef);
            let c = m.tels[chef.tel].m.contacts().unwrap();
            let l = c.demandes_canal(chef.soi, &ik);
            let d = l.iter().find(|d| d.ik == v.ik);
            if let Some(d) = d {
                assert!(!d.pseudo.is_empty(), "nom non vérifié");
                trouvee = Some(d.l);
            }
            trouvee.is_some()
        });
        trouvee.unwrap()
    }

    /// App rouverte par la personne, toutes les demi-secondes au plus : elle relit ses canaux.
    pub(super) fn rouvrir(&mut self, v: Voix) {
        let t = self.t();
        if t - self.tels[v.tel].rouverte < 500 {
            return;
        }
        self.tels[v.tel].rouverte = t;
        self.ev(v.tel, Evenement::PremierPlan);
    }

    fn canal_lu(&mut self, v: Voix, c: Voix, x: &str) {
        self.attendre("publication reçue", |m| {
            m.rouvrir(v);
            m.lus(v, c, false).contains(&x)
        });
    }
}

#[test]
fn canal_face_au_serveur() {
    let Some(mut m) = Monde::lancer() else { return };
    let [a, b, z] = PSEUDOS.map(|p| m.inscrire(p, &Prive::default()));
    const NOM: &str = "canal-repere-fq62";
    let c = m.creer_canal(a, NOM);
    m.etape("canal créé");
    let lien = m.lien_canal(a, c.ik);
    assert_eq!(m.ouvrir_lien(b, lien.clone()), Ok(NOM.into()));
    assert!(m.ouvrir_lien(b, Zeroizing::new([9; 16])).is_err());
    m.entrer_canal(b, a, c.ik, &lien);
    m.etape("premier abonné entré");

    let p1 = m.ecrire(a, c, "publication-repere-1", SEPT_JOURS);
    m.canal_lu(b, c, "publication-repere-1");
    m.entrer_canal(z, a, c.ik, &lien);
    assert!(m.lus(z, c, false).is_empty(), "rien d'avant l'entrée");
    m.ecrire(a, c, "publication-repere-2", SEPT_JOURS);
    for v in [b, z] {
        m.canal_lu(v, c, "publication-repere-2");
        m.attendre("nombre de membres", |m| {
            m.rouvrir(v);
            m.fiche_canal(v, c.ik).unwrap().membres == 3
        });
        let f = m.fiche_canal(v, c.ik).unwrap();
        assert_eq!((f.nom.as_str(), f.administre), (NOM, false));
        assert!(m.canaux(v).membres(&c.ik).is_none());
        assert!(f.lien.is_none() && m.canaux(v).demandes(&c.ik).is_empty());
    }

    // Réaction d'un abonné : comptée par l'administrateur, lue de tous, jamais deux fois.
    m.agir(b, c, p1, Acte::Reagir("👍".into()));
    m.attendre("réaction comptée", |m| {
        m.rouvrir(a);
        let t = m.canaux(b).totaux(&c.ik, &p1);
        t.is_some_and(|t| t.emojis == [("👍".to_owned(), 1)])
    });
    m.etape("réaction comptée");

    // Modifiée puis retirée par l'administrateur : chez tous.
    let p = m.ecrire(a, c, "publication-a-corriger", SEPT_JOURS);
    m.canal_lu(z, c, "publication-a-corriger");
    m.textes.push("publication-corrigee".into());
    let corrige = Zeroizing::new("publication-corrigee".to_owned());
    m.agir(a, c, p, Acte::Modifier(corrige));
    m.canal_lu(z, c, "publication-corrigee");
    m.agir(a, c, p, Acte::Supprimer { pour_deux: true });
    for v in [a, b, z] {
        m.attendre("publication retirée", |m| {
            m.rouvrir(v);
            m.ligne(v, c, p).is_none()
        });
    }
    m.etape("publication retirée");

    // Téléphone neuf : le canal revient du coffre, sans ce qui a déjà été lu.
    m.neuf(z);
    m.attendre("canal retrouvé", |m| {
        m.fiche_canal(z, c.ik)
            .is_some_and(|f| f.nom == NOM && f.entre)
    });
    m.ecrire(a, c, "publication-apres-perte", SEPT_JOURS);
    // La clé lui revient quand l'administrateur ouvre l'app.
    m.attendre("publication reçue", |m| {
        m.rouvrir(a);
        m.rouvrir(z);
        m.lus(z, c, false).contains(&"publication-apres-perte")
    });
    m.etape("téléphone neuf");

    // Fichier : 50 Mo au plus, téléchargé par l'abonné.
    let fichier = |piece, taille| Neuf::Fichier {
        piece,
        nom: Zeroizing::new(NOM_FICHIER.into()),
        mime: TYPE_FICHIER.into(),
        taille,
        sorte: SortePiece::Fichier,
        duree_ms: None,
    };
    let trop = m.demande(a.tel, "fichier trop gros", |demande| {
        let e = D::Envoyer {
            demande,
            ik: c.ik,
            quoi: fichier(serveur::alea(), 60_000_000),
            minuteur: SEPT_JOURS,
        };
        du_fil(a.soi, e)
    });
    assert!(matches!(
        trop,
        Rendu::Dit(Err(discussions::Refus::TropGros))
    ));
    let (piece, contenu) = (serveur::alea(), CONTENU.repeat(30_000).into_bytes());
    m.tels[a.tel].garder(a.soi, c.ik, piece, contenu.clone());
    let id = m.dire(a, c, fichier(piece, contenu.len() as u64), SEPT_JOURS);
    m.attendre("fichier publié", |m| {
        m.rouvrir(b);
        m.ligne(b, c, id).is_some()
    });
    m.agir(b, c, id, Acte::Telecharger);
    m.attendre("fichier entier", |m| {
        let l = m.ligne(b, c, id).unwrap();
        matches!(&l.corps, Corps::Piece(p) if p.transfert == Transfert::Recue)
    });
    let Corps::Piece(p) = &m.ligne(b, c, id).unwrap().corps else {
        unreachable!()
    };
    let recu = m.tels[b.tel].gardee(b.soi, c.ik, p.piece);
    assert!(recu == Some(&contenu));
    m.etape("fichier publié");

    // Un abonné ne publie pas.
    let refuse = m.ecrire(b, c, "publication-d-un-abonne", SEPT_JOURS);
    m.attendre("refusée", |m| {
        m.ligne(b, c, refuse)
            .is_some_and(|l| l.etat == Suite::Echec)
    });

    // Retiré : plus rien, même clé volée au réseau.
    let l_z = {
        let c = m.tels[z.tel].conversations(z.soi).unwrap();
        empreinte_lecteur(&c.canaux().jeton_de(&c_ik(&m, z)).unwrap())
    };
    m.gerer(a, c.ik, vec![Geste::Retirer(l_z)]);
    m.ecrire(a, c, "publication-repere-3", SEPT_JOURS);
    m.canal_lu(b, c, "publication-repere-3");
    m.attendre("fini chez le retiré", |m| {
        m.rouvrir(z);
        m.tels[z.tel].terminees.contains(&c.ik)
    });
    assert!(!m.lus(z, c, false).contains(&"publication-repere-3"));
    m.etape("abonné retiré");

    // Second administrateur, puis départ du fondateur : clé et secret changés par celui qui reste.
    m.tuer_app(a.tel);
    let l_b = {
        let c = m.tels[b.tel].conversations(b.soi).unwrap();
        empreinte_lecteur(&c.canaux().jeton_de(&c_ik(&m, b)).unwrap())
    };
    m.gerer(a, c.ik, vec![Geste::Nommer(l_b, true)]);
    m.attendre("nommé", |m| {
        m.rouvrir(b);
        m.fiche_canal(b, c.ik).unwrap().administre
    });
    m.ecrire(b, c, "publication-du-second", SEPT_JOURS);
    m.canal_lu(a, c, "publication-du-second");
    m.faire(a.tel, "fondateur parti", |demande| {
        de_canal(a, K::Quitter { demande, ik: c.ik })
    });
    m.attendre("parti du serveur", |m| {
        m.tels[a.tel].terminees.contains(&c.ik)
    });
    m.tuer_app(b.tel);
    m.ecrire(b, c, "publication-repere-4", SEPT_JOURS);
    m.attendre("départ pris en compte", |m| {
        m.rouvrir(b);
        let f = m.fiche_canal(b, c.ik).unwrap();
        (f.membres, m.administrateurs(b, c.ik)) == (1, 1) && !m.canaux(b).en_cours(&c.ik)
    });
    let neuf = m.fiche_canal(b, c.ik).unwrap().lien.unwrap().0;
    assert!(neuf != lien);
    assert!(m.ouvrir_lien(z, lien).is_err());
    m.entrer_canal(z, b, c.ik, &neuf);
    m.ecrire(b, c, "publication-repere-5", SEPT_JOURS);
    m.canal_lu(z, c, "publication-repere-5");
    assert!(!m.lus(a, c, false).contains(&"publication-repere-5"));
    m.etape("fondateur parti");

    let second = m.creer_canal(b, NOM);
    let lien = m.lien_canal(b, second.ik);
    m.entrer_canal(z, b, second.ik, &lien);

    // Huit jours plus tard : tout est parti des deux côtés, la clé a changé, et rien ne se perd.
    let cle = |m: &Monde| {
        let q = "SELECT sum(v) FROM canaux";
        m.srv.sql("messagerie.db", q)[0][0].clone()
    };
    let (avant, p5) = (cle(&m), "publication-repere-5");
    m.saut += 8 * 86_400_000;
    m.attendre("échues", |m| {
        m.lus(b, c, true).is_empty() && m.lus(z, c, false).is_empty()
    });
    m.ecrire(b, c, "publication-repere-6", SEPT_JOURS);
    m.canal_lu(z, c, "publication-repere-6");
    assert!(!m.lus(z, c, false).contains(&p5));
    m.attendre("clé changée", |m| {
        m.rouvrir(b);
        cle(m) != avant
    });
    // Clé de publication du fondateur parti : elle finit, et le serveur l'efface huit jours après (à son heure à lui).
    let q = "SELECT count(*) FILTER (WHERE fin=0), count(*) FROM cles_canal";
    assert_eq!(m.srv.sql("messagerie.db", q), [[2, 3]]);
    m.etape("clé de la semaine");

    let mut l: Vec<Aiguille> = (m.textes.iter().map(|x| Aiguille::texte(x.clone(), x))).collect();
    l.push(Aiguille::texte("nom du canal", NOM));
    l.push(Aiguille::texte("nom du fichier", NOM_FICHIER));
    l.push(Aiguille::texte("contenu du fichier", CONTENU));
    for v in [a, b, z] {
        l.extend(m.secrets(v));
    }
    for x in &m.jeu(b).canaux {
        l.push(Aiguille::octets("secret du canal", &*x.s));
        let a = &x.a.as_ref().unwrap().a;
        l.push(Aiguille::octets("secret des administrateurs", &**a));
    }
    l.push(Aiguille::octets("secret du lien", &*neuf));
    assert_eq!(m.srv.fouiller(&l), BTreeSet::new());
    assert_eq!(m.srv.fouiller_memoire(&l), BTreeSet::new());

    m.faire(b.tel, "fermé", |demande| {
        de_canal(b, K::Fermer { demande, ik: c.ik })
    });
    m.attendre("fini pour l'abonné", |m| {
        m.rouvrir(z);
        m.tels[z.tel]
            .terminees
            .iter()
            .filter(|x| **x == c.ik)
            .count()
            == 2
    });
    let reste = m.srv.sql("messagerie.db", "SELECT count(*) FROM abonnes");
    assert_eq!(reste[0][0], 2, "ceux du second canal");
    m.etape("canal fermé");

    // Compte du seul administrateur supprimé : son canal ferme.
    let c = second;
    m.tels[b.tel].compte.supprimer(&m.srv);
    m.ev(b.tel, Evenement::Fermer);
    while m.pas() {}
    let t = m.t();
    m.tels[b.tel].supprimer(&m.srv, t);
    m.attendre("ordre déposé", |m| m.tels[b.tel].parti);
    m.attendre("fini pour l'abonné", |m| {
        m.rouvrir(z);
        m.tels[z.tel].terminees.contains(&c.ik)
    });
}

/// Accepté sans réseau, app tuée, rouverte avec le réseau : l'acceptation n'est pas perdue.
#[test]
fn acceptation_gardee_sans_reseau() {
    let Some(mut m) = Monde::lancer() else { return };
    let [a, b, _] = PSEUDOS.map(|p| m.inscrire(p, &Prive::default()));
    let c = m.creer_canal(a, "canal");
    let lien = m.lien_canal(a, c.ik);
    m.faire(b.tel, "demande d'entrée", |demande| {
        let entree = Vec::new();
        de_canal(
            b,
            K::Demander {
                demande,
                lien,
                entree,
            },
        )
    });
    let l = m.attendre_demande(a, c.ik, b);
    m.tels[a.tel].couper();
    while m.pas() {}
    m.gerer(a, c.ik, vec![Geste::Accepter(l)]);
    m.tuer_app(a.tel);
    m.attendre("entré", |m| {
        m.rouvrir(b);
        m.fiche_canal(b, c.ik).is_some_and(|f| f.entre)
    });
}

fn c_ik(m: &Monde, v: Voix) -> Ik {
    *m.canaux(v).canaux().next().unwrap()
}

/// Publication signalée : le serveur seul trouve son auteur, et seulement alors. Introuvable : le canal est suspendu
/// jusqu'à la décision du propriétaire. L'abonné n'a rien gardé de ses administrateurs.
#[test]
fn publication_signalee_face_au_serveur() {
    let Some(mut m) = Monde::lancer_avec(true) else {
        return;
    };
    let [a, b, z] = PSEUDOS.map(|p| m.inscrire(p, &Prive::default()));
    let c = m.creer_canal(a, "canal-repere-fq62");
    let lien = m.lien_canal(a, c.ik);
    m.entrer_canal(b, a, c.ik, &lien);
    let l_b = {
        let c = m.tels[b.tel].conversations(b.soi).unwrap();
        empreinte_lecteur(&c.canaux().jeton_de(&c_ik(&m, b)).unwrap())
    };
    m.gerer(a, c.ik, vec![Geste::Nommer(l_b, true)]);
    m.attendre("nommé", |m| {
        m.rouvrir(b);
        m.fiche_canal(b, c.ik).unwrap().administre
    });
    let lien = m.lien_canal(a, c.ik);
    m.entrer_canal(z, a, c.ik, &lien);
    let p1 = m.ecrire(a, c, "publication-repere-1", SEPT_JOURS);
    m.canal_lu(z, c, "publication-repere-1");
    let p2 = m.ecrire(b, c, "publication-repere-2", SEPT_JOURS);
    m.canal_lu(z, c, "publication-repere-2");
    let auteur = |m: &Monde, id| m.ligne(z, c, id).unwrap().auteur.unwrap();
    assert!(auteur(&m, p1) != auteur(&m, p2));

    let mut l = Vec::new();
    for (v, pseudo) in [(a, PSEUDOS[0]), (b, PSEUDOS[1])] {
        l.push(Aiguille::octets("identité", &v.ik));
        l.push(Aiguille::texte("pseudo", pseudo));
    }
    let garde = m.tels[z.tel].garde_entiere(z.soi);
    assert!(
        Fouille::de(&[Aiguille::octets("clé", &auteur(&m, p1))])
            .dans(&garde)
            .len()
            == 1
    );
    assert_eq!(Fouille::de(&l).dans(&garde), BTreeSet::new());

    let signales = "SELECT count(*) FROM signalements";
    m.signaler_publication(z, c, p1);
    assert_eq!(m.srv.sql("comptes.db", signales), [[1]]);
    let suspendus = "SELECT count(*) FROM canaux WHERE suspendu=1";
    assert_eq!(m.srv.sql("messagerie.db", suspendus), [[0]]);
    m.etape("auteur trouvé");

    // Le compte de b disparaît : sa publication, encore là, n'a plus d'auteur.
    m.tels[b.tel].compte.supprimer(&m.srv);
    m.signaler_publication(z, c, p2);
    assert_eq!(m.srv.sql("comptes.db", signales), [[1]]);
    assert_eq!(m.srv.sql("messagerie.db", suspendus), [[1]]);
    m.attendre("suspendu", |m| {
        m.rouvrir(a);
        m.fiche_canal(a, c.ik).unwrap().suspendu
    });
    assert!(
        !m.fiche_canal(z, c.ik).unwrap().suspendu,
        "dit aux seuls administrateurs"
    );
    let p3 = m.ecrire(a, c, "publication-repere-3", SEPT_JOURS);
    let fin = m.t() + 3_000;
    while m.t() < fin {
        m.pas();
    }
    assert!(!m.depose(a, c, p3) && !m.lus(z, c, false).contains(&"publication-repere-3"));

    let rendre = "UPDATE canaux SET suspendu=0 WHERE suspendu=1";
    m.srv.sql_ecrire("messagerie.db", rendre);
    m.attendre("rendu", |m| {
        m.rouvrir(a);
        m.rouvrir(z);
        m.lus(z, c, false).contains(&"publication-repere-3")
    });
}
