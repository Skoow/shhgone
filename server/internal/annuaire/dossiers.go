package annuaire

import (
	"bytes"
	"crypto/rand"
	"database/sql"
	"errors"
	"slices"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/lecture"
)

// « Nous contacter » (conception docs/conception/specs/2027-01-02-nous-contacter-design.md) : un dossier par compte, un
// message par réponse. Le serveur garde des textes scellés qu'il n'ouvre pas.

const (
	// dossiersMax : dossiers sans réponse au plus, en tout.
	dossiersMax = 5000
	// gardeDossier, attenteDossier : jours avant l'effacement, répondu ou fermé, puis resté sans réponse.
	gardeDossier   = 90
	attenteDossier = 180
	// reponsesMax : réponses rendues à l'app, les dernières.
	reponsesMax = 10
)

// États d'un dossier.
const (
	DossierAttend = iota
	DossierRepondu
	DossierFerme
)

var (
	// ErrAttend : le message d'avant n'a pas encore sa réponse.
	ErrAttend = errors.New("attend")
	// ErrDossiersPleins : trop de dossiers en attente.
	ErrDossiersPleins = errors.New("dossiers pleins")
	errRejoue         = errors.New("déjà reçu")
)

// Dossier : ce que la personne lit du sien. Jour : dernier mouvement, en secondes.
type Dossier struct {
	Numero   [5]byte
	Etat     int
	Jour     int64
	Reponses []Reponse
}

// Reponse : scellée vers la personne.
type Reponse struct {
	Jour   int64
	Scelle []byte
}

// LireDossier : celui du compte de la session c ; nil : aucun.
func (s *Service) LireDossier(c compte.Courante) (*Dossier, error) {
	var d Dossier
	var n []byte
	err := s.lecture.QueryRow(`SELECT numero, etat, jour FROM dossiers WHERE h=?`, c.H[:]).Scan(&n, &d.Etat, &d.Jour)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	d.Numero = [5]byte(n)
	err = lignes(s.lecture, func(r *sql.Rows) error {
		var x Reponse
		err := r.Scan(&x.Jour, &x.Scelle)
		d.Reponses = append(d.Reponses, x)
		return err
	}, `SELECT jour, scelle FROM messages_dossier WHERE h=? AND copie IS NOT NULL ORDER BY n DESC LIMIT ?`, c.H[:], reponsesMax)
	slices.Reverse(d.Reponses)
	return &d, err
}

// avecCapture : f dans une transaction, avec le numéro de la capture voulue (zéro : plus de place), puis sa place. Les
// captures laissent la moitié de la place aux signalements.
func (s *Service) avecCapture(voulue bool, f func(tx *sql.Tx, p [16]byte) error) (p [16]byte, err error) {
	if voulue {
		s.pho.mu.Lock()
		defer s.pho.mu.Unlock()
		if p, err = s.numeroPhotos(1, s.pho.max/2); err != nil {
			return p, err
		}
	}
	if err := s.tx(func(tx *sql.Tx) error { return f(tx, p) }); err != nil || p == [16]byte{} {
		return [16]byte{}, err
	}
	if ok, err := s.reserverPhotos(p, 1); !ok {
		return [16]byte{}, err
	}
	return p, nil
}

// EcrireDossier : message scellé du compte de la session c. Aucun dossier, ou fermé : un neuf, et l'ancien s'efface.
// Le même message rejoué : même réponse. envoi : numéro de la capture à envoyer ; zéro : pas voulue, ou plus de place.
// Refus : ErrRequete ; ErrAttend ; ErrDossiersPleins ; compte.ErrSession.
func (s *Service) EcrireDossier(c compte.Courante, scelle []byte, capture bool) (numero [5]byte, envoi [16]byte, err error) {
	if len(scelle) != compte.TailleTexte {
		return numero, envoi, ErrRequete
	}
	var deja []byte
	envoi, err = s.avecCapture(capture, func(tx *sql.Tx, p [16]byte) error {
		if err := compte.SessionOuverte(tx, c); err != nil {
			return err
		}
		var n []byte
		etat := DossierFerme
		err := tx.QueryRow(`SELECT numero, etat FROM dossiers WHERE h=?`, c.H[:]).Scan(&n, &etat)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if etat == DossierAttend {
			var dernier []byte
			if err := tx.QueryRow(`SELECT scelle, p FROM messages_dossier LEFT JOIN captures ON message=n WHERE h=? ORDER BY n DESC LIMIT 1`,
				c.H[:]).Scan(&dernier, &deja); err != nil {
				return err
			}
			if bytes.Equal(dernier, scelle) {
				numero = [5]byte(n)
				return errRejoue
			}
			return ErrAttend
		}
		var attendent int
		if err := tx.QueryRow(`SELECT count(*) FROM dossiers WHERE etat=0`).Scan(&attendent); err != nil {
			return err
		}
		if attendent >= dossiersMax {
			return ErrDossiersPleins
		}
		jour := int64(s.jour()) * jourS
		if etat == DossierRepondu {
			numero = [5]byte(n)
			_, err = tx.Exec(`UPDATE dossiers SET etat=0, jour=? WHERE h=?`, jour, c.H[:])
		} else {
			if _, err := tx.Exec(`DELETE FROM dossiers WHERE h=?`, c.H[:]); err != nil {
				return err
			}
			rand.Read(numero[:])
			_, err = tx.Exec(`INSERT INTO dossiers(h, numero, jour) VALUES(?,?,?)`, c.H[:], numero[:], jour)
		}
		if err != nil {
			return err
		}
		r, err := tx.Exec(`INSERT INTO messages_dossier(h, jour, scelle) VALUES(?,?,?)`, c.H[:], jour, scelle)
		if err != nil || p == [16]byte{} {
			return err
		}
		m, err := r.LastInsertId()
		if err != nil {
			return err
		}
		_, err = tx.Exec(`INSERT INTO captures(p, jour, message) VALUES(?,?,?)`, p[:], jour, m)
		return err
	})
	if errors.Is(err, errRejoue) {
		err = nil
		copy(envoi[:], deja)
	}
	return numero, envoi, err
}

