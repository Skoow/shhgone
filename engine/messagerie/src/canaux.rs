//! Canaux (`docs/conception/specs/2027-01-01-canaux-design.md` ; formats : `shhdrop_salon`, `canal.rs` ; serveur :
//! `server/internal/boites/canaux.go`), tenus par les conversations, sur leur connexion.
//!
//! Chaque canal avance d'un pas à la fois : tout changement est gardé d'abord, puis le pas suivant se déduit de
//! l'état gardé (`suivant`). Une coupure, à n'importe quel moment, ne demande donc rien de particulier : on
//! relit l'avis, et ce qui reste dû se refait.
//!
//! - **Abonné** : lit l'avis et ses colis, garde les clés, dépose une paire neuve après chaque colis, montre les
//!   publications, remet ses réactions et ses votes en un seul bloc.
//! - **Administrateur** : un avis à la fois ; clé neuve avant de publier si quelqu'un est parti ou si elle a sept
//!   jours ; clé et secret neufs dès qu'un administrateur part. Aucune clé n'est scellée pour un membre avant
//!   que la liste du serveur ait l'empreinte écrite dans l'avis signé.
mod etat;

use self::etat::{Attente, Changement, Cle, Etat, Paire, Phase, Sortante};
use crate::conversations::{Action, Adieu, Coffre, Cx, DernierMot, Erreur};
use crate::garde::Secret;
use crate::protocole::{self, Code, Id, IdBoite, Jeton, SurCanal};
use crate::regles::Ik;
use crate::transport::{self, Etape, Issue, Resultat, SurFichier};
use serde_json::Value;
use shhdrop_salon::{
    ABONNES_MAX, ADMINISTRATEURS_MAX, Accueil, Avis, Canal, Chaine, CleIdentite, Cles,
    DemandeCanal, Error, Fiche, IdentiteCompte, Message, MessageConv, Minuteur, Recollage, Reponse,
    SecretAdministrateurs, TAILLE_CLE_DEMANDES, TAILLE_CLE_REMISE, TAILLE_DEMANDE_CANAL,
    TAILLE_FICHE_SCELLEE, TAILLE_REPONSES, Total, cle_publication, decoder, decoder_conv,
    ecrire_totaux, effacer_json, jeton_lien_canal, lire_remise, lire_totaux, nettoyer_nom_salon,
    nouvel_id, ouvrir_accueil, ouvrir_colis_canal, ouvrir_publication, ouvrir_reponses, publier,
    sceller_accueil, sceller_auteur, sceller_colis_canal, sceller_reponses, secret_lien_canal,
    tirer_secret, trames_publication, vignette_valide,
};
use std::collections::{BTreeMap, BTreeSet};
use zeroize::Zeroizing;

const JOUR: u64 = 86_400_000;
/// Durées d'une publication, comptées depuis son heure : 1 h, 1 jour, 7 jours.
pub const MINUTEURS: [u8; 3] = [3, 4, 5];
const MINUTE: u64 = 60_000;
/// Numéros donnés ici (écritures, remises, jetons) : au-dessus de ceux des conversations, sous ceux de la tête.
pub(crate) const NUMEROS: std::ops::Range<u64> = 1 << 55..1 << 56;
/// Relecture de l'avis ; pour un administrateur, demandes et réponses chaque minute.
const RELEVE: u64 = 10 * MINUTE;
/// La clé du canal change au plus tard à la première publication après ce délai.
const CLE_JOURS: u32 = 7;
/// Demande d'entrée sans réponse : le serveur l'a effacée.
const DEMANDE_MAX: u64 = 7 * JOUR;
/// Lectures refusées de suite avant de tenir le canal pour quitté.
const INCONNUES: u32 = 3;
const ESSAIS: u32 = 5;
/// Entrées par avis : le message tient dans ce que le serveur lit d'un coup.
const ENTREES: usize = 8;
const PAGE_FICHES: usize = 200;
const PAGE_DEMANDES: usize = 5;
const PAGE_REPONSES: usize = 15;
const VUS: usize = 1_000;
const SORTIES: usize = 100;
/// Totaux d'une publication : ce qui tient dans un dépôt.
const TOTAUX: usize = 300;
/// Avance permise à l'heure d'un autre téléphone.
const AVANCE: u64 = 5 * MINUTE;

/// Canal au coffre privé. SECRET. Jamais la clé du canal ni la paire de remise : un ancien coffre les rendrait.
#[derive(Clone, PartialEq, Eq)]
pub struct AuCoffre {
    pub s: Zeroizing<[u8; 32]>,
    pub fondateur: [u8; 32],
    /// D'un administrateur.
    pub a: Option<SecretAdministrateurs>,
}

impl AuCoffre {
    /// Ce qui nomme le canal partout dans l'app.
    pub fn id(&self) -> Ik {
        *Canal::nouveau(&self.s, self.fondateur).id()
    }
}

/// Geste d'un administrateur ; un membre est désigné par l'empreinte de son jeton ([`Membre::l`]).
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Geste {
    Accepter(Jeton),
    Refuser(Jeton),
    Retirer(Jeton),
    /// Administrateur, ou simple abonné (`false`).
    Nommer(Jeton, bool),
    Nom(String),
    Photo(Option<Vec<u8>>),
    /// Des publications à venir, un de [`MINUTEURS`].
    Minuteur(u8),
    /// Lien neuf à la place de l'ancien, jusqu'à cette heure (heures depuis 1970 ; 0 : sans fin) ; `None` : plus aucun.
    Lien(Option<u32>),
}

pub enum Evenement {
    Creer {
        demande: u64,
        nom: String,
        photo: Option<Vec<u8>>,
        minuteur: u8,
    },
    /// Regarder où mène un lien ; fin : [`Action::AccueilCanal`].
    OuvrirLien {
        demande: u64,
        lien: Zeroizing<[u8; 16]>,
    },
    /// Demander à entrer ; `entree` : la nôtre, signée par l'annuaire, mise par les contacts. Fini dès que la demande
    /// est au serveur.
    Demander {
        demande: u64,
        lien: Zeroizing<[u8; 16]>,
        entree: Vec<u8>,
    },
    /// Finis dès qu'ils sont gardés ; refaits jusqu'à passer.
    Gerer {
        demande: u64,
        ik: Ik,
        gestes: Vec<Geste>,
    },
    /// Liste des membres à lire ([`Canaux::membres`]) ; [`Action::Groupe`] quand elle est là.
    Membres {
        ik: Ik,
    },
    /// Le dernier administrateur en nomme un autre d'abord, ou ferme.
    Quitter {
        demande: u64,
        ik: Ik,
    },
    Fermer {
        demande: u64,
        ik: Ik,
    },
}

impl Evenement {
    pub(crate) fn demande(&self) -> Option<u64> {
        match self {
            Self::Creer { demande, .. }
            | Self::OuvrirLien { demande, .. }
            | Self::Demander { demande, .. }
            | Self::Gerer { demande, .. }
            | Self::Quitter { demande, .. }
            | Self::Fermer { demande, .. } => Some(*demande),
            Self::Membres { .. } => None,
        }
    }
}

/// Ce que chacun sait d'un canal.
pub struct FicheCanal {
    pub nom: String,
    pub photo: Option<Vec<u8>>,
    pub minuteur: u8,
    /// Écrit par un administrateur, jamais par le serveur.
    pub membres: u16,
    /// Faux : demande d'entrée pas encore acceptée.
    pub entre: bool,
    pub administre: bool,
    /// D'un administrateur : plus de publication avant la décision du propriétaire, après un signalement dont l'auteur
    /// est introuvable.
    pub suspendu: bool,
    /// D'un administrateur : secret du lien en cours, et sa fin.
    pub lien: Option<(Zeroizing<[u8; 16]>, u32)>,
    /// La liste du serveur n'est pas celle que l'avis signe : aucune clé n'est plus remise d'ici.
    pub alerte: bool,
}

pub struct Membre {
    pub l: Jeton,
    pub ik: Ik,
    pub pseudo: String,
    /// Celle qui signe ses publications, s'il administre ([`crate::fil::Ligne::auteur`]).
    pub cle: [u8; 32],
    pub administre: bool,
}

pub(crate) enum Sortie {
    Transport(transport::Evenement),
    Action(Action),
}

enum Pas {
    Creer(Box<(Avis, Cle, SecretAdministrateurs, Vec<u8>)>),
    Entrer,
    Lire,
    Remise,
    Changer,
    Lien,
    Refuser(Jeton),
    Fiches,
    Remises(Option<Jeton>),
    Manquants,
    Remettre,
    Publier,
    Totaux(Id, u64, Vec<Total>),
    Demandes,
    Reponses,
    Repondre,
    Partir,
}

/// Lien en train d'être ouvert : par qui, et avec quoi entrer ensuite.
struct Ouverture {
    demande: u64,
    lien: Zeroizing<[u8; 16]>,
    entree: Option<Vec<u8>>,
}

pub struct Canaux {
    l: BTreeMap<IdBoite, Etat>,
    liens: BTreeMap<Id, Ouverture>,
    compte: String,
    numero: u64,
    cachee: bool,
}

/// Ce que les canaux prennent aux conversations.
pub(crate) struct Moi<'a> {
    pub identite: &'a IdentiteCompte,
    pub cle: Option<&'a CleIdentite>,
    pub pseudo: &'a str,
    pub vignette: Option<&'a [u8]>,
}

fn jour(ms: u64) -> u32 {
    (ms / JOUR) as u32
}

fn prendre<const N: usize>(o: &mut &[u8]) -> Option<[u8; N]> {
    let (x, r) = o.split_first_chunk()?;
    *o = r;
    Some(*x)
}

fn prendre_n<'a>(o: &mut &'a [u8], n: usize) -> Option<&'a [u8]> {
    let (x, r) = o.split_at_checked(n)?;
    *o = r;
    Some(x)
}

fn passagere(e: transport::Erreur) -> bool {
    use transport::Erreur::{Refus, Reseau};
    matches!(e, Reseau | Refus(Code::Limite | Code::BoitePleine))
}

/// Identifiant et heure d'une publication, si c'en est une qu'un canal montre.
fn publication(texte: &[u8]) -> Option<(Id, u64)> {
    match decoder_conv(texte) {
        Ok(Some(e)) => matches!(
            e.message,
            MessageConv::Sondage(_) | MessageConv::Epingle { .. } | MessageConv::Nettoyage
        )
        .then_some((e.id, e.heure_ms)),
        Ok(None) => decoder(texte).ok().and_then(|e| {
            matches!(
                e.message,
                Message::Texte { .. }
                    | Message::Reponse { .. }
                    | Message::Modif { .. }
                    | Message::Retrait { .. }
                    | Message::Piece { .. }
            )
            .then_some((e.id, e.heure_ms))
        }),
        Err(_) => None,
    }
}

impl Canaux {
    pub(crate) fn nouveaux(compte: String) -> Self {
        Self {
            l: BTreeMap::new(),
            liens: BTreeMap::new(),
            compte,
            numero: NUMEROS.start,
            cachee: false,
        }
    }

