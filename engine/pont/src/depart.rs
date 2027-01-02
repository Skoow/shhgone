//! Compte supprimé (D42-236) : ce que la personne a écrit s'efface chez ses contacts, pendant que ce téléphone est déjà
//! vide et peut ouvrir un autre compte. Relancée à chaque démarrage tant que l'enregistrement [`DEPART`] est là.
use crate::coffret::{Cle, Coffret};
use crate::flux::{Lien, Rep};
use crate::trame::Secret;
use serde_json::{Value, json};
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_messagerie::app::Soi;
use shhdrop_messagerie::contacts::Recue;
use shhdrop_messagerie::conversations::{Action as Conv, Cx, Enregistrement, Evenement as E};
use shhdrop_messagerie::suppression::{Action, Evenement, Gardee, Suppression};
use shhdrop_messagerie::{Issue, compte};
use std::collections::{BTreeMap, VecDeque};
use zeroize::Zeroizing;

/// Sous la clé `veille` : le jeton de session d'avant et les derniers messages, scellés.
pub const DEPART: &str = "depart";
/// Ses connexions, à part de celles du compte ouvert ensuite.
pub const CONNEXIONS: u64 = 1 << 32;

/// Numéro, pour l'hôte, de la connexion `c` de l'identité de ce rang.
pub fn ligne(rang: u64, c: u64) -> u64 {
    rang << 33 | c
}

/// L'inverse : le rang, et la connexion.
pub fn connexion(ligne: u64) -> (u64, u64) {
    (ligne >> 33, ligne & (CONNEXIONS - 1))
}

type Id = [u8; 16];
type Jeton = Option<Zeroizing<String>>;

enum Pour {
    /// Ce que le disque garde vient d'être relu.
    Relu,
    Requete(u64),
    Boite(Soi, u64, Id, Option<u64>),
    Note(u64, bool),
}

/// Ce que la tête doit faire ensuite.
pub enum Pas {
    Rien,
    /// Plus rien du compte sur le disque ; la demande de l'écran.
    Parti(Option<u64>),
    Fini,
}

pub struct Depart {
    veille: Cle,
    /// Clé du contenu, tant qu'il en reste.
    contenu: Option<Cle>,
    compte: String,
    hote: String,
    session: Jeton,
    n: Option<u64>,
    machine: Option<Suppression>,
    versions: BTreeMap<Id, u64>,
    /// Identités, dans l'ordre de leurs connexions.
    identites: Vec<Soi>,
    attendus: BTreeMap<u64, Pour>,
    /// Horloge monotone et heure du serveur, lues ensemble.
    heure: (u64, u64),
    pub reveil: Option<u64>,
}

/// Début des noms de ce qu'une identité ajoutée garde ; la première n'en a pas.
pub fn prefixe(soi: Soi) -> String {
    soi.map_or(String::new(), |id| format!("i/{}/", b64u(&id)))
}

/// À qui est cet enregistrement, et son nom chez elle.
pub fn a_qui(nom: &str) -> (Soi, &str) {
    let lu = || {
        let (id, reste) = nom.strip_prefix("i/")?.split_once('/')?;
        Some((Some(unb64u(id).ok()?.try_into().ok()?), reste))
    };
    lu().unwrap_or((None, nom))
}

/// Boîte gardée sous ce nom, sa version devant.
pub fn boite(nom: &str, o: &[u8]) -> Option<Enregistrement> {
    let boite = unb64u(nom.strip_prefix("b/")?).ok()?.try_into().ok()?;
    let (version, octets) = o.split_first_chunk()?;
    Some(Enregistrement {
        boite,
        version: u64::from_be_bytes(*version),
        octets: Zeroizing::new(octets.to_vec()),
    })
}

impl Depart {
    /// Fait relire le disque : la machine du compte est fermée, ses dernières écritures y sont.
    pub fn nouveau(
        l: &Lien,
        (veille, contenu): (Cle, Option<Cle>),
        compte: String,
        hote: String,
        maintenant: u64,
        n: Option<u64>,
    ) -> Self {
        let mut p = l.prendre();
        p.sortie.dire(json!({ "a": "relire" }));
        let relu = p.ranger(&[], Vec::new());
        Self {
            veille,
            contenu,
            compte,
            hote,
            session: p.session.take(),
            n,
            machine: None,
            versions: BTreeMap::new(),
            identites: Vec::new(),
            attendus: BTreeMap::from([(relu, Pour::Relu)]),
            heure: (p.t, maintenant),
            reveil: None,
        }
    }

