//! Message protégé et question jugée par l'expéditeur (conception du 24 décembre 2026, §3 :
//! D42-130 à D42-133 ; §8 : D42-147). Logique pure : ni horloge (l'heure est un paramètre), ni
//! réseau, ni écran.
//!
//! Ses sortes, dans la même enveloppe que `message.rs`
//! (`{"v":3,"id":…,"t":…,"e":…,"k":"<sorte>", …}`, mêmes règles strictes) ; un moteur qui ne les
//! connaît pas les lit `Message::Inconnu`, avec le texte de secours `"x"` pour celles qui
//! s'affichent :
//!
//! - `protege` : `"x":<secours>,"g":"texte|vocal|photo","d":"face|code","duree_ms":<u32|null>`
//!   (durée : vocal seulement, lisible avant l'ouverture), puis
//!   - `face` : `"c":<contenu>` ; le verrou (Face ID, empreinte) est tenu par l'app ;
//!   - `code` : `"sel":<b64u 22>,"n":<b64u 32>,"c":<b64u>` ; `c` = XChaCha20-Poly1305(clé, `n`,
//!     contenu) ‖ tag, clé = Argon2id(code de 4 chiffres ASCII, `sel`) avec les paramètres des
//!     partages (v0x13, 3 passes, 64 Mio, 1 fil, 32 octets), données authentifiées =
//!     `"shhgone/v1/protege"` ‖ id du message (16) ‖ nom du genre. Le code n'est jamais envoyé.
//!
//!   Contenu : `{"x":<texte>}` (texte) ou
//!   `{"r":<b64u 43>,"piece":<b64u 22>,"palier":<n>,"mime":<texte>,"taille":<n>}` (vocal, photo).
//! - `question` : `"x":<question>` (le texte de secours est la question elle-même).
//! - `question_reponse` : `"cible":<id de la question>,"x":<réponse>`.
//! - `question_verdict` : `"cible":<id de la question>,"ok":<bool>`.
//! - `protege_echec` : `"cible":<id du message protégé>` (trois mauvais codes, dit à l'expéditeur).
//! - `epingle` : `"cible":<id du message>,"ok":<bool>` (D42-152 : l'autre voit sur la bulle que ce
//!   message est épinglé ; faux : il ne l'est plus).
//! - `nettoyage` : aucun champ (« Nettoyer la discussion » pour nous deux, D42-136).
//! - `vu_discret` : `"ids":[…]` comme `vu` : le minuteur part, mais l'app ne montre pas « Vu »
//!   (accusés coupés, D42-168).
//! - `fin` : aucun champ (l'identité de l'autre a pris fin : plus rien à s'écrire, chaque message s'efface à son heure).
//! - `adieu` : aucun champ (le compte de l'autre est supprimé : ce qu'il a écrit s'efface).
//! - `preuve_demande` : `"n":<b64u 43>` (« C'est bien toi ? », D42-197).
//! - `preuve_reponse` : `"cible":<id de la demande>,"tel":<b64u 87>,"st":<b64u>,"sv":<b64u|null>` : clé du téléphone,
//!   signatures DER par elle et par la clé du visage (`null` : visage changé). Un refus n'envoie rien : la demande reste « vue ».
//! - `capture` : rien de plus (l'autre a fait une capture d'écran, D42-169), ou
//!   `"q":"protege"|"unique","r":<bool>` : contenu sensible, capture réussie ou bloquée (D42-201).
//! - `telephone` : `"tel":<b64u 87>,"s":<b64u>` : clé du téléphone et sa signature DER, sans rien demander à la
//!   personne (D42-199).
//! - `groupe` : `"s":<b64u 43>,"x":<nom>` : invitation dans un groupe, avec son `S_conv` (conception §8 bis) : dans une
//!   discussion à deux seulement. Entrer demande encore que le compte soit dans la liste du groupe.
//! - `groupe_proposition` : `"g":<b64u 43>,"x":<nom>` : un membre propose d'entrer dans le groupe d'identifiant `g`,
//!   sans rien qui l'ouvre ; `groupe_accord` : `"g":<b64u 43>` : oui.
//! - `groupe_candidat` : `"c":<b64u 43>,"a":<b64u 43>,"x":<pseudo ou vide>` : dans un groupe, le compte `c` que propose son
//!   auteur, et l'empreinte du jeton d'accès qu'il lui donnera.
//! - `sondage` : `"x":<question>,"r":[<réponse>…],"m":<bool>,"c":<bool>,"f":<u64>` (D42-273) : plusieurs réponses
//!   permises, résultats cachés jusqu'à la fin `f` (ms, 7 jours au plus après l'heure du message).
//! - `vote` : `"cible":<id du sondage>,"r":[<rang>…]` : remplace le vote d'avant ; vide : retiré.
//! - `parle` : `"j":<u32>,"s":<b64u 86>` : demande acceptée, et preuve signée de s'être parlé ([`Parle`]) ; puis
//!   `"a":<b64u 91>` si l'identité a un âge attesté ([`crate::lire_age`] ; D42-303).
//! - `vignette` : `"s":<b64u|null>` : photo du profil en petit, ou retirée (D42-253). Seule sorte de plus d'une trame.
//!
//! Limites (conception §12) : le code se devine hors ligne en 10 000 essais par qui a le message
//! et la clé de conversation ; les trois essais, les 30 secondes et l'effacement sont tenus
//! par l'app, qu'une app modifiée contourne.
use crate::demande::{Age, VIGNETTE_MAX, vignette_valide};
use crate::error::{Error, Result};
use crate::message::{
    Graine, IDS_MAX, IdMessage, JSON_MAX, Plafond, Strict, VERSION, cle_graine, cle_id, cle_texte,
    effacer, entier, entier_borne, graine, id, ids, invalide, liste_ids, mime_valide,
    palier_valide, prendre, propre, regle_depuis, sans_reste, texte, u32_de,
};
use crate::signalement::Parle;
use crate::texte::{nettoyer_nom_salon, nettoyer_texte, verifier_pseudo};
use crate::trame::{MAX_CHARGE, Regle};
use chacha20poly1305::XChaCha20Poly1305;
use chacha20poly1305::aead::{AeadInOut, KeyInit};
use serde_json::{Map, Value};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::format::MAX_SAFE;
use shhdrop_core::kdf::argon2id;
use std::io::Write;
use zeroize::Zeroizing;

