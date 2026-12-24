//! Conversations (`src/conversations.rs`), première part : scénarios repris de
//! `web/src/messagerie/conversations.test.ts` sous le même nom, entre deux appareils qui se
//! parlent à travers un faux serveur de boîtes. L'aléa de MLS n'est pas reproductible : pas de
//! vecteurs d'octets, mais ce qui est rangé et déposé est vérifié à chaque pas (« gardé avant
//! envoyé » : un dépôt dont l'envoi n'est pas sur le disque fait échouer le test).
use serde_json::Value;
use shhdrop_messagerie::conversations::{
    Action, Conversations, Cx, Enregistrement, Erreur, Evenement, Ouverture, Remise, Statut,
};
use shhdrop_messagerie::protocole::{Id, IdBoite};
use shhdrop_messagerie::{Conv, Issue, Secret};
use shhdrop_salon::{
    CleIdentite, Conversation, IdentiteCompte, TAILLE_TRAME, boite_de, creer_conversation,
    key_package_compte, rejoindre_conversation,
};
use std::collections::{BTreeMap, VecDeque};

const JOUR: u32 = 20_436;
const T0: u64 = 1_800_000_000_000;
const HEURE: u64 = 3_600_000;
const COMPTE: &str = "empreinte-du-compte";
const A: usize = 0;
const B: usize = 1;

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

#[derive(Default)]
struct Serveur {
    boites: BTreeMap<IdBoite, Vec<Vec<u8>>>,
    /// (appareil, boîte).
    abonnes: Vec<(usize, IdBoite)>,
    /// Code du refus des prochains dépôts.
    refus: Option<u8>,
    /// Trames rangées et accusées, mais pas encore poussées aux abonnés.
    retenir: bool,
    retenues: Vec<(IdBoite, u64)>,
}

struct App {
    m: Option<Conversations>,
    identite: Vec<u8>,
    disque: BTreeMap<IdBoite, (u64, Vec<u8>)>,
    connexion: Option<u64>,
    en_ligne: bool,
    reveil: Option<u64>,
    recus: Vec<(Vec<u8>, u8)>,
    reponses: BTreeMap<u64, Result<Option<Id>, Erreur>>,
    statuts: Vec<Statut>,
    rangements: usize,
    /// Issues des prochains rangements (ensuite : `Ok`).
    issues: VecDeque<Issue>,
    /// Prochaines remises de message refusées par l'app.
    remises_refusees: u32,
    /// Page tuée au n-ième rangement à venir, avant qu'il soit écrit.
    tuer_au_rangement: Option<usize>,
}

struct Monde {
    t: u64,
    serveur: Serveur,
    apps: Vec<App>,
    file: VecDeque<(usize, Evenement)>,
    demande: u64,
}

fn identite(n: u8) -> IdentiteCompte {
    IdentiteCompte::nouvelle(&CleIdentite::depuis_graine(&[n; 32]), JOUR).unwrap()
}

/// La conversation telle que la garde celui qui l'a créée, une fois acceptée.
fn gardee(c: &Conversation, maj: u64) -> Conv {
    Conv {
        ik_autre: *c.ik_autre(),
        boite: *c.cles().boite(),
        ecriture: *c.cles().ecriture(),
        lecture: c.lecture().unwrap(),
        mls: c.exporter().unwrap(),
        curseur: 0,
        envois: vec![],
        accepte: true,
        qr: false,
        actif: false,
        maj,
        pseudo: "bob".into(),
        profil: false,
        retenus: None,
        recents: vec![],
        expires: vec![],
        refuses: vec![],
        vus: vec![],
        perdue: false,
        cree: T0,
        retour_depuis: None,
    }
}

