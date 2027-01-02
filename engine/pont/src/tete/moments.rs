//! Moments publics, entre l'écran et le moteur. Ce qui se publie et ce qui se regarde reste en mémoire : rien à effacer
//! du disque, et rien n'est rendu à l'écran avant que le moteur l'ait vérifié.
use super::*;
use shhdrop_messagerie::annuaire::Contestation;
use shhdrop_messagerie::contacts::moments::{
    Action as A, EtatMoment, Evenement as M, IdMoment, MomentVu, MonMoment,
};
use shhdrop_salon::{SorteMoment, sceller_contestation};

/// Ouverts à la fois : celui qu'on regarde et les suivants.
const OUVERTS_MAX: usize = 3;

#[derive(Default)]
pub(super) struct Moments {
    /// Celui qui se publie ; gardé aussi tant qu'il attend le réseau.
    joint: Option<Joint>,
    publie: Option<IdMoment>,
    en_vol: bool,
    /// Listés depuis l'ouverture de l'app, avec leur droit de lecture.
    vus: BTreeMap<(Ik, IdMoment), MomentVu>,
    /// Par demande, ce qui est déjà déchiffré.
    ouverts: BTreeMap<u64, Secret>,
}

fn sorte(s: SorteMoment) -> &'static str {
    match s {
        SorteMoment::Photo => "photo",
        SorteMoment::Video => "video",
    }
}

fn mien(x: &MonMoment) -> Value {
    let etat = match x.etat {
        EtatMoment::Visible => "visible",
        EtatMoment::Masque => "masque",
        EtatMoment::Retire => "retire",
    };
    let contestation = match x.contestation {
        Contestation::Aucune => "aucune",
        Contestation::Attend => "attend",
        Contestation::Repondue => "repondue",
    };
    json!({ "m": b64u(&x.m), "etat": etat, "motif": x.motif.map(|m| m as u8),
        "contestation": contestation, "fin": x.fin * 1000 })
}

impl Tete {
    /// Rien : demande mal formée. `o` : la photo, ou la clé publique du propriétaire pour contester.
    pub(super) fn geste_moment(
        &mut self,
        demande: u64,
        quoi: &str,
        r: &Recu,
        o: Option<Secret>,
    ) -> Option<Result<M, Mot>> {
        let m = || octets(r.mot("m"));
        Some(Ok(match quoi {
            "publier_moment" => {
                let sorte = match r.mot("sorte")? {
                    "photo" => SorteMoment::Photo,
                    "video" => SorteMoment::Video,
                    _ => return None,
                };
                let (joint, taille) = Joint::lire(r, o)?;
                let x = &mut self.ici.moments;
                // Une publication à la fois : celle-ci attend son tour, gardée.
                if x.en_vol {
                    return Some(Err("reseau"));
                }
                let m = m()?;
                x.en_vol = true;
                // Coupée depuis l'ouverture de l'app, elle reprend où elle en était.
                if x.joint.is_some() && x.publie == Some(m) {
                    return Some(Ok(M::Reprendre { demande }));
                }
                (x.joint, x.publie) = (Some(joint), Some(m));
                M::Publier {
                    demande,
                    m,
                    sorte,
                    taille,
                }
            }
            "moments" => M::Lister {
                demande,
                ik: octets(r.mot("ik"))?,
            },
            "ouvrir_moment" => {
                let x = &mut self.ici.moments;
                let Some(vu) = x.vus.get(&(octets(r.mot("ik"))?, m()?)).cloned() else {
                    return Some(Err("absent"));
                };
                if x.ouverts.len() >= OUVERTS_MAX {
                    return Some(Err("occupe"));
                }
                x.ouverts.insert(demande, Secret::default());
                let vu = Box::new(vu);
                M::Ouvrir { demande, vu }
            }
            "mes_moments" => M::LesMiens { demande },
            "supprimer_moment" => M::Supprimer { demande, m: m()? },
            "signaler_moment" => M::Signaler {
                demande,
                m: m()?,
                motif: Motif::lire(r.entier("motif")?)?,
            },
            "contester_moment" => {
                let (texte, cle) = (Zeroizing::new(r.mot("texte")?.to_owned()), o?);
                let (Some(c), Some(h)) = (self.conversations(), self.heure()) else {
                    return Some(Err("reseau"));
                };
                let (ik, jour) = (
                    c.identite().certificat().ik(),
                    (h / (24 * 60 * MINUTE)) as u32,
                );
                match sceller_contestation(cle[..].try_into().ok()?, ik, jour, &texte) {
                    Ok(texte) => M::Contester {
                        demande,
                        m: m()?,
                        texte,
                    },
                    Err(_) => return Some(Err("refuse")),
                }
            }
            _ => return None,
        }))
    }

