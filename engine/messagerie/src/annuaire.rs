//! Requêtes de l'annuaire et des demandes de contact (conception messagerie §6 ; serveur :
//! `server/internal/api/handlers_annuaire.go`). Rien ne part d'ici : chaque fonction décrit une requête ([`Requete`])
//! que l'app envoie telle quelle, un seul essai, sans suivre de redirection ni garder de cache ; elle rend la réponse
//! ([`Reponse`]), lue ici, strictement.
//!
//! - JSON strict, octets en base64url sans bourrage, rien de secret dans la route (la boîte de
//!   demandes est publique).
//! - Session (`Requete::session`, en-tête donné par l'app) : seulement `PUT /entry`,
//!   `POST /keypackages`, `POST /tokens` et `POST /passes`. Tout le reste part **sans** session.
//! - Identités ajoutées (`identities`) : toujours sans session, preuve `s_boite` dans le corps.
//! - Jeton (`Requete::jeton`) : `Authorization: PrivateToken token=<base64url>`.
//! - Jour du serveur : en-tête `Date` de la réponse, que l'app donne en millisecondes depuis 1970
//!   (`Reponse::date_ms`).
//! - Un entier écrit avec une partie décimale (`5.0`) ou un exposant
//!   est refusé ici ; une date de clé de jetons qui n'existe pas au calendrier aussi.
use crate::contacts::moments::{EtatMoment, MomentVu, MonMoment};
use crate::garde::Origine;
use serde_json::{Map, Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_salon::{
    CleIdentite, GesteMoment, LienNeuf, MomentSigne, Motif, SorteMoment, TAILLE_TEXTE_SCELLE,
    signer_contestation, signer_geste_moment, signer_limite, signer_signalement,
    signer_signalement_moment,
};
use zeroize::Zeroizing;

/// Dépôts rendus au plus par relevé (`annuaire.LotDemandes`) ; lot plein : relever après son
/// dernier.
pub const LOT_DEMANDES: usize = 32;
const JOUR_MS: u64 = 86_400_000;
/// 2^53 − 1 : plus grand entier exact en JSON.
const ENTIER_MAX: u64 = (1 << 53) - 1;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Methode {
    Get,
    Post,
    Put,
}

/// Corps d'une requête. `Json` (`Content-Type: application/json`) peut porter `s_boite` : effacé
/// quand il est lâché. `Brut` : `application/octet-stream`.
#[derive(Clone, PartialEq, Eq)]
pub enum Corps {
    Aucun,
    Json(Zeroizing<Vec<u8>>),
    Brut(Vec<u8>),
}

/// Requête à envoyer à `<origine>/api/<route>`.
#[derive(Clone, PartialEq, Eq)]
pub struct Requete {
    pub methode: Methode,
    pub route: String,
    pub session: bool,
    pub corps: Corps,
    pub jeton: Option<Vec<u8>>,
}

/// Réponse reçue ; `date_ms` : en-tête `Date`, s'il se lit.
pub struct Reponse<'a> {
    pub statut: u16,
    pub date_ms: Option<u64>,
    pub corps: &'a [u8],
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Erreur {
    /// Réponse 2xx mal formée.
    ReponseInvalide,
    /// Réponse non 2xx : `code` du serveur, sinon `http_<statut>`.
    Serveur { statut: u16, code: String },
}

type Resultat<T> = Result<T, Erreur>;
/// Signatures aveugles d'une sorte de jetons.
pub type Signatures = Vec<Vec<u8>>;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Niveau {
    Trouvable,
    Introuvable,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Sorte {
    Recherche,
    Demande,
    /// Création d'une identité ajoutée.
    Identite,
    /// Un signalement ; absente tant que le serveur n'en reçoit pas.
    Signalement,
}

impl Sorte {
    pub const TOUTES: [Sorte; 4] = [
        Sorte::Recherche,
        Sorte::Demande,
        Sorte::Identite,
        Sorte::Signalement,
    ];

    /// Son numéro dans l'énoncé que signe le serveur (4 : les laissez-passer).
    pub(crate) fn numero(self) -> u8 {
        [1, 2, 3, 5][self as usize]
    }
}

/// De quoi trouver la clé et sceller une demande pour un compte (`jour_cle` : jour de création de
/// la clé de demandes), et le jour du serveur ; `kp` : un KeyPackage du compte (clé par boîte).
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Fiche {
    pub ik: [u8; 32],
    pub cle_demandes: Vec<u8>,
    pub jour_cle: u32,
    pub cert_cle: [u8; 64],
    pub boite: [u8; 16],
    pub jour: u32,
    /// Identité jetable, à dire à la personne.
    pub jetable: bool,
    pub kp: Option<Vec<u8>>,
}

/// Clé de jetons publiée, **non vérifiée** (`shhdrop_salon::verifier_cle_jetons`).
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct CleJetons {
    pub jour: u32,
    pub sorte: Sorte,
    pub spki: Vec<u8>,
    pub sig: [u8; 64],
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Depot {
    pub n: u64,
    pub demande: Vec<u8>,
    pub jour: u32,
}

/// `s_boite` : SECRET du compte, preuve de propriété de la boîte de demandes.
pub struct Ecriture<'a> {
    pub pseudo: &'a str,
    pub ik: &'a [u8; 32],
    pub cle_demandes: &'a [u8],
    pub jour_cle: u32,
    pub cert_cle: &'a [u8; 64],
    pub s_boite: &'a [u8; 32],
    pub niveau: Niveau,
}

pub(crate) fn requete(
    methode: Methode,
    route: String,
    session: bool,
    corps: Option<Value>,
) -> Requete {
    let corps = match corps {
        None => Corps::Aucun,
        Some(mut v) => {
            let octets = Zeroizing::new(v.to_string().into_bytes());
            effacer(&mut v);
            Corps::Json(octets)
        }
    };
    Requete {
        methode,
        route,
        session,
        corps,
        jeton: None,
    }
}

/// Chaînes de l'arbre effacées (`s_boite`, sortie PRF).
pub(crate) fn effacer(v: &mut Value) {
    use zeroize::Zeroize;
    match v {
        Value::String(s) => s.zeroize(),
        Value::Array(l) => l.iter_mut().for_each(effacer),
        Value::Object(o) => o.values_mut().for_each(effacer),
        _ => {}
    }
}

fn liste(l: &[Vec<u8>]) -> Vec<String> {
    l.iter().map(|x| b64u(x)).collect()
}

/// Clé publique Ed25519 de l'annuaire (entrées signées, clés de jetons) : [`lire_cle_annuaire`].
pub fn cle_annuaire() -> Requete {
    requete(Methode::Get, "directory/key".into(), false, None)
}

fn ecriture(e: &Ecriture) -> Value {
    json!({
        "pseudo": e.pseudo,
        "ik": b64u(e.ik),
        "cle_demandes": b64u(e.cle_demandes),
        "jour_cle": e.jour_cle,
        "cert_cle": b64u(e.cert_cle),
        "s_boite": b64u(e.s_boite),
        "niveau": match e.niveau {
            Niveau::Trouvable => "trouvable",
            Niveau::Introuvable => "introuvable",
        },
    })
}

/// Entrée du compte (session) : [`lire_entree`].
pub fn ecrire_entree(e: &Ecriture) -> Requete {
    let corps = ecriture(e);
    requete(Methode::Put, "directory/entry".into(), true, Some(corps))
}

/// Crée une identité ajoutée (jeton « identité » ; vide : la même, dont la réponse s'est perdue) ;
/// `jours` : 0 (fixe) ou 7 ; [`lire_creation`].
pub fn creer_identite(e: &Ecriture, jours: u32, jeton: &[u8]) -> Requete {
    let corps = json!({ "ecriture": ecriture(e), "duree": jours, "jeton": b64u(jeton) });
    requete(Methode::Post, "identities".into(), false, Some(corps))
}

/// Réécrit l'entrée d'une identité ajoutée ; `jeton` (de demande) si la clé de demandes est neuve ;
/// [`lire_entree`].
pub fn ecrire_identite(e: &Ecriture, jeton: &[u8]) -> Requete {
    let corps = json!({ "ecriture": ecriture(e), "jeton": b64u(jeton) });
    requete(Methode::Put, "identities".into(), false, Some(corps))
}

/// Prolonge de 7 jours la jetable de `s_boite`, pour la `fois`-ième fois (1 à 3, dans l'ordre) ; rejouable,
/// [`lire_rien`].
pub fn prolonger_identite(s_boite: &[u8; 32], fois: u8) -> Requete {
    let corps = json!({ "s_boite": b64u(s_boite), "fois": fois });
    let route = "identities/extend".into();
    requete(Methode::Post, route, false, Some(corps))
}

/// Efface l'identité ajoutée de `s_boite`, elle seule ; inconnue : même réponse, [`lire_rien`].
pub fn supprimer_identite(s_boite: &[u8; 32]) -> Requete {
    let corps = json!({ "s_boite": b64u(s_boite) });
    let route = "identities/delete".into();
    requete(Methode::Post, route, false, Some(corps))
}

/// Comme [`poser_key_packages`], pour l'identité ajoutée de `s_boite`.
pub fn poser_key_packages_identite(s_boite: &[u8; 32], kps: &[Vec<u8>], dernier: u32) -> Requete {
    let corps = json!({ "s_boite": b64u(s_boite), "kps": liste(kps), "dernier_recours": dernier });
    requete(
        Methode::Post,
        "identities/keypackages".into(),
        false,
        Some(corps),
    )
}

/// Remplace les KeyPackages publiés du compte (session) ; `dernier` : rang de celui de dernier
/// recours. Réponse : [`lire_rien`].
pub fn poser_key_packages(kps: &[Vec<u8>], dernier: u32) -> Requete {
    let corps = json!({ "kps": liste(kps), "dernier_recours": dernier });
    requete(
        Methode::Post,
        "directory/keypackages".into(),
        true,
        Some(corps),
    )
}

/// Clés de jetons publiées (aujourd'hui à J+7) : [`lire_cles_jetons`].
pub fn cles_jetons() -> Requete {
    requete(Methode::Get, "directory/token-keys".into(), false, None)
}

/// Signatures aveugles (session) des demandes de jetons : [`lire_jetons`].
pub fn emettre_jetons([recherche, demande, identite, signalement]: &[Vec<Vec<u8>>; 4]) -> Requete {
    let mut corps = json!({ "recherche": liste(recherche), "demande": liste(demande) });
    if !identite.is_empty() {
        corps["identite"] = liste(identite).into();
    }
    if !signalement.is_empty() {
        corps["signalement"] = liste(signalement).into();
    }
    requete(Methode::Post, "directory/tokens".into(), true, Some(corps))
}

/// Laissez-passer des boîtes (session) : [`crate::passes::LOT`] demandes faites sous la clé de `periode`, ou
/// aucune, pour les clés seules ; [`lire_passes`].
pub(crate) fn emettre_passes(periode: u64, requetes: &[Vec<u8>]) -> Requete {
    let corps = json!({ "periode": periode, "requetes": liste(requetes) });
    requete(Methode::Post, "directory/passes".into(), true, Some(corps))
}

/// Jetons d'espace du jour `jour` (session) : [`crate::espace::LOT`] demandes faites sous sa clé ; [`lire_espace`].
pub(crate) fn emettre_espace(jour: u32, requetes: &[Vec<u8>]) -> Requete {
    let corps = json!({ "jour": date_iso(jour.into()), "requetes": liste(requetes) });
    requete(Methode::Post, "directory/space".into(), true, Some(corps))
}

/// Places rendues contre des jetons neufs, sans session : `demandes` faites sous la clé du jour de chaque jeton ;
/// [`lire_rendus`].
pub(crate) fn rendre_espace(jetons: &[Vec<u8>], demandes: &[Vec<u8>]) -> Requete {
    let corps = json!({ "jetons": liste(jetons), "demandes": liste(demandes) });
    requete(
        Methode::Post,
        "directory/space/return".into(),
        false,
        Some(corps),
    )
}

/// Signalement de `vise`, sur la foi de `origine`.
pub struct Signalement<'a> {
    pub vise: &'a [u8; 32],
    pub origine: &'a Origine,
    pub motif: Motif,
    /// Scellé vers la clé du propriétaire.
    pub texte: &'a [u8; TAILLE_TEXTE_SCELLE],
    /// Nombre de photos à envoyer ensuite.
    pub photos: u8,
}

/// Signale (jeton « signalement »), signé par `cle` au jour `jour` ; [`lire_signale`]. Un second pour la même
/// personne : même réponse, rien ne change.
pub fn signaler(s: &Signalement, cle: &CleIdentite, jour: u32, jeton: &[u8]) -> Requete {
    let mut corps = json!({
        "jeton": b64u(jeton),
        "vise": b64u(s.vise),
        "auteur": b64u(&cle.ik()),
        "jour": jour,
        "motif": s.motif as u8,
        "texte": b64u(s.texte),
        "photos": s.photos,
        "sig": b64u(&signer_signalement(cle, jour, s.vise, s.motif, s.texte)),
    });
    match s.origine {
        Origine::Parle(p) => {
            corps["jour_parle"] = json!(p.jour);
            corps["parle"] = json!(b64u(&p.sig));
        }
        Origine::Canal(p) => corps["canal"] = json!(b64u(&p[..])),
    }
    requete(Methode::Post, "reports".into(), false, Some(corps))
}

/// Jeton d'envoi des photos, si le serveur les prend.
pub fn lire_signale(r: &Reponse) -> Resultat<Option<String>> {
    match objet(r)?.get("envoi") {
        None => Ok(None),
        Some(Value::String(s)) if !s.is_empty() && s.len() <= 512 => Ok(Some(s.clone())),
        Some(_) => Err(Erreur::ReponseInvalide),
    }
}

/// Moments publics de `ik`, dans une fenêtre de recherche ; [`lire_moments`].
pub(crate) fn lister_moments(ik: &[u8; 32], fenetre: &[u8; 16]) -> Requete {
    let corps = json!({ "fenetre": b64u(fenetre), "ik": b64u(ik) });
    requete(Methode::Post, "moments/list".into(), false, Some(corps))
}

/// Publie `s`, avec ces jetons d'espace ; [`lire_place_moment`].
pub(crate) fn publier_moment(cle: &CleIdentite, s: &MomentSigne, jetons: &[Vec<u8>]) -> Requete {
    let geste = signer_geste_moment(cle, s.jour, GesteMoment::Publier, &s.m, &s.sig);
    let corps = json!({
        "ik": b64u(&cle.ik()),
        "m": b64u(&s.m),
        "sorte": s.sorte as u8,
        "morceaux": s.morceaux,
        "jour": s.jour,
        "empreinte": b64u(&s.empreinte),
        "sig": b64u(&s.sig),
        "geste": b64u(&geste),
        "jetons": liste(jetons),
    });
    requete(Methode::Post, "moments".into(), false, Some(corps))
}

/// Geste de l'auteur, hors publication ; `m` nul pour lister ([`lire_mes_moments`]), sinon [`lire_rien`].
pub(crate) fn geste_moment(
    cle: &CleIdentite,
    jour: u32,
    geste: GesteMoment,
    m: &[u8; 16],
    texte: &[u8],
) -> Requete {
    let mut corps = json!({
        "ik": b64u(&cle.ik()),
        "jour": jour,
        "sig": b64u(&signer_geste_moment(cle, jour, geste, m, texte)),
    });
    if geste != GesteMoment::Lister {
        corps["m"] = json!(b64u(m));
    }
    if !texte.is_empty() {
        corps["texte"] = json!(b64u(texte));
    }
    let route = match geste {
        GesteMoment::Lister => "moments/mine",
        GesteMoment::Supprimer => "moments/delete",
        GesteMoment::Contester => "moments/contest",
        GesteMoment::Publier => "moments",
    };
    requete(Methode::Post, route.into(), false, Some(corps))
}

/// Signale le Moment `m` (jeton « signalement ») ; [`lire_rien`].
pub(crate) fn signaler_moment(
    cle: &CleIdentite,
    jour: u32,
    m: &[u8; 16],
    motif: Motif,
    jeton: &[u8],
) -> Requete {
    let corps = json!({
        "jeton": b64u(jeton),
        "m": b64u(m),
        "auteur": b64u(&cle.ik()),
        "jour": jour,
        "motif": motif as u8,
        "sig": b64u(&signer_signalement_moment(cle, jour, m, motif)),
    });
    requete(Methode::Post, "moments/report".into(), false, Some(corps))
}

/// Le dernier blocage de l'identité de `cle`, qui le prouve ; [`lire_limite`].
pub fn limite(cle: &CleIdentite, jour: u32) -> Requete {
    let sig = signer_limite(cle, jour);
    let corps = json!({ "ik": b64u(&cle.ik()), "jour": jour, "sig": b64u(&sig) });
    requete(Methode::Post, "limited/read".into(), false, Some(corps))
}

/// Conteste ce blocage, une fois (409 `deja_contestee`) ; [`lire_rien`]. `texte` : scellé vers la clé
/// du propriétaire.
pub fn contester(cle: &CleIdentite, jour: u32, texte: &[u8; TAILLE_TEXTE_SCELLE]) -> Requete {
    let sig = signer_contestation(cle, jour, texte);
    let corps = json!({
        "ik": b64u(&cle.ik()),
        "jour": jour,
        "texte": b64u(texte),
        "sig": b64u(&sig),
    });
    requete(Methode::Post, "limited/contest".into(), false, Some(corps))
}

/// Fenêtre de recherche (jeton de recherche) : 2 min de suggestions et de recherches ;
/// [`lire_fenetre`].
pub fn ouvrir_fenetre(jeton: &[u8]) -> Requete {
    let corps = json!({ "jeton": b64u(jeton) });
    requete(Methode::Post, "directory/window".into(), false, Some(corps))
}

/// Recherche par pseudo, dans une fenêtre  ; [`lire_fiche`] sans KeyPackage.
pub fn rechercher(pseudo: &str, fenetre: &[u8; 16]) -> Requete {
    let corps = json!({ "pseudo": pseudo, "fenetre": b64u(fenetre) });
    requete(Methode::Post, "directory/search".into(), false, Some(corps))
}

/// Suggestions, dans une fenêtre : 5 pseudos au plus de comptes « trouvables » ;
/// [`lire_suggestions`].
pub fn suggerer(debut: &str, fenetre: &[u8; 16]) -> Requete {
    let corps = json!({ "debut": debut, "fenetre": b64u(fenetre) });
    requete(
        Methode::Post,
        "directory/suggest".into(),
        false,
        Some(corps),
    )
}

/// Ce qui donne le droit d'écrire à une boîte : le jeton de son QR affiché, ou le nom.
pub enum Invitation<'a> {
    Qr(&'a [u8; 32]),
    Nom(&'a str),
}

/// Fiche et KeyPackage par la boîte de demandes (jeton de demande) ; [`lire_fiche`] avec
/// KeyPackage.
pub fn cle_par_boite(boite: &[u8; 16], par: &Invitation, jeton: &[u8]) -> Requete {
    let mut corps = json!({ "jeton": b64u(jeton) });
    match par {
        Invitation::Qr(q) => corps["qr"] = b64u(*q).into(),
        Invitation::Nom(nom) => corps["pseudo"] = (*nom).into(),
    }
    let route = format!("requests/{}/key", b64u(boite));
    requete(Methode::Post, route, false, Some(corps))
}

/// QR affiché : son jeton vaut deux minutes, preuve `s_boite` ; `garde` : le précédent n'a pas servi et vaut encore ;
/// [`lire_rien`].
pub fn poser_qr(boite: &[u8; 16], s_boite: &[u8; 32], jeton: &[u8; 32], garde: bool) -> Requete {
    let corps = json!({ "s_boite": b64u(s_boite), "qr": b64u(jeton), "garde": garde });
    let route = format!("requests/{}/qr", b64u(boite));
    requete(Methode::Post, route, false, Some(corps))
}

/// Lien d'invitation : son jeton rend le bloc scellé et la fiche une fois, pendant 24 h ; preuve `s_boite` ;
/// [`lire_rien`].
pub fn poser_lien(boite: &[u8; 16], s_boite: &[u8; 32], l: &LienNeuf) -> Requete {
    let corps = json!({ "s_boite": b64u(s_boite), "lien": b64u(&l.jeton), "bloc": b64u(&l.bloc) });
    let route = format!("requests/{}/link", b64u(boite));
    requete(Methode::Post, route, false, Some(corps))
}

/// Mes liens pas encore ouverts, qui cessent tous de valoir si `couper` ; preuve `s_boite` ; [`lire_etat_lien`].
pub fn etat_lien(boite: &[u8; 16], s_boite: &[u8; 32], couper: bool) -> Requete {
    let corps = json!({ "s_boite": b64u(s_boite), "couper": couper });
    let route = format!("requests/{}/links", b64u(boite));
    requete(Methode::Post, route, false, Some(corps))
}

/// Ouvre un lien, qui ne vaut plus ensuite (jeton de demande) ; [`lire_lien`].
pub fn ouvrir_lien(lien: &[u8; 32], jeton: &[u8]) -> Requete {
    let corps = json!({ "jeton": b64u(jeton), "lien": b64u(lien) });
    requete(Methode::Post, "links".into(), false, Some(corps))
}

/// Dépôt d'une demande scellée (jeton de demande, dans l'en-tête) ; [`lire_rien`].
pub fn deposer(boite: &[u8; 16], demande: &[u8], jeton: &[u8]) -> Requete {
    Requete {
        methode: Methode::Post,
        route: format!("requests/{}", b64u(boite)),
        session: false,
        corps: Corps::Brut(demande.to_vec()),
        jeton: Some(jeton.to_vec()),
    }
}

/// Lot de dépôts de la boîte après le dépôt `apres` (jour, numéro), preuve `s_boite` ;
/// [`lire_releve`].
pub fn relever(boite: &[u8; 16], s_boite: &[u8; 32], apres: Option<(u32, u64)>) -> Requete {
    let mut corps = json!({ "s_boite": b64u(s_boite) });
    if let Some((jour, n)) = apres {
        corps["apres"] = json!({ "jour": jour, "n": n });
    }
    let route = format!("requests/{}/read", b64u(boite));
    requete(Methode::Post, route, false, Some(corps))
}

/// Efface des dépôts relevés, preuve `s_boite` ; [`lire_rien`].
pub fn acquitter(boite: &[u8; 16], s_boite: &[u8; 32], ns: &[u64]) -> Requete {
    let corps = json!({ "s_boite": b64u(s_boite), "n": ns });
    let route = format!("requests/{}/ack", b64u(boite));
    requete(Methode::Post, route, false, Some(corps))
}

// ---------------------------------------------------------------- réponses

pub(crate) const INVALIDE: Erreur = Erreur::ReponseInvalide;

/// Objet JSON d'une réponse 2xx ; sinon l'erreur du serveur.
pub(crate) fn objet(r: &Reponse) -> Resultat<Map<String, Value>> {
    let v = serde_json::from_slice::<Value>(r.corps);
    if !(200..300).contains(&r.statut) {
        let code = v
            .ok()
            .and_then(|v| Some(v.get("error")?.as_str()?.to_owned()));
        return Err(Erreur::Serveur {
            statut: r.statut,
            code: code.unwrap_or_else(|| format!("http_{}", r.statut)),
        });
    }
    match v {
        Ok(Value::Object(o)) => Ok(o),
        _ => Err(INVALIDE),
    }
}

fn jour_de(r: &Reponse) -> Resultat<u32> {
    let ms = r.date_ms.filter(|ms| *ms > 0).ok_or(INVALIDE)?;
    u32::try_from(ms / JOUR_MS).map_err(|_| INVALIDE)
}

pub(crate) fn dec(v: Option<&Value>) -> Resultat<Vec<u8>> {
    let s = v.and_then(Value::as_str).ok_or(INVALIDE)?;
    unb64u(s).map_err(|_| INVALIDE)
}

pub(crate) fn tab<const N: usize>(v: Option<&Value>) -> Resultat<[u8; N]> {
    dec(v)?.try_into().map_err(|_| INVALIDE)
}

pub(crate) fn entier(v: Option<&Value>) -> Resultat<u64> {
    let n = v.and_then(Value::as_u64);
    n.filter(|n| *n <= ENTIER_MAX).ok_or(INVALIDE)
}

fn jour(v: Option<&Value>) -> Resultat<u32> {
    let n = v.and_then(Value::as_u64).ok_or(INVALIDE)?;
    u32::try_from(n).map_err(|_| INVALIDE)
}

pub fn lire_cle_annuaire(r: &Reponse) -> Resultat<[u8; 32]> {
    tab(objet(r)?.get("cle"))
}

/// L'entrée signée (à vérifier : `shhdrop_salon::lire_entree_signee`) et le jour du serveur.
pub fn lire_entree(r: &Reponse) -> Resultat<(Vec<u8>, u32)> {
    Ok((dec(objet(r)?.get("entree"))?, jour_de(r)?))
}

/// Âge attesté de l'identité dont c'est l'entrée (à vérifier : `shhdrop_salon::lire_age`) ; `None` : jetable.
pub fn lire_age(r: &Reponse) -> Option<Vec<u8>> {
    dec(objet(r).ok()?.get("age")).ok()
}

/// L'entrée signée, le jour du serveur, et la fin (ms depuis 1970) d'une jetable.
pub fn lire_creation(r: &Reponse) -> Resultat<(Vec<u8>, u32, Option<u64>)> {
    let (entree, jour) = lire_entree(r)?;
    let fin = objet(r)?.get("fin").map(|v| {
        let ms = v.as_u64().and_then(|s| s.checked_mul(1000));
        ms.filter(|ms| *ms <= ENTIER_MAX).ok_or(INVALIDE)
    });
    Ok((entree, jour, fin.transpose()?))
}

/// Réponse sans contenu utile : un objet JSON tout de même.
pub fn lire_rien(r: &Reponse) -> Resultat<()> {
    objet(r).map(|_| ())
}

/// Fin (secondes) du dernier lien encore valable ; `None` : aucun.
pub fn lire_etat_lien(r: &Reponse) -> Resultat<Option<u64>> {
    let fin = entier(objet(r)?.get("fin"))?;
    Ok((fin > 0).then_some(fin))
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum EtatLimite {
    EnCours,
    /// Le propriétaire doit décider.
    ADecider,
    Leve,
    Garde,
    Banni,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Contestation {
    Aucune,
    Attend,
    Repondue,
}

/// Dernier blocage d'une de nos identités, après signalements. Jamais qui l'a signalée, ni combien.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Limite {
    /// Place dans l'échelle, 1 à 4.
    pub niveau: u8,
    pub motif: Motif,
    /// Secondes depuis 1970.
    pub debut: u64,
    pub fin: u64,
    pub etat: EtatLimite,
    pub contestation: Contestation,
}

/// Rien : aucun blocage.
pub fn lire_limite(r: &Reponse) -> Resultat<Option<Limite>> {
    let o = objet(r)?;
    if o.is_empty() {
        return Ok(None);
    }
    let n = |k| entier(o.get(k));
    let mot = |k| o.get(k).and_then(Value::as_str);
    let niveau = u8::try_from(n("niveau")?)
        .ok()
        .filter(|n| (1..=4).contains(n));
    Ok(Some(Limite {
        niveau: niveau.ok_or(INVALIDE)?,
        motif: Motif::lire(n("motif")?)
            .filter(|m| *m as u8 <= Motif::Autre as u8)
            .ok_or(INVALIDE)?,
        debut: n("debut")?,
        fin: n("fin")?,
        etat: match mot("etat") {
            Some("en_cours") => EtatLimite::EnCours,
            Some("a_decider") => EtatLimite::ADecider,
            Some("leve") => EtatLimite::Leve,
            Some("garde") => EtatLimite::Garde,
            Some("banni") => EtatLimite::Banni,
            _ => return Err(INVALIDE),
        },
        contestation: contestation(o.get("contestation"))?,
    }))
}

/// Jeton d'envoi du Moment, ou combien de jetons d'espace il manque.
pub(crate) fn lire_place_moment(r: &Reponse) -> Resultat<Result<String, u8>> {
    let e = match objet(r) {
        Ok(o) => return jeton_porteur(o.get("jeton")).map(Ok),
        Err(e) => e,
    };
    if !matches!(&e, Erreur::Serveur { statut: 409, code } if code == "espace") {
        return Err(e);
    }
    let v = serde_json::from_slice::<Value>(r.corps).map_err(|_| INVALIDE)?;
    let n = v.get("manque").and_then(Value::as_u64);
    let n = n.and_then(|n| u8::try_from(n).ok()).ok_or(INVALIDE)?;
    Ok(Err(n))
}

/// Jeton `Authorization: Bearer` rendu par le serveur.
fn jeton_porteur(v: Option<&Value>) -> Resultat<String> {
    let s = v.and_then(Value::as_str).ok_or(INVALIDE)?;
    let bon = !s.is_empty() && s.len() <= 512 && s.bytes().all(|c| c.is_ascii_graphic());
    bon.then(|| s.to_owned()).ok_or(INVALIDE)
}

/// Moments que le serveur dit de `ik`, signatures non vérifiées.
pub(crate) fn lire_moments(r: &Reponse, ik: &[u8; 32]) -> Resultat<Vec<MomentVu>> {
    let o = objet(r)?;
    let l = o.get("moments").and_then(Value::as_array).ok_or(INVALIDE)?;
    let un = |v: &Value| {
        let n = |k| entier(v.get(k));
        let court = |k| u32::try_from(n(k)?).map_err(|_| INVALIDE);
        Ok(MomentVu {
            ik: *ik,
            fin: n("fin")?,
            signe: MomentSigne {
                m: tab(v.get("m"))?,
                sorte: SorteMoment::lire(n("sorte")?).ok_or(INVALIDE)?,
                morceaux: court("morceaux")?,
                jour: court("jour")?,
                empreinte: tab(v.get("empreinte"))?,
                sig: tab(v.get("sig"))?,
            },
            jeton: jeton_porteur(v.get("jeton"))?,
        })
    };
    l.iter().map(un).collect()
}

pub(crate) fn lire_mes_moments(r: &Reponse) -> Resultat<Vec<MonMoment>> {
    let o = objet(r)?;
    let l = o.get("moments").and_then(Value::as_array).ok_or(INVALIDE)?;
    let un = |v: &Value| {
        let motif = entier(v.get("motif"))?;
        Ok(MonMoment {
            m: tab(v.get("m"))?,
            etat: match v.get("etat").and_then(Value::as_str) {
                Some("visible") => EtatMoment::Visible,
                Some("masque") => EtatMoment::Masque,
                Some("retire") => EtatMoment::Retire,
                _ => return Err(INVALIDE),
            },
            motif: Motif::lire(motif),
            contestation: contestation(v.get("contestation"))?,
            fin: entier(v.get("fin"))?,
        })
    };
    l.iter().map(un).collect()
}

fn contestation(v: Option<&Value>) -> Resultat<Contestation> {
    match v.and_then(Value::as_str) {
        Some("") => Ok(Contestation::Aucune),
        Some("attend") => Ok(Contestation::Attend),
        Some("repondue") => Ok(Contestation::Repondue),
        _ => Err(INVALIDE),
    }
}

/// Jours depuis 1970 d'une date `AAAA-MM-JJ` du calendrier grégorien (Howard Hinnant,
/// `days_from_civil`).
pub(crate) fn jour_iso(s: &str) -> Option<u32> {
    let b = s.as_bytes();
    let chiffres = |p: &[u8]| p.iter().all(u8::is_ascii_digit);
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    if !(chiffres(&b[..4]) && chiffres(&b[5..7]) && chiffres(&b[8..])) {
        return None;
    }
    let (a, m, j): (i64, i64, i64) = (
        s[..4].parse().ok()?,
        s[5..7].parse().ok()?,
        s[8..].parse().ok()?,
    );
    let bissextile = a % 4 == 0 && (a % 100 != 0 || a % 400 == 0);
    let jours = match m {
        2 if bissextile => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => return None,
    };
    if !(1..=jours).contains(&j) {
        return None;
    }
    let a = if m <= 2 { a - 1 } else { a };
    let ere = a.div_euclid(400);
    let annee = a.rem_euclid(400);
    let rang = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + j - 1;
    let jour_ere = annee * 365 + annee / 4 - annee / 100 + rang;
    u32::try_from(ere * 146_097 + jour_ere - 719_468).ok()
}

/// Date `AAAA-MM-JJ` d'un jour depuis 1970 (Howard Hinnant, `civil_from_days`).
pub(crate) fn date_iso(jour: u64) -> String {
    let z = jour + 719_468;
    let (ere, j) = (z / 146_097, z % 146_097);
    let annee = (j - j / 1460 + j / 36_524 - j / 146_096) / 365;
    let rang = j - (365 * annee + annee / 4 - annee / 100);
    let m = (5 * rang + 2) / 153;
    let (jour, mois) = (rang - (153 * m + 2) / 5 + 1, (m + 2) % 12 + 1);
    let annee = ere * 400 + annee + u64::from(mois <= 2);
    format!("{annee:04}-{mois:02}-{jour:02}")
}

/// L'émetteur et les clés, **non vérifiés** : l'émetteur se compare à l'hôte du site, chaque clé
/// passe par `shhdrop_salon::verifier_cle_jetons`. Une sorte inconnue de cette version est ignorée.
pub fn lire_cles_jetons(r: &Reponse) -> Resultat<(String, Vec<CleJetons>)> {
    let o = objet(r)?;
    let emetteur = o.get("emetteur").and_then(Value::as_str).ok_or(INVALIDE)?;
    let cles = o.get("cles").and_then(Value::as_array).ok_or(INVALIDE)?;
    if o.get("v").and_then(Value::as_u64) != Some(1) {
        return Err(INVALIDE);
    }
    let cle = |c: &Value| {
        let texte = |k| c.get(k).and_then(Value::as_str).ok_or(INVALIDE);
        Ok(Some(CleJetons {
            sorte: match texte("sorte")? {
                "recherche" => Sorte::Recherche,
                "demande" => Sorte::Demande,
                "identite" => Sorte::Identite,
                "signalement" => Sorte::Signalement,
                _ => return Ok(None),
            },
            jour: jour_iso(texte("jour")?).ok_or(INVALIDE)?,
            spki: dec(c.get("spki"))?,
            sig: tab(c.get("sig"))?,
        }))
    };
    let cles: Resultat<Vec<_>> = cles.iter().filter_map(|c| cle(c).transpose()).collect();
    Ok((emetteur.to_owned(), cles?))
}

/// Jour, clé publique, signature du serveur.
pub(crate) type CleEspace = (u32, Vec<u8>, [u8; 64]);

/// Clés des jetons d'espace de la même réponse ; fichiers fermés : aucune.
pub(crate) fn lire_cles_espace(r: &Reponse) -> Resultat<Vec<CleEspace>> {
    let o = objet(r)?;
    let Some(l) = o.get("espace").and_then(Value::as_array) else {
        return Ok(Vec::new());
    };
    let cle = |c: &Value| {
        let jour = c.get("jour").and_then(Value::as_str).and_then(jour_iso);
        Ok((
            jour.ok_or(INVALIDE)?,
            dec(c.get("spki"))?,
            tab(c.get("sig"))?,
        ))
    };
    l.iter().map(cle).collect()
}

/// Signatures aveugles des demandes de jetons, dans l'ordre : `n` de chaque [`Sorte`].
pub fn lire_jetons(r: &Reponse, n: [usize; 4]) -> Resultat<[Signatures; 4]> {
    let o = objet(r)?;
    let lire = |cle: &str, n: usize| match o.get(cle).and_then(Value::as_array) {
        Some(l) if l.len() == n => l.iter().map(|v| dec(Some(v))).collect(),
        None if n == 0 && ["identite", "signalement"].contains(&cle) => Ok(Vec::new()),
        _ => Err(INVALIDE),
    };
    Ok([
        lire("recherche", n[0])?,
        lire("demande", n[1])?,
        lire("identite", n[2])?,
        lire("signalement", n[3])?,
    ])
}

/// `periode` : celle en cours au serveur ; `cles` : la sienne et la suivante (SPKI) ; `reste_ms` : ce que
/// vaut un jeton signé maintenant ; `signatures` vide : rien n'est signé.
pub(crate) struct Passes {
    pub periode: u64,
    pub reste_ms: u64,
    pub cles: [Vec<u8>; 2],
    pub signatures: Signatures,
}

/// Signatures aveugles des demandes d'espace, dans l'ordre.
pub(crate) fn lire_espace(r: &Reponse) -> Resultat<Signatures> {
    let o = objet(r)?;
    let l = o.get("signatures").and_then(Value::as_array);
    l.ok_or(INVALIDE)?.iter().map(|v| dec(Some(v))).collect()
}

/// Ce que devient un jeton présenté par [`rendre_espace`].
#[derive(Clone, PartialEq, Eq, Debug)]
pub(crate) enum SortPlace {
    /// Un fichier encore au serveur l'occupe.
    Prise,
    /// Signature aveugle du jeton neuf.
    Rendue(Vec<u8>),
    /// Jamais arrivé au serveur : il sert encore.
    Neuf,
    Perdu,
}

pub(crate) fn lire_rendus(r: &Reponse) -> Resultat<Vec<SortPlace>> {
    let o = objet(r)?;
    let un = |v: &Value| match v.get("etat").and_then(Value::as_str) {
        Some("prise") => Ok(SortPlace::Prise),
        Some("rendue") => dec(v.get("signature")).map(SortPlace::Rendue),
        Some("neuf") => Ok(SortPlace::Neuf),
        Some("perdu") => Ok(SortPlace::Perdu),
        _ => Err(INVALIDE),
    };
    let l = o.get("places").and_then(Value::as_array);
    l.ok_or(INVALIDE)?.iter().map(un).collect()
}

pub(crate) fn lire_passes(r: &Reponse) -> Resultat<Passes> {
    let o = objet(r)?;
    let octets = |cle| {
        let l = o.get(cle).and_then(Value::as_array).ok_or(INVALIDE)?;
        l.iter().map(|v| dec(Some(v))).collect::<Resultat<Vec<_>>>()
    };
    Ok(Passes {
        periode: jour(o.get("periode"))?.into(),
        reste_ms: u64::from(jour(o.get("reste_s"))?) * 1000,
        cles: octets("cles")?.try_into().map_err(|_| INVALIDE)?,
        signatures: octets("signatures")?,
    })
}

pub fn lire_fenetre(r: &Reponse) -> Resultat<[u8; 16]> {
    tab(objet(r)?.get("fenetre"))
}

/// `None` : personne (pseudo ou boîte inconnus). `kp` : la réponse doit porter un KeyPackage
/// (clé par boîte) ; sinon elle ne doit pas en porter.
pub fn lire_fiche(r: &Reponse, kp: bool) -> Resultat<Option<Fiche>> {
    let o = objet(r)?;
    match o.get("trouve") {
        Some(Value::Bool(false)) => return Ok(None),
        Some(Value::Bool(true)) if o.contains_key("kp") == kp => {}
        _ => return Err(INVALIDE),
    }
    Ok(Some(Fiche {
        ik: tab(o.get("ik"))?,
        cle_demandes: dec(o.get("cle_demandes"))?,
        jour_cle: jour(o.get("jour_cle"))?,
        cert_cle: tab(o.get("cert_cle"))?,
        boite: tab(o.get("boite"))?,
        jour: jour_de(r)?,
        jetable: match o.get("jetable") {
            None => false,
            Some(v) => v.as_bool().ok_or(INVALIDE)?,
        },
        kp: if kp { Some(dec(o.get("kp"))?) } else { None },
    }))
}

/// Fiche et bloc scellé d'un lien ouvert ; `None` : déjà ouvert ou échu.
pub fn lire_lien(r: &Reponse) -> Resultat<Option<(Fiche, Vec<u8>)>> {
    let Some(f) = lire_fiche(r, true)? else {
        return Ok(None);
    };
    Ok(Some((f, dec(objet(r)?.get("bloc"))?)))
}

pub fn lire_suggestions(r: &Reponse) -> Resultat<Vec<String>> {
    let o = objet(r)?;
    let l = o.get("pseudos").and_then(Value::as_array).ok_or(INVALIDE)?;
    let pseudos: Option<Vec<_>> = l.iter().map(|p| Some(p.as_str()?.to_owned())).collect();
    pseudos.ok_or(INVALIDE)
}

/// Les dépôts, avec leur jour de dépôt, et le jour du serveur. Refus : plus de
/// [`LOT_DEMANDES`] dépôts, ou dernier dépôt pas après `apres` (un serveur qui ne finit pas).
pub fn lire_releve(r: &Reponse, apres: Option<(u32, u64)>) -> Resultat<(Vec<Depot>, u32)> {
    let o = objet(r)?;
    let l = o
        .get("demandes")
        .and_then(Value::as_array)
        .ok_or(INVALIDE)?;
    let depot = |d: &Value| {
        let x = d.as_object().ok_or(INVALIDE)?;
        Ok(Depot {
            n: entier(x.get("n"))?,
            demande: dec(x.get("demande"))?,
            jour: jour(x.get("jour"))?,
        })
    };
    let depots = l.iter().map(depot).collect::<Resultat<Vec<_>>>()?;
    let recule = |z: &Depot| apres.is_some_and(|a| (z.jour, z.n) <= a);
    if depots.len() > LOT_DEMANDES || depots.last().is_some_and(recule) {
        return Err(INVALIDE);
    }
    Ok((depots, jour_de(r)?))
}

#[cfg(test)]
mod tests {
    use super::{date_iso, jour_iso};

    #[test]
    fn date_d_un_jour_aller_retour() {
        for j in 0..80_000 {
            assert_eq!(jour_iso(&date_iso(j.into())), Some(j));
        }
    }

    #[test]
    fn jours_depuis_1970() {
        assert_eq!(jour_iso("1970-01-01"), Some(0));
        assert_eq!(jour_iso("1970-01-02"), Some(1));
        assert_eq!(jour_iso("2000-03-01"), Some(11_017));
        assert_eq!(jour_iso("2024-02-29"), Some(19_782));
        assert_eq!(jour_iso("2026-12-25"), Some(20_812));
        for faux in [
            "2026-02-29",
            "2026-13-01",
            "2026-00-10",
            "2026-04-31",
            "2026-1-01",
            "1969-12-31",
            "2026-12-25T",
            "2026/12/25",
            "+026-12-25",
        ] {
            assert_eq!(jour_iso(faux), None, "{faux}");
        }
    }
}
