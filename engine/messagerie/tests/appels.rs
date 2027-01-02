//! Appels à deux : plusieurs appareils reliés par de fausses conversations (un message d'appel n'arrive qu'à un
//! contact), faux relais, faux micro et faux WebRTC, horloge simulée.
use shhdrop_messagerie::Relais;
use shhdrop_messagerie::appels::{
    ABSENT_MS, APPEL_DUREE_S, Action, Appels, Autre, BAIL_MS, BAIL_REDIT_MS, Candidat, Copie,
    Description, ENTREE_MS, Enregistre, Erreur, Etat, EtatLien, Evenement, Fin, Issue, Lien,
    MORCEAU, PRESENCE_MS, PRESENCE_PERDUE_MS, Paire, Qui, SEUL_MS, SONNERIE_MS, Son, Vue,
    description_saine, filtrer_sdp,
};
use shhdrop_messagerie::contrats::{self, Micro};
use shhdrop_messagerie::conversations::Cx;
use shhdrop_salon::{Enregistrement, Message, SorteSignal};
use std::collections::{BTreeSet, VecDeque};

const HOTE: &str = "candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host";
const RELAIS: &str = "candidate:2 1 udp 41885439 203.0.113.9 49152 typ relay raddr 0.0.0.0 rport 0";
/// Le même tel que le donne WebRTC : `raddr` porte notre adresse IP publique.
const RELAIS_BRUT: &str =
    "candidate:2 1 udp 41885439 203.0.113.9 49152 typ relay raddr 198.51.100.77 rport 61234";
/// Reprise rapide d'une connexion ratée.
const REPRISE_MS: u64 = 2_000;
const A: usize = 0;
const B: usize = 1;
const C: usize = 2;

fn qui(i: usize) -> Qui {
    let ik = { [i as u8 + 1; 32] };
    Qui { identite: None, ik }
}

fn relais(ttl_s: u64) -> Relais {
    Relais {
        urls: vec!["turn:relais.example:3478".into()],
        username: "1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".into(),
        credential: "bbbbbbbbbbbbbbbbbbbbbbbbbbb=".into(),
        ttl_s,
        gratuit: false,
        attente_s: 0,
    }
}

/// Un SDP plus long qu'un morceau, avec un candidat d'hôte et l'adresse publique.
fn sdp(role: &str) -> String {
    let mut l = vec![
        "v=0".to_owned(),
        format!("a=setup:{role}"),
        format!("a=fingerprint:sha-256 {}", ["AB"; 32].join(":")),
        "m=audio 9 UDP/TLS/RTP/SAVPF 111".to_owned(),
        "a=rtpmap:111 opus/48000/2".to_owned(),
        "a=fmtp:111 minptime=10;useinbandfec=1".to_owned(),
        format!("a={HOTE}"),
        format!("a={RELAIS_BRUT}"),
        "m=video 9 UDP/TLS/RTP/SAVPF 96".to_owned(),
    ];
    for i in 0.. {
        if l.join("\r\n").len() >= MORCEAU + 500 {
            break;
        }
        l.push(format!("a=rtpmap:{i} codec/90000"));
    }
    l.join("\r\n") + "\r\n"
}

/// La plus courte description acceptée : un son, une image, une empreinte.
fn courte(empreinte: &str) -> String {
    format!(
        "cle:{}\r\nv=0\r\na=fingerprint:sha-256 {}\r\n{SON}{IMAGE}",
        "ab".repeat(32),
        [empreinte; 32].join(":")
    )
}
const SON: &str = "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\n";
const IMAGE: &str = "m=video 9 UDP/TLS/RTP/SAVPF 96\r\n";

fn candidat(c: &str) -> Candidat {
    Candidat {
        candidat: c.to_owned(),
        mid: Some("0".into()),
        ligne: Some(0),
    }
}

/// Fausse connexion WebRTC d'un appareil.
struct Pc {
    n: u64,
    essai: u64,
    relais: Relais,
    direct: bool,
    offre: bool,
    /// Clés du son et de l'image : la nôtre, celle de l'autre.
    cle: [u8; 32],
    cle_autre: Option<[u8; 32]>,
    distante: Option<(Description, String)>,
    candidats: Vec<String>,
    fermee: bool,
}

struct Bout {
    m: Appels,
    reveil: Option<u64>,
    /// Micros demandés (entrée, vidéo), ouverts, arrêtés.
    medias: Vec<(u64, bool)>,
    ouverts: Vec<u64>,
    laches: Vec<u64>,
    pcs: Vec<Pc>,
    sons: Vec<Option<Son>>,
    manques: Vec<(Qui, bool)>,
    changes: usize,
    reveils: usize,
    appeles: Vec<Result<(), Erreur>>,
    /// Micro accordé ; relais disponible ; « Masquer mon adresse IP ».
    micro: bool,
    relais: bool,
    masquer: bool,
    /// La conversation ne peut rien envoyer pour l'instant (`PasMaintenant`).
    occupe: bool,
    /// Ses messages se perdent en route.
    muet: bool,
    /// Prochain message de chacune de ces sortes : perdu en route.
    perdre: Vec<&'static str>,
    /// Le micro met du temps à s'ouvrir : réponses gardées.
    micro_lent: bool,
    en_attente: Vec<(u64, bool)>,
    /// La connexion ne rend ni description ni candidat.
    webrtc_muet: bool,
    /// Les messages partent sans réponse de la conversation : numéros gardés.
    tenir: bool,
    tenus: Vec<u64>,
    /// Bail du micro et de la caméra.
    bail: Option<u64>,
    copies: Vec<Copie>,
}

struct Monde {
    t: u64,
    ttl_s: u64,
    bouts: Vec<Bout>,
    /// Contacts : paires d'appareils.
    liens: BTreeSet<(usize, usize)>,
    /// Messages partis : de qui, pour qui, lequel.
    envoyes: Vec<(usize, usize, Message)>,
    demande: u64,
}

impl Monde {
    /// `n` appareils ; le deuxième est le contact de tous les autres.
    fn nouveau(n: usize) -> Self {
        let bout = |i| Bout {
            m: Appels::ouvrir(qui(i).ik),
            reveil: None,
            medias: Vec::new(),
            ouverts: Vec::new(),
            laches: Vec::new(),
            pcs: Vec::new(),
            sons: Vec::new(),
            manques: Vec::new(),
            changes: 0,
            reveils: 0,
            appeles: Vec::new(),
            micro: true,
            relais: true,
            masquer: false,
            occupe: false,
            muet: false,
            perdre: Vec::new(),
            micro_lent: false,
            en_attente: Vec::new(),
            webrtc_muet: false,
            tenir: false,
            tenus: Vec::new(),
            bail: None,
            copies: vec![],
        };
        Self {
            t: 1000,
            ttl_s: 3600,
            bouts: (0..n).map(bout).collect(),
            liens: (0..n)
                .filter(|i| *i != B)
                .map(|i| (i.min(B), i.max(B)))
                .collect(),
            envoyes: Vec::new(),
            demande: 0,
        }
    }

    fn numero(&self, de: &Qui) -> usize {
        (0..self.bouts.len()).find(|i| qui(*i) == *de).unwrap()
    }

    /// Donne l'événement, fait les actions, jusqu'à ce que plus rien ne bouge.
    fn ev(&mut self, i: usize, e: Evenement) {
        let mut file = VecDeque::from([(i, e)]);
        while let Some((i, e)) = file.pop_front() {
            let cx = Cx {
                t: self.t,
                maintenant: 0,
                alea: 0,
            };
            for a in self.bouts[i].m.traiter(&cx, e) {
                self.faire(i, a, &mut file);
            }
            self.verifier_permis(i);
        }
    }

    /// Micro permis : dans un appel ou à l'entrée, et seulement là.
    fn verifier_permis(&self, i: usize) {
        let b = &self.bouts[i];
        assert_eq!(contrats::appels(&b.m, self.t), []);
        assert_eq!(b.bail.is_some(), b.m.permis().micro != Micro::Ferme);
        assert!(
            b.bail.is_none_or(|a| a > self.t),
            "bail échu en plein appel"
        );
    }

    fn faire(&mut self, i: usize, a: Action, file: &mut VecDeque<(usize, Evenement)>) {
        let ttl_s = self.ttl_s;
        let b = &mut self.bouts[i];
        match a {
            Action::Appele { resultat, .. } => b.appeles.push(resultat),
            Action::Relais { essai, .. } => {
                let relais = b.relais.then(|| relais(ttl_s));
                file.push_back((i, Evenement::Relais { essai, relais }));
            }
            Action::Media { essai, video, .. } => {
                assert!(b.bail.is_some(), "micro demandé sans permission");
                b.medias.push((essai, video));
                if b.micro_lent {
                    return b.en_attente.push((essai, video));
                }
                let camera = b.micro.then_some(video);
                b.ouverts.extend(camera.map(|_| essai));
                file.push_back((i, Evenement::Media { essai, camera }));
            }
            Action::Lacher { essai } => {
                assert!(b.ouverts.contains(&essai), "micro arrêté jamais ouvert");
                assert!(!b.laches.contains(&essai), "micro arrêté deux fois");
                b.laches.push(essai);
            }
            Action::Signaler {
                n,
                qui: pour,
                message,
            } => {
                if b.tenir {
                    return b.tenus.push(n);
                }
                let ok = !b.occupe;
                file.push_back((i, Evenement::Signale { n, ok }));
                if !ok {
                    return;
                }
                let cible = b.perdre.iter().position(|s| *s == sorte(&message));
                let perdu = cible.map(|k| b.perdre.remove(k)).is_some() || b.muet;
                let j = self.numero(&pour);
                self.envoyes.push((i, j, (*message).clone()));
                if !perdu && self.liens.contains(&(i.min(j), i.max(j))) {
                    file.push_back((
                        j,
                        Evenement::Recu {
                            qui: qui(i),
                            message,
                        },
                    ));
                }
            }
            Action::Paire {
                qui: avec,
                paire,
                quoi,
            } => {
                let muet = b.webrtc_muet;
                let mut rendre = |sorte, role| {
                    if muet {
                        return;
                    }
                    let sdp = sdp(role);
                    file.push_back((
                        i,
                        Evenement::Decrit {
                            qui: avec,
                            paire,
                            sorte,
                            sdp,
                        },
                    ));
                    for c in [HOTE, RELAIS_BRUT] {
                        let candidat = candidat(c);
                        file.push_back((
                            i,
                            Evenement::Candidat {
                                qui: avec,
                                paire,
                                candidat,
                            },
                        ));
                    }
                };
                match quoi {
                    Paire::Ouvrir {
                        essai,
                        relais,
                        direct,
                        offre,
                        cle,
                    } => {
                        assert!(b.ouverts.contains(&essai) && !b.laches.contains(&essai));
                        b.pcs.push(Pc {
                            n: paire,
                            essai,
                            relais,
                            direct,
                            offre,
                            cle: *cle,
                            cle_autre: None,
                            distante: None,
                            candidats: Vec::new(),
                            fermee: false,
                        });
                        if offre {
                            rendre(Description::Offre, "actpass");
                        }
                    }
                    q => {
                        let pc = b.pcs.iter_mut().find(|p| p.n == paire).unwrap();
                        assert!(!pc.fermee, "action pour une connexion fermée");
                        match q {
                            Paire::Distante { sorte, sdp, cle } => {
                                pc.cle_autre = Some(*cle);
                                assert!(pc.distante.is_none());
                                assert_eq!(pc.offre, sorte == Description::Reponse);
                                pc.distante = Some((sorte, sdp));
                                if sorte == Description::Offre {
                                    rendre(Description::Reponse, "active");
                                }
                            }
                            Paire::Candidat(c) => {
                                assert!(pc.distante.is_some(), "candidat avant la description");
                                pc.candidats.push(c.candidat);
                            }
                            Paire::Fermer => pc.fermee = true,
                            Paire::Ouvrir { .. } => unreachable!(),
                        }
                    }
                }
            }
            Action::Son(s) => b.sons.push(s),
            Action::Permis { jusqu_a } => {
                assert!(jusqu_a.map_or(b.bail.is_some(), |a| a == self.t + BAIL_MS));
                b.bail = jusqu_a;
            }
            Action::Copier { essai, quoi } => {
                assert!(b.ouverts.contains(&essai) && !b.laches.contains(&essai));
                b.copies.push(quoi);
            }
            Action::Manque { qui, video } => b.manques.push((qui, video)),
            Action::Change { .. } => b.changes += 1,
            Action::Reveiller { a } => {
                b.reveil = Some(a);
                b.reveils += 1;
            }
        }
    }

    /// Le temps passe : chaque réveil échu sonne, dans l'ordre.
    fn avancer(&mut self, ms: u64) {
        let fin = self.t + ms;
        for _ in 0..100_000 {
            let echu = |b: &Bout| b.reveil.filter(|a| *a <= fin);
            let Some((a, i)) = (0..self.bouts.len())
                .filter_map(|i| echu(&self.bouts[i]).map(|a| (a, i)))
                .min()
            else {
                self.t = fin;
                return;
            };
            self.t = self.t.max(a);
            self.bouts[i].reveil = None;
            self.ev(i, Evenement::Heure);
        }
        panic!("réveils sans fin");
    }

    fn appeler(&mut self, i: usize, j: usize, video: bool) -> Result<(), Erreur> {
        self.demande += 1;
        let e = Evenement::Appeler {
            demande: self.demande,
            qui: qui(j),
            video,
            direct: !self.bouts[i].masquer,
        };
        self.ev(i, e);
        self.bouts[i].appeles.pop().expect("appel sans réponse")
    }

    fn decrocher(&mut self, i: usize, j: usize) {
        let direct = !self.bouts[i].masquer;
        self.ev(
            i,
            Evenement::Decrocher {
                qui: qui(j),
                video: true,
                direct,
            },
        );
    }

    fn raccrocher(&mut self, i: usize, j: usize) {
        self.ev(i, Evenement::Raccrocher { qui: qui(j) });
    }

    /// A appelle B, qui décroche.
    fn a_deux(&mut self) {
        assert_eq!(self.appeler(A, B, false), Ok(()));
        self.decrocher(B, A);
        assert_eq!([self.etat(A, B), self.etat(B, A)], [Etat::Dans; 2]);
    }

    /// Les deux connexions établies.
    fn lier(&mut self) {
        self.lien(A, B, EtatLien::Lie);
        self.lien(B, A, EtatLien::Lie);
    }

    fn vue(&self, i: usize, j: usize) -> Vue {
        // Rien à montrer : la machine ne garde rien.
        let rien = Vue {
            etat: Etat::Aucun,
            sonnerie: None,
            autre: None,
            appele: false,
            issue: None,
            erreur: None,
            debut: None,
            fin_seul: None,
            fin_proche: false,
            micro: true,
            camera: false,
            enregistre: None,
        };
        self.bouts[i].m.de(&qui(j), self.t).unwrap_or(rien)
    }

    fn etat(&self, i: usize, j: usize) -> Etat {
        self.vue(i, j).etat
    }

    fn son(&self, i: usize) -> Option<Son> {
        let son = self.bouts[i].sons.last().copied().flatten();
        son.filter(|s| matches!(s, Son::Retour | Son::Sonnerie))
    }

    /// Dernière connexion de l'appareil.
    fn pc(&self, i: usize) -> &Pc {
        self.bouts[i].pcs.last().expect("aucune connexion")
    }

    fn lien(&mut self, i: usize, j: usize, etat: EtatLien) {
        let paire = self.pc(i).n;
        self.ev(
            i,
            Evenement::Lien {
                qui: qui(j),
                paire,
                etat,
            },
        );
    }