impl Monde {
    /// A a créé la conversation (gardée, acceptée) ; B l'a acceptée et la rejoint : profil,
    /// puis mise à jour. Les deux sont en ligne.
    fn nouveau() -> (Self, IdBoite) {
        let (a, b) = (identite(1), identite(2));
        let kp = key_package_compte(&b).unwrap();
        let ik = |n: u8| CleIdentite::depuis_graine(&[n; 32]).ik();
        let (ca, w) = creer_conversation(&a, &kp, &ik(2)).unwrap();
        let cb = rejoindre_conversation(&b, &w, &ik(1)).unwrap();
        let boite = *ca.cles().boite();
        let mut v = gardee(&ca, T0).en_json();
        v["c"] = COMPTE.into();
        let app = |id: &IdentiteCompte| App {
            m: None,
            identite: id.exporter().unwrap().to_vec(),
            disque: BTreeMap::new(),
            connexion: None,
            en_ligne: true,
            reveil: None,
            recus: vec![],
            reponses: BTreeMap::new(),
            statuts: vec![],
            rangements: 0,
            issues: VecDeque::new(),
            remises_refusees: 0,
            tuer_au_rangement: None,
        };
        let mut m = Monde {
            t: 0,
            serveur: Serveur::default(),
            apps: vec![app(&a), app(&b)],
            file: VecDeque::new(),
            demande: 0,
        };
        m.apps[A]
            .disque
            .insert(boite, (1, serde_json::to_vec(&v).unwrap()));
        m.ouvrir(A);
        m.ouvrir(B);
        let d = m.ev(B, |demande| Evenement::Rejoindre {
            demande,
            conversation: Box::new(cb),
        });
        assert_eq!(m.apps[B].reponses[&d], Ok(None));
        (m, boite)
    }

    fn cx(&self) -> Cx {
        Cx {
            t: self.t,
            maintenant: T0 + self.t,
            alea: 0,
        }
    }

    /// Page ouverte (ou rechargée) depuis son disque.
    fn ouvrir(&mut self, i: usize) {
        self.fermer_lien(i);
        let a = &mut self.apps[i];
        a.reveil = None;
        a.tuer_au_rangement = None;
        let enregistrements = a.disque.iter().map(|(boite, (version, o))| Enregistrement {
            boite: *boite,
            version: *version,
            octets: Secret::new(o.clone()),
        });
        let o = Ouverture {
            identite: IdentiteCompte::importer(&a.identite).unwrap(),
            pseudo: "moi".into(),
            compte: COMPTE.into(),
            enregistrements: enregistrements.collect(),
        };
        let (m, actions) = Conversations::ouvrir(&self.cx(), o).unwrap();
        self.apps[i].m = Some(m);
        self.agir(i, actions);
        self.vider();
    }

    fn fermer_lien(&mut self, i: usize) {
        self.apps[i].connexion = None;
        self.serveur.abonnes.retain(|(a, _)| *a != i);
    }

    /// Événement de l'app `i`, puis tout ce qui s'ensuit ; rend le numéro de la demande.
    fn ev(&mut self, i: usize, e: impl FnOnce(u64) -> Evenement) -> u64 {
        self.demande += 1;
        self.file.push_back((i, e(self.demande)));
        self.vider();
        self.demande
    }

    fn vider(&mut self) {
        while let Some((i, e)) = self.file.pop_front() {
            let cx = self.cx();
            let Some(m) = self.apps[i].m.as_mut() else {
                continue;
            };
            let actions = m.traiter(&cx, e);
            self.agir(i, actions);
        }
    }

    fn agir(&mut self, i: usize, actions: Vec<Action>) {
        for a in actions {
            if self.apps[i].m.is_none() {
                return;
            }
            match a {
                Action::Connecter { connexion } => {
                    if self.apps[i].en_ligne {
                        self.apps[i].connexion = Some(connexion);
                        self.file.push_back((i, Evenement::Ouverte { connexion }));
                    }
                }
                Action::Fermer { .. } => self.fermer_lien(i),
                Action::Envoyer { connexion, octets } => {
                    if self.apps[i].connexion == Some(connexion) {
                        self.serveur(i, &octets);
                    }
                }
                Action::Reveiller { a } => self.apps[i].reveil = Some(a),
                Action::Ranger {
                    ecriture,
                    boite,
                    octets,
                    version,
                } => {
                    let app = &mut self.apps[i];
                    if let Some(n) = app.tuer_au_rangement.as_mut() {
                        *n -= 1;
                        if *n == 0 {
                            app.m = None;
                            self.fermer_lien(i);
                            return;
                        }
                    }
                    app.rangements += 1;
                    let mut issue = app.issues.pop_front().unwrap_or(Issue::Ok);
                    if issue == Issue::Ok {
                        if app.disque.get(&boite).map_or(0, |d| d.0) == version {
                            app.disque.insert(boite, (version + 1, octets.to_vec()));
                        } else {
                            issue = Issue::Conflit;
                        }
                    }
                    self.file
                        .push_back((i, Evenement::Range { ecriture, issue }));
                }
                Action::Message {
                    remise,
                    donnees,
                    minuteur,
                    ..
                } => {
                    let app = &mut self.apps[i];
                    app.recus.push((donnees.to_vec(), minuteur));
                    let ok = app.remises_refusees == 0;
                    app.remises_refusees = app.remises_refusees.saturating_sub(1);
                    self.file.push_back((i, Evenement::Remis { remise, ok }));
                }
                Action::Reponse { demande, resultat } => {
                    self.apps[i].reponses.insert(demande, resultat);
                }
                Action::Statut(s) => self.apps[i].statuts.push(s),
                Action::Signaler(_) => {}
            }
        }
    }

