//! Ce que les écrans montrent, en lecture seule : rien de secret n'y est, sinon les textes eux-mêmes.
use crate::pieces::Id;
use crate::porte;
use serde_json::{Value, json};
use shhdrop_core::encoding::b64u;
use shhdrop_core::kdf::sha256;
use shhdrop_messagerie::Ik;
use shhdrop_messagerie::annuaire::Niveau;
use shhdrop_messagerie::app::{App, Soi};
use shhdrop_messagerie::coffres::{Bouclier, Duree, Jeu, Verrou};
use shhdrop_messagerie::contacts::{DemandeCanal, DemandeRecue};
use shhdrop_messagerie::conversations::liens::LienVu;
use shhdrop_messagerie::conversations::{Conversations, Remise, Sortante};
use shhdrop_messagerie::discussions::{
    Corps, Discussions, Etat, Invite, Ligne, NOTES, Piece, Sondage,
};
use shhdrop_messagerie::fichiers::Transfert;
use shhdrop_salon::{FicheGroupe, SortePiece, id_groupe};
use std::collections::{BTreeMap, BTreeSet};

const JOUR: u64 = 86_400_000;

/// La fiche, et les liens aux administrateurs.
pub type Groupe = (FicheGroupe, Vec<LienVu>);
pub type Groupes = BTreeMap<Ik, Groupe>;

/// L'app, vue par une des identités du compte : rien ne s'y lit d'une autre.
#[derive(Clone, Copy)]
pub struct Vu<'a> {
    pub app: &'a App,
    pub soi: Soi,
}

impl<'a> Vu<'a> {
    /// Photo de profil de cette identité.
    pub fn photo(self) -> Option<&'a [u8]> {
        let p = self.app.profil()?;
        match self.soi {
            None => p.photo.as_deref(),
            Some(id) => p
                .identites
                .iter()
                .find(|x| x.id == id)
                .map(|x| &x.photo[..]),
        }
    }

    pub fn discussions(self) -> Option<&'a Discussions> {
        match self.soi {
            None => self.app.discussions(),
            Some(id) => self.app.discussions_de(id),
        }
    }

    pub fn conversations(self) -> Option<&'a Conversations> {
        let c = self.app.contacts()?;
        match self.soi {
            None => c.conversations(),
            Some(id) => c.conversations_de(id),
        }
    }

    pub fn jeu(self) -> Option<&'a Jeu> {
        self.app.prive()?.jeu(self.soi)
    }

    fn pseudo(self) -> Option<&'a str> {
        match self.soi {
            None => self.app.profil().map(|p| &*p.pseudo),
            Some(id) => Some(&self.app.prive()?.ajoutee(id)?.pseudo),
        }
    }
}

/// Les identités ajoutées, et les messages que chacune n'a pas lus ; la première n'a que ce nombre.
pub fn identites(app: &App, soi: Soi) -> Value {
    let non_lus = |soi| {
        let d = Vu { app, soi }.discussions();
        let l = d.map_or(Vec::new(), Discussions::liste);
        l.iter().map(|r| r.non_lus).sum::<usize>()
    };
    let l = app.prive().into_iter().flat_map(|p| &p.identites).map(|x| {
        let fin = match x.duree {
            Duree::Fixe => None,
            Duree::Jetable { fin } => Some(fin),
        };
        json!({ "id": b64u(&x.id), "pseudo": x.pseudo, "nom": x.nom, "fin": fin,
            "prolongee": x.prolongee, "hors_ligne": x.hors_ligne, "non_lus": non_lus(Some(x.id)) })
    });
    json!({ "ici": soi.map(|id| b64u(&id)), "pseudo": app.profil().map(|p| &p.pseudo), "non_lus": non_lus(None), "ajoutees": l.collect::<Vec<_>>() })
}

/// « 2027-01 », d'un nombre de mois depuis janvier 1970.
fn mois(n: u32) -> String {
    format!("{}-{:02}", 1970 + n / 12, n % 12 + 1)
}

