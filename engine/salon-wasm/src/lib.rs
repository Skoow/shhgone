//! Liaison WebAssembly du moteur du salon (`shhdrop-salon`) pour le site : module à part du
//! moteur des partages (`shhdrop-wasm`), chargé seulement par le salon (web/src/salon/engine.ts).
//! Fonctions et classes exportées par `wasm-bindgen`, sans fournisseur JavaScript : tout le calcul
//! (HKDF, XChaCha20-Poly1305, MLS) est fait par les bibliothèques Rust du moteur ; l'aléa vient de
//! `crypto.getRandomValues` (getrandom, `wasm_js`).
//!
//! Règles aux frontières (comme `shhdrop-wasm`) :
//! - Erreurs : une `Error` JavaScript dont le message est celui du moteur (`trame_corrompue`,
//!   `message_invalide`…). Un argument hors de son domaine (siège hors de 0 à 255, règle hors de
//!   0 à 3, octets de mauvaise longueur, nombre qui n'est pas un entier sûr) donne
//!   `argument_invalide` : il n'est jamais tronqué ni arrondi (`wasm-bindgen` ferait de 300 un
//!   siège 44). Dans une enveloppe, tout champ invalide donne `message_invalide`, comme un JSON
//!   invalide.
//! - Secrets venus de JavaScript (clés, graines, états gardés, messages en clair) : reçus en
//!   `&Uint8Array`, jamais en `&[u8]` (wasm-bindgen en laisserait une copie non effacée), et
//!   copiés dans un tampon `Zeroizing`. Limite : un texte reçu en chaîne JavaScript (`&str`, champ
//!   d'une enveloppe) laisse des copies non effacées dans la mémoire du module jusqu'à ce qu'elle
//!   resserve. Aucun secret n'est rendu à JavaScript, sauf ce que le serveur doit recevoir
//!   (`K_accès_s`, `K_preuve_s`, comme pour un partage), la clé SFrame de l'époque
//!   (`exporterSframe`, gardée pour les apps, sans usage dans le site), les graines `R` des pièces dans les enveloppes lues et
//!   `K_maître_s` (`cleMaitre` chez le créateur, champ `cle` d'un message `rotation` lu : elle va
//!   dans le message de rotation et dans la preuve de membre chiffrée, D41-26) et `J_gestion`
//!   (`jetonGestion`, en-tête `X-Shh-Manage` des routes du salon), et la graine d'une identité
//!   neuve (`identiteNouvelle`, rangée au coffre privé ; messagerie), `S_conv`
//!   (`Conversation.sConv`, coffre privé) et les états exportés (`exporter`, à chiffrer sur
//!   l'appareil ; celui de l'identité va aussi au coffre privé) : l'appelant met
//!   ces tableaux à zéro (`fill(0)`) dès qu'il n'en a plus besoin. `K_trame`, `K_salon` et l'état MLS restent
//!   dans le module, derrière des poignées (`ClesSalon`, `Salon`, et pour la messagerie
//!   `IdentiteCompte`, `Conversation`) à libérer par `free()`, qui les efface.
//! - Le nonce d'une trame (24 octets) et l'identifiant d'un message absent (16 octets) sont tirés
//!   par le moteur (getrandom → `crypto.getRandomValues`) : aucun nonce n'entre de JavaScript (la
//!   forme à nonce donné est interne au moteur, pour ses vecteurs).
//! - Le groupe ne parle qu'en trames (`Salon.envoyer`, `recevoirTrame`…) : l'en-tête de chaque
//!   trame est tiré de son contenu et vérifié à la réception (engine/salon/src/groupe.rs).
#![forbid(unsafe_code)]

use core::cell::RefCell;
use js_sys::{Array, Function, Object, Reflect, Uint8Array};
use shhdrop_core::format::MAX_SAFE;
use shhdrop_core::{KLien, KMdp};
use shhdrop_salon::{
    self as salon, Activite, EnTete, EnTete4, Enveloppe, Etat, Evenement, Graine, IdMessage,
    Message, Minuteur, ProfilSigne, Recu, RefPiece, Regle, SortePiece, SorteSignal,
};
use wasm_bindgen::JsCast;
use wasm_bindgen::prelude::*;
use zeroize::Zeroizing;

type R<T> = core::result::Result<T, JsValue>;

#[wasm_bindgen(typescript_custom_section)]
const TS_TYPES: &str = r#"
/** Règle d'effacement : 0 jusqu'à la fin ou au renouvellement ; 1, 2, 3 : 30 s, 5 min, 1 h après la dernière lecture par les lecteurs attendus (le 0x0E du serveur fait foi). */
export type Regle = 0 | 1 | 2 | 3;
/** En-tête d'une trame, lisible sans clé (le serveur le lit), authentifié. */
export type EnTete = { volatile: boolean; regle: Regle };
export type SortePiece = "fichier" | "image" | "video" | "vocal";
/** Message du salon (spec salon v3 §4.1). Identifiants : 16 octets ; graine `r` : 32 octets. */
export type Message =
  | { k: "texte"; x: string }
  | { k: "piece"; r: Uint8Array; piece: Uint8Array; palier: number; nom: string; mime: string; taille: number; sorte: SortePiece; dureeMs: number | null }
  | { k: "reaction"; cible: Uint8Array; emoji: string }
  | { k: "reponse"; cible: Uint8Array; x: string }
  | { k: "modif"; cible: Uint8Array; x: string }
  | { k: "retrait"; cible: Uint8Array }
  | { k: "ecrit" }
  /** Action en cours (volatile) : enregistre un vocal, envoie un fichier. */
  | { k: "activite"; a: "vocal" | "fichier" }
  /** Appels (conception des appels), volatils. `appel` : identifiant de l'appel, 16 octets. Présence : envoyée à l'entrée puis à intervalle régulier. */
  | { k: "appel_present"; appel: Uint8Array; video: boolean; muet?: boolean; masque?: boolean }
  /** `gratuit` : l'appel gratuit (2 min) est fini pour celui qui part (campagne d'essais, APPELS-10). */
  | { k: "appel_fin"; appel: Uint8Array; gratuit?: boolean }
  /** Sonnerie (D42-67) : sièges appelés, croissants, sans doublon, 1 à 50. */
  | { k: "appel_sonne"; appel: Uint8Array; video: boolean; pour: number[] }
  /** `attente` : refus automatique, ne peut pas rejoindre pour le moment (campagne d'essais n° 28, APPELS-9). */
  | { k: "appel_refus"; appel: Uint8Array; attente?: boolean }
  /** Signalisation WebRTC pour le siège `pour` : morceau `i` sur `n` (au plus 8, 3 600 octets ASCII chacun) d'une offre ou d'une réponse SDP, ou un candidat ICE (`n` = 1). */
  | { k: "appel_signal"; appel: Uint8Array; pour: number; sorte: "offre" | "reponse" | "glace"; i: number; n: number; x: string }
  | { k: "recu"; ids: Uint8Array[] }
  | { k: "vu"; ids: Uint8Array[] }
  /** Accusés « Ouvert » et « Téléchargé » d'une pièce (salon v3 §14.2). */
  | { k: "piece_ouverte"; ids: Uint8Array[] }
  | { k: "piece_telechargee"; ids: Uint8Array[] }
  | { k: "regle"; regle: Regle }
  | { k: "profil"; pseudo: string; couleur: number; avatar: { r: Uint8Array; piece: Uint8Array; palier: number } | null }
  | { k: "depart" }
  /** Carnet des profils (campagne d'essais du 6 décembre, SALON-ACCES-5) : 1 à 8 profils, sièges croissants, chacun signé par la feuille MLS de son siège (`Salon.signerProfil`, 64 octets). À la réception, le moteur ne garde que les profils dont la signature est valide pour le membre actuel du siège (liste vide possible). */
  | { k: "carnet"; p: ProfilSigne[] }
  /** Rotation de l'invitation : numéro `n` (le `r` du dernier 0x09, donné par `marquerExclu` : le moteur le vérifie) et `K_maître_s'` (32 octets, SECRET : à mettre à zéro après `clesDepuisMaitre`). Envoyée par le créateur seulement ; lue seulement à l'époque courante. */
  | { k: "rotation"; n: number; cle: Uint8Array }
  /** Sorte inconnue de ce moteur (jamais encodée) ; `x` : texte de secours d'une version plus récente, affiché comme un texte ; absent : ignorée. */
  | { k: "inconnu"; sorte: string; x?: string };
export type ProfilSigne = { siege: number; pseudo: string; couleur: number; sig: Uint8Array };
export type Enveloppe = { id: Uint8Array; heureMs: number; regle: Regle; message: Message };
/** Résultat de Salon.recevoirTrame (engine/salon/src/groupe.rs, `Evenement`). */
export type Evenement =
  /** `epoque` : époque MLS à laquelle le message a été chiffré (la courante ou la précédente : écrit avant le dernier Commit). */
  | { type: "message"; deSiege: number; epoque: number; enveloppe: Enveloppe }
  /** Entrée dans le groupe (Welcome reçu) : les trames gardées en attente, rejouées dans l'ordre `seq`. */
  | { type: "entree"; rejoues: Rejoue[] }
  /** `createurRevenu` : ce Commit ajoute la feuille de la clé de rôle (le créateur a repris la main : rechargement, retour, autre appareil muni du lien de gestion) ; son ancienne feuille, s'il en avait une, est retirée par ce même Commit. L'écran le dit à tous. */
  | { type: "membres"; ajoutes: number[]; retires: number[]; createurRevenu: boolean }
  | { type: "commitPerdu"; ajoutes: number[]; retires: number[]; createurRevenu: boolean }
  | { type: "commitAccepte"; welcome: Uint8Array[] | null; createurRevenu: boolean }
  | { type: "keyPackage"; octets: Uint8Array }
  /** Écho, chez le créateur, de son message `rotation` numéro `n` : les membres l'ont acceptée (il peut refonder). */
  | { type: "rotationAcceptee"; n: number }
  /** Écho, chez le créateur, de son message `rotation` numéro `n` : les membres l'ont refusée (Commit, départ ou reprise passés entre l'envoi et l'écho) ; ne pas refonder, régler `aRetirer()`, puis la renvoyer. */
  | { type: "rotationARenvoyer"; n: number }
  | { type: "ignore" };
/** Trame gardée en attente puis rejouée à l'entrée : ce qu'elle a donné, ou son erreur (code snake_case). */
export type Rejoue = { seq: number; evenement: Evenement } | { seq: number; erreur: string };
/** Enveloppe à envoyer : `id` facultatif (tiré par le moteur s'il manque). */
export type EnveloppeEnvoi = Omit<Enveloppe, "id"> & { id?: Uint8Array };
export type Annonce = { siege: number; nonce: Uint8Array };
/** Demande de contact (engine/salon/src/demande.rs) : rien n'y est authentifié par l'ouverture seule. */
export type Demande = { ik: Uint8Array; entreeSignee: Uint8Array; welcome: Uint8Array; message: string; preuveQr: Uint8Array | null };
/** Entrée d'annuaire signée par le serveur, vérifiée. `jour` : jours depuis le 1er janvier 1970 UTC. */
export type EntreeSignee = { pseudo: string; ik: Uint8Array; jour: number };
export type InvitationQr = { ik: Uint8Array; boite: Uint8Array; secret: Uint8Array };
/** Résultat de Conversation.recevoirTrame (engine/salon/src/conversation.rs, `Recu`). */
export type Recu =
  /** `minuteur` : celui de la trame, que l'appareil applique : le serveur ne le voit pas. */
  | { sorte: "message"; donnees: Uint8Array; minuteur: Minuteur4 }
  /**
   * `notreAbandonne` : le Commit de l'autre est passé avant le nôtre, jeté ; refaire la mise à jour.
   * `externe` : retour par le point (le nôtre ou celui de l'autre) ; son auteur n'a jamais eu l'époque quittée.
   */
  | { sorte: "commit"; deNous: boolean; notreAbandonne: boolean; externe: boolean }
  | { sorte: "en_cours" }
  | { sorte: "ignore" };
/** Brut : instants en bigint (web/src/salon/engine.ts rend des nombres). */
export type EtatEffacementBrut = { etat: "visible" } | { etat: "rebours"; finMs: bigint } | { etat: "efface" };
/** Minuteur d'une trame SHC4 (scellé) : 0 contrôle (Commit), 1 dès lu, 2 5 min, 3 1 h, 4 1 jour, 5 7 jours, 6 30 jours. */
export type Minuteur4 = 0 | 1 | 2 | 3 | 4 | 5 | 6;
/** En-tête d'une trame SHC4 : seul `volatil` est en clair. Un Commit va en contrôle (minuteur 0, jamais volatil), un message applicatif jamais. */
export type EnTete4 = { volatil: boolean; minuteur: Minuteur4 };
"#;

// ---------------------------------------------------------------------------------------------
// Panique (comme shhdrop-wasm)
// ---------------------------------------------------------------------------------------------

