//! Conversations (`src/conversations.rs`) : des appareils qui se parlent à travers un faux serveur de boîtes (mêmes
//! règles que le vrai : lecteurs, rattrapage, trou, point de reprise, dépôt rejoué reconnu). L'aléa de MLS n'est pas
//! reproductible : pas de vecteurs d'octets, mais ce qui est rangé et déposé est vérifié à chaque pas (« gardé avant
//! envoyé » : un dépôt dont l'envoi n'est pas sur le disque fait échouer le test).
use ed25519_dalek::{Signer, SigningKey};
use serde_json::{Value, json};
use shhdrop_messagerie::conversations::{
    ABANDON_DEMANDE, Action, AuCoffre, Coffre, Conversations, Cx, Depot, Enregistrement, Erreur,
    Evenement, Ouverture, Remise, Sortante, Statut,
};
use shhdrop_messagerie::protocole::{Id, IdBoite};
use shhdrop_messagerie::{Blocage, Conv, Ik, Issue, Relais, Secret};
use shhdrop_salon::{
    Age, CleIdentite, Coffre as Scelle, Contenu, Conversation, EnTete4, Enveloppe, EnveloppeConv,
    Genre, IdentiteCompte, Message, MessageConv, Minuteur, Parle, Regle, TAILLE_TRAME, boite_de,
    cles_boite, creer_conversation, decoder, empreinte_lecteur, encoder, encoder_conv, id_groupe,
    key_package_compte, rejoindre_conversation, taille4,
};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use zeroize::Zeroizing;

#[path = "conversations/groupes.rs"]
mod groupes;
#[path = "conversations/hasard.rs"]
mod hasard;
#[path = "conversations/liens.rs"]
mod liens;

const JOUR: u32 = 20_436;
const T0: u64 = 1_800_000_000_000;
const AUJOURD_HUI: u32 = (T0 / 86_400_000) as u32;
const MINUTE: u64 = 60_000;
const HEURE: u64 = 60 * MINUTE;
const RETOUR_MAX: u64 = 7 * 24 * HEURE;
const COMPTE: &str = "empreinte-du-compte";
const A: usize = 0;
const B: usize = 1;
const CREER: u8 = 0x05;
const LISTER: u8 = 0x10;
const PLACE: u8 = 0x11;
const POSER_POINT: u8 = 0x06;
const LIRE_POINT: u8 = 0x07;
const RELAIS: u8 = 0x08;
const FERMER: u8 = 0x09;
const RELAIS_JSON: &str = r#"{"urls":["turn:relais.example:3478"],"username":"1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","credential":"AAAAAAAAAAAAAAAAAAAAAAAAAAA=","ttl_s":60}"#;

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

#[derive(Default, Clone)]
struct Boite {
    trames: BTreeMap<u64, Vec<u8>>,
    rang: u64,
    /// Trames effacées par l'âge jusqu'à ce rang.
    trou: u64,
    /// Jeton de lecture → dernier rang acquitté.
    lecteurs: BTreeMap<[u8; 32], u64>,
    point: Option<(u64, Vec<u8>)>,
    /// Morceaux 1 et suivants de `point`, et ceux d'un point pas encore entier.
    suite: BTreeMap<u8, Vec<u8>>,
    en_cours: (u64, BTreeMap<u8, Vec<u8>>),
    /// `point` posé par un administrateur d'un groupe ; ceux d'un membre ne l'emportent que par leur époque.
    fort: bool,
    /// Place prise → jeton d'accès échangé.
    entres: BTreeMap<[u8; 32], [u8; 32]>,
    /// Dépôt → rang de sa dernière trame.
    depots: BTreeMap<Id, u64>,
    fermee: bool,
    /// Époque de la dernière liste d'un groupe ; ses `lecteurs` sont alors des empreintes de jeton.
    groupe: Option<u64>,
    administrateurs: BTreeSet<[u8; 32]>,
}

impl Boite {
    fn cle(&self, jeton: &[u8; 32]) -> [u8; 32] {
        self.groupe.map_or(*jeton, |_| empreinte_lecteur(jeton))
    }

    fn lit(&self, jeton: &[u8; 32]) -> bool {
        self.lecteurs.contains_key(&self.cle(jeton))
    }

    /// Droit d'écrire, de poser et de lire le point : à deux, sans jeton ; un groupe, avec celui d'un membre.
    fn ouverte_a(&self, membre: Option<[u8; 32]>) -> bool {
        self.groupe.is_some() == membre.is_some() && membre.is_none_or(|j| self.lit(&j))
    }

    fn administre(&self, jeton: &[u8; 32]) -> bool {
        self.administrateurs.contains(&self.cle(jeton))
    }
}

/// Message sous `0x0F`, et le jeton du membre.
fn au_nom(m: &[u8]) -> (Option<[u8; 32]>, &[u8]) {
    match m[0] {
        0x0F => (Some(m[1..33].try_into().unwrap()), &m[33..]),
        _ => (None, m),
    }
}

/// Sort d'une requête `0x05` à `0x07` retenue : réponse différée, connexion coupée (1006),
/// refus « pleine » (2) ou « boîte inconnue » (1).
#[derive(Clone, Copy, PartialEq)]
enum Retenue {
    Attente,
    Echec,
    Pleine,
    Inconnue,
}

#[derive(Default)]
struct Serveur {
    /// Identifiant de la base des boîtes.
    base: [u8; 16],
    boites: BTreeMap<IdBoite, Boite>,
    /// (appareil, boîte, dernier rang remis, jeton de lecture).
    abonnes: Vec<(usize, IdBoite, u64, [u8; 32])>,
    /// Code du refus des prochains dépôts.
    refus: Option<u8>,
    /// Trames rangées et accusées, mais pas encore poussées aux abonnés.
    retenir: bool,
    retenues: Vec<(IdBoite, u64)>,
    /// Dépôts perdus en route : ni rangés ni accusés.
    perdre_depots: bool,
    /// Dépôts rangés et remis aux autres, mais ni accusés ni remis à qui dépose.
    perdre_accuses: bool,
    /// Trames lues par tous gardées quand même.
    garder_lues: bool,
    /// Un nouveau membre de groupe lit depuis le dernier rang : il peut manquer un Commit.
    depuis_la_fin: bool,
    /// Boîtes créées contre un jeton.
    creees: usize,
    volatiles: usize,
    /// Dernière trame volatile relayée.
    volatile: Vec<u8>,
    requetes: BTreeMap<u8, Retenue>,
    vues: BTreeMap<u8, usize>,
    en_attente: Vec<(usize, u64, Vec<u8>)>,
    liens: liens::Liens,
}

impl Serveur {
    /// Boîte créée par A à la demande, avec les deux lecteurs et son premier point.
    fn creer(&mut self, c: &Conversation, a: &IdentiteCompte) {
        let x = Boite {
            lecteurs: c.lecteurs().into_iter().map(|l| (l, 0)).collect(),
            point: Some((c.epoque(), c.point(a).unwrap().concat())),
            ..Boite::default()
        };
        self.boites.insert(*c.cles().boite(), x);
    }

    fn effacer_lus(&mut self, boite: &IdBoite) {
        let Some(x) = self.boites.get_mut(boite).filter(|_| !self.garder_lues) else {
            return;
        };
        if let Some(min) = x.lecteurs.values().min().copied() {
            x.trames.retain(|r, _| *r > min);
        }
    }

    /// Plus d'abonnement pour qui n'est plus lecteur.
    fn ecarter(&mut self, boite: &IdBoite) {
        let x = &self.boites[boite];
        self.abonnes.retain(|a| a.1 != *boite || x.lit(&a.3));
    }

    /// Réponse à une requête `0x05` à `0x07` : `0x87` (données) ou `0x83` (code).
    fn repondre(&mut self, m: &[u8]) -> Vec<u8> {
        let (membre, m) = au_nom(m);
        let id = &m[1..17];
        let res = |d: &[u8]| [&[0x87][..], id, d].concat();
        let refus = |code: u8| [&[0x83][..], id, &[code]].concat();
        let boite = boite_de(m[17..49].try_into().unwrap());
        // Boîte neuve : contre un jeton `demande`.
        if m[0] == CREER && !self.boites.contains_key(&boite) {
            if m.len() == 52 + usize::from(m[49]) * 32 {
                return refus(5);
            }
            self.creees += 1;
            self.boites.insert(boite, Boite::default());
        }
        if m[0] == LISTER && !self.boites.contains_key(&boite) {
            if m.len() == 60 + usize::from(m[57]) * 33 {
                return refus(5);
            }
            self.creees += 1;
            let lui = empreinte_lecteur(&membre.unwrap());
            let x = Boite {
                groupe: Some(0),
                lecteurs: [(lui, 0)].into(),
                administrateurs: [lui].into(),
                ..Boite::default()
            };
            self.boites.insert(boite, x);
        }
        let ouverte = |x: &&mut Boite| x.ouverte_a(membre);
        let Some(x) = self.boites.get_mut(&boite).filter(ouverte) else {
            return refus(1);
        };
        if x.fermee {
            return refus(9);
        }
        match m[0] {
            LISTER => {
                let epoque = u64::from_be_bytes(m[49..57].try_into().unwrap());
                if !x.administre(&membre.unwrap()) {
                    return refus(1);
                }
                if x.groupe.is_some_and(|e| epoque < e) {
                    return refus(6);
                }
                x.groupe = Some(epoque);
                let avant_eux = std::mem::take(&mut x.administrateurs);
                let l = m[58..].as_chunks::<33>().0;
                let l = &l[..usize::from(m[57])];
                let avant = std::mem::take(&mut x.lecteurs);
                let rang = match self.depuis_la_fin {
                    true => x.rang,
                    false => avant[&empreinte_lecteur(&membre.unwrap())].max(x.trou),
                };
                for e in l {
                    let j: [u8; 32] = e[..32].try_into().unwrap();
                    let place = x.entres.iter().find(|(_, acces)| **acces == j);
                    let j = place.map_or(j, |(l, _)| *l);
                    let curseur = avant.get(&j).copied().unwrap_or(rang);
                    x.lecteurs.insert(j, curseur);
                    if e[32] == 1 {
                        x.administrateurs.insert(j);
                    }
                }
                x.entres.retain(|l, _| x.lecteurs.contains_key(l));
                x.fort &= avant_eux.is_subset(&x.administrateurs);
                self.effacer_lus(&boite);
                self.ecarter(&boite);
                res(&boite)
            }
            PLACE => {
                let avant = empreinte_lecteur(&membre.unwrap());
                let l: [u8; 32] = m[49..81].try_into().unwrap();
                let curseur = x.lecteurs.remove(&avant).unwrap_or(x.rang);
                x.lecteurs.entry(l).or_insert(curseur);
                x.entres.insert(l, avant);
                self.liens.demandes.remove(&avant);
                if x.administrateurs.remove(&avant) {
                    x.administrateurs.insert(l);
                }
                self.ecarter(&boite);
                res(&boite)
            }
            CREER => {
                let n = usize::from(m[49]);
                let l: Vec<[u8; 32]> = (0..n)
                    .map(|i| m[50 + i * 32..82 + i * 32].try_into().unwrap())
                    .collect();
                let rang = x.rang;
                x.lecteurs.retain(|j, _| l.contains(j));
                for j in l {
                    x.lecteurs.entry(j).or_insert(rang);
                }
                self.effacer_lus(&boite);
                self.ecarter(&boite);
                res(&boite)
            }
            POSER_POINT => {
                let p = &m[49..];
                let epoque = u64::from_be_bytes(p[4..12].try_into().unwrap());
                let chef = membre.is_some_and(|j| x.administre(&j));
                let remplace = chef && !x.fort;
                if x.point.as_ref().is_some_and(|(e, _)| epoque <= *e) && !remplace {
                    return refus(6);
                }
                if &p[..4] == b"SHP2" {
                    if x.en_cours.0 != epoque {
                        x.en_cours = (epoque, BTreeMap::new());
                    }
                    x.en_cours.1.insert(p[12], p.to_vec());
                    if x.en_cours.1.len() < usize::from(p[13]) {
                        return res(&[]);
                    }
                    x.suite = std::mem::take(&mut x.en_cours.1);
                    x.point = Some((epoque, x.suite.remove(&0).unwrap()));
                    x.fort = chef;
                    return res(&[]);
                }
                x.suite.clear();
                x.point = Some((epoque, p.to_vec()));
                x.fort = chef;
                res(&[])
            }
            _ if m.len() == 50 => match x.suite.get(&m[49]) {
                Some(p) => res(p),
                None => refus(7),
            },
            _ => match &x.point {
                Some((_, p)) => res(p),
                None => refus(7),
            },
        }
    }
}

impl App {
    fn lecture(&self, boite: &IdBoite) -> [u8; 32] {
        let v: Value = serde_json::from_slice(&self.disque[boite].1).unwrap();
        Conv::de_json(&v).unwrap().lecture
    }
}

struct App {
    m: Option<Conversations>,
    graine: u8,
    identite: Vec<u8>,
    ik_autre: Ik,
    /// Conversations du coffre privé : `IK`, `S_conv`, contact.
    coffre: Vec<(Ik, [u8; 32], bool)>,
    /// Contacts écrits au coffre par la messagerie : `IK`, pseudo, vérifié.
    contacts: Vec<(Ik, String, bool)>,
    /// De chaque contact écrit, dans l'ordre.
    mois: Vec<Option<u32>>,
    /// Prochaines écritures du coffre ratées.
    coffre_rate: u32,
    jetons: usize,
    /// Issues des prochains dépôts de demande (ensuite : `Ok`).
    depots: VecDeque<Depot>,
    demandes_deposees: usize,
    disque: BTreeMap<IdBoite, (u64, Vec<u8>)>,
    /// Tout ce qui a été rangé, dans l'ordre.
    ecrits: Vec<Vec<u8>>,
    connexion: Option<u64>,
    connexions: usize,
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
    revenus: u32,
    rentres: u32,
    manques: u32,
    /// Page tuée au n-ième rangement à venir, avant qu'il soit écrit.
    tuer_au_rangement: Option<usize>,
    p4: Part4,
}

#[derive(Default)]
struct Part4 {
    /// `blocages` de l'enregistrement de l'appareil.
    blocages: Vec<Blocage>,
    /// Prochaines écritures de `blocages` ratées.
    blocages_rates: u32,
    /// Mentions « Tu as été bloqué » gardées au coffre.
    mentions: Vec<Ik>,
    /// « Conversation terminée » dites par le moteur.
    terminees: Vec<Ik>,
    /// Bloqués du coffre.
    bloques: Vec<Ik>,
    appels: Vec<(Ik, Message)>,
    /// Dont sonneries trop vieilles.
    tardifs: usize,
    relais: BTreeMap<u64, Result<Relais, Erreur>>,
    /// Conversation et auteur de chaque message reçu.
    auteurs: Vec<(Ik, Option<Ik>)>,
    /// Où mènent les liens de groupe ouverts.
    accueils: BTreeMap<u64, Result<(Ik, String), Erreur>>,
    /// Liens de groupe créés.
    liens: BTreeMap<u64, Result<Zeroizing<[u8; 16]>, Erreur>>,
}

struct Monde {
    t: u64,
    serveur: Serveur,
    apps: Vec<App>,
    file: VecDeque<(usize, Evenement)>,
    demande: u64,
    /// La réserve de jetons est vide.
    sans_jeton: bool,
    /// Les événements attendent dans `file` : l'essai choisit qui avance.
    melange: bool,
}

fn identite(n: u8) -> IdentiteCompte {
    IdentiteCompte::nouvelle(&CleIdentite::depuis_graine(&[n; 32]), JOUR).unwrap()
}

fn ik(n: u8) -> Ik {
    CleIdentite::depuis_graine(&[n; 32]).ik()
}

/// Clé du serveur d'annuaire.
fn annuaire() -> SigningKey {
    SigningKey::from_bytes(&[7; 32])
}

/// La conversation telle que la garde celui qui l'a créée, une fois acceptée.
fn gardee(c: &Conversation, maj: u64) -> Conv {
    Conv {
        jetable: false,
        hors: false,
        ik_autre: *c.ik_autre(),
        boite: *c.cles().boite(),
        ecriture: *c.cles().ecriture(),
        lecture: c.lecture().unwrap(),
        mls: c.exporter().unwrap(),
        curseur: 0,
        envois: vec![],
        accepte: true,
        demandee: false,
        quittee: false,
        quittee_par_lui: false,
        vignette: None,
        qr: false,
        actif: false,
        maj,
        pseudo: "bob".into(),
        annuaire: None,
        entree: None,
        profil: false,
        retenus: None,
        recents: vec![],
        expires: vec![],
        refaits: vec![],
        refuses: vec![],
        vus: vec![],
        perdue: false,
        cree: T0,
        retour_depuis: None,
        point_du: false,
        pas_deposee: false,
        base: None,
        groupe: None,
    }
}

/// Enveloppe du salon d'un message « texte ».
fn enveloppe(texte: &str) -> Vec<u8> {
    let e = Enveloppe {
        id: [7; 16],
        heure_ms: T0,
        regle: Regle::Desactive,
        message: Message::Texte { x: texte.into() },
    };
    encoder(&e).unwrap().to_vec()
}

impl Monde {
    /// A et B, sans rien, pas encore ouverts ; la conversation de A pour sa demande, celle de B
    /// (Welcome ouvert).
    fn vide() -> (Self, Conversation, Conversation) {
        let (a, b) = (identite(1), identite(2));
        let kp = key_package_compte(&b).unwrap();
        let (ca, w) = creer_conversation(&a, &kp, &ik(2)).unwrap();
        let cb = rejoindre_conversation(&b, &w, &ik(1)).unwrap();
        let app = |id: &IdentiteCompte, autre: u8| App {
            m: None,
            graine: 3 - autre,
            identite: id.exporter().unwrap().to_vec(),
            ik_autre: ik(autre),
            coffre: vec![],
            contacts: vec![],
            mois: vec![],
            coffre_rate: 0,
            jetons: 0,
            depots: VecDeque::new(),
            demandes_deposees: 0,
            disque: BTreeMap::new(),
            ecrits: vec![],
            connexion: None,
            connexions: 0,
            en_ligne: true,
            reveil: None,
            recus: vec![],
            reponses: BTreeMap::new(),
            statuts: vec![],
            rangements: 0,
            issues: VecDeque::new(),
            remises_refusees: 0,
            revenus: 0,
            rentres: 0,
            manques: 0,
            tuer_au_rangement: None,
            p4: Part4::default(),
        };
        let m = Monde {
            t: 0,
            serveur: Serveur::default(),
            apps: vec![app(&a, 2), app(&b, 1)],
            file: VecDeque::new(),
            demande: 0,
            sans_jeton: false,
            melange: false,
        };
        (m, ca, cb)
    }

    /// A a créé la conversation (gardée, acceptée, boîte créée, point posé) ; B l'a acceptée
    /// (`S_conv` à son coffre) mais ne l'a pas encore rejointe. Les deux sont en ligne.
    fn lies() -> (Self, IdBoite, Conversation) {
        let (mut m, ca, cb) = Self::vide();
        let boite = *ca.cles().boite();
        let mut v = gardee(&ca, T0).en_json();
        v["c"] = COMPTE.into();
        let a = IdentiteCompte::importer(&m.apps[A].identite).unwrap();
        m.serveur.creer(&ca, &a);
        m.apps[A]
            .disque
            .insert(boite, (1, serde_json::to_vec(&v).unwrap()));
        m.apps[A].coffre.push((ik(2), *ca.s_conv(), true));
        m.ouvrir(A);
        m.ouvrir(B);
        m.apps[B].coffre.push((ik(1), *cb.s_conv(), true));
        (m, boite, cb)
    }

