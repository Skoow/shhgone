//! Conversations des apps : MLS, trames, messages, canaux. Comme `shhdrop-core`, aucune dépendance au navigateur, à
//! l'horloge, aux fichiers ni au réseau : l'aléa vient de la plateforme (getrandom).
#![forbid(unsafe_code)]

mod canal;
mod cles;
mod conversation;
mod demande;
mod description;
mod effacement;
mod emoji;
mod error;
mod groupe;
mod groupe_conv;
mod identite;
mod lien_groupe;
mod message;
mod messages_conv;
mod moment;
mod point;
mod signalement;
mod stockage;
mod texte;
pub mod traces;
pub mod trajet;
mod trame;
mod trame4;
mod transport;

pub use canal::{
    ABONNES_MAX, ADMINISTRATEURS_MAX, Accueil, Avis, BLOC, BLOC_MAX, Canal, Chaine, CleCanal, Cles,
    DemandeCanal, ETAPES_MAX, Fiche, Publication, Recollage, Remise, Reponse,
    SecretAdministrateurs, TAILLE_BLOC_AUTEUR, TAILLE_CLE_REMISE, TAILLE_COLIS_ABONNE,
    TAILLE_COLIS_ADMINISTRATEUR, TAILLE_DEMANDE_CANAL, TAILLE_FICHE_SCELLEE, TAILLE_PREUVE_CANAL,
    TAILLE_REPONSES, Total, cle_publication, ecrire_totaux, jeton_lien_canal, lire_remise,
    lire_totaux, ouvrir_accueil, ouvrir_colis_canal, ouvrir_publication, ouvrir_reponses, publier,
    sceller_accueil, sceller_auteur, sceller_colis_canal, sceller_reponses, secret_lien_canal,
    tirer_secret, trames_publication,
};
pub use cles::{
    CleAcces, ClesSalon, cle_acces, cle_maitre, cles_depuis_maitre, cles_salon, jeton_gestion,
};
pub use conversation::{
    Conversation, IdentiteCompte, Recu, creer_conversation, key_package_compte,
    key_package_compte_ordinaire, lire_credential_compte, rejoindre_conversation, revenir,
};
pub use demande::{
    Age, CleDemandes, Demande, ETIQUETTE_ANNUAIRE, ETIQUETTE_BOITE, ETIQUETTE_CLE_DEMANDES,
    ETIQUETTE_CLE_JETONS, ETIQUETTE_PREUVE_QR, EntreeSignee, GARDE_CLE_JOURS, INFO_DEMANDE,
    InvitationLue, LienNeuf, MESSAGE_DEMANDE_MAX, PREFIXE_QR, PSEUDO_ENTREE_MAX,
    ROTATION_CLE_JOURS, TAILLE_BLOC_LIEN, TAILLE_CLE_DEMANDES, TAILLE_DEMANDE, TOLERANCE_JOURS,
    Trousseau, VALIDITE_CLE_JOURS, VIGNETTE_MAX, boite_demandes, invitation_qr, jeton_lien,
    jeton_qr, lire_age, lire_entree_signee, lire_invitation_qr, lire_lien, message_demande,
    ouvrir_lien, preuve_qr, sceller_demande, sceller_lien, verifier_cle_demandes,
    verifier_cle_jetons, verifier_demande, verifier_preuve_qr, vignette_valide,
};
pub use description::{
    DescriptionOuverte, TAILLE_COLIS, TAILLE_DESCRIPTION, TAILLE_O_DESCRIPTION, cle_retour,
    decoder_carnet, encoder_carnet, enonce_retour, ouvrir_colis, ouvrir_description,
    sceller_description,
};
pub use effacement::{Etat, delai_ms, etat};
pub use error::{Error, Result};
pub use groupe::{cle_publique_role, code_verification, extensions_nom, extensions_v4};
pub use groupe_conv::{
    FicheGroupe, GesteGroupe, LIENS_MAX, LienPose, MEMBRES_MAX, Membre, creer_groupe, d_un_commit,
    entrer_groupe, id_groupe,
};
pub use identite::{
    CODE_SECURITE_CHIFFRES, Certificat, CleIdentite, ETIQUETTE_CERTIFICAT, TAILLE_CERTIFICAT,
    certifier, code_securite, graine_identite_neuve, lire_certificat,
};
pub use lien_groupe::{
    AccueilGroupe, DemandeGroupe, LienGroupe, TAILLE_DEMANDE_GROUPE, TAILLE_REPONSE_GROUPE,
    graine_lien_groupe, jeton_lien_groupe, ouvrir_accueil_groupe, ouvrir_reponse_groupe,
    sceller_reponse_groupe,
};
pub use message::{
    Activite, Enregistrement, Enveloppe, Graine, IdMessage, JSON_MAX, Message, PALIER_MAX,
    ProfilSigne, RefPiece, SIGNAL_MAX, SIGNAL_MORCEAUX, SortePiece, SorteSignal, decoder,
    effacer as effacer_json, encoder, nouvel_id,
};
pub use messages_conv::{
    AFFICHAGE_MS, Capture, Coche, Coffre, Contenu, ETIQUETTE_PROTEGE, EnveloppeConv, Genre, Geste,
    Lecture, MessageConv, Nature, QUESTION_MAX, QuestionPosee, QuestionRecue, REPONSE_MAX,
    REPONSES_MAX, Sondage, TAILLE_CODE, TENTATIVES, VOTE_MAX_MS, code_valide, decoder_conv,
    encoder_conv, ouvrir_code, sceller_code,
};
pub use moment::{
    ETIQUETTE_GESTE_MOMENT, ETIQUETTE_MOMENT, ETIQUETTE_SIGNALEMENT_MOMENT, EmpreinteMoment,
    FichierMoment, GesteMoment, MomentSigne, SorteMoment, graine_moment, signer_geste_moment,
    signer_signalement_moment,
};
pub use point::{
    MAX_MORCEAUX_POINT, TAILLE_POINT, ouvrir_point, ouvrir_point_groupe, sceller_point,
    sceller_point_groupe,
};
pub use signalement::{
    ETIQUETTE_CONTESTATION, ETIQUETTE_LIMITE, ETIQUETTE_PARLE, ETIQUETTE_SIGNALEMENT,
    INFO_TEXTE_CONTESTATION, INFO_TEXTE_SIGNALEMENT, Motif, PHOTO_SIGNALEMENT_MAX,
    PHOTOS_SIGNALEMENT, Parle, PhotoSignalee, TAILLE_PARLE, TAILLE_TEXTE_SCELLE,
    TEXTE_SIGNALEMENT_MAX, sceller_contestation, sceller_photo, sceller_signalement,
    signer_contestation, signer_limite, signer_signalement,
};
pub use stockage::{Fournisseur, Stockage};
pub use texte::{
    cle_recherche, cle_unicite, nettoyer_nom, nettoyer_nom_salon, nettoyer_texte, preparer_texte,
    verifier_pseudo,
};
pub use trame::{
    DONNEES_MORCEAU, EN_TETE_CONTROLE, EnTete, MAX_CHARGE, Regle, TAILLE_O, TAILLE_TRAME,
    en_tete_coherent, en_tete_de, lire_en_tete, ouvrir, sceller,
};
pub use trame4::{
    EN_TETE4_CONTROLE, EnTete4, MAX_MORCEAUX4, Minuteur, TAILLES4, lire_en_tete4, ouvrir4,
    sceller_controle4, sceller4, taille4,
};
pub use transport::{
    ClesBoite, boite_de, cles_boite, empreinte_lecteur, jeton_lecture, verif_ecriture,
};