thread_local! {
    static ON_PANIC: RefCell<Option<Function>> = const { RefCell::new(None) };
}

/// Fonction JavaScript appelée (sans argument, ni message : rien de ce qui a paniqué ne sort) juste
/// avant l'arrêt de l'instance sur une panique (un bogue : le moteur ne panique sur aucune entrée).
/// Sur wasm32, une panique arrête l'instance (`RuntimeError: unreachable`) sans exécuter aucun
/// `Drop` : la couche TypeScript (web/src/salon/engine.ts) marque alors le module cassé, met sa
/// mémoire à zéro (clés, état MLS, clés privées) et refuse tout appel suivant (`salon_casse`).
#[wasm_bindgen(js_name = setPanicHandler)]
pub fn set_panic_handler(f: Function) {
    ON_PANIC.with(|h| *h.borrow_mut() = Some(f));
    std::panic::set_hook(Box::new(|_| {
        // try_borrow : jamais une seconde panique pendant la première.
        let f = ON_PANIC.with(|h| h.try_borrow().ok().and_then(|g| g.clone()));
        if let Some(f) = f {
            let _ = f.call0(&JsValue::NULL);
        }
    }));
}

// ---------------------------------------------------------------------------------------------
// Conversions aux frontières
// ---------------------------------------------------------------------------------------------

const ARGUMENT_INVALIDE: &str = "argument_invalide";

fn js_err(e: salon::Error) -> JsValue {
    JsError::new(&e.to_string()).into()
}

fn arg() -> JsValue {
    JsError::new(ARGUMENT_INVALIDE).into()
}

/// Entier de 0 à `max` (`Number.isSafeInteger`), sinon `None`.
fn entier(v: &JsValue, max: u64) -> Option<u64> {
    let x = v.as_f64()?;
    (x.is_finite() && x >= 0.0 && x.fract() == 0.0 && x <= max.min(MAX_SAFE) as f64)
        .then_some(x as u64)
}

fn siege(x: f64) -> R<u8> {
    entier(&JsValue::from_f64(x), 255)
        .map(|n| n as u8)
        .ok_or_else(arg)
}

fn regle_de(v: &JsValue) -> Option<Regle> {
    Some(match entier(v, 3)? {
        0 => Regle::Desactive,
        1 => Regle::DesLu,
        2 => Regle::CinqMinutes,
        _ => Regle::UneHeure,
    })
}

fn get(o: &JsValue, k: &str) -> JsValue {
    if !o.is_object() {
        return JsValue::UNDEFINED;
    }
    Reflect::get(o, &JsValue::from_str(k)).unwrap_or(JsValue::UNDEFINED)
}

fn set(o: &Object, k: &str, v: impl Into<JsValue>) {
    // Reflect.set sur un objet ordinaire neuf ne peut pas échouer.
    let _ = Reflect::set(o, &JsValue::from_str(k), &v.into());
}

fn octets(b: &[u8]) -> Uint8Array {
    Uint8Array::from(b)
}

/// Trames d'un Commit ou d'un Welcome (plusieurs morceaux avec la suite post-quantique, D42-48),
/// à envoyer dans l'ordre, à la suite.
fn trames(t: &[Vec<u8>]) -> Array {
    t.iter().map(|x| JsValue::from(octets(x))).collect()
}

/// Octets publics de longueur exacte (`Uint8Array`), sinon `None`.
fn fixe<const N: usize>(v: &JsValue) -> Option<[u8; N]> {
    let a = v.dyn_ref::<Uint8Array>()?;
    if a.length() as usize != N {
        return None;
    }
    let mut out = [0u8; N];
    a.copy_to(&mut out);
    Some(out)
}

/// Secret de 32 octets venu de JavaScript, recopié dans un tampon effacé après usage.
fn secret32(a: &Uint8Array) -> R<Zeroizing<Vec<u8>>> {
    if a.length() != 32 {
        return Err(arg());
    }
    Ok(Zeroizing::new(a.to_vec()))
}

fn sieges(s: &[u8]) -> Array {
    s.iter().map(|&x| JsValue::from(x)).collect()
}

// ---------------------------------------------------------------------------------------------
// Enveloppes : objet JavaScript ↔ `Enveloppe`
// ---------------------------------------------------------------------------------------------

/// Nombre d'identifiants lus au plus dans `ids` (le moteur en admet 50 ; au-delà, refus sans
/// tout parcourir).
const IDS_LUS: u32 = 64;

fn texte(m: &JsValue, k: &str) -> Option<String> {
    get(m, k).as_string()
}

/// Graine copiée de JavaScript directement dans sa place (`Graine::remplir`), sans tampon de pile.
fn graine(v: &JsValue) -> Option<Graine> {
    let a = v.dyn_ref::<Uint8Array>()?;
    if a.length() != 32 {
        return None;
    }
    Some(Graine::remplir(|g| a.copy_to(&mut g[..])))
}

fn ids(v: &JsValue) -> Option<Vec<IdMessage>> {
    if !Array::is_array(v) {
        return None;
    }
    let a: &Array = v.unchecked_ref();
    if a.length() > IDS_LUS {
        return None;
    }
    a.iter().map(|x| fixe::<16>(&x)).collect()
}

/// Profils d'un carnet : tableau de 255 profils au plus (le moteur vérifie ensuite les bornes).
fn profils_lus(v: &JsValue) -> Option<Vec<ProfilSigne>> {
    if !Array::is_array(v) {
        return None;
    }
    let a: &Array = v.unchecked_ref();
    if a.length() > 255 {
        return None;
    }
    a.iter()
        .map(|x| {
            Some(ProfilSigne {
                siege: entier(&get(&x, "siege"), 255)? as u8,
                pseudo: texte(&x, "pseudo")?,
                couleur: entier(&get(&x, "couleur"), 255)? as u8,
                sig: fixe::<64>(&get(&x, "sig"))?,
            })
        })
        .collect()
}

/// Sièges d'une sonnerie : tableau de 64 entiers au plus (le moteur vérifie ensuite les bornes).
fn sieges_lus(v: &JsValue) -> Option<Vec<u8>> {
    if !Array::is_array(v) {
        return None;
    }
    let a: &Array = v.unchecked_ref();
    if a.length() > IDS_LUS {
        return None;
    }
    a.iter().map(|x| entier(&x, 255).map(|n| n as u8)).collect()
}

fn lire_message(m: &JsValue) -> Option<Message> {
    let id = |k: &str| fixe::<16>(&get(m, k));
    let k = get(m, "k").as_string()?;
    Some(match k.as_str() {
        "texte" => Message::Texte { x: texte(m, "x")? },
        "piece" => {
            let duree = get(m, "dureeMs");
            Message::Piece {
                r: graine(&get(m, "r"))?,
                piece: id("piece")?,
                palier: entier(&get(m, "palier"), u32::MAX.into())? as u32,
                nom: texte(m, "nom")?,
                mime: texte(m, "mime")?,
                // Au-delà de 2^53 − 1 : u64::MAX, que le moteur refuse (message_invalide).
                taille: entier(&get(m, "taille"), MAX_SAFE).unwrap_or(u64::MAX),
                sorte: match texte(m, "sorte")?.as_str() {
                    "fichier" => SortePiece::Fichier,
                    "image" => SortePiece::Image,
                    "video" => SortePiece::Video,
                    "vocal" => SortePiece::Vocal,
                    _ => return None,
                },
                duree_ms: if duree.is_null() {
                    None
                } else {
                    Some(entier(&duree, u32::MAX.into())? as u32)
                },
            }
        }
        "reaction" => Message::Reaction {
            cible: id("cible")?,
            emoji: texte(m, "emoji")?,
        },
        "reponse" => Message::Reponse {
            cible: id("cible")?,
            x: texte(m, "x")?,
        },
        "modif" => Message::Modif {
            cible: id("cible")?,
            x: texte(m, "x")?,
        },
        "retrait" => Message::Retrait {
            cible: id("cible")?,
        },
        "ecrit" => Message::Ecrit,
        "activite" => Message::Activite {
            a: Activite::depuis_nom(&texte(m, "a")?)?,
        },
        "appel_present" => Message::AppelPresent {
            appel: id("appel")?,
            video: get(m, "video").as_bool()?,
            muet: get(m, "muet").as_bool().unwrap_or(false),
            masque: get(m, "masque").as_bool().unwrap_or(false),
        },
        "appel_fin" => Message::AppelFin {
            appel: id("appel")?,
            gratuit: get(m, "gratuit").as_bool().unwrap_or(false),
        },
        "appel_sonne" => Message::AppelSonne {
            appel: id("appel")?,
            video: get(m, "video").as_bool()?,
            pour: sieges_lus(&get(m, "pour"))?,
        },
        "appel_refus" => Message::AppelRefus {
            appel: id("appel")?,
            attente: get(m, "attente").as_bool().unwrap_or(false),
        },
        "appel_signal" => Message::AppelSignal {
            appel: id("appel")?,
            pour: entier(&get(m, "pour"), 255)? as u8,
            sorte: SorteSignal::depuis_nom(&texte(m, "sorte")?)?,
            i: entier(&get(m, "i"), 255)? as u8,
            n: entier(&get(m, "n"), 255)? as u8,
            x: texte(m, "x")?,
        },
        "recu" => Message::Recu {
            ids: ids(&get(m, "ids"))?,
        },
        "vu" => Message::Vu {
            ids: ids(&get(m, "ids"))?,
        },
        "piece_ouverte" => Message::PieceOuverte {
            ids: ids(&get(m, "ids"))?,
        },
        "piece_telechargee" => Message::PieceTelechargee {
            ids: ids(&get(m, "ids"))?,
        },
        "regle" => Message::Regle {
            regle: regle_de(&get(m, "regle"))?,
        },
        "profil" => {
            let a = get(m, "avatar");
            Message::Profil {
                pseudo: texte(m, "pseudo")?,
                couleur: entier(&get(m, "couleur"), 255)? as u8,
                avatar: if a.is_null() {
                    None
                } else {
                    Some(RefPiece {
                        r: graine(&get(&a, "r"))?,
                        piece: fixe::<16>(&get(&a, "piece"))?,
                        palier: entier(&get(&a, "palier"), u32::MAX.into())? as u32,
                    })
                },
            }
        }
        "depart" => Message::Depart,
        "carnet" => Message::Carnet {
            profils: profils_lus(&get(m, "p"))?,
        },
        "rotation" => Message::Rotation {
            n: entier(&get(m, "n"), u32::MAX.into())? as u32,
            cle: graine(&get(m, "cle"))?,
        },
        "inconnu" => Message::Inconnu {
            sorte: texte(m, "sorte")?,
            x: get(m, "x").as_string(),
        },
        _ => return None,
    })
}

/// Enveloppe venue de JavaScript ; tout champ absent ou mal typé : `message_invalide`.
fn lire_enveloppe(v: &JsValue) -> R<Enveloppe> {
    lire_enveloppe_id(v, false)
}

/// Même chose ; avec `tirer`, un `id` absent (`undefined`) est tiré par le moteur (`nouvel_id`).
fn lire_enveloppe_id(v: &JsValue, tirer: bool) -> R<Enveloppe> {
    let id = if tirer && get(v, "id").is_undefined() {
        Some(salon::nouvel_id().map_err(js_err)?)
    } else {
        fixe::<16>(&get(v, "id"))
    };
    let e = (|| {
        Some(Enveloppe {
            id: id?,
            // Au-delà de 2^53 − 1 : u64::MAX, que le moteur refuse (message_invalide).
            heure_ms: entier(&get(v, "heureMs"), MAX_SAFE).unwrap_or(u64::MAX),
            regle: regle_de(&get(v, "regle"))?,
            message: lire_message(&get(v, "message"))?,
        })
    })();
    e.ok_or_else(|| js_err(salon::Error::MessageInvalide))
}

fn id_js(id: &[u8]) -> JsValue {
    octets(id).into()
}