// purgerDossiers : durées de garde ; messages, réponses et captures partent avec le dossier.
func (s *Service) purgerDossiers() error {
	auj := int64(s.jour())
	_, err := s.db.Exec(`DELETE FROM dossiers WHERE jour <= iif(etat=0, ?, ?)`, (auj-attenteDossier)*jourS, (auj-gardeDossier)*jourS)
	return err
}

// ----- Pour le propriétaire (tableau de bord) -----

// DossierVu : une ligne de la file. Jamais de quel compte.
type DossierVu struct {
	Numero string `json:"numero"`
	Etat   int    `json:"etat"`
	Jour   int64  `json:"jour"`
}

// Dossiers : les PersonnesMax premiers, sans réponse d'abord, du plus ancien au plus récent ; total : sans réponse.
func (s *Service) Dossiers() (l []DossierVu, total int, err error) {
	l = []DossierVu{}
	if err := s.lecture.QueryRow(`SELECT count(*) FROM dossiers WHERE etat=0`).Scan(&total); err != nil {
		return nil, 0, err
	}
	err = lignes(s.lecture, func(r *sql.Rows) error {
		var x DossierVu
		var n []byte
		if err := r.Scan(&n, &x.Etat, &x.Jour); err != nil {
			return err
		}
		x.Numero = lecture.EcrireNumero([5]byte(n))
		l = append(l, x)
		return nil
	}, `SELECT numero, etat, jour FROM dossiers ORDER BY etat, jour, numero LIMIT ?`, PersonnesMax)
	return l, total, err
}

// Correspondance : le dossier numero, pour le programme du propriétaire ; de chaque réponse, sa copie. Refus :
// compte.ErrEtape (inconnu).
func (s *Service) Correspondance(numero [5]byte) (c lecture.Correspondance, err error) {
	c.Version = lecture.VersionDossier
	err = lignes(s.lecture, func(r *sql.Rows) error {
		var m lecture.MessageDossier
		var jour int64
		err := r.Scan(&m.Nous, &jour, &m.Scelle, &m.Capture, &m.Recue)
		m.Jour = uint32(jour / jourS)
		c.Messages = append(c.Messages, m)
		return err
	}, `SELECT copie IS NOT NULL, m.jour, coalesce(copie, scelle), p, coalesce(recue, 0) FROM dossiers d JOIN messages_dossier m USING(h)
		LEFT JOIN captures ON message=m.n WHERE d.numero=? ORDER BY m.n`, numero[:])
	if err == nil && len(c.Messages) == 0 {
		err = compte.ErrEtape
	}
	return c, err
}

// RepondreDossier : réponse scellée vers la personne, sa copie vers le propriétaire ; fermer : le prochain message
// ouvrira un autre dossier. Refus : ErrRequete ; compte.ErrEtape (inconnu, ou sans message à répondre).
func (s *Service) RepondreDossier(numero [5]byte, scelle, copie []byte, fermer bool) error {
	if len(scelle) != compte.TailleReponse || len(copie) != compte.TailleReponse {
		return ErrRequete
	}
	etat := DossierRepondu
	if fermer {
		etat = DossierFerme
	}
	return s.tx(func(tx *sql.Tx) error {
		jour := int64(s.jour()) * jourS
		if err := changer(tx, `UPDATE dossiers SET etat=?, jour=? WHERE numero=? AND etat=0`, etat, jour, numero[:]); err != nil {
			return err
		}
		_, err := tx.Exec(`INSERT INTO messages_dossier(h, jour, scelle, copie) SELECT h, ?, ?, ? FROM dossiers WHERE numero=?`, jour, scelle, copie, numero[:])
		return err
	})
}

// FermerDossier : sans réponse de plus. Refus : compte.ErrEtape (inconnu, ou déjà fermé).
func (s *Service) FermerDossier(numero [5]byte) error {
	return s.tx(func(tx *sql.Tx) error {
		return changer(tx, `UPDATE dossiers SET etat=2, jour=? WHERE numero=? AND etat<>2`, int64(s.jour())*jourS, numero[:])
	})
}

// changer : q change une ligne ; aucune : compte.ErrEtape.
func changer(tx *sql.Tx, q string, args ...any) error {
	r, err := tx.Exec(q, args...)
	if err != nil {
		return err
	}
	if n, err := r.RowsAffected(); err != nil || n == 0 {
		return errors.Join(err, compte.ErrEtape)
	}
	return nil
}
