//! Les deux coffres du compte (conception compte §21.2, §21.5, §37.2) : forme du coffre scellé et contenu (JSON strict
//! `v: 1`), les mêmes que le site (`web/src/account/vaults.ts`). Forme prouvée par `engine/vectors/compte-v3.json`,
//! sections `coffre_prive` et `coffre_profil`.
//!
//! Rien n'est chiffré ici : la clé et AES-256-GCM restent à l'app. Pour écrire un coffre, l'app :
//! 1. prend le JSON ([`Prive::en_json`], [`Profil::en_json`]) et son clair bourré ([`clair`]) ;
//! 2. tire 12 octets d'aléa du système (le nonce) ;
//! 3. chiffre le clair en AES-256-GCM, étiquette de 16 octets, avec la clé du coffre
//!    (`shhdrop_core::compte::cle_prive` ou `cle_profil`, tirées de `K_compte`) et les données
//!    authentifiées de [`donnees_authentifiees`] ;
//! 4. assemble le coffre : [`sceller`] (chiffré suivi de l'étiquette).
//!
//! Pour le lire : [`decouper`] (avec le numéro de version annoncé par le serveur), déchiffrement
//! avec les mêmes données authentifiées, [`json_du_clair`], puis [`Prive::de_json`] ou
//! [`Profil::de_json`]. Une étiquette fausse se traite comme [`Erreur::Illisible`].
//!
//! Coffre scellé : « SHH-ACCT1 » (privé) ou « SHH-PROF1 » (profil) (9) ‖ version (8,
//! gros-boutiste) ‖ nonce (12) ‖ chiffré ‖ étiquette (16) ; données authentifiées : en-tête ‖ `h`
//! ‖ version ; clair : longueur (4) ‖ JSON ‖ zéros, au plus petit palier qui le contient.

mod categories;
mod ecriture;
mod noms_liens;
pub use categories::{
    CATEGORIES_MAX, COULEURS, Categorie, GesteCategorie, ICONES, IdCategorie, NOM_CATEGORIE_MAX,
};
pub use ecriture::{
    Action, Coffre, Contenu, ESSAIS, Echec, Ecrit, Erreur as ErreurEcriture, Evenement, Lu,
    Modification,
};
pub(crate) use noms_liens::nommer;
pub use noms_liens::{NomLien, SecretLien};

use crate::Secret;
use crate::annuaire::{Niveau, date_iso, jour_iso};
use crate::canaux::AuCoffre;
use crate::garde::JOUR;
use crate::preuve::Reconnue;
use crate::regles::Ik;
use serde_json::value::RawValue;
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_salon::{Age, Parle, SecretAdministrateurs, vignette_valide};
use std::collections::{BTreeMap, BTreeSet};
use zeroize::Zeroizing;

/// Tailles du clair : 4, 16, 64 ou 256 Kio.
pub const PALIERS: [usize; 4] = [4096, 16384, 65536, 262144];
/// Photo de profil : 64 Ko au plus.
pub const PHOTO_MAX: usize = 65536;
/// Photo d'une identité ajoutée : 32 Ko au plus, pour que les quatre tiennent dans le coffre.
pub const PHOTO_AJOUTEE_MAX: usize = 32768;
/// Plus grand numéro de version : le plus grand entier que le site lit sans perte.
pub const VERSION_MAX: u64 = (1 << 53) - 1;
/// Délais du verrou d'ouverture, en millisecondes ; 6 h : apps seulement.
pub const DELAIS_VERROU: [u32; 6] = [0, 60_000, 300_000, 900_000, 3_600_000, 21_600_000];

const ENTETE: usize = 17;
const NONCE: usize = 12;
const ETIQUETTE: usize = 16;
const JSON_MAX: usize = PALIERS[3] - 4;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Sorte {
    Profil,
    Prive,
}

impl Sorte {
    fn magie(self) -> &'static [u8; 9] {
        match self {
            Sorte::Profil => b"SHH-PROF1",
            Sorte::Prive => b"SHH-ACCT1",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Erreur {
    /// Coffre d'une autre forme, d'une autre sorte, d'une autre version que celle annoncée, ou
    /// contenu refusé par la lecture stricte.
    Illisible,
    /// `v` inconnu : format plus récent, ni lu ni réécrit.
    Version,
    /// Le JSON ne tient pas dans 256 Kio.
    TropGrand,
    /// Contenu à écrire refusé (doublon, taille, forme).
    Invalide,
    /// Numéro de version au-delà de [`VERSION_MAX`].
    NumeroInvalide,
    /// Vignette ni JPEG ni WebP, ou de plus de [`shhdrop_salon::VIGNETTE_MAX`] octets.
    Vignette,
    /// Photo de plus de [`PHOTO_MAX`] octets ([`PHOTO_AJOUTEE_MAX`] pour une identité ajoutée).
    PhotoTropGrande,
    /// Photo ou vignette qui dit d'où elle vient ([`crate::traces`]).
    Traces,
}

use Erreur::{Illisible, Invalide};

// ------------------------------------------------------------ coffre scellé

fn numero(version: u64) -> Result<[u8; 8], Erreur> {
    if version > VERSION_MAX {
        return Err(Erreur::NumeroInvalide);
    }
    Ok(version.to_be_bytes())
}

/// Clair à chiffrer : longueur ‖ JSON ‖ zéros, au plus petit palier.
pub fn clair(json: &[u8]) -> Result<Zeroizing<Vec<u8>>, Erreur> {
    let palier = PALIERS.into_iter().find(|p| 4 + json.len() <= *p);
    let palier = palier.ok_or(Erreur::TropGrand)?;
    let mut c = Zeroizing::new(Vec::with_capacity(palier));
    c.extend_from_slice(&(json.len() as u32).to_be_bytes());
    c.extend_from_slice(json);
    c.resize(palier, 0);
    Ok(c)
}

/// Données authentifiées du chiffrement : en-tête ‖ `h` (identifiant du compte) ‖ version.
pub fn donnees_authentifiees(sorte: Sorte, h: &[u8; 16], version: u64) -> Result<[u8; 33], Erreur> {
    let mut ad = [0; 33];
    ad[..9].copy_from_slice(sorte.magie());
    ad[9..25].copy_from_slice(h);
    ad[25..].copy_from_slice(&numero(version)?);
    Ok(ad)
}

/// Coffre scellé ; `chiffre` : chiffré du clair suivi de l'étiquette.
pub fn sceller(
    sorte: Sorte,
    version: u64,
    nonce: &[u8; NONCE],
    chiffre: &[u8],
) -> Result<Vec<u8>, Erreur> {
    if !PALIERS.iter().any(|p| chiffre.len() == p + ETIQUETTE) {
        return Err(Invalide);
    }
    Ok([&sorte.magie()[..], &numero(version)?, nonce, chiffre].concat())
}

/// Nonce et chiffré (étiquette comprise) d'un coffre qui porte exactement `version`, celle que le
/// serveur annonce.
pub fn decouper(sorte: Sorte, blob: &[u8], version: u64) -> Result<([u8; NONCE], &[u8]), Erreur> {
    let taille = |p: &usize| blob.len() == p + ENTETE + NONCE + ETIQUETTE;
    let attendu = [&sorte.magie()[..], &numero(version)?].concat();
    if !PALIERS.iter().any(taille) || blob[..ENTETE] != attendu[..] {
        return Err(Illisible);
    }
    let (nonce, chiffre) = blob[ENTETE..].split_at(NONCE);
    Ok((nonce.try_into().map_err(|_| Illisible)?, chiffre))
}

/// JSON d'un clair déchiffré.
pub fn json_du_clair(clair: &[u8]) -> Result<Zeroizing<Vec<u8>>, Erreur> {
    if !PALIERS.contains(&clair.len()) {
        return Err(Illisible);
    }
    let (n, reste) = clair.split_at(4);
    let n = u32::from_be_bytes(n.try_into().map_err(|_| Illisible)?) as usize;
    if n > reste.len() || reste[n..].iter().any(|x| *x != 0) {
        return Err(Illisible);
    }
    Ok(Zeroizing::new(reste[..n].to_vec()))
}

// ------------------------------------------------------------ lecture et écriture du JSON

type Objet<'a> = BTreeMap<String, &'a RawValue>;

fn objet(s: &str) -> Option<Objet<'_>> {
    serde_json::from_str(s).ok()
}

fn tableau(v: &RawValue) -> Option<Vec<&RawValue>> {
    serde_json::from_str(v.get()).ok()
}

/// Texte sans échappement, lu sans copie (les secrets en hex n'en ont jamais).
fn texte(v: &RawValue) -> Option<&str> {
    serde_json::from_str(v.get()).ok()
}

fn chaine(v: &RawValue) -> Option<String> {
    serde_json::from_str(v.get()).ok()
}

fn booleen(v: &RawValue) -> Option<bool> {
    serde_json::from_str(v.get()).ok()
}

fn nombre(v: &RawValue) -> Option<f64> {
    serde_json::from_str(v.get()).ok()
}

/// Objet racine d'un coffre `v: 1`.
fn racine(json: &[u8]) -> Result<Objet<'_>, Erreur> {
    let o = std::str::from_utf8(json).ok().and_then(objet);
    let o = o.ok_or(Illisible)?;
    match o.get("v").and_then(|v| nombre(v)) {
        Some(1.0) => Ok(o),
        Some(v) if v.fract() == 0.0 && v.abs() <= VERSION_MAX as f64 => Err(Erreur::Version),
        _ => Err(Illisible),
    }
}

