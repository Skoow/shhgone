//! Machine de tête : des téléphones entiers (profil, coffre privé, annuaire, conversations,
//! appels) face au faux serveur, faux micro et faux WebRTC, horloge simulée. Chaque téléphone
//! fait ce qu'une app fait : le réseau, le rangement, le média ; rien d'autre.
mod serveur;
use p256::ecdsa::signature::Signer;
use serde_json::Value;
use serveur::*;
use shhdrop_core::encoding::unb64u;
use shhdrop_messagerie::Issue;
use shhdrop_messagerie::annuaire::Niveau;
use shhdrop_messagerie::app::{Action, App, Erreur, Evenement, Moment, Ouverture};
use shhdrop_messagerie::appels::{self, Description, Etat, EtatLien, Paire, Qui, Son};
use shhdrop_messagerie::coffres::{
    self, Bouclier, Coffre, Echec, Ecrit, ErreurEcriture, Langue, Lu, Prive, Profil, Telephone,
};
use shhdrop_messagerie::contacts::{self, DemandeRecue, Resultat};
use shhdrop_messagerie::contrats::{Constat, Contrat, Coupe, ECARTS_MAX, Micro};
use shhdrop_messagerie::conversations::{self, Enregistrement};
use shhdrop_messagerie::discussions::{
    self, Acte, Corps, Etat as Suite, Invite, Ligne, Neuf, Refus,
};
use shhdrop_messagerie::preuve;
use shhdrop_messagerie::profil::{self, Changement};
use shhdrop_salon::{Contenu, Genre, GesteGroupe, Graine, Message};
use std::collections::{BTreeMap, VecDeque};
use zeroize::Zeroizing;

type Ik = [u8; 32];
type Conv = Result<(), conversations::Erreur>;
type Fin = Result<(), contacts::Erreur>;
type Dit = Result<Option<[u8; 16]>, Refus>;

const MINUTE: u64 = 60_000;
const A: usize = 0;
const B: usize = 1;
const SDP: &str = "v=0\r\na=fingerprint:sha-256 AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n";
const CANDIDAT: &str = "candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host";

/// Coffre du compte chez le faux serveur : numéro et JSON en clair (le chiffrement est le
/// travail de l'app).
type Id = coffres::IdIdentite;
type CoffreServeur = (u64, Vec<u8>);

struct Pc {
    n: u64,
    direct: bool,
    relais: String,
    distante: bool,
    candidats: usize,
    fermee: bool,
}

/// Correspondant de la première identité.
fn qui(ik: Ik) -> Qui {
    Qui { identite: None, ik }
}

/// Ce que l'app garde d'une identité ajoutée ; échangé avec les mêmes champs de [`Tel`] le temps
/// d'une action à son nom.
#[derive(Default)]
struct Ajout {
    numero: usize,
    etat: Option<Vec<u8>>,
    disque: BTreeMap<[u8; 16], (u64, Vec<u8>)>,
    fils: BTreeMap<(Ik, Option<u64>), Vec<u8>>,
    connexion: Option<u64>,
}

struct Tel {
    ajouts: BTreeMap<Id, Ajout>,
    identites: BTreeMap<u64, Result<Id, contacts::Erreur>>,
    numero: usize,
    pseudo: &'static str,
    m: App,
    profil: CoffreServeur,
    prive: CoffreServeur,
    ik: Option<Ik>,
    /// Plus grands numéros retenus : profil, coffre privé ; et les coffres gardés avec eux.
    vus: [u64; 2],
    copies: [Option<Zeroizing<Vec<u8>>>; 2],
    etat: Option<Vec<u8>>,
    jetons: Option<Vec<u8>>,
    disque: BTreeMap<[u8; 16], (u64, Vec<u8>)>,
    connexion: Option<u64>,
    connexions: usize,
    reveil: Option<u64>,
    file: VecDeque<Evenement>,
    /// Ce que l'app a fait, dans l'ordre.
    journal: Vec<String>,
    demande: u64,
    /// Lectures du coffre de profil ratées (hors ligne).
    profil_coupe: bool,
    /// Clé de sa puce ; `None` : elle ne signe pas.
    puce: Option<u8>,
    /// Écritures du coffre privé ratées (hors ligne).
    prive_coupe: bool,
    /// Écritures de l'enregistrement de l'appareil gardées sans réponse.
    tenir_etat: bool,
    /// Un autre exemplaire de l'app a écrit les enregistrements.
    conflit: bool,
    etats_tenus: Vec<(u64, Vec<u8>)>,
    ouvertes: BTreeMap<u64, Result<(), Erreur>>,
    fins: BTreeMap<u64, Fin>,
    trouves: BTreeMap<u64, Option<Resultat>>,
    suggestions: BTreeMap<u64, Option<Vec<String>>>,
    relevees: BTreeMap<u64, Vec<DemandeRecue>>,
    convs: BTreeMap<u64, Conv>,
    faits: BTreeMap<u64, Result<(), ErreurEcriture>>,
    /// Enregistrements des discussions.
    fils: BTreeMap<(Ik, Option<u64>), Vec<u8>>,
    dits: BTreeMap<u64, Dit>,
    contenus: Vec<Contenu>,
    pieces: fichiers::Pieces,
    terminees: Vec<Ik>,
    sons: Vec<Option<Son>>,
    manques: Vec<Ik>,
    appeles: Vec<Result<(), appels::Erreur>>,
    micros: Vec<u64>,
    laches: Vec<u64>,
    pcs: Vec<Pc>,
    bail: Option<u64>,
    /// Ordres de couper reçus, écarts gardés.
    coupes: Vec<Coupe>,
    ecarts: Vec<u8>,
    /// Ce que l'app déclare du téléphone.
    declare: Telephone,
}

impl Ajout {
    fn echanger(&mut self, t: &mut Tel) {
        std::mem::swap(&mut self.numero, &mut t.numero);
        std::mem::swap(&mut self.etat, &mut t.etat);
        std::mem::swap(&mut self.disque, &mut t.disque);
        std::mem::swap(&mut self.fils, &mut t.fils);
        std::mem::swap(&mut self.connexion, &mut t.connexion);
    }
}

impl Tel {
    fn profil_neuf(pseudo: &str) -> Profil {
        Profil {
            pseudo: pseudo.to_owned(),
            photo: None,
            langue: Langue::Fr,
            theme: None,
            verrou: None,
            pass: None,
            cle_verifiee: None,
            identites: Vec::new(),
            telephone: None,
            vignette: None,
            inconnus: Default::default(),
        }
    }

    /// Téléphone d'un compte qui vient d'être créé : ses deux coffres au numéro 1 chez le
    /// serveur, rien sur l'appareil.
    fn neuf(numero: usize, pseudo: &'static str) -> Self {
        let o = Ouverture {
            profil: Coffre::ouvrir(0, None),
            prive: Coffre::ouvrir(0, None),
            appareil: None,
            compte: format!("empreinte-{pseudo}"),
            enregistrements: Vec::new(),
            discussions: Vec::new(),
            hote: HOTE.to_owned(),
            jetons: None,
            departs: Vec::new(),
            ecarts: Vec::new(),
            telephone: Telephone::default(),
            hors_ligne: None,
            ancre: None,
            demarrage: None,
        };
        Self {
            ajouts: BTreeMap::new(),
            identites: BTreeMap::new(),
            numero,
            pseudo,
            m: App::nouvelle(o),
            profil: (1, Self::profil_neuf(pseudo).en_json().unwrap().to_vec()),
            prive: (1, Prive::default().en_json().unwrap().to_vec()),
            ik: None,
            vus: [0; 2],
            copies: [None, None],
            etat: None,
            jetons: None,
            disque: BTreeMap::new(),
            connexion: None,
            connexions: 0,
            reveil: None,
            file: VecDeque::new(),
            journal: Vec::new(),
            demande: 0,
            profil_coupe: false,
            prive_coupe: false,
            puce: None,
            tenir_etat: false,
            conflit: false,
            etats_tenus: Vec::new(),
            ouvertes: BTreeMap::new(),
            fins: BTreeMap::new(),
            trouves: BTreeMap::new(),
            suggestions: BTreeMap::new(),
            relevees: BTreeMap::new(),
            convs: BTreeMap::new(),
            faits: BTreeMap::new(),
            fils: BTreeMap::new(),
            dits: BTreeMap::new(),
            contenus: Vec::new(),
            pieces: BTreeMap::new(),
            terminees: Vec::new(),
            sons: Vec::new(),
            manques: Vec::new(),
            appeles: Vec::new(),
            micros: Vec::new(),
            laches: Vec::new(),
            pcs: Vec::new(),
            bail: None,
            coupes: Vec::new(),
            ecarts: Vec::new(),
            declare: Telephone::default(),
        }
    }

    /// L'app relancée sur le même téléphone : coffres du serveur, numéros retenus,
    /// enregistrements, réserve de jetons.
    fn relance(self) -> Self {
        let enregistrement = |(boite, (version, octets)): (&[u8; 16], &(u64, Vec<u8>))| {
            let octets = Zeroizing::new(octets.clone());
            Enregistrement {
                boite: *boite,
                version: *version,
                octets,
            }
        };
        let fil =
            |((ik, cle), octets): (&(Ik, Option<u64>), &Vec<u8>)| discussions::Enregistrement {
                ik: *ik,
                cle: *cle,
                octets: Zeroizing::new(octets.clone()),
            };
        let o = Ouverture {
            profil: Coffre::ouvrir(self.vus[0], self.copies[0].clone()),
            prive: Coffre::ouvrir(self.vus[1], self.copies[1].clone()),
            appareil: self.etat.clone().map(Zeroizing::new),
            compte: format!("empreinte-{}", self.pseudo),
            enregistrements: self.disque.iter().map(enregistrement).collect(),
            discussions: self.fils.iter().map(fil).collect(),
            hote: HOTE.to_owned(),
            jetons: self.jetons.clone().map(Zeroizing::new),
            departs: Vec::new(),
            ecarts: self.ecarts.clone(),
            telephone: self.declare.clone(),
            hors_ligne: None,
            ancre: None,
            demarrage: None,
        };
        Self {
            m: App::nouvelle(o),
            profil: self.profil,
            prive: self.prive,
            vus: self.vus,
            copies: self.copies,
            etat: self.etat,
            jetons: self.jetons,
            disque: self.disque,
            fils: self.fils,
            ecarts: self.ecarts,
            declare: self.declare,
            ajouts: self.ajouts,
            ..Self::neuf(self.numero, self.pseudo)
        }
    }

    fn prive(&self) -> Prive {
        Prive::de_json(&self.prive.1).unwrap()
    }

    /// Clé d'identité du compte, connue depuis l'ouverture.
    fn ik(&self) -> Ik {
        self.ik.expect("pas ouvert")
    }

    fn son(&self) -> Option<Son> {
        let son = self.sons.last().copied().flatten();
        son.filter(|s| matches!(s, Son::Retour | Son::Sonnerie))
    }

    fn pc(&self) -> &Pc {
        self.pcs.last().expect("aucune connexion")
    }

    /// Tout micro ouvert est arrêté.
    fn eteint(&self) -> bool {
        self.micros.iter().all(|e| self.laches.contains(e))
    }

    fn rang(&self, quoi: &str) -> usize {
        let r = self.journal.iter().position(|x| x == quoi);
        r.unwrap_or_else(|| panic!("{quoi} absent de {:?}", self.journal))
    }

    fn lire(coffre: &CoffreServeur) -> Lu {
        Lu::Coffre {
            version: coffre.0,
            json: Some(Zeroizing::new(coffre.1.clone())),
        }
    }

    fn sceller(coffre: &mut CoffreServeur, si_version: u64, version: u64, json: &[u8]) -> Ecrit {
        if si_version != coffre.0 {
            return Ecrit::Conflit(Some(coffre.0));
        }
        *coffre = (version, json.to_vec());
        Ecrit::Ok(version)
    }

    /// Ce que l'app fait d'une action ; la réponse, s'il y en a une, rejoint la file.
    fn faire(&mut self, srv: &mut Serveur, a: Action) {
        use coffres::Action as K;
        let e = match a {
            Action::Ouverte { demande, resultat } => {
                self.ouvertes.insert(demande, resultat);
                return;
            }
            Action::Reveiller { a } => return self.reveil = Some(a),
            Action::Couper(c) => return self.coupes.push(c),
            Action::Ecarts { octets } => return self.ecarts = octets,
            Action::HorsLigne { .. } | Action::Ancre { .. } => return,
            Action::Profil(K::Lire { requete }) => {
                self.journal.push("profil lu".into());
                let resultat = match self.profil_coupe {
                    true => Lu::Echec(Echec::HorsLigne),
                    false => Self::lire(&self.profil),
                };
                Evenement::Profil(profil::Evenement::Lu { requete, resultat })
            }
            Action::Profil(K::Sceller {
                requete,
                si_version,
                version,
                json,
            }) => {
                self.journal.push("profil écrit".into());
                Profil::de_json(&json).expect("profil écrit illisible");
                let resultat = match self.profil_coupe {
                    true => Ecrit::Echec(Echec::HorsLigne),
                    false => Self::sceller(&mut self.profil, si_version, version, &json),
                };
                Evenement::Profil(profil::Evenement::Ecrit { requete, resultat })
            }
            Action::Profil(K::Retenir { rangement, version }) => {
                assert!(version > self.vus[0], "numéro retenu en arrière");
                self.vus[0] = version;
                self.copies[0] = Some(Zeroizing::new(self.profil.1.clone()));
                let ok = true;
                Evenement::Profil(profil::Evenement::Retenu { rangement, ok })
            }
            Action::Profil(K::Fait { demande, resultat }) => {
                self.faits.insert(demande, resultat);
                return;
            }
            Action::Contacts(a) => match self.contacts(srv, a) {
                Some(e) => Evenement::Contacts(e),
                None => return,
            },
            Action::Appels(a) => return self.appels(a),
            Action::DiscussionsDe { id, action } => {
                match self.au_nom(id, |x| x.discussions(srv, action)) {
                    Some(evenement) => Evenement::DiscussionsDe { id, evenement },
                    None => return,
                }
            }
            Action::Discussions(a) => match self.discussions(srv, a) {
                Some(e) => Evenement::Discussions(e),
                None => return,
            },
        };
        self.file.push_back(e);
    }