    /// Sortes des messages partis de `i` depuis le rang `depuis`.
    fn sortes(&self, i: usize, depuis: usize) -> Vec<&'static str> {
        let de = self.envoyes[depuis..].iter().filter(|e| e.0 == i);
        de.map(|e| sorte(&e.2)).collect()
    }

    /// Tout micro ouvert par `i` est arrêté.
    fn eteint(&self, i: usize) -> bool {
        let b = &self.bouts[i];
        b.ouverts.iter().all(|e| b.laches.contains(e))
    }

    /// Message forgé de `i`, remis à `j`.
    fn forger(&mut self, i: usize, j: usize, m: Message) {
        let message = Box::new(m);
        self.ev(
            j,
            Evenement::Recu {
                qui: qui(i),
                message,
            },
        );
    }

    /// Identifiant de l'appel de `i`, lu dans sa dernière présence.
    fn id(&self, i: usize) -> [u8; 16] {
        let presences = self.envoyes.iter().rev().filter(|e| e.0 == i);
        let mut ids = presences.filter_map(|e| match e.2 {
            Message::AppelPresent { appel, .. } => Some(appel),
            _ => None,
        });
        ids.next().expect("aucune présence")
    }
}

fn sorte(m: &Message) -> &'static str {
    match m {
        Message::AppelPresent { .. } => "present",
        Message::AppelFin { .. } => "fin",
        Message::AppelSonne { .. } => "sonne",
        Message::AppelRefus { .. } => "refus",
        Message::AppelSignal { sorte, .. } => match sorte {
            SorteSignal::Offre => "offre",
            SorteSignal::Reponse => "reponse",
            SorteSignal::Glace => "glace",
        },
        _ => "autre",
    }
}

/// Texte de tous les signaux partis.
fn signaux(m: &Monde) -> String {
    let x = m.envoyes.iter().filter_map(|e| match &e.2 {
        Message::AppelSignal { x, .. } => Some(x.as_str()),
        _ => None,
    });
    x.collect()
}

// ------------------------------------------------------------ appels.test.ts

#[test]
fn sonne_est_decroche_connecte_en_direct_raccroche() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, true), Ok(()));
    assert_eq!(m.sortes(A, 0), ["present", "sonne"]);
    assert_eq!(m.bouts[A].medias, [(1, true)]);
    let b = m.vue(B, A);
    assert_eq!((b.etat, b.sonnerie), (Etat::SansNous, Some(true)));
    assert_eq!(
        [m.son(A), m.son(B)],
        [Some(Son::Retour), Some(Son::Sonnerie)]
    );
    let a = m.vue(A, B);
    assert_eq!(
        (a.etat, a.appele, a.debut, a.camera),
        (Etat::Dans, true, None, true)
    );
    assert!(m.bouts[A].pcs.is_empty() && m.bouts[B].medias.is_empty());

    m.avancer(3000);
    m.decrocher(B, A);
    for (i, j) in [(A, B), (B, A)] {
        let v = m.vue(i, j);
        assert_eq!((v.etat, v.sonnerie, v.appele), (Etat::Dans, None, false));
        assert_eq!(
            (v.debut, v.camera, v.issue, v.erreur),
            (Some(4000), true, None, None)
        );
        let autre = Autre {
            video: true,
            muet: false,
            masque: false,
            lien: Lien::Connexion,
        };
        assert_eq!(v.autre, Some(autre));
        assert_eq!(m.son(i), None);
        assert_eq!(m.bouts[i].pcs.len(), 1);
        let pc = m.pc(i);
        assert!(pc.direct && pc.relais == relais(3600));
        assert_eq!(pc.offre, i == A, "la plus petite clé propose");
        assert_eq!(pc.essai, m.bouts[i].medias[0].0);
        // Adresses directes échangées, relais en secours ; l'adresse publique jamais.
        assert_eq!(pc.candidats, [HOTE, RELAIS]);
        let (_, recue) = pc.distante.as_ref().unwrap();
        assert!(recue.contains(HOTE) && recue.contains("a=fingerprint:sha-256 AB:AB:"));
    }
    assert!(!signaux(&m).contains("198.51.100.77"));
    assert_eq!(m.bouts[B].medias, [(1, true)]);
    m.lien(A, B, EtatLien::Lie);
    assert_eq!(m.vue(A, B).autre.unwrap().lien, Lien::Lie);

    let avant = m.envoyes.len();
    m.raccrocher(A, B);
    assert_eq!(m.sortes(A, avant), ["fin"]);
    for (i, j) in [(A, B), (B, A)] {
        let v = m.vue(i, j);
        assert_eq!((v.etat, v.autre, v.debut), (Etat::Aucun, None, None));
        assert!(m.pc(i).fermee && m.eteint(i));
    }
    assert!(m.bouts[A].manques.is_empty() && m.bouts[B].manques.is_empty());
    m.avancer(120_000);
    assert_eq!(m.envoyes.len(), avant + 1, "une seule fin, puis plus rien");
    assert_eq!(
        (m.bouts[A].reveil, m.bouts[B].reveil),
        (None, None),
        "plus aucun réveil"
    );
}

#[test]
fn masquer_mon_adresse_ip_chez_l_un_l_autre_le_voit_relais_des_deux_cotes_aucune_adresse_directe_envoyee()
 {
    for masque in [A, B] {
        let mut m = Monde::nouveau(2);
        m.bouts[masque].masquer = true;
        m.a_deux();
        let vus = [
            m.vue(B, A).autre.unwrap().masque,
            m.vue(A, B).autre.unwrap().masque,
        ];
        assert_eq!(vus, [masque == A, masque == B]);
        for i in [A, B] {
            assert!(!m.pc(i).direct);
            assert_eq!(m.pc(i).candidats, [RELAIS]);
            assert!(!m.pc(i).distante.as_ref().unwrap().1.contains("typ host"));
        }
        let s = signaux(&m);
        assert!(s.contains("typ relay") && !s.contains("typ host") && !s.contains("198.51.100.77"));
    }
}

#[test]
fn refuse_l_appelant_le_voit_et_son_appel_s_arrete_plus_rien_ne_sonne_aucun_appel_manque() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.ev(B, Evenement::Refuser { qui: qui(A) });
    let a = m.vue(A, B);
    assert_eq!(
        (a.etat, a.issue, a.appele),
        (Etat::Aucun, Some(Issue::Refus), false)
    );
    assert!(m.eteint(A) && m.bouts[A].pcs.is_empty());
    assert_eq!([m.son(A), m.son(B)], [None, None]);
    assert_eq!(m.vue(B, A).etat, Etat::Aucun);
    assert!(m.bouts[B].manques.is_empty() && m.bouts[B].medias.is_empty());
    assert_eq!(
        (m.sortes(B, 0), m.sortes(A, 0)),
        (vec!["refus"], vec!["present", "sonne"])
    );
    // Rappeler efface l'issue.
    assert_eq!(m.appeler(A, B, false), Ok(()));
    assert_eq!(m.vue(A, B).issue, None);
}

#[test]
fn l_appelant_raccroche_avant_la_reponse_un_appel_manque() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, true), Ok(()));
    m.raccrocher(A, B);
    assert_eq!(m.bouts[B].manques, [(qui(A), true)]);
    let b = m.vue(B, A);
    assert_eq!((m.son(B), b.etat, b.sonnerie), (None, Etat::Aucun, None));
    assert_eq!(m.vue(A, B).issue, None);
    // Décrocher trop tard : rien.
    m.decrocher(B, A);
    assert!(m.bouts[B].medias.is_empty());
}

#[test]
fn un_autre_contact_appelle_pendant_un_appel_occupe_pour_lui_un_appel_manque_pour_nous_l_appel_en_cours_continue()
 {
    let mut m = Monde::nouveau(3);
    m.a_deux();
    let sons = m.bouts[B].sons.len();
    assert_eq!(m.appeler(C, B, false), Ok(()));
    let c = m.vue(C, B);
    assert_eq!((c.etat, c.issue), (Etat::Aucun, Some(Issue::Occupe)));
    assert!(m.eteint(C));
    assert_eq!(m.bouts[B].manques, [(qui(C), false)]);
    assert_eq!(m.bouts[B].sons.len(), sons);
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Dans; 2]);
    assert_eq!(m.vue(B, C).etat, Etat::Aucun);
    assert_eq!(m.appeler(B, C, false), Err(Erreur::EnCours));
    assert!(m.bouts[B].medias.len() == 1);
}

#[test]
fn un_autre_contact_appelle_pendant_que_ca_sonne_occupe_et_l_appeler_refuse_l_appel_qui_sonne() {
    let mut m = Monde::nouveau(3);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    assert_eq!(m.appeler(C, B, true), Ok(()));
    assert_eq!(m.vue(C, B).issue, Some(Issue::Occupe));
    assert_eq!(m.bouts[B].manques, [(qui(C), true)]);
    assert_eq!(m.vue(B, A).sonnerie, Some(false));
    assert_eq!(m.appeler(B, C, false), Ok(()));
    assert_eq!(m.vue(B, A).sonnerie, None);
    assert_eq!(m.vue(A, B).issue, Some(Issue::Refus));
    assert_eq!(m.vue(C, B).sonnerie, Some(false));
}

#[test]
fn serveur_sans_relais_d_appel_l_appel_echoue_proprement_micro_jamais_demande() {
    let mut m = Monde::nouveau(2);
    m.bouts[A].relais = false;
    assert_eq!(m.appeler(A, B, false), Ok(()));
    let a = m.vue(A, B);
    assert_eq!((a.etat, a.erreur), (Etat::Aucun, Some(Fin::Relais)));
    assert!(m.bouts[A].medias.is_empty() && m.envoyes.is_empty());
    m.avancer(ENTREE_MS);
    assert_eq!(m.bouts[A].reveil, None);
    // Le relais revenu, l'erreur s'efface.
    m.bouts[A].relais = true;
    assert_eq!(m.appeler(A, B, false), Ok(()));
    assert_eq!((m.etat(A, B), m.vue(A, B).erreur), (Etat::Dans, None));
}

// ------------------------------------------------------------ sonnerie

#[test]
fn sans_reponse_la_sonnerie_s_arrete_apres_30_s_des_deux_cotes_un_appel_manque() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.avancer(SONNERIE_MS - 1);
    assert_eq!(
        [m.son(A), m.son(B)],
        [Some(Son::Retour), Some(Son::Sonnerie)]
    );
    assert!(m.bouts[B].manques.is_empty());
    m.avancer(1);
    let a = m.vue(A, B);
    assert_eq!(
        (a.etat, a.issue, a.erreur),
        (Etat::Aucun, Some(Issue::Absent), None)
    );
    assert_eq!([m.son(A), m.son(B)], [None, None]);
    assert_eq!(m.bouts[B].manques, [(qui(A), false)]);
    assert_eq!(m.vue(B, A).etat, Etat::Aucun);
    assert!(m.eteint(A));
    // Redites toutes les 5 s tant que ça sonne, puis la fin.
    let dits = m.sortes(A, 0);
    let (fin, redites) = dits.split_last().unwrap();
    assert_eq!((*fin, redites.len()), ("fin", 12));
    assert!(redites.chunks(2).all(|c| c == ["present", "sonne"]));
}

#[test]
fn contact_hors_ligne_rien_ne_sonne_pas_de_reponse() {
    let mut m = Monde::nouveau(2);
    m.bouts[A].muet = true;
    assert_eq!(m.appeler(A, B, false), Ok(()));
    assert!(m.bouts[B].m.de(&qui(A), m.t).is_none());
    m.avancer(SONNERIE_MS);
    assert_eq!(m.vue(A, B).issue, Some(Issue::Absent));
    assert!(m.bouts[B].manques.is_empty() && m.bouts[B].sons.is_empty());
}

#[test]
fn micro_refuse_pas_d_appel_rien_n_est_envoye_decroche_sans_micro_appel_manque() {
    let mut m = Monde::nouveau(2);
    m.bouts[A].micro = false;
    assert_eq!(m.appeler(A, B, false), Ok(()));
    let a = m.vue(A, B);
    assert_eq!((a.etat, a.erreur), (Etat::Aucun, Some(Fin::Micro)));
    assert!(m.envoyes.is_empty() && m.bouts[A].ouverts.is_empty());

    m.bouts[B].micro = false;
    m.bouts[A].micro = true;
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.decrocher(B, A);
    let b = m.vue(B, A);
    assert_eq!(
        (b.etat, b.erreur, b.sonnerie),
        (Etat::SansNous, Some(Fin::Micro), None)
    );
    assert_eq!(
        (m.son(B), &m.bouts[B].manques),
        (None, &vec![(qui(A), false)])
    );
}

#[test]
fn deux_appels_lances_en_meme_temps_le_plus_petit_identifiant_l_emporte_personne_ne_sonne() {
    for lent in [A, B] {
        let mut m = Monde::nouveau(2);
        // Les deux micros s'ouvrent pendant que l'autre appelle déjà.
        m.bouts[lent].micro_lent = true;
        assert_eq!(m.appeler(lent, 1 - lent, false), Ok(()));
        assert_eq!(m.appeler(1 - lent, lent, true), Ok(()));
        assert_eq!(m.etat(lent, 1 - lent), Etat::Entree);
        let (essai, video) = m.bouts[lent].en_attente.remove(0);
        let camera = Some(video);
        m.bouts[lent].ouverts.push(essai);
        m.ev(lent, Evenement::Media { essai, camera });
        assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Dans; 2]);
        assert_eq!(m.id(A), m.id(B));
        for i in [A, B] {
            assert_eq!(m.bouts[i].pcs.len(), 1);
            assert!(m.pc(i).distante.is_some() && m.bouts[i].manques.is_empty());
            assert!(!m.bouts[i].sons.contains(&Some(Son::Sonnerie)));
            assert_eq!(m.son(i), None);
        }
    }
}

#[test]
fn deux_appels_croises_deja_dans_l_appel_tous_se_rallient_au_plus_petit_identifiant() {
    let mut m = Monde::nouveau(2);
    // Les messages de chacun se perdent le temps que les deux appellent.
    (m.bouts[A].muet, m.bouts[B].muet) = (true, true);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    assert_eq!(m.appeler(B, A, false), Ok(()));
    let ids = [m.id(A), m.id(B)];
    assert_ne!(ids[0], ids[1]);
    (m.bouts[A].muet, m.bouts[B].muet) = (false, false);
    m.avancer(PRESENCE_MS);
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Dans; 2]);
    assert_eq!([m.id(A), m.id(B)], [ids[0].min(ids[1]); 2]);
    for i in [A, B] {
        let v = m.vue(i, 1 - i);
        assert!(v.autre.is_some() && !v.appele && v.debut.is_some());
        assert!(m.pc(i).distante.is_some() && m.bouts[i].manques.is_empty());
        assert_eq!(m.son(i), None);
    }
    // Un identifiant encore plus petit ensuite : celui qui a déjà changé une fois ne change
    // plus ; l'autre non plus, une fois la connexion établie.
    let (gagnant, perdant) = if ids[0] < ids[1] { (A, B) } else { (B, A) };
    let pcs = [m.bouts[A].pcs.len(), m.bouts[B].pcs.len()];
    let present = |appel| Message::AppelPresent {
        appel,
        video: false,
        muet: false,
        masque: false,
        enr: Default::default(),
    };
    m.forger(gagnant, perdant, present([0; 16]));
    // Un plus grand ne l'emporte jamais.
    m.forger(perdant, gagnant, present([0xff; 16]));
    m.lier();
    m.forger(perdant, gagnant, present([0; 16]));
    m.avancer(PRESENCE_MS);
    assert_eq!([m.id(A), m.id(B)], [ids[0].min(ids[1]); 2]);
    assert_eq!([m.bouts[A].pcs.len(), m.bouts[B].pcs.len()], pcs);
}