fn message_js(m: &Message) -> Object {
    let o = Object::new();
    let k = |o: &Object, k: &str| set(o, "k", k);
    match m {
        Message::Texte { x } => {
            k(&o, "texte");
            set(&o, "x", x.as_str());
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
            k(&o, "piece");
            set(&o, "r", octets(r.as_bytes()));
            set(&o, "piece", id_js(piece));
            set(&o, "palier", *palier);
            set(&o, "nom", nom.as_str());
            set(&o, "mime", mime.as_str());
            set(&o, "taille", *taille as f64);
            set(
                &o,
                "sorte",
                match sorte {
                    SortePiece::Fichier => "fichier",
                    SortePiece::Image => "image",
                    SortePiece::Video => "video",
                    SortePiece::Vocal => "vocal",
                },
            );
            set(&o, "dureeMs", duree_ms.map_or(JsValue::NULL, JsValue::from));
        }
        Message::Reaction { cible, emoji } => {
            k(&o, "reaction");
            set(&o, "cible", id_js(cible));
            set(&o, "emoji", emoji.as_str());
        }
        Message::Reponse { cible, x } => {
            k(&o, "reponse");
            set(&o, "cible", id_js(cible));
            set(&o, "x", x.as_str());
        }
        Message::Modif { cible, x } => {
            k(&o, "modif");
            set(&o, "cible", id_js(cible));
            set(&o, "x", x.as_str());
        }
        Message::Retrait { cible } => {
            k(&o, "retrait");
            set(&o, "cible", id_js(cible));
        }
        Message::Ecrit => k(&o, "ecrit"),
        Message::Activite { a } => {
            k(&o, "activite");
            set(&o, "a", a.nom());
        }
        Message::AppelPresent {
            appel,
            video,
            muet,
            masque,
        } => {
            k(&o, "appel_present");
            set(&o, "appel", id_js(appel));
            set(&o, "video", *video);
            set(&o, "muet", *muet);
            set(&o, "masque", *masque);
        }
        Message::AppelFin { appel, gratuit } => {
            k(&o, "appel_fin");
            set(&o, "appel", id_js(appel));
            set(&o, "gratuit", *gratuit);
        }
        Message::AppelSonne { appel, video, pour } => {
            k(&o, "appel_sonne");
            set(&o, "appel", id_js(appel));
            set(&o, "video", *video);
            set(
                &o,
                "pour",
                pour.iter().map(|p| JsValue::from(*p)).collect::<Array>(),
            );
        }
        Message::AppelRefus { appel, attente } => {
            k(&o, "appel_refus");
            set(&o, "appel", id_js(appel));
            set(&o, "attente", *attente);
        }
        Message::AppelSignal {
            appel,
            pour,
            sorte,
            i,
            n,
            x,
        } => {
            k(&o, "appel_signal");
            set(&o, "appel", id_js(appel));
            set(&o, "pour", *pour);
            set(&o, "sorte", sorte.nom());
            set(&o, "i", *i);
            set(&o, "n", *n);
            set(&o, "x", x.as_str());
        }
        Message::Recu { ids }
        | Message::Vu { ids }
        | Message::PieceOuverte { ids }
        | Message::PieceTelechargee { ids } => {
            k(
                &o,
                match m {
                    Message::Recu { .. } => "recu",
                    Message::Vu { .. } => "vu",
                    Message::PieceOuverte { .. } => "piece_ouverte",
                    _ => "piece_telechargee",
                },
            );
            set(&o, "ids", ids.iter().map(|i| id_js(i)).collect::<Array>());
        }
        Message::Regle { regle } => {
            k(&o, "regle");
            set(&o, "regle", *regle as u8);
        }
        Message::Profil {
            pseudo,
            couleur,
            avatar,
        } => {
            k(&o, "profil");
            set(&o, "pseudo", pseudo.as_str());
            set(&o, "couleur", *couleur);
            let a = match avatar {
                None => JsValue::NULL,
                Some(a) => {
                    let x = Object::new();
                    set(&x, "r", octets(a.r.as_bytes()));
                    set(&x, "piece", id_js(&a.piece));
                    set(&x, "palier", a.palier);
                    x.into()
                }
            };
            set(&o, "avatar", a);
        }
        Message::Depart => k(&o, "depart"),
        Message::Carnet { profils } => {
            k(&o, "carnet");
            set(&o, "p", profils_js(profils));
        }
        Message::Rotation { n, cle } => {
            k(&o, "rotation");
            set(&o, "n", *n);
            set(&o, "cle", octets(cle.as_bytes()));
        }
        Message::Inconnu { sorte, x } => {
            k(&o, "inconnu");
            set(&o, "sorte", sorte.as_str());
            if let Some(x) = x {
                set(&o, "x", x.as_str());
            }
        }
    }
    o
}

fn enveloppe_js(e: &Enveloppe) -> Object {
    let o = Object::new();
    set(&o, "id", id_js(&e.id));
    set(&o, "heureMs", e.heure_ms as f64);
    set(&o, "regle", e.regle as u8);
    set(&o, "message", message_js(&e.message));
    o
}

fn en_tete_js(e: EnTete) -> Object {
    let o = Object::new();
    set(&o, "volatile", e.volatile);
    set(&o, "regle", e.regle as u8);
    o
}

// ---------------------------------------------------------------------------------------------
// Fonctions pures : constantes, clés, trames, messages, texte, effacement
// ---------------------------------------------------------------------------------------------

/// Tailles du format (mêmes noms que `engine/vectors/salon-v4.json`).
#[wasm_bindgen(
    unchecked_return_type = "{ TAILLE_TRAME: number; TAILLE_O: number; MAX_CHARGE: number; JSON_MAX: number }"
)]
pub fn constantes() -> Object {
    let o = Object::new();
    set(&o, "TAILLE_TRAME", salon::TAILLE_TRAME as u32);
    set(&o, "TAILLE_O", salon::TAILLE_O as u32);
    set(&o, "MAX_CHARGE", salon::MAX_CHARGE as u32);
    set(&o, "JSON_MAX", salon::JSON_MAX as u32);
    o
}

/// `K_accès_s` (montrée au serveur, en-tête `X-Shh-Access`) et `V_accès_s` = SHA-256 : copies
/// que l'appelant efface.
#[wasm_bindgen(
    js_name = cleAcces,
    unchecked_return_type = "{ k: Uint8Array; v: Uint8Array }"
)]
pub fn cle_acces(k_lien: &Uint8Array) -> R<Object> {
    let l = KLien::from_slice(&secret32(k_lien)?).map_err(|_| arg())?;
    let a = salon::cle_acces(&l);
    let o = Object::new();
    set(&o, "k", octets(&a.k));
    set(&o, "v", octets(&a.v));
    Ok(o)
}

/// Clés d'un salon (`K_trame`, étiquette, `K_preuve_s`) derrière une poignée ; `free()` les efface.
#[wasm_bindgen(js_name = ClesSalon)]
pub struct JsClesSalon(salon::ClesSalon);

#[wasm_bindgen(js_class = ClesSalon)]
impl JsClesSalon {
    /// `K_preuve_s` (32 octets), montrée au serveur pour détruire le salon ; copie à effacer.
    #[wasm_bindgen(js_name = kPreuve)]
    pub fn k_preuve(&self) -> Uint8Array {
        octets(self.0.k_preuve())
    }

    /// `V_preuve_s` = SHA-256(`K_preuve_s`), donnée au serveur à la création.
    #[wasm_bindgen(js_name = vPreuve)]
    pub fn v_preuve(&self) -> Uint8Array {
        octets(&self.0.v_preuve())
    }

    /// Identifiant public du salon (16 octets).
    pub fn tag(&self) -> Uint8Array {
        octets(self.0.tag())
    }
}

/// Clés du salon tirées de `K_lien` et `K_mdp` (32 octets chacune).
#[wasm_bindgen(js_name = clesSalon)]
pub fn cles_salon(k_lien: &Uint8Array, k_mdp: &Uint8Array) -> R<JsClesSalon> {
    let l = KLien::from_slice(&secret32(k_lien)?).map_err(|_| arg())?;
    let m = KMdp::from_slice(&secret32(k_mdp)?).map_err(|_| arg())?;
    Ok(JsClesSalon(salon::cles_salon(&l, &m)))
}

/// `K_maître_s` (32 octets) de l'invitation : chez le créateur, pour le message `rotation` ;
/// SECRET, copie que l'appelant met à zéro. Jamais `K_lien`, `K_mdp` ni le mot de passe dans un
/// message : ils donnent le droit d'entrer.
#[wasm_bindgen(js_name = cleMaitre)]
pub fn cle_maitre(k_lien: &Uint8Array, k_mdp: &Uint8Array) -> R<Uint8Array> {
    let l = KLien::from_slice(&secret32(k_lien)?).map_err(|_| arg())?;
    let m = KMdp::from_slice(&secret32(k_mdp)?).map_err(|_| arg())?;
    Ok(octets(&salon::cle_maitre(&l, &m)[..]))
}

/// `J_gestion` = HKDF(`S_gestion`, « shhdrop/v2/salon/gestion-serveur ») (32 octets) : ce qui va
/// dans `X-Shh-Manage` pour toutes les routes du salon, **jamais `S_gestion`** (le serveur en
/// tirerait la clé de rôle du créateur ; spec salon v3 §15.2). SECRET, copie à effacer.
#[wasm_bindgen(js_name = jetonGestion)]
pub fn jeton_gestion(s_gestion: &Uint8Array) -> R<Uint8Array> {
    let s = gestion(s_gestion)?;
    Ok(octets(&salon::jeton_gestion(&s)[..]))
}

/// Clé publique de rôle (Ed25519, 32 octets) tirée de `S_gestion` : la clé d'identité du
/// créateur dans le groupe (son code de vérification : `codeVerification`). Publique.
#[wasm_bindgen(js_name = clePubliqueRole)]
pub fn cle_publique_role(s_gestion: &Uint8Array) -> R<Uint8Array> {
    let s = gestion(s_gestion)?;
    Ok(octets(&salon::cle_publique_role(&s)))
}

/// `S_gestion` (32 octets) venu de JavaScript, dans un tampon effacé.
fn gestion(a: &Uint8Array) -> R<Zeroizing<[u8; 32]>> {
    let v = secret32(a)?;
    let mut s = Zeroizing::new([0u8; 32]);
    s.copy_from_slice(&v);
    Ok(s)
}

/// Clés du salon tirées de `K_maître_s` seule (reçue dans un message `rotation`, ou gardée par
/// la preuve de membre) : les mêmes que `clesSalon` pour la même invitation.
#[wasm_bindgen(js_name = clesDepuisMaitre)]
pub fn cles_depuis_maitre(k_maitre: &Uint8Array) -> R<JsClesSalon> {
    let k = secret32(k_maitre)?;
    let mut m = Zeroizing::new([0u8; 32]);
    m.copy_from_slice(&k);
    Ok(JsClesSalon(salon::cles_depuis_maitre(&m)))
}

fn lire_en_tete_js(v: &JsValue) -> R<EnTete> {
    let volatile = get(v, "volatile").as_bool().ok_or_else(arg)?;
    let regle = regle_de(&get(v, "regle")).ok_or_else(arg)?;
    Ok(EnTete { volatile, regle })
}

/// Trame de 4 140 octets ; le nonce (24 octets) est tiré par le moteur (`crypto.getRandomValues`).
/// Les trames du groupe se font par `Salon` (en-tête tiré du contenu).
#[wasm_bindgen]
pub fn sceller(
    cles: &JsClesSalon,
    #[wasm_bindgen(unchecked_param_type = "EnTete")] en_tete: &JsValue,
    charge: &Uint8Array,
) -> R<Uint8Array> {
    let en_tete = lire_en_tete_js(en_tete)?;
    let charge = Zeroizing::new(charge.to_vec());
    let t = salon::sceller(&cles.0, en_tete, &charge).map_err(js_err)?;
    Ok(octets(&t))
}

/// L'en-tête dit-il ce que dit le contenu (`engine/salon/src/trame.rs`, `en_tete_coherent`) ?
/// `enveloppe` : `null` pour un message de contrôle MLS (Commit, Welcome, KeyPackage). Écart :
/// `message_invalide`. `Salon.recevoirTrame` le fait déjà ; exposé pour les vecteurs.
#[wasm_bindgen(js_name = enTeteCoherent)]
pub fn en_tete_coherent(
    #[wasm_bindgen(unchecked_param_type = "EnTete")] en_tete: &JsValue,
    #[wasm_bindgen(unchecked_param_type = "Enveloppe | null")] enveloppe: &JsValue,
) -> R<()> {
    let et = lire_en_tete_js(en_tete)?;
    let e = if enveloppe.is_null() {
        None
    } else {
        Some(lire_enveloppe(enveloppe)?)
    };
    salon::en_tete_coherent(et, e.as_ref()).map_err(js_err)
}

/// Ouvre une trame : `{ volatile, regle, charge }` ; tout échec est `trame_corrompue`.
#[wasm_bindgen(unchecked_return_type = "EnTete & { charge: Uint8Array }")]
pub fn ouvrir(cles: &JsClesSalon, trame: &[u8]) -> R<Object> {
    let (e, charge) = salon::ouvrir(&cles.0, trame).map_err(js_err)?;
    let o = en_tete_js(e);
    set(&o, "charge", octets(&charge));
    Ok(o)
}

/// En-tête lu sans clé (ce que lit le serveur).
#[wasm_bindgen(js_name = lireEnTete, unchecked_return_type = "EnTete")]
pub fn lire_en_tete(trame: &[u8]) -> R<Object> {
    salon::lire_en_tete(trame).map(en_tete_js).map_err(js_err)
}

/// Charge utile JSON d'une enveloppe (textes déjà nettoyés, sinon `message_invalide`).
#[wasm_bindgen]
pub fn encoder(#[wasm_bindgen(unchecked_param_type = "Enveloppe")] e: &JsValue) -> R<Uint8Array> {
    let e = lire_enveloppe(e)?;
    salon::encoder(&e).map(|b| octets(&b)).map_err(js_err)
}

