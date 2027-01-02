//! Discussions (`src/discussions.rs`) : deux téléphones qui s'écrivent, chacun avec son disque ;
//! les conversations sont remplacées par une file. À chaque envoi, le test vérifie qu'il est déjà
//! sur le disque (« gardé avant envoyé ») ; les messages hostiles sont écrits à la main.
use p256::ecdsa::{Signature, SigningKey, signature::Signer};
use serde_json::Value;
use shhdrop_core::compte::CleRecup;
use shhdrop_core::encoding::{b64u, unb64u};
use shhdrop_core::fichier::{Fichier, plage};
use shhdrop_messagerie::conversations::{self, Cx};
use shhdrop_messagerie::discussions::*;
use shhdrop_messagerie::fichiers::{self, Quoi, Transfert};
use shhdrop_messagerie::preuve::{
    ATTENTE_PREUVE_MS, DELAI_PREUVE_MS, Reconnue, Reponse, Verdict, enonce,
};
use shhdrop_messagerie::protocole::{Id, lire_place};
use shhdrop_messagerie::{Ik, Secret, hasard};
use shhdrop_salon::{
    Capture, Coffre, Contenu, Enveloppe, EnveloppeConv, Genre, Graine, Lecture, Message,
    MessageConv, Nature, QuestionPosee, QuestionRecue, Regle, SortePiece, decoder, decoder_conv,
    encoder, encoder_conv,
};
use std::collections::{BTreeMap, VecDeque};
use std::time::Instant;
use zeroize::Zeroizing;

#[allow(dead_code)]
#[path = "serveur/fichiers.rs"]
mod faux;
use faux::Fichiers;

const A: usize = 0;
const B: usize = 1;
const T0: u64 = 1_800_000_000_000;
const MIN: u64 = 60_000;
const HEURE: u64 = 60 * MIN;
const JOUR: u64 = 24 * HEURE;
const DES_LU: u8 = 1;
const UNE_HEURE: u8 = 3;
const SEPT_JOURS: u8 = 5;

type Fin = Result<Option<Id>, Refus>;

struct Tel {
    m: Discussions,
    disque: BTreeMap<(Ik, Option<u64>), Vec<u8>>,
    reponses: BTreeMap<u64, Fin>,
    contenus: BTreeMap<u64, Contenu>,
    suspects: usize,
    remis: Vec<u64>,
    perdus: Vec<(Option<Id>, GestePerdu)>,
    /// Le serveur n'accuse aucun dépôt.
    muet: bool,
    /// Tout ce qui est parti vers les conversations.
    partis: Vec<Vec<u8>>,
    oublies: Vec<(Vec<Id>, Option<Secret>)>,
    /// Dépôts à vider du serveur.
    retires: Vec<Id>,
    reveil: Option<u64>,
    /// Prochains rangements ratés.
    rates: usize,
    /// Rangements gardés sans réponse ni écriture.
    tenus: Option<Vec<Action>>,
    /// Réponse des conversations à chaque envoi, à la place de l'accord.
    refus: Option<conversations::Erreur>,
    /// Clé du téléphone dans sa puce ; `None` : elle ne signe pas.
    puce: Option<u8>,
    /// Elle ne répond pas : la demande reste ici.
    muette: Option<Vec<(u64, Vec<u8>)>>,
    /// Clé du téléphone de l'autre, telle que je l'ai reconnue.
    reconnu: Option<u8>,
    hors_ligne: bool,
    /// Pièces gardées, et la ligne qui nomme chacune.
    pieces: BTreeMap<(Ik, Id), Vec<u8>>,
    nommees: BTreeMap<(Ik, u64), Id>,
    /// Requêtes de fichier qui passent encore ; ensuite, plus de réseau.
    passent: usize,
    /// Fichiers de la personne : octets, date.
    originaux: BTreeMap<String, (Vec<u8>, u64)>,
    /// Son dossier Téléchargements : nom, octets, montré.
    telecharges: BTreeMap<Id, (String, Vec<u8>, bool)>,
    /// Début de chaque segment envoyé.
    sous_cle: BTreeMap<(Id, String), Vec<u8>>,
    disque_plein: bool,
}

struct Monde {
    t: u64,
    tels: [Tel; 2],
    file: VecDeque<(usize, Evenement)>,
    numero: u64,
    /// Ce qui part n'arrive pas.
    coupe: bool,
    fichiers: Fichiers,
    /// Fichier fabriqué au vol, de cette taille ; ni l'un, ni l'autre, ni le serveur n'en garde rien.
    fabrique: Option<u64>,
    sans_place: bool,
}

fn ik(i: usize) -> Ik {
    [i as u8 + 1; 32]
}

/// Chaque chaîne de `v`, telle quelle et décodée si elle est en base64url.
fn contient(v: &Value, quoi: &str) -> bool {
    match v {
        Value::String(s) => {
            let lue = unb64u(s).unwrap_or_default();
            s.contains(quoi) || String::from_utf8_lossy(&lue).contains(quoi)
        }
        Value::Array(l) => l.iter().any(|v| contient(v, quoi)),
        Value::Object(o) => o.values().any(|v| contient(v, quoi)),
        _ => false,
    }
}

fn texte(x: &str) -> Texte {
    Zeroizing::new(x.to_owned())
}

fn tel(cx: &Cx, moi: Ik, disque: BTreeMap<(Ik, Option<u64>), Vec<u8>>) -> (Tel, Vec<Action>) {
    let l = disque.iter().map(|((ik, cle), o)| Enregistrement {
        ik: *ik,
        cle: *cle,
        octets: Secret::new(o.clone()),
    });
    let (m, actions) = Discussions::ouvrir(cx, Some(moi), "compte".into(), l.collect());
    let t = Tel {
        m,
        disque,
        reponses: BTreeMap::new(),
        contenus: BTreeMap::new(),
        suspects: 0,
        remis: vec![],
        perdus: vec![],
        muet: false,
        partis: vec![],
        oublies: vec![],
        retires: vec![],
        reveil: None,
        rates: 0,
        tenus: None,
        refus: None,
        puce: None,
        muette: None,
        reconnu: None,
        hors_ligne: false,
        pieces: BTreeMap::new(),
        nommees: BTreeMap::new(),
        passent: usize::MAX,
        disque_plein: false,
        originaux: BTreeMap::new(),
        telecharges: BTreeMap::new(),
        sous_cle: BTreeMap::new(),
    };
    (t, actions)
}

impl Monde {
    fn nouveau() -> Self {
        let cx = Cx {
            t: 0,
            maintenant: T0,
            alea: 0,
        };
        let neuf = |i| tel(&cx, ik(i), BTreeMap::new()).0;
        Self {
            t: 0,
            tels: [neuf(A), neuf(B)],
            file: VecDeque::new(),
            numero: 0,
            coupe: false,
            fichiers: Fichiers::default(),
            fabrique: None,
            sans_place: false,
        }
    }

    fn cx(&self) -> Cx {
        Cx {
            t: self.t,
            maintenant: T0 + self.t,
            alea: 0,
        }
    }

