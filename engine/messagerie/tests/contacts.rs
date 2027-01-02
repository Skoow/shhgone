//! Contacts : inscription à l'annuaire, jetons, recherche, suggestions, QR et envoi d'une demande, face à un faux
//! annuaire.
use ed25519_dalek::SigningKey;
use serde_json::{Value, json};
use shhdrop_core::compte::CleRecup;
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::jetons;
use shhdrop_messagerie::annuaire::{self, Contestation, Corps, EtatLimite, Limite, Niveau};
use shhdrop_messagerie::coffres::{
    self, Bloque, Bouclier, CATEGORIES_MAX, COULEURS, Categorie, Conversation, Echec, Ecrit,
    ErreurEcriture, GesteCategorie, ICONES, Liste, Lu, Prive,
};
use shhdrop_messagerie::contacts::{
    Action, Contacts, DemandeRecue, Erreur, Evenement, Geste, Ouverture, Resultat,
};
use shhdrop_messagerie::conversations::{self, Cx, Enregistrement};
use shhdrop_messagerie::preuve::{self, Reconnue};
use shhdrop_messagerie::{Decision, Ik, Issue, Secret, Signal};
use shhdrop_salon::{
    CleDemandes, CleIdentite, Demande, IdentiteCompte, Motif, Parle, TAILLE_TEXTE_SCELLE,
    Trousseau, boite_demandes, lire_age, lire_certificat, lire_invitation_qr,
    rejoindre_conversation, sceller_demande, verifier_demande, verifier_preuve_qr,
};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;
use std::sync::atomic::{AtomicUsize, Ordering};
use zeroize::Zeroizing;

mod serveur;
use serveur::*;

const INVALIDE: Erreur = Erreur::Annuaire(annuaire::Erreur::ReponseInvalide);
/// Écriture du coffre ratée par le faux serveur (`coffre_rate`).
const COFFRE: Erreur = Erreur::Coffre(ErreurEcriture::Echec(Echec::Autre));

fn refus(statut: u16, code: &str) -> Erreur {
    Erreur::Annuaire(annuaire::Erreur::Serveur {
        statut,
        code: code.into(),
    })
}

static APPS: AtomicUsize = AtomicUsize::new(0);

/// Coffre privé du compte chez le faux serveur : numéro de version et JSON en clair (le
/// chiffrement est le travail de l'app, `tests/coffres.rs`). Partagé par les appareils du compte.
type CoffreServeur = Rc<RefCell<(u64, Vec<u8>)>>;

/// Coffre d'un compte qui vient d'être créé : numéro 1, vide.
fn coffre_neuf() -> CoffreServeur {
    let json = Prive::default().en_json().unwrap().to_vec();
    Rc::new(RefCell::new((1, json)))
}

type Ailleurs = fn(&mut Prive);

/// Le coffre du serveur, changé comme par un autre appareil : numéro suivant.
fn ailleurs(c: &CoffreServeur, f: impl FnOnce(&mut Prive)) {
    let mut p = Prive::de_json(&c.borrow().1).unwrap();
    f(&mut p);
    let version = c.borrow().0 + 1;
    *c.borrow_mut() = (version, p.en_json().unwrap().to_vec());
}

type Id = [u8; 8];

/// Une identité ajoutée sur cet appareil : son enregistrement et ses conversations.
#[derive(Default)]
struct Ajout {
    etat: Option<Vec<u8>>,
    disque: BTreeMap<[u8; 16], (u64, Vec<u8>)>,
    /// Note de départ, à la place de tout le reste.
    note: Option<Vec<u8>>,
    /// Ce qui en est sorti, au réseau comme aux boîtes.
    sorti: Vec<Vec<u8>>,
    /// Numéro chez le faux serveur des boîtes : une connexion à elle.
    numero: usize,
    connexion: Option<u64>,
}

struct App {
    malgre_ik: bool,
    /// Notes de départ qui ne s'écriront pas.
    notes_ratees: u32,
    /// Téléphone sans réseau : requêtes sans réponse, connexions refusées.
    hors_reseau: bool,
    /// Clés de laissez-passer différentes signalées.
    cles_differentes: usize,
    /// L'app s'arrête après avoir fait ce nombre d'actions.
    arret: Option<u32>,
    reveils: Vec<u64>,
    ajouts: BTreeMap<Id, Ajout>,
    identites: BTreeMap<u64, Result<Id, Erreur>>,
    /// Numéro de l'app chez le faux serveur des boîtes ; connexion ouverte.
    numero: usize,
    connexion: Option<u64>,
    /// Enregistrements des conversations : boîte → (version, octets).
    disque: BTreeMap<[u8; 16], (u64, Vec<u8>)>,
    /// Messages reçus.
    recus: Vec<String>,
    /// « Conversation terminée » dites par le moteur.
    terminees: Vec<[u8; 32]>,
    relevees: BTreeMap<u64, Result<Vec<DemandeRecue>, Erreur>>,
    tranchees: BTreeMap<u64, Result<(), Erreur>>,
    /// Écritures du coffre retenues (ni faites ni répondues) tant que c'est vrai.
    retenir_coffre: bool,
    retenues: Vec<coffres::Action>,
    pseudo: &'static str,
    m: Contacts,
    coffre: CoffreServeur,
    /// Plus grand numéro de version du coffre retenu sur l'appareil.
    vu: u64,
    /// Prochaines lectures et écritures du coffre ratées ainsi.
    coffre_coupe: Option<Echec>,
    relus: BTreeMap<u64, Result<(), Erreur>>,
    modifiees: BTreeMap<u64, Result<(), Erreur>>,
    /// Juste avant le n-ième envoi du coffre, un autre appareil l'écrit ainsi.
    ailleurs_au: Option<(u32, Ailleurs)>,
    /// Enregistrement de l'appareil, tel qu'écrit.
    etat: Option<Vec<u8>>,
    /// Heure du serveur, telle que l'app la connaît (ms).
    t: u64,
    /// Réserve de jetons gardée, telle qu'écrite ; écritures faites ; prochaines ratées.
    jetons: Option<Vec<u8>>,
    gardes: usize,
    jetons_rates: u32,
    coffre_rate: u32,
    etat_rate: u32,
    etat_au_rang: Option<u32>,
    resultats: BTreeMap<u64, Result<(), Erreur>>,
    demande: u64,
    /// Trames `0x09` (fermer une boîte) parties.
    fermetures: usize,
    /// Horloge monotone (ms).
    horloge: u64,
    alea: u16,
    reveil: Option<u64>,
    /// Trames `0x05` (créer une boîte) parties.
    creations: Vec<Vec<u8>>,
    /// Fins des demandes des conversations.
    conv_reponses: BTreeMap<u64, Result<(), conversations::Erreur>>,
    /// Réveil demandé par les conversations.
    conv_reveil: Option<u64>,
    /// Code du refus de la prochaine création de boîte.
    boite_refusee: Option<u8>,
    /// Fins des demandes de contact.
    demandees: BTreeMap<u64, Result<(), Erreur>>,
    photos: Vec<(Ik, Option<String>)>,
    trouves: BTreeMap<u64, Result<Option<Resultat>, Erreur>>,
    qrs: BTreeMap<u64, Result<Zeroizing<String>, Erreur>>,
    etats_lien: BTreeMap<u64, Result<Option<u64>, Erreur>>,
    suggestions: BTreeMap<u64, Result<Option<Vec<String>>, Erreur>>,
}

impl App {
    /// La machine d'un appareil.
    fn machine(
        pseudo: &str,
        coffre: coffres::Coffre<Prive>,
        etat: &Option<Vec<u8>>,
        enregistrements: Vec<Enregistrement>,
        jetons: &Option<Vec<u8>>,
        departs: Vec<(Id, Secret)>,
    ) -> Contacts {
        Contacts::ouvrir(Ouverture {
            coffre,
            appareil: etat.clone().map(Zeroizing::new),
            pseudo: pseudo.to_owned(),
            compte: "empreinte-du-compte".to_owned(),
            enregistrements,
            hote: HOTE.to_owned(),
            jetons: jetons.clone().map(Zeroizing::new),
            departs,
        })
    }

    /// Page ouverte sur ce coffre du serveur et cet enregistrement de l'appareil.
    fn page(pseudo: &'static str, coffre: CoffreServeur, etat: Option<Vec<u8>>) -> Self {
        Self {
            malgre_ik: false,
            notes_ratees: 0,
            hors_reseau: false,
            cles_differentes: 0,
            arret: None,
            reveils: Vec::new(),
            ajouts: BTreeMap::new(),
            identites: BTreeMap::new(),
            numero: APPS.fetch_add(1, Ordering::Relaxed),
            connexion: None,
            disque: BTreeMap::new(),
            recus: Vec::new(),
            terminees: Vec::new(),
            relevees: BTreeMap::new(),
            tranchees: BTreeMap::new(),
            retenir_coffre: false,
            retenues: Vec::new(),
            jetons: None,
            gardes: 0,
            jetons_rates: 0,
            pseudo,
            m: Self::machine(
                pseudo,
                coffres::Coffre::ouvrir(0, None),
                &etat,
                Vec::new(),
                &None,
                Vec::new(),
            ),
            coffre,
            vu: 0,
            coffre_coupe: None,
            relus: BTreeMap::new(),
            modifiees: BTreeMap::new(),
            ailleurs_au: None,
            etat,
            t: u64::from(JOUR) * JOUR_MS + 5000,
            coffre_rate: 0,
            etat_rate: 0,
            etat_au_rang: None,
            resultats: BTreeMap::new(),
            demande: 0,
            fermetures: 0,
            horloge: 0,
            alea: 0,
            reveil: None,
            creations: Vec::new(),
            conv_reponses: BTreeMap::new(),
            conv_reveil: None,
            boite_refusee: None,
            demandees: BTreeMap::new(),
            photos: Vec::new(),
            trouves: BTreeMap::new(),
            qrs: BTreeMap::new(),
            etats_lien: BTreeMap::new(),
            suggestions: BTreeMap::new(),
        }
    }

    fn neuve(pseudo: &'static str) -> Self {
        Self::page(pseudo, coffre_neuf(), None)
    }

    /// Compte inscrit (« trouvable »).
    fn compte(srv: &mut Serveur, pseudo: &'static str) -> Self {
        let mut a = Self::neuve(pseudo);
        assert_eq!(a.inscrire(srv, Niveau::Trouvable), Ok(()));
        a
    }

    /// Page suivante : même coffre, même enregistrement de l'appareil, même numéro retenu.
    fn recharger(self) -> Self {
        let mut a = Self::page(self.pseudo, self.coffre, self.etat);
        let coffre = coffres::Coffre::ouvrir(self.vu, None);
        a.m = Self::machine(a.pseudo, coffre, &a.etat, Vec::new(), &None, Vec::new());
        (a.t, a.vu) = (self.t, self.vu);
        a
    }

    /// L'app rouverte sur le même appareil : enregistrement de l'appareil, réserve de jetons,
    /// conversations gardées et numéro du coffre relus.
    fn rouvrir(self) -> Self {
        let enregistrements = self
            .disque
            .iter()
            .map(|(boite, (version, octets))| Enregistrement {
                boite: *boite,
                version: *version,
                octets: Zeroizing::new(octets.clone()),
            });
        let enregistrements = enregistrements.collect();
        let coffre = coffres::Coffre::ouvrir(self.vu, None);
        let note = |(id, x): (&Id, &Ajout)| Some((*id, Zeroizing::new(x.note.clone()?)));
        let departs = self.ajouts.iter().filter_map(note).collect();
        let m = Self::machine(
            self.pseudo,
            coffre,
            &self.etat,
            enregistrements,
            &self.jetons,
            departs,
        );
        let mut a = Self::page(self.pseudo, self.coffre, self.etat);
        (a.m, a.t, a.vu, a.jetons, a.disque) = (m, self.t, self.vu, self.jetons, self.disque);
        a.ajouts = self.ajouts;
        for x in a.ajouts.values_mut() {
            x.numero = APPS.fetch_add(1, Ordering::Relaxed);
            x.connexion = None;
        }
        a
    }

    /// Un autre appareil du compte : même coffre au serveur, rien de gardé.
    fn autre_appareil(&self) -> Self {
        let mut a = Self::page(self.pseudo, self.coffre.clone(), None);
        a.t = self.t;
        a
    }

    /// Le coffre privé du compte, tel qu'il est au serveur.
    fn coffre(&self) -> Prive {
        Prive::de_json(&self.coffre.borrow().1).unwrap()
    }

    /// Contacts du coffre : `ik`, pseudo, vérifié, jour.
    fn contacts(&self) -> Vec<(Ik, String, bool, u32)> {
        let un = |c: &coffres::Contact| (*c.ik(), c.pseudo().to_owned(), c.verifie(), c.depuis());
        self.coffre().premiere.contacts.iter().map(un).collect()
    }

    /// `S_conv` des conversations du coffre, avec l'`ik` de l'autre.
    fn conversations(&self) -> Vec<(Ik, [u8; 32])> {
        let l = self.coffre().premiere.conversations;
        l.iter().map(|c| (c.ik, *c.s_conv)).collect()
    }

    /// Le serveur écrit le coffre s'il en est à `si_version`.
    fn sceller(&mut self, si_version: u64, version: u64, json: &[u8]) -> Ecrit {
        if let Some(e) = self.coffre_coupe {
            return Ecrit::Echec(e);
        }
        if self.coffre_rate > 0 {
            self.coffre_rate -= 1;
            return Ecrit::Echec(Echec::Autre);
        }
        let au_serveur = self.coffre.borrow().0;
        if si_version != au_serveur {
            return Ecrit::Conflit(Some(au_serveur));
        }
        assert!(version > si_version);
        Prive::de_json(json).expect("coffre écrit illisible");
        *self.coffre.borrow_mut() = (version, json.to_vec());
        Ecrit::Ok(version)
    }

    fn lire(&self) -> Lu {
        if let Some(e) = self.coffre_coupe {
            return Lu::Echec(e);
        }
        let (version, json) = self.coffre.borrow().clone();
        Lu::Coffre {
            version,
            json: Some(Zeroizing::new(json)),
        }
    }

    /// Relecture du coffre demandée par l'app.
    fn relire(&mut self, srv: &mut Serveur) -> Result<(), Erreur> {
        self.demande += 1;
        let demande = self.demande;
        let actions = self.envoyer(Evenement::RelireCoffre { demande });
        self.derouler(srv, actions);
        self.relus.remove(&demande).expect("relecture sans réponse")
    }

    fn modifier(&mut self, srv: &mut Serveur, e: Evenement) -> Result<(), Erreur> {
        let actions = self.envoyer(e);
        self.derouler(srv, actions);
        let d = self.demande;
        self.modifiees.remove(&d).expect("coffre sans réponse")
    }

    fn debloquer(&mut self, srv: &mut Serveur, ik: Ik) -> Result<(), Erreur> {
        self.demande += 1;
        let demande = self.demande;
        self.modifier(srv, Evenement::Debloquer { demande, ik })
    }

    fn categorie(&mut self, srv: &mut Serveur, geste: GesteCategorie) -> Result<(), Erreur> {
        self.demande += 1;
        let demande = self.demande;
        self.modifier(srv, Evenement::Categories { demande, geste })
    }

    /// Catégorie neuve, en dernier ; son `id`.
    fn classer(&mut self, srv: &mut Serveur, nom: &str, membres: &[Ik]) -> Result<Id, Erreur> {
        let categorie = Categorie::nouvelle(nom.into(), membres.to_vec()).unwrap();
        let id = categorie.id;
        let rang = usize::MAX;
        self.categorie(srv, GesteCategorie::Poser { categorie, rang })
            .map(|()| id)
    }

    /// Nom et membres de chaque catégorie du coffre du serveur.
    fn categories(&self) -> Vec<(String, Vec<Ik>)> {
        let l = self.coffre().categories(None).into_iter();
        l.map(|c| (c.nom, c.membres)).collect()
    }

    fn quitter(&mut self, srv: &mut Serveur, ik: Ik) -> Result<(), Erreur> {
        self.demande += 1;
        let demande = self.demande;
        self.modifier(srv, Evenement::Quitter { demande, ik })
    }

    fn prolonger(&mut self, srv: &mut Serveur, id: Id) -> Result<(), Erreur> {
        self.demande += 1;
        let demande = self.demande;
        self.modifier(srv, Evenement::ProlongerIdentite { demande, id })
    }

    fn hors_ligne(&mut self, srv: &mut Serveur, id: Id, oui: bool) -> Result<(), Erreur> {
        self.demande += 1;
        let demande = self.demande;
        self.modifier(srv, Evenement::HorsLigne { demande, id, oui })
    }

    fn cx(&self) -> Cx {
        Cx {
            t: self.horloge,
            maintenant: self.t,
            alea: self.alea,
        }
    }

    /// Trames du faux serveur des boîtes pour cette app et ses identités ajoutées.
    fn courrier(&mut self, srv: &mut Serveur) -> Vec<Evenement> {
        let mut pour = |numero: usize, connexion: Option<u64>| -> Vec<Evenement> {
            let Some(connexion) = connexion else {
                return Vec::new();
            };
            let (pour_moi, reste) = std::mem::take(&mut srv.courrier)
                .into_iter()
                .partition(|x| x.0 == numero);
            srv.courrier = reste;
            let recu = |(_, octets)| conversations::Evenement::Recu { connexion, octets };
            let l = pour_moi.into_iter().map(recu);
            l.map(Evenement::Conversations).collect()
        };
        let mut l = pour(self.numero, self.connexion);
        for (id, x) in &self.ajouts {
            l.extend(pour(x.numero, x.connexion).into_iter().map(|e| de(*id, e)));
        }
        l
    }

    fn relever(&mut self, srv: &mut Serveur) -> Result<Vec<DemandeRecue>, Erreur> {
        self.demande += 1;
        let demande = self.demande;
        let actions = self.envoyer(Evenement::Relever { demande });
        self.derouler(srv, actions);
        self.relevees.remove(&demande).expect("relève sans réponse")
    }

    fn ecrire(
        &mut self,
        srv: &mut Serveur,
        ik: Ik,
        texte: &str,
    ) -> Result<(), conversations::Erreur> {
        self.demande += 1;
        let demande = self.demande;
        let e = conversations::Evenement::Ecrire {
            demande,
            ik,
            donnees: Zeroizing::new(texte.as_bytes().to_vec()),
            minuteur: 5,
            retire: None,
        };
        let actions = self.envoyer(Evenement::Conversations(e));
        self.derouler(srv, actions);
        self.conv_reponses.remove(&demande).expect("sans réponse")
    }

    fn lancer_decision(&mut self, choix: char, n: u64) -> (u64, Vec<Action>) {
        self.demande += 1;
        let demande = self.demande;
        let e = match choix {
            'a' => Evenement::Accepter { demande, n },
            'r' => Evenement::Refuser { demande, n },
            _ => Evenement::Bloquer { demande, n },
        };
        (demande, self.envoyer(e))
    }

    fn trancher(&mut self, srv: &mut Serveur, choix: char, n: u64) -> Result<(), Erreur> {
        let (demande, actions) = self.lancer_decision(choix, n);
        self.derouler(srv, actions);
        self.tranchees
            .remove(&demande)
            .expect("décision sans réponse")
    }

    fn accepter(&mut self, srv: &mut Serveur, r: &DemandeRecue) -> Result<(), Erreur> {
        self.trancher(srv, 'a', r.n)
    }

    fn refuser(&mut self, srv: &mut Serveur, r: &DemandeRecue) -> Result<(), Erreur> {
        self.trancher(srv, 'r', r.n)
    }

    fn bloquer(&mut self, srv: &mut Serveur, r: &DemandeRecue) -> Result<(), Erreur> {
        self.trancher(srv, 'b', r.n)
    }

    /// Le même appareil rouvert, inscrit.
    fn recharger_inscrit(self, srv: &mut Serveur) -> Self {
        let mut a = self.rouvrir();
        assert_eq!(a.trouvable(srv), Ok(()));
        a
    }

    /// Un autre appareil du compte, inscrit.
    fn second(&self, srv: &mut Serveur) -> Self {
        let mut a = self.autre_appareil();
        assert_eq!(a.trouvable(srv), Ok(()));
        a
    }

    fn contact(&self, ik: &Ik) -> Option<(Ik, String, bool, u32)> {
        self.contacts().into_iter().find(|c| c.0 == *ik)
    }

    /// Les écritures du coffre retenues sont faites et répondues.
    fn lacher(&mut self, srv: &mut Serveur) {
        self.retenir_coffre = false;
        for a in std::mem::take(&mut self.retenues) {
            self.derouler(srv, vec![Action::Coffre(a)]);
        }
    }

    /// Fait ce que l'action demande ; rend la réponse à donner à la machine.
    fn executer(&mut self, srv: &mut Serveur, a: Action) -> Option<Evenement> {
        Some(match a {
            Action::Requete { requete, quoi } => {
                let reponse = srv.repondre(self.pseudo, &quoi);
                Evenement::Reponse { requete, reponse }
            }
            Action::Coffre(a @ coffres::Action::Sceller { .. }) if self.retenir_coffre => {
                self.retenues.push(a);
                return None;
            }
            Action::Coffre(coffres::Action::Sceller {
                requete,
                si_version,
                version,
                json,
            }) => {
                srv.journal.push("coffre".into());
                if let Some((n, f)) = self.ailleurs_au.take() {
                    match n {
                        1 => ailleurs(&self.coffre, f),
                        _ => self.ailleurs_au = Some((n - 1, f)),
                    }
                }
                let resultat = self.sceller(si_version, version, &json);
                Evenement::CoffreEcrit { requete, resultat }
            }
            Action::Coffre(coffres::Action::Lire { requete }) => {
                srv.journal.push("lecture".into());
                let resultat = self.lire();
                Evenement::CoffreLu { requete, resultat }
            }
            Action::Coffre(coffres::Action::Retenir { rangement, version }) => {
                assert!(version > self.vu, "numéro retenu en arrière");
                self.vu = version;
                let ok = true;
                Evenement::CoffreRetenu { rangement, ok }
            }
            Action::Coffre(coffres::Action::Fait { .. }) => panic!("fin tenue par les contacts"),
            Action::Identite { demande, resultat } => {
                assert!(self.identites.insert(demande, resultat).is_none());
                return None;
            }
            Action::De { id, action } => de(id, self.executer_ajout(srv, id, *action)?),
            Action::Moment(_) => panic!("aucun Moment"),
            Action::Depart { .. } => panic!("la première identité ne part pas"),
            Action::CoffreRelu { demande, resultat } => {
                assert!(self.relus.insert(demande, resultat).is_none());
                return None;
            }
            Action::CoffreModifie { demande, resultat } => {
                assert!(self.modifiees.insert(demande, resultat).is_none());
                return None;
            }
            Action::Relevees { demande, resultat } => {
                assert!(self.relevees.insert(demande, resultat).is_none());
                return None;
            }
            Action::Tranchee { demande, resultat } => {
                assert!(self.tranchees.insert(demande, resultat).is_none());
                return None;
            }
            Action::Jetons { ecriture, octets } => {
                let ok = self.jetons_rates == 0;
                if ok {
                    self.jetons = Some(octets.to_vec());
                    self.gardes += 1;
                } else {
                    self.jetons_rates -= 1;
                }
                Evenement::JetonsRanges { ecriture, ok }
            }
            Action::Appareil { ecriture, octets } => {
                srv.journal.push("etat".into());
                if let Some(n) = &mut self.etat_au_rang {
                    *n = n.wrapping_sub(1);
                    self.etat_rate = u32::from(*n == 0);
                }
                let ok = self.etat_rate == 0;
                if ok {
                    self.etat = Some(octets.to_vec());
                } else {
                    self.etat_rate -= 1;
                }
                Evenement::AppareilRange { ecriture, ok }
            }
            Action::Reponse { demande, resultat } => {
                assert!(self.resultats.insert(demande, resultat).is_none());
                return None;
            }
            Action::EtatLien { demande, resultat } => {
                assert!(self.etats_lien.insert(demande, resultat).is_none());
                return None;
            }
            Action::Qr { demande, resultat } | Action::Lien { demande, resultat } => {
                assert!(self.qrs.insert(demande, resultat).is_none());
                return None;
            }
            Action::Trouve { demande, resultat } => {
                assert!(self.trouves.insert(demande, resultat).is_none());
                return None;
            }
            Action::Suggestions { demande, resultat } => {
                assert!(self.suggestions.insert(demande, resultat).is_none());
                return None;
            }
            Action::Reveiller { a } => {
                self.reveils.push(a);
                self.reveil = Some(a);
                return None;
            }
            Action::Vignette { .. } => return None,
            Action::Photos { ik, jeton } => {
                self.photos.push((ik, jeton));
                return None;
            }
            Action::Demandee { demande, resultat } => {
                assert!(self.demandees.insert(demande, resultat).is_none());
                return None;
            }
            Action::Conversations(a) => {
                use conversations::{Action as A, Evenement as E};
                Evenement::Conversations(match a {
                    A::Jeton { .. } | A::Blocages { .. } | A::Coffre { .. } => {
                        panic!("action tenue par les contacts")
                    }
                    A::Reveiller { a } => {
                        self.conv_reveil = Some(a);
                        return None;
                    }
                    A::Ranger {
                        ecriture,
                        boite,
                        octets,
                        version,
                        ..
                    } => {
                        let issue = if self.disque.get(&boite).map_or(0, |d| d.0) == version {
                            self.disque.insert(boite, (version + 1, octets.to_vec()));
                            Issue::Ok
                        } else {
                            Issue::Conflit
                        };
                        E::Range { ecriture, issue }
                    }
                    A::Effacer { ecriture, boite } => {
                        self.disque.remove(&boite);
                        let issue = Issue::Ok;
                        E::Range { ecriture, issue }
                    }
                    A::Message {
                        remise, donnees, ..
                    } => {
                        self.recus
                            .push(String::from_utf8(donnees.to_vec()).unwrap());
                        E::Remis { remise, ok: true }
                    }
                    A::Envoyer { connexion, octets } if octets[0] == 0x05 => {
                        let id = octets[1..17].to_vec();
                        self.creations.push(octets.clone());
                        match self.boite_refusee.take() {
                            Some(code) => {
                                let octets = [&[0x83][..], &id, &[code]].concat();
                                E::Recu { connexion, octets }
                            }
                            None => {
                                srv.boite_recu(self.numero, &octets);
                                return None;
                            }
                        }
                    }
                    A::Reponse { demande, resultat } => {
                        self.conv_reponses.insert(demande, resultat.map(|_| ()));
                        return None;
                    }
                    A::Connecter { connexion } => {
                        self.connexion = Some(connexion);
                        srv.connecter(self.numero);
                        E::Ouverte { connexion }
                    }
                    A::Envoyer { octets, .. } if octets[0] == 0x09 => {
                        self.fermetures += 1;
                        srv.boite_recu(self.numero, &octets);
                        return None;
                    }
                    A::Envoyer { octets, .. } => {
                        srv.boite_recu(self.numero, &octets);
                        return None;
                    }
                    A::Signaler(Signal::CleDifferente) => {
                        self.cles_differentes += 1;
                        return None;
                    }
                    A::Terminee { ik } => {
                        self.terminees.push(ik);
                        return None;
                    }
                    _ => return None,
                })
            }
        })
    }

    /// Comme `executer`, pour une identité ajoutée : son propre état, ses propres boîtes.
    fn executer_ajout(&mut self, srv: &mut Serveur, id: Id, a: Action) -> Option<Evenement> {
        use conversations::{Action as A, Evenement as E};
        let x = self.ajouts.entry(id).or_insert_with(|| Ajout {
            numero: APPS.fetch_add(1, Ordering::Relaxed),
            ..Ajout::default()
        });
        match a {
            Action::Requete { requete, .. } if self.hors_reseau => {
                let reponse = None;
                Some(Evenement::Reponse { requete, reponse })
            }
            Action::Requete { requete, quoi } => {
                assert!(!quoi.session, "session avec une identité ajoutée");
                x.sorti.push(quoi.route.clone().into_bytes());
                if let Corps::Json(o) = &quoi.corps {
                    x.sorti.push(o.to_vec());
                }
                let reponse = srv.repondre(self.pseudo, &quoi);
                Some(Evenement::Reponse { requete, reponse })
            }
            Action::Appareil { ecriture, octets } => {
                srv.journal.push("etat".into());
                x.etat = Some(octets.to_vec());
                Some(Evenement::AppareilRange { ecriture, ok: true })
            }
            Action::Depart { ecriture, octets } => {
                let ok = self.notes_ratees == 0;
                if ok {
                    srv.journal.push("note".into());
                    (x.etat, x.note) = (None, octets.map(|o| o.to_vec()));
                    x.disque.clear();
                } else {
                    self.notes_ratees -= 1;
                }
                Some(Evenement::DepartRange { ecriture, ok })
            }
            Action::Conversations(A::Ranger {
                ecriture,
                boite,
                octets,
                version,
                ..
            }) => {
                assert_eq!(x.disque.get(&boite).map_or(0, |d| d.0), version);
                x.disque.insert(boite, (version + 1, octets.to_vec()));
                let issue = Issue::Ok;
                Some(Evenement::Conversations(E::Range { ecriture, issue }))
            }
            Action::Conversations(A::Effacer { ecriture, boite }) => {
                x.disque.remove(&boite);
                let issue = Issue::Ok;
                Some(Evenement::Conversations(E::Range { ecriture, issue }))
            }
            Action::Conversations(A::Connecter { connexion }) if self.hors_reseau => {
                let code = 1006;
                Some(Evenement::Conversations(E::Fermee { connexion, code }))
            }
            Action::Conversations(A::Connecter { connexion }) => {
                x.connexion = Some(connexion);
                srv.connecter(x.numero);
                Some(Evenement::Conversations(E::Ouverte { connexion }))
            }
            Action::Conversations(A::Envoyer { octets, .. }) => {
                srv.boite_recu(x.numero, &octets);
                x.sorti.push(octets);
                None
            }
            Action::Coffre(_) | Action::Jetons { .. } | Action::Reveiller { .. } => {
                panic!("action du compte, pas d'une identité")
            }
            a => self.executer(srv, a),
        }
    }

    fn creer_identite(&mut self, srv: &mut Serveur, pseudo: &str, jours: u8) -> Result<Id, Erreur> {
        self.demande += 1;
        let demande = self.demande;
        let e = Evenement::CreerIdentite {
            demande,
            pseudo: pseudo.to_owned(),
            nom: format!("Nom de {pseudo}"),
            jours,
            niveau: Niveau::Trouvable,
        };
        let actions = self.envoyer(e);
        self.derouler(srv, actions);
        self.identites.remove(&demande).expect("création sans fin")
    }

    fn ouvrir_identite(&mut self, srv: &mut Serveur, id: Id) -> Result<Id, Erreur> {
        self.demande += 1;
        let demande = self.demande;
        let (appareil, enregistrements) = self.garde_de(id);
        let e = Evenement::OuvrirIdentite {
            demande,
            id,
            appareil,
            enregistrements,
        };
        let actions = self.envoyer(e);
        self.derouler(srv, actions);
        self.identites.remove(&demande).expect("ouverture sans fin")
    }

    /// Ce que l'appareil garde de l'identité `id`.
    fn garde_de(&self, id: Id) -> (Option<Secret>, Vec<Enregistrement>) {
        let Some(x) = self.ajouts.get(&id) else {
            return (None, Vec::new());
        };
        let un = |(boite, (version, o)): (&[u8; 16], &(u64, Vec<u8>))| Enregistrement {
            boite: *boite,
            version: *version,
            octets: Zeroizing::new(o.clone()),
        };
        let etat = x.etat.clone().map(Zeroizing::new);
        (etat, x.disque.iter().map(un).collect())
    }

    /// Sa réponse, si elle est déjà là.
    fn supprimer_identite(&mut self, srv: &mut Serveur, id: Id) -> Option<Result<Id, Erreur>> {
        self.demande += 1;
        let demande = self.demande;
        let (appareil, enregistrements) = self.garde_de(id);
        let actions = self.envoyer(Evenement::SupprimerIdentite {
            demande,
            id,
            appareil,
            enregistrements,
        });
        self.derouler(srv, actions);
        self.identites.remove(&demande)
    }

    fn heure(&mut self, srv: &mut Serveur, ms: u64) {
        self.horloge += ms;
        self.t += ms;
        let actions = self.envoyer(Evenement::Heure);
        self.derouler(srv, actions);
    }

    fn ajoutee(&self, id: Id) -> coffres::Ajoutee {
        let l = self.coffre().identites;
        l.into_iter().find(|a| a.id == id).unwrap()
    }

    fn derouler(&mut self, srv: &mut Serveur, mut actions: Vec<Action>) {
        let mut file = std::collections::VecDeque::new();
        loop {
            for a in actions.drain(..) {
                if self.arret == Some(0) {
                    return;
                }
                self.arret = self.arret.map(|n| n - 1);
                file.extend(self.executer(srv, a));
            }
            file.extend(self.courrier(srv));
            let Some(e) = file.pop_front() else {
                return;
            };
            self.t = self.t.max(srv.maintenant);
            let cx = self.cx();
            actions = self.m.traiter(&cx, e);
        }
    }

    /// Comme `derouler`, la `n`-ième écriture de l'enregistrement de l'appareil ratée.
    fn derouler_avec_etat_rate(&mut self, srv: &mut Serveur, actions: Vec<Action>, n: u32) {
        self.etat_au_rang = Some(n);
        self.derouler(srv, actions);
        self.etat_au_rang = None;
    }

    fn lancer(&mut self, niveau: Niveau) -> (u64, Vec<Action>) {
        self.demande += 1;
        let e = Evenement::Inscrire {
            demande: self.demande,
            niveau,
        };
        let cx = self.cx();
        (self.demande, self.m.traiter(&cx, e))
    }

    fn inscrire(&mut self, srv: &mut Serveur, niveau: Niveau) -> Result<(), Erreur> {
        let (demande, actions) = self.lancer(niveau);
        self.derouler(srv, actions);
        self.resultats
            .remove(&demande)
            .expect("inscription sans réponse")
    }

    fn envoyer(&mut self, e: Evenement) -> Vec<Action> {
        let cx = self.cx();
        self.m.traiter(&cx, e)
    }

    fn lancer_recherche(&mut self, pseudo: &str) -> (u64, Vec<Action>) {
        self.demande += 1;
        let e = Evenement::Chercher {
            demande: self.demande,
            pseudo: pseudo.to_owned(),
        };
        (self.demande, self.envoyer(e))
    }

    fn chercher(&mut self, srv: &mut Serveur, pseudo: &str) -> Result<Option<Resultat>, Erreur> {
        let (demande, actions) = self.lancer_recherche(pseudo);
        self.derouler(srv, actions);
        self.trouves
            .remove(&demande)
            .expect("recherche sans réponse")
    }

    fn afficher(&mut self, srv: &mut Serveur) -> Result<String, Erreur> {
        self.demande += 1;
        let demande = self.demande;
        let actions = self.envoyer(Evenement::AfficherQr { demande });
        self.derouler(srv, actions);
        let r = self.qrs.remove(&demande).expect("QR sans réponse");
        r.map(|x| x.to_string())
    }

    /// Scan du QR que `autre` affiche.
    fn scanner(&mut self, srv: &mut Serveur, autre: &mut App) -> Result<Option<Resultat>, Erreur> {
        let qr = autre.afficher(srv)?;
        self.chercher_qr(srv, &qr)
    }

    fn chercher_qr(&mut self, srv: &mut Serveur, texte: &str) -> Result<Option<Resultat>, Erreur> {
        self.demande += 1;
        let demande = self.demande;
        let texte = Zeroizing::new(texte.to_owned());
        let actions = self.envoyer(Evenement::ChercherQr { demande, texte });
        self.derouler(srv, actions);
        self.trouves.remove(&demande).expect("QR sans réponse")
    }

    fn creer_lien(&mut self, srv: &mut Serveur) -> Result<String, Erreur> {
        self.demande += 1;
        let demande = self.demande;
        let actions = self.envoyer(Evenement::CreerLien { demande });
        self.derouler(srv, actions);
        let r = self.qrs.remove(&demande).expect("lien sans réponse");
        r.map(|x| x.to_string())
    }

    fn etat_lien(&mut self, srv: &mut Serveur, couper: bool) -> Result<Option<u64>, Erreur> {
        self.demande += 1;
        let demande = self.demande;
        let actions = self.envoyer(Evenement::EtatLien { demande, couper });
        self.derouler(srv, actions);
        self.etats_lien.remove(&demande).expect("état sans réponse")
    }

    fn ouvrir_lien(&mut self, srv: &mut Serveur, texte: &str) -> Result<Option<Resultat>, Erreur> {
        self.demande += 1;
        let demande = self.demande;
        let texte = Zeroizing::new(texte.to_owned());
        let actions = self.envoyer(Evenement::ChercherLien { demande, texte });
        self.derouler(srv, actions);
        self.trouves.remove(&demande).expect("lien sans réponse")
    }

    /// Frappe de `debut` : la demande, le réveil pas encore sonné.
    fn frapper(&mut self, srv: &mut Serveur, debut: &str) -> u64 {
        self.demande += 1;
        let demande = self.demande;
        let debut = debut.to_owned();
        let actions = self.envoyer(Evenement::Suggerer { demande, debut });
        self.derouler(srv, actions);
        demande
    }

    /// Le temps passe ; le réveil sonne s'il est dû.
    fn attendre(&mut self, srv: &mut Serveur, ms: u64) {
        self.horloge += ms;
        if self.reveil.is_some_and(|a| a <= self.horloge) {
            self.reveil = None;
            let actions = self.envoyer(Evenement::Heure);
            self.derouler(srv, actions);
        }
        if self.conv_reveil.is_some_and(|a| a <= self.horloge) {
            self.conv_reveil = None;
            let e = Evenement::Conversations(conversations::Evenement::Heure);
            let actions = self.envoyer(e);
            self.derouler(srv, actions);
        }
    }

    fn lancer_demande(&mut self, a: &Resultat, message: &str) -> (u64, Vec<Action>) {
        self.demande += 1;
        let e = Evenement::Demander {
            demande: self.demande,
            a: Resultat {
                fiche: a.fiche.clone(),
                pseudo: a.pseudo.clone(),
                secret_qr: a.secret_qr.clone(),
                lien: a.lien,
                hors: a.hors,
            },
            message: message.to_owned(),
            malgre_ik: self.malgre_ik,
        };
        (self.demande, self.envoyer(e))
    }

    fn demander(&mut self, srv: &mut Serveur, a: &Resultat, message: &str) -> Result<(), Erreur> {
        let (demande, actions) = self.lancer_demande(a, message);
        self.derouler(srv, actions);
        self.demandees
            .remove(&demande)
            .expect("demande sans réponse")
    }

    /// Fiche de `pseudo`, par la recherche.
    fn fiche(&mut self, srv: &mut Serveur, pseudo: &str) -> Resultat {
        self.chercher(srv, pseudo).unwrap().unwrap()
    }

    fn boite(&self) -> [u8; 16] {
        boite_demandes(self.coffre().premiere.boite.as_ref().unwrap())
    }

    /// Le dépôt `i` de la boîte de ce compte, ouvert comme à la relève : la demande, le pseudo
    /// si l'entrée jointe se vérifie au jour du dépôt, et le Welcome rejoint.
    fn ouvrir_depot(&self, srv: &Serveur, i: usize) -> (Demande, Option<String>) {
        let (_, scellee, jour) = &srv.depots[&self.boite()][i];
        let t = Trousseau::importer(&self.demandes()).unwrap();
        let (d, _) = t.ouvrir_demande(scellee, &self.boite()).unwrap();
        let cle = srv.cle.verifying_key().to_bytes();
        let pseudo = verifier_demande(&d, &cle, *jour).ok().map(|e| e.pseudo);
        let nous = unb64u(self.etat()["identite"].as_str().unwrap()).unwrap();
        let nous = IdentiteCompte::importer(&nous).unwrap();
        rejoindre_conversation(&nous, &d.welcome, &d.ik).unwrap();
        (d, pseudo)
    }

    /// Frappe, puis 300 ms sans frappe.
    fn suggerer(&mut self, srv: &mut Serveur, debut: &str) -> Result<Option<Vec<String>>, Erreur> {
        let demande = self.frapper(srv, debut);
        self.attendre(srv, 300);
        self.suggestions
            .remove(&demande)
            .expect("suggestion sans réponse")
    }

    fn trouvable(&mut self, srv: &mut Serveur) -> Result<(), Erreur> {
        self.inscrire(srv, Niveau::Trouvable)
    }

    fn etat(&self) -> Value {
        serde_json::from_slice(self.etat.as_ref().unwrap()).unwrap()
    }

    fn kps_gardes(&self) -> Vec<Vec<u8>> {
        let l = self.etat()["kps"].as_array().unwrap().clone();
        l.iter()
            .map(|k| unb64u(k.as_str().unwrap()).unwrap())
            .collect()
    }

    /// Clé publique de l'appareil, lue dans l'identité gardée.
    fn cle_appareil(&self) -> [u8; 32] {
        let e = unb64u(self.etat()["identite"].as_str().unwrap()).unwrap();
        *IdentiteCompte::importer(&e)
            .unwrap()
            .certificat()
            .appareil()
    }

    fn demandes(&self) -> Vec<u8> {
        self.coffre().premiere.demandes.as_ref().unwrap().to_vec()
    }

    fn ik(&self) -> [u8; 32] {
        CleIdentite::depuis_graine(self.coffre().premiere.identite.as_ref().unwrap()).ik()
    }
}

fn de(id: Id, e: Evenement) -> Evenement {
    let evenement = Box::new(e);
    Evenement::De { id, evenement }
}

fn hex(o: &[u8]) -> String {
    o.iter().map(|x| format!("{x:02x}")).collect()
}

fn contient(o: &[u8], x: &[u8]) -> bool {
    o.windows(x.len()).any(|f| f == x)
}

/// Jour du certificat porté par la credential d'un KeyPackage : `ik` ‖ appareil ‖ jour.
fn jour_du_certificat(kp: &[u8], ik: &[u8; 32]) -> u32 {
    let i = kp.windows(32).position(|f| f == ik).unwrap();
    lire_certificat(&kp[i..i + 132]).unwrap().jour()
}

#[test]
fn identite_boite_et_qr_ecrits_au_coffre_avant_toute_requete_certificat_au_jour_du_serveur_20_keypackages()
 {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    // Identité, puis trousseau des clés de demandes, gardés avant la publication ; l'identité
    // d'appareil au coffre, puis gardée avec ses KeyPackages avant leur publication.
    let attendu = [
        "lecture",
        "coffre",
        "coffre",
        ENTREE,
        "GET directory/key",
        "coffre",
        "coffre",
        "etat",
        KPS,
        "etat",
        CLES_JETONS,
        JETONS,
    ];
    assert_eq!(srv.journal, attendu);
    let d = a.demandes();
    assert_eq!((d.len(), &d[..2]), (42, &[1, 1][..]));
    let c = &a.coffre();
    let (graine, qr) = (
        c.premiere.identite.clone().unwrap(),
        c.premiere.qr.clone().unwrap(),
    );
    let s_boite = c.premiere.boite.clone().unwrap();
    assert!(c.premiere.entree.is_some() && c.premiere.appareil.is_some());
    assert_eq!(c.premiere.niveau, Some(Niveau::Trouvable));
    let f = srv.fiches["alice"].clone();
    assert_eq!((f.kps.len(), f.dernier), (20, 0));
    assert_eq!(f.ik, a.ik());
    assert_eq!(f.niveau, "trouvable");
    // Clé de demandes publiée : celle du trousseau, au jour du serveur.
    let k = Trousseau::importer(&d).unwrap();
    let k = k
        .cle_certifiee(&CleIdentite::depuis_graine(&graine), &f.boite)
        .unwrap();
    assert_eq!((f.cle, f.jour_cle), (k.cle.to_vec(), u64::from(JOUR)));
    assert_eq!(jour_du_certificat(&f.kps[1], &a.ik()), JOUR);
    // KeyPackages publiés oubliés de l'enregistrement, gardés comme « publiés ».
    assert!(a.kps_gardes().is_empty());
    assert_eq!(a.etat()["publies"].as_array().unwrap().len(), 20);
    assert_eq!(a.etat()["decisions"], 0);
    // Rien de secret ne part : ni la graine, ni le secret du QR, ni le trousseau, ni l'identité
    // d'appareil ; `s_boite` seulement avec l'entrée.
    let appareil = c.premiere.appareil.clone().unwrap();
    for (corps, nom) in srv
        .corps
        .iter()
        .zip(srv.journal.iter().filter(|x| x.contains(' ')))
    {
        let secrets: [&[u8]; 4] = [&graine[..], &qr[..], &d[2..34], &appareil[..32]];
        for s in secrets {
            assert!(!contient(corps, hex(s).as_bytes()));
            assert!(!contient(corps, b64u(s).as_bytes()));
        }
        assert_eq!(
            contient(corps, b64u(&s_boite[..]).as_bytes()),
            nom == ENTREE
        );
    }
    assert!(a.m.conversations().is_some());
    // Une seconde inscription garde la même identité, et ne republie aucun KeyPackage.
    assert_eq!(a.inscrire(&mut srv, Niveau::Introuvable), Ok(()));
    assert_eq!(a.coffre().premiere.niveau, Some(Niveau::Introuvable));
    assert_eq!(a.coffre().premiere.identite, Some(graine));
    assert_eq!(a.coffre().premiere.qr, Some(qr));
    assert_eq!(a.coffre().premiere.boite, Some(s_boite));
    assert_eq!(srv.fiches["alice"].niveau, "introuvable");
    assert_eq!(srv.publies(), 1);
}

#[test]
fn cle_du_jour_neuve_au_7e_jour_gardee_au_coffre_avant_d_etre_publiee_l_ancienne_gardee_31_jours_plus_apres()
 {
    let mut srv = Serveur::nouveau();
    let mut b = App::compte(&mut srv, "bob");
    let t0 = b.t;
    let cle0 = srv.fiches["bob"].cle.clone();
    assert_eq!(srv.fiches["bob"].jour_cle, u64::from(JOUR));
    let t1 = b.demandes();
    // Avant 7 jours : même clé ; l'entrée du jour va au coffre, la réserve de jetons se refait.
    srv.maintenant = t0 + 6 * JOUR_MS;
    b.t = srv.maintenant;
    let n = srv.journal.len();
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.journal[n..], [ENTREE, "coffre", CLES_JETONS, JETONS]);
    assert_eq!((&srv.fiches["bob"].cle, b.demandes()), (&cle0, t1.clone()));
    // 7e jour : clé neuve ; publication perdue : le trousseau du coffre la porte déjà, non publiée.
    srv.maintenant = t0 + 7 * JOUR_MS;
    b.t = srv.maintenant;
    srv.coupee = Some(ENTREE);
    let n = srv.journal.len();
    assert_eq!(b.trouvable(&mut srv), Err(Erreur::Reseau));
    srv.coupee = None;
    assert_eq!(srv.journal[n..], ["coffre", ENTREE]);
    let t2 = b.demandes();
    assert_eq!(t2[..2], [1, 2]);
    assert_eq!(srv.fiches["bob"].cle, cle0);
    // Publiée à l'essai suivant, sans autre clé neuve ; puis notée publiée au coffre.
    let n = srv.journal.len();
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.journal[n..], [ENTREE, "coffre", CLES_JETONS, JETONS]);
    assert_ne!(srv.fiches["bob"].cle, cle0);
    assert_eq!(srv.fiches["bob"].jour_cle, u64::from(JOUR) + 7);
    assert_eq!(b.demandes()[..42], t2[..42]);
    assert_ne!(b.demandes(), t2);
    // L'ancienne clé reste au coffre 31 jours après son remplacement.
    srv.maintenant = t0 + 38 * JOUR_MS;
    b.t = srv.maintenant;
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert!(contient(&b.demandes(), &t1[2..34]));
    // Au-delà, elle en est effacée.
    srv.maintenant = t0 + 39 * JOUR_MS;
    b.t = srv.maintenant;
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert!(!contient(&b.demandes(), &t1[2..34]));
}

/// Le trousseau a changé au coffre (autre appareil) depuis la lecture : rien n'est publié.
#[test]
fn trousseau_change_ailleurs_rien_n_est_publie() {
    let mut srv = Serveur::nouveau();
    let mut b = App::compte(&mut srv, "bob");
    b.t += 7 * JOUR_MS;
    let autre = Trousseau::nouveau(&[9; 32], JOUR + 7).exporter();
    ailleurs(&b.coffre, |p| p.premiere.demandes = Some(autre.clone()));
    let n = srv.journal.len();
    // Envoi refusé (conflit), coffre relu : le trousseau neuf ne s'y applique plus.
    let refusee = Erreur::Coffre(ErreurEcriture::Refusee);
    assert_eq!(b.trouvable(&mut srv), Err(refusee));
    assert_eq!(srv.journal[n..], ["coffre", "lecture"]);
    assert_eq!(b.coffre().premiere.demandes, Some(autre.clone()));
    // Refaite : elle reprend sur le trousseau de l'autre appareil.
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_eq!(
        b.coffre().premiere.demandes.as_ref().map(|d| &d[..42]),
        Some(&autre[..42])
    );
}

#[test]
fn niveau_au_coffre() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    assert_eq!(a.coffre().premiere.niveau, Some(Niveau::Trouvable));
    assert_eq!(a.inscrire(&mut srv, Niveau::Introuvable), Ok(()));
    assert_eq!(a.coffre().premiere.niveau, Some(Niveau::Introuvable));
    assert_eq!(srv.fiches["alice"].niveau, "introuvable");
}

/// Part de `rechargement_garde_identite` : même clé d'appareil, aucun KeyPackage republié.
#[test]
fn rechargement_garde_identite() {
    let mut srv = Serveur::nouveau();
    let b1 = App::compte(&mut srv, "bob");
    let (identite, cle) = (b1.etat()["identite"].clone(), b1.cle_appareil());
    assert!(identite.is_string());
    assert!(b1.kps_gardes().is_empty());
    let mut b2 = b1.recharger();
    let n = srv.journal.len();
    assert_eq!(b2.trouvable(&mut srv), Ok(()));
    assert_eq!(
        srv.journal[n..],
        ["lecture", ENTREE, CLE, CLES_JETONS, JETONS]
    );
    assert_eq!(srv.publies(), 1);
    assert_eq!(
        (b2.etat()["identite"].clone(), b2.cle_appareil()),
        (identite, cle)
    );
    assert!(b2.m.conversations().is_some());
}

/// Enregistrement de l'appareil perdu (ou nouvel appareil) : l'identité d'appareil du coffre est
/// reprise, avec 20 KeyPackages neufs, gardés avant d'être publiés.
#[test]
fn enregistrement_perdu_identite_du_coffre_keypackages_neufs() {
    let mut srv = Serveur::nouveau();
    let b1 = App::compte(&mut srv, "bob");
    let (cle, avant) = (b1.cle_appareil(), srv.fiches["bob"].kps.clone());
    let au_coffre = b1.coffre().premiere.appareil.clone();
    let mut b2 = App::page("bob", b1.coffre, None);
    let n = srv.journal.len();
    assert_eq!(b2.trouvable(&mut srv), Ok(()));
    assert_eq!(
        srv.journal[n..],
        [
            "lecture",
            ENTREE,
            CLE,
            "etat",
            KPS,
            "etat",
            CLES_JETONS,
            JETONS
        ]
    );
    assert_eq!(b2.cle_appareil(), cle);
    assert_eq!(b2.coffre().premiere.appareil, au_coffre);
    let f = &srv.fiches["bob"];
    assert_eq!(f.kps.len(), 20);
    assert!(f.kps.iter().all(|k| !avant.contains(k)));
}

/// Identité d'appareil d'une autre graine (coffre remplacé) : jamais reprise.
#[test]
fn identite_d_une_autre_graine_refaite() {
    let mut srv = Serveur::nouveau();
    let a = App::compte(&mut srv, "alice");
    let coffre = coffre_neuf();
    ailleurs(&coffre, |p| {
        p.premiere.appareil = a.coffre().premiere.appareil
    });
    let mut b = App::page("bob", coffre, a.etat.clone());
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_ne!(b.cle_appareil(), a.cle_appareil());
    assert_ne!(b.coffre().premiere.appareil, a.coffre().premiere.appareil);
    let kp = &srv.fiches["bob"].kps[0];
    assert_eq!(jour_du_certificat(kp, &b.ik()), JOUR);
}

#[test]
fn keypackages_gardes_avant_leur_publication_publication_perdue_publies_a_la_page_suivante_tels_quels()
 {
    let mut srv = Serveur::nouveau();
    srv.panne = Some(KPS);
    let mut c = App::neuve("bob");
    let refus = annuaire::Erreur::Serveur {
        statut: 500,
        code: "panne".into(),
    };
    assert_eq!(c.trouvable(&mut srv), Err(Erreur::Annuaire(refus)));
    assert!(c.m.conversations().is_none());
    let gardes = c.kps_gardes();
    assert_eq!(gardes.len(), 20);
    srv.panne = None;
    let mut b = c.recharger();
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.fiches["bob"].kps, gardes);
    assert!(b.kps_gardes().is_empty());
    let n = srv.journal.len();
    assert_eq!(srv.journal[n - 4..], [KPS, "etat", CLES_JETONS, JETONS]);
    // Même page, sans réseau cette fois : refaits à l'inscription suivante, tels quels.
    let mut d = App::neuve("dan");
    srv.coupee = Some(KPS);
    assert_eq!(d.trouvable(&mut srv), Err(Erreur::Reseau));
    srv.coupee = None;
    let gardes = d.kps_gardes();
    assert_eq!(d.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.fiches["dan"].kps, gardes);
}

#[test]
fn entree_d_annuaire_d_un_autre_compte_signature_valable_refusee() {
    let mut srv = Serveur::nouveau();
    srv.premiere = Some(None);
    App::compte(&mut srv, "alice");
    let mut b = App::neuve("bob");
    assert_eq!(b.trouvable(&mut srv), Err(INVALIDE));
    assert!(b.coffre().premiere.entree.is_none());
    assert!(b.etat.is_none());
    assert!(b.m.conversations().is_none());
    // Même pseudo, autre `ik` : refusée aussi.
    let mut a2 = App::neuve("alice");
    assert_eq!(a2.trouvable(&mut srv), Err(INVALIDE));
    assert!(a2.coffre().premiere.entree.is_none());
    // Même `ik`, autre pseudo : refusée aussi.
    srv.premiere = None;
    srv.autre_pseudo = Some("mallory");
    let mut c = App::neuve("carole");
    assert_eq!(c.trouvable(&mut srv), Err(INVALIDE));
    assert!(c.coffre().premiere.entree.is_none() && c.etat.is_none());
}

/// Entrée signée par une autre clé que celle de l'annuaire : refusée, rien n'est gardé ni publié.
#[test]
fn entree_mal_signee_refusee() {
    let mut srv = Serveur::nouveau();
    srv.faussaire = Some(SigningKey::from_bytes(&[8; 32]));
    let mut b = App::neuve("bob");
    assert_eq!(b.trouvable(&mut srv), Err(INVALIDE));
    assert_eq!(srv.publies(), 0);
    assert!(b.coffre().premiere.entree.is_none() && b.etat.is_none());
    // Refaite face au vrai annuaire : même identité, même clé de demandes.
    let (graine, t) = (b.coffre().premiere.identite.clone(), b.demandes());
    srv.faussaire = None;
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_eq!(
        (b.coffre().premiere.identite.clone(), b.demandes()),
        (graine, t)
    );
}

#[test]
fn fermer_pendant_inscrire_annuaire_refus_ferme_messagerie_jamais_laissee_ouverte() {
    let mut srv = Serveur::nouveau();
    let a = App::compte(&mut srv, "alice");
    let mut c = a.recharger();
    let (demande, mut actions) = c.lancer(Niveau::Trouvable);
    // Coffre lu, puis l'entrée part.
    let lu = c.executer(&mut srv, actions.remove(0)).unwrap();
    let actions = c.envoyer(lu);
    assert!(matches!(actions[..], [Action::Requete { .. }]));
    let cx = c.cx();
    let fin = c.m.traiter(&cx, Evenement::Fermer);
    assert!(matches!(
        fin[..],
        [Action::Reponse { demande: d, resultat: Err(Erreur::Ferme) }] if d == demande
    ));
    // La réponse arrive après : plus rien ne se fait.
    let n = srv.journal.len();
    c.derouler(&mut srv, actions);
    assert_eq!(srv.journal[n..], [ENTREE]);
    assert!(c.resultats.is_empty());
    assert!(c.m.conversations().is_none());
    assert_eq!(c.trouvable(&mut srv), Err(Erreur::Ferme));
}

/// Fermée à n'importe quelle étape de la première inscription : la réponse attendue arrive
/// ensuite, plus rien ne part.
#[test]
fn fermer_a_chaque_etape_plus_rien_ne_part() {
    for etape in 0..9 {
        let mut srv = Serveur::nouveau();
        let mut a = App::neuve("alice");
        let (demande, mut actions) = a.lancer(Niveau::Trouvable);
        let cx = a.cx();
        for _ in 0..etape {
            assert_eq!(actions.len(), 1, "{etape}");
            let e = a.executer(&mut srv, actions.remove(0)).unwrap();
            actions = a.m.traiter(&cx, e);
        }
        assert_eq!(actions.len(), 1, "{etape}");
        let fin = a.m.traiter(&cx, Evenement::Fermer);
        assert!(
            matches!(
                fin[..],
                [Action::Reponse { demande: d, resultat: Err(Erreur::Ferme) }] if d == demande
            ),
            "{etape}"
        );
        let e = a.executer(&mut srv, actions.remove(0)).unwrap();
        assert!(a.m.traiter(&cx, e).is_empty(), "{etape}");
        assert!(a.m.conversations().is_none());
    }
}

/// Fermer après l'inscription : les conversations sont lâchées.
#[test]
fn fermer_apres_l_inscription() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let cx = a.cx();
    a.m.traiter(&cx, Evenement::Fermer);
    assert!(a.m.conversations().is_none());
    // Le coffre est lâché : plus rien n'en est lu.
    assert!(a.m.prive().is_none());
    let n = srv.journal.len();
    assert_eq!(a.relire(&mut srv), Err(Erreur::Ferme));
    assert_eq!(srv.journal.len(), n);
}

#[test]
fn deux_inscriptions_a_la_fois_la_seconde_refusee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::neuve("alice");
    let (premiere, actions) = a.lancer(Niveau::Trouvable);
    let (seconde, refus) = a.lancer(Niveau::Introuvable);
    a.derouler(&mut srv, refus);
    assert_eq!(a.resultats.remove(&seconde), Some(Err(Erreur::EnCours)));
    a.derouler(&mut srv, actions);
    assert_eq!(a.resultats.remove(&premiere), Some(Ok(())));
    assert_eq!(srv.fiches["alice"].niveau, "trouvable");
}

/// Chaque écriture du coffre ratée arrête l'inscription avant la requête suivante ; la refaire
/// reprend sans rien refaire de ce qui est gardé.
#[test]
fn coffre_en_panne_a_chaque_etape() {
    // (écritures réussies avant la panne, journal de l'essai raté).
    let cas: [(u32, &[&str]); 4] = [
        (0, &["lecture", "coffre"]),
        (1, &["lecture", "coffre", "coffre"]),
        (
            2,
            &[
                "lecture",
                "coffre",
                "coffre",
                ENTREE,
                "GET directory/key",
                "coffre",
            ],
        ),
        (
            3,
            &[
                "lecture",
                "coffre",
                "coffre",
                ENTREE,
                "GET directory/key",
                "coffre",
                "coffre",
            ],
        ),
    ];
    for (avant, journal) in cas {
        let mut srv = Serveur::nouveau();
        let mut a = App::neuve("alice");
        let (demande, actions) = a.lancer(Niveau::Trouvable);
        let mut file = actions;
        let mut ecrites = 0;
        while a.resultats.is_empty() {
            let x = file.remove(0);
            if matches!(x, Action::Coffre(coffres::Action::Sceller { .. })) {
                a.coffre_rate = u32::from(ecrites == avant);
                ecrites += 1;
            }
            assert!(file.is_empty());
            let cx = a.cx();
            file = match a.executer(&mut srv, x) {
                Some(e) => a.m.traiter(&cx, e),
                None => Vec::new(),
            };
        }
        assert_eq!(a.resultats.remove(&demande), Some(Err(COFFRE)), "{avant}");
        assert_eq!(srv.journal, journal, "{avant}");
        assert!(a.etat.is_none() && srv.publies() == 0);
        let graine = a.coffre().premiere.identite.clone();
        let trousseau = a.coffre().premiere.demandes.clone();
        assert_eq!(a.trouvable(&mut srv), Ok(()), "{avant}");
        if avant > 0 {
            assert_eq!(a.coffre().premiere.identite, graine);
        }
        if avant > 1 {
            assert_eq!(
                a.coffre().premiere.demandes.as_ref().map(|d| &d[..42]),
                trousseau.as_ref().map(|d| &d[..42])
            );
        }
        assert_eq!(srv.fiches["alice"].kps.len(), 20);
    }
}

/// Enregistrement de l'appareil qui ne s'écrit pas : aucun KeyPackage n'est publié.
#[test]
fn etat_en_panne_aucun_keypackage_publie() {
    let mut srv = Serveur::nouveau();
    let mut a = App::neuve("alice");
    a.etat_rate = 1;
    assert_eq!(a.trouvable(&mut srv), Err(Erreur::Rangement));
    assert_eq!(srv.publies(), 0);
    assert!(a.etat.is_none() && a.m.conversations().is_none());
    // Refaite : la même identité d'appareil (celle du coffre), gardée puis publiée.
    let au_coffre = a.coffre().premiere.appareil.clone();
    let n = srv.journal.len();
    assert_eq!(a.trouvable(&mut srv), Ok(()));
    assert_eq!(
        srv.journal[n..],
        [ENTREE, "etat", KPS, "etat", CLES_JETONS, JETONS]
    );
    assert_eq!(a.coffre().premiere.appareil, au_coffre);
    assert_eq!(srv.fiches["alice"].kps.len(), 20);
    // Publiés, mais l'oubli ne s'écrit pas : republiés tels quels à la page suivante.
    let mut c = App::neuve("carole");
    let (_, actions) = c.lancer(Niveau::Trouvable);
    // Deuxième écriture de l'état (l'oubli) ratée.
    c.derouler_avec_etat_rate(&mut srv, actions, 2);
    assert_eq!(c.resultats.values().next(), Some(&Err(Erreur::Rangement)));
    let gardes = c.kps_gardes();
    assert_eq!(gardes.len(), 20);
    let mut c = c.recharger();
    assert_eq!(c.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.fiches["carole"].kps, gardes);
    assert!(c.kps_gardes().is_empty());
}

/// Les `blocages` des conversations passent par l'enregistrement de l'appareil, écrit ici.
#[test]
fn blocages_dans_l_enregistrement_de_l_appareil() {
    let mut srv = Serveur::nouveau();
    let a = App::compte(&mut srv, "alice");
    let mut v = a.etat();
    v["blocages"] = json!([{ "boite": hex(&[5; 16]), "lecture": b64u(&[6; 32]) }]);
    let etat = Some(v.to_string().into_bytes());
    // L'écriture rate : le blocage reste gardé.
    let mut b = App::page("alice", a.coffre.clone(), etat.clone());
    b.etat_rate = 1;
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_eq!(b.fermetures, 1);
    assert_eq!(b.etat().get("blocages"), v.get("blocages"));
    // Elle réussit : retiré, le reste de l'enregistrement inchangé.
    let mut c = App::page("alice", a.coffre, etat);
    assert_eq!(c.trouvable(&mut srv), Ok(()));
    assert_eq!(c.fermetures, 1);
    v.as_object_mut().unwrap().remove("blocages");
    assert_eq!(c.etat(), v);
}

// ------------------------------------------------------------ jetons, recherche, QR

/// Page du compte « alice » (déjà inscrit) sans réserve de jetons : celle d'une page jamais
/// inscrite, ou dont le remplissage d'avance a raté. Journal et comptes du serveur remis à zéro.
fn sans_reserve(srv: &mut Serveur) -> App {
    App::compte(srv, "alice");
    srv.journal.clear();
    srv.corps.clear();
    srv.emis = [0; 2];
    App::neuve("alice")
}

fn ik_de(r: Result<Option<Resultat>, Erreur>) -> Option<Vec<u8>> {
    r.unwrap().map(|x| x.fiche.ik.to_vec())
}

#[test]
fn trouvable_trouve_introuvable_comme_un_nom_qui_n_existe_pas() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    App::compte(&mut srv, "bob");
    let mut c = App::neuve("chloe");
    assert_eq!(c.inscrire(&mut srv, Niveau::Introuvable), Ok(()));
    let r = a.chercher(&mut srv, "Bob").unwrap().unwrap();
    assert_eq!(r.pseudo.as_deref(), Some("Bob"));
    assert!(r.fiche.kp.is_none() && r.secret_qr.is_none());
    let f = &srv.fiches["bob"];
    assert_eq!(
        (r.fiche.ik.to_vec(), r.fiche.boite),
        (f.ik.clone(), f.boite)
    );
    assert_eq!((r.fiche.cle_demandes, r.fiche.jour), (f.cle.clone(), JOUR));
    assert!(a.chercher(&mut srv, "chloe").unwrap().is_none());
    assert!(a.chercher(&mut srv, "personne").unwrap().is_none());
}

#[test]
fn recherche_sans_session_jetons_emis_avec_la_session_seulement() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    a.chercher(&mut srv, "alice").unwrap();
    let attendu = [
        "directory/entry",
        "directory/keypackages",
        "directory/tokens",
    ];
    assert_eq!(
        srv.sessions.iter().map(String::as_str).collect::<Vec<_>>(),
        attendu
    );
    // Sans inscription dans cette page : la recherche marche tout de même.
    let mut b = App::neuve("bob");
    assert!(b.chercher(&mut srv, "alice").unwrap().is_some());
}

#[test]
fn cle_de_jetons_mal_signee_refusee_aucun_jeton_demande() {
    let mut srv = Serveur::nouveau();
    let mut a = sans_reserve(&mut srv);
    srv.sig_fausse = true;
    let e = shhdrop_salon::Error::CleJetonsInvalide;
    assert_eq!(a.chercher(&mut srv, "alice").err(), Some(Erreur::Moteur(e)));
    assert_eq!(srv.compter(JETONS), 0);
    srv.sig_fausse = false;
    assert!(a.chercher(&mut srv, "alice").unwrap().is_some());
}

#[test]
fn reserve_vide_recherches_simultanees_un_seul_remplissage() {
    let mut srv = Serveur::nouveau();
    let mut a = sans_reserve(&mut srv);
    let mut actions = Vec::new();
    let mut demandes = Vec::new();
    for _ in 0..3 {
        let (d, l) = a.lancer_recherche("alice");
        demandes.push(d);
        actions.extend(l);
    }
    a.derouler(&mut srv, actions);
    for d in demandes {
        assert!(a.trouves.remove(&d).unwrap().unwrap().is_some());
    }
    assert_eq!(srv.compter(JETONS), 1);
    assert_eq!(srv.compter(FENETRE), 1);
    // Une réserve pleine émise (2 de recherche, 6 de demande) ; un seul dépensé.
    assert_eq!((srv.emis, srv.depenses.len()), ([2, 6], 1));
}

#[test]
fn une_recherche_complete_un_jeton() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    App::compte(&mut srv, "albertus");
    let avant = srv.depenses.len();
    for i in 3..=8 {
        let r = a.suggerer(&mut srv, &"albertus"[..i]);
        assert_eq!(r, Ok(Some(vec!["albertus".to_owned()])));
    }
    let r = a.chercher(&mut srv, "albertus");
    assert_eq!(ik_de(r), Some(srv.fiches["albertus"].ik.clone()));
    assert_eq!(srv.depenses.len() - avant, 1);
    assert_eq!(srv.compter(FENETRE), 1);
    // La fiche ne porte pas de KeyPackage : aucun n'est pris.
    assert_eq!(srv.fiches["albertus"].kps.len(), 20);
}

#[test]
fn fenetre_expiree_rouverte_sans_erreur() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    App::compte(&mut srv, "albert");
    let albert = Ok(Some(vec!["albert".to_owned()]));
    assert_eq!(a.suggerer(&mut srv, "alb"), albert);
    let avant = srv.depenses.len();
    srv.maintenant += 120_000;
    assert_eq!(a.suggerer(&mut srv, "albe"), albert);
    assert!(a.chercher(&mut srv, "albert").unwrap().is_some());
    assert_eq!(srv.depenses.len() - avant, 1);
    // Épuisée (10 recherches) : de même.
    for _ in 0..10 {
        assert!(a.chercher(&mut srv, "albert").unwrap().is_some());
    }
    assert_eq!(srv.depenses.len() - avant, 2);
}

/// Fenêtre refusée encore après avoir été rouverte : l'erreur est rendue, pas de boucle.
#[test]
fn fenetre_rouverte_une_seule_fois() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    assert!(a.chercher(&mut srv, "alice").unwrap().is_some());
    // Le serveur ne garde plus aucune fenêtre ouverte.
    srv.maintenant += 120_000;
    let n = srv.journal.len();
    let fige = srv.maintenant;
    let (demande, actions) = a.lancer_recherche("alice");
    let mut file = actions;
    while a.trouves.is_empty() {
        let x = file.remove(0);
        // Chaque fenêtre neuve est échue aussitôt.
        if matches!(&x, Action::Requete { quoi, .. } if quoi.route == "directory/search") {
            srv.maintenant += 120_000;
        }
        file.extend(
            a.executer(&mut srv, x)
                .map(|e| a.envoyer(e))
                .unwrap_or_default(),
        );
    }
    assert!(srv.maintenant > fige);
    assert_eq!(
        a.trouves.remove(&demande).unwrap().err(),
        Some(refus(403, "fenetre"))
    );
    assert_eq!(srv.journal[n..], [RECHERCHE, FENETRE, RECHERCHE]);
    // La suivante en ouvre une autre.
    assert!(a.chercher(&mut srv, "alice").unwrap().is_some());
}

#[test]
fn suggestions_300_ms_apres_la_frappe_une_requete_par_rafale_rien_sous_3_caracteres() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    App::compte(&mut srv, "albert");
    App::neuve("alban")
        .inscrire(&mut srv, Niveau::Introuvable)
        .unwrap();
    assert_eq!(a.suggerer(&mut srv, "al"), Ok(Some(Vec::new())));
    assert_eq!(a.reveil, None);
    let alb = a.frapper(&mut srv, "alb");
    a.attendre(&mut srv, 100);
    let albe = a.frapper(&mut srv, "albe");
    // Remplacée par la frappe suivante.
    assert_eq!(a.suggestions.remove(&alb), Some(Ok(None)));
    a.attendre(&mut srv, 299);
    // Un réveil trop tôt (celui de la frappe remplacée) ne fait rien partir.
    assert!(a.envoyer(Evenement::Heure).is_empty());
    assert!(a.suggestions.is_empty());
    assert_eq!(srv.compter(SUGGESTION), 0);
    a.attendre(&mut srv, 1);
    assert_eq!(
        a.suggestions.remove(&albe),
        Some(Ok(Some(vec!["albert".to_owned()])))
    );
    assert_eq!(srv.compter(SUGGESTION), 1);
    // Majuscules et accents retirés avant l'envoi, jamais les lettres qui se ressemblent (D42-183).
    assert_eq!(
        a.suggerer(&mut srv, "ALB"),
        Ok(Some(vec!["albert".to_owned()]))
    );
    assert_eq!(srv.dernier_corps()["debut"], "alb");
    assert_eq!(a.suggerer(&mut srv, "Mí1_0"), Ok(Some(Vec::new())));
    assert_eq!(srv.dernier_corps()["debut"], "mi1_0");
    // Hors de l'alphabet du serveur, ou plus de 24 caractères : rien ne part.
    let n = srv.journal.len();
    assert_eq!(a.suggerer(&mut srv, "al中"), Ok(Some(Vec::new())));
    assert_eq!(a.suggerer(&mut srv, &"a".repeat(25)), Ok(Some(Vec::new())));
    assert_eq!(a.suggerer(&mut srv, "al-b"), Ok(Some(Vec::new())));
    // Un nom que personne ne peut porter n'est pas cherché (D42-188).
    for nom in ["al", "al-bert"] {
        assert!(matches!(a.chercher(&mut srv, nom), Ok(None)), "{nom}");
    }
    assert_eq!(srv.journal.len(), n);
    // Une frappe trop courte remplace aussi celle qui attendait.
    let alb = a.frapper(&mut srv, "alb");
    assert_eq!(a.suggerer(&mut srv, "al"), Ok(Some(Vec::new())));
    assert_eq!(a.suggestions.remove(&alb), Some(Ok(None)));
    assert_eq!(srv.journal.len(), n);
}

#[test]
fn emetteur_des_jetons_autre_que_l_hote_du_site_refuse_aucun_jeton_demande() {
    let mut srv = Serveur::nouveau();
    let mut a = sans_reserve(&mut srv);
    srv.emetteur = "ailleurs.test";
    assert_eq!(a.chercher(&mut srv, "bob").err(), Some(INVALIDE));
    assert_eq!(srv.compter(JETONS), 0);
}

#[test]
fn jeton_refuse_la_reserve_est_jetee_de_nouveaux_jetons_sont_demandes() {
    let mut srv = Serveur::nouveau();
    let mut a = sans_reserve(&mut srv);
    // Le serveur refuse le premier jeton présenté (il le tient pour déjà dépensé).
    let (demande, actions) = a.lancer_recherche("bob");
    let mut file = actions;
    while a.trouves.is_empty() {
        let x = file.remove(0);
        if let Action::Requete { quoi, .. } = &x
            && quoi.route == "directory/window"
            && let Corps::Json(o) = &quoi.corps
        {
            let j: Value = serde_json::from_slice(o).unwrap();
            srv.depenses
                .insert(unb64u(j["jeton"].as_str().unwrap()).unwrap());
        }
        file.extend(
            a.executer(&mut srv, x)
                .map(|e| a.envoyer(e))
                .unwrap_or_default(),
        );
    }
    assert_eq!(
        a.trouves.remove(&demande).unwrap().err(),
        Some(refus(403, "jeton"))
    );
    assert_eq!(srv.compter(JETONS), 1);
    assert!(a.chercher(&mut srv, "bob").unwrap().is_none());
    assert_eq!(srv.compter(JETONS), 2);
    // Sans refus, la réserve sert jusqu'au bout : 2 fenêtres par lot.
    srv.maintenant += 120_000;
    assert!(a.chercher(&mut srv, "bob").unwrap().is_none());
    assert_eq!(srv.compter(JETONS), 2);
    srv.maintenant += 120_000;
    assert!(a.chercher(&mut srv, "bob").unwrap().is_none());
    assert_eq!(srv.compter(JETONS), 3);
}

/// Propriétés des jetons : chacun se vérifie avec la clé publique du jour (le faux serveur le
/// fait à chaque dépense), aucun n'est présenté deux fois, et aucune demande de jeton ne porte ce
/// qui sera présenté (nonce, authentificateur).
#[test]
fn jetons_verifies_par_la_cle_publique_jamais_rejoues_ni_reliables() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    for _ in 0..7 {
        srv.maintenant += 120_000;
        assert!(a.chercher(&mut srv, "bob").unwrap().is_some());
        assert!(a.scanner(&mut srv, &mut b).unwrap().is_some());
    }
    assert_eq!(srv.depenses.len(), 14);
    assert_eq!(srv.emis, [10, 18]);
    let requetes = srv.journal.iter().filter(|x| x.contains(' '));
    let emissions = requetes.zip(&srv.corps).filter(|x| x.0 == JETONS);
    let emissions: Vec<_> = emissions.map(|x| x.1).collect();
    assert_eq!(emissions.len(), 5);
    for j in &srv.depenses {
        assert_eq!(j.len(), jetons::JETON_LEN);
        assert_eq!(jetons::verifier(&srv.spki, HOTE, j), Ok(()));
        for corps in &emissions {
            let demandes: Value = serde_json::from_slice(corps).unwrap();
            for d in ["recherche", "demande"]
                .iter()
                .flat_map(|s| demandes[s].as_array().unwrap())
            {
                let d = unb64u(d.as_str().unwrap()).unwrap();
                assert_eq!(d.len(), jetons::REQUETE_LEN);
                assert!(!contient(&d, &j[2..34]) && !contient(&d, &j[98..130]));
            }
        }
    }
}

/// Signatures aveugles fausses : aucun jeton n'entre dans la réserve.
#[test]
fn signatures_aveugles_fausses_refusees() {
    let mut srv = Serveur::nouveau();
    let mut a = sans_reserve(&mut srv);
    srv.jetons_faux = true;
    assert_eq!(a.chercher(&mut srv, "alice").err(), Some(Erreur::Jeton));
    assert_eq!((srv.compter(FENETRE), srv.depenses.len()), (0, 0));
    srv.jetons_faux = false;
    assert!(a.chercher(&mut srv, "alice").unwrap().is_some());
    assert_eq!(srv.compter(JETONS), 2);
}

/// Réseau coupé à chaque requête d'une recherche : erreur rendue, la suivante reprend.
#[test]
fn reseau_coupe_a_chaque_etape_d_une_recherche() {
    for (route, lots) in [(CLES_JETONS, 1), (JETONS, 2), (FENETRE, 1), (RECHERCHE, 1)] {
        let mut srv = Serveur::nouveau();
        let mut a = sans_reserve(&mut srv);
        srv.coupee = Some(route);
        assert_eq!(
            a.chercher(&mut srv, "alice").err(),
            Some(Erreur::Reseau),
            "{route}"
        );
        assert_eq!(srv.compter(route), 1, "{route}");
        srv.coupee = None;
        assert!(a.chercher(&mut srv, "alice").unwrap().is_some(), "{route}");
        assert_eq!(srv.compter(JETONS), lots, "{route}");
    }
    // Clé de l'annuaire jamais lue dans cette page : demandée d'abord, redemandée après l'échec.
    let mut srv = Serveur::nouveau();
    let mut a = App::neuve("alice");
    srv.coupee = Some(CLE);
    assert_eq!(a.chercher(&mut srv, "alice").err(), Some(Erreur::Reseau));
    srv.coupee = None;
    assert!(a.chercher(&mut srv, "alice").unwrap().is_none());
    assert_eq!(
        srv.journal,
        [CLE, CLE, CLES_JETONS, JETONS, FENETRE, RECHERCHE]
    );
}

#[test]
fn qr_du_compte_et_fiche_du_qr_scanne() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::neuve("bob");
    assert_eq!(b.afficher(&mut srv), Err(Erreur::IdentiteAbsente));
    assert_eq!(b.inscrire(&mut srv, Niveau::Introuvable), Ok(()));
    assert!(a.chercher(&mut srv, "bob").unwrap().is_none());
    let qr = b.afficher(&mut srv).unwrap();
    let q = lire_invitation_qr(&qr).unwrap();
    let c = &b.coffre();
    assert_eq!(q.ik, b.ik());
    assert_eq!(q.boite, boite_demandes(c.premiere.boite.as_ref().unwrap()));
    assert_eq!(Some(&q.secret), c.premiere.qr.as_deref());
    let publies = srv.fiches["bob"].kps.clone();
    let r = a.chercher_qr(&mut srv, &qr).unwrap().unwrap();
    assert_eq!((r.fiche.ik, r.fiche.boite), (q.ik, q.boite));
    assert_eq!(r.secret_qr.as_deref(), Some(&q.secret));
    assert_eq!(r.pseudo, None);
    // Un KeyPackage ordinaire pris au scan, contre un jeton de demande de la réserve.
    assert_eq!(r.fiche.kp.as_ref(), Some(&publies[1]));
    assert_eq!(srv.fiches["bob"].kps.len(), 19);
    assert_eq!((srv.emis, srv.depenses.len()), ([4, 12], 2));
    assert_eq!(srv.compter(FENETRE), 1);
    // Le secret du QR ne part jamais.
    for corps in &srv.corps {
        assert!(!contient(corps, b64u(&q.secret).as_bytes()));
    }
    // Compte disparu : personne.
    srv.fiches.remove("bob");
    assert!(a.chercher_qr(&mut srv, &qr).unwrap().is_none());
    // Texte qui n'est pas une invitation : rien ne part.
    let n = srv.journal.len();
    let e = shhdrop_salon::Error::InvitationInvalide;
    assert_eq!(
        a.chercher_qr(&mut srv, "shg1:AAAA").err(),
        Some(Erreur::Moteur(e))
    );
    assert_eq!(srv.journal.len(), n);
}

#[test]
fn ik_rendue_par_le_serveur_autre_que_celle_du_qr_refusee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    App::compte(&mut srv, "eve");
    // Même boîte, autre `ik`.
    let qr = b.afficher(&mut srv).unwrap();
    let q = lire_invitation_qr(&qr).unwrap();
    srv.fiches.get_mut("eve").unwrap().boite = q.boite;
    srv.substitut = Some("eve");
    assert_eq!(
        a.chercher_qr(&mut srv, &qr).err(),
        Some(Erreur::IkDifferente)
    );
    // Même `ik`, autre boîte : refusée aussi.
    let eve = srv.fiches.get_mut("eve").unwrap();
    (eve.ik, eve.boite) = (q.ik.to_vec(), [9; 16]);
    assert_eq!(
        a.chercher_qr(&mut srv, &qr).err(),
        Some(Erreur::IkDifferente)
    );
}

/// Jeton de demande refusé pour un QR : la réserve de demande est jetée, pas celle de recherche.
#[test]
fn jeton_de_demande_refuse_reserve_jetee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let qr = b.afficher(&mut srv).unwrap();
    assert!(a.chercher(&mut srv, "bob").unwrap().is_some());
    assert!(a.chercher_qr(&mut srv, &qr).unwrap().is_some());
    // Le serveur change de clé de jetons : tout jeton déjà émis est refusé.
    let spki = std::mem::replace(&mut srv.spki, vec![0]);
    assert_eq!(
        a.chercher_qr(&mut srv, &qr).err(),
        Some(refus(403, "jeton"))
    );
    srv.spki = spki;
    assert_eq!(srv.emis, [4, 12]);
    assert!(a.chercher_qr(&mut srv, &qr).unwrap().is_some());
    // Repli : les deux sortes regarnies d'un coup (1 de recherche, 6 de demande).
    assert_eq!(srv.emis, [5, 18]);
    srv.maintenant += 120_000;
    assert!(a.chercher(&mut srv, "bob").unwrap().is_some());
    assert_eq!(srv.emis, [5, 18]);
}

/// Fermée pendant des recherches : celle en cours, celles en file et la frappe en attente sont
/// refusées ; la réponse qui arrive ensuite ne fait rien partir.
#[test]
fn fermer_pendant_des_recherches() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let (d1, actions) = a.lancer_recherche("alice");
    let (d2, rien) = a.lancer_recherche("bob");
    assert!(rien.is_empty());
    let d3 = a.frapper(&mut srv, "ali");
    let fin = a.envoyer(Evenement::Fermer);
    a.derouler(&mut srv, fin);
    for d in [d1, d2] {
        assert_eq!(a.trouves.remove(&d).unwrap().err(), Some(Erreur::Ferme));
    }
    assert_eq!(a.suggestions.remove(&d3), Some(Err(Erreur::Ferme)));
    let n = srv.journal.len();
    // La réserve était en cours d'écriture : son jeton n'est pas présenté.
    a.derouler(&mut srv, actions);
    a.attendre(&mut srv, 300);
    assert_eq!(srv.journal.len(), n);
    // Ensuite : tout est refusé, rien ne part.
    assert_eq!(a.chercher(&mut srv, "alice").err(), Some(Erreur::Ferme));
    let reveil = a.reveil;
    let d = a.frapper(&mut srv, "ali");
    assert_eq!(a.suggestions.remove(&d), Some(Err(Erreur::Ferme)));
    assert_eq!(a.reveil, reveil);
    // Le réveil de la réserve, demandé avant la fermeture, ne fait plus rien partir.
    a.attendre(&mut srv, 400_000);
    assert_eq!(srv.journal.len(), n);
    assert_eq!(
        a.chercher_qr(&mut srv, "shg1:AAAA").err(),
        Some(Erreur::Ferme)
    );
    assert_eq!(srv.journal.len(), n);
}

/// Une conversation ne se fait que par une demande envoyée ou acceptée : `Creer`, `Rejoindre` et
/// `BloquerDemande` venus de l'app ne sont pas suivis (ni boîte, ni jeton dépensé, ni réponse).
#[test]
fn creation_venue_de_l_app_refusee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b = App::compte(&mut srv, "bob");
    let nous = unb64u(a.etat()["identite"].as_str().unwrap()).unwrap();
    let nous = IdentiteCompte::importer(&nous).unwrap();
    let kp = &srv.fiches["bob"].kps[1];
    let creer = || {
        shhdrop_salon::creer_conversation(&nous, kp, &b.ik())
            .unwrap()
            .0
    };
    let (n, reserve) = (srv.journal.len(), gardes(&a));
    let faux = [
        conversations::Evenement::Creer {
            demande: 7,
            conversation: Box::new(creer()),
            qr: false,
            pseudo: "bob".into(),
            jetable: false,
            hors: false,
            annuaire: None,
        },
        conversations::Evenement::Rejoindre {
            demande: 8,
            conversation: Box::new(creer()),
            entree: None,
        },
        conversations::Evenement::BloquerDemande {
            demande: 9,
            conversation: Box::new(creer()),
        },
    ];
    for e in faux {
        assert!(a.envoyer(Evenement::Conversations(e)).is_empty());
    }
    assert_eq!((srv.journal.len(), gardes(&a)), (n, reserve));
    assert!(a.creations.is_empty() && a.conversations().is_empty());
    assert!(!a.m.conversations().unwrap().avec(&b.ik()));
}

/// Plus de jeton pour créer la boîte (un seul restait, pris par le KeyPackage ; émission
/// injoignable) : la demande échoue, rien n'est créé ni déposé, `S_conv` retiré du coffre.
#[test]
fn creation_sans_jeton_refusee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b = App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    let mut v: Value = serde_json::from_slice(a.jetons.as_ref().unwrap()).unwrap();
    v["demande"].as_array_mut().unwrap().truncate(1);
    a.jetons = Some(v.to_string().into_bytes());
    srv.coupee = Some(JETONS);
    a = a.rouvrir();
    assert_eq!(a.trouvable(&mut srv), Ok(()));
    let e = Erreur::Conversations(conversations::Erreur::Refuse);
    assert_eq!(a.demander(&mut srv, &f, ""), Err(e));
    assert_eq!(srv.fiches["bob"].kps.len(), 19);
    assert_eq!((a.creations.len(), depots(&srv, &b)), (0, 0));
    assert!(a.conversations().is_empty());
}

/// La réserve est remplie à l'ouverture, bien avant d'être dépensée ; après une dépense elle est
/// regarnie plus tard (1 min et un tirage), jamais dans la foulée.
#[test]
fn reserve_remplie_d_avance_regarnie_apres_un_delai() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let qr = b.afficher(&mut srv).unwrap();
    assert_eq!((srv.emis, srv.compter(JETONS)), ([4, 12], 2));
    // Recherche et QR : jetons de la réserve, aucune émission.
    a.alea = 1000;
    assert!(a.chercher(&mut srv, "bob").unwrap().is_some());
    assert_eq!(a.reveil, Some(64_000));
    a.reveil = None;
    assert!(a.chercher_qr(&mut srv, &qr).unwrap().is_some());
    // Un seul remplissage prévu pour les deux dépenses.
    assert_eq!(a.reveil, None);
    a.reveil = Some(64_000);
    assert_eq!((srv.emis, srv.compter(JETONS)), ([4, 12], 2));
    a.attendre(&mut srv, 63_999);
    assert!(a.envoyer(Evenement::Heure).is_empty());
    assert_eq!(srv.compter(JETONS), 2);
    // À l'échéance : ce qui a été dépensé, pas plus (1 de recherche, 1 de demande).
    a.attendre(&mut srv, 1);
    assert_eq!((srv.emis, srv.compter(JETONS)), ([5, 13], 3));
    // Pleine : un réveil de plus ne demande rien.
    assert!(a.envoyer(Evenement::Heure).is_empty());
    // Une autre inscription de la même page non plus.
    let n = srv.journal.len();
    assert_eq!(a.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.journal[n..], [ENTREE]);
}

/// Remplissage d'avance raté : rien n'est signalé, la dépense suivante se replie sur une émission
/// au dernier moment, qui regarnit les deux sortes.
#[test]
fn remplissage_d_avance_rate_repli_a_la_depense() {
    let mut srv = Serveur::nouveau();
    srv.coupee = Some(JETONS);
    let mut a = App::compte(&mut srv, "alice");
    srv.coupee = None;
    assert_eq!(srv.emis, [0, 0]);
    assert!(a.chercher(&mut srv, "alice").unwrap().is_some());
    assert_eq!((srv.emis, srv.compter(JETONS)), ([2, 6], 2));
}

// ------------------------------------------------------------ envoi d'une demande

fn depots(srv: &Serveur, a: &App) -> usize {
    srv.depots.get(&a.boite()).map_or(0, Vec::len)
}

#[test]
fn demande_envoyee_scellee_pour_le_destinataire_jetons_de_la_reserve() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b = App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    let (n, emis) = (srv.journal.len(), srv.emis);
    let depenses = srv.depenses.len();
    assert_eq!(a.demander(&mut srv, &f, "Salut"), Ok(()));
    // KeyPackage, `S_conv` au coffre, boîte (hors du journal), dépôt : 3 jetons de la réserve.
    assert_eq!(srv.journal[n..], ["lecture", KP, "coffre", DEPOT]);
    // Deux dépensés à l'annuaire, le troisième dans la trame de création de la boîte.
    assert_eq!((srv.emis, srv.depenses.len() - depenses), (emis, 2));
    assert_eq!((a.creations.len(), depots(&srv, &b)), (1, 1));
    let jeton = &a.creations[0][116..];
    assert_eq!(jetons::verifier(&srv.spki, HOTE, jeton), Ok(()));
    assert!(!srv.depenses.contains(jeton));
    assert_eq!(srv.fiches["bob"].kps.len(), 19);
    let (d, pseudo) = b.ouvrir_depot(&srv, 0);
    assert_eq!(
        (d.ik, d.message.as_str(), d.preuve_qr),
        (a.ik(), "Salut", None)
    );
    assert_eq!(pseudo.as_deref(), Some("alice"));
    assert_eq!(Some(&d.entree_signee), a.coffre().premiere.entree.as_ref());
    let m = a.m.conversations().unwrap();
    assert_eq!(
        m.sortante(&b.ik()),
        Some(conversations::Sortante::EnAttente)
    );
    // Ni la graine ni le message ne partent en clair.
    for corps in &srv.corps[srv.corps.len() - 2..] {
        assert!(!contient(corps, b"Salut"));
    }
    // Une seconde vers le même compte : refusée, rien ne part.
    let n = srv.journal.len();
    assert_eq!(a.demander(&mut srv, &f, "encore"), Err(Erreur::DejaDemande));
    assert_eq!(srv.journal.len(), n);
}

#[test]
fn double_clic_deux_envois_simultanes_vers_le_meme_compte_un_seul_depot_la_seconde_refusee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b = App::compte(&mut srv, "bob");
    App::compte(&mut srv, "chloe");
    let f = a.fiche(&mut srv, "bob");
    let g = a.fiche(&mut srv, "chloe");
    let (d1, actions) = a.lancer_demande(&f, "x");
    let (d2, refus) = a.lancer_demande(&f, "y");
    // Vers un autre compte pendant ce temps : une à la fois.
    let (d3, autre) = a.lancer_demande(&g, "z");
    a.derouler(&mut srv, refus);
    a.derouler(&mut srv, autre);
    assert_eq!(a.demandees.remove(&d2), Some(Err(Erreur::DejaDemande)));
    assert_eq!(a.demandees.remove(&d3), Some(Err(Erreur::EnCours)));
    // Ni une inscription.
    assert_eq!(a.trouvable(&mut srv), Err(Erreur::EnCours));
    a.derouler(&mut srv, actions);
    assert_eq!(a.demandees.remove(&d1), Some(Ok(())));
    // Ni une demande pendant une inscription.
    let (i, inscription) = a.lancer(Niveau::Trouvable);
    assert_eq!(a.demander(&mut srv, &g, "z"), Err(Erreur::EnCours));
    a.derouler(&mut srv, inscription);
    assert_eq!(a.resultats.remove(&i), Some(Ok(())));
    assert_eq!(depots(&srv, &b), 1);
    assert_eq!(b.ouvrir_depot(&srv, 0).0.message, "x");
    // Ensuite, l'autre passe.
    assert_eq!(a.demander(&mut srv, &g, "z"), Ok(()));
}

/// Un serveur qui laisserait passer la copie : qui cherche « mallory » ne demande rien à Bob.
#[test]
fn entree_recopiee_sous_un_autre_pseudo_rien_ne_part() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let _b = App::compte(&mut srv, "bob");
    let mut copie = srv.fiches["bob"].clone();
    copie.boite = [7; 16];
    srv.fiches.insert("mallory".to_owned(), copie);
    let f = a.fiche(&mut srv, "mallory");
    let (n, depenses) = (srv.journal.len(), srv.depenses.len());
    assert_eq!(
        a.demander(&mut srv, &f, ""),
        Err(Erreur::Moteur(shhdrop_salon::Error::CleDemandesInvalide))
    );
    assert_eq!((srv.journal.len(), srv.depenses.len()), (n, depenses));
    // Bob reste joignable sous son nom.
    let f = a.fiche(&mut srv, "bob");
    assert_eq!(a.demander(&mut srv, &f, ""), Ok(()));
}

#[test]
fn cle_trop_vieille_d_un_autre_jour_que_le_certificat_ou_datee_de_l_avenir_rien_n_est_scelle_ni_depose()
 {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b = App::compte(&mut srv, "bob");
    let mut f = a.fiche(&mut srv, "bob");
    assert_eq!(f.fiche.jour_cle, JOUR);
    let (n, depenses) = (srv.journal.len(), srv.depenses.len());
    use shhdrop_salon::Error::{CleDemandesInvalide, CleDemandesPerimee};
    f.fiche.jour_cle -= 1;
    assert_eq!(
        a.demander(&mut srv, &f, ""),
        Err(Erreur::Moteur(CleDemandesInvalide))
    );
    f.fiche.jour_cle += 1;
    a.t += 32 * JOUR_MS;
    assert_eq!(
        a.demander(&mut srv, &f, ""),
        Err(Erreur::Moteur(CleDemandesPerimee))
    );
    a.t -= 34 * JOUR_MS;
    assert_eq!(
        a.demander(&mut srv, &f, ""),
        Err(Erreur::Moteur(CleDemandesPerimee))
    );
    // Ni KeyPackage pris, ni jeton dépensé, ni dépôt.
    assert_eq!((srv.journal.len(), srv.depenses.len()), (n, depenses));
    assert_eq!((depots(&srv, &b), srv.fiches["bob"].kps.len()), (0, 20));
    a.t += 2 * JOUR_MS;
    assert_eq!(a.demander(&mut srv, &f, ""), Ok(()));
}

#[test]
fn keypackage_d_un_autre_compte_apres_une_recherche_par_pseudo_refuse_rien_depose() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b = App::compte(&mut srv, "bob");
    let c = App::compte(&mut srv, "chloe");
    let f = a.fiche(&mut srv, "bob");
    srv.substitut = Some("chloe");
    assert_eq!(a.demander(&mut srv, &f, "Salut"), Err(Erreur::IkDifferente));
    assert_eq!((depots(&srv, &b), depots(&srv, &c)), (0, 0));
    assert!(a.creations.is_empty());
    // Compte disparu depuis la recherche.
    srv.substitut = None;
    let fiche = srv.fiches.remove("bob").unwrap();
    assert_eq!(a.demander(&mut srv, &f, "Salut"), Err(Erreur::Absent));
    // Rien n'est resté en cours : l'envoi suivant passe.
    srv.fiches.insert("bob".into(), fiche);
    assert_eq!(a.demander(&mut srv, &f, "Salut"), Ok(()));
    assert_eq!(depots(&srv, &b), 1);
}

#[test]
fn entree_du_coffre_d_un_jour_passe_ou_illisible_reecrite_avant_l_envoi_la_demande_arrive_verifiee()
{
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b = App::compte(&mut srv, "bob");
    let e0 = a.coffre().premiere.entree.clone();
    srv.maintenant += JOUR_MS;
    let f = a.fiche(&mut srv, "bob");
    let n = srv.journal.len();
    assert_eq!(a.demander(&mut srv, &f, ""), Ok(()));
    // Entrée réécrite (coffre), jetons du jour (ceux de la veille sont jetés), puis KeyPackage,
    // `S_conv` au coffre, dépôt.
    let attendu = [
        "lecture",
        ENTREE,
        "coffre",
        CLES_JETONS,
        JETONS,
        KP,
        "coffre",
        DEPOT,
    ];
    assert_eq!(srv.journal[n..], attendu);
    assert_ne!(a.coffre().premiere.entree, e0);
    assert_eq!(b.ouvrir_depot(&srv, 0).1.as_deref(), Some("alice"));
    // Seule l'entrée a été réécrite : ni identité ni KeyPackages.
    assert_eq!(srv.publies(), 2);
    // Même jour : rien n'est réécrit.
    let mut c = App::compte(&mut srv, "chloe");
    let g = c.fiche(&mut srv, "bob");
    let n = srv.journal.len();
    assert_eq!(c.demander(&mut srv, &g, ""), Ok(()));
    assert_eq!(srv.journal[n..], ["lecture", KP, "coffre", DEPOT]);
    // Entrée du coffre abîmée : réécrite.
    let mut abimee = c.coffre().premiere.entree.unwrap();
    *abimee.last_mut().unwrap() ^= 1;
    ailleurs(&c.coffre, |p| p.premiere.entree = Some(abimee.clone()));
    let d = App::compte(&mut srv, "dan");
    let g = c.fiche(&mut srv, "dan");
    let n = srv.journal.len();
    assert_eq!(c.demander(&mut srv, &g, ""), Ok(()));
    // Deuxième demande dans la foulée : encore de la réserve.
    assert_eq!(
        srv.journal[n..],
        ["lecture", ENTREE, "coffre", KP, "coffre", DEPOT]
    );
    assert_ne!(c.coffre().premiere.entree.as_ref(), Some(&abimee));
    assert_eq!(d.ouvrir_depot(&srv, 0).1.as_deref(), Some("chloe"));
}

#[test]
fn niveau_au_coffre_un_ancien_onglet_trouvable_ne_defait_pas_introuvable_choisi_ailleurs() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    App::compte(&mut srv, "bob");
    let mut vieux = App::page("alice", a.coffre.clone(), a.etat.clone());
    assert_eq!(vieux.trouvable(&mut srv), Ok(()));
    assert_eq!(a.inscrire(&mut srv, Niveau::Introuvable), Ok(()));
    // Le lendemain, l'ancienne page envoie : coffre relu, entrée réécrite avec son niveau.
    srv.maintenant += JOUR_MS;
    let f = vieux.fiche(&mut srv, "bob");
    let n = srv.corps.len();
    assert_eq!(vieux.demander(&mut srv, &f, ""), Ok(()));
    let ecrit: Value = serde_json::from_slice(&srv.corps[n]).unwrap();
    assert_eq!(ecrit["niveau"], "introuvable");
    assert!(ecrit.get("code").is_none());
    assert_eq!(srv.fiches["alice"].niveau, "introuvable");
}

#[test]
fn sans_inscription_dans_cette_page_identite_absente() {
    let mut srv = Serveur::nouveau();
    let a = App::compte(&mut srv, "alice");
    App::compte(&mut srv, "bob");
    let mut c = App::page("alice", a.coffre.clone(), a.etat.clone());
    let f = c.fiche(&mut srv, "bob");
    let n = srv.journal.len();
    assert_eq!(c.demander(&mut srv, &f, ""), Err(Erreur::IdentiteAbsente));
    assert_eq!(srv.journal.len(), n);
    assert_eq!(
        App::neuve("x").afficher(&mut srv).err(),
        Some(Erreur::IdentiteAbsente)
    );
}

#[test]
fn demande_vers_son_propre_compte_refusee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let f = a.fiche(&mut srv, "alice");
    let n = srv.journal.len();
    assert_eq!(a.demander(&mut srv, &f, ""), Err(Erreur::MemeCompte));
    assert_eq!(srv.journal.len(), n);
}

/// QR scanné : KeyPackage du scan (aucun autre n'est pris), preuve du QR jointe, pas de pseudo.
#[test]
fn demande_par_qr_preuve_jointe_keypackage_du_scan() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::neuve("bob");
    assert_eq!(b.inscrire(&mut srv, Niveau::Introuvable), Ok(()));
    let f = a.scanner(&mut srv, &mut b).unwrap().unwrap();
    let n = srv.journal.len();
    assert_eq!(a.demander(&mut srv, &f, ""), Ok(()));
    assert_eq!(srv.journal[n..], ["lecture", "coffre", DEPOT]);
    assert_eq!(srv.fiches["bob"].kps.len(), 19);
    let (d, pseudo) = b.ouvrir_depot(&srv, 0);
    assert_eq!(pseudo.as_deref(), Some("alice"));
    let secret = b.coffre().premiere.qr.unwrap();
    assert!(verifier_preuve_qr(&secret, &a.ik(), &d.preuve_qr.unwrap()));
    assert!(!verifier_preuve_qr(&secret, &b.ik(), &d.preuve_qr.unwrap()));
}

/// Jeton refusé par le serveur des boîtes à la création : la réserve de demande est jetée.
#[test]
fn jeton_refuse_a_la_creation_de_la_boite_reserve_jetee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    a.boite_refusee = Some(5);
    let e = Erreur::Conversations(conversations::Erreur::Jeton);
    assert_eq!(a.demander(&mut srv, &f, ""), Err(e));
    assert_eq!(depots(&srv, &b), 0);
    // Quatre jetons de demande restaient : ils ne sont plus présentés, un lot neuf est émis.
    let emis = srv.emis;
    assert!(a.scanner(&mut srv, &mut b).unwrap().is_some());
    assert_eq!(srv.emis, [emis[0] + 1, emis[1] + 6]);
    // Autre refus (limite du serveur des boîtes épuisée) : la réserve reste.
    let mut c = App::compte(&mut srv, "chloe");
    let g = c.fiche(&mut srv, "bob");
    c.boite_refusee = Some(8);
    let e = Erreur::Conversations(conversations::Erreur::Refuse);
    assert_eq!(c.demander(&mut srv, &g, ""), Err(e));
    let emis = srv.emis;
    assert!(c.scanner(&mut srv, &mut b).unwrap().is_some());
    assert_eq!(srv.emis, emis);
}

/// Dépôt refusé pour de bon : la demande échoue ; limite passagère : refait après l'attente.
#[test]
fn depot_refuse_ou_limite() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b = App::compte(&mut srv, "bob");
    let c = App::compte(&mut srv, "chloe");
    let f = a.fiche(&mut srv, "bob");
    srv.depots_refuses = vec![(403, "refuse")];
    let e = Erreur::Conversations(conversations::Erreur::Refuse);
    assert_eq!(a.demander(&mut srv, &f, ""), Err(e));
    assert_eq!(depots(&srv, &b), 0);
    // `S_conv` de la demande ratée retiré du coffre.
    assert!(a.conversations().is_empty());
    let g = a.fiche(&mut srv, "chloe");
    let passagers = [
        (429, "limit"),
        (429, "rate"),
        (503, "busy"),
        (500, "internal"),
    ];
    srv.depots_refuses = passagers.to_vec();
    let (demande, actions) = a.lancer_demande(&g, "");
    a.derouler(&mut srv, actions);
    for _ in passagers {
        assert!(a.demandees.is_empty());
        assert_eq!(depots(&srv, &c), 0);
        let attente = a.conv_reveil.unwrap() - a.horloge;
        a.reveil = None;
        a.attendre(&mut srv, attente);
    }
    assert_eq!(a.demandees.remove(&demande), Some(Ok(())));
    assert_eq!(depots(&srv, &c), 1);
    // Coupure au dépôt : refait de même.
    let d = App::compte(&mut srv, "dan");
    let g = a.fiche(&mut srv, "dan");
    srv.coupee = Some(DEPOT);
    let (demande, actions) = a.lancer_demande(&g, "");
    a.derouler(&mut srv, actions);
    assert!(a.demandees.is_empty());
    srv.coupee = None;
    let attente = a.conv_reveil.unwrap() - a.horloge;
    a.reveil = None;
    a.attendre(&mut srv, attente);
    assert_eq!(a.demandees.remove(&demande), Some(Ok(())));
    assert_eq!(depots(&srv, &d), 1);
}

/// Entrée à réécrire, coffre en panne : la demande échoue, rien n'est pris ni déposé, et rien ne
/// reste en cours.
#[test]
fn demande_coffre_en_panne_a_la_reecriture_de_l_entree() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b = App::compte(&mut srv, "bob");
    srv.maintenant += JOUR_MS;
    let f = a.fiche(&mut srv, "bob");
    a.coffre_rate = 1;
    let n = srv.journal.len();
    assert_eq!(a.demander(&mut srv, &f, ""), Err(COFFRE));
    assert_eq!(srv.journal[n..], ["lecture", ENTREE, "coffre"]);
    srv.coupee = Some(ENTREE);
    assert_eq!(a.demander(&mut srv, &f, ""), Err(Erreur::Reseau));
    srv.coupee = None;
    assert_eq!((depots(&srv, &b), srv.fiches["bob"].kps.len()), (0, 20));
    assert_eq!(a.trouvable(&mut srv), Ok(()));
    assert_eq!(a.demander(&mut srv, &f, ""), Ok(()));
}

/// `S_conv` qui ne s'écrit pas au coffre : la demande échoue avant la boîte et le dépôt.
#[test]
fn demande_coffre_en_panne_pour_la_conversation() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b = App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    a.coffre_rate = 1;
    let e = Erreur::Conversations(conversations::Erreur::Coffre);
    assert_eq!(a.demander(&mut srv, &f, ""), Err(e));
    assert_eq!((a.creations.len(), depots(&srv, &b)), (0, 0));
}

/// Coffre privé plein (256 Kio, vers 940 contacts) : dit comme tel, rien ne part.
#[test]
fn demande_refusee_coffre_prive_plein() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b = App::compte(&mut srv, "bob");
    ailleurs(&a.coffre, |p| {
        for n in 0u32.. {
            let mut ik = [0; 32];
            ik[..4].copy_from_slice(&n.to_be_bytes());
            let s_conv = Zeroizing::new([7; 32]);
            let plein = Conversation { ik, s_conv };
            p.premiere.conversations.push(plein);
            if p.en_json().is_err() {
                p.premiere.conversations.pop();
                return;
            }
        }
    });
    assert_eq!(a.relire(&mut srv), Ok(()));
    let f = a.fiche(&mut srv, "bob");
    let e = Erreur::Conversations(conversations::Erreur::CoffrePlein);
    assert_eq!(a.demander(&mut srv, &f, ""), Err(e));
    assert_eq!((a.creations.len(), depots(&srv, &b)), (0, 0));
}

#[test]
fn fermer_pendant_l_envoi_d_une_demande() {
    for etape in 0..4 {
        let mut srv = Serveur::nouveau();
        let mut a = App::compte(&mut srv, "alice");
        let b = App::compte(&mut srv, "bob");
        srv.maintenant += JOUR_MS;
        let f = a.fiche(&mut srv, "bob");
        let (demande, mut actions) = a.lancer_demande(&f, "");
        for _ in 0..etape {
            let e = a.executer(&mut srv, actions.remove(0)).unwrap();
            actions.extend(a.envoyer(e));
        }
        let fin = a.envoyer(Evenement::Fermer);
        a.derouler(&mut srv, fin);
        assert_eq!(
            a.demandees.remove(&demande),
            Some(Err(Erreur::Ferme)),
            "{etape}"
        );
        let n = srv.journal.len();
        let reste = actions.len();
        a.derouler(&mut srv, actions);
        assert!(srv.journal.len() - n <= reste, "{etape}");
        assert!(a.demandees.is_empty() && depots(&srv, &b) == 0, "{etape}");
        assert_eq!(a.demander(&mut srv, &f, ""), Err(Erreur::Ferme));
    }
}

#[test]
fn fermer_pendant_un_lien() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    a.envoyer(Evenement::CreerLien { demande: 900 });
    a.envoyer(Evenement::EtatLien {
        demande: 901,
        couper: false,
    });
    let fin = a.envoyer(Evenement::Fermer);
    let dits = fin.iter().filter_map(|x| match x {
        Action::Lien {
            demande,
            resultat: Err(Erreur::Ferme),
        } => Some(*demande),
        Action::EtatLien {
            demande,
            resultat: Err(Erreur::Ferme),
        } => Some(*demande),
        _ => None,
    });
    assert_eq!(dits.collect::<Vec<_>>(), [900, 901]);
}

// ------------------------------------------------------------ réserve de jetons gardée

/// Jetons de la réserve gardée, par sorte, en base64url.
fn gardes(a: &App) -> [Vec<String>; 2] {
    let v: Value = serde_json::from_slice(a.jetons.as_ref().unwrap()).unwrap();
    ["recherche", "demande"].map(|c| {
        let l = v[c].as_array().unwrap().iter();
        l.map(|j| j.as_str().unwrap().to_owned()).collect()
    })
}

/// Jeton de la dernière requête partie (corps JSON).
fn presente(srv: &Serveur) -> String {
    let v: Value = serde_json::from_slice(srv.corps.last().unwrap()).unwrap();
    v["jeton"].as_str().unwrap().to_owned()
}

/// La réserve est gardée sur l'appareil : cent ouvertures sans dépense n'émettent rien de plus et
/// ne la réécrivent pas ; après une dépense, l'ouverture ne demande que ce qui manque.
#[test]
fn reserve_gardee_cent_ouvertures_sans_depense_n_emettent_rien() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    assert_eq!((srv.emis, a.gardes), ([2, 6], 1));
    assert_eq!(gardes(&a).map(|l| l.len()), [2, 6]);
    let reserve = a.jetons.clone();
    for _ in 0..100 {
        a = a.rouvrir();
        assert_eq!(a.trouvable(&mut srv), Ok(()));
    }
    assert_eq!((srv.emis, srv.compter(JETONS)), ([2, 6], 1));
    assert_eq!((a.gardes, &a.jetons), (0, &reserve));
    // Une recherche : jeton de la réserve relue, aucune émission.
    assert!(a.chercher(&mut srv, "alice").unwrap().is_some());
    assert_eq!((srv.emis, gardes(&a).map(|l| l.len())), ([2, 6], [1, 6]));
    // Rouverte avant le remplissage prévu : seul le jeton dépensé est redemandé.
    a = a.rouvrir();
    assert_eq!(a.trouvable(&mut srv), Ok(()));
    assert_eq!((srv.emis, gardes(&a).map(|l| l.len())), ([3, 6], [2, 6]));
}

/// Un jeton est retiré de la réserve gardée avant d'être présenté : après une coupure, l'app
/// rouverte ne le présente jamais une seconde fois.
#[test]
fn jeton_retire_de_la_reserve_gardee_avant_d_etre_presente() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let avant = gardes(&a);
    // L'écriture de la réserve part avant la requête qui présente le jeton.
    let (d, mut actions) = a.lancer_recherche("alice");
    assert!(matches!(
        actions[..],
        [Action::Reveiller { .. }, Action::Jetons { .. }]
    ));
    srv.coupee = Some(FENETRE);
    let n = srv.journal.len();
    // La réponse d'une autre écriture ne présente rien.
    let autre = Evenement::JetonsRanges {
        ecriture: 0,
        ok: true,
    };
    assert!(a.envoyer(autre).is_empty());
    let e = a.executer(&mut srv, actions.remove(1)).unwrap();
    assert_eq!(srv.journal.len(), n);
    let suite = a.envoyer(e);
    a.derouler(&mut srv, suite);
    assert_eq!(a.trouves.remove(&d).unwrap().err(), Some(Erreur::Reseau));
    let coupe = presente(&srv);
    assert!(avant[0].contains(&coupe) && !gardes(&a)[0].contains(&coupe));
    srv.coupee = None;
    a = a.rouvrir();
    assert_eq!(a.trouvable(&mut srv), Ok(()));
    assert!(a.chercher(&mut srv, "alice").unwrap().is_some());
    let presentations = srv.corps.iter().filter(|c| contient(c, coupe.as_bytes()));
    assert_eq!(presentations.count(), 1);
    // Demande : pareil, pour le KeyPackage d'un QR.
    let mut b = App::compte(&mut srv, "bob");
    assert!(a.scanner(&mut srv, &mut b).unwrap().is_some());
    let pris = presente(&srv);
    assert!(avant[1].contains(&pris) && !gardes(&a)[1].contains(&pris));
}

/// La réserve ne s'écrit pas : le jeton, resté dans la réserve gardée, n'est pas présenté.
#[test]
fn reserve_qui_ne_s_ecrit_pas_jeton_jamais_presente() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let (n, reserve) = (srv.journal.len(), a.jetons.clone());
    a.jetons_rates = 1;
    assert_eq!(a.chercher(&mut srv, "alice").err(), Some(Erreur::Rangement));
    assert_eq!((srv.journal.len(), &a.jetons), (n, &reserve));
    // Ensuite : la réserve gardée rejoint celle de la machine (un jeton perdu, un présenté).
    assert!(a.chercher(&mut srv, "alice").unwrap().is_some());
    assert_eq!((srv.emis, gardes(&a)[0].len()), ([2, 6], 0));
    // Remplissage d'avance dont l'écriture rate : écrit à la dépense suivante.
    a.jetons_rates = 1;
    a.attendre(&mut srv, 400_000);
    assert_eq!((srv.emis, gardes(&a)[0].len()), ([4, 6], 0));
    srv.maintenant += 120_000;
    assert!(a.chercher(&mut srv, "alice").unwrap().is_some());
    assert_eq!((srv.emis, gardes(&a)[0].len()), ([4, 6], 1));
}

/// Jetons d'un jour passé (jour du serveur) : jetés à l'ouverture comme en cours de route, jamais
/// mêlés à ceux d'un autre jour.
#[test]
fn jetons_d_un_jour_passe_jetes() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let jour = |a: &App| {
        let v: Value = serde_json::from_slice(a.jetons.as_ref().unwrap()).unwrap();
        v["jour"].as_u64().unwrap() as u32
    };
    let tailles = |a: &App| gardes(a).map(|l| l.len());
    let vieux = gardes(&a).concat();
    assert_eq!((srv.emis, jour(&a)), ([4, 12], JOUR));
    // Le lendemain, app rouverte : une réserve entière est redemandée, l'ancienne n'est plus là.
    srv.maintenant += JOUR_MS;
    a = a.rouvrir();
    assert_eq!(a.trouvable(&mut srv), Ok(()));
    assert_eq!(
        (srv.emis, tailles(&a), jour(&a)),
        ([6, 18], [2, 6], JOUR + 1)
    );
    assert!(gardes(&a).concat().iter().all(|j| !vieux.contains(j)));
    // Le jour change, app restée ouverte : dès qu'une réponse le dit, la réserve est jetée.
    srv.maintenant += JOUR_MS;
    assert!(a.chercher(&mut srv, "bob").unwrap().is_some());
    assert_eq!(srv.emis, [6, 18]);
    assert!(a.scanner(&mut srv, &mut b).unwrap().is_some());
    assert_eq!(
        (srv.emis, tailles(&a), jour(&a)),
        ([8, 24], [2, 5], JOUR + 2)
    );
    // Le serveur change de jour sans que l'appareil l'ait vu : au remplissage, la réserve de
    // l'ancien jour est jetée entière, jamais complétée.
    srv.maintenant += JOUR_MS;
    a.attendre(&mut srv, 400_000);
    assert_eq!(
        (srv.emis, tailles(&a), jour(&a)),
        ([10, 30], [2, 6], JOUR + 3)
    );
}

/// Clés de jetons d'un jour d'avant celui que le serveur a déjà annoncé : refusées, une seule
/// requête, aucun jeton demandé (et pas de remplissage sans fin).
#[test]
fn cles_de_jetons_d_un_jour_passe_refusees() {
    let mut srv = Serveur::nouveau();
    srv.coupee = Some(JETONS);
    let mut a = App::compte(&mut srv, "alice");
    srv.coupee = None;
    srv.maintenant -= JOUR_MS;
    let n = srv.journal.len();
    let invalide = Erreur::Annuaire(annuaire::Erreur::ReponseInvalide);
    assert_eq!(a.chercher(&mut srv, "alice").err(), Some(invalide));
    assert_eq!(srv.journal[n..], [CLES_JETONS]);
}

/// Réserve gardée illisible, ou d'une autre forme : vide, sans erreur.
#[test]
fn reserve_gardee_illisible_vide() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let bonne = a.jetons.clone().unwrap();
    let texte = String::from_utf8(bonne.clone()).unwrap();
    let mut emis = srv.emis;
    let court = texte.replacen(&gardes(&a)[1][0], "AAAA", 1);
    let sans_jour = texte.replacen("\"jour\"", "\"j\"", 1);
    for abimee in [
        b"{".to_vec(),
        b"[]".to_vec(),
        court.into_bytes(),
        sans_jour.into_bytes(),
    ] {
        a.jetons = Some(abimee);
        a = a.rouvrir();
        assert_eq!(a.trouvable(&mut srv), Ok(()));
        emis = [emis[0] + 2, emis[1] + 6];
        assert_eq!(srv.emis, emis);
    }
    a.jetons = Some(bonne);
    a = a.rouvrir();
    assert_eq!(a.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.emis, emis);
}

// ------------------------------------------------------------ demandes reçues

/// Les trames des boîtes circulent entre ces apps jusqu'au calme.
fn echanger(srv: &mut Serveur, apps: &mut [&mut App]) {
    loop {
        let mut bouge = false;
        for a in apps.iter_mut() {
            for e in a.courrier(srv) {
                bouge = true;
                let actions = a.envoyer(e);
                a.derouler(srv, actions);
            }
        }
        if !bouge {
            return;
        }
    }
}

/// Un message de `de` reçu une fois par `a`.
fn dire(srv: &mut Serveur, de: &mut App, a: &mut App, texte: &str) {
    echanger(srv, &mut [de, a]);
    assert_eq!(de.ecrire(srv, a.ik(), texte), Ok(()), "{texte}");
    echanger(srv, &mut [de, a]);
    assert_eq!(a.recus.iter().filter(|x| *x == texte).count(), 1, "{texte}");
}

/// La conversation marche dans les deux sens.
fn parler(srv: &mut Serveur, a: &mut App, b: &mut App) {
    let n = a.recus.len() + b.recus.len();
    dire(srv, a, b, &format!("aller {n}"));
    dire(srv, b, a, &format!("retour {n}"));
}

/// `a` demande `pseudo` en contact (« Salut »), `b` relève.
fn demander_a(srv: &mut Serveur, a: &mut App, pseudo: &str, b: &mut App) -> Vec<DemandeRecue> {
    let f = a.fiche(srv, pseudo);
    assert_eq!(a.demander(srv, &f, "Salut"), Ok(()));
    b.relever(srv).unwrap()
}

fn numeros(srv: &Serveur, a: &App) -> Vec<u64> {
    srv.depots
        .get(&a.boite())
        .map_or(Vec::new(), |l| l.iter().map(|d| d.0).collect())
}

/// App modifiée qui ne veut pas être signalable : sa demande est jetée sans rien montrer. Honnête :
/// chacun garde au coffre ce que l'autre a signé.
#[test]
fn demande_sans_preuve_valable_jetee_gardee_au_coffre_des_deux() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    assert_eq!(a.demander(&mut srv, &f, "Salut"), Ok(()));
    let fiche = srv.fiches["bob"].clone();
    let cle = CleDemandes {
        cle: fiche.cle,
        jour: fiche.jour_cle as u32,
        cert: fiche.cert.try_into().unwrap(),
    };
    let moi = CleIdentite::depuis_graine(a.coffre().premiere.identite.as_ref().unwrap());
    let autre = CleIdentite::depuis_graine(&[9; 32]);
    let (bonne, _) = b.ouvrir_depot(&srv, 0);
    for parle in [
        Parle::lire(&[0; 68]),
        Parle::signer(&autre, JOUR, &b.ik()),
        Parle::signer(&moi, JOUR, &autre.ik()),
        Parle::signer(&moi, JOUR + 2, &b.ik()),
    ] {
        let d = Demande {
            parle,
            ..bonne.clone()
        };
        let scellee = sceller_demande(&d, &b.ik(), &cle, &b.boite(), JOUR).unwrap();
        srv.depots
            .insert(b.boite(), vec![(srv.n, scellee.to_vec(), JOUR)]);
        srv.n += 1;
        assert_eq!(b.relever(&mut srv), Ok(Vec::new()));
        assert_eq!(depots(&srv, &b), 0);
    }
    let scellee = sceller_demande(&bonne, &b.ik(), &cle, &b.boite(), JOUR).unwrap();
    srv.depots
        .insert(b.boite(), vec![(srv.n, scellee.to_vec(), JOUR)]);
    let l = b.relever(&mut srv).unwrap();
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    parler(&mut srv, &mut a, &mut b);
    for (x, autre) in [(&a, &b), (&b, &a)] {
        let c = x.coffre();
        let p = c.premiere.contacts[0].parle().unwrap();
        assert!(p.vaut(&autre.ik(), &x.ik(), JOUR));
    }
}

/// Venu dans la demande et dans l'acceptation ; celui qu'une app s'invente n'est pas montré (D42-303).
#[test]
fn age_atteste_chez_les_deux() {
    for cas in 0..5 {
        let mut srv = Serveur::nouveau();
        let mut a = App::compte(&mut srv, "alice");
        let mut b = App::compte(&mut srv, "bob");
        let f = a.fiche(&mut srv, "bob");
        assert_eq!(a.demander(&mut srv, &f, "Salut"), Ok(()));
        let (mut d, _) = b.ouvrir_depot(&srv, 0);
        let dit = a.coffre().premiere.age.unwrap();
        assert_eq!(d.age, Some(dit));
        let vrai = lire_age(&dit, &a.ik(), srv.cle.verifying_key().as_bytes()).unwrap();
        d.age = match cas {
            0 => Some(dit),
            1 => None,
            2 => {
                let mut x = dit;
                x[3] ^= 1;
                Some(x)
            }
            3 => b.coffre().premiere.age,
            _ => Some(serveur::age(&SigningKey::from_bytes(&[3; 32]), &a.ik(), 0)),
        };
        let fiche = srv.fiches["bob"].clone();
        let cle = CleDemandes {
            cle: fiche.cle,
            jour: fiche.jour_cle as u32,
            cert: fiche.cert.try_into().unwrap(),
        };
        let scellee = sceller_demande(&d, &b.ik(), &cle, &b.boite(), JOUR).unwrap();
        let n = srv.depots[&b.boite()][0].0;
        srv.depots
            .insert(b.boite(), vec![(n, scellee.to_vec(), JOUR)]);
        let l = b.relever(&mut srv).unwrap();
        assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
        parler(&mut srv, &mut a, &mut b);
        let mois = |x: &App| x.coffre().premiere.contacts[0].mois();
        let attendu = (cas == 0).then_some(vrai);
        assert_eq!((mois(&b), mois(&a)), (attendu, Some(vrai)), "cas {cas}");
    }
}

/// Le dernier dépôt de la boîte de `a`, copié par le serveur sous un autre numéro.
fn copier(srv: &mut Serveur, a: &App) {
    let n = srv.n;
    srv.n += 1;
    let l = srv.depots.get_mut(&a.boite()).unwrap();
    let (_, d, jour) = l.last().unwrap().clone();
    l.push((n, d, jour));
}

#[test]
fn acceptee_coffre_ecrit_avant_l_accuse_contact_au_jour_du_serveur_conversation_prouvee_dans_les_deux_sens_meme_code_de_securite()
 {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    let [r] = &l[..] else {
        panic!("une demande attendue");
    };
    let attendue = DemandeRecue {
        n: r.n,
        ik: a.ik(),
        sorte: Decision::Nouvelle,
        pseudo: Some("alice".into()),
        jetable: false,
        message: "Salut".into(),
        vignette: None,
        qr: false,
        ik_change: false,
    };
    assert_eq!(*r, attendue);
    let n = srv.journal.len();
    assert_eq!(b.accepter(&mut srv, r), Ok(()));
    // Coffre et état de B avant l'accusé.
    assert_eq!(srv.journal[n..n + 2], ["coffre", "etat"]);
    assert_eq!(srv.journal.last().map(String::as_str), Some(ACCUSE));
    assert_eq!(b.contacts(), [(a.ik(), "alice".to_owned(), false, JOUR)]);
    assert_eq!(
        b.conversations().iter().map(|c| c.0).collect::<Vec<_>>(),
        [a.ik()]
    );
    assert_eq!(depots(&srv, &b), 0);
    parler(&mut srv, &mut a, &mut b);
    // Le coffre de A suit (profil de B reçu par la boîte).
    assert_eq!(a.contact(&b.ik()).map(|c| c.1).as_deref(), Some("bob"));
    let code = a.m.code_securite(&b.ik()).unwrap();
    assert_eq!(
        (code.len(), Ok(&code)),
        (60, b.m.code_securite(&a.ik()).as_ref())
    );
    assert_eq!(a.m.code_securite(&a.ik()), Err(Erreur::MemeCompte));
    let f = b.fiche(&mut srv, "alice");
    assert_eq!(b.demander(&mut srv, &f, ""), Err(Erreur::DejaDemande));
    // Rien de la demande en clair chez le serveur.
    assert!(srv.corps.iter().all(|c| !contient(c, b"Salut")));
    // La décision est finie : la même demande n'existe plus.
    assert_eq!(b.accepter(&mut srv, r), Err(Erreur::DemandeInconnue));
    assert_eq!(b.relever(&mut srv), Ok(Vec::new()));
}

#[test]
fn refusee_puis_redemandee_seconde_bloquee_la_suivante_est_jetee_sans_reponse() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    let n = srv.journal.len();
    assert_eq!(b.refuser(&mut srv, &l[0]), Ok(()));
    assert_eq!(srv.journal[n..], ["coffre", "etat", ACCUSE]);
    assert_eq!(b.coffre().premiere.refuses, [a.ik()]);
    assert!(b.contacts().is_empty() && b.coffre().premiere.conversations.is_empty());
    // Une demande en cours par contact et par ouverture : la suivante vient de l'app rouverte.
    let f = a.fiche(&mut srv, "bob");
    assert_eq!(a.demander(&mut srv, &f, ""), Err(Erreur::DejaDemande));
    let mut a = a.recharger_inscrit(&mut srv);
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    assert_eq!(l[0].sorte, Decision::Seconde);
    assert_eq!(b.bloquer(&mut srv, &l[0]), Ok(()));
    assert_eq!(
        (&b.coffre().bloques[..], &b.coffre().premiere.refuses[..]),
        (&[a.ik()][..], &[][..])
    );
    // A l'apprend (« Tu as été bloqué »), quitte, puis son app modifiée redemande.
    let mut a = a.recharger_inscrit(&mut srv);
    assert_eq!(a.coffre().premiere.bloque_par, [b.ik()]);
    assert_eq!(a.quitter(&mut srv, b.ik()), Ok(()));
    let mut a = sans_interdit(&mut srv, a);
    assert_eq!(demander_a(&mut srv, &mut a, "bob", &mut b), []);
    assert_eq!(depots(&srv, &b), 0);
}

#[test]
fn depot_copie_par_le_serveur_reconnu_empreinte_jete_un_seul_contact_une_copie_relevee_plus_tard_deja_contact()
 {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    // KeyPackage de dernier recours seul : OpenMLS le garde, la copie s'ouvrirait de nouveau.
    srv.fiches.get_mut("bob").unwrap().kps.truncate(1);
    let f = a.fiche(&mut srv, "bob");
    assert_eq!(a.demander(&mut srv, &f, ""), Ok(()));
    copier(&mut srv, &b);
    let l = b.relever(&mut srv).unwrap();
    assert_eq!((l.len(), depots(&srv, &b)), (1, 1));
    assert_eq!(b.relever(&mut srv).as_ref(), Ok(&l));
    copier(&mut srv, &b);
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    // Autre appareil de B (empreintes oubliées) : la copie restante vient d'un contact.
    let mut b2 = b.second(&mut srv);
    assert_eq!(b2.relever(&mut srv), Ok(Vec::new()));
    assert_eq!((b.contacts().len(), depots(&srv, &b)), (1, 0));
}

#[test]
fn deux_demandes_du_meme_compte_seconde_refusee_sur_l_appareil_d_un_autre_appareil_seule_la_plus_recente_reste()
 {
    let mut srv = Serveur::nouveau();
    let mut a1 = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let f = a1.fiche(&mut srv, "bob");
    assert_eq!(a1.demander(&mut srv, &f, "un"), Ok(()));
    assert_eq!(a1.demander(&mut srv, &f, "deux"), Err(Erreur::DejaDemande));
    assert_eq!(depots(&srv, &b), 1);
    let l = b.relever(&mut srv).unwrap();
    assert_eq!(
        l.iter().map(|r| r.message.as_str()).collect::<Vec<_>>(),
        ["un"]
    );
    let mut a2 = a1.second(&mut srv);
    let f = a2.fiche(&mut srv, "bob");
    assert_eq!(a2.demander(&mut srv, &f, "trois"), Ok(()));
    let l = b.relever(&mut srv).unwrap();
    assert_eq!(l.len(), 1);
    assert_eq!(
        (l[0].message.as_str(), l[0].sorte),
        ("trois", Decision::Nouvelle)
    );
    assert_eq!(numeros(&srv, &b), [l[0].n]);
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    assert_eq!(b.relever(&mut srv), Ok(Vec::new()));
    parler(&mut srv, &mut a2, &mut b);
}

/// `alice` et `bob`, la plus petite `ik` d'abord si `petite`.
fn deux(srv: &mut Serveur, petite: bool) -> (App, App) {
    let x = App::compte(srv, "alice");
    let y = App::compte(srv, "bob");
    match (x.ik() < y.ik()) == petite {
        true => (x, y),
        false => (y, x),
    }
}

/// Chacun a demandé l'autre sans avoir vu sa demande.
fn se_demander(srv: &mut Serveur, a: &mut App, b: &mut App) {
    let f = b.fiche(srv, a.pseudo);
    let g = a.fiche(srv, b.pseudo);
    assert_eq!(a.demander(srv, &g, "Salut"), Ok(()));
    assert_eq!(b.demander(srv, &f, "Salut"), Ok(()));
}

/// Conversations au coffre.
fn boites_au_coffre(a: &App) -> Vec<[u8; 32]> {
    a.conversations().iter().map(|c| c.1).collect()
}

/// Une seule conversation, la même des deux côtés, et plus aucune demande en attente.
fn une_seule(a: &App, b: &App) {
    assert_eq!(boites_au_coffre(a), boites_au_coffre(b));
    for (x, y) in [(a, b), (b, a)] {
        assert_eq!((x.contacts().len(), x.conversations().len()), (1, 1));
        assert_eq!(x.m.conversations().unwrap().sortante(&y.ik()), None);
    }
}

/// Refusée, puis demandée dans l'autre sens (D42-252) : une demande ordinaire, jamais acceptée
/// seule, quelle que soit la plus petite `ik` ; acceptée, la première ne reste pas en attente.
#[test]
fn refusee_puis_demandee_dans_l_autre_sens_a_accepter_d_un_geste() {
    for petite in [true, false] {
        let mut srv = Serveur::nouveau();
        let (mut a, mut b) = deux(&mut srv, petite);
        let l = demander_a(&mut srv, &mut a, b.pseudo, &mut b);
        assert_eq!(b.refuser(&mut srv, &l[0]), Ok(()));
        let l = demander_a(&mut srv, &mut b, a.pseudo, &mut a);
        assert_eq!((l.len(), l[0].message.as_str()), (1, "Salut"));
        assert!(a.contacts().is_empty() && b.contacts().is_empty());
        assert_eq!(a.accepter(&mut srv, &l[0]), Ok(()));
        parler(&mut srv, &mut a, &mut b);
        une_seule(&a, &b);
    }
}

/// Demandes parties en même temps : chacun voit celle de l'autre ; un seul geste suffit, et la
/// demande restée en face s'en va.
#[test]
fn demandes_croisees_un_seul_accepte() {
    for petite in [true, false] {
        let mut srv = Serveur::nouveau();
        let (mut a, mut b) = deux(&mut srv, petite);
        se_demander(&mut srv, &mut a, &mut b);
        let de_b = a.relever(&mut srv).unwrap();
        let de_a = b.relever(&mut srv).unwrap();
        assert_eq!((de_a.len(), de_b.len()), (1, 1));
        assert!(a.contacts().is_empty() && b.contacts().is_empty());
        assert_eq!(a.accepter(&mut srv, &de_b[0]), Ok(()));
        parler(&mut srv, &mut a, &mut b);
        // Touchée à l'écran avant la relève suivante : rien ne se défait.
        assert_eq!(b.refuser(&mut srv, &de_a[0]), Err(Erreur::DemandeInconnue));
        assert_eq!(b.relever(&mut srv), Ok(Vec::new()));
        assert_eq!((depots(&srv, &a), depots(&srv, &b)), (0, 0));
        une_seule(&a, &b);
        // La demande sans réponse n'est jamais montrée abandonnée.
        srv.maintenant += 30 * JOUR_MS;
        let mut a = a.recharger_inscrit(&mut srv);
        passer(&mut srv, &mut a, 2 * 60_000);
        une_seule(&a, &b);
        assert_eq!(a.disque.len(), 1);
    }
}

/// Les deux acceptent en même temps, et s'écrivent avant de l'apprendre : une conversation reste,
/// la même, et chaque message est lu une fois.
#[test]
fn demandes_croisees_acceptees_en_meme_temps() {
    for petite in [true, false] {
        let mut srv = Serveur::nouveau();
        let (mut a, mut b) = deux(&mut srv, petite);
        se_demander(&mut srv, &mut a, &mut b);
        let de_b = a.relever(&mut srv).unwrap();
        let de_a = b.relever(&mut srv).unwrap();
        assert_eq!(a.accepter(&mut srv, &de_b[0]), Ok(()));
        assert_eq!(b.accepter(&mut srv, &de_a[0]), Ok(()));
        assert_eq!(a.ecrire(&mut srv, b.ik(), "de a"), Ok(()));
        assert_eq!(b.ecrire(&mut srv, a.ik(), "de b"), Ok(()));
        for _ in 0..5 {
            echanger(&mut srv, &mut [&mut a, &mut b]);
            passer(&mut srv, &mut a, 60_000);
            passer(&mut srv, &mut b, 60_000);
        }
        assert_eq!(a.recus, ["de b"]);
        assert_eq!(b.recus, ["de a"]);
        une_seule(&a, &b);
        assert_eq!((a.disque.len(), b.disque.len()), (1, 1));
        parler(&mut srv, &mut a, &mut b);
        let mut a = a.recharger_inscrit(&mut srv);
        dire(&mut srv, &mut a, &mut b, "revenu");
        dire(&mut srv, &mut b, &mut a, "bien");
    }
}

/// Sa demande attend chez nous : le moteur la montre au lieu d'en envoyer une seconde.
#[test]
fn demander_celui_qui_nous_a_demande_mene_a_sa_demande() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    let f = b.fiche(&mut srv, "alice");
    let n = srv.journal.len();
    let r = b.demander(&mut srv, &f, "Salut");
    assert_eq!(r, Err(Erreur::DejaRecue { n: l[0].n }));
    assert_eq!(srv.journal.len(), n);
    assert!(b.contacts().is_empty());
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    parler(&mut srv, &mut a, &mut b);
}

/// L'acceptation vue chez celui qui a demandé compte pour les règles : une demande venue plus tard
/// du même compte (autre appareil, au coffre sans ce contact) est jetée sans être montrée.
#[test]
fn acceptation_vue_chez_le_demandeur_demande_suivante_du_contact_jetee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    echanger(&mut srv, &mut [&mut a, &mut b]);
    let sans = Rc::new(RefCell::new(b.coffre.borrow().clone()));
    ailleurs(&sans, |p| p.premiere.conversations.clear());
    let mut b2 = App::page(b.pseudo, sans, None);
    b2.t = b.t;
    assert_eq!(b2.trouvable(&mut srv), Ok(()));
    let f = b2.fiche(&mut srv, "alice");
    assert_eq!(b2.demander(&mut srv, &f, "encore"), Ok(()));
    assert_eq!(depots(&srv, &a), 1);
    assert_eq!((a.relever(&mut srv), depots(&srv, &a)), (Ok(Vec::new()), 0));
}

/// À chaque décision, la clé du KeyPackage de la demande tranchée quitte l'identité gardée, même
/// si une autre demande attend ; la clé de celle-ci y reste jusqu'à sa décision.
#[test]
fn identite_reecrite_a_chaque_decision_sans_la_cle_du_kp_de_la_demande_tranchee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut c = App::compte(&mut srv, "carole");
    let mut b = App::compte(&mut srv, "bob");
    let kps = |srv: &Serveur| srv.fiches["bob"].kps.clone();
    let pris = |avant: &[Vec<u8>], apres: &[Vec<u8>]| {
        let l: Vec<_> = avant
            .iter()
            .filter(|k| !apres.contains(k))
            .cloned()
            .collect();
        assert_eq!(l.len(), 1);
        l[0].clone()
    };
    let k0 = kps(&srv);
    demander_a(&mut srv, &mut a, "bob", &mut b);
    let k1 = kps(&srv);
    let l = demander_a(&mut srv, &mut c, "bob", &mut b);
    let (de_a, de_c) = (pris(&k0, &k1), pris(&k1, &kps(&srv)));
    let x = CleIdentite::depuis_graine(&[9; 32]);
    let id_x = IdentiteCompte::nouvelle(&x, JOUR).unwrap();
    let ouvre = |b: &App, kp: &[u8]| {
        let id_b = unb64u(b.etat()["identite"].as_str().unwrap()).unwrap();
        let id_b = IdentiteCompte::importer(&id_b).unwrap();
        let (_, welcome) = shhdrop_salon::creer_conversation(&id_x, kp, &b.ik()).unwrap();
        rejoindre_conversation(&id_b, &welcome, &x.ik()).is_ok()
    };
    assert_eq!((ouvre(&b, &de_a), ouvre(&b, &de_c)), (true, true));
    let r = |ik: [u8; 32]| l.iter().find(|r| r.ik == ik).unwrap();
    assert_eq!(b.refuser(&mut srv, r(a.ik())), Ok(()));
    assert_eq!((ouvre(&b, &de_a), ouvre(&b, &de_c)), (false, true));
    assert_eq!(b.accepter(&mut srv, r(c.ik())), Ok(()));
    assert_eq!((ouvre(&b, &de_a), ouvre(&b, &de_c)), (false, false));
    parler(&mut srv, &mut c, &mut b);
}

#[test]
fn demande_recue_affichee_sans_son_contenu() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    let texte = format!("{:?}", l[0]);
    assert!(texte.contains("Nouvelle") && !texte.contains("Salut") && !texte.contains("alice"));
    assert!(!texte.contains(&format!("{:?}", a.ik())));
}

/// Pourquoi l'identité gardée n'est réécrite qu'à la dernière décision : une demande encore en
/// attente doit pouvoir se rouvrir après un rechargement, avec la clé de son KeyPackage.
#[test]
fn deux_en_attente_une_acceptee_app_rouverte_l_autre_revient() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut c = App::compte(&mut srv, "carole");
    let mut b = App::compte(&mut srv, "bob");
    demander_a(&mut srv, &mut a, "bob", &mut b);
    let l = demander_a(&mut srv, &mut c, "bob", &mut b);
    let de_c = l.iter().find(|r| r.ik == c.ik()).unwrap().clone();
    let de_a = l.iter().find(|r| r.ik == a.ik()).unwrap();
    assert_eq!(b.accepter(&mut srv, de_a), Ok(()));
    let mut b = b.recharger_inscrit(&mut srv);
    assert_eq!(b.relever(&mut srv), Ok(vec![de_c.clone()]));
    assert_eq!(b.accepter(&mut srv, &de_c), Ok(()));
    parler(&mut srv, &mut c, &mut b);
}

#[test]
fn demande_du_meme_compte_pendant_une_decision_ni_montree_ni_acquittee_puis_jetee_deja_contact() {
    let mut srv = Serveur::nouveau();
    let mut a1 = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let l = demander_a(&mut srv, &mut a1, "bob", &mut b);
    let mut a2 = a1.second(&mut srv);
    let f = a2.fiche(&mut srv, "bob");
    assert_eq!(a2.demander(&mut srv, &f, "encore"), Ok(()));
    // Relève en route (coffre relu, lot pas encore lu) quand la décision part.
    b.demande += 1;
    let releve = b.demande;
    let mut lot = Vec::new();
    for x in b.envoyer(Evenement::Relever { demande: releve }) {
        let e = b.executer(&mut srv, x).unwrap();
        lot.extend(b.envoyer(e));
    }
    b.retenir_coffre = true;
    let (d, actions) = b.lancer_decision('a', l[0].n);
    b.derouler(&mut srv, actions);
    assert_eq!(b.accepter(&mut srv, &l[0]), Err(Erreur::DemandeInconnue));
    b.derouler(&mut srv, lot);
    assert_eq!(b.relevees.remove(&releve), Some(Ok(Vec::new())));
    assert_eq!(depots(&srv, &b), 2);
    b.lacher(&mut srv);
    assert_eq!(b.tranchees.remove(&d), Some(Ok(())));
    assert_eq!(b.relever(&mut srv), Ok(Vec::new()));
    assert_eq!((depots(&srv, &b), b.contacts().len()), (0, 1));
    parler(&mut srv, &mut a1, &mut b);
}

#[test]
fn age_de_l_entree_juge_au_jour_du_depot() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let mut c = App::compte(&mut srv, "chloe");
    let mut d = App::compte(&mut srv, "dan");
    let t0 = srv.maintenant;
    // Fiches trouvées le jour de l'entrée d'alice : aucune réécriture avant l'envoi.
    let (fb, fc, fd) = (
        a.fiche(&mut srv, "bob"),
        a.fiche(&mut srv, "chloe"),
        a.fiche(&mut srv, "dan"),
    );
    assert_eq!(a.demander(&mut srv, &fb, ""), Ok(()));
    // Relevée 10 jours plus tard : vérifiée.
    srv.maintenant = t0 + 10 * JOUR_MS;
    assert_eq!(
        b.relever(&mut srv).unwrap()[0].pseudo.as_deref(),
        Some("alice")
    );
    // Déposée 2 jours après l'entrée : vérifiée ; 3 jours : « non vérifié ».
    srv.maintenant = t0 + 2 * JOUR_MS;
    assert_eq!(a.demander(&mut srv, &fc, ""), Ok(()));
    srv.maintenant = t0 + 3 * JOUR_MS;
    assert_eq!(a.demander(&mut srv, &fd, ""), Ok(()));
    assert_eq!(srv.compter(ENTREE), 4);
    srv.maintenant = t0 + 12 * JOUR_MS;
    assert_eq!(
        c.relever(&mut srv).unwrap()[0].pseudo.as_deref(),
        Some("alice")
    );
    let l = d.relever(&mut srv).unwrap();
    assert_eq!((l[0].sorte, &l[0].pseudo), (Decision::Nouvelle, &None));
    // La demande reste et s'accepte, contact au jour du serveur.
    assert_eq!(d.accepter(&mut srv, &l[0]), Ok(()));
    assert_eq!(d.contacts(), [(a.ik(), String::new(), false, JOUR + 12)]);
}

#[test]
fn welcome_refuse_keypackage_d_un_autre_appareil_ni_montre_ni_acquitte_le_jour_meme() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b1 = App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    assert_eq!(a.demander(&mut srv, &f, ""), Ok(()));
    // Un autre appareil de B republie ses KeyPackages : la demande vise ceux de b1.
    let mut b2 = b1.second(&mut srv);
    assert_eq!(b2.relever(&mut srv), Ok(Vec::new()));
    assert_eq!(b2.relever(&mut srv), Ok(Vec::new()));
    assert_eq!((srv.compter(ACCUSE), depots(&srv, &b1)), (0, 1));
    // L'appareil dont c'était le KeyPackage l'ouvre.
    assert_eq!(
        b1.relever(&mut srv).unwrap()[0].pseudo.as_deref(),
        Some("alice")
    );
}

#[test]
fn welcome_refuse_acquitte_apres_la_veille() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b1 = App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    assert_eq!(a.demander(&mut srv, &f, ""), Ok(()));
    let mut b2 = b1.second(&mut srv);
    // Laissé le jour du dépôt et le lendemain.
    for _ in 0..2 {
        assert_eq!(b2.relever(&mut srv), Ok(Vec::new()));
        assert_eq!(depots(&srv, &b1), 1);
        srv.maintenant += JOUR_MS;
    }
    // Acquitté ensuite.
    assert_eq!(b2.relever(&mut srv), Ok(Vec::new()));
    assert_eq!((srv.compter(ACCUSE), depots(&srv, &b1)), (1, 0));
    // Jamais laissé avant, déjà vieux : acquitté dès la première relève.
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b1 = App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    assert_eq!(a.demander(&mut srv, &f, ""), Ok(()));
    let mut b2 = b1.second(&mut srv);
    srv.maintenant += 2 * JOUR_MS;
    assert_eq!(b2.relever(&mut srv), Ok(Vec::new()));
    assert_eq!(depots(&srv, &b1), 0);
}

fn illisible(n: u64) -> Depot {
    (n, vec![n as u8; 16_384], JOUR)
}

#[test]
fn releve_tous_les_lots() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    // 40 dépôts illisibles avant la demande.
    let l = srv.depots.entry(b.boite()).or_default();
    l.extend((1..=40).map(illisible));
    srv.n = 41;
    let lus = srv.compter(LIRE);
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    assert_eq!((l.len(), l[0].message.as_str()), (1, "Salut"));
    // Relevés par lots de 32 et acquittés par lot.
    assert_eq!(srv.compter(LIRE) - lus, 2);
    assert_eq!(srv.acquittes, [32, 8]);
    assert_eq!(depots(&srv, &b), 1);
}

#[test]
fn releve_bornee() {
    let mut srv = Serveur::nouveau();
    let mut b = App::compte(&mut srv, "bob");
    let invalide = Err(Erreur::Annuaire(annuaire::Erreur::ReponseInvalide));
    // Lot plein toujours le même.
    srv.releve = Some(|_| (1..=32).map(illisible).collect());
    let lus = srv.compter(LIRE);
    assert_eq!(b.relever(&mut srv), invalide);
    assert_eq!(srv.compter(LIRE) - lus, 2);
    // Lots pleins sans fin : 8 lectures, pas une de plus.
    srv.releve = Some(|apres| {
        let n0 = apres.unwrap_or(0);
        (n0 + 1..=n0 + 32).map(illisible).collect()
    });
    let lus = srv.compter(LIRE);
    assert_eq!(b.relever(&mut srv), invalide);
    assert_eq!(srv.compter(LIRE) - lus, 8);
    // Lot trop grand.
    srv.releve = Some(|_| (1..=64).map(illisible).collect());
    assert_eq!(b.relever(&mut srv), invalide);
    // Ensuite, une relève honnête marche.
    srv.releve = None;
    assert_eq!(b.relever(&mut srv), Ok(Vec::new()));
}

#[test]
fn coffre_plein_rien_n_est_acquitte_la_demande_reste_en_attente() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    b.coffre_rate = 1;
    assert_eq!(b.accepter(&mut srv, &l[0]), Err(COFFRE));
    assert_eq!(srv.compter(ACCUSE), 0);
    assert_eq!(b.relever(&mut srv).as_ref(), Ok(&l));
    // L'enregistrement de l'appareil qui ne s'écrit pas : pareil.
    b.etat_rate = 1;
    assert_eq!(b.accepter(&mut srv, &l[0]), Err(Erreur::Rangement));
    assert_eq!(srv.compter(ACCUSE), 0);
    assert_eq!(b.relever(&mut srv).as_ref(), Ok(&l));
    let n = srv.journal.len();
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    assert_eq!(srv.journal[n..n + 2], ["coffre", "etat"]);
    assert_eq!(srv.journal.last().map(String::as_str), Some(ACCUSE));
    parler(&mut srv, &mut a, &mut b);
}

#[test]
fn rechargement_garde_identite_welcome_d_avant_ouvert_demande_montree_revient() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b1 = App::compte(&mut srv, "bob");
    let identite = b1.etat()["identite"].clone();
    assert!(identite.is_string() && b1.kps_gardes().is_empty());
    let f = a.fiche(&mut srv, "bob");
    assert_eq!(a.demander(&mut srv, &f, "avant"), Ok(()));
    assert_eq!(b1.relever(&mut srv).unwrap()[0].message, "avant");
    assert_eq!(srv.publies(), 2);
    // Même clé d'appareil, aucun KeyPackage republié.
    let mut b2 = b1.recharger_inscrit(&mut srv);
    assert_eq!((srv.publies(), &b2.etat()["identite"]), (2, &identite));
    // Demande montrée mais pas tranchée : montrée de nouveau, puis acceptée.
    let l = b2.relever(&mut srv).unwrap();
    assert_eq!(
        (l[0].message.as_str(), l[0].pseudo.as_deref()),
        ("avant", Some("alice"))
    );
    assert_eq!(b2.accepter(&mut srv, &l[0]), Ok(()));
    parler(&mut srv, &mut a, &mut b2);
    // Un Welcome fait pour un KeyPackage publié avant le rechargement, envoyé après.
    let mut c = App::compte(&mut srv, "carole");
    let f = c.fiche(&mut srv, "bob");
    let mut b3 = b2.recharger_inscrit(&mut srv);
    assert_eq!(c.demander(&mut srv, &f, "apres"), Ok(()));
    let l = b3.relever(&mut srv).unwrap();
    assert_eq!(
        (l[0].message.as_str(), l[0].pseudo.as_deref()),
        ("apres", Some("carole"))
    );
    assert_eq!(srv.publies(), 3);
    // La conversation acceptée avant le rechargement continue.
    parler(&mut srv, &mut a, &mut b3);
}

#[test]
fn empreinte_gardee_a_la_decision_une_copie_du_depot_relevee_apres_un_rechargement_est_jetee_pas_seconde()
 {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    srv.fiches.get_mut("bob").unwrap().kps.truncate(1);
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    let (_, depot, jour) = srv.depots[&b.boite()][0].clone();
    assert_eq!(b.refuser(&mut srv, &l[0]), Ok(()));
    assert_eq!(b.etat()["vues"].as_array().unwrap().len(), 1);
    srv.depots
        .get_mut(&b.boite())
        .unwrap()
        .push((999, depot, jour));
    let mut b2 = b.recharger_inscrit(&mut srv);
    assert_eq!(b2.relever(&mut srv), Ok(Vec::new()));
    assert_eq!(depots(&srv, &b2), 0);
}

#[test]
fn qr_scanne_preuve_valide_contact_verifie_secret_remplace_le_meme_qr_ensuite_n_ouvre_rien() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::neuve("bob");
    assert_eq!(b.inscrire(&mut srv, Niveau::Introuvable), Ok(()));
    let mut c = App::compte(&mut srv, "chloe");
    assert_eq!(a.chercher(&mut srv, "bob").map(|r| r.is_none()), Ok(true));
    let qr = b.afficher(&mut srv).unwrap();
    let secret = b.coffre().premiere.qr.clone();
    let f = a.chercher_qr(&mut srv, &qr).unwrap().unwrap();
    assert_eq!(a.demander(&mut srv, &f, ""), Ok(()));
    let l = b.relever(&mut srv).unwrap();
    assert_eq!((l[0].qr, l[0].pseudo.as_deref()), (true, Some("alice")));
    // Remplacé dès qu'il a servi, avant toute décision.
    assert_ne!(b.coffre().premiere.qr, secret);
    assert_ne!(b.afficher(&mut srv).unwrap(), qr);
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    assert!(b.contacts()[0].2);
    assert!(b.coffre().premiere.scannes.is_empty());
    assert_ne!(b.afficher(&mut srv).unwrap(), qr);
    assert!(c.chercher_qr(&mut srv, &qr).unwrap().is_none());
    parler(&mut srv, &mut a, &mut b);
}

/// Un QR ne sert qu'une fois : deux scans du même, un seul est « vérifié » ; refusé, il a changé
/// quand même. La photo d'un ancien, ou de celui affiché il y a deux minutes, n'ouvre rien.
#[test]
fn qr_change_a_chaque_usage_meme_refuse() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut c = App::compte(&mut srv, "chloe");
    let mut d = App::compte(&mut srv, "diane");
    let mut b = App::compte(&mut srv, "bob");
    let qr = b.afficher(&mut srv).unwrap();
    for x in [&mut a, &mut c] {
        let f = x.chercher_qr(&mut srv, &qr).unwrap().unwrap();
        assert_eq!(x.demander(&mut srv, &f, ""), Ok(()));
    }
    let par_qr = |l: &[DemandeRecue]| l.iter().map(|x| x.qr).collect::<Vec<_>>();
    let secret = |b: &App| b.coffre().premiere.qr;
    let avant = secret(&b);
    assert_eq!(par_qr(&b.relever(&mut srv).unwrap()), [true, false]);
    let apres = secret(&b);
    assert_ne!(apres, avant);
    // Relancée : la preuve jugée reste, le secret ne change plus tout seul.
    let mut b = b.rouvrir();
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    let l = b.relever(&mut srv).unwrap();
    assert_eq!((par_qr(&l), secret(&b)), (vec![true, false], apres));
    assert_eq!(b.trancher(&mut srv, 'r', l[0].n), Ok(()));
    assert!(b.coffre().premiere.scannes.is_empty());

    let neuf = b.afficher(&mut srv).unwrap();
    assert!(d.chercher_qr(&mut srv, &qr).unwrap().is_none(), "ancien");
    let t = srv.maintenant;
    srv.maintenant = t + 120_000;
    assert!(d.chercher_qr(&mut srv, &neuf).unwrap().is_none(), "vieux");
    srv.maintenant = t + 119_999;
    let f = d.chercher_qr(&mut srv, &neuf).unwrap().unwrap();
    assert_eq!(d.demander(&mut srv, &f, ""), Ok(()));
    let l = b.relever(&mut srv).unwrap();
    assert_eq!(par_qr(&l), [false, true]);
    assert_eq!(b.accepter(&mut srv, &l[1]), Ok(()));
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    let verifies: Vec<_> = b.contacts().iter().map(|x| (x.1.clone(), x.2)).collect();
    assert!(
        verifies.contains(&("diane".into(), true)) && verifies.contains(&("chloe".into(), false))
    );
}

/// Le QR change chaque minute à l'écran : celui d'avant, scanné à temps, vaut autant que le neuf ;
/// chacun ne sert qu'une fois.
#[test]
fn qr_d_avant_scanne_a_temps() {
    let mut srv = Serveur::nouveau();
    let noms = ["alice", "chloe", "diane", "emma"];
    let [mut a, mut c, mut d, mut e] = noms.map(|n| App::compte(&mut srv, n));
    let mut b = App::compte(&mut srv, "bob");
    let scan = |x: &mut App, srv: &mut Serveur, qr: &str| {
        let f = x.chercher_qr(srv, qr).unwrap()?;
        Some(x.demander(srv, &f, "")).filter(|r| r.is_ok())
    };
    let un = b.afficher(&mut srv).unwrap();
    srv.maintenant += 60_000;
    let deux = b.afficher(&mut srv).unwrap();
    // Le même scanné deux fois, le neuf une fois ; tous ouvrent, un seul par QR est « vérifié ».
    assert!(scan(&mut a, &mut srv, &un).is_some());
    assert!(scan(&mut c, &mut srv, &un).is_some());
    assert!(scan(&mut d, &mut srv, &deux).is_some());
    let l = b.relever(&mut srv).unwrap();
    let vus: BTreeMap<_, _> = l
        .iter()
        .map(|x| (x.pseudo.clone().unwrap(), x.qr))
        .collect();
    assert_eq!(
        (vus["alice"], vus["chloe"], vus["diane"]),
        (true, false, true)
    );
    // Ils ont servi : le suivant ne les garde pas.
    b.afficher(&mut srv).unwrap();
    for qr in [&un, &deux] {
        assert!(scan(&mut e, &mut srv, qr).is_none());
    }
}

/// Le badge « vérifié » ne vaut que pour un scan récent : une demande qui prouve un QR affiché il y a
/// plus de deux minutes arrive, mais sans « vérifié » (photo d'un vieux QR, compte trouvable).
#[test]
fn badge_verifie_seulement_si_scan_recent() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let vieux = b.afficher(&mut srv).unwrap();
    let f = a.chercher_qr(&mut srv, &vieux).unwrap().unwrap();
    assert_eq!(a.demander(&mut srv, &f, ""), Ok(()));
    // Deux minutes passent, de nouveaux QR s'affichent : le scan n'est plus récent.
    for _ in 0..3 {
        srv.maintenant += 60_000;
        b.afficher(&mut srv).unwrap();
    }
    let l = b.relever(&mut srv).unwrap();
    let aa = l
        .iter()
        .find(|x| x.pseudo.as_deref() == Some("alice"))
        .unwrap();
    assert!(
        !aa.qr,
        "QR trop vieux : la demande arrive mais pas vérifiée"
    );
}

/// QR pas posé chez le serveur (réseau, panne), ou deux demandés à la fois : rien à afficher.
#[test]
fn qr_pas_affiche() {
    let mut srv = Serveur::nouveau();
    let mut b = App::compte(&mut srv, "bob");
    srv.coupee = Some(QR);
    let avant = b.coffre().premiere.qr;
    assert_eq!(b.afficher(&mut srv), Err(Erreur::Reseau));
    assert_eq!(b.coffre().premiere.qr, avant);
    srv.coupee = None;
    b.envoyer(Evenement::AfficherQr { demande: 900 });
    assert_eq!(b.afficher(&mut srv), Err(Erreur::EnCours));
}

/// Coffre injoignable au moment de changer le QR : la relève échoue, rien n'est montré comme
/// vérifié ; la suivante reprend.
#[test]
fn qr_pas_remplace_releve_refaite() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let qr = b.afficher(&mut srv).unwrap();
    let f = a.chercher_qr(&mut srv, &qr).unwrap().unwrap();
    assert_eq!(a.demander(&mut srv, &f, ""), Ok(()));
    // Un autre appareil change le coffre entre-temps : relu, écrit dessus.
    b.ailleurs_au = Some((1, |p| p.premiere.refuses.push([7; 32])));
    let l = b.relever(&mut srv).unwrap();
    assert!(l[0].qr && b.coffre().premiere.refuses == [[7; 32]]);
    // Un autre appareil a déjà changé ce QR : le sien reste.
    let f = App::compte(&mut srv, "chloe");
    let mut c = f;
    let qr = b.afficher(&mut srv).unwrap();
    let f = c.chercher_qr(&mut srv, &qr).unwrap().unwrap();
    assert_eq!(c.demander(&mut srv, &f, ""), Ok(()));
    b.ailleurs_au = Some((1, |p| p.premiere.qr = Some(Zeroizing::new([9; 16]))));
    let l = b.relever(&mut srv).unwrap();
    assert_eq!(l.iter().map(|x| x.qr).collect::<Vec<_>>(), [true, false]);
    assert_eq!(b.coffre().premiere.qr, Some(Zeroizing::new([9; 16])));
}

/// Contact pris par QR : son nom vient de son entrée signée, reçue dans la conversation ; un
/// serveur menteur qui donne ensuite ce nom à une autre clé est démasqué. L'entrée d'un autre
/// compte ne donne aucun nom, ni une vieille : ce nom a pu passer à quelqu'un d'autre.
#[test]
fn contact_par_qr_nomme_par_son_entree_signee() {
    for (autre, age, nom) in [
        (false, 0, "bob"),
        (true, 0, ""),
        (false, 29, "bob"),
        (false, 30, ""),
    ] {
        let mut srv = Serveur::nouveau();
        srv.maintenant = u64::from(JOUR) * JOUR_MS + 1000;
        let mut b = App::compte(&mut srv, "bob");
        let vieille = b.coffre().premiere.entree;
        srv.maintenant += age * JOUR_MS;
        b.t += age * JOUR_MS;
        assert_eq!(b.trouvable(&mut srv), Ok(()));
        let mut a = App::compte(&mut srv, "alice");
        a.t = srv.maintenant;
        let c = App::compte(&mut srv, "chloe");
        let f = a.scanner(&mut srv, &mut b);
        assert_eq!(a.demander(&mut srv, &f.unwrap().unwrap(), ""), Ok(()));
        let l = b.relever(&mut srv).unwrap();
        if autre || age > 0 {
            let entree = if autre {
                c.coffre().premiere.entree
            } else {
                vieille
            };
            ailleurs(&b.coffre, |p| p.premiere.entree = entree);
        }
        assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
        parler(&mut srv, &mut a, &mut b);
        assert_eq!((a.contacts()[0].1.as_str(), a.contacts()[0].2), (nom, true));
        if age == 0 && !autre {
            App::compte(&mut srv, "bob");
            let f = a.fiche(&mut srv, "bob");
            let change = Erreur::IdentiteChangee { verifie: true };
            assert_eq!(a.demander(&mut srv, &f, "c'est moi"), Err(change));
        }
    }
}

/// Lien d'invitation (D42-264) : il mène à une personne introuvable, une seule fois. Le contact est nommé des deux
/// côtés, « vérifié » d'aucun : un lien se transfère. Le secret du lien ne part jamais.
#[test]
fn contact_par_lien_une_seule_fois_jamais_verifie() {
    let mut srv = Serveur::nouveau();
    let mut b = App::neuve("bob");
    assert_eq!(b.creer_lien(&mut srv), Err(Erreur::IdentiteAbsente));
    assert_eq!(b.inscrire(&mut srv, Niveau::Introuvable), Ok(()));
    let mut a = App::compte(&mut srv, "alice");
    let mut c = App::compte(&mut srv, "chloe");
    b.afficher(&mut srv).unwrap();
    let lien = b.creer_lien(&mut srv).unwrap();
    assert_eq!(lien.len(), 22);
    // Ni un QR pour un lien, ni un lien pour un QR ; rien n'est perdu.
    let refus = Some(Erreur::Moteur(shhdrop_salon::Error::InvitationInvalide));
    assert_eq!(a.chercher_qr(&mut srv, &lien).err(), refus);
    let qr = b.afficher(&mut srv).unwrap();
    assert_eq!(a.ouvrir_lien(&mut srv, &qr).err(), refus);

    let f = a.ouvrir_lien(&mut srv, &lien).unwrap().unwrap();
    assert_eq!(
        (f.fiche.ik, f.lien, f.pseudo.as_ref()),
        (b.ik(), true, None)
    );
    assert!(c.ouvrir_lien(&mut srv, &lien).unwrap().is_none());
    for corps in &srv.corps {
        assert!(!contient(corps, lien.as_bytes()));
    }

    assert_eq!(a.demander(&mut srv, &f, "c'est moi"), Ok(()));
    let l = b.relever(&mut srv).unwrap();
    assert_eq!((l[0].pseudo.as_deref(), l[0].qr), (Some("alice"), false));
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    parler(&mut srv, &mut a, &mut b);
    assert_eq!(
        (a.contacts()[0].1.as_str(), a.contacts()[0].2),
        ("bob", false)
    );
    assert_eq!(
        (b.contacts()[0].1.as_str(), b.contacts()[0].2),
        ("alice", false)
    );
}

/// Le lien dit qui l'a fait : ni un bloc changé, ni une autre personne rendue par le serveur, ni un lien reposé par qui
/// l'a lu ne passe.
#[test]
fn lien_ne_mene_qu_a_son_auteur() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let mut x = App::compte(&mut srv, "xavier");
    let refus = Some(Erreur::Moteur(shhdrop_salon::Error::InvitationInvalide));

    let lien = b.creer_lien(&mut srv).unwrap();
    srv.liens[0].bloc[3] ^= 1;
    assert_eq!(a.ouvrir_lien(&mut srv, &lien).err(), refus);

    let lien = b.creer_lien(&mut srv).unwrap();
    srv.substitut = Some("xavier");
    let r = a.ouvrir_lien(&mut srv, &lien);
    assert_eq!(r.err(), Some(Erreur::IkDifferente));
    srv.substitut = None;

    let lien = b.creer_lien(&mut srv).unwrap();
    let pris = srv.liens[0].clone();
    assert!(x.ouvrir_lien(&mut srv, &lien).unwrap().is_some());
    x.creer_lien(&mut srv).unwrap();
    srv.liens[0].jeton = pris.jeton;
    assert_eq!(a.ouvrir_lien(&mut srv, &lien).err(), refus);

    let lien = b.creer_lien(&mut srv).unwrap();
    srv.coupee = Some(OUVRIR);
    assert_eq!(a.ouvrir_lien(&mut srv, &lien).err(), Some(Erreur::Reseau));
}

/// Lien pas posé (réseau, panne), deux demandés à la fois, ou échu : rien à partager, rien d'ouvert.
#[test]
fn lien_pas_pose_ou_echu() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    srv.coupee = Some(LIEN);
    assert_eq!(b.creer_lien(&mut srv), Err(Erreur::Reseau));
    srv.coupee = None;
    let actions = b.envoyer(Evenement::CreerLien { demande: 900 });
    assert_eq!(b.creer_lien(&mut srv), Err(Erreur::EnCours));
    b.derouler(&mut srv, actions);
    let lien = b.qrs.remove(&900).unwrap().unwrap();
    srv.maintenant += 24 * 3_600_000;
    a.t = srv.maintenant;
    assert!(a.ouvrir_lien(&mut srv, &lien).unwrap().is_none());
}

/// Un lien dit jusqu'à quand il vaut, tant qu'il n'a pas servi ; coupé, il n'ouvre plus rien.
#[test]
fn etat_et_coupe_d_un_lien() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    assert_eq!(b.etat_lien(&mut srv, false), Ok(None));
    let lien = b.creer_lien(&mut srv).unwrap();
    let fin = srv.maintenant / 1000 + 24 * 3600;
    assert_eq!(b.etat_lien(&mut srv, false), Ok(Some(fin)));
    assert_eq!(a.etat_lien(&mut srv, true), Ok(None));
    assert!(a.ouvrir_lien(&mut srv, &lien).unwrap().is_some());
    assert_eq!(b.etat_lien(&mut srv, false), Ok(None));
    let lien = b.creer_lien(&mut srv).unwrap();
    srv.coupee = Some(ETAT_LIEN);
    assert_eq!(b.etat_lien(&mut srv, true), Err(Erreur::Reseau));
    srv.coupee = None;
    assert_eq!(b.etat_lien(&mut srv, true), Ok(None));
    assert!(a.ouvrir_lien(&mut srv, &lien).unwrap().is_none());
}

/// Après l'acceptation, l'identité gardée n'ouvre plus un second Welcome pour le même KeyPackage.
#[test]
fn identite_reecrite_sans_la_cle_du_kp_consomme() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let avant = srv.fiches["bob"].kps.clone();
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    let apres = srv.fiches["bob"].kps.clone();
    let pris: Vec<_> = avant.iter().filter(|k| !apres.contains(k)).collect();
    assert_eq!(pris.len(), 1);
    let graine = [9; 32];
    let x = CleIdentite::depuis_graine(&graine);
    let id_x = IdentiteCompte::nouvelle(&x, JOUR).unwrap();
    let ouvre = |b: &App, kp: &[u8]| {
        let id_b = unb64u(b.etat()["identite"].as_str().unwrap()).unwrap();
        let id_b = IdentiteCompte::importer(&id_b).unwrap();
        let (_, welcome) = shhdrop_salon::creer_conversation(&id_x, kp, &b.ik()).unwrap();
        rejoindre_conversation(&id_b, &welcome, &x.ik()).is_ok()
    };
    assert_eq!((ouvre(&b, pris[0]), ouvre(&b, &apres[1])), (false, true));
}

/// 20 KeyPackages neufs publiés après dix décisions ; une demande faite sur le lot précédent
/// s'ouvre encore, une sur le lot d'avant non.
#[test]
fn renouvellement_apres_dix_decisions() {
    let mut srv = Serveur::nouveau();
    let mut b = App::compte(&mut srv, "bob");
    let dix_decisions = |srv: &mut Serveur, b: &mut App, lot: char| {
        for i in 0..10 {
            let nom: &'static str = Box::leak(format!("envoyeur{lot}{i}").into_boxed_str());
            let mut x = App::compte(srv, nom);
            let l = demander_a(srv, &mut x, "bob", b);
            assert_eq!((l.len(), b.refuser(srv, &l[0])), (1, Ok(())));
        }
    };
    let lot0 = srv.fiches["bob"].kps.clone();
    // Fiches avec KeyPackage (QR) servies sur le lot 0, demandes envoyées plus tard.
    let mut c = App::compte(&mut srv, "carole");
    let fc = c.scanner(&mut srv, &mut b).unwrap().unwrap();
    let mut e = App::compte(&mut srv, "emile");
    let fe = e.scanner(&mut srv, &mut b).unwrap().unwrap();
    let publies = srv.publies();
    dix_decisions(&mut srv, &mut b, 'u');
    let lot1 = srv.fiches["bob"].kps.clone();
    assert_eq!((lot1.len(), srv.publies() - publies), (20, 11));
    assert!(lot1.iter().all(|k| !lot0.contains(k)));
    assert_eq!(
        (b.kps_gardes().len(), &b.etat()["decisions"]),
        (0, &json!(0))
    );
    assert_eq!(c.demander(&mut srv, &fc, "lot précédent"), Ok(()));
    let l = b.relever(&mut srv).unwrap();
    assert_eq!(l[0].message, "lot précédent");
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    dix_decisions(&mut srv, &mut b, 'v');
    assert_eq!(e.demander(&mut srv, &fe, "lot d'avant"), Ok(()));
    assert_eq!(b.relever(&mut srv), Ok(Vec::new()));
    parler(&mut srv, &mut c, &mut b);
}

/// Publication des KeyPackages renouvelés perdue : la décision aboutit, ils restent gardés et
/// partent à l'ouverture suivante.
#[test]
fn renouvellement_publication_perdue_refaite_a_l_ouverture_suivante() {
    let mut srv = Serveur::nouveau();
    let mut b = App::compte(&mut srv, "bob");
    for i in 0..10 {
        let nom: &'static str = Box::leak(format!("envoyeur{i}").into_boxed_str());
        let mut x = App::compte(&mut srv, nom);
        let l = demander_a(&mut srv, &mut x, "bob", &mut b);
        if i == 9 {
            srv.panne = Some(KPS);
        }
        assert_eq!(b.refuser(&mut srv, &l[0]), Ok(()));
    }
    srv.panne = None;
    let gardes = b.kps_gardes();
    assert_eq!(gardes.len(), 20);
    assert_ne!(srv.fiches["bob"].kps[0], gardes[0]);
    let b = b.recharger_inscrit(&mut srv);
    assert_eq!(srv.fiches["bob"].kps, gardes);
    assert!(b.kps_gardes().is_empty());
}

#[test]
fn releve_sans_inscription_une_a_la_fois_fermee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let mut page = App::page("bob", b.coffre.clone(), b.etat.clone());
    let n = srv.journal.len();
    assert_eq!(page.relever(&mut srv), Err(Erreur::IdentiteAbsente));
    assert_eq!(srv.journal.len(), n);
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    // Une relève à la fois.
    b.demande += 2;
    let d = b.demande;
    let premiere = b.envoyer(Evenement::Relever { demande: d - 1 });
    let seconde = b.envoyer(Evenement::Relever { demande: d });
    b.derouler(&mut srv, seconde);
    assert_eq!(b.relevees.remove(&d), Some(Err(Erreur::EnCours)));
    // Coupure pendant la relève : erreur, la suivante marche.
    srv.coupee = Some(LIRE);
    b.derouler(&mut srv, premiere);
    assert_eq!(b.relevees.remove(&(d - 1)), Some(Err(Erreur::Reseau)));
    srv.coupee = None;
    assert_eq!(b.relever(&mut srv).as_ref(), Ok(&l));
    // Accusé perdu : la décision est gardée, sans erreur ; la relève suivante jette le dépôt.
    srv.coupee = Some(ACCUSE);
    assert_eq!(b.refuser(&mut srv, &l[0]), Ok(()));
    srv.coupee = None;
    assert_eq!(
        (depots(&srv, &b), &b.coffre().premiere.refuses[..]),
        (1, &[a.ik()][..])
    );
    assert_eq!(b.relever(&mut srv), Ok(Vec::new()));
    assert_eq!(depots(&srv, &b), 0);
    // Fermée : relève et décision en cours refusées, puis tout est refusé.
    let mut c = App::compte(&mut srv, "chloe");
    let l = demander_a(&mut srv, &mut c, "bob", &mut b);
    let (d1, _) = b.lancer_decision('a', l[0].n);
    b.demande += 1;
    let d2 = b.demande;
    let _ = b.envoyer(Evenement::Relever { demande: d2 });
    let fin = b.envoyer(Evenement::Fermer);
    let n = srv.journal.len();
    b.derouler(&mut srv, fin);
    assert_eq!(b.tranchees.remove(&d1), Some(Err(Erreur::Ferme)));
    assert_eq!(b.relevees.remove(&d2), Some(Err(Erreur::Ferme)));
    assert_eq!(b.relever(&mut srv), Err(Erreur::Ferme));
    assert_eq!(b.accepter(&mut srv, &l[0]), Err(Erreur::Ferme));
    assert_eq!(srv.journal.len(), n);
}

// ------------------------------------------------------------ le vrai coffre

const RECULE: Erreur = Erreur::Coffre(ErreurEcriture::Recule);

/// `a` bloque son contact `ik`.
fn bloquer_contact(srv: &mut Serveur, a: &mut App, ik: Ik) -> Result<(), conversations::Erreur> {
    a.demande += 1;
    let demande = a.demande;
    let nom = "Nom affiché".into();
    let e = conversations::Evenement::Bloquer { demande, ik, nom };
    let actions = a.envoyer(Evenement::Conversations(e));
    a.derouler(srv, actions);
    a.conv_reponses
        .remove(&demande)
        .expect("blocage sans réponse")
}

/// `a` et `b` contacts : demande de `a`, acceptée par `b`, conversation prouvée.
fn lier(srv: &mut Serveur, a: &mut App, b: &mut App) {
    let l = demander_a(srv, a, b.pseudo, b);
    assert_eq!(b.accepter(srv, &l[0]), Ok(()));
    parler(srv, a, b);
}

/// Compte neuf : coffre jamais écrit, première écriture au numéro 1 sans rien lire ; chaque
/// numéro écrit est retenu sur l'appareil.
#[test]
fn compte_neuf_premiere_ecriture_du_coffre_au_numero_1_sans_lecture() {
    let mut srv = Serveur::nouveau();
    let mut a = App::page("alice", Rc::new(RefCell::new((0, Vec::new()))), None);
    let coffre = coffres::Coffre::creer(Prive::default());
    a.m = App::machine("alice", coffre, &None, Vec::new(), &None, Vec::new());
    assert!(a.m.prive().is_some());
    assert_eq!(a.trouvable(&mut srv), Ok(()));
    assert_eq!(srv.journal[..2], ["coffre", "coffre"]);
    assert!(!srv.journal.contains(&"lecture".to_owned()));
    assert_eq!((a.coffre.borrow().0, a.vu), (4, 4));
    assert_eq!(a.coffre().premiere.niveau, Some(Niveau::Trouvable));
}

/// Le coffre n'est lu qu'une fois par ouverture ; avant, rien n'en est connu.
#[test]
fn coffre_lu_a_la_premiere_inscription_seulement() {
    let mut srv = Serveur::nouveau();
    let mut a = App::neuve("alice");
    assert!(a.m.prive().is_none() && a.afficher(&mut srv) == Err(Erreur::IdentiteAbsente));
    assert_eq!(a.trouvable(&mut srv), Ok(()));
    assert_eq!(a.inscrire(&mut srv, Niveau::Introuvable), Ok(()));
    let lectures = |srv: &Serveur| srv.journal.iter().filter(|x| *x == "lecture").count();
    assert_eq!(lectures(&srv), 1);
    let mut a = a.rouvrir();
    assert!(a.m.prive().is_none());
    assert_eq!(a.inscrire(&mut srv, Niveau::Introuvable), Ok(()));
    assert_eq!(lectures(&srv), 2);
}

/// Coffre hors ligne ou session expirée : dit à l'app (réessayer, ou se reconnecter), à la
/// lecture comme à l'écriture ; rien n'est publié, la demande reste en attente.
#[test]
fn coffre_hors_ligne_ou_session_expiree_dit_a_l_app_rien_n_avance() {
    for e in [Echec::HorsLigne, Echec::Session] {
        let mut srv = Serveur::nouveau();
        let mut a = App::compte(&mut srv, "alice");
        let mut b = App::neuve("bob");
        let erreur = Erreur::Coffre(ErreurEcriture::Echec(e));
        b.coffre_coupe = Some(e);
        let n = srv.journal.len();
        assert_eq!(b.trouvable(&mut srv), Err(erreur.clone()));
        assert_eq!(srv.journal[n..], ["lecture"]);
        assert!(b.m.prive().is_none());
        b.coffre_coupe = None;
        assert_eq!(b.trouvable(&mut srv), Ok(()));
        let l = demander_a(&mut srv, &mut a, "bob", &mut b);
        b.coffre_coupe = Some(e);
        let n = srv.journal.len();
        assert_eq!(b.accepter(&mut srv, &l[0]), Err(erreur.clone()));
        assert_eq!(srv.journal[n..], ["coffre"]);
        assert_eq!(b.relire(&mut srv), Err(erreur));
        assert!(b.contacts().is_empty() && depots(&srv, &b) == 1);
        b.coffre_coupe = None;
        assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
        parler(&mut srv, &mut a, &mut b);
    }
}

/// Un autre appareil du compte écrit le coffre pendant une décision : l'envoi est refusé, le
/// coffre relu, la décision rejouée dessus ; ni son écriture ni la nôtre ne sont perdues.
#[test]
fn conflit_avec_un_autre_appareil_pendant_une_decision_coffre_relu_decision_rejouee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut c = App::compte(&mut srv, "chloe");
    let mut b1 = App::compte(&mut srv, "bob");
    demander_a(&mut srv, &mut a, "bob", &mut b1);
    let l = demander_a(&mut srv, &mut c, "bob", &mut b1);
    let de = |ik: Ik| l.iter().find(|d| d.ik == ik).unwrap().n;
    let mut b2 = b1.second(&mut srv);
    // L'acceptation de A est en route quand l'autre appareil change le niveau.
    b1.retenir_coffre = true;
    let (d, actions) = b1.lancer_decision('a', de(a.ik()));
    b1.derouler(&mut srv, actions);
    assert_eq!(b2.inscrire(&mut srv, Niveau::Introuvable), Ok(()));
    let (n, avant) = (srv.journal.len(), b1.coffre.borrow().0);
    b1.lacher(&mut srv);
    assert_eq!(b1.tranchees.remove(&d), Some(Ok(())));
    assert_eq!(
        srv.journal[n..n + 4],
        ["coffre", "lecture", "coffre", "etat"]
    );
    assert_eq!((b1.coffre.borrow().0, b1.vu), (avant + 1, avant + 1));
    // Décision suivante : sur le coffre relu, sans conflit.
    let n = srv.journal.len();
    assert_eq!(b1.trancher(&mut srv, 'r', de(c.ik())), Ok(()));
    assert_eq!(srv.journal[n..n + 2], ["coffre", "etat"]);
    let p = b1.coffre();
    assert_eq!(p.premiere.niveau, Some(Niveau::Introuvable));
    assert_eq!(b1.contacts(), [(a.ik(), "alice".to_owned(), false, JOUR)]);
    assert_eq!(p.premiere.refuses, [c.ik()]);
    // La machine a le coffre relu ; la conversation marche.
    assert_eq!(
        b1.m.prive().unwrap().premiere.niveau,
        Some(Niveau::Introuvable)
    );
    parler(&mut srv, &mut a, &mut b1);
    // L'autre appareil, lui, écrit à son tour sur un coffre changé : même reprise.
    assert_eq!(b2.inscrire(&mut srv, Niveau::Trouvable), Ok(()));
    let p = b2.coffre();
    assert_eq!(
        (
            p.premiere.niveau,
            p.premiere.contacts.len(),
            p.premiere.refuses.len()
        ),
        (Some(Niveau::Trouvable), 1, 1)
    );
}

/// Conflit à chaque essai (le coffre change sans cesse ailleurs) : la décision échoue après 3
/// envois, la demande reste en attente.
#[test]
fn conflit_a_chaque_essai_la_decision_echoue_la_demande_reste() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    let (_, actions) = b.lancer_decision('a', l[0].n);
    let mut file = actions;
    let mut envois = 0;
    while b.tranchees.is_empty() {
        let x = file.remove(0);
        if matches!(x, Action::Coffre(coffres::Action::Sceller { .. })) {
            ailleurs(&b.coffre, |p| p.premiere.niveau = Some(Niveau::Introuvable));
            envois += 1;
        }
        let cx = b.cx();
        if let Some(e) = b.executer(&mut srv, x) {
            file.extend(b.m.traiter(&cx, e));
        }
    }
    let conflit = Erreur::Coffre(ErreurEcriture::Conflit);
    assert_eq!(b.tranchees.pop_first().map(|x| x.1), Some(Err(conflit)));
    assert_eq!((envois, b.contacts().len(), depots(&srv, &b)), (3, 0, 1));
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    parler(&mut srv, &mut a, &mut b);
}

/// Le coffre a changé sur un autre appareil : sans relecture, celui-ci n'en sait rien ; relu,
/// ses bloqués, ses contacts et ses conversations sont ceux du coffre.
#[test]
fn relecture_bloques_contacts_et_conversations_viennent_du_coffre() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut c = App::compte(&mut srv, "chloe");
    let mut b1 = App::compte(&mut srv, "bob");
    let mut b0 = b1.second(&mut srv);
    let mut b2 = b1.second(&mut srv);
    demander_a(&mut srv, &mut a, "bob", &mut b2);
    let l = demander_a(&mut srv, &mut c, "bob", &mut b2);
    let de = |ik: Ik| l.iter().find(|d| d.ik == ik).unwrap();
    let de_c = srv.depots[&b2.boite()].last().unwrap().clone();
    assert_eq!(b2.accepter(&mut srv, de(a.ik())), Ok(()));
    assert_eq!(b2.bloquer(&mut srv, de(c.ik())), Ok(()));
    // Le serveur rejoue la demande de C. Avant la relève, le coffre est relu : bloquée, elle
    // est jetée ; la conversation avec A est connue.
    let n = srv.n;
    srv.n += 1;
    let rejouee = (n, de_c.1.clone(), de_c.2);
    srv.depots.entry(b2.boite()).or_default().push(rejouee);
    let avec = |b: &App| b.m.conversations().unwrap().avec(&a.ik());
    for b in [&b0, &b1] {
        assert!(!avec(b) && b.m.prive().unwrap().bloques.is_empty());
    }
    let n = srv.journal.len();
    let reste = (b0.relever(&mut srv), depots(&srv, &b0));
    assert_eq!(reste, (Ok(Vec::new()), 0));
    assert_eq!(srv.journal[n], "lecture");
    assert!(avec(&b0) && b0.m.prive().unwrap().bloques == [c.ik()]);
    // Relecture demandée par l'app : de même.
    let n = srv.journal.len();
    assert_eq!(b1.relire(&mut srv), Ok(()));
    assert_eq!(srv.journal[n..], ["lecture"]);
    assert_eq!(b1.vu, b1.coffre.borrow().0);
    let p = b1.m.prive().unwrap();
    assert_eq!(
        (&p.bloques[..], p.premiere.contacts.len()),
        (&[c.ik()][..], 1)
    );
    assert!(avec(&b1));
    // Une relecture sans changement ne dérange rien.
    assert_eq!(b1.relire(&mut srv), Ok(()));
    assert!(avec(&b1));
    parler(&mut srv, &mut a, &mut b2);
}

/// La boîte de la conversation disparaît du serveur sans annonce de fermeture (purge) : chez B,
/// « Conversation terminée », `S_conv` retiré du coffre, aucune mention « Tu as été bloqué » ; le
/// contact reste au coffre.
#[test]
fn boite_disparue_sans_annonce_conversation_terminee_aucune_mention_au_coffre() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    lier(&mut srv, &mut a, &mut b);
    srv.boites.clear();
    let b = b.recharger_inscrit(&mut srv);
    assert_eq!(b.terminees, [a.ik()]);
    let p = b.coffre();
    assert!(
        p.premiere.bloque_par.is_empty()
            && p.bloques.is_empty()
            && p.premiere.conversations.is_empty()
    );
    assert_eq!(b.contacts().len(), 1);
    assert!(b.disque.is_empty());
    assert!(!b.m.conversations().unwrap().avec(&a.ik()));
    assert!(b.m.prive().unwrap().premiere.bloque_par.is_empty());
}

/// A bloque son contact B. Chez A : B aux bloqués du coffre, contact et `S_conv` retirés.
/// Chez B : mention « Tu as été bloqué » au coffre (`bloque_par`), `S_conv` retiré, le contact
/// reste sous la mention ; l'app rouverte et un autre appareil la relisent.
#[test]
fn blocage_d_un_contact_bloques_au_coffre_mention_gardee_chez_l_autre() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    lier(&mut srv, &mut a, &mut b);
    // Contact écrit à l'acceptation vue chez A : au jour du serveur.
    assert_eq!(a.contacts(), [(b.ik(), "bob".to_owned(), false, JOUR)]);
    assert_eq!(bloquer_contact(&mut srv, &mut a, b.ik()), Ok(()));
    echanger(&mut srv, &mut [&mut a, &mut b]);
    assert_eq!(a.fermetures, 1);
    let p = a.coffre();
    assert_eq!(p.bloques, [b.ik()]);
    assert!(
        p.premiere.contacts.is_empty()
            && p.premiere.conversations.is_empty()
            && p.premiere.bloque_par.is_empty()
    );
    let p = b.coffre();
    assert_eq!(p.premiere.bloque_par, [a.ik()]);
    assert!(p.premiere.conversations.is_empty() && p.bloques.is_empty());
    assert_eq!(b.contacts().len(), 1);
    assert!(a.disque.is_empty() && b.disque.is_empty());
    assert_eq!(b.m.prive().unwrap().premiere.bloque_par, [a.ik()]);
    // Plus de conversation, d'un côté comme de l'autre.
    for (x, ik) in [(&a, b.ik()), (&b, a.ik())] {
        assert!(!x.m.conversations().unwrap().avec(&ik));
    }
    let b = b.recharger_inscrit(&mut srv);
    assert_eq!(b.m.prive().unwrap().premiere.bloque_par, [a.ik()]);
    let b2 = b.second(&mut srv);
    assert_eq!(b2.m.prive().unwrap().premiere.bloque_par, [a.ik()]);
    // Une demande de B, bloqué (discussion quittée), est jetée chez A sans être montrée.
    let sans = Rc::new(RefCell::new(b.coffre.borrow().clone()));
    ailleurs(&sans, |p| {
        p.premiere.contacts.clear();
        p.premiere.bloque_par.clear();
        p.interdits.clear();
    });
    let mut b3 = App::page("bob", sans, None);
    b3.t = b.t;
    assert_eq!(b3.trouvable(&mut srv), Ok(()));
    let f = b3.fiche(&mut srv, "alice");
    assert_eq!(b3.demander(&mut srv, &f, "encore"), Ok(()));
    assert_eq!((a.relever(&mut srv), depots(&srv, &a)), (Ok(Vec::new()), 0));
}

/// Contact accepté sur un autre appareil du compte : le coffre est relu avant tout envoi, la
/// demande vers lui est refusée, rien n'est dépensé ni déposé.
#[test]
fn demande_vers_un_contact_accepte_sur_un_autre_appareil_refusee_apres_relecture() {
    let mut srv = Serveur::nouveau();
    let mut b = App::compte(&mut srv, "bob");
    let mut a1 = App::compte(&mut srv, "alice");
    let mut a2 = a1.second(&mut srv);
    lier(&mut srv, &mut b, &mut a2);
    let f = a1.fiche(&mut srv, "bob");
    let (n, depenses) = (srv.journal.len(), srv.depenses.len());
    assert_eq!(a1.demander(&mut srv, &f, "x"), Err(Erreur::DejaDemande));
    assert_eq!(srv.journal[n..], ["lecture"]);
    assert_eq!((depots(&srv, &b), srv.depenses.len()), (0, depenses));
    assert_eq!(a1.trouvable(&mut srv), Ok(()));
}

/// Refusée deux fois : une seule entrée aux refusés ; acceptée ensuite : retirée des refusés.
#[test]
fn refusee_deux_fois_une_seule_entree_acceptee_ensuite_retiree_des_refuses() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    for _ in 0..2 {
        let l = demander_a(&mut srv, &mut a, "bob", &mut b);
        assert_eq!(b.refuser(&mut srv, &l[0]), Ok(()));
        assert_eq!(b.coffre().premiere.refuses, [a.ik()]);
        a = a.recharger_inscrit(&mut srv);
    }
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    assert!(b.coffre().premiere.refuses.is_empty() && b.contacts().len() == 1);
    parler(&mut srv, &mut a, &mut b);
}

/// Demande ratée alors qu'un autre appareil a posé son propre `S_conv` pour ce compte : le
/// coffre est relu, le retrait ne touche pas celui de l'autre.
#[test]
fn demande_ratee_le_s_conv_pose_par_un_autre_appareil_reste_au_coffre() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b = App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    srv.depots_refuses = vec![(403, "refuse")];
    // Deuxième envoi du coffre de cette demande : le retrait.
    a.ailleurs_au = Some((2, |p| {
        p.premiere.conversations[0].s_conv = Zeroizing::new([9; 32])
    }));
    let e = Erreur::Conversations(conversations::Erreur::Refuse);
    assert_eq!(a.demander(&mut srv, &f, ""), Err(e));
    assert_eq!(a.conversations(), [(b.ik(), [9; 32])]);
}

/// Deux appareils d'un compte neuf s'inscrivent en même temps : identité, boîte et QR écrits
/// les premiers restent ; l'autre les reprend, avec l'identité d'appareil du coffre.
#[test]
fn deux_appareils_s_inscrivent_en_meme_temps_une_seule_identite() {
    let mut srv = Serveur::nouveau();
    let mut a1 = App::neuve("alice");
    let mut a2 = a1.autre_appareil();
    a1.retenir_coffre = true;
    let (d, actions) = a1.lancer(Niveau::Trouvable);
    a1.derouler(&mut srv, actions);
    assert_eq!(a2.trouvable(&mut srv), Ok(()));
    let secrets = |a: &App| {
        let p = a.coffre();
        (p.premiere.identite, p.premiere.boite, p.premiere.qr)
    };
    let avant = secrets(&a2);
    a1.lacher(&mut srv);
    assert_eq!(a1.resultats.remove(&d), Some(Ok(())));
    assert!(secrets(&a1) == avant);
    assert_eq!(srv.fiches["alice"].ik, a1.ik());
    assert_eq!(a1.cle_appareil(), a2.cle_appareil());
}

/// Clé neuve acceptée par le serveur, mais le trousseau a changé ailleurs avant que l'entrée
/// soit gardée : l'entrée est gardée, le trousseau de l'autre appareil reste tel quel (il
/// n'est pas remplacé par le nôtre marqué publié).
#[test]
fn entree_gardee_le_trousseau_change_ailleurs_reste() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    srv.maintenant += 7 * JOUR_MS;
    a.t += 7 * JOUR_MS;
    // Deuxième envoi du coffre de cette inscription (après le trousseau tourné) : l'entrée.
    a.ailleurs_au = Some((2, |p| {
        p.premiere.demandes = Some(Trousseau::nouveau(&[9; 32], JOUR).exporter())
    }));
    let n = srv.journal.len();
    assert_eq!(a.trouvable(&mut srv), Ok(()));
    assert_eq!(
        srv.journal[n..],
        [
            "coffre",
            ENTREE,
            "coffre",
            "lecture",
            "coffre",
            CLES_JETONS,
            JETONS
        ]
    );
    let p = a.coffre();
    assert!(p.premiere.entree.is_some());
    assert!(p.premiere.demandes == Some(Trousseau::nouveau(&[9; 32], JOUR).exporter()));
}

/// La mention tombe sur un coffre changé par un autre appareil : relu, rejouée, gardée.
#[test]
fn mention_gardee_malgre_un_conflit_avec_un_autre_appareil() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    lier(&mut srv, &mut a, &mut b);
    ailleurs(&b.coffre, |p| p.premiere.niveau = Some(Niveau::Introuvable));
    assert_eq!(bloquer_contact(&mut srv, &mut a, b.ik()), Ok(()));
    let n = srv.journal.len();
    echanger(&mut srv, &mut [&mut a, &mut b]);
    assert_eq!(srv.journal[n..], ["coffre", "lecture", "coffre"]);
    let p = b.coffre();
    assert_eq!(
        (&p.premiere.bloque_par[..], p.premiere.niveau),
        (&[a.ik()][..], Some(Niveau::Introuvable))
    );
    assert!(p.premiere.conversations.is_empty() && b.disque.is_empty());
}

/// Le serveur a rendu un vieux coffre : jamais lu ; celui d'ici est remis, par la relecture comme par
/// une décision. App rouverte sans copie gardée : refusé, rien n'est lu ni publié.
#[test]
fn serveur_revenu_a_un_vieux_coffre_celui_d_ici_est_remis() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let vieux = b.coffre.borrow().clone();
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    assert_eq!(b.inscrire(&mut srv, Niveau::Introuvable), Ok(()));
    let (courant, vu) = (b.coffre.borrow().clone(), b.vu);
    assert!(vieux.0 < vu && vu == courant.0);
    *b.coffre.borrow_mut() = vieux.clone();
    assert_eq!(b.relire(&mut srv), Ok(()));
    assert_eq!(*b.coffre.borrow(), (vu + 1, courant.1.clone()));
    // Décision : le conflit annonce le vieux numéro ; réécrite aussitôt, sans relecture.
    *b.coffre.borrow_mut() = vieux.clone();
    let n = srv.journal.len();
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    assert_eq!(srv.journal[n..n + 2], ["coffre", "coffre"]);
    assert_eq!(b.coffre().premiere.niveau, Some(Niveau::Introuvable));
    assert_eq!(b.contacts().len(), 1);
    parler(&mut srv, &mut a, &mut b);
    // App rouverte sans copie face au vieux coffre.
    let courant = b.coffre.replace(vieux);
    let mut b = b.rouvrir();
    let n = srv.journal.len();
    assert_eq!(b.trouvable(&mut srv), Err(RECULE));
    assert_eq!(srv.journal[n..], ["lecture"]);
    assert!(b.m.prive().is_none());
    // Le bon coffre revenu : tout reprend.
    *b.coffre.borrow_mut() = courant;
    assert_eq!(b.inscrire(&mut srv, Niveau::Introuvable), Ok(()));
    parler(&mut srv, &mut a, &mut b);
}

/// Les pass du coffre et le mois de la clé vérifiée traversent tels quels chaque réécriture.
#[test]
fn pass_et_mois_de_la_cle_gardes_tels_quels_a_chaque_reecriture() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let coffre = coffre_neuf();
    let pass = r#"{"id":"pass", "futur":[1,{"x":null}],"lien":"https://x/#s"}"#;
    ailleurs(&coffre, |p| {
        p.pass = Liste::nouvelle(vec![Zeroizing::new(pass.to_owned())]).unwrap();
        p.cle_verifiee = Some("2026-12".to_owned());
    });
    let hors = |p: &Prive| {
        let l: Vec<_> = p.pass.entrees().map(str::to_owned).collect();
        (l, p.cle_verifiee.clone())
    };
    let mut b = App::page("bob", coffre, None);
    let avant = hors(&b.coffre());
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    lier(&mut srv, &mut a, &mut b);
    assert_eq!(bloquer_contact(&mut srv, &mut b, a.ik()), Ok(()));
    assert!(b.coffre.borrow().0 > 5);
    assert_eq!(hors(&b.coffre()), avant);
    assert_eq!(avant.0, [pass]);
}

// ------------------------------------------------------------ numéro, QR, identité

/// Réponses que la machine se donne elle-même, envoyées par l'app pour tout numéro plausible.
fn forger(a: &mut App) {
    use conversations::Evenement as C;
    let coffre = Vec::new();
    let mut faux = vec![C::CoffreChange {
        coffre,
        canaux: Vec::new(),
    }];
    for n in 0..400 {
        for d in [n, (1 << 63) | n] {
            let jeton = Some(vec![1; 32]);
            faux.push(C::CoffreEcrit {
                ecriture: d,
                resultat: Ok(()),
            });
            faux.push(C::BlocagesRanges {
                ecriture: d,
                ok: true,
            });
            faux.push(C::Jeton { demande: d, jeton });
            faux.push(C::DemandeDeposee {
                demande: d,
                issue: conversations::Depot::Refus,
            });
        }
    }
    for e in faux {
        assert!(a.envoyer(Evenement::Conversations(e)).is_empty());
    }
}

/// Blocages gardés dans l'enregistrement de l'appareil.
fn blocages_gardes(a: &App) -> usize {
    a.etat()["blocages"].as_array().map_or(0, Vec::len)
}

/// Comme `derouler`, de faux événements internes glissés avant chaque événement.
fn derouler_avec_faux(srv: &mut Serveur, a: &mut App, actions: Vec<Action>) {
    let mut file: std::collections::VecDeque<Action> = actions.into();
    while let Some(x) = file.pop_front() {
        forger(a);
        if let Some(e) = a.executer(srv, x) {
            file.extend(a.envoyer(e));
        }
        if file.is_empty() {
            for e in a.courrier(srv) {
                file.extend(a.envoyer(e));
            }
        }
    }
}

/// `CoffreEcrit`, `CoffreChange`, `Jeton`, `BlocagesRanges` et `DemandeDeposee` venus de l'app
/// sont refusés, à chaque pas d'une demande puis d'un blocage : rien ne part, rien n'est cru
/// écrit ni déposé.
#[test]
fn evenements_internes_envoyes_par_l_app_refuses() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    let (d, actions) = a.lancer_demande(&f, "x");
    derouler_avec_faux(&mut srv, &mut a, actions);
    assert_eq!(a.demandees.remove(&d), Some(Ok(())));
    let m = a.m.conversations().unwrap();
    assert_eq!(
        m.sortante(&b.ik()),
        Some(conversations::Sortante::EnAttente)
    );
    let l = b.relever(&mut srv).unwrap();
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    parler(&mut srv, &mut a, &mut b);
    a.demande += 1;
    let d = a.demande;
    let e = conversations::Evenement::Bloquer {
        demande: d,
        ik: b.ik(),
        nom: String::new(),
    };
    let actions = a.envoyer(Evenement::Conversations(e));
    derouler_avec_faux(&mut srv, &mut a, actions);
    assert_eq!(a.conv_reponses.remove(&d), Some(Ok(())));
    let p = a.coffre();
    assert_eq!(p.bloques, [b.ik()]);
    assert!(p.premiere.conversations.is_empty() && a.disque.is_empty());
    assert_eq!(blocages_gardes(&a), 0);
}

/// Coffre hors ligne quand on bloque, quand on est bloqué : l'app rouverte rejoue les deux ;
/// le retour du réseau aussi, sans la rouvrir.
#[test]
fn blocage_et_mention_hors_ligne_rejoues_a_l_ouverture_et_au_retour_du_reseau() {
    for rouvrir in [true, false] {
        let mut srv = Serveur::nouveau();
        let mut a = App::compte(&mut srv, "alice");
        let mut b = App::compte(&mut srv, "bob");
        lier(&mut srv, &mut a, &mut b);
        a.coffre_coupe = Some(Echec::HorsLigne);
        b.coffre_coupe = Some(Echec::HorsLigne);
        let e = Err(conversations::Erreur::Coffre);
        assert_eq!(bloquer_contact(&mut srv, &mut a, b.ik()), e);
        echanger(&mut srv, &mut [&mut a, &mut b]);
        for x in [&a, &b] {
            let p = x.coffre();
            assert!(p.bloques.is_empty() && p.premiere.bloque_par.is_empty());
            assert_eq!((p.premiere.conversations.len(), x.disque.len()), (1, 1));
        }
        assert_eq!(blocages_gardes(&a), 1);
        a.coffre_coupe = None;
        b.coffre_coupe = None;
        if rouvrir {
            a = a.recharger_inscrit(&mut srv);
            b = b.recharger_inscrit(&mut srv);
        } else {
            for x in [&mut a, &mut b] {
                let e = conversations::Evenement::ReseauRevenu;
                let actions = x.envoyer(Evenement::Conversations(e));
                x.derouler(&mut srv, actions);
            }
        }
        echanger(&mut srv, &mut [&mut a, &mut b]);
        let p = a.coffre();
        assert_eq!(p.bloques, [b.ik()]);
        // Le nom affiché donné au blocage ne survit pas à l'arrêt de l'app.
        let nom = if rouvrir { "" } else { "Nom affiché" };
        assert_eq!(p.bloques_infos, [info(b.ik(), "bob", nom)]);
        assert!(
            p.premiere.contacts.is_empty()
                && p.premiere.conversations.is_empty()
                && a.disque.is_empty()
        );
        assert_eq!(blocages_gardes(&a), 0);
        let p = b.coffre();
        assert_eq!(p.premiere.bloque_par, [a.ik()]);
        assert!(p.premiere.conversations.is_empty() && b.disque.is_empty());
    }
}

/// Retour au premier plan : le coffre privé est relu sans que l'app le demande, les
/// conversations suivent ; avant l'inscription, rien n'est lu.
#[test]
fn premier_plan_le_coffre_est_relu() {
    let mut srv = Serveur::nouveau();
    let mut b = App::compte(&mut srv, "bob");
    let mut a1 = App::compte(&mut srv, "alice");
    let mut a2 = a1.second(&mut srv);
    lier(&mut srv, &mut b, &mut a2);
    let avec = |a: &App| a.m.conversations().unwrap().avec(&b.ik());
    assert!(!avec(&a1));
    let premier_plan = |a: &mut App, srv: &mut Serveur| {
        let n = srv.journal.len();
        let e = conversations::Evenement::PremierPlan;
        let actions = a.envoyer(Evenement::Conversations(e));
        a.derouler(srv, actions);
        srv.journal[n..].iter().filter(|x| *x == "lecture").count()
    };
    assert_eq!(premier_plan(&mut a1, &mut srv), 1);
    assert!(avec(&a1) && a1.relus.is_empty());
    assert_eq!(a1.vu, a1.coffre.borrow().0);
    let mut a3 = a1.rouvrir();
    assert_eq!(premier_plan(&mut a3, &mut srv), 0);
}

/// Relève : coffre relu d'abord ; s'il ne se lit pas (hors ligne, session expirée), la relève échoue
/// sans lire la boîte de demandes.
#[test]
fn releve_coffre_illisible_la_boite_de_demandes_n_est_pas_lue() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    assert_eq!(a.demander(&mut srv, &f, "x"), Ok(()));
    for e in [Echec::HorsLigne, Echec::Session] {
        b.coffre_coupe = Some(e);
        let n = srv.journal.len();
        let erreur = Erreur::Coffre(ErreurEcriture::Echec(e));
        assert_eq!(b.relever(&mut srv), Err(erreur));
        assert_eq!(srv.journal[n..], ["lecture"]);
    }
    b.coffre_coupe = None;
    let n = srv.journal.len();
    let l = b.relever(&mut srv).unwrap();
    assert_eq!((l.len(), srv.journal[n].as_str()), (1, "lecture"));
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    parler(&mut srv, &mut a, &mut b);
}

// ------------------------------------------------------------ blocage : débloquer, quitter

const REFUSEE: Erreur = Erreur::Coffre(ErreurEcriture::Refusee);

/// App modifiée, rouverte : elle ne se retient plus d'écrire à qui l'a bloquée.
fn sans_interdit(srv: &mut Serveur, a: App) -> App {
    ailleurs(&a.coffre, |p| p.interdits.clear());
    a.recharger_inscrit(srv)
}

/// `a` et `b` contacts, puis `a` bloque `b` : `b` a la mention.
fn bloques(srv: &mut Serveur) -> (App, App) {
    let mut a = App::compte(srv, "alice");
    let mut b = App::compte(srv, "bob");
    lier(srv, &mut a, &mut b);
    assert_eq!(bloquer_contact(srv, &mut a, b.ik()), Ok(()));
    echanger(srv, &mut [&mut a, &mut b]);
    assert_eq!(b.coffre().premiere.bloque_par, [a.ik()]);
    (a, b)
}

/// « Tu as été bloqué » : aucune demande vers ce compte, rien n'est lu, dépensé ni déposé ;
/// l'app rouverte et un autre appareil du compte le refusent de même.
#[test]
fn demande_vers_un_compte_qui_nous_a_bloques_refusee_sans_rien_envoyer() {
    let mut srv = Serveur::nouveau();
    let (a, b) = bloques(&mut srv);
    let mut b = b.recharger_inscrit(&mut srv);
    let f = b.fiche(&mut srv, "alice");
    let (n, depenses) = (srv.journal.len(), srv.depenses.len());
    assert_eq!(b.demander(&mut srv, &f, "x"), Err(Erreur::BloquePar));
    assert_eq!((srv.journal.len(), srv.depenses.len()), (n, depenses));
    assert_eq!(depots(&srv, &a), 0);
    // Appareil qui ne le sait pas encore (coffre d'avant) : il l'apprend en relisant le coffre.
    let mut b2 = b.autre_appareil();
    let avant = b.coffre.borrow().clone();
    ailleurs(&b.coffre, |p| {
        p.premiere.bloque_par.clear();
        p.interdits.clear();
    });
    assert_eq!(b2.trouvable(&mut srv), Ok(()));
    ailleurs(&b.coffre, |p| {
        p.premiere.bloque_par = Prive::de_json(&avant.1).unwrap().premiere.bloque_par
    });
    let f = b2.fiche(&mut srv, "alice");
    let n = srv.journal.len();
    assert_eq!(b2.demander(&mut srv, &f, "x"), Err(Erreur::BloquePar));
    assert_eq!(srv.journal[n..], ["lecture"]);
    assert_eq!(depots(&srv, &a), 0);
}

/// Quitter la discussion où l'on a été bloqué : mention et contact quittent le coffre, les
/// autres contacts restent ; plus aucune demande ne part, même débloqué, jusqu'à
/// ce que l'autre écrive le premier (identités §5.1).
#[test]
fn quitter_la_discussion_ou_l_on_a_ete_bloque_mention_et_contact_retires() {
    let mut srv = Serveur::nouveau();
    let (mut a, mut b) = bloques(&mut srv);
    let mut c = App::compte(&mut srv, "chloe");
    lier(&mut srv, &mut c, &mut b);
    // Sans mention : refusé, rien n'est écrit.
    let n = srv.journal.len();
    assert_eq!(b.quitter(&mut srv, c.ik()), Err(REFUSEE));
    assert_eq!(srv.journal.len(), n);
    assert_eq!(b.contacts().len(), 2);
    let n = srv.journal.len();
    assert_eq!(b.quitter(&mut srv, a.ik()), Ok(()));
    assert_eq!(srv.journal[n..], ["coffre"]);
    let p = b.coffre();
    assert!(p.premiere.bloque_par.is_empty() && p.bloques.is_empty());
    assert_eq!(b.contacts(), [(c.ik(), "chloe".to_owned(), false, JOUR)]);
    assert!(b.m.prive().unwrap().premiere.bloque_par.is_empty());
    assert_eq!(b.quitter(&mut srv, a.ik()), Err(REFUSEE));
    parler(&mut srv, &mut c, &mut b);
    // Débloqué, B n'écrit toujours pas : c'est à A de revenir vers lui.
    let mut b = b.recharger_inscrit(&mut srv);
    assert_eq!(a.debloquer(&mut srv, b.ik()), Ok(()));
    let f = b.fiche(&mut srv, "alice");
    assert_eq!(b.demander(&mut srv, &f, "encore"), Err(Erreur::BloquePar));
    assert_eq!(depots(&srv, &a), 0);
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    assert!(b.coffre().interdits.is_empty());
    parler(&mut srv, &mut a, &mut b);
}

/// Discussion déjà quittée sur un autre appareil pendant qu'on la quitte ici : le coffre est
/// relu, rien n'est écrit par-dessus.
#[test]
fn quitter_deja_fait_sur_un_autre_appareil_refuse_apres_relecture() {
    let mut srv = Serveur::nouveau();
    let (a, mut b) = bloques(&mut srv);
    b.ailleurs_au = Some((1, |p| {
        p.premiere.bloque_par.clear();
        p.premiere.contacts.clear();
        p.premiere.niveau = Some(Niveau::Introuvable);
    }));
    let n = srv.journal.len();
    assert_eq!(b.quitter(&mut srv, a.ik()), Err(REFUSEE));
    assert_eq!(srv.journal[n..], ["coffre", "lecture"]);
    assert_eq!(b.coffre().premiere.niveau, Some(Niveau::Introuvable));
}

/// « Débloquer » : la personne quitte les bloqués ; ni le contact ni la conversation ne
/// reviennent ; une demande venue d'elle est montrée comme une première demande.
#[test]
fn debloquer_rien_ne_revient_sa_demande_est_montree() {
    let mut srv = Serveur::nouveau();
    let (mut a, mut b) = bloques(&mut srv);
    assert_eq!(b.quitter(&mut srv, a.ik()), Ok(()));
    let n = srv.journal.len();
    assert_eq!(a.debloquer(&mut srv, b.ik()), Ok(()));
    assert_eq!(srv.journal[n..], ["coffre"]);
    let p = a.coffre();
    assert!(
        p.bloques.is_empty()
            && p.premiere.contacts.is_empty()
            && p.premiere.conversations.is_empty()
    );
    assert!(a.disque.is_empty() && !a.m.conversations().unwrap().avec(&b.ik()));
    // Plus bloquée : refusé, rien n'est écrit.
    let n = srv.journal.len();
    assert_eq!(a.debloquer(&mut srv, b.ik()), Err(REFUSEE));
    assert_eq!(srv.journal.len(), n);
    let mut b = sans_interdit(&mut srv, b);
    let l = demander_a(&mut srv, &mut b, "alice", &mut a);
    assert_eq!((l.len(), l[0].sorte), (1, Decision::Nouvelle));
    assert_eq!(a.accepter(&mut srv, &l[0]), Ok(()));
    parler(&mut srv, &mut b, &mut a);
}

/// Demande bloquée (jamais contact), puis débloquée : la suivante est montrée.
#[test]
fn demande_bloquee_puis_debloquee_la_suivante_est_montree() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let l = demander_a(&mut srv, &mut b, "alice", &mut a);
    assert_eq!(a.bloquer(&mut srv, &l[0]), Ok(()));
    let mut b = b.recharger_inscrit(&mut srv);
    assert_eq!(b.quitter(&mut srv, a.ik()), Ok(()));
    let mut b = sans_interdit(&mut srv, b);
    assert_eq!(demander_a(&mut srv, &mut b, "alice", &mut a), []);
    assert_eq!(a.debloquer(&mut srv, b.ik()), Ok(()));
    let mut b = b.recharger_inscrit(&mut srv);
    let l = demander_a(&mut srv, &mut b, "alice", &mut a);
    assert_eq!(l[0].sorte, Decision::Nouvelle);
}

/// Entrée de la page « Personnes bloquées », au jour du serveur.
fn info(ik: Ik, pseudo: &str, nom: &str) -> Bloque {
    Bloque {
        ik,
        pseudo: pseudo.into(),
        nom: nom.into(),
        depuis: JOUR,
    }
}

/// Page « Personnes bloquées » : pseudo du contact (ou de la demande), nom affiché donné par
/// l'app et jour du serveur écrits au blocage, retirés au déblocage ; champ absent s'il est vide.
#[test]
fn bloques_infos_ecrites_au_blocage_retirees_au_deblocage() {
    let mut srv = Serveur::nouveau();
    let (mut a, b) = bloques(&mut srv);
    let bob = info(b.ik(), "bob", "Nom affiché");
    assert_eq!(a.coffre().bloques_infos, std::slice::from_ref(&bob));
    let mut c = App::compte(&mut srv, "chloe");
    let l = demander_a(&mut srv, &mut c, "alice", &mut a);
    assert_eq!(a.bloquer(&mut srv, &l[0]), Ok(()));
    let chloe = info(c.ik(), "chloe", "");
    assert_eq!(a.coffre().bloques_infos, [bob, chloe.clone()]);
    assert_eq!(a.debloquer(&mut srv, b.ik()), Ok(()));
    assert_eq!(a.coffre().bloques_infos, [chloe]);
    assert_eq!(a.debloquer(&mut srv, c.ik()), Ok(()));
    assert!(!contient(&a.coffre.borrow().1, b"bloques"));
}

/// Déjà bloqué sur un autre appareil pendant qu'on bloque ici : une seule entrée, la première.
#[test]
fn bloques_infos_deja_ecrites_ailleurs_gardees() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    lier(&mut srv, &mut a, &mut b);
    a.ailleurs_au = Some((1, |p| {
        let ik = *p.premiere.contacts[0].ik();
        p.bloques.push(ik);
        p.bloques_infos.push(Bloque {
            ik,
            pseudo: "bob".into(),
            nom: "Ailleurs".into(),
            depuis: 1,
        });
    }));
    assert_eq!(bloquer_contact(&mut srv, &mut a, b.ik()), Ok(()));
    let p = a.coffre();
    assert_eq!((p.bloques.len(), p.premiere.contacts.len()), (1, 0));
    let [x] = &p.bloques_infos[..] else {
        panic!("une entrée attendue");
    };
    assert_eq!((x.nom.as_str(), x.depuis), ("Ailleurs", 1));
}

/// Débloqué, celui qui bloquait redemande : chez l'autre, qui garde la mention et l'ancien
/// contact, la demande est montrée comme une première ; acceptée, la mention s'en va et le
/// contact est remplacé ; bloquée, mention et ancien contact s'en vont aussi.
#[test]
fn demande_de_qui_nous_a_bloques_montree_comme_une_premiere() {
    for accepter in [true, false] {
        let mut srv = Serveur::nouveau();
        let (mut a, mut b) = bloques(&mut srv);
        assert_eq!(a.debloquer(&mut srv, b.ik()), Ok(()));
        let mut a = a.recharger_inscrit(&mut srv);
        let l = demander_a(&mut srv, &mut a, "bob", &mut b);
        assert_eq!((l.len(), l[0].sorte), (1, Decision::Nouvelle));
        assert_eq!(
            (b.coffre().premiere.bloque_par, b.contacts().len()),
            (vec![a.ik()], 1)
        );
        if accepter {
            assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
            let p = b.coffre();
            assert!(p.premiere.bloque_par.is_empty() && p.bloques.is_empty());
            assert_eq!(b.contacts(), [(a.ik(), "alice".to_owned(), false, JOUR)]);
            assert_eq!(p.premiere.conversations.len(), 1);
            parler(&mut srv, &mut a, &mut b);
        } else {
            assert_eq!(b.bloquer(&mut srv, &l[0]), Ok(()));
            let p = b.coffre();
            assert!(p.premiere.bloque_par.is_empty() && p.premiere.contacts.is_empty());
            assert_eq!(p.bloques_infos, [info(a.ik(), "alice", "")]);
        }
    }
}

/// Compte bloqué d'ici : aucune demande vers lui (« débloque d'abord »), rien n'est lu, dépensé
/// ni déposé ; un appareil qui l'apprend en relisant le coffre refuse de même ; débloqué, la
/// demande part.
#[test]
fn demande_vers_un_compte_bloque_refusee_jusqu_au_deblocage() {
    let mut srv = Serveur::nouveau();
    let (a, b) = bloques(&mut srv);
    let mut a = a.recharger_inscrit(&mut srv);
    let f = a.fiche(&mut srv, "bob");
    let (n, depenses) = (srv.journal.len(), srv.depenses.len());
    assert_eq!(a.demander(&mut srv, &f, "x"), Err(Erreur::Bloque));
    assert_eq!((srv.journal.len(), srv.depenses.len()), (n, depenses));
    let mut a2 = a.autre_appareil();
    let avant = a.coffre.borrow().clone();
    ailleurs(&a.coffre, |p| p.bloques.clear());
    assert_eq!(a2.trouvable(&mut srv), Ok(()));
    ailleurs(&a.coffre, |p| {
        p.bloques = Prive::de_json(&avant.1).unwrap().bloques
    });
    let f = a2.fiche(&mut srv, "bob");
    let n = srv.journal.len();
    assert_eq!(a2.demander(&mut srv, &f, "x"), Err(Erreur::Bloque));
    assert_eq!(srv.journal[n..], ["lecture"]);
    assert_eq!(depots(&srv, &b), 0);
    assert_eq!(a2.debloquer(&mut srv, b.ik()), Ok(()));
    assert_eq!(a2.demander(&mut srv, &f, "x"), Ok(()));
    assert_eq!(depots(&srv, &b), 1);
}

/// Machine fermée : ni déblocage ni départ.
#[test]
fn debloquer_et_quitter_machine_fermee() {
    let mut srv = Serveur::nouveau();
    let (mut a, mut b) = bloques(&mut srv);
    for x in [&mut a, &mut b] {
        let cx = x.cx();
        x.m.traiter(&cx, Evenement::Fermer);
    }
    let n = srv.journal.len();
    assert_eq!(a.debloquer(&mut srv, b.ik()), Err(Erreur::Ferme));
    assert_eq!(b.quitter(&mut srv, a.ik()), Err(Erreur::Ferme));
    assert_eq!(srv.journal.len(), n);
}

/// Compte aux trois contacts, sans rien échanger avec eux : ses catégories ne regardent que lui.
fn aux_trois_contacts(srv: &mut Serveur) -> App {
    let a = App::compte(srv, "alice");
    ailleurs(&a.coffre, |p| {
        for n in [1, 2, 3] {
            let c = coffres::Contact::nouveau([n; 32], format!("c{n}"), false, 1);
            p.premiere.contacts.push(c);
        }
    });
    a.recharger_inscrit(srv)
}

#[test]
fn categories_creer_modifier_deplacer_supprimer_et_remettre() {
    use GesteCategorie as G;
    let mut srv = Serveur::nouveau();
    let mut a = aux_trois_contacts(&mut srv);
    let n = srv.journal.len();
    let travail = a
        .classer(&mut srv, " 💼  Travail ", &[[1; 32], [9; 32]])
        .unwrap();
    assert_eq!(srv.journal[n..], ["coffre"], "rien d'autre au serveur");
    let autos = [(String::new(), vec![]), (String::new(), vec![])];
    // Un inconnu n'y entre pas.
    let l = [&autos[..], &[("💼 Travail".into(), vec![[1; 32]])]].concat();
    assert_eq!(a.categories(), l);

    let modifier = |id, nom: Option<&str>, ajoutes: &[Ik], retires: &[Ik]| G::Modifier {
        id,
        nom: nom.map(str::to_owned),
        icone: None,
        couleur: None,
        ajoutes: ajoutes.to_vec(),
        retires: retires.to_vec(),
    };
    let g = modifier(
        travail,
        Some("Bureau"),
        &[[1; 32], [2; 32], [3; 32], [2; 32]],
        &[[1; 32]],
    );
    assert_eq!(a.categorie(&mut srv, g), Ok(()));
    let g = modifier(Categorie::GROUPES, Some("Équipes"), &[[1; 32]], &[]);
    assert_eq!(a.categorie(&mut srv, g), Ok(()));
    let (id, rang) = (travail, 0);
    assert_eq!(a.categorie(&mut srv, G::Deplacer { id, rang }), Ok(()));
    let bureau = ("Bureau".to_owned(), vec![[2; 32], [3; 32]]);
    let equipes = ("Équipes".to_owned(), vec![]);
    let l = [bureau.clone(), autos[0].clone(), equipes.clone()];
    assert_eq!(a.categories(), l);
    let rang = usize::MAX;
    assert_eq!(a.categorie(&mut srv, G::Deplacer { id, rang }), Ok(()));
    assert_eq!(a.categories(), [autos[0].clone(), equipes, bureau.clone()]);

    // « Annuler » : la même, à sa place.
    let avant = a.categories();
    let categorie = a.coffre().categories(None)[1].clone();
    let id = categorie.id;
    assert_eq!(a.categorie(&mut srv, G::Supprimer { id }), Ok(()));
    assert_eq!(a.categories(), [autos[0].clone(), bureau]);
    assert_eq!(a.categorie(&mut srv, G::Supprimer { id }), Ok(()));
    let remettre = || G::Poser {
        categorie: categorie.clone(),
        rang: 1,
    };
    assert_eq!(a.categorie(&mut srv, remettre()), Ok(()));
    assert_eq!(a.categorie(&mut srv, remettre()), Ok(()));
    assert_eq!(a.categories(), avant);
    // Le nouveau téléphone les retrouve.
    let b = App::page("alice", a.coffre.clone(), None);
    assert_eq!(b.coffre().categories(None), a.coffre().categories(None));
}

#[test]
fn categories_refusees_sans_rien_ecrire() {
    use GesteCategorie as G;
    let mut srv = Serveur::nouveau();
    let mut a = aux_trois_contacts(&mut srv);
    let long = "é".repeat(20);
    let premiere = a.classer(&mut srv, &long, &[[1; 32]]).unwrap();
    a.classer(&mut srv, "👩‍❤️‍👩 dix-huit lettres", &[]).unwrap();
    while a.categories().len() < CATEGORIES_MAX {
        a.classer(&mut srv, "x", &[]).unwrap();
    }
    let n = srv.journal.len();
    assert_eq!(a.classer(&mut srv, "de trop", &[]), Err(REFUSEE));
    let id = premiere;
    let nom = |id, nom: &str| G::Modifier {
        id,
        nom: Some(nom.into()),
        icone: None,
        couleur: None,
        ajoutes: vec![],
        retires: vec![],
    };
    let code = |icone, couleur| G::Modifier {
        id,
        nom: None,
        icone,
        couleur,
        ajoutes: vec![],
        retires: vec![],
    };
    for g in [
        nom(id, ""),
        nom(id, " \u{200D} "),
        nom(id, &(long + "é")),
        nom([5; 8], "absente"),
        G::Deplacer {
            id: [5; 8],
            rang: 0,
        },
        code(Some(ICONES), None),
        code(None, Some(COULEURS)),
    ] {
        assert_eq!(a.categorie(&mut srv, g.clone()), Err(REFUSEE), "{g:?}");
    }
    assert_eq!(srv.journal.len(), n);
    // Une automatique seule se remet sans nom.
    for id in [premiere, Categorie::GROUPES] {
        assert_eq!(a.categorie(&mut srv, G::Supprimer { id }), Ok(()));
    }
    let poser = |categorie| G::Poser { categorie, rang: 9 };
    let g = poser(Categorie::automatique(Categorie::GROUPES));
    assert_eq!(a.categorie(&mut srv, g), Ok(()));
    let sans_nom = Categorie::automatique([6; 8]);
    let bonne = Categorie::nouvelle("a".into(), vec![]).unwrap();
    let (icone, couleur) = (ICONES, COULEURS);
    for c in [
        sans_nom,
        Categorie {
            icone,
            ..bonne.clone()
        },
        Categorie { couleur, ..bonne },
    ] {
        assert_eq!(a.categorie(&mut srv, poser(c)), Err(REFUSEE));
    }
}

/// Deux téléphones changent les catégories en même temps : rien ne se perd, d'aucun côté.
#[test]
fn categories_changees_sur_deux_appareils_fusionnees() {
    use GesteCategorie as G;
    let mut srv = Serveur::nouveau();
    let mut a = aux_trois_contacts(&mut srv);
    let amis = a.classer(&mut srv, "Amis", &[[1; 32]]).unwrap();
    let mut b = App::page("alice", a.coffre.clone(), None);
    b.trouvable(&mut srv).unwrap();
    b.classer(&mut srv, "Sport", &[[3; 32]]).unwrap();
    let renommer = G::Modifier {
        id: amis,
        nom: Some("Copains".into()),
        icone: Some(ICONES - 1),
        couleur: None,
        ajoutes: vec![[3; 32]],
        retires: vec![],
    };
    assert_eq!(b.categorie(&mut srv, renommer), Ok(()));
    // `a` n'a rien relu.
    let ranger = G::Modifier {
        id: amis,
        nom: None,
        icone: None,
        couleur: Some(COULEURS - 1),
        ajoutes: vec![[2; 32]],
        retires: vec![[1; 32]],
    };
    assert_eq!(a.categorie(&mut srv, ranger.clone()), Ok(()));
    let copains = ("Copains".to_owned(), vec![[3; 32], [2; 32]]);
    let sport = ("Sport".to_owned(), vec![[3; 32]]);
    assert_eq!(a.categories()[2..], [copains, sport.clone()]);
    let c = &a.coffre().categories(None)[2];
    assert_eq!((c.icone, c.couleur), (ICONES - 1, COULEURS - 1));
    // Supprimée par l'autre : elle ne revient pas.
    let g = G::Supprimer { id: amis };
    assert_eq!(b.categorie(&mut srv, g), Ok(()));
    assert_eq!(a.categorie(&mut srv, ranger), Err(REFUSEE));
    assert_eq!(a.categories()[2..], [sport]);
}

/// Qui n'a plus de discussion quitte les catégories, par la même écriture.
#[test]
fn categories_sans_les_bloques_ni_les_partis() {
    let mut srv = Serveur::nouveau();
    let (mut a, mut b) = (App::compte(&mut srv, "alice"), App::compte(&mut srv, "bob"));
    lier(&mut srv, &mut a, &mut b);
    let (ika, ikb) = (a.ik(), b.ik());
    for (x, ik) in [(&mut a, ikb), (&mut b, ika)] {
        x.classer(&mut srv, "Amis", &[ik]).unwrap();
        assert_eq!(x.categories()[2].1, [ik]);
    }
    let n = a.coffre.borrow().0;
    assert_eq!(bloquer_contact(&mut srv, &mut a, b.ik()), Ok(()));
    assert_eq!((a.coffre.borrow().0, a.categories()[2].1.len()), (n + 1, 0));
    echanger(&mut srv, &mut [&mut a, &mut b]);
    // Bloqué, il garde la discussion, et sa place, jusqu'à ce qu'il la quitte.
    assert_eq!(b.categories()[2].1, [a.ik()]);
    assert_eq!(b.quitter(&mut srv, a.ik()), Ok(()));
    assert_eq!(b.categories()[2].1, [[0; 32]; 0]);
}

/// Un appareil pas à jour a retiré un contact sans connaître les catégories : elles n'en disent rien.
#[test]
fn categories_ecrites_par_une_version_d_avant() {
    let mut srv = Serveur::nouveau();
    let mut a = aux_trois_contacts(&mut srv);
    a.classer(&mut srv, "Amis", &[[1; 32], [2; 32]]).unwrap();
    ailleurs(&a.coffre, |p| {
        p.premiere.contacts.retain(|c| *c.ik() != [1; 32])
    });
    assert_eq!(a.categories()[2].1, [[2; 32]]);
    let garde = |a: &App| String::from_utf8(a.coffre.borrow().1.clone()).unwrap();
    assert!(garde(&a).contains(&"01".repeat(32)));
    a.classer(&mut srv, "Sport", &[]).unwrap();
    assert!(!garde(&a).contains(&"01".repeat(32)));
    // Bloqué sans quitter les contacts : encore contact ici.
    ailleurs(&a.coffre, |p| p.bloques.push([2; 32]));
    assert!(a.categories()[2].1.is_empty());
}

/// Chaque identité a les siennes ; elles partent avec elle.
#[test]
fn categories_d_une_identite_ajoutee() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    let id = a.creer_identite(&mut srv, "alice_pro", 0).unwrap();
    ailleurs(&a.coffre, avec_discussion);
    let mut a = a.recharger_inscrit(&mut srv);
    a.demande += 1;
    let demande = a.demande;
    let geste = GesteCategorie::Poser {
        categorie: Categorie::nouvelle("Clients".into(), vec![[8; 32]]).unwrap(),
        rang: 0,
    };
    let e = Evenement::De {
        id,
        evenement: Box::new(Evenement::Categories { demande, geste }),
    };
    assert_eq!(a.modifier(&mut srv, e), Ok(()));
    let p = a.coffre();
    assert_eq!(p.categories(Some(id))[0].membres, [[8; 32]]);
    assert_eq!(p.categories(None).len(), 2);
}

/// « Conversation terminée » des deux côtés (boîte purgée), contacts gardés au coffre : une
/// nouvelle demande part, est montrée, puis acceptée ; croisée, elle aboutit aussi.
#[test]
fn conversation_terminee_les_deux_contacts_peuvent_se_redemander() {
    for croisee in [false, true] {
        let mut srv = Serveur::nouveau();
        let mut a = App::compte(&mut srv, "alice");
        let mut b = App::compte(&mut srv, "bob");
        lier(&mut srv, &mut a, &mut b);
        srv.boites.clear();
        let mut a = a.recharger_inscrit(&mut srv);
        let mut b = b.recharger_inscrit(&mut srv);
        assert_eq!((a.contacts().len(), b.contacts().len()), (1, 1));
        if croisee {
            let f = b.fiche(&mut srv, "alice");
            assert_eq!(b.demander(&mut srv, &f, "Salut"), Ok(()));
        }
        let l = demander_a(&mut srv, &mut a, "bob", &mut b);
        assert_eq!((l.len(), l[0].sorte), (1, Decision::Nouvelle));
        assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
        echanger(&mut srv, &mut [&mut a, &mut b]);
        parler(&mut srv, &mut a, &mut b);
        assert_eq!((a.contacts().len(), b.contacts().len()), (1, 1));
        // De nouveau en conversation : la demande suivante est refusée.
        let f = a.fiche(&mut srv, "bob");
        assert_eq!(a.demander(&mut srv, &f, "x"), Err(Erreur::DejaDemande));
    }
}

/// Demande bloquée : la boîte de sa conversation est fermée, celui qui a demandé l'apprend
/// (mention, demande effacée), même absent au moment du blocage.
#[test]
fn demande_bloquee_sa_boite_est_fermee_le_demandeur_a_la_mention() {
    for absent in [false, true] {
        let mut srv = Serveur::nouveau();
        let mut a = App::compte(&mut srv, "alice");
        let mut b = App::compte(&mut srv, "bob");
        let l = demander_a(&mut srv, &mut a, "bob", &mut b);
        if absent {
            a.lacher(&mut srv);
        }
        assert_eq!(b.bloquer(&mut srv, &l[0]), Ok(()));
        echanger(&mut srv, &mut [&mut b]);
        assert_eq!((b.fermetures, blocages_gardes(&b)), (1, 0));
        assert!(b.disque.is_empty() && depots(&srv, &b) == 0);
        if absent {
            a = a.recharger_inscrit(&mut srv);
        }
        echanger(&mut srv, &mut [&mut a, &mut b]);
        let p = a.coffre();
        assert_eq!(p.premiere.bloque_par, [b.ik()]);
        assert!(p.premiere.conversations.is_empty() && a.disque.is_empty());
    }
}

/// D42-176 : une clé de récupération collée dans le mot d'une demande ne part pas ; rien n'est
/// dépensé.
#[test]
fn demande_avec_cle_de_recuperation_refusee() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    let n = srv.journal.len();
    let cle = CleRecup::new(Zeroizing::new([7; 16])).affichage();
    let mot = format!("ma clé : {}", cle.as_str());
    assert_eq!(a.demander(&mut srv, &f, &mot), Err(Erreur::CleRecup));
    assert_eq!(srv.journal.len(), n);
    assert_eq!(a.demander(&mut srv, &f, "Salut"), Ok(()));
}

// ------------------------------------------------------------ identités ajoutées

/// Un jour de jetable, en ms.
const JOUR_IDENTITE: u64 = 86_400_000;

#[test]
fn identite_ajoutee_creee_sans_session_apres_le_coffre_et_publiee() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    assert!(
        srv.identites_emises.contains("alice"),
        "un jeton « identité » par jour, pris avec la réserve"
    );
    let (n, premiere) = (srv.journal.len(), a.coffre().premiere);
    let id = a.creer_identite(&mut srv, "vente_velo", 7).unwrap();
    let j = &srv.journal[n..];
    // Au coffre avant toute requête : une réponse perdue ne laisse pas une identité sans clés.
    let i = j.iter().position(|x| x == CREER).unwrap();
    assert_eq!(&j[..i], ["coffre", "coffre", "coffre"]);
    assert!(j.contains(&KPS_IDENTITE.to_owned()));
    assert!(!j.iter().any(|x| x == ENTREE || x == KPS || x == JETONS));
    let x = a.ajoutee(id);
    let fin = srv.maintenant / 1000 * 1000 + 7 * JOUR_IDENTITE;
    assert_eq!(x.duree, coffres::Duree::Jetable { fin });
    assert_eq!(
        (x.pseudo.as_str(), x.nom.as_str()),
        ("vente_velo", "Nom de vente_velo")
    );
    assert!(x.jeu.entree.is_some() && x.jeu.appareil.is_some() && x.jeu.qr.is_some());
    let f = &srv.fiches["vente_velo"];
    assert_eq!(
        (f.kps.len(), f.dernier, f.boite),
        (20, 0, boite_demandes(x.jeu.boite.as_ref().unwrap()))
    );
    assert!(a.m.conversations_de(id).is_some());
    // La première n'a pas bougé.
    let apres = a.coffre().premiere;
    assert_eq!(
        (apres.identite, apres.boite, apres.entree),
        (premiere.identite, premiere.boite, premiere.entree)
    );
    assert_eq!(
        (apres.demandes, apres.appareil),
        (premiere.demandes, premiere.appareil)
    );
}

/// Tout ce qui sort d'une identité, sans les textes JSON : octets bruts et champs base64url.
fn valeurs(sorti: &[Vec<u8>]) -> Vec<Vec<u8>> {
    fn champs(v: &Value, l: &mut Vec<Vec<u8>>) {
        match v {
            Value::String(s) => l.extend(unb64u(s).ok()),
            Value::Array(x) => x.iter().for_each(|v| champs(v, l)),
            Value::Object(x) => x.values().for_each(|v| champs(v, l)),
            _ => {}
        }
    }
    let mut l = Vec::new();
    for o in sorti {
        match serde_json::from_slice(o) {
            Ok(v) => champs(&v, &mut l),
            Err(_) => l.push(o.clone()),
        }
    }
    l
}

/// Suites de 16 octets communes à `a` et `b`, sans celles qui portent 12 octets de `formats`.
fn communes(a: &[Vec<u8>], b: &[Vec<u8>], formats: &[Vec<u8>]) -> Vec<String> {
    fn suites<const N: usize>(l: &[Vec<u8>]) -> BTreeSet<[u8; N]> {
        let l = l.iter().flat_map(|o| o.windows(N));
        l.map(|f| f.try_into().unwrap()).collect()
    }
    let (a, b, formats) = (suites::<16>(a), suites::<16>(b), suites::<12>(formats));
    assert!(a.len() > 200 && b.len() > 200 && formats.len() > 200);
    let du_format = |x: &[u8; 16]| x.windows(12).any(|f| formats.contains(f));
    let l = a.intersection(&b).filter(|x| !du_format(x));
    l.map(|x| hex(x)).collect()
}

/// Témoin : la recherche trouve une clé de 32 octets partagée.
#[test]
fn une_valeur_commune_serait_vue() {
    let au_hasard = || shhdrop_salon::graine_identite_neuve().unwrap().to_vec();
    let bruit = || (0..10).flat_map(|_| au_hasard()).collect::<Vec<u8>>();
    let (cle, formats) = (au_hasard(), [bruit()]);
    let avec = || [[bruit(), cle.clone(), bruit()].concat()];
    assert!(!communes(&avec(), &avec(), &formats).is_empty());
    assert!(communes(&[bruit()], &[bruit()], &formats).is_empty());
}

#[test]
fn deux_identites_n_ont_aucune_valeur_commune_dans_ce_qui_sort() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    let premiere = valeurs(&srv.corps);
    let x = a.creer_identite(&mut srv, "vente_velo", 7).unwrap();
    // Deuxième création : le lendemain.
    srv.maintenant += JOUR_MS;
    srv.identites_emises.clear();
    a.trouvable(&mut srv).unwrap();
    let y = a.creer_identite(&mut srv, "alice_pro", 0).unwrap();
    let lots = [
        premiere,
        valeurs(&a.ajouts[&x].sorti),
        valeurs(&a.ajouts[&y].sorti),
    ];
    // Ce qui est commun à tout compte vient du format, pas de la personne.
    let mut ailleurs = Serveur::nouveau();
    let mut b = App::compte(&mut ailleurs, "bob");
    let z = b.creer_identite(&mut ailleurs, "bob_pro", 0).unwrap();
    let formats = valeurs(&[&ailleurs.corps[..], &b.ajouts[&z].sorti].concat());
    for (i, j) in [(0, 1), (0, 2), (1, 2)] {
        assert_eq!(communes(&lots[i], &lots[j], &formats), Vec::<String>::new());
    }
    // Dans le coffre non plus.
    let c = a.coffre();
    let jeux = [&c.premiere, &c.identites[0].jeu, &c.identites[1].jeu];
    for (i, j) in [(0, 1), (0, 2), (1, 2)] {
        assert!(jeux[i].identite != jeux[j].identite && jeux[i].boite != jeux[j].boite);
        assert!(jeux[i].qr != jeux[j].qr && jeux[i].demandes != jeux[j].demandes);
        assert!(jeux[i].appareil != jeux[j].appareil);
    }
}

#[test]
fn pseudo_pris_rien_ne_reste_et_le_jeton_ressert() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    App::compte(&mut srv, "bob");
    srv.identites_emises.clear();
    let mut a = App::compte(&mut srv, "alice");
    let e = a.creer_identite(&mut srv, "bob", 7);
    assert_eq!(e, Err(refus(409, "pseudo_pris")));
    assert!(a.coffre().identites.is_empty());
    assert!(a.creer_identite(&mut srv, "bobby", 7).is_ok());
}

#[test]
fn une_creation_par_jour_la_seconde_refusee_sans_rien_ecrire() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    a.creer_identite(&mut srv, "un", 7).unwrap();
    let n = srv.corps.len();
    let e = a.creer_identite(&mut srv, "deux", 0);
    assert_eq!(e, Err(Erreur::SansJeton));
    assert_eq!((srv.corps.len(), a.coffre().identites.len()), (n, 1));
}

/// Requête perdue, puis l'app s'arrête : le jeton est perdu avec elle. L'identité reste au coffre
/// (un autre appareil peut être en train de la créer) et se crée le lendemain.
#[test]
fn jeton_perdu_l_identite_attend_le_lendemain() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    srv.coupee = Some(CREER);
    assert!(a.creer_identite(&mut srv, "vente", 7).is_err());
    srv.coupee = None;
    let id = a.coffre().identites[0].id;
    let mut a = a.recharger_inscrit(&mut srv);
    assert_eq!(a.ouvrir_identite(&mut srv, id), Err(refus(403, "jeton")));
    assert_eq!(a.coffre().identites.len(), 1);
    srv.maintenant += JOUR_MS;
    srv.identites_emises.clear();
    let mut a = a.recharger_inscrit(&mut srv);
    assert_eq!(a.ouvrir_identite(&mut srv, id), Ok(id));
}

#[test]
fn identite_effacee_ailleurs_pendant_son_ouverture_l_app_a_sa_reponse() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    let id = a.creer_identite(&mut srv, "vente", 7).unwrap();
    let demande = 9_999;
    let en_route = a.envoyer(Evenement::OuvrirIdentite {
        demande,
        id,
        appareil: None,
        enregistrements: Vec::new(),
    });
    assert!(!en_route.is_empty());
    ailleurs(&a.coffre, |p| p.identites.clear());
    a.relire(&mut srv).unwrap();
    assert_eq!(a.identites.remove(&demande), Some(Err(Erreur::Ferme)));
    // La réponse en retard ne fait rien.
    a.derouler(&mut srv, en_route);
    assert!(a.identites.is_empty() && a.coffre().identites.is_empty());
}

#[test]
fn plus_d_une_jetable_ou_d_une_fixe_refusees_sans_requete() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    a.creer_identite(&mut srv, "fixe", 0).unwrap();
    let n = srv.corps.len();
    assert_eq!(
        a.creer_identite(&mut srv, "autre", 0),
        Err(Erreur::IdentiteRefusee)
    );
    assert_eq!(
        a.creer_identite(&mut srv, "autre", 2),
        Err(Erreur::IdentiteRefusee)
    );
    assert_eq!((srv.corps.len(), a.coffre().identites.len()), (n, 1));

    let mut b = App::compte(&mut srv, "bruno");
    b.creer_identite(&mut srv, "vente", 7).unwrap();
    let n = srv.corps.len();
    assert_eq!(
        b.creer_identite(&mut srv, "autre", 7),
        Err(Erreur::IdentiteRefusee)
    );
    assert_eq!((srv.corps.len(), b.coffre().identites.len()), (n, 1));
}

#[test]
fn reponse_perdue_la_creation_reprend_apres_un_arret_sans_autre_jeton() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    srv.creation_perdue = true;
    assert_eq!(a.creer_identite(&mut srv, "vente", 7), Err(Erreur::Reseau));
    let id = a.coffre().identites[0].id;
    let graine = a.ajoutee(id).jeu.identite;
    let jetons = srv.depenses.len();
    let mut a = a.recharger_inscrit(&mut srv);
    assert_eq!(a.ouvrir_identite(&mut srv, id), Ok(id));
    assert_eq!(
        (a.ajoutee(id).jeu.identite, srv.depenses.len()),
        (graine, jetons)
    );
    assert!(a.ajoutee(id).jeu.entree.is_some());
}

#[test]
fn requete_perdue_le_meme_jeton_ressert_pour_la_meme_identite() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    srv.coupee = Some(CREER);
    assert_eq!(a.creer_identite(&mut srv, "vente", 7), Err(Erreur::Reseau));
    srv.coupee = None;
    let id = a.coffre().identites[0].id;
    assert_eq!(a.ouvrir_identite(&mut srv, id), Ok(id));
    assert!(srv.ajoutees.contains_key("vente"));
}

#[test]
fn second_appareil_du_jour_sans_jeton_identite_garde_sa_reserve() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let a = App::compte(&mut srv, "alice");
    let mut b = a.second(&mut srv);
    assert_eq!((srv.emis, srv.compter(JETONS)), ([4, 12], 3));
    assert!(b.fiche(&mut srv, "alice").pseudo.is_some());
}

/// Discussion acceptée, au coffre de l'identité ajoutée : de quoi ouvrir une connexion.
fn avec_discussion(p: &mut Prive) {
    let s_conv = Zeroizing::new([7; 32]);
    let c = coffres::Conversation {
        ik: [8; 32],
        s_conv,
    };
    p.identites[0].jeu.conversations.push(c);
    let contact = coffres::Contact::nouveau([8; 32], "bob".into(), false, 1);
    p.identites[0].jeu.contacts.push(contact);
}

/// D42-141 : ni message, ni demande, ni appel ; la clé de demandes, elle, reste renouvelée.
#[test]
fn hors_ligne_l_identite_se_ferme_et_ne_fait_que_se_renouveler() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    let id = a.creer_identite(&mut srv, "alice_pro", 0).unwrap();
    ailleurs(&a.coffre, avec_discussion);
    let mut a = a.recharger_inscrit(&mut srv);
    assert_eq!(a.ouvrir_identite(&mut srv, id), Ok(id));
    assert!(a.ajouts[&id].connexion.is_some());
    assert_eq!(a.hors_ligne(&mut srv, id, true), Ok(()));
    assert!(a.ajoutee(id).hors_ligne && a.m.conversations_de(id).is_none());
    assert!(a.m.conversations().is_some(), "la première n'a pas bougé");

    a.ajouts.get_mut(&id).unwrap().connexion = None;
    let cle = srv.fiches["alice_pro"].cle.clone();
    srv.maintenant += 7 * JOUR_MS;
    a.t += 7 * JOUR_MS;
    assert_eq!(a.ouvrir_identite(&mut srv, id), Ok(id));
    assert_ne!(srv.fiches["alice_pro"].cle, cle);
    assert!(a.ajouts[&id].connexion.is_none() && a.m.conversations_de(id).is_none());
    // Fermée : plus rien ne part à son nom.
    let e = Evenement::Chercher {
        demande: 9_999,
        pseudo: "bob".into(),
    };
    assert!(a.envoyer(de(id, e)).is_empty());

    assert_eq!(a.hors_ligne(&mut srv, id, false), Ok(()));
    assert_eq!(a.ouvrir_identite(&mut srv, id), Ok(id));
    assert!(a.ajouts[&id].connexion.is_some() && a.m.conversations_de(id).is_some());
}

#[test]
fn hors_ligne_mise_par_un_autre_appareil() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    let id = a.creer_identite(&mut srv, "alice_pro", 0).unwrap();
    ailleurs(&a.coffre, |p| p.identites[0].hors_ligne = true);
    a.relire(&mut srv).unwrap();
    assert!(a.m.conversations_de(id).is_none());
}

#[test]
fn hors_ligne_pendant_son_ouverture_elle_ne_se_connecte_pas() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    let id = a.creer_identite(&mut srv, "alice_pro", 0).unwrap();
    ailleurs(&a.coffre, avec_discussion);
    let mut a = a.recharger_inscrit(&mut srv);
    let demande = 9_999;
    let en_route = a.envoyer(Evenement::OuvrirIdentite {
        demande,
        id,
        appareil: None,
        enregistrements: Vec::new(),
    });
    assert_eq!(a.hors_ligne(&mut srv, id, true), Ok(()));
    a.derouler(&mut srv, en_route);
    assert_eq!(a.identites.remove(&demande), Some(Ok(id)));
    assert!(a.m.conversations_de(id).is_none());
    assert!(a.ajouts.get(&id).is_none_or(|x| x.connexion.is_none()));
}

#[test]
fn hors_ligne_refusee_a_une_identite_inconnue() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let e = a.hors_ligne(&mut srv, [9; 8], true);
    assert_eq!(e, Err(Erreur::Coffre(ErreurEcriture::Refusee)));
}

#[test]
fn identite_rouverte_cle_de_demandes_renouvelee_contre_un_jeton_de_demande() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    let id = a.creer_identite(&mut srv, "alice_pro", 0).unwrap();
    // Même clé : aucun jeton.
    let (n, kps) = (srv.depenses.len(), srv.compter(KPS_IDENTITE));
    assert_eq!(a.ouvrir_identite(&mut srv, id), Ok(id));
    assert_eq!((srv.depenses.len(), srv.compter(REECRIRE)), (n, 1));
    assert_eq!(srv.compter(KPS_IDENTITE), kps);
    let cle = srv.fiches["alice_pro"].cle.clone();
    srv.maintenant += 7 * JOUR_MS;
    a.t += 7 * JOUR_MS;
    assert_eq!(a.ouvrir_identite(&mut srv, id), Ok(id));
    assert_ne!(srv.fiches["alice_pro"].cle, cle);
    assert_eq!(srv.depenses.len(), n + 1);
}

#[test]
fn jetable_finie_jamais_rouverte() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    srv.maintenant = u64::from(JOUR) * JOUR_MS;
    let mut a = App::compte(&mut srv, "alice");
    let id = a.creer_identite(&mut srv, "soiree", 7).unwrap();
    let mut a = a.recharger_inscrit(&mut srv);
    a.t += 8 * JOUR_MS;
    let n = srv.corps.len();
    assert_eq!(a.ouvrir_identite(&mut srv, id), Err(Erreur::Finie));
    assert_eq!((srv.corps.len(), srv.compter(SUPPRIMER)), (n + 1, 1));
}

/// « + 7 jours », une fois ; réponse perdue, la même reprend sans rien ajouter de plus ; une fixe ou une finie :
/// refusée.
#[test]
fn jetable_prolongee_une_fois() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let id = a.creer_identite(&mut srv, "vente", 7).unwrap();
    let fin = |a: &App| match a.ajoutee(id) {
        coffres::Ajoutee {
            duree: coffres::Duree::Jetable { fin },
            prolongee,
            ..
        } => (fin, prolongee),
        _ => panic!("jetable attendue"),
    };
    let debut = fin(&a).0;
    srv.prolongation_perdue = true;
    assert_eq!(a.prolonger(&mut srv, id), Err(Erreur::Reseau));
    assert_eq!(fin(&a), (debut, 0));
    assert_eq!(a.prolonger(&mut srv, id), Ok(()));
    let apres = debut + 7 * JOUR_MS;
    assert_eq!(fin(&a), (apres, 1));
    assert_eq!(srv.ajoutees["vente"], apres / 1000);
    assert!(a.reveils.contains(&(a.horloge + apres - a.t)));
    let n = srv.corps.len();
    assert_eq!(a.prolonger(&mut srv, id), Err(Erreur::IdentiteRefusee));
    assert_eq!(a.prolonger(&mut srv, [9; 8]), Err(Erreur::IdentiteAbsente));
    let mut b = App::compte(&mut srv, "bruno");
    let fixe = b.creer_identite(&mut srv, "fixe", 0).unwrap();
    let m = srv.corps.len();
    assert_eq!(b.prolonger(&mut srv, fixe), Err(Erreur::IdentiteRefusee));
    assert!(m > n && srv.corps.len() == m);
    // Toujours là après sa première fin, et après un arrêt de l'app.
    srv.maintenant += 10 * JOUR_MS;
    a.t += 10 * JOUR_MS;
    let mut a = a.recharger_inscrit(&mut srv);
    assert_eq!(a.ouvrir_identite(&mut srv, id), Ok(id));
}

/// Deux téléphones la prolongent ensemble : une seule fois.
#[test]
fn jetable_prolongee_par_deux_appareils() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let id = a.creer_identite(&mut srv, "vente", 7).unwrap();
    let mut b = a.second(&mut srv);
    assert_eq!(a.prolonger(&mut srv, id), Ok(()));
    let avant = a.ajoutee(id).duree;
    assert_eq!(b.prolonger(&mut srv, id), Ok(()));
    a.relire(&mut srv).unwrap();
    assert_eq!((a.ajoutee(id).duree, a.ajoutee(id).prolongee), (avant, 1));
}

#[test]
fn identite_effacee_ailleurs_rien_n_est_recree() {
    let mut srv = Serveur::nouveau();
    srv.identite_unique = true;
    let mut a = App::compte(&mut srv, "alice");
    let id = a.creer_identite(&mut srv, "vente", 7).unwrap();
    assert!(a.ajouts[&id].etat.is_some());
    ailleurs(&a.coffre, |p| p.identites.clear());
    a.relire(&mut srv).unwrap();
    assert!(a.ajouts[&id].etat.is_none());
    assert_eq!(
        a.ouvrir_identite(&mut srv, id),
        Err(Erreur::IdentiteAbsente)
    );
    assert!(a.coffre().identites.is_empty());
    assert!(a.m.conversations_de(id).is_none());
}

#[test]
fn deux_identites_ecrivent_au_meme_contact_sans_se_trahir() {
    let mut srv = Serveur::nouveau();
    let mut b = App::compte(&mut srv, "bob");
    let mut c = App::compte(&mut srv, "carole");
    let mut a = App::compte(&mut srv, "alice");
    let id = a.creer_identite(&mut srv, "vente_velo", 7).unwrap();
    for x in [&mut c, &mut a] {
        let f = x.fiche(&mut srv, "bob");
        assert_eq!(x.demander(&mut srv, &f, "Bonjour"), Ok(()));
    }
    // La même recherche et la même demande, au nom de l'identité ajoutée.
    let f = a.fiche(&mut srv, "bob");
    a.demande += 1;
    let e = Evenement::Demander {
        demande: a.demande,
        a: f,
        message: "Le vélo ?".into(),
        malgre_ik: false,
    };
    let actions = a.envoyer(de(id, e));
    a.derouler(&mut srv, actions);
    assert_eq!(a.demandees.remove(&a.demande), Some(Ok(())));
    // Chez Bob : ni clé, ni entrée, ni Welcome en commun.
    let recu = |i: usize| {
        let (d, pseudo) = b.ouvrir_depot(&srv, i);
        (
            pseudo.unwrap(),
            vec![d.ik.to_vec(), d.entree_signee, d.welcome],
        )
    };
    let [carole, alice, velo] = [recu(0), recu(1), recu(2)];
    assert_eq!((alice.0.as_str(), velo.0.as_str()), ("alice", "vente_velo"));
    assert_eq!(communes(&alice.1, &velo.1, &carole.1), Vec::<String>::new());
    // Bob accepte les deux : deux contacts, chacun dans sa discussion.
    let l = b.relever(&mut srv).unwrap();
    assert_eq!(l.len(), 3);
    for d in l.iter().filter(|d| d.pseudo.as_deref() != Some("carole")) {
        assert_eq!(b.accepter(&mut srv, d), Ok(()));
    }
    a.derouler(&mut srv, Vec::new());
    let p = a.coffre();
    let (premiere, velo) = (&p.premiere, &p.identites[0].jeu);
    assert_eq!((premiere.contacts.len(), velo.contacts.len()), (1, 1));
    assert_eq!(
        (*premiere.contacts[0].ik(), *velo.contacts[0].ik()),
        (b.ik(), b.ik())
    );
    assert!(premiere.conversations[0].s_conv != velo.conversations[0].s_conv);
    let boites = |s: &Contacts, id| -> usize {
        let m = match id {
            None => s.conversations(),
            Some(id) => s.conversations_de(id),
        };
        usize::from(m.is_some_and(|m| m.avec(&b.ik())))
    };
    assert_eq!((boites(&a.m, None), boites(&a.m, Some(id))), (1, 1));
    // Quitter ou effacer l'une ne touche pas l'autre.
    ailleurs(&a.coffre, |p| p.identites.clear());
    a.relire(&mut srv).unwrap();
    assert_eq!((boites(&a.m, None), boites(&a.m, Some(id))), (1, 0));
}

/// Alice et sa jetable « vente_velo » en discussion avec Bob, dans deux discussions.
fn deux_discussions(srv: &mut Serveur) -> (App, App, Id) {
    srv.maintenant = u64::from(JOUR) * JOUR_MS;
    let mut b = App::compte(srv, "bob");
    let mut a = App::compte(srv, "alice");
    let id = a.creer_identite(srv, "vente_velo", 7).unwrap();
    let f = a.fiche(srv, "bob");
    assert_eq!(a.demander(srv, &f, "Bonjour"), Ok(()));
    a.demande += 1;
    let e = Evenement::Demander {
        demande: a.demande,
        a: f,
        message: "Le vélo ?".into(),
        malgre_ik: false,
    };
    let actions = a.envoyer(de(id, e));
    a.derouler(srv, actions);
    for d in b.relever(srv).unwrap() {
        assert_eq!(b.accepter(srv, &d), Ok(()));
    }
    a.derouler(srv, Vec::new());
    b.derouler(srv, Vec::new());
    let velo = &a.ajoutee(id).jeu;
    assert_eq!((velo.contacts.len(), b.contacts().len()), (1, 2));
    (a, b, id)
}

/// D42-170 : la marque signée par le serveur suit la demande et le contact, dans les deux sens.
#[test]
fn marque_jetable_vue_par_l_autre_qu_elle_demande_ou_soit_demandee() {
    let marques = |x: &App| -> BTreeMap<String, bool> {
        let l = x.coffre().premiere.contacts;
        l.iter()
            .map(|c| (c.pseudo().to_owned(), c.jetable()))
            .collect()
    };
    let attendu = |nom: &str, autre: &str| {
        BTreeMap::from([(nom.to_owned(), false), (autre.to_owned(), true)])
    };
    let mut srv = Serveur::nouveau();
    let (_a, b, _) = deux_discussions(&mut srv);
    assert_eq!(marques(&b), attendu("alice", "vente_velo"));

    let mut srv = Serveur::nouveau();
    srv.maintenant = u64::from(JOUR) * JOUR_MS;
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    let id = a.creer_identite(&mut srv, "vente_velo", 7).unwrap();
    lier(&mut srv, &mut b, &mut a);
    let f = b.fiche(&mut srv, "vente_velo");
    assert_eq!(b.demander(&mut srv, &f, "Le vélo ?"), Ok(()));
    let mut b = b.recharger_inscrit(&mut srv);
    // Seule demande de la boîte de « vente_velo ».
    let n = srv.n - 1;
    a.demande += 2;
    let demande = a.demande;
    for e in [
        Evenement::Relever {
            demande: demande - 1,
        },
        Evenement::Accepter { demande, n },
    ] {
        let actions = a.envoyer(de(id, e));
        a.derouler(&mut srv, actions);
    }
    assert_eq!(a.ajoutee(id).jeu.contacts.len(), 1);
    b.derouler(&mut srv, Vec::new());
    assert_eq!(marques(&b), attendu("alice", "vente_velo"));
}

/// Rien ne reste de `id`, ni ici, ni au coffre, ni au serveur ; Bob l'a su, et n'a perdu qu'elle.
fn partie(srv: &mut Serveur, a: &App, b: &mut App, id: Id, ik: Ik) {
    let x = &a.ajouts[&id];
    assert!(x.etat.is_none() && x.disque.is_empty() && x.note.is_none());
    assert!(a.coffre().identites.is_empty() && !srv.fiches.contains_key("vente_velo"));
    assert!(srv.fiches.contains_key("alice"));
    b.derouler(srv, Vec::new());
    assert_eq!(b.terminees, [ik]);
    assert!(b.coffre().premiere.bloque_par.is_empty());
    let (ici, la) = (a.m.conversations().unwrap(), b.m.conversations().unwrap());
    assert!(ici.avec(&b.ik()) && la.avec(&a.ik()) && !la.avec(&ik));
}

fn ik_ajoutee(a: &App, id: Id) -> Ik {
    CleIdentite::depuis_graine(a.ajoutee(id).jeu.identite.as_ref().unwrap()).ik()
}

#[test]
fn identite_supprimee_partout_ses_contacts_prevenus_les_autres_intactes() {
    let mut srv = Serveur::nouveau();
    let (mut a, mut b, id) = deux_discussions(&mut srv);
    let ik = ik_ajoutee(&a, id);
    srv.journal.clear();
    assert_eq!(a.supprimer_identite(&mut srv, id), Some(Ok(id)));
    assert!(a.m.conversations_de(id).is_none());
    // Tout est effacé d'ici avant que le coffre et le serveur l'apprennent.
    let rang = |x: &str| srv.journal.iter().position(|y| y == x).unwrap();
    assert!(rang("note") < rang("coffre") && rang("coffre") < rang(SUPPRIMER));
    partie(&mut srv, &a, &mut b, id, ik);
    assert_eq!(
        a.supprimer_identite(&mut srv, id),
        Some(Err(Erreur::IdentiteAbsente))
    );
    // La place est libre.
    srv.identites_emises.clear();
    a.t += JOUR_MS;
    srv.maintenant += JOUR_MS;
    a.fiche(&mut srv, "bob");
    assert_eq!(a.creer_identite(&mut srv, "autre", 7).err(), None);
}

/// L'app s'arrête après chaque action possible : au retour, l'identité est entière ou partie.
#[test]
fn suppression_arretee_a_chaque_etape_reprise_a_l_ouverture() {
    let mut finies = 0;
    for n in 0.. {
        let mut srv = Serveur::nouveau();
        let (mut a, mut b, id) = deux_discussions(&mut srv);
        let ik = ik_ajoutee(&a, id);
        a.arret = Some(n);
        a.supprimer_identite(&mut srv, id);
        let complete = a.arret != Some(0);
        let mut a = a.recharger_inscrit(&mut srv);
        if !a.coffre().identites.is_empty() {
            assert_eq!(a.ouvrir_identite(&mut srv, id), Ok(id));
            assert!(a.m.conversations_de(id).unwrap().avec(&b.ik()));
            assert_eq!(a.supprimer_identite(&mut srv, id), Some(Ok(id)));
        }
        partie(&mut srv, &a, &mut b, id, ik);
        finies += 1;
        if complete {
            break;
        }
    }
    assert!(finies > 6, "{finies}");
}

/// Sans réseau, tout part du téléphone aussitôt ; le coffre, le serveur et Bob au retour.
#[test]
fn suppression_sans_reseau_finie_a_son_retour() {
    let mut srv = Serveur::nouveau();
    let (mut a, mut b, id) = deux_discussions(&mut srv);
    let ik = ik_ajoutee(&a, id);
    (a.hors_reseau, a.coffre_coupe) = (true, Some(Echec::Autre));
    a.notes_ratees = 1;
    assert_eq!(a.supprimer_identite(&mut srv, id), None);
    assert!(a.m.conversations_de(id).is_none());
    a.heure(&mut srv, 60_000);
    assert_eq!(a.identites.last_key_value(), Some((&a.demande, &Ok(id))));
    let x = &a.ajouts[&id];
    assert!(x.etat.is_none() && x.disque.is_empty() && x.note.is_some());
    a.heure(&mut srv, 60_000);
    assert_eq!(a.coffre().identites.len(), 1);
    // Partie d'ici : elle ne se rouvre pas.
    assert_eq!(a.ouvrir_identite(&mut srv, id), Err(Erreur::Finie));
    a.coffre_coupe = None;
    a.heure(&mut srv, 3_600_000);
    assert!(a.coffre().identites.is_empty() && a.ajouts[&id].note.is_some());
    a.hors_reseau = false;
    a.heure(&mut srv, 3_600_000);
    a.heure(&mut srv, 60_000);
    partie(&mut srv, &a, &mut b, id, ik);
}

/// Fin d'une jetable : app ouverte ou fermée.
#[test]
fn jetable_a_sa_fin_elle_part_d_elle_meme() {
    for cas in ["ouverte", "fermée"] {
        let mut srv = Serveur::nouveau();
        let (mut a, mut b, id) = deux_discussions(&mut srv);
        let ik = ik_ajoutee(&a, id);
        let coffres::Duree::Jetable { fin } = a.ajoutee(id).duree else {
            panic!("jetable attendue");
        };
        assert!(a.reveils.contains(&(a.horloge + fin - a.t)), "{cas}");
        if cas == "ouverte" {
            let reste = fin - a.t;
            a.heure(&mut srv, reste - 1);
            assert!(a.m.conversations_de(id).is_some());
            a.heure(&mut srv, 1);
        } else {
            srv.maintenant += 8 * JOUR_MS;
            a.t += 8 * JOUR_MS;
            a = a.recharger_inscrit(&mut srv);
            assert_eq!(a.ouvrir_identite(&mut srv, id), Err(Erreur::Finie));
        }
        partie(&mut srv, &a, &mut b, id, ik);
    }
}

/// Dépôt refusé un moment (trop de messages) : refait ; boîte disparue : laissé.
#[test]
fn adieu_refuse_un_moment_est_refait() {
    for code in [4, 1] {
        let mut srv = Serveur::nouveau();
        let (mut a, mut b, id) = deux_discussions(&mut srv);
        let ik = ik_ajoutee(&a, id);
        srv.depot_refuse = Some(code);
        assert_eq!(a.supprimer_identite(&mut srv, id), Some(Ok(id)));
        if code == 4 {
            assert!(a.ajouts[&id].note.is_some());
            a.heure(&mut srv, 60_000);
            partie(&mut srv, &a, &mut b, id, ik);
        } else {
            assert!(a.ajouts[&id].note.is_none());
        }
    }
}

/// Serveur menteur : boîte dite inconnue, puis « bob » rendu avec une autre
/// `IK`. Rien ne part sans que l'ancien contact soit retiré ; une demande reçue le dit aussi.
#[test]
fn autre_ik_sous_le_pseudo_d_un_contact_jamais_en_silence() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    lier(&mut srv, &mut a, &mut b);
    srv.boites.clear();
    let mut a = a.recharger_inscrit(&mut srv);
    assert_eq!(a.terminees, [b.ik()]);
    let mut faux = App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    assert_eq!(
        a.demander(&mut srv, &f, "c'est moi"),
        Err(Erreur::IdentiteChangee { verifie: false })
    );
    let l = demander_a(&mut srv, &mut faux, "alice", &mut a);
    assert!(l[0].ik_change);
    // « b0b » est un autre nom que « bob » (D42-183), pas « bob » qui aurait changé de clé.
    App::compte(&mut srv, "b0b");
    let sosie = a.fiche(&mut srv, "B0b");
    assert_eq!(a.demander(&mut srv, &sosie, "bonjour"), Ok(()));
    // Tapé avec un accent ou une espace : le même nom, la même alerte.
    let f = a.fiche(&mut srv, " B\u{f3}b ");
    assert_eq!(f.pseudo.as_deref(), Some("Bob"));
    assert_eq!(
        a.demander(&mut srv, &f, "c'est moi"),
        Err(Erreur::IdentiteChangee { verifie: false })
    );
    // Lettre d'un autre alphabet : aucun nom, rien ne part.
    let n = srv.journal.len();
    assert!(a.chercher(&mut srv, "b\u{43e}b").unwrap().is_none());
    assert_eq!(srv.journal.len(), n);
    // Sa demande attend ici, à accepter d'un geste.
    a.malgre_ik = true;
    assert_eq!(
        a.demander(&mut srv, &f, "c'est moi"),
        Err(Erreur::DejaRecue { n: l[0].n })
    );
    assert_eq!(a.accepter(&mut srv, &l[0]), Ok(()));
    parler(&mut srv, &mut a, &mut faux);
}

/// Fin rendue par le serveur : un jour au plus autour de la durée choisie.
#[test]
fn fin_d_une_jetable_jamais_loin_de_la_duree_choisie() {
    for (ecart, retenu) in [(30, 1), (-6, -1)] {
        let mut srv = Serveur::nouveau();
        srv.fin_menteuse = ecart;
        let mut a = App::compte(&mut srv, "alice");
        let id = a.creer_identite(&mut srv, "vente_velo", 7).unwrap();
        let coffres::Duree::Jetable { fin } = a.ajoutee(id).duree else {
            panic!("jetable attendue");
        };
        let voulue = (srv.maintenant + 7 * JOUR_IDENTITE) as i64;
        let ecart = fin as i64 - voulue - retenu * JOUR_IDENTITE as i64;
        assert!(ecart.abs() < 3_600_000, "{ecart}");
    }
}

/// Demande vers `pseudo` au nom de l'identité ajoutée `id`.
fn demander_au_nom(srv: &mut Serveur, a: &mut App, id: Id, pseudo: &str) -> Result<(), Erreur> {
    let f = a.fiche(srv, pseudo);
    a.demande += 1;
    let demande = a.demande;
    let actions = a.envoyer(de(id, demande_vers(demande, f)));
    a.derouler(srv, actions);
    a.demandees.remove(&demande).expect("demande sans fin")
}

fn demande_vers(demande: u64, a: Resultat) -> Evenement {
    Evenement::Demander {
        demande,
        a,
        message: "Bonjour".into(),
        malgre_ik: false,
    }
}

/// Alice et sa jetable « vente_velo », seule en discussion avec Bob.
fn une_discussion(srv: &mut Serveur) -> (App, App, Id) {
    srv.maintenant = u64::from(JOUR) * JOUR_MS;
    let mut b = App::compte(srv, "bob");
    let mut a = App::compte(srv, "alice");
    let id = a.creer_identite(srv, "vente_velo", 7).unwrap();
    assert_eq!(demander_au_nom(srv, &mut a, id, "bob"), Ok(()));
    for d in b.relever(srv).unwrap() {
        assert_eq!(b.accepter(srv, &d), Ok(()));
    }
    a.derouler(srv, Vec::new());
    b.derouler(srv, Vec::new());
    assert_eq!(a.ajoutee(id).jeu.contacts.len(), 1);
    (a, b, id)
}

/// D42-177 : bloquée d'une identité, la personne n'écrit plus à Bob d'aucune autre, même créée
/// plus tard ; rien ne part. Celle que Bob avait acceptée continue, sans mention.
#[test]
fn bloquee_d_une_identite_aucune_autre_n_envoie_de_demande() {
    let mut srv = Serveur::nouveau();
    let (mut a, mut b, id) = deux_discussions(&mut srv);
    assert_eq!(bloquer_contact(&mut srv, &mut b, a.ik()), Ok(()));
    echanger(&mut srv, &mut [&mut a, &mut b]);
    let p = a.coffre();
    assert_eq!(
        (&p.premiere.bloque_par, &p.interdits),
        (&vec![b.ik()], &vec![b.ik()])
    );
    let velo = &a.ajoutee(id).jeu;
    assert!(velo.bloque_par.is_empty() && velo.conversations.len() == 1);
    assert!(a.m.conversations_de(id).unwrap().en_conversation(&b.ik()));
    // Déjà en discussion : pas « Tu as été bloqué », ce serait faux.
    let e = demander_au_nom(&mut srv, &mut a, id, "bob");
    assert_eq!(e, Err(Erreur::DejaDemande));
    assert_eq!(a.quitter(&mut srv, b.ik()), Ok(()));
    a.t += JOUR_MS;
    srv.maintenant += JOUR_MS;
    srv.identites_emises.clear();
    a.fiche(&mut srv, "bob");
    let neuve = a.creer_identite(&mut srv, "alice_pro", 0).unwrap();
    let n = depots(&srv, &b);
    let e = demander_au_nom(&mut srv, &mut a, neuve, "bob");
    assert_eq!((e, depots(&srv, &b)), (Err(Erreur::BloquePar), n));
    // L'identité supprimée, l'interdit reste.
    assert_eq!(a.supprimer_identite(&mut srv, neuve), Some(Ok(neuve)));
    assert_eq!(a.coffre().interdits, [b.ik()]);
}

/// D42-291 : l'identité jetable que Bob a bloquée, supprimée puis recréée, ne lui redemande rien.
#[test]
fn jetable_recreee_apres_le_blocage_n_envoie_pas_de_demande() {
    let mut srv = Serveur::nouveau();
    let (mut a, mut b, id) = une_discussion(&mut srv);
    let ik = ik_ajoutee(&a, id);
    assert_eq!(bloquer_contact(&mut srv, &mut b, ik), Ok(()));
    echanger(&mut srv, &mut [&mut a, &mut b]);
    assert_eq!(a.supprimer_identite(&mut srv, id), Some(Ok(id)));
    a.t += JOUR_MS;
    srv.maintenant += JOUR_MS;
    srv.identites_emises.clear();
    a.fiche(&mut srv, "bob");
    let neuve = a.creer_identite(&mut srv, "vente_velo2", 7).unwrap();
    let n = depots(&srv, &b);
    let e = demander_au_nom(&mut srv, &mut a, neuve, "bob");
    assert_eq!((e, depots(&srv, &b)), (Err(Erreur::BloquePar), n));
}

/// Alice bloque Bob depuis sa première identité : sa demande à « vente_velo » est jetée.
#[test]
fn demandes_d_une_ik_bloquee_jetees_pour_toutes_mes_identites() {
    let mut srv = Serveur::nouveau();
    let (mut a, mut b, _) = deux_discussions(&mut srv);
    assert_eq!(bloquer_contact(&mut srv, &mut a, b.ik()), Ok(()));
    // Bob, app modifiée, a oublié « vente_velo » et redemande.
    let f = b.fiche(&mut srv, "vente_velo");
    ailleurs(&b.coffre, |p| {
        p.premiere.contacts.clear();
        p.premiere.conversations.clear();
    });
    let mut b = App::page("bob", b.coffre.clone(), None);
    b.t = a.t;
    assert_eq!(b.trouvable(&mut srv), Ok(()));
    assert_eq!(b.demander(&mut srv, &f, "encore"), Ok(()));
    a.demande += 1;
    let demande = a.demande;
    let id = a.coffre().identites[0].id;
    let actions = a.envoyer(de(id, Evenement::Relever { demande }));
    a.derouler(&mut srv, actions);
    assert_eq!(a.relevees.remove(&demande), Some(Ok(Vec::new())));
}

/// Mise hors ligne, l'identité bloquée ne l'a pas appris : sa boîte est regardée avant la demande.
#[test]
fn blocage_d_une_identite_hors_ligne_appris_avant_la_demande_d_une_autre() {
    let mut srv = Serveur::nouveau();
    let (mut a, mut b, id) = une_discussion(&mut srv);
    let ik = ik_ajoutee(&a, id);
    assert_eq!(a.hors_ligne(&mut srv, id, true), Ok(()));
    assert_eq!(bloquer_contact(&mut srv, &mut b, ik), Ok(()));
    let f = a.fiche(&mut srv, "bob");
    let n = depots(&srv, &b);
    srv.journal.clear();
    assert_eq!(a.demander(&mut srv, &f, "Bonjour"), Err(Erreur::BloquePar));
    assert_eq!(depots(&srv, &b), n);
    assert_eq!(srv.journal, ["coffre"], "rien n'est demandé à l'annuaire");
    let velo = a.ajoutee(id).jeu;
    assert!(velo.conversations.is_empty() && velo.bloque_par == [b.ik()]);
    assert_eq!(a.coffre().interdits, [b.ik()]);
    // Rouverte, elle montre la mention.
    assert_eq!(a.hors_ligne(&mut srv, id, false), Ok(()));
    assert_eq!(a.ouvrir_identite(&mut srv, id), Ok(id));
    assert!(!a.m.conversations_de(id).unwrap().avec(&b.ik()));
    assert_eq!(a.ajoutee(id).jeu.bloque_par, [b.ik()]);
}

#[test]
fn identite_hors_ligne_pas_bloquee_la_demande_d_une_autre_part() {
    let mut srv = Serveur::nouveau();
    let (mut a, mut b, id) = une_discussion(&mut srv);
    assert_eq!(a.hors_ligne(&mut srv, id, true), Ok(()));
    let f = a.fiche(&mut srv, "bob");
    assert_eq!(a.demander(&mut srv, &f, "Bonjour"), Ok(()));
    assert_eq!(b.relever(&mut srv).unwrap().len(), 1);
    assert_eq!(a.ajoutee(id).jeu.conversations.len(), 1);
}

/// Sans réponse de la boîte, rien ne part : la connexion perdue, muette, ou l'app fermée.
#[test]
fn boite_de_l_identite_hors_ligne_illisible_la_demande_attend() {
    let mut srv = Serveur::nouveau();
    let (mut a, b, id) = une_discussion(&mut srv);
    assert_eq!(a.hors_ligne(&mut srv, id, true), Ok(()));
    let f = a.fiche(&mut srv, "bob");
    let n = depots(&srv, &b);
    a.hors_reseau = true;
    assert_eq!(a.demander(&mut srv, &f, "x"), Err(Erreur::Reseau));
    a.hors_reseau = false;

    let fin = |a: &mut App, e: Evenement| -> Vec<Result<(), Erreur>> {
        let l = a.envoyer(e).into_iter();
        l.filter_map(|x| match x {
            Action::Demandee { resultat, .. } => Some(resultat),
            _ => None,
        })
        .collect()
    };
    let (_, actions) = a.lancer_demande(&f, "x");
    assert_eq!(actions.len(), 2, "se connecter, et le délai");
    // Une seconde demande pendant ce temps : refusée.
    let (_, l) = a.lancer_demande(&f, "y");
    assert!(matches!(
        l[..],
        [Action::Demandee {
            resultat: Err(Erreur::EnCours),
            ..
        }]
    ));
    assert_eq!(fin(&mut a, Evenement::Heure), []);
    a.horloge += 15_000;
    assert_eq!(fin(&mut a, Evenement::Heure), [Err(Erreur::Reseau)]);

    a.lancer_demande(&f, "x");
    assert_eq!(fin(&mut a, Evenement::Fermer), [Err(Erreur::Ferme)]);
    assert_eq!(depots(&srv, &b), n);
}

/// Remise en ligne pendant ce temps, l'identité répond elle-même : une seule connexion à son nom.
#[test]
fn identite_remise_en_ligne_pendant_la_verification() {
    let mut srv = Serveur::nouveau();
    let (mut a, _b, id) = une_discussion(&mut srv);
    assert_eq!(a.hors_ligne(&mut srv, id, true), Ok(()));
    let f = a.fiche(&mut srv, "bob");
    let (demande, _) = a.lancer_demande(&f, "x");
    assert_eq!(a.hors_ligne(&mut srv, id, false), Ok(()));
    // Pas encore rouverte.
    assert_eq!(a.demandees.remove(&demande), Some(Err(Erreur::Reseau)));
    assert_eq!(a.ouvrir_identite(&mut srv, id), Ok(id));
    assert_eq!(a.demander(&mut srv, &f, "x"), Ok(()));
}

#[test]
fn au_dela_de_500_interdits_les_plus_anciens_oublies() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    lier(&mut srv, &mut a, &mut b);
    ailleurs(&b.coffre, |p| {
        p.interdits = (0..500u16)
            .map(|n| [n.to_be_bytes(); 16].concat().try_into().unwrap())
            .collect()
    });
    assert_eq!(bloquer_contact(&mut srv, &mut a, b.ik()), Ok(()));
    echanger(&mut srv, &mut [&mut a, &mut b]);
    let l = b.coffre().interdits;
    assert_eq!((l.len(), l[499]), (500, a.ik()));
    assert_eq!(l[0][..2], [0, 1]);
}

/// En ligne mais sans réseau, une identité peut ignorer qu'elle est bloquée : la demande attend.
#[test]
fn discussion_d_une_identite_en_ligne_pas_a_jour_la_demande_attend() {
    let mut srv = Serveur::nouveau();
    let (mut a, _b, id) = une_discussion(&mut srv);
    let f = a.fiche(&mut srv, "bob");
    let connexion = a.ajouts[&id].connexion.unwrap();
    let e = conversations::Evenement::Fermee {
        connexion,
        code: 1006,
    };
    a.envoyer(de(id, Evenement::Conversations(e)));
    assert_eq!(a.demander(&mut srv, &f, "x"), Err(Erreur::Reseau));
}

/// Clé publique d'une puce, tirée d'une graine.
fn puce(graine: u8) -> preuve::ClePub {
    let c = p256::ecdsa::SigningKey::from_slice(&[graine; 32]).unwrap();
    let p = c.verifying_key().to_sec1_point(false);
    p.as_bytes().try_into().unwrap()
}

fn reconnaitre(srv: &mut Serveur, b: &mut App, ik: Ik) -> Result<(), Erreur> {
    b.demande += 1;
    let demande = b.demande;
    let reconnue = Reconnue::nouvelle(ik, puce(10), Some(puce(20))).unwrap();
    b.modifier(srv, Evenement::Reconnaitre { demande, reconnue })
}

fn perdre(srv: &mut Serveur, b: &mut App, ik: Ik) -> Result<(), Erreur> {
    b.demande += 1;
    let demande = b.demande;
    b.modifier(srv, Evenement::PerdreBouclier { demande, ik })
}

fn bouclier(b: &App, ik: &Ik) -> Option<Bouclier> {
    let l = b.coffre().premiere.contacts;
    l.iter().find(|c| c.ik() == ik)?.bouclier().cloned()
}

/// D42-197 : posé par la personne qui reconnaît, perdu, puis reconfirmé.
#[test]
fn bouclier_pose_perdu_reconfirme() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    assert_eq!(
        reconnaitre(&mut srv, &mut b, a.ik()),
        Err(REFUSEE),
        "pas un contact"
    );
    lier(&mut srv, &mut a, &mut b);
    assert_eq!(perdre(&mut srv, &mut b, a.ik()), Ok(()));
    assert_eq!(
        bouclier(&b, &a.ik()),
        None,
        "jamais confirmée : rien à perdre"
    );
    assert_eq!(reconnaitre(&mut srv, &mut b, a.ik()), Ok(()));
    let posee = bouclier(&b, &a.ik());
    assert!(matches!(posee, Some(Bouclier::Reconnue(_))));
    assert_eq!(perdre(&mut srv, &mut b, a.ik()), Ok(()));
    assert_eq!(bouclier(&b, &a.ik()), Some(Bouclier::Perdu));
    assert_eq!(reconnaitre(&mut srv, &mut b, a.ik()), Ok(()));
    assert_eq!(bouclier(&b, &a.ik()), posee);
}

/// Conversation refaite avec le même compte, peut-être depuis un autre téléphone : à reconfirmer,
/// jamais effacé en silence.
#[test]
fn bouclier_perdu_quand_la_conversation_est_refaite() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    lier(&mut srv, &mut a, &mut b);
    assert_eq!(reconnaitre(&mut srv, &mut b, a.ik()), Ok(()));
    // La conversation est perdue des deux côtés, le contact reste.
    for x in [&a, &b] {
        ailleurs(&x.coffre, |p| p.premiere.conversations.clear());
    }
    let mut b = b.second(&mut srv);
    let mut a = a.second(&mut srv);
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    assert_eq!(bouclier(&b, &a.ik()), Some(Bouclier::Perdu));
}

/// Champ d'une version future dans un contact : gardé quand le bouclier est posé puis perdu.
#[test]
fn champ_futur_d_un_contact_garde_quand_le_bouclier_change() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    lier(&mut srv, &mut a, &mut b);
    {
        let mut c = b.coffre.borrow_mut();
        let j = String::from_utf8(c.1.clone()).unwrap();
        let futur = j.replacen(r#","verifie""#, r#","futur":{"n":1},"verifie""#, 1);
        assert_ne!(j, futur);
        *c = (c.0 + 1, futur.into_bytes());
    }
    let mut b = b.second(&mut srv);
    let garde = |b: &App| {
        let j = String::from_utf8(b.coffre.borrow().1.clone()).unwrap();
        j.contains(r#","futur":{"n":1}}"#)
    };
    assert_eq!(reconnaitre(&mut srv, &mut b, a.ik()), Ok(()));
    assert!(matches!(bouclier(&b, &a.ik()), Some(Bouclier::Reconnue(_))));
    assert!(garde(&b));
    assert_eq!(perdre(&mut srv, &mut b, a.ik()), Ok(()));
    assert_eq!(bouclier(&b, &a.ik()), Some(Bouclier::Perdu));
    assert!(garde(&b));
}

/// Seul un jeton « identité » vraiment pris prive d'identité pour la journée : ni un débit dépassé,
/// ni la limite des autres jetons.
#[test]
fn jetons_refuses_un_moment_l_identite_du_jour_reste_possible() {
    for refus in [vec!["rate"], vec!["limit"; 10]] {
        let mut srv = Serveur::nouveau();
        srv.identite_unique = true;
        srv.jetons_refuses = refus.clone();
        let mut a = App::neuve("alice");
        let _ = a.inscrire(&mut srv, Niveau::Trouvable);
        srv.jetons_refuses.clear();
        assert!(a.creer_identite(&mut srv, "vente", 7).is_ok(), "{refus:?}");
    }
}

/// Réseau coupé puis app tuée avant le dépôt : la demande est montrée « pas envoyée », et se refait.
#[test]
fn demande_jamais_deposee_montree_pas_envoyee_et_refaite() {
    use conversations::Sortante;
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let b = App::compte(&mut srv, "bob");
    let f = a.fiche(&mut srv, "bob");
    let etat = |a: &App| a.m.conversations().unwrap().sortante(&b.ik());
    srv.coupee = Some(DEPOT);
    let (_, actions) = a.lancer_demande(&f, "Salut");
    a.derouler(&mut srv, actions);
    assert_eq!(etat(&a), Some(Sortante::EnAttente), "envoi en cours");
    srv.coupee = None;
    let mut a = a.recharger_inscrit(&mut srv);
    a.attendre(&mut srv, 3_600_000);
    assert_eq!(etat(&a), Some(Sortante::PasEnvoyee));
    assert_eq!(depots(&srv, &b), 0);
    let f = a.fiche(&mut srv, "bob");
    assert_eq!(a.demander(&mut srv, &f, "Salut"), Ok(()));
    assert_eq!(depots(&srv, &b), 1);
    let a = a.recharger_inscrit(&mut srv);
    assert_eq!(etat(&a), Some(Sortante::EnAttente));
}

/// Ma demande n'est jamais partie et l'autre me demande : la sienne n'est pas jetée au profit de
/// la mienne, qu'il ne recevra pas.
#[test]
fn demande_croisee_avec_une_demande_jamais_deposee_aboutit() {
    for petite_demande in [true, false] {
        let mut srv = Serveur::nouveau();
        let x = App::compte(&mut srv, "alice");
        let y = App::compte(&mut srv, "bob");
        let (mut a, mut b) = if (x.ik() < y.ik()) == petite_demande {
            (x, y)
        } else {
            (y, x)
        };
        let f = a.fiche(&mut srv, b.pseudo);
        srv.coupee = Some(DEPOT);
        let (_, actions) = a.lancer_demande(&f, "Salut");
        a.derouler(&mut srv, actions);
        srv.coupee = None;
        let mut a = a.recharger_inscrit(&mut srv);
        let f = b.fiche(&mut srv, a.pseudo);
        assert_eq!(b.demander(&mut srv, &f, "Bonjour"), Ok(()));
        let l = a.relever(&mut srv).unwrap();
        assert_eq!(l.len(), 1);
        assert_eq!(a.accepter(&mut srv, &l[0]), Ok(()));
        parler(&mut srv, &mut a, &mut b);
        assert_eq!(a.m.conversations().unwrap().sortante(&b.ik()), None);
    }
}

// ------------------------------------------------------------ laissez-passer des boîtes (D42-228)

/// Le temps passe au serveur et au téléphone, une échéance toutes les 30 s.
fn passer(srv: &mut Serveur, a: &mut App, ms: u64) {
    for _ in 0..ms / 30_000 {
        srv.maintenant += 30_000;
        a.heure(srv, 30_000);
        let e = conversations::Evenement::Heure;
        let actions = a.envoyer(Evenement::Conversations(e));
        a.derouler(srv, actions);
    }
}

/// Laissez-passer présentés par une connexion.
fn presentes(srv: &Serveur, numero: usize) -> Vec<Vec<u8>> {
    let l = srv.presentes.iter().filter(|x| x.0 == numero);
    l.map(|x| x.1.clone()).collect()
}

fn couper(srv: &mut Serveur, a: &mut App, code: u16) {
    let connexion = a.connexion.take().unwrap();
    let e = conversations::Evenement::Fermee { connexion, code };
    let actions = a.envoyer(Evenement::Conversations(e));
    a.derouler(srv, actions);
}

/// Le faux serveur refuse tout message d'une connexion avant son laissez-passer.
#[test]
fn laissez_passer_un_par_identite_un_lot_pour_toutes() {
    let mut srv = Serveur::nouveau();
    let (a, b, id) = deux_discussions(&mut srv);
    let l = [a.numero, a.ajouts[&id].numero, b.numero].map(|n| presentes(&srv, n));
    assert!(l.iter().all(|l| l.len() == 1), "{:?}", l.map(|l| l.len()));
    assert!(l[0] != l[1] && l[0] != l[2]);
    assert_eq!(srv.lots.len(), 2);
    // La demande du compte ne porte ni le jeton, ni l'identité.
    assert!(
        a.ajouts[&id]
            .sorti
            .iter()
            .all(|o| !contient(o, b"requetes"))
    );
}

#[test]
fn laissez_passer_renouvele_sans_couper_a_un_moment_tire() {
    let mut srv = Serveur::nouveau();
    let (mut a, _b, id) = deux_discussions(&mut srv);
    let (connexion, n) = (a.connexion, [a.numero, a.ajouts[&id].numero]);
    passer(&mut srv, &mut a, 29 * 60_000);
    assert_eq!((srv.lots.len(), presentes(&srv, n[0]).len()), (2, 1));
    passer(&mut srv, &mut a, 30 * 60_000);
    assert_eq!(srv.lots.len(), 3);
    for n in n {
        let l = presentes(&srv, n);
        assert!(l.len() == 2 && l[0] != l[1]);
    }
    assert_eq!(a.connexion, connexion);
    // Jamais deux lots par demi-heure.
    passer(&mut srv, &mut a, 5 * 3_600_000);
    assert!((12..=13).contains(&srv.lots.len()), "{}", srv.lots.len());
    assert_eq!((a.connexion, a.cles_differentes), (connexion, 0));
}

#[test]
fn laissez_passer_represente_a_la_reconnexion_et_a_la_reouverture() {
    let mut srv = Serveur::nouveau();
    let (mut a, _b, id) = deux_discussions(&mut srv);
    couper(&mut srv, &mut a, 1006);
    passer(&mut srv, &mut a, 60_000);
    let l = presentes(&srv, a.numero);
    assert!(l.len() == 2 && l[0] == l[1]);
    let avant = [
        l[0].clone(),
        presentes(&srv, a.ajouts[&id].numero)[0].clone(),
    ];
    // App fermée, réveillée par une notification : rien à demander.
    srv.coupee = Some(PASSES);
    let mut a = a.recharger_inscrit(&mut srv);
    assert_eq!(a.ouvrir_identite(&mut srv, id), Ok(id));
    let apres = [a.numero, a.ajouts[&id].numero].map(|n| presentes(&srv, n)[0].clone());
    assert_eq!((avant == apres, srv.lots.len()), (true, 2));
    // Une heure après, il en faut d'autres.
    srv.coupee = None;
    srv.maintenant += 3_600_000;
    a.t += 3_600_000;
    let a = a.recharger_inscrit(&mut srv);
    assert!(!apres.contains(&presentes(&srv, a.numero)[0]));
}

/// Un serveur qui annonce à la connexion une autre clé que celle de la session ne reçoit rien.
#[test]
fn laissez_passer_d_une_autre_cle_jamais_presente() {
    let mut srv = Serveur::nouveau();
    let (mut a, mut b, _) = deux_discussions(&mut srv);
    srv.cle_marquee = true;
    // L'autre identité, déjà ouverte sous la vraie clé, peut renouveler le sien entre-temps.
    let avant = presentes(&srv, a.numero).len();
    couper(&mut srv, &mut a, 1006);
    passer(&mut srv, &mut a, 5 * 60_000);
    assert_eq!(presentes(&srv, a.numero).len(), avant);
    assert!(a.cles_differentes > 0);
    srv.cle_marquee = false;
    passer(&mut srv, &mut a, 10 * 60_000);
    parler(&mut srv, &mut a, &mut b);
}

/// Signatures en panne plus d'une heure : la connexion finit, rien n'est perdu, tout repart.
#[test]
fn laissez_passer_en_panne_rien_n_est_perdu() {
    let mut srv = Serveur::nouveau();
    let (mut a, mut b, _) = deux_discussions(&mut srv);
    srv.panne = Some(PASSES);
    passer(&mut srv, &mut a, 60 * 60_000);
    couper(&mut srv, &mut a, 4008);
    passer(&mut srv, &mut a, 30 * 60_000);
    assert_eq!((a.connexion, presentes(&srv, a.numero).len()), (None, 1));
    srv.panne = None;
    passer(&mut srv, &mut a, 6 * 60_000);
    assert_eq!(presentes(&srv, a.numero).len(), 2);
    parler(&mut srv, &mut a, &mut b);
}

/// « Se déconnecter » : plus rien n'est demandé ni gardé.
#[test]
fn laissez_passer_oublies_a_la_deconnexion() {
    let mut srv = Serveur::nouveau();
    let (mut a, _b, _) = deux_discussions(&mut srv);
    let actions = a.envoyer(Evenement::Fermer);
    a.derouler(&mut srv, actions);
    let (lots, gardes) = (srv.lots.len(), a.gardes);
    passer(&mut srv, &mut a, 3_600_000);
    assert_eq!((srv.lots.len(), a.gardes), (lots, gardes));
}

fn signaler(srv: &mut Serveur, x: &mut App, ik: Ik) -> Result<(), Erreur> {
    signaler_avec(srv, x, ik, 0)
}

fn signaler_avec(srv: &mut Serveur, x: &mut App, ik: Ik, photos: u8) -> Result<(), Erreur> {
    x.demande += 1;
    let demande = x.demande;
    let e = Evenement::Signaler {
        demande,
        ik,
        motif: Motif::Arnaque,
        texte: Box::new([0xA5; TAILLE_TEXTE_SCELLE]),
        photos,
        canal: None,
        puis: None,
    };
    let actions = x.envoyer(e);
    x.derouler(srv, actions);
    x.demandees.remove(&demande).expect("signalement sans fin")
}

/// Une demande reçue, un contact que l'on a accepté, un contact qui nous a accepté : chacun se signale ;
/// personne d'autre.
#[test]
fn signaler_qui_nous_a_parle() {
    let mut srv = Serveur::nouveau();
    srv.signalements = true;
    let mut a = App::compte(&mut srv, "alice");
    srv.jetons_signalement = 0;
    let mut b = App::compte(&mut srv, "bob");
    let inconnu = [9; 32];
    assert_eq!(signaler(&mut srv, &mut b, a.ik()), Err(Erreur::JamaisParle));
    let l = demander_a(&mut srv, &mut a, "bob", &mut b);
    // L'autre n'a encore rien signé pour nous.
    assert_eq!(signaler(&mut srv, &mut a, b.ik()), Err(Erreur::JamaisParle));
    assert_eq!(signaler(&mut srv, &mut b, a.ik()), Ok(()));
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    parler(&mut srv, &mut a, &mut b);
    assert_eq!(signaler(&mut srv, &mut b, a.ik()), Ok(()));
    assert_eq!(signaler(&mut srv, &mut a, b.ik()), Ok(()));
    assert_eq!(
        signaler(&mut srv, &mut a, inconnu),
        Err(Erreur::JamaisParle)
    );
    assert_eq!(srv.signales.len(), 3);
    for (s, vise, auteur) in [(1, a.ik(), b.ik()), (2, b.ik(), a.ik())] {
        let s = &srv.signales[s];
        let oct = |k: &str| unb64u(s[k].as_str().unwrap()).unwrap();
        assert_eq!(
            (oct("vise"), oct("auteur")),
            (vise.to_vec(), auteur.to_vec())
        );
        let parle = Parle {
            jour: s["jour_parle"].as_u64().unwrap() as u32,
            sig: oct("parle").try_into().unwrap(),
        };
        assert!(parle.vaut(&vise, &auteur, JOUR));
        assert_eq!((&s["motif"], &s["jour"]), (&json!(2), &json!(JOUR)));
    }
    // Pris d'avance, en une fois : aucune émission ne suit un signalement.
    assert_eq!(srv.jetons_signalement, 3);
}

/// Serveur fermé aux signalements : rien ne lui en est demandé, tout le reste marche.
#[test]
fn signalements_fermes_rien_ne_part() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let mut b = App::compte(&mut srv, "bob");
    lier(&mut srv, &mut a, &mut b);
    assert_eq!(signaler(&mut srv, &mut a, b.ik()), Err(Erreur::SansJeton));
    assert!(a.chercher(&mut srv, "bob").unwrap().is_some());
    assert!(srv.signales.is_empty());
}

/// Trois dans la journée, puis plus : les recherches continuent, même app relancée.
#[test]
fn trois_signalements_par_jour() {
    let mut srv = Serveur::nouveau();
    srv.signalements = true;
    let mut a = App::compte(&mut srv, "alice");
    srv.jetons_signalement = 0;
    let mut b = App::compte(&mut srv, "bob");
    lier(&mut srv, &mut a, &mut b);
    for attendu in [Ok(()), Ok(()), Ok(()), Err(Erreur::SansJeton)] {
        assert_eq!(signaler(&mut srv, &mut a, b.ik()), attendu);
    }
    let mut a = a.recharger_inscrit(&mut srv);
    assert_eq!(signaler(&mut srv, &mut a, b.ik()), Err(Erreur::SansJeton));
    assert!(a.chercher(&mut srv, "bob").unwrap().is_some());
}

/// Un autre appareil a pris ceux du jour : le reste de la réserve vient sans eux.
#[test]
fn signalements_du_jour_pris_ailleurs() {
    let mut srv = Serveur::nouveau();
    srv.signalements = true;
    srv.jetons_signalement = 3;
    let mut a = App::compte(&mut srv, "alice");
    srv.jetons_signalement = 0;
    let mut b = App::compte(&mut srv, "bob");
    lier(&mut srv, &mut a, &mut b);
    assert_eq!(signaler(&mut srv, &mut a, b.ik()), Err(Erreur::SansJeton));
    assert_eq!(signaler(&mut srv, &mut b, a.ik()), Ok(()));
}

/// Compte bloqué après signalements : ni recherche ni demande, plus d'identité au deuxième blocage ; signaler et rester
/// trouvable, toujours.
#[test]
fn bloquee_signale_encore() {
    let mut srv = Serveur::nouveau();
    srv.signalements = true;
    let mut a = App::compte(&mut srv, "alice");
    srv.jetons_signalement = 0;
    let mut b = App::compte(&mut srv, "bob");
    srv.jetons_signalement = 0;
    let _c = App::compte(&mut srv, "carole");
    lier(&mut srv, &mut a, &mut b);
    let f = a.fiche(&mut srv, "carole");
    for limite in [1, 2] {
        srv.jetons_signalement = 0;
        srv.limite = limite;
        a.jetons = None;
        a = a.rouvrir();
        let refusee = Err(refus(403, "limited"));
        assert_eq!(a.trouvable(&mut srv), Ok(()));
        assert_eq!(gardes(&a).map(|l| l.len()), [0, 0]);
        assert_eq!(a.chercher(&mut srv, "bob").map(|_| ()), refusee.clone());
        // Une fixe ; puis une jetable : la réserve sait déjà qu'il n'y aura plus de jeton aujourd'hui.
        let (nom, jours) = [("vente_velo", 0), ("annonce", 7)][usize::from(limite) - 1];
        let creee = a.creer_identite(&mut srv, nom, jours).map(|_| ());
        assert_eq!(
            creee,
            if limite == 1 {
                Ok(())
            } else {
                Err(Erreur::SansJeton)
            }
        );
        assert_eq!(signaler(&mut srv, &mut a, b.ik()), Ok(()));
        assert_eq!(a.demander(&mut srv, &f, "x"), refusee);
    }
    // Levé : la même demande passe.
    srv.limite = 0;
    assert_eq!(a.demander(&mut srv, &f, "x"), Ok(()));
}

/// Au nom d'une identité ajoutée : sa clé, pas celle de la première ; sa fin n'est pas celle d'une création.
#[test]
fn signaler_au_nom_d_une_identite_ajoutee() {
    let mut srv = Serveur::nouveau();
    srv.signalements = true;
    let mut b = App::compte(&mut srv, "bob");
    srv.jetons_signalement = 0;
    let mut a = App::compte(&mut srv, "alice");
    let id = a.creer_identite(&mut srv, "vente_velo", 0).unwrap();
    assert_eq!(demander_au_nom(&mut srv, &mut a, id, "bob"), Ok(()));
    let l = b.relever(&mut srv).unwrap();
    assert_eq!(b.accepter(&mut srv, &l[0]), Ok(()));
    a.derouler(&mut srv, Vec::new());
    a.demande += 1;
    let demande = a.demande;
    let e = || Evenement::Signaler {
        demande,
        ik: b.ik(),
        motif: Motif::Arnaque,
        texte: Box::new([0xA5; TAILLE_TEXTE_SCELLE]),
        photos: 0,
        canal: None,
        puis: None,
    };
    for (pour, attendu) in [(None, Err(Erreur::JamaisParle)), (Some(id), Ok(()))] {
        let actions = a.envoyer(match pour {
            None => e(),
            Some(id) => de(id, e()),
        });
        a.derouler(&mut srv, actions);
        assert_eq!(a.demandees.remove(&demande), Some(attendu));
    }
    assert!(a.identites.is_empty());
    let auteur = unb64u(srv.signales[0]["auteur"].as_str().unwrap()).unwrap();
    assert!(auteur != a.ik());
    assert_eq!(auteur, srv.fiches["vente_velo"].ik);
}

fn finie(srv: &mut Serveur, x: &mut App, pour: Option<Id>, e: Evenement) -> Result<(), Erreur> {
    let actions = x.envoyer(match pour {
        None => e,
        Some(id) => de(id, e),
    });
    x.derouler(srv, actions);
    x.demandees.remove(&x.demande).expect("sans fin")
}

fn lire_limite(srv: &mut Serveur, x: &mut App, pour: Option<Id>) -> Result<(), Erreur> {
    x.demande += 1;
    let demande = x.demande;
    finie(srv, x, pour, Evenement::LireLimite { demande })
}

fn contester(srv: &mut Serveur, x: &mut App, pour: Option<Id>) -> Result<(), Erreur> {
    x.demande += 1;
    let demande = x.demande;
    let texte = Box::new([0xA5; TAILLE_TEXTE_SCELLE]);
    finie(srv, x, pour, Evenement::Contester { demande, texte })
}

#[test]
fn blocage_lu_puis_conteste_une_fois() {
    let mut srv = Serveur::nouveau();
    let mut a = App::compte(&mut srv, "alice");
    let ferme = Err(refus(404, "not_found"));
    assert_eq!(lire_limite(&mut srv, &mut a, None), ferme);
    assert_eq!(contester(&mut srv, &mut a, None), ferme);

    srv.signalements = true;
    assert_eq!(lire_limite(&mut srv, &mut a, None), Ok(()));
    assert_eq!(a.m.limite(None), None);
    assert_eq!(contester(&mut srv, &mut a, None), ferme, "rien à contester");

    srv.blocage = json!({
        "niveau": 1, "motif": 2, "debut": 1_765_756_800, "fin": 1_765_843_200,
        "etat": "en_cours", "contestation": "",
    });
    assert_eq!(lire_limite(&mut srv, &mut a, None), Ok(()));
    let mut attendue = Limite {
        niveau: 1,
        motif: Motif::Arnaque,
        debut: 1_765_756_800,
        fin: 1_765_843_200,
        etat: EtatLimite::EnCours,
        contestation: Contestation::Aucune,
    };
    assert_eq!(a.m.limite(None), Some(&attendue));
    assert_eq!(contester(&mut srv, &mut a, None), Ok(()));
    attendue.contestation = Contestation::Attend;
    assert_eq!(a.m.limite(None), Some(&attendue));
    let deja = Err(refus(409, "deja_contestee"));
    assert_eq!(contester(&mut srv, &mut a, None), deja);
    assert_eq!(srv.contestees.len(), 1);

    // Levé : il n'en reste rien ici.
    srv.blocage = json!({});
    assert_eq!(lire_limite(&mut srv, &mut a, None), Ok(()));
    assert_eq!(a.m.limite(None), None);
    // Réponse tordue : refusée, rien d'inventé.
    srv.blocage = json!({
        "niveau": 9, "motif": 2, "debut": 0, "fin": 0, "etat": "en_cours", "contestation": "",
    });
    let r = lire_limite(&mut srv, &mut a, None);
    assert_eq!(r, Err(Erreur::Annuaire(annuaire::Erreur::ReponseInvalide)));
    assert_eq!(a.m.limite(None), None);
}

/// Chaque mot du serveur dit une seule chose ; ce qu'il ne dit jamais est refusé, pas deviné.
#[test]
fn blocage_mots_du_serveur() {
    use Contestation::*;
    use EtatLimite::*;
    let lire = |change: Value| {
        let mut o = json!({
            "niveau": 1, "motif": 1, "debut": 0, "fin": 0, "etat": "en_cours", "contestation": "",
        });
        let neufs = change.as_object().unwrap().clone();
        o.as_object_mut().unwrap().extend(neufs);
        annuaire::lire_limite(&annuaire::Reponse {
            statut: 200,
            date_ms: None,
            corps: &serde_json::to_vec(&o).unwrap(),
        })
    };
    for (mot, etat) in [
        ("en_cours", EnCours),
        ("a_decider", ADecider),
        ("leve", Leve),
        ("garde", Garde),
        ("banni", Banni),
    ] {
        let l = lire(json!({ "etat": mot })).unwrap().unwrap();
        assert_eq!(l.etat, etat);
    }
    for (mot, c) in [("", Aucune), ("attend", Attend), ("repondue", Repondue)] {
        let l = lire(json!({ "contestation": mot })).unwrap().unwrap();
        assert_eq!(l.contestation, c);
    }
    for (n, motif) in [
        (1, Motif::Harcelement),
        (2, Motif::Arnaque),
        (3, Motif::FauxNom),
        (4, Motif::Sexuel),
        (5, Motif::Enfant),
        (6, Motif::Autre),
    ] {
        assert_eq!(lire(json!({ "motif": n })).unwrap().unwrap().motif, motif);
    }
    for niveau in 1..=4 {
        let l = lire(json!({ "niveau": niveau })).unwrap().unwrap();
        assert_eq!(l.niveau, niveau);
    }
    for tordue in [
        json!({ "niveau": 0 }),
        json!({ "niveau": 5 }),
        json!({ "motif": 0 }),
        json!({ "motif": 7 }),
        json!({ "etat": "autre" }),
        json!({ "contestation": "autre" }),
        json!({ "contestation": null }),
    ] {
        let r = lire(tordue.clone());
        assert_eq!(r, Err(annuaire::Erreur::ReponseInvalide), "{tordue}");
    }
}

/// Contestation refusée ou coupée : rien n'est dit « en attente », et on peut la refaire.
#[test]
fn blocage_contestation_ratee_ne_compte_pas() {
    let mut srv = Serveur::nouveau();
    srv.signalements = true;
    let mut a = App::compte(&mut srv, "alice");
    srv.blocage = json!({
        "niveau": 1, "motif": 2, "debut": 0, "fin": 3600, "etat": "en_cours", "contestation": "",
    });
    assert_eq!(lire_limite(&mut srv, &mut a, None), Ok(()));
    let contestation = |a: &App| a.m.limite(None).unwrap().contestation;
    srv.signalements = false;
    let ferme = Err(refus(404, "not_found"));
    assert_eq!(contester(&mut srv, &mut a, None), ferme);
    assert_eq!(contestation(&a), Contestation::Aucune);
    srv.signalements = true;
    srv.coupee = Some("POST limited/contest");
    assert_eq!(contester(&mut srv, &mut a, None), Err(Erreur::Reseau));
    srv.coupee = None;
    assert_eq!(contestation(&a), Contestation::Aucune);
    assert_eq!(contester(&mut srv, &mut a, None), Ok(()));
    assert_eq!(contestation(&a), Contestation::Attend);
}

/// Une identité ajoutée : sa clé, sans session, et rien ne passe à la première.
#[test]
fn blocage_d_une_identite_ajoutee_reste_le_sien() {
    let mut srv = Serveur::nouveau();
    srv.signalements = true;
    let mut a = App::compte(&mut srv, "alice");
    let id = a.creer_identite(&mut srv, "vente_velo", 0).unwrap();
    srv.blocage = json!({
        "niveau": 4, "motif": 5, "debut": 0, "fin": 3600, "etat": "a_decider", "contestation": "",
    });
    assert_eq!(lire_limite(&mut srv, &mut a, Some(id)), Ok(()));
    assert!(a.m.limite(Some(id)).is_some() && a.m.limite(None).is_none());
    assert_eq!(contester(&mut srv, &mut a, Some(id)), Ok(()));
    let ik = unb64u(srv.contestees[0]["ik"].as_str().unwrap()).unwrap();
    assert_eq!(ik, srv.fiches["vente_velo"].ik);
}

/// Deux à la fois : la seconde attend son tour ; fermée en route : elle a sa fin.
#[test]
fn blocage_un_a_la_fois_et_ferme_en_route() {
    let mut srv = Serveur::nouveau();
    srv.signalements = true;
    let mut a = App::compte(&mut srv, "alice");
    a.envoyer(Evenement::LireLimite { demande: 901 });
    let actions = a.envoyer(Evenement::LireLimite { demande: 902 });
    a.derouler(&mut srv, actions);
    assert_eq!(a.demandees.remove(&902), Some(Err(Erreur::EnCours)));
    // La réponse d'une autre requête n'est pas la sienne.
    assert!(a.chercher(&mut srv, "alice").is_ok());
    assert!(!a.demandees.contains_key(&901));
    let actions = a.envoyer(Evenement::Fermer);
    a.derouler(&mut srv, actions);
    assert_eq!(a.demandees.remove(&901), Some(Err(Erreur::Ferme)));
    assert_eq!(lire_limite(&mut srv, &mut a, None), Err(Erreur::Ferme));
}

fn bloquer_geste() -> Geste {
    let nom = "Nom affiché".into();
    Geste::Bloquer { nom }
}

fn signaler_et(x: &mut App, ik: Ik, geste: Geste) -> (u64, Vec<Action>) {
    signaler_photos(x, ik, geste, 0)
}

fn signaler_photos(x: &mut App, ik: Ik, geste: Geste, photos: u8) -> (u64, Vec<Action>) {
    x.demande += 1;
    let e = Evenement::Signaler {
        demande: x.demande,
        ik,
        motif: Motif::Harcelement,
        texte: Box::new([x.demande as u8; TAILLE_TEXTE_SCELLE]),
        photos,
        canal: None,
        puis: Some(geste),
    };
    (x.demande, x.envoyer(e))
}

/// Le jeton des photos vient après le signalement reçu, même relancé entre-temps ; sans lui, elles sont à effacer.
#[test]
fn photos_d_un_signalement_envoyees_ou_effacees() {
    let (mut srv, mut a, ik) = ennuyee(true);
    assert_eq!(signaler(&mut srv, &mut a, ik), Ok(()));
    assert!(a.photos.is_empty(), "rien à envoyer, rien à effacer");
    assert_eq!(signaler_avec(&mut srv, &mut a, ik, 200), Ok(()));
    assert_eq!(srv.signales[1]["photos"], 3, "trois au plus");
    assert_eq!(a.photos, [(ik, Some("photos-2".into()))]);
    srv.coupee = Some("POST reports");
    a.photos.clear();
    assert!(signaler_avec(&mut srv, &mut a, ik, 1).is_err());
    assert!(a.photos.is_empty(), "à refaire : encore utiles");

    // Gardé, puis parti après un arrêt de l'app ; ou oublié au bout de sept jours.
    for tard in [false, true] {
        let (mut srv, mut a, ik) = ennuyee(true);
        let (_, actions) = signaler_photos(&mut a, ik, bloquer_geste(), 2);
        a.derouler(&mut srv, actions);
        let mut a = a.recharger_inscrit(&mut srv);
        assert!(a.photos.is_empty());
        if tard {
            srv.maintenant += 8 * JOUR_MS;
            a.t = srv.maintenant;
            sonner(&mut srv, &mut a, 3_600_000, 2);
            assert_eq!((&a.photos[..], srv.signales.len()), (&[(ik, None)][..], 0));
        } else {
            patienter(&mut srv, &mut a);
            assert_eq!(a.photos, [(ik, Some("photos-1".into()))]);
            assert_eq!(srv.signales[0]["photos"], 2);
        }
    }
}

/// Assez pour l'envoi d'un signalement gardé.
fn patienter(srv: &mut Serveur, x: &mut App) {
    sonner(srv, x, 60_000, 12);
}

fn sonner(srv: &mut Serveur, x: &mut App, ms: u64, n: usize) {
    for _ in 0..n {
        x.heure(srv, ms);
    }
}

fn mes_bloques(x: &App) -> Vec<Ik> {
    x.coffre().bloques
}

/// Alice, qui a accepté la demande de Bob, ou l'a seulement reçue.
fn ennuyee(accepte: bool) -> (Serveur, App, Ik) {
    let mut srv = Serveur::nouveau();
    srv.signalements = true;
    let mut b = App::compte(&mut srv, "bob");
    srv.jetons_signalement = 0;
    let mut a = App::compte(&mut srv, "alice");
    if accepte {
        lier(&mut srv, &mut b, &mut a);
    } else {
        demander_a(&mut srv, &mut b, "alice", &mut a);
    }
    (srv, a, b.ik())
}

/// L'app tuée après chacune de ses actions : bloqué ou refusé, donc signalé ; pour un contact, jamais l'un
/// sans l'autre.
#[test]
fn signaler_puis_agir_tuee_n_importe_ou_la_preuve_reste() {
    for (accepte, geste) in [
        (true, bloquer_geste()),
        (false, bloquer_geste()),
        (false, Geste::Refuser),
    ] {
        for n in 0.. {
            let (mut srv, mut a, ik) = ennuyee(accepte);
            let (_, actions) = signaler_et(&mut a, ik, geste.clone());
            a.arret = Some(n);
            a.derouler(&mut srv, actions);
            let entier = a.arret != Some(0);
            assert!(srv.signales.is_empty(), "parti en même temps que le geste");
            let mut a = a.recharger_inscrit(&mut srv);
            patienter(&mut srv, &mut a);
            let fait = match geste {
                Geste::Bloquer { .. } => mes_bloques(&a) == [ik],
                Geste::Refuser => a.coffre().premiere.refuses == [ik],
            };
            let signale = srv.signales.len() == 1;
            assert!(signale || !fait, "{accepte} {n} : fait sans être signalé");
            assert!(!accepte || signale == fait, "{n} : l'un sans l'autre");
            assert!(!entier || fait && signale, "{accepte} {n}");
            assert!(a.etat().get("signalements").is_none(), "{n} : pas oublié");
            // Rien n'est à refaire.
            let mut a = a.recharger_inscrit(&mut srv);
            patienter(&mut srv, &mut a);
            assert_eq!(srv.signales.len(), usize::from(signale));
            if entier {
                assert!(n > 2, "{n}");
                break;
            }
        }
    }
}

/// Sans réseau, puis avec ; serveur fermé aux signalements : oublié au bout de sept jours.
#[test]
fn signalement_garde_attend_le_reseau_sept_jours_au_plus() {
    let (mut srv, mut a, ik) = ennuyee(true);
    let (d, actions) = signaler_et(&mut a, ik, bloquer_geste());
    a.derouler(&mut srv, actions);
    assert_eq!(a.conv_reponses.remove(&d), Some(Ok(())));
    srv.coupee = Some("POST reports");
    patienter(&mut srv, &mut a);
    assert!(srv.signales.is_empty());
    srv.coupee = None;
    sonner(&mut srv, &mut a, 3_600_000, 2);
    assert_eq!(srv.signales.len(), 1);

    let (mut srv, mut a, ik) = ennuyee(true);
    srv.signalements = false;
    a.jetons = None;
    let mut a = a.recharger_inscrit(&mut srv);
    let (_, actions) = signaler_et(&mut a, ik, bloquer_geste());
    a.derouler(&mut srv, actions);
    patienter(&mut srv, &mut a);
    assert!(a.etat().get("signalements").is_some());
    srv.maintenant += 8 * JOUR_MS;
    a.t = srv.maintenant;
    sonner(&mut srv, &mut a, 3_600_000, 2);
    assert!(a.etat().get("signalements").is_none() && srv.signales.is_empty());
    assert_eq!(mes_bloques(&a), [ik]);
}

/// Écriture de l'appareil ratée : rien n'est fait, le geste est à refaire ; un seul signalement part. Sans
/// preuve ou sans demande : refusé d'emblée, rien ne part.
#[test]
fn signaler_puis_agir_rate_refait_un_seul_signalement() {
    for (accepte, geste) in [(true, bloquer_geste()), (false, Geste::Refuser)] {
        let (mut srv, mut a, ik) = ennuyee(accepte);
        let (d, actions) = signaler_et(&mut a, ik, geste.clone());
        a.derouler_avec_etat_rate(&mut srv, actions, 1);
        let rate = match accepte {
            true => a.conv_reponses.remove(&d) == Some(Err(conversations::Erreur::Rangement)),
            false => a.tranchees.remove(&d) == Some(Err(Erreur::Rangement)),
        };
        assert!(rate);
        patienter(&mut srv, &mut a);
        assert!(srv.signales.is_empty() && mes_bloques(&a).is_empty());
        assert!(a.coffre().premiere.refuses.is_empty());
        let (_, actions) = signaler_et(&mut a, ik, geste);
        a.derouler(&mut srv, actions);
        patienter(&mut srv, &mut a);
        assert_eq!(srv.signales.len(), 1);
        assert!(mes_bloques(&a) == [ik] || a.coffre().premiere.refuses == [ik]);
    }
    let (mut srv, mut a, ik) = ennuyee(true);
    for (ik, geste, e) in [
        ([9; 32], bloquer_geste(), Erreur::JamaisParle),
        (ik, Geste::Refuser, Erreur::DemandeInconnue),
    ] {
        let (d, actions) = signaler_et(&mut a, ik, geste);
        a.derouler(&mut srv, actions);
        assert_eq!(a.demandees.remove(&d), Some(Err(e)));
    }
    patienter(&mut srv, &mut a);
    assert!(mes_bloques(&a).is_empty() && srv.signales.is_empty());
}

/// Coffre injoignable : le blocage est rejoué à l'ouverture suivante, son signalement n'est pas perdu.
#[test]
fn signaler_et_bloquer_coffre_rate_rejoue_et_signale() {
    let (mut srv, mut a, ik) = ennuyee(true);
    a.coffre_coupe = Some(Echec::Autre);
    let (d, actions) = signaler_et(&mut a, ik, bloquer_geste());
    a.derouler(&mut srv, actions);
    assert!(a.conv_reponses.remove(&d).unwrap().is_err() && mes_bloques(&a).is_empty());
    a.coffre_coupe = None;
    let mut a = a.recharger_inscrit(&mut srv);
    patienter(&mut srv, &mut a);
    assert_eq!(mes_bloques(&a), [ik]);
    assert_eq!(srv.signales.len(), 1);
}

/// Dix en attente : le onzième est refusé d'emblée, avec son geste.
#[test]
fn dix_signalements_gardes_au_plus() {
    let (mut srv, mut a, ik) = ennuyee(true);
    let mut v = a.etat();
    let (_, actions) = signaler_et(&mut a, ik, bloquer_geste());
    a.derouler(&mut srv, actions);
    let un = a.etat()["signalements"][0].clone();
    let l = (0..10u8).map(|i| {
        let mut s = un.clone();
        s["ik"] = hex(&[i; 32]).into();
        s
    });
    v["signalements"] = l.collect();
    let (mut srv, mut a, ik) = ennuyee(true);
    let mut e = a.etat();
    e["signalements"] = v["signalements"].clone();
    a.etat = Some(serde_json::to_vec(&e).unwrap());
    let mut a = a.recharger_inscrit(&mut srv);
    let (d, actions) = signaler_et(&mut a, ik, bloquer_geste());
    a.derouler(&mut srv, actions);
    assert_eq!(a.demandees.remove(&d), Some(Err(Erreur::SansJeton)));
    assert!(mes_bloques(&a).is_empty());
}

/// Fermée avant la réponse : le geste a sa fin, et plus rien ne s'écrit.
#[test]
fn fermer_pendant_signaler_et_refuser() {
    let (mut srv, mut a, ik) = ennuyee(false);
    let (d, actions) = signaler_et(&mut a, ik, Geste::Refuser);
    assert!(matches!(actions[..], [Action::Appareil { .. }]));
    let fin = a.envoyer(Evenement::Fermer);
    a.derouler(&mut srv, fin);
    assert_eq!(a.tranchees.remove(&d), Some(Err(Erreur::Ferme)));
    let ecrits = srv.journal.iter().filter(|j| *j == "etat").count();
    a.derouler(&mut srv, actions);
    let apres = srv.journal.iter().filter(|j| *j == "etat").count();
    assert_eq!(apres, ecrits + 1, "seulement celle déjà demandée");
}
