//! Moments publics d'une identité (conception `docs/conception/specs/2026-12-31-moments-publics-design.md`) : publier, regarder,
//! signaler, et les gestes de l'auteur. Sans session : tout est signé par l'identité, ou demandé contre un jeton anonyme.
//!
//! **Publier.** Le fichier est lu deux fois : scellé pour son empreinte, que l'auteur signe, puis scellé à l'identique pour
//! partir. Celui qui dit un lieu ou un appareil est refusé dès la première ([`Traces`]). Réseau coupé : [`Evenement::Reprendre`]. L'app arrêtée, c'est à refaire ; le serveur efface ce qui était reçu.
//!
//! **Regarder.** Dernier segment d'abord (taille et clé), puis les autres dans l'ordre. L'empreinte n'est connue
//! qu'à la fin : rien ne se montre avant [`Action::Ouvert`].
use super::commun::Commun;
use super::{Erreur, INTERNE, INVALIDE, Identite, JOUR_MS, Recue, Tache, ma_cle};
use crate::annuaire::{self, Contestation};
use crate::conversations::{self, Cx, Evenement as C};
use crate::fichiers::{Quoi, Reponse};
use crate::garde::Secret;
use crate::regles::Ik;
use crate::transport::SurFichier;
use shhdrop_core::fichier;
use shhdrop_core::format::{segment_count, segment_size};
use shhdrop_salon::traces::Traces;
use shhdrop_salon::{
    EmpreinteMoment, FichierMoment, GesteMoment, MomentSigne, Motif, SorteMoment,
    TAILLE_TEXTE_SCELLE, graine_moment,
};
use std::collections::BTreeMap;
use zeroize::Zeroizing;

pub type IdMoment = [u8; 16];

/// Jours entre la signature et la fin au plus : la plus longue durée (15 jours, D42-294), et de quoi finir un envoi
/// autour de minuit. Au-delà, le serveur ressort un Moment fini.
const DUREE_MAX: u64 = 17;

pub enum Evenement {
    /// Publie la photo (JPEG) ou la vidéo (MP4) de `taille` octets, redessinée par l'app ; sinon [`Erreur::Traces`]. Une à la fois (`EnCours`) ; celle qui attend d'être reprise est abandonnée. Fin : [`Action::Publie`].
    /// `m` : tiré par l'app ; le même après un arrêt, le Moment n'est publié qu'une fois.
    Publier {
        demande: u64,
        m: IdMoment,
        sorte: SorteMoment,
        taille: u64,
    },
    /// Continue une publication arrêtée par le réseau ; aucune : `Absent`. Fin : [`Action::Publie`].
    Reprendre { demande: u64 },
    /// Moments visibles de `ik`. Fin : [`Action::Vus`].
    Lister { demande: u64, ik: Ik },
    /// Télécharge un Moment vu. Fin : [`Action::Ouvert`].
    Ouvrir { demande: u64, vu: Box<MomentVu> },
    /// Réponse à [`Action::Piece`].
    Piece { demande: u64, reponse: Reponse },
    /// Ceux de cette identité, signalés compris. Fin : [`Action::Miens`].
    LesMiens { demande: u64 },
    /// Fin : [`Action::Fait`].
    Supprimer { demande: u64, m: IdMoment },
    /// Conteste une fois un Moment masqué ou retiré ; `texte` : déjà scellé pour la clé du propriétaire. Fin :
    /// [`Action::Fait`] (409 `deja_contestee`).
    Contester {
        demande: u64,
        m: IdMoment,
        texte: Box<[u8; TAILLE_TEXTE_SCELLE]>,
    },
    /// Signale le Moment d'un autre, contre un jeton « signalement ». Fin : [`Action::Fait`].
    Signaler {
        demande: u64,
        m: IdMoment,
        motif: Motif,
    },
}

