//! Simulateur au hasard : des téléphones entiers face au faux serveur, fonctions croisées, pannes
//! (réseau, réponse perdue, écriture ratée, app tuée), puis retour au calme et invariants.
//! Les suites d'actions viennent de la graine ; les identifiants, de l'aléa du système.
//! Long passage, à lancer à part : `GRAINES=debut..fin MODE=0..7 REDUIRE=1` pour `hasard`,
//! `TOUT=1` pour essayer toutes les pannes des croisements précis au lieu d'une sur dix-sept.
mod serveur;
use p256::ecdsa::signature::Signer;
use serde_json::{Value, json};
use serveur::*;
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_messagerie::Issue;
use shhdrop_messagerie::annuaire::Niveau;
use shhdrop_messagerie::app::{Action, App, Evenement, Moment, Ouverture};
use shhdrop_messagerie::appels::{self, Description, Etat, EtatLien, Paire, Qui, Son};
use shhdrop_messagerie::coffres::{
    self, Coffre, Echec, Ecrit, IdIdentite, Lu, Prive, Profil, Telephone,
};
use shhdrop_messagerie::contacts::{self, DemandeRecue, Resultat};
use shhdrop_messagerie::contrats::{Constat, Contrat, Micro};
use shhdrop_messagerie::conversations::{self, Enregistrement};
use shhdrop_messagerie::discussions::{
    self, Acte, Corps, Etat as Suite, Invite, Ligne, Neuf, PETIT_MAX,
};
use shhdrop_messagerie::fichiers::{Original, Transfert};
use shhdrop_messagerie::hors_ligne;
use shhdrop_messagerie::suppression::{self, Suppression};
use shhdrop_messagerie::{preuve, profil};
use shhdrop_salon::{
    Capture, Contenu, Conversation, EN_TETE4_CONTROLE, EnTete4, Enveloppe, Genre, GesteGroupe,
    Graine, IdentiteCompte, Lecture, Message, Minuteur, Recu, Regle, SortePiece, VIGNETTE_MAX,
    decoder, encoder, nouvel_id,
};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use zeroize::Zeroizing;

type Ik = [u8; 32];
type Id = [u8; 16];
type D = discussions::Evenement;
type C = contacts::Evenement;
type V = conversations::Evenement;
type P = appels::Evenement;

const A: usize = 0;
const B: usize = 1;
const PSEUDOS: [&str; 3] = ["alice", "bob", "carole"];
const GESTES: u64 = 60;
const MINUTE: u64 = 60_000;
const BOITE_PLEINE: u8 = 2;
const TRAME: u8 = 3;
const SDP: &str = "v=0\r\na=fingerprint:sha-256 AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n";

/// Ce que la machine a répondu à une demande.
enum Rendu {
    Dit(Result<Option<Id>, discussions::Refus>),
    Fin,
    Trouve(Option<Resultat>),
    Relevees(Vec<DemandeRecue>),
    Qr(Option<String>),
}

/// Ce que le téléphone garde d'une identité ajoutée ; échangé avec les mêmes champs de [`Tel`] le
/// temps d'une action à son nom.
#[derive(Default)]
struct Ajout {
    numero: usize,
    etat: Option<Vec<u8>>,
    disque: BTreeMap<Id, (u64, Vec<u8>)>,
    fils: BTreeMap<(Ik, Option<u64>), Vec<u8>>,
    index: Index,
    connexion: Option<u64>,
    /// Note d'une identité supprimée, tant que le serveur et ses contacts ne le savent pas.
    note: Option<Vec<u8>>,
    trouve: Option<Resultat>,
    relevees: Vec<DemandeRecue>,
}

/// Ce que l'app range à côté des enregistrements, hors du contenu.
#[derive(Default)]
struct Index {
    /// Échéance de chaque ligne, et la pièce qu'elle nomme.
    lignes: BTreeMap<(Ik, u64), (u64, Option<Id>)>,
    copies: BTreeMap<Id, u64>,
}

impl Index {
    fn premiere(&self) -> Option<u64> {
        let l = self.lignes.values().map(|x| x.0);
        l.chain(self.copies.values().copied()).min()
    }
}

/// Qui parle : une identité d'un téléphone. Au numéro `i`, la première du téléphone `i`.
#[derive(Clone, Copy)]
struct Voix {
    tel: usize,
    id: Option<IdIdentite>,
    ik: Ik,
}

struct Tel {
    i: usize,
    ajouts: BTreeMap<IdIdentite, Ajout>,
    /// Numéro de la connexion au serveur, un par identité.
    numero: usize,
    numeros: usize,
    note: Option<Vec<u8>>,
    m: App,
    profil: (u64, Vec<u8>),
    prive: (u64, Vec<u8>),
    vus: [u64; 2],
    etat: Option<Vec<u8>>,
    jetons: Option<Vec<u8>>,
    disque: BTreeMap<Id, (u64, Vec<u8>)>,
    fils: BTreeMap<(Ik, Option<u64>), Vec<u8>>,
    index: Index,
    connexion: Option<u64>,
    reveil: Option<u64>,
    /// À traiter, chacun avec la `Date` de la réponse qu'il porte.
    file: VecDeque<(Option<u64>, Evenement)>,
    demande: u64,
    attendues: BTreeMap<u64, &'static str>,
    rendus: BTreeMap<u64, Rendu>,
    ouvert: bool,
    /// Machine arrêtée d'elle-même : l'app se relance.
    arretee: bool,
    /// Suspendue par le système : ni réveil, ni écran.
    figee: bool,
    /// Compteur du téléphone (ms depuis son démarrage) moins l'horloge du monde, modulo 2^64 :
    /// c'est la seule heure de téléphone que le moteur connaisse.
    origine: u64,
    demarrage: u64,
    hors_ligne: Option<Vec<u8>>,
    ancre: Option<Vec<u8>>,
    reseau: bool,
    /// Prochaines pannes, une fois chacune : réponse HTTP perdue, écriture d'appareil, coffre.
    http: u32,
    ecriture: u32,
    coffre: u32,
    /// Une réponse du coffre s'est perdue : un blocage peut attendre le premier plan pour finir.
    a_rejouer: bool,
    /// Prochaine réponse HTTP : rendue deux fois, ou gardée pour plus tard.
    double: bool,
    retard: bool,
    /// Réponse que le serveur invente à la prochaine requête, faite ou non.
    reponse: Option<(u16, Vec<u8>)>,
    tardives: Vec<(Option<u64>, Evenement)>,
    son: Option<Son>,
    manques: usize,
    micros: BTreeSet<u64>,
    pcs: BTreeMap<u64, Qui>,
    /// Bail du micro et de la caméra, et depuis quand sans personne en face.
    bail: Option<u64>,
    seul: Option<u64>,
    /// Lignes effacées pour soi seulement.
    caches: BTreeSet<Id>,
    /// « Se déconnecter » y a tout effacé.
    vide: bool,
    /// Identité supprimée hors ligne, ou presque.
    adieu_tard: bool,
    /// Lignes supprimées pour les deux : pas encore dit à l'autre, c'est perdu en se déconnectant.
    supprimees: BTreeSet<Id>,
    /// Trouvés par la recherche ou un QR, demandes relevées.
    trouve: Option<Resultat>,
    relevees: Vec<DemandeRecue>,
    /// Pièces gardées, jamais effacées ici : [`Index`] dit celles qui le seraient.
    pieces: fichiers::Pieces,
    /// Compte supprimé : la machine qui prend la place de `m`, et sa note.
    suppression: Option<Suppression>,
    derniers: Option<Vec<u8>>,
    parti: bool,
    /// App fautive : la même clé de puce pour toutes ses identités.
    une_puce: bool,
}

impl Ajout {
    fn echanger(&mut self, t: &mut Tel) {
        use std::mem::swap;
        swap(&mut self.numero, &mut t.numero);
        swap(&mut self.etat, &mut t.etat);
        swap(&mut self.disque, &mut t.disque);
        swap(&mut self.fils, &mut t.fils);
        swap(&mut self.index, &mut t.index);
        swap(&mut self.connexion, &mut t.connexion);
        swap(&mut self.note, &mut t.note);
        swap(&mut self.trouve, &mut t.trouve);
        swap(&mut self.relevees, &mut t.relevees);
    }
}

fn enregistrements(disque: &BTreeMap<Id, (u64, Vec<u8>)>) -> Vec<Enregistrement> {
    let un = |(boite, (version, o)): (&Id, &(u64, Vec<u8>))| Enregistrement {
        boite: *boite,
        version: *version,
        octets: Zeroizing::new(o.clone()),
    };
    disque.iter().map(un).collect()
}

fn fils_gardes(fils: &BTreeMap<(Ik, Option<u64>), Vec<u8>>) -> Vec<discussions::Enregistrement> {
    let un = |((ik, cle), o): (&(Ik, Option<u64>), &Vec<u8>)| discussions::Enregistrement {
        ik: *ik,
        cle: *cle,
        octets: Zeroizing::new(o.clone()),
    };
    fils.iter().map(un).collect()
}

impl Tel {
    fn au_nom<T>(&mut self, id: Option<IdIdentite>, f: impl FnOnce(&mut Self) -> T) -> T {
        let Some(id) = id else {
            return f(self);
        };
        let mut x = self.ajouts.remove(&id).unwrap_or_else(|| {
            self.numeros += 1;
            Ajout {
                numero: 100 * (self.i + 1) + self.numeros,
                ..Ajout::default()
            }
        });
        x.echanger(self);
        let r = f(self);
        x.echanger(self);
        self.ajouts.insert(id, x);
        r
    }

    /// Sa clé dans la puce, une par identité.
    fn graine(&self) -> u8 {
        let n = if self.une_puce {
            0
        } else {
            self.numero / 100 * 10 + self.numero % 100
        };
        10 + if n < 10 { self.i } else { 90 + n } as u8
    }

    /// Ses connexions au serveur : identité, numéro, connexion.
    fn connexions(&self) -> impl Iterator<Item = (Option<IdIdentite>, usize, u64)> {
        let l = self.ajouts.iter();
        let l = l.map(|(id, x)| (Some(*id), x.numero, x.connexion));
        std::iter::once((None, self.numero, self.connexion))
            .chain(l)
            .filter_map(|(id, n, c)| Some((id, n, c?)))
    }

    fn neuf(i: usize) -> Self {
        let profil = Profil {
            pseudo: PSEUDOS[i].to_owned(),
            photo: None,
            langue: coffres::Langue::Fr,
            theme: None,
            verrou: None,
            pass: None,
            cle_verifiee: None,
            identites: Vec::new(),
            telephone: None,
            vignette: None,
            inconnus: Default::default(),
        };
        let origine = i as u64 * 9 * JOUR_MS + 1;
        Self {
            i,
            ajouts: BTreeMap::new(),
            numero: i,
            numeros: 0,
            note: None,
            m: App::nouvelle(Ouverture {
                profil: Coffre::ouvrir(0, None),
                prive: Coffre::ouvrir(0, None),
                appareil: None,
                compte: format!("compte-{i}"),
                enregistrements: Vec::new(),
                discussions: Vec::new(),
                hote: HOTE.to_owned(),
                jetons: None,
                departs: Vec::new(),
                ecarts: Vec::new(),
                telephone: Telephone::default(),
                hors_ligne: None,
                ancre: None,
                demarrage: Some("0".to_owned()),
            }),
            profil: (1, profil.en_json().unwrap().to_vec()),
            prive: (1, Prive::default().en_json().unwrap().to_vec()),
            vus: [0; 2],
            etat: None,
            jetons: None,
            disque: BTreeMap::new(),
            fils: BTreeMap::new(),
            index: Index::default(),
            connexion: None,
            reveil: None,
            file: VecDeque::new(),
            demande: 0,
            attendues: BTreeMap::new(),
            rendus: BTreeMap::new(),
            ouvert: false,
            arretee: false,
            figee: false,
            origine,
            demarrage: 0,
            hors_ligne: None,
            ancre: None,
            reseau: true,
            http: 0,
            ecriture: 0,
            coffre: 0,
            a_rejouer: false,
            double: false,
            retard: false,
            reponse: None,
            tardives: Vec::new(),
            son: None,
            manques: 0,
            micros: BTreeSet::new(),
            pcs: BTreeMap::new(),
            bail: None,
            seul: None,
            caches: BTreeSet::new(),
            vide: false,
            adieu_tard: false,
            supprimees: BTreeSet::new(),
            trouve: None,
            relevees: Vec::new(),
            pieces: BTreeMap::new(),
            suppression: None,
            derniers: None,
            parti: false,
            une_puce: false,
        }
    }

    /// Ce que la machine de suppression demande ; ses écritures ont leur réponse aussitôt.
    fn supprimer(
        &mut self,
        srv: &mut Serveur,
        cx: &conversations::Cx,
        l: Vec<suppression::Action>,
    ) {
        use suppression::{Action as Q, Evenement as E};
        let mut l = VecDeque::from(l);
        while let Some(a) = l.pop_front() {
            match a {
                Q::Conversations { soi, action } => {
                    let e = self.au_nom(soi, |x| x.conversations(srv, action));
                    let e = e.map(|e| (None, de(soi, C::Conversations(e))));
                    self.file.extend(e);
                }
                Q::Note { ecriture, octets } => {
                    let ok = !Self::prend(&mut self.ecriture);
                    if ok {
                        self.parti = octets.is_none();
                        self.derniers = octets.map(|o| o.to_vec());
                        (self.etat, self.note, self.jetons) = (None, None, None);
                        self.disque.clear();
                        self.fils.clear();
                        self.index = Index::default();
                        self.ajouts.values_mut().for_each(|x| {
                            (x.etat, x.note) = (None, None);
                            x.disque.clear();
                            x.fils.clear();
                            x.index = Index::default();
                        });
                    }
                    let s = self.suppression.as_mut().unwrap();
                    l.extend(s.traiter(cx, E::NoteRangee { ecriture, ok }));
                }
                Q::Requete { requete, quoi } => {
                    let e = self.contacts(srv, contacts::Action::Requete { requete, quoi });
                    self.file.extend(e.map(|e| (None, de(None, e))));
                }
                Q::Reveiller { a } => self.reveil = Some(a.wrapping_sub(self.origine)),
            }
        }
    }

    /// App tuée puis relancée sur le même téléphone.
    fn relancer(&mut self) {
        self.ajouts.retain(|_, x| {
            (x.connexion, x.trouve) = (None, None);
            x.relevees.clear();
            x.note.is_some() || x.etat.is_some() || !x.disque.is_empty() || !x.fils.is_empty()
        });
        let notes = self.ajouts.iter();
        let notes = notes.filter_map(|(id, x)| Some((*id, Zeroizing::new(x.note.clone()?))));
        self.m = App::nouvelle(Ouverture {
            profil: Coffre::ouvrir(self.vus[0], None),
            prive: Coffre::ouvrir(self.vus[1], None),
            appareil: self.etat.clone().map(Zeroizing::new),
            compte: format!("compte-{}", self.i),
            enregistrements: enregistrements(&self.disque),
            discussions: fils_gardes(&self.fils),
            hote: HOTE.to_owned(),
            jetons: self.jetons.clone().map(Zeroizing::new),
            departs: notes.collect(),
            ecarts: Vec::new(),
            telephone: Telephone::default(),
            hors_ligne: self.hors_ligne.clone().map(Zeroizing::new),
            ancre: self.ancre.clone().map(Zeroizing::new),
            demarrage: Some(self.demarrage.to_string()),
        });
        (self.connexion, self.reveil, self.son) = (None, None, None);
        self.file.clear();
        self.tardives.clear();
        self.attendues.clear();
        self.rendus.clear();
        (self.ouvert, self.arretee) = (false, false);
        self.micros.clear();
        self.pcs.clear();
        (self.bail, self.seul) = (None, None);
        self.trouve = None;
        self.relevees.clear();
    }

    fn rendre(&mut self, demande: u64, r: Rendu) {
        assert!(
            self.attendues.remove(&demande).is_some(),
            "réponse en double ou inconnue"
        );
        match r {
            Rendu::Trouve(x) => self.trouve = x,
            Rendu::Relevees(l) => self.relevees = l,
            r => {
                self.rendus.insert(demande, r);
            }
        }
    }

    fn prend(panne: &mut u32) -> bool {
        let oui = *panne == 1;
        *panne = panne.saturating_sub(1);
        oui
    }

    fn lire(&self, c: &(u64, Vec<u8>)) -> Lu {
        if !self.reseau {
            return Lu::Echec(Echec::HorsLigne);
        }
        Lu::Coffre {
            version: c.0,
            json: Some(Zeroizing::new(c.1.clone())),
        }
    }

    fn sceller(&mut self, prive: bool, si: u64, version: u64, json: &[u8]) -> Ecrit {
        if !self.reseau {
            return Ecrit::Echec(Echec::HorsLigne);
        }
        let perdue = Self::prend(&mut self.coffre);
        let c = if prive {
            &mut self.prive
        } else {
            &mut self.profil
        };
        if si != c.0 {
            return Ecrit::Conflit(Some(c.0));
        }
        *c = (version, json.to_vec());
        // Écrit chez le serveur, réponse perdue.
        if perdue {
            self.a_rejouer = true;
            return Ecrit::Echec(Echec::HorsLigne);
        }
        Ecrit::Ok(version)
    }

    fn faire(&mut self, srv: &mut Serveur, a: Action) {
        use coffres::Action as K;
        let e = match a {
            Action::Ouverte { resultat, .. } => {
                self.ouvert = resultat.is_ok();
                return;
            }
            Action::Reveiller { a } => {
                return self.reveil = Some(a.wrapping_sub(self.origine));
            }
            Action::Profil(K::Lire { requete }) => {
                let resultat = self.lire(&self.profil);
                Evenement::Profil(shhdrop_messagerie::profil::Evenement::Lu { requete, resultat })
            }
            Action::Profil(K::Retenir { rangement, version }) => {
                self.vus[0] = version;
                let ok = true;
                Evenement::Profil(shhdrop_messagerie::profil::Evenement::Retenu { rangement, ok })
            }
            Action::HorsLigne { octets } => return self.hors_ligne = Some(octets.to_vec()),
            Action::Ancre { octets } => return self.ancrer(srv, &octets),
            Action::Profil(K::Sceller {
                requete,
                si_version,
                version,
                json,
            }) => {
                let resultat = self.sceller(false, si_version, version, &json);
                Evenement::Profil(shhdrop_messagerie::profil::Evenement::Ecrit {
                    requete,
                    resultat,
                })
            }
            Action::Profil(K::Fait { .. }) => return,
            Action::Contacts(a) => match self.contacts(srv, a) {
                Some(e) => {
                    let e = Evenement::Contacts(e);
                    if self.double {
                        let date = Some(srv.maintenant / 1000 * 1000);
                        self.file.extend(meme_reponse(&e).map(|e| (date, e)));
                        self.double &= meme_reponse(&e).is_none();
                    } else if self.retard && meme_reponse(&e).is_some() {
                        self.retard = false;
                        let date = Some(srv.maintenant / 1000 * 1000);
                        return self.tardives.push((date, e));
                    }
                    e
                }
                None => return,
            },
            Action::Appels(a) => return self.appels(a),
            Action::Discussions(a) => match self.discussions(srv, a) {
                Some(e) => Evenement::Discussions(e),
                None => return,
            },
            Action::Couper(c) => panic!("le téléphone fait plus que permis : {c:?}"),
            Action::Ecarts { octets } => {
                panic!("contrat rompu : {}", String::from_utf8_lossy(&octets))
            }
            Action::DiscussionsDe { id, action } => {
                match self.au_nom(Some(id), |x| x.discussions(srv, action)) {
                    Some(evenement) => Evenement::DiscussionsDe { id, evenement },
                    None => return,
                }
            }
        };
        let date = datee(&e).then_some(srv.maintenant / 1000 * 1000);
        self.file.push_back((date, e));
    }

    /// L'heure gardée n'est jamais en avance ; exacte, elle est juste.
    fn ancrer(&mut self, srv: &Serveur, octets: &[u8]) {
        let v: Value = serde_json::from_slice(octets).unwrap();
        let h = v["ecart"].as_u64().unwrap() + v["t"].as_u64().unwrap();
        let vraie = srv.maintenant;
        assert!(h <= vraie, "effacerait trop tôt : {h} / {vraie}");
        assert!(v["exacte"] == false || vraie - h < 2000);
        self.ancre = Some(octets.to_vec());
    }

    fn ranger_lignes(&mut self, ik: Ik, l: Vec<discussions::Rangement>) {
        for x in l {
            match x.octets {
                Some(o) => self.fils.insert((ik, x.cle), o.to_vec()),
                None => self.fils.remove(&(ik, x.cle)),
            };
            let Some(n) = x.cle else { continue };
            match x.fin {
                Some(fin) => self.index.lignes.insert((ik, n), (fin, x.piece)),
                None => self.index.lignes.remove(&(ik, n)),
            };
        }
    }

    /// Ce que fait la tâche de fond pour une identité, une transaction par tour ; `ecritures` :
    /// combien avant d'être coupée.
    fn faire_menage(&mut self, h: &hors_ligne::Heure, compte: &str, ecritures: &mut usize) {
        let echu = |fin: u64| fin <= h.maintenant();
        loop {
            let mut dues = self.index.lignes.iter().filter(|(_, x)| echu(x.0));
            let Some(((ik, _), _)) = dues.clone().next() else {
                break;
            };
            if *ecritures == 0 {
                return;
            }
            *ecritures -= 1;
            let ik = *ik;
            let l = dues.by_ref().filter(|((k, _), _)| *k == ik);
            let l = l
                .take(hors_ligne::LOT)
                .map(|((_, n), _)| (*n, Zeroizing::new(self.fils[&(ik, Some(*n))].clone())));
            let l: Vec<_> = l.collect();
            let tete = self.fils.get(&(ik, None)).map(Vec::as_slice);
            self.ranger_lignes(ik, hors_ligne::fil(h, compte, tete, &l));
        }
        let dues = self.index.copies.iter().filter(|x| echu(*x.1));
        for boite in dues.map(|x| *x.0).collect::<Vec<_>>() {
            if *ecritures == 0 {
                return;
            }
            *ecritures -= 1;
            let octets = &mut self.disque.get_mut(&boite).unwrap().1;
            let (neufs, fin) = hors_ligne::copies(h, compte, octets).expect("échue");
            *octets = neufs.to_vec();
            self.index.copies.remove(&boite);
            self.index.copies.extend(fin.map(|f| (boite, f)));
        }
    }

    fn contacts(&mut self, srv: &mut Serveur, a: contacts::Action) -> Option<C> {
        use coffres::Action as K;
        use contacts::Action as Q;
        Some(match a {
            Q::Requete { requete, quoi } => {
                let mut reponse = None;
                if self.reseau {
                    reponse = srv.repondre(PSEUDOS[self.i], &quoi);
                    if Self::prend(&mut self.http) {
                        reponse = None;
                    }
                    if let Some((statut, corps)) = self.reponse.take() {
                        reponse = Some(contacts::Recue { statut, corps });
                    }
                }
                C::Reponse { requete, reponse }
            }
            Q::Coffre(K::Lire { requete }) => {
                let resultat = self.lire(&self.prive);
                C::CoffreLu { requete, resultat }
            }
            Q::Coffre(K::Sceller {
                requete,
                si_version,
                version,
                json,
            }) => {
                let resultat = self.sceller(true, si_version, version, &json);
                C::CoffreEcrit { requete, resultat }
            }
            Q::Coffre(K::Retenir { rangement, version }) => {
                let ok = !Self::prend(&mut self.ecriture);
                if ok {
                    self.vus[1] = version;
                }
                C::CoffreRetenu { rangement, ok }
            }
            Q::Appareil { ecriture, octets } => {
                let ok = !Self::prend(&mut self.ecriture);
                if ok {
                    self.etat = Some(octets.to_vec());
                }
                C::AppareilRange { ecriture, ok }
            }
            Q::Jetons { ecriture, octets } => {
                let ok = !Self::prend(&mut self.ecriture);
                if ok {
                    self.jetons = Some(octets.to_vec());
                }
                C::JetonsRanges { ecriture, ok }
            }
            Q::Reponse { demande, .. }
            | Q::Demandee { demande, .. }
            | Q::Tranchee { demande, .. }
            | Q::CoffreRelu { demande, .. }
            | Q::CoffreModifie { demande, .. } => {
                self.rendre(demande, Rendu::Fin);
                return None;
            }
            Q::Photos { .. } => unreachable!("aucun signalement"),
            Q::Trouve { demande, resultat } => {
                self.rendre(demande, Rendu::Trouve(resultat.ok().flatten()));
                return None;
            }
            Q::Relevees { demande, resultat } => {
                self.rendre(demande, Rendu::Relevees(resultat.unwrap_or_default()));
                return None;
            }
            Q::Qr { demande, resultat } | Q::Lien { demande, resultat } => {
                let qr = resultat.ok().map(|x| x.to_string());
                self.rendre(demande, Rendu::Qr(qr));
                return None;
            }
            Q::Conversations(a) => C::Conversations(self.conversations(srv, a)?),
            Q::De { id, action } => {
                let e = self.au_nom(Some(id), |x| x.contacts(srv, *action))?;
                let evenement = Box::new(e);
                C::De { id, evenement }
            }
            Q::Depart { ecriture, octets } => {
                let ok = !Self::prend(&mut self.ecriture);
                if ok {
                    self.etat = None;
                    self.disque.clear();
                    self.fils.clear();
                    self.index = Index::default();
                    self.note = octets.map(|o| o.to_vec());
                }
                C::DepartRange { ecriture, ok }
            }
            Q::Identite { demande, .. } => {
                self.rendre(demande, Rendu::Fin);
                return None;
            }
            _ => panic!("action inattendue"),
        })
    }

    fn conversations(&mut self, srv: &mut Serveur, a: conversations::Action) -> Option<V> {
        use conversations::Action as Q;
        Some(match a {
            Q::Connecter { connexion } => {
                srv.lacher(self.numero);
                if self.reseau {
                    self.connexion = Some(connexion);
                    srv.connecter(self.numero);
                    V::Ouverte { connexion }
                } else {
                    let code = 1006;
                    V::Fermee { connexion, code }
                }
            }
            Q::Fermer { connexion } => {
                if self.connexion == Some(connexion) {
                    self.connexion = None;
                    srv.lacher(self.numero);
                }
                return None;
            }
            Q::Envoyer { connexion, octets } => {
                if self.reseau && self.connexion == Some(connexion) {
                    srv.recu(self.numero, &octets);
                }
                return None;
            }
            Q::Ranger {
                ecriture,
                boite,
                octets,
                version,
                fin,
            } => {
                assert_eq!(self.disque.get(&boite).map_or(0, |d| d.0), version);
                let issue = if Self::prend(&mut self.ecriture) {
                    Issue::Echec
                } else {
                    self.disque.insert(boite, (version + 1, octets.to_vec()));
                    self.index.copies.remove(&boite);
                    self.index.copies.extend(fin.map(|f| (boite, f)));
                    Issue::Ok
                };
                V::Range { ecriture, issue }
            }
            Q::Effacer { ecriture, boite } => {
                let issue = if Self::prend(&mut self.ecriture) {
                    Issue::Echec
                } else {
                    self.disque.remove(&boite);
                    self.index.copies.remove(&boite);
                    Issue::Ok
                };
                V::Range { ecriture, issue }
            }
            Q::Reponse { demande, .. } => {
                self.rendre(demande, Rendu::Fin);
                return None;
            }
            Q::Statut(s) => {
                // Fermée : identité partie ou mise hors ligne.
                use conversations::Statut::{Fermee, Ouverte};
                self.arretee |= !matches!(s, Ouverte | Fermee);
                return None;
            }
            Q::Terminee { .. } | Q::Signaler(_) | Q::Groupe { .. } => return None,
            _ => panic!("action de la machine rendue à l'app"),
        })
    }