    /// A et B ouverts, sans rien ; A fait sa demande (`Evenement::Creer`), B a ouvert le Welcome.
    fn demande(qr: bool, pseudo: &str) -> (Self, IdBoite, Conversation) {
        let (mut m, ca, cb) = Self::vide();
        let boite = *ca.cles().boite();
        m.ouvrir(A);
        m.ouvrir(B);
        let d = m.creer(ca, qr, pseudo);
        assert_eq!(m.apps[A].reponses[&d], Ok(None));
        (m, boite, cb)
    }

    fn creer(&mut self, ca: Conversation, qr: bool, pseudo: &str) -> u64 {
        let pseudo = pseudo.to_owned();
        self.ev(A, |demande| Evenement::Creer {
            demande,
            jetable: false,
            hors: false,
            conversation: Box::new(ca),
            qr,
            pseudo,
            annuaire: Some(*annuaire().verifying_key().as_bytes()),
        })
    }

    /// B accepte : contact et `S_conv` à son coffre, puis il rejoint la conversation.
    fn accepter(&mut self, cb: Conversation) {
        self.apps[B].coffre.push((ik(1), *cb.s_conv(), true));
        self.rejoindre(cb);
    }

    /// B a rejoint la conversation : profil, puis mise à jour.
    fn nouveau() -> (Self, IdBoite) {
        let (mut m, boite, cb) = Self::lies();
        m.rejoindre(cb);
        (m, boite)
    }

    fn rejoindre(&mut self, cb: Conversation) {
        let d = self.ev(B, |demande| Evenement::Rejoindre {
            demande,
            conversation: Box::new(cb),
            entree: None,
        });
        assert_eq!(self.apps[B].reponses[&d], Ok(None));
    }

    /// A et B liés, B avec un message jamais remis ; pages fermées, boîte purgée et sans point.
    fn sans_point() -> (Self, IdBoite, Id) {
        let (mut m, boite) = Self::nouveau();
        m.serveur.perdre_depots = true;
        let id = m.envoi(B, "jamais remis", 5);
        m.tuer(B);
        m.serveur.perdre_depots = false;
        m.envoi(A, "effacé par l'âge", 5);
        assert_eq!(m.disque(A, &boite)["envois"], Value::Array(vec![]));
        m.tuer(A);
        m.purger(&boite);
        m.serveur.boites.get_mut(&boite).unwrap().point = None;
        (m, boite, id)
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
        let coffre = a.coffre.iter().map(|(ik, s, contact)| AuCoffre {
            ik: *ik,
            s_conv: Zeroizing::new(*s),
            contact: *contact,
        });
        let o = Ouverture {
            identite: IdentiteCompte::importer(&a.identite).unwrap(),
            cle: Some(CleIdentite::depuis_graine(&[a.graine; 32])),
            age: None,
            pseudo: "moi".into(),
            compte: COMPTE.into(),
            enregistrements: enregistrements.collect(),
            coffre: coffre.collect(),
            canaux: Vec::new(),
            blocages: a.p4.blocages.clone(),
        };
        let (m, actions) = Conversations::ouvrir(&self.cx(), o).unwrap();
        self.apps[i].m = Some(m);
        self.agir(i, actions);
        self.vider();
    }

    /// Page fermée (appareil perdu ou onglet tué).
    fn tuer(&mut self, i: usize) {
        self.apps[i].m = None;
        self.fermer_lien(i);
    }

    /// Nouvel appareil : même identité, coffre gardé, aucun état.
    fn rouvrir(&mut self, i: usize) {
        self.apps[i].disque.clear();
        self.ouvrir(i);
    }

    /// Second appareil du compte de `i`, ouvert sans état ; rend son numéro.
    fn second(&mut self, i: usize) -> usize {
        let n = self.ajouter_app(i);
        self.ouvrir(n);
        n
    }

    fn ajouter_app(&mut self, i: usize) -> usize {
        let a = &self.apps[i];
        let neuf = App {
            m: None,
            graine: a.graine,
            identite: a.identite.clone(),
            ik_autre: a.ik_autre,
            coffre: a.coffre.clone(),
            contacts: vec![],
            mois: vec![],
            coffre_rate: 0,
            jetons: 0,
            depots: VecDeque::new(),
            demandes_deposees: 0,
            disque: BTreeMap::new(),
            ecrits: vec![],
            connexion: None,
            connexions: 0,
            en_ligne: true,
            reveil: None,
            recus: vec![],
            reponses: BTreeMap::new(),
            statuts: vec![],
            rangements: 0,
            issues: VecDeque::new(),
            remises_refusees: 0,
            revenus: 0,
            rentres: 0,
            manques: 0,
            tuer_au_rangement: None,
            p4: Part4::default(),
        };
        self.apps.push(neuf);
        self.apps.len() - 1
    }

    /// État gardé de `i` rendu illisible.
    fn corrompre(&mut self, i: usize) {
        for (_, o) in self.apps[i].disque.values_mut() {
            o[0] ^= 1;
        }
    }

    fn fermer_lien(&mut self, i: usize) {
        self.apps[i].connexion = None;
        self.serveur.abonnes.retain(|a| a.0 != i);
    }

    /// Connexion de `i` coupée par le serveur.
    fn couper(&mut self, i: usize, code: u16) {
        if let Some(connexion) = self.apps[i].connexion {
            self.fermer_lien(i);
            self.file
                .push_back((i, Evenement::Fermee { connexion, code }));
        }
    }

    /// Événement de l'app `i`, puis tout ce qui s'ensuit ; rend le numéro de la demande.
    fn ev(&mut self, i: usize, e: impl FnOnce(u64) -> Evenement) -> u64 {
        self.demande += 1;
        self.file.push_back((i, e(self.demande)));
        self.vider();
        self.demande
    }

    fn vider(&mut self) {
        while !self.melange
            && let Some((i, e)) = self.file.pop_front()
        {
            self.traiter(i, e);
        }
    }

    fn traiter(&mut self, i: usize, e: Evenement) {
        let cx = self.cx();
        let Some(m) = self.apps[i].m.as_mut() else {
            return;
        };
        let actions = m.traiter(&cx, e);
        self.agir(i, actions);
    }

