// Banc d'essai du transport : fausses connexions, horloge simulée, faux état gardé. Chaque appel à
// `Transport::traiter` est noté (heure, tirage, état gardé changé, événement, actions) sous la
// forme de engine/vectors/client-transport-v1.json.
#![allow(dead_code)]
use serde_json::{Map, Value, json};
use shhdrop_messagerie::protocole::{Code, Id, IdBoite, Jeton};
use shhdrop_messagerie::{
    Action, Contexte, Conv, Envoi, Erreur, Etape, Evenement, Garde, Issue, Raison, Resultat,
    Signal, Transport,
};
use std::collections::{BTreeSet, VecDeque};

pub const BOITE: IdBoite = [0xb1; 16];
pub const LECTURE: Jeton = [0xd1; 32];
pub const ECRITURE: Jeton = [0xe1; 32];
pub const ID: Id = [0xaa; 16];
pub const ID2: Id = [0xbb; 16];
/// Horloge de l'appareil au départ (l'horloge monotone part de 0).
pub const DEPART: u64 = 1_800_000_000_000;

pub fn t1() -> Vec<u8> {
    vec![0x71; 4140]
}
pub fn t2() -> Vec<u8> {
    vec![0x72; 4140]
}

pub fn cat(parts: &[&[u8]]) -> Vec<u8> {
    parts.concat()
}
pub fn en_trame(boite: &IdBoite, rang: u64, t: &[u8]) -> Vec<u8> {
    cat(&[&[0x81], boite, &rang.to_be_bytes(), t])
}
pub fn en_accuse(id: &Id, premier: u64) -> Vec<u8> {
    cat(&[&[0x82], id, &premier.to_be_bytes()])
}
pub fn en_refus(id: &Id, code: u8) -> Vec<u8> {
    cat(&[&[0x83], id, &[code]])
}
/// `0x85` : rang jamais dépassé.
pub fn en_boite(t: u8, boite: &IdBoite) -> Vec<u8> {
    if t == 0x85 {
        return a_jour(boite, (1 << 53) - 1);
    }
    cat(&[&[t], boite])
}
pub fn a_jour(boite: &IdBoite, rang: u64) -> Vec<u8> {
    cat(&[&[0x85], boite, &rang.to_be_bytes()])
}
pub fn un_envoi(id: Id, trames: Vec<Vec<u8>>) -> Envoi {
    Envoi {
        id,
        trames,
        depuis: DEPART,
        echeance: DEPART + 3_600_000,
        epoque: 1,
        clair: None,
        minuteur: 3,
        profil: false,
        retire: None,
    }
}

// ----------------------------------------------------------------- octets des vecteurs

/// Hex minuscule ; une suite de 8 octets égaux ou plus s'écrit `xx*n` ; morceaux séparés par une
/// espace.
pub fn h(b: &[u8]) -> String {
    let mut morceaux = Vec::new();
    let mut lit = String::new();
    let mut i = 0;
    while i < b.len() {
        let n = b[i..].iter().take_while(|x| **x == b[i]).count();
        if n >= 8 {
            if !lit.is_empty() {
                morceaux.push(std::mem::take(&mut lit));
            }
            morceaux.push(format!("{:02x}*{n}", b[i]));
        } else {
            lit.extend((0..n).map(|_| format!("{:02x}", b[i])));
        }
        i += n;
    }
    if !lit.is_empty() {
        morceaux.push(lit);
    }
    morceaux.join(" ")
}

pub fn de_h(s: &str) -> Vec<u8> {
    let mut b = Vec::new();
    for m in s.split_whitespace() {
        match m.split_once('*') {
            Some((x, n)) => {
                let x = u8::from_str_radix(x, 16).expect("octet");
                b.resize(b.len() + n.parse::<usize>().expect("nombre"), x);
            }
            None => {
                assert!(m.len().is_multiple_of(2), "hex de longueur impaire");
                b.extend(
                    (0..m.len())
                        .step_by(2)
                        .map(|i| u8::from_str_radix(&m[i..i + 2], 16).expect("hex")),
                );
            }
        }
    }
    b
}

