//! La tête : le compte ouvert sur ce téléphone, ses clés, la machine du moteur, et ce qu'attend l'écran.
//!
//! Un événement entre ([`Tete::traiter`]), les actions sortent, à faire dans l'ordre. Ce qui suit un
//! rangement attend sa réponse : le moteur ne la reçoit qu'une fois les octets sur le disque.
use crate::appels::{self, Appels};
use crate::attente::{self, Accueil, Attente as Gestes};
use crate::cachees::{self, Cachees};
use crate::coffret::{Cle, Coffret, tirer};
use crate::depart::{self, CONNEXIONS, DEPART, Depart, Pas};
use crate::flux::{Flot, Lien, Recue, Rep, avancer};
use crate::pieces::{Joint, Piece, sobre};
use crate::porte::{self, Attente, Entre, Mot, Passage, Reglage, Sans};
use crate::trame::{Recu, Secret, Sortie};
use crate::vues::{self, Groupes};
use serde_json::{Value, json};
use shhdrop_core::cles::{self, Enveloppe, ouvrir_contenu, sceller_contenu};
use shhdrop_core::compte::{cle_prive, cle_profil};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::kdf::sha256;
use shhdrop_messagerie::annuaire::{self, Corps as CorpsHttp, Methode, Niveau, Requete};
use shhdrop_messagerie::app::{self, Action, App, Evenement, Moment, Ouverture, Soi};
use shhdrop_messagerie::appels as appels_moteur;
use shhdrop_messagerie::canaux::{Evenement as K, Geste};
use shhdrop_messagerie::coffres::{
    self, Coffre, Echec, Ecrit, ErreurEcriture, IdIdentite, Lu, NomLien, Sorte, Telephone, Verrou,
    clair, decouper, donnees_authentifiees, json_du_clair, mois_de,
};
use shhdrop_messagerie::contacts::{self, DemandeRecue};
use shhdrop_messagerie::contrats::Micro;
use shhdrop_messagerie::conversations;
use shhdrop_messagerie::conversations::liens::Evenement as L;
use shhdrop_messagerie::discussions::{
    self, Acte, Corps, Invite, NOTES, Neuf, PETIT_MAX, Rangement, TAILLE_MAX,
};
use shhdrop_messagerie::fichiers::{Original, Quoi, Reponse as RepFichier, Transfert};
use shhdrop_messagerie::inscription::Inscription;
use shhdrop_messagerie::preuve::Reconnue;
use shhdrop_messagerie::session::{Ordre, Veille, refusee};
use shhdrop_messagerie::{Ik, Issue, compte, hasard, hors_ligne, profil, suppression};
use shhdrop_salon::traces::photo_sobre;
use shhdrop_salon::{GesteGroupe, Minuteur, Motif, SortePiece, lire_lien, nettoyer_nom_salon};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use zeroize::Zeroizing;

mod moments;

type C = contacts::Evenement;
type D = discussions::Evenement;
type V = conversations::Evenement;
type Id = [u8; 16];

/// Noms des enregistrements lisibles compte fermé ; tout le reste est sous la clé du contenu.
const COMPTE: &str = "compte";
const ANCRE: &str = "ancre";
const VEILLE: &str = "veille";

const MINUTE: u64 = 60_000;
/// Demandes reçues, app à l'écran.
const RELEVE: u64 = MINUTE;
/// État du compte, app ouverte.
const ETAT: u64 = 15 * MINUTE;
/// La vue entière se refait au plus une fois dans ce temps (ms) quand les événements se suivent : 2 ms de calcul à 900 contacts.
const VUE: u64 = 50;
/// Ouverture ratée, avant de la refaire.
const REFAIRE: u64 = 5_000;
const REFAIRE_MAX: u64 = 60_000;
/// Réglages de cet appareil, tenus par l'écran.
const LOCAL_MAX: usize = 1 << 20;
/// Pièce rendue d'un coup à l'écran ; au-delà, elle ne s'ouvre pas dans l'app.
const PIECE_MAX: u64 = 32 << 20;

/// Ce téléphone connaît ce compte ; gardé sous la clé `veille`.
struct Compte {
    h: [u8; 16],
    pseudo: String,
    /// Clé du contenu, scellée par celle du compte.
    contenu: Enveloppe,
    passkey: Option<(Vec<u8>, Vec<Enveloppe>)>,
    verrou: Verrou,
}

impl Compte {
    fn en_octets(&self, session: Option<&Zeroizing<String>>) -> Secret {
        let (id, l) = self
            .passkey
            .as_ref()
            .map_or((None, &[][..]), |(id, l)| (Some(b64u(id)), l));
        let l: Vec<_> = l.iter().map(|e| b64u(e)).collect();
        let v = json!({ "h": b64u(&self.h), "pseudo": self.pseudo, "session": session.map(|s| &**s),
            "contenu": b64u(&self.contenu), "passkey": id, "enveloppes": l,
            "verrou": [self.verrou.actif, self.verrou.delai] });
        Zeroizing::new(v.to_string().into_bytes())
    }

    fn lire(o: &[u8]) -> Option<(Self, Option<Zeroizing<String>>)> {
        let v: Value = serde_json::from_slice(o).ok()?;
        let de = |v: &Value| unb64u(v.as_str()?).ok();
        let enveloppes = v["enveloppes"].as_array()?.iter();
        let enveloppes = enveloppes.map(|e| de(e)?.try_into().ok());
        let enveloppes = enveloppes.collect::<Option<Vec<_>>>()?;
        let compte = Self {
            h: de(&v["h"])?.try_into().ok()?,
            pseudo: v["pseudo"].as_str()?.to_owned(),
            contenu: de(&v["contenu"])?.try_into().ok()?,
            passkey: de(&v["passkey"]).map(|id| (id, enveloppes)),
            verrou: Verrou {
                actif: v["verrou"][0].as_bool()?,
                delai: v["verrou"][1].as_u64()?.try_into().ok()?,
            },
        };
        let session = v["session"].as_str().map(|s| Zeroizing::new(s.to_owned()));
        Some((compte, session))
    }
}

/// Réponse attendue par la machine du moteur.
enum Pour {
    Requete(u64),
    Lire(Sorte, u64),
    Ecrire(Sorte, u64, u64, Vec<u8>),
    Retenir(Sorte, u64),
    Appareil(u64),
    Jetons(u64),
    Depart(u64),
    Boite(u64, Id, Option<u64>),
    /// Vrai : des messages s'effacent, leurs pièces avec.
    Fil(u64, bool),
    Signature(u64),
    /// Segment d'une pièce à lire : elle, et où il commence.
    Segment(u64, Piece, u64),
    SegmentEcrit(u64),
    Original(u64),
    SegmentHttp(u64),
    MomentLu(u64),
    MomentHttp(u64),
    /// Code des discussions cachées, compté avant d'être essayé.
    Code(u64, Zeroizing<String>),
    Geste(u64),
    /// Rangement que personne n'attend.
    Rien,
}

/// Demande faite à la machine, et à qui la rendre.
enum Demande {
    Ecran(u64),
    /// Moment public : sa réponse, ou ce qui se regarde.
    Moment(u64),
    Publier(u64),
    Ouvrir,
    Relever,
    /// Recherche d'un compte, puis demande de contact avec ce message.
    Ajouter(u64, String, bool),
    /// Création d'un groupe ou d'un canal ; ceux déjà là, pour reconnaître le nouveau.
    Creer(u64, BTreeSet<Ik>),
    /// Pièce copiée ici, puis message : la pièce appartient à personne jusque-là.
    Joindre(u64, Ik, Id),
    /// Lien de groupe en création : le nom à lui donner, ses jours.
    Lier(u64, String, u16),
    /// Ouverture d'une identité ajoutée.
    Identite(IdIdentite),
    /// Identité remise en ligne, ou non : elle s'ouvre aussitôt.
    EnLigne(u64),
    /// Identité à créer : elle devient celle de l'écran.
    Nouvelle(u64),
    /// Rien à en dire.
    Muette,
}

impl Demande {
    /// La demande de l'écran qu'elle sert.
    fn ecran(&self) -> Option<u64> {
        match self {
            Demande::Ecran(n)
            | Demande::Moment(n)
            | Demande::Publier(n)
            | Demande::Ajouter(n, ..)
            | Demande::Creer(n, _)
            | Demande::Joindre(n, ..)
            | Demande::Nouvelle(n)
            | Demande::EnLigne(n)
            | Demande::Lier(n, ..) => Some(*n),
            _ => None,
        }
    }
}

/// Fin d'une cérémonie.
enum Fini {
    Rien,
    Libre(u64, Option<Inscription>, Result<bool, Mot>),
    Creee(u64, Inscription, Result<Zeroizing<String>, Mot>),
    Inscrite(u64, Option<Inscription>, Result<Entre, Mot>),
    Passee(u64, Result<Passage, Mot>),
    Code(u64, Option<Attente>, Result<Entre, Mot>),
    Installee(u64, bool, Result<Box<Installe>, Mot>),
    /// Passkey rouverte sans réseau.
    Deverrouillee(u64, Result<Cle, Mot>),
    Passkey(Option<u64>, Result<(Vec<u8>, Vec<Enveloppe>), Mot>),
    Cle(u64, Result<(Zeroizing<String>, bool), Mot>),
    CodeDonne(u64, Result<(String, u64), Mot>),
    Supprime(u64, Result<(), Mot>),
    Copiee(u64, Ik, Id, Result<Neuf, Mot>, u8),
    /// Vrai : l'original est à sa place, le message peut repartir.
    Retrouve(u64, Ik, Id, bool),
    Ouverte(u64, Option<Secret>),
    /// Énoncé signé par la clé de puce d'une identité ajoutée : la clé, la signature.
    Signee(u64, Option<([u8; 65], Vec<u8>)>),
    /// Preuve anti-robot pour demander à entrer par ce lien de groupe.
    Prouve(u64, Zeroizing<[u8; 16]>, Result<Vec<u8>, Mot>),
    Etat(Option<Recue>),
    Partie(Option<u64>),
}

struct Installe {
    compte: Compte,
    k_veille: Cle,
    k_contenu: Cle,
    k_compte: Cle,
    /// Étiquettes effacées, quand ce n'était pas le compte ouvert ici.
    autre: Option<Vec<String>>,
}

/// Ce que la tête tient d'une identité du compte, à part de toutes les autres.
#[derive(Default)]
struct Tenue {
    /// Rang de ses connexions ; 0 : la première identité.
    rang: u64,
    /// Identité ajoutée : ses enregistrements tels que sur le disque, pour la rouvrir sans tout relire.
    reserve: BTreeMap<String, Secret>,
    /// Hors ligne, sa clé de demandes est renouvelée une fois par ouverture du compte.
    renouvelee: bool,
    /// Lignes de discussion gardées, pour effacer toutes celles d'une personne.
    noms: BTreeSet<String>,
    /// Pièces copiées que leur message ne nomme pas encore.
    copiees: BTreeSet<(Ik, Id)>,
    recues: Vec<DemandeRecue>,
    moments: moments::Moments,
    /// Brouillons, favoris, catégories : l'écran les lit, pas la tête.
    local: Option<Secret>,
    cachees: Cachees,
    gestes: Gestes,
    a_montrer: BTreeSet<Ik>,
    /// Fiches des groupes où nous sommes, relues seulement quand elles changent.
    groupes: Groupes,
    /// Canal dont l'écran montre les membres.
    membres_voulus: Option<Ik>,
    en_route: BTreeSet<Ik>,
    /// Discussions que l'écran regarde.
    regardes: BTreeMap<Ik, vues::Fenetre>,
}

impl Tenue {
    /// Enregistrement gardé sous ce nom ; les autres sont au moteur.
    fn relire(&mut self, nom: &str, o: Secret) {
        match nom {
            "local" => self.local = Some(o),
            "cachees" => self.cachees = Cachees::lire(&o).unwrap_or_default(),
            _ if nom.starts_with("g/") => self.gestes.relire(nom, o),
            _ if nom.starts_with("f/") => {
                self.noms.insert(nom.to_owned());
            }
            _ => {}
        }
    }
}

/// Ce que l'appareil garde d'une identité ajoutée, déchiffré : l'état de l'appareil, les conversations, les discussions.
type Reprise = (
    Option<Secret>,
    Vec<conversations::Enregistrement>,
    Vec<discussions::Enregistrement>,
);

pub struct Tete {
    lien: Lien,
    reglage: Reglage,
    telephone: Telephone,
    demarrage: Option<String>,
    date_ms: Option<u64>,
    flots: Vec<(Soi, Flot<Fini>)>,
    /// Une cérémonie de la personne à la fois.
    occupe: bool,

    compte: Option<Compte>,
    k_veille: Option<Cle>,
    k_contenu: Option<Cle>,
    k_compte: Option<Cle>,
    veille: Veille,
    /// Le serveur a déjà répondu à ce compte sur ce téléphone.
    joint: bool,
    /// Compte supprimé, dont les derniers messages partent encore.
    depart: Option<Depart>,
    ancre: Option<Secret>,
    session_finie: bool,
    /// Le serveur vient de dire que ce compte n'existe plus.
    absent: bool,
    /// Dit par la dernière connexion.
    banni: Option<porte::Banni>,
    verrouille: bool,
    /// App quittée à cette heure.
    partie: Option<u64>,
    inscription: Option<Inscription>,
    attente: Option<Attente>,

    /// Enregistrements du disque, scellés, jusqu'à l'ouverture de la machine.
    gardes: Vec<(String, Secret)>,
    app: Option<App>,
    /// Identité pour qui la tête travaille ; la première entre deux événements.
    soi: Soi,
    /// Celle que l'écran montre.
    vue: Soi,
    ici: Tenue,
    autres: BTreeMap<Soi, Tenue>,
    /// Rangs déjà donnés.
    rangs: u64,
    attendus: BTreeMap<u64, (Soi, Pour)>,
    demandes: BTreeMap<u64, Demande>,
    file: VecDeque<Evenement>,
    /// Demandes qui veulent une ouverture finie.
    retenus: VecDeque<(Soi, u64, Evenement)>,
    versions: BTreeMap<Id, u64>,
    /// Dernier coffre scellé lu ou écrit, et son numéro.
    coffres: [(u64, Vec<u8>); 2],
    ouverte: bool,
    /// Réponses à l'écran, dites après la vue qu'elles ont changée.
    fins: Vec<Value>,
    /// Réglages de l'écran, pour toutes les identités.
    reglages: Option<Secret>,
    appels: Appels,

    reveil_app: Option<u64>,
    a_ouvrir: Option<u64>,
    essais: u64,
    a_relever: Option<u64>,
    a_verifier: Option<u64>,
    /// Un geste tenté depuis trop longtemps se dit gardé.
    a_dire: Option<u64>,

    ecart_dit: u64,
    montre: [u8; 32],
    porte: &'static str,
    /// Heure à partir de laquelle la vue se refait pour un simple événement.
    vue_a: u64,
    vue_due: bool,
    reveil: Option<u64>,
}

/// Ce que le compte ouvert garde sous la clé `veille`, à effacer.
pub fn du_compte(c: &Coffret) -> impl Iterator<Item = (String, Option<Secret>)> + use<'_> {
    [COMPTE, ANCRE, VEILLE]
        .map(|x| (c.range(x), None))
        .into_iter()
}

/// Ce que les identités ont en commun : le coffre, et elles-mêmes.
fn partage(e: &C) -> bool {
    matches!(
        e,
        C::Debloquer { .. }
            | C::MasquerVu { .. }
            | C::CreerIdentite { .. }
            | C::OuvrirIdentite { .. }
            | C::SupprimerIdentite { .. }
            | C::HorsLigne { .. }
            | C::ProlongerIdentite { .. }
    )
}

fn rang(s: Sorte) -> usize {
    match s {
        Sorte::Profil => 0,
        Sorte::Prive => 1,
    }
}

fn route(s: Sorte) -> String {
    let nom = ["profile", "private"][rang(s)];
    format!("account/vault/{nom}")
}

fn cle_coffre(s: Sorte, k: &Cle) -> Cle {
    match s {
        Sorte::Profil => cle_profil(k),
        Sorte::Prive => cle_prive(k),
    }
}

fn ouvrir_coffre(s: Sorte, k: &Cle, h: &[u8; 16], version: u64, blob: &[u8]) -> Option<Secret> {
    let ad = donnees_authentifiees(s, h, version).ok()?;
    let (nonce, c) = decouper(s, blob, version).ok()?;
    let mut clair = Zeroizing::new(Vec::with_capacity(c.len()));
    let aes = shhdrop_core::aes::CleAes::new(&cle_coffre(s, k));
    aes.ouvrir(&nonce, &ad, c, &mut clair).ok()?;
    json_du_clair(&clair).ok()
}

fn sceller_coffre(s: Sorte, k: &Cle, h: &[u8; 16], version: u64, json: &[u8]) -> Option<Vec<u8>> {
    let ad = donnees_authentifiees(s, h, version).ok()?;
    let c = cles::sceller(&hasard(), cle_coffre(s, k), &ad, &clair(json).ok()?).ok()?;
    let (nonce, c) = c.split_first_chunk()?;
    coffres::sceller(s, version, nonce, c).ok()
}

fn de_l_etiquette(nom: &str, etiquette: &str) -> bool {
    nom.split('.').next() == Some(etiquette)
}

fn cle_de(o: Option<Secret>) -> Option<Cle> {
    let o = o?;
    let mut k = Cle::default();
    (o.len() == 32).then(|| k.copy_from_slice(&o))?;
    Some(k)
}

