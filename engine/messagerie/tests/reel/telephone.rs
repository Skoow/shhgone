//! Un téléphone simulé : l'`App` du moteur, et ce que l'app fera à sa demande contre le vrai serveur.
//! Micro et WebRTC sont faux, le reste (réseau, coffres chiffrés, stockage) fait ce que l'app fera.
use crate::compte::Compte;
use crate::serveur::{Serveur, Ws, alea};
use p256::ecdsa::signature::Signer;
use shhdrop_core::encoding::b64u;
use shhdrop_messagerie::Issue;
use shhdrop_messagerie::annuaire::{self, Methode};
use shhdrop_messagerie::app::{Action, App, Evenement, Moment, Ouverture};
use shhdrop_messagerie::appels::{self, Description, EtatLien, Paire, Qui, Son};
use shhdrop_messagerie::coffres::{self, Coffre, Echec, Ecrit, IdIdentite, Lu, Sorte};
use shhdrop_messagerie::contacts::{self, DemandeRecue, Resultat};
use shhdrop_messagerie::contrats::{Constat, Micro};
use shhdrop_messagerie::conversations::{self, Enregistrement};
use shhdrop_messagerie::discussions;
use shhdrop_messagerie::profil;
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use zeroize::Zeroizing;

pub type Ik = [u8; 32];
pub type Id = [u8; 16];
/// Une identité du téléphone : aucune pour la première.
pub type Soi = Option<IdIdentite>;
type D = discussions::Evenement;
type C = contacts::Evenement;
type V = conversations::Evenement;
type P = appels::Evenement;

pub const SDP: &str = "v=0\r\na=fingerprint:sha-256 AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB:AB\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n";

/// Ce que la machine a répondu à une demande.
pub enum Rendu {
    Dit(Result<Option<Id>, discussions::Refus>),
    Fait(Result<(), String>),
    Trouve(Option<Resultat>),
    Relevees(Vec<DemandeRecue>),
    Identite(IdIdentite),
}

/// Ce que le téléphone garde d'une identité.
#[derive(Default)]
struct Garde {
    etat: Option<Vec<u8>>,
    disque: BTreeMap<Id, (u64, Vec<u8>)>,
    fils: BTreeMap<(Ik, Option<u64>), Vec<u8>>,
    /// Note d'une identité supprimée, tant que le serveur et ses contacts ne le savent pas.
    note: Option<Vec<u8>>,
    lien: Option<(u64, Ws)>,
}

impl Garde {
    fn enregistrements(&self) -> Vec<Enregistrement> {
        let un = |(boite, (version, o)): (&Id, &(u64, Vec<u8>))| Enregistrement {
            boite: *boite,
            version: *version,
            octets: Zeroizing::new(o.clone()),
        };
        self.disque.iter().map(un).collect()
    }

    fn discussions(&self) -> Vec<discussions::Enregistrement> {
        let un = |((ik, cle), o): (&(Ik, Option<u64>), &Vec<u8>)| discussions::Enregistrement {
            ik: *ik,
            cle: *cle,
            octets: Zeroizing::new(o.clone()),
        };
        self.fils.iter().map(un).collect()
    }
}

pub struct Tel {
    pub compte: Compte,
    pub m: App,
    pub reseau: bool,
    pub file: VecDeque<Evenement>,
    pub reveil: Option<u64>,
    pub rendus: BTreeMap<u64, Rendu>,
    /// Contacts dont la conversation est « terminée ».
    pub terminees: Vec<Ik>,
    pub micros: BTreeSet<u64>,
    pub manques: u32,
    pub sonne: bool,
    demande: u64,
    vus: [u64; 2],
    jetons: Option<Vec<u8>>,
    gardes: BTreeMap<Soi, Garde>,
    pcs: BTreeSet<u64>,
    bail: Option<u64>,
    son: Option<Son>,
}