    fn au_nom<T>(&mut self, id: Id, f: impl FnOnce(&mut Self) -> T) -> T {
        let numero = 100 * (self.numero + 1) + self.ajouts.len();
        let neuf = Ajout {
            numero,
            ..Ajout::default()
        };
        let mut x = self.ajouts.remove(&id).unwrap_or(neuf);
        x.echanger(self);
        let r = f(self);
        x.echanger(self);
        self.ajouts.insert(id, x);
        r
    }

    fn contacts(&mut self, srv: &mut Serveur, a: contacts::Action) -> Option<contacts::Evenement> {
        use coffres::Action as K;
        use contacts::{Action as C, Evenement as E};
        Some(match a {
            C::Identite { demande, resultat } => {
                self.identites.insert(demande, resultat);
                return None;
            }
            C::De { id, action } => {
                let e = self.au_nom(id, |x| x.contacts(srv, *action))?;
                let evenement = Box::new(e);
                E::De { id, evenement }
            }
            // D'un bloc ; la note n'est pas relue dans ces essais.
            C::Depart { ecriture, .. } => {
                self.etat = None;
                self.disque.clear();
                self.fils.clear();
                let ok = true;
                E::DepartRange { ecriture, ok }
            }
            C::Qr { .. } | C::Lien { .. } | C::EtatLien { .. } => {
                panic!("aucun QR ni lien dans ces essais")
            }
            C::Reveiller { .. } => panic!("réveil d'un organe rendu à l'app"),
            C::Requete { requete, quoi } => {
                let route = match quoi.route.strip_prefix("requests/") {
                    Some(x) if x.ends_with("/key") => KP.to_owned(),
                    Some(x) if x.ends_with("/read") => LIRE.to_owned(),
                    Some(x) if x.ends_with("/ack") => ACCUSE.to_owned(),
                    Some(_) => DEPOT.to_owned(),
                    None => quoi.route.clone(),
                };
                self.journal.push(route);
                let reponse = srv.repondre(self.pseudo, &quoi);
                E::Reponse { requete, reponse }
            }
            C::Coffre(K::Lire { requete }) => {
                self.journal.push("privé lu".into());
                let resultat = Self::lire(&self.prive);
                E::CoffreLu { requete, resultat }
            }
            C::Coffre(K::Sceller {
                requete,
                si_version,
                version,
                json,
            }) => {
                self.journal.push("privé écrit".into());
                Prive::de_json(&json).expect("coffre écrit illisible");
                let resultat = match self.prive_coupe {
                    true => coffres::Ecrit::Echec(coffres::Echec::Autre),
                    false => Self::sceller(&mut self.prive, si_version, version, &json),
                };
                E::CoffreEcrit { requete, resultat }
            }
            C::Coffre(K::Retenir { rangement, version }) => {
                assert!(version > self.vus[1], "numéro retenu en arrière");
                self.vus[1] = version;
                self.copies[1] = Some(Zeroizing::new(self.prive.1.clone()));
                let ok = true;
                E::CoffreRetenu { rangement, ok }
            }
            C::Coffre(K::Fait { .. }) => panic!("fin tenue par les contacts"),
            C::Appareil { ecriture, octets } if self.tenir_etat => {
                self.etats_tenus.push((ecriture, octets.to_vec()));
                return None;
            }
            C::Appareil { ecriture, octets } => {
                self.etat = Some(octets.to_vec());
                let ok = true;
                E::AppareilRange { ecriture, ok }
            }
            C::Jetons { ecriture, octets } => {
                self.jetons = Some(octets.to_vec());
                let ok = true;
                E::JetonsRanges { ecriture, ok }
            }
            C::Reponse { demande, resultat }
            | C::Demandee { demande, resultat }
            | C::Tranchee { demande, resultat }
            | C::CoffreRelu { demande, resultat }
            | C::CoffreModifie { demande, resultat } => {
                assert!(self.fins.insert(demande, resultat).is_none());
                return None;
            }
            C::Vignette { .. } => unreachable!("passée aux discussions"),
            C::Photos { .. } => unreachable!("aucune photo"),
            C::Moment(_) => unreachable!("aucun Moment"),
            C::Trouve { demande, resultat } => {
                self.trouves.insert(demande, resultat.expect("recherche"));
                return None;
            }
            C::Suggestions { demande, resultat } => {
                self.suggestions
                    .insert(demande, resultat.expect("suggestions"));
                return None;
            }
            C::Relevees { demande, resultat } => {
                self.relevees.insert(demande, resultat.expect("relève"));
                return None;
            }
            C::Conversations(a) => E::Conversations(self.conversations(srv, a)?),
        })
    }

    fn conversations(
        &mut self,
        srv: &mut Serveur,
        a: conversations::Action,
    ) -> Option<conversations::Evenement> {
        use conversations::{Action as V, Evenement as E};
        Some(match a {
            V::Reveiller { .. } => panic!("réveil d'un organe rendu à l'app"),
            V::Appel { .. } | V::Relais { .. } => panic!("message d'appel rendu à l'app"),
            V::Jeton { .. } | V::Blocages { .. } | V::Coffre { .. } | V::DeposerDemande { .. } => {
                panic!("action tenue par les contacts")
            }
            V::Connecter { connexion } => {
                self.journal.push("connecté".into());
                self.connexion = Some(connexion);
                self.connexions += 1;
                srv.connecter(self.numero);
                E::Ouverte { connexion }
            }
            V::Fermer { .. } => {
                self.connexion = None;
                return None;
            }
            V::Envoyer { octets, .. } => {
                srv.boite_recu(self.numero, &octets);
                return None;
            }
            V::Ranger {
                ecriture,
                boite,
                octets,
                version,
                fin: _,
            } => {
                self.journal.push("rangé".into());
                let libre = !self.conflit;
                let issue = if libre && self.disque.get(&boite).map_or(0, |d| d.0) == version {
                    self.disque.insert(boite, (version + 1, octets.to_vec()));
                    Issue::Ok
                } else {
                    Issue::Conflit
                };
                E::Range { ecriture, issue }
            }
            V::Effacer { ecriture, boite } => {
                self.disque.remove(&boite);
                let issue = Issue::Ok;
                E::Range { ecriture, issue }
            }
            V::Message { .. } => panic!("message rendu à l'app"),
            V::Revenu { .. } | V::Rentre { .. } | V::Manque { .. } => {
                panic!("retour rendu à l'app")
            }
            V::Reponse { demande, resultat } => {
                assert!(demande < 1 << 62, "numéro de la machine rendu à l'app");
                self.convs.insert(demande, resultat.map(|_| ()));
                return None;
            }
            V::Terminee { ik } => {
                self.terminees.push(ik);
                return None;
            }
            V::Signaler(_) | V::Statut(_) | V::Groupe { .. } => return None,
            V::Fichier { .. } => panic!("fichier tenu par la machine"),
            V::AccueilCanal { .. } => panic!("aucun lien de canal ouvert"),
            V::LienGroupe { .. } => panic!("aucun lien de groupe créé"),
        })
    }

    fn discussions(
        &mut self,
        srv: &mut Serveur,
        a: discussions::Action,
    ) -> Option<discussions::Evenement> {
        use discussions::{Action as D, Evenement as E};
        let ok = true;
        Some(match a {
            D::Ranger {
                ecriture,
                ik,
                lignes,
            } => {
                for discussions::Rangement { cle, octets, .. } in lignes {
                    match octets {
                        Some(o) => self.fils.insert((ik, cle), o.to_vec()),
                        None => self.fils.remove(&(ik, cle)),
                    };
                }
                E::Range { ecriture, ok }
            }
            D::Effacer { ecriture, ik } => {
                self.fils.retain(|(k, _), _| *k != ik);
                E::Range { ecriture, ok }
            }
            D::Reponse { demande, resultat } => {
                assert!(self.dits.insert(demande, resultat).is_none());
                return None;
            }
            D::Contenu { contenu, .. } => {
                self.contenus.push(contenu);
                return None;
            }
            D::Suspect { .. } => panic!("bouclier tenu par la machine"),
            D::GestePerdu { .. } => return None,
            D::Signer {
                demande, enonce, ..
            } => {
                let preuve = self.puce.map(|g| {
                    let c = p256::ecdsa::SigningKey::from_slice(&[g; 32]).unwrap();
                    let s: p256::ecdsa::Signature = c.sign(&enonce);
                    (puce(g), s.to_der().as_bytes().to_vec())
                });
                E::Signe { demande, preuve }
            }
            D::Jeter { .. } => panic!("aucun gros fichier ici"),
            D::Fichier {
                demande,
                ik,
                piece,
                quoi,
            } => {
                let srv = Some(&mut srv.fichiers);
                let reponse = fichiers::app(&mut self.pieces, srv, (ik, piece), quoi);
                E::Fichier { demande, reponse }
            }
            D::Remis { .. }
            | D::Entrer { .. }
            | D::Ecrire { .. }
            | D::Oublier { .. }
            | D::Serveur { .. }
            | D::Reveiller { .. } => {
                panic!("action de la machine rendue à l'app")
            }
        })
    }

    /// Messages de l'autre, dans l'ordre du fil.
    fn recus(&self, ik: &Ik) -> Vec<String> {
        let l = self.m.discussions().unwrap().fil(ik);
        let texte = |l: &Ligne| match &l.corps {
            Corps::Texte { x, .. } => x.to_string(),
            _ => "-".into(),
        };
        l.filter(|l| !l.moi).map(texte).collect()
    }

    /// Faux micro et faux WebRTC.
    fn appels(&mut self, a: appels::Action) {
        use appels::{Action as P, Evenement as E};
        let e = match a {
            P::Reveiller { .. } => panic!("réveil d'un organe rendu à l'app"),
            P::Signaler { .. } | P::Relais { .. } => panic!("message d'appel rendu à l'app"),
            P::Appele { resultat, .. } => return self.appeles.push(resultat),
            P::Media { essai, video, .. } => {
                self.micros.push(essai);
                let camera = Some(video);
                E::Media { essai, camera }
            }
            P::Lacher { essai } => {
                assert!(self.micros.contains(&essai) && !self.laches.contains(&essai));
                return self.laches.push(essai);
            }
            P::Paire { qui, paire, quoi } => {
                let decrit = |sorte| E::Decrit {
                    qui,
                    paire,
                    sorte,
                    sdp: SDP.to_owned(),
                };
                let candidat = E::Candidat {
                    qui,
                    paire,
                    candidat: appels::Candidat {
                        candidat: CANDIDAT.to_owned(),
                        mid: Some("0".into()),
                        ligne: Some(0),
                    },
                };
                let rendu = match quoi {
                    Paire::Ouvrir {
                        essai,
                        relais,
                        direct,
                        offre,
                        ..
                    } => {
                        assert!(self.micros.contains(&essai) && !self.laches.contains(&essai));
                        self.pcs.push(Pc {
                            n: paire,
                            direct,
                            relais: relais.username,
                            distante: false,
                            candidats: 0,
                            fermee: false,
                        });
                        offre.then(|| decrit(Description::Offre))
                    }
                    q => {
                        let pc = self.pcs.iter_mut().find(|p| p.n == paire).unwrap();
                        assert!(!pc.fermee, "action pour une connexion fermée");
                        match q {
                            Paire::Distante { sorte, .. } => {
                                pc.distante = true;
                                (sorte == Description::Offre).then(|| decrit(Description::Reponse))
                            }
                            Paire::Candidat(_) => {
                                pc.candidats += 1;
                                None
                            }
                            _ => {
                                pc.fermee = true;
                                None
                            }
                        }
                    }
                };
                let Some(d) = rendu else {
                    return;
                };
                self.file.push_back(Evenement::Appels(d));
                candidat
            }
            P::Son(s) => return self.sons.push(s),
            P::Permis { jusqu_a } => return self.bail = jusqu_a,
            P::Manque { qui, .. } => return self.manques.push(qui.ik),
            P::Copier { .. } => return,
            P::Change { .. } => return,
        };
        self.file.push_back(Evenement::Appels(e));
    }
}

struct Monde {
    srv: Serveur,
    tels: Vec<Tel>,
    /// Horloge monotone commune (ms).
    t: u64,
}

impl Monde {
    /// Deux comptes neufs, « alice » et « bob », pas encore ouverts.
    fn nouveau() -> Self {
        Self {
            srv: Serveur::nouveau(),
            tels: vec![Tel::neuf(A, "alice"), Tel::neuf(B, "bob")],
            t: 0,
        }
    }

    /// Vraie heure, celle du serveur.
    fn heure(&self) -> u64 {
        u64::from(JOUR) * JOUR_MS + 5000 + self.t
    }

    /// Donne l'événement et rend les actions, sans rien en faire.
    fn brut(&mut self, i: usize, e: Evenement) -> Vec<Action> {
        // Un compte tout neuf vient d'être créé : le serveur a déjà répondu.
        let neuf = self.tels[i].profil.0 == 0 || self.tels[i].prive.0 == 0;
        let m = Moment {
            t: self.t,
            date_ms: (neuf || datee(&e)).then(|| self.heure()),
            alea: 0,
        };
        self.tels[i].m.traiter(&m, e)
    }

    fn faire(&mut self, i: usize, actions: Vec<Action>) {
        for a in actions {
            self.tels[i].faire(&mut self.srv, a);
        }
    }