/// Groupes où `ik` est entré comme nous.
fn communs(groupes: &Groupes, ik: &Ik) -> Vec<String> {
    let dedans = |f: &FicheGroupe| (f.membres.iter()).any(|m| m.ik == *ik && m.pseudo.is_some());
    let l = groupes.iter().filter(|(_, (f, _))| dedans(f));
    l.map(|(g, _)| b64u(g)).collect()
}

/// Change avec la photo : l'écran la redemande alors.
fn empreinte(photo: &[u8]) -> String {
    b64u(&sha256(photo))
}

/// `groupes` : vide, une demande ordinaire ; sinon elle se montre en discussion.
pub fn demande(d: &DemandeRecue, groupes: &Groupes) -> Value {
    json!({ "n": d.n, "ik": b64u(&d.ik), "pseudo": d.pseudo, "message": d.message, "qr": d.qr,
        "jetable": d.jetable, "ik_change": d.ik_change,
        "groupes": communs(groupes, &d.ik) })
}

/// Contacts, demandes envoyées, bloqués, discussions. `membres` : le canal dont l'écran montre les membres.
pub fn compte(app: Vu, groupes: &Groupes, membres: Option<&Ik>, maintenant: u64) -> Value {
    let prive = app.app.prive();
    let conv = app.conversations();
    let jeu = app.jeu();
    let connus = jeu.map_or(&[][..], |j| &j.contacts);
    let amis = connus.iter().map(|c| {
        let b = app.app.bouclier(app.soi, c.ik());
        json!({ "ik": b64u(c.ik()), "pseudo": c.pseudo(),
            "photo": app.discussions().and_then(|d| d.vignette(c.ik())).map(empreinte),
            "reconnue": matches!(b, Some(Bouclier::Reconnue(_))), "a_revoir": b == Some(&Bouclier::Perdu),
            "depuis": c.mois().map(mois), "jetable": c.jetable(), "hors": c.hors(),
            "groupes": c.hors().then(|| communs(groupes, c.ik())), "ouverte": conv.is_some_and(|v| v.en_conversation(c.ik())) })
    });
    let convs = jeu.map_or(&[][..], |j| &j.conversations);
    let attendues = convs
        .iter()
        .filter(|c| conv.and_then(|v| v.sortante(&c.ik)) == Some(Sortante::EnAttente));
    let bloques = prive.map_or(&[][..], |p| &p.bloques_infos);
    let bloques = bloques
        .iter()
        .map(|b| json!({ "ik": b64u(&b.ik), "pseudo": b.pseudo, "jour": b.depuis }));
    let d = app.discussions();
    let fils = d.map_or(Vec::new(), Discussions::liste);
    let fils = fils.into_iter().map(|r| {
        json!({ "ik": b64u(&r.ik), "epinglee": r.epinglee, "non_lus": r.non_lus,
            "activite": r.activite, "pseudo": app.app.nom_garde(&r.ik),
            "dernier": r.dernier.and_then(|l| ligne(d?, conv, groupes, &r.ik, l, maintenant)) })
    });
    let canaux = conv.into_iter().flat_map(|c| c.canaux().canaux());
    let entrees = conv.into_iter().flat_map(Conversations::demandes_faites);
    let entrees = entrees.map(|(ik, nom)| json!({ "ik": b64u(ik), "nom": nom }));
    let verrou = app.app.profil().map(|p| p.verrou.unwrap_or(Verrou::DEFAUT));
    json!({
        "verrou": verrou.map(|v| json!([v.actif, v.delai])),
        "vu_masque": prive.is_some_and(|p| p.vu_masque),
        "introuvable": jeu.is_some_and(|j| j.niveau == Some(Niveau::Introuvable)),
        "depuis": jeu.and_then(|j| j.age).and_then(|a| a.first_chunk().map(|m| mois(u32::from_be_bytes(*m)))),
        "ik": conv.map(|c| b64u(c.identite().certificat().ik())),
        "pseudo": app.pseudo(),
        "photo": app.photo().map(empreinte),
        "contacts": amis.collect::<Vec<_>>(),
        "notes": d.map(Discussions::notes_neuves),
        "attendues": attendues.map(|c| b64u(&c.ik)).collect::<Vec<_>>(),
        "bloques": bloques.collect::<Vec<_>>(),
        "discussions": fils.collect::<Vec<_>>(),
        "groupes": groupes.iter().map(|(ik, f)| groupe(app, ik, f)).collect::<Vec<_>>(),
        "canaux": canaux.map(|ik| canal(app, ik, membres == Some(ik), maintenant)).collect::<Vec<_>>(),
        "invitations": invitations(app),
        "entrees": entrees.collect::<Vec<_>>(),
        "statut": conv.map(|c| format!("{:?}", c.statut()).to_lowercase()),
    })
}

