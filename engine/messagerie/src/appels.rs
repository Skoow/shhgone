//! Appels à deux dans une conversation (conception de la messagerie §9) : la signalisation et les décisions. Même forme
//! que les autres machines : `Appels::traiter(&Cx, Evenement) -> Vec<Action>` (seul `Cx::t` sert).
//!
//! L'app tient le micro, la caméra et la connexion WebRTC (DTLS-SRTP : le chiffrement du média
//! n'est pas ici) ; elle fait les actions dans l'ordre et rend ce que WebRTC lui donne
//! ([`Evenement::Decrit`], [`Evenement::Candidat`], [`Evenement::Lien`]). Les messages d'appel
//! ([`Action::Signaler`]) partent dans la conversation
//! (`conversations::Evenement::SignalerAppel`) ; ceux du contact reviennent par
//! [`Evenement::Recu`] (`conversations::Action::Appel`, d'un contact seulement).
//!
//! - Places : 0 pour la plus petite clé d'identité, 1 pour l'autre, la même chose des deux côtés ;
//!   la place 0 propose (offre), l'autre répond.
//! - Un seul appel à la fois : un autre contact qui appelle pendant ce temps lit « occupé », et
//!   nous avons un appel manqué. L'appel lancé s'arrête dès qu'il est refusé, occupé ou sans
//!   réponse (30 s).
//! - Deux appels lancés en même temps : le plus petit identifiant l'emporte, l'autre s'y rallie.
//! - Adresse IP : relais seulement, sauf si les deux ont choisi la connexion directe
//!   ([`Evenement::Appeler`], `direct`). Tout candidat qui n'est pas du relais est alors jeté,
//!   à l'envoi comme à la réception. L'adresse liée d'un candidat du relais (notre adresse
//!   publique, vue par lui) est toujours remise à zéro.
//! - Une clé de plus que DTLS, tirée ici à chaque connexion et dite dans la conversation (déjà
//!   post-quantique) : l'app en chiffre chaque trame du son et de l'image ([`Paire::Ouvrir`],
//!   [`Paire::Distante`]). Une description sans clé est refusée.
//! - Son à débit constant : la taille des paquets ne dit rien de la parole.
//! - Présence, sonnerie et signaux partent en trames volatiles, perdues si la connexion coupe ou si
//!   deux Commits passent pendant leur trajet : présence et sonnerie sont redites toutes les 5 s
//!   tant que ça sonne ou que le lien direct manque ; un appel déjà sonné ici ne ressonne pas.
//! - Le dernier mot (raccroché, refusé, occupé) est déposé comme un message : gardé avant d'être
//!   envoyé, renvoyé jusqu'à l'accusé du serveur, poussé à l'autre aussitôt et à sa reconnexion
//!   sinon. L'appel est alors oublié ici ; si l'autre s'y dit encore présent, il est redit. Le lien
//!   direct est fermé en même temps ([`Paire::Fermer`]).
//! - L'autre disparu sans un mot (app morte, téléphone éteint) : raccroché quand le lien direct est
//!   coupé et sa présence muette depuis [`ABSENT_MS`].
//! - Micro et caméra : permis par un bail de 3 s ([`Action::Permis`]), redonné chaque seconde tant
//!   que l'appel vit. À son échéance l'app coupe seule le son et l'image, et les rend au bail suivant ; elle ne
//!   lâche le micro qu'à l'ordre final.
//! - Enregistrer : rien avant l'accord de l'autre, demandé et donné dans la présence. L'accord vaut pour une demande, un
//!   refus pour tout l'appel. Une app modifiée peut enregistrer sans demander : rien ne l'empêche.
//! - Rien n'est gardé de l'appel, sauf son dernier mot, chiffré, tant que l'autre ne l'a pas lu
//!   (une heure au plus ici, sept jours sur le serveur, comme un message). Un contact hors ligne ne sonne pas.
use crate::coffres::IdIdentite;
use crate::contrats::{Constat, Micro};
use crate::conversations::Cx;
use crate::regles::Ik;
use crate::relais::Relais;
use serde_json::{Value, json};
use shhdrop_salon::{
    Enregistrement, IdMessage, Message, SIGNAL_MAX, SIGNAL_MORCEAUX, SorteSignal, nouvel_id,
};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use zeroize::Zeroizing;

/// Clé des trames du son et de l'image, dans un sens, pour une connexion.
pub type Cle = Zeroizing<[u8; 32]>;

/// Une sonnerie dure au plus ce temps, des deux côtés.
pub const SONNERIE_MS: u64 = 30_000;
/// Seul dans l'appel (l'autre a disparu sans prévenir) : raccroché au bout de ce temps.
pub const SEUL_MS: u64 = 60_000;
/// Relais puis micro attendus au plus ce temps ; au-delà, l'appel est abandonné.
pub const ENTREE_MS: u64 = 60_000;
/// Présence redite à cet intervalle.
pub const PRESENCE_MS: u64 = 15_000;
/// Sans présence ni lien direct depuis ce temps, l'autre est montré « connexion perdue », puis retiré.
const PRESENCE_DOUTE_MS: u64 = 20_000;
pub const PRESENCE_PERDUE_MS: u64 = 40_000;
/// Lien direct coupé et présence muette depuis ce temps : l'autre a disparu, raccroché. Un
/// changement de réseau (Wi-Fi, 4G) de 10 s ne coupe rien : la présence est alors redite toutes les
/// 5 s, et il reste une seconde de trajet.
pub const ABSENT_MS: u64 = 16_000;
const TIC_MS: u64 = 5_000;
/// Octets d'un morceau d'offre ou de réponse (le moteur en accepte 3 600).
pub const MORCEAU: usize = 3_000;
/// File d'envoi : rafale de 12 messages, puis 1,5 par seconde (3 unités par ms, 2 000 par
/// message), sous la limite du serveur pour les trames volatiles.
const RAFALE: u64 = 12;
const JETON: u64 = 2_000;
const REESSAI_MS: u64 = 400;
/// Un message qui ne part pas est abandonné après ce délai.
const ABANDON_MS: u64 = 20_000;
const REPRISES: u8 = 3;
const REPRISE_MS: u64 = 2_000;
/// Une connexion établie n'est pas refaite sur une offre ; une en cours, au plus toutes les 10 s.
const OFFRE_INTERVALLE_MS: u64 = 10_000;
/// Connexion toujours pas établie après ce délai : la place 0 la refait.
const LIAISON_MS: u64 = 20_000;
/// Durée d'un appel : celle des identifiants du relais (4 h). Dix minutes avant, [`Vue::fin_proche`] ;
/// 5 s avant, raccroché ([`Fin::Duree`]).
pub const APPEL_DUREE_S: u64 = 4 * 3600;
const AVANT_FIN_MS: u64 = 600_000;
const CANDIDATS: usize = 64;
/// Durée d'une permission du micro et de la caméra, et intervalle auquel elle est redonnée.
pub const BAIL_MS: u64 = 3_000;
pub const BAIL_REDIT_MS: u64 = 1_000;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Erreur {
    /// Un autre appel est en cours ou sonne.
    EnCours,
    Ferme,
}

/// Pourquoi notre dernier appel n'a pas été pris.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Issue {
    Refus,
    Occupe,
    Absent,
}

/// Pourquoi l'appel s'est arrêté de lui-même.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Fin {
    /// Micro refusé, absent, ou pas ouvert en une minute.
    Micro,
    /// Pas d'identifiants du relais (hors ligne, relais fermé). Au décroché, ça ressonne.
    Relais,
    /// 4 heures : rappeler.
    Duree,
    /// Seul depuis une minute, ou l'autre disparu ([`ABSENT_MS`]).
    Seul,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Etat {
    Aucun,
    /// L'autre est dans l'appel, pas nous (il sonne, ou nous avons raccroché les premiers).
    SansNous,
    /// Relais puis micro demandés.
    Entree,
    Dans,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Lien {
    Connexion,
    Lie,
    Coupe,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Son {
    /// Retour d'appel, en boucle : ça sonne chez l'autre.
    Retour,
    /// On nous appelle, en boucle.
    Sonnerie,
    /// L'autre est occupé, une fois.
    Occupe,
    /// Resté sans réponse, une fois : téléphone éteint, personne ne décroche, ou contact caché.
    Indisponible,
    /// Appel terminé (d'un côté ou de l'autre, coupure comprise) ou refusé, une fois. Rien pour qui
    /// raccroche avant la réponse ni pour qui refuse.
    Fin,
}

/// Où en est l'enregistrement de l'appel.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Enregistre {
    /// J'attends l'accord de l'autre.
    Attend,
    /// L'autre attend le mien.
    Demande,
    Moi,
    Autre,
    RefusMoi,
    RefusAutre,
}

/// Ce que l'app fait de la copie du son et de l'image.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Copie {
    Commencer,
    Garder,
    /// Refusée : effacée.
    Jeter,
}

/// Notre dernier mot sur un appel fini pour nous.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Reponse {
    Fin,
    Refus,
    Occupe,
}

/// L'autre, dans l'appel.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Autre {
    pub video: bool,
    pub muet: bool,
    /// Son adresse IP est masquée : l'appel passe par le relais.
    pub masque: bool,
    pub lien: Lien,
}

/// Ce que l'écran montre de l'appel avec un contact.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Vue {
    pub etat: Etat,
    /// On nous appelle ; vrai : appel vidéo.
    pub sonnerie: Option<bool>,
    pub autre: Option<Autre>,
    /// Ça sonne chez l'autre.
    pub appele: bool,
    pub issue: Option<Issue>,
    pub erreur: Option<Fin>,
    /// Début de la conversation, à deux (horloge monotone) ; la sonnerie ne compte pas.
    pub debut: Option<u64>,
    /// Seul dans l'appel : raccroché à cette heure.
    pub fin_seul: Option<u64>,
    /// L'appel atteint ses 4 heures dans moins de dix minutes.
    pub fin_proche: bool,
    pub micro: bool,
    pub camera: bool,
    pub enregistre: Option<Enregistre>,
}

/// Candidat ICE (`candidate:…`), sa ligne média (`sdpMid`, `sdpMLineIndex`).
#[derive(Clone, PartialEq, Eq)]
pub struct Candidat {
    pub candidat: String,
    pub mid: Option<String>,
    pub ligne: Option<u8>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Description {
    Offre,
    Reponse,
}

/// État de la connexion WebRTC, dit par l'app.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum EtatLien {
    Lie,
    /// Coupure passagère (`disconnected`).
    Coupe,
    /// `failed` : la place 0 repropose, trois fois vite, puis à chaque présence redite.
    Echec,
    /// Fermée, ou une opération WebRTC a échoué : lâchée, refaite à la présence suivante.
    Ferme,
}