    /// Enregistrement d'un canal ; faux : ce n'en est pas un.
    pub(crate) fn reprendre(&mut self, moi: &Moi, octets: &[u8], version: u64) -> bool {
        let Ok(mut v) = serde_json::from_slice::<Value>(octets) else {
            return false;
        };
        let canal = v.get("canal").is_some();
        if canal
            && v.get("c").is_some_and(|c| *c == self.compte)
            && let Some(mut e) = Etat::de_json(moi.identite, &v)
        {
            e.version = version;
            e.vif.avis_du = true;
            e.vif.essais = ESSAIS;
            self.l.insert(e.boite, e);
        }
        effacer_json(&mut v);
        canal
    }

    /// Canaux du coffre privé, tous : ceux qui n'y sont plus ont été quittés ailleurs.
    pub(crate) fn coffre(
        &mut self,
        cx: &Cx,
        moi: &Moi,
        coffre: &[AuCoffre],
        out: &mut Vec<Sortie>,
    ) {
        let la: BTreeSet<Ik> = coffre.iter().map(AuCoffre::id).collect();
        for e in self.l.values_mut() {
            if e.au_coffre && !la.contains(e.c.id()) {
                e.au_coffre = false;
                e.phase = Phase::Quitter;
                e.sale = true;
            }
        }
        for x in coffre {
            let c = Canal::nouveau(&x.s, x.fondateur);
            let boite = *shhdrop_salon::cles_boite(&x.s).boite();
            if let Some(e) = self.l.get_mut(&boite) {
                let rang = |a: &Option<SecretAdministrateurs>| a.as_ref().map(|a| a.rang);
                if rang(&x.a) > rang(&e.a) {
                    e.a.clone_from(&x.a);
                    e.sale = true;
                }
                continue;
            }
            let phase = Phase::Attendre(cx.maintenant);
            if let Ok(mut e) = Etat::nouveau(moi.identite, c, phase, String::new()) {
                e.a.clone_from(&x.a);
                e.au_coffre = true;
                e.vif.avis_du = true;
                self.l.insert(boite, e);
            }
        }
        for boite in self.boites() {
            self.abonner(&boite, out);
            self.avancer(cx, &boite, out);
        }
    }

    fn boites(&self) -> Vec<IdBoite> {
        self.l.keys().copied().collect()
    }

    fn trouver(&self, ik: &Ik) -> Option<&Etat> {
        let parti = |e: &Etat| matches!(e.phase, Phase::Quitter | Phase::Fermer);
        self.l.values().find(|e| e.c.id() == ik && !parti(e))
    }

    fn trouver_mut(&mut self, ik: &Ik) -> Option<&mut Etat> {
        let boite = self.trouver(ik)?.boite;
        self.l.get_mut(&boite)
    }

    // ------------------------------------------------------------ ce que l'app lit

    pub fn canaux(&self) -> impl Iterator<Item = &Ik> {
        let parti =
            |e: &&Etat| !matches!(e.phase, Phase::Quitter | Phase::Fermer | Phase::Creer(..));
        self.l.values().filter(parti).map(|e| e.c.id())
    }

    pub fn avec(&self, ik: &Ik) -> bool {
        self.trouver(ik).is_some()
    }

    pub fn fiche(&self, ik: &Ik, maintenant: u64) -> Option<FicheCanal> {
        let e = self.trouver(ik)?;
        let a = e.avis();
        let lien = e.secret().zip(a).filter(|(_, v)| ouvert(v, maintenant));
        Some(FicheCanal {
            nom: e.nom().to_owned(),
            photo: a.and_then(|a| a.photo.clone()),
            minuteur: a.map_or(0, |a| a.minuteur as u8),
            membres: a.map_or(0, |a| a.membres),
            entre: matches!(e.phase, Phase::Membre),
            administre: e.administre(),
            suspendu: e.vif.suspendu,
            lien: lien.map(|(s, v)| (secret_lien_canal(&e.c, &s.tirage_lien(v.lien)), v.fin_lien)),
            alerte: e.vif.ecarts >= INCONNUES,
        })
    }

    /// D'un administrateur, une fois la liste lue et vérifiée.
    pub fn membres(&self, ik: &Ik) -> Option<Vec<Membre>> {
        let e = self.trouver(ik)?;
        let (_, l, _) = e.vif.fiches.as_ref().filter(|f| f.0 == e.n())?;
        let membre = |f: &Fiche| Membre {
            l: f.l,
            ik: f.ik,
            pseudo: f.pseudo.clone(),
            cle: f.cle,
            administre: e.chefs.contains(&f.cle),
        };
        Some(l.iter().map(membre).collect())
    }

    /// Demandes d'entrée, pour un administrateur ; l'entrée d'annuaire de chacune est encore à vérifier.
    pub fn demandes(&self, ik: &Ik) -> Vec<&DemandeCanal> {
        let Some(e) = self.trouver(ik) else {
            return Vec::new();
        };
        let tranchee = |l: &Jeton| {
            let vise = |g: &Geste| matches!(g, Geste::Accepter(x) | Geste::Refuser(x) if x == l);
            e.gestes.iter().any(vise)
        };
        let l = e.vif.demandes.iter().filter(|(l, _)| !tranchee(l));
        l.map(|(_, d)| d).collect()
    }

    /// Réactions et voix de la publication `id`, des nombres seulement.
    pub fn totaux(&self, ik: &Ik, id: &Id) -> Option<&Total> {
        self.trouver(ik)?.totaux.1.iter().find(|t| t.cible == *id)
    }

    /// Ma réponse à la publication `id`.
    pub fn ma_reponse(&self, ik: &Ik, id: &Id) -> Option<&Reponse> {
        let l = &self.trouver(ik)?.mes;
        l.iter().map(|x| &x.0).find(|r| r.cible == *id)
    }

    /// Publication `id` pas encore déposée.
    pub(crate) fn attend(&self, id: &Id) -> bool {
        let mut l = self.l.values().flat_map(|e| &e.sorties);
        l.any(|s| s.depot == *id || s.id == *id)
    }

    /// L'écriture `n` est celle d'un état de canal.
    pub(crate) fn range_attendu(&self, n: u64) -> bool {
        let est = |e: &Etat| matches!(e.attente, Attente::Rangement(x) if x == n);
        self.l.values().any(est)
    }

    /// L'identité finit : canaux quittés, ou fermés si elle était seule à les administrer.
    pub(crate) fn adieux(&self) -> Vec<Adieu> {
        let l = self.l.values().filter(|e| matches!(e.phase, Phase::Membre));
        let adieu = |e: &Etat| {
            let seul = e.administre() && e.chefs.len() == 1;
            Some(Adieu {
                id: nouvel_id().ok()?,
                ecriture: *e.cles_boite.ecriture(),
                membre: Some(e.jeton),
                quoi: if seul {
                    DernierMot::Fermer
                } else {
                    DernierMot::QuitterCanal(e.depart())
                },
            })
        };
        l.filter_map(adieu).collect()
    }

    pub(crate) fn tient(&self, boite: &IdBoite) -> bool {
        self.l.contains_key(boite)
    }

    /// Notre jeton dans le canal `ik`.
    pub fn jeton_de(&self, ik: &Ik) -> Option<Jeton> {
        self.trouver(ik).map(|e| e.jeton)
    }

    /// Un changement ou une publication attend encore de partir.
    pub fn en_cours(&self, ik: &Ik) -> bool {
        self.trouver(ik).is_some_and(|e| {
            !e.gestes.is_empty() || !e.sorties.is_empty() || e.en_vol.is_some() || e.lien_du
        })
    }

    /// Accès d'un fichier du canal `ik` : boîte, écriture et notre jeton.
    pub(crate) fn acces(&self, ik: &Ik) -> Option<(IdBoite, Jeton, Jeton)> {
        let e = self.trouver(ik)?;
        Some((e.boite, *e.cles_boite.ecriture(), e.jeton))
    }

    pub(crate) fn fichier_permis(&self, ik: &Ik, quoi: SurFichier) -> bool {
        let chef = self.trouver(ik).is_some_and(Etat::administre);
        chef || quoi == SurFichier::Ouvrir
    }

    // ------------------------------------------------------------ demandes de l'app

    pub(crate) fn traiter(&mut self, cx: &Cx, moi: &Moi, e: Evenement, out: &mut Vec<Sortie>) {
        let (demande, r) = match e {
            Evenement::Creer {
                demande,
                nom,
                photo,
                minuteur,
            } => match self.creer(moi, demande, &nom, photo, minuteur) {
                Ok(boite) => return self.avancer(cx, &boite, out),
                Err(e) => (demande, Err(e)),
            },
            Evenement::OuvrirLien { demande, lien } => {
                return self.ouvrir_lien(demande, lien, None, out);
            }
            Evenement::Demander {
                demande,
                lien,
                entree,
            } => return self.ouvrir_lien(demande, lien, Some(entree), out),
            Evenement::Gerer {
                demande,
                ik,
                gestes,
            } => match self.trouver_mut(&ik) {
                None => (demande, Err(Erreur::ConversationInconnue)),
                Some(e) if e.secret().is_none() => (demande, Err(Erreur::NonAdministrateur)),
                Some(_) if !gestes.iter().all(permis) => {
                    (demande, Err(Erreur::Moteur(Error::MessageInvalide)))
                }
                Some(e) => {
                    e.gestes.extend(gestes);
                    e.sale = true;
                    e.vif.reponses.push((demande, Ok(None)));
                    let boite = e.boite;
                    return self.avancer(cx, &boite, out);
                }
            },
            Evenement::Membres { ik } => {
                if let Some(e) = self.trouver_mut(&ik) {
                    e.vif.fiches_voulues = true;
                    e.vif.avis_du = true;
                    let boite = e.boite;
                    self.avancer(cx, &boite, out);
                }
                return;
            }
            Evenement::Quitter { demande, ik } => match self.trouver_mut(&ik) {
                None => (demande, Err(Erreur::ConversationInconnue)),
                Some(e) => {
                    let seul = e.avis().is_some_and(|a| a.membres == 1);
                    match e.administre() && e.chefs.len() == 1 {
                        true if !seul => (demande, Err(Erreur::DernierAdministrateur)),
                        dernier => return self.partir(cx, demande, &ik, dernier, out),
                    }
                }
            },
            Evenement::Fermer { demande, ik } => match self.trouver(&ik) {
                None => (demande, Err(Erreur::ConversationInconnue)),
                Some(e) if !e.administre() => (demande, Err(Erreur::NonAdministrateur)),
                Some(_) => return self.partir(cx, demande, &ik, true, out),
            },
        };
        out.push(Sortie::Action(Action::Reponse {
            demande,
            resultat: r,
        }));
    }

    fn partir(&mut self, cx: &Cx, demande: u64, ik: &Ik, fermer: bool, out: &mut Vec<Sortie>) {
        let Some(e) = self.trouver_mut(ik) else {
            return;
        };
        e.phase = if fermer {
            Phase::Fermer
        } else {
            Phase::Quitter
        };
        e.sale = true;
        e.vif.reponses.push((demande, Ok(None)));
        let boite = e.boite;
        out.push(Sortie::Action(Action::Terminee { ik: *ik }));
        self.avancer(cx, &boite, out);
    }