pub fn banni(b: &porte::Banni) -> Value {
    json!({ "numero": b.numero, "motif": b.motif, "efface": b.efface, "pseudo": b.pseudo })
}

/// Bloqués sans réseau : à l'écran comme s'ils l'étaient déjà.
pub fn bloquer(compte: &mut Value, l: &BTreeMap<Ik, String>, maintenant: u64) {
    let autre = |v: &Value| !l.keys().any(|ik| v["ik"] == b64u(ik));
    for x in ["contacts", "discussions", "bloques"] {
        if let Some(x) = compte[x].as_array_mut() {
            x.retain(autre);
        }
    }
    if let Some(x) = compte["bloques"].as_array_mut() {
        let jour = maintenant / JOUR;
        let l = l.iter();
        x.extend(l.map(|(ik, x)| json!({ "ik": b64u(ik), "pseudo": x, "jour": jour })));
    }
}

pub fn invitation(l: &Ligne) -> Option<&Invite> {
    match &l.corps {
        Corps::Invitation { quoi, .. } if !l.moi => Some(quoi),
        _ => None,
    }
}

fn groupe(app: Vu, ik: &Ik, (f, liens): &Groupe) -> Value {
    let jeu = app.jeu();
    let nom = |l: &[u8; 16]| {
        let x = jeu?.liens.iter().find(|x| *x.lien == *l);
        x.map(|x| x.nom.as_str())
    };
    let liens = liens.iter().map(
        |l| json!({ "lien": b64u(&*l.lien), "fin": l.fin, "unique": l.seul, "nom": nom(&l.lien) }),
    );
    let conv = app.conversations();
    let la = |x: &Ik| f.membres.iter().any(|m| m.ik == *x);
    let proposes = conv.map_or(&[][..], |c| c.proposes(ik)).iter();
    let candidats = app.discussions().into_iter().flat_map(|d| d.invitations());
    let candidats = candidats.filter(|(de, _)| *de == ik);
    let candidats = candidats.filter_map(|(_, l)| match (&l.corps, invitation(l)?) {
        (Corps::Invitation { nom, .. }, Invite::Candidat { ik, .. }) if !la(ik) => Some(
            json!({ "id": b64u(&l.id), "ik": b64u(ik), "pseudo": nom.as_str(),
                "par": l.auteur.map(|a| b64u(&a)) }),
        ),
        _ => None,
    });
    let membres = f
        .membres
        .iter()
        .map(|m| json!({ "ik": b64u(&m.ik), "pseudo": m.pseudo, "admin": m.administrateur }));
    let demandes = app.app.contacts().map(|c| c.demandes_groupe(app.soi, ik));
    let demandes = demandes.iter().flatten().filter(|d| !la(&d.ik));
    let demande = |d: &DemandeCanal| {
        let mut v = arrivee(d);
        v["par_lien"] = json!(d.lien.as_ref().and_then(|l| nom(l)));
        v
    };
    json!({
        "ik": b64u(ik), "nom": f.nom, "minuteur": f.minuteur as u8,
        "membres_invitent": f.membres_invitent, "accord": f.accord,
        "liens": liens.collect::<Vec<_>>(),
        "demandes": demandes.map(demande).collect::<Vec<_>>(),
        "photo": f.photo.as_deref().map(empreinte),
        "membres": membres.collect::<Vec<_>>(),
        "proposes": proposes.filter(|x| !la(x)).map(|x| b64u(x)).collect::<Vec<_>>(),
        "candidats": candidats.collect::<Vec<_>>(),
    })
}