    fn agir(&mut self, i: usize, actions: Vec<Action>) {
        for a in actions {
            if self.apps[i].m.is_none() {
                return;
            }
            match a {
                Action::AccueilCanal { demande, resultat } => {
                    self.apps[i].p4.accueils.insert(demande, resultat);
                }
                Action::LienGroupe { demande, resultat } => {
                    self.apps[i].p4.liens.insert(demande, resultat);
                }
                Action::Connecter { connexion } => {
                    self.apps[i].connexions += 1;
                    if self.apps[i].en_ligne {
                        self.apps[i].connexion = Some(connexion);
                        self.file.push_back((i, Evenement::Ouverte { connexion }));
                        self.envoyer_a(i, [&[0x89][..], &self.serveur.base].concat());
                    }
                }
                Action::Fermer { .. } => self.fermer_lien(i),
                Action::Envoyer { connexion, octets } => {
                    if self.apps[i].connexion == Some(connexion) {
                        self.recu_du(i, &octets);
                    }
                }
                Action::Reveiller { a } => self.apps[i].reveil = Some(a),
                Action::Ranger {
                    ecriture,
                    boite,
                    octets,
                    version,
                    ..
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
                            app.ecrits.push(octets.to_vec());
                        } else {
                            issue = Issue::Conflit;
                        }
                    }
                    self.file
                        .push_back((i, Evenement::Range { ecriture, issue }));
                }
                Action::Message {
                    remise,
                    ik,
                    auteur,
                    donnees,
                    minuteur,
                    ..
                } => {
                    let app = &mut self.apps[i];
                    app.p4.auteurs.push((ik, auteur));
                    app.recus.push((donnees.to_vec(), minuteur));
                    let ok = app.remises_refusees == 0;
                    app.remises_refusees = app.remises_refusees.saturating_sub(1);
                    self.file.push_back((i, Evenement::Remis { remise, ok }));
                }
                Action::Revenu { remise, .. } => {
                    let app = &mut self.apps[i];
                    app.revenus += 1;
                    let ok = app.remises_refusees == 0;
                    app.remises_refusees = app.remises_refusees.saturating_sub(1);
                    self.file.push_back((i, Evenement::Remis { remise, ok }));
                }
                Action::Rentre { .. } => self.apps[i].rentres += 1,
                Action::Manque { .. } => self.apps[i].manques += 1,
                Action::Reponse { demande, resultat } => {
                    self.apps[i].reponses.insert(demande, resultat);
                }
                Action::Effacer { ecriture, boite } => {
                    let app = &mut self.apps[i];
                    let issue = app.issues.pop_front().unwrap_or(Issue::Ok);
                    if issue == Issue::Ok {
                        app.disque.remove(&boite);
                    }
                    self.file
                        .push_back((i, Evenement::Range { ecriture, issue }));
                }
                Action::Coffre { ecriture, quoi } => {
                    let app = &mut self.apps[i];
                    let ok = app.coffre_rate == 0;
                    app.coffre_rate = app.coffre_rate.saturating_sub(1);
                    match quoi {
                        _ if !ok => {}
                        Coffre::Canal(_) | Coffre::RetirerCanal { .. } => {
                            unreachable!("aucun canal")
                        }
                        Coffre::Conversation { ik, s_conv } => {
                            app.coffre.retain(|x| x.0 != ik);
                            app.coffre.push((ik, *s_conv, id_groupe(&s_conv) == ik));
                        }
                        Coffre::Retirer { ik, s_conv } => {
                            app.coffre.retain(|x| x.0 != ik || x.1 != *s_conv);
                        }
                        Coffre::Contact {
                            ik,
                            pseudo,
                            jetable: _,
                            hors: _,
                            verifie,
                            s_conv,
                            parle,
                            mois,
                        } => {
                            app.mois.push(mois);
                            assert!(parle.vaut(&ik, &self::ik(app.graine), u32::MAX));
                            app.coffre.retain(|x| x.0 != ik);
                            app.coffre.push((ik, *s_conv, true));
                            app.contacts.push((ik, pseudo, verifie));
                        }
                        Coffre::Bloque { ik, s_conv } => {
                            let s = s_conv.map(|s| *s);
                            app.coffre.retain(|x| x.0 != ik || Some(x.1) != s);
                            app.p4.mentions.push(ik);
                        }
                        Coffre::Terminee { ik, s_conv } => {
                            let s = s_conv.map(|s| *s);
                            app.coffre.retain(|x| x.0 != ik || Some(x.1) != s);
                        }
                        Coffre::Bloquer { ik, s_conv, .. } => {
                            let s = s_conv.map(|s| *s);
                            app.coffre.retain(|x| x.0 != ik || Some(x.1) != s);
                            app.contacts.retain(|x| x.0 != ik);
                            app.p4.bloques.retain(|x| *x != ik);
                            app.p4.bloques.push(ik);
                        }
                    }
                    let resultat = ok.then_some(()).ok_or(Erreur::Coffre);
                    self.file
                        .push_back((i, Evenement::CoffreEcrit { ecriture, resultat }));
                }
                Action::Jeton { demande } => {
                    self.apps[i].jetons += 1;
                    let jeton = (!self.sans_jeton).then(|| vec![self.apps[i].jetons as u8]);
                    self.file
                        .push_back((i, Evenement::Jeton { demande, jeton }));
                }
                Action::DeposerDemande { demande } => {
                    let app = &mut self.apps[i];
                    // « État gardé avant dépôt de la demande ».
                    let en_cours = |d: &(u64, Vec<u8>)| {
                        serde_json::from_slice::<Value>(&d.1).is_ok_and(|v| v["accepte"] == false)
                    };
                    assert!(app.disque.values().any(en_cours), "demande pas gardée");
                    app.demandes_deposees += 1;
                    let issue = app.depots.pop_front().unwrap_or(Depot::Ok);
                    self.file
                        .push_back((i, Evenement::DemandeDeposee { demande, issue }));
                }
                Action::Blocages { ecriture, blocages } => {
                    let p = &mut self.apps[i].p4;
                    let ok = p.blocages_rates == 0;
                    p.blocages_rates = p.blocages_rates.saturating_sub(1);
                    if ok {
                        p.blocages = blocages;
                    }
                    self.file
                        .push_back((i, Evenement::BlocagesRanges { ecriture, ok }));
                }
                Action::Appel { ik, message, tard } => {
                    self.apps[i].p4.tardifs += usize::from(tard);
                    self.apps[i].p4.appels.push((ik, *message));
                }
                Action::Relais { demande, resultat } => {
                    self.apps[i].p4.relais.insert(demande, resultat);
                }
                Action::Statut(s) => self.apps[i].statuts.push(s),
                Action::Signaler(_) | Action::Groupe { .. } => {}
                Action::Terminee { ik } => self.apps[i].p4.terminees.push(ik),
                Action::Fichier { .. } => panic!("aucun fichier demandé"),
            }
        }
    }

    fn envoyer_a(&mut self, i: usize, octets: Vec<u8>) {
        if let Some(connexion) = self.apps[i].connexion {
            self.file
                .push_back((i, Evenement::Recu { connexion, octets }));
        }
    }

    /// Trame `rang` remise en direct aux abonnés, sauf `sauf` ; `0x86` d'abord à qui n'a pas eu
    /// les trames effacées.
    fn pousser(&mut self, boite: IdBoite, rang: u64, sauf: Option<usize>) {
        let x = &self.serveur.boites[&boite];
        let (trou, trame) = (x.trou, x.trames[&rang].clone());
        for n in 0..self.serveur.abonnes.len() {
            let (i, b, curseur, _) = self.serveur.abonnes[n];
            if b != boite || Some(i) == sauf || rang <= curseur {
                continue;
            }
            if curseur < trou {
                self.envoyer_a(i, [&[0x86][..], &boite].concat());
            }
            self.serveur.abonnes[n].2 = rang;
            self.envoyer_a(
                i,
                [&[0x81][..], &boite, &rang.to_be_bytes(), &trame].concat(),
            );
        }
    }

    /// Trame déposée par un tiers, remise en direct ; rend son rang.
    fn injecter(&mut self, boite: IdBoite, trame: Vec<u8>) -> u64 {
        let x = self.serveur.boites.get_mut(&boite).unwrap();
        x.rang += 1;
        let rang = x.rang;
        x.trames.insert(rang, trame);
        self.pousser(boite, rang, None);
        self.vider();
        rang
    }

    /// Trames effacées par l'âge.
    fn purger(&mut self, boite: &IdBoite) {
        let x = self.serveur.boites.get_mut(boite).unwrap();
        x.trou = x.rang;
        x.trames.clear();
    }

    /// Le faux serveur, un message de l'app `i`.
    fn recu_du(&mut self, i: usize, entier: &[u8]) {
        let (membre, m) = au_nom(entier);
        match m[0] {
            0x01 => {
                for e in m[3..].chunks(56) {
                    let boite: IdBoite = e[..16].try_into().unwrap();
                    let lecture: [u8; 32] = e[16..48].try_into().unwrap();
                    let depuis = u64::from_be_bytes(e[48..].try_into().unwrap());
                    let x = self.serveur.boites.get(&boite);
                    let Some(x) = x.filter(|x| x.lit(&lecture)) else {
                        self.envoyer_a(i, [&[0x84][..], &boite].concat());
                        continue;
                    };
                    if x.fermee {
                        self.envoyer_a(i, [&[0x88][..], &boite].concat());
                        continue;
                    }
                    let depuis = x.lecteurs[&x.cle(&lecture)].max(depuis.min(x.rang));
                    let (trou, rang) = (x.trou, x.rang);
                    let trames: Vec<(u64, Vec<u8>)> = x
                        .trames
                        .range(depuis + 1..)
                        .map(|(r, t)| (*r, t.clone()))
                        .collect();
                    if depuis < trou {
                        self.envoyer_a(i, [&[0x86][..], &boite].concat());
                    }
                    for (r, t) in trames {
                        self.envoyer_a(i, [&[0x81][..], &boite, &r.to_be_bytes(), &t].concat());
                    }
                    self.serveur.abonnes.push((i, boite, rang, lecture));
                    self.envoyer_a(i, [&[0x85][..], &boite, &rang.to_be_bytes()].concat());
                }
            }
            0x0D => {
                let boite = boite_de(m[17..49].try_into().unwrap());
                let retire: Id = m[49..65].try_into().unwrap();
                let nom = &entier[..entier.len() - m.len()];
                self.recu_du(i, &[nom, &[0x02][..], &m[1..49], &m[65..]].concat());
                let Some(x) = self.serveur.boites.get_mut(&boite) else {
                    return;
                };
                if let Some(der) = x.depots.get(&retire) {
                    let avant = x.depots.values().filter(|d| *d < der).max();
                    for (_, t) in x.trames.range_mut(avant.map_or(0, |d| *d) + 1..=*der) {
                        t[5..].fill(0);
                    }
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
                if self.serveur.perdre_depots {
                    return;
                }
                let refus = |code: u8| [&[0x83][..], &id, &[code]].concat();
                let ouverte = |x: &&mut Boite| x.ouverte_a(membre);
                let Some(x) = self.serveur.boites.get_mut(&boite).filter(ouverte) else {
                    return self.envoyer_a(i, refus(1));
                };
                if x.fermee {
                    return self.envoyer_a(i, refus(9));
                }
                if let Some(code) = self.serveur.refus {
                    return self.envoyer_a(i, refus(code));
                }
                let k = u64::from(m[49]);
                assert!((1..=16).contains(&k), "{k} trames dans un dépôt");
                assert_eq!(couper(&m[50..]).len(), usize::from(m[49]));
                let accuse = |premier: u64| [&[0x82][..], &id, &premier.to_be_bytes()].concat();
                if let Some(der) = x.depots.get(&id).filter(|d| x.trames.contains_key(d)) {
                    let rejoue = accuse(der + 1 - k);
                    return self.envoyer_a(i, rejoue);
                }
                let premier = x.rang + 1;
                for t in couper(&m[50..]) {
                    x.rang += 1;
                    x.trames.insert(x.rang, t);
                }
                let dernier = x.rang;
                x.depots.insert(id, dernier);
                let perdu = self.serveur.perdre_accuses;
                if !perdu {
                    self.envoyer_a(i, accuse(premier));
                }
                for rang in premier..=dernier {
                    if self.serveur.retenir {
                        self.serveur.retenues.push((boite, rang));
                    } else {
                        self.pousser(boite, rang, perdu.then_some(i));
                    }
                }
            }
            0x03 => {
                let boite: IdBoite = m[1..17].try_into().unwrap();
                let lecture: [u8; 32] = m[17..49].try_into().unwrap();
                let rang = u64::from_be_bytes(m[49..57].try_into().unwrap());
                if let Some(x) = self.serveur.boites.get_mut(&boite) {
                    let rang = rang.min(x.rang);
                    let cle = x.cle(&lecture);
                    if let Some(l) = x.lecteurs.get_mut(&cle).filter(|l| **l < rang) {
                        *l = rang;
                        self.serveur.effacer_lus(&boite);
                    }
                }
            }
            // Volatile : relayée en direct aux autres abonnés, jamais rangée.
            0x04 => {
                let boite = boite_de(m[1..33].try_into().unwrap());
                let ferme = |x: &Boite| x.fermee || !x.ouverte_a(membre);
                if self.serveur.boites.get(&boite).is_none_or(ferme) {
                    return;
                }
                // « État rangé avant l'envoi » : la trame ne peut plus être refaite du disque.
                self.serveur.volatiles += 1;
                self.serveur.volatile = m[33..].to_vec();
                let l = self.serveur.abonnes.clone();
                for (j, ..) in l.into_iter().filter(|x| x.0 != i && x.1 == boite) {
                    self.envoyer_a(j, [&[0x81][..], &boite, &[0; 8], &m[33..]].concat());
                }
            }
            RELAIS | FERMER => {
                *self.serveur.vues.entry(m[0]).or_default() += 1;
                let id = &m[1..17];
                let boite: IdBoite = m[17..33].try_into().unwrap();
                let lecture: [u8; 32] = m[33..65].try_into().unwrap();
                let refus = |code: u8| [&[0x83][..], id, &[code]].concat();
                let res = |d: &[u8]| [&[0x87][..], id, d].concat();
                let chef = |x: &Boite| x.groupe.is_none() || x.administre(&lecture);
                let lecteur = |x: &&mut Boite| x.lit(&lecture) && (m[0] == RELAIS || chef(x));
                let r = match self.serveur.boites.get_mut(&boite).filter(lecteur) {
                    _ if self.serveur.requetes.get(&m[0]) == Some(&Retenue::Echec) => {
                        return self.couper(i, 1006);
                    }
                    _ if self.serveur.requetes.get(&m[0]) == Some(&Retenue::Pleine) => refus(2),
                    _ if self.serveur.requetes.contains_key(&m[0]) => refus(1),
                    None => refus(1),
                    Some(x) if x.fermee => refus(9),
                    Some(_) if m[0] == RELAIS => res(RELAIS_JSON.as_bytes()),
                    Some(x) => {
                        x.fermee = true;
                        x.trames.clear();
                        x.point = None;
                        let l = self.serveur.abonnes.clone();
                        self.serveur.abonnes.retain(|a| a.1 != boite);
                        self.envoyer_a(i, res(&[]));
                        for (j, ..) in l.into_iter().filter(|a| a.1 == boite) {
                            self.envoyer_a(j, [&[0x88][..], &boite].concat());
                        }
                        return;
                    }
                };
                self.envoyer_a(i, r);
            }
            CREER..=LIRE_POINT | LISTER | PLACE => {
                if matches!(m[0], CREER | LISTER) {
                    // « S_conv au coffre avant la création de la boîte ».
                    let boite = boite_de(m[17..49].try_into().unwrap());
                    let l = self.apps[i].coffre.iter();
                    let au_coffre = l.map(|x| *cles_boite(&x.1).boite()).any(|b| b == boite);
                    let existe = self.serveur.boites.contains_key(&boite);
                    assert!(au_coffre || existe, "boîte créée sans S_conv au coffre");
                }
                *self.serveur.vues.entry(m[0]).or_default() += 1;
                let refus = |code: u8| [&[0x83][..], &m[1..17], &[code]].concat();
                match self.serveur.requetes.get(&m[0]) {
                    Some(Retenue::Echec) => self.couper(i, 1006),
                    Some(Retenue::Pleine) => self.envoyer_a(i, refus(2)),
                    Some(Retenue::Inconnue) => self.envoyer_a(i, refus(1)),
                    Some(Retenue::Attente) => {
                        let connexion = self.apps[i].connexion.unwrap();
                        self.serveur
                            .en_attente
                            .push((i, connexion, entier.to_vec()));
                    }
                    None => {
                        let r = self.serveur.repondre(entier);
                        self.envoyer_a(i, r);
                    }
                }
            }
            0x14 | 0x17 | 0x18 | 0x1A | 0x1B => self.du_lien(i, entier),
            _ => {}
        }
    }

    fn retenir(&mut self, sorte: u8, mode: Retenue) {
        self.serveur.requetes.insert(sorte, mode);
    }

    /// Requêtes `sorte` plus retenues ; celles en attente sont répondues.
    fn lacher(&mut self, sorte: u8) {
        self.serveur.requetes.remove(&sorte);
        for (i, connexion, m) in std::mem::take(&mut self.serveur.en_attente) {
            if self.apps[i].connexion == Some(connexion) {
                let r = self.serveur.repondre(&m);
                self.envoyer_a(i, r);
            }
        }
        self.vider();
    }

    fn vues(&self, sorte: u8) -> usize {
        self.serveur.vues.get(&sorte).copied().unwrap_or(0)
    }

    fn liberer(&mut self) {
        self.serveur.retenir = false;
        for (boite, rang) in std::mem::take(&mut self.serveur.retenues) {
            self.pousser(boite, rang, None);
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
        self.couper(i, 1006);
        self.vider();
    }

    fn en_ligne(&mut self, i: usize) {
        self.apps[i].en_ligne = true;
        self.ev(i, |_| Evenement::ReseauRevenu);
        self.avancer(60_000);
    }

    /// Demande d'écrire, sans attendre sa réponse.
    fn demander(&mut self, i: usize, donnees: &[u8], minuteur: u8) -> u64 {
        let ik = self.apps[i].ik_autre;
        let donnees = Secret::new(donnees.to_vec());
        self.ev(i, |demande| Evenement::Ecrire {
            demande,
            ik,
            donnees,
            minuteur,
            retire: None,
        })
    }

    fn ecrire(&mut self, i: usize, texte: &str, minuteur: u8) -> Result<Option<Id>, Erreur> {
        let d = self.demander(i, texte.as_bytes(), minuteur);
        self.apps[i].reponses[&d]
    }

    fn envoi(&mut self, i: usize, texte: &str, minuteur: u8) -> Id {
        self.ecrire(i, texte, minuteur).unwrap().unwrap()
    }

    /// Un message de `i` à `j`, reçu une fois.
    fn dire(&mut self, i: usize, j: usize, texte: &str) {
        self.envoi(i, texte, 5);
        assert_eq!(self.fois(j, texte), 1, "{texte}");
    }

    fn fois(&self, i: usize, texte: &str) -> usize {
        self.textes(i).iter().filter(|t| *t == texte).count()
    }

    fn disque(&self, i: usize, boite: &IdBoite) -> Value {
        serde_json::from_slice(&self.apps[i].disque[boite].1).unwrap()
    }

    fn epoque(&self, i: usize, boite: &IdBoite) -> u64 {
        let c = Conv::de_json(&self.disque(i, boite)).unwrap();
        Conversation::importer(&c.mls).unwrap().epoque()
    }

    /// `i` et `j` à l'époque `ep`, boîtes d'envoi vides.
    fn calme(&self, i: usize, j: usize, boite: &IdBoite, ep: u64) {
        assert_eq!((self.epoque(i, boite), self.epoque(j, boite)), (ep, ep));
        for x in [i, j] {
            assert_eq!(self.disque(x, boite)["envois"], Value::Array(vec![]));
        }
    }

    fn point(&self, boite: &IdBoite) -> Option<u64> {
        self.serveur.boites[boite].point.as_ref().map(|p| p.0)
    }

    fn textes(&self, i: usize) -> Vec<String> {
        let l = self.apps[i].recus.iter();
        l.map(|(d, _)| String::from_utf8(d.clone()).unwrap())
            .collect()
    }

    fn remise(&self, i: usize, id: &Id) -> Remise {
        self.apps[i].m.as_ref().unwrap().remise(id, T0 + self.t)
    }

    fn statut(&self, i: usize) -> Statut {
        self.apps[i].m.as_ref().unwrap().statut()
    }

    fn moteur(&self, i: usize) -> &Conversations {
        self.apps[i].m.as_ref().unwrap()
    }

    fn trames(&self, boite: &IdBoite) -> usize {
        self.serveur.boites.get(boite).map_or(0, |x| x.rang) as usize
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
    let (ca, w) = creer_conversation(&a, &key_package_compte(&b).unwrap(), &ik(2)).unwrap();
    let cb = rejoindre_conversation(&b, &w, &ik(1)).unwrap();
    let boite = *ca.cles().boite();
    let (mut m, _) = Monde::nouveau();
    m.serveur.creer(&ca, &a);
    // Un autre B, neuf, sur le même monde : acceptation rangée, page tuée avant le profil.
    m.apps[B].disque.clear();
    m.apps[B].identite = b.exporter().unwrap().to_vec();
    m.ouvrir(B);
    m.apps[B].tuer_au_rangement = Some(2);
    m.ev(B, |demande| Evenement::Rejoindre {
        demande,
        conversation: Box::new(cb),
        entree: None,
    });
    assert!(m.apps[B].m.is_none());
    assert_eq!(m.disque(B, &boite)["profil"], true);
    assert_eq!(m.trames(&boite), 0);
    m.ouvrir(B);
    assert_eq!(m.disque(B, &boite)["profil"], false);
    assert_eq!(m.epoque(B, &boite), 2);
    assert!(m.trames(&boite) >= 2);
}

/// Le contact est déjà au coffre : la conversation, puis le profil qui l'annonce, sont réécrits
/// aussitôt ; sinon rien ne partait plus entre eux avant de relancer l'app.
#[test]
fn acceptation_mal_rangee_retentee_aussitot() {
    for bonnes in 0..2 {
        let (mut m, boite, cb) = Monde::lies();
        let mut l = vec![Issue::Ok; bonnes];
        l.push(Issue::Echec);
        m.apps[B].issues = l.into();
        m.rejoindre(cb);
        assert_eq!(m.disque(B, &boite)["profil"], false);
        m.envoi(A, "aller", 3);
        m.envoi(B, "retour", 3);
        assert_eq!(m.textes(B), ["aller"]);
        assert_eq!(m.textes(A), ["retour"]);
    }
}

#[test]
fn trame_hostile_n_avance_que_le_curseur() {
    let (mut m, boite) = Monde::nouveau();
    let hostile: Vec<u8> = (0..TAILLE_TRAME).map(|i| (i * 31 + 7) as u8).collect();
    let rang = m.injecter(boite, hostile);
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

/// L'état d'un envoi ne dit rien des autres conversations : une perdue n'y change rien.
#[test]
fn remise_jugee_dans_sa_conversation() {
    let (mut m, boite) = Monde::nouveau();
    let (moi, autre) = (identite(1), identite(3));
    let kp = key_package_compte(&autre).unwrap();
    // Rangée avant l'autre.
    let c = std::iter::repeat_with(|| creer_conversation(&moi, &kp, &ik(3)).unwrap().0)
        .find(|c| *c.cles().boite() < boite)
        .unwrap();
    let mut perdue = gardee(&c, T0);
    perdue.perdue = true;
    let mut v = perdue.en_json();
    v["c"] = COMPTE.into();
    m.tuer(A);
    m.serveur.creer(&c, &moi);
    let octets = serde_json::to_vec(&v).unwrap();
    m.apps[A].disque.insert(*c.cles().boite(), (1, octets));
    m.ouvrir(A);
    m.serveur.refus = Some(2);
    let id = m.envoi(A, "plus tard", 4);
    assert_eq!(m.remise(A, &id), Remise::Envoi);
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

/// Disque plein un moment : suspendue, la boîte reprend au premier plan, sans réouverture.
#[test]
fn boite_suspendue_reprise_au_premier_plan() {
    let (mut m, _boite) = Monde::nouveau();
    m.apps[B].remises_refusees = 3;
    m.envoi(A, "bloque", 4);
    m.avancer(10_000);
    assert_eq!(m.apps[B].recus.len(), 3);
    m.file.push_back((B, Evenement::PremierPlan));
    m.vider();
    m.avancer(10_000);
    assert_eq!(m.textes(B).last().map(String::as_str), Some("bloque"));
    assert_eq!(m.apps[B].recus.len(), 4);
    m.dire(A, B, "suite");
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

/// L'état gardé appartient à un autre : arrêt.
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
        age: None,
        identite: IdentiteCompte::importer(&m.apps[A].identite).unwrap(),
        cle: None,
        pseudo: "moi".into(),
        compte: "un-autre".into(),
        enregistrements: vec![Enregistrement {
            boite,
            version: 1,
            octets: Secret::new(m.apps[A].disque[&boite].1.clone()),
        }],
        coffre: vec![],
        canaux: vec![],
        blocages: vec![],
    };
    assert!(matches!(
        Conversations::ouvrir(&m.cx(), o),
        Err(Erreur::AutreCompte)
    ));
}

/// Les récents gardent les messages de l'époque courante et de la précédente.
#[test]
fn recents_de_deux_epoques_seulement() {
    let (mut m, boite) = Monde::nouveau();
    m.envoi(B, "epoque 2", 4);
    assert_eq!(m.disque(B, &boite)["recents"].as_array().unwrap().len(), 1);
    // Une heure après, A et B se mettent à jour : à l'époque 4, le récent de l'époque 2 part,
    // bien avant son échéance (1 jour).
    m.avancer(HEURE);
    assert_eq!(m.epoque(B, &boite), 4);
    assert_eq!(m.disque(B, &boite)["recents"], Value::Array(vec![]));
}

/// Un message en attente d'une époque passée est rechiffré avant de partir : l'autre pourrait en
/// changer encore avant de le recevoir. Il arrive une fois.
#[test]
fn une_epoque_de_retard_rechiffre() {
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
    assert_ne!(attente[0]["id"], hex(&id));
    assert_eq!(attente[0]["epoque"], 3);
    m.serveur.refus = None;
    m.avancer(60_000);
    assert_eq!(m.textes(B), ["en attente"]);
}

/// Rechiffré, le message a un autre identifiant au serveur : celui que l'app connaît dit toujours
/// vrai (jamais « déposé » tant que rien n'est déposé), aussi après une relance, et supprimer le
/// message vide bien son dépôt.
#[test]
fn message_rechiffre_suivi_sous_son_premier_identifiant_et_vide_du_serveur() {
    let (mut m, boite) = Monde::nouveau();
    m.hors_ligne(A);
    let id = m.envoi(A, "à supprimer", 5);
    m.envoi(B, "b1", 4);
    m.avancer(HEURE);
    m.serveur.refus = Some(2);
    m.en_ligne(A);
    for _ in 0..2 {
        assert_ne!(m.disque(A, &boite)["envois"][0]["id"], hex(&id));
        assert_eq!(m.remise(A, &id), Remise::PasEncoreRemis);
        m.ouvrir(A);
    }
    m.tuer(B);
    m.serveur.refus = None;
    m.avancer(60_000);
    assert_eq!(m.remise(A, &id), Remise::Depose);
    let plein = |m: &Monde| {
        let l = m.serveur.boites[&boite].trames.values();
        l.filter(|t| t[5..].iter().any(|o| *o != 0)).count()
    };
    let avant = plein(&m);
    let ik = m.apps[A].ik_autre;
    m.ev(A, |demande| Evenement::Ecrire {
        demande,
        ik,
        donnees: Secret::new(b"retrait".to_vec()),
        minuteur: 5,
        retire: Some(id),
    });
    assert_eq!(plein(&m), avant, "le retrait en plus, le message en moins");
}

// ------------------------------------------------------------ point de reprise, retours

#[test]
fn point_apres_chaque_commit() {
    let (mut m, boite) = Monde::nouveau();
    assert_eq!(m.point(&boite), Some(2));
    m.avancer(HEURE + 60_000);
    m.calme(A, B, &boite, 3);
    assert_eq!(m.point(&boite), Some(3));
    m.dire(B, A, "actif");
    m.avancer(HEURE + 60_000);
    m.calme(A, B, &boite, 5);
    assert_eq!(m.point(&boite), Some(5));
}

#[test]
fn retour_apres_trou() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    m.envoi(A, "perdu dans le trou", 5);
    m.purger(&boite);
    m.ouvrir(B);
    // Commit externe de B, appliqué par A : époque 3, point reposé.
    m.calme(A, B, &boite, 3);
    assert_eq!(m.point(&boite), Some(3));
    // Écho du commit externe reçu : plus rien de retenu.
    assert_eq!(m.disque(B, &boite)["retenus"], Value::Null);
    m.dire(A, B, "après le trou");
    m.dire(B, A, "de retour");
    // Message de l'époque que le retour de B quitte : rechiffré par A et renvoyé (récents).
    assert_eq!(m.fois(B, "perdu dans le trou"), 1);
    // D42-199 : chacun sait qu'il faut prouver les téléphones.
    let vus = |i: usize| (m.apps[i].revenus, m.apps[i].rentres);
    assert_eq!((vus(A), vus(B)), ((1, 0), (0, 1)));
}

fn protege(x: &str) -> String {
    let e = EnveloppeConv {
        id: [7; 16],
        heure_ms: T0,
        regle: Regle::Desactive,
        message: MessageConv::Protege {
            secours: "Message protégé".into(),
            genre: Genre::Texte,
            duree_ms: None,
            coffre: Scelle::Face(Contenu::Texte {
                x: Zeroizing::new(x.into()),
            }),
        },
    };
    String::from_utf8(encoder_conv(&e).unwrap().to_vec()).unwrap()
}

/// D42-200 : l'autre reprend la conversation, peut-être d'un autre téléphone. Le message ordinaire
/// le suit, jamais le message protégé.
#[test]
fn message_protege_jamais_renvoye_a_qui_revient() {
    let (mut m, boite) = Monde::nouveau();
    let secret = protege("code du garage");
    m.tuer(B);
    let id = m.envoi(A, &secret, 5);
    m.envoi(A, "ordinaire", 5);
    m.rouvrir(B);
    m.calme(A, B, &boite, 3);
    assert_eq!(m.textes(B), ["ordinaire"]);
    assert_eq!(m.remise(A, &id), Remise::Expire);
    m.dire(A, B, &protege("après le retour"));
}

/// Preuve d'avant le retour : elle ferait passer le nouveau téléphone de A pour l'ancien.
#[test]
fn preuve_du_telephone_jamais_renvoyee_au_retour() {
    let (mut m, boite) = Monde::nouveau();
    let e = EnveloppeConv {
        id: [8; 16],
        heure_ms: T0,
        regle: Regle::Desactive,
        message: MessageConv::Telephone {
            cle: [4; 65],
            signature: vec![0x30; 70],
        },
    };
    let preuve = String::from_utf8(encoder_conv(&e).unwrap().to_vec()).unwrap();
    m.tuer(B);
    m.envoi(A, &preuve, 5);
    m.envoi(A, "ordinaire", 5);
    m.rouvrir(B);
    m.calme(A, B, &boite, 3);
    assert_eq!(m.textes(B), ["ordinaire"]);
}

/// Retour pas gardé par l'app : redit à la réouverture, jamais perdu.
#[test]
fn retour_de_l_autre_redit_tant_qu_il_n_est_pas_garde() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    m.apps[A].remises_refusees = 1;
    m.rouvrir(B);
    assert_eq!(m.apps[A].revenus, 1);
    m.tuer(A);
    m.ouvrir(A);
    m.calme(A, B, &boite, 3);
    assert_eq!(m.apps[A].revenus, 2);
}

#[test]
fn retour_sans_etat() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    m.rouvrir(B);
    m.calme(A, B, &boite, 3);
    m.dire(A, B, "nouvel appareil");
    m.dire(B, A, "bien reçu");
}

#[test]
fn etat_illisible() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    m.corrompre(B);
    m.ouvrir(B);
    m.calme(A, B, &boite, 3);
    m.dire(B, A, "revenu");
}

#[test]
fn retour_rechiffre_les_envois_en_attente() {
    let (mut m, boite) = Monde::nouveau();
    m.serveur.perdre_depots = true;
    m.envoi(B, "en attente", 5);
    m.tuer(B);
    m.serveur.perdre_depots = false;
    m.envoi(A, "pendant l'absence", 5);
    m.avancer(HEURE + 60_000);
    assert_eq!((m.epoque(A, &boite), m.point(&boite)), (3, Some(3)));
    m.purger(&boite);
    m.ouvrir(B);
    assert_eq!(m.fois(A, "en attente"), 1);
    m.calme(A, B, &boite, 4);
    m.dire(A, B, "reprise");
}

#[test]
fn entree_perdue_rechiffre_ce_qui_a_ete_ecrit_pendant_le_retour() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    m.envoi(A, "avant le Commit de A", 5);
    m.purger(&boite);
    // Le point de l'époque 3 de A ne passe pas encore : B reviendra par celui de l'époque 2.
    m.retenir(POSER_POINT, Retenue::Echec);
    m.avancer(HEURE + 60_000);
    assert_eq!((m.epoque(A, &boite), m.point(&boite)), (3, Some(2)));
    m.retenir(LIRE_POINT, Retenue::Attente);
    m.ouvrir(B);
    assert_eq!(m.vues(LIRE_POINT), 1);
    let ecrit = m.demander(B, b"pendant le retour", 5);
    assert!(!m.apps[B].reponses.contains_key(&ecrit));
    m.lacher(LIRE_POINT);
    assert!(matches!(m.apps[B].reponses[&ecrit], Ok(Some(_))));
    // Le Commit de A (rangé avant le commit externe de B) : entrée perdue, nouveau retour par le point.
    m.lacher(POSER_POINT);
    m.avancer(120_000);
    assert_eq!(m.fois(A, "pendant le retour"), 1);
    m.calme(A, B, &boite, 4);
    m.dire(A, B, "après");
    m.dire(B, A, "toujours");
}