    /// App relancée ; `o` : l'enregistrement [`DEPART`].
    pub fn reprendre(l: &Lien, veille: Cle, hote: String, o: &[u8]) -> Self {
        let v: Value = serde_json::from_slice(o).unwrap_or_default();
        let session = v["session"].as_str().map(|s| Zeroizing::new(s.to_owned()));
        let note = Zeroizing::new(v["note"].as_str().and_then(|n| unb64u(n).ok()));
        let mut d = Self {
            veille,
            contenu: None,
            compte: String::new(),
            hote,
            session,
            n: None,
            machine: None,
            versions: BTreeMap::new(),
            identites: Vec::new(),
            attendus: BTreeMap::new(),
            heure: (l.prendre().t, 0),
            reveil: None,
        };
        let note = note.as_deref().unwrap_or_default();
        let (m, actions) = Suppression::reprendre(&d.cx(l), d.hote.clone(), note);
        d.machine = Some(m);
        d.faire(l, actions);
        d
    }

    fn cx(&self, l: &Lien) -> Cx {
        let (t, (de, h)) = (l.prendre().t, self.heure);
        let mut alea = [0; 2];
        // Ne règle qu'un délai de reconnexion.
        let _ = getrandom::fill(&mut alea);
        Cx {
            t,
            maintenant: h + t.saturating_sub(de),
            alea: u16::from_ne_bytes(alea),
        }
    }

    /// Date d'une réponse du serveur, redite à chaque événement : seule une plus récente compte.
    pub fn dater(&mut self, l: &Lien, date: u64) {
        let cx = self.cx(l);
        if date > cx.maintenant {
            self.heure = (cx.t, date);
        }
    }

    pub fn evenement(&mut self, l: &Lien, e: Evenement) {
        let cx = self.cx(l);
        if let Some(m) = &mut self.machine {
            let actions = m.traiter(&cx, e);
            self.faire(l, actions);
        }
    }

    /// Arrivé sur une connexion de l'identité de ce rang.
    pub fn conversation(&mut self, l: &Lien, rang: u64, evenement: E) {
        if let Some(&soi) = self.identites.get(rang as usize) {
            self.evenement(l, Evenement::Conversations { soi, evenement });
        }
    }

    fn rang(&mut self, soi: Soi) -> u64 {
        let i = self.identites.iter().position(|x| *x == soi);
        i.unwrap_or_else(|| {
            self.identites.push(soi);
            self.identites.len() - 1
        }) as u64
    }

    /// Nom de ses connexions pour l'hôte, à part de celles des autres.
    fn a_part(&self, soi: Soi) -> Option<String> {
        let c = Coffret::nouveau(&self.veille);
        soi.map(|id| c.range(&format!("i/{}", b64u(&id))))
    }

    pub fn attend(&self, n: u64) -> bool {
        self.attendus.contains_key(&n)
    }

    /// `gardes` : ce que le disque vient de rendre.
    pub fn repondre(&mut self, l: &Lien, n: u64, r: Rep, gardes: &[(String, Secret)]) -> Pas {
        let ok = matches!(r, Rep::Range(true));
        match self.attendus.remove(&n) {
            Some(Pour::Relu) => self.ouvrir(l, gardes),
            Some(Pour::Requete(requete)) => {
                let reponse = match r {
                    Rep::Http(Some(r)) => Some(Recue {
                        statut: r.statut,
                        corps: r.corps,
                    }),
                    _ => None,
                };
                self.evenement(l, Evenement::Reponse { requete, reponse });
            }
            Some(Pour::Boite(soi, ecriture, boite, version)) => {
                match version.filter(|_| ok) {
                    Some(v) => self.versions.insert(boite, v),
                    None if ok => self.versions.remove(&boite),
                    None => None,
                };
                let issue = if ok { Issue::Ok } else { Issue::Echec };
                let evenement = E::Range { ecriture, issue };
                self.evenement(l, Evenement::Conversations { soi, evenement });
            }
            Some(Pour::Note(ecriture, derniere)) => {
                if ok && !derniere {
                    self.contenu = None;
                }
                self.evenement(l, Evenement::NoteRangee { ecriture, ok });
                if ok && derniere {
                    let mut p = l.prendre();
                    if let Some(s) = &self.session {
                        p.http_avec(&compte::deconnecter(), Some(s));
                    }
                    return Pas::Fini;
                }
                if ok {
                    return Pas::Parti(self.n.take());
                }
            }
            None => {}
        }
        Pas::Rien
    }

    /// Sans la clé du contenu (D42-251), plus rien ne se lit : les messages partiront à leur heure.
    fn ouvrir(&mut self, l: &Lien, gardes: &[(String, Secret)]) {
        let c = self.contenu.as_ref().map(|k| Coffret::nouveau(k));
        let lus = c.iter().flat_map(|c| {
            let siens = gardes.iter().filter(|g| g.0.starts_with(&c.etiquette));
            siens.filter_map(|(range, o)| c.ouvrir(range, o))
        });
        let mut gardees = BTreeMap::new();
        for (nom, o) in lus {
            let (soi, nom) = a_qui(&nom);
            let g = gardees.entry(soi).or_insert_with(|| Gardee {
                soi,
                appareil: None,
                enregistrements: Vec::new(),
                depart: None,
            });
            if nom == "appareil" {
                g.appareil = Some(o);
            } else if nom == "depart" {
                g.depart = Some(o);
            } else if let Some(x) = boite(nom, &o) {
                self.versions.insert(x.boite, x.version);
                g.enregistrements.push(x);
            }
        }
        let gardees = gardees.into_values().collect();
        let (m, actions) =
            Suppression::nouvelle(&self.cx(l), self.hote.clone(), &self.compte, gardees);
        self.machine = Some(m);
        self.faire(l, actions);
    }

