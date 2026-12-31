//! Le compte d'un téléphone sur le vrai serveur : inscription et gestes de passkey (l'app les fait, pas
//! le moteur : même chemin que `web/e2e/inscription.ts`), requêtes du moteur, coffres scellés.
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
use shhdrop_core::jetons;
use shhdrop_core::kdf::sha256;
use shhdrop_messagerie::annuaire::{self, Corps, Methode, Requete};
use shhdrop_messagerie::coffres::{
    self, Echec, Ecrit, Langue, Lu, Prive, Profil, Sorte, clair, decouper, donnees_authentifiees,
    json_du_clair,
};
use shhdrop_messagerie::compte::{
    self, Appareil, Demande, Entree, Ouverte, Ouvre, lire_ceremonie, lire_entree,
};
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

fn ouvrir(cle: &Cle, ad: &[u8], env: &[u8]) -> Vec<u8> {
    let (nonce, c) = env.split_first_chunk().unwrap();
    dechiffrer(cle, ad, *nonce, c).unwrap()
}

impl Passkey {
    /// Présente, vérifiée, sauvegardable et sauvegardée ; compteur toujours nul, comme elles.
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
            cle_verifiee: None,
            identites: Vec::new(),
            telephone: None,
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
        let r = self.demander(srv, &compte::connecter());
        let c = lire_ceremonie(&lue(&r)).unwrap();
        let cred = self.signe(srv, &c.options);
        let p = preuve(srv);
        let q = compte::connecter_fin(&c.etape, &cred, &champs(&p), &self.appareil(&c.etape));
        lire_entree(&lue(&self.demander(srv, &q.unwrap()))).unwrap()
    }

    pub fn par_cle(&self, srv: &Serveur) -> Entree {
        let p = preuve(srv);
        let p = champs(&p);
        let a = self.appareil(&compte::defi_recup(p.altcha));
        let a_r = CleRecup::new(Zeroizing::new(self.recup)).acces();
        let q = compte::recuperer(&a_r, &p, &a);
        lire_entree(&lue(&self.demander(srv, &q))).unwrap()
    }

    /// Entré : la clé du compte se rouvre.
    pub fn entrer(&mut self, o: &Ouverte) {
        assert_eq!(o.h, self.h);
        self.session = o.session.to_string();
        let k = match &o.par {
            Ouvre::Passkey {
                cred_id,
                enveloppes,
            } => {
                let ad = ad_enveloppe_prf(&self.h, cred_id).unwrap();
                ouvrir(&kek_prf(&self.passkey.prf), &ad, &enveloppes[0])
            }
            Ouvre::Cle { enveloppe } => {
                let recup = CleRecup::new(Zeroizing::new(self.recup));
                ouvrir(&recup.kek(), &ad_enveloppe_recup(&self.h), enveloppe)
            }
        };
        assert_eq!(k, self.k_compte);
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
        let q = compte::geste_fin(&c.etape, &self.signe(srv, &c.options));
        let r = self.demander(srv, &q.unwrap());
        compte::lire_enveloppes(&lue(&r)).unwrap();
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
        self.passkey = Passkey {
            id: alea(),
            cle: aleatoire(),
            prf: alea(),
        };
        let cred = (self.passkey).creer(srv, &serde_json::from_str(&c.options).unwrap());
        let ad = ad_enveloppe_prf(&self.h, &self.passkey.id).unwrap();
        let env = unb64u(&enveloppe(&kek_prf(&self.passkey.prf), &ad, &self.k_compte));
        let env = env.unwrap().try_into().unwrap();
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