fn tab<const N: usize>(v: &Value) -> [u8; N] {
    de_h(v.as_str().expect("octets"))
        .try_into()
        .expect("taille")
}
fn n(v: &Value) -> u64 {
    v.as_u64().expect("entier")
}

// ----------------------------------------------------------------- JSON des événements et des actions

fn issue(i: Issue) -> &'static str {
    match i {
        Issue::Ok => "ok",
        Issue::Echec => "echec",
        Issue::Reseau => "reseau",
        Issue::Conflit => "conflit",
    }
}

pub fn json_evenement(e: &Evenement) -> Value {
    match e {
        Evenement::Fichier { .. } => panic!("{SANS_FICHIER}"),
        Evenement::Lister { .. } | Evenement::PrendrePlace { .. } | Evenement::Canal { .. } => {
            panic!("aucun groupe ni canal ici")
        }
        Evenement::Abonner {
            boite,
            lecture,
            depuis,
        } => {
            json!({ "type": "abonner", "boite": h(boite), "lecture": h(lecture), "depuis": depuis })
        }
        Evenement::Envoyer { boite, id } => {
            json!({ "type": "envoyer", "boite": h(boite), "id": h(id) })
        }
        Evenement::Oublier { boite } => json!({ "type": "oublier", "boite": h(boite) }),
        Evenement::Volatil { boite, trame } => {
            json!({ "type": "volatil", "boite": h(boite), "trame": h(trame) })
        }
        Evenement::Creer {
            id,
            ecriture,
            lecteurs,
            jeton,
        } => json!({
            "type": "creer", "id": h(id), "ecriture": h(ecriture),
            "lecteurs": lecteurs.iter().map(|l| h(l)).collect::<Vec<_>>(), "jeton": h(jeton),
        }),
        Evenement::Relire { boites } => {
            json!({ "type": "relire", "boites": boites.iter().map(|b| h(b)).collect::<Vec<_>>() })
        }
        Evenement::PoserPoint {
            id,
            ecriture,
            membre: _,
            point,
        } => {
            json!({ "type": "poser_point", "id": h(id), "ecriture": h(ecriture), "point": h(point) })
        }
        Evenement::Deposer {
            id,
            ecriture,
            membre: _,
            trames,
            retire: _,
        } => {
            let trames: Vec<String> = trames.iter().map(|t| h(t)).collect();
            json!({ "type": "deposer", "id": h(id), "ecriture": h(ecriture), "trames": trames })
        }
        Evenement::LireMorceau {
            id, ecriture, n, ..
        } => {
            json!({ "type": "lire_morceau", "id": h(id), "ecriture": h(ecriture), "n": n })
        }
        Evenement::LirePoint { id, ecriture, .. } => {
            json!({ "type": "lire_point", "id": h(id), "ecriture": h(ecriture) })
        }
        Evenement::Relais { id, boite } => {
            json!({ "type": "relais", "id": h(id), "boite": h(boite) })
        }
        Evenement::FermerBoite { id, boite, lecture } => {
            json!({ "type": "fermer_boite", "id": h(id), "boite": h(boite), "lecture": h(lecture) })
        }
        Evenement::Ouverte { connexion } => json!({ "type": "ouverte", "connexion": connexion }),
        Evenement::Recu { connexion, octets } => {
            json!({ "type": "recu", "connexion": connexion, "octets": h(octets) })
        }
        Evenement::Fermee { connexion, code } => {
            json!({ "type": "fermee", "connexion": connexion, "code": code })
        }
        Evenement::Heure => json!({ "type": "heure" }),
        Evenement::ReseauRevenu => json!({ "type": "reseau_revenu" }),
        Evenement::ArrierePlan => json!({ "type": "arriere_plan" }),
        Evenement::PremierPlan => json!({ "type": "premier_plan" }),
        Evenement::Fait { etape, issue: i } => {
            json!({ "type": "fait", "etape": etape, "issue": issue(*i) })
        }
        Evenement::Fermer => json!({ "type": "fermer" }),
    }
}

