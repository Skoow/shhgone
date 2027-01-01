//! Credential MLS de compte et conversation à deux (conception messagerie 2026-12-14 §5, §10 ;
//! plan étape 1, tâche 2). À part de `groupe.rs` (salons : identité siège ‖ nonce, trames,
//! politique), dont seules les briques communes sont reprises (suite, durée de vie sans horloge,
//! lecture des KeyPackages et des messages MLS).
//!
//! **Credential** : `BasicCredential` dont l'identité est le certificat d'appareil (132 octets,
//! `identite.rs`), et dont la clé de signature MLS est la clé d'appareil certifiée, tirée au hasard
//! pour chaque `IdentiteCompte`. La clé d'identité `IK` ne signe jamais rien dans MLS : elle ne
//! signe que le certificat. Une feuille n'est admise que si son certificat est valide, que sa clé
//! de signature est la clé d'appareil certifiée et que l'`IK` certifiante est celle attendue par
//! l'appelant (celle de la demande de contact, point d'attention 3 du plan).
//!
//! **Conversation** : groupe MLS de deux membres exactement, suite 0x0011, `PURE_CIPHERTEXT`,
//! arbre dans le Welcome, identifiant de groupe tiré au hasard (32 octets). Seuls des messages
//! applicatifs et des Commits de mise à jour de l'autre membre (UpdatePath, aucune proposition)
//! y passent ; toute proposition est refusée sans être gardée.
//!
//! **Transport** (plan de l'étape 2, décisions 1, 21, 22) : `S_conv` est l'exportateur de
//! l'époque 1 (après l'Add fusionné, la seule commune aux deux), gardé ensuite tel quel ; les
//! clés de la boîte en sont tirées et les trames `SHC4` ne sont scellées et ouvertes qu'ici.
//!
//! **Reprise** (tâche 4) : identité et conversation s'exportent pour être gardées chiffrées sur
//! l'appareil ; après chaque Commit, son auteur pose un point de reprise (`point.rs`) ; un
//! appareil dont l'état est perdu revient par ce point (`revenir`), par un commit externe qui
//! remplace sa feuille, seul Commit sans UpdatePath de l'autre membre à être accepté.
use openmls::framing::errors::{MessageDecryptionError, SecretTreeError};
use openmls::prelude::tls_codec::Serialize as _;
use openmls::prelude::*;
use openmls_basic_credential::SignatureKeyPair;

use shhdrop_core::kdf::sha256;
use zeroize::{Zeroize, Zeroizing};

use crate::error::{Error, Result};
use crate::groupe::{
    SUITE, cles_en_retard, config_jonction, erreur_reception, lire_group_info, lire_key_package,
    lire_mls4, serialiser, suite_annoncee, vie_sans_horloge,
};
use crate::groupe_conv::EPOQUES_GROUPE;
use crate::identite::{Certificat, CleIdentite, TAILLE_CERTIFICAT, certifier, lire_certificat};
use crate::point::{ouvrir_point, sceller_point_groupe};
use crate::stockage::{Fournisseur, Stockage};
use crate::trame::MARQUE_MORCEAU;
use crate::trame4::{
    EN_TETE4_CONTROLE, EnCours4Brut, EnTete4, MAX_MORCEAUX_MESSAGE, Minuteur, Morceau, Recollage4,
    ouvrir4, sceller_controle4, sceller_morceaux4,
};
use crate::transport::{ClesBoite, cles_boite, jeton_lecture};

/// Taille de l'identifiant d'un groupe de conversation (aléatoire).
pub(crate) const TAILLE_ID_CONVERSATION: usize = 32;

const ETIQUETTE_S_CONV: &str = "shhgone/v1/s-conv";

/// Version du format de `IdentiteCompte::exporter` et de `Conversation::exporter` (postcard) ;
/// une autre version est `etat_illisible` (la conversation repart, la personne recommence).
/// 1 : OpenMLS 0.9, suite 0x004E. 2 (24 décembre 2026) : OpenMLS 0.10, suite 0x0011, encore un
/// code de brouillon IETF : à monter à chaque changement de suite ou d'état OpenMLS.
const ETAT_VERSION: u8 = 2;

/// État exporté d'une conversation : version, identifiant du groupe, certificat de l'autre (vide
/// pour un groupe),
/// `S_conv`, morceaux en cours, empreinte de notre Commit en attente, de notre retour en attente,
/// stockage OpenMLS. `S` : `S_conv`, empruntée à l'export (aucune copie en clair).
type EtatConversation<'a, S = [u8; 32]> = (
    u8,
    &'a [u8],
    &'a [u8],
    S,
    Vec<EnCours4Brut<'a>>,
    Option<[u8; 32]>,
    Option<[u8; 32]>,
    &'a [u8],
);

/// Octets postcard dans un tampon effacé à la destruction.
pub(crate) fn en_postcard<T: serde::Serialize>(v: &T) -> Result<Zeroizing<Vec<u8>>> {
    let taille = postcard::serialize_with_flavor(v, postcard::ser_flavors::Size::default())
        .map_err(|_| Error::MlsInterne)?;
    let mut tampon = Zeroizing::new(vec![0u8; taille]);
    postcard::to_slice(v, &mut tampon).map_err(|_| Error::MlsInterne)?;
    Ok(tampon)
}

fn illisible<E>(_: E) -> Error {
    Error::EtatIllisible
}

/// Capacités des feuilles de compte : la suite 0x0011 seulement, et `extensions` (dernier recours
/// pour le KeyPackage). Aucune extension des salons (nom, v4) : un groupe de conversation n'est
/// jamais un salon.
fn capacites_compte(extensions: &[ExtensionType]) -> Capabilities {
    Capabilities::new(
        None,
        Some(&[SUITE]),
        Some(extensions),
        None,
        Some(&[CredentialType::Basic]),
    )
}

/// Identité MLS d'un appareil du compte : paire Ed25519 tirée au hasard (clé d'appareil), son
/// certificat signé par `IK`, et le stockage des clés privées de ses KeyPackages (en mémoire). La
/// clé privée (`SignatureKeyPair`, `SecretVLBytes`) est effacée à la destruction par `tls_codec`.
pub struct IdentiteCompte {
    pub(crate) signataire: SignatureKeyPair,
    certificat: Certificat,
    fournisseur: Fournisseur,
}

impl IdentiteCompte {
    /// Nouvelle clé d'appareil (aléa du système), certifiée par `cle` pour le jour `jour` (jour
    /// du serveur depuis le 1er janvier 1970 UTC, jamais l'horloge de l'appareil).
    pub fn nouvelle(cle: &CleIdentite, jour: u32) -> Result<Self> {
        let signataire =
            SignatureKeyPair::new(SUITE.signature_algorithm()).map_err(|_| Error::MlsInterne)?;
        let appareil: [u8; 32] = signataire
            .public()
            .try_into()
            .map_err(|_| Error::MlsInterne)?;
        let certificat = certifier(cle, &appareil, jour);
        Ok(IdentiteCompte {
            signataire,
            certificat,
            fournisseur: Fournisseur::default(),
        })
    }

    /// Certificat de la clé d'appareil (public).
    pub fn certificat(&self) -> &Certificat {
        &self.certificat
    }

    /// Identité à garder **chiffrée** sur l'appareil : clé d'appareil, certificat, clés privées
    /// des KeyPackages publiés. Octets secrets, effacés à la destruction.
    pub fn exporter(&self) -> Result<Zeroizing<Vec<u8>>> {
        self.signataire
            .store(self.fournisseur.storage())
            .map_err(|_| Error::MlsInterne)?;
        let stockage = self
            .fournisseur
            .storage()
            .exporter()
            .map_err(|_| Error::MlsInterne)?;
        let certificat = self.certificat.octets();
        en_postcard(&(ETAT_VERSION, &certificat[..], stockage.as_slice()))
    }

