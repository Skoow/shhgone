//! Le compte d'un téléphone sur le vrai serveur : passkey et puce (rôle du système), requêtes du moteur,
//! coffres scellés.
use crate::serveur::{Aiguille, Reponse, Serveur, alea, base64};
use aes_gcm::aead::{AeadInOut, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce, Tag};
use p256::ecdsa::signature::Signer;
use p256::ecdsa::{Signature, SigningKey};
use serde_json::{Value, json};
use shhdrop_core::cles::{
    compte_par_prf, compte_par_recup, enveloppe_prf, ouvrir_contenu, sceller_contenu, tirer,
};
use shhdrop_core::compte::{CleRecup, cle_prive, cle_profil, kek_prf};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::jetons;
use shhdrop_core::kdf::sha256;
use shhdrop_messagerie::annuaire::{self, Corps, Methode, Requete};
use shhdrop_messagerie::coffres::{
    self, Echec, Ecrit, Langue, Lu, Prive, Sorte, clair, decouper, donnees_authentifiees,
    json_du_clair,
};
use shhdrop_messagerie::compte::{
    self, Appareil, Demande, Entree, Enveloppe, Ouverte, Ouvre, lire_ceremonie, lire_entree,
};
use shhdrop_messagerie::hasard;
use shhdrop_messagerie::inscription::{Cree, Fin, Inscription, Prf};
use shhdrop_messagerie::session::Veille;
use std::time::{Duration, Instant};
use zeroize::Zeroizing;

type Cle = [u8; 32];

pub fn chiffrer(cle: &Cle, ad: &[u8], clair: &[u8]) -> ([u8; 12], Vec<u8>) {
    let (nonce, mut c) = (alea(), clair.to_vec());
    let aes = Aes256Gcm::new(cle.into());
    let t = aes.encrypt_inout_detached(&Nonce::from(nonce), ad, (&mut c[..]).into());
    c.extend_from_slice(&t.unwrap());
    (nonce, c)
}

pub fn dechiffrer(cle: &Cle, ad: &[u8], nonce: [u8; 12], c: &[u8]) -> Option<Vec<u8>> {
    let (c, t) = c.split_at_checked(c.len().checked_sub(16)?)?;
    let (mut c, t) = (c.to_vec(), Tag::try_from(t).ok()?);
    let aes = Aes256Gcm::new(cle.into());
    let r = aes.decrypt_inout_detached(&Nonce::from(nonce), ad, (&mut c[..]).into(), &t);
    r.ok().map(|()| c)
}

fn aleatoire() -> SigningKey {
    SigningKey::from_slice(&alea::<32>()).unwrap()
}

/// Clé publique P-256 non compressée.
fn publique(c: &SigningKey) -> Vec<u8> {
    c.verifying_key().to_sec1_point(false).as_bytes().to_vec()
}

#[derive(Clone)]
struct Passkey {
    id: [u8; 32],
    cle: SigningKey,
    prf: Cle,
}

#[derive(Clone)]
pub struct Compte {
    pub pseudo: String,
    pub h: [u8; 16],
    pub session: String,
    k_compte: Cle,
    recup: [u8; 16],
    /// Clé du contenu, au trousseau, et scellée.
    contenu: (Cle, Enveloppe),
    passkey: Passkey,
    /// Clé de l'appareil : « Se déconnecter » la garde.
    appareil: SigningKey,
}

fn poster(srv: &Serveur, route: &str, corps: &Value, session: Option<&str>) -> Reponse {
    poster_de(srv, route, corps, session, false)
}

/// `site` : la requête vient d'un navigateur.
fn poster_de(
    srv: &Serveur,
    route: &str,
    corps: &Value,
    session: Option<&str>,
    site: bool,
) -> Reponse {
    let session = session.map(|s| ("X-Shh-Session", s.to_owned()));
    let origine = site.then(|| ("Origin", srv.origine()));
    let entetes: Vec<_> = session.into_iter().chain(origine).collect();
    let corps = corps.to_string();
    let corps = Some(("application/json", corps.as_bytes()));
    let r = srv.requete("POST", &format!("/api/account/{route}"), &entetes, corps);
    r.expect("serveur injoignable")
}

