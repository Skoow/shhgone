//! Ce que les écrans montrent, en lecture seule : rien de secret n'y est, sinon les textes eux-mêmes.
use crate::pieces::Id;
use serde_json::{Value, json};
use shhdrop_core::encoding::b64u;
use shhdrop_core::kdf::sha256;
use shhdrop_messagerie::Ik;
use shhdrop_messagerie::annuaire::Niveau;
use shhdrop_messagerie::app::App;
use shhdrop_messagerie::coffres::{Bouclier, Verrou};
use shhdrop_messagerie::contacts::DemandeRecue;
use shhdrop_messagerie::conversations::{Conversations, Remise, Sortante};
use shhdrop_messagerie::discussions::{Corps, Discussions, Etat, Invite, Ligne, Piece, Sondage};
use shhdrop_messagerie::fichiers::Transfert;
use shhdrop_salon::{FicheGroupe, SortePiece, id_groupe};
use std::collections::BTreeMap;

pub type Groupes = BTreeMap<Ik, FicheGroupe>;

pub fn demande(d: &DemandeRecue) -> Value {
    json!({ "n": d.n, "ik": b64u(&d.ik), "pseudo": d.pseudo, "message": d.message, "qr": d.qr,
        "jetable": d.jetable, "ik_change": d.ik_change })
}

/// Contacts, demandes envoyées, bloqués, discussions.
pub fn compte(app: &App, groupes: &Groupes, maintenant: u64) -> Value {
    let contacts = app.contacts();
    let prive = contacts.and_then(|c| c.prive());
    let conv = contacts.and_then(|c| c.conversations());
    let jeu = prive.map(|p| &p.premiere);
    let connus = jeu.map_or(&[][..], |j| &j.contacts);
    let amis = connus.iter().map(|c| {
        let b = app.bouclier(None, c.ik());
        json!({ "ik": b64u(c.ik()), "pseudo": c.pseudo(),
            "reconnue": matches!(b, Some(Bouclier::Reconnue(_))), "a_revoir": b == Some(&Bouclier::Perdu),
            "jetable": c.jetable(), "ouverte": conv.is_some_and(|v| v.en_conversation(c.ik())) })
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
            "activite": r.activite, "pseudo": app.nom_garde(&r.ik),
            "dernier": r.dernier.and_then(|l| ligne(d?, conv, groupes, &r.ik, l, maintenant)) })
    });
    let verrou = app.profil().map(|p| p.verrou.unwrap_or(Verrou::DEFAUT));
    json!({
        "verrou": verrou.map(|v| json!([v.actif, v.delai])),
        "vu_masque": prive.is_some_and(|p| p.vu_masque),
        "introuvable": jeu.is_some_and(|j| j.niveau == Some(Niveau::Introuvable)),
        "ik": conv.map(|c| b64u(c.identite().certificat().ik())),
        "pseudo": app.profil().map(|p| &p.pseudo),
        "contacts": amis.collect::<Vec<_>>(),
        "attendues": attendues.map(|c| b64u(&c.ik)).collect::<Vec<_>>(),
        "bloques": bloques.collect::<Vec<_>>(),
        "discussions": fils.collect::<Vec<_>>(),
        "groupes": groupes.iter().map(|(ik, f)| groupe(app, ik, f)).collect::<Vec<_>>(),
        "invitations": invitations(app),
        "statut": conv.map(|c| format!("{:?}", c.statut()).to_lowercase()),
    })
}

pub fn invitation(l: &Ligne) -> Option<&Invite> {
    match &l.corps {
        Corps::Invitation { quoi, .. } if !l.moi => Some(quoi),
        _ => None,
    }
}