    fn faire(&mut self, l: &Lien, actions: Vec<Action>) {
        let mut a_faire = VecDeque::from(actions);
        while let Some(a) = a_faire.pop_front() {
            let conflit = match a {
                Action::Conversations { soi, action } => {
                    self.boites(l, soi, action).map(|e| (soi, e))
                }
                Action::Requete { requete, quoi } => {
                    let s = self.session.as_ref();
                    let n = l.prendre().http_avec(&quoi, s);
                    self.attendus.insert(n, Pour::Requete(requete));
                    None
                }
                Action::Note { ecriture, octets } => {
                    self.noter(l, ecriture, octets);
                    None
                }
                Action::Reveiller { a } => {
                    self.reveil = Some(a);
                    None
                }
            };
            let cx = self.cx(l);
            if let Some(((soi, evenement), m)) = conflit.zip(self.machine.as_mut()) {
                a_faire.extend(m.traiter(&cx, Evenement::Conversations { soi, evenement }));
            }
        }
    }

    /// Rend une réponse déjà connue.
    fn boites(&mut self, l: &Lien, soi: Soi, a: Conv) -> Option<E> {
        let (rang, a_part) = (self.rang(soi), self.a_part(soi));
        let numero = |c| ligne(rang, CONNEXIONS + c);
        let mut p = l.prendre();
        match a {
            Conv::Connecter { connexion: c } => {
                p.sortie
                    .dire(json!({ "a": "ws_ouvrir", "c": numero(c), "a_part": a_part }));
            }
            Conv::Fermer { connexion: c } => {
                p.sortie.dire(json!({ "a": "ws_fermer", "c": numero(c) }));
            }
            Conv::Envoyer {
                connexion: c,
                octets,
            } => {
                let o = p.sortie.poser(Zeroizing::new(octets));
                p.sortie
                    .dire(json!({ "a": "ws_envoyer", "c": numero(c), "o": o }));
            }
            Conv::Ranger {
                ecriture,
                boite,
                octets,
                version,
                fin: _,
            } => {
                let issue = Issue::Conflit;
                if self.versions.get(&boite).copied().unwrap_or(0) != version {
                    return Some(E::Range { ecriture, issue });
                }
                let o = Zeroizing::new([&(version + 1).to_be_bytes()[..], &octets].concat());
                drop(p);
                return self.garder(l, soi, ecriture, boite, Some((version + 1, o)));
            }
            Conv::Effacer { ecriture, boite } => {
                drop(p);
                return self.garder(l, soi, ecriture, boite, None);
            }
            _ => {}
        }
        None
    }

    fn garder(
        &mut self,
        l: &Lien,
        soi: Soi,
        ecriture: u64,
        boite: Id,
        o: Option<(u64, Secret)>,
    ) -> Option<E> {
        let issue = Issue::Echec;
        let Some(c) = self.contenu.as_ref().map(|k| Coffret::nouveau(k)) else {
            return Some(E::Range { ecriture, issue });
        };
        let nom = format!("{}b/{}", prefixe(soi), b64u(&boite));
        let version = o.as_ref().map(|x| x.0);
        let o = match o.map(|(_, o)| c.sceller(&nom, &o)).transpose() {
            Ok(o) => o,
            Err(_) => return Some(E::Range { ecriture, issue }),
        };
        let n = l.prendre().ranger(&[], vec![(c.range(&nom), o)]);
        self.attendus
            .insert(n, Pour::Boite(soi, ecriture, boite, version));
        None
    }

    fn noter(&mut self, l: &Lien, ecriture: u64, octets: Option<Secret>) {
        let c = Coffret::nouveau(&self.veille);
        let derniere = octets.is_none();
        let o = octets.and_then(|o| {
            let session = self.session.as_deref();
            let v = json!({ "session": session, "note": b64u(&o) });
            let o = Zeroizing::new(v.to_string().into_bytes());
            c.sceller(DEPART, &o).ok()
        });
        let mut ecrits = vec![(c.range(DEPART), o)];
        let mut vider = Vec::new();
        if !derniere {
            vider.extend(self.contenu.as_ref().map(|k| Coffret::nouveau(k).etiquette));
            ecrits.extend(crate::tete::du_compte(&c));
        }
        let n = l.prendre().ranger(&vider, ecrits);
        self.attendus.insert(n, Pour::Note(ecriture, derniere));
    }
}
