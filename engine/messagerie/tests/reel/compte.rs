//! Le compte d'un téléphone sur le vrai serveur : inscription et connexion par passkey (le moteur ne
//! les fait pas encore : même chemin que `web/e2e/inscription.ts`), coffres scellés.
use crate::serveur::{Aiguille, Reponse, Serveur, alea, base64};
use aes_gcm::aead::{AeadInOut, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce, Tag};
use p256::ecdsa::signature::Signer;
use p256::ecdsa::{Signature, SigningKey};
use serde_json::{Value, json};
use shhdrop_core::compte::{
    CleRecup, ad_enveloppe_prf, ad_enveloppe_recup, cle_appareil, cle_prive, cle_profil, kek_prf,
    pseudo_canon,
};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::kdf::sha256;
use shhdrop_messagerie::coffres::{
    self, Echec, Ecrit, Langue, Lu, Prive, Profil, Sorte, clair, decouper, donnees_authentifiees,
    json_du_clair,
};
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

/// Nonce, puis chiffré et étiquette.
fn enveloppe(cle: &Cle, ad: &[u8], clair: &[u8]) -> String {
    let (n, c) = chiffrer(cle, ad, clair);
    b64u(&[&n[..], &c].concat())
}

/// Nom de passkey (`web/src/account/device.ts`).
fn etiquette(cle: &Cle, h: &[u8], lien: &[u8], nom: &str) -> String {
    let mut clair = [0; 36];
    clair[0] = nom.len() as u8;
    clair[1..=nom.len()].copy_from_slice(nom.as_bytes());
    enveloppe(cle, &[b"SHH-CETQ2", h, &sha256(lien)].concat(), &clair)
}

fn aleatoire() -> SigningKey {
    SigningKey::from_slice(&alea::<32>()).unwrap()
}

/// Clé publique P-256 non compressée.
fn publique(c: &SigningKey) -> Vec<u8> {
    c.verifying_key().to_sec1_point(false).as_bytes().to_vec()
}

struct Passkey {
    id: [u8; 32],
    cle: SigningKey,
    prf: Cle,
}

pub struct Compte {
    pub pseudo: String,
    pub h: [u8; 16],
    pub session: String,
    k_compte: Cle,
    recup: [u8; 16],
    passkey: Passkey,
    /// Clé de l'appareil : « Se déconnecter » la garde.
    appareil: SigningKey,
}

fn poster(srv: &Serveur, route: &str, corps: &Value, session: Option<&str>) -> Reponse {
    let entetes: Vec<_> = session
        .map(|s| ("X-Shh-Session", s.to_owned()))
        .into_iter()
        .collect();
    let corps = corps.to_string();
    let corps = Some(("application/json", corps.as_bytes()));
    let r = srv.requete("POST", &format!("/api/account/{route}"), &entetes, corps);
    r.expect("serveur injoignable")
}

