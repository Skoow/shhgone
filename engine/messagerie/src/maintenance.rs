//! Serveur fermé par l'exploitant (D42-267) : toutes ses routes répondent 503 `closed`, sauf
//! `GET /api/status`, qui dit pourquoi et jusqu'à quand. Rien n'est à faire pour les messages en
//! attente : chaque machine les garde et les redépose comme après une coupure.
use crate::annuaire::{Methode, Reponse, Requete, requete};
use serde_json::Value;
use shhdrop_salon::nettoyer_texte;

/// Entre deux lectures sans refus `closed` : un réseau instable ne se lit pas à chaque coupure.
const ECART_MS: u64 = 30_000;
/// Après un refus `closed`, sauf si l'état vient d'être lu.
const ECART_REFUS_MS: u64 = 5_000;
/// Fermé, l'état est relu après 20 à 40 s tirées au hasard : à la réouverture, les téléphones ne
/// reviennent pas tous ensemble.
const RELIRE_MS: u64 = 20_000;
/// Caractères du message, comme le serveur.
const TEXTE_MAX: usize = 120;

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Fermeture {
    /// Tel que l'exploitant l'a écrit ; vide : au choix de l'app.
    pub texte: String,
    /// Heure de retour annoncée (ms UTC), peut-être passée ; rien ne rouvre tout seul.
    pub retour: Option<u64>,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Action {
    /// Envoyer [`lire`], puis répondre par [`Maintenance::etat`], même sans réponse du serveur.
    Lire,
    /// À montrer ; aussi quand le message ou l'heure changent.
    Fermee(Fermeture),
    /// De nouveau ouvert : donner [`crate::app::Evenement::ReseauRevenu`] au moteur.
    Rouverte,
}

/// `GET /api/status`, sans session.
pub fn lire() -> Requete {
    requete(Methode::Get, "status".into(), false, None)
}

#[derive(Default)]
pub struct Maintenance {
    fermee: Option<Fermeture>,
    en_cours: bool,
    /// Dernière réponse, et prochaine lecture (horloge monotone).
    lue: Option<u64>,
    prochaine: Option<u64>,
}

impl Maintenance {
    pub fn fermee(&self) -> Option<&Fermeture> {
        self.fermee.as_ref()
    }

    /// Heure où appeler [`Maintenance::heure`].
    pub fn reveil(&self) -> Option<u64> {
        self.prochaine
    }

    /// Chaque réponse du serveur, quelle que soit la requête : seul un refus `closed` compte.
    pub fn recue(&mut self, t: u64, r: &Reponse) -> Option<Action> {
        let code = || Some(serde_json::from_slice::<Value>(r.corps).ok()?["error"] == "closed");
        (r.statut == 503 && code()?)
            .then(|| self.demander(t, ECART_REFUS_MS))
            .flatten()
    }

    /// Connexion des boîtes refusée ou coupée, sans raison connue.
    pub fn coupee(&mut self, t: u64) -> Option<Action> {
        self.demander(t, ECART_MS)
    }

    fn demander(&mut self, t: u64, ecart: u64) -> Option<Action> {
        if self.en_cours || self.fermee.is_some() {
            return None;
        }
        let a = self.lue.map_or(t, |l| l + ecart);
        self.prochaine = Some(self.prochaine.map_or(a, |p| p.min(a)));
        self.heure(t)
    }

    pub fn heure(&mut self, t: u64) -> Option<Action> {
        self.prochaine.take_if(|a| *a <= t)?;
        self.en_cours = true;
        Some(Action::Lire)
    }

    /// Réponse à [`Action::Lire`] ; `None` : pas de réponse. `alea` : tirage neuf.
    pub fn etat(&mut self, t: u64, alea: u16, r: Option<&Reponse>) -> Option<Action> {
        (self.en_cours, self.lue) = (false, Some(t));
        let lu = r.and_then(lu);
        if let Some(None) = lu {
            return self.fermee.take().map(|_| Action::Rouverte);
        }
        let neuve = lu.flatten().filter(|f| self.fermee.as_ref() != Some(f));
        if neuve.is_some() {
            self.fermee.clone_from(&neuve);
        }
        if self.fermee.is_some() {
            self.prochaine = Some(t + RELIRE_MS + ((u64::from(alea) * RELIRE_MS) >> 16));
        }
        neuve.map(Action::Fermee)
    }
}

/// `None` : pas une réponse du service, rien n'est su ; `Some(None)` : ouvert.
fn lu(r: &Reponse) -> Option<Option<Fermeture>> {
    let v: Value = serde_json::from_slice(r.corps).ok()?;
    if !v["services"].is_object() {
        return None;
    }
    let f = &v["ferme"];
    if f.is_null() {
        return Some(None);
    }
    let texte = nettoyer_texte(f["texte"].as_str().unwrap_or_default()).unwrap_or_default();
    let retour = f["retour"].as_u64().filter(|s| *s > 0);
    Some(Some(Fermeture {
        texte: texte.chars().take(TEXTE_MAX).collect(),
        retour: retour.map(|s| s.saturating_mul(1000)),
    }))
}
