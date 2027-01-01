//! Moment public (conception `docs/conception/specs/2026-12-31-moments-publics-design.md`). Le serveur ne garde que
//! l'énoncé signé et le fichier chiffré ; vecteurs communs `engine/vectors/moment-public-v1.json`, ouverts par
//! `server/internal/lecture`.
use shhdrop_core::kdf::hkdf;
use zeroize::Zeroizing;

/// Graine du fichier d'un Moment : qui connaît l'auteur (`ik`) et le numéro (`m`) la retrouve.
pub fn graine_moment(ik: &[u8; 32], m: &[u8; 16]) -> Zeroizing<[u8; 32]> {
    hkdf(&[&ik[..], m].concat(), "shhgone/v1/moment-cle")
}

#[cfg(test)]
mod tests {
    #[test]
    fn vecteurs() {
        let f = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../vectors/moment-public-v1.json"
        );
        let v: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(f).unwrap()).unwrap();
        let ik = std::array::from_fn(|i| i as u8);
        let g = super::graine_moment(&ik, &std::array::from_fn(|i| 200 + i as u8));
        let hex: String = g.iter().map(|o| format!("{o:02x}")).collect();
        assert_eq!(v["graine"], hex);
    }
}
