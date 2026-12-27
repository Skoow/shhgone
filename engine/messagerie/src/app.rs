//! Machine de tête : le compte ouvert sur un appareil. Elle réunit le coffre de profil
//! ([`CoffreProfil`]), les contacts ([`Contacts`], qui tiennent le coffre privé et les
//! conversations), les appels ([`Appels`]) et le contenu des discussions ([`Discussions`])
//! derrière un seul `traiter` et un seul réveil. C'est elle que les apps appellent.
//!
//! - **Ouverture** ([`Evenement::Ouvrir`]), dans l'ordre : coffre de profil lu (le pseudo du
//!   compte vient de lui), coffre privé lu, inscription à l'annuaire au niveau gardé au coffre
//!   (« trouvable » pour un compte qui n'en a pas encore), conversations, appels et discussions
//!   ouverts.
//!   Une étape ratée arrête l'ouverture ([`Action::Ouverte`]) ; la refaire reprend.
//! - **Réveil** : [`Action::Reveiller`] porte la plus proche échéance des organes ; à
//!   [`Evenement::Heure`], chacun la reçoit ; une heure donnée trop tôt ne fait rien.
//! - **Appels** : les messages d'appel passent par les conversations, sans l'app ; un message
//!   d'appel ne vient jamais de l'app. Un contact bloqué, ou dont la conversation n'existe plus
//!   (bloqué par lui, boîte disparue, contact retiré ailleurs), n'a plus d'appel : celui en cours
//!   s'arrête, rien n'en reste.
//! - **Discussions** : les messages vont des conversations aux discussions et retour sans l'app,
//!   qui ne voit que des lignes et des gestes. Une discussion dont la conversation n'existe plus
//!   est effacée (D42-143, D42-150) ; perdue (panne), elle reste lisible.
//! - **« Se déconnecter »** ([`Evenement::Fermer`]) : appels raccrochés, conversations fermées,
//!   coffres lâchés ; la machine ne garde plus rien et ne traite plus rien.
//!
//! Les demandes de l'app sont numérotées sous 2^62 : au-dessus, les numéros sont ceux de la
//! machine.
use crate::annuaire::Niveau;
use crate::appels::{self, Appels, Vue};
use crate::coffres::{self, Coffre, ErreurEcriture, Prive, Profil};
use crate::contacts::{self, Contacts};
use crate::conversations::{self, Cx, Enregistrement};
use crate::discussions::{self, Discussions};
use crate::garde::Secret;
use crate::profil::{self, CoffreProfil};
use crate::regles::Ik;
use std::collections::BTreeSet;

/// Numéros de la machine : messages d'appel et identifiants du relais demandés aux
/// conversations.
const TETE: u64 = 1 << 62;
/// Étapes de l'ouverture.
const OUVERTURE: u64 = TETE | 1 << 61;
/// Envois des discussions demandés aux conversations.
const FIL: u64 = TETE | 1 << 60;