#[test]
fn l_appelant_raccroche_pendant_que_le_micro_s_ouvre_aucun_appel_micro_arrete() {
    let mut m = Monde::nouveau(2);
    m.bouts[A].micro_lent = true;
    assert_eq!(m.appeler(A, B, false), Ok(()));
    assert_eq!(m.etat(A, B), Etat::Entree);
    m.raccrocher(A, B);
    assert_eq!(m.etat(A, B), Etat::Aucun);
    let (essai, _) = m.bouts[A].en_attente.remove(0);
    m.bouts[A].ouverts.push(essai);
    let camera = Some(false);
    m.ev(A, Evenement::Media { essai, camera });
    assert_eq!((m.etat(A, B), m.eteint(A)), (Etat::Aucun, true));
    assert!(m.envoyes.is_empty() && m.bouts[A].laches == [essai]);
    // Rappeler pendant ce temps : le micro de la première entrée ne sert pas à la seconde.
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.raccrocher(A, B);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    let [(un, _), (deux, _)] = m.bouts[A].en_attente[..] else {
        panic!()
    };
    m.bouts[A].ouverts.extend([un, deux]);
    m.ev(A, Evenement::Media { essai: un, camera });
    assert_eq!(m.etat(A, B), Etat::Entree);
    m.ev(
        A,
        Evenement::Media {
            essai: deux,
            camera,
        },
    );
    assert_eq!(
        (m.etat(A, B), &m.bouts[A].laches),
        (Etat::Dans, &vec![essai, un])
    );
    // Réponse du relais d'une entrée annulée : ignorée.
    let relais = Some(relais(3600));
    m.ev(A, Evenement::Relais { essai: un, relais });
    assert_eq!(m.bouts[A].medias.len(), 3);
}

#[test]
fn decroche_pendant_que_l_appelant_raccroche_micro_arrete_pas_d_appel() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.bouts[B].micro_lent = true;
    m.decrocher(B, A);
    assert_eq!((m.etat(B, A), m.son(B)), (Etat::Entree, None));
    // Fini tout de suite, sans attendre le micro.
    m.raccrocher(A, B);
    assert_eq!(
        (m.etat(B, A), m.bouts[B].bail.is_some()),
        (Etat::Aucun, false)
    );
    assert_eq!(m.bouts[B].manques, [(qui(A), false)]);
    let (essai, _) = m.bouts[B].en_attente.remove(0);
    m.bouts[B].ouverts.push(essai);
    let camera = Some(false);
    m.ev(B, Evenement::Media { essai, camera });
    assert_eq!((m.etat(B, A), m.eteint(B)), (Etat::Aucun, true));
    assert_eq!(m.bouts[B].manques, [(qui(A), false)]);
    assert!(m.sortes(B, 0).is_empty());
}

// ------------------------------------------------------------ pendant l'appel

#[test]
fn micro_coupe_et_camera_l_autre_le_voit_aussitot() {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    let avant = m.envoyes.len();
    m.ev(
        A,
        Evenement::Micro {
            qui: qui(B),
            actif: false,
        },
    );
    m.ev(
        A,
        Evenement::Camera {
            qui: qui(B),
            active: true,
        },
    );
    let b = m.vue(B, A).autre.unwrap();
    assert_eq!((b.muet, b.video), (true, true));
    let a = m.vue(A, B);
    assert_eq!((a.micro, a.camera), (false, true));
    assert_eq!(m.sortes(A, avant), ["present", "present"]);
    m.ev(
        A,
        Evenement::Micro {
            qui: qui(B),
            actif: true,
        },
    );
    assert!(!m.vue(B, A).autre.unwrap().muet);
    // Hors de l'appel : rien.
    m.raccrocher(A, B);
    let avant = m.envoyes.len();
    m.ev(
        A,
        Evenement::Micro {
            qui: qui(B),
            actif: false,
        },
    );
    assert_eq!((m.envoyes.len(), m.vue(A, B).micro), (avant, true));
}

/// La connexion des boîtes peut manquer (laissez-passer en retard, serveur redémarré) : tant que le lien direct
/// tient, l'appel continue (D42-247).
#[test]
fn presence_redite_toutes_les_15_s_muette_l_appel_tient_par_le_lien_direct() {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    m.lier();
    let avant = m.envoyes.len();
    m.avancer(60_000);
    for i in [A, B] {
        assert_eq!(m.sortes(i, avant), ["present"; 4]);
        assert_eq!(m.vue(i, 1 - i).autre.unwrap().lien, Lien::Lie);
    }
    m.bouts[B].muet = true;
    m.avancer(30 * 60_000);
    let a = m.vue(A, B);
    assert_eq!((a.etat, a.autre.unwrap().lien), (Etat::Dans, Lien::Lie));
    assert!(a.fin_seul.is_none() && !m.pc(A).fermee && !m.eteint(A));
    // Le lien tombe aussi : l'autre a disparu.
    m.lien(A, B, EtatLien::Coupe);
    m.avancer(ABSENT_MS - 1);
    assert_eq!(m.vue(A, B).autre.unwrap().lien, Lien::Coupe);
    m.avancer(1);
    let a = m.vue(A, B);
    assert_eq!((a.etat, a.erreur), (Etat::Aucun, Some(Fin::Seul)));
    assert!(m.eteint(A));
}

#[test]
fn presence_revenue_l_appel_continue_sans_refaire_la_connexion() {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    m.lier();
    m.bouts[B].muet = true;
    m.avancer(PRESENCE_PERDUE_MS + 20_000);
    m.bouts[B].muet = false;
    m.avancer(PRESENCE_MS);
    assert_eq!(m.vue(A, B).autre.unwrap().lien, Lien::Lie);
    assert_eq!(m.bouts[A].pcs.len(), 1);
}

#[test]
fn appel_de_4_heures_prevenu_dix_minutes_avant_puis_raccroche_rappeler_marche() {
    let mut m = Monde::nouveau(2);
    m.ttl_s = APPEL_DUREE_S;
    m.a_deux();
    m.lier();
    m.avancer((APPEL_DUREE_S - 601) * 1000);
    let a = m.vue(A, B);
    assert_eq!((a.etat, a.fin_proche, a.erreur), (Etat::Dans, false, None));
    m.avancer(2000);
    let a = m.vue(A, B);
    assert_eq!((a.etat, a.fin_proche), (Etat::Dans, true));
    // Raccroché 5 s avant que le relais coupe.
    m.avancer(594_000 - 1);
    assert_eq!(m.etat(A, B), Etat::Dans);
    m.avancer(1);
    let a = m.vue(A, B);
    assert_eq!(
        (a.etat, a.fin_proche, a.erreur),
        (Etat::Aucun, false, Some(Fin::Duree))
    );
    assert!(m.eteint(A) && m.eteint(B));
    m.a_deux();
    let a = m.vue(A, B);
    assert_eq!((a.fin_proche, a.erreur), (false, None));
    // Raccroché avant : les minuteurs sont annulés.
    m.raccrocher(A, B);
    m.avancer(5 * 3600 * 1000);
    assert_eq!(m.vue(A, B).erreur, None);
    // Identifiants plus courts : rien ici.
    m.ttl_s = 3600;
    m.a_deux();
    m.avancer(3600 * 1000);
    let a = m.vue(A, B);
    assert_eq!((a.etat, a.fin_proche, a.erreur), (Etat::Dans, false, None));
}

// ------------------------------------------------------------ connexion

#[test]
fn connexion_perdue_la_plus_petite_cle_repropose_trois_fois_vite_puis_au_rythme_des_presences() {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    m.avancer(3000);
    for _ in 0..3 {
        m.lien(A, B, EtatLien::Echec);
        assert!(m.pc(A).fermee);
        m.avancer(REPRISE_MS);
    }
    assert_eq!(
        m.bouts[A].pcs.len(),
        4,
        "la première et trois reprises rapides"
    );
    // Ensuite, à la présence suivante, redite toutes les 5 s tant que le lien manque.
    for n in 4..7 {
        m.avancer(500);
        m.lien(A, B, EtatLien::Echec);
        assert!(m.pc(A).fermee && m.bouts[A].pcs.len() == n);
        m.avancer(5_000);
        assert_eq!(m.bouts[A].pcs.len(), n + 1);
    }
    assert_eq!(m.etat(B, A), Etat::Dans);
    // Établie : le compte des reprises repart.
    m.lien(A, B, EtatLien::Lie);
    m.lien(A, B, EtatLien::Echec);
    m.avancer(REPRISE_MS);
    assert_eq!(m.bouts[A].pcs.len(), 8);
    // La plus grande clé ne propose jamais.
    let pcs = m.bouts[B].pcs.len();
    m.lien(B, A, EtatLien::Echec);
    m.avancer(2500);
    assert_eq!(m.bouts[B].pcs.len(), pcs);
    assert!(m.bouts[B].pcs.iter().all(|p| !p.offre));
}

#[test]
fn connexion_coupee_puis_revenue_fermee_refaite_a_la_presence_suivante() {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    m.lien(A, B, EtatLien::Lie);
    m.lien(A, B, EtatLien::Coupe);
    assert_eq!(m.vue(A, B).autre.unwrap().lien, Lien::Coupe);
    m.lien(A, B, EtatLien::Lie);
    assert_eq!(m.vue(A, B).autre.unwrap().lien, Lien::Lie);
    m.lien(A, B, EtatLien::Ferme);
    m.avancer(2500);
    assert_eq!(m.bouts[A].pcs.len(), 1, "fermée : pas de reprise rapide");
    m.avancer(5000);
    assert_eq!(m.bouts[A].pcs.len(), 2);
    // État d'une connexion remplacée : ignoré.
    let paire = m.bouts[A].pcs[0].n;
    let etat = EtatLien::Echec;
    m.ev(
        A,
        Evenement::Lien {
            qui: qui(B),
            paire,
            etat,
        },
    );
    assert!(!m.pc(A).fermee);
}

#[test]
fn offre_perdue_la_connexion_jamais_etablie_est_refaite_une_connexion_etablie_ne_l_est_pas() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.bouts[B].micro_lent = true;
    m.decrocher(B, A);
    let (essai, _) = m.bouts[B].en_attente.remove(0);
    m.bouts[B].ouverts.push(essai);
    // L'offre de A se perd.
    m.bouts[A].webrtc_muet = true;
    let camera = Some(false);
    m.ev(B, Evenement::Media { essai, camera });
    m.bouts[A].webrtc_muet = false;
    assert_eq!((m.bouts[A].pcs.len(), m.bouts[B].pcs.len()), (1, 0));
    m.avancer(35_000);
    assert_eq!((m.bouts[A].pcs.len(), m.bouts[B].pcs.len()), (2, 1));
    assert!(m.bouts[A].pcs[0].fermee, "l'ancienne est fermée");
    m.lien(A, B, EtatLien::Lie);
    m.lien(B, A, EtatLien::Lie);
    m.avancer(120_000);
    assert_eq!((m.bouts[A].pcs.len(), m.bouts[B].pcs.len()), (2, 1));
}

#[test]
fn description_trop_longue_ou_illisible_connexion_fermee_rien_n_est_envoye() {
    for sdp in [
        "v=0\r\na=é\r\n".to_owned(),
        "a=x\r\n".repeat(5000),
        String::new(),
    ] {
        let mut m = Monde::nouveau(2);
        m.bouts[A].webrtc_muet = true;
        m.a_deux();
        let (paire, sorte) = (m.pc(A).n, Description::Offre);
        let avant = m.envoyes.len();
        m.ev(
            A,
            Evenement::Decrit {
                qui: qui(B),
                paire,
                sorte,
                sdp,
            },
        );
        assert!(m.pc(A).fermee);
        assert_eq!(m.envoyes.len(), avant);
    }
}

#[test]
fn description_et_candidats_d_une_connexion_remplacee_ou_du_mauvais_role_ignores() {
    let mut m = Monde::nouveau(2);
    m.bouts[A].webrtc_muet = true;
    m.a_deux();
    let avant = m.envoyes.len();
    let paire = m.pc(A).n;
    let decrit = |paire, sorte| Evenement::Decrit {
        qui: qui(B),
        paire,
        sorte,
        sdp: sdp("actpass"),
    };
    m.ev(A, decrit(paire + 1, Description::Offre));
    m.ev(A, decrit(paire, Description::Reponse));
    let perdu = candidat(RELAIS);
    m.ev(
        A,
        Evenement::Candidat {
            qui: qui(B),
            paire: paire + 1,
            candidat: perdu,
        },
    );
    assert_eq!(m.envoyes.len(), avant);
    m.ev(A, decrit(paire, Description::Offre));
    assert_eq!(m.sortes(A, avant), ["offre", "offre"]);
    // Candidat qui ne tient pas dans un signal, ou hors ASCII : jeté.
    let avant = m.envoyes.len();
    for mid in ["é".to_owned(), "x".repeat(4000)] {
        let candidat = Candidat {
            mid: Some(mid),
            ..candidat(RELAIS)
        };
        m.ev(
            A,
            Evenement::Candidat {
                qui: qui(B),
                paire,
                candidat,
            },
        );
    }
    assert_eq!(m.envoyes.len(), avant);
}

// ------------------------------------------------------------ file d'envoi

#[test]
fn conversation_occupee_les_messages_attendent_dans_l_ordre_la_fin_part_avant_un_nouvel_appel() {
    let mut m = Monde::nouveau(2);
    m.bouts[A].occupe = true;
    assert_eq!(m.appeler(A, B, false), Ok(()));
    assert!(m.envoyes.is_empty());
    m.avancer(1000);
    m.bouts[A].occupe = false;
    m.avancer(400);
    assert_eq!(m.sortes(A, 0), ["present", "sonne"]);
    assert_eq!(m.vue(B, A).sonnerie, Some(false));
    // Raccroché pendant que rien ne part, puis rappelé : la fin d'abord.
    m.bouts[A].occupe = true;
    m.raccrocher(A, B);
    assert_eq!(m.appeler(A, B, true), Ok(()));
    assert_eq!(m.vue(B, A).sonnerie, Some(false));
    m.bouts[A].occupe = false;
    let avant = m.envoyes.len();
    m.avancer(400);
    assert_eq!(m.sortes(A, avant), ["fin", "present", "sonne"]);
    assert_eq!(m.vue(B, A).sonnerie, Some(true));
    assert_eq!(m.bouts[B].manques, [(qui(A), false)]);
}

#[test]
fn conversation_occupee_un_message_est_abandonne_apres_20_s() {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    m.bouts[A].occupe = true;
    let avant = m.envoyes.len();
    m.ev(
        A,
        Evenement::Micro {
            qui: qui(B),
            actif: false,
        },
    );
    m.avancer(14_000);
    m.raccrocher(A, B);
    m.avancer(19_000);
    m.bouts[A].occupe = false;
    m.avancer(400);
    assert_eq!(m.sortes(A, avant), ["fin"]);
    // La fin elle-même, après 20 s : abandonnée, puis redite quand l'autre se dit encore présent.
    let mut m = Monde::nouveau(2);
    m.a_deux();
    m.lier();
    m.bouts[A].occupe = true;
    let avant = m.envoyes.len();
    m.raccrocher(A, B);
    m.avancer(20_500);
    m.bouts[A].occupe = false;
    m.avancer(120_000);
    assert_eq!(m.sortes(A, avant), ["fin"]);
    assert_eq!((m.etat(B, A), m.vue(B, A).erreur), (Etat::Aucun, None));
}

