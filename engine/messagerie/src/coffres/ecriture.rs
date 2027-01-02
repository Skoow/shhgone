//! Lecture et écriture d'un coffre du compte, en machine pure, mêmes règles que `creerCoffre`
//! (`web/src/account/vaults.ts`) : une opération à la fois ; une écriture part avec le numéro de version connu et le
//! coffre scellé au numéro suivant ; sur un conflit, le coffre du serveur est relu et la modification rejouée dessus, 3
//! essais au plus ; un numéro plus petit que le plus grand vu (serveur restauré, ou rejeu d'un vieux coffre) n'est
//! jamais lu : le contenu de l'appareil est remis au serveur, au-dessus du plus grand numéro vu ; un numéro plus grand
//! est retenu sur l'appareil avant que la valeur serve.
//!
//! L'app fait le réseau, le chiffrement (voir [`super`]) et garde le plus grand numéro vu, avec le
//! coffre scellé à ce numéro.

use super::{Erreur as Forme, Prive, Profil, VERSION_MAX};
use std::collections::VecDeque;
use zeroize::Zeroizing;

/// Envois d'une écriture, au plus.
pub const ESSAIS: u8 = 3;

/// Contenu d'un coffre : [`Prive`] ou [`Profil`].
pub trait Contenu: Clone {
    fn de_json(json: &[u8]) -> Result<Self, Forme>;
    fn en_json(&self) -> Result<Zeroizing<Vec<u8>>, Forme>;
}

impl Contenu for Prive {
    fn de_json(json: &[u8]) -> Result<Self, Forme> {
        Prive::de_json(json)
    }

    fn en_json(&self) -> Result<Zeroizing<Vec<u8>>, Forme> {
        Prive::en_json(self)
    }
}

impl Contenu for Profil {
    fn de_json(json: &[u8]) -> Result<Self, Forme> {
        Profil::de_json(json)
    }

    fn en_json(&self) -> Result<Zeroizing<Vec<u8>>, Forme> {
        Profil::en_json(self)
    }
}

/// Modification du contenu, rejouée sur le coffre du serveur après un conflit : elle ne dépend
/// que de la valeur qu'on lui donne. Faux : elle ne s'applique pas à ce contenu, rien n'est écrit
/// ([`Erreur::Refusee`]).
pub type Modification<T> = Box<dyn Fn(&mut T) -> bool + Send>;

/// Lecture ou écriture ratée chez l'app.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Echec {
    /// Pas de réponse du serveur : à réessayer.
    HorsLigne,
    /// Session expirée (401) : se reconnecter.
    Session,
    Autre,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Erreur {
    /// Numéro de version plus petit que le plus grand vu, et aucune copie d'ici à remettre.
    Recule,
    /// Contenu refusé à la lecture ou à l'écriture, ou coffre qui ne se déchiffre pas.
    Forme(Forme),
    /// Conflit à chaque essai.
    Conflit,
    /// Le serveur a rendu un autre numéro que le suivant.
    ReponseInvalide,
    /// La modification ne s'applique pas au contenu (changé ailleurs).
    Refusee,
    /// Lecture ou écriture ratée chez l'app.
    Echec(Echec),
    /// Le plus grand numéro vu n'a pas pu être retenu sur l'appareil.
    Rangement,
    /// Écriture avant la première lecture.
    NonLu,
    Ferme,
}

/// Réponse à [`Action::Lire`].
pub enum Lu {
    /// Coffre du serveur : `version` annoncée, et son JSON déchiffré avec elle (`None` : il ne se
    /// déchiffre pas, ou n'a pas la forme d'un coffre).
    Coffre {
        version: u64,
        json: Option<Zeroizing<Vec<u8>>>,
    },
    Echec(Echec),
}

/// Réponse à [`Action::Sceller`].
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Ecrit {
    /// Numéro rendu par le serveur.
    Ok(u64),
    /// Refus 409 `conflict`, avec le numéro du serveur s'il le donne.
    Conflit(Option<u64>),
    Echec(Echec),
}