/// Lecture d'un événement du fichier de vecteurs, écrite à part de `json_evenement`.
pub fn evenement_de(v: &Value) -> Evenement {
    let s = |k: &str| v[k].as_str().expect("chaîne");
    match s("type") {
        "abonner" => Evenement::Abonner {
            boite: tab(&v["boite"]),
            lecture: tab(&v["lecture"]),
            depuis: n(&v["depuis"]),
        },
        "envoyer" => Evenement::Envoyer {
            boite: tab(&v["boite"]),
            id: tab(&v["id"]),
        },
        "oublier" => Evenement::Oublier {
            boite: tab(&v["boite"]),
        },
        "volatil" => Evenement::Volatil {
            boite: tab(&v["boite"]),
            trame: de_h(s("trame")),
        },
        "creer" => Evenement::Creer {
            id: tab(&v["id"]),
            ecriture: tab(&v["ecriture"]),
            lecteurs: v["lecteurs"]
                .as_array()
                .expect("liste")
                .iter()
                .map(tab)
                .collect(),
            jeton: de_h(s("jeton")),
        },
        "poser_point" => Evenement::PoserPoint {
            membre: None,
            id: tab(&v["id"]),
            ecriture: tab(&v["ecriture"]),
            point: de_h(s("point")),
        },
        "deposer" => Evenement::Deposer {
            membre: None,
            id: tab(&v["id"]),
            ecriture: tab(&v["ecriture"]),
            trames: (v["trames"].as_array().unwrap().iter())
                .map(|t| de_h(t.as_str().unwrap()))
                .collect(),
            retire: None,
        },
        "lire_point" => Evenement::LirePoint {
            membre: None,
            id: tab(&v["id"]),
            ecriture: tab(&v["ecriture"]),
        },
        "relais" => Evenement::Relais {
            id: tab(&v["id"]),
            boite: tab(&v["boite"]),
        },
        "fermer_boite" => Evenement::FermerBoite {
            id: tab(&v["id"]),
            boite: tab(&v["boite"]),
            lecture: tab(&v["lecture"]),
        },
        "ouverte" => Evenement::Ouverte {
            connexion: n(&v["connexion"]),
        },
        "recu" => Evenement::Recu {
            connexion: n(&v["connexion"]),
            octets: de_h(s("octets")),
        },
        "fermee" => Evenement::Fermee {
            connexion: n(&v["connexion"]),
            code: u16::try_from(n(&v["code"])).expect("code"),
        },
        "heure" => Evenement::Heure,
        "reseau_revenu" => Evenement::ReseauRevenu,
        "arriere_plan" => Evenement::ArrierePlan,
        "premier_plan" => Evenement::PremierPlan,
        "fait" => Evenement::Fait {
            etape: n(&v["etape"]),
            issue: match s("issue") {
                "ok" => Issue::Ok,
                "echec" => Issue::Echec,
                "reseau" => Issue::Reseau,
                "conflit" => Issue::Conflit,
                x => panic!("issue inconnue : {x}"),
            },
        },
        "fermer" => Evenement::Fermer,
        x => panic!("événement inconnu : {x}"),
    }
}

fn raison(r: Raison) -> &'static str {
    match r {
        Raison::Boite => "boite",
        Raison::Trame => "trame",
    }
}

const SANS_FICHIER: &str = "aucun fichier dans ces scénarios";

/// Mêmes mots que les erreurs du site (`conflit` y est `autre_onglet`).
fn erreur(e: Erreur) -> &'static str {
    match e {
        Erreur::Reseau => "reseau",
        Erreur::Ferme => "ferme",
        Erreur::Conflit => "conflit",
        Erreur::ReponseInvalide => "reponse_invalide",
        Erreur::NonAbonne => "non_abonne",
        Erreur::EnvoiAbsent => "envoi_absent",
        Erreur::BoiteFermee => "boite_fermee",
        Erreur::Refus(c) => match c {
            Code::BoiteInconnue => "boite_inconnue",
            Code::BoitePleine => "boite_pleine",
            Code::Trame => "trame",
            Code::Limite => "limite",
            Code::Jeton => "jeton",
            Code::Perime => "perime",
            Code::NoPoint => "no_point",
            Code::Requete => "requete",
            Code::Fermee => "fermee",
            Code::Fichier => "fichier",
            Code::Demandes => "demandes",
        },
    }
}

