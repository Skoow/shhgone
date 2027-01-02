//! Demandes de contact reçues : relève de la boîte de demandes, règles, décisions et renouvellement des KeyPackages.

use super::{
    Action, Commun, Ecriture, Erreur, INTERNE, INVALIDE, Identite, KP_ORDINAIRES, Mutation, Recue,
    Suite, autre_ik, ma_cle, mon_ik, secrets,
};
use crate::annuaire::{self, LOT_DEMANDES, Reponse as ReponseHttp};
use crate::coffres::{ErreurEcriture, IdIdentite};
use crate::conversations::{self, Conversations, Cx};
use crate::regles::{Decision, Ik, Regles, decider};
use shhdrop_core::encoding::b64u;
use shhdrop_salon::{
    Conversation, EntreeSignee, IdentiteCompte, Parle, boite_demandes, invitation_qr, jeton_qr,
    key_package_compte, key_package_compte_ordinaire, lire_age, nouvel_id, rejoindre_conversation,
    sceller_lien, verifier_demande, verifier_preuve_qr,
};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use zeroize::Zeroizing;

/// Décisions avant de renouveler les KeyPackages publiés.
const KP_RENOUVELER: u64 = 10;
/// Lots lus par relève (200 dépôts par boîte au plus) : un de plus serait un serveur qui ne
/// finit pas.
const TOURS: u8 = 8;

/// Demande reçue, à montrer. `pseudo` absent : entrée jointe refusée, « non vérifié » ; `qr` :
/// a scanné notre QR, remplacé depuis.
#[derive(Clone, PartialEq, Eq)]
pub struct DemandeRecue {
    /// Numéro du dépôt, à redonner à la décision.
    pub n: u64,
    pub ik: Ik,
    /// [`Decision::Nouvelle`] ou [`Decision::Seconde`].
    pub sorte: Decision,
    pub pseudo: Option<String>,
    /// Son identité est jetable, dit par le serveur ; toujours faux sans `pseudo`.
    pub jetable: bool,
    pub message: String,
    pub qr: bool,
    /// Sa photo en petit, telle que son app l'a mise : à redessiner avant de la montrer.
    pub vignette: Option<Vec<u8>>,
    /// Un contact porte ce pseudo avec une autre `IK` : à dire avant d'accepter.
    pub ik_change: bool,
}

/// Ni le message, ni le pseudo, ni l'`ik` : rien du contenu ne passe dans un journal.
impl std::fmt::Debug for DemandeRecue {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("DemandeRecue")
            .field("n", &self.n)
            .field("sorte", &self.sorte)
            .field("qr", &self.qr)
            .finish_non_exhaustive()
    }
}

