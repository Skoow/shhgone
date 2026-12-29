//! « C'est bien toi ? » (D42-190, D42-192, D42-197) : ce que je retiens d'une personne le jour où je la
//! reconnais, et le jugement de sa réponse. Logique pure ; mon app juge seule, jamais le serveur.
//!
//! Deux clés P-256 vivent dans la puce du téléphone (Secure Enclave, Keystore) et n'en sortent pas : celle du
//! téléphone, et celle du visage ou de l'empreinte, que le système n'ouvre que par un visage déjà enregistré
//! et détruit dès qu'un autre est ajouté. Signatures ECDSA SHA-256 en DER, la forme des deux systèmes.
use p256::ecdsa::{Signature, VerifyingKey, signature::Verifier};

/// Clé publique P-256 non compressée (`04 ‖ x ‖ y`).
pub type ClePub = [u8; 65];

/// Temps pour montrer son visage, dès que la demande est vue (décision du propriétaire).
pub const DELAI_PREUVE_MS: u64 = 30_000;
/// Chez qui demande : de l'accusé de lecture à « sans réponse », le temps du réseau compris.
pub const ATTENTE_PREUVE_MS: u64 = 60_000;
const ETIQUETTE: &[u8] = b"shhgone/v1/preuve/visage";
const ETIQUETTE_TELEPHONE: &[u8] = b"shhgone/v1/preuve/telephone";

/// La personne telle que je l'ai reconnue : son compte, son téléphone, son visage.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reconnue {
    pub(crate) ik: [u8; 32],
    pub(crate) telephone: ClePub,
    pub(crate) visage: Option<ClePub>,
}

impl Reconnue {
    /// `visage` absent : son téléphone n'a ni visage ni empreinte. `None` : clé illisible, ou la même
    /// pour les deux.
    pub fn nouvelle(ik: [u8; 32], telephone: ClePub, visage: Option<ClePub>) -> Option<Self> {
        lire(&telephone)?;
        if let Some(v) = &visage {
            lire(v)?;
        }
        (visage != Some(telephone)).then_some(Self {
            ik,
            telephone,
            visage,
        })
    }

    pub fn ik(&self) -> &[u8; 32] {
        &self.ik
    }

    pub fn telephone(&self) -> &ClePub {
        &self.telephone
    }

    /// À chaque reconnexion : la coche ne reste que pour le même compte sur le même téléphone. L'appelant
    /// a vérifié que `telephone` signe.
    pub fn meme_telephone(&self, ik: &[u8; 32], telephone: &ClePub) -> bool {
        self.ik == *ik && self.telephone == *telephone
    }
}

/// Réponse de l'autre téléphone. Un refus n'envoie rien : la demande reste « vue », sans réponse.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reponse {
    pub telephone: ClePub,
    pub par_telephone: Vec<u8>,
    /// `None` : le système a détruit la clé du visage. Dit seulement ici, en réponse à une demande
    /// (vie privée).
    pub par_visage: Option<Vec<u8>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    Confirmee,
    AutreTelephone,
    VisageChange,
    /// Vue, sans réponse à temps : ne prouve rien.
    SansReponse,
    /// Deux fois de suite.
    EncoreSansReponse,
}

impl Verdict {
    pub fn garde_la_coche(self) -> bool {
        matches!(self, Self::Confirmee | Self::SansReponse)
    }
}

/// Une demande, et la personne attendue. Valable tant que sa ligne existe : la réponse signe un nonce
/// neuf, elle a donc été faite après la demande.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Defi {
    pub(crate) moi: [u8; 32],
    pub(crate) reconnue: Reconnue,
    nonce: [u8; 32],
}

impl Defi {
    /// `None` : pas d'aléa du système.
    pub fn neuf(moi: [u8; 32], reconnue: Reconnue) -> Option<Self> {
        let mut nonce = [0; 32];
        getrandom::fill(&mut nonce).ok()?;
        Some(Self::avec_nonce(moi, reconnue, nonce))
    }

    /// Reprendre une demande gardée.
    pub fn avec_nonce(moi: [u8; 32], reconnue: Reconnue, nonce: [u8; 32]) -> Self {
        Self {
            moi,
            reconnue,
            nonce,
        }
    }

    pub fn nonce(&self) -> &[u8; 32] {
        &self.nonce
    }

    pub fn juger(&self, reponse: &Reponse) -> Verdict {
        let reconnue = &self.reconnue;
        let Reponse {
            telephone,
            par_telephone,
            par_visage,
        } = reponse;
        let m = enonce(
            &self.nonce,
            &self.moi,
            &reconnue.ik,
            telephone,
            par_visage.is_some(),
        );
        if reconnue.telephone != *telephone || !signe(&reconnue.telephone, &m, par_telephone) {
            return Verdict::AutreTelephone;
        }
        if !matches!((&reconnue.visage, par_visage), (Some(v), Some(s)) if signe(v, &m, s)) {
            return Verdict::VisageChange;
        }
        Verdict::Confirmee
    }
}

/// Octets signés par les deux clés : étiquette ‖ visage (1) ou changé (0) ‖ nonce ‖ compte qui demande ‖
/// compte qui répond ‖ clé du téléphone.
pub fn enonce(
    nonce: &[u8; 32],
    demande: &[u8; 32],
    repond: &[u8; 32],
    telephone: &ClePub,
    visage: bool,
) -> Vec<u8> {
    [
        ETIQUETTE,
        &[u8::from(visage)],
        nonce,
        demande,
        repond,
        telephone,
    ]
    .concat()
}

/// « Toujours le même téléphone » (D42-199), dit par la puce sans rien demander à la personne :
/// étiquette ‖ message qui la porte ‖ son heure (ms) ‖ compte qui signe ‖ compte qui lit.
pub fn enonce_telephone(id: &[u8; 16], heure_ms: u64, signe: &[u8; 32], lit: &[u8; 32]) -> Vec<u8> {
    [ETIQUETTE_TELEPHONE, id, &heure_ms.to_be_bytes(), signe, lit].concat()
}

fn lire(cle: &ClePub) -> Option<VerifyingKey> {
    VerifyingKey::from_sec1_bytes(cle).ok()
}

pub(crate) fn signe(cle: &ClePub, message: &[u8], signature: &[u8]) -> bool {
    let (Some(c), Ok(s)) = (lire(cle), Signature::from_der(signature)) else {
        return false;
    };
    c.verify(message, &s).is_ok()
}
