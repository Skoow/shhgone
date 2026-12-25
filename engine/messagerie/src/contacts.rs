//! Contacts de la messagerie, portés de `web/src/contacts/contacts.ts` (conception messagerie
//! 2026-12-14 §5, §6). Même forme que les conversations, qu'elle tient :
//! `Contacts::traiter(&Cx, Evenement) -> Vec<Action>`. L'app envoie les requêtes décrites
//! ([`Action::Requete`], [`crate::annuaire`]), écrit le coffre privé ([`Action::Coffre`]) et
//! l'enregistrement de l'appareil ([`Action::Appareil`], dont cette machine est le seul auteur :
//! les `blocages` des conversations y passent), et rend chaque réponse.
//!
//! Part 2 : **inscription à l'annuaire** ([`Evenement::Inscrire`]), dans cet ordre :
//! 1. identité, boîte de demandes et secret du QR tirés s'ils manquent, écrits au coffre avec le
//!    niveau et le code, avant toute requête ;
//! 2. trousseau des clés de demandes tourné au jour de l'appareil (neuf s'il manque), gardé au
//!    coffre **avant** la publication de la clé neuve ;
//! 3. entrée écrite (`PUT /entry`), relue et vérifiée avec la clé de l'annuaire : même `ik`, même
//!    pseudo ; puis gardée au coffre, avec le trousseau marqué publié ;
//! 4. identité d'appareil : celle de l'enregistrement de l'appareil si elle est de cette graine,
//!    sinon celle du coffre (enregistrement perdu, nouvel appareil), sinon neuve (certificat au
//!    jour du serveur), écrite au coffre d'abord ; dans ces deux cas, gardée avec 20 KeyPackages
//!    neufs (clés privées comprises) avant leur publication ;
//! 5. KeyPackages gardés pas encore publiés : publiés, puis oubliés ;
//! 6. conversations ouvertes avec cette identité.
//!
//! Une étape ratée arrête l'inscription ([`Action::Reponse`]) ; la refaire reprend là où l'état
//! gardé en est. Secrets : la graine d'identité, le trousseau et le secret du QR ne quittent
//! jamais l'appareil ; `s_boite` ne part que vers le serveur, comme preuve de propriété de la
//! boîte. Rien n'est journalisé.
use crate::annuaire::{self, Niveau, Reponse as ReponseHttp, Requete};
use crate::conversations::{self, AuCoffre, Conversations, Cx, Enregistrement};
use crate::garde::{Appareil, Blocage, Secret};
use crate::regles::Ik;
use serde_json::Value;
use shhdrop_salon::{
    CleIdentite, Error, IdentiteCompte, Trousseau, effacer_json, graine_identite_neuve,
    key_package_compte, key_package_compte_ordinaire, lire_entree_signee, nouvel_id,
};
use std::collections::VecDeque;
use zeroize::Zeroizing;

/// KeyPackages publiés : 1 de dernier recours (rang 0) et 19 ordinaires.
const KP_ORDINAIRES: usize = 19;
const JOUR_MS: u64 = 86_400_000;

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Erreur {
    /// Requête sans réponse.
    Reseau,
    Annuaire(annuaire::Erreur),
    /// Écriture du coffre privé ratée (ou trousseau changé ailleurs entre-temps).
    Coffre,
    /// Écriture de l'enregistrement de l'appareil ratée.
    Rangement,
    Moteur(Error),
    Conversations(conversations::Erreur),
    /// Une inscription est déjà en cours.
    EnCours,
    Ferme,
}

/// Ce que les contacts lisent du coffre privé. `identite` (graine), `boite` (`s_boite`), `qr`,
/// `demandes` (trousseau) et `appareil` (identité d'appareil exportée) sont des SECRETS.
#[derive(Default)]
pub struct Coffre {
    pub identite: Option<Zeroizing<[u8; 32]>>,
    pub boite: Option<Zeroizing<[u8; 32]>>,
    pub qr: Option<Zeroizing<[u8; 16]>>,
    pub niveau: Option<Niveau>,
    pub code: Option<String>,
    pub demandes: Option<Secret>,
    pub entree: Option<Vec<u8>>,
    pub appareil: Option<Secret>,
    pub conversations: Vec<AuCoffre>,
}