pub enum Action {
    /// `Lire` : le fichier à publier ; `Ecrire` : celui qu'on ouvre, encore caché ; `Envoyer` et `Recevoir` : comme
    /// pour les fichiers d'une discussion. Jamais `LireOriginal` ni `Telecharger`.
    Piece { demande: u64, quoi: Quoi },
    /// Visible au serveur. [`Erreur::Reseau`] : elle attend [`Evenement::Reprendre`].
    Publie {
        demande: u64,
        resultat: Result<IdMoment, Erreur>,
    },
    Vus {
        demande: u64,
        resultat: Result<Vec<MomentVu>, Erreur>,
    },
    /// Entier et signé par son auteur : il peut se montrer. Sinon, l'app efface ce qu'elle a écrit.
    Ouvert {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    Miens {
        demande: u64,
        resultat: Result<Vec<MonMoment>, Erreur>,
    },
    Fait {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
}

/// Moment d'une personne, signé par elle.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct MomentVu {
    pub ik: Ik,
    /// Secondes depuis 1970.
    pub fin: u64,
    pub signe: MomentSigne,
    /// Droit de lecture, quelques heures.
    pub(crate) jeton: String,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum EtatMoment {
    Visible,
    Masque,
    Retire,
}

/// Un des miens. Jamais qui l'a signalé, ni combien.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct MonMoment {
    pub m: IdMoment,
    pub etat: EtatMoment,
    /// Pourquoi il est masqué ou retiré.
    pub motif: Option<Motif>,
    pub contestation: Contestation,
    /// Secondes depuis 1970.
    pub fin: u64,
}

enum Etape {
    /// Premier passage, segment demandé à l'app.
    Empreinte(u32, EmpreinteMoment, Traces),
    /// Place demandée au serveur, sous le numéro `numero` chez les jetons d'espace.
    Place {
        numero: u64,
        requete: Option<u64>,
        /// Jeton d'envoi, ou refus, en attendant les jetons d'espace.
        rendu: Option<Result<String, Erreur>>,
    },
    /// Second passage, segment `n` demandé à l'app ou parti.
    Envoi {
        n: u32,
        jeton: String,
        verification: Option<u64>,
    },
}

struct Publication {
    demande: u64,
    m: IdMoment,
    fichier: FichierMoment,
    signe: Option<MomentSigne>,
    etape: Etape,
    /// Arrêtée par le réseau.
    arretee: bool,
}

/// Moment qu'on télécharge.
struct Lecture {
    vu: MomentVu,
    /// Segment demandé, ou dont le clair s'écrit.
    n: u32,
    /// Dernier segment, gardé jusqu'à son tour, avec la taille et la clé qu'il porte.
    fin: Option<(Vec<u8>, u64, Zeroizing<[u8; 32]>)>,
    empreinte: EmpreinteMoment,
}

#[derive(Default)]
pub(super) struct Etat {
    publication: Option<Publication>,
    /// Par demande de l'app.
    lectures: BTreeMap<u64, Lecture>,
    /// Gestes partis : requête, demande, geste.
    gestes: Vec<(u64, u64, GesteMoment)>,
}

/// Coupure ou serveur occupé : [`Erreur::Reseau`], la même demande peut aboutir plus tard.
fn refus(statut: Option<u16>) -> Erreur {
    match statut {
        None | Some(429 | 500..) => Erreur::Reseau,
        Some(statut) => {
            let code = format!("http_{statut}");
            Erreur::Annuaire(annuaire::Erreur::Serveur { statut, code })
        }
    }
}

/// De même, hors des segments ; 429 `limit` : tous ceux du jour sont publiés.
fn refus_dit(e: annuaire::Erreur) -> Erreur {
    match e {
        annuaire::Erreur::Serveur { statut, code } if statut >= 500 || code == "rate" => {
            Erreur::Reseau
        }
        e => Erreur::Annuaire(e),
    }
}

impl Lecture {
    fn derniere(&self) -> u32 {
        segment_count(self.vu.signe.morceaux) - 1
    }

    fn demander(&self, n: u32) -> Quoi {
        Quoi::Recevoir {
            chemin: format!("/api/moments/segments/{n}"),
            jeton: self.vu.jeton.clone(),
            taille: segment_size(self.vu.signe.morceaux, n).unwrap_or_default(),
        }
    }

