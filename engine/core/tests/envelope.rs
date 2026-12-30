// Clés du contenu, comparées à celles de Node, et contrat du fournisseur natif (lots, poignées,
// aléa qui échoue).
mod support;

use shhdrop_core::envelope::{content_keys, content_keys_checked, new_seed};
use shhdrop_core::native::RustCrypto;
use shhdrop_core::platform::{Key, KeyHandle, Platform};
use shhdrop_core::{Error, KLien, KMdp, Seed};
use std::cell::RefCell;
use std::rc::Rc;
use support::{block_on, hex, no_random, platform, unhex};
use zeroize::Zeroizing;

// Vecteurs fixes calculés par un script Node indépendant (node:crypto) :
// R = 32 × 0x03.
const V_K_CONTENU: &str = "ef08e342beeeb7c47a5df739869634808022487f6ff30d240b54cb218d1e4bff";
const V_ENGAGEMENT: &str = "41c12c1f2f51bdaf632eb1d8d7d4aa0f78cdf11fa08fab30c4863f85afc57393";

fn r() -> Seed {
    Seed::from_bytes([3; 32])
}
fn import(p: &Rc<RustCrypto>, raw: &str) -> Key<RustCrypto> {
    let k: [u8; 32] = unhex(raw).try_into().unwrap();
    block_on(Key::import(p, Zeroizing::new(k))).unwrap()
}

#[test]
fn engagement_de_node() {
    let c = block_on(content_keys(&platform(1), &r())).unwrap();
    assert_eq!(hex(&c.engagement), V_ENGAGEMENT);
}

#[test]
fn k_contenu_egale_hkdf_de_r() {
    // Node déchiffre ce que K_contenu chiffre : ici, la clé de Node importée déchiffre.
    let p = platform(1);
    let c = block_on(content_keys(&p, &r())).unwrap();
    let ct = block_on(c.k_contenu.seal_batch(b"", &[[0; 12]], b"AAAAA", 5)).unwrap();
    let node = import(&p, V_K_CONTENU);
    let pt = block_on(node.open_batch(b"", &[[0; 12]], &ct, 21)).unwrap();
    assert_eq!(&pt[..], b"AAAAA");
}

#[test]
fn engagement_faux_refuse_juste_memes_cles() {
    let p = platform(3);
    let good = unhex(V_ENGAGEMENT);
    let c = block_on(content_keys_checked(&p, &r(), &good)).unwrap();
    assert_eq!(hex(&c.engagement), V_ENGAGEMENT);
    // Même K_contenu que content_keys : même chiffré pour le même nonce.
    let plain = [0x41u8; 16];
    let a = block_on(c.k_contenu.seal_batch(b"", &[[0; 12]], &plain, 16)).unwrap();
    let c2 = block_on(content_keys(&p, &r())).unwrap();
    let b = block_on(c2.k_contenu.seal_batch(b"", &[[0; 12]], &plain, 16)).unwrap();
    assert_eq!(a, b);
    let mut bad = good.clone();
    bad[0] ^= 1;
    let mut bad_last = good.clone();
    bad_last[31] ^= 0x80;
    let other_r = new_seed(&*p).unwrap();
    for (seed, eng) in [
        (&r(), &bad[..]),
        (&r(), &bad_last[..]),
        (&other_r, &good[..]),
        (&r(), &good[..31]),
        (&r(), &[&good[..], &[0]].concat()[..]),
        (&r(), &[][..]),
    ] {
        let got = block_on(content_keys_checked(&p, seed, eng));
        assert_eq!(got.err(), Some(Error::PaquetCorrompu), "{}", hex(eng));
    }
}

#[test]
fn tailles_refusees() {
    for n in [31, 33] {
        assert_eq!(
            KLien::from_slice(&vec![1; n]).unwrap_err(),
            Error::TailleInvalide
        );
        assert_eq!(
            KMdp::from_slice(&vec![1; n]).unwrap_err(),
            Error::TailleInvalide
        );
        assert_eq!(
            Seed::from_slice(&vec![1; n]).unwrap_err(),
            Error::GraineInvalide
        );
    }
}