struct EnAttente {
    recue: DemandeRecue,
    /// Welcome de la demande : rejoué sur une copie de l'identité gardée, à la décision.
    parle: Parle,
    mois: Option<u32>,
    welcome: Vec<u8>,
    conversation: Conversation,
    preuve: Option<[u8; 32]>,
    empreinte: [u8; 32],
    en_cours: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Choix {
    Accepter,
    /// Acceptée, hors contacts.
    Repondre,
    Refuser,
    Bloquer,
}

enum Pas {
    Coffre(u64),
    Appareil,
    Publication(u64),
    Publies,
    Rejoindre(u64),
    Accuse(u64),
}

struct EnDecision {
    demande: u64,
    n: u64,
    choix: Choix,
    pas: Pas,
    /// KeyPackages dont l'identité garde les clés, au renouvellement.
    gardes: Option<Vec<Vec<u8>>>,
    conversation: Option<Conversation>,
    /// Sa photo, qui passe à la discussion.
    vignette: Option<(Ik, Vec<u8>)>,
    /// Notre QR a été scanné : l'autre ne sait pas encore notre nom.
    par_qr: bool,
}

#[derive(Clone, Copy)]
enum Lecture {
    /// Coffre privé relu d'abord.
    Coffre(u64),
    Cle(u64),
    Lot(u64),
    /// Accusé des dépôts jetés, et la suite : le lot d'après ce dépôt, ou la fin.
    Accuse(u64, Option<(u32, u64)>),
    /// QR scanné, en cours de remplacement au coffre.
    Scan(u64),
}

struct Releve {
    demande: u64,
    tour: u8,
    apres: Option<(u32, u64)>,
    etape: Lecture,
}

/// QR affichés gardés pour la preuve : un par minute, au plus.
const AFFICHES: usize = 10;
/// Grâce accordée au badge « vérifié » après l'affichage d'un QR : deux minutes, comme la validité du
/// QR chez le serveur. Au-delà, une demande qui le prouve arrive, mais sans « vérifié » (photo d'un
/// ancien QR sur un compte trouvable).
const GRACE_QR_MS: u64 = 120_000;

/// QR neuf : son jeton posé chez le serveur, puis son secret écrit au coffre.
struct Affichage {
    demande: u64,
    neuf: Zeroizing<[u8; 16]>,
    /// Requête attendue, puis écriture.
    attend: Result<u64, u64>,
}

#[derive(Default)]
pub(super) struct Etat {
    attente: BTreeMap<u64, EnAttente>,
    /// Dépôts au Welcome refusé, laissés au serveur jusqu'au surlendemain (un autre appareil du
    /// compte peut les ouvrir).
    laisses: BTreeSet<u64>,
    /// Empreintes des demandes jugées depuis l'ouverture.
    vues: BTreeSet<[u8; 32]>,
    releve: Option<Releve>,
    decision: Option<EnDecision>,
    affichage: Option<Affichage>,
    /// Lien en cours de pose : la demande, la requête et le secret, gardé nulle part ailleurs.
    lien: Option<(u64, u64, Zeroizing<[u8; 16]>)>,
    /// États de mes liens demandés : requête, puis demande.
    etats_lien: BTreeMap<u64, u64>,
    /// QR affichés depuis l'ouverture et pas encore utilisés : une demande écrite en quelques minutes prouve
    /// encore le sien.
    affiches: VecDeque<(u64, Zeroizing<[u8; 16]>)>,
    file: VecDeque<(u64, u64, Choix)>,
}

/// `verifier_demande` au jour du dépôt (refus : pseudo absent), puis `rejoindre_conversation`
/// avec l'`ik` de la demande ; rien : Welcome refusé (autre compte, KeyPackage inconnu ou déjà
/// servi).
fn authentifier(
    nous: &IdentiteCompte,
    d: &shhdrop_salon::Demande,
    cle_serveur: &[u8; 32],
    jour: u32,
) -> Option<(Option<EntreeSignee>, Conversation)> {
    let entree = verifier_demande(d, cle_serveur, jour).ok();
    let c = rejoindre_conversation(nous, &d.welcome, &d.ik).ok()?;
    Some((entree, c))
}

/// `s_boite` et la boîte de demandes du compte.
fn boite(
    commun: &Commun,
    id: Option<IdIdentite>,
) -> Result<(Zeroizing<[u8; 32]>, [u8; 16]), Erreur> {
    let s = commun.jeu(id).and_then(|c| c.boite.clone());
    let s = s.ok_or(Erreur::IdentiteAbsente)?;
    let boite = boite_demandes(&s);
    Ok((s, boite))
}

impl Etat {
    /// Demande reçue de `ik` et pas encore tranchée : pourquoi ne pas lui en envoyer une.
    pub(super) fn de(&self, ik: &Ik) -> Option<Erreur> {
        let x = self.attente.values().find(|x| x.recue.ik == *ik)?;
        Some(match x.en_cours {
            true => Erreur::EnCours,
            false => Erreur::DejaRecue { n: x.recue.n },
        })
    }

    /// Numéro de sa demande, si elle attend une décision.
    pub(super) fn numero(&self, ik: &Ik) -> Option<u64> {
        let mut l = self.attente.values().filter(|x| !x.en_cours);
        l.find(|x| x.recue.ik == *ik).map(|x| x.recue.n)
    }

    pub(super) fn parle(&self, ik: &Ik) -> Option<&Parle> {
        let x = self.attente.values().find(|x| x.recue.ik == *ik)?;
        Some(&x.parle)
    }
}

impl Identite {
    // ------------------------------------------------------------ QR affiché

    pub(super) fn afficher_qr(&mut self, commun: &mut Commun, demande: u64, out: &mut Vec<Action>) {
        let pret = match () {
            () if self.ferme => Err(Erreur::Ferme),
            () if self.demandes.affichage.is_some() => Err(Erreur::EnCours),
            () => boite(commun, self.soi).and_then(|b| {
                let neuf = nouvel_id().map_err(Erreur::Moteur)?;
                Ok((b, Zeroizing::new(neuf)))
            }),
        };
        let ((s, boite), neuf) = match pret {
            Ok(x) => x,
            Err(e) => {
                let resultat = Err(e);
                return out.push(Action::Qr { demande, resultat });
            }
        };
        // Le dernier affiché n'a pas servi : qui vient de le scanner garde sa minute.
        let garde = commun.jeu(self.soi).and_then(|j| j.qr.as_ref());
        let garde = garde.is_some_and(|q| self.demandes.affiches.back().map(|(_, s)| s) == Some(q));
        let quoi = annuaire::poser_qr(&boite, &s, &jeton_qr(&neuf), garde);
        self.demandes.affichage = Some(Affichage {
            demande,
            neuf,
            attend: Ok(commun.demander(quoi, out)),
        });
    }

    /// Réponse à la requête `n`. Au coffre seulement maintenant : une pose ratée laisse l'ancien
    /// QR, que l'on vient peut-être de scanner, faire sa preuve.
    pub(super) fn qr_pose(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        n: u64,
        r: Option<&Recue>,
        out: &mut Vec<Action>,
    ) -> bool {
        let Some(x) = (self.demandes.affichage.as_mut()).filter(|x| x.attend == Ok(n)) else {
            return false;
        };
        let recu = match r {
            None => Err(Erreur::Reseau),
            Some(r) => annuaire::lire_rien(&r.http(cx)).map_err(Erreur::Annuaire),
        };
        match recu {
            Ok(()) => {
                x.attend = Err(commun.ecrire(self.soi, Ecriture::Qr(x.neuf.clone()), out));
            }
            Err(e) => self.finir_qr(Err(e), out),
        }
        true
    }