pub enum Evenement<T> {
    /// Applique `modification` au contenu courant et l'écrit ; fin par [`Action::Fait`].
    Ecrire {
        demande: u64,
        modification: Modification<T>,
    },
    /// Relit le coffre du serveur ; fin par [`Action::Fait`].
    Relire {
        demande: u64,
    },
    Lu {
        requete: u64,
        resultat: Lu,
    },
    Ecrit {
        requete: u64,
        resultat: Ecrit,
    },
    Retenu {
        rangement: u64,
        ok: bool,
    },
    /// « Se déconnecter » : tout ce qui attend est refusé, le contenu est lâché.
    Fermer,
}

pub enum Action {
    /// Lire le coffre du serveur et le déchiffrer avec le numéro qu'il annonce.
    Lire { requete: u64 },
    /// Sceller `json` au numéro `version` et l'écrire si le serveur en est à `si_version`.
    Sceller {
        requete: u64,
        si_version: u64,
        version: u64,
        json: Zeroizing<Vec<u8>>,
    },
    /// Garder sur l'appareil, d'un bloc, `version` comme plus grand numéro vu de ce coffre, et le
    /// coffre scellé à ce numéro : celui que l'app vient de lire ou d'écrire, tel quel.
    Retenir { rangement: u64, version: u64 },
    Fait {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
}

enum Tache<T> {
    Ecrire(u64, Modification<T>),
    Relire(u64),
}

enum Pas<T> {
    Lecture(u64),
    Ecriture(u64, T),
    /// Numéro plus grand que le plus grand vu, en cours de rangement ; `ecrit` : après une
    /// écriture acceptée, sinon après une lecture.
    Garde {
        rangement: u64,
        version: u64,
        valeur: T,
        ecrit: bool,
    },
}

struct EnCours<T> {
    tache: Tache<T>,
    essai: u8,
    pas: Pas<T>,
}

pub struct Coffre<T> {
    valeur: Option<T>,
    /// Numéro du coffre au serveur, à la dernière réponse.
    au_serveur: u64,
    vu: u64,
    /// Contenu gardé sur l'appareil au numéro `vu`, jusqu'à la première valeur.
    copie: Option<T>,
    file: VecDeque<Tache<T>>,
    en_cours: Option<EnCours<T>>,
    numero: u64,
    ferme: bool,
}

impl<T: Contenu> Coffre<T> {
    /// Coffre d'un compte qui existe ; `vu` : plus grand numéro retenu sur l'appareil (0 : aucun),
    /// et `copie` : le JSON du coffre gardé avec lui ([`Action::Retenir`]), déchiffré par l'app.
    /// Rien n'est lu avant le premier [`Evenement::Relire`].
    pub fn ouvrir(vu: u64, copie: Option<Zeroizing<Vec<u8>>>) -> Self {
        Coffre {
            valeur: None,
            au_serveur: 0,
            vu,
            copie: copie.and_then(|j| T::de_json(&j).ok()),
            file: VecDeque::new(),
            en_cours: None,
            numero: 0,
            ferme: false,
        }
    }

    /// Coffre d'un compte neuf, jamais écrit (numéro 0).
    pub fn creer(valeur: T) -> Self {
        Coffre {
            valeur: Some(valeur),
            ..Self::ouvrir(0, None)
        }
    }

    pub fn valeur(&self) -> Option<&T> {
        self.valeur.as_ref()
    }

    /// [`Coffre::valeur`], ou ce que l'appareil garde tant que rien n'est lu : à montrer, jamais à modifier.
    pub fn gardee(&self) -> Option<&T> {
        self.valeur.as_ref().or(self.copie.as_ref())
    }

    /// Numéro de [`Coffre::valeur`] ; 0 : rien de lu.
    pub fn version(&self) -> u64 {
        self.valeur.as_ref().map_or(0, |_| self.vu)
    }

