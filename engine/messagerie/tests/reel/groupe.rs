//! Lien d'un groupe, face au vrai serveur : posé, ouvert, demandé, accepté, refusé, remplacé, coupé ; puis ce
//! qu'une app modifiée et le serveur ne peuvent pas.
use super::*;
use shhdrop_messagerie::conversations::liens::Evenement as E;
use shhdrop_salon::empreinte_lecteur;

type Lien = Zeroizing<[u8; 16]>;

const NOM: &str = "groupe-repere-lien-kq81";

fn de_lien(v: Voix, e: E) -> Evenement {
    de(v.soi, C::Conversations(V::Lien(e)))
}

impl Monde {
    fn conv(&self, v: Voix) -> &shhdrop_messagerie::conversations::Conversations {
        self.tels[v.tel].conversations(v.soi).unwrap()
    }

    fn poser_lien(&mut self, v: Voix, ik: Ik, jours: u16, seul: bool) {
        self.faire(v.tel, "lien créé", |demande| {
            de_lien(
                v,
                E::Poser {
                    demande,
                    ik,
                    jours,
                    seul,
                },
            )
        });
    }

    fn couper_lien(&mut self, v: Voix, ik: Ik, lien: &Lien) {
        let lien = lien.clone();
        let e = |demande| de_lien(v, E::Couper { demande, ik, lien });
        self.faire(v.tel, "lien supprimé", e);
    }

    fn liens(&self, v: Voix, ik: Ik) -> Vec<Lien> {
        let l = self.conv(v).liens_groupe(&ik);
        l.into_iter().map(|l| l.lien).collect()
    }

    fn ouvrir_groupe(&mut self, v: Voix, lien: &Lien) -> Result<String, String> {
        let lien = lien.clone();
        let e = |demande| de_lien(v, E::Ouvrir { demande, lien });
        match self.demande(v.tel, "lien ouvert", e) {
            Rendu::Accueil(r) => r,
            _ => unreachable!(),
        }
    }

    /// Le lien le plus récent, autre que `avant`, une fois au serveur.
    fn lien_pose(&mut self, v: Voix, ik: Ik, avant: &Lien) -> Lien {
        let mut lien = None;
        self.attendre("lien posé", |m| {
            lien = m.liens(v, ik).pop().filter(|l| l != avant);
            (lien.clone()).is_some_and(|l| m.ouvrir_groupe(v, &l).is_ok())
        });
        lien.unwrap()
    }

    fn demander_au_lien(&mut self, v: Voix, lien: &Lien) {
        let p = compte::preuve(&self.srv);
        assert_eq!(self.demander_avec(v, lien, &p), Ok(()));
    }

    fn demander_avec(&mut self, v: Voix, lien: &Lien, p: &Value) -> Result<(), String> {
        let lien = lien.clone();
        let preuve = p.to_string().into_bytes();
        let e = |demande| {
            let entree = Vec::new();
            de_lien(
                v,
                E::Demander {
                    demande,
                    lien,
                    entree,
                    preuve,
                },
            )
        };
        match self.demande(v.tel, "demande d'entrée", e) {
            Rendu::Fait(r) => r,
            _ => unreachable!(),
        }
    }

    fn demande_vue(&mut self, chef: Voix, ik: Ik, v: Voix) -> [u8; 32] {
        let mut l = None;
        self.attendre("demande vue", |m| {
            m.rouvrir(chef);
            let c = m.tels[chef.tel].m.contacts().unwrap();
            let demandes = c.demandes_groupe(chef.soi, &ik);
            let d = demandes.iter().find(|d| d.ik == v.ik);
            l = d.map(|d| {
                assert_eq!(d.pseudo, m.tels[v.tel].compte.pseudo, "nom vérifié");
                d.l
            });
            l.is_some()
        });
        l.unwrap()
    }

    fn juger(&mut self, v: Voix, ik: Ik, l: [u8; 32], oui: bool) {
        self.faire(v.tel, "réponse", |demande| {
            de_lien(
                v,
                E::Repondre {
                    demande,
                    ik,
                    l,
                    oui,
                },
            )
        });
    }
}