#[test]
fn cadence_douze_messages_d_un_coup_puis_trois_toutes_les_deux_secondes() {
    let mut m = Monde::nouveau(2);
    m.bouts[A].webrtc_muet = true;
    m.a_deux();
    m.lien(A, B, EtatLien::Lie);
    m.avancer(55_000);
    let (avant, paire) = (m.envoyes.len(), m.pc(A).n);
    for _ in 0..20 {
        let candidat = candidat(RELAIS);
        m.ev(
            A,
            Evenement::Candidat {
                qui: qui(B),
                paire,
                candidat,
            },
        );
    }
    assert_eq!(m.sortes(A, avant), ["glace"; 12]);
    m.avancer(1999);
    assert_eq!(m.sortes(A, avant), ["glace"; 14]);
    m.avancer(2001);
    assert_eq!(m.sortes(A, avant), ["glace"; 18]);
    m.avancer(900);
    assert_eq!(m.sortes(A, avant), ["glace"; 19]);
    // La présence passe devant ce qui attend encore.
    m.avancer(3000);
    assert_eq!(m.sortes(A, avant)[19..], ["present", "glace"]);
}

// ------------------------------------------------------------ contact malveillant

/// A et B dans l'appel ; ce que B (place 1) reçoit de A est forgé par le test.
fn forge() -> (Monde, [u8; 16]) {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    let id = m.id(A);
    (m, id)
}

fn morceau(appel: [u8; 16], pour: u8, sorte: SorteSignal, i: u8, n: u8, x: &str) -> Message {
    let x = x.to_owned();
    Message::AppelSignal {
        appel,
        pour,
        sorte,
        i,
        n,
        x,
    }
}

#[test]
fn offre_de_la_plus_grande_cle_signal_pour_une_autre_place_ou_d_un_autre_appel_ignores() {
    let (mut m, id) = forge();
    m.lien(A, B, EtatLien::Ferme);
    m.lien(B, A, EtatLien::Ferme);
    let (pcs_a, pcs_b) = (m.bouts[A].pcs.len(), m.bouts[B].pcs.len());
    let offre = format!("cle:{}\r\n{}", "ab".repeat(32), sdp("actpass"));
    // B (place 1) propose à A (place 0) : ignoré.
    m.forger(
        B,
        A,
        morceau(id, 0, SorteSignal::Offre, 0, 1, &offre[..MORCEAU]),
    );
    assert_eq!(m.bouts[A].pcs.len(), pcs_a);
    // Pour une autre place, ou d'un autre appel.
    m.forger(
        A,
        B,
        morceau(id, 0, SorteSignal::Offre, 0, 1, &offre[..MORCEAU]),
    );
    m.forger(
        A,
        B,
        morceau([7; 16], 1, SorteSignal::Offre, 0, 1, &offre[..MORCEAU]),
    );
    assert_eq!(m.bouts[B].pcs.len(), pcs_b);
    // La même, pour nous, de cet appel : acceptée.
    m.forger(
        A,
        B,
        morceau(id, 1, SorteSignal::Offre, 0, 1, &offre[..MORCEAU]),
    );
    assert_eq!(m.bouts[B].pcs.len(), pcs_b + 1);
}

#[test]
fn offres_en_boucle_la_connexion_etablie_ou_recente_n_est_pas_refaite() {
    let (mut m, id) = forge();
    let offre = format!("cle:{}\r\n{}", "ab".repeat(32), sdp("actpass"));
    let une = |m: &mut Monde| {
        m.forger(
            A,
            B,
            morceau(id, 1, SorteSignal::Offre, 0, 1, &offre[..MORCEAU]),
        )
    };
    for _ in 0..5 {
        une(&mut m);
    }
    assert_eq!(m.bouts[B].pcs.len(), 1, "trop récente");
    m.avancer(10_000);
    une(&mut m);
    assert_eq!(m.bouts[B].pcs.len(), 2);
    m.lien(B, A, EtatLien::Lie);
    m.avancer(60_000);
    une(&mut m);
    assert_eq!(m.bouts[B].pcs.len(), 2, "établie");
}

#[test]
fn offre_piegee_ou_morceaux_dans_le_desordre_refuses_aucune_connexion_creee() {
    let (mut m, id) = forge();
    m.avancer(10_000);
    let pcs = m.bouts[B].pcs.len();
    let bon = &courte("AB");
    let piege = &format!("{bon}{SON}");
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 0, 1, piege));
    m.forger(
        A,
        B,
        morceau(id, 1, SorteSignal::Offre, 0, 1, &bon.replace(IMAGE, "")),
    );
    m.forger(
        A,
        B,
        morceau(
            id,
            1,
            SorteSignal::Offre,
            0,
            1,
            &bon.replace("m=audio ", "m=audiovisuel "),
        ),
    );
    let (tete, suite) = bon.split_at(bon.find("v=0").unwrap());
    // Morceau 1 sans le 0, puis nombre de morceaux qui change en route.
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 1, 2, suite));
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 0, 2, tete));
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 1, 3, suite));
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 1, 2, suite));
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 0, 2, tete));
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 1, 1, suite));
    // Un morceau sauté.
    let sans = &bon.replace(SON, "").replace(IMAGE, "");
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 0, 3, sans));
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 2, 3, IMAGE));
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 1, 3, SON));
    assert_eq!(m.bouts[B].pcs.len(), pcs);
    // Un premier morceau recommence tout.
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 0, 3, "x"));
    // Dans l'ordre : acceptée.
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 0, 2, tete));
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 1, 2, suite));
    assert_eq!(m.bouts[B].pcs.len(), pcs + 1);
    let recue = &m.pc(B).distante.as_ref().unwrap().1;
    assert_eq!(recue, suite);
}

/// Un correspondant modifié, ou un signal altéré, ne peut pas glisser une seconde clé de son.
#[test]
fn offre_ou_reponse_a_deux_empreintes_refusee() {
    let double = &format!("{}{}", courte("AB"), "a=fingerprint:sha-256 CD\r\n");
    let (mut m, id) = forge();
    m.avancer(10_000);
    let pcs = m.bouts[B].pcs.len();
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 0, 1, double));
    assert_eq!(m.bouts[B].pcs.len(), pcs);
    let mut m = Monde::nouveau(2);
    m.bouts[B].webrtc_muet = true;
    m.a_deux();
    let id = m.id(A);
    m.forger(B, A, morceau(id, 0, SorteSignal::Reponse, 0, 1, double));
    assert!(m.pc(A).distante.is_none());
    m.forger(
        B,
        A,
        morceau(id, 0, SorteSignal::Reponse, 0, 1, &courte("AB")),
    );
    assert!(m.pc(A).distante.is_some());
}

#[test]
fn reponse_sans_offre_de_nous_ou_en_double_ignoree() {
    let (mut m, id) = forge();
    let reponse = &courte("AB");
    // B n'a rien proposé.
    m.forger(A, B, morceau(id, 1, SorteSignal::Reponse, 0, 1, reponse));
    assert_eq!(m.pc(B).distante.as_ref().unwrap().0, Description::Offre);
    // A a déjà sa réponse.
    let avant = m.pc(A).distante.clone();
    m.forger(B, A, morceau(id, 0, SorteSignal::Reponse, 0, 1, reponse));
    assert!(m.pc(A).distante == avant);
}