/// Qui demande à entrer par un lien.
fn arrivee(d: &DemandeCanal) -> Value {
    let photo = d.vignette.map(empreinte);
    json!({ "qui": b64u(&d.l), "ik": b64u(&d.ik), "pseudo": d.pseudo, "photo": photo })
}

/// Un abonné n'apprend que des nombres ; `demandes`, `liste` et `lien` ne sont qu'aux administrateurs.
fn canal(app: Vu, ik: &Ik, liste: bool, maintenant: u64) -> Option<Value> {
    let contacts = app.app.contacts()?;
    let c = app.conversations()?.canaux();
    let f = c.fiche(ik, maintenant)?;
    let demandes = contacts.demandes_canal(app.soi, ik);
    let demandes = demandes.iter().map(arrivee);
    let liste = c.membres(ik).filter(|_| liste).map(|l| {
        let un = l.iter().map(|m| {
            json!({ "qui": b64u(&m.l), "ik": b64u(&m.ik), "pseudo": m.pseudo, "admin": m.administre,
                "cle": m.administre.then(|| b64u(&m.cle)) })
        });
        un.collect::<Vec<_>>()
    });
    Some(json!({
        "ik": b64u(ik), "nom": f.nom, "minuteur": f.minuteur, "photo": f.photo.as_deref().map(empreinte),
        "membres": f.membres, "entre": f.entre, "admin": f.administre, "suspendu": f.suspendu,
        "alerte": f.alerte, "en_cours": c.en_cours(ik), "lien": f.lien.map(|(s, _)| b64u(&*s)),
        "demandes": demandes.collect::<Vec<_>>(), "liste": liste,
    }))
}

/// Photo du canal, ou de qui demande à entrer, dans un groupe aussi.
pub fn photo_de_canal(app: Vu, ik: &Ik, qui: Option<&[u8; 32]>) -> Option<Vec<u8>> {
    let contacts = app.app.contacts()?;
    let Some(qui) = qui else {
        return app.conversations()?.canaux().fiche(ik, 0)?.photo;
    };
    let mut l = contacts.demandes_canal(app.soi, ik);
    l.extend(contacts.demandes_groupe(app.soi, ik));
    l.iter().find(|d| d.l == *qui)?.vignette.map(<[u8]>::to_vec)
}

/// Toutes les lignes d'invitation reçues, avec leur discussion et leur groupe.
fn recues(app: Vu<'_>) -> impl Iterator<Item = (Ik, Ik, &Ligne, &Invite)> {
    let l = app.discussions().into_iter();
    l.flat_map(Discussions::invitations).filter_map(|(ik, l)| {
        let ik = *ik;
        let quoi = invitation(l)?;
        let groupe = match quoi {
            Invite::Recue { s_conv, .. } => id_groupe(s_conv.as_bytes()),
            Invite::Proposee { groupe, .. } => *groupe,
            Invite::Candidat { .. } => ik,
        };
        Some((ik, groupe, l, quoi))
    })
}

/// Invitations à entrer dans un groupe, sans réponse. Ni `s_conv` ni `acces` ne quittent Rust : l'écran
/// répond par l'identifiant de la ligne.
fn invitations(app: Vu) -> Vec<Value> {
    let attend = recues(app).filter_map(|(ik, groupe, l, quoi)| {
        let Corps::Invitation { nom, .. } = &l.corps else {
            return None;
        };
        let (Invite::Recue { .. } | Invite::Proposee { acceptee: false, .. }) = quoi else {
            return None;
        };
        (!dedans(app, &groupe)).then(|| {
            json!({ "ik": b64u(&ik), "id": b64u(&l.id), "groupe": b64u(&groupe), "nom": nom.as_str() })
        })
    });
    attend.collect()
}

