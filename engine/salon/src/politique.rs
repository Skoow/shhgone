//! Politique d'adhésion du salon (spec v3 §3.6, « Règles retenues ») : chaque Commit reçu est
//! vérifié **avant fusion**. Seul le créateur retire autrui ; un membre peut retirer une
//! feuille de son propre siège ; un Commit qui ajoute la nouvelle feuille d'un siège peut
//! retirer l'ancienne (retour après rechargement, avec un nouveau `nonce_arrivee`) ; tout
//! membre peut retirer un siège que le serveur a dit parti (0x03) ou exclu (0x09) ; tout ajout
//! porte un `(siège, nonce_arrivee)` annoncé par le serveur (enregistrements 0x02 et 0x0A,
//! §39.3.1) **et la clé du KeyPackage que ce siège a lui-même publié** (le `nonce_arrivee` est
//! public : sans ce lien, n'importe quel membre fabriquerait la feuille d'un arrivant).
//! « parti ou exclu » se dit d'une
//! **arrivée** `(siège, nonce_arrivee)`, pas d'un numéro de siège ; le créateur est reconnu par
//! son siège **et** sa clé d'identité ; tant qu'une feuille est à retirer, tout Commit doit la
//! retirer (priorité du retrait).
//! la clé d'identité du créateur est la clé de rôle
//! tirée de `S_gestion` (`groupe::identite_createur`) ; elle n'est admise qu'au siège du créateur
//! (contrôle dans `groupe.rs`, qui connaît l'identifiant du groupe).
//! **Auteur** : un Commit dont l'auteur est un siège que le serveur a
//! dit parti ou exclu est refusé, quel que soit son contenu (un renouvellement lui redonnerait
//! les secrets de la nouvelle époque et ferait perdre le Commit qui le retire).
use crate::error::{Error, Result};

/// Une arrivée : siège, `nonce_arrivee` et SHA-256 de la clé de signature Ed25519 de sa
/// feuille.
pub type Arrivee = (u8, [u8; 16], [u8; 32]);

/// Ce qu'un Commit change, lu dans le Commit préparé (non fusionné) par `groupe.rs`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Changements {
    /// Chaque feuille ajoutée : credential `(siège, nonce_arrivee)` et empreinte de sa clé.
    pub ajouts: Vec<Arrivee>,
    /// `(siège, nonce_arrivee)` de la credential de chaque feuille retirée.
    pub retraits: Vec<(u8, [u8; 16])>,
    /// Sièges des feuilles qui restent dans le groupe (membres actuels non retirés).
    pub restants: Vec<u8>,
    /// Le Commit porte autre chose que des ajouts et retraits en ligne : proposition par
    /// référence ou d'un autre membre, autre type (Update, PSK, ReInit, ExternalInit,
    /// GroupContextExtensions, SelfRemove, Custom), credential illisible, KeyPackage d'une
    /// autre durée de vie que (0, u64::MAX), ou chemin qui change la credential ou la clé de
    /// signature de l'auteur. Une proposition `GroupContextExtensions` n'est admise que sous la
    /// forme du nom du salon (`nom`, D42-69).
    pub interdit: bool,
    /// Le Commit change le nom du salon (extension du contexte, D42-69) : réservé au créateur.
    pub nom: bool,
}

/// Vérifie un Commit ; `Err(CommitRefuse)` sinon (sans fusion).
/// `auteur_createur` : la feuille de l'auteur est celle du créateur (siège **et** clé d'identité
/// portés par l'identifiant du groupe). `auteur` : credential `(siège,
/// nonce_arrivee)` de sa feuille. `a_retirer` : credentials des feuilles de l'arbre dont
/// l'arrivée est partie (0x03), exclue (0x09) ou inconnue du serveur : suivies par arrivée
/// `(siège, nonce_arrivee)`, pas par numéro de siège (une nouvelle arrivée sur le même siège
/// n'efface rien). `key_packages` : premier KeyPackage valide reçu pour chaque arrivée
/// annoncée, **envoyé par le siège même** (siège attesté par le serveur, enregistrement 0x01).
///
/// **Priorité du retrait** : tant qu'il reste des feuilles à retirer, un Commit
/// qui ne les retire pas **toutes** est refusé. Sans cela, un membre encore admis qui enchaîne
/// des renouvellements ferait perdre sans fin la course au Commit de retrait, et tout envoi
/// resterait refusé (`retrait_en_attente`).
pub fn verifier(
    commit: &Changements,
    auteur_createur: bool,
    auteur: (u8, [u8; 16]),
    sieges_annonces: &[(u8, [u8; 16])],
    a_retirer: &[(u8, [u8; 16])],
    key_packages: &[Arrivee],
) -> Result<()> {
    let refus = Err(Error::CommitRefuse);
    if commit.interdit || a_retirer.contains(&auteur) {
        return refus;
    }
    // Nom du salon (D42-69) : seul le créateur le change.
    if commit.nom && !auteur_createur {
        return refus;
    }
    if a_retirer.iter().any(|f| !commit.retraits.contains(f)) {
        return refus;
    }
    for (i, &(siege, nonce, cle)) in commit.ajouts.iter().enumerate() {
        // Siège annoncé avec ce nonce exactement (une annonce plus récente remplace l'ancienne).
        if !sieges_annonces.contains(&(siege, nonce)) {
            return refus;
        }
        // La feuille ajoutée est celle que le siège a publiée lui-même, pas une copie.
        if !key_packages.contains(&(siege, nonce, cle)) {
            return refus;
        }
        // Une seule feuille par siège après le Commit : ni deux ajouts du même siège, ni un
        // ajout à côté d'une feuille du même siège qui reste.
        if commit.ajouts[..i].iter().any(|a| a.0 == siege) || commit.restants.contains(&siege) {
            return refus;
        }
        // Un retour exige un nouveau nonce : rajouter la feuille retirée (même arrivée), c'est
        // rejouer un ancien KeyPackage, qui chasserait la feuille vivante du siège.
        if commit.retraits.contains(&(siege, nonce)) {
            return refus;
        }
    }
    for retrait in &commit.retraits {
        let permis = auteur_createur
            || retrait.0 == auteur.0
            || a_retirer.contains(retrait)
            || commit.ajouts.iter().any(|a| a.0 == retrait.0);
        if !permis {
            return refus;
        }
    }
    Ok(())
}