/// Preuve anti-robot, à envoyer 3 s au moins après l'avoir reçue.
pub fn preuve(srv: &Serveur) -> Value {
    let recu = Instant::now();
    let d = srv
        .requete("GET", "/api/captcha", &[], None)
        .unwrap()
        .json();
    let (sel, defi) = (
        d["salt"].as_str().unwrap(),
        d["challenge"].as_str().unwrap(),
    );
    let max = d["maxNumber"].as_u64().unwrap();
    let bon = |n: &u64| crate::serveur::hex(&sha256(format!("{sel}{n}").as_bytes())) == defi;
    let n = (0..=max).find(bon).expect("défi sans solution");
    let p = json!({ "algorithm": d["algorithm"], "challenge": defi, "number": n, "salt": sel,
        "signature": d["signature"] });
    std::thread::sleep(Duration::from_millis(3100).saturating_sub(recu.elapsed()));
    json!({ "altcha": base64(p.to_string().as_bytes()), "hp": "", "shown_at": d["shown_at"] })
}

fn joindre(mut a: Value, b: Value) -> Value {
    let Value::Object(b) = b else { unreachable!() };
    a.as_object_mut().unwrap().extend(b);
    a
}

/// `clientDataJSON` d'une cérémonie.
fn client(srv: &Serveur, sorte: &str, options: &Value) -> Vec<u8> {
    let c = json!({ "type": sorte, "challenge": options["challenge"], "origin": srv.origine(),
        "crossOrigin": false });
    c.to_string().into_bytes()
}

/// CBOR d'une suite d'octets.
fn cbor(o: &[u8]) -> Vec<u8> {
    let n = o.len();
    let tete = if n < 24 {
        vec![0x40 | n as u8]
    } else {
        vec![0x59, (n >> 8) as u8, n as u8]
    };
    [tete, o.to_vec()].concat()
}

pub fn lue(r: &Reponse) -> annuaire::Reponse<'_> {
    annuaire::Reponse {
        statut: r.statut,
        date_ms: None,
        corps: &r.corps,
    }
}

fn champs(p: &Value) -> compte::Preuve<'_> {
    let de = |k: &str| p[k].as_str().unwrap();
    compte::Preuve {
        altcha: de("altcha"),
        hp: de("hp"),
        shown_at: de("shown_at"),
    }
}

impl Passkey {
    /// Présente, vérifiée, sauvegardable et sauvegardée ; compteur toujours nul, comme elles.
    const DRAPEAUX: u8 = 0x01 | 0x04 | 0x08 | 0x10;

    fn neuve() -> Self {
        Self {
            id: alea(),
            cle: aleatoire(),
            prf: alea(),
        }
    }

    fn creer(&self, srv: &Serveur, options: &Value) -> Value {
        let p = publique(&self.cle);
        // {1: 2, 3: -7, -1: 1, -2: x, -3: y}
        let mut cose = vec![0xA5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 32];
        cose.extend_from_slice(&p[1..33]);
        cose.extend_from_slice(&[0x22, 0x58, 32]);
        cose.extend_from_slice(&p[33..]);
        let rp = sha256(options["rp"]["id"].as_str().unwrap().as_bytes());
        let drapeaux = [Self::DRAPEAUX | 0x40, 0, 0, 0, 0];
        let donnees = [&rp[..], &drapeaux, &[0; 16], &[0, 32], &self.id, &cose].concat();
        // {"fmt": "none", "attStmt": {}, "authData": …}
        let mut att = b"\xA3\x63fmt\x64none\x67attStmt\xA0\x68authData".to_vec();
        att.extend(cbor(&donnees));
        let client = client(srv, "webauthn.create", options);
        json!({ "id": b64u(&self.id), "rawId": b64u(&self.id), "type": "public-key",
            "authenticatorAttachment": "platform",
            "response": { "clientDataJSON": b64u(&client), "attestationObject": b64u(&att),
                "transports": ["internal", "hybrid"] },
            "clientExtensionResults": { "credProps": { "rk": true }, "prf": { "enabled": true } } })
    }

