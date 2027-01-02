//! Contacts de la messagerie (conception messagerie §5, §6). Même forme que les conversations, qu'elle tient :
//! `Contacts::traiter(&Cx, Evenement) -> Vec<Action>`. L'app envoie les requêtes décrites ([`Action::Requete`],
//! [`crate::annuaire`]), lit et écrit le coffre privé du serveur, dont elle ne voit que des octets à déchiffrer ou à
//! chiffrer ([`Action::Coffre`]), écrit l'enregistrement de l'appareil ([`Action::Appareil`], dont cette machine est le
//! seul auteur : les `blocages` des conversations y passent), et rend chaque réponse.
//!
//! Le coffre privé et la réserve de jetons sont à toutes les identités du compte ([`Commun`]) ; le reste est à chacune
//! ([`Identite`]). Chaque écriture est une modification rejouée sur le coffre du serveur s'il a changé ailleurs ;
//! celles que les conversations demandent y passent aussi. Lu une première fois à l'inscription, relu sur
//! [`Evenement::RelireCoffre`].
//!
//! **Inscription à l'annuaire** ([`Evenement::Inscrire`]), dans cet ordre :
//! 1. identité, boîte de demandes et secret du QR tirés s'ils manquent, écrits au coffre avec le
//!    niveau, avant toute requête ;
//! 2. trousseau des clés de demandes tourné au jour de l'appareil (neuf s'il manque), gardé au
//!    coffre **avant** la publication de la clé neuve ;
//! 3. entrée écrite (`PUT /entry`), relue et vérifiée avec la clé de l'annuaire : même `ik`, même
//!    pseudo ; puis gardée au coffre, avec le trousseau marqué publié ;
//! 4. identité d'appareil : celle de l'enregistrement de l'appareil si elle est de cette graine,
//!    sinon celle du coffre (enregistrement perdu, nouvel appareil), sinon neuve (certificat au
//!    jour du serveur), écrite au coffre d'abord ; dans ces deux cas, gardée avec 20 KeyPackages
//!    neufs (clés privées comprises) avant leur publication ;
//! 5. KeyPackages gardés pas encore publiés : publiés, puis oubliés ;
//! 6. conversations ouvertes avec cette identité.
//!
//! Une étape ratée arrête l'inscription ([`Action::Reponse`]) ; la refaire reprend là où l'état
//! gardé en est. Secrets : la graine d'identité, le trousseau et le secret du QR ne quittent
//! jamais l'appareil ; `s_boite` ne part que vers le serveur, comme preuve de propriété de la
//! boîte. Rien n'est journalisé.
use crate::annuaire::{
    self, Contestation, Fiche, Invitation, Limite, Niveau, Reponse as ReponseHttp, Requete,
    Signalement, Sorte,
};
use crate::canaux;
use crate::coffres::{
    self, Ajoutee, Bloque, Bouclier, Contact, Duree, Ecrit, ErreurEcriture, GesteCategorie,
    IdIdentite, Inconnus, Jeu, Lu, NomLien, Prive,
};
use crate::conversations::{
    self, AuCoffre, Conversations, Cx, Enregistrement, liens, nom_de_l_entree,
};
use crate::garde::{Appareil, Blocage, Origine, PreuveCanal, Secret, Signale};
use crate::preuve::Reconnue;
use crate::regles::Ik;
use serde_json::Value;
use shhdrop_core::compte::{contient_cle_recup, pseudo_nouveau};
use shhdrop_core::texte::sans_accents;
use shhdrop_salon::{
    Age, CleDemandes, CleIdentite, Demande, Error, IdentiteCompte, MessageConv, Motif,
    PHOTOS_SIGNALEMENT, Parle, TAILLE_TEXTE_SCELLE, Trousseau, boite_demandes, code_securite,
    creer_conversation, effacer_json, graine_identite_neuve, id_groupe, jeton_lien, jeton_qr,
    key_package_compte, key_package_compte_ordinaire, lire_age, lire_entree_signee,
    lire_invitation_qr, lire_lien, nouvel_id, ouvrir_lien, preuve_qr, sceller_demande,
    verifier_cle_demandes,
};
use std::collections::{BTreeMap, VecDeque};

mod commun;
mod demandes;
mod depart;
pub mod moments;
mod verification;
use commun::{Commun, Fini};
pub use demandes::DemandeRecue;
use depart::Depart;
use verification::Verification;
use zeroize::Zeroizing;

/// KeyPackages publiés : 1 de dernier recours (rang 0) et 19 ordinaires.
const KP_ORDINAIRES: usize = 19;
const JOUR_MS: u64 = 86_400_000;
const HEURE_MS: u64 = 3_600_000;
/// Attente après la frappe avant une suggestion (une rafale = une requête).
const ATTENTE_MS: u64 = 300;
const INVALIDE: Erreur = Erreur::Annuaire(annuaire::Erreur::ReponseInvalide);
/// Demandes que cette machine fait elle-même aux conversations : numéros à partir de 2^63 (ceux
/// de l'app restent en dessous).
const INTERNE: u64 = 1 << 63;

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Erreur {
    /// Requête sans réponse.
    Reseau,
    Annuaire(annuaire::Erreur),
    /// Lecture ou écriture du coffre privé ratée : hors ligne, session expirée, numéro en retour
    /// arrière, trousseau changé ailleurs (`Refusee`)…
    Coffre(ErreurEcriture),
    /// Écriture de l'enregistrement de l'appareil ratée.
    Rangement,
    Moteur(Error),
    Conversations(conversations::Erreur),
    /// Une inscription est déjà en cours.
    EnCours,
    /// Jeton refusé par la bibliothèque (clé, demande ou signature aveugle fausse).
    Jeton,
    /// `ik` ou boîte rendue par le serveur autre que celle du QR ou du membre du groupe.
    IkDifferente,
    /// Identité, boîte ou secret du QR absents du coffre (jamais inscrit), ou pas d'inscription
    /// dans cette ouverture.
    IdentiteAbsente,
    /// Demande vers son propre compte.
    MemeCompte,
    /// Une conversation existe déjà avec ce compte, ou une demande vers lui est en cours.
    DejaDemande,
    /// Il nous a déjà demandé : ouvrir sa demande `n`, à accepter ou refuser d'un geste (D42-252).
    DejaRecue {
        n: u64,
    },
    /// Un contact porte ce pseudo avec une autre `IK` (`verifie` : code comparé) : compte refait,
    /// pseudo repris par une autre personne, ou serveur menteur. À dire avant de recommencer avec
    /// `malgre_ik`.
    IdentiteChangee {
        verifie: bool,
    },
    /// Le message contient une clé de récupération : jamais envoyée (D42-176).
    CleRecup,
    /// Compte disparu depuis la recherche.
    Absent,
    /// Demande reçue inconnue, ou déjà en cours de décision.
    DemandeInconnue,
    /// Ce compte a bloqué une de nos identités (« Tu as été bloqué ») : aucune demande vers lui.
    BloquePar,
    /// Nous avons bloqué ce compte : à débloquer d'abord.
    Bloque,
    /// Identité à créer : durée inconnue, ou déjà une fixe ajoutée ou une jetable.
    IdentiteRefusee,
    /// Identité jetable arrivée à sa fin.
    Finie,
    /// Plus de jeton de cette sorte aujourd'hui (une identité créée, trois signalements), ou le serveur ne
    /// reçoit pas de signalement.
    SansJeton,
    /// Ni contact ni demande reçue de lui : rien ne prouve qu'il nous a parlé, il ne se signale pas.
    JamaisParle,
    /// Photo ou vidéo à publier qui dit d'où elle vient, ou illisible ([`crate::traces`]).
    Traces,
    Ferme,
}

/// Fiche d'une recherche (`pseudo` : celui cherché, que l'annuaire a reconnu), d'un QR ou d'un lien
/// (`secret_qr` : SECRET de l'invitation, pour la preuve jointe à la demande ; `fiche.kp` : pris au
/// scan ; aucun ne porte de pseudo). `lien` : jamais « vérifié », un lien se transfère. `hors` : à mettre pour écrire à
/// un membre d'un groupe sans l'ajouter.
pub struct Resultat {
    pub fiche: Fiche,
    pub pseudo: Option<String>,
    pub secret_qr: Option<Zeroizing<[u8; 16]>>,
    pub lien: bool,
    pub hors: bool,
}

/// Ce qui suit un signalement, d'un même geste.
#[derive(Clone, PartialEq, Eq)]
pub enum Geste {
    /// `nom` : nom affiché, pour la page « Personnes bloquées ».
    Bloquer { nom: String },
    /// Refuser sa demande.
    Refuser,
}

/// Écriture du coffre privé, rejouée telle quelle sur le coffre du serveur après un conflit.
enum Ecriture {
    /// `identite`, `boite` et `qr` posés s'ils manquent encore ; niveau remplacé (`code`
    /// absent : retiré).
    Inscription { neuf: Option<Neuf>, niveau: Niveau },
    /// Trousseau `apres`, seulement si celui du coffre est encore `avant` ; sinon refusée.
    Trousseau {
        avant: Option<Secret>,
        apres: Secret,
    },
    /// Entrée signée ; et le trousseau marqué publié (`avant`, `apres`), s'il est encore `avant`
    /// (sinon il reste, l'entrée est écrite tout de même) ; `fin` : celle d'une jetable qui vient
    /// d'être créée, à l'heure du serveur.
    Entree {
        entree: Vec<u8>,
        age: Option<Age>,
        fin: Option<u64>,
        trousseau: Option<(Secret, Secret)>,
    },
    /// Identité d'appareil exportée, sans KeyPackage.
    Appareil { identite: Secret },
    /// Demande acceptée : contact écrit à la place de celui de même `ik` (`depuis` : jour du
    /// serveur), `ik` retirée des refusés, conversation `{ ik, s_conv }` écrite ; `qr` : secret
    /// du QR remplacé (le QR scanné a servi).
    Contact {
        ik: Ik,
        pseudo: String,
        jetable: bool,
        hors: bool,
        verifie: bool,
        depuis: u32,
        s_conv: Zeroizing<[u8; 32]>,
        parle: Parle,
        mois: Option<u32>,
    },
    /// QR neuf affiché.
    Qr(Zeroizing<[u8; 16]>),
    /// `ik` a scanné le QR de secret `avant`, remplacé par `neuf` : usage unique ; refusée s'il a
    /// déjà changé.
    Scan {
        ik: Ik,
        avant: Zeroizing<[u8; 16]>,
        neuf: Zeroizing<[u8; 16]>,
    },
    /// `ik` ajoutée aux refusés.
    Refus { ik: Ik },
    /// `ik` ajoutée aux bloqués (avec le pseudo de sa demande et le jour du serveur), retirée
    /// des refusés.
    Blocage { ik: Ik, pseudo: String, depuis: u32 },
    /// `ik` n'est plus hors contacts ; refusée si ce n'est pas un contact.
    Ajout { ik: Ik },
    /// Demandée par les conversations, au jour du serveur.
    Conversations(conversations::Coffre, u32),
    /// `ik` retirée des bloqués ; refusée si elle n'y est plus.
    Deblocage { ik: Ik },
    /// Discussion quittée après « Tu as été bloqué » : mention et contact retirés ; refusée sans
    /// mention.
    Depart { ik: Ik },
    /// Coches « Vu » coupées ou non.
    VuMasque(bool),
    /// Catégories de l'identité ; refusée si le geste ne s'applique pas.
    Categories(GesteCategorie),
    /// Lien d'un groupe nommé, à l'heure du serveur (heures depuis 1970) ; refusée si le nom ne va pas.
    NomLien(NomLien, u32),
    /// Identité ajoutée hors ligne ou non ; refusée si elle n'est plus au coffre.
    HorsLigne(bool),
    /// Jetable prolongée par le serveur, pour la tant-ième fois ; refusée si elle n'est plus au coffre.
    Prolongee(u8),
    /// Identité ajoutée ; refusée s'il n'y a plus de place.
    Creation(Box<Ajoutee>),
    /// L'identité est retirée : création refusée par le serveur, ou départ.
    Retrait,
    /// `reconnue` : bouclier posé ; `None` : perdu.
    Bouclier { ik: Ik, reconnue: Option<Reconnue> },
}

struct Neuf {
    identite: Zeroizing<[u8; 32]>,
    boite: Zeroizing<[u8; 32]>,
    qr: Zeroizing<[u8; 16]>,
}

fn ajouter(l: &mut Vec<Ik>, ik: Ik) {
    if !l.contains(&ik) {
        l.push(ik);
    }
}

/// Plus aucune demande vers `ik`, d'aucune identité ; au-delà de 500, les plus anciennes oubliées.
fn interdire(p: &mut Prive, ik: Ik) {
    ajouter(&mut p.interdits, ik);
    let trop = p.interdits.len().saturating_sub(INTERDITS_MAX);
    p.interdits.drain(..trop);
}

/// `ik` aux bloqués ; ce que la page « Personnes bloquées » en montre est ajouté s'il n'y est pas
/// déjà.
fn bloquer(p: &mut Prive, ik: Ik, pseudo: String, nom: String, depuis: u32) {
    ajouter(&mut p.bloques, ik);
    if !p.bloques_infos.iter().any(|x| x.ik == ik) {
        p.bloques_infos.push(Bloque {
            ik,
            pseudo,
            nom,
            depuis,
        });
    }
}

/// `ik` ni contact, ni refusée.
fn oublier(j: &mut Jeu, ik: &Ik) {
    j.contacts.retain(|x| x.ik() != ik);
    j.refuses.retain(|i| i != ik);
}

/// Contact à la place de celui de même `ik` ; il n'est plus refusé. Autre conversation, peut-être
/// un autre téléphone : son bouclier est à reconfirmer (D42-197).
fn poser_contact(j: &mut Jeu, mut c: Contact, s_conv: &Zeroizing<[u8; 32]>) {
    let meme = (j.conversations.iter()).any(|x| x.ik == *c.ik() && x.s_conv == *s_conv);
    let avant = j.contacts.iter().find(|x| x.ik() == c.ik());
    if let Some(b) = avant.and_then(Contact::bouclier) {
        c.poser(Some(if meme { b.clone() } else { Bouclier::Perdu }));
    }
    // Ajouté avant, il le reste.
    let hors = c.hors() && avant.is_none_or(Contact::hors);
    let c = c.mettre_hors(hors);
    oublier(j, c.ik());
    j.contacts.push(c);
}

fn poser_conversation(j: &mut Jeu, ik: Ik, s_conv: &Zeroizing<[u8; 32]>) {
    j.conversations.retain(|x| x.ik != ik);
    let s_conv = s_conv.clone();
    j.conversations.push(coffres::Conversation { ik, s_conv });
}

/// Conversation de `ik` retirée si son `S_conv` est encore celui-là.
fn retirer_conversation(j: &mut Jeu, ik: &Ik, s_conv: Option<&Zeroizing<[u8; 32]>>) {
    j.conversations
        .retain(|x| x.ik != *ik || Some(&x.s_conv) != s_conv);
}