    /// Fin de l'écriture `n` : l'invitation à afficher.
    pub(super) fn qr_ecrit(
        &mut self,
        commun: &Commun,
        n: u64,
        r: &Result<(), Erreur>,
        out: &mut Vec<Action>,
    ) -> bool {
        let Some(x) = (self.demandes.affichage.as_ref()).filter(|x| x.attend == Err(n)) else {
            return false;
        };
        let texte = r.clone().and_then(|()| self.texte(commun, &x.neuf));
        if texte.is_ok() {
            let t = commun.maintenant;
            let l = &mut self.demandes.affiches;
            l.push_back((t, x.neuf.clone()));
            while l
                .front()
                .is_some_and(|(ts, _)| t.saturating_sub(*ts) > GRACE_QR_MS)
                || l.len() > AFFICHES
            {
                l.pop_front();
            }
        }
        self.finir_qr(texte, out);
        true
    }

    fn finir_qr(&mut self, resultat: Result<Zeroizing<String>, Erreur>, out: &mut Vec<Action>) {
        if let Some(x) = self.demandes.affichage.take() {
            let demande = x.demande;
            out.push(Action::Qr { demande, resultat });
        }
    }

    // ------------------------------------------------------------ lien d'invitation

    pub(super) fn creer_lien(&mut self, commun: &mut Commun, demande: u64, out: &mut Vec<Action>) {
        let pret = match () {
            () if self.ferme => Err(Erreur::Ferme),
            () if self.demandes.lien.is_some() => Err(Erreur::EnCours),
            () => boite(commun, self.soi).and_then(|b| {
                let alea = Zeroizing::new(nouvel_id().map_err(Erreur::Moteur)?);
                let l = sceller_lien(&ma_cle(commun, self.soi)?, &b.1, &alea);
                Ok((b, l.map_err(Erreur::Moteur)?))
            }),
        };
        match pret {
            Ok(((s, boite), l)) => {
                let quoi = annuaire::poser_lien(&boite, &s, &l);
                self.demandes.lien = Some((demande, commun.demander(quoi, out), l.secret));
            }
            Err(e) => {
                let resultat = Err(e);
                out.push(Action::Lien { demande, resultat });
            }
        }
    }

    /// Réponse à la requête `n` : le lien à partager.
    pub(super) fn lien_pose(
        &mut self,
        cx: &Cx,
        n: u64,
        r: Option<&Recue>,
        out: &mut Vec<Action>,
    ) -> bool {
        let Some((demande, _, secret)) = self.demandes.lien.take_if(|x| x.1 == n) else {
            return false;
        };
        let pose = match r {
            None => Err(Erreur::Reseau),
            Some(r) => annuaire::lire_rien(&r.http(cx)).map_err(Erreur::Annuaire),
        };
        let resultat = pose.map(|()| Zeroizing::new(b64u(&*secret)));
        out.push(Action::Lien { demande, resultat });
        true
    }

    pub(super) fn etat_lien(
        &mut self,
        commun: &mut Commun,
        demande: u64,
        couper: bool,
        out: &mut Vec<Action>,
    ) {
        let pret = match self.ferme {
            true => Err(Erreur::Ferme),
            false => boite(commun, self.soi),
        };
        match pret {
            Ok((s, boite)) => {
                let n = commun.demander(annuaire::etat_lien(&boite, &s, couper), out);
                self.demandes.etats_lien.insert(n, demande);
            }
            Err(e) => {
                let resultat = Err(e);
                out.push(Action::EtatLien { demande, resultat });
            }
        }
    }

    /// Réponse à la requête `n` : ce que valent mes liens.
    pub(super) fn lien_dit(
        &mut self,
        cx: &Cx,
        n: u64,
        r: Option<&Recue>,
        out: &mut Vec<Action>,
    ) -> bool {
        let Some(demande) = self.demandes.etats_lien.remove(&n) else {
            return false;
        };
        let resultat = match r {
            None => Err(Erreur::Reseau),
            Some(r) => annuaire::lire_etat_lien(&r.http(cx)).map_err(Erreur::Annuaire),
        };
        out.push(Action::EtatLien { demande, resultat });
        true
    }

    /// Invitation de cette identité, écrite par `forme`.
    fn texte(&self, commun: &Commun, secret: &[u8; 16]) -> Result<Zeroizing<String>, Erreur> {
        let (_, boite) = boite(commun, self.soi)?;
        let cle = ma_cle(commun, self.soi)?;
        Ok(Zeroizing::new(invitation_qr(&cle, &boite, secret)))
    }

    // ------------------------------------------------------------ relève