    /// La demande n'a pas pu partir, ou elle est finie.
    pub(super) fn fin_moment(&mut self, demande: u64, n: u64, r: Result<Value, Mot>) {
        self.ici.moments.ouverts.remove(&demande);
        self.rendre(n, r, |v| v);
    }

    pub(super) fn publie(&mut self, n: u64, r: Result<Value, Mot>) {
        let x = &mut self.ici.moments;
        x.en_vol = false;
        if r != Err("reseau") {
            x.joint = None;
        }
        self.rendre(n, r, |v| v);
    }

    pub(super) fn moment(&mut self, a: A) {
        let (demande, r) = match a {
            A::Piece { demande, quoi } => return self.piece_de_moment(demande, quoi),
            A::Ouvert {
                demande,
                resultat: Ok(()),
            } => {
                let o = self.ici.moments.ouverts.remove(&demande);
                if let (Some(Demande::Moment(n)), Some(o)) = (self.demandes.remove(&demande), o) {
                    self.rendre_octets(n, o);
                }
                return;
            }
            A::Ouvert {
                demande,
                resultat: Err(e),
            } => (demande, Err(e)),
            A::Publie { demande, resultat } => {
                (demande, resultat.map(|m| json!({ "m": b64u(&m) })))
            }
            A::Vus { demande, resultat } => {
                let un = |x: &MomentVu| json!({ "m": b64u(&x.signe.m), "sorte": sorte(x.signe.sorte), "fin": x.fin * 1000 });
                let r = resultat.map(|l| {
                    let dits = l.iter().map(un).collect::<Vec<_>>();
                    let l = l.into_iter().map(|x| ((x.ik, x.signe.m), x));
                    self.ici.moments.vus.extend(l);
                    json!({ "l": dits })
                });
                (demande, r)
            }
            A::Miens { demande, resultat } => {
                let r = resultat.map(|l| json!({ "l": l.iter().map(mien).collect::<Vec<_>>() }));
                (demande, r)
            }
            A::Fait { demande, resultat } => (demande, resultat.map(|()| json!({}))),
        };
        let r = r.map_err(|e| mot_contact(&e));
        match self.demandes.remove(&demande) {
            Some(Demande::Publier(n)) => self.publie(n, r),
            Some(Demande::Moment(n)) => self.fin_moment(demande, n, r),
            _ => {}
        }
    }

    fn piece_de_moment(&mut self, demande: u64, quoi: Quoi) {
        let reponse = match quoi {
            Quoi::Lire { de, a } => match &self.ici.moments.joint {
                Some(Joint::Fichier(chemin)) => {
                    let n = self.lien.prendre().lire_source(chemin, de, a);
                    return self.attendre(n, Pour::MomentLu(demande));
                }
                Some(Joint::Ici(o)) => {
                    let o = o.get(de as usize..a as usize);
                    RepFichier::Lu(o.map(|o| Zeroizing::new(o.to_vec())))
                }
                None => RepFichier::Lu(None),
            },
            Quoi::Ecrire { octets, .. } => {
                let o = self.ici.moments.ouverts.get_mut(&demande);
                RepFichier::Ecrit(o.map(|o| o.extend_from_slice(&octets)).is_some())
            }
            Quoi::Envoyer { .. } | Quoi::Recevoir { .. } => {
                let (chemin, jeton, max, o) = match quoi {
                    Quoi::Envoyer {
                        chemin,
                        jeton,
                        octets,
                    } => (chemin, jeton, 0, Some(octets)),
                    Quoi::Recevoir {
                        chemin,
                        jeton,
                        taille,
                    } => (chemin, jeton, taille, None),
                    _ => return,
                };
                let a_part = self.a_part();
                let mut l = self.lien.prendre();
                let n = l.segment(a_part.as_deref(), &chemin, &jeton, max, o);
                drop(l);
                return self.attendre(n, Pour::MomentHttp(demande));
            }
            Quoi::LireOriginal { .. } | Quoi::Telecharger { .. } => return,
        };
        self.reponse_moment(demande, reponse);
    }

    pub(super) fn reponse_moment(&mut self, demande: u64, reponse: RepFichier) {
        let e = C::Moment(M::Piece { demande, reponse });
        self.pousser(Evenement::Contacts(e));
    }
}
