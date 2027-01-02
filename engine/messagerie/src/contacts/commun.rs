//! Ce que toutes les identités du compte partagent : coffre privé, réserve de jetons anonymes, clé de l'annuaire,
//! laissez-passer, espace en ligne, jour du serveur, numéros. Une identité demande une lecture, une écriture ou un
//! jeton, note le numéro, et reçoit la fin ([`Fini`]) quand l'événement en cours est traité.
use super::{Action, Ecriture, Erreur, Evenement, INTERNE, INVALIDE, Recue, Vignettes};
use crate::annuaire::{self, Reponse as ReponseHttp, Requete, Sorte};
use crate::coffres::{self, ErreurEcriture, IdIdentite, Jeu, Prive};
use crate::conversations::{self, Action as A, Cx, Evenement as C};
use crate::espace::Espace;
use crate::garde::Secret;
use crate::passes::{Passes, Sortie};
use serde_json::{Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::jetons;
use shhdrop_salon::verifier_cle_jetons;
use std::collections::VecDeque;
use zeroize::Zeroizing;

/// Réserve pleine de jetons, recherche puis demande : 2 fenêtres de recherche, 2 demandes entières
/// (KeyPackage, boîte, dépôt). Gardée sur l'appareil : une ouverture ne demande que ce qui manque
/// (le serveur en émet 100 et 150 par compte et par jour). Puis ceux du jour, pris d'un coup qu'ils
/// servent ou non, pour que la demande ne dise pas qui crée une identité ou signale : un « identité »
/// et trois « signalement », tout ce que le serveur donne.
const PLEIN: [usize; 4] = [2, 6, 1, 3];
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
    /// Par [`Sorte`].
    sortes: [Demandes; 4],
}

/// Clé du jour d'une sorte de jetons, et états des demandes faites sous elle.
type Demandes = (Vec<u8>, Vec<Zeroizing<Vec<u8>>>);

#[derive(Default)]
struct Reserve {
    /// Par [`Sorte`].
    jetons: [Vec<Vec<u8>>; 4],
    /// Jour (du serveur) des clés qui les ont signés.
    jour: u32,
    /// Jetons « identité » et « signalement » de ce jour déjà pris, ici ou par un autre appareil du compte.
    du_jour_pris: bool,
}

pub(super) struct Commun {
    coffre: coffres::Coffre<Prive>,
    pub cle_serveur: Option<[u8; 32]>,
    /// Aujourd'hui, à l'heure du serveur ([`Cx::maintenant`]).
    pub jour: u32,
    /// L'heure du serveur en ms ([`Cx::maintenant`]).
    pub maintenant: u64,
    numero: u64,
    pub finis: VecDeque<Fini>,
    hote: String,
    reserve: Reserve,
    /// Limite du jour atteinte avec les jetons du jour : le lot est redemandé sans eux.
    sans_du_jour: bool,
    /// Compte bloqué après signalements (403 `limited`) : le lot est redemandé sans « recherche » ni « demande » (1),
    /// puis sans « identité » non plus (2).
    limite: u8,
    /// La réserve gardée n'est plus celle-ci.
    a_garder: bool,
    /// Échéance du prochain remplissage de la réserve.
    regarnir: Option<u64>,
    besoins: VecDeque<Besoin>,
    /// Un besoin à la fois, dans l'ordre.
    en_cours: Option<(Besoin, Attente)>,
    passes: Passes,
    espace: Espace,
    /// Envois qui repartent, à traiter avant de rendre la main.
    pub repartis: Vec<Evenement>,
    /// Places de Moments accordées ou refusées : identité, numéro.
    pub places: VecDeque<(Option<IdIdentite>, u64, Result<(), conversations::Erreur>)>,
    /// Photo de chaque identité en petit, si l'app l'a dite.
    pub vignettes: Option<Vignettes>,
}

impl Commun {
    pub fn ouvrir(coffre: coffres::Coffre<Prive>, hote: String, jetons: Option<Secret>) -> Self {
        let (reserve, mut gardes) = jetons.and_then(lire_reserve).unzip();
        let mut garde = |cle| gardes.as_mut()?.get_mut(cle).map(Value::take);
        Self {
            coffre,
            passes: Passes::nouveau(hote.clone(), garde("passes").as_ref()),
            espace: Espace::nouveau(hote.clone(), garde("espace").as_ref()),
            repartis: Vec::new(),
            places: VecDeque::new(),
            cle_serveur: None,
            jour: 0,
            maintenant: 0,
            numero: 0,
            finis: VecDeque::new(),
            hote,
            reserve: reserve.unwrap_or_default(),
            sans_du_jour: false,
            limite: 0,
            a_garder: false,
            regarnir: None,
            besoins: VecDeque::new(),
            en_cours: None,
            vignettes: None,
        }
    }

