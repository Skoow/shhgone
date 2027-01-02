//! Le vrai moteur face au vrai serveur : des téléphones simulés, `App` entière, parlent en HTTP et en
//! WebSocket au binaire Go, et en UDP au relais des appels, lancés ici avec des données jetables ; puis
//! « le serveur ne voit rien ». CES ESSAIS BLOQUENT TOUTE MISE EN LIGNE.
//!
//! `SHH_SERVEUR`, `SHH_RELAIS` : chemins des binaires (`make test-moteur-serveur`) ; absents, l'essai
//! est sauté.
#[path = "reel/canal.rs"]
mod canal;
#[path = "reel/compte.rs"]
mod compte;
#[path = "reel/demandes.rs"]
mod demandes;
#[path = "reel/fichier.rs"]
mod fichier;
#[path = "reel/groupe.rs"]
mod groupe;
#[path = "reel/moment.rs"]
mod moment;
#[path = "reel/relais.rs"]
mod relais;
#[path = "reel/serveur.rs"]
mod serveur;
#[path = "reel/sessions.rs"]
mod sessions;
#[path = "reel/telephone.rs"]
mod telephone;

use compte::Compte;
use serde_json::Value;
use serveur::{Aiguille, ENTETES, Fouille, Serveur, hex};
use shhdrop_core::compte::pseudo_canon;
use shhdrop_core::encoding::b64u;
use shhdrop_core::kdf::hkdf;
use shhdrop_messagerie::annuaire::{Contestation, EtatLimite, Niveau};
use shhdrop_messagerie::app::Evenement;
use shhdrop_messagerie::appels::{self, Etat, Lien, Qui, Vue};
use shhdrop_messagerie::coffres::{Categorie, GesteCategorie, Jeu, Prive, Sorte};
use shhdrop_messagerie::contacts;
use shhdrop_messagerie::conversations::{self, Remise};
use shhdrop_messagerie::discussions::{self, Acte, Corps, Etat as Suite, Invite, Ligne, Neuf};
use shhdrop_messagerie::fichiers::Transfert;
use shhdrop_messagerie::maintenance;
use shhdrop_messagerie::suppression::annoncee;
use shhdrop_salon::{
    GesteGroupe, IdentiteCompte, Motif, SortePiece, TAILLE_TEXTE_SCELLE, TAILLES4, boite_demandes,
    cles_boite, empreinte_lecteur, sceller_photo, taille4,
};
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::time::{Duration, Instant};
use telephone::{ADRESSE, Id, Ik, Rendu, SDP, Soi, Tel, de, du_fil};
use zeroize::Zeroizing;

type D = discussions::Evenement;
type C = contacts::Evenement;
type V = conversations::Evenement;
type P = appels::Evenement;

const PSEUDOS: [&str; 3] = ["AnaRepereQz8", "BeaRepereWk3", "ZoeRepereXv4"];
const PSEUDO_AJOUTE: &str = "VeloRepereJt5";
const NOM_AJOUTE: &str = "NomRepereVeloHx7";
const SON: &str = "son-repere-de-l-appel-vk58";
const NOM_FICHIER: &str = "bilan-repere-hx41.pdf";
const TYPE_FICHIER: &str = "application/x-repere-qwz81";
const CONTENU: &str = "contenu-repere-du-fichier-pn27";
const UNE_HEURE: u8 = 3;
const SEPT_JOURS: u8 = 5;

/// Une identité d'un téléphone.
#[derive(Clone, Copy)]
struct Voix {
    tel: usize,
    soi: Soi,
    ik: Ik,
}

struct Monde {
    srv: Serveur,
    tels: Vec<Tel>,
    debut: Instant,
    /// Temps sauté (ms), à l'horloge monotone des téléphones : le serveur n'en sait rien.
    saut: u64,
    constat: Instant,
    /// Tout ce que les personnes ont écrit.
    textes: Vec<String>,
}

impl Monde {
    /// Serveur et relais lancés ; rien : pas de binaires, l'essai est sauté.
    fn lancer() -> Option<Self> {
        Self::lancer_avec(false)
    }

    fn lancer_avec(signalements: bool) -> Option<Self> {
        let l = ["SHH_SERVEUR", "SHH_RELAIS"].map(std::env::var_os);
        let [Some(serveur), Some(relais)] = l else {
            let ci = std::env::var_os("CI").is_some();
            assert!(!ci, "SHH_SERVEUR ou SHH_RELAIS absent dans la CI");
            eprintln!("SAUTÉ : SHH_SERVEUR ou SHH_RELAIS absent (make test-moteur-serveur)");
            return None;
        };
        Some(Monde {
            srv: Serveur::lancer(serveur.as_ref(), relais.as_ref(), signalements),
            tels: Vec::new(),
            debut: Instant::now(),
            saut: 0,
            constat: Instant::now(),
            textes: Vec::new(),
        })
    }

    fn etape(&self, x: &str) {
        eprintln!("{:>6} ms  {x}", self.debut.elapsed().as_millis());
    }