/// Essais du code d'un message protégé (D42-132). L'app garde `rates` avant de répondre à
/// l'essai : la fermer ne rend pas d'essai.
pub const TENTATIVES: u8 = 3;
/// Durée d'affichage d'un texte protégé ouvert (D42-133).
pub const AFFICHAGE_MS: u64 = 30_000;
/// Chiffres du code d'un message protégé.
pub const TAILLE_CODE: usize = 4;
/// Début des données authentifiées du contenu chiffré par le code.
pub const ETIQUETTE_PROTEGE: &[u8] = b"shhgone/v1/protege";
const TAG: usize = 16;
pub const REPONSES_MAX: usize = 6;
/// Caractères d'une question et d'une réponse.
pub const QUESTION_MAX: usize = 120;
pub const REPONSE_MAX: usize = 60;
/// Un vote dure 7 jours au plus : personne ne fait garder un message plus longtemps.
pub const VOTE_MAX_MS: u64 = 7 * 24 * 3_600_000;
/// Un nom de 1 à 64 octets (`lire_entree_signee`).
const ENTREE_SIGNEE: std::ops::RangeInclusive<usize> = 102..=165;
/// Longueur d'une signature ECDSA P-256 en DER.
const SIGNATURE_DER: std::ops::RangeInclusive<usize> = 8..=72;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Genre {
    Texte,
    Vocal,
    Photo,
}

impl Genre {
    pub const fn nom(self) -> &'static str {
        match self {
            Genre::Texte => "texte",
            Genre::Vocal => "vocal",
            Genre::Photo => "photo",
        }
    }

    pub fn depuis_nom(s: &str) -> Option<Self> {
        [Genre::Texte, Genre::Vocal, Genre::Photo]
            .into_iter()
            .find(|g| g.nom() == s)
    }
}

/// Ce qu'un message protégé cache. `Texte` pour le genre texte, `Piece` pour vocal et photo.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Contenu {
    Texte {
        x: Zeroizing<String>,
    },
    Piece {
        r: Graine,
        piece: [u8; 16],
        palier: u32,
        mime: String,
        taille: u64,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Coffre {
    /// Face ID ou empreinte du destinataire : l'app ne montre le contenu qu'après.
    Face(Contenu),
    /// Code de 4 chiffres : contenu chiffré, lisible seulement par `ouvrir_code`.
    Code {
        sel: [u8; 16],
        nonce: [u8; 24],
        chiffre: Vec<u8>,
    },
}

/// Ce qui était à l'écran pendant la capture : la phrase montrée s'y accorde (D42-203).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Nature {
    Message,
    Photo,
    Video,
    Document,
    Vocal,
}

impl Nature {
    const TOUTES: [Self; 5] = [
        Nature::Message,
        Nature::Photo,
        Nature::Video,
        Nature::Document,
        Nature::Vocal,
    ];

    pub const fn nom(self) -> &'static str {
        match self {
            Nature::Message => "message",
            Nature::Photo => "photo",
            Nature::Video => "video",
            Nature::Document => "document",
            Nature::Vocal => "vocal",
        }
    }

    fn depuis(nom: &str) -> Option<Self> {
        Self::TOUTES.into_iter().find(|n| n.nom() == nom)
    }
}

/// Capture d'écran faite par l'autre (D42-169, D42-201). `reussie` : le contenu n'était pas
/// protégé, ou l'app n'en est pas sûre.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Capture {
    Ordinaire,
    /// Discussion filmée par l'enregistrement de l'écran (D42-211).
    Filmee,
    /// Contenu protégé à l'écran.
    Protege {
        nature: Nature,
        reussie: bool,
    },
    /// Contenu à vue unique à l'écran.
    Unique {
        nature: Nature,
        reussie: bool,
    },
}

impl Capture {
    /// Sorte, dans le message et sur l'appareil, et pour un contenu : nature et issue ; `None` :
    /// ordinaire.
    pub const fn sorte(self) -> Option<(&'static str, Option<(Nature, bool)>)> {
        match self {
            Capture::Ordinaire => None,
            Capture::Filmee => Some(("filme", None)),
            Capture::Protege { nature, reussie } => Some(("protege", Some((nature, reussie)))),
            Capture::Unique { nature, reussie } => Some(("unique", Some((nature, reussie)))),
        }
    }

