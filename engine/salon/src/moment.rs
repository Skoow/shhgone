//! Moment public (conception `docs/conception/specs/2026-12-31-moments-publics-design.md`). Le serveur ne garde que
//! l'énoncé signé et le fichier chiffré ; vecteurs communs `engine/vectors/moment-public-v1.json`, ouverts par
//! `server/internal/lecture`.
//!
//! - **Énoncé**, signé par l'auteur et lu par tous : « shhgone/v1/moment » ‖ jour (u32 gros-boutiste, depuis 1970 UTC) ‖ `ik`
//!   ‖ numéro (16) ‖ sorte (u8) ‖ morceaux (u32) ‖ SHA-256 des octets chiffrés.
//! - **Geste** de l'auteur : « shhgone/v1/geste-moment » ‖ jour ‖ geste (u8) ‖ `ik` ‖ numéro ‖ SHA-256(texte).
//! - **Signalement** : « shhgone/v1/signalement-moment » ‖ jour ‖ `ik` de qui signale ‖ numéro ‖ motif (u8).
use crate::error::{Error, Result};
use crate::identite::CleIdentite;
use crate::signalement::Motif;
use ed25519_dalek::{Signature, Signer, VerifyingKey};
use sha2::{Digest, Sha256};
use shhdrop_core::aes::{Alea, CleAes};
use shhdrop_core::fichier::{Fichier, plage};
use shhdrop_core::format::{BUCKETS, CHUNK, CHUNK_CT, bucket_for, nonce, segment_count};
use shhdrop_core::kdf::{hkdf, sha256};
use zeroize::Zeroizing;

pub const ETIQUETTE_MOMENT: &[u8] = b"shhgone/v1/moment";
pub const ETIQUETTE_GESTE_MOMENT: &[u8] = b"shhgone/v1/geste-moment";
pub const ETIQUETTE_SIGNALEMENT_MOMENT: &[u8] = b"shhgone/v1/signalement-moment";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum SorteMoment {
    Photo = 1,
    Video,
}

impl SorteMoment {
    pub fn lire(n: u64) -> Option<Self> {
        [Self::Photo, Self::Video]
            .into_iter()
            .find(|s| *s as u64 == n)
    }

    /// Morceaux au plus (D42-290).
    const fn palier_max(self) -> u32 {
        match self {
            Self::Photo => 80,
            Self::Video => 800,
        }
    }

    /// Octets au plus : un peu moins de 5 Mio pour une photo, de 50 Mio pour une vidéo.
    pub const fn taille_max(self) -> u64 {
        (self.palier_max() as u64 - 1) * CHUNK as u64
    }
}

/// Graine du fichier d'un Moment : qui connaît l'auteur (`ik`) et le numéro (`m`) la retrouve.
pub fn graine_moment(ik: &[u8; 32], m: &[u8; 16]) -> Zeroizing<[u8; 32]> {
    hkdf(&[&ik[..], m].concat(), "shhgone/v1/moment-cle")
}

/// Fichier d'un Moment à publier. Un segment rescellé rend les mêmes octets : l'empreinte signée les couvre tous,
/// bourrage compris, et rien n'est à garder entre la signature et l'envoi.
pub struct FichierMoment {
    graine: Zeroizing<[u8; 32]>,
    pub sorte: SorteMoment,
    taille: u64,
    morceaux: u32,
}

impl FichierMoment {
    /// `m` : tiré au hasard pour lui. Vide, ou plus de [`SorteMoment::taille_max`] : refusé.
    pub fn nouveau(ik: &[u8; 32], m: &[u8; 16], sorte: SorteMoment, taille: u64) -> Result<Self> {
        if taille == 0 || taille > sorte.taille_max() {
            return Err(Error::TropGrand);
        }
        Ok(Self {
            graine: graine_moment(ik, m),
            sorte,
            taille,
            morceaux: bucket_for(taille).map_err(|_| Error::TropGrand)?,
        })
    }

    pub fn morceaux(&self) -> u32 {
        self.morceaux
    }

    pub fn segments(&self) -> u32 {
        segment_count(self.morceaux)
    }

    /// Octets du fichier `[début, fin)` que porte le segment `n` ; vide : aucun.
    pub fn plage(&self, n: u32) -> (u64, u64) {
        plage(self.taille, n)
    }