/// Nom de compte tiré au hasard, sans lettres qui se confondent : il ne dit rien de la personne.
fn nom_de_compte() -> Option<String> {
    const LETTRES: &[u8; 32] = b"abcdefghijkmnpqrstuvwxyz23456789";
    let mut o = [0u8; 10];
    getrandom::fill(&mut o).ok()?;
    Some(
        o[..10]
            .iter()
            .map(|x| char::from(LETTRES[usize::from(x % 32)]))
            .collect(),
    )
}

/// Ligne de discussion gardée sous ce nom.
fn ligne(nom: &str, octets: Secret) -> Option<discussions::Enregistrement> {
    let (ik, cle) = nom.strip_prefix("f/")?.split_once('/')?;
    let (ik, cle) = (self::octets(Some(ik))?, cle.parse().ok());
    Some(discussions::Enregistrement { ik, cle, octets })
}

fn octets<const N: usize>(s: Option<&str>) -> Option<[u8; N]> {
    unb64u(s?).ok()?.try_into().ok()
}

fn rep_http(r: Option<Recue>) -> RepFichier {
    let (statut, octets) = r.map_or((None, Vec::new()), |r| (Some(r.statut), r.corps));
    RepFichier::Http { statut, octets }
}

fn mot_contact(e: &contacts::Erreur) -> Mot {
    use contacts::Erreur as E;
    match e {
        E::Coffre(ErreurEcriture::Refusee) => "refuse",
        E::Reseau | E::Coffre(_) => "reseau",
        E::Annuaire(annuaire::Erreur::Serveur { code, .. }) if code == "rate" => "reseau",
        E::Annuaire(annuaire::Erreur::Serveur { code, .. }) if code == "not_found" => "absent",
        E::Annuaire(annuaire::Erreur::Serveur { code, .. }) if code == "deja_contestee" => "deja",
        E::Annuaire(e) => porte::mot(e),
        E::Rangement => "stockage",
        E::Absent | E::DemandeInconnue => "absent",
        E::DejaDemande | E::DejaRecue { .. } => "deja",
        E::EnCours => "occupe",
        E::SansJeton => "limite",
        E::Traces => "traces",
        E::Conversations(conversations::Erreur::FichierPlein) => "plein",
        _ => "refuse",
    }
}

fn mot_profil(e: coffres::ErreurEcriture) -> Mot {
    use coffres::{Erreur as F, ErreurEcriture as E};
    match e {
        E::Forme(F::Traces) => "traces",
        E::Forme(F::PhotoTropGrande | F::Vignette) => "plein",
        E::Forme(_) | E::Refusee => "refuse",
        _ => "reseau",
    }
}

/// Nom propre d'un lien ; vide : aucun. Rien : trop long ou illisible.
fn nom_de_lien(x: &str) -> Option<String> {
    if x.trim().is_empty() {
        return Some(String::new());
    }
    nettoyer_nom_salon(x).ok()
}

fn mot_conversation(e: conversations::Erreur) -> Mot {
    use conversations::Erreur as E;
    match e {
        E::Reseau | E::RetourEnCours => "reseau",
        E::CoffrePlein | E::Jeton | E::CanalPlein => "limite",
        E::TropDeDemandes => "trop_demandes",
        E::TropDeLiens => "trop_liens",
        E::ConversationInconnue | E::LienInconnu => "absent",
        E::DejaMembre => "deja",
        E::DernierAdministrateur => "dernier",
        _ => "refuse",
    }
}

impl Tete {
    /// Ce que le téléphone dit de lui, ses clés et son disque.
    pub fn demarrer(r: &mut Recu, gardes: Vec<(String, Secret)>) -> Option<Self> {
        let puce = r.octets("puce")?;
        let reglage = Reglage {
            hote: r.mot("hote")?.to_owned(),
            puce: puce[..].try_into().ok()?,
        };
        let de = |k| r.mot(k).unwrap_or_default();
        let (marque, modele, systeme) = (de("marque"), de("modele"), de("systeme"));
        let telephone = Telephone::declare(marque, modele, systeme, de("app"));
        let demarrage = r.mot("demarrage").map(str::to_owned);
        let (k_veille, k_contenu) = (cle_de(r.octets("veille")), cle_de(r.octets("contenu")));
        let mut t = Self {
            lien: Lien::default(),
            reglage,
            telephone,
            demarrage,
            date_ms: None,
            flots: Vec::new(),
            occupe: false,
            compte: None,
            k_veille,
            k_contenu,
            k_compte: None,
            veille: Veille::default(),
            joint: false,
            depart: None,
            ancre: None,
            session_finie: false,
            absent: false,
            banni: None,
            verrouille: false,
            partie: None,
            inscription: None,
            attente: None,
            gardes,
            app: None,
            soi: None,
            vue: None,
            ici: Tenue::default(),
            autres: BTreeMap::new(),
            rangs: 0,
            attendus: BTreeMap::new(),
            demandes: BTreeMap::new(),
            file: VecDeque::new(),
            retenus: VecDeque::new(),
            versions: BTreeMap::new(),
            coffres: Default::default(),
            ouverte: false,
            fins: Vec::new(),
            reglages: None,
            appels: Appels::default(),
            reveil_app: None,
            a_ouvrir: None,
            essais: 0,
            a_relever: None,
            a_verifier: None,
            a_dire: None,
            ecart_dit: 0,
            montre: [0; 32],
            porte: "",
            vue_a: 0,
            vue_due: false,
            reveil: None,
        };
        t.reprendre(r.entier("t")?);
        Some(t)
    }

    /// Le compte que le disque et le trousseau connaissent.
    fn reprendre(&mut self, t: u64) {
        self.lien.prendre().commencer(t);
        let lu = self.k_veille.as_ref().map(|k| Coffret::nouveau(k));
        let lire = |nom| {
            let c = lu.as_ref()?;
            let range = c.range(nom);
            let (_, o) = self.gardes.iter().find(|g| g.0 == range)?;
            Some(c.ouvrir(&range, o)?.1)
        };
        let compte = lire(COMPTE).and_then(|o| Compte::lire(&o));
        let (veille, ancre) = (lire(VEILLE), lire(ANCRE));
        if let Some((o, k)) = lire(DEPART).zip(self.k_veille.clone()) {
            let hote = self.reglage.hote.clone();
            self.depart = Some(Depart::reprendre(&self.lien, k, hote, &o));
        }
        let Some((compte, session)) = compte else {
            // « Se déconnecter » coupé au milieu.
            self.oublier_cles();
            self.chercher_preuve();
            return;
        };
        self.joint = veille.is_some();
        self.veille = veille.map(|o| Veille::lire(&o)).unwrap_or_default();
        self.ancre = ancre;
        self.session_finie = session.is_none();
        self.verrouille = compte.verrou.actif || self.session_finie;
        self.lien.prendre().session = session;
        self.compte = Some(compte);
        self.a_verifier = Some(t);
        if self.k_contenu.is_some() {
            self.monter();
        }
    }

    // ------------------------------------------------------------ événements

    /// Actions à faire, dans l'ordre. `None` : événement mal formé, rien n'a changé.
    pub fn traiter(&mut self, mut r: Recu) -> Option<Secret> {
        let t = r.entier("t")?;
        {
            let mut p = self.lien.prendre();
            p.t = p.t.max(t);
        }
        self.date_ms = r.entier("date").or(self.date_ms);
        if r.mot("ik") == Some("notes") {
            r.poser("ik", b64u(&NOTES));
        }
        if let Some((d, date)) = self.depart.as_mut().zip(self.date_ms) {
            d.dater(&self.lien, date);
        }
        self.recevoir(&mut r)?;
        Some(self.suite())
    }

    /// Ce que le premier événement fait faire.
    pub fn suite(&mut self) -> Secret {
        loop {
            self.avancer();
            if let Some(e) = self.file.pop_front() {
                self.donner(e);
                continue;
            }
            if !self.echeances() {
                break;
            }
        }
        // Une réponse suit toujours ce qu'elle a changé, et la porte se ferme sans attendre.
        let t = self.t();
        self.vue_due = t < self.vue_a && self.fins.is_empty() && self.porte() == self.porte;
        if !self.vue_due {
            self.montrer();
            self.vue_a = t + VUE;
        }
        for f in std::mem::take(&mut self.fins) {
            self.dire(f);
        }
        let mut p = self.lien.prendre();
        let l = [
            self.reveil_app,
            self.a_ouvrir,
            self.a_relever,
            self.a_verifier,
            self.a_dire,
            self.depart.as_ref().and_then(|d| d.reveil),
            self.vue_due.then_some(self.vue_a),
            p.reveil(),
        ];
        let reveil = l.into_iter().flatten().min();
        if reveil != self.reveil {
            self.reveil = reveil;
            p.sortie.dire(json!({ "a": "reveil", "t": reveil }));
        }
        std::mem::take::<Sortie>(&mut p.sortie).en_octets()
    }

    // ------------------------------------------------------------ identités

    /// `f` au nom de l'identité `soi` : ce que la tête tient, demande et range est alors à elle.
    fn chez<R>(&mut self, soi: Soi, f: impl FnOnce(&mut Self) -> R) -> R {
        let avant = self.passer(soi);
        let r = f(self);
        self.passer(avant);
        r
    }

    fn passer(&mut self, soi: Soi) -> Soi {
        if soi != self.soi {
            let elle = self.autres.remove(&soi).unwrap_or_else(|| {
                self.rangs += 1;
                Tenue {
                    rang: self.rangs,
                    ..Tenue::default()
                }
            });
            let avant = std::mem::replace(&mut self.ici, elle);
            self.autres.insert(self.soi, avant);
        }
        std::mem::replace(&mut self.soi, soi)
    }

    fn a_chacune(&mut self, mut f: impl FnMut(&mut Self)) {
        let l: Vec<Soi> = self.autres.keys().copied().collect();
        f(self);
        for soi in l {
            self.chez(soi, &mut f);
        }
    }

    fn lancer(&mut self, f: Flot<Fini>) {
        self.flots.push((self.soi, f));
    }

    fn attendre(&mut self, n: u64, pour: Pour) {
        self.attendus.insert(n, (self.soi, pour));
    }

    fn pousser(&mut self, e: Evenement) {
        self.file.push_back(match (self.soi, e) {
            (Some(id), Evenement::Contacts(e)) if !partage(&e) => {
                let evenement = Box::new(e);
                Evenement::Contacts(C::De { id, evenement })
            }
            (Some(id), Evenement::Discussions(evenement)) => {
                Evenement::DiscussionsDe { id, evenement }
            }
            (_, e) => e,
        });
    }

