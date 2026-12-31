//! Deux sessions (conception du compte par passkey §3.7, §3.8) sur le vrai serveur : un nouveau téléphone
//! entre par un code, l'ancien s'efface ; une demande du site verrouille, se refuse, s'accepte ; un
//! compte sans passkey en crée une.
use crate::compte::{Compte, lue};
use crate::serveur::Serveur;
use shhdrop_messagerie::annuaire::Erreur;
use shhdrop_messagerie::coffres::{Lu, Prive, Profil, Sorte, mois_de};
use shhdrop_messagerie::compte::{self, Demande, Entree, Geste, Ouvre};
use shhdrop_messagerie::inscription::Fin;
use shhdrop_messagerie::session::{Ordre, Veille};

/// L'app a écrit, scellé, ce que le site montre.
pub fn declare(srv: &Serveur, c: &Compte) {
    let Lu::Coffre { json: Some(j), .. } = c.lire(srv, Sorte::Profil) else {
        panic!("profil illisible")
    };
    let p = Profil::de_json(&j).unwrap();
    let (t, maintenant) = (p.telephone.unwrap(), srv.date_ms.get().unwrap());
    assert_eq!(t.modele.as_deref(), Some("Pixel 9"));
    assert!(t.vu.unwrap().abs_diff(maintenant / 60_000) <= 1);
    assert_eq!(p.cle_verifiee, Some(mois_de(maintenant)));
}

/// Inscription : pseudo pris, puis réponse finale perdue avant et après la création.
pub fn inscription_reprise(srv: &Serveur, pris: &str) {
    let (c, mut i) = Compte::commencer(srv, "Reprise_1", false);
    assert!(!c.libre(srv, &mut i, pris));
    let r = c.finir(srv, &i);
    assert!(
        matches!(i.lire_fin(Some(&lue(&r))), Fin::Refusee(e) if e == refus(409, "pseudo_pris"))
    );
    // Même passkey, même clé. La requête n'arrive pas, puis sa réponse se perd.
    assert!(c.libre(srv, &mut i, "Reprise_2"));
    assert!(matches!(i.lire_fin(None), Fin::Perdue));
    let r = c.par_passkey_brut(srv);
    assert!(compte::lire_entree(&lue(&r)).is_err_and(|e| e == refus(403, "identifiants")));
    assert_eq!(c.finir(srv, &i).statut, 201);
    assert!(matches!(i.lire_fin(None), Fin::Perdue));
    let r = c.finir(srv, &i);
    assert!(matches!(i.lire_fin(Some(&lue(&r))), Fin::Connecter));
    let Entree::Ouverte(o) = c.par_passkey(srv) else {
        panic!("code demandé au téléphone du compte")
    };
    let mut c = c.cree(i.rejointe(&o).unwrap());
    c.entrer(&o);
    assert!(c.geste(srv));
    let Lu::Coffre { json: Some(j), .. } = c.lire(srv, Sorte::Profil) else {
        panic!("profil illisible")
    };
    assert_eq!(Profil::de_json(&j).unwrap().pseudo, "Reprise_2");
    let Lu::Coffre {
        version: 1,
        json: Some(j),
    } = c.lire(srv, Sorte::Prive)
    else {
        panic!("coffre privé illisible")
    };
    assert!(Prive::de_json(&j).is_ok());
    // La clé de récupération notée ouvre le même compte.
    let Entree::Ouverte(o) = c.par_cle(srv) else {
        panic!("code demandé au téléphone du compte")
    };
    c.entrer(&o);
}

fn refus(statut: u16, code: &str) -> Erreur {
    let code = code.to_owned();
    Erreur::Serveur { statut, code }
}

fn demande(srv: &Serveur, c: &Compte, v: &mut Veille) -> Demande {
    assert_eq!(c.etat_vu(srv, v), Some(Ordre::Verrouiller));
    v.demande().unwrap().clone()
}

