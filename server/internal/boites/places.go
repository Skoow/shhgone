package boites

import (
	"crypto/sha256"
	"fmt"

	"github.com/skoow/shhdrop/server/internal/paris"
	"github.com/skoow/shhdrop/server/internal/store"
)

// Espace en ligne, le même pour tous (docs/conception/specs/2027-01-01-gros-fichiers-et-espace-design.md §3) : un jeton
// anonyme déposé par un lecteur dans une boîte y donne MorceauxCanal morceaux de place à ses fichiers. Un fichier effacé la rend aussitôt,
// dans cette boîte seulement.

const (
	// JoursEspace : jours pendant lesquels un jeton, et la place qu'il donne, valent, celui de sa clé compris.
	JoursEspace = 7
	// JetonsMax : jetons d'une création de fichier au plus, ce que demande le plus gros.
	JetonsMax = (MorceauxMax + MorceauxCanal - 1) / MorceauxCanal
)

// schemaPlaces : un jeton dépensé par ligne. Elle reste jusqu'à l'échéance du jeton, même la boîte effacée : il ne sert pas deux fois.
const schemaPlaces = `
CREATE TABLE places(
  h BLOB PRIMARY KEY CHECK(typeof(h)='blob' AND length(h)=32),
  boite BLOB REFERENCES boites(boite) ON DELETE SET NULL,
  l BLOB NOT NULL CHECK(typeof(l)='blob' AND length(l)=32),
  jour INTEGER NOT NULL CHECK(typeof(jour)='integer' AND jour >= 0 AND jour % 86400 = 0)) WITHOUT ROWID;
CREATE INDEX places_boite ON places(boite, l);
CREATE INDEX places_jour ON places(jour);`

// EspaceManque : rien n'est créé, il faut ce nombre de jetons d'espace de plus.
type EspaceManque int

func (n EspaceManque) Error() string {
	return fmt.Sprintf("boites: %d jetons d'espace manquent", int(n))
}

// Espace : jour de la clé d'un jeton d'espace, ou ErrJeton (annuaire.Service.VerifierEspace).
type Espace func(jeton []byte) (jour int64, err error)

type jetonEspace struct {
	h    [32]byte
	jour int64
}

// verifierEspace : hors de toute transaction, chaque signature prend près de 0,1 ms.
func (s *Service) verifierEspace(jetons [][]byte) ([]jetonEspace, error) {
	out := make([]jetonEspace, len(jetons))
	for i, j := range jetons {
		jour, err := s.fic.espace(j)
		if err != nil {
			return nil, err
		}
		out[i] = jetonEspace{sha256.Sum256(j), jour}
	}
	return out, nil
}

// premierJour : plus ancien jour dont les jetons valent encore.
func (s *Service) premierJour() int64 { return paris.Etiquette(s.now()) - (JoursEspace-1)*jourS }

// placer : dépose les jetons pour l, puis vérifie que sa place dans la boîte contient ses fichiers et morceaux de plus. Un jeton
// déjà déposé là par lui compte une fois ; ailleurs, ErrJeton.
func (s *Service) placer(tx *store.Tx, boite [16]byte, l [32]byte, jetons []jetonEspace, morceaux int) error {
	for _, j := range jetons {
		if _, err := tx.Exec(`INSERT OR IGNORE INTO places(h, boite, l, jour) VALUES(?,?,?,?)`, j.h[:], boite[:], l[:], j.jour); err != nil {
			return err
		}
		var sien bool
		if err := tx.QueryRow(`SELECT coalesce(boite=? AND l=?, 0) FROM places WHERE h=?`, boite[:], l[:], j.h[:]).Scan(&sien); err != nil {
			return err
		}
		if !sien {
			return ErrJeton
		}
	}
	var places, pris int
	if err := tx.QueryRow(`SELECT (SELECT count(*) FROM places WHERE boite=?1 AND l=?2 AND jour>=?3),
		(SELECT coalesce(sum(morceaux), 0) FROM fichiers WHERE boite=?1 AND auteur=?2)`, boite[:], l[:], s.premierJour()).Scan(&places, &pris); err != nil {
		return err
	}
	if n := (pris+morceaux+MorceauxCanal-1)/MorceauxCanal - places; n > 0 {
		return EspaceManque(min(n, JetonsMax))
	}
	return nil
}
