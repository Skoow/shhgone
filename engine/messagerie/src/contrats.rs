//! Garde-fous (conception `docs/conception/specs/2026-12-30-garde-fous.md`) : ce qui doit être vrai
//! après chaque action importante, écrit une seule fois. Les essais le vérifient à chaque pas
//! ([`crate::app::App::contrats`]), l'app chez la personne : les appels à chaque événement, les
//! messages au retour au premier plan. Ce qui se compare entre deux téléphones (renvoyé une fois,
//! dans l'ordre, reçu ou perte dite, supprimé des deux côtés) est dans `tests/croises.rs`.
//!
//! Le veilleur prend toujours le côté sûr : il coupe, fait taire, raccroche ; il n'ouvre rien.
use crate::appels::{Appels, ENTREE_MS, Etat, Qui, SEUL_MS, SONNERIE_MS, Son};
use crate::conversations::{Conversations, Cx, Remise};
use crate::discussions::{Discussions, Etat as Suite};
use serde_json::{Value, json};
use std::collections::BTreeMap;

/// Écart du téléphone toléré avant de couper de force, puis avant de raccrocher ; retard d'un réveil.
const DELAI_MS: u64 = 1_000;
/// Écarts gardés sur l'appareil.
pub const ECARTS_MAX: usize = 50;
/// Le même contrat n'est pas noté deux fois de suite en moins de ce temps.
const REPETE_MS: u64 = 60_000;

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Contrat {
    /// Hors d'un appel : micro et caméra éteints.
    Raccrocher,
    /// Micro coupé par la personne : plus aucun son ne part.
    CouperMicro,
    /// Caméra éteinte par la personne.
    CouperCamera,
    /// Ça sonne chez l'autre 30 s au plus ; un seul appel à la fois.
    Appeler,
    /// La sonnerie : 30 s au plus, et seulement si on nous appelle.
    Sonner,
    /// Micro permis dès qu'on est dans l'appel ; une minute au plus pour y entrer.
    Decrocher,
    /// Seul dans l'appel une minute au plus.
    AutreParti,
    /// « En attente » : il partira ; « déposé » : il n'attend plus ici.
    Envoyer,
    /// Rien d'échu à l'écran.
    Minuteur,
    /// Un message parti ne revient pas.
    Supprimer,
    /// Plus de conversation ni d'appel.
    Bloquer,
    /// La machine ne garde rien.
    Deconnecter,
}

impl Contrat {
    const TOUS: [(Contrat, &str); 12] = [
        (Contrat::Raccrocher, "raccrocher"),
        (Contrat::CouperMicro, "couper_micro"),
        (Contrat::CouperCamera, "couper_camera"),
        (Contrat::Appeler, "appeler"),
        (Contrat::Sonner, "sonner"),
        (Contrat::Decrocher, "decrocher"),
        (Contrat::AutreParti, "autre_parti"),
        (Contrat::Envoyer, "envoyer"),
        (Contrat::Minuteur, "minuteur"),
        (Contrat::Supprimer, "supprimer"),
        (Contrat::Bloquer, "bloquer"),
        (Contrat::Deconnecter, "deconnecter"),
    ];

    /// Nom gardé avec l'écart, et joint par la personne à un message d'aide.
    pub fn nom(self) -> &'static str {
        let l = Self::TOUS.iter().find(|(c, _)| *c == self);
        l.map_or("", |(_, nom)| nom)
    }

    fn depuis_nom(nom: &str) -> Option<Self> {
        let l = Self::TOUS.iter().find(|(_, n)| *n == nom);
        l.map(|(c, _)| *c)
    }
}

// ------------------------------------------------------------ le téléphone

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug, Default)]
pub enum Micro {
    #[default]
    Ferme,
    /// Pris par l'app, mais aucun son ne part.
    Muet,
    Ouvert,
}