fn app(compte: &Compte, vus: [u64; 2], jetons: &Option<Vec<u8>>, l: &BTreeMap<Soi, Garde>) -> App {
    let premiere = l.get(&None);
    let notes = l.iter().filter_map(|(soi, g)| {
        let note = Zeroizing::new(g.note.clone()?);
        Some(((*soi)?, note))
    });
    App::nouvelle(Ouverture {
        profil: Coffre::ouvrir(vus[0]),
        prive: Coffre::ouvrir(vus[1]),
        appareil: premiere.and_then(|g| g.etat.clone()).map(Zeroizing::new),
        compte: b64u(&compte.h),
        enregistrements: premiere.map_or(Vec::new(), Garde::enregistrements),
        discussions: premiere.map_or(Vec::new(), Garde::discussions),
        hote: "localhost".to_owned(),
        jetons: jetons.clone().map(Zeroizing::new),
        departs: notes.collect(),
        ecarts: Vec::new(),
    })
}

impl Tel {
    pub fn nouveau(compte: Compte) -> Self {
        Self {
            m: app(&compte, [0; 2], &None, &BTreeMap::new()),
            compte,
            reseau: true,
            file: VecDeque::new(),
            reveil: None,
            rendus: BTreeMap::new(),
            terminees: Vec::new(),
            micros: BTreeSet::new(),
            manques: 0,
            sonne: false,
            demande: 0,
            vus: [0; 2],
            jetons: None,
            gardes: BTreeMap::new(),
            pcs: BTreeSet::new(),
            bail: None,
            son: None,
        }
    }

    /// App tuée puis relancée sur le même téléphone.
    pub fn relancer(&mut self) {
        self.gardes.values_mut().for_each(|g| g.lien = None);
        self.m = app(&self.compte, self.vus, &self.jetons, &self.gardes);
        self.file.clear();
        self.rendus.clear();
        self.micros.clear();
        self.pcs.clear();
        (self.reveil, self.bail, self.son, self.sonne) = (None, None, None, false);
    }

    /// Téléphone vidé par « Se déconnecter ».
    pub fn vider(&mut self) {
        (self.gardes, self.jetons, self.vus) = (BTreeMap::new(), None, [0; 2]);
    }

    pub fn numero(&mut self) -> u64 {
        self.demande += 1;
        self.demande
    }

    fn garde(&mut self, soi: Soi) -> &mut Garde {
        self.gardes.entry(soi).or_default()
    }

    /// `OuvrirIdentite` d'une identité du coffre.
    pub fn ouverture(&mut self, demande: u64, id: IdIdentite) -> Evenement {
        let g = self.garde(Some(id));
        Evenement::OuvrirIdentite {
            demande,
            id,
            appareil: g.etat.clone().map(Zeroizing::new),
            enregistrements: g.enregistrements(),
            discussions: g.discussions(),
        }
    }

    pub fn conversations(&self, soi: Soi) -> Option<&conversations::Conversations> {
        let c = self.m.contacts()?;
        match soi {
            None => c.conversations(),
            Some(id) => c.conversations_de(id),
        }
    }

    pub fn discussions(&self, soi: Soi) -> Option<&discussions::Discussions> {
        match soi {
            None => self.m.discussions(),
            Some(id) => self.m.discussions_de(id),
        }
    }

    /// Message d'une connexion, ou sa fin. Faux : elle n'est pas à ce téléphone.
    pub fn arrivee(&mut self, ws: u64, m: &Result<Vec<u8>, u16>) -> bool {
        let est = |g: &Garde| g.lien.as_ref().is_some_and(|(_, w)| w.numero == ws);
        let Some((soi, g)) = self.gardes.iter_mut().find(|(_, g)| est(g)) else {
            return false;
        };
        let connexion = g.lien.as_ref().unwrap().0;
        let e = match m {
            Ok(o) => {
                let octets = o.clone();
                V::Recu { connexion, octets }
            }
            Err(code) => {
                g.lien = None;
                let code = *code;
                V::Fermee { connexion, code }
            }
        };
        let e = de(*soi, C::Conversations(e));
        self.file.push_back(e);
        true
    }

    /// Le réseau du téléphone tombe : ses connexions finissent.
    pub fn couper(&mut self) {
        self.reseau = false;
        for (soi, g) in &mut self.gardes {
            if let Some((connexion, _)) = g.lien.take() {
                let code = 1006;
                let e = C::Conversations(V::Fermee { connexion, code });
                self.file.push_back(de(*soi, e));
            }
        }
    }

