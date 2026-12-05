// Partages sans bourrage (D42-99, docs/conception/specs/2026-12-05-sans-bourrage.md) :
// vecteurs communs engine/vectors/v7-sans-bourrage.json (calculés par Python, rejoués aussi par
// le site et le serveur Go), puis des paquets complets scellés à leur taille réelle et rouverts
// par le lecteur, à côté d'un paquet au palier (ancien format, toujours lu).
mod support;

use serde_json::Value;
use shhdrop_core::elements::{ElementSealer, FinalEntry, FinalKind, seal_final_forme};
use shhdrop_core::envelope::{ContentKeys, content_keys, new_seed};
use shhdrop_core::format::{
    CHUNK, CHUNK_CT, HEADER, PAID_BUCKETS, Palier, READ_MAX_BUCKET, SEG_CHUNKS, bucket_for,
    bucket_for_palier, bucket_lisible, exact_bucket, final_bucket, segment_count, segment_size,
};
use shhdrop_core::native::RustCrypto;
use shhdrop_core::reader::{Reader, Segments};
use shhdrop_core::{Error, Result};
use std::rc::Rc;
use support::{block_on, platform};
use zeroize::Zeroizing;

const C: u64 = CHUNK as u64;

fn palier(s: &str) -> Palier {
    match s {
        "gratuit" => Palier::Gratuit,
        "plus" => Palier::Plus,
        "pro" => Palier::Pro,
        _ => panic!("{s}"),
    }
}

#[test]
fn vecteurs_communs() {
    let v: Value =
        serde_json::from_str(include_str!("../../vectors/v7-sans-bourrage.json")).unwrap();
    assert_eq!(
        u64::from(READ_MAX_BUCKET),
        v["read_max_bucket"].as_u64().unwrap()
    );
    assert_eq!(READ_MAX_BUCKET, PAID_BUCKETS[3]);
    for (nom, b) in v["max_bucket"].as_object().unwrap() {
        assert_eq!(u64::from(palier(nom).max_bucket()), b.as_u64().unwrap());
    }
    let mut n = 0;
    for c in v["exact_bucket"].as_array().unwrap() {
        let d = c["data_end"].as_u64().unwrap();
        let p = palier(c["palier"].as_str().unwrap());
        let got = exact_bucket(d, p);
        match (c.get("bucket"), c.get("error").and_then(Value::as_str)) {
            (Some(b), _) => assert_eq!(got, Ok(b.as_u64().unwrap() as u32), "{c}"),
            (None, Some("trop_gros")) => assert_eq!(got, Err(Error::TropGros), "{c}"),
            (None, Some("taille_invalide")) => assert_eq!(got, Err(Error::TailleNonSure), "{c}"),
            _ => panic!("{c}"),
        }
        // Les deux formes de création : sans bourrage, la taille réelle ; sinon le palier.
        assert_eq!(final_bucket(d, p, true), got);
        assert_eq!(final_bucket(d, p, false), bucket_for_palier(d, p));
        n += 1;
    }
    assert!(n > 60);
    let mut oui = 0;
    for c in v["bucket_lisible"].as_array().unwrap() {
        let d = c["data_end"].as_u64().unwrap();
        let b = u32::try_from(c["bucket"].as_u64().unwrap()).unwrap();
        let ok = c["ok"].as_bool().unwrap();
        assert_eq!(bucket_lisible(d, b), ok, "{c}");
        oui += usize::from(ok);
    }
    assert!(oui > 20);
}

/// Tout ce que le lecteur d'avant acceptait reste lisible : palier canonique (formule Pro) de
/// chaque fin des données jusqu'à 20 Gio ; en plus, l'ancien palier de 30 Gio (D42-81).
#[test]
fn anciens_partages_toujours_lisibles() {
    for d in [
        0,
        1,
        C - 1,
        C,
        15 * C,
        15 * C + 1,
        1 << 30,
        2 << 30,
        3 << 30,
        20 << 30,
    ] {
        let b = bucket_for_palier(d, Palier::Pro).unwrap();
        assert!(bucket_lisible(d, b), "{d}");
    }
    assert!(bucket_lisible(25 << 30, 491_521));
    assert!(bucket_lisible(30 << 30, 491_521));
    assert!(!bucket_lisible((30 << 30) + 1, 491_521));
    assert!(!bucket_lisible(0, 0));
    assert!(!bucket_lisible(0, READ_MAX_BUCKET + 1));
}

