//! Coffre de profil du compte (pseudo, photo, langue, thème, verrou d'ouverture ; rien de secret, mais illisible par le
//! serveur), tenu par une machine. Chaque écriture a un nom ([`Changement`]) : une app ne peut pas passer de fonction
//! au moteur. Chacune ne touche qu'à son champ et se rejoue sur le coffre du serveur après un conflit : deux appareils
//! qui changent deux réglages en même temps les gardent tous les deux (voir [`Coffre`]).
//!
//! L'app fait le réseau et le chiffrement, et garde le plus grand numéro de version vu. Le pseudo
//! ne se change pas ici (le serveur le valide d'abord, et l'entrée d'annuaire le porte).

use crate::coffres::{
    self, Action, Coffre, Ecrit, IdIdentite, Langue, Lu, PhotoAjoutee, Telephone, Theme, Verrou,
};
use shhdrop_salon::traces::photo_sobre;

/// Une photo et sa vignette ([`Profil::vignette`](coffres::Profil::vignette)), réduites par l'app :
/// JPEG ou WebP de 128 points de côté, qualité 90, moindre seulement au-delà de
/// [`shhdrop_salon::VIGNETTE_MAX`] octets.
#[derive(Clone)]
pub struct Photo {
    pub photo: Vec<u8>,
    pub vignette: Vec<u8>,
}

/// Ce qui change dans le profil.
pub enum Changement {
    /// Photo du compte ([`coffres::PHOTO_MAX`] octets au plus) ; `None` : retirée.
    Photo(Option<Photo>),
    Langue(Langue),
    /// `None` : suivre le thème de l'appareil.
    Theme(Option<Theme>),
    Verrou(Verrou),
    /// Photo d'une identité ajoutée ([`coffres::PHOTO_AJOUTEE_MAX`] octets au plus) ; `None` :
    /// retirée.
    PhotoAjoutee(IdIdentite, Option<Photo>),
    /// Clé de récupération prouvée ce mois-ci ([`coffres::mois_de`]) : à l'inscription, vérifiée,
    /// renouvelée, ou compte ouvert par elle.
    CleVerifiee(String),
    /// Ce téléphone, `vu` à cette minute. Refusé si le coffre le dit déjà depuis moins de
    /// [`VU_MINUTES`]. Aucune clé vérifiée connue : les six mois partent d'ici.
    Telephone(Telephone),
}

/// Écart entre deux écritures de la dernière ouverture.
const VU_MINUTES: u64 = 15;

fn declarer(p: &mut coffres::Profil, neuf: &Telephone) -> bool {
    let ecart = |t: &Telephone| Some(t.vu?.abs_diff(neuf.vu?));
    let recent = |t: &Telephone| {
        let meme = Telephone {
            vu: neuf.vu,
            ..t.clone()
        };
        meme == *neuf && ecart(t).is_some_and(|m| m < VU_MINUTES)
    };
    if p.cle_verifiee.is_some() && p.telephone.as_ref().is_some_and(recent) {
        return false;
    }
    if p.cle_verifiee.is_none() {
        p.cle_verifiee = neuf.vu.map(|m| coffres::mois_de(m * 60_000));
    }
    p.telephone = Some(neuf.clone());
    true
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
        if let Evenement::Changer {
            demande,
            quoi: Changement::Photo(Some(x)) | Changement::PhotoAjoutee(_, Some(x)),
        } = &e
            && !(photo_sobre(&x.photo) && photo_sobre(&x.vignette))
        {
            return vec![Action::Fait {
                demande: *demande,
                resultat: Err(coffres::ErreurEcriture::Forme(coffres::Erreur::Traces)),
            }];
        }
        self.0.traiter(match e {
            Evenement::Relire { demande } => C::Relire { demande },
            Evenement::Changer { demande, quoi } => C::Ecrire {
                demande,
                modification: Box::new(move |p| {
                    match &quoi {
                        Changement::Photo(x) => {
                            (p.photo, p.vignette) = x.clone().map(|x| (x.photo, x.vignette)).unzip()
                        }
                        Changement::Langue(x) => p.langue = *x,
                        Changement::Theme(x) => p.theme = *x,
                        Changement::Verrou(x) => p.verrou = Some(*x),
                        Changement::PhotoAjoutee(id, photo) => {
                            p.identites.retain(|x| x.id != *id);
                            let photo = photo.clone().map(|x| PhotoAjoutee {
                                id: *id,
                                photo: x.photo,
                                vignette: Some(x.vignette),
                            });
                            p.identites.extend(photo);
                        }
                        Changement::CleVerifiee(mois) => p.cle_verifiee = Some(mois.clone()),
                        Changement::Telephone(neuf) => return declarer(p, neuf),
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