    fn creer(
        &mut self,
        moi: &Moi,
        demande: u64,
        nom: &str,
        photo: Option<Vec<u8>>,
        minuteur: u8,
    ) -> Result<IdBoite, Erreur> {
        let nom = nettoyer_nom_salon(nom).map_err(Erreur::Moteur)?;
        if !MINUTEURS.contains(&minuteur) {
            return Err(Erreur::MinuteurRefuse);
        }
        if photo.as_ref().is_some_and(|p| !vignette_valide(p)) {
            return Err(Erreur::Moteur(Error::MessageInvalide));
        }
        let s = tirer_secret().map_err(Erreur::Moteur)?;
        let fondateur = moi.identite.cle_canal(&s).map_err(Erreur::Moteur)?;
        let c = Canal::nouveau(&s, fondateur.publique());
        let phase = Phase::Creer(photo, minuteur);
        let mut e = Etat::nouveau(moi.identite, c, phase, nom).map_err(Erreur::Moteur)?;
        e.vif.demande = Some(demande);
        let boite = e.boite;
        self.l.insert(boite, e);
        Ok(boite)
    }

    fn ouvrir_lien(
        &mut self,
        demande: u64,
        lien: Zeroizing<[u8; 16]>,
        entree: Option<Vec<u8>>,
        out: &mut Vec<Sortie>,
    ) {
        let Ok(id) = nouvel_id() else {
            return;
        };
        let m = protocole::ouvrir_lien_canal(&id, &jeton_lien_canal(&lien));
        let o = Ouverture {
            demande,
            lien,
            entree,
        };
        self.liens.insert(id, o);
        out.push(Sortie::Transport(transport::Evenement::Canal {
            id,
            boite: IdBoite::default(),
            m,
        }));
    }

    fn lien_ouvert(
        &mut self,
        cx: &Cx,
        moi: &Moi,
        o: Ouverture,
        r: Result<Resultat, transport::Erreur>,
        out: &mut Vec<Sortie>,
    ) {
        let lu = match r {
            Ok(Resultat::Canal(d)) => ouvrir_accueil(&o.lien, &d).map_err(|_| Erreur::LienInconnu),
            Err(e) if passagere(e) => Err(Erreur::Reseau),
            _ => Err(Erreur::LienInconnu),
        };
        let demande = o.demande;
        let Some(entree) = o.entree else {
            let resultat = lu.map(|a| (*a.canal.id(), a.nom));
            return out.push(Sortie::Action(Action::AccueilCanal { demande, resultat }));
        };
        let resultat = match lu.and_then(|a| self.entrer(moi, &a, demande, o.lien, entree)) {
            Ok(boite) => return self.avancer(cx, &boite, out),
            Err(e) => Err(e),
        };
        out.push(Sortie::Action(Action::Reponse { demande, resultat }));
    }

    fn entrer(
        &mut self,
        moi: &Moi,
        a: &Accueil,
        demande: u64,
        lien: Zeroizing<[u8; 16]>,
        entree: Vec<u8>,
    ) -> Result<IdBoite, Erreur> {
        let phase = Phase::Demander {
            lien,
            cle_reponse: a.cle_reponse.clone(),
            entree,
        };
        let nom = a.nom.clone();
        let mut e = Etat::nouveau(moi.identite, a.canal.clone(), phase, nom);
        let e = e.as_mut().map_err(|e| Erreur::Moteur(*e))?;
        let boite = e.boite;
        match self.l.get_mut(&boite) {
            // Demande refaite : la précédente a pu être refusée sans le dire.
            Some(x) if matches!(x.phase, Phase::Attendre(_) | Phase::Demander { .. }) => {
                std::mem::swap(&mut x.phase, &mut e.phase);
                x.sale = true;
                x.vif.essais = 0;
                x.vif.pause = 0;
                x.vif.demande = Some(demande);
            }
            Some(_) => return Err(Erreur::DejaMembre),
            None => {
                e.vif.demande = Some(demande);
                let neuf =
                    Etat::nouveau(moi.identite, a.canal.clone(), Phase::Membre, String::new());
                let neuf = neuf.map_err(Erreur::Moteur)?;
                self.l.insert(boite, std::mem::replace(e, neuf));
            }
        }
        Ok(boite)
    }

    /// Ce que la discussion écrit : publication d'un administrateur ; réaction ou vote, de chacun ; le reste (vu,
    /// enregistré…) n'existe pas dans un canal et s'arrête ici.
    pub(crate) fn ecrire(
        &mut self,
        cx: &Cx,
        demande: u64,
        ik: &Ik,
        donnees: Secret,
        out: &mut Vec<Sortie>,
    ) {
        let refus = |e, out: &mut Vec<Sortie>| {
            out.push(Sortie::Action(Action::Reponse {
                demande,
                resultat: Err(e),
            }))
        };
        let Some(e) = self.trouver_mut(ik) else {
            return refus(Erreur::ConversationInconnue, out);
        };
        if !matches!(e.phase, Phase::Membre) {
            return refus(Erreur::NonAcceptee, out);
        }
        let mut rendu = None;
        if let Some((id, _)) = publication(&donnees) {
            if e.secret().is_none() {
                return refus(Erreur::NonAdministrateur, out);
            }
            if e.sorties.len() >= SORTIES {
                return refus(Erreur::PasMaintenant, out);
            }
            let Ok(depot) = nouvel_id() else {
                return refus(Erreur::Moteur(Error::MlsInterne), out);
            };
            e.sorties.push_back(Sortante {
                depot,
                id,
                texte: donnees,
                depuis: cx.maintenant,
            });
            rendu = Some(depot);
            e.sale = true;
        } else if let Some((cible, geste)) = reponse(&donnees) {
            let i = e.mes.iter().position(|(r, _)| r.cible == cible);
            let i = i.unwrap_or_else(|| {
                let r = Reponse {
                    cible,
                    emojis: Vec::new(),
                    choix: Vec::new(),
                };
                e.mes.push((r, cx.maintenant));
                e.mes.len() - 1
            });
            let r = &mut e.mes[i].0;
            match geste {
                Repondu::Emoji(x) => match r.emojis.iter().position(|y| *y == x) {
                    Some(j) => drop(r.emojis.remove(j)),
                    None => r.emojis.push(x),
                },
                Repondu::Choix(l) => r.choix = l,
            }
            (e.mes_dues, e.sale) = (true, true);
        }
        e.vif.reponses.push((demande, Ok(rendu)));
        let boite = e.boite;
        self.avancer(cx, &boite, out);
    }

    /// Publications retirées ou modifiées avant d'être parties.
    pub(crate) fn oublier(&mut self, ids: &[Id], par: Option<&Secret>) {
        for e in self.l.values_mut() {
            let vise = |s: &Sortante| ids.contains(&s.id);
            if !e.sorties.iter().any(vise) {
                continue;
            }
            // Celle qui part en ce moment est peut-être arrivée.
            let en_route = matches!(&e.attente, Attente::Requete(_, Pas::Publier));
            let premiere = e.sorties.front().filter(|_| en_route).map(|s| s.depot);
            match par {
                Some(t) => {
                    let l = e.sorties.iter_mut().filter(|s| ids.contains(&s.id));
                    l.for_each(|s| s.texte = t.clone());
                }
                None => e
                    .sorties
                    .retain(|s| !ids.contains(&s.id) || Some(s.depot) == premiere),
            }
            e.sale = true;
        }
    }

    // ------------------------------------------------------------ réponses de l'app

    pub(crate) fn jeton(
        &mut self,
        cx: &Cx,
        moi: &Moi,
        n: u64,
        jeton: Option<Vec<u8>>,
        out: &mut Vec<Sortie>,
    ) {
        let attendu = |e: &&mut Etat| matches!(e.attente, Attente::Jeton(x) if x == n);
        let Some(e) = self.l.values_mut().find(attendu) else {
            return;
        };
        e.attente = Attente::Rien;
        let boite = e.boite;
        let r = match jeton {
            Some(j) => demander_boite(cx, moi, e, &j, out),
            None => Err(Erreur::Refuse),
        };
        if let Err(x) = r {
            rater(e, x);
        }
        self.avancer(cx, &boite, out);
    }

    pub(crate) fn coffre_ecrit(
        &mut self,
        cx: &Cx,
        n: u64,
        r: Result<(), Erreur>,
        out: &mut Vec<Sortie>,
    ) {
        let attendu = |e: &&mut Etat| matches!(e.attente, Attente::Coffre(x) if x == n);
        let Some(e) = self.l.values_mut().find(attendu) else {
            return;
        };
        e.attente = Attente::Rien;
        match r {
            Ok(()) => (e.au_coffre, e.sale) = (true, true),
            Err(x) if e.vif.demande.is_some() => rater(e, x),
            Err(_) => e.vif.pause = cx.t + MINUTE,
        }
        let boite = e.boite;
        self.avancer(cx, &boite, out);
    }

    /// Faux : ce rangement n'est pas d'ici. Écriture ratée : refaite après une pause, l'état en mémoire reste le bon.
    pub(crate) fn range(&mut self, cx: &Cx, n: u64, issue: Issue, out: &mut Vec<Sortie>) {
        let attendu = |e: &&mut Etat| matches!(e.attente, Attente::Rangement(x) if x == n);
        let Some(e) = self.l.values_mut().find(attendu) else {
            return;
        };
        let boite = e.boite;
        e.attente = Attente::Rien;
        if issue != Issue::Ok {
            e.sale = true;
            e.vif.echecs += 1;
            e.vif.pause = cx.t + (1_000 << e.vif.echecs.min(6));
            return;
        }
        e.vif.echecs = 0;
        e.version += 1;
        for (demande, resultat) in e.vif.reponses.drain(..) {
            out.push(Sortie::Action(Action::Reponse { demande, resultat }));
        }
        if let Some(etape) = e.vif.faite.take() {
            fait(etape, Issue::Ok, out);
        }
        self.avancer(cx, &boite, out);
    }

    pub(crate) fn remis(&mut self, cx: &Cx, remise: u64, ok: bool, out: &mut Vec<Sortie>) {
        let attendu = |e: &&mut Etat| matches!(e.attente, Attente::Remise(x, ..) if x == remise);
        let Some(e) = self.l.values_mut().find(attendu) else {
            return;
        };
        let Attente::Remise(_, rang, id, heure) = std::mem::replace(&mut e.attente, Attente::Rien)
        else {
            return;
        };
        let boite = e.boite;
        if ok {
            e.vus.push_back((id, heure));
            while e.vus.len() > VUS {
                e.vus.pop_front();
            }
            passer(e, rang);
        } else if let Some((etape, ..)) = e.vif.etape.take() {
            fait(etape, Issue::Echec, out);
        }
        self.avancer(cx, &boite, out);
    }

    // ------------------------------------------------------------ transport

    fn abonner(&self, boite: &IdBoite, out: &mut Vec<Sortie>) {
        if let Some(e) = self
            .l
            .get(boite)
            .filter(|e| matches!(e.phase, Phase::Membre))
        {
            out.push(Sortie::Transport(transport::Evenement::Abonner {
                boite: *boite,
                lecture: e.jeton,
                depuis: e.curseur,
            }));
        }
    }