    /// Identité refaite depuis `exporter` ; octets faux ou autre version : `EtatIllisible`.
    pub fn importer(o: &[u8]) -> Result<Self> {
        let (version, certificat, stockage): (u8, &[u8], &[u8]) =
            postcard::from_bytes(o).map_err(illisible)?;
        if version != ETAT_VERSION {
            return Err(Error::EtatIllisible);
        }
        let certificat = lire_certificat(certificat).map_err(illisible)?;
        let stockage = Stockage::importer(stockage).map_err(illisible)?;
        let signataire = SignatureKeyPair::read(
            &stockage,
            certificat.appareil(),
            SUITE.signature_algorithm(),
        )
        .ok_or(Error::EtatIllisible)?;
        Ok(IdentiteCompte {
            signataire,
            certificat,
            fournisseur: Fournisseur::avec_stockage(stockage),
        })
    }

    /// Garde seulement les clés privées des KeyPackages `kps` (octets MLS faits par cette identité,
    /// ceux publiés) : celles des autres KeyPackages sont effacées. Octets illisibles ou faux :
    /// `MlsInvalide`, rien n'est retiré.
    pub fn garder_key_packages(&self, kps: &[&[u8]]) -> Result<()> {
        let crypto = self.fournisseur.crypto();
        let refs = kps
            .iter()
            .map(|o| {
                let MlsMessageBodyIn::KeyPackage(kp) = lire_mls4(o)? else {
                    return Err(Error::MlsInvalide);
                };
                lire_key_package(kp, o, crypto)?
                    .hash_ref(crypto)
                    .map_err(|_| Error::MlsInterne)
            })
            .collect::<Result<Vec<_>>>()?;
        self.fournisseur
            .storage()
            .garder_key_packages(&refs)
            .map_err(|_| Error::MlsInterne)
    }

    /// Credential MLS : `BasicCredential` = certificat (132 octets), `signature_key` = clé
    /// d'appareil.
    pub(crate) fn credential(&self) -> CredentialWithKey {
        CredentialWithKey {
            credential: BasicCredential::new(self.certificat.octets().to_vec()).into(),
            signature_key: self.signataire.public().into(),
        }
    }
}

impl core::fmt::Debug for IdentiteCompte {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str("IdentiteCompte(…)")
    }
}

/// Lit la credential d'une feuille de compte. Refus (`CertificatInvalide`, sans détail) :
/// credential autre que basique, certificat faux (`lire_certificat`), ou clé d'appareil
/// certifiée différente de `cle_signature` (la clé de signature MLS de la feuille). L'`IK` n'est
/// pas comparée ici : l'appelant la compare à celle qu'il attend.
pub fn lire_credential_compte(c: &Credential, cle_signature: &[u8]) -> Result<Certificat> {
    if c.credential_type() != CredentialType::Basic {
        return Err(Error::CertificatInvalide);
    }
    let basique = BasicCredential::try_from(c.clone()).map_err(|_| Error::CertificatInvalide)?;
    if basique.identity().len() != TAILLE_CERTIFICAT {
        return Err(Error::CertificatInvalide);
    }
    let certificat = lire_certificat(basique.identity())?;
    if certificat.appareil().as_slice() != cle_signature {
        return Err(Error::CertificatInvalide);
    }
    Ok(certificat)
}

/// Compte d'une credential d'un membre.
fn ik_de(c: &Credential) -> Result<[u8; 32]> {
    let b = BasicCredential::try_from(c.clone()).map_err(|_| Error::CertificatInvalide)?;
    Ok(*lire_certificat(b.identity())?.ik())
}

/// Certificat d'une feuille, vérifié et d'`IK` égale à `ik_attendue`.
fn certificat_attendu(
    credential: &Credential,
    cle_signature: &[u8],
    ik_attendue: &[u8; 32],
) -> Result<Certificat> {
    let c = lire_credential_compte(credential, cle_signature)?;
    if c.ik() != ik_attendue {
        return Err(Error::CertificatInvalide);
    }
    Ok(c)
}

/// KeyPackage de dernier recours (comme `Salon::key_package`) : OpenMLS ne l'efface pas au
/// premier Welcome lu, il sert à plusieurs demandes et un faux Welcome ne le grille pas. Ses clés
/// privées restent dans `id`. Octets MLS (`MLSMessage`), suite 0x0011, durée de vie sans horloge.
pub fn key_package_compte(id: &IdentiteCompte) -> Result<Vec<u8>> {
    construire_key_package(id, true)
}

/// KeyPackage ordinaire (à usage unique) : publié d'avance avec celui de dernier recours, rendu
/// une seule fois par l'annuaire (recherche ou QR), puis effacé du serveur ; OpenMLS efface ses
/// clés privées de `id` au premier Welcome lu. Mêmes octets MLS, suite et durée de vie que
/// `key_package_compte`, sans l'extension `last_resort`.
pub fn key_package_compte_ordinaire(id: &IdentiteCompte) -> Result<Vec<u8>> {
    construire_key_package(id, false)
}

fn construire_key_package(id: &IdentiteCompte, dernier_recours: bool) -> Result<Vec<u8>> {
    let mut b = KeyPackage::builder().key_package_lifetime(vie_sans_horloge());
    b = if dernier_recours {
        b.leaf_node_capabilities(capacites_compte(&[ExtensionType::LastResort]))
            .mark_as_last_resort()
    } else {
        b.leaf_node_capabilities(capacites_compte(&[]))
    };
    let paquet = b
        .build(SUITE, &id.fournisseur, &id.signataire, id.credential())
        .map_err(|_| Error::MlsInterne)?;
    serialiser(&MlsMessageOut::from(paquet.key_package().clone()))
}

/// Avec qui : l'autre membre, ou un groupe (`groupe_conv.rs`).
pub(crate) enum Avec {
    Un(Certificat),
    Groupe,
}

/// Conversation d'un compte, à deux ou en groupe : groupe MLS, `S_conv` et clés de la boîte,
/// recollage des trames reçues.
pub struct Conversation {
    pub(crate) fournisseur: Fournisseur,
    pub(crate) groupe: MlsGroup,
    pub(crate) avec: Avec,
    s_conv: Zeroizing<[u8; 32]>,
    cles: ClesBoite,
    recollage: Recollage4,
    /// SHA-256 de notre Commit en attente : son écho le fusionne.
    pub(crate) commit_en_attente: Option<[u8; 32]>,
    /// SHA-256 de notre commit externe (`revenir`, déjà fusionné) en attente de son écho.
    pub(crate) retour: Option<[u8; 32]>,
}

/// Ce qu'a donné un message reçu.
#[derive(Debug, PartialEq, Eq)]
pub enum Recu {
    /// Message applicatif de l'autre membre, déchiffré ; `minuteur` : celui de sa trame
    /// (`recevoir_trame`), que l'appareil applique (le serveur ne le voit pas) ; `None` par
    /// `recevoir`, sans trame.
    Message {
        donnees: Zeroizing<Vec<u8>>,
        minuteur: Option<Minuteur>,
    },
    /// Message applicatif du membre `auteur` (son `IK`) d'un groupe.
    MessageGroupe {
        auteur: [u8; 32],
        donnees: Zeroizing<Vec<u8>>,
        minuteur: Option<Minuteur>,
    },
    /// Un administrateur nous a retirés du groupe : rien n'est appliqué, la conversation est finie.
    Exclu,
    /// Commit appliqué : le nôtre (`de_nous`) ou celui de l'autre ; `notre_abandonne` : le leur
    /// est passé avant notre Commit en attente, jeté (l'appelant refait sa mise à jour) ;
    /// `externe` : un retour par le point (commit externe, le nôtre ou celui de l'autre), dont
    /// l'auteur n'a jamais eu les secrets de l'époque quittée.
    Commit {
        de_nous: bool,
        notre_abandonne: bool,
        externe: bool,
    },
    /// Morceau d'un message pas encore entier.
    EnCours,
    /// Rejoué, déjà vu, Commit d'une époque passée, message trop ancien, notre propre message.
    Ignore,
}