    /// Ce qui suit la réponse de l'app ; rien : entier et vérifié.
    fn avancer(&mut self, r: Reponse) -> Result<Option<Quoi>, Erreur> {
        let mut recu = None;
        match r {
            Reponse::Http {
                statut: Some(200),
                octets,
            } if self.fin.is_none() => {
                let signe = &self.vu.signe;
                let g = graine_moment(&self.vu.ik, &signe.m);
                let lu = fichier::manifeste(&g, signe.morceaux, &octets);
                let (taille, k) = lu.map_err(|_| INVALIDE)?;
                self.fin = Some((octets, taille, k));
            }
            Reponse::Http {
                statut: Some(200),
                octets,
            } => recu = Some(octets),
            Reponse::Http { statut, .. } => return Err(refus(statut)),
            Reponse::Ecrit(true) => self.n += 1,
            _ => return Err(Erreur::Rangement),
        }
        loop {
            if self.n > self.derniere() {
                let e = std::mem::take(&mut self.empreinte).finir();
                let juste = e == self.vu.signe.empreinte;
                return juste.then_some(None).ok_or(INVALIDE);
            }
            if self.n < self.derniere() && recu.is_none() {
                return Ok(Some(self.demander(self.n)));
            }
            let (de, octets) = self.ouvrir(recu.take())?;
            if !octets.is_empty() {
                return Ok(Some(Quoi::Ecrire { de, octets }));
            }
            self.n += 1;
        }
    }

    /// Clair du segment `n`, et sa place ; `recu` absent : c'est le dernier.
    fn ouvrir(&mut self, recu: Option<Vec<u8>>) -> Result<(u64, Secret), Erreur> {
        let Some((dernier, taille, k)) = &self.fin else {
            return Err(INVALIDE);
        };
        let s = recu.as_ref().unwrap_or(dernier);
        self.empreinte.ajouter(s);
        let signe = &self.vu.signe;
        let g = graine_moment(&self.vu.ik, &signe.m);
        let clair = fichier::ouvrir(&g, k, signe.morceaux, *taille, self.n, s);
        let de = fichier::plage(*taille, self.n).0;
        Ok((de, clair.map_err(|_| INVALIDE)?))
    }
}

fn dire(a: Action, out: &mut Vec<super::Action>) {
    out.push(super::Action::Moment(a));
}

impl Identite {
    pub(super) fn moment(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        e: Evenement,
        out: &mut Vec<super::Action>,
    ) {
        match e {
            Evenement::Publier {
                demande,
                m,
                sorte,
                taille,
            } => {
                if let Err(e) = self.publier_moment(commun, demande, m, (sorte, taille), out) {
                    let resultat = Err(e);
                    dire(Action::Publie { demande, resultat }, out);
                }
            }
            Evenement::Reprendre { demande } => self.reprendre_moment(commun, demande, out),
            Evenement::Lister { demande, ik } => {
                self.file(commun, cx, demande, Tache::Moments(ik), out)
            }
            Evenement::Ouvrir { demande, .. } if self.ferme => {
                let resultat = Err(Erreur::Ferme);
                dire(Action::Ouvert { demande, resultat }, out);
            }
            Evenement::Ouvrir { demande, vu } => {
                let l = Lecture {
                    vu: *vu,
                    n: 0,
                    fin: None,
                    empreinte: EmpreinteMoment::default(),
                };
                let quoi = l.demander(l.derniere());
                self.moments.lectures.insert(demande, l);
                dire(Action::Piece { demande, quoi }, out);
            }
            Evenement::Piece { demande, reponse } => match self.moments.lectures.remove(&demande) {
                Some(l) => self.lire_moment(demande, l, reponse, out),
                None => self.piece_moment(commun, demande, reponse, out),
            },
            Evenement::LesMiens { demande } => {
                let g = GesteMoment::Lister;
                self.geste_moment(commun, demande, g, &[0; 16], &[], out);
            }
            Evenement::Supprimer { demande, m } => {
                self.geste_moment(commun, demande, GesteMoment::Supprimer, &m, &[], out);
            }
            Evenement::Contester { demande, m, texte } => {
                let g = GesteMoment::Contester;
                self.geste_moment(commun, demande, g, &m, &texte[..], out);
            }
            Evenement::Signaler { demande, m, motif } => {
                self.file(commun, cx, demande, Tache::SignalerMoment(m, motif), out);
            }
        }
    }

    // ------------------------------------------------------------ publier

    fn publier_moment(
        &mut self,
        commun: &mut Commun,
        demande: u64,
        m: IdMoment,
        (sorte, taille): (SorteMoment, u64),
        out: &mut Vec<super::Action>,
    ) -> Result<(), Erreur> {
        if self.ferme {
            return Err(Erreur::Ferme);
        }
        if (self.moments.publication.as_ref()).is_some_and(|p| !p.arretee) {
            return Err(Erreur::EnCours);
        }
        let ik = ma_cle(commun, self.soi)?.ik();
        let fichier = FichierMoment::nouveau(&ik, &m, sorte, taille).map_err(Erreur::Moteur)?;
        self.moments.publication = Some(Publication {
            demande,
            m,
            fichier,
            signe: None,
            etape: Etape::Empreinte(
                0,
                EmpreinteMoment::default(),
                Traces::nouveau(sorte == SorteMoment::Video),
            ),
            arretee: false,
        });
        self.segments_moment(commun, None, out);
        Ok(())
    }

