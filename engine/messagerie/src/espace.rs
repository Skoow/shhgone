//! Jetons d'espace (conception `docs/conception/specs/2027-01-01-gros-fichiers-et-espace-design.md` §3) : anonymes,
//! chacun donne la place d'un fichier de 50 Mo dans une conversation. Posé entre les conversations et l'app : un envoi
//! refusé faute de place repart d'ici avec les jetons qui manquent.
//!
//! - Un lot entier par jour, que l'on envoie ou non : le prendre ne dit rien des envois.
//! - Un jeton donné à un fichier n'est jamais présenté pour un autre : deux conversations montreraient le même.
use crate::annuaire::{self, CleEspace, Reponse, Requete};
use crate::app::Soi;
use crate::conversations::{Action, Erreur, Evenement};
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
}

pub(crate) struct Espace {
    hote: String,
    /// Dernier jour dont le lot est pris ; 0 : aucun.
    dernier: u32,
    /// Clés reçues depuis l'ouverture de l'app.
    lues: bool,
    /// Par jour croissant.
    stock: VecDeque<(u32, Vec<u8>)>,
    /// Clés dont le lot reste à prendre, par jour croissant : le serveur ne revient pas en arrière.
    cles: VecDeque<(u32, Vec<u8>)>,
    demande: Option<Demande>,
    /// Après un échec, jusqu'à [`Self::reessayer`].
    arret: bool,
    /// Jetons donnés à un fichier, jamais gardés sur l'appareil.
    donnes: BTreeMap<Id, Vec<Vec<u8>>>,
    envois: BTreeMap<(Soi, u64), Envoi>,
    /// Attendent que la réserve sans leurs jetons soit écrite.
    sortis: Vec<(Soi, u64)>,
    /// Le numéro de cette écriture, et qui l'attend.
    ranges: Vec<(u64, Vec<(Soi, u64)>)>,
    pub a_garder: bool,
}

impl Espace {
    /// `garde` : [`Self::en_json`] ; autre forme : rien.
    pub fn nouveau(hote: String, garde: Option<&Value>) -> Self {
        let lire = |v: &Value| {
            let un = |v: &Value| {
                let jour = u32::try_from(v.get(0)?.as_u64()?).ok()?;
                let jeton = unb64u(v.get(1)?.as_str()?).ok()?;
                (jeton.len() == jetons::JETON_LEN).then_some((jour, jeton))
            };
            let dernier = u32::try_from(v.get("dernier")?.as_u64()?).ok()?;
            let l = v.get("jetons")?.as_array()?;
            Some((dernier, l.iter().map(un).collect::<Option<_>>()?))
        };
        let (dernier, stock) = garde.and_then(lire).unwrap_or_default();
        Self {
            hote,
            dernier,
            lues: false,
            stock,
            cles: VecDeque::new(),
            demande: None,
            arret: false,
            donnes: BTreeMap::new(),
            envois: BTreeMap::new(),
            sortis: Vec::new(),
            ranges: Vec::new(),
            a_garder: false,
        }
    }