    pub fn vignette(&self, soi: Option<IdIdentite>) -> Option<&Vec<u8>> {
        self.vignettes.as_ref()?.get(&soi)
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
        self.reserve = Reserve::default();
        self.passes.vider();
        self.espace.vider();
        self.besoins.clear();
        (self.en_cours, self.regarnir) = (None, None);
    }

    // ------------------------------------------------------------ coffre privé

    pub fn prive(&self) -> Option<&Prive> {
        self.coffre.valeur()
    }

    pub fn prive_garde(&self) -> Option<&Prive> {
        self.coffre.gardee()
    }

    /// Jeu de l'identité `id` (aucune : la première), s'il est au coffre.
    pub fn jeu(&self, id: Option<IdIdentite>) -> Option<&Jeu> {
        self.prive()?.jeu(id)
    }

    /// Identité ajoutée mise hors ligne ; la première ne l'est jamais.
    pub fn hors_ligne(&self, id: Option<IdIdentite>) -> bool {
        let a = id.and_then(|id| self.prive()?.ajoutee(id));
        a.is_some_and(|a| a.hors_ligne)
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

    /// Écriture pour l'identité `id`, refusée si elle n'est plus au coffre.
    pub fn ecrire(&mut self, id: Option<IdIdentite>, quoi: Ecriture, out: &mut Vec<Action>) -> u64 {
        let demande = self.suivant();
        let e = coffres::Evenement::Ecrire {
            demande,
            modification: Box::new(move |p| {
                let applique = quoi.appliquer(p, id);
                p.nettoyer_categories();
                applique
            }),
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
        self.a_garder |= !self.de_sorte(s).is_empty();
        self.de_sorte(s).clear();
    }

    /// Jeton « identité » d'aujourd'hui déjà dépensé.
    pub fn sans_identite(&self) -> bool {
        let r = &self.reserve;
        r.jour >= self.jour && r.du_jour_pris && r.jetons[2].is_empty()
    }

    /// Jeton « identité » que le serveur n'a pas dépensé (création refusée).
    pub fn rendre_identite(&mut self, jeton: Vec<u8>) {
        self.reserve.jetons[2].push(jeton);
        self.a_garder = true;
    }

    fn de_sorte(&mut self, s: Sorte) -> &mut Vec<Vec<u8>> {
        &mut self.reserve.jetons[s as usize]
    }

    /// Jetons à demander, par sorte.
    fn manque(&self) -> [usize; 4] {
        let pris = self.reserve.du_jour_pris || self.sans_du_jour;
        Sorte::TOUTES.map(|s| {
            let sans = match s {
                Sorte::Recherche | Sorte::Demande => self.limite >= 1,
                Sorte::Identite => self.limite >= 2 || pris,
                Sorte::Signalement => pris,
            };
            let i = s as usize;
            (PLEIN[i].saturating_sub(self.reserve.jetons[i].len())) * usize::from(!sans)
        })
    }

    /// `requete` est à la réserve commune, pas à une identité.
    pub fn attend(&self, requete: u64) -> bool {
        matches!(&self.en_cours, Some((_, Attente::Cle(n) | Attente::ClesJetons(n) | Attente::Emission(n, _))) if *n == requete)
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
        (self.sans_du_jour, self.limite) = (false, 0);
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

    /// Jour neuf : la réserve d'avant est jetée.
    fn tourner(&mut self, jour: u32) {
        self.a_garder |= self.reserve.jetons.iter().any(|l| !l.is_empty());
        self.reserve = Reserve {
            jour,
            ..Reserve::default()
        };
    }

    /// Le besoin en cours, avec ce qui est là : un jeton, sinon un lot de jetons demandé d'abord.
    fn avancer(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let Some((besoin, _)) = self.en_cours else {
            return;
        };
        // Jetons d'un jour passé (le serveur n'accepte que les clés du jour et de la veille).
        if self.reserve.jour < self.jour {
            self.tourner(self.jour);
        }
        let sorte = match besoin {
            Besoin::Jeton(_, s) => s,
            Besoin::Regarnir if self.manque() != [0; 4] || self.espace.en_retard(self.jour) => {
                return self.remplir(out);
            }
            Besoin::Regarnir if self.a_garder => return self.garder_jetons(None, out),
            Besoin::Regarnir => return self.finir(cx, Ok(Vec::new()), out),
        };
        // Réserve vide : repli, des jetons émis juste avant la dépense.
        if self.de_sorte(sorte).is_empty() {
            if self.manque()[sorte as usize] == 0 && !self.sans_du_jour {
                return self.finir(cx, Err(Erreur::SansJeton), out);
            }
            return self.remplir(out);
        }
        let jeton = self.de_sorte(sorte).remove(0);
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
        let ecriture = self.ranger(out);
        self.attendre(Attente::Range(ecriture, jeton));
    }

    fn ranger(&mut self, out: &mut Vec<Action>) -> u64 {
        let b64 = |l: &Vec<Vec<u8>>| l.iter().map(|j| b64u(j)).collect::<Vec<_>>();
        let [r, d, i, s] = &self.reserve.jetons;
        let mut v = json!({ "jour": self.reserve.jour, "recherche": b64(r), "demande": b64(d) });
        if self.reserve.du_jour_pris {
            v["identite"] = b64(i).into();
            v["signalement"] = b64(s).into();
        }
        v["passes"] = self.passes.en_json();
        v["espace"] = self.espace.en_json();
        let ecriture = self.suivant();
        (self.a_garder, self.passes.a_garder) = (false, false);
        self.espace.ecriture(ecriture);
        out.push(Action::Jetons {
            ecriture,
            octets: Zeroizing::new(v.to_string().into_bytes()),
        });
        ecriture
    }

    // ------------------------------------------------------------ laissez-passer des boîtes, espace

    /// Événement tel que les identités doivent le recevoir ; aucun : il n'était que pour les
    /// laissez-passer.
    pub fn entrer(&mut self, cx: &Cx, e: Evenement, out: &mut Vec<Action>) -> Vec<Evenement> {
        let (soi, e) = match e {
            Evenement::Reponse { requete, reponse } if self.passes.attend(requete) => {
                let r = reponse.as_ref().map(|r| r.http(cx));
                self.passes.reponse(cx, r.as_ref());
                return Vec::new();
            }
            Evenement::Reponse { requete, reponse } if self.espace.attend(requete) => {
                let r = reponse.as_ref().map(|r| r.http(cx));
                self.espace.reponse(requete, r.as_ref());
                return Vec::new();
            }
            Evenement::Conversations(e) => (None, e),
            Evenement::De { id, evenement } => match *evenement {
                Evenement::Conversations(e) => (Some(id), e),
                e => {
                    let evenement = Box::new(e);
                    return vec![Evenement::De { id, evenement }];
                }
            },
            e => return vec![e],
        };
        if matches!(e, C::ReseauRevenu | C::PremierPlan) {
            self.passes.reessayer();
            self.espace.reessayer();
        }
        let e = self.espace.entrer(soi, e);
        let mut l = Vec::new();
        let entres = self.passes.entrer(cx, soi, e, &mut l);
        out.extend(l.into_iter().map(vers_l_app));
        entres.into_iter().map(|e| de(soi, e)).collect()
    }

    /// Actions telles que l'app doit les recevoir, à la suite de `out`.
    pub fn sortir(&mut self, cx: &Cx, actions: Vec<Action>, out: &mut Vec<Action>) {
        for a in actions {
            out.extend(match a {
                Action::Conversations(a) => self.de_soi(cx, None, a).map(Action::Conversations),
                Action::De { id, action } => match *action {
                    Action::Conversations(a) => {
                        let a = self.de_soi(cx, Some(id), a);
                        a.map(|a| vers_l_app(Sortie::Boites(Some(id), a)))
                    }
                    a => {
                        let action = Box::new(a);
                        Some(Action::De { id, action })
                    }
                },
                a => Some(a),
            });
        }
        let mut l = Vec::new();
        self.passes.avancer(cx, &mut self.numero, &mut l);
        out.extend(l.into_iter().map(vers_l_app));
        while let Some(quoi) = self.espace.avancer(self.numero + 1) {
            self.demander(quoi, out);
        }
        for (soi, a) in std::mem::take(&mut self.espace.refus) {
            let a = self.sans_moment(soi, a);
            out.extend(a.map(|a| vers_l_app(Sortie::Boites(soi, a))));
        }
        if self.passes.a_garder || self.espace.a_garder || self.espace.a_ranger() {
            self.ranger(out);
        }
    }

    fn de_soi(&mut self, cx: &Cx, soi: Option<IdIdentite>, a: A) -> Option<A> {
        let a = self.espace.sortir(self.jour, soi, a)?;
        let a = self.sans_moment(soi, a)?;
        self.passes.sortir(cx, soi, a)
    }

    /// Une place de Moment revient à l'identité, pas à l'app.
    fn sans_moment(&mut self, soi: Option<IdIdentite>, a: A) -> Option<A> {
        match a {
            A::Fichier { demande, resultat } if demande >= INTERNE => {
                self.places.push_back((soi, demande, resultat.map(drop)));
                None
            }
            a => Some(a),
        }
    }

    pub fn repartir(&mut self, soi: Option<IdIdentite>, e: C) {
        self.repartis.push(de(soi, e));
    }

    pub fn jetons_ranges(&mut self, cx: &Cx, ecriture: u64, ok: bool, out: &mut Vec<Action>) {
        for (soi, x) in self.espace.rangee(ecriture, ok) {
            match x {
                Ok(e) => self.repartir(soi, e),
                Err(a) => {
                    let a = self.sans_moment(soi, a);
                    out.extend(a.map(|a| vers_l_app(Sortie::Boites(soi, a))));
                }
            }
        }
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

    /// Réserve regarnie jusqu'à [`PLEIN`], toutes les sortes d'un coup, sous les clés du jour du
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
        if let (Attente::Emission(_, lot), Some(r)) = (&attente, r)
            && self.reduire(lot, &r.http(cx))
        {
            self.avancer(cx, out);
            return true;
        }
        let suite = match r {
            None => Err(Erreur::Reseau),
            Some(r) => self.recue(cx, attente, &r.http(cx), out),
        };
        if let Err(e) = suite {
            self.finir(cx, Err(e), out);
        }
        true
    }

    /// Lot refusé à refaire plus petit : limite du jour (429 `limit`, pas `rate`, un débit), ses jetons du
    /// jour sont pris par un autre appareil si le reste passe sans eux ; compte bloqué (403
    /// `limited`), il reste de quoi signaler, et créer une identité au premier blocage.
    fn reduire(&mut self, lot: &Lot, r: &ReponseHttp) -> bool {
        let Err(annuaire::Erreur::Serveur { statut, code }) = annuaire::lire_jetons(r, [0; 4])
        else {
            return false;
        };
        let vide = |l: &[Demandes]| l.iter().all(|s| s.1.is_empty());
        match (statut, code.as_str()) {
            (429, "limit") if !vide(&lot.sortes[2..]) => {
                let seuls = vide(&lot.sortes[..2]);
                self.reserve.du_jour_pris = seuls;
                self.sans_du_jour = !seuls;
                true
            }
            (403, "limited") if !vide(&lot.sortes[..3]) => {
                self.limite = if vide(&lot.sortes[..2]) { 2 } else { 1 };
                // Le jeton attendu est refusé : le refus est rendu.
                let voulu = match self.en_cours {
                    Some((Besoin::Jeton(_, s), _)) => s as u8,
                    _ => Sorte::Signalement as u8,
                };
                voulu > self.limite
            }
            _ => false,
        }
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
                // Émetteur épinglé à l'hôte du site.
                if emetteur != self.hote {
                    return Err(INVALIDE);
                }
                let auj = cles.iter().map(|c| c.jour).min().ok_or(INVALIDE)?;
                // Clés d'un autre jour que la réserve : elle est jetée, jamais mêlée.
                // Clés d'avant le jour déjà vu du serveur : leurs jetons seraient jetés aussitôt.
                if auj < self.jour {
                    return Err(INVALIDE);
                }
                if auj != self.reserve.jour {
                    self.tourner(auj);
                }
                let espace = annuaire::lire_cles_espace(r).map_err(Erreur::Annuaire)?;
                self.espace.publiees(&cle_serveur, espace);
                let mut requetes = [const { Vec::new() }; 4];
                let mut sortes: [Demandes; 4] = Default::default();
                let manque = self.manque();
                for (i, s) in Sorte::TOUTES.into_iter().enumerate() {
                    let n = manque[i];
                    if n == 0 {
                        continue;
                    }
                    let du_jour = |c: &&annuaire::CleJetons| c.sorte == s && c.jour == auj;
                    let c = match cles.iter().find(du_jour) {
                        None if s == Sorte::Signalement => continue,
                        c => c.ok_or(INVALIDE)?,
                    };
                    verifier_cle_jetons(&cle_serveur, s.numero(), c.jour, &c.spki, &c.sig)
                        .map_err(Erreur::Moteur)?;
                    for _ in 0..n {
                        let d = jetons::preparer(&c.spki, &emetteur).map_err(|_| Erreur::Jeton)?;
                        requetes[i].push(d.requete);
                        sortes[i].1.push(d.etat);
                    }
                    sortes[i].0 = c.spki.clone();
                }
                // Il ne manquait que des « signalement », que ce serveur ne donne pas.
                if requetes.iter().all(Vec::is_empty) {
                    self.reserve.du_jour_pris = true;
                    self.sans_du_jour = false;
                    self.avancer(cx, out);
                    return Ok(());
                }
                let quoi = annuaire::emettre_jetons(&requetes);
                let lot = Lot { emetteur, sortes };
                let n = self.demander(quoi, out);
                self.attendre(Attente::Emission(n, lot));
            }
            Attente::Emission(_, lot) => {
                let n = [0, 1, 2, 3].map(|i| lot.sortes[i].1.len());
                let lus = annuaire::lire_jetons(r, n).map_err(Erreur::Annuaire)?;
                let mut finis = [const { Vec::new() }; 4];
                for (i, signatures) in lus.iter().enumerate() {
                    let (spki, etats) = &lot.sortes[i];
                    for (etat, sig) in etats.iter().zip(signatures) {
                        let j = jetons::finaliser(spki, &lot.emetteur, etat, sig);
                        finis[i].push(j.map_err(|_| Erreur::Jeton)?);
                    }
                }
                for (i, l) in finis.into_iter().enumerate() {
                    self.reserve.jetons[i].extend(l);
                }
                self.reserve.du_jour_pris |=
                    n[2] + n[3] > 0 || std::mem::take(&mut self.sans_du_jour);
                self.a_garder = true;
                self.avancer(cx, out);
            }
        }
        Ok(())
    }
}

fn de(soi: Option<IdIdentite>, e: C) -> Evenement {
    let e = Evenement::Conversations(e);
    match soi {
        None => e,
        Some(id) => Evenement::De {
            id,
            evenement: Box::new(e),
        },
    }
}

fn vers_l_app(s: Sortie) -> Action {
    match s {
        Sortie::Boites(None, a) => Action::Conversations(a),
        Sortie::Boites(Some(id), a) => {
            let action = Box::new(Action::Conversations(a));
            Action::De { id, action }
        }
        Sortie::Requete(requete, quoi) => Action::Requete { requete, quoi },
        Sortie::Reveiller(a) => Action::Reveiller { a },
    }
}

/// Réserve gardée : `{ jour, recherche, demande, identite?, signalement?, passes?, espace? }`, jetons en base64url
/// (`identite` : ceux du jour sont pris, vide s'il a servi ; `passes` : [`Passes::en_json`] ; `espace` :
/// [`Espace::en_json`]) ; autre forme : rien.
fn lire_reserve(octets: Secret) -> Option<(Reserve, Value)> {
    let v = serde_json::from_slice::<Value>(&octets).ok()?;
    let liste = |v: &Value| {
        let l = v.as_array()?.iter();
        l.map(|j| {
            unb64u(j.as_str()?)
                .ok()
                .filter(|j| j.len() == jetons::JETON_LEN)
        })
        .collect::<Option<Vec<_>>>()
    };
    let identite = v.get("identite");
    let reserve = Reserve {
        jetons: [
            liste(v.get("recherche")?)?,
            liste(v.get("demande")?)?,
            identite.map_or(Some(Vec::new()), liste)?,
            v.get("signalement").map_or(Some(Vec::new()), liste)?,
        ],
        jour: u32::try_from(v.get("jour")?.as_u64()?).ok()?,
        du_jour_pris: identite.is_some(),
    };
    Some((reserve, v))
}