impl core::fmt::Debug for Conversation {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str("Conversation(…)")
    }
}

/// Crée la conversation avec le titulaire du KeyPackage `kp_autre`, dont la feuille doit être
/// certifiée par `ik_attendue` ; rend la conversation et le Welcome (octets MLS) à lui remettre.
/// Refus : octets illisibles, autre suite ou durée de vie, KeyPackage de notre propre clé
/// d'appareil (`MlsInvalide`) ; credential fausse, d'une autre `IK`, ou `ik_attendue` égale à
/// notre `IK` (`CertificatInvalide`).
pub fn creer_conversation(
    id: &IdentiteCompte,
    kp_autre: &[u8],
    ik_attendue: &[u8; 32],
) -> Result<(Conversation, Vec<u8>)> {
    // Conversation avec soi-même (autre appareil du même compte compris) : refusée ; « Notes
    // pour moi » est une fonction à part.
    if ik_attendue == id.certificat.ik() {
        return Err(Error::CertificatInvalide);
    }
    let fournisseur = Fournisseur::default();
    let MlsMessageBodyIn::KeyPackage(kp) = lire_mls4(kp_autre)? else {
        return Err(Error::MlsInvalide);
    };
    if suite_annoncee(kp_autre) != Some(u16::from(SUITE).to_be_bytes()) {
        return Err(Error::SuiteRefusee);
    }
    let kp = lire_key_package(kp, kp_autre, fournisseur.crypto())?;
    let feuille = kp.leaf_node();
    let autre = certificat_attendu(
        feuille.credential(),
        feuille.signature_key().as_slice(),
        ik_attendue,
    )?;
    let mut gid = [0u8; TAILLE_ID_CONVERSATION];
    getrandom::fill(&mut gid).map_err(|_| Error::MlsInterne)?;
    let config = MlsGroupCreateConfig::builder()
        .lifetime(vie_sans_horloge())
        .ciphersuite(SUITE)
        .capabilities(capacites_compte(&[]))
        .use_ratchet_tree_extension(true)
        .wire_format_policy(PURE_CIPHERTEXT_WIRE_FORMAT_POLICY)
        .sender_ratchet_configuration(cles_en_retard())
        .max_past_epochs(1)
        .build();
    let mut groupe = MlsGroup::new_with_group_id(
        &fournisseur,
        &id.signataire,
        &config,
        GroupId::from_slice(&gid),
        id.credential(),
    )
    .map_err(|_| Error::MlsInterne)?;
    // Même clé d'appareil des deux côtés (son propre KeyPackage) : refusé par OpenMLS.
    let (_commit, welcome, _) = groupe
        .add_members(&fournisseur, &id.signataire, &[kp])
        .map_err(|_| Error::MlsInvalide)?;
    groupe
        .merge_pending_commit(&fournisseur)
        .map_err(|_| Error::MlsInterne)?;
    let welcome = welcome
        .tls_serialize_detached()
        .map_err(|_| Error::MlsInterne)?;
    Ok((Conversation::nouvelle(fournisseur, groupe, autre)?, welcome))
}

/// Entre dans la conversation par un Welcome fait pour un KeyPackage de `id`. Refus : Welcome
/// d'une autre suite (`SuiteRefusee`) ; octets illisibles, Welcome pour un autre KeyPackage,
/// identifiant de groupe d'une autre taille, extensions de contexte, autre chose que deux
/// membres dont nous (`MlsInvalide`) ; credential de l'autre membre fausse ou d'une autre `IK`
/// que `ik_attendue`, ou `ik_attendue` égale à notre `IK` (`CertificatInvalide`). Un refus ne
/// grille pas le KeyPackage (dernier recours).
pub fn rejoindre_conversation(
    id: &IdentiteCompte,
    welcome: &[u8],
    ik_attendue: &[u8; 32],
) -> Result<Conversation> {
    // Conversation avec soi-même (autre appareil du même compte compris) : refusée ; « Notes
    // pour moi » est une fonction à part.
    if ik_attendue == id.certificat.ik() {
        return Err(Error::CertificatInvalide);
    }
    let MlsMessageBodyIn::Welcome(welcome) = lire_mls4(welcome)? else {
        return Err(Error::MlsInvalide);
    };
    // Suite contrôlée avant toute vérification de signature.
    if welcome.ciphersuite() != SUITE {
        return Err(Error::SuiteRefusee);
    }
    // Les clés privées du KeyPackage sont lues dans le stockage de `id` ; l'état du groupe est
    // rangé dans celui de la conversation.
    let prepare =
        StagedWelcome::new_from_welcome(&id.fournisseur, &config_jonction(), welcome, None)
            .map_err(|_| Error::MlsInvalide)?;
    let contexte = prepare.group_context();
    if contexte.ciphersuite() != SUITE
        || contexte.group_id().as_slice().len() != TAILLE_ID_CONVERSATION
        || contexte.extensions().iter().next().is_some()
    {
        return Err(Error::MlsInvalide);
    }
    let membres: Vec<Member> = prepare.members().collect();
    let nous = prepare.own_leaf_index();
    if membres.len() != 2 {
        return Err(Error::MlsInvalide);
    }
    let mut autre = None;
    for m in &membres {
        if m.index == nous {
            if m.signature_key != id.signataire.public()
                || m.credential != id.credential().credential
            {
                return Err(Error::MlsInvalide);
            }
        } else {
            autre = Some(certificat_attendu(
                &m.credential,
                &m.signature_key,
                ik_attendue,
            )?);
        }
    }
    let autre = autre.ok_or(Error::MlsInvalide)?;
    let fournisseur = Fournisseur::default();
    let groupe = prepare
        .into_group(&fournisseur)
        .map_err(|_| Error::MlsInterne)?;
    Conversation::nouvelle(fournisseur, groupe, autre)
}

