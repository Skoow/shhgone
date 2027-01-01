package boites

import (
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"

	"github.com/skoow/shhdrop/server/internal/paris"
	"github.com/skoow/shhdrop/server/internal/store"
)

// Espace en ligne, le même pour tous (docs/conception/specs/2027-01-01-gros-fichiers-et-espace-design.md §3) : un jeton
// anonyme déposé par un lecteur dans une boîte y donne MorceauxCanal morceaux de place à ses fichiers. Un fichier
// effacé la rend aussitôt, dans cette boîte ; rendue (RendrePlaces), elle sert ailleurs.

const (
	// JoursEspace : jours pendant lesquels un jeton, et la place qu'il donne, valent, celui de sa clé compris.
	JoursEspace = 7
	// JetonsMax : jetons d'une création de fichier au plus, ce que demande le plus gros.
	JetonsMax = (MorceauxMax + MorceauxCanal - 1) / MorceauxCanal
)

// schemaPlaces : un jeton dépensé par ligne. Elle reste jusqu'à l'échéance du jeton, même la boîte effacée : il ne sert
// pas deux fois.
const schemaPlaces = `
CREATE TABLE places(
  h BLOB PRIMARY KEY CHECK(typeof(h)='blob' AND length(h)=32),
  boite BLOB REFERENCES boites(boite) ON DELETE SET NULL,
  l BLOB NOT NULL CHECK(typeof(l)='blob' AND length(l)=32),
  jour INTEGER NOT NULL CHECK(typeof(jour)='integer' AND jour >= 0 AND jour % 86400 = 0)) WITHOUT ROWID;
CREATE INDEX places_boite ON places(boite, l);
CREATE INDEX places_jour ON places(jour);`

// schemaRendus : rendu : empreinte de la demande en blanc signée à la place de ce jeton ; la ligne ne donne plus de
// place.
const schemaRendus = `
ALTER TABLE places ADD COLUMN rendu BLOB CHECK(rendu IS NULL OR (typeof(rendu)='blob' AND length(rendu)=32));`

// schemaPlacesMoments : une place des Moments publics n'a pas de boîte ; l y est l'empreinte de l'auteur (moments).
// places_moments : morceaux qu'occupe chacun des siens.
const schemaPlacesMoments = `
ALTER TABLE places ADD COLUMN moments INTEGER NOT NULL DEFAULT 0 CHECK(moments IN (0, 1));
CREATE TABLE places_moments(
  m BLOB PRIMARY KEY CHECK(typeof(m)='blob' AND length(m)=16),
  l BLOB NOT NULL CHECK(typeof(l)='blob' AND length(l)=32),
  morceaux INTEGER NOT NULL CHECK(typeof(morceaux)='integer' AND morceaux >= 1)) WITHOUT ROWID;
CREATE INDEX places_moments_l ON places_moments(l);`

// EspaceManque : rien n'est créé, il faut ce nombre de jetons d'espace de plus.
type EspaceManque int

func (n EspaceManque) Error() string {
	return fmt.Sprintf("boites: %d jetons d'espace manquent", int(n))
}

// Espace : jour de la clé d'un jeton d'espace, ou ErrJeton (annuaire.Service.VerifierEspace).
type Espace func(jeton []byte) (jour int64, err error)

// JetonEspace : jeton vérifié, son empreinte et le jour de sa clé.
type JetonEspace struct {
	H    [32]byte
	Jour int64
}

// titulaire : à qui une place sert : un lecteur dans une boîte, ou l'auteur de Moments publics (boite nil).
type titulaire struct {
	boite, l []byte
	moments  bool
}

// verifierEspace : hors de toute transaction, chaque signature prend près de 0,1 ms.
func (s *Service) verifierEspace(jetons [][]byte) ([]JetonEspace, error) {
	out := make([]JetonEspace, len(jetons))
	for i, j := range jetons {
		jour, err := s.fic.espace(j)
		if err != nil {
			return nil, err
		}
		out[i] = JetonEspace{sha256.Sum256(j), jour}
	}
	return out, nil
}

// premierJour : plus ancien jour dont les jetons valent encore.
func (s *Service) premierJour() int64 { return paris.Etiquette(s.now()) - (JoursEspace-1)*jourS }

// placer : dépose les jetons pour t, puis vérifie que sa place contient ce qu'il garde et morceaux de plus. Un jeton déjà
// déposé là compte une fois ; ailleurs, ErrJeton.
func (s *Service) placer(tx *store.Tx, t titulaire, jetons []JetonEspace, morceaux int) error {
	for _, j := range jetons {
		if _, err := tx.Exec(`INSERT OR IGNORE INTO places(h, boite, l, jour, moments) VALUES(?,?,?,?,?)`, j.H[:], t.boite, t.l, j.Jour, t.moments); err != nil {
			return err
		}
		var sien bool
		if err := tx.QueryRow(`SELECT boite IS ? AND l=? AND moments=? AND rendu IS NULL FROM places WHERE h=?`, t.boite, t.l, t.moments, j.H[:]).Scan(&sien); err != nil {
			return err
		}
		if !sien {
			return ErrJeton
		}
	}
	places, pris, err := s.places(tx, t)
	if err != nil {
		return err
	}
	if n := (pris+morceaux+MorceauxCanal-1)/MorceauxCanal - places; n > 0 {
		return EspaceManque(min(n, JetonsMax))
	}
	return nil
}