pub struct Ouverture {
    /// Coffre de profil : [`Coffre::ouvrir`] avec le plus grand numéro retenu sur l'appareil, ou
    /// [`Coffre::creer`] avec le profil d'un compte neuf.
    pub profil: Coffre<Profil>,
    /// Coffre privé, de même.
    pub prive: Coffre<Prive>,
    /// Enregistrement de l'appareil déchiffré par l'app ; absent ou illisible : vide.
    pub appareil: Option<Secret>,
    /// Empreinte du compte (enregistrements des conversations).
    pub compte: String,
    pub enregistrements: Vec<Enregistrement>,
    /// Enregistrements des discussions, déchiffrés par l'app.
    pub discussions: Vec<discussions::Enregistrement>,
    /// Hôte du site : seul émetteur de jetons accepté.
    pub hote: String,
    /// Réserve de jetons gardée, déchiffrée par l'app ; absente ou illisible : vide.
    pub jetons: Option<Secret>,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Erreur {
    /// Coffre de profil illisible (hors ligne, session expirée, numéro en retour arrière…).
    Profil(ErreurEcriture),
    /// Coffre privé ou inscription.
    Contacts(contacts::Erreur),
    /// Ouverture déjà en cours, ou déjà faite.
    EnCours,
    Ferme,
}

pub enum Evenement {
    /// Ouvre le compte ; fin par [`Action::Ouverte`].
    Ouvrir {
        demande: u64,
    },
    /// Refusés (rien ne se passe) : `Heure`, `Fermer`, les identités ajoutées (`CreerIdentite`,
    /// `OuvrirIdentite`, `HorsLigne`, `De` : pas encore reliées aux discussions ni aux appels), et pour les conversations `Heure`,
    /// `ReseauRevenu`, `ArrierePlan`, `PremierPlan`, `Fermer`, `SignalerAppel`, `Relais`,
    /// `Ecrire`, `Oublier`, `Remis`, que la machine donne elle-même.
    Contacts(contacts::Evenement),
    /// Refusé : `Fermer`.
    Profil(profil::Evenement),
    /// Gestes (`Appeler`, `Decrocher`, `Refuser`, `Raccrocher`, `Micro`, `Camera`) et ce que
    /// l'app rend du micro et de WebRTC (`Media`, `Decrit`, `Candidat`, `Lien`) ; les autres
    /// sont refusés.
    Appels(appels::Evenement),
    /// Refusés : `Recu`, `Donne`, `Heure`, `ArrierePlan`, `Oublier`.
    Discussions(discussions::Evenement),
    /// L'heure d'un [`Action::Reveiller`] est passée, ou l'horloge du téléphone a changé.
    Heure,
    ReseauRevenu,
    /// L'app n'est plus à l'écran (pas pour la fenêtre de Face ID) : les messages protégés ouverts
    /// sont effacés.
    ArrierePlan,
    /// Le coffre privé est relu.
    PremierPlan,
    /// « Se déconnecter ».
    Fermer,
}

pub enum Action {
    /// Fin d'un [`Evenement::Ouvrir`].
    Ouverte {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    /// Jamais `Reveiller` ; des conversations, jamais `Reveiller`, `Appel` ni `Message`.
    Contacts(contacts::Action),
    /// Coffre de profil : `Lire`, `Sceller`, `Retenir`, et `Fait` pour les demandes de l'app.
    Profil(coffres::Action),
    /// Jamais `Reveiller`, `Signaler` ni `Relais`.
    Appels(appels::Action),
    /// Jamais `Remis`, `Ecrire`, `Oublier` ni `Reveiller`.
    Discussions(discussions::Action),
    /// Envoyer [`Evenement::Heure`] à `a` (horloge monotone) ; remplace le réveil demandé avant.
    Reveiller { a: u64 },
}

/// Ce qui ouvre les contacts, en attendant le pseudo.
struct Depart {
    prive: Coffre<Prive>,
    appareil: Option<Secret>,
    compte: String,
    enregistrements: Vec<Enregistrement>,
    discussions: Vec<discussions::Enregistrement>,
    hote: String,
    jetons: Option<Secret>,
}

pub struct App {
    profil: CoffreProfil,
    depart: Option<Depart>,
    contacts: Option<Contacts>,
    appels: Option<Appels>,
    /// Empreinte et enregistrements des discussions, jusqu'à leur ouverture.
    gardees: Option<(String, Vec<discussions::Enregistrement>)>,
    discussions: Option<Discussions>,
    /// Ouverture en cours.
    ouverture: Option<u64>,
    /// Échéances des contacts (plusieurs), des conversations, des appels, des discussions ; celle
    /// dite à l'app.
    reveils: BTreeSet<u64>,
    reveil_conv: Option<u64>,
    reveil_appels: Option<u64>,
    reveil_fil: Option<u64>,
    reveil: Option<u64>,
    ferme: bool,
}

impl App {
    pub fn nouvelle(o: Ouverture) -> Self {
        Self {
            profil: CoffreProfil::ouvrir(o.profil),
            depart: Some(Depart {
                prive: o.prive,
                appareil: o.appareil,
                compte: o.compte,
                enregistrements: o.enregistrements,
                discussions: o.discussions,
                hote: o.hote,
                jetons: o.jetons,
            }),
            contacts: None,
            appels: None,
            gardees: None,
            discussions: None,
            ouverture: None,
            reveils: BTreeSet::new(),
            reveil_conv: None,
            reveil_appels: None,
            reveil_fil: None,
            reveil: None,
            ferme: false,
        }
    }

    /// Profil lu ou écrit en dernier ; rien avant l'ouverture ni après « Se déconnecter ».
    pub fn profil(&self) -> Option<&Profil> {
        self.profil.valeur()
    }

    /// Contacts, une fois le profil lu : coffre privé, conversations, QR, code de sécurité.
    pub fn contacts(&self) -> Option<&Contacts> {
        self.contacts.as_ref()
    }

    /// Appel avec `ik` à l'heure `t` (horloge monotone), s'il y en a un.
    pub fn appel(&self, ik: &Ik, t: u64) -> Option<Vue> {
        self.appels.as_ref()?.de(ik, t)
    }