    fn pousser(&mut self, boite: IdBoite, rang: u64) {
        let trame = &self.serveur.boites[&boite][rang as usize - 1];
        let m = [&[0x81][..], &boite, &rang.to_be_bytes(), trame].concat();
        for (i, b) in self.serveur.abonnes.clone() {
            if let (true, Some(connexion)) = (b == boite, self.apps[i].connexion) {
                self.file.push_back((
                    i,
                    Evenement::Recu {
                        connexion,
                        octets: m.clone(),
                    },
                ));
            }
        }
    }

    /// Le faux serveur : abonnement (rattrapage puis `0x85`), dépôt (accusé, trames poussées à
    /// tous les abonnés), acquittement ignoré.
    fn serveur(&mut self, i: usize, m: &[u8]) {
        let connexion = self.apps[i].connexion.unwrap();
        match m[0] {
            0x01 => {
                for e in m[3..].chunks(56) {
                    let boite: IdBoite = e[..16].try_into().unwrap();
                    let depuis = u64::from_be_bytes(e[48..].try_into().unwrap());
                    self.serveur.abonnes.push((i, boite));
                    let trames = self.serveur.boites.entry(boite).or_default().clone();
                    for (n, t) in trames.iter().enumerate().skip(depuis as usize) {
                        let octets =
                            [&[0x81][..], &boite, &(n as u64 + 1).to_be_bytes(), t].concat();
                        self.file
                            .push_back((i, Evenement::Recu { connexion, octets }));
                    }
                    let octets = [&[0x85][..], &boite].concat();
                    self.file
                        .push_back((i, Evenement::Recu { connexion, octets }));
                }
            }
            0x02 => {
                let id: Id = m[1..17].try_into().unwrap();
                let boite = boite_de(m[17..49].try_into().unwrap());
                let garde: Value = serde_json::from_slice(&self.apps[i].disque[&boite].1).unwrap();
                let gardes = garde["envois"].as_array().unwrap();
                assert!(
                    gardes.iter().any(|e| e["id"] == hex(&id)),
                    "déposé sans être gardé"
                );
                if let Some(code) = self.serveur.refus {
                    let octets = [&[0x83][..], &id, &[code]].concat();
                    return self
                        .file
                        .push_back((i, Evenement::Recu { connexion, octets }));
                }
                assert_eq!(m.len(), 50 + usize::from(m[49]) * TAILLE_TRAME);
                let l = self.serveur.boites.entry(boite).or_default();
                let premier = l.len() as u64 + 1;
                l.extend(m[50..].chunks(TAILLE_TRAME).map(<[u8]>::to_vec));
                let dernier = l.len() as u64;
                let octets = [&[0x82][..], &id, &premier.to_be_bytes()].concat();
                self.file
                    .push_back((i, Evenement::Recu { connexion, octets }));
                for rang in premier..=dernier {
                    if self.serveur.retenir {
                        self.serveur.retenues.push((boite, rang));
                    } else {
                        self.pousser(boite, rang);
                    }
                }
            }
            _ => {}
        }
    }

    fn liberer(&mut self) {
        self.serveur.retenir = false;
        for (boite, rang) in std::mem::take(&mut self.serveur.retenues) {
            self.pousser(boite, rang);
        }
        self.vider();
    }

    /// Avance l'horloge de `ms`, en sonnant chaque réveil demandé à son heure.
    fn avancer(&mut self, ms: u64) {
        let fin = self.t + ms;
        loop {
            let du = |a: &App| a.reveil.filter(|r| *r <= fin && a.m.is_some());
            let Some((i, a)) = (0..self.apps.len())
                .filter_map(|i| du(&self.apps[i]).map(|a| (i, a)))
                .min_by_key(|x| x.1)
            else {
                break;
            };
            self.t = a.max(self.t);
            self.apps[i].reveil = None;
            self.file.push_back((i, Evenement::Heure));
            self.vider();
        }
        self.t = fin;
    }

