//! Moments publics, contre le vrai serveur : publier, regarder, signaler, contester, et un serveur menteur.
use super::*;
use shhdrop_messagerie::contacts::moments::{self, EtatMoment, IdMoment, MomentVu};
use shhdrop_salon::{SorteMoment, nouvel_id};

type M = moments::Evenement;

/// Deux segments, dont un de bourrage.
const PHOTO: u64 = 1_000_000;

impl Monde {
    fn moment(&mut self, v: Voix, e: impl FnOnce(u64) -> M) -> moments::Action {
        let e = |demande| de(v.soi, C::Moment(e(demande)));
        match self.demande(v.tel, "moment", e) {
            Rendu::Moment(a) => a,
            _ => unreachable!(),
        }
    }

    fn publier(&mut self, v: Voix, octets: &[u8], sorte: SorteMoment) -> Result<IdMoment, String> {
        self.tels[v.tel].moment = octets.to_vec();
        let taille = octets.len() as u64;
        let m = nouvel_id().unwrap();
        self.publie(v, |demande| M::Publier {
            demande,
            m,
            sorte,
            taille,
        })
    }

    fn publie(&mut self, v: Voix, e: impl FnOnce(u64) -> M) -> Result<IdMoment, String> {
        let moments::Action::Publie { resultat, .. } = self.moment(v, e) else {
            unreachable!()
        };
        resultat.map_err(|e| format!("{e:?}"))
    }

    fn vus(&mut self, v: Voix, ik: Ik) -> Vec<MomentVu> {
        match self.moment(v, |demande| M::Lister { demande, ik }) {
            moments::Action::Vus { resultat, .. } => resultat.unwrap(),
            _ => unreachable!(),
        }
    }

    /// Ce que l'app peut montrer.
    fn regarder(&mut self, v: Voix, vu: &MomentVu) -> Result<Vec<u8>, String> {
        self.tels[v.tel].moment.clear();
        let vu = Box::new(vu.clone());
        let moments::Action::Ouvert { resultat, .. } =
            self.moment(v, |demande| M::Ouvrir { demande, vu })
        else {
            unreachable!()
        };
        let o = std::mem::take(&mut self.tels[v.tel].moment);
        resultat.map(|()| o).map_err(|e| format!("{e:?}"))
    }

    fn miens(&mut self, v: Voix) -> Vec<moments::MonMoment> {
        match self.moment(v, |demande| M::LesMiens { demande }) {
            moments::Action::Miens { resultat, .. } => resultat.unwrap(),
            _ => unreachable!(),
        }
    }

    fn fait(&mut self, v: Voix, e: impl FnOnce(u64) -> M) -> Result<(), String> {
        let moments::Action::Fait { resultat, .. } = self.moment(v, e) else {
            unreachable!()
        };
        resultat.map_err(|e| format!("{e:?}"))
    }
}

/// Entre un début et une fin que le moteur accepte, des octets au hasard.
fn fichier(graine: u8, taille: u64, debut: &[u8], fin: &[u8]) -> Vec<u8> {
    let bloc: Zeroizing<[u8; 32]> = hkdf(&[graine], "essai");
    let corps = bloc.iter().map(|x| x & 0x7F).cycle();
    let n = taille as usize - debut.len() - fin.len();
    debut
        .iter()
        .copied()
        .chain(corps.take(n))
        .chain(fin.iter().copied())
        .collect()
}

fn image(graine: u8, taille: u64) -> Vec<u8> {
    fichier(
        graine,
        taille,
        &[0xFF, 0xD8, 0xFF, 0xDA, 0, 2],
        &[0xFF, 0xD9],
    )
}

fn film(graine: u8, taille: u64) -> Vec<u8> {
    let debut = b"\0\0\0\x08ftyp\0\0\0\x08moov\0\0\0\0mdat";
    fichier(graine, taille, debut, &[])
}

