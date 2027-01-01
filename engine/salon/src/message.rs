//! Formats des messages du salon (spec salon v3 §4.1) : JSON strict, clés exactes, dans la charge utile d'une trame
//! (l'encodeur : `JSON_MAX` = 3 900 octets au plus ; le décodeur lit jusqu'à `MAX_CHARGE` = 4 093).
//!
//! `{"v":3,"id":<b64u 22>,"t":<ms>,"e":<0..3>,"k":"<sorte>", …champs}`. Sorte `rotation` :
//! `"n":<u32>,"cle":<b64u 43>` (`K_maître_s'`, secrète comme une graine). Pas de champ en trop,
//! manquant ni de mauvais type pour une sorte connue (`message_invalide`) ; une sorte inconnue
//! (appels futurs, autres versions) devient `Message::Inconnu` et ses champs sont ignorés.
//! Les entiers sont des entiers JSON (`1.0` est refusé) d'au plus 2^53 − 1. Les champs optionnels
//! (`duree_ms`, `avatar`) sont toujours présents, `null` si absents. Une clé répétée, à tout niveau,
//! est refusée.
//!
//! Les textes, le pseudonyme et le nom doivent **déjà** être sous leur forme nettoyée
//! (`nettoyer_texte`, `verifier_pseudo`, `nettoyer_nom`) : ni l'encodeur ni le décodeur ne
//! corrigent en silence, ils refusent (`message_invalide`). Ainsi tout moteur qui lit un message
//! obtient exactement ce que l'expéditeur a affiché.
//!
//! La graine `R` d'une pièce vit dans une `Graine` (effacée à la destruction) ; l'encodeur écrit
//! dans un tampon de taille fixe, sans réallocation, effacé à la destruction ; le décodeur
//! efface l'arbre JSON lu avant de le libérer. Les copies faites par `serde_json` pendant la
//! lecture et la mémoire de l'appelant (`octets`) ne sont pas couvertes.
use crate::error::{Error, Result};
use crate::texte::{emoji_valide, nettoyer_nom, nettoyer_texte, verifier_pseudo};
use crate::trame::{MAX_CHARGE, Regle};
use serde_json::{Map, Value};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::format::{BUCKETS, MAX_SAFE};
use std::io::Write;
use zeroize::{Zeroize, Zeroizing};

pub(crate) const VERSION: u64 = 3;
pub(crate) const IDS_MAX: usize = 50;
const COULEUR_MAX: u8 = 9;
/// Plus grand palier d'un message.
pub const PALIER_MAX: u32 = 32_769;
const MIME_MAX: usize = 100;
const SORTE_MAX: usize = 32;
/// Borne dure de l'encodeur : le JSON fait 3 900 octets au plus (la charge utile d'une trame est
/// de 4 093 ; MLS ajoute environ 146 octets, mesurés en essai). L'échappement JSON peut doubler un
/// texte (`"`, `\\` et les sauts de ligne), donc un texte de 2 000 guillemets est refusé.
pub const JSON_MAX: usize = 3900;
const _: () = assert!(JSON_MAX < MAX_CHARGE);

pub type IdMessage = [u8; 16];

/// Graine `R` d'une pièce (32 octets) : effacée à la destruction, jamais affichée par `Debug`.
#[derive(Clone)]
pub struct Graine(Zeroizing<[u8; 32]>);

impl Graine {
    pub fn new(octets: [u8; 32]) -> Self {
        Graine(Zeroizing::new(octets))
    }
    /// Graine remplie en place par `f` (aucune copie intermédiaire du secret faite par
    /// l'appelant, contrairement à `new`). Les déplacements de la valeur restent des copies
    /// mémoire que Rust ne permet pas d'effacer.
    pub fn remplir(f: impl FnOnce(&mut [u8; 32])) -> Self {
        let mut g = Graine(Zeroizing::new([0u8; 32]));
        f(&mut g.0);
        g
    }
    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }
}

impl core::fmt::Debug for Graine {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str("Graine(..)")
    }
}

impl PartialEq for Graine {
    fn eq(&self, other: &Self) -> bool {
        self.0
            .iter()
            .zip(other.0.iter())
            .fold(0u8, |a, (x, y)| a | (x ^ y))
            == 0
    }
}
impl Eq for Graine {}

/// Référence à une pièce stockée chez le serveur (avatar).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RefPiece {
    pub r: Graine,
    pub piece: [u8; 16],
    pub palier: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SortePiece {
    Fichier,
    Image,
    Video,
    Vocal,
}

/// Sorte d'un message de signalisation d'appel.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SorteSignal {
    Offre,
    Reponse,
    Glace,
}

impl SorteSignal {
    pub const fn nom(self) -> &'static str {
        match self {
            SorteSignal::Offre => "offre",
            SorteSignal::Reponse => "reponse",
            SorteSignal::Glace => "glace",
        }
    }

    pub fn depuis_nom(s: &str) -> Option<Self> {
        Some(match s {
            "offre" => SorteSignal::Offre,
            "reponse" => SorteSignal::Reponse,
            "glace" => SorteSignal::Glace,
            _ => return None,
        })
    }
}

/// Octets d'un morceau de signalisation, au plus.
pub const SIGNAL_MAX: usize = 3600;
/// Morceaux d'une offre ou d'une réponse, au plus (28 800 octets de SDP).
pub const SIGNAL_MORCEAUX: u8 = 8;
/// Dernier siège qui peut recevoir un signal (0xFF est réservé).
const SIEGE_MAX: u8 = 254;
/// Sièges appelés par une sonnerie, au plus (`appel_sonne`, D42-67).
pub const SONNE_MAX: usize = 50;

/// ASCII imprimable, retour chariot et saut de ligne : tout ce qu'un SDP ou un candidat contient.
fn signal_valide(x: &str) -> bool {
    !x.is_empty()
        && x.len() <= SIGNAL_MAX
        && x.bytes()
            .all(|b| (0x20..=0x7E).contains(&b) || b == b'\r' || b == b'\n')
}

/// Profils relayés par un message `carnet`, au plus (un carnet de 20 sièges part en 3 messages).
pub const CARNET_MAX: usize = 8;

/// Profil d'un siège relayé par un `carnet` : pseudonyme et couleur, avec la signature Ed25519
/// que ce siège en a faite lui-même (`Salon::signer_profil`, clé de sa feuille MLS). Le moteur
/// de qui le reçoit ne garde que les profils dont la signature se vérifie avec la feuille
/// actuelle de ce siège (`groupe.rs`) : celui qui relaie ne peut rien inventer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProfilSigne {
    pub siege: u8,
    pub pseudo: String,
    pub couleur: u8,
    pub sig: [u8; 64],
}

/// Action en cours montrée aux autres membres (`Message::Activite`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Activite {
    /// Enregistre un message vocal.
    Vocal,
    /// Envoie un fichier (photo, vidéo, document).
    Fichier,
}