#[test]
fn lien_de_groupe_face_au_serveur() {
    let Some(mut m) = Monde::lancer() else { return };
    // Personne n'est contact de personne.
    let [a, b, z] = PSEUDOS.map(|p| m.inscrire(p, &Prive::default()));
    m.faire(a.tel, "groupe", |demande| {
        let nom = NOM.into();
        de(a.soi, C::Conversations(V::CreerGroupe { demande, nom }))
    });
    let ik = *m.conv(a).groupes().next().unwrap();
    let g = |v: Voix| Voix { ik, ..v };
    m.poser_lien(a, ik, 7, false);
    let lien = m.lien_pose(a, ik, &Lien::default());
    assert_eq!(m.ouvrir_groupe(b, &lien), Ok(NOM.into()));
    assert!(m.ouvrir_groupe(b, &Lien::new([9; 16])).is_err());
    m.etape("lien posé");

    m.demander_au_lien(b, &lien);
    let l = m.demande_vue(a, ik, b);
    m.juger(a, ik, l, true);
    m.attendre("entré par le lien", |m| {
        m.rouvrir(b);
        let la = |v| m.conv(v).fiche(&ik).map_or(0, |f| f.membres.len());
        (la(a), la(b)) == (2, 2)
    });
    assert_eq!(m.conv(b).demandes_faites().count(), 0);
    m.ecrire(b, g(b), "texte-repere-lien-b", SEPT_JOURS);
    m.attendre("lu dans le groupe", |m| {
        m.lus(a, g(a), false).contains(&"texte-repere-lien-b")
    });
    m.etape("entré");

    // B écrit à A, qu'il ne connaît que du groupe : A répond sans l'ajouter.
    let Rendu::Trouve(Some(mut f)) = m.demande(b.tel, "chercher un membre", |demande| {
        let (groupe, ik) = (ik, a.ik);
        let e = C::ChercherMembre {
            demande,
            groupe,
            ik,
        };
        de(b.soi, e)
    }) else {
        panic!("membre introuvable")
    };
    f.hors = true;
    assert_eq!(m.demander(b, f, "demande-repere-membre"), Ok(()));
    let l = m.relever(a);
    let [r] = &l[..] else { panic!("{l:?}") };
    assert_eq!((r.ik, m.conv(a).groupes_communs(&r.ik)), (b.ik, vec![ik]));
    let n = r.n;
    m.faire(a.tel, "répondre", |demande| {
        de(a.soi, C::Repondre { demande, n })
    });
    m.echanger(a, b, "texte-repere-membre");
    for v in [a, b] {
        let l = &m.jeu(v).contacts;
        assert!(l.len() == 1 && l[0].hors());
    }
    m.etape("hors contacts");

    // Un second lien ; le premier supprimé ne mène plus nulle part, la demande déjà là se lit encore.
    m.demander_au_lien(z, &lien);
    let demandes = |m: &Monde| {
        let q = "SELECT length(demande) FROM demandes_groupe";
        m.srv.sql("messagerie.db", q)
    };
    assert_eq!(demandes(&m), [[12_288]]);
    m.poser_lien(a, ik, 30, false);
    let neuf = m.lien_pose(a, ik, &lien);
    assert!(m.ouvrir_groupe(z, &lien).is_ok());
    m.couper_lien(a, ik, &lien);
    m.attendre("premier lien supprimé", |m| {
        m.ouvrir_groupe(z, &lien).is_err()
    });
    assert!(m.ouvrir_groupe(z, &neuf).is_ok());
    let l = m.demande_vue(a, ik, z);

    // App modifiée de B, membre sans droit : ni le lien, ni les demandes, ni une réponse.
    let s = m.jeu(b).conversations.iter().find(|c| c.ik == ik).unwrap();
    let s = *s.s_conv;
    let jeton = |m: &Monde, v: Voix| {
        let id = IdentiteCompte::importer(m.jeu(v).appareil.as_ref().unwrap()).unwrap();
        *id.jeton_membre(&s).unwrap()
    };
    let (ja, jb) = (jeton(&m, a), jeton(&m, b));
    let cles = cles_boite(&s);
    let e = cles.ecriture();
    let fin = u32::try_from(m.t() / 3_600_000).unwrap() + 24;
    let pose = [&[1; 33][..], &fin.to_be_bytes(), &[0], &[2; 4096]].concat();
    let accepte = [&l[..], &[3; 512]].concat();
    let lire = [&[3][..], &[0; 8]].concat();
    for (sorte, corps) in [
        (0x14, &lire[..]),
        (0x17, &pose),
        (0x17, &[0]),
        (0x18, &l),
        (0x18, &accepte),
    ] {
        let r = fichier::demander(&m.voie(b), Some(&jb), sorte, &[e, corps]);
        assert!(r.is_err(), "{sorte:#x}");
    }
    // App modifiée d'un administrateur : accepter sans mettre dans la liste, 60 jours, accueil mal taillé.
    let heure = u32::try_from(m.t() / 3_600_000).unwrap();
    let lien_de = |jours: u32, seul: u8| {
        let fin = if jours == 0 { 0 } else { heure + jours * 24 };
        [&[1; 33][..], &fin.to_be_bytes(), &[seul], &[2; 4096]].concat()
    };
    let (long, sans_fin, unique) = (lien_de(60, 0), lien_de(0, 0), lien_de(30, 1));
    for (sorte, corps) in [
        (0x18, &accepte[..]),
        (0x17, &long),
        (0x17, &sans_fin),
        (0x17, &unique),
        (0x17, &pose[..100]),
        (0x17, &[0; 1 + 21 * 32]),
    ] {
        let r = fichier::demander(&m.voie(a), Some(&ja), sorte, &[e, corps]);
        assert!(r.is_err(), "{sorte:#x}");
    }
    assert!(fichier::demander(&m.voie(a), Some(&ja), 0x14, &[e, &lire]).is_ok());
    assert!(m.ouvrir_groupe(z, &neuf).is_ok());
    m.etape("apps modifiées refusées");

    m.juger(a, ik, l, false);
    m.attendre("refusée", |m| {
        m.rouvrir(z);
        m.conv(z).demandes_faites().count() == 0
    });
    assert!(m.conv(z).fiche(&ik).is_none() && demandes(&m).is_empty());

    // Acceptée pendant que l'app qui demande est fermée, puis rouverte.
    m.demander_au_lien(z, &neuf);
    let l = m.demande_vue(a, ik, z);
    m.tuer_app(z.tel);
    m.juger(a, ik, l, true);
    m.attendre("entré après la réouverture", |m| {
        m.rouvrir(z);
        m.conv(z).fiche(&ik).is_some_and(|f| f.membres.len() == 3)
    });
    m.attendre("demande effacée à l'entrée", |m| demandes(m).is_empty());
    assert!(empreinte_lecteur(&jeton(&m, z)) != l, "jeton changé");

    // Pour une personne : preuve fausse ou déjà servie refusée sans l'user ; la première demande le tue.
    m.poser_lien(a, ik, 7, true);
    let seul = m.lien_pose(a, ik, &neuf);
    let w = m.inscrire("wilma", &Prive::default());
    let p = compte::preuve(&m.srv);
    let mut fausse = p.clone();
    fausse["altcha"] = "e30=".into();
    assert!(m.demander_avec(w, &seul, &fausse).is_err());
    assert_eq!(m.demander_avec(w, &seul, &p), Ok(()));
    assert!(m.ouvrir_groupe(b, &seul).is_err());
    let l = m.demande_vue(a, ik, w);
    m.attendre("lien servi retiré", |m| m.liens(a, ik) == [neuf.clone()]);
    m.juger(a, ik, l, false);
    assert!(m.ouvrir_groupe(b, &neuf).is_ok(), "l'autre lien reste");
    assert!(m.demander_avec(w, &neuf, &p).is_err(), "preuve rejouée");
    m.etape("lien pour une personne");

    m.couper_lien(a, ik, &neuf);
    m.attendre("lien coupé", |m| m.ouvrir_groupe(b, &neuf).is_err());
    let q = "SELECT count(*) FROM liens_poses WHERE accueil IS NOT NULL";
    assert_eq!(m.srv.sql("messagerie.db", q), [[0]]);
    m.etape("lien coupé");

    let mut l: Vec<Aiguille> = (m.textes.iter().map(|x| Aiguille::texte(x.clone(), x))).collect();
    l.push(Aiguille::texte("nom du groupe", NOM));
    for v in [a, b, z] {
        l.extend(m.secrets(v));
    }
    for x in [&lien, &neuf, &seul] {
        l.push(Aiguille::octets("secret du lien", &**x));
    }
    assert_eq!(m.srv.fouiller(&l), BTreeSet::new());
    assert_eq!(m.srv.fouiller_memoire(&l), BTreeSet::new());
}