    fn hors_ligne(&mut self, i: usize) {
        self.apps[i].en_ligne = false;
        if let Some(connexion) = self.apps[i].connexion {
            self.fermer_lien(i);
            self.ev(i, |_| Evenement::Fermee {
                connexion,
                code: 1006,
            });
        }
    }

    fn en_ligne(&mut self, i: usize) {
        self.apps[i].en_ligne = true;
        self.ev(i, |_| Evenement::ReseauRevenu);
        self.avancer(60_000);
    }

    fn ecrire(&mut self, i: usize, texte: &str, minuteur: u8) -> Result<Option<Id>, Erreur> {
        let ik = CleIdentite::depuis_graine(&[if i == A { 2 } else { 1 }; 32]).ik();
        let donnees = Secret::new(texte.as_bytes().to_vec());
        let d = self.ev(i, |demande| Evenement::Ecrire {
            demande,
            ik,
            donnees,
            minuteur,
        });
        self.apps[i].reponses[&d]
    }

    fn envoi(&mut self, i: usize, texte: &str, minuteur: u8) -> Id {
        self.ecrire(i, texte, minuteur).unwrap().unwrap()
    }

    fn disque(&self, i: usize, boite: &IdBoite) -> Value {
        serde_json::from_slice(&self.apps[i].disque[boite].1).unwrap()
    }

    fn epoque(&self, i: usize, boite: &IdBoite) -> u64 {
        let c = Conv::de_json(&self.disque(i, boite)).unwrap();
        Conversation::importer(&c.mls).unwrap().epoque()
    }

    fn textes(&self, i: usize) -> Vec<String> {
        let l = self.apps[i].recus.iter();
        l.map(|(d, _)| String::from_utf8(d.clone()).unwrap())
            .collect()
    }

    fn remise(&self, i: usize, id: &Id) -> Remise {
        self.apps[i].m.as_ref().unwrap().remise(id, T0 + self.t)
    }

    fn trames(&self, boite: &IdBoite) -> usize {
        self.serveur.boites[boite].len()
    }
}

#[test]
fn mise_a_jour_apres_acceptation() {
    let (m, boite) = Monde::nouveau();
    assert_eq!((m.epoque(A, &boite), m.epoque(B, &boite)), (2, 2));
    let b = m.disque(B, &boite);
    assert_eq!(
        (&b["profil"], &b["envois"], &b["accepte"]),
        (&false.into(), &Value::Array(vec![]), &true.into())
    );
    // Le profil n'est pas un message : rien n'est rendu à A, son identifiant est retenu.
    assert!(m.apps[A].recus.is_empty());
    assert_eq!(m.disque(A, &boite)["vus"].as_array().unwrap().len(), 1);
    assert_eq!(m.disque(A, &boite)["curseur"], m.trames(&boite) as u64);
}

#[test]
fn minuteur_2_et_6_refuses_a_l_envoi() {
    let (mut m, boite) = Monde::nouveau();
    let (rangements, trames) = (m.apps[A].rangements, m.trames(&boite));
    for minuteur in [0, 2, 6, 7] {
        assert_eq!(m.ecrire(A, "non", minuteur), Err(Erreur::MinuteurRefuse));
    }
    assert_eq!(
        (m.apps[A].rangements, m.trames(&boite)),
        (rangements, trames)
    );
    for minuteur in [1, 3, 4, 5] {
        m.envoi(A, "oui", minuteur);
    }
    let minuteurs: Vec<u8> = m.apps[B].recus.iter().map(|r| r.1).collect();
    assert_eq!(minuteurs, [1, 3, 4, 5]);
}

#[test]
fn message_pendant_commit_lu() {
    let (mut m, boite) = Monde::nouveau();
    m.serveur.retenir = true;
    m.envoi(B, "avant", 3);
    m.avancer(HEURE);
    // Le Commit de B est déposé, son écho pas encore revenu : B écrit quand même.
    assert_eq!(m.epoque(B, &boite), 2);
    assert_eq!(m.disque(B, &boite)["actif"], false);
    m.envoi(B, "pendant", 3);
    m.liberer();
    m.avancer(60_000);
    assert_eq!(m.textes(A), ["avant", "pendant"]);
    assert_eq!(m.epoque(A, &boite), m.epoque(B, &boite));
}

