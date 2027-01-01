//! Photos, vocaux et fichiers d'une discussion : où en est chacun, et le pas suivant. L'app lit et
//! écrit le disque et fait les requêtes HTTP ; rien de plus qu'un segment (4 Mio) n'est tenu ici.
//!
//! **Envoi.** Fichier créé au serveur, segments scellés dans l'ordre, puis, le serveur l'ayant dit
//! prêt, le message qui porte la clé. L'empreinte d'un segment est rangée avant qu'il parte : app
//! tuée, il est rescellé à l'identique, ou l'envoi s'arrête si le fichier a changé (deux contenus
//! sous un même nonce en livreraient la clé).
//!
//! **Gros fichier** (dès [`crate::fil::PETIT_MAX`]). Lu à sa place d'origine, jamais copié. Chaque lecture rend aussi sa
//! taille et sa date ; app relancée, les segments déjà scellés sont d'abord relus et comparés à leur empreinte. Un
//! changement, et tout repart sous une clé neuve. Chez l'autre, chaque segment vérifié s'écrit dans le fichier final,
//! montré une fois entier ; l'app tuée, il repart de zéro.
//!
//! **Réception.** Dernier segment d'abord (clé, taille confirmée), puis les autres dans l'ordre,
//! chacun vérifié avant d'être écrit. Fini : dit au serveur, une fois rangé.
use crate::conversations::Erreur;
use crate::fil::{Piece, TAILLE_MAX, Texte};
use crate::garde::{Secret, octets};
use crate::hasard;
use crate::protocole::Place;
use crate::transport::SurFichier;
use serde_json::{Value, json};
use shhdrop_core::Error;
use shhdrop_core::encoding::b64u;
use shhdrop_core::fichier::{Fichier, cle, ouvrir, plage, segments_utiles};
use shhdrop_core::format::{bucket_for, segment_count, segment_size};
use shhdrop_salon::Graine;

/// Fichiers servis à la fois, un segment chacun.
pub(crate) const A_LA_FOIS: usize = 3;
const ATTENTE_MIN: u64 = 5_000;
const ATTENTE_MAX: u64 = 5 * 60_000;
/// Segments faux de suite avant de renoncer.
const FAUX_MAX: u32 = 3;
/// Envois refaits avant de renoncer : ce fichier change sans cesse.
const REFAITS_MAX: u32 = 3;
/// Attentes d'une place au serveur avant de le dire.
const PLEINE_MAX: u32 = 4;

/// Gros fichier à sa place d'origine. `chemin` : ce que l'app sait rouvrir ; `date` : sa dernière modification, 0 si le
/// système ne la dit pas ; `absent` : il n'y est plus ;
/// `plein` : pas de place au serveur.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Original {
    pub chemin: Texte,
    pub date: u64,
    pub absent: bool,
    pub plein: bool,
}

impl Original {
    fn en_json(&self) -> Value {
        json!({ "chemin": &*self.chemin, "date": self.date, "absent": self.absent,
            "plein": self.plein })
    }

    fn de_json(j: &Value) -> Option<Self> {
        Some(Self {
            chemin: Texte::new(j.get("chemin")?.as_str()?.to_owned()),
            date: j.get("date")?.as_u64()?,
            absent: j.get("absent")?.as_bool()?,
            plein: j.get("plein")?.as_bool()?,
        })
    }
}