fn keys(p: &Rc<RustCrypto>) -> ContentKeys<RustCrypto> {
    block_on(content_keys(p, &new_seed(&**p).unwrap())).unwrap()
}

/// Octets pseudo-aléatoires déterministes.
fn pseudo(n: u64, seed: u32) -> Vec<u8> {
    let mut x = seed.wrapping_mul(2_654_435_761).wrapping_add(1);
    (0..n)
        .map(|_| {
            x = x.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            (x >> 24) as u8
        })
        .collect()
}

/// Paquet du serveur, assemblé comme finalize : pièces à leur place, trous d'aléa (ici des
/// 0xA5), en-tête au début du segment 0, morceau du manifeste à la fin du dernier segment.
struct Paquet(Vec<Vec<u8>>);

impl Segments for &Paquet {
    async fn fetch(&self, n: u32) -> Result<Vec<u8>> {
        self.0.get(n as usize).cloned().ok_or(Error::PaquetCorrompu)
    }
}

fn assembler(
    bucket: u32,
    header: &[u8],
    tail: &[u8],
    elements: &[(&ElementSealer<RustCrypto>, &[Vec<u8>])],
) -> Paquet {
    let mut segs: Vec<Vec<u8>> = (0..segment_count(bucket))
        .map(|n| vec![0xA5; segment_size(bucket, n).unwrap()])
        .collect();
    for (el, pieces) in elements {
        for (pc, ct) in el.pieces().iter().zip(pieces.iter()) {
            let s = &mut segs[pc.seg as usize];
            let at = if pc.seg == 0 && pc.from == 0 {
                0
            } else {
                (if pc.seg == 0 { HEADER } else { 0 }) + pc.from as usize * CHUNK_CT
            };
            s[at..at + ct.len()].copy_from_slice(ct);
        }
    }
    segs[0][..HEADER].copy_from_slice(header);
    let last = segs.last_mut().unwrap();
    let at = last.len() - CHUNK_CT;
    last[at..].copy_from_slice(tail);
    Paquet(segs)
}

fn chiffrer(
    p: &Rc<RustCrypto>,
    data: &[u8],
    first: u64,
) -> (ElementSealer<RustCrypto>, Vec<Vec<u8>>) {
    let el = block_on(ElementSealer::new(p, data.len() as u64, first)).unwrap();
    let pieces = (0..el.pieces().len())
        .map(|j| {
            let (lo, hi) = el.range(j).unwrap();
            block_on(el.piece(j, &data[lo as usize..hi as usize])).unwrap()
        })
        .collect();
    (el, pieces)
}

fn entree(kind: FinalKind, name: &str, size: u64, first: u64, k: [u8; 32]) -> FinalEntry {
    FinalEntry {
        kind,
        name: name.into(),
        mime: "application/octet-stream".into(),
        size,
        first,
        k: Zeroizing::new(k),
        sha256: None,
    }
}