fn json_etape(boite: &IdBoite, quoi: &Etape) -> Value {
    let b = h(boite);
    match quoi {
        Etape::Retirer { id, refus } => {
            json!({ "sorte": "retirer", "boite": b, "id": h(id), "refus": refus.map(raison) })
        }
        Etape::Recevoir { rang, trame } => {
            json!({ "sorte": "recevoir", "boite": b, "rang": rang, "trame": h(trame) })
        }
        Etape::Volatile { trame } => json!({ "sorte": "volatile", "boite": b, "trame": h(trame) }),
        Etape::AJour => json!({ "sorte": "a_jour", "boite": b }),
        Etape::Relire => json!({ "sorte": "relire", "boite": b }),
        Etape::Trou => json!({ "sorte": "trou", "boite": b }),
        Etape::Refus => json!({ "sorte": "refus", "boite": b }),
        Etape::TropDeBoites => json!({ "sorte": "trop_de_boites", "boite": b }),
        Etape::EnvoiRefuse { id, raison: r } => {
            json!({ "sorte": "envoi_refuse", "boite": b, "id": h(id), "raison": raison(*r) })
        }
    }
}

fn json_signal(s: &Signal) -> Value {
    match s {
        Signal::BoiteSuspendue(b) => json!({ "sorte": "boite_suspendue", "boite": h(b) }),
        Signal::BoiteReprise(b) => json!({ "sorte": "boite_reprise", "boite": h(b) }),
        Signal::BoiteFermee(b) => json!({ "sorte": "boite_fermee", "boite": h(b) }),
        Signal::Fermeture(code) => json!({ "sorte": "fermeture", "code": code }),
        Signal::CleDifferente => panic!("dit par les laissez-passer"),
        Signal::Conflit => json!({ "sorte": "conflit" }),
    }
}

fn json_resultat(r: &Resultat) -> Value {
    match r {
        Resultat::Boite(b) => json!({ "boite": h(b) }),
        Resultat::Depose => json!("depose"),
        Resultat::PointPose => json!("point_pose"),
        Resultat::Point { epoque, point } => json!({ "epoque": epoque, "point": h(point) }),
        Resultat::PointAbsent => json!("point_absent"),
        Resultat::PointInconnu => json!("point_inconnu"),
        Resultat::BoiteFermee => json!("boite_fermee"),
        Resultat::Fichier(_) | Resultat::EspaceManque(_) | Resultat::FichierFini => {
            panic!("{SANS_FICHIER}")
        }
        Resultat::Canal(_) => panic!("aucun canal ici"),
        Resultat::Relais(r) => json!({ "relais": {
            "urls": r.urls, "username": r.username, "credential": r.credential,
            "ttl_s": r.ttl_s, "gratuit": r.gratuit, "attente_s": r.attente_s,
        } }),
    }
}

pub fn json_action(a: &Action) -> Value {
    match a {
        Action::Connecter { connexion } => json!({ "type": "connecter", "connexion": connexion }),
        Action::Fermer { connexion } => json!({ "type": "fermer", "connexion": connexion }),
        Action::Envoyer { connexion, octets } => {
            json!({ "type": "envoyer", "connexion": connexion, "octets": h(octets) })
        }
        Action::Reveiller { a } => json!({ "type": "reveiller", "a": a }),
        Action::Etape { etape, boite, quoi } => {
            json!({ "type": "etape", "etape": etape, "quoi": json_etape(boite, quoi) })
        }
        Action::Signaler(s) => json!({ "type": "signaler", "signal": json_signal(s) }),
        Action::Reponse { id, resultat } => match resultat {
            Ok(r) => json!({ "type": "reponse", "id": h(id), "resultat": json_resultat(r) }),
            Err(e) => json!({ "type": "reponse", "id": h(id), "erreur": erreur(*e) }),
        },
        Action::EnvoiRejete {
            boite,
            id,
            erreur: e,
        } => {
            json!({ "type": "envoi_rejete", "boite": h(boite), "id": h(id), "erreur": erreur(*e) })
        }
        Action::VolatilPerdu { boite } => json!({ "type": "volatil_perdu", "boite": h(boite) }),
        Action::Base(base) => json!({ "type": "base", "base": h(base) }),
    }
}