    /// Ce que le téléphone fait ; le moteur n'a rien à y redire ([`Self::faire`]).
    pub fn constat(&self) -> Evenement {
        let ouvert = !self.micros.is_empty() || !self.pcs.is_empty();
        Evenement::Constat(Constat {
            micro: if ouvert { Micro::Ouvert } else { Micro::Ferme },
            camera: false,
            son: self.son,
        })
    }

    fn finir(&mut self, demande: u64, r: Rendu) {
        assert!(
            self.rendus.insert(demande, r).is_none(),
            "réponse en double"
        );
    }

    pub fn traiter(&mut self, srv: &Serveur, t: u64, e: Evenement) {
        let m = Moment {
            t,
            date_ms: srv.date_ms.get(),
            alea: u16::from_be_bytes(alea()),
        };
        for a in self.m.traiter(&m, e) {
            self.faire(srv, a);
        }
        let rompus = self.m.contrats(t);
        assert!(rompus.is_empty(), "contrats rompus : {rompus:?}");
    }

    fn lire(&self, srv: &Serveur, sorte: Sorte) -> Lu {
        if !self.reseau {
            return Lu::Echec(Echec::HorsLigne);
        }
        self.compte.lire(srv, sorte)
    }

    fn faire(&mut self, srv: &Serveur, a: Action) {
        use coffres::Action as K;
        let e = match a {
            Action::Ouverte { demande, resultat } => {
                let r = resultat.map_err(|e| format!("{e:?}"));
                return self.finir(demande, Rendu::Fait(r));
            }
            Action::Reveiller { a } => return self.reveil = Some(a),
            Action::Profil(K::Lire { requete }) => {
                let resultat = self.lire(srv, Sorte::Profil);
                Evenement::Profil(profil::Evenement::Lu { requete, resultat })
            }
            Action::Profil(K::Retenir { rangement, version }) => {
                self.vus[0] = version;
                let ok = true;
                Evenement::Profil(profil::Evenement::Retenu { rangement, ok })
            }
            Action::Profil(_) => panic!("profil jamais écrit ici"),
            Action::Contacts(a) => match self.contacts(srv, None, a) {
                Some(e) => Evenement::Contacts(e),
                None => return,
            },
            Action::Appels(a) => return self.appels(a),
            Action::Discussions(a) => match self.fil(None, a) {
                Some(e) => Evenement::Discussions(e),
                None => return,
            },
            Action::DiscussionsDe { id, action } => match self.fil(Some(id), action) {
                Some(evenement) => Evenement::DiscussionsDe { id, evenement },
                None => return,
            },
            Action::Couper(c) => panic!("le téléphone fait plus que permis : {c:?}"),
            Action::Ecarts { octets } => {
                panic!("contrat rompu : {}", String::from_utf8_lossy(&octets))
            }
        };
        self.file.push_back(e);
    }

    /// Requête de l'annuaire ; la session du compte seulement si le moteur la demande.
    fn requete(&self, srv: &Serveur, q: &annuaire::Requete) -> Option<contacts::Recue> {
        if !self.reseau {
            return None;
        }
        let methode = match q.methode {
            Methode::Get => "GET",
            Methode::Post => "POST",
            Methode::Put => "PUT",
        };
        let mut entetes = Vec::new();
        if q.session {
            entetes.push(("X-Shh-Session", self.compte.session.clone()));
        }
        if let Some(j) = &q.jeton {
            entetes.push(("Authorization", format!("PrivateToken token={}", b64u(j))));
        }
        let corps = match &q.corps {
            annuaire::Corps::Aucun => None,
            annuaire::Corps::Json(o) => Some(("application/json", &o[..])),
            annuaire::Corps::Brut(o) => Some(("application/octet-stream", &o[..])),
        };
        let r = srv.requete(methode, &format!("/api/{}", q.route), &entetes, corps)?;
        Some(contacts::Recue {
            statut: r.statut,
            corps: r.corps,
        })
    }