/// Un correspondant : contact `ik` de l'une de nos identités (aucune : la première). Le même
/// contact sous deux identités fait deux correspondants.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub struct Qui {
    pub identite: Option<IdIdentite>,
    pub ik: Ik,
}

impl Qui {
    /// Adresse IP toujours masquée pour une identité ajoutée : un contact des deux identités
    /// verrait la même.
    fn masque(&self, direct: bool) -> bool {
        !direct || self.identite.is_some()
    }
}

pub enum Evenement {
    /// Appelle le contact `qui` (`video` : caméra allumée ; `direct` : réglage « Connexion
    /// directe », éteint au départ, lu au début de chaque appel).
    /// Fin : [`Action::Appele`], tout de suite ; la suite se
    /// lit dans [`Appels::de`] à chaque [`Action::Change`].
    Appeler {
        demande: u64,
        qui: Qui,
        video: bool,
        direct: bool,
    },
    /// Décroche l'appel de `qui` qui sonne, avec la caméra si c'est un appel vidéo.
    /// `video` : l'appel affiché était un appel vidéo ; sinon la caméra reste fermée, même si
    /// l'appelant l'a changé entre-temps.
    Decrocher { qui: Qui, video: bool, direct: bool },
    /// Refuse l'appel de `qui` qui sonne : il le voit.
    Refuser { qui: Qui },
    /// Raccroche, ou annule l'entrée en cours.
    Raccrocher { qui: Qui },
    /// Micro coupé ou rouvert par l'app : l'autre le voit.
    Micro { qui: Qui, actif: bool },
    /// Caméra allumée ou éteinte par l'app (ou arrêtée d'elle-même) : l'autre le voit.
    Camera { qui: Qui, active: bool },
    /// Demande à enregistrer l'appel, ou y met fin.
    Enregistrer { qui: Qui, oui: bool },
    /// Accepte la demande de l'autre, ou refuse pour tout l'appel, même après l'avoir acceptée.
    Accorder { qui: Qui, oui: bool },
    /// Message d'appel du contact `qui` (`conversations::Action::Appel`).
    Recu { qui: Qui, message: Box<Message> },
    /// Sonnerie arrivée trop tard : elle ne sonne pas, l'appel manqué est dit.
    Tardif { qui: Qui, message: Box<Message> },
    /// Contacts cachés de cette identité, tant que leur code n'est pas tapé. Leur appel ne sonne pas, ne se montre pas
    /// et rien ne leur répond, pas même « occupé » : ils ne le distinguent pas d'un téléphone éteint.
    Taire {
        identite: Option<IdIdentite>,
        caches: BTreeSet<Ik>,
    },
    /// Réponse à [`Action::Relais`] ; `None` : pas d'identifiants.
    Relais { essai: u64, relais: Option<Relais> },
    /// Réponse à [`Action::Media`] : la caméra est allumée ou non ; `None` : micro refusé.
    Media { essai: u64, camera: Option<bool> },
    /// Réponse à [`Action::Signaler`] ; faux : pas parti (`PasMaintenant`), réessayé.
    Signale { n: u64, ok: bool },
    /// Offre ou réponse créée par la connexion `paire` (`setLocalDescription` fait).
    Decrit {
        qui: Qui,
        paire: u64,
        sorte: Description,
        sdp: String,
    },
    /// Candidat trouvé par la connexion `paire`.
    Candidat {
        qui: Qui,
        paire: u64,
        candidat: Candidat,
    },
    Lien {
        qui: Qui,
        paire: u64,
        etat: EtatLien,
    },
    /// `qui` est bloqué, nous a bloqués ou n'est plus un contact : l'appel s'arrête et rien n'en
    /// reste ici (ni état, ni issue, ni appel manqué).
    Oublier { qui: Qui },
    /// L'heure d'un [`Action::Reveiller`] est passée.
    Heure,
    /// Tout est raccroché ; plus rien n'est traité.
    Fermer,
}

pub enum Paire {
    /// Créer la connexion : un seul serveur ICE (`relais`, `credential` SECRET), politique
    /// « tout » si `direct`, sinon « relais » ; `max-bundle`, `rtcp-mux` exigé ; micro et caméra
    /// de l'entrée `essai`. `offre` : une ligne audio et une ligne vidéo en envoi et réception,
    /// offre créée et rendue par [`Evenement::Decrit`]. `cle` (SECRET, AES-256-GCM) : chiffre
    /// chaque trame envoyée, avant SRTP ; aucune trame ne part en clair. Le son et l'image ont
    /// chacun leur clé dérivée (SFrame, RFC 9605 : un numéro de clé par piste), et le compteur
    /// d'une piste ne repart jamais de zéro tant que la connexion vit.
    Ouvrir {
        essai: u64,
        relais: Relais,
        direct: bool,
        offre: bool,
        cle: Cle,
    },
    /// Description de l'autre à poser (`setRemoteDescription`) ; après une offre : réponse
    /// créée et rendue par [`Evenement::Decrit`]. `cle` (SECRET) ouvre ses trames ; une trame qui
    /// ne s'ouvre pas est jetée.
    Distante {
        sorte: Description,
        sdp: String,
        cle: Cle,
    },
    /// Candidat de l'autre, toujours après [`Paire::Distante`].
    Candidat(Candidat),
    Fermer,
}

pub enum Action {
    /// Fin d'un [`Evenement::Appeler`] : l'entrée a commencé, ou elle est refusée.
    Appele {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    /// Identifiants du relais pour un appel avec `qui`, à rendre par [`Evenement::Relais`].
    /// Demandés avant le micro : un appel impossible ne demande rien.
    Relais { essai: u64, qui: Qui },
    /// Ouvrir le micro, et la caméra si `video` ; réponse [`Evenement::Media`].
    Media { essai: u64, qui: Qui, video: bool },
    /// Arrêter le micro et la caméra de l'entrée `essai`.
    Lacher { essai: u64 },
    /// Message d'appel pour `qui` ; réponse [`Evenement::Signale`]. Un seul à
    /// la fois par contact.
    Signaler {
        n: u64,
        qui: Qui,
        message: Box<Message>,
    },
    /// Pour la connexion `paire` avec `qui` ; à faire dans l'ordre, chacune finie avant la suivante.
    Paire { qui: Qui, paire: u64, quoi: Paire },
    /// Copie de l'appel de l'entrée `essai`, chez qui l'a demandée.
    Copier { essai: u64, quoi: Copie },
    /// Son à jouer à la place du précédent, un seul à la fois ; aucun : silence.
    Son(Option<Son>),
    /// Micro et caméra permis jusqu'à `jusqu_a` (horloge monotone), à la place du bail d'avant :
    /// sans bail neuf à cette heure, l'app coupe seule le son et l'image, sans lâcher le micro, et les
    /// rend au bail suivant. `None` : l'app lâche tout de suite, et lâche ceux qui s'ouvriraient encore.
    Permis { jusqu_a: Option<u64> },
    /// Appel de `qui` resté sans réponse, ou arrivé pendant un autre.
    Manque { qui: Qui, video: bool },
    /// L'état affiché de l'appel avec `qui` a changé ([`Appels::de`]).
    Change { qui: Qui },
    /// Envoyer [`Evenement::Heure`] à `a` (horloge monotone) ; remplace le réveil d'avant.
    Reveiller { a: u64 },
}

// ------------------------------------------------------------ candidats et SDP

/// Blanc au sens de `\s` en JavaScript, au moins : U+FEFF compte.
fn blanc(c: char) -> bool {
    c.is_whitespace() || c == '\u{feff}'
}

fn mot(s: &str) -> bool {
    !s.is_empty() && !s.chars().any(blanc)
}

fn nombre(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit())
}

/// Type d'un candidat ICE, lu à sa place (8e champ : `candidate:<fondation> <composante>
/// <transport> <priorité> <adresse> <port> typ <type>`), jamais ailleurs dans la ligne.
fn type_candidat(c: &str) -> Option<&str> {
    let mut m = c.strip_prefix("candidate:")?.split(' ');
    let mut champ = || m.next().unwrap_or("");
    let ok = mot(champ())
        && nombre(champ())
        && mot(champ())
        && nombre(champ())
        && mot(champ())
        && nombre(champ())
        && champ() == "typ";
    ok.then(champ)
}

/// Vrai pour un candidat du relais seulement.
pub fn candidat_relais(c: &str) -> bool {
    type_candidat(c) == Some("relay")
}

fn candidat_permis(c: &str, direct: bool) -> bool {
    match type_candidat(c) {
        Some("relay") => true,
        Some("host" | "srflx" | "prflx") => direct,
        _ => false,
    }
}

/// Adresse liée d'un candidat (`raddr <adresse> rport <port>` : notre adresse IP publique,
/// vue par le relais) remise à `0.0.0.0` et `0`. ICE n'en a pas besoin.
pub fn sans_adresse_liee(c: &str) -> String {
    const RADDR: &str = " raddr ";
    const RPORT: &str = " rport ";
    let mut out = String::with_capacity(c.len());
    let mut reste = c;
    while let Some(i) = reste.find(RADDR) {
        let apres = &reste[i + RADDR.len()..];
        let adresse = apres.find(blanc).unwrap_or(apres.len());
        let port = apres[adresse..].strip_prefix(RPORT).map(|p| {
            let chiffres = p.bytes().take_while(u8::is_ascii_digit).count();
            (chiffres, &p[chiffres..])
        });
        match port {
            Some((chiffres, suite)) if adresse > 0 && chiffres > 0 => {
                out.push_str(&reste[..i]);
                out.push_str(" raddr 0.0.0.0 rport 0");
                reste = suite;
            }
            _ => {
                out.push_str(&reste[..i + 1]);
                reste = &reste[i + 1..];
            }
        }
    }
    out.push_str(reste);
    out
}