/// Lit une charge utile (sorte inconnue : `{ k: "inconnu", sorte }`, sans erreur).
#[wasm_bindgen(unchecked_return_type = "Enveloppe")]
pub fn decoder(octets_json: &Uint8Array) -> R<Object> {
    salon::decoder(&Zeroizing::new(octets_json.to_vec()))
        .map(|e| enveloppe_js(&e))
        .map_err(js_err)
}

/// Message qui ne se range pas dans l'historique (bit volatil de l'en-tête de sa trame).
#[wasm_bindgen(js_name = estVolatile)]
pub fn est_volatile(#[wasm_bindgen(unchecked_param_type = "Message")] m: &JsValue) -> R<bool> {
    let m = lire_message(m).ok_or_else(|| js_err(salon::Error::MessageInvalide))?;
    Ok(salon::est_volatile(&m))
}

#[wasm_bindgen(js_name = nettoyerTexte)]
pub fn nettoyer_texte(s: &str) -> R<String> {
    salon::nettoyer_texte(s).map_err(js_err)
}

/// Texte d'un message à envoyer : nettoyé, blancs rognés en tête et en fin (CONV-20).
#[wasm_bindgen(js_name = preparerTexte)]
pub fn preparer_texte(s: &str) -> R<String> {
    salon::preparer_texte(s).map_err(js_err)
}

/// Nom de fichier d'une pièce, sous la forme qu'exige l'encodeur.
#[wasm_bindgen(js_name = nettoyerNom)]
pub fn nettoyer_nom(s: &str) -> String {
    salon::nettoyer_nom(s)
}

/// Nom du salon (D42-69) : 1 à 40 points de code après nettoyage (règle du nom d'un partage),
/// sinon `nom_salon_invalide`.
#[wasm_bindgen(js_name = nettoyerNomSalon)]
pub fn nettoyer_nom_salon(s: &str) -> R<String> {
    salon::nettoyer_nom_salon(s).map_err(js_err)
}

#[wasm_bindgen(js_name = verifierPseudo)]
pub fn verifier_pseudo(s: &str) -> R<String> {
    salon::verifier_pseudo(s).map_err(js_err)
}

/// Clé d'unicité d'un pseudonyme déjà vérifié (sosies confondus) : c'est aussi le `p_canon` du
/// compte (`shhdrop_core::compte::pseudo_canon`, même fonction).
#[wasm_bindgen(js_name = cleUnicite)]
pub fn cle_unicite(s: &str) -> String {
    salon::cle_unicite(s)
}

// Pseudo du compte (conception compte v2 §21.5) : exposé ici et non par le moteur des partages
// (`shhdrop-wasm`), chargé sur toutes les pages de partage, pour ne pas y mettre les tables
// Unicode de la règle du pseudo (+50 Ko en brotli, mesuré le 14 novembre) ; ce module les a déjà.
// Même règle que `verifierPseudo` (`shhdrop_core::texte`), avec l'erreur détaillée.

/// Codes écrits ici plutôt que par `Error::message`, qui lierait au module la table de tous les
/// messages du moteur des partages (plafond du salon, web/scripts/check-dist.mjs) : les deux
/// seules erreurs de la règle du pseudo (engine/core/src/texte.rs).
fn erreur_pseudo(e: shhdrop_core::Error) -> JsValue {
    JsError::new(match e {
        shhdrop_core::Error::PseudoLongueur => "pseudo_longueur",
        _ => "pseudo_caracteres",
    })
    .into()
}

/// Pseudo nettoyé, ou `pseudo_longueur`, `pseudo_caracteres`.
#[wasm_bindgen(js_name = pseudoValide)]
pub fn pseudo_valide(s: &str) -> R<String> {
    shhdrop_core::texte::pseudo_valide(s).map_err(erreur_pseudo)
}

/// `pseudoValide` pour un pseudo de compte choisi maintenant : sans `-` (D42-159).
#[wasm_bindgen(js_name = pseudoNouveau)]
pub fn pseudo_nouveau(s: &str) -> R<String> {
    shhdrop_core::texte::pseudo_nouveau(s).map_err(erreur_pseudo)
}

/// Pseudonyme de SALON (accents latins permis, n° 27 du 6 décembre) : même règle que
/// `verifierPseudo`, avec l'erreur détaillée de `pseudoValide`.
#[wasm_bindgen(js_name = pseudoSalonValide)]
pub fn pseudo_salon_valide(s: &str) -> R<String> {
    shhdrop_core::texte::pseudo_salon_valide(s).map_err(erreur_pseudo)
}

/// Pseudonyme de salon sans ses accents (« Chloé » → « Chloe ») : la forme comparée aux pseudos
/// de compte (A-Z, a-z, 0-9, `-`, `_`), qui ont la même clé.
#[wasm_bindgen(js_name = pseudoSansAccents)]
pub fn pseudo_sans_accents(s: &str) -> String {
    shhdrop_core::texte::sans_accents(s)
}

/// Vrai si la clé d'unicité (`cleUnicite`) est celle d'un nom réservé dans un salon : liste du
/// compte, plus « Createur », « Creator », « System », « ParticipantN » (SALON-ACCES-15).
#[wasm_bindgen(js_name = pseudoReserveSalon)]
pub fn pseudo_reserve_salon(cle: &str) -> bool {
    salon::pseudo_reserve_salon(cle)
}

/// Vrai si la forme canonique (`cleUnicite`) est celle d'un pseudo réservé.
#[wasm_bindgen(js_name = pseudoReserve)]
pub fn pseudo_reserve(canon: &str) -> bool {
    shhdrop_core::compte::pseudo_reserve(canon)
}

/// Code de vérification d'une clé publique Ed25519 (32 octets).
#[wasm_bindgen(js_name = codeVerification)]
pub fn code_verification(cle: &[u8]) -> R<String> {
    let c: &[u8; 32] = cle.try_into().map_err(|_| arg())?;
    Ok(salon::code_verification(c))
}

/// État d'un message à l'écran (`engine/salon/src/effacement.rs`) : `vu_par_moi_ms`, instant
/// (horloge de cet appareil) où cet appareil l'a vu ; `efface_par_serveur`, `0x0E` reçu (fait
/// foi pour les règles 1 à 3) ; instants en millisecondes, en `bigint` (la couche TypeScript les
/// vérifie : web/src/salon/engine.ts).
#[wasm_bindgen(js_name = etatEffacement, unchecked_return_type = "EtatEffacementBrut")]
pub fn etat_effacement(
    regle: f64,
    maintenant_ms: u64,
    vu_par_moi_ms: Option<u64>,
    efface_par_serveur: bool,
) -> R<Object> {
    let regle = regle_de(&JsValue::from_f64(regle)).ok_or_else(arg)?;
    let o = Object::new();
    match salon::etat(regle, maintenant_ms, vu_par_moi_ms, efface_par_serveur) {
        Etat::Visible => set(&o, "etat", "visible"),
        Etat::Rebours { fin_ms } => {
            set(&o, "etat", "rebours");
            set(&o, "finMs", JsValue::from(fin_ms));
        }
        Etat::Efface => set(&o, "etat", "efface"),
    }
    Ok(o)
}

// ---------------------------------------------------------------------------------------------
// Groupe MLS
// ---------------------------------------------------------------------------------------------

/// Profils signés → tableau JavaScript (`ProfilSigne[]`).
fn profils_js(profils: &[ProfilSigne]) -> Array {
    profils
        .iter()
        .map(|p| {
            let x = Object::new();
            set(&x, "siege", p.siege);
            set(&x, "pseudo", p.pseudo.as_str());
            set(&x, "couleur", p.couleur);
            set(&x, "sig", octets(&p.sig));
            JsValue::from(x)
        })
        .collect()
}

/// `R_d` venu de JavaScript : entier sûr (`Number.isSafeInteger`), sinon `argument_invalide`.
fn rang(x: f64) -> R<u64> {
    entier(&JsValue::from_f64(x), MAX_SAFE).ok_or_else(arg)
}

// ---------------------------------------------------------------------------------------------
// Salon à entrée libre (conception 2026-12-08, D42-113) : fonctions pures (vecteurs communs)
// ---------------------------------------------------------------------------------------------

/// Clé publique de retour (1 216 octets) tirée de la graine de retour (32 octets, SECRET).
#[wasm_bindgen(js_name = cleRetour)]
pub fn cle_retour(graine: &Uint8Array) -> R<Uint8Array> {
    let g = gestion(graine)?;
    salon::cle_retour(&g).map(|c| octets(&c)).map_err(js_err)
}

/// Ouvre une description (vecteurs communs ; l'entrée passe par `Salon.entrerParDescription`) :
/// GroupInfo et carnet, sinon `description_invalide`.
#[wasm_bindgen(
    js_name = ouvrirDescription,
    unchecked_return_type = "{ groupInfo: Uint8Array; carnet: Uint8Array }"
)]
pub fn ouvrir_description(cles: &JsClesSalon, r_d: f64, blob: &[u8]) -> R<Object> {
    let d = salon::ouvrir_description(cles.0.k_desc(), cles.0.tag(), rang(r_d)?, blob)
        .map_err(js_err)?;
    let o = Object::new();
    set(&o, "groupInfo", octets(&d.group_info));
    set(&o, "carnet", octets(&d.carnet));
    Ok(o)
}

/// Lit un carnet binaire (vecteurs communs), sinon `description_invalide`.
#[wasm_bindgen(js_name = decoderCarnet, unchecked_return_type = "ProfilSigne[]")]
pub fn decoder_carnet(c: &[u8]) -> R<Array> {
    salon::decoder_carnet(c)
        .map(|p| profils_js(&p))
        .map_err(js_err)
}

/// Ouvre un colis (vecteurs communs ; dans le salon : `Salon.ouvrirColis`) : `K_maître_s'`
/// (SECRET, copie à effacer), sinon `colis_invalide`.
#[wasm_bindgen(js_name = ouvrirColis)]
pub fn ouvrir_colis(
    graine: &Uint8Array,
    #[wasm_bindgen(unchecked_param_type = "Uint8Array")] cle_role: &JsValue,
    siege: f64,
    n: f64,
    colis: &[u8],
) -> R<Uint8Array> {
    let g = gestion(graine)?;
    let role = fixe::<32>(cle_role).ok_or_else(arg)?;
    let n = entier(&JsValue::from_f64(n), u32::MAX.into()).ok_or_else(arg)? as u32;
    salon::ouvrir_colis(&g, &role, self::siege(siege)?, n, colis)
        .map(|k| octets(&k[..]))
        .map_err(js_err)
}

fn nonce_arrivee(a: &JsValue) -> R<[u8; 16]> {
    fixe::<16>(a).ok_or_else(arg)
}

fn evenement_js(ev: Evenement) -> Object {
    let o = Object::new();
    match ev {
        Evenement::Message {
            de_siege,
            epoque,
            enveloppe,
        } => {
            set(&o, "type", "message");
            set(&o, "deSiege", de_siege);
            set(&o, "epoque", epoque as f64);
            set(&o, "enveloppe", enveloppe_js(&enveloppe));
        }
        Evenement::Membres {
            ajoutes,
            retires,
            createur_revenu,
        } => {
            set(&o, "type", "membres");
            set(&o, "ajoutes", sieges(&ajoutes));
            set(&o, "retires", sieges(&retires));
            set(&o, "createurRevenu", createur_revenu);
        }
        Evenement::CommitPerdu {
            ajoutes,
            retires,
            createur_revenu,
        } => {
            set(&o, "type", "commitPerdu");
            set(&o, "ajoutes", sieges(&ajoutes));
            set(&o, "retires", sieges(&retires));
            set(&o, "createurRevenu", createur_revenu);
        }
        Evenement::CommitAccepte {
            welcome,
            createur_revenu,
        } => {
            set(&o, "type", "commitAccepte");
            set(&o, "createurRevenu", createur_revenu);
            set(
                &o,
                "welcome",
                welcome.map_or(JsValue::NULL, |w| trames(&w).into()),
            );
        }
        Evenement::RotationAcceptee { n } => {
            set(&o, "type", "rotationAcceptee");
            set(&o, "n", n);
        }
        Evenement::RotationARenvoyer { n } => {
            set(&o, "type", "rotationARenvoyer");
            set(&o, "n", n);
        }
        Evenement::KeyPackage { octets: kp } => {
            set(&o, "type", "keyPackage");
            set(&o, "octets", octets(&kp));
        }
        Evenement::Entree { rejoues } => {
            set(&o, "type", "entree");
            let a: Array = rejoues
                .into_iter()
                .map(|(seq, r)| {
                    let x = Object::new();
                    set(&x, "seq", seq as f64);
                    match r {
                        Ok(ev) => set(&x, "evenement", evenement_js(ev)),
                        Err(e) => set(&x, "erreur", e.to_string()),
                    }
                    JsValue::from(x)
                })
                .collect();
            set(&o, "rejoues", a);
        }
        Evenement::Ignore => set(&o, "type", "ignore"),
    }
    o
}