#[test]
fn mise_a_jour_horaire_seulement_si_actif() {
    let (mut m, boite) = Monde::nouveau();
    // A a reçu le profil (un message) depuis son dernier Commit : le sien, dans l'heure.
    m.avancer(HEURE + 60_000);
    assert_eq!((m.epoque(A, &boite), m.epoque(B, &boite)), (3, 3));
    let trames = m.trames(&boite);
    m.avancer(3 * HEURE);
    assert_eq!((m.trames(&boite), m.epoque(A, &boite)), (trames, 3));
    m.envoi(B, "actif", 3);
    m.avancer(HEURE + 60_000);
    // Les deux sont actifs : deux Commits.
    assert_eq!((m.epoque(A, &boite), m.epoque(B, &boite)), (5, 5));
    let trames = m.trames(&boite);
    m.avancer(3 * HEURE);
    assert_eq!(m.trames(&boite), trames);
}

#[test]
fn mise_a_jour_refaite_si_perdue() {
    let (mut m, boite) = Monde::nouveau();
    m.envoi(A, "un", 3);
    m.serveur.retenir = true;
    // Deux Commits de la même époque : celui déposé le premier passe, l'autre est refait.
    m.avancer(HEURE);
    assert_eq!((m.epoque(A, &boite), m.epoque(B, &boite)), (2, 2));
    m.liberer();
    assert_eq!((m.epoque(A, &boite), m.epoque(B, &boite)), (4, 4));
    assert_eq!(m.disque(A, &boite)["envois"], Value::Array(vec![]));
    assert_eq!(m.disque(B, &boite)["envois"], Value::Array(vec![]));
    m.envoi(B, "deux", 3);
    assert_eq!(m.textes(A), ["deux"]);
}

#[test]
fn rechiffre_apres_deux_commits() {
    let (mut m, boite) = Monde::nouveau();
    m.hors_ligne(A);
    let id = m.envoi(A, "en attente", 4);
    assert_eq!(m.remise(A, &id), Remise::Envoi);
    for texte in ["b1", "b2"] {
        m.envoi(B, texte, 4);
        m.avancer(HEURE);
    }
    assert_eq!(m.epoque(B, &boite), 4);
    m.en_ligne(A);
    assert_eq!(m.textes(B), ["en attente"]);
    assert_eq!(m.textes(A), ["b1", "b2"]);
    assert_eq!(m.remise(A, &id), Remise::Depose);
    assert_eq!(m.disque(A, &boite)["expires"], Value::Array(vec![]));
}

#[test]
fn contacts_apres_rechargement_continuent() {
    let (mut m, boite) = Monde::nouveau();
    m.envoi(A, "avant", 3);
    let trames = m.trames(&boite);
    m.ouvrir(A);
    m.ouvrir(B);
    assert_eq!(m.trames(&boite), trames);
    m.envoi(A, "de a", 3);
    m.envoi(B, "de b", 3);
    assert_eq!(
        (m.textes(B), m.textes(A)),
        (
            vec!["avant".to_owned(), "de a".into()],
            vec!["de b".to_owned()]
        )
    );
}

#[test]
fn coupure_avant_ecriture() {
    let (mut m, boite) = Monde::nouveau();
    m.avancer(HEURE + 60_000);
    m.envoi(B, "actif", 3);
    let trames = m.trames(&boite);
    // Page de B tuée après la mise à jour, avant que l'état soit rangé : le Commit n'est pas parti.
    m.apps[B].tuer_au_rangement = Some(1);
    m.avancer(60_000);
    assert!(m.apps[B].m.is_none());
    assert_eq!((m.trames(&boite), m.epoque(B, &boite)), (trames, 3));
    m.ouvrir(B);
    m.avancer(60_000);
    assert_eq!((m.epoque(A, &boite), m.epoque(B, &boite)), (4, 4));
    m.envoi(B, "apres", 3);
    assert_eq!(m.textes(A), ["actif", "apres"]);
}

#[test]
fn coupure_apres_accuse_avant_fusion() {
    let (mut m, boite) = Monde::nouveau();
    m.avancer(HEURE + 60_000);
    m.envoi(B, "actif", 3);
    m.serveur.retenir = true;
    m.avancer(60_000);
    // Commit accusé (retiré de la boîte d'envoi), page tuée avant son écho.
    assert_eq!(m.disque(B, &boite)["envois"], Value::Array(vec![]));
    assert_eq!(m.epoque(B, &boite), 3);
    m.apps[B].m = None;
    m.fermer_lien(B);
    m.liberer();
    m.ouvrir(B);
    assert_eq!((m.epoque(A, &boite), m.epoque(B, &boite)), (4, 4));
    m.envoi(A, "apres", 3);
    assert_eq!(m.textes(B), ["apres"]);
}