#[test]
fn moments_publics() {
    let Some(mut m) = Monde::lancer_avec(true) else {
        return;
    };
    let [a, b] = [0, 1].map(|i| m.inscrire(PSEUDOS[i], &Prive::default()));
    let (photo, video) = (image(1, PHOTO), film(2, 9_000_000));

    let p = m.publier(a, &photo, SorteMoment::Photo).unwrap();
    let v = m.publier(a, &video, SorteMoment::Video).unwrap();
    m.etape("publiés");
    let vus = m.vus(b, a.ik);
    assert_eq!(vus.len(), 2);
    for (id, clair) in [(p, &photo), (v, &video)] {
        let vu = vus.iter().find(|x| x.signe.m == id).unwrap();
        assert!(m.regarder(b, vu).as_ref() == Ok(clair));
    }
    m.etape("regardés");
    for o in [&photo, &video] {
        let l = [Aiguille::octets("clair", &o[1_000..1_032])];
        assert!(m.srv.fouiller(&l).is_empty());
    }

    // Le serveur montre le Moment d'une autre, puis un autre fichier que celui que l'auteur a signé.
    assert!(m.vus(a, b.ik).is_empty());
    let changer = |m: &Monde, quoi: &str| {
        let q = format!("UPDATE moments SET {quoi} WHERE m=x'{}'", hex(&p));
        m.srv.sql_ecrire("comptes.db", &q);
    };
    changer(&m, "jour=jour-1");
    assert_eq!(m.vus(b, a.ik).len(), 1);
    changer(&m, "jour=jour+1, fin=fin+24*20");
    assert_eq!(m.vus(b, a.ik).len(), 1, "fini, et encore montré");
    changer(&m, "fin=fin-24*20");
    let vu = m.vus(b, a.ik).into_iter().find(|x| x.signe.m == p);
    let vu = &vu.unwrap();
    let fichier = m.srv.donnees.join("moments").join(b64u(&p));
    let mut octets = std::fs::read(&fichier).unwrap();
    // Dans le bourrage : tout s'ouvre, seule l'empreinte le voit.
    let i = octets.len() - 100_000;
    octets[i] ^= 1;
    std::fs::write(&fichier, &octets).unwrap();
    assert!(m.regarder(b, vu).is_err());
    octets[i] ^= 1;
    std::fs::write(&fichier, &octets).unwrap();
    assert!(m.regarder(b, vu).is_ok());
    m.etape("serveur menteur");

    // Signalé « danger pour un enfant » : masqué, l'auteur le voit et conteste une fois.
    let vu = m.vus(b, a.ik).into_iter().find(|x| x.signe.m == p).unwrap();
    let motif = Motif::Enfant;
    let signaler = |demande| M::Signaler {
        demande,
        m: p,
        motif,
    };
    assert_eq!(m.fait(b, signaler), Ok(()));
    assert_eq!(m.vus(b, a.ik).len(), 1);
    assert!(
        m.regarder(b, &vu).is_err(),
        "servi encore, avec un vieux droit"
    );
    let lu = |m: &mut Monde| {
        let l = m.miens(a);
        let x = l.iter().find(|x| x.m == p).unwrap().clone();
        (x.etat, x.motif, x.contestation)
    };
    let attendu = |c| (EtatMoment::Masque, Some(motif), c);
    assert_eq!(lu(&mut m), attendu(Contestation::Aucune));
    let contester = |demande| M::Contester {
        demande,
        m: p,
        texte: Box::new([0xA5; TAILLE_TEXTE_SCELLE]),
    };
    assert_eq!(m.fait(a, contester), Ok(()));
    assert_eq!(lu(&mut m), attendu(Contestation::Attend));
    assert!(m.fait(a, contester).unwrap_err().contains("deja_contestee"));
    m.etape("signalé, contesté");

    // Le geste d'un autre ne passe pas.
    assert!(m.fait(b, |demande| M::Supprimer { demande, m: v }).is_err());
    assert_eq!(m.fait(a, |demande| M::Supprimer { demande, m: v }), Ok(()));
    assert!(m.vus(b, a.ik).is_empty());
}