/// Écriture du coffre privé demandée à l'app, d'un bloc.
#[derive(Clone)]
pub enum Ecriture {
    /// `identite`, `boite` et `qr` posés s'ils manquent encore ; niveau et code remplacés (`code`
    /// absent : retiré).
    Inscription {
        neuf: Option<Neuf>,
        niveau: Niveau,
        code: Option<String>,
    },
    /// Trousseau `apres`, seulement si celui du coffre est encore `avant` ; sinon l'écriture est
    /// ratée.
    Trousseau {
        avant: Option<Secret>,
        apres: Secret,
    },
    /// Entrée signée ; et le trousseau marqué publié (`avant`, `apres`), s'il est encore `avant`
    /// (sinon il reste, l'entrée est écrite tout de même).
    Entree {
        entree: Vec<u8>,
        trousseau: Option<(Secret, Secret)>,
    },
    /// Identité d'appareil exportée, sans KeyPackage.
    Appareil { identite: Secret },
}

#[derive(Clone)]
pub struct Neuf {
    pub identite: Zeroizing<[u8; 32]>,
    pub boite: Zeroizing<[u8; 32]>,
    pub qr: Zeroizing<[u8; 16]>,
}

pub struct Ouverture {
    pub coffre: Coffre,
    /// Enregistrement de l'appareil déchiffré par l'app ; absent ou illisible : vide.
    pub appareil: Option<Secret>,
    /// Pseudo affiché du compte (coffre de profil).
    pub pseudo: String,
    /// Empreinte du compte (enregistrements des conversations).
    pub compte: String,
    pub enregistrements: Vec<Enregistrement>,
}

pub enum Evenement {
    /// Entrée d'annuaire du compte (`code` à 4 chiffres pour [`Niveau::Code`]), identité créée si
    /// elle manque, conversations ouvertes : voir l'en-tête du module.
    Inscrire {
        demande: u64,
        niveau: Niveau,
        code: Option<String>,
    },
    /// Réponse à [`Action::Requete`] ; `None` : pas de réponse (réseau).
    Reponse {
        requete: u64,
        reponse: Option<Recue>,
    },
    /// Réponse à [`Action::Coffre`].
    CoffreEcrit { ecriture: u64, ok: bool },
    /// Réponse à [`Action::Appareil`].
    AppareilRange { ecriture: u64, ok: bool },
    /// Le coffre privé a changé hors de la messagerie : tout ce que les contacts en lisent.
    CoffreChange(Coffre),
    /// Pour les conversations (ignoré tant qu'elles ne sont pas ouvertes).
    Conversations(conversations::Evenement),
    /// « Se déconnecter » : conversations fermées, identité lâchée.
    Fermer,
}

/// Réponse HTTP rendue par l'app (`date_ms` : en-tête `Date`, s'il se lit).
pub struct Recue {
    pub statut: u16,
    pub date_ms: Option<u64>,
    pub corps: Vec<u8>,
}

pub enum Action {
    /// Envoyer la requête, puis répondre [`Evenement::Reponse`].
    Requete {
        requete: u64,
        quoi: Requete,
    },
    /// Écrire le coffre privé, puis répondre [`Evenement::CoffreEcrit`].
    Coffre {
        ecriture: u64,
        quoi: Ecriture,
    },
    /// Écrire l'enregistrement de l'appareil (JSON, SECRET, dans un tampon effacé), puis répondre
    /// [`Evenement::AppareilRange`].
    Appareil {
        ecriture: u64,
        octets: Secret,
    },
    /// Fin d'un [`Evenement::Inscrire`].
    Reponse {
        demande: u64,
        resultat: Result<(), Erreur>,
    },
    Conversations(conversations::Action),
}

/// Changement de l'enregistrement de l'appareil, appliqué à l'écriture.
enum Mutation {
    /// Identité gardée avec ses KeyPackages, avant leur publication.
    Garder(Secret, Vec<Vec<u8>>),
    KpsPublies,
    Blocages(Vec<Blocage>),
}

enum Suite {
    Inscription,
    /// Écriture de `blocages` demandée par les conversations.
    Blocages(u64),
}