/// SDP sans candidat interdit (seuls ceux du relais, sauf `direct`), adresses liées retirées,
/// son à débit constant, volume de la voix jamais envoyé, fins de ligne CRLF.
pub fn filtrer_sdp(sdp: &str, direct: bool) -> String {
    fn opus(l: &str) -> Option<&str> {
        let (n, codec) = l.strip_prefix("a=rtpmap:")?.split_once(' ')?;
        let nom = codec.split('/').next()?;
        nom.eq_ignore_ascii_case("opus").then_some(n)
    }
    fn reglage(l: &str) -> Option<(&str, &str)> {
        l.strip_prefix("a=fmtp:")?.split_once(' ')
    }
    let mut out = String::with_capacity(sdp.len());
    let lignes = || sdp.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l));
    // Réglages de chaque charge opus, repris à sa première ligne : le travail et la sortie suivent
    // la taille du texte, écrit par l'autre.
    let mut reglages: BTreeMap<&str, Vec<&str>> =
        lignes().filter_map(opus).map(|n| (n, Vec::new())).collect();
    for (n, p) in lignes().filter_map(reglage) {
        if let Some(l) = reglages.get_mut(n) {
            l.push(p);
        }
    }
    for l in lignes() {
        let repris = reglage(l).is_some_and(|(n, _)| reglages.contains_key(n));
        if l.is_empty() || !extension_permise(l) || repris {
            continue;
        }
        match l.strip_prefix("a=").filter(|c| c.starts_with("candidate:")) {
            Some(c) if !candidat_permis(c, direct) => continue,
            Some(c) => {
                out.push_str("a=");
                out.push_str(&sans_adresse_liee(c));
            }
            None => out.push_str(l),
        }
        out.push_str("\r\n");
        if let Some(n) = opus(l) {
            out.push_str("a=fmtp:");
            out.push_str(n);
            out.push(' ');
            let repris = reglages.get_mut(n).map(std::mem::take).unwrap_or_default();
            for p in repris.iter().flat_map(|p| p.split(';')).map(str::trim) {
                let nom = p.split('=').next().unwrap_or(p).trim();
                if !["", "cbr", "usedtx"]
                    .iter()
                    .any(|x| nom.eq_ignore_ascii_case(x))
                {
                    out.push_str(p);
                    out.push(';');
                }
            }
            out.push_str("cbr=1;usedtx=0\r\n");
        }
    }
    out
}

/// En-têtes ajoutés aux paquets, hors du chiffrement SRTP : le tri des pistes et la mesure du
/// débit, jamais le volume de la voix (RFC 6464), que le relais lirait.
fn extension_permise(l: &str) -> bool {
    const PERMISES: [&str; 3] = [
        "urn:ietf:params:rtp-hdrext:sdes:mid",
        "http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time",
        "http://www.ietf.org/id/draft-holmer-rmcat-transport-wide-cc-extensions-01",
    ];
    l.strip_prefix("a=extmap:")
        .is_none_or(|x| x.split(' ').nth(1).is_some_and(|u| PERMISES.contains(&u)))
}

const CLE: &str = "cle:";

/// Offre ou réponse précédée de la clé de ses trames.
fn avec_cle(cle: &Cle, sdp: &str) -> String {
    let mut out = String::with_capacity(CLE.len() + 66 + sdp.len());
    out.push_str(CLE);
    for b in cle.iter() {
        for q in [b >> 4, b & 15] {
            out.push(char::from_digit(q.into(), 16).unwrap_or('0'));
        }
    }
    out + "\r\n" + sdp
}

fn lire_cle(x: &str) -> Option<(Cle, &str)> {
    let (h, sdp) = x.strip_prefix(CLE)?.split_once("\r\n")?;
    let h = h.as_bytes();
    let q = |b: u8| char::from(b).to_digit(16);
    let mut cle = Cle::default();
    if h.len() != 64 {
        return None;
    }
    for (o, p) in cle.iter_mut().zip(h.chunks(2)) {
        *o = (q(p[0])? << 4 | q(p[1])?) as u8;
    }
    Some((cle, sdp))
}

/// Offre ou réponse acceptable : un son et une image, rien d'autre, chiffrés par DTLS avec une
/// seule empreinte SHA-256, et aucune clé en clair.
pub fn description_saine(sdp: &str) -> bool {
    let lignes = |debut| sdp.lines().filter_map(move |l| l.strip_prefix(debut));
    let un = |sorte: &str| {
        let mut m = lignes("m=").filter_map(|m| m.strip_prefix(sorte)?.split_once(' '));
        m.next()
            .is_some_and(|(_, m)| m.starts_with("UDP/TLS/RTP/SAVPF "))
            && m.next().is_none()
    };
    let mut empreintes = lignes("a=fingerprint:");
    let premiere = empreintes.next();
    lignes("m=").count() == 2
        && un("audio ")
        && un("video ")
        && premiere.is_some_and(|e| empreinte_sha256(e) && empreintes.all(|x| x == e))
        && lignes("a=crypto").next().is_none()
}

/// « sha-256 » puis 32 octets en hexadécimal séparés par « : ».
fn empreinte_sha256(e: &str) -> bool {
    e.strip_prefix("sha-256 ").is_some_and(|h| {
        let octet = |o: &str| o.len() == 2 && o.bytes().all(|b| b.is_ascii_hexdigit());
        h.split(':').count() == 32 && h.split(':').all(octet)
    })
}

/// Ce que le moteur accepte dans un signal : ASCII imprimable et fins de ligne.
fn ascii(x: &str) -> bool {
    !x.is_empty()
        && x.bytes()
            .all(|b| (0x20..=0x7e).contains(&b) || b == b'\r' || b == b'\n')
}

/// Candidat reçu dans un signal `glace` : `{"c": candidat, "m": mid ou null, "l": ligne ou null}`.
fn lire_glace(x: &str, direct: bool) -> Option<Candidat> {
    let v: Value = serde_json::from_str(x).ok()?;
    let o = v.as_object()?;
    let c = o
        .get("c")?
        .as_str()
        .filter(|c| candidat_permis(c, direct))?;
    let mid = match o.get("m")? {
        Value::Null => None,
        m => Some(m.as_str()?.to_owned()),
    };
    let ligne = match o.get("l")? {
        Value::Null => None,
        l => Some(
            l.as_f64()
                .filter(|l| l.fract() == 0.0 && (0.0..16.0).contains(l))? as u8,
        ),
    };
    Some(Candidat {
        candidat: sans_adresse_liee(c),
        mid,
        ligne,
    })
}

// ------------------------------------------------------------ un appel

struct Present {
    vu: u64,
    video: bool,
    muet: bool,
    masque: bool,
    enr: Enregistrement,
    /// Reprises rapides d'une connexion ratée.
    reprises: u8,
}

enum Etape {
    Relais,
    Media(Relais),
}

struct Entree {
    essai: u64,
    video: bool,
    /// Appel lancé par nous : l'autre sonne une fois l'appel ouvert, sauf s'il y est déjà.
    sonner: bool,
    etape: Etape,
    /// Sonnerie décrochée : reprise, avec la même fin, si le relais manque.
    sonnerie: Option<(bool, u64)>,
    /// Abandonnée à cette heure.
    fin: u64,
}

struct Connexion {
    n: u64,
    offre: bool,
    /// Description de l'autre posée.
    distante: bool,
    lien: Lien,
    debut: u64,
    /// Notre clé, dite avec notre description.
    cle: Cle,
    /// Candidats reçus, posés ou en attente.
    recus: usize,
    /// Candidats reçus avant la description de l'autre.
    attente: Vec<Candidat>,
}

/// Ce dont un appel a besoin pour agir.
struct Sortie<'a> {
    t: u64,
    numero: &'a mut u64,
    out: &'a mut Vec<Action>,
}

impl Sortie<'_> {
    fn numero(&mut self) -> u64 {
        *self.numero += 1;
        *self.numero
    }
}

struct Appel {
    qui: Qui,
    /// Notre place ; l'autre a `1 - moi`.
    moi: u8,
    id: Option<IdMessage>,
    /// L'autre nous a déjà fait changer d'identifiant une fois.
    bascule: bool,
    dans: bool,
    entree: Option<Entree>,
    /// Entrée dont l'app tient le micro.
    media: Option<u64>,
    autre: Option<Present>,
    paire: Option<Connexion>,
    /// L'autre a répondu depuis notre entrée : fini, l'appel n'est pas manqué.
    ensemble: bool,
    /// Offre et réponse en cours de réception : nombre de morceaux, morceaux reçus.
    morceaux: [Option<(u8, Vec<String>)>; 2],
    /// Candidats arrivés avant l'offre.
    tot: Vec<Candidat>,
    relais: Option<Relais>,
    masquer: bool,
    micro: bool,
    camera: bool,
    enr: Enregistrement,
    /// Dernier numéro de demande donné.
    demandes: u8,
    /// L'autre a refusé.
    refus: bool,
    /// Une copie est en cours ici.
    copie: bool,
    erreur: Option<Fin>,
    issue: Option<Issue>,
    fin_proche: bool,
    debut: Option<u64>,
    /// On nous appelle : appel vidéo, fin de la sonnerie.
    sonnerie: Option<(bool, u64)>,
    /// Appel d'un contact caché qui sonne sans rien montrer : appel vidéo, fin de la sonnerie.
    tu: Option<(IdMessage, bool, u64)>,
    /// Dernier appel qui a sonné ici : il ne ressonne pas.
    sonnee: Option<IdMessage>,
    /// Dernier appel fini pour nous : ce que l'autre en dit encore est ignoré.
    fini: Option<(IdMessage, Reponse)>,
    /// La fin de cet appel lui a été redite à cette heure.
    redite: Option<u64>,
    /// Son à jouer une fois.
    bref: Option<Son>,
    /// Ça sonne chez l'autre, jusqu'à cette heure.
    appele: Option<u64>,
    fin_seul: Option<u64>,
    /// Avec l'autre, sans lien direct depuis cette heure.
    delie: Option<u64>,
    proche_a: Option<u64>,
    duree_a: Option<u64>,
    reprise: Option<u64>,
    tic: Option<u64>,
    presence: u64,
    file: VecDeque<(Message, u64)>,
    /// Message parti, pas encore répondu ; à remettre en tête s'il n'est pas parti.
    en_vol: Option<(u64, Option<(Message, u64)>)>,
    jetons: u64,
    jetons_a: u64,
    reessai: Option<u64>,
    change: bool,
}

impl Appel {
    fn nouveau(nous: &Ik, qui: Qui, t: u64) -> Self {
        Self {
            qui,
            moi: u8::from(*nous >= qui.ik),
            id: None,
            bascule: false,
            dans: false,
            entree: None,
            media: None,
            autre: None,
            paire: None,
            ensemble: false,
            morceaux: [None, None],
            tot: Vec::new(),
            relais: None,
            masquer: false,
            micro: true,
            camera: false,
            enr: Enregistrement::default(),
            demandes: 0,
            refus: false,
            copie: false,
            erreur: None,
            issue: None,
            fin_proche: false,
            debut: None,
            sonnerie: None,
            tu: None,
            sonnee: None,
            fini: None,
            redite: None,
            bref: None,
            appele: None,
            fin_seul: None,
            delie: None,
            proche_a: None,
            duree_a: None,
            reprise: None,
            tic: None,
            presence: 0,
            file: VecDeque::new(),
            en_vol: None,
            jetons: RAFALE * JETON,
            jetons_a: t,
            reessai: None,
            change: false,
        }
    }

    fn occupe(&self) -> bool {
        self.dans || self.entree.is_some()
    }