    /// Segment `n` prêt à envoyer. `clair` : exactement la [`Self::plage`].
    pub fn sceller(&self, n: u32, clair: &[u8]) -> Result<Vec<u8>> {
        let f = Fichier {
            r: &self.graine,
            k: &hkdf(&*self.graine, "shhgone/v1/moment-morceaux"),
            nom: "",
            mime: match self.sorte {
                SorteMoment::Photo => "image/jpeg",
                SorteMoment::Video => "video/mp4",
            },
            taille: self.taille,
        };
        let cle = CleAes::new(&hkdf(&*self.graine, "shhgone/v1/moment-bourrage"));
        let bourrage = Alea::new(Box::new(move |o| {
            for (i, bloc) in (u64::from(n) << 32..).zip(o.chunks_mut(CHUNK)) {
                let mut s = Vec::with_capacity(CHUNK_CT);
                cle.sceller(&nonce(i, false), b"", &vec![0; bloc.len()], &mut s)?;
                bloc.copy_from_slice(&s[..bloc.len()]);
            }
            Ok(())
        }));
        let r = f.sceller(&bourrage, n, clair, None);
        r.map(|(s, _)| s).map_err(|_| Error::MlsInterne)
    }
}

/// Empreinte des octets chiffrés d'un Moment, segment par segment dans l'ordre.
#[derive(Default)]
pub struct EmpreinteMoment(Sha256);

impl EmpreinteMoment {
    pub fn ajouter(&mut self, segment: &[u8]) {
        self.0.update(segment);
    }

    pub fn finir(self) -> [u8; 32] {
        self.0.finalize().into()
    }
}

/// Ce que l'auteur signe et que tout lecteur vérifie.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MomentSigne {
    pub m: [u8; 16],
    pub sorte: SorteMoment,
    pub morceaux: u32,
    pub jour: u32,
    pub empreinte: [u8; 32],
    pub sig: [u8; 64],
}

impl MomentSigne {
    pub fn signer(
        cle: &CleIdentite,
        m: [u8; 16],
        f: &FichierMoment,
        jour: u32,
        empreinte: [u8; 32],
    ) -> Self {
        let mut s = Self {
            m,
            sorte: f.sorte,
            morceaux: f.morceaux,
            jour,
            empreinte,
            sig: [0; 64],
        };
        s.sig = cle.signataire().sign(&s.enonce(&cle.ik())).to_bytes();
        s
    }

    fn enonce(&self, ik: &[u8; 32]) -> Vec<u8> {
        let (jour, morceaux) = (self.jour.to_be_bytes(), self.morceaux.to_be_bytes());
        let sorte = [self.sorte as u8];
        let l: [&[u8]; 7] = [
            ETIQUETTE_MOMENT,
            &jour,
            ik,
            &self.m,
            &sorte,
            &morceaux,
            &self.empreinte,
        ];
        l.concat()
    }

    /// Signé par `ik`, et d'une taille permise.
    pub fn vaut(&self, ik: &[u8; 32]) -> bool {
        let sig = Signature::from_bytes(&self.sig);
        self.morceaux <= self.sorte.palier_max()
            && BUCKETS.contains(&self.morceaux)
            && VerifyingKey::from_bytes(ik)
                .is_ok_and(|c| c.verify_strict(&self.enonce(ik), &sig).is_ok())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum GesteMoment {
    Lister,
    Supprimer,
    Contester,
    Publier,
}

/// Signature d'un geste de l'auteur. `m` : nul pour lister. `texte` : contestation scellée ; pour publier, la signature
/// de l'énoncé ; sinon vide.
pub fn signer_geste_moment(
    cle: &CleIdentite,
    jour: u32,
    geste: GesteMoment,
    m: &[u8; 16],
    texte: &[u8],
) -> [u8; 64] {
    let (jour, ik) = (jour.to_be_bytes(), cle.ik());
    let l: [&[u8]; 6] = [
        ETIQUETTE_GESTE_MOMENT,
        &jour,
        &[geste as u8],
        &ik,
        m,
        &sha256(texte),
    ];
    cle.signataire().sign(&l.concat()).to_bytes()
}

/// Signature de notre signalement du Moment `m`.
pub fn signer_signalement_moment(
    cle: &CleIdentite,
    jour: u32,
    m: &[u8; 16],
    motif: Motif,
) -> [u8; 64] {
    let (jour, ik) = (jour.to_be_bytes(), cle.ik());
    let l: [&[u8]; 5] = [ETIQUETTE_SIGNALEMENT_MOMENT, &jour, &ik, m, &[motif as u8]];
    cle.signataire().sign(&l.concat()).to_bytes()
}

#[cfg(test)]
mod tests {
    use super::*;
    use shhdrop_core::fichier;

    const M: [u8; 16] = [7; 16];

    #[test]
    fn vecteurs() {
        let f = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../vectors/moment-public-v1.json"
        );
        let v: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(f).unwrap()).unwrap();
        let ik = std::array::from_fn(|i| i as u8);
        let g = graine_moment(&ik, &std::array::from_fn(|i| 200 + i as u8));
        let hex: String = g.iter().map(|o| format!("{o:02x}")).collect();
        assert_eq!(v["graine"], hex);
    }