    /// Contenu des discussions, une fois le compte ouvert.
    pub fn discussions(&self) -> Option<&Discussions> {
        self.discussions.as_ref()
    }

    pub fn traiter(&mut self, cx: &Cx, e: Evenement) -> Vec<Action> {
        use contacts::Evenement as C;
        use conversations::Evenement as V;
        let mut out = Vec::new();
        if self.ferme {
            if let Evenement::Ouvrir { demande } = e {
                let resultat = Err(Erreur::Ferme);
                out.push(Action::Ouverte { demande, resultat });
            }
            return out;
        }
        match e {
            Evenement::Ouvrir { demande } => self.ouvrir(cx, demande, &mut out),
            Evenement::Contacts(
                C::Heure
                | C::Fermer
                | C::CreerIdentite { .. }
                | C::OuvrirIdentite { .. }
                | C::HorsLigne { .. }
                | C::De { .. },
            ) => {}
            Evenement::Contacts(C::Conversations(
                V::Heure
                | V::ReseauRevenu
                | V::ArrierePlan
                | V::PremierPlan
                | V::Fermer
                | V::SignalerAppel { .. }
                | V::Relais { .. }
                | V::Ecrire { .. }
                | V::Oublier { .. }
                | V::Remis { .. },
            )) => {}
            Evenement::Contacts(e) => {
                // Bloquer : l'appel avec lui s'arrête tout de suite, rien n'en reste.
                if let C::Conversations(V::Bloquer { ik, .. }) = &e {
                    let ik = *ik;
                    self.aux_appels(cx, appels::Evenement::Oublier { ik }, &mut out);
                }
                self.aux_contacts(cx, e, &mut out);
            }
            Evenement::Profil(profil::Evenement::Fermer) => {}
            Evenement::Profil(e) => self.au_profil(cx, e, &mut out),
            Evenement::Appels(e) => {
                use appels::Evenement as A;
                let permis = matches!(
                    e,
                    A::Appeler { .. }
                        | A::Decrocher { .. }
                        | A::Refuser { .. }
                        | A::Raccrocher { .. }
                        | A::Micro { .. }
                        | A::Camera { .. }
                        | A::Media { .. }
                        | A::Decrit { .. }
                        | A::Candidat { .. }
                        | A::Lien { .. }
                );
                if permis {
                    self.aux_appels(cx, e, &mut out);
                }
            }
            Evenement::Discussions(e) => {
                use discussions::Evenement as D;
                let permis = !matches!(
                    e,
                    D::Recu { .. }
                        | D::Donne { .. }
                        | D::Heure
                        | D::ArrierePlan
                        | D::Oublier { .. }
                );
                if permis {
                    self.aux_discussions(cx, e, &mut out);
                }
            }
            Evenement::Heure => {
                // Conversations, appels et discussions redisent leur échéance à chaque heure reçue.
                self.reveil = None;
                (self.reveil_conv, self.reveil_appels, self.reveil_fil) = (None, None, None);
                self.reveils.retain(|a| *a > cx.t);
                self.aux_contacts(cx, C::Heure, &mut out);
                self.aux_contacts(cx, C::Conversations(V::Heure), &mut out);
                self.aux_appels(cx, appels::Evenement::Heure, &mut out);
                self.aux_discussions(cx, discussions::Evenement::Heure, &mut out);
            }
            Evenement::ReseauRevenu => {
                self.aux_contacts(cx, C::Conversations(V::ReseauRevenu), &mut out)
            }
            Evenement::ArrierePlan => {
                self.aux_discussions(cx, discussions::Evenement::ArrierePlan, &mut out);
                self.aux_contacts(cx, C::Conversations(V::ArrierePlan), &mut out);
            }
            Evenement::PremierPlan => {
                self.aux_contacts(cx, C::Conversations(V::PremierPlan), &mut out);
                self.aux_discussions(cx, discussions::Evenement::Heure, &mut out);
            }
            Evenement::Fermer => self.fermer(cx, &mut out),
        }
        self.suivre(cx, &mut out);
        out
    }

    // ------------------------------------------------------------ ouverture

    fn ouvrir(&mut self, cx: &Cx, demande: u64, out: &mut Vec<Action>) {
        if self.ouverture.is_some() || self.appels.is_some() {
            let resultat = Err(Erreur::EnCours);
            return out.push(Action::Ouverte { demande, resultat });
        }
        self.ouverture = Some(demande);
        if self.profil.valeur().is_some() {
            return self.profil_lu(cx, out);
        }
        let demande = OUVERTURE;
        self.au_profil(cx, profil::Evenement::Relire { demande }, out);
    }