fn dedans(app: Vu, groupe: &Ik) -> bool {
    let conv = app.conversations();
    conv.is_some_and(|c| c.groupes().any(|x| x == groupe))
}

/// Lignes de ce groupe qui n'attendent plus rien : j'y suis entré, ou le candidat est admis. Gardées, elles
/// inviteraient de nouveau après un départ.
pub fn repondues(app: Vu, groupe: &Ik) -> Vec<(Ik, Id)> {
    let conv = app.conversations();
    let Some(f) = conv
        .filter(|_| dedans(app, groupe))
        .and_then(|c| c.fiche(groupe))
    else {
        return Vec::new();
    };
    let finie = |quoi: &Invite| match quoi {
        Invite::Candidat { ik, .. } => f.membres.iter().any(|m| m.ik == *ik),
        _ => true,
    };
    let l = recues(app).filter(|(_, g, _, quoi)| g == groupe && finie(quoi));
    l.map(|(ik, _, l, _)| (ik, l.id)).collect()
}

/// Messages montrés d'un coup en ouvrant une discussion, puis en remontant.
pub const PAGE: usize = 200;

/// Ce que l'écran regarde d'une discussion : ses dernières lignes, et ce qu'il en a déjà.
#[derive(Default)]
pub struct Fenetre {
    dites: Vec<(Id, [u8; 32])>,
    /// Lignes plus anciennes à ajouter.
    plus: usize,
}

impl Fenetre {
    /// Une page de plus ; la première va jusqu'au premier message non lu et aux épingles.
    pub fn remonter(&mut self) {
        self.plus += PAGE;
    }

    /// Lignes de la fenêtre, les nouvelles comprises, et s'il y en a de plus anciennes.
    fn lignes<'a>(&self, d: &'a Discussions, ik: &Ik) -> (Vec<&'a Ligne>, bool) {
        let dites = self.dites.iter().map(|x| x.0);
        let mut la: BTreeSet<Id> = dites.filter(|id| d.ligne(ik, id).is_some()).collect();
        let mut plus = self.plus;
        if la.is_empty() {
            plus = plus.max(PAGE);
            let l = [d.premier_non_lu(ik), d.epingle(ik), d.epingle_autre(ik)];
            la.extend(l.into_iter().flatten().map(|l| l.id));
        }
        let combien = la.len() + plus;
        let (mut l, mut reste) = (Vec::new(), d.fil(ik).rev());
        while !la.is_empty() || plus > 0 && l.len() < combien {
            let Some(x) = reste.next() else {
                return (l, false);
            };
            la.remove(&x.id);
            l.push(x);
        }
        (l, reste.next().is_some())
    }

    /// Ce qui a changé depuis la dernière fois ; `None` : rien. Et si un message attend encore de partir.
    pub fn suite(
        &mut self,
        app: Vu,
        groupes: &Groupes,
        ik: &Ik,
        maintenant: u64,
    ) -> (Option<Value>, bool) {
        let Some(d) = app.discussions() else {
            return (None, false);
        };
        let conv = app.conversations();
        let (l, reste) = self.lignes(d, ik);
        let tout = self.plus > 0;
        let avant: BTreeMap<Id, [u8; 32]> = self.dites.drain(..).collect();
        let (mut lignes, mut en_route) = (Vec::new(), false);
        for l in l.into_iter().rev() {
            let Some(v) = ligne(d, conv, groupes, ik, l, maintenant) else {
                continue;
            };
            en_route |= v["etat"] == "attente";
            let empreinte = sha256(v.to_string().as_bytes());
            self.dites.push((l.id, empreinte));
            if tout || avant.get(&l.id) != Some(&empreinte) {
                lignes.push(v);
            }
        }
        self.plus = 0;
        let ici: BTreeSet<Id> = self.dites.iter().map(|x| x.0).collect();
        let otees = avant.keys().filter(|id| !ici.contains(*id));
        let otees: Vec<_> = otees.map(|id| b64u(id)).collect();
        let v = (tout || !lignes.is_empty() || !otees.is_empty()).then(|| {
            let qui = if *ik == NOTES { "notes".to_owned() } else { b64u(ik) };
            json!({ "a": "fil", "ik": qui, "tout": tout, "reste": reste, "lignes": lignes, "otees": otees })
        });
        (v, en_route)
    }
}

