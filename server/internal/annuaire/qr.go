package annuaire

import (
	"crypto/subtle"
	"sync"
	"time"
)

// QR affichés (D42-214) : l'appareil qui montre son QR en dépose le jeton, dérivé du secret que le
// QR porte. Un seul par boîte, le dernier affiché, pour ValiditeQR, en mémoire seulement : la photo
// d'un ancien QR n'ouvre rien, même à une app modifiée.
const ValiditeQR = 10 * time.Minute

// Invitation : ce qui donne le droit d'écrire à une boîte, le jeton de son QR ou, sans QR, le nom.
type Invitation struct {
	QR     *[32]byte
	Pseudo []byte
}

type qrActif struct {
	jeton [32]byte
	fin   time.Time
}

type qrs struct {
	mu     sync.Mutex
	actifs map[[16]byte]qrActif
	menage time.Time // dernier retrait des QR finis
}

// PoserQR : jeton du QR que l'appareil de la boîte affiche, à la place du précédent. Boîte
// inconnue : rien n'est gardé, même réponse. Refus : sb faux (ErrPreuve).
func (s *Service) PoserQR(boite [16]byte, sb, jeton [32]byte) error {
	if err := prouver(boite, sb); err != nil {
		return err
	}
	var connue bool
	if err := s.lecture.QueryRow(`SELECT EXISTS (SELECT 1 FROM annuaire WHERE boite=?)`, boite[:]).Scan(&connue); err != nil || !connue {
		return err
	}
	now := s.now()
	q := &s.qrs
	q.mu.Lock()
	defer q.mu.Unlock()
	if now.Sub(q.menage) >= ValiditeQR {
		for b, x := range q.actifs {
			if !now.Before(x.fin) {
				delete(q.actifs, b)
			}
		}
		q.menage = now
	}
	q.actifs[boite] = qrActif{jeton, now.Add(ValiditeQR)}
	return nil
}

func (q *qrs) vaut(boite [16]byte, jeton [32]byte, now time.Time) bool {
	q.mu.Lock()
	defer q.mu.Unlock()
	x, ok := q.actifs[boite]
	return ok && now.Before(x.fin) && subtle.ConstantTimeCompare(x.jeton[:], jeton[:]) == 1
}