/// Hex minuscule seulement, de la taille de `sortie` exactement.
fn de_hex(s: &str, sortie: &mut [u8]) -> bool {
    let chiffre = |c: u8| match c {
        b'0'..=b'9' => Some(c - b'0'),
        b'a'..=b'f' => Some(c - b'a' + 10),
        _ => None,
    };
    let s = s.as_bytes();
    if s.len() != 2 * sortie.len() {
        return false;
    }
    for (o, c) in sortie.iter_mut().zip(s.as_chunks::<2>().0) {
        match (chiffre(c[0]), chiffre(c[1])) {
            (Some(a), Some(b)) => *o = a << 4 | b,
            _ => return false,
        }
    }
    true
}

fn fixe<const N: usize>(v: &RawValue) -> Option<Zeroizing<[u8; N]>> {
    let mut o = Zeroizing::new([0; N]);
    de_hex(texte(v)?, &mut *o).then_some(o)
}

fn octets(v: &RawValue) -> Option<Secret> {
    let s = texte(v)?;
    let mut o = Zeroizing::new(vec![0; s.len() / 2]);
    de_hex(s, &mut o).then_some(o)
}

fn uniques(l: &[Ik]) -> bool {
    l.iter().collect::<BTreeSet<_>>().len() == l.len()
}

fn iks(v: &RawValue) -> Option<Vec<Ik>> {
    let l = tableau(v)?.into_iter().map(|x| fixe(x).map(|i| *i));
    l.collect::<Option<Vec<Ik>>>().filter(|l| uniques(l))
}

/// JSON en cours d'écriture, dans un tampon réservé d'avance (aucune réallocation ne laisse de
/// copie d'un secret) et effacé quand il est lâché.
struct Json {
    octets: Zeroizing<Vec<u8>>,
    erreur: Option<Erreur>,
}

impl Json {
    fn nouveau() -> Self {
        Json {
            octets: Zeroizing::new(Vec::with_capacity(JSON_MAX)),
            erreur: None,
        }
    }

    fn brut(&mut self, s: &str) {
        if self.octets.len() + s.len() > JSON_MAX {
            self.erreur.get_or_insert(Erreur::TropGrand);
        } else {
            self.octets.extend_from_slice(s.as_bytes());
        }
    }

    fn texte(&mut self, s: &str) {
        match serde_json::to_string(s) {
            Ok(t) => self.brut(&t),
            Err(_) => self.refuser(Invalide),
        }
    }

    fn hex(&mut self, o: &[u8]) {
        const CHIFFRES: &[u8; 16] = b"0123456789abcdef";
        if self.octets.len() + 2 * o.len() + 2 > JSON_MAX {
            return self.refuser(Erreur::TropGrand);
        }
        self.octets.push(b'"');
        for x in o {
            self.octets.push(CHIFFRES[usize::from(x >> 4)]);
            self.octets.push(CHIFFRES[usize::from(x & 15)]);
        }
        self.octets.push(b'"');
    }

    /// `[a,b,…]`, chaque élément écrit par `un`.
    fn liste<T>(&mut self, l: &[T], mut un: impl FnMut(&mut Self, &T)) {
        self.brut("[");
        for (i, x) in l.iter().enumerate() {
            if i > 0 {
                self.brut(",");
            }
            un(self, x);
        }
        self.brut("]");
    }

    /// `,"nom":[…]`, rien si la liste est vide.
    fn iks(&mut self, nom: &str, l: &[Ik]) {
        if !l.is_empty() {
            self.brut(&format!(",\"{nom}\":"));
            self.liste(l, |j, ik| j.hex(ik));
        }
    }

    fn refuser(&mut self, e: Erreur) {
        self.erreur.get_or_insert(e);
    }

    fn fin(self) -> Result<Zeroizing<Vec<u8>>, Erreur> {
        match self.erreur {
            Some(e) => Err(e),
            None => Ok(self.octets),
        }
    }
}

// ------------------------------------------------------------ coffre privé

/// Liste d'entrées à `id` unique (pass) : contenu fixé hors de la
/// messagerie, gardé tel qu'il a été lu. SECRET.
#[derive(Clone, Default)]
pub struct Liste(Vec<Zeroizing<String>>);

impl Liste {
    /// Entrées (objets JSON) ; refusées si l'une n'a pas d'`id` texte non vide, ou en double.
    pub fn nouvelle(entrees: Vec<Zeroizing<String>>) -> Result<Self, Erreur> {
        let mut ids = BTreeSet::new();
        for e in &entrees {
            let id = objet(e).and_then(|o| o.get("id").and_then(|v| chaine(v)));
            if !id.is_some_and(|id| !id.is_empty() && ids.insert(id)) {
                return Err(Invalide);
            }
        }
        Ok(Liste(entrees))
    }

    pub fn entrees(&self) -> impl Iterator<Item = &str> {
        self.0.iter().map(|e| e.as_str())
    }