fn perimee(l: &Ligne) -> bool {
    matches!(&l.corps, Corps::Piece(p) if matches!(p.transfert, Transfert::Perimee(_)))
}

fn etat(conv: Option<&Conversations>, l: &Ligne, vu: bool, maintenant: u64) -> &'static str {
    let id = match l.etat {
        // Personne ne l'a pris à temps : à renvoyer.
        _ if perimee(l) => return "echec",
        Etat::Recu => return "recu",
        Etat::Attente => return "attente",
        Etat::Echec => return "echec",
        Etat::NonVu => return "non_vu",
        Etat::Confie(_) if vu => return "vu",
        Etat::Confie(id) => id,
    };
    match conv.map(|c| c.remise(&id, maintenant)) {
        Some(Remise::Depose) => "envoye",
        _ => "attente",
    }
}

fn piece(d: &Discussions, ik: &Ik, l: &Ligne, p: &Piece) -> Value {
    let sorte = match p.sorte {
        SortePiece::Fichier => "fichier",
        SortePiece::Image => "image",
        SortePiece::Video => "video",
        SortePiece::Vocal => "vocal",
    };
    let etat = match &p.transfert {
        Transfert::Envoi {
            original: Some(o), ..
        } if o.absent => "introuvable",
        Transfert::Envoi {
            original: Some(o), ..
        } if o.plein => "plein",
        Transfert::Envoi { pret, .. } if p.gros() => ["envoi", "attente"][usize::from(*pret)],
        Transfert::Envoi { .. } | Transfert::Recue => "ici",
        Transfert::Perimee(_) => "perimee",
        Transfert::Reception { voulue: true, .. } => "arrive",
        Transfert::Reception { .. } => "propose",
        Transfert::Disparue => "disparue",
        Transfert::Illisible => "illisible",
    };
    let (faits, sur) = d.progres(ik, &l.id).unwrap_or((0, 1));
    json!({ "sorte": sorte, "mime": p.mime, "taille": p.taille, "duree": p.duree_ms, "etat": etat,
        "faits": faits, "sur": sur, "gros": p.gros().then(|| b64u(&p.piece)), "fin": l.perime() })
}

/// Ma voix, et celles de tous en nombres.
fn vote_de_canal(s: &Sondage, moi: &Ik, voix: Option<&[u16]>, maintenant: u64) -> Value {
    let cache = s.resultats(maintenant).is_none();
    // Les totaux s'arrêtent à la dernière réponse choisie.
    let voix = voix.filter(|_| !cache);
    let voix = voix.map(|v| {
        (0..s.reponses.len())
            .map(|i| v.get(i).unwrap_or(&0))
            .collect::<Vec<_>>()
    });
    json!({
        "reponses": s.reponses.iter().map(|r| r.as_str()).collect::<Vec<_>>(),
        "plusieurs": s.plusieurs, "cache": cache, "fin": s.fin,
        "choix": [json!([b64u(moi), s.choix(moi)])], "voix": voix,
    })
}

/// Qui a voté quoi, parmi les membres présents ; avant la fin d'un vote caché, seulement ma voix.
fn vote(s: &Sondage, l: &Ligne, f: &FicheGroupe, conv: &Conversations, maintenant: u64) -> Value {
    let moi = conv.identite().certificat().ik();
    let voix = s.resultats(maintenant);
    let votants = f.membres.iter().map(|m| &m.ik);
    let votants = votants.filter(|ik| voix.is_some() || *ik == moi);
    let choix = votants.map(|ik| json!([b64u(ik), s.choix(ik)]));
    json!({
        "reponses": s.reponses.iter().map(|r| r.as_str()).collect::<Vec<_>>(),
        "plusieurs": s.plusieurs, "cache": voix.is_none(), "ouvert": l.heure, "fin": s.fin,
        "votants": s.votants(), "choix": choix.collect::<Vec<_>>(),
    })
}