    /// Jusqu'à ce que plus rien ne bouge : réponses des apps, trames du serveur.
    fn tourner(&mut self) {
        loop {
            let mut bouge = false;
            for i in 0..self.tels.len() {
                if let Some(connexion) = self.tels[i].connexion {
                    let (pour_moi, reste): (Vec<_>, Vec<_>) =
                        std::mem::take(&mut self.srv.courrier)
                            .into_iter()
                            .partition(|x| x.0 == self.tels[i].numero);
                    self.srv.courrier = reste;
                    for (_, octets) in pour_moi {
                        let e = conversations::Evenement::Recu { connexion, octets };
                        let e = contacts::Evenement::Conversations(e);
                        self.tels[i].file.push_back(Evenement::Contacts(e));
                    }
                }
                let ids: Vec<Id> = self.tels[i].ajouts.keys().copied().collect();
                for id in ids {
                    let x = &self.tels[i].ajouts[&id];
                    let (Some(connexion), numero) = (x.connexion, x.numero) else {
                        continue;
                    };
                    let l = std::mem::take(&mut self.srv.courrier);
                    for (n, octets) in l {
                        if n != numero {
                            self.srv.courrier.push((n, octets));
                            continue;
                        }
                        let e = conversations::Evenement::Recu { connexion, octets };
                        let e = de(id, contacts::Evenement::Conversations(e));
                        self.tels[i].file.push_back(Evenement::Contacts(e));
                    }
                }
                while let Some(e) = self.tels[i].file.pop_front() {
                    bouge = true;
                    let actions = self.brut(i, e);
                    self.faire(i, actions);
                }
            }
            if !bouge {
                return;
            }
        }
    }

    fn ev(&mut self, i: usize, e: Evenement) {
        let actions = self.brut(i, e);
        self.faire(i, actions);
        self.tourner();
    }

    /// Le temps passe : chaque réveil échu sonne, dans l'ordre.
    fn avancer(&mut self, ms: u64) {
        let fin = self.t + ms;
        for _ in 0..100_000 {
            let echu = |x: &Tel| x.reveil.filter(|a| *a <= fin);
            let Some((a, i)) = (0..self.tels.len())
                .filter_map(|i| echu(&self.tels[i]).map(|a| (a, i)))
                .min()
            else {
                self.t = fin;
                return;
            };
            self.t = self.t.max(a);
            self.tels[i].reveil = None;
            self.ev(i, Evenement::Heure);
        }
        panic!("réveils sans fin");
    }

    fn numero(&mut self, i: usize) -> u64 {
        self.tels[i].demande += 1;
        self.tels[i].demande
    }

    fn ouvrir(&mut self, i: usize) -> Result<(), Erreur> {
        let demande = self.numero(i);
        self.ev(i, Evenement::Ouvrir { demande });
        let x = &mut self.tels[i];
        let m = x.m.contacts().and_then(|c| c.conversations());
        if let Some(m) = m {
            x.ik = Some(*m.identite().certificat().ik());
        }
        x.ouvertes.remove(&demande).expect("ouverture sans fin")
    }

    fn contacts(&mut self, i: usize, e: impl FnOnce(u64) -> contacts::Evenement) -> u64 {
        let demande = self.numero(i);
        self.ev(i, Evenement::Contacts(e(demande)));
        demande
    }

    /// Demande aux contacts, et sa fin.
    fn fin(&mut self, i: usize, e: impl FnOnce(u64) -> contacts::Evenement) -> Fin {
        let demande = self.contacts(i, e);
        self.tels[i].fins.remove(&demande).expect("sans fin")
    }

    fn chercher(&mut self, i: usize, pseudo: &str) -> Option<Resultat> {
        let pseudo = pseudo.to_owned();
        let demande = self.contacts(i, |demande| contacts::Evenement::Chercher {
            demande,
            pseudo,
        });
        self.tels[i]
            .trouves
            .remove(&demande)
            .expect("recherche sans fin")
    }

    /// Demande aux discussions, et sa fin.
    fn dire(&mut self, i: usize, e: impl FnOnce(u64) -> discussions::Evenement) -> Dit {
        let demande = self.numero(i);
        self.ev(i, Evenement::Discussions(e(demande)));
        self.tels[i].dits.remove(&demande).expect("sans fin")
    }

    fn envoyer(&mut self, i: usize, j: usize, quoi: Neuf) -> Dit {
        let ik = self.tels[j].ik();
        self.dire(i, |demande| discussions::Evenement::Envoyer {
            demande,
            ik,
            quoi,
            minuteur: 5,
        })
    }

    fn agir(&mut self, i: usize, j: usize, id: [u8; 16], acte: Acte) -> Dit {
        let ik = self.tels[j].ik();
        self.dire(i, |demande| discussions::Evenement::Agir {
            demande,
            ik,
            id,
            acte,
        })
    }

    fn ligne(&self, i: usize, j: usize, id: &[u8; 16]) -> Option<&Ligne> {
        let d = self.tels[i].m.discussions()?;
        d.ligne(&self.tels[j].ik(), id)
    }

    /// Texte envoyé par la discussion, et où il en est.
    fn ecrire(&mut self, i: usize, j: usize, x: &str) -> Result<Suite, Refus> {
        let x = Zeroizing::new(x.to_owned());
        let id = self.envoyer(i, j, Neuf::Texte { x, cite: None })?.unwrap();
        Ok(self.ligne(i, j, &id).unwrap().etat)
    }

    /// Écrit, et pris par la boîte d'envoi.
    fn ecrit(&mut self, i: usize, j: usize, x: &str) -> bool {
        matches!(self.ecrire(i, j, x), Ok(Suite::Confie(_)))
    }

    fn bloquer(&mut self, i: usize, j: usize) -> Evenement {
        let (demande, ik) = (self.numero(i), self.tels[j].ik());
        let nom = "Nom affiché".to_owned();
        let e = conversations::Evenement::Bloquer { demande, ik, nom };
        Evenement::Contacts(contacts::Evenement::Conversations(e))
    }

    fn appels(&mut self, i: usize, e: appels::Evenement) {
        self.ev(i, Evenement::Appels(e));
    }

    fn appeler(&mut self, i: usize, j: usize) -> Result<(), appels::Erreur> {
        let (demande, ik) = (self.numero(i), self.tels[j].ik());
        self.appels(
            i,
            appels::Evenement::Appeler {
                demande,
                qui: qui(ik),
                video: false,
                direct: true,
            },
        );
        self.tels[i].appeles.pop().expect("appel sans réponse")
    }

    fn decrocher(&mut self, i: usize, j: usize) {
        let ik = self.tels[j].ik();
        let direct = true;
        let qui = qui(ik);
        self.appels(
            i,
            appels::Evenement::Decrocher {
                qui,
                video: true,
                direct,
            },
        );
    }

    fn raccrocher(&mut self, i: usize, j: usize) {
        let ik = self.tels[j].ik();
        self.appels(i, appels::Evenement::Raccrocher { qui: qui(ik) });
    }

    fn etat(&self, i: usize, j: usize) -> Etat {
        let v = self.tels[i].m.appel(&qui(self.tels[j].ik()), self.t);
        v.map_or(Etat::Aucun, |v| v.etat)
    }

    /// Trames gardées par le serveur, toutes boîtes confondues.
    fn trames(&self) -> Vec<&Vec<u8>> {
        let l = self.srv.boites.values();
        l.flat_map(|b| b.trames.values()).collect()
    }

    /// Les deux comptes ouverts, contacts l'un de l'autre.
    fn contacts_faits() -> Self {
        let mut m = Self::nouveau();
        assert_eq!((m.ouvrir(A), m.ouvrir(B)), (Ok(()), Ok(())));
        let a = m.chercher(B, "alice").expect("alice");
        let message = "Salut".to_owned();
        let demander = |demande| contacts::Evenement::Demander {
            demande,
            a,
            message,
            malgre_ik: false,
        };
        assert_eq!(m.fin(B, demander), Ok(()));
        let demande = m.contacts(A, |demande| contacts::Evenement::Relever { demande });
        let n = m.tels[A].relevees[&demande][0].n;
        let accepter = |demande| contacts::Evenement::Accepter { demande, n };
        assert_eq!(m.fin(A, accepter), Ok(()));
        m
    }

    /// B appelle A, qui décroche ; la connexion s'établit.
    fn en_appel() -> Self {
        let mut m = Self::contacts_faits();
        assert_eq!(m.appeler(B, A), Ok(()));
        m.decrocher(A, B);
        assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Dans; 2]);
        for (i, j) in [(A, B), (B, A)] {
            let (ik, paire) = (m.tels[j].ik(), m.tels[i].pc().n);
            let etat = EtatLien::Lie;
            let qui = qui(ik);
            m.appels(i, appels::Evenement::Lien { qui, paire, etat });
        }
        m
    }
}

/// Texte présent dans un enregistrement, tel quel ou en base64url.
fn json_contient(v: &Value, quoi: &str) -> bool {
    match v {
        Value::String(s) => {
            let lue = unb64u(s).unwrap_or_default();
            s.contains(quoi) || contient(&lue, quoi.as_bytes())
        }
        Value::Array(l) => l.iter().any(|v| json_contient(v, quoi)),
        Value::Object(o) => o.values().any(|v| json_contient(v, quoi)),
        _ => false,
    }
}

fn contient(dans: &[u8], quoi: &[u8]) -> bool {
    dans.windows(quoi.len()).any(|f| f == quoi)
}

/// Deux comptes neufs s'inscrivent, l'un cherche l'autre, demande, l'autre accepte, ils
/// s'écrivent, s'appellent, l'un bloque l'autre.
#[test]
fn deux_comptes_neufs_de_l_inscription_au_blocage() {
    let mut m = Monde::nouveau();

    // Ouverture : rien avant elle ; le pseudo vient du coffre de profil, l'entrée d'annuaire est
    // « trouvable », le défaut.
    assert!(m.tels[A].m.profil().is_none() && m.tels[A].m.contacts().is_none());
    for i in [A, B] {
        assert_eq!(m.ouvrir(i), Ok(()));
        let x = &m.tels[i];
        assert!(m.srv.fiches.contains_key(x.pseudo));
        assert_eq!(x.prive().premiere.niveau, Some(Niveau::Trouvable));
        let rangs = ["profil lu", "privé lu", "privé écrit", "directory/entry"].map(|q| x.rang(q));
        assert!(rangs.is_sorted(), "{:?}", x.journal);
        // Identité et KeyPackages gardés sur l'appareil ; numéros des coffres retenus.
        assert!(x.etat.is_some() && x.vus == [x.profil.0, x.prive.0]);
        assert!(x.m.contacts().unwrap().conversations().is_some());
        assert_eq!(m.ouvrir(i), Err(Erreur::EnCours));
    }
    let (ika, ikb) = (m.tels[A].ik(), m.tels[B].ik());

    // Recherche : par des jetons anonymes, réserve gardée sur l'appareil.
    assert!(m.chercher(B, "personne").is_none());
    let a = m.chercher(B, "alice").expect("alice");
    assert_eq!((a.fiche.ik, a.pseudo.as_deref()), (ika, Some("alice")));
    assert!(!m.srv.depenses.is_empty() && m.tels[B].jetons.is_some());

    // Demande : conversation gardée avant d'être déposée ; rien chez A avant sa relève.
    let message = "Salut, c'est Bob".to_owned();
    let demander = |demande| contacts::Evenement::Demander {
        demande,
        a,
        message,
        malgre_ik: false,
    };
    assert_eq!(m.fin(B, demander), Ok(()));
    assert!(m.tels[B].rang("rangé") < m.tels[B].rang(DEPOT));
    assert_eq!(m.tels[B].prive().premiere.conversations.len(), 1);
    assert!(m.tels[B].prive().premiere.contacts.is_empty() && m.tels[A].fils.is_empty());
    assert_eq!(m.ecrire(B, A, "trop tôt"), Ok(Suite::Echec));

    // Relève et acceptation : contact des deux côtés, même code de sécurité.
    let demande = m.contacts(A, |demande| contacts::Evenement::Relever { demande });
    let l = m.tels[A].relevees.remove(&demande).unwrap();
    assert_eq!(l.len(), 1);
    assert_eq!(
        (l[0].ik, l[0].pseudo.as_deref(), l[0].message.as_str()),
        (ikb, Some("bob"), "Salut, c'est Bob")
    );
    let n = l[0].n;
    assert_eq!(
        m.fin(A, |demande| contacts::Evenement::Accepter { demande, n }),
        Ok(())
    );
    for (i, ik, pseudo) in [(A, ikb, "bob"), (B, ika, "alice")] {
        let p = m.tels[i].prive();
        assert_eq!(p.premiere.contacts.len(), 1);
        assert_eq!(
            (
                *p.premiere.contacts[0].ik(),
                p.premiere.contacts[0].pseudo()
            ),
            (ik, pseudo)
        );
        assert!(
            m.tels[i]
                .m
                .contacts()
                .unwrap()
                .conversations()
                .unwrap()
                .avec(&ik)
        );
    }
    let code = |i: usize, ik| m.tels[i].m.contacts().unwrap().code_securite(ik);
    assert_eq!(code(A, &ikb).unwrap(), code(B, &ika).unwrap());

    // Messages : remis une fois, dans les deux sens ; le serveur ne garde que du chiffré.
    assert!(m.ecrit(A, B, "bonjour Bob"));
    assert!(m.ecrit(B, A, "bonjour Alice"));
    assert_eq!(m.tels[B].recus(&ika), ["bonjour Bob"]);
    assert_eq!(m.tels[A].recus(&ikb), ["bonjour Alice"]);
    assert!(!m.trames().is_empty());
    // Pas « bob » : trois octets tombent parfois par hasard dans du chiffré.
    for t in m.trames() {
        assert!(!contient(t, b"bonjour") && !contient(t, b"alice"));
    }

    // Appel : B appelle, A sonne ; rien d'un appel n'est gardé par le serveur.
    let (trames, volatiles) = (m.trames().len(), m.srv.volatiles);
    assert_eq!(m.appeler(B, A), Ok(()));
    assert_eq!(
        [m.tels[A].son(), m.tels[B].son()],
        [Some(Son::Sonnerie), Some(Son::Retour)]
    );
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::SansNous, Etat::Dans]);
    assert!(m.srv.volatiles > volatiles && m.trames().len() == trames);
    m.decrocher(A, B);
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Dans; 2]);
    assert_eq!([m.tels[A].son(), m.tels[B].son()], [None, None]);
    for i in [A, B] {
        let pc = m.tels[i].pc();
        // Identifiants du relais demandés par la machine ; direct : personne ne masque.
        assert!(pc.distante && pc.direct && pc.candidats == 1 && pc.relais.starts_with("1:"));
    }
    assert_eq!(m.trames().len(), trames);
    m.raccrocher(B, A);
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Aucun; 2]);
    for i in [A, B] {
        assert!(m.tels[i].pc().fermee && m.tels[i].eteint() && m.tels[i].manques.is_empty());
    }
    // Sans réponse : appel manqué chez A, « absent » chez B.
    assert_eq!(m.appeler(B, A), Ok(()));
    m.avancer(appels::SONNERIE_MS);
    assert_eq!(m.tels[A].manques, [ikb]);
    let b = m.tels[B].m.appel(&qui(ika), m.t).unwrap();
    assert_eq!(
        (b.etat, b.issue),
        (Etat::Aucun, Some(appels::Issue::Absent))
    );
    assert_eq!([m.tels[A].son(), m.tels[B].son()], [None, None]);

    // Blocage pendant un appel : chez A tout de suite, avant toute réponse de l'app.
    assert_eq!(m.appeler(A, B), Ok(()));
    m.decrocher(B, A);
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Dans; 2]);
    let manques = m.tels[A].manques.len();
    let bloquer = m.bloquer(A, B);
    let demande = m.tels[A].demande;
    let actions = m.brut(A, bloquer);
    assert!(m.tels[A].m.appel(&qui(ikb), m.t).is_none());
    let ferme = |a: &Action| matches!(a, Action::Appels(appels::Action::Paire { quoi, .. }) if matches!(quoi, Paire::Fermer));
    let lache = |a: &Action| matches!(a, Action::Appels(appels::Action::Lacher { .. }));
    assert!(actions.iter().any(ferme) && actions.iter().any(lache));
    m.faire(A, actions);
    m.tourner();
    assert_eq!(m.tels[A].convs.remove(&demande), Some(Ok(())));
    // Chez A : bloqué au coffre, plus de contact, plus de conversation, plus rien de gardé.
    let p = m.tels[A].prive();
    assert_eq!(p.bloques, [ikb]);
    assert!(
        p.premiere.contacts.is_empty()
            && p.premiere.conversations.is_empty()
            && m.tels[A].disque.is_empty()
    );
    assert_eq!(p.bloques_infos[0].nom, "Nom affiché");
    // Chez B : « Tu as été bloqué », conversation effacée, appel arrêté, pas d'appel manqué.
    let p = m.tels[B].prive();
    assert_eq!(p.premiere.bloque_par, [ika]);
    assert!(p.premiere.conversations.is_empty() && m.tels[B].disque.is_empty());
    assert!(m.tels[B].m.appel(&qui(ika), m.t).is_none());
    assert!(m.tels[B].terminees.is_empty());
    for i in [A, B] {
        let x = &m.tels[i];
        assert!(x.pc().fermee && x.eteint() && x.son().is_none());
    }
    assert_eq!(
        (m.tels[A].manques.len(), m.tels[B].manques.len()),
        (manques, 0)
    );
    // Plus rien ne passe de B à A : ni message, ni appel, ni demande.
    let (volatiles, sons) = (m.srv.volatiles, m.tels[A].sons.len());
    assert_eq!(m.ecrire(B, A, "encore"), Err(Refus::Absent));
    for i in [A, B] {
        assert!(m.tels[i].m.discussions().unwrap().liste().is_empty());
        assert!(m.tels[i].fils.is_empty());
    }
    assert_eq!(m.appeler(B, A), Ok(()));
    m.avancer(60_000);
    assert!(m.tels[B].m.appel(&qui(ika), m.t).is_none() && m.tels[B].eteint());
    assert_eq!((m.srv.volatiles, m.tels[A].sons.len()), (volatiles, sons));
    let a = m.chercher(B, "alice").expect("alice");
    let message = "Pourquoi ?".to_owned();
    let demander = |demande| contacts::Evenement::Demander {
        demande,
        a,
        message,
        malgre_ik: false,
    };
    assert_eq!(m.fin(B, demander), Err(contacts::Erreur::BloquePar));
}