    fn discussions(&mut self, srv: &mut Serveur, a: discussions::Action) -> Option<D> {
        use discussions::Action as Q;
        Some(match a {
            Q::Ranger {
                ecriture,
                ik,
                lignes,
            } => {
                let ok = !Self::prend(&mut self.ecriture);
                if ok {
                    self.ranger_lignes(ik, lignes);
                }
                D::Range { ecriture, ok }
            }
            Q::Effacer { ecriture, ik } => {
                let ok = !Self::prend(&mut self.ecriture);
                if ok {
                    self.fils.retain(|(k, _), _| *k != ik);
                    self.index.lignes.retain(|(k, _), _| *k != ik);
                }
                D::Range { ecriture, ok }
            }
            Q::Reponse { demande, resultat } => {
                self.rendre(demande, Rendu::Dit(resultat));
                return None;
            }
            Q::Contenu { demande, .. } => {
                self.rendre(demande, Rendu::Fin);
                return None;
            }
            Q::Signer {
                demande, enonce, ..
            } => {
                let g = self.graine();
                let preuve = Some((puce(g), signer(g, &enonce)));
                D::Signe { demande, preuve }
            }
            Q::GestePerdu { .. } => return None,
            Q::Fichier {
                demande,
                ik,
                piece,
                quoi,
            } => {
                let passe = self.reseau && !Self::prend(&mut self.http);
                let srv = passe.then_some(&mut srv.fichiers);
                let reponse = fichiers::app(&mut self.pieces, srv, (ik, piece), quoi);
                D::Fichier { demande, reponse }
            }
            _ => panic!("action de la machine rendue à l'app"),
        })
    }

    /// Faux micro et faux WebRTC : la connexion s'établit dès les descriptions posées.
    fn appels(&mut self, a: appels::Action) {
        use appels::Action as Q;
        let mut dire = |e| self.file.push_back((None, Evenement::Appels(e)));
        match a {
            Q::Appele { demande, .. } => self.rendre(demande, Rendu::Fin),
            Q::Media { essai, video, .. } => {
                assert!(self.bail.is_some() && self.micros.insert(essai));
                let camera = Some(video);
                dire(P::Media { essai, camera })
            }
            Q::Lacher { essai } => assert!(self.micros.remove(&essai), "micro déjà lâché"),
            Q::Paire { qui, paire, quoi } => match quoi {
                Paire::Ouvrir { essai, offre, .. } => {
                    assert!(self.micros.contains(&essai));
                    self.pcs.insert(paire, qui);
                    if offre {
                        dire(decrit(qui, paire, Description::Offre));
                    }
                }
                Paire::Fermer => assert!(self.pcs.remove(&paire).is_some()),
                Paire::Distante { sorte, .. } => {
                    assert!(self.pcs.contains_key(&paire));
                    if sorte == Description::Offre {
                        dire(decrit(qui, paire, Description::Reponse));
                    }
                    let etat = EtatLien::Lie;
                    dire(P::Lien { qui, paire, etat })
                }
                Paire::Candidat(_) => assert!(self.pcs.contains_key(&paire)),
            },
            Q::Son(s) => self.son = s.filter(|s| matches!(s, Son::Retour | Son::Sonnerie)),
            Q::Permis { jusqu_a } => self.bail = jusqu_a,
            Q::Manque { .. } => self.manques += 1,
            Q::Change { .. } => {}
            _ => panic!("action de la machine rendue à l'app"),
        }
    }
}

/// Événement d'une identité, ou de la première.
fn de(id: Option<IdIdentite>, e: C) -> Evenement {
    Evenement::Contacts(match id {
        None => e,
        Some(id) => {
            let evenement = Box::new(e);
            C::De { id, evenement }
        }
    })
}

/// Copie de `e`, s'il est une réponse HTTP.
fn meme_reponse(e: &Evenement) -> Option<Evenement> {
    let copie = |e: &C| match e {
        C::Reponse { requete, reponse } => Some(C::Reponse {
            requete: *requete,
            reponse: reponse.as_ref().map(|r| contacts::Recue {
                statut: r.statut,
                corps: r.corps.clone(),
            }),
        }),
        _ => None,
    };
    match e {
        Evenement::Contacts(C::De { id, evenement }) => Some(de(Some(*id), copie(evenement)?)),
        Evenement::Contacts(e) => Some(de(None, copie(e)?)),
        _ => None,
    }
}

fn dite_par(id: Option<IdIdentite>, evenement: D) -> Evenement {
    match id {
        None => Evenement::Discussions(evenement),
        Some(id) => Evenement::DiscussionsDe { id, evenement },
    }
}

fn decrit(qui: Qui, paire: u64, sorte: Description) -> P {
    P::Decrit {
        qui,
        paire,
        sorte,
        sdp: SDP.to_owned(),
    }
}

fn signer(graine: u8, enonce: &[u8]) -> Vec<u8> {
    let c = p256::ecdsa::SigningKey::from_slice(&[graine; 32]).unwrap();
    let s: p256::ecdsa::Signature = c.sign(enonce);
    s.to_der().as_bytes().to_vec()
}

fn puce(graine: u8) -> preuve::ClePub {
    let c = p256::ecdsa::SigningKey::from_slice(&[graine; 32]).unwrap();
    let p = c.verifying_key().to_sec1_point(false);
    p.as_bytes().try_into().unwrap()
}

trait Lacher {
    fn lacher(&mut self, i: usize);
    fn recu(&mut self, i: usize, m: &[u8]);
}

impl Lacher for Serveur {
    /// Connexion de `i` finie : plus rien ne lui est envoyé.
    fn lacher(&mut self, i: usize) {
        self.annonces.remove(&i);
        self.abonnes.retain(|a| a.0 != i);
        self.courrier.retain(|c| c.0 != i);
    }

    /// Comme le vrai serveur, « déposer en retirant » (0x0D) : l'ancien dépôt est vidé (en-tête et
    /// taille gardés), puis dépôt ordinaire.
    fn recu(&mut self, i: usize, m: &[u8]) {
        if m[0] != 0x0D {
            return self.boite_recu(i, m);
        }
        let boite = shhdrop_salon::boite_de(m[17..49].try_into().unwrap());
        if let Some(x) = self.boites.get_mut(&boite)
            && let Some(dernier) = x.depots.get(&m[49..65]).copied()
        {
            let avant = x.depots.values().filter(|r| **r < dernier).max();
            let premier = avant.map_or(1, |r| r + 1);
            for (_, t) in x.trames.range_mut(premier..=dernier) {
                t[5..].fill(0);
            }
        }
        self.boite_recu(i, &[&[0x02], &m[1..49], &m[65..]].concat());
    }
}

/// Hasard à graine (xorshift).
struct Hasard(u64);

impl Hasard {
    fn n(&mut self, max: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as usize % max
    }
}

struct Monde {
    srv: Serveur,
    tels: Vec<Tel>,
    voix: Vec<Voix>,
    t: u64,
    h: Hasard,
    journal: Vec<String>,
}

impl Monde {
    fn nouveau(n: usize, graine: u64) -> Self {
        let mut m = Self {
            srv: Serveur::nouveau(),
            tels: (0..n).map(Tel::neuf).collect(),
            voix: Vec::new(),
            t: 1000,
            h: Hasard(graine.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1),
            journal: Vec::new(),
        };
        for i in 0..n {
            m.ouvrir(i);
            let c = m.tels[i].m.contacts().unwrap().conversations().unwrap();
            let ik = *c.identite().certificat().ik();
            let (tel, id) = (i, None);
            m.voix.push(Voix { tel, id, ik });
        }
        m
    }

    /// Tous contacts les uns des autres.
    fn contacts_faits(n: usize, graine: u64) -> Self {
        let mut m = Self::nouveau(n, graine);
        for i in 0..n {
            for j in i + 1..n {
                m.lier(i, j);
            }
        }
        m
    }

    /// Deux téléphones, deux identités chacun, tous contacts d'un téléphone à l'autre.
    fn deux_identites(graine: u64) -> Self {
        let mut m = Self::nouveau(2, graine);
        for i in [A, B] {
            m.creer_identite(i);
            m.calmer();
            m.rattacher();
        }
        assert_eq!(m.voix.len(), 4);
        for (i, j) in m.paires().into_iter().filter(|(i, j)| i < j) {
            m.lier(i, j);
        }
        m
    }

    fn lier(&mut self, i: usize, j: usize) {
        self.chercher(i, j);
        self.calmer();
        self.demander(i, false);
        self.calmer();
        self.relever(j);
        self.calmer();
        let n = self.au_nom(j, |x| x.relevees[0].n);
        self.contact(j, "accepter", |demande| C::Accepter { demande, n });
        self.calmer();
        assert!(self.lies(i, j) && self.lies(j, i));
    }

    fn tel(&self, v: usize) -> usize {
        self.voix[v].tel
    }

    fn au_nom<T>(&mut self, v: usize, f: impl FnOnce(&mut Tel) -> T) -> T {
        let Voix { tel, id, .. } = self.voix[v];
        self.tels[tel].au_nom(id, f)
    }

    /// `w` vu par `v`.
    fn qui(&self, v: usize, w: usize) -> Qui {
        let identite = self.voix[v].id;
        let ik = self.ik(w);
        Qui { identite, ik }
    }

    /// `v` et `w`, sur deux téléphones différents.
    fn paires(&self) -> Vec<(usize, usize)> {
        let l = 0..self.voix.len();
        let l = l.flat_map(|v| (0..self.voix.len()).map(move |w| (v, w)));
        l.filter(|(v, w)| self.tel(*v) != self.tel(*w)).collect()
    }

    fn conversations(&self, v: usize) -> Option<&conversations::Conversations> {
        let Voix { tel, id, .. } = self.voix[v];
        let c = self.tels[tel].m.contacts()?;
        match id {
            None => c.conversations(),
            Some(id) => c.conversations_de(id),
        }
    }

    fn discussions(&self, v: usize) -> Option<&discussions::Discussions> {
        let Voix { tel, id, .. } = self.voix[v];
        let m = &self.tels[tel].m;
        id.map_or(m.discussions(), |id| m.discussions_de(id))
    }

    /// Heure monotone du téléphone.
    fn monotone(&self, i: usize) -> u64 {
        self.t.wrapping_add(self.tels[i].origine)
    }

    /// Heure du serveur que son app connaît.
    fn heure(&self, i: usize) -> u64 {
        self.tels[i].m.heure(self.monotone(i)).expect("heure")
    }

    fn ev(&mut self, i: usize, e: Evenement) {
        self.ev_datee(i, (None, e));
    }

    fn ev_datee(&mut self, i: usize, e: (Option<u64>, Evenement)) {
        self.traiter(i, e);
        self.constater(i);
    }

    fn traiter(&mut self, i: usize, (date_ms, e): (Option<u64>, Evenement)) {
        if self.tels[i].suppression.is_some() {
            return self.a_la_suppression(i, e);
        }
        let m = Moment {
            t: self.monotone(i),
            date_ms,
            alea: 0,
        };
        for a in self.tels[i].m.traiter(&m, e) {
            self.tels[i].faire(&mut self.srv, a);
        }
    }

    /// À chaque pas, comme l'app : l'heure est celle du serveur, à la seconde de `Date` près ; ce que
    /// le téléphone fait est dit à la machine, qui n'a rien à y redire ([`Tel::faire`]) ; les
    /// contrats tiennent ; le bail court tant que l'appel vit, jamais plus longtemps sans
    /// personne que l'entrée, la présence perdue et la minute seul réunies.
    fn constater(&mut self, i: usize) {
        if self.tels[i].suppression.is_some() {
            return;
        }
        let t = self.monotone(i);
        if let Some(h) = self.tels[i].m.heure(t) {
            let vraie = self.srv.maintenant;
            assert!(h <= vraie && vraie - h < 2000, "heure {h} / {vraie}");
        }
        let x = &mut self.tels[i];
        let ouvre =
            |e: &&(Option<u64>, Evenement)| matches!(e.1, Evenement::Appels(P::Media { .. }));
        // Micro demandé, pas encore ouvert : la réponse est en route.
        let ouverts = x.micros.len() - x.file.iter().filter(ouvre).count().min(x.micros.len());
        let fait = Constat {
            micro: if ouverts > 0 || !x.pcs.is_empty() {
                Micro::Ouvert
            } else {
                Micro::Ferme
            },
            camera: false,
            son: x.son,
        };
        let m = Moment {
            t,
            date_ms: None,
            alea: 0,
        };
        for a in x.m.traiter(&m, Evenement::Constat(fait)) {
            x.faire(&mut self.srv, a);
        }
        let mut rompus = x.m.contrats(t);
        rompus.retain(|c| *c != Contrat::Bloquer || !x.a_rejouer);
        assert_eq!(rompus, []);
        let permis = x.m.permis().micro != Micro::Ferme;
        assert!(x.bail.is_some() == permis && x.bail.is_none_or(|a| a > t));
        let vues: Vec<appels::Vue> = (self.paires().into_iter())
            .filter(|(v, _)| self.tel(*v) == i)
            .filter_map(|(v, w)| self.vue(v, w))
            .collect();
        let x = &mut self.tels[i];
        let v = vues
            .iter()
            .find(|v| matches!(v.etat, Etat::Dans | Etat::Entree));
        if permis && v.is_some_and(|v| v.autre.is_none()) {
            let depuis = *x.seul.get_or_insert(t);
            let max = appels::ENTREE_MS + appels::SEUL_MS + 5000;
            assert!(t - depuis <= max, "micro permis seul {} ms", t - depuis);
        } else {
            x.seul = None;
        }
    }

    /// Une réponse d'app ou une trame du serveur, au hasard ; faux : plus rien ne bouge.
    fn pas(&mut self) -> bool {
        // Première trame du serveur pour ce téléphone : rang, connexion, identité.
        let trame = |i: usize| {
            let x = &self.tels[i];
            let l = self.srv.courrier.iter().enumerate().filter(|_| x.reseau);
            l.into_iter().find_map(|(k, c)| {
                let (id, _, connexion) = x.connexions().find(|x| x.1 == c.0)?;
                Some((k, connexion, id))
            })
        };
        let pret = |i: &usize| !self.tels[*i].file.is_empty() || trame(*i).is_some();
        let l: Vec<usize> = (0..self.tels.len()).filter(pret).collect();
        if l.is_empty() {
            return false;
        }
        let i = l[self.h.n(l.len())];
        let e = match trame(i) {
            Some((k, connexion, id)) if self.tels[i].file.is_empty() || self.h.n(2) == 0 => {
                let octets = self.srv.courrier.remove(k).1;
                (
                    None,
                    de(id, C::Conversations(V::Recu { connexion, octets })),
                )
            }
            _ => match self.tels[i].file.pop_front() {
                Some(e) => e,
                None => return true,
            },
        };
        self.ev_datee(i, e);
        true
    }

    fn calmer(&mut self) {
        for _ in 0..200_000 {
            if !self.pas() {
                return;
            }
        }
        panic!("échanges sans fin");
    }

    fn avancer(&mut self, ms: u64) {
        let fin = self.t + ms;
        for _ in 0..50_000 {
            let echu = |x: &Tel| x.reveil.filter(|a| *a <= fin);
            let l = self.tels.iter().filter_map(|x| Some((echu(x)?, x.i)));
            let Some((a, i)) = l.min() else {
                self.srv.maintenant += fin - self.t;
                self.t = fin;
                return self.effaces_a_l_heure();
            };
            self.srv.maintenant += a.saturating_sub(self.t);
            self.t = self.t.max(a);
            self.tels[i].reveil = None;
            self.ev(i, Evenement::Heure);
            self.calmer();
        }
        panic!("réveils sans fin");
    }

    /// Rien n'est encore affiché après son heure, à celle du serveur : une seconde pour `Date`, une
    /// pour les échanges.
    fn effaces_a_l_heure(&self) {
        let affichees = self.paires().into_iter();
        for (v, w) in affichees.filter(|(v, _)| !self.tels[self.tel(*v)].figee) {
            let trop = |l: &&Ligne| l.echeance().saturating_add(2000) <= self.srv.maintenant;
            let l = self.fil(v, w).into_iter().find(trop).map(dite);
            assert_eq!(l, None, "{v}→{w} : encore là après son heure");
        }
    }

    fn numero(&mut self, i: usize, quoi: &'static str) -> u64 {
        let x = &mut self.tels[i];
        x.demande += 1;
        x.attendues.insert(x.demande, quoi);
        x.demande
    }

    fn ouvrir(&mut self, i: usize) {
        self.tels[i].demande += 1;
        let demande = self.tels[i].demande;
        self.ev(i, Evenement::Ouvrir { demande });
        self.calmer();
    }

    fn tuer(&mut self, i: usize) {
        for (_, numero, _) in self.tels[i].connexions() {
            self.srv.lacher(numero);
        }
        if self.h.n(2) == 0 {
            self.redemarrer(i);
        }
        if self.h.n(2) == 0 {
            self.menage(i);
        }
        self.tels[i].relancer();
        self.ouvrir(i);
        self.ouvrir_identites(i);
        // WebRTC le dit à ceux qui étaient en appel avec elle.
        for (v, w) in self.paires() {
            if self.tel(w) == i {
                self.lien_coupe(v, w);
            }
        }
    }

    /// Le compteur repart de zéro ; l'app ne tourne plus.
    fn redemarrer(&mut self, i: usize) {
        let x = &mut self.tels[i];
        x.origine = 0u64.wrapping_sub(self.t);
        x.demarrage += 1;
        x.reveil = None;
    }

    /// Ménage d'un autre processus, l'app ouverte, figée ou fermée, arrêté après `ecritures`
    /// écritures. Rend le compteur du suivant.
    fn menage_coupe(&mut self, i: usize, mut ecritures: usize) -> Option<u64> {
        let (t, compte) = (self.monotone(i), format!("compte-{i}"));
        let x = &mut self.tels[i];
        let demarrage = Some(x.demarrage.to_string());
        let (h, ancre) = hors_ligne::reprendre(x.ancre.as_ref()?, &compte, t, &demarrage)?;
        if let Some(o) = ancre {
            if ecritures == 0 {
                return None;
            }
            ecritures -= 1;
            x.ancrer(&self.srv, &o);
        }
        let ids: Vec<IdIdentite> = x.ajouts.keys().copied().collect();
        let mut fins = Vec::new();
        for id in std::iter::once(None).chain(ids.into_iter().map(Some)) {
            fins.push(x.au_nom(id, |x| {
                x.faire_menage(&h, &compte, &mut ecritures);
                x.index.premiere()
            }));
        }
        h.revenir_a(fins.into_iter().flatten().min())
    }

    fn menage(&mut self, i: usize) -> Option<u64> {
        self.menage_coupe(i, usize::MAX)
    }

    /// Fils des identités ajoutées lus sans réseau.
    fn identites_gardees(&mut self, i: usize) {
        let l: Vec<IdIdentite> = self.tels[i].ajouts.keys().copied().collect();
        for id in l {
            let demande = self.numero(i, "lire une identité");
            let e = self.tels[i].au_nom(Some(id), |x| Evenement::OuvrirIdentite {
                demande,
                id,
                appareil: x.etat.clone().map(Zeroizing::new),
                enregistrements: enregistrements(&x.disque),
                discussions: fils_gardes(&x.fils),
            });
            self.traiter(i, (None, e));
            // Son réveil sort avec elle, sans attendre un autre événement.
            let l = self.paires().into_iter().filter(|(v, _)| self.tel(*v) == i);
            let fin = l.flat_map(|(v, w)| self.fil(v, w)).map(|l| l.fin()).min();
            if let Some(fin) = fin {
                let dans = fin.saturating_sub(self.srv.maintenant) + 2000;
                let reveil = self.tels[i].reveil;
                assert!(reveil.is_some_and(|a| a <= self.t + dans));
            }
            self.constater(i);
            self.calmer();
        }
    }

    /// Relancée sur ce que le téléphone garde.
    fn rouvrir(&mut self, i: usize) {
        self.tels[i].relancer();
        self.ouvrir(i);
        self.identites_gardees(i);
    }

    /// Relancée avec le réseau.
    fn revenir(&mut self, i: usize) {
        self.tels[i].relancer();
        self.rebrancher(i);
        self.calmer();
        self.ouvrir_identites(i);
        self.calmer();
        assert!(self.tels[i].ouvert);
    }

    /// Le réseau est coupé et l'app tuée.
    fn fermer_app(&mut self, i: usize) {
        self.eteindre(i);
        self.tels[i].relancer();
    }

    /// Le temps passe, app fermée ou figée : ses ménages sont faits quand ils sont dus.
    fn dormir(&mut self, i: usize, ms: u64) {
        let fin = self.t + ms;
        loop {
            let a = self.menage(i).map(|a| a.wrapping_sub(self.tels[i].origine));
            let Some(a) = a.filter(|a| *a <= fin) else {
                return self.avancer(fin - self.t);
            };
            assert!(a > self.t, "ménage sans fin");
            self.avancer(a - self.t);
        }
    }

    /// Lignes gardées sur le disque de `i`, toutes identités comprises.
    fn lignes(&self, i: usize) -> usize {
        let x = &self.tels[i];
        let fils = x.ajouts.values().map(|a| &a.fils).chain([&x.fils]);
        fils.flat_map(|f| f.keys())
            .filter(|k| k.1.is_some())
            .count()
    }

    /// Copies en clair de messages gardées pour un renvoi sur le disque de `i`, de même.
    fn clairs(&self, i: usize) -> usize {
        let x = &self.tels[i];
        let disques = x.ajouts.values().map(|a| &a.disque).chain([&x.disque]);
        let mut n = 0;
        for (_, o) in disques.flat_map(|d| d.values()) {
            let v: Value = serde_json::from_slice(o).unwrap();
            for l in ["envois", "recents", "retenus"] {
                let l = v[l].as_array().into_iter().flatten();
                let l = l.filter_map(|e| decoder(&unb64u(e["clair"].as_str()?).ok()?).ok());
                n += l
                    .filter(|e| matches!(e.message, Message::Texte { .. }))
                    .count();
            }
        }
        n
    }

    /// L'app meurt et n'est pas relancée.
    fn eteindre(&mut self, i: usize) {
        for (_, numero, _) in self.tels[i].connexions() {
            self.srv.lacher(numero);
        }
        (self.tels[i].reseau, self.tels[i].reveil) = (false, None);
        self.tels[i].file.clear();
    }

    /// Lien direct de `i` avec `j` coupé.
    fn lien_coupe(&mut self, i: usize, j: usize) {
        let qui = self.qui(i, j);
        let l = self.tels[self.tel(i)].pcs.iter();
        let l: Vec<u64> = l.filter(|p| *p.1 == qui).map(|p| *p.0).collect();
        for paire in l {
            let etat = EtatLien::Coupe;
            self.appel(i, P::Lien { qui, paire, etat });
        }
    }

    /// Identités du coffre, avec ce que le téléphone garde d'elles.
    fn ouvrir_identites(&mut self, i: usize) {
        let p = self.tels[i].m.contacts().and_then(|c| c.prive());
        let l = p.map_or(Vec::new(), |p| p.identites.iter().map(|x| x.id).collect());
        for id in l {
            let demande = self.numero(i, "ouvrir une identité");
            let e = self.tels[i].au_nom(Some(id), |x| Evenement::OuvrirIdentite {
                demande,
                id,
                appareil: x.etat.clone().map(Zeroizing::new),
                enregistrements: enregistrements(&x.disque),
                discussions: fils_gardes(&x.fils),
            });
            self.ev(i, e);
            self.calmer();
        }
    }

    fn couper(&mut self, i: usize) {
        // Une identité à peine supprimée n'a peut-être pas encore dit adieu.
        let partie = (0..self.voix.len()).any(|v| self.tel(v) == i && !self.la(v));
        self.tels[i].adieu_tard |= partie;
        self.tels[i].reseau = false;
        // Le serveur voit la connexion finir ; l'app aussi.
        let l: Vec<_> = self.tels[i].connexions().collect();
        for (id, numero, connexion) in l {
            self.srv.lacher(numero);
            self.tels[i].au_nom(id, |x| x.connexion = None);
            let code = 1006;
            let e = C::Conversations(V::Fermee { connexion, code });
            self.tels[i].file.push_back((None, de(id, e)));
        }
    }

    fn rebrancher(&mut self, i: usize) {
        self.tels[i].reseau = true;
        if !self.tels[i].ouvert {
            return self.ouvrir(i);
        }
        self.ev(i, Evenement::ReseauRevenu);
    }

    /// « Se déconnecter », puis la même personne revient sur le même téléphone, vidé.
    fn deconnecter(&mut self, i: usize) {
        self.ev(i, Evenement::Fermer);
        // Micro déjà demandé : rendu après la fermeture, il est lâché aussitôt.
        while let Some(e) = self.tels[i].file.pop_front() {
            self.ev_datee(i, e);
        }
        let x = &mut self.tels[i];
        assert!(x.micros.is_empty() && x.pcs.is_empty() && x.connexions().count() == 0);
        (x.etat, x.jetons, x.hors_ligne, x.vus) = (None, None, None, [0; 2]);
        (x.ancre, x.index) = (None, Index::default());
        x.disque.clear();
        x.fils.clear();
        x.ajouts.clear();
        self.tuer(i);
    }

    // ------------------------------------------------------------ gestes

    /// Pièce gardée par `i`, à envoyer à `j` ; son contenu est son identifiant.
    fn fichier(
        &mut self,
        i: usize,
        j: usize,
        nom: &str,
        mime: &str,
        sorte: SortePiece,
        duree_ms: Option<u32>,
    ) -> Neuf {
        let (piece, tel, ik) = (nouvel_id().unwrap(), self.tel(i), self.ik(j));
        self.tels[tel].pieces.insert((ik, piece), piece.to_vec());
        Neuf::Fichier {
            piece,
            nom: Zeroizing::new(nom.to_owned()),
            mime: mime.into(),
            taille: 16,
            sorte,
            duree_ms,
        }
    }

    fn dire(&mut self, i: usize, quoi: &'static str, e: impl FnOnce(u64) -> D) -> u64 {
        let Voix { tel, id, .. } = self.voix[i];
        // Machine ou identité pas ouverte, sans fils gardés : l'écran n'existe pas.
        if self.discussions(i).is_none() {
            return 0;
        }
        let demande = self.numero(tel, quoi);
        self.ev(tel, dite_par(id, e(demande)));
        demande
    }

    fn contact(&mut self, i: usize, quoi: &'static str, e: impl FnOnce(u64) -> C) -> u64 {
        let Voix { tel, id, .. } = self.voix[i];
        if !self.tels[tel].ouvert || id.is_some() && self.conversations(i).is_none() {
            return 0;
        }
        let demande = self.numero(tel, quoi);
        self.ev(tel, de(id, e(demande)));
        demande
    }

    fn appel(&mut self, i: usize, e: P) {
        self.ev(self.tel(i), Evenement::Appels(e));
    }

    fn ik(&self, i: usize) -> Ik {
        self.voix[i].ik
    }

    /// `j` est un contact de `i`, avec une conversation qui marche.
    fn lies(&self, i: usize, j: usize) -> bool {
        let c = self.conversations(i);
        c.is_some_and(|c| c.en_conversation(&self.ik(j)))
    }

    fn fil(&self, i: usize, j: usize) -> Vec<&Ligne> {
        let d = self.discussions(i);
        d.map_or(Vec::new(), |d| d.fil(&self.ik(j)).collect())
    }

    fn texte(&mut self, i: usize, j: usize, x: &str, minuteur: u8) -> u64 {
        let ik = self.ik(j);
        let x = Zeroizing::new(x.to_owned());
        self.dire(i, "texte", |demande| D::Envoyer {
            demande,
            ik,
            quoi: Neuf::Texte { x, cite: None },
            minuteur,
        })
    }