impl Activite {
    pub fn nom(self) -> &'static str {
        match self {
            Activite::Vocal => "vocal",
            Activite::Fichier => "fichier",
        }
    }
    pub fn depuis_nom(s: &str) -> Option<Activite> {
        match s {
            "vocal" => Some(Activite::Vocal),
            "fichier" => Some(Activite::Fichier),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Message {
    Texte {
        x: String,
    },
    Piece {
        r: Graine,
        piece: [u8; 16],
        palier: u32,
        nom: String,
        mime: String,
        taille: u64,
        sorte: SortePiece,
        duree_ms: Option<u32>,
    },
    Reaction {
        cible: IdMessage,
        emoji: String,
    },
    Reponse {
        cible: IdMessage,
        x: String,
    },
    Modif {
        cible: IdMessage,
        x: String,
    },
    Retrait {
        cible: IdMessage,
    },
    Ecrit,
    /// « enregistre un vocal… », « envoie un fichier… » : volatile, comme
    /// `Ecrit`. Sorte à part : un moteur plus ancien l'ignore (sorte inconnue) au lieu de la refuser.
    Activite {
        a: Activite,
    },
    Recu {
        ids: Vec<IdMessage>,
    },
    Vu {
        ids: Vec<IdMessage>,
    },
    /// Accusé « Ouvert » (salon v3 §14.2, `piece_ouverte`) : pièces affichées dans la visionneuse.
    PieceOuverte {
        ids: Vec<IdMessage>,
    },
    /// Accusé « Téléchargé » (salon v3 §14.2, `piece_telechargee`) : pièces enregistrées sur l'appareil.
    PieceTelechargee {
        ids: Vec<IdMessage>,
    },
    Regle {
        regle: Regle,
    },
    Profil {
        pseudo: String,
        couleur: u8,
        avatar: Option<RefPiece>,
    },
    Depart,
    /// Carnet des profils : 1 à `CARNET_MAX` profils signés, sièges croissants sans doublon. Envoyé par chacun avec son
    /// propre profil, et par le membre qui fait entrer un arrivant (les profils des autres, que l'arrivant ne peut pas
    /// lire : MLS). Les profils dont la signature ne se vérifie pas sont retirés par le moteur à la réception.
    Carnet {
        profils: Vec<ProfilSigne>,
    },
    /// Rotation de l'invitation (spec §39.13.2, salon v3 §15) : le
    /// créateur donne aux membres restants `K_maître_s'` (`cle`) et le numéro de rotation `n`
    /// (celui du `0x09` du serveur). Jamais le lien, `K_lien'` ni le mot de passe. Le groupe
    /// (`groupe.rs`) ne l'envoie et ne l'accepte que du créateur, à l'époque courante, sans
    /// siège parti ou exclu dans l'arbre (`rotation_refusee` sinon).
    Rotation {
        n: u32,
        cle: Graine,
    },
    /// Appel audio ou vidéo (conception des appels) : « je suis dans l'appel `appel` »,
    /// envoyé à l'entrée puis à intervalle régulier ; `video` : caméra allumée ; `muet` : micro
    /// coupé (clé « muet » écrite seulement si vrai) ; `masque` : mon
    /// adresse IP est masquée, donc l'appel passe par le relais des deux côtés (conversations ;
    /// clé « masque », écrite seulement si vrai).
    AppelPresent {
        appel: IdMessage,
        video: bool,
        muet: bool,
        masque: bool,
        enr: Enregistrement,
    },
    /// « Je quitte l'appel `appel`. » `gratuit` : l'appel gratuit (2 min) est fini pour moi
    /// (clé « gratuit » écrite seulement si vrai).
    AppelFin {
        appel: IdMessage,
        gratuit: bool,
    },
    /// Sonnerie (D42-67) : « j'appelle les sièges `pour` dans l'appel `appel` » ; `video` : appel
    /// vidéo. Sièges croissants, sans doublon, 1 à `SONNE_MAX`. Les autres membres l'ignorent.
    AppelSonne {
        appel: IdMessage,
        video: bool,
        pour: Vec<u8>,
    },
    /// « Je refuse l'appel `appel`. » `attente` : refus automatique, je ne peux pas rejoindre
    /// pour le moment (attente des appels gratuits ; clé « attente » écrite seulement si vrai).
    AppelRefus {
        appel: IdMessage,
        attente: bool,
    },
    /// Signalisation WebRTC pour le siège `pour` : morceau `i` sur `n` d'une offre ou d'une
    /// réponse SDP, ou un candidat ICE (`n` = 1). Chiffrée et signée par MLS comme tout message :
    /// l'empreinte DTLS qu'elle porte est donc authentifiée entre membres.
    AppelSignal {
        appel: IdMessage,
        pour: u8,
        sorte: SorteSignal,
        i: u8,
        n: u8,
        x: String,
    },
    /// Sorte inconnue de ce moteur (autres versions) : jamais une erreur. `x` : texte de secours que toute sorte future
    /// affichée porte (`"x"`, mêmes règles qu'un texte), affiché comme un texte par une version plus ancienne ; absent
    /// ou invalide : ignorée (contrôle, signal).
    Inconnu {
        sorte: String,
        x: Option<String>,
    },
}

/// Où j'en suis de l'enregistrement de l'appel. Dit avec chaque présence : une trame perdue se rattrape à la suivante.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Enregistrement {
    /// Numéro de ma demande en cours, de 1 à 255 ; 0 : aucune.
    pub demande: u8,
    /// Numéro de la demande de l'autre que j'accepte ; 0 : aucune.
    pub accord: u8,
    /// J'ai refusé, pour tout l'appel.
    pub refus: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Enveloppe {
    pub id: IdMessage,
    pub heure_ms: u64,
    pub regle: Regle,
    pub message: Message,
}

pub(crate) fn palier_valide(p: u32) -> bool {
    p <= PALIER_MAX && BUCKETS.contains(&p)
}

pub(crate) fn mime_valide(m: &str) -> bool {
    !m.is_empty() && m.len() <= MIME_MAX && m.bytes().all(|b| (0x21..=0x7E).contains(&b))
}

pub(crate) fn propre(s: &str, f: impl Fn(&str) -> Result<String>) -> Result<()> {
    match f(s) {
        Ok(p) if p == s => Ok(()),
        _ => Err(Error::MessageInvalide),
    }
}

fn verifier(e: &Enveloppe) -> Result<()> {
    if e.heure_ms > MAX_SAFE {
        return Err(Error::MessageInvalide);
    }
    let texte = |s: &str| propre(s, nettoyer_texte);
    match &e.message {
        Message::Texte { x } | Message::Modif { x, .. } | Message::Reponse { x, .. } => texte(x),
        Message::Piece {
            palier,
            nom,
            mime,
            taille,
            ..
        } => {
            if !palier_valide(*palier) || !mime_valide(mime) || *taille > MAX_SAFE {
                return Err(Error::MessageInvalide);
            }
            if nettoyer_nom(nom) != *nom {
                return Err(Error::MessageInvalide);
            }
            Ok(())
        }
        Message::Reaction { emoji, .. } => {
            if emoji_valide(emoji) {
                Ok(())
            } else {
                Err(Error::MessageInvalide)
            }
        }
        Message::Recu { ids }
        | Message::Vu { ids }
        | Message::PieceOuverte { ids }
        | Message::PieceTelechargee { ids } => {
            if (1..=IDS_MAX).contains(&ids.len()) {
                Ok(())
            } else {
                Err(Error::MessageInvalide)
            }
        }
        Message::Profil {
            pseudo,
            couleur,
            avatar,
        } => {
            if *couleur > COULEUR_MAX || avatar.as_ref().is_some_and(|a| !palier_valide(a.palier)) {
                return Err(Error::MessageInvalide);
            }
            match verifier_pseudo(pseudo) {
                Ok(p) if p == *pseudo => Ok(()),
                _ => Err(Error::MessageInvalide),
            }
        }
        Message::Carnet { profils } => {
            let croissants = profils.windows(2).all(|p| p[0].siege < p[1].siege);
            let valides = profils.iter().all(|p| {
                p.siege <= SIEGE_MAX
                    && p.couleur <= COULEUR_MAX
                    && matches!(verifier_pseudo(&p.pseudo), Ok(q) if q == p.pseudo)
            });
            if (1..=CARNET_MAX).contains(&profils.len()) && croissants && valides {
                Ok(())
            } else {
                Err(Error::MessageInvalide)
            }
        }
        Message::AppelSignal {
            pour,
            sorte,
            i,
            n,
            x,
            ..
        } => {
            let morceaux = if *sorte == SorteSignal::Glace {
                1
            } else {
                SIGNAL_MORCEAUX
            };
            if *pour <= SIEGE_MAX && (1..=morceaux).contains(n) && i < n && signal_valide(x) {
                Ok(())
            } else {
                Err(Error::MessageInvalide)
            }
        }
        Message::AppelSonne { pour, .. } => {
            let croissants = pour.windows(2).all(|p| p[0] < p[1]);
            if (1..=SONNE_MAX).contains(&pour.len())
                && croissants
                && pour.iter().all(|p| *p <= SIEGE_MAX)
            {
                Ok(())
            } else {
                Err(Error::MessageInvalide)
            }
        }
        Message::Retrait { .. }
        | Message::Ecrit
        | Message::Activite { .. }
        | Message::AppelPresent { .. }
        | Message::AppelFin { .. }
        | Message::AppelRefus { .. }
        | Message::Regle { .. }
        | Message::Depart
        | Message::Rotation { .. } => Ok(()),
        // Ses champs sont perdus : impossible à ré-émettre.
        Message::Inconnu { .. } => Err(Error::MessageInvalide),
    }
}

impl SortePiece {
    const fn nom(self) -> &'static str {
        match self {
            SortePiece::Fichier => "fichier",
            SortePiece::Image => "image",
            SortePiece::Video => "video",
            SortePiece::Vocal => "vocal",
        }
    }

    fn depuis_nom(s: &str) -> Option<Self> {
        [
            SortePiece::Fichier,
            SortePiece::Image,
            SortePiece::Video,
            SortePiece::Vocal,
        ]
        .into_iter()
        .find(|k| k.nom() == s)
    }
}

/// Tampon de taille fixe, son maximum à part (alloué une fois : aucune copie non effacée par
/// réallocation).
pub(crate) struct Plafond(pub(crate) Zeroizing<Vec<u8>>, usize);

impl Plafond {
    pub(crate) fn nouveau(max: usize) -> Self {
        Plafond(Zeroizing::new(Vec::with_capacity(max)), max)
    }
}

impl Write for Plafond {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        if self.0.len() + buf.len() > self.1 {
            return Err(std::io::ErrorKind::OutOfMemory.into());
        }
        self.0.extend_from_slice(buf);
        Ok(buf.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

fn chaine(w: &mut Plafond, s: &str) -> std::io::Result<()> {
    serde_json::to_writer(w, s).map_err(std::io::Error::from)
}

pub(crate) fn cle_id(w: &mut Plafond, cle: &str, id: &[u8]) -> std::io::Result<()> {
    write!(w, ",\"{cle}\":\"{}\"", b64u(id))
}

pub(crate) fn cle_texte(w: &mut Plafond, cle: &str, s: &str) -> std::io::Result<()> {
    write!(w, ",\"{cle}\":")?;
    chaine(w, s)
}

pub(crate) fn cle_graine(w: &mut Plafond, cle: &str, r: &Graine) -> std::io::Result<()> {
    let b = Zeroizing::new(b64u(r.as_bytes()));
    write!(w, ",\"{cle}\":\"{}\"", b.as_str())
}

pub(crate) fn ids(w: &mut Plafond, ids: &[IdMessage]) -> std::io::Result<()> {
    w.write_all(b",\"ids\":[")?;
    for (i, id) in ids.iter().enumerate() {
        write!(w, "{}\"{}\"", if i == 0 { "" } else { "," }, b64u(id))?;
    }
    w.write_all(b"]")
}

fn ecrire(w: &mut Plafond, e: &Enveloppe) -> std::io::Result<()> {
    write!(
        w,
        "{{\"v\":{VERSION},\"id\":\"{}\",\"t\":{},\"e\":{}",
        b64u(&e.id),
        e.heure_ms,
        e.regle as u8
    )?;
    let k = |w: &mut Plafond, k: &str| write!(w, ",\"k\":\"{k}\"");
    match &e.message {
        Message::Texte { x } => {
            k(w, "texte")?;
            cle_texte(w, "x", x)?;
        }
        Message::Piece {
            r,
            piece,
            palier,
            nom,
            mime,
            taille,
            sorte,
            duree_ms,
        } => {
            k(w, "piece")?;
            cle_graine(w, "r", r)?;
            cle_id(w, "piece", piece)?;
            write!(w, ",\"palier\":{palier}")?;
            cle_texte(w, "nom", nom)?;
            cle_texte(w, "mime", mime)?;
            write!(
                w,
                ",\"taille\":{taille},\"sorte\":\"{}\",\"duree_ms\":",
                sorte.nom()
            )?;
            match duree_ms {
                Some(d) => write!(w, "{d}")?,
                None => w.write_all(b"null")?,
            }
        }
        Message::Reaction { cible, emoji } => {
            k(w, "reaction")?;
            cle_id(w, "cible", cible)?;
            cle_texte(w, "emoji", emoji)?;
        }
        Message::Reponse { cible, x } => {
            k(w, "reponse")?;
            cle_id(w, "cible", cible)?;
            cle_texte(w, "x", x)?;
        }
        Message::Modif { cible, x } => {
            k(w, "modif")?;
            cle_id(w, "cible", cible)?;
            cle_texte(w, "x", x)?;
        }
        Message::Retrait { cible } => {
            k(w, "retrait")?;
            cle_id(w, "cible", cible)?;
        }
        Message::Ecrit => k(w, "ecrit")?,
        Message::Activite { a } => {
            k(w, "activite")?;
            cle_texte(w, "a", a.nom())?;
        }
        Message::AppelPresent {
            appel,
            video,
            muet,
            masque,
            enr,
        } => {
            k(w, "appel_present")?;
            cle_id(w, "c", appel)?;
            write!(w, ",\"video\":{video}")?;
            if *muet {
                w.write_all(b",\"muet\":true")?;
            }
            if *masque {
                w.write_all(b",\"masque\":true")?;
            }
            for (cle, n) in [("demande", enr.demande), ("accord", enr.accord)] {
                if n > 0 {
                    write!(w, ",\"{cle}\":{n}")?;
                }
            }
            if enr.refus {
                w.write_all(b",\"refus\":true")?;
            }
        }
        Message::AppelFin { appel, gratuit } => {
            k(w, "appel_fin")?;
            cle_id(w, "c", appel)?;
            if *gratuit {
                w.write_all(b",\"gratuit\":true")?;
            }
        }
        Message::AppelSonne { appel, video, pour } => {
            k(w, "appel_sonne")?;
            cle_id(w, "c", appel)?;
            write!(w, ",\"video\":{video},\"pour\":[")?;
            for (i, p) in pour.iter().enumerate() {
                write!(w, "{}{p}", if i == 0 { "" } else { "," })?;
            }
            w.write_all(b"]")?;
        }
        Message::AppelRefus { appel, attente } => {
            k(w, "appel_refus")?;
            cle_id(w, "c", appel)?;
            if *attente {
                w.write_all(b",\"attente\":true")?;
            }
        }
        Message::AppelSignal {
            appel,
            pour,
            sorte,
            i,
            n,
            x,
        } => {
            k(w, "appel_signal")?;
            cle_id(w, "c", appel)?;
            write!(
                w,
                ",\"pour\":{pour},\"s\":\"{}\",\"i\":{i},\"n\":{n}",
                sorte.nom()
            )?;
            cle_texte(w, "x", x)?;
        }
        Message::Recu { ids: i } => {
            k(w, "recu")?;
            ids(w, i)?;
        }
        Message::Vu { ids: i } => {
            k(w, "vu")?;
            ids(w, i)?;
        }
        Message::PieceOuverte { ids: i } => {
            k(w, "piece_ouverte")?;
            ids(w, i)?;
        }
        Message::PieceTelechargee { ids: i } => {
            k(w, "piece_telechargee")?;
            ids(w, i)?;
        }
        Message::Regle { regle } => {
            k(w, "regle")?;
            write!(w, ",\"regle\":{}", *regle as u8)?;
        }
        Message::Profil {
            pseudo,
            couleur,
            avatar,
        } => {
            k(w, "profil")?;
            cle_texte(w, "pseudo", pseudo)?;
            write!(w, ",\"couleur\":{couleur},\"avatar\":")?;
            match avatar {
                None => w.write_all(b"null")?,
                Some(a) => {
                    w.write_all(b"{")?;
                    let b = Zeroizing::new(b64u(a.r.as_bytes()));
                    write!(
                        w,
                        "\"r\":\"{}\",\"piece\":\"{}\",\"palier\":{}}}",
                        b.as_str(),
                        b64u(&a.piece),
                        a.palier
                    )?;
                }
            }
        }
        Message::Depart => k(w, "depart")?,
        Message::Carnet { profils } => {
            k(w, "carnet")?;
            w.write_all(b",\"p\":[")?;
            for (i, p) in profils.iter().enumerate() {
                write!(w, "{}{{\"s\":{}", if i == 0 { "" } else { "," }, p.siege)?;
                cle_texte(w, "pseudo", &p.pseudo)?;
                write!(w, ",\"couleur\":{}", p.couleur)?;
                write!(w, ",\"sig\":\"{}\"}}", b64u(&p.sig))?;
            }
            w.write_all(b"]")?;
        }
        Message::Rotation { n, cle } => {
            k(w, "rotation")?;
            write!(w, ",\"n\":{n}")?;
            cle_graine(w, "cle", cle)?;
        }
        Message::Inconnu { .. } => return Err(std::io::ErrorKind::InvalidInput.into()),
    }
    w.write_all(b"}")
}

/// Charge utile d'une trame. `message_invalide` si un champ sort des règles (y compris un texte
/// non nettoyé ou une sorte `Inconnu`), `trop_grand` si le JSON dépasse `JSON_MAX` (3 900) octets.
pub fn encoder(e: &Enveloppe) -> Result<Zeroizing<Vec<u8>>> {
    verifier(e)?;
    let mut w = Plafond::nouveau(JSON_MAX);
    ecrire(&mut w, e).map_err(|_| Error::TropGrand)?;
    Ok(w.0)
}

pub(crate) fn invalide<T>() -> Result<T> {
    Err(Error::MessageInvalide)
}

/// `Value` lue sans clé répétée (à tout niveau) : une clé répétée est une erreur.
pub(crate) struct Strict(pub(crate) Value);

impl<'de> serde::Deserialize<'de> for Strict {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> core::result::Result<Self, D::Error> {
        use serde::de::{self, MapAccess, SeqAccess, Visitor};
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = Strict;
            fn expecting(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
                f.write_str("une valeur JSON")
            }
            fn visit_bool<E>(self, b: bool) -> core::result::Result<Strict, E> {
                Ok(Strict(Value::Bool(b)))
            }
            fn visit_i64<E>(self, n: i64) -> core::result::Result<Strict, E> {
                Ok(Strict(Value::from(n)))
            }
            fn visit_u64<E>(self, n: u64) -> core::result::Result<Strict, E> {
                Ok(Strict(Value::from(n)))
            }
            fn visit_f64<E: de::Error>(self, n: f64) -> core::result::Result<Strict, E> {
                serde_json::Number::from_f64(n)
                    .map(|n| Strict(Value::Number(n)))
                    .ok_or_else(|| E::custom("nombre"))
            }
            fn visit_str<E>(self, s: &str) -> core::result::Result<Strict, E> {
                Ok(Strict(Value::String(s.to_owned())))
            }
            fn visit_string<E>(self, s: String) -> core::result::Result<Strict, E> {
                Ok(Strict(Value::String(s)))
            }
            fn visit_unit<E>(self) -> core::result::Result<Strict, E> {
                Ok(Strict(Value::Null))
            }
            fn visit_seq<A: SeqAccess<'de>>(
                self,
                mut a: A,
            ) -> core::result::Result<Strict, A::Error> {
                let mut v = Vec::new();
                while let Some(Strict(x)) = a.next_element()? {
                    v.push(x);
                }
                Ok(Strict(Value::Array(v)))
            }
            fn visit_map<A: MapAccess<'de>>(
                self,
                mut a: A,
            ) -> core::result::Result<Strict, A::Error> {
                let mut m = Map::new();
                while let Some(k) = a.next_key::<String>()? {
                    if m.contains_key(&k) {
                        return Err(de::Error::custom("clé répétée"));
                    }
                    let Strict(x) = a.next_value()?;
                    m.insert(k, x);
                }
                Ok(Strict(Value::Object(m)))
            }
        }
        d.deserialize_any(V)
    }
}