    /// Plus rien à montrer, à attendre ni à envoyer.
    fn inerte(&self) -> bool {
        let vide = self.id.is_none()
            && self.autre.is_none()
            && self.sonnerie.is_none()
            && self.tu.is_none();
        let dit = self.file.is_empty() && self.en_vol.is_none();
        vide && dit && !self.occupe() && self.erreur.is_none() && self.issue.is_none()
    }

    /// Connexion directe : ni l'autre ni nous ne masquons notre adresse IP.
    fn direct(&self) -> bool {
        !self.masquer && !self.autre.as_ref().is_some_and(|a| a.masque)
    }

    fn echeance(&self) -> Option<u64> {
        let l = [
            self.sonnerie.map(|s| s.1),
            self.tu.map(|x| x.2),
            self.entree.as_ref().map(|e| e.fin),
            self.appele,
            self.fin_seul,
            self.absent_a(),
            self.proche_a,
            self.duree_a,
            self.reprise,
            self.tic,
            self.reessai,
        ];
        l.into_iter().flatten().min()
    }

    /// Le lien direct tient : l'autre est là, même si la connexion des boîtes se tait.
    fn lie(&self) -> bool {
        (self.paire.as_ref()).is_some_and(|p| p.lien == Lien::Lie)
    }

    /// Heure à laquelle l'autre, s'il reste muet et sans lien direct, est tenu pour disparu.
    fn absent_a(&self) -> Option<u64> {
        let vu = self.autre.as_ref().filter(|_| self.dans)?.vu;
        Some(self.delie?.max(vu) + ABSENT_MS)
    }

    // ---------------------------------------------------------- file d'envoi

    /// Le message en vol qui ne partirait pas n'est plus à renvoyer.
    fn perimer(&mut self, lequel: impl Fn(&Message) -> bool) {
        if let Some((_, m)) = &mut self.en_vol
            && m.as_ref().is_some_and(|(m, _)| lequel(m))
        {
            *m = None;
        }
    }

    fn mettre(&mut self, s: &mut Sortie, m: Message) {
        self.file.push_back((m, s.t));
        self.pousser(s);
    }

    /// Message à redire : un seul de sa sorte en file, le plus récent.
    fn redire(&mut self, s: &mut Sortie, m: Message) {
        let sorte = std::mem::discriminant(&m);
        let pareil = |m: &Message| std::mem::discriminant(m) == sorte;
        self.perimer(pareil);
        self.file.retain(|f| !pareil(&f.0));
        self.mettre(s, m);
    }

    fn pousser(&mut self, s: &mut Sortie) {
        if self.en_vol.is_some() || self.reessai.is_some() {
            return;
        }
        let gagne = (s.t - self.jetons_a).saturating_mul(3);
        self.jetons = (RAFALE * JETON).min(self.jetons.saturating_add(gagne));
        self.jetons_a = s.t;
        while self.file.front().is_some_and(|f| s.t - f.1 > ABANDON_MS) {
            self.file.pop_front();
        }
        let Some((m, depuis)) = self.file.pop_front() else {
            return;
        };
        if self.jetons < JETON {
            self.file.push_front((m, depuis));
            self.reessai = Some(s.t + REESSAI_MS);
            return;
        }
        self.jetons -= JETON;
        let n = s.numero();
        self.en_vol = Some((n, Some((m.clone(), depuis))));
        s.out.push(Action::Signaler {
            n,
            qui: self.qui,
            message: Box::new(m),
        });
    }

    fn signale(&mut self, s: &mut Sortie, ok: bool) {
        let Some((_, m)) = self.en_vol.take() else {
            return;
        };
        match m.filter(|_| !ok) {
            Some(m) => {
                self.file.push_front(m);
                self.jetons += JETON;
                self.reessai = Some(s.t + REESSAI_MS);
            }
            None => self.pousser(s),
        }
    }

    /// Présence dite : une seule en file, la plus récente, en tête (après la fin de l'appel
    /// précédent si elle attend encore).
    fn annoncer(&mut self, s: &mut Sortie, force: bool) {
        let Some(appel) = self.id.filter(|_| self.dans) else {
            return;
        };
        if !force && s.t - self.presence < 1000 {
            return;
        }
        self.presence = s.t;
        let present = |m: &Message| matches!(m, Message::AppelPresent { .. });
        self.perimer(present);
        let m = Message::AppelPresent {
            appel,
            video: self.camera,
            muet: !self.micro,
            masque: self.masquer,
            enr: self.enr,
        };
        let reste = std::mem::take(&mut self.file).into_iter();
        let (fins, reste): (Vec<_>, Vec<_>) = reste
            .filter(|f| !present(&f.0))
            .partition(|f| matches!(f.0, Message::AppelFin { .. }));
        self.file = fins.into_iter().chain([(m, s.t)]).chain(reste).collect();
        self.pousser(s);
    }

    // ---------------------------------------------------------- connexion

    fn fermer_paire(&mut self, s: &mut Sortie) {
        let signal = |m: &Message| matches!(m, Message::AppelSignal { .. });
        self.tot.clear();
        self.perimer(signal);
        self.file.retain(|f| !signal(&f.0));
        let Some(p) = self.paire.take() else {
            return;
        };
        self.morceaux = [None, None];
        s.out.push(Action::Paire {
            qui: self.qui,
            paire: p.n,
            quoi: Paire::Fermer,
        });
    }

    fn agir(&mut self, s: &mut Sortie, quoi: Paire) {
        if let Some(p) = &self.paire {
            let (qui, paire) = (self.qui, p.n);
            s.out.push(Action::Paire { qui, paire, quoi });
        }
    }

    fn ouvrir_paire(&mut self, s: &mut Sortie, offre: bool) {
        let (Some(relais), Some(essai)) = (self.relais.clone(), self.media) else {
            return;
        };
        self.fermer_paire(s);
        let mut cle = Cle::default();
        if getrandom::fill(&mut *cle).is_err() {
            return;
        }
        self.paire = Some(Connexion {
            n: s.numero(),
            offre,
            distante: false,
            lien: Lien::Connexion,
            debut: s.t,
            cle: cle.clone(),
            recus: 0,
            attente: Vec::new(),
        });
        let direct = self.direct();
        self.agir(
            s,
            Paire::Ouvrir {
                essai,
                relais,
                direct,
                offre,
                cle,
            },
        );
    }

    /// Description de l'autre posée, puis les candidats qui l'attendaient.
    fn poser(&mut self, s: &mut Sortie, sorte: Description, cle: Cle, sdp: String) {
        self.agir(s, Paire::Distante { sorte, sdp, cle });
        let Some(p) = &mut self.paire else {
            return;
        };
        p.distante = true;
        for c in std::mem::take(&mut p.attente) {
            self.agir(s, Paire::Candidat(c));
        }
    }

    /// Offre ou réponse à nous, filtrée, en morceaux.
    fn decrire(&mut self, s: &mut Sortie, sorte: Description, brut: &str) {
        let Some(p) = &self.paire else {
            return;
        };
        let sdp = Zeroizing::new(avec_cle(&p.cle, &filtrer_sdp(brut, self.direct())));
        let n = sdp.len().div_ceil(MORCEAU);
        let Some(appel) = self
            .id
            .filter(|_| ascii(brut) && n <= SIGNAL_MORCEAUX.into())
        else {
            return self.fermer_paire(s);
        };
        for (i, x) in sdp.as_bytes().chunks(MORCEAU).enumerate() {
            let m = Message::AppelSignal {
                appel,
                pour: 1 - self.moi,
                sorte: match sorte {
                    Description::Offre => SorteSignal::Offre,
                    Description::Reponse => SorteSignal::Reponse,
                },
                i: i as u8,
                n: n as u8,
                x: String::from_utf8_lossy(x).into_owned(),
            };
            self.mettre(s, m);
        }
    }

    /// Candidat à nous : jamais une adresse directe si l'un des deux masque la sienne.
    fn candidat(&mut self, s: &mut Sortie, c: Candidat) {
        let Some(appel) = self
            .id
            .filter(|_| candidat_permis(&c.candidat, self.direct()))
        else {
            return;
        };
        let x = json!({ "c": sans_adresse_liee(&c.candidat), "m": c.mid, "l": c.ligne });
        let x = x.to_string();
        if ascii(&x) && x.len() <= SIGNAL_MAX {
            let m = Message::AppelSignal {
                appel,
                pour: 1 - self.moi,
                sorte: SorteSignal::Glace,
                i: 0,
                n: 1,
                x,
            };
            self.mettre(s, m);
        }
    }

    fn lien(&mut self, s: &mut Sortie, etat: EtatLien) {
        let Some(p) = &mut self.paire else {
            return;
        };
        match etat {
            EtatLien::Lie => {
                p.lien = Lien::Lie;
                self.delie = None;
                if let Some(a) = &mut self.autre {
                    a.reprises = 0;
                }
            }
            EtatLien::Coupe => p.lien = Lien::Coupe,
            EtatLien::Echec | EtatLien::Ferme => {
                self.fermer_paire(s);
                let nous = self.dans && self.moi == 0 && etat == EtatLien::Echec;
                if let Some(a) = self
                    .autre
                    .as_mut()
                    .filter(|a| nous && a.reprises < REPRISES)
                {
                    a.reprises += 1;
                    self.reprise = Some(s.t + REPRISE_MS);
                }
            }
        }
        // Peut-être raccroché, sa fin pas encore lue : notre présence la lui fait redire.
        if etat != EtatLien::Lie {
            self.delie.get_or_insert(s.t);
            self.annoncer(s, false);
        }
        self.change = true;
    }

    // ---------------------------------------------------------- entrée et sortie

    fn arreter_sonnerie(&mut self) {
        self.change |= self.sonnerie.take().is_some();
    }

    fn maj_seul(&mut self, t: u64) {
        if !self.dans || self.autre.is_some() {
            self.fin_seul = None;
        } else {
            self.fin_seul.get_or_insert(t + SEUL_MS);
        }
    }

    fn veiller(&mut self, t: u64) {
        if self.id.is_some() {
            self.tic.get_or_insert(t + TIC_MS);
        }
    }

    /// Plus personne et nous dehors : l'appel n'existe plus, ni l'entrée qui le rejoignait.
    fn fin_si_vide(&mut self) {
        if self.autre.is_none() && !self.dans {
            self.id = None;
            self.bascule = false;
            self.change |= self.entree.take_if(|e| !e.sonner).is_some();
        }
    }

    /// Fini pour nous sans y être entrés : oublié aussitôt.
    fn finir(&mut self, reponse: Reponse) {
        self.arreter_sonnerie();
        self.fini = self.id.map(|id| (id, reponse)).or(self.fini);
        self.change |= self.autre.take().is_some();
        self.fin_si_vide();
    }