enum Etape {
    /// Écriture du coffre attendue, et ce qu'elle écrit.
    Coffre(u64, Ecriture),
    Entree(u64),
    /// Clé de l'annuaire attendue, pour vérifier cette entrée, reçue au jour du serveur.
    Cle(u64, Vec<u8>, u32),
    /// Écriture de l'enregistrement de l'appareil attendue.
    Appareil,
    Kps(u64),
}

/// Après une écriture du coffre.
#[derive(Clone, Copy)]
enum Puis {
    Trousseau,
    Entree,
    Identite,
    Garder,
}

struct Inscription {
    demande: u64,
    niveau: Niveau,
    code: Option<String>,
    /// Jour de l'appareil (jours depuis 1970, UTC) : âge des clés de demandes.
    auj: u32,
    etape: Etape,
    puis: Puis,
    /// Identité d'appareil neuve ou reprise du coffre, à garder avec ses KeyPackages.
    neuve: Option<IdentiteCompte>,
}

pub struct Contacts {
    coffre: Coffre,
    appareil: Appareil,
    pseudo: String,
    compte: String,
    enregistrements: Vec<Enregistrement>,
    id: Option<IdentiteCompte>,
    conversations: Option<Conversations>,
    cle_serveur: Option<[u8; 32]>,
    /// Dernier jour du serveur connu.
    jour: u32,
    inscription: Option<Inscription>,
    /// Une écriture de l'enregistrement de l'appareil à la fois, dans l'ordre.
    mutations: VecDeque<(Mutation, Suite)>,
    ecriture: Option<(u64, Appareil, Suite)>,
    numero: u64,
    ferme: bool,
}

fn copie(l: &[AuCoffre]) -> Vec<AuCoffre> {
    let un = |x: &AuCoffre| AuCoffre {
        ik: x.ik,
        s_conv: x.s_conv.clone(),
        contact: x.contact,
    };
    l.iter().map(un).collect()
}

/// Identité exportée `e`, si elle est celle de l'`ik`.
fn importer(e: &[u8], ik: &Ik) -> Option<IdentiteCompte> {
    let x = IdentiteCompte::importer(e).ok()?;
    (x.certificat().ik() == ik).then_some(x)
}

impl Contacts {
    pub fn ouvrir(o: Ouverture) -> Self {
        let lu = |octets: Secret| {
            let mut v = serde_json::from_slice::<Value>(&octets).ok()?;
            let a = Appareil::de_json(&v);
            effacer_json(&mut v);
            a
        };
        Self {
            coffre: o.coffre,
            appareil: o.appareil.and_then(lu).unwrap_or_default(),
            pseudo: o.pseudo,
            compte: o.compte,
            enregistrements: o.enregistrements,
            id: None,
            conversations: None,
            cle_serveur: None,
            jour: 0,
            inscription: None,
            mutations: VecDeque::new(),
            ecriture: None,
            numero: 0,
            ferme: false,
        }
    }

    /// Conversations du compte, une fois l'inscription faite.
    pub fn conversations(&self) -> Option<&Conversations> {
        self.conversations.as_ref()
    }

    /// Dernier jour du serveur connu (0 : aucun).
    pub fn jour(&self) -> u32 {
        self.jour
    }

    pub fn traiter(&mut self, cx: &Cx, e: Evenement) -> Vec<Action> {
        let mut out = Vec::new();
        match e {
            Evenement::Inscrire {
                demande,
                niveau,
                code,
            } => self.inscrire(cx, demande, niveau, code, &mut out),
            Evenement::Reponse { requete, reponse } => self.reponse(cx, requete, reponse, &mut out),
            Evenement::CoffreEcrit { ecriture, ok } => {
                self.coffre_ecrit(cx, ecriture, ok, &mut out)
            }
            Evenement::AppareilRange { ecriture, ok } => {
                self.appareil_range(cx, ecriture, ok, &mut out)
            }
            Evenement::CoffreChange(coffre) => {
                let e = conversations::Evenement::CoffreChange {
                    coffre: copie(&coffre.conversations),
                };
                self.coffre = coffre;
                self.vers_conversations(cx, e, &mut out);
            }
            Evenement::Conversations(e) => self.vers_conversations(cx, e, &mut out),
            Evenement::Fermer => {
                self.ferme = true;
                self.vers_conversations(cx, conversations::Evenement::Fermer, &mut out);
                self.conversations = None;
                self.id = None;
                self.rater(Erreur::Ferme, &mut out);
            }
        }
        out
    }

