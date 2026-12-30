//! Liaison WebAssembly du moteur pour le site : clés du compte, clé de récupération et règle du
//! pseudo. Fonctions exportées par `wasm-bindgen`, appelées par la couche TypeScript
//! (`web/src/engine/`) ; l'aléa et l'AES-GCM restent à WebCrypto, dans le site.
//!
//! Règles aux frontières :
//! - Un secret venu de JavaScript (clé, saisie) arrive comme `Uint8Array` et est recopié dans un
//!   tampon `Zeroizing`, mis à zéro après usage. Les paramètres `&[u8]` et `&str` de
//!   `wasm-bindgen` laissent leur copie dans la mémoire libérée sans l'effacer : ils ne servent
//!   qu'aux données publiques (`h`, `cred_id`, pseudo).
//! - Un secret rendu à JavaScript est un `Uint8Array` (ou une chaîne) copié depuis un tampon
//!   `Zeroizing` ; l'appelant l'efface.
#![forbid(unsafe_code)]

use core::cell::RefCell;
use js_sys::{Function, JsString, Object, Reflect, Uint8Array};
use shhdrop_core::{Error, Result, compte, texte};
use wasm_bindgen::prelude::*;
use zeroize::{Zeroize, Zeroizing};

// ---------------------------------------------------------------------------------------------
// Panique (spec §7 : convertie en « paquet corrompu »)
// ---------------------------------------------------------------------------------------------

thread_local! {
    static ON_PANIC: RefCell<Option<Function>> = const { RefCell::new(None) };
}

/// Fonction JavaScript appelée (sans argument, ni message : rien de ce qui a paniqué ne sort) juste
/// avant l'arrêt de l'instance sur une panique (un bogue : le moteur ne panique sur aucune entrée).
/// Sur wasm32, une panique arrête l'instance (`RuntimeError: unreachable`) : la couche TypeScript
/// (web/src/engine/index.ts) rejette l'appel par `paquet_corrompu` et refait une instance neuve
/// au prochain.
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

/// Erreur du moteur → `Error` JavaScript au message exact.
fn js_err(e: Error) -> JsValue {
    JsError::new(e.message()).into()
}

/// Copie effaçable d'octets secrets venus de JavaScript.
fn secret(a: &Uint8Array) -> Zeroizing<Vec<u8>> {
    Zeroizing::new(a.to_vec())
}

/// Texte secret (clé de récupération saisie) venu de JavaScript en UTF-8 (TextEncoder).
fn secret_text(a: &Uint8Array, bad: Error) -> Result<Zeroizing<String>> {
    match String::from_utf8(a.to_vec()) {
        Ok(s) => Ok(Zeroizing::new(s)),
        Err(e) => {
            e.into_bytes().zeroize();
            Err(bad)
        }
    }
}

fn set(o: &Object, k: &str, v: &[u8]) {
    // Reflect.set sur un objet ordinaire neuf ne peut pas échouer.
    let _ = Reflect::set(o, &JsValue::from_str(k), &Uint8Array::from(v));
}

// ---------------------------------------------------------------------------------------------
// Compte (clés des coffres tirées de K_compte ; conception du compte par passkey §5.1)
// ---------------------------------------------------------------------------------------------

/// Pseudo nettoyé, ou `pseudo_longueur`, `pseudo_caracteres`.
#[wasm_bindgen(js_name = pseudoValide)]
pub fn pseudo_valide(s: &str) -> core::result::Result<String, JsValue> {
    texte::pseudo_valide(s).map_err(js_err)
}

/// `pseudoValide` pour un pseudo choisi maintenant : 3 caractères au moins, sans `-` (D42-159).
#[wasm_bindgen(js_name = pseudoNouveau)]
pub fn pseudo_nouveau(s: &str) -> core::result::Result<String, JsValue> {
    texte::pseudo_nouveau(s).map_err(js_err)
}

/// `p_canon` d'un pseudo rendu par `pseudoValide` (sosies confondus).
#[wasm_bindgen(js_name = pseudoCanon)]
pub fn pseudo_canon(s: &str) -> String {
    texte::pseudo_canon(s)
}

/// Vrai si `p_canon` est celui d'un pseudo réservé.
#[wasm_bindgen(js_name = pseudoReserve)]
pub fn pseudo_reserve(canon: &str) -> bool {
    compte::pseudo_reserve(canon)
}

/// Clé de 32 octets venue de JavaScript (`K_compte`, sortie PRF), recopiée dans un tampon effacé.
fn key32(a: &Uint8Array) -> Result<Zeroizing<[u8; 32]>> {
    let v = secret(a);
    let mut k = Zeroizing::new([0u8; 32]);
    if v.len() != 32 {
        return Err(Error::TailleInvalide);
    }
    k.copy_from_slice(&v);
    Ok(k)
}

/// `K_prive` (coffre privé) tirée de `K_compte`.
#[wasm_bindgen(js_name = clePrive)]
pub fn cle_prive(k_compte: &Uint8Array) -> core::result::Result<Uint8Array, JsValue> {
    let k = key32(k_compte).map_err(js_err)?;
    Ok(Uint8Array::from(&compte::cle_prive(&k)[..]))
}