    fn lire(v: &RawValue) -> Result<Self, Erreur> {
        let l = tableau(v).ok_or(Illisible)?;
        let l = l.into_iter().map(|e| Zeroizing::new(e.get().to_owned()));
        Self::nouvelle(l.collect()).map_err(|_| Illisible)
    }

    fn ecrire(&self, j: &mut Json) {
        j.liste(&self.0, |j, e| j.brut(e));
    }
}

/// Bouclier d'un contact (D42-196, D42-197). Une personne l'a reconnue, ou il est perdu : à
/// reconfirmer. Jamais effacé en silence.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Bouclier {
    Reconnue(Reconnue),
    Perdu,
}

/// Contact : `pseudo` tel que vu à l'acceptation, `verifie` (en personne : QR scanné ou code de
/// sécurité comparé), `depuis` (jour du serveur). Les champs inconnus d'une version future sont
/// gardés tels quels.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Contact {
    ik: Ik,
    pseudo: String,
    verifie: bool,
    depuis: u32,
    jetable: bool,
    bouclier: Option<Bouclier>,
    parle: Option<Parle>,
    hors: bool,
    /// Son identité existe depuis ce mois (compté à partir de janvier 1970), attesté par le serveur.
    mois: Option<u32>,
    /// Écrits en dernier.
    inconnus: Inconnus,
}

impl Contact {
    const CHAMPS: [&str; 11] = [
        "ik",
        "pseudo",
        "parle",
        "verifie",
        "depuis",
        "jetable",
        "telephone",
        "visage",
        "perdu",
        "hors",
        "mois",
    ];

    pub fn nouveau(ik: Ik, pseudo: String, verifie: bool, depuis: u32) -> Self {
        Contact {
            ik,
            pseudo,
            verifie,
            depuis,
            jetable: false,
            bouclier: None,
            parle: None,
            hors: false,
            mois: None,
            inconnus: Inconnus::default(),
        }
    }

    pub fn avec_parle(self, parle: Parle) -> Self {
        let parle = Some(parle);
        Contact { parle, ..self }
    }

    pub fn avec_mois(self, mois: Option<u32>) -> Self {
        Contact { mois, ..self }
    }

    pub fn mois(&self) -> Option<u32> {
        self.mois
    }

    /// Ce qu'il a signé pour nous ; aucune : il ne se signale pas.
    pub fn parle(&self) -> Option<&Parle> {
        self.parle.as_ref()
    }

    /// Identité jetable ou non (D42-170).
    pub fn marquer(self, jetable: bool) -> Self {
        Contact { jetable, ..self }
    }

    pub fn jetable(&self) -> bool {
        self.jetable
    }

    /// Hors contacts (D42-280) : une discussion par un groupe commun, sans appel, pas encore ajouté.
    pub fn mettre_hors(self, hors: bool) -> Self {
        Contact { hors, ..self }
    }

    pub fn hors(&self) -> bool {
        self.hors
    }

    /// `None` : jamais confirmé.
    pub fn bouclier(&self) -> Option<&Bouclier> {
        self.bouclier.as_ref()
    }

    pub(crate) fn poser(&mut self, bouclier: Option<Bouclier>) {
        self.bouclier = bouclier;
    }

    pub fn ik(&self) -> &Ik {
        &self.ik
    }

    pub fn pseudo(&self) -> &str {
        &self.pseudo
    }

    pub fn verifie(&self) -> bool {
        self.verifie
    }

    pub fn depuis(&self) -> u32 {
        self.depuis
    }

    fn lire(v: &RawValue) -> Option<Self> {
        let o = objet(v.get())?;
        let depuis = nombre(o.get("depuis")?)?;
        if depuis.fract() != 0.0 || !(0.0..=f64::from(u32::MAX)).contains(&depuis) {
            return None;
        }
        let jetable = o.get("jetable");
        let (telephone, visage) = (o.get("telephone"), o.get("visage"));
        let perdu = o.get("perdu");
        let ik = *fixe(o.get("ik")?)?;
        let parle = o.get("parle").map(|v| {
            let p = unb64u(texte(v)?).ok()?;
            Some(Parle::lire(&p.try_into().ok()?))
        });
        let parle = parle.map_or(Some(None), |p| p.map(Some))?;
        let bouclier = match (telephone, visage, perdu) {
            (None, None, None) => None,
            (Some(t), v, None) => {
                let visage = v.map(|v| fixe(v).ok_or(())).transpose().ok()?;
                let r = Reconnue::nouvelle(ik, *fixe(t)?, visage.map(|v| *v))?;
                Some(Bouclier::Reconnue(r))
            }
            (None, None, Some(p)) if booleen(p)? => Some(Bouclier::Perdu),
            _ => return None,
        };
        Some(Contact {
            ik,
            pseudo: chaine(o.get("pseudo")?)?,
            verifie: booleen(o.get("verifie")?)?,
            depuis: depuis as u32,
            jetable: jetable.map_or(Some(false), |v| booleen(v))?,
            bouclier,
            parle,
            hors: o.get("hors").map_or(Some(false), |v| booleen(v))?,
            mois: champ(&o, "mois", |v| {
                nombre(v).filter(|m| m.fract() == 0.0 && (0.0..=f64::from(u32::MAX)).contains(m))
            })
            .ok()?
            .map(|m| m as u32),
            inconnus: Inconnus::de(&o, &Self::CHAMPS),
        })
    }

    fn ecrire(&self, j: &mut Json) {
        j.brut("{\"ik\":");
        j.hex(&self.ik);
        j.brut(",\"pseudo\":");
        j.texte(&self.pseudo);
        j.brut(if self.verifie {
            ",\"verifie\":true,\"depuis\":"
        } else {
            ",\"verifie\":false,\"depuis\":"
        });
        j.brut(&self.depuis.to_string());
        if self.jetable {
            j.brut(",\"jetable\":true");
        }
        match &self.bouclier {
            None => {}
            Some(Bouclier::Perdu) => j.brut(",\"perdu\":true"),
            Some(Bouclier::Reconnue(r)) => {
                j.brut(",\"telephone\":");
                j.hex(&r.telephone);
                if let Some(v) = &r.visage {
                    j.brut(",\"visage\":");
                    j.hex(v);
                }
            }
        }
        if let Some(p) = &self.parle {
            j.brut(",\"parle\":");
            j.texte(&b64u(&p.octets()));
        }
        if self.hors {
            j.brut(",\"hors\":true");
        }
        if let Some(m) = self.mois {
            j.brut(",\"mois\":");
            j.brut(&m.to_string());
        }
        self.inconnus.ecrire(j);
        j.brut("}");
    }
}

/// Ce que la page « Personnes bloquées » montre d'un compte bloqué : nom de compte (`pseudo`) et
/// nom affiché (`nom`) connus au blocage (vides sinon), jour du serveur (`depuis`).
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Bloque {
    pub ik: Ik,
    pub pseudo: String,
    pub nom: String,
    pub depuis: u32,
}

impl Bloque {
    fn lire(v: &RawValue) -> Option<Self> {
        let o = objet(v.get())?;
        let depuis = nombre(o.get("depuis")?)?;
        if o.len() != 4 || depuis.fract() != 0.0 || !(0.0..=f64::from(u32::MAX)).contains(&depuis) {
            return None;
        }
        Some(Bloque {
            ik: *fixe(o.get("ik")?)?,
            pseudo: chaine(o.get("pseudo")?)?,
            nom: chaine(o.get("nom")?)?,
            depuis: depuis as u32,
        })
    }
}