fn json_conv(boite: &IdBoite, c: &Conv) -> Value {
    json!({
        "boite": h(boite), "ecriture": h(&c.ecriture),
        "envois": c.envois.iter().map(|e| json!({
            "id": h(&e.id), "depuis": e.depuis, "trames": e.trames.iter().map(|t| h(t)).collect::<Vec<_>>(),
        })).collect::<Vec<_>>(),
    })
}

/// Conversation gardée du fichier de vecteurs.
pub fn conv_de(v: &Value) -> (IdBoite, Conv) {
    let envois = v["envois"].as_array().expect("envois").iter().map(|e| {
        let trames = e["trames"].as_array().expect("trames").iter();
        Envoi {
            depuis: n(&e["depuis"]),
            ..un_envoi(
                tab(&e["id"]),
                trames.map(|t| de_h(t.as_str().expect("trame"))).collect(),
            )
        }
    });
    (
        tab(&v["boite"]),
        conv_a(tab(&v["ecriture"]), envois.collect()),
    )
}

// ----------------------------------------------------------------- le banc

#[derive(Default)]
pub struct Ws {
    pub connexion: u64,
    pub envoyes: Vec<Vec<u8>>,
    /// Fermée par le transport.
    pub ferme: bool,
}

impl Ws {
    pub fn de(&self, t: u8) -> Vec<Vec<u8>> {
        self.envoyes.iter().filter(|m| m[0] == t).cloned().collect()
    }
}

pub struct Banc {
    pub t: Transport,
    pub garde: Garde,
    pub maintenant: u64,
    pub alea: u16,
    pub ws: Vec<Ws>,
    reveil: Option<u64>,
    /// « ecrire » (retrait d'un envoi) et « recevoir <rang> », dans l'ordre.
    pub journal: Vec<String>,
    pub recus: Vec<(IdBoite, u64)>,
    pub volatiles: Vec<(IdBoite, Vec<u8>)>,
    pub a_jour: Vec<IdBoite>,
    pub signaux: Vec<Value>,
    pub reponses: Vec<Value>,
    /// Issues des prochains `Recevoir`, puis `Ok`.
    pub issues_recevoir: VecDeque<Issue>,
    /// Issue de tous les `Recevoir` (après `issues_recevoir`).
    pub issue_recevoir: Issue,
    pub retenir_recevoir: bool,
    pub retenir_a_jour: bool,
    pub retenir_signaux: bool,
    /// Étapes sans réponse encore.
    pub retenues: VecDeque<u64>,
    change: BTreeSet<IdBoite>,
    pub pas: Vec<Value>,
}

impl Banc {
    pub fn new(convs: Vec<(IdBoite, Conv)>) -> Self {
        let mut b = Self {
            t: Transport::new(),
            garde: Garde::default(),
            maintenant: 0,
            alea: 0,
            ws: Vec::new(),
            reveil: None,
            journal: Vec::new(),
            recus: Vec::new(),
            volatiles: Vec::new(),
            a_jour: Vec::new(),
            signaux: Vec::new(),
            reponses: Vec::new(),
            issues_recevoir: VecDeque::new(),
            issue_recevoir: Issue::Ok,
            retenir_recevoir: false,
            retenir_a_jour: false,
            retenir_signaux: false,
            retenues: VecDeque::new(),
            change: BTreeSet::new(),
            pas: Vec::new(),
        };
        for (boite, c) in convs {
            b.garder(boite, c);
        }
        b
    }