    pub fn en_json(&self) -> Value {
        let l = self.stock.iter().map(|(jour, j)| json!([jour, b64u(j)]));
        json!({ "dernier": self.dernier, "jetons": l.collect::<Value>() })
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

    /// Clés publiées, pour les jours dont le lot n'est pas pris ; une signature fausse : aucune.
    pub fn publiees(&mut self, cle_serveur: &[u8; 32], mut cles: Vec<CleEspace>) {
        cles.sort_by_key(|c| c.0);
        self.lues = true;
        let juste = |(jour, spki, sig): &CleEspace| {
            verifier_cle_jetons(cle_serveur, SORTE, *jour, spki, sig).is_ok()
        };
        if self.demande.is_none() && cles.len() <= JOURS as usize && cles.iter().all(juste) {
            let l = cles.into_iter().map(|(jour, spki, _)| (jour, spki));
            self.cles = l.filter(|(jour, _)| *jour > self.dernier).collect();
            self.arret = false;
        }
    }

    /// Demande du lot suivant ; `requete` : son numéro, s'il y en a une.
    pub fn avancer(&mut self, requete: impl FnOnce() -> u64) -> Option<(u64, Requete)> {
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
        let requete = requete();
        self.demande = Some(Demande {
            requete,
            jour,
            spki,
            etats,
        });
        Some((requete, annuaire::emettre_espace(jour, &requetes)))
    }

    pub fn attend(&self, requete: u64) -> bool {
        self.demande.as_ref().is_some_and(|d| d.requete == requete)
    }

    /// Réponse de la requête attendue ; `None` : pas de réponse.
    pub fn reponse(&mut self, r: Option<&Reponse>) {
        let Some(d) = self.demande.take() else {
            return;
        };
        let lot = match r.map(annuaire::lire_espace) {
            Some(Ok(signatures)) => self.finir(&d, &signatures),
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
        self.stock.extend(lot.into_iter().map(|j| (d.jour, j)));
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

    /// Événement d'une identité : une création de fichier part avec les jetons qui lui sont donnés.
    pub fn entrer(&mut self, soi: Soi, mut e: Evenement) -> Evenement {
        if let Evenement::Fichier {
            demande,
            ik,
            fichier,
            quoi: quoi @ SurFichier::Creer { .. },
            jetons,
        } = &mut e
        {
            *jetons = self.donnes.get(fichier).cloned().unwrap_or_default();
            let envoi = Envoi {
                ik: *ik,
                fichier: *fichier,
                quoi: *quoi,
            };
            self.envois.insert((soi, *demande), envoi);
        }
        e
    }

    /// Action d'une identité, telle que l'app doit la recevoir ; `None` : l'envoi repart avec des jetons de plus.
    pub fn sortir(&mut self, jour: u32, soi: Soi, a: Action) -> Option<Action> {
        let Action::Fichier { demande, resultat } = a else {
            return Some(a);
        };
        let Some(e) = self.envois.get(&(soi, demande)) else {
            return Some(Action::Fichier { demande, resultat });
        };
        let fichier = e.fichier;
        let resultat = match resultat {
            Err(Erreur::EspaceManque(n)) => match self.donner(jour, fichier, n.into()) {
                Ok(()) => {
                    self.sortis.push((soi, demande));
                    return None;
                }
                Err(e) => Err(e),
            },
            // Échu, ou déjà vu ailleurs : d'autres serviront.
            Err(Erreur::Jeton) => {
                self.donnes.remove(&fichier);
                Err(Erreur::PasMaintenant)
            }
            Ok(x) => {
                self.donnes.remove(&fichier);
                Ok(x)
            }
            e => e,
        };
        self.envois.remove(&(soi, demande));
        Some(Action::Fichier { demande, resultat })
    }

    /// Les `n` plus anciens jetons qui valent encore vont à `fichier`.
    fn donner(&mut self, jour: u32, fichier: Id, n: usize) -> Result<(), Erreur> {
        let auj = jour.max(self.dernier);
        let avant = self.stock.len();
        self.stock.retain(|(j, _)| j + JOURS > auj);
        self.a_garder |= self.stock.len() != avant;
        let deja = self.donnes.get(&fichier).map_or(0, Vec::len);
        if deja + n > MAX {
            return Err(Erreur::FichierPlein);
        }
        if n == 0 || self.stock.len() < n {
            let en_route = n == 0 || !self.cles.is_empty();
            self.arret = false;
            return Err([Erreur::FichierPlein, Erreur::PasMaintenant][usize::from(en_route)]);
        }
        let l = self.stock.drain(..n).map(|(_, j)| j);
        self.donnes.entry(fichier).or_default().extend(l);
        Ok(())
    }

    /// Des jetons viennent de sortir : la réserve s'écrit avant qu'ils soient présentés.
    pub fn a_ranger(&self) -> bool {
        !self.sortis.is_empty()
    }

    pub fn ecriture(&mut self, n: u64) {
        self.a_garder = false;
        if !self.sortis.is_empty() {
            self.ranges.push((n, std::mem::take(&mut self.sortis)));
        }
    }

    /// Réserve écrite, ou non : les envois qui repartent, ou leur refus.
    pub fn rangee(&mut self, n: u64, ok: bool) -> Vec<Reparti> {
        let Some(i) = self.ranges.iter().position(|x| x.0 == n) else {
            return Vec::new();
        };
        let (_, l) = self.ranges.remove(i);
        let un = |(soi, demande): (Soi, u64)| {
            let Envoi { ik, fichier, quoi } = self.envois.remove(&(soi, demande))?;
            if !ok {
                // Encore dans la réserve gardée : présentés, ils pourraient l'être deux fois.
                self.donnes.remove(&fichier);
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

#[cfg(test)]
mod tests {
    use super::*;

    const CREER: SurFichier = SurFichier::Creer {
        morceaux: 801,
        jours: 7,
    };

    fn banc(jours: &[u32]) -> Espace {
        let mut e = Espace::nouveau("hote".into(), None);
        let un = |(i, jour): (usize, &u32)| (*jour, vec![i as u8; jetons::JETON_LEN]);
        e.stock = jours.iter().enumerate().map(un).collect();
        Espace::nouveau("hote".into(), Some(&e.en_json()))
    }

    /// Premiers octets des jetons partis avec cet envoi.
    fn envoyer(e: &mut Espace, demande: u64, fichier: u8) -> Vec<u8> {
        let ik = [7; 32];
        let fichier = [fichier; 16];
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

    fn finir(e: &mut Espace, demande: u64, r: Erreur) -> Option<Erreur> {
        let resultat = Err(r);
        match e.sortir(10, None, Action::Fichier { demande, resultat })? {
            Action::Fichier { resultat, .. } => resultat.err(),
            _ => panic!(),
        }
    }

    #[test]
    fn les_plus_anciens_partent_une_fois_la_reserve_ecrite() {
        let mut e = banc(&[3, 4, 9, 10, 10]);
        assert!(envoyer(&mut e, 1, 1).is_empty());
        assert!(finir(&mut e, 1, Erreur::EspaceManque(2)).is_none());
        // Le jeton du jour 3 est échu ; la réserve écrite n'a plus ceux qui partent.
        assert!(e.a_ranger() && e.stock.iter().all(|(jour, _)| *jour == 10));
        e.ecriture(5);
        assert!(!e.a_ranger() && e.rangee(4, true).is_empty());
        let Ok((None, Ok(x))) = <[_; 1]>::try_from(e.rangee(5, true)).map(|[x]| x) else {
            panic!()
        };
        assert_eq!(partis(e.entrer(None, x)), [1, 2]);
        // Réseau coupé : le même envoi les présente de nouveau, un autre jamais.
        assert!(matches!(
            finir(&mut e, 1, Erreur::Reseau),
            Some(Erreur::Reseau)
        ));
        assert_eq!(envoyer(&mut e, 2, 1), [1, 2]);
        assert!(envoyer(&mut e, 3, 2).is_empty());
        // Refusés : oubliés.
        assert!(matches!(
            finir(&mut e, 2, Erreur::Jeton),
            Some(Erreur::PasMaintenant)
        ));
        assert!(envoyer(&mut e, 4, 1).is_empty());
    }

    #[test]
    fn lots_interrompus_repris_a_l_ouverture() {
        let mut e = banc(&[]);
        assert!(!e.en_retard(10), "fichiers fermés");
        e.dernier = 8;
        let mut e = Espace::nouveau("hote".into(), Some(&e.en_json()));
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
        assert!(finir(&mut e, 1, Erreur::EspaceManque(40)).is_none());
        e.ecriture(1);
        // Réserve pas écrite : ses jetons ne sont jamais présentés.
        assert!(matches!(
            <[_; 1]>::try_from(e.rangee(1, false)).map(|[x]| x),
            Ok((None, Err(Action::Fichier { .. })))
        ));
        assert!(envoyer(&mut e, 2, 1).is_empty());
        assert!(plein(finir(&mut e, 2, Erreur::EspaceManque(2))));
        // Un lot reste à prendre : bientôt.
        e.cles.push_back((11, Vec::new()));
        envoyer(&mut e, 3, 1);
        assert!(matches!(
            finir(&mut e, 3, Erreur::EspaceManque(2)),
            Some(Erreur::PasMaintenant)
        ));
    }

    #[test]
    fn jamais_plus_de_jetons_qu_un_envoi_n_en_porte() {
        let mut e = banc(&[10; 50]);
        envoyer(&mut e, 1, 1);
        assert!(finir(&mut e, 1, Erreur::EspaceManque(MAX as u8)).is_none());
        e.ecriture(1);
        for (_, x) in e.rangee(1, true) {
            assert_eq!(partis(e.entrer(None, x.ok().unwrap())).len(), MAX);
        }
        assert!(matches!(
            finir(&mut e, 1, Erreur::EspaceManque(1)),
            Some(Erreur::FichierPlein)
        ));
        assert_eq!(e.stock.len(), 50 - MAX);
    }
}