#[test]
fn coupure_avant_profil() {
    let (a, b) = (identite(1), identite(2));
    let ik = |n: u8| CleIdentite::depuis_graine(&[n; 32]).ik();
    let (ca, w) = creer_conversation(&a, &key_package_compte(&b).unwrap(), &ik(2)).unwrap();
    let cb = rejoindre_conversation(&b, &w, &ik(1)).unwrap();
    let boite = *ca.cles().boite();
    let (mut m, _) = Monde::nouveau();
    // Un autre B, neuf, sur le même monde : acceptation rangée, page tuée avant le profil.
    m.apps[B].disque.clear();
    m.apps[B].identite = b.exporter().unwrap().to_vec();
    m.ouvrir(B);
    m.apps[B].tuer_au_rangement = Some(2);
    m.ev(B, |demande| Evenement::Rejoindre {
        demande,
        conversation: Box::new(cb),
    });
    assert!(m.apps[B].m.is_none());
    assert_eq!(m.disque(B, &boite)["profil"], true);
    assert!(m.serveur.boites.get(&boite).is_none_or(Vec::is_empty));
    m.ouvrir(B);
    assert_eq!(m.disque(B, &boite)["profil"], false);
    assert_eq!(m.epoque(B, &boite), 2);
    assert!(m.trames(&boite) >= 2);
}

#[test]
fn trame_hostile_n_avance_que_le_curseur() {
    let (mut m, boite) = Monde::nouveau();
    let hostile: Vec<u8> = (0..TAILLE_TRAME).map(|i| (i * 31 + 7) as u8).collect();
    m.serveur.boites.get_mut(&boite).unwrap().push(hostile);
    let rang = m.trames(&boite) as u64;
    m.pousser(boite, rang);
    m.vider();
    for i in [A, B] {
        assert_eq!(
            (m.disque(i, &boite)["curseur"].as_u64(), m.epoque(i, &boite)),
            (Some(rang), 2)
        );
    }
    m.envoi(A, "ensuite", 3);
    assert_eq!(m.textes(B), ["ensuite"]);
}

#[test]
fn remise_refusee_finale() {
    let (mut m, boite) = Monde::nouveau();
    m.serveur.refus = Some(3);
    let id = m.envoi(A, "refuse", 3);
    assert_eq!(m.remise(A, &id), Remise::RefuseTrame);
    let d = m.disque(A, &boite);
    assert_eq!(
        (&d["envois"], &d["recents"]),
        (&Value::Array(vec![]), &Value::Array(vec![]))
    );
    m.ouvrir(A);
    assert_eq!(m.remise(A, &id), Remise::RefuseTrame);
    m.serveur.refus = None;
    m.envoi(A, "suivant", 3);
    assert_eq!(m.textes(B), ["suivant"]);
}

#[test]
fn budget_atteint_reste_pas_encore_remis() {
    let (mut m, boite) = Monde::nouveau();
    m.serveur.refus = Some(2);
    let id = m.envoi(A, "plus tard", 4);
    assert_eq!(m.remise(A, &id), Remise::Envoi);
    m.avancer(10_000);
    assert_eq!(m.remise(A, &id), Remise::PasEncoreRemis);
    assert_eq!(m.disque(A, &boite)["envois"].as_array().unwrap().len(), 1);
    m.serveur.refus = None;
    m.avancer(60_000);
    assert_eq!(
        (m.remise(A, &id), m.textes(B)),
        (Remise::Depose, vec!["plus tard".to_owned()])
    );
}

#[test]
fn boite_suspendue() {
    let (mut m, boite) = Monde::nouveau();
    m.apps[B].remises_refusees = 3;
    m.envoi(A, "bloque", 4);
    m.avancer(10_000);
    assert_eq!(m.apps[B].recus.len(), 3);
    let curseur = m.disque(B, &boite)["curseur"].clone();
    m.avancer(600_000);
    assert_eq!(
        (m.apps[B].recus.len(), &m.disque(B, &boite)["curseur"]),
        (3, &curseur)
    );
    let id = m.envoi(B, "garde", 4);
    assert_eq!(m.remise(B, &id), Remise::BoiteSuspendue);
    // Rien de perdu au rechargement : le message est relu, l'envoi gardé part.
    m.ouvrir(B);
    assert_eq!(
        (m.textes(B).last().map(String::as_str), m.textes(A)),
        (Some("bloque"), vec!["garde".to_owned()])
    );
}