/// Conversation : `ik` de l'autre et `S_conv`. SECRET.
#[derive(Clone)]
pub struct Conversation {
    pub ik: Ik,
    pub s_conv: Zeroizing<[u8; 32]>,
}

/// Champs connus de la racine du coffre privé.
const CHAMPS: [&str; 24] = [
    "v",
    "pass",
    "cle_verifiee",
    "identite",
    "contacts",
    "refuses",
    "bloques",
    "boite",
    "qr",
    "entree",
    "niveau",
    "conversations",
    "appareil",
    "demandes",
    "bloque_par",
    "scannes",
    "categories",
    "bloques_infos",
    "vu_masque",
    "identites",
    "interdits",
    "canaux",
    "age",
    "liens",
];

/// Champs connus d'une identité ajoutée.
const CHAMPS_AJOUTEE: [&str; 23] = [
    "id",
    "sorte",
    "fin",
    "prolongee",
    "pseudo",
    "nom",
    "hors_ligne",
    "identite",
    "contacts",
    "refuses",
    "boite",
    "qr",
    "entree",
    "niveau",
    "conversations",
    "appareil",
    "demandes",
    "bloque_par",
    "scannes",
    "categories",
    "canaux",
    "age",
    "liens",
];

/// Ce qui est propre à une identité ; rien n'en est commun avec une autre. `identite` (graine),
/// `boite` (`s_boite`), `qr`, `conversations`, `appareil` (identité d'appareil exportée) et
/// `demandes` (trousseau) sont des SECRETS.
#[derive(Clone, Default)]
pub struct Jeu {
    pub identite: Option<Zeroizing<[u8; 32]>>,
    pub contacts: Vec<Contact>,
    pub refuses: Vec<Ik>,
    pub boite: Option<Zeroizing<[u8; 32]>>,
    pub qr: Option<Zeroizing<[u8; 16]>>,
    pub entree: Option<Vec<u8>>,
    pub niveau: Option<Niveau>,
    pub conversations: Vec<Conversation>,
    pub appareil: Option<Secret>,
    pub demandes: Option<Secret>,
    /// Comptes qui ont bloqué cette identité (mention « Tu as été bloqué »).
    pub bloque_par: Vec<Ik>,
    /// Ont scanné notre QR, pas encore acceptés ni refusés : la preuve a été jugée, puis le QR changé.
    pub scannes: Vec<Ik>,
    /// Lues par [`Prive::categories`] ; absentes : jamais touchées, les deux automatiques.
    pub categories: Option<Vec<Categorie>>,
    pub canaux: Vec<AuCoffre>,
    /// Attesté par le serveur, vérifié, dit à ses contacts ; une jetable n'en a pas (D42-303).
    pub age: Option<Age>,
    pub liens: Vec<NomLien>,
}

/// Jetable : jusqu'à cette heure (ms UTC).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Duree {
    Fixe,
    Jetable { fin: u64 },
}

/// Nom d'une identité ajoutée : au hasard, propre au coffre, jamais envoyé.
pub type IdIdentite = [u8; 8];

/// Identité ajoutée au compte (conception des identités §3) : une fixe et deux jetables au plus.
#[derive(Clone)]
pub struct Ajoutee {
    pub id: IdIdentite,
    pub duree: Duree,
    /// Jetable prolongée tant de fois ; écrit seulement si ce n'est pas zéro.
    pub prolongee: u8,
    pub pseudo: String,
    pub nom: String,
    /// Écrit seulement si vrai.
    pub hors_ligne: bool,
    pub jeu: Jeu,
    pub inconnus: Inconnus,
}

/// Contenu du coffre privé. Les champs de la messagerie ne sont écrits que s'ils existent (listes : seulement non
/// vides) : un coffre sans eux garde la même forme.
#[derive(Clone, Default)]
pub struct Prive {
    pub pass: Liste,
    /// Mois « AAAA-MM » de la dernière preuve que la personne a sa clé de récupération.
    pub cle_verifiee: Option<String>,
    /// Première identité, écrite à la racine.
    pub premiere: Jeu,
    pub bloques: Vec<Ik>,
    /// Page « Personnes bloquées » : une entrée au plus par `ik` ; un bloqué peut ne pas en avoir (bloqué par une app
    /// ancienne).
    pub bloques_infos: Vec<Bloque>,
    /// Coches « Vu » coupées (D42-168) ; écrit seulement si vrai.
    pub vu_masque: bool,
    pub identites: Vec<Ajoutee>,
    /// Comptes à qui aucune de nos identités n'écrit plus (conception des identités §5.2).
    pub interdits: Vec<Ik>,
    /// Champs inconnus de la racine (version plus récente), réécrits tels quels en dernier.
    pub inconnus: Inconnus,
}

/// Nom et JSON de chaque champ inconnu, tels que lus.
#[derive(Clone, Default, PartialEq, Eq, Debug)]
pub struct Inconnus(Vec<(String, Zeroizing<String>)>);

impl Inconnus {
    fn de(o: &Objet<'_>, connus: &[&str]) -> Self {
        let inconnus = o.iter().filter(|(k, _)| !connus.contains(&k.as_str()));
        let copie = |(k, v): (&String, &&RawValue)| (k.clone(), Zeroizing::new(v.get().to_owned()));
        Inconnus(inconnus.map(copie).collect())
    }

    fn ecrire(&self, j: &mut Json) {
        for (k, v) in &self.0 {
            j.brut(",");
            j.texte(k);
            j.brut(":");
            j.brut(v);
        }
    }
}

/// Mois « AAAA-MM », de 2000 à 2999.
fn mois(s: &str) -> bool {
    let b = s.as_bytes();
    let chiffres = |r: std::ops::Range<usize>| b[r].iter().all(u8::is_ascii_digit);
    b.len() == 7
        && b[0] == b'2'
        && chiffres(1..4)
        && b[4] == b'-'
        && chiffres(5..7)
        && matches!(
            &s[5..],
            "01" | "02" | "03" | "04" | "05" | "06" | "07" | "08" | "09" | "10" | "11" | "12"
        )
}

/// Entrée d'annuaire signée : 1 + 1 à 64 + 32 + 4 + 64 octets.
fn entree(o: &[u8]) -> bool {
    (102..=165).contains(&o.len())
}

fn appareil(o: &[u8]) -> bool {
    (1..=4096).contains(&o.len())
}

/// Trousseau : 2 octets, puis 40 par clé, 255 clés au plus.
fn trousseau(o: &[u8]) -> bool {
    o.len() >= 42 && (o.len() - 2).is_multiple_of(40) && (o.len() - 2) / 40 <= 255
}

const NIVEAUX: [(&str, Niveau); 2] = [
    ("trouvable", Niveau::Trouvable),
    ("introuvable", Niveau::Introuvable),
];

/// Champ absent : `None` ; présent et refusé par `lire` : illisible.
fn champ<T>(
    o: &Objet<'_>,
    k: &str,
    lire: impl FnOnce(&RawValue) -> Option<T>,
) -> Result<Option<T>, Erreur> {
    o.get(k).map(|v| lire(v).ok_or(Illisible)).transpose()
}

