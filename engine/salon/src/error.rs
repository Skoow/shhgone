//! Erreurs du salon : une variante par cause, `Display` en `snake_case` français.
use core::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    /// Erreur unique de toute ouverture de trame (taille, tag, en-tête, clé, bourrage) :
    /// aucun oracle sur la cause.
    TrameCorrompue,
    /// Texte vide après nettoyage.
    TexteInvalide,
    /// Texte de plus de 2 000 graphèmes ou de plus de 3 500 octets (extrait : 140 graphèmes).
    TexteTropLong,
    /// Pseudonyme hors des règles de la spécification (§39.4, point 4).
    PseudoInvalide,
    /// Message (JSON) illisible, d'un mauvais format, ou champ hors des règles.
    MessageInvalide,
    /// Charge supérieure à `MAX_CHARGE` octets (à l'envoi : l'appelant connaît la cause).
    TropGrand,
    /// En-tête de trame illisible sans clé (taille, marque, bits réservés) : ne sert qu'à
    /// `lire_en_tete` ; `ouvrir` renvoie toujours `TrameCorrompue`.
    EnTeteInvalide,
    /// Message MLS d'une époque que ce membre n'a plus (plus d'une époque de retard) ou pas
    /// encore (Commit manqué).
    EpoquePerdue,
    /// Commit contraire à la politique d'adhésion : refusé avant fusion, l'état ne change pas.
    CommitRefuse,
    /// Ce salon n'est pas (ou plus) membre du groupe MLS.
    NonMembre,
    /// Octets MLS illisibles, mal formés, d'un autre groupe ou d'une forme refusée
    /// (GroupInfo, message en clair, external commit ou proposition externe).
    MlsInvalide,
    /// Un Commit de ce membre attend encore son écho du serveur : ni autre Commit, ni envoi
    /// (un message chiffré maintenant le serait à l'époque que ce Commit ferme, lisible par un
    /// membre qu'il retire).
    CommitEnCours,
    /// Envoi refusé : un siège que le serveur a dit parti (0x03) ou exclu (0x09) a encore une
    /// feuille dans l'arbre et lirait le message. Le retirer d'abord (`a_retirer`, `retirer`),
    /// puis renvoyer.
    RetraitEnAttente,
    /// Message `rotation` refusé : il ne vient pas du créateur, n'est pas de l'époque courante,
    /// ou un siège parti ou exclu est encore dans l'arbre (il aurait pu lire la nouvelle clé).
    /// La clé qu'il porte ne doit pas servir ; le créateur renvoie la rotation.
    RotationRefusee,
    /// Déjà membre du groupe (rejoindre ou KeyPackage demandés deux fois).
    DejaMembre,
    /// Aucun membre du groupe n'occupe ce siège.
    SiegeInconnu,
    /// Erreur interne (OpenMLS, aléa du système, stockage) : jamais causée par une entrée.
    MlsInterne,
    /// En attente d'entrer, la file des trames et annonces gardées (2 000 au plus) est pleine :
    /// l'arrivant ne pourra pas suivre le groupe et doit recommencer comme nouvel arrivant.
    AttentePleine,
    /// Nom du salon vide après nettoyage ou trop long (`nettoyer_nom_salon`), ou extension de
    /// nom du contexte du groupe mal formée.
    NomSalonInvalide,
    /// Renommage refusé avant tout envoi : une feuille qui restera dans le groupe n'annonce pas
    /// la capacité du nom (`EXTENSION_NOM`, membre entré avec une version d'avant le 3 décembre) ;
    /// le Commit serait refusé par tous. Possible après le renouvellement du salon.
    NomVersionAncienne,
    /// État gardé sur l'appareil (`Salon::exporter`) illisible, abîmé, d'une autre version, d'un
    /// autre salon (clés après une rotation) ou incohérent (feuille, identité, groupe) : repartir
    /// comme une reprise (nouvelle identité). Aucun détail sur la cause.
    EtatIllisible,
    /// Description du groupe (conception salon à entrée libre §6) illisible : autre salon,
    /// `R_d` changé, taille ou format faux, GroupInfo d'une autre suite, d'un autre groupe ou
    /// contraire aux annonces du serveur. Aucun détail sur la cause.
    DescriptionInvalide,
    /// Colis de rotation (§7.6) refusé : signature de rôle fausse, autre siège, numéro `n`
    /// ancien ou rejoué, clé de retour qui ne l'ouvre pas.
    ColisInvalide,
    /// L'entrée par external commit a perdu : un autre Commit de la même époque est passé avant
    /// (ordre `seq`), ou la politique la refuse à son écho. Relire la description et recommencer.
    /// Conversation : le retour par le point (`revenir`) a perdu de même ; relire le point.
    EntreePerdue,
    /// Certificat d'appareil (`lire_certificat`) refusé : taille fausse, clé d'identité qui
    /// n'est pas un point valide, ou signature fausse (`verify_strict`). Aucun détail sur la cause.
    CertificatInvalide,
    /// Demande de contact (`ouvrir_demande`) refusée : taille fausse, autre destinataire, octet
    /// changé, clair mal formé ; au scellement : Welcome vide. Aucun détail sur la cause.
    DemandeInvalide,
    /// Message d'une demande de contact qui contient un lien (« :// » ou « www. »).
    LienInterdit,
    /// Invitation QR (`lire_invitation_qr`) illisible : préfixe, base64url, taille ou `ik`.
    InvitationInvalide,
    /// Clé de demandes refusée (`verifier_cle_demandes`) : taille fausse, `ik` hors de la courbe,
    /// signature fausse, d'une autre `IK` ou d'un autre jour. Aucun détail sur la cause.
    CleDemandesInvalide,
    /// Clé de demandes bien certifiée mais trop vieille, ou datée de l'avenir (heure
    /// fausse) : rien n'est scellé pour elle.
    CleDemandesPerimee,
    /// Entrée d'annuaire signée refusée (`lire_entree_signee`, `verifier_demande`) : taille,
    /// pseudo, signature du serveur, `ik` autre que celle de la demande ou entrée trop ancienne
    /// (`verifier_demande`). Aucun détail.
    EntreeInvalide,
    /// Clé de jetons de l'annuaire refusée (`verifier_cle_jetons`) : signature du serveur fausse,
    /// ou clé du serveur hors de la courbe. Aucun détail.
    CleJetonsInvalide,
    /// KeyPackage ou Welcome d'une autre suite MLS que 0x0011 (rétrogradation), refusé avant
    /// toute autre vérification.
    SuiteRefusee,
    /// Conversation : commit externe d'un autre appareil du même compte (même clé d'appareil,
    /// revenu par le point) qui retire notre feuille ; refusé, l'état ne change pas. Cet appareil
    /// n'est plus dans la conversation tant qu'il n'y revient pas lui-même.
    AutreAppareil,
    /// Point de reprise `SHP1` illisible : taille, marque, autre boîte, octet changé, bourrage, ou
    /// GroupInfo d'une autre époque que celle en clair. Aucun détail sur la cause.
    PointInvalide,
    /// Trajet (`trajet.rs`) refusé : suite de points illisible (version, taille, mode), point hors
    /// du globe, heures pas croissantes d'au moins 10 s, lot vide ou trop long, point en avance
    /// sur l'horloge, fenêtre impossible. Aucun détail sur la cause.
    TrajetInvalide,
    /// Canal (`canal.rs`) ou lien de groupe (`lien_groupe.rs`) : bloc, signature ou champ refusé. Aucun détail sur la cause.
    CanalInvalide,
}