    /// Le pseudo est connu : contacts ouverts, coffre privé lu.
    fn profil_lu(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let pseudo = self.profil.valeur().map(|p| p.pseudo.clone());
        if let (Some(pseudo), Some(d)) = (pseudo, self.depart.take()) {
            self.gardees = Some((d.compte.clone(), d.discussions));
            self.contacts = Some(Contacts::ouvrir(contacts::Ouverture {
                coffre: d.prive,
                appareil: d.appareil,
                pseudo,
                compte: d.compte,
                enregistrements: d.enregistrements,
                hote: d.hote,
                jetons: d.jetons,
                departs: Vec::new(),
            }));
        }
        if self.contacts.as_ref().is_some_and(|c| c.prive().is_some()) {
            return self.prive_lu(cx, out);
        }
        let demande = OUVERTURE;
        self.aux_contacts(cx, contacts::Evenement::RelireCoffre { demande }, out);
    }

    /// Inscription au niveau du coffre privé ; compte qui n'en a pas : « trouvable », le défaut.
    fn prive_lu(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let Some(p) = self.contacts.as_ref().and_then(Contacts::prive) else {
            return;
        };
        let e = contacts::Evenement::Inscrire {
            demande: OUVERTURE,
            niveau: p.premiere.niveau.unwrap_or(Niveau::Trouvable),
            code: p.premiere.code.clone(),
        };
        self.aux_contacts(cx, e, out);
    }

    fn inscrit(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let m = self.contacts.as_ref().and_then(Contacts::conversations);
        let Some(ik) = m.map(|m| *m.identite().certificat().ik()) else {
            return;
        };
        self.appels = Some(Appels::ouvrir(ik));
        if let Some((compte, l)) = self.gardees.take() {
            let (m, actions) = Discussions::ouvrir(cx, compte, l);
            self.discussions = Some(m);
            self.des_discussions(cx, actions, out);
        }
        self.ouverte(Ok(()), out);
    }

    fn ouverte(&mut self, resultat: Result<(), Erreur>, out: &mut Vec<Action>) {
        if let Some(demande) = self.ouverture.take() {
            out.push(Action::Ouverte { demande, resultat });
        }
    }

    // ------------------------------------------------------------ organes

    fn au_profil(&mut self, cx: &Cx, e: profil::Evenement, out: &mut Vec<Action>) {
        for a in self.profil.traiter(e) {
            match a {
                coffres::Action::Fait {
                    demande: OUVERTURE,
                    resultat,
                } => match resultat {
                    Ok(()) => self.profil_lu(cx, out),
                    Err(e) => self.ouverte(Err(Erreur::Profil(e)), out),
                },
                a => out.push(Action::Profil(a)),
            }
        }
    }

    fn aux_contacts(&mut self, cx: &Cx, e: contacts::Evenement, out: &mut Vec<Action>) {
        use contacts::Action as C;
        use conversations::Action as V;
        let Some(m) = &mut self.contacts else {
            return;
        };
        for a in m.traiter(cx, e) {
            match a {
                C::Reveiller { a } => {
                    self.reveils.insert(a);
                }
                C::CoffreRelu {
                    demande: OUVERTURE,
                    resultat,
                } => match resultat {
                    Ok(()) => self.prive_lu(cx, out),
                    Err(e) => self.ouverte(Err(Erreur::Contacts(e)), out),
                },
                C::Reponse {
                    demande: OUVERTURE,
                    resultat,
                } => match resultat {
                    Ok(()) => self.inscrit(cx, out),
                    Err(e) => self.ouverte(Err(Erreur::Contacts(e)), out),
                },
                C::Conversations(V::Reveiller { a }) => self.reveil_conv = Some(a),
                C::Conversations(V::Appel { ik, message }) => {
                    self.aux_appels(cx, appels::Evenement::Recu { ik, message }, out)
                }
                C::Conversations(V::Message {
                    remise,
                    ik,
                    donnees,
                    minuteur,
                }) => {
                    let e = discussions::Evenement::Recu {
                        remise,
                        ik,
                        donnees,
                        minuteur,
                    };
                    self.aux_discussions(cx, e, out)
                }
                C::Conversations(V::Reponse { demande, resultat }) if demande & FIL == FIL => {
                    let demande = demande ^ FIL;
                    let e = discussions::Evenement::Donne { demande, resultat };
                    self.aux_discussions(cx, e, out)
                }
                C::Conversations(V::Reponse { demande, resultat }) if demande & TETE != 0 => {
                    let (n, ok) = (demande ^ TETE, resultat.is_ok());
                    self.aux_appels(cx, appels::Evenement::Signale { n, ok }, out)
                }
                C::Conversations(V::Relais { demande, resultat }) if demande & TETE != 0 => {
                    let (essai, relais) = (demande ^ TETE, resultat.ok());
                    self.aux_appels(cx, appels::Evenement::Relais { essai, relais }, out)
                }
                a => out.push(Action::Contacts(a)),
            }
        }
        // Réglage changé ici ou sur un autre appareil : il vaut dès le coffre écrit ou relu.
        if let Some(m) = &mut self.discussions
            && let Some(p) = self.contacts.as_ref().and_then(Contacts::prive)
        {
            m.masquer_vu(p.vu_masque);
        }
    }

