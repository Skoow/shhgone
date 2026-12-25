//! Contacts, part 2 : inscription à l'annuaire, face à un faux annuaire. Scénarios repris de
//! `web/src/contacts/contacts.test.ts`, sous leurs noms.
use ed25519_dalek::{Signer, SigningKey};
use serde_json::{Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_messagerie::annuaire::{self, Corps, Methode, Niveau, Requete};
use shhdrop_messagerie::contacts::{
    Action, Coffre, Contacts, Ecriture, Erreur, Evenement, Ouverture, Recue,
};
use shhdrop_messagerie::conversations::{self, Cx};
use shhdrop_salon::{CleIdentite, IdentiteCompte, Trousseau, lire_certificat};
use std::collections::BTreeMap;
use zeroize::Zeroizing;

const JOUR_MS: u64 = 86_400_000;
/// Jour du serveur (2031), autre que celui de l'appareil.
const JOUR: u32 = 22_300;
/// Jour de l'appareil au départ.
const AUJ: u32 = 20_800;
const ENTREE: &str = "PUT directory/entry";
const KPS: &str = "POST directory/keypackages";
const INVALIDE: Erreur = Erreur::Annuaire(annuaire::Erreur::ReponseInvalide);

#[derive(Clone)]
struct Fiche {
    ik: Vec<u8>,
    cle: Vec<u8>,
    jour_cle: u64,
    niveau: String,
    code: Option<String>,
    kps: Vec<Vec<u8>>,
    dernier: u64,
}

struct Serveur {
    cle: SigningKey,
    fiches: BTreeMap<String, Fiche>,
    /// « coffre », « etat » et chaque requête, dans l'ordre.
    journal: Vec<String>,
    /// Corps de chaque requête.
    corps: Vec<Vec<u8>>,
    maintenant: u64,
    /// Route sans réponse (réseau).
    coupee: Option<&'static str>,
    /// Route en panne (500).
    panne: Option<&'static str>,
    /// Serveur menteur : rend toujours la première entrée signée.
    premiere: Option<Option<Vec<u8>>>,
    /// Serveur menteur : entrées signées par une autre clé que celle qu'il publie.
    faussaire: Option<SigningKey>,
    /// Serveur menteur : entrées signées pour ce pseudo, avec l'`ik` demandée.
    autre_pseudo: Option<&'static str>,
}

impl Serveur {
    fn nouveau() -> Self {
        Self {
            cle: SigningKey::from_bytes(&[7; 32]),
            fiches: BTreeMap::new(),
            journal: Vec::new(),
            corps: Vec::new(),
            maintenant: u64::from(JOUR) * JOUR_MS + 1000,
            coupee: None,
            panne: None,
            premiere: None,
            faussaire: None,
            autre_pseudo: None,
        }
    }

    fn repondre(&mut self, pseudo: &str, r: &Requete) -> Option<Recue> {
        let nom = format!("{:?} {}", r.methode, r.route).replacen("Put", "PUT", 1);
        let nom = nom.replacen("Post", "POST", 1).replacen("Get", "GET", 1);
        self.journal.push(nom.clone());
        let corps = match &r.corps {
            Corps::Json(o) => o.to_vec(),
            Corps::Brut(o) => o.clone(),
            Corps::Aucun => Vec::new(),
        };
        self.corps.push(corps.clone());
        if self.coupee == Some(nom.as_str()) {
            return None;
        }
        let rendre = |statut: u16, v: Value| Recue {
            statut,
            date_ms: Some(self.maintenant),
            corps: v.to_string().into_bytes(),
        };
        if self.panne == Some(nom.as_str()) {
            return Some(rendre(500, json!({ "error": "panne" })));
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
                assert_eq!(oct("s_boite").len(), 32);
                let jour = (self.maintenant / JOUR_MS) as u32;
                let signe = self.autre_pseudo.unwrap_or(pseudo);
                let mut e = vec![signe.len() as u8];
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
                    ik: oct("ik"),
                    cle: oct("cle_demandes"),
                    jour_cle: j["jour_cle"].as_u64().unwrap(),
                    niveau: j["niveau"].as_str().unwrap().to_owned(),
                    code: j["code"].as_str().map(str::to_owned),
                    kps: avant.map(|f| f.kps.clone()).unwrap_or_default(),
                    dernier: avant.map_or(0, |f| f.dernier),
                };
                self.fiches.insert(pseudo.to_owned(), f);
                if let Some(p) = &mut self.premiere {
                    e = p.get_or_insert(e).clone();
                }
                json!({ "entree": b64u(&e) })
            }
            (Methode::Post, "directory/keypackages") => {
                assert!(r.session);
                let f = self.fiches.get_mut(pseudo).unwrap();
                let l = j["kps"].as_array().unwrap().iter();
                f.kps = l.map(|k| unb64u(k.as_str().unwrap()).unwrap()).collect();
                f.dernier = j["dernier_recours"].as_u64().unwrap();
                json!({})
            }
            _ => panic!("requête inattendue : {nom}"),
        };
        Some(rendre(200, v))
    }

    fn publies(&self) -> usize {
        self.journal.iter().filter(|x| *x == KPS).count()
    }
}