    /// Identifiant du message rendu par `demande`.
    fn id(&self, i: usize, demande: u64) -> Id {
        match &self.tels[i].rendus[&demande] {
            Rendu::Dit(Ok(Some(id))) => *id,
            _ => panic!("message refusé"),
        }
    }

    fn agir(&mut self, i: usize, j: usize, id: Id, acte: Acte) {
        let ik = self.ik(j);
        self.dire(i, "agir", |demande| D::Agir {
            demande,
            ik,
            id,
            acte,
        });
    }

    fn voir(&mut self, i: usize, j: usize) {
        let ids = self.fil(i, j).into_iter().filter(|l| !l.moi);
        let e = D::Vus {
            ids: ids.map(|l| l.id).collect(),
            ik: self.ik(j),
        };
        self.ev(self.tel(i), dite_par(self.voix[i].id, e));
        let propose = |l: &&Ligne| match &l.corps {
            Corps::Piece(p) => matches!(p.transfert, Transfert::Reception { voulue: false, .. }),
            _ => false,
        };
        if let Some(id) = self.fil(i, j).into_iter().find(propose).map(|l| l.id) {
            self.agir(i, j, id, Acte::Telecharger);
        }
    }

    fn graine(&mut self, v: usize) -> u8 {
        self.au_nom(v, |x| x.graine())
    }

    fn reconnue(&mut self, j: usize) -> preuve::Reconnue {
        let g = self.graine(j);
        preuve::Reconnue::nouvelle(self.ik(j), puce(g), Some(puce(g + 5))).unwrap()
    }

    fn reconnaitre(&mut self, i: usize, j: usize) -> u64 {
        let reconnue = self.reconnue(j);
        self.contact(i, "reconnaître", |demande| C::Reconnaitre {
            demande,
            reconnue,
        })
    }

    fn demander_preuve(&mut self, i: usize, j: usize) -> u64 {
        let (ik, moi, reconnue) = (self.ik(j), self.ik(i), self.reconnue(j));
        self.dire(i, "c'est bien toi", |demande| D::DemanderPreuve {
            demande,
            ik,
            moi,
            reconnue,
        })
    }

    /// `i` répond à la demande de preuve ouverte de `j`.
    fn prouver(&mut self, i: usize, j: usize) {
        let l = self
            .fil(i, j)
            .into_iter()
            .rev()
            .find_map(|l| match l.corps {
                Corps::PreuveRecue {
                    nonce,
                    repondue: false,
                } => Some((l.id, nonce)),
                _ => None,
            });
        let Some((id, nonce)) = l else { return };
        let g = self.graine(i);
        let telephone = puce(g);
        let m = preuve::enonce(&nonce, &self.ik(j), &self.ik(i), &telephone, true);
        let reponse = preuve::Reponse {
            telephone,
            par_telephone: signer(g, &m),
            par_visage: Some(signer(g + 5, &m)),
        };
        let ik = self.ik(j);
        self.dire(i, "prouver", |demande| D::Prouver {
            demande,
            ik,
            id,
            reponse,
        });
    }

    fn chercher(&mut self, i: usize, j: usize) {
        let pseudo = match self.voix[j].id {
            None => PSEUDOS[j].to_owned(),
            Some(_) => format!("identite{j}"),
        };
        self.contact(i, "chercher", |demande| C::Chercher { demande, pseudo });
    }

    fn demander(&mut self, i: usize, malgre_ik: bool) -> u64 {
        let Some(a) = self.au_nom(i, |x| x.trouve.take()) else {
            return 0;
        };
        let message = "Salut".to_owned();
        self.contact(i, "demander", |demande| C::Demander {
            demande,
            a,
            message,
            malgre_ik,
        })
    }

    /// `j` au coffre de `i`.
    fn au_coffre(&self, i: usize, j: usize) -> Option<&coffres::Contact> {
        let ik = self.ik(j);
        let p = self.tels[self.tel(i)].m.contacts()?.prive()?;
        p.jeu(self.voix[i].id)?
            .contacts
            .iter()
            .find(|c| *c.ik() == ik)
    }

    /// La marque « hors contacts » de `j` chez `i`.
    fn hors(&self, i: usize, j: usize) -> Option<bool> {
        Some(self.au_coffre(i, j)?.hors())
    }

    fn relever(&mut self, i: usize) {
        self.contact(i, "relever", |demande| C::Relever { demande });
    }

    fn bloquer(&mut self, i: usize, j: usize) -> u64 {
        let ik = self.ik(j);
        let nom = "Nom".to_owned();
        self.contact(i, "bloquer", |demande| {
            C::Conversations(V::Bloquer { demande, ik, nom })
        })
    }

    fn debloquer(&mut self, i: usize, j: usize) -> u64 {
        let ik = self.ik(j);
        self.contact(i, "débloquer", |demande| C::Debloquer { demande, ik })
    }

    fn appeler(&mut self, i: usize, j: usize) {
        if !self.tels[self.tel(i)].ouvert {
            return;
        }
        let demande = self.numero(self.tel(i), "appeler");
        let e = P::Appeler {
            demande,
            qui: self.qui(i, j),
            video: false,
            direct: true,
        };
        self.appel(i, e);
    }

    fn decrocher(&mut self, i: usize, j: usize) {
        let e = P::Decrocher {
            qui: self.qui(i, j),
            video: true,
            direct: true,
        };
        self.appel(i, e);
    }

    fn raccrocher(&mut self, i: usize, j: usize) {
        let qui = self.qui(i, j);
        self.appel(i, P::Raccrocher { qui });
    }

    fn vue(&self, i: usize, j: usize) -> Option<appels::Vue> {
        let m = &self.tels[self.tel(i)].m;
        m.appel(&self.qui(i, j), self.monotone(self.tel(i)))
    }

    fn etat(&self, i: usize, j: usize) -> Etat {
        self.vue(i, j).map_or(Etat::Aucun, |v| v.etat)
    }

    // ------------------------------------------------------------ hasard

    fn message_au_hasard(&mut self, i: usize, j: usize, moi: Option<bool>) -> Option<Id> {
        let l = self.fil(i, j).into_iter();
        let l = l.filter(|l| moi.is_none_or(|m| l.moi == m));
        let l: Vec<Id> = l.map(|l| l.id).collect();
        (!l.is_empty()).then(|| l[l.len() - 1 - self.h.n(l.len().min(6))])
    }

    /// Cette identité est ouverte sur son téléphone, ou c'est la première.
    fn la(&self, v: usize) -> bool {
        self.voix[v].id.is_none() || self.conversations(v).is_some()
    }

    /// Identités ouvertes depuis peu : elles parlent aussi.
    fn rattacher(&mut self) {
        for tel in 0..self.tels.len() {
            let l: Vec<IdIdentite> = self.tels[tel].ajouts.keys().copied().collect();
            for id in l {
                let c = self.tels[tel].m.contacts();
                let c = c.and_then(|c| c.conversations_de(id));
                let Some(c) = c.filter(|_| self.voix.iter().all(|v| v.id != Some(id))) else {
                    continue;
                };
                let ik = *c.identite().certificat().ik();
                let id = Some(id);
                self.voix.push(Voix { tel, id, ik });
            }
        }
    }

    fn creer_identite(&mut self, tel: usize) {
        self.creer_identite_de(tel, 0);
    }

    fn creer_identite_de(&mut self, tel: usize, jours: u8) {
        if !self.tels[tel].ouvert {
            return;
        }
        // Son pseudo dit son numéro à venir ([`Self::chercher`]).
        let pseudo = format!("identite{}", self.voix.len());
        let demande = self.numero(tel, "créer une identité");
        let e = C::CreerIdentite {
            demande,
            pseudo,
            nom: "Vélo".into(),
            jours,
            niveau: Niveau::Trouvable,
        };
        self.ev(tel, Evenement::Contacts(e));
    }

    fn supprimer_identite(&mut self, v: usize) {
        let Voix { tel, id, .. } = self.voix[v];
        let Some(id) = id.filter(|_| self.tels[tel].ouvert) else {
            return;
        };
        self.tels[tel].adieu_tard |= !self.tels[tel].reseau;
        let demande = self.numero(tel, "supprimer une identité");
        let e = self.au_nom(v, |x| C::SupprimerIdentite {
            demande,
            id,
            appareil: x.etat.clone().map(Zeroizing::new),
            enregistrements: enregistrements(&x.disque),
        });
        self.ev(tel, Evenement::Contacts(e));
    }

    fn cx(&self, i: usize) -> conversations::Cx {
        conversations::Cx {
            t: self.monotone(i),
            maintenant: self.srv.maintenant,
            alea: 0,
        }
    }

    fn a_la_suppression(&mut self, i: usize, e: Evenement) {
        use suppression::Evenement as E;
        let e = match e {
            Evenement::Heure => E::Heure,
            Evenement::ReseauRevenu => E::ReseauRevenu,
            Evenement::Contacts(C::Reponse { requete, reponse }) => E::Reponse { requete, reponse },
            Evenement::Contacts(C::Conversations(evenement)) => E::Conversations {
                soi: None,
                evenement,
            },
            Evenement::Contacts(C::De { id, evenement }) => match *evenement {
                C::Conversations(evenement) => E::Conversations {
                    soi: Some(id),
                    evenement,
                },
                _ => return,
            },
            _ => return,
        };
        let cx = self.cx(i);
        let x = &mut self.tels[i];
        let l = x.suppression.as_mut().unwrap().traiter(&cx, e);
        x.supprimer(&mut self.srv, &cx, l);
    }

    /// Le serveur a dit à `i` que son compte est supprimé, ou l'app repart là où elle en était.
    fn supprimer_compte(&mut self, i: usize) {
        if self.tels[i].suppression.take().is_none() {
            self.ev(i, Evenement::Fermer);
            while let Some(e) = self.tels[i].file.pop_front() {
                self.ev_datee(i, e);
            }
        }
        for (id, numero, _) in self.tels[i].connexions().collect::<Vec<_>>() {
            self.srv.lacher(numero);
            self.tels[i].au_nom(id, |x| x.connexion = None);
        }
        let cx = self.cx(i);
        let x = &mut self.tels[i];
        x.m = Tel::neuf(i).m;
        (x.reveil, x.ouvert) = (None, false);
        x.file.clear();
        x.attendues.clear();
        let (s, l) = match &x.derniers {
            Some(note) => Suppression::reprendre(&cx, HOTE.to_owned(), note),
            None => {
                let gardee = |soi, etat: &Option<Vec<u8>>, disque, note: &Option<Vec<u8>>| {
                    suppression::Gardee {
                        soi,
                        appareil: etat.clone().map(Zeroizing::new),
                        enregistrements: enregistrements(disque),
                        depart: note.clone().map(Zeroizing::new),
                    }
                };
                let mut l = vec![gardee(None, &x.etat, &x.disque, &None)];
                let ajouts = x.ajouts.iter();
                l.extend(ajouts.map(|(id, a)| gardee(Some(*id), &a.etat, &a.disque, &a.note)));
                Suppression::nouvelle(&cx, HOTE.to_owned(), &format!("compte-{i}"), l)
            }
        };
        x.suppression = Some(s);
        x.supprimer(&mut self.srv, &cx, l);
    }

    /// `i` est parti : rien ne reste chez lui, ni de lui chez les autres ; ce qu'ils ont écrit reste.
    fn verifier_parti(&self, i: usize, cas: &str) {
        let x = &self.tels[i];
        assert!(
            x.parti && x.derniers.is_none() && x.connexions().count() == 0,
            "{cas}"
        );
        let vide = x
            .ajouts
            .values()
            .all(|a| a.disque.is_empty() && a.fils.is_empty());
        assert!(vide && x.disque.is_empty() && x.fils.is_empty(), "{cas}");
        for (v, w) in self.paires().into_iter().filter(|(_, w)| self.tel(*w) == i) {
            assert!(!self.lies(v, w), "{cas} : {v}→{w}");
            let l = self.fil(v, w);
            let de_lui = l.iter().filter(|l| !l.moi && !l.corps.systeme()).count();
            assert_eq!(de_lui, 0, "{cas} : {v}→{w}");
        }
    }

    fn mettre_hors_ligne(&mut self, tel: usize, id: IdIdentite, oui: bool) {
        if !self.tels[tel].ouvert {
            return;
        }
        let demande = self.numero(tel, "hors ligne");
        let e = C::HorsLigne { demande, id, oui };
        self.ev(tel, Evenement::Contacts(e));
    }

    /// Déconnecté : les messages déjà là ne reviendront pas sur ce téléphone.
    fn revenir_vide(&mut self, tel: usize) {
        let l = self
            .paires()
            .into_iter()
            .filter(|(v, _)| self.tel(*v) == tel);
        let l = l.flat_map(|(v, w)| {
            // Ses messages, aussi vus de l'autre : ici, la discussion peut être fermée.
            let envoyes = self.fil(w, v).into_iter().filter(|l| !l.moi);
            self.fil(v, w).into_iter().chain(envoyes)
        });
        let l: Vec<Id> = l.map(|l| l.id).collect();
        let x = &mut self.tels[tel];
        x.caches.extend(l);
        x.caches.append(&mut x.supprimees);
        x.vide = true;
        self.deconnecter(tel);
    }

    fn note(&mut self, x: String) {
        self.journal.push(x);
    }

    /// Serveur qui se répète ou tarde (5) ; qui abîme ou invente ce qu'il envoie (6).
    fn trouble(&mut self, mode: usize) {
        let tel = self.h.n(self.tels.len());
        let n = self.srv.courrier.len();
        let quoi = match (mode, self.h.n(4)) {
            (5, 0) => {
                self.tels[tel].double = true;
                "réponse doublée"
            }
            (5, 1) => {
                self.tels[tel].retard = true;
                "réponse retardée"
            }
            (5, 2) => {
                let l = std::mem::take(&mut self.tels[tel].tardives);
                self.tels[tel].file.extend(l);
                "réponses tardives"
            }
            (5, _) if n > 0 => {
                let k = self.h.n(n);
                let c = self.srv.courrier[k].clone();
                self.srv.courrier.insert(k, c);
                "trame doublée"
            }
            (6, 0 | 1) if n > 0 => {
                let k = self.h.n(n);
                let len = self.srv.courrier[k].1.len().max(1);
                let (ou, bit) = (self.h.n(len), self.h.n(8));
                if let Some(o) = self.srv.courrier[k].1.get_mut(ou) {
                    *o ^= 1 << bit;
                }
                "trame abîmée"
            }
            (6, 2) => {
                let l: Vec<_> = self.tels[tel].connexions().collect();
                for (id, _, connexion) in l {
                    let len = self.h.n(80);
                    let mut octets: Vec<u8> = (0..len).map(|_| self.h.n(256) as u8).collect();
                    if let Some(o) = octets.first_mut() {
                        *o = 0x80 | (*o % 16);
                    }
                    self.ev(tel, de(id, C::Conversations(V::Recu { connexion, octets })));
                }
                "trame inventée"
            }
            (6, _) => {
                let statut = [200, 204, 400, 401, 403, 404, 409, 429, 500][self.h.n(9)];
                let corps =
                    [&b""[..], b"{}", b"[]", b"{\"error\":\"x\"}", &[0xFF; 40]][self.h.n(5)];
                self.tels[tel].reponse = Some((statut, corps.to_vec()));
                "réponse inventée"
            }
            _ => return,
        };
        self.journal.push(format!("t={} {tel} {quoi}", self.t));
    }

    fn geste(&mut self, mode: usize) {
        // Réveil du téléphone à côté de l'app ouverte.
        if self.h.n(4) == 0 {
            let i = self.h.n(self.tels.len());
            self.menage(i);
        }
        // Deux gestes ne tombent jamais dans la même milliseconde.
        self.t += 1;
        self.srv.maintenant += 1;
        if mode >= 5 && self.h.n(3) == 0 {
            self.trouble(mode);
        }
        let l = self.paires();
        let l: Vec<_> = l.into_iter().filter(|(v, _)| self.la(*v)).collect();
        // `i` et `j` : qui parle, à qui ; `tel` : son téléphone.
        let (i, j) = l[self.h.n(l.len())];
        let tel = self.tel(i);
        let ik = self.ik(j);
        let quoi = match self.h.n(100) {
            0..=19 => {
                let x = format!("m{}", self.journal.len());
                let minuteur = [5, 5, 5, 4, 3, 1][self.h.n(6)];
                self.texte(i, j, &x, minuteur);
                "écrit"
            }
            20..=25 => {
                if let Some(id) = self.message_au_hasard(i, j, Some(true)) {
                    let x = Zeroizing::new(format!("v{}", self.journal.len()));
                    self.agir(i, j, id, Acte::Modifier(x));
                }
                "modifie"
            }
            26..=31 => {
                if let Some(id) = self.message_au_hasard(i, j, None) {
                    let r = ["👍", "❤️"][self.h.n(2)].to_owned();
                    self.note(format!("{r} {:02x?}", &id[..2]));
                    self.agir(i, j, id, Acte::Reagir(r));
                }
                "réagit"
            }
            32..=36 => {
                if let Some(id) = self.message_au_hasard(i, j, None) {
                    let pour_deux = self.h.n(3) > 0;
                    let x = &mut self.tels[tel];
                    let l = if pour_deux {
                        &mut x.supprimees
                    } else {
                        &mut x.caches
                    };
                    l.insert(id);
                    self.note(format!("{pour_deux} {:02x?}", &id[..2]));
                    self.agir(i, j, id, Acte::Supprimer { pour_deux });
                }
                "supprime"
            }
            37..=44 => {
                self.voir(i, j);
                "voit"
            }
            45..=47 => {
                if let Some(id) = self.message_au_hasard(i, j, None) {
                    let pose = self.h.n(3) > 0;
                    self.note(format!("{pose} {:02x?}", &id[..2]));
                    self.agir(i, j, id, Acte::Epingler(pose));
                }
                "épingle"
            }
            48 => {
                let (sorte, mime, duree_ms) = [
                    (SortePiece::Fichier, "application/pdf", None),
                    (SortePiece::Image, "image/jpeg", None),
                    (SortePiece::Video, "video/mp4", None),
                    (SortePiece::Vocal, "audio/mp4", Some(4000)),
                ][self.h.n(4)];
                let nom = format!("p{}.pdf", self.journal.len());
                let quoi = self.fichier(i, j, &nom, mime, sorte, duree_ms);
                self.dire(i, "pièce", |demande| D::Envoyer {
                    demande,
                    ik,
                    quoi,
                    minuteur: 5,
                });
                "envoie une pièce"
            }
            49..=51 => {
                let code = (self.h.n(3) == 0).then(|| Zeroizing::new("1234".to_owned()));
                let texte = Contenu::Texte {
                    x: Zeroizing::new("secret".to_owned()),
                };
                let piece = |mime: &str| Contenu::Piece {
                    r: Graine::new([7; 32]),
                    piece: [8; 16],
                    palier: 16,
                    mime: mime.into(),
                    taille: 12,
                };
                let (genre, duree_ms, contenu) = match self.h.n(4) {
                    0 => (Genre::Photo, None, piece("image/jpeg")),
                    1 => (Genre::Vocal, Some(4000), piece("audio/mp4")),
                    _ => (Genre::Texte, None, texte),
                };
                let quoi = Neuf::Protege {
                    genre,
                    duree_ms,
                    contenu,
                    code,
                    secours: "Message protégé".into(),
                };
                self.dire(i, "protégé", |demande| D::Envoyer {
                    demande,
                    ik,
                    quoi,
                    minuteur: 5,
                });
                "écrit protégé"
            }
            52..=55 => {
                let ferme = |l: &&Ligne| !l.moi && matches!(l.corps, Corps::Protege { .. });
                let l = self.fil(i, j).into_iter().find(ferme);
                let l = l.map(|l| (l.id, matches!(l.corps, Corps::Protege { code: true, .. })));
                if let Some((id, code)) = l {
                    let c = ["1234", "0000"][self.h.n(2)];
                    let code = code.then(|| Zeroizing::new(c.to_owned()));
                    self.dire(i, "ouvrir", |demande| D::Ouvrir {
                        demande,
                        ik,
                        id,
                        code,
                    });
                }
                "ouvre protégé"
            }
            56..=57 => {
                let quoi = Neuf::Question(Zeroizing::new("Qui ?".to_owned()));
                self.dire(i, "question", |demande| D::Envoyer {
                    demande,
                    ik,
                    quoi,
                    minuteur: 5,
                });
                "question"
            }
            58..=60 => {
                let l = self.fil(i, j).into_iter().find_map(|l| match l.corps {
                    Corps::QuestionRecue { .. } => Some((l.id, true)),
                    Corps::QuestionPosee {
                        reponse: Some(_), ..
                    } => Some((l.id, false)),
                    _ => None,
                });
                match l {
                    Some((id, true)) => {
                        let x = Zeroizing::new("Moi".to_owned());
                        self.agir(i, j, id, Acte::Repondre(x));
                    }
                    Some((id, false)) => {
                        let bien = self.h.n(2) == 0;
                        // Jugée, elle ne reste que chez l'autre.
                        self.tels[tel].caches.insert(id);
                        self.agir(i, j, id, Acte::Juger(bien));
                    }
                    None => {}
                }
                "répond ou juge"
            }
            61 => {
                let pour_deux = self.h.n(3) > 0;
                let ids: Vec<Id> = self.fil(i, j).iter().map(|l| l.id).collect();
                let x = &mut self.tels[tel];
                let l = if pour_deux {
                    &mut x.supprimees
                } else {
                    &mut x.caches
                };
                l.extend(ids);
                self.dire(i, "nettoyer", |demande| D::Nettoyer {
                    demande,
                    ik,
                    pour_deux,
                });
                if pour_deux { "nettoie" } else { "nettoie seul" }
            }
            62 => {
                self.dire(i, "renvoyer", |demande| D::Renvoyer {
                    demande,
                    ik,
                    id: None,
                });
                "renvoie"
            }
            63 => {
                let quoi = Capture::Ordinaire;
                self.dire(i, "capture", |demande| D::Capture { demande, ik, quoi });
                "capture"
            }
            64..=66 => {
                self.reconnaitre(i, j);
                "reconnaît"
            }
            67..=69 => {
                self.demander_preuve(i, j);
                "demande preuve"
            }
            70..=72 => {
                self.prouver(i, j);
                "prouve"
            }
            73 if self.h.n(2) == 0 => {
                let oui = self.h.n(2) == 0;
                self.contact(i, "vu coupé", |demande| C::MasquerVu { demande, oui });
                "coupe ou rallume « Vu »"
            }
            73 => {
                self.ev(tel, Evenement::ArrierePlan);
                self.ev(tel, Evenement::PremierPlan);
                self.ev(tel, Evenement::Deverrouillee);
                "arrière-plan"
            }
            74..=76 if self.tels[tel].reseau => {
                self.couper(tel);
                "coupé"
            }
            74..=79 if !self.tels[tel].reseau => {
                self.rebrancher(tel);
                "rebranché"
            }
            77..=78 => {
                self.tuer(tel);
                "tué"
            }
            79 if self.h.n(2) == 0 => {
                self.srv.depot_refuse = Some(BOITE_PLEINE);
                "boîte pleine"
            }
            79 => {
                self.tels[tel].http = 1 + self.h.n(3) as u32;
                "réponse perdue"
            }
            80 => {
                self.tels[tel].ecriture = 1 + self.h.n(5) as u32;
                "écriture ratée"
            }
            81 => {
                self.tels[tel].coffre = 1;
                "coffre perdu"
            }
            82..=86 => {
                let ms = [500, 3000, 20_000, 45_000, 5 * MINUTE, 70 * MINUTE][self.h.n(6)];
                self.avancer(ms);
                "temps"
            }
            _ if mode == 0 => return,
            87..=88 => {
                self.appeler(i, j);
                "appelle"
            }
            89..=91 => {
                self.decrocher(i, j);
                "décroche"
            }
            92 => {
                let qui = self.qui(i, j);
                match self.h.n(3) {
                    0 => self.appel(i, P::Refuser { qui }),
                    1 => self.appel(i, P::Camera { qui, active: true }),
                    _ => self.raccrocher(i, j),
                }
                "refuse, caméra, raccroche"
            }
            93 if mode == 3 && self.h.n(2) == 0 => {
                self.tuer(tel);
                "téléphone redémarré"
            }
            93 if mode == 3 => {
                let l = [200, 200_000, 3_600_000, 8 * JOUR_MS, u64::MAX];
                let date = self.srv.maintenant.saturating_sub(l[self.h.n(5)]);
                self.ev_datee(tel, (Some(date), Evenement::PremierPlan));
                "vieille date"
            }
            _ if mode == 1 => return,
            93 if mode == 7 => {
                self.srv.base[0] += 1;
                self.srv.boites.clear();
                for i in 0..self.tels.len() {
                    if self.tels[i].reseau {
                        self.couper(i);
                        self.rebrancher(i);
                    }
                }
                "le serveur perd sa base"
            }
            93 if mode != 4 => {
                self.bloquer(i, j);
                "bloque"
            }
            93 if mode == 4 => match (self.h.n(5), self.voix[i].id) {
                (0 | 1, Some(_)) => {
                    self.supprimer_identite(i);
                    "supprime son identité"
                }
                (2, _) => {
                    self.creer_identite(tel);
                    "crée une identité"
                }
                (3, Some(id)) => {
                    self.mettre_hors_ligne(tel, id, true);
                    "met son identité hors ligne"
                }
                (4, _) => {
                    self.revenir_vide(tel);
                    "se déconnecte et revient"
                }
                _ => return,
            },
            94..=95 => {
                self.debloquer(i, j);
                "débloque"
            }
            96 => {
                self.chercher(i, j);
                "cherche"
            }
            97 => {
                self.demander(i, true);
                "demande"
            }
            98 => {
                self.relever(i);
                "relève"
            }
            _ => {
                if let Some(d) = self.au_nom(i, |x| x.relevees.pop()) {
                    let n = d.n;
                    match self.h.n(4) {
                        0 => self.contact(i, "refuser", |demande| C::Refuser { demande, n }),
                        1 => self.contact(i, "bloquer", |demande| C::Bloquer { demande, n }),
                        _ => self.contact(i, "accepter", |demande| C::Accepter { demande, n }),
                    };
                }
                "tranche"
            }
        };
        self.journal.push(format!("t={} {i}→{j} {quoi}", self.t));
        self.rattacher();
        for i in 0..self.tels.len() {
            if self.tels[i].arretee {
                self.tuer(i);
            }
        }
        // Une partie seulement des échanges avant le geste suivant.
        for _ in 0..[0, 2, 6, 20, 2000][self.h.n(5)] {
            if !self.pas() {
                break;
            }
        }
    }

    fn retour_au_calme(&mut self) {
        for i in 0..self.tels.len() {
            let x = &mut self.tels[i];
            (x.http, x.ecriture, x.coffre) = (0, 0, 0);
            (x.double, x.retard, x.reponse) = (false, false, None);
            x.file.extend(std::mem::take(&mut x.tardives));
            let x = &self.tels[i];
            if !x.reseau {
                self.rebrancher(i);
            }
            if self.tels[i].arretee || !self.tels[i].ouvert {
                self.tuer(i);
            }
            self.ev(i, Evenement::PremierPlan);
            self.calmer();
            self.tels[i].a_rejouer = false;
            // Remises en ligne, et reprises si leur ouverture avait échoué.
            let p = self.tels[i].m.contacts().and_then(|c| c.prive());
            let p = p.map_or(Vec::new(), |p| p.identites.clone());
            for x in p.iter().filter(|x| x.hors_ligne) {
                self.mettre_hors_ligne(i, x.id, false);
                self.calmer();
            }
            let c = self.tels[i].m.contacts();
            let ouverte = |id| c.is_some_and(|c| c.conversations_de(id).is_some());
            if p.iter().any(|x| !ouverte(x.id)) {
                self.ouvrir_identites(i);
            }
        }
        self.calmer();
        self.rattacher();
        self.avancer(3 * MINUTE);
    }