    fn repondre(&mut self, s: &mut Sortie, appel: IdMessage, reponse: Reponse) {
        let gratuit = false;
        let m = match reponse {
            Reponse::Fin => Message::AppelFin { appel, gratuit },
            r => Message::AppelRefus {
                appel,
                attente: r == Reponse::Occupe,
            },
        };
        self.redire(s, m);
    }

    /// Message d'un appel fini pour nous ; l'autre s'y dit présent : il n'a pas reçu notre réponse,
    /// redite toutes les [`TIC_MS`] au plus.
    fn deja_fini(&mut self, s: &mut Sortie, m: &Message) -> bool {
        let (appel, present) = match m {
            Message::AppelPresent { appel, .. } => (appel, true),
            Message::AppelSonne { appel, .. } => (appel, false),
            _ => return false,
        };
        let Some((_, reponse)) = self.fini.filter(|f| f.0 == *appel) else {
            return false;
        };
        if present && self.redite.is_none_or(|t| s.t >= t + TIC_MS) {
            self.redite = Some(s.t);
            self.repondre(s, *appel, reponse);
        }
        true
    }

    /// Lance l'appel ou rejoint celui de l'autre : relais d'abord, micro ensuite.
    fn rejoindre(&mut self, s: &mut Sortie, video: bool, sonner: bool, masquer: bool) {
        if self.occupe() {
            return;
        }
        (self.erreur, self.issue) = (None, None);
        let sonnerie = self.sonnerie;
        self.tu = None;
        self.arreter_sonnerie();
        self.micro = true;
        self.masquer = masquer;
        let essai = s.numero();
        self.entree = Some(Entree {
            essai,
            video,
            sonner,
            etape: Etape::Relais,
            sonnerie,
            fin: s.t + ENTREE_MS,
        });
        let qui = self.qui;
        s.out.push(Action::Relais { essai, qui });
        self.change = true;
    }

    fn relais(&mut self, s: &mut Sortie, relais: Option<Relais>) {
        let Some(e) = &mut self.entree else {
            return;
        };
        let (essai, qui, video) = (e.essai, self.qui, e.video);
        match relais {
            Some(r) => {
                e.etape = Etape::Media(r);
                s.out.push(Action::Media { essai, qui, video });
            }
            None => self.sans_relais(s),
        }
    }

    /// Entrée sans relais : l'appel décroché sonne encore, jusqu'à la même heure.
    fn sans_relais(&mut self, s: &mut Sortie) {
        let sonnerie = self.entree.take().and_then(|e| e.sonnerie);
        self.erreur = Some(Fin::Relais);
        self.change = true;
        self.sonnerie = sonnerie.filter(|x| x.1 > s.t && self.autre.is_some());
        if sonnerie.is_some() && self.sonnerie.is_none() {
            self.finir(Reponse::Fin);
        }
    }

    fn media(&mut self, s: &mut Sortie, camera: Option<bool>) {
        let Some(e) = self.entree.take() else {
            return;
        };
        self.change = true;
        let (Etape::Media(relais), Some(camera)) = (e.etape, camera) else {
            self.erreur = Some(Fin::Micro);
            return;
        };
        let Ok(id) = self.id.map_or_else(nouvel_id, Ok) else {
            s.out.push(Action::Lacher { essai: e.essai });
            return;
        };
        // 4 heures : prévenu dix minutes avant, raccroché 5 s avant que le relais coupe.
        if relais.ttl_s >= APPEL_DUREE_S - 60 {
            let fin = s.t + relais.ttl_s * 1000;
            self.proche_a = Some(fin - AVANT_FIN_MS);
            self.duree_a = Some(fin - 5000);
        }
        self.relais = Some(relais);
        self.media = Some(e.essai);
        self.camera = camera && e.video;
        self.dans = true;
        self.ensemble = false;
        self.debut = self.autre.as_ref().map(|_| s.t);
        self.delie = self.debut;
        self.id = Some(id);
        self.annoncer(s, true);
        if self.autre.is_some() && self.moi == 0 {
            self.ouvrir_paire(s, true);
        }
        self.veiller(s.t);
        self.maj_seul(s.t);
        // Même si l'autre semble là : son app a pu mourir. Présent, il ignore la sonnerie.
        if e.sonner {
            self.appele = Some(s.t + SONNERIE_MS);
            self.sonner(s);
        }
    }

    fn sonner(&mut self, s: &mut Sortie) {
        if let Some(appel) = self.id.filter(|_| self.appele.is_some()) {
            let (video, pour) = (self.camera, vec![1 - self.moi]);
            self.redire(s, Message::AppelSonne { appel, video, pour });
        }
    }

    fn refuser(&mut self, s: &mut Sortie) {
        if self.sonnerie.is_none() {
            return;
        }
        if let Some(appel) = self.id {
            self.repondre(s, appel, Reponse::Refus);
        }
        self.finir(Reponse::Refus);
    }

    /// Raccroche : l'autre le lit, sauf s'il l'a fait le premier ; une entrée en cours est annulée.
    fn quitter(&mut self, s: &mut Sortie) {
        // Micro peut-être déjà demandé : sa réponse le fera arrêter.
        if let Some(e) = self.entree.take() {
            self.change = true;
            if let Some(appel) = self.id.filter(|_| e.sonnerie.is_some()) {
                self.repondre(s, appel, Reponse::Refus);
                self.finir(Reponse::Refus);
            }
        }
        if !self.dans {
            return;
        }
        self.copier(s.out, false);
        (self.enr, self.demandes, self.refus) = Default::default();
        (self.proche_a, self.duree_a, self.reprise) = (None, None, None);
        self.fin_proche = false;
        (self.debut, self.delie) = (None, None);
        self.perimer(|_| true);
        self.file.clear();
        self.bref = match self.issue {
            Some(Issue::Occupe) => Some(Son::Occupe),
            Some(Issue::Absent) => Some(Son::Indisponible),
            Some(Issue::Refus) => Some(Son::Fin),
            _ => self.appele.is_none().then_some(Son::Fin),
        };
        let fini = self.id.map(|appel| (appel, Reponse::Fin));
        if let Some((appel, fin)) = fini.filter(|_| self.fini != fini) {
            self.fini = fini;
            self.repondre(s, appel, fin);
        }
        self.dans = false;
        self.autre = None;
        self.fin_si_vide();
        self.maj_seul(s.t);
        self.appele = None;
        self.fermer_paire(s);
        if let Some(essai) = self.media.take() {
            s.out.push(Action::Lacher { essai });
        }
        self.relais = None;
        self.micro = true;
        self.camera = false;
        self.change = true;
    }

    fn sans_reponse(&mut self, s: &mut Sortie, issue: Issue) {
        self.issue = Some(issue);
        if issue == Issue::Absent {
            self.appele = None;
        }
        self.quitter(s);
    }

    // ---------------------------------------------------------- contact caché

    /// Message d'un contact caché, hors d'un appel avec lui ; rendu : son appel manqué, en vidéo ou non.
    fn recu_tu(&mut self, t: u64, m: &Message) -> Option<bool> {
        match *m {
            Message::AppelSonne {
                appel,
                video,
                ref pour,
            } if pour.contains(&self.moi) && self.sonnee != Some(appel) => {
                self.sonnee = Some(appel);
                let (_, video, fin) = self.tu.unwrap_or((appel, video, t + SONNERIE_MS));
                self.tu = Some((appel, video, fin));
                None
            }
            Message::AppelFin { appel, .. } => self.tu.take_if(|x| x.0 == appel).map(|x| x.1),
            _ => None,
        }
    }

    /// Caché pendant que ça sonne : plus rien ne se montre ni ne part.
    fn taire(&mut self) {
        if let (Some((video, fin)), Some(appel)) = (self.sonnerie, self.id) {
            self.tu = Some((appel, video, fin));
            self.arreter_sonnerie();
            self.autre = None;
            self.fin_si_vide();
        }
    }

    /// Montré pendant que ça sonne : jusqu'à la même heure.
    fn montrer(&mut self, t: u64) {
        if let Some((appel, video, fin)) = self.tu.take() {
            self.sonnerie = Some((video, fin));
            self.ensemble = false;
            self.id = Some(appel);
            self.veiller(t);
            self.change = true;
        }
    }

    // ---------------------------------------------------------- messages de l'autre

    fn recu(&mut self, s: &mut Sortie, m: Message) {
        if self.deja_fini(s, &m) {
            return;
        }
        match m {
            Message::AppelPresent {
                appel,
                video,
                muet,
                masque,
                enr,
            } => {
                let la = Present {
                    vu: s.t,
                    video,
                    muet,
                    masque,
                    enr,
                    reprises: 0,
                };
                self.present(s, appel, la);
            }
            Message::AppelSonne { appel, video, pour } => {
                if self.id == Some(appel) {
                    // Il ne nous sait pas encore dans l'appel.
                    self.annoncer(s, false);
                }
                let connu = self.sonnee == Some(appel);
                if !pour.contains(&self.moi) || connu || self.occupe() {
                    return;
                }
                self.sonnee = Some(appel);
                // Un autre appel pendant que ça sonne ne change ni la sonnerie ni sa fin.
                if self.sonnerie.is_none() {
                    self.sonnerie = Some((video, s.t + SONNERIE_MS));
                    self.ensemble = false;
                }
                self.adopter(s, appel);
                self.veiller(s.t);
                self.change = true;
            }
            Message::AppelFin { appel, .. } if self.id == Some(appel) => {
                self.finir(Reponse::Fin);
                if self.appele.is_some() {
                    // Décroché puis raccroché aussitôt, sa présence perdue.
                    self.sans_reponse(s, Issue::Refus);
                } else if self.dans {
                    self.quitter(s);
                }
            }
            Message::AppelRefus { appel, attente }
                if self.id == Some(appel) && self.dans && self.appele.is_some() =>
            {
                self.fini = Some((appel, Reponse::Fin));
                self.sans_reponse(s, if attente { Issue::Occupe } else { Issue::Refus })
            }
            Message::AppelSignal {
                appel,
                pour,
                sorte,
                i,
                n,
                x,
            } if self.id == Some(appel)
                && self.dans
                && pour == self.moi
                && self.autre.is_some() =>
            {
                self.signal(s, sorte, i, n, x)
            }
            _ => {}
        }
    }

