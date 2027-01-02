// Coffre de profil tenu par sa machine : ses écritures, entre deux appareils, à travers un faux serveur qui garde le
// JSON en clair (le chiffrement est le travail de l'app).
use shhdrop_messagerie::coffres::{
    Action, Coffre, Echec, Ecrit, Erreur as Forme, ErreurEcriture as Erreur, Langue, Lu, PHOTO_MAX,
    Profil, Theme, Verrou,
};
use shhdrop_messagerie::profil::{Changement, CoffreProfil, Evenement, Photo};
use std::collections::BTreeMap;
use zeroize::Zeroizing;

struct Serveur {
    version: u64,
    json: Vec<u8>,
    /// Lectures et envois, dans l'ordre.
    journal: Vec<&'static str>,
    coupe: Option<Echec>,
}

const VIGNETTE: &[u8] = &[0xFF, 0xD8, 0xFF, 0xDA, 0, 2, 1, 1, 1, 1, 0xFF, 0xD9];

/// JPEG de `taille` octets.
fn jpeg(taille: usize) -> Vec<u8> {
    let corps = vec![7; taille - 8];
    [&[0xFF, 0xD8, 0xFF, 0xDA, 0, 2][..], &corps, &[0xFF, 0xD9]].concat()
}

fn avec_vignette(photo: Vec<u8>) -> Photo {
    let vignette = VIGNETTE.to_vec();
    Photo { photo, vignette }
}

fn profil() -> Profil {
    Profil {
        pseudo: "Alice".to_owned(),
        photo: None,
        langue: Langue::Fr,
        theme: None,
        verrou: None,
        pass: Some("pass-d-avant".to_owned()),
        cle_verifiee: None,
        identites: Vec::new(),
        telephone: None,
        vignette: None,
        inconnus: Default::default(),
    }
}

impl Serveur {
    fn nouveau() -> Self {
        Serveur {
            version: 1,
            json: profil().en_json().unwrap().to_vec(),
            journal: Vec::new(),
            coupe: None,
        }
    }

    fn profil(&self) -> Profil {
        Profil::de_json(&self.json).unwrap()
    }
}

struct Appareil {
    m: CoffreProfil,
    vu: u64,
    faits: BTreeMap<u64, Result<(), Erreur>>,
    demande: u64,
    retenues: Vec<Action>,
    retenir: bool,
}

impl Appareil {
    fn nouveau(m: CoffreProfil) -> Self {
        Appareil {
            m,
            vu: 0,
            faits: BTreeMap::new(),
            demande: 0,
            retenues: Vec::new(),
            retenir: false,
        }
    }

    /// Appareil qui a lu le coffre du serveur.
    fn lu(srv: &mut Serveur) -> Self {
        let mut a = Self::nouveau(CoffreProfil::ouvrir(Coffre::ouvrir(0, None)));
        assert_eq!(a.relire(srv), Ok(()));
        a
    }

    fn derouler(&mut self, srv: &mut Serveur, mut actions: Vec<Action>) {
        while !actions.is_empty() {
            let mut suite = Vec::new();
            for a in actions {
                let e = match a {
                    Action::Lire { requete } => {
                        srv.journal.push("lecture");
                        let resultat = match srv.coupe {
                            Some(e) => Lu::Echec(e),
                            None => Lu::Coffre {
                                version: srv.version,
                                json: Some(Zeroizing::new(srv.json.clone())),
                            },
                        };
                        Evenement::Lu { requete, resultat }
                    }
                    a @ Action::Sceller { .. } if self.retenir => {
                        self.retenues.push(a);
                        continue;
                    }
                    Action::Sceller {
                        requete,
                        si_version,
                        version,
                        json,
                    } => {
                        srv.journal.push("envoi");
                        let resultat = match srv.coupe {
                            Some(e) => Ecrit::Echec(e),
                            None if si_version != srv.version => Ecrit::Conflit(Some(srv.version)),
                            None => {
                                (srv.version, srv.json) = (version, json.to_vec());
                                Ecrit::Ok(version)
                            }
                        };
                        Evenement::Ecrit { requete, resultat }
                    }
                    Action::Retenir { rangement, version } => {
                        assert!(version > self.vu);
                        self.vu = version;
                        let ok = true;
                        Evenement::Retenu { rangement, ok }
                    }
                    Action::Fait { demande, resultat } => {
                        assert!(self.faits.insert(demande, resultat).is_none());
                        continue;
                    }
                };
                suite.extend(self.m.traiter(e));
            }
            actions = suite;
        }
    }

    fn lancer(&mut self, quoi: Changement) -> (u64, Vec<Action>) {
        self.demande += 1;
        let demande = self.demande;
        (
            demande,
            self.m.traiter(Evenement::Changer { demande, quoi }),
        )
    }

