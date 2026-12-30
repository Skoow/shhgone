//! Secrets de 32 octets, chacun dans son type : le compilateur refuse de passer K_lien là où
//! K_mdp est attendue. Ni `Clone` ni `Copy` ;
//! mis à zéro à la destruction ; `Debug` n'affiche jamais les octets.
use crate::error::{Error, Result};
use core::fmt;
use zeroize::Zeroize;

macro_rules! secret32 {
    ($(#[$doc:meta])* $name:ident, $size_error:expr) => {
        $(#[$doc])*
        pub struct $name([u8; 32]);

        impl $name {
            pub const fn from_bytes(bytes: [u8; 32]) -> Self {
                Self(bytes)
            }

            /// Octets de taille libre (venus de l'hôte) : refus si ce ne sont pas 32 octets.
            pub fn from_slice(bytes: &[u8]) -> Result<Self> {
                <[u8; 32]>::try_from(bytes)
                    .map(Self)
                    .map_err(|_| $size_error)
            }

            pub const fn as_bytes(&self) -> &[u8; 32] {
                &self.0
            }
        }

        impl Drop for $name {
            fn drop(&mut self) {
                self.0.zeroize();
            }
        }

        impl fmt::Debug for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str(concat!(stringify!($name), "(…)"))
            }
        }
    };
}

secret32!(
    /// Clé du lien d'un groupe (code de groupe, `shhdrop-salon`) : ne quitte jamais l'appareil.
    KLien,
    Error::TailleInvalide
);
secret32!(
    /// Clé du mot de passe d'un groupe : ne quitte jamais l'appareil.
    KMdp,
    Error::TailleInvalide
);
secret32!(
    /// Graine de contenu R (32 octets aléatoires) : jamais envoyée en clair, seulement dans un
    /// message chiffré. Tirée par `envelope::new_seed`.
    Seed,
    Error::GraineInvalide
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn debug_sans_les_octets() {
        assert_eq!(format!("{:?}", KLien::from_bytes([7; 32])), "KLien(…)");
        assert_eq!(format!("{:?}", KMdp::from_bytes([7; 32])), "KMdp(…)");
        assert_eq!(format!("{:?}", Seed::from_bytes([7; 32])), "Seed(…)");
    }

    #[test]
    fn from_slice_exige_32_octets() {
        assert_eq!(KLien::from_slice(&[1; 32]).unwrap().as_bytes(), &[1; 32]);
        assert_eq!(Seed::from_slice(&[3; 32]).unwrap().as_bytes(), &[3; 32]);
        for n in [0, 31, 33] {
            let b = vec![1; n];
            assert_eq!(KLien::from_slice(&b).unwrap_err(), Error::TailleInvalide);
            assert_eq!(KMdp::from_slice(&b).unwrap_err(), Error::TailleInvalide);
            assert_eq!(Seed::from_slice(&b).unwrap_err(), Error::GraineInvalide);
        }
    }
}