    /// Prend l'appel `appel` de l'autre à la place du nôtre ; faux : le nôtre reste.
    /// Tant que nous ne sommes pas avec lui, son dernier appel est le bon. Deux appels lancés en
    /// même temps : le plus petit identifiant l'emporte, une seule fois, et jamais une fois la
    /// connexion établie.
    fn adopter(&mut self, s: &mut Sortie, appel: IdMessage) -> bool {
        let connu = *self.id.get_or_insert(appel);
        if connu == appel {
            return true;
        }
        let la = |a: &Present| s.t - a.vu <= PRESENCE_DOUTE_MS;
        let avec = self.dans && (self.appele.is_some() || self.autre.as_ref().is_some_and(la));
        if avec && (appel > connu || self.bascule || self.lie()) {
            return false;
        }
        self.bascule = avec;
        self.fermer_paire(s);
        self.autre = None;
        self.id = Some(appel);
        self.annoncer(s, true);
        true
    }

    fn present(&mut self, s: &mut Sortie, appel: IdMessage, la: Present) {
        if !self.adopter(s, appel) {
            return;
        }
        let avant = self.autre.take();
        let nouveau = avant.is_none();
        if la.enr.refus {
            self.refus = true;
            (self.enr.demande, self.enr.accord) = (0, 0);
        }
        self.autre = Some(Present {
            reprises: avant.map_or(0, |a| a.reprises),
            ..la
        });
        self.appele = None;
        if self.dans {
            self.ensemble = true;
            self.debut.get_or_insert(s.t);
            // Un nouveau venu ne sait pas encore que nous sommes là ; un ancien en doute peut-être.
            if nouveau || s.t - self.presence >= 2 * TIC_MS {
                self.annoncer(s, false);
            }
            if nouveau {
                self.delie = Some(s.t);
            }
            self.maj_seul(s.t);
            if self.moi == 0 {
                // Jamais établie : l'offre ou la réponse s'est perdue.
                let perdue =
                    |p: &Connexion| p.lien == Lien::Connexion && s.t - p.debut > LIAISON_MS;
                if self.paire.as_ref().is_none_or(perdue) {
                    self.ouvrir_paire(s, true);
                }
            }
        }
        self.veiller(s.t);
        self.change = true;
    }

    fn signal(&mut self, s: &mut Sortie, sorte: SorteSignal, i: u8, n: u8, x: String) {
        self.appele = None;
        self.ensemble = true;
        let rang = match sorte {
            SorteSignal::Glace => {
                let Some(c) = lire_glace(&x, self.direct()) else {
                    return;
                };
                let attente = match &mut self.paire {
                    Some(p) if p.recus >= CANDIDATS => return,
                    Some(p) => {
                        p.recus += 1;
                        if p.distante {
                            return self.agir(s, Paire::Candidat(c));
                        }
                        &mut p.attente
                    }
                    None => &mut self.tot,
                };
                if attente.len() < CANDIDATS {
                    attente.push(c);
                }
                return;
            }
            SorteSignal::Offre => 0,
            SorteSignal::Reponse => 1,
        };
        if i == 0 {
            self.morceaux[rang] = Some((n, Vec::new()));
        }
        let suite = |a: &&mut (u8, Vec<String>)| a.0 == n && a.1.len() == usize::from(i);
        let Some(a) = self.morceaux[rang].as_mut().filter(suite) else {
            self.morceaux[rang] = None;
            return;
        };
        a.1.push(x);
        if a.1.len() < usize::from(n) {
            return;
        }
        let entier = self.morceaux[rang].take().map(|a| a.1.concat());
        let entier = Zeroizing::new(entier.unwrap_or_default());
        // Offres en rafale : une connexion établie ou trop récente n'est pas refaite. Seule la
        // place 0 propose : son offre n'est lue que par la place 1. Une connexion ouverte sur
        // l'offre de l'autre a déjà sa description. Jugé avant de lire le texte.
        let tenue = |p: &Connexion| p.lien == Lien::Lie || s.t - p.debut < OFFRE_INTERVALLE_MS;
        let attendue = match rang {
            0 => self.moi != 0 && !self.paire.as_ref().is_some_and(tenue),
            _ => self.paire.as_ref().is_some_and(|p| !p.distante),
        };
        if !attendue {
            return;
        }
        let Some((cle, sdp)) = lire_cle(&entier) else {
            return;
        };
        // La même clé dans les deux sens répéterait un compteur.
        if *cle == [0; 32] || self.paire.as_ref().is_some_and(|p| p.cle == cle) {
            return;
        }
        let sdp = filtrer_sdp(sdp, self.direct());
        if !description_saine(&sdp) {
            return;
        }
        if rang == 1 {
            return self.poser(s, Description::Reponse, cle, sdp);
        }
        let tot = std::mem::take(&mut self.tot);
        self.ouvrir_paire(s, false);
        if let Some(p) = &mut self.paire {
            p.attente = tot;
        }
        self.poser(s, Description::Offre, cle, sdp);
    }

    // ---------------------------------------------------------- minuteurs

    fn heure(&mut self, s: &mut Sortie) {
        let t = s.t;
        let echu = |a: &mut Option<u64>| a.take_if(|a| *a <= t).is_some();
        if self.sonnerie.is_some_and(|x| x.1 <= t) {
            self.finir(Reponse::Fin);
        }
        if self.entree.as_ref().is_some_and(|e| e.fin <= t) {
            self.entree = None;
            self.erreur = Some(Fin::Micro);
            self.change = true;
        }
        if echu(&mut self.appele) {
            self.sans_reponse(s, Issue::Absent);
        }
        if echu(&mut self.fin_seul) {
            self.quitter(s);
            self.erreur = Some(Fin::Seul);
        }
        if self.absent_a().is_some_and(|a| a <= t) {
            self.quitter(s);
            self.erreur = Some(Fin::Seul);
        }
        if echu(&mut self.proche_a) {
            self.fin_proche = true;
            self.change = true;
        }
        if echu(&mut self.duree_a) {
            self.quitter(s);
            self.erreur = Some(Fin::Duree);
        }
        if echu(&mut self.reprise) && self.dans && self.autre.is_some() && self.paire.is_none() {
            self.ouvrir_paire(s, true);
        }
        if echu(&mut self.tic) {
            self.tour(s);
        }
        if echu(&mut self.reessai) {
            self.pousser(s);
        }
    }

    /// Toutes les 5 s tant qu'un appel est connu : présence redite (avec la sonnerie si ça sonne
    /// chez l'autre), autre muet retiré.
    fn tour(&mut self, s: &mut Sortie) {
        let silence = self.autre.as_ref().filter(|_| !self.lie());
        let silence = silence.map(|a| s.t - self.delie.map_or(a.vu, |d| d.max(a.vu)));
        if silence.is_some_and(|d| d > PRESENCE_PERDUE_MS) {
            self.autre = None;
            self.fermer_paire(s);
            self.maj_seul(s.t);
        }
        // Connexion perdue à l'écran dès le doute.
        self.change |= silence.is_some_and(|d| d > PRESENCE_DOUTE_MS);
        if self.appele.is_some() || self.delie.is_some() || s.t - self.presence >= PRESENCE_MS {
            self.annoncer(s, true);
        }
        self.sonner(s);
        if self.entree.is_none() && self.sonnerie.is_none() {
            self.fin_si_vide();
        }
        self.veiller(s.t);
    }

    fn permis(&self) -> bool {
        let ouvre = |e: &Entree| matches!(e.etape, Etape::Media(_));
        self.dans || self.entree.as_ref().is_some_and(ouvre)
    }

    /// Notre demande, ou notre réponse à celle de l'autre.
    fn enregistrer(&mut self, s: &mut Sortie, demande: bool, oui: bool) {
        let Some(la) = self.autre.as_ref().map(|a| a.enr).filter(|_| self.dans) else {
            return;
        };
        if self.enr.refus || self.refus {
            return;
        }
        match (demande, oui) {
            (true, true) if self.enr.demande == 0 && self.demandes < u8::MAX => {
                self.demandes += 1;
                self.enr.demande = self.demandes;
            }
            (true, false) => self.enr.demande = 0,
            (false, true) => self.enr.accord = la.demande,
            (false, false) if la.demande > 0 => {
                self.enr = Enregistrement {
                    refus: true,
                    ..Default::default()
                }
            }
            _ => return,
        }
        self.annoncer(s, true);
        self.change = true;
    }

    fn enregistre(&self) -> Option<Enregistre> {
        let (moi, lui) = (self.enr, self.autre.as_ref().map(|a| a.enr));
        let lui = lui.unwrap_or_default();
        match () {
            _ if moi.refus => Some(Enregistre::RefusMoi),
            _ if self.refus => Some(Enregistre::RefusAutre),
            _ if moi.demande > 0 && lui.accord == moi.demande => Some(Enregistre::Moi),
            _ if lui.demande > 0 && moi.accord == lui.demande => Some(Enregistre::Autre),
            _ if lui.demande > 0 => Some(Enregistre::Demande),
            _ if moi.demande > 0 => Some(Enregistre::Attend),
            _ => None,
        }
    }

    /// Commence ou finit la copie ; `oui` faux : l'appel se termine.
    fn copier(&mut self, out: &mut Vec<Action>, oui: bool) {
        let oui = oui && self.enregistre() == Some(Enregistre::Moi);
        let (Some(essai), true) = (self.media, oui != self.copie) else {
            return;
        };
        self.copie = oui;
        let quoi = match oui {
            true => Copie::Commencer,
            false if self.refus || self.enr.refus => Copie::Jeter,
            false => Copie::Garder,
        };
        out.push(Action::Copier { essai, quoi });
    }

    fn vue(&self, t: u64) -> Vue {
        let lien = |a: &Present| match &self.paire {
            _ if t - a.vu > PRESENCE_DOUTE_MS && !self.lie() => Lien::Coupe,
            Some(p) => p.lien,
            None => Lien::Connexion,
        };
        Vue {
            etat: match () {
                _ if self.entree.is_some() => Etat::Entree,
                _ if self.dans => Etat::Dans,
                _ if self.autre.is_some() => Etat::SansNous,
                _ => Etat::Aucun,
            },
            sonnerie: self.sonnerie.map(|s| s.0),
            autre: self.autre.as_ref().map(|a| Autre {
                video: a.video,
                muet: a.muet,
                masque: a.masque,
                lien: lien(a),
            }),
            appele: self.appele.is_some(),
            issue: self.issue,
            erreur: self.erreur,
            debut: self.debut,
            fin_seul: self.fin_seul,
            fin_proche: self.fin_proche,
            micro: self.micro,
            camera: self.camera,
            enregistre: self.enregistre(),
        }
    }
}

// ------------------------------------------------------------ les appels du compte

pub struct Appels {
    /// Clé de chaque identité ouverte.
    nous: BTreeMap<Option<IdIdentite>, Ik>,
    appels: BTreeMap<Qui, Appel>,
    /// Contact dont l'appel sonne ici, tant que nous n'avons ni décroché ni refusé.
    sonne: Option<(Qui, bool)>,
    /// Son en boucle.
    son: Option<Son>,
    /// Échéance du bail donné.
    bail: Option<u64>,
    reveil: Option<u64>,
    /// Contacts cachés ([`Evenement::Taire`]).
    caches: BTreeSet<Qui>,
    numero: u64,
    ferme: bool,
}