#[test]
fn coupure_entre_coffre_et_etat_chez_b() {
    let (mut m, boite, _) = Monde::lies();
    // Acceptée au coffre, page tuée avant l'état : retour par le point, profil envoyé.
    m.ouvrir(B);
    m.calme(A, B, &boite, 2);
    assert_eq!(m.disque(A, &boite)["vus"].as_array().unwrap().len(), 1);
    assert!(m.apps[A].recus.is_empty());
    m.dire(A, B, "enfin");
    m.dire(B, A, "oui");
}

#[test]
fn message_rechiffre_deja_lu_pas_rendu_deux_fois() {
    let (mut m, boite) = Monde::nouveau();
    let enveloppe = enveloppe("une seule fois");
    let texte = String::from_utf8(enveloppe.clone()).unwrap();
    m.serveur.perdre_accuses = true;
    m.demander(B, &enveloppe, 5);
    assert_eq!(m.fois(A, &texte), 1);
    m.tuer(B);
    m.serveur.perdre_accuses = false;
    m.envoi(A, "après", 5);
    m.purger(&boite);
    m.ouvrir(B);
    m.calme(A, B, &boite, 3);
    m.dire(B, A, "suite");
    assert_eq!(m.fois(A, &texte), 1);
}

#[test]
fn point_renvoye_apres_echec() {
    let (mut m, boite, cb) = Monde::lies();
    m.retenir(POSER_POINT, Retenue::Echec);
    m.rejoindre(cb);
    m.avancer(30_000);
    m.calme(A, B, &boite, 2);
    assert!(m.vues(POSER_POINT) >= 3);
    assert_eq!(m.point(&boite), Some(1));
    m.lacher(POSER_POINT);
    m.avancer(120_000);
    assert_eq!(m.point(&boite), Some(2));
}

/// Une volatile illisible sort la conversation de la mémoire : le point repart quand même.
#[test]
fn point_renvoye_apres_une_volatile_illisible() {
    let (mut m, boite, cb) = Monde::lies();
    m.retenir(POSER_POINT, Retenue::Pleine);
    m.rejoindre(cb);
    m.calme(A, B, &boite, 2);
    let illisible = [&[0x81][..], &boite, &[0; 8], &[3; TAILLE_TRAME]].concat();
    m.envoyer_a(A, illisible.clone());
    m.envoyer_a(B, illisible);
    m.vider();
    m.lacher(POSER_POINT);
    m.avancer(120_000);
    assert_eq!(m.point(&boite), Some(2));
}

#[test]
fn point_relance_sur_pleine() {
    let (mut m, boite, cb) = Monde::lies();
    m.retenir(POSER_POINT, Retenue::Pleine);
    m.rejoindre(cb);
    m.avancer(30_000);
    m.calme(A, B, &boite, 2);
    assert!(m.vues(POSER_POINT) >= 3);
    assert_eq!(m.point(&boite), Some(1));
    m.lacher(POSER_POINT);
    m.avancer(120_000);
    assert_eq!(m.point(&boite), Some(2));
    m.dire(A, B, "après");
}

#[test]
fn point_refuse_definitif() {
    let (mut m, boite) = Monde::nouveau();
    m.retenir(POSER_POINT, Retenue::Inconnue);
    m.envoi(A, "actif", 5);
    m.avancer(HEURE + 60_000);
    assert!(m.vues(POSER_POINT) > 0);
    m.calme(A, B, &boite, 4);
    let n = m.vues(POSER_POINT);
    m.avancer(10 * 60_000);
    assert_eq!(m.vues(POSER_POINT), n);
}

#[test]
fn c1_retour_de_l_autre_rechiffre_nos_envois() {
    let (mut m, boite) = Monde::nouveau();
    m.serveur.perdre_depots = true;
    m.envoi(B, "hors ligne 1", 5);
    m.envoi(B, "hors ligne 2", 5);
    m.tuer(B);
    m.serveur.perdre_depots = false;
    m.tuer(A);
    m.rouvrir(A);
    assert_eq!(m.epoque(A, &boite), 3);
    assert_eq!(m.disque(A, &boite)["envois"], Value::Array(vec![]));
    m.ouvrir(B);
    assert_eq!(m.textes(A), ["hors ligne 1", "hors ligne 2"]);
    m.calme(A, B, &boite, 3);
    m.dire(A, B, "nouvel appareil");
    m.dire(B, A, "reçu");
    assert_eq!(m.textes(A).len(), 3);
}

#[test]
fn c1_message_depose_avant_le_retour_de_l_autre() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(A);
    m.retenir(LIRE_POINT, Retenue::Attente);
    m.rouvrir(A);
    assert_eq!(m.vues(LIRE_POINT), 1);
    m.envoi(B, "pendant le retour de A", 5);
    assert_eq!(m.disque(B, &boite)["envois"], Value::Array(vec![]));
    m.lacher(LIRE_POINT);
    assert_eq!(m.textes(A), ["pendant le retour de A"]);
    m.calme(A, B, &boite, 3);
    m.dire(B, A, "ensuite");
    assert_eq!(m.fois(A, "pendant le retour de A"), 1);
}

/// Commit manqué : un état gardé où seul le curseur a avancé, écrit à la main sur le disque de A fermé.
#[test]
fn i2_commit_manque_retour_par_le_point() {
    let (mut m, boite) = Monde::nouveau();
    // Déjà lu par A, renvoyé à son retour (récent de l'époque précédente) : écarté par son
    // identifiant d'enveloppe.
    let avant = enveloppe("avant");
    m.demander(B, &avant, 5);
    m.tuer(A);
    m.avancer(HEURE + 60_000);
    assert_eq!((m.epoque(A, &boite), m.epoque(B, &boite)), (2, 3));
    assert_eq!(m.point(&boite), Some(3));
    let rang = m.trames(&boite) as u64;
    let mut v = m.disque(A, &boite);
    v["curseur"] = rang.into();
    v["actif"] = false.into();
    m.apps[A].disque.get_mut(&boite).unwrap().1 = serde_json::to_vec(&v).unwrap();
    m.ouvrir(A);
    m.envoi(B, "après le Commit manqué", 5);
    let avant = String::from_utf8(avant).unwrap();
    assert_eq!(m.textes(A), [avant.as_str(), "après le Commit manqué"]);
    m.calme(A, B, &boite, 4);
    m.dire(A, B, "revenue");
    m.dire(B, A, "bien");
}

#[test]
fn i2_autre_appareil_statut_puis_reprise() {
    let (mut m, boite) = Monde::nouveau();
    let a2 = m.second(A);
    assert_eq!(m.statut(A), Statut::AutreAppareil);
    assert_eq!(m.apps[A].statuts, [Statut::AutreAppareil]);
    // Le commit externe du second n'est pas passé chez le premier : relu à sa réouverture.
    assert!(m.disque(A, &boite)["curseur"].as_u64().unwrap() < m.trames(&boite) as u64);
    assert_eq!(m.epoque(A, &boite), 2);
    m.dire(B, a2, "vers le second");
    m.dire(a2, B, "du second");
    assert!(m.apps[A].recus.is_empty());
    // Rouvert : même lecteur que le second (même clé d'appareil), donc même curseur au
    // serveur ; le premier ne relit pas le commit externe, il voit la trame suivante d'une
    // époque à venir et revient par le point. Le second s'arrête à son tour.
    m.ouvrir(A);
    m.dire(B, A, "vers le premier");
    assert_eq!(m.statut(a2), Statut::AutreAppareil);
    m.dire(A, B, "du premier");
    m.dire(B, A, "encore");
    assert_eq!(m.fois(a2, "encore"), 0);
}

#[test]
fn des_lu_hors_des_retenus_apres_l_accuse() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    m.envoi(A, "dans le trou", 5);
    m.purger(&boite);
    m.serveur.retenir = true;
    m.ouvrir(B);
    let vide = Value::Array(vec![]);
    let b = m.disque(B, &boite);
    assert_eq!((&b["retenus"], &b["envois"]), (&vide, &vide));
    let n = m.apps[B].ecrits.len();
    let id = m.envoi(B, "dès lu", 1);
    // Gardé avant l'accusé : retenu, avec sa copie en clair.
    let avant: Value = serde_json::from_slice(&m.apps[B].ecrits[n]).unwrap();
    assert_eq!(avant["retenus"][0]["id"], hex(&id));
    assert!(avant["retenus"][0]["clair"].is_string());
    let b = m.disque(B, &boite);
    assert_eq!(
        (&b["retenus"], &b["envois"], &b["recents"]),
        (&vide, &vide, &vide)
    );
    // Trou revu à la reconnexion, avant l'écho du commit externe : le retour est déjà fait.
    let lectures = m.vues(LIRE_POINT);
    m.couper(B, 1006);
    m.vider();
    m.avancer(60_000);
    assert_eq!(m.vues(LIRE_POINT), lectures);
    // Écho reçu : plus de retenus.
    m.liberer();
    assert_eq!(m.disque(B, &boite)["retenus"], Value::Null);
}

/// B revient d'un nouveau téléphone, mais le point du dernier Commit n'est jamais parti : A, qui rouvre son
/// app cinq jours plus tard, le pose, et B retrouve la conversation. Posé, il n'est plus dû.
#[test]
fn telephone_absent_cinq_jours_repose_son_point_a_l_ouverture() {
    let (mut m, boite) = Monde::nouveau();
    m.retenir(POSER_POINT, Retenue::Echec);
    m.envoi(A, "un", 5);
    m.avancer(2 * HEURE);
    let epoque = m.epoque(A, &boite);
    m.tuer(A);
    m.lacher(POSER_POINT);
    m.serveur.boites.get_mut(&boite).unwrap().point = None;
    m.tuer(B);
    m.rouvrir(B);
    m.avancer(5 * 24 * HEURE);
    assert_eq!(m.disque(B, &boite)["perdue"], false);
    let n = m.vues(POSER_POINT);
    m.ouvrir(A);
    assert!(m.vues(POSER_POINT) > n);
    m.avancer(2 * HEURE);
    assert!(m.epoque(B, &boite) > epoque);
    m.envoi(B, "de retour", 5);
    assert_eq!(m.textes(A).last().unwrap(), "de retour");
    assert!(m.disque(A, &boite).get("point_du").is_none());
}

/// Nouveau téléphone, sans état ici : un message écrit avant la fin du retour attend, il n'échoue pas.
#[test]
fn ecrire_pendant_le_retour_d_un_nouveau_telephone_est_a_redemander() {
    let (mut m, _) = Monde::nouveau();
    m.tuer(B);
    m.retenir(LIRE_POINT, Retenue::Attente);
    m.rouvrir(B);
    assert!(m.moteur(B).en_conversation(&ik(1)));
    assert_eq!(m.ecrire(B, "tôt", 5), Err(Erreur::RetourEnCours));
    m.lacher(LIRE_POINT);
    m.dire(B, A, "de retour");
}

#[test]
fn retour_sans_point_finit_perdue_apres_7_jours_et_ecrire_sur_conversation_perdue() {
    let (mut m, boite, id) = Monde::sans_point();
    m.ouvrir(B);
    assert_eq!(m.vues(LIRE_POINT), 1);
    let debut = m.t;
    assert_eq!(m.disque(B, &boite)["retour_depuis"], T0 + debut);
    // Un message n'est gardé nulle part pendant l'attente : refusé tout de suite.
    assert_eq!(
        m.ecrire(B, "pendant le retour", 5),
        Err(Erreur::RetourEnCours)
    );
    m.avancer(RETOUR_MAX - 2 * HEURE);
    assert_eq!(m.disque(B, &boite)["perdue"], false);
    assert_ne!(m.remise(B, &id), Remise::Perdue);
    m.avancer(3 * HEURE);
    let b = m.disque(B, &boite);
    assert_eq!((&b["perdue"], &b["accepte"]), (&true.into(), &true.into()));
    assert_eq!(m.remise(B, &id), Remise::Perdue);
    assert_eq!(m.ecrire(B, "après", 5), Err(Erreur::Perdue));
    assert_eq!(m.statut(B), Statut::Ouverte);
    // Plus de lecture du point ni d'abonnement : une trame déposée ensuite n'est pas reçue.
    let n = m.vues(LIRE_POINT);
    let curseur = b["curseur"].clone();
    m.injecter(boite, vec![0; TAILLE_TRAME]);
    m.avancer(10 * HEURE);
    assert_eq!(m.vues(LIRE_POINT), n);
    assert_eq!(m.disque(B, &boite)["curseur"], curseur);
    // Gardée : au rechargement, une seule lecture (bloquée ou disparue ?), rien d'autre.
    m.ouvrir(B);
    m.avancer(HEURE);
    assert_eq!(m.vues(LIRE_POINT), n + 1);
    assert_eq!(m.remise(B, &id), Remise::Perdue);
}

#[test]
fn purge_pendant_un_retour() {
    let (mut m, boite) = Monde::nouveau();
    m.serveur.perdre_depots = true;
    let id = m.envoi(B, "une heure", 3);
    m.tuer(B);
    m.serveur.perdre_depots = false;
    m.envoi(A, "effacé par l'âge", 5);
    m.tuer(A);
    m.purger(&boite);
    m.serveur.boites.get_mut(&boite).unwrap().point = None;
    m.ouvrir(B);
    assert!(m.disque(B, &boite)["retour_depuis"].is_u64());
    let clair = |m: &Monde| {
        let b = m.disque(B, &boite);
        let l = b["envois"].as_array().unwrap();
        l.iter().find(|e| e["id"] == hex(&id)).unwrap()["clair"].clone()
    };
    assert!(clair(&m).is_string());
    m.avancer(HEURE);
    assert_eq!(clair(&m), Value::Null);
    assert_eq!(m.disque(B, &boite)["perdue"], false);
}

#[test]
fn coupure_ne_compte_pas() {
    let (mut m, boite, _) = Monde::sans_point();
    m.retenir(LIRE_POINT, Retenue::Echec);
    m.ouvrir(B);
    assert!(m.vues(LIRE_POINT) > 0);
    m.avancer(RETOUR_MAX + 2 * HEURE);
    assert!(m.vues(LIRE_POINT) > 1);
    let b = m.disque(B, &boite);
    assert_eq!(
        (&b["perdue"], &b["retour_depuis"]),
        (&false.into(), &Value::Null)
    );
    // Sans vraie réponse, rien n'est gardé nulle part non plus : écrire est refusé.
    assert_eq!(m.ecrire(B, "non", 5), Err(Erreur::RetourEnCours));
    m.lacher(LIRE_POINT);
    m.avancer(2 * 60_000);
    let b = m.disque(B, &boite);
    assert!(b["retour_depuis"].is_u64());
    assert_eq!(b["perdue"], false);
}

#[test]
fn retour_borne_survit_au_rechargement() {
    let (mut m, boite, _) = Monde::sans_point();
    m.ouvrir(B);
    let debut = m.disque(B, &boite)["retour_depuis"].as_u64().unwrap();
    m.avancer(RETOUR_MAX - HEURE - (T0 + m.t - debut));
    m.ouvrir(B);
    let b = m.disque(B, &boite);
    assert_eq!(
        (&b["perdue"], &b["retour_depuis"]),
        (&false.into(), &debut.into())
    );
    // Sans la borne gardée, le compte repartirait du rechargement : rien avant 14 jours.
    let perdue = |m: &Monde| m.disque(B, &boite)["perdue"] == true;
    for _ in 0..12 {
        if !perdue(&m) {
            m.avancer(HEURE / 2);
        }
    }
    assert!(perdue(&m));
    assert!(T0 + m.t - debut <= RETOUR_MAX + 6 * HEURE);
    // Sans état ici (nouvel appareil) : enregistrement minimal gardé, la borne survit aussi.
    m.tuer(B);
    m.rouvrir(B);
    let g = m.disque(B, &boite);
    let t0 = g["retour_depuis"].as_u64().unwrap();
    assert_eq!(
        (&g["perdue"], &g["mls"], &g["lecture"], &g["profil"]),
        (&false.into(), &"".into(), &"".into(), &true.into())
    );
    m.avancer(RETOUR_MAX - HEURE);
    m.ouvrir(B);
    assert_eq!(m.disque(B, &boite)["retour_depuis"], t0);
    for _ in 0..12 {
        if !perdue(&m) {
            m.avancer(HEURE / 2);
        }
    }
    assert!(perdue(&m));
    assert!(T0 + m.t - t0 <= RETOUR_MAX + 6 * HEURE);
}

#[test]
fn boite_inconnue_trois_fois_perdue() {
    let (mut m, boite, _) = Monde::sans_point();
    m.serveur.boites.remove(&boite);
    m.rouvrir(B);
    m.avancer(60_000);
    let b = m.disque(B, &boite);
    assert_eq!(m.vues(LIRE_POINT), 3);
    let ik_a = Conv::de_json(&b).unwrap().ik_autre;
    assert_eq!(ik_a, ik(1));
    assert_eq!(
        (&b["perdue"], &b["accepte"], &b["envois"]),
        (&true.into(), &true.into(), &Value::Array(vec![]))
    );
    assert_eq!(m.ecrire(B, "trop tard", 5), Err(Erreur::Perdue));
    // Rouverte : la boîte n'existe toujours pas, conversation terminée.
    m.ouvrir(B);
    m.avancer(HEURE);
    assert_eq!(m.vues(LIRE_POINT), 4);
    assert_eq!(m.apps[B].p4.terminees, [ik_a]);
    assert!(m.apps[B].disque.is_empty());
}

#[test]
fn deux_boite_inconnue_puis_pas_de_point() {
    let (mut m, boite, _) = Monde::sans_point();
    let sauve = m.serveur.boites.remove(&boite).unwrap();
    m.rouvrir(B);
    m.avancer(1000);
    assert_eq!(m.vues(LIRE_POINT), 2);
    m.serveur.boites.insert(boite, sauve);
    m.avancer(HEURE);
    assert!(m.vues(LIRE_POINT) > 3);
    assert_eq!(m.disque(B, &boite)["perdue"], false);
    // Le compte est reparti de zéro : trois « boîte inconnue » de plus.
    m.serveur.boites.remove(&boite);
    let n = m.vues(LIRE_POINT);
    m.avancer(6 * HEURE);
    assert_eq!(m.disque(B, &boite)["perdue"], true);
    assert_eq!(m.vues(LIRE_POINT) - n, 3);
}

#[test]
fn message_echu_au_retour_de_l_autre() {
    let (mut m, _) = Monde::nouveau();
    m.tuer(B);
    m.serveur.perdre_depots = true;
    let id = m.envoi(A, "une heure", 3);
    m.avancer(HEURE + 1000);
    m.serveur.perdre_depots = false;
    m.corrompre(B);
    m.ouvrir(B);
    assert_eq!(m.remise(A, &id), Remise::Expire);
    assert!(m.apps[B].recus.is_empty());
}

#[test]
fn autre_appareil_relu_au_rattrapage() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(A);
    // L'autre appareil s'arrête avant d'acquitter son commit : le serveur le garde pour ce
    // lecteur.
    let lus = m.serveur.boites[&boite].lecteurs.clone();
    m.serveur.garder_lues = true;
    let autre = m.second(A);
    assert_eq!(m.disque(autre, &boite)["envois"], Value::Array(vec![]));
    m.tuer(autre);
    m.serveur.garder_lues = false;
    m.serveur.boites.get_mut(&boite).unwrap().lecteurs = lus;
    m.ouvrir(A);
    m.dire(A, B, "de retour");
    assert_eq!(m.statut(A), Statut::Ouverte);
}