fn copie(c: &Coffre) -> Coffre {
    Coffre {
        identite: c.identite.clone(),
        boite: c.boite.clone(),
        qr: c.qr.clone(),
        niveau: c.niveau,
        code: c.code.clone(),
        demandes: c.demandes.clone(),
        entree: c.entree.clone(),
        appareil: c.appareil.clone(),
        conversations: Vec::new(),
    }
}

struct App {
    pseudo: &'static str,
    m: Contacts,
    coffre: Coffre,
    /// Enregistrement de l'appareil, tel qu'écrit.
    etat: Option<Vec<u8>>,
    /// Horloge de l'appareil (ms).
    t: u64,
    coffre_rate: u32,
    etat_rate: u32,
    etat_au_rang: Option<u32>,
    resultats: BTreeMap<u64, Result<(), Erreur>>,
    demande: u64,
    /// Trames `0x09` (fermer une boîte) parties.
    fermetures: usize,
}

impl App {
    /// Page ouverte sur ce coffre et cet enregistrement de l'appareil.
    fn page(pseudo: &'static str, coffre: Coffre, etat: Option<Vec<u8>>) -> Self {
        let m = Contacts::ouvrir(Ouverture {
            coffre: copie(&coffre),
            appareil: etat.clone().map(Zeroizing::new),
            pseudo: pseudo.to_owned(),
            compte: "empreinte-du-compte".to_owned(),
            enregistrements: Vec::new(),
        });
        Self {
            pseudo,
            m,
            coffre,
            etat,
            t: u64::from(AUJ) * JOUR_MS + 5000,
            coffre_rate: 0,
            etat_rate: 0,
            etat_au_rang: None,
            resultats: BTreeMap::new(),
            demande: 0,
            fermetures: 0,
        }
    }

    fn neuve(pseudo: &'static str) -> Self {
        Self::page(pseudo, Coffre::default(), None)
    }

    /// Compte inscrit (« trouvable »).
    fn compte(srv: &mut Serveur, pseudo: &'static str) -> Self {
        let mut a = Self::neuve(pseudo);
        assert_eq!(a.inscrire(srv, Niveau::Trouvable, None), Ok(()));
        a
    }

    /// Page suivante : même coffre, même enregistrement de l'appareil.
    fn recharger(self) -> Self {
        let mut a = Self::page(self.pseudo, self.coffre, self.etat);
        a.t = self.t;
        a
    }

    fn cx(&self) -> Cx {
        Cx {
            t: 0,
            maintenant: self.t,
            alea: 0,
        }
    }

    fn ecrire(&mut self, quoi: Ecriture) -> bool {
        if self.coffre_rate > 0 {
            self.coffre_rate -= 1;
            return false;
        }
        let c = &mut self.coffre;
        match quoi {
            Ecriture::Inscription { neuf, niveau, code } => {
                if let Some(n) = neuf {
                    c.identite.get_or_insert(n.identite);
                    c.boite.get_or_insert(n.boite);
                    c.qr.get_or_insert(n.qr);
                }
                c.niveau = Some(niveau);
                c.code = code;
            }
            Ecriture::Trousseau { avant, apres } => {
                if c.demandes != avant {
                    return false;
                }
                c.demandes = Some(apres);
            }
            Ecriture::Entree { entree, trousseau } => {
                c.entree = Some(entree);
                if let Some((avant, apres)) = trousseau
                    && c.demandes.as_ref() == Some(&avant)
                {
                    c.demandes = Some(apres);
                }
            }
            Ecriture::Appareil { identite } => c.appareil = Some(identite),
        }
        true
    }

