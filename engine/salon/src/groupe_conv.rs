//! Groupe à administrateurs (conception messagerie §8 bis) : une [`Conversation`] de 1 à 200
//! comptes. Mêmes trames, même boîte, même point de reprise que la discussion à deux ; seules
//! changent les règles d'un Commit, vérifiées ici **par chaque membre avant fusion**.
//!
//! **Secret** : `S_conv` est tiré au hasard par le créateur et ne change pas. L'identifiant du
//! groupe en est l'empreinte ([`id_groupe`]) : il se distingue d'une `IK` sans marque à part.
//!
//! **Contexte** (extension MLS, chiffrée comme le reste) : nom, photo en petit, minuteur proposé, deux réglages, lien
//! (`lien_groupe.rs`) et la liste des comptes admis, dans l'ordre d'admission, chacun administrateur ou non. Un compte
//! de la liste sans feuille dans l'arbre est **invité** : il entre lui-même, par un commit externe sur le point de
//! reprise, donc jamais sans son accord. Le même chemin sert au retour d'un membre.
//!
//! **Règles d'un Commit** : sans proposition, chacun renouvelle sa feuille. Avec, l'auteur est
//! administrateur dans le contexte d'avant, et ne porte qu'un nouveau contexte et des retraits. Après
//! lui, les feuilles sont exactement des comptes de la liste, une par compte, et un administrateur
//! présent reste. Un commit externe n'entre que pour un compte de la liste, et ne retire que
//! l'ancienne feuille du même compte.
//!
//! **App modifiée** : un membre ordinaire qui change le contexte, retire ou ajoute quelqu'un est
//! refusé par tous ; un exclu qui revient, un inconnu qui a `S_conv`, aussi.
//!
//! **Boîte** : `S_conv` n'y donne aucun droit (conception `2026-12-31-boites-de-groupe-design.md`). Chaque membre a son
//! jeton, connu de lui seul ([`IdentiteCompte::jeton_membre`]) ; sa feuille en porte l'empreinte. Un invité en reçoit
//! un de l'administrateur qui l'invite, dont l'empreinte est dans le contexte ; ses invitations partent avec cet
//! administrateur, et avec le membre qui l'a proposé, s'il y en a un. [`Conversation::places`] en tire la liste que
//! garde le serveur.
use crate::conversation::{
    Avec, Conversation, IdentiteCompte, TAILLE_ID_CONVERSATION, en_postcard, lire_credential_compte,
};
use crate::demande::vignette_valide;
use crate::error::{Error, Result};
use crate::groupe::{SUITE, cles_en_retard, lire_group_info, serialiser, vie_sans_horloge};
use crate::lien_groupe::{DemandeGroupe, LienGroupe};
use crate::message::Graine;
use crate::point::ouvrir_point_groupe;
use crate::stockage::Fournisseur;
use crate::texte::{nettoyer_nom_salon, verifier_pseudo};
use crate::trame4::Minuteur;
use crate::transport::{cles_boite, empreinte_lecteur};
use openmls::prelude::*;
use shhdrop_core::kdf::{hkdf, sha256};
use zeroize::Zeroizing;

/// Comptes d'un groupe, invités compris.
pub const MEMBRES_MAX: usize = 200;

/// Époques passées dont les messages se lisent encore : plusieurs entrées ou réglages peuvent
/// passer pendant qu'un message part.
pub(crate) const EPOQUES_GROUPE: usize = 4;

const EXTENSION_GROUPE: ExtensionType = ExtensionType::Unknown(0xF5A3);
/// Empreinte du jeton du membre (32 octets) puis pseudo, dits par le membre lui-même.
const EXTENSION_MEMBRE: ExtensionType = ExtensionType::Unknown(0xF5A4);
const VERSION: u8 = 3;
const ID_GROUPE: &[u8] = b"shhgone/v1/groupe/id";

const JETON_MEMBRE: &str = "shhgone/v1/groupe/membre";
const JETON_ACCES: &str = "shhgone/v1/groupe/acces";
/// Liens finis gardés dans le contexte ; les demandes faites par un plus ancien ne s'ouvrent plus.
const LIENS_ANCIENS: usize = 20;
/// Liens posés à la fois dans un groupe, des deux sortes.
pub const LIENS_MAX: usize = 20;
const JETON_LIEN: &str = "shhgone/v1/groupe/lien/acces";

type Ik = [u8; 32];
type Empreinte = [u8; 32];
/// Empreinte du jeton d'accès, administrateur qui invite, membre qui a proposé (il connaît le jeton).
type Invitation = (Empreinte, Ik, Option<Ik>);
/// Compte, administrateur, et son invitation tant qu'il n'est pas entré.
type Admis = (Ik, bool, Option<Invitation>);

/// L'invitation tient à `ik` : elle part avec lui.
fn tient_a(i: &Invitation, ik: &Ik) -> bool {
    i.1 == *ik || i.2 == Some(*ik)
}

fn deriver(cle: &[u8; 32], pour: &[u8; 32], info: &str) -> Zeroizing<[u8; 32]> {
    let mut ikm = Zeroizing::new([0u8; 64]);
    ikm[..32].copy_from_slice(cle);
    ikm[32..].copy_from_slice(pour);
    hkdf(&*ikm, info)
}

impl IdentiteCompte {
    /// Clé privée Ed25519 de l'appareil : premier champ de la paire telle que l'identité est gardée.
    fn cle_privee(&self) -> Result<Zeroizing<[u8; 32]>> {
        let paire = en_postcard(&self.signataire)?;
        let (cle, _): (&[u8], _) =
            postcard::take_from_bytes(&paire).map_err(|_| Error::MlsInterne)?;
        cle.try_into()
            .map(Zeroizing::new)
            .map_err(|_| Error::MlsInterne)
    }

    /// Notre jeton dans la boîte du groupe `s_conv`, que personne d'autre ne sait calculer ; le même tant
    /// que dure la clé d'appareil, gardée au coffre. SECRET.
    pub fn jeton_membre(&self, s_conv: &[u8; 32]) -> Result<Zeroizing<[u8; 32]>> {
        Ok(deriver(&*self.cle_privee()?, s_conv, JETON_MEMBRE))
    }

    /// Notre jeton d'accès au groupe `id`, dont nous n'avons que le lien : une demande refaite remplace la
    /// précédente. SECRET.
    pub fn jeton_lien(&self, id: &Ik) -> Result<Zeroizing<[u8; 32]>> {
        Ok(deriver(&*self.cle_privee()?, id, JETON_LIEN))
    }

    /// Jeton d'accès à la boîte du groupe `s_conv` pour `ik`, que nous invitons. SECRET.
    pub fn jeton_acces(&self, s_conv: &[u8; 32], ik: &Ik) -> Result<Zeroizing<[u8; 32]>> {
        Ok(deriver(&*self.jeton_membre(s_conv)?, ik, JETON_ACCES))
    }
}

/// Identifiant du groupe de secret `s_conv`.
pub fn id_groupe(s_conv: &[u8; 32]) -> Ik {
    sha256(&[ID_GROUPE, s_conv].concat())
}

