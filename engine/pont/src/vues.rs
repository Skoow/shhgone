//! Ce que les écrans montrent, en lecture seule : rien de secret n'y est, sinon les textes eux-mêmes.
use serde_json::{Value, json};
use shhdrop_core::encoding::b64u;
use shhdrop_messagerie::Ik;
use shhdrop_messagerie::annuaire::Niveau;
use shhdrop_messagerie::app::App;
use shhdrop_messagerie::coffres::{Bouclier, Verrou};
use shhdrop_messagerie::contacts::DemandeRecue;
use shhdrop_messagerie::conversations::{Conversations, Remise, Sortante};
use shhdrop_messagerie::discussions::{Corps, Discussions, Etat, Ligne, Piece};
use shhdrop_messagerie::fichiers::Transfert;
use shhdrop_salon::SortePiece;

pub fn demande(d: &DemandeRecue) -> Value {
    json!({ "n": d.n, "ik": b64u(&d.ik), "pseudo": d.pseudo, "message": d.message, "qr": d.qr,
        "jetable": d.jetable, "ik_change": d.ik_change })
}

/// Contacts, demandes envoyées, bloqués, discussions.
pub fn compte(app: &App, maintenant: u64) -> Value {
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
            "dernier": r.dernier.and_then(|l| ligne(d?, conv, &r.ik, l, maintenant)) })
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
        "statut": conv.map(|c| format!("{:?}", c.statut()).to_lowercase()),
    })
}

/// Lignes d'une discussion, et vrai si l'une attend encore d'être déposée.
pub fn fil(app: &App, ik: &Ik, maintenant: u64) -> (Vec<Value>, bool) {
    let Some(d) = app.discussions() else {
        return (Vec::new(), false);
    };
    let conv = app.contacts().and_then(|c| c.conversations());
    let mut en_route = false;
    let l = d.fil(ik).filter_map(|l| {
        let v = ligne(d, conv, ik, l, maintenant)?;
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

fn ligne(
    d: &Discussions,
    conv: Option<&Conversations>,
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
        Corps::Texte { x, .. } => Some(json!([c.moi, x.as_str()])),
        _ => None,
    });
    let vu = d.vu_montre(l);
    let est = |e: Option<&Ligne>| e.is_some_and(|e| e.id == l.id);
    let epingles = [est(d.epingle(ik)), est(d.epingle_autre(ik))];
    let piece = match &l.corps {
        Corps::Piece(p) => Some(piece(d, ik, l, p)),
        _ => None,
    };
    Some(json!({
        "id": b64u(&l.id), "moi": l.moi, "piece": piece, "heure": l.heure, "sorte": sorte, "texte": texte,
        "cite": cite, "minuteur": l.minuteur, "etat": etat(conv, l, vu.is_some(), maintenant),
        // Lu, le compte à rebours se montre ; la lecture tue par l'autre ne se devine pas.
        "fin": vu.or(l.vu.filter(|_| !l.moi)).map(|_| l.fin()),
        "modifie": l.modifie, "non_lu": l.non_lu, "ma": l.ma_reaction, "sa": l.sa_reaction,
        "epingles": epingles,
    }))
}