impl Jeu {
    fn lire(o: &Objet<'_>) -> Result<Self, Erreur> {
        let conversations = |v: &RawValue| {
            let mut vus = BTreeSet::new();
            let un = |c: &RawValue| {
                let o = objet(c.get()).filter(|o| o.len() == 2)?;
                let ik = *fixe(o.get("ik")?)?;
                let s_conv = fixe(o.get("s_conv")?)?;
                vus.insert(ik).then_some(Conversation { ik, s_conv })
            };
            tableau(v)?.into_iter().map(un).collect::<Option<Vec<_>>>()
        };
        let canaux = |v: &RawValue| {
            let l = tableau(v)?.into_iter().map(canal);
            l.collect::<Option<Vec<_>>>().filter(|l| canaux_uniques(l))
        };
        let contacts = |v: &RawValue| {
            let l = tableau(v)?.into_iter().map(Contact::lire);
            let l = l.collect::<Option<Vec<_>>>()?;
            uniques(&l.iter().map(|c| c.ik).collect::<Vec<_>>()).then_some(l)
        };
        let niveau = |v: &RawValue| {
            let s = texte(v)?;
            NIVEAUX.iter().find(|n| n.0 == s).map(|n| n.1)
        };
        Ok(Jeu {
            identite: champ(o, "identite", fixe)?,
            contacts: champ(o, "contacts", contacts)?.unwrap_or_default(),
            refuses: champ(o, "refuses", iks)?.unwrap_or_default(),
            boite: champ(o, "boite", fixe)?,
            qr: champ(o, "qr", fixe)?,
            entree: champ(o, "entree", |v| {
                octets(v).filter(|e| entree(e)).map(|e| e.to_vec())
            })?,
            niveau: champ(o, "niveau", niveau)?,
            conversations: champ(o, "conversations", conversations)?.unwrap_or_default(),
            appareil: champ(o, "appareil", |v| octets(v).filter(|a| appareil(a)))?,
            demandes: champ(o, "demandes", |v| octets(v).filter(|t| trousseau(t)))?,
            bloque_par: champ(o, "bloque_par", iks)?.unwrap_or_default(),
            scannes: champ(o, "scannes", iks)?.unwrap_or_default(),
            categories: champ(o, "categories", categories::lire)?,
            canaux: champ(o, "canaux", canaux)?.unwrap_or_default(),
            age: champ(o, "age", |v| octets(v)?.as_slice().try_into().ok())?,
            liens: champ(o, "liens", noms_liens::lire)?.unwrap_or_default(),
        })
    }

    /// Contacts et conversations, groupes compris, sauf les bloqués.
    fn discussions(&self, bloques: &[Ik]) -> BTreeSet<Ik> {
        let l = self.contacts.iter().map(|c| c.ik);
        let l = l.chain(self.conversations.iter().map(|c| c.ik));
        l.filter(|ik| !bloques.contains(ik)).collect()
    }

    fn valide(&self) -> bool {
        uniques(&self.contacts.iter().map(|c| c.ik).collect::<Vec<_>>())
            && uniques(&self.refuses)
            && uniques(&self.conversations.iter().map(|c| c.ik).collect::<Vec<_>>())
            && self.entree.as_deref().is_none_or(entree)
            && self.appareil.as_ref().is_none_or(|a| appareil(a))
            && self.demandes.as_ref().is_none_or(|t| trousseau(t))
            && uniques(&self.bloque_par)
            && uniques(&self.scannes)
            && canaux_uniques(&self.canaux)
            && self.categories.as_deref().is_none_or(categories::valides)
            && noms_liens::valides(&self.liens)
    }

    /// Chaque champ précédé d'une virgule ; `bloques` : ceux de la racine, écrits à leur place
    /// d'origine.
    fn ecrire(&self, j: &mut Json, bloques: &[Ik]) {
        if let Some(x) = &self.identite {
            j.brut(",\"identite\":");
            j.hex(&**x);
        }
        if !self.contacts.is_empty() {
            j.brut(",\"contacts\":");
            j.liste(&self.contacts, |j, c| c.ecrire(j));
        }
        j.iks("refuses", &self.refuses);
        j.iks("bloques", bloques);
        if let Some(x) = &self.boite {
            j.brut(",\"boite\":");
            j.hex(&**x);
        }
        if let Some(x) = &self.qr {
            j.brut(",\"qr\":");
            j.hex(&**x);
        }
        if let Some(x) = &self.entree {
            j.brut(",\"entree\":");
            j.hex(x);
        }
        if let Some(n) = self.niveau {
            let nom = NIVEAUX.iter().find(|x| x.1 == n).map_or("", |x| x.0);
            j.brut(&format!(",\"niveau\":\"{nom}\""));
        }
        if !self.conversations.is_empty() {
            j.brut(",\"conversations\":");
            j.liste(&self.conversations, |j, c| {
                j.brut("{\"ik\":");
                j.hex(&c.ik);
                j.brut(",\"s_conv\":");
                j.hex(&*c.s_conv);
                j.brut("}");
            });
        }
        if let Some(x) = &self.appareil {
            j.brut(",\"appareil\":");
            j.hex(x);
        }
        if let Some(x) = &self.demandes {
            j.brut(",\"demandes\":");
            j.hex(x);
        }
        j.iks("bloque_par", &self.bloque_par);
        j.iks("scannes", &self.scannes);
        if let Some(l) = &self.categories {
            categories::ecrire(j, l);
        }
        if !self.canaux.is_empty() {
            j.brut(",\"canaux\":");
            j.liste(&self.canaux, |j, c| {
                j.brut("{\"s\":");
                j.hex(&*c.s);
                j.brut(",\"fondateur\":");
                j.hex(&c.fondateur);
                if let Some(a) = &c.a {
                    j.brut(&format!(",\"rang\":{},\"a\":", a.rang));
                    j.hex(&*a.a);
                }
                j.brut("}");
            });
        }
        if let Some(a) = &self.age {
            j.brut(",\"age\":");
            j.hex(a);
        }
        if !self.liens.is_empty() {
            noms_liens::ecrire(j, &self.liens);
        }
    }
}

/// `{ s, fondateur }`, et `rang`, `a` d'un administrateur.
fn canal(v: &RawValue) -> Option<AuCoffre> {
    let o = objet(v.get())?;
    let a = match o.len() {
        2 => None,
        4 => {
            let rang = nombre(o.get("rang")?)?;
            let juste = rang.fract() == 0.0 && (0.0..=255.0).contains(&rang);
            let a = fixe(o.get("a")?)?;
            Some(SecretAdministrateurs {
                rang: juste.then_some(rang as u8)?,
                a,
            })
        }
        _ => return None,
    };
    Some(AuCoffre {
        s: fixe(o.get("s")?)?,
        fondateur: *fixe(o.get("fondateur")?)?,
        a,
    })
}

fn canaux_uniques(l: &[AuCoffre]) -> bool {
    uniques(&l.iter().map(AuCoffre::id).collect::<Vec<_>>())
}