/// Geste d'un administrateur.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GesteGroupe {
    Inviter(Ik),
    /// Inviter le compte que propose le membre `par`, qui lui donnera le jeton d'empreinte `acces`.
    Admettre {
        ik: Ik,
        acces: [u8; 32],
        par: Ik,
    },
    /// Un membre, ou une invitation pas encore acceptée.
    Retirer(Ik),
    Nommer {
        ik: Ik,
        administrateur: bool,
    },
    Renommer(String),
    /// Photo du groupe en petit ([`vignette_valide`]) ; `None` : retirée.
    Photo(Option<Vec<u8>>),
    /// Minuteur proposé pour les envois.
    Minuteur(Minuteur),
    /// Lien neuf ; sans effet au-delà de [`LIENS_MAX`].
    Lien(LienPose),
    /// Le lien de cette graine est supprimé ; ses demandes s'ouvrent encore.
    CouperLien(Graine),
    /// Les membres proposent des invités.
    MembresInvitent(bool),
    /// Un administrateur accepte lui-même chaque proposition d'un membre ; sinon son app le fait.
    Accord(bool),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LienPose {
    pub graine: Graine,
    /// Heures depuis 1970.
    pub fin: u32,
    /// Pour une personne : le serveur ne laisse passer qu'une demande.
    pub seul: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Membre {
    pub ik: Ik,
    pub administrateur: bool,
    /// Pseudo dit par lui, pas vérifié ; `None` : invité, pas encore entré.
    pub pseudo: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FicheGroupe {
    pub nom: String,
    /// À redessiner par l'app avant de la montrer.
    pub photo: Option<Vec<u8>>,
    pub minuteur: Minuteur,
    pub membres_invitent: bool,
    pub accord: bool,
    /// Du plus ancien au plus récent.
    pub membres: Vec<Membre>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Contexte {
    nom: String,
    photo: Option<Vec<u8>>,
    minuteur: Minuteur,
    membres_invitent: bool,
    accord: bool,
    /// Du plus ancien au plus récent.
    liens: Vec<LienPose>,
    /// Liens finis, du plus récent au plus ancien : leurs demandes en attente s'ouvrent encore.
    anciens: Vec<Graine>,
    admis: Vec<Admis>,
}

impl Contexte {
    fn octets(&self) -> Result<Vec<u8>> {
        let liens = (self.liens.iter()).map(|l| (l.graine.as_bytes(), l.fin, l.seul));
        let liens: Vec<_> = liens.collect();
        let anciens: Vec<_> = self.anciens.iter().map(Graine::as_bytes).collect();
        let liens = (liens, anciens);
        let reglages = (self.minuteur as u8, self.membres_invitent, self.accord);
        let t = (
            VERSION,
            &self.nom,
            &self.photo,
            reglages,
            liens,
            &self.admis,
        );
        postcard::to_allocvec(&t).map_err(|_| Error::MlsInterne)
    }

    fn extensions(&self) -> Result<Extensions<GroupContext>> {
        Extensions::from_vec(vec![
            Extension::RequiredCapabilities(RequiredCapabilitiesExtension::new(
                &[EXTENSION_GROUPE, EXTENSION_MEMBRE],
                &[],
                &[],
            )),
            inconnue(EXTENSION_GROUPE, self.octets()?),
        ])
        .map_err(|_| Error::MlsInterne)
    }

    /// Forme unique : relu puis récrit, il donne les mêmes extensions.
    fn lire(e: &Extensions<GroupContext>) -> Option<Self> {
        let u = e.iter().find_map(|x| match x {
            Extension::Unknown(..) => contenu(x, EXTENSION_GROUPE),
            _ => None,
        })?;
        type Lu = (
            u8,
            String,
            Option<Vec<u8>>,
            (u8, bool, bool),
            (Vec<(Ik, u32, bool)>, Vec<Ik>),
            Vec<Admis>,
        );
        let (version, nom, photo, reglages, liens, admis): Lu = postcard::from_bytes(u).ok()?;
        let (minuteur, membres_invitent, accord) = reglages;
        let c = Contexte {
            nom,
            photo,
            minuteur: Minuteur::depuis(u16::from(minuteur))?,
            membres_invitent,
            accord,
            liens: (liens.0.into_iter())
                .map(|(g, fin, seul)| LienPose {
                    graine: Graine::new(g),
                    fin,
                    seul,
                })
                .collect(),
            anciens: liens.1.into_iter().map(Graine::new).collect(),
            admis,
        };
        let mut iks: Vec<_> = c.admis.iter().map(|x| x.0).collect();
        iks.sort_unstable();
        let valide = version == VERSION
            && c.minuteur_permis()
            && c.liens.len() <= LIENS_MAX
            && c.anciens.len() <= LIENS_ANCIENS
            && c.photo.as_deref().is_none_or(vignette_valide)
            && nettoyer_nom_salon(&c.nom).as_deref() == Ok(&c.nom)
            && (1..=MEMBRES_MAX).contains(&iks.len())
            && iks.windows(2).all(|x| x[0] != x[1])
            && (c.admis.iter()).all(|x| {
                x.2.is_none_or(|(_, par, propose)| {
                    c.admis(&par) && propose.is_none_or(|p| c.admis(&p))
                })
            })
            && c.extensions().ok()? == *e;
        valide.then_some(c)
    }

    fn minuteur_permis(&self) -> bool {
        use Minuteur::{DesLu, SeptJours, UnJour, UneHeure};
        matches!(self.minuteur, DesLu | UneHeure | UnJour | SeptJours)
    }

    fn admis(&self, ik: &Ik) -> bool {
        self.admis.iter().any(|x| x.0 == *ik)
    }

    fn administre(&self, ik: &Ik) -> bool {
        self.admis.iter().any(|x| x.0 == *ik && x.1)
    }

    /// `nous` fait `g` ; `acces` : empreinte du jeton que nous donnons à un invité.
    fn faire(&mut self, g: &GesteGroupe, nous: &Ik, acces: Empreinte) {
        let invitation = Some(match g {
            GesteGroupe::Admettre { acces, par, .. } => (*acces, *nous, Some(*par)),
            _ => (acces, *nous, None),
        });
        match g {
            GesteGroupe::Inviter(ik) | GesteGroupe::Admettre { ik, .. } => {
                match self.admis.iter_mut().find(|x| x.0 == *ik) {
                    None => self.admis.push((*ik, false, invitation)),
                    // Invité par un autre : la dernière invitation est la bonne.
                    Some(x) if x.2.is_some() => x.2 = invitation,
                    Some(_) => {}
                }
            }
            // Les invitations qu'il a faites ou proposées partent avec lui.
            GesteGroupe::Retirer(ik) => {
                let garde = |x: &Admis| x.0 != *ik && !x.2.is_some_and(|i| tient_a(&i, ik));
                self.admis.retain(garde);
            }
            GesteGroupe::Nommer { ik, administrateur } => {
                for x in self.admis.iter_mut().filter(|x| x.0 == *ik) {
                    x.1 = *administrateur;
                }
            }
            GesteGroupe::Renommer(nom) => self.nom.clone_from(nom),
            GesteGroupe::Photo(p) => self.photo.clone_from(p),
            GesteGroupe::Minuteur(m) => self.minuteur = *m,
            GesteGroupe::Lien(l) if self.liens.len() < LIENS_MAX => self.liens.push(l.clone()),
            GesteGroupe::Lien(_) => {}
            GesteGroupe::CouperLien(g) => {
                if let Some(i) = self.liens.iter().position(|l| l.graine == *g) {
                    self.anciens.insert(0, self.liens.remove(i).graine);
                    self.anciens.truncate(LIENS_ANCIENS);
                }
            }
            GesteGroupe::MembresInvitent(oui) => self.membres_invitent = *oui,
            GesteGroupe::Accord(oui) => self.accord = *oui,
        }
    }
}

fn inconnue(t: ExtensionType, octets: Vec<u8>) -> Extension {
    let ExtensionType::Unknown(n) = t else {
        unreachable!("extension d'usage privé")
    };
    Extension::Unknown(n, UnknownExtension(octets))
}

fn contenu(e: &Extension, t: ExtensionType) -> Option<&[u8]> {
    match e {
        Extension::Unknown(n, u) if ExtensionType::Unknown(*n) == t => Some(&u.0),
        _ => None,
    }
}

fn capacites() -> Capabilities {
    Capabilities::new(
        None,
        Some(&[SUITE]),
        Some(&[EXTENSION_GROUPE, EXTENSION_MEMBRE]),
        None,
        Some(&[CredentialType::Basic]),
    )
}

fn extensions_feuille(l: &Empreinte, pseudo: &str) -> Result<Extensions<LeafNode>> {
    if verifier_pseudo(pseudo).as_deref() != Ok(pseudo) {
        return Err(Error::PseudoInvalide);
    }
    Extensions::from_vec(vec![inconnue(
        EXTENSION_MEMBRE,
        [l, pseudo.as_bytes()].concat(),
    )])
    .map_err(|_| Error::MlsInterne)
}

/// Ce que dit une feuille : compte, pseudo, empreinte de son jeton.
struct Feuille {
    ik: Ik,
    pseudo: String,
    l: Empreinte,
}

/// Certificat valide, pseudo sous sa forme unique.
fn lire_feuille(f: &LeafNode) -> Result<Feuille> {
    let c = lire_credential_compte(f.credential(), f.signature_key().as_slice())?;
    let (l, pseudo) = (f.extensions().iter())
        .find_map(|e| contenu(e, EXTENSION_MEMBRE))
        .and_then(|p| p.split_first_chunk::<32>())
        .and_then(|(l, p)| Some((*l, core::str::from_utf8(p).ok()?.to_owned())))
        .ok_or(Error::CommitRefuse)?;
    if *f.extensions() != extensions_feuille(&l, &pseudo).map_err(|_| Error::CommitRefuse)? {
        return Err(Error::CommitRefuse);
    }
    let ik = *c.ik();
    Ok(Feuille { ik, pseudo, l })
}

/// Une feuille par compte, toutes admises, un administrateur présent ; un invité a son invitation.
fn coherent(c: &Contexte, feuilles: &[Ik]) -> bool {
    let mut l = feuilles.to_vec();
    l.sort_unstable();
    l.windows(2).all(|x| x[0] != x[1])
        && l.iter().all(|ik| c.admis(ik))
        && l.iter().any(|ik| c.administre(ik))
        && (c.admis.iter()).all(|x| x.2.is_some() || l.contains(&x.0))
}

/// Nombre des premiers `gestes` qu'un seul Commit peut porter : un nouveau venu y entre sans rôle, et qui est retiré n'y
/// revient pas ([`suit`]).
pub fn d_un_commit(gestes: &[GesteGroupe]) -> usize {
    use GesteGroupe::{Admettre, Inviter, Nommer, Retirer};
    let attend = |(n, g): (usize, &GesteGroupe)| {
        let mut avant = gestes[..n].iter();
        match g {
            Nommer { ik, .. } => {
                avant.any(|x| matches!(x, Inviter(i) | Admettre { ik: i, .. } if i == ik))
            }
            Inviter(ik) | Admettre { ik, .. } => avant.any(|x| *x == Retirer(*ik)),
            _ => false,
        }
    };
    let mut l = gestes.iter().enumerate();
    l.position(attend).unwrap_or(gestes.len())
}

/// Ordre d'admission gardé, nouveaux venus à la fin et sans rôle : l'ancienneté ne se falsifie pas. Une
/// invitation neuve est au nom de l'`auteur` : elle ne lui survivra pas.
fn suit(avant: &Contexte, apres: &Contexte, auteur: Option<&Ik>) -> bool {
    let garde: Vec<&Admis> = (avant.admis.iter()).filter(|x| apres.admis(&x.0)).collect();
    let (memes, neufs) = apres.admis.split_at(garde.len());
    let de_lui = |x: &Admis| x.2.is_none_or(|(_, par, _)| Some(&par) == auteur);
    (memes.iter().zip(garde)).all(|(x, y)| x.0 == y.0 && (x.2 == y.2 || de_lui(x)))
        && neufs.iter().all(|x| !x.1 && de_lui(x))
}

/// Crée un groupe dont nous sommes le seul membre et l'administrateur.
pub fn creer_groupe(id: &IdentiteCompte, pseudo: &str, nom: &str) -> Result<Conversation> {
    let mut s_conv = Zeroizing::new([0u8; 32]);
    getrandom::fill(&mut *s_conv).map_err(|_| Error::MlsInterne)?;
    let contexte = Contexte {
        nom: nettoyer_nom_salon(nom)?,
        photo: None,
        minuteur: Minuteur::UneHeure,
        membres_invitent: true,
        accord: true,
        liens: Vec::new(),
        anciens: Vec::new(),
        admis: vec![(*id.certificat().ik(), true, None)],
    };
    let l = empreinte_lecteur(&*id.jeton_membre(&s_conv)?);
    let config = MlsGroupCreateConfig::builder()
        .lifetime(vie_sans_horloge())
        .ciphersuite(SUITE)
        .capabilities(capacites())
        .with_leaf_node_extensions(extensions_feuille(&l, pseudo)?)
        .map_err(|_| Error::MlsInterne)?
        .with_group_context_extensions(contexte.extensions()?)
        .use_ratchet_tree_extension(true)
        .wire_format_policy(PURE_CIPHERTEXT_WIRE_FORMAT_POLICY)
        .sender_ratchet_configuration(cles_en_retard())
        .max_past_epochs(EPOQUES_GROUPE)
        .build();
    let fournisseur = Fournisseur::default();
    let groupe = MlsGroup::new_with_group_id(
        &fournisseur,
        &id.signataire,
        &config,
        GroupId::from_slice(&id_groupe(&s_conv)),
        id.credential(),
    )
    .map_err(|_| Error::MlsInterne)?;
    Ok(Conversation::de_groupe(fournisseur, groupe, s_conv, None))
}

/// Entre dans le groupe `s_conv` où nous sommes invités, ou y revient, par son point de reprise (tous
/// ses morceaux) : comme [`crate::revenir`], conversation à l'époque suivante et commit à déposer.
///
/// Refus : point illisible, d'un autre groupe, ou dont l'arbre contredit la liste
/// (`PointInvalide`) ; autre suite (`SuiteRefusee`) ; compte pas (ou plus) admis (`NonMembre`) ;
/// déjà entré d'un autre appareil (`AutreAppareil`).
pub fn entrer_groupe(
    id: &IdentiteCompte,
    pseudo: &str,
    s_conv: &[u8; 32],
    point: &[Vec<u8>],
) -> Result<(Conversation, Vec<u8>)> {
    let (epoque, gi) = ouvrir_point_groupe(&cles_boite(s_conv), point)?;
    let vgi = lire_group_info(&gi).ok_or(Error::PointInvalide)?;
    if vgi.ciphersuite() != SUITE {
        return Err(Error::SuiteRefusee);
    }
    if vgi.epoch().as_u64() != epoque {
        return Err(Error::PointInvalide);
    }
    let fournisseur = Fournisseur::default();
    let config = MlsGroupJoinConfig::builder()
        .use_ratchet_tree_extension(true)
        .wire_format_policy(PURE_CIPHERTEXT_WIRE_FORMAT_POLICY)
        .sender_ratchet_configuration(cles_en_retard())
        .max_past_epochs(EPOQUES_GROUPE)
        .build();
    let feuilles = (vgi.extensions().ratchet_tree())
        .map(|r| {
            let l = r.ratchet_tree().leaves();
            l.map(|f| {
                (
                    f.signature_key().as_slice().to_vec(),
                    f.credential().clone(),
                )
            })
            .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let nous = id.certificat().ik();
    let mut iks = Vec::with_capacity(feuilles.len());
    for (cle, credential) in &feuilles {
        let ik = *lire_credential_compte(credential, cle)
            .map_err(|_| Error::PointInvalide)?
            .ik();
        if ik == *nous && cle != id.signataire.public() {
            return Err(Error::AutreAppareil);
        }
        iks.push(ik);
    }
    let invalide = |_| Error::PointInvalide;
    let l = empreinte_lecteur(&*id.jeton_membre(s_conv)?);
    let constructeur = MlsGroup::external_commit_builder()
        .with_config(config)
        .build_group(&fournisseur, vgi, id.credential())
        .map_err(|_| Error::PointInvalide)?;
    let (groupe, paquet) = constructeur
        .leaf_node_parameters(
            LeafNodeParameters::builder()
                .with_capabilities(capacites())
                .with_extensions(extensions_feuille(&l, pseudo)?)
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
    let gid = groupe.group_id().as_slice();
    let contexte = Contexte::lire(groupe.extensions()).ok_or(Error::PointInvalide)?;
    if gid.len() != TAILLE_ID_CONVERSATION || gid != id_groupe(s_conv) || !coherent(&contexte, &iks)
    {
        return Err(Error::PointInvalide);
    }
    if !contexte.admis(nous) {
        return Err(Error::NonMembre);
    }
    let commit = serialiser(paquet.commit())?;
    let s_conv = Zeroizing::new(*s_conv);
    let c = Conversation::de_groupe(fournisseur, groupe, s_conv, Some(sha256(&commit)));
    c.feuilles().map_err(invalide)?;
    Ok((c, commit))
}

impl Conversation {
    /// Ce point est celui de notre copie du groupe : même époque, même arbre (chaque Commit y change une feuille).
    pub fn meme_copie(&self, point: &[Vec<u8>]) -> Result<bool> {
        let (epoque, gi) = ouvrir_point_groupe(self.cles(), point)?;
        let vgi = lire_group_info(&gi).ok_or(Error::PointInvalide)?;
        let arbre = vgi.extensions().ratchet_tree().map(|r| r.ratchet_tree());
        let notre = self.groupe.export_ratchet_tree();
        Ok(epoque == self.epoque() && arbre == Some(&notre.into()))
    }

    fn contexte(&self) -> Result<Contexte> {
        Contexte::lire(self.groupe.extensions()).ok_or(Error::MlsInterne)
    }

    fn feuilles(&self) -> Result<Vec<(LeafNodeIndex, Feuille)>> {
        let g = self.groupe.public_group();
        (self.groupe.members())
            .map(|m| {
                let f = lire_feuille(g.leaf(m.index).ok_or(Error::MlsInterne)?)?;
                Ok((m.index, f))
            })
            .collect()
    }

    pub fn est_groupe(&self) -> bool {
        matches!(self.avec, Avec::Groupe)
    }

    /// Liste des membres pour le serveur : empreinte de chacun, présent ou invité, et s'il administre. La
    /// même pour tous à une époque donnée.
    pub fn places(&self) -> Result<Vec<([u8; 32], bool)>> {
        let feuilles = self.feuilles()?;
        let l = |x: &Admis| {
            let f = feuilles.iter().find(|f| f.1.ik == x.0);
            f.map(|f| f.1.l).or(x.2.map(|i| i.0))
        };
        let c = self.contexte()?;
        Ok((c.admis.iter())
            .filter_map(|x| Some((l(x)?, x.1)))
            .collect())
    }

    /// `None` : discussion à deux.
    pub fn fiche(&self) -> Option<FicheGroupe> {
        if !self.est_groupe() {
            return None;
        }
        let (c, feuilles) = (self.contexte().ok()?, self.feuilles().ok()?);
        let pseudo = |ik| (feuilles.iter().find(|f| f.1.ik == ik)).map(|f| f.1.pseudo.clone());
        let membres = c.admis.iter().map(|&(ik, administrateur, _)| Membre {
            ik,
            administrateur,
            pseudo: pseudo(ik),
        });
        Some(FicheGroupe {
            membres: membres.collect(),
            nom: c.nom,
            photo: c.photo,
            minuteur: c.minuteur,
            membres_invitent: c.membres_invitent,
            accord: c.accord,
        })
    }

    /// Liens du groupe, pour un administrateur : tous les lisent dans le contexte, l'app ne les montre qu'à eux.
    pub fn liens(&self, nous: &Ik) -> Vec<LienPose> {
        self.administre_par(nous).map_or(Vec::new(), |c| c.liens)
    }

    fn administre_par(&self, nous: &Ik) -> Option<Contexte> {
        self.contexte().ok().filter(|c| c.administre(nous))
    }

    /// Des demandes d'entrée ont pu arriver, et nous administrons.
    pub fn a_un_lien(&self, nous: &Ik) -> bool {
        (self.administre_par(nous)).is_some_and(|c| !(c.liens.is_empty() && c.anciens.is_empty()))
    }

    /// Demande `o` de la ligne `l`, et son lien, en cours ou fini.
    pub fn ouvrir_demande(
        &self,
        nous: &Ik,
        l: &[u8; 32],
        o: &[u8],
    ) -> Option<(DemandeGroupe, LienGroupe)> {
        let c = self.administre_par(nous)?;
        let graines = (c.liens.into_iter().map(|x| x.graine)).chain(c.anciens);
        let lire = |g| {
            let lien = LienGroupe::nouveau(*self.ik_autre(), &g).ok()?;
            Some((lien.ouvrir(l, o).ok()?, lien))
        };
        graines.into_iter().find_map(lire)
    }

    /// Comptes que nous avons proposés, invités et pas encore entrés : nous leur devons le secret.
    pub fn proposes_par(&self, nous: &[u8; 32]) -> Vec<[u8; 32]> {
        let l = self.contexte().map_or(Vec::new(), |c| c.admis);
        let feuilles = self.feuilles().unwrap_or_default();
        l.into_iter()
            .filter(|x| x.2.is_some_and(|i| i.2 == Some(*nous)))
            .map(|x| x.0)
            .filter(|ik| !feuilles.iter().any(|f| f.1.ik == *ik))
            .collect()
    }

    /// Compte de la feuille `i`.
    pub(crate) fn ik_de(&self, i: LeafNodeIndex) -> Result<Ik> {
        let f = self.groupe.public_group().leaf(i).ok_or(Error::NonMembre)?;
        Ok(*lire_credential_compte(f.credential(), f.signature_key().as_slice())?.ik())
    }

    /// Commit qui fait `gestes` d'un coup ([`d_un_commit`]), en attente de son écho comme
    /// [`Conversation::mettre_a_jour`] ; `None` : ils sont déjà faits. `CommitRefuse` : nous ne
    /// sommes pas administrateur, plus de 200 comptes, nom ou minuteur refusé, ou le groupe
    /// n'aurait plus d'administrateur présent ; `CommitEnCours` : à refaire après l'écho attendu.
    pub fn gerer(
        &mut self,
        id: &IdentiteCompte,
        gestes: &[GesteGroupe],
    ) -> Result<Option<Vec<u8>>> {
        self.notre_feuille(id)?;
        let nous = id.certificat().ik();
        let feuilles = self.feuilles()?;
        let mut avant = self.contexte()?;
        // Qui est entré n'a plus d'invitation.
        for x in &mut avant.admis {
            x.2 = x.2.filter(|_| !feuilles.iter().any(|f| f.1.ik == x.0));
        }
        let mut apres = avant.clone();
        for g in gestes {
            let acces = match g {
                GesteGroupe::Inviter(ik) => empreinte_lecteur(&*id.jeton_acces(self.s_conv(), ik)?),
                _ => Empreinte::default(),
            };
            apres.faire(g, nous, acces);
        }
        if apres == avant {
            return Ok(None);
        }
        let (restent, partent): (Vec<_>, Vec<_>) =
            feuilles.into_iter().partition(|f| apres.admis(&f.1.ik));
        let restent: Vec<Ik> = restent.into_iter().map(|f| f.1.ik).collect();
        let e = apres.extensions()?;
        if !avant.administre(nous)
            || !restent.contains(nous)
            || Contexte::lire(&e).is_none()
            || !suit(&avant, &apres, Some(nous))
            || !coherent(&apres, &restent)
        {
            return Err(Error::CommitRefuse);
        }
        self.sans_commit()?;
        let partent = partent.into_iter().map(|f| f.0);
        self.commettre(id, |b| {
            b.propose_removals(partent)
                .propose_group_context_extensions(e)
                .map_err(|_| Error::MlsInterne)
        })
        .map(Some)
    }

    /// Commit d'un autre membre, avant fusion ; vrai : il nous retire.
    pub(crate) fn verifier_groupe(
        &self,
        sc: &StagedCommit,
        auteur: Option<LeafNodeIndex>,
    ) -> Result<bool> {
        let refus = Err(Error::CommitRefuse);
        let avant = self.contexte()?;
        let apres = Contexte::lire(sc.group_context().extensions()).ok_or(Error::CommitRefuse)?;
        let (mut retires, mut regle) = (Vec::new(), false);
        for p in sc.queued_proposals() {
            match p.proposal() {
                Proposal::ExternalInit(_) if auteur.is_none() => {}
                Proposal::Remove(r) => retires.push(r.removed()),
                Proposal::GroupContextExtensions(_) if auteur.is_some() => regle = true,
                _ => return refus,
            }
            if auteur.is_some_and(|i| *p.sender() != Sender::Member(i)) {
                return refus;
            }
        }
        let (partent, restent): (Vec<_>, Vec<_>) =
            (self.feuilles()?.into_iter()).partition(|f| retires.contains(&f.0));
        let mut restent: Vec<Ik> = restent.into_iter().map(|f| f.1.ik).collect();
        let mut commettant = None;
        let feuille = sc.update_path_leaf_node().map(lire_feuille).transpose()?;
        match (auteur, feuille) {
            (Some(i), feuille) => {
                let ik = self.ik_de(i)?;
                commettant = Some(ik);
                if feuille.is_some_and(|f| f.ik != ik)
                    || (regle || !retires.is_empty()) && !avant.administre(&ik)
                    || partent.iter().any(|f| apres.admis(&f.1.ik))
                {
                    return refus;
                }
            }
            (None, Some(Feuille { ik, .. })) => {
                if partent.iter().any(|f| f.1.ik != ik) {
                    return refus;
                }
                restent.push(ik);
            }
            (None, None) => return refus,
        }
        if !suit(&avant, &apres, commettant.as_ref()) || !coherent(&apres, &restent) {
            return refus;
        }
        let nous_retire = retires.contains(&self.groupe.own_leaf_index());
        if nous_retire && auteur.is_none() {
            return Err(Error::AutreAppareil);
        }
        Ok(nous_retire)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conversation::Recu;
    use crate::identite::CleIdentite;
    use crate::trame4::{EN_TETE4_CONTROLE, EnTete4};

    struct Compte {
        id: IdentiteCompte,
        c: Conversation,
    }

    fn cle(n: u8) -> CleIdentite {
        CleIdentite::depuis_graine(&[n; 32])
    }

    fn identite(n: u8) -> IdentiteCompte {
        IdentiteCompte::nouvelle(&cle(n), 20_436).unwrap()
    }

    fn ik(n: u8) -> Ik {
        cle(n).ik()
    }

    impl Compte {
        fn ik(&self) -> Ik {
            *self.id.certificat().ik()
        }

        fn gerer(&mut self, g: &[GesteGroupe]) -> Vec<u8> {
            self.c.gerer(&self.id, g).unwrap().unwrap()
        }

        fn ecrire(&mut self, m: &[u8]) -> Vec<u8> {
            self.c.envoyer(&self.id, m).unwrap()
        }

        fn fiche(&self) -> FicheGroupe {
            self.c.fiche().unwrap()
        }

        /// Commit d'une app modifiée : `quoi` sans les règles de [`Conversation::gerer`].
        fn force(&mut self, retires: &[Ik], contexte: Option<&Contexte>) -> Vec<u8> {
            let feuilles = self.c.feuilles().unwrap();
            let l: Vec<_> = (feuilles.iter().filter(|f| retires.contains(&f.1.ik)))
                .map(|f| f.0)
                .collect();
            let e = contexte.map(|c| c.extensions().unwrap());
            let commit = self.c.commettre(&self.id, |b| {
                let b = b.propose_removals(l);
                Ok(match e {
                    Some(e) => b.propose_group_context_extensions(e).unwrap(),
                    None => b,
                })
            });
            commit.unwrap()
        }

        /// Oublie son Commit refusé par les autres.
        fn oublier(&mut self) {
            self.c.commit_en_attente = None;
            self.c
                .groupe
                .clear_pending_commit(self.c.fournisseur.storage())
                .unwrap();
        }
    }

    /// JPEG de `n` octets, par son début.
    fn image(n: usize) -> Vec<u8> {
        let mut v = vec![7; n];
        v[..3].copy_from_slice(&[0xFF, 0xD8, 0xFF]);
        v
    }

    /// Chacun lit `mls` dans l'ordre de la boîte ; rend ce que chacun a reçu.
    fn tous(l: &mut [Compte], mls: &[u8]) -> Vec<Result<Recu>> {
        l.iter_mut().map(|x| x.c.recevoir(mls)).collect()
    }

    /// Groupe de `n` comptes, le premier administrateur, tous entrés par le point.
    fn groupe(n: u8) -> Vec<Compte> {
        let id = identite(1);
        let c = creer_groupe(&id, "premier", "Les amis").unwrap();
        let mut l = vec![Compte { id, c }];
        for i in 2..=n {
            let commit = l[0].gerer(&[GesteGroupe::Inviter(ik(i))]);
            assert!(tous(&mut l, &commit).iter().all(Result::is_ok));
            entrer(&mut l, i).unwrap();
        }
        l
    }

    fn entrer(l: &mut Vec<Compte>, n: u8) -> Result<()> {
        let id = identite(n);
        let s = *l[0].c.s_conv();
        let point = l[0].c.point(&l[0].id).unwrap();
        let (c, commit) = entrer_groupe(&id, "pseudo", &s, &point)?;
        l.push(Compte { id, c });
        for r in tous(l, &commit) {
            assert!(matches!(r, Ok(Recu::Commit { externe: true, .. })), "{r:?}");
        }
        Ok(())
    }

    #[test]
    fn inviter_entrer_ecrire() {
        let mut l = groupe(1);
        assert_eq!(l[0].c.ik_autre(), &id_groupe(l[0].c.s_conv()));
        let commit = l[0].gerer(&[GesteGroupe::Inviter(ik(2)), GesteGroupe::Inviter(ik(3))]);
        tous(&mut l, &commit);
        // Invité : dans la liste, pas dans l'arbre, ne reçoit rien.
        let f = l[0].fiche();
        assert_eq!(f.membres.len(), 3);
        assert_eq!(f.membres[1].pseudo, None);
        // Inscrit au serveur sous le jeton que nous lui donnons.
        let s = *l[0].c.s_conv();
        let acces = l[0].id.jeton_acces(&s, &ik(2)).unwrap();
        assert_eq!(
            l[0].c.places().unwrap()[1],
            (empreinte_lecteur(&acces), false)
        );
        entrer(&mut l, 2).unwrap();
        let f = l[1].fiche();
        assert_eq!(f, l[0].fiche());
        assert_eq!(
            (f.nom.as_str(), f.minuteur),
            ("Les amis", Minuteur::UneHeure)
        );
        assert!(f.membres[0].administrateur && !f.membres[1].administrateur);
        assert_eq!(f.membres[1].pseudo.as_deref(), Some("pseudo"));
        // Entré : le sien, que nous ne savons pas calculer ; même liste pour tous.
        let places = l[0].c.places().unwrap();
        assert_eq!(places, l[1].c.places().unwrap());
        for (i, x) in l.iter().enumerate() {
            let sien = x.id.jeton_membre(&s).unwrap();
            assert_eq!(places[i], (empreinte_lecteur(&sien), i == 0));
        }
        assert_ne!(places[0].0, places[1].0);

        let (a, b) = l.split_at_mut(1);
        let m = b[0].ecrire(b"salut");
        let Recu::MessageGroupe {
            auteur, donnees, ..
        } = a[0].c.recevoir(&m).unwrap()
        else {
            panic!("message attendu")
        };
        assert_eq!((auteur, donnees.as_slice()), (ik(2), &b"salut"[..]));
    }

    /// Quatre entrées passent pendant qu'un message part : il se lit encore.
    #[test]
    fn message_en_retard() {
        let mut l = groupe(2);
        let m = l[1].ecrire(b"tard");
        for i in 3..=4 {
            let commit = l[0].gerer(&[GesteGroupe::Inviter(ik(i))]);
            tous(&mut l, &commit);
            entrer(&mut l, i).unwrap();
        }
        assert!(matches!(
            l[0].c.recevoir(&m),
            Ok(Recu::MessageGroupe { .. })
        ));
        assert_eq!(l[2].c.recevoir(&m), Ok(Recu::Ignore));
    }

    #[test]
    fn administrer() {
        let mut l = groupe(3);
        let commit = l[0].gerer(&[
            GesteGroupe::Renommer("Amis".into()),
            GesteGroupe::Photo(Some(image(7_500))),
            GesteGroupe::Minuteur(Minuteur::UnJour),
            GesteGroupe::Nommer {
                ik: ik(2),
                administrateur: true,
            },
        ]);
        tous(&mut l, &commit);
        for x in &l {
            let f = x.fiche();
            assert_eq!((f.nom.as_str(), f.minuteur), ("Amis", Minuteur::UnJour));
            assert_eq!(f.photo, Some(image(7_500)));
            assert!(f.membres[1].administrateur && !f.membres[2].administrateur);
        }
        // Déjà fait : rien à déposer.
        let (a, reste) = l.split_at_mut(1);
        let deja = [GesteGroupe::Renommer("Amis".into())];
        assert_eq!(a[0].c.gerer(&a[0].id, &deja), Ok(None));
        // Le nouvel administrateur retire le créateur, qui l'apprend.
        let commit = reste[0].gerer(&[GesteGroupe::Retirer(ik(1))]);
        assert_eq!(a[0].c.recevoir(&commit), Ok(Recu::Exclu));
        for x in reste.iter_mut() {
            assert!(x.c.recevoir(&commit).is_ok());
            assert_eq!(x.fiche().membres.len(), 2);
        }
        // Il ne revient pas : le point ne l'admet plus, et ses anciens messages non plus.
        let s = *reste[0].c.s_conv();
        let point = reste[0].c.point(&reste[0].id).unwrap();
        let r = entrer_groupe(&a[0].id, "premier", &s, &point).map(|_| ());
        assert_eq!(r, Err(Error::NonMembre));
        // Seul administrateur : ni départ du rôle, ni son propre retrait.
        let b = &mut reste[0];
        for g in [
            GesteGroupe::Nommer {
                ik: ik(2),
                administrateur: false,
            },
            GesteGroupe::Retirer(ik(2)),
        ] {
            assert_eq!(b.c.gerer(&b.id, &[g]), Err(Error::CommitRefuse));
        }
    }

    /// Une app modifiée ne fait passer aucun geste interdit : chaque membre le refuse seul.
    #[test]
    fn gestes_refuses() {
        let mut l = groupe(3);
        let ctx = l[0].c.contexte().unwrap();
        let change = |f: &dyn Fn(&mut Contexte)| {
            let mut c = ctx.clone();
            f(&mut c);
            c
        };
        let refuse = |l: &mut Vec<Compte>, i: usize, commit: Vec<u8>, quoi: &str| {
            for (j, x) in l.iter_mut().enumerate().filter(|(j, _)| *j != i) {
                assert_eq!(
                    x.c.recevoir(&commit),
                    Err(Error::CommitRefuse),
                    "{quoi}, {j}"
                );
            }
            l[i].oublier();
        };
        // Membre ordinaire : renommer, se nommer, inviter, retirer.
        let nom = change(&|c| c.nom = "Pris".into());
        let photo = change(&|c| c.photo = Some(image(9)));
        let role = change(&|c| c.admis[1].1 = true);
        let invite = change(&|c| c.admis.push((ik(9), false, Some(([9; 32], ik(2), None)))));
        let sans = change(&|c| c.admis.retain(|x| x.0 != ik(3)));
        for (c, quoi) in [
            (&nom, "nom"),
            (&photo, "photo"),
            (&role, "rôle"),
            (&invite, "invitation"),
            (&change(&|c| c.liens.push(pose(3, 1, false))), "lien"),
            (&change(&|c| c.membres_invitent = false), "qui invite"),
            (&change(&|c| c.accord = false), "accord"),
        ] {
            let m = l[1].force(&[], Some(c));
            refuse(&mut l, 1, m, quoi);
        }
        let m = l[1].force(&[ik(3)], Some(&sans));
        refuse(&mut l, 1, m, "retrait");
        let m = l[1].force(&[ik(3)], None);
        refuse(&mut l, 1, m, "retrait nu");
        // Administrateur : contexte et arbre qui se contredisent, plus d'administrateur, ordre
        // d'admission récrit, invité nommé d'office, nom hors forme.
        let m = l[0].force(&[ik(3)], None);
        refuse(&mut l, 0, m, "retrait sans la liste");
        let m = l[0].force(&[], Some(&sans));
        refuse(&mut l, 0, m, "liste sans le retrait");
        for (c, quoi) in [
            (change(&|c| c.admis[0].1 = false), "aucun administrateur"),
            (change(&|c| c.admis.swap(1, 2)), "ordre"),
            (
                change(&|c| c.admis.push((ik(9), true, Some(([9; 32], ik(1), None))))),
                "invité administrateur",
            ),
            (change(&|c| c.admis.push((ik(2), false, None))), "doublon"),
            (
                change(&|c| c.admis.push((ik(9), false, None))),
                "admis sans invitation",
            ),
            (
                change(&|c| c.admis.push((ik(9), false, Some(([9; 32], ik(2), None))))),
                "invitation au nom d'un autre",
            ),
            (
                change(&|c| c.admis[2].2 = Some(([9; 32], ik(2), None))),
                "invitation d'un membre au nom d'un autre",
            ),
            (
                change(&|c| c.admis.push((ik(9), false, Some(([9; 32], ik(8), None))))),
                "invitation d'un absent",
            ),
            (change(&|c| c.nom = " x ".into()), "nom"),
            (
                change(&|c| c.liens = (0..21).map(|n| pose(n, 1, false)).collect()),
                "plus de 20 liens",
            ),
            (change(&|c| c.photo = Some(b"GIF89a".to_vec())), "photo"),
            (change(&|c| c.photo = Some(image(7_501))), "grande photo"),
            (change(&|c| c.nom = "x".repeat(41)), "nom long"),
            (change(&|c| c.minuteur = Minuteur::CinqMinutes), "minuteur"),
            (
                change(&|c| {
                    let neufs = (0..198u8).map(|i| ([i; 32], false, Some(([i; 32], ik(1), None))));
                    c.admis.extend(neufs);
                }),
                "plus de 200",
            ),
        ] {
            let m = l[0].force(&[], Some(&c));
            refuse(&mut l, 0, m, quoi);
        }
        // Le groupe marche encore.
        let commit = l[0].gerer(&[GesteGroupe::Retirer(ik(3))]);
        assert_eq!(l[2].c.recevoir(&commit), Ok(Recu::Exclu));
        assert!(l[1].c.recevoir(&commit).is_ok());
    }

    fn pose(n: u8, fin: u32, seul: bool) -> LienPose {
        let graine = Graine::new([n; 32]);
        LienPose { graine, fin, seul }
    }

    /// Les liens et les deux réglages : les mêmes pour tous ; le secret des liens, pour les administrateurs seuls.
    #[test]
    fn liens_et_reglages() {
        let mut l = groupe(2);
        let f = l[1].fiche();
        assert!(f.membres_invitent && f.accord);
        let commit = l[0].gerer(&[
            GesteGroupe::Lien(pose(3, 500_000, false)),
            GesteGroupe::Lien(pose(4, 9, true)),
            GesteGroupe::MembresInvitent(false),
            GesteGroupe::Accord(false),
        ]);
        tous(&mut l, &commit);
        for x in &l {
            let f = x.fiche();
            assert!(!f.membres_invitent && !f.accord);
        }
        let poses = |x: &Compte| x.c.liens(&x.ik());
        assert_eq!(poses(&l[0]), [pose(3, 500_000, false), pose(4, 9, true)]);
        assert!(poses(&l[1]).is_empty());
        // Chacun se supprime seul, une fois.
        let couper = |n| GesteGroupe::CouperLien(Graine::new([n; 32]));
        let commit = l[0].gerer(&[couper(3)]);
        tous(&mut l, &commit);
        assert_eq!(poses(&l[0]), [pose(4, 9, true)]);
        let Compte { id, c } = &mut l[0];
        assert_eq!(c.gerer(id, &[couper(3)]), Ok(None));
        // Une demande faite par un lien supprimé s'ouvre encore, chez un administrateur seulement, et dit son lien.
        let graine = Graine::new([3; 32]);
        let lien = LienGroupe::nouveau(*l[0].c.ik_autre(), &graine).unwrap();
        let a = crate::ouvrir_accueil_groupe(&lien.secret(), &lien.accueil("x").unwrap());
        let o = a
            .unwrap()
            .demander(&identite(7), &[5; 32], &graine, &[], None);
        let (o, (un, deux)) = (o.unwrap(), (ik(1), ik(2)));
        let lue = |x: &Compte, nous| {
            let d = x.c.ouvrir_demande(nous, &[5; 32], &o)?;
            Some((d.0.ik, *d.1.secret()))
        };
        assert_eq!(lue(&l[0], &un), Some((ik(7), *lien.secret())));
        assert_eq!(lue(&l[1], &deux), None);
        // 20 au plus.
        let neufs: Vec<_> = (100..100 + LIENS_MAX as u8)
            .map(|n| GesteGroupe::Lien(pose(n, 9, false)))
            .collect();
        let commit = l[0].gerer(&neufs);
        tous(&mut l, &commit);
        assert_eq!(poses(&l[0]).len(), LIENS_MAX);
        let Compte { id, c } = &mut l[0];
        assert_eq!(
            c.gerer(id, &[GesteGroupe::Lien(pose(50, 9, false))]),
            Ok(None)
        );
        // La demande s'ouvre tant que son lien est parmi les derniers finis.
        let finis: Vec<u8> = [4].into_iter().chain(100..119).collect();
        assert_eq!(finis.len(), LIENS_ANCIENS);
        for n in finis {
            assert!(lue(&l[0], &un).is_some(), "{n}");
            let commit = l[0].gerer(&[couper(n)]);
            tous(&mut l, &commit);
        }
        assert!(lue(&l[0], &un).is_none());
    }

    /// Un administrateur retiré connaît les jetons qu'il a donnés : ses invitations en attente partent avec
    /// lui, et un Commit qui en garde une est refusé. Un autre peut inviter de nouveau.
    #[test]
    fn invitations_d_un_administrateur_retire() {
        let mut l = groupe(3);
        let nommer = GesteGroupe::Nommer {
            ik: ik(2),
            administrateur: true,
        };
        let commit = l[0].gerer(&[nommer]);
        tous(&mut l, &commit);
        let commit = l[1].gerer(&[GesteGroupe::Inviter(ik(4))]);
        tous(&mut l, &commit);
        let s = *l[0].c.s_conv();
        let donne = empreinte_lecteur(&l[1].id.jeton_acces(&s, &ik(4)).unwrap());
        let inscrit = |x: &Compte| x.c.places().unwrap().iter().any(|p| p.0 == donne);
        assert!(inscrit(&l[0]) && inscrit(&l[2]));
        let mut garde = l[0].c.contexte().unwrap();
        garde.admis.retain(|x| x.0 != ik(2));
        let m = l[0].force(&[ik(2)], Some(&garde));
        assert_eq!(l[2].c.recevoir(&m), Err(Error::CommitRefuse));
        l[0].oublier();
        let commit = l[0].gerer(&[GesteGroupe::Retirer(ik(2))]);
        tous(&mut l, &commit);
        assert!(!inscrit(&l[0]) && !inscrit(&l[2]));
        assert_eq!(l[0].fiche().membres.len(), 2);
        let commit = l[0].gerer(&[GesteGroupe::Inviter(ik(4))]);
        tous(&mut l, &commit);
        assert!(!inscrit(&l[0]) && l[0].c.places().unwrap().len() == 3);
    }

    /// Un membre propose, un administrateur invite sous le jeton du membre : l'invitation tombe si l'un des
    /// deux part, et personne d'autre qu'un administrateur ne peut l'inscrire.
    #[test]
    fn invitation_proposee() {
        let mut l = groupe(3);
        let s = *l[0].c.s_conv();
        let acces = empreinte_lecteur(&l[1].id.jeton_acces(&s, &ik(4)).unwrap());
        let par = ik(2);
        let admettre = || GesteGroupe::Admettre {
            ik: ik(4),
            acces,
            par,
        };
        let Compte { id, c } = &mut l[1];
        assert_eq!(c.gerer(id, &[admettre()]), Err(Error::CommitRefuse));
        let absent = GesteGroupe::Admettre {
            ik: ik(4),
            acces,
            par: ik(9),
        };
        let Compte { id, c } = &mut l[0];
        assert_eq!(c.gerer(id, &[absent]), Err(Error::CommitRefuse));
        let commit = l[0].gerer(&[admettre()]);
        tous(&mut l, &commit);
        assert_eq!(l[1].c.proposes_par(&par), [ik(4)]);
        assert!(l[2].c.places().unwrap().contains(&(acces, false)));
        let commit = l[0].gerer(&[GesteGroupe::Retirer(par)]);
        tous(&mut l, &commit);
        assert_eq!(l[2].fiche().membres.len(), 2);

        let mut l = groupe(3);
        let commit = l[0].gerer(&[admettre()]);
        tous(&mut l, &commit);
        entrer(&mut l, 4).unwrap();
        assert!(l[1].c.proposes_par(&par).is_empty());
        let commit = l[0].gerer(&[GesteGroupe::Retirer(par)]);
        tous(&mut l, &commit);
        assert_eq!(l[2].fiche().membres.len(), 3);
    }

    /// Le jeton vient de la clé privée de l'appareil : relue du coffre, la même ; il ne se tire ni de
    /// `S_conv` ni de ce que la feuille montre.
    #[test]
    fn jeton_propre_au_membre() {
        let id = identite(1);
        let j = *id.jeton_membre(&[7; 32]).unwrap();
        let relue = IdentiteCompte::importer(&id.exporter().unwrap()).unwrap();
        assert_eq!(*relue.jeton_membre(&[7; 32]).unwrap(), j);
        assert_ne!(*id.jeton_membre(&[8; 32]).unwrap(), j);
        assert_ne!(*identite(1).jeton_membre(&[7; 32]).unwrap(), j);
        let paire = en_postcard(&id.signataire).unwrap();
        let (cle, _): (&[u8], _) = postcard::take_from_bytes(&paire).unwrap();
        let cle = ed25519_dalek::SigningKey::from_bytes(cle.try_into().unwrap());
        assert_eq!(cle.verifying_key().as_bytes(), id.signataire.public());
        assert_eq!(*deriver(cle.as_bytes(), &[7; 32], JETON_MEMBRE), j);
    }

    /// Un inconnu qui a `S_conv` et le point n'entre pas : son app refuse, et une app modifiée est
    /// refusée par les membres.
    #[test]
    fn entree_non_admise() {
        let mut l = groupe(2);
        assert_eq!(entrer(&mut l, 9), Err(Error::NonMembre));
        let point = l[0].c.point(&l[0].id).unwrap();
        let (_, gi) = ouvrir_point_groupe(l[0].c.cles(), &point).unwrap();
        let id = identite(9);
        let f = Fournisseur::default();
        let (_, paquet) = MlsGroup::external_commit_builder()
            .build_group(&f, lire_group_info(&gi).unwrap(), id.credential())
            .unwrap()
            .leaf_node_parameters(
                LeafNodeParameters::builder()
                    .with_capabilities(capacites())
                    .with_extensions(extensions_feuille(&[9; 32], "neuf").unwrap())
                    .build(),
            )
            .load_psks(f.storage())
            .unwrap()
            .build(f.rand(), f.crypto(), &id.signataire, |_| true)
            .unwrap()
            .finalize(&f)
            .unwrap();
        let commit = serialiser(paquet.commit()).unwrap();
        for r in tous(&mut l, &commit) {
            assert_eq!(r, Err(Error::CommitRefuse));
        }
        // Autre groupe : même point, autre secret.
        let r = entrer_groupe(&identite(2), "second", &[7; 32], &point).map(|_| ());
        assert!(r.is_err());
    }

    /// Un membre revient par le point avec la même identité d'appareil : même place, même rôle.
    #[test]
    fn revenir_dans_le_groupe() {
        let mut l = groupe(3);
        let id = IdentiteCompte::importer(&l[2].id.exporter().unwrap()).unwrap();
        let s = *l[0].c.s_conv();
        let point = l[0].c.point(&l[0].id).unwrap();
        let autre = entrer_groupe(&identite(3), "trois", &s, &point).map(|_| ());
        assert_eq!(autre, Err(Error::AutreAppareil));
        let (c, commit) = entrer_groupe(&id, "trois", &s, &point).unwrap();
        l[2] = Compte { id, c };
        for r in tous(&mut l, &commit) {
            assert!(r.is_ok(), "{r:?}");
        }
        let f = l[0].fiche();
        assert_eq!(f, l[2].fiche());
        assert_eq!(f.membres.len(), 3);
        assert_eq!(f.membres[2].pseudo.as_deref(), Some("trois"));
        assert_eq!(l[2].ik(), f.membres[2].ik);
    }

    /// Grand groupe par les vraies trames : entrées, point en morceaux, Commit de plus de 64 Ko,
    /// état exporté puis relu ; 200 comptes au plus, invités compris. (Arbre de 200 feuilles :
    /// `tests/groupe_200.rs`.)
    #[test]
    fn grand_groupe() {
        const ENTRES: u8 = 130;
        let mut l = groupe(1);
        let invites: Vec<_> = (2..=MEMBRES_MAX as u8)
            .map(|i| GesteGroupe::Inviter(ik(i)))
            .collect();
        let commit = l[0].gerer(&invites);
        tous(&mut l, &commit);
        let a = &mut l[0];
        let trop = a.c.gerer(&a.id, &[GesteGroupe::Inviter(ik(201))]);
        assert_eq!(trop, Err(Error::CommitRefuse));
        let mut rang = 0;
        let mut lire = |c: &mut Conversation, mls: &[u8]| {
            let trames = c.sceller(EN_TETE4_CONTROLE, mls).unwrap();
            let mut r = Recu::EnCours;
            for t in trames {
                rang += 1;
                r = c.recevoir_trame(rang, &t).unwrap();
            }
            r
        };
        let s = *l[0].c.s_conv();
        for i in 2..=ENTRES {
            let id = identite(i);
            let point = l[0].c.point(&l[0].id).unwrap();
            let (c, commit) = entrer_groupe(&id, "membre", &s, &point).unwrap();
            assert!(matches!(lire(&mut l[0].c, &commit), Recu::Commit { .. }));
            if i == ENTRES {
                l.push(Compte { id, c });
            }
        }
        let point = l[1].c.point(&l[1].id);
        assert_eq!(point.unwrap_err(), Error::CommitEnCours);
        l[1].c.retour = None;
        // Un membre sur deux part : les nœuds vidés font un Commit au-delà de 64 Ko.
        let partent: Vec<_> = (2..ENTRES)
            .filter(|i| i % 2 == 0)
            .map(|i| GesteGroupe::Retirer(ik(i)))
            .collect();
        let commit = l[0].gerer(&partent);
        assert!(commit.len() > 65_312, "{}", commit.len());
        for x in &mut l {
            assert!(matches!(lire(&mut x.c, &commit), Recu::Commit { .. }));
            assert_eq!(x.fiche().membres.len(), 200 - partent.len());
        }
        let mut b = Conversation::importer(&l[1].c.exporter().unwrap()).unwrap();
        assert_eq!(b.fiche(), l[0].c.fiche());
        let e = EnTete4 {
            volatile: false,
            minuteur: Minuteur::UneHeure,
        };
        let m = l[0].ecrire(b"encore");
        for t in l[0].c.sceller(e, &m).unwrap() {
            rang += 1;
            assert!(matches!(
                b.recevoir_trame(rang, &t),
                Ok(Recu::MessageGroupe { .. })
            ));
        }
    }
}