pub fn effacer(v: &mut Value) {
    match v {
        Value::String(s) => s.zeroize(),
        Value::Array(a) => a.iter_mut().for_each(effacer),
        Value::Object(o) => o.values_mut().for_each(effacer),
        _ => {}
    }
}

pub(crate) fn prendre(o: &mut Map<String, Value>, cle: &str) -> Result<Value> {
    o.remove(cle).map_or_else(invalide, Ok)
}

pub(crate) fn texte(o: &mut Map<String, Value>, cle: &str) -> Result<String> {
    match prendre(o, cle)? {
        Value::String(s) => Ok(s),
        _ => invalide(),
    }
}

pub(crate) fn entier(o: &mut Map<String, Value>, cle: &str) -> Result<u64> {
    prendre(o, cle)?.as_u64().map_or_else(invalide, Ok)
}

pub(crate) fn entier_borne(o: &mut Map<String, Value>, cle: &str) -> Result<u64> {
    let n = entier(o, cle)?;
    if n > MAX_SAFE { invalide() } else { Ok(n) }
}

fn id_depuis(s: &str) -> Result<IdMessage> {
    if s.len() != 22 {
        return invalide();
    }
    unb64u(s)
        .ok()
        .and_then(|v| v.try_into().ok())
        .map_or_else(invalide, Ok)
}