impl Ecriture {
    /// Faux : elle ne s'applique plus à ce coffre.
    fn appliquer(&self, p: &mut Prive, id: Option<IdIdentite>) -> bool {
        // Ce que toutes les identités partagent.
        match self {
            Ecriture::Creation(a) => {
                if p.ajoutee(a.id).is_none() {
                    p.identites.push(Ajoutee::clone(a));
                }
                return coffres::ajoutees(&p.identites);
            }
            Ecriture::Retrait => {
                p.identites.retain(|a| Some(a.id) != id);
                return true;
            }
            Ecriture::Deblocage { ik } => {
                let avant = p.bloques.len();
                p.bloques.retain(|i| i != ik);
                p.bloques_infos.retain(|b| b.ik != *ik);
                return p.bloques.len() < avant;
            }
            Ecriture::VuMasque(oui) => {
                p.vu_masque = *oui;
                return true;
            }
            Ecriture::Categories(geste) => return p.changer_categories(id, geste),
            Ecriture::HorsLigne(oui) => {
                let a = p.identites.iter_mut().find(|a| Some(a.id) == id);
                return a.map(|a| a.hors_ligne = *oui).is_some();
            }
            Ecriture::Prolongee(fois) => {
                let a = p.identites.iter_mut().find(|a| Some(a.id) == id);
                let Some(a) = a else {
                    return false;
                };
                if let Duree::Jetable { fin } = &mut a.duree
                    && a.prolongee < *fois
                {
                    *fin += JETABLE_JOURS * JOUR_MS;
                    a.prolongee = *fois;
                }
                return true;
            }
            _ => {}
        }
        let Some(j) = p.jeu_mut(id) else {
            return false;
        };
        match self {
            Ecriture::Inscription { neuf, niveau } => {
                if let Some(n) = neuf {
                    j.identite.get_or_insert_with(|| n.identite.clone());
                    j.boite.get_or_insert_with(|| n.boite.clone());
                    j.qr.get_or_insert_with(|| n.qr.clone());
                }
                j.niveau = Some(*niveau);
            }
            Ecriture::Trousseau { avant, apres } => {
                if j.demandes != *avant {
                    return false;
                }
                j.demandes = Some(apres.clone());
            }
            Ecriture::Entree {
                entree,
                age,
                trousseau,
                fin,
            } => {
                j.entree = Some(entree.clone());
                j.age = *age;
                if let Some((avant, apres)) = trousseau
                    && j.demandes.as_ref() == Some(avant)
                {
                    j.demandes = Some(apres.clone());
                }
                let ajoutee = p.identites.iter_mut().find(|a| Some(a.id) == id);
                // À un jour près : un serveur menteur ne l'allonge ni ne la raccourcit.
                if let (Some(a), Some(fin)) = (ajoutee, *fin)
                    && let Duree::Jetable { fin: prevue } = a.duree
                {
                    let fin = fin.clamp(prevue.saturating_sub(JOUR_MS), prevue + JOUR_MS);
                    a.duree = Duree::Jetable { fin };
                }
            }
            Ecriture::Appareil { identite } => j.appareil = Some(identite.clone()),
            Ecriture::Contact {
                ik,
                pseudo,
                jetable,
                hors,
                verifie,
                depuis,
                s_conv,
                parle,
                mois,
            } => {
                let c = Contact::nouveau(*ik, pseudo.clone(), *verifie, *depuis);
                let c = c.marquer(*jetable).mettre_hors(*hors);
                let c = c.avec_parle(parle.clone()).avec_mois(*mois);
                poser_contact(j, c, s_conv);
                poser_conversation(j, *ik, s_conv);
                j.scannes.retain(|i| i != ik);
                j.bloque_par.retain(|i| i != ik);
                // Sa demande acceptée : il nous écrit de nouveau.
                p.interdits.retain(|i| i != ik);
            }
            Ecriture::Ajout { ik } => {
                let Some(c) = j.contacts.iter_mut().find(|c| c.ik() == ik) else {
                    return false;
                };
                *c = c.clone().mettre_hors(false);
            }
            Ecriture::Bouclier { ik, reconnue } => {
                let Some(c) = j.contacts.iter_mut().find(|c| c.ik() == ik) else {
                    return false;
                };
                match reconnue {
                    Some(r) => c.poser(Some(Bouclier::Reconnue(r.clone()))),
                    None if c.bouclier().is_some() => c.poser(Some(Bouclier::Perdu)),
                    None => {}
                }
            }
            Ecriture::Qr(neuf) => j.qr = Some(neuf.clone()),
            Ecriture::Scan { ik, avant, neuf } => {
                if j.qr.as_ref() != Some(avant) {
                    return false;
                }
                j.qr = Some(neuf.clone());
                ajouter(&mut j.scannes, *ik);
            }
            Ecriture::Refus { ik } => {
                j.scannes.retain(|i| i != ik);
                ajouter(&mut j.refuses, *ik);
            }
            Ecriture::Blocage { ik, pseudo, depuis } => {
                oublier(j, ik);
                j.scannes.retain(|i| i != ik);
                j.bloque_par.retain(|i| i != ik);
                bloquer(p, *ik, pseudo.clone(), String::new(), *depuis)
            }
            Ecriture::Conversations(quoi, jour) => {
                use conversations::Coffre as C;
                match quoi {
                    C::Conversation { ik, s_conv } => poser_conversation(j, *ik, s_conv),
                    C::Retirer { ik, s_conv } => retirer_conversation(j, ik, Some(s_conv)),
                    C::Contact {
                        ik,
                        pseudo,
                        jetable,
                        hors,
                        verifie,
                        s_conv,
                        parle,
                        mois,
                    } => {
                        let c = Contact::nouveau(*ik, pseudo.clone(), *verifie, *jour);
                        let c = c.marquer(*jetable).mettre_hors(*hors);
                        let c = c.avec_parle(parle.clone()).avec_mois(*mois);
                        poser_contact(j, c, s_conv);
                        poser_conversation(j, *ik, s_conv);
                        j.bloque_par.retain(|i| i != ik);
                    }
                    C::Bloque { ik, s_conv } => {
                        retirer_conversation(j, ik, s_conv.as_ref());
                        ajouter(&mut j.bloque_par, *ik);
                        interdire(p, *ik);
                    }
                    C::Terminee { ik, s_conv } => retirer_conversation(j, ik, s_conv.as_ref()),
                    C::Bloquer { ik, s_conv, nom } => {
                        let contact = j.contacts.iter().find(|x| x.ik() == ik);
                        let pseudo = contact.map(|x| x.pseudo().to_owned()).unwrap_or_default();
                        oublier(j, ik);
                        j.bloque_par.retain(|i| i != ik);
                        retirer_conversation(j, ik, s_conv.as_ref());
                        bloquer(p, *ik, pseudo, nom.clone(), *jour);
                    }
                    C::Canal(x) => {
                        let rang = |x: &canaux::AuCoffre| x.a.as_ref().map(|a| a.rang);
                        let avant = j.canaux.iter().find(|y| y.id() == x.id());
                        if avant.is_none_or(|y| x.a.is_none() || rang(y) <= rang(x)) {
                            j.canaux.retain(|y| y.id() != x.id());
                            j.canaux.push(x.clone());
                        }
                    }
                    C::RetirerCanal { id } => j.canaux.retain(|x| x.id() != *id),
                }
            }
            Ecriture::NomLien(x, heure) => return coffres::nommer(&mut j.liens, x, *heure),
            Ecriture::Depart { ik } => {
                j.contacts.retain(|x| x.ik() != ik);
                let avant = j.bloque_par.len();
                j.bloque_par.retain(|i| i != ik);
                return j.bloque_par.len() < avant;
            }
            Ecriture::Creation(_)
            | Ecriture::Retrait
            | Ecriture::Deblocage { .. }
            | Ecriture::VuMasque(_)
            | Ecriture::Categories(_)
            | Ecriture::HorsLigne(_)
            | Ecriture::Prolongee(_) => {}
        }
        true
    }
}

/// `ik` est dans la discussion d'un groupe commun, pas dans les contacts.
fn hors(commun: &Commun, id: Option<IdIdentite>, ik: &Ik) -> bool {
    let l = commun.jeu(id).map(|j| &j.contacts);
    l.is_some_and(|l| l.iter().any(|c| c.ik() == ik && c.hors()))
}

/// Conversations du coffre ; `contact` : l'autre est dans les contacts (acceptée), ou c'est un groupe.
fn conversations_de(j: &Jeu) -> Vec<AuCoffre> {
    let un = |c: &coffres::Conversation| AuCoffre {
        ik: c.ik,
        s_conv: c.s_conv.clone(),
        contact: id_groupe(&c.s_conv) == c.ik || j.contacts.iter().any(|x| *x.ik() == c.ik),
    };
    j.conversations.iter().map(un).collect()
}

pub struct DemandeCanal<'a> {
    pub l: [u8; 32],
    pub ik: Ik,
    pub pseudo: String,
    pub vignette: Option<&'a [u8]>,
    /// Secret du lien de groupe qui l'amène ; `None` : d'un canal.
    pub lien: Option<&'a [u8; 16]>,
}

pub struct Ouverture {
    /// Coffre privé : [`coffres::Coffre::ouvrir`] avec le plus grand numéro de version et la copie
    /// gardés sur l'appareil, ou [`coffres::Coffre::creer`] pour un compte neuf.
    pub coffre: coffres::Coffre<Prive>,
    /// Enregistrement de l'appareil déchiffré par l'app ; absent ou illisible : vide.
    pub appareil: Option<Secret>,
    /// Pseudo affiché du compte (coffre de profil).
    pub pseudo: String,
    /// Empreinte du compte (enregistrements des conversations).
    pub compte: String,
    pub enregistrements: Vec<Enregistrement>,
    /// Hôte du site : seul émetteur de jetons accepté.
    pub hote: String,
    /// Réserve de jetons gardée ([`Action::Jetons`]), déchiffrée par l'app ; absente ou
    /// illisible : vide.
    pub jetons: Option<Secret>,
    /// Notes de départ gardées ([`Action::Depart`]), déchiffrées par l'app.
    pub departs: Vec<(IdIdentite, Secret)>,
}

/// Photo de chaque identité en petit ; aucune clé : la première.
pub type Vignettes = BTreeMap<Option<IdIdentite>, Vec<u8>>;

pub enum Evenement {
    /// Entrée d'annuaire du compte, identité créée si
    /// elle manque, conversations ouvertes : voir l'en-tête du module. Le coffre privé est lu
    /// d'abord s'il ne l'a pas encore été.
    Inscrire { demande: u64, niveau: Niveau },
    /// Recherche par pseudo exact. Fin :
    /// [`Action::Trouve`] (`None` : personne).
    Chercher { demande: u64, pseudo: String },
    /// Un membre de `groupe`, hors contacts : cherché par le pseudo qu'il y dit, refusé si l'annuaire
    /// rend une autre `ik` (`IkDifferente`). Fin : [`Action::Trouve`] (`None` : il ne se trouve pas
    /// par son nom).
    ChercherMembre { demande: u64, groupe: Ik, ik: Ik },
    /// Suggestions (comptes « trouvables ») 300 ms après la dernière frappe, à partir de 3
    /// caractères. Fin : [`Action::Suggestions`].
    Suggerer { demande: u64, debut: String },
    /// Fiche du compte d'un QR scanné (`texte` : SECRET, il porte le secret du QR). Fin :
    /// [`Action::Trouve`].
    ChercherQr {
        demande: u64,
        texte: Zeroizing<String>,
    },
    /// QR neuf à afficher (D42-214, D42-264) : le précédent vaut encore s'il n'a pas servi, deux minutes en
    /// tout. À redemander à chaque ouverture de l'écran, après une demande reçue, et chaque minute. Un à la
    /// fois. Fin : [`Action::Qr`].
    AfficherQr { demande: u64 },
    /// Lien d'invitation neuf (D42-264) : 24 h, une seule personne. Un à la fois. Fin : [`Action::Lien`].
    CreerLien { demande: u64 },
    /// Un de mes liens peut-il encore servir ? `couper` : plus aucun. Fin : [`Action::EtatLien`].
    EtatLien { demande: u64, couper: bool },
    /// Fiche du compte d'un lien reçu (`texte` : SECRET, les 22 caractères après le « # »), qui ne vaut plus ensuite,
    /// même sans demande envoyée. Fin : [`Action::Trouve`] (`None` : déjà ouvert ou échu).
    ChercherLien {
        demande: u64,
        texte: Zeroizing<String>,
    },
    /// Demande de contact au compte d'une fiche (`message` : une ligne, 200 graphèmes, sans lien) :
    /// coffre relu, entrée réécrite si elle est illisible ou d'avant le jour de la fiche, KeyPackage
    /// pris (un jeton de demande, sauf QR), `S_conv` au coffre, boîte de la conversation créée (un
    /// jeton), demande scellée déposée (un jeton), conversation gardée « pas encore acceptée ».
    /// Une à la fois. Fin : [`Action::Demandee`] ; [`Erreur::DejaRecue`] s'il nous a déjà demandé.
    Demander {
        demande: u64,
        a: Resultat,
        message: String,
        malgre_ik: bool,
    },
    /// Relève de la boîte de demandes, coffre privé relu d'abord : les demandes en attente d'une
    /// décision ([`Action::Relevees`]). Une à la fois.
    Relever { demande: u64 },
    /// Décisions sur la demande reçue `n`, l'une après l'autre : coffre écrit, empreinte gardée
    /// sur l'appareil, puis accusé de relève ; fin : [`Action::Tranchee`]. Accepter : conversation
    /// donnée aux conversations (`Rejoindre`).
    Accepter { demande: u64, n: u64 },
    /// Répondre à un membre d'un groupe commun : acceptée, il reste hors contacts ([`Contact::hors`]).
    Repondre { demande: u64, n: u64 },
    /// Sans réponse : sa demande suivante sera « seconde ».
    Refuser { demande: u64, n: u64 },
    /// Ses demandes suivantes sont jetées sans réponse.
    Bloquer { demande: u64, n: u64 },
    /// Signale un contact, ou l'auteur d'une demande reçue pas encore tranchée ; avant de le bloquer, de le
    /// refuser ou de le quitter : la preuve qu'il nous a parlé part avec eux. `texte` : déjà scellé vers la
    /// clé du propriétaire. Pas de réponse : à redemander, un second ne compte pas deux fois. Fin :
    /// [`Action::Demandee`].
    ///
    /// Avec `puis`, la preuve et le texte sont d'abord gardés sur l'appareil, puis le geste est fait. Fin :
    /// celle du geste ([`Action::Tranchee`] pour une demande reçue, `Reponse` des conversations pour un
    /// contact), ou [`Action::Demandee`] si rien n'a commencé. Le signalement part quelques minutes plus
    /// tard, même après un arrêt de l'app, pendant 7 jours au plus ; son envoi ne se dit pas. Geste raté :
    /// à refaire, le signalement part quand même, une fois.
    ///
    /// `photos` : combien l'app en garde, scellées par `sceller_photo` (trois au plus) ; la suite :
    /// [`Action::Photos`].
    ///
    /// `canal` : une publication ([`crate::fil::Ligne::preuve`]), `ik` étant la clé de son auteur ; sans `puis`.
    Signaler {
        demande: u64,
        ik: Ik,
        motif: Motif,
        texte: Box<[u8; TAILLE_TEXTE_SCELLE]>,
        photos: u8,
        canal: Option<PreuveCanal>,
        puis: Option<Geste>,
    },
    /// Dernier blocage de cette identité après signalements, lu au serveur ; fin : [`Action::Demandee`],
    /// puis [`Contacts::limite`]. Un à la fois avec `Contester` (`EnCours`).
    LireLimite { demande: u64 },
    /// Le conteste, une fois par blocage ; `texte` : déjà scellé pour la clé du propriétaire ; fin :
    /// [`Action::Demandee`] (409 `deja_contestee`, 404 : rien à contester).
    Contester {
        demande: u64,
        texte: Box<[u8; TAILLE_TEXTE_SCELLE]>,
    },
    /// Moments publics.
    Moment(moments::Evenement),
    /// Photos du profil en petit, toutes ; sans clé : la première identité (D42-253). Avant
    /// l'ouverture des conversations, puis à chaque changement.
    Vignettes(Vignettes),
    /// Réponse à [`Action::Reveiller`].
    Heure,
    /// Réponse à [`Action::Requete`] ; `None` : pas de réponse (réseau).
    Reponse {
        requete: u64,
        reponse: Option<Recue>,
    },
    /// Réponse à [`coffres::Action::Lire`].
    CoffreLu { requete: u64, resultat: Lu },
    /// Réponse à [`coffres::Action::Sceller`].
    CoffreEcrit { requete: u64, resultat: Ecrit },
    /// Réponse à [`coffres::Action::Retenir`].
    CoffreRetenu { rangement: u64, ok: bool },
    /// Le coffre privé a peut-être changé ailleurs (autre appareil, site) : il est relu, les
    /// conversations suivent. Fin : [`Action::CoffreRelu`].
    RelireCoffre { demande: u64 },
    /// « Débloquer » : `ik` quitte les bloqués du coffre ; ni les messages ni le contact ne
    /// reviennent, ses demandes suivantes sont de nouveau montrées. Plus bloquée (débloquée
    /// ailleurs) : `Coffre(Refusee)`. Fin : [`Action::CoffreModifie`].
    Debloquer { demande: u64, ik: Ik },
    /// Quitter la discussion d'un compte qui nous a bloqués : sa mention « Tu as été bloqué » et
    /// le contact quittent le coffre. Sans mention : `Coffre(Refusee)`. Fin :
    /// [`Action::CoffreModifie`].
    Quitter { demande: u64, ik: Ik },
    /// Coches « Vu » coupées ou rallumées, dans les deux sens (D42-168). Fin :
    /// [`Action::CoffreModifie`].
    MasquerVu { demande: u64, oui: bool },
    /// Catégories de cette identité (D42-268), à relire dans le coffre ([`Prive::categories`]). Geste
    /// qui ne s'applique pas (voir [`GesteCategorie`]) : `Coffre(Refusee)`. Fin : [`Action::CoffreModifie`].
    Categories { demande: u64, geste: GesteCategorie },
    /// Nom privé d'un lien de groupe, 40 caractères au plus ; vide : retiré. Nom qui ne va pas :
    /// `Coffre(Refusee)`. Fin : [`Action::CoffreModifie`].
    NommerLien { demande: u64, nom: NomLien },
    /// Une personne reconnaît ce contact : bouclier posé, avec les clés de son téléphone et de son
    /// visage (D42-197). Pas un contact : `Coffre(Refusee)`. Fin : [`Action::CoffreModifie`].
    Reconnaitre { demande: u64, reconnue: Reconnue },
    /// « Ajouter » : `ik` n'est plus hors contacts, de notre côté. Pas un contact : `Coffre(Refusee)`. Fin :
    /// [`Action::CoffreModifie`].
    Ajouter { demande: u64, ik: Ik },
    /// Bouclier perdu, à reconfirmer ; sans effet sur un contact jamais confirmé. Fin :
    /// [`Action::CoffreModifie`].
    PerdreBouclier { demande: u64, ik: Ik },
    /// Réponse à [`Action::Appareil`].
    AppareilRange { ecriture: u64, ok: bool },
    /// Réponse à [`Action::Jetons`].
    JetonsRanges { ecriture: u64, ok: bool },
    /// Pour les conversations (ignoré tant qu'elles ne sont pas ouvertes). Leurs réponses
    /// `CoffreEcrit`, `Jeton`, `BlocagesRanges`, leur `CoffreChange` et ce qui fait une
    /// conversation (`Creer`, `Rejoindre`, `DemandeDeposee`) sont donnés ici : venus
    /// de l'app, ils sont refusés (rien ne se passe). `PremierPlan` : le coffre privé est relu.
    Conversations(conversations::Evenement),
    /// Nouvelle identité (`jours` : 0 pour une fixe, sinon 7), au coffre puis au serveur,
    /// et ouverte. Refusée par le serveur : retirée du coffre. Pas de réponse : elle reste au
    /// coffre, [`Evenement::OuvrirIdentite`] reprend. Fin : [`Action::Identite`].
    CreerIdentite {
        demande: u64,
        pseudo: String,
        nom: String,
        jours: u8,
        niveau: Niveau,
    },
    /// Identité ajoutée du coffre, avec ce que l'appareil garde d'elle. Fin : [`Action::Identite`] ;
    /// [`Erreur::Finie`] : jetable arrivée à sa fin, elle part ([`Action::Depart`]).
    OuvrirIdentite {
        demande: u64,
        id: IdIdentite,
        appareil: Option<Secret>,
        enregistrements: Vec<Enregistrement>,
    },
    /// Suppression d'une identité ajoutée, elle seule ; `appareil` et `enregistrements` : ce que
    /// l'appareil garde d'elle, si elle n'est pas ouverte. Fin : [`Action::Identite`], dès que
    /// tout est effacé de l'appareil ; le coffre, le serveur et ses contacts suivent, au retour
    /// du réseau s'il le faut.
    SupprimerIdentite {
        demande: u64,
        id: IdIdentite,
        appareil: Option<Secret>,
        enregistrements: Vec<Enregistrement>,
    },
    /// Réponse à [`Action::Depart`].
    DepartRange { ecriture: u64, ok: bool },
    /// Identité ajoutée mise hors ligne ou remise en ligne (D42-141). Hors ligne, elle se ferme :
    /// ni connexion, ni relève, ni appel ; [`Evenement::OuvrirIdentite`] renouvelle alors sa clé de
    /// demandes (chaque semaine, sinon le serveur finit par l'effacer), sans l'ouvrir. Remise en
    /// ligne : à ouvrir. Fin : [`Action::CoffreModifie`].
    HorsLigne {
        demande: u64,
        id: IdIdentite,
        oui: bool,
    },
    /// « + 7 jours » pour une jetable du coffre, ouverte ou non, [`PROLONGATIONS_MAX`] fois au plus (D42-299). Le
    /// serveur d'abord, le coffre ensuite ; sans réponse, la même demande reprend. Fin : [`Action::CoffreModifie`].
    ProlongerIdentite { demande: u64, id: IdIdentite },
    /// Événement d'une identité ajoutée ; ignoré si elle n'est pas ouverte. Sans ce nom : la
    /// première identité, ou ce que toutes partagent (coffre, jetons, « Débloquer »).
    De {
        id: IdIdentite,
        evenement: Box<Evenement>,
    },
    /// « Se déconnecter » : conversations fermées, identités lâchées.
    Fermer,
}