#[test]
fn aleatoire_qui_echoue() {
    // Jamais de graine nulle à la place : l'erreur remonte.
    let p = no_random();
    assert_eq!(new_seed(&*p).unwrap_err(), Error::AleatoireIndisponible);
}

#[test]
fn aucune_etiquette_v1() {
    let src = concat!(env!("CARGO_MANIFEST_DIR"), "/src");
    let mut lus = 0;
    for f in std::fs::read_dir(src).unwrap() {
        let f = f.unwrap().path();
        let s = std::fs::read_to_string(&f).unwrap();
        assert!(!s.contains("shhdrop/v1/"), "{}", f.display());
        lus += 1;
    }
    assert!(lus > 10, "{lus} fichiers lus");
}

// --- Contrat du fournisseur natif ---

#[test]
fn lot_concatenation_des_morceaux() {
    let p = platform(1);
    let k = import(&p, V_K_CONTENU);
    let plain: Vec<u8> = (0..300u32).map(|i| i as u8).collect();
    let nonces = [[1u8; 12], [2; 12], [3; 12]];
    let ct = block_on(k.seal_batch(b"ad", &nonces, &plain, 100)).unwrap();
    assert_eq!(ct.len(), 3 * 116);
    for (i, n) in nonces.iter().enumerate() {
        let one = block_on(k.seal_batch(b"ad", &[*n], &plain[i * 100..][..100], 100));
        assert_eq!(one.unwrap(), ct[i * 116..][..116], "morceau {i}");
    }
    let pt = block_on(k.open_batch(b"ad", &nonces, &ct, 116)).unwrap();
    assert_eq!(&pt[..], &plain[..]);
    // Lot vide : rien à chiffrer.
    assert!(
        block_on(k.seal_batch(b"ad", &[], &[], 100))
            .unwrap()
            .is_empty()
    );
    assert!(
        block_on(k.open_batch(b"ad", &[], &[], 116))
            .unwrap()
            .is_empty()
    );
    // Un seul morceau altéré, un autre nonce ou d'autres AD : tout le lot est refusé.
    let mut t = ct.clone();
    t[2 * 116 + 5] ^= 1;
    let swapped = [nonces[1], nonces[0], nonces[2]];
    for (n, ad, c) in [
        (&nonces, &b"ad"[..], &t),
        (&swapped, &b"ad"[..], &ct),
        (&nonces, &b"ae"[..], &ct),
    ] {
        let got = block_on(k.open_batch(ad, n, c, 116));
        assert_eq!(got.unwrap_err(), Error::PaquetCorrompu);
    }
}

#[test]
fn lot_mal_forme() {
    let p = platform(1);
    let k = import(&p, V_K_CONTENU);
    let n2 = [[0u8; 12], [1; 12]];
    for (plain, chunk) in [
        (&[0u8; 199][..], 100),
        (&[0; 201][..], 100),
        (&[0; 0][..], 0),
    ] {
        let got = block_on(k.seal_batch(b"", &n2, plain, chunk));
        assert_eq!(got.unwrap_err(), Error::ChiffrementEchec, "{chunk}");
    }
    for (cipher, chunk_ct) in [
        (&[0u8; 231][..], 116),
        (&[0; 233][..], 116),
        (&[0; 30][..], 15),
        (&[0; 32][..], 16),
        (&[0; 0][..], 0),
    ] {
        let got = block_on(k.open_batch(b"", &n2, cipher, chunk_ct));
        assert_eq!(got.unwrap_err(), Error::PaquetCorrompu, "{chunk_ct}");
    }
    // Tailles qui débordent : refus, pas de panique.
    let got = block_on(k.seal_batch(b"", &n2, &[0; 4], usize::MAX));
    assert_eq!(got.unwrap_err(), Error::ChiffrementEchec);
    let got = block_on(k.open_batch(b"", &n2, &[0; 4], usize::MAX));
    assert_eq!(got.unwrap_err(), Error::PaquetCorrompu);
}

/// Fournisseur espion : délègue à RustCrypto et note chaque import et chaque oubli.
struct Spy {
    inner: RustCrypto,
    imported: RefCell<Vec<u32>>,
    dropped: RefCell<Vec<u32>>,
}

impl Platform for Spy {
    type Opened = shhdrop_core::platform::SecretBuf;