/// Ce que le téléphone fait vraiment, lu auprès du système ; ou ce qu'il peut faire au plus
/// ([`crate::appels::Appels::permis`]).
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Constat {
    pub micro: Micro,
    pub camera: bool,
    /// Son d'appel joué.
    pub son: Option<Son>,
}

/// À couper tout de suite ; déjà fait : rien à faire.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Coupe {
    pub micro: bool,
    pub camera: bool,
    pub son: bool,
    /// L'ordre simple n'a pas suffi en une seconde : rendre le micro, la caméra et le son au
    /// système, quoi que l'app croie en faire.
    pub force: bool,
}

/// Contrat rompu par ce que fait le téléphone, et ce qu'il doit couper. Un son bref (`Fin`,
/// `Occupe`) finit seul.
pub fn telephone(fait: &Constat, permis: &Constat) -> Option<(Contrat, Coupe)> {
    let boucle = matches!(fait.son, Some(Son::Retour | Son::Sonnerie));
    let coupe = Coupe {
        micro: fait.micro > permis.micro,
        camera: fait.camera && !permis.camera,
        son: boucle && fait.son != permis.son,
        force: false,
    };
    let contrat = match permis.micro {
        Micro::Ferme if coupe.micro || coupe.camera => Contrat::Raccrocher,
        _ if coupe.micro => Contrat::CouperMicro,
        _ if coupe.camera => Contrat::CouperCamera,
        _ if coupe.son => Contrat::Sonner,
        _ => return None,
    };
    Some((contrat, coupe))
}

// ------------------------------------------------------------ la machine

/// Contrats rompus par l'état des appels à l'heure `t` (horloge monotone).
pub fn appels(m: &Appels, t: u64) -> Vec<Contrat> {
    let vues: Vec<_> = m.avec().filter_map(|q| m.de(q, t)).collect();
    let permis = m.permis();
    let ferme = permis.micro == Micro::Ferme;
    let dedans = vues
        .iter()
        .filter(|v| matches!(v.etat, Etat::Dans | Etat::Entree));
    let dedans = dedans.count();
    let dans = vues.iter().any(|v| v.etat == Etat::Dans);
    let sonne = vues.iter().any(|v| v.sonnerie.is_some());
    let appelle = vues.iter().any(|v| v.appele);
    let son = |s| permis.son == Some(s);
    let rompus = [
        (Contrat::Raccrocher, !ferme && dedans == 0),
        (Contrat::Decrocher, ferme && dans),
        (Contrat::Sonner, son(Son::Sonnerie) != sonne),
        (
            Contrat::Appeler,
            son(Son::Retour) != (appelle && !sonne) || dedans > 1,
        ),
    ];
    rompus.into_iter().filter(|x| x.1).map(|x| x.0).collect()
}

/// Contrats rompus par les messages d'une identité.
pub(crate) fn messages(d: &Discussions, c: &Conversations, cx: &Cx) -> Vec<Contrat> {
    let mut l = Vec::new();
    for ik in d.avec() {
        if d.revenu(ik) {
            l.push(Contrat::Supprimer);
        }
        for x in d.fil(ik) {
            if x.finie(
                cx.t.saturating_sub(DELAI_MS),
                cx.maintenant.saturating_sub(DELAI_MS),
            ) {
                l.push(Contrat::Minuteur);
            }
            let vrai = match x.etat {
                Suite::Attente => d.partira(ik, &x.id),
                Suite::Confie(envoi) => {
                    c.remise(&envoi, cx.maintenant) != Remise::Depose || !c.attend(ik, &x.id)
                }
                _ => true,
            };
            if !vrai {
                l.push(Contrat::Envoyer);
            }
        }
    }
    l
}

// ------------------------------------------------------------ le veilleur

/// Contrat dont le téléphone s'écarte, depuis quand, et depuis quand il lui est dit de couper de
/// force.
#[derive(Default)]
pub(crate) struct Veilleur {
    ecart: Option<(Contrat, u64, Option<u64>)>,
    /// Ce qui dure dans un appel, et depuis quand.
    pub durees: BTreeMap<(Contrat, Qui), u64>,
}