pub(crate) fn id(o: &mut Map<String, Value>, cle: &str) -> Result<IdMessage> {
    id_depuis(&texte(o, cle)?)
}

pub(crate) fn graine(o: &mut Map<String, Value>, cle: &str) -> Result<Graine> {
    let s = Zeroizing::new(texte(o, cle)?);
    if s.len() != 43 {
        return invalide();
    }
    let v = Zeroizing::new(unb64u(&s).map_err(|_| Error::MessageInvalide)?);
    let mut a = [0u8; 32];
    if v.len() != 32 {
        return invalide();
    }
    a.copy_from_slice(&v);
    let g = Graine::new(a);
    a.zeroize();
    Ok(g)
}

pub(crate) fn u32_de(o: &mut Map<String, Value>, cle: &str) -> Result<u32> {
    u32::try_from(entier(o, cle)?).map_or_else(|_| invalide(), Ok)
}

/// Drapeau facultatif : absent → faux ; présent, seulement `true` (une seule écriture possible
/// d'un même message).
fn drapeau(o: &mut Map<String, Value>, cle: &str) -> Result<bool> {
    match o.remove(cle) {
        None => Ok(false),
        Some(Value::Bool(true)) => Ok(true),
        Some(_) => invalide(),
    }
}

/// Écrit seulement s'il n'est pas nul.
fn numero(o: &mut Map<String, Value>, cle: &str) -> Result<u8> {
    if !o.contains_key(cle) {
        return Ok(0);
    }
    let n = u8::try_from(entier(o, cle)?).ok();
    n.filter(|n| *n > 0).map_or_else(invalide, Ok)
}

pub(crate) fn sans_reste(o: &Map<String, Value>) -> Result<()> {
    if o.is_empty() { Ok(()) } else { invalide() }
}

fn avatar(o: &mut Map<String, Value>) -> Result<Option<RefPiece>> {
    match prendre(o, "avatar")? {
        Value::Null => Ok(None),
        Value::Object(mut a) => {
            let r = RefPiece {
                r: graine(&mut a, "r")?,
                piece: id(&mut a, "piece")?,
                palier: u32_de(&mut a, "palier")?,
            };
            sans_reste(&a)?;
            Ok(Some(r))
        }
        _ => invalide(),
    }
}

pub(crate) fn liste_ids(o: &mut Map<String, Value>) -> Result<Vec<IdMessage>> {
    let Value::Array(a) = prendre(o, "ids")? else {
        return invalide();
    };
    if !(1..=IDS_MAX).contains(&a.len()) {
        return invalide();
    }
    a.iter()
        .map(|v| v.as_str().map_or_else(invalide, id_depuis))
        .collect()
}

fn carnet(o: &mut Map<String, Value>) -> Result<Vec<ProfilSigne>> {
    let Value::Array(a) = prendre(o, "p")? else {
        return invalide();
    };
    if !(1..=CARNET_MAX).contains(&a.len()) {
        return invalide();
    }
    a.into_iter()
        .map(|v| {
            let Value::Object(mut p) = v else {
                return invalide();
            };
            let sig = texte(&mut p, "sig")?;
            if sig.len() != 86 {
                return invalide();
            }
            let sig: [u8; 64] = unb64u(&sig)
                .ok()
                .and_then(|v| v.try_into().ok())
                .map_or_else(invalide, Ok)?;
            let r = ProfilSigne {
                siege: u8::try_from(entier(&mut p, "s")?).map_or_else(|_| invalide(), Ok)?,
                pseudo: texte(&mut p, "pseudo")?,
                couleur: u8::try_from(entier(&mut p, "couleur")?)
                    .map_or_else(|_| invalide(), Ok)?,
                sig,
            };
            sans_reste(&p)?;
            Ok(r)
        })
        .collect()
}

pub(crate) fn regle_depuis(n: u64) -> Result<Regle> {
    Ok(match n {
        0 => Regle::Desactive,
        1 => Regle::DesLu,
        2 => Regle::CinqMinutes,
        3 => Regle::UneHeure,
        _ => return invalide(),
    })
}