    fn voie(&self, v: Voix) -> fichier::Voie<'_> {
        let (srv, compte) = (&self.srv, &self.tels[v.tel].compte);
        let passe = compte.laissez_passer(srv);
        fichier::Voie { srv, passe }
    }

    fn heure(&self, v: Voix) -> u64 {
        self.tels[v.tel].m.heure(self.t()).unwrap()
    }

    fn t(&self) -> u64 {
        self.debut.elapsed().as_millis() as u64 + self.saut
    }

    fn ev(&mut self, i: usize, e: Evenement) {
        let t = self.t();
        self.tels[i].traiter(&self.srv, t, e);
    }

    /// Ce qui est arrivé, les réveils, les réponses de l'app ; faux : plus rien à faire.
    fn pas(&mut self) -> bool {
        let mut fait = false;
        let cote = self.srv.cote.borrow_mut().pop_front();
        if let Some((n, m)) = cote.or_else(|| self.srv.recevoir(Duration::ZERO)) {
            // Celle d'une connexion quittée se perd.
            fait = true;
            let _ = self.tels.iter_mut().any(|x| x.arrivee(n, &m));
        }
        let t = self.t();
        let constat = self.constat.elapsed() > Duration::from_millis(500);
        if constat {
            self.constat = Instant::now();
        }
        for i in 0..self.tels.len() {
            if self.tels[i].reveil.take_if(|a| *a <= t).is_some() {
                self.ev(i, Evenement::Heure);
            }
            while let Some(e) = self.tels[i].file.pop_front() {
                fait = true;
                self.ev(i, e);
            }
            self.tels[i].surveiller(&self.srv, t);
            if constat {
                let e = self.tels[i].constat();
                self.ev(i, e);
            }
        }
        fait
    }

    fn attendre(&mut self, quoi: &str, mut vrai: impl FnMut(&mut Self) -> bool) {
        let fin = Instant::now() + Duration::from_secs(40);
        loop {
            while self.pas() {}
            if vrai(self) {
                return;
            }
            assert!(Instant::now() < fin, "jamais arrivé : {quoi}");
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    /// Une demande à la machine, et sa réponse.
    fn demande(&mut self, i: usize, quoi: &str, e: impl FnOnce(u64) -> Evenement) -> Rendu {
        let n = self.tels[i].numero();
        self.ev(i, e(n));
        self.attendre(quoi, |m| m.tels[i].rendus.contains_key(&n));
        self.tels[i].rendus.remove(&n).unwrap()
    }

    fn faire(&mut self, i: usize, quoi: &str, e: impl FnOnce(u64) -> Evenement) {
        match self.demande(i, quoi, e) {
            Rendu::Fait(r) => assert_eq!(r, Ok(()), "{quoi}"),
            Rendu::Dit(r) => assert!(r.is_ok(), "{quoi} : {:?}", r.err()),
            _ => {}
        }
    }

    // ---------------------------------------------------------------- compte

    /// Compte neuf, dont le coffre privé commence par `prive` ; l'ouverture écrit son entrée.
    fn inscrire(&mut self, pseudo: &str, prive: &Prive) -> Voix {
        let compte = Compte::inscrire(&self.srv, pseudo, prive);
        self.tels.push(Tel::nouveau(compte));
        let i = self.tels.len() - 1;
        self.ouvrir(i);
        self.voix(i, None)
    }

    fn voix(&self, tel: usize, soi: Soi) -> Voix {
        let c = self.tels[tel].conversations(soi).unwrap();
        let ik = *c.identite().certificat().ik();
        Voix { tel, soi, ik }
    }

    fn ouvrir(&mut self, i: usize) {
        self.faire(i, "ouverture", |demande| Evenement::Ouvrir { demande });
        let p = self.tels[i].m.contacts().and_then(|c| c.prive()).unwrap();
        for id in p.identites.iter().map(|x| x.id).collect::<Vec<_>>() {
            let demande = self.tels[i].numero();
            let e = self.tels[i].ouverture(demande, id);
            self.ev(i, e);
            self.attendre("identité ouverte", |m| {
                m.tels[i].rendus.contains_key(&demande)
            });
        }
    }

    // -------------------------------------------------------------- contacts

    fn chercher(&mut self, v: Voix, pseudo: &str) -> Option<contacts::Resultat> {
        let pseudo = pseudo.to_owned();
        let e = |demande| de(v.soi, C::Chercher { demande, pseudo });
        match self.demande(v.tel, "recherche", e) {
            Rendu::Trouve(r) => r,
            _ => unreachable!(),
        }
    }

    /// Demande à la fiche trouvée ; `Err` : refusée par le moteur.
    fn demander(&mut self, v: Voix, a: contacts::Resultat, message: &str) -> Result<(), String> {
        let message = message.to_owned();
        self.textes.push(message.clone());
        let r = self.demande(v.tel, "demande de contact", |demande| {
            let malgre_ik = false;
            let e = C::Demander {
                demande,
                a,
                message,
                malgre_ik,
            };
            de(v.soi, e)
        });
        let Rendu::Fait(r) = r else { unreachable!() };
        r
    }

    fn relever(&mut self, v: Voix) -> Vec<contacts::DemandeRecue> {
        let e = |demande| de(v.soi, C::Relever { demande });
        match self.demande(v.tel, "relève", e) {
            Rendu::Relevees(l) => l,
            _ => unreachable!(),
        }
    }

    fn accepter(&mut self, v: Voix, n: u64) {
        let e = |demande| de(v.soi, C::Accepter { demande, n });
        self.faire(v.tel, "accepter", e);
    }

    fn lier(&mut self, v: Voix, w: Voix, pseudo: &str) {
        let a = self.chercher(v, pseudo).expect("introuvable");
        let message = format!("bonjour-repere-{pseudo}");
        assert_eq!(self.demander(v, a, &message), Ok(()));
        let l = self.relever(w);
        assert_eq!(l.len(), 1);
        assert_eq!((l[0].ik, &l[0].message), (v.ik, &message));
        self.accepter(w, l[0].n);
        self.attendre("contacts des deux côtés", |m| {
            m.lies(v, w) && m.lies(w, v)
        });
    }

    fn lies(&self, v: Voix, w: Voix) -> bool {
        let c = self.tels[v.tel].conversations(v.soi);
        c.is_some_and(|c| c.en_conversation(&w.ik))
    }

    // ----------------------------------------------------------- discussions

    fn fil(&self, v: Voix, w: Voix) -> Vec<&Ligne> {
        let d = self.tels[v.tel].discussions(v.soi);
        d.map_or(Vec::new(), |d| d.fil(&w.ik).collect())
    }

    /// Textes du fil de `v` avec `w`, dans l'ordre ; ceux de `w` seulement, ou les siens.
    fn lus(&self, v: Voix, w: Voix, moi: bool) -> Vec<&str> {
        let l = self.fil(v, w).into_iter().filter(|l| l.moi == moi);
        l.filter_map(|l| match &l.corps {
            Corps::Texte { x, .. } => Some(x.as_str()),
            _ => None,
        })
        .collect()
    }

    fn dire(&mut self, v: Voix, w: Voix, quoi: Neuf, minuteur: u8) -> Id {
        let ik = w.ik;
        let r = self.demande(v.tel, "envoi", |demande| {
            let e = D::Envoyer {
                demande,
                ik,
                quoi,
                minuteur,
            };
            du_fil(v.soi, e)
        });
        match r {
            Rendu::Dit(Ok(Some(id))) => id,
            Rendu::Dit(Err(e)) => panic!("message refusé : {e:?}"),
            _ => unreachable!(),
        }
    }

    fn ecrire(&mut self, v: Voix, w: Voix, x: &str, minuteur: u8) -> Id {
        self.textes.push(x.to_owned());
        let x = Zeroizing::new(x.to_owned());
        self.dire(v, w, Neuf::Texte { x, cite: None }, minuteur)
    }

    fn agir(&mut self, v: Voix, w: Voix, id: Id, acte: Acte) {
        let ik = w.ik;
        self.faire(v.tel, "geste sur un message", |demande| {
            let e = D::Agir {
                demande,
                ik,
                id,
                acte,
            };
            du_fil(v.soi, e)
        });
    }

    /// Fichier de `v` à `w`, l'app tuée après le premier segment : le reste seul repart, puis le
    /// message. Rend ce dernier, un bout du chiffré (lui, le serveur l'a) et ce qui ouvre le fichier.
    fn envoyer_fichier(
        &mut self,
        v: Voix,
        w: Voix,
        contenu: &[u8],
    ) -> (Id, Aiguille, Vec<Aiguille>) {
        let piece = serveur::alea();
        let tel = &mut self.tels[v.tel];
        tel.garder(v.soi, w.ik, piece, contenu.to_vec());
        tel.passent = Some(1);
        let quoi = Neuf::Fichier {
            piece,
            nom: Zeroizing::new(NOM_FICHIER.into()),
            mime: TYPE_FICHIER.into(),
            taille: contenu.len() as u64,
            sorte: SortePiece::Fichier,
            duree_ms: None,
        };
        let (avant, debut) = (self.srv.trames.borrow().len(), self.srv.http.borrow().len());
        let id = self.dire(v, w, quoi, SEPT_JOURS);
        self.attendre("un segment parti", |m| m.tels[v.tel].passent == Some(0));
        self.tuer_app(v.tel);
        self.attendre("message du fichier reçu", |m| m.ligne(w, v, id).is_some());

        let Corps::Piece(p) = &self.ligne(v, w, id).unwrap().corps else {
            panic!("pas un fichier")
        };
        let Transfert::Envoi { k, pret: true, .. } = &p.transfert else {
            panic!("{:?}", p.transfert)
        };
        let (r, k) = (p.r.as_bytes(), k.as_bytes());
        let (contenu, element) = ("shhdrop/v2/contenu", "shhdrop/v2/element");
        let secrets = vec![
            Aiguille::octets("graine du fichier", r),
            Aiguille::octets("clé du fichier", &*hkdf::<32>(r, contenu)),
            Aiguille::octets("graine d'un élément", k),
            Aiguille::octets("clé d'un élément", &*hkdf::<32>(k, element)),
        ];
        let vus = self.srv.http.borrow();
        let envois = vus[debut..]
            .iter()
            .filter(|e| e.octets.starts_with(b"PUT /api/boxes/files/"));
        let envois: Vec<_> = envois.collect();
        let chemins: BTreeSet<_> = envois.iter().map(|e| &e.chemin).collect();
        assert_eq!((envois.len(), chemins.len()), (3, 3), "un segment reparti");
        let dernier = vus.iter().rposition(|e| e.chemin == envois[2].chemin);
        let trames = self.srv.trames.borrow();
        let depot = trames[avant..].iter().find(|t| t.octets[0] == 0x02);
        assert!(
            depot.unwrap().requetes > dernier.unwrap(),
            "message avant son fichier"
        );
        let o = &envois[1].octets;
        let extrait = Aiguille::octets("chiffré du fichier", &o[o.len() / 2..][..64]);
        (id, extrait, secrets)
    }

    /// `v` télécharge, l'app tuée après le premier segment.
    fn recevoir_fichier(&mut self, v: Voix, w: Voix, id: Id) {
        self.tels[v.tel].passent = Some(1);
        self.agir(v, w, id, Acte::Telecharger);
        self.attendre("un segment reçu", |m| m.tels[v.tel].passent == Some(0));
        self.tuer_app(v.tel);
        self.attendre("fichier entier", |m| {
            let l = m.ligne(v, w, id).unwrap();
            matches!(&l.corps, Corps::Piece(p) if p.transfert == Transfert::Recue)
        });
    }

    fn tuer_app(&mut self, i: usize) {
        self.tels[i].couper();
        self.tels[i].relancer();
        (self.tels[i].reseau, self.tels[i].passent) = (true, None);
        self.ouvrir(i);
    }

    /// `v` a tout à l'écran.
    fn voir(&mut self, v: Voix, w: Voix) {
        let l = self.fil(v, w).into_iter().filter(|l| !l.moi);
        let (ids, ik) = (l.map(|l| l.id).collect(), w.ik);
        self.ev(v.tel, du_fil(v.soi, D::Vus { ik, ids }));
    }

    fn ligne(&self, v: Voix, w: Voix, id: Id) -> Option<&Ligne> {
        self.fil(v, w).into_iter().find(|l| l.id == id)
    }

    /// Le message est arrivé chez le serveur, dit par son accusé.
    fn depose(&self, v: Voix, w: Voix, id: Id) -> bool {
        let Some(Suite::Confie(envoi)) = self.ligne(v, w, id).map(|l| l.etat) else {
            return false;
        };
        let c = self.tels[v.tel].conversations(v.soi).unwrap();
        matches!(c.remise(&envoi, self.heure(v)), Remise::Depose)
    }

    /// Un texte dans chaque sens, reçu et vu : la discussion marche.
    fn echanger(&mut self, v: Voix, w: Voix, x: &str) {
        for (v, w, x) in [(v, w, format!("{x}-aller")), (w, v, format!("{x}-retour"))] {
            let id = self.ecrire(v, w, &x, SEPT_JOURS);
            self.attendre("message déposé", |m| m.depose(v, w, id));
            self.attendre("message reçu", |m| m.lus(w, v, false).contains(&&*x));
            self.voir(w, v);
            self.attendre("coche « Vu »", |m| {
                m.ligne(v, w, id).unwrap().vu.is_some()
            });
        }
    }

    // ---------------------------------------------------------------- appels

    fn etat(&self, v: Voix, w: Voix) -> Etat {
        let m = &self.tels[v.tel].m;
        let vue = m.appel(&qui(v, w), self.t());
        vue.map_or(Etat::Aucun, |v| v.etat)
    }

    /// `a` appelle `b`, ils s'entendent par le relais, `b` raccroche ; `direct` : le réglage de chacun.
    fn appel(&mut self, a: Voix, b: Voix, direct: [bool; 2]) {
        for v in [a, b] {
            self.tels[v.tel].candidats.clear();
        }
        let debut = self.srv.trames.borrow().len();
        self.tels[b.tel].sonne = false;
        self.faire(a.tel, "appeler", |demande| {
            let (video, direct) = (false, direct[0]);
            Evenement::Appels(P::Appeler {
                demande,
                qui: qui(a, b),
                video,
                direct,
            })
        });
        self.attendre("ça sonne", |m| m.tels[b.tel].sonne);
        assert!(
            self.tels[b.tel].micros.is_empty(),
            "micro ouvert avant de décrocher"
        );
        let e = P::Decrocher {
            qui: qui(b, a),
            video: false,
            direct: direct[1],
        };
        self.ev(b.tel, Evenement::Appels(e));
        let sens = [(a, b), (b, a)];
        self.attendre("en conversation", |m| {
            sens.iter().all(|(v, w)| {
                let x = m.tels[v.tel].m.appel(&qui(*v, *w), m.t());
                let lie = |x: Vue| x.autre.is_some_and(|a| a.lien == Lien::Lie);
                x.is_some_and(|x| x.debut.is_some() && lie(x))
            })
        });
        // Le relais ne laisse passer vers une place que ceux à qui elle a déjà écrit.
        let mut entendus = [false; 2];
        for _ in 0..20 {
            for (i, (v, w)) in sens.iter().enumerate() {
                self.tels[v.tel].parler(format!("{SON}-{i}").as_bytes());
                let o = self.tels[w.tel].entendre();
                entendus[i] |= o.is_some_and(|o| o == format!("{SON}-{i}").as_bytes());
            }
        }
        assert_eq!(entendus, [true; 2], "son perdu");
        // Une seule des deux masque son adresse : aucune n'est dite.
        let adresse = ADRESSE.ip().to_string();
        for (v, _) in sens {
            let l = &self.tels[v.tel].candidats;
            let dite = l.iter().any(|c| c.contains(&adresse));
            assert_eq!(dite, direct == [true; 2], "{l:?}");
        }
        // Ce qui fait l'appel est relayé (0x04), jamais déposé ; seul le raccroché l'est, une fois.
        let types = |m: &Self, de: usize| -> Vec<u8> {
            let l = m.srv.trames.borrow();
            l[de..].iter().map(|t| t.octets[0]).collect()
        };
        let pendant = types(self, debut);
        assert!(pendant.contains(&0x04));
        assert!(!pendant.iter().any(|t| [0x02, 0x0D].contains(t)));
        let fin = self.srv.trames.borrow().len();
        self.ev(b.tel, Evenement::Appels(P::Raccrocher { qui: qui(b, a) }));
        self.attendre("raccroché, micros rendus", |m| {
            sens.iter().all(|(v, w)| {
                let libre = m.tels[v.tel].micros.is_empty();
                libre && !matches!(m.etat(*v, *w), Etat::Dans | Etat::Entree)
            })
        });
        let deposes = types(self, fin);
        assert_eq!(deposes.iter().filter(|t| **t == 0x02).count(), 1);
    }

    // ---------------------------------------------------------------- fouille

    fn jeu(&self, v: Voix) -> &Jeu {
        let p = self.tels[v.tel].m.contacts().unwrap().prive().unwrap();
        match v.soi {
            None => &p.premiere,
            Some(id) => &p.identites.iter().find(|x| x.id == id).unwrap().jeu,
        }
    }

    /// Ce que le serveur connaît d'une identité, au plus.
    fn connus(&self, v: Voix) -> Vec<Aiguille> {
        let jeu = self.jeu(v);
        let mut l = vec![
            Aiguille::octets("ik", &v.ik),
            Aiguille::octets(
                "boîte de demandes",
                &boite_demandes(jeu.boite.as_ref().unwrap()),
            ),
        ];
        l.extend(
            jeu.conversations
                .iter()
                .map(|c| Aiguille::octets("boîte d'une discussion", cles_boite(&c.s_conv).boite())),
        );
        let compte = &self.tels[v.tel].compte;
        match v.soi {
            None => {
                l.push(Aiguille::octets("compte", &compte.h));
                l.push(Aiguille::texte("session", &compte.session));
                l.push(Aiguille::texte("pseudo", &compte.pseudo.to_lowercase()));
            }
            Some(_) => l.push(Aiguille::texte("pseudo", &PSEUDO_AJOUTE.to_lowercase())),
        }
        l
    }

    /// Jetons de lecture et d'écriture des boîtes d'une identité.
    fn lectures(&self, v: Voix) -> Vec<Aiguille> {
        let mut l = Vec::new();
        for c in &self.jeu(v).conversations {
            let cles = cles_boite(&c.s_conv);
            let sienne = lecture(&self.srv, cles.boite(), None);
            let autre = lecture(&self.srv, cles.boite(), Some(sienne));
            for o in [cles.ecriture(), &sienne, &autre] {
                l.push(Aiguille::octets("droit sur une boîte", o));
            }
        }
        l
    }

    /// Secrets d'une identité.
    fn secrets(&self, v: Voix) -> Vec<Aiguille> {
        let (jeu, qui) = (self.jeu(v), &self.tels[v.tel].compte.pseudo);
        let qui = format!("{qui}{}", if v.soi.is_some() { " (ajoutée)" } else { "" });
        let mut l = vec![Aiguille::octets(
            format!("graine de {qui}"),
            &**jeu.identite.as_ref().unwrap(),
        )];
        // Deux octets d'en-tête, puis l'aléa de la clé courante.
        l.push(Aiguille::octets(
            format!("clé de demandes de {qui}"),
            &jeu.demandes.as_ref().unwrap()[2..34],
        ));
        l.push(Aiguille::octets(
            format!("clé d'appareil de {qui}"),
            &cle_appareil(jeu.appareil.as_ref().unwrap()),
        ));
        if let Some(qr) = &jeu.qr {
            l.push(Aiguille::octets(format!("secret du QR de {qui}"), &**qr));
        }
        for c in &jeu.conversations {
            let cles = cles_boite(&c.s_conv);
            l.push(Aiguille::octets(format!("S_conv de {qui}"), &*c.s_conv));
            l.push(Aiguille::octets(
                format!("clé des trames de {qui}"),
                cles.k_trame(),
            ));
            l.push(Aiguille::octets(
                format!("clé du point de {qui}"),
                cles.k_point(),
            ));
        }
        l
    }
}

fn qui(v: Voix, w: Voix) -> Qui {
    Qui {
        identite: v.soi,
        ik: w.ik,
    }
}

/// Clé privée de l'appareil : le moteur ne la donne pas, elle est rangée près de sa clé publique.
fn cle_appareil(identite: &[u8]) -> [u8; 32] {
    let i = IdentiteCompte::importer(identite).unwrap();
    let publique = i.certificat().appareil();
    let mut ou = identite.windows(32).enumerate();
    let ou = ou.by_ref().filter(|(_, x)| x == publique).map(|(i, _)| i);
    let pres = ou.flat_map(|i| i.saturating_sub(200)..i + 200);
    let mut l = pres.filter_map(|i| identite.get(i..)?.first_chunk().copied());
    let est = |x: &[u8; 32]| {
        let k = ed25519_dalek::SigningKey::from_bytes(x);
        k.verifying_key().as_bytes() == publique
    };
    l.find(est).expect("clé d'appareil introuvable")
}

/// Jeton de lecture de la boîte pour un téléphone, pris dans son abonnement (0x01) : le moteur ne le
/// donne pas encore à l'app, qui en aura besoin pour les fichiers.
fn lecture(srv: &Serveur, boite: &[u8; 16], sauf: Option<[u8; 32]>) -> [u8; 32] {
    let l = srv.trames.borrow();
    let l = l.iter().filter(|t| t.octets[0] == 1);
    let mut l = l.flat_map(|t| t.octets[3..].as_chunks::<56>().0);
    let l = l.find(|x| x[..16] == *boite && Some(&x[16..48]) != sauf.as_ref().map(|s| &s[..]));
    l.expect("aucun abonnement")[16..48].try_into().unwrap()
}

/// Un compte change de téléphone, répond au site, et retrouve une passkey.
#[test]
fn nouveau_telephone_demande_du_site_et_passkey_recreee() {
    let Some(mut m) = Monde::lancer() else { return };
    let a = m.inscrire(PSEUDOS[0], &Prive::default());
    m.attendre("téléphone déclaré", |m| m.tels[a.tel].file.is_empty());
    sessions::declare(&m.srv, &m.tels[a.tel].compte);
    sessions::inscription_reprise(&m.srv, PSEUDOS[0]);
    sessions::changer_de_telephone(&m.srv, &mut m.tels[a.tel].compte);
}

/// App modifiée : l'entrée publique de `a` recopiée sous le pseudo de `z`, dans une boîte à lui.
/// Banni : chaque preuve juste rend le numéro et de quoi lire le nom du compte, même d'un téléphone jamais vu.
#[test]
fn compte_banni_reconnu() {
    let Some(mut m) = Monde::lancer() else { return };
    let a = m.inscrire(PSEUDOS[0], &Prive::default());
    let numero = m.srv.bannir(PSEUDOS[0]);
    let (c, srv) = (&m.tels[a.tel].compte, &m.srv);
    let neuf = c.ailleurs();
    let nom = Some(PSEUDOS[0].to_owned());
    for (c, r) in [
        (c, c.par_passkey_brut(srv)),
        (c, c.par_cle_brut(srv)),
        (&neuf, neuf.par_passkey_brut(srv)),
    ] {
        assert_eq!(c.banni(&r), (numero.clone(), nom.clone()));
    }
}

#[test]
fn entree_recopiee_refusee() {
    let Some(mut m) = Monde::lancer() else { return };
    let [a, z] = [0, 1].map(|i| m.inscrire(PSEUDOS[i], &Prive::default()));
    let chemin = "/api/directory/entry";
    let corps = |m: &Monde, rang: usize| -> Value {
        let http = m.srv.http.borrow();
        let e = http.iter().filter(|e| e.chemin == chemin).nth(rang);
        serde_json::from_slice(e.unwrap().corps()).unwrap()
    };
    let (d_a, d_z) = (corps(&m, 0), corps(&m, 1));
    assert_eq!(d_a["ik"], Value::from(b64u(&a.ik)));
    let session = [("X-Shh-Session", m.tels[z.tel].compte.session.clone())];
    let ecrire = |m: &Monde, c: &Value| {
        let c = serde_json::to_vec(c).unwrap();
        let r = m
            .srv
            .requete("PUT", chemin, &session, Some(("application/json", &c)));
        r.unwrap().statut
    };
    let mut copie = d_a.clone();
    copie["pseudo"] = d_z["pseudo"].clone();
    for s_boite in [b64u(&[7; 32]), d_z["s_boite"].as_str().unwrap().to_owned()] {
        copie["s_boite"] = s_boite.into();
        assert_eq!(ecrire(&m, &copie), 400);
    }
    assert_eq!(ecrire(&m, &d_z), 200);
    assert_eq!(m.chercher(a, PSEUDOS[1]).unwrap().fiche.ik, z.ik);
    assert_eq!(m.chercher(z, PSEUDOS[0]).unwrap().fiche.ik, a.ik);
}

#[test]
fn moteur_et_serveur() {
    let Some(mut m) = Monde::lancer() else { return };

    // Inscription, annuaire, demande, acceptation.
    let [a, b, z] = PSEUDOS.map(|p| m.inscrire(p, &Prive::default()));
    m.etape("trois comptes");
    assert!(m.chercher(a, "personneici").is_none());
    m.lier(a, b, PSEUDOS[1]);
    m.echanger(a, b, "texte-repere-premier");
    m.etape("contacts et messages");
    signalements_fermes(&mut m, a, b);

    // Réaction, modification, suppression pour les deux.
    let id = m.ecrire(a, b, "texte-repere-avant", SEPT_JOURS);
    m.attendre("reçu", |m| m.ligne(b, a, id).is_some());
    m.agir(b, a, id, Acte::Reagir("👍".into()));
    m.attendre("réaction", |m| {
        m.ligne(a, b, id).unwrap().sa_reaction.is_some()
    });
    m.textes.push("texte-repere-apres".into());
    m.agir(
        a,
        b,
        id,
        Acte::Modifier(Zeroizing::new("texte-repere-apres".into())),
    );
    m.attendre("modifié", |m| {
        m.lus(b, a, false).contains(&"texte-repere-apres")
    });
    m.agir(a, b, id, Acte::Supprimer { pour_deux: true });
    m.attendre("effacé pour les deux", |m| {
        m.ligne(a, b, id).is_none() && m.ligne(b, a, id).is_none()
    });

    // Fichier.
    let mut contenu = CONTENU.repeat(200_000).into_bytes();
    contenu.truncate(5 << 20);
    let cles = cles_boite(&m.jeu(a).conversations[0].s_conv);
    let de_a = lecture(&m.srv, cles.boite(), None);
    let de_b = lecture(&m.srv, cles.boite(), Some(de_a));
    let (id, extrait, secrets) = m.envoyer_fichier(a, b, &contenu);
    let Corps::Piece(p) = &m.ligne(b, a, id).unwrap().corps else {
        panic!("pas un fichier")
    };
    assert_eq!(
        (p.nom.as_str(), p.mime.as_str()),
        (NOM_FICHIER, TYPE_FICHIER)
    );
    let piece = p.piece;
    base_du_fichier(&m.srv, &piece, cles.boite(), p.palier);
    let presents = m.srv.fouiller(std::slice::from_ref(&extrait));
    assert!(
        presents.iter().any(|x| x.starts_with("fichiers/")),
        "{presents:?}"
    );
    let envoi = m.tels[a.tel].jetons_segments.first().unwrap();
    fichier::refuse(&m.voie(b), &piece, cles.boite(), &de_b, envoi);
    m.recevoir_fichier(b, a, id);
    assert!(m.tels[b.tel].gardee(b.soi, a.ik, piece) == Some(&contenu));
    // Un seul lecteur attendu : effacé pour tous dès qu'il a dit « fini ».
    let restes = "SELECT fichier FROM fichiers UNION ALL SELECT fichier FROM attendus";
    m.attendre("fichier effacé du serveur", |m| {
        m.srv.sql("messagerie.db", restes).is_empty()
    });
    assert_eq!(m.srv.fouiller_garde(&[extrait]), BTreeSet::new());
    let champs = [&cles.boite()[..], &de_b, &piece];
    let apres = fichier::demander(&m.voie(b), None, 0x0B, &champs);
    assert_eq!(apres, Err(10));
    for jeton in &m.tels[b.tel].jetons_segments {
        assert_eq!(fichier::premier(&m.srv, jeton), 404);
    }
    segments(&m, [a, b]);
    m.etape("fichier");

    // Deuxième identité, avec un autre contact.
    let r = m.demande(a.tel, "identité créée", |demande| {
        Evenement::Contacts(C::CreerIdentite {
            demande,
            pseudo: PSEUDO_AJOUTE.into(),
            nom: NOM_AJOUTE.into(),
            jours: 0,
            niveau: Niveau::Trouvable,
        })
    });
    let Rendu::Identite(ajoutee) = r else {
        unreachable!()
    };
    let velo = m.voix(a.tel, Some(ajoutee));
    m.lier(z, velo, PSEUDO_AJOUTE);
    m.echanger(z, velo, "texte-repere-velo");
    m.etape("deuxième identité");

    // Appels : l'offre du serveur, le relais, connexion directe permise puis adresse masquée par un seul.
    let r = m.srv.requete("GET", "/api/status", &[], None).unwrap();
    assert_eq!(r.json()["services"]["appels"], "ok", "{}", r.json());
    m.appel(a, b, [true, true]);
    m.appel(a, b, [true, false]);
    m.etape("appels");

    // Réseau coupé d'un côté, puis de l'autre ; l'app de B tuée entre les deux.
    m.tels[b.tel].couper();
    for n in 0..3 {
        m.ecrire(a, b, &format!("texte-repere-coupure-a{n}"), SEPT_JOURS);
    }
    m.ecrire(b, a, "texte-repere-coupure-b0", SEPT_JOURS);
    m.tels[b.tel].relancer();
    m.tels[b.tel].reseau = true;
    m.ouvrir(b.tel);
    m.tels[a.tel].couper();
    m.ecrire(a, b, "texte-repere-coupure-a3", SEPT_JOURS);
    m.ecrire(b, a, "texte-repere-coupure-b1", SEPT_JOURS);
    m.tels[a.tel].reseau = true;
    m.ev(a.tel, Evenement::ReseauRevenu);
    m.attendre("tout arrive après les coupures", |m| {
        let suite = |v, w, n: usize| {
            let l = m.lus(v, w, false);
            l.iter().filter(|x| x.contains("coupure")).count() == n
        };
        suite(b, a, 4) && suite(a, b, 2)
    });
    m.etape("coupures de réseau");

    // Serveur tué au milieu d'une rafale dans les deux sens, puis encore pendant la reprise.
    for tour in 0..2 {
        for n in 0..4 {
            m.ecrire(a, b, &format!("texte-repere-arret-{tour}{n}"), SEPT_JOURS);
            m.ecrire(b, a, &format!("texte-repere-arret-{tour}{n}"), SEPT_JOURS);
            if n == 1 {
                m.srv.tuer();
            }
        }
        while m.pas() {}
        m.srv.relancer();
    }
    let voulus: Vec<String> = (0..8)
        .map(|n| format!("texte-repere-arret-{}{}", n / 4, n % 4))
        .collect();
    m.attendre(
        "tout arrive après les arrêts brutaux, une fois, dans l'ordre",
        |m| {
            [(a, b), (b, a)].iter().all(|(v, w)| {
                let l = m.lus(*v, *w, false).into_iter();
                l.filter(|x| x.contains("arret"))
                    .eq(voulus.iter().map(String::as_str))
            })
        },
    );
    m.etape("arrêts brutaux du serveur");

    let groupe = groupe_ferme_au_membre_retire(&mut m, a, b);
    m.etape("groupe");

    // Le serveur vient de lire l'entrée de A : le témoin de la mémoire la cherche.
    assert!(m.chercher(b, PSEUDOS[0]).is_some());
    fouiller(&m, a, velo, z, &secrets);
    m.etape("le serveur ne voit rien");
    contre_epreuve(&mut m, z);
    m.etape("contre-épreuve");

    // « Se déconnecter », puis retour sur le même téléphone, vidé.
    m.ev(a.tel, Evenement::Fermer);
    while m.pas() {}
    let x = &mut m.tels[a.tel];
    assert!(x.m.discussions().is_none() && x.micros.is_empty());
    x.compte.deconnecter(&m.srv);
    x.vider();
    x.compte.reconnecter(&m.srv);
    x.relancer();
    m.ouvrir(a.tel);
    m.attendre("contacts revenus", |m| m.lies(a, b) && m.lies(velo, z));
    // B renvoie ce qu'il venait d'écrire ; rien de ce que A avait écrit ne revient.
    assert!(m.lus(a, b, true).is_empty());
    m.echanger(a, b, "texte-repere-retour");
    m.echanger(velo, z, "texte-repere-velo-retour");
    // Son groupe aussi, avec le même jeton.
    m.attendre("groupe revenu", |m| {
        let c = m.tels[a.tel].conversations(a.soi).unwrap();
        c.fiche(&groupe.ik).is_some()
    });
    m.ecrire(a, groupe, "texte-repere-groupe-retour", SEPT_JOURS);
    m.etape("déconnexion et retour");

    // Identité supprimée : son contact l'apprend ; le serveur oublie son pseudo tout de suite, le reste
    // de son entrée à la passe du jour (annuaire/identites.go).
    let ses = [PSEUDO_AJOUTE.to_owned(), PSEUDO_AJOUTE.to_lowercase()];
    let ses = ses.map(|x| Aiguille::texte("pseudo", &x));
    m.demande(a.tel, "identité supprimée", |demande| {
        Evenement::Contacts(C::SupprimerIdentite {
            demande,
            id: ajoutee,
            appareil: None,
            enregistrements: Vec::new(),
        })
    });
    m.attendre("« Conversation terminée »", |m| {
        m.tels[z.tel].terminees.contains(&velo.ik)
    });
    let ses = Fouille::de(&ses);
    m.attendre("pseudo effacé du serveur", |m| {
        let l = m.srv.lignes();
        l.iter().all(|(_, o, _)| ses.dans(o).is_empty())
    });
    assert!(m.chercher(z, PSEUDO_AJOUTE).is_none());
    m.echanger(a, b, "texte-repere-apres-suppression");
    m.etape("identité supprimée");

    // Base des boîtes perdue : tout reste, les boîtes sont recréées, ce qui vient d'être écrit arrive.
    let garde = m.lus(b, a, false).len();
    m.srv.tuer();
    m.ecrire(a, b, "texte-repere-base-perdue", SEPT_JOURS);
    for x in ["", "-wal", "-shm"] {
        let f = m.srv.donnees.join(format!("messagerie.db{x}"));
        let _ = std::fs::remove_file(f);
    }
    m.srv.relancer();
    m.attendre("écrit pendant la perte, reçu une fois", |m| {
        m.lus(b, a, false).len() == garde + 1
    });
    m.echanger(a, b, "texte-repere-base-neuve");
    m.etape("base des boîtes perdue");

    // Minuteur d'une heure, dit lu par les deux ; le reste ne bouge pas.
    let id = m.ecrire(a, b, "texte-repere-minuteur", UNE_HEURE);
    m.attendre("reçu", |m| m.ligne(b, a, id).is_some());
    m.voir(b, a);
    m.attendre("vu", |m| m.ligne(a, b, id).unwrap().vu.is_some());
    m.saut += 61 * 60_000;
    m.attendre("effacé des deux téléphones", |m| {
        m.ligne(a, b, id).is_none() && m.ligne(b, a, id).is_none()
    });
    assert!(
        m.lus(b, a, false)
            .contains(&"texte-repere-apres-suppression-aller")
    );
    m.etape("minuteur");

    // Blocage, qui efface la discussion des deux côtés ; débloqué, le contact ne revient pas.
    let (ik, nom) = (b.ik, PSEUDOS[1].to_owned());
    m.faire(a.tel, "bloquer", |demande| {
        Evenement::Contacts(C::Conversations(V::Bloquer { demande, ik, nom }))
    });
    m.attendre("bloqué, dit à l'autre", |m| {
        m.jeu(b).bloque_par.contains(&a.ik)
    });
    m.attendre("discussion effacée", |m| {
        !m.lies(a, b) && !m.lies(b, a) && m.fil(a, b).is_empty()
    });
    m.faire(a.tel, "débloquer", |demande| {
        Evenement::Contacts(C::Debloquer { demande, ik })
    });
    assert!(!m.lies(a, b));
    m.etape("blocage");

    // Compte supprimé : le serveur le dit au téléphone, ses messages s'effacent chez son contact, app
    // fermée à ce moment-là ; ceux du contact restent.
    m.lier(z, b, PSEUDOS[1]);
    m.echanger(z, b, "texte-repere-compte");
    m.ecrire(z, b, "texte-repere-compte-jamais-lu", SEPT_JOURS);
    m.attendre("reçu", |m| m.lus(b, z, false).len() == 2);
    m.tels[b.tel].couper();
    m.tels[b.tel].relancer();
    assert!(!annoncee(200, b"{}") && m.tels[z.tel].compte.etat(&m.srv).statut == 200);
    m.tels[z.tel].compte.supprimer(&m.srv);
    let r = m.tels[z.tel].compte.etat(&m.srv);
    assert!(annoncee(r.statut, &r.corps), "{}", r.json());
    m.ev(z.tel, Evenement::Fermer);
    while m.pas() {}
    let t = m.t();
    m.tels[z.tel].supprimer(&m.srv, t);
    m.attendre("ordre déposé", |m| m.tels[z.tel].parti);
    m.tels[z.tel].compte.deconnecter(&m.srv);
    let r = m.tels[z.tel].compte.etat(&m.srv);
    assert_eq!((r.statut, &r.json()["error"]), (401, &"session".into()));
    m.tels[b.tel].reseau = true;
    m.ouvrir(b.tel);
    m.attendre("messages du compte supprimé effacés", |m| {
        m.lus(b, z, false).is_empty()
    });
    assert_eq!(m.lus(b, z, true), ["texte-repere-compte-retour"]);
    m.attendre("« Conversation terminée »", |m| {
        m.tels[b.tel].terminees.contains(&z.ik) && !m.lies(b, z)
    });
    m.etape("compte supprimé");

    // Les textes d'après la première fouille ; le vidage de la contre-épreuve reste, lui, hors du compte.
    let l: Vec<Aiguille> = m
        .textes
        .iter()
        .map(|x| Aiguille::texte(x.clone(), x))
        .collect();
    assert_eq!(m.srv.fouiller(&l), BTreeSet::new());
    m.srv.tuer();
}

/// A crée un groupe, B y entre et y écrit, A le retire. Une app modifiée qui a tout gardé (`S_conv`, son
/// jeton, les clés publiques) n'y peut plus rien.
impl Monde {
    fn signaler(&mut self, v: Voix, w: Voix) -> Result<(), String> {
        let (ik, texte) = (w.ik, Box::new([0xA5; TAILLE_TEXTE_SCELLE]));
        let e = |demande| {
            let e = C::Signaler {
                demande,
                ik,
                motif: Motif::Arnaque,
                texte,
                photos: 0,
                canal: None,
                puis: None,
            };
            de(v.soi, e)
        };
        let Rendu::Fait(r) = self.demande(v.tel, "signalement", e) else {
            unreachable!()
        };
        r
    }
}

/// Par défaut : rien ne part, aucune clé publiée, la route n'existe pas.
fn signalements_fermes(m: &mut Monde, a: Voix, b: Voix) {
    assert_eq!(m.signaler(a, b), Err("SansJeton".into()));
    let cles = m.srv.requete("GET", "/api/directory/token-keys", &[], None);
    assert!(!String::from_utf8_lossy(&cles.unwrap().corps).contains("signalement"));
    let poster = |route: &str| {
        let r = m
            .srv
            .requete("POST", route, &[], Some(("application/json", b"{}")));
        r.map(|r| (r.statut, r.corps)).unwrap()
    };
    for route in ["reports", "limited/read", "limited/contest"] {
        assert_eq!(poster(&format!("/api/{route}")), poster("/api/inconnue"));
    }
}

/// « + 7 jours » une fois, tenu par le serveur ; la deuxième refusée par l'app, qui ne l'envoie pas, et par le serveur.
#[test]
fn jetable_prolongee_face_au_serveur() {
    let Some(mut m) = Monde::lancer() else { return };
    let a = m.inscrire(PSEUDOS[0], &Prive::default());
    let r = m.demande(a.tel, "jetable créée", |demande| {
        Evenement::Contacts(C::CreerIdentite {
            demande,
            pseudo: PSEUDO_AJOUTE.into(),
            nom: NOM_AJOUTE.into(),
            jours: 7,
            niveau: Niveau::Trouvable,
        })
    });
    let Rendu::Identite(id) = r else {
        unreachable!()
    };
    let lire = |m: &Monde| {
        let q = "SELECT efface_jour, prolongee FROM annuaire WHERE jetable=1";
        let l = m.srv.sql("comptes.db", q)[0].clone();
        (l[0].as_u64().unwrap(), l[1].as_u64().unwrap())
    };
    let debut = lire(&m).0;
    for fois in 1..=4 {
        let r = m.demande(a.tel, "jetable prolongée", |demande| {
            Evenement::Contacts(C::ProlongerIdentite { demande, id })
        });
        let fait = matches!(r, Rendu::Fait(Ok(())));
        assert_eq!(fait, fois <= 1);
        let n = fois.min(1);
        assert_eq!(lire(&m), (debut + n * 7 * 86_400, n));
    }
    // App modifiée : elle insiste.
    let chemin = "/api/identities/extend";
    let corps = {
        let http = m.srv.http.borrow();
        let l: Vec<_> = http.iter().filter(|e| e.chemin == chemin).collect();
        assert_eq!(l.len(), 1);
        String::from_utf8(l[0].corps().to_vec()).unwrap()
    };
    for (fois, statut) in [("1", 200), ("2", 400), ("0", 400), ("-1", 400)] {
        let c = corps.replace("\"fois\":1", &format!("\"fois\":{fois}"));
        let r = (m.srv).requete(
            "POST",
            chemin,
            &[],
            Some(("application/json", c.as_bytes())),
        );
        assert_eq!(r.unwrap().statut, statut, "{fois}");
    }
    assert_eq!(lire(&m), (debut + 7 * 86_400, 1));
}

/// Un seul jeton d'espace pour trois envois à deux personnes : chacun part quand le précédent est reçu, avec un jeton
/// neuf que rien ne relie au premier.
#[test]
fn place_rendue_face_au_serveur() {
    let Some(mut m) = Monde::lancer() else { return };
    let [a, b, z] = PSEUDOS.map(|p| m.inscrire(p, &Prive::default()));
    m.lier(a, b, PSEUDOS[1]);
    m.lier(a, z, PSEUDOS[2]);
    m.attendre("sept lots", |m| m.tels[a.tel].espace() == 98);
    m.tels[a.tel].couper();
    m.tels[a.tel].epuiser(1);
    m.tuer_app(a.tel);

    let mut contenu = CONTENU.repeat(200_000).into_bytes();
    contenu.truncate(5 << 20);
    let (premier, ..) = m.envoyer_fichier(a, b, &contenu);

    // Le premier attend encore chez le serveur : sa place est prise.
    let piece = serveur::alea();
    m.tels[a.tel].garder(a.soi, z.ik, piece, contenu.clone());
    let quoi = Neuf::Fichier {
        piece,
        nom: Zeroizing::new(NOM_FICHIER.into()),
        mime: TYPE_FICHIER.into(),
        taille: contenu.len() as u64,
        sorte: SortePiece::Fichier,
        duree_ms: None,
    };
    let second = m.dire(a, z, quoi, SEPT_JOURS);
    let rendus = |m: &Monde| -> Vec<String> {
        let http = m.srv.http.borrow();
        let l = http
            .iter()
            .filter(|e| e.chemin == "/api/directory/space/return");
        l.filter_map(|e| {
            let tete = String::from_utf8_lossy(&e.octets).to_lowercase();
            assert!(!tete.contains("x-shh-session"));
            let v = e.reponse()?.json();
            Some(v["places"][0]["etat"].as_str().unwrap().to_owned())
        })
        .collect()
    };
    m.attendre("place refusée", |m| rendus(m) == ["prise"]);
    assert!(m.ligne(z, a, second).is_none());
    m.recevoir_fichier(b, a, premier);
    m.attendre("second fichier parti", |m| m.ligne(z, a, second).is_some());
    assert_eq!(rendus(&m).last().unwrap(), "rendue");

    m.recevoir_fichier(z, a, second);
    m.envoyer_fichier(a, b, &contenu);
    let jetons: BTreeSet<Vec<u8>> = {
        let trames = m.srv.trames.borrow();
        let l = trames.iter().filter(|t| t.octets[0] == 0x0A);
        l.flat_map(|t| t.octets[86..].chunks(354).map(<[u8]>::to_vec))
            .collect()
    };
    assert_eq!(jetons.len(), 3);
    let q = "SELECT count(*), count(rendu), count(DISTINCT boite) FROM places";
    let l = m.srv.sql("messagerie.db", q)[0].clone();
    assert_eq!(
        [&l[0], &l[1], &l[2]].map(|x| x.as_u64().unwrap()),
        [3, 2, 2]
    );
}

/// Les routes ne sont ouvertes que pour cet essai.
#[test]
fn signalement_face_au_serveur() {
    let Some(mut m) = Monde::lancer_avec(true) else {
        return;
    };
    let [a, b, z] = PSEUDOS.map(|p| m.inscrire(p, &Prive::default()));
    // Une demande reçue, pas encore acceptée, suffit.
    let f = m.chercher(z, PSEUDOS[0]).unwrap();
    m.demander(z, f, "").unwrap();
    assert_eq!(m.relever(a).len(), 1);
    assert_eq!(m.signaler(a, z), Ok(()));
    m.lier(a, b, PSEUDOS[1]);
    for (v, w) in [(a, b), (b, a), (a, b)] {
        assert_eq!(m.signaler(v, w), Ok(()));
    }
    assert_eq!(m.signaler(b, z), Err("JamaisParle".into()));
    // Le second de `a` contre `b` n'ajoute rien.
    let n = "SELECT count(*) FROM signalements";
    assert_eq!(m.srv.sql("comptes.db", n), [[3]]);

    // App modifiée : la requête de `a` refaite avec autre chose que ce que `b` a signé.
    let http = m.srv.http.borrow();
    let l: Vec<_> = http.iter().filter(|e| e.chemin == "/api/reports").collect();
    assert!(l.len() == 4 && l.iter().all(|e| !e.session));
    let corps: Value = serde_json::from_slice(l[1].corps()).unwrap();
    drop(http);
    let refaite = |champ: &str, valeur: Value| {
        let mut c = corps.clone();
        c[champ] = valeur;
        let c = serde_json::to_vec(&c).unwrap();
        let r = (m.srv).requete("POST", "/api/reports", &[], Some(("application/json", &c)));
        r.map(|r| (r.statut, r.json()["error"].clone())).unwrap()
    };
    for (champ, valeur) in [
        ("parle", corps["sig"].clone()),
        ("vise", b64u(&z.ik).into()),
        ("auteur", b64u(&z.ik).into()),
        ("motif", 5.into()),
        ("jour_parle", 1.into()),
    ] {
        assert_eq!(refaite(champ, valeur).0, 400, "{champ}");
    }
    assert_eq!(refaite("motif", 2.into()), (403, "jeton".into()), "rejouée");
    assert_eq!(m.srv.sql("comptes.db", n), [[3]]);

    // D'un seul geste : bloqué tout de suite, signalé plus tard, l'app fermée entre les deux.
    m.lier(z, b, PSEUDOS[1]);
    let (ik, texte) = (b.ik, Box::new([0xA5; TAILLE_TEXTE_SCELLE]));
    let scellees = [1, 2].map(|image| {
        let jpeg = [0xFF, 0xD8, 0xFF, 0xDA, 0, 2, image, 0, 0, 0, 0xFF, 0xD9];
        sceller_photo(&jpeg).unwrap().1
    });
    m.tels[z.tel].photos.insert(ik, scellees.to_vec());
    m.faire(z.tel, "signaler et bloquer", |demande| {
        let puis = Some(contacts::Geste::Bloquer {
            nom: PSEUDOS[1].to_owned(),
        });
        let motif = Motif::Harcelement;
        Evenement::Contacts(C::Signaler {
            demande,
            ik,
            motif,
            texte,
            photos: 2,
            canal: None,
            puis,
        })
    });
    m.attendre("bloqué", |m| {
        !m.lies(z, b) && m.jeu(b).bloque_par.contains(&z.ik)
    });
    m.tels[z.tel].couper();
    m.tels[z.tel].relancer();
    m.tels[z.tel].reseau = true;
    m.ouvrir(z.tel);
    assert_eq!(m.srv.sql("comptes.db", n), [[3]]);
    m.saut += 10 * 60_000;
    m.attendre("signalé", |m| m.srv.sql("comptes.db", n) == [[4]]);
    let photos = "SELECT nb_photos, recues FROM signalements WHERE nb_photos > 0";
    m.attendre("photos reçues", |m| {
        m.srv.sql("comptes.db", photos) == [[2, 3]]
    });
    assert_eq!(m.tels[z.tel].photos_parties, [Some(204); 2]);
    // Sans session, et telles que scellées.
    let http = m.srv.http.borrow();
    let l = http
        .iter()
        .filter(|e| e.chemin.starts_with("/api/reports/photos/"));
    assert!(
        l.map(|e| (e.session, e.corps()))
            .eq(scellees.iter().map(|o| (false, &o[..])))
    );
}

/// Tout fermé par l'exploitant, puis rouvert (D42-267) : dit à la personne, sans relance ; un message
/// écrit pendant arrive une fois ; le serveur n'est pas martelé.
#[test]
fn maintenance_face_au_serveur() {
    use maintenance::{Action as M, Fermeture};
    let Some(mut m) = Monde::lancer() else {
        return;
    };
    let [a, b, z] = PSEUDOS.map(|p| m.inscrire(p, &Prive::default()));
    m.lier(a, b, PSEUDOS[1]);
    m.echanger(a, b, "avant");

    let retour = m.heure(a) / 1000 + 3600;
    m.srv.fermer("De retour à 9 h.", retour);
    m.attendre("fermé, dit aux deux", |m| {
        let dit = |v: Voix| !m.tels[v.tel].montre.is_empty();
        dit(a) && dit(b)
    });
    let f = M::Fermee(Fermeture {
        texte: "De retour à 9 h.".into(),
        retour: Some(retour * 1000),
    });
    assert_eq!(m.tels[a.tel].montre, [f]);

    // Écrit pendant : gardé. Une recherche est refusée, sans rien casser.
    m.ecrire(a, b, "pendant", SEPT_JOURS);
    let r = m.demande(z.tel, "recherche", |demande| {
        Evenement::Contacts(C::Chercher {
            demande,
            pseudo: PSEUDOS[0].into(),
        })
    });
    assert!(matches!(r, Rendu::Fait(Err(_))));
    // Dix minutes, seconde par seconde.
    let n = m.srv.http.borrow().len();
    for _ in 0..600 {
        m.saut += 1000;
        while m.pas() {}
    }
    let vues = m.srv.http.borrow();
    let status = |e: &&serveur::Echange| e.chemin == "/api/status";
    let (lectures, n) = (vues[n..].iter().filter(status).count(), vues.len() - n);
    eprintln!(
        "dix minutes fermé, trois téléphones : {n} requêtes, dont {lectures} lectures de l'état"
    );
    assert!((45..=93).contains(&lectures) && n < 150, "{n}, {lectures}");
    drop(vues);
    assert!(!m.lus(b, a, false).contains(&"pendant"));

    m.srv.ouvrir();
    m.saut += 60_000;
    m.attendre("rouvert", |m| {
        m.tels.iter().all(|t| t.montre.last() == Some(&M::Rouverte))
    });
    m.attendre("écrit pendant, reçu", |m| {
        m.lus(b, a, false).contains(&"pendant")
    });
    m.echanger(b, a, "après");
    for v in [(b, a, false), (a, b, true)] {
        let l = m.lus(v.0, v.1, v.2).into_iter();
        assert_eq!(l.filter(|x| *x == "pendant").count(), 1);
    }
    for t in &m.tels {
        assert_eq!(t.montre.len(), 2, "une fois fermé, une fois rouvert");
    }
}

/// Identité bloquée : son blocage lu, contesté une fois ; personne d'autre ne le lit ni ne le conteste.
#[test]
fn blocage_face_au_serveur() {
    let Some(mut m) = Monde::lancer_avec(true) else {
        return;
    };
    let [a, b, _] = PSEUDOS.map(|p| m.inscrire(p, &Prive::default()));
    m.lier(a, b, PSEUDOS[1]);
    let fait = |m: &mut Monde, v: Voix, texte: Option<u8>| {
        let e = |demande| {
            de(
                v.soi,
                match texte {
                    None => C::LireLimite { demande },
                    Some(o) => C::Contester {
                        demande,
                        texte: Box::new([o; TAILLE_TEXTE_SCELLE]),
                    },
                },
            )
        };
        let Rendu::Fait(r) = m.demande(v.tel, "blocage", e) else {
            unreachable!()
        };
        r
    };
    let lue = |m: &Monde, v: Voix| m.tels[v.tel].m.contacts().unwrap().limite(v.soi).cloned();
    assert_eq!(fait(&mut m, a, None), Ok(()));
    assert_eq!(lue(&m, a), None);
    let rien = fait(&mut m, a, Some(1)).unwrap_err();
    assert!(rien.contains("404"), "{rien}");

    let jour = m.heure(a) / 86_400_000 * 86_400;
    let fin = jour + 3 * 86_400;
    let ik = hex(&a.ik);
    m.srv.sql_ecrire(
        "comptes.db",
        &format!(
            "INSERT INTO blocages(n, id, rang, niveau, motif, debut_jour, fin, etat)
             SELECT 7, id, 1, 4, 3, {jour}, {fin}, 0 FROM annuaire WHERE ik=x'{ik}'"
        ),
    );
    assert_eq!(fait(&mut m, a, None), Ok(()));
    let l = lue(&m, a).unwrap();
    assert_eq!(
        (l.niveau, l.motif, l.debut, l.fin),
        (4, Motif::FauxNom, jour, fin)
    );
    assert_eq!(
        (l.etat, l.contestation),
        (EtatLimite::EnCours, Contestation::Aucune)
    );
    // Au plus haut niveau, les messages avec un contact passent dans les deux sens.
    m.echanger(a, b, "pendant le blocage");
    m.echanger(b, a, "réponse pendant le blocage");
    assert_eq!(fait(&mut m, a, Some(0xB7)), Ok(()));
    let deja = fait(&mut m, a, Some(0xB8)).unwrap_err();
    assert!(deja.contains("deja_contestee"), "{deja}");
    assert_eq!(fait(&mut m, a, None), Ok(()));
    assert_eq!(lue(&m, a).unwrap().contestation, Contestation::Attend);
    let gardes = m.srv.sql(
        "comptes.db",
        "SELECT hex(substr(texte, 1, 2)) FROM contestations",
    );
    assert_eq!(gardes, [["B7B7"]]);
    assert_eq!(fait(&mut m, b, None), Ok(()));
    assert_eq!(lue(&m, b), None);

    // App modifiée : la demande de `a` au nom de `b`, ou un texte changé après signature.
    let corps = |chemin: &str| -> Value {
        let http = m.srv.http.borrow();
        let e = http.iter().rfind(|e| e.chemin == chemin).unwrap();
        assert!(!e.session);
        serde_json::from_slice(e.corps()).unwrap()
    };
    let (mut lire, mut texte) = (corps("/api/limited/read"), corps("/api/limited/contest"));
    lire["ik"] = b64u(&a.ik).into();
    texte["texte"] = b64u(&[1; TAILLE_TEXTE_SCELLE]).into();
    for (chemin, c) in [("/api/limited/read", lire), ("/api/limited/contest", texte)] {
        let c = serde_json::to_vec(&c).unwrap();
        let r = (m.srv).requete("POST", chemin, &[], Some(("application/json", &c)));
        assert_eq!(r.unwrap().statut, 403, "{chemin}");
    }
}

fn groupe_ferme_au_membre_retire(m: &mut Monde, a: Voix, b: Voix) -> Voix {
    let conv = |m: &mut Monde, v: Voix, quoi: &str, e: &dyn Fn(u64) -> V| {
        m.faire(v.tel, quoi, |demande| {
            de(v.soi, C::Conversations(e(demande)))
        });
    };
    conv(m, a, "groupe", &|demande| V::CreerGroupe {
        demande,
        nom: "nom-repere-groupe".into(),
    });
    m.textes.push("nom-repere-groupe".into());
    let c = m.tels[a.tel].conversations(a.soi).unwrap();
    let ik = *c.groupes().next().unwrap();
    let gerer = |g: GesteGroupe| {
        move |demande| V::Gerer {
            demande,
            ik,
            gestes: vec![g.clone()],
        }
    };
    conv(m, a, "inviter", &gerer(GesteGroupe::Inviter(b.ik)));
    let mut recu = None;
    m.attendre("invitation", |m| {
        recu = m.fil(b, a).iter().find_map(|l| match &l.corps {
            Corps::Invitation {
                quoi: Invite::Recue { s_conv, acces },
                ..
            } => Some((*s_conv.as_bytes(), *acces.as_bytes())),
            _ => None,
        });
        recu.is_some()
    });
    let (s, acces) = recu.unwrap();
    conv(m, b, "entrer", &|demande| V::EntrerGroupe {
        demande,
        s_conv: Zeroizing::new(s),
        acces,
    });
    let g = |v: Voix| Voix { ik, ..v };
    m.attendre("B entré", |m| {
        let c = m.tels[b.tel].conversations(b.soi).unwrap();
        let f = c.fiche(&ik);
        f.is_some_and(|f| f.membres.iter().all(|m| m.pseudo.is_some()))
    });
    // Sa catégorie (D42-268) : le serveur n'en lit rien (`fouiller`).
    let nom = "nom-repere-categorie";
    m.textes.push(nom.into());
    let range = |m: &Monde| {
        let p = m.tels[b.tel].m.contacts().unwrap().prive().unwrap();
        let l = p.categories(b.soi).into_iter().find(|c| c.nom == nom);
        l.unwrap().membres
    };
    m.faire(b.tel, "catégorie", |demande| {
        let categorie = Categorie::nouvelle(nom.into(), vec![ik, a.ik]).unwrap();
        let geste = GesteCategorie::Poser { categorie, rang: 0 };
        de(b.soi, C::Categories { demande, geste })
    });
    assert_eq!(range(m), [ik, a.ik]);
    m.ecrire(b, g(b), "texte-repere-groupe-b", SEPT_JOURS);
    m.attendre("lu dans le groupe", |m| {
        m.lus(a, g(a), false).contains(&"texte-repere-groupe-b")
    });

    // Un fichier de B au groupe : reçu par A, puis effacé du serveur.
    let (piece, contenu) = (serveur::alea(), CONTENU.as_bytes());
    m.tels[b.tel].garder(b.soi, ik, piece, contenu.to_vec());
    let quoi = Neuf::Fichier {
        piece,
        nom: Zeroizing::new(NOM_FICHIER.into()),
        mime: TYPE_FICHIER.into(),
        taille: contenu.len() as u64,
        sorte: SortePiece::Fichier,
        duree_ms: None,
    };
    let id = m.dire(b, g(b), quoi, SEPT_JOURS);
    m.attendre("fichier du groupe", |m| m.ligne(a, g(a), id).is_some());
    m.agir(a, g(a), id, Acte::Telecharger);
    m.attendre("fichier du groupe entier", |m| {
        let l = m.ligne(a, g(a), id).unwrap();
        matches!(&l.corps, Corps::Piece(p) if p.transfert == Transfert::Recue)
    });
    m.attendre("fichier du groupe effacé", |m| {
        let l = m.srv.sql("messagerie.db", "SELECT fichier FROM fichiers");
        !l.iter().any(|x| x[0].as_str() == Some(&hex(&piece)))
    });

    let jeton = |m: &Monde, v: Voix| {
        let id = IdentiteCompte::importer(m.jeu(v).appareil.as_ref().unwrap()).unwrap();
        *id.jeton_membre(&s).unwrap()
    };
    let (ja, jb) = (jeton(m, a), jeton(m, b));
    let cles = cles_boite(&s);
    let (boite, e) = (cles.boite(), cles.ecriture());
    let sa_boite = format!(
        "SELECT lower(hex(l)), administre FROM lecteurs WHERE boite = x'{}' ORDER BY administre",
        hex(boite)
    );
    let ligne = |j: &[u8; 32], chef: u8| vec![hex(&empreinte_lecteur(j)).into(), chef.into()];
    let l: Vec<Vec<serde_json::Value>> = vec![ligne(&jb, 0), ligne(&ja, 1)];
    assert_eq!(m.srv.sql("messagerie.db", &sa_boite), l);
    let lire = |m: &Monde, membre| fichier::demander(&m.voie(b), membre, 0x07, &[e]);
    assert!(lire(m, Some(&jb)).is_ok(), "témoin");
    assert_eq!(lire(m, None), Err(1));
    assert_eq!(lire(m, Some(&acces)), Err(1), "invitation déjà échangée");
    // Un membre ne change pas la liste et ne ferme pas la boîte.
    let liste = [
        &(1u64 << 40).to_be_bytes()[..],
        &[1],
        &empreinte_lecteur(&jb),
        &[1, 0, 0],
    ]
    .concat();
    let lister = |m: &Monde| fichier::demander(&m.voie(b), Some(&jb), 0x10, &[e, &liste]);
    assert_eq!(lister(m), Err(1));
    assert_eq!(
        fichier::demander(&m.voie(b), None, 0x09, &[boite, &jb]),
        Err(1)
    );

    // App modifiée de B : un faux point à une époque énorme, que le retrait remplace par celui de A.
    let faux = [&b"SHP1"[..], &(1u64 << 52).to_be_bytes(), &[0xFA; 65_524]].concat();
    assert!(fichier::demander(&m.voie(b), Some(&jb), 0x06, &[e, &faux]).is_ok());
    let garde = format!(
        "SELECT epoque, point_administre, (SELECT count(*) FROM morceaux_point m WHERE m.boite = b.boite) FROM boites b WHERE boite = x'{}'",
        hex(boite)
    );
    assert_eq!(
        m.srv.sql("messagerie.db", &garde),
        [[1u64 << 52, 0, 1].map(serde_json::Value::from)]
    );
    conv(m, a, "retirer", &gerer(GesteGroupe::Retirer(b.ik)));
    m.attendre("B retiré", |m| {
        m.tels[b.tel].terminees.contains(&ik) && m.srv.sql("messagerie.db", &sa_boite).len() == 1
    });
    m.attendre("B hors de sa catégorie", |m| range(m) == [a.ik]);
    m.attendre("point de A", |m| {
        let l = m.srv.sql("messagerie.db", &garde);
        l[0][0].as_u64() < Some(100) && l[0][1..] == [1, 1]
    });
    let point = [&b"SHP1"[..], &99u64.to_be_bytes(), &[0xFF; 65_524]].concat();
    let trame = [&b"SHC4"[..], &vec![0; TAILLES4[0] - 4]].concat();
    let place = empreinte_lecteur(&jb);
    for membre in [None, Some(&jb), Some(&acces)] {
        for (sorte, champs) in [
            (0x02, [&e[..], &[1], &trame]),
            (0x06, [&e[..], &point, &[]]),
            (0x07, [&e[..], &[], &[]]),
            (0x10, [&e[..], &liste, &[]]),
            (0x11, [&e[..], &place, &[]]),
        ] {
            // Sans jeton, la liste et la place ne sont pas des messages.
            if membre.is_none() && sorte >= 0x10 {
                continue;
            }
            let r = fichier::demander(&m.voie(b), membre, sorte, &champs);
            assert_eq!(r, Err(1), "{sorte:#x}");
        }
    }
    assert_eq!(
        fichier::demander(&m.voie(b), None, 0x09, &[boite, &jb]),
        Err(1)
    );
    g(a)
}

/// Disque, bases, requêtes, trames, sorties et mémoire du serveur.
fn fouiller(m: &Monde, a: Voix, velo: Voix, temoin: Voix, fichier: &[Aiguille]) {
    let premieres = (0..m.tels.len()).map(|i| m.voix(i, None));
    let mut l: Vec<Aiguille> = m
        .textes
        .iter()
        .map(|x| Aiguille::texte(x.clone(), x))
        .collect();
    l.push(Aiguille::texte("nom du fichier", NOM_FICHIER));
    l.push(Aiguille::texte("contenu du fichier", CONTENU));
    l.push(Aiguille::texte("type du fichier", TYPE_FICHIER));
    l.extend_from_slice(fichier);
    l.push(Aiguille::texte("son de l'appel", SON));
    l.push(Aiguille::texte("adresse", &ADRESSE.ip().to_string()));
    l.push(Aiguille::texte("nom de l'identité", NOM_AJOUTE));
    l.push(Aiguille::octets(
        "identifiant de l'identité",
        &velo.soi.unwrap(),
    ));
    l.push(Aiguille::texte("description d'appel", &SDP[5..40]));
    for v in premieres.chain([velo]) {
        l.extend(m.secrets(v));
    }
    l.extend(m.tels.iter().flat_map(|x| x.compte.secrets()));
    let cles = m.tels.iter().flat_map(|x| &x.cles_appel);
    l.extend(cles.map(|k| Aiguille::octets("clé d'un appel", &**k)));
    assert_eq!(m.srv.fouiller(&l), BTreeSet::new());
    assert_eq!(m.srv.fouiller_memoire(&l), BTreeSet::new());

    // Témoins : la fouille voit ce que le serveur a le droit de savoir, partout où il l'a.
    let ik = [Aiguille::octets("ik", &a.ik)];
    let vus = m.srv.fouiller(&ik);
    assert!(vus.iter().any(|x| x.contains(".db")), "{vus:?}");
    assert!(
        vus.iter().any(|x| x.starts_with("/api/directory/")),
        "{vus:?}"
    );
    assert_eq!(m.srv.fouiller_memoire(&ik).len(), 1);

    // Ce qui dit d'où vient une requête, et ce qui ouvre une boîte : reçu, jamais gardé ni redit.
    let mut l: Vec<Aiguille> = ENTETES.map(|(k, v)| Aiguille::texte(k, v)).into();
    for i in 0..m.tels.len() {
        l.extend(m.lectures(m.voix(i, None)));
    }
    assert_eq!(m.srv.fouiller_garde(&l), BTreeSet::new());
    let l = Fouille::de(&l);
    let vues = m.srv.http.borrow();
    let mut vues = vues.iter().map(|e| l.dans(&e.octets).len());
    assert!(vues.all(|n| n == ENTETES.len()), "témoin, ou redit");

    pseudos(m);
    identites_separees(m, a, velo, temoin);
    base_des_boites(&m.srv);
    formats(&m.srv);
    sans_session(&m.srv);
    boites_sans_compte(m, velo);
    laissez_passer(m, a, velo);
    espace(m);
}

/// Un segment ne porte que son jeton : ni compte, ni session, ni boîte.
fn segments(m: &Monde, l: [Voix; 2]) {
    let l = l.map(|v| [m.connus(v), m.lectures(v)].concat()).concat();
    let liens = Fouille::de(&l);
    let vus = m.srv.http.borrow();
    let vus = vus
        .iter()
        .filter(|e| e.chemin.starts_with("/api/boxes/files/"));
    let propres = vus.map(|e| liens.dans(&e.octets).is_empty() && !e.session);
    let propres: Vec<bool> = propres.collect();
    assert!(propres.len() > 2 && propres.iter().all(|x| *x));
}

/// Un fichier déposé : boîte, empreinte de l'auteur, taille, durée d'attente, heure ronde de fin ; et ses lecteurs.
fn base_du_fichier(srv: &Serveur, fichier: &Id, boite: &Id, morceaux: u32) {
    let requete = "SELECT m.name || '.' || c.name FROM sqlite_master m, pragma_table_info(m.name) c
        WHERE m.type = 'table' AND m.name IN ('fichiers', 'attendus') ORDER BY m.name, c.cid";
    let colonnes = srv.sql("messagerie.db", requete).concat();
    assert_eq!(
        serde_json::Value::from(colonnes),
        serde_json::json!([
            "attendus.fichier",
            "attendus.l",
            "fichiers.fichier",
            "fichiers.boite",
            "fichiers.auteur",
            "fichiers.morceaux",
            "fichiers.jours",
            "fichiers.fin",
            "fichiers.masque"
        ])
    );
    let l = srv.sql(
        "messagerie.db",
        "SELECT fichier, boite, morceaux, masque, fin FROM fichiers",
    );
    let [l] = &l[..] else { panic!("{l:?}") };
    let voulu = serde_json::json!([hex(fichier), hex(boite), morceaux, null]);
    assert_eq!(serde_json::Value::from(l[..4].to_vec()), voulu);
    // En heures, jamais plus fin.
    let heures = srv.date_ms.get().unwrap() / 3_600_000;
    let fin = l[4].as_u64().unwrap();
    assert!((heures + 167..=heures + 169).contains(&fin), "{fin}");
    let l = srv.sql("messagerie.db", "SELECT fichier FROM attendus");
    assert_eq!(l, [[hex(fichier)]]);
}

/// Les boîtes : ces colonnes seulement, des dates au jour, des trames de quatre tailles.
fn base_des_boites(srv: &Serveur) {
    let requete = "SELECT m.name || '.' || c.name FROM sqlite_master m, pragma_table_info(m.name) c
        WHERE m.type = 'table' AND m.name NOT IN ('fichiers', 'attendus') ORDER BY m.name, c.cid";
    let colonnes = srv.sql("messagerie.db", requete).concat();
    assert_eq!(
        serde_json::Value::from(colonnes),
        serde_json::json!([
            "abonnes.boite",
            "abonnes.l",
            "abonnes.numero",
            "abonnes.servi",
            "abonnes.marque",
            "abonnes.jour",
            "abonnes.remise",
            "abonnes.fiche",
            "abonnes.reponses",
            "base.id",
            "boites.boite",
            "boites.v",
            "boites.cree",
            "boites.dernier",
            "boites.rang",
            "boites.trou",
            "boites.epoque",
            "boites.inacheve",
            "boites.fermee",
            "boites.groupe",
            "boites.point_administre",
            "boites.canal",
            "canaux.boite",
            "canaux.n",
            "canaux.v",
            "canaux.marque",
            "canaux.avis",
            "canaux.lien",
            "canaux.fin",
            "canaux.suspendu",
            "canaux.accueil",
            "cles_canal.cle",
            "cles_canal.boite",
            "cles_canal.fin",
            "colis.boite",
            "colis.l",
            "colis.v",
            "colis.colis",
            "demandes_canal.boite",
            "demandes_canal.l",
            "demandes_canal.marque",
            "demandes_canal.jour",
            "demandes_canal.demande",
            "demandes_groupe.boite",
            "demandes_groupe.l",
            "demandes_groupe.marque",
            "demandes_groupe.jour",
            "demandes_groupe.demande",
            "lecteurs.boite",
            "lecteurs.l",
            "lecteurs.curseur",
            "lecteurs.administre",
            "lecteurs.acces",
            "liens_groupe.boite",
            "liens_groupe.marque",
            "liens_groupe.lien",
            "liens_groupe.fin",
            "liens_groupe.seul",
            "liens_groupe.accueil",
            "liens_poses.lien",
            "liens_poses.boite",
            "liens_poses.fin",
            "liens_poses.seul",
            "liens_poses.accueil",
            "morceaux_point.boite",
            "morceaux_point.epoque",
            "morceaux_point.administre",
            "morceaux_point.i",
            "morceaux_point.point",
            "partis.boite",
            "partis.l",
            "partis.fiche",
            "places.h",
            "places.boite",
            "places.l",
            "places.jour",
            "places.rendu",
            "places.moments",
            "places_moments.m",
            "places_moments.l",
            "places_moments.morceaux",
            "signales_canal.publication",
            "signales_canal.boite",
            "signales_canal.jour",
            "signales_canal.motif",
            "signales_canal.texte",
            "trames.boite",
            "trames.rang",
            "trames.jour",
            "trames.id",
            "trames.trame"
        ])
    );
    let jour = srv.date_ms.get().unwrap() / 86_400_000;
    let l = srv.sql(
        "messagerie.db",
        "SELECT cree FROM boites UNION SELECT dernier FROM boites UNION SELECT jour FROM trames
            UNION SELECT inacheve FROM boites WHERE inacheve > 0",
    );
    let recent = |j: &serde_json::Value| (jour - 1..=jour).contains(&j.as_u64().unwrap());
    assert!(!l.is_empty() && l.iter().all(|l| recent(&l[0])), "{l:?}");
}

/// Le réseau ne montre que des trames et des points de taille fixe, et ce qui les range.
fn formats(srv: &Serveur) {
    let trames = |mut o: &[u8]| {
        let mut n = 0;
        while !o.is_empty() {
            o = o.get(taille4(o[4])..).expect("trame de taille inconnue");
            n += 1;
        }
        n
    };
    let mut vus = [0; 5];
    for t in srv.trames.borrow().iter() {
        // 0x0F : au nom du membre d'un groupe.
        let o = match t.octets[0] {
            0x0F => &t.octets[33..],
            _ => &t.octets[..],
        };
        // Type, identifiant, jeton d'écriture (et le dépôt retiré, 0x0D), puis le reste.
        let i = match o[0] {
            0x02 | 0x0D => {
                let d = if o[0] == 0x02 { 49 } else { 65 };
                assert_eq!(trames(&o[d + 1..]), usize::from(o[d]));
                usize::from(o[d] > 1)
            }
            0x05 => {
                let d = 50 + 32 * usize::from(o[49]);
                let jeton = u16::from_be_bytes([o[d], o[d + 1]]);
                assert_eq!(o.len(), d + 2 + usize::from(jeton));
                2
            }
            0x06 => {
                assert_eq!(o.len(), 49 + 65_536);
                3
            }
            0x81 => {
                assert_eq!(trames(&o[25..]), 1);
                4
            }
            _ => continue,
        };
        vus[i] += 1;
    }
    assert!(vus.iter().all(|n| *n > 0), "témoin : {vus:?}");
}

/// La session ne va qu'au compte et à ce que l'annuaire fait écrire ; jamais de cookie.
fn sans_session(srv: &Serveur) {
    let permises = ["entry", "keypackages", "tokens", "passes", "space"]
        .map(|x| format!("/api/directory/{x}"));
    for e in srv.http.borrow().iter() {
        let permise = e.chemin.starts_with("/api/account/") || permises.contains(&e.chemin);
        assert!(permise || !e.session, "session sur {}", e.chemin);
        assert!(!e.a_entete("cookie") && !e.a_entete("set-cookie"));
    }
}

/// Le compte et ses identités ne sont ni dans la base des boîtes, ni sur leurs connexions.
fn boites_sans_compte(m: &Monde, velo: Voix) {
    let mut l: Vec<Aiguille> = Vec::new();
    for v in (0..m.tels.len()).map(|i| m.voix(i, None)).chain([velo]) {
        l.extend(m.connus(v));
    }
    l.retain(|x| !x.nom.starts_with("boîte d'une"));
    let vus = m.srv.fouiller(&l);
    let interdit = |x: &&String| x.starts_with("messagerie.db") || x.starts_with("WebSocket");
    assert_eq!(vus.iter().filter(interdit).collect::<Vec<_>>(), [""; 0]);
    assert!(vus.iter().any(|x| x.starts_with("comptes.db")), "témoin");
}

/// Chaque connexion des boîtes commence par un laissez-passer, jamais le même pour deux identités. Rien de
/// ce qu'il porte n'est dans la demande signée pour le compte, sur le disque ni dans les sorties : le serveur ne
/// peut pas dire à qui il l'a signé.
fn laissez_passer(m: &Monde, a: Voix, velo: Voix) {
    let l = [m.connus(a), m.connus(velo)];
    let l = [Fouille::de(&l[0]), Fouille::de(&l[1])];
    let trames = m.srv.trames.borrow();
    let connexions: BTreeSet<u64> = trames.iter().map(|t| t.connexion).collect();
    let (mut siens, mut tous) = ([BTreeSet::new(), BTreeSet::new()], BTreeSet::new());
    for c in connexions {
        let t: Vec<&[u8]> = (trames.iter().filter(|t| t.connexion == c))
            .map(|t| &t.octets[..])
            .collect();
        let Some(premier) = t.iter().find(|o| o[0] < 0x80) else {
            continue;
        };
        assert_eq!(
            (premier[0], premier.len()),
            (0x0E, 355),
            "sans laissez-passer"
        );
        let jeton = premier[1..].to_vec();
        for (l, siens) in l.iter().zip(&mut siens) {
            if t.iter().any(|o| !l.dans(o).is_empty()) {
                siens.insert(jeton.clone());
            }
        }
        tous.insert(jeton);
    }
    assert!(siens.iter().all(|x| !x.is_empty()), "témoin");
    assert!(
        siens[0].is_disjoint(&siens[1]),
        "un seul pour deux identités"
    );
    let demandes = m.srv.http.borrow();
    let signes = |e: &&serveur::Echange| {
        let r = e.reponse().map(|r| r.json());
        e.session && r.is_some_and(|v| v["signatures"].as_array().is_some_and(|l| l.len() == 6))
    };
    let passes = demandes
        .iter()
        .filter(|e| e.chemin == "/api/directory/passes");
    assert!(passes.filter(signes).count() >= m.tels.len(), "témoin");
    let l: Vec<Aiguille> = tous
        .iter()
        .flat_map(|j| [("aléa", &j[2..34]), ("signature", &j[98..130])])
        .map(|(nom, o)| Aiguille::octets(nom, o))
        .collect();
    let vus = m.srv.fouiller(&l);
    assert_eq!(
        vus,
        ["aléa", "signature"]
            .map(|x| format!("WebSocket : {x}"))
            .into()
    );
}

/// Chaque compte prend les jetons d'espace de sept jours, un lot entier à la fois. Un fichier part avec un seul,
/// demandé par le serveur ; rien de ce jeton n'est dans la demande signée pour le compte, sur le disque ni dans les
/// sorties.
fn espace(m: &Monde) {
    let demandes = m.srv.http.borrow();
    let lots = demandes.iter().filter(|e| {
        let r = e.reponse().map(|r| r.json());
        e.chemin == "/api/directory/space"
            && r.is_some_and(|v| v["signatures"].as_array().is_some_and(|l| l.len() == 14))
    });
    assert!(lots.count() >= 7 * m.tels.len());
    let trames = m.srv.trames.borrow();
    let creations = trames.iter().filter(|t| t.octets[0] == 0x0A);
    let mut jetons = BTreeMap::<Vec<u8>, BTreeSet<Vec<u8>>>::new();
    let (mut sans, mut avec) = (0, 0);
    for t in creations {
        let (boite, suite) = (t.octets[17..49].to_vec(), &t.octets[86..]);
        sans += usize::from(suite.is_empty());
        avec += usize::from(suite.len() == 354);
        for j in suite.chunks(354) {
            jetons.entry(j.to_vec()).or_default().insert(boite.clone());
        }
    }
    assert!(sans > 0 && avec > 0, "{sans} {avec}");
    assert!(
        jetons.values().all(|b| b.len() == 1),
        "jeton dans deux boîtes"
    );
    let l: Vec<Aiguille> = jetons
        .keys()
        .flat_map(|j| [&j[2..34], &j[98..130]])
        .map(|o| Aiguille::octets("jeton d'espace", o))
        .collect();
    assert_eq!(
        m.srv.fouiller(&l),
        ["WebSocket : jeton d'espace".into()].into()
    );
}

/// Les pseudos, publics, ne sont que dans l'annuaire : ni dans les boîtes, ni dans les trames, ni dans
/// les sorties.
fn pseudos(m: &Monde) {
    let l = PSEUDOS.iter().chain([&PSEUDO_AJOUTE]);
    let l: Vec<Aiguille> = l
        .flat_map(|p| [p.to_string(), p.to_lowercase(), pseudo_canon(p).to_string()])
        .map(|p| Aiguille::texte(p.clone(), &p))
        .collect();
    let vus = m.srv.fouiller(&l);
    let permis = |x: &&String| {
        let l = [
            "comptes.db",
            "/api/account/",
            "/api/directory/",
            "/api/identities",
        ];
        let cle = x.starts_with("/api/requests/") && x.contains("/key : ");
        cle || l.iter().any(|p| x.starts_with(p))
    };
    assert_eq!(
        vus.iter().filter(|x| !permis(x)).collect::<Vec<_>>(),
        Vec::<&String>::new()
    );
    assert!(vus.iter().any(|x| x.starts_with("comptes.db")), "témoin");
}

/// Rien, chez le serveur, ne met deux identités d'une personne ensemble.
fn identites_separees(m: &Monde, a: Voix, velo: Voix, temoin: Voix) {
    // Sa création n'a touché aucune ligne du compte.
    let l: Vec<_> = m.tels.iter().flat_map(|t| &t.creations).collect();
    let [[avant, apres]] = l[..] else {
        panic!("une création attendue")
    };
    assert!(avant.len() > 3, "témoin : {avant:?}");
    assert_eq!(avant, apres);

    aucune_suite_commune(m, [a, velo], temoin);
    let l = [m.connus(a), m.connus(velo)];
    let l = [Fouille::de(&l[0]), Fouille::de(&l[1])];
    let presentes = |o: &[u8]| [0, 1].map(|i| !l[i].dans(o).is_empty());
    let ensemble = [true, true];
    let mut tables = BTreeSet::new();
    for (table, octets, _) in m.srv.lignes() {
        let p = presentes(&octets);
        assert_ne!(p, ensemble, "deux identités dans une ligne de {table}");
        tables.extend(
            p.iter()
                .enumerate()
                .filter(|(_, x)| **x)
                .map(|(i, _)| (i, table.clone())),
        );
    }
    for i in [0, 1] {
        for t in ["annuaire", "boites"] {
            assert!(tables.contains(&(i, t.to_owned())), "témoin : {tables:?}");
        }
    }
    let mut routes = 0;
    for e in m.srv.http.borrow().iter() {
        assert_ne!(
            presentes(&e.octets),
            ensemble,
            "deux identités dans {}",
            e.chemin
        );
        if e.chemin.starts_with("/api/identities") {
            routes += 1;
            assert!(!e.session, "session sur {}", e.chemin);
        }
    }
    assert!(routes >= 2, "témoin");
    let trames = m.srv.trames.borrow();
    let connexions: BTreeSet<u64> = trames.iter().map(|t| t.connexion).collect();
    let mut vues = [false; 2];
    for c in connexions {
        let l = trames.iter().filter(|t| t.connexion == c);
        let p = presentes(&l.flat_map(|t| t.octets.clone()).collect::<Vec<u8>>());
        assert_ne!(p, ensemble, "deux identités sur une connexion");
        vues = [vues[0] | p[0], vues[1] | p[1]];
    }
    assert_eq!(vues, ensemble, "témoin");
}

/// Aucune suite de 16 octets commune aux lignes de deux identités, KeyPackages compris ; le format
/// fixe d'un KeyPackage, que `temoin` a aussi, mis à part.
fn aucune_suite_commune(m: &Monde, l: [Voix; 2], temoin: Voix) {
    let lignes = m.srv.lignes();
    let suites = |v: Voix, n: usize| -> HashSet<Vec<u8>> {
        let connus = m.connus(v);
        let connus = Fouille::de(&connus);
        let siennes = |o: &[u8]| !connus.dans(o).is_empty();
        let entree = lignes
            .iter()
            .find(|(t, o, _)| t == "annuaire" && siennes(o));
        // Les KeyPackages ne portent que l'identifiant de l'entrée.
        let entree = &entree.unwrap().1[..16];
        let l = lignes.iter().map(|(_, o, _)| o);
        let l = l.filter(|o| siennes(o) || o.windows(16).any(|x| x == entree));
        l.flat_map(|o| o.windows(n).map(<[u8]>::to_vec)).collect()
    };
    let format = suites(temoin, 8);
    let fixe = |x: &[u8]| format.contains(&x[..8]) || format.contains(&x[8..]);
    let [x, y] = l.map(|v| suites(v, 16));
    assert!(
        x.len().min(y.len()) > 40_000,
        "témoin : KeyPackages absents"
    );
    let communes = x.intersection(&y).filter(|x| !fixe(x));
    assert_eq!(communes.map(|x| hex(x)).collect::<Vec<_>>(), [""; 0]);
}

/// Une app qui oublie de chiffrer son coffre : la fouille la voit, sur le disque, dans la requête et
/// dans la mémoire.
fn contre_epreuve(m: &mut Monde, z: Voix) {
    const CLAIR: &str = "texte-laisse-en-clair-mb63";
    let l = [Aiguille::texte("en clair", CLAIR)];
    assert_eq!(m.srv.fouiller(&l), BTreeSet::new());
    m.tels[z.tel]
        .compte
        .ecrire_en_clair(&m.srv, Sorte::Profil, CLAIR);
    let vus = m.srv.fouiller(&l);
    assert!(vus.iter().any(|x| x.contains(".db")), "{vus:?}");
    assert!(
        vus.iter()
            .any(|x| x.starts_with("/api/account/vault/profile")),
        "{vus:?}"
    );
    assert_eq!(m.srv.fouiller_memoire(&l).len(), 1);
}