    /// Fait ce que l'action demande ; rend la réponse à donner à la machine.
    fn executer(&mut self, srv: &mut Serveur, a: Action) -> Option<Evenement> {
        Some(match a {
            Action::Requete { requete, quoi } => {
                let reponse = srv.repondre(self.pseudo, &quoi);
                Evenement::Reponse { requete, reponse }
            }
            Action::Coffre { ecriture, quoi } => {
                srv.journal.push("coffre".into());
                let ok = self.ecrire(quoi);
                Evenement::CoffreEcrit { ecriture, ok }
            }
            Action::Appareil { ecriture, octets } => {
                srv.journal.push("etat".into());
                if let Some(n) = &mut self.etat_au_rang {
                    *n -= 1;
                    self.etat_rate = u32::from(*n == 0);
                }
                let ok = self.etat_rate == 0;
                if ok {
                    self.etat = Some(octets.to_vec());
                } else {
                    self.etat_rate -= 1;
                }
                Evenement::AppareilRange { ecriture, ok }
            }
            Action::Reponse { demande, resultat } => {
                assert!(self.resultats.insert(demande, resultat).is_none());
                return None;
            }
            Action::Conversations(a) => {
                use conversations::{Action as A, Evenement as E};
                Evenement::Conversations(match a {
                    A::Connecter { connexion } => E::Ouverte { connexion },
                    A::Envoyer { connexion, octets } if octets[0] == 0x09 => {
                        self.fermetures += 1;
                        let octets = [&[0x87][..], &octets[1..17]].concat();
                        E::Recu { connexion, octets }
                    }
                    _ => return None,
                })
            }
        })
    }

    fn derouler(&mut self, srv: &mut Serveur, mut actions: Vec<Action>) {
        let mut file = std::collections::VecDeque::new();
        loop {
            for a in actions.drain(..) {
                file.extend(self.executer(srv, a));
            }
            let Some(e) = file.pop_front() else {
                return;
            };
            let cx = self.cx();
            actions = self.m.traiter(&cx, e);
        }
    }

    /// Comme `derouler`, la `n`-ième écriture de l'enregistrement de l'appareil ratée.
    fn derouler_avec_etat_rate(&mut self, srv: &mut Serveur, actions: Vec<Action>, n: u32) {
        self.etat_au_rang = Some(n);
        self.derouler(srv, actions);
        self.etat_au_rang = None;
    }

    fn lancer(&mut self, niveau: Niveau, code: Option<&str>) -> (u64, Vec<Action>) {
        self.demande += 1;
        let e = Evenement::Inscrire {
            demande: self.demande,
            niveau,
            code: code.map(str::to_owned),
        };
        let cx = self.cx();
        (self.demande, self.m.traiter(&cx, e))
    }

    fn inscrire(
        &mut self,
        srv: &mut Serveur,
        niveau: Niveau,
        code: Option<&str>,
    ) -> Result<(), Erreur> {
        let (demande, actions) = self.lancer(niveau, code);
        self.derouler(srv, actions);
        self.resultats
            .remove(&demande)
            .expect("inscription sans réponse")
    }

    fn trouvable(&mut self, srv: &mut Serveur) -> Result<(), Erreur> {
        self.inscrire(srv, Niveau::Trouvable, None)
    }

    fn etat(&self) -> Value {
        serde_json::from_slice(self.etat.as_ref().unwrap()).unwrap()
    }

    fn kps_gardes(&self) -> Vec<Vec<u8>> {
        let l = self.etat()["kps"].as_array().unwrap().clone();
        l.iter()
            .map(|k| unb64u(k.as_str().unwrap()).unwrap())
            .collect()
    }

    /// Clé publique de l'appareil, lue dans l'identité gardée.
    fn cle_appareil(&self) -> [u8; 32] {
        let e = unb64u(self.etat()["identite"].as_str().unwrap()).unwrap();
        *IdentiteCompte::importer(&e)
            .unwrap()
            .certificat()
            .appareil()
    }

    fn demandes(&self) -> Vec<u8> {
        self.coffre.demandes.as_ref().unwrap().to_vec()
    }

    fn ik(&self) -> [u8; 32] {
        CleIdentite::depuis_graine(self.coffre.identite.as_ref().unwrap()).ik()
    }
}

fn hex(o: &[u8]) -> String {
    o.iter().map(|x| format!("{x:02x}")).collect()
}

fn contient(o: &[u8], x: &[u8]) -> bool {
    o.windows(x.len()).any(|f| f == x)
}