    /// Une conversation gardée pour `BOITE`.
    pub fn avec(envois: Vec<Envoi>) -> Self {
        Self::new(vec![(BOITE, conv(envois))])
    }

    pub fn garder(&mut self, boite: IdBoite, c: Conv) {
        self.garde.convs.insert(boite, c);
        self.change.insert(boite);
    }

    /// Envoi ajouté à la boîte d'envoi gardée (écrit avant d'être envoyé).
    pub fn garder_envoi(&mut self, boite: IdBoite, e: Envoi) {
        self.garde
            .convs
            .get_mut(&boite)
            .expect("conversation")
            .envois
            .push(e);
        self.change.insert(boite);
    }

    pub fn envois(&self, boite: &IdBoite) -> Vec<Id> {
        self.garde.convs[boite]
            .envois
            .iter()
            .map(|e| e.id)
            .collect()
    }

    pub fn ev(&mut self, e: Evenement) -> Vec<Value> {
        let mut pas = Map::new();
        pas.insert("t".into(), json!(self.maintenant));
        pas.insert("alea".into(), json!(self.alea));
        if !self.change.is_empty() {
            let l = std::mem::take(&mut self.change);
            pas.insert(
                "garde".into(),
                l.iter()
                    .map(|b| json_conv(b, &self.garde.convs[b]))
                    .collect(),
            );
        }
        pas.insert("evenement".into(), json_evenement(&e));
        let cx = Contexte {
            garde: &self.garde,
            t: self.maintenant,
            alea: self.alea,
        };
        let actions = self.t.traiter(&cx, e);
        let json: Vec<Value> = actions.iter().map(json_action).collect();
        pas.insert("actions".into(), json.clone().into());
        self.pas.push(pas.into());
        let mut faits = Vec::new();
        for a in actions {
            match a {
                Action::Connecter { connexion } => self.ws.push(Ws {
                    connexion,
                    ..Ws::default()
                }),
                Action::Fermer { connexion } => self.de_connexion(connexion).ferme = true,
                Action::Envoyer { connexion, octets } => {
                    self.de_connexion(connexion).envoyes.push(octets)
                }
                Action::Reveiller { a } => self.reveil = Some(a),
                Action::Etape { etape, boite, quoi } => {
                    let signal = json_etape(&boite, &quoi);
                    let (retenue, i) = match quoi {
                        Etape::Retirer { id, .. } => {
                            self.garde
                                .convs
                                .get_mut(&boite)
                                .expect("conversation")
                                .envois
                                .retain(|e| e.id != id);
                            self.change.insert(boite);
                            self.journal.push("ecrire".into());
                            (false, Issue::Ok)
                        }
                        Etape::Recevoir { rang, .. } => {
                            self.recus.push((boite, rang));
                            self.journal.push(format!("recevoir {rang}"));
                            let i = self
                                .issues_recevoir
                                .pop_front()
                                .unwrap_or(self.issue_recevoir);
                            (self.retenir_recevoir, i)
                        }
                        Etape::Volatile { trame } => {
                            self.volatiles.push((boite, trame));
                            (false, Issue::Ok)
                        }
                        Etape::AJour => {
                            self.a_jour.push(boite);
                            (self.retenir_a_jour, Issue::Ok)
                        }
                        _ => {
                            self.signaux.push(signal);
                            (self.retenir_signaux, Issue::Ok)
                        }
                    };
                    if retenue {
                        self.retenues.push_back(etape);
                    } else {
                        faits.push((etape, i));
                    }
                }
                Action::Signaler(s) => self.signaux.push(json_signal(&s)),
                a @ Action::Reponse { .. } => self.reponses.push(json_action(&a)),
                Action::EnvoiRejete { .. } | Action::VolatilPerdu { .. } | Action::Base(_) => {}
            }
        }
        for (etape, issue) in faits {
            self.ev(Evenement::Fait { etape, issue });
        }
        json
    }

    fn de_connexion(&mut self, connexion: u64) -> &mut Ws {
        self.ws
            .iter_mut()
            .find(|w| w.connexion == connexion)
            .expect("connexion")
    }

