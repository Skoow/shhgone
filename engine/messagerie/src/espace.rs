//! Jetons d'espace (conception `docs/conception/specs/2027-01-01-gros-fichiers-et-espace-design.md` §3) : anonymes,
//! chacun donne la place d'un fichier de 50 Mo dans une conversation. Posé entre les conversations et l'app : un envoi
//! refusé faute de place repart d'ici avec les jetons qui manquent.
//!
//! - Un lot entier par jour, que l'on envoie ou non : le prendre ne dit rien des envois.
//! - Un jeton présenté dans une conversation ne l'est jamais dans une autre : toutes deux montreraient le même.
//! - La réserve vide, les places libres des autres conversations s'échangent contre des jetons neufs, que rien ne relie aux
//!   premiers.
use crate::annuaire::{self, CleEspace, Reponse, Requete, SortPlace};
use crate::app::Soi;
use crate::conversations::{Action, Erreur, Evenement};
use crate::protocole::Place;
use crate::regles::Ik;
use crate::transport::SurFichier;
use serde_json::{Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::jetons;
use shhdrop_salon::verifier_cle_jetons;
use std::collections::{BTreeMap, VecDeque};
use zeroize::Zeroizing;

/// Jetons d'un jour, toujours tous ensemble.
pub const LOT: usize = 14;
/// Jours pendant lesquels un jeton vaut, celui de sa clé compris.
pub const JOURS: u32 = 7;
/// Jetons d'un envoi au plus.
pub const MAX: usize = 41;
/// Sorte signée avec chaque clé.
const SORTE: u8 = 6;

type Id = [u8; 16];
/// Un envoi qui repart, ou sa fin.
type Reparti = (Soi, Result<Evenement, Action>);
/// À deux ou en groupe, vue par une identité.
type Conversation = (Soi, Ik);

struct Demande {
    requete: u64,
    jour: u32,
    spki: Vec<u8>,
    etats: Vec<Zeroizing<Vec<u8>>>,
}

/// Création de fichier demandée au serveur, telle qu'elle peut repartir.
struct Envoi {
    ik: Ik,
    fichier: Id,
    quoi: SurFichier,
    /// Jetons partis avec elle.
    portes: Vec<Vec<u8>>,
}

/// Jeton présenté, ou sur le point de l'être, dans une conversation.
struct Pose {
    jour: u32,
    jeton: Vec<u8>,
    /// Le serveur l'a, ou l'a refusé : il ne part plus avec un envoi.
    depose: bool,
    /// Demande en blanc du jeton neuf et de quoi le finir, gardées tant que la réponse n'est pas sûre : la même demande
    /// rend la même signature.
    echange: Option<(Vec<u8>, Zeroizing<Vec<u8>>)>,
}

impl Pose {
    fn part(&self) -> bool {
        !self.depose && self.echange.is_none()
    }
}

/// Places d'une conversation redemandées.
struct Retour {
    conversation: Conversation,
    jetons: Vec<Vec<u8>>,
    pas: Pas,
}

/// Les demandes en blanc s'écrivent avant de partir : la réponse perdue, elles seules finissent le jeton.
#[derive(PartialEq)]
enum Pas {
    AEcrire,
    Ecriture(u64),
    Prete,
    Partie(u64),
}

pub(crate) struct Espace {
    hote: String,
    /// Aujourd'hui, à l'heure du serveur.
    jour: u32,
    /// Dernier jour dont le lot est pris ; 0 : aucun.
    dernier: u32,
    /// Clés reçues depuis l'ouverture de l'app.
    lues: bool,
    /// Par jour croissant.
    stock: VecDeque<(u32, Vec<u8>)>,
    /// Clé publique de chaque jour dont les jetons valent encore.
    spki: BTreeMap<u32, Vec<u8>>,
    /// Clés dont le lot reste à prendre, par jour croissant : le serveur ne revient pas en arrière.
    cles: VecDeque<(u32, Vec<u8>)>,
    demande: Option<Demande>,
    /// Après un échec, jusqu'à [`Self::reessayer`].
    arret: bool,
    poses: BTreeMap<Conversation, Vec<Pose>>,
    envois: BTreeMap<(Soi, u64), Envoi>,
    /// Envois retenus le temps de redemander des places, et les jetons qui leur manquent.
    retenus: Vec<(Soi, u64, usize)>,
    /// Conversations dont les places restent à redemander, la prochaine à la fin.
    a_voir: Vec<Conversation>,
    retour: Option<Retour>,
    /// Attendent que la réserve sans leurs jetons soit écrite.
    sortis: Vec<(Soi, u64)>,
    /// Le numéro de cette écriture, et qui l'attend.
    ranges: Vec<(u64, Vec<(Soi, u64)>)>,
    /// Fins d'envois retenus, à rendre à l'app.
    pub refus: Vec<(Soi, Action)>,
    pub a_garder: bool,
}

impl Espace {
    /// `garde` : [`Self::en_json`] ; autre forme : rien.
    pub fn nouveau(hote: String, garde: Option<&Value>) -> Self {
        let mut e = Self {
            hote,
            jour: 0,
            dernier: 0,
            lues: false,
            stock: VecDeque::new(),
            spki: BTreeMap::new(),
            cles: VecDeque::new(),
            demande: None,
            arret: false,
            poses: BTreeMap::new(),
            envois: BTreeMap::new(),
            retenus: Vec::new(),
            a_voir: Vec::new(),
            retour: None,
            sortis: Vec::new(),
            ranges: Vec::new(),
            refus: Vec::new(),
            a_garder: false,
        };
        if let Some((dernier, stock, poses, spki)) = garde.and_then(lire) {
            (e.dernier, e.stock, e.poses, e.spki) = (dernier, stock, poses, spki);
        }
        e
    }

    pub fn en_json(&self) -> Value {
        let l = self.stock.iter().map(|(jour, j)| json!([jour, b64u(j)]));
        let pose = |p: &Pose| {
            let e = p.echange.as_ref().map(|(r, e)| [b64u(r), b64u(e)]);
            json!([p.jour, b64u(&p.jeton), p.depose, e])
        };
        let poses = self.poses.iter().map(|((soi, ik), l)| {
            let soi = soi.map(|x| b64u(&x));
            json!([soi, b64u(ik), l.iter().map(pose).collect::<Value>()])
        });
        let cles = self.spki.iter().map(|(jour, k)| json!([jour, b64u(k)]));
        json!({
            "dernier": self.dernier,
            "jetons": l.collect::<Value>(),
            "poses": poses.collect::<Value>(),
            "cles": cles.collect::<Value>(),
        })
    }

    /// « Se déconnecter ».
    pub fn vider(&mut self) {
        *self = Self::nouveau(std::mem::take(&mut self.hote), None);
    }

    /// Le réseau est revenu, ou l'app.
    pub fn reessayer(&mut self) {
        self.arret = false;
    }

    /// Des lots restaient à prendre quand l'app s'est arrêtée : il faut relire les clés.
    pub fn en_retard(&self, jour: u32) -> bool {
        !self.lues && (1..jour).contains(&self.dernier)
    }

    /// Clés publiées ; une signature fausse : aucune.
    pub fn publiees(&mut self, cle_serveur: &[u8; 32], mut cles: Vec<CleEspace>) {
        cles.sort_by_key(|c| c.0);
        self.lues = true;
        let juste = |(jour, spki, sig): &CleEspace| {
            verifier_cle_jetons(cle_serveur, SORTE, *jour, spki, sig).is_ok()
        };
        if cles.len() > JOURS as usize || !cles.iter().all(juste) {
            return;
        }
        let cles = cles.into_iter().map(|(jour, spki, _)| (jour, spki));
        let spki = cles.collect::<BTreeMap<_, _>>();
        self.a_garder |= spki != self.spki;
        self.spki = spki;
        if self.demande.is_none() {
            let l = self.spki.range(self.dernier + 1..);
            self.cles = l.map(|(jour, k)| (*jour, k.clone())).collect();
            self.arret = false;
        }
    }

    /// Requête suivante, sous le numéro `requete` : un lot, ou des places redemandées.
    pub fn avancer(&mut self, requete: u64) -> Option<Requete> {
        self.lot(requete).or_else(|| self.redemander(requete))
    }

    fn lot(&mut self, requete: u64) -> Option<Requete> {
        if self.arret || self.demande.is_some() {
            return None;
        }
        let (jour, spki) = self.cles.front()?.clone();
        let l = (0..LOT).map(|_| jetons::preparer(&spki, &self.hote));
        let Ok(l) = l.collect::<Result<Vec<_>, _>>() else {
            self.cles.clear();
            return None;
        };
        let (requetes, etats): (Vec<_>, _) = l.into_iter().map(|d| (d.requete, d.etat)).unzip();
        self.demande = Some(Demande {
            requete,
            jour,
            spki,
            etats,
        });
        Some(annuaire::emettre_espace(jour, &requetes))
    }

    pub fn attend(&self, requete: u64) -> bool {
        self.demande.as_ref().is_some_and(|d| d.requete == requete)
            || (self.retour.as_ref()).is_some_and(|r| r.pas == Pas::Partie(requete))
    }

    /// Réponse de la requête attendue ; `None` : pas de réponse.
    pub fn reponse(&mut self, requete: u64, r: Option<&Reponse>) {
        if let Some(d) = self.demande.take_if(|d| d.requete == requete) {
            return self.lot_recu(&d, r);
        }
        if let Some(x) = self.retour.take() {
            match r.map(annuaire::lire_rendus) {
                Some(Ok(sorts)) if sorts.len() == x.jetons.len() => self.rendues(x, sorts),
                _ => self.abandonner(),
            }
        }
    }

    fn lot_recu(&mut self, d: &Demande, r: Option<&Reponse>) {
        let lot = match r.map(annuaire::lire_espace) {
            Some(Ok(signatures)) => self.finir(d, &signatures),
            // Lots de ce jour tous pris par ce compte, ici avant une déconnexion ou ailleurs.
            Some(Err(annuaire::Erreur::Serveur { statut: 429, code })) if code == "limit" => {
                Some(Vec::new())
            }
            _ => None,
        };
        let Some(lot) = lot else {
            self.arret = true;
            return;
        };
        for j in lot {
            self.ranger(d.jour, j);
        }
        self.cles.pop_front();
        self.dernier = d.jour;
        self.a_garder = true;
    }

    fn finir(&self, d: &Demande, signatures: &[Vec<u8>]) -> Option<Vec<Vec<u8>>> {
        let un = |(etat, sig): (&Zeroizing<Vec<u8>>, &Vec<u8>)| {
            jetons::finaliser(&d.spki, &self.hote, etat, sig).ok()
        };
        let l: Option<_> = d.etats.iter().zip(signatures).map(un).collect();
        l.filter(|_| signatures.len() == d.etats.len())
    }

    /// Jeton mis en réserve, qui reste par jour croissant.
    fn ranger(&mut self, jour: u32, jeton: Vec<u8>) {
        let i = self.stock.partition_point(|(j, _)| *j <= jour);
        self.stock.insert(i, (jour, jeton));
    }

    // ------------------------------------------------------------ envois

    /// Événement d'une identité : une création de fichier part avec les jetons de sa conversation que le serveur n'a
    /// peut-être pas. Présenté deux fois, un jeton n'y compte qu'une.
    pub fn entrer(&mut self, soi: Soi, mut e: Evenement) -> Evenement {
        if let Evenement::Fichier {
            demande,
            ik,
            fichier,
            quoi: quoi @ SurFichier::Creer { .. },
            jetons,
        } = &mut e
        {
            let l = self.poses.get(&(soi, *ik)).into_iter().flatten();
            let l = l.filter(|p| p.part()).take(MAX);
            *jetons = l.map(|p| p.jeton.clone()).collect();
            let envoi = Envoi {
                ik: *ik,
                fichier: *fichier,
                quoi: *quoi,
                portes: jetons.clone(),
            };
            self.envois.insert((soi, *demande), envoi);
        }
        e
    }

    /// Action d'une identité, telle que l'app doit la recevoir ; `None` : l'envoi repart avec des jetons de plus, ou
    /// attend des places.
    pub fn sortir(&mut self, jour: u32, soi: Soi, a: Action) -> Option<Action> {
        let Action::Fichier { demande, resultat } = a else {
            return Some(a);
        };
        self.jour = jour.max(self.jour);
        let Some(e) = self.envois.get(&(soi, demande)) else {
            return Some(Action::Fichier { demande, resultat });
        };
        let conversation = (soi, e.ik);
        let resultat = match resultat {
            Err(Erreur::EspaceManque(0)) => Err(Erreur::PasMaintenant),
            Err(Erreur::EspaceManque(n)) => {
                // Des jetons ont pu rejoindre la conversation pendant la demande.
                let l = self.poses.get(&conversation).into_iter().flatten();
                let neufs = l.filter(|p| p.part() && !e.portes.contains(&p.jeton));
                let n = usize::from(n).saturating_sub(neufs.count());
                match self.donner(conversation, n) {
                    Ok(true) => self.sortis.push((soi, demande)),
                    Ok(false) => self.retenir(soi, demande, n),
                    Err(e) => return self.fin(soi, demande, Err(e)),
                }
                return None;
            }
            r => r,
        };
        if matches!(resultat, Ok(_) | Err(Erreur::Jeton)) && !e.portes.is_empty() {
            let l = self.poses.get_mut(&conversation).into_iter().flatten();
            for p in l.filter(|p| e.portes.contains(&p.jeton)) {
                p.depose = true;
            }
            self.a_garder = true;
        }
        // Un jeton échu, ou déjà vu ailleurs : d'autres serviront.
        let refuse = matches!(resultat, Err(Erreur::Jeton));
        self.fin(
            soi,
            demande,
            if refuse {
                Err(Erreur::PasMaintenant)
            } else {
                resultat
            },
        )
    }

    fn fin(
        &mut self,
        soi: Soi,
        demande: u64,
        resultat: Result<Option<Place>, Erreur>,
    ) -> Option<Action> {
        self.envois.remove(&(soi, demande));
        Some(Action::Fichier { demande, resultat })
    }

    /// Les `n` plus anciens jetons de la réserve vont à la conversation ; faux : elle ne les a pas.
    fn donner(&mut self, conversation: Conversation, n: usize) -> Result<bool, Erreur> {
        self.oublier_echus();
        let l = self.poses.get(&conversation).into_iter().flatten();
        if l.filter(|p| p.part()).count() + n > MAX {
            return Err(Erreur::FichierPlein);
        }
        if self.stock.len() < n {
            self.arret = false;
            return if self.cles.is_empty() {
                Ok(false)
            } else {
                Err(Erreur::PasMaintenant)
            };
        }
        let l = self.stock.drain(..n).map(|(jour, jeton)| Pose {
            jour,
            jeton,
            depose: false,
            echange: None,
        });
        self.poses.entry(conversation).or_default().extend(l);
        Ok(true)
    }

    fn oublier_echus(&mut self) {
        let auj = self.jour.max(self.dernier);
        let compte = |e: &Self| e.stock.len() + e.poses.values().map(Vec::len).sum::<usize>();
        let avant = compte(self);
        self.stock.retain(|(j, _)| j + JOURS > auj);
        self.poses.retain(|_, l| {
            l.retain(|p| p.jour + JOURS > auj);
            !l.is_empty()
        });
        self.a_garder |= compte(self) != avant;
    }

    // ------------------------------------------------------------ places redemandées

    /// L'envoi attend qu'on ait redemandé les places des autres conversations, les mieux garnies d'abord.
    fn retenir(&mut self, soi: Soi, demande: u64, n: usize) {
        self.retenus.push((soi, demande, n));
        if self.retour.is_none() && self.a_voir.is_empty() {
            self.a_voir = self.poses.keys().copied().collect();
            self.a_voir.sort_by_key(|c| self.poses[c].len());
        }
    }

    fn redemander(&mut self, requete: u64) -> Option<Requete> {
        if let Some(mut r) = self.retour.take_if(|r| r.pas == Pas::Prete) {
            // Des jetons ont pu échoir pendant l'écriture.
            let l = self.poses.get(&r.conversation).into_iter().flatten();
            let voulus = l.filter(|p| r.jetons.contains(&p.jeton));
            let (jetons, demandes): (Vec<_>, Vec<_>) = voulus
                .filter_map(|p| Some((p.jeton.clone(), p.echange.as_ref()?.0.clone())))
                .unzip();
            if !jetons.is_empty() {
                let quoi = annuaire::rendre_espace(&jetons, &demandes);
                (r.jetons, r.pas) = (jetons, Pas::Partie(requete));
                self.retour = Some(r);
                return Some(quoi);
            }
        }
        if self.retour.is_some() {
            return None;
        }
        self.servir();
        while !self.retenus.is_empty() {
            let Some(c) = self.a_voir.pop() else {
                self.lacher(|| Erreur::FichierPlein);
                break;
            };
            if self.preparer(c) {
                break;
            }
        }
        None
    }

    /// Envois retenus que la réserve peut servir.
    fn servir(&mut self) {
        for (soi, demande, n) in std::mem::take(&mut self.retenus) {
            let Some(e) = self.envois.get(&(soi, demande)) else {
                continue;
            };
            match self.donner((soi, e.ik), n) {
                Ok(true) => self.sortis.push((soi, demande)),
                Ok(false) => self.retenus.push((soi, demande, n)),
                Err(e) => {
                    let a = self.fin(soi, demande, Err(e));
                    self.refus.extend(a.map(|a| (soi, a)));
                }
            }
        }
    }

    fn lacher(&mut self, e: impl Fn() -> Erreur) {
        self.a_voir.clear();
        for (soi, demande, _) in std::mem::take(&mut self.retenus) {
            let a = self.fin(soi, demande, Err(e()));
            self.refus.extend(a.map(|a| (soi, a)));
        }
    }

    /// Le serveur n'a pas répondu, ou la réserve ne s'écrit pas : l'envoi sera refait, les mêmes demandes avec lui.
    fn abandonner(&mut self) {
        self.retour = None;
        self.lacher(|| Erreur::PasMaintenant);
    }

    /// Demandes en blanc pour les places de cette conversation, pas plus qu'il n'en manque ; faux : rien à y
    /// redemander.
    fn preparer(&mut self, conversation: Conversation) -> bool {
        // Un envoi en route y dépose peut-être ces jetons.
        let retenu = |cle: &(Soi, u64)| self.retenus.iter().any(|r| (r.0, r.1) == *cle);
        let en_route =
            |(cle, e): (&(Soi, u64), &Envoi)| (cle.0, e.ik) == conversation && !retenu(cle);
        if self.envois.iter().any(en_route) {
            return false;
        }
        let voulus = self.retenus.iter().map(|r| r.2).sum::<usize>();
        let n = voulus.saturating_sub(self.stock.len()).min(MAX);
        let Some(l) = self.poses.get_mut(&conversation) else {
            return false;
        };
        // Les plus récents d'abord : le jeton neuf vaut autant de jours que celui qu'il remplace.
        l.sort_by_key(|p| std::cmp::Reverse(p.jour));
        let mut jetons = Vec::new();
        for p in l.iter_mut() {
            if jetons.len() == n {
                break;
            }
            let Some(spki) = self.spki.get(&p.jour) else {
                continue;
            };
            if p.echange.is_none() {
                let Ok(d) = jetons::preparer(spki, &self.hote) else {
                    continue;
                };
                p.echange = Some((d.requete, d.etat));
            }
            jetons.push(p.jeton.clone());
        }
        if jetons.is_empty() {
            return false;
        }
        self.a_garder = true;
        self.retour = Some(Retour {
            conversation,
            jetons,
            pas: Pas::AEcrire,
        });
        true
    }

    fn rendues(&mut self, r: Retour, sorts: Vec<SortPlace>) {
        let mut l = self.poses.remove(&r.conversation).unwrap_or_default();
        let toutes = !sorts.contains(&SortPlace::Prise);
        for (jeton, sort) in r.jetons.into_iter().zip(sorts) {
            let Some(i) = l.iter().position(|p| p.jeton == jeton) else {
                continue;
            };
            if sort == SortPlace::Prise {
                l[i].echange = None;
                continue;
            }
            let p = l.remove(i);
            let neuf = match (sort, p.echange, self.spki.get(&p.jour)) {
                (SortPlace::Neuf, ..) => Some(p.jeton),
                (SortPlace::Rendue(sig), Some((_, etat)), Some(spki)) => {
                    jetons::finaliser(spki, &self.hote, &etat, &sig).ok()
                }
                _ => None,
            };
            if let Some(j) = neuf {
                self.ranger(p.jour, j);
            }
        }
        if !l.is_empty() {
            self.poses.insert(r.conversation, l);
            if toutes {
                self.a_voir.push(r.conversation);
            }
        }
        self.a_garder = true;
    }

    // ------------------------------------------------------------ réserve écrite

    /// Des jetons viennent de sortir : la réserve s'écrit avant qu'ils soient présentés.
    pub fn a_ranger(&self) -> bool {
        !self.sortis.is_empty()
    }

    pub fn ecriture(&mut self, n: u64) {
        self.a_garder = false;
        if !self.sortis.is_empty() {
            self.ranges.push((n, std::mem::take(&mut self.sortis)));
        }
        if let Some(r) = self.retour.as_mut().filter(|r| r.pas == Pas::AEcrire) {
            r.pas = Pas::Ecriture(n);
        }
    }

    /// Réserve écrite, ou non : les envois qui repartent, ou leur refus.
    pub fn rangee(&mut self, n: u64, ok: bool) -> Vec<Reparti> {
        if let Some(r) = (self.retour.as_mut()).filter(|r| r.pas == Pas::Ecriture(n)) {
            r.pas = Pas::Prete;
            if !ok {
                self.abandonner();
            }
        }
        let Some(i) = self.ranges.iter().position(|x| x.0 == n) else {
            return Vec::new();
        };
        let (_, l) = self.ranges.remove(i);
        let un = |(soi, demande): (Soi, u64)| {
            let Envoi {
                ik, fichier, quoi, ..
            } = self.envois.remove(&(soi, demande))?;
            if !ok {
                // Encore dans la réserve gardée : présentés, ils pourraient l'être dans deux conversations.
                if let Some(l) = self.poses.get_mut(&(soi, ik)) {
                    l.retain(|p| !p.part());
                }
                let resultat = Err(Erreur::PasMaintenant);
                return Some((soi, Err(Action::Fichier { demande, resultat })));
            }
            let e = Evenement::Fichier {
                demande,
                ik,
                fichier,
                quoi,
                jetons: Vec::new(),
            };
            Some((soi, Ok(e)))
        };
        l.into_iter().filter_map(un).collect()
    }
}

type Garde = (
    u32,
    VecDeque<(u32, Vec<u8>)>,
    BTreeMap<Conversation, Vec<Pose>>,
    BTreeMap<u32, Vec<u8>>,
);

/// [`Espace::en_json`] relu.
fn lire(v: &Value) -> Option<Garde> {
    let octets = |v: &Value| unb64u(v.as_str()?).ok();
    let jour = |v: &Value| u32::try_from(v.as_u64()?).ok();
    let jeton = |v: &Value| octets(v).filter(|j| j.len() == jetons::JETON_LEN);
    let pose = |v: &Value| {
        let echange = match v.get(3)? {
            Value::Null => None,
            e => Some((octets(e.get(0)?)?, Zeroizing::new(octets(e.get(1)?)?))),
        };
        Some(Pose {
            jour: jour(v.get(0)?)?,
            jeton: jeton(v.get(1)?)?,
            depose: v.get(2)?.as_bool()?,
            echange,
        })
    };
    let poses = |v: &Value| {
        let soi = match v.get(0)? {
            Value::Null => None,
            x => Some(octets(x)?.try_into().ok()?),
        };
        let ik = octets(v.get(1)?)?.try_into().ok()?;
        let l = v.get(2)?.as_array()?.iter().map(pose);
        Some(((soi, ik), l.collect::<Option<_>>()?))
    };
    let un = |v: &Value| Some((jour(v.get(0)?)?, jeton(v.get(1)?)?));
    let cle = |v: &Value| Some((jour(v.get(0)?)?, octets(v.get(1)?)?));
    let liste = |cle| v.get(cle).and_then(Value::as_array);
    Some((
        jour(v.get("dernier")?)?,
        liste("jetons")?.iter().map(un).collect::<Option<_>>()?,
        liste("poses")?.iter().map(poses).collect::<Option<_>>()?,
        liste("cles")?.iter().map(cle).collect::<Option<_>>()?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::annuaire::Corps;
    use blind_rsa_signatures::{BlindMessage, SecretKeySha384PSSDeterministic as Sk};

    const CREER: SurFichier = SurFichier::Creer {
        morceaux: 801,
        jours: 7,
    };
    const HOTE: &str = "shhgone.test";

    fn vecteur(cle: &str) -> Vec<u8> {
        let v: Value =
            serde_json::from_str(include_str!("../../vectors/privacypass.json")).unwrap();
        let s = v[cle].as_str().unwrap();
        let o = |i| u8::from_str_radix(&s[i..i + 2], 16).unwrap();
        (0..s.len()).step_by(2).map(o).collect()
    }

    fn banc(jours: &[u32]) -> Espace {
        let mut e = Espace::nouveau(HOTE.into(), None);
        let un = |(i, jour): (usize, &u32)| (*jour, vec![i as u8; jetons::JETON_LEN]);
        e.stock = jours.iter().enumerate().map(un).collect();
        e.spki = jours.iter().map(|j| (*j, vecteur("spki_hex"))).collect();
        rouvrir(&e)
    }

    /// L'app tuée, puis rouverte sur la réserve écrite.
    fn rouvrir(e: &Espace) -> Espace {
        let mut x = Espace::nouveau(HOTE.into(), Some(&e.en_json()));
        x.jour = 10;
        x
    }

    /// Premiers octets des jetons partis avec cet envoi.
    fn envoyer(e: &mut Espace, demande: u64, conversation: u8) -> Vec<u8> {
        let ik = [conversation; 32];
        let fichier = [demande as u8; 16];
        let jetons = Vec::new();
        let quoi = CREER;
        let x = Evenement::Fichier {
            demande,
            ik,
            fichier,
            quoi,
            jetons,
        };
        partis(e.entrer(None, x))
    }

    fn partis(e: Evenement) -> Vec<u8> {
        match e {
            Evenement::Fichier { jetons, .. } => jetons.iter().map(|j| j[0]).collect(),
            _ => panic!(),
        }
    }

    fn erreur(a: Action) -> Option<Erreur> {
        match a {
            Action::Fichier { resultat, .. } => resultat.err(),
            _ => panic!(),
        }
    }

    fn finir(e: &mut Espace, demande: u64, r: Erreur) -> Option<Erreur> {
        let resultat = Err(r);
        erreur(e.sortir(10, None, Action::Fichier { demande, resultat })?)
    }

    fn creer(e: &mut Espace, demande: u64) {
        let resultat = Ok(None);
        let a = Action::Fichier { demande, resultat };
        assert!(erreur(e.sortir(10, None, a).unwrap()).is_none());
    }

    fn manque(e: &mut Espace, demande: u64, n: u8) {
        assert!(finir(e, demande, Erreur::EspaceManque(n)).is_none());
    }

    /// Écriture `n` faite : les jetons de l'envoi qui repart.
    fn ecrire(e: &mut Espace, n: u64) -> Vec<u8> {
        e.ecriture(n);
        let l = e.rangee(n, true);
        let l = l.into_iter().map(|(_, x)| e.entrer(None, x.ok().unwrap()));
        l.flat_map(partis).collect()
    }

    /// `n` jetons déposés dans la conversation par un fichier créé.
    fn deposer(e: &mut Espace, demande: u64, conversation: u8, n: u8) -> Vec<u8> {
        envoyer(e, demande, conversation);
        manque(e, demande, n);
        let l = ecrire(e, demande);
        creer(e, demande);
        l
    }

    fn corps(r: &Requete) -> Value {
        assert!(r.route == "directory/space/return" && !r.session);
        match &r.corps {
            Corps::Json(v) => serde_json::from_slice(v).unwrap(),
            _ => panic!(),
        }
    }

    /// Le serveur répond à la requête `n` : toutes rendues, ou toutes dans cet état.
    fn repondre(e: &mut Espace, n: u64, r: &Requete, etat: &str) {
        let sk = Sk::from_der(&vecteur("sk_pkcs8_hex")).unwrap();
        let un = |d: &Value| {
            let d = unb64u(d.as_str().unwrap()).unwrap();
            let sig = sk.blind_sign(BlindMessage(d[3..].to_vec())).unwrap();
            match etat {
                "rendue" => json!({ "etat": etat, "signature": b64u(&sig.0) }),
                _ => json!({ "etat": etat }),
            }
        };
        let demandes = corps(r)["demandes"].clone();
        let l = demandes.as_array().unwrap().iter().map(un);
        let corps = json!({ "places": l.collect::<Value>() }).to_string();
        let corps = corps.as_bytes();
        let (statut, date_ms) = (200, None);
        assert!(e.attend(n));
        let r = Reponse {
            statut,
            date_ms,
            corps,
        };
        e.reponse(n, Some(&r));
    }

    fn refus(e: &mut Espace) -> Option<Erreur> {
        erreur(e.refus.pop()?.1)
    }

    #[test]
    fn les_plus_anciens_partent_une_fois_la_reserve_ecrite() {
        let mut e = banc(&[3, 4, 9, 10, 10]);
        assert!(envoyer(&mut e, 1, 1).is_empty());
        manque(&mut e, 1, 2);
        // Le jeton du jour 3 est échu ; la réserve écrite n'a plus ceux qui partent.
        assert!(e.a_ranger() && e.stock.iter().all(|(jour, _)| *jour == 10));
        assert!(e.rangee(4, true).is_empty());
        assert_eq!(ecrire(&mut e, 5), [1, 2]);
        assert!(!e.a_ranger());
        // Réseau coupé, ou app tuée : la même conversation les présente de nouveau, une autre jamais.
        assert!(matches!(
            finir(&mut e, 1, Erreur::Reseau),
            Some(Erreur::Reseau)
        ));
        let mut e = rouvrir(&e);
        assert_eq!(envoyer(&mut e, 2, 1), [1, 2]);
        assert!(envoyer(&mut e, 3, 2).is_empty());
        // Déposés : le serveur compte déjà leur place.
        creer(&mut e, 2);
        assert!(envoyer(&mut rouvrir(&e), 4, 1).is_empty());
    }

    #[test]
    fn refuses_ils_ne_partent_plus() {
        let mut e = banc(&[10]);
        envoyer(&mut e, 1, 1);
        manque(&mut e, 1, 1);
        ecrire(&mut e, 1);
        assert!(matches!(
            finir(&mut e, 1, Erreur::Jeton),
            Some(Erreur::PasMaintenant)
        ));
        assert!(envoyer(&mut e, 2, 1).is_empty());
    }

    #[test]
    fn lots_interrompus_repris_a_l_ouverture() {
        let mut e = banc(&[]);
        assert!(!e.en_retard(10), "fichiers fermés");
        e.dernier = 8;
        let mut e = rouvrir(&e);
        assert!(e.en_retard(10) && !e.en_retard(8));
        e.publiees(&[0; 32], Vec::new());
        assert!(!e.en_retard(10));
    }

    #[test]
    fn pas_assez_rien_ne_part() {
        let mut e = banc(&[10; MAX]);
        envoyer(&mut e, 1, 1);
        let plein = |x| matches!(x, Some(Erreur::FichierPlein));
        assert!(plein(finir(&mut e, 1, Erreur::EspaceManque(42))));
        assert_eq!(e.stock.len(), MAX);
        envoyer(&mut e, 1, 1);
        manque(&mut e, 1, 40);
        e.ecriture(1);
        // Réserve pas écrite : ses jetons ne sont jamais présentés.
        assert!(matches!(
            <[_; 1]>::try_from(e.rangee(1, false)).map(|[x]| x),
            Ok((None, Err(Action::Fichier { .. })))
        ));
        assert!(envoyer(&mut e, 2, 1).is_empty());
        manque(&mut e, 2, 2);
        assert!(e.avancer(1).is_none() && plein(refus(&mut e)));
        // Un lot reste à prendre : bientôt.
        e.cles.push_back((11, Vec::new()));
        envoyer(&mut e, 3, 1);
        assert!(matches!(
            finir(&mut e, 3, Erreur::EspaceManque(2)),
            Some(Erreur::PasMaintenant)
        ));
        envoyer(&mut e, 4, 1);
        assert!(matches!(
            finir(&mut e, 4, Erreur::EspaceManque(0)),
            Some(Erreur::PasMaintenant)
        ));
    }

    #[test]
    fn jamais_plus_de_jetons_qu_un_envoi_n_en_porte() {
        let mut e = banc(&[10; 50]);
        envoyer(&mut e, 1, 1);
        manque(&mut e, 1, MAX as u8);
        assert_eq!(ecrire(&mut e, 1).len(), MAX);
        assert!(matches!(
            finir(&mut e, 1, Erreur::EspaceManque(1)),
            Some(Erreur::FichierPlein)
        ));
        assert_eq!(e.stock.len(), 50 - MAX);
    }

    #[test]
    fn deux_envois_ensemble_partagent_la_place() {
        let mut e = banc(&[10; 3]);
        envoyer(&mut e, 1, 1);
        envoyer(&mut e, 2, 1);
        manque(&mut e, 1, 1);
        manque(&mut e, 2, 1);
        assert_eq!(ecrire(&mut e, 1), [0, 0]);
        assert_eq!(e.stock.len(), 2);
    }

    #[test]
    fn les_places_liberees_servent_a_une_autre_conversation() {
        let mut e = banc(&[10; 45]);
        deposer(&mut e, 1, 1, 41);
        deposer(&mut e, 2, 2, 2);
        envoyer(&mut e, 3, 3);
        manque(&mut e, 3, 41);
        // La mieux garnie d'abord, pas plus qu'il n'en manque, une fois les demandes écrites.
        assert!(e.avancer(1).is_none() && e.a_garder);
        assert!(e.avancer(1).is_none());
        assert!(ecrire(&mut e, 3).is_empty());
        let r = e.avancer(4).unwrap();
        let premiers = corps(&r)["jetons"].as_array().unwrap().clone();
        assert_eq!(premiers.len(), 39);
        repondre(&mut e, 4, &r, "rendue");
        assert!(e.avancer(5).is_none() && e.a_ranger());
        e.ecriture(6);
        let Ok([(None, Ok(x))]) = <[_; 1]>::try_from(e.rangee(6, true)) else {
            panic!()
        };
        let Evenement::Fichier { jetons, .. } = e.entrer(None, x) else {
            panic!()
        };
        assert_eq!(jetons.len(), 41);
        assert!(jetons.iter().all(|j| !premiers.contains(&b64u(j).into())));
        creer(&mut e, 3);
        assert_eq!(e.poses.values().map(Vec::len).sum::<usize>(), 45);
    }

    #[test]
    fn places_encore_prises_le_fichier_attend() {
        let mut e = banc(&[10; 3]);
        deposer(&mut e, 1, 1, 2);
        deposer(&mut e, 2, 2, 1);
        envoyer(&mut e, 3, 3);
        manque(&mut e, 3, 1);
        for n in [10, 20] {
            assert!(e.avancer(n).is_none() && refus(&mut e).is_none());
            ecrire(&mut e, n);
            let r = e.avancer(n).unwrap();
            repondre(&mut e, n, &r, "prise");
        }
        assert!(e.avancer(30).is_none() && !e.a_ranger());
        assert!(matches!(refus(&mut e), Some(Erreur::FichierPlein)));
        assert!(e.poses.values().flatten().all(|p| p.echange.is_none()));
    }

    #[test]
    fn reponse_perdue_la_meme_demande_repart() {
        let mut e = banc(&[10]);
        deposer(&mut e, 1, 1, 1);
        let mut demandes = Vec::new();
        for n in [10, 20] {
            envoyer(&mut e, n, 2);
            manque(&mut e, n, 1);
            e.avancer(n);
            ecrire(&mut e, n);
            let r = e.avancer(n).unwrap();
            demandes.push(corps(&r)["demandes"].clone());
            if n == 10 {
                e.reponse(n, None);
                assert!(matches!(refus(&mut e), Some(Erreur::PasMaintenant)));
                e = rouvrir(&e);
                assert!(envoyer(&mut e, 11, 1).is_empty());
                finir(&mut e, 11, Erreur::Reseau);
            } else {
                repondre(&mut e, n, &r, "rendue");
                e.avancer(n);
                assert_eq!(ecrire(&mut e, n).len(), 1);
            }
        }
        assert_eq!(demandes[0], demandes[1]);
    }

    /// App tuée entre la réserve et l'envoi : le jeton, que le serveur n'a jamais vu, sert ailleurs.
    #[test]
    fn jeton_jamais_arrive_repris() {
        let mut e = banc(&[10]);
        envoyer(&mut e, 1, 1);
        manque(&mut e, 1, 1);
        e.ecriture(1);
        let mut e = rouvrir(&e);
        envoyer(&mut e, 2, 2);
        manque(&mut e, 2, 1);
        e.avancer(2);
        ecrire(&mut e, 2);
        let r = e.avancer(3).unwrap();
        repondre(&mut e, 3, &r, "neuf");
        e.avancer(4);
        assert_eq!(ecrire(&mut e, 4), [0]);
    }

    #[test]
    fn envoi_en_route_sa_place_ne_se_redemande_pas() {
        let mut e = banc(&[10]);
        envoyer(&mut e, 1, 1);
        manque(&mut e, 1, 1);
        ecrire(&mut e, 1);
        envoyer(&mut e, 2, 2);
        manque(&mut e, 2, 1);
        assert!(e.avancer(2).is_none() && e.retour.is_none());
        assert!(matches!(refus(&mut e), Some(Erreur::FichierPlein)));
    }

    #[test]
    fn jeton_perdu_oublie() {
        let mut e = banc(&[10]);
        deposer(&mut e, 1, 1, 1);
        envoyer(&mut e, 2, 2);
        manque(&mut e, 2, 1);
        e.avancer(2);
        ecrire(&mut e, 2);
        let r = e.avancer(3).unwrap();
        repondre(&mut e, 3, &r, "perdu");
        assert!(e.avancer(4).is_none() && e.poses.is_empty() && e.stock.is_empty());
        assert!(matches!(refus(&mut e), Some(Erreur::FichierPlein)));
    }
}
