//! Avant une demande vers un compte qu'une identité hors ligne a en discussion (conception des
//! identités §5.1) : sa boîte est-elle fermée ? Lue par son point de reprise, sur une connexion
//! au nom de cette identité, jamais de celle qui demande.
use super::{Action, Erreur, Evenement, Ik};
use crate::coffres::IdIdentite;
use crate::conversations::{self, Cx};
use crate::garde::Garde;
use crate::protocole::{Code, Id};
use crate::transport::{self, Contexte, Transport};
use shhdrop_salon::cles_boite;
use zeroize::Zeroizing;

const DELAI: u64 = 15_000;

/// Identité hors ligne, et sa discussion : l'autre, et `S_conv`.
pub(super) type Cible = (IdIdentite, Ik, Zeroizing<[u8; 32]>);

pub(super) struct Verification {
    pub id: IdIdentite,
    pub ik: Ik,
    pub s_conv: Zeroizing<[u8; 32]>,
    /// Identité qui demande, et sa demande, reprise ensuite.
    pub pour: Option<IdIdentite>,
    pub demande: Evenement,
    /// Identités hors ligne déjà vérifiées.
    pub faites: Vec<IdIdentite>,
    requete: Id,
    transport: Transport,
    limite: u64,
}

impl Verification {
    pub fn nouvelle(
        cx: &Cx,
        (id, ik, s_conv): Cible,
        (pour, demande): (Option<IdIdentite>, Evenement),
        faites: Vec<IdIdentite>,
        out: &mut Vec<Action>,
    ) -> Result<Self, Erreur> {
        let requete = super::nouvel_id().map_err(Erreur::Moteur)?;
        let mut v = Self {
            id,
            ik,
            s_conv,
            pour,
            demande,
            faites,
            requete,
            transport: Transport::new(),
            limite: cx.t + DELAI,
        };
        let ecriture = *cles_boite(&v.s_conv).ecriture();
        let e = transport::Evenement::LirePoint {
            id: requete,
            ecriture,
            membre: None,
        };
        v.transport(cx, e, out);
        out.push(Action::Reveiller { a: v.limite });
        Ok(v)
    }

    /// Fin : la boîte est fermée, ou non.
    pub fn conversations(
        &mut self,
        cx: &Cx,
        e: conversations::Evenement,
        out: &mut Vec<Action>,
    ) -> Option<Result<bool, Erreur>> {
        use conversations::Evenement as C;
        use transport::Evenement as T;
        match e {
            C::Ouverte { connexion } => self.transport(cx, T::Ouverte { connexion }, out),
            C::Recu { connexion, octets } => self.transport(cx, T::Recu { connexion, octets }, out),
            C::Fermee { .. } => Some(Err(Erreur::Reseau)),
            _ => None,
        }
    }

    pub fn trop_longue(&self, cx: &Cx) -> bool {
        cx.t >= self.limite
    }

    pub fn fermer(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        self.transport(cx, transport::Evenement::Fermer, out);
    }

    fn transport(
        &mut self,
        cx: &Cx,
        e: transport::Evenement,
        out: &mut Vec<Action>,
    ) -> Option<Result<bool, Erreur>> {
        use conversations::Action as C;
        use transport::{Action as T, Erreur as E};
        let garde = Garde::default();
        let contexte = Contexte {
            garde: &garde,
            t: cx.t,
            alea: cx.alea,
        };
        let mut fin = None;
        for a in self.transport.traiter(&contexte, e) {
            out.push(Action::Conversations(match a {
                T::Connecter { connexion } => C::Connecter { connexion },
                T::Fermer { connexion } => C::Fermer { connexion },
                T::Envoyer { connexion, octets } => C::Envoyer { connexion, octets },
                T::Reponse { id, resultat } if id == self.requete => {
                    fin = Some(match resultat {
                        Err(E::Refus(Code::Fermee)) => Ok(true),
                        // Boîte disparue ou sans point : personne ne l'a fermée.
                        Ok(_) | Err(E::Refus(Code::BoiteInconnue | Code::NoPoint)) => Ok(false),
                        Err(_) => Err(Erreur::Reseau),
                    });
                    continue;
                }
                _ => continue,
            }));
        }
        fin
    }
}