/// Ce qu'un external commit (entrée par la description, groupe v4, conception salon à entrée
/// libre §7.5) change, lu dans le Commit préparé par `groupe.rs`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Entrant {
    /// Credential `(siège, nonce_arrivee)` de la feuille ajoutée.
    pub arrivee: (u8, [u8; 16]),
    /// SHA-256 de sa clé de signature.
    pub cle: [u8; 32],
    /// Le Commit porte autre chose qu'une `ExternalInit` et le retrait automatique d'une feuille
    /// de même clé de signature (PSK, ajout, autre retrait, proposition par référence…), ou sa
    /// feuille n'annonce pas la suite et les capacités du salon, ou credential illisible, ou une
    /// feuille qui reste porte déjà cette arrivée.
    pub interdit: bool,
    /// Feuille retirée d'office (même clé de signature : retour sans état), s'il y en a une.
    pub retire: Option<(u8, [u8; 16])>,
    /// Credentials des autres feuilles du même siège qui restent après le Commit.
    pub meme_siege: Vec<(u8, [u8; 16])>,
}

/// Vérifie un external commit avant fusion ; `Err(CommitRefuse)` sinon. L'arrivée est
/// l'annonce courante de son siège (ni partie, ni exclue, ni remplacée) ; si une identité est
/// retenue pour cette arrivée (KeyPackage publié, ou membre de l'ancien groupe après une
/// refondation), la clé est la même ; toute autre feuille du même siège qui reste est à retirer
/// (ancienne feuille d'une reprise). La priorité du retrait ne s'applique pas (un external
/// commit ne peut retirer que la feuille de même clé) : l'arrivant retire les feuilles à retirer
/// par son Commit suivant, et `envoyer` reste refusé jusque-là.
pub fn verifier_externe(
    e: &Entrant,
    sieges_annonces: &[(u8, [u8; 16])],
    a_retirer: &[(u8, [u8; 16])],
    key_packages: &[Arrivee],
) -> Result<()> {
    let refus = Err(Error::CommitRefuse);
    if e.interdit || !sieges_annonces.contains(&e.arrivee) || a_retirer.contains(&e.arrivee) {
        return refus;
    }
    let (siege, nonce) = e.arrivee;
    if key_packages
        .iter()
        .any(|k| (k.0, k.1) == (siege, nonce) && k.2 != e.cle)
    {
        return refus;
    }
    if e.meme_siege
        .iter()
        .any(|c| *c == e.arrivee || !a_retirer.contains(c))
    {
        return refus;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn n(x: u8) -> [u8; 16] {
        [x; 16]
    }

    #[test]
    fn externe() {
        let e = Entrant {
            arrivee: (3, n(1)),
            cle: [7; 32],
            ..Entrant::default()
        };
        let annonces = [(0, n(0)), (3, n(1))];
        assert_eq!(verifier_externe(&e, &annonces, &[], &[]), Ok(()));
        let refus = Err(Error::CommitRefuse);
        // Interdit ; non annoncé ; annonce remplacée ; parti (à retirer).
        let x = Entrant {
            interdit: true,
            ..e.clone()
        };
        assert_eq!(verifier_externe(&x, &annonces, &[], &[]), refus);
        assert_eq!(verifier_externe(&e, &[(3, n(2))], &[], &[]), refus);
        assert_eq!(verifier_externe(&e, &annonces, &[(3, n(1))], &[]), refus);
        // Identité retenue : même clé seulement.
        assert_eq!(
            verifier_externe(&e, &annonces, &[], &[(3, n(1), [7; 32])]),
            Ok(())
        );
        assert_eq!(
            verifier_externe(&e, &annonces, &[], &[(3, n(1), [8; 32])]),
            refus
        );
        // Autre feuille du même siège : seulement si elle est à retirer, jamais la même arrivée.
        let x = Entrant {
            meme_siege: vec![(3, n(9))],
            ..e.clone()
        };
        assert_eq!(verifier_externe(&x, &annonces, &[], &[]), refus);
        assert_eq!(verifier_externe(&x, &annonces, &[(3, n(9))], &[]), Ok(()));
        let x = Entrant {
            meme_siege: vec![(3, n(1))],
            ..e.clone()
        };
        assert_eq!(verifier_externe(&x, &annonces, &[], &[]), refus);
    }
}
