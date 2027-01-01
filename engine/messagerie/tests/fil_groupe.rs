//! Contenu d'un groupe (`src/discussions/groupes.rs`) : plusieurs téléphones, chacun avec son
//! disque ; les conversations sont remplacées par une livraison à tous les autres, dans l'ordre.
use shhdrop_messagerie::conversations::Cx;
use shhdrop_messagerie::discussions::*;
use shhdrop_messagerie::protocole::Id;
use shhdrop_messagerie::{Ik, Secret};
use shhdrop_salon::{
    Capture, EnveloppeConv, Graine, Message, MessageConv, Regle, encoder, encoder_conv,
};
use std::collections::{BTreeMap, VecDeque};
use zeroize::Zeroizing;

const A: usize = 0;
const B: usize = 1;
const C: usize = 2;
const G: Ik = [99; 32];
const T0: u64 = 1_800_000_000_000;
const HEURE: u64 = 3_600_000;
const JOUR: u64 = 24 * HEURE;
const UNE_HEURE: u8 = 3;
const SEPT_JOURS: u8 = 5;

type Disque = BTreeMap<(Ik, Option<u64>), Vec<u8>>;

struct Tel {
    m: Discussions,
    disque: Disque,
    reponses: BTreeMap<u64, Result<Option<Id>, Refus>>,
}

struct Monde {
    t: u64,
    tels: Vec<Tel>,
    file: VecDeque<(usize, Evenement)>,
    numero: u64,
    bloques: Vec<(usize, usize)>,
    /// Ne reçoit plus rien.
    sourd: Option<usize>,
}

fn ik(i: usize) -> Ik {
    [i as u8 + 1; 32]
}

fn x(s: &str) -> Texte {
    Zeroizing::new(s.to_owned())
}

fn ouvrir(cx: &Cx, i: usize, disque: Disque) -> Tel {
    let l = disque.iter().map(|((ik, cle), o)| Enregistrement {
        ik: *ik,
        cle: *cle,
        octets: Secret::new(o.clone()),
    });
    let (m, actions) = Discussions::ouvrir(cx, Some(ik(i)), "compte".into(), l.collect());
    assert!(!actions.iter().any(|a| matches!(a, Action::Ecrire { .. })));
    Tel {
        m,
        disque,
        reponses: BTreeMap::new(),
    }
}

impl Monde {
    fn a(n: usize) -> Self {
        let mut m = Self {
            t: 0,
            tels: vec![],
            file: VecDeque::new(),
            numero: 0,
            bloques: vec![],
            sourd: None,
        };
        m.tels = (0..n)
            .map(|i| ouvrir(&m.cx(), i, BTreeMap::new()))
            .collect();
        m.membres(&(0..n).collect::<Vec<_>>());
        m
    }

    fn cx(&self) -> Cx {
        Cx {
            t: self.t,
            maintenant: T0 + self.t,
            alea: 0,
        }
    }

    fn membres(&mut self, l: &[usize]) {
        for i in l {
            let membres = l.iter().map(|j| ik(*j)).collect();
            self.dire(*i, Evenement::Membres { ik: G, membres });
        }
    }

    fn dire(&mut self, i: usize, e: Evenement) {
        self.file.push_back((i, e));
        while let Some((i, e)) = self.file.pop_front() {
            let cx = self.cx();
            for a in self.tels[i].m.traiter(&cx, e) {
                self.faire(i, a);
            }
        }
    }

    fn faire(&mut self, i: usize, a: Action) {
        let x = &mut self.tels[i];
        match a {
            Action::Ranger {
                ecriture,
                ik,
                lignes,
            } => {
                for r in lignes {
                    match r.octets {
                        Some(o) => x.disque.insert((ik, r.cle), o.to_vec()),
                        None => x.disque.remove(&(ik, r.cle)),
                    };
                }
                self.file
                    .push_back((i, Evenement::Range { ecriture, ok: true }));
            }
            Action::Ecrire {
                demande,
                ik,
                donnees,
                minuteur,
                ..
            } => {
                assert_eq!(ik, G);
                self.livrer(i, &donnees, minuteur);
                let envoi = [7; 16];
                let resultat = Ok(Some(envoi));
                self.file
                    .push_back((i, Evenement::Donne { demande, resultat }));
                let perdu = false;
                let e = Evenement::GesteFini { ik, envoi, perdu };
                self.file.push_back((i, e));
            }
            Action::Oublier { demande, .. } => {
                let resultat = Ok(None);
                self.file
                    .push_back((i, Evenement::Donne { demande, resultat }));
            }
            Action::Reponse { demande, resultat } => {
                x.reponses.insert(demande, resultat);
            }
            Action::Remis { .. } | Action::Reveiller { .. } => {}
            Action::Signer { .. } => panic!("signature demandée dans un groupe"),
            _ => panic!("action inattendue dans un groupe"),
        }
    }

