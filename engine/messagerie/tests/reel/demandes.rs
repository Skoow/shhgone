//! Ce qui précède une discussion, contre le vrai serveur : suggestions, refus, blocage, pseudo
//! introuvable et QR, KeyPackage d'une autre suite servi par un annuaire menteur.
use super::*;
use shhdrop_core::encoding::b64u;
use shhdrop_messagerie::Decision;
use shhdrop_messagerie::coffres::{Ecrit, Lu};
use shhdrop_salon::lire_lien;

const PSEUDOS: [&str; 5] = [
    "AlexaQzRep7",
    "BobetteVwRep3",
    "ChloeKxRep5",
    "DartagnanPyRep2",
    "ElmerNwRep9",
];
const LISTES: [&str; 4] = ["contacts", "refuses", "bloques", "interdits"];

impl Monde {
    /// App rouverte sur un téléphone vidé : un autre appareil du compte.
    pub(super) fn neuf(&mut self, v: Voix) {
        self.tels[v.tel].vider();
        self.tels[v.tel].relancer();
        self.ouvrir(v.tel);
    }

    fn suggerer(&mut self, v: Voix, debut: &str) -> u64 {
        let (demande, debut) = (self.tels[v.tel].numero(), debut.to_owned());
        let e = de(v.soi, C::Suggerer { demande, debut });
        self.ev(v.tel, e);
        demande
    }

    fn suggerees(&mut self, v: Voix, demande: u64) -> Option<Vec<String>> {
        self.attendre("suggestions", |m| {
            m.tels[v.tel].rendus.contains_key(&demande)
        });
        match self.tels[v.tel].rendus.remove(&demande) {
            Some(Rendu::Suggerees(l)) => l,
            _ => unreachable!(),
        }
    }

    /// Dernière réponse d'une route.
    fn derniere(&self, chemin: &str) -> serveur::Reponse {
        let l = self.srv.http.borrow();
        let e = l.iter().rev().find(|e| e.chemin == chemin).unwrap();
        e.reponse().unwrap()
    }

    fn routes(&self, est: impl Fn(&str) -> bool) -> usize {
        let l = self.srv.http.borrow();
        l.iter().filter(|e| est(&e.chemin)).count()
    }

    /// Listes du coffre privé, comme il les écrit.
    fn listes(&self, v: Voix) -> Vec<Aiguille> {
        let p = self.tels[v.tel].m.contacts().unwrap().prive().unwrap();
        let json = p.en_json().unwrap();
        let json = std::str::from_utf8(&json).unwrap();
        let l = LISTES.into_iter().filter_map(|k| {
            let debut = format!("\"{k}\":[");
            let x = json[json.find(&debut)? + debut.len()..].get(..40)?;
            (!x.starts_with(']')).then(|| Aiguille::texte(k, x))
        });
        l.collect()
    }

    /// Une app modifiée : elle oublie qui l'a bloquée.
    fn oublier_interdits(&mut self, v: Voix) {
        let c = &self.tels[v.tel].compte;
        let Lu::Coffre { version, json } = c.lire(&self.srv, Sorte::Prive) else {
            unreachable!()
        };
        let mut p = Prive::de_json(&json.unwrap()).unwrap();
        assert!(!p.interdits.is_empty());
        p.interdits.clear();
        let json = p.en_json().unwrap();
        let r = c.ecrire(&self.srv, Sorte::Prive, version, version + 1, &json);
        assert_eq!(r, Ecrit::Ok(version + 1));
    }
}