    fn faire(&mut self, i: usize, actions: Vec<Action>) {
        use shhdrop_messagerie::SurFichier as S;
        let transfert = |a: &&Action| match a {
            Action::Serveur { quoi, .. } => *quoi != S::Finir,
            a => matches!(a, Action::Fichier { .. }),
        };
        let n = actions.iter().filter(transfert).count();
        assert!(n <= 3, "{n} transferts à la fois");
        for a in actions {
            let x = &mut self.tels[i];
            match a {
                Action::Ranger { .. } | Action::Effacer { .. } if x.tenus.is_some() => {
                    x.tenus.as_mut().unwrap().push(a);
                }
                Action::Ranger {
                    ecriture,
                    ik,
                    lignes,
                } => {
                    let ok = x.rates == 0;
                    x.rates = x.rates.saturating_sub(1);
                    for Rangement {
                        cle,
                        octets: o,
                        piece,
                        ..
                    } in lignes.into_iter().filter(|_| ok)
                    {
                        if let Some(n) = cle {
                            x.nommees.remove(&(ik, n));
                            x.nommees.extend(piece.map(|p| ((ik, n), p)));
                        }
                        match o {
                            Some(o) => x.disque.insert((ik, cle), o.to_vec()),
                            None => x.disque.remove(&(ik, cle)),
                        };
                    }
                    let nommees = &x.nommees;
                    x.pieces
                        .retain(|(k, p), _| *k != ik || !ok || nommees.values().any(|n| n == p));
                    self.file.push_back((i, Evenement::Range { ecriture, ok }));
                }
                Action::Serveur {
                    demande,
                    piece,
                    quoi,
                    ..
                } => {
                    let qui = [i as u8];
                    let r = match quoi {
                        _ if x.passent == 0 => None,
                        S::Creer { .. } if self.sans_place => Some(Err(2)),
                        S::Creer { morceaux, jours } => {
                            let autre = [vec![1 - i as u8]].into();
                            Some(self.fichiers.creer(&qui, autre, piece, (morceaux, jours)))
                        }
                        S::Ouvrir => Some(self.fichiers.ouvrir(&qui, piece)),
                        S::Finir => Some(self.fichiers.finir(&qui, piece).map(|()| vec![])),
                    };
                    let resultat = match r {
                        None => Err(conversations::Erreur::Reseau),
                        Some(Err(2)) => Err(conversations::Erreur::FichierPlein),
                        Some(Err(10)) => Err(conversations::Erreur::FichierAbsent),
                        Some(Err(_)) => Err(conversations::Erreur::Refuse),
                        Some(Ok(d)) if d.is_empty() => Ok(None),
                        Some(Ok(d)) => Ok(Some(lire_place(&d).unwrap())),
                    };
                    let e = Evenement::Serveur { demande, resultat };
                    self.file.push_back((i, e));
                }
                Action::Fichier {
                    demande,
                    ik: a,
                    piece,
                    quoi,
                } => {
                    let reponse = self.app_fichier(i, (a, piece), quoi);
                    let e = Evenement::Fichier { demande, reponse };
                    self.file.push_back((i, e));
                }
                Action::Jeter { piece, .. } => {
                    let (_, _, fini) = x.telecharges.remove(&piece).expect("rien à jeter");
                    assert!(!fini);
                }
                Action::Effacer { ecriture, ik } => {
                    let ok = x.rates == 0;
                    x.rates = x.rates.saturating_sub(1);
                    if ok {
                        x.disque.retain(|(k, _), _| *k != ik);
                    }
                    self.file.push_back((i, Evenement::Range { ecriture, ok }));
                }
                Action::Ecrire {
                    demande,
                    ik: a,
                    donnees,
                    minuteur,
                    retire,
                } => {
                    assert_eq!(a, ik(1 - i));
                    x.retires.extend(retire);
                    let tete: Value = serde_json::from_slice(&x.disque[&(a, None)]).unwrap();
                    let brut = String::from_utf8(donnees.to_vec()).unwrap();
                    let preuve = brut.contains(r#""k":"telephone""#);
                    assert!(
                        preuve || contient(&tete, &brut),
                        "envoyé avant d'être gardé"
                    );
                    let resultat = match x.refus {
                        Some(e) => Err(e),
                        None => Ok(Some([9; 16])),
                    };
                    if resultat.is_ok() {
                        x.partis.push(donnees.to_vec());
                        if !self.coupe {
                            self.recu(1 - i, donnees.to_vec(), minuteur);
                        }
                    }
                    let e = Evenement::Donne { demande, resultat };
                    self.file.push_back((i, e));
                    if let Ok(Some(envoi)) = resultat
                        && !self.tels[i].muet
                    {
                        let (ik, perdu) = (a, false);
                        let e = Evenement::GesteFini { ik, envoi, perdu };
                        self.file.push_back((i, e));
                    }
                }
                Action::Oublier {
                    demande, ids, par, ..
                } => {
                    x.oublies.push((ids, par));
                    let resultat = Ok(None);
                    let e = Evenement::Donne { demande, resultat };
                    self.file.push_back((i, e));
                }
                Action::Remis { remise } => x.remis.push(remise),
                Action::Reponse { demande, resultat } => {
                    assert!(x.reponses.insert(demande, resultat).is_none());
                }
                Action::Contenu {
                    demande, contenu, ..
                } => {
                    x.contenus.insert(demande, contenu);
                }
                Action::Suspect { .. } => x.suspects += 1,
                Action::Entrer { .. } => panic!("aucun groupe ici"),
                Action::GestePerdu { id, geste, .. } => x.perdus.push((id, geste)),
                Action::Signer {
                    demande, enonce, ..
                } => {
                    if let Some(l) = &mut x.muette {
                        l.push((demande, enonce.to_vec()));
                        continue;
                    }
                    let preuve = x.puce.map(|g| {
                        let s: Signature = cle(g).sign(&enonce);
                        (publique(&cle(g)), s.to_der().as_bytes().to_vec())
                    });
                    let e = Evenement::Signe { demande, preuve };
                    self.file.push_back((i, e));
                }
                Action::Reveiller { a } => x.reveil = Some(a),
            }
        }
    }

    /// Ce que le faux serveur a reçu est scellé de nouveau : même clé, mêmes octets.
    fn app_fabrique(
        &mut self,
        i: usize,
        cle: (Ik, Id),
        quoi: Quoi,
        taille: u64,
    ) -> fichiers::Reponse {
        use fichiers::Reponse as R;
        match quoi {
            Quoi::LireOriginal { de, a, .. } => R::Original(Some((octets_de(de, a), taille, 7))),
            Quoi::Telecharger { de, octets, .. } => {
                assert!(octets == octets_de(de, de + octets.len() as u64));
                R::Ecrit(true)
            }
            Quoi::Envoyer {
                chemin,
                jeton,
                octets,
            } => {
                let statut = Some(self.fichiers.compter(&chemin, &jeton, octets.len()));
                R::Http {
                    statut,
                    octets: vec![],
                }
            }
            Quoi::Recevoir { chemin, .. } => {
                let n = chemin.rsplit('/').next().unwrap().parse().unwrap();
                let l = self.tels[1 - i].m.fil(&ik(i)).next().unwrap();
                let Corps::Piece(p) = &l.corps else {
                    unreachable!()
                };
                let Transfert::Envoi { k, .. } = &p.transfert else {
                    unreachable!()
                };
                let f = Fichier {
                    r: p.r.as_bytes(),
                    k: k.as_bytes(),
                    nom: &p.nom,
                    mime: &p.mime,
                    taille,
                };
                let (de, a) = plage(taille, n);
                let (octets, _) = f.sceller(&hasard(), n, &octets_de(de, a), None).unwrap();
                R::Http {
                    statut: Some(200),
                    octets,
                }
            }
            q => faux::app(&mut self.tels[i].pieces, None, cle, q),
        }
    }

    /// L'app lit, écrit et transporte ; elle ne sait rien du reste.
    fn app_fichier(&mut self, i: usize, cle: (Ik, Id), quoi: Quoi) -> fichiers::Reponse {
        use fichiers::Reponse as R;
        if let Some(taille) = self.fabrique {
            return self.app_fabrique(i, cle, quoi, taille);
        }
        let x = &mut self.tels[i];
        if matches!(quoi, Quoi::Envoyer { .. } | Quoi::Recevoir { .. }) {
            if x.passent == 0 {
                let (statut, octets) = (None, vec![]);
                return R::Http { statut, octets };
            }
            x.passent -= 1;
        }
        if x.disque_plein && matches!(quoi, Quoi::Ecrire { .. } | Quoi::Telecharger { .. }) {
            x.telecharges.remove(&cle.1);
            return R::Ecrit(false);
        }
        // Jamais deux contenus différents sous la même clé (ici, la pièce) et les mêmes nonces (le segment).
        if let Quoi::Envoyer { chemin, octets, .. } = &quoi {
            // Le bourrage change à chaque fois : seul le début, toujours du fichier, se compare.
            let debut = octets[..1000].to_vec();
            let avant = x.sous_cle.insert((cle.1, chemin.clone()), debut.clone());
            assert!(
                avant.is_none_or(|a| a == debut),
                "deux contenus sous un nonce"
            );
        }
        match quoi {
            Quoi::LireOriginal { chemin, de, a } => {
                assert!(a - de <= 4 << 20);
                let o = x.originaux.get(&*chemin);
                return R::Original(o.map(|(o, date)| {
                    let fin = (a as usize).min(o.len());
                    let l = o.get(de as usize..fin).unwrap_or_default();
                    (Secret::new(l.to_vec()), o.len() as u64, *date)
                }));
            }
            Quoi::Telecharger {
                nom,
                de,
                octets,
                fin,
            } => {
                let f = x.telecharges.entry(cle.1).or_default();
                assert_eq!((f.1.len() as u64, f.2), (de, false), "à la suite");
                f.0 = nom.to_string();
                f.1.extend_from_slice(&octets);
                f.2 = fin;
                return R::Ecrit(true);
            }
            _ => {}
        }
        // L'empreinte du segment est déjà sur le disque.
        if let Quoi::Envoyer { chemin, .. } = &quoi {
            let n: usize = chemin.rsplit('/').next().unwrap().parse().unwrap();
            let range = x.disque.values().any(|o| {
                let v: Value = serde_json::from_slice(o).unwrap();
                let l = v["corps"]["transfert"]["scelles"].as_str();
                l.is_some_and(|l| unb64u(l).unwrap().len() > 32 * n)
            });
            assert!(range, "segment envoyé avant d'être gardé");
        }
        faux::app(&mut x.pieces, Some(&mut self.fichiers), cle, quoi)
    }

    /// Fichier de `taille` octets que `i` a gardé pour l'envoyer.
    fn piece(&mut self, i: usize, nom: &str, taille: usize) -> Neuf {
        self.numero += 1;
        let mut piece = [4; 16];
        piece[..8].copy_from_slice(&self.numero.to_be_bytes());
        let o = (0..taille).map(|k| (k / 9 % 251) as u8).collect();
        self.tels[i].pieces.insert((ik(1 - i), piece), o);
        Neuf::Fichier {
            piece,
            nom: texte(nom),
            mime: "image/jpeg".into(),
            taille: taille as u64,
            sorte: SortePiece::Image,
            duree_ms: None,
        }
    }

    fn recu(&mut self, i: usize, donnees: Vec<u8>, minuteur: u8) {
        self.numero += 1;
        let e = Evenement::Recu {
            remise: self.numero,
            ik: ik(1 - i),
            auteur: None,
            donnees: Secret::new(donnees),
            minuteur,
            telephone: self.tels[i].reconnu.map(|g| publique(&cle(g))),
            preuve: None,
        };
        self.file.push_back((i, e));
    }

    fn tourner(&mut self) {
        loop {
            // Comme l'app : dit si les boîtes sont à jour, quand un délai en dépend.
            for (i, x) in self.tels.iter().enumerate() {
                let a_jour = !x.hors_ligne;
                let l = x.m.attentes().filter(|(_, avant)| *avant != a_jour);
                let l = l.map(|(ik, _)| (i, Evenement::Boite { ik, a_jour }));
                self.file.extend(l);
            }
            let Some((i, e)) = self.file.pop_front() else {
                return;
            };
            let cx = self.cx();
            let l = self.tels[i].m.traiter(&cx, e);
            self.faire(i, l);
        }
    }

    fn ev(&mut self, i: usize, e: Evenement) {
        self.file.push_back((i, e));
        self.tourner();
    }

    fn demander(&mut self, i: usize, e: impl FnOnce(u64, Ik) -> Evenement) -> u64 {
        self.numero += 1;
        let n = self.numero;
        self.ev(i, e(n, ik(1 - i)));
        n
    }

    fn fin(&mut self, i: usize, e: impl FnOnce(u64, Ik) -> Evenement) -> Fin {
        let n = self.demander(i, e);
        self.tels[i].reponses[&n]
    }

    fn envoyer(&mut self, i: usize, quoi: Neuf, minuteur: u8) -> Fin {
        self.fin(i, |demande, ik| Evenement::Envoyer {
            demande,
            ik,
            quoi,
            minuteur,
        })
    }

    fn dire(&mut self, i: usize, x: &str, minuteur: u8) -> Id {
        let quoi = Neuf::Texte {
            x: texte(x),
            cite: None,
        };
        self.envoyer(i, quoi, minuteur).unwrap().unwrap()
    }

    fn agir(&mut self, i: usize, id: Id, acte: Acte) -> Fin {
        self.fin(i, |demande, ik| Evenement::Agir {
            demande,
            ik,
            id,
            acte,
        })
    }

    fn vus(&mut self, i: usize, ids: &[Id]) {
        let ids = ids.to_vec();
        self.ev(i, Evenement::Vus { ik: ik(1 - i), ids });
    }

    fn ouvrir(&mut self, i: usize, id: Id, code: Option<&str>) -> Result<Contenu, Refus> {
        let n = self.demander(i, |demande, ik| Evenement::Ouvrir {
            demande,
            ik,
            id,
            code: code.map(texte),
        });
        let x = &mut self.tels[i];
        match x.contenus.remove(&n) {
            Some(c) => Ok(c),
            None => Err(x.reponses[&n].unwrap_err()),
        }
    }

    /// Message écrit à la main, reçu par `i`.
    fn hostile(&mut self, i: usize, id: Id, message: Message) {
        self.hostile_a(i, id, T0 + self.t, message, UNE_HEURE);
    }

    fn hostile_a(&mut self, i: usize, id: Id, heure_ms: u64, message: Message, minuteur: u8) {
        let e = Enveloppe {
            id,
            heure_ms,
            regle: Regle::Desactive,
            message,
        };
        self.recu(i, encoder(&e).unwrap().to_vec(), minuteur);
        self.tourner();
    }

    fn hostile_conv(&mut self, i: usize, id: Id, message: MessageConv) {
        let e = EnveloppeConv {
            id,
            heure_ms: T0 + self.t,
            regle: Regle::Desactive,
            message,
        };
        self.recu(i, encoder_conv(&e).unwrap().to_vec(), UNE_HEURE);
        self.tourner();
    }

    fn avancer(&mut self, ms: u64) {
        let fin = self.t + ms;
        for _ in 0..10_000 {
            let echu = |i: usize| self.tels[i].reveil.filter(|a| *a <= fin).map(|a| (a, i));
            let Some((a, i)) = [A, B].into_iter().filter_map(echu).min() else {
                self.t = fin;
                return;
            };
            self.t = self.t.max(a);
            self.tels[i].reveil = None;
            self.ev(i, Evenement::Heure);
        }
        panic!("réveils sans fin");
    }

    /// L'app est tuée, puis relancée sur son disque.
    fn relancer(&mut self, i: usize) {
        self.relancer_sans_tourner(i);
        self.tourner();
    }

    fn relancer_sans_tourner(&mut self, i: usize) {
        self.file.retain(|(j, _)| *j != i);
        let disque = std::mem::take(&mut self.tels[i].disque);
        let (t, actions) = tel(&self.cx(), ik(i), disque);
        let Tel {
            refus,
            puce,
            reconnu,
            passent,
            ..
        } = self.tels[i];
        let pieces = std::mem::take(&mut self.tels[i].pieces);
        let nommees = std::mem::take(&mut self.tels[i].nommees);
        let originaux = std::mem::take(&mut self.tels[i].originaux);
        let sous_cle = std::mem::take(&mut self.tels[i].sous_cle);
        // Comme le téléphone à l'ouverture : ce qui n'est pas fini s'en va.
        let mut telecharges = std::mem::take(&mut self.tels[i].telecharges);
        telecharges.retain(|_, f| f.2);
        self.tels[i] = Tel {
            originaux,
            sous_cle,
            telecharges,
            pieces,
            nommees,
            passent,
            refus,
            puce,
            reconnu,
            ..t
        };
        self.faire(i, actions);
    }

    fn ligne(&self, i: usize, id: &Id) -> Option<&Ligne> {
        self.tels[i].m.ligne(&ik(1 - i), id)
    }

    fn textes(&self, i: usize) -> Vec<&str> {
        let l = self.tels[i].m.fil(&ik(1 - i));
        l.map(|l| match &l.corps {
            Corps::Texte { x, .. } => x.as_str(),
            _ => "-",
        })
        .collect()
    }

    fn sur_disque(&self, i: usize, quoi: &str) -> bool {
        let mut l = self.tels[i].disque.values();
        l.any(|o| contient(&serde_json::from_slice(o).unwrap(), quoi))
    }

    fn proteger(&mut self, i: usize, x: &str, code: Option<&str>) -> Id {
        let quoi = Neuf::Protege {
            genre: Genre::Texte,
            duree_ms: None,
            contenu: Contenu::Texte { x: texte(x) },
            code: code.map(texte),
            secours: "Message protégé".into(),
        };
        self.envoyer(i, quoi, UNE_HEURE).unwrap().unwrap()
    }
}

fn est_texte(c: Result<Contenu, Refus>, attendu: &str) {
    let Ok(Contenu::Texte { x }) = c else {
        panic!("pas de contenu : {c:?}")
    };
    assert_eq!(x.as_str(), attendu);
}

// ------------------------------------------------------------------ fil, lu, minuteurs

#[test]
fn echange_dans_l_ordre_jusqu_a_l_effacement() {
    let mut m = Monde::nouveau();
    let un = m.dire(A, "  un  ", UNE_HEURE);
    let deux = m.dire(B, "deux", UNE_HEURE);
    for i in [A, B] {
        assert_eq!(m.textes(i), ["un", "deux"]);
    }
    assert_eq!(m.ligne(A, &un).unwrap().etat, Etat::Confie([9; 16]));
    assert_eq!(m.ligne(B, &un).unwrap().etat, Etat::Recu);
    // Jamais ouvert : le minuteur ne part pas.
    m.avancer(2 * HEURE);
    m.vus(B, &[un]);
    let vu = Some(T0 + 2 * HEURE);
    assert_eq!([A, B].map(|i| m.ligne(i, &un).unwrap().vu), [vu, vu]);
    m.avancer(HEURE - 1);
    assert_eq!([A, B].map(|i| m.textes(i).len()), [2, 2]);
    m.avancer(1);
    // Effacé au même moment des deux écrans et des deux disques.
    for i in [A, B] {
        assert_eq!(m.textes(i), ["deux"]);
        assert!(m.ligne(i, &un).is_none() && !m.sur_disque(i, "\"un\""));
    }
    assert!(m.ligne(A, &deux).unwrap().vu.is_none());
}

#[test]
fn des_lu_trente_secondes_apres_la_lecture() {
    let mut m = Monde::nouveau();
    let id = m.dire(A, "vite", DES_LU);
    m.vus(B, &[id]);
    m.avancer(29_999);
    assert!([A, B].iter().all(|i| m.ligne(*i, &id).is_some()));
    m.avancer(1);
    assert!([A, B].iter().all(|i| m.ligne(*i, &id).is_none()));
    assert!(!m.sur_disque(A, "vite") && !m.sur_disque(B, "vite"));
}

/// Le minuteur de 7 jours, vu le sixième jour, n'allonge pas la vie du message.
#[test]
fn jamais_plus_de_sept_jours() {
    let mut m = Monde::nouveau();
    let id = m.dire(A, "long", SEPT_JOURS);
    m.avancer(6 * JOUR);
    m.vus(B, &[id]);
    m.avancer(JOUR - 1);
    assert!([A, B].iter().all(|i| m.ligne(*i, &id).is_some()));
    m.avancer(1);
    assert!([A, B].iter().all(|i| m.ligne(*i, &id).is_none()));
}

/// L'heure d'un message ou d'un accusé est dite par l'autre : elle est bornée.
#[test]
fn heures_menteuses_bornees() {
    let mut m = Monde::nouveau();
    m.avancer(HEURE);
    let t = T0 + HEURE;
    // Daté du futur : arrivé maintenant, il part dans 7 jours au plus.
    let futur = Message::Texte { x: "futur".into() };
    m.hostile_a(A, [1; 16], t + 30 * JOUR, futur, 6);
    assert_eq!(m.ligne(A, &[1; 16]).unwrap().heure, t);
    // Déjà vieux de 7 jours : pas montré.
    let vieux = Message::Texte { x: "vieux".into() };
    m.hostile_a(A, [2; 16], t - 7 * JOUR, vieux, 5);
    assert_eq!(m.textes(A), ["futur"]);
    // Lu « dans dix jours » : compté depuis maintenant ; « avant l'envoi » : depuis l'envoi.
    m.coupe = true;
    let (x, y) = (m.dire(A, "x", UNE_HEURE), m.dire(A, "y", UNE_HEURE));
    m.avancer(MIN);
    let vu = |id| Message::Vu { ids: vec![id] };
    m.hostile_a(A, [3; 16], t + 10 * JOUR, vu(x), 5);
    m.hostile_a(A, [4; 16], 0, vu(y), 5);
    assert_eq!(m.ligne(A, &x).unwrap().vu, Some(t + MIN));
    assert_eq!(m.ligne(A, &y).unwrap().vu, Some(t));
    // Un second accusé ne repousse rien.
    m.avancer(MIN);
    m.hostile_a(A, [5; 16], t + 2 * MIN, vu(x), 5);
    assert_eq!(m.ligne(A, &x).unwrap().vu, Some(t + MIN));
    m.avancer(7 * JOUR);
    assert!(m.tels[A].m.fil(&ik(B)).next().is_none());
}

/// « Renvoyer » un message pas parti ne renvoie que lui ; les non vus effacés se renvoient ensemble, sans lui.
#[test]
fn renvoyer_un_seul_message() {
    let mut m = Monde::nouveau();
    m.dire(A, "jamais vu", SEPT_JOURS);
    m.avancer(7 * JOUR);
    m.tels[A].refus = Some(conversations::Erreur::Perdue);
    let un = m.dire(A, "un", UNE_HEURE);
    m.dire(A, "deux", UNE_HEURE);
    m.tels[A].refus = None;
    let restent = |m: &Monde| {
        let etats = m.tels[A].m.fil(&ik(B)).map(|l| l.etat);
        etats
            .filter(|e| matches!(e, Etat::NonVu | Etat::Echec))
            .collect::<Vec<_>>()
    };
    let id = Some(un);
    m.fin(A, |demande, ik| Evenement::Renvoyer { demande, ik, id })
        .unwrap();
    assert_eq!(m.textes(B), ["un"]);
    assert_eq!(restent(&m), [Etat::NonVu, Etat::Echec]);
    let id = None;
    m.fin(A, |demande, ik| Evenement::Renvoyer { demande, ik, id })
        .unwrap();
    assert_eq!(m.textes(B), ["un", "jamais vu"]);
    assert_eq!(restent(&m), [Etat::Echec]);
}

/// Pas vu en 7 jours : gardé 24 h de plus chez l'expéditeur seulement, pour « Renvoyer ».
#[test]
fn non_vus_renvoyes_ou_effaces() {
    let mut m = Monde::nouveau();
    let texte_long = m.dire(A, "renvoie-moi", SEPT_JOURS);
    let des_lu = m.dire(A, "sans copie", DES_LU);
    m.avancer(7 * JOUR - HEURE);
    m.agir(A, texte_long, epingler()).unwrap();
    m.avancer(HEURE);
    assert!(m.textes(B).is_empty() && !m.sur_disque(B, "renvoie-moi"));
    for id in [texte_long, des_lu] {
        assert_eq!(m.ligne(A, &id).unwrap().etat, Etat::NonVu);
    }
    assert!(m.ligne(A, &des_lu).unwrap().corps == Corps::Vide);
    // La boîte d'envoi lâche aussi les siennes.
    let oublies = [(vec![texte_long, des_lu], None)];
    assert_eq!(m.tels[A].oublies, oublies);
    assert!(!m.sur_disque(A, "sans copie") && m.sur_disque(A, "renvoie-moi"));
    // Plus un message : ni geste, ni recherche, ni épingle, ni accusé tardif.
    let refus = m.agir(A, texte_long, Acte::Reagir("👍".into()));
    assert_eq!(refus, Err(Refus::Interdit));
    assert!(m.tels[A].m.chercher(None, "renvoie").is_empty());
    assert!(m.tels[A].m.epingle(&ik(B)).is_none());
    let ids = vec![texte_long];
    m.hostile(A, [1; 16], Message::Vu { ids });
    assert_eq!(m.ligne(A, &texte_long).unwrap().vu, None);

    let r = m.fin(A, |demande, ik| Evenement::Renvoyer {
        demande,
        ik,
        id: None,
    });
    assert_eq!(r, Ok(None));
    assert_eq!(m.textes(B), ["renvoie-moi"]);
    assert!(m.ligne(A, &texte_long).is_none());
    // Sans « Renvoyer », tout part 24 h après.
    m.avancer(JOUR);
    assert_eq!(m.textes(A), ["renvoie-moi"]);
    m.avancer(7 * JOUR);
    assert!(m.textes(A).is_empty() && !m.sur_disque(A, "renvoie-moi"));
}

// ------------------------------------------------------------------ gestes

#[test]
fn repondre_et_reagir() {
    let mut m = Monde::nouveau();
    let un = m.dire(A, "question ?", UNE_HEURE);
    let quoi = Neuf::Texte {
        x: texte("réponse"),
        cite: Some(un),
    };
    let deux = m.envoyer(B, quoi, UNE_HEURE).unwrap().unwrap();
    let Corps::Texte { cite, .. } = &m.ligne(A, &deux).unwrap().corps else {
        panic!()
    };
    assert_eq!(*cite, Some(un));

    let reactions = |m: &Monde, i: usize| {
        let l = m.ligne(i, &un).unwrap();
        (l.ma_reaction.clone(), l.sa_reaction.clone())
    };
    let (pouce, coeur) = (Some("👍".to_owned()), Some("❤️".to_owned()));
    m.agir(B, un, Acte::Reagir("👍".into())).unwrap();
    m.agir(A, un, Acte::Reagir("👍".into())).unwrap();
    // Une seule par personne : la suivante remplace, la même retire.
    m.agir(B, un, Acte::Reagir("❤️".into())).unwrap();
    assert_eq!(reactions(&m, B), (coeur.clone(), pouce.clone()));
    assert_eq!(reactions(&m, A), (pouce.clone(), coeur));
    m.agir(B, un, Acte::Reagir("❤️".into())).unwrap();
    assert_eq!(reactions(&m, A), (pouce, None));
    let refus = m.agir(B, un, Acte::Reagir("pas un émoji".into()));
    assert!(matches!(refus, Err(Refus::Moteur(_))));
}

#[test]
fn modifier_tant_que_l_autre_n_a_pas_vu() {
    let mut m = Monde::nouveau();
    let id = m.dire(A, "avant", UNE_HEURE);
    m.agir(A, id, Acte::Modifier(texte("après"))).unwrap();
    for i in [A, B] {
        assert_eq!(m.textes(i), ["après"]);
        assert!(m.ligne(i, &id).unwrap().modifie && !m.sur_disque(i, "avant"));
    }
    // La copie gardée pour un renvoi porte le nouveau texte, sous le même identifiant.
    let (ids, par) = m.tels[A].oublies.last().unwrap();
    assert_eq!(ids, &[id]);
    let par = decoder(par.as_ref().unwrap()).unwrap();
    assert_eq!(
        (par.id, par.message),
        (id, Message::Texte { x: "après".into() })
    );

    let refus = m.agir(B, id, Acte::Modifier(texte("pas à moi")));
    assert_eq!(refus, Err(Refus::Interdit));
    m.vus(B, &[id]);
    let refus = m.agir(A, id, Acte::Modifier(texte("trop tard")));
    assert_eq!(refus, Err(Refus::Interdit));
    // Une app modifiée l'envoie quand même : rien ne change chez celui qui a lu.
    let x = "trop tard".to_owned();
    m.hostile(B, [1; 16], Message::Modif { cible: id, x });
    assert_eq!(m.textes(B), ["après"]);
}

#[test]
fn supprimer_pour_moi_ou_pour_les_deux() {
    let mut m = Monde::nouveau();
    let [un, deux, trois] = ["un", "deux", "trois"].map(|x| m.dire(A, x, UNE_HEURE));
    let supprimer = |pour_deux| Acte::Supprimer { pour_deux };
    m.agir(B, un, supprimer(false)).unwrap();
    assert_eq!((m.textes(A).len(), m.textes(B).len()), (3, 2));
    // Le destinataire aussi peut supprimer pour les deux.
    m.agir(B, deux, supprimer(true)).unwrap();
    assert_eq!(
        (m.textes(A), m.textes(B)),
        (vec!["un", "trois"], vec!["trois"])
    );
    m.agir(A, trois, supprimer(true)).unwrap();
    assert_eq!((m.textes(A), m.textes(B).len()), (vec!["un"], 0));
    // Pas encore remis, le serveur le vide aussi ; celui de l'autre ne m'appartient pas.
    assert_eq!(m.tels[A].retires, [[9; 16]]);
    assert!(m.tels[B].retires.is_empty());
    // Les copies de mes messages quittent aussi la boîte d'envoi, le retrait non.
    let oublies: Vec<Id> = m.tels[A].oublies.iter().flat_map(|o| o.0.clone()).collect();
    assert_eq!(oublies, [deux, trois]);
    assert!(!m.sur_disque(A, "deux") && !m.sur_disque(A, "trois") && !m.sur_disque(B, "un"));
    assert_eq!(m.agir(A, trois, supprimer(true)), Err(Refus::Absent));
    m.relancer(B);
    assert!(m.textes(B).is_empty());
}

/// Supprimé ou modifié avant d'être pris par la boîte d'envoi : l'autre n'en sait rien.
#[test]
fn supprime_ou_modifie_avant_de_partir() {
    let mut m = Monde::nouveau();
    m.tels[A].refus = Some(conversations::Erreur::RetourEnCours);
    let premier = m.dire(A, "premier", UNE_HEURE);
    let jamais = m.dire(A, "jamais parti", UNE_HEURE);
    let brouillon = m.dire(A, "brouillon", UNE_HEURE);
    m.agir(A, jamais, Acte::Supprimer { pour_deux: true })
        .unwrap();
    m.agir(A, brouillon, Acte::Modifier(texte("propre")))
        .unwrap();
    assert!(!m.sur_disque(A, "jamais parti") && !m.sur_disque(A, "brouillon"));
    assert_eq!(m.ligne(A, &premier).unwrap().etat, Etat::Attente);
    m.tels[A].refus = None;
    m.avancer(MIN);
    assert_eq!(m.textes(B), ["premier", "propre"]);
    assert_eq!((m.tels[A].partis.len(), m.tels[A].oublies.len()), (2, 0));
}

#[test]
fn epingler_un_jour_sans_prolonger() {
    let mut m = Monde::nouveau();
    let [un, deux] = ["un", "deux"].map(|x| m.dire(A, x, UNE_HEURE));
    m.agir(B, un, epingler()).unwrap();
    let epingles = |m: &Monde| {
        let id = |l: Option<&Ligne>| l.map(|l| l.id);
        let (a, b) = (&m.tels[A].m, &m.tels[B].m);
        // Le bandeau chez B seulement ; A le voit sur la bulle.
        assert_eq!(
            (a.epingle(&ik(B)), b.epingle_autre(&ik(A))).0.map(|l| l.id),
            None
        );
        (id(b.epingle(&ik(A))), id(a.epingle_autre(&ik(B))))
    };
    assert_eq!(epingles(&m), (Some(un), Some(un)));
    // Un seul à la fois.
    m.agir(B, deux, epingler()).unwrap();
    m.agir(B, un, Acte::Epingler(false)).unwrap();
    assert_eq!(epingles(&m), (Some(deux), Some(deux)));
    m.agir(B, deux, Acte::Epingler(false)).unwrap();
    assert_eq!(epingles(&m), (None, None));
    m.agir(B, deux, epingler()).unwrap();
    m.avancer(JOUR - 1);
    assert_eq!(epingles(&m), (Some(deux), Some(deux)));
    m.avancer(1);
    assert_eq!(epingles(&m), (None, None));
}

fn epingler() -> Acte {
    Acte::Epingler(true)
}

fn hex(o: &[u8]) -> String {
    o.iter().map(|x| format!("{x:02x}")).collect()
}

fn notes(m: &Monde, i: usize) -> Vec<(bool, &str)> {
    let l = m.tels[i].m.fil(&NOTES).map(|l| {
        let Corps::Texte { x, .. } = &l.corps else {
            panic!("pas un texte");
        };
        (l.moi, x.as_str())
    });
    l.collect()
}

/// D42-300 : à la fin de l'épingle, le message quitte la discussion des deux côtés et entre dans les
/// notes de qui l'a mise, une seule fois ; retirée avant, il reprend son heure.
#[test]
fn epingle_finit_dans_les_notes() {
    let mut m = Monde::nouveau();
    let [un, deux, sept] = [("un", UNE_HEURE), ("deux", UNE_HEURE), ("sept", SEPT_JOURS)]
        .map(|(x, d)| m.dire(A, x, d));
    m.vus(B, &[un, sept]);
    m.avancer(MIN);
    m.agir(B, un, epingler()).unwrap();
    let fin = m.ligne(A, &un).unwrap().heure + MIN + JOUR;
    m.avancer(2 * HEURE);
    for i in [A, B] {
        // L'heure gardée n'est pas celle du redémarrage.
        m.relancer(i);
        assert_eq!(m.ligne(i, &un).unwrap().epingle.unwrap().fin, fin);
    }
    m.avancer(JOUR - 2 * HEURE - 1);
    assert!(m.ligne(A, &un).is_some() && m.ligne(B, &un).is_some());
    assert!(notes(&m, B).is_empty());
    m.avancer(1);
    assert!(m.ligne(A, &un).is_none() && m.ligne(B, &un).is_none());
    assert_eq!(notes(&m, B), [(false, "un")]);
    assert!(notes(&m, A).is_empty(), "son auteur ne garde rien de plus");
    // Sa propre durée était plus longue : il part avec l'épingle.
    m.agir(A, sept, epingler()).unwrap();
    m.avancer(JOUR);
    assert!(m.ligne(A, &sept).is_none() && m.ligne(B, &sept).is_none());
    assert_eq!(notes(&m, A), [(false, "sept")]);
    // Retirée à temps : son heure à lui ; déjà passée : aussitôt. Rien dans les notes.
    m.vus(B, &[deux]);
    m.agir(A, deux, epingler()).unwrap();
    m.avancer(HEURE / 2);
    m.agir(A, deux, Acte::Epingler(false)).unwrap();
    m.avancer(HEURE / 2 - 1);
    assert!(m.ligne(A, &deux).is_some() && m.ligne(B, &deux).is_some());
    m.agir(A, deux, epingler()).unwrap();
    m.avancer(HEURE);
    assert!(m.ligne(A, &deux).is_some() && m.ligne(B, &deux).is_some());
    m.agir(A, deux, Acte::Epingler(false)).unwrap();
    m.avancer(0);
    assert!(m.ligne(A, &deux).is_none() && m.ligne(B, &deux).is_none());
    // Les notes ne s'effacent jamais seules, et ne sont pas une discussion de la liste.
    m.avancer(60 * JOUR);
    m.relancer(B);
    assert_eq!(notes(&m, B), [(false, "un")]);
    assert_eq!(notes(&m, A), [(false, "sept")]);
    assert!(m.tels[B].m.liste().iter().all(|r| r.ik != NOTES));
    // Arrivée sans que je la voie : elle se compte jusque-là.
    assert_eq!([A, B].map(|i| m.tels[i].m.notes_neuves()), [1, 1]);
    let ids = m.tels[B].m.fil(&NOTES).map(|l| l.id).collect();
    m.ev(B, Evenement::Vus { ik: NOTES, ids });
    m.relancer(B);
    assert_eq!(m.tels[B].m.notes_neuves(), 0);
}

/// Effacé par son auteur avant la fin : rien dans les notes, même si l'app de l'autre était fermée.
#[test]
fn epingle_d_un_message_efface_sans_note() {
    let mut m = Monde::nouveau();
    let id = m.dire(A, "regretté", UNE_HEURE);
    m.vus(B, &[id]);
    m.agir(B, id, epingler()).unwrap();
    m.tels[B].hors_ligne = true;
    m.coupe = true;
    m.agir(A, id, Acte::Supprimer { pour_deux: true }).unwrap();
    let retrait = m.tels[A].partis.last().unwrap().clone();
    m.coupe = false;
    m.avancer(2 * JOUR);
    // Sans réseau, rien ne dit qu'il existe encore : il attend, et sans réveil en boucle.
    assert!(notes(&m, B).is_empty() && m.ligne(B, &id).is_some());
    m.recu(B, retrait, SEPT_JOURS);
    m.tels[B].hors_ligne = false;
    m.tourner();
    assert!(notes(&m, B).is_empty() && m.ligne(B, &id).is_none());
}

/// App tuée entre la note et le retrait du message : une note, pas deux, et jamais zéro.
#[test]
fn note_une_seule_fois_malgre_une_coupure() {
    let mut m = Monde::nouveau();
    let id = m.dire(A, "garde-moi", UNE_HEURE);
    m.vus(B, &[id]);
    m.agir(B, id, epingler()).unwrap();
    // Rien n'est écrit ; puis la note seule ; puis tout.
    for ecrites in 0..2 {
        m.tels[B].tenus = Some(vec![]);
        if ecrites == 0 {
            m.avancer(JOUR);
        } else {
            m.tourner();
        }
        let tenus = m.tels[B].tenus.take().unwrap();
        let notes_seules = |a: &Action| matches!(a, Action::Ranger { ik, .. } if *ik == NOTES);
        assert!(
            !tenus.is_empty() && tenus.iter().all(notes_seules),
            "la note d'abord"
        );
        if ecrites == 1 {
            m.faire(B, tenus);
            m.file.clear();
        }
        m.relancer_sans_tourner(B);
    }
    m.tourner();
    assert_eq!(notes(&m, B), [(false, "garde-moi")]);
    assert!(m.ligne(B, &id).is_none());
    m.relancer(B);
    assert_eq!(notes(&m, B), [(false, "garde-moi")]);
}

/// Épinglé de nouveau une fois noté : toujours une seule note, sauf si elle a été supprimée.
#[test]
fn epingle_deja_notee() {
    let mut m = Monde::nouveau();
    let id = m.dire(A, "garde-moi", UNE_HEURE);
    for _ in 0..2 {
        m.agir(A, id, epingler()).unwrap();
        m.avancer(JOUR);
        assert_eq!(notes(&m, A), [(false, "garde-moi")]);
        assert!(m.ligne(A, &id).is_some(), "pas encore lu");
    }
}

/// Ce que j'écris moi-même : à droite, sans rien au réseau ; ni réaction, ni épingle, ni protégé.
#[test]
fn mes_notes() {
    assert!(ed25519_dalek::VerifyingKey::from_bytes(&NOTES).is_err());
    let mut m = Monde::nouveau();
    let partis = m.tels[A].partis.len();
    let note = |x: &str| Neuf::Texte {
        x: Zeroizing::new(x.to_owned()),
        cite: None,
    };
    let fin = |m: &mut Monde, quoi| {
        let minuteur = UNE_HEURE;
        m.fin(A, |demande, _| Evenement::Envoyer {
            demande,
            ik: NOTES,
            quoi,
            minuteur,
        })
    };
    let id = fin(&mut m, note("Code du garage")).unwrap().unwrap();
    assert_eq!(
        fin(&mut m, Neuf::Question(Zeroizing::new("?".to_owned()))),
        Err(Refus::Interdit)
    );
    let agir = |m: &mut Monde, acte| {
        m.fin(A, |demande, _| Evenement::Agir {
            demande,
            ik: NOTES,
            id,
            acte,
        })
    };
    for acte in [epingler(), Acte::Reagir("👍".into())] {
        assert_eq!(agir(&mut m, acte), Err(Refus::Interdit));
    }
    m.avancer(30 * JOUR);
    m.relancer(A);
    assert_eq!(notes(&m, A), [(true, "Code du garage")]);
    agir(&mut m, Acte::Supprimer { pour_deux: false }).unwrap();
    assert!(notes(&m, A).is_empty() && !m.sur_disque(A, "Code du garage"));
    fin(&mut m, note("à nettoyer")).unwrap();
    m.fin(A, |demande, _| Evenement::Nettoyer {
        demande,
        ik: NOTES,
        pour_deux: false,
    })
    .unwrap();
    assert!(notes(&m, A).is_empty());
    assert_eq!(m.tels[A].partis.len(), partis, "rien n'est parti");
}

/// Une app modifiée ment sur l'heure ou épingle sans fin : le message de l'autre part quand même.
#[test]
fn epingle_hostile_bornee() {
    let mut m = Monde::nouveau();
    let id = m.dire(A, "à moi", UNE_HEURE);
    let debut = m.t;
    m.vus(B, &[id]);
    while m.ligne(A, &id).is_some() {
        m.agir(B, id, epingler()).unwrap();
        m.avancer(JOUR / 2);
    }
    assert_eq!(m.t, debut + 8 * JOUR);
}

/// L'autre ne touche que ce qu'il a le droit de toucher ; un identifiant déjà vu, une cible
/// absente ou effacée ne font rien.
#[test]
fn messages_hostiles_sans_effet() {
    let mut m = Monde::nouveau();
    let a_moi = m.dire(A, "à moi", UNE_HEURE);
    let x = || "remplacé".to_owned();
    // Modifier mon message ; reprendre son identifiant ; accuser son propre message.
    m.hostile(
        A,
        [1; 16],
        Message::Modif {
            cible: a_moi,
            x: x(),
        },
    );
    m.hostile(A, a_moi, Message::Texte { x: x() });
    m.hostile(A, [2; 16], Message::Texte { x: "de lui".into() });
    m.hostile(A, [2; 16], Message::Texte { x: x() });
    m.hostile(A, [3; 16], Message::Vu { ids: vec![[2; 16]] });
    assert_eq!(m.textes(A), ["à moi", "de lui"]);
    assert_eq!(m.ligne(A, &[2; 16]).unwrap().vu, None);
    // Cibles absentes.
    let cible = [77; 16];
    m.hostile(A, [4; 16], Message::Modif { cible, x: x() });
    let emoji = "👍".to_owned();
    m.hostile(
        A,
        [5; 16],
        Message::Reaction {
            cible,
            emoji: emoji.clone(),
        },
    );
    m.hostile_conv(A, [6; 16], MessageConv::Epingle { cible, pose: true });
    m.hostile_conv(
        A,
        [7; 16],
        MessageConv::QuestionVerdict {
            cible,
            accepte: false,
        },
    );
    let rep = MessageConv::QuestionReponse {
        cible: a_moi,
        x: x(),
    };
    m.hostile_conv(A, [8; 16], rep);
    assert_eq!(m.textes(A), ["à moi", "de lui"]);
    assert!(!m.sur_disque(A, "remplacé"));
    // Retrait arrivé avant son message : il ne sera pas montré.
    m.hostile(A, [9; 16], Message::Retrait { cible });
    m.hostile(A, cible, Message::Texte { x: x() });
    assert_eq!(m.textes(A).len(), 2);
    // Même réaction remise deux fois (app arrêtée entre deux) : comptée une fois.
    for _ in 0..2 {
        let emoji = emoji.clone();
        m.hostile(
            A,
            [10; 16],
            Message::Reaction {
                cible: a_moi,
                emoji,
            },
        );
    }
    assert_eq!(m.ligne(A, &a_moi).unwrap().sa_reaction, Some(emoji));
    // Illisible : accusé quand même, sinon il reviendrait sans fin.
    let avant = m.tels[A].remis.len();
    m.recu(A, b"{".to_vec(), 3);
    m.recu(A, vec![0xFF; 5000], 3);
    m.tourner();
    assert_eq!(m.tels[A].remis.len(), avant + 2);
    // Version plus récente : son texte de secours, comme un texte.
    let futur =
        r#"{"v":3,"id":"CwsLCwsLCwsLCwsLCwsLCw","t":1,"e":0,"k":"avenir","x":"Un sondage"}"#;
    m.recu(
        A,
        futur
            .replace("\"t\":1", &format!("\"t\":{T0}"))
            .into_bytes(),
        3,
    );
    m.tourner();
    assert_eq!(m.textes(A)[2], "Un sondage");
}

/// Une avalanche de messages ne chasse que les messages de celui qui l'envoie.
#[test]
fn avalanche_bornee() {
    let mut m = Monde::nouveau();
    m.coupe = true;
    m.dire(A, "à garder", SEPT_JOURS);
    for n in 0..LIGNES_MAX as u32 + 3 {
        let mut id = [0; 16];
        id[..4].copy_from_slice(&n.to_be_bytes());
        m.hostile(A, id, Message::Texte { x: n.to_string() });
    }
    let l = m.textes(A);
    assert_eq!(l.len(), LIGNES_MAX + 1);
    assert_eq!((l[0], l[1]), ("à garder", "3"));
    assert_eq!(m.tels[A].disque.len(), LIGNES_MAX + 2);
}

// ------------------------------------------------------------------ non-lus, liste, recherche

#[test]
fn non_lus_et_ordre_de_la_liste() {
    let mut m = Monde::nouveau();
    let l: Vec<Id> = (0..60)
        .map(|n| m.dire(A, &n.to_string(), SEPT_JOURS))
        .collect();
    let non_lus = |m: &Monde| {
        let d = &m.tels[B].m;
        let premier = d.premier_non_lu(&ik(A)).map(|l| l.id);
        (d.liste()[0].non_lus, premier)
    };
    assert_eq!(non_lus(&m), (60, Some(l[0])));
    m.vus(B, &l[..1]);
    assert_eq!(non_lus(&m), (59, Some(l[1])));
    let avant = m.tels[B].partis.len();
    m.vus(B, &l);
    m.vus(B, &l);
    assert_eq!(non_lus(&m), (0, None));
    // 59 accusés en deux messages (50 au plus chacun), une seule fois.
    assert_eq!(m.tels[B].partis.len() - avant, 2);
    assert!(l.iter().all(|id| m.ligne(A, id).unwrap().vu.is_some()));

    // Quatre discussions : épinglée, puis non lues, puis les autres, la plus récente d'abord.
    let recu = |m: &mut Monde, de: u8, lu: bool| {
        m.avancer(MIN);
        let e = Enveloppe {
            id: [de; 16],
            heure_ms: T0 + m.t,
            regle: Regle::Desactive,
            message: Message::Texte { x: "x".into() },
        };
        let donnees = Secret::new(encoder(&e).unwrap().to_vec());
        let (ik, minuteur, remise) = ([de; 32], SEPT_JOURS, 0);
        m.ev(
            B,
            Evenement::Recu {
                remise,
                ik,
                auteur: None,
                donnees,
                minuteur,
                telephone: None,
                preuve: None,
            },
        );
        if lu {
            m.ev(
                B,
                Evenement::Vus {
                    ik,
                    ids: vec![[de; 16]],
                },
            );
        }
    };
    let ecrit = std::mem::replace(&mut m, Monde::nouveau());
    drop(ecrit);
    // Les envois de B vers ces contacts restent en attente : seule la liste compte ici.
    m.tels[B].tenus = Some(vec![]);
    for (de, lu) in [(10, false), (11, true), (12, false), (13, true)] {
        recu(&mut m, de, lu);
    }
    let ordre = |m: &Monde| {
        m.tels[B]
            .m
            .liste()
            .iter()
            .map(|r| r.ik[0])
            .collect::<Vec<_>>()
    };
    assert_eq!(ordre(&m), [12, 10, 13, 11]);
    let e = |demande, _| Evenement::EpinglerDiscussion {
        demande,
        ik: [11; 32],
        pose: true,
    };
    m.demander(B, e);
    assert_eq!(ordre(&m), [11, 12, 10, 13]);
}

#[test]
fn recherche_sans_casse_ni_accents() {
    let mut m = Monde::nouveau();
    let un = m.dire(A, "Rendez-vous cet ÉTÉ", UNE_HEURE);
    m.dire(A, "autre chose", UNE_HEURE);
    m.avancer(1);
    let p = m.piece(B, "plage d'été.jpg", 1234);
    let deux = m.envoyer(B, p, UNE_HEURE).unwrap().unwrap();
    m.proteger(A, "secret de l'été", None);
    let d = &m.tels[A].m;
    assert_eq!(d.chercher(None, " ete "), [(ik(B), deux), (ik(B), un)]);
    assert_eq!(d.chercher(Some(&ik(B)), "Été").len(), 2);
    assert!(d.chercher(Some(&[7; 32]), "ete").is_empty());
    assert!(d.chercher(None, "  ").is_empty() && d.chercher(None, "secret").is_empty());
    m.agir(A, un, Acte::Supprimer { pour_deux: false }).unwrap();
    assert_eq!(m.tels[A].m.chercher(None, "ete"), [(ik(B), deux)]);
}

// ------------------------------------------------------------------ messages protégés, questions

/// Modification et réactions que les conversations ne prendront jamais : l'état d'avant revient, et
/// c'est dit une fois par geste, même app relancée entre-temps.
#[test]
fn geste_perdu_remis_comme_avant_et_dit() {
    let mut m = Monde::nouveau();
    let (id, autre) = (m.dire(A, "avant", UNE_HEURE), m.dire(B, "à moi", UNE_HEURE));
    m.agir(A, autre, Acte::Reagir("👍".into())).unwrap();
    m.tels[A].refus = Some(conversations::Erreur::Perdue);
    m.agir(A, id, Acte::Modifier(texte("après"))).unwrap();
    m.agir(A, autre, Acte::Reagir("👎".into())).unwrap();
    let d = |m: &Monde, id: Id| {
        m.tels[A]
            .m
            .fil(&ik(B))
            .find(|l| l.id == id)
            .unwrap()
            .clone()
    };
    let texte_de = |l: &Ligne| match &l.corps {
        Corps::Texte { x, .. } => x.to_string(),
        _ => panic!("texte"),
    };
    let l = d(&m, id);
    assert_eq!((texte_de(&l).as_str(), l.modifie), ("avant", false));
    assert_eq!(d(&m, autre).ma_reaction.as_deref(), Some("👍"));
    assert_eq!(
        m.tels[A].perdus,
        [
            (Some(id), GestePerdu::Modification),
            (Some(autre), GestePerdu::Reaction)
        ]
    );
    m.tels[A].muet = true;
    // Pris par les conversations, puis perdus : deux de suite reviennent au premier état.
    m.tels[A].refus = None;
    m.tels[A].perdus.clear();
    m.agir(A, autre, Acte::Reagir("👎".into())).unwrap();
    m.agir(A, id, Acte::Modifier(texte("un"))).unwrap();
    m.agir(A, id, Acte::Modifier(texte("deux"))).unwrap();
    m.relancer(A);
    assert_eq!(texte_de(&d(&m, id)), "deux");
    let gestes: Vec<(Ik, Id)> = m.tels[A].m.gestes().collect();
    assert_eq!(gestes.len(), 2);
    for (ik, envoi) in gestes {
        let perdu = true;
        m.ev(A, Evenement::GesteFini { ik, envoi, perdu });
    }
    assert_eq!(texte_de(&d(&m, id)), "avant");
    assert_eq!(d(&m, autre).ma_reaction.as_deref(), Some("👍"));
    assert_eq!(
        m.tels[A].perdus,
        [
            (Some(autre), GestePerdu::Reaction),
            (Some(id), GestePerdu::Modification)
        ]
    );
    assert_eq!(m.tels[A].m.gestes().count(), 0);
}

/// App modifiée : une réaction sous l'identifiant d'un message déjà là ne compte pas.
#[test]
fn reaction_sous_l_identifiant_d_un_message_ignoree() {
    let mut m = Monde::nouveau();
    let (id, autre) = (m.dire(A, "un", UNE_HEURE), m.dire(A, "deux", UNE_HEURE));
    let emoji = "👍".to_owned();
    m.hostile(B, autre, Message::Reaction { cible: id, emoji });
    let l = m.tels[B].m.fil(&ik(A));
    assert!(l.count() == 2 && m.tels[B].m.fil(&ik(A)).all(|l| l.sa_reaction.is_none()));
}

#[test]
fn protege_par_face_id_trente_secondes() {
    let mut m = Monde::nouveau();
    let id = m.proteger(A, "sous Face ID", None);
    // L'expéditeur ne garde pas le contenu.
    assert!(!m.sur_disque(A, "sous Face ID") && m.sur_disque(B, "sous Face ID"));
    // Affiché fermé : plus « non lu », mais pas vu.
    m.vus(B, &[id]);
    assert_eq!(m.tels[B].m.liste()[0].non_lus, 0);
    assert_eq!(m.ligne(A, &id).unwrap().vu, None);
    for acte in [
        Acte::Reagir("👍".into()),
        epingler(),
        Acte::Modifier(texte("x")),
    ] {
        assert_eq!(m.agir(B, id, acte), Err(Refus::Interdit));
    }
    let quoi = Neuf::Texte {
        x: texte("je cite"),
        cite: Some(id),
    };
    assert_eq!(m.envoyer(B, quoi, UNE_HEURE), Err(Refus::Interdit));
    let emoji = "👍".to_owned();
    m.hostile(B, [1; 16], Message::Reaction { cible: id, emoji });
    m.hostile_conv(
        B,
        [2; 16],
        MessageConv::Epingle {
            cible: id,
            pose: true,
        },
    );
    assert!(m.ligne(B, &id).unwrap().sa_reaction.is_none());
    assert!(m.tels[B].m.epingle_autre(&ik(A)).is_none());

    est_texte(m.ouvrir(B, id, None), "sous Face ID");
    // Ouvert : déjà plus sur le disque, plus dans le fil que pour le compte à rebours.
    assert!(!m.sur_disque(B, "sous Face ID"));
    assert!(m.ligne(A, &id).unwrap().vu.is_some());
    assert_eq!(m.ouvrir(B, id, None).unwrap_err(), Refus::Interdit);
    m.avancer(29_999);
    assert!(m.ligne(B, &id).is_some());
    m.avancer(1);
    assert!(m.ligne(B, &id).is_none() && m.ligne(A, &id).is_none());
}

#[test]
fn protege_efface_en_quittant_ou_app_tuee() {
    let mut m = Monde::nouveau();
    let [un, deux] = ["un", "deux"].map(|x| m.proteger(A, x, None));
    m.ev(B, Evenement::Quitter { ik: ik(A) });
    est_texte(m.ouvrir(B, un, None), "un");
    m.ev(B, Evenement::Quitter { ik: ik(A) });
    assert!(m.ligne(B, &un).is_none() && m.ligne(B, &deux).is_some());
    est_texte(m.ouvrir(B, deux, None), "deux");
    m.relancer(B);
    assert!(m.ligne(B, &deux).is_none());
}

#[test]
fn vocal_protege_jusqu_a_la_fin_de_l_ecoute() {
    let mut m = Monde::nouveau();
    let contenu = Contenu::Piece {
        r: Graine::new([5; 32]),
        piece: [6; 16],
        palier: 16,
        mime: "audio/ogg".into(),
        taille: 9,
    };
    let quoi = Neuf::Protege {
        genre: Genre::Vocal,
        duree_ms: Some(90_000),
        contenu: contenu.clone(),
        code: None,
        secours: "Vocal protégé".into(),
    };
    let id = m.envoyer(A, quoi, DES_LU).unwrap().unwrap();
    assert_eq!(m.agir(B, id, Acte::Termine), Ok(None));
    assert_eq!(m.ouvrir(B, id, None), Ok(contenu));
    m.avancer(90_000);
    assert!(m.ligne(B, &id).is_some());
    m.agir(B, id, Acte::Termine).unwrap();
    assert!(m.ligne(B, &id).is_none());
}

/// Trois essais, gardés sur le disque avant la réponse : tuer l'app n'en rend aucun.
#[test]
fn code_trois_essais_gardes_avant_la_reponse() {
    let mut m = Monde::nouveau();
    let id = m.proteger(A, "sous code", Some("1234"));
    assert!(!m.sur_disque(B, "sous code"));
    for code in ["12", "abcd", "12345"] {
        assert_eq!(
            m.ouvrir(B, id, Some(code)).unwrap_err(),
            Refus::CodeInvalide
        );
    }
    assert_eq!(m.ouvrir(B, id, None).unwrap_err(), Refus::Interdit);
    let faux = |reste| Refus::MauvaisCode { reste };
    assert_eq!(m.ouvrir(B, id, Some("0000")).unwrap_err(), faux(2));

    // Rangement en attente : pas de réponse, donc rien à apprendre en tuant l'app avant lui.
    m.tels[B].tenus = Some(vec![]);
    let code = Some(texte("1111"));
    let n = m.demander(B, |demande, ik| Evenement::Ouvrir {
        demande,
        ik,
        id,
        code,
    });
    assert!(!m.tels[B].reponses.contains_key(&n));
    let tenus = m.tels[B].tenus.take().unwrap();
    m.faire(B, tenus);
    m.tourner();
    assert_eq!(m.tels[B].reponses[&n], Err(faux(1)));
    m.relancer(B);
    let Corps::Protege { lecture, .. } = &m.ligne(B, &id).unwrap().corps else {
        panic!()
    };
    assert_eq!(*lecture, Lecture::Ferme { rates: 2 });

    assert_eq!(m.ouvrir(B, id, Some("2222")).unwrap_err(), faux(0));
    let bulle = m.ligne(B, &id).unwrap();
    let Corps::Protege {
        lecture, enveloppe, ..
    } = &bulle.corps
    else {
        panic!()
    };
    assert!(*lecture == Lecture::Echec && enveloppe.is_none());
    assert_eq!(m.ouvrir(B, id, Some("1234")).unwrap_err(), Refus::Interdit);
    // L'expéditeur : message effacé, coche à faire tomber, redit jusqu'à ce que ce soit écrit.
    assert!(m.ligne(A, &id).is_none());
    assert_eq!((m.tels[A].suspects, m.tels[B].suspects), (1, 0));
    m.relancer(A);
    assert_eq!(m.tels[A].suspects, 1);
    m.ev(A, Evenement::SuspectNote { ik: ik(B) });
    m.relancer(A);
    assert_eq!(m.tels[A].suspects, 0);
    // La bulle rouge survit à une relance et part avec le minuteur.
    m.relancer(B);
    assert!(m.ligne(B, &id).is_some());
    m.avancer(HEURE);
    assert!(m.ligne(B, &id).is_none());
}

#[test]
fn bon_code_apres_deux_essais() {
    let mut m = Monde::nouveau();
    let id = m.proteger(A, "sous code", Some("1234"));
    for code in ["0000", "1111"] {
        assert!(m.ouvrir(B, id, Some(code)).is_err());
    }
    est_texte(m.ouvrir(B, id, Some("1234")), "sous code");
    assert!(m.tels[A].suspects == 0 && !m.sur_disque(B, "sous code"));
}

/// Un message protégé supprimé pendant que son ouverture se range n'est pas montré.
#[test]
fn contenu_pas_rendu_si_le_message_est_parti() {
    let mut m = Monde::nouveau();
    let id = m.proteger(A, "trop tard", None);
    m.tels[B].tenus = Some(vec![]);
    let code = None;
    let n = m.demander(B, |demande, ik| Evenement::Ouvrir {
        demande,
        ik,
        id,
        code,
    });
    m.agir(A, id, Acte::Supprimer { pour_deux: true }).unwrap();
    let tenus = m.tels[B].tenus.take().unwrap();
    m.faire(B, tenus);
    m.tourner();
    assert!(m.tels[B].contenus.is_empty());
    assert_eq!(m.tels[B].reponses[&n], Err(Refus::Absent));
}

#[test]
fn question_jugee_par_celui_qui_la_pose() {
    let mut m = Monde::nouveau();
    let poser = |m: &mut Monde| {
        let q = Neuf::Question(texte("Où ça ?"));
        m.envoyer(A, q, UNE_HEURE).unwrap().unwrap()
    };
    let etat = |m: &Monde, id: &Id| match &m.ligne(B, id).unwrap().corps {
        Corps::QuestionRecue { x, etat } => (x.to_string(), *etat),
        _ => panic!(),
    };
    let q = poser(&mut m);
    assert_eq!(etat(&m, &q).1, QuestionRecue::Attente);
    // Rien à juger ; un verdict sans réponse ne compte pas ; pas sa question.
    assert_eq!(m.agir(A, q, Acte::Juger(true)), Err(Refus::Interdit));
    let accepte = true;
    m.hostile_conv(
        B,
        [1; 16],
        MessageConv::QuestionVerdict { cible: q, accepte },
    );
    assert_eq!(etat(&m, &q).1, QuestionRecue::Attente);
    assert_eq!(
        m.agir(A, q, Acte::Repondre(texte("?"))),
        Err(Refus::Interdit)
    );

    m.agir(B, q, Acte::Repondre(texte("Au marché"))).unwrap();
    assert_eq!(
        m.agir(B, q, Acte::Repondre(texte("Non"))),
        Err(Refus::Interdit)
    );
    // Une seule réponse, même d'une app modifiée.
    let x = "Seconde".to_owned();
    m.hostile_conv(A, [2; 16], MessageConv::QuestionReponse { cible: q, x });
    m.relancer(A);
    let l = m.ligne(A, &q).unwrap();
    let Corps::QuestionPosee {
        reponse, etat: e, ..
    } = &l.corps
    else {
        panic!()
    };
    assert_eq!(reponse.as_ref().map(|r| r.as_str()), Some("Au marché"));
    assert!(*e == QuestionPosee::AJuger && l.non_lu);
    m.agir(A, q, Acte::Juger(true)).unwrap();
    assert!(m.ligne(A, &q).is_none() && !m.sur_disque(A, "Au marché"));
    assert_eq!(etat(&m, &q), ("Où ça ?".into(), QuestionRecue::Acceptee));
    assert_eq!(m.tels[A].suspects, 0);

    // Refusée : question effacée chez l'autre, coche tombée ici.
    let q = poser(&mut m);
    m.agir(B, q, Acte::Repondre(texte("Je ne sais pas")))
        .unwrap();
    m.agir(A, q, Acte::Juger(false)).unwrap();
    assert_eq!(etat(&m, &q), (String::new(), QuestionRecue::Refusee));
    assert_eq!(m.tels[A].suspects, 1);
}

// ------------------------------------------------------------------ nettoyer, oublier

#[test]
fn nettoyer_pour_moi_ou_pour_les_deux() {
    let mut m = Monde::nouveau();
    let nettoyer = |m: &mut Monde, i: usize, pour_deux: bool| {
        let r = m.fin(i, |demande, ik| Evenement::Nettoyer {
            demande,
            ik,
            pour_deux,
        });
        assert_eq!(r, Ok(None));
    };
    let un = m.dire(A, "un", UNE_HEURE);
    m.dire(B, "deux", UNE_HEURE);
    nettoyer(&mut m, A, false);
    assert_eq!((m.textes(A).len(), m.textes(B).len()), (0, 2));
    assert_eq!(m.tels[A].oublies, [(vec![un], None)]);

    let trois = m.dire(B, "trois", UNE_HEURE);
    // Pas encore parti de chez B : l'ordre de A n'y touche pas.
    m.tels[B].refus = Some(conversations::Erreur::RetourEnCours);
    m.agir(B, trois, Acte::Reagir("👍".into())).unwrap();
    m.dire(B, "en attente", UNE_HEURE);
    nettoyer(&mut m, A, true);
    assert_eq!((m.textes(A).len(), m.textes(B)), (0, vec!["en attente"]));
    assert!(!m.sur_disque(B, "trois") && !m.sur_disque(A, "un"));
    m.tels[B].refus = None;
    m.avancer(MIN);
    assert_eq!(m.textes(A), ["en attente"]);
}

#[test]
fn conversation_finie_rien_ne_reste() {
    let mut m = Monde::nouveau();
    m.dire(A, "un", UNE_HEURE);
    m.tels[B].rates = 1;
    m.ev(B, Evenement::Oublier { ik: ik(A) });
    assert!(m.tels[B].m.liste().is_empty() && !m.tels[B].disque.is_empty());
    // Effacement raté : refait ; un message arrivé entre-temps est rangé après lui.
    m.dire(A, "deux", UNE_HEURE);
    assert_eq!(m.textes(B), ["deux"]);
    m.avancer(5_000);
    assert!(!m.sur_disque(B, "un") && m.sur_disque(B, "deux"));
    m.relancer(B);
    assert_eq!(m.textes(B), ["deux"]);
}

/// Compte de l'autre supprimé (D42-236) : ce qu'il a écrit s'efface, lu ou non, réactions et réponses
/// comprises ; ce que j'ai écrit reste jusqu'à son heure.
#[test]
fn adieu_de_l_autre_ses_messages_effaces_les_miens_gardes() {
    let mut m = Monde::nouveau();
    let lu = m.dire(A, "secret lu", UNE_HEURE);
    m.vus(B, &[lu]);
    let a_moi = m.dire(B, "à moi", SEPT_JOURS);
    m.agir(A, a_moi, Acte::Reagir("👍".into())).unwrap();
    m.agir(A, a_moi, epingler()).unwrap();
    let p = m.piece(A, "vélo", 1234);
    m.envoyer(A, p, SEPT_JOURS).unwrap();
    m.envoyer(A, Neuf::Question(texte("secret demandé")), SEPT_JOURS)
        .unwrap();
    let question = m.envoyer(B, Neuf::Question(texte("où ?")), SEPT_JOURS);
    let question = question.unwrap().unwrap();
    m.agir(A, question, Acte::Repondre(texte("secret répondu")))
        .unwrap();
    m.dire(A, "secret pas lu", UNE_HEURE);
    assert!(m.sur_disque(B, "secret") && m.sur_disque(B, "👍"));

    m.hostile_conv(B, [7; 16], MessageConv::Adieu);
    for relance in [false, true] {
        if relance {
            m.relancer(B);
        }
        let l: Vec<Id> = m.tels[B].m.fil(&ik(A)).map(|l| l.id).collect();
        assert_eq!(l, [a_moi, question], "relance : {relance}");
        assert!(!m.sur_disque(B, "secret") && !m.sur_disque(B, "👍"));
        assert!(m.sur_disque(B, "à moi") && m.sur_disque(B, "où ?"));
        assert!(m.tels[B].m.epingle_autre(&ik(A)).is_none());
    }
    m.avancer(8 * JOUR);
    assert!(m.textes(B).is_empty());
}

/// Identité de l'autre supprimée (D42-249) : rien ne part d'un coup, chaque message s'efface à son heure.
#[test]
fn fin_de_l_autre_chaque_message_a_son_heure() {
    let mut m = Monde::nouveau();
    let lu = m.dire(A, "lu", UNE_HEURE);
    m.vus(B, &[lu]);
    m.dire(B, "à moi", SEPT_JOURS);
    m.dire(A, "pas lu", UNE_HEURE);
    m.hostile_conv(B, [7; 16], MessageConv::Fin);
    m.relancer(B);
    assert_eq!(m.textes(B), ["lu", "à moi", "pas lu"]);
    m.avancer(2 * 3_600_000);
    assert_eq!(m.textes(B), ["à moi", "pas lu"]);
    m.avancer(8 * JOUR);
    assert!(m.textes(B).is_empty());
}

// ------------------------------------------------------------------ rangement, envoi

/// Un rangement raté est refait ; ni l'accusé ni l'envoi ne partent avant lui.
#[test]
fn rien_avant_d_etre_range() {
    let mut m = Monde::nouveau();
    m.tels[A].rates = 2;
    let n = m.demander(A, |demande, ik| Evenement::Envoyer {
        demande,
        ik,
        quoi: Neuf::Texte {
            x: texte("un"),
            cite: None,
        },
        minuteur: UNE_HEURE,
    });
    assert!(m.tels[A].partis.is_empty() && !m.tels[A].reponses.contains_key(&n));
    m.avancer(4_999);
    assert!(m.tels[A].partis.is_empty());
    m.tels[B].rates = 1;
    m.avancer(5_001);
    assert!(m.tels[A].reponses[&n].is_ok() && m.tels[A].partis.len() == 1);
    assert!(m.tels[B].remis.is_empty());
    m.avancer(5_000);
    assert_eq!((m.tels[B].remis.len(), m.textes(B)), (1, vec!["un"]));
}

#[test]
fn envoi_refuse_ou_remis_a_plus_tard() {
    let mut m = Monde::nouveau();
    m.tels[A].refus = Some(conversations::Erreur::Perdue);
    let id = m.dire(A, "perdu", UNE_HEURE);
    assert_eq!(m.ligne(A, &id).unwrap().etat, Etat::Echec);
    m.tels[A].refus = Some(conversations::Erreur::RetourEnCours);
    m.fin(A, |demande, ik| Evenement::Renvoyer {
        demande,
        ik,
        id: Some(id),
    })
    .unwrap();
    let l = m.tels[A].m.fil(&ik(B)).next().unwrap();
    assert!(l.id != id && l.etat == Etat::Attente);
    // App tuée puis relancée : l'envoi attend toujours, puis part.
    m.relancer(A);
    m.tels[A].refus = None;
    m.avancer(MIN);
    assert_eq!(m.textes(B), ["perdu"]);
    let court = m.envoyer(A, Neuf::Question(texte("?")), 2);
    assert_eq!(court, Err(Refus::MinuteurRefuse));
    let vide = m.envoyer(A, Neuf::Question(texte(" ")), UNE_HEURE);
    assert!(matches!(vide, Err(Refus::Moteur(_))));
}

/// Relancée juste après un envoi, l'app ne sait plus s'il est parti : une suppression pour les
/// deux est dite à l'autre.
#[test]
fn supprime_apres_une_relance_dit_a_l_autre() {
    let mut m = Monde::nouveau();
    m.tels[A].refus = Some(conversations::Erreur::RetourEnCours);
    let id = m.dire(A, "doute", UNE_HEURE);
    m.relancer(A);
    m.agir(A, id, Acte::Supprimer { pour_deux: true }).unwrap();
    m.tels[A].refus = None;
    m.avancer(MIN);
    let dernier = decoder(m.tels[A].partis.last().unwrap()).unwrap();
    assert_eq!(dernier.message, Message::Retrait { cible: id });
}

/// Toutes les sortes de lignes reviennent telles quelles du disque.
#[test]
fn relance_sans_perte() {
    let mut m = Monde::nouveau();
    let un = m.dire(A, "un \"é\"\nligne", UNE_HEURE);
    let p = m.piece(B, "a.jpg", 1234);
    m.envoyer(B, p, SEPT_JOURS).unwrap();
    m.proteger(A, "code", Some("0420"));
    m.proteger(B, "face", None);
    let q = m.envoyer(A, Neuf::Question(texte("Où ?")), UNE_HEURE);
    m.agir(B, q.unwrap().unwrap(), Acte::Repondre(texte("Là")))
        .unwrap();
    m.envoyer(B, Neuf::Question(texte("Qui ?")), UNE_HEURE)
        .unwrap();
    m.agir(B, un, Acte::Reagir("👍".into())).unwrap();
    m.agir(A, un, epingler()).unwrap();
    m.vus(B, &[un]);
    let vue = |m: &Monde, i: usize| {
        let d = &m.tels[i].m;
        let r = d.liste().remove(0);
        let id = |l: Option<&Ligne>| l.map(|l| l.id);
        (
            d.fil(&ik(1 - i)).cloned().collect::<Vec<_>>(),
            (r.non_lus, r.activite, r.epinglee),
            (id(d.epingle(&ik(1 - i))), id(d.epingle_autre(&ik(1 - i)))),
        )
    };
    for i in [A, B] {
        let avant = vue(&m, i);
        let disque = m.tels[i].disque.clone();
        m.relancer(i);
        assert!(vue(&m, i) == avant);
        assert!(m.tels[i].disque == disque, "réécrit sans raison");
    }
}

/// Enregistrement illisible, ou d'un autre compte resté sur le téléphone : effacé.
#[test]
fn enregistrement_etranger_efface() {
    let mut m = Monde::nouveau();
    m.dire(A, "à moi", UNE_HEURE);
    m.dire(A, "à un autre", UNE_HEURE);
    m.dire(A, "abîmé", UNE_HEURE);
    let d = &mut m.tels[B].disque;
    let brut = String::from_utf8(d[&(ik(A), Some(1))].clone()).unwrap();
    d.insert(
        (ik(A), Some(1)),
        brut.replace("compte", "autre").into_bytes(),
    );
    d.insert((ik(A), Some(2)), b"{}".to_vec());
    m.relancer(B);
    assert_eq!(m.textes(B), ["à moi"]);
    assert_eq!(m.tels[B].disque.len(), 2);
}

/// Aucun accusé, geste ou contenu hostile ne passe par une sorte de message que la discussion
/// n'attend pas (appels, profil, règle…).
#[test]
fn autres_sortes_ignorees() {
    let mut m = Monde::nouveau();
    m.dire(A, "seul", UNE_HEURE);
    for (n, message) in [
        Message::Ecrit,
        Message::Depart,
        Message::Regle {
            regle: Regle::DesLu,
        },
        Message::Profil {
            pseudo: "eve".into(),
            couleur: 0,
            avatar: None,
        },
    ]
    .into_iter()
    .enumerate()
    {
        m.hostile(A, [n as u8 + 1; 16], message);
    }
    assert_eq!(m.textes(A), ["seul"]);
    assert_eq!(m.tels[A].remis.len(), 4);
    // Un message protégé dont le contenu n'est pas du genre annoncé est refusé par le moteur.
    let face = MessageConv::Protege {
        secours: "x".into(),
        genre: Genre::Texte,
        duree_ms: None,
        coffre: Coffre::Face(Contenu::Texte { x: texte("ok") }),
    };
    m.hostile_conv(A, [9; 16], face);
    assert!(m.ligne(A, &[9; 16]).is_some());
    assert!(decoder_conv(b"{}").is_err());
}

/// D42-176 : une clé de récupération collée ne part dans aucun texte.
#[test]
fn cle_de_recuperation_jamais_envoyee() {
    let mut m = Monde::nouveau();
    let cle = CleRecup::new(Zeroizing::new([7; 16])).affichage();
    let x = || texte(&format!("ma clé : {}", cle.as_str()));
    let protege = Neuf::Protege {
        genre: Genre::Texte,
        duree_ms: None,
        contenu: Contenu::Texte { x: x() },
        code: None,
        secours: "Message protégé".into(),
    };
    let simple = Neuf::Texte { x: x(), cite: None };
    for quoi in [simple, protege, Neuf::Question(x())] {
        assert_eq!(m.envoyer(A, quoi, UNE_HEURE), Err(Refus::CleRecup));
    }
    let un = m.dire(A, "un", UNE_HEURE);
    assert_eq!(m.agir(A, un, Acte::Modifier(x())), Err(Refus::CleRecup));
    let question = Neuf::Question(texte("Quel âge ?"));
    let question = m.envoyer(A, question, UNE_HEURE).unwrap().unwrap();
    let r = m.agir(B, question, Acte::Repondre(x()));
    assert_eq!(r, Err(Refus::CleRecup));
    assert_eq!(m.textes(B), ["un", "-"]);
}

/// D42-166 : l'autre voit une seule ligne, qui reste même si la photo est effacée.
#[test]
fn photo_enregistree_dite_a_l_autre() {
    let mut m = Monde::nouveau();
    let photo = m.piece(A, "plage.jpg", 1234);
    let id = m.envoyer(A, photo, UNE_HEURE).unwrap().unwrap();
    let dit = m.dire(A, "un texte", UNE_HEURE);
    for (i, id) in [(A, id), (B, dit)] {
        assert_eq!(m.agir(i, id, Acte::Enregistree), Err(Refus::Interdit));
    }
    m.agir(B, id, Acte::Telecharger).unwrap();
    for _ in 0..2 {
        m.agir(B, id, Acte::Enregistree).unwrap();
    }
    let lignes = |m: &Monde| -> Vec<Id> {
        let l = m.tels[A].m.fil(&ik(B));
        l.filter(|l| l.corps == Corps::Enregistree { cible: id })
            .map(|l| l.id)
            .collect()
    };
    let l = lignes(&m);
    assert_eq!(l.len(), 1);
    m.agir(A, id, Acte::Supprimer { pour_deux: true }).unwrap();
    m.relancer(A);
    assert_eq!(lignes(&m), l);
    m.avancer(7 * JOUR);
    assert!(lignes(&m).is_empty());
}

fn capturer(m: &mut Monde, quoi: Capture) -> Result<Option<Id>, Refus> {
    m.fin(B, |demande, ik| Evenement::Capture { demande, ik, quoi })
}

/// D42-201 : capture d'un message protégé ou à vue unique, bloquée ou réussie, écran filmé (D42-211). Une réussie n'est
/// jamais cachée derrière une bloquée, et tout reste après une relance.
#[test]
fn capture_sensible_bloquee_ou_reussie() {
    let mut m = Monde::nouveau();
    let protege = |reussie| Capture::Protege {
        nature: Nature::Message,
        reussie,
    };
    let unique = |nature| Capture::Unique {
        nature,
        reussie: false,
    };
    let (bloquee, reussie) = (protege(false), protege(true));
    let (photo, vocal) = (unique(Nature::Photo), unique(Nature::Vocal));
    for quoi in [
        bloquee,
        bloquee,
        reussie,
        reussie,
        photo,
        vocal,
        Capture::Filmee,
        Capture::Filmee,
        Capture::Ordinaire,
    ] {
        assert_eq!(capturer(&mut m, quoi), Ok(None));
    }
    m.relancer(A);
    let l = m.tels[A].m.fil(&ik(B)).map(|l| l.corps.clone());
    let voulu = [
        (bloquee, 2),
        (reussie, 2),
        (photo, 1),
        (vocal, 1),
        (Capture::Filmee, 2),
        (Capture::Ordinaire, 1),
    ]
    .map(|(quoi, fois)| Corps::Capture { quoi, fois });
    assert!(l.collect::<Vec<_>>() == voulu);
    assert_eq!(m.tels[A].suspects, 0, "le bouclier ne change pas");
    // Une app modifiée ne fait pas disparaître ce que dit la mienne.
    let ids: Vec<Id> = m.tels[A].m.fil(&ik(B)).map(|l| l.id).collect();
    for (n, cible) in (200..).zip(ids) {
        m.hostile(A, [n; 16], Message::Retrait { cible });
    }
    assert_eq!(m.tels[A].m.fil(&ik(B)).count(), voulu.len());
}

/// D42-169 : « Lina a fait une capture ». Ni accusée, ni comptée dans les non-lus ; celui qui
/// capture ne peut pas la faire disparaître en nettoyant pour les deux.
#[test]
fn capture_dite_a_l_autre() {
    let mut m = Monde::nouveau();
    m.dire(A, "un", UNE_HEURE);
    let capture = |m: &mut Monde| capturer(m, Capture::Ordinaire);
    let captures = |m: &Monde, i: usize| {
        let l = m.tels[i].m.fil(&ik(1 - i));
        l.filter_map(|l| match l.corps {
            Corps::Capture { fois, .. } => Some(fois),
            _ => None,
        })
        .collect::<Vec<_>>()
    };
    // De suite : une seule ligne, qui compte (D42-204).
    for _ in 0..3 {
        assert_eq!(capture(&mut m), Ok(None));
    }
    assert_eq!((captures(&m, A), captures(&m, B)), (vec![3], vec![]));
    m.relancer(A);
    assert_eq!(captures(&m, A), [3], "le compte est gardé");
    assert_eq!(m.tels[A].m.liste()[0].non_lus, 0);
    let (id, partis) = {
        let l = m.tels[A].m.fil(&ik(B)).next_back().unwrap();
        (l.id, m.tels[A].partis.len())
    };
    m.vus(A, &[id]);
    assert_eq!(m.tels[A].partis.len(), partis);
    assert_eq!(
        m.agir(A, id, Acte::Reagir("👍".into())),
        Err(Refus::Interdit)
    );

    m.dire(A, "deux", UNE_HEURE);
    capture(&mut m).unwrap();
    assert_eq!(captures(&m, A), [3, 1]);
    let nettoyer = |pour_deux| {
        move |demande, ik| Evenement::Nettoyer {
            demande,
            ik,
            pour_deux,
        }
    };
    m.fin(B, nettoyer(true)).unwrap();
    assert_eq!((m.textes(A).len(), captures(&m, A)), (2, vec![3, 1]));
    m.fin(A, nettoyer(false)).unwrap();
    assert!(captures(&m, A).is_empty());
}

/// D42-168 : accusés coupés chez B, « Vu » ne se montre ni chez A ni chez B, dans les deux sens ;
/// l'effacement marche pareil.
#[test]
fn vu_coupe_dans_les_deux_sens_effacement_garde() {
    let mut m = Monde::nouveau();
    let vu = |m: &Monde, i: usize, id: &Id| {
        let x = &m.tels[i].m;
        x.vu_montre(x.ligne(&ik(1 - i), id).unwrap()).is_some()
    };
    let montre = m.dire(A, "montré", UNE_HEURE);
    let de_b = m.dire(B, "de B", UNE_HEURE);
    m.vus(B, &[montre]);
    m.vus(A, &[de_b]);
    assert!(vu(&m, A, &montre) && vu(&m, B, &de_b));

    m.tels[B].m.masquer_vu(true);
    assert!(!vu(&m, B, &de_b));
    let cache = m.dire(A, "caché", UNE_HEURE);
    let protege = m.proteger(A, "secret", None);
    m.vus(B, &[cache]);
    m.ouvrir(B, protege, None).unwrap();
    assert!(vu(&m, A, &montre));
    assert!(!vu(&m, A, &cache) && !vu(&m, A, &protege));
    m.relancer(A);
    assert!(!vu(&m, A, &cache));
    m.avancer(30_000);
    assert!(m.ligne(A, &protege).is_none());
    m.avancer(HEURE);
    assert!(m.ligne(A, &cache).is_none() && m.ligne(B, &cache).is_none());

    // Rallumés : de nouveau dits.
    m.tels[B].m.masquer_vu(false);
    let encore = m.dire(A, "encore", UNE_HEURE);
    m.vus(B, &[encore]);
    assert!(vu(&m, A, &encore));
}

fn cle(graine: u8) -> SigningKey {
    SigningKey::from_slice(&[graine; 32]).unwrap()
}

fn publique(c: &SigningKey) -> [u8; 65] {
    c.verifying_key()
        .to_sec1_point(false)
        .as_bytes()
        .try_into()
        .unwrap()
}

/// Nonce de la demande `id`, vue par B.
fn nonce(m: &Monde, id: &Id) -> [u8; 32] {
    match m.ligne(B, id).unwrap().corps {
        Corps::PreuveRecue { nonce, .. } => nonce,
        _ => panic!("pas une demande"),
    }
}

fn verdict(m: &Monde, id: &Id) -> Option<Verdict> {
    match &m.ligne(A, id).unwrap().corps {
        Corps::PreuvePosee { verdict, .. } => *verdict,
        _ => panic!("pas une demande"),
    }
}

fn demander_preuve(m: &mut Monde) -> Fin {
    let r = Reconnue::nouvelle(ik(B), publique(&cle(10)), Some(publique(&cle(20)))).unwrap();
    m.fin(A, |demande, ik_b| Evenement::DemanderPreuve {
        demande,
        ik: ik_b,
        moi: ik(A),
        reconnue: r,
    })
}

/// B répond avec ces deux clés dans sa puce (`None` : visage changé).
fn repondre(m: &mut Monde, id: Id, telephone: u8, visage: Option<u8>) -> Fin {
    let t = publique(&cle(telephone));
    let e = enonce(&nonce(m, &id), &ik(A), &ik(B), &t, visage.is_some());
    let signe = |g: u8| {
        let s: Signature = cle(g).sign(&e);
        s.to_der().as_bytes().to_vec()
    };
    let reponse = Reponse {
        telephone: t,
        par_telephone: signe(telephone),
        par_visage: visage.map(signe),
    };
    m.fin(B, |demande, ik| Evenement::Prouver {
        demande,
        ik,
        id,
        reponse,
    })
}

#[test]
fn c_est_bien_toi_meme_telephone_meme_visage() {
    let mut m = Monde::nouveau();
    let id = demander_preuve(&mut m).unwrap().unwrap();
    assert!(m.ligne(B, &id).unwrap().non_lu);
    repondre(&mut m, id, 10, Some(20)).unwrap();
    assert_eq!(verdict(&m, &id), Some(Verdict::Confirmee));
    assert_eq!(m.tels[A].suspects, 0);
    assert!(m.ligne(A, &id).unwrap().non_lu, "la réponse se remarque");
    let encore = repondre(&mut m, id, 10, Some(20));
    assert_eq!(encore, Err(Refus::Interdit), "une seule réponse");
}

#[test]
fn c_est_bien_toi_autre_telephone_ou_visage_ajoute() {
    for (telephone, visage, attendu) in [
        (11, Some(21), Verdict::AutreTelephone),
        (10, Some(21), Verdict::VisageChange),
        (10, None, Verdict::VisageChange),
    ] {
        let mut m = Monde::nouveau();
        let id = demander_preuve(&mut m).unwrap().unwrap();
        repondre(&mut m, id, telephone, visage).unwrap();
        assert_eq!(verdict(&m, &id), Some(attendu));
        assert_eq!(m.tels[A].suspects, 1);
    }
}

/// Demande vue par B, laissée sans réponse jusqu'au bout du délai.
fn manquer(m: &mut Monde) -> Id {
    let id = demander_preuve(m).unwrap().unwrap();
    m.vus(B, &[id]);
    m.avancer(ATTENTE_PREUVE_MS);
    id
}

/// Qui tient le téléphone de l'autre ne fait pas disparaître mes demandes : supprimées ou
/// nettoyées de chez lui, elles comptent comme vues sans réponse. Moi, je peux les retirer.
#[test]
fn c_est_bien_toi_jamais_effacee_par_l_autre() {
    let mut m = Monde::nouveau();
    let mut ids = Vec::new();
    for nettoyer in [false, true] {
        let id = demander_preuve(&mut m).unwrap().unwrap();
        m.vus(B, &[id]);
        if nettoyer {
            let e = |demande, ik| Evenement::Nettoyer {
                demande,
                ik,
                pour_deux: true,
            };
            m.fin(B, e).unwrap();
        } else {
            m.hostile(A, [77; 16], Message::Retrait { cible: id });
        }
        m.avancer(ATTENTE_PREUVE_MS);
        ids.push(id);
    }
    let v: Vec<_> = ids.iter().map(|i| verdict(&m, i)).collect();
    let attendu = [Verdict::SansReponse, Verdict::EncoreSansReponse];
    assert_eq!((v, m.tels[A].suspects), (attendu.map(Some).to_vec(), 1));
    m.agir(A, ids[0], Acte::Supprimer { pour_deux: true })
        .unwrap();
    assert!(m.ligne(A, &ids[0]).is_none());
}

/// Message protégé ouvert : la copie gardée pour un renvoi s'en va aussitôt, chez l'expéditeur
/// aussi. Question supprimée par qui a répondu : la copie de sa réponse aussi.
#[test]
fn copies_de_renvoi_oubliees() {
    let mut m = Monde::nouveau();
    let id = m.proteger(A, "sous Face ID", None);
    assert!(m.tels[A].oublies.is_empty());
    m.ouvrir(B, id, None).unwrap();
    assert_eq!(m.tels[A].oublies, [(vec![id], None)]);
    let q = MessageConv::Question { x: "où ?".into() };
    m.hostile_conv(B, [5; 16], q);
    m.agir(B, [5; 16], Acte::Supprimer { pour_deux: false })
        .unwrap();
    assert_eq!(m.tels[B].oublies, [(vec![[5; 16]], None)]);
}

/// Vue une fois sans réponse : les coches le montrent, l'app n'en conclut rien.
#[test]
fn c_est_bien_toi_vu_sans_reponse() {
    let mut m = Monde::nouveau();
    let id = demander_preuve(&mut m).unwrap().unwrap();
    m.avancer(HEURE);
    assert_eq!(verdict(&m, &id), None, "le délai part quand elle est vue");
    assert_eq!(m.tels[A].m.vu_montre(m.ligne(A, &id).unwrap()), None);
    m.vus(B, &[id]);
    let vu = m.tels[A].m.vu_montre(m.ligne(A, &id).unwrap());
    assert_eq!(vu, Some(T0 + HEURE));
    let encore = demander_preuve(&mut m);
    assert_eq!(encore, Err(Refus::Interdit), "une à la fois");
    m.avancer(ATTENTE_PREUVE_MS);
    assert_eq!(verdict(&m, &id), Some(Verdict::SansReponse));
    assert_eq!(m.tels[A].suspects, 0);
}

#[test]
fn c_est_bien_toi_trente_secondes_pour_repondre() {
    for (attente, attendu) in [
        (DELAI_PREUVE_MS - 1, Ok(None)),
        (DELAI_PREUVE_MS, Err(Refus::Interdit)),
    ] {
        let mut m = Monde::nouveau();
        let id = demander_preuve(&mut m).unwrap().unwrap();
        m.vus(B, &[id]);
        m.avancer(attente);
        assert_eq!(repondre(&mut m, id, 10, Some(20)), attendu);
    }
}

#[test]
fn deux_demandes_vues_sans_reponse_font_tomber_la_coche() {
    let mut m = Monde::nouveau();
    manquer(&mut m);
    m.relancer(A);
    let id = manquer(&mut m);
    assert_eq!(verdict(&m, &id), Some(Verdict::EncoreSansReponse));
    assert_eq!(m.tels[A].suspects, 1);
    let id = manquer(&mut m);
    assert_eq!(
        verdict(&m, &id),
        Some(Verdict::SansReponse),
        "reconfirmée : on repart de zéro"
    );
}

#[test]
fn une_reponse_ou_un_jour_entre_les_deux_remet_a_zero() {
    let mut m = Monde::nouveau();
    manquer(&mut m);
    let id = demander_preuve(&mut m).unwrap().unwrap();
    m.vus(B, &[id]);
    repondre(&mut m, id, 10, Some(20)).unwrap();
    let id = manquer(&mut m);
    assert_eq!(verdict(&m, &id), Some(Verdict::SansReponse));
    m.avancer(JOUR);
    let id = manquer(&mut m);
    assert_eq!(verdict(&m, &id), Some(Verdict::SansReponse));
    assert_eq!(m.tels[A].suspects, 0);
}

/// Réponse faite à temps, arrivée après le délai (réseau coupé).
#[test]
fn reponse_en_retard_compte_encore() {
    let mut m = Monde::nouveau();
    let id = demander_preuve(&mut m).unwrap().unwrap();
    m.vus(B, &[id]);
    m.coupe = true;
    repondre(&mut m, id, 10, Some(20)).unwrap();
    m.coupe = false;
    m.avancer(ATTENTE_PREUVE_MS);
    assert_eq!(verdict(&m, &id), Some(Verdict::SansReponse));
    let reponse = m.tels[B].partis.last().unwrap().clone();
    m.recu(A, reponse, SEPT_JOURS);
    m.tourner();
    assert_eq!(verdict(&m, &id), Some(Verdict::Confirmee));
}

/// « Vu » coupé d'un côté ou de l'autre (D42-168) : montré quand même pour cette demande, et elle seule.
#[test]
fn vu_coupe_montre_quand_meme_pour_la_preuve() {
    for coupe in [A, B] {
        let mut m = Monde::nouveau();
        m.tels[coupe].m.masquer_vu(true);
        let message = m.dire(A, "Salut", SEPT_JOURS);
        m.vus(B, &[message]);
        let id = manquer(&mut m);
        let vu = |id| m.tels[A].m.vu_montre(m.ligne(A, id).unwrap());
        assert_eq!((vu(&id), vu(&message)), (Some(T0), None));
        assert_eq!(verdict(&m, &id), Some(Verdict::SansReponse));
        manquer(&mut m);
        assert_eq!(m.tels[A].suspects, 1);
    }
}

/// Reconnue de nouveau : une demande d'avant, faite à l'ancien téléphone, ne juge plus le nouveau.
#[test]
fn reconfirmee_les_demandes_d_avant_ne_comptent_plus() {
    let mut m = Monde::nouveau();
    let vue = manquer(&mut m);
    let ouverte = demander_preuve(&mut m).unwrap().unwrap();
    m.ev(A, Evenement::Reconfirmee { ik: ik(B) });
    assert!(m.ligne(A, &vue).is_none() && m.ligne(A, &ouverte).is_none());
    let _ = repondre(&mut m, ouverte, 11, Some(21));
    manquer(&mut m);
    assert_eq!(m.tels[A].suspects, 0);
}

/// A a reconnu le téléphone 10 de B ; B, revenu dans la discussion, a `puce` dans la sienne.
fn revenu(puce: Option<u8>) -> Monde {
    let mut m = Monde::nouveau();
    m.tels[A].reconnu = Some(10);
    m.tels[B].puce = puce;
    let ik = ik(B);
    m.ev(
        A,
        Evenement::Revenu {
            remise: Some(77),
            ik,
            reconnu: true,
        },
    );
    assert!(m.tels[A].remis.contains(&77));
    m
}

/// Messages d'un groupe peut-être perdus : une ligne le dit, une seule de suite, gardée après une relance.
#[test]
fn messages_perdus_dits_dans_la_discussion() {
    let mut m = Monde::nouveau();
    let ik = ik(B);
    m.ev(A, Evenement::Manque { ik });
    m.ev(A, Evenement::Manque { ik });
    m.relancer(A);
    let l = m.tels[A].m.fil(&ik);
    assert_eq!(l.filter(|l| l.corps == Corps::Manque).count(), 1);
}

/// Retour d'un contact, reconnu ou non : une ligne le dit, une seule de suite, gardée après une
/// relance ; mon propre retour n'en écrit pas.
#[test]
fn retour_de_l_autre_dit_dans_la_discussion() {
    for reconnu in [false, true] {
        let mut m = Monde::nouveau();
        let ik = ik(B);
        let retours = |m: &Monde| {
            let l = m.tels[A].m.fil(&ik);
            l.filter(|l| l.corps == Corps::Retour && !l.non_lu).count()
        };
        m.ev(A, Evenement::Rentre { ik, reconnu });
        assert_eq!(retours(&m), 0);
        let revenir = |m: &mut Monde| {
            let remise = None;
            m.ev(
                A,
                Evenement::Revenu {
                    remise,
                    ik,
                    reconnu,
                },
            );
        };
        revenir(&mut m);
        revenir(&mut m);
        assert_eq!(retours(&m), 1);
        m.relancer(A);
        assert_eq!(retours(&m), 1);
        m.dire(B, "me revoilà", SEPT_JOURS);
        revenir(&mut m);
        assert_eq!(retours(&m), 2);
    }
}

fn attend(m: &Monde) -> bool {
    m.tels[A].m.attend_telephone(&ik(B))
}

/// D42-199 : revenu dans la discussion, le même téléphone signe avant son premier message.
#[test]
fn revenu_sur_le_meme_telephone() {
    let mut m = revenu(Some(10));
    assert!(attend(&m), "rien n'est encore prouvé");
    m.relancer(A);
    assert!(attend(&m), "gardé après une relance");
    m.dire(B, "c'est moi", SEPT_JOURS);
    assert!(!attend(&m));
    m.avancer(HEURE);
    assert_eq!(m.tels[A].suspects, 0);
    // Prouvé une fois : plus rien à signer jusqu'au prochain déverrouillage.
    let n = m.tels[B].partis.len();
    m.dire(B, "encore", SEPT_JOURS);
    assert_eq!(m.tels[B].partis.len(), n + 1);
    m.ev(B, Evenement::Deverrouillee);
    assert_eq!(m.tels[B].partis.len(), n + 1, "déverrouiller n'envoie rien");
    m.dire(B, "après", SEPT_JOURS);
    assert_eq!(m.tels[B].partis.len(), n + 3);
}

/// D42-200 : après un retour de l'un ou de l'autre, un message protégé pas encore ouvert est
/// « pas vu », sans copie ; l'ordinaire reste, et un protégé écrit ensuite part.
#[test]
fn message_protege_ne_suit_pas_un_retour() {
    for rentre in [false, true] {
        let mut m = Monde::nouveau();
        let ordinaire = m.dire(A, "ordinaire", SEPT_JOURS);
        let secret = m.proteger(A, "code du garage", None);
        m.tels[A].refus = Some(conversations::Erreur::Reseau);
        let en_file = m.proteger(A, "pas parti", None);
        let (ik, reconnu) = (ik(B), false);
        m.ev(
            A,
            match rentre {
                true => Evenement::Rentre { ik, reconnu },
                false => Evenement::Revenu {
                    remise: Some(77),
                    ik,
                    reconnu,
                },
            },
        );
        for id in [secret, en_file] {
            let l = m.ligne(A, &id).unwrap();
            assert!(l.etat == Etat::NonVu && l.corps == Corps::Vide);
        }
        assert!(!m.sur_disque(A, "garage") && !m.sur_disque(A, "pas parti"));
        m.tels[A].refus = None;
        m.avancer(HEURE);
        assert!(
            m.ligne(B, &secret).is_some(),
            "arrivé avant : il s'y ouvre encore"
        );
        m.agir(A, secret, Acte::Supprimer { pour_deux: true })
            .unwrap();
        assert!(m.ligne(A, &secret).is_none() && m.ligne(B, &secret).is_none());
        assert!(m.ligne(B, &en_file).is_none());
        assert_ne!(m.ligne(A, &ordinaire).unwrap().etat, Etat::NonVu);
        let apres = m.proteger(A, "après", None);
        assert!(m.ligne(B, &apres).is_some());
    }
}

/// Le téléphone à reconnaître est celui qui a signé : jamais un autre, ni celui d'avant un retour.
#[test]
fn telephone_appris_de_sa_signature() {
    let mut m = Monde::nouveau();
    let appris = |m: &Monde| m.tels[A].m.telephone(&ik(B)).copied();
    m.tels[B].puce = Some(10);
    assert_eq!(appris(&m), None);
    m.dire(B, "salut", SEPT_JOURS);
    assert_eq!(appris(&m), Some(publique(&cle(10))));
    m.relancer(A);
    assert_eq!(appris(&m), Some(publique(&cle(10))), "gardé");
    // La clé d'un autre téléphone, sans sa signature.
    let faux = MessageConv::Telephone {
        cle: publique(&cle(11)),
        signature: vec![0x30; 70],
    };
    m.hostile_conv(A, [40; 16], faux);
    assert_eq!(appris(&m), Some(publique(&cle(10))));
    let (ik, reconnu, remise) = (ik(B), false, Some(77));
    let e = Evenement::Revenu {
        remise,
        ik,
        reconnu,
    };
    m.ev(A, e);
    assert_eq!(appris(&m), None, "peut-être un autre téléphone");
}

/// Un autre téléphone sur son compte : le bouclier tombe dès la preuve.
#[test]
fn revenu_sur_un_autre_telephone() {
    let mut m = revenu(Some(11));
    m.dire(B, "c'est Lina", SEPT_JOURS);
    assert_eq!(m.tels[A].suspects, 1);
}

/// Une app modifiée qui tait la preuve : 60 s après son premier message, le bouclier tombe.
#[test]
fn revenu_sans_rien_prouver() {
    let mut m = revenu(None);
    m.avancer(HEURE);
    assert_eq!(m.tels[A].suspects, 0, "rien écrit : rien à conclure");
    m.dire(B, "c'est Lina", SEPT_JOURS);
    assert!(attend(&m));
    m.avancer(ATTENTE_PREUVE_MS - 1);
    assert_eq!(m.tels[A].suspects, 0);
    m.avancer(1);
    assert_eq!(m.tels[A].suspects, 1);
    assert!(!attend(&m));
}

/// Je reviens moi-même : son retour a pu m'échapper. Son bouclier reste, mais son prochain message
/// doit être prouvé ; le mien l'est tout de suite.
#[test]
fn je_reviens() {
    let mut m = Monde::nouveau();
    m.tels[A].reconnu = Some(10);
    m.tels[A].puce = Some(20);
    let e = |reconnu| Evenement::Rentre { ik: ik(B), reconnu };
    m.ev(A, e(true));
    assert_eq!(m.tels[A].partis.len(), 1, "prouvé sans attendre un message");
    assert!(!attend(&m));
    m.dire(B, "sans preuve", SEPT_JOURS);
    m.avancer(ATTENTE_PREUVE_MS);
    assert_eq!(m.tels[A].suspects, 1);
    // Jamais reconnue : rien à perdre.
    m.ev(A, e(false));
    m.dire(B, "encore", SEPT_JOURS);
    m.avancer(ATTENTE_PREUVE_MS);
    assert_eq!(m.tels[A].suspects, 1);
}

/// Preuve refusée un moment par le réseau : elle repart, toujours avant le message.
#[test]
fn preuve_du_telephone_avant_le_message_meme_apres_une_coupure() {
    let mut m = revenu(Some(10));
    m.tels[B].refus = Some(conversations::Erreur::Reseau);
    m.dire(B, "c'est moi", SEPT_JOURS);
    assert!(m.tels[B].partis.is_empty());
    m.tels[B].refus = None;
    m.avancer(HEURE);
    let telephone = |o: &Vec<u8>| String::from_utf8_lossy(o).contains(r#""k":"telephone""#);
    let l: Vec<bool> = m.tels[B].partis.iter().map(telephone).collect();
    assert_eq!(l, [true, false]);
    assert!(!attend(&m) && m.tels[A].suspects == 0);
}

/// La puce ne répond jamais : le message part quand même, après 10 s. Réponse tardive : la preuve
/// part aussitôt, le bouclier tient.
#[test]
fn puce_muette_le_message_part_quand_meme() {
    for tard in [false, true] {
        let mut m = revenu(Some(10));
        m.tels[B].muette = Some(vec![]);
        let id = m.dire(B, "c'est moi", SEPT_JOURS);
        m.avancer(9_999);
        assert!(m.ligne(A, &id).is_none());
        m.avancer(1);
        assert_eq!(m.textes(A), ["-", "c'est moi"]);
        let (demande, enonce) = m.tels[B].muette.take().unwrap().remove(0);
        if tard {
            let s: Signature = cle(10).sign(&enonce);
            let preuve = Some((publique(&cle(10)), s.to_der().as_bytes().to_vec()));
            m.ev(B, Evenement::Signe { demande, preuve });
        }
        m.avancer(ATTENTE_PREUVE_MS);
        assert_eq!(m.tels[A].suspects, usize::from(!tard));
        // Au déverrouillage suivant, la puce est interrogée de nouveau.
        m.ev(B, Evenement::Deverrouillee);
        let n = m.tels[B].partis.len();
        m.dire(B, "encore", SEPT_JOURS);
        assert_eq!(m.tels[B].partis.len(), n + 2);
    }
}

/// En-tête gardé illisible ou absent : la file des envois est perdue, le message le dit et se
/// renvoie ; jamais « en attente » pour toujours.
#[test]
fn en_tete_illisible_message_en_attente_a_renvoyer() {
    for illisible in [false, true] {
        let mut m = Monde::nouveau();
        m.tels[A].refus = Some(conversations::Erreur::Reseau);
        let id = m.dire(A, "perdu", SEPT_JOURS);
        m.tels[A].refus = None;
        let tete = (ik(B), None);
        if illisible {
            m.tels[A].disque.insert(tete, b"{".to_vec());
        } else {
            m.tels[A].disque.remove(&tete);
        }
        m.relancer(A);
        assert_eq!(m.ligne(A, &id).unwrap().etat, Etat::Echec);
        m.relancer(A);
        assert_eq!(m.ligne(A, &id).unwrap().etat, Etat::Echec);
        m.fin(A, |demande, ik| Evenement::Renvoyer {
            demande,
            ik,
            id: Some(id),
        })
        .unwrap();
        assert_eq!(m.textes(B), ["perdu"]);
    }
}

#[test]
fn preuves_hostiles_sans_effet() {
    let mut m = Monde::nouveau();
    for n in 0..20 {
        m.hostile_conv(B, [n; 16], MessageConv::PreuveDemande { nonce: [n; 32] });
    }
    assert_eq!(m.tels[B].m.fil(&ik(A)).count(), 1, "une demande à la fois");
    let r = |cible| MessageConv::PreuveReponse {
        cible,
        telephone: publique(&cle(11)),
        par_telephone: vec![0x30; 70],
        par_visage: None,
    };
    m.hostile_conv(A, [30; 16], r([1; 16]));
    let id = demander_preuve(&mut m).unwrap().unwrap();
    m.hostile_conv(A, [31; 16], r([2; 16]));
    assert_eq!((verdict(&m, &id), m.tels[A].suspects), (None, 0));
    m.tels[A].suspects = 0;
    let autre = Reconnue::nouvelle([7; 32], publique(&cle(10)), None).unwrap();
    m.agir(A, id, Acte::Supprimer { pour_deux: true }).unwrap();
    let e = m.fin(A, |demande, ik_b| Evenement::DemanderPreuve {
        demande,
        ik: ik_b,
        moi: ik(A),
        reconnue: autre,
    });
    assert_eq!(e, Err(Refus::Interdit), "clés d'une autre personne");
}

// ------------------------------------------------------------ délais et réseau

/// Sa preuve attend au serveur, son message est déjà là : je rouvre l'app après le délai, le
/// bouclier tient ; sans elle, il tombe 60 s après.
#[test]
fn preuve_du_telephone_arrivee_pendant_que_l_app_etait_fermee() {
    for prouve in [true, false] {
        let mut m = Monde::nouveau();
        m.tels[A].reconnu = Some(10);
        m.tels[B].puce = Some(10);
        let e = |reconnu| Evenement::Rentre { ik: ik(A), reconnu };
        m.ev(
            A,
            Evenement::Revenu {
                remise: None,
                ik: ik(B),
                reconnu: true,
            },
        );
        m.coupe = true;
        m.ev(B, e(true));
        m.coupe = false;
        let preuve = m.tels[B].partis.last().unwrap().clone();
        m.hostile(A, [5; 16], Message::Texte { x: "avant".into() });
        m.t += 2 * ATTENTE_PREUVE_MS;
        m.relancer(A);
        assert_eq!((m.tels[A].suspects, attend(&m)), (0, true));
        if prouve {
            m.recu(A, preuve, SEPT_JOURS);
            m.tourner();
            assert!(!attend(&m));
        }
        m.avancer(ATTENTE_PREUVE_MS);
        assert_eq!(m.tels[A].suspects, usize::from(!prouve));
    }
}

/// D42-197 : la bonne réponse à la deuxième demande compte, même arrivée après le délai.
#[test]
fn c_est_bien_toi_bonne_reponse_tardive_a_la_deuxieme_demande() {
    for relance in [true, false] {
        let mut m = Monde::nouveau();
        manquer(&mut m);
        let id = demander_preuve(&mut m).unwrap().unwrap();
        m.vus(B, &[id]);
        m.coupe = true;
        repondre(&mut m, id, 10, Some(20)).unwrap();
        m.coupe = false;
        let reponse = m.tels[B].partis.last().unwrap().clone();
        if relance {
            m.t += 2 * ATTENTE_PREUVE_MS;
            m.relancer(A);
        } else {
            m.avancer(ATTENTE_PREUVE_MS);
            assert_eq!(verdict(&m, &id), Some(Verdict::EncoreSansReponse));
        }
        assert_eq!(m.tels[A].suspects, usize::from(!relance));
        m.recu(A, reponse, SEPT_JOURS);
        m.tourner();
        assert!(verdict(&m, &id).is_some_and(Verdict::garde_la_coche));
        assert_ne!(verdict(&m, &id), Some(Verdict::SansReponse));
        assert_eq!(m.tels[A].suspects, usize::from(!relance));
    }
}

/// Retour fini : les messages en attente partent aussitôt.
#[test]
fn messages_en_attente_partent_des_mon_retour() {
    let mut m = Monde::nouveau();
    m.tels[A].refus = Some(conversations::Erreur::RetourEnCours);
    let id = m.dire(A, "en attente", UNE_HEURE);
    m.tels[A].refus = None;
    assert!(m.ligne(B, &id).is_none());
    m.ev(
        A,
        Evenement::Rentre {
            ik: ik(B),
            reconnu: false,
        },
    );
    assert!(m.ligne(B, &id).is_some());
}

/// « Enregistrée » ne se dit que d'une pièce que j'ai envoyée.
#[test]
fn enregistree_refusee_hors_d_une_piece_de_moi() {
    let mut m = Monde::nouveau();
    let photo = m.piece(B, "plage.jpg", 1234);
    let sienne = m.envoyer(B, photo, UNE_HEURE).unwrap().unwrap();
    let dit = m.dire(A, "un texte", UNE_HEURE);
    let n = m.textes(A).len();
    for (i, cible) in [sienne, dit, [77; 16]].into_iter().enumerate() {
        let ids = vec![cible];
        m.hostile(A, [80 + i as u8; 16], Message::PieceTelechargee { ids });
    }
    assert_eq!(m.textes(A).len(), n);
}

/// Mon geste perdu pour de bon est dit, même sans état d'avant à rendre ; un « vu », non.
#[test]
fn geste_perdu_dit_meme_sans_rien_a_defaire() {
    let mut m = Monde::nouveau();
    let dit = m.dire(A, "à effacer", UNE_HEURE);
    let recu = m.dire(B, "bonjour", UNE_HEURE);
    m.tels[A].refus = Some(conversations::Erreur::Perdue);
    m.vus(A, &[recu]);
    assert!(m.tels[A].perdus.is_empty());
    m.agir(A, dit, Acte::Supprimer { pour_deux: true }).unwrap();
    assert_eq!(m.tels[A].perdus, [(None, GestePerdu::Autre)]);
    let e = |demande, ik| Evenement::Nettoyer {
        demande,
        ik,
        pour_deux: true,
    };
    m.fin(A, e).unwrap();
    assert_eq!(m.tels[A].perdus.len(), 2);
}

/// Hors ligne, ou app figée par le téléphone : aucun délai de preuve ne finit ; il repart au
/// retour.
#[test]
fn delais_de_preuve_suspendus_hors_ligne_et_app_figee() {
    for (figee, absence) in [(false, 10_000), (false, HEURE), (true, HEURE)] {
        let mut m = revenu(None);
        m.dire(B, "c'est Lina", SEPT_JOURS);
        let id = manquer_sans_attendre(&mut m);
        m.avancer(ATTENTE_PREUVE_MS / 2);
        if figee {
            m.t += absence;
            m.ev(A, Evenement::Heure);
        } else {
            m.tels[A].hors_ligne = true;
            m.ev(A, Evenement::Heure);
            m.avancer(absence);
            assert!(attend(&m) && verdict(&m, &id).is_none());
            m.tels[A].hors_ligne = false;
            m.ev(A, Evenement::Heure);
        }
        m.avancer(ATTENTE_PREUVE_MS - 1);
        assert!(attend(&m) && verdict(&m, &id).is_none());
        m.avancer(1);
        assert_eq!(m.tels[A].suspects, 1);
        assert_eq!(verdict(&m, &id), Some(Verdict::SansReponse));
    }
}

/// Demande vue, restée sans réponse pour l'instant.
fn manquer_sans_attendre(m: &mut Monde) -> Id {
    let id = demander_preuve(m).unwrap().unwrap();
    m.vus(B, &[id]);
    id
}

// ------------------------------------------------------------------ fichiers

const MIO: usize = 1 << 20;

fn transfert(m: &Monde, i: usize, id: &Id) -> Transfert {
    match &m.ligne(i, id).unwrap().corps {
        Corps::Piece(p) => p.transfert.clone(),
        _ => panic!("pas une pièce"),
    }
}

fn la_piece(m: &Monde, i: usize) -> Option<&[u8]> {
    m.tels[i].pieces.values().next().map(Vec::as_slice)
}

/// Le message ne part qu'une fois le fichier au serveur ; reçu, il en est effacé.
#[test]
fn fichier_envoye_puis_recu() {
    for taille in [0, 1, 1234, 9 * MIO + 5] {
        let mut m = Monde::nouveau();
        m.tels[A].passent = 1;
        let p = m.piece(A, "plan.pdf", taille);
        let id = m.envoyer(A, p, UNE_HEURE).unwrap().unwrap();
        if taille > MIO {
            assert!(m.ligne(B, &id).is_none(), "annoncé avant d'être entier");
            assert_eq!(m.ligne(A, &id).unwrap().etat, Etat::Attente);
            assert_eq!(m.tels[A].m.progres(&ik(B), &id), Some((0, 3)));
        }
        m.tels[A].passent = usize::MAX;
        m.ev(A, Evenement::Reseau);
        assert!(matches!(m.ligne(A, &id).unwrap().etat, Etat::Confie(_)));
        assert!(
            la_piece(&m, B).is_none(),
            "téléchargé sans qu'on le demande"
        );
        m.agir(B, id, Acte::Telecharger).unwrap();
        assert_eq!(transfert(&m, B, &id), Transfert::Recue);
        assert_eq!(la_piece(&m, B), la_piece(&m, A));
        assert!(m.fichiers.l.is_empty(), "reçu, donc effacé du serveur");
        assert_eq!(m.agir(B, id, Acte::Telecharger), Err(Refus::Interdit));
    }
}

/// App tuée au milieu, dans les deux sens : rien n'est refait.
#[test]
fn fichier_repris_app_tuee() {
    let mut m = Monde::nouveau();
    m.tels[A].passent = 2;
    let p = m.piece(A, "film.mp4", 9 * MIO);
    let id = m.envoyer(A, p, SEPT_JOURS).unwrap().unwrap();
    assert_eq!(m.fichiers.servis, 2);
    m.relancer(A);
    m.tels[A].passent = usize::MAX;
    m.avancer(MIN);
    assert!(m.ligne(B, &id).is_some());
    let segments = m.fichiers.l.values().next().unwrap().segments.len();
    assert_eq!(m.fichiers.servis, segments);

    m.fichiers.servis = 0;
    m.tels[B].passent = 3;
    m.agir(B, id, Acte::Telecharger).unwrap();
    assert_eq!(m.tels[B].m.progres(&ik(A), &id), Some((2, 3)));
    m.relancer(B);
    m.tels[B].passent = usize::MAX;
    m.avancer(MIN);
    assert_eq!(transfert(&m, B, &id), Transfert::Recue);
    assert_eq!(la_piece(&m, B), la_piece(&m, A));
    assert_eq!(m.fichiers.servis, 4);
}

/// Dernier segment sans aucun octet du fichier, déjà scellé avant l'arrêt : il part de lui-même.
#[test]
fn segment_sans_donnees_repris() {
    let mut m = Monde::nouveau();
    m.tels[A].passent = 1;
    let p = m.piece(A, "film.mp4", 4 * MIO);
    let id = m.envoyer(A, p, SEPT_JOURS).unwrap().unwrap();
    m.relancer(A);
    m.tels[A].passent = usize::MAX;
    m.avancer(MIN);
    assert!(m.ligne(B, &id).is_some());
}

/// Deux contenus sous un même nonce livreraient la clé : le fichier changé ne part plus.
#[test]
fn fichier_change_en_route_jamais_envoye() {
    let mut m = Monde::nouveau();
    m.tels[A].passent = 1;
    let p = m.piece(A, "notes.txt", 5 * MIO);
    let id = m.envoyer(A, p, UNE_HEURE).unwrap().unwrap();
    // Le serveur a oublié le début : il est à refaire.
    m.fichiers.l.clear();
    m.tels[A].pieces.values_mut().next().unwrap()[0] ^= 1;
    m.relancer(A);
    m.tels[A].passent = usize::MAX;
    m.fichiers.servis = 0;
    m.avancer(MIN);
    assert_eq!(m.ligne(A, &id).unwrap().etat, Etat::Echec);
    assert_eq!(m.fichiers.servis, 0);
    assert!(m.ligne(B, &id).is_none());
}

/// Tout fichier attend 7 jours au serveur, comme son message (D42-299).
#[test]
fn duree_au_serveur() {
    let mut m = Monde::nouveau();
    let mut p = m.piece(A, "x", 1000);
    if let Neuf::Fichier { sorte, mime, .. } = &mut p {
        (*sorte, *mime) = (SortePiece::Fichier, "application/pdf".into());
    }
    m.envoyer(A, p, SEPT_JOURS).unwrap();
    assert_eq!(m.fichiers.l.values().next().unwrap().jours, 7);
}

/// Envoi annulé : plus rien ici, au serveur, ni chez l'autre.
#[test]
fn envoi_annule() {
    let mut m = Monde::nouveau();
    m.tels[A].passent = 2;
    let p = m.piece(A, "film.mp4", 9 * MIO);
    let id = m.envoyer(A, p, UNE_HEURE).unwrap().unwrap();
    m.agir(A, id, Acte::Supprimer { pour_deux: true }).unwrap();
    m.relancer(A);
    assert_eq!(m.fichiers.l.len(), 1);
    m.tels[A].passent = usize::MAX;
    m.avancer(HEURE);
    assert!(m.fichiers.l.is_empty() && m.tels[A].pieces.is_empty());
    assert!(m.tels[A].partis.is_empty(), "l'autre n'en a rien su");
}

/// Effacé pour moi seul, l'autre peut encore le recevoir ; pour nous deux, non.
#[test]
fn fichier_efface_du_serveur_avec_son_message() {
    for pour_deux in [false, true] {
        for nettoyer in [false, true] {
            let mut m = Monde::nouveau();
            let p = m.piece(A, "a.jpg", 1234);
            let id = m.envoyer(A, p, UNE_HEURE).unwrap().unwrap();
            if nettoyer {
                m.fin(A, |demande, ik| Evenement::Nettoyer {
                    demande,
                    ik,
                    pour_deux,
                })
                .unwrap();
            } else {
                m.agir(A, id, Acte::Supprimer { pour_deux }).unwrap();
            }
            assert_eq!(m.fichiers.l.is_empty(), pour_deux);
            assert_eq!(m.ligne(B, &id).is_none(), pour_deux);
            assert!(m.tels[A].pieces.is_empty());
        }
    }
    // Refusé par celui qui le reçoit : il n'attend plus.
    let mut m = Monde::nouveau();
    let p = m.piece(A, "a.jpg", 1234);
    let id = m.envoyer(A, p, UNE_HEURE).unwrap().unwrap();
    m.agir(B, id, Acte::Supprimer { pour_deux: false }).unwrap();
    assert!(m.fichiers.l.is_empty());
}

/// Trop tard, ou faux : dit une fois, rien n'est gardé.
#[test]
fn fichier_disparu_ou_faux() {
    let mut m = Monde::nouveau();
    let p = m.piece(A, "a.jpg", 1234);
    let id = m.envoyer(A, p, UNE_HEURE).unwrap().unwrap();
    m.fichiers.l.clear();
    m.agir(B, id, Acte::Telecharger).unwrap();
    assert_eq!(transfert(&m, B, &id), Transfert::Disparue);

    let p = m.piece(A, "b.jpg", 5 * MIO);
    let id = m.envoyer(A, p, UNE_HEURE).unwrap().unwrap();
    let f = m.fichiers.l.values_mut().next().unwrap();
    f.segments.get_mut(&1).unwrap()[9] ^= 1;
    m.agir(B, id, Acte::Telecharger).unwrap();
    assert!(matches!(
        transfert(&m, B, &id),
        Transfert::Reception { faits: 1, .. }
    ));
    m.avancer(HEURE);
    assert_eq!(transfert(&m, B, &id), Transfert::Illisible);
    assert!(m.fichiers.l.is_empty());
}

/// Jamais reçue, une pièce n'est ni vue ni enregistrée : son auteur sait qu'il peut la renvoyer.
#[test]
fn fichier_disparu_ou_faux_jamais_vu() {
    for faux in [false, true] {
        let mut m = Monde::nouveau();
        let p = m.piece(A, "a.jpg", 1234);
        let id = m.envoyer(A, p, UNE_HEURE).unwrap().unwrap();
        if faux {
            let f = m.fichiers.l.values_mut().next().unwrap();
            f.segments.get_mut(&0).unwrap()[99] ^= 1;
        } else {
            m.fichiers.l.clear();
        }
        m.agir(B, id, Acte::Telecharger).unwrap();
        m.avancer(HEURE);
        let fin = [Transfert::Disparue, Transfert::Illisible][usize::from(faux)].clone();
        assert_eq!(transfert(&m, B, &id), fin);
        m.vus(B, &[id]);
        assert_eq!(m.agir(B, id, Acte::Enregistree), Err(Refus::Interdit));
        assert_eq!(m.ligne(A, &id).unwrap().vu, None);
        assert_eq!(m.tels[B].m.liste()[0].non_lus, 0);
        m.avancer(7 * JOUR);
        assert_eq!(m.ligne(A, &id).unwrap().etat, Etat::NonVu);
        assert!(m.ligne(B, &id).is_none());
    }
}

#[test]
fn telechargement_en_pause_puis_repris() {
    let mut m = Monde::nouveau();
    let p = m.piece(A, "a.jpg", 9 * MIO);
    let id = m.envoyer(A, p, UNE_HEURE).unwrap().unwrap();
    m.tels[B].passent = 2;
    m.agir(B, id, Acte::Telecharger).unwrap();
    m.agir(B, id, Acte::Arreter).unwrap();
    m.tels[B].passent = usize::MAX;
    m.avancer(HEURE);
    let faits = |m: &Monde| m.tels[B].m.progres(&ik(A), &id).unwrap().0;
    assert_eq!(faits(&m), 1);
    // Disque plein : en pause aussi, à la personne de voir.
    m.tels[B].disque_plein = true;
    m.agir(B, id, Acte::Telecharger).unwrap();
    m.avancer(HEURE);
    assert_eq!(faits(&m), 1);
    m.tels[B].disque_plein = false;
    m.agir(B, id, Acte::Telecharger).unwrap();
    assert_eq!(transfert(&m, B, &id), Transfert::Recue);
    assert_eq!(la_piece(&m, B), la_piece(&m, A));
}

/// Une pièce n'est vue, ni dite enregistrée, qu'une fois sur le téléphone : son minuteur ne coupe pas
/// le téléchargement.
#[test]
fn fichier_pas_vu_avant_d_etre_recu() {
    let mut m = Monde::nouveau();
    let p = m.piece(A, "a.jpg", 1234);
    let id = m.envoyer(A, p, UNE_HEURE).unwrap().unwrap();
    m.vus(B, &[id]);
    assert_eq!(m.agir(B, id, Acte::Enregistree), Err(Refus::Interdit));
    m.avancer(2 * HEURE);
    m.agir(B, id, Acte::Telecharger).unwrap();
    assert_eq!(transfert(&m, B, &id), Transfert::Recue);
    m.agir(B, id, Acte::Enregistree).unwrap();
    m.vus(B, &[id]);
    m.avancer(2 * HEURE);
    assert!(m.ligne(B, &id).is_none());
}

/// Jamais vu : renvoyé, le même fichier repart sous le même nom.
#[test]
fn fichier_renvoye() {
    let mut m = Monde::nouveau();
    let p = m.piece(A, "a.jpg", 1234);
    let id = m.envoyer(A, p, UNE_HEURE).unwrap().unwrap();
    m.avancer(7 * JOUR);
    assert_eq!(m.ligne(A, &id).unwrap().etat, Etat::NonVu);
    m.fichiers.l.clear();
    m.fin(A, |demande, ik| Evenement::Renvoyer {
        demande,
        ik,
        id: None,
    })
    .unwrap();
    let id = m.tels[B].m.fil(&ik(A)).next().unwrap().id;
    m.agir(B, id, Acte::Telecharger).unwrap();
    assert_eq!(la_piece(&m, B), la_piece(&m, A));
}

/// L'autre, absent, revient après le renvoi : l'ancien message échu n'efface pas le fichier du neuf.
#[test]
fn fichier_renvoye_a_un_absent() {
    let mut m = Monde::nouveau();
    let p = m.piece(A, "a.jpg", 1234);
    m.envoyer(A, p, UNE_HEURE).unwrap();
    m.tels[B].passent = 0;
    m.avancer(7 * JOUR);
    m.fichiers.l.clear();
    m.fin(A, |demande, ik| Evenement::Renvoyer {
        demande,
        ik,
        id: None,
    })
    .unwrap();
    m.tels[B].passent = usize::MAX;
    m.ev(B, Evenement::Reseau);
    let id = m.tels[B].m.fil(&ik(A)).next().unwrap().id;
    m.agir(B, id, Acte::Telecharger).unwrap();
    assert_eq!(transfert(&m, B, &id), Transfert::Recue);
}

/// Réaction sur un message que l'autre n'a pas encore : elle partirait avant lui, perdue.
#[test]
fn pas_de_reaction_avant_l_envoi_du_fichier() {
    let mut m = Monde::nouveau();
    m.tels[A].passent = 0;
    let p = m.piece(A, "a.jpg", 1234);
    let id = m.envoyer(A, p, UNE_HEURE).unwrap().unwrap();
    let reagir = || Acte::Reagir("👍".into());
    assert_eq!(m.agir(A, id, reagir()), Err(Refus::Interdit));
    m.tels[A].passent = usize::MAX;
    m.ev(A, Evenement::Reseau);
    m.agir(A, id, reagir()).unwrap();
    assert_eq!(m.ligne(B, &id).unwrap().sa_reaction.as_deref(), Some("👍"));
}

/// Seul un message écrit s'épingle, des deux côtés : une app modifiée qui épingle une photo ne retient rien.
/// Retirer l'épingle d'un autre ne fait rien.
#[test]
fn epingle_un_message_ecrit_seulement() {
    let mut m = Monde::nouveau();
    let photo = m.piece(A, "a.jpg", 1234);
    let photo = m.envoyer(A, photo, UNE_HEURE).unwrap().unwrap();
    m.vus(B, &[photo]);
    for i in [A, B] {
        assert_eq!(m.agir(i, photo, epingler()), Err(Refus::Interdit));
    }
    let epingle = |cible, pose| MessageConv::Epingle { cible, pose };
    m.hostile_conv(A, [1; 16], epingle(photo, true));
    assert!(m.tels[A].m.epingle_autre(&ik(B)).is_none());
    assert!(m.ligne(A, &photo).unwrap().epingle.is_none());
    let un = m.dire(B, "un", UNE_HEURE);
    m.vus(A, &[un]);
    m.agir(A, un, epingler()).unwrap();
    m.hostile_conv(A, [2; 16], epingle(un, false));
    m.avancer(2 * HEURE);
    assert_eq!(m.tels[A].m.epingle(&ik(B)).map(|l| l.id), Some(un));
    m.avancer(JOUR);
    assert_eq!(notes(&m, A), [(false, "un")]);
}

/// Rien de ce que l'appareil garde ne relie une note à son auteur, à sa discussion ou au message (D42-303).
#[test]
fn note_sans_lien_avec_son_auteur() {
    let mut m = Monde::nouveau();
    let id = m.dire(A, "garde-moi", UNE_HEURE);
    let envoi = m.ligne(B, &id).unwrap().heure;
    m.vus(B, &[id]);
    m.avancer(MIN);
    m.agir(B, id, epingler()).unwrap();
    m.avancer(JOUR);
    let note = m.tels[B].m.fil(&NOTES).next().unwrap().clone();
    assert_eq!((note.moi, note.auteur), (false, None));
    assert!(note.id != id && note.heure != envoi);
    let garde = |notes: bool| {
        let l = m.tels[B].disque.iter();
        let l = l.filter(move |((ik, _), _)| (*ik == NOTES) == notes);
        l.map(|(_, o)| String::from_utf8_lossy(o).into_owned())
            .collect::<String>()
    };
    let dans_les_notes = garde(true);
    assert!(dans_les_notes.contains("garde-moi"));
    for x in [hex(&id), b64u(&ik(A)), hex(&ik(A)), envoi.to_string()] {
        assert!(!dans_les_notes.contains(&x), "{x}");
    }
    let ailleurs = garde(false);
    assert!(ailleurs.contains(&hex(&id)), "sinon l'essai ne dit rien");
    assert!(!ailleurs.contains(&hex(&note.id)) && !ailleurs.contains("garde-moi"));
}

/// Une note qui porte une discussion, un nom et l'identifiant d'un message les perd à l'ouverture, sur le disque
/// aussi. Un fichier épinglé, scellé au nom de sa discussion, ne se garde pas (D42-303).
#[test]
fn notes_d_avant_sans_auteur() {
    let mut m = Monde::nouveau();
    let texte = |x: &str| Neuf::Texte {
        x: Zeroizing::new(x.to_owned()),
        cite: None,
    };
    for x in ["de lui", "à moi"] {
        m.fin(A, |demande, _| Evenement::Envoyer {
            demande,
            ik: NOTES,
            quoi: texte(x),
            minuteur: SEPT_JOURS,
        })
        .unwrap();
    }
    let vieux = [0xAB; 16];
    for ((ik, cle), o) in m.tels[A]
        .disque
        .iter_mut()
        .filter(|((i, _), _)| *i == NOTES)
    {
        let mut j: serde_json::Value = serde_json::from_slice(o).unwrap();
        match cle {
            None => j["passes"] = serde_json::json!([hex(&vieux)]),
            Some(_) if j["corps"]["x"] == "de lui" => {
                j["id"] = serde_json::json!(hex(&vieux));
                j["heure"] = serde_json::json!(1234);
                j["auteur"] = serde_json::json!(b64u(&[7; 32]));
                j["note"] = serde_json::json!([b64u(&[7; 32]), "Alice"]);
            }
            Some(_) => j["note"] = serde_json::json!([b64u(ik), ""]),
        }
        *o = serde_json::to_vec(&j).unwrap();
    }
    for _ in 0..2 {
        m.relancer(A);
        assert_eq!(notes(&m, A), [(false, "de lui"), (true, "à moi")]);
        for x in ["Alice", &b64u(&[7; 32]), &hex(&vieux), "1234,"] {
            assert!(!m.sur_disque(A, x), "{x}");
        }
    }
}

/// Une seule note en haut ; une case par ligne, qui reste cochée après un redémarrage ; un
/// vocal à soi, jamais une photo ni un document. Rien de tout cela hors des notes.
#[test]
fn notes_en_haut_et_a_cocher() {
    let mut m = Monde::nouveau();
    let ecrire = |m: &mut Monde, quoi| {
        m.fin(A, |demande, _| Evenement::Envoyer {
            demande,
            ik: NOTES,
            quoi,
            minuteur: SEPT_JOURS,
        })
    };
    let agir = |m: &mut Monde, id, acte| {
        m.fin(A, |demande, _| Evenement::Agir {
            demande,
            ik: NOTES,
            id,
            acte,
        })
    };
    let texte = |x: &str| Neuf::Texte {
        x: Zeroizing::new(x.to_owned()),
        cite: None,
    };
    let liste = |x: &str, coches: &[bool]| (Zeroizing::new(x.to_owned()), coches.to_vec());
    let neuve = |(texte, coches)| Neuf::Liste { texte, coches };
    let lister = |(texte, coches)| Acte::Lister { texte, coches };
    let courses = ecrire(&mut m, neuve(liste("\nPain\nLait", &[false, false])));
    let courses = courses.unwrap().unwrap();
    let code = ecrire(&mut m, texte("Code")).unwrap().unwrap();
    for id in [courses, code] {
        agir(&mut m, id, Acte::Haut(true)).unwrap();
    }
    let cocher = |rang, oui| Acte::Cocher { rang, oui };
    assert_eq!(agir(&mut m, code, cocher(0, true)), Err(Refus::Interdit));
    agir(&mut m, courses, cocher(1, true)).unwrap();
    assert_eq!(agir(&mut m, courses, cocher(2, true)), Err(Refus::Interdit));
    m.relancer(A);
    let note = |m: &Monde, id| {
        let l = m.tels[A].m.ligne(&NOTES, &id).unwrap();
        let Corps::Texte { x, .. } = &l.corps else {
            panic!("pas un texte")
        };
        let n = l.note.clone().unwrap();
        (x.to_string(), n.haut, n.coches)
    };
    let attendue = ("\nPain\nLait".to_owned(), false, Some(vec![false, true]));
    assert_eq!(note(&m, courses), attendue);
    assert_eq!(note(&m, code), ("Code".to_owned(), true, None));
    // Modifiée d'un coup : titre, lignes et cases.
    let acte = lister(liste("Courses\nLait\nŒufs\nPain", &[true, false, false]));
    agir(&mut m, courses, acte).unwrap();
    let attendue = Some(vec![true, false, false]);
    assert_eq!(note(&m, courses).2, attendue);
    for faux in [
        liste("Sans ligne", &[]),
        liste("T\na\nb", &[true]),
        liste("T\n ", &[true]),
    ] {
        assert!(agir(&mut m, courses, lister(faux.clone())).is_err());
        assert!(ecrire(&mut m, neuve(faux)).is_err());
    }
    assert_eq!(note(&m, courses).2, attendue);
    agir(&mut m, code, Acte::Haut(false)).unwrap();
    assert!(!note(&m, code).1);
    assert_eq!(
        m.tels[A].m.chercher(Some(&NOTES), "lait"),
        [(NOTES, courses)]
    );

    let photo = m.piece(A, "a.jpg", 1234);
    assert_eq!(ecrire(&mut m, photo), Err(Refus::Interdit));
    let Neuf::Fichier {
        piece,
        nom,
        mime,
        taille,
        ..
    } = m.piece(A, "a.m4a", 1234)
    else {
        panic!()
    };
    let vocal = Neuf::Fichier {
        piece,
        nom,
        mime,
        taille,
        sorte: SortePiece::Vocal,
        duree_ms: Some(1000),
    };
    let vocal = ecrire(&mut m, vocal).unwrap().unwrap();
    let acte = lister(liste("T\na", &[false]));
    assert_eq!(agir(&mut m, vocal, acte), Err(Refus::Interdit));

    let id = m.dire(A, "à lui", UNE_HEURE);
    let acte = lister(liste("T\na", &[false]));
    for acte in [Acte::Haut(true), acte, cocher(0, true)] {
        assert_eq!(m.agir(A, id, acte), Err(Refus::Interdit));
    }
    let quoi = neuve(liste("T\na", &[false]));
    assert_eq!(m.envoyer(A, quoi, UNE_HEURE), Err(Refus::Interdit));
}

/// Un second message qui nomme la même pièce écrirait dans le fichier du premier.
#[test]
fn piece_nommee_deux_fois_ignoree() {
    let mut m = Monde::nouveau();
    let p = m.piece(A, "a.jpg", 1234);
    let Neuf::Fichier { piece, .. } = p else {
        unreachable!()
    };
    m.envoyer(A, p, UNE_HEURE).unwrap();
    let copie = |i: u8| Message::Piece {
        r: Graine::new([i; 32]),
        piece,
        palier: 16,
        nom: "b.jpg".into(),
        mime: "image/jpeg".into(),
        taille: 9,
        sorte: SortePiece::Image,
        duree_ms: None,
    };
    for i in [A, B] {
        m.hostile(i, [50 + i as u8; 16], copie(1));
        assert_eq!(m.textes(i).len(), 1);
    }
    let deux = Neuf::Fichier {
        piece,
        nom: texte("a.jpg"),
        mime: "image/jpeg".into(),
        taille: 9,
        sorte: SortePiece::Image,
        duree_ms: None,
    };
    assert_eq!(m.envoyer(A, deux, UNE_HEURE), Err(Refus::Interdit));
}

/// Un petit fichier n'attend pas derrière un gros.
#[test]
fn petits_fichiers_d_abord() {
    let mut m = Monde::nouveau();
    m.tels[A].passent = 0;
    let mut ids = vec![];
    for taille in [9 * MIO, 5 * MIO, 1234, 2 * MIO] {
        let p = m.piece(A, "a.jpg", taille);
        ids.push(m.envoyer(A, p, UNE_HEURE).unwrap().unwrap());
    }
    m.tels[A].passent = usize::MAX;
    m.ev(A, Evenement::Reseau);
    let l: Vec<Id> = m.tels[B].m.fil(&ik(A)).map(|l| l.id).collect();
    assert_eq!(l, [ids[2], ids[3], ids[1], ids[0]]);
}

// ------------------------------------------------------------------ gros fichiers

const GROS: usize = PETIT_MAX as usize + 9 * MIO;

fn gros(m: &mut Monde, taille: usize) -> Neuf {
    let o = (0..taille).map(|k| (k / 9 % 251) as u8).collect();
    m.tels[A].originaux.insert("film".into(), (o, 7));
    let p = m.piece(A, "film.mkv", 0);
    m.tels[A].pieces.clear();
    let Neuf::Fichier { piece, .. } = p else {
        unreachable!()
    };
    Neuf::Gros {
        piece,
        nom: texte("film.mkv"),
        mime: "video/x-matroska".into(),
        taille: taille as u64,
        original: fichiers::Original {
            chemin: texte("film"),
            date: 7,
            absent: false,
            plein: false,
        },
    }
}

fn telecharge(m: &Monde) -> Option<(&[u8], bool)> {
    let f = m.tels[B].telecharges.values().next()?;
    Some((&f.1, f.2))
}

/// Rien n'est copié chez l'un ni chez l'autre ; l'auteur sait que c'est arrivé.
#[test]
fn gros_fichier_sans_copie() {
    let mut m = Monde::nouveau();
    let p = gros(&mut m, GROS);
    let id = m.envoyer(A, p, SEPT_JOURS).unwrap().unwrap();
    m.agir(B, id, Acte::Telecharger).unwrap();
    assert_eq!(transfert(&m, B, &id), Transfert::Recue);
    assert_eq!(
        telecharge(&m),
        Some((&m.tels[A].originaux["film"].0[..], true))
    );
    assert!(m.tels.iter().all(|x| x.pieces.is_empty()));
    assert!(m.fichiers.l.is_empty());
    assert_eq!(transfert(&m, A, &id), Transfert::Recue);
    m.avancer(JOUR);
    assert_eq!(
        transfert(&m, A, &id),
        Transfert::Recue,
        "plus rien à renvoyer"
    );
}

/// La copie est réservée aux petits, l'original aux gros ; 2 Go au plus.
#[test]
fn gros_fichier_bornes() {
    let mut m = Monde::nouveau();
    for (voulue, attendu) in [(0, Refus::Interdit), (1, Refus::TropGros)] {
        let mut p = gros(&mut m, 10);
        if let Neuf::Gros { taille, .. } = &mut p {
            *taille = [PETIT_MAX, TAILLE_MAX + 1][voulue];
        }
        assert_eq!(m.envoyer(A, p, SEPT_JOURS), Err(attendu));
    }
    let mut p = m.piece(A, "a.jpg", 1);
    if let Neuf::Fichier { taille, .. } = &mut p {
        *taille = PETIT_MAX + 1;
    }
    assert_eq!(m.envoyer(A, p, SEPT_JOURS), Err(Refus::TropGros));
}

/// Coupé à chaque segment, l'app tuée ou seulement le réseau, et l'original changé entre-temps : autre date, autre
/// taille, ou seulement un octet sous la même date. La pièce neuve a une autre clé, l'autre reçoit un seul contenu.
#[test]
fn gros_fichier_change_repart_sous_une_cle_neuve() {
    for (passent, tuee) in [(5, true), (5, false), (13, true)] {
        {
            for quoi in ["rien", "date", "taille", "octet"] {
                if quoi == "octet" && !tuee {
                    continue;
                }
                let cas = format!("{passent} {tuee} {quoi}");
                let mut m = Monde::nouveau();
                m.tels[A].passent = passent;
                let p = gros(&mut m, GROS);
                let id = m.envoyer(A, p, SEPT_JOURS).unwrap().unwrap();
                let avant = la_mienne(&m, &id);
                let (o, date) = m.tels[A].originaux.get_mut("film").unwrap();
                match quoi {
                    "date" => (o[3], *date) = (99, 8),
                    "taille" => o.extend([1; 70_000]),
                    "octet" => o[3] = 99,
                    _ => {}
                }
                if tuee {
                    m.relancer(A);
                }
                m.tels[A].passent = usize::MAX;
                m.avancer(10 * MIN);
                let apres = la_mienne(&m, &id);
                assert_eq!(avant.piece == apres.piece, quoi == "rien", "{cas}");
                assert_eq!(avant.r == apres.r, quoi == "rien", "{cas}");
                assert_eq!(m.fichiers.l.len(), 1, "{cas} : l'ancien est effacé");
                m.agir(B, id, Acte::Telecharger).unwrap();
                let attendu = &m.tels[A].originaux["film"].0[..];
                assert!(telecharge(&m) == Some((attendu, true)), "{cas}");
            }
        }
    }
}

fn la_mienne(m: &Monde, id: &Id) -> Piece {
    match &m.ligne(A, id).unwrap().corps {
        Corps::Piece(p) => (**p).clone(),
        _ => panic!("pas une pièce"),
    }
}

/// Un fichier qui change sans cesse, ou qui n'est plus là : dit, et rien n'est annoncé à l'autre.
#[test]
fn gros_fichier_instable_ou_absent() {
    let mut m = Monde::nouveau();
    m.tels[A].passent = 1;
    let p = gros(&mut m, GROS);
    let id = m.envoyer(A, p, SEPT_JOURS).unwrap().unwrap();
    for n in 0..20 {
        m.tels[A].originaux.get_mut("film").unwrap().1 = 100 + n;
        m.tels[A].passent = 1;
        m.avancer(6 * MIN);
    }
    assert_eq!(m.ligne(A, &id).unwrap().etat, Etat::Echec);
    assert!(m.ligne(B, &id).is_none());

    let film = m.tels[A].originaux.remove("film").unwrap();
    m.tels[A].passent = usize::MAX;
    let renvoyer = |demande, ik| Evenement::Renvoyer {
        demande,
        ik,
        id: Some(id),
    };
    m.fin(A, renvoyer).unwrap();
    let id = m.tels[A].m.fil(&ik(B)).next().unwrap().id;
    let absent = |m: &Monde| match transfert(m, A, &id) {
        Transfert::Envoi { original, .. } => original.unwrap().absent,
        x => panic!("{x:?}"),
    };
    assert!(absent(&m), "à choisir de nouveau");
    assert_eq!(m.ligne(A, &id).unwrap().etat, Etat::Echec);
    m.tels[A].originaux.insert("film".into(), film);
}

/// Coupé, arrêté, disque plein ou app tuée : il ne reste rien, et un nouvel essai repart de zéro.
#[test]
fn gros_telechargement_coupe_ne_laisse_rien() {
    for cas in ["arrêté", "tuée", "plein", "supprimé", "faux"] {
        let mut m = Monde::nouveau();
        let p = gros(&mut m, GROS);
        let id = m.envoyer(A, p, SEPT_JOURS).unwrap().unwrap();
        m.tels[B].passent = 5;
        m.agir(B, id, Acte::Telecharger).unwrap();
        assert!(telecharge(&m).is_some_and(|(o, fini)| !o.is_empty() && !fini));
        match cas {
            "arrêté" => assert!(m.agir(B, id, Acte::Arreter).is_ok()),
            "tuée" => m.relancer(B),
            "supprimé" => {
                m.agir(B, id, Acte::Supprimer { pour_deux: false }).unwrap();
            }
            "plein" => {
                m.tels[B].disque_plein = true;
                m.tels[B].passent = usize::MAX;
                m.avancer(6 * MIN);
            }
            _ => {
                let f = m.fichiers.l.values_mut().next().unwrap();
                f.segments.get_mut(&9).unwrap()[9] ^= 1;
                m.tels[B].passent = usize::MAX;
                m.avancer(HEURE);
                assert_eq!(transfert(&m, B, &id), Transfert::Illisible);
            }
        }
        assert!(telecharge(&m).is_none(), "{cas}");
        m.tels[B].disque_plein = false;
        m.tels[B].passent = usize::MAX;
        if ["arrêté", "tuée", "plein"].contains(&cas) {
            m.avancer(MIN);
            assert!(
                telecharge(&m).is_none(),
                "{cas} : à la personne de redemander"
            );
            m.agir(B, id, Acte::Telecharger).unwrap();
            let attendu = &m.tels[A].originaux["film"].0[..];
            assert!(telecharge(&m) == Some((attendu, true)), "{cas}");
        }
    }
}

/// Réseau coupé sans que l'app meure : il reprend où il en était.
#[test]
fn gros_telechargement_reprend_dans_la_meme_vie() {
    let mut m = Monde::nouveau();
    let p = gros(&mut m, GROS);
    let id = m.envoyer(A, p, SEPT_JOURS).unwrap().unwrap();
    m.fichiers.servis = 0;
    m.tels[B].passent = 5;
    m.agir(B, id, Acte::Telecharger).unwrap();
    m.tels[B].passent = usize::MAX;
    m.avancer(6 * MIN);
    assert_eq!(transfert(&m, B, &id), Transfert::Recue);
    assert_eq!(
        m.fichiers.servis,
        GROS.div_ceil(4 * MIO) + 1,
        "le dernier, pour la clé, une fois de plus"
    );
}

/// La durée part de la fin de l'envoi. À l'échéance, l'auteur peut renvoyer : clé neuve, envoi entier.
#[test]
fn gros_fichier_perime_puis_renvoye() {
    let mut m = Monde::nouveau();
    m.tels[A].passent = 2;
    let p = gros(&mut m, GROS);
    let id = m.envoyer(A, p, SEPT_JOURS).unwrap().unwrap();
    m.avancer(10 * HEURE);
    m.tels[A].passent = usize::MAX;
    m.avancer(6 * MIN);
    let avant = la_mienne(&m, &id);
    m.avancer(GROS_MS - 6 * MIN);
    assert!(matches!(transfert(&m, A, &id), Transfert::Envoi { .. }));
    m.relancer(A);
    m.avancer(6 * MIN);
    assert!(matches!(transfert(&m, A, &id), Transfert::Perimee(_)));
    assert_eq!(transfert(&m, B, &id), Transfert::Disparue);
    m.fichiers.l.clear();
    m.relancer(A);
    m.fin(A, |demande, ik| Evenement::Renvoyer {
        demande,
        ik,
        id: Some(id),
    })
    .unwrap();
    let neuf = m.tels[A].m.fil(&ik(B)).last().unwrap().id;
    let apres = la_mienne(&m, &neuf);
    assert!(avant.r != apres.r && avant.piece != apres.piece);
    m.agir(B, neuf, Acte::Telecharger).unwrap();
    assert!(telecharge(&m).unwrap().1);
}

/// Serveur plein, ou un autre gros fichier qui attend : quelques essais de plus en plus espacés, puis c'est dit.
#[test]
fn gros_fichier_sans_place() {
    let mut m = Monde::nouveau();
    m.sans_place = true;
    let p = gros(&mut m, GROS);
    let id = m.envoyer(A, p, SEPT_JOURS).unwrap().unwrap();
    assert_eq!(m.ligne(A, &id).unwrap().etat, Etat::Attente);
    m.avancer(10 * MIN);
    assert_eq!(m.ligne(A, &id).unwrap().etat, Etat::Echec);
    let plein = |m: &Monde, id| match transfert(m, A, &id) {
        Transfert::Envoi { original, .. } => original.unwrap().plein,
        x => panic!("{x:?}"),
    };
    assert!(plein(&m, id));
    m.sans_place = false;
    m.fin(A, |demande, ik| Evenement::Renvoyer {
        demande,
        ik,
        id: Some(id),
    })
    .unwrap();
    let id = m.tels[A].m.fil(&ik(B)).last().unwrap().id;
    assert!(!plein(&m, id) && m.ligne(B, &id).is_some());
}

fn octets_de(de: u64, a: u64) -> Secret {
    Zeroizing::new((de..a).map(|k| (k ^ k >> 16) as u8).collect())
}

/// `cargo test --release --test discussions -- --ignored --nocapture trois_go` : mémoire et temps, sans disque.
#[test]
#[ignore = "mesure"]
fn trois_go() {
    let memoire = || {
        let s = std::fs::read_to_string("/proc/self/status").unwrap();
        let l = s.lines().find(|l| l.starts_with("VmHWM")).unwrap();
        l.split_whitespace().nth(1).unwrap().parse::<u64>().unwrap() / 1024
    };
    for taille in [PETIT_MAX + 1, TAILLE_MAX] {
        let mut m = Monde::nouveau();
        m.fabrique = Some(taille);
        let mut p = gros(&mut m, 1);
        if let Neuf::Gros { taille: t, .. } = &mut p {
            *t = taille;
        }
        let (avant, debut) = (memoire(), Instant::now());
        let id = m.envoyer(A, p, SEPT_JOURS).unwrap().unwrap();
        let (envoi, milieu) = (debut.elapsed(), memoire());
        let debut = Instant::now();
        m.agir(B, id, Acte::Telecharger).unwrap();
        assert_eq!(transfert(&m, B, &id), Transfert::Recue);
        let ligne = m.tels[A].disque.values().map(|o| o.len()).max();
        println!(
            "{taille} octets : envoi {envoi:?}, réception {:?} ; mémoire {avant} → {milieu} → {} Mio ; enregistrement {ligne:?}",
            debut.elapsed(),
            memoire()
        );
    }
}
