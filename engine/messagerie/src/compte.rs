//! Requêtes du compte (conception du compte par passkey §3.7, §3.8, §6.4 ; serveur :
//! `server/internal/api/handlers_compte.go`), de même forme que [`crate::annuaire`] : chaque fonction
//! décrit une requête, l'app l'envoie, un seul essai, sans `Origin` ni `Sec-Fetch-Site` (ce serait une
//! session du site) ; la réponse se lit ici, strictement.
//!
//! L'app tient la passkey et la puce qui signe. La sortie PRF, la clé du compte et la clé de
//! récupération ne partent jamais : la première est retirée ici de la réponse du système. Réponse à une
//! requête de session : [`crate::session::refusee`] d'abord. Compte neuf : [`crate::inscription`].
use crate::annuaire::{
    Erreur, INVALIDE, Methode, Reponse, Requete, dec, effacer, entier, jour_iso, objet, requete,
    tab,
};
use crate::coffres::{self, Profil, Sorte};
use p256::ecdsa::Signature;
use serde_json::{Map, Value, json};
use shhdrop_core::aes::CleAes;
use shhdrop_core::cles::compte_par_prf;
use shhdrop_core::compte::{CRED_ID_MAX, Cle, cle_profil};
use shhdrop_core::encoding::b64u;
use shhdrop_core::kdf::sha256;
use zeroize::Zeroizing;

type Resultat<T> = Result<T, Erreur>;
pub use shhdrop_core::cles::Enveloppe;
const ENVELOPPES_MAX: usize = 4;

/// Preuve anti-robot, demandée après le geste.
pub struct Preuve<'a> {
    pub altcha: &'a str,
    pub hp: &'a str,
    pub shown_at: &'a str,
}

/// Preuve que la requête vient de ce téléphone : une clé P-256 de sa puce.
pub struct Appareil {
    cle: [u8; 65],
    sig: [u8; 64],
}

impl Appareil {
    /// `der` : signature ECDSA SHA-256 de [`a_signer`], telle que la rendent iOS et Android.
    pub fn signe(cle: [u8; 65], der: &[u8]) -> Option<Self> {
        let sig = Signature::from_der(der).ok()?.to_bytes().into();
        Some(Self { cle, sig })
    }

    pub(crate) fn json(&self) -> Value {
        json!({ "cle": b64u(&self.cle), "sig": b64u(&self.sig) })
    }
}

/// Ce que signe la puce ; `defi` : l'étape de la cérémonie, ou [`defi_recup`].
pub fn a_signer(defi: &[u8]) -> Vec<u8> {
    [b"shhdrop/v3/compte/appareil\0", defi].concat()
}

pub fn defi_recup(altcha: &str) -> [u8; 32] {
    sha256(altcha.as_bytes())
}

/// Cérémonie de passkey : options WebAuthn (JSON), à donner telles quelles au système.
pub struct Ceremonie {
    pub etape: [u8; 32],
    pub options: String,
}

pub(crate) fn poster(route: &str, session: bool, corps: Value) -> Requete {
    requete(
        Methode::Post,
        format!("account/{route}"),
        session,
        Some(corps),
    )
}

fn avec_preuve(mut corps: Value, p: &Preuve, a: &Appareil) -> Value {
    corps["persistante"] = json!(true);
    corps["altcha"] = json!(p.altcha);
    corps["hp"] = json!(p.hp);
    corps["shown_at"] = json!(p.shown_at);
    corps["appareil"] = a.json();
    corps
}

/// Réponse JSON du système, sans la sortie PRF : des extensions, seuls deux booléens partent. Le
/// serveur refuse tout `null`.
pub(crate) fn credential(octets: &[u8]) -> Resultat<Value> {
    let Ok(Value::Object(mut c)) = serde_json::from_slice(octets) else {
        return Err(INVALIDE);
    };
    let mut recues = c.remove("clientExtensionResults").unwrap_or_default();
    let mut gardees = Map::new();
    for (extension, champ) in [("credProps", "rk"), ("prf", "enabled")] {
        if let Some(x) = recues[extension][champ].as_bool() {
            gardees.insert(extension.to_owned(), json!({ champ: x }));
        }
    }
    effacer(&mut recues);
    c.insert("clientExtensionResults".to_owned(), gardees.into());
    c.retain(|_, v| !v.is_null());
    if let Some(Value::Object(r)) = c.get_mut("response") {
        r.retain(|_, v| !v.is_null());
    }
    Ok(c.into())
}