#[test]
fn demandes_suggestions_qr_et_suite() {
    let Some(mut m) = Monde::lancer() else { return };
    let vecteur: serde_json::Value =
        serde_json::from_str(include_str!("../../../vectors/retrogradation-v1.json")).unwrap();
    let hexa = |k: &str| serveur::unhex(vecteur[k].as_str().unwrap());
    // E a l'identité du vecteur : le KeyPackage servi porte son certificat.
    let mut prive = Prive::default();
    let e = &mut prive.premiere;
    e.identite = Some(Zeroizing::new(hexa("graine_b").try_into().unwrap()));
    e.boite = Some(Zeroizing::new(serveur::alea()));
    e.qr = Some(Zeroizing::new(serveur::alea()));
    let mut cache = Prive::default();
    cache.premiere.niveau = Some(Niveau::Introuvable);
    let [a, b, c] = [0, 1, 2].map(|i| m.inscrire(PSEUDOS[i], &Prive::default()));
    let d = m.inscrire(PSEUDOS[3], &cache);
    let e = m.inscrire(PSEUDOS[4], &prive);
    m.etape("cinq comptes");

    // En tapant : une seule requête, pour le dernier début.
    let suggestions = |x: &str| x == "/api/directory/suggest";
    let [x, y] = ["Bob", "Bobe"].map(|x| m.suggerer(a, x));
    assert_eq!(m.suggerees(a, x), None);
    assert_eq!(m.suggerees(a, y), Some(vec![PSEUDOS[1].to_owned()]));
    assert_eq!(m.routes(suggestions), 1);
    let x = m.suggerer(a, "Dart");
    assert_eq!(m.suggerees(a, x), Some(Vec::new()), "introuvable suggéré");
    m.etape("suggestions");

    m.lier(a, b, PSEUDOS[1]);
    let code = |v: Voix, w: Voix| {
        let c = m.tels[v.tel].m.contacts().unwrap();
        c.code_securite(&w.ik).unwrap()
    };
    let x = code(a, b);
    assert!(x.len() == 60 && x.bytes().all(|x| x.is_ascii_digit()));
    assert_eq!(x, code(b, a));
    assert_ne!(x, code(a, c));
    m.etape("code de sécurité");

    // Refusée, puis redemandée : « seconde ». Bloquée : la suivante est jetée sans réponse.
    let demander = |m: &mut Monde, message: &str| {
        let f = m.chercher(a, PSEUDOS[2]).unwrap();
        m.demander(a, f, message)
    };
    assert_eq!(demander(&mut m, "demande-repere-une"), Ok(()));
    let l = m.relever(c);
    let [r] = &l[..] else { panic!("{l:?}") };
    let vu = (r.sorte, r.pseudo.as_deref(), &*r.message, r.qr);
    assert_eq!(
        vu,
        (
            Decision::Nouvelle,
            Some(PSEUDOS[0]),
            "demande-repere-une",
            false
        )
    );
    let n = r.n;
    let refuser = |demande| de(None, C::Refuser { demande, n });
    m.faire(c.tel, "refuser", refuser);
    assert_eq!(m.jeu(c).refuses, [a.ik]);
    let mut listes = m.listes(c);
    // Rien ne dit le refus à A : sa demande est toujours en cours.
    assert_eq!(
        demander(&mut m, "demande-repere-encore"),
        Err("DejaDemande".into())
    );
    m.neuf(a);
    assert_eq!(demander(&mut m, "demande-repere-seconde"), Ok(()));
    let l = m.relever(c);
    let [r] = &l[..] else { panic!("{l:?}") };
    let vu = (r.sorte, &*r.message);
    assert_eq!(vu, (Decision::Seconde, "demande-repere-seconde"));
    let n = r.n;
    let bloquer = |demande| de(None, C::Bloquer { demande, n });
    m.faire(c.tel, "bloquer", bloquer);
    let p = m.tels[c.tel].m.contacts().unwrap().prive().unwrap();
    assert_eq!((&p.bloques[..], p.premiere.refuses.len()), (&[a.ik][..], 0));
    m.attendre("bloqué, dit à l'autre", |m| {
        m.jeu(a).bloque_par.contains(&c.ik)
    });
    let (ik, etat) = (c.ik, "demande refusée par le moteur");
    let quitter = |demande| de(None, C::Quitter { demande, ik });
    m.faire(a.tel, "quitter", quitter);
    let refusee = demander(&mut m, "demande-repere-interdite");
    assert_eq!(refusee, Err("BloquePar".into()), "{etat}");
    listes.extend(m.listes(a));
    m.oublier_interdits(a);
    m.neuf(a);
    assert_eq!(demander(&mut m, "demande-repere-jetee"), Ok(()));
    let boite = boite_demandes(m.jeu(c).boite.as_ref().unwrap());
    let releve = format!("/api/requests/{}/read", b64u(&boite));
    let depots = |m: &mut Monde| {
        assert!(m.relever(c).is_empty());
        let r = m.derniere(&releve).json();
        r["demandes"].as_array().unwrap().len()
    };
    assert_eq!([depots(&mut m), depots(&mut m)], [1, 0]);
    assert!(m.jeu(c).contacts.is_empty());
    m.etape("refus et blocage");

    // Introuvable : la même réponse que pour personne ; son QR mène à lui.
    let reponses = [PSEUDOS[3], "PersonneZqRep"].map(|x| {
        assert!(m.chercher(a, x).is_none());
        let r = m.derniere("/api/directory/search");
        (r.statut, r.corps)
    });
    assert_eq!(reponses[0], (200, br#"{"trouve":false}"#.to_vec()));
    assert_eq!(reponses[0], reponses[1]);
    let r = m.demande(d.tel, "QR", |demande| de(None, C::AfficherQr { demande }));
    let Rendu::Qr(texte) = r else { unreachable!() };
    assert!(texte.starts_with("shg1:"));
    let r = m.demande(a.tel, "QR scanné", |demande| {
        de(None, C::ChercherQr { demande, texte })
    });
    let Rendu::Trouve(Some(f)) = r else {
        panic!("QR inconnu")
    };
    assert_eq!(m.demander(a, f, "demande-repere-par-qr"), Ok(()));
    let secret = m.jeu(d).qr.clone();
    let l = m.relever(d);
    let [r] = &l[..] else { panic!("{l:?}") };
    let vu = (r.sorte, r.pseudo.as_deref(), r.qr);
    assert_eq!(vu, (Decision::Nouvelle, Some(PSEUDOS[0]), true));
    let n = r.n;
    assert!(m.jeu(d).qr != secret, "secret du QR resservi");
    m.accepter(d, n);
    m.attendre("contacts des deux côtés", |m| {
        m.lies(a, d) && m.lies(d, a)
    });
    for (v, w, nom) in [(d, a, PSEUDOS[0]), (a, d, PSEUDOS[3])] {
        let c = m.jeu(v).contacts.iter().find(|c| *c.ik() == w.ik).unwrap();
        assert_eq!((c.pseudo(), c.verifie()), (nom, true));
    }
    m.echanger(a, d, "texte-repere-qr");
    m.etape("introuvable et QR");

    // Lien d'invitation : la première personne seulement.
    let r = m.demande(d.tel, "lien", |demande| de(None, C::CreerLien { demande }));
    let Rendu::Qr(lien) = r else { unreachable!() };
    let vaut = |m: &mut Monde, couper| {
        let r = m.demande(d.tel, "état du lien", |demande| {
            de(None, C::EtatLien { demande, couper })
        });
        matches!(r, Rendu::Lien(Some(_)))
    };
    assert!(vaut(&mut m, false));
    let ouvre = |m: &mut Monde, tel| {
        let texte = lien.clone();
        let r = m.demande(tel, "lien ouvert", |demande| {
            de(None, C::ChercherLien { demande, texte })
        });
        matches!(r, Rendu::Trouve(Some(_)))
    };
    assert_eq!([ouvre(&mut m, a.tel), ouvre(&mut m, c.tel)], [true, false]);
    assert_eq!(lien.len(), 22);
    assert!(
        m.srv
            .sql("comptes.db", "SELECT e FROM annuaire_liens")
            .is_empty()
    );
    assert!(!vaut(&mut m, false));
    m.demande(d.tel, "lien", |demande| de(None, C::CreerLien { demande }));
    assert!(vaut(&mut m, false) && !vaut(&mut m, true));
    assert!(
        m.srv
            .sql("comptes.db", "SELECT e FROM annuaire_liens")
            .is_empty()
    );
    m.etape("lien d'invitation");

    // KeyPackage d'une suite plus faible, au bon certificat : refusé avant toute boîte.
    assert_eq!(e.ik[..], hexa("ik_b"));
    m.tels[c.tel].kp_force = Some(b64u(&hexa("key_package")));
    let boites = |m: &Monde| m.srv.sql("messagerie.db", "SELECT boite FROM boites").len();
    let depot = |x: &str| x.starts_with("/api/requests/") && x.matches('/').count() == 3;
    let avant = (boites(&m), m.routes(depot));
    let f = m.chercher(c, PSEUDOS[4]).unwrap();
    let r = m.demander(c, f, "demande-repere-retrogradee");
    assert_eq!(r, Err("Moteur(SuiteRefusee)".into()));
    assert_eq!((boites(&m), m.routes(depot)), avant);
    assert!(m.jeu(c).conversations.is_empty());
    m.etape("autre suite refusée");

    // Les écrits, et les listes que seul le coffre a le droit de tenir.
    let r = m.demande(d.tel, "lien", |demande| de(None, C::CreerLien { demande }));
    let Rendu::Qr(attend) = r else { unreachable!() };
    let garde = m
        .srv
        .sql("comptes.db", "SELECT length(bloc) FROM annuaire_liens");
    assert_eq!(garde, [[serde_json::json!(80)]]);
    let mut l: Vec<Aiguille> = m.textes.iter().map(|x| Aiguille::texte(&**x, x)).collect();
    l.push(Aiguille::octets(
        "secret du QR",
        &**secret.as_ref().unwrap(),
    ));
    l.push(Aiguille::octets(
        "secret du lien",
        &*lire_lien(&lien).unwrap(),
    ));
    l.push(Aiguille::octets(
        "secret d'un lien qui attend",
        &*lire_lien(&attend).unwrap(),
    ));
    l.push(Aiguille::texte("lien qui attend", &attend));
    for v in [a, b, c, d, e] {
        l.extend(m.secrets(v));
        listes.extend(m.listes(v));
    }
    l.append(&mut listes);
    let noms: BTreeSet<_> = l.iter().map(|x| &*x.nom).collect();
    for k in LISTES {
        assert!(noms.contains(k), "témoin : {k}");
    }
    assert_eq!(m.srv.fouiller(&l), BTreeSet::new());
    // La casse choisie par un introuvable n'est gardée que dans son coffre.
    let l = [Aiguille::texte("pseudo affiché", PSEUDOS[3])];
    assert_eq!(m.srv.fouiller_garde(&l), BTreeSet::new());

    sans_session(&m.srv);
    let l = m.srv.http.borrow();
    let vues: BTreeSet<&str> = l.iter().map(|e| famille(&e.chemin)).collect();
    for x in [
        "window", "search", "suggest", "/", "/qr", "/link", "/links", "links", "/key", "/read",
        "/ack",
    ] {
        assert!(vues.contains(x), "témoin : {x} dans {vues:?}");
    }
    let mut l = l.iter().filter(|e| famille(&e.chemin) == "/");
    assert!(l.all(|e| e.corps().len() == 16_384), "demande non scellée");
}

/// Ce que fait une route de l'annuaire, ou d'une boîte de demandes (`/`, puis son action).
fn famille(chemin: &str) -> &str {
    if let Some(x) = chemin.strip_prefix("/api/directory/") {
        return x;
    }
    if chemin == "/api/links" {
        return "links";
    }
    let Some(x) = chemin.strip_prefix("/api/requests/") else {
        return "";
    };
    x.find('/').map_or("/", |i| &x[i..])
}