#[test]
fn recu_avant_le_curseur() {
    let (mut m, boite) = Monde::nouveau();
    let curseur = m.disque(B, &boite)["curseur"].as_u64().unwrap();
    m.apps[B].remises_refusees = 1;
    m.envoi(A, "deux fois", 3);
    // Remise refusée : rien de rangé, la trame est relue et remise de nouveau.
    assert_eq!(
        (
            m.apps[B].recus.len(),
            m.disque(B, &boite)["curseur"].as_u64()
        ),
        (1, Some(curseur))
    );
    m.avancer(2000);
    assert_eq!(m.textes(B), ["deux fois", "deux fois"]);
    assert_eq!(m.disque(B, &boite)["curseur"].as_u64(), Some(curseur + 1));
}

#[test]
fn deconnexion_ferme_la_messagerie() {
    let (mut m, _) = Monde::nouveau();
    let rangements = m.apps[A].rangements;
    m.ev(A, |_| Evenement::Fermer);
    assert_eq!(m.apps[A].statuts, [Statut::Fermee]);
    assert!(m.apps[A].connexion.is_none());
    assert_eq!(
        m.ecrire(A, "trop tard", 3),
        Err(Erreur::Arretee(Statut::Fermee))
    );
    m.envoi(B, "dans le vide", 3);
    m.avancer(2 * HEURE);
    assert_eq!(m.apps[A].rangements, rangements);
    assert!(m.apps[A].recus.is_empty());
}

#[test]
fn clair_efface_a_l_echeance_1_h() {
    let (mut m, boite) = Monde::nouveau();
    m.envoi(B, "une heure", 3);
    let recents = |m: &Monde| m.disque(B, &boite)["recents"].as_array().unwrap().len();
    assert_eq!(recents(&m), 1);
    assert!(m.disque(B, &boite)["recents"][0]["clair"].is_string());
    assert_eq!(
        m.disque(B, &boite)["recents"][0]["trames"],
        Value::Array(vec![])
    );
    m.avancer(HEURE - 1);
    assert_eq!(recents(&m), 1);
    m.avancer(1);
    assert_eq!(recents(&m), 0);
    m.ouvrir(B);
    assert_eq!(recents(&m), 0);
}

#[test]
fn des_lu_jamais_dans_recents_et_quitte_la_boite_d_envoi_a_l_accuse() {
    let (mut m, boite) = Monde::nouveau();
    m.hors_ligne(A);
    m.envoi(A, "des lu", 1);
    let d = m.disque(A, &boite);
    assert!(d["envois"][0]["clair"].is_string());
    assert_eq!(d["recents"], Value::Array(vec![]));
    m.en_ligne(A);
    let d = m.disque(A, &boite);
    assert_eq!(
        (&d["envois"], &d["recents"], &d["retenus"]),
        (&Value::Array(vec![]), &Value::Array(vec![]), &Value::Null)
    );
    assert_eq!(m.apps[B].recus, [(b"des lu".to_vec(), 1)]);
}

#[test]
fn envoi_non_remis_perd_son_clair_et_garde_ses_trames() {
    let (mut m, boite) = Monde::nouveau();
    m.hors_ligne(A);
    m.envoi(A, "tardif", 3);
    m.avancer(HEURE - 1);
    assert!(m.disque(A, &boite)["envois"][0]["clair"].is_string());
    m.avancer(1);
    let d = m.disque(A, &boite);
    assert_eq!(
        (
            &d["envois"][0]["clair"],
            d["envois"][0]["trames"].as_array().unwrap().len()
        ),
        (&Value::Null, 1)
    );
    assert_eq!(d["recents"], Value::Array(vec![]));
    m.en_ligne(A);
    assert_eq!(m.textes(B), ["tardif"]);
}

#[test]
fn envoi_sans_clair_a_rechiffrer_rend_expire() {
    let (mut m, boite) = Monde::nouveau();
    m.hors_ligne(A);
    let id = m.envoi(A, "jamais", 3);
    for texte in ["b1", "b2"] {
        m.envoi(B, texte, 4);
        m.avancer(HEURE);
    }
    m.en_ligne(A);
    assert_eq!(m.remise(A, &id), Remise::Expire);
    assert_eq!(m.disque(A, &boite)["envois"], Value::Array(vec![]));
    assert!(m.apps[B].recus.is_empty());
    m.ouvrir(A);
    assert_eq!(m.remise(A, &id), Remise::Expire);
}

