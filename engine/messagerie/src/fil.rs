//! Fil d'une discussion à deux : les messages encore en vie, dans l'ordre où ils sont arrivés ici,
//! et ce que chacun des deux a le droit d'y changer. Tenu par [`crate::discussions`] ; les règles
//! sont dans l'en-tête de ce module.
//!
//! SECRETS : textes, noms de pièces, graines et enveloppes, effacés de la mémoire quand ils sont
//! lâchés ; l'arbre JSON d'un enregistrement l'est aussi, avant d'être libéré.
use crate::discussions::NOTES;
use crate::fichiers::{Original, Transfert, en_route};
use crate::garde::{JOUR, PreuveCanal, Secret, echeance, en_ids, entier, hex, id, liste, octets};
use crate::preuve::{ClePub, Defi, Reconnue, Verdict};
use crate::protocole::Id;
use crate::regles::Ik;
use serde_json::{Value, json};
use shhdrop_core::encoding::b64u;
use shhdrop_salon::{
    AFFICHAGE_MS, Capture, Enveloppe, Error, Genre, Graine, Lecture, Message, QuestionPosee,
    QuestionRecue, Regle, SortePiece, decoder, delai_ms, effacer_json, encoder, nouvel_id,
};
use std::cell::Cell;
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use zeroize::{Zeroize, Zeroizing};

/// Minuteur de 7 jours : aussi la vie la plus longue d'un message.
pub(crate) const SEPT_JOURS: u8 = 5;
/// Messages gardés par discussion et par auteur ; au-delà, le plus ancien du même auteur part.
pub const LIGNES_MAX: usize = 5000;
/// Identifiants déjà traités gardés par discussion, les plus récents.
const PASSES: usize = 1000;

/// Plus grand fichier qui n'est pas « gros » (52,4 Mo) : le contenu de 800 morceaux, seule taille que voit le serveur.
/// Un gros se lit à sa place d'origine et s'écrit chez l'autre au fil du téléchargement : jamais copié par l'app.
pub const PETIT_MAX: u64 = 799 * 65_536;
pub use shhdrop_core::format::TAILLE_MAX;
/// Ce qu'un gros fichier attend au serveur, qui l'impose ; ici, pour le dire à l'heure.
pub const GROS_MS: u64 = 6 * 3_600_000;

pub type Texte = Zeroizing<String>;

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Piece {
    pub r: Graine,
    pub piece: [u8; 16],
    pub palier: u32,
    pub nom: Texte,
    pub mime: String,
    pub taille: u64,
    pub sorte: SortePiece,
    pub duree_ms: Option<u32>,
    pub transfert: Transfert,
}

pub(crate) fn graine() -> Result<Graine, Error> {
    let mut r = Ok(());
    let g = Graine::remplir(|o| r = getrandom::fill(o));
    r.map(|()| g).map_err(|_| Error::MlsInterne)
}

impl Piece {
    pub fn gros(&self) -> bool {
        self.taille > PETIT_MAX
    }

    /// Nouvel envoi du même original, sans rien de l'ancien.
    pub(crate) fn cles_neuves(&mut self, date: u64) -> Result<(), Error> {
        let (Transfert::Envoi {
            original: Some(o), ..
        }
        | Transfert::Perimee(o)) = &self.transfert
        else {
            return Ok(());
        };
        let original = Original {
            chemin: o.chemin.clone(),
            date,
            absent: false,
            plein: false,
        };
        let (r, k, piece) = (graine()?, graine()?, nouvel_id()?);
        (self.r, self.piece) = (r, piece);
        self.transfert = Transfert::Envoi {
            k,
            scelles: Vec::new(),
            pret: false,
            original: Some(original),
        };
        Ok(())
    }

    pub(crate) fn message(&self) -> Message {
        Message::Piece {
            r: self.r.clone(),
            piece: self.piece,
            palier: self.palier,
            nom: self.nom.to_string(),
            mime: self.mime.clone(),
            taille: self.taille,
            sorte: self.sorte,
            duree_ms: self.duree_ms,
        }
    }
}

#[derive(Clone, PartialEq, Eq)]
pub enum Corps {
    Texte {
        x: Texte,
        /// Message auquel il répond (peut-être déjà effacé).
        cite: Option<Id>,
    },
    Piece(Box<Piece>),
    /// Message protégé. `enveloppe` : le message reçu, tant qu'il est fermé ; un message protégé
    /// envoyé ne garde pas son contenu.
    Protege {
        genre: Genre,
        duree_ms: Option<u32>,
        /// Vrai : code de 4 chiffres ; faux : Face ID ou empreinte.
        code: bool,
        lecture: Lecture,
        enveloppe: Option<Secret>,
    },
    QuestionPosee {
        x: Texte,
        etat: QuestionPosee,
        reponse: Option<Texte>,
    },
    /// `x` vide une fois la réponse refusée.
    QuestionRecue {
        x: Texte,
        etat: QuestionRecue,
    },
    /// « C'est bien toi ? » que j'ai demandé (D42-197) ; les coches disent si l'autre l'a vu.
    PreuvePosee {
        defi: Box<Defi>,
        /// Sans réponse à cette heure, une fois la demande vue.
        limite: Option<u64>,
        verdict: Option<Verdict>,
    },
    /// L'autre demande si c'est bien moi.
    PreuveRecue {
        nonce: [u8; 32],
        repondue: bool,
    },
    /// L'autre a enregistré ma photo `cible` (peut-être déjà effacée) (D42-166).
    Enregistree {
        cible: Id,
    },
    /// L'autre a fait, ou tenté, une capture d'écran (D42-169, D42-201), `fois` fois de suite
    /// (D42-204 : « ×3 »).
    Capture {
        quoi: Capture,
        fois: u32,
    },
    /// L'autre est revenu dans la discussion, peut-être depuis un autre téléphone (D42-209) :
    /// écrite par ma propre app, bouclier ou non.
    Retour,
    /// Revenu dans un groupe qui avançait sans moi : des messages, de moi ou des autres, se sont
    /// peut-être perdus.
    Manque,
    /// `nom` : celui du groupe ; d'un candidat, son pseudo.
    Invitation {
        nom: Texte,
        quoi: Invite,
    },
    Sondage(Box<Sondage>),
    /// Message effacé sans avoir été vu, dont rien n'est gardé.
    Vide,
}

#[derive(Clone, PartialEq, Eq)]
pub enum Invite {
    /// À donner à [`crate::conversations::Evenement::EntrerGroupe`] si la personne accepte.
    Recue { s_conv: Graine, acces: Graine },
    /// Un membre propose d'entrer : acceptée par [`super::discussions::Acte::Accepter`], elle attend un
    /// administrateur, puis l'entrée se fait seule.
    Proposee { groupe: Ik, acceptee: bool },
    /// Dans un groupe : l'auteur de la ligne propose `ik`. Un administrateur l'admet par
    /// [`shhdrop_salon::GesteGroupe::Admettre`], avec cet `acces` et cet auteur.
    Candidat { ik: Ik, acces: [u8; 32] },
}

