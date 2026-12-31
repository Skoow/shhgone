//! Demandes de contact reçues : relève de la boîte de demandes, règles, demandes croisées,
//! décisions et renouvellement des KeyPackages, portés de `releverDemandes`, `trancher`,
//! `accepter`, `refuser` et `bloquer` de `web/src/contacts/contacts.ts`.

use super::{
    Action, Commun, Ecriture, Erreur, INTERNE, INVALIDE, Identite, KP_ORDINAIRES, Mutation, Recue,
    Suite, autre_ik, secrets,
};
use crate::annuaire::{self, LOT_DEMANDES, Reponse as ReponseHttp};
use crate::coffres::{ErreurEcriture, IdIdentite};
use crate::conversations::{self, Cx, Sortante};
use crate::garde::Refusee;
use crate::regles::{Decision, Ik, Regles, decider};
use shhdrop_salon::{
    CleIdentite, Conversation, EntreeSignee, IdentiteCompte, boite_demandes, invitation_qr,
    jeton_qr, key_package_compte, key_package_compte_ordinaire, nouvel_id, rejoindre_conversation,
    verifier_demande, verifier_preuve_qr,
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
    welcome: Vec<u8>,
    conversation: Conversation,
    preuve: Option<[u8; 32]>,
    /// Déjà gardée pour une demande refusée, reprise.
    empreinte: Option<[u8; 32]>,
    /// Jour du dépôt.
    jour: u32,
    /// La nôtre lui est déjà partie, la sienne gagne : acceptée sans geste.
    croisee: bool,
    en_cours: bool,
}

impl EnAttente {
    fn refusee(&self) -> Result<Refusee, Erreur> {
        Ok(Refusee {
            ik: self.recue.ik,
            jour: self.jour,
            pseudo: self.recue.pseudo.clone(),
            jetable: self.recue.jetable,
            qr: self.preuve.is_some(),
            mls: self.conversation.exporter().map_err(Erreur::Moteur)?,
        })
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Choix {
    Accepter,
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
    /// Demande de l'app ; aucune : demande croisée acceptée par la relève.
    demande: Option<u64>,
    n: u64,
    ik: Ik,
    choix: Choix,
    pas: Pas,
    /// KeyPackages dont l'identité garde les clés, au renouvellement.
    gardes: Option<Vec<Vec<u8>>>,
    conversation: Option<Conversation>,
    /// Notre QR a été scanné : l'autre ne sait pas encore notre nom.
    par_qr: bool,
}

enum Lecture {
    /// Coffre privé relu d'abord.
    Coffre(u64),
    Cle(u64),
    Lot(u64),
    /// Accusé des dépôts jetés, et la suite : le lot d'après ce dépôt, ou la fin.
    Accuse(u64, Option<(u32, u64)>),
    /// QR scanné, en cours de remplacement au coffre.
    Scan(u64),
    Croisees,
}

struct Releve {
    demande: u64,
    tour: u8,
    apres: Option<(u32, u64)>,
    etape: Lecture,
}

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
    file: VecDeque<(Option<u64>, u64, Choix)>,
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
        let quoi = annuaire::poser_qr(&boite, &s, &jeton_qr(&neuf));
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
        let texte = r.clone().and_then(|()| {
            let (_, boite) = boite(commun, self.soi)?;
            let j = commun.jeu(self.soi).ok_or(Erreur::IdentiteAbsente)?;
            let g = j.identite.as_ref().ok_or(Erreur::IdentiteAbsente)?;
            let cle = CleIdentite::depuis_graine(g);
            Ok(Zeroizing::new(invitation_qr(&cle, &boite, &x.neuf)))
        });
        self.finir_qr(texte, out);
        true
    }

