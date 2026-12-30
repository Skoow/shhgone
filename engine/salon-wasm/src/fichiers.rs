//! Fichiers de la messagerie pour les essais (web/e2e/client/fichiers.ts) : sceller un fichier et le
//! relire au format commun (`shhdrop-core`), avec l'aléa et l'AES-256-GCM de WebCrypto
//! (web/e2e/client/provider.ts). Les apps font de même avec le fournisseur natif.
use js_sys::{Array, ArrayBuffer, Function, Object, Promise, Uint8Array};
use shhdrop_core::elements::{ElementSealer, FinalEntry, seal_final_forme};
use shhdrop_core::envelope::{content_keys, content_keys_checked, new_seed};
use shhdrop_core::format::{Palier, read_header};
use shhdrop_core::platform::{KeyHandle, NONCE_LEN, Platform, SecretBuf, TAG_LEN};
use shhdrop_core::reader::{Reader, Segments};
use shhdrop_core::{Error, Result, Seed};
use std::rc::Rc;
use wasm_bindgen::JsCast;
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::{JsFuture, future_to_promise};
use zeroize::Zeroizing;

use crate::{octets, set};

type Js<T> = core::result::Result<T, JsValue>;

#[wasm_bindgen(typescript_custom_section)]
const TS_PROVIDER: &str = r#"
/** Fournisseur WebCrypto du format des fichiers (web/e2e/client/provider.ts). */
export interface Provider {
  random(n: number): Uint8Array;
  /** Importe une clé AES-256-GCM ; rend sa poignée (jamais réutilisée). */
  aesImport(raw: Uint8Array): Promise<number>;
  /** Chiffre nonces.length / 12 morceaux de `chunk` octets ; un ArrayBuffer par morceau. */
  aesSealBatch(h: number, ad: Uint8Array, nonces: Uint8Array, plain: Uint8Array, chunk: number): Promise<ArrayBuffer[]>;
  /** Déchiffre nonces.length / 12 morceaux de `chunkCt` octets ; rejet si un seul tag est faux. */
  aesOpenBatch(h: number, ad: Uint8Array, nonces: Uint8Array, cipher: Uint8Array, chunkCt: number): Promise<ArrayBuffer[]>;
  aesDrop(h: number): void;
}
/** Fichier scellé : plages chiffrées (morceau `from` du segment `seg`), en-tête, morceau du manifeste, graine `r` (SECRET). */
export type FichierScelle = { morceaux: number; plages: { seg: number; from: number; octets: Uint8Array }[]; entete: Uint8Array; fin: Uint8Array; r: Uint8Array };
export type FichierLu = { nom: string; mime: string; octets: Uint8Array };
"#;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(typescript_type = "Provider")]
    #[derive(Clone)]
    pub type Provider;

    #[wasm_bindgen(method, catch)]
    fn random(this: &Provider, n: u32) -> Js<Uint8Array>;
    #[wasm_bindgen(method, catch, js_name = aesImport)]
    fn aes_import(this: &Provider, raw: &Uint8Array) -> Js<Promise>;
    #[wasm_bindgen(method, catch, js_name = aesSealBatch)]
    fn aes_seal_batch(
        this: &Provider,
        h: u32,
        ad: &Uint8Array,
        nonces: &Uint8Array,
        plain: &Uint8Array,
        chunk: u32,
    ) -> Js<Promise>;
    #[wasm_bindgen(method, catch, js_name = aesOpenBatch)]
    fn aes_open_batch(
        this: &Provider,
        h: u32,
        ad: &Uint8Array,
        nonces: &Uint8Array,
        cipher: &Uint8Array,
        chunk_ct: u32,
    ) -> Js<Promise>;
    #[wasm_bindgen(method, js_name = aesDrop)]
    fn aes_drop(this: &Provider, h: u32);
}

struct Web(Provider);

async fn attendre(p: Js<Promise>) -> Js<JsValue> {
    JsFuture::from(p?).await
}

/// Morceaux rendus par le fournisseur, mis bout à bout ; `None` hors du contrat. Leur taille
/// totale est vérifiée par `platform::Key`.
fn bout_a_bout(v: &JsValue) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    for x in v.dyn_ref::<Array>()?.iter() {
        out.extend(Uint8Array::new(x.dyn_ref::<ArrayBuffer>()?).to_vec());
    }
    Some(out)
}

impl Platform for Web {
    type Opened = SecretBuf;

    fn random(&self, out: &mut [u8]) -> Result<()> {
        let a = self
            .0
            .random(out.len() as u32)
            .ok()
            .filter(|a| a.length() as usize == out.len())
            .ok_or(Error::AleatoireIndisponible)?;
        a.copy_to(out);
        Ok(())
    }

    async fn aes_import(&self, key: Zeroizing<[u8; 32]>) -> Result<u32> {
        let h = attendre(self.0.aes_import(&octets(&*key))).await;
        h.ok()
            .and_then(|h| h.as_f64())
            .map(|h| h as u32)
            .ok_or(Error::ChiffrementEchec)
    }