#[test]
fn purge_ratee_refaite() {
    let (mut m, boite) = Monde::nouveau();
    m.hors_ligne(A);
    m.avancer(30_000);
    m.envoi(A, "a purger", 3);
    m.avancer(HEURE - 1);
    assert!(m.disque(A, &boite)["envois"][0]["clair"].is_string());
    m.apps[A].issues.push_back(Issue::Echec);
    m.avancer(1);
    assert!(m.disque(A, &boite)["envois"][0]["clair"].is_string());
    m.avancer(999);
    assert!(m.disque(A, &boite)["envois"][0]["clair"].is_string());
    m.avancer(1);
    assert_eq!(m.disque(A, &boite)["envois"][0]["clair"], Value::Null);
    assert!(m.apps[A].statuts.is_empty());
}

#[test]
fn echecs_d_ecriture_espaces() {
    let (mut m, _) = Monde::nouveau();
    m.hors_ligne(A);
    m.apps[A].issues = [
        Issue::Echec,
        Issue::Echec,
        Issue::Ok,
        Issue::Echec,
        Issue::Echec,
    ]
    .into();
    let resultats: Vec<bool> = (0..5).map(|_| m.ecrire(A, "x", 3).is_ok()).collect();
    assert_eq!(resultats, [false, false, true, false, false]);
    assert!(m.apps[A].statuts.is_empty());
    // Trois de suite : arrêt.
    m.apps[A].issues = [Issue::Echec].into();
    assert_eq!(m.ecrire(A, "x", 3), Err(Erreur::Rangement));
    assert_eq!(m.apps[A].statuts, [Statut::Stockage]);
    assert_eq!(m.ecrire(A, "x", 3), Err(Erreur::Arretee(Statut::Stockage)));
}

/// L'état gardé appartient à un autre (`autre_onglet` sur le site) : arrêt.
#[test]
fn conflit_arrete_la_messagerie() {
    let (mut m, boite) = Monde::nouveau();
    m.apps[A].disque.get_mut(&boite).unwrap().0 += 1;
    assert_eq!(m.ecrire(A, "x", 3), Err(Erreur::Rangement));
    assert_eq!(m.apps[A].statuts, [Statut::Conflit]);
    assert!(m.apps[A].connexion.is_none());
}

/// Enregistrement d'un autre compte : rien n'est ouvert.
#[test]
fn autre_compte_refuse_a_l_ouverture() {
    let (m, boite) = Monde::nouveau();
    let o = Ouverture {
        identite: IdentiteCompte::importer(&m.apps[A].identite).unwrap(),
        pseudo: "moi".into(),
        compte: "un-autre".into(),
        enregistrements: vec![Enregistrement {
            boite,
            version: 1,
            octets: Secret::new(m.apps[A].disque[&boite].1.clone()),
        }],
    };
    assert!(matches!(
        Conversations::ouvrir(&m.cx(), o),
        Err(Erreur::AutreCompte)
    ));
}

/// Les récents ne gardent que les messages de l'époque courante.
#[test]
fn recents_de_l_epoque_courante_seulement() {
    let (mut m, boite) = Monde::nouveau();
    m.envoi(B, "epoque 2", 4);
    assert_eq!(m.disque(B, &boite)["recents"].as_array().unwrap().len(), 1);
    // Une heure après son dernier Commit, B se met à jour : le récent de l'époque 2 part,
    // bien avant son échéance (1 jour).
    m.avancer(HEURE);
    assert!(m.epoque(B, &boite) > 2);
    assert_eq!(m.disque(B, &boite)["recents"], Value::Array(vec![]));
}

/// Un message en attente d'une seule époque de retard n'est pas rechiffré : l'autre le lit.
#[test]
fn une_epoque_de_retard_pas_rechiffre() {
    let (mut m, boite) = Monde::nouveau();
    m.hors_ligne(A);
    let id = m.envoi(A, "en attente", 4);
    m.envoi(B, "b1", 4);
    m.avancer(HEURE);
    assert_eq!(m.epoque(B, &boite), 3);
    m.serveur.refus = Some(2);
    m.en_ligne(A);
    let d = m.disque(A, &boite);
    let attente: Vec<&Value> = d["envois"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| e["minuteur"] == 4)
        .collect();
    assert_eq!(attente.len(), 1);
    assert_eq!(
        (&attente[0]["id"], &attente[0]["epoque"]),
        (&hex(&id).into(), &2.into())
    );
    m.serveur.refus = None;
    m.avancer(60_000);
    assert_eq!(m.textes(B), ["en attente"]);
}