    // ------------------------------------------------------------ invariants

    /// Après tout ça, un message part encore dans chaque sens.
    fn parler_encore(&mut self) -> Vec<String> {
        let mut e = Vec::new();
        for (i, j) in self.paires() {
            if !self.la(i) || !self.la(j) || !self.lies(i, j) || !self.lies(j, i) {
                continue;
            }
            self.t += 1;
            self.srv.maintenant += 1;
            let x = format!("fin {i} {j}");
            self.texte(i, j, &x, 5);
            self.calmer();
            self.avancer(MINUTE);
            if !self.fil(j, i).iter().any(|l| contenu(l) == x) {
                e.push(format!("{i}→{j} : plus rien ne passe"));
            }
        }
        e
    }

    fn sans_reponse(&self) -> Vec<String> {
        let mut e = Vec::new();
        for x in &self.tels {
            if !x.attendues.is_empty() {
                e.push(format!("{} : sans réponse {:?}", x.i, x.attendues.values()));
            }
            if x.arretee || !x.ouvert {
                e.push(format!("{} : machine arrêtée", x.i));
            }
        }
        e
    }

    fn verifier(&self) -> Vec<String> {
        let mut e = self.sans_reponse();
        for (i, j) in self.paires() {
            {
                self.verifier_appel(i, j, &mut e);
                // L'adieu d'une identité supprimée est scellé d'avance : l'autre, revenu vide ou deux
                // changements de clés plus loin entre-temps, ne peut pas le lire ; et « Se
                // déconnecter » l'efface (README).
                let vide = |v| self.tels[self.tel(v)].vide;
                let tard = |v| self.tels[self.tel(v)].adieu_tard;
                let sourd = |v, w| !self.la(v) && (vide(v) || vide(w) || tard(v));
                if sourd(i, j) || sourd(j, i) {
                    continue;
                }
                if self.lies(i, j) != self.lies(j, i) {
                    e.push(format!("{i}→{j} : conversation d'un seul côté"));
                } else if self.lies(i, j) {
                    self.verifier_fil(i, j, &mut e);
                }
            }
        }
        e
    }

    fn verifier_appel(&self, i: usize, j: usize, e: &mut Vec<String>) {
        let etats = (self.etat(i, j), self.etat(j, i));
        if !matches!(etats, (Etat::Dans, Etat::Dans) | (Etat::Aucun, Etat::Aucun)) {
            e.push(format!("{i}→{j} : appel {etats:?}"));
        }
        let tel = self.tel(i);
        let l = self
            .paires()
            .into_iter()
            .filter(|(v, _)| self.tel(*v) == tel);
        let occupe = l.into_iter().any(|(v, w)| self.etat(v, w) == Etat::Dans);
        let x = &self.tels[tel];
        if x.son.is_some() || !occupe && !(x.micros.is_empty() && x.pcs.is_empty()) {
            e.push(format!("{i} : sonnerie ou micro sans fin"));
        }
    }

    fn verifier_fil(&self, i: usize, j: usize, e: &mut Vec<String>) {
        let maintenant = self.heure(self.tel(i));
        let (x, y) = (&self.tels[self.tel(i)], &self.tels[self.tel(j)]);
        let l = self.fil(i, j);
        let ouverte = |l: &&&Ligne| {
            let neuve = matches!(
                l.corps,
                Corps::PreuveRecue {
                    repondue: false,
                    ..
                }
            );
            neuve && l.vu.is_none()
        };
        if l.iter().filter(ouverte).count() > 1 {
            e.push(format!(
                "{i}→{j} : plusieurs « C'est bien toi ? » à la fois"
            ));
        }
        let autre: BTreeMap<Id, &Ligne> = self.fil(j, i).iter().map(|l| (l.id, *l)).collect();
        for l in &l {
            // Preuves : essais à part.
            let preuve = matches!(
                l.corps,
                Corps::PreuveRecue { .. } | Corps::PreuvePosee { .. }
            );
            // Protégé ouvert : chacun l'efface à son heure.
            let ouvert = matches!(l.corps, Corps::Protege { .. }) && l.vu.is_some();
            let part = l.corps.systeme() || preuve || ouvert;
            if part || x.caches.contains(&l.id) || y.caches.contains(&l.id) {
                continue;
            }
            // Minuteur fini avant un rechiffrement : retiré, dit à l'app (conception §8).
            if let Suite::Confie(envoi) = l.etat {
                let c = self.conversations(i).unwrap();
                if c.remise(&envoi, maintenant) == conversations::Remise::Expire {
                    continue;
                }
            }
            if l.moi && l.etat == Suite::Attente {
                e.push(format!("{i}→{j} : {} jamais parti", dite(l)));
            }
            if matches!(l.etat, Suite::Echec | Suite::NonVu) {
                continue;
            }
            // Téléphone revenu vide : aucune copie d'un « Dès lu » à lui renvoyer, ni d'un message
            // de plus d'une heure (deux changements de clés ; limite, README).
            let sans_copie = l.minuteur == 1 || l.heure + 60 * MINUTE <= maintenant;
            if l.moi && sans_copie && y.vide && !autre.contains_key(&l.id) {
                continue;
            }
            // Son auteur s'est déconnecté : il n'a plus rien de ce qu'il avait écrit.
            if !l.moi && y.vide && !autre.contains_key(&l.id) {
                continue;
            }
            if !l.moi
                && let Corps::Piece(p) = &l.corps
            {
                let entiere = x.pieces.get(&(self.ik(j), p.piece));
                let entiere = entiere.is_some_and(|o| o[..] == p.piece);
                let attend = matches!(p.transfert, Transfert::Reception { voulue: true, .. });
                if attend || !entiere && p.transfert == Transfert::Recue {
                    e.push(format!("{i}→{j} : {} : {:?}", dite(l), p.transfert));
                }
            }
            let Some(a) = autre.get(&l.id) else {
                let c = self.conversations(i).unwrap();
                let remise = match l.etat {
                    Suite::Confie(envoi) => format!("{:?}", c.remise(&envoi, maintenant)),
                    _ => String::new(),
                };
                e.push(format!(
                    "{i}→{j} : {} absent chez l'autre {remise}",
                    dite(l)
                ));
                continue;
            };
            // Modification croisée avec la lecture : limite écrite (README).
            let croisee = l.modifie && a.vu.is_some();
            if l.moi && !croisee && contenu(l) != contenu(a) {
                e.push(format!("{i}→{j} : {} / {}", dite(l), dite(a)));
            }
            let reaction = l.ma_reaction != a.sa_reaction;
            if reaction || l.vu.is_some() != a.vu.is_some() {
                e.push(format!(
                    "{i}→{j} : réaction ou vu, {} / {}",
                    dite(l),
                    dite(a)
                ));
            }
        }
        // Mes messages, dans le même ordre des deux côtés.
        let communs = |l: &[&Ligne], moi: bool, autre: &[&Ligne]| -> Vec<Id> {
            // Une pièce part une fois au serveur : après les textes écrits entre-temps.
            let piece = |l: &Ligne| matches!(l.corps, Corps::Piece(_));
            let l = l.iter();
            let l = l.filter(|l| l.moi == moi && !l.corps.systeme() && !piece(l));
            let l = l.map(|l| l.id);
            l.filter(|id| autre.iter().any(|a| a.id == *id)).collect()
        };
        let la = self.fil(j, i);
        if communs(&l, true, &la) != communs(&la, false, &l) {
            let dites = |l: &[&Ligne]| l.iter().map(|l| dite(l)).collect::<Vec<_>>();
            let (l, la) = (dites(&l), dites(&la));
            e.push(format!("{i}→{j} : ordre différent, {l:?} / {la:?}"));
        }
        let (di, dj) = (self.discussions(i).unwrap(), self.discussions(j).unwrap());
        let epingle = di.epingle(&self.ik(j)).map(|l| l.id);
        let vue = dj.epingle_autre(&self.ik(i)).map(|l| l.id);
        let cachee = |id: &Id| x.caches.contains(id) || y.caches.contains(id);
        // L'autre ne l'a pas : déjà jugé, ligne par ligne.
        let absent = |id: &Id| !autre.contains_key(id);
        if epingle != vue
            && !epingle
                .iter()
                .chain(&vue)
                .any(|id| cachee(id) || absent(id))
        {
            let (a, b) = (di.epingle(&self.ik(j)), dj.epingle_autre(&self.ik(i)));
            let (a, b) = (a.map(dite), b.map(dite));
            e.push(format!(
                "{i}→{j} : épingle {a:?} / {b:?}, fil {:?}",
                l.into_iter().map(dite).collect::<Vec<_>>()
            ));
        }
    }

    fn photo(&self, i: usize) -> Vec<String> {
        let mut l = Vec::new();
        for (i, j) in self.paires().into_iter().filter(|(v, _)| self.tel(*v) == i) {
            l.push(format!("avec {j} : {}", self.lies(i, j)));
            // Protégé ouvert (photo, vocal) : plus sur le disque, il ne survit pas à l'app.
            let ouvert = |l: &&Ligne| {
                let lecture = Lecture::Ouvert { fin_ms: None };
                !matches!(&l.corps, Corps::Protege { lecture: x, .. } if *x == lecture)
            };
            l.extend(self.fil(i, j).into_iter().filter(ouvert).map(dite));
        }
        l
    }
}

fn contenu(l: &Ligne) -> String {
    match &l.corps {
        Corps::Texte { x, .. } => x.to_string(),
        Corps::Protege { .. } => "protégé".into(),
        Corps::Piece(p) => p.nom.to_string(),
        Corps::QuestionPosee { reponse, .. } => format!("question {}", reponse.is_some()),
        Corps::QuestionRecue { etat, .. } => {
            format!(
                "question {}",
                *etat != shhdrop_salon::QuestionRecue::Attente
            )
        }
        Corps::PreuvePosee { .. } | Corps::PreuveRecue { .. } => "preuve".into(),
        _ => String::new(),
    }
}

fn dite(l: &Ligne) -> String {
    let id = u32::from_be_bytes(l.id[..4].try_into().unwrap());
    let etat = match l.etat {
        Suite::Confie(_) => "confié".to_owned(),
        e => format!("{e:?}"),
    };
    let (r, s) = (&l.ma_reaction, &l.sa_reaction);
    let vu = l.vu.is_some();
    format!(
        "[{id:08x} moi={} {} {etat} vu={vu} {r:?} {s:?}]",
        l.moi,
        contenu(l)
    )
}

/// Suite de gestes `gestes` de la graine, retour au calme, invariants, relance.
fn une(mode: usize, graine: u64, gestes: &[u64]) -> Result<(), String> {
    let mut m = match mode {
        0 => Monde::contacts_faits(2, graine),
        4 => Monde::deux_identites(graine),
        _ => Monde::contacts_faits(3, graine),
    };
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        for g in gestes {
            m.h = Hasard((graine * 1000 + g + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15));
            m.geste(mode);
        }
        m.retour_au_calme();
        // Le serveur a pu tout perdre ou abîmer : seul compte ce que fait l'appareil.
        let mut e = if mode == 6 {
            m.sans_reponse()
        } else if mode == 7 {
            // Messages perdus avec la base : les conversations, elles, sont toutes là.
            let finies = m.paires().into_iter().filter(|(i, j)| !m.lies(*i, *j));
            let mut e: Vec<_> = finies.map(|p| format!("{p:?} : finie")).collect();
            e.extend(m.sans_reponse());
            e.extend(m.parler_encore());
            e
        } else {
            [m.verifier(), m.parler_encore()].concat()
        };
        if !e.is_empty() {
            let c = m.tels.iter().map(|x| (x.connexion, x.reveil));
            e.push(format!(
                "t={} {:?} {:?}",
                m.t,
                c.collect::<Vec<_>>(),
                m.srv.abonnes
            ));
            let b = m.srv.boites.values();
            let b = b.map(|b| (b.rang, b.lecteurs.values().collect::<Vec<_>>()));
            e.push(format!("{:?}", b.collect::<Vec<_>>()));
        }
        for i in 0..m.tels.len() {
            // Serveur abîmé (6) : la première relance rattrape ce qu'il avait perdu.
            if mode == 6 {
                m.tuer(i);
            }
            let avant = m.photo(i);
            m.tuer(i);
            let apres = m.photo(i);
            if avant != apres {
                e.push(format!("{i} : relance {avant:#?} → {apres:#?}"));
            }
        }
        e
    }));
    match r {
        Ok(e) if e.is_empty() => Ok(()),
        Ok(e) => Err(format!("{e:#?}\n{:#?}", m.journal)),
        Err(_) => Err(format!("panique\n{:#?}", m.journal)),
    }
}

/// Gestes retirés tant que l'échec reste.
fn reduire(mode: usize, graine: u64, mut l: Vec<u64>) -> Vec<u64> {
    let mut lot = l.len() / 2;
    while lot > 0 {
        let mut k = 0;
        while k < l.len() {
            let mut moins = l.clone();
            moins.drain(k..(k + lot).min(l.len()));
            if une(mode, graine, &moins).is_err() {
                l = moins;
            } else {
                k += lot;
            }
        }
        lot /= 2;
    }
    l
}

/// Un message de A n'a pas pu être rangé pendant qu'il sonne : le refus qu'on lui doit ne part pas.
/// L'appel passé à B garde quand même son micro ([`Monde::constater`]).
#[test]
fn refus_qui_ne_part_pas_l_autre_appel_garde_son_micro() {
    let mut m = Monde::contacts_faits(3, 1);
    m.appeler(A, 2);
    m.calmer();
    m.tels[2].ecriture = 1;
    m.texte(A, 2, "raté", 5);
    m.calmer();
    m.appeler(2, B);
    m.calmer();
    m.avancer(10_000);
}

/// `GRAINES=debut..fin`, sinon `defaut`.
fn graines(defaut: &str) -> std::ops::Range<u64> {
    let l = std::env::var("GRAINES").unwrap_or(defaut.into());
    let (a, b) = l.split_once("..").unwrap();
    a.parse().unwrap()..b.parse().unwrap()
}

#[test]
fn hasard() {
    let env = |n: &str| std::env::var(n).ok();
    let modes: Vec<usize> = env("MODE").map_or((0..=7).collect(), |m| vec![m.parse().unwrap()]);
    let mut rates = 0;
    for mode in modes {
        for g in graines("0..1") {
            let mut l: Vec<u64> = (0..GESTES).collect();
            if une(mode, g, &l).is_ok() {
                continue;
            }
            rates += 1;
            if env("REDUIRE").is_some() {
                l = reduire(mode, g, l);
            }
            let e = une(mode, g, &l).err();
            println!(
                "=== mode {mode} graine {g} {l:?} : {}",
                e.unwrap_or_default()
            );
        }
    }
    assert_eq!(rates, 0, "graines en échec");
}

// ---------------------------------------------------------------- croisements précis

/// Panne numéro `cas` essayée : une sur dix-sept, toutes avec `TOUT`.
fn essaye(cas: usize) -> bool {
    cas.is_multiple_of(17) || std::env::var_os("TOUT").is_some()
}

/// `i` et `j` en appel, établi.
fn en_appel(m: &mut Monde, i: usize, j: usize) {
    m.appeler(i, j);
    m.calmer();
    assert!(m.tels[j].son.is_some());
    m.decrocher(j, i);
    m.calmer();
    assert_eq!((m.etat(i, j), m.etat(j, i)), (Etat::Dans, Etat::Dans));
}

/// `i` rappelle `j` : `j` doit sonner dans les 5 s, ou les deux se retrouver en appel.
fn rappel_sonne(m: &mut Monde, i: usize, j: usize) {
    m.appeler(i, j);
    m.calmer();
    m.avancer(5000);
    let dit = format!(
        "sonnerie {:?}, états {:?} et {:?}, manqués {}",
        m.tels[j].son,
        m.etat(i, j),
        m.etat(j, i),
        m.tels[j].manques
    );
    assert!(
        m.tels[j].son.is_some() || m.etat(j, i) == Etat::Dans,
        "{dit}"
    );
}

/// L'app de A meurt en appel ; B raccroche et rappelle aussitôt.
#[test]
fn rappel_apres_app_tuee_en_appel_l_autre_sonne() {
    let mut m = Monde::contacts_faits(2, 1);
    en_appel(&mut m, A, B);
    m.avancer(5000);
    m.tuer(A);
    m.avancer(3000);
    m.raccrocher(B, A);
    m.calmer();
    rappel_sonne(&mut m, B, A);
}

/// Réseau de A coupé, A raccroche ; B, qui n'en sait rien, raccroche et rappelle A revenu.
#[test]
fn rappel_apres_raccroche_hors_ligne_l_autre_sonne() {
    let mut m = Monde::contacts_faits(2, 2);
    en_appel(&mut m, A, B);
    m.avancer(5000);
    m.couper(A);
    m.calmer();
    m.raccrocher(A, B);
    m.calmer();
    // La fin attend le réseau.
    m.avancer(22_000);
    m.rebrancher(A);
    m.calmer();
    m.raccrocher(B, A);
    m.calmer();
    rappel_sonne(&mut m, B, A);
}

/// A sonne chez B, son app meurt, il rappelle : B doit sonner à chaque fois (l'identifiant du
/// nouvel appel est tiré au hasard : 6 essais).
#[test]
fn appel_relance_apres_app_tuee_pendant_la_sonnerie_l_autre_sonne() {
    let mut muets = 0;
    for g in 0..6 {
        let mut m = Monde::contacts_faits(2, g);
        m.appeler(A, B);
        m.calmer();
        m.avancer(2000);
        m.tuer(A);
        m.calmer();
        // Sonnerie de l'ancien appel refusée par B, ou laissée : ici refusée.
        let qui = m.qui(B, A);
        m.appel(B, P::Refuser { qui });
        m.calmer();
        m.appeler(A, B);
        m.calmer();
        m.avancer(5000);
        muets += usize::from(m.tels[B].son.is_none() && m.etat(B, A) != Etat::Dans);
    }
    assert_eq!(muets, 0, "rappels muets sur 6");
}

/// Téléphone éteint pendant que le minuteur finit, puis redémarré : son compteur repart de zéro. Sans
/// réseau, rien ne s'ouvre ; au premier signe du serveur, le message part sans avoir été affiché, du
/// disque aussi.
#[test]
fn minuteur_fini_telephone_eteint_efface_avant_l_affichage() {
    let mut m = Monde::contacts_faits(2, 4);
    m.texte(A, B, "une heure", 3);
    m.calmer();
    m.voir(B, A);
    m.calmer();
    assert_eq!(m.fil(B, A).len(), 1);
    m.fermer_app(B);
    m.avancer(61 * MINUTE);
    m.redemarrer(B);
    m.tels[B].relancer();
    assert!(m.fil(A, B).is_empty());
    m.t += 1;
    m.srv.maintenant += 1;
    let lignes = |m: &Monde| m.tels[B].fils.keys().filter(|k| k.1.is_some()).count();
    m.ouvrir(B);
    assert!(!m.tels[B].ouvert && m.discussions(B).is_none());
    assert_eq!(lignes(&m), 1);
    m.rebrancher(B);
    assert!(m.tels[B].ouvert && m.fil(B, A).is_empty());
    assert_eq!(lignes(&m), 0);
}

/// App relancée sans réseau, téléphone pas redémarré : les fils se lisent, l'échu est déjà parti, le
/// reste part à son heure, du disque aussi ; ce qu'on écrit arrive au retour du réseau.
#[test]
fn relance_sans_reseau_les_messages_se_lisent_et_s_effacent_a_l_heure() {
    let mut m = Monde::contacts_faits(2, 4);
    for (x, minuteur) in [
        ("lu avant", 3),
        ("lu après", 3),
        ("sept jours", 5),
        ("dès lu", 1),
    ] {
        m.texte(A, B, x, minuteur);
        m.calmer();
    }
    let lignes = |m: &Monde| m.tels[B].fils.keys().filter(|k| k.1.is_some()).count();
    let lus = |m: &Monde| m.fil(B, A).into_iter().map(contenu).collect::<Vec<_>>();
    let vu = |m: &mut Monde, x: &str| {
        let l = m
            .fil(B, A)
            .into_iter()
            .find(|l| contenu(l) == x)
            .unwrap()
            .id;
        let ik = m.ik(A);
        m.ev(B, Evenement::Discussions(D::Vus { ik, ids: vec![l] }));
        m.calmer();
    };
    vu(&mut m, "lu avant");
    vu(&mut m, "dès lu");
    m.avancer(30 * MINUTE);
    vu(&mut m, "lu après");
    m.couper(B);
    m.calmer();
    m.tels[B].relancer();
    m.avancer(31 * MINUTE);
    assert_eq!(lignes(&m), 3);
    m.ouvrir(B);
    assert!(!m.tels[B].ouvert);
    assert_eq!(m.tels[B].m.nom_garde(&m.ik(A)), Some("alice"));
    assert_eq!(lus(&m), ["lu après", "sept jours"]);
    assert_eq!(lignes(&m), 2);
    m.avancer(30 * MINUTE);
    assert_eq!((lus(&m).join(","), lignes(&m)), ("sept jours".into(), 1));
    m.texte(B, A, "écrit sans réseau", 5);
    m.calmer();
    m.tels[B].relancer();
    m.ouvrir(B);
    assert_eq!(lus(&m), ["sept jours", "écrit sans réseau"]);
    m.rebrancher(B);
    m.calmer();
    assert!(m.tels[B].ouvert);
    assert_eq!(
        m.fil(A, B).last().map(|l| contenu(l)).unwrap(),
        "écrit sans réseau"
    );
    m.texte(A, B, "bien reçu", 5);
    m.calmer();
    assert_eq!(lus(&m).last().unwrap(), "bien reçu");
    assert_eq!(m.verifier(), Vec::<String>::new());
}

/// Redémarré sans réseau : rien ne se montre, mais l'effacement continue avec le temps compté,
/// cumulé d'un démarrage à l'autre. La durée éteinte est inconnue : elle retarde, elle n'avance rien.
#[test]
fn redemarre_sans_reseau_rien_ne_se_montre_l_effacement_continue() {
    let mut m = Monde::contacts_faits(2, 4);
    m.texte(A, B, "une heure", 3);
    m.calmer();
    m.voir(B, A);
    m.calmer();
    m.texte(B, A, "copie d'une heure", 3);
    m.calmer();
    let copies = m.clairs(B);
    m.couper(B);
    m.calmer();
    assert!(copies > 0);
    // 20 minutes comptées, puis 10 heures éteint ; 15 minutes, puis 10 heures ; reste 25.
    for minutes in [20, 15] {
        m.avancer(minutes * MINUTE);
        m.ev(B, Evenement::ArrierePlan);
        m.calmer();
        m.fermer_app(B);
        m.avancer(10 * 60 * MINUTE);
        m.redemarrer(B);
        m.rouvrir(B);
        let x = &m.tels[B].m;
        assert!(!m.tels[B].ouvert && x.discussions().is_none());
        assert!(x.nom_garde(&m.ik(A)).is_none() && x.heure(m.monotone(B)).is_none());
        assert_eq!(m.lignes(B), 2);
    }
    m.avancer(24 * MINUTE);
    assert_eq!((m.lignes(B), m.clairs(B)), (2, copies));
    m.avancer(2 * MINUTE);
    // Mon message, jamais vu, reste 7 jours ; la copie à renvoyer, une heure.
    assert_eq!((m.lignes(B), m.clairs(B)), (1, copies - 1));
    m.rebrancher(B);
    m.calmer();
    assert!(m.tels[B].ouvert);
    assert_eq!(m.fil(B, A).len(), 1);
    assert_eq!(m.verifier(), Vec::<String>::new());
}

/// Compteur qui recule, système Android seul relancé (nouveau démarrage, même compteur), démarrage
/// illisible : après dix jours allumé, rien ne part avant son heure, tout part quand même.
#[test]
fn compteur_ou_demarrage_douteux_rien_ne_part_trop_tot() {
    let seul = |x: &mut Tel| x.demarrage += 1;
    let recule = |x: &mut Tel| x.origine = x.origine.wrapping_sub(1000);
    for change in [seul as fn(&mut Tel), recule] {
        let mut m = Monde::contacts_faits(2, 4);
        m.avancer(10 * JOUR_MS);
        m.texte(A, B, "une heure", 3);
        m.calmer();
        m.voir(B, A);
        m.calmer();
        m.ev(B, Evenement::ArrierePlan);
        m.calmer();
        m.fermer_app(B);
        change(&mut m.tels[B]);
        m.dormir(B, 59 * MINUTE);
        assert_eq!(m.lignes(B), 1);
        m.dormir(B, 3 * MINUTE);
        assert_eq!(m.lignes(B), 0);
    }
    // Démarrage inconnu, compteur d'un poil en retard sur l'ancre écrite par un autre processus.
    let m = Monde::contacts_faits(2, 4);
    let (ancre, t) = (m.tels[B].ancre.as_ref().unwrap(), m.monotone(B));
    let heure = |t: u64, demarrage: Option<&str>| {
        let demarrage = demarrage.map(str::to_owned);
        let (h, _) = hors_ligne::reprendre(ancre, "compte-1", t, &demarrage).unwrap();
        h.maintenant()
    };
    let pose = serde_json::from_slice::<Value>(ancre).unwrap()["t"]
        .as_u64()
        .unwrap();
    let h = heure(pose, Some("0"));
    assert!(t >= pose && pose > 5 * JOUR_MS);
    for demarrage in [None, Some("0")] {
        assert_eq!(heure(pose - 1, demarrage), h);
        assert_eq!(heure(pose + 7, demarrage), h + 7);
    }
    assert_eq!(heure(7, Some("autre")), h + 7);
    assert_eq!(heure(pose + 7, Some("autre")), h + 7);
    assert!(hors_ligne::reprendre(ancre, "autre", t, &None).is_none());
    assert!(hors_ligne::reprendre(b"{", "compte-1", t, &None).is_none());
}

/// Identité ajoutée lue sans réseau : son réveil sort aussitôt, ses messages et ses copies en clair
/// partent à l'heure, sans autre événement.
#[test]
fn identite_lue_sans_reseau_s_efface_a_l_heure() {
    let mut m = Monde::deux_identites(4);
    let v = (0..4).find(|v| m.tel(*v) == B && m.voix[*v].id.is_some());
    let v = v.unwrap();
    m.texte(A, v, "une heure", 3);
    m.calmer();
    m.voir(v, A);
    m.texte(v, A, "copie d'une heure", 3);
    m.calmer();
    m.avancer(10 * MINUTE);
    // Heure gardée à l'instant : le réveil d'une heure ne tombe pas à la place de l'échéance.
    m.ev(B, Evenement::ArrierePlan);
    m.calmer();
    m.fermer_app(B);
    m.ouvrir(B);
    m.identites_gardees(B);
    assert_eq!((m.fil(v, A).len(), m.clairs(B)), (2, 1));
    m.avancer(51 * MINUTE);
    assert_eq!((m.fil(v, A).len(), m.clairs(B)), (1, 0));
}

