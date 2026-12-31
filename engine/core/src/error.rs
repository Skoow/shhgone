//! Erreurs du moteur : une variante par message, et `Display` donne le message exact des
//! fonctions TypeScript remplacées (le site les affiche ou les compare tels quels).
use core::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    /// `unb64u` : caractère hors alphabet, longueur impossible ou bits de bourrage non nuls.
    Base64Invalide,
    /// Clé de mauvaise taille.
    TailleInvalide,
    /// Argon2id n'a pas pu s'exécuter (mémoire de 64 Mio refusée).
    Argon2Echec,
    /// L'aléa de la plateforme a échoué (`getRandomValues` qui lève, générateur du système
    /// indisponible) : jamais de tampon nul utilisé à la place.
    AleatoireIndisponible,
    /// Erreur unique de toute ouverture (taille, tag, autre id, autre en-tête, autre clé,
    /// engagement faux) : aucun oracle sur la cause.
    PaquetCorrompu,
    /// Jeton anonyme (Privacy Pass) : clé, réponse ou jeton mal formés, ou signature fausse
    /// (conception du paiement §7).
    JetonInvalide,
    /// Le fournisseur n'a pas pu importer une clé ou chiffrer (lot mal formé, poignée inconnue,
    /// échec de WebCrypto) : jamais un échec d'ouverture, qui reste `PaquetCorrompu`.
    ChiffrementEchec,
    /// Données au-delà du plus grand palier (2 Gio).
    TropGros,
    /// Pièce demandée qui n'existe pas (indice hors de `pieces`).
    SegmentInvalide,
    /// Octets lus par l'hôte qui ne font pas exactement la plage demandée (fichier modifié).
    LectureIncomplete,
    /// Manifeste de plus de MANIFEST_MAX octets, ou de plus de MAX_ITEMS éléments.
    ManifesteTropGros,
    /// Pseudo hors de 3 à 24 graphèmes.
    PseudoLongueur,
    /// Pseudo avec un caractère refusé (émoji, ponctuation, marque mal placée…).
    PseudoCaracteres,
    /// Clé de récupération : ni 32 ni 27 (ancienne clé) caractères une fois blancs et tirets retirés.
    CleRecupLongueur,
    /// Clé de récupération : caractère hors de l'alphabet de Crockford (ou hors des symboles de
    /// contrôle en dernière position).
    CleRecupCaractere,
    /// Clé de récupération : caractère de contrôle faux ou bits de bourrage non nuls (faute de
    /// recopie).
    CleRecupControle,
    /// Identifiant de passkey vide ou de plus de 1 023 octets (WebAuthn niveau 3).
    CredIdInvalide,
}

impl Error {
    /// Message exact, le même pour le site et les apps.
    pub const fn message(self) -> &'static str {
        match self {
            Error::Base64Invalide => "base64url invalide",
            Error::TailleInvalide => "clé ou sel de taille invalide",
            Error::Argon2Echec => "argon2_echec",
            Error::AleatoireIndisponible => "aleatoire_indisponible",
            Error::PaquetCorrompu => "paquet_corrompu",
            Error::JetonInvalide => "jeton_invalide",
            Error::ChiffrementEchec => "chiffrement_echec",
            Error::TropGros => "trop_gros",
            Error::SegmentInvalide => "segment_invalide",
            Error::LectureIncomplete => "lecture_incomplete",
            Error::ManifesteTropGros => "manifeste_trop_gros",
            Error::PseudoLongueur => "pseudo_longueur",
            Error::PseudoCaracteres => "pseudo_caracteres",
            Error::CleRecupLongueur => "cle_recup_longueur",
            Error::CleRecupCaractere => "cle_recup_caractere",
            Error::CleRecupControle => "cle_recup_controle",
            Error::CredIdInvalide => "cred_id_invalide",
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.message())
    }
}

impl std::error::Error for Error {}

pub type Result<T> = core::result::Result<T, Error>;

#[cfg(test)]
mod tests {
    use super::Error;

    #[test]
    fn messages_exacts() {
        assert_eq!(Error::Base64Invalide.to_string(), "base64url invalide");
        assert_eq!(
            Error::TailleInvalide.to_string(),
            "clé ou sel de taille invalide"
        );
        assert_eq!(Error::Argon2Echec.to_string(), "argon2_echec");
        assert_eq!(
            Error::AleatoireIndisponible.to_string(),
            "aleatoire_indisponible"
        );
        assert_eq!(Error::PaquetCorrompu.to_string(), "paquet_corrompu");
        assert_eq!(Error::ChiffrementEchec.to_string(), "chiffrement_echec");
        assert_eq!(Error::TropGros.to_string(), "trop_gros");
        assert_eq!(Error::SegmentInvalide.to_string(), "segment_invalide");
        assert_eq!(Error::LectureIncomplete.to_string(), "lecture_incomplete");
        assert_eq!(Error::ManifesteTropGros.to_string(), "manifeste_trop_gros");
        assert_eq!(Error::PseudoLongueur.to_string(), "pseudo_longueur");
        assert_eq!(Error::PseudoCaracteres.to_string(), "pseudo_caracteres");
        assert_eq!(Error::JetonInvalide.to_string(), "jeton_invalide");
        assert_eq!(Error::CleRecupLongueur.to_string(), "cle_recup_longueur");
        assert_eq!(Error::CleRecupCaractere.to_string(), "cle_recup_caractere");
        assert_eq!(Error::CleRecupControle.to_string(), "cle_recup_controle");
        assert_eq!(Error::CredIdInvalide.to_string(), "cred_id_invalide");
    }
}