    pub fn traiter(&mut self, e: Evenement<T>) -> Vec<Action> {
        let mut out = Vec::new();
        match e {
            Evenement::Ecrire {
                demande,
                modification,
            } => self.ajouter(Tache::Ecrire(demande, modification), &mut out),
            Evenement::Relire { demande } => self.ajouter(Tache::Relire(demande), &mut out),
            Evenement::Lu { requete, resultat } => self.lu(requete, resultat, &mut out),
            Evenement::Ecrit { requete, resultat } => self.ecrit(requete, resultat, &mut out),
            Evenement::Retenu { rangement, ok } => self.retenu(rangement, ok, &mut out),
            Evenement::Fermer => {
                self.ferme = true;
                self.valeur = None;
                self.copie = None;
                let en_cours = self.en_cours.take().map(|x| x.tache);
                for t in en_cours.into_iter().chain(self.file.drain(..)) {
                    out.push(fait(&t, Err(Erreur::Ferme)));
                }
            }
        }
        out
    }

    fn ajouter(&mut self, t: Tache<T>, out: &mut Vec<Action>) {
        if self.ferme {
            return out.push(fait(&t, Err(Erreur::Ferme)));
        }
        self.file.push_back(t);
        self.suivante(out);
    }

    /// L'une après l'autre : une lecture qui croise une écriture d'ici passerait pour un retour en
    /// arrière.
    fn suivante(&mut self, out: &mut Vec<Action>) {
        if self.en_cours.is_some() {
            return;
        }
        let Some(tache) = self.file.pop_front() else {
            return;
        };
        let ecrire = matches!(tache, Tache::Ecrire(..));
        let requete = self.suivant();
        self.en_cours = Some(EnCours {
            tache,
            essai: 0,
            pas: Pas::Lecture(requete),
        });
        if ecrire {
            self.essayer(out);
        } else {
            out.push(Action::Lire { requete });
        }
    }

    fn suivant(&mut self) -> u64 {
        self.numero += 1;
        self.numero
    }

    /// Relecture d'un serveur revenu en arrière : le contenu d'ici, tel quel.
    fn essayer(&mut self, out: &mut Vec<Action>) {
        let Some(x) = &self.en_cours else {
            return;
        };
        let (valeur, sans) = match x.tache {
            Tache::Ecrire(..) => (self.valeur.as_ref(), Erreur::NonLu),
            Tache::Relire(_) => (self.valeur.as_ref().or(self.copie.as_ref()), Erreur::Recule),
        };
        let Some(mut neuve) = valeur.cloned() else {
            return self.finir(Err(sans), out);
        };
        if let Tache::Ecrire(_, modification) = &x.tache
            && !modification(&mut neuve)
        {
            return self.finir(Err(Erreur::Refusee), out);
        }
        let json = match neuve.en_json() {
            Ok(j) if self.vu < VERSION_MAX => j,
            Ok(_) => return self.finir(Err(Erreur::Forme(Forme::NumeroInvalide)), out),
            Err(e) => return self.finir(Err(Erreur::Forme(e)), out),
        };
        let requete = self.suivant();
        out.push(Action::Sceller {
            requete,
            si_version: self.au_serveur,
            version: self.vu + 1,
            json,
        });
        if let Some(x) = &mut self.en_cours {
            x.pas = Pas::Ecriture(requete, neuve);
        }
    }