    fn vers_conversations(&mut self, cx: &Cx, e: conversations::Evenement, out: &mut Vec<Action>) {
        if let Some(m) = &mut self.conversations {
            let actions = m.traiter(cx, e);
            self.des_conversations(actions, out);
        }
    }

    /// Actions des conversations rendues à l'app ; `blocages` passe par l'enregistrement de
    /// l'appareil, tenu ici.
    fn des_conversations(&mut self, actions: Vec<conversations::Action>, out: &mut Vec<Action>) {
        for a in actions {
            match a {
                conversations::Action::Blocages { ecriture, blocages } => {
                    let m = Mutation::Blocages(blocages);
                    self.ranger(m, Suite::Blocages(ecriture), out);
                }
                a => out.push(Action::Conversations(a)),
            }
        }
    }

    // ------------------------------------------------------------ enregistrement de l'appareil

    fn ranger(&mut self, m: Mutation, suite: Suite, out: &mut Vec<Action>) {
        self.mutations.push_back((m, suite));
        self.ranger_suivante(out);
    }

    fn ranger_suivante(&mut self, out: &mut Vec<Action>) {
        if self.ecriture.is_some() {
            return;
        }
        let Some((m, suite)) = self.mutations.pop_front() else {
            return;
        };
        let mut a = self.appareil.clone();
        match m {
            Mutation::Garder(identite, kps) => {
                a.identite = Some(identite);
                a.publies = kps.clone();
                a.kps = kps;
                a.decisions = 0;
            }
            Mutation::KpsPublies => a.kps = Vec::new(),
            Mutation::Blocages(l) => a.blocages = l,
        }
        let mut v = a.en_json();
        let octets = Zeroizing::new(v.to_string().into_bytes());
        effacer_json(&mut v);
        self.numero += 1;
        self.ecriture = Some((self.numero, a, suite));
        out.push(Action::Appareil {
            ecriture: self.numero,
            octets,
        });
    }

    fn appareil_range(&mut self, cx: &Cx, ecriture: u64, ok: bool, out: &mut Vec<Action>) {
        let Some((_, a, suite)) = self.ecriture.take_if(|x| x.0 == ecriture) else {
            return;
        };
        if ok {
            self.appareil = a;
        }
        match suite {
            Suite::Blocages(ecriture) => {
                let e = conversations::Evenement::BlocagesRanges { ecriture, ok };
                self.vers_conversations(cx, e, out);
            }
            Suite::Inscription if ok => self.publier(cx, out),
            Suite::Inscription => self.rater(Erreur::Rangement, out),
        }
        self.ranger_suivante(out);
    }

    // ------------------------------------------------------------ inscription

    fn rater(&mut self, e: Erreur, out: &mut Vec<Action>) {
        if let Some(i) = self.inscription.take() {
            out.push(Action::Reponse {
                demande: i.demande,
                resultat: Err(e),
            });
        }
    }

    /// Le résultat d'une étape : l'erreur arrête l'inscription.
    fn etape(&mut self, r: Result<(), Erreur>, out: &mut Vec<Action>) {
        if let Err(e) = r {
            self.rater(e, out);
        }
    }

    fn ecrire_coffre(&mut self, quoi: Ecriture, puis: Puis, out: &mut Vec<Action>) {
        self.numero += 1;
        if let Some(i) = &mut self.inscription {
            i.etape = Etape::Coffre(self.numero, quoi.clone());
            i.puis = puis;
        }
        out.push(Action::Coffre {
            ecriture: self.numero,
            quoi,
        });
    }

    fn demander(&mut self, quoi: Requete, out: &mut Vec<Action>) -> u64 {
        self.numero += 1;
        out.push(Action::Requete {
            requete: self.numero,
            quoi,
        });
        self.numero
    }