    pub(super) fn relever(&mut self, commun: &mut Commun, demande: u64, out: &mut Vec<Action>) {
        let refus = match () {
            () if self.ferme => Some(Erreur::Ferme),
            () if self.conversations.is_none() => Some(Erreur::IdentiteAbsente),
            () if self.demandes.releve.is_some() => Some(Erreur::EnCours),
            () => None,
        };
        if let Some(e) = refus {
            let resultat = Err(e);
            return out.push(Action::Relevees { demande, resultat });
        }
        let n = commun.relire(out);
        self.demandes.releve = Some(Releve {
            demande,
            tour: 0,
            apres: None,
            etape: Lecture::Coffre(n),
        });
    }

    /// Fin de la lecture ou de l'écriture `n` du coffre, si la relève l'attendait : le premier lot,
    /// ou la suite d'un QR remplacé (déjà changé ailleurs : la preuve est rejugée).
    pub(super) fn releve_relue(
        &mut self,
        commun: &mut Commun,
        n: u64,
        r: &Result<(), Erreur>,
        out: &mut Vec<Action>,
    ) -> bool {
        let attendue =
            |x: &&mut Releve| matches!(x.etape, Lecture::Coffre(x) | Lecture::Scan(x) if x == n);
        let Some(x) = self.demandes.releve.as_mut().filter(attendue) else {
            return false;
        };
        if let Lecture::Scan(_) = x.etape {
            let suite = match r {
                Ok(()) | Err(Erreur::Coffre(ErreurEcriture::Refusee)) => {
                    self.apres_lot(commun, None, out)
                }
                Err(e) => Err(e.clone()),
            };
            self.suite_releve(suite, out);
            return true;
        }
        let suite = r.clone().and_then(|()| match commun.cle_serveur {
            Some(_) => self.lire_lot(commun, out),
            None => {
                let q = commun.demander(annuaire::cle_annuaire(), out);
                if let Some(x) = &mut self.demandes.releve {
                    x.etape = Lecture::Cle(q);
                }
                Ok(())
            }
        });
        self.suite_releve(suite, out);
        true
    }

    fn suite_releve(&mut self, r: Result<(), Erreur>, out: &mut Vec<Action>) {
        if let Err(e) = r {
            self.finir_releve(Err(e), out);
        }
    }

    fn finir_releve(&mut self, r: Result<(), Erreur>, out: &mut Vec<Action>) {
        let Some(x) = self.demandes.releve.take() else {
            return;
        };
        // Il a accepté la nôtre entre-temps : plus rien à décider.
        let m = self.conversations.as_ref();
        let contact = |ik: &Ik| m.is_some_and(|m| m.vivante(ik));
        let d = &mut self.demandes;
        d.attente.retain(|_, a| a.en_cours || !contact(&a.recue.ik));
        let libres = d.attente.values().filter(|a| !a.en_cours);
        let resultat = r.map(|()| libres.map(|a| a.recue.clone()).collect());
        out.push(Action::Relevees {
            demande: x.demande,
            resultat,
        });
    }

    fn lire_lot(&mut self, commun: &mut Commun, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let (s, boite) = boite(commun, self.soi)?;
        let apres = self.demandes.releve.as_ref().and_then(|x| x.apres);
        let n = commun.demander(annuaire::relever(&boite, &s, apres), out);
        if let Some(x) = &mut self.demandes.releve {
            x.etape = Lecture::Lot(n);
        }
        Ok(())
    }

    /// Réponse d'une requête de la relève ou d'une décision ; faux : pas une des leurs.
    pub(super) fn reponse_demandes(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        requete: u64,
        r: Option<&Recue>,
        out: &mut Vec<Action>,
    ) -> bool {
        let r = r.map(|r| r.http(cx));
        let de_la_releve = |x: &&mut Releve| match x.etape {
            Lecture::Cle(n) | Lecture::Lot(n) | Lecture::Accuse(n, _) => n == requete,
            Lecture::Coffre(_) | Lecture::Scan(_) => false,
        };
        if let Some(x) = self.demandes.releve.as_mut().filter(de_la_releve) {
            let suite = match (x.etape, r) {
                (_, None) => Err(Erreur::Reseau),
                (Lecture::Cle(_), Some(r)) => annuaire::lire_cle_annuaire(&r)
                    .map_err(Erreur::Annuaire)
                    .and_then(|cle| {
                        commun.cle_serveur = Some(cle);
                        self.lire_lot(commun, out)
                    }),
                (Lecture::Lot(_), Some(r)) => self.lot(commun, &r, out),
                (Lecture::Accuse(_, suite), Some(r)) => annuaire::lire_rien(&r)
                    .map_err(Erreur::Annuaire)
                    .and_then(|()| self.apres_lot(commun, suite, out)),
                (Lecture::Coffre(_) | Lecture::Scan(_), _) => Ok(()),
            };
            self.suite_releve(suite, out);
            return true;
        }
        let recu = match r {
            None => Err(Erreur::Reseau),
            Some(r) => annuaire::lire_rien(&r).map_err(Erreur::Annuaire),
        };
        match self.demandes.decision.as_ref().map(|d| &d.pas) {
            Some(Pas::Publication(n)) if *n == requete => {
                if recu.is_ok() {
                    self.set_pas(Pas::Publies);
                    self.ranger(commun, Mutation::KpsPublies, Suite::KpsDecision, out);
                } else {
                    // Publication perdue : refaite à l'ouverture suivante (KeyPackages gardés).
                    self.apres_publication(commun, cx, out);
                }
            }
            Some(Pas::Accuse(n)) if *n == requete => {
                // Accusé perdu : la décision est gardée, la relève suivante jette le dépôt (déjà vu).
                self.finir_decision(commun, Ok(()), out);
            }
            _ => return false,
        }
        true
    }