    fn reprendre_moment(
        &mut self,
        commun: &mut Commun,
        demande: u64,
        out: &mut Vec<super::Action>,
    ) {
        let Some(p) = self.moments.publication.as_mut().filter(|p| p.arretee) else {
            let resultat = Err(Erreur::Absent);
            return dire(Action::Publie { demande, resultat }, out);
        };
        (p.demande, p.arretee) = (demande, false);
        match &mut p.etape {
            Etape::Place { .. } => self.placer_moment(commun),
            // Le dernier est peut-être arrivé sans que la réponse revienne : la liste le dit.
            Etape::Envoi {
                n, verification, ..
            } if *n + 1 == p.fichier.segments() => match ma_cle(commun, self.soi) {
                Ok(cle) => {
                    let g = GesteMoment::Lister;
                    let quoi = annuaire::geste_moment(&cle, commun.jour, g, &[0; 16], &[]);
                    *verification = Some(commun.demander(quoi, out));
                }
                Err(e) => self.publie(Err(e), out),
            },
            _ => self.segments_moment(commun, None, out),
        }
    }

    /// Segments scellés jusqu'à ce qu'il faille l'app ou le serveur. `clair` : celui du segment en cours, si l'app vient de
    /// le lire.
    fn segments_moment(
        &mut self,
        commun: &mut Commun,
        mut clair: Option<Secret>,
        out: &mut Vec<super::Action>,
    ) {
        while let Some(p) = &mut self.moments.publication {
            let demande = p.demande;
            let (Etape::Empreinte(n, ..) | Etape::Envoi { n, .. }) = p.etape else {
                return;
            };
            let (de, a) = p.fichier.plage(n);
            let lu = match clair.take() {
                Some(c) => c,
                None if de == a => Secret::default(),
                None => {
                    let quoi = Quoi::Lire { de, a };
                    return dire(Action::Piece { demande, quoi }, out);
                }
            };
            let octets = match p.fichier.sceller(n, &lu) {
                Ok(o) => o,
                Err(e) => return self.publie(Err(Erreur::Moteur(e)), out),
            };
            match &mut p.etape {
                Etape::Empreinte(n, e, traces) => {
                    if traces.lire(&lu).is_err() {
                        return self.publie(Err(Erreur::Traces), out);
                    }
                    e.ajouter(&octets);
                    *n += 1;
                    if *n < p.fichier.segments() {
                        continue;
                    }
                    if traces.finir().is_err() {
                        return self.publie(Err(Erreur::Traces), out);
                    }
                    let empreinte = std::mem::take(e).finir();
                    match ma_cle(commun, self.soi) {
                        Ok(cle) => {
                            let (f, jour) = (&p.fichier, commun.jour);
                            p.signe = Some(MomentSigne::signer(&cle, p.m, f, jour, empreinte));
                            self.placer_moment(commun);
                        }
                        Err(e) => self.publie(Err(e), out),
                    }
                }
                Etape::Envoi { jeton, .. } => {
                    let quoi = Quoi::Envoyer {
                        chemin: format!("/api/moments/segments/{n}"),
                        jeton: jeton.clone(),
                        octets,
                    };
                    dire(Action::Piece { demande, quoi }, out);
                }
                Etape::Place { .. } => {}
            }
            return;
        }
    }

    /// La place passe par les jetons d'espace, comme celle d'un fichier : les Moments d'une identité y sont une
    /// conversation avec elle-même.
    fn placer_moment(&mut self, commun: &mut Commun) {
        let numero = INTERNE | commun.suivant();
        let ik = ma_cle(commun, self.soi).map(|c| c.ik());
        let (Some(p), Ok(ik)) = (&mut self.moments.publication, ik) else {
            return;
        };
        p.etape = Etape::Place {
            numero,
            requete: None,
            rendu: None,
        };
        let e = C::Fichier {
            demande: numero,
            ik,
            fichier: p.m,
            quoi: SurFichier::Creer {
                morceaux: p.fichier.morceaux(),
                jours: 0,
            },
            jetons: Vec::new(),
        };
        commun.repartir(self.soi, e);
    }