    async fn aes_seal_batch(
        &self,
        k: KeyHandle,
        ad: &[u8],
        nonces: &[[u8; NONCE_LEN]],
        plain: &[u8],
        chunk: usize,
    ) -> Result<Vec<u8>> {
        let n = octets(nonces.as_flattened());
        let p = self
            .0
            .aes_seal_batch(k.raw(), &octets(ad), &n, &octets(plain), chunk as u32);
        let ct = attendre(p).await.map_err(|_| Error::ChiffrementEchec)?;
        bout_a_bout(&ct).ok_or(Error::ChiffrementEchec)
    }

    async fn aes_open_batch(
        &self,
        k: KeyHandle,
        ad: &[u8],
        nonces: &[[u8; NONCE_LEN]],
        cipher: &[u8],
        chunk_ct: usize,
    ) -> Result<SecretBuf> {
        if chunk_ct <= TAG_LEN {
            return Err(Error::PaquetCorrompu);
        }
        let n = octets(nonces.as_flattened());
        let p = self
            .0
            .aes_open_batch(k.raw(), &octets(ad), &n, &octets(cipher), chunk_ct as u32);
        let pt = attendre(p).await.map_err(|_| Error::PaquetCorrompu)?;
        bout_a_bout(&pt)
            .map(SecretBuf::new)
            .ok_or(Error::PaquetCorrompu)
    }

    fn aes_drop(&self, k: KeyHandle) {
        self.0.aes_drop(k.raw());
    }
}

fn js_err(e: Error) -> JsValue {
    JsError::new(e.message()).into()
}

/// Scelle un fichier seul dans son paquet, au palier canonique.
#[wasm_bindgen(js_name = scellerFichier, unchecked_return_type = "Promise<FichierScelle>")]
pub fn sceller_fichier(
    provider: &Provider,
    nom: String,
    mime: String,
    contenu: &Uint8Array,
) -> Promise {
    let (p, contenu) = (
        Rc::new(Web(provider.clone())),
        SecretBuf::new(contenu.to_vec()),
    );
    future_to_promise(async move {
        let graine = new_seed(&*p).map_err(js_err)?;
        let el = ElementSealer::new(&p, contenu.len() as u64, 0)
            .await
            .map_err(js_err)?;
        let plages = Array::new();
        for (j, x) in el.pieces().iter().enumerate() {
            let (lo, hi) = el.range(j).map_err(js_err)?;
            let ct = el
                .piece(j, &contenu[lo as usize..hi as usize])
                .await
                .map_err(js_err)?;
            let o = Object::new();
            set(&o, "seg", x.seg);
            set(&o, "from", x.from);
            set(&o, "octets", octets(&ct));
            plages.push(&o);
        }
        let cles = content_keys(&p, &graine).await.map_err(js_err)?;
        let entree = [FinalEntry::file(&el, None, nom, mime)];
        let s = seal_final_forme(&entree, &cles, None, None, Palier::Gratuit, None, false)
            .await
            .map_err(js_err)?;
        let o = Object::new();
        set(&o, "morceaux", s.bucket);
        set(&o, "plages", plages);
        set(&o, "entete", octets(&s.header));
        set(&o, "fin", octets(&s.tail));
        set(&o, "r", octets(graine.as_bytes()));
        Ok(o.into())
    })
}

struct Source(Function);

impl Segments for Source {
    async fn fetch(&self, n: u32) -> Result<Vec<u8>> {
        let p = self.0.call1(&JsValue::NULL, &n.into());
        let v = attendre(p.map(|v| Promise::resolve(&v))).await;
        v.ok()
            .and_then(|v| v.dyn_into::<Uint8Array>().ok())
            .map(|a| a.to_vec())
            .ok_or(Error::PaquetCorrompu)
    }
}

/// Relit l'unique fichier d'un paquet : engagement vérifié contre la graine `r`, puis chaque morceau.
#[wasm_bindgen(js_name = lireFichier, unchecked_return_type = "Promise<FichierLu>")]
pub fn lire_fichier(
    provider: &Provider,
    r: &Uint8Array,
    morceaux: u32,
    #[wasm_bindgen(unchecked_param_type = "(n: number) => Promise<Uint8Array>")] segment: Function,
) -> Promise {
    let p = Rc::new(Web(provider.clone()));
    let r = Zeroizing::new(r.to_vec());
    future_to_promise(async move {
        let (r, src) = (Seed::from_slice(&r).map_err(js_err)?, Source(segment));
        let (_, engagement) = read_header(&src.fetch(0).await.map_err(js_err)?).map_err(js_err)?;
        let cles = content_keys_checked(&p, &r, &engagement)
            .await
            .map_err(js_err)?;
        let rd = Reader::open(&p, src, morceaux, &cles)
            .await
            .map_err(js_err)?;
        let contenu = Zeroizing::new(rd.item(0).await.map_err(js_err)?);
        let e = &rd.manifest().items[0];
        let o = Object::new();
        set(&o, "nom", e.name.as_str());
        set(&o, "mime", e.mime.as_str());
        set(&o, "octets", octets(&contenu));
        Ok(o.into())
    })
}