    pub(crate) fn etape(
        &mut self,
        cx: &Cx,
        etape: u64,
        boite: &IdBoite,
        quoi: Etape,
        out: &mut Vec<Sortie>,
    ) {
        let Some(e) = self.l.get_mut(boite) else {
            return fait(etape, Issue::Ok, out);
        };
        match quoi {
            Etape::Recevoir { rang, trame } => {
                match e.vif.recollage.recevoir(&e.cles_boite, rang, &trame) {
                    Some(o) => {
                        e.vif.etape = Some((etape, rang, o));
                        e.vif.relu = false;
                        return self.avancer(cx, boite, out);
                    }
                    // Le curseur gardé reste avant les morceaux d'une publication incomplète.
                    None => fait(etape, Issue::Ok, out),
                }
            }
            Etape::AJour => {
                e.vif.abonne = true;
                relever(e);
                fait(etape, Issue::Ok, out);
            }
            Etape::Relire => {
                (e.curseur, e.sale) = (0, true);
                fait(etape, Issue::Ok, out);
            }
            Etape::Refus => {
                e.vif.avis_du = true;
                fait(etape, Issue::Ok, out);
            }
            _ => fait(etape, Issue::Ok, out),
        }
        self.avancer(cx, boite, out);
    }

    /// Fermée par un administrateur : plus rien à en lire.
    pub(crate) fn fermee(&mut self, cx: &Cx, boite: &IdBoite, out: &mut Vec<Sortie>) {
        if let Some(e) = self.l.get_mut(boite) {
            finir(e, out);
            e.attente = match std::mem::replace(&mut e.attente, Attente::Rien) {
                Attente::Requete(..) | Attente::Remise(..) => Attente::Rien,
                a => a,
            };
            self.avancer(cx, boite, out);
        }
    }

    pub(crate) fn reprise(&mut self, boite: &IdBoite, out: &mut Vec<Sortie>) {
        self.abonner(boite, out);
    }

    /// Faux : cette réponse n'est pas d'ici.
    pub(crate) fn reponse(
        &mut self,
        cx: &Cx,
        moi: &Moi,
        id: Id,
        r: Result<Resultat, transport::Erreur>,
        out: &mut Vec<Sortie>,
    ) -> Option<Result<Resultat, transport::Erreur>> {
        if let Some(o) = self.liens.remove(&id) {
            self.lien_ouvert(cx, moi, o, r, out);
            return None;
        }
        let attendue = |e: &&mut Etat| matches!(&e.attente, Attente::Requete(x, _) if *x == id);
        let Some(e) = self.l.values_mut().find(attendue) else {
            return Some(r);
        };
        let boite = e.boite;
        if let Attente::Requete(_, pas) = std::mem::replace(&mut e.attente, Attente::Rien) {
            let avant = matches!(e.phase, Phase::Membre);
            repondu(cx, moi, e, pas, r, out);
            if !avant && matches!(e.phase, Phase::Membre) {
                self.abonner(&boite, out);
            }
        }
        self.avancer(cx, &boite, out);
        None
    }

    // ------------------------------------------------------------ heure

    pub(crate) fn heure(&mut self, cx: &Cx, out: &mut Vec<Sortie>) {
        for boite in self.boites() {
            if let Some(e) = self.l.get_mut(&boite)
                && !self.cachee
                && e.vif.tour <= cx.t
            {
                e.vif.tour = cx.t + MINUTE;
                e.vieillir(cx.maintenant);
                if e.administre() {
                    (e.vif.demandes_dues, e.vif.reponses_dues) = (true, true);
                }
                if e.vif.releve <= cx.t {
                    e.vif.releve = cx.t + RELEVE;
                    relever(e);
                }
            }
            self.avancer(cx, &boite, out);
        }
    }

    pub(crate) fn plan(&mut self, cx: &Cx, devant: bool, out: &mut Vec<Sortie>) {
        self.cachee = !devant;
        if devant {
            for e in self.l.values_mut() {
                relever(e);
            }
            self.heure(cx, out);
        }
    }

    pub(crate) fn reveil(&self) -> Option<u64> {
        let tour = self.l.values().map(|e| e.vif.tour);
        let tour = tour.filter(|_| !self.cachee);
        let pauses = self.l.values().map(|e| e.vif.pause);
        let pauses = pauses.filter(|a| *a > 0 && *a < u64::MAX);
        tour.chain(pauses).min()
    }

    pub(crate) fn arreter(&mut self, e: Erreur, out: &mut Vec<Sortie>) {
        for x in self.l.values_mut() {
            let l = std::mem::take(&mut x.vif.reponses).into_iter();
            for demande in l.map(|x| x.0).chain(x.vif.demande.take()) {
                let resultat = Err(e);
                out.push(Sortie::Action(Action::Reponse { demande, resultat }));
            }
        }
        for o in std::mem::take(&mut self.liens).into_values() {
            out.push(Sortie::Action(match o.entree {
                None => Action::AccueilCanal {
                    demande: o.demande,
                    resultat: Err(e),
                },
                Some(_) => Action::Reponse {
                    demande: o.demande,
                    resultat: Err(e),
                },
            }));
        }
        self.l.clear();
    }

    // ------------------------------------------------------------ un pas après l'autre

    fn avancer(&mut self, cx: &Cx, boite: &IdBoite, out: &mut Vec<Sortie>) {
        loop {
            let Some(e) = self.l.get_mut(boite) else {
                return;
            };
            if !matches!(e.attente, Attente::Rien) || e.vif.pause > cx.t {
                return;
            }
            e.vif.pause = 0;
            if matches!(e.phase, Phase::Finie) {
                if let Some(demande) = e.vif.demande.take() {
                    let resultat = Err(Erreur::Refuse);
                    out.push(Sortie::Action(Action::Reponse { demande, resultat }));
                }
                for (demande, resultat) in e.vif.reponses.drain(..) {
                    out.push(Sortie::Action(Action::Reponse { demande, resultat }));
                }
                self.numero += 2;
                let (ecriture, boite) = (self.numero, *boite);
                out.push(Sortie::Action(Action::Coffre {
                    ecriture: ecriture - 1,
                    quoi: Coffre::RetirerCanal { id: *e.c.id() },
                }));
                out.push(Sortie::Action(Action::Effacer { ecriture, boite }));
                out.push(Sortie::Transport(transport::Evenement::Oublier { boite }));
                self.l.remove(&boite);
                return;
            }
            if e.sale {
                self.numero += 1;
                e.attente = Attente::Rangement(self.numero);
                e.sale = false;
                return out.push(Sortie::Action(Action::Ranger {
                    ecriture: self.numero,
                    boite: *boite,
                    octets: e.en_octets(&self.compte),
                    version: e.version,
                    fin: None,
                }));
            }
            if !e.au_coffre && !matches!(e.phase, Phase::Quitter | Phase::Fermer) {
                self.numero += 1;
                e.attente = Attente::Coffre(self.numero);
                return out.push(Sortie::Action(Action::Coffre {
                    ecriture: self.numero,
                    quoi: Coffre::Canal(e.coffre()),
                }));
            }
            if matches!(e.phase, Phase::Creer(..) | Phase::Demander { .. }) {
                self.numero += 1;
                e.attente = Attente::Jeton(self.numero);
                let demande = self.numero;
                return out.push(Sortie::Action(Action::Jeton { demande }));
            }
            if let Some((_, rang, o)) = &e.vif.etape
                && !e.vif.avis_du
            {
                let (rang, o) = (*rang, o.clone());
                self.numero += 1;
                let n = self.numero;
                montrer(cx, e, n, rang, &o, out);
                continue;
            }
            if std::mem::take(&mut e.vif.reabonner) {
                e.vif.recollage = Recollage::default();
                self.abonner(boite, out);
                continue;
            }
            match suivant(cx, e, out) {
                Ok(true) => {}
                Ok(false) => return,
                Err(_) => e.vif.pause = cx.t + MINUTE,
            }
        }
    }
}

enum Repondu {
    Emoji(String),
    Choix(Vec<u8>),
}

fn reponse(donnees: &[u8]) -> Option<(Id, Repondu)> {
    match decoder_conv(donnees) {
        Ok(Some(e)) => match e.message {
            MessageConv::Vote { cible, choix } => Some((cible, Repondu::Choix(choix))),
            _ => None,
        },
        _ => match decoder(donnees).ok()?.message {
            Message::Reaction { cible, emoji } => Some((cible, Repondu::Emoji(emoji))),
            _ => None,
        },
    }
}

fn permis(g: &Geste) -> bool {
    match g {
        Geste::Nom(x) => nettoyer_nom_salon(x).is_ok_and(|y| y == *x),
        Geste::Photo(p) => p.as_ref().is_none_or(|p| vignette_valide(p)),
        Geste::Minuteur(m) => MINUTEURS.contains(m),
        _ => true,
    }
}

/// Le lien de l'avis mène quelque part.
fn ouvert(a: &Avis, maintenant: u64) -> bool {
    let heure = maintenant / 3_600_000;
    a.lien > 0 && (a.fin_lien == 0 || u64::from(a.fin_lien) > heure)
}

/// Fin d'un lien retiré : passée depuis longtemps.
const LIEN_RETIRE: u32 = 1;

fn fait(etape: u64, issue: Issue, out: &mut Vec<Sortie>) {
    out.push(Sortie::Transport(transport::Evenement::Fait {
        etape,
        issue,
    }));
}

fn relever(e: &mut Etat) {
    let v = &mut e.vif;
    v.avis_du = true;
    v.ecarts = 0;
    if e.administre() {
        let v = &mut e.vif;
        (v.manquants_dus, v.demandes_dues, v.reponses_dues) = (true, true, true);
    }
}

fn finir(e: &mut Etat, out: &mut Vec<Sortie>) {
    if !matches!(e.phase, Phase::Quitter | Phase::Fermer | Phase::Finie) {
        out.push(Sortie::Action(Action::Terminee { ik: *e.c.id() }));
    }
    e.phase = Phase::Finie;
    e.vif.pause = 0;
    if let Some((etape, ..)) = e.vif.etape.take() {
        fait(etape, Issue::Ok, out);
    }
}

/// Création ou demande d'entrée abandonnée.
fn rater(e: &mut Etat, x: Erreur) {
    if let Some(demande) = e.vif.demande.take() {
        e.vif.reponses.push((demande, Err(x)));
    }
    e.phase = Phase::Finie;
}

/// Étape en cours faite jusqu'au rang `rang` : dite au transport une fois gardée.
fn passer(e: &mut Etat, rang: u64) {
    if !e.vif.troue {
        e.curseur = e.curseur.max(rang);
    }
    e.vif.faite = e.vif.etape.take().map(|x| x.0);
    e.sale = true;
}

