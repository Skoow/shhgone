//! Photos, vocaux et fichiers d'une discussion : où en est chacun, et le pas suivant. L'app lit et
//! écrit le disque et fait les requêtes HTTP ; rien de plus qu'un segment (4 Mio) n'est tenu ici.
//!
//! **Envoi.** Fichier créé au serveur, segments scellés dans l'ordre, puis, le serveur l'ayant dit
//! prêt, le message qui porte la clé. L'empreinte d'un segment est rangée avant qu'il parte : app
//! tuée, il est rescellé à l'identique, ou l'envoi s'arrête si le fichier a changé (deux contenus
//! sous un même nonce en livreraient la clé).
//!
//! **Réception.** Dernier segment d'abord (clé, taille confirmée), puis les autres dans l'ordre,
//! chacun vérifié avant d'être écrit. Fini : dit au serveur, une fois rangé.
use crate::conversations::Erreur;
use crate::crypto;
use crate::fil::Piece;
use crate::garde::{Secret, octets};
use crate::protocole::Place;
use crate::transport::SurFichier;
use serde_json::{Value, json};
use shhdrop_core::elements::segments_for;
use shhdrop_core::encoding::b64u;
use shhdrop_core::fichier::{Fichier, cle, ouvrir, plage};
use shhdrop_core::format::{segment_count, segment_size};
use shhdrop_core::{Error, Seed};
use shhdrop_salon::Graine;
use zeroize::Zeroizing;

/// Fichiers servis à la fois, un segment chacun.
pub(crate) const A_LA_FOIS: usize = 3;
const ATTENTE_MIN: u64 = 5_000;
const ATTENTE_MAX: u64 = 5 * 60_000;
/// Segments faux de suite avant de renoncer.
const FAUX_MAX: u32 = 3;

/// Où en est la pièce sur ce téléphone.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Transfert {
    /// La mienne : clé, empreintes des segments scellés, dans l'ordre. `pret` : au serveur.
    Envoi {
        k: Graine,
        scelles: Vec<[u8; 32]>,
        pret: bool,
    },
    /// Reçue par `faits` segments ; `voulue` : téléchargement demandé, repris après un arrêt.
    Reception {
        k: Option<Graine>,
        faits: u32,
        voulue: bool,
    },
    /// Entière sur le téléphone.
    Recue,
    /// Effacée du serveur avant d'avoir été reçue.
    Disparue,
    /// Ce que le serveur rend n'est pas ce que le message annonce.
    Illisible,
}

impl Transfert {
    pub(crate) const PROPOSE: Self = Self::Reception {
        k: None,
        faits: 0,
        voulue: false,
    };

    pub(crate) fn en_json(&self) -> Value {
        match self {
            Self::Envoi { k, scelles, pret } => json!({
                "k": b64u(k.as_bytes()), "scelles": b64u(&scelles.concat()), "pret": pret,
            }),
            Self::Reception { k, faits, voulue } => json!({
                "k": k.as_ref().map(|k| b64u(k.as_bytes())), "faits": faits, "voulue": voulue,
            }),
            Self::Recue => json!("recue"),
            Self::Disparue => json!("disparue"),
            Self::Illisible => json!("illisible"),
        }
    }

    pub(crate) fn de_json(j: &Value) -> Option<Self> {
        let graine = |v: &Value| Some(Graine::new(octets(v)?.try_into().ok()?));
        Some(match j.as_str() {
            Some("recue") => Self::Recue,
            Some("disparue") => Self::Disparue,
            Some("illisible") => Self::Illisible,
            Some(_) => return None,
            None => match j.get("scelles") {
                Some(l) => {
                    let l = octets(l)?;
                    let (scelles, reste) = l.as_chunks::<32>();
                    Self::Envoi {
                        k: graine(j.get("k")?)?,
                        scelles: reste.is_empty().then(|| scelles.to_vec())?,
                        pret: j.get("pret")?.as_bool()?,
                    }
                }
                None => Self::Reception {
                    k: crate::fil::ou_rien(j.get("k")?, graine)?,
                    faits: u32::try_from(j.get("faits")?.as_u64()?).ok()?,
                    voulue: j.get("voulue")?.as_bool()?,
                },
            },
        })
    }
}

/// À faire par l'app sur une pièce, puis répondre. La pièce est gardée chiffrée sur le téléphone, sous
/// son identifiant et sa discussion.
pub enum Quoi {
    /// Octets `[de, a)` de la pièce : [`Reponse::Lu`].
    Lire { de: u64, a: u64 },
    /// `octets` à la place `de` de la pièce, créée au besoin : [`Reponse::Ecrit`], une fois sur le
    /// disque.
    Ecrire { de: u64, octets: Secret },
    /// `PUT chemin`, `Authorization: Bearer jeton`, `application/octet-stream`, sur une connexion à
    /// part, sans session ni cookie, qui ne porte rien d'autre : [`Reponse::Http`].
    Envoyer {
        chemin: String,
        jeton: String,
        octets: Vec<u8>,
    },
    /// De même, `GET chemin`, `taille` octets au plus : [`Reponse::Http`].
    Recevoir {
        chemin: String,
        jeton: String,
        taille: usize,
    },
}

