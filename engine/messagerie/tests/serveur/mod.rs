//! Faux serveur commun aux scénarios : annuaire, jetons, boîtes de demandes et boîtes des
//! conversations.
#![allow(dead_code)]
pub mod fichiers;
use blind_rsa_signatures::{BlindMessage, SecretKeySha384PSSDeterministic as Sk};
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use serde_json::{Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::jetons;
use shhdrop_core::kdf::sha256;
use shhdrop_messagerie::annuaire::{Corps, Methode, Requete};
use shhdrop_messagerie::contacts::Recue;
use shhdrop_salon::{boite_de, boite_demandes, empreinte_lecteur, taille4};
use std::collections::{BTreeMap, BTreeSet};

pub const JOUR_MS: u64 = 86_400_000;
/// Jour du serveur (2031).
pub const JOUR: u32 = 22_300;
pub const ENTREE: &str = "PUT directory/entry";
pub const CREER: &str = "POST identities";
pub const REECRIRE: &str = "PUT identities";
pub const SUPPRIMER: &str = "POST identities/delete";
pub const KPS_IDENTITE: &str = "POST identities/keypackages";
pub const KPS: &str = "POST directory/keypackages";
pub const CLE: &str = "GET directory/key";
pub const CLES_JETONS: &str = "GET directory/token-keys";
pub const JETONS: &str = "POST directory/tokens";
pub const PASSES: &str = "POST directory/passes";
pub const PERIODE_MS: u64 = 1_800_000;
pub const FENETRE: &str = "POST directory/window";
pub const RECHERCHE: &str = "POST directory/search";
pub const SUGGESTION: &str = "POST directory/suggest";
pub const KP: &str = "POST requests/B/key";
pub const QR: &str = "POST requests/B/qr";
pub const LIEN: &str = "POST requests/B/link";
pub const ETAT_LIEN: &str = "POST requests/B/links";
pub const OUVRIR: &str = "POST links";
pub const LIRE: &str = "POST requests/B/read";
pub const ACCUSE: &str = "POST requests/B/ack";
pub const DEPOT: &str = "POST requests/B";
pub const HOTE: &str = "shhgone.test";
pub const RELAIS_JSON: &str = r#"{"urls":["turn:relais.example:3478"],"username":"1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","credential":"AAAAAAAAAAAAAAAAAAAAAAAAAAA=","ttl_s":14400}"#;
pub const VECTEURS: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../vectors/privacypass.json");

pub fn unhex(s: &str) -> Vec<u8> {
    let o = |i| u8::from_str_radix(&s[i..i + 2], 16).unwrap();
    (0..s.len()).step_by(2).map(o).collect()
}

/// Mois du jour `jour`, attesté pour `ik` par `cle`.
pub fn age(cle: &SigningKey, ik: &[u8], jour: u32) -> [u8; 68] {
    let d = iso(jour);
    let n = |r: std::ops::Range<usize>| d[r].parse::<u32>().unwrap();
    let mois = ((n(0..4) - 1970) * 12 + n(5..7) - 1).to_be_bytes();
    let sig = cle.sign(&[b"shhgone/v1/age", ik, &mois].concat());
    [&mois[..], &sig.to_bytes()].concat().try_into().unwrap()
}

/// Date `AAAA-MM-JJ` du jour `j` (jours depuis 1970 ; Howard Hinnant, `civil_from_days`).
pub fn iso(j: u32) -> String {
    let z = i64::from(j) + 719_468;
    let (ere, doe) = (z.div_euclid(146_097), z.rem_euclid(146_097));
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (jour, mois) = (
        doy - (153 * mp + 2) / 5 + 1,
        if mp < 10 { mp + 3 } else { mp - 9 },
    );
    let an = yoe + ere * 400 + i64::from(mois <= 2);
    format!("{an:04}-{mois:02}-{jour:02}")
}

pub struct Fenetre {
    pub fin: u64,
    pub suggestions: u32,
    pub recherches: u32,
}

#[derive(Clone)]
pub struct Fiche {
    pub jetable: bool,
    pub ik: Vec<u8>,
    pub cle: Vec<u8>,
    pub cert: Vec<u8>,
    pub boite: [u8; 16],
    pub jour_cle: u64,
    pub niveau: String,
    pub kps: Vec<Vec<u8>>,
    pub dernier: u64,
}

#[derive(Clone)]
pub struct Lien {
    pub boite: [u8; 16],
    pub jeton: Vec<u8>,
    pub bloc: Vec<u8>,
    pub fin: u64,
}

pub struct Serveur {
    pub cle: SigningKey,
    pub fiches: BTreeMap<String, Fiche>,
    /// « coffre », « etat » et chaque requête, dans l'ordre.
    pub journal: Vec<String>,
    /// Corps de chaque requête.
    pub corps: Vec<Vec<u8>>,
    pub maintenant: u64,
    /// Route sans réponse (réseau).
    pub coupee: Option<&'static str>,
    /// Route en panne (500).
    pub panne: Option<&'static str>,
    /// Serveur menteur : rend toujours la première entrée signée.
    pub premiere: Option<Option<Vec<u8>>>,
    /// Serveur menteur : entrées signées par une autre clé que celle qu'il publie.
    pub faussaire: Option<SigningKey>,
    /// Serveur menteur : entrées signées pour ce pseudo, avec l'`ik` demandée.
    pub autre_pseudo: Option<&'static str>,
    /// Clé RSA des jetons (vecteurs communs `privacypass.json`).
    pub sk: Sk,
    pub spki: Vec<u8>,
    /// Émetteur annoncé avec les clés de jetons.
    pub emetteur: &'static str,
    /// Clé de jetons du jour mal signée.
    pub sig_fausse: bool,
    /// Signatures aveugles altérées.
    pub jetons_faux: bool,
    /// Jetons dépensés.
    pub depenses: BTreeSet<Vec<u8>>,
    /// Demandes de jetons reçues : recherche, demande.
    pub emis: [usize; 2],
    /// Un seul jeton « identité » par compte et par jour, comme le vrai serveur ; et les comptes qui
    /// l'ont pris.
    pub identite_unique: bool,
    /// Prochaines émissions de jetons refusées (429) avec ces codes.
    pub jetons_refuses: Vec<&'static str>,
    /// Il reçoit les signalements (fermés par défaut) ; ceux reçus, et les jetons « signalement » donnés.
    pub signalements: bool,
    pub signales: Vec<Value>,
    /// Ce que rend la lecture d'un blocage ; contestations reçues.
    pub blocage: Value,
    pub contestees: Vec<Value>,
    pub jetons_signalement: usize,
    /// Niveau de blocage des comptes : 403 `limited` à un lot qui porte « recherche » ou « demande » (dès 1),
    /// « identité » (dès 2).
    pub limite: u8,
    /// Code du refus du prochain dépôt dans une boîte de conversation.
    pub depot_refuse: Option<u8>,
    /// Jours ajoutés à la fin rendue d'une jetable.
    pub fin_menteuse: i64,
    pub identites_emises: BTreeSet<String>,
    /// Fin des identités ajoutées (secondes ; 0 : fixe), par pseudo.
    pub ajoutees: BTreeMap<String, u64>,
    /// Jour de la première écriture, par `ik`.
    nees: BTreeMap<String, u32>,
    /// La prochaine création est faite, sa réponse perdue.
    pub creation_perdue: bool,
    /// Prolongations faites, par pseudo ; réponse de la prochaine perdue.
    pub prolongees: BTreeMap<String, u64>,
    pub prolongation_perdue: bool,
    pub fenetres: BTreeMap<[u8; 16], Fenetre>,
    /// Routes vues avec la session.
    pub sessions: BTreeSet<String>,
    /// Serveur menteur : la clé par boîte rend la fiche de ce compte.
    pub substitut: Option<&'static str>,
    /// Jeton du QR affiché, par boîte, et sa fin.
    pub qrs: BTreeMap<[u8; 16], Vec<(Vec<u8>, u64)>>,
    /// Liens d'invitation pas encore ouverts.
    pub liens: Vec<Lien>,
    /// Demandes déposées, par boîte : demande scellée, jour du dépôt.
    pub depots: BTreeMap<[u8; 16], Vec<Depot>>,
    /// Numéro du prochain dépôt.
    pub n: u64,
    /// Relève menteuse : les dépôts rendus après le dépôt donné.
    pub releve: Option<fn(Option<u64>) -> Vec<Depot>>,
    /// Nombre de dépôts de chaque accusé.
    pub acquittes: Vec<usize>,
    /// Boîtes des conversations, abonnés (app, boîte) et trames à remettre aux apps.
    pub boites: BTreeMap<[u8; 16], BoiteConv>,
    pub abonnes: Vec<(usize, [u8; 16])>,
    /// Identifiant de la base des boîtes, et apps dont la connexion a présenté son laissez-passer.
    pub base: [u8; 16],
    pub annonces: BTreeSet<usize>,
    pub courrier: Vec<(usize, Vec<u8>)>,
    /// Laissez-passer présentés : app, jeton ; périodes des lots signés.
    pub presentes: Vec<(usize, Vec<u8>)>,
    pub lots: Vec<u64>,
    /// Serveur menteur : annonce une autre clé que celle des sessions.
    pub cle_marquee: bool,
    /// Prochains dépôts refusés : (statut, code).
    pub depots_refuses: Vec<(u16, &'static str)>,
    /// Trames volatiles relayées.
    pub volatiles: usize,
    pub fichiers: fichiers::Fichiers,
}

/// Événement né d'une réponse du serveur : elle porte son heure (`Date`).
pub fn datee(e: &shhdrop_messagerie::app::Evenement) -> bool {
    use shhdrop_messagerie::app::Evenement as E;
    use shhdrop_messagerie::coffres::{Ecrit, Lu};
    use shhdrop_messagerie::contacts::Evenement as C;
    use shhdrop_messagerie::{conversations, profil};
    fn contact(e: &C) -> bool {
        match e {
            C::De { evenement, .. } => contact(evenement),
            C::Reponse { reponse, .. } => reponse.is_some(),
            C::CoffreLu { resultat, .. } => !matches!(resultat, Lu::Echec(_)),
            C::CoffreEcrit { resultat, .. } => !matches!(resultat, Ecrit::Echec(_)),
            C::Conversations(e) => matches!(e, conversations::Evenement::Ouverte { .. }),
            _ => false,
        }
    }
    match e {
        E::Profil(profil::Evenement::Lu { resultat, .. }) => !matches!(resultat, Lu::Echec(_)),
        E::Contacts(e) => contact(e),
        _ => false,
    }
}

impl Serveur {
    pub fn nouveau() -> Self {
        let pp: Value = serde_json::from_slice(&std::fs::read(VECTEURS).unwrap()).unwrap();
        Self {
            cle: SigningKey::from_bytes(&[7; 32]),
            fiches: BTreeMap::new(),
            qrs: BTreeMap::new(),
            liens: Vec::new(),
            journal: Vec::new(),
            corps: Vec::new(),
            maintenant: u64::from(JOUR) * JOUR_MS + 1000,
            coupee: None,
            panne: None,
            premiere: None,
            faussaire: None,
            autre_pseudo: None,
            sk: Sk::from_der(&unhex(pp["sk_pkcs8_hex"].as_str().unwrap())).unwrap(),
            spki: unhex(pp["spki_hex"].as_str().unwrap()),
            emetteur: HOTE,
            sig_fausse: false,
            jetons_faux: false,
            depenses: BTreeSet::new(),
            emis: [0; 2],
            identite_unique: false,
            signalements: false,
            signales: Vec::new(),
            blocage: json!({}),
            contestees: Vec::new(),
            jetons_signalement: 0,
            limite: 0,
            jetons_refuses: Vec::new(),
            depot_refuse: None,
            fin_menteuse: 0,
            identites_emises: BTreeSet::new(),
            ajoutees: BTreeMap::new(),
            nees: BTreeMap::new(),
            creation_perdue: false,
            prolongees: BTreeMap::new(),
            prolongation_perdue: false,
            fenetres: BTreeMap::new(),
            sessions: BTreeSet::new(),
            substitut: None,
            depots: BTreeMap::new(),
            n: 1,
            releve: None,
            acquittes: Vec::new(),
            boites: BTreeMap::new(),
            abonnes: Vec::new(),
            base: [0; 16],
            annonces: BTreeSet::new(),
            courrier: Vec::new(),
            presentes: Vec::new(),
            lots: Vec::new(),
            cle_marquee: false,
            depots_refuses: Vec::new(),
            volatiles: 0,
            fichiers: Default::default(),
        }
    }

    pub fn repondre(&mut self, pseudo: &str, r: &Requete) -> Option<Recue> {
        let nom = format!("{:?} {}", r.methode, r.route).replacen("Put", "PUT", 1);
        let nom = nom.replacen("Post", "POST", 1).replacen("Get", "GET", 1);
        let court = match r.route.strip_prefix("requests/") {
            Some(x) if x.ends_with("/key") => KP.to_owned(),
            Some(x) if x.ends_with("/qr") => QR.to_owned(),
            Some(x) if x.ends_with("/link") => LIEN.to_owned(),
            Some(x) if x.ends_with("/links") => ETAT_LIEN.to_owned(),
            Some(x) if x.ends_with("/read") => LIRE.to_owned(),
            Some(x) if x.ends_with("/ack") => ACCUSE.to_owned(),
            Some(_) => DEPOT.to_owned(),
            None => nom.clone(),
        };
        let nom = court;
        // Laissez-passer : à part, ils partent quand une connexion en a besoin ([`Self::lots`]).
        if nom != PASSES {
            self.journal.push(nom.clone());
        }
        let corps = match &r.corps {
            Corps::Json(o) => o.to_vec(),
            Corps::Brut(o) => o.clone(),
            Corps::Aucun => Vec::new(),
        };
        if nom != PASSES {
            self.corps.push(corps.clone());
        }
        if self.coupee == Some(nom.as_str()) {
            return None;
        }
        let maintenant = self.maintenant;
        let rendre = move |statut: u16, v: Value| Recue {
            statut,
            corps: v.to_string().into_bytes(),
        };
        if self.panne == Some(nom.as_str()) {
            return Some(rendre(500, json!({ "error": "panne" })));
        }
        if r.session {
            self.sessions.insert(r.route.clone());
        }
        let j: Value = serde_json::from_slice(&corps).unwrap_or(Value::Null);
        let oct = |c: &str| unb64u(j[c].as_str().unwrap()).unwrap();
        let v = match (r.methode, r.route.as_str()) {
            (Methode::Get, "directory/key") => {
                assert!(!r.session);
                json!({ "cle": b64u(self.cle.verifying_key().as_bytes()) })
            }
            (Methode::Put, "directory/entry") => {
                assert!(r.session);
                assert_eq!(j["pseudo"], pseudo);
                let mut e = self.ecrire(&j);
                if let Some(p) = &mut self.premiere {
                    e = p.get_or_insert(e).clone();
                }
                self.attester(json!({ "entree": b64u(&e) }), &j)
            }
            (Methode::Post, "identities") => {
                assert!(!r.session);
                let (e, jours) = (&j["ecriture"], j["duree"].as_u64().unwrap());
                let nom = e["pseudo"].as_str().unwrap().to_owned();
                let ik = unb64u(e["ik"].as_str().unwrap()).unwrap();
                match self.fiches.get(&nom).map(|f| f.ik == ik) {
                    Some(true) => {}
                    Some(false) => return Some(rendre(409, json!({ "error": "pseudo_pris" }))),
                    None if !self.depenser(&oct("jeton")) => {
                        return Some(rendre(403, json!({ "error": "jeton" })));
                    }
                    None => {
                        let fin = (jours > 0).then(|| self.maintenant / 1000 + jours * 86_400);
                        self.ajoutees.insert(nom.clone(), fin.unwrap_or(0));
                    }
                }
                let entree = self.ecrire(e);
                if std::mem::take(&mut self.creation_perdue) {
                    return None;
                }
                let mut v = json!({ "entree": b64u(&entree) });
                if self.ajoutees[&nom] > 0 {
                    v["fin"] = (self.ajoutees[&nom] as i64 + self.fin_menteuse * 86_400).into();
                }
                self.attester(v, e)
            }
            (Methode::Put, "identities") => {
                assert!(!r.session);
                let e = &j["ecriture"];
                let nom = e["pseudo"].as_str().unwrap();
                if !self.ajoutees.contains_key(nom) {
                    return Some(rendre(404, json!({ "error": "not_found" })));
                }
                let neuve = b64u(&self.fiches[nom].cle) != e["cle_demandes"].as_str().unwrap();
                if neuve && !self.depenser(&oct("jeton")) {
                    return Some(rendre(403, json!({ "error": "jeton" })));
                }
                let v = json!({ "entree": b64u(&self.ecrire(e)) });
                self.attester(v, e)
            }
            (Methode::Post, "identities/keypackages") => {
                assert!(!r.session);
                let boite = boite_demandes(&oct("s_boite").try_into().unwrap());
                let f = self.fiches.values_mut().find(|f| f.boite == boite).unwrap();
                let l = j["kps"].as_array().unwrap().iter();
                f.kps = l.map(|k| unb64u(k.as_str().unwrap()).unwrap()).collect();
                f.dernier = j["dernier_recours"].as_u64().unwrap();
                json!({})
            }
            (Methode::Post, "identities/extend") => {
                assert!(!r.session);
                let boite = boite_demandes(&oct("s_boite").try_into().unwrap());
                let nom = self.fiches.iter().find(|(_, f)| f.boite == boite);
                let Some(nom) = nom.map(|x| x.0.clone()) else {
                    return Some(rendre(404, json!({ "error": "not_found" })));
                };
                let (fois, faites) = (
                    j["fois"].as_u64().unwrap(),
                    self.prolongees.entry(nom.clone()).or_default(),
                );
                if fois < 1 || fois > (*faites + 1).min(3) {
                    return Some(rendre(400, json!({ "error": "bad_request" })));
                }
                if fois > *faites {
                    *faites = fois;
                    *self.ajoutees.get_mut(&nom).unwrap() += 7 * 86_400;
                }
                if std::mem::take(&mut self.prolongation_perdue) {
                    return None;
                }
                json!({})
            }
            (Methode::Post, "identities/delete") => {
                assert!(!r.session);
                let boite = boite_demandes(&oct("s_boite").try_into().unwrap());
                self.fiches.retain(|_, f| f.boite != boite);
                self.ajoutees.retain(|nom, _| self.fiches.contains_key(nom));
                json!({})
            }
            (Methode::Post, "directory/keypackages") => {
                assert!(r.session);
                let f = self.fiches.get_mut(pseudo).unwrap();
                let l = j["kps"].as_array().unwrap().iter();
                f.kps = l.map(|k| unb64u(k.as_str().unwrap()).unwrap()).collect();
                f.dernier = j["dernier_recours"].as_u64().unwrap();
                json!({})
            }
            (Methode::Get, "directory/token-keys") => {
                let jour = (self.maintenant / JOUR_MS) as u32;
                let mut cles = Vec::new();
                // Clé du jour (la bonne), et celle du lendemain, inutilisable.
                for (j, spki) in [(jour + 1, vec![1, 2, 3]), (jour, self.spki.clone())] {
                    let sortes = [
                        ("recherche", 1u8),
                        ("demande", 2),
                        ("identite", 3),
                        ("signalement", 5),
                    ];
                    let n = 3 + usize::from(self.signalements);
                    for (sorte, numero) in sortes.into_iter().take(n) {
                        let m = [
                            b"shhgone/v1/cle-jetons",
                            &[numero][..],
                            &j.to_be_bytes(),
                            &spki,
                        ]
                        .concat();
                        let mut sig = self.cle.sign(&m).to_bytes();
                        sig[0] ^= u8::from(self.sig_fausse);
                        cles.push(json!({
                            "jour": iso(j), "sorte": sorte, "spki": b64u(&spki), "sig": b64u(&sig),
                        }));
                    }
                }
                json!({ "v": 1, "emetteur": self.emetteur, "cles": cles })
            }
            (Methode::Post, "directory/tokens") => {
                assert!(r.session);
                if let Some(code) = self.jetons_refuses.pop() {
                    return Some(rendre(429, json!({ "error": code })));
                }
                let plein = |cle: &str| j[cle].as_array().is_some_and(|l| !l.is_empty());
                assert!(self.signalements || j.get("signalement").is_none());
                let contacts = plein("recherche") || plein("demande");
                if self.limite >= 1 && contacts || self.limite >= 2 && plein("identite") {
                    return Some(rendre(403, json!({ "error": "limited" })));
                }
                let n = j["signalement"].as_array().map_or(0, Vec::len);
                if self.jetons_signalement + n > 3 {
                    return Some(rendre(429, json!({ "error": "limit" })));
                }
                let identite = j["identite"].as_array().map_or(0, Vec::len);
                let prise = identite > 0 && !self.identites_emises.insert(pseudo.to_owned());
                if prise && self.identite_unique {
                    return Some(rendre(429, json!({ "error": "limit" })));
                }
                let signer = |cle: &str, compte: &mut usize| -> Vec<String> {
                    let l = j[cle].as_array().cloned().unwrap_or_default();
                    *compte += l.len();
                    let une = |d: &Value| {
                        let d = unb64u(d.as_str().unwrap()).unwrap();
                        let m = BlindMessage(d[3..].to_vec());
                        let mut s = self.sk.blind_sign(m).unwrap().0;
                        s[0] ^= u8::from(self.jetons_faux);
                        b64u(&s)
                    };
                    l.iter().map(une).collect()
                };
                let mut signes = json!({
                    "recherche": signer("recherche", &mut self.emis[0]),
                    "demande": signer("demande", &mut self.emis[1]),
                    "identite": signer("identite", &mut 0),
                });
                if n > 0 {
                    signes["signalement"] =
                        signer("signalement", &mut self.jetons_signalement).into();
                }
                signes
            }
            (Methode::Post, "directory/passes") => {
                assert!(r.session);
                let l = j["requetes"].as_array().unwrap();
                assert!([0, 6].contains(&l.len()));
                let p = self.maintenant / PERIODE_MS;
                let signer = |d: &Value| {
                    let d = unb64u(d.as_str().unwrap()).unwrap();
                    b64u(&self.sk.blind_sign(BlindMessage(d[3..].to_vec())).unwrap().0)
                };
                let bonne = j["periode"] == p;
                let l: Vec<String> = l.iter().filter(|_| bonne).map(signer).collect();
                if !l.is_empty() {
                    self.lots.push(p);
                }
                let reste = ((p + 2) * PERIODE_MS - self.maintenant) / 1000;
                let cle = b64u(&self.spki);
                json!({ "periode": p, "reste_s": reste, "cles": [cle, cle], "signatures": l })
            }
            (Methode::Post, "reports") => {
                assert!(!r.session && self.signalements);
                if !self.depenser(&oct("jeton")) {
                    return Some(rendre(403, json!({ "error": "jeton" })));
                }
                self.signales.push(j.clone());
                match j["photos"].as_u64() {
                    Some(0) => json!({}),
                    _ => json!({ "envoi": format!("photos-{}", self.signales.len()) }),
                }
            }
            (Methode::Post, "limited/read" | "limited/contest") if !self.signalements => {
                return Some(rendre(404, json!({ "error": "not_found" })));
            }
            (Methode::Post, "limited/read") => {
                assert!(!r.session);
                signe(&j, "shhgone/v1/limite", &[]);
                self.blocage.clone()
            }
            (Methode::Post, "limited/contest") => {
                assert!(!r.session);
                signe(&j, "shhgone/v1/contestation", &sha256(&oct("texte")));
                match self.blocage["contestation"].as_str() {
                    None => return Some(rendre(404, json!({ "error": "not_found" }))),
                    Some("") => self.blocage["contestation"] = "attend".into(),
                    _ => return Some(rendre(409, json!({ "error": "deja_contestee" }))),
                }
                self.contestees.push(j.clone());
                json!({})
            }
            (Methode::Post, "directory/window") => {
                assert!(!r.session);
                if !self.depenser(&oct("jeton")) {
                    return Some(rendre(403, json!({ "error": "jeton" })));
                }
                let id: [u8; 16] = [self.fenetres.len() as u8 + 1; 16];
                let f = Fenetre {
                    fin: self.maintenant + 120_000,
                    suggestions: 60,
                    recherches: 10,
                };
                self.fenetres.insert(id, f);
                json!({ "fenetre": b64u(&id) })
            }
            (Methode::Post, "directory/search") => {
                assert!(!r.session);
                let ouverte = self.prendre(&oct("fenetre"), |f| &mut f.recherches);
                if !ouverte {
                    return Some(rendre(403, json!({ "error": "fenetre" })));
                }
                let cherche = j["pseudo"].as_str().unwrap();
                let f = self
                    .fiches
                    .iter()
                    .find(|(p, _)| p.eq_ignore_ascii_case(cherche));
                let f = f.map(|(_, f)| f);
                f.filter(|f| f.niveau == "trouvable")
                    .map_or(json!({ "trouve": false }), fiche_json)
            }
            (Methode::Post, "directory/suggest") => {
                assert!(!r.session);
                let ouverte = self.prendre(&oct("fenetre"), |f| &mut f.suggestions);
                if !ouverte {
                    return Some(rendre(403, json!({ "error": "fenetre" })));
                }
                let debut = j["debut"].as_str().unwrap();
                let l = self.fiches.iter();
                let l = l.filter(|(p, f)| {
                    f.niveau == "trouvable" && p.to_ascii_lowercase().starts_with(debut)
                });
                json!({ "pseudos": l.map(|(p, _)| p.clone()).collect::<Vec<_>>() })
            }
            (Methode::Post, route)
                if route == "links"
                    || route.starts_with("requests/") && route.ends_with("/key") =>
            {
                assert!(!r.session);
                if !self.depenser(&oct("jeton")) {
                    return Some(rendre(403, json!({ "error": "jeton" })));
                }
                let lien = (route == "links").then(|| {
                    let l = oct("lien");
                    let vaut = |x: &Lien| x.jeton == l && maintenant < x.fin;
                    self.liens
                        .iter()
                        .position(vaut)
                        .map(|i| self.liens.remove(i))
                });
                let boite = match &lien {
                    Some(l) => l.as_ref().map_or(Vec::new(), |l| l.boite.to_vec()),
                    None => unb64u(&route[9..route.len() - 4]).unwrap(),
                };
                let invite = |p: &String, f: &Fiche| match j.get("qr") {
                    None if lien.is_some() => true,
                    None => {
                        let nom = j["pseudo"].as_str().unwrap().to_lowercase();
                        f.niveau == "trouvable" && nom == p.to_lowercase()
                    }
                    Some(_) => {
                        let q = self.qrs.get(&f.boite);
                        q.is_some_and(|q| q.iter().any(|q| q.0 == oct("qr") && maintenant < q.1))
                    }
                };
                let pseudo = match self.substitut {
                    Some(p) => Some(p.to_owned()),
                    None => {
                        let mut l = self.fiches.iter();
                        l.find(|(p, f)| f.boite[..] == boite[..] && invite(p, f))
                            .map(|(p, _)| p.clone())
                    }
                };
                match pseudo.and_then(|p| self.fiches.get_mut(&p)) {
                    None => json!({ "trouve": false }),
                    Some(f) => {
                        let kp = if f.kps.len() > 1 {
                            f.kps.remove(1)
                        } else {
                            f.kps[0].clone()
                        };
                        let mut v = fiche_json(f);
                        v["kp"] = b64u(&kp).into();
                        if let Some(Some(l)) = lien {
                            v["bloc"] = b64u(&l.bloc).into();
                        }
                        v
                    }
                }
            }
            (Methode::Post, route) if route.starts_with("requests/") && route.ends_with("/qr") => {
                assert!(!r.session);
                let boite = unb64u(&route[9..route.len() - 3]).unwrap();
                let boite: [u8; 16] = boite.try_into().unwrap();
                assert_eq!(boite_demandes(&oct("s_boite").try_into().unwrap()), boite);
                let l = self.qrs.entry(boite).or_default();
                let garde = j["garde"].as_bool().expect("garde");
                l.drain(..l.len() - usize::from(garde && !l.is_empty()));
                l.push((oct("qr"), maintenant + 120_000));
                json!({})
            }
            (Methode::Post, route)
                if route.starts_with("requests/") && route.ends_with("/link") =>
            {
                assert!(!r.session);
                let boite = unb64u(&route[9..route.len() - 5]).unwrap();
                let boite: [u8; 16] = boite.try_into().unwrap();
                assert_eq!(boite_demandes(&oct("s_boite").try_into().unwrap()), boite);
                self.liens.push(Lien {
                    boite,
                    jeton: oct("lien"),
                    bloc: oct("bloc"),
                    fin: maintenant + 24 * 3_600_000,
                });
                json!({})
            }
            (Methode::Post, route)
                if route.starts_with("requests/") && route.ends_with("/links") =>
            {
                assert!(!r.session);
                let boite = unb64u(&route[9..route.len() - 6]).unwrap();
                let boite: [u8; 16] = boite.try_into().unwrap();
                assert_eq!(boite_demandes(&oct("s_boite").try_into().unwrap()), boite);
                let couper = j["couper"].as_bool().expect("couper");
                self.liens.retain(|l| !couper || l.boite != boite);
                let l = self.liens.iter().filter(|l| l.boite == boite);
                let fin = l.map(|l| l.fin).filter(|f| *f > maintenant).max();
                json!({ "fin": fin.unwrap_or(0) / 1000 })
            }
            (Methode::Post, route)
                if route.starts_with("requests/") && route.ends_with("/read") =>
            {
                let boite: [u8; 16] = unb64u(&route[9..route.len() - 5])
                    .unwrap()
                    .try_into()
                    .unwrap();
                assert_eq!(boite_demandes(&oct("s_boite").try_into().unwrap()), boite);
                let apres = j.get("apres").map(|a| a["n"].as_u64().unwrap());
                let l = match self.releve {
                    Some(f) => f(apres),
                    None => {
                        let l = self.depots.entry(boite).or_default().iter();
                        let l = l.filter(|d| apres.is_none_or(|n| d.0 > n));
                        l.take(32).cloned().collect()
                    }
                };
                let l: Vec<Value> = l
                    .iter()
                    .map(|(n, d, jour)| json!({ "n": n, "demande": b64u(d), "jour": jour }))
                    .collect();
                json!({ "demandes": l })
            }
            (Methode::Post, route) if route.starts_with("requests/") && route.ends_with("/ack") => {
                let boite: [u8; 16] = unb64u(&route[9..route.len() - 4])
                    .unwrap()
                    .try_into()
                    .unwrap();
                assert_eq!(boite_demandes(&oct("s_boite").try_into().unwrap()), boite);
                let ns: Vec<u64> = j["n"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|n| n.as_u64().unwrap())
                    .collect();
                self.acquittes.push(ns.len());
                self.depots
                    .entry(boite)
                    .or_default()
                    .retain(|d| !ns.contains(&d.0));
                json!({})
            }
            (Methode::Post, route) if route.starts_with("requests/") => {
                assert!(!r.session);
                if !self.depenser(r.jeton.as_deref().unwrap()) {
                    return Some(rendre(403, json!({ "error": "jeton" })));
                }
                if !self.depots_refuses.is_empty() {
                    let (statut, code) = self.depots_refuses.remove(0);
                    return Some(rendre(statut, json!({ "error": code })));
                }
                let boite: [u8; 16] = unb64u(&route[9..]).unwrap().try_into().unwrap();
                let jour = (self.maintenant / JOUR_MS) as u32;
                let l = self.depots.entry(boite).or_default();
                l.push((self.n, corps.clone(), jour));
                self.n += 1;
                json!({})
            }
            _ => panic!("requête inattendue : {nom}"),
        };
        Some(rendre(200, v))
    }

    /// Fiche écrite (`PUT /entry`, identités ajoutées) ; rend l'entrée signée.
    /// Ajoute l'âge de l'identité écrite par `j`, sauf jetable.
    fn attester(&mut self, mut v: Value, j: &Value) -> Value {
        let ik = j["ik"].as_str().unwrap();
        let jour = (self.maintenant / JOUR_MS) as u32;
        let ne = *self.nees.entry(ik.to_owned()).or_insert(jour);
        let fin = self.ajoutees.get(j["pseudo"].as_str().unwrap());
        if fin.is_none_or(|fin| *fin == 0) {
            v["age"] = b64u(&age(&self.cle, &unb64u(ik).unwrap(), ne)).into();
        }
        v
    }

    fn ecrire(&mut self, j: &Value) -> Vec<u8> {
        let pseudo = j["pseudo"].as_str().unwrap();
        let oct = |c: &str| unb64u(j[c].as_str().unwrap()).unwrap();
        assert_eq!(oct("s_boite").len(), 32);
        let jour = (self.maintenant / JOUR_MS) as u32;
        let signe = self.autre_pseudo.unwrap_or(pseudo);
        let jetable = self.ajoutees.get(pseudo).is_some_and(|fin| *fin > 0);
        let mut e = vec![signe.len() as u8 | if jetable { 0x80 } else { 0 }];
        e.extend_from_slice(signe.as_bytes());
        e.extend_from_slice(&oct("ik"));
        e.extend_from_slice(&jour.to_be_bytes());
        let enonce = [b"shhgone/v1/annuaire", &e[..]].concat();
        e.extend_from_slice(
            &self
                .faussaire
                .as_ref()
                .unwrap_or(&self.cle)
                .sign(&enonce)
                .to_bytes(),
        );
        let avant = self.fiches.get(pseudo);
        let f = Fiche {
            jetable,
            ik: oct("ik"),
            cle: oct("cle_demandes"),
            cert: oct("cert_cle"),
            boite: boite_demandes(&oct("s_boite").try_into().unwrap()),
            jour_cle: j["jour_cle"].as_u64().unwrap(),
            niveau: j["niveau"].as_str().unwrap().to_owned(),
            kps: avant.map(|f| f.kps.clone()).unwrap_or_default(),
            dernier: avant.map_or(0, |f| f.dernier),
        };
        self.fiches.insert(pseudo.to_owned(), f);
        e
    }

    /// Jeton valable (clé du jour, émetteur du site) jamais dépensé.
    pub fn depenser(&mut self, jeton: &[u8]) -> bool {
        jetons::verifier(&self.spki, HOTE, jeton).is_ok() && self.depenses.insert(jeton.to_vec())
    }

    /// Une requête de la fenêtre `id` : ouverte, et son compte pas épuisé.
    pub fn prendre(&mut self, id: &[u8], compte: impl Fn(&mut Fenetre) -> &mut u32) -> bool {
        let maintenant = self.maintenant;
        let f = <[u8; 16]>::try_from(id)
            .ok()
            .and_then(|id| self.fenetres.get_mut(&id));
        let Some(f) = f.filter(|f| f.fin > maintenant) else {
            return false;
        };
        let n = compte(f);
        if *n == 0 {
            return false;
        }
        *n -= 1;
        true
    }

    pub fn compter(&self, nom: &str) -> usize {
        self.journal.iter().filter(|x| *x == nom).count()
    }

    pub fn dernier_corps(&self) -> Value {
        serde_json::from_slice(self.corps.last().unwrap()).unwrap()
    }

    pub fn publies(&self) -> usize {
        self.journal.iter().filter(|x| *x == KPS).count()
    }

    /// L'app `i` ouvre une connexion : le serveur parle le premier.
    pub fn connecter(&mut self, i: usize) {
        self.annonces.remove(&i);
        self.courrier.retain(|c| c.0 != i);
        let base = [&[0x89][..], &self.base].concat();
        self.courrier.push((i, base));
        self.annoncer_cles(i);
    }

    fn annoncer_cles(&mut self, i: usize) {
        let mut kid = jetons::cle_id(&self.spki);
        kid[0] ^= u8::from(self.cle_marquee);
        let p = (self.maintenant / PERIODE_MS) as u32;
        let m = [&[0x8A][..], &p.to_be_bytes(), &kid, &kid, &kid].concat();
        self.courrier.push((i, m));
    }

    /// Le faux serveur des boîtes de conversation : un message de l'app `i`.
    pub fn boite_recu(&mut self, i: usize, m: &[u8]) {
        if m[0] == 0x0E {
            jetons::verifier(&self.spki, HOTE, &m[1..]).expect("laissez-passer faux");
            self.presentes.push((i, m[1..].to_vec()));
            self.annonces.insert(i);
            return self.annoncer_cles(i);
        }
        assert!(self.annonces.contains(&i), "message sans laissez-passer");
        let (membre, m) = match m[0] {
            0x0F => (Some(<[u8; 32]>::try_from(&m[1..33]).unwrap()), &m[33..]),
            _ => (None, m),
        };
        let id = m[1..17].to_vec();
        let refus = |code: u8| [&[0x83][..], &id, &[code]].concat();
        let res = |d: &[u8]| [&[0x87][..], &id, d].concat();
        match m[0] {
            0x01 => {
                for e in m[3..].chunks(56) {
                    let boite: [u8; 16] = e[..16].try_into().unwrap();
                    let lecture: [u8; 32] = e[16..48].try_into().unwrap();
                    let depuis = u64::from_be_bytes(e[48..].try_into().unwrap());
                    let x = self.boites.get(&boite);
                    let Some(x) = x.filter(|x| x.lit(&lecture)) else {
                        self.courrier.push((i, [&[0x84][..], &boite].concat()));
                        continue;
                    };
                    if x.fermee {
                        self.courrier.push((i, [&[0x88][..], &boite].concat()));
                        continue;
                    }
                    let depuis = x.lecteurs[&x.cle(&lecture)].max(depuis.min(x.rang));
                    for (r, t) in x.trames.range(depuis + 1..) {
                        let trame = [&[0x81][..], &boite, &r.to_be_bytes(), t].concat();
                        self.courrier.push((i, trame));
                    }
                    let rang = x.rang.to_be_bytes();
                    self.abonnes.push((i, boite));
                    self.courrier
                        .push((i, [&[0x85][..], &boite, &rang].concat()));
                }
            }
            0x02 => {
                if let Some(code) = self.depot_refuse.take() {
                    return self.courrier.push((i, refus(code)));
                }
                let boite = boite_de(m[17..49].try_into().unwrap());
                let ouverte = |x: &&mut BoiteConv| x.ouverte_a(membre);
                let Some(x) = self.boites.get_mut(&boite).filter(ouverte) else {
                    return self.courrier.push((i, refus(1)));
                };
                let k = u64::from(m[49]);
                let accuse = |premier: u64| [&[0x82][..], &id, &premier.to_be_bytes()].concat();
                if let Some(der) = x.depots.get(&id[..]) {
                    return self.courrier.push((i, accuse(der + 1 - k)));
                }
                let premier = x.rang + 1;
                for t in couper(&m[50..]) {
                    x.rang += 1;
                    x.trames.insert(x.rang, t);
                }
                x.depots.insert(id.clone(), x.rang);
                self.courrier.push((i, accuse(premier)));
                for rang in premier..=x.rang {
                    let trame =
                        [&[0x81][..], &boite, &rang.to_be_bytes(), &x.trames[&rang]].concat();
                    for (j, _) in self.abonnes.iter().filter(|a| a.1 == boite) {
                        self.courrier.push((*j, trame.clone()));
                    }
                }
            }
            0x03 => {
                let boite: [u8; 16] = m[1..17].try_into().unwrap();
                let lecture: [u8; 32] = m[17..49].try_into().unwrap();
                let rang = u64::from_be_bytes(m[49..57].try_into().unwrap());
                if let Some(x) = self.boites.get_mut(&boite)
                    && let cle = x.cle(&lecture)
                    && let Some(l) = x.lecteurs.get_mut(&cle)
                {
                    *l = rang.max(*l);
                }
            }
            // Volatile : relayée en direct aux autres abonnés, jamais rangée.
            0x04 => {
                let boite = boite_de(m[1..33].try_into().unwrap());
                let ferme = |x: &BoiteConv| x.fermee || !x.ouverte_a(membre);
                if self.boites.get(&boite).is_none_or(ferme) {
                    return;
                }
                self.volatiles += 1;
                let trame = [&[0x81][..], &boite, &[0; 8], &m[33..]].concat();
                for (j, _) in self.abonnes.iter().filter(|a| a.0 != i && a.1 == boite) {
                    self.courrier.push((*j, trame.clone()));
                }
            }
            // Identifiants du relais d'appel, pour un lecteur de la boîte.
            0x08 => {
                let boite: [u8; 16] = m[17..33].try_into().unwrap();
                let lecture: [u8; 32] = m[33..65].try_into().unwrap();
                let lecteur = |x: &&BoiteConv| x.lit(&lecture);
                let r = match self.boites.get(&boite).filter(lecteur) {
                    None => refus(1),
                    Some(x) if x.fermee => refus(9),
                    Some(_) => res(RELAIS_JSON.as_bytes()),
                };
                self.courrier.push((i, r));
            }
            // Liste d'un groupe : boîte neuve contre un jeton, sinon par un administrateur.
            0x10 => {
                let boite = boite_de(m[17..49].try_into().unwrap());
                let epoque = u64::from_be_bytes(m[49..57].try_into().unwrap());
                let (l, jeton) = m[58..].split_at(usize::from(m[57]) * 33);
                let lui = empreinte_lecteur(&membre.unwrap());
                let r = match self.boites.get(&boite) {
                    Some(x) if x.fermee => refus(9),
                    Some(x) if !x.administrateurs.contains(&lui) => refus(1),
                    Some(x) if x.groupe > Some(epoque) => refus(6),
                    None if jetons::verifier(&self.spki, HOTE, &jeton[2..]).is_err() => refus(5),
                    _ => {
                        let x = self.boites.entry(boite).or_default();
                        x.groupe = Some(epoque);
                        let avant = std::mem::take(&mut x.lecteurs);
                        x.administrateurs.clear();
                        for e in l.chunks(33) {
                            let j: [u8; 32] = e[..32].try_into().unwrap();
                            let curseur = avant.get(&j).copied().unwrap_or(x.rang);
                            x.lecteurs.insert(j, curseur);
                            if e[32] == 1 {
                                x.administrateurs.insert(j);
                            }
                        }
                        res(&boite)
                    }
                };
                self.courrier.push((i, r));
            }
            // L'invité prend sa place : son jeton d'accès ne vaut plus rien.
            0x11 => {
                let boite = boite_de(m[17..49].try_into().unwrap());
                let ouverte = |x: &&mut BoiteConv| x.ouverte_a(membre);
                let r = match self.boites.get_mut(&boite).filter(ouverte) {
                    None => refus(1),
                    Some(x) => {
                        x.lecteurs.remove(&x.cle(&membre.unwrap()));
                        x.lecteurs.insert(m[49..81].try_into().unwrap(), x.rang);
                        res(&boite)
                    }
                };
                self.courrier.push((i, r));
            }
            0x05..=0x07 => {
                let boite = boite_de(m[17..49].try_into().unwrap());
                if m[0] == 0x05 && !self.boites.contains_key(&boite) {
                    let jeton = &m[52 + usize::from(m[49]) * 32..];
                    if jetons::verifier(&self.spki, HOTE, jeton).is_err() {
                        return self.courrier.push((i, refus(5)));
                    }
                    self.boites.insert(boite, BoiteConv::default());
                }
                let ouverte = |x: &&mut BoiteConv| x.ouverte_a(membre);
                let Some(x) = self.boites.get_mut(&boite).filter(ouverte) else {
                    return self.courrier.push((i, refus(1)));
                };
                let r = match m[0] {
                    _ if x.fermee => refus(9),
                    0x05 => {
                        let n = usize::from(m[49]);
                        let rang = x.rang;
                        x.lecteurs = (0..n)
                            .map(|i| m[50 + i * 32..82 + i * 32].try_into().unwrap())
                            .map(|l: [u8; 32]| (l, x.lecteurs.get(&l).copied().unwrap_or(rang)))
                            .collect();
                        res(&boite)
                    }
                    0x06 => {
                        let p = &m[49..];
                        let epoque = u64::from_be_bytes(p[4..12].try_into().unwrap());
                        if x.point.as_ref().is_some_and(|(e, _)| epoque <= *e) {
                            refus(6)
                        } else {
                            x.point = Some((epoque, p.to_vec()));
                            res(&[])
                        }
                    }
                    _ => match &x.point {
                        Some((_, p)) => res(p),
                        None => refus(7),
                    },
                };
                self.courrier.push((i, r));
            }
            0x0A..=0x0C => {
                let (boite, lecture, reste) = match m[0] {
                    0x0A => (
                        boite_de(m[17..49].try_into().unwrap()),
                        &m[49..81],
                        &m[81..],
                    ),
                    _ => (m[17..33].try_into().unwrap(), &m[33..65], &m[65..]),
                };
                let lecteur = |x: &&BoiteConv| x.lit(lecture.try_into().unwrap());
                let r = match self.boites.get(&boite).filter(lecteur) {
                    None => refus(1),
                    Some(x) if x.fermee => refus(9),
                    Some(x) => {
                        let lecture = &x.cle(lecture.try_into().unwrap())[..];
                        let autres = x.lecteurs.keys().map(|l| l.to_vec());
                        let autres = autres.filter(|l| l != lecture).collect();
                        let f = &mut self.fichiers;
                        let fichier = || reste.try_into().unwrap();
                        let r = match m[0] {
                            0x0A => {
                                let (morceaux, jours) = reste.split_at(4);
                                let morceaux = u32::from_be_bytes(morceaux.try_into().unwrap());
                                let id = m[1..17].try_into().unwrap();
                                f.creer(lecture, autres, id, (morceaux, jours[0]))
                            }
                            0x0B => f.ouvrir(lecture, fichier()),
                            _ => f.finir(lecture, fichier()).map(|()| vec![]),
                        };
                        r.map_or_else(refus, |d| res(&d))
                    }
                };
                self.courrier.push((i, r));
            }
            // Fermée pour de bon : dit à chaque abonné. Boîte inconnue : même réponse (le vrai
            // serveur la refuse, ce que le client compte aussi comme une fin).
            0x09 => {
                let boite: [u8; 16] = m[17..33].try_into().unwrap();
                if let Some(x) = self.boites.get_mut(&boite) {
                    x.fermee = true;
                    for (j, _) in self.abonnes.iter().filter(|a| a.1 == boite) {
                        self.courrier.push((*j, [&[0x88][..], &boite].concat()));
                    }
                }
                self.courrier.push((i, res(&[])));
            }
            _ => {}
        }
    }
}

/// Dépôt d'une boîte de demandes : numéro, demande scellée, jour du dépôt.
pub type Depot = (u64, Vec<u8>, u32);

/// Boîte d'une conversation chez le faux serveur.
#[derive(Clone, Default)]
pub struct BoiteConv {
    pub trames: BTreeMap<u64, Vec<u8>>,
    pub rang: u64,
    /// Jeton de lecture → dernier rang acquitté.
    pub lecteurs: BTreeMap<[u8; 32], u64>,
    pub point: Option<(u64, Vec<u8>)>,
    /// Dépôt → rang de sa dernière trame.
    pub depots: BTreeMap<Vec<u8>, u64>,
    pub fermee: bool,
    /// Époque de la liste d'un groupe ; ses `lecteurs` sont alors des empreintes de jeton.
    pub groupe: Option<u64>,
    pub administrateurs: BTreeSet<[u8; 32]>,
}

impl BoiteConv {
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
}

pub fn fiche_json(f: &Fiche) -> Value {
    json!({
        "trouve": true,
        "ik": b64u(&f.ik),
        "cle_demandes": b64u(&f.cle),
        "jour_cle": f.jour_cle,
        "cert_cle": b64u(&f.cert),
        "boite": b64u(&f.boite),
        "jetable": f.jetable,
    })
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

/// Énoncé signé par l'`ik` du corps `j`.
fn signe(j: &Value, etiquette: &str, fin: &[u8]) {
    let oct = |k: &str| unb64u(j[k].as_str().unwrap()).unwrap();
    let jour = j["jour"].as_u64().unwrap() as u32;
    let m = [etiquette.as_bytes(), &jour.to_be_bytes(), &oct("ik"), fin].concat();
    let cle = VerifyingKey::from_bytes(&oct("ik").try_into().unwrap()).unwrap();
    let sig = Signature::from_slice(&oct("sig")).unwrap();
    cle.verify_strict(&m, &sig).unwrap();
}
