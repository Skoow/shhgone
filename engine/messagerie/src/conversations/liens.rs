//! Lien d'un groupe (conception `2027-01-01-membres-et-lien-de-groupe-design.md` §2 ; formats : `lien_groupe.rs`
//! d'`engine/salon`). Un administrateur pose des liens, lit les demandes et y répond ; qui demande garde son secret de
//! réponse sur ce téléphone, jusqu'à la réponse.
use super::*;
use crate::garde::tab;
use crate::protocole::SurCanal;
use shhdrop_core::encoding::b64u;
use shhdrop_salon::{
    AccueilGroupe, DemandeGroupe, Graine, LIENS_MAX, LienGroupe, LienPose, MEMBRES_MAX,
    TAILLE_DEMANDE_GROUPE, empreinte_lecteur, graine_lien_groupe, jeton_lien_groupe,
    ouvrir_accueil_groupe, ouvrir_reponse_groupe, sceller_reponse_groupe,
};

type Lien = Zeroizing<[u8; 16]>;

/// Durées d'un lien, en jours ; pour une personne, la première seulement (D42-303).
pub const JOURS_LIEN: [u16; 2] = [7, 30];
/// Demandes et réponses relues en gardant l'app ouverte.
const RELEVE: u64 = 10 * 60_000;
/// Demandes lues d'un coup (serveur).
const PAGE: usize = 5;
/// Pages lues de suite : les 200 demandes qu'un groupe peut avoir (serveur). Un serveur menteur n'en finirait pas.
const PAGES: usize = 200 / PAGE;

pub enum Evenement {
    /// Lien de plus, d'un administrateur ; fin : [`Action::LienGroupe`]. `jours` : une de [`JOURS_LIEN`] ; `seul` :
    /// pour une personne, supprimé à la première demande.
    Poser {
        demande: u64,
        ik: Ik,
        jours: u16,
        seul: bool,
    },
    /// Supprime ce lien ; déjà supprimé : rien.
    Couper { demande: u64, ik: Ik, lien: Lien },
    /// Réponse d'un administrateur à la demande de la ligne `l`.
    Repondre {
        demande: u64,
        ik: Ik,
        l: Jeton,
        oui: bool,
    },
    /// Regarder où mène un lien ; fin : [`Action::AccueilCanal`].
    Ouvrir { demande: u64, lien: Lien },
    /// Demander à entrer ; `entree` : la nôtre, signée par l'annuaire, mise par les contacts ; `preuve` : anti-robot,
    /// faite par l'app comme à l'inscription ([`protocole::demander_groupe`]). Fini dès que la demande est au serveur ;
    /// puis [`Action::Rentre`] ; refusée, ou sans réponse depuis sept jours, elle quitte
    /// [`Conversations::demandes_faites`].
    Demander {
        demande: u64,
        lien: Lien,
        entree: Vec<u8>,
        preuve: Vec<u8>,
    },
}

impl Evenement {
    fn demande(&self) -> u64 {
        match self {
            Self::Poser { demande, .. }
            | Self::Couper { demande, .. }
            | Self::Repondre { demande, .. }
            | Self::Ouvrir { demande, .. }
            | Self::Demander { demande, .. } => *demande,
        }
    }

    fn rater(&self, e: Erreur) -> Action {
        let demande = self.demande();
        match self {
            Self::Ouvrir { .. } => Action::AccueilCanal {
                demande,
                resultat: Err(e),
            },
            Self::Poser { .. } => rate(demande, e),
            _ => Action::Reponse {
                demande,
                resultat: Err(e),
            },
        }
    }
}

