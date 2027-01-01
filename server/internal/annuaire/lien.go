package annuaire

import (
	"crypto/sha256"
	"database/sql"
)

// Lien d'invitation (D42-264) : un secret sur l'appareil, son jeton ici (l'empreinte seulement). Il ouvre la boîte une
// fois, à la première personne, pendant 24 h, arrondies à l'heure suivante pour ne pas écrire l'instant de la pose.
const (
	LiensParBoite = 10
	validiteLienS = 24 * 3600
)

const sqlLiensEchus = `DELETE FROM annuaire_liens WHERE fin <= ?`

// PoserLien : au-delà de LiensParBoite, le plus ancien s'efface. Boîte inconnue : rien n'est gardé, même réponse.
// Refus : sb faux (ErrPreuve) ; identité bloquée (ErrBloque).
func (s *Service) PoserLien(boite [16]byte, sb, jeton [32]byte) error {
	if err := prouver(boite, sb); err != nil {
		return err
	}
	e := sha256.Sum256(jeton[:])
	fin := (s.now().Unix() + validiteLienS + 3599) / 3600 * 3600
	return s.tx(func(tx *sql.Tx) error {
		if err := s.boiteBloquee(tx, boite); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT OR IGNORE INTO annuaire_liens(boite, e, fin) SELECT boite, ?, ? FROM annuaire WHERE boite=?`,
			e[:], fin, boite[:]); err != nil {
			return err
		}
		_, err := tx.Exec(`DELETE FROM annuaire_liens WHERE boite=?1 AND e IN
			(SELECT e FROM annuaire_liens WHERE boite=?1 ORDER BY e=?2 DESC, fin DESC LIMIT -1 OFFSET ?3)`, boite[:], e[:], LiensParBoite)
		return err
	})
}

// ouvrirLienTx : efface le lien et dit s'il valait encore.
func (s *Service) ouvrirLienTx(tx *sql.Tx, boite [16]byte, jeton [32]byte) (bool, error) {
	e := sha256.Sum256(jeton[:])
	r, err := tx.Exec(`DELETE FROM annuaire_liens WHERE boite=? AND e=? AND fin>?`, boite[:], e[:], s.now().Unix())
	if err != nil {
		return false, err
	}
	n, err := r.RowsAffected()
	return n == 1, err
}