    fn ecrit(&mut self, requete: u64, r: Ecrit, out: &mut Vec<Action>) {
        let Some(x) = &mut self.en_cours else {
            return;
        };
        if !matches!(x.pas, Pas::Ecriture(n, _) if n == requete) {
            return;
        }
        let lecture = self.suivant();
        let Some(x) = &mut self.en_cours else {
            return;
        };
        let Pas::Ecriture(_, neuve) = std::mem::replace(&mut x.pas, Pas::Lecture(lecture)) else {
            return;
        };
        x.essai += u8::from(matches!(r, Ecrit::Conflit(_)));
        let essais = x.essai;
        match r {
            Ecrit::Ok(v) if v == self.vu + 1 => self.poser(v, neuve, true, out),
            Ecrit::Ok(_) => self.finir(Err(Erreur::ReponseInvalide), out),
            Ecrit::Echec(e) => self.finir(Err(Erreur::Echec(e)), out),
            Ecrit::Conflit(_) if essais >= ESSAIS => self.finir(Err(Erreur::Conflit), out),
            Ecrit::Conflit(Some(v)) if v < self.vu => {
                self.au_serveur = v;
                self.essayer(out);
            }
            Ecrit::Conflit(_) => out.push(Action::Lire { requete: lecture }),
        }
    }

    fn lu(&mut self, requete: u64, r: Lu, out: &mut Vec<Action>) {
        let attendue = |x: &&EnCours<T>| matches!(x.pas, Pas::Lecture(n) if n == requete);
        if self.en_cours.as_ref().filter(attendue).is_none() {
            return;
        }
        let (version, json) = match r {
            Lu::Echec(e) => return self.finir(Err(Erreur::Echec(e)), out),
            Lu::Coffre { version, .. } if version < self.vu => {
                self.au_serveur = version;
                return self.essayer(out);
            }
            Lu::Coffre { version, json } => (version, json),
        };
        // Retenu seulement une fois le coffre déchiffré : un numéro inventé par le serveur (non
        // authentifié) ne bloque jamais l'appareil.
        let valeur = json.ok_or(Forme::Illisible).and_then(|j| T::de_json(&j));
        match valeur {
            Ok(v) => self.poser(version, v, false, out),
            Err(e) => self.finir(Err(Erreur::Forme(e)), out),
        }
    }

    /// Valeur authentifiée au numéro `version` : retenu d'abord s'il dépasse le plus grand vu.
    fn poser(&mut self, version: u64, valeur: T, ecrit: bool, out: &mut Vec<Action>) {
        if version <= self.vu {
            return self.servir(version, valeur, ecrit, out);
        }
        let rangement = self.suivant();
        out.push(Action::Retenir { rangement, version });
        if let Some(x) = &mut self.en_cours {
            x.pas = Pas::Garde {
                rangement,
                version,
                valeur,
                ecrit,
            };
        }
    }

    fn retenu(&mut self, rangement: u64, ok: bool, out: &mut Vec<Action>) {
        let Some(x) = &mut self.en_cours else {
            return;
        };
        if !matches!(x.pas, Pas::Garde { rangement: n, .. } if n == rangement) {
            return;
        }
        let Pas::Garde {
            version,
            valeur,
            ecrit,
            ..
        } = std::mem::replace(&mut x.pas, Pas::Lecture(0))
        else {
            return;
        };
        if !ok {
            return self.finir(Err(Erreur::Rangement), out);
        }
        self.vu = version;
        self.servir(version, valeur, ecrit, out);
    }

    /// La valeur sert : fin d'une écriture acceptée ou d'une relecture ; après un conflit, essai
    /// suivant sur le coffre relu.
    fn servir(&mut self, version: u64, valeur: T, ecrit: bool, out: &mut Vec<Action>) {
        self.valeur = Some(valeur);
        self.copie = None;
        self.au_serveur = version;
        match &self.en_cours {
            Some(x) if !ecrit && matches!(x.tache, Tache::Ecrire(..)) => self.essayer(out),
            _ => self.finir(Ok(()), out),
        }
    }

    fn finir(&mut self, r: Result<(), Erreur>, out: &mut Vec<Action>) {
        if let Some(x) = self.en_cours.take() {
            out.push(fait(&x.tache, r));
        }
        self.suivante(out);
    }
}

fn fait<T>(t: &Tache<T>, resultat: Result<(), Erreur>) -> Action {
    let (Tache::Ecrire(demande, _) | Tache::Relire(demande)) = t;
    Action::Fait {
        demande: *demande,
        resultat,
    }
}