/// Retour dans la conversation par le point de reprise, quand l'état de l'appareil est perdu ou
/// trop ancien : commit externe qui remplace notre ancienne feuille. OpenMLS ne retire que la
/// feuille de la même clé d'appareil : `id` doit être l'identité gardée. `s_conv` et `ik_autre`
/// viennent du coffre privé. Rend la conversation, déjà à l'époque suivante, et le commit à
/// déposer (trames de contrôle). Jusqu'à son écho, tout autre message est ignoré et ni Commit
/// ni point ne sont faits (`CommitEnCours`) ; un Commit de l'autre passé avant : `EntreePerdue`,
/// relire le point et recommencer.
///
/// Refus : point illisible, ou d'une autre époque que son GroupInfo (`PointInvalide`) ; autre
/// suite (`SuiteRefusee`) ; arbre qui n'est pas à deux dont notre clé d'appareil (`NonMembre`) ;
/// autre membre d'une autre `IK` que `ik_autre`, ou `ik_autre` égale à notre `IK`
/// (`CertificatInvalide`).
pub fn revenir(
    id: &IdentiteCompte,
    s_conv: &[u8; 32],
    ik_autre: &[u8; 32],
    point: &[u8],
) -> Result<(Conversation, Vec<u8>)> {
    if ik_autre == id.certificat.ik() {
        return Err(Error::CertificatInvalide);
    }
    let cles = cles_boite(s_conv);
    let (epoque, gi) = ouvrir_point(&cles, point)?;
    let vgi = lire_group_info(&gi).ok_or(Error::PointInvalide)?;
    if vgi.ciphersuite() != SUITE {
        return Err(Error::SuiteRefusee);
    }
    if vgi.epoch().as_u64() != epoque {
        return Err(Error::PointInvalide);
    }
    let nous = id.signataire.public();
    let feuilles: Vec<_> = vgi
        .extensions()
        .ratchet_tree()
        .map(|r| r.ratchet_tree().leaves().collect())
        .unwrap_or_default();
    let autre = match feuilles[..] {
        [x, y] if x.signature_key().as_slice() == nous => y,
        [x, y] if y.signature_key().as_slice() == nous => x,
        _ => return Err(Error::NonMembre),
    };
    let autre = certificat_attendu(
        autre.credential(),
        autre.signature_key().as_slice(),
        ik_autre,
    )?;
    let fournisseur = Fournisseur::default();
    let (groupe, paquet) = MlsGroup::external_commit_builder()
        .with_config(config_jonction())
        .build_group(&fournisseur, vgi, id.credential())
        .map_err(|_| Error::PointInvalide)?
        .leaf_node_parameters(
            LeafNodeParameters::builder()
                .with_capabilities(capacites_compte(&[]))
                .build(),
        )
        .load_psks(fournisseur.storage())
        .map_err(|_| Error::MlsInterne)?
        .build(
            fournisseur.rand(),
            fournisseur.crypto(),
            &id.signataire,
            |_| true,
        )
        .map_err(|_| Error::PointInvalide)?
        .finalize(&fournisseur)
        .map_err(|_| Error::MlsInterne)?;
    let commit = serialiser(paquet.commit())?;
    Ok((
        Conversation {
            fournisseur,
            groupe,
            avec: Avec::Un(autre),
            cles,
            s_conv: Zeroizing::new(*s_conv),
            recollage: Recollage4::default(),
            commit_en_attente: None,
            retour: Some(sha256(&commit)),
        },
        commit,
    ))
}

/// L'en-tête suit le contenu : trame de contrôle (jamais volatile) pour un Commit, et elle
/// seulement ; message applicatif jamais en contrôle. Une trame volatile ne porte donc jamais de
/// Commit (relayée sans être rangée, elle désaccorderait les appareils hors ligne).
fn controle(e: EnTete4, mls: &[u8]) -> Result<()> {
    let application = match lire_mls4(mls)? {
        MlsMessageBodyIn::PrivateMessage(p) => p.content_type() == ContentType::Application,
        MlsMessageBodyIn::PublicMessage(p) => p.content_type() == ContentType::Application,
        _ => return Err(Error::MlsInvalide),
    };
    if application == (e.minuteur == Minuteur::Controle) {
        return Err(Error::EnTeteInvalide);
    }
    Ok(())
}

impl Conversation {
    /// Groupe à l'époque 1 : `S_conv` en est tiré.
    fn nouvelle(fournisseur: Fournisseur, groupe: MlsGroup, autre: Certificat) -> Result<Self> {
        if groupe.epoch().as_u64() != 1 {
            return Err(Error::MlsInvalide);
        }
        let secret = groupe
            .export_secret(fournisseur.crypto(), ETIQUETTE_S_CONV, &[], 32)
            .map_err(|_| Error::MlsInterne)?;
        let mut s_conv = Zeroizing::new([0u8; 32]);
        s_conv.copy_from_slice(secret.as_slice());
        Ok(Conversation {
            fournisseur,
            groupe,
            avec: Avec::Un(autre),
            cles: cles_boite(&s_conv),
            s_conv,
            recollage: Recollage4::default(),
            commit_en_attente: None,
            retour: None,
        })
    }

    pub(crate) fn de_groupe(
        fournisseur: Fournisseur,
        groupe: MlsGroup,
        s_conv: Zeroizing<[u8; 32]>,
        retour: Option<[u8; 32]>,
    ) -> Self {
        Conversation {
            fournisseur,
            groupe,
            avec: Avec::Groupe,
            cles: cles_boite(&s_conv),
            s_conv,
            recollage: Recollage4::default(),
            commit_en_attente: None,
            retour,
        }
    }

