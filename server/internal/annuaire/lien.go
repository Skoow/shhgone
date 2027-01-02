package annuaire

import (
	"crypto/sha256"
	"database/sql"
	"errors"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Lien d'invitation (D42-264, D42-282) : 16 octets après le « # », que le serveur ne voit jamais. Il en garde l'empreinte
// d'un jeton dérivé et un bloc scellé, rendus une fois, à la première personne, pendant 24 h arrondies à l'heure suivante
// pour ne pas écrire l'instant de la pose.
const (
	LiensParBoite = 10
	TailleBloc    = compte.TailleBlocLien
	validiteLienS = 24 * 3600
)

const sqlLiensEchus = `DELETE FROM annuaire_liens WHERE fin <= ?`

// PoserLien : au-delà de LiensParBoite, le plus ancien s'efface. Boîte inconnue, ou jeton déjà posé : rien ne change,
// même réponse. Refus : sb faux (ErrPreuve) ; identité bloquée (ErrBloque).
func (s *Service) PoserLien(boite [16]byte, sb, jeton [32]byte, bloc [TailleBloc]byte) error {
	if err := prouver(boite, sb); err != nil {
		return err
	}
	e := sha256.Sum256(jeton[:])
	fin := (s.now().Unix() + validiteLienS + 3599) / 3600 * 3600
	return s.tx(func(tx *sql.Tx) error {
		if err := s.boiteBloquee(tx, boite); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT OR IGNORE INTO annuaire_liens(boite, e, bloc, fin) SELECT boite, ?, ?, ? FROM annuaire WHERE boite=?`,
			e[:], bloc[:], fin, boite[:]); err != nil {
			return err
		}
		_, err := tx.Exec(`DELETE FROM annuaire_liens WHERE e IN
			(SELECT e FROM annuaire_liens WHERE boite=?1 ORDER BY e=?2 DESC, fin DESC LIMIT -1 OFFSET ?3)`, boite[:], e[:], LiensParBoite)
		return err
	})
}

// EtatLien : fin (secondes) du dernier lien encore valable ; 0 : aucun, ou boîte inconnue. couper : ils s'effacent tous
// d'abord. Refus : sb faux (ErrPreuve).
func (s *Service) EtatLien(boite [16]byte, sb [32]byte, couper bool) (fin int64, err error) {
	if err := prouver(boite, sb); err != nil {
		return 0, err
	}
	if couper {
		_, err = s.db.Exec(`DELETE FROM annuaire_liens WHERE boite=?`, boite[:])
		return 0, err
	}
	err = s.lecture.QueryRow(`SELECT coalesce(max(fin), 0) FROM annuaire_liens WHERE boite=? AND fin>?`, boite[:], s.now().Unix()).Scan(&fin)
	return fin, err
}

// OuvrirLien : la fiche de son auteur, comme CleParBoite, avec le bloc scellé ; le lien s'efface dans la même
// transaction. Nil : déjà ouvert, échu, ou auteur sans clé.
func (s *Service) OuvrirLien(lien [32]byte, jeton []byte) (*Fiche, error) {
	e := sha256.Sum256(lien[:])
	var bloc []byte
	f, err := s.donnerCle(jeton, nil, func(tx *sql.Tx) ([]byte, error) {
		var boite []byte
		err := tx.QueryRow(`DELETE FROM annuaire_liens WHERE e=? AND fin>? RETURNING boite, bloc`, e[:], s.now().Unix()).Scan(&boite, &bloc)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return boite, err
	})
	if f != nil {
		f.Bloc = bloc
	}
	return f, err
}