/// Jour du certificat porté par la credential d'un KeyPackage : `ik` ‖ appareil ‖ jour.
fn jour_du_certificat(kp: &[u8], ik: &[u8; 32]) -> u32 {
    let i = kp.windows(32).position(|f| f == ik).unwrap();
    lire_certificat(&kp[i..i + 132]).unwrap().jour()
}

#[test]
fn identite_boite_et_qr_ecrits_au_coffre_avant_toute_requete_certificat_au_jour_du_serveur_20_keypackages()
 {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    // Identité, puis trousseau des clés de demandes, gardés avant la publication ; l'identité
    // d'appareil au coffre, puis gardée avec ses KeyPackages avant leur publication.
    let attendu = [
        "coffre",
        "coffre",
        ENTREE,
        "GET directory/key",
        "coffre",
        "coffre",
        "etat",
        KPS,
        "etat",
    ];
    assert_eq!(srv.journal, attendu);
    let d = a.demandes();
    assert_eq!((d.len(), &d[..2]), (42, &[1, 1][..]));
    let c = &a.coffre;
    let (graine, qr) = (c.identite.clone().unwrap(), c.qr.clone().unwrap());
    let s_boite = c.boite.clone().unwrap();
    assert!(c.entree.is_some() && c.appareil.is_some());
    assert_eq!(c.niveau, Some(Niveau::Trouvable));
    let f = srv.fiches["alice"].clone();
    assert_eq!((f.kps.len(), f.dernier), (20, 0));
    assert_eq!(f.ik, a.ik());
    assert_eq!((f.niveau.as_str(), f.code), ("trouvable", None));
    // Clé de demandes publiée : celle du trousseau, au jour de l'appareil.
    let k = Trousseau::importer(&d).unwrap();
    let k = k
        .cle_certifiee(&CleIdentite::depuis_graine(&graine))
        .unwrap();
    assert_eq!((f.cle, f.jour_cle), (k.cle.to_vec(), u64::from(AUJ)));
    // Certificat au jour du serveur, jamais celui de l'appareil.
    assert_eq!(jour_du_certificat(&f.kps[1], &a.ik()), JOUR);
    assert_eq!(a.m.jour(), JOUR);
    // KeyPackages publiés oubliés de l'enregistrement, gardés comme « publiés ».
    assert!(a.kps_gardes().is_empty());
    assert_eq!(a.etat()["publies"].as_array().unwrap().len(), 20);
    assert_eq!(a.etat()["decisions"], 0);
    // Rien de secret ne part : ni la graine, ni le secret du QR, ni le trousseau, ni l'identité
    // d'appareil ; `s_boite` seulement avec l'entrée.
    let appareil = c.appareil.clone().unwrap();
    for (corps, nom) in srv
        .corps
        .iter()
        .zip(srv.journal.iter().filter(|x| x.contains(' ')))
    {
        let secrets: [&[u8]; 4] = [&graine[..], &qr[..], &d[2..34], &appareil[..32]];
        for s in secrets {
            assert!(!contient(corps, hex(s).as_bytes()));
            assert!(!contient(corps, b64u(s).as_bytes()));
        }
        assert_eq!(
            contient(corps, b64u(&s_boite[..]).as_bytes()),
            nom == ENTREE
        );
    }
    assert!(a.m.conversations().is_some());
    // Une seconde inscription garde la même identité, et ne republie aucun KeyPackage.
    assert_eq!(a.inscrire(&mut srv, Niveau::Introuvable, None), Ok(()));
    assert_eq!(a.coffre.niveau, Some(Niveau::Introuvable));
    assert_eq!(a.coffre.identite, Some(graine));
    assert_eq!(a.coffre.qr, Some(qr));
    assert_eq!(a.coffre.boite, Some(s_boite));
    assert_eq!(srv.fiches["alice"].niveau, "introuvable");
    assert_eq!(srv.publies(), 1);
}