    fn obtenir(&self, srv: &Serveur, options: &Value, h: &[u8]) -> Value {
        let rp = sha256(options["rpId"].as_str().unwrap().as_bytes());
        let donnees = [&rp[..], &[Self::DRAPEAUX, 0, 0, 0, 0]].concat();
        let client = client(srv, "webauthn.get", options);
        let s: Signature = self.cle.sign(&[&donnees[..], &sha256(&client)].concat());
        json!({ "id": b64u(&self.id), "rawId": b64u(&self.id), "type": "public-key",
            "authenticatorAttachment": "platform",
            "response": { "clientDataJSON": b64u(&client), "authenticatorData": b64u(&donnees),
                "signature": b64u(s.to_der().as_bytes()), "userHandle": b64u(h) },
            "clientExtensionResults": {} })
    }
}

impl Compte {
    /// Inscription du moteur, jusqu'à la clé vérifiée. `prf` : la création donne la sortie PRF.
    pub fn commencer(srv: &Serveur, pseudo: &str, prf: bool) -> (Self, Inscription) {
        let mut c = Self {
            pseudo: pseudo.to_owned(),
            h: [0; 16],
            session: String::new(),
            k_compte: [0; 32],
            recup: [0; 16],
            contenu: ([0; 32], [0; 60]),
            passkey: Passkey::neuve(),
            appareil: aleatoire(),
        };
        let r = c.demander(srv, &compte::inscrire(&champs(&preuve(srv))));
        let mut i = Inscription::ouvrir(&lue(&r)).unwrap();
        assert!(c.libre(srv, &mut i, pseudo));
        let options: Value = serde_json::from_str(&i.options().unwrap()).unwrap();
        let h = unb64u(options["user"]["id"].as_str().unwrap());
        c.h = h.unwrap().try_into().unwrap();
        let mut cred = c.passkey.creer(srv, &options);
        if prf {
            cred["clientExtensionResults"]["prf"]["results"] =
                json!({ "first": b64u(&c.passkey.prf) });
        }
        match i.passkey(cred.to_string().as_bytes()).unwrap() {
            Prf::Recue => assert!(prf),
            Prf::Demander(o) => assert!(i.geste(&c.signe(srv, &o)).unwrap()),
            Prf::Absente => panic!("passkey sans PRF"),
        }
        let cle = i.cle();
        let groupe = cle.split('-').nth(usize::from(i.groupe()) - 1).unwrap();
        assert!(i.verifier(groupe));
        c.recup = *CleRecup::lire(&cle).unwrap().octets();
        (c, i)
    }

    pub fn libre(&self, srv: &Serveur, i: &mut Inscription, pseudo: &str) -> bool {
        let q = i.pseudo(pseudo).unwrap();
        Inscription::lire_pseudo(&lue(&self.demander(srv, &q))).unwrap()
    }

    /// Envoie la fin de l'inscription.
    pub fn finir(&self, srv: &Serveur, i: &Inscription) -> Reponse {
        let q = i.fin("Clé", Langue::Fr, &self.appareil(i.etape()));
        self.demander(srv, &q.unwrap())
    }

    pub fn cree(self, c: Cree) -> Self {
        let p = hasard();
        let contenu = *tirer(&p).unwrap();
        let scelle = sceller_contenu(&p, &c.k_compte, &c.h, &contenu).unwrap();
        Self {
            session: c.session.to_string(),
            k_compte: *c.k_compte,
            contenu: (contenu, scelle),
            ..self
        }
    }