/// Publication reçue : ouverte, comparée à la suite des administrateurs, puis remise à la discussion.
fn montrer(cx: &Cx, e: &mut Etat, remise: u64, rang: u64, o: &[u8], out: &mut Vec<Sortie>) {
    let Some(avis) = e.avis() else {
        return passer(e, rang);
    };
    let ouverte: Option<Result<_, u64>> = cle_publication(o).ok().map(|v| {
        let k = e.cle(v).ok_or(v)?;
        Ok(ouvrir_publication(&e.c, &avis.chaine, k, o).ok())
    });
    let p = match ouverte {
        None => return passer(e, rang),
        // Inscrit au serveur : sans cela, un signalement ne dirait pas de quel canal il vient.
        Some(Ok(Some(p))) if e.vif.inscrites.contains(&p.auteur) => p,
        // Clé ou administrateur d'un avis pas encore lu.
        Some(_) if !e.vif.relu => {
            (e.vif.relu, e.vif.avis_du) = (true, true);
            return;
        }
        // La clé viendra d'un administrateur, sauf si une plus neuve est déjà là.
        Some(Err(v)) if v > e.derniere() => {
            e.vif.troue = true;
            return passer(e, rang);
        }
        Some(_) => return passer(e, rang),
    };
    let vieux = |t: u64| t + 7 * JOUR <= cx.maintenant || t > cx.maintenant + AVANCE;
    if p.auteur == e.ma_cle.publique() {
        return passer(e, rang);
    }
    if let Ok(Some((heure, l))) = lire_totaux(&p.texte) {
        if heure > e.totaux.0 && !vieux(heure) {
            e.totaux = (heure, l);
            out.push(Sortie::Action(Action::Groupe { ik: *e.c.id() }));
        }
        return passer(e, rang);
    }
    let Some((id, heure)) = publication(&p.texte) else {
        return passer(e, rang);
    };
    if vieux(heure) || e.vus.iter().any(|x| x.0 == id) {
        return passer(e, rang);
    }
    let minuteur = avis.minuteur as u8;
    let preuve = p.preuve(&e.c).ok().map(Box::new);
    e.attente = Attente::Remise(remise, rang, id, heure);
    out.push(Sortie::Action(Action::Message {
        remise,
        ik: *e.c.id(),
        auteur: Some(p.auteur),
        donnees: p.texte,
        minuteur,
        preuve,
    }));
}

fn envoyer(
    e: &mut Etat,
    quoi: SurCanal,
    corps: &[u8],
    pas: Pas,
    out: &mut Vec<Sortie>,
) -> Result<bool, Error> {
    let id = nouvel_id()?;
    let m = protocole::canal(&id, e.cles_boite.ecriture(), &e.jeton, quoi, corps);
    e.attente = Attente::Requete(id, pas);
    out.push(Sortie::Transport(transport::Evenement::Canal {
        id,
        boite: e.boite,
        m,
    }));
    Ok(true)
}

fn lire(
    e: &mut Etat,
    quoi: u8,
    apres: &[u8],
    pas: Pas,
    out: &mut Vec<Sortie>,
) -> Result<bool, Error> {
    let corps = [&[quoi][..], apres].concat();
    envoyer(e, SurCanal::Lire, &corps, pas, out)
}

/// Création de la boîte, ou demande d'entrée, contre `jeton`.
fn demander_boite(
    cx: &Cx,
    moi: &Moi,
    e: &mut Etat,
    jeton: &[u8],
    out: &mut Vec<Sortie>,
) -> Result<(), Erreur> {
    let cle = moi.cle.ok_or(Erreur::Refuse)?;
    let mut faire = || -> Result<(), Error> {
        let fiche = Fiche::nouvelle(&e.c, cle, &e.ma_cle, e.l, moi.pseudo)?;
        match &e.phase {
            Phase::Creer(photo, minuteur) => {
                e.paire.numero = e.paire.numero.max(1);
                let (k, a) = (tirer_secret()?, tirer_secret()?);
                let a = SecretAdministrateurs { rang: 0, a };
                let avis = Avis {
                    n: 1,
                    v: 1,
                    jour_cle: jour(cx.maintenant),
                    cle_due: false,
                    minuteur: Minuteur::depuis((*minuteur).into()).ok_or(Error::EnTeteInvalide)?,
                    lien: 0,
                    fin_lien: 0,
                    nom: e.nom.clone(),
                    photo: photo.clone(),
                    membres: 1,
                    liste: a.empreinte_liste(&e.c, std::slice::from_ref(&fiche)),
                    cle_reponse: a.cle_reponse()?,
                    anciens: Vec::new(),
                    chaine: Chaine::default(),
                };
                let scelle = avis.sceller(&e.c, &e.ma_cle)?;
                let remise = e.ma_cle.remise(&e.c, e.paire.numero, &e.paire.alea)?;
                let pose = Pose {
                    administre: true,
                    neuf: Some((fiche.sceller(&e.c, &a)?, remise)),
                    colis: None,
                };
                let corps = corps(
                    &avis,
                    &scelle,
                    &[],
                    &[(e.l, pose)],
                    &[e.ma_cle.publique()],
                    jeton,
                );
                let pas = Pas::Creer(Box::new((avis, k, a, scelle)));
                envoyer(e, SurCanal::Changer, &corps, pas, out)?;
            }
            Phase::Demander {
                lien,
                cle_reponse,
                entree,
            } => {
                let remise = e.ma_cle.remise(&e.c, 1, &e.paire.alea)?;
                let d = DemandeCanal {
                    fiche,
                    remise,
                    entree_signee: entree.clone(),
                    vignette: moi.vignette.map(<[u8]>::to_vec),
                };
                let o = d.sceller(&e.c, cle_reponse)?;
                let id = nouvel_id()?;
                let lien = jeton_lien_canal(lien);
                let m = protocole::demander_entree(&id, &lien, &e.l, &o, jeton);
                e.paire.numero = 1;
                e.attente = Attente::Requete(id, Pas::Entrer);
                out.push(Sortie::Transport(transport::Evenement::Canal {
                    id,
                    boite: IdBoite::default(),
                    m,
                }));
            }
            _ => {}
        }
        Ok(())
    };
    faire().map_err(Erreur::Moteur)
}

/// Membre ajouté (fiche scellée et clé de remise) ou changé, et sa clé : numéro de sa clé de remise et colis.
struct Pose {
    administre: bool,
    neuf: Option<(Vec<u8>, Vec<u8>)>,
    colis: Option<(u32, Vec<u8>)>,
}

impl Pose {
    fn ecrire(&self, l: &Jeton, o: &mut Vec<u8>) {
        o.extend_from_slice(l);
        o.push(
            u8::from(self.administre)
                | u8::from(self.neuf.is_some()) << 1
                | u8::from(self.colis.is_some()) << 2,
        );
        if let Some((fiche, remise)) = &self.neuf {
            o.extend_from_slice(fiche);
            o.extend_from_slice(remise);
        }
        if let Some((numero, colis)) = &self.colis {
            o.extend_from_slice(&numero.to_be_bytes());
            o.extend_from_slice(colis);
        }
    }
}

/// Corps de `0x12`.
fn corps(
    a: &Avis,
    avis: &[u8],
    retires: &[Jeton],
    poses: &[(Jeton, Pose)],
    chefs: &[[u8; 32]],
    jeton: &[u8],
) -> Vec<u8> {
    let mut o = [&a.n.to_be_bytes()[..], &a.v.to_be_bytes()].concat();
    o.extend_from_slice(&(avis.len() as u16).to_be_bytes());
    o.extend_from_slice(avis);
    o.push(retires.len() as u8);
    retires.iter().for_each(|l| o.extend_from_slice(l));
    o.push(poses.len() as u8);
    poses.iter().for_each(|(l, p)| p.ecrire(l, &mut o));
    o.push(chefs.len() as u8);
    chefs.iter().for_each(|c| o.extend_from_slice(c));
    o.extend_from_slice(jeton);
    o
}

// ---------------------------------------------------------------- pas suivant

/// Lance ce qui reste dû, une chose à la fois ; faux : rien pour l'instant.
fn suivant(cx: &Cx, e: &mut Etat, out: &mut Vec<Sortie>) -> Result<bool, Error> {
    match e.phase {
        Phase::Quitter => {
            let corps = e.depart();
            return envoyer(e, SurCanal::Quitter, &corps, Pas::Partir, out);
        }
        Phase::Fermer => {
            let id = nouvel_id()?;
            e.attente = Attente::Requete(id, Pas::Partir);
            out.push(Sortie::Transport(transport::Evenement::FermerBoite {
                id,
                boite: e.boite,
                lecture: e.jeton,
            }));
            return Ok(true);
        }
        _ => {}
    }
    if e.vif.avis_du {
        return lire(e, 0, &[], Pas::Lire, out);
    }
    if !matches!(e.phase, Phase::Membre) {
        return Ok(false);
    }
    if let Some((p, lu)) = &e.prochaine {
        let remise = e.ma_cle.remise(&e.c, p.numero, &p.alea)?;
        let corps = [&lu.to_be_bytes()[..], &remise].concat();
        return envoyer(e, SurCanal::PoserRemise, &corps, Pas::Remise, out);
    }
    if let Some(a) = e.secret().cloned()
        && administrer(cx, e, &a, out)?
    {
        return Ok(true);
    }
    if e.mes_dues {
        let Some(avis) = e.avis() else {
            return Ok(false);
        };
        let l: Vec<Reponse> = e.mes.iter().map(|x| x.0.clone()).collect();
        let n = e.mes_numero.max(cx.maintenant) + 1;
        let scelle = sceller_reponses(&e.c, &e.ma_cle, &e.l, &avis.cle_reponse, n, &l);
        match scelle {
            Ok(o) => {
                e.mes_numero = n;
                return envoyer(e, SurCanal::Repondre, &o, Pas::Repondre, out);
            }
            // Trop de réponses vivantes : la plus vieille s'en va.
            Err(Error::TropGrand) if !e.mes.is_empty() => {
                e.mes.remove(0);
                e.sale = true;
                return Ok(true);
            }
            Err(x) => return Err(x),
        }
    }
    Ok(false)
}