impl Appels {
    /// `nous` : clé de la première identité.
    pub fn ouvrir(nous: Ik) -> Self {
        Self {
            nous: BTreeMap::from([(None, nous)]),
            appels: BTreeMap::new(),
            sonne: None,
            son: None,
            bail: None,
            reveil: None,
            caches: BTreeSet::new(),
            numero: 0,
            ferme: false,
        }
    }

    /// Identité ajoutée ouverte, de clé `nous` ; faux : elle l'était déjà.
    pub fn ajouter(&mut self, id: IdIdentite, nous: Ik) -> bool {
        self.nous.insert(Some(id), nous).is_none()
    }

    /// Identité ajoutée fermée ; ses appels sont oubliés à part ([`Evenement::Oublier`]).
    pub fn retirer(&mut self, id: IdIdentite) {
        self.nous.remove(&Some(id));
    }

    /// Contacts dont un appel est connu, ou l'a été.
    pub fn avec(&self) -> impl Iterator<Item = &Qui> {
        self.appels.keys()
    }

    /// Appel avec `qui` à l'heure `t` (horloge monotone), s'il y en a eu un.
    pub fn de(&self, qui: &Qui, t: u64) -> Option<Vue> {
        let a = self.appels.get(qui).filter(|a| !a.inerte())?;
        Some(a.vue(t))
    }

    /// L'appel qui a droit au micro et à la caméra : nous y sommes, ou le micro s'ouvre pour y entrer.
    fn tenu(&self) -> Option<&Appel> {
        self.appels.values().find(|a| a.permis())
    }

    /// Avec qui, si un appel a droit au micro.
    pub fn en_cours(&self) -> Option<Qui> {
        self.tenu().map(|a| a.qui)
    }

    /// Ce que le téléphone peut faire au plus en ce moment.
    pub fn permis(&self) -> Constat {
        let a = self.tenu();
        Constat {
            micro: match a {
                Some(a) if a.micro => Micro::Ouvert,
                Some(_) => Micro::Muet,
                None => Micro::Ferme,
            },
            camera: a.is_some_and(|a| a.entree.as_ref().map_or(a.camera, |e| e.video)),
            son: self.son,
        }
    }

    pub fn traiter(&mut self, cx: &Cx, e: Evenement) -> Vec<Action> {
        let mut out = Vec::new();
        if self.ferme {
            match e {
                Evenement::Appeler { demande, .. } => out.push(Action::Appele {
                    demande,
                    resultat: Err(Erreur::Ferme),
                }),
                Evenement::Media { essai, camera } if camera.is_some() => {
                    out.push(Action::Lacher { essai })
                }
                _ => {}
            }
            return out;
        }
        let t = cx.t;
        let mut s = Sortie {
            t,
            numero: &mut self.numero,
            out: &mut out,
        };
        // Son d'un appel oublié pendant qu'il durait.
        let mut bref = None;
        // Un autre appel que celui de `qui` est en cours ou sonne.
        let pris = |qui: &Qui| {
            self.sonne.is_some_and(|x| x.0 != *qui)
                || self.appels.iter().any(|(k, a)| k != qui && a.occupe())
        };
        match e {
            Evenement::Appeler {
                demande,
                qui,
                video,
                direct,
            } => {
                let nous = self.nous.get(&qui.identite);
                let en_cours = self.appels.iter().any(|(k, a)| *k != qui && a.occupe());
                let resultat = match nous {
                    None => Err(Erreur::Ferme),
                    Some(_) if en_cours => Err(Erreur::EnCours),
                    Some(_) => Ok(()),
                };
                s.out.push(Action::Appele { demande, resultat });
                if let (Some(nous), Ok(())) = (nous, resultat) {
                    // Appeler quelqu'un refuse l'appel d'un autre qui sonnait.
                    if let Some((q, _)) = self.sonne.take_if(|x| x.0 != qui)
                        && let Some(a) = self.appels.get_mut(&q)
                    {
                        a.refuser(&mut s);
                    }
                    let a = self
                        .appels
                        .entry(qui)
                        .or_insert_with(|| Appel::nouveau(nous, qui, t));
                    a.rejoindre(&mut s, video, true, qui.masque(direct));
                }
            }
            Evenement::Decrocher { qui, video, direct } => {
                if let Some(a) = self.appels.get_mut(&qui)
                    && let Some((propose, _)) = a.sonnerie
                {
                    a.rejoindre(&mut s, video && propose, false, qui.masque(direct));
                }
            }
            Evenement::Refuser { qui } => {
                self.sonne.take_if(|x| x.0 == qui);
                if let Some(a) = self.appels.get_mut(&qui) {
                    a.refuser(&mut s);
                }
            }
            Evenement::Raccrocher { qui } => {
                if let Some(a) = self.appels.get_mut(&qui) {
                    self.sonne.take_if(|x| x.0 == qui && a.occupe());
                    a.quitter(&mut s);
                }
            }
            Evenement::Micro { qui, actif } => {
                if let Some(a) = self.appels.get_mut(&qui).filter(|a| a.occupe()) {
                    a.micro = actif;
                    a.annoncer(&mut s, true);
                    a.change = true;
                }
            }
            Evenement::Camera { qui, active } => {
                if let Some(a) = self.appels.get_mut(&qui).filter(|a| a.occupe()) {
                    match &mut a.entree {
                        Some(e) => e.video = active,
                        None => a.camera = active,
                    }
                    a.annoncer(&mut s, true);
                    a.change = true;
                }
            }
            Evenement::Enregistrer { qui, oui } => {
                if let Some(a) = self.appels.get_mut(&qui) {
                    a.enregistrer(&mut s, true, oui);
                }
            }
            Evenement::Accorder { qui, oui } => {
                if let Some(a) = self.appels.get_mut(&qui) {
                    a.enregistrer(&mut s, false, oui);
                }
            }
            Evenement::Recu { qui, message } => {
                let Some(nous) = self.nous.get(&qui.identite) else {
                    return out;
                };
                let pris = pris(&qui);
                let a = self
                    .appels
                    .entry(qui)
                    .or_insert_with(|| Appel::nouveau(nous, qui, t));
                match *message {
                    m if self.caches.contains(&qui) && !a.occupe() => {
                        let manque = a.recu_tu(t, &m);
                        s.out
                            .extend(manque.map(|video| Action::Manque { qui, video }));
                    }
                    m if !pris => a.recu(&mut s, m),
                    m if a.deja_fini(&mut s, &m) => {}
                    // Occupé : l'autre le lit, et nous avons un appel manqué.
                    Message::AppelSonne { appel, video, pour }
                        if pour.contains(&a.moi) && a.sonnee != Some(appel) =>
                    {
                        a.sonnee = Some(appel);
                        a.fini = Some((appel, Reponse::Occupe));
                        a.repondre(&mut s, appel, Reponse::Occupe);
                        s.out.push(Action::Manque { qui, video });
                    }
                    _ => {}
                }
            }
            Evenement::Tardif { qui, message } => {
                let Some(nous) = self.nous.get(&qui.identite) else {
                    return out;
                };
                let a = self
                    .appels
                    .entry(qui)
                    .or_insert_with(|| Appel::nouveau(nous, qui, t));
                if let Message::AppelSonne { appel, video, pour } = *message
                    && pour.contains(&a.moi)
                    && a.sonnee != Some(appel)
                    && !a.occupe()
                {
                    a.sonnee = Some(appel);
                    s.out.push(Action::Manque { qui, video });
                }
            }
            Evenement::Taire { identite, caches } => {
                let caches = caches.into_iter().map(|ik| Qui { identite, ik });
                let avant = std::mem::take(&mut self.caches);
                let avant = avant.into_iter().filter(|q| q.identite != identite);
                self.caches = avant.chain(caches).collect();
                for (qui, a) in &mut self.appels {
                    if self.caches.contains(qui) {
                        self.sonne.take_if(|x| x.0 == *qui && a.sonnerie.is_some());
                        a.taire();
                    }
                }
                // Un autre appel tient déjà l'écran : il reste manqué, sans « occupé » après coup.
                let libre = self.sonne.is_none() && !self.appels.values().any(Appel::occupe);
                let montre =
                    |(q, a): &(&Qui, &mut Appel)| a.tu.is_some() && !self.caches.contains(q);
                if let Some((_, a)) = self.appels.iter_mut().find(montre).filter(|_| libre) {
                    a.montrer(t);
                }
            }
            Evenement::Relais { essai, relais } => {
                let de = |a: &&mut Appel| {
                    let e = a.entree.as_ref();
                    e.is_some_and(|e| e.essai == essai && matches!(e.etape, Etape::Relais))
                };
                if let Some(a) = self.appels.values_mut().find(de) {
                    a.relais(&mut s, relais);
                }
            }
            Evenement::Media { essai, camera } => {
                let de = |a: &&mut Appel| {
                    let e = a.entree.as_ref();
                    e.is_some_and(|e| e.essai == essai && matches!(e.etape, Etape::Media(_)))
                };
                match self.appels.values_mut().find(de) {
                    Some(a) => a.media(&mut s, camera),
                    // Entrée annulée pendant que le micro s'ouvrait.
                    None if camera.is_some() => s.out.push(Action::Lacher { essai }),
                    None => {}
                }
            }
            Evenement::Signale { n, ok } => {
                let de = |a: &&mut Appel| a.en_vol.as_ref().is_some_and(|v| v.0 == n);
                if let Some(a) = self.appels.values_mut().find(de) {
                    a.signale(&mut s, ok);
                }
            }
            Evenement::Decrit {
                qui,
                paire,
                sorte,
                sdp,
            } => {
                if let Some(a) = self.appels.get_mut(&qui)
                    && let Some(p) = a.paire.as_ref().filter(|p| p.n == paire)
                    && p.offre == (sorte == Description::Offre)
                {
                    a.decrire(&mut s, sorte, &sdp);
                }
            }
            Evenement::Candidat {
                qui,
                paire,
                candidat,
            } => {
                let de = |a: &&mut Appel| a.paire.as_ref().is_some_and(|p| p.n == paire);
                if let Some(a) = self.appels.get_mut(&qui).filter(de) {
                    a.candidat(&mut s, candidat);
                }
            }
            Evenement::Lien { qui, paire, etat } => {
                let de = |a: &&mut Appel| a.paire.as_ref().is_some_and(|p| p.n == paire);
                if let Some(a) = self.appels.get_mut(&qui).filter(de) {
                    a.lien(&mut s, etat);
                }
            }
            Evenement::Oublier { qui } => {
                self.sonne.take_if(|x| x.0 == qui);
                if let Some(mut a) = self.appels.remove(&qui) {
                    let montre = !a.inerte();
                    a.quitter(&mut s);
                    bref = a.bref;
                    s.out.extend(montre.then_some(Action::Change { qui }));
                }
            }
            Evenement::Heure => {
                self.reveil = None;
                for (qui, a) in &mut self.appels {
                    a.heure(&mut s);
                    let manque = a.tu.take_if(|x| x.2 <= t);
                    let manque = manque.map(|x| Action::Manque {
                        qui: *qui,
                        video: x.1,
                    });
                    s.out.extend(manque);
                }
            }
            Evenement::Fermer => {
                self.ferme = true;
                for a in self.appels.values_mut() {
                    a.quitter(&mut s);
                }
                self.appels.clear();
            }
        }
        self.suivre(t, bref, &mut out);
        out
    }