    pub fn inscrire(srv: &Serveur, pseudo: &str, prive: &Prive) -> Self {
        let (c, mut i) = Self::commencer(srv, pseudo, true);
        let r = c.finir(srv, &i);
        let Fin::Cree(cree) = i.lire_fin(Some(&lue(&r))) else {
            panic!("compte pas créé : {}", r.json())
        };
        let c = c.cree(cree);
        let prive = prive.en_json().unwrap();
        if *prive != *Prive::default().en_json().unwrap() {
            assert!(matches!(
                c.ecrire(srv, Sorte::Prive, 1, 2, &prive),
                Ecrit::Ok(2)
            ));
        }
        c
    }

    pub fn deconnecter(&mut self, srv: &Serveur) {
        let r = self.demander(srv, &compte::deconnecter());
        assert_eq!(r.statut, 200, "{}", r.json());
        self.session.clear();
    }

    /// Une requête du moteur.
    pub fn demander(&self, srv: &Serveur, q: &Requete) -> Reponse {
        let methode = match q.methode {
            Methode::Get => "GET",
            Methode::Post => "POST",
            Methode::Put => "PUT",
        };
        let session = q.session.then(|| ("X-Shh-Session", self.session.clone()));
        let corps = match &q.corps {
            Corps::Json(o) => Some(("application/json", &o[..])),
            _ => None,
        };
        let entetes: Vec<_> = session.into_iter().collect();
        let r = srv.requete(methode, &format!("/api/{}", q.route), &entetes, corps);
        r.expect("serveur injoignable")
    }

    fn appareil(&self, defi: &[u8]) -> Appareil {
        let s: Signature = self.appareil.sign(&compte::a_signer(defi));
        let cle = publique(&self.appareil).try_into().unwrap();
        Appareil::signe(cle, s.to_der().as_bytes()).unwrap()
    }

    /// Le même compte sur un téléphone neuf.
    pub fn ailleurs(&self) -> Self {
        Self {
            session: String::new(),
            appareil: aleatoire(),
            ..self.clone()
        }
    }

    pub fn etat_vu(
        &self,
        srv: &Serveur,
        v: &mut Veille,
    ) -> Option<shhdrop_messagerie::session::Ordre> {
        let r = self.demander(srv, &compte::etat());
        v.etat(Some(&lue(&r)), srv.date_ms.get())
    }

    pub fn par_passkey(&self, srv: &Serveur) -> Entree {
        lire_entree(&lue(&self.par_passkey_brut(srv))).unwrap()
    }

    pub fn par_passkey_brut(&self, srv: &Serveur) -> Reponse {
        let r = self.demander(srv, &compte::connecter());
        let c = lire_ceremonie(&lue(&r)).unwrap();
        let cred = self.signe(srv, &c.options);
        let p = preuve(srv);
        let q = compte::connecter_fin(&c.etape, &cred, &champs(&p), &self.appareil(&c.etape));
        self.demander(srv, &q.unwrap())
    }

    pub fn par_cle(&self, srv: &Serveur) -> Entree {
        lire_entree(&lue(&self.par_cle_brut(srv))).unwrap()
    }

    /// Numéro du compte banni, et son nom lu par cette preuve.
    pub fn banni(&self, r: &Reponse) -> (String, Option<String>) {
        let b = compte::lire_banni(&lue(r)).unwrap();
        let nom = b.coffre.map(|c| {
            let k = match &c.par {
                Ouvre::Passkey {
                    cred_id,
                    enveloppes,
                } => compte_par_prf(&c.h, cred_id, &self.passkey.prf, enveloppes),
                Ouvre::Cle { enveloppe } => {
                    let recup = CleRecup::new(Zeroizing::new(self.recup));
                    compte_par_recup(&c.h, &recup, enveloppe)
                }
            };
            c.profil(&k.unwrap()).unwrap().pseudo
        });
        (b.numero, nom)
    }

    pub fn par_cle_brut(&self, srv: &Serveur) -> Reponse {
        let p = preuve(srv);
        let p = champs(&p);
        let a = self.appareil(&compte::defi_recup(p.altcha));
        let a_r = CleRecup::new(Zeroizing::new(self.recup)).acces();
        let q = compte::recuperer(&a_r, &p, &a);
        self.demander(srv, &q)
    }