impl Ajoutee {
    fn lire(v: &RawValue) -> Option<Self> {
        let o = objet(v.get())?;
        let fin = champ(&o, "fin", |v| serde_json::from_str(v.get()).ok()).ok()?;
        Some(Ajoutee {
            id: *fixe(o.get("id")?)?,
            duree: match (texte(o.get("sorte")?)?, fin) {
                ("fixe", None) => Duree::Fixe,
                ("jetable", Some(fin)) => Duree::Jetable { fin },
                _ => return None,
            },
            prolongee: champ(&o, "prolongee", |v| serde_json::from_str(v.get()).ok())
                .ok()?
                .unwrap_or_default(),
            pseudo: chaine(o.get("pseudo")?)?,
            nom: chaine(o.get("nom")?)?,
            hors_ligne: champ(&o, "hors_ligne", booleen).ok()?.unwrap_or_default(),
            jeu: Jeu::lire(&o).ok()?,
            inconnus: Inconnus::de(&o, &CHAMPS_AJOUTEE),
        })
    }

    fn ecrire(&self, j: &mut Json) {
        j.brut("{\"id\":");
        j.hex(&self.id);
        match self.duree {
            Duree::Fixe => j.brut(",\"sorte\":\"fixe\""),
            Duree::Jetable { fin } => j.brut(&format!(",\"sorte\":\"jetable\",\"fin\":{fin}")),
        }
        if self.prolongee > 0 {
            j.brut(&format!(",\"prolongee\":{}", self.prolongee));
        }
        j.brut(",\"pseudo\":");
        j.texte(&self.pseudo);
        j.brut(",\"nom\":");
        j.texte(&self.nom);
        if self.hors_ligne {
            j.brut(",\"hors_ligne\":true");
        }
        self.jeu.ecrire(j, &[]);
        self.inconnus.ecrire(j);
        j.brut("}");
    }
}

/// `id` uniques, une fixe et deux jetables au plus (la création n'en permet qu'une, D42-181), `fin` lisible par le site
/// sans perte.
pub(crate) fn ajoutees(l: &[Ajoutee]) -> bool {
    let fixes = l.iter().filter(|a| a.duree == Duree::Fixe).count();
    fixes <= 1
        && l.len() - fixes <= 2
        && l.iter().map(|a| a.id).collect::<BTreeSet<_>>().len() == l.len()
        && (l.iter()).all(|a| !matches!(a.duree, Duree::Jetable { fin } if fin > VERSION_MAX))
}

impl Prive {
    /// Jeu de l'identité ajoutée `id` ; aucune : la première. Rien : elle n'est plus au coffre.
    pub fn jeu(&self, id: Option<IdIdentite>) -> Option<&Jeu> {
        match id {
            None => Some(&self.premiere),
            Some(id) => self.ajoutee(id).map(|a| &a.jeu),
        }
    }

    pub fn jeu_mut(&mut self, id: Option<IdIdentite>) -> Option<&mut Jeu> {
        match id {
            None => Some(&mut self.premiere),
            Some(id) => (self.identites.iter_mut())
                .find(|a| a.id == id)
                .map(|a| &mut a.jeu),
        }
    }

    pub fn ajoutee(&self, id: IdIdentite) -> Option<&Ajoutee> {
        self.identites.iter().find(|a| a.id == id)
    }

    /// Catégories de l'identité, dans l'ordre choisi, réduites aux discussions qu'elle a encore ;
    /// aucune si elle n'est plus au coffre.
    pub fn categories(&self, id: Option<IdIdentite>) -> Vec<Categorie> {
        let Some(j) = self.jeu(id) else {
            return Vec::new();
        };
        let l = j.categories.clone();
        let mut l = l.unwrap_or_else(categories::par_defaut);
        categories::nettoyer(&mut l, &j.discussions(&self.bloques));
        l
    }

    /// Faux : le geste ne s'applique pas.
    pub(crate) fn changer_categories(
        &mut self,
        id: Option<IdIdentite>,
        geste: &GesteCategorie,
    ) -> bool {
        self.jeu_mut(id).is_some_and(|j| {
            let l = j.categories.get_or_insert_with(categories::par_defaut);
            categories::appliquer(l, geste)
        })
    }

    /// Un contact supprimé ou bloqué, un groupe quitté sortent des catégories.
    pub(crate) fn nettoyer_categories(&mut self) {
        let ajoutees = self.identites.iter_mut().map(|a| &mut a.jeu);
        for j in ajoutees.chain([&mut self.premiere]) {
            let ici = j.discussions(&self.bloques);
            if let Some(l) = &mut j.categories {
                categories::nettoyer(l, &ici);
            }
        }
    }

    /// Lecture stricte ; les champs inconnus de la racine sont gardés, comme sur le site.
    pub fn de_json(json: &[u8]) -> Result<Self, Erreur> {
        let o = racine(json)?;
        let bloques_infos = |v: &RawValue| {
            let l = tableau(v)?.into_iter().map(Bloque::lire);
            let l = l.collect::<Option<Vec<_>>>()?;
            uniques(&l.iter().map(|b| b.ik).collect::<Vec<_>>()).then_some(l)
        };
        let identites = |v: &RawValue| {
            let l = tableau(v)?.into_iter().map(Ajoutee::lire);
            l.collect::<Option<Vec<_>>>().filter(|l| ajoutees(l))
        };
        Ok(Prive {
            pass: match o.get("pass") {
                Some(v) => Liste::lire(v)?,
                None => Liste::default(),
            },
            cle_verifiee: champ(&o, "cle_verifiee", |v| chaine(v).filter(|s| mois(s)))?,
            premiere: Jeu::lire(&o)?,
            bloques: champ(&o, "bloques", iks)?.unwrap_or_default(),
            bloques_infos: champ(&o, "bloques_infos", bloques_infos)?.unwrap_or_default(),
            vu_masque: champ(&o, "vu_masque", booleen)?.unwrap_or_default(),
            identites: champ(&o, "identites", identites)?.unwrap_or_default(),
            interdits: champ(&o, "interdits", iks)?.unwrap_or_default(),
            inconnus: Inconnus::de(&o, &CHAMPS),
        })
    }

    /// JSON du coffre, dans l'ordre du site, octet pour octet.
    pub fn en_json(&self) -> Result<Zeroizing<Vec<u8>>, Erreur> {
        let iks_infos: Vec<Ik> = self.bloques_infos.iter().map(|b| b.ik).collect();
        let valide = self.cle_verifiee.as_deref().is_none_or(mois)
            && self.premiere.valide()
            && uniques(&self.bloques)
            && uniques(&iks_infos)
            && ajoutees(&self.identites)
            && self.identites.iter().all(|a| a.jeu.valide())
            && uniques(&self.interdits);
        if !valide {
            return Err(Invalide);
        }
        let mut j = Json::nouveau();
        j.brut("{\"v\":1");
        if !self.pass.0.is_empty() {
            j.brut(",\"pass\":");
            self.pass.ecrire(&mut j);
        }
        if let Some(m) = &self.cle_verifiee {
            j.brut(",\"cle_verifiee\":");
            j.texte(m);
        }
        self.premiere.ecrire(&mut j, &self.bloques);
        if !self.bloques_infos.is_empty() {
            j.brut(",\"bloques_infos\":");
            j.liste(&self.bloques_infos, |j, b| {
                j.brut("{\"ik\":");
                j.hex(&b.ik);
                j.brut(",\"pseudo\":");
                j.texte(&b.pseudo);
                j.brut(",\"nom\":");
                j.texte(&b.nom);
                j.brut(&format!(",\"depuis\":{}}}", b.depuis));
            });
        }
        if self.vu_masque {
            j.brut(",\"vu_masque\":true");
        }
        if !self.identites.is_empty() {
            j.brut(",\"identites\":");
            j.liste(&self.identites, |j, a| a.ecrire(j));
        }
        j.iks("interdits", &self.interdits);
        self.inconnus.ecrire(&mut j);
        j.brut("}");
        j.fin()
    }
}

