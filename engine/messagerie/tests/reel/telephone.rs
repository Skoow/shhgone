//! Un téléphone simulé : l'`App` du moteur, et ce que l'app fera à sa demande contre le vrai serveur.
//! Le micro est faux, et WebRTC se réduit à ce que le relais en voit ([`crate::relais`]) ; le reste
//! (réseau, coffres chiffrés, stockage) fait ce que l'app fera.
use crate::compte::{Compte, chiffrer, dechiffrer};
use crate::relais::Place;
use crate::serveur::{Serveur, Ws, alea, hex};
use p256::ecdsa::signature::Signer;
use shhdrop_core::encoding::b64u;
use shhdrop_messagerie::Issue;
use shhdrop_messagerie::annuaire::{self, Methode};
use shhdrop_messagerie::app::{Action, App, Evenement, Moment, Ouverture};
use shhdrop_messagerie::appels::{self, Candidat, Cle, Description, EtatLien, Paire, Qui, Son};
use shhdrop_messagerie::coffres::{self, Coffre, Echec, Ecrit, IdIdentite, Lu, Sorte, Telephone};
use shhdrop_messagerie::contacts::{self, DemandeRecue, Resultat, moments};
use shhdrop_messagerie::contrats::{Constat, Micro};
use shhdrop_messagerie::conversations::{self, Enregistrement};
use shhdrop_messagerie::discussions;
use shhdrop_messagerie::fichiers::{Quoi, Reponse};
use shhdrop_messagerie::maintenance::{self, Maintenance};
use shhdrop_messagerie::profil;
use shhdrop_messagerie::suppression::{self, Gardee, Suppression};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::net::{Ipv4Addr, SocketAddrV4};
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

/// Adresse du téléphone, que l'autre n'apprend qu'en connexion directe.
pub const ADRESSE: SocketAddrV4 = SocketAddrV4::new(Ipv4Addr::new(203, 0, 113, 91), 40_404);
const RELAYE: &str = " typ relay";

/// Ce que la machine a répondu à une demande.
pub enum Rendu {
    Dit(Result<Option<Id>, discussions::Refus>),
    Fait(Result<(), String>),
    Trouve(Option<Resultat>),
    Suggerees(Option<Vec<String>>),
    Qr(Zeroizing<String>),
    /// Fin du dernier lien encore valable.
    Lien(Option<u64>),
    Relevees(Vec<DemandeRecue>),
    Identite(IdIdentite),
    Moment(moments::Action),
    /// Nom du canal où mène un lien.
    Accueil(Result<String, String>),
}