    fn contacts(&mut self, srv: &Serveur, soi: Soi, a: contacts::Action) -> Option<C> {
        use coffres::Action as K;
        use contacts::Action as Q;
        let dit = |r: Result<(), contacts::Erreur>| Rendu::Fait(r.map_err(|e| format!("{e:?}")));
        let ok = true;
        Some(match a {
            Q::Requete { requete, quoi } => {
                assert!(
                    soi.is_none() || !quoi.session,
                    "session du compte pour une identité"
                );
                let reponse = self.requete(srv, &quoi);
                C::Reponse { requete, reponse }
            }
            Q::Coffre(K::Lire { requete }) => {
                let resultat = self.lire(srv, Sorte::Prive);
                C::CoffreLu { requete, resultat }
            }
            Q::Coffre(K::Sceller {
                requete,
                si_version,
                version,
                json,
            }) => {
                let resultat = if self.reseau {
                    self.compte
                        .ecrire(srv, Sorte::Prive, si_version, version, &json)
                } else {
                    Ecrit::Echec(Echec::HorsLigne)
                };
                C::CoffreEcrit { requete, resultat }
            }
            Q::Coffre(K::Retenir { rangement, version }) => {
                self.vus[1] = version;
                C::CoffreRetenu { rangement, ok }
            }
            Q::Appareil { ecriture, octets } => {
                self.garde(soi).etat = Some(octets.to_vec());
                C::AppareilRange { ecriture, ok }
            }
            Q::Jetons { ecriture, octets } => {
                self.jetons = Some(octets.to_vec());
                C::JetonsRanges { ecriture, ok }
            }
            Q::Depart { ecriture, octets } => {
                let note = octets.map(|o| o.to_vec());
                let g = self.garde(soi);
                (g.etat, g.note) = (None, note);
                g.disque.clear();
                g.fils.clear();
                C::DepartRange { ecriture, ok }
            }
            Q::Reponse { demande, resultat }
            | Q::CoffreRelu { demande, resultat }
            | Q::CoffreModifie { demande, resultat } => {
                self.finir(demande, dit(resultat));
                return None;
            }
            Q::Demandee { demande, resultat } => {
                self.finir(demande, dit(resultat.map(drop)));
                return None;
            }
            Q::Tranchee { demande, resultat } => {
                self.finir(demande, dit(resultat.map(drop)));
                return None;
            }
            Q::Trouve { demande, resultat } => {
                self.finir(demande, Rendu::Trouve(resultat.unwrap()));
                return None;
            }
            Q::Relevees { demande, resultat } => {
                self.finir(demande, Rendu::Relevees(resultat.unwrap()));
                return None;
            }
            Q::Identite { demande, resultat } => {
                self.finir(demande, Rendu::Identite(resultat.unwrap()));
                return None;
            }
            Q::Conversations(a) => C::Conversations(self.boites(srv, soi, a)?),
            Q::De { id, action } => {
                let evenement = Box::new(self.contacts(srv, Some(id), *action)?);
                C::De { id, evenement }
            }
            _ => panic!("action inattendue"),
        })
    }

    fn boites(&mut self, srv: &Serveur, soi: Soi, a: conversations::Action) -> Option<V> {
        use conversations::Action as Q;
        let reseau = self.reseau;
        let g = self.garde(soi);
        Some(match a {
            Q::Connecter { connexion } => {
                g.lien = None;
                match srv.connecter().filter(|_| reseau) {
                    Some(ws) => {
                        g.lien = Some((connexion, ws));
                        V::Ouverte { connexion }
                    }
                    None => V::Fermee {
                        connexion,
                        code: 1006,
                    },
                }
            }
            Q::Fermer { connexion } => {
                g.lien.take_if(|(c, _)| *c == connexion);
                return None;
            }
            Q::Envoyer { connexion, octets } => {
                if let Some((_, ws)) = g.lien.as_mut().filter(|(c, _)| *c == connexion) {
                    ws.envoyer(srv, &octets);
                }
                return None;
            }
            Q::Ranger {
                ecriture,
                boite,
                octets,
                version,
            } => {
                assert_eq!(g.disque.get(&boite).map_or(0, |d| d.0), version);
                g.disque.insert(boite, (version + 1, octets.to_vec()));
                let issue = Issue::Ok;
                V::Range { ecriture, issue }
            }
            Q::Effacer { ecriture, boite } => {
                g.disque.remove(&boite);
                let issue = Issue::Ok;
                V::Range { ecriture, issue }
            }
            Q::Reponse { demande, resultat } => {
                let r = resultat.map(drop).map_err(|e| format!("{e:?}"));
                self.finir(demande, Rendu::Fait(r));
                return None;
            }
            Q::Statut(s) => {
                use conversations::Statut::{Fermee, Ouverte};
                assert!(matches!(s, Ouverte | Fermee), "messagerie arrêtée : {s:?}");
                return None;
            }
            Q::Terminee { ik } => {
                self.terminees.push(ik);
                return None;
            }
            Q::Signaler(_) => return None,
            _ => panic!("action de la machine rendue à l'app"),
        })
    }