    fn livrer(&mut self, de: usize, donnees: &[u8], minuteur: u8) {
        for j in (0..self.tels.len()).filter(|j| *j != de && Some(*j) != self.sourd) {
            let bloque = self.bloques.contains(&(j, de));
            let e = Evenement::Recu {
                remise: 1,
                ik: G,
                auteur: Some(Auteur { ik: ik(de), bloque }),
                donnees: Secret::new(donnees.to_vec()),
                minuteur,
                telephone: None,
                preuve: None,
            };
            self.file.push_back((j, e));
        }
    }

    /// Écrit par une app modifiée.
    fn hostile(&mut self, de: usize, id: Id, m: Message) {
        let e = shhdrop_salon::Enveloppe {
            id,
            heure_ms: T0 + self.t,
            regle: Regle::UneHeure,
            message: m,
        };
        self.livrer(de, &encoder(&e).unwrap(), UNE_HEURE);
        self.dire(de, Evenement::Heure);
    }

    fn hostile_conv(&mut self, de: usize, id: Id, message: MessageConv) {
        let e = EnveloppeConv {
            id,
            heure_ms: T0 + self.t,
            regle: Regle::UneHeure,
            message,
        };
        self.livrer(de, &encoder_conv(&e).unwrap(), UNE_HEURE);
        self.dire(de, Evenement::Heure);
    }

    fn envoyer(&mut self, i: usize, quoi: Neuf) -> Result<Option<Id>, Refus> {
        self.envoyer_pour(i, quoi, UNE_HEURE)
    }

    fn envoyer_pour(&mut self, i: usize, quoi: Neuf, minuteur: u8) -> Result<Option<Id>, Refus> {
        self.numero += 1;
        let demande = self.numero;
        let e = Evenement::Envoyer {
            demande,
            ik: G,
            quoi,
            minuteur,
        };
        self.dire(i, e);
        self.tels[i].reponses.remove(&demande).unwrap()
    }

    fn ecrire(&mut self, i: usize, s: &str) -> Id {
        let quoi = Neuf::Texte {
            x: x(s),
            cite: None,
        };
        self.envoyer(i, quoi).unwrap().unwrap()
    }

    fn agir(&mut self, i: usize, id: Id, acte: Acte) -> Result<(), Refus> {
        self.numero += 1;
        let demande = self.numero;
        let e = Evenement::Agir {
            demande,
            ik: G,
            id,
            acte,
        };
        self.dire(i, e);
        self.tels[i].reponses.remove(&demande).unwrap().map(|_| ())
    }

    fn voir(&mut self, i: usize, ids: &[Id]) {
        let ids = ids.to_vec();
        self.dire(i, Evenement::Vus { ik: G, ids });
    }

    fn avancer(&mut self, ms: u64) {
        self.t += ms;
        for i in 0..self.tels.len() {
            let l: Vec<_> = self.tels[i].m.attentes().map(|(ik, _)| ik).collect();
            for ik in l {
                self.dire(i, Evenement::Boite { ik, a_jour: true });
            }
            self.dire(i, Evenement::Heure);
        }
    }

    fn relancer(&mut self, i: usize) {
        let disque = std::mem::take(&mut self.tels[i].disque);
        self.tels[i] = ouvrir(&self.cx(), i, disque);
    }

    fn ligne(&self, i: usize, id: &Id) -> Option<&Ligne> {
        self.tels[i].m.fil(&G).find(|l| l.id == *id)
    }

    fn texte(&self, i: usize, id: &Id) -> Option<&str> {
        match &self.ligne(i, id)?.corps {
            Corps::Texte { x, .. } => Some(x),
            _ => None,
        }
    }

    fn reactions(&self, i: usize, id: &Id) -> Vec<(usize, &str)> {
        let l = &self.ligne(i, id).unwrap().reactions;
        let mut l: Vec<_> = l.iter().map(|(k, e)| (k[0] as usize - 1, &**e)).collect();
        l.sort();
        l
    }