    /// Répond à la plus ancienne étape retenue.
    pub fn repondre(&mut self, issue: Issue) {
        let etape = self.retenues.pop_front().expect("étape retenue");
        self.ev(Evenement::Fait { etape, issue });
    }

    /// Avance l'horloge de `ms`, en sonnant chaque réveil demandé à son heure.
    pub fn avancer(&mut self, ms: u64) {
        let fin = self.maintenant + ms;
        while let Some(a) = self.reveil.filter(|a| *a <= fin) {
            self.maintenant = a.max(self.maintenant);
            self.reveil = None;
            self.ev(Evenement::Heure);
        }
        self.maintenant = fin;
    }

    pub fn dernier(&self) -> &Ws {
        self.ws.last().expect("connexion")
    }

    pub fn abonner(&mut self, boite: IdBoite, lecture: Jeton, depuis: u64) {
        self.ev(Evenement::Abonner {
            boite,
            lecture,
            depuis,
        });
    }

    /// Ouvre la dernière connexion.
    pub fn ouvrir(&mut self) {
        let connexion = self.dernier().connexion;
        self.ev(Evenement::Ouverte { connexion });
    }

    /// Message du serveur sur la dernière connexion.
    pub fn recoit(&mut self, octets: Vec<u8>) {
        let connexion = self.dernier().connexion;
        self.ev(Evenement::Recu { connexion, octets });
    }

    /// Dernière connexion fermée par le serveur ou le réseau.
    pub fn coupe(&mut self, code: u16) {
        let connexion = self.dernier().connexion;
        self.ev(Evenement::Fermee { connexion, code });
    }

    /// Connexion ouverte, `BOITE` abonnée et à jour.
    pub fn pret(&mut self, curseur: u64) {
        self.abonner(BOITE, LECTURE, curseur);
        self.ouvrir();
        self.recoit(en_boite(0x85, &BOITE));
    }

    /// Erreur rendue à l'envoi, sinon `None`.
    pub fn envoyer(&mut self, boite: IdBoite, id: Id) -> Option<String> {
        let a = self.ev(Evenement::Envoyer { boite, id });
        a.iter()
            .find(|a| a["type"] == "envoi_rejete")
            .map(|a| a["erreur"].as_str().expect("erreur").to_owned())
    }

    /// Réponse à la requête `id` : `{"resultat": …}` ou `{"erreur": …}`.
    pub fn reponse(&self, id: &Id) -> Option<&Value> {
        self.reponses.iter().rev().find(|r| r["id"] == h(id))
    }

    /// Identifiants des dépôts de la connexion `i`.
    pub fn depots(&self, i: usize) -> Vec<Id> {
        self.ws[i]
            .de(0x02)
            .iter()
            .map(|m| m[1..17].try_into().expect("id"))
            .collect()
    }
}

pub fn conv(envois: Vec<Envoi>) -> Conv {
    conv_a(ECRITURE, envois)
}

/// Conversation gardée : seuls le jeton d'écriture et la boîte d'envoi comptent pour le transport.
pub fn conv_a(ecriture: Jeton, envois: Vec<Envoi>) -> Conv {
    Conv {
        ik_autre: [0; 32],
        boite: [0; 16],
        ecriture,
        lecture: [0; 32],
        mls: Default::default(),
        curseur: 0,
        envois,
        accepte: true,
        demandee: false,
        quittee: false,
        quittee_par_lui: false,
        vignette: None,
        qr: false,
        actif: false,
        maj: 0,
        pseudo: String::new(),
        annuaire: None,
        entree: None,
        jetable: false,
        hors: false,
        profil: false,
        retenus: None,
        recents: vec![],
        expires: vec![],
        refaits: vec![],
        refuses: vec![],
        vus: vec![],
        perdue: false,
        cree: 0,
        retour_depuis: None,
        point_du: false,
        pas_deposee: false,
        base: None,
        groupe: None,
    }
}

pub fn signal(sorte: &str, boite: &IdBoite) -> Value {
    json!({ "sorte": sorte, "boite": h(boite) })
}