    fn inscrire(
        &mut self,
        cx: &Cx,
        demande: u64,
        niveau: Niveau,
        code: Option<String>,
        out: &mut Vec<Action>,
    ) {
        let refus = match () {
            () if self.ferme => Some(Erreur::Ferme),
            () if self.inscription.is_some() => Some(Erreur::EnCours),
            () => None,
        };
        if let Some(e) = refus {
            return out.push(Action::Reponse {
                demande,
                resultat: Err(e),
            });
        }
        let auj = u32::try_from(cx.maintenant / JOUR_MS).unwrap_or(u32::MAX);
        self.inscription = Some(Inscription {
            demande,
            niveau,
            code: code.clone(),
            auj,
            etape: Etape::Appareil,
            puis: Puis::Trousseau,
            neuve: None,
        });
        let c = &self.coffre;
        let complet = c.identite.is_some() && c.boite.is_some() && c.qr.is_some();
        if complet && c.niveau == Some(niveau) && c.code == code {
            return self.suite(cx, Puis::Trousseau, out);
        }
        let neuf = || -> Result<Neuf, Error> {
            let mut qr = Zeroizing::new([0; 16]);
            *qr = nouvel_id()?;
            Ok(Neuf {
                identite: graine_identite_neuve()?,
                // 32 octets du générateur du système, comme une graine.
                boite: graine_identite_neuve()?,
                qr,
            })
        };
        match (!complet).then(neuf).transpose() {
            Ok(neuf) => {
                let quoi = Ecriture::Inscription { neuf, niveau, code };
                self.ecrire_coffre(quoi, Puis::Trousseau, out);
            }
            Err(e) => self.rater(Erreur::Moteur(e), out),
        }
    }

    /// Le coffre tel que l'app vient de l'écrire.
    fn noter(&mut self, quoi: Ecriture) {
        let c = &mut self.coffre;
        match quoi {
            Ecriture::Inscription { neuf, niveau, code } => {
                if let Some(n) = neuf {
                    c.identite.get_or_insert(n.identite);
                    c.boite.get_or_insert(n.boite);
                    c.qr.get_or_insert(n.qr);
                }
                c.niveau = Some(niveau);
                c.code = code;
            }
            Ecriture::Trousseau { apres, .. } => c.demandes = Some(apres),
            Ecriture::Entree { entree, trousseau } => {
                c.entree = Some(entree);
                if let Some((avant, apres)) = trousseau
                    && c.demandes.as_ref() == Some(&avant)
                {
                    c.demandes = Some(apres);
                }
            }
            Ecriture::Appareil { identite } => c.appareil = Some(identite),
        }
    }

    fn coffre_ecrit(&mut self, cx: &Cx, ecriture: u64, ok: bool, out: &mut Vec<Action>) {
        let attendue = |i: &Inscription| matches!(i.etape, Etape::Coffre(n, _) if n == ecriture);
        let Some(i) = self.inscription.as_mut().filter(|i| attendue(i)) else {
            return;
        };
        let Etape::Coffre(_, quoi) = std::mem::replace(&mut i.etape, Etape::Appareil) else {
            return;
        };
        let puis = i.puis;
        if !ok {
            return self.rater(Erreur::Coffre, out);
        }
        self.noter(quoi);
        self.suite(cx, puis, out);
    }

    fn suite(&mut self, cx: &Cx, puis: Puis, out: &mut Vec<Action>) {
        let r = match puis {
            Puis::Trousseau => self.trousseau(out),
            Puis::Entree => self.entree(out),
            Puis::Identite => self.identite(cx, out),
            Puis::Garder => self.garder(out),
        };
        self.etape(r, out);
    }

    /// Graine d'identité, `s_boite` et trousseau du coffre (présents depuis l'étape 1).
    fn secrets(&self) -> Result<(CleIdentite, &[u8; 32], Trousseau), Erreur> {
        let c = &self.coffre;
        let (Some(g), Some(s), Some(t)) = (&c.identite, &c.boite, &c.demandes) else {
            return Err(Erreur::Coffre);
        };
        let t = Trousseau::importer(t).map_err(Erreur::Moteur)?;
        Ok((CleIdentite::depuis_graine(g), s, t))
    }