pub enum Reponse {
    /// `None` : pièce absente ou illisible.
    Lu(Option<Secret>),
    Ecrit(bool),
    /// `statut` absent : pas de réponse entière.
    Http {
        statut: Option<u16>,
        octets: Vec<u8>,
    },
}

/// Pas suivant d'une pièce.
pub(crate) enum Pas {
    Rien,
    Serveur(SurFichier),
    App(Quoi),
    /// L'état gardé a changé.
    Change,
    /// Au serveur, entière : son message peut partir.
    Pret,
    /// Ne partira pas.
    Echec,
}

/// Ce qui ne survit pas à l'app.
#[derive(Default)]
pub(crate) struct Transit {
    /// Demande sans réponse encore.
    pub en_cours: Option<u64>,
    /// Rien avant cette heure (horloge monotone).
    pub attente: u64,
    place: Option<Place>,
    /// Segment demandé, ou scellé.
    n: u32,
    /// Scellé, il attend que son empreinte soit rangée.
    scelle: Option<Vec<u8>>,
    echecs: u32,
    faux: u32,
}

fn graine(r: &Graine) -> Seed {
    Seed::from_bytes(*r.as_bytes())
}

/// Segments qui portent le fichier ; un pour un fichier vide.
fn utiles(p: &Piece) -> u32 {
    segments_for(p.taille).map_or(0, |n| n.max(1) as u32)
}

/// La pièce attend un pas ; pour la mienne, tant que son message attend.
pub(crate) fn en_route(p: &Piece) -> bool {
    matches!(
        p.transfert,
        Transfert::Envoi { pret: false, .. } | Transfert::Reception { voulue: true, .. }
    )
}

impl Transit {
    pub fn actif(&self) -> bool {
        self.en_cours.is_some() || self.scelle.is_some()
    }

    /// Réseau revenu : sans attendre.
    pub fn reprendre(&mut self) {
        (self.attente, self.echecs) = (0, 0);
    }

    /// Segments au serveur, ou reçus, sur combien.
    pub fn progres(&self, p: &Piece) -> (u32, u32) {
        match p.transfert {
            Transfert::Reception { faits, .. } => (faits, utiles(p)),
            _ => {
                let n = segment_count(p.palier);
                let la = |x: &Place| (0..n).filter(|i| x.arrive(*i)).count() as u32;
                (self.place.as_ref().map_or(0, la), n)
            }
        }
    }

    /// Jeton oublié, tout est redemandé plus tard.
    fn echouer(&mut self, t: u64) -> Pas {
        (self.place, self.scelle) = (None, None);
        let attente = ATTENTE_MIN << self.echecs.min(6);
        self.attente = t + attente.min(ATTENTE_MAX);
        self.echecs += 1;
        Pas::Rien
    }

    fn faux(&mut self, t: u64, p: &mut Piece) -> Pas {
        self.faux += 1;
        if self.faux < FAUX_MAX {
            return self.echouer(t);
        }
        p.transfert = Transfert::Illisible;
        Pas::Change
    }

    /// Rien n'est en cours. `range` : l'état de la discussion est sur le disque.
    pub fn avancer(&mut self, t: u64, p: &mut Piece, range: bool) -> Pas {
        let creer = SurFichier::Creer { morceaux: p.palier };
        let envoi = match &p.transfert {
            Transfert::Envoi { scelles, .. } => Some(scelles.len() as u32),
            _ => None,
        };
        let Some(place) = &self.place else {
            return Pas::Serveur(envoi.map_or(SurFichier::Ouvrir, |_| creer));
        };
        let chemin = |n: u32| format!("/api/boxes/files/segments/{n}");
        let jeton = place.jeton.clone();
        let Some(scelles) = envoi else {
            let Transfert::Reception { k, faits, .. } = &p.transfert else {
                return Pas::Rien;
            };
            self.n = match k {
                Some(_) => *faits,
                None => segment_count(p.palier) - 1,
            };
            return Pas::App(Quoi::Recevoir {
                chemin: chemin(self.n),
                jeton,
                taille: segment_size(p.palier, self.n).unwrap_or(0),
            });
        };
        if place.pret {
            return Pas::Pret;
        }
        if self.scelle.is_some() {
            return match self.scelle.take_if(|_| range) {
                Some(octets) => Pas::App(Quoi::Envoyer {
                    chemin: chemin(self.n),
                    jeton,
                    octets,
                }),
                None => Pas::Rien,
            };
        }
        let manque = |n: &u32| *n >= scelles || !place.arrive(*n);
        let Some(n) = (0..segment_count(p.palier)).find(manque) else {
            // Tout est arrivé : au serveur de le dire.
            self.place = None;
            return Pas::Serveur(creer);
        };
        self.n = n;
        match plage(p.taille, n) {
            (de, a) if de < a => Pas::App(Quoi::Lire { de, a }),
            // Déjà rangé, le segment part tout de suite : aucun événement ne viendra le chercher.
            _ => match self.sceller(t, p, &[]) {
                Pas::Rien if self.scelle.is_some() => self.avancer(t, p, range),
                pas => pas,
            },
        }
    }