    fn vu(&self) -> Option<vues::Vu<'_>> {
        let (app, soi) = (self.app.as_ref()?, self.soi);
        Some(vues::Vu { app, soi })
    }

    fn discussions(&self) -> Option<&discussions::Discussions> {
        self.vu()?.discussions()
    }

    /// Nom de cette identité ajoutée pour l'hôte : ses connexions et sa clé de puce sont sous lui, à part.
    fn a_part(&self) -> Option<String> {
        let (id, k) = (self.soi?, self.k_contenu.as_ref()?);
        Some(Coffret::nouveau(k).range(&format!("i/{}", b64u(&id))))
    }

    /// Identités ajoutées du coffre.
    fn identites(&self) -> Vec<IdIdentite> {
        let p = self.app.as_ref().and_then(App::prive);
        p.map_or(Vec::new(), |p| p.identites.iter().map(|x| x.id).collect())
    }

    /// L'écran montre `soi` ; ce qu'il regardait de l'autre se ferme.
    fn choisir(&mut self, soi: Soi) {
        if soi == self.vue {
            return;
        }
        self.a_chacune(|x| {
            x.ici.regardes.clear();
            x.ici.membres_voulus = None;
            x.ici.cachees.montrees = false;
            x.taire();
        });
        self.vue = soi;
        self.tout_montrer();
    }

    /// Identité, autre que `soi`, dont un appel vit.
    fn appel_ailleurs(&self, soi: Soi) -> Option<Soi> {
        let app = self.app.as_ref()?;
        self.appels.vivant(app, self.t()).filter(|x| *x != soi)
    }

    /// Les clés de puce des identités ajoutées ; le compte quitte ce téléphone.
    fn oublier_puces(&mut self) {
        self.a_chacune(|x| {
            if let Some(cle) = x.a_part() {
                x.dire(json!({ "a": "puce_oublier", "cle": cle }));
            }
        });
    }

    fn recacher(&mut self) {
        self.a_chacune(|x| {
            x.ici.cachees.montrees = false;
            x.taire();
        });
    }

    /// Le moteur sait qui est caché en ce moment : leurs appels ne sonnent pas.
    fn taire(&mut self) {
        let c = &self.ici.cachees;
        let caches = if c.montrees {
            BTreeSet::new()
        } else {
            c.qui.clone()
        };
        self.pousser(Evenement::Appels(
            shhdrop_messagerie::appels::Evenement::Taire {
                identite: self.soi,
                caches,
            },
        ));
    }

    /// Ce que l'appareil garde de l'identité ajoutée `id`, à donner au moteur.
    fn reprise(&mut self, id: IdIdentite) -> Reprise {
        self.chez(Some(id), |x| {
            let mut r = Reprise::default();
            let Some(c) = x.k_contenu.as_ref().map(|k| Coffret::nouveau(k)) else {
                return r;
            };
            let prefixe = x.nom("");
            for (nom, o) in &x.ici.reserve {
                let Some((_, o)) = c.ouvrir(&c.range(nom), o) else {
                    continue;
                };
                let nom = &nom[prefixe.len()..];
                if nom == "appareil" {
                    r.0 = Some(o);
                } else if let Some(b) = depart::boite(nom, &o) {
                    r.1.push(b);
                } else if let Some(f) = ligne(nom, o) {
                    r.2.push(f);
                }
            }
            r
        })
    }

    /// Le compte ne s'ouvre pas encore : les messages gardés des identités ajoutées se lisent déjà.
    fn lire_identites(&mut self) {
        let l: Vec<IdIdentite> = self.autres.keys().flatten().copied().collect();
        for id in l {
            let lue = self.chez(Some(id), |x| {
                let la = |nom| x.ici.reserve.contains_key(&x.nom(nom));
                x.discussions().is_some() || la("depart") || !la("appareil")
            });
            if !lue {
                self.ouvrir_identite(id);
            }
        }
    }

    fn ouvrir_identite(&mut self, id: IdIdentite) {
        let (appareil, enregistrements, discussions) = self.reprise(id);
        let demande = self.lien.prendre().numero();
        self.demandes.insert(demande, Demande::Identite(id));
        self.pousser(Evenement::OuvrirIdentite {
            demande,
            id,
            appareil,
            enregistrements,
            discussions,
        });
    }

    /// Ouvre les identités ajoutées qui ne le sont pas ; oublie celles que le coffre n'a plus.
    fn ouvrir_identites(&mut self) {
        let Some(p) = self.app.as_ref().and_then(App::contacts) else {
            return;
        };
        let Some(p) = p.prive() else { return };
        let l: Vec<_> = p.identites.iter().map(|x| (x.id, x.hors_ligne)).collect();
        for (id, hors_ligne) in &l {
            let (id, soi) = (*id, Some(*id));
            let en_cours =
                (self.demandes.values()).any(|d| matches!(d, Demande::Identite(x) if *x == id));
            let faite = self.chez(soi, |x| {
                let ouverte = x.conversations().is_some();
                ouverte
                    || x.ici.reserve.contains_key(&x.nom("depart"))
                    || *hors_ligne && x.ici.renouvelee
            });
            if en_cours || faite {
                continue;
            }
            self.ouvrir_identite(id);
        }
        let gardees: Vec<IdIdentite> = self.autres.keys().flatten().copied().collect();
        for id in gardees {
            if !l.iter().any(|x| x.0 == id) {
                self.chez(Some(id), |x| {
                    if !x.ici.reserve.contains_key(&x.nom("depart")) {
                        x.oublier_identite(None, Pour::Rien);
                    }
                });
            }
        }
    }

    /// Plus rien de cette identité ajoutée sur l'appareil, sinon la note de son départ.
    fn oublier_identite(&mut self, note: Option<Secret>, pour: Pour) {
        let (prefixe, garde) = (self.nom(""), note.is_some());
        let l = self.ici.reserve.keys();
        let l = l.map(|x| (x[prefixe.len()..].to_owned(), None));
        let mut l: Vec<_> = l.filter(|x| x.0 != "depart").collect();
        if garde || self.ici.reserve.contains_key(&self.nom("depart")) {
            l.push(("depart".to_owned(), note));
        }
        if l.is_empty() && matches!(pour, Pour::Rien) {
            return;
        }
        self.garder(l, pour);
        let rang = self.ici.rang;
        let reserve = std::mem::take(&mut self.ici.reserve);
        self.ici = Tenue {
            rang,
            reserve,
            ..Tenue::default()
        };
        if let Some(cle) = self.a_part() {
            self.dire(json!({ "a": "puce_oublier", "cle": cle }));
        }
        if self.vue == self.soi {
            self.vue = None;
            self.tout_montrer();
        }
        self.balayer();
    }

    fn identite_ouverte(&mut self, demande: u64, r: Result<IdIdentite, contacts::Erreur>) {
        match self.demandes.remove(&demande) {
            Some(Demande::Identite(id)) if r.is_ok() => self.chez(Some(id), |x| {
                x.ici.renouvelee = true;
                x.relever();
            }),
            Some(Demande::Nouvelle(n)) => {
                // Le serveur n'a pas répondu : elle est au coffre, et s'ouvrira avec lui.
                self.rendre(
                    n,
                    r.as_ref().copied().map_err(mot_contact),
                    |id| json!({ "identite": b64u(&id) }),
                );
                if let Ok(id) = r {
                    self.choisir(Some(id));
                }
            }
            Some(Demande::Ecran(n)) => {
                self.rendre(n, r.map(drop).map_err(|e| mot_contact(&e)), |()| json!({}));
            }
            _ => {}
        }
    }

    /// Nom d'un enregistrement de cette identité.
    fn nom(&self, x: &str) -> String {
        depart::prefixe(self.soi) + x
    }

    fn t(&self) -> u64 {
        self.lien.prendre().t
    }

    fn recevoir(&mut self, r: &mut Recu) -> Option<()> {
        match r.mot("e")? {
            "heure" | "demarrer" => {}
            "gardes" => self.gardes.extend(r.gardes()?),
            "http" => {
                let statut = r.entier("statut").and_then(|s| u16::try_from(s).ok());
                let corps = r.octets("o").map_or(Vec::new(), |o| o.to_vec());
                let recue = statut.map(|statut| Recue { statut, corps });
                self.repondre(r.entier("n")?, Rep::Http(recue));
            }
            "octets" => {
                let o = r.octets("o");
                self.repondre(r.entier("n")?, Rep::Octets(o));
            }
            "original" => {
                let o = r.octets("o").zip(r.entier("taille")).zip(r.entier("date"));
                let o = o.map(|((o, taille), date)| (o, taille, date));
                self.repondre(r.entier("n")?, Rep::Original(o));
            }
            "range" => self.repondre(r.entier("n")?, Rep::Range(r.vrai("ok")?)),
            "ws_ouvert" => {
                self.connexion(r.entier("c")?, |connexion| V::Ouverte { connexion });
            }
            "ws" => {
                let (c, octets) = (r.entier("c")?, r.octets("o")?.to_vec());
                self.connexion(c, |connexion| V::Recu { connexion, octets });
            }
            "ws_ferme" => {
                let code = r.entier("code").and_then(|c| u16::try_from(c).ok());
                let (c, code) = (r.entier("c")?, code.unwrap_or(1006));
                self.connexion(c, |connexion| V::Fermee { connexion, code });
            }
            "media" => {
                let e = appels::media(r)?;
                self.pousser(e);
            }
            "reseau" => {
                self.maintenant();
                if let Some(d) = &mut self.depart {
                    d.evenement(&self.lien, suppression::Evenement::ReseauRevenu);
                }
                self.pousser(Evenement::ReseauRevenu);
            }
            "avant" => {
                let verrou = self.compte.as_ref().map(|c| c.verrou);
                let loin = self.partie.take().zip(verrou);
                let t = self.t();
                let appel = (self.app.as_ref()).is_some_and(|a| a.permis().micro != Micro::Ferme);
                let du = loin.is_some_and(|(de, v)| v.actif && t >= de + u64::from(v.delai));
                if du && !appel {
                    self.verrouiller();
                }
                self.maintenant();
                self.pousser(Evenement::PremierPlan);
            }
            "arriere" => {
                self.partie = Some(self.t());
                self.recacher();
                self.a_relever = None;
                self.pousser(Evenement::ArrierePlan);
            }
            _ => {
                let n = r.entier("n")?;
                match self.demander(n, r) {
                    Some(Ok(())) => {}
                    Some(Err(e)) => self.rater(n, e),
                    None => self.rater(n, "interne"),
                }
            }
        }
        Some(())
    }

    /// Ce qui attend le réseau ou l'écran se refait sans attendre son heure.
    fn maintenant(&mut self) {
        let t = self.t();
        self.a_verifier = self.compte.as_ref().map(|_| t);
        self.a_ouvrir = self.a_ouvrir.map(|_| t);
        self.a_relever = self.ouverte.then_some(t);
    }

    /// Geste de la personne ; `None` : champ absent.
    fn demander(&mut self, n: u64, r: &mut Recu) -> Option<Result<(), Mot>> {
        let l = self.lien.clone();
        let reglage = self.reglage.clone();
        let quoi = r.mot("e")?.to_owned();
        if matches!(
            &*quoi,
            "libre"
                | "creer"
                | "gardee"
                | "entrer"
                | "cle"
                | "code"
                | "prouver"
                | "nouvelle_cle"
                | "code_telephone"
                | "deconnecter"
                | "supprimer"
        ) && self.occupe
        {
            return Some(Err("deja"));
        }
        let flot: Flot<Fini> = match &*quoi {
            "libre" => {
                let (i, nom) = (self.inscription.take(), r.mot("pseudo")?.to_owned());
                Box::pin(async move {
                    let (i, r) = porte::libre(l, i, nom).await;
                    Fini::Libre(n, i, r)
                })
            }
            "creer" => {
                let Some(i) = self.inscription.take() else {
                    return Some(Err("absent"));
                };
                Box::pin(async move {
                    let (i, r) = porte::creer(l, i).await;
                    Fini::Creee(n, i, r)
                })
            }
            "gardee" => {
                let Some(i) = self.inscription.take() else {
                    return Some(Err("absent"));
                };
                Box::pin(async move {
                    let (i, r) = porte::finir(l, reglage, i).await;
                    Fini::Inscrite(n, i, r)
                })
            }
            "entrer" => {
                let ici = self.compte.as_ref();
                let ici = ici.and_then(|c| Some((c.h, c.passkey.clone()?)));
                let ici = ici.filter(|_| r.vrai("autre") != Some(true));
                let gardee = ici.clone();
                match ici.filter(|_| !self.session_finie) {
                    Some((h, passkey)) => Box::pin(async move {
                        Fini::Deverrouillee(n, porte::deverrouiller(l, reglage, h, passkey).await)
                    }),
                    None => Box::pin(async move {
                        Fini::Passee(n, porte::par_passkey(l, reglage, gardee).await)
                    }),
                }
            }
            "cle" => {
                let saisie = Zeroizing::new(r.mot("cle")?.to_owned());
                Box::pin(async move { Fini::Passee(n, porte::par_cle(l, reglage, saisie).await) })
            }
            "code" => {
                let (Some(a), code) = (self.attente.take(), r.mot("code")?.to_owned()) else {
                    return Some(Err("absent"));
                };
                let heure = self.heure().unwrap_or(0);
                Box::pin(async move {
                    let (a, r) = porte::par_code(l, a, code, heure).await;
                    Fini::Code(n, a, r)
                })
            }
            "prouver" => Box::pin(async move { Fini::Passkey(Some(n), porte::prouver(l).await) }),
            "nouvelle_cle" => {
                let (Some(c), Some(k)) = (&self.compte, self.k_compte.clone()) else {
                    return Some(Err("absent"));
                };
                let h = c.h;
                Box::pin(async move { Fini::Cle(n, porte::nouvelle_cle(l, h, k).await) })
            }
            // Un départ à la fois.
            "supprimer" if self.depart.is_some() => return Some(Err("deja")),
            "supprimer" => Box::pin(async move { Fini::Supprime(n, porte::supprimer(l).await) }),
            "garder_compte" => {
                self.oublier_suppression();
                self.reussir(n, json!({}));
                return Some(Ok(()));
            }
            "code_telephone" => Box::pin(async move { Fini::CodeDonne(n, porte::code(l).await) }),
            "deconnecter" => {
                self.partir(Some(n), false);
                return Some(Ok(()));
            }
            _ => {
                // `soi` : l'identité pour qui l'écran demande, même s'il en a changé depuis ; vide : la première.
                let soi = match r.mot("soi") {
                    None => self.vue,
                    Some("") => None,
                    Some(x) => Some(octets(Some(x))?),
                };
                if soi.is_some_and(|id| !self.identites().contains(&id)) {
                    return Some(Err("absent"));
                }
                let soi = soi.filter(|_| !attente::commun(&quoi));
                self.chez(soi, |x| x.demander_garde(n, &quoi, r));
                return Some(Ok(()));
            }
        };
        self.occupe = true;
        self.lancer(flot);
        Some(Ok(()))
    }

    /// Un geste qui se garde est sur le disque avant d'être tenté ; les autres vont droit au moteur.
    fn demander_garde(&mut self, n: u64, quoi: &str, r: &mut Recu) {
        let vu = self.app.is_some() && !self.verrouille;
        if vu && Gestes::garde(quoi, r) {
            if quoi == "bloquer" {
                // Sans réseau, seuls les noms gardés avec les discussions sont connus.
                let Some(ik) = octets(r.mot("ik")) else {
                    return self.rater(n, "interne");
                };
                let garde = self.app.as_ref().and_then(|a| a.nom_garde(&ik));
                let nom = self.pseudo(&ik).or(garde.map(str::to_owned));
                if nom.is_none() && self.conversations().is_none() {
                    return self.rater(n, "absent");
                }
                r.poser("nom", nom.unwrap_or_default());
            }
            if quoi == "publier_moment" {
                let Ok(m) = cles::tirer::<16>(&hasard()) else {
                    return self.rater(n, "interne");
                };
                r.poser("m", b64u(&*m));
            }
            let quand = self.heure().or(self.date_ms).unwrap_or(0);
            let (accueil, ecrits) = self.ici.gestes.accueillir(quoi, r, quand);
            let pour = match accueil {
                Accueil::Libre(cle) | Accueil::Derriere(cle) => Pour::Geste(cle),
                Accueil::Plein => Pour::Rien,
            };
            if !ecrits.is_empty() {
                self.garder(ecrits, pour);
            }
            match accueil {
                Accueil::Libre(cle) => return self.tenter(n, cle, quoi, r, true),
                Accueil::Derriere(cle) => {
                    let v = self.ici.gestes.attend(cle);
                    return self.reussir(n, v);
                }
                Accueil::Plein => return self.rater(n, "limite"),
            }
        }
        self.executer(n, quoi, r);
    }

    fn executer(&mut self, n: u64, quoi: &str, r: &mut Recu) {
        match self.demander_au_moteur(n, quoi, r) {
            Some(Ok(())) => {}
            Some(Err(e)) => self.rater(n, e),
            None => self.rater(n, "interne"),
        }
    }

    fn tenter(&mut self, n: u64, cle: u64, quoi: &str, r: &mut Recu, ecran: bool) {
        let fin = self.ici.gestes.partir(n, cle, ecran, self.t());
        self.a_dire = [self.a_dire, fin].into_iter().flatten().min();
        self.executer(n, quoi, r);
    }

    /// Le serveur répond : les gestes gardés repartent, un à la fois, dans l'ordre.
    fn rejouer(&mut self) {
        if !self.ouverte || self.verrouille || self.conversations().is_none() {
            return;
        }
        let Some(h) = self.heure() else { return };
        let Some((cle, message)) = self.ici.gestes.prochain(h) else {
            return;
        };
        let lu = message.and_then(|m| Recu::lire(m));
        let Some((quoi, mut r)) = lu.and_then(|r| Some((r.mot("e")?.to_owned(), r))) else {
            self.oter_geste(cle, "expire");
            return self.rejouer();
        };
        let n = self.lien.prendre().numero();
        self.tenter(n, cle, &quoi, &mut r, false);
    }

    fn oter_geste(&mut self, cle: u64, erreur: Mot) {
        if let Some((quoi, nom)) = self.ici.gestes.oter(cle) {
            self.garder(vec![(nom, None)], Pour::Rien);
            if Gestes::se_dit(&quoi, erreur) {
                self.dire(json!({ "a": "refuse", "quoi": quoi, "erreur": erreur }));
            }
        }
    }

    fn oublier_suppression(&mut self) {
        if let Some(nom) = self.ici.gestes.oter_quoi("supprimer") {
            self.garder(vec![(nom, None)], Pour::Rien);
        }
    }

    /// Fin d'un geste gardé ; rend ce que l'écran doit en savoir, rien s'il n'attend plus.
    fn geste_fini(&mut self, n: u64, r: Result<(), Mot>) -> Option<Result<Option<Value>, Mot>> {
        let Some(v) = self.ici.gestes.arriver(n) else {
            return Some(r.map(|()| None));
        };
        // Le coffre refuse de débloquer qui ne l'est pas : c'est déjà fait.
        let fait = r == Err("refuse") && self.ici.gestes.est(v.cle, "debloquer");
        let r = if fait { Ok(()) } else { r };
        let dit = match r {
            Err(e @ ("reseau" | "occupe")) => {
                self.ici.gestes.manquer(v.cle);
                let dit = self.ici.gestes.attend(v.cle);
                // Le disque n'en a pas voulu : rien ne l'attend.
                if dit.is_null() { Err(e) } else { Ok(Some(dit)) }
            }
            Err(e) if !v.ecran => {
                self.oter_geste(v.cle, e);
                Err(e)
            }
            Err(e) => {
                if let Some((_, nom)) = self.ici.gestes.oter(v.cle) {
                    self.garder(vec![(nom, None)], Pour::Rien);
                }
                Err(e)
            }
            Ok(()) => {
                let l = self.ici.gestes.faire(v.cle);
                if !l.is_empty() {
                    self.garder(l, Pour::Rien);
                }
                Ok(None)
            }
        };
        self.rejouer();
        v.ecran.then_some(dit)
    }

    fn demander_au_moteur(&mut self, n: u64, quoi: &str, r: &mut Recu) -> Option<Result<(), Mot>> {
        if matches!(quoi, "local" | "reglages") {
            let o = r.octets("o")?;
            if o.len() > LOCAL_MAX {
                return None;
            }
            if self.k_contenu.is_none() || self.verrouille {
                return Some(Err("absent"));
            }
            let l = vec![(quoi.to_owned(), Some(o.clone()))];
            if quoi == "local" {
                self.garder(l, Pour::Rien);
                self.ici.local = Some(o);
            } else {
                self.chez(None, |x| x.garder(l, Pour::Rien));
                self.reglages = Some(o);
            }
            self.reussir(n, json!({}));
            return Some(Ok(()));
        }
        if self.app.is_none() || self.verrouille {
            return Some(Err("absent"));
        }
        match quoi {
            "choisir_identite" => {
                let soi = match r.mot("identite") {
                    Some(x) => Some(octets(Some(x))?),
                    None => None,
                };
                if soi.is_some_and(|id| !self.identites().contains(&id)) {
                    return Some(Err("absent"));
                }
                // L'écran d'un appel ne se perd pas.
                if self.appel_ailleurs(soi).is_some() {
                    return Some(Err("occupe"));
                }
                self.choisir(soi);
                self.reussir(n, json!({}));
                return Some(Ok(()));
            }
            "cacher" => {
                let (ik, oui) = (octets(r.mot("ik"))?, r.vrai("oui")?);
                if oui && self.ici.cachees.chiffres() == 0 {
                    return Some(Err("refuse"));
                }
                let qui = &mut self.ici.cachees.qui;
                if oui {
                    qui.insert(ik);
                } else {
                    qui.remove(&ik);
                }
                self.ici.cachees.montrees = false;
                self.taire();
                self.garder_cachees(Pour::Rien);
                self.reussir(n, json!({}));
                return Some(Ok(()));
            }
            "code_cachees" => {
                let code = r.mot("code")?;
                let sel = cles::tirer(&hasard()).ok()?;
                if !cachees::valable(code) || self.ici.cachees.poser(code, *sel).is_err() {
                    return Some(Err("refuse"));
                }
                self.garder_cachees(Pour::Rien);
                self.reussir(n, json!({}));
                return Some(Ok(()));
            }
            "montrer_cachees" => {
                let code = Zeroizing::new(r.mot("code")?.to_owned());
                if cachees::valable(&code) && self.ici.cachees.compter(self.heure()) {
                    self.garder_cachees(Pour::Code(n, code));
                } else {
                    self.reussir(n, json!({}));
                }
                return Some(Ok(()));
            }
            "recacher" => {
                self.ici.cachees.montrees = false;
                self.taire();
                self.reussir(n, json!({}));
                return Some(Ok(()));
            }
            "joindre" => return self.joindre(n, r),
            // « refuser » dit aussi non à une demande de contact, désignée par son dépôt.
            "appeler" | "decrocher" | "refuser" | "raccrocher" | "micro" | "camera"
            | "enregistrer" | "accorder"
                if quoi != "refuser" || r.entier("depot").is_none() =>
            {
                return self.appeler(n, quoi, r);
            }
            "renvoyer_gros" => return self.renvoyer_gros(n, r),
            "demander_groupe" => {
                let Ok(lien) = lire_lien(r.mot("lien")?) else {
                    return Some(Err("absent"));
                };
                let l = self.lien.clone();
                let preuve = async move { Fini::Prouve(n, lien, porte::preuve_groupe(l).await) };
                self.lancer(Box::pin(preuve));
                return Some(Ok(()));
            }
            "piece" => return self.ouvrir_piece(n, r),
            "regarder" => {
                let ik = octets(r.mot("ik"))?;
                self.ici.regardes.entry(ik).or_default().remonter();
                self.ici.a_montrer.insert(ik);
                self.reussir(n, json!({}));
                return Some(Ok(()));
            }
            "photo_de" => {
                let app = self.vu()?;
                let o = match r.mot("ik") {
                    None => app.photo(),
                    ik => app.discussions().and_then(|d| d.vignette(&octets(ik)?)),
                };
                match o.map(|o| Zeroizing::new(o.to_vec())) {
                    Some(o) => self.rendre_octets(n, o),
                    None => self.rater(n, "absent"),
                }
                return Some(Ok(()));
            }
            "photo_de_groupe" => {
                let ik = octets(r.mot("ik"))?;
                let f = self.ici.groupes.get(&ik).and_then(|(f, _)| f.photo.clone());
                let (app, qui) = (self.vu(), octets(r.mot("qui")));
                let f = f.filter(|_| qui.is_none());
                match f.or_else(|| vues::photo_de_canal(app?, &ik, qui.as_ref())) {
                    Some(o) => self.rendre_octets(n, Zeroizing::new(o)),
                    None => self.rater(n, "absent"),
                }
                return Some(Ok(()));
            }
            _ => {}
        }
        let mut joint = r.octets("o");
        let mut photo = None;
        if quoi == "photo_groupe" {
            photo = joint.take().map(|o| o.to_vec());
            if photo.as_ref().is_some_and(|o| !photo_sobre(o)) {
                return Some(Err("traces"));
            }
        }
        let demande = self.lien.prendre().numero();
        let ik = || octets(r.mot("ik"));
        let id = || octets(r.mot("id"));
        let depot = || r.entier("depot");
        let contact = |e| Some(Evenement::Contacts(e));
        let fil = |e| Some(Evenement::Discussions(e));
        let agir = |acte| {
            let (ik, id) = (ik()?, id()?);
            fil(D::Agir {
                demande,
                ik,
                id,
                acte,
            })
        };
        let texte = || Some(Zeroizing::new(r.mot("texte")?.to_owned()));
        let message = || r.mot("message").unwrap_or_default().to_owned();
        let gerer = |gestes| {
            let ik = ik()?;
            contact(C::Conversations(V::Gerer {
                demande,
                ik,
                gestes,
            }))
        };
        let de_lien = |e| contact(C::Conversations(V::Lien(e)));
        let canal = |e| contact(C::Conversations(V::Canal(e)));
        let administrer = |g| {
            let (ik, gestes) = (ik()?, vec![g]);
            canal(K::Gerer {
                demande,
                ik,
                gestes,
            })
        };
        // Les gestes d'un groupe, avec les mêmes mots.
        let conv = self.conversations();
        let en_canal = ik().is_some_and(|ik| conv.is_some_and(|c| c.canaux().avec(&ik)));
        let mut suite = Demande::Ecran(n);
        let identite = || octets(r.mot("identite"));
        let e = match quoi {
            // `jours` : 0 pour une fixe, 7 pour une jetable ; le serveur tient la durée.
            "creer_identite" => {
                suite = Demande::Nouvelle(n);
                contact(C::CreerIdentite {
                    demande,
                    pseudo: nom_de_compte()?,
                    nom: r.mot("nom")?.to_owned(),
                    jours: r.entier("jours")?.try_into().ok()?,
                    niveau: Niveau::Trouvable,
                })
            }
            "prolonger_identite" => contact(C::ProlongerIdentite {
                demande,
                id: identite()?,
            }),
            "hors_ligne" => {
                suite = Demande::EnLigne(n);
                contact(C::HorsLigne {
                    demande,
                    id: identite()?,
                    oui: r.vrai("oui")?,
                })
            }
            "supprimer_identite" => {
                let id = identite()?;
                let (appareil, enregistrements, _) = self.reprise(id);
                contact(C::SupprimerIdentite {
                    demande,
                    id,
                    appareil,
                    enregistrements,
                })
            }
            "ajouter" => {
                suite = Demande::Ajouter(n, message(), false);
                let pseudo = r.mot("pseudo")?.to_owned();
                contact(C::Chercher { demande, pseudo })
            }
            "ajouter_lien" => {
                suite = Demande::Ajouter(n, message(), false);
                let texte = texte()?;
                contact(if texte.starts_with("shg1:") {
                    C::ChercherQr { demande, texte }
                } else {
                    C::ChercherLien { demande, texte }
                })
            }
            "qr" => contact(C::AfficherQr { demande }),
            "lien" => contact(C::CreerLien { demande }),
            "etat_lien" => contact(C::EtatLien {
                demande,
                couper: r.vrai("couper")?,
            }),
            "relever" => contact(C::Relever { demande }),
            "accepter" => contact(C::Accepter {
                demande,
                n: depot()?,
            }),
            "repondre_demande" => contact(C::Repondre {
                demande,
                n: depot()?,
            }),
            "ajouter_contact" => contact(C::Ajouter { demande, ik: ik()? }),
            "refuser" => contact(C::Refuser {
                demande,
                n: depot()?,
            }),
            "bloquer_demande" => contact(C::Bloquer {
                demande,
                n: depot()?,
            }),
            "bloquer" => {
                let (ik, nom) = (ik()?, r.mot("nom").unwrap_or_default().to_owned());
                contact(C::Conversations(V::Bloquer { demande, ik, nom }))
            }
            "debloquer" => contact(C::Debloquer { demande, ik: ik()? }),
            // Le téléphone d'où il a écrit en dernier.
            "reconnaitre" => {
                let ik = ik()?;
                let d = self.discussions();
                let cle = d.and_then(|d| d.telephone(&ik));
                let Some(reconnue) = cle.and_then(|c| Reconnue::nouvelle(ik, *c, None)) else {
                    return Some(Err("absent"));
                };
                contact(C::Reconnaitre { demande, reconnue })
            }
            "introuvable" => {
                let niveau = if r.vrai("oui")? {
                    Niveau::Introuvable
                } else {
                    Niveau::Trouvable
                };
                contact(C::Inscrire { demande, niveau })
            }
            // `o` : photo de `taille` octets, puis la même en petit ; rien : retirée.
            "photo_profil" => {
                let photo = match joint.take() {
                    None => None,
                    Some(o) => {
                        let (photo, vignette) =
                            o.split_at_checked(r.entier("taille")?.try_into().ok()?)?;
                        Some(profil::Photo {
                            photo: photo.to_vec(),
                            vignette: vignette.to_vec(),
                        })
                    }
                };
                let quoi = match self.soi {
                    None => profil::Changement::Photo(photo),
                    Some(id) => profil::Changement::PhotoAjoutee(id, photo),
                };
                Some(Evenement::Profil(profil::Evenement::Changer {
                    demande,
                    quoi,
                }))
            }
            "verrou" => {
                let verrou = Verrou {
                    actif: r.vrai("oui")?,
                    delai: r.entier("delai")?.try_into().ok()?,
                };
                let quoi = profil::Changement::Verrou(verrou);
                Some(Evenement::Profil(profil::Evenement::Changer {
                    demande,
                    quoi,
                }))
            }
            "masquer_vu" => contact(C::MasquerVu {
                demande,
                oui: r.vrai("oui")?,
            }),
            "creer_groupe" | "creer_canal" => {
                // Le moteur ne dit pas lequel vient d'être créé : une seule création à la fois.
                let d = self.demandes.values();
                if { d }.any(|d| matches!(d, Demande::Creer(..))) {
                    return Some(Err("limite"));
                }
                suite = Demande::Creer(n, self.nos_lieux());
                let nom = r.mot("texte")?.to_owned();
                contact(C::Conversations(if quoi == "creer_groupe" {
                    V::CreerGroupe { demande, nom }
                } else {
                    let minuteur = r.entier("minuteur")?.try_into().ok()?;
                    V::Canal(K::Creer {
                        demande,
                        nom,
                        photo,
                        minuteur,
                    })
                }))
            }
            // Le nom du canal, avant d'y demander quoi que ce soit.
            "ouvrir_canal" => match lire_lien(r.mot("lien")?) {
                Ok(lien) => canal(K::OuvrirLien { demande, lien }),
                Err(_) => return Some(Err("absent")),
            },
            "entrer_canal" => match lire_lien(r.mot("lien")?) {
                Ok(lien) => canal(K::Demander {
                    demande,
                    lien,
                    entree: Vec::new(),
                }),
                Err(_) => return Some(Err("absent")),
            },
            "admettre_canal" => {
                let l = octets(r.mot("qui"))?;
                administrer(if r.vrai("oui")? {
                    Geste::Accepter(l)
                } else {
                    Geste::Refuser(l)
                })
            }
            // Lien permanent, neuf à chaque fois ; l'ancien ne mène plus nulle part.
            "lien_canal" => administrer(Geste::Lien(r.vrai("oui")?.then_some(0))),
            "membres_canal" => {
                self.ici.membres_voulus = ik();
                self.reussir(n, json!({}));
                if let Some(ik) = self.ici.membres_voulus {
                    let e = C::Conversations(V::Canal(K::Membres { ik }));
                    self.pousser(Evenement::Contacts(e));
                }
                return Some(Ok(()));
            }
            "fermer_canal" => canal(K::Fermer { demande, ik: ik()? }),
            "inviter" => {
                let l = r.liste("ids")?.iter().map(|x| octets(x.as_str()));
                let l = l.collect::<Option<Vec<Ik>>>()?;
                // Un contact sans discussion ne peut rien recevoir ; les autres sont invités quand même.
                let gestes = l.into_iter().filter(|ik| self.joignable(ik));
                let gestes: Vec<_> = gestes.map(GesteGroupe::Inviter).collect();
                if gestes.is_empty() {
                    return Some(Err("absent"));
                }
                gerer(gestes)
            }
            "retirer" if en_canal => administrer(Geste::Retirer(octets(r.mot("qui"))?)),
            "nommer" if en_canal => {
                administrer(Geste::Nommer(octets(r.mot("qui"))?, r.vrai("oui")?))
            }
            "renommer_groupe" if en_canal => administrer(Geste::Nom(r.mot("texte")?.to_owned())),
            "minuteur_groupe" if en_canal => {
                administrer(Geste::Minuteur(r.entier("minuteur")?.try_into().ok()?))
            }
            "photo_groupe" if en_canal => administrer(Geste::Photo(photo)),
            "quitter" if en_canal => canal(K::Quitter { demande, ik: ik()? }),
            "retirer" => gerer(vec![GesteGroupe::Retirer(octets(r.mot("qui"))?)]),
            "nommer" => gerer(vec![GesteGroupe::Nommer {
                ik: octets(r.mot("qui"))?,
                administrateur: r.vrai("oui")?,
            }]),
            "renommer_groupe" => gerer(vec![GesteGroupe::Renommer(r.mot("texte")?.to_owned())]),
            "minuteur_groupe" => {
                let m = Minuteur::depuis(r.entier("minuteur")?.try_into().ok()?)?;
                gerer(vec![GesteGroupe::Minuteur(m)])
            }
            "photo_groupe" => gerer(vec![GesteGroupe::Photo(photo)]),
            "membres_invitent" => gerer(vec![GesteGroupe::MembresInvitent(r.vrai("oui")?)]),
            "accord_groupe" => gerer(vec![GesteGroupe::Accord(r.vrai("oui")?)]),
            // `jours` : 7 ou 30 ; `unique` : pour une personne, 7 seulement.
            "lien_groupe" => {
                let jours = r.entier("jours")?.try_into().ok()?;
                let Some(nom) = nom_de_lien(r.mot("texte").unwrap_or_default()) else {
                    return Some(Err("refuse"));
                };
                suite = Demande::Lier(n, nom, jours);
                de_lien(L::Poser {
                    demande,
                    ik: ik()?,
                    jours,
                    seul: r.vrai("unique")?,
                })
            }
            "couper_groupe" => match lire_lien(r.mot("lien")?) {
                Ok(lien) => de_lien(L::Couper {
                    demande,
                    ik: ik()?,
                    lien,
                }),
                Err(_) => return Some(Err("absent")),
            },
            // Le nom ne quitte pas le coffre de la personne.
            "nommer_lien" => {
                let (ik, lien) = (ik()?, lire_lien(r.mot("lien")?).ok());
                let l = self.conversations();
                let l = l.map(|c| c.liens_groupe(&ik)).unwrap_or_default();
                let Some(l) = l.into_iter().find(|l| Some(&l.lien) == lien.as_ref()) else {
                    return Some(Err("absent"));
                };
                let Some(nom) = nom_de_lien(r.mot("texte")?) else {
                    return Some(Err("refuse"));
                };
                let (lien, fin) = (l.lien, l.fin);
                contact(C::NommerLien {
                    demande,
                    nom: NomLien { lien, nom, fin },
                })
            }
            "repondre_groupe" => de_lien(L::Repondre {
                demande,
                ik: ik()?,
                l: octets(r.mot("qui"))?,
                oui: r.vrai("oui")?,
            }),
            "ouvrir_groupe" => match lire_lien(r.mot("lien")?) {
                Ok(lien) => de_lien(L::Ouvrir { demande, lien }),
                Err(_) => return Some(Err("absent")),
            },
            "admettre" => {
                let (groupe, id) = (ik()?, id()?);
                let d = self.discussions();
                let l = d.and_then(|d| d.ligne(&groupe, &id));
                let Some((Invite::Candidat { ik, acces }, Some(par))) =
                    l.and_then(|l| Some((vues::invitation(l)?, l.auteur)))
                else {
                    return Some(Err("absent"));
                };
                let (ik, acces) = (*ik, *acces);
                gerer(vec![GesteGroupe::Admettre { ik, acces, par }])
            }
            "accepter_invitation" => {
                let (ik, id) = (ik()?, id()?);
                let d = self.discussions();
                match d.and_then(|d| vues::invitation(d.ligne(&ik, &id)?)) {
                    Some(Invite::Recue { s_conv, acces }) => {
                        contact(C::Conversations(V::EntrerGroupe {
                            demande,
                            s_conv: Zeroizing::new(*s_conv.as_bytes()),
                            acces: *acces.as_bytes(),
                        }))
                    }
                    Some(Invite::Proposee { .. }) => agir(Acte::Accepter),
                    _ => return Some(Err("absent")),
                }
            }
            "quitter" => {
                let ik = ik()?;
                contact(C::Conversations(V::QuitterGroupe { demande, ik }))
            }
            "ajouter_membre" => {
                suite = Demande::Ajouter(n, message(), r.vrai("hors").unwrap_or(false));
                let (groupe, ik) = (octets(r.mot("groupe"))?, ik()?);
                contact(C::ChercherMembre {
                    demande,
                    groupe,
                    ik,
                })
            }
            "sonder" => {
                let l = r.liste("reponses")?.iter();
                let l = l.map(|x| Some(Zeroizing::new(x.as_str()?.to_owned())));
                fil(D::Envoyer {
                    demande,
                    ik: ik()?,
                    quoi: Neuf::Sondage {
                        question: texte()?,
                        reponses: l.collect::<Option<_>>()?,
                        plusieurs: r.vrai("plusieurs")?,
                        cache: r.vrai("cache")?,
                        duree_ms: r.entier("duree")?,
                    },
                    minuteur: r.entier("minuteur")?.try_into().ok()?,
                })
            }
            "voter" => {
                let l = r.liste("choix")?.iter();
                let l = l.map(|x| x.as_u64()?.try_into().ok());
                agir(Acte::Voter(l.collect::<Option<_>>()?))
            }
            "ecrire" => fil(D::Envoyer {
                demande,
                ik: ik()?,
                quoi: Neuf::Texte {
                    x: texte()?,
                    cite: id(),
                },
                minuteur: r.entier("minuteur")?.try_into().ok()?,
            }),
            "modifier" => agir(Acte::Modifier(texte()?)),
            "effacer" => agir(Acte::Supprimer {
                pour_deux: r.vrai("oui")?,
            }),
            "telecharger" => agir(if r.vrai("oui")? {
                Acte::Telecharger
            } else {
                Acte::Arreter
            }),
            "reagir" => agir(Acte::Reagir(r.mot("texte")?.to_owned())),
            "epingler" => agir(Acte::Epingler(r.vrai("oui")?)),
            "garder_en_haut" => agir(Acte::Haut(r.vrai("oui")?)),
            "lister" => {
                let coches = r.liste("coches")?.iter().map(|x| x.as_bool());
                let (texte, coches) = (texte()?, coches.collect::<Option<_>>()?);
                let e = match r.mot("id") {
                    Some(_) => D::Agir {
                        demande,
                        ik: NOTES,
                        id: id()?,
                        acte: Acte::Lister { texte, coches },
                    },
                    None => D::Envoyer {
                        demande,
                        ik: NOTES,
                        quoi: Neuf::Liste { texte, coches },
                        minuteur: 0,
                    },
                };
                fil(e)
            }
            "cocher" => agir(Acte::Cocher {
                rang: r.entier("rang")?.try_into().ok()?,
                oui: r.vrai("oui")?,
            }),
            "epingler_fil" => fil(D::EpinglerDiscussion {
                demande,
                ik: ik()?,
                pose: r.vrai("oui")?,
            }),
            "nettoyer" => fil(D::Nettoyer {
                demande,
                ik: ik()?,
                pour_deux: r.vrai("oui")?,
            }),
            "renvoyer" => fil(D::Renvoyer {
                demande,
                ik: ik()?,
                id: id(),
            }),
            "publier_moment" | "moments" | "ouvrir_moment" | "mes_moments" | "supprimer_moment"
            | "contester_moment" | "signaler_moment" => {
                suite = match quoi {
                    "publier_moment" => Demande::Publier(n),
                    _ => Demande::Moment(n),
                };
                match self.geste_moment(demande, quoi, r, joint)? {
                    Ok(e) => contact(C::Moment(e)),
                    Err(e) => return Some(Err(e)),
                }
            }
            "lus" => {
                let ids = r.liste("ids")?.iter().map(|x| octets(x.as_str()));
                let (ik, ids) = (ik()?, ids.collect::<Option<Vec<Id>>>()?);
                self.reussir(n, json!({}));
                self.pousser(Evenement::Discussions(D::Vus { ik, ids }));
                return Some(Ok(()));
            }
            _ => return None,
        };
        let e = e?;
        self.demandes.insert(demande, suite);
        let d = self.demandes.values();
        let s_ouvre = self.a_ouvrir.is_some() || { d }.any(|d| matches!(d, Demande::Ouvrir));
        if self.ouverte || !s_ouvre || matches!(e, Evenement::Discussions(_)) {
            self.confier(demande, e);
        } else {
            // L'ouverture finit d'abord, réussie ou non : elle se refait sans attendre son heure.
            self.retenus.push_back((self.soi, demande, e));
            self.a_ouvrir = self.a_ouvrir.map(|_| self.t());
        }
        Some(Ok(()))
    }

    /// Au moteur, s'il a de quoi répondre : sans réseau, ni les contacts ni les conversations ne sont toujours ouverts.
    fn confier(&mut self, demande: u64, e: Evenement) {
        let contacts = self.app.as_ref().and_then(App::contacts);
        let peut = match &e {
            Evenement::Contacts(C::Conversations(_)) | Evenement::Appels(_) => {
                self.conversations().is_some()
            }
            Evenement::Contacts(e) if self.soi.is_some() && !partage(e) => {
                self.conversations().is_some()
            }
            Evenement::Contacts(_) => contacts.is_some(),
            Evenement::Discussions(_) => self.discussions().is_some(),
            _ => true,
        };
        if peut {
            self.pousser(e);
        } else {
            self.rendu(demande, Err("reseau"));
        }
    }

    fn rendre_retenus(&mut self) {
        for (soi, demande, e) in std::mem::take(&mut self.retenus) {
            self.chez(soi, |x| x.confier(demande, e));
        }
    }

    /// Appeler demande que l'autre soit un contact ajouté ici ; lui vérifie de son côté que nous le sommes.
    fn appeler(&mut self, n: u64, quoi: &str, r: &Recu) -> Option<Result<(), Mot>> {
        let demande = self.lien.prendre().numero();
        let e = appels::geste(demande, quoi, self.soi, r)?;
        let ik: Ik = octets(r.mot("ik"))?;
        // Aucun appel sans réseau.
        let jeu = self.vu().filter(|v| v.conversations().is_some());
        let jeu = jeu.and_then(|v| v.jeu());
        let mut l = jeu.iter().flat_map(|j| &j.contacts);
        if !l.any(|c| *c.ik() == ik && !c.hors()) {
            return Some(Err("refuse"));
        }
        if quoi == "appeler" {
            self.demandes.insert(demande, Demande::Ecran(n));
        } else {
            self.reussir(n, json!({}));
        }
        self.confier(demande, Evenement::Appels(e));
        Some(Ok(()))
    }

    /// Ce qui est joint est d'abord scellé ici, en entier ; le message ne part qu'ensuite. Un gros fichier reste où il est.
    fn joindre(&mut self, n: u64, r: &mut Recu) -> Option<Result<(), Mot>> {
        let o = r.octets("o");
        let (joint, taille) = Joint::lire(r, o)?;
        let (ik, minuteur) = (octets(r.mot("ik"))?, r.entier("minuteur")?.try_into().ok()?);
        let sorte = match r.mot("sorte")? {
            "fichier" => SortePiece::Fichier,
            "image" => SortePiece::Image,
            "video" => SortePiece::Video,
            "vocal" => SortePiece::Vocal,
            _ => return None,
        };
        let (mut id, k) = ([0; 16], self.k_contenu.as_ref()?);
        getrandom::fill(&mut id).ok()?;
        let (nom, mime) = (
            Zeroizing::new(r.mot("nom")?.to_owned()),
            r.mot("mime")?.to_owned(),
        );
        let duree_ms = r.entier("duree").and_then(|d| d.try_into().ok());
        if taille > TAILLE_MAX {
            return Some(Err("limite"));
        }
        let (l, p) = (self.lien.clone(), Piece::nouvelle(k, &ik, &id));
        self.ici.copiees.insert((ik, id));
        self.lancer(Box::pin(async move {
            let video = match sorte {
                SortePiece::Image => Some(false),
                SortePiece::Video => Some(true),
                _ => None,
            };
            if let Some(video) = video
                && let Err(e) = sobre(&l, &joint, taille, video).await
            {
                return Fini::Copiee(n, ik, id, Err(e), minuteur);
            }
            let quoi = match joint {
                Joint::Fichier(chemin) if taille > PETIT_MAX => {
                    let vu = l.original(&chemin).await.filter(|x| x.0 == taille);
                    vu.map(|(_, date)| Neuf::Gros {
                        piece: id,
                        nom,
                        mime,
                        taille,
                        original: Original {
                            chemin: Zeroizing::new(chemin),
                            date,
                            absent: false,
                            plein: false,
                        },
                    })
                }
                joint => {
                    let ok = p.copier(&l, &joint, taille).await;
                    ok.then_some(Neuf::Fichier {
                        piece: id,
                        nom,
                        mime,
                        taille,
                        sorte,
                        duree_ms,
                    })
                }
            };
            Fini::Copiee(n, ik, id, quoi.ok_or("stockage"), minuteur)
        }));
        Some(Ok(()))
    }

    fn renvoyer_gros(&mut self, n: u64, r: &Recu) -> Option<Result<(), Mot>> {
        let (ik, id) = (octets(r.mot("ik"))?, octets(r.mot("id"))?);
        let d = self.discussions();
        let chemin = d.and_then(|d| match &d.ligne(&ik, &id)?.corps {
            Corps::Piece(p) => match &p.transfert {
                Transfert::Envoi {
                    original: Some(o), ..
                }
                | Transfert::Perimee(o) => Some(o.chemin.clone()),
                _ => None,
            },
            _ => None,
        });
        let Some(chemin) = chemin else {
            return Some(Err("absent"));
        };
        let l = self.lien.clone();
        self.lancer(Box::pin(async move {
            let la = l.original(&chemin).await.is_some();
            Fini::Retrouve(n, ik, id, la)
        }));
        Some(Ok(()))
    }

    fn copiee(&mut self, n: u64, ik: Ik, piece: Id, quoi: Result<Neuf, Mot>, minuteur: u8) {
        // Une déconnexion a pu se glisser pendant la copie.
        if !self.ici.copiees.contains(&(ik, piece)) {
            return self.rater(n, "absent");
        }
        let quoi = match quoi {
            Ok(quoi) => quoi,
            Err(e) => {
                self.ici.copiees.remove(&(ik, piece));
                self.balayer();
                return self.rater(n, e);
            }
        };
        let demande = self.lien.prendre().numero();
        self.demandes
            .insert(demande, Demande::Joindre(n, ik, piece));
        let e = D::Envoyer {
            demande,
            ik,
            quoi,
            minuteur,
        };
        self.confier(demande, Evenement::Discussions(e));
    }

    /// Octets d'une pièce entière sur ce téléphone.
    fn ouvrir_piece(&mut self, n: u64, r: &Recu) -> Option<Result<(), Mot>> {
        let (ik, id) = (octets(r.mot("ik"))?, octets(r.mot("id"))?);
        let d = self.discussions();
        let l = d.and_then(|d| d.ligne(&ik, &id));
        let Some((l, k)) = l.zip(self.k_contenu.as_ref()) else {
            return Some(Err("absent"));
        };
        let Corps::Piece(p) = &l.corps else {
            return Some(Err("absent"));
        };
        if matches!(p.transfert, Transfert::Reception { .. }) || p.gros() {
            return Some(Err("absent"));
        }
        // Un seul segment, pour un document trop grand pour la mémoire.
        let segment = match r.entier("segment") {
            Some(s) => Some(u32::try_from(s).ok()?),
            None => None,
        };
        if segment.is_none() && p.taille > PIECE_MAX {
            return Some(Err("limite"));
        }
        let (l, taille, p) = (
            self.lien.clone(),
            p.taille,
            Piece::nouvelle(k, &ik, &p.piece),
        );
        self.lancer(Box::pin(async move {
            let o = match segment {
                Some(s) => p.segment(&l, taille, s).await,
                None => p.entiere(&l, taille).await,
            };
            Fini::Ouverte(n, o)
        }));
        Some(Ok(()))
    }

    /// Ne laisse sur le disque que les pièces qu'un message nomme, et celles qu'on copie.
    fn balayer(&mut self) {
        let Some(k) = self.k_contenu.clone() else {
            return;
        };
        let (mut l, mut lues) = (BTreeSet::new(), true);
        self.a_chacune(|x| {
            let gens = x
                .ici
                .noms
                .iter()
                .filter_map(|x| octets(x.split('/').nth(1)));
            let gens: BTreeSet<Ik> = gens.collect();
            let d = x.discussions();
            lues &= d.is_some() || gens.is_empty();
            let nommees = d.into_iter().flat_map(|d| {
                gens.iter().flat_map(|ik| {
                    d.fil(ik).filter_map(|l| match &l.corps {
                        Corps::Piece(p) => Some((*ik, p.piece)),
                        _ => None,
                    })
                })
            });
            let la = nommees.chain(x.ici.copiees.iter().copied());
            l.extend(la.map(|(ik, id)| Piece::nouvelle(&k, &ik, &id).dossier));
        });
        // Une identité illisible pour l'instant a peut-être des pièces à elle.
        if !lues {
            return;
        }
        let pour = Coffret::nouveau(&k).etiquette;
        self.dire(json!({ "a": "pieces_garder", "pour": pour, "l": l }));
    }

    fn conversations(&self) -> Option<&conversations::Conversations> {
        self.vu()?.conversations()
    }

    fn nos_groupes(&self) -> BTreeSet<Ik> {
        self.conversations()
            .map_or(BTreeSet::new(), |c| c.groupes().copied().collect())
    }

    /// Groupes et canaux.
    fn nos_lieux(&self) -> BTreeSet<Ik> {
        let canaux = self
            .conversations()
            .into_iter()
            .flat_map(|c| c.canaux().canaux());
        canaux.copied().chain(self.nos_groupes()).collect()
    }

    /// Contact avec qui nous avons une discussion.
    fn joignable(&self, ik: &Ik) -> bool {
        let c = self.conversations();
        self.pseudo(ik).is_some() && c.is_some_and(|c| c.en_conversation(ik))
    }

    fn reussir(&mut self, n: u64, r: Value) {
        if self.geste_fini(n, Ok(())).is_none() {
            return;
        }
        self.fins.push(json!({ "a": "fin", "n": n, "ok": r }));
    }

    fn rendre_octets(&mut self, n: u64, o: Secret) {
        let rang = self.lien.prendre().sortie.poser(o);
        self.fins
            .push(json!({ "a": "fin", "n": n, "ok": {}, "o": rang }));
    }

    fn rater(&mut self, n: u64, e: Mot) {
        let fin = match self.geste_fini(n, Err(e)) {
            None => return,
            Some(Ok(v)) => json!({ "a": "fin", "n": n, "ok": v }),
            Some(Err(e)) => json!({ "a": "fin", "n": n, "erreur": e }),
        };
        self.fins.push(fin);
    }

    fn rendre<T>(&mut self, n: u64, r: Result<T, Mot>, v: impl FnOnce(T) -> Value) {
        match r {
            Ok(x) => self.reussir(n, v(x)),
            Err(e) => self.rater(n, e),
        }
    }

    // ------------------------------------------------------------ cérémonies

    fn avancer(&mut self) {
        loop {
            let mut finis = Vec::new();
            self.flots.retain_mut(|(soi, f)| match avancer(f) {
                Some(x) => {
                    finis.push((*soi, x));
                    false
                }
                None => true,
            });
            if finis.is_empty() {
                return;
            }
            for (soi, f) in finis {
                self.chez(soi, |x| x.finir(f));
            }
        }
    }

    fn finir(&mut self, f: Fini) {
        if !matches!(
            f,
            Fini::Rien
                | Fini::Etat(_)
                | Fini::Partie(_)
                | Fini::Copiee(..)
                | Fini::Retrouve(..)
                | Fini::Ouverte(..)
                | Fini::Passkey(None, _)
                | Fini::Prouve(..)
                | Fini::Signee(..)
        ) {
            self.occupe = false;
        }
        match f {
            Fini::Rien => {}
            Fini::Libre(n, i, r) => {
                self.inscription = i;
                self.rendre(n, r, |libre| json!({ "libre": libre }));
            }
            Fini::Creee(n, i, r) => {
                self.inscription = Some(i);
                self.rendre(n, r, |cle| json!({ "cle": *cle }));
            }
            Fini::Inscrite(n, i, r) => {
                self.inscription = i;
                self.installer(n, r);
            }
            Fini::Passee(n, Ok(Passage::Entre(e))) => self.installer(n, Ok(e)),
            Fini::Passee(n, Ok(Passage::Code(a))) => {
                self.attente = Some(a);
                self.rater(n, "code");
            }
            Fini::Passee(n, Ok(Passage::Ici(k, sans))) => {
                match sans {
                    // Ce que le serveur a dit en dernier vaut encore.
                    Sans::Reseau => {}
                    Sans::Compte => (self.absent, self.banni) = (true, None),
                    Sans::Banni(b) => (self.absent, self.banni) = (false, Some(b)),
                }
                let r = self.rouvrir(k);
                self.rendre(n, r, |()| json!({}));
            }
            Fini::Passee(n, Ok(Passage::Banni(b))) => {
                self.banni = Some(b);
                self.rater(n, "banni");
            }
            Fini::Passee(n, Err(e)) => {
                self.chercher_preuve();
                self.rater(n, e);
            }
            Fini::Code(n, a, r) => {
                self.attente = a;
                self.installer(n, r);
            }
            Fini::Installee(n, par_cle, r) => match r {
                Ok(x) => self.installee(n, par_cle, *x),
                Err(e) => self.rater(n, e),
            },
            Fini::Deverrouillee(n, r) => match r.and_then(|k| self.rouvrir(k)) {
                Ok(()) => self.reussir(n, json!({})),
                Err(e) => self.rater(n, e),
            },
            Fini::Passkey(n, r) => {
                if let (Ok(p), Some(c)) = (&r, &mut self.compte) {
                    c.passkey = Some(p.clone());
                    self.garder_compte();
                }
                if let Some(n) = n {
                    self.rendre(n, r, |_| json!({}));
                }
            }
            Fini::Cle(n, r) => self.rendre(
                n,
                r,
                |(cle, confirmee)| json!({ "cle": *cle, "confirmee": confirmee }),
            ),
            Fini::CodeDonne(n, r) => {
                self.rendre(n, r, |(code, fin)| json!({ "code": code, "fin": fin }));
            }
            Fini::Supprime(n, Ok(())) => self.supprimer(Some(n)),
            // Le serveur veut une passkey récente : elle se redemande à son retour.
            Fini::Supprime(n, Err("reseau")) if self.app.is_some() && !self.verrouille => {
                self.a_verifier = Some(self.t());
                let mut r = Recu::vide("supprimer");
                let quand = self.heure().or(self.date_ms).unwrap_or(0);
                let (accueil, l) = self.ici.gestes.accueillir("supprimer", &mut r, quand);
                let (Accueil::Libre(cle) | Accueil::Derriere(cle)) = accueil else {
                    return self.rater(n, "reseau");
                };
                self.garder(l, Pour::Geste(cle));
                let v = self.ici.gestes.attend(cle);
                self.reussir(n, v);
            }
            Fini::Supprime(n, Err(e)) => {
                // La réponse a pu se perdre : l'état du compte le dira.
                self.a_verifier = self.compte.as_ref().map(|_| self.t());
                self.rater(n, e);
            }
            Fini::Etat(r) => self.etat(r.as_ref()),
            Fini::Retrouve(n, _, _, false) => self.rater(n, "introuvable"),
            Fini::Retrouve(n, ik, id, true) => {
                let demande = self.lien.prendre().numero();
                self.demandes.insert(demande, Demande::Ecran(n));
                self.pousser(Evenement::Discussions(D::Renvoyer {
                    demande,
                    ik,
                    id: Some(id),
                }));
            }
            Fini::Copiee(n, ik, id, quoi, minuteur) => self.copiee(n, ik, id, quoi, minuteur),
            Fini::Prouve(n, _, Ok(_)) if self.app.is_none() || self.verrouille => {
                self.rater(n, "absent");
            }
            Fini::Signee(demande, preuve) => {
                let e = D::Signe { demande, preuve };
                self.pousser(Evenement::Discussions(e));
            }
            Fini::Prouve(n, _, Err(e)) => self.rater(n, e),
            Fini::Prouve(n, lien, Ok(preuve)) => {
                let demande = self.lien.prendre().numero();
                self.demandes.insert(demande, Demande::Ecran(n));
                let e = L::Demander {
                    demande,
                    lien,
                    entree: Vec::new(),
                    preuve,
                };
                let e = Evenement::Contacts(C::Conversations(V::Lien(e)));
                self.confier(demande, e);
            }
            Fini::Ouverte(n, o) => match o {
                Some(o) => self.rendre_octets(n, o),
                None => self.rater(n, "absent"),
            },
            Fini::Partie(n) => {
                self.chercher_preuve();
                if let Some(n) = n {
                    self.reussir(n, json!({}));
                }
            }
        }
    }

    fn chercher_preuve(&mut self) {
        let l = self.lien.clone();
        self.lancer(Box::pin(async move {
            porte::prevoir(l).await;
            Fini::Rien
        }));
    }

    /// Entré : les clés au trousseau d'abord, puis ce qui s'ouvre avec elles.
    fn installer(&mut self, n: u64, r: Result<Entre, Mot>) {
        let e = match r {
            Ok(e) => e,
            Err(e) => return self.rater(n, e),
        };
        let connu = self.compte.as_ref();
        let connu = connu.filter(|c| c.h == e.h && !e.remplace);
        let gardees = connu.and_then(|c| {
            let k = ouvrir_contenu(&e.k_compte, &e.h, &c.contenu).ok()?;
            Some((
                self.k_veille.clone()?,
                k,
                c.contenu,
                c.pseudo.clone(),
                c.verrou,
            ))
        });
        // Déconnecté d'ici : ce compte retrouve ce qu'il y avait laissé.
        let laisse = self.gardes.iter().find_map(|(nom, o)| {
            let contenu: Enveloppe = o[..].try_into().ok().filter(|_| !nom.contains('.'))?;
            let k = ouvrir_contenu(&e.k_compte, &e.h, &contenu).ok()?;
            Some((nom, k, contenu))
        });
        let autre = gardees.is_none().then(|| {
            let mut l = self.sans_enveloppe();
            let veille = self.k_veille.as_ref().filter(|_| self.depart.is_none());
            l.extend(veille.map(|k| Coffret::nouveau(k).etiquette));
            if e.remplace {
                l.extend(laisse.as_ref().map(|x| x.0.clone()));
                l.extend(
                    self.etiquette()
                        .filter(|_| self.compte.as_ref().is_some_and(|c| c.h == e.h)),
                );
            }
            l
        });
        let neuves = || {
            let v = match self.k_veille.clone().filter(|_| self.depart.is_some()) {
                Some(v) => v,
                None => tirer().ok()?,
            };
            let laisse = laisse.filter(|_| !e.remplace).map(|(_, k, env)| (k, env));
            let (k, env) = laisse.or_else(|| {
                let k = tirer().ok()?;
                let env = sceller_contenu(&hasard(), &e.k_compte, &e.h, &k).ok()?;
                Some((k, env))
            })?;
            Some((v, k, env, String::new(), Verrou::DEFAUT))
        };
        let Some((k_veille, k_contenu, contenu, pseudo, verrou)) = gardees.or_else(neuves) else {
            return self.rater(n, "interne");
        };
        let compte = Compte {
            h: e.h,
            pseudo,
            contenu,
            passkey: e.passkey,
            verrou,
        };
        let coffret = Coffret::nouveau(&k_veille);
        let scelle = coffret.sceller(COMPTE, &compte.en_octets(Some(&e.session)));
        let Ok(scelle) = scelle else {
            return self.rater(n, "interne");
        };
        let (l, par_cle) = (self.lien.clone(), e.par_cle);
        let ecrits = vec![
            (coffret.range(COMPTE), Some(scelle)),
            (
                Coffret::nouveau(&k_contenu).etiquette,
                Some(Zeroizing::new(contenu.to_vec())),
            ),
        ];
        self.occupe = true;
        self.lancer(Box::pin(async move {
            let secret = |k: &Cle| Some(Zeroizing::new(k.to_vec()));
            let ok = l.trousseau("veille", secret(&k_veille)).await
                && l.trousseau("contenu", secret(&k_contenu)).await
                && l.ranger(autre.as_deref().unwrap_or_default(), ecrits).await;
            if ok {
                l.prendre().session = Some(e.session);
            }
            let k_compte = e.k_compte;
            let x = ok.then(|| {
                Box::new(Installe {
                    compte,
                    k_veille,
                    k_contenu,
                    k_compte,
                    autre,
                })
            });
            Fini::Installee(n, par_cle, x.ok_or("stockage"))
        }));
    }

    fn installee(&mut self, n: u64, par_cle: bool, x: Installe) {
        let t = self.t();
        if let Some(vides) = x.autre {
            self.oublier_puces();
            self.lacher();
            self.gardes
                .retain(|(nom, _)| !vides.iter().any(|v| de_l_etiquette(nom, v)));
        }
        let (h, k) = (x.compte.h, x.k_compte.clone());
        self.compte = Some(x.compte);
        self.k_veille = Some(x.k_veille);
        self.k_contenu = Some(x.k_contenu);
        self.k_compte = Some(x.k_compte);
        self.inscription = None;
        self.attente = None;
        (self.session_finie, self.absent, self.banni) = (false, false, None);
        self.verrouille = false;
        self.garder_cle();
        if self.app.is_none() {
            self.monter();
        }
        self.a_verifier = Some(t);
        self.maintenant();
        self.tout_montrer();
        self.reussir(n, json!({}));
        if par_cle {
            let mois = self.heure().map(mois_de);
            if let Some(mois) = mois {
                let demande = self.muette();
                let quoi = profil::Changement::CleVerifiee(mois);
                let e = profil::Evenement::Changer { demande, quoi };
                self.pousser(Evenement::Profil(e));
            }
            let l = self.lien.clone();
            self.lancer(Box::pin(async move {
                Fini::Passkey(None, porte::ajouter_passkey(l, h, k).await)
            }));
        }
    }

    /// La passkey a rendu la clé du compte.
    fn rouvrir(&mut self, k: Cle) -> Result<(), Mot> {
        let c = self.compte.as_ref().ok_or("absent")?;
        let contenu = ouvrir_contenu(&k, &c.h, &c.contenu).map_err(|_| "refuse")?;
        self.k_compte = Some(k);
        if self.k_contenu.is_none() {
            // Oubliée après 24 h sans réseau : de retour au trousseau.
            let (l, o) = (self.lien.clone(), Zeroizing::new(contenu.to_vec()));
            self.k_contenu = Some(contenu);
            self.lancer(Box::pin(async move {
                l.trousseau("contenu", Some(o)).await;
                Fini::Rien
            }));
        }
        if self.app.is_none() {
            self.garder_cle();
            self.monter();
        }
        self.verrouille = false;
        self.pousser(Evenement::Deverrouillee);
        self.maintenant();
        self.tout_montrer();
        Ok(())
    }

    fn verrouiller(&mut self) {
        self.verrouille = true;
        self.recacher();
        self.chez(self.vue, |x| x.ici.regardes.clear());
    }

    // ------------------------------------------------------------ session

    fn verifier(&mut self) {
        let t = self.t();
        self.a_verifier = Some(t + ETAT);
        if self.session_finie || self.compte.is_none() {
            self.a_verifier = None;
            return;
        }
        let l = self.lien.clone();
        self.lancer(Box::pin(
            async move { Fini::Etat(l.http(compte::etat()).await) },
        ));
    }

    /// Heure du serveur, exacte ou au moins.
    fn heure(&self) -> Option<u64> {
        let t = self.t();
        if let Some(h) = self.app.as_ref().and_then(|a| a.heure(t)) {
            return Some(h);
        }
        let (c, a) = (self.compte.as_ref()?, self.ancre.as_ref()?);
        let (h, _) = hors_ligne::reprendre(a, &b64u(&c.h), t, &self.demarrage)?;
        Some(h.maintenant())
    }

    fn etat(&mut self, r: Option<&Recue>) {
        if self.compte.is_none() {
            return;
        }
        let heure = match r {
            Some(_) => self.date_ms.or_else(|| self.heure()),
            None => self.heure(),
        };
        let lue = r.map(Recue::lue);
        let ordre = self.veille.etat(lue.as_ref(), heure);
        if r.is_some_and(|r| r.statut == 200) {
            self.joint = true;
            let o = Zeroizing::new(self.veille.en_octets());
            self.garder_ferme(VEILLE, &o);
        }
        match ordre {
            // Jamais joint : rien ne dit depuis quand.
            Some(Ordre::Fermer) if !self.joint => {}
            Some(o) => self.obeir(o),
            None => {}
        }
    }

    fn obeir(&mut self, o: Ordre) {
        match o {
            Ordre::Verrouiller => self.verrouiller(),
            Ordre::Reconnecter => {
                self.session_finie = true;
                self.lien.prendre().session = None;
                self.garder_compte();
                self.a_ouvrir = None;
                self.verrouiller();
            }
            Ordre::Fermer => {
                // L'hôte oublie la clé, puis repart d'une tête neuve avec ce qui est gardé.
                let l = self.lien.clone();
                self.lacher();
                self.verrouille = true;
                (self.k_contenu, self.k_compte) = (None, None);
                self.lancer(Box::pin(async move {
                    l.trousseau("contenu", None).await;
                    l.prendre().sortie.dire(json!({ "a": "relancer" }));
                    Fini::Rien
                }));
            }
            Ordre::Effacer => self.partir(None, true),
            Ordre::Supprimer => self.supprimer(None),
        }
    }

    /// Étiquette du contenu du compte ouvert, même quand sa clé est oubliée.
    fn etiquette(&self) -> Option<String> {
        if let Some(k) = &self.k_contenu {
            return Some(Coffret::nouveau(k).etiquette);
        }
        let c = self.compte.as_ref()?;
        let l = self.gardes.iter().find(|g| g.1[..] == c.contenu[..])?;
        Some(l.0.clone())
    }

    /// Ce qu'aucun compte ne peut plus rouvrir.
    fn sans_enveloppe(&self) -> Vec<String> {
        let noms = || self.gardes.iter().map(|g| &*g.0);
        let la: BTreeSet<&str> = noms().filter(|n| !n.contains('.')).collect();
        let l: BTreeSet<&str> = noms().filter_map(|n| n.split('.').next()).collect();
        let garde = self.depart.as_ref().and(self.k_veille.as_ref());
        let garde = garde.map(|k| Coffret::nouveau(k).etiquette);
        let l = l.difference(&la).map(|&x| x.to_owned());
        l.filter(|x| Some(x) != garde.as_ref()).collect()
    }

    /// Le compte n'existe plus (D42-236) : plus rien à l'écran tout de suite, sur le disque une fois ses derniers
    /// messages scellés. Un autre départ en cours finit d'abord ; l'état du compte redira l'ordre.
    fn supprimer(&mut self, n: Option<u64>) {
        let (Some(veille), Some(c), None) = (&self.k_veille, &self.compte, &self.depart) else {
            return self.verrouiller();
        };
        let (veille, compte) = (veille.clone(), b64u(&c.h));
        let heure = self.heure().or(self.date_ms).unwrap_or(0);
        self.oublier_puces();
        self.lacher();
        let cles = (veille, self.k_contenu.take());
        let hote = self.reglage.hote.clone();
        self.depart = Some(Depart::nouveau(&self.lien, cles, compte, hote, heure, n));
        self.oublier_compte();
        self.occupe = true;
    }

    fn suivre_depart(&mut self, p: Pas) {
        match p {
            Pas::Rien => {}
            Pas::Parti(n) => {
                self.occupe = false;
                if let Some(k) = &self.k_veille {
                    let c = Coffret::nouveau(k).etiquette;
                    self.gardes.retain(|(nom, _)| !de_l_etiquette(nom, &c));
                }
                let l = self.lien.clone();
                self.lancer(Box::pin(async move {
                    l.trousseau("contenu", None).await;
                    Fini::Partie(n)
                }));
            }
            Pas::Fini => {
                self.depart = None;
                if self.compte.is_none() && !self.occupe {
                    self.oublier_cles();
                }
            }
        }
    }

    /// Aucun compte ici : ses clés non plus, sauf celle d'un départ en cours.
    fn oublier_cles(&mut self) {
        let garde = self.depart.is_some();
        if (self.k_veille.is_none() || garde) && self.k_contenu.is_none() {
            return;
        }
        self.k_contenu = None;
        self.k_veille.take_if(|_| !garde);
        let l = self.lien.clone();
        self.lancer(Box::pin(async move {
            l.trousseau("contenu", None).await;
            if !garde {
                l.trousseau("veille", None).await;
            }
            Fini::Rien
        }));
    }

    /// Ce téléphone quitte le compte. `effacer` : rien n'en reste ; sinon son contenu attend, scellé, qu'il revienne
    /// (D42-161).
    fn partir(&mut self, n: Option<u64>, effacer: bool) {
        let veille = self.k_veille.as_ref().map(|k| Coffret::nouveau(k));
        let garde = self.depart.is_some();
        let (mut vider, mut ecrits) = (Vec::new(), Vec::new());
        match veille {
            Some(c) if garde => ecrits.extend(du_compte(&c)),
            c => vider.extend(c.map(|c| c.etiquette)),
        }
        vider.extend(self.etiquette().filter(|_| effacer));
        let contenu = self.k_contenu.as_ref().map(|k| Coffret::nouveau(k));
        if let Some(c) = contenu {
            ecrits.push((c.range("jetons"), None));
            self.a_chacune(|x| {
                let l = x.ici.gestes.noms().map(|g| (c.range(&x.nom(&g)), None));
                ecrits.extend(l.collect::<Vec<_>>());
            });
        }
        self.oublier_puces();
        self.lacher();
        self.oublier_compte();
        self.k_veille.take_if(|_| !garde);
        let l = self.lien.clone();
        self.lancer(Box::pin(async move {
            l.ranger(&vider, ecrits).await;
            l.prendre().sortie.dire(json!({ "a": "relire" }));
            l.trousseau("contenu", None).await;
            if !garde {
                l.trousseau("veille", None).await;
            }
            if l.prendre().session.is_some() {
                l.http(compte::deconnecter()).await;
            }
            l.prendre().session = None;
            Fini::Partie(n)
        }));
    }

    /// Plus de compte ouvert dans la tête ; la clé `veille` reste à l'appelant.
    fn oublier_compte(&mut self) {
        self.compte = None;
        (self.k_contenu, self.k_compte) = (None, None);
        (self.veille, self.joint, self.ancre) = (Veille::default(), false, None);
        (self.verrouille, self.session_finie) = (false, false);
        (self.absent, self.banni) = (false, None);
        self.gardes.clear();
        self.a_verifier = None;
    }

    /// Ferme la machine du moteur ; rien de gardé ne change.
    fn lacher(&mut self) {
        if self.app.is_some() {
            self.donner(Evenement::Fermer);
        }
        self.a_chacune(|x| {
            for (n, v) in x.ici.gestes.lacher() {
                let r = x.ici.gestes.attend(v.cle);
                if v.ecran {
                    x.fins.push(json!({ "a": "fin", "n": n, "ok": r }));
                }
                x.demandes.retain(|_, d| d.ecran() != Some(n));
            }
        });
        self.app = None;
        self.ouverte = false;
        self.file.clear();
        self.retenus.clear();
        let l = std::mem::take(&mut self.demandes);
        for d in l.into_values() {
            if let Some(n) = d.ecran() {
                self.rater(n, "absent");
            }
        }
        for p in std::mem::take(&mut self.attendus).into_values() {
            if let (_, Pour::Code(n, _)) = p {
                self.rater(n, "absent");
            }
        }
        self.versions.clear();
        self.coffres = Default::default();
        self.reglages = None;
        (self.ici, self.vue) = (Tenue::default(), None);
        self.autres.clear();
        self.appels = Appels::default();
        (self.reveil_app, self.a_ouvrir, self.a_relever) = (None, None, None);
        self.a_dire = None;
    }

    // ------------------------------------------------------------ rangement

    /// Sous la clé du contenu, d'un bloc.
    fn garder(&mut self, l: Vec<(String, Option<Secret>)>, pour: Pour) {
        let Some(k) = &self.k_contenu else { return };
        let c = Coffret::nouveau(k);
        let l = l.into_iter().map(|(nom, o)| {
            let nom = self.nom(&nom);
            let o = o.map(|o| c.sceller(&nom, &o)).transpose()?;
            Ok((nom, o))
        });
        let l: Result<Vec<_>, shhdrop_core::Error> = l.collect();
        match l {
            Ok(l) => {
                if self.soi.is_some() {
                    for (nom, o) in &l {
                        match o {
                            Some(o) => self.ici.reserve.insert(nom.clone(), o.clone()),
                            None => self.ici.reserve.remove(nom),
                        };
                    }
                }
                let l = l.into_iter().map(|(nom, o)| (c.range(&nom), o)).collect();
                let n = self.lien.prendre().ranger(&[], l);
                self.attendre(n, pour);
            }
            Err(_) => self.repondre_moteur(pour, Rep::Range(false)),
        }
    }

    fn garder_cachees(&mut self, pour: Pour) {
        let o = Zeroizing::new(self.ici.cachees.en_octets());
        self.garder(vec![("cachees".to_owned(), Some(o))], pour);
    }

    /// Sous la clé lisible compte fermé.
    fn garder_ferme(&mut self, nom: &str, o: &[u8]) {
        let Some(k) = &self.k_veille else { return };
        let c = Coffret::nouveau(k);
        if let Ok(o) = c.sceller(nom, o) {
            let n = self
                .lien
                .prendre()
                .ranger(&[], vec![(c.range(nom), Some(o))]);
            self.attendre(n, Pour::Rien);
        }
    }

    fn garder_compte(&mut self) {
        let Some(c) = &self.compte else { return };
        let o = c.en_octets(self.lien.prendre().session.as_ref());
        self.garder_ferme(COMPTE, &o);
    }

    fn garder_cle(&mut self) {
        if let Some(k) = &self.k_compte {
            let o = Zeroizing::new(k.to_vec());
            self.garder(vec![("cle".to_owned(), Some(o))], Pour::Rien);
        }
    }

    /// Ouvre la machine du moteur avec ce qui est gardé.
    fn monter(&mut self) {
        let (Some(k), Some(compte)) = (&self.k_contenu, &self.compte) else {
            return;
        };
        let c = Coffret::nouveau(k);
        let mut simples = BTreeMap::new();
        let (mut enregistrements, mut fils) = (Vec::new(), Vec::new());
        let (mut ajoutees, mut reserves, mut departs) = (Vec::new(), Vec::new(), Vec::new());
        for (range, o) in std::mem::take(&mut self.gardes) {
            let Some((nom, clair)) = c.ouvrir(&range, &o) else {
                if !de_l_etiquette(&range, &c.etiquette) {
                    self.gardes.push((range, o));
                }
                continue;
            };
            if let (Some(id), reste) = depart::a_qui(&nom) {
                if reste == "depart" {
                    departs.push((id, clair));
                } else {
                    ajoutees.push((id, reste.to_owned(), clair));
                }
                reserves.push((id, nom, o));
            } else if let Some(x) = depart::boite(&nom, &clair) {
                self.versions.insert(x.boite, x.version);
                enregistrements.push(x);
            } else if nom.starts_with("f/") {
                fils.extend(ligne(&nom, clair));
                self.ici.noms.insert(nom);
            } else {
                simples.insert(nom, clair);
            }
        }
        if self.k_compte.is_none() {
            self.k_compte = cle_de(simples.remove("cle"));
        }
        let Some(k_compte) = self.k_compte.clone() else {
            // Sans elle, rien ne s'ouvre : la passkey la redonnera.
            self.verrouille = true;
            return;
        };
        let (h, mut copies) = (compte.h, [(0, None), (0, None)]);
        for s in [Sorte::Profil, Sorte::Prive] {
            let o = simples.remove(&*format!("coffre/{}", rang(s)));
            let lu = o.as_ref().and_then(|o| o.split_first_chunk());
            if let Some((v, blob)) = lu {
                let v = u64::from_be_bytes(*v);
                copies[rang(s)] = (v, ouvrir_coffre(s, &k_compte, &h, v, blob));
            }
        }
        let [profil, prive] = copies;
        self.reglages = simples.remove("reglages");
        for (x, o) in simples.extract_if(.., |x, _| {
            x == "local" || x == "cachees" || x.starts_with("g/")
        }) {
            self.ici.relire(&x, o);
        }
        self.app = Some(App::nouvelle(Ouverture {
            profil: Coffre::ouvrir(profil.0, profil.1),
            prive: Coffre::ouvrir(prive.0, prive.1),
            appareil: simples.remove("appareil"),
            compte: b64u(&h),
            enregistrements,
            discussions: fils,
            hote: self.reglage.hote.clone(),
            jetons: simples.remove("jetons"),
            departs,
            ecarts: simples.remove("ecarts").map_or(Vec::new(), |o| o.to_vec()),
            telephone: self.telephone.clone(),
            ancre: self.ancre.clone(),
            hors_ligne: simples.remove("hors_ligne"),
            demarrage: self.demarrage.clone(),
        }));
        for (id, nom, o) in reserves {
            self.chez(Some(id), |x| x.ici.reserve.insert(nom, o));
        }
        for (id, nom, o) in ajoutees {
            if let Some(x) = depart::boite(&nom, &o) {
                self.versions.insert(x.boite, x.version);
            } else {
                self.chez(Some(id), |x| x.ici.relire(&nom, o));
            }
        }
        self.essais = 0;
        self.a_ouvrir = Some(self.t());
        self.tout_montrer();
    }

    // ------------------------------------------------------------ moteur

    fn conversation(&mut self, e: V) {
        self.pousser(Evenement::Contacts(C::Conversations(e)));
    }

    /// Événement de la connexion `c`, rendu à qui l'a ouverte.
    fn connexion(&mut self, c: u64, e: impl FnOnce(u64) -> V) {
        let (rang, connexion) = depart::connexion(c);
        if c & CONNEXIONS != 0 {
            if let Some(d) = &mut self.depart {
                d.conversation(&self.lien, rang, e(connexion));
            }
        } else if rang == 0 {
            self.conversation(e(connexion));
        } else if let Some((soi, _)) = self.autres.iter().find(|x| x.1.rang == rang) {
            self.chez(*soi, |x| x.conversation(e(connexion)));
        }
    }

    /// Numéro, pour l'hôte, d'une connexion de cette identité.
    fn ligne(&self, connexion: u64) -> u64 {
        depart::ligne(self.ici.rang, connexion)
    }

    fn muette(&mut self) -> u64 {
        let n = self.lien.prendre().numero();
        self.demandes.insert(n, Demande::Muette);
        n
    }

    /// Vrai : quelque chose vient d'être fait.
    fn echeances(&mut self) -> bool {
        let t = self.t();
        let du = |x: &mut Option<u64>| x.take_if(|a| *a <= t).is_some();
        if du(&mut self.reveil_app) {
            self.pousser(Evenement::Heure);
        } else if du(&mut self.a_ouvrir) {
            let demande = self.lien.prendre().numero();
            self.demandes.insert(demande, Demande::Ouvrir);
            self.pousser(Evenement::Ouvrir { demande });
            self.lire_identites();
        } else if du(&mut self.a_relever) {
            self.a_relever = self.partie.is_none().then_some(t + RELEVE);
            self.ouvrir_identites();
            self.a_chacune(|x| {
                if x.conversations().is_some() {
                    let demande = x.lien.prendre().numero();
                    x.demandes.insert(demande, Demande::Relever);
                    x.pousser(Evenement::Contacts(C::Relever { demande }));
                }
            });
        } else if du(&mut self.a_dire) {
            self.patienter(t);
        } else if du(&mut self.a_verifier) {
            self.verifier();
        } else if let Some(d) = self.depart.as_mut()
            && du(&mut d.reveil)
        {
            d.evenement(&self.lien, suppression::Evenement::Heure);
        } else {
            return false;
        }
        true
    }

    /// Un geste tarde : l'écran apprend qu'il est gardé, et les suivants ne l'attendent plus.
    fn patienter(&mut self, t: u64) {
        self.a_chacune(|x| {
            let moteur = x.conversations().is_some();
            let (dits, ecrits, suite) = x.ici.gestes.patienter(t, moteur);
            for (n, v) in dits {
                x.fins.push(json!({ "a": "fin", "n": n, "ok": v }));
            }
            if !ecrits.is_empty() {
                x.garder(ecrits, Pour::Rien);
            }
            x.a_dire = [x.a_dire, suite].into_iter().flatten().min();
            x.rejouer();
        });
    }

    fn donner(&mut self, e: Evenement) {
        let mut alea = [0; 2];
        // Ne règle qu'un délai de reconnexion : un tirage raté ne gêne rien.
        let _ = getrandom::fill(&mut alea);
        let m = Moment {
            t: self.t(),
            date_ms: self.date_ms,
            alea: u16::from_ne_bytes(alea),
        };
        let conv = match &e {
            Evenement::Contacts(C::Conversations(_)) => Some(None),
            Evenement::Contacts(C::De { id, evenement }) => {
                matches!(**evenement, C::Conversations(_)).then_some(Some(*id))
            }
            _ => None,
        };
        let Some(app) = &mut self.app else { return };
        for a in app.traiter(&m, e) {
            self.faire(a);
        }
        if let Some(soi) = conv {
            self.chez(soi, |x| {
                x.ici.a_montrer.extend(x.ici.en_route.iter().copied())
            });
        }
    }

    fn faire(&mut self, a: Action) {
        use coffres::Action as K;
        match a {
            Action::Ouverte { demande, resultat } => {
                self.demandes.remove(&demande);
                self.ouverture(resultat);
            }
            Action::Reveiller { a } => self.reveil_app = Some(a),
            Action::Profil(K::Fait { demande, resultat }) => {
                self.profil_lu();
                self.rendu(demande, resultat.map_err(mot_profil));
            }
            Action::Profil(a) => self.coffre(Sorte::Profil, a),
            Action::Contacts(contacts::Action::De { id, action }) => {
                self.chez(Some(id), |x| x.contact(*action));
            }
            Action::Contacts(a) => self.contact(a),
            Action::Discussions(a) => self.fil(a),
            Action::DiscussionsDe { id, action } => self.chez(Some(id), |x| x.fil(action)),
            Action::Ecarts { octets } => {
                let l = vec![("ecarts".to_owned(), Some(Zeroizing::new(octets)))];
                self.garder(l, Pour::Rien);
            }
            Action::HorsLigne { octets } => {
                self.garder(vec![("hors_ligne".to_owned(), Some(octets))], Pour::Rien);
            }
            Action::Ancre { octets } => {
                self.garder_ferme(ANCRE, &octets);
                self.ancre = Some(octets);
            }
            Action::Appels(appels_moteur::Action::Appele { demande, resultat }) => {
                self.rendu(demande, resultat.map_err(|_| "deja"));
            }
            Action::Appels(a) => {
                let heure = self.heure().unwrap_or(0);
                let mut p = self.lien.prendre();
                self.appels.faire(&mut p.sortie, a, heure);
            }
            Action::Couper(c) => appels::couper(&mut self.lien.prendre().sortie, c),
        }
    }

    fn ouverture(&mut self, r: Result<(), app::Erreur>) {
        let t = self.t();
        match r {
            Ok(()) => {
                self.a_chacune(Self::taire);
                self.rendre_retenus();
                self.ouvrir_identites();
                self.ouverte = true;
                self.balayer();
                self.essais = 0;
                self.a_relever = self.partie.is_none().then_some(t);
                self.profil_lu();
                self.tout_montrer();
            }
            Err(app::Erreur::Ferme | app::Erreur::EnCours) => {}
            Err(_) => {
                self.rendre_retenus();
                self.essais += 1;
                let attente = (REFAIRE * self.essais).min(REFAIRE_MAX);
                // Sans heure : la première réponse du serveur la donne.
                self.a_ouvrir = Some(t + attente);
                self.a_verifier = Some(t);
                self.tout_montrer();
            }
        }
    }

    /// Ce que la porte doit savoir compte fermé.
    fn profil_lu(&mut self) {
        let (Some(p), Some(c)) = (self.app.as_ref().and_then(App::profil), &mut self.compte) else {
            return;
        };
        let verrou = p.verrou.unwrap_or(Verrou::DEFAUT);
        if c.pseudo != p.pseudo || c.verrou != verrou {
            (c.pseudo, c.verrou) = (p.pseudo.clone(), verrou);
            self.garder_compte();
        }
    }

    fn rendu(&mut self, demande: u64, r: Result<(), Mot>) {
        match self.demandes.remove(&demande) {
            Some(Demande::Ecran(n) | Demande::Ajouter(n, ..) | Demande::Lier(n, ..)) => {
                self.rendre(n, r, |()| json!({}));
            }
            Some(Demande::Moment(n)) => self.fin_moment(demande, n, r.map(|()| json!({}))),
            Some(Demande::Publier(n)) => {
                self.publie(n, r.map(|()| json!({})));
            }
            Some(Demande::EnLigne(n)) => {
                self.rendre(n, r, |()| json!({}));
                self.relever();
            }
            Some(Demande::Creer(n, avant)) => {
                let ne = self.nos_lieux().into_iter().find(|g| !avant.contains(g));
                let r = r.and_then(|()| ne.ok_or("interne"));
                self.rendre(n, r, |ik| json!({ "ik": b64u(&ik) }));
            }
            Some(Demande::Joindre(n, ik, id)) => {
                self.ici.copiees.remove(&(ik, id));
                if r.is_err() {
                    self.balayer();
                }
                self.rendre(n, r, |()| json!({}));
            }
            _ => {}
        }
    }

    fn coffre(&mut self, s: Sorte, a: coffres::Action) {
        use coffres::Action as K;
        let (Some(k), Some(c)) = (&self.k_compte, &self.compte) else {
            return;
        };
        match a {
            K::Lire { requete } => {
                let q = Requete {
                    methode: Methode::Get,
                    route: route(s),
                    session: true,
                    corps: CorpsHttp::Aucun,
                    jeton: None,
                };
                let n = self.lien.prendre().http(&q);
                self.attendre(n, Pour::Lire(s, requete));
            }
            K::Sceller {
                requete,
                si_version,
                version,
                json,
            } => {
                let Some(blob) = sceller_coffre(s, k, &c.h, version, &json) else {
                    return self.coffre_ecrit(s, requete, Ecrit::Echec(Echec::Autre));
                };
                let corps = json!({ "if_gen": si_version, "blob": b64u(&blob) });
                let q = Requete {
                    methode: Methode::Put,
                    route: route(s),
                    session: true,
                    corps: CorpsHttp::Json(Zeroizing::new(corps.to_string().into_bytes())),
                    jeton: None,
                };
                let n = self.lien.prendre().http(&q);
                let pour = Pour::Ecrire(s, requete, version, blob);
                self.attendre(n, pour);
            }
            K::Retenir { rangement, version } => {
                let (v, blob) = &self.coffres[rang(s)];
                if *v != version {
                    return self.coffre_retenu(s, rangement, false);
                }
                let o = Zeroizing::new([&version.to_be_bytes()[..], blob].concat());
                let l = vec![(format!("coffre/{}", rang(s)), Some(o))];
                self.garder(l, Pour::Retenir(s, rangement));
            }
            K::Fait { .. } => {}
        }
    }

    fn coffre_ecrit(&mut self, s: Sorte, requete: u64, resultat: Ecrit) {
        self.pousser(match s {
            Sorte::Profil => Evenement::Profil(profil::Evenement::Ecrit { requete, resultat }),
            Sorte::Prive => Evenement::Contacts(C::CoffreEcrit { requete, resultat }),
        });
    }

    fn coffre_retenu(&mut self, s: Sorte, rangement: u64, ok: bool) {
        self.pousser(match s {
            Sorte::Profil => Evenement::Profil(profil::Evenement::Retenu { rangement, ok }),
            Sorte::Prive => Evenement::Contacts(C::CoffreRetenu { rangement, ok }),
        });
    }

    fn contact(&mut self, a: contacts::Action) {
        use contacts::Action as Q;
        match a {
            Q::Moment(a) => self.moment(a),
            Q::Requete { requete, quoi } => {
                let n = match self.a_part() {
                    None => self.lien.prendre().http(&quoi),
                    Some(x) => self.lien.prendre().http_a_part(&x, &quoi),
                };
                self.attendre(n, Pour::Requete(requete));
            }
            Q::Coffre(a) => self.coffre(Sorte::Prive, a),
            Q::Appareil { ecriture, octets } => {
                let l = vec![("appareil".to_owned(), Some(octets))];
                self.garder(l, Pour::Appareil(ecriture));
            }
            Q::Jetons { ecriture, octets } => {
                let l = vec![("jetons".to_owned(), Some(octets))];
                self.garder(l, Pour::Jetons(ecriture));
            }
            Q::Reponse { demande, resultat }
            | Q::CoffreRelu { demande, resultat }
            | Q::CoffreModifie { demande, resultat }
            | Q::Demandee { demande, resultat } => {
                self.rendu(demande, resultat.map_err(|e| mot_contact(&e)));
            }
            Q::Tranchee { demande, resultat } => {
                self.rendu(demande, resultat.map_err(|e| mot_contact(&e)));
                self.relever();
            }
            Q::Trouve { demande, resultat } => self.trouve(demande, resultat),
            Q::Qr { demande, resultat } | Q::Lien { demande, resultat } => {
                if let Some(Demande::Ecran(n)) = self.demandes.remove(&demande) {
                    let r = resultat.map_err(|e| mot_contact(&e));
                    self.rendre(n, r, |x| json!({ "texte": *x }));
                }
            }
            Q::EtatLien { demande, resultat } => {
                if let Some(Demande::Ecran(n)) = self.demandes.remove(&demande) {
                    let r = resultat.map_err(|e| mot_contact(&e));
                    self.rendre(n, r, |fin| json!({ "fin": fin.map(|s| s * 1000) }));
                }
            }
            Q::Relevees { demande, resultat } => {
                let d = self.demandes.remove(&demande);
                let r = resultat.map(|l| self.ici.recues = l);
                if r.is_ok() {
                    self.ici.gestes.repond = true;
                    if self.soi.is_none() && self.ici.gestes.a_supprimer() && !self.verrouille {
                        self.dire(json!({ "a": "confirmer_suppression" }));
                    }
                    self.rejouer();
                }
                if let Some(Demande::Ecran(n)) = d {
                    self.rendre(n, r.map_err(|e| mot_contact(&e)), |()| json!({}));
                }
            }
            Q::Conversations(a) => self.boite(a),
            Q::Identite { demande, resultat } => self.identite_ouverte(demande, resultat),
            Q::Depart { ecriture, octets } => {
                self.oublier_identite(octets, Pour::Depart(ecriture));
            }
            // Le pont ne gère pas les photos d'un signalement. Le reste ne sort jamais de la machine.
            Q::De { .. }
            | Q::Suggestions { .. }
            | Q::Vignette { .. }
            | Q::Photos { .. }
            | Q::Reveiller { .. } => {}
        }
    }

    fn relever(&mut self) {
        if self.ouverte {
            self.a_relever = Some(self.t());
        }
    }

    fn trouve(&mut self, demande: u64, r: Result<Option<contacts::Resultat>, contacts::Erreur>) {
        let Some(Demande::Ajouter(n, message, hors)) = self.demandes.remove(&demande) else {
            return;
        };
        match r {
            Ok(Some(mut a)) => {
                a.hors = hors;
                let demande = self.lien.prendre().numero();
                self.demandes.insert(demande, Demande::Ecran(n));
                let malgre_ik = false;
                self.pousser(Evenement::Contacts(C::Demander {
                    demande,
                    a,
                    message,
                    malgre_ik,
                }));
            }
            Ok(None) => self.rater(n, "absent"),
            Err(e) => self.rater(n, mot_contact(&e)),
        }
    }

    fn boite(&mut self, a: conversations::Action) {
        use conversations::Action as Q;
        match a {
            Q::Connecter { connexion } => self.dire(
                json!({ "a": "ws_ouvrir", "c": self.ligne(connexion), "a_part": self.a_part() }),
            ),
            Q::Fermer { connexion } => {
                self.dire(json!({ "a": "ws_fermer", "c": self.ligne(connexion) }))
            }
            Q::Envoyer { connexion, octets } => {
                let connexion = self.ligne(connexion);
                let mut p = self.lien.prendre();
                let rang = p.sortie.poser(Zeroizing::new(octets));
                p.sortie
                    .dire(json!({ "a": "ws_envoyer", "c": connexion, "o": rang }));
            }
            Q::Ranger {
                ecriture,
                boite,
                octets,
                version,
                fin: _,
            } => {
                if self.versions.get(&boite).copied().unwrap_or(0) != version {
                    let issue = Issue::Conflit;
                    return self.conversation(V::Range { ecriture, issue });
                }
                let mut o = Zeroizing::new(Vec::with_capacity(8 + octets.len()));
                o.extend_from_slice(&(version + 1).to_be_bytes());
                o.extend_from_slice(&octets);
                let pour = Pour::Boite(ecriture, boite, Some(version + 1));
                self.garder(vec![(format!("b/{}", b64u(&boite)), Some(o))], pour);
            }
            Q::Effacer { ecriture, boite } => {
                let pour = Pour::Boite(ecriture, boite, None);
                self.garder(vec![(format!("b/{}", b64u(&boite)), None)], pour);
            }
            Q::Reponse { demande, resultat } => {
                self.rendu(demande, resultat.map(drop).map_err(mot_conversation));
            }
            Q::AccueilCanal { demande, resultat } => {
                let Some(Demande::Ecran(n)) = self.demandes.remove(&demande) else {
                    return;
                };
                let r = resultat.map_err(mot_conversation);
                self.rendre(n, r, |(ik, nom)| json!({ "ik": b64u(&ik), "nom": nom }));
            }
            Q::LienGroupe { demande, resultat } => {
                let Some(Demande::Lier(n, nom, jours)) = self.demandes.remove(&demande) else {
                    return;
                };
                if let (Ok(l), Some(h), false) = (&resultat, self.heure(), nom.is_empty()) {
                    let fin = u32::try_from(h / (60 * MINUTE)).unwrap_or(u32::MAX);
                    let fin = fin.saturating_add(u32::from(jours) * 24);
                    let (demande, lien) = (self.muette(), l.clone());
                    let nom = NomLien { lien, nom, fin };
                    let e = C::NommerLien { demande, nom };
                    self.pousser(Evenement::Contacts(e));
                }
                let r = resultat.map_err(mot_conversation);
                self.rendre(n, r, |l| json!({ "lien": b64u(&*l) }));
            }
            Q::Groupe { ik } => {
                self.ici.groupes.remove(&ik);
                self.ici.a_montrer.insert(ik);
                let app = self.vu();
                for (ik, id) in app.map_or(Vec::new(), |a| vues::repondues(a, &ik)) {
                    let (demande, pour_deux) = (self.muette(), false);
                    let acte = Acte::Supprimer { pour_deux };
                    self.pousser(Evenement::Discussions(D::Agir {
                        demande,
                        ik,
                        id,
                        acte,
                    }));
                }
            }
            _ => {}
        }
    }

    /// Relit les fiches qui ont changé, oublie celles des groupes quittés.
    fn relire_groupes(&mut self) {
        let l = self.nos_groupes();
        self.ici.groupes.retain(|ik, _| l.contains(ik));
        let (Some(app), soi) = (&self.app, self.soi) else {
            return;
        };
        let Some(c) = (vues::Vu { app, soi }).conversations() else {
            return;
        };
        for ik in l {
            if !self.ici.groupes.contains_key(&ik)
                && let Some(f) = c.fiche(&ik)
            {
                self.ici.groupes.insert(ik, (f, c.liens_groupe(&ik)));
            }
        }
    }

    fn dire(&mut self, a: Value) {
        self.lien.prendre().sortie.dire(a);
    }

    fn fil(&mut self, a: discussions::Action) {
        use discussions::Action as Q;
        match a {
            Q::Ranger {
                ecriture,
                ik,
                lignes,
            } => {
                self.ici.a_montrer.insert(ik);
                let prefixe = format!("f/{}", b64u(&ik));
                let nom = |cle: Option<u64>| match cle {
                    Some(c) => format!("{prefixe}/{c}"),
                    None => format!("{prefixe}/t"),
                };
                let l = lignes.into_iter();
                let l = l.map(|Rangement { cle, octets, .. }| (nom(cle), octets));
                let l: Vec<_> = l.collect();
                for (x, o) in &l {
                    if o.is_some() {
                        self.ici.noms.insert(x.clone());
                    } else {
                        self.ici.noms.remove(x);
                    }
                }
                let efface = l.iter().any(|x| x.1.is_none());
                self.garder(l, Pour::Fil(ecriture, efface));
            }
            Q::Effacer { ecriture, ik } => {
                self.ici.a_montrer.insert(ik);
                let prefixe = format!("f/{}/", b64u(&ik));
                let l = self.ici.noms.range(prefixe.clone()..);
                let l = l.take_while(|x| x.starts_with(&prefixe)).cloned();
                let l: Vec<String> = l.collect();
                for x in &l {
                    self.ici.noms.remove(x);
                }
                let l = l.into_iter().map(|x| (x, None)).collect();
                self.garder(l, Pour::Fil(ecriture, true));
            }
            Q::Reponse { demande, resultat } => {
                use discussions::Refus as R;
                let r = resultat.map(drop).map_err(|e| match e {
                    R::Absent => "absent",
                    R::Pleine | R::TropGros => "limite",
                    R::CleRecup => "cle_recuperation",
                    _ => "refuse",
                });
                self.rendu(demande, r);
            }
            Q::Signer {
                demande, enonce, ..
            } => {
                let Some(cle) = self.a_part() else {
                    let n = self.lien.prendre().signer(enonce);
                    return self.attendre(n, Pour::Signature(demande));
                };
                let l = self.lien.clone();
                self.lancer(Box::pin(async move {
                    Fini::Signee(demande, l.signer_a_part(cle, enonce).await)
                }));
            }
            Q::Fichier {
                demande,
                ik,
                piece,
                quoi,
            } => {
                let Some(k) = &self.k_contenu else { return };
                let (p, a_part) = (Piece::nouvelle(k, &ik, &piece), self.a_part());
                let l = self.lien.clone();
                let mut lien = l.prendre();
                let (n, pour) = match quoi {
                    Quoi::Lire { de, .. } => (
                        lien.lire_piece(&p.dossier, de),
                        Pour::Segment(demande, p, de),
                    ),
                    Quoi::LireOriginal { chemin, de, a } => {
                        (lien.lire_original(&chemin, de, a), Pour::Original(demande))
                    }
                    Quoi::Telecharger {
                        nom,
                        de,
                        octets,
                        fin,
                    } => (
                        lien.telecharger(&b64u(&piece), &nom, de, octets, fin),
                        Pour::SegmentEcrit(demande),
                    ),
                    Quoi::Ecrire { de, octets } => {
                        let Some(o) = p.sceller(de, &octets) else {
                            let reponse = RepFichier::Ecrit(false);
                            let e = D::Fichier { demande, reponse };
                            return self.pousser(Evenement::Discussions(e));
                        };
                        (
                            lien.ecrire_piece(&p.dossier, de, o),
                            Pour::SegmentEcrit(demande),
                        )
                    }
                    Quoi::Envoyer {
                        chemin,
                        jeton,
                        octets,
                    } => (
                        lien.segment(a_part.as_deref(), &chemin, &jeton, 0, Some(octets)),
                        Pour::SegmentHttp(demande),
                    ),
                    Quoi::Recevoir {
                        chemin,
                        jeton,
                        taille,
                    } => (
                        lien.segment(a_part.as_deref(), &chemin, &jeton, taille, None),
                        Pour::SegmentHttp(demande),
                    ),
                };
                drop(lien);
                self.attendre(n, pour);
            }
            Q::Jeter { piece, .. } => {
                self.dire(json!({ "a": "jeter", "piece": b64u(&piece) }));
            }
            _ => {}
        }
    }

    fn repondre(&mut self, n: u64, r: Rep) {
        if let Some(d) = self.depart.as_mut().filter(|d| d.attend(n)) {
            let p = d.repondre(&self.lien, n, r, &self.gardes);
            return self.suivre_depart(p);
        }
        let rendu = self.lien.prendre().repondre(n, r);
        if let Err(r) = rendu
            && let Some((soi, pour)) = self.attendus.remove(&n)
        {
            self.chez(soi, |x| x.repondre_moteur(pour, r));
        }
    }

    fn repondre_moteur(&mut self, pour: Pour, r: Rep) {
        let mut original = None;
        let (ok, http, octets) = match r {
            Rep::Original(o) => {
                original = o;
                (false, None, None)
            }
            Rep::Range(ok) => (ok, None, None),
            Rep::Http(r) => (false, r, None),
            Rep::Octets(o) => (false, None, o),
        };
        if let Some(r) = &http
            && refusee(r.statut, &r.corps).is_some()
            && !self.session_finie
        {
            // L'état du compte dira quel ordre suivre.
            self.a_verifier = Some(self.t());
        }
        let e = match pour {
            Pour::Rien => return,
            Pour::Geste(_) if ok => return,
            Pour::Geste(cle) => {
                self.ici.gestes.oter(cle);
                return;
            }
            Pour::Code(n, code) => {
                if ok && self.ici.cachees.essayer(&code) {
                    self.taire();
                    self.garder_cachees(Pour::Rien);
                }
                // Bon ou faux, la réponse est la même.
                return self.reussir(n, json!({}));
            }
            Pour::Requete(requete) => {
                let reponse = http.map(|r| contacts::Recue {
                    statut: r.statut,
                    corps: r.corps,
                });
                Evenement::Contacts(C::Reponse { requete, reponse })
            }
            Pour::Lire(s, requete) => {
                let resultat = self.coffre_lu(s, http);
                match s {
                    Sorte::Profil => Evenement::Profil(profil::Evenement::Lu { requete, resultat }),
                    Sorte::Prive => Evenement::Contacts(C::CoffreLu { requete, resultat }),
                }
            }
            Pour::Ecrire(s, requete, version, blob) => {
                let genre = |r: &Recue| {
                    let v: Value = serde_json::from_slice(&r.corps).unwrap_or_default();
                    v["gen"].as_u64()
                };
                let resultat = match http {
                    None => Ecrit::Echec(Echec::HorsLigne),
                    Some(r) if r.statut == 200 => match genre(&r) {
                        Some(g) => {
                            if g == version {
                                self.coffres[rang(s)] = (version, blob);
                            }
                            Ecrit::Ok(g)
                        }
                        None => Ecrit::Echec(Echec::Autre),
                    },
                    Some(r) if r.statut == 409 => Ecrit::Conflit(genre(&r)),
                    Some(r) if r.statut == 401 => Ecrit::Echec(Echec::Session),
                    Some(_) => Ecrit::Echec(Echec::Autre),
                };
                return self.coffre_ecrit(s, requete, resultat);
            }
            Pour::Retenir(s, rangement) => return self.coffre_retenu(s, rangement, ok),
            Pour::Appareil(ecriture) => Evenement::Contacts(C::AppareilRange { ecriture, ok }),
            Pour::Depart(ecriture) => Evenement::Contacts(C::DepartRange { ecriture, ok }),
            Pour::Jetons(ecriture) => Evenement::Contacts(C::JetonsRanges { ecriture, ok }),
            Pour::Boite(ecriture, boite, version) => {
                match version.filter(|_| ok) {
                    Some(v) => self.versions.insert(boite, v),
                    None if ok => self.versions.remove(&boite),
                    None => None,
                };
                let issue = if ok { Issue::Ok } else { Issue::Echec };
                Evenement::Contacts(C::Conversations(V::Range { ecriture, issue }))
            }
            Pour::Fil(ecriture, efface) => {
                if ok && efface {
                    self.balayer();
                }
                Evenement::Discussions(D::Range { ecriture, ok })
            }
            Pour::Segment(demande, p, de) => {
                let lu = octets.and_then(|o| p.ouvrir(de, &o));
                let reponse = RepFichier::Lu(lu);
                Evenement::Discussions(D::Fichier { demande, reponse })
            }
            Pour::SegmentEcrit(demande) => {
                let reponse = RepFichier::Ecrit(ok);
                Evenement::Discussions(D::Fichier { demande, reponse })
            }
            Pour::Original(demande) => {
                let reponse = RepFichier::Original(original);
                Evenement::Discussions(D::Fichier { demande, reponse })
            }
            Pour::SegmentHttp(demande) => {
                let reponse = rep_http(http);
                Evenement::Discussions(D::Fichier { demande, reponse })
            }
            Pour::MomentLu(demande) => {
                return self.reponse_moment(demande, RepFichier::Lu(octets));
            }
            Pour::MomentHttp(demande) => {
                return self.reponse_moment(demande, rep_http(http));
            }
            Pour::Signature(demande) => {
                let preuve = octets.map(|o| (self.reglage.puce, o.to_vec()));
                Evenement::Discussions(D::Signe { demande, preuve })
            }
        };
        self.pousser(e);
    }

    fn coffre_lu(&mut self, s: Sorte, r: Option<Recue>) -> Lu {
        let Some(r) = r else {
            return Lu::Echec(Echec::HorsLigne);
        };
        if r.statut != 200 {
            let session = r.statut == 401;
            return Lu::Echec(if session {
                Echec::Session
            } else {
                Echec::Autre
            });
        }
        let v: Value = serde_json::from_slice(&r.corps).unwrap_or_default();
        let blob = v["blob"].as_str().and_then(|b| unb64u(b).ok());
        let (Some(version), Some(blob)) = (v["gen"].as_u64(), blob) else {
            return Lu::Echec(Echec::Autre);
        };
        let cles = self.k_compte.as_ref().zip(self.compte.as_ref());
        let json = cles.and_then(|(k, c)| ouvrir_coffre(s, k, &c.h, version, &blob));
        if json.is_some() {
            self.coffres[rang(s)] = (version, blob);
        }
        Lu::Coffre { version, json }
    }

    // ------------------------------------------------------------ vues

    fn pseudo(&self, ik: &Ik) -> Option<String> {
        let c = self.vu()?.jeu()?.contacts.iter().find(|c| c.ik() == ik)?;
        Some(c.pseudo().to_owned())
    }

    fn tout_montrer(&mut self) {
        self.chez(self.vue, |x| {
            let l = x.discussions().map_or(Vec::new(), |d| d.liste());
            let l: Vec<Ik> = l.iter().map(|r| r.ik).collect();
            x.ici.a_montrer.extend(l);
            x.ici.a_montrer.insert(NOTES);
        });
    }

    fn porte(&self) -> &'static str {
        if self.compte.is_none() {
            "bienvenue"
        } else if self.verrouille || self.app.is_none() {
            "verrouillee"
        } else {
            "ouverte"
        }
    }

    /// Rend les vues qui ont changé ; verrouillée, l'app n'en a aucune.
    fn montrer(&mut self) {
        // Un appel sonne : l'écran passe à l'identité appelée.
        if let Some(soi) = self.appel_ailleurs(self.vue) {
            self.choisir(soi);
        }
        self.chez(self.vue, Self::montrer_identite);
    }

    fn montrer_identite(&mut self) {
        self.relire_groupes();
        let t = self.t();
        let porte = self.porte();
        self.porte = porte;
        let ouverte = self.app.as_ref().filter(|_| porte == "ouverte");
        let ouverte = ouverte.map(|app| vues::Vu { app, soi: self.soi });
        let heure = self.app.as_ref().and_then(|a| a.heure(t));
        let mut v = json!({ "a": "vue", "porte": porte,
            "connu": self.compte.as_ref().map(|c| &c.pseudo),
            "banni": self.banni.as_ref().map(vues::banni) });
        if let Some(app) = ouverte {
            v["identites"] = vues::identites(app.app, app.soi);
            let reglages = self.reglages.as_ref();
            v["reglages"] = json!(reglages.and_then(|o| str::from_utf8(o).ok()));
            v["compte"] = vues::compte(
                app,
                &self.ici.groupes,
                self.ici.membres_voulus.as_ref(),
                heure.unwrap_or(0),
            );
            v["compte"]["seul"] = json!(self.absent);
            v["compte"]["session_finie"] = json!(self.session_finie);
            let l = self.ici.gestes.bloques();
            vues::bloquer(&mut v["compte"], &l, heure.unwrap_or(0));
            let communs = self.autres.get(&None).map(|x| &x.gestes);
            for g in communs.into_iter().chain([&self.ici.gestes]) {
                for (cle, x) in g.reglages() {
                    v["compte"][cle] = x;
                }
            }
            let tranchees = self.ici.gestes.tranchees();
            v["demandes"] = (self.ici.recues.iter())
                .filter(|d| !tranchees.contains(&d.n))
                .map(|d| vues::demande(d, &self.ici.groupes))
                .collect();
            // Seul l'écran le lit.
            let local = self.ici.local.as_ref();
            v["local"] = json!(local.and_then(|o| str::from_utf8(o).ok()));
            let c = &self.ici.cachees;
            let qui: Vec<_> = c.qui.iter().map(|ik| b64u(ik)).collect();
            v["appels"] = json!(self.appels.vues(app.app, app.soi, t));
            v["cachees"] = json!({ "qui": qui, "code": c.chiffres(), "montrees": c.montrees });
        }
        let empreinte = sha256(v.to_string().as_bytes());
        if empreinte != self.montre {
            self.montre = empreinte;
            self.dire(v);
        }
        if porte == "ouverte"
            && let Some(m) = self.appels.manques(self.soi)
        {
            self.dire(m);
        }
        // À part : elle change à chaque réponse du serveur.
        if let Some(h) = heure {
            let ecart = h - t;
            if ecart != self.ecart_dit {
                self.ecart_dit = ecart;
                self.dire(json!({ "a": "heure", "ecart": ecart }));
            }
        }
        let Some(app) = &self.app else { return };
        let app = vues::Vu { app, soi: self.soi };
        if porte != "ouverte" {
            return;
        }
        let mut dits = Vec::new();
        for ik in std::mem::take(&mut self.ici.a_montrer) {
            let Some(f) = self.ici.regardes.get_mut(&ik) else {
                continue;
            };
            let (v, en_route) = f.suite(app, &self.ici.groupes, &ik, heure.unwrap_or(0));
            if en_route {
                self.ici.en_route.insert(ik);
            } else {
                self.ici.en_route.remove(&ik);
            }
            dits.extend(v);
        }
        for v in dits {
            self.dire(v);
        }
    }
}

#[cfg(test)]
mod essais;