fn groupe(app: &App, ik: &Ik, f: &FicheGroupe) -> Value {
    let conv = app.contacts().and_then(|c| c.conversations());
    let la = |x: &Ik| f.membres.iter().any(|m| m.ik == *x);
    let proposes = conv.map_or(&[][..], |c| c.proposes(ik)).iter();
    let candidats = app.discussions().into_iter().flat_map(|d| d.fil(ik));
    let candidats = candidats.filter_map(|l| match (&l.corps, invitation(l)?) {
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
    json!({
        "ik": b64u(ik), "nom": f.nom, "minuteur": f.minuteur as u8,
        "photo": f.photo.as_ref().map(|o| b64u(&sha256(o))),
        "membres": membres.collect::<Vec<_>>(),
        "proposes": proposes.filter(|x| !la(x)).map(|x| b64u(x)).collect::<Vec<_>>(),
        "candidats": candidats.collect::<Vec<_>>(),
    })
}

/// Toutes les lignes d'invitation reçues, avec leur discussion et leur groupe.
fn recues(app: &App) -> impl Iterator<Item = (Ik, Ik, &Ligne, &Invite)> {
    let d = app.discussions();
    let fils = d.map_or(Vec::new(), Discussions::liste).into_iter();
    let lignes = fils.flat_map(move |r| {
        d.into_iter()
            .flat_map(move |d| d.fil(&r.ik).map(move |l| (r.ik, l)))
    });
    lignes.filter_map(|(ik, l)| {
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
fn invitations(app: &App) -> Vec<Value> {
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

fn dedans(app: &App, groupe: &Ik) -> bool {
    let conv = app.contacts().and_then(|c| c.conversations());
    conv.is_some_and(|c| c.groupes().any(|x| x == groupe))
}

/// Lignes de ce groupe qui n'attendent plus rien : j'y suis entré, ou le candidat est admis. Gardées, elles
/// inviteraient de nouveau après un départ.
pub fn repondues(app: &App, groupe: &Ik) -> Vec<(Ik, Id)> {
    let conv = app.contacts().and_then(|c| c.conversations());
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

pub fn fil(app: &App, groupes: &Groupes, ik: &Ik, maintenant: u64) -> (Vec<Value>, bool) {
    let Some(d) = app.discussions() else {
        return (Vec::new(), false);
    };
    let conv = app.contacts().and_then(|c| c.conversations());
    let mut en_route = false;
    let l = d.fil(ik).filter_map(|l| {
        let v = ligne(d, conv, groupes, ik, l, maintenant)?;
        en_route |= v["etat"] == "attente";
        Some(v)
    });
    (l.collect(), en_route)
}

fn etat(conv: Option<&Conversations>, l: &Ligne, vu: bool, maintenant: u64) -> &'static str {
    let id = match l.etat {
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
        Transfert::Envoi { .. } | Transfert::Recue => "ici",
        Transfert::Reception { voulue: true, .. } => "arrive",
        Transfert::Reception { .. } => "propose",
        Transfert::Disparue => "disparue",
        Transfert::Illisible => "illisible",
    };
    let (faits, sur) = d.progres(ik, &l.id).unwrap_or((0, 1));
    json!({ "sorte": sorte, "mime": p.mime, "taille": p.taille, "duree": p.duree_ms, "etat": etat,
        "faits": faits, "sur": sur })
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
    let presents = groupes.get(ik).map(|f| {
        let l = f.membres.iter().filter(|m| m.pseudo.is_some());
        l.count() - 1
    });
    let (vu, fin) = match presents {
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
        Corps::Sondage(s) => Some(vote(s, l, groupes.get(ik)?, conv?, maintenant)),
        _ => None,
    };
    Some(json!({
        "id": b64u(&l.id), "moi": l.moi, "piece": piece, "heure": l.heure, "sorte": sorte, "texte": texte,
        "cite": cite, "minuteur": l.minuteur, "etat": etat(conv, l, vu.is_some(), maintenant),
        "fin": fin.map(|_| l.fin()),
        "auteur": l.auteur.map(|a| b64u(&a)),
        "reactions": l.reactions.iter().map(|(k, e)| json!([b64u(k), e])).collect::<Vec<_>>(),
        "sondage": sondage,
        "epingle_de": d.epingle_de(ik).filter(|_| epingles[1]).map(|a| b64u(&a)),
        "modifie": l.modifie, "non_lu": l.non_lu, "ma": l.ma_reaction, "sa": l.sa_reaction,
        "epingles": epingles,
    }))
}