    pub fn depuis(sorte: &str, contenu: Option<(&str, bool)>) -> Option<Self> {
        let contenu = match contenu {
            Some((nature, reussie)) => Some((Nature::depuis(nature)?, reussie)),
            None => None,
        };
        match (sorte, contenu) {
            ("filme", None) => Some(Capture::Filmee),
            ("protege", Some((nature, reussie))) => Some(Capture::Protege { nature, reussie }),
            ("unique", Some((nature, reussie))) => Some(Capture::Unique { nature, reussie }),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MessageConv {
    Protege {
        /// Texte affiché par une version qui ne connaît pas la sorte.
        secours: String,
        genre: Genre,
        duree_ms: Option<u32>,
        coffre: Coffre,
    },
    Question {
        x: String,
    },
    QuestionReponse {
        cible: IdMessage,
        x: String,
    },
    QuestionVerdict {
        cible: IdMessage,
        accepte: bool,
    },
    ProtegeEchec {
        cible: IdMessage,
    },
    Epingle {
        cible: IdMessage,
        pose: bool,
    },
    Nettoyage,
    VuDiscret {
        ids: Vec<IdMessage>,
    },
    Capture(Capture),
    Fin,
    Adieu,
    PreuveDemande {
        nonce: [u8; 32],
    },
    /// Jugée par `shhdrop-messagerie` (`preuve.rs`).
    PreuveReponse {
        cible: IdMessage,
        telephone: [u8; 65],
        par_telephone: Vec<u8>,
        /// `None` : un visage ou une empreinte a été ajouté.
        par_visage: Option<Vec<u8>>,
    },
    /// Jugée par `shhdrop-messagerie` (`preuve.rs`).
    Telephone {
        cle: [u8; 65],
        signature: Vec<u8>,
    },
    /// Entrée d'annuaire signée de qui l'envoie : son nom, pour qui l'a ajouté par QR.
    Entree {
        signee: Vec<u8>,
    },
    /// Invitation dans le groupe de secret `s_conv`.
    Groupe {
        s_conv: Graine,
        /// Jeton d'accès à la boîte, pour cet invité seulement.
        acces: Graine,
        nom: String,
    },
    GroupeProposition {
        groupe: [u8; 32],
        nom: String,
    },
    GroupeAccord {
        groupe: [u8; 32],
    },
    GroupeCandidat {
        ik: [u8; 32],
        acces: [u8; 32],
        /// Dit par le membre qui le propose, pas vérifié.
        nom: String,
    },
    Sondage(Sondage),
    /// Rangs croissants des réponses choisies.
    Vote {
        cible: IdMessage,
        choix: Vec<u8>,
    },
    /// Demande acceptée ; l'autre vérifie ([`Parle::vaut`]) avant de la dire acceptée.
    /// Avec l'âge attesté de qui accepte : aucun message de plus.
    Parle(Parle, Option<Age>),
    /// Photo du profil de qui l'envoie ([`vignette_valide`]) ; `None` : retirée.
    Vignette {
        image: Option<Vec<u8>>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sondage {
    pub question: String,
    /// 2 à [`REPONSES_MAX`].
    pub reponses: Vec<String>,
    pub plusieurs: bool,
    /// L'app ne montre pas les résultats avant `fin_ms`.
    pub cache: bool,
    pub fin_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EnveloppeConv {
    pub id: IdMessage,
    pub heure_ms: u64,
    pub regle: Regle,
    pub message: MessageConv,
}

/// Quatre chiffres ASCII, rien d'autre.
pub fn code_valide(code: &str) -> bool {
    code.len() == TAILLE_CODE && code.bytes().all(|b| b.is_ascii_digit())
}

fn verifier_contenu(genre: Genre, c: &Contenu) -> Result<()> {
    let ok = match (genre, c) {
        (Genre::Texte, Contenu::Texte { x }) => propre(x, nettoyer_texte).is_ok(),
        (
            Genre::Vocal | Genre::Photo,
            Contenu::Piece {
                palier,
                mime,
                taille,
                ..
            },
        ) => palier_valide(*palier) && mime_valide(mime) && *taille <= MAX_SAFE,
        _ => false,
    };
    if ok { Ok(()) } else { invalide() }
}

fn verifier(e: &EnveloppeConv) -> Result<()> {
    if e.heure_ms > MAX_SAFE {
        return invalide();
    }
    match &e.message {
        MessageConv::Protege {
            secours,
            genre,
            duree_ms,
            coffre,
        } => {
            propre(secours, nettoyer_texte)?;
            if duree_ms.is_some() != (*genre == Genre::Vocal) {
                return invalide();
            }
            match coffre {
                Coffre::Face(c) => verifier_contenu(*genre, c),
                Coffre::Code { chiffre, .. } if chiffre.len() > TAG => Ok(()),
                Coffre::Code { .. } => invalide(),
            }
        }
        MessageConv::Question { x } | MessageConv::QuestionReponse { x, .. } => {
            propre(x, nettoyer_texte)
        }
        MessageConv::Groupe { nom, .. } | MessageConv::GroupeProposition { nom, .. } => {
            propre(nom, nettoyer_nom_salon)
        }
        MessageConv::GroupeCandidat { nom, .. } if nom.is_empty() => Ok(()),
        MessageConv::GroupeCandidat { nom, .. } => propre(nom, verifier_pseudo),
        MessageConv::Sondage(s) => {
            let ligne = |x: &str, max| {
                propre(x, nettoyer_texte)?;
                if x.contains('\n') || x.chars().count() > max {
                    return invalide();
                }
                Ok(())
            };
            let duree = s.fin_ms.checked_sub(e.heure_ms);
            if !(2..=REPONSES_MAX).contains(&s.reponses.len())
                || !duree.is_some_and(|d| (1..=VOTE_MAX_MS).contains(&d))
            {
                return invalide();
            }
            ligne(&s.question, QUESTION_MAX)?;
            s.reponses.iter().try_for_each(|r| ligne(r, REPONSE_MAX))
        }
        MessageConv::Vote { choix, .. }
            if choix.is_sorted_by(|a, b| a < b)
                && choix.last().is_none_or(|n| usize::from(*n) < REPONSES_MAX) =>
        {
            Ok(())
        }
        MessageConv::Vote { .. } => invalide(),
        MessageConv::QuestionVerdict { .. }
        | MessageConv::ProtegeEchec { .. }
        | MessageConv::Epingle { .. }
        | MessageConv::Nettoyage
        | MessageConv::GroupeAccord { .. }
        | MessageConv::Parle(..)
        | MessageConv::Capture(_)
        | MessageConv::Fin
        | MessageConv::Adieu
        | MessageConv::PreuveDemande { .. } => Ok(()),
        MessageConv::PreuveReponse {
            par_telephone,
            par_visage,
            ..
        } => {
            let bornee = |s: &Vec<u8>| SIGNATURE_DER.contains(&s.len());
            if bornee(par_telephone) && par_visage.as_ref().is_none_or(bornee) {
                Ok(())
            } else {
                invalide()
            }
        }
        MessageConv::Telephone { signature, .. } if SIGNATURE_DER.contains(&signature.len()) => {
            Ok(())
        }
        MessageConv::Telephone { .. } => invalide(),
        MessageConv::Entree { signee } if ENTREE_SIGNEE.contains(&signee.len()) => Ok(()),
        MessageConv::Entree { .. } => invalide(),
        MessageConv::Vignette { image } if image.as_deref().is_none_or(vignette_valide) => Ok(()),
        MessageConv::Vignette { .. } => invalide(),
        MessageConv::VuDiscret { ids } if (1..=IDS_MAX).contains(&ids.len()) => Ok(()),
        MessageConv::VuDiscret { .. } => invalide(),
    }
}

fn ecrire_contenu(w: &mut Plafond, c: &Contenu) -> std::io::Result<()> {
    match c {
        Contenu::Texte { x } => {
            w.write_all(b"{\"x\":")?;
            serde_json::to_writer(&mut *w, x.as_str())?;
        }
        Contenu::Piece {
            r,
            piece,
            palier,
            mime,
            taille,
        } => {
            let b = Zeroizing::new(b64u(r.as_bytes()));
            write!(w, "{{\"r\":\"{}\"", b.as_str())?;
            cle_id(w, "piece", piece)?;
            write!(w, ",\"palier\":{palier}")?;
            cle_texte(w, "mime", mime)?;
            write!(w, ",\"taille\":{taille}")?;
        }
    }
    w.write_all(b"}")
}

/// Enveloppe d'une vignette, au plus.
const JSON_VIGNETTE: usize = VIGNETTE_MAX.div_ceil(3) * 4 + 200;

fn plafond() -> Plafond {
    Plafond::nouveau(JSON_MAX)
}

fn ecrire(w: &mut Plafond, e: &EnveloppeConv) -> std::io::Result<()> {
    write!(
        w,
        "{{\"v\":{VERSION},\"id\":\"{}\",\"t\":{},\"e\":{}",
        b64u(&e.id),
        e.heure_ms,
        e.regle as u8
    )?;
    let k = |w: &mut Plafond, k: &str| write!(w, ",\"k\":\"{k}\"");
    match &e.message {
        MessageConv::Protege {
            secours,
            genre,
            duree_ms,
            coffre,
        } => {
            k(w, "protege")?;
            cle_texte(w, "x", secours)?;
            let d = match coffre {
                Coffre::Face(_) => "face",
                Coffre::Code { .. } => "code",
            };
            write!(w, ",\"g\":\"{}\",\"d\":\"{d}\",\"duree_ms\":", genre.nom())?;
            match duree_ms {
                Some(d) => write!(w, "{d}")?,
                None => w.write_all(b"null")?,
            }
            match coffre {
                Coffre::Face(c) => {
                    w.write_all(b",\"c\":")?;
                    ecrire_contenu(w, c)?;
                }
                Coffre::Code {
                    sel,
                    nonce,
                    chiffre,
                } => write!(
                    w,
                    ",\"sel\":\"{}\",\"n\":\"{}\",\"c\":\"{}\"",
                    b64u(sel),
                    b64u(nonce),
                    b64u(chiffre)
                )?,
            }
        }
        MessageConv::Question { x } => {
            k(w, "question")?;
            cle_texte(w, "x", x)?;
        }
        MessageConv::QuestionReponse { cible, x } => {
            k(w, "question_reponse")?;
            cle_id(w, "cible", cible)?;
            cle_texte(w, "x", x)?;
        }
        MessageConv::QuestionVerdict { cible, accepte } => {
            k(w, "question_verdict")?;
            cle_id(w, "cible", cible)?;
            write!(w, ",\"ok\":{accepte}")?;
        }
        MessageConv::ProtegeEchec { cible } => {
            k(w, "protege_echec")?;
            cle_id(w, "cible", cible)?;
        }
        MessageConv::Epingle { cible, pose } => {
            k(w, "epingle")?;
            cle_id(w, "cible", cible)?;
            write!(w, ",\"ok\":{pose}")?;
        }
        MessageConv::Nettoyage => k(w, "nettoyage")?,
        MessageConv::VuDiscret { ids: i } => {
            k(w, "vu_discret")?;
            ids(w, i)?;
        }
        MessageConv::Capture(c) => {
            k(w, "capture")?;
            if let Some((sorte, contenu)) = c.sorte() {
                write!(w, ",\"q\":\"{sorte}\"")?;
                if let Some((nature, reussie)) = contenu {
                    write!(w, ",\"g\":\"{}\",\"r\":{reussie}", nature.nom())?;
                }
            }
        }
        MessageConv::Fin => k(w, "fin")?,
        MessageConv::Adieu => k(w, "adieu")?,
        MessageConv::PreuveDemande { nonce } => {
            k(w, "preuve_demande")?;
            write!(w, ",\"n\":\"{}\"", b64u(nonce))?;
        }
        MessageConv::PreuveReponse {
            cible,
            telephone,
            par_telephone,
            par_visage,
        } => {
            k(w, "preuve_reponse")?;
            cle_id(w, "cible", cible)?;
            write!(
                w,
                ",\"tel\":\"{}\",\"st\":\"{}\",\"sv\":",
                b64u(telephone),
                b64u(par_telephone)
            )?;
            match par_visage {
                Some(s) => write!(w, "\"{}\"", b64u(s))?,
                None => w.write_all(b"null")?,
            }
        }
        MessageConv::Telephone { cle, signature } => {
            k(w, "telephone")?;
            write!(
                w,
                ",\"tel\":\"{}\",\"s\":\"{}\"",
                b64u(cle),
                b64u(signature)
            )?;
        }
        MessageConv::Entree { signee } => {
            k(w, "entree")?;
            write!(w, ",\"s\":\"{}\"", b64u(signee))?;
        }
        MessageConv::Sondage(s) => {
            k(w, "sondage")?;
            cle_texte(w, "x", &s.question)?;
            w.write_all(b",\"r\":")?;
            serde_json::to_writer(&mut *w, &s.reponses)?;
            let (m, c, f) = (s.plusieurs, s.cache, s.fin_ms);
            write!(w, ",\"m\":{m},\"c\":{c},\"f\":{f}")?;
        }
        MessageConv::Vote { cible, choix } => {
            k(w, "vote")?;
            cle_id(w, "cible", cible)?;
            w.write_all(b",\"r\":")?;
            serde_json::to_writer(&mut *w, choix)?;
        }
        MessageConv::Groupe { s_conv, acces, nom } => {
            k(w, "groupe")?;
            cle_graine(w, "s", s_conv)?;
            cle_graine(w, "a", acces)?;
            cle_texte(w, "x", nom)?;
        }
        MessageConv::GroupeProposition { groupe, nom } => {
            k(w, "groupe_proposition")?;
            cle_id(w, "g", groupe)?;
            cle_texte(w, "x", nom)?;
        }
        MessageConv::GroupeAccord { groupe } => {
            k(w, "groupe_accord")?;
            cle_id(w, "g", groupe)?;
        }
        MessageConv::GroupeCandidat { ik, acces, nom } => {
            k(w, "groupe_candidat")?;
            cle_id(w, "c", ik)?;
            cle_id(w, "a", acces)?;
            cle_texte(w, "x", nom)?;
        }
        MessageConv::Parle(p, age) => {
            k(w, "parle")?;
            write!(w, ",\"j\":{},\"s\":\"{}\"", p.jour, b64u(&p.sig))?;
            if let Some(a) = age {
                write!(w, ",\"a\":\"{}\"", b64u(a))?;
            }
        }
        MessageConv::Vignette { image } => {
            k(w, "vignette")?;
            match image {
                Some(v) => write!(w, ",\"s\":\"{}\"", b64u(v))?,
                None => w.write_all(b",\"s\":null")?,
            }
        }
    }
    w.write_all(b"}")
}

/// Charge utile d'une trame, comme `encoder` : `message_invalide` si un champ sort des règles,
/// `trop_grand` au-delà de `JSON_MAX` octets, vignette à part (un texte protégé par code grossit d'un tiers).
pub fn encoder_conv(e: &EnveloppeConv) -> Result<Zeroizing<Vec<u8>>> {
    verifier(e)?;
    let mut w = match e.message {
        MessageConv::Vignette { .. } => Plafond::nouveau(JSON_VIGNETTE),
        _ => plafond(),
    };
    ecrire(&mut w, e).map_err(|_| Error::TropGrand)?;
    Ok(w.0)
}

fn octets<const N: usize>(o: &mut Map<String, Value>, cle: &str) -> Result<[u8; N]> {
    unb64u(&texte(o, cle)?)
        .ok()
        .and_then(|v| v.try_into().ok())
        .map_or_else(invalide, Ok)
}

fn signature(v: Value) -> Result<Vec<u8>> {
    v.as_str()
        .and_then(|s| unb64u(s).ok())
        .map_or_else(invalide, Ok)
}

fn liste<T>(
    o: &mut Map<String, Value>,
    cle: &str,
    f: impl Fn(Value) -> Option<T>,
) -> Result<Vec<T>> {
    match prendre(o, cle)? {
        Value::Array(l) if l.len() <= REPONSES_MAX => l
            .into_iter()
            .map(f)
            .collect::<Option<_>>()
            .map_or_else(invalide, Ok),
        _ => invalide(),
    }
}

fn booleen(o: &mut Map<String, Value>, cle: &str) -> Result<bool> {
    match prendre(o, cle)? {
        Value::Bool(b) => Ok(b),
        _ => invalide(),
    }
}

fn lire_contenu(genre: Genre, o: &mut Map<String, Value>) -> Result<Contenu> {
    let c = match genre {
        Genre::Texte => Contenu::Texte {
            x: Zeroizing::new(texte(o, "x")?),
        },
        Genre::Vocal | Genre::Photo => Contenu::Piece {
            r: graine(o, "r")?,
            piece: id(o, "piece")?,
            palier: u32_de(o, "palier")?,
            mime: texte(o, "mime")?,
            taille: entier_borne(o, "taille")?,
        },
    };
    sans_reste(o)?;
    verifier_contenu(genre, &c)?;
    Ok(c)
}

fn lire_protege(o: &mut Map<String, Value>) -> Result<MessageConv> {
    let secours = texte(o, "x")?;
    let genre = Genre::depuis_nom(&texte(o, "g")?).map_or_else(invalide, Ok)?;
    let duree_ms = match prendre(o, "duree_ms")? {
        Value::Null => None,
        v => Some(
            v.as_u64()
                .and_then(|n| u32::try_from(n).ok())
                .map_or_else(invalide, Ok)?,
        ),
    };
    let coffre = match texte(o, "d")?.as_str() {
        "face" => {
            let Value::Object(mut c) = prendre(o, "c")? else {
                return invalide();
            };
            let r = lire_contenu(genre, &mut c);
            c.values_mut().for_each(effacer);
            Coffre::Face(r?)
        }
        "code" => Coffre::Code {
            sel: octets(o, "sel")?,
            nonce: octets(o, "n")?,
            chiffre: unb64u(&texte(o, "c")?).map_or_else(|_| invalide(), Ok)?,
        },
        _ => return invalide(),
    };
    Ok(MessageConv::Protege {
        secours,
        genre,
        duree_ms,
        coffre,
    })
}

fn lire(o: &mut Map<String, Value>) -> Result<Option<EnveloppeConv>> {
    if entier(o, "v")? != VERSION {
        return invalide();
    }
    let id_message = id(o, "id")?;
    let heure_ms = entier_borne(o, "t")?;
    let regle = regle_depuis(entier(o, "e")?)?;
    let message = match texte(o, "k")?.as_str() {
        "protege" => lire_protege(o)?,
        "question" => MessageConv::Question { x: texte(o, "x")? },
        "question_reponse" => MessageConv::QuestionReponse {
            cible: id(o, "cible")?,
            x: texte(o, "x")?,
        },
        "question_verdict" => MessageConv::QuestionVerdict {
            cible: id(o, "cible")?,
            accepte: booleen(o, "ok")?,
        },
        "protege_echec" => MessageConv::ProtegeEchec {
            cible: id(o, "cible")?,
        },
        "epingle" => MessageConv::Epingle {
            cible: id(o, "cible")?,
            pose: booleen(o, "ok")?,
        },
        "nettoyage" => MessageConv::Nettoyage,
        "vu_discret" => MessageConv::VuDiscret { ids: liste_ids(o)? },
        "capture" => MessageConv::Capture(match o.contains_key("q") {
            false => Capture::Ordinaire,
            true => {
                let contenu = match o.contains_key("g") {
                    true => Some((texte(o, "g")?, booleen(o, "r")?)),
                    false => None,
                };
                let contenu = contenu.as_ref().map(|(g, r)| (g.as_str(), *r));
                Capture::depuis(&texte(o, "q")?, contenu).map_or_else(invalide, Ok)?
            }
        }),
        "fin" => MessageConv::Fin,
        "adieu" => MessageConv::Adieu,
        "preuve_demande" => MessageConv::PreuveDemande {
            nonce: octets(o, "n")?,
        },
        "preuve_reponse" => MessageConv::PreuveReponse {
            cible: id(o, "cible")?,
            telephone: octets(o, "tel")?,
            par_telephone: signature(prendre(o, "st")?)?,
            par_visage: match prendre(o, "sv")? {
                Value::Null => None,
                v => Some(signature(v)?),
            },
        },
        "telephone" => MessageConv::Telephone {
            cle: octets(o, "tel")?,
            signature: signature(prendre(o, "s")?)?,
        },
        "entree" => MessageConv::Entree {
            signee: signature(prendre(o, "s")?)?,
        },
        "sondage" => MessageConv::Sondage(Sondage {
            question: texte(o, "x")?,
            reponses: liste(o, "r", |v| match v {
                Value::String(s) => Some(s),
                _ => None,
            })?,
            plusieurs: booleen(o, "m")?,
            cache: booleen(o, "c")?,
            fin_ms: entier_borne(o, "f")?,
        }),
        "vote" => MessageConv::Vote {
            cible: id(o, "cible")?,
            choix: liste(o, "r", |v| v.as_u64()?.try_into().ok())?,
        },
        "groupe" => MessageConv::Groupe {
            s_conv: graine(o, "s")?,
            acces: graine(o, "a")?,
            nom: texte(o, "x")?,
        },
        "groupe_proposition" => MessageConv::GroupeProposition {
            groupe: *graine(o, "g")?.as_bytes(),
            nom: texte(o, "x")?,
        },
        "parle" => {
            let p = Parle {
                jour: u32_de(o, "j")?,
                sig: octets(o, "s")?,
            };
            let age = o.contains_key("a").then(|| octets(o, "a")).transpose()?;
            MessageConv::Parle(p, age)
        }
        "groupe_accord" => MessageConv::GroupeAccord {
            groupe: *graine(o, "g")?.as_bytes(),
        },
        "groupe_candidat" => MessageConv::GroupeCandidat {
            ik: *graine(o, "c")?.as_bytes(),
            acces: *graine(o, "a")?.as_bytes(),
            nom: texte(o, "x")?,
        },
        "vignette" => MessageConv::Vignette {
            image: match prendre(o, "s")? {
                Value::Null => None,
                v => Some(signature(v)?),
            },
        },
        _ => return Ok(None),
    };
    sans_reste(o)?;
    let e = EnveloppeConv {
        id: id_message,
        heure_ms,
        regle,
        message,
    };
    verifier(&e)?;
    Ok(Some(e))
}

/// Lit une charge utile de trame. `None` : une autre sorte, à lire par `decoder`. Toute erreur
/// est `message_invalide`.
pub fn decoder_conv(octets: &[u8]) -> Result<Option<EnveloppeConv>> {
    if octets.len() > JSON_VIGNETTE {
        return invalide();
    }
    let Ok(Strict(Value::Object(mut o))) = serde_json::from_slice::<Strict>(octets) else {
        return invalide();
    };
    let r = lire(&mut o);
    o.values_mut().for_each(effacer);
    let vignette = |e: &EnveloppeConv| matches!(e.message, MessageConv::Vignette { .. });
    match r {
        Ok(e) if octets.len() > MAX_CHARGE && !e.as_ref().is_some_and(vignette) => invalide(),
        r => r,
    }
}

fn donnees_associees(id: &IdMessage, genre: Genre) -> Vec<u8> {
    [ETIQUETTE_PROTEGE, id, genre.nom().as_bytes()].concat()
}

/// Argon2id du code. Un code n'a que 10 000 valeurs :
/// aucun paramètre ne l'empêche d'être deviné hors ligne ; ceux-ci sont déjà tenus par les
/// téléphones visés et ne coûtent qu'une fraction de seconde à l'ouverture.
fn cle_code(code: &str, sel: &[u8; 16]) -> Result<Zeroizing<[u8; 32]>> {
    argon2id(code.as_bytes(), sel).map_err(|_| Error::MlsInterne)
}

/// Chiffre `clair` en place et ajoute le tag.
fn chiffrer(
    id: &IdMessage,
    genre: Genre,
    mut clair: Zeroizing<Vec<u8>>,
    code: &str,
    sel: [u8; 16],
    nonce: [u8; 24],
) -> Result<Coffre> {
    let tag = XChaCha20Poly1305::new((&*cle_code(code, &sel)?).into())
        .encrypt_inout_detached(
            (&nonce).into(),
            &donnees_associees(id, genre),
            clair.as_mut_slice().into(),
        )
        .map_err(|_| Error::MlsInterne)?;
    let mut chiffre = clair.to_vec();
    chiffre.extend_from_slice(&tag);
    Ok(Coffre::Code {
        sel,
        nonce,
        chiffre,
    })
}

/// Forme à sel et nonce donnés, interne au moteur : seuls ses tests (vecteurs fixes) les
/// choisissent.
fn sceller_code_avec(
    id: &IdMessage,
    genre: Genre,
    contenu: &Contenu,
    code: &str,
    sel: [u8; 16],
    nonce: [u8; 24],
) -> Result<Coffre> {
    if !code_valide(code) {
        return invalide();
    }
    verifier_contenu(genre, contenu)?;
    let mut w = plafond();
    ecrire_contenu(&mut w, contenu).map_err(|_| Error::TropGrand)?;
    chiffrer(id, genre, w.0, code, sel, nonce)
}

/// Chiffre le contenu d'un message protégé par code, pour le message `id` (sel et nonce tirés de
/// l'aléa du système). `message_invalide` : code qui n'est pas 4 chiffres, contenu hors des
/// règles ou d'un autre genre.
pub fn sceller_code(id: &IdMessage, genre: Genre, contenu: &Contenu, code: &str) -> Result<Coffre> {
    let mut sel = [0u8; 16];
    let mut nonce = [0u8; 24];
    getrandom::fill(&mut sel).map_err(|_| Error::MlsInterne)?;
    getrandom::fill(&mut nonce).map_err(|_| Error::MlsInterne)?;
    sceller_code_avec(id, genre, contenu, code, sel, nonce)
}

/// Ouvre un coffre à code. `None` : mauvais code (ou octets changés : même réponse), à donner à
/// `Lecture::suite` comme `Geste::CodeFaux`. `message_invalide` : code qui n'est pas 4 chiffres
/// (ce n'est pas un essai), coffre `Face`, ou contenu déchiffré hors des règles.
pub fn ouvrir_code(
    id: &IdMessage,
    genre: Genre,
    coffre: &Coffre,
    code: &str,
) -> Result<Option<Contenu>> {
    let Coffre::Code {
        sel,
        nonce,
        chiffre,
    } = coffre
    else {
        return invalide();
    };
    if !code_valide(code) || chiffre.len() <= TAG {
        return invalide();
    }
    let (c, tag) = chiffre.split_at(chiffre.len() - TAG);
    let mut clair = Zeroizing::new(c.to_vec());
    let tag: &[u8; TAG] = tag.try_into().map_err(|_| Error::MessageInvalide)?;
    if XChaCha20Poly1305::new((&*cle_code(code, sel)?).into())
        .decrypt_inout_detached(
            nonce.into(),
            &donnees_associees(id, genre),
            clair.as_mut_slice().into(),
            tag.into(),
        )
        .is_err()
    {
        return Ok(None);
    }
    let Ok(Strict(Value::Object(mut o))) = serde_json::from_slice::<Strict>(&clair) else {
        return invalide();
    };
    let r = lire_contenu(genre, &mut o);
    o.values_mut().for_each(effacer);
    r.map(Some)
}

/// Ce qui arrive à un message protégé chez son destinataire.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Geste {
    /// `ouvrir_code` a rendu `None`.
    CodeFaux,
    /// Face ID réussi, ou `ouvrir_code` a rendu le contenu.
    Ouvert {
        maintenant_ms: u64,
    },
    Horloge {
        maintenant_ms: u64,
    },
    /// Fin de l'écoute d'un vocal, fermeture d'une photo.
    Termine,
    /// La discussion est quittée (ou l'app fermée).
    Quitte,
}

/// État d'un message protégé chez son destinataire (D42-132, D42-133). Les heures sont celles
/// d'une horloge qui ne recule pas.
///
/// - `Echec` : le contenu est effacé, la bulle rouge « Mauvais code » prend sa place, et
///   `protege_echec` part chez l'expéditeur, qui applique `Coche::suspect`.
/// - `Efface` : le contenu est effacé.
///
/// Un Face ID raté ou annulé n'est pas un geste : le message reste fermé.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lecture {
    Ferme {
        rates: u8,
    },
    /// `fin_ms` : heure de l'effacement d'un texte ; vocal et photo n'en ont pas.
    Ouvert {
        fin_ms: Option<u64>,
    },
    Efface,
    Echec,
}

impl Lecture {
    pub const NEUF: Lecture = Lecture::Ferme { rates: 0 };

    /// État suivant ; un geste sans objet dans l'état courant ne change rien.
    pub fn suite(self, genre: Genre, geste: Geste) -> Lecture {
        match (self, geste) {
            (Lecture::Ferme { rates }, Geste::CodeFaux) => {
                let rates = rates.saturating_add(1);
                if rates >= TENTATIVES {
                    Lecture::Echec
                } else {
                    Lecture::Ferme { rates }
                }
            }
            (Lecture::Ferme { .. }, Geste::Ouvert { maintenant_ms }) => Lecture::Ouvert {
                fin_ms: (genre == Genre::Texte).then(|| maintenant_ms.saturating_add(AFFICHAGE_MS)),
            },
            (Lecture::Ouvert { fin_ms: Some(fin) }, Geste::Horloge { maintenant_ms })
                if maintenant_ms >= fin =>
            {
                Lecture::Efface
            }
            (Lecture::Ouvert { fin_ms: None }, Geste::Termine)
            | (Lecture::Ouvert { .. }, Geste::Quitte) => Lecture::Efface,
            _ => self,
        }
    }

    /// Millisecondes d'affichage restantes d'un texte ouvert (compte à rebours).
    pub fn reste_ms(self, maintenant_ms: u64) -> Option<u64> {
        match self {
            Lecture::Ouvert { fin_ms: Some(fin) } => Some(fin.saturating_sub(maintenant_ms)),
            _ => None,
        }
    }
}

/// Signe à côté du nom d'un contact (D42-147), hors compte officiel.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Coche {
    Aucune,
    /// Vérifié par moi.
    Verte,
    /// Vérification perdue.
    Grise,
}

impl Coche {
    /// Après une action suspecte du contact : `protege_echec` reçu de lui, réponse que je refuse
    /// (aussi : nouveau téléphone, clé de récupération). Seule une coche verte tombe.
    pub fn suspect(self) -> Coche {
        match self {
            Coche::Verte => Coche::Grise,
            autre => autre,
        }
    }
}

/// Question chez celui qui la pose (D42-131). `Effacee` : sa bulle de question s'efface.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QuestionPosee {
    Attente,
    /// Une réponse est arrivée ; les suivantes sont ignorées (une seule tentative).
    AJuger,
    Effacee,
}

impl QuestionPosee {
    /// Un `question_reponse` du contact est arrivé.
    pub fn reponse(self) -> QuestionPosee {
        match self {
            QuestionPosee::Attente => QuestionPosee::AJuger,
            autre => autre,
        }
    }

    /// Le verdict que je rends : état et coche du contact après lui (un refus est une action
    /// suspecte), à envoyer en `question_verdict`. `None` : rien à juger.
    pub fn juger(self, accepte: bool, coche: Coche) -> Option<(QuestionPosee, Coche)> {
        (self == QuestionPosee::AJuger).then(|| {
            (
                QuestionPosee::Effacee,
                if accepte { coche } else { coche.suspect() },
            )
        })
    }
}

/// Question chez celui qui la reçoit (D42-131, D42-132). `Refusee` : la question est effacée, la
/// bulle rouge « Réponse refusée » prend sa place.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QuestionRecue {
    Attente,
    Repondue,
    Acceptee,
    Refusee,
}

impl QuestionRecue {
    /// J'envoie ma réponse. `None` : déjà répondu (une seule tentative), rien ne part.
    pub fn repondre(self) -> Option<QuestionRecue> {
        (self == QuestionRecue::Attente).then_some(QuestionRecue::Repondue)
    }

    /// Un `question_verdict` de celui qui a posé la question est arrivé ; sans réponse envoyée,
    /// ou après un premier verdict, il est ignoré.
    pub fn verdict(self, accepte: bool) -> QuestionRecue {
        match (self, accepte) {
            (QuestionRecue::Repondue, true) => QuestionRecue::Acceptee,
            (QuestionRecue::Repondue, false) => QuestionRecue::Refusee,
            _ => self,
        }
    }
}

#[cfg(test)]
mod tests;