/// Six mois sans réseau, app fermée, ouverte, ou téléphone redémarré chaque semaine : plus aucun
/// message, copie, pièce ni appel sur le disque, d'aucune identité, neuf jours comptés après la
/// coupure. Au retour, rien ne réapparaît.
#[test]
fn six_mois_sans_reseau_rien_ne_reste() {
    for cas in ["fermée", "ouverte", "redémarré", "sans tâche de fond"] {
        let mut m = Monde::deux_identites(4);
        let l: Vec<_> = m.paires();
        for (v, w) in &l {
            for (x, minuteur) in [("dès lu", 1), ("une heure", 3), ("sept jours", 5)] {
                m.texte(*v, *w, x, minuteur);
                m.calmer();
            }
        }
        for (v, w) in &l {
            if m.tel(*v) == B {
                m.voir(*v, *w);
                m.calmer();
            }
        }
        m.couper(B);
        m.calmer();
        for (v, w) in &l {
            m.texte(*v, *w, "pas parti", 5);
        }
        m.calmer();
        assert!(m.lignes(B) > 20 && m.clairs(B) > 0);
        m.ev(B, Evenement::ArrierePlan);
        m.calmer();
        m.fermer_app(B);
        m.fermer_app(A);
        match cas {
            "fermée" => {
                m.dormir(B, 9 * JOUR_MS);
                assert_eq!((m.lignes(B), m.clairs(B)), (0, 0));
                assert_eq!(m.menage(B), None);
                m.dormir(B, 174 * JOUR_MS);
            }
            "ouverte" => {
                m.rouvrir(B);
                m.avancer(9 * JOUR_MS);
                assert_eq!((m.lignes(B), m.clairs(B)), (0, 0));
                m.avancer(174 * JOUR_MS);
            }
            "redémarré" => {
                for _ in 0..26 {
                    m.dormir(B, 5 * JOUR_MS);
                    m.avancer(2 * JOUR_MS);
                    m.redemarrer(B);
                }
                assert_eq!((m.lignes(B), m.clairs(B)), (0, 0));
            }
            _ => {
                m.avancer(183 * JOUR_MS);
                assert!(m.lignes(B) > 20);
                m.rouvrir(B);
                assert_eq!((m.lignes(B), m.clairs(B)), (0, 0));
            }
        }
        let rien = |m: &Monde| l.iter().all(|(v, w)| m.fil(*v, *w).is_empty());
        m.revenir(A);
        m.revenir(B);
        assert!(rien(&m), "{cas}");
        m.avancer(MINUTE);
        assert!(rien(&m), "{cas}");
        assert_eq!(m.parler_encore(), Vec::<String>::new(), "{cas}");
    }
}

/// Ménage coupé après chacune de ses écritures, puis refait : le même reste qu'en une fois. Refait
/// encore : rien d'échu, rien d'ouvert.
#[test]
fn menage_coupe_n_importe_ou_puis_refait() {
    let prepare = || {
        let mut m = Monde::deux_identites(4);
        for (v, w) in m.paires() {
            for _ in 0..3 {
                m.texte(v, w, "une heure", 3);
            }
            m.calmer();
            m.voir(w, v);
            m.calmer();
        }
        m.ev(B, Evenement::ArrierePlan);
        m.fermer_app(B);
        m.redemarrer(B);
        m.avancer(61 * MINUTE);
        m
    };
    let mut m = prepare();
    m.menage(B);
    assert_eq!((m.lignes(B), m.clairs(B)), (0, 0));
    for n in 0..30 {
        let mut m = prepare();
        assert!(m.clairs(B) > 0);
        m.menage_coupe(B, n);
        let fini = (m.lignes(B), m.clairs(B)) == (0, 0);
        m.menage(B);
        assert_eq!((m.lignes(B), m.clairs(B)), (0, 0), "coupé après {n}");
        let garde = m.tels[B].fils.clone();
        m.menage(B);
        assert!(garde == m.tels[B].fils);
        m.revenir(B);
        assert!(m.fil(B, A).is_empty());
        assert_eq!(m.parler_encore(), Vec::<String>::new());
        if fini {
            assert!(n > 5);
            return;
        }
    }
    panic!("ménage trop long");
}

/// App ouverte mais figée par le système : une extension fait le ménage à côté. L'app reprise ne
/// perd rien, n'est pas arrêtée, ne fait rien revenir.
#[test]
fn menage_a_cote_de_l_app_figee() {
    let mut m = Monde::contacts_faits(2, 4);
    for x in ["une heure", "sept jours"] {
        let minuteur = if x == "une heure" { 3 } else { 5 };
        m.texte(A, B, x, minuteur);
        m.texte(B, A, x, minuteur);
        m.calmer();
    }
    m.voir(B, A);
    m.voir(A, B);
    m.calmer();
    m.couper(B);
    m.calmer();
    m.texte(B, A, "écrit sans réseau", 5);
    m.calmer();
    let copies = m.clairs(B);
    (m.tels[B].figee, m.tels[B].reveil) = (true, None);
    m.dormir(B, 61 * MINUTE);
    assert_eq!(m.lignes(B), 3);
    assert!(m.clairs(B) < copies);
    m.tels[B].figee = false;
    m.rebrancher(B);
    m.calmer();
    assert!(!m.tels[B].arretee);
    let lus = |m: &Monde, v, w| {
        m.fil(v, w)
            .into_iter()
            .map(contenu)
            .collect::<BTreeSet<_>>()
    };
    let attendus = BTreeSet::from(["sept jours".to_owned(), "écrit sans réseau".to_owned()]);
    assert_eq!((lus(&m, A, B), lus(&m, B, A)), (attendus.clone(), attendus));
    assert_eq!(m.parler_encore(), Vec::<String>::new());
    assert_eq!(m.verifier(), Vec::<String>::new());
}

/// La pièce d'un message renvoyé reste nommée par le nouveau quand l'ancien s'efface ; après lui,
/// plus rien ne la nomme.
#[test]
fn pieces_nommees_jusqu_au_dernier_message() {
    let mut m = Monde::contacts_faits(2, 4);
    m.couper(B);
    let (ik, minuteur) = (m.ik(B), 3);
    let (sorte, mime) = (SortePiece::Image, "image/jpeg");
    let quoi = m.fichier(A, B, "photo.jpg", mime, sorte, None);
    let Neuf::Fichier { piece, .. } = quoi else {
        unreachable!()
    };
    m.dire(A, "pièce", |demande| D::Envoyer {
        demande,
        ik,
        quoi,
        minuteur,
    });
    m.calmer();
    let nommees = |m: &Monde| {
        let l = m.tels[A].index.lignes.values();
        l.filter(|x| x.1 == Some(piece)).count()
    };
    assert_eq!(nommees(&m), 1);
    m.avancer(7 * JOUR_MS + MINUTE);
    m.dire(A, "renvoyer", |demande| D::Renvoyer {
        demande,
        ik,
        id: None,
    });
    m.calmer();
    m.avancer(MINUTE);
    m.fermer_app(A);
    m.fermer_app(B);
    m.dormir(A, 2 * JOUR_MS);
    assert_eq!((nommees(&m), m.lignes(A)), (1, 1));
    m.dormir(A, 7 * JOUR_MS);
    assert_eq!((nommees(&m), m.lignes(A)), (0, 0));
}

/// La suppression pour nous deux, faite sans réseau puis suivie d'un redémarrage, part au retour.
#[test]
fn suppression_sans_reseau_part_au_retour() {
    let mut m = Monde::contacts_faits(2, 4);
    let d = m.texte(A, B, "à supprimer", 5);
    m.calmer();
    let id = m.id(A, d);
    m.voir(B, A);
    m.calmer();
    m.couper(B);
    m.calmer();
    m.agir(B, A, id, Acte::Supprimer { pour_deux: true });
    m.calmer();
    m.fermer_app(B);
    m.redemarrer(B);
    m.dormir(B, 3 * JOUR_MS);
    assert_eq!((m.lignes(B), m.lignes(A)), (0, 1));
    m.revenir(B);
    assert_eq!((m.lignes(B), m.lignes(A)), (0, 0));
    assert_eq!(m.parler_encore(), Vec::<String>::new());
}

/// Message lu puis effacé sans réseau après un redémarrage, alors que le serveur le redonne : il ne
/// revient pas.
#[test]
fn efface_sans_reseau_ne_revient_pas() {
    let mut m = Monde::contacts_faits(2, 4);
    m.texte(A, B, "avant", 1);
    m.calmer();
    let avant = m.tels[B].disque.values().next().unwrap().1.clone();
    m.texte(A, B, "une heure", 3);
    let ici = |m: &Monde| m.fil(B, A).iter().any(|l| contenu(l) == "une heure");
    while !ici(&m) {
        assert!(m.pas());
    }
    let boites = m.srv.boites.clone();
    m.calmer();
    m.voir(B, A);
    m.calmer();
    m.fermer_app(B);
    m.redemarrer(B);
    m.dormir(B, 61 * MINUTE);
    assert_eq!(m.lignes(B), 0);
    // Curseur jamais gardé, trames encore dans la boîte : « une heure » est redonné.
    m.tels[B].disque.values_mut().next().unwrap().1 = avant;
    m.srv.boites = boites;
    m.revenir(B);
    assert!(m.fil(B, A).is_empty());
}

/// Trois téléphones, trois compteurs, aucun fuseau : lu à la même seconde, effacé à la même seconde.
#[test]
fn trois_pays_effaces_a_la_meme_seconde() {
    let mut m = Monde::contacts_faits(3, 4);
    m.avancer(1000 - m.srv.maintenant % 1000);
    for w in [B, 2] {
        m.texte(A, w, "une heure", 3);
    }
    m.calmer();
    for w in [B, 2] {
        m.voir(w, A);
    }
    m.calmer();
    m.redemarrer(2);
    m.revenir(2);
    let lus = m.srv.maintenant;
    let mut fins = [None; 4];
    while fins.contains(&None) {
        m.avancer(100);
        let l = [(A, B), (A, 2), (B, A), (2, A)].map(|(v, w)| m.fil(v, w).is_empty());
        for (f, _) in fins
            .iter_mut()
            .zip(l)
            .filter(|(f, vide)| f.is_none() && *vide)
        {
            *f = Some(m.srv.maintenant);
        }
    }
    let fin = lus + 60 * MINUTE;
    assert!(
        fins.iter()
            .flatten()
            .all(|f| (fin..=fin + 1100).contains(f)),
        "{lus} {fins:?}"
    );
}

/// Un serveur qui ment ou se trompe sur l'heure. En avance une fois : pas cru. En avance avec
/// constance : il efface trop tôt, rien de plus. En retard : rien ne revient, rien ne se prolonge tant
/// que le téléphone n'a pas redémarré. Une heure juste après un redémarrage répare.
#[test]
fn serveur_menteur_sur_l_heure() {
    let mut m = Monde::contacts_faits(2, 4);
    m.texte(A, B, "une heure", 3);
    m.calmer();
    m.voir(B, A);
    m.calmer();
    m.avancer(2 * MINUTE);
    m.fermer_app(B);
    m.avancer(2 * MINUTE);
    let (x, t, h) = (&m.tels[B], m.monotone(B), m.srv.maintenant);
    let ouverture = |ancre: Vec<u8>, demarrage: &str| Ouverture {
        profil: Coffre::ouvrir(x.vus[0], None),
        prive: Coffre::ouvrir(x.vus[1], None),
        appareil: x.etat.clone().map(Zeroizing::new),
        compte: "compte-1".to_owned(),
        enregistrements: enregistrements(&x.disque),
        discussions: fils_gardes(&x.fils),
        hote: HOTE.to_owned(),
        jetons: None,
        departs: Vec::new(),
        ecarts: Vec::new(),
        telephone: Telephone::default(),
        hors_ligne: None,
        ancre: Some(Zeroizing::new(ancre)),
        demarrage: Some(demarrage.to_owned()),
    };
    let ici = x.demarrage.to_string();
    let dire = |app: &mut App, t: u64, date_ms: u64| {
        let demande = 1;
        let quand = Moment {
            t,
            date_ms: Some(date_ms),
            alea: 0,
        };
        let mut l = app.traiter(&quand, Evenement::Ouvrir { demande });
        l.extend(app.traiter(&quand, Evenement::Heure));
        let mut g = l.into_iter().filter_map(|a| match a {
            Action::Ancre { octets } => Some(octets.to_vec()),
            _ => None,
        });
        let n = app.discussions().unwrap().fil(&m.ik(A)).count();
        (n, app.heure(t).unwrap(), g.next_back())
    };
    let garde = x.ancre.clone().unwrap();
    let mois = 183 * JOUR_MS;
    // En retard de six mois : l'heure gardée reste, l'effacement est à l'heure.
    let mut app = App::nouvelle(ouverture(garde.clone(), &ici));
    let (n, heure, _) = dire(&mut app, t, h - mois);
    assert!(n == 1 && h - heure < 2000);
    assert_eq!(dire(&mut app, t + 61 * MINUTE, h - mois).0, 0);
    // En avance de six mois par erreur : pas crue sur une réponse, ni redite, ni démentie ensuite.
    let mut app = App::nouvelle(ouverture(garde.clone(), &ici));
    for (dt, date) in [
        (0, h + mois),
        (2 * MINUTE, h + mois),
        (3 * MINUTE, h + 3 * MINUTE),
        (4 * MINUTE, h - mois),
    ] {
        let (n, heure, _) = dire(&mut app, t + dt, date);
        assert!(n == 1 && h + dt - heure < 2000);
    }
    // En avance pour de bon : une autre réponse le confirme une minute après, tout part. L'heure juste
    // d'après ne la reprend pas avant un redémarrage.
    let mut app = App::nouvelle(ouverture(garde, &ici));
    dire(&mut app, t - MINUTE, h + mois - MINUTE);
    let (n, heure, g) = dire(&mut app, t, h + mois);
    assert_eq!((n, heure), (0, h + mois));
    assert_eq!(dire(&mut app, t, h).1, h + mois);
    let mut app = App::nouvelle(ouverture(g.unwrap(), "autre"));
    assert_eq!(dire(&mut app, 5, h).1, h);
}

/// Rien ne prolonge un message : téléphone redémarré, compteur qui recule, démarrage inconnu ou garde
/// d'un autre compte, l'app reste fermée jusqu'au réseau.
#[test]
fn relance_sans_reseau_heure_plus_prouvable_rien_ne_s_ouvre() {
    let mut m = Monde::contacts_faits(2, 4);
    m.texte(A, B, "sept jours", 5);
    m.calmer();
    let (x, t) = (&m.tels[B], m.monotone(B));
    let ouvrir = |t: u64, demarrage: Option<String>, compte: &str| {
        let mut app = App::nouvelle(Ouverture {
            profil: Coffre::ouvrir(x.vus[0], None),
            prive: Coffre::ouvrir(x.vus[1], None),
            appareil: x.etat.clone().map(Zeroizing::new),
            compte: compte.to_owned(),
            enregistrements: enregistrements(&x.disque),
            discussions: fils_gardes(&x.fils),
            hote: HOTE.to_owned(),
            jetons: None,
            departs: Vec::new(),
            ecarts: Vec::new(),
            telephone: Telephone::default(),
            hors_ligne: x.hors_ligne.clone().map(Zeroizing::new),
            ancre: x.ancre.clone().map(Zeroizing::new),
            demarrage,
        });
        let quand = Moment {
            t,
            date_ms: None,
            alea: 0,
        };
        let demande = 1;
        app.traiter(&quand, Evenement::Ouvrir { demande });
        let e = shhdrop_messagerie::profil::Evenement::Lu {
            requete: 1,
            resultat: Lu::Echec(Echec::HorsLigne),
        };
        let l = app.traiter(&quand, Evenement::Profil(e));
        let sans_heure = l.iter().any(|a| {
            let e = &shhdrop_messagerie::app::Erreur::SansHeure;
            matches!(a, Action::Ouverte { resultat: Err(x), .. } if x == e)
        });
        (app.discussions().is_some(), sans_heure)
    };
    let ici = || Some(x.demarrage.to_string());
    assert_eq!(ouvrir(t, ici(), "compte-1"), (true, false));
    assert_eq!(ouvrir(0, ici(), "compte-1"), (false, true));
    assert_eq!(ouvrir(t, Some("autre".into()), "compte-1"), (false, true));
    assert_eq!(ouvrir(t, None, "compte-1"), (false, true));
    assert_eq!(ouvrir(t, ici(), "compte-0"), (false, true));
}

/// Sans réseau après une relance : la copie en clair d'un message pas parti s'efface à son heure ;
/// un accusé écrit sans réseau respecte les coches « Vu » coupées.
#[test]
fn relance_sans_reseau_copies_effacees_et_vu_coupe_respecte() {
    let mut m = Monde::contacts_faits(2, 4);
    m.contact(B, "vu", |demande| C::MasquerVu { demande, oui: true });
    m.calmer();
    m.texte(A, B, "de A", 5);
    m.calmer();
    m.couper(B);
    m.calmer();
    m.texte(B, A, "une heure", 3);
    m.calmer();
    let clairs = |m: &Monde| {
        let v: Value =
            serde_json::from_slice(&m.tels[B].disque.values().next().unwrap().1).unwrap();
        let l = [&v["envois"], &v["recents"]].map(|l| l.as_array().unwrap().clone());
        let l = l
            .concat()
            .into_iter()
            .filter_map(|e| unb64u(e["clair"].as_str()?).ok());
        l.filter(|c| String::from_utf8_lossy(c).contains("une heure"))
            .count()
    };
    let avant = clairs(&m);
    m.tels[B].relancer();
    m.ouvrir(B);
    assert!(avant > 0 && clairs(&m) == avant);
    m.voir(B, A);
    m.calmer();
    // Première écriture ratée : refaite sans attendre une autre ouverture.
    m.tels[B].ecriture = 1;
    m.avancer(61 * MINUTE);
    assert_eq!((m.tels[B].ecriture, clairs(&m)), (0, 0));
    m.rebrancher(B);
    m.calmer();
    let l = m
        .fil(A, B)
        .into_iter()
        .find(|l| contenu(l) == "de A")
        .unwrap();
    assert!(l.vu.is_some() && l.vu_discret);
    m.texte(B, A, "suite", 5);
    m.calmer();
    assert_eq!(m.fil(A, B).last().map(|l| contenu(l)).unwrap(), "suite");
}

/// App relancée entre deux messages : `Date` est à la seconde, son heure peut être un peu plus tôt
/// qu'avant. Renvoyés à l'autre revenu vide, ils gardent leur ordre.
#[test]
fn ordre_garde_quand_l_heure_recule_d_une_seconde_a_la_relance() {
    let mut m = Monde::contacts_faits(2, 4);
    m.avancer(990 - m.srv.maintenant % 1000);
    m.texte(A, B, "un", 5);
    m.calmer();
    let avant = m.heure(A);
    // Téléphone redémarré : l'heure gardée ne vaut plus.
    m.tels[A].ancre = None;
    m.tuer(A);
    m.calmer();
    assert!(m.heure(A) < avant);
    m.texte(A, B, "deux", 5);
    m.calmer();
    m.revenir_vide(B);
    m.calmer();
    m.avancer(MINUTE);
    let l: Vec<String> = m.fil(B, A).into_iter().map(contenu).collect();
    assert_eq!(l, ["un", "deux"]);
}

/// A raccroche pendant que B, sorti puis revenu, attend son micro : B doit savoir pourquoi rien ne se passe.
#[test]
fn appel_fini_pendant_l_attente_du_micro_dit_a_l_ecran() {
    let mut m = Monde::contacts_faits(2, 3);
    m.appeler(A, B);
    m.calmer();
    m.decrocher(B, A);
    m.raccrocher(A, B);
    m.calmer();
    let v = m.vue(B, A);
    let dit = v.is_some_and(|v| v.erreur.is_some() || v.issue.is_some());
    assert!(dit || m.tels[B].manques > 0, "décroché, puis plus rien");
}

/// Réseau de l'un coupé quand A appelle, revenu 8 s après : B sonne, une seule fois, et décroche.
#[test]
fn appel_lance_pendant_une_coupure_sonne_au_retour() {
    for coupe in [A, B] {
        let mut m = Monde::contacts_faits(2, 18);
        m.couper(coupe);
        m.calmer();
        m.appeler(A, B);
        m.calmer();
        m.avancer(8000);
        assert!(m.tels[B].son.is_none());
        m.rebrancher(coupe);
        m.calmer();
        m.avancer(6000);
        if coupe == A {
            // Sans réseau, pas de relais : l'appel échoue tout de suite, dit à l'écran.
            assert!(m.vue(A, B).is_some_and(|v| v.erreur.is_some()));
            continue;
        }
        assert!(m.tels[B].son.is_some());
        m.decrocher(B, A);
        m.calmer();
        assert_eq!((m.etat(A, B), m.etat(B, A)), (Etat::Dans, Etat::Dans));
    }
}

/// Trames d'appel arrivées deux époques trop tard : illisibles, donc perdues, et rien d'autre ne
/// casse ; un appel fait ensuite sonne.
#[test]
fn trames_d_appel_vieilles_de_deux_epoques_perdues_sans_dommage() {
    let mut m = Monde::contacts_faits(2, 19);
    m.appeler(A, B);
    let mut vieilles = Vec::new();
    for _ in 0..200 {
        // Volatile : rang nul après la boîte.
        let est = |x: &mut (usize, Vec<u8>)| x.1[0] == 0x81 && x.1[17..25] == [0; 8];
        vieilles.extend(m.srv.courrier.extract_if(.., est));
        m.pas();
    }
    assert!(!vieilles.is_empty() && m.tels[B].son.is_none());
    m.raccrocher(A, B);
    m.calmer();
    for _ in 0..3 {
        m.avancer(70 * MINUTE);
        m.texte(A, B, "a", 5);
        m.calmer();
        m.texte(B, A, "b", 5);
        m.calmer();
    }
    let sons = m.tels[B].manques;
    m.srv.courrier.extend(vieilles);
    m.calmer();
    assert_eq!((m.tels[B].son, m.tels[B].manques), (None, sons));
    m.texte(A, B, "après", 5);
    m.calmer();
    assert_eq!(m.fil(B, A).last().map(|l| contenu(l)), Some("après".into()));
    rappel_sonne(&mut m, A, B);
}

/// B écrit pendant que A, hors ligne, nettoie pour les deux : effacé chez l'un, effacé chez l'autre.
#[test]
fn nettoyer_pour_deux_croise_avec_un_message_en_route() {
    let mut m = Monde::contacts_faits(2, 4);
    m.texte(A, B, "avant", 5);
    m.calmer();
    m.couper(A);
    m.calmer();
    let ik = m.ik(B);
    m.dire(A, "nettoyer", |demande| D::Nettoyer {
        demande,
        ik,
        pour_deux: true,
    });
    m.calmer();
    m.avancer(MINUTE);
    m.texte(B, A, "écrit après le nettoyage", 5);
    m.calmer();
    m.rebrancher(A);
    m.calmer();
    m.avancer(MINUTE);
    let chez = |m: &Monde, i, j| m.fil(i, j).into_iter().map(contenu).collect::<Vec<_>>();
    assert_eq!(chez(&m, A, B), chez(&m, B, A));
}

/// Demande effacée pour soi, refaite : l'autre voit la nouvelle et peut y répondre.
#[test]
fn c_est_bien_toi_redemande_apres_effacement_local() {
    let mut m = Monde::contacts_faits(2, 5);
    m.reconnaitre(A, B);
    m.calmer();
    let d = m.demander_preuve(A, B);
    m.calmer();
    let id = m.id(A, d);
    m.agir(A, B, id, Acte::Supprimer { pour_deux: false });
    m.calmer();
    let d = m.demander_preuve(A, B);
    m.calmer();
    let id = m.id(A, d);
    m.prouver(B, A);
    m.calmer();
    let l = m.fil(A, B).into_iter().find(|l| l.id == id).unwrap();
    let juge = matches!(
        l.corps,
        Corps::PreuvePosee {
            verdict: Some(_),
            ..
        }
    );
    let recues: Vec<_> = m.fil(B, A).iter().map(|l| l.id == id).collect();
    assert!(
        juge,
        "sans réponse ; chez B, la nouvelle demande : {recues:?}"
    );
}

/// Le délai d'une réponse ne court que boîtes à jour : coupé du réseau il attend, puis repart.
#[test]
fn c_est_bien_toi_delai_suspendu_sans_reseau() {
    let mut m = Monde::contacts_faits(2, 6);
    m.reconnaitre(A, B);
    m.calmer();
    let d = m.demander_preuve(A, B);
    m.calmer();
    let (id, ik) = (m.id(A, d), m.ik(A));
    m.ev(B, Evenement::Discussions(D::Vus { ik, ids: vec![id] }));
    m.calmer();
    let verdict = |m: &Monde| match m.fil(A, B).into_iter().find(|l| l.id == id) {
        Some(Ligne {
            corps:
                Corps::PreuvePosee {
                    limite: Some(_),
                    verdict,
                    ..
                },
            ..
        }) => *verdict,
        _ => panic!("demande absente, ou délai pas parti"),
    };
    m.avancer(MINUTE / 2);
    m.couper(A);
    m.calmer();
    m.avancer(10 * MINUTE);
    assert_eq!(verdict(&m), None);
    m.rebrancher(A);
    m.calmer();
    m.avancer(MINUTE / 2);
    assert_eq!(verdict(&m), None);
    m.avancer(MINUTE / 2);
    assert_eq!(verdict(&m), Some(preuve::Verdict::SansReponse));
}

/// L'autre efface la demande sans répondre : on peut redemander.
#[test]
fn c_est_bien_toi_effacee_par_l_autre_peut_etre_redemandee() {
    let mut m = Monde::contacts_faits(2, 6);
    m.reconnaitre(A, B);
    m.calmer();
    let d = m.demander_preuve(A, B);
    m.calmer();
    let id = m.id(A, d);
    m.agir(B, A, id, Acte::Supprimer { pour_deux: true });
    m.calmer();
    m.avancer(10 * MINUTE);
    let d = m.demander_preuve(A, B);
    m.calmer();
    let refus = matches!(&m.tels[A].rendus[&d], Rendu::Dit(Err(_)));
    assert!(!refus, "nouvelle demande refusée");
}

/// « Ça a coupé » : B raccroche et rappelle avant que la fin de A lui revienne.
#[test]
fn raccrocher_puis_rappeler_aussitot_l_autre_sonne() {
    let mut m = Monde::contacts_faits(2, 7);
    en_appel(&mut m, A, B);
    m.raccrocher(B, A);
    rappel_sonne(&mut m, B, A);
}

/// App tuée à chaque pas d'un « Nettoyer pour nous deux » : ce qui est écrit après la relance reste.
#[test]
fn nettoyer_app_tuee_a_chaque_pas_le_message_suivant_reste() {
    let mut perdus = Vec::new();
    for pas in (0..40).filter(|p| essaye(*p)) {
        let mut m = Monde::contacts_faits(2, 8);
        m.texte(A, B, "avant", 5);
        m.calmer();
        let ik = m.ik(B);
        m.dire(A, "nettoyer", |demande| D::Nettoyer {
            demande,
            ik,
            pour_deux: true,
        });
        for _ in 0..pas {
            m.pas();
        }
        m.tuer(A);
        m.fil(A, B).is_empty().then(|| m.texte(A, B, "après", 5));
        m.calmer();
        m.avancer(MINUTE);
        let l = |m: &Monde, i, j| m.fil(i, j).into_iter().map(contenu).collect::<Vec<_>>();
        if l(&m, A, B) != l(&m, B, A) {
            perdus.push((pas, l(&m, A, B), l(&m, B, A)));
        }
    }
    assert!(perdus.is_empty(), "{perdus:?}");
}