pub fn changer_de_telephone(srv: &Serveur, ancien: &mut Compte) {
    let mut v = Veille::default();
    assert_eq!(ancien.etat_vu(srv, &mut v), None);
    assert!(ancien.geste(srv));
    let r = ancien.demander(srv, &compte::code_telephone());
    let (code, _) = compte::lire_code(&lue(&r)).unwrap();

    let mut neuf = ancien.ailleurs();
    let Entree::Code { jeton, .. } = neuf.par_passkey(srv) else {
        panic!("autre téléphone entré sans code")
    };
    let entrer = |code: &str| {
        let r = neuf.demander(srv, &compte::entrer_par_code(&jeton, code));
        compte::lire_entree(&lue(&r))
    };
    let faux = if code == "00000000" {
        "11111111"
    } else {
        "00000000"
    };
    assert!(entrer(faux).is_err_and(|e| e == refus(403, "code")));
    // Rien n'a bougé pour l'ancien tant que le code n'est pas bon.
    assert_eq!(ancien.etat_vu(srv, &mut v), None);
    let Ok(Entree::Ouverte(o)) = entrer(&code) else {
        panic!("bon code refusé")
    };
    neuf.entrer(&o);
    // Plus aucun laissez-passer des boîtes pour l'ancien, le nouveau en a.
    let passes = |c: &Compte| c.passes(srv, 0, &[]).statut;
    assert_eq!([passes(ancien), passes(&neuf)], [401, 200]);
    // L'ordre est redit jusqu'au `signout`, puis plus jamais.
    for _ in 0..2 {
        assert_eq!(ancien.etat_vu(srv, &mut v), Some(Ordre::Effacer));
    }
    let jeton = ancien.session.clone();
    ancien.deconnecter(srv);
    ancien.session = jeton;
    assert_eq!(ancien.etat_vu(srv, &mut v), Some(Ordre::Reconnecter));

    // Demande du site : refusée après un geste seulement, et le site l'apprend.
    let mut v = Veille::default();
    let site = neuf.demander_du_site(srv, "telephone");
    let vue = demande(srv, &neuf, &mut v);
    assert_eq!((vue.geste, vue.accord), (Geste::Telephone, false));
    let autre = Demande {
        fin: vue.fin + 60,
        ..vue.clone()
    };
    assert!(neuf.geste(srv));
    assert!(matches!(
        neuf.repondre(srv, &autre, true),
        Err(Erreur::Serveur { statut: 404, .. })
    ));
    assert_eq!(neuf.repondre(srv, &vue, false), Ok(()));
    assert_eq!(neuf.etat_vu(srv, &mut v), None);
    assert!(v.demande().is_none());
    assert_eq!(neuf.etat_du_site(srv, &site)["error"], "refus");

    // Entré par la clé, sans passkey : le geste mène à en créer une, qui sert aussitôt.
    let Entree::Ouverte(o) = neuf.par_cle(srv) else {
        panic!("code demandé au téléphone du compte")
    };
    assert!(matches!(o.par, Ouvre::Cle { .. }));
    neuf.entrer(&o);
    neuf.retirer_passkey(srv);
    assert!(!neuf.geste(srv));
    let passkey = |c: &Compte| {
        let r = c.demander(srv, &compte::etat());
        compte::lire_etat(&lue(&r)).unwrap().passkey
    };
    assert!(!passkey(&neuf));
    neuf.creer_passkey(srv);
    // La création ne vaut pas un geste.
    neuf.demander_du_site(srv, "telephone");
    let vue = demande(srv, &neuf, &mut v);
    assert!(matches!(
        neuf.repondre(srv, &vue, true),
        Err(Erreur::Serveur { statut: 403, .. })
    ));
    assert!(neuf.geste(srv) && passkey(&neuf));
    assert_eq!(neuf.repondre(srv, &vue, true), Ok(()));
    assert_eq!(neuf.etat_vu(srv, &mut v), Some(Ordre::Effacer));
}