pub type Result<T> = core::result::Result<T, Error>;

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Error::TrameCorrompue => "trame_corrompue",
            Error::TexteInvalide => "texte_invalide",
            Error::TexteTropLong => "texte_trop_long",
            Error::PseudoInvalide => "pseudo_invalide",
            Error::MessageInvalide => "message_invalide",
            Error::TropGrand => "trop_grand",
            Error::EnTeteInvalide => "en_tete_invalide",
            Error::EpoquePerdue => "epoque_perdue",
            Error::CommitRefuse => "commit_refuse",
            Error::NonMembre => "non_membre",
            Error::MlsInvalide => "mls_invalide",
            Error::CommitEnCours => "commit_en_cours",
            Error::RetraitEnAttente => "retrait_en_attente",
            Error::RotationRefusee => "rotation_refusee",
            Error::DejaMembre => "deja_membre",
            Error::SiegeInconnu => "siege_inconnu",
            Error::MlsInterne => "mls_interne",
            Error::AttentePleine => "attente_pleine",
            Error::NomSalonInvalide => "nom_salon_invalide",
            Error::NomVersionAncienne => "nom_ancienne_version",
            Error::EtatIllisible => "etat_illisible",
            Error::DescriptionInvalide => "description_invalide",
            Error::ColisInvalide => "colis_invalide",
            Error::EntreePerdue => "entree_perdue",
            Error::CertificatInvalide => "certificat_invalide",
            Error::DemandeInvalide => "demande_invalide",
            Error::LienInterdit => "lien_interdit",
            Error::InvitationInvalide => "invitation_invalide",
            Error::CleDemandesInvalide => "cle_demandes_invalide",
            Error::CleDemandesPerimee => "cle_demandes_perimee",
            Error::EntreeInvalide => "entree_invalide",
            Error::CleJetonsInvalide => "cle_jetons_invalide",
            Error::SuiteRefusee => "suite_refusee",
            Error::AutreAppareil => "autre_appareil",
            Error::PointInvalide => "point_invalide",
            Error::TrajetInvalide => "trajet_invalide",
            Error::CanalInvalide => "canal_invalide",
        })
    }
}