/// L'ouverture suit l'ordre : profil, coffre privé, inscription, conversations ; une étape
/// ratée l'arrête, la refaire reprend.
#[test]
fn ouverture_dans_l_ordre_profil_coffre_prive_inscription_conversations() {
    let mut m = Monde::contacts_faits();
    let b = m.tels.pop().unwrap().relance();
    m.tels.push(b);
    // Hors ligne : le profil ne se lit pas, rien d'autre n'est tenté.
    m.tels[B].profil_coupe = true;
    assert_eq!(m.ouvrir(B), Err(Erreur::SansHeure));
    assert_eq!(m.tels[B].journal, ["profil lu"]);
    assert!(m.tels[B].m.profil().is_none() && m.tels[B].m.contacts().is_none());
    m.tels[B].profil_coupe = false;
    m.tels[B].journal.clear();
    assert_eq!(m.ouvrir(B), Ok(()));
    let x = &m.tels[B];
    let rangs = ["profil lu", "privé lu", "directory/entry", "connecté"].map(|q| x.rang(q));
    assert!(rangs.is_sorted(), "{:?}", x.journal);
    assert_eq!(x.m.profil().unwrap().pseudo, "bob");
    // Le niveau gardé au coffre est repris ; la conversation d'avant marche.
    assert_eq!(x.prive().premiere.niveau, Some(Niveau::Trouvable));
    assert!(m.ecrit(B, A, "me revoilà"));
    assert_eq!(m.tels[A].recus(&m.tels[B].ik()).len(), 1);
}

/// `comptes.db` rendue d'une sauvegarde d'avant la rencontre : l'app relancée remet ses deux coffres
/// d'elle-même, au-dessus de ce qu'elle a vu ; contacts et conversation sont là.
#[test]
fn coffres_revenus_d_une_sauvegarde_remis_a_l_ouverture() {
    let mut m = Monde::contacts_faits();
    let b = m.tels.pop().unwrap().relance();
    m.tels.push(b);
    let x = &mut m.tels[B];
    let vus = x.vus;
    assert!(vus[1] > 1);
    x.profil = (0, b"ancien".to_vec());
    x.prive = (1, Prive::default().en_json().unwrap().to_vec());
    assert_eq!(m.ouvrir(B), Ok(()));
    let x = &m.tels[B];
    assert!(x.profil.0 > vus[0] && x.prive.0 > vus[1]);
    assert_eq!(x.prive().premiere.contacts.len(), 1);
    assert!(m.ecrit(B, A, "toujours là"));
    assert_eq!(m.tels[A].recus(&m.tels[B].ik()).len(), 1);
}

/// Le niveau choisi ensuite (« introuvable ») est celui de l'ouverture suivante.
#[test]
fn ouverture_au_niveau_garde_au_coffre() {
    let mut m = Monde::nouveau();
    assert_eq!(m.ouvrir(A), Ok(()));
    let inscrire = |demande| contacts::Evenement::Inscrire {
        demande,
        niveau: Niveau::Introuvable,
    };
    assert_eq!(m.fin(A, inscrire), Ok(()));
    let a = m.tels.remove(A).relance();
    m.tels.insert(A, a);
    assert_eq!(m.ouvrir(A), Ok(()));
    let p = m.tels[A].prive();
    assert_eq!(p.premiere.niveau, Some(Niveau::Introuvable));
    assert_eq!(m.srv.fiches["alice"].niveau, "introuvable");
}

/// Un seul réveil pour tous les organes : la frappe d'une recherche (contacts), l'entretien des
/// conversations et la sonnerie d'un appel sonnent chacun à leur heure.
#[test]
fn un_seul_reveil_chaque_organe_a_son_heure() {
    let mut m = Monde::contacts_faits();
    let ika = m.tels[A].ik();
    assert!(m.tels[B].reveil.expect("réveil des conversations") > m.t + 300);
    let debut = "ali".to_owned();
    let demande = m.contacts(B, |demande| contacts::Evenement::Suggerer {
        demande,
        debut,
    });
    assert_eq!(m.tels[B].reveil, Some(m.t + 300), "le plus proche");
    // Tant que l'échéance ne change pas, le réveil n'est pas redit.
    m.tels[B].reveil = None;
    assert!(m.ecrit(B, A, "un mot"));
    assert_eq!(m.tels[B].reveil, None);
    m.tels[B].reveil = Some(m.t + 300);
    assert_eq!(m.appeler(B, A), Ok(()));
    m.avancer(299);
    assert!(m.tels[B].suggestions.is_empty());
    m.avancer(1);
    assert_eq!(
        m.tels[B].suggestions[&demande],
        Some(vec!["alice".to_owned()])
    );
    // L'appel suit son cours pendant ce temps.
    assert!(m.tels[B].m.appel(&qui(ika), m.t).unwrap().appele);
    m.avancer(appels::SONNERIE_MS);
    assert!(!m.tels[B].m.appel(&qui(ika), m.t).unwrap().appele);
    // Une heure en avance : redemandée, rien d'autre.
    let a = m.tels[B].reveil.expect("réveil");
    m.tels[B].reveil = None;
    let trames = m.trames().len();
    m.ev(B, Evenement::Heure);
    assert_eq!((m.tels[B].reveil, m.trames().len()), (Some(a), trames));
    // Les conversations ont le leur : l'entretien passe.
    m.avancer(3_660_000);
    assert!(m.trames().len() > trames, "commit de l'entretien");
}

/// Arrière-plan, premier plan, retour du réseau : donnés aux organes.
#[test]
fn arriere_plan_premier_plan_reseau_revenu_distribues() {
    let mut m = Monde::contacts_faits();
    let lus = |m: &Monde| {
        m.tels[A]
            .journal
            .iter()
            .filter(|x| *x == "privé lu")
            .count()
    };
    let avant = lus(&m);
    m.ev(A, Evenement::ArrierePlan);
    m.ev(A, Evenement::PremierPlan);
    assert_eq!(lus(&m), avant + 1, "coffre privé relu au premier plan");
    // Connexion perdue : au retour du réseau, reprise sans attendre.
    let connexion = m.tels[A].connexion.take().unwrap();
    let e = conversations::Evenement::Fermee {
        connexion,
        code: 1006,
    };
    m.ev(
        A,
        Evenement::Contacts(contacts::Evenement::Conversations(e)),
    );
    let avant = m.tels[A].connexions;
    m.ev(A, Evenement::ReseauRevenu);
    assert_eq!(m.tels[A].connexions, avant + 1);
    assert!(m.ecrit(B, A, "toujours là"));
    assert_eq!(m.tels[A].recus(&m.tels[B].ik()).len(), 1);
}

/// Ce que l'app ne peut pas faire à la place de la machine : forger un message d'appel, fermer
/// un organe seul, envoyer un message d'appel par les conversations.
#[test]
fn evenements_reserves_a_la_machine_refuses() {
    let mut m = Monde::contacts_faits();
    let (ika, ikb) = (m.tels[A].ik(), m.tels[B].ik());
    let sonne = || {
        Box::new(Message::AppelSonne {
            appel: [5; 16],
            video: false,
            pour: vec![0, 1],
        })
    };
    let message = sonne();
    let forge = appels::Evenement::Recu {
        qui: qui(ikb),
        message,
    };
    m.appels(A, forge);
    m.appels(A, appels::Evenement::Oublier { qui: qui(ikb) });
    m.appels(A, appels::Evenement::Fermer);
    assert!(m.tels[A].sons.is_empty() && m.tels[A].m.appel(&qui(ikb), m.t).is_none());
    // Ni un message hors de sa discussion.
    let demande = m.numero(A);
    let trames = m.trames().len();
    let donnees = Zeroizing::new(b"hors du fil".to_vec());
    let e = conversations::Evenement::Ecrire {
        demande,
        ik: ikb,
        donnees: donnees.clone(),
        minuteur: 5,
        retire: None,
    };
    m.ev(
        A,
        Evenement::Contacts(contacts::Evenement::Conversations(e)),
    );
    let e = discussions::Evenement::Recu {
        remise: 1,
        ik: ikb,
        auteur: None,
        donnees,
        minuteur: 5,
        telephone: None,
        preuve: None,
    };
    m.ev(A, Evenement::Discussions(e));
    let e = discussions::Evenement::Oublier { ik: ikb };
    m.ev(A, Evenement::Discussions(e));
    let membres = vec![ikb];
    let e = discussions::Evenement::Membres { ik: ikb, membres };
    m.ev(A, Evenement::Discussions(e));
    assert_eq!(m.trames().len(), trames);
    let volatiles = m.srv.volatiles;
    let demande = m.numero(A);
    let e = conversations::Evenement::SignalerAppel {
        demande,
        ik: ikb,
        message: sonne(),
    };
    m.ev(
        A,
        Evenement::Contacts(contacts::Evenement::Conversations(e)),
    );
    assert_eq!(m.srv.volatiles, volatiles);
    assert!(m.tels[B].sons.is_empty() && m.tels[A].convs.is_empty());
    for e in [contacts::Evenement::Fermer, contacts::Evenement::Heure] {
        m.ev(A, Evenement::Contacts(e));
    }
    m.ev(
        A,
        Evenement::Contacts(contacts::Evenement::Conversations(
            conversations::Evenement::Fermer,
        )),
    );
    m.ev(A, Evenement::Profil(profil::Evenement::Fermer));
    assert!(m.tels[A].m.profil().is_some() && m.tels[A].connexion.is_some());
    // Tout marche encore : message, appel, profil.
    assert!(m.ecrit(A, B, "encore là"));
    assert_eq!(m.appeler(A, B), Ok(()));
    assert_eq!(m.tels[B].son(), Some(Son::Sonnerie));
    let demande = m.numero(A);
    let quoi = Changement::Langue(Langue::En);
    m.ev(
        A,
        Evenement::Profil(profil::Evenement::Changer { demande, quoi }),
    );
    assert_eq!(m.tels[A].faits[&demande], Ok(()));
    assert_eq!(m.tels[A].m.profil().unwrap().langue, Langue::En);
    assert!(m.tels[B].m.appel(&qui(ika), m.t).is_some());
}