#[test]
fn cle_du_jour_de_l_appareil_neuve_au_7e_jour_gardee_au_coffre_avant_d_etre_publiee_l_ancienne_gardee_31_jours_plus_apres()
 {
    let mut srv = Serveur::nouveau();
    let mut b = App::compte(&mut srv, "bob");
    let t0 = b.t;
    let cle0 = srv.fiches["bob"].cle.clone();
    assert_eq!(srv.fiches["bob"].jour_cle, u64::from(AUJ));
    let t1 = b.demandes();
    // Avant 7 jours : rien ne change, aucune écriture de coffre pour le trousseau.
    b.t = t0 + 6 * JOUR_MS;
    let n = srv.journal.len();
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.journal[n..], [ENTREE]);
    assert_eq!((&srv.fiches["bob"].cle, b.demandes()), (&cle0, t1.clone()));
    // 7e jour : clé neuve ; publication perdue : le trousseau du coffre la porte déjà, non publiée.
    b.t = t0 + 7 * JOUR_MS;
    srv.coupee = Some(ENTREE);
    let n = srv.journal.len();
    assert_eq!(b.trouvable(&mut srv), Err(Erreur::Reseau));
    srv.coupee = None;
    assert_eq!(srv.journal[n..], ["coffre", ENTREE]);
    let t2 = b.demandes();
    assert_eq!(t2[..2], [1, 2]);
    assert_eq!(srv.fiches["bob"].cle, cle0);
    // Publiée à l'essai suivant, sans autre clé neuve ; puis notée publiée au coffre.
    let n = srv.journal.len();
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.journal[n..], [ENTREE, "coffre"]);
    assert_ne!(srv.fiches["bob"].cle, cle0);
    assert_eq!(srv.fiches["bob"].jour_cle, u64::from(AUJ) + 7);
    assert_eq!(b.demandes()[..42], t2[..42]);
    assert_ne!(b.demandes(), t2);
    // L'ancienne clé reste au coffre 31 jours après son remplacement.
    b.t = t0 + 38 * JOUR_MS;
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert!(contient(&b.demandes(), &t1[2..34]));
    // Au-delà, elle en est effacée.
    b.t = t0 + 39 * JOUR_MS;
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert!(!contient(&b.demandes(), &t1[2..34]));
}

/// Le trousseau a changé au coffre (autre appareil) depuis la lecture : rien n'est publié.
#[test]
fn trousseau_change_ailleurs_rien_n_est_publie() {
    let mut srv = Serveur::nouveau();
    let mut b = App::compte(&mut srv, "bob");
    b.t += 7 * JOUR_MS;
    let ailleurs = Trousseau::nouveau(&[9; 32], AUJ + 7).exporter();
    b.coffre.demandes = Some(ailleurs.clone());
    let n = srv.journal.len();
    assert_eq!(b.trouvable(&mut srv), Err(Erreur::Coffre));
    assert_eq!(srv.journal[n..], ["coffre"]);
    assert_eq!(b.coffre.demandes, Some(ailleurs));
}

#[test]
fn niveau_et_code_au_coffre() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    assert_eq!(
        (a.coffre.niveau, a.coffre.code.clone()),
        (Some(Niveau::Trouvable), None)
    );
    assert_eq!(a.inscrire(&mut srv, Niveau::Code, Some("0427")), Ok(()));
    assert_eq!(
        (a.coffre.niveau, a.coffre.code.as_deref()),
        (Some(Niveau::Code), Some("0427"))
    );
    let f = &srv.fiches["alice"];
    assert_eq!(
        (f.niveau.as_str(), f.code.as_deref()),
        ("code", Some("0427"))
    );
    assert_eq!(a.inscrire(&mut srv, Niveau::Code, Some("1234")), Ok(()));
    assert_eq!(a.coffre.code.as_deref(), Some("1234"));
    assert_eq!(srv.fiches["alice"].code.as_deref(), Some("1234"));
    assert_eq!(a.inscrire(&mut srv, Niveau::Introuvable, None), Ok(()));
    assert_eq!(
        (a.coffre.niveau, a.coffre.code.clone()),
        (Some(Niveau::Introuvable), None)
    );
    let f = &srv.fiches["alice"];
    assert_eq!((f.niveau.as_str(), f.code.clone()), ("introuvable", None));
}

/// Part de `rechargement_garde_identite` : même clé d'appareil, aucun KeyPackage republié.
#[test]
fn rechargement_garde_identite() {
    let mut srv = Serveur::nouveau();
    let b1 = App::compte(&mut srv, "bob");
    let (identite, cle) = (b1.etat()["identite"].clone(), b1.cle_appareil());
    assert!(identite.is_string());
    assert!(b1.kps_gardes().is_empty());
    let mut b2 = b1.recharger();
    let n = srv.journal.len();
    assert_eq!(b2.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.journal[n..], [ENTREE, "GET directory/key"]);
    assert_eq!(srv.publies(), 1);
    assert_eq!(
        (b2.etat()["identite"].clone(), b2.cle_appareil()),
        (identite, cle)
    );
    assert!(b2.m.conversations().is_some());
}