    /// La création part avec les `jetons` d'espace que le serveur n'a peut-être pas.
    pub(super) fn creer_moment(
        &mut self,
        commun: &mut Commun,
        n: u64,
        jetons: &[Vec<u8>],
        out: &mut Vec<super::Action>,
    ) {
        let Some(Publication {
            signe: Some(signe),
            etape: Etape::Place {
                numero, requete, ..
            },
            ..
        }) = &mut self.moments.publication
        else {
            return;
        };
        if *numero == n
            && let Ok(cle) = ma_cle(commun, self.soi)
        {
            let quoi = annuaire::publier_moment(&cle, signe, jetons);
            *requete = Some(commun.demander(quoi, out));
        }
    }

    /// Ce que les jetons d'espace disent de la création `n`.
    pub(super) fn place_rendue(
        &mut self,
        commun: &mut Commun,
        n: u64,
        resultat: Result<(), conversations::Erreur>,
        out: &mut Vec<super::Action>,
    ) {
        let Some(p) = &mut self.moments.publication else {
            return;
        };
        let Etape::Place { numero, rendu, .. } = &mut p.etape else {
            return;
        };
        if *numero != n {
            return;
        }
        match (rendu.take(), resultat) {
            (Some(Ok(jeton)), Ok(())) => {
                p.etape = Etape::Envoi {
                    n: 0,
                    jeton,
                    verification: None,
                };
                self.segments_moment(commun, None, out);
            }
            (Some(Err(e)), _) => self.publie(Err(e), out),
            (None, Err(e @ conversations::Erreur::FichierPlein)) => {
                self.publie(Err(Erreur::Conversations(e)), out)
            }
            _ => self.publie(Err(Erreur::Reseau), out),
        }
    }

    fn piece_moment(
        &mut self,
        commun: &mut Commun,
        demande: u64,
        r: Reponse,
        out: &mut Vec<super::Action>,
    ) {
        let p = self.moments.publication.as_mut();
        let Some(p) = p.filter(|p| p.demande == demande && !p.arretee) else {
            return;
        };
        match (r, &mut p.etape) {
            (Reponse::Lu(Some(clair)), _) => self.segments_moment(commun, Some(clair), out),
            (Reponse::Lu(None), _) => self.publie(Err(Erreur::Rangement), out),
            (Reponse::Http { statut, .. }, Etape::Envoi { n, .. }) => match statut {
                Some(200..300) => {
                    *n += 1;
                    if *n < p.fichier.segments() {
                        return self.segments_moment(commun, None, out);
                    }
                    self.publie(Ok(()), out);
                }
                _ => self.publie(Err(refus(statut)), out),
            },
            _ => {}
        }
    }

    fn publie(&mut self, r: Result<(), Erreur>, out: &mut Vec<super::Action>) {
        let Some(mut p) = self.moments.publication.take() else {
            return;
        };
        let (demande, resultat) = (p.demande, r.map(|()| p.m));
        if resultat == Err(Erreur::Reseau) {
            p.arretee = true;
            self.moments.publication = Some(p);
        }
        dire(Action::Publie { demande, resultat }, out);
    }

    // ------------------------------------------------------------ regarder

    fn lire_moment(
        &mut self,
        demande: u64,
        mut l: Lecture,
        r: Reponse,
        out: &mut Vec<super::Action>,
    ) {
        let resultat = match l.avancer(r) {
            Ok(Some(quoi)) => {
                self.moments.lectures.insert(demande, l);
                return dire(Action::Piece { demande, quoi }, out);
            }
            Ok(None) => Ok(()),
            Err(e) => Err(e),
        };
        dire(Action::Ouvert { demande, resultat }, out);
    }

    // ------------------------------------------------------------ gestes signés

    fn geste_moment(
        &mut self,
        commun: &mut Commun,
        demande: u64,
        geste: GesteMoment,
        m: &IdMoment,
        texte: &[u8],
        out: &mut Vec<super::Action>,
    ) {
        let cle = match self.ferme {
            true => Err(Erreur::Ferme),
            false => ma_cle(commun, self.soi),
        };
        match cle {
            Ok(cle) => {
                let quoi = annuaire::geste_moment(&cle, commun.jour, geste, m, texte);
                let requete = commun.demander(quoi, out);
                self.moments.gestes.push((requete, demande, geste));
            }
            Err(e) => dire(fin_geste(demande, geste, Err(e)), out),
        }
    }