/// Signaler et bloquer d'un seul geste raccroche comme bloquer.
#[test]
fn signaler_et_bloquer_raccroche() {
    let mut m = Monde::contacts_faits();
    let ikb = m.tels[B].ik();
    assert_eq!(m.appeler(A, B), Ok(()));
    m.decrocher(B, A);
    let nom = "Nom affiché".to_owned();
    let e = contacts::Evenement::Signaler {
        demande: m.numero(A),
        ik: ikb,
        motif: shhdrop_salon::Motif::Harcelement,
        texte: Box::new([0; shhdrop_salon::TAILLE_TEXTE_SCELLE]),
        photos: 0,
        canal: None,
        puis: Some(contacts::Geste::Bloquer { nom }),
    };
    m.brut(A, Evenement::Contacts(e));
    assert!(m.tels[A].m.appel(&qui(ikb), m.t).is_none());
}

/// Blocage en cours (l'enregistrement de l'appareil pas encore écrit) : un appel du bloqué qui
/// arrive à ce moment ne sonne pas.
#[test]
fn appel_du_bloque_arrive_pendant_le_blocage_ne_sonne_pas() {
    let mut m = Monde::contacts_faits();
    m.tels[A].tenir_etat = true;
    let bloquer = m.bloquer(A, B);
    let demande = m.tels[A].demande;
    m.ev(A, bloquer);
    assert_eq!(m.tels[A].etats_tenus.len(), 1);
    assert_eq!(m.appeler(B, A), Ok(()));
    assert!(m.srv.volatiles > 0, "le serveur relaie encore");
    assert!(m.tels[A].sons.is_empty() && m.tels[A].manques.is_empty());
    assert_eq!(m.etat(A, B), Etat::Aucun);
    // Le blocage se termine.
    m.tels[A].tenir_etat = false;
    let (ecriture, octets) = m.tels[A].etats_tenus.remove(0);
    m.tels[A].etat = Some(octets);
    let ok = true;
    let e = contacts::Evenement::AppareilRange { ecriture, ok };
    m.ev(A, Evenement::Contacts(e));
    assert_eq!(m.tels[A].convs.remove(&demande), Some(Ok(())));
    m.avancer(120_000);
    assert!(m.tels[A].sons.is_empty() && m.tels[A].manques.is_empty());
    assert!(m.tels[B].m.appel(&qui(m.tels[A].ik()), m.t).is_none() && m.tels[B].eteint());
}

/// La conversation d'un appel en cours disparaît sans annonce (boîte purgée) : au réabonnement,
/// « Conversation terminée », et l'appel s'arrête.
#[test]
fn conversation_terminee_pendant_un_appel_l_appel_s_arrete() {
    let mut m = Monde::en_appel();
    let (ika, ikb) = (m.tels[A].ik(), m.tels[B].ik());
    m.srv.boites.clear();
    m.srv.abonnes.clear();
    let connexion = m.tels[B].connexion.take().unwrap();
    let e = conversations::Evenement::Fermee {
        connexion,
        code: 1006,
    };
    m.ev(
        B,
        Evenement::Contacts(contacts::Evenement::Conversations(e)),
    );
    assert_eq!(m.etat(B, A), Etat::Dans);
    m.ev(B, Evenement::ReseauRevenu);
    assert_eq!(m.tels[B].terminees, [ika]);
    assert!(m.tels[B].m.appel(&qui(ika), m.t).is_none());
    assert!(m.tels[B].pc().fermee && m.tels[B].eteint() && m.tels[B].manques.is_empty());
    assert!(m.tels[B].prive().premiere.bloque_par.is_empty());
    // A, sans nouvelle : l'autre est retiré, puis A raccroche.
    assert_eq!(
        m.tels[A].m.appel(&qui(ikb), m.t).map(|v| v.etat),
        Some(Etat::Dans)
    );
}

/// L'autre rentre depuis un autre appareil pendant l'appel : raccroché, le téléphone encore en
/// ligne est peut-être celui qu'il a remplacé.
#[test]
fn autre_revenu_pendant_un_appel_raccroche() {
    let mut m = Monde::en_appel();
    let mut b = m.tels.remove(B);
    b.disque.clear();
    m.tels.insert(B, b.relance());
    assert_eq!(m.ouvrir(B), Ok(()));
    assert_ne!(m.etat(A, B), Etat::Dans);
    assert!(m.tels[A].pc().fermee && m.tels[A].eteint());
}

/// « Se déconnecter » : appel raccroché, connexion fermée, plus rien dans la machine, plus rien
/// n'est traité.
#[test]
fn se_deconnecter_tout_est_lache_plus_rien_n_est_traite() {
    let mut m = Monde::en_appel();
    let ikb = m.tels[B].ik();
    let (lies, connexion) = (m.tels[A].pc().n, m.tels[A].connexion);
    assert!(connexion.is_some());
    m.ev(A, Evenement::Fermer);
    let a = &m.tels[A];
    assert!(a.m.profil().is_none() && a.m.contacts().is_none());
    assert!(a.m.appel(&qui(ikb), m.t).is_none());
    assert!(a.pc().n == lies && a.pc().fermee && a.eteint() && a.connexion.is_none());
    // Ce que l'app garde encore, à effacer par elle.
    assert!(a.etat.is_some() && !a.disque.is_empty() && a.jetons.is_some() && a.vus[1] > 0);
    // Plus rien n'est traité.
    let reveil = m.tels[A].reveil;
    m.tels[A].journal.clear();
    let ik = ikb;
    let evenements = [
        Evenement::Heure,
        Evenement::PremierPlan,
        Evenement::ReseauRevenu,
        Evenement::Contacts(contacts::Evenement::Relever { demande: 99 }),
        Evenement::Profil(profil::Evenement::Relire { demande: 99 }),
        Evenement::Appels(appels::Evenement::Raccrocher { qui: qui(ik) }),
    ];
    for e in evenements {
        assert!(m.brut(A, e).is_empty());
    }
    assert_eq!(m.ouvrir(A), Err(Erreur::Ferme));
    assert!(m.tels[A].journal.is_empty() && m.tels[A].reveil == reveil);
    // L'autre voit le lien direct tomber, puis raccroche.
    let (qui, paire, etat) = (qui(m.tels[A].ik()), m.tels[B].pc().n, EtatLien::Coupe);
    m.appels(B, appels::Evenement::Lien { qui, paire, etat });
    m.avancer(appels::ABSENT_MS + 10_000);
    assert_eq!(m.etat(B, A), Etat::Aucun);
    assert!(m.tels[B].eteint());
}

/// Un appel qui sonne, une personne en cours de reconnaissance : la machine n'en garde rien.
#[test]
fn se_deconnecter_n_oublie_aucun_contact() {
    let mut m = Monde::contacts_faits();
    let ikb = m.tels[B].ik();
    assert_eq!(m.appeler(A, B), Ok(()));
    let reconnue = preuve::Reconnue::nouvelle(ikb, puce(7), None).unwrap();
    let e = contacts::Evenement::Reconnaitre {
        demande: 99,
        reconnue,
    };
    m.brut(A, Evenement::Contacts(e));
    m.ev(A, Evenement::Fermer);
    assert_eq!(m.tels[A].m.contrats(m.t), []);
}

// ------------------------------------------------------------ garde-fous

const ETEINT: Constat = Constat {
    micro: Micro::Ferme,
    camera: false,
    son: None,
};
const PARLE: Constat = Constat {
    micro: Micro::Ouvert,
    ..ETEINT
};

impl Monde {
    /// Ce que le téléphone fait vraiment ; rend l'ordre de couper reçu, s'il y en a un.
    fn constat(&mut self, i: usize, fait: Constat) -> Option<Coupe> {
        self.tels[i].coupes.clear();
        self.ev(i, Evenement::Constat(fait));
        assert!(self.tels[i].coupes.len() < 2);
        self.tels[i].coupes.pop()
    }

    fn noms(&self, i: usize) -> Vec<&'static str> {
        self.tels[i].m.ecarts().iter().map(|x| x.0.nom()).collect()
    }
}

const COUPER_MICRO: Coupe = Coupe {
    micro: true,
    camera: false,
    son: false,
    force: false,
};

/// Le micro resté ouvert après un appel : coupé tout de suite, puis de force après une seconde, et
/// l'écart noté ; aussi avant l'ouverture et après « Se déconnecter », sans rien noter.
#[test]
fn micro_reste_ouvert_apres_l_appel_coupe_puis_de_force() {
    let mut m = Monde::en_appel();
    assert_eq!(m.constat(A, PARLE), None);
    m.raccrocher(A, B);
    assert_eq!(m.tels[A].bail, None);
    assert_eq!(m.constat(A, PARLE), Some(COUPER_MICRO));
    m.avancer(999);
    assert_eq!(m.constat(A, PARLE), Some(COUPER_MICRO));
    assert!(
        m.noms(A).is_empty(),
        "pas encore un écart : le temps de couper"
    );
    m.avancer(1);
    let force = Coupe {
        force: true,
        ..COUPER_MICRO
    };
    for _ in 0..3 {
        assert_eq!(m.constat(A, PARLE), Some(force));
        m.avancer(500);
    }
    assert_eq!(m.noms(A), ["raccrocher"], "une fois");
    assert_eq!(m.constat(A, ETEINT), None);
    // Éteint entre-temps : on repart de l'ordre simple. Muet mais pris : encore un écart.
    let muet = Constat {
        micro: Micro::Muet,
        ..ETEINT
    };
    assert_eq!(m.constat(A, muet), Some(COUPER_MICRO));
    m.ev(A, Evenement::Fermer);
    assert_eq!(m.constat(A, PARLE), Some(COUPER_MICRO));
    m.t += 1000;
    assert_eq!(m.constat(A, PARLE), Some(force));
    assert!(m.noms(A).is_empty(), "rien de noté une fois déconnecté");
    let mut m = Monde::nouveau();
    assert_eq!(m.constat(A, PARLE), Some(COUPER_MICRO), "pas encore ouvert");
}

/// Micro coupé par la personne, toujours ouvert malgré tout : l'appel est raccroché. Une caméra
/// seulement : coupée, jamais raccroché. Jamais rien n'est ouvert.
#[test]
fn micro_coupe_par_la_personne_mais_ouvert_l_appel_est_raccroche() {
    let mut m = Monde::en_appel();
    let qui = qui(m.tels[B].ik());
    assert_eq!(m.constat(A, ETEINT), None, "jamais l'ordre d'ouvrir");
    m.appels(A, appels::Evenement::Micro { qui, actif: false });
    let camera = Constat {
        micro: Micro::Muet,
        camera: true,
        son: None,
    };
    let coupe = |m: &mut Monde, fait| m.constat(A, fait).expect("à couper");
    for _ in 0..4 {
        assert!(coupe(&mut m, camera).camera);
        m.avancer(1000);
    }
    assert_eq!(m.noms(A), ["couper_camera"]);
    let fait = Constat {
        micro: Micro::Muet,
        ..ETEINT
    };
    assert_eq!(m.constat(A, fait), None);
    assert_eq!(coupe(&mut m, PARLE), COUPER_MICRO);
    m.avancer(1000);
    assert!(coupe(&mut m, PARLE).force && m.etat(A, B) == Etat::Dans);
    m.avancer(999);
    coupe(&mut m, PARLE);
    assert_eq!(m.etat(A, B), Etat::Dans);
    m.avancer(1);
    coupe(&mut m, PARLE);
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Aucun; 2]);
    assert_eq!(m.noms(A), ["couper_camera", "couper_micro"]);
    assert!(m.tels[A].eteint());
}

/// Un son qui traîne, puis le micro coupé par la personne : le micro a son temps à lui pour se
/// couper, l'appel n'est pas raccroché.
#[test]
fn son_qui_traine_puis_micro_coupe_l_appel_reste() {
    let mut m = Monde::en_appel();
    let qui = qui(m.tels[B].ik());
    let traine = Constat {
        son: Some(Son::Sonnerie),
        ..PARLE
    };
    for _ in 0..3 {
        m.constat(A, traine);
        m.avancer(1000);
    }
    m.appels(A, appels::Evenement::Micro { qui, actif: false });
    assert!(m.constat(A, PARLE).unwrap().micro);
    assert_eq!(m.etat(A, B), Etat::Dans, "raccroché à tort");
}

/// Le réveil du système ne vient jamais : au premier signe de vie, la sonnerie, l'attente ou
/// l'appel seul qui a trop duré s'arrête, et l'écart est noté.
#[test]
fn reveil_jamais_venu_rien_ne_sonne_ni_ne_dure_sans_fin() {
    let mut m = Monde::contacts_faits();
    assert_eq!(m.appeler(B, A), Ok(()));
    let sonne = |s| Constat {
        son: Some(s),
        ..ETEINT
    };
    assert_eq!(m.constat(A, sonne(Son::Sonnerie)), None);
    assert_eq!(m.constat(B, sonne(Son::Retour)), None);
    assert!(
        m.constat(B, sonne(Son::Sonnerie)).unwrap().son,
        "pas ce son"
    );
    m.t += appels::SONNERIE_MS + 1500;
    // Un fait sans rapport : la machine n'a pas l'heure par un réveil.
    for i in [A, B] {
        let actions = m.brut(i, Evenement::Constat(ETEINT));
        m.faire(i, actions);
    }
    assert_eq!(m.noms(A), ["sonner"]);
    assert_eq!(m.noms(B), ["appeler"]);
    assert_eq!((m.tels[A].son(), m.tels[B].son()), (None, None));
    assert_eq!(m.tels[A].manques.len(), 1, "dit comme un appel manqué");
    assert!(m.tels[B].eteint() && m.tels[B].bail.is_none());
}

/// L'autre disparu, le micro jamais ouvert : avec ses réveils, la machine arrête la sonnerie et
/// l'entrée à l'heure, sans que le veilleur ait à s'en mêler.
#[test]
fn sonnerie_et_entree_finies_a_l_heure_sans_ecart() {
    for decroche in [false, true] {
        let mut m = Monde::contacts_faits();
        let ikb = m.tels[B].ik();
        assert_eq!(m.appeler(B, A), Ok(()));
        if decroche {
            // La demande de micro reste sans réponse.
            m.brut(
                A,
                Evenement::Appels(appels::Evenement::Decrocher {
                    qui: qui(ikb),
                    video: false,
                    direct: true,
                }),
            );
            assert_eq!(m.etat(A, B), Etat::Entree);
        }
        for _ in 0..65 {
            m.t += 1000;
            m.brut(A, Evenement::Heure);
        }
        assert!(m.noms(A).is_empty(), "{:?}", m.noms(A));
        let v = m.tels[A].m.appel(&qui(ikb), m.t);
        assert!(v.is_none_or(|v| v.sonnerie.is_none() && v.etat != Etat::Entree));
    }
}