/// Enregistrement de l'appareil perdu (ou nouvel appareil) : l'identité d'appareil du coffre est
/// reprise, avec 20 KeyPackages neufs, gardés avant d'être publiés.
#[test]
fn enregistrement_perdu_identite_du_coffre_keypackages_neufs() {
    let mut srv = Serveur::nouveau();
    let b1 = App::compte(&mut srv, "bob");
    let (cle, avant) = (b1.cle_appareil(), srv.fiches["bob"].kps.clone());
    let au_coffre = b1.coffre.appareil.clone();
    let mut b2 = App::page("bob", b1.coffre, None);
    let n = srv.journal.len();
    assert_eq!(b2.trouvable(&mut srv), Ok(()));
    assert_eq!(
        srv.journal[n..],
        [ENTREE, "GET directory/key", "etat", KPS, "etat"]
    );
    assert_eq!(b2.cle_appareil(), cle);
    assert_eq!(b2.coffre.appareil, au_coffre);
    let f = &srv.fiches["bob"];
    assert_eq!(f.kps.len(), 20);
    assert!(f.kps.iter().all(|k| !avant.contains(k)));
}

/// Identité d'appareil d'une autre graine (coffre remplacé) : jamais reprise.
#[test]
fn identite_d_une_autre_graine_refaite() {
    let mut srv = Serveur::nouveau();
    let a = App::compte(&mut srv, "alice");
    let mut b = App::page("bob", Coffre::default(), a.etat.clone());
    b.coffre.appareil = a.coffre.appareil.clone();
    b.m = App::page("bob", copie(&b.coffre), a.etat.clone()).m;
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_ne!(b.cle_appareil(), a.cle_appareil());
    assert_ne!(b.coffre.appareil, a.coffre.appareil);
    let kp = &srv.fiches["bob"].kps[0];
    assert_eq!(jour_du_certificat(kp, &b.ik()), JOUR);
}

#[test]
fn keypackages_gardes_avant_leur_publication_publication_perdue_publies_a_la_page_suivante_tels_quels()
 {
    let mut srv = Serveur::nouveau();
    srv.panne = Some(KPS);
    let mut c = App::neuve("bob");
    let refus = annuaire::Erreur::Serveur {
        statut: 500,
        code: "panne".into(),
    };
    assert_eq!(c.trouvable(&mut srv), Err(Erreur::Annuaire(refus)));
    assert!(c.m.conversations().is_none());
    let gardes = c.kps_gardes();
    assert_eq!(gardes.len(), 20);
    srv.panne = None;
    let mut b = c.recharger();
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.fiches["bob"].kps, gardes);
    assert!(b.kps_gardes().is_empty());
    let n = srv.journal.len();
    assert_eq!(srv.journal[n - 2..], [KPS, "etat"]);
    // Même page, sans réseau cette fois : refaits à l'inscription suivante, tels quels.
    let mut d = App::neuve("dan");
    srv.coupee = Some(KPS);
    assert_eq!(d.trouvable(&mut srv), Err(Erreur::Reseau));
    srv.coupee = None;
    let gardes = d.kps_gardes();
    assert_eq!(d.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.fiches["dan"].kps, gardes);
}

#[test]
fn entree_d_annuaire_d_un_autre_compte_signature_valable_refusee() {
    let mut srv = Serveur::nouveau();
    srv.premiere = Some(None);
    App::compte(&mut srv, "alice");
    let mut b = App::neuve("bob");
    assert_eq!(b.trouvable(&mut srv), Err(INVALIDE));
    assert!(b.coffre.entree.is_none());
    assert!(b.etat.is_none());
    assert!(b.m.conversations().is_none());
    // Même pseudo, autre `ik` : refusée aussi.
    let mut a2 = App::neuve("alice");
    assert_eq!(a2.trouvable(&mut srv), Err(INVALIDE));
    assert!(a2.coffre.entree.is_none());
    // Même `ik`, autre pseudo : refusée aussi.
    srv.premiere = None;
    srv.autre_pseudo = Some("mallory");
    let mut c = App::neuve("carole");
    assert_eq!(c.trouvable(&mut srv), Err(INVALIDE));
    assert!(c.coffre.entree.is_none() && c.etat.is_none());
}