/// Preuve anti-robot, à envoyer 3 s au moins après l'avoir reçue.
fn preuve(srv: &Serveur) -> Value {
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

impl Passkey {
    /// Présente, vérifiée, sauvegardable et sauvegardée.
    const DRAPEAUX: u8 = 0x01 | 0x04 | 0x08 | 0x10;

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
        let donnees = [&rp[..], &[Self::DRAPEAUX, 0, 0, 0, 1]].concat();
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
    pub fn inscrire(srv: &Serveur, pseudo: &str, prive: &Prive) -> Self {
        let r = poster(srv, "signup/begin", &preuve(srv), None);
        assert_eq!(r.statut, 200, "{}", r.json());
        let (d, minuscules) = (r.json(), pseudo.to_lowercase());
        let (etape, options) = (d["etape"].as_str().unwrap(), &d["options"]);
        let canon = pseudo_canon(pseudo);
        let libre = json!({ "etape": etape, "p_canon": canon, "pseudo": minuscules });
        assert_eq!(
            poster(srv, "username/check", &libre, None).json(),
            json!({ "libre": true })
        );
        let c = Self {
            pseudo: pseudo.to_owned(),
            h: unb64u(options["user"]["id"].as_str().unwrap())
                .unwrap()
                .try_into()
                .unwrap(),
            session: String::new(),
            k_compte: alea(),
            recup: alea(),
            passkey: Passkey {
                id: alea(),
                cle: aleatoire(),
                prf: alea(),
            },
            appareil: aleatoire(),
        };
        let profil = Profil {
            pseudo: pseudo.to_owned(),
            photo: None,
            langue: Langue::Fr,
            theme: None,
            verrou: None,
            pass: None,
            identites: Vec::new(),
            inconnus: Default::default(),
        };
        let recup = CleRecup::new(Zeroizing::new(c.recup));
        let (kek, etiq) = (kek_prf(&c.passkey.prf), cle_appareil(&c.k_compte));
        let ad = ad_enveloppe_prf(&c.h, &c.passkey.id).unwrap();
        let prive = prive.en_json().unwrap();
        let r = poster(
            srv,
            "signup/finish",
            &json!({
                "etape": etape,
                "credential": c.passkey.creer(srv, options),
                "p_canon": canon,
                "pseudo": minuscules,
                "env": enveloppe(&kek, &ad, &c.k_compte),
                "v_r": b64u(&recup.verificateur()),
                "env_r": enveloppe(&recup.kek(), &ad_enveloppe_recup(&c.h), &c.k_compte),
                "blob_profil": b64u(&c.sceller(Sorte::Profil, 1, &profil.en_json().unwrap())),
                "blob_prive": b64u(&c.sceller(Sorte::Prive, 1, &prive)),
                "persistante": false,
                "cred_etiquette": etiquette(&etiq, &c.h, &[&[1][..], &c.passkey.id].concat(), "Clé"),
                "appareil": c.signer(etape),
            }),
            None,
        );
        assert_eq!(r.statut, 201, "{}", r.json());
        let session = r.json()["session"].as_str().unwrap().to_owned();
        Self { session, ..c }
    }

    /// Preuve de l'appareil : `r ‖ s` sur l'étape.
    fn signer(&self, etape: &str) -> Value {
        let m = [b"shhdrop/v3/compte/appareil\0", &unb64u(etape).unwrap()[..]].concat();
        let s: Signature = self.appareil.sign(&m);
        json!({ "cle": b64u(&publique(&self.appareil)), "sig": b64u(&s.to_bytes()) })
    }

    pub fn deconnecter(&mut self, srv: &Serveur) {
        let r = poster(srv, "signout", &json!({}), Some(&self.session));
        assert_eq!(r.statut, 200, "{}", r.json());
        self.session.clear();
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

    /// La passkey signe, sa sortie PRF rouvre la clé du compte.
    pub fn reconnecter(&mut self, srv: &Serveur) {
        let d = poster(srv, "signin/begin", &json!({}), None).json();
        let etape = d["etape"].as_str().unwrap();
        let corps = json!({
            "etape": etape,
            "credential": self.passkey.obtenir(srv, &d["options"], &self.h),
            "persistante": true,
            "appareil": self.signer(etape),
        });
        let r = poster(srv, "signin/finish", &joindre(corps, preuve(srv)), None);
        assert_eq!(r.statut, 200, "{}", r.json());
        let r = r.json();
        self.session = r["session"].as_str().unwrap().to_owned();
        let env = unb64u(r["enveloppes"][0].as_str().unwrap()).unwrap();
        let ad = ad_enveloppe_prf(&self.h, &self.passkey.id).unwrap();
        let (nonce, c) = env.split_first_chunk().unwrap();
        let k = dechiffrer(&kek_prf(&self.passkey.prf), &ad, *nonce, c);
        assert_eq!(k.unwrap(), self.k_compte);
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
            de("clé de récupération", &self.recup),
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