    fn sondage(&self, i: usize, id: &Id) -> Option<&Sondage> {
        match &self.ligne(i, id)?.corps {
            Corps::Sondage(s) => Some(s),
            _ => None,
        }
    }
}

fn sondage(plusieurs: bool, cache: bool, duree_ms: u64) -> Neuf {
    Neuf::Sondage {
        question: x("Dimanche ?"),
        reponses: vec![x("Lac"), x("Ciné"), x("Rien")],
        plusieurs,
        cache,
        duree_ms,
    }
}

#[test]
fn chaque_message_a_son_auteur_meme_apres_relance() {
    let mut m = Monde::a(3);
    let id = m.ecrire(A, "salut");
    let r = Neuf::Texte {
        x: x("oui"),
        cite: Some(id),
    };
    let r = m.envoyer(C, r).unwrap().unwrap();
    for _ in 0..2 {
        assert_eq!(m.ligne(A, &id).unwrap().auteur, None);
        assert_eq!(m.ligne(B, &id).unwrap().auteur, Some(ik(A)));
        let l = m.ligne(B, &r).unwrap();
        assert_eq!(l.auteur, Some(ik(C)));
        assert!(matches!(&l.corps, Corps::Texte { cite: Some(c), .. } if *c == id));
        (0..3).for_each(|i| m.relancer(i));
    }
}

/// Une app modifiée ne change ni n'efface ce qu'un autre a écrit, ne remplace pas un message par un
/// autre du même numéro, et son « tout supprimer » n'emporte que les siens.
#[test]
fn un_membre_ne_touche_pas_aux_messages_des_autres() {
    let mut m = Monde::a(3);
    let id = m.ecrire(A, "à moi");
    let sien = m.ecrire(B, "à lui");
    m.hostile(
        B,
        [1; 16],
        Message::Modif {
            cible: id,
            x: "volé".into(),
        },
    );
    m.hostile(B, [2; 16], Message::Retrait { cible: id });
    m.hostile(B, id, Message::Texte { x: "faux".into() });
    m.hostile_conv(B, [3; 16], MessageConv::Nettoyage);
    assert_eq!(m.texte(C, &id), Some("à moi"));
    assert_eq!(m.texte(A, &id), Some("à moi"));
    assert_eq!(m.ligne(C, &id).unwrap().auteur, Some(ik(A)));
    assert!(m.ligne(C, &sien).is_none());
    assert_eq!(
        m.agir(C, id, Acte::Supprimer { pour_deux: true }),
        Err(Refus::Interdit)
    );
    // Reçu une seconde fois après avoir été supprimé : il ne revient pas.
    m.agir(A, id, Acte::Supprimer { pour_deux: true }).unwrap();
    assert!((0..3).all(|i| m.ligne(i, &id).is_none()));
    m.hostile(A, id, Message::Texte { x: "encore".into() });
    assert!(m.ligne(B, &id).is_none());
}

#[test]
fn modifier_tant_que_personne_n_a_vu() {
    let mut m = Monde::a(3);
    let id = m.ecrire(A, "un");
    m.agir(A, id, Acte::Modifier(x("deux"))).unwrap();
    assert!([B, C].iter().all(|i| m.texte(*i, &id) == Some("deux")));
    assert!(m.ligne(B, &id).unwrap().modifie);
    m.voir(B, &[id]);
    let r = m.agir(A, id, Acte::Modifier(x("trois")));
    assert_eq!(r, Err(Refus::Interdit));
    m.hostile(
        A,
        [1; 16],
        Message::Modif {
            cible: id,
            x: "trois".into(),
        },
    );
    assert_eq!(m.texte(B, &id), Some("deux"));
}

/// D42-206 : une réaction à soi, et celles que d'autres ont déjà posées.
#[test]
fn reactions_de_chacun() {
    let mut m = Monde::a(3);
    let id = m.ecrire(A, "bonjour");
    let r = |e: &str| Acte::Reagir(e.into());
    m.agir(B, id, r("👍")).unwrap();
    m.agir(B, id, r("🔥")).unwrap();
    m.agir(C, id, r("🔥")).unwrap();
    m.agir(C, id, r("😂")).unwrap();
    for i in 0..3 {
        let l = vec![(B, "🔥"), (C, "🔥"), (C, "😂")];
        assert_eq!(m.reactions(i, &id), l, "chez {i}");
    }
    m.agir(C, id, r("😂")).unwrap();
    (0..3).for_each(|i| m.relancer(i));
    for i in 0..3 {
        assert_eq!(m.reactions(i, &id), vec![(B, "🔥"), (C, "🔥")]);
    }
    // Rejouée : sans effet.
    for _ in 0..2 {
        let emoji = "🔥".to_owned();
        m.hostile(B, [4; 16], Message::Reaction { cible: id, emoji });
    }
    assert_eq!(m.reactions(A, &id), vec![(C, "🔥")]);
}

