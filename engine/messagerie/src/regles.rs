//! Règles d'une demande de contact reçue, pour une identité, portées de
//! `web/src/contacts/regles.ts` (conception messagerie 2026-12-14 §6), jugées sur l'appareil
//! seulement : le serveur ne connaît ni les contacts, ni les refus, ni les blocages.

pub type Ik = [u8; 32];

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Decision {
    /// 1re demande de cette `IK` (notification ; Accepter, Refuser).
    Nouvelle,
    /// `IK` déjà refusée (sans notification, pastille ; Accepter, Bloquer).
    Seconde,
    /// `IK` bloquée (jetée sans réponse).
    Ignoree,
    /// Même dépôt déjà ouvert (copié par le serveur), ou `IK` déjà en conversation.
    DejaVue,
}

/// Ce que l'identité a déjà décidé (coffre privé) et les empreintes des demandes déjà ouvertes.
pub struct Regles<'a> {
    /// Contacts dont la conversation est utilisable (pas terminée ni perdue).
    pub contacts: &'a [Ik],
    pub refuses: &'a [Ik],
    pub bloques: &'a [Ik],
    pub vues: &'a [Vec<u8>],
}

pub fn decider(ik: &Ik, empreinte: &[u8], e: &Regles) -> Decision {
    if e.bloques.contains(ik) {
        Decision::Ignoree
    } else if e.vues.iter().any(|v| v == empreinte) || e.contacts.contains(ik) {
        Decision::DejaVue
    } else if e.refuses.contains(ik) {
        Decision::Seconde
    } else {
        Decision::Nouvelle
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: Ik = [0xaa; 32];
    const B: Ik = [0xbb; 32];
    const E: [u8; 32] = [0xee; 32];

    fn juger(contacts: &[Ik], refuses: &[Ik], bloques: &[Ik], vue: bool) -> Decision {
        let vues = if vue { vec![E.to_vec()] } else { vec![] };
        let e = Regles {
            contacts,
            refuses,
            bloques,
            vues: &vues,
        };
        decider(&A, &E, &e)
    }

    #[test]
    fn premiere_demande_nouvelle() {
        assert_eq!(juger(&[], &[], &[], false), Decision::Nouvelle);
        assert_eq!(juger(&[B], &[B], &[B], false), Decision::Nouvelle);
    }

    #[test]
    fn ik_refusee_seconde() {
        assert_eq!(juger(&[], &[A], &[], false), Decision::Seconde);
    }

    #[test]
    fn ik_bloquee_ignoree_meme_refusee_meme_deja_vue() {
        assert_eq!(juger(&[], &[A], &[A], true), Decision::Ignoree);
        assert_eq!(juger(&[A], &[], &[A], false), Decision::Ignoree);
    }

    #[test]
    fn empreinte_deja_ouverte_deja_vue_meme_refusee() {
        assert_eq!(juger(&[], &[A], &[], true), Decision::DejaVue);
    }

    #[test]
    fn ik_deja_contact_deja_vue() {
        assert_eq!(juger(&[A], &[], &[], false), Decision::DejaVue);
        assert_eq!(juger(&[A], &[A], &[], false), Decision::DejaVue);
    }
}