/// Dans la réponse du système : identifiant de la passkey, sortie PRF (SECRET), et vrai si elle est
/// annoncée.
pub fn passkey_lue(octets: &[u8]) -> Resultat<(Vec<u8>, Option<Cle>, bool)> {
    let mut v: Value = serde_json::from_slice(octets).map_err(|_| INVALIDE)?;
    let id = dec(v.get("rawId"));
    let prf = &v["clientExtensionResults"]["prf"];
    let sortie = dec(prf["results"].get("first")).map(Zeroizing::new);
    let sortie = sortie
        .ok()
        .and_then(|o| Some(Zeroizing::new(o[..].try_into().ok()?)));
    let annoncee = prf["enabled"] == true;
    effacer(&mut v);
    let id = id?;
    if !(1..=CRED_ID_MAX).contains(&id.len()) {
        return Err(INVALIDE);
    }
    Ok((id, sortie, annoncee))
}

/// Clé du compte, rouverte ici par la réponse du système à un geste et les enveloppes de cette passkey
/// ([`Ouvre::Passkey`], [`lire_enveloppes`]). `None` : la clé de récupération est à demander
/// ([`enveloppe_cle`], `shhdrop_core::cles::compte_par_recup`).
pub fn rouvrir(h: &[u8; 16], cred: &[u8], enveloppes: &[Enveloppe]) -> Option<Cle> {
    let (id, prf, _) = passkey_lue(cred).ok()?;
    compte_par_prf(h, &id, &*prf?, enveloppes).ok()
}

// ---------------------------------------------------------------- compte neuf

/// [`crate::inscription::Inscription::ouvrir`].
pub fn inscrire(p: &Preuve) -> Requete {
    let corps = json!({ "altcha": p.altcha, "hp": p.hp, "shown_at": p.shown_at });
    poster("signup/begin", false, corps)
}

// ---------------------------------------------------------------- ouvrir une session

/// [`lire_ceremonie`], puis [`connecter_fin`].
pub fn connecter() -> Requete {
    poster("signin/begin", false, json!({}))
}

/// [`lire_entree`].
pub fn connecter_fin(etape: &[u8; 32], cred: &[u8], p: &Preuve, a: &Appareil) -> Resultat<Requete> {
    let corps = json!({ "etape": b64u(etape), "credential": credential(cred)? });
    Ok(poster("signin/finish", false, avec_preuve(corps, p, a)))
}

/// Par la clé de récupération, dont seule la clé d'accès part ; [`lire_entree`].
pub fn recuperer(a_r: &[u8; 32], p: &Preuve, a: &Appareil) -> Requete {
    let corps = json!({ "a_r": b64u(a_r) });
    poster("recovery", false, avec_preuve(corps, p, a))
}

/// Le code donné par l'ancien téléphone ou le site ; [`lire_entree`]. 403 `code` : faux, échu ou déjà
/// servi, à retaper ; 404 `not_found` : la connexion est à refaire.
pub fn entrer_par_code(jeton: &[u8; 32], code: &str) -> Requete {
    let corps = json!({ "jeton": b64u(jeton), "code": code });
    poster("signin/code", false, corps)
}

pub enum Entree {
    Ouverte(Box<Ouverte>),
    /// Autre téléphone que celui du compte : un code est à taper avant `fin_ms`.
    Code {
        jeton: Zeroizing<[u8; 32]>,
        fin_ms: u64,
    },
}

pub struct Ouverte {
    pub session: Zeroizing<String>,
    pub h: [u8; 16],
    pub par: Ouvre,
    /// Coffres scellés, et leur numéro.
    pub profil: (Vec<u8>, u64),
    pub prive: (Vec<u8>, u64),
}

/// Ce qui rouvre la clé du compte.
pub enum Ouvre {
    Passkey {
        cred_id: Vec<u8>,
        enveloppes: Vec<Enveloppe>,
    },
    /// Entré par la clé : créer une passkey ([`creer_passkey`]) et noter la clé vérifiée
    /// ([`crate::profil::Changement::CleVerifiee`]).
    Cle { enveloppe: Enveloppe },
}