    fn finir_qr(&mut self, resultat: Result<Zeroizing<String>, Erreur>, out: &mut Vec<Action>) {
        if let Some(x) = self.demandes.affichage.take() {
            let demande = x.demande;
            out.push(Action::Qr { demande, resultat });
        }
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
        if let Lecture::Scan(_) = std::mem::replace(&mut x.etape, Lecture::Croisees) {
            let suite = match r {
                Ok(()) | Err(Erreur::Coffre(ErreurEcriture::Refusee)) => {
                    self.apres_lot(commun, None, out)
                }
                Err(e) => Err(e.clone()),
            };
            self.suite_releve(commun, suite, out);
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
        self.suite_releve(commun, suite, out);
        true
    }

    fn suite_releve(&mut self, commun: &mut Commun, r: Result<(), Erreur>, out: &mut Vec<Action>) {
        if let Err(e) = r {
            self.finir_releve(commun, Err(e), out);
        }
    }

    fn finir_releve(&mut self, commun: &mut Commun, r: Result<(), Erreur>, out: &mut Vec<Action>) {
        let Some(x) = self.demandes.releve.take() else {
            return;
        };
        // Les croisées pas encore acceptées le seront à la relève suivante.
        let d = &mut self.demandes;
        for (_, n, _) in d.file.iter().filter(|x| x.0.is_none()) {
            if let Some(a) = d.attente.get_mut(n) {
                a.en_cours = false;
            }
        }
        d.file.retain(|x| x.0.is_some());
        if (self.appareil.refusees.iter()).any(|r| r.echue(commun.jour)) {
            self.ranger(commun, Mutation::Menage, Suite::Rien, out);
        }
        let d = &self.demandes;
        let libres = d.attente.values().filter(|a| !a.en_cours);
        let resultat = r.map(|()| libres.map(|a| a.recue.clone()).collect());
        out.push(Action::Relevees {
            demande: x.demande,
            resultat,
        });
        self.decision_suivante(commun, out);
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
            Lecture::Croisees | Lecture::Coffre(_) | Lecture::Scan(_) => false,
        };
        if let Some(x) = self.demandes.releve.as_mut().filter(de_la_releve) {
            let etape = std::mem::replace(&mut x.etape, Lecture::Croisees);
            let suite = match (etape, r) {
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
                (Lecture::Croisees | Lecture::Coffre(_) | Lecture::Scan(_), _) => Ok(()),
            };
            self.suite_releve(commun, suite, out);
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
                self.finir_decision(commun, cx, Ok(()), out);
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
        let (cle, _, trousseau) = secrets(commun, self.soi)?;
        let (s, boite) = boite(commun, self.soi)?;
        let cle_serveur = commun.cle_serveur.ok_or(INVALIDE)?;
        let mon_ik = cle.ik();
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
            if matches!(sorte, Decision::Ignoree | Decision::DejaVue) {
                vue();
                jeter.push(n);
                continue;
            }
            // Demandes croisées : celle de la plus petite `ik` gagne. La nôtre gagne : la sienne
            // est jetée (il acceptera la nôtre) ; la sienne gagne : acceptée sans geste (nous
            // l'avions demandé), la nôtre retirée. La nôtre gagne, mais n'est peut-être jamais
            // partie : la sienne attend un geste, comme une demande ordinaire.
            let croisee = match m.sortante(&dem.ik) {
                Some(Sortante::EnAttente) => true,
                Some(Sortante::PasEnvoyee) => dem.ik < mon_ik,
                _ => false,
            };
            if croisee && mon_ik < dem.ik {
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
                if ancien < INTERNE {
                    jeter.push(ancien);
                }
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
            };
            let x = EnAttente {
                recue,
                welcome: dem.welcome.clone(),
                conversation,
                preuve: dem.preuve_qr,
                empreinte: Some(empreinte),
                jour: depot.jour,
                croisee,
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

    /// Lot plein : le suivant ; sinon le QR scanné est remplacé, les demandes croisées gagnantes
    /// sont acceptées, puis fin.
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
        if self.remplacer_qr(commun, out)? {
            return Ok(());
        }
        let d = &mut self.demandes;
        let croisees = d
            .attente
            .iter_mut()
            .filter(|(_, x)| x.croisee && !x.en_cours);
        for (n, x) in croisees {
            x.en_cours = true;
            d.file.push_back((None, *n, Choix::Accepter));
        }
        self.decision_suivante(commun, out);
        self.fin_des_croisees(commun, out);
        Ok(())
    }

    /// La première demande qui prouve avoir scanné le QR en cours l'use : remplacé au coffre avant
    /// que rien ne soit montré ; vrai : écriture en route. Sinon chaque demande dit si elle en
    /// vient.
    fn remplacer_qr(&mut self, commun: &mut Commun, out: &mut Vec<Action>) -> Result<bool, Erreur> {
        let j = commun.jeu(self.soi).ok_or(Erreur::IdentiteAbsente)?;
        let attente = &mut self.demandes.attente;
        for x in attente.values_mut() {
            x.recue.qr = j.scannes.contains(&x.recue.ik);
        }
        let Some(avant) = j.qr.clone() else {
            return Ok(false);
        };
        let use_le_qr = |x: &&EnAttente| {
            let p = x.preuve.as_ref();
            !x.recue.qr && p.is_some_and(|p| verifier_preuve_qr(&avant, &x.recue.ik, p))
        };
        let Some(ik) = attente.values().find(use_le_qr).map(|x| x.recue.ik) else {
            return Ok(false);
        };
        let neuf = Zeroizing::new(nouvel_id().map_err(Erreur::Moteur)?);
        let n = commun.ecrire(self.soi, Ecriture::Scan { ik, avant, neuf }, out);
        if let Some(x) = &mut self.demandes.releve {
            x.etape = Lecture::Scan(n);
        }
        Ok(true)
    }

    /// Plus de demande croisée à accepter : la relève rend les demandes en attente.
    fn fin_des_croisees(&mut self, commun: &mut Commun, out: &mut Vec<Action>) {
        let d = &self.demandes;
        let reste = d.decision.as_ref().is_some_and(|x| x.demande.is_none())
            || d.file.iter().any(|x| x.0.is_none());
        if !reste && matches!(d.releve.as_ref().map(|x| &x.etape), Some(Lecture::Croisees)) {
            self.finir_releve(commun, Ok(()), out);
        }
    }

    // ------------------------------------------------------------ décisions

    /// Demande en attente de celui que nous demandons, ou refusée et reprise : l'accepter suffit.
    /// Une seconde, dans l'autre sens, laisserait chacun « en attente » si son `ik` est la plus
    /// petite, et dirait le refus à une app modifiée.
    pub(super) fn sa_demande(&mut self, commun: &mut Commun) -> Result<Option<u64>, Erreur> {
        let Some(a) = self.envoi.as_ref().map(|e| &e.a) else {
            return Ok(None);
        };
        let ik = a.fiche.ik;
        let attente = &mut self.demandes.attente;
        if let Some((n, x)) = attente.iter_mut().find(|(_, x)| x.recue.ik == ik) {
            if x.en_cours {
                return Err(Erreur::EnCours);
            }
            x.recue.pseudo = a.pseudo.clone().or(x.recue.pseudo.take());
            // Son QR scanné : « vérifié ».
            x.recue.qr |= a.secret_qr.is_some();
            return Ok(Some(*n));
        }
        let gardee = |r: &&Refusee| r.ik == ik && !r.echue(commun.jour);
        let Some(r) = self.appareil.refusees.iter().find(gardee) else {
            return Ok(None);
        };
        let conversation = Conversation::importer(&r.mls).map_err(Erreur::Moteur)?;
        let n = INTERNE | commun.suivant();
        let recue = DemandeRecue {
            n,
            ik,
            sorte: Decision::Seconde,
            pseudo: a.pseudo.clone().or_else(|| r.pseudo.clone()),
            jetable: a.fiche.jetable,
            message: String::new(),
            qr: a.secret_qr.is_some(),
            ik_change: false,
        };
        let x = EnAttente {
            recue,
            welcome: Vec::new(),
            conversation,
            // Déjà jugée ; seule sa présence compte.
            preuve: r.qr.then_some([0; 32]),
            empreinte: None,
            jour: r.jour,
            croisee: false,
            en_cours: false,
        };
        attente.insert(n, x);
        Ok(Some(n))
    }

    pub(super) fn trancher(
        &mut self,
        commun: &mut Commun,
        demande: Option<u64>,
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
        match (refus, demande) {
            (Some(e), Some(demande)) => out.push(Action::Tranchee {
                demande,
                resultat: Err(e),
            }),
            (Some(_), None) => {}
            (None, _) => {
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
        let quoi = match choix {
            Choix::Refuser => Ecriture::Refus { ik },
            Choix::Bloquer => Ecriture::Blocage {
                ik,
                pseudo: x.recue.pseudo.clone().unwrap_or_default(),
                depuis: commun.jour,
            },
            Choix::Accepter => Ecriture::Contact {
                ik,
                pseudo: x.recue.pseudo.clone().unwrap_or_default(),
                jetable: x.recue.jetable,
                verifie: x.recue.qr,
                depuis: commun.jour,
                s_conv: Zeroizing::new(*x.conversation.s_conv()),
            },
        };
        self.demandes.decision = Some(EnDecision {
            demande,
            n,
            ik,
            choix,
            pas: Pas::Appareil,
            gardes: None,
            conversation: None,
            par_qr,
        });
        let n = commun.ecrire(self.soi, quoi, out);
        self.set_pas(Pas::Coffre(n));
    }

    /// Décision ratée avant d'être gardée : la demande reste en attente, rien n'est acquitté.
    fn echouer(&mut self, commun: &mut Commun, cx: &Cx, e: Erreur, out: &mut Vec<Action>) {
        let n = self.demandes.decision.as_ref().map(|d| d.n);
        if let Some(x) = n.and_then(|n| self.demandes.attente.get_mut(&n)) {
            x.en_cours = false;
        }
        self.finir_decision(commun, cx, Err(e), out);
    }

    fn finir_decision(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        r: Result<(), Erreur>,
        out: &mut Vec<Action>,
    ) {
        let Some(d) = self.demandes.decision.take() else {
            return;
        };
        match (d.demande, r) {
            (Some(demande), resultat) => out.push(Action::Tranchee { demande, resultat }),
            (None, Ok(())) => {
                let e = conversations::Evenement::Remplacee { ik: d.ik };
                self.vers_conversations(commun, cx, e, out);
                self.fin_des_croisees(commun, out);
            }
            (None, Err(e)) => return self.finir_releve(commun, Err(e), out),
        }
        self.decision_suivante(commun, out);
    }

    pub(super) fn coffre_decision(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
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
            return self.echouer(commun, cx, e, out);
        }
        match self.garder_decision(n) {
            Ok(m) => self.ranger(commun, m, Suite::Decision, out),
            Err(e) => self.echouer(commun, cx, e, out),
        }
    }

    /// Ce que l'appareil garde de la décision `n`. D'autres demandes attendent : l'identité gardée
    /// perd la clé du KeyPackage de celle-ci seulement (les leurs servent à les rouvrir après un
    /// arrêt de l'app). Plus aucune : elle perd les clés de tous les KeyPackages consommés ; à la
    /// dixième décision, 20 KeyPackages neufs, et les clés des lots d'avant le dernier publié sont
    /// effacées (une demande faite sur celui-ci, déjà en route, s'ouvre encore).
    fn garder_decision(&mut self, n: u64) -> Result<Mutation, Erreur> {
        let d = &self.demandes;
        let x = d.attente.get(&n).ok_or(Erreur::DemandeInconnue)?;
        let (ik, empreinte) = (x.recue.ik, x.empreinte);
        let refus = matches!(&d.decision, Some(d) if d.choix == Choix::Refuser);
        let refusee = refus.then(|| x.refusee()).transpose()?;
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
            ik,
            refusee,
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
            return self.echouer(commun, cx, Erreur::Rangement, out);
        }
        let Some(d) = &mut self.demandes.decision else {
            return;
        };
        d.conversation = self.demandes.attente.remove(&d.n).map(|x| x.conversation);
        let Some(gardes) = d.gardes.take() else {
            return self.apres_publication(commun, cx, out);
        };
        let refs: Vec<&[u8]> = gardes.iter().map(Vec::as_slice).collect();
        if let Some(Err(e)) = self.moi().map(|moi| moi.garder_key_packages(&refs)) {
            return self.finir_decision(commun, cx, Err(Erreur::Moteur(e)), out);
        }
        let quoi = match self.poser_key_packages(commun) {
            Ok(quoi) => quoi,
            Err(e) => return self.finir_decision(commun, cx, Err(e), out),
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
            (choix @ (Choix::Accepter | Choix::Bloquer), Some(c)) => {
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
            _ => self.accuser(commun, cx, out),
        }
    }

    /// Fin du `Rejoindre` d'une demande acceptée, du `BloquerDemande` d'une demande bloquée.
    pub(super) fn rejointe(
        &mut self,
        commun: &mut Commun,
        cx: &Cx,
        demande: u64,
        r: Result<(), Erreur>,
        out: &mut Vec<Action>,
    ) {
        let attendue = |d: &&EnDecision| matches!(d.pas, Pas::Rejoindre(n) if n == demande);
        let Some(d) = self.demandes.decision.as_ref().filter(attendue) else {
            return;
        };
        match r {
            // Bloquée au coffre : c'est fait, même si sa boîte n'a pas pu être fermée.
            Err(e) if d.choix != Choix::Bloquer => self.finir_decision(commun, cx, Err(e), out),
            _ => self.accuser(commun, cx, out),
        }
    }

    fn accuser(&mut self, commun: &mut Commun, cx: &Cx, out: &mut Vec<Action>) {
        let Some(n) = self.demandes.decision.as_ref().map(|d| d.n) else {
            return;
        };
        // Reprise après un refus : son dépôt est déjà acquitté.
        if n >= INTERNE {
            return self.finir_decision(commun, cx, Ok(()), out);
        }
        match boite(commun, self.soi) {
            Ok((s, boite)) => {
                let requete = commun.demander(annuaire::acquitter(&boite, &s, &[n]), out);
                self.set_pas(Pas::Accuse(requete));
            }
            Err(e) => self.finir_decision(commun, cx, Err(e), out),
        }
    }

    /// « Se déconnecter » : relève et décisions refusées, demandes en attente lâchées.
    pub(super) fn fermer_demandes(&mut self, out: &mut Vec<Action>) {
        self.finir_qr(Err(Erreur::Ferme), out);
        let d = std::mem::take(&mut self.demandes);
        if let Some(x) = d.releve {
            out.push(Action::Relevees {
                demande: x.demande,
                resultat: Err(Erreur::Ferme),
            });
        }
        let en_cours = d.decision.and_then(|x| x.demande);
        for demande in en_cours
            .into_iter()
            .chain(d.file.iter().filter_map(|x| x.0))
        {
            out.push(Action::Tranchee {
                demande,
                resultat: Err(Erreur::Ferme),
            });
        }
    }
}
