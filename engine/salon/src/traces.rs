//! Ce qu'une photo ou une vidéo dit d'elle-même : lieu, appareil, date, aperçu. L'app la redessine avant de l'envoyer ;
//! le moteur refuse celle qui en porte encore.
//!
//! Liste fermée : toute partie du fichier qui ne sert pas à l'afficher le fait refuser. L'image et le son ne sont pas
//! décodés, et la date de montage d'une vidéo reste permise : le système l'écrit toujours.

/// Plus grosse partie tenue en mémoire : la table d'une vidéo.
const PARTIE_MAX: usize = 4 << 20;

/// Le fichier dit d'où il vient, ou n'est pas une image ou une vidéo lisible.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Trace;

type Lu<T> = Result<T, Trace>;

#[derive(Clone, Copy)]
enum Etape {
    Debut,
    Jpeg,
    /// Image d'un JPEG, jusqu'à la marque suivante.
    Balayage,
    /// Octets qui restent dans le RIFF.
    Webp(u64),
    /// Vrai : la table est passée.
    Mp4(bool),
    Fini,
}

/// Lecture au fil des octets.
pub struct Traces {
    video: bool,
    etape: Etape,
    tampon: Vec<u8>,
    /// À passer sans lire.
    saute: u64,
    /// À passer, tous nuls.
    vide: u64,
}

/// Photo sans trace : JPEG ou WebP.
pub fn photo_sobre(o: &[u8]) -> bool {
    let mut t = Traces::nouveau(false);
    t.lire(o).and_then(|()| t.finir()).is_ok()
}

impl Traces {
    pub fn nouveau(video: bool) -> Self {
        Self {
            video,
            etape: Etape::Debut,
            tampon: Vec::new(),
            saute: 0,
            vide: 0,
        }
    }

    pub fn lire(&mut self, mut o: &[u8]) -> Lu<()> {
        self.passer(&mut o)?;
        let mut tampon = std::mem::take(&mut self.tampon);
        tampon.extend_from_slice(o);
        let mut reste = &tampon[..];
        while !reste.is_empty() {
            let Some(n) = self.partie(reste)? else {
                break;
            };
            reste = &reste[n..];
            self.passer(&mut reste)?;
        }
        if reste.len() > PARTIE_MAX {
            return Err(Trace);
        }
        self.tampon = reste.to_vec();
        Ok(())
    }

    /// Octets que l'app peut ne pas donner.
    pub fn sauter(&mut self) -> u64 {
        std::mem::take(&mut self.saute)
    }

    /// Le fichier est complet.
    pub fn finir(&self) -> Lu<()> {
        let entier = self.tampon.is_empty() && self.vide == 0;
        let fini = match self.etape {
            Etape::Fini => true,
            Etape::Mp4(table) => table && (self.saute == 0 || self.saute > u64::MAX / 2),
            _ => false,
        };
        (entier && fini).then_some(()).ok_or(Trace)
    }

    fn passer(&mut self, o: &mut &[u8]) -> Lu<()> {
        let k = self.saute.min(o.len() as u64);
        (self.saute, *o) = (self.saute - k, &o[k as usize..]);
        let k = self.vide.min(o.len() as u64);
        let (vides, reste) = o.split_at(k as usize);
        (self.vide, *o) = (self.vide - k, reste);
        vides.iter().all(|x| *x == 0).then_some(()).ok_or(Trace)
    }