    fn changer(&mut self, srv: &mut Serveur, quoi: Changement) -> Result<(), Erreur> {
        let (d, actions) = self.lancer(quoi);
        self.derouler(srv, actions);
        self.faits.remove(&d).unwrap()
    }

    fn relire(&mut self, srv: &mut Serveur) -> Result<(), Erreur> {
        self.demande += 1;
        let demande = self.demande;
        let actions = self.m.traiter(Evenement::Relire { demande });
        self.derouler(srv, actions);
        self.faits.remove(&demande).unwrap()
    }

    fn lacher(&mut self, srv: &mut Serveur) {
        self.retenir = false;
        let actions = std::mem::take(&mut self.retenues);
        self.derouler(srv, actions);
    }
}

const VERROU: Verrou = Verrou {
    actif: false,
    delai: 60_000,
};

/// Chaque changement n'écrit que son champ : le pseudo, le pass et les autres réglages restent.
#[test]
fn photo_langue_theme_verrou_chacun_son_champ_le_reste_est_garde() {
    let mut srv = Serveur::nouveau();
    let mut a = Appareil::lu(&mut srv);
    assert_eq!(a.m.valeur(), Some(&profil()));
    let photo = jpeg(PHOTO_MAX);
    assert_eq!(
        a.changer(
            &mut srv,
            Changement::Photo(Some(avec_vignette(photo.clone())))
        ),
        Ok(())
    );
    assert_eq!(a.changer(&mut srv, Changement::Langue(Langue::En)), Ok(()));
    assert_eq!(
        a.changer(&mut srv, Changement::Theme(Some(Theme::Sombre))),
        Ok(())
    );
    assert_eq!(a.changer(&mut srv, Changement::Verrou(VERROU)), Ok(()));
    let attendu = Profil {
        photo: Some(photo),
        vignette: Some(VIGNETTE.to_vec()),
        langue: Langue::En,
        theme: Some(Theme::Sombre),
        verrou: Some(VERROU),
        ..profil()
    };
    assert_eq!((srv.profil(), srv.version, a.vu), (attendu.clone(), 5, 5));
    assert_eq!(a.m.valeur(), Some(&attendu));
    // Photo retirée, thème rendu à l'appareil.
    assert_eq!(a.changer(&mut srv, Changement::Photo(None)), Ok(()));
    assert_eq!(a.changer(&mut srv, Changement::Theme(None)), Ok(()));
    let attendu = Profil {
        photo: None,
        vignette: None,
        theme: None,
        ..attendu
    };
    assert_eq!(srv.profil(), attendu);
    // Un autre appareil du compte lit la même chose.
    assert_eq!(Appareil::lu(&mut srv).m.valeur(), Some(&attendu));
}

/// Deux appareils changent deux réglages en même temps : le second relit et rejoue le sien,
/// les deux sont gardés. Le même réglage : le dernier écrit gagne.
#[test]
fn deux_appareils_en_meme_temps_les_deux_reglages_sont_gardes() {
    let mut srv = Serveur::nouveau();
    let mut a = Appareil::lu(&mut srv);
    let mut b = Appareil::lu(&mut srv);
    a.retenir = true;
    let (d, actions) = a.lancer(Changement::Theme(Some(Theme::Sombre)));
    a.derouler(&mut srv, actions);
    assert_eq!(b.changer(&mut srv, Changement::Verrou(VERROU)), Ok(()));
    assert_eq!(
        b.changer(&mut srv, Changement::Theme(Some(Theme::Clair))),
        Ok(())
    );
    srv.journal.clear();
    a.lacher(&mut srv);
    assert_eq!(a.faits.remove(&d), Some(Ok(())));
    assert_eq!(srv.journal, ["envoi", "lecture", "envoi"]);
    let p = srv.profil();
    assert_eq!((p.theme, p.verrou), (Some(Theme::Sombre), Some(VERROU)));
    assert_eq!((srv.version, a.vu), (4, 4));
    // B, en retard d'une version, écrit à son tour sans rien défaire.
    assert_eq!(b.changer(&mut srv, Changement::Langue(Langue::En)), Ok(()));
    let p = srv.profil();
    assert_eq!((p.theme, p.langue), (Some(Theme::Sombre), Langue::En));
}

/// Photo trop grande : refusée, rien n'est envoyé, le profil d'avant reste.
#[test]
fn photo_trop_grande_refusee_rien_n_est_envoye() {
    let mut srv = Serveur::nouveau();
    let mut a = Appareil::lu(&mut srv);
    srv.journal.clear();
    let photo = Some(avec_vignette(jpeg(PHOTO_MAX + 1)));
    let trop = Err(Erreur::Forme(Forme::PhotoTropGrande));
    assert_eq!(a.changer(&mut srv, Changement::Photo(photo)), trop);
    assert!(srv.journal.is_empty());
    assert_eq!((a.m.valeur(), srv.profil()), (Some(&profil()), profil()));
    assert_eq!(a.changer(&mut srv, Changement::Langue(Langue::En)), Ok(()));
}