    fn random(&self, out: &mut [u8]) -> shhdrop_core::Result<()> {
        self.inner.random(out)
    }
    async fn aes_import(&self, key: Zeroizing<[u8; 32]>) -> shhdrop_core::Result<u32> {
        let h = self.inner.aes_import(key).await?;
        self.imported.borrow_mut().push(h);
        Ok(h)
    }
    async fn aes_seal_batch(
        &self,
        k: KeyHandle,
        ad: &[u8],
        nonces: &[[u8; 12]],
        plain: &[u8],
        chunk: usize,
    ) -> shhdrop_core::Result<Vec<u8>> {
        self.inner.aes_seal_batch(k, ad, nonces, plain, chunk).await
    }
    async fn aes_open_batch(
        &self,
        k: KeyHandle,
        ad: &[u8],
        nonces: &[[u8; 12]],
        cipher: &[u8],
        chunk_ct: usize,
    ) -> shhdrop_core::Result<shhdrop_core::platform::SecretBuf> {
        self.inner
            .aes_open_batch(k, ad, nonces, cipher, chunk_ct)
            .await
    }
    fn aes_drop(&self, k: KeyHandle) {
        self.dropped.borrow_mut().push(k.raw());
        self.inner.aes_drop(k);
    }
}

fn spy() -> Rc<Spy> {
    Rc::new(Spy {
        inner: RustCrypto::new(Box::new(support::splitmix(1))),
        imported: RefCell::new(vec![]),
        dropped: RefCell::new(vec![]),
    })
}

#[test]
fn chaque_cle_est_oubliee_a_sa_destruction() {
    let p = spy();
    {
        let c = block_on(content_keys(&p, &r())).unwrap();
        let _k = import_spy(&p, 2);
        assert_eq!(p.dropped.borrow().len(), 0);
        drop(c);
        assert_eq!(*p.dropped.borrow(), vec![p.imported.borrow()[0]]);
    }
    // Fin de portée : toutes les clés importées oubliées, chacune une seule fois.
    let mut imported = p.imported.borrow().clone();
    let mut dropped = p.dropped.borrow().clone();
    imported.sort_unstable();
    dropped.sort_unstable();
    assert_eq!(imported.len(), 2);
    assert_eq!(imported, dropped);
    // Engagement faux : aucune clé importée, donc rien à oublier.
    let p = spy();
    let bad = [0u8; 32];
    assert!(block_on(content_keys_checked(&p, &r(), &bad)).is_err());
    assert!(p.imported.borrow().is_empty() && p.dropped.borrow().is_empty());
}

#[test]
fn poignees_jamais_reutilisees() {
    let p = spy();
    let k1 = import_spy(&p, 1);
    let k2 = import_spy(&p, 2);
    let ct = block_on(k1.seal_batch(b"", &[[0; 12]], b"abc", 3)).unwrap();
    // Autre clé : refus.
    let got = block_on(k2.open_batch(b"", &[[0; 12]], &ct, 19));
    assert_eq!(got.unwrap_err(), Error::PaquetCorrompu);
    drop(k1);
    let _k3 = import_spy(&p, 1);
    let mut ids = p.imported.borrow().clone();
    ids.sort_unstable();
    ids.dedup();
    assert_eq!(ids.len(), 3, "une poignée oubliée n'est jamais redonnée");
}

fn import_spy(p: &Rc<Spy>, b: u8) -> Key<Spy> {
    block_on(Key::import(p, Zeroizing::new([b; 32]))).unwrap()
}

#[test]
#[cfg(debug_assertions)]
#[should_panic(expected = "nonce répété dans un lot")]
fn nonce_repete_dans_un_lot() {
    let p = platform(1);
    let k = import(&p, V_K_CONTENU);
    let _ = block_on(k.seal_batch(b"", &[[1; 12], [2; 12], [1; 12]], &[0; 3], 1));
}

#[test]
fn random_du_fournisseur() {
    let p = platform(1);
    let mut a = [0u8; 32];
    let mut b = [0u8; 32];
    p.random(&mut a).unwrap();
    p.random(&mut b).unwrap();
    assert_ne!(a, b);
    assert_eq!(
        no_random().random(&mut a).unwrap_err(),
        Error::AleatoireIndisponible
    );
}