#[test]
fn moment_coupe_puis_repris() {
    let Some(mut m) = Monde::lancer_avec(true) else {
        return;
    };
    let a = m.inscrire(PSEUDOS[0], &Prive::default());
    let photo = image(3, PHOTO);
    let coupe = Err("Reseau".to_owned());
    let reprendre = |demande| M::Reprendre { demande };
    assert_eq!(m.publie(a, reprendre), Err("Absent".into()));

    // Deuxième segment jamais parti.
    m.tels[a.tel].passent = Some(1);
    assert_eq!(m.publier(a, &photo, SorteMoment::Photo), coupe);
    assert_eq!(m.publie(a, reprendre), coupe);
    assert!(m.vus(a, a.ik).is_empty());
    m.tels[a.tel].passent = None;
    let p = m.publie(a, reprendre).unwrap();
    assert_eq!(m.vus(a, a.ik)[0].signe.m, p);

    // Dernier segment arrivé, réponse perdue.
    m.tels[a.tel].perdue = Some(1);
    assert_eq!(m.publier(a, &photo, SorteMoment::Photo), coupe);
    let q = m.publie(a, reprendre).unwrap();
    assert_eq!(m.vus(a, a.ik).len(), 2);
    assert_eq!(
        m.srv.sql("comptes.db", "SELECT count(*) FROM moments")[0][0],
        2
    );

    // Le fichier a changé entre la signature et l'envoi : rien n'est publié.
    m.tels[a.tel].passent = Some(0);
    assert_eq!(m.publier(a, &photo, SorteMoment::Photo), coupe);
    (m.tels[a.tel].passent, m.tels[a.tel].moment) = (None, image(4, PHOTO));
    assert!(m.publie(a, reprendre).unwrap_err().contains("400"));
    let ids: BTreeSet<_> = m.miens(a).iter().map(|x| x.m).collect();
    assert_eq!(ids, BTreeSet::from([p, q]));

    let r = m.publier(a, &[], SorteMoment::Photo);
    assert!(r.unwrap_err().contains("TropGrand"));
}

/// Une photo et une vidéo qui disent où et avec quoi elles ont été prises : rien ne part.
#[test]
fn moment_qui_porte_un_lieu() {
    let Some(mut m) = Monde::lancer_avec(true) else {
        return;
    };
    let a = m.inscrire(PSEUDOS[0], &Prive::default());
    let refus = Err("Traces".to_owned());
    let (photo, video) = (
        include_bytes!("../../../../app/outils/essai.jpg"),
        include_bytes!("../../../salon/tests/video-lieu.mp4"),
    );
    assert_eq!(m.publier(a, photo, SorteMoment::Photo), refus);
    assert_eq!(m.publier(a, video, SorteMoment::Video), refus);
    assert_eq!(m.publier(a, &image(1, 999), SorteMoment::Video), refus);
    assert!(m.miens(a).is_empty());
    assert!(m.publier(a, &image(1, 999), SorteMoment::Photo).is_ok());
}

/// Publié par une identité ajoutée, sans session ni lien avec la première.
#[test]
fn moment_d_une_identite_ajoutee() {
    let Some(mut m) = Monde::lancer_avec(true) else {
        return;
    };
    let a = m.inscrire(PSEUDOS[0], &Prive::default());
    let r = m.demande(a.tel, "identité créée", |demande| {
        Evenement::Contacts(C::CreerIdentite {
            demande,
            pseudo: PSEUDO_AJOUTE.into(),
            nom: NOM_AJOUTE.into(),
            jours: 0,
            niveau: Niveau::Trouvable,
        })
    });
    let Rendu::Identite(id) = r else {
        unreachable!()
    };
    let v = m.voix(a.tel, Some(id));
    let photo = image(5, PHOTO);
    m.publier(v, &photo, SorteMoment::Photo).unwrap();
    let l = m.vus(a, v.ik);
    assert!(m.regarder(a, &l[0]).as_ref() == Ok(&photo));
    assert!(m.vus(v, a.ik).is_empty());
}

/// Un Moment prend une place comme un fichier ; la réserve vide, il le dit.
#[test]
fn moment_sans_place() {
    let Some(mut m) = Monde::lancer_avec(true) else {
        return;
    };
    let a = m.inscrire(PSEUDOS[0], &Prive::default());
    m.attendre("sept lots", |m| m.tels[a.tel].espace() == 98);
    let epuiser = |m: &mut Monde, n| {
        m.tels[a.tel].couper();
        m.tels[a.tel].epuiser(n);
        m.tuer_app(a.tel);
    };
    epuiser(&mut m, 0);
    let photo = image(6, PHOTO);
    let r = m.publier(a, &photo, SorteMoment::Photo);
    assert!(r.unwrap_err().contains("FichierPlein"));
}