impl Invite {
    fn en_json(&self, nom: &str) -> Value {
        match self {
            Invite::Recue { s_conv, acces } => json!({
                "k": "invitation",
                "s": b64u(s_conv.as_bytes()),
                "a": b64u(acces.as_bytes()),
                "x": nom,
            }),
            Invite::Proposee { groupe, acceptee } => {
                json!({ "k": "invitation", "g": b64u(groupe), "oui": acceptee, "x": nom })
            }
            Invite::Candidat { ik, acces } => {
                json!({ "k": "invitation", "c": b64u(ik), "a": b64u(acces), "x": nom })
            }
        }
    }

    fn de_json(c: &Value) -> Option<Self> {
        Some(if let Some(s) = c.get("s") {
            Invite::Recue {
                s_conv: Graine::new(fixe(s)?),
                acces: Graine::new(fixe(c.get("a")?)?),
            }
        } else if let Some(g) = c.get("g") {
            Invite::Proposee {
                groupe: fixe(g)?,
                acceptee: c.get("oui")?.as_bool()?,
            }
        } else {
            Invite::Candidat {
                ik: fixe(c.get("c")?)?,
                acces: fixe(c.get("a")?)?,
            }
        })
    }
}

/// Sondage d'un groupe (D42-273). Il ne s'efface jamais avant la fin du vote.
#[derive(Clone, PartialEq, Eq)]
pub struct Sondage {
    pub question: Texte,
    pub reponses: Vec<Texte>,
    pub plusieurs: bool,
    pub(crate) cache: bool,
    pub fin: u64,
    /// Réponses de chaque votant : un bit par rang.
    pub(crate) voix: BTreeMap<Ik, u8>,
    /// Membres qui ont vu le résultat.
    pub(crate) vus: BTreeSet<Ik>,
}

impl Sondage {
    pub fn fini(&self, maintenant: u64) -> bool {
        maintenant >= self.fin
    }

    pub fn votants(&self) -> usize {
        self.voix.len()
    }

    /// Voix de chaque réponse ; `None` : cachées jusqu'à la fin.
    pub fn resultats(&self, maintenant: u64) -> Option<Vec<usize>> {
        if self.cache && !self.fini(maintenant) {
            return None;
        }
        let voix = |n: usize| self.voix.values().filter(|v| **v & (1 << n) != 0).count();
        Some((0..self.reponses.len()).map(voix).collect())
    }

    pub fn choix(&self, ik: &Ik) -> Vec<u8> {
        let v = self.voix.get(ik).copied().unwrap_or(0);
        (0..8).filter(|n| v & 1 << n != 0).collect()
    }

    /// Faux : réponse qui n'existe pas, plusieurs quand une seule est permise.
    pub(crate) fn voter(&mut self, ik: Ik, choix: &[u8]) -> bool {
        let existe = |n: &u8| usize::from(*n) < self.reponses.len();
        if !choix.iter().all(existe) || choix.len() > 1 && !self.plusieurs {
            return false;
        }
        match choix.iter().fold(0, |v, n| v | 1 << n) {
            0 => self.voix.remove(&ik),
            v => self.voix.insert(ik, v),
        };
        true
    }

    fn en_json(&self) -> Value {
        let voix = self.voix.iter().map(|(k, v)| json!([b64u(k), v]));
        json!({
            "k": "sondage",
            "x": self.question.as_str(),
            "r": self.reponses.iter().map(|r| r.as_str()).collect::<Vec<_>>(),
            "m": self.plusieurs,
            "c": self.cache,
            "f": self.fin,
            "voix": voix.collect::<Vec<_>>(),
            "vus": self.vus.iter().map(|k| b64u(k)).collect::<Vec<_>>(),
        })
    }

    fn de_json(c: &Value) -> Option<Self> {
        let texte = |v: &Value| Some(Zeroizing::new(v.as_str()?.to_owned()));
        let voix = |v: &Value| Some((fixe(v.get(0)?)?, v.get(1)?.as_u64()?.try_into().ok()?));
        Some(Self {
            question: texte(c.get("x")?)?,
            reponses: liste(c.get("r")?, texte)?,
            plusieurs: c.get("m")?.as_bool()?,
            cache: c.get("c")?.as_bool()?,
            fin: entier(c.get("f")?)?,
            voix: liste(c.get("voix")?, voix)?.into_iter().collect(),
            vus: liste(c.get("vus")?, fixe)?.into_iter().collect(),
        })
    }
}