fn message(sorte: &str, o: &mut Map<String, Value>) -> Result<Message> {
    let m = match sorte {
        "texte" => Message::Texte { x: texte(o, "x")? },
        "piece" => Message::Piece {
            r: graine(o, "r")?,
            piece: id(o, "piece")?,
            palier: u32_de(o, "palier")?,
            nom: texte(o, "nom")?,
            mime: texte(o, "mime")?,
            taille: entier_borne(o, "taille")?,
            sorte: SortePiece::depuis_nom(&texte(o, "sorte")?).map_or_else(invalide, Ok)?,
            duree_ms: match prendre(o, "duree_ms")? {
                Value::Null => None,
                v => Some(
                    v.as_u64()
                        .and_then(|n| u32::try_from(n).ok())
                        .map_or_else(invalide, Ok)?,
                ),
            },
        },
        "reaction" => Message::Reaction {
            cible: id(o, "cible")?,
            emoji: texte(o, "emoji")?,
        },
        "reponse" => Message::Reponse {
            cible: id(o, "cible")?,
            x: texte(o, "x")?,
        },
        "modif" => Message::Modif {
            cible: id(o, "cible")?,
            x: texte(o, "x")?,
        },
        "retrait" => Message::Retrait {
            cible: id(o, "cible")?,
        },
        "ecrit" => Message::Ecrit,
        "activite" => Message::Activite {
            a: Activite::depuis_nom(&texte(o, "a")?).map_or_else(invalide, Ok)?,
        },
        "appel_present" => Message::AppelPresent {
            appel: id(o, "c")?,
            video: match prendre(o, "video")? {
                Value::Bool(b) => b,
                _ => return invalide(),
            },
            muet: drapeau(o, "muet")?,
            masque: drapeau(o, "masque")?,
            enr: Enregistrement {
                demande: numero(o, "demande")?,
                accord: numero(o, "accord")?,
                refus: drapeau(o, "refus")?,
            },
        },
        "appel_fin" => Message::AppelFin {
            appel: id(o, "c")?,
            gratuit: drapeau(o, "gratuit")?,
        },
        "appel_sonne" => Message::AppelSonne {
            appel: id(o, "c")?,
            video: match prendre(o, "video")? {
                Value::Bool(b) => b,
                _ => return invalide(),
            },
            pour: {
                let Value::Array(a) = prendre(o, "pour")? else {
                    return invalide();
                };
                if !(1..=SONNE_MAX).contains(&a.len()) {
                    return invalide();
                }
                a.iter()
                    .map(|v| {
                        v.as_u64()
                            .and_then(|n| u8::try_from(n).ok())
                            .map_or_else(invalide, Ok)
                    })
                    .collect::<Result<Vec<u8>>>()?
            },
        },
        "appel_refus" => Message::AppelRefus {
            appel: id(o, "c")?,
            attente: drapeau(o, "attente")?,
        },
        "appel_signal" => Message::AppelSignal {
            appel: id(o, "c")?,
            pour: u8::try_from(entier(o, "pour")?).map_or_else(|_| invalide(), Ok)?,
            sorte: SorteSignal::depuis_nom(&texte(o, "s")?).map_or_else(invalide, Ok)?,
            i: u8::try_from(entier(o, "i")?).map_or_else(|_| invalide(), Ok)?,
            n: u8::try_from(entier(o, "n")?).map_or_else(|_| invalide(), Ok)?,
            x: texte(o, "x")?,
        },
        "recu" => Message::Recu { ids: liste_ids(o)? },
        "vu" => Message::Vu { ids: liste_ids(o)? },
        "piece_ouverte" => Message::PieceOuverte { ids: liste_ids(o)? },
        "piece_telechargee" => Message::PieceTelechargee { ids: liste_ids(o)? },
        "regle" => Message::Regle {
            regle: regle_depuis(entier(o, "regle")?)?,
        },
        "profil" => Message::Profil {
            pseudo: texte(o, "pseudo")?,
            couleur: u8::try_from(entier(o, "couleur")?).map_or_else(|_| invalide(), Ok)?,
            avatar: avatar(o)?,
        },
        "depart" => Message::Depart,
        "carnet" => Message::Carnet {
            profils: carnet(o)?,
        },
        "rotation" => Message::Rotation {
            n: u32_de(o, "n")?,
            cle: graine(o, "cle")?,
        },
        autre => {
            let ok = (1..=SORTE_MAX).contains(&autre.len())
                && autre
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_');
            if !ok {
                return invalide();
            }
            return Ok(Message::Inconnu {
                sorte: autre.to_string(),
                x: o.get("x")
                    .and_then(Value::as_str)
                    .filter(|x| propre(x, nettoyer_texte).is_ok())
                    .map(str::to_string),
            });
        }
    };
    sans_reste(o)?;
    Ok(m)
}

fn lire(o: &mut Map<String, Value>) -> Result<Enveloppe> {
    if entier(o, "v")? != VERSION {
        return invalide();
    }
    let id = id(o, "id")?;
    let heure_ms = entier_borne(o, "t")?;
    let regle = regle_depuis(entier(o, "e")?)?;
    let sorte = texte(o, "k")?;
    let message = message(&sorte, o)?;
    let e = Enveloppe {
        id,
        heure_ms,
        regle,
        message,
    };
    if !matches!(e.message, Message::Inconnu { .. }) {
        verifier(&e)?;
    }
    Ok(e)
}

/// Lit une charge utile de trame. Toute erreur est `message_invalide` (JSON illisible ou non
/// UTF-8, plus de `MAX_CHARGE` octets, champ hors des règles) ; une sorte inconnue n'en est pas une.
pub fn decoder(octets: &[u8]) -> Result<Enveloppe> {
    if octets.len() > MAX_CHARGE {
        return invalide();
    }
    let Ok(Strict(Value::Object(mut o))) = serde_json::from_slice::<Strict>(octets) else {
        return invalide();
    };
    let r = lire(&mut o);
    o.values_mut().for_each(effacer);
    r
}

/// Identifiant aléatoire d'un nouveau message (16 octets, getrandom : aléa du système ;
/// `crypto.getRandomValues` dans le navigateur).
pub fn nouvel_id() -> Result<IdMessage> {
    let mut id = [0u8; 16];
    getrandom::fill(&mut id).map_err(|_| Error::MlsInterne)?;
    Ok(id)
}

