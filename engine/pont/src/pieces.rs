//! Photos, vocaux et fichiers sur le disque : un dossier par pièce, un enregistrement scellé par segment.
use crate::coffret::{Cle, Coffret};
use crate::flux::Lien;
use crate::porte::Mot;
use crate::trame::{Recu, Secret};
use shhdrop_core::encoding::b64u;
use shhdrop_core::fichier::{plage, segments_utiles};
use shhdrop_messagerie::Ik;
use shhdrop_messagerie::discussions::PETIT_MAX;
use shhdrop_messagerie::traces::Traces;
use zeroize::Zeroizing;

pub type Id = [u8; 16];

pub struct Piece {
    coffret: Coffret,
    nom: String,
    /// Nom sur le disque.
    pub dossier: String,
}

/// Ce que la personne joint : un fichier du téléphone, ou des octets jamais écrits en clair sur le disque.
pub enum Joint {
    Fichier(String),
    Ici(Secret),
}

impl Joint {
    /// Ce qui est joint à la demande `r`, et sa taille ; `o` : ses octets, s'ils y sont.
    pub fn lire(r: &Recu, o: Option<Secret>) -> Option<(Self, u64)> {
        Some(match o {
            Some(o) => {
                let taille = o.len() as u64;
                (Self::Ici(o), taille)
            }
            None => (
                Self::Fichier(r.mot("chemin")?.to_owned()),
                r.entier("taille")?,
            ),
        })
    }
}

/// Refuse « traces » la photo ou la vidéo qui dit d'où elle vient. Seul ce qui n'est ni l'image ni le son est lu.
pub async fn sobre(l: &Lien, joint: &Joint, taille: u64, video: bool) -> Result<(), Mot> {
    const PAS: u64 = 256 << 10;
    let (mut t, mut de) = (Traces::nouveau(video), 0);
    while de < taille {
        let a = (de + PAS).min(taille);
        let lu;
        let o = match joint {
            Joint::Ici(o) => o.get(de as usize..a as usize),
            Joint::Fichier(chemin) => {
                lu = match taille > PETIT_MAX {
                    true => l.lire_original(chemin, de, a).await,
                    false => l.lire_source(chemin, de, a).await,
                };
                lu.as_ref().map(|o| &o[..])
            }
        };
        let o = o.filter(|o| o.len() as u64 == a - de).ok_or("stockage")?;
        t.lire(o).map_err(|_| "traces")?;
        de = a.saturating_add(t.sauter());
    }
    t.finir().map_err(|_| "traces")
}

impl Piece {
    pub fn nouvelle(cle: &Cle, ik: &Ik, id: &Id) -> Self {
        let (coffret, nom) = (
            Coffret::nouveau(cle),
            format!("p/{}/{}", b64u(ik), b64u(id)),
        );
        let dossier = coffret.range(&nom);
        Self {
            coffret,
            nom,
            dossier,
        }
    }

    pub fn sceller(&self, de: u64, clair: &[u8]) -> Option<Secret> {
        let nom = format!("{}/{de}", self.nom);
        self.coffret.sceller(&nom, clair).ok()
    }

    pub fn ouvrir(&self, de: u64, scelle: &[u8]) -> Option<Secret> {
        let range = self.coffret.range(&format!("{}/{de}", self.nom));
        Some(self.coffret.ouvrir(&range, scelle)?.1)
    }

    /// Scelle ici, segment par segment, ce qui est joint ; faux s'il a changé de taille ou si le disque est plein.
    pub async fn copier(&self, l: &Lien, joint: &Joint, taille: u64) -> bool {
        for n in 0..segments_utiles(taille) as u32 {
            let (de, a) = plage(taille, n);
            let clair = match joint {
                Joint::Fichier(chemin) => l.lire_source(chemin, de, a).await,
                Joint::Ici(o) => o
                    .get(de as usize..a as usize)
                    .map(|o| Zeroizing::new(o.to_vec())),
            };
            let Some(clair) = clair else {
                return false;
            };
            if clair.len() as u64 != a - de {
                return false;
            }
            let Some(o) = self.sceller(de, &clair) else {
                return false;
            };
            if !l.ecrire_piece(&self.dossier, de, o).await {
                return false;
            }
        }
        true
    }

    pub async fn segment(&self, l: &Lien, taille: u64, n: u32) -> Option<Secret> {
        let (de, a) = plage(taille, n);
        let o = l.lire_piece(&self.dossier, de).await?;
        self.ouvrir(de, &o).filter(|o| o.len() as u64 == a - de)
    }

    pub async fn entiere(&self, l: &Lien, taille: u64) -> Option<Secret> {
        let mut tout = Zeroizing::new(Vec::with_capacity(taille as usize));
        for n in 0..segments_utiles(taille) as u32 {
            tout.extend_from_slice(&self.segment(l, taille, n).await?);
        }
        (tout.len() as u64 == taille).then_some(tout)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn un_segment_ne_s_ouvre_qu_a_sa_place() {
        let (k, ik) = (Cle::new([1; 32]), [2; 32]);
        let a = Piece::nouvelle(&k, &ik, &[3; 16]);
        let b = Piece::nouvelle(&k, &ik, &[4; 16]);
        let o = a.sceller(0, b"photo").unwrap();
        assert_eq!(a.ouvrir(0, &o).unwrap()[..], *b"photo");
        assert!(a.ouvrir(1, &o).is_none(), "autre place");
        assert!(b.ouvrir(0, &o).is_none(), "autre pièce");
        assert_ne!(a.dossier, b.dossier);
        assert!(!o.windows(5).any(|x| x == b"photo"));
    }
}