/// Note de 10 octets (morceau 0), petit fichier (morceaux 1 et 2) et fichier de 9 Mio
/// (segments 1 à 3, fin au morceau 16 du segment 3) : comme le partage de v2.json.
fn partage(
    p: &Rc<RustCrypto>,
    sans_bourrage: bool,
) -> (u32, Paquet, ContentKeys<RustCrypto>, [Vec<u8>; 3]) {
    let note = "Allo été".as_bytes().to_vec();
    let petit = pseudo(100_000, 1);
    let grand = pseudo(9 << 20, 2);
    let (en, pn) = chiffrer(p, &note, 0);
    let (ep, pp) = chiffrer(p, &petit, 1);
    let (eg, pg) = chiffrer(p, &grand, 64);
    let k = keys(p);
    let entries = [
        entree(FinalKind::Text, "note", note.len() as u64, 0, *en.k()),
        entree(
            FinalKind::File(None),
            "petit.bin",
            petit.len() as u64,
            1,
            *ep.k(),
        ),
        entree(
            FinalKind::File(None),
            "grand.bin",
            grand.len() as u64,
            64,
            *eg.k(),
        ),
    ];
    let fin = block_on(seal_final_forme(
        &entries,
        &k,
        None,
        None,
        Palier::Gratuit,
        None,
        sans_bourrage,
    ))
    .unwrap();
    let paquet = assembler(
        fin.bucket,
        &fin.header,
        &fin.tail,
        &[
            (&en, pn.as_slice()),
            (&ep, pp.as_slice()),
            (&eg, pg.as_slice()),
        ],
    );
    (fin.bucket, paquet, k, [note, petit, grand])
}

fn lire_tout(
    p: &Rc<RustCrypto>,
    paquet: &Paquet,
    bucket: u32,
    k: &ContentKeys<RustCrypto>,
) -> Result<Vec<Vec<u8>>> {
    let rd = block_on(Reader::open(p, paquet, bucket, k))?;
    (0..rd.manifest().items.len())
        .map(|i| block_on(rd.item(i)))
        .collect()
}

#[test]
fn partage_a_sa_taille_reelle_scelle_puis_relu() {
    let p = platform(99);
    // Fin des données : 64 + 144 morceaux (9 Mio) = 208 morceaux ; + le manifeste : 209.
    let (b, paquet, k, data) = partage(&p, true);
    assert_eq!(b, 209);
    assert_eq!(
        segment_count(b),
        4,
        "4 segments au lieu des 7 du palier 400"
    );
    assert_eq!(b, exact_bucket(208 * C, Palier::Gratuit).unwrap());
    let lu = lire_tout(&p, &paquet, b, &k).unwrap();
    assert_eq!(lu, data);
    // Le même paquet annoncé au palier (400) ou à un autre nombre : refusé (morceau du
    // manifeste chiffré sous nonce(B − 1, dernier), tailles des segments).
    for faux in [208, 210, 400] {
        assert_eq!(
            block_on(Reader::open(&p, &paquet, faux, &k)).err(),
            Some(Error::PaquetCorrompu),
            "{faux}"
        );
    }
}

#[test]
fn partage_au_palier_toujours_relu() {
    let p = platform(100);
    let (b, paquet, k, data) = partage(&p, false);
    assert_eq!(b, 400, "palier canonique, comme v2.json");
    assert_eq!(lire_tout(&p, &paquet, b, &k).unwrap(), data);
    assert_eq!(
        block_on(Reader::open(&p, &paquet, 209, &k)).err(),
        Some(Error::PaquetCorrompu)
    );
}

#[test]
fn bornes_de_la_taille_reelle() {
    // Texte seul vide, petite note, segment plein, plus grand partage de chaque formule.
    assert_eq!(exact_bucket(0, Palier::Gratuit), Ok(1));
    assert_eq!(exact_bucket(1, Palier::Gratuit), Ok(2));
    assert_eq!(exact_bucket(64 * C, Palier::Gratuit), Ok(SEG_CHUNKS + 1));
    assert_eq!(exact_bucket(2 << 30, Palier::Gratuit), Ok(32_769));
    assert_eq!(
        exact_bucket((2 << 30) + 1, Palier::Gratuit),
        Err(Error::TropGros)
    );
    assert_eq!(exact_bucket(10 << 30, Palier::Plus), Ok(163_841));
    assert_eq!(exact_bucket(20 << 30, Palier::Pro), Ok(327_681));
    assert_eq!(
        exact_bucket((20 << 30) + 1, Palier::Pro),
        Err(Error::TropGros)
    );
    // Jamais plus grand que le palier : la taille réelle ne coûte jamais plus de disque.
    for d in (0..(2u64 << 30)).step_by(7_777_777) {
        assert!(exact_bucket(d, Palier::Gratuit).unwrap() <= bucket_for(d).unwrap());
    }
}
