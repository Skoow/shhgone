//! Serveur fermé par l'exploitant (D42-267) : reconnu, redit, puis rouvert, sans le marteler.
use serde_json::json;
use shhdrop_messagerie::annuaire::Reponse;
use shhdrop_messagerie::maintenance::{Action, Fermeture, Maintenance, lire};

fn reponse(statut: u16, corps: &str) -> Reponse<'_> {
    Reponse {
        statut,
        date_ms: None,
        corps: corps.as_bytes(),
    }
}

const FERME: &str = r#"{"error":"closed"}"#;
const OUVERT: &str = r#"{"maintenance":null,"services":{"appels":"ok","compte":"ok"}}"#;

fn fermee(texte: &str, retour: u64) -> String {
    json!({ "maintenance": null, "services": {}, "ferme": { "texte": texte, "retour": retour } })
        .to_string()
}

fn dit(texte: &str, retour: Option<u64>) -> Option<Action> {
    let texte = texte.into();
    Some(Action::Fermee(Fermeture { texte, retour }))
}

#[test]
fn ferme_montre_puis_rouvert_sans_relance() {
    let mut m = Maintenance::default();
    assert_eq!(lire().route, "status");
    assert!(!lire().session);
    assert_eq!(m.recue(0, &reponse(503, FERME)), Some(Action::Lire));
    // Une lecture à la fois.
    assert_eq!(m.recue(1, &reponse(503, FERME)), None);
    assert_eq!(m.coupee(2), None);
    let corps = fermee("De retour à 9 h.", 1_798_761_600);
    let attendu = dit("De retour à 9 h.", Some(1_798_761_600_000));
    assert_eq!(m.etat(10, 0, Some(&reponse(200, &corps))), attendu);
    assert!(m.fermee().is_some());

    // Relu après 20 à 40 s, jamais sur les refus d'ici là ; ce qui ne change pas n'est pas redit.
    for n in 0..100 {
        assert_eq!(m.recue(11 + n, &reponse(503, FERME)), None);
        assert_eq!(m.coupee(11 + n), None);
    }
    assert_eq!(m.reveil(), Some(20_010));
    assert_eq!(m.heure(20_009), None);
    assert_eq!(m.heure(20_010), Some(Action::Lire));
    assert_eq!(m.heure(20_011), None);
    assert_eq!(m.etat(20_020, u16::MAX, Some(&reponse(200, &corps))), None);
    assert_eq!(m.reveil(), Some(20_020 + 39_999));

    // Autre message, sans heure ; puis plus de réponse : toujours fermé.
    let mut t = m.reveil().unwrap();
    assert_eq!(m.heure(t), Some(Action::Lire));
    let r = m.etat(t, 0, Some(&reponse(200, &fermee("", 0))));
    assert_eq!(r, dit("", None));
    for r in [
        None,
        Some(reponse(503, r#"{"error":"busy"}"#)),
        Some(reponse(200, "<html>")),
        Some(reponse(200, "{}")),
    ] {
        t = m.reveil().unwrap();
        assert_eq!(m.heure(t), Some(Action::Lire));
        assert_eq!(m.etat(t, 0, r.as_ref()), None);
        assert!(m.fermee().is_some());
    }

    t = m.reveil().unwrap();
    assert_eq!(m.heure(t), Some(Action::Lire));
    let r = m.etat(t, 0, Some(&reponse(200, OUVERT)));
    assert_eq!((r, m.reveil()), (Some(Action::Rouverte), None));
    assert!(m.fermee().is_none());
}

/// Une panne, une pause ou une surcharge ne sont pas une maintenance.
#[test]
fn un_autre_refus_ne_ferme_rien() {
    let mut m = Maintenance::default();
    for (statut, corps) in [
        (503, r#"{"error":"busy"}"#),
        (503, r#"{"error":"frozen"}"#),
        (503, r#"{"error":"maintenance"}"#),
        (503, ""),
        (502, "<html>"),
        (500, FERME),
        (200, FERME),
        (403, FERME),
        (503, r#"{"error":["closed"]}"#),
    ] {
        assert_eq!(
            m.recue(0, &reponse(statut, corps)),
            None,
            "{statut} {corps}"
        );
    }
    assert_eq!(m.reveil(), None);
    // Coupure sans raison : on demande, c'est ouvert, rien n'est dit.
    assert_eq!(m.coupee(0), Some(Action::Lire));
    assert_eq!(m.etat(1, 0, Some(&reponse(200, OUVERT))), None);
    // Un réseau qui coupe sans cesse : une lecture toutes les 30 s.
    let mut lectures = 0;
    for t in (100..120_000).step_by(100) {
        let lit = [m.coupee(t), m.heure(t)];
        if lit.contains(&Some(Action::Lire)) {
            lectures += 1;
            assert_eq!(m.etat(t, 0, None), None);
        }
    }
    assert_eq!(lectures, 3);
}

/// Un refus `closed` est cru, mais c'est l'état qui ferme : un relais qui mentirait ne fait pas
/// tourner l'app en rond.
#[test]
fn refus_contredit_par_l_etat() {
    let mut m = Maintenance::default();
    let mut lectures = 0;
    for t in (0..60_000).step_by(100) {
        if m.recue(t, &reponse(503, FERME)) == Some(Action::Lire) {
            lectures += 1;
            assert_eq!(m.etat(t, 0, Some(&reponse(200, OUVERT))), None);
        }
    }
    assert_eq!(lectures, 12);
    // Une coupure, moins pressée, ne retarde pas la lecture qu'un refus attend.
    let t = 60_000;
    assert_eq!(m.recue(t, &reponse(503, FERME)), Some(Action::Lire));
    assert_eq!(m.etat(t, 0, Some(&reponse(200, OUVERT))), None);
    assert_eq!(m.recue(t, &reponse(503, FERME)), None);
    assert_eq!(m.coupee(t), None);
    assert_eq!(m.reveil(), Some(t + 5_000));
}

/// Message d'un serveur compromis : ni caractère de contrôle, ni plus long qu'un vrai ; un état
/// déformé ferme quand même, sans message.
#[test]
fn message_nettoye_et_borne() {
    for (corps, attendu) in [
        (fermee("a\u{202E}b\u{0}c", 0), dit("abc", None)),
        (fermee(&"é".repeat(500), 0), dit(&"é".repeat(120), None)),
        (fermee("a", u64::MAX), dit("a", Some(u64::MAX))),
        (r#"{"services":{},"ferme":{}}"#.into(), dit("", None)),
        (
            r#"{"services":{},"ferme":{"texte":1,"retour":-1}}"#.into(),
            dit("", None),
        ),
    ] {
        let mut m = Maintenance::default();
        assert_eq!(m.coupee(0), Some(Action::Lire));
        assert_eq!(m.etat(0, 0, Some(&reponse(200, &corps))), attendu);
    }
}