#[test]
fn candidat_recu_adresse_directe_jetee_si_l_un_masque_adresse_liee_retiree_forme_stricte() {
    let glace = |id, x: &str| morceau(id, 1, SorteSignal::Glace, 0, 1, x);
    let json = |c: &str| format!(r#"{{"c":"{c}","m":"0","l":0}}"#);
    let (mut m, id) = forge();
    let n = m.pc(B).candidats.len();
    m.forger(A, B, glace(id, &json(HOTE)));
    m.forger(A, B, glace(id, &json(RELAIS_BRUT)));
    assert_eq!(m.pc(B).candidats[n..], [HOTE, RELAIS]);
    for x in [
        "",
        "[]",
        "null",
        r#"{"c":1,"m":"0","l":0}"#,
        &format!(r#"{{"c":"{RELAIS}","l":0}}"#),
        &format!(r#"{{"c":"{RELAIS}","m":"0"}}"#),
        &format!(r#"{{"c":"{RELAIS}","m":0,"l":0}}"#),
        &format!(r#"{{"c":"{RELAIS}","m":"0","l":16}}"#),
        &format!(r#"{{"c":"{RELAIS}","m":"0","l":-1}}"#),
        &format!(r#"{{"c":"{RELAIS}","m":"0","l":0.5}}"#),
        &format!(r#"{{"c":"{RELAIS}","m":"0","l":"0"}}"#),
        &json("candidate:1 1 udp 1 10.0.0.5 9 typ host x typ relay").replace("host x", "hote x"),
    ] {
        m.forger(A, B, glace(id, x));
    }
    assert_eq!(m.pc(B).candidats.len(), n + 2);
    m.forger(
        A,
        B,
        glace(id, &format!(r#"{{"c":"{RELAIS}","m":null,"l":null}}"#)),
    );
    assert_eq!(m.pc(B).candidats.len(), n + 3);

    let mut m = Monde::nouveau(2);
    m.bouts[B].masquer = true;
    m.a_deux();
    let id = m.id(A);
    let n = m.pc(B).candidats.len();
    m.forger(A, B, glace(id, &json(HOTE)));
    m.forger(
        A,
        B,
        glace(id, &json("candidate:3 1 udp 1 198.51.100.4 1 typ srflx")),
    );
    assert_eq!(m.pc(B).candidats.len(), n);
}

#[test]
fn candidats_arrives_avant_l_offre_gardes_64_au_plus_poses_apres_la_description() {
    let (mut m, id) = forge();
    m.lien(B, A, EtatLien::Ferme);
    let x = format!(r#"{{"c":"{RELAIS}","m":"0","l":0}}"#);
    for _ in 0..70 {
        m.forger(A, B, morceau(id, 1, SorteSignal::Glace, 0, 1, &x));
    }
    let offre = &courte("AB");
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 0, 1, offre));
    assert_eq!(m.pc(B).candidats.len(), 64);
}

#[test]
fn messages_d_un_autre_appel_que_celui_connu_ignores() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    let id = m.id(A);
    let autre = [9; 16];
    // Sonnerie, fin et refus d'un autre appel.
    let sonne = |appel, pour| Message::AppelSonne {
        appel,
        video: true,
        pour,
    };
    let (gratuit, attente) = (false, false);
    m.forger(
        A,
        B,
        Message::AppelFin {
            appel: autre,
            gratuit,
        },
    );
    assert_eq!(m.vue(B, A).sonnerie, Some(false));
    m.forger(
        B,
        A,
        Message::AppelRefus {
            appel: autre,
            attente,
        },
    );
    assert_eq!(m.vue(A, B).issue, None);
    // Autre appel du même contact : suivi, sans changer la sonnerie en cours.
    m.forger(A, B, sonne(autre, vec![1]));
    m.forger(A, B, Message::AppelFin { appel: id, gratuit });
    assert_eq!(m.vue(B, A).sonnerie, Some(false));
    m.forger(A, B, sonne(id, vec![1]));
    // Sonnerie pour une autre place que la nôtre.
    m.raccrocher(A, B);
    m.forger(A, B, sonne(id, vec![0]));
    assert_eq!(m.vue(B, A).sonnerie, None);
    // Refus quand rien ne sonne chez l'autre : rien.
    m.a_deux();
    let appel = m.id(A);
    m.forger(B, A, Message::AppelRefus { appel, attente });
    assert_eq!((m.etat(A, B), m.vue(A, B).issue), (Etat::Dans, None));
    // Autre sorte de message : rien.
    m.forger(B, A, Message::Ecrit);
    assert_eq!(m.etat(A, B), Etat::Dans);
}

// ------------------------------------------------------------ blocage, fermeture

#[test]
fn oublier_pendant_la_sonnerie_ni_appel_manque_ni_etat_pendant_l_appel_tout_est_arrete() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.ev(B, Evenement::Oublier { qui: qui(A) });
    assert!(m.bouts[B].m.de(&qui(A), m.t).is_none());
    assert_eq!((m.son(B), m.bouts[B].manques.len()), (None, 0));
    // Le bloqué raccroche : toujours rien chez celui qui a bloqué (ses messages n'arrivent plus).
    m.liens.clear();
    m.raccrocher(A, B);
    m.avancer(120_000);
    assert!(m.bouts[B].m.de(&qui(A), m.t).is_none() && m.bouts[B].manques.is_empty());
    assert_eq!(m.bouts[B].reveil, None);

    let mut m = Monde::nouveau(2);
    m.a_deux();
    let (avant, changes) = (m.envoyes.len(), m.bouts[A].changes);
    m.ev(A, Evenement::Oublier { qui: qui(B) });
    assert!(m.bouts[A].m.de(&qui(B), m.t).is_none());
    assert_eq!(m.bouts[A].changes, changes + 1);
    assert!(m.pc(A).fermee && m.eteint(A));
    assert_eq!(m.sortes(A, avant), ["fin"]);
    assert_eq!(m.sortes(B, avant), [""; 0]);
    assert!(m.bouts[A].m.de(&qui(B), m.t).is_none());
    assert_eq!(m.etat(B, A), Etat::Aucun);
    // L'issue d'un appel sans réponse s'en va aussi.
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.ev(B, Evenement::Refuser { qui: qui(A) });
    m.ev(A, Evenement::Oublier { qui: qui(B) });
    assert!(m.bouts[A].m.de(&qui(B), m.t).is_none());
}

#[test]
fn fermer_tout_est_raccroche_plus_rien_n_est_traite_micro_ouvert_trop_tard_arrete() {
    let mut m = Monde::nouveau(3);
    m.a_deux();
    let avant = m.envoyes.len();
    m.ev(A, Evenement::Fermer);
    assert_eq!(m.sortes(A, avant), ["fin"]);
    assert!(m.pc(A).fermee && m.eteint(A));
    assert!(m.bouts[A].m.de(&qui(B), m.t).is_none());
    assert_eq!(m.appeler(A, B, false), Err(Erreur::Ferme));
    let avant = m.bouts[A].changes;
    m.forger(
        B,
        A,
        Message::AppelSonne {
            appel: [1; 16],
            video: false,
            pour: vec![0],
        },
    );
    m.ev(A, Evenement::Heure);
    assert_eq!((m.bouts[A].changes, m.son(A)), (avant, None));

    // Fermé pendant la sonnerie : silence, pas d'appel manqué ; pendant l'ouverture du micro.
    assert_eq!(m.appeler(C, B, false), Ok(()));
    assert_eq!(m.son(B), Some(Son::Sonnerie));
    m.ev(B, Evenement::Fermer);
    assert_eq!((m.son(B), m.bouts[B].manques.len()), (None, 0));
    let mut m = Monde::nouveau(2);
    m.bouts[A].micro_lent = true;
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.ev(A, Evenement::Fermer);
    let (essai, _) = m.bouts[A].en_attente.remove(0);
    m.bouts[A].ouverts.push(essai);
    m.ev(
        A,
        Evenement::Media {
            essai,
            camera: Some(false),
        },
    );
    assert!(m.eteint(A));
    m.ev(
        A,
        Evenement::Media {
            essai: 99,
            camera: None,
        },
    );
    assert_eq!(m.bouts[A].laches.len(), 1);
}

#[test]
fn reveil_unique_redemande_apres_chaque_heure_une_heure_en_avance_ne_fait_rien() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    let a = m.bouts[A].reveil.expect("réveil");
    assert_eq!(a, m.t + BAIL_REDIT_MS);
    let avant = (m.envoyes.len(), m.bouts[A].changes);
    m.bouts[A].reveil = None;
    m.ev(A, Evenement::Heure);
    assert_eq!(m.bouts[A].reveil, Some(a), "redemandé");
    assert_eq!((m.envoyes.len(), m.bouts[A].changes), avant);
    // Rien de neuf à attendre : pas redemandé.
    let reveils = m.bouts[A].reveils;
    m.ev(
        A,
        Evenement::Micro {
            qui: qui(B),
            actif: false,
        },
    );
    assert_eq!(m.bouts[A].reveils, reveils);
}

// ------------------------------------------------------------ enregistrement

impl Monde {
    fn demander(&mut self, i: usize, j: usize, oui: bool) {
        self.ev(i, Evenement::Enregistrer { qui: qui(j), oui });
    }

    fn accorder(&mut self, i: usize, j: usize, oui: bool) {
        self.ev(i, Evenement::Accorder { qui: qui(j), oui });
    }

    fn copies(&self) -> [Option<Enregistre>; 2] {
        [self.vue(A, B).enregistre, self.vue(B, A).enregistre]
    }
}

/// Rien ne s'enregistre avant l'accord ; arrêté, il faut le redemander.
#[test]
fn enregistrement_apres_l_accord_de_l_autre() {
    use Enregistre::*;
    let mut m = Monde::nouveau(2);
    m.demander(A, B, true);
    m.a_deux();
    m.lier();
    assert_eq!(m.copies(), [None; 2]);
    // Un accord donné sans demande ne vaut pas pour la suivante.
    m.accorder(B, A, true);
    m.demander(A, B, true);
    assert_eq!(m.copies(), [Some(Attend), Some(Demande)]);
    assert!(m.bouts[A].copies.is_empty());
    m.accorder(B, A, true);
    assert_eq!(m.copies(), [Some(Moi), Some(Autre)]);
    assert_eq!(m.bouts[A].copies, [Copie::Commencer]);
    m.demander(A, B, false);
    assert_eq!(m.copies(), [None; 2]);
    assert_eq!(m.bouts[A].copies, [Copie::Commencer, Copie::Garder]);
    m.demander(A, B, true);
    assert_eq!(m.copies(), [Some(Attend), Some(Demande)]);
    m.accorder(B, A, true);
    // Raccroché : gardé, puis le micro rendu.
    m.raccrocher(B, A);
    assert_eq!(m.bouts[A].copies.len(), 4);
    assert_eq!(m.bouts[A].copies[3], Copie::Garder);
    assert!(m.bouts[B].copies.is_empty(), "l'autre n'enregistre rien");
    // L'appel suivant repart de rien.
    m.a_deux();
    assert_eq!(m.copies(), [None; 2]);
}

/// Refusé avant ou après l'accord : rien n'est gardé, et personne ne redemande pendant cet appel.
#[test]
fn enregistrement_refuse_pour_tout_l_appel() {
    use Enregistre::*;
    for d_abord_oui in [false, true] {
        let mut m = Monde::nouveau(2);
        m.a_deux();
        m.lier();
        m.demander(A, B, true);
        if d_abord_oui {
            m.accorder(B, A, true);
        }
        m.accorder(B, A, false);
        let refus = [Some(RefusAutre), Some(RefusMoi)];
        assert_eq!(m.copies(), refus);
        let faits: &[Copie] = if d_abord_oui {
            &[Copie::Commencer, Copie::Jeter]
        } else {
            &[]
        };
        assert_eq!(m.bouts[A].copies, faits);
        m.demander(A, B, true);
        m.demander(B, A, true);
        m.accorder(B, A, true);
        assert_eq!(m.copies(), refus);
        assert_eq!(m.bouts[A].copies, faits);
        m.raccrocher(A, B);
        // Le débit des messages d'appel est borné.
        m.avancer(10_000);
        m.a_deux();
        m.demander(B, A, true);
        assert_eq!(m.copies(), [Some(Demande), Some(Attend)]);
    }
}

/// Une app modifiée ne fait pas enregistrer la nôtre, ni croire à un accord sans demande. L'autre disparu : arrêté.
#[test]
fn enregistrement_hostile() {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    m.lier();
    let appel = m.id(A);
    let dit = |demande, accord| Message::AppelPresent {
        appel,
        video: false,
        muet: false,
        masque: false,
        enr: Enregistrement {
            demande,
            accord,
            refus: false,
        },
    };
    for n in [1, 7, 255] {
        m.forger(B, A, dit(0, n));
        assert_eq!(m.vue(A, B).enregistre, None);
    }
    m.demander(A, B, true);
    m.forger(B, A, dit(0, 2));
    assert_eq!(m.vue(A, B).enregistre, Some(Enregistre::Attend));
    m.forger(B, A, dit(0, 1));
    assert_eq!(m.bouts[A].copies, [Copie::Commencer]);
    m.bouts[B].muet = true;
    m.lien(A, B, EtatLien::Coupe);
    m.avancer(ABSENT_MS);
    assert_eq!(m.bouts[A].copies, [Copie::Commencer, Copie::Garder]);
}

// ------------------------------------------------------------ cas limites

fn present(appel: [u8; 16]) -> Message {
    Message::AppelPresent {
        appel,
        video: false,
        muet: false,
        masque: false,
        enr: Default::default(),
    }
}

fn sonne(appel: [u8; 16], pour: u8) -> Message {
    Message::AppelSonne {
        appel,
        video: false,
        pour: vec![pour],
    }
}

/// Un appel fini pour nous que l'autre dit encore en cours, en boucle : la fin lui est redite une
/// fois toutes les 5 s au plus.
#[test]
fn fin_d_appel_redite_sans_inonder() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    let id = m.id(A);
    m.ev(B, Evenement::Refuser { qui: qui(A) });
    let refus = |m: &Monde| m.sortes(B, 0).iter().filter(|s| **s == "refus").count();
    assert_eq!(refus(&m), 1);
    for tour in 1..=3 {
        m.avancer(PRESENCE_MS);
        for _ in 0..20 {
            m.forger(A, B, present(id));
        }
        assert_eq!(refus(&m), 1 + tour);
    }
}

#[test]
fn nouveau_venu_notre_presence_lui_est_redite_une_fois_par_seconde_au_plus() {
    for (attente, redite) in [(0, 0), (2000, 1)] {
        let mut m = Monde::nouveau(2);
        assert_eq!(m.appeler(A, B, false), Ok(()));
        let (id, avant) = (m.id(A), m.envoyes.len());
        m.avancer(attente);
        m.bouts[A].webrtc_muet = true;
        m.forger(B, A, present(id));
        assert_eq!(m.sortes(A, avant), ["present"; 1][..redite]);
    }
}

#[test]
fn sonnerie_sans_presence_decrocher_entre_dans_l_appel_sans_faire_sonner_l_autre() {
    let mut m = Monde::nouveau(2);
    m.forger(A, B, sonne([5; 16], 1));
    assert_eq!(m.vue(B, A).sonnerie, Some(false));
    m.decrocher(B, A);
    let b = m.vue(B, A);
    assert_eq!((b.etat, b.appele, m.son(B)), (Etat::Dans, false, None));
    assert_eq!(m.sortes(B, 0), ["present"]);
    // Personne : une minute, pas plus.
    m.avancer(SEUL_MS);
    let b = m.vue(B, A);
    assert_eq!((b.etat, b.erreur), (Etat::Aucun, Some(Fin::Seul)));
}

#[test]
fn appel_sans_reponse_sur_un_relais_de_4_heures_rien_d_autre_4_heures_apres() {
    let mut m = Monde::nouveau(2);
    m.ttl_s = APPEL_DUREE_S;
    m.liens.clear();
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.avancer(APPEL_DUREE_S * 1000 + 60_000);
    let a = m.vue(A, B);
    assert_eq!(
        (a.etat, a.issue, a.erreur, a.fin_proche),
        (Etat::Aucun, Some(Issue::Absent), None, false)
    );
    assert_eq!(m.bouts[A].reveil, None);
}

#[test]
fn rappel_juste_apres_avoir_raccroche_sonne() {
    let mut m = Monde::nouveau(2);
    m.bouts[B].micro_lent = true;
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.forger(B, A, present([9; 16]));
    m.raccrocher(A, B);
    m.avancer(1000);
    // L'autre rappelle, sous un identifiant plus grand que l'ancien.
    m.forger(
        B,
        A,
        Message::AppelFin {
            appel: [9; 16],
            gratuit: false,
        },
    );
    m.forger(B, A, present([0xff; 16]));
    m.forger(B, A, sonne([0xff; 16], 0));
    assert_eq!(m.vue(A, B).sonnerie, Some(false));
}

#[test]
fn sonnerie_forgee_pendant_l_appel_ou_refus_sans_sonnerie_rien() {
    let (mut m, id) = forge();
    let avant = (m.envoyes.len(), m.bouts[B].sons.len());
    m.forger(A, B, sonne(id, 1));
    assert_eq!(m.vue(B, A).sonnerie, None);
    m.ev(B, Evenement::Refuser { qui: qui(A) });
    assert_eq!((m.envoyes.len(), m.bouts[B].sons.len()), avant);
    assert_eq!(m.etat(B, A), Etat::Dans);
}

#[test]
fn candidats_recus_avant_la_reponse_poses_apres_elle() {
    let mut m = Monde::nouveau(2);
    m.bouts[B].webrtc_muet = true;
    m.a_deux();
    let id = m.id(A);
    assert!(m.pc(A).distante.is_none());
    let x = format!(r#"{{"c":"{RELAIS}","m":"0","l":0}}"#);
    m.forger(B, A, morceau(id, 0, SorteSignal::Glace, 0, 1, &x));
    assert!(m.pc(A).candidats.is_empty());
    let reponse = &courte("AB");
    m.forger(B, A, morceau(id, 0, SorteSignal::Reponse, 0, 1, reponse));
    assert_eq!(m.pc(A).candidats, [RELAIS]);
}

#[test]
fn reponse_commencee_pour_une_connexion_fermee_jamais_posee_sur_la_suivante() {
    let (mut m, id) = forge();
    let reponse = &courte("AB");
    m.forger(B, A, morceau(id, 0, SorteSignal::Reponse, 0, 2, "v=0\r\n"));
    m.bouts[B].webrtc_muet = true;
    m.lien(A, B, EtatLien::Echec);
    m.avancer(2000);
    assert_eq!(m.bouts[A].pcs.len(), 2);
    m.forger(B, A, morceau(id, 0, SorteSignal::Reponse, 1, 2, reponse));
    assert!(m.pc(A).distante.is_none());
    m.forger(B, A, morceau(id, 0, SorteSignal::Reponse, 0, 1, reponse));
    assert!(m.pc(A).distante.is_some());
}

#[test]
fn appelant_disparu_la_sonnerie_s_arrete_a_30_s_appel_manque_puis_plus_rien_n_est_garde() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, true), Ok(()));
    m.bouts[A].muet = true;
    m.avancer(SONNERIE_MS - 1);
    assert_eq!(
        (m.son(B), m.bouts[B].manques.len()),
        (Some(Son::Sonnerie), 0)
    );
    m.avancer(1);
    assert_eq!(m.son(B), None);
    assert_eq!(m.bouts[B].manques, [(qui(A), true)]);
    assert_eq!(m.etat(B, A), Etat::Aucun);
    m.avancer(PRESENCE_PERDUE_MS);
    assert!(m.bouts[B].m.de(&qui(A), m.t).is_none());
    assert_eq!(m.bouts[B].reveil, None);
}

#[test]
fn occupe_une_sonnerie_pour_une_autre_place_ni_refus_ni_appel_manque() {
    let mut m = Monde::nouveau(3);
    m.a_deux();
    let avant = m.envoyes.len();
    // Entre B et C, B a la place 0.
    m.forger(C, B, sonne([5; 16], 1));
    assert!(m.sortes(B, avant).is_empty() && m.bouts[B].manques.is_empty());
    m.forger(C, B, sonne([5; 16], 0));
    assert_eq!(m.sortes(B, avant), ["refus"]);
    assert_eq!(m.bouts[B].manques, [(qui(C), false)]);
}

#[test]
fn contact_oublie_pendant_qu_il_sonne_un_autre_peut_appeler() {
    let mut m = Monde::nouveau(3);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.ev(B, Evenement::Oublier { qui: qui(A) });
    assert_eq!(m.appeler(C, B, false), Ok(()));
    assert_eq!(m.vue(B, C).sonnerie, Some(false));
    assert_eq!(m.son(B), Some(Son::Sonnerie));
    assert!(m.bouts[B].manques.is_empty());
}

#[test]
fn connexion_fermee_ses_signaux_en_file_ou_en_route_ne_partent_plus() {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    let (avant, paire) = (m.envoyes.len(), m.pc(A).n);
    m.bouts[A].tenir = true;
    for _ in 0..3 {
        let candidat = candidat(RELAIS);
        m.ev(
            A,
            Evenement::Candidat {
                qui: qui(B),
                paire,
                candidat,
            },
        );
    }
    assert_eq!(m.bouts[A].tenus.len(), 1);
    // B ne répondra pas à l'offre suivante : rien d'autre ne part de A.
    m.bouts[B].webrtc_muet = true;
    m.bouts[B].muet = true;
    m.lien(A, B, EtatLien::Echec);
    m.bouts[A].tenir = false;
    let n = m.bouts[A].tenus.remove(0);
    m.ev(A, Evenement::Signale { n, ok: false });
    m.avancer(1000);
    assert!(m.sortes(A, avant).is_empty());
    m.avancer(1000);
    assert_eq!(m.sortes(A, avant)[0], "offre");
}

/// Actions de la machine seule ; messages à envoyer : (numéro, sorte, micro coupé).
fn seule(m: &mut Appels, t: u64, e: Evenement) -> (Vec<Action>, Vec<(u64, &'static str, bool)>) {
    let cx = Cx {
        t,
        maintenant: 0,
        alea: 0,
    };
    let actions = m.traiter(&cx, e);
    let messages = actions.iter().filter_map(|a| match a {
        Action::Signaler { n, message, .. } => {
            let muet = matches!(**message, Message::AppelPresent { muet: true, .. });
            Some((*n, sorte(message), muet))
        }
        _ => None,
    });
    let messages = messages.collect();
    (actions, messages)
}

/// Entre dans un appel lancé vers B ; rend le numéro de la présence en route.
fn entrer(m: &mut Appels) -> u64 {
    let e = Evenement::Appeler {
        demande: 1,
        qui: qui(B),
        video: false,
        direct: true,
    };
    let (actions, _) = seule(m, 0, e);
    let essai = actions.iter().find_map(|a| match a {
        Action::Relais { essai, .. } => Some(*essai),
        _ => None,
    });
    let essai = essai.expect("relais demandé");
    let relais = Some(relais(3600));
    seule(m, 0, Evenement::Relais { essai, relais });
    let camera = Some(false);
    let (_, messages) = seule(m, 0, Evenement::Media { essai, camera });
    assert_eq!(messages.len(), 1, "un seul message en route");
    assert_eq!(messages[0].1, "present");
    messages[0].0
}

#[test]
fn message_en_route_qui_ne_part_pas_jamais_renvoye_s_il_est_perime() {
    let mut m = Appels::ouvrir(qui(A).ik);
    let n = entrer(&mut m);
    // Micro coupé pendant que la présence est en route : elle ne vaut plus.
    let (_, messages) = seule(
        &mut m,
        10,
        Evenement::Micro {
            qui: qui(B),
            actif: false,
        },
    );
    assert!(messages.is_empty());
    let (_, messages) = seule(&mut m, 20, Evenement::Signale { n, ok: false });
    assert_eq!(messages.len(), 1);
    let (n, sorte, muet) = messages[0];
    assert_eq!((sorte, muet), ("present", true));
    // Raccroché pendant qu'elle est en route : seule la fin part, la sonnerie jamais.
    let (_, messages) = seule(&mut m, 30, Evenement::Raccrocher { qui: qui(B) });
    assert!(messages.is_empty());
    let (_, messages) = seule(&mut m, 40, Evenement::Signale { n, ok: false });
    assert_eq!(messages.len(), 1);
    let (n, sorte, _) = messages[0];
    assert_eq!(sorte, "fin");
    let (_, messages) = seule(&mut m, 50, Evenement::Signale { n, ok: true });
    assert!(messages.is_empty());
    assert!(m.de(&qui(B), 50).is_none());
}

#[test]
fn reponse_du_relais_pour_une_entree_annulee_ignoree() {
    let mut m = Appels::ouvrir(qui(A).ik);
    let essai = |actions: &[Action]| {
        let e = actions.iter().find_map(|a| match a {
            Action::Relais { essai, .. } => Some(*essai),
            _ => None,
        });
        e.expect("relais demandé")
    };
    let appeler = |demande| Evenement::Appeler {
        demande,
        qui: qui(B),
        video: false,
        direct: true,
    };
    let ancien = essai(&seule(&mut m, 0, appeler(1)).0);
    seule(&mut m, 0, Evenement::Raccrocher { qui: qui(B) });
    let nouveau = essai(&seule(&mut m, 0, appeler(2)).0);
    let media = |actions: &[Action]| {
        let e = actions.iter().filter_map(|a| match a {
            Action::Media { essai, .. } => Some(*essai),
            _ => None,
        });
        e.collect::<Vec<_>>()
    };
    let relais = |essai| Evenement::Relais {
        essai,
        relais: Some(relais(3600)),
    };
    assert!(media(&seule(&mut m, 0, relais(ancien)).0).is_empty());
    assert_eq!(media(&seule(&mut m, 0, relais(nouveau)).0), [nouveau]);
}

#[test]
fn micro_ou_camera_hors_appel_rien_raccrocher_les_remet() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, true), Ok(()));
    let changes = m.bouts[B].changes;
    m.ev(
        B,
        Evenement::Micro {
            qui: qui(A),
            actif: false,
        },
    );
    m.ev(
        B,
        Evenement::Camera {
            qui: qui(A),
            active: true,
        },
    );
    let b = m.vue(B, A);
    assert_eq!(
        (b.micro, b.camera, m.bouts[B].changes),
        (true, false, changes)
    );
    // Dans l'appel, puis raccroché : fini pour nous, même si l'autre ne le sait pas encore.
    m.decrocher(B, A);
    m.ev(
        A,
        Evenement::Micro {
            qui: qui(B),
            actif: false,
        },
    );
    m.liens.clear();
    m.raccrocher(A, B);
    let a = m.vue(A, B);
    assert_eq!((a.etat, a.debut), (Etat::Aucun, None));
    assert_eq!((a.micro, a.camera), (true, false));
}

#[test]
fn appeler_celui_avec_qui_on_est_deja_en_appel_rien_ne_change() {
    let (mut m, _) = forge();
    let avant = (m.envoyes.len(), m.bouts[A].medias.len());
    assert_eq!(m.appeler(A, B, false), Ok(()));
    assert_eq!((m.envoyes.len(), m.bouts[A].medias.len()), avant);
    assert_eq!(m.etat(A, B), Etat::Dans);
}

#[test]
fn reponse_de_la_conversation_rendue_au_bon_contact() {
    let mut m = Monde::nouveau(3);
    m.a_deux();
    m.bouts[B].tenir = true;
    // Pour A : une présence en route, la suivante en file. Pour C : un refus en route.
    m.ev(
        B,
        Evenement::Micro {
            qui: qui(A),
            actif: false,
        },
    );
    m.ev(
        B,
        Evenement::Micro {
            qui: qui(A),
            actif: true,
        },
    );
    m.forger(C, B, sonne([5; 16], 0));
    assert_eq!(m.bouts[B].tenus.len(), 2);
    let n = m.bouts[B].tenus[1];
    m.ev(B, Evenement::Signale { n, ok: true });
    assert_eq!(m.bouts[B].tenus.len(), 2, "rien de plus pour A");
    let n = m.bouts[B].tenus[0];
    m.ev(B, Evenement::Signale { n, ok: true });
    assert_eq!(m.bouts[B].tenus.len(), 3);
}

#[test]
fn appel_connu_par_un_seul_message_puis_plus_rien_oublie_tout_seul() {
    for message in [sonne([5; 16], 1), present([5; 16])] {
        let mut m = Monde::nouveau(2);
        m.forger(A, B, message);
        assert!(m.bouts[B].m.de(&qui(A), m.t).is_some());
        m.avancer(SONNERIE_MS + PRESENCE_PERDUE_MS);
        assert!(m.bouts[B].m.de(&qui(A), m.t).is_none());
        assert_eq!(m.bouts[B].reveil, None);
    }
}

#[test]
fn sonnerie_sans_presence_puis_fin_la_sonnerie_s_arrete_appel_manque() {
    let mut m = Monde::nouveau(2);
    m.forger(A, B, sonne([5; 16], 1));
    assert_eq!(m.son(B), Some(Son::Sonnerie));
    let fin = Message::AppelFin {
        appel: [5; 16],
        gratuit: false,
    };
    m.forger(A, B, fin);
    assert_eq!((m.son(B), m.vue(B, A).sonnerie), (None, None));
    assert_eq!(m.bouts[B].manques, [(qui(A), false)]);
}

#[test]
fn autre_appel_du_meme_contact_l_ancienne_connexion_est_fermee() {
    let (mut m, _) = forge();
    m.forger(A, B, present([0; 16]));
    assert_eq!(m.id(B), [0; 16]);
    // A suit et propose de nouveau : une connexion neuve, tout de suite.
    assert!(m.bouts[B].pcs[0].fermee && m.bouts[B].pcs.len() == 2);
}

#[test]
fn offre_recue_avec_une_adresse_directe_retiree_si_l_un_masque() {
    let mut m = Monde::nouveau(2);
    m.bouts[B].masquer = true;
    m.a_deux();
    let id = m.id(A);
    m.avancer(10_000);
    let offre = courte("AB").replace(IMAGE, &format!("a={HOTE}\r\na={RELAIS}\r\n{IMAGE}"));
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 0, 1, &offre));
    let recue = &m.pc(B).distante.as_ref().unwrap().1;
    assert!(recue.contains("typ relay") && !recue.contains("typ host"));
}