    /// Longueur de la partie qui commence `o` ; rien : il en manque.
    fn partie(&mut self, o: &[u8]) -> Lu<Option<usize>> {
        match self.etape {
            Etape::Debut => {
                let Some(tete) = o.first_chunk::<12>() else {
                    return Ok(None);
                };
                let (etape, n) = match tete {
                    [0xFF, 0xD8, 0xFF, ..] if !self.video => (Etape::Jpeg, 2),
                    [b'R', b'I', b'F', b'F', a, b, c, d, b'W', b'E', b'B', b'P'] if !self.video => {
                        let n = u32::from_le_bytes([*a, *b, *c, *d]);
                        (Etape::Webp(u64::from(n).checked_sub(4).ok_or(Trace)?), 12)
                    }
                    [_, _, _, _, b'f', b't', b'y', b'p', ..] if self.video => {
                        (Etape::Mp4(false), 0)
                    }
                    _ => return Err(Trace),
                };
                self.etape = etape;
                Ok(Some(n))
            }
            Etape::Jpeg => self.marque(o),
            Etape::Balayage => {
                let marque = |l: &[u8]| l[0] == 0xFF && !matches!(l[1], 0 | 0xD0..=0xD7);
                let n = match o.windows(2).position(marque) {
                    Some(i) => {
                        self.etape = Etape::Jpeg;
                        i
                    }
                    None => o.len() - usize::from(o.ends_with(&[0xFF])),
                };
                Ok((n > 0 || matches!(self.etape, Etape::Jpeg)).then_some(n))
            }
            Etape::Webp(reste) => {
                let Some([a, b, c, d, t @ ..]) = o.first_chunk::<8>() else {
                    return Ok(None);
                };
                if !matches!(
                    &[*a, *b, *c, *d],
                    b"VP8 " | b"VP8L" | b"VP8X" | b"ALPH" | b"ICCP"
                ) {
                    return Err(Trace);
                }
                self.saute = u64::from(u32::from_le_bytes(*t)).next_multiple_of(2);
                let reste = reste.checked_sub(8 + self.saute).ok_or(Trace)?;
                self.etape = match reste {
                    0 => Etape::Fini,
                    n => Etape::Webp(n),
                };
                Ok(Some(8))
            }
            Etape::Mp4(table) => {
                let Some((nom, tete, taille)) = boite(o)? else {
                    return Ok(None);
                };
                match &nom {
                    b"mdat" => self.saute = taille.map_or(u64::MAX, |t| t - tete as u64),
                    b"free" | b"skip" | b"wide" => self.vide = taille.ok_or(Trace)? - tete as u64,
                    b"ftyp" | b"moov" => {
                        let n = taille.and_then(|n| usize::try_from(n).ok());
                        let n = n.filter(|n| *n <= PARTIE_MAX).ok_or(Trace)?;
                        let Some(o) = o.get(tete..n) else {
                            return Ok(None);
                        };
                        if &nom == b"moov" {
                            boites(&nom, o)?;
                            self.etape = Etape::Mp4(true);
                        } else if table {
                            return Err(Trace);
                        }
                        return Ok(Some(n));
                    }
                    _ => return Err(Trace),
                }
                Ok(Some(tete))
            }
            Etape::Fini => Err(Trace),
        }
    }

    fn marque(&mut self, o: &[u8]) -> Lu<Option<usize>> {
        let (m, taille) = match *o {
            [x, ..] if x != 0xFF => return Err(Trace),
            [_, 0xFF, ..] => return Ok(Some(1)),
            [_, 0xD9, ..] => {
                self.etape = Etape::Fini;
                return Ok(Some(2));
            }
            [_, m, a, b, ..] => (m, usize::from(u16::from_be_bytes([a, b]))),
            _ => return Ok(None),
        };
        if taille < 2 {
            return Err(Trace);
        }
        let Some(corps) = o.get(4..2 + taille) else {
            return Ok(None);
        };
        let permise = match m {
            0xDA => {
                self.etape = Etape::Balayage;
                true
            }
            0xC0..=0xCF | 0xDB | 0xDD => true,
            0xE0 => corps.starts_with(b"JFIF\0") && corps.len() == 14,
            0xE1 => corps.strip_prefix(b"Exif\0\0").is_some_and(exif_sobre),
            0xE2 => corps.starts_with(b"ICC_PROFILE\0"),
            0xED => corps == IPTC_VIDE,
            0xEE => corps.starts_with(b"Adobe") && corps.len() == 12,
            _ => false,
        };
        permise.then_some(Some(2 + taille)).ok_or(Trace)
    }
}

/// Ce que l'iPhone écrit toujours : aucune légende, et l'empreinte de rien.
const IPTC_VIDE: &[u8] = b"Photoshop 3.0\08BIM\x04\x04\0\0\0\0\0\08BIM\x04\x25\0\0\0\0\0\x10\
\xd4\x1d\x8c\xd9\x8f\x00\xb2\x04\xe9\x80\x09\x98\xec\xf8\x42\x7e";