    /// Après chaque événement : appel manqué, état changé, son, micro permis, réveil.
    fn suivre(&mut self, t: u64, mut bref: Option<Son>, out: &mut Vec<Action>) {
        for (qui, a) in &mut self.appels {
            if !std::mem::take(&mut a.change) {
                continue;
            }
            let qui = *qui;
            match (a.sonnerie, self.sonne) {
                (Some((video, _)), None) => self.sonne = Some((qui, video)),
                // Décroché, mais l'autre était déjà parti : manqué aussi.
                (None, Some((k, video)))
                    if k == qui && a.entree.is_none() && (a.ensemble || !a.dans) =>
                {
                    self.sonne = None;
                    if !a.ensemble {
                        out.push(Action::Manque { qui, video });
                    }
                }
                _ => {}
            }
            out.push(Action::Change { qui });
        }
        for a in self.appels.values_mut() {
            a.copier(out, true);
            bref = a.bref.take().or(bref);
        }
        let entrant = |a: &Appel| a.sonnerie.is_some();
        let sortant = |a: &Appel| a.appele.is_some();
        let son = if self.appels.values().any(entrant) {
            Some(Son::Sonnerie)
        } else if self.appels.values().any(sortant) {
            Some(Son::Retour)
        } else {
            None
        };
        if son != self.son || bref.is_some() {
            self.son = son;
            out.push(Action::Son(son.or(bref)));
        }
        let (bail, tenu) = (t + BAIL_MS, self.tenu().is_some());
        let redire = self.bail.is_none_or(|a| a + BAIL_REDIT_MS <= bail);
        if tenu && redire || !tenu && self.bail.is_some() {
            self.bail = tenu.then_some(bail);
            // Permis avant d'ouvrir le micro, retiré après l'avoir lâché.
            let rang = if tenu { 0 } else { out.len() };
            let jusqu_a = self.bail;
            out.insert(rang, Action::Permis { jusqu_a });
        }
        let redit = self.bail.map(|a| a - BAIL_MS + BAIL_REDIT_MS);
        let echeances = self.appels.values().filter_map(Appel::echeance);
        let reveil = echeances.chain(redit).min();
        if reveil != self.reveil {
            self.reveil = reveil;
            if let Some(a) = reveil {
                out.push(Action::Reveiller { a });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOTE: &str = "candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host";
    const RELAIS: &str =
        "candidate:2 1 udp 41885439 203.0.113.9 49152 typ relay raddr 0.0.0.0 rport 0";

    /// Hors du relais, aucun candidat ne reste, dans un SDP comme seul.
    #[test]
    fn ne_garde_que_le_relais_dans_un_sdp_comme_pour_un_candidat_seul() {
        let srflx = "candidate:3 1 udp 1 198.51.100.4 1 typ srflx raddr 10.0.0.1 rport 1";
        let audio = "m=audio 9 UDP/TLS/RTP/SAVPF 111";
        let sdp = format!("v=0\na={HOTE}\r\na={srflx}\r\na={RELAIS}\r\n{audio}\r\n");
        assert_eq!(
            filtrer_sdp(&sdp, false),
            format!("v=0\r\na={RELAIS}\r\n{audio}\r\n")
        );
        assert!(candidat_relais(RELAIS) && !candidat_relais(HOTE));
        assert!(!candidat_relais(
            "candidate:1 1 udp 1 10.0.0.1 1 typ relayed"
        ));
        // « typ relay » glissé ailleurs dans la ligne : refusé.
        let glisse = "candidate:1 1 udp 1 10.0.0.5 9 typ host x typ relay";
        assert!(!candidat_relais(glisse));
        assert_eq!(
            filtrer_sdp(&format!("v=0\r\na={glisse}\r\n"), false),
            "v=0\r\n"
        );
        assert!(candidat_relais("candidate:1 1 udp 1 10.0.0.1 1 typ relay"));
        for c in [
            "candidate: 1 udp 1 10.0.0.1 1 typ relay",
            "candidate:1 x udp 1 10.0.0.1 1 typ relay",
            "candidate:1 1 udp x 10.0.0.1 1 typ relay",
            "candidate:1 1 udp 1 10.0.0.1 x typ relay",
            "candidate:1 1 udp 1 10.0.0.1 1  typ relay",
            "candidate:1 1 udp 1 10.0\t0.1 1 typ relay",
            "candidate:1 1 udp 1 10.0.0.1 1 typ relay\r",
            "candidate:1 1 udp 1 10.0.0.1 1 typ",
            "candidate:1 1 udp 1 10.0.0.1 1 TYP relay",
            " candidate:1 1 udp 1 10.0.0.1 1 typ relay",
            "a=candidate:1 1 udp 1 10.0.0.1 1 typ relay",
            "",
        ] {
            assert!(!candidat_relais(c) && !candidat_permis(c, true), "{c:?}");
        }
    }

    #[test]
    fn direct_hote_et_reflexifs_permis_rien_d_autre() {
        let de = |t: &str| format!("candidate:1 1 udp 1 10.0.0.1 1 typ {t}");
        for t in ["host", "srflx", "prflx"] {
            assert!(candidat_permis(&de(t), true) && !candidat_permis(&de(t), false));
        }
        assert!(candidat_permis(&de("relay"), true) && candidat_permis(&de("relay"), false));
        assert!(!candidat_permis(&de("autre"), true));
        let srflx = "candidate:3 1 udp 1 198.51.100.4 1 typ srflx raddr 10.0.0.1 rport 1";
        let sdp = format!("v=0\r\na={HOTE}\r\na={srflx}\r\na=candidate:x\r\n\r\n");
        let propre = srflx.replace("10.0.0.1 rport 1", "0.0.0.0 rport 0");
        assert_eq!(
            filtrer_sdp(&sdp, true),
            format!("v=0\r\na={HOTE}\r\na={propre}\r\n")
        );
        assert_eq!(filtrer_sdp("", true), "");
        assert_eq!(filtrer_sdp("a\r\r\nb", true), "a\r\r\nb\r\n");
    }

    /// L'adresse liée d'un candidat du relais est notre adresse publique : remise à zéro.
    #[test]
    fn adresse_liee_d_un_candidat_remise_a_zero() {
        let fuite = "candidate:2 1 udp 41885439 203.0.113.9 49152 typ relay raddr 198.51.100.77 rport 61234 generation 0";
        let propre = "candidate:2 1 udp 41885439 203.0.113.9 49152 typ relay raddr 0.0.0.0 rport 0 generation 0";
        assert_eq!(sans_adresse_liee(fuite), propre);
        assert!(!filtrer_sdp(&format!("v=0\r\na={fuite}\r\n"), false).contains("198.51.100.77"));
        assert_eq!(sans_adresse_liee(RELAIS), RELAIS);
        for (brut, attendu) in [
            (
                "a raddr 1.2.3.4 rport 5 raddr ::1 rport 66x",
                "a raddr 0.0.0.0 rport 0 raddr 0.0.0.0 rport 0x",
            ),
            (
                "a raddr x raddr 1.2.3.4 rport 5",
                "a raddr x raddr 0.0.0.0 rport 0",
            ),
            ("a raddr 1.2.3.4 rport", "a raddr 1.2.3.4 rport"),
            ("a raddr 1.2.3.4 rport x", "a raddr 1.2.3.4 rport x"),
            ("a raddr  rport 5", "a raddr  rport 5"),
            ("a raddr 1.2.3.4  rport 5", "a raddr 1.2.3.4  rport 5"),
            ("raddr 1.2.3.4 rport 5", "raddr 1.2.3.4 rport 5"),
            ("é raddr é rport 5é", "é raddr 0.0.0.0 rport 0é"),
        ] {
            assert_eq!(sans_adresse_liee(brut), attendu);
        }
    }

    /// Une clé de son par appel, en SHA-256, et le chiffrement DTLS seulement : sinon, un
    /// correspondant modifié pourrait affaiblir l'appel.
    #[test]
    fn description_saine_un_son_une_image_une_seule_empreinte() {
        let e = |octet: &str| format!("a=fingerprint:sha-256 {}\r\n", [octet; 32].join(":"));
        let (a, b) = (e("AB"), e("CD"));
        let (son, image) = (
            "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\n",
            "m=video 9 UDP/TLS/RTP/SAVPF 96\r\n",
        );
        assert!(description_saine(&format!("v=0\r\n{a}{son}{image}")));
        assert!(description_saine(&format!("v=0\r\n{image}{a}{son}{a}")));
        assert!(description_saine(&format!("{son}{image}{}", e("ab"))));
        for sdp in [
            String::new(),
            format!("{a}{son}"),
            format!("{a}{son}{son}"),
            format!("{a}{son}{image}m=application 9 UDP/DTLS/SCTP x\r\n"),
            format!("{a}m=audio\r\n{image}"),
            // Pas d'empreinte, deux empreintes, une empreinte faible, tronquée ou mal écrite.
            format!("{son}{image}"),
            format!("{a}{son}{b}{image}"),
            format!(
                "{a}{son}{image}a=fingerprint:sha-1 {}\r\n",
                ["AB"; 20].join(":")
            ),
            format!("{son}{image}a=fingerprint:sha-256 AB:AB\r\n"),
            format!("{son}{image}{}", a.replace("AB", "XY")),
            format!("{son}{image}{}", a.replace("AB:AB", "ABAAB")),
            // Clé en clair dans le SDP, ou média sans DTLS.
            format!("{a}{son}a=crypto:1 AES_CM_128_HMAC_SHA1_80 inline:x\r\n{image}"),
            format!("{a}{image}m=audio 9 RTP/AVP 111\r\n"),
            format!("{a}{image}m=audio 9 RTP/SAVPF 111\r\n"),
        ] {
            assert!(!description_saine(&sdp), "{sdp:?}");
        }
    }
}