/// Entrée signée par une autre clé que celle de l'annuaire : refusée, rien n'est gardé ni publié.
#[test]
fn entree_mal_signee_refusee() {
    let mut srv = Serveur::nouveau();
    srv.faussaire = Some(SigningKey::from_bytes(&[8; 32]));
    let mut b = App::neuve("bob");
    assert_eq!(b.trouvable(&mut srv), Err(INVALIDE));
    assert_eq!(srv.publies(), 0);
    assert!(b.coffre.entree.is_none() && b.etat.is_none());
    assert_eq!(b.m.jour(), 0);
    // Refaite face au vrai annuaire : même identité, même clé de demandes.
    let (graine, t) = (b.coffre.identite.clone(), b.demandes());
    srv.faussaire = None;
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_eq!((b.coffre.identite.clone(), b.demandes()), (graine, t));
}

#[test]
fn fermer_pendant_inscrire_annuaire_refus_ferme_messagerie_jamais_laissee_ouverte() {
    let mut srv = Serveur::nouveau();
    let a = App::compte(&mut srv, "alice");
    let mut c = a.recharger();
    let (demande, actions) = c.lancer(Niveau::Trouvable, None);
    assert!(matches!(actions[..], [Action::Requete { .. }]));
    let cx = c.cx();
    let fin = c.m.traiter(&cx, Evenement::Fermer);
    assert!(matches!(
        fin[..],
        [Action::Reponse { demande: d, resultat: Err(Erreur::Ferme) }] if d == demande
    ));
    // La réponse arrive après : plus rien ne se fait.
    let n = srv.journal.len();
    c.derouler(&mut srv, actions);
    assert_eq!(srv.journal[n..], [ENTREE]);
    assert!(c.resultats.is_empty());
    assert!(c.m.conversations().is_none());
    assert_eq!(c.trouvable(&mut srv), Err(Erreur::Ferme));
}

/// Fermée à n'importe quelle étape de la première inscription : la réponse attendue arrive
/// ensuite, plus rien ne part.
#[test]
fn fermer_a_chaque_etape_plus_rien_ne_part() {
    for etape in 0..9 {
        let mut srv = Serveur::nouveau();
        let mut a = App::neuve("alice");
        let (demande, mut actions) = a.lancer(Niveau::Trouvable, None);
        let cx = a.cx();
        for _ in 0..etape {
            assert_eq!(actions.len(), 1, "{etape}");
            let e = a.executer(&mut srv, actions.remove(0)).unwrap();
            actions = a.m.traiter(&cx, e);
        }
        assert_eq!(actions.len(), 1, "{etape}");
        let fin = a.m.traiter(&cx, Evenement::Fermer);
        assert!(
            matches!(
                fin[..],
                [Action::Reponse { demande: d, resultat: Err(Erreur::Ferme) }] if d == demande
            ),
            "{etape}"
        );
        let e = a.executer(&mut srv, actions.remove(0)).unwrap();
        assert!(a.m.traiter(&cx, e).is_empty(), "{etape}");
        assert!(a.m.conversations().is_none());
    }
}

/// Fermer après l'inscription : les conversations sont lâchées.
#[test]
fn fermer_apres_l_inscription() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let cx = a.cx();
    a.m.traiter(&cx, Evenement::Fermer);
    assert!(a.m.conversations().is_none());
}

#[test]
fn deux_inscriptions_a_la_fois_la_seconde_refusee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::neuve("alice");
    let (premiere, actions) = a.lancer(Niveau::Trouvable, None);
    let (seconde, refus) = a.lancer(Niveau::Introuvable, None);
    a.derouler(&mut srv, refus);
    assert_eq!(a.resultats.remove(&seconde), Some(Err(Erreur::EnCours)));
    a.derouler(&mut srv, actions);
    assert_eq!(a.resultats.remove(&premiere), Some(Ok(())));
    assert_eq!(srv.fiches["alice"].niveau, "trouvable");
}