/// Messages qui ne se rangent pas dans l'historique : « écrit… », accusés de réception, de lecture,
/// d'ouverture et de téléchargement d'une pièce, présence et signalisation d'un appel.
pub fn est_volatile(m: &Message) -> bool {
    matches!(
        m,
        Message::Ecrit
            | Message::Activite { .. }
            | Message::AppelPresent { .. }
            | Message::AppelFin { .. }
            | Message::AppelSonne { .. }
            | Message::AppelRefus { .. }
            | Message::AppelSignal { .. }
            | Message::Recu { .. }
            | Message::Vu { .. }
            | Message::PieceOuverte { .. }
            | Message::PieceTelechargee { .. }
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn graine_remplie_en_place() {
        assert_eq!(Graine::remplir(|g| g.fill(7)), Graine::new([7; 32]));
        assert_eq!(*Graine::remplir(|g| g[31] = 1).as_bytes(), {
            let mut a = [0u8; 32];
            a[31] = 1;
            a
        });
    }

    fn env(message: Message) -> Enveloppe {
        Enveloppe {
            id: [7; 16],
            heure_ms: 1_700_000_000_000,
            regle: Regle::Desactive,
            message,
        }
    }

    fn piece(sorte: SortePiece, duree_ms: Option<u32>) -> Message {
        Message::Piece {
            r: Graine::new([9; 32]),
            piece: [3; 16],
            palier: 80,
            nom: "photo.png".into(),
            mime: "image/png".into(),
            taille: 12_345,
            sorte,
            duree_ms,
        }
    }

    fn tous() -> Vec<Message> {
        vec![
            Message::Texte {
                x: "Bonjour\nmonde 👋".into(),
            },
            piece(SortePiece::Image, None),
            piece(SortePiece::Vocal, Some(61_000)),
            piece(SortePiece::Fichier, None),
            piece(SortePiece::Video, Some(5)),
            Message::Reaction {
                cible: [1; 16],
                emoji: "👍🏽".into(),
            },
            Message::Reponse {
                cible: [2; 16],
                x: "Salut".into(),
            },
            Message::Modif {
                cible: [4; 16],
                x: "corrigé".into(),
            },
            Message::Retrait { cible: [5; 16] },
            Message::Ecrit,
            Message::Activite { a: Activite::Vocal },
            Message::Activite {
                a: Activite::Fichier,
            },
            Message::Recu { ids: vec![[6; 16]] },
            Message::Vu {
                ids: (0..50u8).map(|i| [i; 16]).collect(),
            },
            Message::PieceOuverte { ids: vec![[7; 16]] },
            Message::PieceTelechargee {
                ids: vec![[8; 16], [9; 16]],
            },
            Message::Regle {
                regle: Regle::CinqMinutes,
            },
            Message::Profil {
                pseudo: "Lea".into(),
                couleur: 9,
                avatar: None,
            },
            Message::Profil {
                pseudo: "Lea".into(),
                couleur: 0,
                avatar: Some(RefPiece {
                    r: Graine::new([8; 32]),
                    piece: [2; 16],
                    palier: 8000,
                }),
            },
            Message::Depart,
            Message::Carnet {
                profils: vec![
                    ProfilSigne {
                        siege: 0,
                        pseudo: "Lea".into(),
                        couleur: 1,
                        sig: [3; 64],
                    },
                    ProfilSigne {
                        siege: 19,
                        pseudo: "Chloé".into(),
                        couleur: 9,
                        sig: [4; 64],
                    },
                ],
            },
        ]
    }

    fn json(e: &Enveloppe) -> serde_json::Value {
        serde_json::from_slice(&encoder(e).unwrap()).unwrap()
    }

    #[test]
    fn aller_retour_par_sorte() {
        for (i, m) in tous().into_iter().enumerate() {
            for regle in [
                Regle::Desactive,
                Regle::DesLu,
                Regle::CinqMinutes,
                Regle::UneHeure,
            ] {
                let e = Enveloppe {
                    id: [i as u8; 16],
                    heure_ms: 42 + i as u64,
                    regle,
                    message: m.clone(),
                };
                let octets = encoder(&e).unwrap();
                assert!(octets.len() <= crate::MAX_CHARGE);
                assert_eq!(decoder(&octets).unwrap(), e, "{m:?}");
            }
        }
    }

    #[test]
    fn json_exact() {
        let o = encoder(&env(Message::Texte { x: "salut".into() })).unwrap();
        assert_eq!(
            std::str::from_utf8(&o).unwrap(),
            r#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":1700000000000,"e":0,"k":"texte","x":"salut"}"#
        );
        let o = encoder(&env(Message::Ecrit)).unwrap();
        assert_eq!(
            std::str::from_utf8(&o).unwrap(),
            r#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":1700000000000,"e":0,"k":"ecrit"}"#
        );
        let v = json(&env(piece(SortePiece::Vocal, Some(7))));
        assert_eq!(v["r"].as_str().unwrap().len(), 43);
        assert_eq!(v["piece"].as_str().unwrap().len(), 22);
        assert_eq!(v["sorte"], "vocal");
        assert_eq!(v["duree_ms"], 7);
        assert!(json(&env(piece(SortePiece::Image, None)))["duree_ms"].is_null());
        assert_eq!(
            json(&env(Message::Regle {
                regle: Regle::UneHeure
            }))["regle"],
            3
        );
    }

    fn profil(siege: u8) -> ProfilSigne {
        ProfilSigne {
            siege,
            pseudo: format!("Membre{siege}"),
            couleur: siege % 10,
            sig: [siege; 64],
        }
    }

    /// Carnet des profils : forme exacte, huit
    /// profils au plus, sièges croissants sans doublon, pseudonymes nettoyés, signature de 64
    /// octets ; un carnet plein tient dans une trame ; il n'est pas volatil.
    #[test]
    fn carnet_forme_et_bornes() {
        let plein = Message::Carnet {
            profils: (0..CARNET_MAX as u8).map(|s| profil(s * 2)).collect(),
        };
        let o = encoder(&env(plein.clone())).unwrap();
        assert!(o.len() <= JSON_MAX);
        assert_eq!(decoder(&o).unwrap().message, plein);
        assert!(!est_volatile(&plein));
        let v = json(&env(Message::Carnet {
            profils: vec![profil(3)],
        }));
        assert_eq!(v["k"], "carnet");
        assert_eq!(v["p"][0]["s"], 3);
        assert_eq!(v["p"][0]["pseudo"], "Membre3");
        assert_eq!(v["p"][0]["couleur"], 3);
        assert_eq!(v["p"][0]["sig"].as_str().unwrap().len(), 86);
        for ko in [
            vec![],
            (0..=CARNET_MAX as u8).map(profil).collect(),
            vec![profil(4), profil(2)],
            vec![profil(4), profil(4)],
            vec![ProfilSigne {
                couleur: 10,
                ..profil(1)
            }],
            vec![ProfilSigne {
                pseudo: " Lea".into(),
                ..profil(1)
            }],
            vec![ProfilSigne {
                siege: 255,
                ..profil(1)
            }],
        ] {
            assert_eq!(
                encoder(&env(Message::Carnet { profils: ko })).unwrap_err(),
                Error::MessageInvalide
            );
        }
        let sig = b64u(&[5; 64]);
        let tete = r#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":0,"k":"carnet","p":"#;
        let bon = format!(r#"{tete}[{{"s":1,"pseudo":"Lea","couleur":1,"sig":"{sig}"}}]}}"#);
        assert!(decoder(bon.as_bytes()).is_ok());
        for ko in [
            format!(r#"{tete}[{{"s":1,"pseudo":"Lea","couleur":1}}]}}"#),
            format!(r#"{tete}[{{"s":1,"pseudo":"Lea","couleur":1,"sig":"{sig}","z":1}}]}}"#),
            format!(
                r#"{tete}[{{"s":1,"pseudo":"Lea","couleur":1,"sig":"{}"}}]}}"#,
                &sig[..85]
            ),
            format!(r#"{tete}[{{"s":256,"pseudo":"Lea","couleur":1,"sig":"{sig}"}}]}}"#),
            format!(r#"{tete}[]}}"#),
            format!(r#"{tete}{{}}}}"#),
        ] {
            assert_eq!(
                decoder(ko.as_bytes()).unwrap_err(),
                Error::MessageInvalide,
                "{ko}"
            );
        }
    }

    #[test]
    fn sorte_inconnue_toleree() {
        let j = br#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":1,"k":"appel_invite","sdp":{"a":[1,2]},"x":null}"#;
        let e = decoder(j).unwrap();
        assert_eq!(
            e.message,
            Message::Inconnu {
                sorte: "appel_invite".into(),
                x: None
            }
        );
        assert_eq!(e.regle, Regle::DesLu);
        // « x » : texte de secours gardé s'il suit les règles d'un texte, sinon ignoré
        for (x, attendu) in [
            (r#""Sondage : pizza ?""#, Some("Sondage : pizza ?")),
            ("1", None),
            (r#""a\u0000b""#, None),
        ] {
            let j = format!(
                r#"{{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":1,"k":"sondage","x":{x}}}"#
            );
            assert_eq!(
                decoder(j.as_bytes()).unwrap().message,
                Message::Inconnu {
                    sorte: "sondage".into(),
                    x: attendu.map(String::from)
                },
                "{j}"
            );
        }
        // l'enveloppe reste vérifiée même pour une sorte inconnue
        for ko in [
            &br#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"k":"appel_invite"}"#[..],
            br#"{"v":4,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":0,"k":"appel_invite"}"#,
            br#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":0,"k":"Appel Invite"}"#,
            br#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":0,"k":""}"#,
            br#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":0,"k":7}"#,
        ] {
            assert_eq!(
                decoder(ko).unwrap_err(),
                Error::MessageInvalide,
                "{}",
                String::from_utf8_lossy(ko)
            );
        }
        // une sorte inconnue ne se ré-encode pas
        assert_eq!(
            encoder(&env(Message::Inconnu {
                sorte: "texte".into(),
                x: Some("a".into())
            }))
            .unwrap_err(),
            Error::MessageInvalide
        );
    }

    const T: &str = r#""v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":0"#;

    fn refuse(corps: &str) {
        let j = format!("{{{T},{corps}}}");
        assert_eq!(
            decoder(j.as_bytes()).unwrap_err(),
            Error::MessageInvalide,
            "{j}"
        );
    }

    fn accepte(corps: &str) -> Message {
        let j = format!("{{{T},{corps}}}");
        decoder(j.as_bytes())
            .unwrap_or_else(|e| panic!("{j} : {e}"))
            .message
    }

    #[test]
    fn champ_en_trop_refuse() {
        refuse(r#""k":"texte","x":"a","y":1"#);
        refuse(r#""k":"ecrit","x":"a""#);
        refuse(r#""k":"depart","extra":null"#);
        refuse(r#""k":"retrait","cible":"BwcHBwcHBwcHBwcHBwcHBw","x":"a""#);
    }

    #[test]
    fn champ_manquant_ou_mal_type_refuse() {
        refuse(r#""k":"texte""#);
        refuse(r#""k":"texte","x":5"#);
        refuse(r#""k":"texte","x":null"#);
        refuse(r#""k":"retrait""#);
        refuse(r#""k":"retrait","cible":"court""#);
        refuse(r#""k":"retrait","cible":"BwcHBwcHBwcHBwcHBwcHBw==""#);
        refuse(r#""k":"retrait","cible":"BwcHBwcHBwcHBwcHBwcHBx""#); // bits de bourrage non nuls
        refuse(r#""k":"reaction","cible":"BwcHBwcHBwcHBwcHBwcHBw""#);
        refuse(r#""k":"profil","pseudo":"Lea","couleur":1"#);
        refuse(r#""k":"profil","pseudo":"Lea","couleur":1.0,"avatar":null"#);
        refuse(r#""k":"profil","pseudo":"Lea","couleur":"1","avatar":null"#);
        refuse(r#""k":"regle","regle":4"#);
        refuse(r#""k":"regle","regle":-1"#);
        refuse(r#""k":"regle","regle":"1""#);
        for ko in [
            r#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","e":0,"k":"ecrit"}"#,
            r#"{"v":"3","id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":0,"k":"ecrit"}"#,
            r#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":-1,"e":0,"k":"ecrit"}"#,
            r#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":1.5,"e":0,"k":"ecrit"}"#,
            r#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":9007199254740992,"e":0,"k":"ecrit"}"#,
            r#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":4,"k":"ecrit"}"#,
            r#"[]"#,
            r#"null"#,
            r#""texte""#,
            r#"{}"#,
            "",
        ] {
            assert_eq!(
                decoder(ko.as_bytes()).unwrap_err(),
                Error::MessageInvalide,
                "{ko}"
            );
        }
        assert_eq!(accepte(r#""k":"ecrit""#), Message::Ecrit);
        assert_eq!(
            accepte(r#""k":"activite","a":"vocal""#),
            Message::Activite { a: Activite::Vocal }
        );
        assert_eq!(
            accepte(r#""k":"activite","a":"fichier""#),
            Message::Activite {
                a: Activite::Fichier
            }
        );
    }

    #[test]
    fn cle_repetee_refusee() {
        for ko in [
            r#"{"v":3,"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":0,"k":"ecrit"}"#,
            r#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":0,"k":"texte","x":"a","x":"b"}"#,
            r#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":0,"k":"appel","a":{"b":1,"b":2}}"#,
            r#"{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":0,"k":"appel","a":[{"b":1,"b":1}]}"#,
        ] {
            assert_eq!(
                decoder(ko.as_bytes()).unwrap_err(),
                Error::MessageInvalide,
                "{ko}"
            );
        }
    }

    #[test]
    fn reaction_longue_acceptee() {
        let emoji = "👩🏽\u{200D}❤\u{FE0F}\u{200D}💋\u{200D}👨🏿".to_string();
        let e = env(Message::Reaction {
            cible: [1; 16],
            emoji,
        });
        assert_eq!(decoder(&encoder(&e).unwrap()).unwrap(), e);
        assert_eq!(
            encoder(&env(Message::Reaction {
                cible: [1; 16],
                emoji: "a".into()
            }))
            .unwrap_err(),
            Error::MessageInvalide
        );
    }

    #[test]
    fn json_non_utf8_refuse() {
        let mut j = format!("{{{T},\"k\":\"texte\",\"x\":\"a").into_bytes();
        j.extend_from_slice(&[0xFF, 0xFE]);
        j.extend_from_slice(b"\"}");
        assert_eq!(decoder(&j).unwrap_err(), Error::MessageInvalide);
        assert_eq!(decoder(&[0xC0, 0x80]).unwrap_err(), Error::MessageInvalide);
    }

    #[test]
    fn taille_maximale_et_imbrication() {
        assert_eq!(
            decoder(&vec![b' '; crate::MAX_CHARGE + 1]).unwrap_err(),
            Error::MessageInvalide
        );
        let profond = format!(
            "{{{T},\"k\":\"x\",\"a\":{}{}}}",
            "[".repeat(1_000),
            "]".repeat(1_000)
        );
        assert_eq!(
            decoder(profond.as_bytes()).unwrap_err(),
            Error::MessageInvalide
        );
    }

    #[test]
    fn textes_deja_nettoyes() {
        refuse(r#""k":"texte","x":"""#);
        refuse(r#""k":"texte","x":"a\u202Eb""#);
        refuse(r#""k":"texte","x":"a\rb""#);
        refuse(r#""k":"texte","x":"e\u0301""#); // pas NFC
        refuse(r#""k":"modif","cible":"BwcHBwcHBwcHBwcHBwcHBw","x":"a\tb""#);
        refuse(r#""k":"reponse","cible":"BwcHBwcHBwcHBwcHBwcHBw","extrait":"a","x":"b""#); // plus d'extrait
        refuse(r#""k":"reponse","cible":"BwcHBwcHBwcHBwcHBwcHBw","x":"b\u0000""#);
        refuse(&format!(r#""k":"texte","x":"{}""#, "a".repeat(2001)));
        refuse(&format!(
            r#""k":"reponse","cible":"BwcHBwcHBwcHBwcHBwcHBw","x":"{}""#,
            "a".repeat(2001)
        ));
        refuse(r#""k":"profil","pseudo":"A","couleur":1,"avatar":null"#);
        refuse(r#""k":"profil","pseudo":" Lea","couleur":1,"avatar":null"#);
        assert_eq!(
            accepte(r#""k":"texte","x":"a\nb""#),
            Message::Texte { x: "a\nb".into() }
        );
        // l'encodeur refuse aussi un texte non nettoyé
        assert_eq!(
            encoder(&env(Message::Texte {
                x: "a\u{202E}".into()
            }))
            .unwrap_err(),
            Error::MessageInvalide
        );
        assert_eq!(
            encoder(&env(Message::Texte { x: String::new() })).unwrap_err(),
            Error::MessageInvalide
        );
        assert_eq!(
            encoder(&env(Message::Profil {
                pseudo: "😀Léa".into(),
                couleur: 1,
                avatar: None
            }))
            .unwrap_err(),
            Error::MessageInvalide
        );
    }

    #[test]
    fn bornes_des_champs() {
        let c = r#""cible":"BwcHBwcHBwcHBwcHBwcHBw""#;
        // ids : 1 à 50
        let id = r#""BwcHBwcHBwcHBwcHBwcHBw""#;
        refuse(r#""k":"recu","ids":[]"#);
        refuse(&format!(r#""k":"vu","ids":[{}]"#, vec![id; 51].join(",")));
        assert!(
            matches!(accepte(&format!(r#""k":"vu","ids":[{}]"#, vec![id; 50].join(","))), Message::Vu { ids } if ids.len() == 50)
        );
        refuse(r#""k":"recu","ids":"x""#);
        refuse(&format!(r#""k":"recu","ids":[{id},5]"#));
        // emoji : un élément de la liste emoji 15.0
        refuse(&format!(r#""k":"reaction",{c},"emoji":"👍👍""#));
        refuse(&format!(r#""k":"reaction",{c},"emoji":"""#));
        refuse(&format!(r#""k":"reaction",{c},"emoji":"\u202E""#));
        assert!(matches!(
            accepte(&format!(r#""k":"reaction",{c},"emoji":"🇫🇷""#)),
            Message::Reaction { .. }
        ));
        assert_eq!(
            encoder(&env(Message::Reaction {
                cible: [0; 16],
                emoji: "ab".into()
            }))
            .unwrap_err(),
            Error::MessageInvalide
        );
        // couleur 0..=9
        refuse(r#""k":"profil","pseudo":"Lea","couleur":10,"avatar":null"#);
        refuse(r#""k":"profil","pseudo":"Lea","couleur":-1,"avatar":null"#);
        assert!(matches!(
            accepte(r#""k":"profil","pseudo":"Lea","couleur":9,"avatar":null"#),
            Message::Profil { couleur: 9, .. }
        ));
        // avatar : objet exact
        let r = "CQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQk";
        assert_eq!(r.len(), 43);
        let p = r#""BwcHBwcHBwcHBwcHBwcHBw""#;
        assert!(matches!(
            accepte(&format!(
                r#""k":"profil","pseudo":"Lea","couleur":1,"avatar":{{"r":"{r}","piece":{p},"palier":160}}"#
            )),
            Message::Profil {
                avatar: Some(_),
                ..
            }
        ));
        refuse(&format!(
            r#""k":"profil","pseudo":"Lea","couleur":1,"avatar":{{"r":"{r}","piece":{p}}}"#
        ));
        refuse(&format!(
            r#""k":"profil","pseudo":"Lea","couleur":1,"avatar":{{"r":"{r}","piece":{p},"palier":160,"z":1}}"#
        ));
        refuse(&format!(
            r#""k":"profil","pseudo":"Lea","couleur":1,"avatar":{{"r":"{r}","piece":{p},"palier":16384}}"#
        ));
    }

    #[test]
    fn pieces_bornes() {
        let r = "CQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQk";
        let p = "BwcHBwcHBwcHBwcHBwcHBw";
        let base = |palier: &str, nom: &str, mime: &str, taille: &str, sorte: &str, duree: &str| {
            format!(
                r#""k":"piece","r":"{r}","piece":"{p}","palier":{palier},"nom":"{nom}","mime":"{mime}","taille":{taille},"sorte":"{sorte}","duree_ms":{duree}"#
            )
        };
        assert!(matches!(
            accepte(&base(
                "8000",
                "a.png",
                "image/png",
                "9007199254740991",
                "image",
                "null"
            )),
            Message::Piece { .. }
        ));
        for ok in BUCKETS {
            accepte(&base(&ok.to_string(), "a", "a/b", "1", "fichier", "1"));
        }
        for ko in [
            "0", "2", "79", "8001", "49152", "81921", "-80", "80.5", "\"80\"", "null",
        ] {
            refuse(&base(ko, "a", "a/b", "1", "fichier", "null"));
        }
        refuse(&base(
            "80",
            "a",
            "a/b",
            "9007199254740992",
            "fichier",
            "null",
        ));
        refuse(&base("80", "a", "a/b", "-1", "fichier", "null"));
        refuse(&base("80", "a", "a/b", "1", "audio", "null"));
        refuse(&base("80", "a", "a/b", "1", "fichier", "4294967296"));
        refuse(&base("80", "a", "a/b", "1", "fichier", "-1"));
        refuse(&base("80", "a", "a/b", "1", "fichier", "1.5"));
        refuse(&base("80", "a", "a/b", "1", "fichier", "\"1\""));
        // nom : déjà au format de safeName ; mime : ASCII visible
        refuse(&base("80", "a\\/b", "a/b", "1", "fichier", "null"));
        refuse(&base("80", "..a", "a/b", "1", "fichier", "null"));
        refuse(&base("80", "", "a/b", "1", "fichier", "null"));
        refuse(&base("80", "a\\u202Eb", "a/b", "1", "fichier", "null"));
        refuse(&base("80", "a", "", "1", "fichier", "null"));
        refuse(&base("80", "a", "a b", "1", "fichier", "null"));
        refuse(&base("80", "a", "é/b", "1", "fichier", "null"));
        refuse(&base(
            "80",
            "a",
            &format!("a/{}", "b".repeat(200)),
            "1",
            "fichier",
            "null",
        ));
        // graine et identifiant
        let sans_r = format!(
            r#""k":"piece","piece":"{p}","palier":80,"nom":"a","mime":"a/b","taille":1,"sorte":"fichier","duree_ms":null"#
        );
        refuse(&sans_r);
        refuse(&base("80", "a", "a/b", "1", "fichier", "null").replace(r, "CQkJ"));
        refuse(&base("80", "a", "a/b", "1", "fichier", "null").replace(r, &format!("{r}CQ")));
        // l'encodeur applique les mêmes règles
        let mut m = piece(SortePiece::Image, None);
        if let Message::Piece { palier, .. } = &mut m {
            *palier = 16384;
        }
        assert_eq!(encoder(&env(m)).unwrap_err(), Error::MessageInvalide);
        let mut m = piece(SortePiece::Image, None);
        if let Message::Piece { nom, .. } = &mut m {
            *nom = "a/b".into();
        }
        assert_eq!(encoder(&env(m)).unwrap_err(), Error::MessageInvalide);
    }

    #[test]
    fn envoi_trop_gros() {
        // 3 500 octets de texte ordinaire : tient.
        let e = env(Message::Texte {
            x: "é".repeat(1750),
        });
        let o = encoder(&e).unwrap();
        assert!(o.len() <= JSON_MAX);
        assert_eq!(decoder(&o).unwrap(), e);
        // 2 000 guillemets, saut de ligne ou barre : l'échappement double le JSON, au-delà de 3 900 octets.
        for c in ["\"", "\n", "\\"] {
            // « a » en tête : un texte fait seulement de sauts de ligne est refusé (aucun caractère visible).
            let e = env(Message::Texte {
                x: format!("a{}", c.repeat(1999)),
            });
            assert_eq!(encoder(&e).unwrap_err(), Error::TropGrand, "{c:?}");
        }
        // la borne est exacte
        let entete = encoder(&env(Message::Texte { x: "a".into() }))
            .unwrap()
            .len()
            - 1;
        let n = (JSON_MAX - entete) / 2;
        let e = env(Message::Texte { x: "\"".repeat(n) });
        assert_eq!(encoder(&e).unwrap().len(), entete + 2 * n);
        let e = env(Message::Texte {
            x: "\"".repeat(n + 1),
        });
        assert_eq!(encoder(&e).unwrap_err(), Error::TropGrand);
        assert_eq!(
            encoder(&env(Message::Texte { x: "\u{1}".into() })).unwrap_err(),
            Error::MessageInvalide
        );
    }

    #[test]
    fn debug_cache_la_graine() {
        let g = Graine::new([0xAB; 32]);
        let s = format!("{g:?} {:?}", piece(SortePiece::Image, None));
        assert!(
            !s.contains("171") && !s.contains("ab") && !s.contains("AB"),
            "{s}"
        );
        assert_eq!(g, g.clone());
        assert_ne!(g, Graine::new([0xAC; 32]));
        assert_eq!(g.as_bytes(), &[0xAB; 32]);
    }

    #[test]
    fn sonnerie_et_refus() {
        let c = [9u8; 16];
        for m in [
            Message::AppelSonne {
                appel: c,
                video: true,
                pour: vec![0, 3, 254],
            },
            Message::AppelSonne {
                appel: c,
                video: false,
                pour: (0..50).collect(),
            },
            Message::AppelRefus {
                appel: c,
                attente: false,
            },
            Message::AppelRefus {
                appel: c,
                attente: true,
            },
            Message::AppelPresent {
                appel: c,
                video: false,
                muet: true,
                masque: true,
                enr: Enregistrement {
                    demande: 255,
                    accord: 1,
                    refus: true,
                },
            },
            Message::AppelFin {
                appel: c,
                gratuit: true,
            },
        ] {
            let e = env(m);
            assert_eq!(decoder(&encoder(&e).unwrap()).unwrap(), e);
            assert!(est_volatile(&e.message));
        }
        // Drapeaux facultatifs, écrits seulement s'ils sont vrais ; `false` écrit ou une autre valeur : refusé (une
        // seule écriture d'un même message).
        let id = r#""c":"CQkJCQkJCQkJCQkJCQkJCQ""#;
        assert_eq!(
            String::from_utf8(
                encoder(&env(Message::AppelRefus {
                    appel: c,
                    attente: false
                }))
                .unwrap()
                .to_vec()
            )
            .unwrap()
            .matches("attente")
            .count(),
            0
        );
        for (corps, ok) in [
            (format!(r#""k":"appel_refus",{id},"attente":true"#), true),
            (format!(r#""k":"appel_refus",{id},"attente":false"#), false),
            (format!(r#""k":"appel_refus",{id},"attente":1"#), false),
            (
                format!(r#""k":"appel_present",{id},"video":true,"muet":true"#),
                true,
            ),
            (
                format!(r#""k":"appel_present",{id},"video":true,"muet":false"#),
                false,
            ),
            (
                format!(r#""k":"appel_present",{id},"video":true,"masque":true"#),
                true,
            ),
            (
                format!(r#""k":"appel_present",{id},"video":true,"demande":1"#),
                true,
            ),
            (
                format!(r#""k":"appel_present",{id},"video":true,"demande":0"#),
                false,
            ),
            (
                format!(r#""k":"appel_present",{id},"video":true,"accord":256"#),
                false,
            ),
            (format!(r#""k":"appel_fin",{id},"gratuit":true"#), true),
            (format!(r#""k":"appel_fin",{id},"gratuit":"oui""#), false),
        ] {
            let j = format!(r#"{{"v":3,"id":"BwcHBwcHBwcHBwcHBwcHBw","t":5,"e":0,{corps}}}"#);
            assert_eq!(decoder(j.as_bytes()).is_ok(), ok, "{j}");
        }
        assert_eq!(
            json(&env(Message::AppelSonne {
                appel: c,
                video: false,
                pour: vec![1, 2]
            }))["pour"],
            serde_json::json!([1, 2])
        );
        for pour in [vec![], vec![2, 1], vec![1, 1], vec![255], (0..51).collect()] {
            assert_eq!(
                encoder(&env(Message::AppelSonne {
                    appel: c,
                    video: false,
                    pour: pour.clone()
                }))
                .unwrap_err(),
                Error::MessageInvalide,
                "{pour:?}"
            );
        }
        let id = r#""c":"CQkJCQkJCQkJCQkJCQkJCQ""#;
        for corps in [
            format!(r#""k":"appel_sonne",{id},"video":true,"pour":[]"#),
            format!(r#""k":"appel_sonne",{id},"video":true,"pour":[3,1]"#),
            format!(r#""k":"appel_sonne",{id},"video":true,"pour":[1,1]"#),
            format!(r#""k":"appel_sonne",{id},"video":true,"pour":[256]"#),
            format!(r#""k":"appel_sonne",{id},"video":true,"pour":[255]"#),
            format!(r#""k":"appel_sonne",{id},"video":true,"pour":[-1]"#),
            format!(r#""k":"appel_sonne",{id},"video":true,"pour":["1"]"#),
            format!(r#""k":"appel_sonne",{id},"video":true,"pour":1"#),
            format!(r#""k":"appel_sonne",{id},"video":1,"pour":[1]"#),
            format!(r#""k":"appel_sonne",{id},"pour":[1]"#),
            format!(r#""k":"appel_sonne",{id},"video":true,"pour":[1],"x":1"#),
            format!(r#""k":"appel_refus",{id},"video":true"#),
            r#""k":"appel_refus""#.to_string(),
        ] {
            refuse(&corps);
        }
    }

    #[test]
    fn volatiles() {
        for m in tous() {
            let attendu = matches!(
                m,
                Message::Ecrit
                    | Message::Activite { .. }
                    | Message::Recu { .. }
                    | Message::Vu { .. }
                    | Message::PieceOuverte { .. }
                    | Message::PieceTelechargee { .. }
            );
            assert_eq!(est_volatile(&m), attendu, "{m:?}");
        }
        assert!(!est_volatile(&Message::Inconnu {
            sorte: "appel_invite".into(),
            x: None
        }));
    }

    #[test]
    fn jamais_de_panique_sur_entrees_hostiles() {
        let mut graine = 0x2545_F491_4F6C_DD1Du64;
        let mut alea = || {
            graine ^= graine << 13;
            graine ^= graine >> 7;
            graine ^= graine << 17;
            graine
        };
        let modele = encoder(&env(piece(SortePiece::Image, None)))
            .unwrap()
            .to_vec();
        for _ in 0..3000 {
            let mut v = modele.clone();
            for _ in 0..(1 + alea() % 4) {
                let i = (alea() as usize) % v.len();
                v[i] = alea() as u8;
            }
            let _ = decoder(&v);
            let n = (alea() % 200) as usize;
            let b: Vec<u8> = (0..n).map(|_| alea() as u8).collect();
            let _ = decoder(&b);
        }
    }
}