pub fn lire_entree(r: &Reponse) -> Resultat<Entree> {
    let o = objet(r)?;
    if r.statut == 202 {
        return Ok(Entree::Code {
            jeton: Zeroizing::new(tab(o.get("jeton"))?),
            fin_ms: fin(&o)? * 1000,
        });
    }
    let session = tab::<32>(o.get("session")).map(|x| Zeroizing::new(b64u(&x)))?;
    Ok(Entree::Ouverte(Box::new(Ouverte {
        session,
        h: tab(o.get("h"))?,
        par: ouvre(&o)?,
        profil: (dec(o.get("blob_profil"))?, entier(o.get("gen_profil"))?),
        prive: (dec(o.get("blob_prive"))?, entier(o.get("gen_prive"))?),
    })))
}

fn ouvre(o: &Map<String, Value>) -> Resultat<Ouvre> {
    if o.contains_key("env_r") {
        return Ok(Ouvre::Cle {
            enveloppe: tab(o.get("env_r"))?,
        });
    }
    let cred_id = dec(o.get("cred_id"))?;
    if !(1..=CRED_ID_MAX).contains(&cred_id.len()) {
        return Err(INVALIDE);
    }
    Ok(Ouvre::Passkey {
        cred_id,
        enveloppes: enveloppes(o)?,
    })
}

/// Compte banni, dit après la preuve (passkey ou clé de récupération) : de quoi contester.
pub struct Banni {
    /// « B-… », à mettre dans l'e-mail.
    pub numero: String,
    /// Catégorie, de 1 à 10 (conception du compte §21.10.1).
    pub motif: u8,
    /// Jour de l'effacement, « AAAA-MM-JJ » ; `None` : déjà effacé.
    pub efface: Option<String>,
    /// Tant que le compte existe.
    pub coffre: Option<CoffreBanni>,
}

/// Ce qui montre à la personne quel compte est banni ; rien n'en est gardé.
pub struct CoffreBanni {
    pub h: [u8; 16],
    pub par: Ouvre,
    profil: (Vec<u8>, u64),
}

impl CoffreBanni {
    /// Nom, photo et nom affiché ; `cle` : [`rouvrir`] ou `compte_par_recup`, comme pour une connexion.
    pub fn profil(&self, cle: &Cle) -> Option<Profil> {
        let (blob, gen_) = &self.profil;
        let (nonce, chiffre) = coffres::decouper(Sorte::Profil, blob, *gen_).ok()?;
        let ad = coffres::donnees_authentifiees(Sorte::Profil, &self.h, *gen_).ok()?;
        let mut clair = Zeroizing::new(Vec::with_capacity(chiffre.len()));
        let aes = CleAes::new(&cle_profil(cle));
        aes.ouvrir(&nonce, &ad, chiffre, &mut clair).ok()?;
        Profil::de_json(&coffres::json_du_clair(&clair).ok()?).ok()
    }
}

/// Réponse à [`connecter_fin`], [`recuperer`] ou [`entrer_par_code`], avant [`lire_entree`]. `None` : pas un bannissement.
/// Un coffre illisible se tait : le numéro compte plus.
pub fn lire_banni(r: &Reponse) -> Option<Banni> {
    let o: Map<String, Value> = serde_json::from_slice(r.corps).ok()?;
    if r.statut != 403 || o.get("error")? != "banni" {
        return None;
    }
    let numero = o.get("id")?.as_str()?;
    let ecrit = |b: u8| b.is_ascii_digit() || b.is_ascii_uppercase() || b == b'-';
    let motif = u8::try_from(entier(o.get("motif")).ok()?).ok()?;
    if numero.len() != 17 || !numero.bytes().all(ecrit) || !(1..=10).contains(&motif) {
        return None;
    }
    let coffre = || {
        Some(CoffreBanni {
            h: tab(o.get("h")).ok()?,
            par: ouvre(&o).ok()?,
            profil: (
                dec(o.get("blob_profil")).ok()?,
                entier(o.get("gen_profil")).ok()?,
            ),
        })
    };
    let efface = o.get("efface").and_then(Value::as_str);
    Some(Banni {
        numero: numero.to_owned(),
        motif,
        efface: efface.filter(|j| jour_iso(j).is_some()).map(str::to_owned),
        coffre: coffre(),
    })
}

/// Échéance (secondes depuis 1970), telle que le serveur la dit.
fn fin(o: &Map<String, Value>) -> Resultat<u64> {
    entier(o.get("fin")).and_then(|s| match s.checked_mul(1000) {
        Some(_) => Ok(s),
        None => Err(INVALIDE),
    })
}

