//! Vie de la session de ce téléphone (conception du compte par passkey §3.7, §3.8) : ce que le serveur
//! ordonne, la demande faite depuis le site, et 24 h sans réseau. Le serveur décide ; ici, on obéit.
use crate::annuaire::Reponse;
use crate::compte::{Demande, Etat, Geste, lire_etat};
use crate::garde::JOUR;
use crate::suppression::annoncee;
use serde_json::{Value, json};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Ordre {
    /// Une demande que la personne n'a pas encore vue : visage, empreinte ou code pour rouvrir l'app.
    Verrouiller,
    /// Session finie : rien ne s'efface. Garder son jeton jusqu'à la session suivante, l'ordre peut
    /// encore venir.
    Reconnecter,
    /// 24 h sans réseau (D42-251) : fermer le compte, oublier la clé du contenu. Rien ne s'efface ; le
    /// serveur joint, la passkey la rouvre.
    Fermer,
    /// Téléphone déconnecté ou remplacé : tout effacer ici, rien chez les autres.
    Effacer,
    /// Compte supprimé : [`crate::suppression`].
    Supprimer,
}

/// Réponse à une requête de session ; `None` : la session n'est pas refusée.
pub fn refusee(statut: u16, corps: &[u8]) -> Option<Ordre> {
    if statut != 401 {
        return None;
    }
    let v = serde_json::from_slice::<Value>(corps).unwrap_or_default();
    Some(if v["error"] == "effacer" {
        Ordre::Effacer
    } else if annoncee(statut, corps) {
        Ordre::Supprimer
    } else {
        Ordre::Reconnecter
    })
}

/// Durée sans joindre le serveur après laquelle le compte se ferme.
const SANS_RESEAU: u64 = JOUR;

/// La demande en cours et la dernière réponse du serveur, gardées chiffrées sur l'appareil.
#[derive(Default)]
pub struct Veille {
    demande: Option<Demande>,
    /// Heure du serveur (ms) de sa dernière réponse lue.
    joint: Option<u64>,
    /// [`crate::compte::Etat::cree`].
    pub cree: Option<String>,
}

impl Veille {
    /// Illisible : rien, la prochaine réponse du serveur le redonne.
    pub fn lire(octets: &[u8]) -> Self {
        let v = serde_json::from_slice::<Value>(octets).unwrap_or_default();
        Self {
            demande: Demande::lire(&v["demande"]).ok(),
            joint: v["joint"].as_u64(),
            cree: v["cree"].as_str().map(str::to_owned),
        }
    }

    pub fn en_octets(&self) -> Vec<u8> {
        let demande = self.demande.as_ref().map(Demande::json);
        let v = json!({ "demande": demande, "joint": self.joint, "cree": self.cree });
        v.to_string().into_bytes()
    }

    pub fn demande(&self) -> Option<&Demande> {
        self.demande.as_ref()
    }

    /// Heure du serveur (ms) où ce téléphone, resté sans réseau, s'efface de lui-même. Supprimer le
    /// compte n'en est pas : seul le serveur le dit, pour effacer aussi chez les autres.
    pub fn fin(&self) -> Option<u64> {
        let d = self.demande.as_ref()?;
        let part = matches!(d.geste, Geste::Telephone | Geste::TelephonePasskey);
        part.then_some(d.fin * 1000)
    }

    /// Réponse à [`crate::compte::etat`] ; `None` : pas de réseau. `heure` : celle du serveur, exacte
    /// ou au moins ([`crate::app::App::heure`], [`crate::hors_ligne::reprendre`]). Sans réseau, le
    /// doute ferme et n'efface pas.
    pub fn etat(&mut self, r: Option<&Reponse>, heure: Option<u64>) -> Option<Ordre> {
        let Some(r) = r else {
            let avant = |fin: u64| heure.is_some_and(|h| h < fin);
            if heure.is_some() && self.fin().is_some_and(|fin| !avant(fin)) {
                return Some(Ordre::Effacer);
            }
            let ouvert = self.joint.is_some_and(|j| avant(j + SANS_RESEAU));
            return (!ouvert).then_some(Ordre::Fermer);
        };
        if let Some(ordre) = refusee(r.statut, r.corps) {
            return Some(ordre);
        }
        let Etat { demande, cree, .. } = lire_etat(r).ok()?;
        self.cree = cree;
        self.joint = heure.or(self.joint);
        let neuve = demande != self.demande && demande.as_ref().is_some_and(|d| !d.accord);
        self.demande = demande;
        neuve.then_some(Ordre::Verrouiller)
    }
}