fn administrer(
    cx: &Cx,
    e: &mut Etat,
    a: &SecretAdministrateurs,
    out: &mut Vec<Sortie>,
) -> Result<bool, Error> {
    let Some((n, v)) = e.avis().map(|a| (a.n, a.v)) else {
        return Ok(false);
    };
    if let Some(Geste::Refuser(l)) = e.gestes.front() {
        let l = *l;
        return envoyer(e, SurCanal::RefuserDemande, &l, Pas::Refuser(l), out);
    }
    // App relancée : les demandes acceptées sont encore à relire.
    let connue = |g: &Geste| !matches!(g, Geste::Accepter(l) if !e.vif.demandes.contains_key(l));
    if !e.vif.demandes_lues && e.en_vol.is_none() && !e.gestes.iter().all(connue) {
        let apres = e.vif.marque_demandes.to_be_bytes();
        return lire(e, 3, &apres, Pas::Demandes, out);
    }
    let alerte = e.vif.ecarts >= INCONNUES;
    let liste = e.vif.fiches.as_ref().is_some_and(|f| f.0 == n);
    let perdue = e.cle(v).is_none();
    let publie = !e.sorties.is_empty();
    let vieille = e
        .avis()
        .is_some_and(|a| a.cle_due || a.jour_cle + CLE_JOURS <= jour(cx.maintenant));
    let neuve = perdue || publie && vieille;
    if !alerte && (!e.gestes.is_empty() || e.vif.partis || neuve) {
        return match liste {
            false => fiches(e, out),
            true => changer(cx, e, a, neuve, out),
        };
    }
    if e.lien_du {
        return poser_lien(cx, e, a, out);
    }
    if !alerte && (e.servie < v || e.vif.manquants_dus) {
        if e.vif.manquants.is_empty() {
            let apres = e.vif.apres;
            return lire(e, 1, &apres, Pas::Manquants, out);
        }
        return match liste {
            false => fiches(e, out),
            true => remettre(e, a, v, out),
        };
    }
    let ouverte = e.servie >= v && !e.vif.suspendu;
    if let Some(s) = e.sorties.front().filter(|_| ouverte) {
        let (depot, texte) = (s.depot, s.texte.clone());
        return deposer(e, depot, None, &texte, Pas::Publier, out);
    }
    if e.vif.demandes_dues {
        let apres = e.vif.marque_demandes.to_be_bytes();
        return lire(e, 3, &apres, Pas::Demandes, out);
    }
    if e.vif.fiches_voulues && !liste && !alerte {
        return fiches(e, out);
    }
    if e.vif.reponses_dues {
        let apres = e.vif.marque_reponses.to_be_bytes();
        return lire(e, 4, &apres, Pas::Reponses, out);
    }
    if !alerte && !e.vif.blocs.is_empty() {
        if !liste {
            return fiches(e, out);
        }
        compter(e, a);
    }
    if e.vif.totaux_a <= cx.t && !vieille && ouverte {
        let l = totaux(e);
        if !e.vif.recues.is_empty() && l != e.totaux.1 {
            e.vif.totaux_a = cx.t + MINUTE;
            let heure = cx.maintenant.max(e.totaux.0 + 1);
            let texte = Zeroizing::new(ecrire_totaux(heure, &l));
            let (depot, avant) = (nouvel_id()?, e.totaux_depot);
            let pas = Pas::Totaux(depot, heure, l);
            return deposer(e, depot, avant, &texte, pas, out);
        }
    }
    Ok(false)
}

fn deposer(
    e: &mut Etat,
    depot: Id,
    retire: Option<Id>,
    texte: &[u8],
    pas: Pas,
    out: &mut Vec<Sortie>,
) -> Result<bool, Error> {
    let (Some(a), Some(k)) = (e.avis(), e.avis().and_then(|a| e.cle(a.v))) else {
        return Ok(false);
    };
    let bloc = match &e.vif.serveur {
        _ if matches!(pas, Pas::Totaux(..)) => Vec::new(),
        Some((fiche, cle)) => sceller_auteur(&e.c, fiche, cle)?,
        None => return Ok(false),
    };
    let o = publier(&e.c, &e.ma_cle, a.v, k, texte, &bloc)?;
    let trames = trames_publication(&e.cles_boite, a.minuteur, &o)?;
    e.attente = Attente::Requete(depot, pas);
    out.push(Sortie::Transport(transport::Evenement::Deposer {
        id: depot,
        ecriture: *e.cles_boite.ecriture(),
        membre: Some(e.jeton),
        trames,
        retire,
    }));
    Ok(true)
}

fn fiches(e: &mut Etat, out: &mut Vec<Sortie>) -> Result<bool, Error> {
    let apres = e.vif.page.last().map_or([0; 32], |x| x.1.l);
    lire(e, 2, &apres, Pas::Fiches, out)
}

/// Clé en cours scellée pour ceux qui l'attendent, après avoir vérifié leur fiche et leur clé de remise.
fn remettre(
    e: &mut Etat,
    a: &SecretAdministrateurs,
    v: u64,
    out: &mut Vec<Sortie>,
) -> Result<bool, Error> {
    let Some(k) = e.cle(v) else {
        return Ok(false);
    };
    let Some((_, liste, _)) = &e.vif.fiches else {
        return Ok(false);
    };
    let (mut lot, mut n) = (Vec::new(), 0u8);
    for (l, remise) in &e.vif.manquants {
        let Some(f) = liste.iter().find(|f| f.l == *l) else {
            continue;
        };
        let chef = e.chefs.contains(&f.cle);
        let Ok(r) = lire_remise(&e.c, &f.cle, remise) else {
            continue;
        };
        let cles = Cles {
            k: k.clone(),
            a: chef.then(|| a.clone()),
        };
        let Ok(colis) = sceller_colis_canal(&e.c, &e.ma_cle, v, &r, &cles) else {
            continue;
        };
        let pose = Pose {
            administre: chef,
            neuf: None,
            colis: Some((r.numero, colis)),
        };
        pose.ecrire(l, &mut lot);
        n += 1;
    }
    if let Some((l, _)) = e.vif.manquants.last() {
        e.vif.apres = *l;
    }
    e.vif.manquants.clear();
    if n == 0 {
        return Ok(true);
    }
    let corps = [&v.to_be_bytes()[..], &[n], &lot].concat();
    envoyer(e, SurCanal::Remettre, &corps, Pas::Remettre, out)
}

fn poser_lien(
    cx: &Cx,
    e: &mut Etat,
    a: &SecretAdministrateurs,
    out: &mut Vec<Sortie>,
) -> Result<bool, Error> {
    let Some(avis) = e.avis() else {
        return Ok(false);
    };
    let corps = match ouvert(avis, cx.maintenant) {
        false => Vec::new(),
        true => {
            let tirage = a.tirage_lien(avis.lien);
            let jeton = jeton_lien_canal(&secret_lien_canal(&e.c, &tirage));
            let accueil = sceller_accueil(&e.c, &e.ma_cle, &tirage, avis)?;
            [
                &protocole::empreinte_lien(&jeton)[..],
                &avis.fin_lien.to_be_bytes(),
                &accueil,
            ]
            .concat()
        }
    };
    envoyer(e, SurCanal::PoserLien, &corps, Pas::Lien, out)
}

/// Avis suivant : départs, gestes de la file, clé neuve s'il en faut une. Gardé, puis envoyé.
fn changer(
    cx: &Cx,
    e: &mut Etat,
    a: &SecretAdministrateurs,
    neuve: bool,
    out: &mut Vec<Sortie>,
) -> Result<bool, Error> {
    if let Some((corps, _)) = e.en_vol.as_ref().and_then(|x| x.corps.as_ref()) {
        let corps = corps.clone();
        return envoyer(e, SurCanal::Changer, &corps, Pas::Changer, out);
    }
    let (Some(avant), Some((_, liste, partis))) = (e.avis(), &e.vif.fiches) else {
        return Ok(false);
    };
    let mut x = avant.clone();
    let mut liste = liste.clone();
    let mut retires: Vec<Jeton> = Vec::new();
    let (mut neufs, mut abaisses, mut nomme) = (Vec::new(), Vec::new(), None);
    let (mut secret, mut lien, mut faits) = (false, false, 0);
    let chef = |x: &Avis, f: &Fiche| {
        let l = x.chaine.administrateurs(&e.c);
        l.is_ok_and(|l| l.contains(&f.cle))
    };
    let moi = e.ma_cle.publique();
    let (v, v_suivante) = (avant.v, avant.v + 1);
    for f in partis {
        if chef(&x, f) {
            (x.chaine).ajouter(&e.c, &e.ma_cle, f.cle, false, v_suivante)?;
            secret = true;
        }
        x.cle_due = true;
        retires.push(f.l);
    }
    for g in &e.gestes {
        match g {
            Geste::Refuser(_) => break,
            Geste::Accepter(l) => {
                if neufs.len() >= ENTREES || retires.contains(l) {
                    break;
                }
                let d = e.vif.demandes.get(l);
                let place = liste.len() < ABONNES_MAX && !liste.iter().any(|f| f.l == *l);
                if let Some(d) = d.filter(|_| place) {
                    liste.push(d.fiche.clone());
                    neufs.push((d.fiche.clone(), d.remise.clone()));
                }
            }
            Geste::Retirer(l) => {
                if neufs.iter().any(|n: &(Fiche, _)| n.0.l == *l) || retires.len() >= 255 {
                    break;
                }
                let Some(f) = liste.iter().find(|f| f.l == *l && f.cle != moi).cloned() else {
                    faits += 1;
                    continue;
                };
                if chef(&x, &f) {
                    (x.chaine).ajouter(&e.c, &e.ma_cle, f.cle, false, v_suivante)?;
                    secret = true;
                }
                liste.retain(|f| f.l != *l);
                x.cle_due = true;
                retires.push(*l);
            }
            Geste::Nommer(l, oui) => {
                if nomme.is_some() || !abaisses.is_empty() {
                    break;
                }
                let f = liste.iter().find(|f| f.l == *l && f.cle != moi).cloned();
                let places = x.chaine.administrateurs(&e.c)?.len() < ADMINISTRATEURS_MAX;
                if let Some(f) = f.filter(|f| chef(&x, f) != *oui && (places || !oui)) {
                    let depuis = if *oui { v } else { v_suivante };
                    let r = (x.chaine).ajouter(&e.c, &e.ma_cle, f.cle, *oui, depuis);
                    match (r, oui) {
                        // Suite pleine : le geste est abandonné.
                        (Err(_), _) => {}
                        (Ok(()), true) => nomme = Some(*l),
                        (Ok(()), false) => {
                            abaisses.push(*l);
                            secret = true;
                        }
                    }
                }
            }
            Geste::Nom(n) => {
                lien |= x.nom != *n;
                x.nom.clone_from(n);
            }
            Geste::Photo(p) => x.photo.clone_from(p),
            Geste::Minuteur(m) => {
                x.minuteur = Minuteur::depuis((*m).into()).unwrap_or(x.minuteur);
            }
            Geste::Lien(fin) => {
                lien = true;
                x.fin_lien = fin.unwrap_or(LIEN_RETIRE);
                x.lien += u16::from(fin.is_some());
            }
        }
        faits += 1;
    }
    if secret || neuve {
        // Les autres administrateurs reçoivent la clé dans le même geste : il faut leurs clés de remise.
        x.v = v_suivante;
        (x.jour_cle, x.cle_due) = (jour(cx.maintenant), false);
    }
    let k = (x.v > v).then(tirer_secret).transpose()?;
    let a_neuf = match secret {
        true => {
            let (s, ancien) = a.suivant(&e.c)?;
            x.anciens.push(ancien);
            x.cle_reponse = s.cle_reponse()?;
            lien = true;
            Some(s)
        }
        false => None,
    };
    let chefs = x.chaine.administrateurs(&e.c)?;
    lien |= chefs != e.chefs;
    let autres: Vec<&Fiche> = liste
        .iter()
        .filter(|f| f.cle != moi && chefs.contains(&f.cle))
        .filter(|f| k.is_some() || Some(f.l) == nomme)
        .collect();
    let lues = e.vif.remises.as_ref().filter(|r| r.0 == avant.n);
    let lues = lues.filter(|r| nomme.is_none() || r.1 == nomme);
    if !autres.is_empty() && lues.is_none() {
        return lire(e, 5, &nomme.unwrap_or_default(), Pas::Remises(nomme), out);
    }
    let a_courant = a_neuf.as_ref().unwrap_or(a);
    let Some(cle) = k.as_ref().or_else(|| e.cle(v)) else {
        return Ok(false);
    };
    let sceller = |f: &Fiche, remise: &[u8], chef: bool| -> Result<(u32, Vec<u8>), Error> {
        let r = lire_remise(&e.c, &f.cle, remise)?;
        let cles = Cles {
            k: cle.clone(),
            a: chef.then(|| a_courant.clone()),
        };
        let o = sceller_colis_canal(&e.c, &e.ma_cle, x.v, &r, &cles)?;
        Ok((r.numero, o))
    };
    let mut poses = Vec::new();
    for f in autres {
        let Some(r) = lues.and_then(|r| r.2.get(&f.l)) else {
            // Parti depuis l'avis : il sera dans la liste relue.
            e.vif.avis_du = true;
            return Ok(true);
        };
        let pose = Pose {
            administre: true,
            neuf: None,
            colis: Some(sceller(f, r, true)?),
        };
        poses.push((f.l, pose));
    }
    for l in abaisses {
        let pose = Pose {
            administre: false,
            neuf: None,
            colis: None,
        };
        poses.push((l, pose));
    }
    for (f, remise) in &neufs {
        let pose = Pose {
            administre: false,
            neuf: Some((f.sceller(&e.c, a_courant)?, remise.clone())),
            colis: Some(sceller(f, remise, false)?),
        };
        poses.push((f.l, pose));
    }
    x.n += 1;
    x.membres = liste.len() as u16;
    x.liste = a_courant.empreinte_liste(&e.c, &liste);
    let avis = x.sceller(&e.c, &e.ma_cle)?;
    let corps = corps(&x, &avis, &retires, &poses, &chefs, &[]);
    e.en_vol = Some(Changement {
        avis,
        k,
        a: a_neuf,
        gestes: faits,
        lien,
        corps: Some((corps, liste)),
    });
    e.sale = true;
    Ok(true)
}

