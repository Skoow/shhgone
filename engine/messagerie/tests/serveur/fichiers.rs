//! Fichiers des conversations chez le faux serveur, mêmes règles et mêmes octets que
//! `server/internal/boites/fichiers.go`, sans les durées.
use shhdrop_core::format::{segment_count, segment_size};
use shhdrop_messagerie::fichiers::{Quoi, Reponse};
use std::collections::{BTreeMap, BTreeSet};
use zeroize::Zeroizing;

type Id = [u8; 16];
/// Refus « requête » et « fichier ».
const REQUETE: u8 = 8;
const FICHIER: u8 = 10;

pub struct Fichier {
    auteur: Vec<u8>,
    /// Lecteurs qui ne l'ont pas encore fini.
    attendus: BTreeSet<Vec<u8>>,
    pub morceaux: u32,
    pub jours: u8,
    pub segments: BTreeMap<u32, Vec<u8>>,
}

impl Fichier {
    pub fn pret(&self) -> bool {
        self.segments.len() as u32 == segment_count(self.morceaux)
    }
}

#[derive(Default)]
pub struct Fichiers {
    pub l: BTreeMap<Id, Fichier>,
    jetons: BTreeMap<String, Id>,
    /// Segments servis depuis le début, dans les deux sens.
    pub servis: usize,
}

impl Fichiers {
    /// Prêt : l'auteur n'a plus de jeton.
    fn place(&mut self, qui: &[u8], id: Id) -> Vec<u8> {
        let f = &self.l[&id];
        let (pret, n) = (f.pret(), segment_count(f.morceaux));
        let mut masque = vec![0u8; if pret { 0 } else { n.div_ceil(8) as usize }];
        if !pret {
            f.segments
                .keys()
                .for_each(|n| masque[*n as usize / 8] |= 1 << (n % 8));
        }
        let mut d = vec![u8::from(pret)];
        d.extend(f.morceaux.to_be_bytes());
        let jeton = match pret && f.auteur == qui {
            true => String::new(),
            false => format!("jeton-{}", self.jetons.len()),
        };
        d.extend((jeton.len() as u16).to_be_bytes());
        d.extend(jeton.as_bytes());
        d.extend(masque);
        self.jetons.insert(jeton, id);
        d
    }

    /// `attendus` : les autres lecteurs de la boîte (le vrai serveur les prend une fois le fichier prêt).
    pub fn creer(
        &mut self,
        qui: &[u8],
        attendus: BTreeSet<Vec<u8>>,
        id: Id,
        (morceaux, jours): (u32, u8),
    ) -> Result<Vec<u8>, u8> {
        let f = self.l.entry(id).or_insert_with(|| Fichier {
            auteur: qui.to_vec(),
            attendus,
            morceaux,
            jours,
            segments: BTreeMap::new(),
        });
        if f.auteur != qui || (f.morceaux, f.jours) != (morceaux, jours) || ![1, 7].contains(&jours)
        {
            return Err(REQUETE);
        }
        Ok(self.place(qui, id))
    }

    pub fn ouvrir(&mut self, qui: &[u8], id: Id) -> Result<Vec<u8>, u8> {
        match self.l.get(&id) {
            Some(f) if f.auteur == qui || f.pret() && f.attendus.contains(qui) => {
                Ok(self.place(qui, id))
            }
            _ => Err(FICHIER),
        }
    }

    /// Effacé avec son auteur, ou son dernier lecteur.
    pub fn finir(&mut self, qui: &[u8], id: Id) -> Result<(), u8> {
        self.ouvrir(qui, id)?;
        let f = self.l.get_mut(&id).unwrap();
        f.attendus.remove(qui);
        if f.auteur == qui || f.attendus.is_empty() {
            self.l.remove(&id);
        }
        Ok(())
    }

    fn du_jeton(&mut self, jeton: &str) -> Option<&mut Fichier> {
        self.l.get_mut(self.jetons.get(jeton)?)
    }

    fn segment(chemin: &str) -> u32 {
        let n = chemin.strip_prefix("/api/boxes/files/segments/").unwrap();
        n.parse().unwrap()
    }

    pub fn envoyer(&mut self, chemin: &str, jeton: &str, octets: Vec<u8>) -> u16 {
        let n = Self::segment(chemin);
        let Some(f) = self.du_jeton(jeton).filter(|f| !f.pret()) else {
            return 404;
        };
        assert_eq!(Some(octets.len()), segment_size(f.morceaux, n));
        f.segments.insert(n, octets);
        self.servis += 1;
        204
    }

    /// Comme [`Fichiers::envoyer`], sans garder les octets.
    pub fn compter(&mut self, chemin: &str, jeton: &str, taille: usize) -> u16 {
        let n = Self::segment(chemin);
        let f = self.du_jeton(jeton).unwrap();
        assert_eq!(Some(taille), segment_size(f.morceaux, n));
        f.segments.insert(n, vec![]);
        204
    }

    pub fn recevoir(&mut self, chemin: &str, jeton: &str) -> (u16, Vec<u8>) {
        let n = Self::segment(chemin);
        let segment = self.du_jeton(jeton).map(|f| f.segments[&n].clone());
        self.servis += usize::from(segment.is_some());
        segment.map_or((404, Vec::new()), |s| (200, s))
    }
}

pub type Pieces = BTreeMap<([u8; 32], Id), Vec<u8>>;

/// Ce que fait l'app pour une pièce ; `srv` absent : pas de réseau.
pub fn app(
    pieces: &mut Pieces,
    srv: Option<&mut Fichiers>,
    cle: ([u8; 32], Id),
    quoi: Quoi,
) -> Reponse {
    let http = |r: Option<(u16, Vec<u8>)>| {
        let (statut, octets) = r.map_or((None, vec![]), |(s, o)| (Some(s), o));
        Reponse::Http { statut, octets }
    };
    match quoi {
        Quoi::Lire { de, a } => {
            let o = pieces.get(&cle);
            let o = o.and_then(|o| o.get(de as usize..a as usize));
            Reponse::Lu(o.map(|o| Zeroizing::new(o.to_vec())))
        }
        Quoi::Ecrire { de, octets } => {
            let p = pieces.entry(cle).or_default();
            let fin = de as usize + octets.len();
            p.resize(p.len().max(fin), 0);
            p[de as usize..fin].copy_from_slice(&octets);
            Reponse::Ecrit(true)
        }
        // Original de zéros, dont le chemin est la taille ; téléchargé, il est noté vide une fois montré.
        Quoi::LireOriginal { chemin, de, a } => {
            let octets = Zeroizing::new(vec![0; (a - de) as usize]);
            Reponse::Original(Some((octets, chemin.parse().unwrap(), 0)))
        }
        Quoi::Telecharger { octets, fin, .. } => {
            assert!(octets.iter().all(|o| *o == 0));
            if fin {
                pieces.insert(cle, vec![]);
            }
            Reponse::Ecrit(true)
        }
        Quoi::Envoyer {
            chemin,
            jeton,
            octets,
        } => http(srv.map(|s| (s.envoyer(&chemin, &jeton, octets), vec![]))),
        Quoi::Recevoir {
            chemin,
            jeton,
            taille,
        } => {
            let r = srv.map(|s| s.recevoir(&chemin, &jeton));
            assert!(r.as_ref().is_none_or(|r| r.1.len() <= taille));
            http(r)
        }
    }
}