/// Écarts : contrat et heure, rien d'autre, 50 au plus, gardés d'une relance à l'autre, effacés par
/// « Se déconnecter » ; un nom inconnu ou un enregistrement illisible ne gêne pas.
#[test]
fn ecarts_gardes_sur_l_appareil_50_au_plus_effaces_a_la_deconnexion() {
    let mut m = Monde::contacts_faits();
    for _ in 0..ECARTS_MAX + 5 {
        m.avancer(MINUTE);
        assert!(m.constat(A, PARLE).is_some());
        m.avancer(1000);
        m.constat(A, PARLE);
        m.constat(A, ETEINT);
    }
    let l = m.tels[A].m.ecarts();
    assert_eq!(l.len(), ECARTS_MAX);
    assert_eq!(l[ECARTS_MAX - 1], (Contrat::Raccrocher, m.heure()));
    let garde: Value = serde_json::from_slice(&m.tels[A].ecarts).unwrap();
    assert_eq!(garde.as_array().unwrap().len(), ECARTS_MAX);
    let dernier = serde_json::json!(["raccrocher", m.heure()]);
    assert_eq!(garde[ECARTS_MAX - 1], dernier);
    let a = m.tels.remove(A).relance();
    m.tels.insert(A, a);
    assert_eq!(m.ouvrir(A), Ok(()));
    assert_eq!(m.noms(A).len(), ECARTS_MAX);
    m.ev(A, Evenement::Fermer);
    assert!(m.noms(A).is_empty());
    for (garde, n) in [(&br#"[["futur",1],["sonner",2]]"#[..], 1), (b"{", 0)] {
        m.tels[A].ecarts = garde.to_vec();
        let a = m.tels.remove(A).relance();
        m.tels.insert(A, a);
        assert_eq!(m.noms(A).len(), n);
    }
}

fn ouverture_neuve() -> Ouverture {
    Ouverture {
        departs: Vec::new(),
        ecarts: Vec::new(),
        telephone: Telephone::default(),
        hors_ligne: None,
        ancre: None,
        demarrage: None,
        profil: Coffre::creer(Tel::profil_neuf("alice")),
        prive: Coffre::creer(Prive::default()),
        appareil: None,
        compte: "empreinte-alice".to_owned(),
        enregistrements: Vec::new(),
        discussions: Vec::new(),
        hote: HOTE.to_owned(),
        jetons: None,
    }
}

/// Compte dont les coffres n'ont jamais été écrits : ouvert sans rien lire, le pseudo est celui
/// du profil donné ; « Se déconnecter » pendant l'ouverture la finit.
#[test]
fn compte_jamais_ecrit_ouvert_sans_lecture_fermer_pendant_l_ouverture() {
    let mut m = Monde::nouveau();
    m.tels[A].m = App::nouvelle(ouverture_neuve());
    m.tels[A].profil = (0, Vec::new());
    m.tels[A].prive = (0, Vec::new());
    assert_eq!(m.ouvrir(A), Ok(()));
    let lu = |x: &String| x == "profil lu" || x == "privé lu";
    assert!(!m.tels[A].journal.iter().any(lu));
    assert!(m.srv.fiches.contains_key("alice"));

    let mut m = Monde::nouveau();
    m.tels[A].m = App::nouvelle(ouverture_neuve());
    m.tels[A].profil = (0, Vec::new());
    m.tels[A].prive = (0, Vec::new());
    let demande = m.numero(A);
    let actions = m.brut(A, Evenement::Ouvrir { demande });
    assert!(!actions.is_empty());
    assert_eq!(m.ouvrir(A), Err(Erreur::EnCours));
    m.ev(A, Evenement::Fermer);
    m.faire(A, actions);
    m.tourner();
    assert_eq!(m.tels[A].ouvertes[&demande], Err(Erreur::Ferme));
    assert!(m.srv.fiches.is_empty());
}

/// Sans une seule réponse datée du serveur, rien ne s'ouvre ; à la première, tout s'ouvre.
#[test]
fn heure_inconnue_rien_ne_s_ouvre() {
    let m = Monde::nouveau();
    let mut app = App::nouvelle(ouverture_neuve());
    let ouvrir = |app: &mut App, demande, date_ms| {
        let m = Moment {
            t: 7,
            date_ms,
            alea: 0,
        };
        app.traiter(&m, Evenement::Ouvrir { demande })
    };
    let l = ouvrir(&mut app, 1, None);
    assert!(
        matches!(l[..], [Action::Ouverte { demande: 1, ref resultat }] if *resultat == Err(Erreur::SansHeure))
    );
    assert_eq!(app.heure(7), None);
    let l = ouvrir(&mut app, 2, Some(m.heure()));
    assert!(!l.iter().any(|a| matches!(a, Action::Ouverte { .. })) && !l.is_empty());
    assert_eq!(app.heure(9), Some(m.heure() + 2));
}

/// Heure : la plus tardive des dates du serveur, plus le temps monotone. Une réponse lente, vieille
/// ou rejouée ne la recule pas ; une horloge monotone arrêtée pendant la veille est rattrapée à la
/// réponse suivante, et ce qui aurait dû partir part avant tout le reste.
#[test]
fn heure_du_serveur_jamais_en_arriere_rattrapee_apres_la_veille() {
    let mut m = Monde::contacts_faits();
    let (ika, h) = (m.tels[A].ik(), m.heure());
    let quoi = Neuf::Texte {
        x: Zeroizing::new("une heure".to_owned()),
        cite: None,
    };
    let id = m.envoyer(A, B, quoi).unwrap().unwrap();
    let ids = vec![id];
    m.ev(
        B,
        Evenement::Discussions(discussions::Evenement::Vus { ik: ika, ids }),
    );
    assert!(m.ligne(B, A, &id).unwrap().vu.is_some());
    let fin = m.ligne(B, A, &id).unwrap().fin();
    let t = m.t;
    let mut dater = |dt, date| {
        let t = t + dt;
        let quand = Moment {
            t,
            date_ms: Some(date),
            alea: 0,
        };
        let l = m.tels[B].m.traiter(&quand, Evenement::Constat(ETEINT));
        let l = l.iter().filter(|a| matches!(a, Action::Discussions(_)));
        let efface = l.count() > 0;
        (
            m.tels[B].m.heure(t).unwrap(),
            m.ligne(B, A, &id).is_none(),
            efface,
        )
    };
    for date in [h - 1, h - 3_600_000, 0] {
        assert_eq!(dater(0, date), (h, false, false));
    }
    // Un saut n'est cru qu'à sa deuxième réponse, une minute après.
    assert_eq!(dater(0, fin - 1 - MINUTE), (h, false, false));
    assert_eq!(dater(MINUTE - 1, fin - 2), (h + MINUTE - 1, false, false));
    assert_eq!(dater(MINUTE, fin - 1), (fin - 1, false, false));
    assert_eq!(dater(MINUTE, fin), (fin, true, true));
    assert_eq!(dater(MINUTE, h), (fin, true, false));
}

/// Conversations arrêtées (enregistrement écrit par un autre exemplaire de l'app) : leur réveil
/// passé n'est pas redit sans fin.
#[test]
fn conversations_arretees_plus_de_reveil_perime() {
    let mut m = Monde::contacts_faits();
    m.tels[A].conflit = true;
    assert_eq!(m.ecrire(A, B, "trop tard"), Ok(Suite::Attente));
    m.avancer(2 * 3_600_000);
    assert!(m.tels[A].reveil.is_none_or(|a| a > m.t));
}

/// Une discussion entre deux vrais téléphones : lu, réaction, modification, suppression, message
/// protégé par un code, app relancée ; rien de lisible chez le serveur.
#[test]
fn discussion_de_bout_en_bout() {
    let mut m = Monde::contacts_faits();
    let (ika, ikb) = (m.tels[A].ik(), m.tels[B].ik());
    let texte = |x: &str| Zeroizing::new(x.to_owned());
    let ecrit = |m: &mut Monde, x: &str| {
        let quoi = Neuf::Texte {
            x: texte(x),
            cite: None,
        };
        m.envoyer(A, B, quoi).unwrap().unwrap()
    };
    let [un, deux] = ["premier brouillon", "deuxième"].map(|x| ecrit(&mut m, x));
    m.agir(A, B, un, Acte::Modifier(texte("premier"))).unwrap();
    m.agir(B, A, un, Acte::Reagir("👍".into())).unwrap();
    assert_eq!(m.tels[B].recus(&ika), ["premier", "deuxième"]);
    let l = m.ligne(A, B, &un).unwrap();
    assert!(l.sa_reaction.as_deref() == Some("👍") && l.vu.is_none());
    let vus = discussions::Evenement::Vus {
        ik: ika,
        ids: vec![un],
    };
    m.ev(B, Evenement::Discussions(vus));
    assert!(m.ligne(A, B, &un).unwrap().vu.is_some());
    let supprimer = Acte::Supprimer { pour_deux: true };
    m.agir(B, A, deux, supprimer).unwrap();
    assert!(m.ligne(A, B, &deux).is_none() && m.ligne(B, A, &deux).is_none());

    let quoi = Neuf::Protege {
        genre: Genre::Texte,
        duree_ms: None,
        contenu: Contenu::Texte {
            x: texte("très secret"),
        },
        code: Some(texte("1234")),
        secours: "Message protégé".into(),
    };
    let secret = m.envoyer(B, A, quoi).unwrap().unwrap();
    let ouvrir = |m: &mut Monde, code: &str| {
        let demande = m.numero(A);
        let e = discussions::Evenement::Ouvrir {
            demande,
            ik: ikb,
            id: secret,
            code: Some(texte(code)),
        };
        m.ev(A, Evenement::Discussions(e));
        m.tels[A].dits.remove(&demande)
    };
    let faux = Some(Err(Refus::MauvaisCode { reste: 2 }));
    assert_eq!(ouvrir(&mut m, "0000"), faux);
    // A relancée : même fil, un essai de moins.
    let a = m.tels.remove(A).relance();
    m.tels.insert(A, a);
    assert_eq!(m.ouvrir(A), Ok(()));
    assert_eq!(m.ligne(A, B, &un).unwrap().ma_reaction, None);
    assert_eq!(
        ouvrir(&mut m, "1111"),
        Some(Err(Refus::MauvaisCode { reste: 1 }))
    );
    assert_eq!(ouvrir(&mut m, "1234"), None);
    let contenu = Contenu::Texte {
        x: texte("très secret"),
    };
    assert_eq!(m.tels[A].contenus, [contenu]);
    m.avancer(30_000);
    assert!(m.ligne(A, B, &secret).is_none() && m.ligne(B, A, &secret).is_none());

    // La recherche des copies n'est pas aveugle : elles y sont avant l'échéance.
    let garde = |m: &Monde, i: usize| {
        let x = &m.tels[i];
        let l = x.fils.values().chain(x.disque.values().map(|d| &d.1));
        let mut l = l.map(|o| serde_json::from_slice(o).unwrap());
        l.any(|v| json_contient(&v, "premier"))
    };
    assert!(garde(&m, A) && garde(&m, B));

    // Vu : effacé 7 jours après l'envoi, des deux côtés, copies de la boîte d'envoi comprises.
    m.avancer(8 * JOUR_MS);
    for (i, ik) in [(A, ikb), (B, ika)] {
        assert_eq!(m.tels[i].m.discussions().unwrap().fil(&ik).count(), 0);
        for o in m.tels[i]
            .fils
            .values()
            .chain(m.tels[i].disque.values().map(|d| &d.1))
        {
            let v = serde_json::from_slice(o).unwrap();
            let mots = ["premier", "deuxième", "très secret"];
            assert!(mots.iter().all(|x| !json_contient(&v, x)), "{v}");
        }
    }
    for t in m.trames() {
        assert!(!contient(t, b"premier") && !contient(t, b"secret"));
    }
}

/// Conversation perdue (panne, pas un blocage) : son fil reste lisible jusqu'à ses minuteurs ;
/// bloquer l'efface.
#[test]
fn conversation_perdue_le_fil_reste() {
    let mut m = Monde::contacts_faits();
    let (ika, ikb) = (m.tels[A].ik(), m.tels[B].ik());
    assert!(m.ecrit(A, B, "à garder"));
    let mut b = m.tels.remove(B);
    for (_, octets) in b.disque.values_mut() {
        let mut v: Value = serde_json::from_slice(octets).unwrap();
        v["perdue"] = true.into();
        *octets = serde_json::to_vec(&v).unwrap();
    }
    m.tels.insert(B, b.relance());
    m.ouvrir(B).unwrap();
    let convs = m.tels[B].m.contacts().unwrap().conversations().unwrap();
    assert!(!convs.avec(&ika));
    assert_eq!(m.tels[B].recus(&ika), ["à garder"]);
    let e = m.bloquer(B, A);
    m.ev(B, e);
    assert!(m.tels[B].recus(&ika).is_empty() && m.tels[B].fils.is_empty());
    assert_eq!(m.tels[A].m.discussions().unwrap().fil(&ikb).count(), 0);
}

/// D42-165 : en arrière-plan, un message protégé ouvert est effacé, vocal compris ; un fermé reste.
#[test]
fn protege_ouvert_efface_en_arriere_plan() {
    let mut m = Monde::contacts_faits();
    let ika = m.tels[A].ik();
    let texte = |x: &str| Contenu::Texte {
        x: Zeroizing::new(x.to_owned()),
    };
    let vocal = Contenu::Piece {
        r: Graine::new([5; 32]),
        piece: [6; 16],
        palier: 16,
        mime: "audio/ogg".into(),
        taille: 9,
    };
    let [ferme, lu, ecoute] = [
        (Genre::Texte, None, texte("fermé")),
        (Genre::Texte, None, texte("lu")),
        (Genre::Vocal, Some(90_000), vocal),
    ]
    .map(|(genre, duree_ms, contenu)| {
        let quoi = Neuf::Protege {
            genre,
            duree_ms,
            contenu,
            code: None,
            secours: "Message protégé".into(),
        };
        m.envoyer(A, B, quoi).unwrap().unwrap()
    });
    for id in [lu, ecoute] {
        let demande = m.numero(B);
        let e = discussions::Evenement::Ouvrir {
            demande,
            ik: ika,
            id,
            code: None,
        };
        m.ev(B, Evenement::Discussions(e));
    }
    assert_eq!(m.tels[B].contenus.len(), 2);
    assert!(m.ligne(B, A, &lu).is_some() && m.ligne(B, A, &ecoute).is_some());

    m.ev(B, Evenement::ArrierePlan);
    assert!(m.ligne(B, A, &lu).is_none() && m.ligne(B, A, &ecoute).is_none());
    assert!(m.ligne(B, A, &ferme).is_some());
}

/// D42-168 : le réglage des coches vit dans le coffre privé ; il vaut tout de suite, et après une
/// relance.
#[test]
fn coches_coupees_par_le_coffre() {
    let mut m = Monde::contacts_faits();
    let regler = |m: &mut Monde, oui| {
        let r = m.fin(B, |demande| contacts::Evenement::MasquerVu { demande, oui });
        assert_eq!(r, Ok(()));
    };
    let lu_par_b = |m: &mut Monde| {
        let ik = m.tels[A].ik();
        let quoi = Neuf::Texte {
            x: Zeroizing::new("salut".to_owned()),
            cite: None,
        };
        let id = m.envoyer(A, B, quoi).unwrap().unwrap();
        let vus = discussions::Evenement::Vus { ik, ids: vec![id] };
        m.ev(B, Evenement::Discussions(vus));
        let l = m.ligne(A, B, &id).unwrap();
        assert!(l.vu.is_some());
        m.tels[A].m.discussions().unwrap().vu_montre(l).is_some()
    };
    assert!(lu_par_b(&mut m));
    // Dans l'autre sens : un message de B vu par A, que B ne voit plus lu dès le réglage.
    let (ika, ikb) = (m.tels[A].ik(), m.tels[B].ik());
    let quoi = Neuf::Texte {
        x: Zeroizing::new("de B".to_owned()),
        cite: None,
    };
    let id = m.envoyer(B, A, quoi).unwrap().unwrap();
    let vus = discussions::Evenement::Vus {
        ik: ikb,
        ids: vec![id],
    };
    m.ev(A, Evenement::Discussions(vus));
    let b_voit = |m: &Monde| {
        let d = m.tels[B].m.discussions().unwrap();
        d.vu_montre(d.ligne(&ika, &id).unwrap()).is_some()
    };
    assert!(b_voit(&m));
    regler(&mut m, true);
    assert!(!b_voit(&m));
    assert!(!lu_par_b(&mut m));
    let b = m.tels.remove(B).relance();
    m.tels.insert(B, b);
    assert_eq!(m.ouvrir(B), Ok(()));
    assert!(!lu_par_b(&mut m));
    regler(&mut m, false);
    assert!(lu_par_b(&mut m));
}

fn de(id: Id, e: contacts::Evenement) -> contacts::Evenement {
    let evenement = Box::new(e);
    contacts::Evenement::De { id, evenement }
}

impl Monde {
    fn identite(
        &mut self,
        i: usize,
        e: impl FnOnce(u64) -> Evenement,
    ) -> Result<Id, contacts::Erreur> {
        let demande = self.numero(i);
        self.ev(i, e(demande));
        self.tels[i].identites.remove(&demande).expect("sans fin")
    }

    /// A crée la jetable « vente_velo », B lui écrit : elle, et sa clé.
    fn velo() -> (Self, Id, Ik) {
        let mut m = Self::contacts_faits();
        let id = m
            .identite(A, |demande| {
                Evenement::Contacts(contacts::Evenement::CreerIdentite {
                    demande,
                    pseudo: "vente_velo".into(),
                    nom: "Vélo".into(),
                    jours: 7,
                    niveau: Niveau::Trouvable,
                })
            })
            .unwrap();
        let a = m.chercher(B, "vente_velo").expect("vente_velo");
        assert!(a.fiche.jetable);
        let ik = a.fiche.ik;
        let demander = |demande| contacts::Evenement::Demander {
            demande,
            a,
            message: String::new(),
            malgre_ik: false,
        };
        assert_eq!(m.fin(B, demander), Ok(()));
        let demande = m.contacts(A, |demande| {
            de(id, contacts::Evenement::Relever { demande })
        });
        let n = m.tels[A].relevees[&demande][0].n;
        let accepter = |demande| de(id, contacts::Evenement::Accepter { demande, n });
        assert_eq!(m.fin(A, accepter), Ok(()));
        (m, id, ik)
    }

    /// L'app rend à A ce que l'appareil garde de son identité ajoutée.
    fn rouvrir(&self, id: Id) -> impl FnOnce(u64) -> Evenement + use<> {
        let x = &self.tels[A].ajouts[&id];
        let un = |(boite, (version, octets)): (&[u8; 16], &(u64, Vec<u8>))| Enregistrement {
            boite: *boite,
            version: *version,
            octets: Zeroizing::new(octets.clone()),
        };
        let fil =
            |((ik, cle), octets): (&(Ik, Option<u64>), &Vec<u8>)| discussions::Enregistrement {
                ik: *ik,
                cle: *cle,
                octets: Zeroizing::new(octets.clone()),
            };
        let (appareil, enregistrements) = (x.etat.clone(), x.disque.iter().map(un).collect());
        let discussions = x.fils.iter().map(fil).collect();
        move |demande| Evenement::OuvrirIdentite {
            demande,
            id,
            appareil: appareil.map(Zeroizing::new),
            enregistrements,
            discussions,
        }
    }

    fn textes_de(&self, id: Id) -> Vec<String> {
        let l = self.tels[A]
            .m
            .discussions_de(id)
            .unwrap()
            .fil(&self.tels[B].ik());
        let texte = |l: &Ligne| match &l.corps {
            Corps::Texte { x, .. } => x.to_string(),
            _ => "-".into(),
        };
        l.map(texte).collect()
    }

    fn texte(&mut self, ik: Ik, x: &str) {
        let quoi = Neuf::Texte {
            x: Zeroizing::new(x.to_owned()),
            cite: None,
        };
        let e = |demande| discussions::Evenement::Envoyer {
            demande,
            ik,
            quoi,
            minuteur: 5,
        };
        assert!(self.dire(B, e).is_ok());
    }
}

/// Le même contact sous deux identités : deux discussions séparées ; hors ligne, celle de
/// l'identité se lit encore, sans rien recevoir ; supprimée, elle s'efface ici, finit chez l'autre, et l'autre discussion reste.
#[test]
fn identite_ajoutee_ses_discussions_a_part_hors_ligne_puis_supprimee() {
    let (mut m, id, velo) = Monde::velo();
    let ikb = m.tels[B].ik();
    m.texte(velo, "Toujours à vendre ?");
    assert!(m.ecrit(B, A, "Ça va ?"));
    assert_eq!(m.textes_de(id), ["Toujours à vendre ?"]);
    assert_eq!(m.tels[A].recus(&ikb), ["Ça va ?"]);
    let demande = m.numero(A);
    let evenement = discussions::Evenement::Envoyer {
        demande,
        ik: ikb,
        quoi: Neuf::Texte {
            x: Zeroizing::new("Oui".into()),
            cite: None,
        },
        minuteur: 5,
    };
    m.ev(A, Evenement::DiscussionsDe { id, evenement });
    assert_eq!(m.tels[B].recus(&velo), ["Oui"]);

    let hors = |oui| move |demande| contacts::Evenement::HorsLigne { demande, id, oui };
    assert_eq!(m.fin(A, hors(true)), Ok(()));
    m.texte(velo, "Tu es là ?");
    let avant = ["Toujours à vendre ?", "Oui"];
    assert_eq!(m.textes_de(id), avant);
    let a = m.tels.remove(A).relance();
    m.tels.insert(A, a);
    assert_eq!(m.ouvrir(A), Ok(()));
    let ouvrir = m.rouvrir(id);
    assert_eq!(m.identite(A, ouvrir), Ok(id));
    assert_eq!(m.textes_de(id), avant, "relancée hors ligne");
    assert_eq!(m.fin(A, hors(false)), Ok(()));
    let ouvrir = m.rouvrir(id);
    assert_eq!(m.identite(A, ouvrir), Ok(id));
    let attendu = ["Toujours à vendre ?", "Oui", "Tu es là ?"];
    assert_eq!(m.textes_de(id), attendu);

    let e = |demande| profil::Evenement::Changer {
        demande,
        quoi: profil::Changement::PhotoAjoutee(
            id,
            Some(profil::Photo {
                photo: vec![0xFF, 0xD8, 0xFF, 0xDA, 0, 2, 1, 1, 1, 1, 0xFF, 0xD9],
                vignette: vec![0xFF, 0xD8, 0xFF, 0xDA, 0, 2, 1, 1, 1, 1, 0xFF, 0xD9],
            }),
        ),
    };
    let demande = m.numero(A);
    m.ev(A, Evenement::Profil(e(demande)));
    assert_eq!(m.tels[A].m.profil().unwrap().identites.len(), 1);
    let supprimer = |demande| {
        Evenement::Contacts(contacts::Evenement::SupprimerIdentite {
            demande,
            id,
            appareil: None,
            enregistrements: Vec::new(),
        })
    };
    assert_eq!(m.identite(A, supprimer), Ok(id));
    let x = &m.tels[A];
    assert!(x.ajouts[&id].fils.is_empty() && x.ajouts[&id].disque.is_empty());
    assert!(x.m.discussions_de(id).is_none() && x.prive().identites.is_empty());
    assert!(Profil::de_json(&x.profil.1).unwrap().identites.is_empty());
    assert_eq!(m.tels[B].terminees, [velo]);
    assert_eq!(m.tels[B].recus(&velo), ["Oui"], "à son heure (D42-249)");
    assert!(m.ecrit(B, A, "Encore là"));
    assert_eq!(m.tels[A].recus(&ikb), ["Ça va ?", "Encore là"]);
}

/// Deux identités s'ouvrent en même temps, la seconde est refusée ; puis le réseau manque pendant
/// l'ouverture : celle qui vit encore s'ouvre avec ses messages.
#[test]
fn identite_ajoutee_garde_ses_messages_quand_une_ouverture_echoue() {
    let (mut m, id, velo) = Monde::velo();
    m.texte(velo, "Toujours à vendre ?");
    let hors = |oui| move |demande| contacts::Evenement::HorsLigne { demande, id, oui };
    let fermer = |m: &mut Monde| {
        assert_eq!(m.fin(A, hors(true)), Ok(()));
        assert_eq!(m.fin(A, hors(false)), Ok(()));
    };

    fermer(&mut m);
    let (ouvrir, demande) = (m.rouvrir(id), m.numero(A));
    let en_route = m.brut(A, ouvrir(demande));
    let absente = |demande| Evenement::OuvrirIdentite {
        demande,
        id: [9; 8],
        appareil: None,
        enregistrements: Vec::new(),
        discussions: Vec::new(),
    };
    let refus = Err(contacts::Erreur::IdentiteAbsente);
    assert_eq!(m.identite(A, absente), refus);
    m.faire(A, en_route);
    m.tourner();
    assert_eq!(m.tels[A].identites.remove(&demande), Some(Ok(id)));
    assert_eq!(m.textes_de(id), ["Toujours à vendre ?"]);

    fermer(&mut m);
    m.srv.coupee = Some(REECRIRE);
    let ouvrir = m.rouvrir(id);
    assert!(m.identite(A, ouvrir).is_err());
    m.srv.coupee = None;
    let niveau = Niveau::Trouvable;
    let inscrire = |demande| de(id, contacts::Evenement::Inscrire { demande, niveau });
    let inscrire = |demande| Evenement::Contacts(inscrire(demande));
    assert_eq!(m.identite(A, inscrire), Ok(id));
    assert_eq!(m.textes_de(id), ["Toujours à vendre ?"]);
}

/// Appel vers une identité ajoutée : à son nom, toujours par le relais, un seul à la fois pour
/// toutes ; hors ligne, il s'arrête.
#[test]
fn identite_ajoutee_un_seul_appel_adresse_ip_toujours_masquee() {
    let (mut m, id, velo) = Monde::velo();
    let ikb = m.tels[B].ik();
    let demande = m.numero(B);
    let appeler = |demande, qui| appels::Evenement::Appeler {
        demande,
        qui,
        video: false,
        direct: true,
    };
    m.appels(B, appeler(demande, qui(velo)));
    let bob = Qui {
        identite: Some(id),
        ik: ikb,
    };
    let etat = |m: &Monde, q: &Qui| m.tels[A].m.appel(q, m.t).map(|v| v.etat);
    assert_eq!(m.tels[A].m.appel(&bob, m.t).unwrap().sonnerie, Some(false));
    assert_eq!(etat(&m, &qui(ikb)), None);
    let direct = true;
    m.appels(
        A,
        appels::Evenement::Decrocher {
            qui: bob,
            video: true,
            direct,
        },
    );
    assert_eq!(etat(&m, &bob), Some(Etat::Dans));
    assert_eq!(m.appeler(A, B), Err(appels::Erreur::EnCours));
    assert!(!m.tels[A].pc().direct && !m.tels[B].pc().direct);
    let hors = |demande| contacts::Evenement::HorsLigne {
        demande,
        id,
        oui: true,
    };
    assert_eq!(m.fin(A, hors), Ok(()));
    assert_eq!(etat(&m, &bob), None);
    assert!(m.tels[A].eteint() && m.tels[A].pc().fermee);
    let demande = m.numero(A);
    m.appels(A, appeler(demande, bob));
    assert_eq!(m.tels[A].appeles.pop(), Some(Err(appels::Erreur::Ferme)));
    assert_eq!(m.appeler(A, B), Ok(()));
}

/// Clé publique d'une puce, tirée d'une graine.
fn puce(graine: u8) -> preuve::ClePub {
    let c = p256::ecdsa::SigningKey::from_slice(&[graine; 32]).unwrap();
    let p = c.verifying_key().to_sec1_point(false);
    p.as_bytes().try_into().unwrap()
}

/// D42-197 : deux demandes vues sans réponse. Le bouclier tombe à l'écran même si le coffre est injoignable ; il y est
/// écrit à l'ouverture suivante. Reconnue de nouveau, il revient, et les anciennes demandes ne le font plus tomber.
#[test]
fn bouclier_perdu_a_l_ecran_puis_au_coffre_puis_reconfirme() {
    let mut m = Monde::contacts_faits();
    let (ika, ikb) = (m.tels[A].ik(), m.tels[B].ik());
    let reconnue = preuve::Reconnue::nouvelle(ikb, puce(10), Some(puce(20))).unwrap();
    let reconnaitre = |m: &mut Monde| {
        let reconnue = reconnue.clone();
        let r = m.fin(A, |demande| contacts::Evenement::Reconnaitre {
            demande,
            reconnue,
        });
        assert_eq!(r, Ok(()));
    };
    let etats = |m: &Monde| {
        let ecran = m.tels[A].m.bouclier(None, &ikb).cloned();
        let l = m.tels[A].prive().premiere.contacts;
        (ecran, l[0].bouclier().cloned())
    };
    let manquer = |m: &mut Monde| {
        let demande = m.numero(A);
        let e = discussions::Evenement::DemanderPreuve {
            demande,
            ik: ikb,
            moi: ika,
            reconnue: reconnue.clone(),
        };
        m.ev(A, Evenement::Discussions(e));
        let id = m.tels[A].dits.remove(&demande).unwrap().unwrap().unwrap();
        let ids = vec![id];
        let vus = discussions::Evenement::Vus { ik: ika, ids };
        m.ev(B, Evenement::Discussions(vus));
        m.avancer(preuve::ATTENTE_PREUVE_MS);
    };
    let (posee, perdu) = (
        Some(Bouclier::Reconnue(reconnue.clone())),
        Some(Bouclier::Perdu),
    );
    assert_eq!(etats(&m), (None, None));
    reconnaitre(&mut m);
    manquer(&mut m);
    assert_eq!(etats(&m), (posee.clone(), posee.clone()));
    m.tels[A].prive_coupe = true;
    manquer(&mut m);
    assert_eq!(etats(&m), (perdu.clone(), posee.clone()));

    let a = m.tels.remove(A).relance();
    m.tels.insert(A, a);
    assert_eq!(m.ouvrir(A), Ok(()));
    assert_eq!(etats(&m), (perdu.clone(), perdu));

    reconnaitre(&mut m);
    manquer(&mut m);
    reconnaitre(&mut m);
    manquer(&mut m);
    assert_eq!(etats(&m), (posee.clone(), posee));
}

/// D42-199 : B reprend son compte et sa conversation depuis un appareil sans état. Chez A, le
/// bouclier est caché jusqu'à la preuve : même puce, il revient ; autre puce, il est perdu, et A
/// n'a rien eu à demander.
#[test]
fn retour_sur_un_appareil_prouve_par_sa_puce() {
    for (puce_apres, attendu) in [(Some(10), true), (Some(11), false), (None, false)] {
        let mut m = Monde::contacts_faits();
        let ikb = m.tels[B].ik();
        let reconnue = preuve::Reconnue::nouvelle(ikb, puce(10), Some(puce(20))).unwrap();
        let r = m.fin(A, |demande| contacts::Evenement::Reconnaitre {
            demande,
            reconnue: reconnue.clone(),
        });
        assert_eq!(r, Ok(()));
        let etat = |m: &Monde| m.tels[A].m.bouclier(None, &ikb).cloned();
        let posee = Some(Bouclier::Reconnue(reconnue));

        let mut b = m.tels.remove(B);
        b.disque.clear();
        let mut b = b.relance();
        b.puce = puce_apres;
        m.tels.insert(B, b);
        assert_eq!(m.ouvrir(B), Ok(()));
        if puce_apres.is_none() {
            assert_eq!(etat(&m), None, "caché tant que rien n'est prouvé");
        }
        assert!(m.ecrit(B, A, "c'est moi"));
        m.avancer(preuve::ATTENTE_PREUVE_MS);
        let voulu = if attendu {
            posee
        } else {
            Some(Bouclier::Perdu)
        };
        assert_eq!(etat(&m), voulu, "puce {puce_apres:?}");
    }
}

/// Le téléphone se déclare à l'ouverture, puis au premier plan 15 min au moins après, ou quand une
/// valeur change ; à la minute, à l'heure du serveur. Rien n'en revient à l'app.
#[test]
fn telephone_declare_a_l_ouverture_puis_au_premier_plan_quinze_minutes_apres() {
    let mut m = Monde::nouveau();
    m.tels[A].declare = Telephone::declare("Google", "Pixel 9", "Android 16", "1.2.0");
    let a = m.tels.remove(A).relance();
    m.tels.insert(A, a);
    assert_eq!(m.ouvrir(A), Ok(()));
    let ecrit = |m: &Monde| Profil::de_json(&m.tels[A].profil.1).unwrap();
    let minute = |m: &Monde| m.tels[A].m.heure(m.t).unwrap() / 60_000;
    let (p, vu) = (ecrit(&m), minute(&m));
    let t = p.telephone.unwrap();
    assert_eq!((t.modele.as_deref(), t.vu), (Some("Pixel 9"), Some(vu)));
    // Compte sans date de preuve : les six mois partent d'ici.
    assert_eq!(p.cle_verifiee, Some(coffres::mois_de(vu * 60_000)));
    assert!(m.tels[A].faits.is_empty());

    let version = m.tels[A].profil.0;
    m.avancer(14 * 60_000);
    m.ev(A, Evenement::PremierPlan);
    assert_eq!(m.tels[A].profil.0, version);
    m.avancer(60_000);
    // Coffre injoignable : refait au premier plan suivant.
    m.tels[A].profil_coupe = true;
    m.ev(A, Evenement::PremierPlan);
    assert_eq!(m.tels[A].profil.0, version);
    m.tels[A].profil_coupe = false;
    m.ev(A, Evenement::PremierPlan);
    assert_eq!(m.tels[A].profil.0, version + 1);
    assert_eq!(ecrit(&m).telephone.unwrap().vu, Some(minute(&m)));

    // App mise à jour : écrit tout de suite.
    m.tels[A].declare = Telephone::declare("Google", "Pixel 9", "Android 16", "1.3.0");
    let a = m.tels.remove(A).relance();
    m.tels.insert(A, a);
    assert_eq!(m.ouvrir(A), Ok(()));
    let t = ecrit(&m).telephone.unwrap();
    assert_eq!(t.app.as_deref(), Some("1.3.0"));
    assert_eq!(m.tels[A].profil.0, version + 2);
}

// ------------------------------------------------------------ groupes

impl Monde {
    fn conv(&mut self, i: usize, e: impl FnOnce(u64) -> conversations::Evenement) -> Conv {
        let demande = self.contacts(i, |d| contacts::Evenement::Conversations(e(d)));
        self.tels[i].convs.remove(&demande).expect("sans fin")
    }

    fn textes(&self, i: usize, ik: &Ik) -> Vec<(String, Option<Ik>)> {
        let l = self.tels[i].m.discussions().unwrap().fil(ik);
        let texte = |l: &Ligne| match &l.corps {
            Corps::Texte { x, .. } => Some((x.to_string(), l.auteur)),
            _ => None,
        };
        l.filter_map(texte).collect()
    }

    /// Groupe créé par A, où B est entré par l'invitation de leur discussion.
    fn en_groupe() -> (Self, Ik) {
        let mut m = Self::contacts_faits();
        let (ika, ikb) = (m.tels[A].ik(), m.tels[B].ik());
        let nom = "Vacances".to_owned();
        let r = m.conv(A, |demande| conversations::Evenement::CreerGroupe {
            demande,
            nom,
        });
        assert_eq!(r, Ok(()));
        let convs = m.tels[A].m.contacts().unwrap().conversations().unwrap();
        let g = *convs.groupes().next().unwrap();
        let r = m.conv(A, |demande| conversations::Evenement::Gerer {
            demande,
            ik: g,
            gestes: vec![GesteGroupe::Inviter(ikb)],
        });
        assert_eq!(r, Ok(()));

        let d = m.tels[B].m.discussions().unwrap();
        let invitation = d.fil(&ika).find_map(|l| match &l.corps {
            Corps::Invitation {
                nom,
                quoi: Invite::Recue { s_conv, acces },
            } => Some((*s_conv.as_bytes(), *acces.as_bytes(), nom.to_string())),
            _ => None,
        });
        let (s, acces, nom) = invitation.expect("pas d'invitation");
        assert_eq!(nom, "Vacances");
        let r = m.conv(B, |demande| conversations::Evenement::EntrerGroupe {
            demande,
            s_conv: Zeroizing::new(s),
            acces,
        });
        assert_eq!(r, Ok(()));
        (m, g)
    }

    fn au_groupe(&mut self, i: usize, ik: Ik, x: &str) -> [u8; 16] {
        let quoi = Neuf::Texte {
            x: Zeroizing::new(x.to_owned()),
            cite: None,
        };
        let r = self.dire(i, |demande| discussions::Evenement::Envoyer {
            demande,
            ik,
            quoi,
            minuteur: 3,
        });
        r.unwrap().unwrap()
    }
}

#[test]
fn groupe_de_l_invitation_au_depart() {
    let (mut m, g) = Monde::en_groupe();
    let (ika, ikb) = (m.tels[A].ik(), m.tels[B].ik());
    let id = m.au_groupe(A, g, "bienvenue");
    m.au_groupe(B, g, "merci");
    for _ in 0..2 {
        let l = |a, b| [("bienvenue".to_owned(), a), ("merci".to_owned(), b)];
        assert_eq!(m.textes(A, &g), l(None, Some(ikb)));
        assert_eq!(m.textes(B, &g), l(Some(ika), None));
        for i in [A, B] {
            let x = m.tels.remove(i);
            m.tels.insert(i, x.relance());
            m.ouvrir(i).unwrap();
        }
    }
    // Personne ne prouve son téléphone dans un groupe : rien ne retient ses messages.
    m.au_groupe(B, g, "encore");
    assert_eq!(m.textes(A, &g).len(), 3);

    // Vu par tous : une heure plus tard, plus rien, des deux côtés.
    let vus = discussions::Evenement::Vus {
        ik: g,
        ids: vec![id],
    };
    m.ev(B, Evenement::Discussions(vus));
    let vu = m.tels[A].m.discussions().unwrap().vu_par(&g, &id);
    assert_eq!(vu, [ikb]);
    m.avancer(3_600_000);
    assert_eq!(m.textes(A, &g).len(), 2);
    assert_eq!(m.textes(B, &g).len(), 2);

    let prive = |m: &Monde| m.tels[B].m.contacts().unwrap().prive().unwrap().clone();
    let geste = coffres::GesteCategorie::Poser {
        categorie: coffres::Categorie::nouvelle("Été".into(), vec![g, ika]).unwrap(),
        rang: 0,
    };
    let r = m.fin(B, |demande| contacts::Evenement::Categories {
        demande,
        geste,
    });
    assert_eq!(r, Ok(()));
    assert_eq!(prive(&m).categories(None)[0].membres, [g, ika]);

    // Nom d'un lien : au coffre, remplacé, retiré, refusé au-delà de 40 caractères, oublié sept jours après la fin du
    // lien.
    let heure = (m.heure() / 3_600_000) as u32;
    let noms = |m: &Monde| {
        let l = prive(m).premiere.liens;
        l.into_iter()
            .map(|x| (x.lien[0], x.nom))
            .collect::<Vec<_>>()
    };
    let nommer = |m: &mut Monde, n: u8, nom: &str, fin: u32| {
        let lien = Zeroizing::new([n; 16]);
        let nom = coffres::NomLien {
            lien,
            nom: nom.into(),
            fin,
        };
        m.fin(B, |demande| contacts::Evenement::NommerLien {
            demande,
            nom,
        })
    };
    assert_eq!(nommer(&mut m, 1, " Paul  B ", heure + 168), Ok(()));
    assert_eq!(nommer(&mut m, 2, "Travail", heure + 720), Ok(()));
    assert!(nommer(&mut m, 2, &"a".repeat(41), heure + 720).is_err());
    assert_eq!(
        noms(&m),
        [(1, "Paul B".to_owned()), (2, "Travail".to_owned())]
    );
    assert_eq!(nommer(&mut m, 1, "Paul", heure - 167), Ok(()));
    assert_eq!(nommer(&mut m, 2, "", heure + 720), Ok(()));
    assert_eq!(noms(&m), [(1, "Paul".to_owned())]);
    m.avancer(2 * 3_600_000);
    assert_eq!(nommer(&mut m, 3, "Voisins", heure + 168), Ok(()));
    assert_eq!(noms(&m), [(3, "Voisins".to_owned())]);

    let r = m.conv(B, |demande| conversations::Evenement::QuitterGroupe {
        demande,
        ik: g,
    });
    assert_eq!(r, Ok(()));
    m.avancer(60_000);
    assert_eq!(prive(&m).categories(None)[0].membres, [ika]);
    assert!(m.textes(B, &g).is_empty());
    assert!(m.tels[B].fils.keys().all(|(ik, _)| *ik != g));
    for i in [A, B] {
        assert_eq!(m.noms(i), [""; 0]);
        assert!(m.tels[i].m.contrats(m.t).is_empty());
    }
}

/// D42-151 : bloqué, il reste dans le groupe, mais rien de lui ne s'y montre.
#[test]
fn bloque_et_pourtant_dans_le_meme_groupe() {
    let (mut m, g) = Monde::en_groupe();
    let e = m.bloquer(A, B);
    m.ev(A, e);
    m.au_groupe(B, g, "tu me lis ?");
    m.au_groupe(A, g, "bonsoir");
    assert_eq!(m.textes(A, &g), [("bonsoir".to_owned(), None)]);
    assert_eq!(m.textes(B, &g).len(), 2);
    assert!(m.tels[A].m.contrats(m.t).is_empty());
}