fn ligne(
    d: &Discussions,
    conv: Option<&Conversations>,
    groupes: &Groupes,
    ik: &Ik,
    l: &Ligne,
    maintenant: u64,
) -> Option<Value> {
    let (sorte, texte, cite) = match &l.corps {
        Corps::Texte { x, cite } => ("texte", x.as_str(), cite.as_ref()),
        Corps::Piece(p) => ("fichier", p.nom.as_str(), None),
        Corps::Protege { .. } => ("protege", "", None),
        Corps::QuestionPosee { x, .. } | Corps::QuestionRecue { x, .. } => {
            ("question", x.as_str(), None)
        }
        Corps::PreuvePosee { .. } | Corps::PreuveRecue { .. } => ("preuve", "", None),
        Corps::Enregistree { .. } => ("enregistree", "", None),
        Corps::Capture { .. } => ("capture", "", None),
        Corps::Retour => ("retour", "", None),
        Corps::Manque => ("manque", "", None),
        Corps::Invitation { nom, .. } => ("invitation", nom.as_str(), None),
        Corps::Sondage(s) => ("sondage", s.question.as_str(), None),
        // « Dès lu » jamais vu : sa copie n'est pas gardée.
        Corps::Vide if l.etat == Etat::NonVu => ("vide", "", None),
        Corps::Vide => return None,
    };
    let cite = cite.and_then(|id| d.ligne(ik, id));
    let cite = cite.and_then(|c| match &c.corps {
        Corps::Texte { x, .. } => Some(json!([c.moi, x.as_str(), c.auteur.map(|a| b64u(&a))])),
        _ => None,
    });
    // Dans un groupe, « vu » veut dire par tous ceux qui le disent : rien ne se montre s'il manque quelqu'un.
    let presents = groupes.get(ik).map(|(f, _)| {
        let l = f.membres.iter().filter(|m| m.pseudo.is_some());
        l.count() - 1
    });
    let en_canal = conv.map(Conversations::canaux).filter(|c| c.avec(ik));
    let (vu, fin) = match presents {
        // Aucun accusé : la durée part de la publication.
        None if en_canal.is_some() => (None, l.vu),
        Some(n) => {
            let vu =
                l.vu.filter(|_| d.vu_par(ik, &l.id).len() + usize::from(!l.moi) >= n);
            (vu.filter(|_| l.moi), vu)
        }
        // La lecture tue par l'autre ne se devine pas.
        None => (d.vu_montre(l), d.vu_montre(l).or(l.vu.filter(|_| !l.moi))),
    };
    let est = |e: Option<&Ligne>| e.is_some_and(|e| e.id == l.id);
    let epingles = [est(d.epingle(ik)), est(d.epingle_autre(ik))];
    let piece = match &l.corps {
        Corps::Piece(p) => Some(piece(d, ik, l, p)),
        _ => None,
    };
    let sondage = match &l.corps {
        Corps::Sondage(s) => Some(match en_canal {
            Some(c) => {
                let moi = conv?.identite().certificat().ik();
                let t = c.totaux(ik, &l.id).map(|t| &t.choix[..]);
                vote_de_canal(s, moi, t, maintenant)
            }
            None => vote(s, l, &groupes.get(ik)?.0, conv?, maintenant),
        }),
        _ => None,
    };
    let totaux = en_canal.and_then(|c| c.totaux(ik, &l.id));
    Some(json!({
        "id": b64u(&l.id), "moi": l.moi, "piece": piece, "heure": l.heure, "sorte": sorte, "texte": texte,
        "cite": cite, "minuteur": if l.note.is_some() { 0 } else { l.minuteur }, "etat": etat(conv, l, vu.is_some(), maintenant),
        "fin": fin.map(|_| l.echeance()), "lu": vu,
        "auteur": l.auteur.map(|a| b64u(&a)),
        "garde": l.note.is_some() && !l.moi, "haut": l.note.as_ref().map(|n| n.haut), "coches": l.note.as_ref().and_then(|n| n.coches.as_ref()),
        "reactions": l.reactions.iter().map(|(k, e)| json!([b64u(k), e])).collect::<Vec<_>>(),
        "totaux": totaux.map(|t| &t.emojis),
        "sondage": sondage,
        "epingle_de": d.epingle_de(ik).filter(|_| epingles[1]).map(|a| b64u(&a)),
        "modifie": l.modifie, "non_lu": l.non_lu, "ma": l.ma_reaction, "sa": l.sa_reaction,
        "epingles": epingles, "epingle": l.epingle.map(|e| e.fin),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use shhdrop_messagerie::Secret;
    use shhdrop_messagerie::conversations::Cx;
    use shhdrop_messagerie::discussions::{Action, Enregistrement, Evenement, Neuf};

    /// Une note venue d'une épingle ne dit pas son auteur, quelle que soit la version qui l'a
    /// écrite ; ni fin, ni minuteur.
    #[test]
    fn notes() {
        let cx = Cx {
            t: 0,
            maintenant: 1_800_000_000_000,
            alea: 0,
        };
        let (mut d, _) = Discussions::ouvrir(&cx, Some([1; 32]), "compte".into(), vec![]);
        let quoi = Neuf::Texte {
            x: "Code".to_owned().into(),
            cite: None,
        };
        let e = Evenement::Envoyer {
            demande: 1,
            ik: NOTES,
            quoi,
            minuteur: 5,
        };
        let ecrites = d.traiter(&cx, e).into_iter().find_map(|a| match a {
            Action::Ranger { lignes, .. } => lignes.into_iter().find(|l| l.cle.is_some()),
            _ => None,
        });
        let mienne = ecrites.unwrap().octets.unwrap();
        let montrer = |o: Vec<u8>| {
            let l = Enregistrement {
                ik: NOTES,
                cle: Some(1),
                octets: Secret::new(o),
            };
            let (d, _) = Discussions::ouvrir(&cx, Some([1; 32]), "compte".into(), vec![l]);
            ligne(
                &d,
                None,
                &Groupes::new(),
                &NOTES,
                d.fil(&NOTES).next()?,
                cx.maintenant,
            )
        };
        let v = montrer(mienne.to_vec()).unwrap();
        assert_eq!((&v["moi"], &v["garde"]), (&json!(true), &json!(false)));
        assert_eq!((&v["fin"], &v["minuteur"]), (&Value::Null, &json!(0)));

        let mut j: Value = serde_json::from_slice(&mienne).unwrap();
        j["note"] = json!([b64u(&[2; 32]), "Alice"]);
        j["auteur"] = json!(b64u(&[2; 32]));
        let avant = j["id"].clone();
        let v = montrer(j.to_string().into_bytes()).unwrap();
        assert_eq!((&v["garde"], &v["texte"]), (&json!(true), &json!("Code")));
        assert_eq!((&v["fin"], &v["minuteur"]), (&Value::Null, &json!(0)));
        let dit = v.to_string();
        for x in ["Alice".to_owned(), b64u(&[2; 32])] {
            assert!(!dit.contains(&x), "{dit}");
        }
        assert_ne!(v["id"], avant);
    }

    #[test]
    fn bloque_sans_reseau_ne_se_voit_plus_que_parmi_les_bloques() {
        let (a, b) = ([1; 32], [2; 32]);
        let l = |x: &[Ik]| -> Value { x.iter().map(|ik| json!({ "ik": b64u(ik) })).collect() };
        let mut v = json!({ "contacts": l(&[a, b]), "discussions": l(&[b]), "bloques": l(&[a]) });
        let bloque = BTreeMap::from([(a, "bruno".to_owned())]);
        bloquer(&mut v, &bloque, 3 * JOUR + 5);
        assert_eq!((&v["contacts"], &v["discussions"]), (&l(&[b]), &l(&[b])));
        let voulu = json!([{ "ik": b64u(&a), "pseudo": "bruno", "jour": 3 }]);
        assert_eq!(v["bloques"], voulu);
    }
}