/// D42-207 : le minuteur part quand tous ont vu, chez tous.
#[test]
fn le_minuteur_part_quand_tous_ont_vu() {
    let mut m = Monde::a(3);
    let id = m.ecrire(A, "secret");
    m.voir(B, &[id]);
    assert_eq!(m.tels[A].m.vu_par(&G, &id), vec![ik(B)]);
    m.avancer(3 * HEURE);
    assert!((0..3).all(|i| m.ligne(i, &id).is_some()));
    m.relancer(A);
    m.voir(C, &[id]);
    m.avancer(HEURE - 1);
    assert!((0..3).all(|i| m.ligne(i, &id).is_some()));
    m.avancer(1);
    assert!((0..3).all(|i| m.ligne(i, &id).is_none()));
}

#[test]
fn jamais_vu_par_tous_s_efface_en_sept_jours() {
    let mut m = Monde::a(3);
    let id = m.ecrire(A, "secret");
    m.voir(B, &[id]);
    m.avancer(7 * JOUR - 1);
    assert!((0..3).all(|i| m.ligne(i, &id).is_some()));
    m.avancer(1);
    assert!((0..3).all(|i| m.ligne(i, &id).is_none()));
}

/// Le dernier vu vaut pour ce qui précède, de chaque auteur ; un accusé par auteur, pas par message.
#[test]
fn un_accuse_vaut_pour_ce_qui_precede() {
    let mut m = Monde::a(3);
    let l: Vec<Id> = (0..3).map(|n| m.ecrire(A, &n.to_string())).collect();
    let b = m.ecrire(B, "b");
    let apres = m.ecrire(A, "après");
    m.voir(C, &[b]);
    assert!(l.iter().all(|id| m.tels[A].m.vu_par(&G, id) == vec![ik(C)]));
    assert!(m.tels[A].m.vu_par(&G, &apres).is_empty());
    assert_eq!(m.tels[B].m.vu_par(&G, &b), vec![ik(C)]);
    assert!(m.ligne(C, &apres).unwrap().non_lu);
    assert!(!m.ligne(C, &l[0]).unwrap().non_lu);
}

#[test]
fn un_parti_ne_retient_plus_rien_un_nouveau_non_plus() {
    let mut m = Monde::a(3);
    let id = m.ecrire(A, "secret");
    m.voir(B, &[id]);
    m.membres(&[A, B]);
    m.avancer(HEURE);
    assert!(m.ligne(A, &id).is_none() && m.ligne(B, &id).is_none());
    // C revient après ce message : il ne l'a pas, il ne l'attend pas.
    let id = m.ecrire(A, "avant lui");
    m.membres(&[A, B, C]);
    m.voir(B, &[id]);
    assert!(m.tels[A].m.vu_par(&G, &id) == vec![ik(B)]);
    m.avancer(HEURE);
    assert!(m.ligne(A, &id).is_none() && m.ligne(B, &id).is_none());
    let id = m.ecrire(A, "avec lui");
    m.voir(B, &[id]);
    m.avancer(HEURE);
    assert!(m.ligne(A, &id).is_some());
}

/// Un message arrivé avant la liste des membres attend qu'on le lise.
#[test]
fn recu_avant_la_liste_des_membres() {
    let mut m = Monde::a(2);
    m.tels.push(ouvrir(&m.cx(), C, BTreeMap::new()));
    let id = m.ecrire(A, "bienvenue");
    m.membres(&[A, B, C]);
    m.avancer(3 * HEURE);
    assert_eq!(m.texte(C, &id), Some("bienvenue"));
    assert!(m.ligne(C, &id).unwrap().non_lu);
}

#[test]
fn vu_coupe_compte_sans_se_montrer() {
    let mut m = Monde::a(3);
    let id = m.ecrire(A, "secret");
    m.tels[B].m.masquer_vu(true);
    m.voir(B, &[id]);
    m.voir(C, &[id]);
    assert_eq!(m.tels[A].m.vu_par(&G, &id), vec![ik(C)]);
    m.avancer(HEURE);
    assert!(m.ligne(A, &id).is_none());
}