/// Photo prise par un téléphone, avec son lieu : refusée, pour soi comme pour une identité ajoutée.
#[test]
fn photo_qui_porte_un_lieu_refusee() {
    let mut srv = Serveur::nouveau();
    let mut a = Appareil::lu(&mut srv);
    srv.journal.clear();
    let brute = include_bytes!("../../../app/outils/essai.jpg").to_vec();
    let refus = Err(Erreur::Forme(Forme::Traces));
    for quoi in [
        Changement::Photo(Some(avec_vignette(brute.clone()))),
        Changement::PhotoAjoutee([1; 8], Some(avec_vignette(brute.clone()))),
        Changement::Photo(Some(Photo {
            photo: jpeg(100),
            vignette: brute,
        })),
    ] {
        assert_eq!(a.changer(&mut srv, quoi), refus);
    }
    assert!(srv.journal.is_empty());
}

/// Avant la première lecture, rien ne s'écrit ; hors ligne ou session expirée : dit à l'app,
/// rien ne change ; serveur revenu en arrière : le profil d'ici est remis.
#[test]
fn avant_la_lecture_hors_ligne_session_expiree_retour_arriere() {
    let mut srv = Serveur::nouveau();
    let mut a = Appareil::nouveau(CoffreProfil::ouvrir(Coffre::ouvrir(0, None)));
    assert!(a.m.valeur().is_none());
    assert_eq!(
        a.changer(&mut srv, Changement::Langue(Langue::En)),
        Err(Erreur::NonLu)
    );
    for e in [Echec::HorsLigne, Echec::Session, Echec::Autre] {
        srv.coupe = Some(e);
        assert_eq!(a.relire(&mut srv), Err(Erreur::Echec(e)));
    }
    srv.coupe = None;
    assert_eq!(a.relire(&mut srv), Ok(()));
    for e in [Echec::HorsLigne, Echec::Session] {
        srv.coupe = Some(e);
        assert_eq!(
            a.changer(&mut srv, Changement::Langue(Langue::En)),
            Err(Erreur::Echec(e))
        );
    }
    srv.coupe = None;
    assert_eq!((a.m.valeur(), srv.profil()), (Some(&profil()), profil()));
    assert_eq!(a.changer(&mut srv, Changement::Langue(Langue::En)), Ok(()));
    // Le serveur rejoue le coffre d'avant.
    (srv.version, srv.json) = (1, profil().en_json().unwrap().to_vec());
    assert_eq!(a.relire(&mut srv), Ok(()));
    assert_eq!(a.m.valeur().map(|p| p.langue), Some(Langue::En));
    assert_eq!(srv.profil().langue, Langue::En);
}

/// Compte neuf : le profil part au numéro 1 à la première écriture, sans lecture.
#[test]
fn compte_neuf_premiere_ecriture_au_numero_1() {
    let mut srv = Serveur::nouveau();
    (srv.version, srv.json) = (0, Vec::new());
    let mut a = Appareil::nouveau(CoffreProfil::ouvrir(Coffre::creer(profil())));
    assert_eq!(a.changer(&mut srv, Changement::Verrou(VERROU)), Ok(()));
    assert_eq!(srv.journal, ["envoi"]);
    assert_eq!(
        (srv.version, a.vu, srv.profil().verrou),
        (1, 1, Some(VERROU))
    );
}

/// « Se déconnecter » : ce qui attend est refusé, le profil est lâché, plus rien ne part.
#[test]
fn fermer_tout_est_refuse_le_profil_est_lache() {
    let mut srv = Serveur::nouveau();
    let mut a = Appareil::lu(&mut srv);
    a.retenir = true;
    let (d, actions) = a.lancer(Changement::Langue(Langue::En));
    a.derouler(&mut srv, actions);
    let actions = a.m.traiter(Evenement::Fermer);
    a.derouler(&mut srv, actions);
    assert_eq!(a.faits.remove(&d), Some(Err(Erreur::Ferme)));
    assert!(a.m.valeur().is_none());
    // L'envoi déjà parti arrive au serveur ; sa réponse ne fait plus rien, et rien d'autre ne
    // part.
    srv.journal.clear();
    a.lacher(&mut srv);
    assert_eq!(
        a.changer(&mut srv, Changement::Theme(None)),
        Err(Erreur::Ferme)
    );
    assert_eq!(a.relire(&mut srv), Err(Erreur::Ferme));
    assert_eq!((srv.journal.as_slice(), a.vu), (&["envoi"][..], 1));
    assert!(a.m.valeur().is_none() && a.faits.is_empty());
}
