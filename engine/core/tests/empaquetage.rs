// Empaquetage contigu (décision du propriétaire du 6 décembre 2026, campagne d'essais, n° 23 ;
// spec §41.14) : vecteurs communs engine/vectors/v8-empaquetage.json (calculés par Python,
// rejoués aussi par le site et le serveur Go), puis un paquet complet aux éléments à cheval sur
// des segments, scellé et rouvert par le lecteur.
mod support;

use serde_json::Value;
use shhdrop_core::elements::{
    ElementSealer, FinalEntry, Piece, chunks_needed, data_chunks, seal_final_forme,
};
use shhdrop_core::envelope::{content_keys, new_seed};
use shhdrop_core::format::{CHUNK, CHUNK_CT, HEADER, Palier, segment_count, segment_size};
use shhdrop_core::reader::{Reader, Segments};
use shhdrop_core::{Error, Result};
use support::{block_on, platform};

const C: u64 = CHUNK as u64;

fn palier(s: &str) -> Palier {
    match s {
        "gratuit" => Palier::Gratuit,
        "plus" => Palier::Plus,
        "pro" => Palier::Pro,
        _ => panic!("{s}"),
    }
}

fn erreur(s: &str) -> Error {
    match s {
        "trop_gros" => Error::TropGros,
        "taille_invalide" => Error::TailleNonSure,
        _ => panic!("{s}"),
    }
}

#[test]
fn vecteurs_communs() {
    let v: Value = serde_json::from_str(include_str!("../../vectors/v8-empaquetage.json")).unwrap();
    for (nom, d) in v["data_chunks"].as_object().unwrap() {
        assert_eq!(data_chunks(palier(nom)), d.as_u64().unwrap());
    }
    let p = platform(81);
    let mut n = 0;
    for c in v["pieces"].as_array().unwrap() {
        let (size, first) = (c["size"].as_u64().unwrap(), c["first"].as_u64().unwrap());
        let got = block_on(ElementSealer::new_palier(
            &p,
            size,
            first,
            palier(c["palier"].as_str().unwrap()),
        ));
        match (c.get("pieces"), c.get("error").and_then(Value::as_str)) {
            (Some(want), _) => {
                let want: Vec<Piece> = want
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|x| Piece {
                        seg: x["seg"].as_u64().unwrap() as u32,
                        from: x["from"].as_u64().unwrap() as u32,
                        chunks: x["chunks"].as_u64().unwrap() as u32,
                    })
                    .collect();
                assert_eq!(got.unwrap().pieces(), want, "{c}");
            }
            (None, Some(e)) => assert_eq!(got.err(), Some(erreur(e)), "{c}"),
            _ => panic!("{c}"),
        }
        n += 1;
    }
    assert!(n > 150);
    let mut m = 0;
    for c in v["chunks_needed"].as_array().unwrap() {
        let sizes: Vec<u64> = c["sizes"]
            .as_array()
            .unwrap()
            .iter()
            .map(|x| x.as_u64().unwrap())
            .collect();
        let got = chunks_needed(&sizes);
        match (c.get("chunks"), c.get("error").and_then(Value::as_str)) {
            (Some(k), _) => {
                let k = k.as_u64().unwrap();
                assert_eq!(got, Ok(k), "{c}");
                for (nom, t) in c["tient"].as_object().unwrap() {
                    assert_eq!(k <= data_chunks(palier(nom)), t.as_bool().unwrap(), "{c}");
                }
            }
            (None, Some(e)) => assert_eq!(got.err(), Some(erreur(e)), "{c}"),
            _ => panic!("{c}"),
        }
        m += 1;
    }
    assert!(m > 15);
}

/// Paquet du serveur, assemblé comme finalize : pièces à leur place, trous d'aléa (ici des
/// 0xA5), en-tête au début du segment 0, morceau du manifeste à la fin du dernier segment.
struct Paquet(Vec<Vec<u8>>);

impl Segments for &Paquet {
    async fn fetch(&self, n: u32) -> Result<Vec<u8>> {
        self.0.get(n as usize).cloned().ok_or(Error::PaquetCorrompu)
    }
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

/// Paquet complet, éléments bout à bout à cheval sur des segments (refusé avant : un grand
/// élément partait d'une frontière de segment), avec et sans bourrage : rouvert à l'identique.
#[test]
fn paquet_contigu_scelle_puis_relu() {
    for sans_bourrage in [false, true] {
        let p = platform(82);
        let files = [
            pseudo(100_000, 1),           // morceaux 0-1
            pseudo(4 * 1_048_576 + 5, 2), // morceaux 2-66 : segments 0 et 1
            pseudo(9_000_000, 3),         // morceaux 67-204 : segments 1 à 3
            pseudo(2 * C - 7, 4),         // morceaux 205-206 : segment 3
        ];
        let mut first = 0u64;
        let mut sealed = Vec::new();
        for f in &files {
            let el = block_on(ElementSealer::new(&p, f.len() as u64, first)).unwrap();
            let pieces: Vec<Vec<u8>> = (0..el.pieces().len())
                .map(|j| {
                    let (lo, hi) = el.range(j).unwrap();
                    block_on(el.piece(j, &f[lo as usize..hi as usize])).unwrap()
                })
                .collect();
            first += (f.len() as u64).div_ceil(C);
            sealed.push((el, pieces));
        }
        assert_eq!(first, 207);
        assert_eq!(sealed[1].0.pieces().len(), 2);
        assert_eq!(sealed[2].0.pieces().len(), 3);
        let entries: Vec<FinalEntry> = sealed
            .iter()
            .enumerate()
            .map(|(i, (el, _))| {
                FinalEntry::file(el, None, format!("f{i}"), "application/octet-stream".into())
            })
            .collect();
        let k = block_on(content_keys(&p, &new_seed(&*p).unwrap())).unwrap();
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
        // Fin des données : dans le morceau 206 ; + le morceau du manifeste.
        assert_eq!(fin.bucket, if sans_bourrage { 208 } else { 400 });
        let b = fin.bucket;
        let mut segs: Vec<Vec<u8>> = (0..segment_count(b))
            .map(|n| vec![0xA5; segment_size(b, n).unwrap()])
            .collect();
        for (el, pieces) in &sealed {
            for (pc, ct) in el.pieces().iter().zip(pieces) {
                let s = &mut segs[pc.seg as usize];
                let at = if pc.seg == 0 && pc.from == 0 {
                    0
                } else {
                    (if pc.seg == 0 { HEADER } else { 0 }) + pc.from as usize * CHUNK_CT
                };
                s[at..at + ct.len()].copy_from_slice(ct);
            }
        }
        segs[0][..HEADER].copy_from_slice(&fin.header);
        let last = segs.last_mut().unwrap();
        let at = last.len() - CHUNK_CT;
        last[at..].copy_from_slice(&fin.tail);
        let paquet = Paquet(segs);
        let rd = block_on(Reader::open(&p, &paquet, b, &k)).unwrap();
        for (i, f) in files.iter().enumerate() {
            assert_eq!(rd.manifest().items[i].offset, [0, 2, 67, 205][i] * C);
            assert_eq!(block_on(rd.item(i)).unwrap(), *f, "élément {i}");
        }
    }
}