    /// Trousseau tourné au jour de l'appareil (neuf s'il manque), gardé avant toute publication.
    fn trousseau(&mut self, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let Some(auj) = self.inscription.as_ref().map(|i| i.auj) else {
            return Ok(());
        };
        let alea = graine_identite_neuve().map_err(Erreur::Moteur)?;
        let avant = self.coffre.demandes.clone();
        let t = match &avant {
            None => Trousseau::nouveau(&alea, auj),
            Some(c) => {
                let mut t = Trousseau::importer(c).map_err(Erreur::Moteur)?;
                t.tourner(&alea, auj);
                t
            }
        };
        let apres = t.exporter();
        if avant.as_ref() == Some(&apres) {
            return self.entree(out);
        }
        self.ecrire_coffre(Ecriture::Trousseau { avant, apres }, Puis::Entree, out);
        Ok(())
    }

    fn entree(&mut self, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let (cle, s_boite, t) = self.secrets()?;
        let k = t.cle_certifiee(&cle).map_err(Erreur::Moteur)?;
        let Some(i) = &self.inscription else {
            return Ok(());
        };
        let quoi = annuaire::ecrire_entree(&annuaire::Ecriture {
            pseudo: &self.pseudo,
            ik: &cle.ik(),
            cle_demandes: &k.cle,
            jour_cle: k.jour,
            cert_cle: &k.cert,
            s_boite,
            niveau: i.niveau,
            code: i.code.as_deref(),
        });
        let requete = self.demander(quoi, out);
        if let Some(i) = &mut self.inscription {
            i.etape = Etape::Entree(requete);
        }
        Ok(())
    }

    fn reponse(&mut self, cx: &Cx, requete: u64, r: Option<Recue>, out: &mut Vec<Action>) {
        let attendue = |i: &Inscription| matches!(i.etape, Etape::Entree(n) | Etape::Cle(n, ..) | Etape::Kps(n) if n == requete);
        let Some(i) = self.inscription.as_mut().filter(|i| attendue(i)) else {
            return;
        };
        let etape = std::mem::replace(&mut i.etape, Etape::Appareil);
        let Some(r) = r else {
            return self.rater(Erreur::Reseau, out);
        };
        let r = ReponseHttp {
            statut: r.statut,
            date_ms: r.date_ms,
            corps: &r.corps,
        };
        let suite = match etape {
            Etape::Entree(_) => annuaire::lire_entree(&r)
                .map_err(Erreur::Annuaire)
                .and_then(|(entree, jour)| self.entree_ecrite(cx, entree, jour, out)),
            Etape::Cle(_, entree, jour) => annuaire::lire_cle_annuaire(&r)
                .map_err(Erreur::Annuaire)
                .and_then(|cle| {
                    self.cle_serveur = Some(cle);
                    self.entree_ecrite(cx, entree, jour, out)
                }),
            Etape::Kps(_) => annuaire::lire_rien(&r).map_err(Erreur::Annuaire).map(|()| {
                self.ranger(Mutation::KpsPublies, Suite::Inscription, out);
            }),
            _ => Ok(()),
        };
        self.etape(suite, out);
    }

    /// Entrée rendue par le serveur : vérifiée (clé de l'annuaire, même `ik`, même pseudo), puis
    /// gardée au coffre avec le trousseau marqué publié.
    fn entree_ecrite(
        &mut self,
        cx: &Cx,
        entree: Vec<u8>,
        jour: u32,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        let Some(cle_serveur) = self.cle_serveur else {
            let requete = self.demander(annuaire::cle_annuaire(), out);
            if let Some(i) = &mut self.inscription {
                i.etape = Etape::Cle(requete, entree, jour);
            }
            return Ok(());
        };
        let invalide = Erreur::Annuaire(annuaire::Erreur::ReponseInvalide);
        let (cle, _, mut t) = self.secrets()?;
        let e = lire_entree_signee(&entree, &cle_serveur).map_err(|_| invalide.clone())?;
        if e.ik != cle.ik() || e.pseudo != self.pseudo {
            return Err(invalide);
        }
        self.jour = self.jour.max(jour);
        let Some(auj) = self.inscription.as_ref().map(|i| i.auj) else {
            return Ok(());
        };
        // Clé acceptée : notée publiée (ses anciennes seront effacées 31 jours plus tard).
        let trousseau = t.a_publier().then(|| {
            let avant = t.exporter();
            t.publiee(auj);
            (avant, t.exporter())
        });
        if trousseau.is_none() && self.coffre.entree.as_ref() == Some(&entree) {
            return self.identite(cx, out);
        }
        self.ecrire_coffre(Ecriture::Entree { entree, trousseau }, Puis::Identite, out);
        Ok(())
    }