/// D42-151 : ses messages, réactions et votes ne se montrent pas ; ce qu'il a vu compte.
#[test]
fn un_membre_bloque_ne_se_voit_pas() {
    let mut m = Monde::a(3);
    m.bloques.push((A, B));
    let id = m.ecrire(A, "bonjour");
    let sien = m.ecrire(B, "coucou");
    m.agir(B, id, Acte::Reagir("👍".into())).unwrap();
    assert!(m.ligne(A, &sien).is_none());
    assert!(m.reactions(A, &id).is_empty());
    assert_eq!(m.reactions(C, &id).len(), 1);
    m.voir(B, &[id]);
    m.voir(C, &[id]);
    m.avancer(HEURE);
    assert!(m.ligne(A, &id).is_none());
}

/// Ce qu'un groupe ne sait pas encore faire est refusé ici, et ignoré s'il arrive quand même.
#[test]
fn ce_qu_un_groupe_ne_fait_pas() {
    let mut m = Monde::a(3);
    let id = m.ecrire(A, "x");
    assert_eq!(
        m.envoyer(A, Neuf::Question(x("Qui es-tu ?"))),
        Err(Refus::Interdit)
    );
    assert_eq!(m.agir(B, id, Acte::Voter(vec![0])), Err(Refus::Interdit));
    m.hostile_conv(B, [1; 16], MessageConv::Question { x: "Qui ?".into() });
    m.hostile_conv(B, [3; 16], MessageConv::Adieu);
    let invitation = MessageConv::Groupe {
        s_conv: Graine::new([5; 32]),
        acces: Graine::new([6; 32]),
        nom: "Autre".into(),
    };
    m.hostile_conv(B, [4; 16], invitation);
    assert_eq!(m.tels[C].m.fil(&G).count(), 1);
    m.hostile_conv(B, [5; 16], MessageConv::Capture(Capture::Ordinaire));
    let l = m.ligne(C, &[5; 16]).unwrap();
    assert_eq!(l.auteur, Some(ik(B)));
    // À deux, ni sondage ni vote.
    let e = Evenement::Envoyer {
        demande: 900,
        ik: ik(B),
        quoi: sondage(false, false, JOUR),
        minuteur: UNE_HEURE,
    };
    m.dire(A, e);
    assert_eq!(m.tels[A].reponses[&900], Err(Refus::Interdit));
}

/// Chacun épingle un message, 24 h ; les autres voient la dernière épingle posée, que seul son auteur retire.
#[test]
fn epingles() {
    let mut m = Monde::a(3);
    let (un, deux) = (m.ecrire(A, "un"), m.ecrire(A, "deux"));
    let vue = |m: &Monde, i: usize| m.tels[i].m.epingle_autre(&G).map(|l| l.id);
    let mienne = |m: &Monde, i: usize| m.tels[i].m.epingle(&G).map(|l| l.id);
    m.agir(
        B,
        un,
        Acte::Epingler(Some(Zeroizing::new("Alice".to_owned()))),
    )
    .unwrap();
    assert_eq!((mienne(&m, B), vue(&m, B)), (Some(un), None));
    assert_eq!((vue(&m, A), vue(&m, C)), (Some(un), Some(un)));
    // C ne retire pas celle de B, avec une app modifiée non plus.
    let pose = false;
    m.hostile_conv(C, [1; 16], MessageConv::Epingle { cible: un, pose });
    assert_eq!(vue(&m, A), Some(un));
    (0..3).for_each(|i| m.relancer(i));
    m.agir(
        C,
        deux,
        Acte::Epingler(Some(Zeroizing::new("Alice".to_owned()))),
    )
    .unwrap();
    assert_eq!((vue(&m, A), vue(&m, B)), (Some(deux), Some(deux)));
    m.agir(B, un, Acte::Epingler(None)).unwrap();
    assert_eq!((mienne(&m, B), vue(&m, A)), (None, Some(deux)));
    m.agir(C, deux, Acte::Epingler(None)).unwrap();
    assert_eq!((vue(&m, A), vue(&m, B)), (None, None));
    m.agir(
        B,
        un,
        Acte::Epingler(Some(Zeroizing::new("Alice".to_owned()))),
    )
    .unwrap();
    m.avancer(JOUR);
    assert_eq!((mienne(&m, B), vue(&m, A)), (None, None));
    // À la fin il entre dans les notes de B seul, avec son auteur.
    let notes = |m: &Monde, i: usize| m.tels[i].m.fil(&NOTES).cloned().collect::<Vec<_>>();
    let l = notes(&m, B);
    assert_eq!((l.len(), l[0].id, l[0].auteur), (1, un, Some(ik(A))));
    assert_eq!(l[0].note.as_ref().unwrap().origine, G);
    assert!(notes(&m, A).is_empty() && notes(&m, C).is_empty());
    m.bloques.push((A, B));
    m.agir(
        B,
        un,
        Acte::Epingler(Some(Zeroizing::new("Alice".to_owned()))),
    )
    .unwrap();
    assert_eq!((vue(&m, A), vue(&m, C)), (None, Some(un)));
}