    /// État de la conversation, à garder **chiffré** sur l'appareil, écrit avant tout envoi de
    /// ce qu'il a produit (plan, décision 10) : stockage MLS (Commit en attente compris), `S_conv`,
    /// certificat de l'autre, morceaux en cours. Octets secrets, effacés à la destruction.
    pub fn exporter(&self) -> Result<Zeroizing<Vec<u8>>> {
        let stockage = self
            .fournisseur
            .storage()
            .exporter()
            .map_err(|_| Error::MlsInterne)?;
        let autre = match &self.avec {
            Avec::Un(c) => c.octets().to_vec(),
            Avec::Groupe => Vec::new(),
        };
        let etat: EtatConversation<'_, &[u8; 32]> = (
            ETAT_VERSION,
            self.groupe.group_id().as_slice(),
            &autre[..],
            &self.s_conv,
            self.recollage.brut(),
            self.commit_en_attente,
            self.retour,
            stockage.as_slice(),
        );
        en_postcard(&etat)
    }

    /// Conversation refaite depuis `exporter` ; octets faux, autre version, groupe absent ou
    /// d'une autre suite : `EtatIllisible`.
    pub fn importer(o: &[u8]) -> Result<Conversation> {
        let etat: EtatConversation<'_> = postcard::from_bytes(o).map_err(illisible)?;
        let (version, gid, autre, mut s, recollage, commit_en_attente, retour, stockage) = etat;
        let s_conv = Zeroizing::new(s);
        s.zeroize();
        if version != ETAT_VERSION || gid.len() != TAILLE_ID_CONVERSATION {
            return Err(Error::EtatIllisible);
        }
        let avec = match autre {
            [] => Avec::Groupe,
            c => Avec::Un(lire_certificat(c).map_err(illisible)?),
        };
        let recollage = Recollage4::depuis_brut(&recollage).ok_or(Error::EtatIllisible)?;
        let fournisseur =
            Fournisseur::avec_stockage(Stockage::importer(stockage).map_err(illisible)?);
        let groupe = MlsGroup::load(fournisseur.storage(), &GroupId::from_slice(gid))
            .map_err(illisible)?
            .ok_or(Error::EtatIllisible)?;
        if !groupe.is_active() || groupe.ciphersuite() != SUITE {
            return Err(Error::EtatIllisible);
        }
        Ok(Conversation {
            fournisseur,
            groupe,
            avec,
            cles: cles_boite(&s_conv),
            s_conv,
            recollage,
            commit_en_attente,
            retour,
        })
    }

    /// Point de reprise de l'époque courante (GroupInfo signé par notre feuille, avec l'arbre),
    /// scellé, posé après chaque Commit fusionné. `NonMembre` si `id` n'est pas notre feuille ;
    /// `CommitEnCours` tant qu'un Commit ou un retour attend son écho. Un seul morceau à deux.
    pub fn point(&self, id: &IdentiteCompte) -> Result<Vec<Vec<u8>>> {
        self.notre_feuille(id)?;
        self.sans_commit()?;
        let gi = self
            .groupe
            .export_group_info(self.fournisseur.crypto(), &id.signataire, true)
            .map_err(|_| Error::MlsInterne)?;
        sceller_point_groupe(&self.cles, self.epoque(), &serialiser(&gi)?)
    }

    /// Secret de la conversation (exportateur MLS de l'époque 1), gardé dans le coffre privé.
    pub fn s_conv(&self) -> &[u8; 32] {
        &self.s_conv
    }

    pub fn cles(&self) -> &ClesBoite {
        &self.cles
    }

    /// Époques passées dont les messages se lisent encore.
    fn passees(&self) -> u64 {
        match self.avec {
            Avec::Un(_) => 1,
            Avec::Groupe => EPOQUES_GROUPE as u64,
        }
    }

    pub fn epoque(&self) -> u64 {
        self.groupe.epoch().as_u64()
    }

    /// Avec qui : `IK` de l'autre membre (celle attendue à la création ou à l'entrée), ou
    /// identifiant du groupe.
    pub fn ik_autre(&self) -> &[u8; 32] {
        match &self.avec {
            Avec::Un(c) => c.ik(),
            Avec::Groupe => (self.groupe.group_id().as_slice().try_into())
                .unwrap_or_else(|_| unreachable!("identifiant de 32 octets, vérifié à l'entrée")),
        }
    }

    /// Jeton de lecture de notre feuille (plan, décision 4) ; à deux seulement, comme [`Self::lecteurs`] : un
    /// groupe a [`IdentiteCompte::jeton_membre`] et [`Self::places`].
    pub fn lecture(&self) -> Result<[u8; 32]> {
        let nous = self.groupe.own_leaf_node().ok_or(Error::NonMembre)?;
        Ok(jeton_lecture(&self.s_conv, nous.signature_key().as_slice()))
    }

    /// Jeton de lecture de chaque membre, le nôtre d'abord.
    pub fn lecteurs(&self) -> Vec<[u8; 32]> {
        let nous = self.groupe.own_leaf_index();
        let mut l: Vec<_> = self.groupe.members().collect();
        l.sort_by_key(|m| m.index != nous);
        l.iter()
            .map(|m| jeton_lecture(&self.s_conv, &m.signature_key))
            .collect()
    }

    pub(crate) fn sans_commit(&self) -> Result<()> {
        if self.commit_en_attente.is_some() || self.retour.is_some() {
            return Err(Error::CommitEnCours);
        }
        Ok(())
    }

    /// `NonMembre` si `id` n'est pas l'identité de notre feuille.
    pub(crate) fn notre_feuille(&self, id: &IdentiteCompte) -> Result<()> {
        let nous = self.groupe.own_leaf_node().ok_or(Error::NonMembre)?;
        if nous.signature_key().as_slice() != id.signataire.public() {
            return Err(Error::NonMembre);
        }
        Ok(())
    }

    /// Chiffre un message applicatif (octets MLS, `PrivateMessage`). `id` doit être l'identité
    /// de notre feuille, sinon `NonMembre`. Permis avec un Commit en attente : le message est
    /// lu à l'époque suivante (`max_past_epochs(1)`).
    pub fn envoyer(&mut self, id: &IdentiteCompte, donnees: &[u8]) -> Result<Vec<u8>> {
        self.notre_feuille(id)?;
        let m = self
            .groupe
            .create_message(&self.fournisseur, &id.signataire, donnees)
            .map_err(|_| Error::MlsInterne)?;
        serialiser(&m)
    }

    /// Commit de soi (UpdatePath, aucune proposition), en attente de son écho : fusionné quand
    /// `recevoir` le relit, jeté si un Commit de l'autre passe avant. Un seul à la fois, et
    /// aucun pendant un retour (`CommitEnCours`).
    pub fn mettre_a_jour(&mut self, id: &IdentiteCompte) -> Result<Vec<u8>> {
        self.notre_feuille(id)?;
        self.sans_commit()?;
        self.commettre(id, |b| Ok(b))
    }

    /// Commit de nous, avec UpdatePath et ce que `quoi` y ajoute, en attente de son écho.
    pub(crate) fn commettre<F>(&mut self, id: &IdentiteCompte, quoi: F) -> Result<Vec<u8>>
    where
        F: FnOnce(CommitBuilder<'_, Initial>) -> Result<CommitBuilder<'_, Initial>>,
    {
        let paquet = quoi(self.groupe.commit_builder().force_self_update(true))?
            .load_psks(self.fournisseur.storage())
            .map_err(|_| Error::MlsInterne)?
            .build(
                self.fournisseur.rand(),
                self.fournisseur.crypto(),
                &id.signataire,
                |_| true,
            )
            .map_err(|_| Error::MlsInterne)?
            .stage_commit(&self.fournisseur)
            .map_err(|_| Error::MlsInterne)?;
        let commit = serialiser(paquet.commit())?;
        self.commit_en_attente = Some(sha256(&commit));
        Ok(commit)
    }

    /// Message MLS reçu de la boîte, dans l'ordre des rangs. Notre Commit en attente : fusionné.
    /// Commit de l'autre membre : appliqué s'il ne porte aucune proposition et que sa nouvelle
    /// feuille est certifiée par la même `IK` (`CommitRefuse`, `CertificatInvalide`) ; s'il
    /// passe avant notre Commit en attente, celui-ci est jeté. Commit externe (retour de
    /// l'autre, `revenir`) : seulement s'il retire sa seule ancienne feuille, de la même `IK` ;
    /// s'il retire la nôtre au profit d'un autre appareil de notre compte : `AutreAppareil`.
    /// Commit d'une époque passée, message applicatif de plus d'une époque de retard ou d'une
    /// époque passée illisible, rejoué, dépassé par plus de 256 messages du même auteur (sa clé
    /// n'est plus gardée) ou de nous : `Ignore`. Message d'une époque à venir (Commit manqué), ou
    /// Commit de nous que cet état n'a pas en attente (fait après lui) : `EpoquePerdue`.
    /// Proposition, autre groupe, autre message en clair : `MlsInvalide`.
    pub fn recevoir(&mut self, mls: &[u8]) -> Result<Recu> {
        if let Some(h) = self.retour {
            return self.recevoir_avant_retour(h, mls);
        }
        if self.commit_en_attente == Some(sha256(mls)) {
            self.groupe
                .merge_pending_commit(&self.fournisseur)
                .map_err(|_| Error::MlsInterne)?;
            self.commit_en_attente = None;
            return Ok(Recu::Commit {
                de_nous: true,
                notre_abandonne: false,
                externe: false,
            });
        }
        let protocole = match lire_mls4(mls)? {
            MlsMessageBodyIn::PrivateMessage(p) => ProtocolMessage::from(p),
            MlsMessageBodyIn::PublicMessage(p)
                if p.content_type() == ContentType::Commit
                    && matches!(p.sender(), Sender::NewMemberCommit) =>
            {
                ProtocolMessage::from(p)
            }
            _ => return Err(Error::MlsInvalide),
        };
        if protocole.group_id() != self.groupe.group_id() {
            return Err(Error::MlsInvalide);
        }
        let (epoque, courante) = (protocole.epoch().as_u64(), self.epoque());
        let commit = protocole.content_type() == ContentType::Commit;
        match protocole.content_type() {
            ContentType::Proposal => return Err(Error::MlsInvalide),
            ContentType::Commit if epoque < courante => return Ok(Recu::Ignore),
            ContentType::Application if epoque < courante.saturating_sub(self.passees()) => {
                return Ok(Recu::Ignore);
            }
            _ => {}
        }
        let traite = match self.groupe.process_message(&self.fournisseur, protocole) {
            Ok(t) => t,
            Err(ProcessMessageError::ValidationError(ValidationError::UnableToDecrypt(
                MessageDecryptionError::SecretTreeError(
                    SecretTreeError::SecretReuseError | SecretTreeError::TooDistantInThePast,
                ),
            ))) => return Ok(Recu::Ignore),
            // Message de l'époque passée illisible (époque quittée par notre retour, jamais
            // eue ; clés déjà effacées) : trop ancien, comme ceux de plus d'une époque de retard.
            Err(_) if epoque < courante => return Ok(Recu::Ignore),
            Err(e) => return Err(erreur_reception(e)),
        };
        let externe = matches!(traite.sender(), Sender::NewMemberCommit);
        let auteur = match traite.sender() {
            Sender::Member(i) => Some(*i),
            _ => None,
        };
        let de_l_autre = externe || auteur.is_some_and(|i| i != self.groupe.own_leaf_index());
        // Lu dans la credential de l'époque du message : la feuille a pu changer depuis.
        let ik = match self.avec {
            Avec::Groupe if !commit => Some(ik_de(traite.credential())?),
            _ => None,
        };
        match traite.into_content() {
            ProcessedMessageContent::OwnPrivateMessage if commit => Err(Error::EpoquePerdue),
            ProcessedMessageContent::OwnPrivateMessage => Ok(Recu::Ignore),
            _ if !de_l_autre => Err(Error::MlsInvalide),
            ProcessedMessageContent::ApplicationMessage(a) => {
                let (donnees, minuteur) = (Zeroizing::new(a.into_bytes()), None);
                Ok(match ik {
                    Some(auteur) => Recu::MessageGroupe {
                        auteur,
                        donnees,
                        minuteur,
                    },
                    None => Recu::Message { donnees, minuteur },
                })
            }
            ProcessedMessageContent::StagedCommitMessage(sc) => match self.avec {
                Avec::Un(_) => self.appliquer(*sc, externe),
                Avec::Groupe if self.verifier_groupe(&sc, auteur)? => Ok(Recu::Exclu),
                Avec::Groupe => self.fusionner(*sc, externe),
            },
            _ => Err(Error::MlsInvalide),
        }
    }

    /// Avant l'écho de notre retour, la boîte ne porte que des messages d'époques que nous
    /// n'avons pas : ignorés. Un Commit de l'époque que notre retour quitte est passé avant lui :
    /// `EntreePerdue`.
    fn recevoir_avant_retour(&mut self, h: [u8; 32], mls: &[u8]) -> Result<Recu> {
        if sha256(mls) == h {
            self.retour = None;
            return Ok(Recu::Commit {
                de_nous: true,
                notre_abandonne: false,
                externe: true,
            });
        }
        let protocole = match lire_mls4(mls)? {
            MlsMessageBodyIn::PrivateMessage(p) => ProtocolMessage::from(p),
            MlsMessageBodyIn::PublicMessage(p) => ProtocolMessage::from(p),
            _ => return Err(Error::MlsInvalide),
        };
        if protocole.group_id() != self.groupe.group_id() {
            return Err(Error::MlsInvalide);
        }
        if protocole.content_type() == ContentType::Commit
            && protocole.epoch().as_u64() == self.epoque() - 1
        {
            return Err(Error::EntreePerdue);
        }
        Ok(Recu::Ignore)
    }

    /// Commit de mise à jour : aucune proposition. Commit externe : son `ExternalInit` et le
    /// retrait d'une seule feuille (le groupe reste à deux) ; la nôtre, par une feuille certifiée
    /// par notre `IK` : autre appareil du même compte (`AutreAppareil`, rien n'est appliqué).
    fn appliquer(&mut self, sc: StagedCommit, externe: bool) -> Result<Recu> {
        let nous = self.groupe.own_leaf_index();
        let (mut retraits, mut nous_retire) = (0, false);
        for p in sc.queued_proposals() {
            match p.proposal() {
                Proposal::ExternalInit(_) if externe => {}
                Proposal::Remove(r) if externe => {
                    retraits += 1;
                    nous_retire |= r.removed() == nous;
                }
                _ => return Err(Error::CommitRefuse),
            }
        }
        if externe && retraits != 1 {
            return Err(Error::CommitRefuse);
        }
        let ik = if nous_retire {
            let f = self.groupe.own_leaf_node().ok_or(Error::NonMembre)?;
            *lire_credential_compte(f.credential(), f.signature_key().as_slice())?.ik()
        } else {
            *self.ik_autre()
        };
        let autre = sc
            .update_path_leaf_node()
            .map(|f| certificat_attendu(f.credential(), f.signature_key().as_slice(), &ik))
            .transpose()?;
        if nous_retire {
            return Err(Error::AutreAppareil);
        }
        let recu = self.fusionner(sc, externe)?;
        if externe {
            // Peut-être un nouveau téléphone : ce que l'ancien écrirait encore à l'époque quittée
            // n'est plus lu.
            self.groupe
                .delete_past_epoch_secrets(&self.fournisseur, PastEpochDeletion::delete_all())
                .map_err(|_| Error::MlsInterne)?;
        }
        if let Some(a) = autre {
            self.avec = Avec::Un(a);
        }
        Ok(recu)
    }

    /// Commit vérifié d'un autre ; le nôtre en attente est jeté.
    fn fusionner(&mut self, sc: StagedCommit, externe: bool) -> Result<Recu> {
        let notre_abandonne = self.commit_en_attente.take().is_some();
        if notre_abandonne {
            self.groupe
                .clear_pending_commit(self.fournisseur.storage())
                .map_err(|_| Error::MlsInterne)?;
        }
        self.groupe
            .merge_staged_commit(&self.fournisseur, sc)
            .map_err(|_| Error::MlsInterne)?;
        Ok(Recu::Commit {
            de_nous: false,
            notre_abandonne,
            externe,
        })
    }

    /// Trame `SHC4` de la boîte, rangée au rang `rang` (0 : trame volatile, jamais rangée ni
    /// recollée). Morceau d'un message : `EnCours` tant qu'il en manque ; rejoué ou
    /// mal formé : `Ignore`, sans rien oublier. En-tête qui ne suit pas le contenu (`controle`), ou morceau dans une trame
    /// volatile : `EnTeteInvalide`. De même une trame volatile à un rang, ou rangée au
    /// rang 0 : refusée avant que sa clé serve.
    pub fn recevoir_trame(&mut self, rang: u64, trame: &[u8]) -> Result<Recu> {
        let (e, charge) = ouvrir4(&self.cles, trame)?;
        if e.volatile != (rang == 0) {
            return Err(Error::EnTeteInvalide);
        }
        let mls = if charge.first() != Some(&MARQUE_MORCEAU) {
            charge
        } else if e.volatile {
            return Err(Error::EnTeteInvalide);
        } else {
            match self.recollage.ajouter(rang, &charge) {
                Morceau::Entier(mls) => mls,
                Morceau::EnCours => return Ok(Recu::EnCours),
                Morceau::Ignore => return Ok(Recu::Ignore),
            }
        };
        controle(e, &mls)?;
        let mut r = self.recevoir(&mls)?;
        if let Recu::Message { minuteur, .. } | Recu::MessageGroupe { minuteur, .. } = &mut r {
            *minuteur = Some(e.minuteur);
        }
        Ok(r)
    }

    /// Trames d'un message MLS : de contrôle, 1 à 255 trames à déposer dans l'ordre, par 16 au plus ; sinon 3 au
    /// plus (une vignette), une seule si volatil (`TropGrand` au-delà). En-tête qui ne suit pas le contenu
    /// (`controle`) : `EnTeteInvalide`.
    pub fn sceller(&self, e: EnTete4, mls: &[u8]) -> Result<Vec<Vec<u8>>> {
        controle(e, mls)?;
        if e == EN_TETE4_CONTROLE {
            sceller_controle4(&self.cles, mls)
        } else {
            let max = if e.volatile { 1 } else { MAX_MORCEAUX_MESSAGE };
            sceller_morceaux4(&self.cles, e, mls, max)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::identite::CleIdentite;

    const JOUR: u32 = 20_436;

    fn cle(n: u8) -> CleIdentite {
        CleIdentite::depuis_graine(&[n; 32])
    }

    fn identite(n: u8) -> IdentiteCompte {
        IdentiteCompte::nouvelle(&cle(n), JOUR).unwrap()
    }

    fn paire() -> SignatureKeyPair {
        SignatureKeyPair::new(SUITE.signature_algorithm()).unwrap()
    }

    fn cwk(credential: Vec<u8>, sig: &SignatureKeyPair) -> CredentialWithKey {
        CredentialWithKey {
            credential: BasicCredential::new(credential).into(),
            signature_key: sig.public().into(),
        }
    }

    fn kp(octets: &[u8]) -> KeyPackage {
        let MlsMessageBodyIn::KeyPackage(k) = lire_mls4(octets).unwrap() else {
            panic!("KeyPackage attendu");
        };
        lire_key_package(k, octets, Fournisseur::default().crypto()).unwrap()
    }

    /// Welcome d'un groupe fait directement par OpenMLS (hors `creer_conversation`) : créateur de
    /// credential et de clé choisies, membres ajoutés, extensions de contexte données.
    fn welcome_brut(
        createur: CredentialWithKey,
        sig: &SignatureKeyPair,
        membres: &[KeyPackage],
        extensions: Option<Extensions<GroupContext>>,
    ) -> Vec<u8> {
        let f = Fournisseur::default();
        let mut c = MlsGroupCreateConfig::builder()
            .lifetime(vie_sans_horloge())
            .ciphersuite(SUITE)
            .capabilities(capacites_compte(&[]))
            .use_ratchet_tree_extension(true)
            .wire_format_policy(PURE_CIPHERTEXT_WIRE_FORMAT_POLICY);
        if let Some(e) = extensions {
            c = c.with_group_context_extensions(e);
        }
        let mut g = MlsGroup::new_with_group_id(
            &f,
            sig,
            &c.build(),
            GroupId::from_slice(&[7; TAILLE_ID_CONVERSATION]),
            createur,
        )
        .unwrap();
        let (_, w, _) = g.add_members(&f, sig, membres).unwrap();
        w.tls_serialize_detached().unwrap()
    }

    fn deux() -> (IdentiteCompte, IdentiteCompte, Conversation, Conversation) {
        let (a, b) = (identite(1), identite(2));
        let kp_b = key_package_compte(&b).unwrap();
        let (ca, w) = creer_conversation(&a, &kp_b, &cle(2).ik()).unwrap();
        let cb = rejoindre_conversation(&b, &w, &cle(1).ik()).unwrap();
        (a, b, ca, cb)
    }

    /// Rien de `ca` n'a changé : époque, aucune proposition gardée, aucun Commit en attente.
    fn intacte(ca: &Conversation, epoque: u64) {
        assert_eq!(ca.epoque(), epoque);
        assert_eq!(ca.groupe.pending_proposals().count(), 0);
        assert!(ca.groupe.pending_commit().is_none());
    }

    /// Commit de `b` dans `cb`, fait par OpenMLS hors de `mettre_a_jour`, puis oublié par `cb`.
    fn commit_brut(
        cb: &mut Conversation,
        b: &IdentiteCompte,
        f: impl FnOnce(CommitBuilder<'_, Initial>) -> CommitBuilder<'_, Initial>,
    ) -> Vec<u8> {
        let paquet = f(cb.groupe.commit_builder())
            .load_psks(cb.fournisseur.storage())
            .unwrap()
            .build(
                cb.fournisseur.rand(),
                cb.fournisseur.crypto(),
                &b.signataire,
                |_| true,
            )
            .unwrap()
            .stage_commit(&cb.fournisseur)
            .unwrap();
        let c = paquet.commit().tls_serialize_detached().unwrap();
        cb.groupe
            .clear_pending_commit(cb.fournisseur.storage())
            .unwrap();
        c
    }

    /// `recevoir` refuse toute proposition, sans la garder.
    #[test]
    fn proposition_refusee() {
        let (_a, b, mut ca, mut cb) = deux();
        let p = cb
            .groupe
            .propose_self_update(
                &cb.fournisseur,
                &b.signataire,
                LeafNodeParameters::default(),
            )
            .unwrap()
            .0;
        let p = p.tls_serialize_detached().unwrap();
        assert_eq!(ca.recevoir(&p), Err(Error::MlsInvalide));
        intacte(&ca, 1);
    }

    #[test]
    fn proposition_add_refusee() {
        let (_a, b, mut ca, mut cb) = deux();
        let kp_c = kp(&key_package_compte(&identite(3)).unwrap());
        let c = commit_brut(&mut cb, &b, |x| x.propose_adds([kp_c]));
        assert_eq!(ca.recevoir(&c), Err(Error::CommitRefuse));
        intacte(&ca, 1);
    }

    #[test]
    fn gce_refusee() {
        let (_a, b, mut ca, mut cb) = deux();
        let e = Extensions::single(Extension::RequiredCapabilities(
            RequiredCapabilitiesExtension::new(&[], &[], &[]),
        ))
        .unwrap();
        let c = commit_brut(&mut cb, &b, |x| {
            x.propose_group_context_extensions(e).unwrap()
        });
        assert_eq!(ca.recevoir(&c), Err(Error::CommitRefuse));
        intacte(&ca, 1);
    }

    /// Nouvelle feuille de l'autre certifiée par une autre `IK` : refusée ; par la même `IK`
    /// (autre clé d'appareil) : acceptée.
    #[test]
    fn feuille_autre_ik_refusee() {
        let (a, b, mut ca, mut cb) = deux();
        let feuille = |ik: u8| {
            LeafNodeParameters::builder()
                .with_credential_with_key(cwk(
                    certifier(&cle(ik), b.certificat().appareil(), JOUR)
                        .octets()
                        .to_vec(),
                    &b.signataire,
                ))
                .build()
        };
        let c = commit_brut(&mut cb, &b, |x| {
            x.force_self_update(true).leaf_node_parameters(feuille(3))
        });
        assert_eq!(ca.recevoir(&c), Err(Error::CertificatInvalide));
        intacte(&ca, 1);
        // Notre Commit en attente n'est pas jeté par un Commit refusé.
        let notre = ca.mettre_a_jour(&a).unwrap();
        let c = commit_brut(&mut cb, &b, |x| {
            x.force_self_update(true).leaf_node_parameters(feuille(3))
        });
        assert_eq!(ca.recevoir(&c), Err(Error::CertificatInvalide));
        assert_eq!(
            ca.recevoir(&notre),
            Ok(Recu::Commit {
                de_nous: true,
                notre_abandonne: false,
                externe: false
            })
        );
        assert_eq!(
            cb.recevoir(&notre),
            Ok(Recu::Commit {
                de_nous: false,
                notre_abandonne: false,
                externe: false
            })
        );
        // Autre clé d'appareil, même IK : acceptée, et le certificat de l'autre suit.
        let sig = paire();
        let appareil: [u8; 32] = sig.public().try_into().unwrap();
        let cert = certifier(&cle(2), &appareil, JOUR);
        let paquet = cb
            .groupe
            .commit_builder()
            .force_self_update(true)
            .load_psks(cb.fournisseur.storage())
            .unwrap()
            .build_with_new_signer(
                cb.fournisseur.rand(),
                cb.fournisseur.crypto(),
                &b.signataire,
                NewSignerBundle {
                    signer: &sig,
                    credential_with_key: cwk(cert.octets().to_vec(), &sig),
                },
                |_| true,
            )
            .unwrap()
            .stage_commit(&cb.fournisseur)
            .unwrap();
        let c = paquet.commit().tls_serialize_detached().unwrap();
        assert_eq!(
            ca.recevoir(&c),
            Ok(Recu::Commit {
                de_nous: false,
                notre_abandonne: false,
                externe: false
            })
        );
        assert_eq!(ca.epoque(), 3);
        assert!(matches!(&ca.avec, Avec::Un(c) if *c == cert));
    }

    /// Commit externe qui retire la feuille de A (même clé d'appareil) mais dont la nouvelle
    /// feuille est certifiée par une autre `IK` : B le refuse sans rien changer.
    #[test]
    fn externe_autre_ik_refuse() {
        let (a, b, _ca, mut cb) = deux();
        let p = cb.point(&b).unwrap();
        let (_, gi) = ouvrir_point(cb.cles(), &p[0]).unwrap();
        let cert = certifier(&cle(3), a.certificat().appareil(), JOUR);
        let f = Fournisseur::default();
        let (_, paquet) = MlsGroup::external_commit_builder()
            .build_group(
                &f,
                lire_group_info(&gi).unwrap(),
                cwk(cert.octets().to_vec(), &a.signataire),
            )
            .unwrap()
            .leaf_node_parameters(
                LeafNodeParameters::builder()
                    .with_capabilities(capacites_compte(&[]))
                    .build(),
            )
            .load_psks(f.storage())
            .unwrap()
            .build(f.rand(), f.crypto(), &a.signataire, |_| true)
            .unwrap()
            .finalize(&f)
            .unwrap();
        let c = serialiser(paquet.commit()).unwrap();
        assert_eq!(cb.recevoir(&c), Err(Error::CertificatInvalide));
        intacte(&cb, 1);
    }

    /// Entrée : feuille du créateur au certificat faux ou d'une autre clé d'appareil.
    #[test]
    fn welcome_createur_certificat_faux() {
        let b = identite(2);
        let ik_a = cle(1).ik();
        let sig = paire();
        let appareil: [u8; 32] = sig.public().try_into().unwrap();
        let cert = certifier(&cle(1), &appareil, JOUR).octets();
        let mut faux = cert;
        faux[TAILLE_CERTIFICAT - 1] ^= 1;
        let kp_b = kp(&key_package_compte(&b).unwrap());
        let w = welcome_brut(
            cwk(faux.to_vec(), &sig),
            &sig,
            std::slice::from_ref(&kp_b),
            None,
        );
        assert_eq!(
            rejoindre_conversation(&b, &w, &ik_a).unwrap_err(),
            Error::CertificatInvalide
        );
        let autre: [u8; 32] = paire().public().try_into().unwrap();
        let cert_autre = certifier(&cle(1), &autre, JOUR).octets();
        let w = welcome_brut(
            cwk(cert_autre.to_vec(), &sig),
            &sig,
            std::slice::from_ref(&kp_b),
            None,
        );
        assert_eq!(
            rejoindre_conversation(&b, &w, &ik_a).unwrap_err(),
            Error::CertificatInvalide
        );
        // Témoin : le même Welcome avec le bon certificat est accepté.
        let w = welcome_brut(cwk(cert.to_vec(), &sig), &sig, &[kp_b], None);
        assert!(rejoindre_conversation(&b, &w, &ik_a).is_ok());
    }

    /// Entrée : groupe de trois membres refusé.
    #[test]
    fn welcome_trois_membres() {
        let (a, b, c) = (identite(1), identite(2), identite(3));
        let kps = [
            kp(&key_package_compte(&b).unwrap()),
            kp(&key_package_compte(&c).unwrap()),
        ];
        let w = welcome_brut(a.credential(), &a.signataire, &kps, None);
        assert_eq!(
            rejoindre_conversation(&b, &w, &cle(1).ik()).unwrap_err(),
            Error::MlsInvalide
        );
    }

    /// Entrée : extensions de contexte refusées (ici `RequiredCapabilities` vide).
    #[test]
    fn welcome_extensions_contexte() {
        let (a, b) = (identite(1), identite(2));
        let kp_b = kp(&key_package_compte(&b).unwrap());
        let e = Extensions::single(Extension::RequiredCapabilities(
            RequiredCapabilitiesExtension::new(&[], &[], &[]),
        ))
        .unwrap();
        let w = welcome_brut(a.credential(), &a.signataire, &[kp_b], Some(e));
        assert_eq!(
            rejoindre_conversation(&b, &w, &cle(1).ik()).unwrap_err(),
            Error::MlsInvalide
        );
    }

    /// Entrée : notre feuille n'est pas celle de notre identité (KeyPackage rangé dans notre
    /// stockage mais signé par une autre clé, avec une autre credential).
    #[test]
    fn welcome_feuille_pas_la_notre() {
        let (a, b) = (identite(1), identite(2));
        let sig = paire();
        let appareil: [u8; 32] = sig.public().try_into().unwrap();
        let cert = certifier(&cle(2), &appareil, JOUR).octets().to_vec();
        let paquet = KeyPackage::builder()
            .key_package_lifetime(vie_sans_horloge())
            .leaf_node_capabilities(capacites_compte(&[ExtensionType::LastResort]))
            .mark_as_last_resort()
            .build(SUITE, &b.fournisseur, &sig, cwk(cert, &sig))
            .unwrap();
        let w = welcome_brut(
            a.credential(),
            &a.signataire,
            &[paquet.key_package().clone()],
            None,
        );
        assert_eq!(
            rejoindre_conversation(&b, &w, &cle(1).ik()).unwrap_err(),
            Error::MlsInvalide
        );
    }

    /// Conversation avec soi-même refusée des deux côtés.
    #[test]
    fn conversation_avec_soi_refusee() {
        let (a, b) = (identite(1), identite(2));
        let a2 = identite(1);
        let ik_a = cle(1).ik();
        // Autre appareil du même compte : refusé à la création…
        let kp_a2 = key_package_compte(&a2).unwrap();
        assert_eq!(
            creer_conversation(&a, &kp_a2, &ik_a).unwrap_err(),
            Error::CertificatInvalide
        );
        // … et à l'entrée.
        let kp_b = key_package_compte(&b).unwrap();
        let (_, w) = creer_conversation(&a, &kp_b, &cle(2).ik()).unwrap();
        assert_eq!(
            rejoindre_conversation(&b, &w, &cle(2).ik()).unwrap_err(),
            Error::CertificatInvalide
        );
    }

    /// OpenMLS refuse un KeyPackage qui porte notre propre clé d'appareil (certifiée ici par une
    /// autre `IK`, pour passer nos contrôles de credential).
    #[test]
    fn kp_de_notre_cle_refuse() {
        let a = identite(1);
        let ik_b = cle(2).ik();
        let cert = certifier(&cle(2), a.certificat().appareil(), JOUR)
            .octets()
            .to_vec();
        let f = Fournisseur::default();
        let paquet = KeyPackage::builder()
            .key_package_lifetime(vie_sans_horloge())
            .leaf_node_capabilities(capacites_compte(&[ExtensionType::LastResort]))
            .mark_as_last_resort()
            .build(SUITE, &f, &a.signataire, cwk(cert, &a.signataire))
            .unwrap();
        let octets = serialiser(&MlsMessageOut::from(paquet.key_package().clone())).unwrap();
        assert_eq!(
            creer_conversation(&a, &octets, &ik_b).unwrap_err(),
            Error::MlsInvalide
        );
    }
}
