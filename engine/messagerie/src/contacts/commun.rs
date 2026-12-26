//! Ce que toutes les identités du compte partagent : coffre privé, réserve de jetons anonymes, clé
//! de l'annuaire, jour du serveur, numéros. Une identité demande une lecture, une écriture ou un
//! jeton, note le numéro, et reçoit la fin ([`Fini`]) quand l'événement en cours est traité.
use super::{Action, Ecriture, Erreur, INVALIDE, Recue};
use crate::annuaire::{self, Reponse as ReponseHttp, Requete, Sorte};
use crate::coffres::{self, ErreurEcriture, Prive};
use crate::conversations::Cx;
use crate::garde::Secret;
use serde_json::{Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::jetons;
use shhdrop_salon::verifier_cle_jetons;
use std::collections::VecDeque;
use zeroize::Zeroizing;

/// Réserve pleine de jetons, recherche puis demande : 2 fenêtres de recherche, 2 demandes entières
/// (KeyPackage, boîte, dépôt). Gardée sur l'appareil : une ouverture ne demande que ce qui manque
/// (le serveur en émet 100 et 150 par compte et par jour).
const PLEIN: [usize; 2] = [2, 6];
/// Attente avant de regarnir la réserve après une dépense : 1 min, plus jusqu'à 4 min 22 s tirées
/// au hasard, pour que l'émission ne suive pas la dépense.
const REGARNIR_MS: u64 = 60_000;

/// Fin d'une demande, par son numéro.
pub(super) enum Fini {
    /// Lecture ou écriture du coffre.
    Coffre(u64, Result<(), Erreur>),
    Jeton(u64, Result<Vec<u8>, Erreur>),
}

#[derive(Clone, Copy)]
enum Besoin {
    Jeton(u64, Sorte),
    /// Réserve regarnie d'avance, sans rien dépenser.
    Regarnir,
}

/// Ce que le besoin en cours attend.
enum Attente {
    Rien,
    Cle(u64),
    ClesJetons(u64),
    Emission(u64, Lot),
    /// Réserve en cours d'écriture, et le jeton qui en sort (aucun : réserve regarnie).
    Range(u64, Option<Vec<u8>>),
}

/// Demandes de jetons parties : de quoi finir les jetons à la réponse.
struct Lot {
    emetteur: String,
    /// Recherche, demande.
    sortes: [Demandes; 2],
}

/// Clé du jour d'une sorte de jetons, et états des demandes faites sous elle.
type Demandes = (Vec<u8>, Vec<Zeroizing<Vec<u8>>>);

pub(super) struct Commun {
    coffre: coffres::Coffre<Prive>,
    pub cle_serveur: Option<[u8; 32]>,
    /// Dernier jour du serveur connu.
    pub jour: u32,
    numero: u64,
    pub finis: VecDeque<Fini>,
    hote: String,
    /// Réserves de jetons : recherche, demande.
    jetons: [Vec<Vec<u8>>; 2],
    /// Jour (du serveur) des clés qui ont signé la réserve.
    jour_jetons: u32,
    /// La réserve gardée n'est plus celle-ci.
    a_garder: bool,
    /// Échéance du prochain remplissage de la réserve.
    regarnir: Option<u64>,
    besoins: VecDeque<Besoin>,
    /// Un besoin à la fois, dans l'ordre.
    en_cours: Option<(Besoin, Attente)>,
}

impl Commun {
    pub fn ouvrir(coffre: coffres::Coffre<Prive>, hote: String, jetons: Option<Secret>) -> Self {
        let (jetons, jour_jetons) = jetons.and_then(lire_reserve).unwrap_or_default();
        Self {
            coffre,
            cle_serveur: None,
            jour: 0,
            numero: 0,
            finis: VecDeque::new(),
            hote,
            jetons,
            jour_jetons,
            a_garder: false,
            regarnir: None,
            besoins: VecDeque::new(),
            en_cours: None,
        }
    }

    /// Numéro neuf, unique dans le compte.
    pub fn suivant(&mut self) -> u64 {
        self.numero += 1;
        self.numero
    }

    pub fn demander(&mut self, quoi: Requete, out: &mut Vec<Action>) -> u64 {
        let requete = self.suivant();
        out.push(Action::Requete { requete, quoi });
        requete
    }

    /// « Se déconnecter » : coffre fermé, jetons lâchés.
    pub fn fermer(&mut self, out: &mut Vec<Action>) {
        self.au_coffre(coffres::Evenement::Fermer, out);
        self.jetons = [Vec::new(), Vec::new()];
        self.besoins.clear();
        (self.en_cours, self.regarnir) = (None, None);
    }

    // ------------------------------------------------------------ coffre privé

    pub fn prive(&self) -> Option<&Prive> {
        self.coffre.valeur()
    }

    pub fn version(&self) -> u64 {
        self.coffre.version()
    }

    /// Événement donné au coffre : ses actions vont à l'app, ses fins à [`Self::finis`].
    pub fn au_coffre(&mut self, e: coffres::Evenement<Prive>, out: &mut Vec<Action>) {
        for a in self.coffre.traiter(e) {
            match a {
                coffres::Action::Fait { demande, resultat } => {
                    let r = resultat.map_err(|e| match e {
                        ErreurEcriture::Ferme => Erreur::Ferme,
                        e => Erreur::Coffre(e),
                    });
                    self.finis.push_back(Fini::Coffre(demande, r));
                }
                a => out.push(Action::Coffre(a)),
            }
        }
    }

    pub fn relire(&mut self, out: &mut Vec<Action>) -> u64 {
        let demande = self.suivant();
        self.au_coffre(coffres::Evenement::Relire { demande }, out);
        demande
    }

    pub fn ecrire(&mut self, quoi: Ecriture, out: &mut Vec<Action>) -> u64 {
        let demande = self.suivant();
        let e = coffres::Evenement::Ecrire {
            demande,
            modification: Box::new(move |p| quoi.appliquer(p)),
        };
        self.au_coffre(e, out);
        demande
    }

    // ------------------------------------------------------------ réserve de jetons

    /// Jeton de la réserve, retiré d'elle sur l'appareil avant d'être rendu ([`Fini::Jeton`]).
    pub fn prendre(&mut self, cx: &Cx, sorte: Sorte, out: &mut Vec<Action>) -> u64 {
        let n = self.suivant();
        self.besoin(cx, Besoin::Jeton(n, sorte), out);
        n
    }

    pub fn regarnir(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        self.besoin(cx, Besoin::Regarnir, out);
    }

    pub fn heure(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        if self.regarnir.take_if(|a| *a <= cx.t).is_some() {
            self.regarnir(cx, out);
        }
    }

    /// Réserve d'une sorte jetée ; la réserve gardée suit à la prochaine écriture.
    pub fn jeter(&mut self, s: Sorte) {
        self.a_garder |= !self.reserve(s).is_empty();
        self.reserve(s).clear();
    }

    fn reserve(&mut self, s: Sorte) -> &mut Vec<Vec<u8>> {
        &mut self.jetons[usize::from(s == Sorte::Demande)]
    }

    fn besoin(&mut self, cx: &Cx, b: Besoin, out: &mut Vec<Action>) {
        self.besoins.push_back(b);
        self.besoin_suivant(cx, out);
    }

    fn besoin_suivant(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        if self.en_cours.is_none()
            && let Some(b) = self.besoins.pop_front()
        {
            self.en_cours = Some((b, Attente::Rien));
            self.avancer(cx, out);
        }
    }

    fn finir(&mut self, cx: &Cx, r: Result<Vec<u8>, Erreur>, out: &mut Vec<Action>) {
        if let Some((Besoin::Jeton(n, _), _)) = self.en_cours.take() {
            self.finis.push_back(Fini::Jeton(n, r));
        }
        self.besoin_suivant(cx, out);
    }

    fn attendre(&mut self, a: Attente) {
        if let Some(x) = &mut self.en_cours {
            x.1 = a;
        }
    }

    /// Le besoin en cours, avec ce qui est là : un jeton, sinon un lot de jetons demandé d'abord.
    fn avancer(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let Some((besoin, _)) = self.en_cours else {
            return;
        };
        // Jetons d'un jour passé, au jour du serveur (il n'accepte que les clés du jour et de la
        // veille) : l'horloge de l'appareil n'est pas crue.
        if self.jour_jetons < self.jour {
            self.jeter(Sorte::Recherche);
            self.jeter(Sorte::Demande);
        }
        let sorte = match besoin {
            Besoin::Jeton(_, s) => s,
            Besoin::Regarnir if (0..2).any(|i| self.jetons[i].len() < PLEIN[i]) => {
                return self.remplir(out);
            }
            Besoin::Regarnir if self.a_garder => return self.garder_jetons(None, out),
            Besoin::Regarnir => return self.finir(cx, Ok(Vec::new()), out),
        };
        // Réserve vide : repli, des jetons émis juste avant la dépense.
        if self.reserve(sorte).is_empty() {
            return self.remplir(out);
        }
        let jeton = self.reserve(sorte).remove(0);
        if self.regarnir.is_none() {
            let a = cx.t + REGARNIR_MS + u64::from(cx.alea) * 4;
            self.regarnir = Some(a);
            out.push(Action::Reveiller { a });
        }
        // Retiré de la réserve gardée avant d'être présenté : jamais présenté deux fois.
        self.garder_jetons(Some(jeton), out);
    }

    /// Réserve gardée à la place de la précédente ; le besoin en cours attend la réponse.
    fn garder_jetons(&mut self, jeton: Option<Vec<u8>>, out: &mut Vec<Action>) {
        let b64 = |l: &Vec<Vec<u8>>| l.iter().map(|j| b64u(j)).collect::<Vec<_>>();
        let [r, d] = &self.jetons;
        let v = json!({ "jour": self.jour_jetons, "recherche": b64(r), "demande": b64(d) });
        let ecriture = self.suivant();
        self.a_garder = false;
        out.push(Action::Jetons {
            ecriture,
            octets: Zeroizing::new(v.to_string().into_bytes()),
        });
        self.attendre(Attente::Range(ecriture, jeton));
    }

    pub fn jetons_ranges(&mut self, cx: &Cx, ecriture: u64, ok: bool, out: &mut Vec<Action>) {
        let Some((_, a)) = &mut self.en_cours else {
            return;
        };
        if !matches!(a, Attente::Range(n, _) if *n == ecriture) {
            return;
        }
        let Attente::Range(_, jeton) = std::mem::replace(a, Attente::Rien) else {
            return;
        };
        // Pas retiré de la réserve gardée : jamais présenté.
        let r = if ok {
            Ok(jeton.unwrap_or_default())
        } else {
            Err(Erreur::Rangement)
        };
        self.finir(cx, r, out);
    }

    /// Réserve regarnie jusqu'à [`PLEIN`], les deux sortes d'un coup, sous les clés du jour du
    /// serveur signées par la clé de l'annuaire.
    fn remplir(&mut self, out: &mut Vec<Action>) {
        let a = if self.cle_serveur.is_none() {
            Attente::Cle(self.demander(annuaire::cle_annuaire(), out))
        } else {
            Attente::ClesJetons(self.demander(annuaire::cles_jetons(), out))
        };
        self.attendre(a);
    }

    /// Réponse d'une requête de la réserve ; faux : pas une des siennes.
    pub fn reponse(
        &mut self,
        cx: &Cx,
        requete: u64,
        r: Option<&Recue>,
        out: &mut Vec<Action>,
    ) -> bool {
        let Some((_, a)) = &mut self.en_cours else {
            return false;
        };
        if !matches!(a, Attente::Cle(n) | Attente::ClesJetons(n) | Attente::Emission(n, _) if *n == requete)
        {
            return false;
        }
        let attente = std::mem::replace(a, Attente::Rien);
        let suite = match r {
            None => Err(Erreur::Reseau),
            Some(r) => self.recue(cx, attente, &r.http(), out),
        };
        if let Err(e) = suite {
            self.finir(cx, Err(e), out);
        }
        true
    }

    fn recue(
        &mut self,
        cx: &Cx,
        attente: Attente,
        r: &ReponseHttp,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        match attente {
            Attente::Rien | Attente::Range(..) => {}
            Attente::Cle(_) => {
                self.cle_serveur = Some(annuaire::lire_cle_annuaire(r).map_err(Erreur::Annuaire)?);
                self.remplir(out);
            }
            Attente::ClesJetons(_) => {
                let (emetteur, cles) = annuaire::lire_cles_jetons(r).map_err(Erreur::Annuaire)?;
                let cle_serveur = self.cle_serveur.ok_or(INVALIDE)?;
                // Émetteur épinglé à l'hôte du site (comme les jetons des offres).
                if emetteur != self.hote {
                    return Err(INVALIDE);
                }
                let auj = cles.iter().map(|c| c.jour).min().ok_or(INVALIDE)?;
                // Clés d'un autre jour que la réserve : elle est jetée, jamais mêlée.
                // Clés d'avant le jour déjà vu du serveur : leurs jetons seraient jetés aussitôt.
                if auj < self.jour {
                    return Err(INVALIDE);
                }
                if auj != self.jour_jetons {
                    self.jeter(Sorte::Recherche);
                    self.jeter(Sorte::Demande);
                    self.jour_jetons = auj;
                }
                let mut requetes = [Vec::new(), Vec::new()];
                let mut sortes = [(Vec::new(), Vec::new()), (Vec::new(), Vec::new())];
                for (i, s) in [Sorte::Recherche, Sorte::Demande].into_iter().enumerate() {
                    let n = PLEIN[i].saturating_sub(self.jetons[i].len());
                    if n == 0 {
                        continue;
                    }
                    let du_jour = |c: &&annuaire::CleJetons| c.sorte == s && c.jour == auj;
                    let c = cles.iter().find(du_jour).ok_or(INVALIDE)?;
                    verifier_cle_jetons(&cle_serveur, i as u8 + 1, c.jour, &c.spki, &c.sig)
                        .map_err(Erreur::Moteur)?;
                    for _ in 0..n {
                        let d = jetons::preparer(&c.spki, &emetteur).map_err(|_| Erreur::Jeton)?;
                        requetes[i].push(d.requete);
                        sortes[i].1.push(d.etat);
                    }
                    sortes[i].0 = c.spki.clone();
                }
                let quoi = annuaire::emettre_jetons(&requetes[0], &requetes[1]);
                let lot = Lot { emetteur, sortes };
                let n = self.demander(quoi, out);
                self.attendre(Attente::Emission(n, lot));
            }
            Attente::Emission(_, lot) => {
                let [r0, r1] = &lot.sortes;
                let (s0, s1) =
                    annuaire::lire_jetons(r, r0.1.len(), r1.1.len()).map_err(Erreur::Annuaire)?;
                let mut finis = [Vec::new(), Vec::new()];
                for (i, signatures) in [s0, s1].iter().enumerate() {
                    let (spki, etats) = &lot.sortes[i];
                    for (etat, sig) in etats.iter().zip(signatures) {
                        let j = jetons::finaliser(spki, &lot.emetteur, etat, sig);
                        finis[i].push(j.map_err(|_| Erreur::Jeton)?);
                    }
                }
                for (i, l) in finis.into_iter().enumerate() {
                    self.jetons[i].extend(l);
                }
                self.a_garder = true;
                self.avancer(cx, out);
            }
        }
        Ok(())
    }
}

/// Réserve gardée : `{ jour, recherche, demande }`, jetons en base64url ; autre forme : rien.
fn lire_reserve(octets: Secret) -> Option<([Vec<Vec<u8>>; 2], u32)> {
    let v = serde_json::from_slice::<Value>(&octets).ok()?;
    let liste = |c: &str| {
        let l = v.get(c)?.as_array()?.iter();
        l.map(|j| {
            unb64u(j.as_str()?)
                .ok()
                .filter(|j| j.len() == jetons::JETON_LEN)
        })
        .collect::<Option<Vec<_>>>()
    };
    let jour = u32::try_from(v.get("jour")?.as_u64()?).ok()?;
    Some(([liste("recherche")?, liste("demande")?], jour))
}