/// Où en est la pièce sur ce téléphone.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Transfert {
    /// La mienne : clé, empreintes des segments scellés, dans l'ordre. `pret` : au serveur.
    Envoi {
        k: Graine,
        scelles: Vec<[u8; 32]>,
        pret: bool,
        original: Option<Original>,
    },
    /// La mienne, effacée du serveur sans que personne l'ait téléchargée : à renvoyer.
    Perimee(Original),
    /// Reçue par `faits` segments ; `voulue` : téléchargement demandé, repris après un arrêt.
    Reception {
        k: Option<Graine>,
        faits: u32,
        voulue: bool,
    },
    /// Entière sur le téléphone ; une grosse pièce à moi : téléchargée par quelqu'un.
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
            Self::Envoi {
                k,
                scelles,
                pret,
                original,
            } => json!({
                "k": b64u(k.as_bytes()), "scelles": b64u(&scelles.concat()), "pret": pret,
                "original": original.as_ref().map(Original::en_json),
            }),
            Self::Perimee(o) => json!({ "perimee": o.en_json() }),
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
            None if j.get("perimee").is_some() => {
                Self::Perimee(Original::de_json(j.get("perimee")?)?)
            }
            None => match j.get("scelles") {
                Some(l) => {
                    let l = octets(l)?;
                    let (scelles, reste) = l.as_chunks::<32>();
                    Self::Envoi {
                        k: graine(j.get("k")?)?,
                        scelles: reste.is_empty().then(|| scelles.to_vec())?,
                        pret: j.get("pret")?.as_bool()?,
                        original: crate::fil::ou_rien(j.get("original")?, Original::de_json)?,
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
    /// Octets `[de, a)` d'un fichier de la personne, sans le copier : [`Reponse::Original`].
    LireOriginal { chemin: Texte, de: u64, a: u64 },
    /// `octets` à la place `de` de la pièce, créée au besoin : [`Reponse::Ecrit`], une fois sur le
    /// disque.
    Ecrire { de: u64, octets: Secret },
    /// `octets` en clair à la place `de` du fichier `nom` que la personne télécharge. À 0 il est créé, encore caché ;
    /// avec `fin` il se montre, entier. Raté, il n'en reste rien : [`Reponse::Ecrit`].
    Telecharger {
        nom: Texte,
        de: u64,
        octets: Secret,
        fin: bool,
    },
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
    /// `None` : plus là, ou illisible ; sinon ses octets, et sa taille et sa date **après** la lecture.
    Original(Option<(Secret, u64, u64)>),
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
    /// L'envoi repart de zéro sous une clé neuve ; cette pièce-là n'est plus à personne.
    Refait([u8; 16]),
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
    /// Segments scellés reconnus dans l'original depuis le lancement de l'app.
    relus: u32,
    refaits: u32,
    pleins: u32,
    /// Téléchargement commencé : à jeter s'il ne finit pas.
    pub ouvert: Option<[u8; 16]>,
}

/// Segments qui portent le fichier ; un pour un fichier vide.
fn utiles(p: &Piece) -> u32 {
    segments_utiles(p.taille).max(1) as u32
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

    /// L'original a changé, ou son envoi est périmé.
    fn refaire(&mut self, t: u64, p: &mut Piece, taille: u64, date: u64) -> Pas {
        self.refaits += 1;
        let palier = bucket_for(taille)
            .ok()
            .filter(|_| taille <= TAILLE_MAX && self.refaits <= REFAITS_MAX);
        let Some(palier) = palier else {
            return Pas::Echec;
        };
        let avant = p.piece;
        if p.cles_neuves(date).is_err() {
            return self.echouer(t);
        }
        (p.taille, p.palier) = (taille, palier);
        (self.place, self.scelle, self.relus) = (None, None, 0);
        Pas::Refait(avant)
    }

    /// Rien n'est en cours. `range` : l'état de la discussion est sur le disque.
    pub fn avancer(&mut self, t: u64, p: &mut Piece, range: bool) -> Pas {
        // 7 jours au serveur, comme son message (D42-299). Gros : il impose la sienne.
        let creer = SurFichier::Creer {
            morceaux: p.palier,
            jours: 7,
        };
        let (envoi, original) = match &p.transfert {
            Transfert::Envoi {
                scelles, original, ..
            } => (Some(scelles.len() as u32), original.as_ref()),
            _ => (None, None),
        };
        let lire = |de, a| {
            Pas::App(match original {
                Some(o) => Quoi::LireOriginal {
                    chemin: o.chemin.clone(),
                    de,
                    a,
                },
                None => Quoi::Lire { de, a },
            })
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
        // Le bourrage d'un segment sans données n'est pas dans l'original.
        let a_relire = scelles.min(segments_utiles(p.taille) as u32);
        if original.is_some() && self.relus < a_relire {
            self.n = self.relus;
            let (de, a) = plage(p.taille, self.n);
            return lire(de, a);
        }
        let manque = |n: &u32| *n >= scelles || !place.arrive(*n);
        let Some(n) = (0..segment_count(p.palier)).find(manque) else {
            // Tout est arrivé : au serveur de le dire.
            self.place = None;
            return Pas::Serveur(creer);
        };
        self.n = n;
        match plage(p.taille, n) {
            (de, a) if de < a => lire(de, a),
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
            r: p.r.as_bytes(),
            k: k.as_bytes(),
            nom: &p.nom,
            mime: &p.mime,
            taille: p.taille,
        };
        let deja = scelles.get(self.n as usize);
        let neuf = deja.is_none();
        match f.sceller(&hasard(), self.n, clair, deja) {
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

    fn original(&mut self, t: u64, p: &mut Piece, lu: Option<(Secret, u64, u64)>) -> Pas {
        let Transfert::Envoi {
            k,
            scelles,
            original: Some(o),
            ..
        } = &mut p.transfert
        else {
            return Pas::Rien;
        };
        let Some((clair, taille, date)) = lu else {
            o.absent = true;
            return Pas::Echec;
        };
        if (taille, date) != (p.taille, o.date) {
            return self.refaire(t, p, taille, date);
        }
        let deja = scelles.get(self.n as usize).copied();
        if deja.is_none() || self.relus > self.n {
            return match self.sceller(t, p, &clair) {
                Pas::Echec => self.refaire(t, p, taille, date),
                pas => {
                    self.relus = self.relus.max(self.n + 1);
                    pas
                }
            };
        }
        let f = Fichier {
            r: p.r.as_bytes(),
            k: k.as_bytes(),
            nom: &p.nom,
            mime: &p.mime,
            taille,
        };
        match f.sceller(&hasard(), self.n, &clair, deja.as_ref()) {
            Ok(_) => {
                self.relus += 1;
                Pas::Rien
            }
            Err(Error::LectureIncomplete) => self.refaire(t, p, taille, date),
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
            Err(Erreur::FichierPlein) => {
                self.pleins += 1;
                if let Transfert::Envoi {
                    original: Some(o), ..
                } = &mut p.transfert
                    && self.pleins > PLEINE_MAX
                {
                    o.plein = true;
                    return Pas::Echec;
                }
                self.echouer(t)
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
            Reponse::Original(lu) => self.original(t, p, lu),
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
                let (fin, gros) = (utiles(p), p.gros());
                let Transfert::Reception { faits, voulue, .. } = &mut p.transfert else {
                    return Pas::Rien;
                };
                if ok {
                    *faits += 1;
                    (self.echecs, self.faux) = (0, 0);
                    if *faits >= fin {
                        self.ouvert = None;
                        p.transfert = Transfert::Recue;
                    }
                } else {
                    // Disque plein, sans doute : à la personne de redemander.
                    *voulue = false;
                    if gros {
                        (*faits, self.ouvert) = (0, None);
                    }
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
        let r = p.r.as_bytes();
        let connue = k.is_some();
        if !connue {
            match cle(r, p.palier, p.taille, segment) {
                Ok(x) => *k = Some(Graine::remplir(|o| o.copy_from_slice(&*x))),
                Err(_) => return self.faux(t, p),
            }
        }
        // Petit fichier : ce segment porte aussi ses données.
        if self.n != *faits {
            return Pas::Change;
        }
        let Some(k) = k else { return Pas::Rien };
        match ouvrir(r, k.as_bytes(), p.palier, p.taille, self.n, segment) {
            Ok(octets) if p.gros() => {
                self.ouvert = Some(p.piece);
                Pas::App(Quoi::Telecharger {
                    nom: p.nom.clone(),
                    de: plage(p.taille, self.n).0,
                    octets,
                    fin: self.n + 1 == utiles(p),
                })
            }
            Ok(clair) => Pas::App(Quoi::Ecrire {
                de: plage(p.taille, self.n).0,
                octets: clair,
            }),
            Err(_) => self.faux(t, p),
        }
    }
}