// ------------------------------------------------------------ coffre de profil

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Langue {
    Fr,
    En,
}

/// Thème choisi ; absent : celui de l'appareil.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Theme {
    Clair,
    Sombre,
}

/// Verrou d'ouverture ; absent du coffre : actif, 15 min dans les apps (5 min sur le site). Un délai hors de
/// [`DELAIS_VERROU`] (version future) se lit et s'écrit comme ce défaut.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Verrou {
    pub actif: bool,
    pub delai: u32,
}

impl Verrou {
    pub const DEFAUT: Verrou = Verrou {
        actif: true,
        delai: 900_000,
    };

    fn connu(self) -> Verrou {
        if DELAIS_VERROU.contains(&self.delai) {
            self
        } else {
            Self::DEFAUT
        }
    }
}

/// Photo d'une identité ajoutée ([`PHOTO_AJOUTEE_MAX`] octets au plus) ; `id` : [`Ajoutee::id`].
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct PhotoAjoutee {
    pub id: [u8; 8],
    pub photo: Vec<u8>,
    /// Comme [`Profil::vignette`], de cette identité seule.
    pub vignette: Option<Vec<u8>>,
}

/// Le téléphone tel que l'app le déclare au site (conception du compte par passkey §3.7) : ni prouvé,
/// ni utilisé pour autoriser quoi que ce soit.
#[derive(Clone, PartialEq, Eq, Debug, Default)]
pub struct Telephone {
    pub marque: Option<String>,
    pub modele: Option<String>,
    pub systeme: Option<String>,
    pub app: Option<String>,
    /// Dernière ouverture, en minutes depuis 1970, à l'heure du serveur.
    pub vu: Option<u64>,
}

/// Caractères visibles ASCII, espaces simples à l'intérieur : moins que ce que le site accepte, et
/// tout ce que disent les systèmes. Un autre texte est ignoré.
fn lisible(s: &str, max: usize) -> Option<String> {
    let mot = |m: &str| !m.is_empty() && m.bytes().all(|b| b.is_ascii_graphic());
    (s.len() <= max && s.split(' ').all(mot)).then(|| s.to_owned())
}

const MINUTES_JOUR: u64 = 1440;

/// « AAAA-MM-JJThh:mmZ ».
fn minute(s: &str) -> Option<u64> {
    let (jour, reste) = s.split_once('T')?;
    let (h, m) = reste.strip_suffix('Z')?.split_once(':')?;
    let deux = |x: &str, max: u64| {
        let ok = x.len() == 2 && x.bytes().all(|b| b.is_ascii_digit());
        x.parse::<u64>().ok().filter(|n| ok && *n < max)
    };
    Some(u64::from(jour_iso(jour)?) * MINUTES_JOUR + deux(h, 24)? * 60 + deux(m, 60)?)
}

impl Telephone {
    /// Ce que le système dit du téléphone, et la version de l'app.
    pub fn declare(marque: &str, modele: &str, systeme: &str, app: &str) -> Self {
        Self {
            marque: lisible(marque, 40),
            modele: lisible(modele, 60),
            systeme: lisible(systeme, 40),
            app: lisible(app, 20),
            vu: None,
        }
    }

    /// `None` : rien de lisible.
    fn lire(v: &RawValue) -> Option<Self> {
        let o = objet(v.get())?;
        let de = |k: &str| o.get(k).and_then(|v| chaine(v)).unwrap_or_default();
        let t = Self {
            vu: minute(&de("vu")),
            ..Self::declare(&de("marque"), &de("modele"), &de("systeme"), &de("app"))
        };
        (t != Self::default()).then_some(t)
    }

    fn ecrire(&self, j: &mut Json) {
        let vu = self.vu.map(|m| {
            let (jour, m) = (m / MINUTES_JOUR, m % MINUTES_JOUR);
            format!("{}T{:02}:{:02}Z", date_iso(jour), m / 60, m % 60)
        });
        let mut debut = '{';
        for (k, x) in [
            ("marque", &self.marque),
            ("modele", &self.modele),
            ("systeme", &self.systeme),
            ("app", &self.app),
            ("vu", &vu),
        ] {
            if let Some(x) = x {
                j.brut(&format!("{debut}\"{k}\":"));
                j.texte(x);
                debut = ',';
            }
        }
        j.brut(if debut == '{' { "{}" } else { "}" });
    }
}

/// Mois « AAAA-MM » de cette heure du serveur (ms).
pub fn mois_de(maintenant: u64) -> String {
    let mut date = date_iso(maintenant / JOUR);
    date.truncate(7);
    date
}

/// Contenu du coffre de profil : pseudo, photo, langue, réglages, pass, photos des identités
/// ajoutées, téléphone ; rien de secret.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Profil {
    pub pseudo: String,
    pub photo: Option<Vec<u8>>,
    pub langue: Langue,
    pub theme: Option<Theme>,
    pub verrou: Option<Verrou>,
    pub pass: Option<String>,
    /// Mois « AAAA-MM » où la clé de récupération a été prouvée pour la dernière fois.
    pub cle_verifiee: Option<String>,
    /// Écrites seulement s'il y en a.
    pub identites: Vec<PhotoAjoutee>,
    pub telephone: Option<Telephone>,
    /// Photo en petit, montrée dans nos demandes et envoyée à nos contacts (D42-253).
    pub vignette: Option<Vec<u8>>,
    /// Champs inconnus de la racine, réécrits tels quels en dernier.
    pub inconnus: Inconnus,
}

const CHAMPS_PROFIL: [&str; 10] = [
    "v",
    "pseudo",
    "photo",
    "langue",
    "reglages",
    "pass",
    "cle_verifiee",
    "identites",
    "telephone",
    "vignette",
];

/// Vignette lue ; hors des règles : ignorée.
fn vignette(o: &Objet) -> Option<Vec<u8>> {
    let v = unb64u(texte(o.get("vignette")?)?).ok()?;
    vignette_valide(&v).then_some(v)
}

const LANGUES: [(&str, Langue); 2] = [("fr", Langue::Fr), ("en", Langue::En)];
const THEMES: [(&str, Theme); 2] = [("light", Theme::Clair), ("dark", Theme::Sombre)];

fn photos_uniques(l: &[PhotoAjoutee]) -> bool {
    l.iter().map(|p| p.id).collect::<BTreeSet<_>>().len() == l.len()
}

fn nul(v: &RawValue) -> bool {
    v.get() == "null"
}

impl Profil {
    /// Profil d'un compte neuf.
    pub fn nouveau(pseudo: String, langue: Langue) -> Self {
        Self {
            pseudo,
            photo: None,
            langue,
            theme: None,
            verrou: None,
            pass: None,
            cle_verifiee: None,
            identites: Vec::new(),
            telephone: None,
            vignette: None,
            inconnus: Inconnus::default(),
        }
    }

