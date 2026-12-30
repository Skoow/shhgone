//! Coffre de profil du compte (pseudo, photo, langue, thème, verrou d'ouverture ; rien de secret,
//! mais illisible par le serveur), tenu par une machine : les écritures que le site fait dans
//! `web/src/account/session.svelte.ts` (`ecrireProfil`, `ecrireTheme`, `ecrireReglageVerrou`),
//! nommées ici parce qu'une app ne peut pas passer de fonction au moteur. Chacune ne touche qu'à
//! son champ et se rejoue sur le coffre du serveur après un conflit : deux appareils qui changent
//! deux réglages en même temps les gardent tous les deux (voir [`Coffre`]).
//!
//! L'app fait le réseau et le chiffrement, et garde le plus grand numéro de version vu. Le pseudo
//! ne se change pas ici (le serveur le valide d'abord, et l'entrée d'annuaire le porte).

use crate::coffres::{
    self, Action, Coffre, Ecrit, IdIdentite, Langue, Lu, PhotoAjoutee, Theme, Verrou,
};

/// Ce qui change dans le profil.
pub enum Changement {
    /// Photo du compte ([`coffres::PHOTO_MAX`] octets au plus) ; `None` : retirée.
    Photo(Option<Vec<u8>>),
    Langue(Langue),
    /// `None` : suivre le thème de l'appareil.
    Theme(Option<Theme>),
    Verrou(Verrou),
    /// Photo d'une identité ajoutée ([`coffres::PHOTO_AJOUTEE_MAX`] octets au plus) ; `None` :
    /// retirée.
    PhotoAjoutee(IdIdentite, Option<Vec<u8>>),
}

pub enum Evenement {
    /// Lit le coffre du serveur (première lecture, ou relecture) ; fin par [`Action::Fait`].
    Relire { demande: u64 },
    /// Écrit le changement ; fin par [`Action::Fait`].
    Changer { demande: u64, quoi: Changement },
    /// Réponse à [`Action::Lire`].
    Lu { requete: u64, resultat: Lu },
    /// Réponse à [`Action::Sceller`].
    Ecrit { requete: u64, resultat: Ecrit },
    /// Réponse à [`Action::Retenir`].
    Retenu { rangement: u64, ok: bool },
    /// « Se déconnecter ».
    Fermer,
}

pub struct CoffreProfil(Coffre<coffres::Profil>);

impl CoffreProfil {
    /// `coffre` : [`Coffre::ouvrir`] avec le plus grand numéro et la copie gardés sur l'appareil, ou
    /// [`Coffre::creer`] avec le profil d'un compte neuf.
    pub fn ouvrir(coffre: Coffre<coffres::Profil>) -> Self {
        CoffreProfil(coffre)
    }

    /// Profil tel qu'il a été lu ou écrit en dernier ; rien avant la première lecture.
    pub fn valeur(&self) -> Option<&coffres::Profil> {
        self.0.valeur()
    }

    pub fn traiter(&mut self, e: Evenement) -> Vec<Action> {
        use coffres::Evenement as C;
        self.0.traiter(match e {
            Evenement::Relire { demande } => C::Relire { demande },
            Evenement::Changer { demande, quoi } => C::Ecrire {
                demande,
                modification: Box::new(move |p| {
                    match &quoi {
                        Changement::Photo(x) => p.photo = x.clone(),
                        Changement::Langue(x) => p.langue = *x,
                        Changement::Theme(x) => p.theme = *x,
                        Changement::Verrou(x) => p.verrou = Some(*x),
                        Changement::PhotoAjoutee(id, photo) => {
                            p.identites.retain(|x| x.id != *id);
                            let photo = photo.clone().map(|photo| PhotoAjoutee { id: *id, photo });
                            p.identites.extend(photo);
                        }
                    }
                    true
                }),
            },
            Evenement::Lu { requete, resultat } => C::Lu { requete, resultat },
            Evenement::Ecrit { requete, resultat } => C::Ecrit { requete, resultat },
            Evenement::Retenu { rangement, ok } => C::Retenu { rangement, ok },
            Evenement::Fermer => C::Fermer,
        })
    }
}