/// Épingler le message d'un autre ne le retire à personne : il reprend son heure. Posée par son auteur,
/// l'épingle l'emporte chez tous.
#[test]
fn epingle_d_un_autre_ne_retire_rien() {
    let mut m = Monde::a(3);
    let epingler = || Acte::Epingler(Some(Zeroizing::new("Alice".to_owned())));
    let la = |m: &Monde, id: &Id| [A, B, C].map(|i| m.ligne(i, id).is_some());
    let notes = |m: &Monde, i: usize| m.tels[i].m.fil(&NOTES).count();
    // Pas encore vu de tous à la fin de l'épingle : il reste à tous.
    let un = m.ecrire(A, "un");
    m.agir(B, un, epingler()).unwrap();
    m.voir(B, &[un]);
    m.avancer(JOUR);
    assert_eq!((la(&m, &un), notes(&m, B)), ([true; 3], 1));
    // Une app modifiée qui dit l'épingler encore, ou pour lui, n'y change rien.
    m.hostile_conv(
        C,
        [1; 16],
        MessageConv::Epingle {
            cible: un,
            pose: true,
        },
    );
    m.avancer(JOUR);
    assert_eq!(la(&m, &un), [true; 3]);
    // Vu de tous : tenu jusqu'à la fin de l'épingle, puis son heure, déjà passée.
    let deux = m.ecrire(A, "deux");
    m.agir(B, deux, epingler()).unwrap();
    m.voir(B, &[deux]);
    m.voir(C, &[deux]);
    m.avancer(JOUR - HEURE);
    assert_eq!(la(&m, &deux), [true; 3]);
    m.avancer(HEURE);
    assert_eq!((la(&m, &deux), notes(&m, B)), ([false; 3], 2));
    // Sept jours choisis : l'épingle d'un autre ne l'abrège pas, celle de son auteur si.
    let quoi = || Neuf::Texte {
        x: Zeroizing::new("long".to_owned()),
        cite: None,
    };
    for (i, reste) in [(B, [true; 3]), (A, [false; 3])] {
        let id = m.envoyer_pour(A, quoi(), SEPT_JOURS).unwrap().unwrap();
        m.voir(B, &[id]);
        m.voir(C, &[id]);
        m.agir(i, id, epingler()).unwrap();
        (0..3).for_each(|i| m.relancer(i));
        m.avancer(JOUR);
        assert_eq!(la(&m, &id), reste);
    }
    assert_eq!([A, B, C].map(|i| notes(&m, i)), [1, 3, 0]);
}

#[test]
fn sondage_une_reponse_visible() {
    let mut m = Monde::a(3);
    let id = m.envoyer(A, sondage(false, false, JOUR)).unwrap().unwrap();
    m.agir(B, id, Acte::Voter(vec![0])).unwrap();
    m.agir(B, id, Acte::Voter(vec![1])).unwrap();
    m.agir(C, id, Acte::Voter(vec![1])).unwrap();
    m.agir(A, id, Acte::Voter(vec![2])).unwrap();
    m.agir(A, id, Acte::Voter(vec![])).unwrap();
    assert_eq!(m.agir(A, id, Acte::Voter(vec![0, 1])), Err(Refus::Interdit));
    assert_eq!(m.agir(A, id, Acte::Voter(vec![3])), Err(Refus::Interdit));
    // Une app modifiée : deux réponses, ou une qui n'existe pas.
    for choix in [vec![0, 1], vec![5]] {
        let id_vote = [choix[0] + 1; 16];
        m.hostile_conv(B, id_vote, MessageConv::Vote { cible: id, choix });
    }
    (0..3).for_each(|i| m.relancer(i));
    let t = T0 + m.t;
    for i in 0..3 {
        let s = m.sondage(i, &id).unwrap();
        assert_eq!(s.resultats(t), Some(vec![0, 2, 0]), "chez {i}");
        assert_eq!(s.votants(), 2);
        assert_eq!(s.choix(&ik(B)), vec![1]);
    }
}