fn enveloppes(o: &Map<String, Value>) -> Resultat<Vec<Enveloppe>> {
    let l = o.get("enveloppes").and_then(Value::as_array);
    let l = l.filter(|l| l.len() <= ENVELOPPES_MAX).ok_or(INVALIDE)?;
    l.iter().map(|x| tab(Some(x))).collect()
}

fn ceremonie(o: &Map<String, Value>) -> Resultat<Ceremonie> {
    let options = o.get("options").filter(|v| v.is_object()).ok_or(INVALIDE)?;
    Ok(Ceremonie {
        etape: tab(o.get("etape"))?,
        options: options.to_string(),
    })
}

pub fn lire_ceremonie(r: &Reponse) -> Resultat<Ceremonie> {
    ceremonie(&objet(r)?)
}

// ---------------------------------------------------------------- geste et passkeys (session)

/// Geste de passkey : session récente 5 min, réponse à une demande permise 2 min ; [`lire_geste`], puis
/// [`geste_fin`].
pub fn geste() -> Requete {
    poster("reauth/begin", true, json!({ "but": "compte" }))
}

/// `None` : le compte n'a aucune passkey (entré par la clé) ; en créer une, puis refaire le geste.
pub fn lire_geste(r: &Reponse) -> Resultat<Option<Ceremonie>> {
    match lire_ceremonie(r) {
        Err(Erreur::Serveur { statut: 403, code }) if code == "sans_passkey" => Ok(None),
        c => c.map(Some),
    }
}

/// [`lire_enveloppes`].
pub fn geste_fin(etape: &[u8; 32], cred: &[u8]) -> Resultat<Requete> {
    let corps = json!({ "but": "compte", "etape": b64u(etape), "credential": credential(cred)? });
    Ok(poster("reauth/finish", true, corps))
}

pub fn lire_enveloppes(r: &Reponse) -> Resultat<Vec<Enveloppe>> {
    enveloppes(&objet(r)?)
}

/// Session récente ; [`lire_ceremonie`], puis [`creer_passkey_fin`].
pub fn creer_passkey() -> Requete {
    poster("passkeys/begin", true, json!({}))
}

/// `env` : clé du compte sous la sortie PRF, si la création l'a donnée ; sinon geste, puis
/// [`enveloppe`]. `etiquette` : nom chiffré. Ne vaut pas un geste ; [`crate::annuaire::lire_rien`].
pub fn creer_passkey_fin(
    etape: &[u8; 32],
    cred: &[u8],
    env: Option<&Enveloppe>,
    etiquette: Option<&[u8; 64]>,
) -> Resultat<Requete> {
    let corps = json!({
        "etape": b64u(etape),
        "credential": credential(cred)?,
        "env": env.map_or(String::new(), |x| b64u(x)),
        "etiquette": etiquette.map_or(String::new(), |x| b64u(x)),
    });
    Ok(poster("passkeys/finish", true, corps))
}

/// Enveloppe de la passkey du dernier geste ; [`crate::annuaire::lire_rien`].
pub fn enveloppe(env: &Enveloppe) -> Requete {
    poster("passkeys/envelope", true, json!({ "env": b64u(env) }))
}

// ---------------------------------------------------------------- état, demande, code (session)

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Geste {
    Telephone,
    TelephonePasskey,
    Code,
    Supprimer,
    Cle,
    PasskeyAjout,
    PasskeyRetrait,
}

const GESTES: [(&str, Geste); 7] = [
    ("telephone", Geste::Telephone),
    ("telephone_passkey", Geste::TelephonePasskey),
    ("code", Geste::Code),
    ("supprimer", Geste::Supprimer),
    ("cle", Geste::Cle),
    ("passkey_ajout", Geste::PasskeyAjout),
    ("passkey_retrait", Geste::PasskeyRetrait),
];

/// Geste grave demandé depuis le site.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Demande {
    pub geste: Geste,
    /// Échéance du serveur, en secondes depuis 1970.
    pub fin: u64,
    /// Accordé, ou échu : le site peut le faire.
    pub accord: bool,
    /// Passkey qui partirait (`cred_id`), à montrer ; vide : aucune.
    pub passkey: Vec<u8>,
}