#[test]
fn trou_sans_s_conv_au_coffre() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(A);
    m.envoi(B, "effacé par l'âge", 5);
    m.purger(&boite);
    m.apps[A].coffre.clear();
    m.ouvrir(A);
    let connexions = m.apps[A].connexions;
    m.envoi(B, "suivant", 5);
    assert_eq!(m.disque(A, &boite)["curseur"], m.trames(&boite) as u64);
    assert_eq!(m.textes(A), ["suivant"]);
    m.avancer(1500);
    // La connexion commune n'est pas coupée en boucle.
    assert_eq!(m.apps[A].connexions, connexions);
}

#[test]
fn epoque_perdue_sans_s_conv_au_coffre() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(A);
    let autre = m.second(A);
    m.dire(B, autre, "vers l'autre appareil");
    m.tuer(autre);
    m.apps[A].coffre.clear();
    m.ouvrir(A);
    m.envoi(B, "illisible", 5);
    assert_eq!(m.disque(A, &boite)["curseur"], m.trames(&boite) as u64);
    assert!(m.apps[A].recus.is_empty());
}

#[test]
fn arret_pendant_la_lecture_du_point() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    m.envoi(A, "effacé par l'âge", 5);
    m.purger(&boite);
    m.retenir(LIRE_POINT, Retenue::Attente);
    m.ouvrir(B);
    assert_eq!(m.vues(LIRE_POINT), 1);
    m.ev(B, |_| Evenement::Fermer);
    assert_eq!(m.statut(B), Statut::Fermee);
    m.lacher(LIRE_POINT);
    // Le délai de 24 h ne commence pas.
    assert_eq!(m.disque(B, &boite)["retour_depuis"], Value::Null);
}

/// Commit jamais déposé, abandonné à l'arrivée de celui de l'autre : retiré de la boîte
/// d'envoi avant que le suivant y entre.
#[test]
fn commit_abandonne_retire_de_la_boite_d_envoi() {
    let (mut m, boite) = Monde::nouveau();
    m.avancer(HEURE + 60_000);
    m.calme(A, B, &boite, 3);
    m.envoi(A, "actif", 5);
    // Le Commit de B (dû depuis une heure) reste chez lui ; celui de A passe une heure après.
    m.hors_ligne(B);
    m.avancer(HEURE + 60_000);
    let abandonne = m.disque(B, &boite)["envois"][0]["id"].clone();
    assert_eq!((m.epoque(A, &boite), m.epoque(B, &boite)), (4, 3));
    let n = m.apps[B].ecrits.len();
    m.en_ligne(B);
    m.calme(A, B, &boite, 5);
    for e in &m.apps[B].ecrits[n..] {
        let v: Value = serde_json::from_slice(e).unwrap();
        let ids: Vec<&Value> = v["envois"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| &e["id"])
            .collect();
        assert!(ids.len() < 2 || !ids.contains(&&abandonne));
    }
    m.dire(B, A, "suite");
}

/// Point que le moteur refuse : compté comme un essai sans point ; le retour attend un point
/// d'une époque plus haute.
#[test]
fn point_illisible_attend_le_suivant() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    m.envoi(A, "dans le trou", 5);
    m.purger(&boite);
    let point = &mut m.serveur.boites.get_mut(&boite).unwrap().point;
    *point.as_mut().unwrap().1.last_mut().unwrap() ^= 1;
    m.ouvrir(B);
    let b = m.disque(B, &boite);
    assert!(b["retour_depuis"].is_u64());
    assert_eq!((m.epoque(B, &boite), &b["perdue"]), (2, &false.into()));
    // Commit de A dans l'heure : point de l'époque 3, lu à l'essai suivant.
    m.avancer(2 * HEURE);
    m.calme(A, B, &boite, 4);
    assert_eq!(m.disque(B, &boite)["retour_depuis"], Value::Null);
    m.dire(A, B, "reprise");
}

/// Retour dont le commit externe n'arrive jamais à l'autre, ni son écho ici (acquitté par un
/// autre appareil du compte, même lecteur) : au retour suivant, ce qui a été écrit depuis, même
/// accusé, est rechiffré depuis les retenus.
#[test]
fn retenus_d_un_retour_perdu_rechiffres_au_suivant() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    m.envoi(A, "dans le trou", 5);
    m.purger(&boite);
    m.serveur.retenir = true;
    m.ouvrir(B);
    m.envoi(B, "retenu", 5);
    let b = m.disque(B, &boite);
    assert_eq!(b["envois"], Value::Array(vec![]));
    assert_eq!(b["retenus"].as_array().unwrap().len(), 1);
    m.tuer(B);
    m.serveur.retenues.clear();
    m.serveur.retenir = false;
    let x = m.serveur.boites.get_mut(&boite).unwrap();
    let rang = x.rang;
    x.lecteurs.values_mut().for_each(|l| *l = rang);
    m.avancer(HEURE + 60_000);
    assert_eq!((m.epoque(A, &boite), m.point(&boite)), (3, Some(3)));
    assert!(m.apps[A].recus.is_empty());
    m.ouvrir(B);
    assert_eq!(m.textes(A), ["retenu"]);
    m.calme(A, B, &boite, 4);
    m.dire(B, A, "suite");
}

/// Message accusé par le serveur, effacé par l'âge avant d'être lu, puis Commit de l'expéditeur :
/// encore dans les récents (époque précédente), renvoyé au retour de l'autre.
#[test]
fn message_efface_par_l_age_renvoye_apres_un_commit() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    m.envoi(A, "dans le trou", 5);
    m.purger(&boite);
    m.avancer(HEURE + 60_000);
    assert_eq!(m.epoque(A, &boite), 3);
    assert_eq!(m.disque(A, &boite)["recents"].as_array().unwrap().len(), 1);
    m.ouvrir(B);
    m.calme(A, B, &boite, 4);
    assert_eq!(m.textes(B), ["dans le trou"]);
}

// ------------------------------------------------------------ demandes

fn s_conv_de(m: &Monde, i: usize) -> Option<IdBoite> {
    let autre = m.apps[i].ik_autre;
    let mut l = m.apps[i].coffre.iter();
    l.find(|x| x.0 == autre).map(|x| *cles_boite(&x.1).boite())
}

/// Demande faite : `S_conv` au coffre avant la création de la boîte (vérifié par le monde),
/// état « pas encore accepté » gardé avant le dépôt de la demande (idem), abonnée, point posé.
#[test]
fn s_conv_au_coffre_avant_depot_et_etat_garde_avant_depot_de_la_demande() {
    let (m, boite, _cb) = Monde::demande(false, "bob");
    assert_eq!(s_conv_de(&m, A), Some(boite));
    assert!(!m.apps[A].coffre[0].2);
    assert_eq!((m.serveur.creees, m.apps[A].demandes_deposees), (1, 1));
    let g = m.disque(A, &boite);
    assert_eq!(
        (&g["accepte"], &g["pseudo"]),
        (&json!(false), &json!("bob"))
    );
    assert_eq!(m.point(&boite), Some(1));
    assert_eq!(m.moteur(A).sortante(&ik(2)), Some(Sortante::EnAttente));
    assert!(m.moteur(A).avec(&ik(2)));
}

/// A ne dépose rien avant le profil de B et ne peut pas écrire ; un autre appareil de A ne
/// revient pas dans une demande en cours.
#[test]
fn rien_avant_acceptation() {
    let (mut m, boite, _cb) = Monde::demande(false, "bob");
    assert_eq!(m.ecrire(A, "trop tôt", 5), Err(Erreur::NonAcceptee));
    assert_eq!(m.trames(&boite), 0);
    let g = m.disque(A, &boite);
    assert_eq!((&g["curseur"], &g["envois"]), (&json!(0), &json!([])));
    m.tuer(A);
    m.ouvrir(A);
    m.avancer(HEURE);
    assert_eq!(m.trames(&boite), 0);
    assert_eq!(m.serveur.vues.get(&CREER), Some(&1));
}

/// Acceptation : le profil de B écrit le contact (pseudo de l'annuaire, pas vérifié) et
/// `S_conv` au coffre de A d'une seule écriture, avant l'état ; puis A envoie son profil.
#[test]
fn acceptation_ecrit_le_contact_chez_a_et_pseudo_de_l_annuaire_garde() {
    let (mut m, boite, cb) = Monde::demande(false, "bob");
    m.accepter(cb);
    m.calme(A, B, &boite, 2);
    assert_eq!(m.apps[A].contacts, [(ik(2), "bob".to_owned(), false)]);
    assert_eq!(m.apps[A].coffre, [(ik(2), m.apps[B].coffre[0].1, true)]);
    assert_eq!(m.disque(A, &boite)["accepte"], true);
    assert_eq!(m.moteur(A).sortante(&ik(2)), None);
    m.dire(A, B, "bonjour");
    m.dire(B, A, "salut");
}

/// Demande faite par un QR scanné : contact vérifié, sans pseudo.
#[test]
fn qr_verifie() {
    let (mut m, boite, cb) = Monde::demande(true, "");
    m.accepter(cb);
    m.calme(A, B, &boite, 2);
    assert_eq!(m.apps[A].contacts, [(ik(2), String::new(), true)]);
}

/// Avant l'acceptation, rien d'autre n'est remis ni pris pour elle : un message, l'ancien profil,
/// une preuve signée par un autre, pour un autre, ou d'un jour à venir.
#[test]
fn avant_acceptation_rien_que_sa_preuve_signee() {
    let (mut m, boite, mut cb) = Monde::demande(false, "bob");
    let b = IdentiteCompte::importer(&m.apps[B].identite).unwrap();
    let profil = Enveloppe {
        id: [8; 16],
        heure_ms: T0,
        regle: Regle::Desactive,
        message: Message::Profil {
            pseudo: "bob".into(),
            couleur: 0,
            avatar: None,
        },
    };
    let cle = |n| CleIdentite::depuis_graine(&[n; 32]);
    let preuve = |de, pour, jour| {
        let parle = Parle::signer(&cle(de), jour, &ik(pour));
        conv(MessageConv::Parle(parle, None))
    };
    let faux = [
        enveloppe("pas un profil"),
        encoder(&profil).unwrap().to_vec(),
        preuve(3, 1, AUJOURD_HUI),
        preuve(2, 3, AUJOURD_HUI),
        preuve(2, 1, AUJOURD_HUI + 2),
    ];
    let mut deposer = |m: &mut Monde, clair: &[u8]| {
        let mls = cb.envoyer(&b, clair).unwrap();
        let e = EnTete4 {
            volatile: false,
            minuteur: Minuteur::SeptJours,
        };
        for t in cb.sceller(e, &mls).unwrap() {
            let rang = m.injecter(boite, t);
            m.pousser(boite, rang, None);
        }
        m.vider();
    };
    for clair in faux {
        deposer(&mut m, &clair);
        assert!(m.textes(A).is_empty());
        assert_eq!(m.disque(A, &boite)["accepte"], false);
        assert!(m.apps[A].contacts.is_empty());
    }
    deposer(&mut m, &preuve(2, 1, AUJOURD_HUI));
    assert_eq!(m.disque(A, &boite)["accepte"], true);
    assert_eq!(m.apps[A].contacts.len(), 1);
}

/// Un âge modifié, pris à un autre ou signé par l'app est ignoré ; l'acceptation vaut tout de même (D42-303).
#[test]
fn age_de_qui_accepte_atteste_par_le_serveur() {
    let age = |cle: &SigningKey, ik: &Ik, mois: u32| -> Age {
        let mois = mois.to_be_bytes();
        let sig = cle.sign(&[b"shhgone/v1/age", &ik[..], &mois].concat());
        [&mois[..], &sig.to_bytes()].concat().try_into().unwrap()
    };
    let bon = age(&annuaire(), &ik(2), 684);
    let mut vieilli = bon;
    vieilli[3] ^= 1;
    let maison = SigningKey::from_bytes(&[2; 32]);
    for (age, vu) in [
        (Some(bon), Some(684)),
        (None, None),
        (Some(vieilli), None),
        (Some(age(&annuaire(), &ik(3), 12)), None),
        (Some(age(&maison, &ik(2), 12)), None),
    ] {
        let (mut m, boite, mut cb) = Monde::demande(false, "bob");
        let b = IdentiteCompte::importer(&m.apps[B].identite).unwrap();
        let cle = CleIdentite::depuis_graine(&[2; 32]);
        let parle = Parle::signer(&cle, AUJOURD_HUI, &ik(1));
        let mls = cb
            .envoyer(&b, &conv(MessageConv::Parle(parle, age)))
            .unwrap();
        let e = EnTete4 {
            volatile: false,
            minuteur: Minuteur::SeptJours,
        };
        let trames = cb.sceller(e, &mls).unwrap();
        assert_eq!(trames.len(), 1, "l'âge ne se voit pas à la taille");
        for t in trames {
            let rang = m.injecter(boite, t);
            m.pousser(boite, rang, None);
        }
        m.vider();
        assert_eq!(m.apps[A].mois, [vu]);
    }
}

/// Écriture du coffre ratée à l'acceptation : rien n'est gardé, la trame reste au serveur et
/// l'acceptation passe à la relecture.
#[test]
fn coffre_rate_a_l_acceptation_relu() {
    let (mut m, boite, cb) = Monde::demande(false, "bob");
    m.apps[A].coffre_rate = 1;
    m.accepter(cb);
    assert_eq!(m.disque(A, &boite)["accepte"], false);
    assert!(m.apps[A].contacts.is_empty());
    m.couper(A, 1006);
    m.avancer(2_000);
    m.calme(A, B, &boite, 2);
    assert_eq!(m.apps[A].contacts.len(), 1);
}

/// État de la demande en cours illisible : ni lecture du point ni commit externe ; la demande
/// peut être refaite.
#[test]
fn demande_illisible_sans_retour() {
    let (mut m, boite, _cb) = Monde::demande(false, "bob");
    m.tuer(A);
    m.corrompre(A);
    m.ouvrir(A);
    m.avancer(HEURE);
    assert_eq!(m.serveur.vues.get(&LIRE_POINT), None);
    assert_eq!(m.trames(&boite), 0);
    let (_, ca, _) = Monde::vide();
    let boite2 = *ca.cles().boite();
    let d = m.creer(ca, false, "bob");
    assert_eq!(m.apps[A].reponses[&d], Ok(None));
    assert_eq!(s_conv_de(&m, A), Some(boite2));
}

/// Acceptation effacée par l'âge pendant l'absence de A : aucun commit externe de A.
#[test]
fn trou_sur_demande_en_cours_sans_retour() {
    let (mut m, boite, cb) = Monde::demande(false, "bob");
    m.tuer(A);
    m.accepter(cb);
    let depots = m.trames(&boite);
    assert!(depots > 0);
    m.purger(&boite);
    m.ouvrir(A);
    m.avancer(60_000);
    assert_eq!(m.trames(&boite), depots);
    assert_eq!(m.serveur.vues.get(&CREER), Some(&1));
    assert_eq!(m.disque(A, &boite)["accepte"], false);
}

/// Demande 1, rechargement, demande 2 ; B accepte la 1 : le coffre de A porte le `S_conv` de la
/// boîte 1, et le retour après un trou passe par elle.
#[test]
fn acceptation_d_une_demande_remplacee() {
    let (mut m, boite1, cb) = Monde::demande(false, "bob");
    for _ in 0..2 {
        m.tuer(A);
        m.ouvrir(A);
    }
    let (_, ca2, _) = Monde::vide();
    let boite2 = *ca2.cles().boite();
    let d = m.creer(ca2, false, "bob");
    assert_eq!(m.apps[A].reponses[&d], Ok(None));
    assert_eq!(s_conv_de(&m, A), Some(boite2));
    m.accepter(cb);
    m.calme(A, B, &boite1, 2);
    assert_eq!(s_conv_de(&m, A), Some(boite1));
    assert_eq!(m.apps[A].contacts.len(), 1);
    m.tuer(A);
    m.envoi(B, "pendant l'absence", 5);
    m.purger(&boite1);
    m.ouvrir(A);
    m.calme(A, B, &boite1, 3);
    m.dire(A, B, "revenue");
    m.dire(B, A, "bien");
}

/// Dépôt de la demande sans réponse (coupure), puis accepté : la demande reste en cours.
#[test]
fn depot_de_la_demande_sans_reponse() {
    let (mut m, ca, _) = Monde::vide();
    let boite = *ca.cles().boite();
    m.ouvrir(A);
    m.apps[A].depots = [Depot::Reseau].into();
    let d = m.creer(ca, false, "bob");
    assert!(!m.apps[A].reponses.contains_key(&d));
    m.avancer(1_000);
    assert_eq!(m.apps[A].reponses[&d], Ok(None));
    assert_eq!((m.apps[A].demandes_deposees, m.serveur.creees), (2, 1));
    assert_eq!(s_conv_de(&m, A), Some(boite));
}

/// Cinq dépôts sans réponse : erreur réseau, « pas envoyée » ; peut-être arrivée, `S_conv` et
/// l'état restent.
#[test]
fn depot_borne_a_cinq_essais() {
    let (mut m, ca, _) = Monde::vide();
    let boite = *ca.cles().boite();
    m.ouvrir(A);
    m.apps[A].depots = [Depot::Reseau; 6].into();
    let d = m.creer(ca, false, "bob");
    m.avancer(60_000);
    assert_eq!(m.apps[A].reponses[&d], Err(Erreur::Reseau));
    assert_eq!(m.apps[A].demandes_deposees, 5);
    assert_eq!(s_conv_de(&m, A), Some(boite));
    assert_eq!(m.moteur(A).sortante(&ik(2)), Some(Sortante::PasEnvoyee));
}

/// Refus net après un dépôt peut-être arrivé : `S_conv` gardé.
#[test]
fn refus_net_apres_depot_ambigu() {
    let (mut m, ca, _) = Monde::vide();
    let boite = *ca.cles().boite();
    m.ouvrir(A);
    m.apps[A].depots = [Depot::Reseau, Depot::Refus].into();
    let d = m.creer(ca, false, "bob");
    m.avancer(1_000);
    assert_eq!(m.apps[A].reponses[&d], Err(Erreur::Refuse));
    assert_eq!(s_conv_de(&m, A), Some(boite));
}

/// Refus net, demande jamais arrivée : `S_conv` retiré du coffre, plus de demande en cours.
#[test]
fn demande_refusee_net_jamais_arrivee() {
    let (mut m, ca, _) = Monde::vide();
    m.ouvrir(A);
    m.apps[A].depots = [Depot::Limite, Depot::Refus].into();
    let d = m.creer(ca, false, "bob");
    m.avancer(1_000);
    assert_eq!(m.apps[A].reponses[&d], Err(Erreur::Refuse));
    assert!(m.apps[A].coffre.is_empty());
    assert_eq!(m.moteur(A).sortante(&ik(2)), None);
    assert!(!m.moteur(A).avec(&ik(2)));
}

/// Création de la boîte : coupure refaite avec un jeton neuf, cinq essais ; refus net : aucun
/// autre essai ; l'échec retire `S_conv`.
#[test]
fn creation_de_la_boite_bornee_a_cinq_essais() {
    let (mut m, ca, _) = Monde::vide();
    m.ouvrir(A);
    m.retenir(CREER, Retenue::Echec);
    let d = m.creer(ca, false, "bob");
    m.avancer(60_000);
    assert_eq!(m.apps[A].reponses[&d], Err(Erreur::Reseau));
    assert_eq!((m.vues(CREER), m.apps[A].demandes_deposees), (5, 0));
    assert_eq!(m.apps[A].jetons, 5);
    assert!(m.apps[A].coffre.is_empty());
    assert_eq!(m.moteur(A).sortante(&ik(2)), None);

    let (mut m, ca, _) = Monde::vide();
    m.ouvrir(A);
    m.retenir(CREER, Retenue::Pleine);
    let d = m.creer(ca, false, "bob");
    m.avancer(60_000);
    assert_eq!(m.apps[A].reponses[&d], Err(Erreur::Refuse));
    assert_eq!(m.vues(CREER), 1);
    assert!(m.apps[A].coffre.is_empty());
}

