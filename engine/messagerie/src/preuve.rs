//! « C'est bien toi ? » (D42-190, D42-192, D42-197) : ce que je retiens d'une personne le jour où je la
//! reconnais, et le jugement de sa réponse. Logique pure ; mon app juge seule, jamais le serveur.
//!
//! Deux clés P-256 vivent dans la puce du téléphone (Secure Enclave, Keystore) et n'en sortent pas : celle du
//! téléphone, et celle du visage ou de l'empreinte, que le système n'ouvre que par un visage déjà enregistré
//! et détruit dès qu'un autre est ajouté. Signatures ECDSA SHA-256 en DER, la forme des deux systèmes.
use p256::ecdsa::{Signature, VerifyingKey, signature::Verifier};

/// Clé publique P-256 non compressée (`04 ‖ x ‖ y`).
pub type ClePub = [u8; 65];

/// Temps laissé pour répondre.
pub const DUREE_DEFI_MS: u64 = 5 * 60 * 1000;
const ETIQUETTE: &[u8] = b"shhgone/v1/preuve/visage";

/// La personne telle que je l'ai reconnue : son compte, son téléphone, son visage.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reconnue {
    ik: [u8; 32],
    telephone: ClePub,
    visage: Option<ClePub>,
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

    /// À chaque reconnexion : la coche ne reste que pour le même compte sur le même téléphone. L'appelant
    /// a vérifié que `telephone` signe.
    pub fn meme_telephone(&self, ik: &[u8; 32], telephone: &ClePub) -> bool {
        self.ik == *ik && self.telephone == *telephone
    }
}

/// Réponse de l'autre téléphone.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Reponse {
    Visage {
        telephone: ClePub,
        par_telephone: Vec<u8>,
        par_visage: Vec<u8>,
    },
    /// Le système a détruit la clé du visage. Dit seulement ici, en réponse à une demande (vie privée).
    VisageChange {
        telephone: ClePub,
        par_telephone: Vec<u8>,
    },
    Refus,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    Confirmee,
    AutreTelephone,
    VisageChange,
    /// Refus, silence ou réponse trop tardive.
    SansPreuve,
}

impl Verdict {
    pub fn garde_la_coche(self) -> bool {
        matches!(self, Self::Confirmee | Self::SansPreuve)
    }
}

/// Une demande, jugée une seule fois.
#[derive(Debug)]
pub struct Defi {
    moi: [u8; 32],
    autre: [u8; 32],
    nonce: [u8; 32],
    emis: u64,
}

impl Defi {
    /// `maintenant` : horloge de mon téléphone (ms). `None` : pas d'aléa du système.
    pub fn neuf(moi: [u8; 32], autre: [u8; 32], maintenant: u64) -> Option<Self> {
        let mut nonce = [0; 32];
        getrandom::fill(&mut nonce).ok()?;
        Some(Self::avec_nonce(moi, autre, maintenant, nonce))
    }

    /// Reprendre une demande gardée.
    pub fn avec_nonce(moi: [u8; 32], autre: [u8; 32], emis: u64, nonce: [u8; 32]) -> Self {
        Self {
            moi,
            autre,
            nonce,
            emis,
        }
    }

    pub fn nonce(&self) -> &[u8; 32] {
        &self.nonce
    }

    pub fn juger(self, reconnue: &Reconnue, reponse: &Reponse, maintenant: u64) -> Verdict {
        let (telephone, par_telephone, par_visage) = match reponse {
            Reponse::Refus => return Verdict::SansPreuve,
            Reponse::Visage {
                telephone,
                par_telephone,
                par_visage,
            } => (telephone, par_telephone, Some(par_visage)),
            Reponse::VisageChange {
                telephone,
                par_telephone,
            } => (telephone, par_telephone, None),
        };
        let m = enonce(
            &self.nonce,
            &self.moi,
            &self.autre,
            telephone,
            par_visage.is_some(),
        );
        if !reconnue.meme_telephone(&self.autre, telephone)
            || !signe(&reconnue.telephone, &m, par_telephone)
        {
            return Verdict::AutreTelephone;
        }
        if !matches!((&reconnue.visage, par_visage), (Some(v), Some(s)) if signe(v, &m, s)) {
            return Verdict::VisageChange;
        }
        match maintenant.checked_sub(self.emis) {
            Some(d) if d <= DUREE_DEFI_MS => Verdict::Confirmee,
            _ => Verdict::SansPreuve,
        }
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

fn lire(cle: &ClePub) -> Option<VerifyingKey> {
    VerifyingKey::from_sec1_bytes(cle).ok()
}

fn signe(cle: &ClePub, message: &[u8], signature: &[u8]) -> bool {
    let (Some(c), Ok(s)) = (lire(cle), Signature::from_der(signature)) else {
        return false;
    };
    c.verify(message, &s).is_ok()
}