/// Réponse HTTP rendue par l'app.
pub struct Recue {
    pub statut: u16,
    pub corps: Vec<u8>,
}

impl Recue {
    pub(crate) fn http(&self, cx: &Cx) -> ReponseHttp<'_> {
        ReponseHttp {
            statut: self.statut,
            date_ms: Some(cx.maintenant),
            corps: &self.corps,
        }
    }
}

pub enum Action {
    /// Envoyer la requête, puis répondre [`Evenement::Reponse`].
    Requete {
        requete: u64,
        quoi: Requete,
    },
    /// Coffre privé : `Lire` (réponse [`Evenement::CoffreLu`]), `Sceller` ([`Evenement::CoffreEcrit`])
    /// ou `Retenir` ([`Evenement::CoffreRetenu`]) ; jamais `Fait`. Le JSON est SECRET.
    Coffre(coffres::Action),
    /// Fin d'un [`Evenement::Debloquer`], [`Evenement::Quitter`], [`Evenement::MasquerVu`],
    /// [`Evenement::Categories`], [`Evenement::Reconnaitre`] ou [`Evenement::PerdreBouclier`].
    CoffreModifie {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    /// Fin d'un [`Evenement::RelireCoffre`].
    CoffreRelu {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    /// Écrire l'enregistrement de l'appareil (JSON, SECRET, dans un tampon effacé), puis répondre
    /// [`Evenement::AppareilRange`].
    Appareil {
        ecriture: u64,
        octets: Secret,
    },
    /// Garder la réserve de jetons à la place de la précédente (JSON, dans un tampon effacé ;
    /// chiffrée par l'app comme l'enregistrement de l'appareil, effacée par « Se déconnecter »),
    /// puis répondre [`Evenement::JetonsRanges`]. Un jeton en est retiré avant d'être présenté.
    Jetons {
        ecriture: u64,
        octets: Secret,
    },
    /// Fin d'un [`Evenement::Inscrire`].
    Reponse {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    /// Fin d'un [`Evenement::Chercher`], d'un [`Evenement::ChercherQr`] ou d'un [`Evenement::ChercherLien`].
    Trouve {
        demande: u64,
        resultat: Result<Option<Resultat>, Erreur>,
    },
    /// Fin d'un [`Evenement::Suggerer`] ; `None` : remplacée par une frappe plus récente.
    Suggestions {
        demande: u64,
        resultat: Result<Option<Vec<String>>, Erreur>,
    },
    /// Fin d'un [`Evenement::AfficherQr`] : invitation « shg1: », SECRET.
    Qr {
        demande: u64,
        resultat: Result<Zeroizing<String>, Erreur>,
    },
    /// Fin d'un [`Evenement::CreerLien`] : les 22 caractères à mettre après le « # » de l'adresse, SECRET.
    Lien {
        demande: u64,
        resultat: Result<Zeroizing<String>, Erreur>,
    },
    /// Fin d'un [`Evenement::EtatLien`] : jusqu'à quand le dernier lien vaut (s) ; `None` : aucun.
    EtatLien {
        demande: u64,
        resultat: Result<Option<u64>, Erreur>,
    },
    /// Photo d'une demande acceptée, pour la discussion ([`crate::discussions::Evenement::Vignette`]).
    Vignette {
        ik: Ik,
        vignette: Vec<u8>,
    },
    /// Fin d'un [`Evenement::Relever`].
    Relevees {
        demande: u64,
        resultat: Result<Vec<DemandeRecue>, Erreur>,
    },
    /// Fin d'un [`Evenement::Accepter`], [`Evenement::Refuser`] ou [`Evenement::Bloquer`].
    Tranchee {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    /// Fin d'un [`Evenement::Demander`], [`Evenement::Signaler`], [`Evenement::LireLimite`] ou
    /// [`Evenement::Contester`].
    Demandee {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    Moment(moments::Action),
    /// Photos gardées pour le signalement de `ik` : les envoyer, puis les effacer, même sans réponse.
    /// `PUT /api/reports/photos/<0, 1, 2>`, `Authorization: Bearer jeton`, `application/octet-stream`, sur
    /// une connexion à part, sans session ni cookie. Sans jeton : les effacer.
    Photos {
        ik: Ik,
        jeton: Option<String>,
    },
    /// Envoyer [`Evenement::Heure`] à `a` (horloge monotone) ; en plus du réveil des
    /// conversations, sans le remplacer.
    Reveiller {
        a: u64,
    },
    Conversations(conversations::Action),
    /// D'un seul bloc : effacer tout ce que l'appareil garde de l'identité (enregistrement,
    /// conversations, discussions, pièces) et ranger la note `octets` à la place (SECRET ; aucune :
    /// effacer aussi la note), puis répondre [`Evenement::DepartRange`]. Elle quitte l'écran.
    Depart {
        ecriture: u64,
        octets: Option<Secret>,
    },
    /// Fin d'un [`Evenement::CreerIdentite`], d'un [`Evenement::OuvrirIdentite`] ou d'un
    /// [`Evenement::SupprimerIdentite`].
    Identite {
        demande: u64,
        resultat: Result<IdIdentite, Erreur>,
    },
    /// Action d'une identité ajoutée, à répondre par [`Evenement::De`]. Ses requêtes partent par un
    /// client HTTP à elle, sans connexion ni ticket TLS partagés.
    De {
        id: IdIdentite,
        action: Box<Action>,
    },
}

/// Recherches et jetons : une tâche à la fois, dans l'ordre.
enum Tache {
    Chercher {
        pseudo: String,
        /// `ik` exigée.
        membre: Option<Ik>,
    },
    /// Début de pseudo, en minuscules.
    Suggerer(String),
    Invitation {
        ik: Ik,
        boite: [u8; 16],
        secret: Zeroizing<[u8; 16]>,
    },
    /// Secret d'un lien reçu.
    Lien(Zeroizing<[u8; 16]>),
    /// Jeton `demande` attendu par les conversations (création d'une boîte).
    Jeton,
    /// KeyPackage du compte d'une fiche, pris par sa boîte ; même `ik` exigée.
    Kp {
        ik: Ik,
        boite: [u8; 16],
        pseudo: String,
    },
    /// Demande scellée déposée dans la boîte de demandes.
    Depot {
        boite: [u8; 16],
        demande: Vec<u8>,
    },
    Signaler(Signale),
    /// Moments publics de `ik`.
    Moments(Ik),
    SignalerMoment(moments::IdMoment, Motif),
}

impl Tache {
    /// Jetons que la tâche dépense.
    fn sorte(&self) -> Sorte {
        match self {
            Tache::Chercher { .. } | Tache::Suggerer(_) | Tache::Moments(_) => Sorte::Recherche,
            Tache::Signaler(_) | Tache::SignalerMoment(..) => Sorte::Signalement,
            _ => Sorte::Demande,
        }
    }
}

/// Ce que la tâche en cours attend.
enum Attente {
    Rien,
    Jeton(u64),
    Fenetre(u64),
    Requete(u64),
}

struct Recherche {
    demande: u64,
    tache: Tache,
    attente: Attente,
    /// Fenêtre échue ou épuisée déjà rouverte une fois pour cette tâche.
    rouverte: bool,
}

enum Issue {
    Trouve(Option<Resultat>),
    Suggestions(Vec<String>),
    Moments(Vec<moments::MomentVu>),
    Jeton(Vec<u8>),
    Kp(Vec<u8>),
    /// Jeton d'envoi des photos.
    Signale(Option<String>),
    Rien,
}

/// Que faire des photos de ce signalement, parti ou oublié.
fn photos(s: &Signale, parti: Option<Issue>, out: &mut Vec<Action>) {
    if s.photos > 0 {
        let jeton = match parti {
            Some(Issue::Signale(j)) => j,
            _ => None,
        };
        out.push(Action::Photos { ik: s.ik, jeton });
    }
}

/// Demande de contact en cours d'envoi.
struct Envoi {
    demande: u64,
    /// Numéro de la création, chez les conversations.
    interne: u64,
    a: Resultat,
    message: String,
    /// Demande scellée, une fois la conversation créée.
    scellee: Vec<u8>,
}

/// Changement de l'enregistrement de l'appareil, appliqué à l'écriture.
enum Mutation {
    /// Identité gardée avec ses KeyPackages, avant leur publication.
    Garder(Secret, Vec<Vec<u8>>),
    KpsPublies,
    Blocages(Vec<Blocage>),
    /// Liste des signalements à envoyer (jointe à toute écriture).
    Signalements,
    /// Décision prise : empreinte gardée, une décision de plus ; identité réécrite s'il ne reste
    /// aucune demande en attente ; `neufs` : KeyPackages renouvelés, à publier.
    Decision {
        empreinte: [u8; 32],
        identite: Option<Secret>,
        neufs: Option<Vec<Vec<u8>>>,
    },
}

enum Suite {
    Inscription,
    /// Écriture de `blocages` demandée par les conversations.
    Blocages(u64),
    Decision,
    /// KeyPackages renouvelés publiés.
    KpsDecision,
    /// Signalement gardé : la demande `n` est tranchée.
    Trancher {
        demande: u64,
        n: u64,
        choix: demandes::Choix,
    },
    Rien,
}

enum Etape {
    /// Lecture ou écriture du coffre attendue.
    Coffre(u64),
    /// Jeton de l'écriture d'une identité ajoutée.
    Jeton(u64),
    Entree(u64),
    /// Clé de l'annuaire attendue, pour vérifier cette entrée, et sa fin.
    Cle(u64, Lue),
    /// Écriture de l'enregistrement de l'appareil attendue.
    Appareil,
    Kps(u64),
}

/// Entrée écrite par le serveur : elle, l'âge de l'identité, et la fin d'une jetable.
type Lue = (Vec<u8>, Option<Vec<u8>>, Option<u64>);

/// Après une écriture du coffre.
#[derive(Clone, Copy)]
enum Puis {
    Debut,
    /// Demande de contact : coffre relu, entrée à joindre.
    Envoi,
    Trousseau,
    Entree,
    Identite,
    Garder,
}

struct Inscription {
    demande: u64,
    niveau: Niveau,
    /// Jour de l'appareil (jours depuis 1970, UTC) : âge des clés de demandes.
    auj: u32,
    etape: Etape,
    puis: Puis,
    /// Identité d'appareil neuve ou reprise du coffre, à garder avec ses KeyPackages.
    neuve: Option<IdentiteCompte>,
    /// Entrée réécrite pour la demande en cours d'envoi : rien d'autre, ni identité ni
    /// KeyPackages.
    pour_envoi: bool,
}

const INTERDITS_MAX: usize = 500;
const RELEVE_MS: u64 = 10_000;
/// Signalements gardés en attendant leur envoi, et pour combien de jours.
const SIGNALES_MAX: usize = 10;
const SIGNALE_JOURS: u32 = 7;
/// Attente avant d'envoyer un signalement, plus jusqu'à 4 min 22 s tirées au hasard : le serveur ne le voit
/// pas au moment où la boîte de la même personne se ferme. Puis entre deux essais.
const SIGNALER_MS: u64 = 60_000;
const RESIGNALER_MS: u64 = 3_600_000;

/// Vie d'une identité jetable, et ce qu'ajoute chaque prolongation, en jours ; le serveur tient les deux.
const JETABLE_JOURS: u64 = 7;
pub const PROLONGATIONS_MAX: u8 = 1;

/// Contacts du compte : ce que ses identités partagent, et ses identités.
pub struct Contacts {
    commun: Commun,
    premiere: Identite,
    ajoutees: Vec<Identite>,
    departs: Vec<Depart>,
    verification: Option<Verification>,
    /// Fin pour laquelle un réveil est demandé.
    prochaine_fin: Option<u64>,
    /// Identités en cours d'écriture au coffre : numéro ici, demande.
    creations: Vec<(u64, u64, Box<Ajoutee>)>,
    /// Prolongations envoyées au serveur : requête, demande, identité, fois.
    prolongations: Vec<(u64, u64, IdIdentite, u8)>,
    /// Relectures du coffre demandées par l'app : numéro ici, demande.
    relectures: Vec<(u64, u64)>,
    /// Déblocages et départs demandés par l'app : numéro ici, demande.
    modifications: Vec<(u64, u64)>,
}

/// Identité qui finit : ses conversations sont relues avant de sceller ses messages `fin`, tant que
/// le serveur répond, [`RELEVE_MS`] au plus.
struct Sortie {
    limite: u64,
    /// Pas ouverte par l'app : ses messages n'ont pas de discussion où arriver.
    muette: bool,
    demandes: Vec<u64>,
}

/// Ce qui est propre à une identité : annuaire, conversations, recherches, demandes.
struct Identite {
    /// Rien : la première.
    soi: Option<IdIdentite>,
    /// Jeton « identité » de sa création, gardé jusqu'à la réponse : jamais présenté pour une autre.
    jeton: Option<Vec<u8>>,
    /// Numéro de version du coffre que les conversations connaissent.
    version: u64,
    appareil: Appareil,
    pseudo: String,
    compte: String,
    enregistrements: Vec<Enregistrement>,
    id: Option<IdentiteCompte>,
    conversations: Option<Conversations>,
    inscription: Option<Inscription>,
    /// Une écriture de l'enregistrement de l'appareil à la fois, dans l'ordre.
    mutations: VecDeque<(Mutation, Suite)>,
    ecriture: Option<(u64, Appareil, Suite)>,
    ferme: bool,
    sortie: Option<Sortie>,
    /// Fenêtre de recherche en cours, partagée par la frappe.
    fenetre: Option<[u8; 16]>,
    recherche: Option<Recherche>,
    taches: VecDeque<(u64, Tache)>,
    /// Dernière frappe en attente : demande, début, échéance.
    frappe: Option<(u64, String, u64)>,
    envoi: Option<Envoi>,
    demandes: demandes::Etat,
    /// Écritures du coffre demandées par les conversations : numéro ici, numéro chez elles.
    ecritures_conv: Vec<(u64, u64)>,
    limite: Option<Limite>,
    /// Lecture ou contestation du blocage : requête, demande, contestation.
    sur_limite: Option<(u64, u64, bool)>,
    moments: moments::Etat,
    /// À envoyer ; joints à toute écriture de l'appareil.
    signalements: Vec<Signale>,
    /// Heure (monotone) du prochain envoi.
    signaler_a: Option<u64>,
}

/// Début de pseudo que le serveur accepte : 3 à 24 caractères permis, en minuscules.
fn debut_valide(debut: &str) -> bool {
    pseudo_nouveau(debut).is_ok_and(|p| p == debut)
}

/// Identité exportée `e`, si elle est celle de l'`ik`.
fn importer(e: &[u8], ik: &Ik) -> Option<IdentiteCompte> {
    let x = IdentiteCompte::importer(e).ok()?;
    (x.certificat().ik() == ik).then_some(x)
}

impl Contacts {
    pub fn ouvrir(o: Ouverture) -> Self {
        Self {
            ajoutees: Vec::new(),
            prochaine_fin: None,
            departs: (o.departs.iter())
                .map(|(id, note)| Depart::repris(*id, note))
                .collect(),
            verification: None,
            creations: Vec::new(),
            prolongations: Vec::new(),
            premiere: Identite::nouvelle(
                None,
                o.coffre.version(),
                o.appareil,
                o.pseudo,
                o.compte,
                o.enregistrements,
            ),
            commun: Commun::ouvrir(o.coffre, o.hote, o.jetons),
            relectures: Vec::new(),
            modifications: Vec::new(),
        }
    }

    /// Coffre privé tel qu'il a été lu ou écrit en dernier (contacts, bloqués, `bloque_par` :
    /// « Tu as été bloqué ») ; rien avant la première lecture. SECRET.
    pub fn prive(&self) -> Option<&Prive> {
        self.commun.prive()
    }

    /// [`Self::prive`], ou ce que l'appareil garde, à montrer seulement.
    pub(crate) fn prive_garde(&self) -> Option<&Prive> {
        self.commun.prive_garde()
    }

    /// Conversations du compte, une fois l'inscription faite.
    pub fn conversations(&self) -> Option<&Conversations> {
        self.premiere.conversations.as_ref()
    }

    /// Demandes d'entrée du canal `ik` : empreinte du jeton (pour [`canaux::Geste`]), compte, photo et nom, vide si
    /// l'annuaire ne l'a pas signé pour ce compte.
    pub fn demandes_canal(&self, soi: Option<IdIdentite>, ik: &Ik) -> Vec<DemandeCanal<'_>> {
        let m = soi.map_or_else(|| self.conversations(), |id| self.conversations_de(id));
        let l = m.map_or(Vec::new(), |m| m.canaux().demandes(ik));
        let vue = |d: &shhdrop_salon::DemandeCanal| {
            let cle = self.commun.cle_serveur?;
            let e = lire_entree_signee(&d.entree_signee, &cle).ok()?;
            (e.ik == d.fiche.ik).then_some(e.pseudo)
        };
        let l = l.into_iter().map(|d| DemandeCanal {
            l: d.fiche.l,
            ik: d.fiche.ik,
            pseudo: vue(d).unwrap_or_default(),
            vignette: d.vignette.as_deref(),
            lien: None,
        });
        l.collect()
    }

    /// Demandes d'entrée du groupe `ik`, pour [`liens::Evenement::Repondre`] : même vue que celles d'un canal.
    pub fn demandes_groupe(&self, soi: Option<IdIdentite>, ik: &Ik) -> Vec<DemandeCanal<'_>> {
        let m = soi.map_or_else(|| self.conversations(), |id| self.conversations_de(id));
        let nom = |d: &shhdrop_salon::DemandeGroupe| {
            let cle = self.commun.cle_serveur?;
            nom_de_l_entree(self.commun.maintenant, &d.entree_signee, &cle, &d.ik)
        };
        let l = m.into_iter().flat_map(|m| m.demandes_groupe(ik));
        let l = l.map(|(l, (d, lien))| DemandeCanal {
            l: *l,
            ik: d.ik,
            pseudo: nom(d).unwrap_or_default(),
            vignette: d.vignette.as_deref(),
            lien: Some(&**lien),
        });
        l.collect()
    }

    /// Conversations d'une identité ajoutée ouverte.
    pub fn conversations_de(&self, id: IdIdentite) -> Option<&Conversations> {
        let x = self.ajoutees.iter().find(|x| x.soi == Some(id));
        x?.conversations.as_ref()
    }

    /// Blocage d'une identité, tel que lu en dernier par [`Evenement::LireLimite`] ; rien : aucun, ou pas lu.
    pub fn limite(&self, id: Option<IdIdentite>) -> Option<&Limite> {
        let l = std::iter::once(&self.premiere).chain(&self.ajoutees);
        l.into_iter().find(|x| x.soi == id)?.limite.as_ref()
    }

    /// Code de sécurité avec un contact (60 chiffres), le même des deux côtés.
    pub fn code_securite(&self, ik: &Ik) -> Result<String, Erreur> {
        let nous = mon_ik(&self.commun, None)?;
        if nous == *ik {
            return Err(Erreur::MemeCompte);
        }
        Ok(code_securite(&nous, ik))
    }

    pub fn traiter(&mut self, cx: &Cx, e: Evenement) -> Vec<Action> {
        let (mut out, mut actions) = (Vec::new(), Vec::new());
        self.commun.jour = u32::try_from(cx.maintenant / JOUR_MS).unwrap_or(u32::MAX);
        self.commun.maintenant = cx.maintenant;
        let mut reste = vec![e];
        while let Some(e) = reste.pop() {
            for e in self.commun.entrer(cx, e, &mut out) {
                self.donner(cx, None, e, &mut actions);
            }
            reste.append(&mut self.commun.repartis);
        }
        while let Some(f) = self.commun.finis.pop_front() {
            match f {
                Fini::Coffre(n, r) => self.coffre_fait(cx, n, r, &mut actions),
                Fini::Jeton(n, r) => self.chacune(&mut actions, |moi, commun, out| {
                    moi.jeton_rendu(commun, cx, n, r.clone(), out)
                }),
            }
        }
        self.echoir(cx, &mut actions);
        self.reprendre(cx, &mut actions);
        self.commun.sortir(cx, actions, &mut out);
        while let Some((soi, n, r)) = self.commun.places.pop_front() {
            let mut actions = Vec::new();
            match self.ajoutees.iter().position(|x| x.soi == soi) {
                Some(i) => self.avec(i, &mut actions, |moi, commun, out| {
                    moi.place_rendue(commun, n, r, out)
                }),
                None if soi.is_none() => {
                    let moi = &mut self.premiere;
                    moi.place_rendue(&mut self.commun, n, r, &mut actions);
                }
                None => {}
            }
            self.commun.sortir(cx, actions, &mut out);
        }
        out
    }

    /// `id` : identité ajoutée visée ; aucune : la première, ou ce que toutes partagent.
    fn donner(&mut self, cx: &Cx, id: Option<IdIdentite>, e: Evenement, out: &mut Vec<Action>) {
        let commun = &mut self.commun;
        match e {
            Evenement::De { id, evenement } => self.donner(cx, Some(id), *evenement, out),
            Evenement::CreerIdentite {
                demande,
                pseudo,
                nom,
                jours,
                niveau,
            } => {
                let jeu = Jeu {
                    niveau: Some(niveau),
                    ..Jeu::default()
                };
                if let Err(e) = self.creer_identite(cx, demande, pseudo, nom, jours, jeu, out) {
                    let resultat = Err(e);
                    out.push(Action::Identite { demande, resultat });
                }
            }
            Evenement::OuvrirIdentite {
                demande,
                id,
                appareil,
                enregistrements,
            } => self.ouvrir_identite(cx, demande, id, appareil, enregistrements, out),
            Evenement::SupprimerIdentite {
                demande,
                id,
                appareil,
                enregistrements,
            } => self.supprimer_identite(cx, demande, id, appareil, enregistrements, out),
            Evenement::Vignettes(v) => {
                if commun.vignettes.as_ref() != Some(&v) {
                    commun.vignettes = Some(v);
                    self.chacune(out, |moi, commun, out| moi.montrer_photo(commun, cx, out));
                }
            }
            Evenement::Heure => {
                self.departs(out, |d, commun, out| d.heure(commun, cx, out));
                self.chacune(out, |moi, commun, out| moi.heure(commun, cx, out));
                self.commun.heure(cx, out);
            }
            Evenement::Reponse { requete, reponse } if commun.attend(requete) => {
                commun.reponse(cx, requete, reponse.as_ref(), out);
            }
            Evenement::Reponse { requete, reponse }
                if self.prolongations.iter().any(|x| x.0 == requete) =>
            {
                let i = self.prolongations.iter().position(|x| x.0 == requete);
                let (_, demande, id, fois) = self.prolongations.remove(i.unwrap_or_default());
                let r = reponse.as_ref().ok_or(Erreur::Reseau);
                match r.and_then(|r| annuaire::lire_rien(&r.http(cx)).map_err(Erreur::Annuaire)) {
                    Ok(()) => self.modifier(Some(id), demande, Ecriture::Prolongee(fois), out),
                    Err(e) => out.push(Action::CoffreModifie {
                        demande,
                        resultat: Err(e),
                    }),
                }
            }
            Evenement::ProlongerIdentite { demande, id } => {
                if let Err(e) = self.prolonger(cx, demande, id, out) {
                    out.push(Action::CoffreModifie {
                        demande,
                        resultat: Err(e),
                    });
                }
            }
            Evenement::CoffreLu { requete, resultat } => {
                commun.au_coffre(coffres::Evenement::Lu { requete, resultat }, out)
            }
            Evenement::CoffreEcrit { requete, resultat } => {
                let e = coffres::Evenement::Ecrit { requete, resultat };
                commun.au_coffre(e, out)
            }
            Evenement::CoffreRetenu { rangement, ok } => {
                let e = coffres::Evenement::Retenu { rangement, ok };
                commun.au_coffre(e, out)
            }
            Evenement::RelireCoffre { demande } => {
                self.relectures.push((commun.relire(out), demande));
            }
            Evenement::Debloquer { demande, ik } => {
                self.modifier(id, demande, Ecriture::Deblocage { ik }, out)
            }
            Evenement::Quitter { demande, ik } => {
                self.modifier(id, demande, Ecriture::Depart { ik }, out)
            }
            Evenement::MasquerVu { demande, oui } => {
                self.modifier(id, demande, Ecriture::VuMasque(oui), out)
            }
            Evenement::Categories { demande, geste } => {
                self.modifier(id, demande, Ecriture::Categories(geste), out)
            }
            Evenement::NommerLien { demande, nom } => {
                let heure = u32::try_from(cx.maintenant / HEURE_MS).unwrap_or(u32::MAX);
                self.modifier(id, demande, Ecriture::NomLien(nom, heure), out)
            }
            Evenement::Reconnaitre { demande, reconnue } => {
                let ik = *reconnue.ik();
                let reconnue = Some(reconnue);
                self.modifier(id, demande, Ecriture::Bouclier { ik, reconnue }, out)
            }
            Evenement::Ajouter { demande, ik } => {
                self.modifier(id, demande, Ecriture::Ajout { ik }, out)
            }
            Evenement::PerdreBouclier { demande, ik } => {
                let reconnue = None;
                self.modifier(id, demande, Ecriture::Bouclier { ik, reconnue }, out)
            }
            Evenement::HorsLigne { demande, id, oui } => {
                self.modifier(Some(id), demande, Ecriture::HorsLigne(oui), out)
            }
            Evenement::JetonsRanges { ecriture, ok } => commun.jetons_ranges(cx, ecriture, ok, out),
            Evenement::Fermer => {
                self.chacune(out, |moi, commun, out| moi.fermer(commun, cx, out));
                for (_, demande, _) in self.creations.drain(..) {
                    let resultat = Err(Erreur::Ferme);
                    out.push(Action::Identite { demande, resultat });
                }
                for (_, demande, ..) in self.prolongations.drain(..) {
                    let resultat = Err(Erreur::Ferme);
                    out.push(Action::CoffreModifie { demande, resultat });
                }
                self.ajoutees.clear();
                self.departs(out, |d, _, out| d.fermer(cx, out));
                self.departs.clear();
                self.verifiee(cx, Err(Erreur::Ferme), out);
                self.commun.fermer(out);
            }
            e @ Evenement::Demander { .. } => self.demander(cx, id, e, Vec::new(), out),
            Evenement::Conversations(e)
                if self.verification.as_ref().is_some_and(|v| Some(v.id) == id) =>
            {
                let fin = self.pour_verification(out, |v, out| v.conversations(cx, e, out));
                if let Some(r) = fin.flatten() {
                    self.verifiee(cx, r, out);
                }
            }
            e => self.a_l_identite(cx, id, e, out),
        }
    }

    fn a_l_identite(
        &mut self,
        cx: &Cx,
        id: Option<IdIdentite>,
        e: Evenement,
        out: &mut Vec<Action>,
    ) {
        let commun = &mut self.commun;
        let moi = |x: &Identite| x.soi == id;
        let depart = self.departs.iter().position(|d| Some(d.id) == id);
        if let Some(i) = depart {
            self.au_depart(cx, i, e, out);
        } else if id.is_none() {
            use conversations::Evenement as C;
            let revenu = matches!(
                e,
                Evenement::Conversations(C::ReseauRevenu | C::PremierPlan)
            );
            self.premiere.donner(commun, cx, e, out);
            if revenu {
                self.departs(out, |d, commun, out| d.reseau_revenu(commun, cx, out));
            }
        } else if let Some(i) = self.ajoutees.iter().position(moi) {
            self.avec(i, out, |moi, commun, out| moi.donner(commun, cx, e, out));
        }
    }

    /// `f` pour l'identité ajoutée de rang `i` ; ses actions sortent à son nom.
    fn avec(
        &mut self,
        i: usize,
        out: &mut Vec<Action>,
        f: impl FnOnce(&mut Identite, &mut Commun, &mut Vec<Action>),
    ) {
        let mut actions = Vec::new();
        let moi = &mut self.ajoutees[i];
        let Some(id) = moi.soi else {
            return;
        };
        f(moi, &mut self.commun, &mut actions);
        self.au_nom(id, actions, out);
    }

    /// Actions de l'identité `id` ; celles du coffre et des jetons sont à toutes.
    fn au_nom(&mut self, id: IdIdentite, actions: Vec<Action>, out: &mut Vec<Action>) {
        for a in actions {
            match a {
                Action::Coffre(_) | Action::Jetons { .. } | Action::Reveiller { .. } => out.push(a),
                Action::Requete { requete, .. } if self.commun.attend(requete) => out.push(a),
                Action::Reponse { demande, resultat } => self.inscrite(id, demande, resultat, out),
                a => out.push(Action::De {
                    id,
                    action: Box::new(a),
                }),
            }
        }
    }

    /// `f` pour la première, puis pour chaque identité ajoutée ouverte.
    fn chacune(
        &mut self,
        out: &mut Vec<Action>,
        f: impl Fn(&mut Identite, &mut Commun, &mut Vec<Action>),
    ) {
        f(&mut self.premiere, &mut self.commun, out);
        // De la dernière à la première : une création refusée quitte la liste.
        for i in (0..self.ajoutees.len()).rev() {
            self.avec(i, out, &f);
        }
    }

    // ------------------------------------------------------------ demande et blocage

    /// Demande `e` au nom de `pour`. Une autre identité a peut-être appris, ou va apprendre, que
    /// ce compte l'a bloquée : ses discussions avec lui sont mises à jour d'abord.
    fn demander(
        &mut self,
        cx: &Cx,
        pour: Option<IdIdentite>,
        e: Evenement,
        faites: Vec<IdIdentite>,
        out: &mut Vec<Action>,
    ) {
        let Evenement::Demander { demande, a, .. } = &e else {
            return;
        };
        let demande = *demande;
        let r = match self.a_verifier(pour, &a.fiche.ik, &faites) {
            Ok(None) => return self.a_l_identite(cx, pour, e, out),
            Ok(Some(_)) if self.verification.is_some() => Err(Erreur::EnCours),
            Ok(Some(cible)) => {
                let (id, mut actions) = (cible.0, Vec::new());
                let v = Verification::nouvelle(cx, cible, (pour, e), faites, &mut actions);
                self.au_nom(id, actions, out);
                v.map(|v| self.verification = Some(v))
            }
            Err(e) => Err(e),
        };
        if let Err(e) = r {
            self.refuser(pour, demande, e, out);
        }
    }

    /// Discussion d'une identité hors ligne avec `ik`, à vérifier. En ligne, elle doit être à jour.
    fn a_verifier(
        &self,
        pour: Option<IdIdentite>,
        ik: &Ik,
        faites: &[IdIdentite],
    ) -> Result<Option<verification::Cible>, Erreur> {
        let (Some(p), Some(m)) = (self.prive(), self.conversations_en(pour)) else {
            return Ok(None);
        };
        // Refusée de toute façon.
        if m.avec(ik) || p.interdits.contains(ik) || p.bloques.contains(ik) {
            return Ok(None);
        }
        let mut cible = None;
        let ajoutees = p.identites.iter().map(|a| Some(a.id));
        for soi in ajoutees.chain([None]).filter(|soi| *soi != pour) {
            let l = p.jeu(soi).map_or(&[][..], |j| &j.conversations);
            let Some(c) = l.iter().find(|c| c.ik == *ik) else {
                continue;
            };
            match soi.filter(|id| self.commun.hors_ligne(Some(*id))) {
                Some(id) if faites.contains(&id) || self.en_depart(id) => {}
                Some(id) => cible = Some((id, *ik, c.s_conv.clone())),
                None if self.conversations_en(soi).is_some_and(|m| m.suivie(ik)) => {}
                None => return Err(Erreur::Reseau),
            }
        }
        Ok(cible)
    }

    fn conversations_en(&self, soi: Option<IdIdentite>) -> Option<&Conversations> {
        soi.map_or_else(|| self.conversations(), |id| self.conversations_de(id))
    }

    fn pour_verification<R>(
        &mut self,
        out: &mut Vec<Action>,
        f: impl FnOnce(&mut Verification, &mut Vec<Action>) -> R,
    ) -> Option<R> {
        let mut actions = Vec::new();
        let v = self.verification.as_mut()?;
        let id = v.id;
        let r = f(v, &mut actions);
        self.au_nom(id, actions, out);
        Some(r)
    }

    /// Fin de la vérification : `Ok(vrai)`, la boîte est fermée ; sinon la demande reprend.
    fn verifiee(&mut self, cx: &Cx, r: Result<bool, Erreur>, out: &mut Vec<Action>) {
        self.pour_verification(out, |v, out| v.fermer(cx, out));
        let Some(mut v) = self.verification.take() else {
            return;
        };
        let e = match r {
            Ok(false) => {
                v.faites.push(v.id);
                return self.demander(cx, v.pour, v.demande, v.faites, out);
            }
            Ok(true) => {
                let s_conv = Some(v.s_conv);
                let quoi = conversations::Coffre::Bloque { ik: v.ik, s_conv };
                let quoi = Ecriture::Conversations(quoi, self.commun.jour);
                self.commun.ecrire(Some(v.id), quoi, out);
                Erreur::BloquePar
            }
            Err(e) => e,
        };
        if let Evenement::Demander { demande, .. } = v.demande {
            self.refuser(v.pour, demande, e, out);
        }
    }

    /// Délai passé, identité qui demande fermée, ou identité vérifiée remise en ligne ou partie.
    fn reprendre(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let Some(v) = &self.verification else {
            return;
        };
        if v.trop_longue(cx) {
            self.verifiee(cx, Err(Erreur::Reseau), out);
        } else if self.conversations_en(v.pour).is_none() {
            self.verifiee(cx, Err(Erreur::Ferme), out);
        } else if !self.commun.hors_ligne(Some(v.id)) || self.en_depart(v.id) {
            self.pour_verification(out, |v, out| v.fermer(cx, out));
            if let Some(v) = self.verification.take() {
                self.demander(cx, v.pour, v.demande, v.faites, out);
            }
        }
    }

    fn refuser(
        &mut self,
        pour: Option<IdIdentite>,
        demande: u64,
        e: Erreur,
        out: &mut Vec<Action>,
    ) {
        let resultat = Err(e);
        let a = Action::Demandee { demande, resultat };
        match pour {
            Some(id) => self.au_nom(id, vec![a], out),
            None => out.push(a),
        }
    }

    // ------------------------------------------------------------ départs

    fn en_depart(&self, id: IdIdentite) -> bool {
        let sort = |x: &Identite| x.soi == Some(id) && x.sortie.is_some();
        self.departs.iter().any(|d| d.id == id) || self.ajoutees.iter().any(sort)
    }

    /// `f` pour chaque départ.
    fn departs(
        &mut self,
        out: &mut Vec<Action>,
        f: impl Fn(&mut Depart, &mut Commun, &mut Vec<Action>),
    ) {
        for i in 0..self.departs.len() {
            self.pour_depart(i, out, &f);
        }
    }

    fn pour_depart<R>(
        &mut self,
        i: usize,
        out: &mut Vec<Action>,
        f: impl FnOnce(&mut Depart, &mut Commun, &mut Vec<Action>) -> R,
    ) -> R {
        let mut actions = Vec::new();
        let d = &mut self.departs[i];
        let id = d.id;
        let r = f(d, &mut self.commun, &mut actions);
        self.au_nom(id, actions, out);
        r
    }

    fn au_depart(&mut self, cx: &Cx, i: usize, e: Evenement, out: &mut Vec<Action>) {
        match e {
            Evenement::DepartRange { ecriture, ok } => {
                let fini = self.pour_depart(i, out, |d, commun, out| {
                    d.note_faite(commun, cx, ecriture, ok, out)
                });
                let d = &mut self.departs[i];
                if d.note_rangee() {
                    for demande in std::mem::take(&mut d.demandes) {
                        let resultat = Ok(d.id);
                        out.push(Action::Identite { demande, resultat });
                    }
                }
                if fini {
                    self.departs.remove(i);
                }
            }
            Evenement::Reponse { requete, reponse } => {
                self.pour_depart(i, out, |d, commun, out| {
                    d.reponse(commun, cx, requete, reponse.as_ref(), out)
                })
            }
            Evenement::Conversations(e) => {
                self.pour_depart(i, out, |d, commun, out| d.conversations(commun, cx, e, out))
            }
            _ => {}
        }
    }

    /// Jetables ouvertes arrivées à leur fin ; réveil à la prochaine.
    fn echoir(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        for i in (0..self.ajoutees.len()).rev() {
            let x = &self.ajoutees[i];
            let part = |id: &IdIdentite| x.sortie.is_some() || self.finie(cx, *id);
            if let Some(id) = x.soi.filter(part) {
                self.partir(cx, id, None, Vec::new(), out);
            }
        }
        let fin = |x: &Identite| match self.commun.prive()?.ajoutee(x.soi?)?.duree {
            Duree::Jetable { fin } => Some(fin),
            Duree::Fixe => None,
        };
        let prochaine = self.ajoutees.iter().filter_map(fin).min();
        if self.prochaine_fin != prochaine {
            self.prochaine_fin = prochaine;
            let a = |fin: u64| cx.t + fin.saturating_sub(cx.maintenant);
            out.extend(prochaine.map(|fin| Action::Reveiller { a: a(fin) }));
        }
    }

    fn finie(&self, cx: &Cx, id: IdIdentite) -> bool {
        let a = self.commun.prive().and_then(|p| p.ajoutee(id));
        a.is_some_and(|a| matches!(a.duree, Duree::Jetable { fin } if fin <= cx.maintenant))
    }

    fn supprimer_identite(
        &mut self,
        cx: &Cx,
        demande: u64,
        id: IdIdentite,
        appareil: Option<Secret>,
        enregistrements: Vec<Enregistrement>,
        out: &mut Vec<Action>,
    ) {
        let refus = if self.premiere.ferme {
            Some(Erreur::Ferme)
        } else if self.commun.jeu(Some(id)).is_none() {
            Some(Erreur::IdentiteAbsente)
        } else {
            None
        };
        if let Some(e) = refus {
            let resultat = Err(e);
            return out.push(Action::Identite { demande, resultat });
        }
        if !self.en_depart(id) {
            self.partir(cx, id, appareil, enregistrements, out);
        }
        for d in self.departs.iter_mut().filter(|d| d.id == id) {
            if d.note_rangee() {
                let resultat = Ok(id);
                out.push(Action::Identite { demande, resultat });
            } else {
                d.demandes.push(demande);
            }
        }
        let x = self.ajoutees.iter_mut().find(|x| x.soi == Some(id));
        if let Some(s) = x.and_then(|x| x.sortie.as_mut()) {
            s.demandes.push(demande);
        }
    }

    /// L'identité du coffre `id` se ferme et part, une fois ses conversations relues ([`Sortie`]) ;
    /// pas ouverte : avec ce que l'appareil garde d'elle.
    fn partir(
        &mut self,
        cx: &Cx,
        id: IdIdentite,
        appareil: Option<Secret>,
        enregistrements: Vec<Enregistrement>,
        out: &mut Vec<Action>,
    ) {
        let i = self.ajoutees.iter().position(|x| x.soi == Some(id));
        let i = i.unwrap_or_else(|| {
            self.ajoutees.push(Identite::nouvelle(
                Some(id),
                self.commun.version(),
                appareil,
                String::new(),
                self.premiere.compte.clone(),
                enregistrements,
            ));
            self.ajoutees.len() - 1
        });
        if self.ajoutees[i].sortie.is_none() {
            self.avec(i, out, |moi, commun, out| moi.sortir(commun, cx, out));
        }
        if self.ajoutees[i].releve(cx) {
            return;
        }
        let mut adieux = Vec::new();
        self.avec(i, out, |moi, commun, out| {
            adieux = (moi.conversations.as_mut())
                .map_or(Vec::new(), |m| m.adieux(cx, &MessageConv::Fin));
            moi.fermer(commun, cx, out);
        });
        let sortie = self.ajoutees.remove(i).sortie;
        let boite = self.commun.jeu(Some(id)).and_then(|j| j.boite.clone());
        let demandes = sortie.map_or(Vec::new(), |s| s.demandes);
        self.departs
            .push(Depart::nouveau(id, demandes, boite, adieux));
        let i = self.departs.len() - 1;
        self.pour_depart(i, out, |d, commun, out| d.avancer(commun, cx, out));
    }

    // ------------------------------------------------------------ identités ajoutées

    #[allow(clippy::too_many_arguments)]
    fn creer_identite(
        &mut self,
        cx: &Cx,
        demande: u64,
        pseudo: String,
        nom: String,
        jours: u8,
        jeu: Jeu,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        if self.premiere.ferme {
            return Err(Erreur::Ferme);
        }
        let p = self.commun.prive().ok_or(Erreur::IdentiteAbsente)?;
        let duree = match jours {
            0 => Duree::Fixe,
            // Fin provisoire, remplacée par celle du serveur à la création.
            7 => Duree::Jetable {
                fin: cx.maintenant + JETABLE_JOURS * JOUR_MS,
            },
            _ => return Err(Erreur::IdentiteRefusee),
        };
        let mut id = [0; 8];
        id.copy_from_slice(&nouvel_id().map_err(Erreur::Moteur)?[..8]);
        let a = Ajoutee {
            id,
            duree,
            prolongee: 0,
            pseudo,
            nom,
            hors_ligne: false,
            jeu,
            inconnus: Inconnus::default(),
        };
        let fixe = duree == Duree::Fixe;
        if (p.identites.iter()).any(|x| (x.duree == Duree::Fixe) == fixe) {
            return Err(Erreur::IdentiteRefusee);
        }
        if self.commun.sans_identite() {
            return Err(Erreur::SansJeton);
        }
        let quoi = Ecriture::Creation(Box::new(a.clone()));
        let n = self.commun.ecrire(None, quoi, out);
        self.creations.push((n, demande, Box::new(a)));
        Ok(())
    }

    fn prolonger(
        &mut self,
        cx: &Cx,
        demande: u64,
        id: IdIdentite,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        if self.premiere.ferme {
            return Err(Erreur::Ferme);
        }
        let a = self.commun.prive().and_then(|p| p.ajoutee(id));
        let a = a.ok_or(Erreur::IdentiteAbsente)?;
        if self.finie(cx, id) || self.en_depart(id) {
            return Err(Erreur::Finie);
        }
        if a.duree == Duree::Fixe || a.prolongee >= PROLONGATIONS_MAX {
            return Err(Erreur::IdentiteRefusee);
        }
        if self.prolongations.iter().any(|x| x.2 == id) {
            return Err(Erreur::EnCours);
        }
        let boite = a.jeu.boite.as_ref().ok_or(Erreur::IdentiteAbsente)?;
        let fois = a.prolongee + 1;
        let quoi = annuaire::prolonger_identite(boite, fois);
        let n = self.commun.demander(quoi, out);
        self.prolongations.push((n, demande, id, fois));
        Ok(())
    }

    fn ouvrir_identite(
        &mut self,
        cx: &Cx,
        demande: u64,
        id: IdIdentite,
        appareil: Option<Secret>,
        enregistrements: Vec<Enregistrement>,
        out: &mut Vec<Action>,
    ) {
        let a = self.commun.prive().and_then(|p| p.ajoutee(id));
        let finie = self.finie(cx, id);
        let suite = match a {
            _ if self.premiere.ferme => Err(Erreur::Ferme),
            None => Err(Erreur::IdentiteAbsente),
            _ if finie || self.en_depart(id) => Err(Erreur::Finie),
            Some(a) => a
                .jeu
                .niveau
                .map(|n| (n, a.pseudo.clone()))
                .ok_or(Erreur::IdentiteAbsente),
        };
        let (niveau, pseudo) = match suite {
            Ok(x) => x,
            Err(e) => {
                if e == Erreur::Finie && !self.en_depart(id) {
                    self.partir(cx, id, appareil, enregistrements, out);
                }
                let resultat = Err(e);
                return out.push(Action::Identite { demande, resultat });
            }
        };
        let i = self.ajoutees.iter().position(|x| x.soi == Some(id));
        let i = i.unwrap_or_else(|| {
            let (version, compte) = (self.commun.version(), self.premiere.compte.clone());
            let x =
                Identite::nouvelle(Some(id), version, appareil, pseudo, compte, enregistrements);
            self.ajoutees.push(x);
            self.ajoutees.len() - 1
        });
        self.avec(i, out, |moi, commun, out| {
            moi.inscrire(commun, cx, demande, niveau, out)
        });
    }

    /// Fin de l'inscription d'une identité ajoutée ; création refusée : elle quitte le coffre.
    fn inscrite(
        &mut self,
        id: IdIdentite,
        demande: u64,
        resultat: Result<(), Erreur>,
        out: &mut Vec<Action>,
    ) {
        let creee = self.commun.jeu(Some(id)).is_none_or(|j| j.entree.is_some());
        if !creee && resultat.as_ref().is_err_and(creation_refusee) {
            self.ajoutees.retain(|x| x.soi != Some(id));
            self.commun.ecrire(Some(id), Ecriture::Retrait, out);
        }
        if resultat.is_ok() {
            // Hors ligne : renouvelée, puis fermée.
            self.ajoutees.retain(|x| !x.ferme);
        }
        let resultat = resultat.map(|()| id);
        out.push(Action::Identite { demande, resultat });
    }

    // ------------------------------------------------------------ coffre privé

    /// Écriture du coffre demandée par l'app.
    fn modifier(
        &mut self,
        id: Option<IdIdentite>,
        demande: u64,
        quoi: Ecriture,
        out: &mut Vec<Action>,
    ) {
        let n = self.commun.ecrire(id, quoi, out);
        self.modifications.push((n, demande));
    }

    fn coffre_fait(
        &mut self,
        cx: &Cx,
        n: u64,
        resultat: Result<(), Erreur>,
        out: &mut Vec<Action>,
    ) {
        // Effacées sur un autre appareil, ou mises hors ligne ; en cours d'ouverture, celles-ci
        // finissent leur renouvellement.
        for i in (0..self.ajoutees.len()).rev() {
            let x = &self.ajoutees[i];
            let ouverte = x.conversations.is_some();
            let effacee = self.commun.jeu(x.soi).is_none();
            if x.sortie.is_none() && (effacee || ouverte && self.commun.hors_ligne(x.soi)) {
                self.avec(i, out, |moi, commun, out| {
                    moi.fermer(commun, cx, out);
                    if effacee {
                        let ecriture = commun.suivant();
                        let octets = None;
                        out.push(Action::Depart { ecriture, octets });
                    }
                });
                self.ajoutees.remove(i);
            }
        }
        self.departs(out, |d, commun, out| {
            d.coffre_fait(commun, cx, n, out);
            d.avancer(commun, cx, out);
        });
        // Les conversations suivent le coffre avant toute fin dite à l'app.
        self.chacune(out, |moi, commun, out| {
            moi.coffre_fait(commun, cx, n, &resultat, out)
        });
        if let Some(i) = self.relectures.iter().position(|x| x.0 == n) {
            let (_, demande) = self.relectures.remove(i);
            out.push(Action::CoffreRelu { demande, resultat });
        } else if let Some(i) = self.modifications.iter().position(|x| x.0 == n) {
            let (_, demande) = self.modifications.remove(i);
            out.push(Action::CoffreModifie { demande, resultat });
        } else if let Some(i) = self.creations.iter().position(|x| x.0 == n) {
            let (_, demande, a) = self.creations.remove(i);
            match resultat {
                Ok(()) => self.ouvrir_identite(cx, demande, a.id, None, Vec::new(), out),
                Err(e) => {
                    let resultat = Err(e);
                    out.push(Action::Identite { demande, resultat });
                }
            }
        }
    }
}

/// Durée à demander au serveur.
fn jours(d: Duree, maintenant: u64) -> Result<u32, Erreur> {
    match d {
        Duree::Fixe => Ok(0),
        Duree::Jetable { fin } if fin <= maintenant => Err(Erreur::Finie),
        Duree::Jetable { .. } => Ok(JETABLE_JOURS as u32),
    }
}

/// Création refusée pour de bon ; un jeton refusé ne l'est que jusqu'au lendemain.
fn creation_refusee(e: &Erreur) -> bool {
    matches!(e, Erreur::Annuaire(annuaire::Erreur::Serveur { statut, code })
        if (400..500).contains(statut) && *statut != 429 && code != "jeton")
}

/// Contact du même pseudo avec une autre `IK` que `ik` : son code de sécurité a-t-il été comparé.
fn autre_ik(j: &Jeu, pseudo: &str, ik: &Ik) -> Option<bool> {
    let memes = j
        .contacts
        .iter()
        .filter(|c| c.pseudo().eq_ignore_ascii_case(pseudo));
    let autres: Vec<_> = memes.filter(|c| c.ik() != ik).collect();
    (!autres.is_empty()).then(|| autres.iter().any(|c| c.verifie()))
}

/// Aucune demande vers un compte qui nous a bloqués, ni vers un compte bloqué d'ici.
fn interdit(c: &Prive, id: Option<IdIdentite>, ik: &Ik) -> Result<(), Erreur> {
    if c.jeu(id).is_some_and(|j| j.bloque_par.contains(ik)) {
        Err(Erreur::BloquePar)
    } else if c.bloques.contains(ik) {
        Err(Erreur::Bloque)
    } else {
        Ok(())
    }
}

fn ma_cle(commun: &Commun, id: Option<IdIdentite>) -> Result<CleIdentite, Erreur> {
    let g = commun.jeu(id).and_then(|c| c.identite.as_ref());
    Ok(CleIdentite::depuis_graine(
        g.ok_or(Erreur::IdentiteAbsente)?,
    ))
}

fn mon_ik(commun: &Commun, id: Option<IdIdentite>) -> Result<Ik, Erreur> {
    ma_cle(commun, id).map(|c| c.ik())
}

/// Graine d'identité, `s_boite` et trousseau du coffre.
fn secrets(
    commun: &Commun,
    id: Option<IdIdentite>,
) -> Result<(CleIdentite, &[u8; 32], Trousseau), Erreur> {
    let c = commun.jeu(id).ok_or(Erreur::IdentiteAbsente)?;
    let (Some(g), Some(s), Some(t)) = (&c.identite, &c.boite, &c.demandes) else {
        return Err(Erreur::IdentiteAbsente);
    };
    let t = Trousseau::importer(t).map_err(Erreur::Moteur)?;
    Ok((CleIdentite::depuis_graine(g), s, t))
}

impl Identite {
    fn nouvelle(
        soi: Option<IdIdentite>,
        version: u64,
        appareil: Option<Secret>,
        pseudo: String,
        compte: String,
        enregistrements: Vec<Enregistrement>,
    ) -> Self {
        let lu = |octets: Secret| {
            let mut v = serde_json::from_slice::<Value>(&octets).ok()?;
            let a = Appareil::de_json(&v);
            effacer_json(&mut v);
            a
        };
        let appareil = appareil.and_then(lu).unwrap_or_default();
        Self {
            soi,
            jeton: None,
            version,
            signalements: appareil.signalements.clone(),
            signaler_a: None,
            appareil,
            pseudo,
            compte,
            enregistrements,
            id: None,
            conversations: None,
            inscription: None,
            mutations: VecDeque::new(),
            ecriture: None,
            ferme: false,
            sortie: None,
            fenetre: None,
            recherche: None,
            taches: VecDeque::new(),
            frappe: None,
            envoi: None,
            demandes: demandes::Etat::default(),
            ecritures_conv: Vec::new(),
            limite: None,
            sur_limite: None,
            moments: moments::Etat::default(),
        }
    }

    /// Identité d'appareil : chez les conversations une fois ouvertes, sinon ici (inscription en
    /// cours).
    fn moi(&self) -> Option<&IdentiteCompte> {
        let m = self.conversations.as_ref();
        m.map(Conversations::identite).or(self.id.as_ref())
    }

    fn donner(&mut self, commun: &mut Commun, cx: &Cx, e: Evenement, out: &mut Vec<Action>) {
        match e {
            Evenement::Inscrire { demande, niveau } => {
                self.inscrire(commun, cx, demande, niveau, out)
            }
            Evenement::Chercher { demande, pseudo } => {
                // Le nom tel que l'annuaire l'écrit : `autre_ik` le compare à celui des contacts.
                let Ok(pseudo) = pseudo_nouveau(&sans_accents(pseudo.trim())) else {
                    let resultat = Ok(None);
                    return out.push(Action::Trouve { demande, resultat });
                };
                let membre = None;
                self.file(commun, cx, demande, Tache::Chercher { pseudo, membre }, out);
            }
            Evenement::ChercherMembre {
                demande,
                groupe,
                ik,
            } => {
                let fiche = self.conversations.as_ref().and_then(|c| c.fiche(&groupe));
                let l = fiche.into_iter().flat_map(|f| f.membres);
                let dit = l.filter(|m| m.ik == ik).find_map(|m| m.pseudo);
                let Some(pseudo) = dit.and_then(|p| pseudo_nouveau(&p).ok()) else {
                    let resultat = Err(Erreur::Absent);
                    return out.push(Action::Trouve { demande, resultat });
                };
                let membre = Some(ik);
                self.file(commun, cx, demande, Tache::Chercher { pseudo, membre }, out);
            }
            Evenement::Suggerer { demande, debut } => self.suggerer(cx, demande, &debut, out),
            Evenement::Signaler {
                demande,
                ik,
                motif,
                texte,
                photos,
                canal,
                puis,
            } => {
                let l = commun.jeu(self.soi).map(|j| &j.contacts);
                let c = l.into_iter().flatten().find(|c| *c.ik() == ik);
                let parle = c.and_then(Contact::parle).or(self.demandes.parle(&ik));
                let parle = parle.cloned().map(Origine::Parle);
                let Some(origine) = canal.map(Origine::Canal).or(parle) else {
                    let resultat = Err(Erreur::JamaisParle);
                    return out.push(Action::Demandee { demande, resultat });
                };
                let s = Signale {
                    ik,
                    origine,
                    motif,
                    texte,
                    jour: commun.jour,
                    photos: photos.min(PHOTOS_SIGNALEMENT as u8),
                };
                match puis {
                    None => self.file(commun, cx, demande, Tache::Signaler(s), out),
                    Some(g) => self.signaler_et(commun, cx, demande, s, g, out),
                }
            }
            Evenement::LireLimite { demande } => self.sur_limite(commun, demande, None, out),
            Evenement::Contester { demande, texte } => {
                self.sur_limite(commun, demande, Some(&texte), out)
            }
            Evenement::ChercherQr { demande, texte } => {
                let tache = lire_invitation_qr(&texte).map(|q| Tache::Invitation {
                    ik: q.ik,
                    boite: q.boite,
                    secret: Zeroizing::new(q.secret),
                });
                self.invitation(commun, cx, demande, tache, out)
            }
            Evenement::ChercherLien { demande, texte } => {
                self.invitation(commun, cx, demande, lire_lien(&texte).map(Tache::Lien), out)
            }
            Evenement::Demander {
                demande,
                a,
                message,
                malgre_ik,
            } => {
                let change = a.pseudo.as_deref().and_then(|p| {
                    let j = commun.jeu(self.soi).filter(|_| !malgre_ik)?;
                    autre_ik(j, p, &a.fiche.ik)
                });
                let r = match change {
                    Some(verifie) => Err(Erreur::IdentiteChangee { verifie }),
                    None => self.demander_contact(commun, demande, a, message, out),
                };
                if let Err(e) = r {
                    let resultat = Err(e);
                    out.push(Action::Demandee { demande, resultat });
                }
            }
            Evenement::Relever { demande } => self.relever(commun, demande, out),
            Evenement::AfficherQr { demande } => self.afficher_qr(commun, demande, out),
            Evenement::CreerLien { demande } => self.creer_lien(commun, demande, out),
            Evenement::EtatLien { demande, couper } => {
                self.etat_lien(commun, demande, couper, out);
            }
            Evenement::Accepter { demande, n } => {
                self.trancher(commun, demande, n, demandes::Choix::Accepter, out)
            }
            Evenement::Repondre { demande, n } => {
                self.trancher(commun, demande, n, demandes::Choix::Repondre, out)
            }
            Evenement::Refuser { demande, n } => {
                self.trancher(commun, demande, n, demandes::Choix::Refuser, out)
            }
            Evenement::Bloquer { demande, n } => {
                self.trancher(commun, demande, n, demandes::Choix::Bloquer, out)
            }
            Evenement::Reponse { requete, reponse } => {
                self.reponse(commun, cx, requete, reponse, out)
            }
            Evenement::AppareilRange { ecriture, ok } => {
                self.appareil_range(commun, cx, ecriture, ok, out)
            }
            Evenement::Moment(e) => self.moment(commun, cx, e, out),
            Evenement::Conversations(conversations::Evenement::Fichier {
                demande, jetons, ..
            }) if demande >= INTERNE => self.creer_moment(commun, demande, &jetons, out),
            Evenement::Conversations(mut e) => {
                use conversations::Evenement as C;
                let entree_signee = || {
                    let signee = commun.jeu(self.soi).and_then(|j| j.entree.clone());
                    signee.unwrap_or_default()
                };
                if let C::Canal(canaux::Evenement::Demander { entree, .. }) = &mut e {
                    *entree = entree_signee();
                }
                if let C::Lien(liens::Evenement::Demander { entree, .. }) = &mut e {
                    *entree = entree_signee();
                }
                // Pas d'appel hors contacts, ni dans un sens ni dans l'autre.
                if let C::SignalerAppel { demande, ik, .. } = &e
                    && hors(commun, self.soi, ik)
                {
                    let resultat = Err(conversations::Erreur::PasMaintenant);
                    let demande = *demande;
                    let a = conversations::Action::Reponse { demande, resultat };
                    return out.push(Action::Conversations(a));
                }
                let tenu_ici = matches!(
                    e,
                    C::CoffreEcrit { .. }
                        | C::CoffreChange { .. }
                        | C::Jeton { .. }
                        | C::BloquerDemande { .. }
                        | C::BlocagesRanges { .. }
                        | C::Creer { .. }
                        | C::Rejoindre { .. }
                        | C::DemandeDeposee { .. }
                );
                let relire = self.soi.is_none()
                    && matches!(e, C::PremierPlan)
                    && self.conversations.is_some();
                if !tenu_ici {
                    self.vers_conversations(commun, cx, e, out);
                }
                if relire {
                    commun.relire(out);
                }
            }
            _ => {}
        }
    }

    /// L'identité finit : ses conversations, ouvertes ou gardées, sont relues.
    fn sortir(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        let (limite, muette) = (cx.t + RELEVE_MS, self.conversations.is_none());
        self.sortie = Some(Sortie {
            limite,
            muette,
            demandes: Vec::new(),
        });
        if muette {
            let ik = mon_ik(commun, self.soi).unwrap_or_default();
            let gardee = self.appareil.identite.as_ref();
            let gardee = gardee.and_then(|e| importer(e, &ik));
            if let Some(identite) = self.id.take().or(gardee) {
                let o = self.ouverture(commun, identite);
                if let Ok((m, actions)) = Conversations::ouvrir(cx, o) {
                    self.conversations = Some(m);
                    self.des_conversations(commun, cx, actions, out);
                }
            }
            self.rater(Erreur::Ferme, out);
        }
        if self.releve(cx) {
            out.push(Action::Reveiller { a: limite });
        }
    }

    /// Ses conversations sont encore à relire avant qu'elle parte.
    fn releve(&self, cx: &Cx) -> bool {
        let en_retard = |m: &Conversations| m.en_retard();
        let attend = self.sortie.as_ref().is_some_and(|s| cx.t < s.limite);
        attend && self.conversations.as_ref().is_some_and(en_retard)
    }

    /// De quoi ouvrir ses conversations.
    fn ouverture(&mut self, commun: &Commun, identite: IdentiteCompte) -> conversations::Ouverture {
        conversations::Ouverture {
            identite,
            cle: ma_cle(commun, self.soi).ok(),
            age: commun.jeu(self.soi).and_then(|j| j.age),
            pseudo: self.pseudo.clone(),
            compte: self.compte.clone(),
            enregistrements: std::mem::take(&mut self.enregistrements),
            coffre: commun
                .jeu(self.soi)
                .map(conversations_de)
                .unwrap_or_default(),
            canaux: commun
                .jeu(self.soi)
                .map_or(Vec::new(), |j| j.canaux.clone()),
            blocages: self.appareil.blocages.clone(),
        }
    }

    /// Dit sa photo à ses conversations.
    fn montrer_photo(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        if commun.vignettes.is_some() {
            let v = commun.vignette(self.soi).cloned();
            self.vers_conversations(commun, cx, conversations::Evenement::Vignette(v), out);
        }
    }

    fn heure(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        if let Some((demande, debut, _)) = self.frappe.take_if(|f| f.2 <= cx.t) {
            self.file(commun, cx, demande, Tache::Suggerer(debut), out);
        }
        if self.signaler_a.take_if(|a| *a <= cx.t).is_some() {
            self.envoyer_signalement(commun, cx, out);
        }
    }

    fn fermer(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        self.ferme = true;
        self.rater_envoi(Erreur::Ferme, out);
        self.vers_conversations(commun, cx, conversations::Evenement::Fermer, out);
        self.conversations = None;
        self.id = None;
        self.rater(Erreur::Ferme, out);
        self.fermer_recherches(commun, cx, out);
        self.fermer_moments(out);
        self.fermer_demandes(out);
        let file = self.mutations.iter_mut().map(|m| &mut m.1);
        for s in file.chain(self.ecriture.iter_mut().map(|e| &mut e.2)) {
            if let Suite::Trancher { demande, .. } = *s {
                *s = Suite::Rien;
                let resultat = Err(Erreur::Ferme);
                out.push(Action::Tranchee { demande, resultat });
            }
        }
        if let Some((_, demande, _)) = self.sur_limite.take() {
            let resultat = Err(Erreur::Ferme);
            out.push(Action::Demandee { demande, resultat });
        }
    }

    // ------------------------------------------------------------ signaler, puis bloquer ou refuser

    /// Bloquer un contact écrit l'appareil avant d'effacer quoi que ce soit : le signalement est dans la même
    /// écriture. Une demande est tranchée au coffre d'abord : il est gardé avant.
    fn signaler_et(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        demande: u64,
        s: Signale,
        geste: Geste,
        out: &mut Vec<Action>,
    ) {
        let (ik, n) = (s.ik, self.demandes.numero(&s.ik));
        let autres = self.signalements.iter().filter(|x| x.ik != ik).count();
        let refus = match &geste {
            _ if self.ferme => Some(Erreur::Ferme),
            _ if self.conversations.is_none() => Some(Erreur::IdentiteAbsente),
            _ if autres >= SIGNALES_MAX => Some(Erreur::SansJeton),
            Geste::Refuser if n.is_none() => Some(Erreur::DemandeInconnue),
            _ => None,
        };
        if let Some(e) = refus {
            let resultat = Err(e);
            return out.push(Action::Demandee { demande, resultat });
        }
        self.signalements.retain(|x| x.ik != ik);
        self.signalements.push(s);
        match (geste, n) {
            (Geste::Bloquer { nom }, None) => {
                let e = conversations::Evenement::Bloquer { demande, ik, nom };
                self.vers_conversations(commun, cx, e, out);
            }
            (geste, n) => {
                let choix = match geste {
                    Geste::Bloquer { .. } => demandes::Choix::Bloquer,
                    Geste::Refuser => demandes::Choix::Refuser,
                };
                let n = n.unwrap_or_default();
                let suite = Suite::Trancher { demande, n, choix };
                self.ranger(commun, Mutation::Signalements, suite, out);
            }
        }
    }

    fn signaler_dans(&mut self, cx: &Cx, ms: u64, out: &mut Vec<Action>) {
        let a = cx.t + ms + u64::from(cx.alea) * 4;
        self.signaler_a = Some(a);
        out.push(Action::Reveiller { a });
    }

    fn envoyer_signalement(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        let avant = self.signalements.len();
        self.signalements.retain(|s| {
            let recent = commun.jour <= s.jour.saturating_add(SIGNALE_JOURS);
            if !recent {
                photos(s, None, out);
            }
            recent
        });
        if self.signalements.len() < avant {
            self.ranger(commun, Mutation::Signalements, Suite::Rien, out);
        }
        if let Some(s) = self.signalements.first() {
            let (n, tache) = (INTERNE | commun.suivant(), Tache::Signaler(s.clone()));
            self.file(commun, cx, n, tache, out);
        }
    }

    /// Reçu, ou refusé pour de bon : oublié. Sinon, plus tard.
    fn signalement_parti(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        s: &Signale,
        r: Result<Issue, Erreur>,
        out: &mut Vec<Action>,
    ) {
        use annuaire::Erreur::Serveur;
        match r {
            Ok(_) | Err(Erreur::Annuaire(Serveur { statut: 400, .. })) => {
                photos(s, r.ok(), out);
                self.signalements.retain(|x| x != s);
                self.ranger(commun, Mutation::Signalements, Suite::Rien, out);
                if !self.signalements.is_empty() {
                    self.signaler_dans(cx, SIGNALER_MS, out);
                }
            }
            Err(Erreur::Ferme) => {}
            Err(_) => self.signaler_dans(cx, RESIGNALER_MS, out),
        }
    }

    /// Lit le blocage de cette identité, ou le conteste par `texte`.
    fn sur_limite(
        &mut self,
        commun: &mut Commun,
        demande: u64,
        texte: Option<&[u8; TAILLE_TEXTE_SCELLE]>,
        out: &mut Vec<Action>,
    ) {
        let cle = match () {
            () if self.ferme => Err(Erreur::Ferme),
            () if self.sur_limite.is_some() => Err(Erreur::EnCours),
            () => ma_cle(commun, self.soi),
        };
        match cle {
            Ok(cle) => {
                let quoi = match texte {
                    None => annuaire::limite(&cle, commun.jour),
                    Some(t) => annuaire::contester(&cle, commun.jour, t),
                };
                let n = commun.demander(quoi, out);
                self.sur_limite = Some((n, demande, texte.is_some()));
            }
            Err(e) => {
                let resultat = Err(e);
                out.push(Action::Demandee { demande, resultat });
            }
        }
    }

    fn limite_repondue(
        &mut self,
        cx: &Cx,
        n: u64,
        r: Option<&Recue>,
        out: &mut Vec<Action>,
    ) -> bool {
        let Some((_, demande, conteste)) = self.sur_limite.take_if(|x| x.0 == n) else {
            return false;
        };
        let lue = match r.map(|r| r.http(cx)) {
            None => Err(Erreur::Reseau),
            Some(r) if conteste => annuaire::lire_rien(&r).map_err(Erreur::Annuaire),
            Some(r) => annuaire::lire_limite(&r)
                .map(|l| self.limite = l)
                .map_err(Erreur::Annuaire),
        };
        if let (true, Ok(()), Some(l)) = (conteste, &lue, &mut self.limite) {
            l.contestation = Contestation::Attend;
        }
        let resultat = lue;
        out.push(Action::Demandee { demande, resultat });
        true
    }

    fn vers_conversations(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        e: conversations::Evenement,
        out: &mut Vec<Action>,
    ) {
        if let Some(m) = &mut self.conversations {
            let actions = m.traiter(cx, e);
            self.des_conversations(commun, cx, actions, out);
        }
    }

    /// Actions des conversations rendues à l'app ; `blocages` passe par l'enregistrement de
    /// l'appareil, tenu ici ; le jeton d'une création vient de la réserve ; leurs écritures du
    /// coffre se font ici, après le reste du lot.
    fn des_conversations(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        actions: Vec<conversations::Action>,
        out: &mut Vec<Action>,
    ) {
        let mut ecritures = Vec::new();
        let mut remises = Vec::new();
        let muette = self.sortie.as_ref().is_some_and(|s| s.muette);
        for a in actions {
            match a {
                conversations::Action::Message { remise, .. }
                | conversations::Action::Revenu { remise, .. }
                    if muette =>
                {
                    remises.push(remise);
                }
                conversations::Action::Appel { ik, .. } if hors(commun, self.soi, &ik) => {}
                conversations::Action::Jeton { demande } => {
                    self.file(commun, cx, demande, Tache::Jeton, out);
                }
                conversations::Action::DeposerDemande { demande } if demande >= INTERNE => {
                    if let Some(e) = self.envoi.as_ref().filter(|e| e.interne == demande) {
                        let tache = Tache::Depot {
                            boite: e.a.fiche.boite,
                            demande: e.scellee.clone(),
                        };
                        self.file(commun, cx, demande, tache, out);
                    }
                }
                conversations::Action::Reponse { demande, resultat } => {
                    // Jeton refusé à la création de la boîte : la réserve est jetée.
                    if resultat == Err(conversations::Erreur::Jeton) {
                        commun.jeter(Sorte::Demande);
                    }
                    if demande < INTERNE {
                        let a = conversations::Action::Reponse { demande, resultat };
                        out.push(Action::Conversations(a));
                    } else if let Some(e) = self.envoi.take_if(|e| e.interne == demande) {
                        out.push(Action::Demandee {
                            demande: e.demande,
                            resultat: resultat.map(|_| ()).map_err(Erreur::Conversations),
                        });
                    } else {
                        let r = resultat.map(|_| ()).map_err(Erreur::Conversations);
                        self.rejointe(commun, demande, r, out);
                    }
                }
                conversations::Action::Blocages { ecriture, blocages } => {
                    let m = Mutation::Blocages(blocages);
                    self.ranger(commun, m, Suite::Blocages(ecriture), out);
                }
                conversations::Action::Coffre { ecriture, quoi } => {
                    ecritures.push((ecriture, quoi));
                }
                a => out.push(Action::Conversations(a)),
            }
        }
        for remise in remises {
            let e = conversations::Evenement::Remis { remise, ok: true };
            self.vers_conversations(commun, cx, e, out);
        }
        for (ecriture, quoi) in ecritures {
            let n = commun.ecrire(self.soi, Ecriture::Conversations(quoi, commun.jour), out);
            self.ecritures_conv.push((n, ecriture));
        }
    }

    // ------------------------------------------------------------ coffre privé

    /// Fin de la lecture ou de l'écriture `n` : les conversations suivent le coffre s'il a
    /// changé, ici ou ailleurs ; puis la suite de ce qui l'attendait.
    fn coffre_fait(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        n: u64,
        r: &Result<(), Erreur>,
        out: &mut Vec<Action>,
    ) {
        if self.version != commun.version() {
            self.version = commun.version();
            if let Some(j) = commun.jeu(self.soi) {
                let (coffre, canaux) = (conversations_de(j), j.canaux.clone());
                let e = conversations::Evenement::CoffreChange { coffre, canaux };
                self.vers_conversations(commun, cx, e, out);
            }
        }
        if let Some(i) = self.ecritures_conv.iter().position(|x| x.0 == n) {
            let (_, ecriture) = self.ecritures_conv.remove(i);
            let resultat = r.as_ref().copied().map_err(|e| match e {
                Erreur::Coffre(ErreurEcriture::Forme(coffres::Erreur::TropGrand)) => {
                    conversations::Erreur::CoffrePlein
                }
                _ => conversations::Erreur::Coffre,
            });
            let e = conversations::Evenement::CoffreEcrit { ecriture, resultat };
            return self.vers_conversations(commun, cx, e, out);
        }
        if self.qr_ecrit(commun, n, r, out) || self.releve_relue(commun, n, r, out) {
            return;
        }
        let attendue = |i: &&mut Inscription| matches!(i.etape, Etape::Coffre(x) if x == n);
        let Some(i) = self.inscription.as_mut().filter(attendue) else {
            return self.coffre_decision(commun, n, r.clone(), out);
        };
        i.etape = Etape::Appareil;
        let puis = i.puis;
        match r {
            Ok(()) => self.suite(commun, cx, puis, out),
            Err(e) => self.rater(e.clone(), out),
        }
    }

    // ------------------------------------------------------------ enregistrement de l'appareil

    fn ranger(&mut self, commun: &mut Commun, m: Mutation, suite: Suite, out: &mut Vec<Action>) {
        self.mutations.push_back((m, suite));
        self.ranger_suivante(commun, out);
    }

    fn ranger_suivante(&mut self, commun: &mut Commun, out: &mut Vec<Action>) {
        if self.ecriture.is_some() {
            return;
        }
        let Some((m, suite)) = self.mutations.pop_front() else {
            return;
        };
        let mut a = self.appareil.clone();
        a.signalements = self.signalements.clone();
        match m {
            Mutation::Garder(identite, kps) => {
                a.identite = Some(identite);
                a.publies = kps.clone();
                a.kps = kps;
                a.decisions = 0;
            }
            Mutation::KpsPublies => a.kps = Vec::new(),
            Mutation::Blocages(l) => a.blocages = l,
            Mutation::Signalements => {}
            Mutation::Decision {
                empreinte,
                identite,
                neufs,
            } => {
                a.vues.push(empreinte.to_vec());
                a.decisions += 1;
                if identite.is_some() {
                    a.identite = identite;
                }
                if let Some(n) = neufs {
                    a.kps = n.clone();
                    a.publies = n;
                    a.decisions = 0;
                }
            }
        }
        let mut v = a.en_json();
        let octets = Zeroizing::new(v.to_string().into_bytes());
        effacer_json(&mut v);
        let ecriture = commun.suivant();
        self.ecriture = Some((ecriture, a, suite));
        out.push(Action::Appareil { ecriture, octets });
    }

    fn appareil_range(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        ecriture: u64,
        ok: bool,
        out: &mut Vec<Action>,
    ) {
        let Some((_, a, suite)) = self.ecriture.take_if(|x| x.0 == ecriture) else {
            return;
        };
        if ok {
            self.appareil = a;
        }
        match suite {
            Suite::Blocages(ecriture) => {
                let e = conversations::Evenement::BlocagesRanges { ecriture, ok };
                self.vers_conversations(commun, cx, e, out);
            }
            Suite::Inscription if ok => self.publier(commun, cx, out),
            Suite::Inscription => self.rater(Erreur::Rangement, out),
            Suite::Decision => self.decision_rangee(commun, cx, ok, out),
            Suite::KpsDecision => self.apres_publication(commun, cx, out),
            Suite::Trancher { demande, n, choix } if ok => {
                self.trancher(commun, demande, n, choix, out)
            }
            Suite::Trancher { demande, .. } => {
                let resultat = Err(Erreur::Rangement);
                out.push(Action::Tranchee { demande, resultat });
            }
            Suite::Rien => {}
        }
        if self.signaler_a.is_none() && !self.appareil.signalements.is_empty() {
            self.signaler_dans(cx, SIGNALER_MS, out);
        }
        self.ranger_suivante(commun, out);
    }

    // ------------------------------------------------------------ inscription

    fn rater(&mut self, e: Erreur, out: &mut Vec<Action>) {
        match self.inscription.take() {
            Some(i) if i.pour_envoi => self.rater_envoi(e, out),
            Some(i) => out.push(Action::Reponse {
                demande: i.demande,
                resultat: Err(e),
            }),
            None => {}
        }
    }

    fn rater_envoi(&mut self, e: Erreur, out: &mut Vec<Action>) {
        if let Some(x) = self.envoi.take() {
            out.push(Action::Demandee {
                demande: x.demande,
                resultat: Err(e),
            });
        }
    }

    /// Le résultat d'une étape : l'erreur arrête l'inscription.
    fn etape(&mut self, r: Result<(), Erreur>, out: &mut Vec<Action>) {
        if let Err(e) = r {
            self.rater(e, out);
        }
    }

    /// Lecture ou écriture `n` du coffre attendue par l'inscription, et sa suite.
    fn attendre_coffre(&mut self, n: u64, puis: Puis) {
        if let Some(i) = &mut self.inscription {
            i.etape = Etape::Coffre(n);
            i.puis = puis;
        }
    }

    fn inscrire(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        demande: u64,
        niveau: Niveau,
        out: &mut Vec<Action>,
    ) {
        let refus = match () {
            () if self.ferme => Some(Erreur::Ferme),
            () if self.inscription.is_some() || self.envoi.is_some() => Some(Erreur::EnCours),
            () => None,
        };
        if let Some(e) = refus {
            return out.push(Action::Reponse {
                demande,
                resultat: Err(e),
            });
        }
        self.inscription = Some(Inscription {
            demande,
            niveau,
            auj: commun.jour,
            etape: Etape::Appareil,
            puis: Puis::Trousseau,
            neuve: None,
            pour_envoi: false,
        });
        if commun.prive().is_some() {
            return self.suite(commun, cx, Puis::Debut, out);
        }
        self.attendre_coffre(commun.relire(out), Puis::Debut);
    }

    /// Identité, boîte et secret du QR tirés s'ils manquent, écrits avec le niveau.
    fn debut(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let (Some(i), Some(c)) = (&self.inscription, commun.jeu(self.soi)) else {
            return Ok(());
        };
        let niveau = i.niveau;
        let complet = c.identite.is_some() && c.boite.is_some() && c.qr.is_some();
        if complet && c.niveau == Some(niveau) {
            return self.trousseau(commun, cx, out);
        }
        let neuf = || -> Result<Neuf, Error> {
            let mut qr = Zeroizing::new([0; 16]);
            *qr = nouvel_id()?;
            Ok(Neuf {
                identite: graine_identite_neuve()?,
                // 32 octets du générateur du système, comme une graine.
                boite: graine_identite_neuve()?,
                qr,
            })
        };
        let neuf = (!complet).then(neuf).transpose().map_err(Erreur::Moteur)?;
        let quoi = Ecriture::Inscription { neuf, niveau };
        self.attendre_coffre(commun.ecrire(self.soi, quoi, out), Puis::Trousseau);
        Ok(())
    }

    fn suite(&mut self, commun: &mut Commun, cx: &Cx, puis: Puis, out: &mut Vec<Action>) {
        let r = match puis {
            Puis::Debut => self.debut(commun, cx, out),
            Puis::Envoi => self.entree_du_jour(commun, cx, out),
            Puis::Trousseau => self.trousseau(commun, cx, out),
            Puis::Entree => self.entree(commun, cx, out),
            Puis::Identite => self.identite(commun, cx, out),
            Puis::Garder => self.garder(commun, out),
        };
        self.etape(r, out);
    }

    /// Trousseau tourné au jour de l'appareil (neuf s'il manque), gardé avant toute publication.
    fn trousseau(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        let Some(auj) = self.inscription.as_ref().map(|i| i.auj) else {
            return Ok(());
        };
        let alea = graine_identite_neuve().map_err(Erreur::Moteur)?;
        let avant = commun.jeu(self.soi).and_then(|c| c.demandes.clone());
        let t = match &avant {
            None => Trousseau::nouveau(&alea, auj),
            Some(c) => {
                let mut t = Trousseau::importer(c).map_err(Erreur::Moteur)?;
                t.tourner(&alea, auj);
                t
            }
        };
        let apres = t.exporter();
        if avant.as_ref() == Some(&apres) {
            return self.entree(commun, cx, out);
        }
        let quoi = Ecriture::Trousseau { avant, apres };
        self.attendre_coffre(commun.ecrire(self.soi, quoi, out), Puis::Entree);
        Ok(())
    }

    /// Entrée à écrire ; celle d'une identité ajoutée coûte un jeton à sa création, puis à chaque
    /// clé de demandes neuve.
    fn entree(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        let (_, _, t) = secrets(commun, self.soi)?;
        let sorte = match self.soi {
            None => None,
            Some(_) if self.a_creer(commun) => self.jeton.is_none().then_some(Sorte::Identite),
            Some(_) => t.a_publier().then_some(Sorte::Demande),
        };
        let Some(sorte) = sorte else {
            let jeton = self.jeton.clone().unwrap_or_default();
            return self.envoyer_entree(commun, cx, &jeton, out);
        };
        let n = commun.prendre(cx, sorte, out);
        if let Some(i) = &mut self.inscription {
            i.etape = Etape::Jeton(n);
        }
        Ok(())
    }

    /// Identité ajoutée que le serveur n'a pas encore, ou dont la réponse s'est perdue.
    fn a_creer(&self, commun: &Commun) -> bool {
        self.soi.is_some() && commun.jeu(self.soi).is_some_and(|j| j.entree.is_none())
    }

    fn envoyer_entree(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        jeton: &[u8],
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        let (cle, s_boite, t) = secrets(commun, self.soi)?;
        let k = t
            .cle_certifiee(&cle, &boite_demandes(s_boite))
            .map_err(Erreur::Moteur)?;
        let Some(i) = &self.inscription else {
            return Ok(());
        };
        let e = annuaire::Ecriture {
            pseudo: &self.pseudo,
            ik: &cle.ik(),
            cle_demandes: &k.cle,
            jour_cle: k.jour,
            cert_cle: &k.cert,
            s_boite,
            niveau: i.niveau,
        };
        let ajoutee = self.soi.and_then(|id| commun.prive()?.ajoutee(id));
        let quoi = match ajoutee {
            None => annuaire::ecrire_entree(&e),
            Some(a) if a.jeu.entree.is_none() => {
                annuaire::creer_identite(&e, jours(a.duree, cx.maintenant)?, jeton)
            }
            Some(_) => annuaire::ecrire_identite(&e, jeton),
        };
        let requete = commun.demander(quoi, out);
        if let Some(i) = &mut self.inscription {
            i.etape = Etape::Entree(requete);
        }
        Ok(())
    }

    /// Entrée d'une identité ajoutée : son jeton est là, ou manque.
    fn jeton_entree(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        r: Result<Vec<u8>, Erreur>,
        out: &mut Vec<Action>,
    ) {
        let suite = match r {
            Ok(jeton) => {
                if self.a_creer(commun) {
                    self.jeton = Some(jeton.clone());
                }
                self.envoyer_entree(commun, cx, &jeton, out)
            }
            // Celui du jour a servi, peut-être à cette création : le serveur le dira.
            Err(Erreur::SansJeton) => self.envoyer_entree(commun, cx, &[], out),
            Err(e) => Err(e),
        };
        self.etape(suite, out);
    }

    /// Réponse à la création : son jeton est dépensé, ou rendu à la réserve s'il ne l'est pas.
    fn creation_repondue(
        &mut self,
        commun: &mut Commun,
        r: &Result<(Vec<u8>, u32, Option<u64>), annuaire::Erreur>,
    ) {
        if let Some(jeton) = self.jeton.take()
            && let Err(annuaire::Erreur::Serveur { code, .. }) = r
            && code != "jeton"
        {
            commun.rendre_identite(jeton);
        }
    }

    fn poser_key_packages(&self, commun: &Commun) -> Result<Requete, Erreur> {
        let kps = &self.appareil.kps;
        if self.soi.is_none() {
            return Ok(annuaire::poser_key_packages(kps, 0));
        }
        let (_, s_boite, _) = secrets(commun, self.soi)?;
        Ok(annuaire::poser_key_packages_identite(s_boite, kps, 0))
    }

    fn reponse(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        requete: u64,
        r: Option<Recue>,
        out: &mut Vec<Action>,
    ) {
        let attendue = |i: &Inscription| matches!(i.etape, Etape::Entree(n) | Etape::Cle(n, ..) | Etape::Kps(n) if n == requete);
        let Some(i) = self.inscription.as_mut().filter(|i| attendue(i)) else {
            if self.qr_pose(commun, cx, requete, r.as_ref(), out)
                || self.lien_pose(cx, requete, r.as_ref(), out)
                || self.lien_dit(cx, requete, r.as_ref(), out)
                || self.reponse_demandes(commun, cx, requete, r.as_ref(), out)
                || self.limite_repondue(cx, requete, r.as_ref(), out)
                || self.moment_repondu(commun, cx, requete, r.as_ref(), out)
            {
                return;
            }
            return self.reponse_recherche(commun, cx, requete, r, out);
        };
        let etape = std::mem::replace(&mut i.etape, Etape::Appareil);
        let Some(r) = r else {
            return self.rater(Erreur::Reseau, out);
        };
        let r = r.http(cx);
        let suite = match etape {
            Etape::Entree(_) => {
                let lue = annuaire::lire_creation(&r);
                self.creation_repondue(commun, &lue);
                lue.map_err(Erreur::Annuaire).and_then(|(entree, _, fin)| {
                    let lue = (entree, annuaire::lire_age(&r), fin);
                    self.entree_ecrite(commun, cx, lue, out)
                })
            }
            Etape::Cle(_, lue) => annuaire::lire_cle_annuaire(&r)
                .map_err(Erreur::Annuaire)
                .and_then(|cle| {
                    commun.cle_serveur = Some(cle);
                    self.entree_ecrite(commun, cx, lue, out)
                }),
            Etape::Kps(_) => annuaire::lire_rien(&r).map_err(Erreur::Annuaire).map(|()| {
                self.ranger(commun, Mutation::KpsPublies, Suite::Inscription, out);
            }),
            _ => Ok(()),
        };
        self.etape(suite, out);
    }

    /// Entrée rendue par le serveur : vérifiée (clé de l'annuaire, même `ik`, même pseudo), puis
    /// gardée au coffre avec le trousseau marqué publié.
    fn entree_ecrite(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        (entree, age, fin): Lue,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        let Some(cle_serveur) = commun.cle_serveur else {
            let requete = commun.demander(annuaire::cle_annuaire(), out);
            if let Some(i) = &mut self.inscription {
                i.etape = Etape::Cle(requete, (entree, age, fin));
            }
            return Ok(());
        };
        let invalide = Erreur::Annuaire(annuaire::Erreur::ReponseInvalide);
        let (cle, _, mut t) = secrets(commun, self.soi)?;
        let e = lire_entree_signee(&entree, &cle_serveur).map_err(|_| invalide.clone())?;
        if e.ik != cle.ik() || e.pseudo != self.pseudo {
            return Err(invalide);
        }
        let Some(auj) = self.inscription.as_ref().map(|i| i.auj) else {
            return Ok(());
        };
        // Clé acceptée : notée publiée (ses anciennes seront effacées 31 jours plus tard).
        let trousseau = t.a_publier().then(|| {
            let avant = t.exporter();
            t.publiee(auj);
            (avant, t.exporter())
        });
        let age: Option<Age> = age.and_then(|a| a.try_into().ok());
        let age = age.filter(|a| lire_age(a, &cle.ik(), &cle_serveur).is_ok());
        let gardee = commun.jeu(self.soi);
        let pareille = gardee.is_some_and(|c| c.entree.as_ref() == Some(&entree) && c.age == age);
        if trousseau.is_none() && pareille {
            return self.identite(commun, cx, out);
        }
        let quoi = Ecriture::Entree {
            entree,
            age,
            fin,
            trousseau,
        };
        self.attendre_coffre(commun.ecrire(self.soi, quoi, out), Puis::Identite);
        Ok(())
    }

    /// Identité d'appareil : gardée ici, sinon celle du coffre, sinon neuve (au coffre d'abord).
    fn identite(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        if self.inscription.as_ref().is_some_and(|i| i.pour_envoi) {
            self.inscription = None;
            self.prendre_kp(commun, cx, out);
            return Ok(());
        }
        if self.moi().is_some() {
            return self.publier_gardes(commun, cx, out);
        }
        let (cle, ..) = secrets(commun, self.soi)?;
        let ik = cle.ik();
        let gardee = self
            .appareil
            .identite
            .as_ref()
            .and_then(|e| importer(e, &ik));
        if let Some(x) = gardee {
            self.id = Some(x);
            return self.publier_gardes(commun, cx, out);
        }
        let du_coffre = commun.jeu(self.soi).and_then(|c| c.appareil.as_ref());
        let du_coffre = du_coffre.and_then(|e| importer(e, &ik));
        let neuve = du_coffre.is_none();
        let x = match du_coffre {
            Some(x) => x,
            None => IdentiteCompte::nouvelle(&cle, commun.jour).map_err(Erreur::Moteur)?,
        };
        let identite = x.exporter().map_err(Erreur::Moteur)?;
        if let Some(i) = &mut self.inscription {
            i.neuve = Some(x);
        }
        if neuve {
            self.attendre_coffre(
                commun.ecrire(self.soi, Ecriture::Appareil { identite }, out),
                Puis::Garder,
            );
            return Ok(());
        }
        self.garder(commun, out)
    }

    /// Identité neuve ou reprise du coffre : gardée avec 20 KeyPackages neufs, avant leur
    /// publication.
    fn garder(&mut self, commun: &mut Commun, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let Some(x) = self.inscription.as_mut().and_then(|i| i.neuve.take()) else {
            return Ok(());
        };
        let mut kps = vec![key_package_compte(&x).map_err(Erreur::Moteur)?];
        for _ in 0..KP_ORDINAIRES {
            kps.push(key_package_compte_ordinaire(&x).map_err(Erreur::Moteur)?);
        }
        let identite = x.exporter().map_err(Erreur::Moteur)?;
        if let Some(i) = &mut self.inscription {
            i.neuve = Some(x);
        }
        self.ranger(
            commun,
            Mutation::Garder(identite, kps),
            Suite::Inscription,
            out,
        );
        Ok(())
    }

    /// Après une écriture de l'enregistrement de l'appareil : identité gardée, ou KeyPackages
    /// publiés oubliés.
    fn publier(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        let Some(i) = &mut self.inscription else {
            return;
        };
        if let Some(x) = i.neuve.take() {
            self.id = Some(x);
        }
        let r = self.publier_gardes(commun, cx, out);
        self.etape(r, out);
    }

    /// KeyPackages gardés pas encore publiés : publiés tels quels ; puis les conversations.
    fn publier_gardes(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        if self.appareil.kps.is_empty() {
            return self.ouvrir_conversations(commun, cx, out);
        }
        let quoi = self.poser_key_packages(commun)?;
        let requete = commun.demander(quoi, out);
        if let Some(i) = &mut self.inscription {
            i.etape = Etape::Kps(requete);
        }
        Ok(())
    }

    fn ouvrir_conversations(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        let Some(demande) = self.inscription.as_ref().map(|i| i.demande) else {
            return Ok(());
        };
        let hors_ligne = commun.hors_ligne(self.soi);
        if self.conversations.is_none() && !hors_ligne {
            // Une seule poignée de l'identité : elle passe aux conversations ([`Self::moi`]).
            let Some(identite) = self.id.take() else {
                return Err(Erreur::IdentiteAbsente);
            };
            let o = self.ouverture(commun, identite);
            let (m, actions) = Conversations::ouvrir(cx, o).map_err(Erreur::Conversations)?;
            self.conversations = Some(m);
            self.des_conversations(commun, cx, actions, out);
            self.montrer_photo(commun, cx, out);
            if !self.signalements.is_empty() {
                self.signaler_dans(cx, SIGNALER_MS, out);
            }
        }
        self.inscription = None;
        out.push(Action::Reponse {
            demande,
            resultat: Ok(()),
        });
        if hors_ligne {
            self.fermer(commun, cx, out);
        }
        commun.regarnir(cx, out);
        Ok(())
    }

    // ------------------------------------------------------------ jetons et recherches

    fn suggerer(&mut self, cx: &Cx, demande: u64, debut: &str, out: &mut Vec<Action>) {
        if self.ferme {
            let resultat = Err(Erreur::Ferme);
            return out.push(Action::Suggestions { demande, resultat });
        }
        if let Some((demande, ..)) = self.frappe.take() {
            let resultat = Ok(None);
            out.push(Action::Suggestions { demande, resultat });
        }
        let debut = sans_accents(debut).to_ascii_lowercase();
        if !debut_valide(&debut) {
            let resultat = Ok(Some(Vec::new()));
            return out.push(Action::Suggestions { demande, resultat });
        }
        let a = cx.t + ATTENTE_MS;
        self.frappe = Some((demande, debut, a));
        out.push(Action::Reveiller { a });
    }

    fn file(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        demande: u64,
        tache: Tache,
        out: &mut Vec<Action>,
    ) {
        if self.ferme {
            return self.rendre(commun, cx, demande, &tache, Err(Erreur::Ferme), out);
        }
        self.taches.push_back((demande, tache));
        self.suivante(commun, cx, out);
    }

    fn invitation(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        demande: u64,
        tache: shhdrop_salon::Result<Tache>,
        out: &mut Vec<Action>,
    ) {
        let e = match tache {
            Ok(tache) => return self.file(commun, cx, demande, tache, out),
            Err(_) if self.ferme => Erreur::Ferme,
            Err(e) => Erreur::Moteur(e),
        };
        let resultat = Err(e);
        out.push(Action::Trouve { demande, resultat });
    }

    fn suivante(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        if self.recherche.is_some() {
            return;
        }
        let Some((demande, tache)) = self.taches.pop_front() else {
            return;
        };
        self.recherche = Some(Recherche {
            demande,
            tache,
            attente: Attente::Rien,
            rouverte: false,
        });
        self.avancer(commun, cx, out);
    }

    fn attendre(
        &mut self,
        commun: &mut Commun,
        quoi: Requete,
        attente: impl FnOnce(u64) -> Attente,
        out: &mut Vec<Action>,
    ) {
        let n = commun.demander(quoi, out);
        if let Some(r) = &mut self.recherche {
            r.attente = attente(n);
        }
    }

    /// La tâche en cours : dans la fenêtre, sinon avec un jeton.
    fn avancer(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        let Some(sorte) = self.recherche.as_ref().map(|r| r.tache.sorte()) else {
            return;
        };
        if sorte == Sorte::Recherche
            && let (Some(f), Some(r)) = (self.fenetre, &self.recherche)
        {
            let quoi = match &r.tache {
                Tache::Chercher { pseudo, .. } => annuaire::rechercher(pseudo, &f),
                Tache::Suggerer(debut) => annuaire::suggerer(debut, &f),
                Tache::Moments(ik) => annuaire::lister_moments(ik, &f),
                _ => return,
            };
            return self.attendre(commun, quoi, Attente::Requete, out);
        }
        let n = commun.prendre(cx, sorte, out);
        if let Some(r) = &mut self.recherche {
            r.attente = Attente::Jeton(n);
        }
    }

    fn jeton_rendu(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        n: u64,
        r: Result<Vec<u8>, Erreur>,
        out: &mut Vec<Action>,
    ) {
        let entree = |i: &Inscription| matches!(i.etape, Etape::Jeton(x) if x == n);
        if self.inscription.as_ref().is_some_and(entree) {
            return self.jeton_entree(commun, cx, r, out);
        }
        if !matches!(self.recherche.as_ref().map(|x| &x.attente), Some(Attente::Jeton(x)) if *x == n)
        {
            return;
        }
        match r {
            Ok(jeton) => self.presenter(commun, cx, jeton, out),
            Err(e) => self.finir(commun, cx, Err(e), out),
        }
    }

    fn presenter(&mut self, commun: &mut Commun, cx: &Cx, jeton: Vec<u8>, out: &mut Vec<Action>) {
        match self.recherche.as_ref().map(|r| &r.tache) {
            Some(Tache::Invitation { boite, secret, .. }) => {
                let par = Invitation::Qr(&jeton_qr(secret));
                let quoi = annuaire::cle_par_boite(boite, &par, &jeton);
                self.attendre(commun, quoi, Attente::Requete, out);
            }
            Some(Tache::Lien(secret)) => {
                let quoi = annuaire::ouvrir_lien(&jeton_lien(secret), &jeton);
                self.attendre(commun, quoi, Attente::Requete, out);
            }
            Some(Tache::Kp { boite, pseudo, .. }) => {
                let par = Invitation::Nom(pseudo);
                let quoi = annuaire::cle_par_boite(boite, &par, &jeton);
                self.attendre(commun, quoi, Attente::Requete, out);
            }
            Some(Tache::Depot { boite, demande }) => {
                let quoi = annuaire::deposer(boite, demande, &jeton);
                self.attendre(commun, quoi, Attente::Requete, out);
            }
            Some(Tache::Signaler(s)) => {
                let s = Signalement {
                    vise: &s.ik,
                    origine: &s.origine,
                    motif: s.motif,
                    texte: &s.texte,
                    photos: s.photos,
                };
                let quoi = ma_cle(commun, self.soi)
                    .map(|cle| annuaire::signaler(&s, &cle, commun.jour, &jeton));
                match quoi {
                    Ok(quoi) => self.attendre(commun, quoi, Attente::Requete, out),
                    Err(e) => self.finir(commun, cx, Err(e), out),
                }
            }
            Some(Tache::SignalerMoment(m, motif)) => {
                let quoi = ma_cle(commun, self.soi)
                    .map(|cle| annuaire::signaler_moment(&cle, commun.jour, m, *motif, &jeton));
                match quoi {
                    Ok(quoi) => self.attendre(commun, quoi, Attente::Requete, out),
                    Err(e) => self.finir(commun, cx, Err(e), out),
                }
            }
            Some(Tache::Jeton) => self.finir(commun, cx, Ok(Issue::Jeton(jeton)), out),
            _ => self.attendre(
                commun,
                annuaire::ouvrir_fenetre(&jeton),
                Attente::Fenetre,
                out,
            ),
        }
    }

    fn reponse_recherche(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        requete: u64,
        r: Option<Recue>,
        out: &mut Vec<Action>,
    ) {
        let attendue = |x: &Recherche| match x.attente {
            Attente::Rien | Attente::Jeton(_) => false,
            Attente::Fenetre(n) | Attente::Requete(n) => n == requete,
        };
        let Some(x) = self.recherche.as_mut().filter(|x| attendue(x)) else {
            return;
        };
        let attente = std::mem::replace(&mut x.attente, Attente::Rien);
        let (sorte, rouverte) = (x.tache.sorte(), x.rouverte);
        let dans_fenetre = sorte == Sorte::Recherche && matches!(attente, Attente::Requete(_));
        let suite = match &r {
            None => Err(Erreur::Reseau),
            Some(r) => {
                let r = r.http(cx);
                self.recue(commun, cx, attente, &r, out)
            }
        };
        let Err(e) = suite else {
            return;
        };
        let code = match &e {
            Erreur::Annuaire(annuaire::Erreur::Serveur { code, .. }) => code.as_str(),
            _ => "",
        };
        // Jeton refusé (périmé) : la réserve est jetée.
        if code == "jeton" {
            commun.jeter(sorte);
        }
        if dans_fenetre {
            self.fenetre = None;
            // Échue ou épuisée : une autre, une seule fois.
            if code == "fenetre" && !rouverte {
                if let Some(x) = &mut self.recherche {
                    x.rouverte = true;
                }
                return self.avancer(commun, cx, out);
            }
        }
        self.finir(commun, cx, Err(e), out);
    }

    fn recue(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        attente: Attente,
        r: &ReponseHttp,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        match attente {
            Attente::Rien | Attente::Jeton(_) => {}
            Attente::Fenetre(_) => {
                self.fenetre = Some(annuaire::lire_fenetre(r).map_err(Erreur::Annuaire)?);
                self.avancer(commun, cx, out);
            }
            Attente::Requete(_) => {
                let Some(x) = &self.recherche else {
                    return Ok(());
                };
                let fiche = |kp| annuaire::lire_fiche(r, kp).map_err(Erreur::Annuaire);
                let issue = match &x.tache {
                    Tache::Chercher { pseudo, membre } => match fiche(false)? {
                        Some(f) if membre.is_some_and(|ik| f.ik != ik) => {
                            return Err(Erreur::IkDifferente);
                        }
                        f => Issue::Trouve(f.map(|fiche| Resultat {
                            fiche,
                            pseudo: Some(pseudo.clone()),
                            secret_qr: None,
                            lien: false,
                            hors: false,
                        })),
                    },
                    Tache::Suggerer(_) => {
                        Issue::Suggestions(annuaire::lire_suggestions(r).map_err(Erreur::Annuaire)?)
                    }
                    Tache::Invitation { ik, boite, secret } => match fiche(true)? {
                        Some(f) if f.ik != *ik || f.boite != *boite => {
                            return Err(Erreur::IkDifferente);
                        }
                        f => Issue::Trouve(f.map(|fiche| Resultat {
                            fiche,
                            pseudo: None,
                            secret_qr: Some(secret.clone()),
                            lien: false,
                            hors: false,
                        })),
                    },
                    Tache::Lien(secret) => {
                        let l = annuaire::lire_lien(r).map_err(Erreur::Annuaire)?;
                        if let Some((f, bloc)) = &l {
                            let i = ouvrir_lien(secret, bloc).map_err(Erreur::Moteur)?;
                            if (f.ik, f.boite) != (i.ik, i.boite) {
                                return Err(Erreur::IkDifferente);
                            }
                        }
                        Issue::Trouve(l.map(|(fiche, _)| Resultat {
                            fiche,
                            pseudo: None,
                            secret_qr: Some(secret.clone()),
                            lien: true,
                            hors: false,
                        }))
                    }
                    Tache::Kp { ik, .. } => match fiche(true)? {
                        None => return Err(Erreur::Absent),
                        Some(f) if f.ik != *ik => return Err(Erreur::IkDifferente),
                        Some(f) => Issue::Kp(f.kp.unwrap_or_default()),
                    },
                    Tache::Signaler(_) => {
                        Issue::Signale(annuaire::lire_signale(r).map_err(Erreur::Annuaire)?)
                    }
                    Tache::Moments(ik) => {
                        let l = annuaire::lire_moments(r, ik).map_err(Erreur::Annuaire)?;
                        Issue::Moments(moments::vus(ik, l, cx.maintenant))
                    }
                    Tache::Depot { .. } | Tache::SignalerMoment(..) => {
                        annuaire::lire_rien(r).map_err(Erreur::Annuaire)?;
                        Issue::Rien
                    }
                    Tache::Jeton => return Ok(()),
                };
                self.finir(commun, cx, Ok(issue), out);
            }
        }
        Ok(())
    }

    fn finir(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        resultat: Result<Issue, Erreur>,
        out: &mut Vec<Action>,
    ) {
        let Some(x) = self.recherche.take() else {
            return;
        };
        self.rendre(commun, cx, x.demande, &x.tache, resultat, out);
        self.suivante(commun, cx, out);
    }

    fn rendre(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        demande: u64,
        tache: &Tache,
        resultat: Result<Issue, Erreur>,
        out: &mut Vec<Action>,
    ) {
        match (tache, resultat) {
            (Tache::Kp { .. }, r) => {
                let suite = match r {
                    Ok(Issue::Kp(kp)) => self.creer(commun, cx, kp, out),
                    Ok(_) => Ok(()),
                    Err(e) => Err(e),
                };
                if let Err(e) = suite {
                    self.rater_envoi(e, out);
                }
            }
            (Tache::Depot { .. }, r) => {
                use conversations::Depot;
                let issue = match &r {
                    Ok(_) => Depot::Ok,
                    Err(Erreur::Reseau) => Depot::Reseau,
                    Err(Erreur::Annuaire(annuaire::Erreur::Serveur { statut, .. })) => match statut
                    {
                        429 => Depot::Limite,
                        500.. => Depot::Reseau,
                        _ => Depot::Refus,
                    },
                    Err(_) => Depot::Refus,
                };
                let e = conversations::Evenement::DemandeDeposee { demande, issue };
                self.vers_conversations(commun, cx, e, out);
            }
            (Tache::Jeton, r) => {
                let jeton = match r {
                    Ok(Issue::Jeton(j)) => Some(j),
                    _ => None,
                };
                let e = conversations::Evenement::Jeton { demande, jeton };
                self.vers_conversations(commun, cx, e, out);
            }
            (Tache::Signaler(s), r) if demande >= INTERNE => {
                self.signalement_parti(commun, cx, s, r, out)
            }
            (Tache::Signaler(s), r) => {
                let resultat = r.map(|i| photos(s, Some(i), out));
                out.push(Action::Demandee { demande, resultat });
            }
            (Tache::Moments(_), r) => {
                let resultat = r.map(|i| match i {
                    Issue::Moments(l) => l,
                    _ => Vec::new(),
                });
                out.push(Action::Moment(moments::Action::Vus { demande, resultat }));
            }
            (Tache::SignalerMoment(..), r) => {
                let resultat = r.map(drop);
                out.push(Action::Moment(moments::Action::Fait { demande, resultat }));
            }
            (Tache::Suggerer(_), r) => {
                let resultat = r.map(|i| match i {
                    Issue::Suggestions(l) => Some(l),
                    _ => None,
                });
                out.push(Action::Suggestions { demande, resultat });
            }
            (_, r) => {
                let resultat = r.map(|i| match i {
                    Issue::Trouve(x) => x,
                    _ => None,
                });
                out.push(Action::Trouve { demande, resultat });
            }
        }
    }

    /// « Se déconnecter » : tout ce qui attend est refusé, fenêtre lâchée.
    fn fermer_recherches(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        if let Some((demande, ..)) = self.frappe.take() {
            let resultat = Err(Erreur::Ferme);
            out.push(Action::Suggestions { demande, resultat });
        }
        let en_cours = self.recherche.take().map(|x| (x.demande, x.tache));
        let taches: Vec<_> = en_cours.into_iter().chain(self.taches.drain(..)).collect();
        for (demande, tache) in taches {
            self.rendre(commun, cx, demande, &tache, Err(Erreur::Ferme), out);
        }
        self.fenetre = None;
    }

    // ------------------------------------------------------------ envoi d'une demande

    fn demander_contact(
        &mut self,
        commun: &mut Commun,
        demande: u64,
        a: Resultat,
        message: String,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        if self.ferme {
            return Err(Erreur::Ferme);
        }
        let Some(m) = &self.conversations else {
            return Err(Erreur::IdentiteAbsente);
        };
        let f = &a.fiche;
        if mon_ik(commun, self.soi)? == f.ik {
            return Err(Erreur::MemeCompte);
        }
        // Dit avant « déjà demandé » : le contact reste au coffre sous la mention.
        commun
            .prive()
            .map_or(Ok(()), |c| interdit(c, self.soi, &f.ik))?;
        if m.avec(&f.ik) || self.envoi.as_ref().is_some_and(|e| e.a.fiche.ik == f.ik) {
            return Err(Erreur::DejaDemande);
        }
        if let Some(r) = self.demandes.de(&f.ik) {
            return Err(r);
        }
        if commun.prive().is_some_and(|c| c.interdits.contains(&f.ik)) {
            return Err(Erreur::BloquePar);
        }
        if self.envoi.is_some() || self.inscription.is_some() {
            return Err(Erreur::EnCours);
        }
        if contient_cle_recup(&message) {
            return Err(Erreur::CleRecup);
        }
        // Clé de demandes jugée avant de prendre un KeyPackage : rien n'est dépensé pour rien.
        let cle = CleDemandes {
            cle: f.cle_demandes.clone(),
            jour: f.jour_cle,
            cert: f.cert_cle,
        };
        let auj = commun.jour;
        verifier_cle_demandes(&f.ik, &cle, &f.boite, auj).map_err(Erreur::Moteur)?;
        let niveau = commun.jeu(self.soi).and_then(|c| c.niveau);
        let niveau = niveau.ok_or(Erreur::IdentiteAbsente)?;
        self.envoi = Some(Envoi {
            demande,
            interne: INTERNE | commun.suivant(),
            a,
            message,
            scellee: Vec::new(),
        });
        self.inscription = Some(Inscription {
            demande,
            niveau,
            auj,
            etape: Etape::Appareil,
            puis: Puis::Envoi,
            neuve: None,
            pour_envoi: true,
        });
        // Coffre relu d'abord : un autre appareil a pu changer niveau, entrée ou
        // conversations depuis.
        self.attendre_coffre(commun.relire(out), Puis::Envoi);
        Ok(())
    }

    /// Coffre relu. Entrée à joindre : celle du coffre si elle se lit et date au moins du jour du
    /// serveur, sinon réécrite avec le niveau du coffre (une entrée vieillie au dépôt
    /// serait jugée « non vérifié »).
    fn entree_du_jour(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        let (Some(e), Some(m), Some(c)) = (&self.envoi, &self.conversations, commun.prive()) else {
            return Ok(());
        };
        // Bloqués, acceptée ou demandée, vu par un autre appareil entre-temps.
        interdit(c, self.soi, &e.a.fiche.ik)?;
        if m.avec(&e.a.fiche.ik) {
            return Err(Erreur::DejaDemande);
        }
        if let Some(r) = self.demandes.de(&e.a.fiche.ik) {
            return Err(r);
        }
        if c.interdits.contains(&e.a.fiche.ik) {
            return Err(Erreur::BloquePar);
        }
        let jour = e.a.fiche.jour;
        let du_jour =
            |x: &Vec<u8>, cle: [u8; 32]| lire_entree_signee(x, &cle).is_ok_and(|x| x.jour >= jour);
        let j = c.jeu(self.soi).ok_or(Erreur::IdentiteAbsente)?;
        let lisible = match (&j.entree, commun.cle_serveur) {
            (Some(x), Some(cle)) => du_jour(x, cle),
            _ => false,
        };
        let niveau = j.niveau.ok_or(Erreur::IdentiteAbsente)?;
        if lisible {
            self.inscription = None;
            self.prendre_kp(commun, cx, out);
            return Ok(());
        }
        if let Some(i) = &mut self.inscription {
            i.niveau = niveau;
        }
        self.trousseau(commun, cx, out)
    }

    /// KeyPackage du compte demandé : celui du QR, sinon pris par sa boîte.
    fn prendre_kp(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        let Some(e) = &self.envoi else {
            return;
        };
        let f = &e.a.fiche;
        let suite = match f.kp.clone() {
            Some(kp) => self.creer(commun, cx, kp, out),
            None => {
                let tache = Tache::Kp {
                    ik: f.ik,
                    boite: f.boite,
                    pseudo: e.a.pseudo.clone().unwrap_or_default(),
                };
                self.file(commun, cx, e.interne, tache, out);
                Ok(())
            }
        };
        if let Err(e) = suite {
            self.rater_envoi(e, out);
        }
    }

    /// Conversation créée pour le KeyPackage, demande scellée, puis création confiée aux
    /// conversations (`S_conv` au coffre, boîte, dépôt).
    fn creer(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        kp: Vec<u8>,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        let moi = ma_cle(commun, self.soi)?;
        let ik = moi.ik();
        let (Some(e), Some(m)) = (&mut self.envoi, &self.conversations) else {
            return Ok(());
        };
        let nous = m.identite();
        let f = &e.a.fiche;
        let entree_signee = commun.jeu(self.soi).and_then(|c| c.entree.clone());
        let entree_signee = entree_signee.ok_or(Erreur::IdentiteAbsente)?;
        let (conversation, welcome) =
            creer_conversation(nous, &kp, &f.ik).map_err(Erreur::Moteur)?;
        let d = Demande {
            ik,
            parle: Parle::signer(&moi, commun.jour, &f.ik),
            entree_signee,
            welcome,
            message: e.message.clone(),
            preuve_qr: e.a.secret_qr.as_ref().map(|s| preuve_qr(s, &ik)),
            vignette: commun.vignette(self.soi).cloned(),
            age: commun.jeu(self.soi).and_then(|j| j.age),
        };
        let cle = CleDemandes {
            cle: f.cle_demandes.clone(),
            jour: f.jour_cle,
            cert: f.cert_cle,
        };
        let scellee = sceller_demande(&d, &f.ik, &cle, &f.boite, commun.jour);
        let scellee = scellee.map_err(Erreur::Moteur)?;
        e.scellee = scellee.to_vec();
        let creation = conversations::Evenement::Creer {
            demande: e.interne,
            conversation: Box::new(conversation),
            qr: e.a.secret_qr.is_some() && !e.a.lien,
            pseudo: e.a.pseudo.clone().unwrap_or_default(),
            jetable: e.a.fiche.jetable,
            hors: e.a.hors,
            annuaire: commun.cle_serveur,
        };
        self.vers_conversations(commun, cx, creation, out);
        Ok(())
    }
}