    /// Champs facultatifs absents : valeurs par défaut ; champs inconnus de la racine gardés,
    /// ceux de `reglages` ignorés.
    pub fn de_json(json: &[u8]) -> Result<Self, Erreur> {
        let o = racine(json)?;
        let pseudo = o.get("pseudo").and_then(|v| chaine(v));
        let pseudo = pseudo.filter(|p| !p.is_empty()).ok_or(Illisible)?;
        let langue = o.get("langue").and_then(|v| texte(v));
        let langue = langue.and_then(|s| LANGUES.iter().find(|l| l.0 == s));
        let photo = match o.get("photo").filter(|v| !nul(v)) {
            Some(v) => {
                let p = texte(v).and_then(|s| unb64u(s).ok());
                Some(p.filter(|p| p.len() <= PHOTO_MAX).ok_or(Illisible)?)
            }
            None => None,
        };
        let r = match o.get("reglages") {
            Some(v) => objet(v.get()).ok_or(Illisible)?,
            None => Objet::new(),
        };
        if r.get("proposer_profil")
            .is_some_and(|v| booleen(v).is_none())
        {
            return Err(Illisible);
        }
        let theme = match r.get("theme") {
            Some(v) => {
                let s = chaine(v).ok_or(Illisible)?;
                THEMES.iter().find(|t| t.0 == s).map(|t| t.1)
            }
            None => None,
        };
        let verrou = |v: &RawValue| {
            let o = objet(v.get())?;
            let delai = nombre(o.get("delai")?)?;
            let actif = booleen(o.get("actif")?)?;
            let connu = DELAIS_VERROU.iter().find(|d| f64::from(**d) == delai);
            Some(connu.map_or(Verrou::DEFAUT, |d| Verrou { actif, delai: *d }))
        };
        let verrou = r.get("verrou").map(|v| verrou(v).ok_or(Illisible));
        let pass = match o.get("pass").filter(|v| !nul(v)) {
            Some(v) => Some(chaine(v).ok_or(Illisible)?),
            None => None,
        };
        let identites = |v: &RawValue| {
            let une = |v: &RawValue| {
                let o = objet(v.get())?;
                Some(PhotoAjoutee {
                    id: *fixe(o.get("id")?)?,
                    photo: unb64u(texte(o.get("photo")?)?).ok()?,
                    vignette: vignette(&o),
                })
            };
            let l = tableau(v)?.into_iter().map(une);
            let l = l.collect::<Option<Vec<_>>>()?;
            (photos_uniques(&l) && l.iter().all(|p| p.photo.len() <= PHOTO_AJOUTEE_MAX))
                .then_some(l)
        };
        Ok(Profil {
            pseudo,
            photo,
            langue: langue.ok_or(Illisible)?.1,
            theme,
            verrou: verrou.transpose()?,
            pass,
            cle_verifiee: (o.get("cle_verifiee"))
                .and_then(|v| chaine(v))
                .filter(|s| mois(s)),
            identites: champ(&o, "identites", identites)?.unwrap_or_default(),
            telephone: o.get("telephone").and_then(|v| Telephone::lire(v)),
            vignette: vignette(&o),
            inconnus: Inconnus::de(&o, &CHAMPS_PROFIL),
        })
    }

    /// La clé de récupération est à retaper : six mois depuis la dernière fois (D42-35).
    pub fn cle_a_verifier(&self, maintenant: u64) -> bool {
        let rang = |m: &str| {
            let (a, m) = m.split_once('-')?;
            Some(a.parse::<u32>().ok()? * 12 + m.parse::<u32>().ok()?)
        };
        let depuis = self.cle_verifiee.as_deref().and_then(rang);
        let ici = rang(&mois_de(maintenant));
        depuis.zip(ici).is_some_and(|(d, i)| i >= d + 6)
    }

    /// JSON du coffre : `v`, `pseudo`, `photo`, `langue`, `reglages`, `pass`, puis `cle_verifiee`,
    /// `identites`, `telephone`, `vignette` et les champs inconnus s'il y en a.
    pub fn en_json(&self) -> Result<Zeroizing<Vec<u8>>, Erreur> {
        let mois_faux = self.cle_verifiee.as_deref().is_some_and(|m| !mois(m));
        if self.pseudo.is_empty() || !photos_uniques(&self.identites) || mois_faux {
            return Err(Invalide);
        }
        let ajoutee_trop_grande = |p: &PhotoAjoutee| p.photo.len() > PHOTO_AJOUTEE_MAX;
        let ajoutees = self.identites.iter().map(|p| &p.vignette);
        let mut vignettes = ajoutees.chain([&self.vignette]).flatten();
        if !vignettes.all(|v| vignette_valide(v)) {
            return Err(Erreur::Vignette);
        }
        if self.photo.as_ref().is_some_and(|p| p.len() > PHOTO_MAX)
            || self.identites.iter().any(ajoutee_trop_grande)
        {
            return Err(Erreur::PhotoTropGrande);
        }
        let mut j = Json::nouveau();
        j.brut("{\"v\":1,\"pseudo\":");
        j.texte(&self.pseudo);
        j.brut(",\"photo\":");
        match &self.photo {
            Some(p) => j.texte(&b64u(p)),
            None => j.brut("null"),
        }
        let langue = LANGUES
            .iter()
            .find(|l| l.1 == self.langue)
            .map_or("", |l| l.0);
        // `proposer_profil` : plus de réglage, toujours écrit vrai (forme du coffre inchangée).
        j.brut(&format!(
            ",\"langue\":\"{langue}\",\"reglages\":{{\"proposer_profil\":true"
        ));
        if let Some(t) = self.theme {
            let nom = THEMES.iter().find(|x| x.1 == t).map_or("", |x| x.0);
            j.brut(&format!(",\"theme\":\"{nom}\""));
        }
        if let Some(v) = self.verrou.map(Verrou::connu) {
            j.brut(&format!(
                ",\"verrou\":{{\"actif\":{},\"delai\":{}}}",
                v.actif, v.delai
            ));
        }
        j.brut("},\"pass\":");
        match &self.pass {
            Some(p) => j.texte(p),
            None => j.brut("null"),
        }
        if let Some(m) = &self.cle_verifiee {
            j.brut(",\"cle_verifiee\":");
            j.texte(m);
        }
        if !self.identites.is_empty() {
            j.brut(",\"identites\":");
            j.liste(&self.identites, |j, p| {
                j.brut("{\"id\":");
                j.hex(&p.id);
                j.brut(",\"photo\":");
                j.texte(&b64u(&p.photo));
                if let Some(v) = &p.vignette {
                    j.brut(",\"vignette\":");
                    j.texte(&b64u(v));
                }
                j.brut("}");
            });
        }
        if let Some(t) = &self.telephone {
            j.brut(",\"telephone\":");
            t.ecrire(&mut j);
        }
        if let Some(v) = &self.vignette {
            j.brut(",\"vignette\":");
            j.texte(&b64u(v));
        }
        self.inconnus.ecrire(&mut j);
        j.brut("}");
        j.fin()
    }
}