/// Bloquer, débloquer, redemander, accepter, avec à chaque fois une panne à un pas différent :
/// une fois les gestes refaits, la conversation marche des deux côtés, appel compris.
#[test]
fn bloquer_debloquer_redemander_avec_une_panne_a_chaque_pas() {
    let mut rates = Vec::new();
    for genre in 0..4 {
        for quand in 1..9u32 {
            for qui in [A, B] {
                if !essaye(genre * 16 + quand as usize * 2 + qui) {
                    continue;
                }
                let mut m = Monde::contacts_faits(2, 9);
                m.texte(A, B, "avant", 5);
                m.calmer();
                let panne = |m: &mut Monde| match genre {
                    0 => m.tels[qui].http = quand,
                    1 => m.tels[qui].ecriture = quand,
                    2 => m.tels[qui].coffre = quand,
                    _ => {
                        for _ in 0..quand * 2 {
                            m.pas();
                        }
                        m.tuer(qui);
                    }
                };
                m.bloquer(A, B);
                panne(&mut m);
                m.retour_au_calme();
                for _ in 0..2 {
                    m.debloquer(A, B);
                    m.calmer();
                }
                for tour in 0..4 {
                    if m.lies(A, B) && m.lies(B, A) {
                        break;
                    }
                    let (de, vers) = if tour % 2 == 0 { (A, B) } else { (B, A) };
                    m.chercher(de, vers);
                    m.calmer();
                    m.demander(de, true);
                    if tour == 0 {
                        panne(&mut m);
                    }
                    m.retour_au_calme();
                    m.relever(vers);
                    m.calmer();
                    if let Some(n) = m.tels[vers].relevees.last().map(|d| d.n) {
                        m.contact(vers, "accepter", |demande| C::Accepter { demande, n });
                        if tour == 0 {
                            panne(&mut m);
                        }
                    }
                    m.retour_au_calme();
                }
                m.texte(A, B, "aller", 5);
                m.calmer();
                m.texte(B, A, "retour", 5);
                m.calmer();
                let mut e = m.verifier();
                for (i, j) in [(A, B), (B, A)] {
                    let vus: Vec<_> = m.fil(i, j).into_iter().map(contenu).collect();
                    if !m.lies(i, j) || !vus.ends_with(&["aller".into(), "retour".into()]) {
                        e.push(format!("{i}→{j} lié {} {vus:?}", m.lies(i, j)));
                    }
                }
                if !e.is_empty() {
                    rates.push(format!("genre {genre} quand {quand} qui {qui} : {e:?}"));
                }
            }
        }
    }
    assert!(rates.is_empty(), "{rates:#?}");
}

/// JPEG de `taille` octets.
fn vignette(n: u8, taille: usize) -> Vec<u8> {
    let corps = vec![n; taille - 8];
    [&[0xFF, 0xD8, 0xFF, 0xDA, 0, 2][..], &corps, &[0xFF, 0xD9]].concat()
}

impl Monde {
    /// Photo de l'identité `v` changée, ou retirée.
    fn changer_photo(&mut self, v: usize, vignette: Option<Vec<u8>>) {
        let photo = vignette.map(|vignette| profil::Photo {
            photo: vignette.clone(),
            vignette,
        });
        let quoi = match self.voix[v].id {
            None => profil::Changement::Photo(photo),
            Some(id) => profil::Changement::PhotoAjoutee(id, photo),
        };
        let tel = self.tel(v);
        let demande = self.numero(tel, "photo");
        let e = profil::Evenement::Changer { demande, quoi };
        self.ev(tel, Evenement::Profil(e));
    }

    fn poser_photo(&mut self, v: usize, vignette: Option<Vec<u8>>) {
        self.changer_photo(v, vignette);
        self.calmer();
    }

    /// Photo de `w` chez `v`.
    fn vue_de(&self, v: usize, w: usize) -> Option<Vec<u8>> {
        let d = self.discussions(v).unwrap();
        d.vignette(&self.ik(w)).map(<[u8]>::to_vec)
    }
}

/// Chaque identité dit son propre mois, une jetable aucun.
#[test]
fn age_d_une_identite_ajoutee() {
    for (jours, dit) in [(0, true), (7, false)] {
        let mut m = Monde::nouveau(2, 9);
        m.creer_identite_de(A, jours);
        m.calmer();
        m.rattacher();
        let v = m.voix.len() - 1;
        m.lier(v, B);
        let mois = |v: usize, w: usize| m.au_coffre(v, w).unwrap().mois();
        assert!(mois(v, B).is_some());
        assert_eq!(mois(B, v), mois(v, B).filter(|_| dit));
    }
}

/// D42-253 : la photo se voit dans la demande, l'acceptation rend celle de l'autre, un changement
/// et un retrait suivent, un téléphone neuf la retrouve.
#[test]
fn photo_dans_la_demande_puis_chez_les_contacts() {
    let mut m = Monde::nouveau(2, 9);
    let [de_a, de_b] = [1, 2].map(|n| vignette(n, VIGNETTE_MAX));
    m.poser_photo(A, Some(de_a.clone()));
    m.poser_photo(B, Some(de_b.clone()));
    m.chercher(A, B);
    m.calmer();
    m.demander(A, false);
    m.calmer();
    m.relever(B);
    m.calmer();
    let r = m.tels[B].relevees[0].clone();
    assert!(r.vignette.as_ref() == Some(&de_a));
    // A est éteinte : B a déjà sa photo par la demande.
    m.fermer_app(A);
    m.contact(B, "accepter", |demande| C::Accepter { demande, n: r.n });
    m.calmer();
    assert!(m.vue_de(B, A) == Some(de_a.clone()));
    m.revenir(A);
    assert!(m.vue_de(A, B) == Some(de_b.clone()));

    let neuve = vignette(3, 5_000);
    m.poser_photo(A, Some(neuve.clone()));
    assert!(m.vue_de(B, A) == Some(neuve.clone()));
    m.poser_photo(B, None);
    assert!(m.vue_de(A, B).is_none());
    // Rien n'est redéposé à chaque ouverture.
    let depots = |m: &Monde| m.srv.boites.values().map(|b| b.depots.len()).sum::<usize>();
    let avant = depots(&m);
    for i in [A, B] {
        m.tuer(i);
        m.revenir(i);
        m.avancer(2 * 60_000);
    }
    assert_eq!(depots(&m), avant);

    m.poser_photo(B, Some(de_b.clone()));
    m.revenir_vide(A);
    m.revenir(A);
    m.avancer(2 * 60_000);
    assert!(m.vue_de(A, B) == Some(de_b) && m.vue_de(B, A) == Some(neuve));
}

/// Une panne à chaque pas d'un changement de photo : l'autre finit par avoir la dernière.
#[test]
fn photo_changee_avec_une_panne_a_chaque_pas() {
    for genre in 0..4 {
        for quand in 1..8 {
            let mut m = Monde::contacts_faits(2, 9);
            m.poser_photo(A, Some(vignette(1, 3_000)));
            match genre {
                0 => m.tels[A].http = quand,
                1 => m.tels[A].ecriture = quand,
                2 => m.tels[B].ecriture = quand,
                _ => {}
            }
            let neuve = Some(vignette(2, 7_000));
            m.changer_photo(A, neuve.clone());
            if genre == 3 {
                for _ in 0..quand * 2 {
                    m.pas();
                }
                m.tuer(A);
            }
            m.calmer();
            for i in [A, B] {
                (m.tels[i].http, m.tels[i].ecriture) = (0, 0);
                m.revenir(i);
            }
            m.avancer(2 * 60_000);
            let gardee = m.tels[A].m.profil().unwrap().vignette.clone();
            assert!(gardee == neuve || genre == 3, "{genre} {quand}");
            assert!(m.vue_de(B, A) == gardee, "{genre} {quand}");
        }
    }
}

/// D42-253 : chaque identité ne montre que sa photo ; sans photo, rien ne part.
#[test]
fn photo_d_une_identite_jamais_celle_d_une_autre() {
    let mut m = Monde::deux_identites(9);
    let ajoutee = (0..4).find(|v| m.tel(*v) == A && m.voix[*v].id.is_some());
    let ajoutee = ajoutee.unwrap();
    let premiere = (0..4).find(|v| m.tel(*v) == A && m.voix[*v].id.is_none());
    let premiere = premiere.unwrap();
    let autres = |m: &Monde| (0..4).filter(|v| m.tel(*v) == B).collect::<Vec<_>>();
    let (v1, v2) = (vignette(1, 4_000), vignette(2, 4_000));
    m.poser_photo(premiere, Some(v1.clone()));
    for w in autres(&m) {
        assert!(m.vue_de(w, premiere) == Some(v1.clone()));
        assert!(m.vue_de(w, ajoutee).is_none());
    }
    m.poser_photo(ajoutee, Some(v2.clone()));
    for w in autres(&m) {
        assert!(m.vue_de(w, premiere) == Some(v1.clone()));
        assert!(m.vue_de(w, ajoutee) == Some(v2.clone()));
    }
}

/// Chacun a demandé l'autre, les deux acceptent à la fois et s'écrivent sans attendre, une panne à
/// chaque pas chez l'un des deux : une conversation, la même, et chaque message une fois.
#[test]
fn demandes_croisees_acceptees_ensemble_avec_une_panne_a_chaque_pas() {
    let mut rates = Vec::new();
    for genre in 0..5 {
        for quand in 1..12u32 {
            for qui in [A, B] {
                if !essaye(genre * 24 + quand as usize * 2 + qui) {
                    continue;
                }
                let mut m = Monde::nouveau(2, 9);
                for (i, j) in [(A, B), (B, A)] {
                    m.chercher(i, j);
                }
                m.calmer();
                for i in [A, B] {
                    m.demander(i, false);
                }
                m.calmer();
                for i in [A, B] {
                    m.relever(i);
                }
                m.calmer();
                let n = [A, B].map(|i| m.tels[i].relevees[0].n);
                for i in [A, B] {
                    m.contact(i, "accepter", |demande| C::Accepter { demande, n: n[i] });
                }
                match genre {
                    0 => m.tels[qui].http = quand,
                    1 => m.tels[qui].ecriture = quand,
                    2 => m.tels[qui].coffre = quand,
                    3 => {
                        for _ in 0..quand * 2 {
                            m.pas();
                        }
                        m.tuer(qui);
                    }
                    _ => {
                        for _ in 0..quand * 2 {
                            m.pas();
                        }
                        m.couper(qui);
                    }
                }
                let mut ecrits = [0; 2];
                for tour in 0..12 {
                    for _ in 0..tour {
                        m.pas();
                    }
                    for (i, j) in [(A, B), (B, A)] {
                        if m.lies(i, j) {
                            m.t += 1;
                            m.srv.maintenant += 1;
                            m.texte(i, j, &format!("{i} {}", ecrits[i]), 5);
                            ecrits[i] += 1;
                        }
                    }
                }
                m.retour_au_calme();
                m.avancer(5 * MINUTE);
                // Deux boîtes : l'ordre de ces quelques secondes peut différer (limite, README).
                let mut e = m.verifier();
                e.retain(|x| !x.contains("ordre différent"));
                for (i, j) in [(A, B), (B, A)] {
                    let l = m.fil(i, j).into_iter().filter(|l| !l.moi);
                    let mut l: Vec<_> = l.map(contenu).collect();
                    let mut attendus: Vec<_> = (0..ecrits[j]).map(|x| format!("{j} {x}")).collect();
                    l.sort();
                    attendus.sort();
                    if !m.lies(i, j) || l != attendus {
                        e.push(format!("{i} a lu {l:?} sur {}", ecrits[j]));
                    }
                    // Un seul a pu accepter : la demande de l'autre reste écoutée 29 jours.
                    let l = m.tels[i].disque.values();
                    let l = l.map(|x| serde_json::from_slice::<Value>(&x.1).unwrap());
                    let n = l.filter(|x| x["accepte"] == true).count();
                    if n != 1 {
                        e.push(format!("{i} garde {n} conversations"));
                    }
                }
                e.extend(m.parler_encore());
                if !e.is_empty() {
                    rates.push(format!("genre {genre} quand {quand} qui {qui} : {e:?}"));
                }
            }
        }
    }
    assert!(rates.is_empty(), "{rates:#?}");
}

/// Hors ligne : j'écris, je réagis à mon message, je le modifie ; l'autre voit tout.
#[test]
fn reaction_gardee_quand_le_message_est_modifie_hors_ligne() {
    let mut m = Monde::contacts_faits(2, 10);
    m.couper(A);
    m.calmer();
    let d = m.texte(A, B, "un", 5);
    m.calmer();
    let id = m.id(A, d);
    m.agir(A, B, id, Acte::Reagir("👍".into()));
    m.calmer();
    m.agir(A, B, id, Acte::Modifier(Zeroizing::new("deux".into())));
    m.calmer();
    m.rebrancher(A);
    m.calmer();
    m.avancer(MINUTE);
    let (ici, la) = (m.fil(A, B)[0], m.fil(B, A)[0]);
    assert_eq!(contenu(ici), contenu(la));
    assert_eq!(
        ici.ma_reaction, la.sa_reaction,
        "réaction perdue chez l'autre"
    );
}

/// Ajout par QR, avec une panne à chaque pas chez l'un puis l'autre ; refait si besoin.
/// Modification et réaction faites hors ligne, cinq heures et des changements
/// de clés avant de partir : elles arrivent, puisque leurs messages existent encore. Aucune copie n'en reste ensuite.
#[test]
fn gestes_faits_hors_ligne_arrivent_des_heures_plus_tard() {
    let mut m = Monde::contacts_faits(2, 8);
    let d = m.texte(A, B, "avant", 3);
    let e = m.texte(B, A, "à moi", 3);
    m.calmer();
    let (a_moi, a_lui) = (m.id(A, d), m.id(B, e));
    m.couper(A);
    m.calmer();
    m.agir(A, B, a_moi, Acte::Modifier(Zeroizing::new("après".into())));
    m.agir(A, B, a_lui, Acte::Reagir("👍".into()));
    m.calmer();
    for n in 0..5 {
        m.texte(B, A, &format!("heure {n}"), 5);
        m.calmer();
        m.avancer(61 * MINUTE);
    }
    m.rebrancher(A);
    m.calmer();
    m.avancer(2 * MINUTE);
    let l = m.fil(B, A);
    let l = |id| *l.iter().find(|l| l.id == id).unwrap();
    assert_eq!(contenu(l(a_moi)), "après");
    assert_eq!(l(a_lui).sa_reaction.as_deref(), Some("👍"));
    // Lus, ils s'en vont une heure après ; les copies gardées pour un renvoi avec eux.
    m.voir(A, B);
    m.voir(B, A);
    m.calmer();
    m.avancer(61 * MINUTE);
    let etat: Value = serde_json::from_slice(&m.tels[A].disque.values().next().unwrap().1).unwrap();
    for e in [&etat["envois"], &etat["recents"]]
        .into_iter()
        .flat_map(|l| l.as_array().unwrap())
    {
        let clair = unb64u(e["clair"].as_str().unwrap_or_default()).unwrap();
        let clair = String::from_utf8(clair).unwrap();
        assert!(
            !clair.contains("modif") && !clair.contains("reaction"),
            "{clair}"
        );
    }
}

#[test]
fn qr_avec_une_panne_a_chaque_pas() {
    let mut rates = Vec::new();
    for genre in 0..4 {
        for quand in 1..9u32 {
            for qui in [A, B] {
                if !essaye(genre * 16 + quand as usize * 2 + qui) {
                    continue;
                }
                let mut m = Monde::nouveau(2, 11);
                for tour in 0..3 {
                    if m.lies(A, B) && m.lies(B, A) {
                        break;
                    }
                    let d = m.contact(A, "qr", |demande| C::AfficherQr { demande });
                    m.calmer();
                    let Some(Rendu::Qr(Some(qr))) = m.tels[A].rendus.remove(&d) else {
                        continue;
                    };
                    let texte = Zeroizing::new(qr);
                    m.contact(B, "chercher", |demande| C::ChercherQr { demande, texte });
                    m.calmer();
                    m.demander(B, false);
                    if tour == 0 {
                        match genre {
                            0 => m.tels[qui].http = quand,
                            1 => m.tels[qui].ecriture = quand,
                            2 => m.tels[qui].coffre = quand,
                            _ => {
                                for _ in 0..quand * 2 {
                                    m.pas();
                                }
                                m.tuer(qui);
                            }
                        }
                    }
                    m.calmer();
                    m.relever(A);
                    m.calmer();
                    if let Some(n) = m.tels[A].relevees.last().map(|d| d.n) {
                        m.contact(A, "accepter", |demande| C::Accepter { demande, n });
                    }
                    m.retour_au_calme();
                }
                m.texte(A, B, "aller", 5);
                m.calmer();
                m.texte(B, A, "retour", 5);
                m.calmer();
                let mut e = m.verifier();
                for (i, j) in [(A, B), (B, A)] {
                    let vus: Vec<_> = m.fil(i, j).into_iter().map(contenu).collect();
                    if !m.lies(i, j) || vus != ["aller", "retour"] {
                        e.push(format!("{i}→{j} lié {} {vus:?}", m.lies(i, j)));
                    }
                }
                if !e.is_empty() {
                    rates.push(format!("genre {genre} quand {quand} qui {qui} : {e:?}"));
                }
            }
        }
    }
    assert!(rates.is_empty(), "{rates:#?}");
}

/// Deux écritures en route, la première rate, l'app meurt : ce qui est parti chez l'autre reste
/// chez moi.
#[test]
fn ecriture_ratee_puis_app_tuee_message_parti_garde_chez_moi() {
    let mut m = Monde::contacts_faits(2, 13);
    m.tels[A].ecriture = 1;
    m.texte(A, B, "un", 5);
    m.texte(A, B, "deux", 5);
    m.calmer();
    m.tuer(A);
    m.avancer(MINUTE);
    let chez = |m: &Monde, i, j| m.fil(i, j).into_iter().map(contenu).collect::<Vec<_>>();
    assert_eq!(chez(&m, A, B), chez(&m, B, A));
}

/// A épingle un message, puis un autre que B vient d'effacer : B ne garde pas l'ancienne épingle.
#[test]
fn epingle_changee_croisee_avec_un_effacement() {
    let mut m = Monde::contacts_faits(2, 14);
    let un = m.texte(A, B, "un", 5);
    m.calmer();
    let deux = m.texte(A, B, "deux", 5);
    m.calmer();
    let (un, deux) = (m.id(A, un), m.id(A, deux));
    m.agir(A, B, un, Acte::Epingler(true));
    m.calmer();
    m.couper(B);
    m.calmer();
    m.agir(B, A, deux, Acte::Supprimer { pour_deux: true });
    m.agir(A, B, deux, Acte::Epingler(true));
    m.calmer();
    m.rebrancher(B);
    m.calmer();
    m.avancer(MINUTE);
    let chez_a = m.tels[A]
        .m
        .discussions()
        .unwrap()
        .epingle(&m.ik(B))
        .map(contenu);
    let chez_b = m.tels[B].m.discussions().unwrap().epingle_autre(&m.ik(A));
    assert_eq!(chez_a, chez_b.map(contenu));
}

/// A épingle un autre message, puis le supprime avant que l'épingle soit partie : même règle.
#[test]
fn epingle_changee_puis_message_supprime_aussitot() {
    let mut m = Monde::contacts_faits(2, 14);
    let un = m.texte(A, B, "un", 5);
    let deux = m.texte(A, B, "deux", 5);
    m.calmer();
    let (un, deux) = (m.id(A, un), m.id(A, deux));
    m.agir(A, B, un, Acte::Epingler(true));
    m.calmer();
    m.agir(A, B, deux, Acte::Epingler(true));
    m.agir(A, B, deux, Acte::Supprimer { pour_deux: true });
    m.calmer();
    let d = |i: usize| m.tels[i].m.discussions().unwrap();
    assert!(d(A).epingle(&m.ik(B)).is_none());
    assert!(
        d(B).epingle_autre(&m.ik(A)).is_none(),
        "ancienne épingle gardée"
    );
}

/// A et B hors ligne plus d'une heure, revenus en même temps : le Commit de B passe avant le message
/// de A, écrit deux époques plus tôt ; B le jette. L'ordre des trames est tiré : 5 essais.
#[test]
fn message_ecrit_hors_ligne_recu_quand_l_autre_revient_en_meme_temps() {
    let mut perdus = Vec::new();
    for g in 0..5 {
        let mut m = Monde::contacts_faits(2, 100 + g);
        let d = m.texte(A, B, "un", 5);
        m.calmer();
        let id = m.id(A, d);
        m.couper(A);
        m.calmer();
        m.avancer(70 * MINUTE);
        m.agir(B, A, id, Acte::Reagir("👍".into()));
        m.calmer();
        let d = m.texte(A, B, "deux", 5);
        m.calmer();
        let id = m.id(A, d);
        m.couper(B);
        m.calmer();
        m.avancer(70 * MINUTE);
        m.retour_au_calme();
        m.avancer(300 * MINUTE);
        if !m.fil(B, A).iter().any(|l| l.id == id) {
            let l = m.fil(A, B).into_iter().find(|l| l.id == id);
            perdus.push((g, l.map(dite)));
        }
    }
    assert!(perdus.is_empty(), "jamais reçus : {perdus:#?}");
}

/// Trois messages, une réaction, une modification et un effacement, une écriture ratée puis l'app
/// tuée, à chaque fois ailleurs : les deux gardent la même chose.
#[test]
fn chaque_ecriture_coupee_les_deux_fils_restent_pareils() {
    let mut ecarts = Vec::new();
    for quand in 0..10 {
        for (k, pas) in [0, 1, 2, 3, 5, 8, 13, 21, 34].into_iter().enumerate() {
            if !essaye(quand as usize * 9 + k) {
                continue;
            }
            let mut m = Monde::contacts_faits(2, 15);
            m.texte(A, B, "zéro", 5);
            m.calmer();
            m.tels[A].ecriture = quand;
            for x in ["un", "deux", "trois"] {
                m.texte(A, B, x, 5);
            }
            let id = |m: &Monde, k: usize| m.fil(A, B)[k].id;
            let (zero, deux, trois) = (id(&m, 0), id(&m, 2), id(&m, 3));
            m.agir(A, B, zero, Acte::Reagir("👍".into()));
            m.pas();
            m.agir(
                A,
                B,
                deux,
                Acte::Modifier(Zeroizing::new("deux bis".into())),
            );
            m.agir(A, B, trois, Acte::Supprimer { pour_deux: true });
            for _ in 0..pas {
                m.pas();
            }
            m.tuer(A);
            m.retour_au_calme();
            let vu = |l: &Ligne, r: &Option<String>| (contenu(l), r.clone());
            let ici: Vec<_> = m.fil(A, B).iter().map(|l| vu(l, &l.ma_reaction)).collect();
            let la: Vec<_> = m.fil(B, A).iter().map(|l| vu(l, &l.sa_reaction)).collect();
            if ici != la {
                ecarts.push((quand, pas, ici, la));
            }
        }
    }
    assert!(ecarts.is_empty(), "{ecarts:#?}");
}

/// Refusé par le serveur : pas parti, dit ; « Renvoyer », même deux fois, ne le dit à l'autre qu'une fois.
#[test]
fn refuse_par_le_serveur_puis_renvoye_sans_doublon() {
    let mut m = Monde::contacts_faits(2, 16);
    m.texte(A, B, "zéro", 5);
    m.calmer();
    m.srv.depot_refuse = Some(TRAME);
    m.texte(A, B, "un", 5);
    m.calmer();
    assert_eq!(m.fil(A, B)[1].etat, Suite::Echec);
    assert_eq!(m.fil(B, A).len(), 1);
    let (ik, id) = (m.ik(B), Some(m.fil(A, B)[1].id));
    for _ in 0..2 {
        m.dire(A, "renvoyer", |demande| D::Renvoyer { demande, ik, id });
    }
    m.calmer();
    for l in [m.fil(A, B), m.fil(B, A)] {
        assert_eq!(
            l.into_iter().map(contenu).collect::<Vec<_>>(),
            ["zéro", "un"]
        );
    }
    assert!(matches!(m.fil(A, B)[1].etat, Suite::Confie(_)));
}

/// Boîte pleine pendant deux heures, l'autre reste actif : le message arrive, une seule fois.
#[test]
fn boite_pleine_puis_videe_le_message_arrive() {
    let mut m = Monde::contacts_faits(2, 16);
    let refuser = |m: &mut Monde| m.srv.depot_refuse = Some(BOITE_PLEINE);
    refuser(&mut m);
    let d = m.texte(A, B, "un", 5);
    m.texte(A, B, "deux", 5);
    m.calmer();
    let id = m.id(A, d);
    let Suite::Confie(envoi) = m.fil(A, B)[0].etat else {
        panic!("pas confié");
    };
    for _ in 0..12 {
        refuser(&mut m);
        m.avancer(10 * MINUTE);
        m.texte(B, A, "là ?", 5);
        m.calmer();
    }
    m.srv.depot_refuse = None;
    m.avancer(3 * 60 * MINUTE);
    let recus = m.fil(B, A).into_iter().filter(|l| !l.moi);
    let recus: Vec<_> = recus.map(contenu).collect();
    let c = m.tels[A].m.contacts().unwrap().conversations().unwrap();
    let remise = c.remise(&envoi, m.heure(A));
    assert_eq!(recus, ["un", "deux"], "{id:02x?} {remise:?}");
}

/// Déconnecté pendant un envoi ou un appel, à chaque pas, puis revenu : rien ne reste ouvert, les
/// deux se parlent et s'appellent de nouveau.
#[test]
fn se_deconnecter_a_chaque_pas_puis_revenir() {
    let mut rates = Vec::new();
    for pas in 0..24 {
        for appel in [false, true] {
            if !essaye(pas * 2 + usize::from(appel)) {
                continue;
            }
            let mut m = Monde::contacts_faits(2, 17);
            m.texte(B, A, "avant", 5);
            m.calmer();
            if appel {
                m.appeler(B, A);
                m.calmer();
                m.decrocher(A, B);
            } else {
                m.texte(A, B, "pendant", 5);
            }
            for _ in 0..pas {
                m.pas();
            }
            m.deconnecter(A);
            m.retour_au_calme();
            m.texte(B, A, "retour", 5);
            m.texte(A, B, "aller", 5);
            m.calmer();
            let dernier = |m: &Monde, i, j| {
                let l = m.fil(i, j).into_iter().filter(|l| !l.moi);
                l.map(contenu).rfind(|x| !x.is_empty())
            };
            let recus = (dernier(&m, A, B), dernier(&m, B, A));
            if recus != (Some("retour".into()), Some("aller".into())) {
                rates.push(format!("pas {pas} appel {appel} : {recus:?}"));
                continue;
            }
            rappel_sonne(&mut m, B, A);
        }
    }
    assert!(rates.is_empty(), "{rates:#?}");
}

/// Déconnecté hors ligne ; l'autre écrit pendant son absence : tout l'attend à son retour.
#[test]
fn se_deconnecter_hors_ligne_les_messages_de_l_absence_arrivent_au_retour() {
    for pas in [0, 1, 2, 5, 40] {
        let mut m = Monde::contacts_faits(2, 18);
        m.couper(A);
        m.deconnecter(A);
        m.texte(B, A, "un", 5);
        for _ in 0..pas {
            m.pas();
        }
        m.texte(B, A, "deux", 5);
        m.retour_au_calme();
        let l = m.fil(A, B).into_iter().filter(|l| !l.moi);
        let l: Vec<String> = l.map(contenu).filter(|x| !x.is_empty()).collect();
        assert_eq!(l, ["un", "deux"], "pas {pas}");
    }
}

/// L'ouverture du compte échoue (réponse perdue) : une identité ajoutée ne s'ouvre pas avant lui,
/// sans quoi ses messages n'auraient pas de discussion où arriver.
#[test]
fn identite_jamais_ouverte_avant_le_compte() {
    let mut m = Monde::deux_identites(5);
    m.tels[A].http = 1;
    m.tuer(A);
    assert!(!m.tels[A].ouvert);
    m.rebrancher(A);
    m.calmer();
    m.texte(B, 2, "au vélo", 5);
    m.retour_au_calme();
    let l: Vec<_> = m.fil(2, B).into_iter().map(contenu).collect();
    assert!(l.contains(&"au vélo".to_owned()), "{l:?}");
}