    fn sceller(&mut self, t: u64, p: &mut Piece, clair: &[u8]) -> Pas {
        let Transfert::Envoi { k, scelles, .. } = &mut p.transfert else {
            return Pas::Rien;
        };
        let f = Fichier {
            r: &graine(&p.r),
            k: k.as_bytes(),
            nom: &p.nom,
            mime: &p.mime,
            taille: p.taille,
        };
        let deja = scelles.get(self.n as usize);
        let neuf = deja.is_none();
        match f.sceller(&crypto(), self.n, clair, deja) {
            Ok((octets, empreinte)) => {
                self.scelle = Some(octets);
                if !neuf {
                    return Pas::Rien;
                }
                scelles.push(empreinte);
                Pas::Change
            }
            Err(Error::LectureIncomplete) => Pas::Echec,
            Err(_) => self.echouer(t),
        }
    }

    /// Réponse du serveur à [`Pas::Serveur`].
    pub fn place(&mut self, t: u64, p: &mut Piece, resultat: Result<Option<Place>, Erreur>) -> Pas {
        let envoi = matches!(p.transfert, Transfert::Envoi { .. });
        match resultat {
            Ok(Some(x)) if x.morceaux == p.palier => {
                let tout = (0..segment_count(p.palier)).all(|n| x.arrive(n));
                if tout != x.pret || !envoi && (!x.pret || x.jeton.is_empty()) {
                    return self.echouer(t);
                }
                self.place = Some(x);
                Pas::Rien
            }
            Ok(_) | Err(Erreur::Refuse) if envoi => Pas::Echec,
            Ok(_) => {
                p.transfert = Transfert::Illisible;
                Pas::Change
            }
            Err(Erreur::FichierAbsent | Erreur::Perdue | Erreur::ConversationInconnue) => {
                if envoi {
                    return Pas::Echec;
                }
                p.transfert = Transfert::Disparue;
                Pas::Change
            }
            Err(_) => self.echouer(t),
        }
    }

    /// Réponse de l'app à [`Pas::App`].
    pub fn reponse(&mut self, t: u64, p: &mut Piece, r: Reponse) -> Pas {
        let envoi = matches!(p.transfert, Transfert::Envoi { .. });
        match r {
            Reponse::Lu(Some(clair)) if envoi => self.sceller(t, p, &clair),
            Reponse::Lu(_) if envoi => Pas::Echec,
            Reponse::Http {
                statut: Some(204), ..
            } if envoi => {
                if let Some(x) = &mut self.place {
                    x.marquer(self.n);
                }
                self.echecs = 0;
                Pas::Rien
            }
            Reponse::Http {
                statut: Some(200),
                octets,
            } if !envoi => self.ouvrir(t, p, &octets),
            Reponse::Http { .. } => self.echouer(t),
            Reponse::Ecrit(ok) => {
                let fin = utiles(p);
                let Transfert::Reception { faits, voulue, .. } = &mut p.transfert else {
                    return Pas::Rien;
                };
                if ok {
                    *faits += 1;
                    (self.echecs, self.faux) = (0, 0);
                    if *faits >= fin {
                        p.transfert = Transfert::Recue;
                    }
                } else {
                    // Disque plein, sans doute : à la personne de redemander.
                    *voulue = false;
                }
                Pas::Change
            }
            Reponse::Lu(_) => Pas::Rien,
        }
    }

    fn ouvrir(&mut self, t: u64, p: &mut Piece, segment: &[u8]) -> Pas {
        let Transfert::Reception { k, faits, .. } = &mut p.transfert else {
            return Pas::Rien;
        };
        let (c, r) = (crypto(), graine(&p.r));
        let connue = k.is_some();
        if !connue {
            match cle(&c, &r, p.palier, p.taille, segment) {
                Ok(x) => *k = Some(Graine::remplir(|o| o.copy_from_slice(&*x))),
                Err(_) => return self.faux(t, p),
            }
        }
        // Petit fichier : ce segment porte aussi ses données.
        if self.n != *faits {
            return Pas::Change;
        }
        let Some(k) = k else { return Pas::Rien };
        match ouvrir(&c, &r, k.as_bytes(), p.palier, p.taille, self.n, segment) {
            Ok(mut clair) => Pas::App(Quoi::Ecrire {
                de: plage(p.taille, self.n).0,
                octets: Zeroizing::new(std::mem::take(&mut *clair)),
            }),
            Err(_) => self.faux(t, p),
        }
    }
}