#[test]
fn sonnerie_repetee_la_fin_n_est_pas_repoussee() {
    let mut m = Monde::nouveau(2);
    m.forger(A, B, sonne([5; 16], 1));
    m.avancer(SONNERIE_MS - 1);
    m.forger(A, B, sonne([5; 16], 1));
    assert_eq!(m.vue(B, A).sonnerie, Some(false));
    m.avancer(1);
    assert_eq!(m.vue(B, A).sonnerie, None);
}

/// Le relais par défaut : une connexion directe demande l'accord des deux.
#[test]
fn directe_seulement_si_les_deux_le_demandent() {
    for (a, b) in [(true, true), (true, false), (false, true), (false, false)] {
        let mut m = Monde::nouveau(2);
        (m.bouts[A].masquer, m.bouts[B].masquer) = (!a, !b);
        m.a_deux();
        assert_eq!([m.pc(A).direct, m.pc(B).direct], [a && b; 2]);
    }
}

/// Chaque connexion a ses clés, une par sens, tirées au hasard et passées par la conversation :
/// l'autre reçoit la nôtre, jamais WebRTC.
#[test]
fn cles_du_son_echangees_par_la_conversation_neuves_a_chaque_connexion() {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    let (a, b) = (m.pc(A), m.pc(B));
    assert_eq!((a.cle_autre, b.cle_autre), (Some(b.cle), Some(a.cle)));
    assert_ne!(a.cle, b.cle);
    for p in [a, b] {
        assert!(p.distante.as_ref().unwrap().1.starts_with("v=0"));
    }
    let avant = a.cle;
    m.raccrocher(A, B);
    m.a_deux();
    assert_ne!(m.pc(A).cle, avant);
}

/// Sans clé, ou avec une clé mal écrite, rien n'est posé : jamais de repli sur WebRTC seul.
#[test]
fn description_sans_cle_refusee() {
    let mut m = Monde::nouveau(2);
    m.bouts[B].webrtc_muet = true;
    m.a_deux();
    let id = m.id(A);
    let nue = courte("AB");
    let nue = nue.split_once("\r\n").unwrap().1;
    let long = format!("cle:{}\r\n{nue}", "a".repeat(66));
    for x in [
        nue,
        &format!("cle:\r\n{nue}"),
        &format!("cle:{}\r\n{nue}", "zz".repeat(32)),
        &long,
    ] {
        m.forger(B, A, morceau(id, 0, SorteSignal::Reponse, 0, 1, x));
        assert!(m.pc(A).distante.is_none());
    }
    m.forger(
        B,
        A,
        morceau(id, 0, SorteSignal::Reponse, 0, 1, &courte("AB")),
    );
    assert_eq!(m.pc(A).cle_autre, Some([0xab; 32]));
}

/// Débit constant dans les deux sens, même si l'autre ne le demande pas.
#[test]
fn son_a_debit_constant() {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    for i in [A, B] {
        let sdp = &m.pc(i).distante.as_ref().unwrap().1;
        assert!(
            sdp.contains("a=fmtp:111 minptime=10;useinbandfec=1;cbr=1;usedtx=0\r\n"),
            "{sdp}"
        );
    }
}

// ------------------------------------------------------------ app modifiée, serveur menteur

fn offre_avec(son: &str) -> String {
    courte("AB").replace(SON, son)
}

/// Le volume de la voix voyage hors du chiffrement SRTP (RFC 6464 §4) : le relais le lirait. Il
/// n'est négocié ni à l'envoi ni à la réception ; le tri des pistes reste.
#[test]
fn volume_de_la_voix_jamais_envoye() {
    const NIVEAU: &str = "a=extmap:1 urn:ietf:params:rtp-hdrext:ssrc-audio-level";
    let son = format!("{SON}{NIVEAU}\r\na=rtpmap:111 opus/48000/2\r\n");
    let brut = offre_avec(&son);
    let (_, brut) = brut.split_once("\r\n").unwrap();
    assert!(!filtrer_sdp(brut, false).contains("audio-level"));
    let mid = "a=extmap:4 urn:ietf:params:rtp-hdrext:sdes:mid\r\n";
    assert_eq!(filtrer_sdp(mid, false), mid);
    assert_eq!(filtrer_sdp("a=extmap:4\r\n", false), "");
    let (mut m, id) = forge();
    m.avancer(10_000);
    m.forger(
        A,
        B,
        morceau(id, 1, SorteSignal::Offre, 0, 1, &offre_avec(&son)),
    );
    assert!(!m.pc(B).distante.as_ref().unwrap().1.contains("audio-level"));
}

/// Débit constant imposé à chaque charge opus : sans ligne `fmtp`, à deux, ou en majuscules.
#[test]
fn debit_constant_toujours_impose() {
    let sans = "a=rtpmap:111 opus/48000/2\r\n";
    let constant = format!("{sans}a=fmtp:111 cbr=1;usedtx=0\r\n");
    assert_eq!(filtrer_sdp(sans, false), constant);
    assert_eq!(filtrer_sdp(&constant, false), constant);
    let deux = "a=fmtp:111 a=1\r\na=rtpmap:111 opus/48000/2\r\na=rtpmap:112 OPUS/48000/2\r\n\
                a=fmtp:112 UseDTX=1; b=2\r\na=fmtp:96 usedtx=1\r\n";
    let attendu = "a=rtpmap:111 opus/48000/2\r\na=fmtp:111 a=1;cbr=1;usedtx=0\r\n\
                   a=rtpmap:112 OPUS/48000/2\r\na=fmtp:112 b=2;cbr=1;usedtx=0\r\na=fmtp:96 usedtx=1\r\n";
    assert_eq!(filtrer_sdp(deux, false), attendu);
}

/// Description d'un contact hostile, mille charges opus : réglages repris une fois chacun, sortie
/// jamais plus de trois fois l'entrée.
#[test]
fn description_hostile_filtree_sans_grossir() {
    let sdp = "a=rtpmap:1 opus\r\na=fmtp:1 x\r\n".repeat(1_000);
    let filtree = filtrer_sdp(&sdp, false);
    assert!(filtree.len() <= 3 * sdp.len(), "{}", filtree.len());
    assert_eq!(filtree.matches("x;").count(), 1_000);
}

/// Appel audio changé en appel vidéo juste avant « Décrocher » : la caméra reste fermée.
#[test]
fn sonnerie_audio_changee_en_video_la_camera_reste_fermee() {
    let mut m = Monde::nouveau(2);
    m.forger(A, B, sonne([5; 16], 1));
    assert_eq!(m.vue(B, A).sonnerie, Some(false));
    let (appel, gratuit) = ([5; 16], false);
    m.forger(A, B, Message::AppelFin { appel, gratuit });
    m.avancer(10_000);
    let (appel, video, pour) = ([6; 16], true, vec![1]);
    m.forger(A, B, Message::AppelSonne { appel, video, pour });
    assert_eq!(m.vue(B, A).sonnerie, Some(true));
    let (qui, video, direct) = (qui(A), false, false);
    m.ev(B, Evenement::Decrocher { qui, video, direct });
    assert!(!m.bouts[B].medias.last().unwrap().1);
}

/// Refusé, fini ou échu, le même appel ne ressonne pas ; un appel qui sonne n'empêche pas d'en
/// passer un : il est refusé.
#[test]
fn un_appel_sonne_une_fois_et_n_empeche_pas_d_appeler() {
    let mut m = Monde::nouveau(3);
    m.liens.insert((A, C));
    m.forger(B, A, sonne([5; 16], 0));
    m.ev(A, Evenement::Refuser { qui: qui(B) });
    m.forger(B, A, sonne([5; 16], 0));
    assert_eq!(m.vue(A, B).sonnerie, None);
    let (appel, gratuit) = ([5; 16], false);
    m.forger(B, A, Message::AppelFin { appel, gratuit });
    m.forger(B, A, sonne([5; 16], 0));
    assert_eq!(m.vue(A, B).sonnerie, None);
    m.avancer(10_000);
    m.forger(B, A, sonne([6; 16], 0));
    assert_eq!(m.vue(A, B).sonnerie, Some(false));
    assert_eq!(m.appeler(A, C, false), Ok(()));
    assert_eq!(m.vue(A, B).sonnerie, None);
    assert_eq!(m.vue(C, A).sonnerie, Some(false));
}