/// Réponses d'un membre, avec le secret d'aujourd'hui ou celui d'un avis d'avant.
fn compter(e: &mut Etat, a: &SecretAdministrateurs) {
    let (Some(avis), Some((_, liste, _))) = (e.avis(), &e.vif.fiches) else {
        return;
    };
    let mut lues = Vec::new();
    for (l, o) in &e.vif.blocs {
        let Some(f) = liste.iter().find(|f| f.l == *l) else {
            continue;
        };
        let secrets = (0..=a.rang).rev();
        let secrets = secrets.filter_map(|r| a.ancien(&e.c, &avis.anciens, r).ok());
        let mut lu = secrets.filter_map(|s| ouvrir_reponses(&e.c, &s, f, o).ok());
        if let Some((n, r)) = lu.next()
            && e.vif.recues.get(l).is_none_or(|x| n > x.0)
        {
            lues.push((*l, (n, r)));
        }
    }
    e.vif.recues.extend(lues);
    e.vif.blocs.clear();
}

/// Réponses des membres d'aujourd'hui aux publications encore là, comptées.
fn totaux(e: &Etat) -> Vec<Total> {
    let Some((_, liste, _)) = &e.vif.fiches else {
        return e.totaux.1.clone();
    };
    let vivantes: BTreeSet<&Id> = e.vus.iter().map(|x| &x.0).collect();
    let mut l: BTreeMap<Id, (BTreeMap<&str, u16>, Vec<u16>)> = BTreeMap::new();
    let la = |x: &&(&Jeton, &(u64, Vec<Reponse>))| liste.iter().any(|f| f.l == *x.0);
    let recues: Vec<_> = e.vif.recues.iter().collect();
    for r in recues.iter().filter(la).flat_map(|x| &x.1.1) {
        if !vivantes.contains(&r.cible) || r.emojis.is_empty() && r.choix.is_empty() {
            continue;
        }
        let t = l.entry(r.cible).or_default();
        for x in &r.emojis {
            *t.0.entry(x).or_default() += 1;
        }
        for &i in &r.choix {
            let i = usize::from(i);
            if t.1.len() <= i {
                t.1.resize(i + 1, 0);
            }
            t.1[i] += 1;
        }
    }
    let total = |(cible, (emojis, choix)): (Id, (BTreeMap<&str, u16>, Vec<u16>))| Total {
        cible,
        emojis: emojis.into_iter().map(|(x, n)| (x.to_owned(), n)).collect(),
        choix,
    };
    l.into_iter().map(total).take(TOTAUX).collect()
}

// ---------------------------------------------------------------- réponses du serveur

fn repondu(
    cx: &Cx,
    moi: &Moi,
    e: &mut Etat,
    pas: Pas,
    r: Result<Resultat, transport::Erreur>,
    out: &mut Vec<Sortie>,
) {
    use transport::Erreur::{Conflit, Ferme, Refus};
    let d = match r {
        Ok(Resultat::Canal(d)) => d,
        Ok(_) => Vec::new(),
        Err(Ferme | Conflit) => return e.vif.pause = u64::MAX,
        Err(transport::Erreur::BoiteFermee | Refus(Code::Fermee)) => return finir(e, out),
        Err(x) => return refuse(cx, e, &pas, x, out),
    };
    e.vif.echecs = 0;
    // Parti pendant ce temps : la réponse d'avant ne nous y ramène pas.
    if matches!(e.phase, Phase::Quitter | Phase::Fermer) && !matches!(pas, Pas::Partir) {
        return;
    }
    match pas {
        Pas::Creer(x) => {
            let (avis, k, a, scelle) = *x;
            e.poser_avis(scelle, avis);
            e.prendre_cle(1, k, cx.maintenant);
            e.a = Some(a);
            (e.phase, e.servie, e.sale) = (Phase::Membre, 1, true);
            // Le coffre n'a pas encore le secret des administrateurs.
            (e.au_coffre, e.vif.avis_du) = (false, true);
            let demande = e.vif.demande.take();
            e.vif.reponses.extend(demande.map(|d| (d, Ok(None))));
            out.push(Sortie::Action(Action::Rentre { ik: *e.c.id() }));
        }
        Pas::Entrer => {
            (e.phase, e.sale) = (Phase::Attendre(cx.maintenant), true);
            e.vif.releve = cx.t + RELEVE;
            let demande = e.vif.demande.take();
            e.vif.reponses.extend(demande.map(|d| (d, Ok(None))));
        }
        Pas::Lire => {
            e.vif.avis_du = false;
            e.vif.inconnues = 0;
            if lu(cx, moi, e, &d, out).is_none() {
                e.vif.pause = cx.t + MINUTE;
            }
        }
        Pas::Remise => {
            if let Some((p, _)) = e.prochaine.take() {
                (e.paire, e.sale) = (p, true);
            }
        }
        Pas::Changer => adopter(cx, e, out),
        Pas::Lien => (e.lien_du, e.sale) = (false, true),
        Pas::Refuser(l) => {
            e.vif.demandes.remove(&l);
            e.gestes.pop_front();
            e.sale = true;
        }
        Pas::Fiches => page_fiches(e, &d),
        Pas::Remises(de) => {
            let l = membres_et(&d, TAILLE_CLE_REMISE);
            let l = l.into_iter().map(|(l, _, o)| (l, o.to_vec())).collect();
            e.vif.remises = Some((e.n(), de, l));
        }
        Pas::Manquants => {
            let l = membres_et(&d, TAILLE_CLE_REMISE).into_iter();
            e.vif.manquants = l.map(|(l, _, o)| (l, o.to_vec())).collect();
            if e.vif.manquants.is_empty() {
                (e.vif.manquants_dus, e.vif.apres) = (false, [0; 32]);
                let v = e.avis().map_or(0, |a| a.v);
                e.sale |= e.servie != v;
                e.servie = v;
            }
        }
        Pas::Remettre => {}
        Pas::Publier => {
            if let Some(s) = e.sorties.pop_front() {
                e.vus.push_back((s.id, cx.maintenant));
            }
            e.sale = true;
        }
        Pas::Totaux(depot, heure, l) => {
            (e.totaux, e.totaux_depot) = ((heure, l), Some(depot));
            e.sale = true;
            out.push(Sortie::Action(Action::Groupe { ik: *e.c.id() }));
        }
        Pas::Demandes => demandes(e, &d, out),
        Pas::Reponses => {
            let mut o = &d[..];
            let mut n = 0;
            while let (Some(marque), Some(l), Some(bloc)) = (
                prendre::<8>(&mut o).map(u64::from_be_bytes),
                prendre::<32>(&mut o),
                prendre_n(&mut o, TAILLE_REPONSES),
            ) {
                e.vif.marque_reponses = e.vif.marque_reponses.max(marque);
                e.vif.blocs.insert(l, bloc.to_vec());
                n += 1;
            }
            e.vif.reponses_dues = n == PAGE_REPONSES;
        }
        Pas::Repondre => (e.mes_dues, e.sale) = (false, true),
        Pas::Partir => finir(e, out),
    }
}

/// Refus du serveur, ou coupure.
fn refuse(cx: &Cx, e: &mut Etat, pas: &Pas, x: transport::Erreur, out: &mut Vec<Sortie>) {
    let attendre = |e: &mut Etat| {
        e.vif.echecs += 1;
        e.vif.pause = cx.t + (1_000 << e.vif.echecs.min(6));
    };
    let code = match x {
        transport::Erreur::Refus(c) => Some(c),
        _ => None,
    };
    if matches!(e.phase, Phase::Quitter | Phase::Fermer) && !matches!(pas, Pas::Partir) {
        return attendre(e);
    }
    if matches!(pas, Pas::Creer(_) | Pas::Entrer) {
        e.vif.essais += 1;
        if code == Some(Code::Jeton) {
            out.push(Sortie::Action(Action::Reponse {
                demande: u64::MAX,
                resultat: Err(Erreur::Jeton),
            }));
        }
        return match code {
            // Déjà créé, ou déjà membre : une réponse s'était perdue.
            Some(Code::Requete | Code::Perime) if e.vif.essais > 1 => {
                (e.phase, e.sale) = (Phase::Attendre(cx.maintenant), true);
                e.vif.avis_du = true;
            }
            _ if e.vif.essais >= ESSAIS => rater(e, Erreur::Reseau),
            None | Some(Code::Limite | Code::Jeton) => attendre(e),
            Some(Code::BoitePleine) => rater(e, Erreur::CanalPlein),
            Some(Code::BoiteInconnue) => rater(e, Erreur::LienInconnu),
            Some(_) => rater(e, Erreur::Refuse),
        };
    }
    match (pas, code) {
        (Pas::Changer, None) => {
            // Peut-être arrivé : l'avis le dira.
            e.vif.avis_du = true;
            attendre(e);
        }
        (_, None | Some(Code::Limite | Code::BoitePleine)) => attendre(e),
        (Pas::Partir, Some(_)) => finir(e, out),
        (Pas::Lire, Some(Code::BoiteInconnue)) => inconnu(cx, e, out),
        (Pas::Changer, Some(_)) => {
            // Un autre administrateur est passé avant, ou un membre vient de partir.
            if code == Some(Code::Requete) {
                e.vif.echecs += 1;
            }
            if e.vif.echecs >= INCONNUES
                && let Some(x) = e.en_vol.take()
            {
                e.gestes.drain(..x.gestes.min(e.gestes.len()));
                e.vif.echecs = 0;
            }
            (e.en_vol, e.sale) = (None, true);
            (e.vif.fiches, e.vif.remises) = (None, None);
            e.vif.avis_du = true;
            e.vif.demandes_dues = true;
        }
        (Pas::Remise, Some(Code::Requete)) => {
            // Numéro déjà pris : l'avis dit lequel.
            (e.prochaine, e.sale) = (None, true);
            e.vif.avis_du = true;
        }
        (Pas::Refuser(_), Some(_)) => {
            e.gestes.pop_front();
            (e.sale, e.vif.avis_du) = (true, true);
        }
        (Pas::Publier, Some(Code::Trame)) => {
            e.sorties.pop_front();
            e.sale = true;
        }
        (_, Some(_)) => {
            // Plus administrateur, clé remplacée, colis en attente : à relire.
            e.vif.avis_du = true;
            attendre(e);
        }
    }
}