    fn aux_appels(&mut self, cx: &Cx, e: appels::Evenement, out: &mut Vec<Action>) {
        use appels::Action as A;
        use contacts::Evenement::Conversations as C;
        use conversations::Evenement as V;
        let Some(m) = &mut self.appels else {
            return;
        };
        for a in m.traiter(cx, e) {
            match a {
                A::Reveiller { a } => self.reveil_appels = Some(a),
                A::Signaler { n, ik, message } => {
                    let demande = TETE | n;
                    let e = V::SignalerAppel {
                        demande,
                        ik,
                        message,
                    };
                    self.aux_contacts(cx, C(e), out)
                }
                A::Relais { essai, ik } => {
                    let demande = TETE | essai;
                    self.aux_contacts(cx, C(V::Relais { demande, ik }), out)
                }
                a => out.push(Action::Appels(a)),
            }
        }
    }

    fn aux_discussions(&mut self, cx: &Cx, e: discussions::Evenement, out: &mut Vec<Action>) {
        if let Some(m) = &mut self.discussions {
            let actions = m.traiter(cx, e);
            self.des_discussions(cx, actions, out);
        }
    }

    fn des_discussions(
        &mut self,
        cx: &Cx,
        actions: Vec<discussions::Action>,
        out: &mut Vec<Action>,
    ) {
        use contacts::Evenement::Conversations as C;
        use conversations::Evenement as V;
        use discussions::Action as D;
        for a in actions {
            let e = match a {
                D::Remis { remise } => V::Remis { remise, ok: true },
                D::Ecrire {
                    demande,
                    ik,
                    donnees,
                    minuteur,
                } => V::Ecrire {
                    demande: FIL | demande,
                    ik,
                    donnees,
                    minuteur,
                },
                D::Oublier {
                    demande,
                    ik,
                    ids,
                    par,
                } => V::Oublier {
                    demande: FIL | demande,
                    ik,
                    ids,
                    par,
                },
                D::Reveiller { a } => {
                    self.reveil_fil = Some(a);
                    continue;
                }
                a => {
                    out.push(Action::Discussions(a));
                    continue;
                }
            };
            self.aux_contacts(cx, C(e), out);
        }
    }

    // ------------------------------------------------------------ après chaque événement

    /// Appels et discussions dont la conversation n'existe plus : oubliés. Puis le réveil, s'il a changé.
    fn suivre(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let m = self.contacts.as_ref().and_then(Contacts::conversations);
        if let (Some(m), Some(a)) = (m, &self.appels) {
            let partis: Vec<Ik> = a.avec().filter(|ik| !m.avec(ik)).copied().collect();
            for ik in partis {
                self.aux_appels(cx, appels::Evenement::Oublier { ik }, out);
            }
        }
        let m = self.contacts.as_ref().and_then(Contacts::conversations);
        if let (Some(m), Some(d)) = (m, &self.discussions) {
            let parties: Vec<Ik> = d.avec().filter(|ik| !m.gardee(ik)).copied().collect();
            for ik in parties {
                self.aux_discussions(cx, discussions::Evenement::Oublier { ik }, out);
            }
        }
        let l = [
            self.reveils.first().copied(),
            self.reveil_conv,
            self.reveil_appels,
            self.reveil_fil,
        ];
        let reveil = l.into_iter().flatten().min();
        if reveil != self.reveil {
            self.reveil = reveil;
            if let Some(a) = reveil {
                out.push(Action::Reveiller { a });
            }
        }
    }

    fn fermer(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        self.ouverte(Err(Erreur::Ferme), out);
        self.aux_appels(cx, appels::Evenement::Fermer, out);
        self.aux_contacts(cx, contacts::Evenement::Fermer, out);
        self.au_profil(cx, profil::Evenement::Fermer, out);
        (self.appels, self.contacts, self.depart) = (None, None, None);
        (self.discussions, self.gardees) = (None, None);
        self.ferme = true;
    }
}