/// `K_etiquette` (nom d'appareil d'une session) tirée de `K_compte`.
#[wasm_bindgen(js_name = cleAppareil)]
pub fn cle_appareil(k_compte: &Uint8Array) -> core::result::Result<Uint8Array, JsValue> {
    let k = key32(k_compte).map_err(js_err)?;
    Ok(Uint8Array::from(&compte::cle_appareil(&k)[..]))
}

// ---------------------------------------------------------------------------------------------
// Compte par passkey (conception 2026-11-22-compte-passkey-design.md §5) ; vecteurs communs :
// engine/vectors/compte-v3.json. Le site tire K_compte, R et les nonces (crypto.getRandomValues)
// et fait les enveloppes et les coffres avec WebCrypto, à partir des clés et des AD rendues ici.
// ---------------------------------------------------------------------------------------------

/// `h` (16 octets, identifiant du compte, public) venu de JavaScript.
fn h16(h: &[u8]) -> Result<[u8; 16]> {
    h.try_into().map_err(|_| Error::TailleInvalide)
}

/// Clé de récupération `R` (16 octets) venue de JavaScript, recopiée dans un tampon effacé.
fn recup16(r: &Uint8Array) -> Result<compte::CleRecup> {
    let v = secret(r);
    let mut k = Zeroizing::new([0u8; compte::RECUP_LEN]);
    if v.len() != compte::RECUP_LEN {
        return Err(Error::TailleInvalide);
    }
    k.copy_from_slice(&v);
    Ok(compte::CleRecup::new(k))
}

/// `E_prf` (32 octets, public) : valeur de `prf.eval.first` à la création et à la connexion.
#[wasm_bindgen(js_name = entreePrf)]
pub fn entree_prf() -> Uint8Array {
    Uint8Array::from(&compte::entree_prf()[..])
}

/// `KEK_i` tirée de la sortie PRF `P_i` (32 octets) d'une passkey.
#[wasm_bindgen(js_name = kekPrf)]
pub fn kek_prf(sortie_prf: &Uint8Array) -> core::result::Result<Uint8Array, JsValue> {
    let p = key32(sortie_prf).map_err(js_err)?;
    Ok(Uint8Array::from(&compte::kek_prf(&p)[..]))
}

/// AD de l'enveloppe PRF (« SHH-CENV2 » ‖ `h` ‖ SHA-256(`cred_id`)) ; `cred_id_invalide`.
#[wasm_bindgen(js_name = adEnveloppePrf)]
pub fn ad_enveloppe_prf(h: &[u8], cred_id: &[u8]) -> core::result::Result<Uint8Array, JsValue> {
    let h = h16(h).map_err(js_err)?;
    let ad = compte::ad_enveloppe_prf(&h, cred_id).map_err(js_err)?;
    Ok(Uint8Array::from(&ad[..]))
}

/// AD de l'enveloppe de récupération (« SHH-CENV2 » ‖ `h` ‖ « recup »).
#[wasm_bindgen(js_name = adEnveloppeRecup)]
pub fn ad_enveloppe_recup(h: &[u8]) -> core::result::Result<Uint8Array, JsValue> {
    let h = h16(h).map_err(js_err)?;
    Ok(Uint8Array::from(&compte::ad_enveloppe_recup(&h)[..]))
}

/// `K_profil` (coffre de profil) tirée de `K_compte` (remplace `cleProfil`, tirée de `s_profil`).
#[wasm_bindgen(js_name = cleProfilCompte)]
pub fn cle_profil_compte(k_compte: &Uint8Array) -> core::result::Result<Uint8Array, JsValue> {
    let k = key32(k_compte).map_err(js_err)?;
    Ok(Uint8Array::from(&compte::cle_profil(&k)[..]))
}

/// Texte affiché de la clé de récupération `R` (16 octets) : `XXXX-…-XXXX`, 8 groupes.
#[wasm_bindgen(js_name = cleRecupAffichage)]
pub fn cle_recup_affichage(r: &Uint8Array) -> core::result::Result<JsString, JsValue> {
    let k = recup16(r).map_err(js_err)?;
    Ok(JsString::from(k.affichage().as_str()))
}

/// `R` (16 octets) lue d'une saisie en UTF-8 (TextEncoder) ; `cle_recup_longueur`,
/// `cle_recup_caractere`, `cle_recup_controle`.
#[wasm_bindgen(js_name = cleRecupLire)]
pub fn cle_recup_lire(saisie: &Uint8Array) -> core::result::Result<Uint8Array, JsValue> {
    let t = secret_text(saisie, Error::CleRecupCaractere).map_err(js_err)?;
    let k = compte::CleRecup::lire(&t).map_err(js_err)?;
    Ok(Uint8Array::from(&k.octets()[..]))
}

/// `{ aR, vR, kekR }` tirées de `R` (16 octets) : `A_r` (envoyé à `recup`), `v_r` = SHA-256(`A_r`)
/// (gardé par le serveur), `KEK_r` (enveloppe `Env_r`, jamais envoyée).
#[wasm_bindgen(
    js_name = cleRecupDerivees,
    unchecked_return_type = "{ aR: Uint8Array; vR: Uint8Array; kekR: Uint8Array }"
)]
pub fn cle_recup_derivees(r: &Uint8Array) -> core::result::Result<Object, JsValue> {
    let k = recup16(r).map_err(js_err)?;
    let o = Object::new();
    set(&o, "aR", &*k.acces());
    set(&o, "vR", &k.verificateur());
    set(&o, "kekR", &*k.kek());
    Ok(o)
}