/// Coffre pas écrit : rien n'est gardé ni créé.
#[test]
fn coffre_rate_a_la_demande() {
    let (mut m, ca, _) = Monde::vide();
    m.ouvrir(A);
    m.apps[A].coffre_rate = 1;
    let d = m.creer(ca, false, "bob");
    assert_eq!(m.apps[A].reponses[&d], Err(Erreur::Coffre));
    assert!(m.apps[A].disque.is_empty());
    assert_eq!(m.serveur.creees, 0);
}

/// Demande jamais acceptée : abandonnée après 29 jours, par l'entretien ou à l'ouverture
/// suivante ; `S_conv` retiré, état effacé, boîte lâchée.
#[test]
fn demande_abandonnee_apres_29_jours() {
    let (mut m, boite, _cb) = Monde::demande(false, "bob");
    m.avancer(ABANDON_DEMANDE - HEURE);
    assert_eq!(m.moteur(A).sortante(&ik(2)), Some(Sortante::EnAttente));
    m.avancer(HEURE + 60_000);
    assert_eq!(m.moteur(A).sortante(&ik(2)), Some(Sortante::Abandonnee));
    assert!(m.apps[A].disque.is_empty() && m.apps[A].coffre.is_empty());
    assert!(!m.moteur(A).avec(&ik(2)));
    // Boîte lâchée : plus rien à écouter, pas de reconnexion.
    m.couper(A, 1006);
    m.avancer(60_000);
    assert!(m.apps[A].connexion.is_none());
    assert!(m.serveur.boites.contains_key(&boite));

    let (mut m, boite, _cb) = Monde::demande(false, "bob");
    m.tuer(A);
    m.t += ABANDON_DEMANDE;
    m.ouvrir(A);
    assert!(!m.serveur.abonnes.iter().any(|x| x.1 == boite));
    m.avancer(60_000);
    assert!(m.apps[A].disque.is_empty() && m.apps[A].coffre.is_empty());
}

/// Demande dont la boîte est inconnue à l'abonnement (purgée par le serveur) : abandonnée.
#[test]
fn demande_dont_la_boite_est_inconnue_a_l_abonnement() {
    let (mut m, boite, _cb) = Monde::demande(false, "bob");
    m.tuer(A);
    m.serveur.boites.remove(&boite);
    m.ouvrir(A);
    m.vider();
    assert!(m.apps[A].disque.is_empty() && m.apps[A].coffre.is_empty());
    assert_eq!(m.moteur(A).sortante(&ik(2)), Some(Sortante::Abandonnee));
}

/// Demande en cours de création à l'arrêt : répondue « arrêtée », plus rien ne part.
#[test]
fn insister_ne_rappelle_pas_apres_fermeture() {
    let (mut m, ca, _) = Monde::vide();
    m.ouvrir(A);
    m.apps[A].depots = [Depot::Reseau].into();
    let d = m.creer(ca, false, "bob");
    m.file.push_back((A, Evenement::Fermer));
    m.vider();
    assert_eq!(m.apps[A].reponses[&d], Err(Erreur::Arretee(Statut::Fermee)));
    m.avancer(60_000);
    assert_eq!(m.apps[A].demandes_deposees, 1);
}

/// Coffre changé par un autre appareil : la demande dont le `S_conv` n'y est plus n'est plus
/// « en attente ».
#[test]
fn coffre_change_par_un_autre_appareil() {
    let (mut m, _boite, _cb) = Monde::demande(false, "bob");
    let coffre = vec![AuCoffre {
        ik: ik(2),
        s_conv: Zeroizing::new([7; 32]),
        contact: false,
    }];
    m.file.push_back((
        A,
        Evenement::CoffreChange {
            coffre,
            canaux: Vec::new(),
        },
    ));
    m.vider();
    assert_eq!(m.moteur(A).sortante(&ik(2)), None);
    assert_eq!(m.ecrire(A, "x", 5), Err(Erreur::ConversationInconnue));
    // Contact ajouté ailleurs, puis retiré.
    let coffre = vec![AuCoffre {
        ik: ik(3),
        s_conv: Zeroizing::new([8; 32]),
        contact: true,
    }];
    m.file.push_back((
        A,
        Evenement::CoffreChange {
            coffre,
            canaux: Vec::new(),
        },
    ));
    m.vider();
    assert!(m.moteur(A).avec(&ik(3)));
    m.file.push_back((
        A,
        Evenement::CoffreChange {
            coffre: vec![],
            canaux: Vec::new(),
        },
    ));
    m.vider();
    assert!(!m.moteur(A).avec(&ik(3)));
}

/// Demande remplacée par une nouvelle, puis abandonnée (boîte inconnue) : le `S_conv` de la
/// nouvelle reste au coffre, elle reste en attente.
#[test]
fn abandon_d_une_demande_remplacee_garde_le_s_conv_de_la_nouvelle() {
    let (mut m, boite1, _cb) = Monde::demande(false, "bob");
    let (_, ca2, _) = Monde::vide();
    let boite2 = *ca2.cles().boite();
    m.creer(ca2, false, "bob");
    m.tuer(A);
    m.serveur.boites.remove(&boite1);
    m.ouvrir(A);
    m.vider();
    assert!(!m.apps[A].disque.contains_key(&boite1));
    assert_eq!(s_conv_de(&m, A), Some(boite2));
    assert_eq!(m.moteur(A).sortante(&ik(2)), Some(Sortante::EnAttente));
}

// ------------------------------------------------------------ appels, blocage

fn sonne() -> Message {
    Message::AppelSonne {
        appel: [9; 16],
        video: false,
        pour: vec![1],
    }
}

impl Monde {
    fn appeler(&mut self, i: usize, message: Message) -> Result<Option<Id>, Erreur> {
        let ik = self.apps[i].ik_autre;
        let d = self.ev(i, |demande| Evenement::SignalerAppel {
            demande,
            ik,
            message: Box::new(message),
        });
        self.apps[i].reponses[&d]
    }

    fn bloquer(&mut self, i: usize) -> Result<Option<Id>, Erreur> {
        let ik = self.apps[i].ik_autre;
        let d = self.ev(i, |demande| Evenement::Bloquer {
            demande,
            ik,
            nom: String::new(),
        });
        self.apps[i].reponses[&d]
    }

    fn fermee(&self, boite: &IdBoite) -> bool {
        self.serveur.boites[boite].fermee
    }

    /// La conversation de `i` est effacée, son `S_conv` hors du coffre ; `mention` : « Tu as été
    /// bloqué » gardée au coffre ; sinon : l'autre est dans les bloqués.
    fn finie(&self, i: usize, mention: bool) {
        let a = &self.apps[i];
        assert!(a.disque.is_empty());
        assert_eq!(a.p4.mentions.len(), usize::from(mention));
        assert_eq!(a.p4.bloques.len(), usize::from(!mention));
        assert!(a.coffre.is_empty() && a.contacts.is_empty());
    }
}

/// Message d'appel : trame volatile, état rangé des deux côtés, rien de gardé par le serveur ;
/// les messages suivants passent encore.
#[test]
fn appel_par_trame_volatile() {
    let (mut m, boite) = Monde::nouveau();
    let (trames, ra, rb) = (m.trames(&boite), m.apps[A].rangements, m.apps[B].rangements);
    assert_eq!(m.appeler(A, sonne()), Ok(None));
    assert_eq!(m.apps[B].p4.appels, [(ik(1), sonne())]);
    assert!(m.apps[B].recus.is_empty());
    assert_eq!((m.serveur.volatiles, m.trames(&boite)), (1, trames));
    assert_eq!(
        (m.apps[A].rangements, m.apps[B].rangements),
        (ra + 1, rb + 1)
    );
    assert_eq!(m.disque(A, &boite)["envois"], json!([]));
    // L'état rangé a avancé des deux côtés : après un rechargement, A ne réutilise pas la clé
    // du message, et B refuse la même trame rejouée.
    m.tuer(A);
    m.ouvrir(A);
    assert_eq!(m.appeler(A, sonne()), Ok(None));
    assert_eq!(m.apps[B].p4.appels.len(), 2);
    m.tuer(B);
    m.ouvrir(B);
    let rejouee = [&[0x81][..], &boite, &[0; 8], &m.serveur.volatile].concat();
    m.envoyer_a(B, rejouee);
    m.vider();
    assert_eq!(m.apps[B].p4.appels.len(), 2);
    m.dire(A, B, "après l'appel");
    m.dire(B, A, "oui");
}

/// Hors ligne, ou conversation pas encore acceptée : le message d'appel ne part pas.
#[test]
fn appel_pas_maintenant() {
    let (mut m, _boite) = Monde::nouveau();
    m.hors_ligne(A);
    assert_eq!(m.appeler(A, sonne()), Err(Erreur::PasMaintenant));
    assert_eq!(m.serveur.volatiles, 0);

    let (mut m, _boite, _cb) = Monde::demande(false, "bob");
    assert_eq!(m.appeler(A, sonne()), Err(Erreur::PasMaintenant));

    // Plus un contact (retiré du coffre) : ni envoyé, ni reçu.
    let (mut m, _boite) = Monde::nouveau();
    let coffre = vec![AuCoffre {
        ik: ik(2),
        s_conv: Zeroizing::new(m.apps[A].coffre[0].1),
        contact: false,
    }];
    m.file.push_back((
        A,
        Evenement::CoffreChange {
            coffre,
            canaux: Vec::new(),
        },
    ));
    m.vider();
    assert_eq!(m.appeler(A, sonne()), Err(Erreur::PasMaintenant));
    assert_eq!(m.appeler(B, sonne()), Ok(None));
    assert!(m.apps[A].p4.appels.is_empty());
}

/// Raccroché ou refusé hors ligne, app tuée ensuite : déposé dès le réseau revenu, lu une fois par
/// l'autre, même absent à ce moment. Rien n'en reste dans la boîte d'envoi.
#[test]
fn dernier_mot_d_un_appel_confirme() {
    let (appel, gratuit, attente) = ([9; 16], false, true);
    for mot in [
        Message::AppelFin { appel, gratuit },
        Message::AppelRefus { appel, attente },
    ] {
        let (mut m, boite) = Monde::nouveau();
        m.hors_ligne(A);
        m.hors_ligne(B);
        assert!(m.appeler(A, mot.clone()).is_ok());
        m.tuer(A);
        m.ouvrir(A);
        m.en_ligne(A);
        assert_eq!(m.disque(A, &boite)["envois"], json!([]));
        assert!(m.apps[B].p4.appels.is_empty());
        m.en_ligne(B);
        assert_eq!(m.apps[B].p4.appels, [(ik(1), mot)]);
        assert!(m.apps[B].recus.is_empty());
        assert_eq!(m.serveur.volatiles, 0);
    }
}

/// App modifiée : une sonnerie déposée comme un message, donc lue des heures plus tard, ne sonne pas.
#[test]
fn sonnerie_deposee_ne_sonne_pas() {
    let (mut m, _boite) = Monde::nouveau();
    let e = Enveloppe {
        id: [7; 16],
        heure_ms: 0,
        regle: Regle::Desactive,
        message: sonne(),
    };
    m.demander(A, &encoder(&e).unwrap(), 5);
    assert!(m.apps[B].p4.appels.is_empty());
}

/// Trame volatile qui n'est pas un message d'appel, ou illisible : rien n'est remis, la
/// conversation continue.
#[test]
fn volatile_qui_n_est_pas_un_appel_ignoree() {
    let (mut m, boite) = Monde::nouveau();
    let texte = Message::Texte {
        x: "pas un appel".into(),
    };
    assert_eq!(m.appeler(A, texte), Ok(None));
    m.envoyer_a(
        B,
        [&[0x81][..], &boite, &[0; 8], &[3; TAILLE_TRAME]].concat(),
    );
    m.vider();
    assert!(m.apps[B].p4.appels.is_empty() && m.apps[B].recus.is_empty());
    assert_eq!(m.appeler(A, sonne()), Ok(None));
    assert_eq!(m.apps[B].p4.appels.len(), 1);
    m.dire(B, A, "toujours là");
}

/// Volatiles d'un contact pendant une écriture : au plus 64 attendent leur tour.
#[test]
fn volatiles_bornees_pendant_une_ecriture() {
    let (mut m, boite) = Monde::nouveau();
    m.hors_ligne(B);
    let trames: Vec<Vec<u8>> = (0..100)
        .map(|_| {
            assert_eq!(m.appeler(A, sonne()), Ok(None));
            m.serveur.volatile.clone()
        })
        .collect();
    m.apps[B].en_ligne = true;
    m.ev(B, |_| Evenement::ReseauRevenu);
    let ecrire = Evenement::Ecrire {
        demande: 0,
        ik: ik(1),
        donnees: Secret::new(b"en cours".to_vec()),
        minuteur: 5,
        retire: None,
    };
    m.file.push_back((B, ecrire));
    for t in trames {
        m.envoyer_a(B, [&[0x81][..], &boite, &[0; 8], &t].concat());
    }
    m.vider();
    assert_eq!(m.apps[B].p4.appels.len(), 64);
    m.dire(A, B, "suite");
}

/// Trame volatile d'une demande pas encore acceptée chez nous : ignorée.
#[test]
fn volatile_avant_acceptation_ignoree() {
    let (mut m, boite, cb) = Monde::demande(false, "bob");
    // Les trames de l'acceptation sont retenues : la volatile arrive avant elles.
    m.serveur.retenir = true;
    m.accepter(cb);
    assert_eq!(m.disque(A, &boite)["accepte"], false);
    assert_eq!(m.appeler(B, sonne()), Ok(None));
    assert!(m.apps[A].p4.appels.is_empty());
}

#[test]
fn relais_d_appel() {
    let (mut m, _boite) = Monde::nouveau();
    let d = m.ev(A, |demande| Evenement::Relais { demande, ik: ik(2) });
    let r = m.apps[A].p4.relais[&d].as_ref().ok().unwrap();
    assert_eq!(
        (r.urls.as_slice(), r.ttl_s),
        (&["turn:relais.example:3478".to_owned()][..], 60)
    );
    let d = m.ev(A, |demande| Evenement::Relais { demande, ik: ik(9) });
    assert!(m.apps[A].p4.relais[&d] == Err(Erreur::ConversationInconnue));
}

/// A bloque B : liste gardée, conversation effacée chez A, boîte fermée au serveur, liste
/// vidée ; B l'apprend aussitôt, efface et garde la mention.
#[test]
fn blocage_ferme_la_boite_et_efface_des_deux_cotes() {
    let (mut m, boite) = Monde::nouveau();
    assert_eq!(m.bloquer(A), Ok(None));
    assert!(m.fermee(&boite));
    m.finie(A, false);
    assert!(m.apps[A].p4.blocages.is_empty());
    m.finie(B, true);
    assert_eq!(m.apps[B].p4.mentions, [ik(1)]);
    for i in [A, B] {
        assert_eq!(m.ecrire(i, "x", 5), Err(Erreur::ConversationInconnue));
    }
    // Rien ne revient à l'ouverture suivante.
    for i in [A, B] {
        m.tuer(i);
        m.ouvrir(i);
    }
    assert_eq!(m.vues(FERMER), 1);
    m.finie(A, false);
    m.finie(B, true);
}

/// `S_conv` déjà hors du coffre (retiré ailleurs) : l'autre est bloqué au coffre tout de même.
#[test]
fn blocage_sans_s_conv_au_coffre_bloque_tout_de_meme() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(A);
    m.apps[A].coffre.clear();
    m.ouvrir(A);
    assert_eq!(m.bloquer(A), Ok(None));
    assert!(m.fermee(&boite));
    m.finie(A, false);
    assert_eq!(m.apps[A].p4.bloques, [ik(2)]);
}

/// Blocage décidé hors ligne : gardé, effacé ici tout de suite, rejoué à l'ouverture suivante
/// jusqu'à la réponse du serveur ; B, absent, l'apprend à son abonnement suivant.
#[test]
fn blocage_hors_ligne_rejoue_a_l_ouverture() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    m.hors_ligne(A);
    assert_eq!(m.bloquer(A), Ok(None));
    m.finie(A, false);
    assert_eq!(m.apps[A].p4.blocages.len(), 1);
    assert!(!m.fermee(&boite));
    m.tuer(A);
    m.apps[A].en_ligne = true;
    m.ouvrir(A);
    assert!(m.fermee(&boite));
    assert!(m.apps[A].p4.blocages.is_empty());
    m.finie(A, false);
    m.t += 100 * 24 * HEURE;
    m.ouvrir(B);
    m.finie(B, true);
}

/// Coupé entre la liste et l'effacement : à l'ouverture suivante la conversation est effacée
/// sans mention, la boîte fermée, et le blocage ne quitte la liste qu'ensuite.
#[test]
fn blocage_coupe_avant_l_effacement() {
    let (mut m, boite) = Monde::nouveau();
    m.hors_ligne(A);
    m.apps[A].issues = [Issue::Echec].into();
    assert_eq!(m.bloquer(A), Err(Erreur::Rangement));
    assert_eq!(
        (m.apps[A].disque.len(), m.apps[A].p4.blocages.len()),
        (1, 1)
    );
    // Effacement encore raté : la boîte est fermée, mais le blocage reste dans la liste tant
    // que la conversation est là, et la fermeture n'est pas prise pour un blocage subi.
    m.tuer(A);
    m.apps[A].en_ligne = true;
    m.apps[A].issues = [Issue::Echec].into();
    m.ouvrir(A);
    assert!(m.fermee(&boite));
    assert_eq!(
        (m.apps[A].disque.len(), m.apps[A].p4.blocages.len()),
        (1, 1)
    );
    assert!(m.apps[A].p4.mentions.is_empty());
    m.finie(B, true);
    m.tuer(A);
    m.ouvrir(A);
    m.finie(A, false);
    assert!(m.apps[A].p4.blocages.is_empty());
}

/// Deux « bloquer » de suite : une seule entrée dans la liste.
#[test]
fn bloquer_deux_fois_une_seule_entree() {
    let (mut m, _boite) = Monde::nouveau();
    m.hors_ligne(A);
    for _ in 0..2 {
        m.demande += 1;
        let e = Evenement::Bloquer {
            demande: m.demande,
            ik: ik(2),
            nom: String::new(),
        };
        m.file.push_back((A, e));
    }
    m.vider();
    assert_eq!(m.apps[A].p4.blocages.len(), 1);
    assert_eq!(m.apps[A].reponses[&m.demande], Ok(None));
}

/// Machine arrêtée pendant qu'un blocage s'écrit au coffre : la demande a sa réponse.
#[test]
fn bloquer_arrete_en_route_a_sa_reponse() {
    let (mut m, _boite) = Monde::nouveau();
    m.demande += 1;
    let (demande, ik) = (m.demande, ik(2));
    let nom = String::new();
    m.file
        .push_back((A, Evenement::Bloquer { demande, ik, nom }));
    while !m
        .file
        .iter()
        .any(|x| matches!(x.1, Evenement::CoffreEcrit { .. }))
    {
        let (i, e) = m.file.pop_front().unwrap();
        let cx = m.cx();
        let actions = m.apps[i].m.as_mut().unwrap().traiter(&cx, e);
        m.agir(i, actions);
    }
    m.file.clear();
    m.ev(A, |_| Evenement::Fermer);
    let r = m.apps[A].reponses.get(&demande);
    assert_eq!(r, Some(&Err(Erreur::Arretee(Statut::Fermee))));
}

/// Liste pas écrite : rien n'est bloqué, la conversation continue.
#[test]
fn blocage_pas_garde_rien_ne_change() {
    let (mut m, boite) = Monde::nouveau();
    m.apps[A].p4.blocages_rates = 1;
    assert_eq!(m.bloquer(A), Err(Erreur::Rangement));
    assert!(!m.fermee(&boite));
    m.dire(A, B, "encore là");
    assert_eq!(m.vues(FERMER), 0);
    // Le blocage peut être refait.
    assert_eq!(m.bloquer(A), Ok(None));
    assert!(m.fermee(&boite));
    m.finie(B, true);
}