    /// Un lot de dépôts : chacun ouvert, jugé, mis en attente, laissé ou jeté.
    fn lot(
        &mut self,
        commun: &mut Commun,
        r: &ReponseHttp,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        let apres = self.demandes.releve.as_ref().and_then(|x| x.apres);
        let (depots, jour) = annuaire::lire_releve(r, apres).map_err(Erreur::Annuaire)?;
        let (_, _, trousseau) = secrets(commun, self.soi)?;
        let (s, boite) = boite(commun, self.soi)?;
        let cle_serveur = commun.cle_serveur.ok_or(INVALIDE)?;
        let nous = mon_ik(commun, self.soi)?;
        let Some(m) = &self.conversations else {
            return Err(Erreur::IdentiteAbsente);
        };
        let c = commun.prive().ok_or(Erreur::IdentiteAbsente)?;
        let j = c.jeu(self.soi).ok_or(Erreur::IdentiteAbsente)?;
        // Un compte qui nous a bloqués, ou dont la conversation est terminée ou perdue, n'est plus
        // un contact : sa demande est jugée comme une première.
        let contacts = j.contacts.iter().map(|x| *x.ik());
        let contacts: Vec<Ik> = contacts
            .filter(|i| !j.bloque_par.contains(i) && m.en_conversation(i))
            .collect();
        let mut vues = self.appareil.vues.clone();
        vues.extend(self.demandes.vues.iter().map(|v| v.to_vec()));
        let d = &mut self.demandes;
        let mut jeter = Vec::new();
        for depot in &depots {
            let n = depot.n;
            if d.attente.contains_key(&n) {
                continue;
            }
            let vieux = u64::from(depot.jour) + 1 < u64::from(jour);
            if d.laisses.contains(&n) {
                if vieux {
                    d.laisses.remove(&n);
                    jeter.push(n);
                }
                continue;
            }
            let Ok((dem, empreinte)) = trousseau.ouvrir_demande(&depot.demande, &boite) else {
                jeter.push(n);
                continue;
            };
            let regles = Regles {
                contacts: &contacts,
                refuses: &j.refuses,
                bloques: &c.bloques,
                vues: &vues,
            };
            let sorte = decider(&dem.ik, &empreinte, &regles);
            let mut vue = || {
                d.vues.insert(empreinte);
                vues.push(empreinte.to_vec());
            };
            // Sans sa preuve signée de nous avoir parlé, il ne serait pas signalable.
            let parle = dem.parle.vaut(&dem.ik, &nous, jour);
            if matches!(sorte, Decision::Ignoree | Decision::DejaVue) || !parle {
                vue();
                jeter.push(n);
                continue;
            }
            let avant = d.attente.iter().find(|(_, x)| x.recue.ik == dem.ik);
            let avant = avant.map(|(n, x)| (*n, x.en_cours));
            if avant.is_some_and(|x| x.1) {
                continue;
            }
            // Welcome ouvert (clé du KeyPackage consommée en mémoire) puis aussitôt en attente.
            let a = authentifier(m.identite(), &dem, &cle_serveur, depot.jour);
            vue();
            let Some((entree, conversation)) = a else {
                if vieux {
                    jeter.push(n);
                } else {
                    d.laisses.insert(n);
                }
                continue;
            };
            // La plus récente du même compte remplace celle d'avant.
            if let Some((ancien, _)) = avant {
                d.attente.remove(&ancien);
                jeter.push(ancien);
            }
            let jetable = entree.as_ref().is_some_and(|e| e.jetable);
            let pseudo = entree.map(|e| e.pseudo);
            let ik_change = pseudo
                .as_deref()
                .is_some_and(|p| autre_ik(j, p, &dem.ik).is_some());
            let recue = DemandeRecue {
                ik_change,
                n,
                ik: dem.ik,
                sorte,
                pseudo,
                jetable,
                message: dem.message.clone(),
                qr: false,
                vignette: dem.vignette.clone(),
            };
            let x = EnAttente {
                recue,
                parle: dem.parle.clone(),
                mois: dem
                    .age
                    .and_then(|a| lire_age(&a, &dem.ik, &cle_serveur).ok()),
                welcome: dem.welcome.clone(),
                conversation,
                preuve: dem.preuve_qr,
                empreinte,
                en_cours: false,
            };
            d.attente.insert(n, x);
        }
        let suite = match depots.last() {
            Some(x) if depots.len() == LOT_DEMANDES => Some((x.jour, x.n)),
            _ => None,
        };
        if jeter.is_empty() {
            return self.apres_lot(commun, suite, out);
        }
        let n = commun.demander(annuaire::acquitter(&boite, &s, &jeter), out);
        if let Some(x) = &mut self.demandes.releve {
            x.etape = Lecture::Accuse(n, suite);
        }
        Ok(())
    }