    /// Réponse d'une requête des Moments ; faux : pas une des leurs.
    pub(super) fn moment_repondu(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        n: u64,
        r: Option<&Recue>,
        out: &mut Vec<super::Action>,
    ) -> bool {
        let r = r.map(|r| r.http(cx));
        if let Some(i) = self.moments.gestes.iter().position(|g| g.0 == n) {
            let (_, demande, geste) = self.moments.gestes.remove(i);
            let lu = match &r {
                None => Err(Erreur::Reseau),
                Some(r) if geste == GesteMoment::Lister => {
                    annuaire::lire_mes_moments(r).map_err(Erreur::Annuaire)
                }
                Some(r) => (annuaire::lire_rien(r).map(|()| Vec::new())).map_err(Erreur::Annuaire),
            };
            dire(fin_geste(demande, geste, lu), out);
            return true;
        }
        let Some(p) = &mut self.moments.publication else {
            return false;
        };
        match &mut p.etape {
            Etape::Place {
                numero,
                requete,
                rendu,
            } if *requete == Some(n) => {
                *requete = None;
                let demande = *numero;
                let resultat = match r.as_ref().map(annuaire::lire_place_moment) {
                    None => {
                        *rendu = Some(Err(Erreur::Reseau));
                        Err(conversations::Erreur::PasMaintenant)
                    }
                    Some(Ok(Ok(jeton))) => {
                        *rendu = Some(Ok(jeton));
                        Ok(None)
                    }
                    Some(Ok(Err(manque))) => Err(conversations::Erreur::EspaceManque(manque)),
                    Some(Err(annuaire::Erreur::Serveur { code, .. })) if code == "jeton" => {
                        Err(conversations::Erreur::Jeton)
                    }
                    Some(Err(e)) => {
                        *rendu = Some(Err(refus_dit(e)));
                        Err(conversations::Erreur::PasMaintenant)
                    }
                };
                let a = conversations::Action::Fichier { demande, resultat };
                out.push(super::Action::Conversations(a));
                true
            }
            Etape::Envoi { verification, .. } if *verification == Some(n) => {
                *verification = None;
                let m = p.m;
                match r.as_ref().map(annuaire::lire_mes_moments) {
                    None => self.publie(Err(Erreur::Reseau), out),
                    Some(Ok(l)) if l.iter().any(|x| x.m == m) => self.publie(Ok(()), out),
                    Some(Ok(_)) => self.segments_moment(commun, None, out),
                    Some(Err(e)) => self.publie(Err(refus_dit(e)), out),
                }
                true
            }
            _ => false,
        }
    }

    /// « Se déconnecter », ou identité hors ligne.
    pub(super) fn fermer_moments(&mut self, out: &mut Vec<super::Action>) {
        self.publie(Err(Erreur::Ferme), out);
        let Etat {
            lectures, gestes, ..
        } = std::mem::take(&mut self.moments);
        for demande in lectures.into_keys() {
            let resultat = Err(Erreur::Ferme);
            dire(Action::Ouvert { demande, resultat }, out);
        }
        for (_, demande, geste) in gestes {
            dire(fin_geste(demande, geste, Err(Erreur::Ferme)), out);
        }
    }
}

fn fin_geste(demande: u64, g: GesteMoment, r: Result<Vec<MonMoment>, Erreur>) -> Action {
    match g {
        GesteMoment::Lister => Action::Miens {
            demande,
            resultat: r,
        },
        _ => Action::Fait {
            demande,
            resultat: r.map(drop),
        },
    }
}

/// Moments de `ik` que le serveur montre, sans ceux qu'elle n'a pas signés ni ceux qui devraient être finis.
pub(super) fn vus(ik: &Ik, l: Vec<MomentVu>, maintenant: u64) -> Vec<MomentVu> {
    let s = maintenant / 1000;
    let bon = |x: &MomentVu| {
        let jour = u64::from(x.signe.jour);
        x.fin > s && x.fin <= (jour + DUREE_MAX) * (JOUR_MS / 1000) && x.signe.vaut(ik)
    };
    l.into_iter().filter(bon).collect()
}