/// Un participant du salon et son état MLS (engine/salon/src/groupe.rs : contrat de l'appelant
/// sur les annonces du serveur et l'ordre `seq`). `free()` efface l'état et la clé privée.
#[wasm_bindgen(js_name = Salon)]
pub struct JsSalon(salon::Salon);

#[wasm_bindgen(js_class = Salon)]
impl JsSalon {
    /// Nouveau participant au siège donné par le serveur. `s_gestion` (32 octets, le secret du
    /// lien de gestion) : identité du créateur, la clé de rôle tirée de lui (même clé, même code
    /// de vérification à chaque retour) ; sans lui, identité éphémère neuve (membre ordinaire).
    /// `createur` : il crée le groupe (`s_gestion` exigé, sinon `argument_invalide`) ; sinon il
    /// publie la trame de `keyPackage` et passe toutes les trames à `recevoirTrame` : son Welcome
    /// le fait entrer (`entree`). Un créateur qui revient (rechargement, « Quitter » puis
    /// retour, autre appareil) passe `s_gestion` avec `createur = false` : son rôle est rendu
    /// dès le Commit qui l'ajoute (`createurRevenu`). `nom` (déjà nettoyé : `nettoyerNomSalon`,
    /// sinon `nom_salon_invalide`) : nom du salon mis dans le groupe que fonde le créateur
    /// (D42-69) ; ignoré si `createur` est faux.
    pub fn creer(
        siege: f64,
        #[wasm_bindgen(unchecked_param_type = "Uint8Array")] nonce_arrivee: &JsValue,
        cles: &JsClesSalon,
        createur: bool,
        s_gestion: Option<Uint8Array>,
        nom: Option<String>,
    ) -> R<JsSalon> {
        let siege = self::siege(siege)?;
        let nonce = self::nonce_arrivee(nonce_arrivee)?;
        let identite = match s_gestion {
            Some(s) => salon::identite_createur(siege, nonce, &*gestion(&s)?),
            None if createur => return Err(arg()),
            None => salon::nouvelle_identite(siege, nonce),
        }
        .map_err(js_err)?;
        salon::Salon::creer_avec_nom(identite, &cles.0, createur, nom.as_deref())
            .map(JsSalon)
            .map_err(js_err)
    }

    /// Trame du KeyPackage à publier à l'arrivée.
    #[wasm_bindgen(js_name = keyPackage)]
    pub fn key_package(&mut self, cles: &JsClesSalon) -> R<Uint8Array> {
        self.0
            .key_package(&cles.0)
            .map(|t| octets(&t))
            .map_err(js_err)
    }

    /// Trames du Commit d'ajout (à envoyer dans l'ordre, à la suite) ; `keyPackage` : les
    /// octets d'un événement `keyPackage` (le Welcome vient à l'écho gagnant, `commitAccepte`,
    /// en trames).
    #[wasm_bindgen(unchecked_return_type = "Uint8Array[]")]
    pub fn ajouter(&mut self, cles: &JsClesSalon, key_package: &[u8]) -> R<Array> {
        self.0
            .ajouter(&cles.0, key_package)
            .map(|t| trames(&t))
            .map_err(js_err)
    }

    /// Trames d'un seul Commit qui ajoute plusieurs arrivants (1 à 4 KeyPackages de sièges
    /// distincts, octets d'événements `keyPackage` ; D42-50). Un seul refusé refuse tout
    /// (`deja_membre`, `commit_refuse`, `mls_invalide`…) : l'appelant reprend alors un par un.
    #[wasm_bindgen(js_name = ajouterPlusieurs, unchecked_return_type = "Uint8Array[]")]
    pub fn ajouter_plusieurs(
        &mut self,
        cles: &JsClesSalon,
        #[wasm_bindgen(unchecked_param_type = "Uint8Array[]")] key_packages: &Array,
    ) -> R<Array> {
        let kps: Vec<Vec<u8>> = key_packages
            .iter()
            .map(|v| v.dyn_into::<Uint8Array>().map(|a| a.to_vec()))
            .collect::<core::result::Result<_, _>>()
            .map_err(|_| js_err(salon::Error::MlsInvalide))?;
        let refs: Vec<&[u8]> = kps.iter().map(|k| &k[..]).collect();
        self.0
            .ajouter_plusieurs(&cles.0, &refs)
            .map(|t| trames(&t))
            .map_err(js_err)
    }

    /// Trames du Commit qui retire le siège.
    #[wasm_bindgen(unchecked_return_type = "Uint8Array[]")]
    pub fn retirer(&mut self, cles: &JsClesSalon, siege: f64) -> R<Array> {
        let s = self::siege(siege)?;
        self.0
            .retirer(&cles.0, s)
            .map(|t| trames(&t))
            .map_err(js_err)
    }

    /// Trames du Commit de renouvellement (toutes les 100 trames envoyées et toutes les heures).
    #[wasm_bindgen(unchecked_return_type = "Uint8Array[]")]
    pub fn renouveler(&mut self, cles: &JsClesSalon) -> R<Array> {
        self.0
            .renouveler(&cles.0)
            .map(|t| trames(&t))
            .map_err(js_err)
    }

    /// Trames du Commit qui nomme ou renomme le salon (D42-69) : créateur seulement
    /// (`commit_refuse`), nom déjà nettoyé (`nom_salon_invalide`) ; liste vide si c'est déjà le
    /// nom du salon. En attente de son écho comme tout Commit (`commitAccepte`) ; à rejouer s'il
    /// perd (`commitPerdu`).
    #[wasm_bindgen(unchecked_return_type = "Uint8Array[]")]
    pub fn renommer(&mut self, cles: &JsClesSalon, nom: &str) -> R<Array> {
        self.0
            .renommer(&cles.0, nom)
            .map(|t| trames(&t))
            .map_err(js_err)
    }

    /// Nom du salon à l'époque courante (D42-69), ou `undefined`.
    pub fn nom(&self) -> Option<String> {
        self.0.nom()
    }

    /// Trame d'une enveloppe (en-tête tiré du contenu) et son identifiant (tiré par le moteur si
    /// `id` manque). Refus : `commit_en_cours` (un Commit de ce membre attend son écho),
    /// `retrait_en_attente` (un siège parti ou exclu est encore dans l'arbre : `aRetirer`,
    /// `retirer`), `rotation_refusee` (message `rotation` d'un autre que le créateur, d'un
    /// numéro qui n'est pas celui du dernier `marquerExclu` ou qui a déjà servi, ou tant que la
    /// rotation précédente attend son écho). L'écho d'une rotation envoyée rend
    /// `rotationAcceptee` ou `rotationARenvoyer`.
    #[wasm_bindgen(unchecked_return_type = "{ trame: Uint8Array; id: Uint8Array }")]
    pub fn envoyer(
        &mut self,
        cles: &JsClesSalon,
        #[wasm_bindgen(unchecked_param_type = "EnveloppeEnvoi")] e: &JsValue,
    ) -> R<Object> {
        let e = lire_enveloppe_id(e, true)?;
        let t = self.0.envoyer(&cles.0, &e).map_err(js_err)?;
        let o = Object::new();
        set(&o, "trame", octets(&t));
        set(&o, "id", id_js(&e.id));
        Ok(o)
    }

    /// Trame rangée au rang `seq` (entier sûr), envoyée par `siegeEmetteur` (attesté par le
    /// serveur) ; à appeler pour chaque trame, en attente d'entrer comprise.
    #[wasm_bindgen(js_name = recevoirTrame, unchecked_return_type = "Evenement")]
    pub fn recevoir_trame(
        &mut self,
        cles: &JsClesSalon,
        trame: &[u8],
        seq: f64,
        siege_emetteur: f64,
    ) -> R<Object> {
        let seq = entier(&JsValue::from_f64(seq), MAX_SAFE).ok_or_else(arg)?;
        let de = self::siege(siege_emetteur)?;
        self.0
            .recevoir_trame(&cles.0, trame, seq, de)
            .map(evenement_js)
            .map_err(js_err)
    }

    /// Arrivée (0x02) ou reprise (0x0A) annoncée par le serveur.
    pub fn annoncer(
        &mut self,
        siege: f64,
        #[wasm_bindgen(unchecked_param_type = "Uint8Array")] nonce_arrivee: &JsValue,
    ) -> R<()> {
        let s = self::siege(siege)?;
        let n = self::nonce_arrivee(nonce_arrivee)?;
        self.0.annoncer(s, n);
        Ok(())
    }

    /// Liste complète des sièges occupés, donnée à l'accueil du WebSocket.
    #[wasm_bindgen(js_name = remplacerAnnonces)]
    pub fn remplacer_annonces(
        &mut self,
        createur_siege: f64,
        #[wasm_bindgen(unchecked_param_type = "Annonce[]")] liste: &JsValue,
    ) -> R<()> {
        let c = self::siege(createur_siege)?;
        if !Array::is_array(liste) {
            return Err(arg());
        }
        let a: &Array = liste.unchecked_ref();
        if a.length() > 256 {
            return Err(arg());
        }
        let l = a
            .iter()
            .map(|x| {
                let s = get(&x, "siege").as_f64().ok_or_else(arg)?;
                Ok((self::siege(s)?, self::nonce_arrivee(&get(&x, "nonce"))?))
            })
            .collect::<R<Vec<_>>>()?;
        self.0.remplacer_annonces(c, &l);
        Ok(())
    }

    /// Siège annoncé parti (0x03). Pour un 0x09 : `marquerExclu`.
    #[wasm_bindgen(js_name = marquerParti)]
    pub fn marquer_parti(&mut self, siege: f64) -> R<()> {
        let s = self::siege(siege)?;
        self.0.marquer_parti(s);
        Ok(())
    }

    /// Exclusion ou rotation de l'invitation annoncée par le serveur (0x09) : siège exclu
    /// (`undefined` pour le siège `0xFF`, nouveau lien sans exclu) et numéro `r` (entier de 0 à
    /// 2^32 − 1). Un message `rotation` n'est envoyé et accepté que si son `n` est ce numéro.
    #[wasm_bindgen(js_name = marquerExclu)]
    pub fn marquer_exclu(&mut self, siege: Option<f64>, r: f64) -> R<()> {
        let s = siege.map(self::siege).transpose()?;
        let r = entier(&JsValue::from_f64(r), u64::from(u32::MAX)).ok_or_else(arg)? as u32;
        self.0.marquer_exclu(s, r);
        Ok(())
    }

    #[wasm_bindgen(js_name = abandonnerCommit)]
    pub fn abandonner_commit(&mut self) -> R<()> {
        self.0.abandonner_commit().map_err(js_err)
    }

    /// Clé SFrame de l'époque (32 octets) : SECRET, copie que l'appelant met à zéro après usage.
    /// Mêmes refus qu'`envoyer` : `commit_en_cours`, `retrait_en_attente`, `non_membre`.
    #[wasm_bindgen(js_name = exporterSframe)]
    pub fn exporter_sframe(&self) -> R<Uint8Array> {
        self.0
            .exporter_sframe()
            .map(|k| octets(&k[..]))
            .map_err(js_err)
    }

    /// Code de vérification du siège (5 groupes de 5 chiffres).
    pub fn empreinte(&self, siege: f64) -> R<String> {
        let s = self::siege(siege)?;
        self.0.empreinte(s).map_err(js_err)
    }

    /// Code du salon, le même chez tous les membres (5 groupes de 5 chiffres).
    #[wasm_bindgen(js_name = codeSalon)]
    pub fn code_salon(&self) -> R<String> {
        self.0.code_salon().map_err(js_err)
    }

    /// Sièges des membres, en ordre croissant (vide hors du groupe).
    #[wasm_bindgen(unchecked_return_type = "number[]")]
    pub fn membres(&self) -> Array {
        sieges(&self.0.membres())
    }

    /// Époque MLS (`undefined` hors du groupe).
    pub fn epoque(&self) -> Option<f64> {
        self.0.epoque().map(|e| e as f64)
    }

    /// Sièges des feuilles parties (0x03) ou exclues (0x09) encore dans l'arbre, en ordre
    /// croissant (suivi par arrivée : une nouvelle annonce sur le siège n'efface rien ; l'ancienne
    /// feuille d'une reprise, 0x0A, y figure jusqu'au Commit qui la remplace) : tant
    /// qu'il en reste, `envoyer` est refusé (`retrait_en_attente`) et tout Commit doit les
    /// retirer ; tout membre les retire (`retirer` de l'un les retire tous).
    #[wasm_bindgen(js_name = aRetirer, unchecked_return_type = "number[]")]
    pub fn a_retirer(&self) -> Array {
        sieges(&self.0.a_retirer())
    }

    /// État de ce membre à garder sur l'appareil (décision du propriétaire du 6 décembre,
    /// campagne d'essais, n° 5) : SECRET (clés MLS et clé privée de signature), à chiffrer
    /// aussitôt par une clé non extractible et à mettre à zéro après. Refus : `non_membre`,
    /// `commit_en_cours` (un Commit ou une rotation de ce membre attend son écho : réessayer
    /// après l'écho).
    pub fn exporter(&self) -> R<Uint8Array> {
        self.0.exporter().map(|o| octets(&o)).map_err(js_err)
    }

