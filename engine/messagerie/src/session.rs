//! Vie de la session de ce téléphone (conception du compte par passkey §3.7, §3.8) : ce que le serveur
//! ordonne, la demande faite depuis le site, et ses 24 h sans réseau. Le serveur décide ; ici, on obéit.
use crate::annuaire::Reponse;
use crate::compte::{Demande, Geste, lire_etat};
use crate::suppression::annoncee;
use serde_json::Value;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Ordre {
    /// Une demande que la personne n'a pas encore vue : visage, empreinte ou code pour rouvrir l'app.
    Verrouiller,
    /// Session finie : rien ne s'efface. Garder son jeton jusqu'à la session suivante, l'ordre peut
    /// encore venir.
    Reconnecter,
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

/// La demande en cours, gardée chiffrée sur l'appareil.
#[derive(Default)]
pub struct Veille {
    demande: Option<Demande>,
}

impl Veille {
    /// Illisible : aucune demande, la suivante la redonne.
    pub fn lire(octets: &[u8]) -> Self {
        let v = serde_json::from_slice(octets).ok();
        let demande = v.and_then(|v| Demande::lire(&v).ok());
        Self { demande }
    }

    pub fn en_octets(&self) -> Vec<u8> {
        let v = self.demande.as_ref().map_or(Value::Null, Demande::json);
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
    /// ou au moins ([`crate::app::App::heure`], [`crate::hors_ligne::reprendre`]).
    pub fn etat(&mut self, r: Option<&Reponse>, heure: Option<u64>) -> Option<Ordre> {
        let Some(r) = r else {
            let echue = self.fin().zip(heure).is_some_and(|(fin, h)| h >= fin);
            return echue.then_some(Ordre::Effacer);
        };
        if let Some(ordre) = refusee(r.statut, r.corps) {
            return Some(ordre);
        }
        let demande = lire_etat(r).ok()?.demande;
        let neuve = demande != self.demande && demande.as_ref().is_some_and(|d| !d.accord);
        self.demande = demande;
        neuve.then_some(Ordre::Verrouiller)
    }
}