/// L'autre a écrit pendant des heures, téléphone éteint : ses clés ont changé deux fois. L'identité
/// supprimée au retour, pas encore ouverte ou à peine reconnectée, relit d'abord.
#[test]
fn identite_supprimee_apres_deux_changements_de_cles_l_autre_l_apprend() {
    for ouverte in [false, true] {
        let mut m = Monde::deux_identites(4);
        let v = (0..4).find(|v| m.tel(*v) == A && m.voix[*v].id.is_some());
        let (v, w) = (v.unwrap(), B);
        if ouverte {
            m.couper(A);
            m.calmer();
        } else {
            m.tels[A].relancer();
            for n in [A, 101, 102] {
                m.srv.lacher(n);
            }
        }
        for n in 0..5 {
            m.texte(w, v, &format!("message {n}"), 5);
            m.calmer();
            m.avancer(61 * MINUTE);
        }
        assert!(m.lies(w, v));
        if ouverte {
            m.tels[A].reseau = true;
            m.ev(A, Evenement::ReseauRevenu);
        } else {
            m.ouvrir(A);
        }
        m.supprimer_identite(v);
        m.calmer();
        assert!(m.tels[A].attendues.is_empty() && !m.la(v));
        m.avancer(MINUTE);
        assert!(!m.lies(w, v), "ouverte : {ouverte}");
    }
}

/// Une identité supprimée à chaque pas d'un envoi ou d'un appel, l'app tuée ou non juste après : rien
/// ne reste ouvert, sa conversation finit des deux côtés, la première identité parle encore.
#[test]
fn identite_supprimee_a_chaque_pas() {
    for pas in 0..24 {
        for cas in 0..4 {
            if !essaye(pas * 4 + cas) {
                continue;
            }
            let (appel, tue) = (cas % 2 == 1, cas / 2 == 1);
            let mut m = Monde::deux_identites(19);
            if appel {
                m.appeler(B, 2);
                m.calmer();
                m.decrocher(2, B);
            } else {
                m.texte(2, B, "aller", 5);
                m.texte(B, 2, "retour", 5);
            }
            for _ in 0..pas {
                m.pas();
            }
            m.supprimer_identite(2);
            if tue {
                for _ in 0..pas % 5 {
                    m.pas();
                }
                m.tuer(A);
            }
            m.retour_au_calme();
            if !m.la(2) {
                assert!(!m.lies(2, B) && !m.lies(B, 2), "pas {pas} cas {cas}");
                // Chez le contact, rien ne part d'un coup (D42-249).
                let garde = m.fil(B, 2).into_iter().any(|l| contenu(l) == "retour");
                assert!(appel || garde, "pas {pas} cas {cas}");
                let vide = |x: &Ajout| {
                    let garde = x.etat.is_some() || x.note.is_some();
                    !garde && x.disque.is_empty() && x.fils.is_empty()
                };
                assert!(m.tels[A].ajouts.values().all(vide), "rien ne reste d'elle");
            }
            assert_eq!(m.verifier(), Vec::<String>::new(), "pas {pas} cas {cas}");
            rappel_sonne(&mut m, B, A);
        }
    }
}

/// Chacun a écrit à chacun, une fois lu, une fois non.
fn ecrits(m: &mut Monde) {
    for (v, w) in m.paires() {
        m.texte(v, w, &format!("lu de {v}"), 5);
        m.calmer();
        m.voir(w, v);
        m.texte(v, w, &format!("pas lu de {v}"), 5);
        m.calmer();
    }
}

fn les_miens(m: &Monde, v: usize, w: usize) -> usize {
    m.fil(v, w).iter().filter(|l| l.moi).count()
}

/// Compte supprimé (D42-236), app tuée ou écriture ratée à chaque pas : ses messages s'effacent chez
/// tous ses contacts, de toutes ses identités ; les leurs restent, et ils parlent encore entre eux.
#[test]
fn compte_supprime_a_chaque_pas() {
    for pas in 0..60 {
        for cas in 0..3 {
            if !essaye(pas * 3 + cas) {
                continue;
            }
            let nom = format!("pas {pas} cas {cas}");
            let mut m = Monde::deux_identites(23);
            ecrits(&mut m);
            m.supprimer_compte(A);
            if cas == 2 {
                m.tels[A].ecriture = pas as u32 % 8 + 1;
            }
            for _ in 0..pas {
                m.pas();
            }
            match cas {
                0 => m.supprimer_compte(A),
                1 => {
                    m.couper(A);
                    m.calmer();
                    m.avancer(3 * MINUTE);
                    m.tels[A].reseau = true;
                    m.ev(A, Evenement::ReseauRevenu);
                }
                _ => {}
            }
            m.calmer();
            m.avancer(5 * MINUTE);
            m.verifier_parti(A, &nom);
            for (v, w) in m.paires().into_iter().filter(|(v, _)| m.tel(*v) == B) {
                assert_eq!(les_miens(&m, v, w), 2, "{nom}");
            }
        }
    }
}

/// Connexion coupée une fois pendant la suppression, sans que le téléphone le dise : effacé chez l'autre en quelques
/// secondes, tant que l'app est encore là.
#[test]
fn compte_supprime_coupure_breve() {
    for pas in 0..30 {
        let mut m = Monde::contacts_faits(2, 23);
        ecrits(&mut m);
        m.supprimer_compte(A);
        for _ in 0..pas {
            m.pas();
        }
        m.couper(A);
        m.tels[A].reseau = true;
        m.calmer();
        m.avancer(20_000);
        m.verifier_parti(A, &format!("pas {pas}"));
    }
}

/// Contact éteint au moment du départ : effacé à son retour, même deux changements de clés plus loin
/// pour celui qui part ; un tiers n'y perd rien.
#[test]
fn compte_supprime_efface_au_retour_du_contact() {
    let mut m = Monde::contacts_faits(3, 5);
    const C3: usize = 2;
    m.couper(A);
    m.calmer();
    for n in 0..5 {
        m.texte(B, A, &format!("message {n}"), 5);
        m.calmer();
        m.avancer(61 * MINUTE);
    }
    m.texte(B, C3, "entre nous", 5);
    m.calmer();
    m.fermer_app(B);
    m.tels[A].reseau = true;
    m.supprimer_compte(A);
    m.calmer();
    m.avancer(MINUTE);
    m.revenir(B);
    m.avancer(MINUTE);
    m.verifier_parti(A, "retour");
    assert_eq!(les_miens(&m, B, A), 5);
    assert!(m.lies(B, C3) && m.lies(C3, B));
    assert_eq!(m.fil(C3, B).len(), 1);
}

/// Compte supprimé à l'échéance, téléphone éteint depuis plus de 24 h : rallumé, il envoie l'ordre, sous
/// les clés que ses contacts ont changées entre-temps.
#[test]
fn compte_supprime_telephone_eteint_puis_rallume() {
    let mut m = Monde::deux_identites(7);
    ecrits(&mut m);
    m.fermer_app(A);
    for n in 0..26 {
        for (v, w) in m.paires() {
            if m.tel(v) == B {
                m.texte(v, w, &format!("heure {n}"), 5);
            }
        }
        m.calmer();
        m.avancer(61 * MINUTE);
    }
    m.tels[A].relancer();
    m.tels[A].reseau = true;
    m.supprimer_compte(A);
    m.calmer();
    m.avancer(MINUTE);
    m.verifier_parti(A, "rallumé");
    for (v, w) in m.paires() {
        if m.tel(v) == B {
            assert_eq!(les_miens(&m, v, w), 28);
        }
    }
}

/// Base des boîtes perdue plusieurs fois, app tuée entre deux : un message déjà affiché, encore là,
/// supprimé pour soi ou parti à son heure, n'est affiché qu'une fois.
#[test]
fn base_perdue_rien_n_est_affiche_deux_fois() {
    let mut m = Monde::contacts_faits(2, 5);
    for x in ["reste", "caché"] {
        m.texte(A, B, x, 5);
        m.calmer();
    }
    m.texte(A, B, "dès lu", 1);
    m.calmer();
    m.voir(B, A);
    m.calmer();
    let id = |m: &Monde, x: &str| {
        let l = m.fil(B, A).into_iter();
        l.filter(|l| contenu(l) == x).map(|l| l.id).next().unwrap()
    };
    let cache = id(&m, "caché");
    m.agir(B, A, cache, Acte::Supprimer { pour_deux: false });
    m.calmer();
    m.avancer(MINUTE);
    for tour in 0..4 {
        m.srv.base[0] += 1;
        m.srv.boites.clear();
        for i in [A, B] {
            m.couper(i);
            m.rebrancher(i);
        }
        if tour % 2 == 1 {
            m.tuer(B);
        }
        m.calmer();
        m.avancer(3 * MINUTE);
        // Redéposé : A ne sait pas ce que B a lu.
        let depots = m.srv.boites.values().map(|x| x.depots.len()).max();
        assert!(depots >= Some(2), "tour {tour} : {depots:?}");
        let l: Vec<String> = m.fil(B, A).into_iter().map(contenu).collect();
        assert_eq!(l, ["reste"], "tour {tour}");
        assert!(m.fil(B, A).iter().all(|l| !l.non_lu), "tour {tour}");
    }
    m.texte(A, B, "après", 5);
    m.calmer();
    assert_eq!(m.fil(B, A).len(), 2);
}

/// Serveur injoignable : jamais plus de 7 jours, puis il ne reste rien.
#[test]
fn compte_supprime_sans_reseau_fini_en_sept_jours() {
    let mut m = Monde::contacts_faits(2, 5);
    ecrits(&mut m);
    m.couper(A);
    m.calmer();
    m.supprimer_compte(A);
    m.calmer();
    m.avancer(MINUTE);
    assert!(m.tels[A].derniers.is_some() && m.tels[A].fils.is_empty());
    m.avancer(6 * JOUR_MS);
    assert!(!m.tels[A].parti);
    m.avancer(2 * JOUR_MS);
    assert!(m.tels[A].parti && m.tels[A].derniers.is_none());
}

/// Identité supprimée hors ligne, puis le compte : ses contacts l'apprennent quand même.
#[test]
fn compte_supprime_pendant_le_depart_d_une_identite() {
    let mut m = Monde::deux_identites(4);
    ecrits(&mut m);
    let v = (0..4).find(|v| m.tel(*v) == A && m.voix[*v].id.is_some());
    let v = v.unwrap();
    m.couper(A);
    m.calmer();
    m.supprimer_identite(v);
    m.calmer();
    assert!(m.lies(B, v));
    m.tels[A].reseau = true;
    m.supprimer_compte(A);
    m.calmer();
    m.avancer(MINUTE);
    assert!(!m.lies(B, v));
    // Cette identité était déjà partie : ses messages s'effacent chez l'autre à leur heure (D42-249).
    m.avancer(8 * 24 * 60 * MINUTE);
    m.verifier_parti(A, "départ");
}

impl Monde {
    fn conv(&mut self, v: usize, e: impl FnOnce(u64) -> V) {
        let d = self.contact(v, "groupe", |d| C::Conversations(e(d)));
        self.calmer();
        assert!(!self.tels[self.tel(v)].attendues.contains_key(&d));
    }

    /// Groupe créé par `v`, où chacun de `qui` est entré par l'invitation de leur discussion.
    fn groupe(&mut self, v: usize, qui: &[usize]) -> Ik {
        let nom = "Vacances".to_owned();
        self.conv(v, |demande| V::CreerGroupe { demande, nom });
        let ik = *self.conversations(v).unwrap().groupes().next().unwrap();
        for w in qui {
            let gestes = vec![GesteGroupe::Inviter(self.ik(*w))];
            self.conv(v, |demande| V::Gerer {
                demande,
                ik,
                gestes,
            });
            let recue = self.fil(*w, v).iter().find_map(|l| match &l.corps {
                Corps::Invitation {
                    quoi: Invite::Recue { s_conv, acces },
                    ..
                } => Some((*s_conv.as_bytes(), *acces.as_bytes())),
                _ => None,
            });
            let (s, acces) = recue.expect("pas d'invitation");
            self.conv(*w, |demande| V::EntrerGroupe {
                demande,
                s_conv: Zeroizing::new(s),
                acces,
            });
        }
        ik
    }

    /// Membres vus par `v`, et s'ils administrent.
    fn membres(&self, v: usize, g: &Ik) -> Vec<(usize, bool)> {
        let f = self.conversations(v).unwrap().fiche(g).unwrap();
        let qui = |ik: &Ik| (0..self.voix.len()).find(|w| self.ik(*w) == *ik).unwrap();
        let l = f.membres.iter().map(|m| (qui(&m.ik), m.administrateur));
        l.collect()
    }
}

/// Chaque identité signe avec sa propre clé de puce : rien ne relie les deux chez leurs contacts. Une app
/// qui donnerait la même : le moteur n'envoie pas la preuve de la seconde.
#[test]
fn une_cle_de_puce_par_identite() {
    for une_puce in [false, true] {
        let mut m = Monde::deux_identites(4);
        m.tels[A].une_puce = une_puce;
        let siennes = m.paires().into_iter().filter(|(v, _)| m.tel(*v) == A);
        let siennes: Vec<_> = siennes.collect();
        for (v, w) in &siennes {
            m.texte(*v, *w, "bonjour", 3);
            m.calmer();
            m.avancer(MINUTE);
            assert_eq!(m.fil(*w, *v).len(), 1, "le message part toujours");
        }
        let vue = |v: usize, w: usize| m.discussions(w).unwrap().telephone(&m.ik(v)).copied();
        let mut cles = BTreeMap::<_, BTreeSet<_>>::new();
        for (v, w) in siennes {
            cles.entry(v).or_default().insert(vue(v, w));
        }
        let l: Vec<_> = cles.into_values().collect();
        assert!(l.iter().all(|c| c.len() == 1), "une clé par identité");
        assert_ne!(l[0], l[1]);
        assert_eq!(l.iter().any(|c| c.contains(&None)), une_puce);
    }
}

/// Le dernier administrateur s'en va sans passer par « Quitter » : le plus ancien membre présent
/// administre, pour le groupe et pour le serveur, même si l'app partie est tuée à chaque pas.
#[test]
fn compte_supprime_du_dernier_administrateur() {
    const TROIS: usize = 2;
    for tuee in [false, true] {
        let mut m = Monde::contacts_faits(3, 5);
        let g = m.groupe(A, &[TROIS, B]);
        m.supprimer_compte(A);
        if tuee {
            m.couper(A);
            m.avancer(MINUTE);
            m.supprimer_compte(A);
            m.rebrancher(A);
        }
        m.calmer();
        m.avancer(2 * MINUTE);
        m.verifier_parti(A, "dernier administrateur");
        for v in [TROIS, B] {
            assert_eq!(m.membres(v, &g), [(TROIS, true), (B, false)], "{tuee}");
        }
        // Le serveur le sait : la liste change à la demande du nouvel administrateur.
        let places = |m: &Monde| {
            let boite = m.srv.boites.values().find(|b| b.groupe.is_some()).unwrap();
            (boite.lecteurs.len(), boite.administrateurs.len())
        };
        assert_eq!(places(&m), (2, 1));
        let gestes = vec![GesteGroupe::Retirer(m.ik(B))];
        m.conv(TROIS, |demande| V::Gerer {
            demande,
            ik: g,
            gestes,
        });
        assert_eq!(places(&m), (1, 1));
    }
}

/// Un membre propose un de ses contacts : accord du contact, puis d'un administrateur, et il entre seul.
#[test]
fn membre_qui_propose() {
    let mut m = Monde::contacts_faits(3, 5);
    let g = m.groupe(A, &[B]);
    let (ikb, ikc) = (m.ik(B), m.ik(2));
    let inviter = |demande| V::Gerer {
        demande,
        ik: g,
        gestes: vec![GesteGroupe::Inviter(ikc)],
    };
    m.conv(B, inviter);
    let trouve = |m: &Monde, v: usize, ik: &Ik| {
        m.discussions(v)
            .unwrap()
            .fil(ik)
            .find_map(|l| match &l.corps {
                Corps::Invitation { quoi, .. } => Some((l.id, l.auteur, quoi.clone())),
                _ => None,
            })
    };
    let (id, _, quoi) = trouve(&m, 2, &ikb).expect("pas de proposition");
    let groupe = g;
    assert!(
        quoi == Invite::Proposee {
            groupe,
            acceptee: false
        }
    );
    // Rien ne se passe sans l'accord de C, ni sans celui d'un administrateur.
    assert_eq!(m.membres(A, &g).len(), 2);
    assert_eq!(m.conversations(B).unwrap().proposes(&g), [ikc]);
    m.agir(2, B, id, Acte::Accepter);
    m.calmer();
    let (_, auteur, quoi) = trouve(&m, A, &g).expect("pas de candidat");
    assert_eq!((auteur, m.membres(A, &g).len()), (Some(ikb), 2));
    let Invite::Candidat { ik, acces } = quoi else {
        panic!("pas un candidat");
    };
    assert!(ik == ikc && m.conversations(2).unwrap().groupes().next().is_none());
    let par = ikb;
    let gestes = vec![GesteGroupe::Admettre { ik, acces, par }];
    m.conv(A, |demande| V::Gerer {
        demande,
        ik: g,
        gestes,
    });
    // L'invitation peut arriver avant que le serveur ait la nouvelle liste : l'entrée est alors refaite.
    m.avancer(MINUTE / 6);
    for v in [A, B, 2] {
        assert_eq!(m.membres(v, &g), [(A, true), (B, false), (2, false)]);
        assert!(
            m.conversations(v).unwrap().fiche(&g).unwrap().membres[2]
                .pseudo
                .is_some()
        );
    }
    assert!(m.conversations(B).unwrap().proposes(&g).is_empty());
}

/// Écrire à un membre qu'on n'a pas en contact : sa fiche du groupe suffit, et il voit le groupe commun
/// avant de répondre. Une `ik` d'un autre, ou de personne dans le groupe : refusé.
#[test]
fn ecrire_a_un_membre_hors_contacts() {
    let mut m = Monde::nouveau(3, 5);
    m.lier(A, B);
    m.lier(A, 2);
    let g = m.groupe(A, &[B, 2]);
    let (ikb, ikc) = (m.ik(B), m.ik(2));
    let chercher = |m: &mut Monde, groupe, ik| {
        m.contact(B, "chercher", |demande| C::ChercherMembre {
            demande,
            groupe,
            ik,
        });
        m.calmer();
    };
    for (groupe, ik) in [(g, [9; 32]), (ikc, ikc)] {
        chercher(&mut m, groupe, ik);
        assert!(m.tels[B].trouve.is_none());
    }
    // Le nom appartient à un autre compte (C en a dit un faux, ou l'a rendu depuis).
    let autre = m.srv.fiches["alice"].clone();
    let sienne = m.srv.fiches.insert("carole".into(), autre).unwrap();
    chercher(&mut m, g, ikc);
    assert!(m.tels[B].trouve.is_none());
    m.srv.fiches.insert("carole".into(), sienne);
    chercher(&mut m, g, ikc);
    m.tels[B].trouve.as_mut().unwrap().hors = true;
    m.demander(B, false);
    m.calmer();
    m.relever(2);
    m.calmer();
    let d = &m.tels[2].relevees[0];
    assert_eq!((d.ik, d.pseudo.as_deref()), (ikb, Some("bob")));
    let c = m.conversations(2).unwrap();
    assert_eq!(c.groupes_communs(&ikb), [g]);
    assert!(c.groupes_communs(&[9; 32]).is_empty());
    let n = d.n;

    // Répondre : on s'écrit dans les deux sens, hors contacts des deux côtés.
    m.contact(2, "répondre", |demande| C::Repondre { demande, n });
    m.calmer();
    m.texte(2, B, "oui ?", 5);
    m.texte(B, 2, "rebonjour", 5);
    m.calmer();
    let lu = |i, j, x: &str| {
        let l = m.fil(i, j).into_iter();
        l.filter(|l| !l.moi)
            .any(|l| matches!(&l.corps, Corps::Texte { x: t, .. } if t.as_str() == x))
    };
    assert!(lu(B, 2, "oui ?") && lu(2, B, "rebonjour"));
    assert_eq!((m.hors(B, 2), m.hors(2, B)), (Some(true), Some(true)));

    // Aucun appel, même d'une app modifiée qui ignore sa propre marque ; « Ajouter » ne vaut que pour soi.
    let appel = |m: &mut Monde, i: usize, j: usize| {
        m.appeler(i, j);
        m.calmer();
        m.avancer(5000);
        let sonne = m.tels[j].son.is_some();
        m.raccrocher(i, j);
        m.calmer();
        sonne
    };
    assert!(!appel(&mut m, B, 2));
    m.contact(B, "ajouter", |demande| C::Ajouter { demande, ik: ikc });
    m.calmer();
    assert_eq!((m.hors(B, 2), m.hors(2, B)), (Some(false), Some(true)));
    assert!(!appel(&mut m, B, 2) && m.tels[2].manques == 0);
    m.contact(2, "ajouter", |demande| C::Ajouter { demande, ik: ikb });
    m.calmer();
    assert_eq!(m.hors(2, B), Some(false));
    assert!(appel(&mut m, B, 2));
    // Personne à ajouter : refusé.
    m.contact(2, "ajouter", |demande| C::Ajouter {
        demande,
        ik: [9; 32],
    });
    m.calmer();
    assert!(m.conversations(2).unwrap().en_conversation(&ikb));
}

/// Une photo envoyée au groupe : chacun la reçoit, le serveur l'efface après le dernier, et l'auteur
/// seul apprend qui l'a enregistrée.
#[test]
fn photo_dans_un_groupe() {
    const TROIS: usize = 2;
    let mut m = Monde::contacts_faits(3, 5);
    let ik = m.groupe(A, &[B, TROIS]);
    let quoi = m.fichier(A, B, "photo.jpg", "image/jpeg", SortePiece::Image, None);
    let Neuf::Fichier { piece, .. } = quoi else {
        unreachable!()
    };
    m.tels[A].pieces.insert((ik, piece), piece.to_vec());
    m.dire(A, "pièce", |demande| D::Envoyer {
        demande,
        ik,
        quoi,
        minuteur: 3,
    });
    m.calmer();
    let agir = |m: &mut Monde, v, id, acte| {
        m.dire(v, "agir", |demande| D::Agir {
            demande,
            ik,
            id,
            acte,
        });
        m.calmer();
    };
    for (v, restent) in [(B, 1), (TROIS, 0)] {
        let l = m
            .discussions(v)
            .unwrap()
            .fil(&ik)
            .next()
            .expect("pas reçue");
        let id = l.id;
        assert_eq!(l.auteur, Some(m.ik(A)));
        assert!(!m.tels[v].pieces.contains_key(&(ik, piece)));
        agir(&mut m, v, id, Acte::Telecharger);
        assert_eq!(m.tels[v].pieces[&(ik, piece)], piece);
        assert_eq!(m.srv.fichiers.l.len(), restent);
        agir(&mut m, v, id, Acte::Enregistree);
    }
    let enregistree = |v: usize| {
        let l = m.discussions(v).unwrap().fil(&ik);
        let l = l.filter(|l| matches!(l.corps, Corps::Enregistree { .. }));
        l.map(|l| l.auteur.unwrap()).collect::<Vec<_>>()
    };
    assert_eq!(enregistree(A), [m.ik(B), m.ik(TROIS)]);
    assert!(enregistree(B).is_empty() && enregistree(TROIS).is_empty());
}

/// L'auteur d'un gros fichier peut le renvoyer tant qu'un seul membre ne l'a pas ; une fois chez tous, plus rien à
/// faire.
#[test]
fn gros_fichier_dans_un_groupe() {
    const TROIS: usize = 2;
    let mut m = Monde::contacts_faits(3, 5);
    let ik = m.groupe(A, &[B, TROIS]);
    let taille = PETIT_MAX + 1;
    let quoi = Neuf::Gros {
        piece: nouvel_id().unwrap(),
        nom: Zeroizing::new("film.mkv".to_owned()),
        mime: "video/x-matroska".into(),
        taille,
        original: Original {
            chemin: Zeroizing::new(taille.to_string()),
            date: 0,
            absent: false,
            plein: false,
        },
    };
    m.dire(A, "gros fichier", |demande| D::Envoyer {
        demande,
        ik,
        quoi,
        minuteur: 5,
    });
    m.calmer();
    for (v, restent) in [(B, 1), (TROIS, 0)] {
        let id = m.discussions(v).unwrap().fil(&ik).next().unwrap().id;
        m.dire(v, "télécharger", |demande| D::Agir {
            demande,
            ik,
            id,
            acte: Acte::Telecharger,
        });
        m.calmer();
        assert_eq!(
            (m.tels[v].pieces.len(), m.srv.fichiers.l.len()),
            (1, restent)
        );
        let l = m.discussions(A).unwrap().fil(&ik);
        let l = l.filter_map(|l| match &l.corps {
            Corps::Piece(p) => Some(p.transfert.clone()),
            _ => None,
        });
        let chez_tous = l.collect::<Vec<_>>() == [Transfert::Recue];
        assert_eq!(chez_tous, restent == 0);
    }
}

/// Seul dans son groupe : il se ferme avec le compte.
#[test]
fn compte_supprime_seul_dans_son_groupe() {
    let mut m = Monde::contacts_faits(2, 5);
    m.groupe(A, &[]);
    m.supprimer_compte(A);
    m.calmer();
    m.avancer(2 * MINUTE);
    m.verifier_parti(A, "seul");
    let boite = m.srv.boites.values().find(|b| b.groupe.is_some()).unwrap();
    assert!(boite.fermee);
}