    /// Entré : la clé du compte se rouvre.
    pub fn entrer(&mut self, o: &Ouverte) {
        assert_eq!(o.h, self.h);
        self.session = o.session.to_string();
        let k = match &o.par {
            Ouvre::Passkey {
                cred_id,
                enveloppes,
            } => compte_par_prf(&self.h, cred_id, &self.passkey.prf, enveloppes),
            Ouvre::Cle { enveloppe } => {
                let recup = CleRecup::new(Zeroizing::new(self.recup));
                compte_par_recup(&self.h, &recup, enveloppe)
            }
        };
        self.rouvert(&k.unwrap());
    }

    /// La clé du compte rouvre celle du contenu (D42-251).
    fn rouvert(&self, k: &Cle) {
        assert_eq!(*k, self.k_compte);
        let contenu = ouvrir_contenu(k, &self.h, &self.contenu.1);
        assert_eq!(*contenu.unwrap(), self.contenu.0);
    }

    fn signe(&self, srv: &Serveur, options: &str) -> Vec<u8> {
        let options = serde_json::from_str(options).unwrap();
        let mut c = self.passkey.obtenir(srv, &options, &self.h);
        // Comme le système la rend à l'app.
        c["clientExtensionResults"] =
            json!({ "prf": { "results": { "first": b64u(&self.passkey.prf) } } });
        c.to_string().into_bytes()
    }

    /// Geste de passkey ; faux : le compte n'en a aucune.
    pub fn geste(&self, srv: &Serveur) -> bool {
        let r = self.demander(srv, &compte::geste());
        let Some(c) = compte::lire_geste(&lue(&r)).unwrap() else {
            return false;
        };
        let cred = self.signe(srv, &c.options);
        let r = self.demander(srv, &compte::geste_fin(&c.etape, &cred).unwrap());
        let l = compte::lire_enveloppes(&lue(&r)).unwrap();
        self.rouvert(&compte::rouvrir(&self.h, &cred, &l).unwrap());
        true
    }

    /// Entré par la clé : l'ancienne passkey est retirée, le compte n'en a plus.
    pub fn retirer_passkey(&self, srv: &Serveur) {
        let a_r = CleRecup::new(Zeroizing::new(self.recup)).acces();
        for (route, corps) in [
            ("reauth/key", json!({ "a_r": b64u(&*a_r) })),
            (
                "passkeys/remove",
                json!({ "cred_id": b64u(&self.passkey.id) }),
            ),
        ] {
            let r = poster(srv, route, &corps, Some(&self.session));
            assert_eq!(r.statut, 200, "{route} {}", r.json());
        }
    }

    pub fn creer_passkey(&mut self, srv: &Serveur) {
        let r = self.demander(srv, &compte::creer_passkey());
        let c = lire_ceremonie(&lue(&r)).unwrap();
        self.passkey = Passkey::neuve();
        let cred = (self.passkey).creer(srv, &serde_json::from_str(&c.options).unwrap());
        let pk = &self.passkey;
        let env = enveloppe_prf(&hasard(), &self.h, &pk.id, &pk.prf, &self.k_compte).unwrap();
        let cred = cred.to_string();
        let q = compte::creer_passkey_fin(&c.etape, cred.as_bytes(), Some(&env), None);
        let r = self.demander(srv, &q.unwrap());
        annuaire::lire_rien(&lue(&r)).unwrap();
    }

    /// Une session du site pour ce compte, qui demande `geste`.
    pub fn demander_du_site(&self, srv: &Serveur, geste: &str) -> String {
        let d = poster_de(srv, "signin/begin", &json!({}), None, true).json();
        let corps = json!({ "etape": d["etape"], "persistante": false,
            "credential": self.passkey.obtenir(srv, &d["options"], &self.h) });
        let r = poster_de(
            srv,
            "signin/finish",
            &joindre(corps, preuve(srv)),
            None,
            true,
        );
        assert_eq!(r.statut, 200, "{}", r.json());
        let s = r.json()["session"].as_str().unwrap().to_owned();
        let r = poster_de(
            srv,
            "request",
            &json!({ "geste": geste, "passkey": "" }),
            Some(&s),
            true,
        );
        assert!(r.json()["demande"].is_object(), "{}", r.json());
        s
    }