    /// Relit un état gardé (`exporter`) sous les clés du salon : même siège, même identité, même
    /// époque. Refus : `etat_illisible` (abîmé, d'une autre version, d'autres clés). L'état relu
    /// ne chiffre rien à son époque (`commit_en_cours`) tant qu'un Commit n'a pas eu lieu :
    /// après le rattrapage, `renouvellementRequis()` dit d'envoyer `renouveler`.
    pub fn importer(etat: &Uint8Array, cles: &JsClesSalon) -> R<JsSalon> {
        salon::Salon::importer(&Zeroizing::new(etat.to_vec()), &cles.0)
            .map(JsSalon)
            .map_err(js_err)
    }

    /// Vrai pour un état relu tant qu'aucun Commit ne l'a fait changer d'époque.
    #[wasm_bindgen(js_name = renouvellementRequis)]
    pub fn renouvellement_requis(&self) -> bool {
        self.0.renouvellement_requis()
    }

    /// Signature (64 octets) de son profil pour un carnet : pseudonyme déjà vérifié
    /// (`verifierPseudo`), couleur 0 à 9 (`message_invalide` sinon). Liée au salon, au siège et à
    /// son arrivée : une reprise du siège l'annule.
    #[wasm_bindgen(js_name = signerProfil)]
    pub fn signer_profil(&self, pseudo: &str, couleur: f64) -> R<Uint8Array> {
        let c = entier(&JsValue::from_f64(couleur), 255).ok_or_else(arg)? as u8;
        self.0
            .signer_profil(pseudo, c)
            .map(|s| octets(&s))
            .map_err(js_err)
    }

    /// Refonde le salon sous d'autres clés (rotation de l'invitation) : cette poignée est
    /// consommée (son état MLS est effacé), la nouvelle garde l'identité (même code de
    /// vérification), les annonces et le dernier rang vu. Le créateur recrée le groupe ; les
    /// autres publient un nouveau `keyPackage` et attendent leur Welcome. Les clés d'identité de
    /// l'ancien groupe sont gardées : un siège connu ne revient qu'avec la même clé, et l'on
    /// n'entre que dans le groupe du créateur connu. Chez le créateur : à `rotationAcceptee`.
    pub fn refonder(self, cles: &JsClesSalon) -> R<JsSalon> {
        self.0.refonder(&cles.0).map(JsSalon).map_err(js_err)
    }

    // --- Salon à entrée libre (conception 2026-12-08, D42-113) ---

    /// Groupe v4 (entrée par la description) ?
    #[wasm_bindgen(js_name = estV4)]
    pub fn est_v4(&self) -> bool {
        self.0.est_v4()
    }

    /// Description à déposer (`PUT /api/rooms/description`) : `rD` (dernier rang traité, lié à
    /// son AEAD) et le blob de 65 536 octets ; `profils` : carnet (seuls les profils signés par
    /// la feuille actuelle de leur siège sont gardés). Refus : `non_membre` (hors du groupe ou
    /// groupe v3), `commit_en_cours`, `rotation_refusee` (rotation annoncée pas encore adoptée),
    /// `trop_grand`.
    #[wasm_bindgen(unchecked_return_type = "{ rD: number; blob: Uint8Array }")]
    pub fn description(
        &self,
        cles: &JsClesSalon,
        #[wasm_bindgen(unchecked_param_type = "ProfilSigne[]")] profils: &JsValue,
    ) -> R<Object> {
        let p = profils_lus(profils).ok_or_else(arg)?;
        let (r_d, d) = self.0.description(&cles.0, &p).map_err(js_err)?;
        let o = Object::new();
        set(&o, "rD", r_d as f64);
        set(&o, "blob", octets(&d));
        Ok(o)
    }

    /// Entre par la description lue (`GET /api/rooms/description`) : trames de l'external
    /// commit, à envoyer dans l'ordre. Le groupe reste provisoire jusqu'à l'écho
    /// (`recevoirTrame` rend `entree`, ou l'erreur `entree_perdue` : relire la description,
    /// recommencer). Contrat : `remplacerAnnonces` déjà fait, toutes les trames depuis `rD`
    /// passées à `recevoirTrame`. Refus : `deja_membre`, `commit_en_cours`, `attente_pleine`,
    /// `description_invalide`.
    #[wasm_bindgen(js_name = entrerParDescription, unchecked_return_type = "Uint8Array[]")]
    pub fn entrer_par_description(
        &mut self,
        cles: &JsClesSalon,
        r_d: f64,
        blob: &[u8],
    ) -> R<Array> {
        self.0
            .entrer_par_description(&cles.0, rang(r_d)?, blob)
            .map(|t| trames(&t))
            .map_err(js_err)
    }

    /// Une entrée par external commit attend-elle son écho ?
    #[wasm_bindgen(js_name = entreeEnCours)]
    pub fn entree_en_cours(&self) -> bool {
        self.0.entree_en_cours()
    }

    /// Profils du carnet de la description par laquelle nous sommes entrés (vidés à la lecture).
    #[wasm_bindgen(js_name = profilsEntree, unchecked_return_type = "ProfilSigne[]")]
    pub fn profils_entree(&mut self) -> Array {
        profils_js(&self.0.profils_entree())
    }

    /// Corps de `PUT /api/rooms/return-key` : clé publique de retour (1 216) ‖ clé de notre
    /// feuille (32) ‖ signature de la feuille (64), 1 312 octets. `graine` : 32 octets, SECRET.
    #[wasm_bindgen(js_name = cleRetourSignee)]
    pub fn cle_retour_signee(&self, graine: &Uint8Array) -> R<Uint8Array> {
        let g = gestion(graine)?;
        let (cle, sig) = self.0.cle_retour_signee(&g).map_err(js_err)?;
        let mut b = cle;
        b.extend_from_slice(self.0.cle_publique_feuille());
        b.extend_from_slice(&sig);
        Ok(octets(&b))
    }

    /// Colis de rotation (créateur) pour le titulaire `(siege, nonce)` dont la clé de retour
    /// publiée est `corps` (1 312 octets, `GET /api/rooms/return-keys`) ; `exclu` : siège exclu
    /// par cette rotation (jamais servi) ; `n` : `r` de la rotation ; `kMaitre` : `K_maître_s'`
    /// (SECRET). Refus : `commit_refuse`, `colis_invalide`.
    #[allow(clippy::too_many_arguments)]
    pub fn colis(
        &self,
        exclu: Option<f64>,
        siege: f64,
        #[wasm_bindgen(unchecked_param_type = "Uint8Array")] nonce: &JsValue,
        corps: &[u8],
        n: f64,
        k_maitre: &Uint8Array,
    ) -> R<Uint8Array> {
        let exclu = exclu.map(self::siege).transpose()?;
        let nonce = self::nonce_arrivee(nonce)?;
        if corps.len() != salon::TAILLE_CLE_RETOUR + 32 + salon::TAILLE_SIGNATURE {
            return Err(js_err(salon::Error::ColisInvalide));
        }
        let (cle, reste) = corps.split_at(salon::TAILLE_CLE_RETOUR);
        let (feuille, sig) = reste.split_at(32);
        let n = entier(&JsValue::from_f64(n), u32::MAX.into()).ok_or_else(arg)? as u32;
        let k = gestion(k_maitre)?;
        self.0
            .colis(exclu, self::siege(siege)?, &nonce, cle, feuille, sig, n, &k)
            .map(|c| octets(&c))
            .map_err(js_err)
    }

    /// Ouvre notre colis (`GET /api/rooms/parcel`) : `n` et `K_maître_s'` (SECRET, à passer à
    /// `clesDepuisMaitre` puis à mettre à zéro). Refus : `colis_invalide`.
    #[wasm_bindgen(js_name = ouvrirColis, unchecked_return_type = "{ n: number; kMaitre: Uint8Array }")]
    pub fn ouvrir_colis(&self, graine: &Uint8Array, colis: &[u8]) -> R<Object> {
        let g = gestion(graine)?;
        let (n, k) = self.0.ouvrir_colis(&g, colis).map_err(js_err)?;
        let o = Object::new();
        set(&o, "n", n);
        set(&o, "kMaitre", octets(&k[..]));
        Ok(o)
    }

    /// Passe à la nouvelle invitation après un colis ouvert (numéro `n`) : cette poignée est
    /// consommée ; la nouvelle, même identité, attend d'entrer par la description du nouveau
    /// groupe (`entrerParDescription`).
    #[wasm_bindgen(js_name = rejoindreRotation)]
    pub fn rejoindre_rotation(self, cles: &JsClesSalon, n: f64) -> R<JsSalon> {
        let n = entier(&JsValue::from_f64(n), u32::MAX.into()).ok_or_else(arg)? as u32;
        self.0
            .rejoindre_rotation(&cles.0, n)
            .map(JsSalon)
            .map_err(js_err)
    }

    /// Nouveau groupe de la rotation `n` (créateur), sous les clés de la nouvelle invitation ;
    /// cette poignée reste intacte (garder l'une ou l'autre selon la réponse du serveur).
    #[wasm_bindgen(js_name = preparerRotation)]
    pub fn preparer_rotation(&self, cles: &JsClesSalon, n: f64) -> R<JsSalon> {
        let n = entier(&JsValue::from_f64(n), u32::MAX.into()).ok_or_else(arg)? as u32;
        self.0
            .preparer_rotation(&cles.0, n)
            .map(JsSalon)
            .map_err(js_err)
    }
}

// ---------------------------------------------------------------------------------------------
// Messagerie, étape 1 : identité du compte, demandes de contact, invitation QR
// (engine/salon/src/identite.rs, conversation.rs, demande.rs ; vecteurs identite-v1.json et
// demande-v3.json). Secrets venus de JavaScript (graine d'identité, trousseau des clés de
// demandes, `s_boite`, secret du QR) :
// recopiés dans des tampons effacés. Seul secret rendu : la graine neuve d'`identiteNouvelle`,
// à ranger aussitôt dans le coffre privé puis à mettre à zéro (`fill(0)`).
// ---------------------------------------------------------------------------------------------

/// Clé d'identité tirée d'une graine de 32 octets venue de JavaScript (tampon effacé ; la clé
/// s'efface elle-même à la destruction).
fn cle_identite(graine: &Uint8Array) -> R<salon::CleIdentite> {
    Ok(salon::CleIdentite::depuis_graine(&*gestion(graine)?))
}

/// Secret de 16 octets venu de JavaScript, dans un tampon effacé.
fn secret16(a: &Uint8Array) -> R<Zeroizing<[u8; 16]>> {
    if a.length() != 16 {
        return Err(arg());
    }
    let mut s = Zeroizing::new([0u8; 16]);
    a.copy_to(&mut s[..]);
    Ok(s)
}

fn fixe_arg<const N: usize>(a: &[u8]) -> R<[u8; N]> {
    a.try_into().map_err(|_| arg())
}

/// Jour (u32 : jours depuis le 1er janvier 1970 UTC, jour du serveur), sinon `argument_invalide`.
fn jour(x: f64) -> R<u32> {
    entier(&JsValue::from_f64(x), u32::MAX.into())
        .map(|n| n as u32)
        .ok_or_else(arg)
}

/// Octets publics de longueur variable ; plus longs qu'une demande entière : `trop_grand` (le
/// moteur les refuserait de même), sans copier davantage.
fn variable(v: &JsValue) -> R<Vec<u8>> {
    let a = v.dyn_ref::<Uint8Array>().ok_or_else(arg)?;
    if a.length() as usize > salon::TAILLE_DEMANDE {
        return Err(js_err(salon::Error::TropGrand));
    }
    Ok(a.to_vec())
}

fn demande_lue(v: &JsValue) -> R<salon::Demande> {
    if !v.is_object() {
        return Err(arg());
    }
    let p = get(v, "preuveQr");
    Ok(salon::Demande {
        ik: fixe::<32>(&get(v, "ik")).ok_or_else(arg)?,
        entree_signee: variable(&get(v, "entreeSignee"))?,
        welcome: variable(&get(v, "welcome"))?,
        message: texte(v, "message").ok_or_else(arg)?,
        preuve_qr: if p.is_null() || p.is_undefined() {
            None
        } else {
            Some(fixe::<32>(&p).ok_or_else(arg)?)
        },
    })
}

fn demande_js(d: &salon::Demande) -> Object {
    let o = Object::new();
    set(&o, "ik", octets(&d.ik));
    set(&o, "entreeSignee", octets(&d.entree_signee));
    set(&o, "welcome", octets(&d.welcome));
    set(&o, "message", d.message.as_str());
    match &d.preuve_qr {
        Some(p) => set(&o, "preuveQr", octets(p)),
        None => set(&o, "preuveQr", JsValue::NULL),
    }
    o
}