/// Seul le serveur qui dit « supprimé » déclenche l'ordre ; une note illisible est effacée.
#[test]
fn compte_supprime_annonce_et_note() {
    let dit = |e: &str| format!(r#"{{"error":"{e}"}}"#).into_bytes();
    assert!(suppression::annoncee(401, &dit("supprime")));
    for (statut, corps) in [
        (401, dit("effacer")),
        (401, dit("session")),
        (403, dit("supprime")),
        (200, dit("supprime")),
        (401, Vec::new()),
        (401, b"supprime".to_vec()),
    ] {
        assert!(!suppression::annoncee(statut, &corps), "{statut} {corps:?}");
    }
    let m = Monde::nouveau(1, 1);
    for note in [&b""[..], b"{}", br#"{"fin":1,"identites":[{"soi":"x"}]}"#] {
        let (_, l) = Suppression::reprendre(&m.cx(A), HOTE.to_owned(), note);
        assert!(matches!(
            &l[..],
            [suppression::Action::Note { octets: None, .. }]
        ));
    }
}

/// Le contact quitte le coffre depuis un autre appareil, en plein appel ou pendant un envoi : au
/// premier plan suivant, les contrats tiennent et rien ne reste ouvert.
#[test]
fn contact_retire_ailleurs_a_chaque_pas() {
    for pas in 0..16 {
        for appel in [false, true] {
            if !essaye(pas * 2 + usize::from(appel)) {
                continue;
            }
            let mut m = Monde::contacts_faits(2, 23);
            if appel {
                m.appeler(B, A);
                m.calmer();
                m.decrocher(A, B);
            } else {
                m.texte(A, B, "aller", 5);
                m.texte(B, A, "retour", 5);
            }
            for _ in 0..pas {
                m.pas();
            }
            let ik = m.ik(B);
            let c = &mut m.tels[A].prive;
            let mut p = Prive::de_json(&c.1).unwrap();
            p.premiere.contacts.retain(|x| *x.ik() != ik);
            p.premiere.conversations.retain(|x| x.ik != ik);
            *c = (c.0 + 1, p.en_json().unwrap().to_vec());
            m.retour_au_calme();
            m.raccrocher(A, B);
            m.raccrocher(B, A);
            m.calmer();
            let x = &m.tels[A];
            assert!(x.micros.is_empty() && x.pcs.is_empty() && x.bail.is_none());
            assert_eq!(m.etat(B, A), Etat::Aucun);
        }
    }
}

/// Réseau coupé à chaque pas d'un envoi (l'accusé du serveur peut se perdre), l'autre change
/// d'époque pendant ce temps : chaque message arrive une fois, dans l'ordre.
#[test]
fn envoi_coupe_a_chaque_pas_recu_une_seule_fois() {
    let mut ecarts = Vec::new();
    for pas in 0..24 {
        for (k, minutes) in [1, 70, 140].into_iter().enumerate() {
            if !essaye(pas * 3 + k) {
                continue;
            }
            let mut m = Monde::contacts_faits(2, 20);
            for x in ["un", "deux", "trois"] {
                m.texte(A, B, x, 5);
            }
            for _ in 0..pas {
                m.pas();
            }
            m.couper(A);
            m.texte(B, A, "pendant", 5);
            m.calmer();
            m.avancer(minutes * MINUTE);
            m.texte(B, A, "encore", 5);
            m.calmer();
            m.retour_au_calme();
            m.avancer(140 * MINUTE);
            let recus = |i, j| {
                let l = m.fil(i, j).into_iter().filter(|l| !l.moi);
                l.map(contenu).collect::<Vec<_>>()
            };
            let (la, ici) = (recus(B, A), recus(A, B));
            if la != ["un", "deux", "trois"] || ici != ["pendant", "encore"] {
                ecarts.push((pas, minutes, la, ici));
            }
        }
    }
    assert!(ecarts.is_empty(), "{ecarts:#?}");
}

/// « Nettoyer pour nous deux » : le message de l'autre, en route, part chez les deux ; ce qui est
/// écrit après, par l'un ou l'autre, reste.
#[test]
fn nettoyer_ne_retire_que_ce_qui_precede() {
    let mut m = Monde::contacts_faits(2, 21);
    m.texte(A, B, "a1", 5);
    m.texte(B, A, "b1", 5);
    m.calmer();
    m.couper(B);
    m.calmer();
    m.texte(B, A, "b2", 5);
    m.calmer();
    m.avancer(MINUTE);
    let ik = m.ik(B);
    m.dire(A, "nettoyer", |demande| D::Nettoyer {
        demande,
        ik,
        pour_deux: true,
    });
    m.calmer();
    m.avancer(MINUTE);
    m.texte(A, B, "a3", 5);
    m.calmer();
    m.rebrancher(B);
    m.calmer();
    m.texte(B, A, "b3", 5);
    m.calmer();
    m.avancer(MINUTE);
    let chez = |i, j| m.fil(i, j).into_iter().map(contenu).collect::<Vec<_>>();
    let (a, b) = (chez(A, B), chez(B, A));
    assert_eq!(a, b);
    assert!(
        a.contains(&"a3".into()) && a.contains(&"b3".into()),
        "{a:?}"
    );
    assert!(
        !a.contains(&"a1".into()) && !a.contains(&"b1".into()),
        "{a:?}"
    );
}

/// Demandée chaque minute pendant une demi-heure, l'autre ne regarde pas : une seule demande
/// vivante, remplacée toutes les 5 min au plus ; vue, jamais pendant les 30 s laissées pour répondre.
#[test]
fn c_est_bien_toi_demandee_en_boucle_une_seule_vivante() {
    let mut m = Monde::contacts_faits(2, 22);
    m.reconnaitre(A, B);
    m.calmer();
    let mut acceptees = 0;
    for _ in 0..30 {
        let d = m.demander_preuve(A, B);
        m.calmer();
        acceptees += usize::from(matches!(&m.tels[A].rendus[&d], Rendu::Dit(Ok(_))));
        for (i, j) in [(A, B), (B, A)] {
            assert_eq!(m.fil(i, j).len(), 1);
        }
        m.avancer(MINUTE);
    }
    assert!((2..=6).contains(&acceptees), "{acceptees}");
    m.voir(B, A);
    m.calmer();
    m.avancer(20_000);
    let d = m.demander_preuve(A, B);
    m.calmer();
    assert!(matches!(&m.tels[A].rendus[&d], Rendu::Dit(Err(_))));
}

// ---------------------------------------------------------------- banc à coupures

/// Temps qui passe avec un réseau lent : réveils échus, puis `pas` échanges au plus.
fn tic(m: &mut Monde, ms: u64, pas: usize) {
    m.t += ms;
    m.srv.maintenant += ms;
    for i in 0..m.tels.len() {
        if m.tels[i].reveil.is_some_and(|a| a <= m.t) {
            m.tels[i].reveil = None;
            m.ev(i, Evenement::Heure);
        }
    }
    for _ in 0..pas {
        m.pas();
    }
}

/// Un appel, 1 à 3 coupures, des messages et des Commits en même temps ; décroché ou refusé dès
/// que ça sonne. `pile` : coupé juste après les deux premiers décrochés. À la fin, tous les deux
/// ensemble ou aucun, puis plus rien après avoir raccroché. Rend le plus long temps seul dans
/// l'appel, le plus long temps à voir l'appel sans sonnerie, et le temps encore dans l'appel quand
/// l'autre a raccroché, réseau rétabli.
fn banc(graine: u64, pile: bool) -> Result<[u64; 3], String> {
    const TIC: u64 = 50;
    let mut m = Monde::contacts_faits(2, 7000 + graine);
    m.h = Hasard((graine + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15));
    // Commit de chacun dû pendant l'appel.
    if m.h.n(2) == 0 {
        m.texte(A, B, "a", 5);
        m.texte(B, A, "b", 5);
        m.calmer();
        m.avancer(60 * MINUTE - 2000);
    }
    let debit = [2, 4, 12][m.h.n(3)];
    let (p, q) = if m.h.n(2) == 0 { (A, B) } else { (B, A) };
    let refuse = !pile && m.h.n(2) == 0;
    let depart = m.t;
    // Heure, téléphone, coupé (vrai) ou rebranché.
    let mut coupures: Vec<(u64, usize, bool)> = Vec::new();
    if !pile {
        for k in 0..1 + m.h.n(3) {
            let quand = depart + m.h.n([750, 3000, 15_000][k]) as u64;
            let duree = 100 + m.h.n(6000) as u64;
            let qui = m.h.n(3);
            for i in [A, B].into_iter().filter(|i| qui == 2 || qui == *i) {
                coupures.extend([(quand, i, true), (quand + duree, i, false)]);
            }
        }
    }
    let ecrits: Vec<u64> = (0..4).map(|_| depart + m.h.n(8000) as u64).collect();
    let (mut pires, mut seul, mut muet) = ([0; 3], [0; 2], 0);
    let mut decroches = 0;
    let mut raccroche = false;
    m.appeler(p, q);
    loop {
        tic(&mut m, TIC, debit);
        for (k, quand) in ecrits.iter().enumerate() {
            if (m.t - TIC..m.t).contains(quand) {
                m.texte(k % 2, 1 - k % 2, "pendant", 5);
            }
        }
        while let Some(k) = coupures.iter().position(|c| c.0 <= m.t) {
            let (_, i, coupe) = coupures.remove(k);
            if coupe {
                m.couper(i);
            } else {
                m.rebrancher(i);
            }
        }
        let v = m.vue(q, p);
        if let Some(v) = v.filter(|v| v.sonnerie.is_some() && !raccroche) {
            if refuse {
                let qui = m.qui(q, p);
                m.appel(q, P::Refuser { qui });
            } else {
                assert_eq!(v.etat, Etat::SansNous);
                m.decrocher(q, p);
                decroches += 1;
                if pile && decroches <= 2 {
                    for _ in 0..m.h.n(4) {
                        m.pas();
                    }
                    let qui = m.h.n(3);
                    let duree = 100 + m.h.n(4000) as u64;
                    for i in [p, q].into_iter().filter(|i| qui == 2 || qui == *i) {
                        m.couper(i);
                        coupures.push((m.t + duree, i, false));
                    }
                }
            }
        }
        let etats = [m.etat(p, q), m.etat(q, p)];
        let dedans = |e: Etat| matches!(e, Etat::Dans | Etat::Entree);
        if m.tels.iter().all(|x| x.reseau) {
            for k in 0..2 {
                let un = etats[k] == Etat::Dans && !dedans(etats[1 - k]);
                seul[k] = if un { seul[k] + TIC } else { 0 };
                pires[0] = pires[0].max(seul[k]);
            }
            let sans =
                etats[1] == Etat::SansNous && m.vue(q, p).is_some_and(|v| v.sonnerie.is_none());
            muet = if sans { muet + TIC } else { 0 };
            pires[1] = pires[1].max(muet);
            pires[2] += TIC * u64::from(raccroche && etats.contains(&Etat::Dans));
        }
        let vide = etats == [Etat::Aucun; 2];
        let avec = |i, j| m.vue(i, j).is_some_and(|v: appels::Vue| v.autre.is_some());
        let deux = etats == [Etat::Dans; 2] && avec(p, q) && avec(q, p);
        let calme = coupures.is_empty() && m.t > depart + 15_000;
        if vide && calme {
            m.calmer();
            if m.tels
                .iter()
                .any(|x| !x.micros.is_empty() || x.bail.is_some() || x.son.is_some())
            {
                return Err("micro ou son resté".into());
            }
            return Ok(pires);
        }
        if deux && calme && !raccroche {
            raccroche = true;
            let (i, j) = if m.h.n(2) == 0 { (A, B) } else { (B, A) };
            if m.h.n(2) == 0 {
                let k = m.h.n(2);
                m.couper(k);
                coupures.push((m.t + 100 + m.h.n(5000) as u64, k, false));
            }
            m.raccrocher(i, j);
        }
        if m.t > depart + 320_000 {
            return Err(format!(
                "sans issue {etats:?} {:?} {:?}",
                m.vue(p, q),
                m.vue(q, p)
            ));
        }
    }
}

/// Un appel ne reste jamais ouvert d'un seul côté plus de 20 s une fois le réseau revenu, ni
/// affiché sans sonner. `BANC=250` : graines au hasard, puis la moitié pile au décroché.
#[test]
fn banc_a_coupures() {
    let n: u64 = std::env::var("BANC").map_or(6, |n| n.parse().unwrap());
    let mut rates = Vec::new();
    let mut pires = [0; 3];
    for (g, pile) in (0..n)
        .map(|g| (g, false))
        .chain((0..n / 2).map(|g| (g, true)))
    {
        match banc(g, pile) {
            Ok(l) if l.iter().all(|x| *x <= 20_000) => {
                pires = std::array::from_fn(|k| pires[k].max(l[k]));
            }
            r => rates.push((g, pile, r)),
        }
    }
    println!(
        "au pire : seul {} ms, affiché sans sonner {} ms, encore là après le raccroché {} ms",
        pires[0], pires[1], pires[2]
    );
    assert!(rates.is_empty(), "{} : {rates:#?}", rates.len());
}

/// Raccroché alors que l'un des deux n'a plus de réseau : l'autre ferme dès que les deux l'ont.
#[test]
fn raccroche_pendant_une_coupure_l_autre_ferme_au_retour_du_reseau() {
    for coupe in [A, B] {
        for absence in [0, 2_000, 25_000] {
            let mut m = Monde::contacts_faits(2, 3);
            en_appel(&mut m, A, B);
            m.avancer(5_000);
            m.couper(coupe);
            m.raccrocher(A, B);
            m.calmer();
            m.avancer(absence);
            m.rebrancher(coupe);
            m.calmer();
            m.avancer(1_000);
            let etats = (m.etat(A, B), m.etat(B, A));
            assert_eq!(etats, (Etat::Aucun, Etat::Aucun), "{coupe} {absence}");
        }
    }
}

/// L'app de l'autre meurt en plein appel ; le lien direct se coupe 5 à 7 s plus tard. Raccroché
/// en moins de 30 s, à toute heure de la présence.
#[test]
fn app_de_l_autre_morte_en_appel_raccroche_en_moins_de_30_s() {
    let mut pire = 0;
    for g in 0..30 {
        let (mort, reste) = if g % 2 == 0 { (A, B) } else { (B, A) };
        let mut m = Monde::contacts_faits(2, 40 + g);
        en_appel(&mut m, A, B);
        m.avancer(1_000 * g);
        m.eteindre(mort);
        let depart = m.t;
        let ice = m.h.n(2_000) as u64;
        m.avancer(5_000 + ice);
        m.lien_coupe(reste, mort);
        while m.etat(reste, mort) == Etat::Dans {
            m.avancer(500);
        }
        pire = pire.max(m.t - depart);
    }
    println!("app morte : raccroché en {pire} ms au pire");
    assert!(pire <= 30_000, "{pire} ms");
}

/// App tuée juste après avoir décroché, puis relancée : l'appel se ferme des deux côtés.
#[test]
fn app_tuee_apres_avoir_decroche_l_appel_se_ferme_des_deux_cotes() {
    for g in 0..30 {
        let mut m = Monde::contacts_faits(2, 120 + g);
        en_appel(&mut m, B, A);
        m.tuer(A);
        m.avancer(30_000);
        let etats = (m.etat(A, B), m.etat(B, A));
        assert_eq!(etats, (Etat::Aucun, Etat::Aucun), "{g}");
    }
}

/// Changement de réseau de 10 s en plein appel, lien direct coupé des deux côtés : l'appel reste.
#[test]
fn reseau_change_en_appel_l_appel_reste() {
    for g in 0..30 {
        let mut m = Monde::contacts_faits(2, 80 + g);
        en_appel(&mut m, A, B);
        m.avancer(1_000 * g);
        m.couper(A);
        m.calmer();
        m.lien_coupe(A, B);
        m.lien_coupe(B, A);
        m.avancer(10_000);
        m.rebrancher(A);
        m.calmer();
        m.avancer(60_000);
        assert_eq!(
            (m.etat(A, B), m.etat(B, A)),
            (Etat::Dans, Etat::Dans),
            "{g}"
        );
    }
}

// ---------------------------------------------------------------- contact malveillant

/// App modifiée d'un vrai contact : les clés de `B`, rien de son app. Elle écrit ce qu'elle veut
/// dans la conversation, et la relit.
struct Pirate {
    id: IdentiteCompte,
    conv: Conversation,
    rang: u64,
    /// Messages qu'il a demandé de supprimer pour les deux : chacun en a le droit.
    retires: BTreeSet<Id>,
}

/// Une sorte et ses champs.
type Forge = serde_json::Map<String, Value>;

impl Pirate {
    /// Les clés gardées par le téléphone de `B`, dont l'app s'arrête.
    fn prendre(m: &mut Monde) -> Self {
        let json = |o: &[u8]| serde_json::from_slice::<Value>(o).unwrap();
        let secret = |v: &Value| unb64u(v.as_str().unwrap()).unwrap();
        let x = &m.tels[B];
        let etat = json(x.etat.as_ref().unwrap());
        let l = x.disque.values();
        let mut l = l.map(|(_, o)| Conversation::importer(&secret(&json(o)["mls"])).unwrap());
        let conv = l.find(|c| *c.ik_autre() == m.ik(A)).unwrap();
        let id = IdentiteCompte::importer(&secret(&etat["identite"])).unwrap();
        let rang = m.srv.boites[conv.cles().boite()].rang;
        m.srv.lacher(B);
        // Son laissez-passer vaut encore.
        m.srv.annonces.insert(B);
        (m.tels[B].reseau, m.tels[B].reveil) = (false, None);
        let retires = BTreeSet::new();
        Self {
            id,
            conv,
            rang,
            retires,
        }
    }

    fn ecrire(&mut self, m: &mut Monde, tete: EnTete4, octets: &[u8]) {
        if let Ok(e) = decoder(octets)
            && let Message::Retrait { cible } = e.message
        {
            self.retires.insert(cible);
        }
        let mls = self.conv.envoyer(&self.id, octets).unwrap();
        if let Ok(trames) = self.conv.sceller(tete, &mls) {
            self.deposer(m, tete.volatile, &trames);
        }
    }

    fn deposer(&self, m: &mut Monde, volatile: bool, trames: &[Vec<u8>]) {
        let ecriture = self.conv.cles().ecriture();
        let tete = if volatile {
            [&[0x04][..], ecriture].concat()
        } else {
            let n = nouvel_id().unwrap();
            [&[0x02][..], &n, ecriture, &[trames.len() as u8]].concat()
        };
        m.srv.boite_recu(B, &[tete, trames.concat()].concat());
    }

    /// Clés changées `n` fois de suite.
    fn commits(&mut self, m: &mut Monde, n: usize) {
        for _ in 0..n {
            self.lire(m);
            let mls = self.conv.mettre_a_jour(&self.id).unwrap();
            let trames = self.conv.sceller(EN_TETE4_CONTROLE, &mls).unwrap();
            self.deposer(m, false, &trames);
        }
        self.lire(m);
    }

    /// Textes de A, jusqu'au bout de la boîte.
    fn lire(&mut self, m: &Monde) -> Vec<String> {
        let boite = &m.srv.boites[self.conv.cles().boite()];
        let mut l = Vec::new();
        for (rang, trame) in boite.trames.range(self.rang + 1..) {
            self.rang = *rang;
            if let Ok(Recu::Message { donnees, .. }) = self.conv.recevoir_trame(*rang, trame)
                && let Ok(e) = decoder(&donnees)
                && let Message::Texte { x } = e.message
            {
                l.push(x);
            }
        }
        l
    }

    /// Un message forgé : une sorte connue ou non, des cibles à lui ou pas, puis abîmé une fois sur
    /// deux. « Nettoyer pour nous deux » et `fin` n'y sont pas : ils effacent, et c'est leur rôle.
    fn forger(m: &mut Monde, ids: &[Id], appel: bool) -> Vec<u8> {
        let mut id = || match m.h.n(5) {
            0 => nouvel_id().unwrap(),
            _ => ids[m.h.n(ids.len())],
        };
        let (cible, autre) = (b64u(&id()), b64u(&id()));
        let cle = b64u(&[7; 32]);
        let x = ["pirate", "", "\u{202E}\0", "👍"][m.h.n(4)];
        let grand = "x".repeat(3000);
        let messages = [
            json!({"k": "texte", "x": x}),
            json!({"k": "texte", "x": grand}),
            json!({"k": "reponse", "cible": cible, "x": x}),
            json!({"k": "modif", "cible": cible, "x": "pirate"}),
            json!({"k": "retrait", "cible": cible}),
            json!({"k": "reaction", "cible": cible, "emoji": x}),
            json!({"k": "epingle", "cible": cible, "ok": true}),
            json!({"k": "epingle", "cible": cible, "ok": false}),
            json!({"k": "recu", "ids": [cible, autre]}),
            json!({"k": "vu", "ids": [cible, autre, cible]}),
            json!({"k": "vu_discret", "ids": [cible]}),
            json!({"k": "piece_ouverte", "ids": [cible]}),
            json!({"k": "question", "x": x}),
            json!({"k": "question_reponse", "cible": cible, "x": "pirate"}),
            json!({"k": "question_verdict", "cible": cible, "ok": true}),
            json!({"k": "protege_echec", "cible": cible}),
            json!({"k": "protege", "x": "s", "g": "texte", "d": "code", "duree_ms": null,
                "sel": b64u(&[1; 16]), "n": b64u(&[2; 24]), "c": b64u(&[3; 40])}),
            json!({"k": "protege", "x": "s", "g": "vocal", "d": "face", "duree_ms": u32::MAX,
                "c": {"r": cle, "piece": cible, "palier": 1, "mime": "a/b", "taille": u64::MAX}}),
            json!({"k": "piece", "r": cle, "piece": cible, "palier": u32::MAX, "nom": "../../a",
                "mime": "text/html", "taille": (1_u64 << 53) - 1, "sorte": "fichier", "duree_ms": null}),
            json!({"k": "piece", "r": cle, "piece": cible, "palier": 1, "nom": "a.jpg",
                "mime": "image/jpeg", "taille": 0, "sorte": "image", "duree_ms": 5}),
            json!({"k": "capture", "q": "protege", "g": "photo", "r": true}),
            json!({"k": "preuve_demande", "n": cle}),
            json!({"k": "preuve_reponse", "cible": cible, "tel": b64u(&[4; 65]),
                "st": b64u(&[5; 70]), "sv": null}),
            json!({"k": "telephone", "s": b64u(&[5; 70])}),
            json!({"k": "entree", "s": b64u(&[6; 120])}),
            json!({"k": "profil", "pseudo": "alice", "couleur": 1, "avatar": null}),
            json!({"k": "regle", "regle": 1}),
            json!({"k": "depart"}),
            json!({"k": "rotation", "n": 1, "cle": cle}),
            json!({"k": "ecrit"}),
            json!({"k": "avenir", "x": "venu du futur", "choix": [1, {"a": [null]}]}),
        ];
        // Deux appels seulement : l'un déjà fini peut revenir.
        let c = b64u(&[8 + m.h.n(2) as u8; 16]);
        let pour = m.h.n(2);
        let appels = [
            json!({"k": "appel_present", "c": c, "video": true}),
            json!({"k": "appel_fin", "c": c}),
            json!({"k": "appel_sonne", "c": c, "video": true, "pour": [pour]}),
            json!({"k": "appel_sonne", "c": c, "video": false, "pour": [0, 1, 200]}),
            json!({"k": "appel_refus", "c": c}),
            json!({"k": "appel_signal", "c": c, "pour": pour, "s": "offre", "i": 0, "n": 1, "x": SDP}),
            json!({"k": "appel_signal", "c": c, "pour": pour, "s": "reponse", "i": 9, "n": 2, "x": "{"}),
            json!({"k": "appel_signal", "c": c, "pour": pour, "s": "glace", "i": 0, "n": 255, "x": grand}),
        ];
        let l = if appel { &appels[..] } else { &messages[..] };
        let mut o: Forge = l[m.h.n(l.len())].as_object().unwrap().clone();
        let maintenant = m.heure(A);
        let an = 365 * 24 * 60 * MINUTE;
        let t = [maintenant, 0, maintenant + 10 * an, (1 << 53) - 1, u64::MAX][m.h.n(5)];
        let propre = m.h.n(3) > 0;
        let id = if m.h.n(4) == 0 {
            b64u(&ids[m.h.n(ids.len())])
        } else {
            b64u(&nouvel_id().unwrap())
        };
        o.insert("v".into(), 3.into());
        o.insert("id".into(), id.into());
        o.insert("t".into(), if propre { maintenant } else { t }.into());
        o.insert("e".into(), 0.into());
        if m.h.n(2) == 0 {
            let cles: Vec<String> = o.keys().cloned().collect();
            let cle = cles[m.h.n(cles.len())].clone();
            match m.h.n(7) {
                0 => drop(o.remove(&cle)),
                1 => drop(o.insert(cle, Value::Null)),
                2 => drop(o.insert(cle, json!(-1))),
                3 => drop(o.insert(cle, json!([[[[[[[["x"]]]]]]]]))),
                4 => drop(o.insert(cle, "é".repeat(1500).into())),
                5 => drop(o.insert("en_trop".into(), json!({"a": 1}))),
                _ => {
                    let j = Value::Object(o).to_string();
                    return j.as_bytes()[..j.len() / 2].to_vec();
                }
            }
        }
        Value::Object(o).to_string().into_bytes()
    }

    fn geste(&mut self, m: &mut Monde, ids: &[Id]) {
        let minuteur = Minuteur::depuis(1 + m.h.n(6) as u16).unwrap();
        let volatile = m.h.n(3) == 0;
        let tete = EnTete4 { volatile, minuteur };
        match m.h.n(20) {
            0 => {
                let n = 1 + m.h.n(4);
                self.commits(m, n)
            }
            1 => {
                // Trames déjà passées, telles quelles ou abîmées.
                let l = &m.srv.boites[self.conv.cles().boite()].trames;
                let mut t = l.values().nth_back(m.h.n(l.len().min(20))).unwrap().clone();
                if m.h.n(2) == 0 {
                    let k = t.len() - 1 - m.h.n(40);
                    t[k] ^= 1;
                }
                self.deposer(m, volatile, &[t]);
            }
            2 => self.ecrire(m, tete, &[0xFF; 900]),
            3 => {
                // Rafale d'appels.
                for _ in 0..30 {
                    let j = Self::forger(m, ids, true);
                    let volatile = true;
                    self.ecrire(m, EnTete4 { volatile, minuteur }, &j);
                }
            }
            _ => {
                let appel = volatile && m.h.n(4) > 0;
                let j = Self::forger(m, ids, appel);
                self.ecrire(m, tete, &j);
            }
        }
    }
}

type Sien = (Id, Corps, bool, Option<String>);

/// Ce que A a écrit et épinglé chez `j` : ce qu'un autre ne peut pas changer.
fn a_soi(m: &Monde, j: usize) -> (Vec<Sien>, Option<Id>) {
    let l = m
        .fil(A, j)
        .into_iter()
        .filter(|l| l.moi && !l.corps.systeme());
    let l = l.map(|l| (l.id, l.corps.clone(), l.modifie, l.ma_reaction.clone()));
    let epingle = m.discussions(A).and_then(|d| d.epingle(&m.ik(j)));
    (l.collect(), epingle.map(|l| l.id))
}

/// Un contact dont l'app est modifiée envoie tout ce qu'il peut inventer. L'app honnête ne plante
/// pas, n'ouvre jamais le micro seule, ne laisse ni réécrire ce que A a écrit ni toucher à la discussion
/// avec un autre ; la conversation marche encore, et A peut toujours le bloquer.
/// `GRAINES=a..b` : autres graines.
#[test]
fn contact_malveillant() {
    for g in graines("0..3") {
        let mut m = Monde::contacts_faits(3, g);
        let mut ids = Vec::new();
        for j in [B, 2] {
            for n in 0..4 {
                let demande = m.texte(A, j, &format!("de A, {n}"), 5);
                m.calmer();
                ids.push(m.id(A, demande));
            }
        }
        for _ in 0..2 {
            let demande = m.texte(B, A, "de B", 5);
            m.calmer();
            ids.push(m.id(B, demande));
        }
        let demande = m.texte(2, A, "de C", 5);
        m.calmer();
        ids.push(m.id(2, demande));
        m.calmer();
        let acte = Acte::Epingler(true);
        m.agir(A, B, ids[0], acte);
        m.calmer();
        let (mut a_lui, a_c) = (a_soi(&m, B), a_soi(&m, 2));
        let de_c: Vec<Id> = m.fil(A, 2).iter().map(|l| l.id).collect();
        let mut p = Pirate::prendre(&mut m);
        for n in 0..80 {
            p.geste(&mut m, &ids);
            if m.h.n(3) > 0 {
                m.calmer();
            }
            match n {
                20 => en_appel(&mut m, A, 2),
                50 => {
                    m.calmer();
                    assert_eq!(
                        m.etat(A, 2),
                        Etat::Dans,
                        "graine {g} : appel coupé par un autre"
                    );
                    m.raccrocher(A, 2);
                    m.calmer();
                }
                35 | 65 => m.avancer(61 * MINUTE),
                75 => m.tuer(A),
                _ => {}
            }
            if !(20..=50).contains(&n) {
                let x = &m.tels[A];
                assert!(x.micros.is_empty() && x.bail.is_none(), "micro ouvert");
            }
        }
        m.calmer();
        let reste = a_soi(&m, B);
        let parti = |id: &Id| p.retires.contains(id) && reste.0.iter().all(|l| l.0 != *id);
        a_lui.0.retain(|l| !parti(&l.0));
        a_lui.1.take_if(|id| parti(id));
        assert!(reste == a_lui && a_soi(&m, 2) == a_c, "graine {g}");
        let l: Vec<Id> = m.fil(A, 2).iter().map(|l| l.id).collect();
        assert_eq!(l, de_c, "graine {g}");
        // La conversation marche encore dans les deux sens.
        p.lire(&m);
        m.texte(A, B, "toujours là", 5);
        m.calmer();
        assert_eq!(p.lire(&m), ["toujours là"], "graine {g}");
        let e = Enveloppe {
            id: nouvel_id().unwrap(),
            heure_ms: m.heure(A),
            regle: Regle::Desactive,
            message: Message::Texte { x: "vrai".into() },
        };
        let tete = EnTete4 {
            volatile: false,
            minuteur: Minuteur::SeptJours,
        };
        p.ecrire(&mut m, tete, &encoder(&e).unwrap());
        m.calmer();
        assert!(m.fil(A, B).iter().any(|l| l.id == e.id), "graine {g}");
        m.bloquer(A, B);
        m.calmer();
        assert!(!m.lies(A, B) && m.fil(A, B).is_empty());
    }
}