/// Chaque écriture du coffre ratée arrête l'inscription avant la requête suivante ; la refaire
/// reprend sans rien refaire de ce qui est gardé.
#[test]
fn coffre_en_panne_a_chaque_etape() {
    // (écritures réussies avant la panne, journal de l'essai raté).
    let cas: [(u32, &[&str]); 4] = [
        (0, &["coffre"]),
        (1, &["coffre", "coffre"]),
        (
            2,
            &["coffre", "coffre", ENTREE, "GET directory/key", "coffre"],
        ),
        (
            3,
            &[
                "coffre",
                "coffre",
                ENTREE,
                "GET directory/key",
                "coffre",
                "coffre",
            ],
        ),
    ];
    for (avant, journal) in cas {
        let mut srv = Serveur::nouveau();
        let mut a = App::neuve("alice");
        let (demande, actions) = a.lancer(Niveau::Trouvable, None);
        let mut file = actions;
        let mut ecrites = 0;
        while a.resultats.is_empty() {
            let x = file.remove(0);
            if matches!(x, Action::Coffre { .. }) {
                a.coffre_rate = u32::from(ecrites == avant);
                ecrites += 1;
            }
            assert!(file.is_empty());
            let cx = a.cx();
            file = match a.executer(&mut srv, x) {
                Some(e) => a.m.traiter(&cx, e),
                None => Vec::new(),
            };
        }
        assert_eq!(
            a.resultats.remove(&demande),
            Some(Err(Erreur::Coffre)),
            "{avant}"
        );
        assert_eq!(srv.journal, journal, "{avant}");
        assert!(a.etat.is_none() && srv.publies() == 0);
        let graine = a.coffre.identite.clone();
        let trousseau = a.coffre.demandes.clone();
        assert_eq!(a.trouvable(&mut srv), Ok(()), "{avant}");
        if avant > 0 {
            assert_eq!(a.coffre.identite, graine);
        }
        if avant > 1 {
            assert_eq!(
                a.coffre.demandes.as_ref().map(|d| &d[..42]),
                trousseau.as_ref().map(|d| &d[..42])
            );
        }
        assert_eq!(srv.fiches["alice"].kps.len(), 20);
    }
}

/// Enregistrement de l'appareil qui ne s'écrit pas : aucun KeyPackage n'est publié.
#[test]
fn etat_en_panne_aucun_keypackage_publie() {
    let mut srv = Serveur::nouveau();
    let mut a = App::neuve("alice");
    a.etat_rate = 1;
    assert_eq!(a.trouvable(&mut srv), Err(Erreur::Rangement));
    assert_eq!(srv.publies(), 0);
    assert!(a.etat.is_none() && a.m.conversations().is_none());
    // Refaite : la même identité d'appareil (celle du coffre), gardée puis publiée.
    let au_coffre = a.coffre.appareil.clone();
    let n = srv.journal.len();
    assert_eq!(a.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.journal[n..], [ENTREE, "etat", KPS, "etat"]);
    assert_eq!(a.coffre.appareil, au_coffre);
    assert_eq!(srv.fiches["alice"].kps.len(), 20);
    // Publiés, mais l'oubli ne s'écrit pas : republiés tels quels à la page suivante.
    let mut c = App::neuve("carole");
    let (_, actions) = c.lancer(Niveau::Trouvable, None);
    // Deuxième écriture de l'état (l'oubli) ratée.
    c.derouler_avec_etat_rate(&mut srv, actions, 2);
    assert_eq!(c.resultats.values().next(), Some(&Err(Erreur::Rangement)));
    let gardes = c.kps_gardes();
    assert_eq!(gardes.len(), 20);
    let mut c = c.recharger();
    assert_eq!(c.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.fiches["carole"].kps, gardes);
    assert!(c.kps_gardes().is_empty());
}

/// Les `blocages` des conversations passent par l'enregistrement de l'appareil, écrit ici.
#[test]
fn blocages_dans_l_enregistrement_de_l_appareil() {
    let mut srv = Serveur::nouveau();
    let a = App::compte(&mut srv, "alice");
    let mut v = a.etat();
    v["blocages"] = json!([{ "boite": hex(&[5; 16]), "lecture": b64u(&[6; 32]) }]);
    let etat = Some(v.to_string().into_bytes());
    // L'écriture rate : le blocage reste gardé.
    let mut b = App::page("alice", copie(&a.coffre), etat.clone());
    b.etat_rate = 1;
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_eq!(b.fermetures, 1);
    assert_eq!(b.etat().get("blocages"), v.get("blocages"));
    // Elle réussit : retiré, le reste de l'enregistrement inchangé.
    let mut c = App::page("alice", a.coffre, etat);
    assert_eq!(c.trouvable(&mut srv), Ok(()));
    assert_eq!(c.fermetures, 1);
    v.as_object_mut().unwrap().remove("blocages");
    assert_eq!(c.etat(), v);
}