/// Micro coupé ou caméra éteinte pendant l'entrée : retenu, et dit à l'autre.
#[test]
fn micro_et_camera_coupes_pendant_l_entree_retenus() {
    let mut m = Monde::nouveau(2);
    m.bouts[B].micro_lent = true;
    assert_eq!(m.appeler(A, B, true), Ok(()));
    m.decrocher(B, A);
    assert_eq!(m.etat(B, A), Etat::Entree);
    let (qui, actif, active) = (qui(A), false, false);
    m.ev(B, Evenement::Micro { qui, actif });
    m.ev(B, Evenement::Camera { qui, active });
    let (essai, video) = m.bouts[B].en_attente.pop().unwrap();
    m.bouts[B].ouverts.push(essai);
    let camera = Some(video);
    m.ev(B, Evenement::Media { essai, camera });
    assert!(!m.vue(B, A).micro && !m.vue(B, A).camera);
    let autre = m.vue(A, B).autre.unwrap();
    assert!(autre.muet && !autre.video);
}

/// Notre propre clé renvoyée comme clé de l'autre, ou une clé nulle : refusée.
#[test]
fn cle_reflechie_ou_nulle_refusee() {
    for nulle in [false, true] {
        let mut m = Monde::nouveau(2);
        m.bouts[B].webrtc_muet = true;
        m.a_deux();
        let id = m.id(A);
        let cle = if nulle { [0; 32] } else { m.pc(A).cle };
        let hex: String = cle.iter().map(|b| format!("{b:02x}")).collect();
        let x = courte("AB").replace(&"ab".repeat(32), &hex);
        m.forger(B, A, morceau(id, 0, SorteSignal::Reponse, 0, 1, &x));
        assert!(m.pc(A).cle_autre.is_none());
    }
}

/// Candidats reçus plafonnés, description posée ou non.
#[test]
fn candidats_plafonnes_apres_la_description() {
    let (mut m, id) = forge();
    let x = serde_json::json!({ "c": RELAIS, "m": "0", "l": 0 }).to_string();
    for _ in 0..5000 {
        m.forger(A, B, morceau(id, 1, SorteSignal::Glace, 0, 1, &x));
    }
    assert_eq!(m.pc(B).candidats.len(), 64);
}

/// Morceaux de deux offres recollés (le serveur jette la fin de l'une et le début de l'autre) :
/// la clé de la première est posée avec la description de la seconde. Appel muet, rien d'ouvert.
#[test]
fn morceaux_de_deux_offres_recolles_appel_muet() {
    let (mut m, id) = forge();
    m.avancer(10_000);
    let (un, deux) = (
        courte("AB"),
        courte("CD").replace(&"ab".repeat(32), &"cd".repeat(32)),
    );
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 0, 2, &un[..70]));
    m.forger(A, B, morceau(id, 1, SorteSignal::Offre, 1, 2, &deux[70..]));
    let pc = m.pc(B);
    assert_eq!(pc.cle_autre, Some([0xab; 32]));
    assert!(pc.distante.as_ref().unwrap().1.contains("CD:CD"));
}

/// Fins de ligne piégées : aucune ligne à nous (coupée sur `\n`, comme libwebrtc) ne devient un
/// candidat direct ni une clé en clair ; un `\r` seul reste dans sa ligne, il n'est pas refusé.
#[test]
fn lignes_piegees() {
    for x in [
        format!("a={HOTE}\r\r\n"),
        format!("a={HOTE}\n"),
        format!("a={HOTE} typ relay\r\n"),
        format!("\r\na={HOTE}\n\n"),
    ] {
        assert!(!filtrer_sdp(&x, false).contains("192.168.1.20"), "{x:?}");
    }
    let seul = format!("a=x\ra={HOTE}\r\n");
    let f = filtrer_sdp(&seul, false);
    assert!(f.split('\n').all(|l| !l.starts_with("a=candidate")));
    assert!(f.contains("192.168.1.20"), "conservé dans la ligne a=x");
    let sain = courte("AB");
    let (_, sain) = sain.split_once("\r\n").unwrap();
    for mauvais in [
        "a=crypto:1 x\n",
        "a=crypto:1 x\r\r\n",
        "m=audio 9 RTP/AVP 0\n",
    ] {
        assert!(!description_saine(&filtrer_sdp(
            &format!("{sain}{mauvais}"),
            false
        )));
    }
}

/// Aucun message du contact n'ouvre le micro : seuls « Appeler » et « Décrocher » le font.
#[test]
fn micro_jamais_ouvert_par_un_message() {
    let mut m = Monde::nouveau(2);
    let id = [5; 16];
    for x in [
        present(id),
        sonne(id, 1),
        present([1; 16]),
        sonne([1; 16], 1),
    ] {
        m.forger(A, B, x);
        m.forger(
            A,
            B,
            morceau(id, 1, SorteSignal::Offre, 0, 1, &courte("AB")),
        );
        m.forger(
            A,
            B,
            morceau(id, 1, SorteSignal::Reponse, 0, 1, &courte("AB")),
        );
    }
    m.avancer(120_000);
    assert!(m.bouts[B].medias.is_empty() && m.bouts[B].pcs.is_empty());
}

/// D42-219 : chaque appel sonne, aussitôt après le précédent, qu'il ait été raccroché avant ou après
/// la réponse, refusé ou laissé sans réponse ; un appel manqué par appel non répondu.
#[test]
fn rappeler_sans_limite_tout_de_suite() {
    let mut m = Monde::nouveau(2);
    let mut manques = 0;
    for i in 0..200 {
        assert_eq!(m.appeler(A, B, false), Ok(()), "appel {i}");
        assert_eq!(m.son(A), Some(Son::Retour), "appel {i}");
        assert_eq!(m.son(B), Some(Son::Sonnerie), "appel {i}");
        match i % 5 {
            0 => m.raccrocher(A, B),
            1 => m.ev(B, Evenement::Refuser { qui: qui(A) }),
            2 => m.avancer(SONNERIE_MS),
            x => {
                m.decrocher(B, A);
                assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Dans; 2]);
                m.raccrocher(if x == 3 { A } else { B }, if x == 3 { B } else { A });
            }
        }
        manques += usize::from(matches!(i % 5, 0 | 2));
        assert_eq!([m.son(A), m.son(B)], [None; 2]);
        assert_eq!(m.bouts[B].manques.len(), manques);
        // La cadence des trames volatiles : ce qu'une personne met au moins à rappeler.
        m.avancer(3_000);
    }
}

/// L'autre est resté dans l'ancien appel (notre fin s'est perdue) : le nouvel appel le remplace.
#[test]
fn fin_perdue_le_nouvel_appel_remplace_l_ancien() {
    for _ in 0..12 {
        let mut m = Monde::nouveau(2);
        m.a_deux();
        m.lier();
        m.bouts[A].muet = true;
        m.raccrocher(A, B);
        m.avancer(21_000);
        m.bouts[A].muet = false;
        assert_eq!(m.etat(B, A), Etat::Dans);
        assert_eq!(m.appeler(A, B, false), Ok(()));
        assert_eq!((m.etat(B, A), m.id(A)), (Etat::Dans, m.id(B)));
        assert!(m.vue(A, B).autre.is_some() && !m.vue(A, B).appele);
    }
}

// ------------------------------------------------------------ trames perdues en route

#[test]
fn sonnerie_perdue_redite_elle_sonne_une_fois_et_l_appel_se_fait() {
    let mut m = Monde::nouveau(2);
    m.bouts[A].muet = true;
    assert_eq!(m.appeler(A, B, true), Ok(()));
    m.avancer(8000);
    assert!(m.bouts[B].sons.is_empty());
    // Réseau revenu : la redite sonne ; les suivantes ne prolongent rien.
    m.bouts[A].muet = false;
    m.avancer(2000);
    assert_eq!(
        (m.son(B), m.vue(B, A).sonnerie),
        (Some(Son::Sonnerie), Some(true))
    );
    m.avancer(10_000);
    m.decrocher(B, A);
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Dans; 2]);
    assert!(m.vue(A, B).autre.is_some() && !m.vue(A, B).appele);
    assert_eq!(m.bouts[B].sons, [Some(Son::Sonnerie), None]);
    let n = m.sortes(A, 0).iter().filter(|s| **s == "sonne").count();
    m.avancer(20_000);
    let apres = m.sortes(A, 0).iter().filter(|s| **s == "sonne").count();
    assert_eq!((n, apres), (5, 5), "plus de sonnerie une fois décroché");
}

#[test]
fn refus_perdu_redit_sans_ressonner() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.bouts[B].perdre = vec!["refus"];
    m.ev(B, Evenement::Refuser { qui: qui(A) });
    assert_eq!((m.son(B), m.vue(A, B).issue), (None, None));
    m.avancer(5000);
    let a = m.vue(A, B);
    assert_eq!((a.etat, a.issue), (Etat::Aucun, Some(Issue::Refus)));
    assert_eq!(m.bouts[B].sons, [Some(Son::Sonnerie), None]);
    assert!(m.bouts[B].manques.is_empty() && m.eteint(A));
}

#[test]
fn decroche_presence_perdue_redite_l_appelant_le_voit() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.avancer(1000);
    m.bouts[B].perdre = vec!["present"];
    m.decrocher(B, A);
    assert!(m.vue(A, B).appele && m.vue(A, B).autre.is_none());
    m.avancer(4000);
    assert!(!m.vue(A, B).appele && m.vue(A, B).autre.is_some());
    assert_eq!([m.son(A), m.son(B)], [None, None]);
}

#[test]
fn decroche_puis_raccroche_tout_perdu_l_appelant_ne_sonne_plus() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.bouts[B].muet = true;
    m.decrocher(B, A);
    m.avancer(1000);
    m.raccrocher(B, A);
    m.bouts[B].muet = false;
    assert!(m.vue(A, B).appele);
    m.avancer(4000);
    assert_eq!(m.vue(A, B).issue, Some(Issue::Refus));
    assert_eq!(m.bouts[B].sons, [Some(Son::Sonnerie), None, Some(Son::Fin)]);
}

#[test]
fn occupe_perdu_redit_un_seul_appel_manque() {
    let mut m = Monde::nouveau(3);
    m.a_deux();
    m.lier();
    m.bouts[B].perdre = vec!["refus", "refus"];
    assert_eq!(m.appeler(C, B, false), Ok(()));
    assert_eq!(m.vue(C, B).issue, None);
    m.avancer(10_000);
    assert_eq!(m.vue(C, B).issue, Some(Issue::Occupe));
    assert_eq!(m.bouts[B].manques, [(qui(C), false)]);
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Dans; 2]);
}

/// Occupé pendant l'appel, raccroché juste après : la redite ne fait pas sonner un appel déjà
/// compté comme manqué.
#[test]
fn occupe_perdu_puis_libre_ne_sonne_pas_apres_coup() {
    let mut m = Monde::nouveau(3);
    m.a_deux();
    m.lier();
    m.bouts[B].perdre = vec!["refus"];
    assert_eq!(m.appeler(C, B, false), Ok(()));
    m.raccrocher(B, A);
    m.avancer(5000);
    assert_eq!(m.vue(C, B).issue, Some(Issue::Occupe));
    assert_eq!((m.son(B), m.bouts[B].manques.len()), (None, 1));
}

/// Appels croisés, ralliement perdu : redit à la sonnerie suivante.
#[test]
fn appels_croises_ralliement_perdu_redit() {
    let mut m = Monde::nouveau(2);
    (m.bouts[A].muet, m.bouts[B].muet) = (true, true);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    assert_eq!(m.appeler(B, A, false), Ok(()));
    (m.bouts[A].muet, m.bouts[B].muet) = (false, false);
    m.bouts[A].perdre = vec!["present"];
    m.bouts[B].perdre = vec!["present"];
    m.avancer(15_000);
    for (i, j) in [(A, B), (B, A)] {
        let v = m.vue(i, j);
        assert!(v.autre.is_some() && !v.appele, "{i}");
        assert_eq!((m.son(i), v.issue), (None, None));
    }
}

/// Sonnerie redite sans fin par une app modifiée : 30 s au plus, un seul appel manqué, et nos
/// réponses restent à la cadence de la file.
#[test]
fn sonnerie_redite_sans_fin_ne_sonne_que_30_s() {
    let mut m = Monde::nouveau(2);
    let boucle = |m: &mut Monde, n: usize| {
        for _ in 0..n {
            m.forger(A, B, sonne([1; 16], 0));
            m.forger(A, B, sonne([1; 16], 1));
            m.avancer(100);
        }
    };
    boucle(&mut m, 299);
    assert_eq!(m.son(B), Some(Son::Sonnerie));
    boucle(&mut m, 300);
    assert_eq!(m.bouts[B].sons, [Some(Son::Sonnerie), None]);
    assert_eq!(m.bouts[B].manques.len(), 1);
    // Refusée : redite sans ressonner.
    m.forger(A, B, sonne([2; 16], 0));
    m.forger(A, B, sonne([2; 16], 1));
    m.ev(B, Evenement::Refuser { qui: qui(A) });
    let avant = m.envoyes.len();
    for _ in 0..600 {
        m.forger(A, B, sonne([2; 16], 0));
        m.forger(A, B, sonne([2; 16], 1));
        m.avancer(100);
    }
    assert!(m.sortes(B, avant).len() <= 12 + 90 + 2);
    assert_eq!(m.bouts[B].sons.len(), 4);
}

// ------------------------------------------------------------ relais en échec, appel fini

/// Décroche avec le relais en échec.
fn decrocher_sans_relais(m: &mut Monde) {
    m.bouts[B].relais = false;
    m.decrocher(B, A);
    m.bouts[B].relais = true;
}

#[test]
fn decroche_pendant_une_coupure_ressonne_avec_l_erreur_puis_l_appel_se_fait() {
    let mut m = Monde::nouveau(3);
    assert_eq!(m.appeler(A, B, true), Ok(()));
    for _ in 0..2 {
        decrocher_sans_relais(&mut m);
        let v = m.vue(B, A);
        assert_eq!((v.sonnerie, v.erreur), (Some(true), Some(Fin::Relais)));
        assert_eq!(
            (m.son(B), m.bouts[B].manques.len()),
            (Some(Son::Sonnerie), 0)
        );
        assert!(m.bouts[B].medias.is_empty() && !m.bouts[B].bail.is_some());
    }
    // Un autre contact lit « occupé ».
    assert_eq!(m.appeler(C, B, false), Ok(()));
    assert_eq!(m.vue(C, B).issue, Some(Issue::Occupe));
    m.decrocher(B, A);
    let v = m.vue(B, A);
    assert_eq!((v.etat, v.erreur, m.son(B)), (Etat::Dans, None, None));
    assert_eq!(m.etat(A, B), Etat::Dans);
    m.raccrocher(B, A);
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Aucun; 2]);
    assert!(m.eteint(A) && m.eteint(B));
}

#[test]
fn decroche_pendant_une_coupure_puis_refuse_l_appelant_le_voit() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    decrocher_sans_relais(&mut m);
    m.ev(B, Evenement::Refuser { qui: qui(A) });
    assert_eq!(m.vue(A, B).issue, Some(Issue::Refus));
    assert!(m.bouts[B].manques.is_empty() && m.son(B).is_none() && m.eteint(A));
}

/// L'appelant raccroche pendant que le relais est demandé.
#[test]
fn decroche_pendant_une_coupure_l_appelant_a_raccroche_appel_manque() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    let cx = Cx {
        t: m.t,
        maintenant: 0,
        alea: 0,
    };
    let decroche = Evenement::Decrocher {
        qui: qui(A),
        video: false,
        direct: true,
    };
    let mut essai = None;
    for a in m.bouts[B].m.traiter(&cx, decroche) {
        match a {
            Action::Relais { essai: e, .. } => essai = Some(e),
            a => m.faire(B, a, &mut VecDeque::new()),
        }
    }
    m.raccrocher(A, B);
    m.ev(
        B,
        Evenement::Relais {
            essai: essai.unwrap(),
            relais: None,
        },
    );
    assert_eq!(m.bouts[B].manques, [(qui(A), false)]);
    assert_eq!(
        (m.etat(B, A), m.vue(B, A).sonnerie, m.son(B)),
        (Etat::Aucun, None, None)
    );
}

