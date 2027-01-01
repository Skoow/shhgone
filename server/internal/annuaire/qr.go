package annuaire

import (
	"crypto/subtle"
	"slices"
	"sync"
	"time"
)

// QR affichés (D42-214) : l'appareil qui montre son QR en dépose le jeton, dérivé du secret que le
// QR porte. Il change chaque minute à l'écran (D42-264) : le dernier, et celui d'avant s'il n'a pas servi, pour
// ValiditeQR, en mémoire seulement : la photo d'un ancien QR n'ouvre rien, même à une app modifiée.
const ValiditeQR = 2 * time.Minute

// Invitation : ce qui donne le droit d'écrire à une boîte, le jeton de son QR, celui d'un lien ou, sans eux, le nom.
type Invitation struct {
	QR     *[32]byte
	Lien   *[32]byte
	Pseudo []byte
}

type qrActif struct {
	jeton [32]byte
	fin   time.Time
}

type qrs struct {
	mu     sync.Mutex
	actifs map[[16]byte][]qrActif // deux au plus, le dernier affiché à la fin
	menage time.Time              // dernier retrait des QR finis
}

// PoserQR : jeton du QR que l'appareil de la boîte affiche, à la place des précédents, sauf le dernier si garde. Boîte
// inconnue : rien n'est gardé, même réponse. Refus : sb faux (ErrPreuve) ; identité bloquée (ErrBloque).
func (s *Service) PoserQR(boite [16]byte, sb, jeton [32]byte, garde bool) error {
	if err := prouver(boite, sb); err != nil {
		return err
	}
	var connue bool
	if err := s.lecture.QueryRow(`SELECT EXISTS (SELECT 1 FROM annuaire WHERE boite=?)`, boite[:]).Scan(&connue); err != nil || !connue {
		return err
	}
	if err := s.boiteBloquee(s.lecture, boite); err != nil {
		return err
	}
	now := s.now()
	q := &s.qrs
	q.mu.Lock()
	defer q.mu.Unlock()
	if now.Sub(q.menage) >= ValiditeQR {
		for b, l := range q.actifs {
			if !now.Before(l[len(l)-1].fin) {
				delete(q.actifs, b)
			}
		}
		q.menage = now
	}
	l := []qrActif{{jeton, now.Add(ValiditeQR)}}
	if a := q.actifs[boite]; garde && len(a) > 0 {
		l = []qrActif{a[len(a)-1], l[0]}
	}
	q.actifs[boite] = l
	return nil
}

func (q *qrs) vaut(boite [16]byte, jeton [32]byte, now time.Time) bool {
	q.mu.Lock()
	defer q.mu.Unlock()
	return slices.ContainsFunc(q.actifs[boite], func(x qrActif) bool {
		return now.Before(x.fin) && subtle.ConstantTimeCompare(x.jeton[:], jeton[:]) == 1
	})
}
