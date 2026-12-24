//! Ce que le transport relit de l'état gardé sur l'appareil : par boîte, le jeton d'écriture et la
//! boîte d'envoi. Le transport ne l'écrit jamais : il demande un retrait par une étape
//! ([`crate::Etape::Retirer`]) et relit l'état à l'appel suivant (« gardé avant envoyé »).
//!
//! Première tranche : seulement les champs que le transport lit. Le reste de
//! `web/src/messagerie/etat.ts` (échéance, époque, clair, récents, retenus…) viendra ici.
use crate::protocole::{Id, IdBoite, Jeton};
use std::collections::BTreeMap;

/// Sans accusé depuis ce délai, un envoi est « pas encore remis ».
const REMIS_MS: u64 = 10_000;

#[derive(Clone, PartialEq, Eq)]
pub struct Envoi {
    pub id: Id,
    /// Trames `SHC4` scellées, 1 à 16.
    pub trames: Vec<Vec<u8>>,
    /// Mise en boîte d'envoi (ms, horloge de l'appareil).
    pub depuis: u64,
}

#[derive(Clone, PartialEq, Eq)]
pub struct Conv {
    pub ecriture: Jeton,
    /// Dans l'ordre de dépôt.
    pub envois: Vec<Envoi>,
}

#[derive(Clone, Default, PartialEq, Eq)]
pub struct Garde {
    pub convs: BTreeMap<IdBoite, Conv>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum EtatEnvoi {
    Envoi,
    Depose,
    PasEncoreRemis,
}

impl Garde {
    pub(crate) fn envoi(&self, boite: &IdBoite, id: &Id) -> Option<&Envoi> {
        self.convs.get(boite)?.envois.iter().find(|e| e.id == *id)
    }

    /// `maintenant` : horloge de l'appareil (ms), celle de `depuis`.
    pub fn etat_envoi(&self, id: &Id, maintenant: u64) -> EtatEnvoi {
        match self
            .convs
            .values()
            .find_map(|c| c.envois.iter().find(|e| e.id == *id))
        {
            None => EtatEnvoi::Depose,
            Some(e) if maintenant >= e.depuis.saturating_add(REMIS_MS) => EtatEnvoi::PasEncoreRemis,
            Some(_) => EtatEnvoi::Envoi,
        }
    }
}