// Rendu : empreintes d'un jeton dont la place est rendue et de la demande en blanc du jeton neuf.
type Rendu struct{ Jeton, Demande [32]byte }

// SortPlace : ce que devient un jeton présenté à RendrePlaces.
type SortPlace byte

const (
	PlacePrise  SortPlace = iota // un fichier gardé l'occupe
	PlaceRendue                  // la demande peut être signée ; rejouée telle quelle, encore
	JetonNeuf                    // jamais déposé : il sert encore
	JetonPerdu                   // déjà rendu contre une autre demande
)

// RendrePlaces : rend la place de chaque jeton que les fichiers gardés de son lecteur, dans sa boîte, ne demandent
// plus. Qui connaît le jeton peut la rendre : ni boîte ni lecteur à nommer.
func (s *Service) RendrePlaces(l []Rendu) ([]SortPlace, error) {
	out := make([]SortPlace, len(l))
	libres := map[string]int{} // par titulaire
	err := s.tx(func(tx *store.Tx) error {
		for i, r := range l {
			var t titulaire
			var rendu []byte
			err := tx.QueryRow(`SELECT boite, l, moments, rendu FROM places WHERE h=?`, r.Jeton[:]).Scan(&t.boite, &t.l, &t.moments, &rendu)
			switch {
			case errors.Is(err, sql.ErrNoRows):
				out[i] = JetonNeuf
				continue
			case err != nil:
				return err
			case rendu != nil:
				out[i] = JetonPerdu
				if [32]byte(rendu) == r.Demande {
					out[i] = PlaceRendue
				}
				continue
			}
			if t.boite != nil || t.moments {
				cle := string(t.boite) + string(t.l)
				if _, vu := libres[cle]; !vu {
					places, pris, err := s.places(tx, t)
					if err != nil {
						return err
					}
					libres[cle] = places*MorceauxCanal - pris
				}
				if libres[cle] < MorceauxCanal {
					continue
				}
				libres[cle] -= MorceauxCanal
			}
			if _, err := tx.Exec(`UPDATE places SET rendu=? WHERE h=?`, r.Demande[:], r.Jeton[:]); err != nil {
				return err
			}
			out[i] = PlaceRendue
		}
		return nil
	})
	return out, err
}

// places : jetons qui donnent de la place à t, et morceaux qu'il garde.
func (s *Service) places(tx *store.Tx, t titulaire) (jetons, pris int, err error) {
	garde := `SELECT coalesce(sum(morceaux), 0) FROM fichiers WHERE boite=?1 AND auteur=?2`
	if t.moments {
		garde = `SELECT coalesce(sum(morceaux), 0) FROM places_moments WHERE l=?2`
	}
	err = tx.QueryRow(`SELECT (SELECT count(*) FROM places WHERE boite IS ?1 AND l=?2 AND moments=?3 AND jour>=?4 AND rendu IS NULL), (`+garde+`)`,
		t.boite, t.l, t.moments, s.premierJour()).Scan(&jetons, &pris)
	return jetons, pris, err
}

func moments(ik [32]byte) titulaire {
	l := sha256.Sum256(append([]byte("shhgone/v1/places/moments"), ik[:]...))
	return titulaire{l: l[:], moments: true}
}

// PlacerMoment : réserve la place du Moment public m de l'identité ik, avec ces jetons ; déjà réservée : rien. Refus :
// EspaceManque ; ErrJeton ; ErrRequete (numéro pris).
func (s *Service) PlacerMoment(ik [32]byte, m [16]byte, morceaux int, jetons []JetonEspace) error {
	t := moments(ik)
	return s.tx(func(tx *store.Tx) error {
		var deja bool
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM places_moments WHERE m=? AND l=? AND morceaux=?)`, m[:], t.l, morceaux).Scan(&deja); err != nil || deja {
			return err
		}
		if err := s.placer(tx, t, jetons, morceaux); err != nil {
			return err
		}
		r, err := tx.Exec(`INSERT OR IGNORE INTO places_moments(m, l, morceaux) VALUES(?,?,?)`, m[:], t.l, morceaux)
		return touche(r, err, ErrRequete)
	})
}

// LibererMoments : rend la place de chaque Moment que vivant ne connaît plus.
func (s *Service) LibererMoments(vivant func(m [16]byte) bool) error {
	rows, err := s.lecture.Query(`SELECT m FROM places_moments`)
	if err != nil {
		return err
	}
	var finis [][]byte
	for rows.Next() {
		var m []byte
		if err := rows.Scan(&m); err != nil {
			rows.Close()
			return err
		}
		if !vivant([16]byte(m)) {
			finis = append(finis, m)
		}
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil || len(finis) == 0 {
		return err
	}
	return s.tx(func(tx *store.Tx) error {
		for _, m := range finis {
			if _, err := tx.Exec(`DELETE FROM places_moments WHERE m=?`, m); err != nil {
				return err
			}
		}
		return nil
	})
}