    /// Lot plein : le suivant ; sinon le QR scanné est remplacé, puis fin.
    fn apres_lot(
        &mut self,
        commun: &mut Commun,
        suite: Option<(u32, u64)>,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        if let Some(apres) = suite {
            let Some(x) = &mut self.demandes.releve else {
                return Ok(());
            };
            x.tour += 1;
            if x.tour == TOURS {
                return Err(INVALIDE);
            }
            x.apres = Some(apres);
            return self.lire_lot(commun, out);
        }
        if !self.remplacer_qr(commun, out)? {
            self.finir_releve(Ok(()), out);
        }
        Ok(())
    }

    /// La première demande qui prouve avoir scanné un QR encore bon l'use : celui en cours est remplacé au coffre avant
    /// que rien ne soit montré, un précédent est oublié ; vrai : écriture en route. Sinon chaque demande dit si elle en
    /// vient.
    fn remplacer_qr(&mut self, commun: &mut Commun, out: &mut Vec<Action>) -> Result<bool, Erreur> {
        let now = commun.maintenant;
        let j = commun.jeu(self.soi).ok_or(Erreur::IdentiteAbsente)?;
        let Etat {
            attente, affiches, ..
        } = &mut self.demandes;
        for x in attente.values_mut() {
            x.recue.qr = j.scannes.contains(&x.recue.ik);
        }
        let Some(avant) = j.qr.clone() else {
            return Ok(false);
        };
        let use_un_qr = |x: &EnAttente| {
            let p = x.preuve.as_ref().filter(|_| !x.recue.qr)?;
            let recents = affiches
                .iter()
                .filter(|(ts, _)| now.saturating_sub(*ts) <= GRACE_QR_MS)
                .map(|(_, s)| s);
            let q = recents
                .chain([&avant])
                .find(|q| verifier_preuve_qr(q, &x.recue.ik, p))?;
            Some((x.recue.ik, q.clone()))
        };
        let Some((ik, usage)) = attente.values().find_map(use_un_qr) else {
            return Ok(false);
        };
        affiches.retain(|(_, s)| *s != usage);
        let neuf = match usage == avant {
            true => Zeroizing::new(nouvel_id().map_err(Erreur::Moteur)?),
            false => avant.clone(),
        };
        let n = commun.ecrire(self.soi, Ecriture::Scan { ik, avant, neuf }, out);
        if let Some(x) = &mut self.demandes.releve {
            x.etape = Lecture::Scan(n);
        }
        Ok(true)
    }

    // ------------------------------------------------------------ décisions

    pub(super) fn trancher(
        &mut self,
        commun: &mut Commun,
        demande: u64,
        n: u64,
        choix: Choix,
        out: &mut Vec<Action>,
    ) {
        let refus = match self.demandes.attente.get_mut(&n) {
            _ if self.ferme => Some(Erreur::Ferme),
            Some(x) if !x.en_cours => {
                x.en_cours = true;
                None
            }
            _ => Some(Erreur::DemandeInconnue),
        };
        match refus {
            Some(e) => out.push(Action::Tranchee {
                demande,
                resultat: Err(e),
            }),
            None => {
                self.demandes.file.push_back((demande, n, choix));
                self.decision_suivante(commun, out);
            }
        }
    }

    fn set_pas(&mut self, pas: Pas) {
        if let Some(d) = &mut self.demandes.decision {
            d.pas = pas;
        }
    }

    /// La décision suivante : le coffre d'abord.
    fn decision_suivante(&mut self, commun: &mut Commun, out: &mut Vec<Action>) {
        if self.demandes.decision.is_some() {
            return;
        }
        let Some((demande, n, choix)) = self.demandes.file.pop_front() else {
            return;
        };
        let Some(x) = self.demandes.attente.get(&n) else {
            return self.decision_suivante(commun, out);
        };
        let (ik, par_qr) = (x.recue.ik, x.preuve.is_some());
        // Il a accepté la nôtre entre-temps : une seconde conversation ne servirait à rien.
        let contact = |m: &Conversations| m.vivante(&ik);
        if choix != Choix::Bloquer && self.conversations.as_ref().is_some_and(contact) {
            self.demandes.attente.remove(&n);
            let resultat = match choix {
                Choix::Accepter | Choix::Repondre => Ok(()),
                _ => Err(Erreur::DemandeInconnue),
            };
            out.push(Action::Tranchee { demande, resultat });
            return self.decision_suivante(commun, out);
        }
        let quoi = match choix {
            Choix::Refuser => Ecriture::Refus { ik },
            Choix::Bloquer => Ecriture::Blocage {
                ik,
                pseudo: x.recue.pseudo.clone().unwrap_or_default(),
                depuis: commun.jour,
            },
            Choix::Accepter | Choix::Repondre => Ecriture::Contact {
                ik,
                pseudo: x.recue.pseudo.clone().unwrap_or_default(),
                jetable: x.recue.jetable,
                hors: choix == Choix::Repondre,
                verifie: x.recue.qr,
                depuis: commun.jour,
                s_conv: Zeroizing::new(*x.conversation.s_conv()),
                parle: x.parle.clone(),
                mois: x.mois,
            },
        };
        self.demandes.decision = Some(EnDecision {
            demande,
            n,
            choix,
            pas: Pas::Appareil,
            gardes: None,
            conversation: None,
            vignette: None,
            par_qr,
        });
        let n = commun.ecrire(self.soi, quoi, out);
        self.set_pas(Pas::Coffre(n));
    }

