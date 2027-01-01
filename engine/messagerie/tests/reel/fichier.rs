//! Ce qu'une app modifiée tente sur le fichier d'un autre, à la main sur une connexion à part.
use crate::serveur::{Serveur, alea};
use shhdrop_core::encoding::b64u;
use shhdrop_messagerie::protocole;
use std::time::Duration;

/// Le serveur, et de quoi y ouvrir une connexion à part.
pub struct Voie<'a> {
    pub srv: &'a Serveur,
    pub passe: Vec<u8>,
}

/// Demande `sorte` sur une connexion à part, au nom du `membre` d'un groupe ; `Err` : code du refus.
pub fn demander(
    v: &Voie,
    membre: Option<&[u8; 32]>,
    sorte: u8,
    champs: &[&[u8]],
) -> Result<Vec<u8>, u8> {
    let (srv, id) = (v.srv, alea::<16>());
    let mut ws = srv.connecter().unwrap();
    ws.envoyer(srv, &[&[0x0E][..], &v.passe].concat());
    let m = [&[sorte][..], &id, &champs.concat()].concat();
    ws.envoyer(srv, &protocole::au_nom(membre, m));
    let mut autres = Vec::new();
    let r = loop {
        let (n, m) = srv
            .recevoir(Duration::from_secs(20))
            .expect("aucune réponse");
        match m {
            Ok(m) if n == ws.numero && m[0] == 0x87 && m[1..17] == id => break Ok(m[17..].to_vec()),
            Ok(m) if n == ws.numero && m[0] == 0x83 && m[1..17] == id => break Err(m[17]),
            Err(code) if n == ws.numero => panic!("{sorte:#x} : connexion fermée, {code}"),
            m => autres.push((n, m)),
        }
    };
    srv.cote.borrow_mut().extend(autres);
    r
}

/// Statut de la lecture du premier segment avec ce jeton.
pub fn premier(srv: &Serveur, jeton: &str) -> u16 {
    let entete = [("Authorization", format!("Bearer {jeton}"))];
    let r = srv.requete("GET", "/api/boxes/files/segments/0", &entete, None);
    r.unwrap().statut
}

/// Refusé à qui n'a pas la bonne lecture, la bonne boîte ou le bon jeton.
pub fn refuse(v: &Voie, fichier: &[u8; 16], boite: &[u8; 16], lecture: &[u8; 32], envoi: &str) {
    for (b, l) in [(boite, &alea()), (&alea(), lecture)] {
        for sorte in [0x0B, 0x0C] {
            assert_eq!(demander(v, None, sorte, &[b, l, fichier]), Err(10));
        }
    }
    for j in [envoi, &b64u(&alea::<64>())] {
        assert_ne!(premier(v.srv, j), 200);
    }
}