    pub fn repondre(
        &self,
        srv: &Serveur,
        d: &Demande,
        accepter: bool,
    ) -> Result<(), annuaire::Erreur> {
        annuaire::lire_rien(&lue(&self.demander(srv, &compte::repondre(d, accepter))))
    }

    pub fn etat_du_site(&self, srv: &Serveur, session: &str) -> Value {
        let l = [
            ("X-Shh-Session", session.to_owned()),
            ("Origin", srv.origine()),
        ];
        srv.requete("GET", "/api/account", &l, None).unwrap().json()
    }

    /// Compte supprimé, après un geste de passkey.
    pub fn supprimer(&mut self, srv: &Serveur) {
        self.reconnecter(srv);
        let r = poster(srv, "delete", &json!({}), Some(&self.session));
        assert_eq!(r.statut, 200, "{}", r.json());
    }

    /// Ce que le serveur répond à une requête du téléphone.
    pub fn etat(&self, srv: &Serveur) -> Reponse {
        let session = [("X-Shh-Session", self.session.clone())];
        let r = srv.requete("GET", "/api/account", &session, None);
        r.expect("serveur injoignable")
    }

    /// Laissez-passer des boîtes : les clés seules, ou un lot signé.
    pub fn passes(&self, srv: &Serveur, periode: u64, requetes: &[Vec<u8>]) -> Reponse {
        let session = [("X-Shh-Session", self.session.clone())];
        let l: Vec<String> = requetes.iter().map(|x| b64u(x)).collect();
        let corps = json!({ "periode": periode, "requetes": l }).to_string();
        let corps = Some(("application/json", corps.as_bytes()));
        let r = srv.requete("POST", "/api/directory/passes", &session, corps);
        r.expect("serveur injoignable")
    }

    /// Pour une connexion que le moteur n'ouvre pas.
    pub fn laissez_passer(&self, srv: &Serveur) -> Vec<u8> {
        let v = self.passes(srv, 0, &[]).json();
        let cle = unb64u(v["cles"][0].as_str().unwrap()).unwrap();
        let l: Vec<_> = (0..6)
            .map(|_| jetons::preparer(&cle, "localhost").unwrap())
            .collect();
        let requetes: Vec<_> = l.iter().map(|d| d.requete.clone()).collect();
        let v = self.passes(srv, v["periode"].as_u64().unwrap(), &requetes);
        let signature = v.json()["signatures"][0].as_str().map(unb64u);
        let signature = signature.unwrap().unwrap();
        jetons::finaliser(&cle, "localhost", &l[0].etat, &signature).unwrap()
    }

    /// La passkey signe, sa sortie PRF rouvre la clé du compte.
    pub fn reconnecter(&mut self, srv: &Serveur) {
        match self.par_passkey(srv) {
            Entree::Ouverte(o) => self.entrer(&o),
            Entree::Code { .. } => panic!("code demandé au téléphone du compte"),
        }
    }

    // ---------------------------------------------------------------- coffres

    fn cle(&self, sorte: Sorte) -> Zeroizing<Cle> {
        match sorte {
            Sorte::Prive => cle_prive(&self.k_compte),
            Sorte::Profil => cle_profil(&self.k_compte),
        }
    }

    fn sceller(&self, sorte: Sorte, version: u64, json: &[u8]) -> Vec<u8> {
        let ad = donnees_authentifiees(sorte, &self.h, version).unwrap();
        let (nonce, c) = chiffrer(&self.cle(sorte), &ad, &clair(json).unwrap());
        coffres::sceller(sorte, version, &nonce, &c).unwrap()
    }