    fn fil(&mut self, soi: Soi, a: discussions::Action) -> Option<D> {
        use discussions::Action as Q;
        let g = self.garde(soi);
        Some(match a {
            Q::Ranger {
                ecriture,
                ik,
                lignes,
            } => {
                for (cle, octets) in lignes {
                    match octets {
                        Some(o) => g.fils.insert((ik, cle), o.to_vec()),
                        None => g.fils.remove(&(ik, cle)),
                    };
                }
                let ok = true;
                D::Range { ecriture, ok }
            }
            Q::Effacer { ecriture, ik } => {
                g.fils.retain(|(k, _), _| *k != ik);
                let ok = true;
                D::Range { ecriture, ok }
            }
            Q::Reponse { demande, resultat } => {
                self.finir(demande, Rendu::Dit(resultat));
                return None;
            }
            Q::Signer {
                demande, enonce, ..
            } => {
                let c = p256::ecdsa::SigningKey::from_slice(&[7; 32]).unwrap();
                let s: p256::ecdsa::Signature = c.sign(&enonce);
                let signature = Some(s.to_der().as_bytes().to_vec());
                D::Signe { demande, signature }
            }
            _ => panic!("action de la machine rendue à l'app"),
        })
    }

    /// Faux micro et faux WebRTC : la connexion s'établit dès les descriptions posées.
    fn appels(&mut self, a: appels::Action) {
        use appels::Action as Q;
        let mut dire = |e| self.file.push_back(Evenement::Appels(e));
        match a {
            Q::Appele { demande, .. } => self.finir(demande, Rendu::Fait(Ok(()))),
            Q::Media { essai, video, .. } => {
                assert!(self.bail.is_some() && self.micros.insert(essai));
                let camera = Some(video);
                dire(P::Media { essai, camera })
            }
            Q::Lacher { essai } => assert!(self.micros.remove(&essai), "micro déjà lâché"),
            Q::Paire { qui, paire, quoi } => match quoi {
                Paire::Ouvrir { essai, offre, .. } => {
                    assert!(self.micros.contains(&essai) && self.pcs.insert(paire));
                    if offre {
                        dire(decrit(qui, paire, Description::Offre));
                    }
                }
                Paire::Fermer => assert!(self.pcs.remove(&paire)),
                Paire::Distante { sorte, .. } => {
                    if sorte == Description::Offre {
                        dire(decrit(qui, paire, Description::Reponse));
                    }
                    let etat = EtatLien::Lie;
                    dire(P::Lien { qui, paire, etat })
                }
                Paire::Candidat(_) => {}
            },
            Q::Son(s) => {
                self.sonne |= s == Some(Son::Sonnerie);
                self.son = s.filter(|s| matches!(s, Son::Retour | Son::Sonnerie));
            }
            Q::Permis { jusqu_a } => self.bail = jusqu_a,
            Q::Manque { .. } => self.manques += 1,
            Q::Change { .. } => {}
            _ => panic!("action de la machine rendue à l'app"),
        }
    }
}

/// Événement d'une identité, ou de la première.
pub fn de(soi: Soi, e: C) -> Evenement {
    Evenement::Contacts(match soi {
        None => e,
        Some(id) => {
            let evenement = Box::new(e);
            C::De { id, evenement }
        }
    })
}

pub fn du_fil(soi: Soi, evenement: D) -> Evenement {
    match soi {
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