impl Corps {
    /// Ligne écrite par une app, pas un message : ni accusée, ni comptée, ni effacée par
    /// son « Nettoyer ».
    pub fn systeme(&self) -> bool {
        matches!(
            self,
            Corps::Enregistree { .. } | Corps::Capture { .. } | Corps::Retour | Corps::Manque
        )
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Etat {
    /// Message de l'autre.
    Recu,
    /// Pas encore pris par la boîte d'envoi.
    Attente,
    /// Pris par la boîte d'envoi sous cet identifiant ([`crate::conversations::Conversations::remise`]).
    Confie(Id),
    /// Refusé par la boîte d'envoi : ne partira pas.
    Echec,
    /// Effacé sans avoir été vu, 7 jours après l'envoi ; gardé 24 h de plus pour « Renvoyer ».
    NonVu,
}

#[derive(Clone, PartialEq, Eq)]
pub struct Ligne {
    pub id: Id,
    pub moi: bool,
    /// Heure affichée : celle de l'auteur, jamais après l'arrivée ici.
    pub heure: u64,
    /// Arrivée ou écriture ici (ms, heure du serveur).
    pub depuis: u64,
    pub minuteur: u8,
    pub corps: Corps,
    pub etat: Etat,
    pub modifie: bool,
    /// Vu par son destinataire : début du minuteur.
    pub vu: Option<u64>,
    /// L'autre a coupé ses accusés : `vu` ne se montre pas (D42-168).
    pub vu_discret: bool,
    /// À compter dans les non-lus (message reçu, ou réponse à juger).
    pub non_lu: bool,
    pub ma_reaction: Option<String>,
    pub sa_reaction: Option<String>,
    /// Membre du groupe qui l'a écrit ; `None` : moi, ou l'autre à deux.
    pub auteur: Option<Ik>,
    /// Réactions dans un groupe, les miennes aussi.
    pub reactions: Vec<(Ik, String)>,
    /// J'ai réagi ou modifié : la boîte d'envoi peut en garder une copie.
    pub(crate) geste: bool,
    /// Publication d'un canal : de quoi la signaler.
    pub preuve: Option<PreuveCanal>,
    /// L'épingle qui le tient ([`Fil::epingler`]).
    pub epingle: Option<Tenue>,
    pub note: Option<Note>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Tenue {
    pub fin: u64,
    pub mienne: bool,
    /// À la fin, le message part chez tous, même si sa durée finissait plus tard.
    pub emporte: bool,
}

/// Une ligne de [`super::discussions::NOTES`] : elle ne s'efface jamais seule. Venue d'une épingle, elle ne
/// garde rien qui mène à son auteur : ni nom, ni clé, ni discussion, ni identifiant du message (D42-303).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Note {
    /// Gardée en haut ; une seule à la fois.
    pub haut: bool,
    /// Liste à cocher : une case par ligne du texte après la première, son titre.
    pub coches: Option<Vec<bool>>,
}

impl Ligne {
    /// Heure de l'effacement si rien ne change (heure du serveur) ; `u64::MAX` : jamais seul. Vu et
    /// épinglé, il reste jusqu'à la fin de l'épingle, 8 jours après son envoi au plus ; par moi, c'est
    /// `Discussion::finir_epingle` qui le retire, vers les notes.
    pub fn fin(&self) -> u64 {
        if self.tenu().is_some_and(|e| e.mienne) && self.etat != Etat::NonVu {
            return u64::MAX;
        }
        self.echeance()
    }

    fn tenu(&self) -> Option<Tenue> {
        self.epingle.filter(|_| !self.moi || self.vu.is_some())
    }

    /// Celle qu'on montre : la même que [`Self::fin`], mon épingle comprise.
    pub fn echeance(&self) -> u64 {
        if self.note.is_some() {
            return u64::MAX;
        }
        let debut = match &self.corps {
            Corps::Sondage(s) => s.fin,
            _ => self.heure,
        };
        let max = debut.saturating_add(7 * JOUR);
        let protege = matches!(self.corps, Corps::Protege { .. });
        match (self.vu, &self.corps) {
            _ if self.etat == Etat::NonVu => max.saturating_add(JOUR),
            (None, _) => max,
            // Un vocal s'écoute jusqu'au bout : c'est `Lecture` qui l'efface.
            (
                _,
                Corps::Protege {
                    lecture: Lecture::Ouvert { .. },
                    ..
                },
            ) => max,
            (Some(vu), _) if self.moi && protege => max.min(vu.saturating_add(AFFICHAGE_MS)),
            (Some(vu), _) => {
                let seul = max.min(fin_minuteur(self.minuteur, vu));
                match self.tenu() {
                    Some(e) if e.emporte => e.fin.min(max.saturating_add(JOUR)),
                    Some(e) => e.fin.min(max.saturating_add(JOUR)).max(seul),
                    None => seul,
                }
            }
        }
    }

    pub(crate) fn echue(&self, maintenant: u64) -> bool {
        maintenant >= self.fin()
    }

    /// Échue à ces heures, minuteur ou lecture d'un message protégé, et toujours là.
    pub(crate) fn finie(&self, t: u64, maintenant: u64) -> bool {
        let lue = matches!(&self.corps, Corps::Protege { lecture, .. }
            if lecture.reste_ms(t) == Some(0));
        lue || self.echue(maintenant)
    }

    /// Répondre, réagir, épingler : jamais sur un message protégé (D42-133), une question ou un
    /// message déjà effacé.
    pub fn ordinaire(&self) -> bool {
        matches!(self.corps, Corps::Texte { .. } | Corps::Piece(_)) && self.etat != Etat::NonVu
    }

    /// Un message écrit : ce qui s'épingle (D42-303).
    pub(crate) fn ecrit(&self) -> bool {
        matches!(self.corps, Corps::Texte { .. }) && self.ordinaire()
    }

    /// Dans un groupe : un sondage aussi.
    pub(crate) fn reagissable(&self) -> bool {
        self.ordinaire() || matches!(self.corps, Corps::Sondage(_)) && self.etat != Etat::NonVu
    }

    pub(crate) fn piece(&self) -> Option<&Piece> {
        match &self.corps {
            Corps::Piece(p) => Some(p),
            _ => None,
        }
    }

    /// Mon fichier n'est pas encore entier au serveur : personne n'a ce message.
    pub(crate) fn en_envoi(&self) -> bool {
        let p = self.piece();
        p.is_some_and(|p| matches!(p.transfert, Transfert::Envoi { pret: false, .. }))
    }

    /// Pièce de l'autre qui n'est pas, ou ne sera jamais, sur le téléphone : ni vue ni enregistrée.
    pub(crate) fn pas_recue(&self) -> bool {
        let p = self.piece();
        !self.moi && p.is_some_and(|p| p.transfert != Transfert::Recue)
    }

    /// Heure où un gros fichier, toujours pas téléchargé, n'est plus au serveur.
    pub fn perime(&self) -> Option<u64> {
        let p = self.piece().filter(|p| p.gros())?;
        let attend = match &p.transfert {
            Transfert::Envoi { pret, .. } => *pret,
            Transfert::Reception { voulue, .. } => !voulue,
            _ => false,
        };
        attend.then(|| self.heure.saturating_add(GROS_MS))
    }

    /// Fichier à avancer.
    pub(crate) fn en_route(&self) -> bool {
        self.piece().is_some_and(en_route) && matches!(self.etat, Etat::Attente | Etat::Recu)
    }

    /// `None` : rien à garder (message protégé ouvert).
    fn en_json(&self) -> Option<Value> {
        let corps = match &self.corps {
            Corps::Texte { x, cite } => {
                json!({ "k": "texte", "x": x.as_str(), "cite": cite.map(|c| hex(&c)) })
            }
            Corps::Piece(p) => {
                let e = enveloppe(self.id, self.heure, p.message()).ok()?;
                json!({ "k": "piece", "env": b64u(&e), "transfert": p.transfert.en_json() })
            }
            Corps::Protege {
                lecture: Lecture::Ouvert { .. } | Lecture::Efface,
                ..
            } => return None,
            Corps::Protege {
                genre,
                duree_ms,
                code,
                lecture,
                enveloppe,
            } => json!({
                "k": "protege",
                "genre": genre.nom(),
                "duree_ms": duree_ms,
                "code": code,
                "rates": match lecture {
                    Lecture::Ferme { rates } => Some(rates),
                    _ => None,
                },
                "env": enveloppe.as_ref().map(|e| b64u(e)),
            }),
            Corps::QuestionPosee { x, reponse, .. } => json!({
                "k": "posee",
                "x": x.as_str(),
                "reponse": reponse.as_ref().map(|r| r.as_str()),
            }),
            Corps::QuestionRecue { x, etat } => json!({
                "k": "question",
                "x": x.as_str(),
                "etat": match etat {
                    QuestionRecue::Attente => "attente",
                    QuestionRecue::Repondue => "repondue",
                    QuestionRecue::Acceptee => "acceptee",
                    QuestionRecue::Refusee => "refusee",
                },
            }),
            Corps::PreuvePosee {
                defi,
                limite,
                verdict,
            } => json!({
                "k": "preuve_posee",
                "n": b64u(defi.nonce()),
                "moi": b64u(&defi.moi),
                "ik": b64u(&defi.reconnue.ik),
                "telephone": b64u(&defi.reconnue.telephone),
                "visage": defi.reconnue.visage.map(|v| b64u(&v)),
                "limite": limite,
                "verdict": verdict.map(|v| match v {
                    Verdict::Confirmee => "confirmee",
                    Verdict::AutreTelephone => "autre_telephone",
                    Verdict::VisageChange => "visage_change",
                    Verdict::SansReponse => "sans_reponse",
                    Verdict::EncoreSansReponse => "encore_sans_reponse",
                }),
            }),
            Corps::PreuveRecue { nonce, repondue } => json!({
                "k": "preuve_recue",
                "n": b64u(nonce),
                "repondue": repondue,
            }),
            Corps::Enregistree { cible } => json!({ "k": "enregistree", "cible": hex(cible) }),
            Corps::Capture { quoi, fois } => match quoi.sorte() {
                None => json!({ "k": "capture", "n": fois }),
                Some((q, None)) => json!({ "k": "capture", "q": q, "n": fois }),
                Some((q, Some((g, r)))) => {
                    json!({ "k": "capture", "q": q, "g": g.nom(), "r": r, "n": fois })
                }
            },
            Corps::Retour => json!({ "k": "retour" }),
            Corps::Manque => json!({ "k": "manque" }),
            Corps::Invitation { nom, quoi } => quoi.en_json(nom),
            Corps::Sondage(s) => s.en_json(),
            Corps::Vide => json!({ "k": "vide" }),
        };
        let mut v = json!({
            "id": hex(&self.id),
            "heure": self.heure,
            "depuis": self.depuis,
            "minuteur": self.minuteur,
            "corps": corps,
            "etat": match &self.etat {
                Etat::Recu => "recu".to_owned(),
                Etat::Attente => "attente".to_owned(),
                Etat::Confie(e) => hex(e),
                Etat::Echec => "echec".to_owned(),
                Etat::NonVu => "non_vu".to_owned(),
            },
            "modifie": self.modifie,
            "vu": self.vu,
            "vu_discret": self.vu_discret,
            "non_lu": self.non_lu,
            "ma_reaction": self.ma_reaction,
            "sa_reaction": self.sa_reaction,
            "geste": self.geste,
        });
        if let Some(a) = &self.auteur {
            v["auteur"] = json!(b64u(a));
        }
        if !self.reactions.is_empty() {
            let l = self.reactions.iter().map(|(k, e)| json!([b64u(k), e]));
            v["reactions"] = l.collect();
        }
        if let Some(p) = &self.preuve {
            v["preuve"] = json!(b64u(&p[..]));
        }
        if let Some(e) = self.epingle {
            v["epingle"] = json!([e.fin, e.mienne, e.emporte]);
        }
        if let Some(n) = &self.note {
            v["note"] = json!({ "moi": self.moi, "haut": n.haut, "coches": n.coches });
        }
        Some(v)
    }

    fn de_json(j: &Value) -> Option<Self> {
        let etat = match j.get("etat")?.as_str()? {
            "recu" => Etat::Recu,
            "attente" => Etat::Attente,
            "echec" => Etat::Echec,
            "non_vu" => Etat::NonVu,
            _ => Etat::Confie(id(j.get("etat")?)?),
        };
        let texte = |v: &Value| Some(Zeroizing::new(v.as_str()?.to_owned()));
        let c = j.get("corps")?;
        let corps = match c.get("k")?.as_str()? {
            "texte" => Corps::Texte {
                x: texte(c.get("x")?)?,
                cite: ou_rien(c.get("cite")?, id)?,
            },
            "piece" => {
                let env = Zeroizing::new(octets(c.get("env")?)?);
                let transfert = Transfert::de_json(c.get("transfert")?)?;
                let p = piece(decoder(&env).ok()?.message)?;
                let transfert = match transfert {
                    // Ce qui en était écrit est parti avec l'app.
                    Transfert::Reception { k, .. } if p.gros() => Transfert::Reception {
                        k,
                        faits: 0,
                        voulue: false,
                    },
                    x => x,
                };
                Corps::Piece(Box::new(Piece { transfert, ..p }))
            }
            "protege" => Corps::Protege {
                genre: Genre::depuis_nom(c.get("genre")?.as_str()?)?,
                duree_ms: ou_rien(c.get("duree_ms")?, |v| u32::try_from(v.as_u64()?).ok())?,
                code: c.get("code")?.as_bool()?,
                lecture: match ou_rien(c.get("rates")?, |v| u8::try_from(v.as_u64()?).ok())? {
                    Some(rates) => Lecture::Ferme { rates },
                    None => Lecture::Echec,
                },
                enveloppe: ou_rien(c.get("env")?, octets)?.map(Zeroizing::new),
            },
            "posee" => {
                let reponse = ou_rien(c.get("reponse")?, texte)?;
                Corps::QuestionPosee {
                    x: texte(c.get("x")?)?,
                    etat: match reponse {
                        Some(_) => QuestionPosee::AJuger,
                        None => QuestionPosee::Attente,
                    },
                    reponse,
                }
            }
            "question" => Corps::QuestionRecue {
                x: texte(c.get("x")?)?,
                etat: match c.get("etat")?.as_str()? {
                    "attente" => QuestionRecue::Attente,
                    "repondue" => QuestionRecue::Repondue,
                    "acceptee" => QuestionRecue::Acceptee,
                    "refusee" => QuestionRecue::Refusee,
                    _ => return None,
                },
            },
            "preuve_posee" => {
                let reconnue = Reconnue::nouvelle(
                    fixe(c.get("ik")?)?,
                    fixe(c.get("telephone")?)?,
                    ou_rien(c.get("visage")?, fixe)?,
                )?;
                let (moi, nonce) = (fixe(c.get("moi")?)?, fixe(c.get("n")?)?);
                let verdict = |v: &Value| {
                    Some(match v.as_str()? {
                        "confirmee" => Verdict::Confirmee,
                        "autre_telephone" => Verdict::AutreTelephone,
                        "visage_change" => Verdict::VisageChange,
                        "sans_reponse" => Verdict::SansReponse,
                        "encore_sans_reponse" => Verdict::EncoreSansReponse,
                        _ => return None,
                    })
                };
                Corps::PreuvePosee {
                    defi: Box::new(Defi::avec_nonce(moi, reconnue, nonce)),
                    limite: ou_rien(c.get("limite")?, entier)?,
                    verdict: ou_rien(c.get("verdict")?, verdict)?,
                }
            }
            "preuve_recue" => Corps::PreuveRecue {
                nonce: fixe(c.get("n")?)?,
                repondue: c.get("repondue")?.as_bool()?,
            },
            "enregistree" => Corps::Enregistree {
                cible: id(c.get("cible")?)?,
            },
            "capture" => Corps::Capture {
                quoi: match c.get("q") {
                    None => Capture::Ordinaire,
                    Some(q) => {
                        let contenu = match c.get("g") {
                            Some(g) => Some((g.as_str()?, c.get("r")?.as_bool()?)),
                            None => None,
                        };
                        Capture::depuis(q.as_str()?, contenu)?
                    }
                },
                fois: c.get("n")?.as_u64()?.try_into().ok()?,
            },
            "retour" => Corps::Retour,
            "manque" => Corps::Manque,
            "invitation" => Corps::Invitation {
                nom: texte(c.get("x")?)?,
                quoi: Invite::de_json(c)?,
            },
            "sondage" => Corps::Sondage(Box::new(Sondage::de_json(c)?)),
            "vide" => Corps::Vide,
            _ => return None,
        };
        let emoji = |v: &Value| v.as_str().map(str::to_owned);
        let reaction = |v: &Value| Some((fixe(v.get(0)?)?, emoji(v.get(1)?)?));
        let (note, a_moi, ancienne) = match j.get("note") {
            // Forme d'une ancienne version, avec l'auteur et son nom : seul le texte en est lu (D42-303).
            Some(Value::Array(n)) => {
                let a_moi = fixe(n.first()?)? == NOTES;
                (Some(Note::default()), a_moi, !a_moi)
            }
            Some(n) => {
                let coches = ou_rien(n.get("coches")?, |v| liste(v, Value::as_bool))?;
                let haut = n.get("haut")?.as_bool()?;
                let note = Note { haut, coches };
                (Some(note), n.get("moi")?.as_bool()?, false)
            }
            None => (None, false, false),
        };
        // Sa pièce est scellée au nom de la discussion d'où elle vient : elle ne se garde pas.
        if ancienne && !matches!(corps, Corps::Texte { .. }) {
            return None;
        }
        let depuis = entier(j.get("depuis")?)?;
        Some(Self {
            id: if ancienne {
                nouvel_id().ok()?
            } else {
                id(j.get("id")?)?
            },
            moi: etat != Etat::Recu || a_moi,
            heure: if ancienne {
                depuis
            } else {
                entier(j.get("heure")?)?
            },
            depuis,
            minuteur: u8::try_from(j.get("minuteur")?.as_u64()?).ok()?,
            corps,
            etat,
            modifie: j.get("modifie")?.as_bool()?,
            vu: ou_rien(j.get("vu")?, entier)?,
            vu_discret: j.get("vu_discret")?.as_bool()?,
            non_lu: j.get("non_lu")?.as_bool()?,
            ma_reaction: ou_rien(j.get("ma_reaction")?, emoji)?,
            sa_reaction: ou_rien(j.get("sa_reaction")?, emoji)?,
            auteur: j
                .get("auteur")
                .filter(|_| !ancienne)
                .map_or(Some(None), |v| fixe(v).map(Some))?,
            reactions: j
                .get("reactions")
                .map_or(Some(Vec::new()), |l| liste(l, reaction))?,
            geste: j.get("geste").and_then(Value::as_bool).unwrap_or(false),
            preuve: match j.get("preuve") {
                Some(x) => Some(octets(x)?.try_into().ok()?),
                None => None,
            },
            epingle: j.get("epingle").and_then(|e| {
                Some(Tenue {
                    fin: entier(e.get(0)?)?,
                    mienne: e.get(1)?.as_bool()?,
                    emporte: e.get(2)?.as_bool()?,
                })
            }),
            note,
        })
    }
}

fn fixe<const N: usize>(v: &Value) -> Option<[u8; N]> {
    octets(v)?.try_into().ok()
}

/// Fin d'un minuteur parti à `vu`. « Dès lu » : 30 s (`effacement.rs`) ; un numéro que personne ne
/// choisit vaut 7 jours, le plus long permis.
fn fin_minuteur(minuteur: u8, vu: u64) -> u64 {
    match minuteur {
        1 => vu.saturating_add(delai_ms(Regle::DesLu).unwrap_or(0)),
        2..=4 => echeance(minuteur, vu).unwrap_or(vu),
        _ => vu.saturating_add(7 * JOUR),
    }
}

pub(crate) fn piece(m: Message) -> Option<Piece> {
    let Message::Piece {
        r,
        piece,
        palier,
        nom,
        mime,
        taille,
        sorte,
        duree_ms,
    } = m
    else {
        return None;
    };
    Some(Piece {
        r,
        piece,
        palier,
        nom: Zeroizing::new(nom),
        mime,
        taille,
        sorte,
        duree_ms,
        transfert: Transfert::PROPOSE,
    })
}

/// Enveloppe du salon ; les textes du message sont effacés une fois écrits.
pub(crate) fn enveloppe(id: Id, heure_ms: u64, message: Message) -> Result<Secret, Error> {
    let mut e = Enveloppe {
        id,
        heure_ms,
        regle: Regle::Desactive,
        message,
    };
    let r = encoder(&e);
    match &mut e.message {
        Message::Texte { x } | Message::Reponse { x, .. } | Message::Modif { x, .. } => x.zeroize(),
        Message::Piece { nom, .. } => nom.zeroize(),
        _ => {}
    }
    r
}

/// Texte ou réponse, sous l'identifiant du message.
pub(crate) fn enveloppe_texte(
    id: Id,
    heure: u64,
    x: &str,
    cite: Option<Id>,
) -> Result<Secret, Error> {
    let x = x.to_owned();
    let message = match cite {
        Some(cible) => Message::Reponse { cible, x },
        None => Message::Texte { x },
    };
    enveloppe(id, heure, message)
}

pub(crate) fn ou_rien<T>(v: &Value, f: impl Fn(&Value) -> Option<T>) -> Option<Option<T>> {
    match v {
        Value::Null => Some(None),
        v => f(v).map(Some),
    }
}

/// À donner aux conversations, dans l'ordre.
#[derive(Clone, PartialEq, Eq)]
pub(crate) enum Quoi {
    /// `message` : l'enveloppe est celle de la ligne `cible`, pas un geste sur elle.
    Ecrire {
        donnees: Secret,
        minuteur: u8,
        message: bool,
        /// Dépôt du message que celui-ci efface, à vider du serveur.
        retire: Option<Id>,
    },
    Oublier {
        ids: Vec<Id>,
        par: Option<Secret>,
    },
}

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Sortant {
    pub n: u64,
    /// Ligne dont il porte le contenu : il part avec elle.
    pub cible: Option<Id>,
    pub quoi: Quoi,
    /// Geste à défaire s'il ne part jamais.
    pub avant: Option<Avant>,
}

/// La ligne visée avant mon geste.
#[derive(Clone, PartialEq, Eq)]
pub(crate) enum Avant {
    Texte {
        x: Texte,
        modifie: bool,
    },
    Reaction {
        avant: Option<String>,
        emoji: String,
    },
}

impl Avant {
    fn en_json(&self) -> Value {
        match self {
            Self::Texte { x, modifie } => json!({ "x": x.as_str(), "modifie": modifie }),
            Self::Reaction { avant, emoji } => json!({ "avant": avant, "emoji": emoji }),
        }
    }

    fn de_json(j: &Value) -> Option<Self> {
        let texte = |v: &Value| v.as_str().map(str::to_owned);
        Some(match j.get("x") {
            Some(x) => Self::Texte {
                x: Zeroizing::new(texte(x)?),
                modifie: j.get("modifie")?.as_bool()?,
            },
            None => Self::Reaction {
                avant: ou_rien(j.get("avant")?, texte)?,
                emoji: texte(j.get("emoji")?)?,
            },
        })
    }
}

/// Geste pris par la boîte d'envoi sous `envoi`, pas encore déposé au serveur.
pub(crate) struct Confie {
    pub envoi: Id,
    pub cible: Id,
    pub avant: Avant,
}

/// Preuve du téléphone attendue de l'autre, avant ou avec son prochain message (D42-199).
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct Du {
    /// Il est revenu dans la discussion : bouclier caché d'ici là.
    pub cache: bool,
    /// Un message est arrivé sans elle : bouclier perdu à cette heure.
    pub limite: Option<u64>,
}

/// Ce qu'un membre présent a vu d'un groupe (D42-207), en numéros de ligne : tout ce qui est avant.
#[derive(Clone, Copy, PartialEq, Eq, Default)]
pub(crate) struct Membre {
    pub moi: bool,
    /// Entré là : les lignes d'avant ne l'attendent pas.
    pub depuis: u64,
    pub vu: u64,
    /// Mes messages à part : leur place dans le fil n'est pas celle du serveur.
    pub vu_miens: u64,
    /// « Vu » coupé : son nom ne se montre pas.
    pub discret: bool,
}

/// Ce que toutes les lignes d'un fil disent ensemble.
#[derive(Clone, Copy)]
pub(crate) struct Bilan {
    pub non_lus: usize,
    /// Première échéance (heure du serveur).
    pub fin: u64,
    /// Premier gros fichier à ne plus attendre (heure du serveur).
    pub perime: u64,
    /// Fin de la première lecture en cours (horloge monotone).
    pub lecture: u64,
    /// Une de mes demandes de preuve n'est pas jugée.
    pub preuves: bool,
    /// Un fichier à avancer.
    pub en_route: bool,
    pub invitations: bool,
}

#[derive(Default)]
pub(crate) struct Fil {
    pub lignes: BTreeMap<u64, Ligne>,
    /// Vidé par toute ligne qui change : rien ne relit tout le fil à chaque événement.
    bilan: Cell<Option<Bilan>>,
    pub par_id: BTreeMap<Id, u64>,
    pub epinglee: bool,
    /// Dernier message (ms, heure du serveur).
    pub activite: u64,
    /// Message épinglé par moi, par l'autre, et jusqu'à quand.
    pub epingle: Option<(Id, u64)>,
    /// Identifiant qu'aura la note née de `epingle`, tiré au hasard : app tuée en chemin, elle ne se fait
    /// pas deux fois, et rien ne la relie au message une fois l'épingle finie.
    pub epingle_note: Option<Id>,
    pub epingle_autre: Option<(Id, u64)>,
    /// Dans un groupe : qui a posé `epingle_autre`, la plus récente des autres membres.
    pub epingle_de: Option<Ik>,
    /// Lignes parties et réactions reçues : jamais traitées deux fois.
    pub passes: VecDeque<Id>,
    /// La coche du contact doit tomber, pas encore écrit.
    pub suspect: bool,
    /// Photo de l'autre en petit.
    pub vignette: Option<Vec<u8>>,
    /// Clé du téléphone d'où il a écrit en dernier, prouvée par sa signature.
    pub telephone: Option<ClePub>,
    /// Son téléphone reste à prouver.
    pub du: Option<Du>,
    pub sortie: VecDeque<Sortant>,
    /// Fichiers à finir au serveur : effacé pour tous s'il est à moi, reçu ou refusé sinon.
    pub a_finir: Vec<Id>,
    pub gestes: Vec<Confie>,
    /// Plus grand numéro déjà donné aux conversations (peut-être, après un arrêt de l'app).
    pub donne: u64,
    /// Plus grand numéro de sortie rangé.
    pub garde: u64,
    pub numero: u64,
    /// Membres présents, nous compris ; `None` : discussion à deux.
    pub groupe: Option<BTreeMap<Ik, Membre>>,
    /// Canal : `groupe` n'a que moi, et la durée compte depuis la publication.
    pub canal: bool,
    pub touchees: BTreeSet<u64>,
    pub tete_touchee: bool,
}

impl Fil {
    pub fn ligne(&self, id: &Id) -> Option<&Ligne> {
        self.lignes.get(self.par_id.get(id)?)
    }

    /// Ligne qui va changer : à ranger.
    pub fn changer(&mut self, id: &Id) -> Option<&mut Ligne> {
        let n = *self.par_id.get(id)?;
        self.touchees.insert(n);
        self.ligne_mut(n)
    }

    /// Ligne `n`, à ranger ensuite si elle change.
    pub fn ligne_mut(&mut self, n: u64) -> Option<&mut Ligne> {
        self.bilan.take();
        self.lignes.get_mut(&n)
    }

    pub fn bilan(&self) -> Bilan {
        if let Some(b) = self.bilan.get() {
            return b;
        }
        let mut b = Bilan {
            non_lus: 0,
            fin: u64::MAX,
            perime: u64::MAX,
            lecture: u64::MAX,
            preuves: false,
            en_route: false,
            invitations: false,
        };
        for l in self.lignes.values() {
            b.non_lus += usize::from(l.non_lu);
            b.fin = b.fin.min(l.fin());
            b.perime = b.perime.min(l.perime().unwrap_or(u64::MAX));
            match &l.corps {
                Corps::Protege {
                    lecture: Lecture::Ouvert { fin_ms: Some(f) },
                    ..
                } => b.lecture = b.lecture.min(*f),
                Corps::PreuvePosee { verdict: None, .. } => b.preuves = true,
                Corps::Invitation { .. } => b.invitations = true,
                _ => b.en_route |= l.en_route(),
            }
        }
        self.bilan.set(Some(b));
        b
    }

    pub fn passe(&mut self, id: Id) {
        self.passes.push_back(id);
        if self.passes.len() > PASSES {
            self.passes.pop_front();
        }
        self.tete_touchee = true;
    }

    /// Numéro de la prochaine ligne, jamais déjà compté comme vu.
    pub fn suivant(&self) -> u64 {
        let n = self.lignes.last_key_value().map_or(0, |(n, _)| n + 1);
        let l = self.groupe.iter().flat_map(BTreeMap::values);
        l.flat_map(|m| [m.depuis, m.vu, m.vu_miens])
            .fold(n, u64::max)
    }

    /// Nouvelle ligne au bas du fil.
    pub fn ajouter(&mut self, l: Ligne) {
        let n = self.suivant();
        self.activite = l.depuis;
        self.tete_touchee = true;
        self.touchees.insert(n);
        self.par_id.insert(l.id, n);
        let de = (l.moi, l.auteur);
        let note = l.note.is_some();
        self.lignes.insert(n, l);
        self.bilan.take();
        if note {
            return;
        }
        let memes = |l: &&Ligne| (l.moi, l.auteur) == de;
        if self.lignes.values().filter(memes).count() > LIGNES_MAX
            && let Some(id) = self.lignes.values().find(memes).map(|l| l.id)
        {
            self.retirer(&id);
        }
    }

    /// Mon épingle, ou celle de l'autre, et le message qu'elle tient. Dans un groupe, elle n'emporte que
    /// le message de qui l'a posée : un membre n'efface pas ceux des autres.
    pub fn epingler(&mut self, moi: bool, epingle: Option<(Id, u64)>) {
        let place = if moi {
            &mut self.epingle
        } else {
            &mut self.epingle_autre
        };
        let avant = std::mem::replace(place, epingle);
        if moi && epingle.is_none() {
            self.epingle_note = None;
        }
        self.tete_touchee = true;
        for (id, _) in avant.into_iter().chain(epingle) {
            let Some(l) = self.ligne(&id) else { continue };
            let a_deux = self.groupe.is_none();
            let tenue = |e: Option<(Id, u64)>, mienne, sien| {
                e.filter(|e| e.0 == id).map(|(_, fin)| Tenue {
                    fin,
                    mienne,
                    emporte: a_deux || sien,
                })
            };
            let sien = l.auteur.is_some() && l.auteur == self.epingle_de;
            let tient = tenue(self.epingle, true, l.moi);
            let tient = tient.or(tenue(self.epingle_autre, false, sien));
            if let Some(l) = self.changer(&id) {
                l.epingle = tient;
            }
        }
    }

    /// La ligne quitte le fil, l'état gardé et ce qui n'était pas encore parti.
    pub fn retirer(&mut self, id: &Id) -> Option<Ligne> {
        let n = self.par_id.remove(id)?;
        self.touchees.insert(n);
        self.lacher(id);
        for e in [&mut self.epingle, &mut self.epingle_autre] {
            e.take_if(|(i, _)| i == id);
        }
        let l = self.lignes.remove(&n)?;
        if l.note.is_none() {
            self.passe(*id);
        }
        self.bilan.take();
        self.finir(&l.corps);
        Some(l)
    }

    /// Quelqu'un a mon gros fichier `id` : plus rien à renvoyer.
    pub fn telechargee(&mut self, id: &Id) {
        let mienne = |l: &Ligne| l.moi && l.perime().is_some();
        if self.ligne(id).is_some_and(mienne)
            && let Some(l) = self.changer(id)
            && let Corps::Piece(p) = &mut l.corps
        {
            p.transfert = Transfert::Recue;
        }
    }

    /// La pièce de `corps` ne sert plus à personne ici.
    pub fn finir(&mut self, corps: &Corps) {
        if let Corps::Piece(p) = corps
            && matches!(
                p.transfert,
                Transfert::Envoi { .. } | Transfert::Reception { .. }
            )
        {
            self.a_finir.push(p.piece);
            self.tete_touchee = true;
        }
    }

    /// Une ligne nomme cette pièce.
    pub fn nomme(&self, piece: &Id) -> bool {
        let l = self.lignes.values();
        l.filter_map(|l| l.piece()).any(|p| p.piece == *piece)
    }

    /// Ce qui attend pour la ligne `id` ne partira pas.
    pub fn lacher(&mut self, id: &Id) {
        self.sortie.retain(|s| s.cible != Some(*id));
        self.gestes.retain(|g| g.cible != *id);
        self.tete_touchee = true;
    }

    pub fn sortir(&mut self, cible: Option<Id>, quoi: Quoi) {
        self.numero += 1;
        self.sortie.push_back(Sortant {
            n: self.numero,
            cible,
            quoi,
            avant: None,
        });
        self.tete_touchee = true;
    }

    /// Mon geste `quoi` sur la ligne `cible`.
    pub fn sortir_geste(&mut self, cible: Id, quoi: Quoi, avant: Avant) {
        self.sortir(Some(cible), quoi);
        if let Some(s) = self.sortie.back_mut() {
            s.avant = Some(avant);
        }
        if let Some(l) = self.changer(&cible) {
            l.geste = true;
        }
    }

    /// Texte d'avant une modification de `cible` pas encore déposée, que la suivante remplace.
    pub fn reprendre_texte(&mut self, cible: &Id) -> Option<Avant> {
        let texte = |a: &Avant| matches!(a, Avant::Texte { .. });
        let confie = |g: &Confie| g.cible == *cible && texte(&g.avant);
        if let Some(i) = self.gestes.iter().position(confie) {
            return Some(self.gestes.remove(i).avant);
        }
        let mut l = self.sortie.iter_mut().filter(|s| s.cible == Some(*cible));
        l.find_map(|s| s.avant.take_if(|a| texte(a)))
    }

    /// Message `id` pas encore parti, réécrit : il attend, avec les suivants, d'être rangé ainsi.
    pub fn remplacer(&mut self, id: &Id, par: Secret) {
        let message = |s: &Sortant| {
            matches!(s.quoi, Quoi::Ecrire { message: true, .. }) && s.cible == Some(*id)
        };
        let Some(i) = self.sortie.iter().position(message) else {
            return;
        };
        if let Quoi::Ecrire { donnees, .. } = &mut self.sortie[i].quoi {
            *donnees = par;
        }
        for s in self.sortie.range_mut(i..) {
            self.numero += 1;
            s.n = self.numero;
        }
        self.tete_touchee = true;
    }

    /// Message `id` peut-être déjà dans la boîte d'envoi (sinon : personne d'autre ne l'a).
    pub fn parti(&self, id: &Id) -> bool {
        !self.ligne(id).is_some_and(Ligne::en_envoi)
            && !self.sortie.iter().any(|s| {
                let message = matches!(s.quoi, Quoi::Ecrire { message: true, .. });
                message && s.cible == Some(*id) && s.n > self.donne
            })
    }

    /// File des envois illisible ou absente : ses messages ne partiront plus, la personne les
    /// renvoie.
    pub fn perdus(&mut self) {
        let message = |s: &&Sortant| matches!(s.quoi, Quoi::Ecrire { message: true, .. });
        let partiront = self.sortie.iter().filter(message).filter_map(|s| s.cible);
        let partiront: BTreeSet<Id> = partiront.collect();
        let attente = self.lignes.values().filter(|l| l.etat == Etat::Attente);
        for id in attente.map(|l| l.id).collect::<Vec<_>>() {
            if partiront.contains(&id) || self.ligne(&id).is_some_and(Ligne::en_envoi) {
                continue;
            }
            if let Some(l) = self.changer(&id) {
                l.etat = Etat::Echec;
            }
        }
    }

    /// Octets de la ligne `n` à ranger ; `None` : à effacer.
    pub fn ranger_ligne(&self, n: u64, compte: &str) -> Option<Secret> {
        en_octets(self.lignes.get(&n)?.en_json()?, compte)
    }

    pub fn ranger_tete(&self, compte: &str) -> Option<Secret> {
        let epingle = |e: Option<(Id, u64)>| e.map(|(i, fin)| json!({ "id": hex(&i), "fin": fin }));
        let passes: Vec<Id> = self.passes.iter().copied().collect();
        let sortant = |s: &Sortant| {
            let mut v = match &s.quoi {
                Quoi::Ecrire {
                    donnees,
                    minuteur,
                    message,
                    retire,
                } => {
                    let mut v = json!({
                        "donnees": b64u(donnees),
                        "minuteur": minuteur,
                        "message": message,
                    });
                    if let Some(r) = retire {
                        v["retire"] = json!(hex(r));
                    }
                    v
                }
                Quoi::Oublier { ids, par } => {
                    json!({ "oublier": en_ids(ids), "par": par.as_ref().map(|p| b64u(p)) })
                }
            };
            v["n"] = json!(s.n);
            v["cible"] = json!(s.cible.map(|c| hex(&c)));
            v["avant"] = json!(s.avant.as_ref().map(Avant::en_json));
            v
        };
        let confie = |g: &Confie| json!({ "envoi": hex(&g.envoi), "cible": hex(&g.cible), "avant": g.avant.en_json() });
        let mut v = json!({
            "epinglee": self.epinglee,
            "activite": self.activite,
            "epingle": epingle(self.epingle),
            "epingle_note": self.epingle_note.map(|i| hex(&i)),
            "epingle_autre": epingle(self.epingle_autre),
            "passes": en_ids(&passes),
            "suspect": self.suspect,
            "vignette": self.vignette.as_ref().map(|v| b64u(v)),
            "telephone": self.telephone.map(|c| b64u(&c)),
            "du": self.du.map(|d| json!({ "cache": d.cache, "limite": d.limite })),
            "sortie": self.sortie.iter().map(sortant).collect::<Vec<_>>(),
            "a_finir": en_ids(&self.a_finir),
            "gestes": self.gestes.iter().map(confie).collect::<Vec<_>>(),
        });
        if let Some(ik) = &self.epingle_de {
            v["epingle_de"] = json!(b64u(ik));
        }
        if let Some(l) = &self.groupe {
            let l = l
                .iter()
                .map(|(k, m)| json!([b64u(k), m.depuis, m.vu, m.vu_miens, m.discret, m.moi]));
            v["groupe"] = l.collect();
        }
        if self.canal {
            v["canal"] = json!(true);
        }
        en_octets(v, compte)
    }

    pub fn lire_ligne(&mut self, n: u64, o: &[u8], compte: &str) -> Option<()> {
        let lire = |j: &Value| Some((Ligne::de_json(j)?, j["note"].is_array()));
        let (l, ancienne) = de_octets(o, compte, lire)?;
        if ancienne {
            self.touchees.insert(n);
        }
        self.par_id.insert(l.id, n);
        self.lignes.insert(n, l);
        self.bilan.take();
        Some(())
    }

    pub fn lire_tete(&mut self, o: &[u8], compte: &str) -> Option<()> {
        let epingle = |v: &Value| Some((id(v.get("id")?)?, entier(v.get("fin")?)?));
        let par = |v: &Value| Some(Zeroizing::new(octets(v)?));
        let sortant = |v: &Value| {
            Some(Sortant {
                n: entier(v.get("n")?)?,
                cible: ou_rien(v.get("cible")?, id)?,
                quoi: match v.get("oublier") {
                    Some(l) => Quoi::Oublier {
                        ids: liste(l, id)?,
                        par: ou_rien(v.get("par")?, par)?,
                    },
                    None => Quoi::Ecrire {
                        donnees: par(v.get("donnees")?)?,
                        minuteur: u8::try_from(v.get("minuteur")?.as_u64()?).ok()?,
                        message: v.get("message")?.as_bool()?,
                        retire: match v.get("retire") {
                            Some(r) => Some(id(r)?),
                            None => None,
                        },
                    },
                },
                avant: ou_rien(v.get("avant").unwrap_or(&Value::Null), Avant::de_json)?,
            })
        };
        let confie = |v: &Value| {
            Some(Confie {
                envoi: id(v.get("envoi")?)?,
                cible: id(v.get("cible")?)?,
                avant: Avant::de_json(v.get("avant")?)?,
            })
        };
        let du = |v: &Value| {
            Some(Du {
                cache: v.get("cache")?.as_bool()?,
                limite: ou_rien(v.get("limite")?, entier)?,
            })
        };
        let membre = |v: &Value| {
            let m = Membre {
                depuis: entier(v.get(1)?)?,
                vu: entier(v.get(2)?)?,
                vu_miens: entier(v.get(3)?)?,
                discret: v.get(4)?.as_bool()?,
                moi: v.get(5)?.as_bool()?,
            };
            Some((fixe(v.get(0)?)?, m))
        };
        let membres = |l: &Value| Some(liste(l, membre)?.into_iter().collect());
        let lue = de_octets(o, compte, |j| {
            Some(Fil {
                epinglee: j.get("epinglee")?.as_bool()?,
                activite: entier(j.get("activite")?)?,
                epingle: ou_rien(j.get("epingle")?, epingle)?,
                epingle_note: ou_rien(j.get("epingle_note").unwrap_or(&Value::Null), id)?,
                epingle_autre: ou_rien(j.get("epingle_autre")?, epingle)?,
                epingle_de: ou_rien(j.get("epingle_de").unwrap_or(&Value::Null), fixe)?,
                passes: liste(j.get("passes")?, id)?.into(),
                suspect: j.get("suspect")?.as_bool()?,
                vignette: ou_rien(j.get("vignette").unwrap_or(&Value::Null), octets)?,
                telephone: ou_rien(j.get("telephone").unwrap_or(&Value::Null), fixe)?,
                du: ou_rien(j.get("du")?, du)?,
                sortie: liste(j.get("sortie")?, sortant)?.into(),
                a_finir: liste(j.get("a_finir")?, id)?,
                gestes: j
                    .get("gestes")
                    .map_or(Some(Vec::new()), |l| liste(l, confie))?,
                groupe: ou_rien(j.get("groupe").unwrap_or(&Value::Null), membres)?,
                canal: j.get("canal").is_some(),
                ..Fil::default()
            })
        })?;
        let numero = lue.sortie.back().map_or(0, |s| s.n);
        *self = Fil {
            donne: lue.sortie.front().map_or(0, |s| s.n),
            garde: numero,
            numero,
            lignes: std::mem::take(&mut self.lignes),
            par_id: std::mem::take(&mut self.par_id),
            ..lue
        };
        Some(())
    }
}

fn en_octets(mut v: Value, compte: &str) -> Option<Secret> {
    v["c"] = json!(compte);
    let r = serde_json::to_vec(&v).ok().map(Zeroizing::new);
    effacer_json(&mut v);
    r
}

/// `None` : illisible, ou d'un autre compte.
fn de_octets<T>(o: &[u8], compte: &str, f: impl Fn(&Value) -> Option<T>) -> Option<T> {
    let mut v: Value = serde_json::from_slice(o).ok()?;
    let r = f(&v).filter(|_| v.get("c").and_then(Value::as_str) == Some(compte));
    effacer_json(&mut v);
    r
}