fn inconnu(cx: &Cx, e: &mut Etat, out: &mut Vec<Sortie>) {
    match e.phase {
        Phase::Attendre(t) if t + DEMANDE_MAX > cx.maintenant => e.vif.avis_du = false,
        Phase::Attendre(_) => finir(e, out),
        _ => {
            e.vif.inconnues += 1;
            if e.vif.inconnues >= INCONNUES {
                return finir(e, out);
            }
            e.vif.pause = cx.t + 5_000;
        }
    }
}

/// `l` ‖ octet ‖ bloc de `taille`.
fn membres_et(d: &[u8], taille: usize) -> Vec<(Jeton, u8, &[u8])> {
    let (mut o, mut l) = (d, Vec::new());
    while let (Some(x), Some([genre]), Some(bloc)) = (
        prendre::<32>(&mut o),
        prendre::<1>(&mut o),
        prendre_n(&mut o, taille),
    ) {
        l.push((x, genre, bloc));
    }
    l
}

/// Avis, rôle, clés inscrites, clé du serveur d'un administrateur, colis. `None` : réponse refusée, l'état ne change
/// pas.
fn lu(cx: &Cx, moi: &Moi, e: &mut Etat, d: &[u8], out: &mut Vec<Sortie>) -> Option<()> {
    let mut o = d;
    let _ = (prendre::<8>(&mut o)?, prendre::<8>(&mut o)?);
    let numero = u32::from_be_bytes(prendre(&mut o)?);
    let [role] = prendre(&mut o)?;
    let n = u16::from_be_bytes(prendre(&mut o)?);
    let octets = prendre_n(&mut o, n.into())?;
    let [n] = prendre(&mut o)?;
    let inscrites: Option<Vec<_>> = (0..n).map(|_| prendre(&mut o)).collect();
    let inscrites = inscrites?;
    let cle_serveur = match role & 1 {
        0 => None,
        _ => Some(prendre_n(&mut o, TAILLE_CLE_DEMANDES)?),
    };
    let avis = Avis::ouvrir(&e.c, octets, e.avis()).ok()?;
    e.vif.inscrites = inscrites;
    let suspendu = role & 4 != 0;
    if std::mem::replace(&mut e.vif.suspendu, suspendu) != suspendu {
        out.push(Sortie::Action(Action::Groupe { ik: *e.c.id() }));
    }
    e.vif.serveur = cle_serveur.zip(moi.cle).and_then(|(cle, ik)| {
        let fiche = Fiche::nouvelle(&e.c, ik, &e.ma_cle, e.l, moi.pseudo).ok()?;
        Some((fiche, cle.to_vec()))
    });
    if let Some(x) = &e.en_vol {
        if x.avis == octets {
            adopter(cx, e, out);
        } else if avis.n > e.n() || x.corps.is_none() {
            (e.en_vol, e.sale) = (None, true);
        }
    }
    if avis.n > e.n() {
        e.poser_avis(octets.to_vec(), avis);
        e.sale = true;
        out.push(Sortie::Action(Action::Groupe { ik: *e.c.id() }));
    }
    if !matches!(e.phase, Phase::Membre) {
        (e.phase, e.sale) = (Phase::Membre, true);
        out.push(Sortie::Action(Action::Rentre { ik: *e.c.id() }));
    }
    if !e.administre() && e.a.is_some() {
        (e.a, e.au_coffre, e.sale) = (None, false, true);
        e.gestes.clear();
    }
    if e.administre() && role & 2 != 0 {
        e.vif.partis = true;
    }
    colis(cx, e, numero, o);
    Some(())
}

fn colis(cx: &Cx, e: &mut Etat, numero: u32, mut o: &[u8]) {
    if let Some((p, _)) = e.prochaine.take_if(|(p, _)| p.numero == numero) {
        (e.paire, e.sale) = (p, true);
    }
    let notre = e.paire.numero == numero;
    let avant = e.derniere();
    let (mut pris, mut rates) = (false, false);
    while let (Some(v), Some(n)) = (
        prendre::<8>(&mut o).map(u64::from_be_bytes),
        prendre::<2>(&mut o).map(u16::from_be_bytes),
    ) {
        let Some(x) = prendre_n(&mut o, n.into()) else {
            break;
        };
        let chaine = e.avis().map(|a| a.chaine.clone()).unwrap_or_default();
        let Some(c) = Some(())
            .filter(|()| notre)
            .and_then(|()| ouvrir_colis_canal(&e.c, &chaine, v, &e.paire.alea, x).ok())
        else {
            rates = true;
            continue;
        };
        pris = true;
        e.prendre_cle(v, c.k, cx.maintenant);
        let attendue = e.avis().map(|a| a.cle_reponse.clone());
        if let Some(a) = c.a.filter(|a| a.cle_reponse().ok() == attendue)
            && e.a.as_ref() != Some(&a)
        {
            (e.a, e.au_coffre) = (Some(a), false);
        }
    }
    e.sale |= pris;
    if e.derniere() > avant && std::mem::take(&mut e.vif.troue) {
        // À relire depuis la première publication fermée.
        e.vif.reabonner = true;
    }
    if (pris || rates || !notre) && e.prochaine.is_none() {
        let perdu = !notre || rates && !pris;
        if let Ok(p) = Paire::neuve(numero + 1) {
            let lu = if perdu { 0 } else { e.derniere() };
            (e.prochaine, e.sale) = (Some((p, lu)), true);
        }
    }
}

/// L'avis envoyé est celui du canal.
fn adopter(cx: &Cx, e: &mut Etat, out: &mut Vec<Sortie>) {
    let Some(x) = e.en_vol.take() else {
        return;
    };
    let Ok(avis) = Avis::ouvrir(&e.c, &x.avis, e.avis()) else {
        return;
    };
    for g in e.gestes.drain(..x.gestes.min(e.gestes.len())) {
        if let Geste::Accepter(l) = g {
            e.vif.demandes.remove(&l);
        }
    }
    if let Some(k) = x.k {
        e.prendre_cle(avis.v, k, cx.maintenant);
        e.vif.manquants.clear();
        e.vif.apres = [0; 32];
    }
    if let Some(a) = x.a {
        (e.a, e.au_coffre) = (Some(a), false);
    }
    // Un abonné que personne n'a pu servir dans le même geste (administrateur abaissé).
    e.vif.fiches = x.corps.map(|(_, l)| (avis.n, l, Vec::new()));
    e.vif.remises = None;
    e.vif.partis = false;
    let connu = avis.lien > 0;
    e.poser_avis(x.avis, avis);
    e.lien_du |= x.lien && connu;
    e.vif.echecs = 0;
    e.sale = true;
    out.push(Sortie::Action(Action::Groupe { ik: *e.c.id() }));
}

/// Une page de la liste ; à la dernière, l'empreinte de l'avis doit être la sienne.
fn page_fiches(e: &mut Etat, d: &[u8]) {
    let (Some(avis), Some(a)) = (e.avis().cloned(), e.secret().cloned()) else {
        return;
    };
    let l = membres_et(d, TAILLE_FICHE_SCELLEE);
    let finie = l.len() < PAGE_FICHES;
    let lues = l.iter().map(|(l, genre, o)| {
        let f = Fiche::ouvrir(&e.c, &a, &avis.anciens, l, o).ok()?;
        Some((*genre == 2, f))
    });
    let lues: Option<Vec<_>> = lues.collect();
    let juste = lues.map(|l| e.vif.page.extend(l)).is_some();
    if juste && !finie && e.vif.page.len() <= 2 * ABONNES_MAX {
        return;
    }
    let page = std::mem::take(&mut e.vif.page);
    let toutes: Vec<Fiche> = page.iter().map(|x| x.1.clone()).collect();
    if !juste || a.empreinte_liste(&e.c, &toutes) != avis.liste {
        // Un autre avis est peut-être passé pendant la lecture.
        e.vif.ecarts += 1;
        e.vif.avis_du = true;
        return;
    }
    let (partis, la): (Vec<_>, Vec<_>) = page.into_iter().partition(|x| x.0);
    let sans = |l: Vec<(bool, Fiche)>| l.into_iter().map(|x| x.1).collect();
    let (la, partis): (Vec<Fiche>, Vec<Fiche>) = (sans(la), sans(partis));
    e.vif.ecarts = 0;
    e.vif.partis = !partis.is_empty();
    e.vif.fiches = Some((avis.n, la, partis));
    e.vif.fiches_voulues = false;
}

fn demandes(e: &mut Etat, d: &[u8], out: &mut Vec<Sortie>) {
    let (mut o, mut n) = (d, 0);
    let Some(a) = e.secret().cloned() else {
        return;
    };
    let anciens = e.avis().map(|a| a.anciens.clone()).unwrap_or_default();
    while let (Some(marque), Some(l), Some(bloc)) = (
        prendre::<8>(&mut o).map(u64::from_be_bytes),
        prendre::<32>(&mut o),
        prendre_n(&mut o, TAILLE_DEMANDE_CANAL),
    ) {
        e.vif.marque_demandes = e.vif.marque_demandes.max(marque);
        let secrets = (0..=a.rang).rev();
        let secrets = secrets.filter_map(|r| a.ancien(&e.c, &anciens, r).ok());
        let mut lue = secrets.filter_map(|s| DemandeCanal::ouvrir(&e.c, &s, &l, bloc).ok());
        match lue.next() {
            Some(d) => drop(e.vif.demandes.insert(l, d)),
            // Illisible pour tous : elle prendrait une place pendant sept jours.
            None => e.gestes.push_back(Geste::Refuser(l)),
        }
        n += 1;
    }
    e.vif.demandes_dues = n == PAGE_DEMANDES;
    e.vif.demandes_lues |= n < PAGE_DEMANDES;
    if n > 0 {
        e.sale = true;
        out.push(Sortie::Action(Action::Groupe { ik: *e.c.id() }));
    }
}