/// Affiché jusqu'à la fin même si tous l'ont vu ; ensuite le minuteur part quand tous ont vu le
/// résultat, 7 jours après la fin au plus.
#[test]
fn sondage_reste_jusqu_a_la_fin() {
    let mut m = Monde::a(3);
    let id = m.envoyer(A, sondage(true, true, JOUR)).unwrap().unwrap();
    m.agir(B, id, Acte::Voter(vec![0, 2])).unwrap();
    m.voir(B, &[id]);
    m.voir(C, &[id]);
    m.avancer(JOUR - 1);
    let s = m.sondage(C, &id).unwrap();
    assert_eq!((s.resultats(T0 + m.t), s.votants()), (None, 1));
    m.avancer(1);
    let s = m.sondage(C, &id).unwrap();
    assert_eq!(s.resultats(T0 + m.t), Some(vec![1, 0, 1]));
    assert_eq!(m.agir(C, id, Acte::Voter(vec![0])), Err(Refus::Interdit));
    m.voir(B, &[id]);
    m.voir(C, &[id]);
    m.avancer(2 * HEURE);
    assert!((0..3).all(|i| m.sondage(i, &id).is_some()));
    m.voir(A, &[id]);
    m.avancer(HEURE);
    assert!((0..3).all(|i| m.sondage(i, &id).is_none()));

    let id = m.envoyer(A, sondage(true, true, JOUR)).unwrap().unwrap();
    m.avancer(8 * JOUR - 1);
    assert!((0..3).all(|i| m.sondage(i, &id).is_some()));
    m.avancer(1);
    assert!((0..3).all(|i| m.sondage(i, &id).is_none()));
}

/// Un vote écrit avant la fin compte même livré après ; écrit après, non.
#[test]
fn vote_tardif() {
    let mut m = Monde::a(3);
    let id = m.envoyer(A, sondage(false, false, HEURE)).unwrap().unwrap();
    m.avancer(2 * HEURE);
    let vote = |heure_ms, id_vote| EnveloppeConv {
        id: id_vote,
        heure_ms,
        regle: Regle::UneHeure,
        message: MessageConv::Vote {
            cible: id,
            choix: vec![0],
        },
    };
    for (de, e) in [
        (B, vote(T0 + HEURE - 1, [1; 16])),
        (C, vote(T0 + HEURE, [2; 16])),
    ] {
        m.livrer(de, &encoder_conv(&e).unwrap(), SEPT_JOURS);
        m.dire(de, Evenement::Heure);
    }
    let s = m.sondage(A, &id).unwrap();
    assert_eq!(s.choix(&ik(B)), vec![0]);
    assert!(s.choix(&ik(C)).is_empty());
}

/// À deux, une invitation est une ligne du fil, gardée avec son secret.
#[test]
fn invitation_dans_la_discussion_a_deux() {
    let mut m = Monde::a(2);
    let e = EnveloppeConv {
        id: [1; 16],
        heure_ms: T0,
        regle: Regle::UneHeure,
        message: MessageConv::Groupe {
            s_conv: Graine::new([5; 32]),
            acces: Graine::new([6; 32]),
            nom: "Vacances".into(),
        },
    };
    let e = Evenement::Recu {
        remise: 1,
        ik: ik(A),
        auteur: None,
        donnees: encoder_conv(&e).unwrap(),
        minuteur: UNE_HEURE,
        telephone: None,
        preuve: None,
    };
    m.dire(B, e);
    m.relancer(B);
    let l = m.tels[B].m.fil(&ik(A)).next().unwrap();
    let Corps::Invitation { nom, quoi } = &l.corps else {
        panic!("pas une invitation");
    };
    let Invite::Recue { s_conv, acces } = quoi else {
        panic!("pas une invitation");
    };
    assert_eq!((s_conv.as_bytes(), nom.as_str()), (&[5; 32], "Vacances"));
    assert_eq!(acces.as_bytes(), &[6; 32]);
    assert!(l.non_lu);
}