impl core::error::Error for Error {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn display_snake_case() {
        assert_eq!(Error::TrameCorrompue.to_string(), "trame_corrompue");
        assert_eq!(Error::TexteInvalide.to_string(), "texte_invalide");
        assert_eq!(Error::TexteTropLong.to_string(), "texte_trop_long");
        assert_eq!(Error::PseudoInvalide.to_string(), "pseudo_invalide");
        assert_eq!(Error::MessageInvalide.to_string(), "message_invalide");
        assert_eq!(Error::TropGrand.to_string(), "trop_grand");
        assert_eq!(Error::EnTeteInvalide.to_string(), "en_tete_invalide");
        assert_eq!(Error::EpoquePerdue.to_string(), "epoque_perdue");
        assert_eq!(Error::CommitRefuse.to_string(), "commit_refuse");
        assert_eq!(Error::NonMembre.to_string(), "non_membre");
        assert_eq!(Error::MlsInvalide.to_string(), "mls_invalide");
        assert_eq!(Error::CommitEnCours.to_string(), "commit_en_cours");
        assert_eq!(Error::RetraitEnAttente.to_string(), "retrait_en_attente");
        assert_eq!(Error::RotationRefusee.to_string(), "rotation_refusee");
        assert_eq!(Error::DejaMembre.to_string(), "deja_membre");
        assert_eq!(Error::SiegeInconnu.to_string(), "siege_inconnu");
        assert_eq!(Error::MlsInterne.to_string(), "mls_interne");
        assert_eq!(Error::AttentePleine.to_string(), "attente_pleine");
        assert_eq!(Error::NomSalonInvalide.to_string(), "nom_salon_invalide");
        assert_eq!(
            Error::NomVersionAncienne.to_string(),
            "nom_ancienne_version"
        );
        assert_eq!(Error::EtatIllisible.to_string(), "etat_illisible");
        assert_eq!(
            Error::DescriptionInvalide.to_string(),
            "description_invalide"
        );
        assert_eq!(Error::ColisInvalide.to_string(), "colis_invalide");
        assert_eq!(Error::EntreePerdue.to_string(), "entree_perdue");
        assert_eq!(Error::CertificatInvalide.to_string(), "certificat_invalide");
        assert_eq!(Error::DemandeInvalide.to_string(), "demande_invalide");
        assert_eq!(Error::LienInterdit.to_string(), "lien_interdit");
        assert_eq!(Error::InvitationInvalide.to_string(), "invitation_invalide");
        assert_eq!(
            Error::CleDemandesInvalide.to_string(),
            "cle_demandes_invalide"
        );
        assert_eq!(
            Error::CleDemandesPerimee.to_string(),
            "cle_demandes_perimee"
        );
        assert_eq!(Error::EntreeInvalide.to_string(), "entree_invalide");
        assert_eq!(Error::CleJetonsInvalide.to_string(), "cle_jetons_invalide");
        assert_eq!(Error::SuiteRefusee.to_string(), "suite_refusee");
        assert_eq!(Error::PointInvalide.to_string(), "point_invalide");
        assert_eq!(Error::AutreAppareil.to_string(), "autre_appareil");
        assert_eq!(Error::TrajetInvalide.to_string(), "trajet_invalide");
        assert_eq!(Error::CanalInvalide.to_string(), "canal_invalide");
    }
}