    /// Identité d'appareil : gardée ici, sinon celle du coffre, sinon neuve (au coffre d'abord).
    fn identite(&mut self, cx: &Cx, out: &mut Vec<Action>) -> Result<(), Erreur> {
        if self.id.is_some() {
            return self.publier_gardes(cx, out);
        }
        let (cle, ..) = self.secrets()?;
        let ik = cle.ik();
        let gardee = self
            .appareil
            .identite
            .as_ref()
            .and_then(|e| importer(e, &ik));
        if let Some(x) = gardee {
            self.id = Some(x);
            return self.publier_gardes(cx, out);
        }
        let du_coffre = self.coffre.appareil.as_ref().and_then(|e| importer(e, &ik));
        let neuve = du_coffre.is_none();
        let x = match du_coffre {
            Some(x) => x,
            None => IdentiteCompte::nouvelle(&cle, self.jour).map_err(Erreur::Moteur)?,
        };
        let identite = x.exporter().map_err(Erreur::Moteur)?;
        if let Some(i) = &mut self.inscription {
            i.neuve = Some(x);
        }
        if neuve {
            self.ecrire_coffre(Ecriture::Appareil { identite }, Puis::Garder, out);
            return Ok(());
        }
        self.garder(out)
    }

    /// Identité neuve ou reprise du coffre : gardée avec 20 KeyPackages neufs, avant leur
    /// publication.
    fn garder(&mut self, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let Some(x) = self.inscription.as_mut().and_then(|i| i.neuve.take()) else {
            return Ok(());
        };
        let mut kps = vec![key_package_compte(&x).map_err(Erreur::Moteur)?];
        for _ in 0..KP_ORDINAIRES {
            kps.push(key_package_compte_ordinaire(&x).map_err(Erreur::Moteur)?);
        }
        let identite = x.exporter().map_err(Erreur::Moteur)?;
        if let Some(i) = &mut self.inscription {
            i.neuve = Some(x);
        }
        self.ranger(Mutation::Garder(identite, kps), Suite::Inscription, out);
        Ok(())
    }

    /// Après une écriture de l'enregistrement de l'appareil : identité gardée, ou KeyPackages
    /// publiés oubliés.
    fn publier(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        let Some(i) = &mut self.inscription else {
            return;
        };
        if let Some(x) = i.neuve.take() {
            self.id = Some(x);
        }
        let r = self.publier_gardes(cx, out);
        self.etape(r, out);
    }

    /// KeyPackages gardés pas encore publiés : publiés tels quels ; puis les conversations.
    fn publier_gardes(&mut self, cx: &Cx, out: &mut Vec<Action>) -> Result<(), Erreur> {
        if self.appareil.kps.is_empty() {
            return self.ouvrir_conversations(cx, out);
        }
        let quoi = annuaire::poser_key_packages(&self.appareil.kps, 0);
        let requete = self.demander(quoi, out);
        if let Some(i) = &mut self.inscription {
            i.etape = Etape::Kps(requete);
        }
        Ok(())
    }

    fn ouvrir_conversations(&mut self, cx: &Cx, out: &mut Vec<Action>) -> Result<(), Erreur> {
        let Some(demande) = self.inscription.as_ref().map(|i| i.demande) else {
            return Ok(());
        };
        if self.conversations.is_none() {
            let Some(id) = &self.id else {
                return Err(Erreur::Coffre);
            };
            // Une seconde poignée de la même identité, pour les conversations.
            let e = id.exporter().map_err(Erreur::Moteur)?;
            let o = conversations::Ouverture {
                identite: IdentiteCompte::importer(&e).map_err(Erreur::Moteur)?,
                pseudo: self.pseudo.clone(),
                compte: self.compte.clone(),
                enregistrements: std::mem::take(&mut self.enregistrements),
                coffre: copie(&self.coffre.conversations),
                blocages: self.appareil.blocages.clone(),
            };
            let (m, actions) = Conversations::ouvrir(cx, o).map_err(Erreur::Conversations)?;
            self.conversations = Some(m);
            self.des_conversations(actions, out);
        }
        self.inscription = None;
        out.push(Action::Reponse {
            demande,
            resultat: Ok(()),
        });
        Ok(())
    }
}