pub(super) fn rate(demande: u64, e: Erreur) -> Action {
    Action::LienGroupe {
        demande,
        resultat: Err(e),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LienVu {
    /// Secret, dans l'adresse.
    pub lien: Lien,
    /// Heures depuis 1970.
    pub fin: u32,
    /// Pour une personne.
    pub seul: bool,
}

/// Ce que disent les accueils posés : les liens, le nom du groupe.
type Pose = (Vec<LienPose>, String);

/// Requête en route.
enum Sur {
    /// Ce qui est posé, et les corps qui restent à envoyer.
    Poser(IdBoite, Pose, VecDeque<Vec<u8>>),
    /// Vrai : depuis la première.
    Lire(IdBoite, bool),
    Refuser(IdBoite, Jeton, Option<u64>),
    Admis(IdBoite, Jeton),
    Ouvrir(Evenement),
    Deposer(IdBoite),
    Attendre(IdBoite),
}

/// Demandes reçues d'un groupe que nous administrons.
#[derive(Default)]
struct Recues {
    marque: u64,
    /// Lues de suite.
    pages: usize,
    /// Chacune avec le secret de son lien.
    l: BTreeMap<Jeton, (DemandeGroupe, Lien)>,
    prochaine: u64,
}

/// Accueil du lien, jeton du lien, notre entrée d'annuaire signée, preuve anti-robot.
type Envoi = (AccueilGroupe, Jeton, Vec<u8>, Vec<u8>);

enum Depot {
    Ranger(u64),
    Jeton(u64),
    Parti,
}

/// Notre demande d'entrée.
struct Entree {
    id: Ik,
    nom: String,
    reponse: Graine,
    /// Jamais au serveur, à notre connaissance.
    neuve: bool,
    /// Dépôt en cours : où il en est, la demande de l'app, et ce qui part.
    depot: Option<(Depot, u64, Box<Envoi>)>,
    /// Écriture qui l'efface.
    efface: Option<u64>,
}

#[derive(Default)]
pub(super) struct Liens {
    sur: BTreeMap<Id, Sur>,
    recues: BTreeMap<IdBoite, Recues>,
    entrees: BTreeMap<IdBoite, Entree>,
    /// Liens créés, pas encore rangés : sous la demande de l'app.
    neufs: BTreeMap<u64, Lien>,
    releve: u64,
}

impl Liens {
    /// Demande d'entrée gardée ; faux : l'enregistrement est autre chose.
    pub(super) fn reprendre(&mut self, compte: &str, e: &Enregistrement) -> bool {
        let Ok(mut v) = serde_json::from_slice::<Value>(&e.octets) else {
            return false;
        };
        let lu = (v.get("demande_groupe").filter(|_| v["c"] == compte)).and_then(|d| {
            Some(Entree {
                id: tab(d.get(0)?)?,
                nom: d.get(1)?.as_str()?.to_owned(),
                reponse: Graine::new(tab(d.get(2)?)?),
                neuve: false,
                depot: None,
                efface: None,
            })
        });
        effacer_json(&mut v);
        let oui = lu.is_some();
        self.entrees.extend(lu.map(|x| (e.boite, x)));
        oui
    }

    pub(super) fn attend(&self, ik: &Ik) -> bool {
        self.entrees.values().any(|e| e.id == *ik)
    }
}

impl Entree {
    fn en_octets(&self, compte: &str) -> Secret {
        let d = json!([b64u(&self.id), self.nom, b64u(self.reponse.as_bytes())]);
        let mut v = json!({ "c": compte, "demande_groupe": d });
        let o = Zeroizing::new(serde_json::to_vec(&v).unwrap_or_default());
        effacer_json(&mut v);
        o
    }
}

/// La liste des liens gardés, puis chacun.
fn corps_a_poser(ik: &Ik, (liens, nom): &Pose) -> Option<VecDeque<Vec<u8>>> {
    let (mut liste, mut corps) = (vec![0], VecDeque::new());
    for l in liens {
        let lien = LienGroupe::nouveau(*ik, &l.graine).ok()?;
        let jeton = protocole::empreinte_lien(&jeton_lien_groupe(&lien.secret()));
        liste.extend_from_slice(&jeton);
        let mut c = [&[1][..], &jeton, &l.fin.to_be_bytes(), &[u8::from(l.seul)]].concat();
        c.extend(lien.accueil(nom).ok()?);
        corps.push_back(c);
    }
    corps.push_front(liste);
    Some(corps)
}

fn heure(cx: &Cx) -> u32 {
    u32::try_from(cx.maintenant / HEURE).unwrap_or(u32::MAX)
}

/// Clé de l'enregistrement d'une demande : la boîte du groupe ne se connaît qu'avec son secret.
fn clef(id: &Ik) -> IdBoite {
    let mut b = IdBoite::default();
    b.copy_from_slice(&id[..16]);
    b
}

impl Conversations {
    // ------------------------------------------------------------ pour l'écran

    /// Liens du groupe `ik`, pour un administrateur, du plus ancien au plus récent ; les finis, selon leur `fin`,
    /// compris.
    pub fn liens_groupe(&self, ik: &Ik) -> Vec<LienVu> {
        let c = self.boite_de(ik).and_then(|b| self.convs.get(&b));
        let l = c.map_or(Vec::new(), |c| c.liens(self.nous()));
        let vu = |l: LienPose| {
            Some(LienVu {
                lien: LienGroupe::nouveau(*ik, &l.graine).ok()?.secret(),
                fin: l.fin,
                seul: l.seul,
            })
        };
        l.into_iter().filter_map(vu).collect()
    }

    /// Demandes d'entrée dans le groupe `ik`, sous l'empreinte à rendre à [`Evenement::Repondre`], et le secret de leur
    /// lien.
    pub fn demandes_groupe(
        &self,
        ik: &Ik,
    ) -> impl Iterator<Item = (&Jeton, &(DemandeGroupe, Lien))> {
        let boite = self.boite_de(ik);
        let r = boite.and_then(|b| self.liens.recues.get(&b));
        r.into_iter().flat_map(|r| &r.l)
    }

    /// Groupes où nous avons demandé à entrer, et leur nom.
    pub fn demandes_faites(&self) -> impl Iterator<Item = (&Ik, &str)> {
        let l = self.liens.entrees.values();
        l.map(|e| (&e.id, e.nom.as_str()))
    }

    // ------------------------------------------------------------ demandes de l'app

    pub(super) fn sur_lien(&mut self, cx: &Cx, e: Evenement, out: &mut Vec<Action>) {
        let fait = match &e {
            _ if self.statut != Statut::Ouverte => Err(Erreur::Arretee(self.statut)),
            Evenement::Poser {
                demande,
                ik,
                jours,
                seul,
            } => self.poser(cx, *demande, ik, (*jours, *seul), out),
            Evenement::Couper { demande, ik, lien } => self.couper(cx, *demande, ik, lien, out),
            Evenement::Repondre {
                demande,
                ik,
                l,
                oui,
            } => self.repondre(cx, *demande, ik, l, *oui, out),
            Evenement::Ouvrir { lien, .. } | Evenement::Demander { lien, .. } => {
                let jeton = jeton_lien_groupe(lien);
                let m = |id: &Id| protocole::ouvrir_lien_canal(id, &jeton);
                return self.demander_lien(cx, Sur::Ouvrir(e), m, out);
            }
        };
        out.extend(fait.err().map(|x| e.rater(x)));
    }

    fn demander_lien(
        &mut self,
        cx: &Cx,
        sur: Sur,
        m: impl FnOnce(&Id) -> Vec<u8>,
        out: &mut Vec<Action>,
    ) {
        if let Ok(id) = nouvel_id() {
            self.liens.sur.insert(id, sur);
            let (boite, m) = (IdBoite::default(), m(&id));
            self.transport(cx, transport::Evenement::Canal { id, boite, m }, out);
        }
    }

    /// Au nom du groupe, pour un administrateur.
    fn demander_au_groupe(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        sur: Sur,
        (quoi, corps): (SurCanal, &[u8]),
        out: &mut Vec<Action>,
    ) {
        if let Some(g) = self.garde.convs.get(&boite) {
            let (ecriture, lecture) = (g.ecriture, g.lecture);
            let m = |id: &Id| protocole::canal(id, &ecriture, &lecture, quoi, corps);
            self.demander_lien(cx, sur, m, out);
        }
    }

    fn poser(
        &mut self,
        cx: &Cx,
        demande: u64,
        ik: &Ik,
        (jours, seul): (u16, bool),
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        let boite = self.groupe_administre(ik)?;
        if !JOURS_LIEN[..if seul { 1 } else { 2 }].contains(&jours) {
            return Err(Erreur::Refuse);
        }
        let heure = heure(cx);
        let (finis, vivants): (Vec<_>, Vec<_>) =
            (self.poses(&boite).into_iter()).partition(|l| l.fin <= heure);
        if vivants.len() >= LIENS_MAX {
            return Err(Erreur::TropDeLiens);
        }
        let graine = graine_lien_groupe().map_err(Erreur::Moteur)?;
        let lien = LienGroupe::nouveau(*ik, &graine).map_err(Erreur::Moteur)?;
        self.liens.neufs.insert(demande, lien.secret());
        let mut gestes: Vec<_> = finis
            .into_iter()
            .map(|l| GesteGroupe::CouperLien(l.graine))
            .collect();
        gestes.push(GesteGroupe::Lien(LienPose {
            graine,
            fin: heure.saturating_add(u32::from(jours) * 24),
            seul,
        }));
        self.ajouter(cx, boite, Sorte::Gerer(gestes), Fin::Lien(demande), out);
        Ok(())
    }

    fn couper(
        &mut self,
        cx: &Cx,
        demande: u64,
        ik: &Ik,
        lien: &Lien,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        let boite = self.groupe_administre(ik)?;
        let sien =
            |l: &LienPose| LienGroupe::nouveau(*ik, &l.graine).is_ok_and(|x| x.secret() == *lien);
        let gestes = (self.poses(&boite).into_iter().filter(sien))
            .map(|l| GesteGroupe::CouperLien(l.graine))
            .collect();
        self.ajouter(cx, boite, Sorte::Gerer(gestes), Fin::Reponse(demande), out);
        Ok(())
    }

    fn groupe_administre(&mut self, ik: &Ik) -> Result<IdBoite, Erreur> {
        let boite = self.boite_de(ik).filter(|b| self.est_groupe(b));
        let boite = boite.ok_or(Erreur::ConversationInconnue)?;
        self.charger(&boite);
        let oui = self.administrons(&boite);
        oui.then_some(boite).ok_or(Erreur::NonAdministrateur)
    }

    /// Liens du groupe, et ceux que nos gestes pas encore partis lui ajouteront.
    fn poses(&self, boite: &IdBoite) -> Vec<LienPose> {
        let c = self.convs.get(boite);
        let l = c.map_or(Vec::new(), |c| c.liens(self.nous()));
        let y = (self.garde.convs.get(boite)).and_then(|g| g.groupe.as_ref());
        let neufs = y.map_or(&[][..], |y| &y.gestes).iter();
        let neufs = neufs.filter_map(|g| match g {
            GesteGroupe::Lien(l) => Some(l.clone()),
            _ => None,
        });
        l.into_iter().chain(neufs).collect()
    }

    pub(super) fn rendre_lien(
        &mut self,
        demande: u64,
        fait: Result<(), Erreur>,
        out: &mut Vec<Action>,
    ) {
        let lien = self.liens.neufs.remove(&demande);
        let resultat = fait.and_then(|()| lien.ok_or(Erreur::Perdue));
        out.push(Action::LienGroupe { demande, resultat });
    }

    fn repondre(
        &mut self,
        cx: &Cx,
        demande: u64,
        ik: &Ik,
        l: &Jeton,
        oui: bool,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        let boite = self.boite_de(ik).filter(|b| self.est_groupe(b));
        let boite = boite.ok_or(Erreur::ConversationInconnue)?;
        if !self.administrons(&boite) {
            return Err(Erreur::NonAdministrateur);
        }
        let recues = self.liens.recues.get(&boite);
        let (d, _) = recues.and_then(|r| r.l.get(l)).ok_or(Erreur::LienInconnu)?;
        if !oui {
            self.refuser(cx, boite, *l, Some(demande), out);
            return Ok(());
        }
        let c = self.convs.get(&boite).ok_or(Erreur::Perdue)?;
        let f = c.fiche().ok_or(Erreur::Perdue)?;
        if f.membres.len() >= MEMBRES_MAX && !f.membres.iter().any(|m| m.ik == d.ik) {
            return Err(Erreur::CanalPlein);
        }
        let o = sceller_reponse_groupe(&d.reponse, l, c.s_conv(), &f.nom);
        let geste = GesteGroupe::Admettre {
            ik: d.ik,
            acces: *l,
            par: *self.nous(),
        };
        let sorte = Sorte::Admettre(geste, *l, o.map_err(Erreur::Moteur)?);
        self.ajouter(cx, boite, sorte, Fin::Reponse(demande), out);
        Ok(())
    }

    fn refuser(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        l: Jeton,
        demande: Option<u64>,
        out: &mut Vec<Action>,
    ) {
        let sur = Sur::Refuser(boite, l, demande);
        self.demander_au_groupe(cx, boite, sur, (SurCanal::RefuserDemande, &l), out);
    }

    // ------------------------------------------------------------ administrateur

    /// Ce que le serveur doit montrer ; `None` : nous n'administrons pas.
    fn a_poser(&self, cx: &Cx, boite: &IdBoite) -> Option<Pose> {
        let c = self.convs.get(boite).filter(|_| self.administrons(boite))?;
        let heure = heure(cx);
        let l = c.liens(self.nous()).into_iter();
        Some((l.filter(|l| l.fin > heure).collect(), c.fiche()?.nom))
    }

    pub(super) fn poser_lien(&mut self, cx: &Cx, boite: IdBoite, out: &mut Vec<Action>) {
        self.charger(&boite);
        let en_route = |s: &Sur| matches!(s, Sur::Poser(b, ..) if *b == boite);
        if self.liens.sur.values().any(en_route) {
            return;
        }
        let pose = self.a_poser(cx, &boite).and_then(|p| {
            let ik = self.garde.convs.get(&boite)?.ik_autre;
            Some((corps_a_poser(&ik, &p)?, p))
        });
        match pose {
            Some((corps, pose)) => self.poser_suivant(cx, boite, pose, corps, out),
            None => self.changer_groupe(cx, boite, |y| y.lien_du = false, out),
        }
    }

    /// Le corps suivant ; tous partis : fait, sauf si les liens ou le nom ont changé entre-temps.
    fn poser_suivant(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        pose: Pose,
        mut corps: VecDeque<Vec<u8>>,
        out: &mut Vec<Action>,
    ) {
        if let Some(c) = corps.pop_front() {
            let sur = Sur::Poser(boite, pose, corps);
            self.demander_au_groupe(cx, boite, sur, (SurCanal::PoserLien, &c), out);
        } else if self.a_poser(cx, &boite).is_some_and(|p| p != pose) {
            self.poser_lien(cx, boite, out);
        } else {
            self.changer_groupe(cx, boite, |y| y.lien_du = false, out);
        }
    }

    /// Changement sans suite, à ranger.
    fn changer_groupe(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        f: impl FnOnce(&mut Groupe),
        out: &mut Vec<Action>,
    ) {
        let g = self.garde.convs.get_mut(&boite);
        if let Some(y) = g.and_then(|g| g.groupe.as_mut()) {
            f(y);
            self.ajouter(cx, boite, Sorte::Regarder, Fin::Rien, out);
        }
    }

    /// Réponses aux personnes admises, une fois au serveur la liste et le point qui les nomment. Celle d'une personne
    /// qui n'est plus admise (rôle perdu avant notre Commit, retrait) est oubliée.
    pub(super) fn envoyer_reponses(&mut self, cx: &Cx, boite: IdBoite, out: &mut Vec<Action>) {
        self.charger(&boite);
        let (Some(c), Some(g)) = (self.convs.get(&boite), self.garde.convs.get(&boite)) else {
            return;
        };
        let libre = |y: &&Groupe| !(y.lecteurs_dus || g.point_du);
        let Some(y) = g.groupe.as_ref().filter(libre) else {
            return;
        };
        let places = c.places().unwrap_or_default();
        let admis = |l: &Jeton| places.iter().any(|p| p.0 == *l);
        let prevu = |l: &Jeton| {
            let geste =
                |g: &GesteGroupe| matches!(g, GesteGroupe::Admettre { acces, .. } if acces == l);
            y.gestes.iter().any(geste)
        };
        let partie = |l: &Jeton| {
            let sien = |s: &Sur| matches!(s, Sur::Admis(b, x) if (b, x) == (&boite, l));
            self.liens.sur.values().any(sien)
        };
        let (prets, reste): (Vec<_>, Vec<_>) = y.reponses.iter().partition(|r| admis(&r.0));
        let perdues: Vec<Jeton> = (reste.iter().filter(|r| !prevu(&r.0)))
            .map(|r| r.0)
            .collect();
        let prets = prets.into_iter().filter(|r| !partie(&r.0)).cloned();
        for (l, o) in prets.collect::<Vec<_>>() {
            let corps = [&l[..], &o].concat();
            let quoi = (SurCanal::RefuserDemande, &corps[..]);
            self.demander_au_groupe(cx, boite, Sur::Admis(boite, l), quoi, out);
        }
        if !perdues.is_empty() {
            let oublier = |y: &mut Groupe| y.reponses.retain(|r| !perdues.contains(&r.0));
            self.changer_groupe(cx, boite, oublier, out);
        }
    }

    /// Toutes les demandes, pas seulement les nouvelles : un autre administrateur en a peut-être tranché.
    pub(super) fn relire_lien(&mut self, cx: &Cx, boite: IdBoite, out: &mut Vec<Action>) {
        if let Some(r) = self.liens.recues.get_mut(&boite) {
            r.marque = 0;
        }
        self.relever_lien(cx, boite, out);
    }

    fn relever_lien(&mut self, cx: &Cx, boite: IdBoite, out: &mut Vec<Action>) {
        let c = self.convs.get(&boite).filter(|_| self.est_groupe(&boite));
        let en_route = |s: &Sur| matches!(s, Sur::Lire(b, _) if *b == boite);
        if !c.is_some_and(|c| c.a_un_lien(self.nous())) {
            self.liens.recues.remove(&boite);
            return;
        }
        if self.liens.sur.values().any(en_route) {
            return;
        }
        let r = self.liens.recues.entry(boite).or_default();
        r.prochaine = cx.t + RELEVE;
        r.pages += 1;
        let (debut, apres) = (r.marque == 0, r.marque.to_be_bytes());
        let corps = [&[protocole::LIRE_DEMANDES][..], &apres].concat();
        let quoi = (SurCanal::Lire, &corps[..]);
        self.demander_au_groupe(cx, boite, Sur::Lire(boite, debut), quoi, out);
    }

    fn demandes_lues(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        debut: bool,
        d: &[u8],
        out: &mut Vec<Action>,
    ) {
        // Un changement du lien attend peut-être encore d'être rangé : une demande qui l'a suivi serait
        // illisible, et refusée à tort. Relues à l'entretien.
        let occupee = self.cours.contains_key(&boite) || self.files.contains_key(&boite);
        let c = self.convs.get(&boite).filter(|_| !occupee);
        let Some(r) = self.liens.recues.get_mut(&boite) else {
            return;
        };
        let Some((c, f)) = c.and_then(|c| Some((c, c.fiche()?))) else {
            r.prochaine = 0;
            return;
        };
        if debut {
            r.l.clear();
        }
        let nous = self.identite.certificat().ik();
        let present = |ik: &Ik| (f.membres.iter()).any(|m| m.ik == *ik && m.pseudo.is_some());
        let blocs = d.as_chunks::<{ 8 + 32 + TAILLE_DEMANDE_GROUPE }>().0;
        let seuls = c.liens(nous).into_iter().filter(|l| l.seul);
        let secret = |l: LienPose| {
            let lien = LienGroupe::nouveau(*c.ik_autre(), &l.graine).ok()?;
            Some((lien.secret(), l.graine))
        };
        let seuls: Vec<_> = seuls.filter_map(secret).collect();
        let mut servis = Vec::new();
        let mut refusees = Vec::new();
        for b in blocs {
            let (marque, o) = b.split_at(8);
            let (l, o) = o.split_at(32);
            let marque = marque.try_into().map_or(0, u64::from_be_bytes);
            r.marque = r.marque.max(marque);
            let mut ligne = Jeton::default();
            ligne.copy_from_slice(l);
            let d = c.ouvrir_demande(nous, &ligne, o);
            let d = d.map(|(d, lien)| (d, lien.secret()));
            let servi = d.as_ref().and_then(|d| seuls.iter().find(|l| l.0 == d.1));
            servis.extend(servi.map(|l| GesteGroupe::CouperLien(l.1.clone())));
            match d {
                Some(d) if !present(&d.0.ik) => drop(r.l.insert(ligne, d)),
                // Illisible pour tous, ou déjà membre : elle prendrait une place pendant sept jours.
                _ => refusees.push(ligne),
            }
        }
        let encore = blocs.len() == PAGE && r.pages < PAGES;
        if !encore {
            r.pages = 0;
        }
        out.push(Action::Groupe { ik: *c.ik_autre() });
        for l in refusees {
            self.refuser(cx, boite, l, None, out);
        }
        // Le serveur les a consommés : ils quittent l'écran des administrateurs.
        if !servis.is_empty() {
            self.ajouter(cx, boite, Sorte::Gerer(servis), Fin::Rien, out);
        }
        if encore {
            self.relever_lien(cx, boite, out);
        }
    }

    // ------------------------------------------------------------ qui demande

    fn lien_ouvert(&mut self, e: Evenement, resultat: Reponse, out: &mut Vec<Action>) {
        let (Evenement::Ouvrir { lien, .. } | Evenement::Demander { lien, .. }) = &e else {
            return;
        };
        let lu = match resultat {
            Ok(Resultat::Canal(d)) => {
                ouvrir_accueil_groupe(lien, &d).map_err(|_| Erreur::LienInconnu)
            }
            Err(x) if passagere(x) => Err(Erreur::Reseau),
            _ => Err(Erreur::LienInconnu),
        };
        let fait = match (lu, &e) {
            (Err(x), _) => Err(x),
            (
                Ok(a),
                Evenement::Demander {
                    demande,
                    lien,
                    entree,
                    preuve,
                },
            ) => {
                let envoi = (a, jeton_lien_groupe(lien), entree.clone(), preuve.clone());
                self.preparer(*demande, Box::new(envoi), out)
            }
            (Ok(a), _) => {
                let (demande, resultat) = (e.demande(), Ok((a.id, a.nom)));
                out.push(Action::AccueilCanal { demande, resultat });
                Ok(())
            }
        };
        out.extend(fait.err().map(|x| e.rater(x)));
    }

    /// Le secret de réponse est gardé avant que la demande parte ; refaite, elle porte le même : la réponse à la
    /// première s'ouvre encore.
    fn preparer(
        &mut self,
        demande: u64,
        envoi: Box<Envoi>,
        out: &mut Vec<Action>,
    ) -> Result<(), Erreur> {
        if self.boite_de(&envoi.0.id).is_some() {
            return Err(Erreur::DejaMembre);
        }
        self.numero += 1;
        let (n, boite) = (self.numero, clef(&envoi.0.id));
        if let Some(e) = self.liens.entrees.get_mut(&boite) {
            if e.depot.is_some() || e.efface.is_some() {
                return Err(Erreur::PasMaintenant);
            }
            e.depot = Some((Depot::Jeton(n), demande, envoi));
            out.push(Action::Jeton { demande: n });
            return Ok(());
        }
        let e = Entree {
            id: envoi.0.id,
            nom: envoi.0.nom.clone(),
            reponse: graine_lien_groupe().map_err(Erreur::Moteur)?,
            neuve: true,
            depot: Some((Depot::Ranger(n), demande, envoi)),
            efface: None,
        };
        out.push(Action::Ranger {
            ecriture: n,
            boite,
            octets: e.en_octets(&self.compte),
            version: 0,
            fin: None,
        });
        self.liens.entrees.insert(boite, e);
        Ok(())
    }

    /// Vrai : l'écriture était d'une demande d'entrée.
    pub(super) fn entree_rangee(
        &mut self,
        cx: &Cx,
        ecriture: u64,
        issue: Issue,
        out: &mut Vec<Action>,
    ) -> bool {
        let a_ranger =
            |e: &Entree| matches!(e.depot, Some((Depot::Ranger(n), ..)) if n == ecriture);
        let sienne = |e: &Entree| a_ranger(e) || e.efface == Some(ecriture);
        let Some((boite, e)) = self.liens.entrees.iter_mut().find(|(_, e)| sienne(e)) else {
            return false;
        };
        let boite = *boite;
        match (&mut e.depot, issue) {
            (_, Issue::Conflit) => self.arreter(cx, Statut::Conflit, out),
            (Some((d, ..)), Issue::Ok) => {
                self.numero += 1;
                *d = Depot::Jeton(self.numero);
                out.push(Action::Jeton {
                    demande: self.numero,
                });
            }
            (Some((_, demande, _)), _) => {
                let (demande, resultat) = (*demande, Err(Erreur::Rangement));
                out.push(Action::Reponse { demande, resultat });
                self.liens.entrees.remove(&boite);
            }
            (None, Issue::Ok) => drop(self.liens.entrees.remove(&boite)),
            (None, _) => e.efface = None,
        }
        true
    }

    /// Vrai : le jeton était pour une demande d'entrée.
    pub(super) fn entree_payee(
        &mut self,
        cx: &Cx,
        d: u64,
        jeton: Option<&[u8]>,
        out: &mut Vec<Action>,
    ) -> bool {
        let sienne = |e: &Entree| matches!(e.depot, Some((Depot::Jeton(n), ..)) if n == d);
        let mut l = self.liens.entrees.iter_mut();
        let Some((boite, e)) = l.find(|(_, e)| sienne(e)) else {
            return false;
        };
        let boite = *boite;
        let Some((etat, _, envoi)) = &mut e.depot else {
            return false;
        };
        let (a, lien, entree, preuve) = &**envoi;
        let photo = self.vignette.as_ref().and_then(Option::as_deref);
        let prete = self.identite.jeton_lien(&a.id).and_then(|acces| {
            let l = empreinte_lecteur(&acces);
            let o = a.demander(&self.identite, &l, &e.reponse, entree, photo)?;
            Ok((l, o))
        });
        let (lien, preuve) = (*lien, preuve.clone());
        let prete = prete.ok().zip(jeton);
        *etat = Depot::Parti;
        match prete {
            Some(((l, o), jeton)) => {
                let m = |id: &Id| protocole::demander_groupe(id, &lien, &l, &o, &preuve, jeton);
                self.demander_lien(cx, Sur::Deposer(boite), m, out);
            }
            None => self.deposee(boite, Err(Erreur::Refuse), out),
        }
        true
    }

    /// Notre demande est au serveur, ou pas. Coupure : peut-être ; l'attente le dira.
    fn deposee(&mut self, boite: IdBoite, resultat: Result<(), Erreur>, out: &mut Vec<Action>) {
        let Some(e) = self.liens.entrees.get_mut(&boite) else {
            return;
        };
        if let Some((_, demande, _)) = e.depot.take() {
            e.neuve &= !matches!(resultat, Ok(()) | Err(Erreur::Reseau));
            let neuve = e.neuve;
            // Refaite et refusée : la première attend peut-être encore.
            self.liens.releve = 0;
            let resultat = resultat.map(|()| None);
            out.push(Action::Reponse { demande, resultat });
            if neuve {
                self.effacer_entree(boite, out);
            }
        }
    }

    pub(super) fn effacer_entree(&mut self, boite: IdBoite, out: &mut Vec<Action>) {
        if let Some(e) = self.liens.entrees.get_mut(&boite) {
            self.numero += 1;
            e.efface = Some(self.numero);
            out.push(Action::Effacer {
                ecriture: self.numero,
                boite,
            });
        }
    }

    pub(super) fn attendre_reponses(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        self.liens.releve = cx.t + RELEVE;
        let libre = |e: &Entree| e.depot.is_none() && e.efface.is_none();
        let l = self.liens.entrees.iter().filter(|(_, e)| libre(e));
        for (boite, id) in l.map(|(b, e)| (*b, e.id)).collect::<Vec<_>>() {
            let en_route = |s: &Sur| matches!(s, Sur::Attendre(b) if *b == boite);
            if self.liens.sur.values().any(en_route) {
                continue;
            }
            if self.boite_de(&id).is_some() {
                self.effacer_entree(boite, out);
            } else if let Ok(acces) = self.identite.jeton_lien(&id) {
                let m = |id: &Id| protocole::lire_reponse_groupe(id, &acces);
                self.demander_lien(cx, Sur::Attendre(boite), m, out);
            }
        }
    }

    fn reponse_lue(&mut self, cx: &Cx, boite: IdBoite, r: Reponse, out: &mut Vec<Action>) {
        // Refaite entre-temps : la question portait sur l'ancienne.
        let e = self.liens.entrees.get(&boite);
        let Some(e) = e.filter(|e| e.depot.is_none() && e.efface.is_none()) else {
            return;
        };
        let acces = self.identite.jeton_lien(&e.id).unwrap_or_default();
        let lue = match r {
            Ok(Resultat::Canal(d)) if d.is_empty() => return,
            Ok(Resultat::Canal(d)) => {
                ouvrir_reponse_groupe(&e.reponse, &e.id, &empreinte_lecteur(&acces), &d).ok()
            }
            Err(transport::Erreur::Refus(Code::BoiteInconnue | Code::Requete)) => None,
            _ => return,
        };
        match lue {
            Some((s, _)) => {
                let s_conv = Zeroizing::new(*s.as_bytes());
                self.entrer(cx, Fin::Entree(boite), s_conv, *acces, out);
            }
            // Refusée, ou sans réponse depuis sept jours.
            None => self.effacer_entree(boite, out),
        }
    }

    // ------------------------------------------------------------ réponses du serveur, entretien

    /// Rend la réponse qui n'est pas d'un lien.
    pub(super) fn lien_repondu(
        &mut self,
        cx: &Cx,
        id: Id,
        r: Reponse,
        out: &mut Vec<Action>,
    ) -> Option<Reponse> {
        use transport::Erreur::Refus;
        let Some(sur) = self.liens.sur.remove(&id) else {
            return Some(r);
        };
        // Notre Commit qui nous nomme, ou la boîte recréée, n'est pas encore au serveur.
        let attendre = |m: &Self, b: &IdBoite| match &r {
            Err(Refus(Code::BoiteInconnue)) => m.administrons(b),
            r => r.as_ref().is_err_and(|e| passagere(*e)),
        };
        match sur {
            Sur::Poser(boite, ..) if attendre(self, &boite) => {}
            Sur::Poser(boite, pose, corps) => self.poser_suivant(cx, boite, pose, corps, out),
            Sur::Lire(boite, debut) => match r {
                Ok(Resultat::Canal(d)) => self.demandes_lues(cx, boite, debut, &d, out),
                _ => {
                    if let Some(x) = self.liens.recues.get_mut(&boite) {
                        x.prochaine = 0;
                    }
                }
            },
            Sur::Admis(boite, _) if attendre(self, &boite) => {}
            Sur::Admis(boite, l) => {
                self.repondue(boite, &l, out);
                let oublier = |y: &mut Groupe| y.reponses.retain(|r| r.0 != l);
                self.changer_groupe(cx, boite, oublier, out);
            }
            Sur::Refuser(boite, l, demande) => {
                let resultat = match r {
                    Err(e) if passagere(e) => Err(Erreur::Reseau),
                    Err(Refus(Code::BoiteInconnue)) => Err(Erreur::NonAdministrateur),
                    // Déjà tranchée par un autre, ou finie.
                    _ => Ok(None),
                };
                if resultat.is_ok() {
                    self.repondue(boite, &l, out);
                }
                out.extend(demande.map(|demande| Action::Reponse { demande, resultat }));
            }
            Sur::Ouvrir(e) => self.lien_ouvert(e, r, out),
            Sur::Deposer(boite) => {
                let resultat = match r {
                    Ok(_) => Ok(()),
                    Err(Refus(Code::Demandes)) => Err(Erreur::TropDeDemandes),
                    Err(Refus(Code::Jeton)) => {
                        // Réserve de jetons à jeter.
                        out.push(Action::Reponse {
                            demande: u64::MAX,
                            resultat: Err(Erreur::Jeton),
                        });
                        Err(Erreur::Jeton)
                    }
                    Err(e) if passagere(e) => Err(Erreur::Reseau),
                    Err(_) => Err(Erreur::LienInconnu),
                };
                self.deposee(boite, resultat, out);
            }
            Sur::Attendre(boite) => self.reponse_lue(cx, boite, r, out),
        }
        None
    }

    fn repondue(&mut self, boite: IdBoite, l: &Jeton, out: &mut Vec<Action>) {
        let r = self.liens.recues.get_mut(&boite);
        if r.is_some_and(|r| r.l.remove(l).is_some())
            && let Some(g) = self.garde.convs.get(&boite)
        {
            out.push(Action::Groupe { ik: g.ik_autre });
        }
    }

    /// App ouverte ou revenue devant : tout est relu. Une demande d'entrée suffit à se connecter : qui demande n'a
    /// peut-être aucune boîte.
    pub(super) fn relire_liens(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        self.attendre_reponses(cx, out);
        for r in self.liens.recues.values_mut() {
            (r.marque, r.prochaine) = (0, 0);
        }
        self.entretenir_liens(cx, out);
    }

    pub(super) fn entretenir_liens(&mut self, cx: &Cx, out: &mut Vec<Action>) {
        if !self.transport.relie() {
            return;
        }
        if self.liens.releve <= cx.t {
            self.attendre_reponses(cx, out);
        }
        let l = self.garde.convs.keys().copied();
        let l = l.filter(|b| self.est_groupe(b) && self.transport.pret(b));
        for boite in l.collect::<Vec<_>>() {
            let y = self.garde.convs.get(&boite).and_then(|g| g.groupe.as_ref());
            let dus = y.map(|y| (y.lien_du, !y.reponses.is_empty()));
            let (lien, reponses) = dus.unwrap_or_default();
            if lien {
                self.poser_lien(cx, boite, out);
            }
            if reponses {
                self.envoyer_reponses(cx, boite, out);
            }
            let r = self.liens.recues.get(&boite);
            if r.is_none_or(|r| r.prochaine <= cx.t) {
                self.relever_lien(cx, boite, out);
            }
        }
    }

    pub(super) fn arreter_liens(&mut self, e: Erreur, out: &mut Vec<Action>) {
        let l = std::mem::take(&mut self.liens);
        for s in l.sur.into_values() {
            match s {
                Sur::Ouvrir(x) => out.push(x.rater(e)),
                Sur::Refuser(_, _, Some(demande)) => out.push(Action::Reponse {
                    demande,
                    resultat: Err(e),
                }),
                _ => {}
            }
        }
        let en_cours = l.entrees.into_values().filter_map(|x| x.depot);
        out.extend(en_cours.map(|(_, demande, _)| Action::Reponse {
            demande,
            resultat: Err(e),
        }));
    }
}