/// Sens, résolution, couleurs et dimensions seulement : les systèmes les écrivent même sur une image redessinée.
fn exif_sobre(t: &[u8]) -> bool {
    let gros = match t.get(..4) {
        Some(b"MM\0*") => true,
        Some(b"II*\0") => false,
        _ => return false,
    };
    let lire = |i: usize, n: usize| {
        let o = t.get(i..i.checked_add(n)?)?.iter();
        let ajoute = |v: usize, x: &u8| v << 8 | usize::from(*x);
        Some(match gros {
            true => o.fold(0, ajoute),
            false => o.rev().fold(0, ajoute),
        })
    };
    // Le nombre d'étiquettes, puis 12 octets chacune, puis où commence la table suivante : un aperçu.
    let table = |i: usize, permises: &[usize]| {
        let n = lire(i, 2)?;
        let mut suite = Some(0);
        for e in (0..n).map(|k| i + 2 + 12 * k) {
            match lire(e, 2)? {
                0x8769 if permises.contains(&0x8769) => suite = Some(lire(e + 8, 4)?),
                x if permises.contains(&x) => {}
                _ => return None,
            }
        }
        (lire(i + 2 + 12 * n, 4)? == 0).then_some(suite?)
    };
    const IMAGE: &[usize] = &[0x112, 0x11A, 0x11B, 0x128, 0x213, 0x8769];
    const PRISE: &[usize] = &[0x9000, 0x9101, 0xA000, 0xA001, 0xA002, 0xA003, 0xA406];
    match lire(4, 4).and_then(|i| table(i, IMAGE)) {
        Some(0) => true,
        Some(i) => table(i, PRISE).is_some(),
        None => false,
    }
}

/// Nom de la boîte qui commence `o`, octets de sa tête, et sa taille entière ; sans taille : jusqu'à la fin du fichier.
type Boite = ([u8; 4], usize, Option<u64>);

fn boite(o: &[u8]) -> Lu<Option<Boite>> {
    let Some([a, b, c, d, nom @ ..]) = o.first_chunk::<8>() else {
        return Ok(None);
    };
    let (tete, taille) = match u32::from_be_bytes([*a, *b, *c, *d]) {
        0 => return Ok(Some((*nom, 8, None))),
        1 => match o.get(8..16).and_then(|o| o.first_chunk()) {
            Some(t) => (16, u64::from_be_bytes(*t)),
            None => return Ok(None),
        },
        n => (8, u64::from(n)),
    };
    if taille < tete as u64 {
        return Err(Trace);
    }
    Ok(Some((*nom, tete, Some(taille))))
}