fn entree_js(e: &salon::EntreeSignee) -> Object {
    let o = Object::new();
    set(&o, "pseudo", e.pseudo.as_str());
    set(&o, "ik", octets(&e.ik));
    set(&o, "jour", e.jour);
    o
}

/// Identité neuve : graine (32 octets, SECRET : au coffre privé, puis `fill(0)`) et `ik`.
#[wasm_bindgen(
    js_name = identiteNouvelle,
    unchecked_return_type = "{ graine: Uint8Array; ik: Uint8Array }"
)]
pub fn identite_nouvelle() -> R<Object> {
    let g = salon::graine_identite_neuve().map_err(js_err)?;
    let o = Object::new();
    set(
        &o,
        "ik",
        octets(&salon::CleIdentite::depuis_graine(&g).ik()),
    );
    set(&o, "graine", octets(&g[..]));
    Ok(o)
}

/// `IK` (32 octets) de la graine d'identité.
#[wasm_bindgen(js_name = ikIdentite)]
pub fn ik_identite(graine: &Uint8Array) -> R<Uint8Array> {
    Ok(octets(&cle_identite(graine)?.ik()))
}

/// Certificat (132 octets) de la clé d'appareil `appareil` (Ed25519, 32 octets) pour le jour du
/// serveur `jour`.
#[wasm_bindgen(js_name = certifier)]
pub fn certifier_appareil(
    graine: &Uint8Array,
    appareil: &[u8],
    jour_serveur: f64,
) -> R<Uint8Array> {
    let cle = cle_identite(graine)?;
    let a = fixe_arg::<32>(appareil)?;
    Ok(octets(
        &salon::certifier(&cle, &a, jour(jour_serveur)?).octets(),
    ))
}

/// Lit et vérifie un certificat d'appareil, sinon `certificat_invalide`.
#[wasm_bindgen(
    js_name = lireCertificat,
    unchecked_return_type = "{ ik: Uint8Array; appareil: Uint8Array; jour: number }"
)]
pub fn lire_certificat(o: &[u8]) -> R<Object> {
    let c = salon::lire_certificat(o).map_err(js_err)?;
    let x = Object::new();
    set(&x, "ik", octets(c.ik()));
    set(&x, "appareil", octets(c.appareil()));
    set(&x, "jour", c.jour());
    Ok(x)
}

/// Code de sécurité d'une paire de comptes (60 chiffres, le même des deux côtés).
#[wasm_bindgen(js_name = codeSecurite)]
pub fn code_securite(ik_a: &[u8], ik_b: &[u8]) -> R<String> {
    Ok(salon::code_securite(
        &fixe_arg::<32>(ik_a)?,
        &fixe_arg::<32>(ik_b)?,
    ))
}

/// Trousseau relu de son état (SECRET) venu de JavaScript, dans un tampon effacé ; sinon
/// `etat_illisible`.
fn trousseau(etat: &Uint8Array) -> R<salon::Trousseau> {
    salon::Trousseau::importer(&Zeroizing::new(etat.to_vec())).map_err(js_err)
}

fn cle_demandes(cle: &[u8], jour_cle: f64, cert: &[u8]) -> R<salon::CleDemandes> {
    Ok(salon::CleDemandes {
        cle: cle.to_vec(),
        jour: jour(jour_cle)?,
        cert: fixe_arg::<64>(cert)?,
    })
}

/// Trousseau neuf des clés de demandes (état SECRET, à ranger au coffre privé) : une clé du jour
/// `jour` de l'appareil, tirée de `alea` (32 octets de `crypto.getRandomValues`).
#[wasm_bindgen(js_name = trousseauNouveau)]
pub fn trousseau_nouveau(alea: &Uint8Array, jour_cle: f64) -> R<Uint8Array> {
    let t = salon::Trousseau::nouveau(&*gestion(alea)?, jour(jour_cle)?);
    Ok(octets(&t.exporter()))
}

/// Trousseau au jour `auj` de l'appareil : anciennes clés de plus de 31 jours effacées, clé neuve
/// de `alea` (32 octets au hasard) si la courante a 7 jours ou plus (`tourne`). Rend l'état à
/// garder avant de publier la clé.
#[wasm_bindgen(
    js_name = trousseauTourner,
    unchecked_return_type = "{ etat: Uint8Array; tourne: boolean }"
)]
pub fn trousseau_tourner(etat: &Uint8Array, alea: &Uint8Array, auj: f64) -> R<Object> {
    let mut t = trousseau(etat)?;
    let tourne = t.tourner(&*gestion(alea)?, jour(auj)?);
    let o = Object::new();
    set(&o, "etat", octets(&t.exporter()));
    set(&o, "tourne", tourne);
    Ok(o)
}

/// Vrai si la clé courante du trousseau n'a pas encore été acceptée par le serveur.
#[wasm_bindgen(js_name = trousseauAPublier)]
pub fn trousseau_a_publier(etat: &Uint8Array) -> R<bool> {
    Ok(trousseau(etat)?.a_publier())
}

/// Trousseau après l'acceptation de sa clé courante par le serveur, au jour `auj` de l'appareil.
#[wasm_bindgen(js_name = trousseauPubliee)]
pub fn trousseau_publiee(etat: &Uint8Array, auj: f64) -> R<Uint8Array> {
    let mut t = trousseau(etat)?;
    t.publiee(jour(auj)?);
    Ok(octets(&t.exporter()))
}

/// Clé de demandes courante du trousseau (1 216 octets), son jour et son certificat (64 octets)
/// par l'`IK` de la graine, à publier dans l'annuaire.
#[wasm_bindgen(
    js_name = cleDemandes,
    unchecked_return_type = "{ cle: Uint8Array; jour: number; cert: Uint8Array }"
)]
pub fn cle_demandes_courante(etat: &Uint8Array, graine: &Uint8Array) -> R<Object> {
    let c = trousseau(etat)?
        .cle_certifiee(&cle_identite(graine)?)
        .map_err(js_err)?;
    let o = Object::new();
    set(&o, "cle", octets(&c.cle));
    set(&o, "jour", c.jour);
    set(&o, "cert", octets(&c.cert));
    Ok(o)
}

/// Vérifie une clé de demandes (clé, jour, certificat) pour l'`IK` attendue au jour `auj` de
/// l'appareil, sinon `cle_demandes_invalide` ou `cle_demandes_perimee`.
#[wasm_bindgen(js_name = verifierCleDemandes)]
pub fn verifier_cle_demandes(ik: &[u8], cle: &[u8], jour_cle: f64, sig: &[u8], auj: f64) -> R<()> {
    let c = cle_demandes(cle, jour_cle, sig)?;
    salon::verifier_cle_demandes(&fixe_arg::<32>(ik)?, &c, jour(auj)?).map_err(js_err)
}

/// Message d'une demande nettoyé, sinon `texte_invalide`, `lien_interdit`, `texte_trop_long`.
#[wasm_bindgen(js_name = messageDemande)]
pub fn message_demande(s: &str) -> R<String> {
    salon::message_demande(s).map_err(js_err)
}

/// Scelle une demande (16 384 octets) pour le compte `ikB`, au jour `auj` de l'appareil, après
/// avoir vérifié sa clé de demandes `cleB` (jour `jourB`, certificat `certB` :
/// `cle_demandes_invalide`, `cle_demandes_perimee`), liée à sa boîte `boiteB` (16).
#[wasm_bindgen(js_name = scellerDemande)]
pub fn sceller_demande(
    #[wasm_bindgen(unchecked_param_type = "Demande")] d: &JsValue,
    ik_b: &[u8],
    cle_b: &[u8],
    jour_b: f64,
    cert_b: &[u8],
    boite_b: &[u8],
    auj: f64,
) -> R<Uint8Array> {
    let d = demande_lue(d)?;
    let ik_b = fixe_arg::<32>(ik_b)?;
    let c = cle_demandes(cle_b, jour_b, cert_b)?;
    let boite_b = fixe_arg::<16>(boite_b)?;
    salon::sceller_demande(&d, &ik_b, &c, &boite_b, jour(auj)?)
        .map(|b| octets(&b))
        .map_err(js_err)
}

/// Ouvre une demande avec le trousseau du compte (clé courante, puis anciennes gardées) :
/// demande (NON authentifiée : voir `verifierDemande`) et empreinte, sinon `demande_invalide`
/// (aussi si relevée hors de `boite`).
#[wasm_bindgen(
    js_name = ouvrirDemande,
    unchecked_return_type = "{ demande: Demande; empreinte: Uint8Array }"
)]
pub fn ouvrir_demande(etat: &Uint8Array, blob: &[u8], boite: &[u8]) -> R<Object> {
    let boite = fixe_arg::<16>(boite)?;
    let (d, e) = trousseau(etat)?
        .ouvrir_demande(blob, &boite)
        .map_err(js_err)?;
    let o = Object::new();
    set(&o, "demande", demande_js(&d));
    set(&o, "empreinte", octets(&e));
    Ok(o)
}

/// Entrée signée de la demande, vérifiée par la clé du serveur, pour l'`ik` de la demande et
/// récente (jour du dépôt `jour_depot` − 2 à + 1), sinon `entree_invalide` (vide, fausse ou
/// trop ancienne : pseudo « non vérifié »).
#[wasm_bindgen(js_name = verifierDemande, unchecked_return_type = "EntreeSignee")]
pub fn verifier_demande(
    #[wasm_bindgen(unchecked_param_type = "Demande")] d: &JsValue,
    cle_serveur: &[u8],
    jour_depot: f64,
) -> R<Object> {
    let d = demande_lue(d)?;
    salon::verifier_demande(&d, &fixe_arg::<32>(cle_serveur)?, jour(jour_depot)?)
        .map(|e| entree_js(&e))
        .map_err(js_err)
}

/// Lit une entrée d'annuaire signée par la clé du serveur, sinon `entree_invalide`.
#[wasm_bindgen(js_name = lireEntreeSignee, unchecked_return_type = "EntreeSignee")]
pub fn lire_entree_signee(o: &[u8], cle_serveur: &[u8]) -> R<Object> {
    salon::lire_entree_signee(o, &fixe_arg::<32>(cle_serveur)?)
        .map(|e| entree_js(&e))
        .map_err(js_err)
}

/// Preuve QR (32 octets) de l'expéditeur `ik` pour le secret du QR scanné.
#[wasm_bindgen(js_name = preuveQr)]
pub fn preuve_qr(secret: &Uint8Array, ik: &[u8]) -> R<Uint8Array> {
    Ok(octets(&salon::preuve_qr(
        &*secret16(secret)?,
        &fixe_arg::<32>(ik)?,
    )))
}

/// Jeton (32 octets) d'un QR affiché, tiré de son secret (16 octets, SECRET).
#[wasm_bindgen(js_name = jetonQr)]
pub fn jeton_qr(secret: &Uint8Array) -> R<Uint8Array> {
    Ok(octets(&salon::jeton_qr(&*secret16(secret)?)))
}

/// Vrai si `preuve` est la preuve QR de `ik` pour `secret` (temps constant).
#[wasm_bindgen(js_name = verifierPreuveQr)]
pub fn verifier_preuve_qr(secret: &Uint8Array, ik: &[u8], preuve: &[u8]) -> R<bool> {
    Ok(salon::verifier_preuve_qr(
        &*secret16(secret)?,
        &fixe_arg::<32>(ik)?,
        &fixe_arg::<32>(preuve)?,
    ))
}

/// Identifiant de la boîte de demandes (16 octets) tiré de `s_boite` (32 octets, SECRET).
#[wasm_bindgen(js_name = boiteDemandes)]
pub fn boite_demandes(s_boite: &Uint8Array) -> R<Uint8Array> {
    Ok(octets(&salon::boite_demandes(&*gestion(s_boite)?)))
}

/// Invitation QR du compte (« shg1: », 91 caractères) : boîte (16 octets) et secret à usage
/// unique (16 octets, SECRET).
#[wasm_bindgen(js_name = invitationQr)]
pub fn invitation_qr(graine: &Uint8Array, boite: &[u8], secret: &Uint8Array) -> R<String> {
    let cle = cle_identite(graine)?;
    let boite = fixe_arg::<16>(boite)?;
    Ok(salon::invitation_qr(&cle, &boite, &*secret16(secret)?))
}

/// Lit une invitation QR, sinon `invitation_invalide`.
#[wasm_bindgen(js_name = lireInvitationQr, unchecked_return_type = "InvitationQr")]
pub fn lire_invitation_qr(s: &str) -> R<Object> {
    let q = salon::lire_invitation_qr(s).map_err(js_err)?;
    let o = Object::new();
    set(&o, "ik", octets(&q.ik));
    set(&o, "boite", octets(&q.boite));
    set(&o, "secret", octets(&q.secret));
    Ok(o)
}

/// Identité MLS d'un appareil du compte : clé d'appareil tirée au hasard, certifiée par l'`IK`,
/// et clés privées de ses KeyPackages. `free()` efface la clé privée.
#[wasm_bindgen(js_name = IdentiteCompte)]
pub struct JsIdentiteCompte(salon::IdentiteCompte);