    fn route(sorte: Sorte) -> &'static str {
        match sorte {
            Sorte::Prive => "/api/account/vault/private",
            Sorte::Profil => "/api/account/vault/profile",
        }
    }

    pub fn lire(&self, srv: &Serveur, sorte: Sorte) -> Lu {
        let session = [("X-Shh-Session", self.session.clone())];
        let r = srv.requete("GET", Self::route(sorte), &session, None);
        let r = match r {
            None => return Lu::Echec(Echec::HorsLigne),
            Some(r) if r.statut == 401 => return Lu::Echec(Echec::Session),
            Some(r) if r.statut != 200 => return Lu::Echec(Echec::Autre),
            Some(r) => r.json(),
        };
        let version = r["gen"].as_u64().unwrap();
        let ad = donnees_authentifiees(sorte, &self.h, version).unwrap();
        let blob = unb64u(r["blob"].as_str().unwrap()).unwrap();
        let json = decouper(sorte, &blob, version).ok();
        let json = json.and_then(|(n, c)| dechiffrer(&self.cle(sorte), &ad, n, c));
        let json = json.and_then(|c| json_du_clair(&c).ok());
        Lu::Coffre { version, json }
    }

    pub fn ecrire(&self, srv: &Serveur, sorte: Sorte, si: u64, version: u64, json: &[u8]) -> Ecrit {
        let blob = b64u(&self.sceller(sorte, version, json));
        let corps = json!({ "if_gen": si, "blob": blob }).to_string();
        let corps = Some(("application/json", corps.as_bytes()));
        let session = [("X-Shh-Session", self.session.clone())];
        match srv.requete("PUT", Self::route(sorte), &session, corps) {
            None => Ecrit::Echec(Echec::HorsLigne),
            Some(r) if r.statut == 200 => Ecrit::Ok(r.json()["gen"].as_u64().unwrap()),
            Some(r) if r.statut == 409 => Ecrit::Conflit(r.json()["gen"].as_u64()),
            Some(r) if r.statut == 401 => Ecrit::Echec(Echec::Session),
            Some(_) => Ecrit::Echec(Echec::Autre),
        }
    }

    /// Contre-épreuve : la bonne forme, sans le chiffrement.
    pub fn ecrire_en_clair(&self, srv: &Serveur, sorte: Sorte, x: &str) {
        let Lu::Coffre { version, .. } = self.lire(srv, sorte) else {
            panic!("coffre illisible")
        };
        let mut c = clair(x.as_bytes()).unwrap().to_vec();
        c.resize(c.len() + 16, 0);
        let blob = coffres::sceller(sorte, version + 1, &alea(), &c).unwrap();
        let corps = json!({ "if_gen": version, "blob": b64u(&blob) }).to_string();
        let corps = Some(("application/json", corps.as_bytes()));
        let session = [("X-Shh-Session", self.session.clone())];
        let r = srv.requete("PUT", Self::route(sorte), &session, corps);
        assert_eq!(r.unwrap().statut, 200);
    }

    /// Ce que le serveur ne doit jamais avoir.
    pub fn secrets(&self) -> Vec<Aiguille> {
        let de = |quoi: &str, o: &[u8]| Aiguille::octets(format!("{quoi} de {}", self.pseudo), o);
        let recup = CleRecup::new(Zeroizing::new(self.recup));
        vec![
            de("clé du compte", &self.k_compte),
            de("clé du contenu", &self.contenu.0),
            de("clé de récupération", &self.recup),
            Aiguille::texte("clé de récupération tapée", &recup.texte()),
            Aiguille::texte("clé de récupération montrée", &recup.affichage()),
            de("clé d'accès de récupération", &*recup.acces()),
            de("clé d'enveloppe de récupération", &*recup.kek()),
            de("sortie PRF", &self.passkey.prf),
            de("clé d'enveloppe", &*kek_prf(&self.passkey.prf)),
            de("clé du coffre privé", &*cle_prive(&self.k_compte)),
            de("clé du coffre de profil", &*cle_profil(&self.k_compte)),
            de("clé privée de la passkey", &self.passkey.cle.to_bytes()),
            de("clé privée de l'appareil", &self.appareil.to_bytes()),
        ]
    }
}