    fn cle() -> CleIdentite {
        CleIdentite::depuis_graine(&[3; 32])
    }

    #[test]
    fn rescelle_a_l_identique_et_ouvert_par_qui_connait_l_auteur() {
        let ik = cle().ik();
        let clair: Vec<u8> = (0..5_000_000).map(|i: u32| (i % 251) as u8).collect();
        let taille = clair.len() as u64;
        let f = FichierMoment::nouveau(&ik, &M, SorteMoment::Photo, taille).unwrap();
        assert_eq!((f.morceaux(), f.segments()), (80, 2));
        let sceller = |f: &FichierMoment, n| {
            let (a, z) = f.plage(n);
            f.sceller(n, &clair[a as usize..z as usize]).unwrap()
        };
        let l = [0, 1].map(|n| sceller(&f, n));
        assert!([0, 1].map(|n| sceller(&f, n)) == l);
        let autre = FichierMoment::nouveau(&ik, &[8; 16], SorteMoment::Photo, taille).unwrap();
        assert!(sceller(&autre, 1) != l[1]);

        let g = graine_moment(&ik, &M);
        let (lue, k) = fichier::manifeste(&g, 80, &l[1]).unwrap();
        assert_eq!(lue, taille);
        let ouvert = [0, 1].map(|n| {
            fichier::ouvrir(&g, &k, 80, taille, n, &l[n as usize])
                .unwrap()
                .to_vec()
        });
        assert!(ouvert.concat() == clair);
    }

    #[test]
    fn bourrage_sans_repetition() {
        let f = FichierMoment::nouveau(&cle().ik(), &M, SorteMoment::Photo, 1_000_000).unwrap();
        let s = f.sceller(1, &[]).unwrap();
        let blocs: std::collections::HashSet<_> = s.as_chunks::<32>().0.iter().collect();
        assert_eq!(blocs.len(), s.len() / 32);
    }

    #[test]
    fn taille_bornee() {
        let ik = cle().ik();
        for s in [SorteMoment::Photo, SorteMoment::Video] {
            let taille = |t| FichierMoment::nouveau(&ik, &M, s, t).map(|f| f.morceaux());
            assert_eq!(taille(0), Err(Error::TropGrand));
            assert_eq!(taille(s.taille_max()), Ok(s.palier_max()));
            assert_eq!(taille(s.taille_max() + 1), Err(Error::TropGrand));
        }
    }

    #[test]
    fn enonce_signe() {
        let (cle, ik) = (cle(), cle().ik());
        let f = FichierMoment::nouveau(&ik, &M, SorteMoment::Photo, 10).unwrap();
        let s = MomentSigne::signer(&cle, M, &f, 20_819, [9; 32]);
        assert!(s.vaut(&ik));
        assert!(!s.vaut(&CleIdentite::depuis_graine(&[4; 32]).ik()));
        let change = |f: fn(&mut MomentSigne)| {
            let mut x = s.clone();
            f(&mut x);
            x.vaut(&ik)
        };
        assert!(!change(|x| x.m[0] ^= 1));
        assert!(!change(|x| x.sorte = SorteMoment::Video));
        assert!(!change(|x| x.morceaux = 80));
        assert!(!change(|x| x.jour += 1));
        assert!(!change(|x| x.empreinte[0] ^= 1));
        // Trop gros, même signé par une app modifiée.
        let mut gros = s.clone();
        gros.morceaux = 160;
        gros.sig = cle.signataire().sign(&gros.enonce(&ik)).to_bytes();
        assert!(!gros.vaut(&ik));
    }
}