#[wasm_bindgen(js_class = IdentiteCompte)]
impl JsIdentiteCompte {
    /// Nouvelle clé d'appareil certifiée pour le jour du serveur `jour`.
    pub fn nouvelle(graine: &Uint8Array, jour_serveur: f64) -> R<JsIdentiteCompte> {
        let cle = cle_identite(graine)?;
        salon::IdentiteCompte::nouvelle(&cle, jour(jour_serveur)?)
            .map(JsIdentiteCompte)
            .map_err(js_err)
    }

    /// Certificat de la clé d'appareil (132 octets).
    pub fn certificat(&self) -> Uint8Array {
        octets(&self.0.certificat().octets())
    }

    /// Identité d'appareil (SECRET : clé privée ; au coffre privé avec `S_conv`, puis
    /// `fill(0)`).
    pub fn exporter(&self) -> R<Uint8Array> {
        self.0.exporter().map(|o| octets(&o)).map_err(js_err)
    }

    /// Garde seulement les clés privées des KeyPackages `kps` (ceux publiés) ; octets faux :
    /// `mls_invalide`, rien n'est retiré.
    #[wasm_bindgen(js_name = garderKeyPackages)]
    pub fn garder_key_packages(
        &self,
        #[wasm_bindgen(unchecked_param_type = "Uint8Array[]")] kps: &Array,
    ) -> R<()> {
        let kps: Vec<Vec<u8>> = kps
            .iter()
            .map(|v| v.dyn_into::<Uint8Array>().map(|a| a.to_vec()))
            .collect::<core::result::Result<_, _>>()
            .map_err(|_| js_err(salon::Error::MlsInvalide))?;
        let refs: Vec<&[u8]> = kps.iter().map(|k| &k[..]).collect();
        self.0.garder_key_packages(&refs).map_err(js_err)
    }

    /// Identité relue depuis `exporter`, sinon `etat_illisible`.
    pub fn importer(etat: &Uint8Array) -> R<JsIdentiteCompte> {
        salon::IdentiteCompte::importer(&Zeroizing::new(etat.to_vec()))
            .map(JsIdentiteCompte)
            .map_err(js_err)
    }
}

/// KeyPackage de dernier recours (octets MLS) de l'identité d'appareil, à publier.
#[wasm_bindgen(js_name = keyPackageCompte)]
pub fn key_package_compte(id: &JsIdentiteCompte) -> R<Uint8Array> {
    salon::key_package_compte(&id.0)
        .map(|k| octets(&k))
        .map_err(js_err)
}

/// KeyPackage ordinaire (octets MLS, à usage unique) de l'identité d'appareil, publié avec celui
/// de dernier recours.
#[wasm_bindgen(js_name = keyPackageCompteOrdinaire)]
pub fn key_package_compte_ordinaire(id: &JsIdentiteCompte) -> R<Uint8Array> {
    salon::key_package_compte_ordinaire(&id.0)
        .map(|k| octets(&k))
        .map_err(js_err)
}

/// Vérifie la signature d'une clé de jetons de l'annuaire (`sorte` : 1 recherche, 2 demande ;
/// `jour` : jours depuis 1970 du jour de Paris), sinon `cle_jetons_invalide`.
#[wasm_bindgen(js_name = verifierCleJetons)]
pub fn verifier_cle_jetons(
    cle_serveur: &[u8],
    sorte: f64,
    jour_cle: f64,
    spki: &[u8],
    sig: &[u8],
) -> R<()> {
    let sorte = entier(&JsValue::from_f64(sorte), 255).ok_or_else(arg)? as u8;
    salon::verifier_cle_jetons(
        &fixe_arg::<32>(cle_serveur)?,
        sorte,
        jour(jour_cle)?,
        spki,
        &fixe_arg::<64>(sig)?,
    )
    .map_err(js_err)
}

/// Conversation à deux (groupe MLS) avec un compte prouvé par son `IK`. `free()` efface l'état.
#[wasm_bindgen(js_name = Conversation)]
pub struct JsConversation(salon::Conversation);

#[wasm_bindgen(js_class = Conversation)]
impl JsConversation {
    /// `IK` de l'autre membre (32 octets).
    #[wasm_bindgen(js_name = ikAutre)]
    pub fn ik_autre(&self) -> Uint8Array {
        octets(self.0.ik_autre())
    }

    /// Message applicatif chiffré (octets MLS) ; `id` : l'identité de notre feuille.
    pub fn envoyer(&mut self, id: &JsIdentiteCompte, donnees: &Uint8Array) -> R<Uint8Array> {
        self.0
            .envoyer(&id.0, &Zeroizing::new(donnees.to_vec()))
            .map(|m| octets(&m))
            .map_err(js_err)
    }

    /// Trame `SHC4` reçue au rang `rang` (0 : volatile), dans l'ordre des rangs. Refus :
    /// `trame_corrompue`, `en_tete_invalide` (en-tête qui ne suit pas le contenu), et ceux de
    /// `Conversation::recevoir` (engine/salon).
    #[wasm_bindgen(js_name = recevoirTrame, unchecked_return_type = "Recu")]
    pub fn recevoir_trame(&mut self, rang: f64, trame: &[u8]) -> R<Object> {
        let rang = entier(&JsValue::from_f64(rang), u64::MAX).ok_or_else(arg)?;
        self.0
            .recevoir_trame(rang, trame)
            .map(recu_js)
            .map_err(js_err)
    }

    /// Trames (4 140 octets) d'un message MLS : de contrôle, 1 à 16 à déposer d'un bloc ;
    /// sinon une. Refus : `en_tete_invalide`, `trop_grand`, `mls_invalide`.
    #[wasm_bindgen(unchecked_return_type = "Uint8Array[]")]
    pub fn sceller(
        &self,
        #[wasm_bindgen(unchecked_param_type = "EnTete4")] en_tete: &JsValue,
        mls: &[u8],
    ) -> R<Array> {
        let t = self.0.sceller(en_tete4(en_tete)?, mls).map_err(js_err)?;
        Ok(t.iter().map(|x| JsValue::from(octets(x))).collect())
    }

    /// Commit de soi (octets MLS) en attente de son écho. Refus : `commit_en_cours`,
    /// `non_membre`.
    #[wasm_bindgen(js_name = mettreAJour)]
    pub fn mettre_a_jour(&mut self, id: &JsIdentiteCompte) -> R<Uint8Array> {
        self.0
            .mettre_a_jour(&id.0)
            .map(|c| octets(&c))
            .map_err(js_err)
    }

    /// Point de reprise scellé (65 536 octets) de l'époque courante. Refus : `non_membre`,
    /// `commit_en_cours`.
    pub fn point(&self, id: &JsIdentiteCompte) -> R<Uint8Array> {
        self.0.point(&id.0).map(|p| octets(&p)).map_err(js_err)
    }

    /// `S_conv` (32 octets, SECRET : au coffre privé, puis `fill(0)`).
    #[wasm_bindgen(js_name = sConv)]
    pub fn s_conv(&self) -> Uint8Array {
        octets(self.0.s_conv())
    }

    /// Identifiant de la boîte (16 octets).
    pub fn boite(&self) -> Uint8Array {
        octets(self.0.cles().boite())
    }

    /// Jeton d'écriture de la boîte (32 octets), montré au serveur seulement.
    pub fn ecriture(&self) -> Uint8Array {
        octets(self.0.cles().ecriture())
    }

    /// Jeton de lecture de notre feuille (32 octets).
    pub fn lecture(&self) -> R<Uint8Array> {
        self.0.lecture().map(|j| octets(&j)).map_err(js_err)
    }

    /// Jeton de lecture de la feuille de l'autre membre (32 octets).
    #[wasm_bindgen(js_name = lectureAutre)]
    pub fn lecture_autre(&self) -> Uint8Array {
        octets(&self.0.lecture_autre())
    }

    pub fn epoque(&self) -> f64 {
        self.0.epoque() as f64
    }

    /// État de la conversation (SECRET : à chiffrer aussitôt sur l'appareil, puis `fill(0)`).
    pub fn exporter(&self) -> R<Uint8Array> {
        self.0.exporter().map(|o| octets(&o)).map_err(js_err)
    }

    /// Conversation relue depuis `exporter`, sinon `etat_illisible`.
    pub fn importer(etat: &Uint8Array) -> R<JsConversation> {
        salon::Conversation::importer(&Zeroizing::new(etat.to_vec()))
            .map(JsConversation)
            .map_err(js_err)
    }
}

fn recu_js(r: Recu) -> Object {
    let o = Object::new();
    match r {
        Recu::Message { donnees, minuteur } => {
            set(&o, "sorte", "message");
            set(&o, "donnees", octets(&donnees));
            match minuteur {
                Some(m) => set(&o, "minuteur", m as u8),
                None => set(&o, "minuteur", JsValue::NULL),
            }
        }
        Recu::Commit {
            de_nous,
            notre_abandonne,
            externe,
        } => {
            set(&o, "sorte", "commit");
            set(&o, "deNous", de_nous);
            set(&o, "notreAbandonne", notre_abandonne);
            set(&o, "externe", externe);
        }
        Recu::EnCours => set(&o, "sorte", "en_cours"),
        Recu::Ignore => set(&o, "sorte", "ignore"),
    }
    o
}

/// Crée la conversation avec le titulaire du KeyPackage `kp`, certifié par `ikAttendue` :
/// conversation et Welcome (octets MLS) à joindre à la demande.
#[wasm_bindgen(
    js_name = creerConversation,
    unchecked_return_type = "{ conversation: Conversation; welcome: Uint8Array }"
)]
pub fn creer_conversation(id: &JsIdentiteCompte, kp: &[u8], ik_attendue: &[u8]) -> R<Object> {
    let (c, w) =
        salon::creer_conversation(&id.0, kp, &fixe_arg::<32>(ik_attendue)?).map_err(js_err)?;
    let o = Object::new();
    set(&o, "conversation", JsConversation(c));
    set(&o, "welcome", octets(&w));
    Ok(o)
}

/// Entre dans la conversation par le Welcome d'une demande, l'autre membre devant être certifié
/// par `ikAttendue` (l'`ik` de la demande).
#[wasm_bindgen(js_name = rejoindreConversation)]
pub fn rejoindre_conversation(
    id: &JsIdentiteCompte,
    welcome: &[u8],
    ik_attendue: &[u8],
) -> R<JsConversation> {
    salon::rejoindre_conversation(&id.0, welcome, &fixe_arg::<32>(ik_attendue)?)
        .map(JsConversation)
        .map_err(js_err)
}

// ---------------------------------------------------------------------------------------------
// Messagerie, étape 2 : transport des boîtes (engine/salon/src/transport.rs, trame4.rs,
// point.rs ; vecteurs transport-v1.json et shc4-v1.json). `S_conv` entre par copie effacée ;
// `K_trame` et `K_point` ne sortent jamais du module (plan, décision 24).
// ---------------------------------------------------------------------------------------------

fn en_tete4(v: &JsValue) -> R<EnTete4> {
    let minuteur = entier(&get(v, "minuteur"), 6)
        .and_then(|m| Minuteur::depuis(m as u16))
        .ok_or_else(arg)?;
    Ok(EnTete4 {
        volatile: get(v, "volatil").as_bool().ok_or_else(arg)?,
        minuteur,
    })
}

/// Identifiant de la boîte (16 octets) et jeton d'écriture (32 octets) de `S_conv`, sans
/// aucune clé : retour quand l'état de l'appareil est perdu.
#[wasm_bindgen(
    js_name = clesBoite,
    unchecked_return_type = "{ boite: Uint8Array; ecriture: Uint8Array }"
)]
pub fn cles_boite(s_conv: &Uint8Array) -> R<Object> {
    let c = salon::cles_boite(&*gestion(s_conv)?);
    let o = Object::new();
    set(&o, "boite", octets(c.boite()));
    set(&o, "ecriture", octets(c.ecriture()));
    Ok(o)
}

/// Retour dans la conversation par son point de reprise (commit externe), avec l'identité
/// gardée, `S_conv` et l'`IK` de l'autre (coffre privé) : conversation et commit (octets MLS,
/// à sceller en contrôle). Refus : `point_invalide`, `suite_refusee`, `non_membre`,
/// `certificat_invalide`.
#[wasm_bindgen(unchecked_return_type = "{ conversation: Conversation; commit: Uint8Array }")]
pub fn revenir(
    id: &JsIdentiteCompte,
    s_conv: &Uint8Array,
    ik_autre: &[u8],
    point: &[u8],
) -> R<Object> {
    let s = gestion(s_conv)?;
    let (c, commit) =
        salon::revenir(&id.0, &s, &fixe_arg::<32>(ik_autre)?, point).map_err(js_err)?;
    let o = Object::new();
    set(&o, "conversation", JsConversation(c));
    set(&o, "commit", octets(&commit));
    Ok(o)
}