pub(crate) struct Reaction {
    pub coupe: Coupe,
    /// Le contrat n'est plus tenu : à noter.
    pub contrat: Option<Contrat>,
    /// Micro coupé par la personne, toujours ouvert malgré tout.
    pub raccroche: bool,
}

impl Veilleur {
    pub fn constater(&mut self, t: u64, fait: &Constat, permis: &Constat) -> Option<Reaction> {
        let Some((contrat, coupe)) = telephone(fait, permis) else {
            self.ecart = None;
            return None;
        };
        self.ecart.take_if(|e| e.0 != contrat);
        let (_, depuis, force) = self.ecart.get_or_insert((contrat, t, None));
        if t - *depuis >= DELAI_MS {
            force.get_or_insert(t);
        }
        let tenace = force.is_some_and(|f| t - f >= DELAI_MS);
        Some(Reaction {
            coupe: Coupe {
                force: force.is_some(),
                ..coupe
            },
            contrat: force.map(|_| contrat),
            raccroche: tenace && contrat == Contrat::CouperMicro,
        })
    }

    /// Ce qui dure trop dans un appel (réveil jamais venu, ou bug) : à arrêter.
    pub fn durer(&mut self, m: &Appels, t: u64) -> Option<(Contrat, Qui)> {
        let mut avant = std::mem::take(&mut self.durees);
        let mut trop = None;
        for qui in m.avec() {
            let Some(v) = m.de(qui, t) else {
                continue;
            };
            let seul = v.etat == Etat::Dans && v.autre.is_none();
            for (contrat, oui, max) in [
                (Contrat::Sonner, v.sonnerie.is_some(), SONNERIE_MS),
                (Contrat::Appeler, v.appele, SONNERIE_MS),
                (Contrat::Decrocher, v.etat == Etat::Entree, ENTREE_MS),
                (Contrat::AutreParti, seul, SEUL_MS),
            ] {
                if !oui {
                    continue;
                }
                let cle = (contrat, *qui);
                let depuis = avant.remove(&cle).unwrap_or(t);
                self.durees.insert(cle, depuis);
                if t - depuis > max + DELAI_MS {
                    trop = Some(cle);
                }
            }
        }
        trop
    }
}

// ------------------------------------------------------------ les écarts

/// Écarts constatés : un nom de contrat et l'heure (ms, horloge de l'appareil), rien d'autre.
#[derive(Default)]
pub(crate) struct Ecarts(Vec<(Contrat, u64)>);

impl Ecarts {
    /// Liste gardée ; illisible : vide. Un contrat d'une version future est oublié.
    pub fn lire(o: &[u8]) -> Self {
        let l: Vec<Value> = serde_json::from_slice(o).unwrap_or_default();
        let un = |v: &Value| Some((Contrat::depuis_nom(v[0].as_str()?)?, v[1].as_u64()?));
        Self(l.iter().filter_map(un).collect())
    }

    /// Liste à garder, si elle change.
    pub fn noter(&mut self, contrat: Contrat, heure: u64) -> Option<Vec<u8>> {
        let repete = |x: &(Contrat, u64)| x.0 == contrat && heure.saturating_sub(x.1) < REPETE_MS;
        if self.0.last().is_some_and(repete) {
            return None;
        }
        self.0.push((contrat, heure));
        let trop = self.0.len().saturating_sub(ECARTS_MAX);
        self.0.drain(..trop);
        let l: Vec<Value> = self.0.iter().map(|(c, t)| json!([c.nom(), t])).collect();
        serde_json::to_vec(&l).ok()
    }

    pub fn liste(&self) -> &[(Contrat, u64)] {
        &self.0
    }

    pub fn vider(&mut self) {
        self.0.clear();
    }
}