    /// Décision ratée avant d'être gardée : la demande reste en attente, rien n'est acquitté.
    fn echouer(&mut self, commun: &mut Commun, e: Erreur, out: &mut Vec<Action>) {
        let n = self.demandes.decision.as_ref().map(|d| d.n);
        if let Some(x) = n.and_then(|n| self.demandes.attente.get_mut(&n)) {
            x.en_cours = false;
        }
        self.finir_decision(commun, Err(e), out);
    }

    fn finir_decision(
        &mut self,
        commun: &mut Commun,
        resultat: Result<(), Erreur>,
        out: &mut Vec<Action>,
    ) {
        let Some(d) = self.demandes.decision.take() else {
            return;
        };
        let demande = d.demande;
        out.push(Action::Tranchee { demande, resultat });
        self.decision_suivante(commun, out);
    }

    pub(super) fn coffre_decision(
        &mut self,
        commun: &mut Commun,
        ecriture: u64,
        r: Result<(), Erreur>,
        out: &mut Vec<Action>,
    ) {
        let attendue = |d: &&mut EnDecision| matches!(d.pas, Pas::Coffre(n) if n == ecriture);
        let Some(d) = self.demandes.decision.as_mut().filter(attendue) else {
            return;
        };
        d.pas = Pas::Appareil;
        let n = d.n;
        if let Err(e) = r {
            return self.echouer(commun, e, out);
        }
        match self.garder_decision(n) {
            Ok(m) => self.ranger(commun, m, Suite::Decision, out),
            Err(e) => self.echouer(commun, e, out),
        }
    }

    /// Ce que l'appareil garde de la décision `n`. D'autres demandes attendent : l'identité gardée
    /// perd la clé du KeyPackage de celle-ci seulement (les leurs servent à les rouvrir après un
    /// arrêt de l'app). Plus aucune : elle perd les clés de tous les KeyPackages consommés ; à la
    /// dixième décision, 20 KeyPackages neufs, et les clés des lots d'avant le dernier publié sont
    /// effacées (une demande faite sur celui-ci, déjà en route, s'ouvre encore).
    fn garder_decision(&mut self, n: u64) -> Result<Mutation, Erreur> {
        let d = &self.demandes;
        let empreinte = d.attente.get(&n).map(|x| x.empreinte).unwrap_or_default();
        let seule = d.attente.keys().all(|k| *k == n);
        let (mut identite, mut neufs) = (None, None);
        if !seule {
            identite = self.sans_la_cle(n);
        } else if let Some(moi) = self.moi() {
            let moteur = Erreur::Moteur;
            if self.appareil.decisions + 1 < KP_RENOUVELER {
                identite = Some(moi.exporter().map_err(moteur)?);
            } else {
                let mut kps = vec![key_package_compte(moi).map_err(moteur)?];
                for _ in 0..KP_ORDINAIRES {
                    kps.push(key_package_compte_ordinaire(moi).map_err(moteur)?);
                }
                let mut gardes = kps.clone();
                gardes.extend(self.appareil.publies.iter().cloned());
                let t =
                    IdentiteCompte::importer(&moi.exporter().map_err(moteur)?).map_err(moteur)?;
                let refs: Vec<&[u8]> = gardes.iter().map(Vec::as_slice).collect();
                t.garder_key_packages(&refs).map_err(moteur)?;
                identite = Some(t.exporter().map_err(moteur)?);
                neufs = Some(kps);
                if let Some(d) = &mut self.demandes.decision {
                    d.gardes = Some(gardes);
                }
            }
        }
        Ok(Mutation::Decision {
            empreinte,
            identite,
            neufs,
        })
    }

    /// Identité gardée sur l'appareil, sans la clé du KeyPackage de la demande `n` : son Welcome
    /// rejoué sur une copie, qui consomme cette clé. Rien : clé déjà absente, identité inchangée.
    fn sans_la_cle(&self, n: u64) -> Option<crate::Secret> {
        let x = self.demandes.attente.get(&n)?;
        let copie = IdentiteCompte::importer(self.appareil.identite.as_ref()?).ok()?;
        rejoindre_conversation(&copie, &x.welcome, &x.recue.ik).ok()?;
        copie.exporter().ok()
    }