/// Fermeture refusée pour un temps (limite) ou coupée : redemandée, sans rien rouvrir.
#[test]
fn fermeture_redemandee_jusqu_a_la_reponse() {
    for mode in [Retenue::Pleine, Retenue::Echec] {
        let (mut m, boite) = Monde::nouveau();
        m.retenir(FERMER, mode);
        assert_eq!(m.bloquer(A), Ok(None));
        m.avancer(10_000);
        assert!(m.vues(FERMER) > 2 && !m.fermee(&boite));
        assert_eq!(m.apps[A].p4.blocages.len(), 1);
        m.serveur.requetes.clear();
        m.avancer(60_000);
        assert!(m.fermee(&boite));
        assert!(m.apps[A].p4.blocages.is_empty());
        m.finie(A, false);
        m.finie(B, true);
    }
}

/// Mention pas écrite au coffre : la conversation reste, tout est refait à l'ouverture suivante.
#[test]
fn mention_pas_ecrite_refaite_a_l_ouverture() {
    let (mut m, _boite) = Monde::nouveau();
    m.apps[B].coffre_rate = 1;
    assert_eq!(m.bloquer(A), Ok(None));
    assert_eq!(
        (m.apps[B].disque.len(), m.apps[B].p4.mentions.len()),
        (1, 0)
    );
    m.tuer(B);
    m.ouvrir(B);
    m.finie(B, true);
}

/// Coffre pas écrit (hors ligne) : mention et blocage sont rejoués au retour du réseau et au
/// retour au premier plan, sans attendre l'ouverture suivante ; rien n'est refait deux fois.
#[test]
fn coffre_pas_ecrit_mention_et_blocage_rejoues_au_retour_du_reseau_et_au_premier_plan() {
    let retours: [fn() -> Evenement; 2] = [|| Evenement::ReseauRevenu, || Evenement::PremierPlan];
    for retour in retours {
        let (mut m, boite) = Monde::nouveau();
        m.apps[A].coffre_rate = 1;
        m.apps[B].coffre_rate = 1;
        assert_eq!(m.bloquer(A), Err(Erreur::Coffre));
        assert!(m.fermee(&boite));
        for i in [A, B] {
            assert_eq!(m.apps[i].disque.len(), 1);
            assert!(m.apps[i].p4.mentions.is_empty() && m.apps[i].p4.bloques.is_empty());
        }
        assert_eq!(m.apps[A].p4.blocages.len(), 1);
        // Coffre encore en panne : rien ne change, rien n'est perdu.
        m.apps[A].coffre_rate = 1;
        m.apps[B].coffre_rate = 1;
        for i in [A, B] {
            m.ev(i, |_| retour());
            assert_eq!(m.apps[i].disque.len(), 1);
        }
        for i in [A, B] {
            m.ev(i, |_| retour());
        }
        m.finie(A, false);
        m.finie(B, true);
        assert!(m.apps[A].p4.blocages.is_empty());
        // Plus rien à rejouer : le coffre n'est pas écrit une fois de plus.
        for i in [A, B] {
            m.ev(i, |_| retour());
        }
        m.finie(A, false);
        m.finie(B, true);
    }
}

/// Blocage dont le coffre n'a pas pu être écrit : rejoué à l'ouverture suivante.
#[test]
fn blocage_coffre_pas_ecrit_rejoue_a_l_ouverture() {
    let (mut m, _boite) = Monde::nouveau();
    m.apps[A].coffre_rate = 1;
    assert_eq!(m.bloquer(A), Err(Erreur::Coffre));
    assert_eq!((m.apps[A].disque.len(), m.apps[A].p4.bloques.len()), (1, 0));
    m.tuer(A);
    m.ouvrir(A);
    m.finie(A, false);
    assert!(m.apps[A].p4.blocages.is_empty());
}

fn conv(message: MessageConv) -> Vec<u8> {
    let e = EnveloppeConv {
        id: [9; 16],
        heure_ms: T0,
        regle: Regle::Desactive,
        message,
    };
    encoder_conv(&e).unwrap().to_vec()
}

fn fin() -> Vec<u8> {
    conv(MessageConv::Fin)
}

fn adieu() -> Vec<u8> {
    conv(MessageConv::Adieu)
}

/// Message `adieu` (compte de l'autre supprimé) ou `fin` (identité supprimée, D42-249) : remis à la discussion, puis
/// conversation finie, gardée `perdue` pour que ce qui reste soit lisible jusqu'à son heure. Discussion ou coffre pas
/// écrits, app arrêtée au milieu : rejoué.
#[test]
fn adieu_remis_puis_conversation_terminee() {
    let cas = [
        "en direct",
        "remise ratée",
        "coffre raté",
        "arrêt au milieu",
        "au retour",
    ];
    for (cas, dernier) in cas.into_iter().flat_map(|c| [(c, adieu()), (c, fin())]) {
        let (mut m, boite) = Monde::nouveau();
        m.dire(A, B, "avant");
        let deja = m.apps[B].recus.len();
        match cas {
            "remise ratée" => m.apps[B].remises_refusees = 1,
            "coffre raté" => m.apps[B].coffre_rate = 1,
            "arrêt au milieu" => m.apps[B].coffre_rate = 2,
            "au retour" => m.tuer(B),
            _ => {}
        }
        m.demander(A, &dernier, 5);
        match cas {
            "remise ratée" | "coffre raté" => {
                m.ev(B, |_| Evenement::ReseauRevenu);
            }
            "arrêt au milieu" => {
                m.tuer(B);
                m.apps[B].coffre_rate = 0;
                m.ouvrir(B);
            }
            "au retour" => m.ouvrir(B),
            _ => {}
        }
        let b = &m.apps[B];
        assert!(b.coffre.is_empty() && b.contacts.is_empty(), "{cas}");
        assert!(b.p4.mentions.is_empty() && b.p4.bloques.is_empty(), "{cas}");
        assert_eq!(b.p4.terminees, [ik(1)], "{cas}");
        assert!(b.recus[deja..].iter().any(|r| r.0 == dernier), "{cas}");
        assert_eq!(m.disque(B, &boite)["perdue"], json!(true), "{cas}");
        assert_eq!(m.ecrire(B, "x", 5), Err(Erreur::Perdue));
        // Rien ne revient à l'ouverture suivante.
        let n = m.apps[B].recus.len();
        m.tuer(B);
        m.ouvrir(B);
        assert_eq!(m.apps[B].recus.len(), n, "{cas}");
        assert_eq!(m.disque(B, &boite)["perdue"], json!(true), "{cas}");
    }
}

/// Blocage demandé pendant que le message `fin` attend son tour : le blocage l'emporte.
#[test]
fn message_de_fin_pendant_notre_blocage_reste_bloque() {
    let (mut m, boite) = Monde::nouveau();
    let abonnes = std::mem::take(&mut m.serveur.abonnes);
    m.demander(A, &fin(), 5);
    m.serveur.abonnes = abonnes;
    let ik = ik(1);
    let ecrire = Evenement::Ecrire {
        demande: 900,
        ik,
        donnees: Secret::new(enveloppe("x")),
        minuteur: 5,
        retire: None,
    };
    m.file.push_back((B, ecrire));
    let rang = m.serveur.boites[&boite].rang;
    m.pousser(boite, rang, None);
    let bloquer = Evenement::Bloquer {
        demande: 901,
        ik,
        nom: String::new(),
    };
    m.file.push_back((B, bloquer));
    m.vider();
    let b = &m.apps[B];
    assert!(b.disque.is_empty() && b.p4.terminees.is_empty());
    assert_eq!(b.p4.bloques, [ik]);
}

/// Boîte disparue du serveur sans annonce de fermeture (purgée) : conversation effacée,
/// « Conversation terminée », aucune mention « Tu as été bloqué ». Boîte encore là mais lecteurs
/// remplacés (autre appareil du compte) : rien n'est effacé.
#[test]
fn boite_inconnue_apres_purge_conversation_terminee_sans_mention() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    m.serveur.boites.remove(&boite);
    m.ouvrir(B);
    let b = &m.apps[B];
    assert!(b.disque.is_empty() && b.coffre.is_empty());
    assert!(b.p4.mentions.is_empty() && b.p4.bloques.is_empty());
    assert_eq!(b.p4.terminees, [ik(1)]);
    assert!(!m.moteur(B).avec(&ik(1)));
    assert_eq!(m.ecrire(B, "x", 5), Err(Erreur::ConversationInconnue));
    // Dit une fois : rien de plus à l'ouverture suivante.
    m.tuer(B);
    m.ouvrir(B);
    assert_eq!(m.apps[B].p4.terminees, [ik(1)]);
    assert!(m.apps[B].p4.mentions.is_empty());

    // Coffre pas écrit : rejoué au retour du réseau, toujours sans mention.
    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    m.serveur.boites.remove(&boite);
    m.apps[B].coffre_rate = 1;
    m.ouvrir(B);
    assert_eq!(
        (m.apps[B].disque.len(), m.apps[B].p4.terminees.len()),
        (1, 0)
    );
    m.ev(B, |_| Evenement::ReseauRevenu);
    let b = &m.apps[B];
    assert!(b.disque.is_empty() && b.coffre.is_empty() && b.p4.mentions.is_empty());
    assert_eq!(b.p4.terminees, [ik(1)]);

    // Fermée par l'autre (annonce) : mention, et pas « Conversation terminée ».
    let (mut m, _) = Monde::nouveau();
    assert_eq!(m.bloquer(A), Ok(None));
    m.finie(B, true);
    assert!(m.apps[B].p4.terminees.is_empty());

    let (mut m, boite) = Monde::nouveau();
    m.tuer(B);
    let lecture = m.apps[B].lecture(&boite);
    m.serveur
        .boites
        .get_mut(&boite)
        .unwrap()
        .lecteurs
        .remove(&lecture);
    m.ouvrir(B);
    assert_eq!(m.vues(LIRE_POINT), 1);
    assert_eq!(
        (m.apps[B].disque.len(), m.apps[B].p4.mentions.len()),
        (1, 0)
    );
    assert_eq!(m.apps[B].coffre.len(), 1);
}

/// Demande ratée dont le `S_conv` n'a pas pu quitter le coffre : plus « en attente », et le
/// retrait est rejoué à l'ouverture suivante.
#[test]
fn demande_ratee_retrait_du_coffre_rejoue() {
    let (mut m, ca, _) = Monde::vide();
    m.ouvrir(A);
    m.apps[A].depots = [Depot::Limite, Depot::Refus].into();
    let d = m.creer(ca, false, "bob");
    m.apps[A].coffre_rate = 1;
    m.avancer(1_000);
    assert_eq!(m.apps[A].reponses[&d], Err(Erreur::Refuse));
    assert_eq!((m.apps[A].coffre.len(), m.apps[A].disque.len()), (1, 1));
    assert_eq!(m.moteur(A).sortante(&ik(2)), None);
    assert_eq!(m.ecrire(A, "x", 5), Err(Erreur::ConversationInconnue));
    m.tuer(A);
    m.ouvrir(A);
    assert!(m.apps[A].coffre.is_empty() && m.apps[A].disque.is_empty());
    assert_eq!(m.moteur(A).sortante(&ik(2)), None);
}

/// Notre jeton de lecture n'est plus celui de la boîte (lecteurs remplacés par un autre appareil
/// du compte), ou n'est pas connu ici (retour par le point en attente, clés de la boîte seules) :
/// « boîte inconnue » n'est pas prise pour « fermée ». Lecteurs reposés, puis fermée ; B
/// l'apprend, en ligne comme absent.
#[test]
fn blocage_sans_jeton_de_lecture_valable_ferme_la_boite() {
    for absent in [false, true] {
        for sans_etat in [false, true] {
            let (mut m, boite) = Monde::nouveau();
            if absent {
                m.tuer(B);
            }
            let x = m.serveur.boites.get_mut(&boite).unwrap();
            if sans_etat {
                x.point = None;
                m.rouvrir(A);
                assert_eq!(m.apps[A].lecture(&boite), [0; 32]);
            } else {
                x.lecteurs.remove(&m.apps[A].lecture(&boite));
            }
            assert_eq!(m.bloquer(A), Ok(None));
            m.avancer(60_000);
            assert!(m.fermee(&boite));
            assert!(m.apps[A].p4.blocages.is_empty());
            m.finie(A, false);
            m.ouvrir(B);
            m.finie(B, true);
        }
    }
}

/// Serveur qui répond « inconnue » à la fermeture alors que la boîte est là : le blocage reste
/// dans la liste, redemandé de plus en plus rarement (60 s au plus), jamais en boucle.
#[test]
fn fermeture_toujours_inconnue_blocage_garde_sans_boucle() {
    let (mut m, boite) = Monde::nouveau();
    m.retenir(FERMER, Retenue::Inconnue);
    assert_eq!(m.bloquer(A), Ok(None));
    m.avancer(600_000);
    assert_eq!(m.apps[A].p4.blocages.len(), 1);
    assert!((8..=17).contains(&m.vues(FERMER)), "{}", m.vues(FERMER));
    m.serveur.requetes.clear();
    m.avancer(60_000);
    assert!(m.fermee(&boite) && m.apps[A].p4.blocages.is_empty());
}

/// Après « trou », un point en retard de deux époques sur celle que nous connaissons est refusé :
/// le bon est attendu.
#[test]
fn trou_point_borne_par_l_epoque_connue() {
    let (mut m, boite) = Monde::nouveau();
    let vieux = m.serveur.boites[&boite].point.clone();
    m.envoi(A, "actif", 5);
    m.avancer(HEURE + 60_000);
    let ep = m.epoque(B, &boite);
    assert_eq!(
        (vieux.as_ref().unwrap().0, m.point(&boite)),
        (ep - 2, Some(ep))
    );
    m.tuer(B);
    m.envoi(A, "perdu dans le trou", 5);
    m.purger(&boite);
    let vrai = std::mem::replace(&mut m.serveur.boites.get_mut(&boite).unwrap().point, vieux);
    m.ouvrir(B);
    m.avancer(10_000);
    assert_eq!((m.vues(CREER), m.epoque(B, &boite)), (0, ep));
    m.serveur.boites.get_mut(&boite).unwrap().point = vrai;
    m.avancer(60_000);
    assert_eq!(m.fois(B, "perdu dans le trou"), 1);
    m.dire(B, A, "de retour");
    m.dire(A, B, "bien");
}

/// Notre dernier point n'a pas pu être posé, tout est effacé par l'âge : celui d'une époque de
/// retard sert au retour, la conversation reprend.
#[test]
fn trou_dernier_point_jamais_pose() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(A);
    m.retenir(POSER_POINT, Retenue::Inconnue);
    m.envoi(B, "actif", 5);
    m.avancer(HEURE + 60_000);
    assert_eq!((m.epoque(B, &boite), m.point(&boite)), (3, Some(2)));
    m.tuer(B);
    m.serveur.requetes.clear();
    m.injecter(boite, vec![0; TAILLE_TRAME]);
    m.purger(&boite);
    m.ouvrir(B);
    assert_eq!(m.vues(CREER), 1);
    m.ouvrir(A);
    m.dire(B, A, "de retour");
    m.dire(A, B, "bien");
}

/// Conversation gardée `perdue` : à l'ouverture, le point est lu une fois ; fermée par l'autre,
/// la mention est gardée ; disparue, « Conversation terminée » ; encore là, rien ne change.
#[test]
fn perdue_apprend_a_l_ouverture_qu_elle_est_bloquee_ou_terminee() {
    for cas in ["bloquee", "terminee", "la"] {
        let (mut m, boite) = Monde::nouveau();
        m.tuer(B);
        let mut v = m.disque(B, &boite);
        v["perdue"] = true.into();
        m.apps[B].disque.get_mut(&boite).unwrap().1 = serde_json::to_vec(&v).unwrap();
        match cas {
            "bloquee" => assert_eq!(m.bloquer(A), Ok(None)),
            "terminee" => drop(m.serveur.boites.remove(&boite)),
            _ => {}
        }
        m.ouvrir(B);
        assert_eq!(m.vues(LIRE_POINT), 1);
        assert_eq!(m.apps[B].disque.is_empty(), cas != "la", "{cas}");
        assert_eq!(m.apps[B].p4.mentions.len(), usize::from(cas == "bloquee"));
        let terminees = m.apps[B].p4.terminees.len();
        assert_eq!(terminees, usize::from(cas == "terminee"));
    }
}

/// Conversation `perdue` chez A : elle ne compte plus comme « déjà en conversation » ; une
/// nouvelle, en attente puis acceptée, passe devant elle ; bloquer les efface toutes les deux.
#[test]
fn conversation_perdue_remplacee_par_une_nouvelle() {
    let (mut m, vieille) = Monde::nouveau();
    m.tuer(A);
    let mut v = m.disque(A, &vieille);
    v["perdue"] = true.into();
    m.apps[A].disque.get_mut(&vieille).unwrap().1 = serde_json::to_vec(&v).unwrap();
    m.apps[B].coffre.clear();
    m.apps[B].disque.clear();
    m.ouvrir(B);
    m.ouvrir(A);
    assert!(!m.moteur(A).avec(&ik(2)) && !m.moteur(A).en_conversation(&ik(2)));
    let [a, b] = [A, B].map(|i| IdentiteCompte::importer(&m.apps[i].identite).unwrap());
    let kp = key_package_compte(&b).unwrap();
    let (ca, w) = creer_conversation(&a, &kp, &ik(2)).unwrap();
    let cb = rejoindre_conversation(&b, &w, &ik(1)).unwrap();
    let neuve = *ca.cles().boite();
    m.creer(ca, false, "bob");
    // L'autre reste un contact du coffre : la demande en attente n'est pas une conversation.
    m.apps[A].coffre[0].2 = true;
    m.tuer(A);
    m.ouvrir(A);
    assert!(!m.moteur(A).avec(&ik(2)) && !m.moteur(A).en_conversation(&ik(2)));
    assert_eq!(m.moteur(A).sortante(&ik(2)), Some(Sortante::EnAttente));
    assert_eq!(m.ecrire(A, "x", 5), Err(Erreur::NonAcceptee));
    m.accepter(cb);
    assert!(m.moteur(A).avec(&ik(2)) && m.moteur(A).en_conversation(&ik(2)));
    m.dire(A, B, "de nouveau");
    m.dire(B, A, "oui");
    // La vieille n'est plus vérifiée : une fin de sa boîte ne dit rien de la nouvelle.
    let n = m.vues(LIRE_POINT);
    m.tuer(A);
    m.ouvrir(A);
    assert_eq!(m.vues(LIRE_POINT), n);
    assert_eq!(m.bloquer(A), Ok(None));
    assert!(m.fermee(&neuve) && m.fermee(&vieille));
    m.finie(A, false);
    assert!(m.apps[A].p4.blocages.is_empty());
}

fn enveloppe_de(id: u8, message: Message) -> Vec<u8> {
    let e = Enveloppe {
        id: [id; 16],
        heure_ms: T0,
        regle: Regle::Desactive,
        message,
    };
    encoder(&e).unwrap().to_vec()
}

/// Les messages renvoyés au retour de l'autre partent dans l'ordre où ils ont été écrits, déjà
/// déposés ou non.
#[test]
fn messages_renvoyes_dans_l_ordre_d_ecriture() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(A);
    m.envoi(B, "premier", 5);
    m.avancer(1);
    m.hors_ligne(B);
    m.envoi(B, "second", 5);
    m.purger(&boite);
    m.ouvrir(A);
    m.en_ligne(B);
    assert_eq!(m.textes(A), ["premier", "second"]);
}