/// Ce que le téléphone garde d'une identité.
#[derive(Default)]
struct Garde {
    etat: Option<Vec<u8>>,
    disque: BTreeMap<Id, (u64, Vec<u8>)>,
    fils: BTreeMap<(Ik, Option<u64>), Vec<u8>>,
    pieces: BTreeMap<(Ik, Id), Vec<u8>>,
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

/// Une connexion d'appel : la place au relais, la clé de ses paquets, celle des paquets de l'autre.
struct Pc {
    place: Place,
    cle: Cle,
    cle_autre: Option<Cle>,
}

pub struct Tel {
    pub compte: Compte,
    pub m: App,
    pub reseau: bool,
    pub file: VecDeque<Evenement>,
    pub reveil: Option<u64>,
    pub rendus: BTreeMap<u64, Rendu>,
    /// Segments qui passent encore avant que le réseau se taise ; jetons présentés avec eux.
    pub passent: Option<u32>,
    pub jetons_segments: BTreeSet<String>,
    /// Segments qui passent avant celui qui arrive sans que sa réponse revienne.
    pub perdue: Option<u32>,
    /// Fichier d'un Moment qu'on publie, ou qu'on vient d'ouvrir.
    pub moment: Vec<u8>,
    /// Photos d'un signalement, scellées ; réponses du serveur à leur envoi.
    pub photos: BTreeMap<Ik, Vec<Vec<u8>>>,
    pub photos_parties: Vec<Option<u16>>,
    /// Contacts dont la conversation est « terminée ».
    pub terminees: Vec<Ik>,
    pub micros: BTreeSet<u64>,
    pub manques: u32,
    pub sonne: bool,
    demande: u64,
    vus: [u64; 2],
    jetons: Option<Vec<u8>>,
    gardes: BTreeMap<Soi, Garde>,
    pcs: BTreeMap<u64, Pc>,
    /// Clés de tous ses appels, et candidats reçus.
    pub cles_appel: Vec<Cle>,
    pub candidats: Vec<String>,
    /// KeyPackage rendu à la place de celui de l'annuaire (serveur menteur).
    pub kp_force: Option<String>,
    /// Une création d'identité, sur son passage : lignes du compte avant et après.
    pub creations: Vec<[Vec<String>; 2]>,
    bail: Option<u64>,
    son: Option<Son>,
    pub maintenance: Maintenance,
    pub montre: Vec<maintenance::Action>,
    refus: Vec<contacts::Recue>,
    coupee: bool,
    /// Compte supprimé : la machine qui prend la place de `m` ; `parti` : elle a fini.
    suppression: Option<Suppression>,
    pub parti: bool,
    /// Dernier retour au premier plan.
    pub rouverte: u64,
}

fn app(compte: &Compte, vus: [u64; 2], jetons: &Option<Vec<u8>>, l: &BTreeMap<Soi, Garde>) -> App {
    let premiere = l.get(&None);
    let notes = l.iter().filter_map(|(soi, g)| {
        let note = Zeroizing::new(g.note.clone()?);
        Some(((*soi)?, note))
    });
    App::nouvelle(Ouverture {
        profil: Coffre::ouvrir(vus[0], None),
        prive: Coffre::ouvrir(vus[1], None),
        appareil: premiere.and_then(|g| g.etat.clone()).map(Zeroizing::new),
        compte: b64u(&compte.h),
        enregistrements: premiere.map_or(Vec::new(), Garde::enregistrements),
        discussions: premiere.map_or(Vec::new(), Garde::discussions),
        hote: "localhost".to_owned(),
        jetons: jetons.clone().map(Zeroizing::new),
        departs: notes.collect(),
        ecarts: Vec::new(),
        telephone: Telephone::declare("Google", "Pixel 9", "Android 16", "1.2.0"),
        hors_ligne: None,
        ancre: None,
        demarrage: None,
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
            passent: None,
            perdue: None,
            moment: Vec::new(),
            jetons_segments: BTreeSet::new(),
            photos: BTreeMap::new(),
            photos_parties: Vec::new(),
            terminees: Vec::new(),
            micros: BTreeSet::new(),
            manques: 0,
            sonne: false,
            demande: 0,
            vus: [0; 2],
            jetons: None,
            gardes: BTreeMap::new(),
            pcs: BTreeMap::new(),
            cles_appel: Vec::new(),
            candidats: Vec::new(),
            kp_force: None,
            creations: Vec::new(),
            bail: None,
            son: None,
            maintenance: Maintenance::default(),
            montre: Vec::new(),
            refus: Vec::new(),
            coupee: false,
            suppression: None,
            parti: false,
            rouverte: 0,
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

    /// Jetons d'espace de la réserve gardée.
    pub fn espace(&self) -> usize {
        let v = self.jetons.as_ref();
        let v = v.map(|o| serde_json::from_slice::<serde_json::Value>(o).unwrap());
        v.map_or(0, |v| v["espace"]["jetons"].as_array().map_or(0, Vec::len))
    }

    /// Il ne reste que `n` jetons d'espace à l'app, une fois relancée.
    pub fn epuiser(&mut self, n: usize) {
        let o = self.jetons.as_mut().unwrap();
        let mut v: serde_json::Value = serde_json::from_slice(o).unwrap();
        v["espace"]["jetons"].as_array_mut().unwrap().truncate(n);
        *o = v.to_string().into_bytes();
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

    /// Ce que l'app fait de [`Maintenance`], après chaque pas.
    pub fn surveiller(&mut self, srv: &Serveur, t: u64) {
        use maintenance::Action as M;
        let refus = std::mem::take(&mut self.refus).into_iter();
        let mut l: Vec<_> = refus
            .filter_map(|r| self.maintenance.recue(t, &reponse(&r)))
            .collect();
        if std::mem::take(&mut self.coupee) {
            l.extend(self.maintenance.coupee(t));
        }
        l.extend(self.maintenance.heure(t));
        assert!(l.len() <= 1, "deux lectures à la fois");
        if l.contains(&M::Lire) {
            let r = self.requete(srv, &maintenance::lire());
            let (r, alea) = (r.as_ref().map(reponse), u16::from_be_bytes(alea()));
            let a = self.maintenance.etat(t, alea, r.as_ref());
            if a == Some(M::Rouverte) {
                self.file.push_back(Evenement::ReseauRevenu);
            }
            self.montre.extend(a);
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
                self.coupee = true;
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

    fn cx(srv: &Serveur, t: u64) -> conversations::Cx {
        conversations::Cx {
            t,
            maintenant: srv.date_ms.get().unwrap(),
            alea: u16::from_be_bytes(alea()),
        }
    }

    /// Le serveur a dit que le compte est supprimé ; l'app est déjà fermée ([`Evenement::Fermer`]).
    pub fn supprimer(&mut self, srv: &Serveur, t: u64) {
        let l = self.gardes.iter().map(|(soi, g)| Gardee {
            soi: *soi,
            appareil: g.etat.clone().map(Zeroizing::new),
            enregistrements: g.enregistrements(),
            depart: g.note.clone().map(Zeroizing::new),
        });
        let cx = Self::cx(srv, t);
        let (m, l) = Suppression::nouvelle(
            &cx,
            "localhost".to_owned(),
            &b64u(&self.compte.h),
            l.collect(),
        );
        self.suppression = Some(m);
        self.finir_compte(srv, &cx, l);
    }

    fn finir_compte(&mut self, srv: &Serveur, cx: &conversations::Cx, l: Vec<suppression::Action>) {
        use suppression::{Action as Q, Evenement as E};
        let mut l = VecDeque::from(l);
        while let Some(a) = l.pop_front() {
            let e = match a {
                Q::Conversations { soi, action } => match self.boites(srv, soi, action) {
                    Some(evenement) => E::Conversations { soi, evenement },
                    None => continue,
                },
                Q::Requete { requete, quoi } => {
                    let reponse = self.requete(srv, &quoi);
                    E::Reponse { requete, reponse }
                }
                Q::Note { ecriture, octets } => {
                    for g in self.gardes.values_mut() {
                        (g.etat, g.note) = (None, None);
                        g.disque.clear();
                        g.fils.clear();
                    }
                    self.parti = octets.is_none();
                    E::NoteRangee { ecriture, ok: true }
                }
                Q::Reveiller { a } => {
                    self.reveil = Some(a);
                    continue;
                }
            };
            l.extend(self.suppression.as_mut().unwrap().traiter(cx, e));
        }
    }

    pub fn traiter(&mut self, srv: &Serveur, t: u64, e: Evenement) {
        if let Some(s) = &mut self.suppression {
            let cx = Self::cx(srv, t);
            let e = match e {
                Evenement::Heure => suppression::Evenement::Heure,
                Evenement::Contacts(C::Conversations(evenement)) => {
                    let soi = None;
                    suppression::Evenement::Conversations { soi, evenement }
                }
                Evenement::Contacts(C::De { id, evenement }) => {
                    let C::Conversations(evenement) = *evenement else {
                        return;
                    };
                    let soi = Some(id);
                    suppression::Evenement::Conversations { soi, evenement }
                }
                _ => return,
            };
            let l = s.traiter(&cx, e);
            return self.finir_compte(srv, &cx, l);
        }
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
            Action::Profil(K::Sceller {
                requete,
                si_version,
                version,
                json,
            }) => {
                let resultat = match self.reseau {
                    true => (self.compte).ecrire(srv, Sorte::Profil, si_version, version, &json),
                    false => Ecrit::Echec(Echec::HorsLigne),
                };
                Evenement::Profil(profil::Evenement::Ecrit { requete, resultat })
            }
            Action::Profil(K::Fait { .. }) => panic!("aucun changement demandé au profil"),
            Action::Contacts(a) => match self.contacts(srv, None, a) {
                Some(e) => Evenement::Contacts(e),
                None => return,
            },
            Action::Appels(a) => return self.appels(a),
            Action::Discussions(a) => match self.fil(srv, None, a) {
                Some(e) => Evenement::Discussions(e),
                None => return,
            },
            Action::DiscussionsDe { id, action } => match self.fil(srv, Some(id), action) {
                Some(evenement) => Evenement::DiscussionsDe { id, evenement },
                None => return,
            },
            Action::Couper(c) => panic!("le téléphone fait plus que permis : {c:?}"),
            Action::HorsLigne { .. } | Action::Ancre { .. } => return,
            Action::Ecarts { octets } => {
                panic!("contrat rompu : {}", String::from_utf8_lossy(&octets))
            }
        };
        self.file.push_back(e);
    }

    /// Lignes des bases qui portent l'identifiant du compte.
    fn lignes_du_compte(&self, srv: &Serveur) -> Vec<String> {
        let l = srv.lignes().into_iter();
        let l = l.filter(|(_, o, _)| o.windows(16).any(|x| x == self.compte.h));
        let mut l: Vec<String> = l.map(|(t, o, n)| format!("{t} {} {n}", hex(&o))).collect();
        l.sort();
        l
    }

    /// Requête de l'annuaire ; la session du compte seulement si le moteur la demande.
    fn requete(&mut self, srv: &Serveur, q: &annuaire::Requete) -> Option<contacts::Recue> {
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
        let creation = q.route == "identities" && methode == "POST";
        let avant = creation.then(|| self.lignes_du_compte(srv));
        let r = srv.requete(methode, &format!("/api/{}", q.route), &entetes, corps)?;
        if let Some(avant) = avant {
            self.creations.push([avant, self.lignes_du_compte(srv)]);
        }
        if r.statut == 503 {
            let (statut, corps) = (r.statut, r.corps.clone());
            self.refus.push(contacts::Recue { statut, corps });
        }
        let mut corps = r.corps;
        if let Some(kp) = self.kp_force.as_ref().filter(|_| q.route.ends_with("/key")) {
            let mut v: serde_json::Value = serde_json::from_slice(&corps).unwrap();
            v["kp"] = kp.as_str().into();
            corps = v.to_string().into_bytes();
        }
        Some(contacts::Recue {
            statut: r.statut,
            corps,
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
            Q::Vignette { .. } => unreachable!("passée aux discussions"),
            Q::Photos { ik, jeton } => {
                let l = self.photos.remove(&ik).unwrap();
                for (i, o) in l.iter().enumerate() {
                    let jeton = jeton.clone().expect("photos refusées");
                    let chemin = format!("/api/reports/photos/{i}");
                    let r = self.segment(srv, "PUT", &chemin, jeton, Some(o));
                    let Reponse::Http { statut, .. } = r else {
                        unreachable!()
                    };
                    self.photos_parties.push(statut);
                }
                return None;
            }
            Q::Moment(moments::Action::Piece { demande, quoi }) => {
                let reponse = self.moment(srv, quoi);
                C::Moment(moments::Evenement::Piece { demande, reponse })
            }
            Q::Moment(a) => {
                use moments::Action as A;
                let (A::Piece { demande, .. }
                | A::Publie { demande, .. }
                | A::Vus { demande, .. }
                | A::Ouvert { demande, .. }
                | A::Miens { demande, .. }
                | A::Fait { demande, .. }) = &a;
                self.finir(*demande, Rendu::Moment(a));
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
                let r = resultat.map_or_else(|e| Rendu::Fait(Err(format!("{e:?}"))), Rendu::Trouve);
                self.finir(demande, r);
                return None;
            }
            Q::Suggestions { demande, resultat } => {
                self.finir(demande, Rendu::Suggerees(resultat.unwrap()));
                return None;
            }
            Q::Qr { demande, resultat } | Q::Lien { demande, resultat } => {
                self.finir(demande, Rendu::Qr(resultat.unwrap()));
                return None;
            }
            Q::EtatLien { demande, resultat } => {
                self.finir(demande, Rendu::Lien(resultat.unwrap()));
                return None;
            }
            Q::Reveiller { .. } => panic!("action de la machine rendue à l'app"),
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
            Q::Coffre(K::Fait { .. }) => panic!("action de la machine rendue à l'app"),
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
                    None => {
                        self.coupee |= reseau;
                        let code = 1006;
                        V::Fermee { connexion, code }
                    }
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
                fin: _,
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
            Q::LienGroupe { demande, resultat } => {
                let r = resultat.map(drop).map_err(|e| format!("{e:?}"));
                self.finir(demande, Rendu::Fait(r));
                return None;
            }
            Q::AccueilCanal { demande, resultat } => {
                let r = resultat.map(|x| x.1).map_err(|e| format!("{e:?}"));
                self.finir(demande, Rendu::Accueil(r));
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
            Q::Signaler(_) | Q::Groupe { .. } | Q::Rentre { .. } | Q::Manque { .. } => return None,
            _ => panic!("action de la machine rendue à l'app"),
        })
    }

    fn fil(&mut self, srv: &Serveur, soi: Soi, a: discussions::Action) -> Option<D> {
        use discussions::Action as Q;
        let g = self.garde(soi);
        Some(match a {
            Q::Ranger {
                ecriture,
                ik,
                lignes,
            } => {
                for discussions::Rangement { cle, octets, .. } in lignes {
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
                let cle = c.verifying_key().to_sec1_point(false);
                let cle = cle.as_bytes().try_into().unwrap();
                let preuve = Some((cle, s.to_der().as_bytes().to_vec()));
                D::Signe { demande, preuve }
            }
            Q::Fichier {
                demande,
                ik,
                piece,
                quoi,
            } => {
                let reponse = self.piece(srv, soi, (ik, piece), quoi);
                D::Fichier { demande, reponse }
            }
            _ => panic!("action de la machine rendue à l'app"),
        })
    }

    pub fn garder(&mut self, soi: Soi, ik: Ik, piece: Id, octets: Vec<u8>) {
        self.garde(soi).pieces.insert((ik, piece), octets);
    }

    /// Tout ce que l'app garde d'une identité, bout à bout.
    pub fn garde_entiere(&self, soi: Soi) -> Vec<u8> {
        let g = &self.gardes[&soi];
        let l = (g.etat.iter()).chain(g.disque.values().map(|x| &x.1));
        l.chain(g.fils.values()).flatten().copied().collect()
    }

    pub fn gardee(&self, soi: Soi, ik: Ik, piece: Id) -> Option<&Vec<u8>> {
        self.gardes.get(&soi)?.pieces.get(&(ik, piece))
    }

    fn piece(&mut self, srv: &Serveur, soi: Soi, cle: (Ik, Id), quoi: Quoi) -> Reponse {
        let pieces = &mut self.garde(soi).pieces;
        match quoi {
            Quoi::Lire { de, a } => {
                let o = pieces
                    .get(&cle)
                    .and_then(|o| o.get(de as usize..a as usize));
                Reponse::Lu(o.map(|o| Zeroizing::new(o.to_vec())))
            }
            Quoi::LireOriginal { .. } | Quoi::Telecharger { .. } => {
                panic!("aucun gros fichier ici")
            }
            Quoi::Ecrire { de, octets } => {
                let p = pieces.entry(cle).or_default();
                assert_eq!(p.len() as u64, de, "segments dans l'ordre");
                p.extend_from_slice(&octets);
                Reponse::Ecrit(true)
            }
            Quoi::Envoyer {
                chemin,
                jeton,
                octets,
            } => self.segment(srv, "PUT", &chemin, jeton, Some(&octets)),
            Quoi::Recevoir { chemin, jeton, .. } => self.segment(srv, "GET", &chemin, jeton, None),
        }
    }

    fn moment(&mut self, srv: &Serveur, quoi: Quoi) -> Reponse {
        match quoi {
            Quoi::Lire { de, a } => {
                let o = self.moment.get(de as usize..a as usize);
                Reponse::Lu(o.map(|o| Zeroizing::new(o.to_vec())))
            }
            Quoi::Ecrire { de, octets } => {
                assert_eq!(self.moment.len() as u64, de, "segments dans l'ordre");
                self.moment.extend_from_slice(&octets);
                Reponse::Ecrit(true)
            }
            Quoi::Envoyer {
                chemin,
                jeton,
                octets,
            } => {
                let r = self.segment(srv, "PUT", &chemin, jeton, Some(&octets));
                match self.perdue.take() {
                    Some(0) => Reponse::Http {
                        statut: None,
                        octets: Vec::new(),
                    },
                    n => {
                        self.perdue = n.map(|n| n - 1);
                        r
                    }
                }
            }
            Quoi::Recevoir { chemin, jeton, .. } => self.segment(srv, "GET", &chemin, jeton, None),
            Quoi::LireOriginal { .. } | Quoi::Telecharger { .. } => unreachable!(),
        }
    }

    fn segment(
        &mut self,
        srv: &Serveur,
        methode: &str,
        chemin: &str,
        jeton: String,
        corps: Option<&[u8]>,
    ) -> Reponse {
        let passe = self.passent.is_none_or(|n| n > 0);
        self.passent = self.passent.map(|n| n.saturating_sub(1));
        let r = (self.reseau && passe).then(|| {
            let entete = [("Authorization", format!("Bearer {jeton}"))];
            let corps = corps.map(|o| ("application/octet-stream", o));
            self.jetons_segments.insert(jeton);
            srv.requete(methode, chemin, &entete, corps)
        });
        let (statut, octets) = r
            .flatten()
            .map_or((None, Vec::new()), |r| (Some(r.statut), r.corps));
        Reponse::Http { statut, octets }
    }

    /// Faux micro ; la connexion s'établit quand la place de l'autre au relais est connue.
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
                Paire::Ouvrir {
                    essai,
                    relais,
                    offre,
                    cle,
                    ..
                } => {
                    assert!(self.micros.contains(&essai));
                    let place = Place::prendre(relais);
                    let relaye = candidat(place.adresse, "relay");
                    self.cles_appel.push(cle.clone());
                    let cle_autre = None;
                    let pc = Pc {
                        place,
                        cle,
                        cle_autre,
                    };
                    assert!(self.pcs.insert(paire, pc).is_none());
                    if offre {
                        dire(decrit(qui, paire, Description::Offre));
                    }
                    // Un WebRTC mal réglé dit aussi l'adresse du téléphone : au moteur de la taire.
                    for candidat in [candidat(ADRESSE, "host"), relaye] {
                        dire(P::Candidat {
                            qui,
                            paire,
                            candidat,
                        });
                    }
                }
                Paire::Fermer => assert!(self.pcs.remove(&paire).is_some()),
                Paire::Distante { sorte, cle, .. } => {
                    self.pcs.get_mut(&paire).unwrap().cle_autre = Some(cle);
                    if sorte == Description::Offre {
                        dire(decrit(qui, paire, Description::Reponse));
                    }
                }
                Paire::Candidat(c) => {
                    if let Some(a) = c.candidat.strip_suffix(RELAYE) {
                        let mut l = a.rsplit(' ');
                        let (port, ip) = (l.next().unwrap(), l.next().unwrap());
                        let autre = format!("{ip}:{port}").parse().unwrap();
                        self.pcs[&paire].place.lier(autre);
                        let etat = EtatLien::Lie;
                        dire(P::Lien { qui, paire, etat })
                    }
                    self.candidats.push(c.candidat);
                }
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

    /// Un paquet de son sur l'appel en cours, chiffré avant de partir.
    pub fn parler(&self, clair: &[u8]) {
        let pc = self.pcs.values().next().unwrap();
        let (nonce, c) = chiffrer(&pc.cle, b"", clair);
        pc.place.envoyer(&[&nonce[..], &c].concat());
    }

    /// Paquet de l'autre, arrivé par le relais.
    pub fn entendre(&self) -> Option<Vec<u8>> {
        let pc = self.pcs.values().next().unwrap();
        let o = pc.place.recevoir()?;
        let (nonce, c) = o.split_first_chunk().unwrap();
        Some(dechiffrer(pc.cle_autre.as_ref().unwrap(), b"", *nonce, c).expect("clé de l'appel"))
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

fn reponse(r: &contacts::Recue) -> annuaire::Reponse<'_> {
    annuaire::Reponse {
        statut: r.statut,
        date_ms: None,
        corps: &r.corps,
    }
}

fn candidat(a: SocketAddrV4, sorte: &str) -> Candidat {
    let (ip, port) = (a.ip(), a.port());
    Candidat {
        candidat: format!("candidate:1 1 udp 1 {ip} {port} typ {sorte}"),
        mid: Some("0".to_owned()),
        ligne: Some(0),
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