#[test]
fn decroche_pendant_une_coupure_a_29_s_la_sonnerie_finit_a_30_s() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.bouts[A].perdre = vec!["fin"];
    m.avancer(29_000);
    decrocher_sans_relais(&mut m);
    m.avancer(999);
    assert_eq!(m.son(B), Some(Son::Sonnerie));
    m.avancer(1);
    assert_eq!((m.son(B), m.bouts[B].manques.len()), (None, 1));
    m.avancer(120_000);
    assert_eq!(m.bouts[B].manques.len(), 1);
}

#[test]
fn fin_perdue_redite_a_la_presence_suivante_rappeler_marche_aussitot() {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    m.lier();
    m.bouts[B].perdre = vec!["fin"];
    m.raccrocher(B, A);
    assert_eq!((m.etat(B, A), m.etat(A, B)), (Etat::Aucun, Etat::Dans));
    m.avancer(PRESENCE_MS);
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Aucun; 2]);
    assert!(m.eteint(A) && m.eteint(B));
    assert_eq!(m.appeler(B, A, false), Ok(()));
    assert_eq!(m.son(A), Some(Son::Sonnerie));
}

/// Fin perdue en route : la connexion WebRTC se coupe chez l'autre (quelques secondes), il redit sa
/// présence, et notre fin lui est redite.
#[test]
fn fin_perdue_redite_des_que_la_connexion_se_coupe() {
    for etat in [EtatLien::Coupe, EtatLien::Echec, EtatLien::Ferme] {
        for (part, reste) in [(A, B), (B, A)] {
            let mut m = Monde::nouveau(2);
            m.a_deux();
            m.lier();
            m.avancer(7_000);
            m.bouts[part].perdre = vec!["fin"];
            m.raccrocher(part, reste);
            assert_eq!(m.etat(reste, part), Etat::Dans);
            m.avancer(2_000);
            m.lien(reste, part, etat);
            assert_eq!(m.etat(reste, part), Etat::Aucun, "{etat:?}");
            assert_eq!(m.bouts[reste].sons.last(), Some(&Some(Son::Fin)));
            assert!(m.eteint(reste) && m.bouts[reste].bail.is_none());
        }
    }
}

/// Lien direct coupé et présence muette 16 s, lien jamais établi compris : l'autre a disparu.
#[test]
fn autre_disparu_raccroche_16_s_apres_la_coupure() {
    for lie in [true, false] {
        for (part, reste) in [(A, B), (B, A)] {
            let mut m = Monde::nouveau(2);
            m.a_deux();
            if lie {
                m.lier();
                m.avancer(22_000);
            }
            m.bouts[part].muet = true;
            if lie {
                m.lien(reste, part, EtatLien::Coupe);
            }
            m.avancer(ABSENT_MS - 1);
            assert_eq!(m.etat(reste, part), Etat::Dans);
            m.avancer(1);
            let v = m.vue(reste, part);
            assert_eq!((v.etat, v.erreur), (Etat::Aucun, Some(Fin::Seul)));
            assert!(m.eteint(reste) && m.bouts[reste].bail.is_none());
        }
    }
}

/// Coupé d'un seul côté : l'autre répond, l'appel reste.
#[test]
fn lien_coupe_d_un_seul_cote_l_appel_reste() {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    m.lier();
    m.avancer(22_000);
    m.lien(B, A, EtatLien::Coupe);
    m.avancer(120_000);
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Dans; 2]);
}

/// Raccroché : fermé chez l'autre au même instant, micro et caméra lâchés, tonalité de fin.
#[test]
fn raccroche_ferme_l_appel_chez_l_autre_aussitot() {
    for (part, reste) in [(A, B), (B, A)] {
        let mut m = Monde::nouveau(2);
        assert_eq!(m.appeler(A, B, true), Ok(()));
        m.decrocher(B, A);
        m.lier();
        m.avancer(60_000);
        let t = m.t;
        m.raccrocher(part, reste);
        assert_eq!((m.t, m.etat(reste, part)), (t, Etat::Aucun));
        assert_eq!(m.bouts[reste].sons.last(), Some(&Some(Son::Fin)));
        assert!(m.eteint(reste) && m.bouts[reste].bail.is_none());
        assert_eq!(m.bouts[reste].m.permis(), Default::default());
    }
}

/// Raccroché pendant l'ouverture du micro, au décroché : l'appelant le voit, rien n'est manqué.
#[test]
fn decroche_puis_raccroche_avant_le_micro_l_appelant_le_voit() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.bouts[B].micro_lent = true;
    m.decrocher(B, A);
    assert!(m.bouts[B].bail.is_some());
    m.raccrocher(B, A);
    assert!(!m.bouts[B].bail.is_some() && m.bouts[B].manques.is_empty());
    assert_eq!(m.vue(A, B).issue, Some(Issue::Refus));
}

// ------------------------------------------------------------ micro permis, sons

/// Micro jamais ouvert ni refusé par l'app : permission retirée après une minute.
#[test]
fn micro_permis_une_minute_au_plus_sans_reponse_de_l_app() {
    let mut m = Monde::nouveau(2);
    m.bouts[A].micro_lent = true;
    assert_eq!(m.appeler(A, B, true), Ok(()));
    assert!(m.bouts[A].bail.is_some());
    m.avancer(ENTREE_MS - 1);
    assert!(m.bouts[A].bail.is_some());
    m.avancer(1);
    assert!(!m.bouts[A].bail.is_some());
    assert_eq!(
        (m.etat(A, B), m.vue(A, B).erreur),
        (Etat::Aucun, Some(Fin::Micro))
    );
    // Ouvert trop tard : lâché.
    let (essai, _) = m.bouts[A].en_attente.remove(0);
    m.bouts[A].ouverts.push(essai);
    m.ev(
        A,
        Evenement::Media {
            essai,
            camera: Some(true),
        },
    );
    assert!(m.eteint(A) && !m.bouts[A].bail.is_some());
}

/// La permission est un bail de 3 s, redonné chaque seconde tant que l'appel vit, pendant l'entrée
/// comprise ; plus rien de la machine : il échoit. Raccroché : retiré tout de suite.
#[test]
fn permission_du_micro_un_bail_court_redonne_tant_que_l_appel_vit() {
    let mut m = Monde::nouveau(2);
    m.bouts[A].micro_lent = true;
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.avancer(10_000);
    assert_eq!(m.bouts[A].bail, Some(m.t + BAIL_MS));
    m.bouts[A].micro_lent = false;
    let mut m = Monde::nouveau(2);
    m.a_deux();
    let debut = m.t;
    for ms in [999, 1, 60_000, 500] {
        m.avancer(ms);
        for i in [A, B] {
            let redit = (m.t - debut) / BAIL_REDIT_MS * BAIL_REDIT_MS;
            assert_eq!(m.bouts[i].bail, Some(debut + redit + BAIL_MS));
        }
    }
    m.raccrocher(A, B);
    assert_eq!([m.bouts[A].bail, m.bouts[B].bail], [None; 2]);
    let reveils = m.bouts[A].reveils;
    m.avancer(60_000);
    assert!(m.bouts[A].reveils - reveils < 3, "plus rien à redonner");
}

/// Machine tenue plus longtemps que le bail (calcul long, téléphone lent) : l'app a coupé le son à
/// l'échéance ; au réveil un bail neuf le rend, le micro n'est jamais lâché.
#[test]
fn bail_echu_puis_redonne_l_appel_continue() {
    let mut m = Monde::nouveau(2);
    m.a_deux();
    let laches = m.bouts[A].laches.len();
    m.t += BAIL_MS + 5_000;
    assert!(m.bouts[A].bail < Some(m.t));
    m.avancer(0);
    assert_eq!(m.bouts[A].bail, Some(m.t + BAIL_MS));
    assert_eq!(
        (m.etat(A, B), m.bouts[A].laches.len()),
        (Etat::Dans, laches)
    );
}

#[test]
fn sons_un_seul_a_la_fois_fin_jouee_une_fois_des_deux_cotes() {
    let (retour, sonnerie, fin) = (Some(Son::Retour), Some(Son::Sonnerie), Some(Son::Fin));
    // Décroché puis raccroché.
    let mut m = Monde::nouveau(3);
    m.a_deux();
    m.lier();
    // Occupé pour un autre : rien ne change pour nous.
    assert_eq!(m.appeler(C, B, false), Ok(()));
    assert_eq!(m.bouts[C].sons, [retour, Some(Son::Occupe)]);
    m.raccrocher(B, A);
    assert_eq!(m.bouts[A].sons, [retour, None, fin]);
    assert_eq!(m.bouts[B].sons, [sonnerie, None, fin]);
    // Sans réponse : indisponible chez l'appelant, silence chez l'appelé.
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.avancer(SONNERIE_MS);
    assert_eq!(m.bouts[A].sons, [retour, Some(Son::Indisponible)]);
    assert_eq!(m.bouts[B].sons, [sonnerie, None]);
    // Refusé : fin chez l'appelant ; raccroché avant la réponse : silence.
    for refuse in [true, false] {
        let mut m = Monde::nouveau(2);
        assert_eq!(m.appeler(A, B, false), Ok(()));
        if refuse {
            m.ev(B, Evenement::Refuser { qui: qui(A) });
        } else {
            m.raccrocher(A, B);
        }
        let dit = if refuse { fin } else { None };
        assert_eq!(m.bouts[A].sons, [retour, dit]);
        assert_eq!(m.bouts[B].sons, [sonnerie, None]);
    }
    // Coupure définitive en appel : chacun entend la fin une fois.
    let mut m = Monde::nouveau(2);
    m.a_deux();
    (m.bouts[A].muet, m.bouts[B].muet) = (true, true);
    m.avancer(PRESENCE_PERDUE_MS + SEUL_MS + 10_000);
    for i in [A, B] {
        assert_eq!(m.bouts[i].sons.iter().filter(|s| **s == fin).count(), 1);
        assert!(!m.bouts[i].bail.is_some() && m.eteint(i));
    }
}

// ------------------------------------------------------------ contact caché

fn taire(m: &mut Monde, i: usize, caches: &[usize]) {
    let caches = caches.iter().map(|j| qui(*j).ik).collect();
    m.ev(
        i,
        Evenement::Taire {
            identite: None,
            caches,
        },
    );
}

/// Tout ce que l'appelant voit, entend, envoie et reçoit, de l'appel à une minute après.
fn cote_appelant(prepare: impl FnOnce(&mut Monde), video: bool) -> (Vec<String>, Monde) {
    let mut m = Monde::nouveau(3);
    prepare(&mut m);
    m.envoyes.clear();
    let debut = m.t;
    assert_eq!(m.appeler(A, B, video), Ok(()));
    let mut vu = Vec::new();
    while m.t < debut + SONNERIE_MS + 60_000 {
        vu.push(format!("{:?} {:?}", m.vue(A, B), m.bouts[A].sons));
        m.avancer(500);
    }
    for (de, vers, x) in &m.envoyes {
        if *de == A {
            vu.push(sorte(x).to_owned());
        } else if *vers == A {
            vu.push(format!("reçu {}", sorte(x)));
        }
    }
    (vu, m)
}

/// Caché, téléphone éteint ou sans réponse : l'appelant ne voit aucune différence, même pendant un autre appel.
#[test]
fn contact_cache_l_appelant_ne_voit_rien_de_plus() {
    for video in [false, true] {
        let (eteint, _) = cote_appelant(|m| m.bouts[A].muet = true, video);
        let (sans_reponse, _) = cote_appelant(|_| (), video);
        let (cache, m) = cote_appelant(|m| taire(m, B, &[A]), video);
        assert_eq!(cache, eteint);
        assert_eq!(cache, sans_reponse);
        assert!(m.bouts[B].sons.is_empty() && m.bouts[B].m.de(&qui(A), m.t).is_none());
        assert_eq!(m.bouts[B].manques, [(qui(A), video)]);
        let (occupe, m) = cote_appelant(
            |m| {
                taire(m, B, &[A]);
                assert_eq!(m.appeler(C, B, false), Ok(()));
                m.decrocher(B, C);
                m.bouts[A].sons.clear();
            },
            video,
        );
        assert_eq!(occupe, eteint);
        assert_eq!(m.etat(B, C), Etat::Dans);
        assert_eq!(m.bouts[B].manques, [(qui(A), video)]);
    }
}

#[test]
fn contact_cache_ne_gene_pas_les_autres_appels() {
    let mut m = Monde::nouveau(3);
    taire(&mut m, B, &[A]);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    assert_eq!(m.appeler(C, B, false), Ok(()));
    assert_eq!(m.vue(B, C).sonnerie, Some(false));
    m.raccrocher(A, B);
    assert_eq!(m.bouts[B].manques, [(qui(A), false)]);
    m.decrocher(B, C);
    assert_eq!([m.etat(C, B), m.etat(B, C)], [Etat::Dans; 2]);
}

/// Le code tapé pendant la sonnerie : elle se montre jusqu'à son heure, et l'appel peut se faire.
#[test]
fn contact_montre_pendant_la_sonnerie() {
    let mut m = Monde::nouveau(2);
    taire(&mut m, B, &[A]);
    assert_eq!(m.appeler(A, B, true), Ok(()));
    m.avancer(20_000);
    assert!(m.bouts[B].sons.is_empty());
    taire(&mut m, B, &[]);
    assert_eq!(
        (m.son(B), m.vue(B, A).sonnerie),
        (Some(Son::Sonnerie), Some(true))
    );
    m.decrocher(B, A);
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Dans; 2]);
    assert!(m.bouts[B].manques.is_empty());

    // Sans réponse, elle finit à 30 s de l'appel, et un seul manqué est dit.
    let mut m = Monde::nouveau(2);
    taire(&mut m, B, &[A]);
    assert_eq!(m.appeler(A, B, true), Ok(()));
    m.avancer(20_000);
    taire(&mut m, B, &[]);
    m.avancer(10_000);
    assert_eq!((m.son(B), m.vue(A, B).issue), (None, Some(Issue::Absent)));
    assert_eq!(m.bouts[B].manques, [(qui(A), true)]);
    m.avancer(60_000);
    assert_eq!(m.bouts[B].manques.len(), 1);
}

/// Recaché pendant que ça sonne : plus rien ici, rien de dit à l'appelant. Dans l'appel, rien ne change.
#[test]
fn contact_recache_pendant_la_sonnerie_ou_l_appel() {
    let mut m = Monde::nouveau(2);
    assert_eq!(m.appeler(A, B, false), Ok(()));
    m.avancer(10_000);
    let avant = m.envoyes.len();
    taire(&mut m, B, &[A]);
    assert_eq!((m.son(B), m.vue(B, A).sonnerie), (None, None));
    assert!(m.bouts[B].manques.is_empty());
    assert!(m.sortes(B, avant).is_empty());
    m.avancer(20_000);
    assert!(m.sortes(B, avant).is_empty());
    assert_eq!(m.vue(A, B).issue, Some(Issue::Absent));
    assert_eq!(m.bouts[B].manques, [(qui(A), false)]);

    taire(&mut m, B, &[]);
    m.a_deux();
    taire(&mut m, B, &[A]);
    m.avancer(1_000);
    assert_eq!([m.etat(A, B), m.etat(B, A)], [Etat::Dans; 2]);
    m.raccrocher(A, B);
    assert_eq!(m.etat(B, A), Etat::Aucun);
}