/// De même à la même milliseconde, un « Dès lu » (sans copie parmi les récents) compris.
#[test]
fn messages_renvoyes_dans_l_ordre_a_la_meme_heure() {
    let (mut m, boite) = Monde::nouveau();
    m.tuer(A);
    m.envoi(B, "déposé", 5);
    m.hors_ligne(B);
    m.envoi(B, "dès lu", 1);
    m.envoi(B, "sept jours", 5);
    m.purger(&boite);
    m.ouvrir(A);
    m.en_ligne(B);
    assert_eq!(m.textes(A), ["déposé", "dès lu", "sept jours"]);
}

/// Un message supprimé ne part plus s'il attend encore, et ses copies en clair (modifications et
/// réactions comprises) quittent l'état gardé ; un message modifié garde sa place, avec le
/// nouveau texte.
#[test]
fn message_oublie_quitte_la_boite_d_envoi() {
    let (mut m, boite) = Monde::nouveau();
    let texte = |x: &str| Message::Texte { x: x.into() };
    let modif = |cible: u8, x: &str| Message::Modif {
        cible: [cible; 16],
        x: x.into(),
    };
    m.demander(A, &enveloppe_de(1, texte("déjà lu")), 5);
    m.tuer(B);
    m.demander(A, &enveloppe_de(4, texte("ancien texte")), 5);
    m.demander(A, &enveloppe_de(5, modif(4, "entre deux")), 5);
    m.hors_ligne(A);
    m.demander(A, &enveloppe_de(2, texte("à supprimer")), 5);
    m.demander(A, &enveloppe_de(3, modif(2, "à supprimer aussi")), 5);
    let clairs = |m: &Monde| {
        let g = Conv::de_json(&m.disque(A, &boite)).unwrap();
        let l = g.envois.iter().chain(&g.recents);
        let l = l.filter_map(|e| e.clair.as_ref());
        l.map(|c| String::from_utf8(c.to_vec()).unwrap())
            .collect::<String>()
    };
    assert!(clairs(&m).contains("à supprimer aussi"));
    let oublier = |m: &mut Monde, ids: Vec<Id>, par: Option<Vec<u8>>| {
        let ik = m.apps[A].ik_autre;
        let par = par.map(Secret::new);
        let d = m.ev(A, |demande| Evenement::Oublier {
            demande,
            ik,
            ids,
            par,
        });
        assert_eq!(m.apps[A].reponses[&d], Ok(None));
    };
    oublier(&mut m, vec![[1; 16], [2; 16]], None);
    let neuf = enveloppe_de(4, texte("nouveau texte"));
    oublier(&mut m, vec![[4; 16]], Some(neuf.clone()));
    let c = clairs(&m);
    for parti in ["déjà lu", "à supprimer", "ancien texte", "entre deux"] {
        assert!(!c.contains(parti), "{parti} encore gardé");
    }
    // B revient par le point : seul le message modifié lui arrive, avec son nouveau texte.
    let deja = m.apps[B].recus.len();
    m.purger(&boite);
    m.ouvrir(B);
    m.en_ligne(A);
    let recus: Vec<Vec<u8>> = m.apps[B].recus[deja..]
        .iter()
        .map(|r| r.0.clone())
        .collect();
    assert_eq!(recus, [neuf]);
    m.dire(A, B, "ensuite");
}

/// La réponse à une question part avec elle.
#[test]
fn reponse_oubliee_avec_sa_question() {
    let (mut m, boite) = Monde::nouveau();
    let e = EnveloppeConv {
        id: [7; 16],
        heure_ms: T0,
        regle: Regle::Desactive,
        message: MessageConv::QuestionReponse {
            cible: [8; 16],
            x: "à la gare".into(),
        },
    };
    m.demander(A, &encoder_conv(&e).unwrap(), 5);
    let gardee = |m: &Monde| {
        let g = Conv::de_json(&m.disque(A, &boite)).unwrap();
        let l = g.envois.iter().chain(&g.recents);
        let mut l = l.filter_map(|e| e.clair.as_ref());
        l.any(|c| String::from_utf8_lossy(c).contains("à la gare"))
    };
    assert!(gardee(&m));
    let ik = m.apps[A].ik_autre;
    m.ev(A, |demande| Evenement::Oublier {
        demande,
        ik,
        ids: vec![[8; 16]],
        par: None,
    });
    assert!(!gardee(&m));
}

/// Pendant un retour par le point, la file attend, mais un message supprimé part tout de suite
/// de l'état gardé.
#[test]
fn message_oublie_pendant_un_retour() {
    let (mut m, boite) = Monde::nouveau();
    m.serveur.perdre_depots = true;
    let e = enveloppe_de(2, Message::Texte { x: "secret".into() });
    m.demander(B, &e, 5);
    m.tuer(B);
    m.serveur.perdre_depots = false;
    m.envoi(A, "pendant l'absence", 5);
    m.purger(&boite);
    m.retenir(LIRE_POINT, Retenue::Attente);
    m.ouvrir(B);
    let ik = m.apps[B].ik_autre;
    let d = m.ev(B, |demande| Evenement::Oublier {
        demande,
        ik,
        ids: vec![[2; 16]],
        par: None,
    });
    assert_eq!(m.apps[B].reponses[&d], Ok(None));
    m.lacher(LIRE_POINT);
    assert!(m.apps[A].recus.is_empty());
    m.dire(B, A, "revenu");
}

/// Serveur menteur : trame illisible au plus grand rang, tout le reste suit pourtant, une fois la boîte réabonnée.
#[test]
fn curseur_menteur_ne_rend_pas_la_conversation_muette() {
    let (mut m, boite) = Monde::nouveau();
    let rang: u64 = (1 << 53) - 1;
    let trame = [&[0x81][..], &boite, &rang.to_be_bytes(), &[3; TAILLE_TRAME]].concat();
    m.envoyer_a(B, trame);
    m.vider();
    m.envoi(A, "un", 5);
    m.tuer(B);
    m.envoi(A, "deux", 5);
    m.ouvrir(B);
    m.envoi(A, "trois", 5);
    assert_eq!(m.textes(B), ["un", "deux", "trois"]);
}

/// Message livré comme volatile (rang 0) : refusé sans user sa clé, il se lit à son vrai rang.
#[test]
fn message_livre_comme_volatile_pas_perdu() {
    let (mut m, boite) = Monde::nouveau();
    m.serveur.retenir = true;
    m.envoi(A, "important", 5);
    let trames = &m.serveur.boites[&boite].trames;
    let trame = trames.values().next_back().unwrap().clone();
    m.envoyer_a(B, [&[0x81][..], &boite, &[0; 8], &trame].concat());
    m.vider();
    m.serveur.retenir = false;
    m.liberer();
    m.tuer(B);
    m.ouvrir(B);
    m.dire(A, B, "suivant");
    assert_eq!(m.textes(B), ["important", "suivant"]);
}

/// Sonnerie retenue par le serveur : une minute après, elle est dite trop vieille.
#[test]
fn sonnerie_retenue_ne_sonne_pas() {
    // `en_ligne` laisse passer une minute.
    for (attente, tardifs) in [(0, 0), (1, 1)] {
        let (mut m, boite) = Monde::nouveau();
        m.hors_ligne(B);
        assert_eq!(m.appeler(A, sonne()), Ok(None));
        m.avancer(attente);
        m.en_ligne(B);
        let trame = [&[0x81][..], &boite, &[0; 8], &m.serveur.volatile].concat();
        m.envoyer_a(B, trame);
        m.vider();
        let p = &m.apps[B].p4;
        assert_eq!((p.appels.len(), p.tardifs), (1, tardifs));
    }
}

/// Trames qui se suivent dans un dépôt : chacune annonce sa taille.
fn couper(mut m: &[u8]) -> Vec<Vec<u8>> {
    let mut l = vec![];
    while !m.is_empty() {
        let (t, reste) = m.split_at(taille4(m[4]));
        l.push(t.to_vec());
        m = reste;
    }
    l
}

// ------------------------------------------------------------ serveur menteur

/// Message retenu par le serveur, signaux d'appel remis avant lui : il se lit quand même.
#[test]
fn message_retenu_lu_apres_des_signaux() {
    for (n, lus) in [(0, 1), (5, 1), (200, 1)] {
        let (mut m, boite) = Monde::nouveau();
        m.serveur.retenir = true;
        let id = m.envoi(A, "important", 5);
        for _ in 0..n {
            assert_eq!(m.appeler(A, sonne()), Ok(None));
        }
        assert_eq!(m.apps[B].p4.appels.len(), n);
        m.serveur.retenir = false;
        m.liberer();
        m.avancer(2 * HEURE);
        m.dire(A, B, "suivant");
        m.tuer(B);
        m.ouvrir(B);
        assert_eq!(m.fois(B, "important"), lus, "{n} signaux");
        assert_eq!(m.remise(A, &id), Remise::Depose);
        assert_eq!(m.trames(&boite) as u64, m.disque(B, &boite)["curseur"]);
    }
}

/// Dépôt refusé pour l'instant (trop de demandes), signaux partis entre-temps : le message
/// redéposé se lit.
#[test]
fn message_redepose_lu_apres_des_signaux() {
    for (n, lus) in [(0, 1), (8, 1)] {
        let (mut m, _boite) = Monde::nouveau();
        m.serveur.refus = Some(4);
        m.envoi(A, "refusé puis redéposé", 5);
        for _ in 0..n {
            assert_eq!(m.appeler(A, sonne()), Ok(None));
        }
        m.serveur.refus = None;
        m.avancer(HEURE);
        assert_eq!(m.fois(B, "refusé puis redéposé"), lus, "{n} signaux");
    }
}

/// Des appels, même sans un mot écrit, renouvellent les clés MLS : un état volé une fois n'ouvre
/// pas les clés de tous les appels suivants.
#[test]
fn appels_seuls_renouvellent_les_cles() {
    for (ecrit, avance) in [(false, true), (true, true)] {
        let (mut m, boite) = Monde::nouveau();
        // Les mises à jour dues à l'acceptation passent d'abord.
        m.avancer(48 * HEURE);
        let avant = m.epoque(A, &boite);
        for _ in 0..10 {
            assert_eq!(m.appeler(A, sonne()), Ok(None));
            assert_eq!(m.appeler(B, sonne()), Ok(None));
            if ecrit {
                m.envoi(A, "a", 5);
            }
            m.avancer(24 * HEURE);
        }
        assert_eq!(m.epoque(A, &boite) > avant, avance);
    }
}

/// Plus de 1 000 signaux jamais remis (contact hors ligne) : la suite se lit.
#[test]
fn mille_signaux_jetes_la_suite_reste_lisible() {
    for (n, lus) in [(1001, 1)] {
        let (mut m, _boite) = Monde::nouveau();
        m.hors_ligne(B);
        for _ in 0..n {
            assert_eq!(m.appeler(A, sonne()), Ok(None));
        }
        m.en_ligne(B);
        m.envoi(A, "après", 5);
        assert_eq!(m.fois(B, "après"), lus, "{n} signaux");
    }
}

// ------------------------------------------------------------ base des boîtes perdue (disque mort)

impl Monde {
    /// Le serveur repart d'une base neuve ; toutes les connexions tombent.
    fn perdre_la_base(&mut self) {
        self.serveur.base[0] += 1;
        self.serveur.boites.clear();
        for i in 0..self.apps.len() {
            self.couper(i, 1006);
        }
        self.vider();
    }

    /// Message (enveloppe d'`id`) de `i` ; reçu par `j` autant de fois qu'annoncé.
    fn message(&mut self, i: usize, id: u8, texte: &str) {
        let e = Enveloppe {
            id: [id; 16],
            heure_ms: T0,
            regle: Regle::Desactive,
            message: Message::Texte { x: texte.into() },
        };
        self.demander(i, &encoder(&e).unwrap(), 5);
    }

    /// Identifiants des messages reçus par `i`, dans l'ordre.
    fn ids(&self, i: usize) -> Vec<u8> {
        let l = self.apps[i].recus.iter();
        l.map(|(d, _)| decoder(d).unwrap().id[0]).collect()
    }

    /// Conversation gardée des deux côtés, contact et `S_conv` au coffre, rien de dit fini.
    fn intacte(&self, boite: &IdBoite) {
        for i in [A, B] {
            assert!(self.apps[i].p4.terminees.is_empty(), "terminée chez {i}");
            assert_eq!(self.disque(i, boite)["perdue"], false);
            assert!(!self.apps[i].coffre.is_empty());
        }
    }
}

/// Les deux apps connectées : la boîte est recréée une seule fois, rien n'est perdu ni redit, et la
/// conversation continue dans les deux sens, mises à jour comprises.
#[test]
fn base_perdue_la_boite_est_recreee_et_la_conversation_continue() {
    let (mut m, boite) = Monde::nouveau();
    m.message(A, 1, "avant");
    m.message(B, 2, "avant");
    let creees = m.serveur.creees;
    m.perdre_la_base();
    m.avancer(2 * MINUTE);
    m.intacte(&boite);
    assert_eq!(m.serveur.creees, creees + 1);
    m.message(A, 3, "après");
    m.message(B, 4, "après");
    assert_eq!((m.ids(B), m.ids(A)), (vec![1, 3], vec![2, 4]));
    let ep = m.epoque(A, &boite);
    m.avancer(2 * HEURE);
    assert!(m.epoque(A, &boite) > ep && m.epoque(A, &boite) == m.epoque(B, &boite));
    assert_eq!(m.point(&boite), Some(m.epoque(A, &boite)));
    // Même base ensuite : rien n'est refait.
    let (creees, connexions) = (m.serveur.creees, m.apps[A].connexions);
    m.couper(A, 1006);
    m.avancer(2 * MINUTE);
    assert_eq!(
        (m.serveur.creees, m.apps[A].connexions),
        (creees, connexions + 1)
    );
    m.message(B, 5, "encore");
    assert_eq!(m.ids(A), [2, 4, 5]);
}

/// B éteint : ce qui l'attendait au serveur est redéposé par A ; l'app de A rouverte au milieu
/// reprend.
#[test]
fn base_perdue_les_messages_en_attente_sont_redeposes() {
    let (mut m, boite) = Monde::nouveau();
    m.message(A, 1, "lu");
    m.hors_ligne(B);
    m.message(A, 2, "en attente");
    m.sans_jeton = true;
    m.perdre_la_base();
    m.avancer(2 * MINUTE);
    assert!(m.serveur.boites.is_empty());
    m.message(A, 3, "écrit sans boîte");
    m.tuer(A);
    m.sans_jeton = false;
    m.ouvrir(A);
    m.avancer(MINUTE);
    m.en_ligne(B);
    m.intacte(&boite);
    assert_eq!(m.ids(B), [1, 2, 3]);
    m.message(B, 4, "bien reçu");
    assert_eq!(m.ids(A), [4]);
}

/// A et B recréent la boîte en même temps : elle n'est créée qu'une fois.
#[test]
fn base_perdue_les_deux_recreent_en_meme_temps() {
    let (mut m, boite) = Monde::nouveau();
    m.retenir(CREER, Retenue::Attente);
    let creees = m.serveur.creees;
    m.perdre_la_base();
    m.avancer(MINUTE);
    assert_eq!(m.serveur.en_attente.len(), 2);
    m.lacher(CREER);
    m.avancer(MINUTE);
    assert_eq!(m.serveur.creees, creees + 1);
    m.message(A, 1, "a");
    m.message(B, 2, "b");
    assert_eq!((m.ids(B), m.ids(A)), (vec![1], vec![2]));
    m.intacte(&boite);
}

/// Réserve de jetons vide des heures, coupures : rien n'est effacé, la boîte est recréée ensuite.
#[test]
fn base_perdue_sans_jeton_attend_sans_rien_effacer() {
    let (mut m, boite) = Monde::nouveau();
    m.sans_jeton = true;
    m.perdre_la_base();
    for _ in 0..5 {
        m.avancer(HEURE);
        m.couper(A, 1006);
    }
    // L'attente double : pas un jeton demandé sans fin.
    assert!(m.apps[B].jetons < 20, "{}", m.apps[B].jetons);
    m.intacte(&boite);
    m.sans_jeton = false;
    m.avancer(2 * HEURE);
    m.message(A, 1, "a");
    assert_eq!(m.ids(B), [1]);
}

/// B absent pendant que A renouvelait ses clés, puis la base perdue : B revient par le point que A
/// repose, et rien de ce que B avait écrit n'est perdu.
#[test]
fn base_perdue_celui_qui_avait_du_retard_revient_par_le_point() {
    let (mut m, boite) = Monde::nouveau();
    m.hors_ligne(B);
    for n in 0..4 {
        m.message(A, n, "a");
        m.avancer(HEURE);
    }
    m.message(B, 10, "écrit hors ligne");
    m.hors_ligne(A);
    m.perdre_la_base();
    // B revient le premier : A ne peut plus lire ce qu'il dépose.
    m.en_ligne(B);
    m.en_ligne(A);
    m.avancer(2 * HEURE);
    m.intacte(&boite);
    assert_eq!(m.epoque(A, &boite), m.epoque(B, &boite));
    assert_eq!(m.ids(A), [10]);
    // Les messages des deux dernières époques sont redéposés, les plus vieux sont perdus.
    assert_eq!(m.ids(B).last(), Some(&3));
    m.message(A, 20, "a");
    m.message(B, 21, "b");
    assert_eq!((m.ids(B).last(), m.ids(A)), (Some(&20), vec![10, 21]));
}

/// Demande pas encore acceptée : sa boîte est recréée, elle n'est pas abandonnée.
#[test]
fn base_perdue_la_demande_en_cours_reste_acceptable() {
    let (mut m, boite, cb) = Monde::demande(false, "bob");
    m.perdre_la_base();
    m.avancer(MINUTE);
    assert_eq!(m.moteur(A).sortante(&ik(2)), Some(Sortante::EnAttente));
    m.accepter(cb);
    assert_eq!(m.apps[A].contacts, [(ik(2), "bob".to_owned(), false)]);
    m.message(A, 1, "a");
    m.message(B, 2, "b");
    assert_eq!((m.ids(B), m.ids(A)), (vec![1], vec![2]));
    m.intacte(&boite);
}

/// Conversation déjà perdue, son fil encore lisible : la boîte inconnue d'une base neuve ne la
/// termine pas.
#[test]
fn base_perdue_un_fil_perdu_reste_lisible() {
    let (mut m, boite, _) = Monde::sans_point();
    m.ouvrir(B);
    m.avancer(8 * 24 * HEURE);
    assert_eq!(m.disque(B, &boite)["perdue"], true);
    m.perdre_la_base();
    m.tuer(B);
    m.ouvrir(B);
    m.avancer(MINUTE);
    assert!(m.apps[B].p4.terminees.is_empty() && m.apps[B].disque.contains_key(&boite));
}

/// Un serveur qui change d'identifiant à chaque connexion, boîtes gardées : rien d'effacé, de redit
/// ni de recréé.
#[test]
fn base_annoncee_neuve_a_tort_rien_ne_change() {
    let (mut m, boite) = Monde::nouveau();
    let creees = m.serveur.creees;
    for n in 0..5 {
        m.message(A, n, "a");
        m.message(B, 10 + n, "b");
        m.serveur.base[0] += 1;
        m.couper(A, 1006);
        m.couper(B, 1006);
        m.avancer(2 * MINUTE);
    }
    m.intacte(&boite);
    assert_eq!(
        (m.ids(B), m.ids(A)),
        (vec![0, 1, 2, 3, 4], vec![10, 11, 12, 13, 14])
    );
    assert_eq!(m.serveur.creees, creees);
}

/// Même base, boîte disparue (purgée) : la conversation est finie.
#[test]
fn boite_disparue_de_la_meme_base_conversation_terminee() {
    let (mut m, boite) = Monde::nouveau();
    m.serveur.boites.remove(&boite);
    m.couper(A, 1006);
    m.avancer(MINUTE);
    assert_eq!(m.apps[A].p4.terminees, [ik(2)]);
    assert!(!m.apps[A].disque.contains_key(&boite));
}