    /// Décision gardée sur l'appareil : la demande quitte l'attente ; KeyPackages renouvelés
    /// publiés.
    pub(super) fn decision_rangee(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        ok: bool,
        out: &mut Vec<Action>,
    ) {
        if !ok {
            return self.echouer(commun, Erreur::Rangement, out);
        }
        let Some(d) = &mut self.demandes.decision else {
            return;
        };
        if let Some(x) = self.demandes.attente.remove(&d.n) {
            d.conversation = Some(x.conversation);
            d.vignette = x.recue.vignette.map(|v| (x.recue.ik, v));
        }
        let Some(gardes) = d.gardes.take() else {
            return self.apres_publication(commun, cx, out);
        };
        let refs: Vec<&[u8]> = gardes.iter().map(Vec::as_slice).collect();
        if let Some(Err(e)) = self.moi().map(|moi| moi.garder_key_packages(&refs)) {
            return self.finir_decision(commun, Err(Erreur::Moteur(e)), out);
        }
        let quoi = match self.poser_key_packages(commun) {
            Ok(quoi) => quoi,
            Err(e) => return self.finir_decision(commun, Err(e), out),
        };
        let n = commun.demander(quoi, out);
        self.set_pas(Pas::Publication(n));
    }

    /// Accepter ou bloquer : la conversation passe aux conversations, qui la rejoignent ou ferment
    /// sa boîte ; puis l'accusé de relève.
    pub(super) fn apres_publication(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        out: &mut Vec<Action>,
    ) {
        let Some(d) = &mut self.demandes.decision else {
            return;
        };
        let conversation = d.conversation.take();
        let entree = commun.jeu(self.soi).filter(|_| d.par_qr);
        let entree = entree.and_then(|j| j.entree.clone());
        match (d.choix, conversation) {
            (choix @ (Choix::Accepter | Choix::Repondre | Choix::Bloquer), Some(c)) => {
                let demande = INTERNE | commun.suivant();
                self.set_pas(Pas::Rejoindre(demande));
                let conversation = Box::new(c);
                let e = match choix {
                    Choix::Bloquer => conversations::Evenement::BloquerDemande {
                        demande,
                        conversation,
                    },
                    _ => conversations::Evenement::Rejoindre {
                        demande,
                        conversation,
                        entree,
                    },
                };
                self.vers_conversations(commun, cx, e, out);
            }
            _ => self.accuser(commun, out),
        }
    }

    /// Fin du `Rejoindre` d'une demande acceptée, du `BloquerDemande` d'une demande bloquée.
    pub(super) fn rejointe(
        &mut self,
        commun: &mut Commun,
        demande: u64,
        r: Result<(), Erreur>,
        out: &mut Vec<Action>,
    ) {
        let attendue = |d: &&EnDecision| matches!(d.pas, Pas::Rejoindre(n) if n == demande);
        let Some(d) = self.demandes.decision.as_mut().filter(|d| attendue(&&**d)) else {
            return;
        };
        if r.is_ok()
            && matches!(d.choix, Choix::Accepter | Choix::Repondre)
            && let Some((ik, vignette)) = d.vignette.take()
        {
            out.push(Action::Vignette { ik, vignette });
        }
        match r {
            // Bloquée au coffre : c'est fait, même si sa boîte n'a pas pu être fermée.
            Err(e) if d.choix != Choix::Bloquer => self.finir_decision(commun, Err(e), out),
            _ => self.accuser(commun, out),
        }
    }

    fn accuser(&mut self, commun: &mut Commun, out: &mut Vec<Action>) {
        let Some(n) = self.demandes.decision.as_ref().map(|d| d.n) else {
            return;
        };
        match boite(commun, self.soi) {
            Ok((s, boite)) => {
                let requete = commun.demander(annuaire::acquitter(&boite, &s, &[n]), out);
                self.set_pas(Pas::Accuse(requete));
            }
            Err(e) => self.finir_decision(commun, Err(e), out),
        }
    }

    /// « Se déconnecter » : relève et décisions refusées, demandes en attente lâchées.
    pub(super) fn fermer_demandes(&mut self, out: &mut Vec<Action>) {
        self.finir_qr(Err(Erreur::Ferme), out);
        let d = std::mem::take(&mut self.demandes);
        if let Some((demande, ..)) = d.lien {
            let resultat = Err(Erreur::Ferme);
            out.push(Action::Lien { demande, resultat });
        }
        for demande in d.etats_lien.into_values() {
            let resultat = Err(Erreur::Ferme);
            out.push(Action::EtatLien { demande, resultat });
        }
        if let Some(x) = d.releve {
            out.push(Action::Relevees {
                demande: x.demande,
                resultat: Err(Erreur::Ferme),
            });
        }
        let en_cours = d.decision.map(|x| x.demande);
        for demande in en_cours.into_iter().chain(d.file.iter().map(|x| x.0)) {
            out.push(Action::Tranchee {
                demande,
                resultat: Err(Erreur::Ferme),
            });
        }
    }
}