impl Demande {
    pub(crate) fn json(&self) -> Value {
        let nom = GESTES.iter().find(|g| g.1 == self.geste);
        json!({
            "geste": nom.map_or("", |g| g.0),
            "fin": self.fin,
            "accord": self.accord,
            "passkey": b64u(&self.passkey),
        })
    }

    pub(crate) fn lire(v: &Value) -> Resultat<Self> {
        let o = v.as_object().ok_or(INVALIDE)?;
        let geste = o.get("geste").and_then(Value::as_str);
        let geste = GESTES.iter().find(|g| Some(g.0) == geste).ok_or(INVALIDE)?;
        Ok(Self {
            geste: geste.1,
            fin: fin(o)?,
            accord: booleen(o, "accord")?,
            passkey: dec(o.get("passkey"))?,
        })
    }
}

fn booleen(o: &Map<String, Value>, cle: &str) -> Resultat<bool> {
    o.get(cle).and_then(Value::as_bool).ok_or(INVALIDE)
}

pub struct Etat {
    pub demande: Option<Demande>,
    /// Ce téléphone a une passkey ; sinon en proposer une.
    pub passkey: bool,
    /// Une demande faite avec la clé de récupération a été refusée ici : en proposer une neuve.
    pub cle_a_changer: bool,
    /// Mois de la création du compte, « 2026-12 » : pour soi seulement, jamais dit aux contacts.
    pub cree: Option<String>,
}

/// [`crate::session::Veille::etat`], puis [`lire_etat`].
pub fn etat() -> Requete {
    requete(Methode::Get, "account".into(), true, None)
}

pub fn lire_etat(r: &Reponse) -> Resultat<Etat> {
    let o = objet(r)?;
    let demande = match o.get("demande").ok_or(INVALIDE)? {
        Value::Null => None,
        v => Some(Demande::lire(v)?),
    };
    let passkey = match o.get("telephone").ok_or(INVALIDE)? {
        Value::Null => false,
        t => !dec(t.get("passkey"))?.is_empty(),
    };
    Ok(Etat {
        demande,
        passkey,
        cle_a_changer: booleen(&o, "cle_a_changer")?,
        cree: o
            .get("cree_le")
            .and_then(Value::as_str)
            .and_then(|c| Some(c.get(..7)?.to_owned())),
    })
}

/// Répond à `vue`, la demande que la personne a sous les yeux, après un geste de moins de 2 min ;
/// [`crate::annuaire::lire_rien`]. 404 `not_found` : ce n'est plus celle-là, relire l'état.
pub fn repondre(vue: &Demande, accepter: bool) -> Requete {
    let mut corps = vue.json();
    if let Some(o) = corps.as_object_mut() {
        o.remove("accord");
        o.insert("accepter".to_owned(), json!(accepter));
    }
    poster("request/answer", true, corps)
}

/// Code pour connecter un autre téléphone (session récente) ; il remplace le précédent ;
/// [`lire_code`].
pub fn code_telephone() -> Requete {
    poster("phone/code", true, json!({}))
}

/// Le code (8 chiffres) et son échéance (ms depuis 1970).
pub fn lire_code(r: &Reponse) -> Resultat<(String, u64)> {
    let o = objet(r)?;
    let code = o.get("code").and_then(Value::as_str);
    let code = code.filter(|c| c.len() == 8 && c.bytes().all(|b| b.is_ascii_digit()));
    Ok((code.ok_or(INVALIDE)?.to_owned(), fin(&o)? * 1000))
}

// ---------------------------------------------------------------- clé de récupération, fin (session)

/// Pour vérifier ici une clé retapée : rien d'elle ne part ; [`lire_enveloppe_cle`].
pub fn enveloppe_cle() -> Requete {
    requete(Methode::Get, "account/recovery/envelope".into(), true, None)
}

pub fn lire_enveloppe_cle(r: &Reponse) -> Resultat<Enveloppe> {
    tab(objet(r)?.get("env_r"))
}

/// Session récente ; l'ancienne clé ne sert plus ; [`crate::annuaire::lire_rien`].
pub fn renouveler_cle(v_r: &[u8; 32], env_r: &Enveloppe) -> Requete {
    let corps = json!({ "v_r": b64u(v_r), "env_r": b64u(env_r) });
    poster("recovery/renew", true, corps)
}

/// Le dernier appel d'un téléphone qui a tout effacé, avec le jeton qui a reçu l'ordre.
pub fn deconnecter() -> Requete {
    poster("signout", true, json!({}))
}