/// Boîtes de `parent` : celles de l'image et du son, et des boîtes vides.
fn boites(parent: &[u8; 4], mut o: &[u8]) -> Lu<()> {
    let permises: &[&[u8; 4]] = match parent {
        b"moov" => &[b"mvhd", b"trak", b"iods"],
        b"trak" => &[b"tkhd", b"edts", b"mdia"],
        b"mdia" => &[b"mdhd", b"hdlr", b"minf"],
        b"minf" => &[b"vmhd", b"smhd", b"hdlr", b"dinf", b"stbl"],
        b"stbl" => &[
            b"stsd", b"stts", b"ctts", b"cslg", b"stss", b"sdtp", b"stsc", b"stsz", b"stz2",
            b"stco", b"co64", b"sgpd", b"sbgp",
        ],
        _ => return Ok(()),
    };
    while !o.is_empty() {
        let (nom, tete, taille) = boite(o)?.ok_or(Trace)?;
        let n = taille.and_then(|n| usize::try_from(n).ok()).ok_or(Trace)?;
        let corps = o.get(tete..n).ok_or(Trace)?;
        match &nom {
            b"free" | b"skip" => {
                if corps.iter().any(|x| *x != 0) {
                    return Err(Trace);
                }
            }
            // Une piste de données porte le lieu, image par image.
            b"hdlr" if parent == b"mdia" => {
                if !matches!(corps.get(8..12), Some(b"vide" | b"soun")) {
                    return Err(Trace);
                }
            }
            nom if permises.contains(&nom) => {}
            _ => return Err(Trace),
        }
        boites(&nom, corps)?;
        o = &o[n..];
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Photo d'un téléphone, avec lieu, marque, modèle et dates.
    const PHOTO: &[u8] = include_bytes!("../../../app/outils/essai.jpg");
    /// Vidéo avec lieu, marque et modèle.
    const VIDEO: &[u8] = include_bytes!("../tests/video-lieu.mp4");

    fn lire(video: bool, o: &[u8], pas: usize) -> Lu<()> {
        let mut t = Traces::nouveau(video);
        o.chunks(pas).try_for_each(|o| t.lire(o))?;
        t.finir()
    }

    /// Même réponse, quel que soit le découpage.
    fn sobre(video: bool, o: &[u8]) -> bool {
        let l = [1, 7, 4096, usize::MAX].map(|pas| lire(video, o, pas).is_ok());
        assert!(l.iter().all(|x| *x == l[0]), "{l:?}");
        l[0]
    }

    fn jpeg(segments: &[(u8, &[u8])]) -> Vec<u8> {
        let mut o = vec![0xFF, 0xD8];
        for (m, corps) in segments.iter().chain(&[(0xDA, &[3; 10][..])]) {
            o.extend([0xFF, *m]);
            o.extend((corps.len() as u16 + 2).to_be_bytes());
            o.extend(*corps);
        }
        o.extend([1, 0xFF, 0, 2, 0xFF, 0xD0, 3, 0xFF, 0xD9]);
        o
    }

    fn exif(etiquettes: &[u16], suite: u32) -> Vec<u8> {
        let mut o = b"Exif\0\0MM\0*\0\0\0\x08".to_vec();
        o.extend((etiquettes.len() as u16).to_be_bytes());
        for e in etiquettes {
            o.extend(e.to_be_bytes());
            o.extend([0, 3, 0, 0, 0, 1, 0, 1, 0, 0]);
        }
        o.extend(suite.to_be_bytes());
        o
    }

    #[test]
    fn photo_qui_porte_un_lieu_refusee() {
        assert!(!sobre(false, PHOTO));
        // La même, sans ce qu'elle disait d'elle.
        let i = PHOTO.windows(2).position(|x| x == [0xFF, 0xE1]).unwrap();
        let n = usize::from(u16::from_be_bytes([PHOTO[i + 2], PHOTO[i + 3]]));
        let propre = [&PHOTO[..i], &PHOTO[i + 2 + n..]].concat();
        assert!(sobre(false, &propre) && photo_sobre(&propre));
        assert!(!sobre(true, &propre), "pas une vidéo");
        assert!(
            !sobre(false, &[&propre[..], b"suite"].concat()),
            "après la fin"
        );
        assert!(!sobre(false, &propre[..propre.len() - 2]), "coupée");
        assert!(!photo_sobre(b"") && !photo_sobre(b"GIF89a, et la suite"));
    }

    #[test]
    fn seul_ce_qui_affiche_la_photo_passe() {
        let sens = exif(&[0x112, 0x128], 0);
        let profil = [b"ICC_PROFILE\0\x01\x01", &[7; 200][..]].concat();
        let jfif = b"JFIF\0\x01\x01\0\0\x01\0\x01\0\0";
        let bons: &[(u8, &[u8])] = &[
            (0xE0, jfif),
            (0xE1, &sens),
            (0xE2, &profil),
            (0xED, IPTC_VIDE),
        ];
        assert!(sobre(false, &jpeg(bons)));
        for (cas, m, corps) in [
            ("lieu", 0xE1, &exif(&[0x8825], 0)[..]),
            ("marque", 0xE1, &exif(&[0x112, 0x10F], 0)),
            ("date", 0xE1, &exif(&[0x132], 0)),
            ("aperçu", 0xE1, &exif(&[0x112], 40)),
            ("XMP", 0xE1, b"http://ns.adobe.com/xap/1.0/\0<x/>"),
            ("Exif coupé", 0xE1, &sens[..20]),
            ("seconde image", 0xE2, b"MPF\0MM\0*"),
            (
                "légende",
                0xED,
                b"Photoshop 3.0\08BIM\x04\x04\0\0\0\0\0\x02xy",
            ),
            ("commentaire", 0xFE, b"Paris"),
            (
                "aperçu JFIF",
                0xE0,
                b"JFIF\0\x01\x01\0\0\x01\0\x01\x01\x01abc",
            ),
        ] {
            assert!(!sobre(false, &jpeg(&[(m, corps)])), "{cas}");
        }
    }

    /// Début de ce que l'iPhone rend d'une photo redessinée (`app/outils/demarre.dart`).
    const IPHONE: &str = "ffd8ffe000104a46494600010100004800480000ffe1008c4578696600004d4d002a00000008000501120003\
0000000100010000011a0005000000010000004a011b00050000000100000052012800030000000100020000\
87690004000000010000005a00000000000000480000000100000048000000010003a0010003000000010001\
0000a00200040000000100000400a0030004000000010000080000000000ffed003850686f746f73686f7020\
332e30003842494d04040000000000003842494d0425000000000010d41d8cd98f00b204e9800998ecf8427e";

    #[test]
    fn photo_redessinee_par_l_iphone() {
        let mut o: Vec<u8> = (0..IPHONE.len() / 2)
            .map(|i| u8::from_str_radix(&IPHONE[2 * i..2 * i + 2], 16).unwrap())
            .collect();
        o.extend(&jpeg(&[])[2..]);
        assert!(sobre(false, &o));
    }

    #[test]
    fn webp() {
        let riff = |l: &[(&[u8; 4], &[u8])]| {
            let l = l.iter().flat_map(|(nom, corps)| {
                let n = (corps.len() as u32).to_le_bytes();
                [&nom[..], &n, corps, &[0][..corps.len() % 2]].concat()
            });
            let l: Vec<u8> = l.collect();
            let n = (l.len() as u32 + 4).to_le_bytes();
            [b"RIFF", &n[..], b"WEBP", &l].concat()
        };
        assert!(sobre(
            false,
            &riff(&[(b"VP8X", &[0; 10]), (b"VP8 ", &[1; 33])])
        ));
        assert!(!sobre(
            false,
            &riff(&[(b"VP8 ", &[1; 33]), (b"EXIF", b"Paris")])
        ));
        assert!(!sobre(
            false,
            &[&riff(&[(b"VP8 ", b"ab")])[..], b"x"].concat()
        ));
    }

    /// Ce que l'app fera d'une vidéo filmée : la boîte devient vide, sans déplacer les autres.
    fn vider(o: &mut [u8], nom: &[u8; 4]) {
        let i = o.windows(4).position(|x| x == nom).unwrap();
        let n = u32::from_be_bytes(o[i - 4..i].try_into().unwrap()) as usize;
        o[i..i + 4].copy_from_slice(b"free");
        o[i + 4..i - 4 + n].fill(0);
    }

    #[test]
    fn video_qui_porte_un_lieu_refusee() {
        assert!(!sobre(true, VIDEO));
        let mut propre = VIDEO.to_vec();
        vider(&mut propre, b"udta");
        assert!(sobre(true, &propre));
        assert!(!sobre(false, &propre), "pas une photo");
        let change = |de: &[u8; 4], en: &[u8; 4]| {
            let mut o = propre.clone();
            let i = o.windows(4).rposition(|x| x == de).unwrap();
            o[i..i + 4].copy_from_slice(en);
            sobre(true, &o)
        };
        assert!(!change(b"free", b"meta") && !change(b"free", b"uuid"));
        assert!(!change(b"vide", b"meta"), "piste de données");
        assert!(!change(b"moov", b"free"), "sans table");
        let mut cache = propre.clone();
        let i = cache.windows(4).rposition(|x| x == b"free").unwrap();
        cache[i + 4] = 1;
        assert!(!sobre(true, &cache), "boîte vide qui ne l'est pas");
        assert!(!sobre(true, &propre[..propre.len() - 1]), "coupée");
    }

    #[test]
    fn video_lue_sans_ses_images() {
        let mut o = VIDEO.to_vec();
        vider(&mut o, b"udta");
        let (mut t, mut i, mut lus) = (Traces::nouveau(true), 0, 0);
        while i < o.len() {
            let a = (i + 64).min(o.len());
            t.lire(&o[i..a]).unwrap();
            lus += a - i;
            i = a + t.sauter() as usize;
        }
        assert!(t.finir().is_ok() && lus < o.len());
    }

    /// N'importe quels octets : ni arrêt ni boucle.
    #[test]
    fn fichiers_abimes() {
        let mut n = 1u32;
        for (video, o) in [(false, PHOTO), (true, VIDEO)] {
            for _ in 0..2_000 {
                let mut o = o[..o.len().min(3_000)].to_vec();
                for _ in 0..4 {
                    n = n.wrapping_mul(1_103_515_245).wrapping_add(12_345);
                    let i = (n >> 8) as usize % o.len();
                    o[i] = n as u8;
                }
                let _ = lire(video, &o, 512);
            }
        }
    }
}
