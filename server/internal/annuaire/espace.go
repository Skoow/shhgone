package annuaire

import (
	"bytes"
	"context"
	"crypto/rsa"
	"crypto/sha256"
	"errors"

	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/paris"
	"github.com/skoow/shhdrop/server/internal/privacypass"
)

// Jetons d'espace (conception docs/conception/specs/2027-01-01-gros-fichiers-et-espace-design.md §3) : chacun donne de
// la place à des fichiers dans une conversation (boites/places.go). Une clé par jour, qui signe et vaut
// boites.JoursEspace jours.

const (
	// LotEspace : jetons d'un jour, toujours tous ensemble : leur nombre ne dit rien des envois. Sept jours : 98
	// jetons, 5 Go.
	LotEspace = 14

	sorteEspace Sorte = 6
)

// Places : places données par les jetons d'espace (boites.Service).
type Places interface {
	RendrePlaces([]boites.Rendu) ([]boites.SortPlace, error)
	PlacerMoment(ik [32]byte, m [16]byte, morceaux int, jetons []boites.JetonEspace) error
	LibererMoments(vivant func(m [16]byte) bool) error
}

// ClesEspace : clés publiques signées des jours dont les jetons valent encore, par jour croissant ; fichiers fermés :
// aucune. Celle du lendemain est tirée d'avance.
func (s *Service) ClesEspace(ctx context.Context) ([]CleDuJour, error) {
	if s.places == nil {
		return nil, nil
	}
	var out []CleDuJour
	auj := paris.Etiquette(s.now())
	for jour := premierEspace(auj); jour <= auj+jourS; jour += jourS {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		c, err := s.jetons.cle(jour, sorteEspace, true)
		if err != nil {
			return nil, err
		}
		if jour <= auj {
			out = append(out, CleDuJour{c.jour, sorteEspace, c.SPKI, c.sig})
		}
	}
	return out, nil
}

func premierEspace(auj int64) int64 { return auj - (boites.JoursEspace-1)*jourS }

// EmettreEspace : signe en aveugle les LotEspace demandes du jour donné pour le compte de la session c ;
// limits.LotsEspace fois par jour, les jours passés avant les suivants. Refus : ceux d'EmettrePasses ; ErrRequete si
// les fichiers sont fermés ou le jour échu ou à venir.
func (s *Service) EmettreEspace(ctx context.Context, c compte.Courante, jour int64, reqs [][]byte) ([][]byte, error) {
	auj := paris.Etiquette(s.now())
	if s.places == nil || jour%jourS != 0 || jour < premierEspace(auj) || jour > auj || len(reqs) != LotEspace {
		return nil, ErrRequete
	}
	cle, err := s.jetons.cle(jour, sorteEspace, true)
	if err != nil {
		return nil, err
	}
	for _, r := range reqs {
		if !cle.RequeteValide(r) {
			return nil, ErrRequete
		}
	}
	rendre, err := s.jetons.espace.Prendre(ctx, c.H)
	if err != nil {
		return nil, err
	}
	defer rendre()
	if err := compte.SessionOuverte(s.lecture, c); err != nil {
		return nil, err
	}
	if !s.lim.AllowEspace(c.H, jour/jourS) {
		return nil, compte.ErrLimit{Retry: s.lim.JourRetry()}
	}
	return cle.Signer(reqs)
}

// jetonsEspace : jetons vérifiés. Refus : ErrJeton ; ErrRequete (plus de boites.JetonsMax).
func (s *Service) jetonsEspace(l [][]byte) ([]boites.JetonEspace, error) {
	if len(l) > boites.JetonsMax {
		return nil, ErrRequete
	}
	out := make([]boites.JetonEspace, len(l))
	for i, j := range l {
		jour, err := s.VerifierEspace(j)
		if err != nil {
			return nil, err
		}
		out[i] = boites.JetonEspace{H: sha256.Sum256(j), Jour: jour}
	}
	return out, nil
}

// VerifierEspace : jour de la clé de ce jeton (boites.Espace) ; ErrJeton : faux ou échu.
func (s *Service) VerifierEspace(jeton []byte) (jour int64, err error) {
	auj := paris.Etiquette(s.now())
	err = privacypass.VerifierJeton(s.jetons.emetteur, jeton, func(kid []byte) (*rsa.PublicKey, error) {
		for j := auj; j >= premierEspace(auj); j -= jourS {
			c, err := s.jetons.cle(j, sorteEspace, false)
			if err != nil {
				return nil, err
			}
			if c.SK != nil && bytes.Equal(c.Kid[:], kid) {
				jour = j
				return &c.SK.PublicKey, nil
			}
		}
		return nil, nil
	})
	return jour, err
}

// RenduEspace : sort d'un jeton d'espace présenté ; Signature : celle du jeton neuf, du même jour, pour
// boites.PlaceRendue.
type RenduEspace struct {
	Sort      boites.SortPlace
	Signature []byte
}

// RendreEspace : échange des jetons d'espace dont la place est libre contre des neufs, sans session : chaque demande en
// blanc est signée sous la clé du jour de son jeton, qui ne vaut donc pas plus longtemps. Un jeton faux ou échu est
// boites.JetonPerdu. ErrRequete : fichiers fermés, 0 ou plus de boites.JetonsMax jetons, demande mal faite ;
// privacypass.ErrOccupe : rien n'est changé.
func (s *Service) RendreEspace(ctx context.Context, jetons, demandes [][]byte) ([]RenduEspace, error) {
	if s.places == nil || len(jetons) < 1 || len(jetons) > boites.JetonsMax || len(demandes) != len(jetons) {
		return nil, ErrRequete
	}
	out := make([]RenduEspace, len(jetons))
	var (
		vrais  []int
		rendus []boites.Rendu
		cles   []cleJeton
	)
	for i, j := range jetons {
		out[i].Sort = boites.JetonPerdu
		jour, err := s.VerifierEspace(j)
		if errors.Is(err, ErrJeton) {
			continue
		}
		if err != nil {
			return nil, err
		}
		cle, err := s.jetons.cle(jour, sorteEspace, false)
		if err != nil {
			return nil, err
		}
		if !cle.RequeteValide(demandes[i]) {
			return nil, ErrRequete
		}
		vrais, cles = append(vrais, i), append(cles, cle)
		rendus = append(rendus, boites.Rendu{Jeton: sha256.Sum256(j), Demande: sha256.Sum256(demandes[i])})
	}
	if len(vrais) == 0 {
		return out, nil
	}
	// Avant l'écriture : une place rendue est toujours signée.
	rendre, err := s.jetons.espace.Prendre(ctx, [16]byte(rendus[0].Jeton[:]))
	if err != nil {
		return nil, err
	}
	defer rendre()
	sorts, err := s.places.RendrePlaces(rendus)
	if err != nil {
		return nil, err
	}
	for k, i := range vrais {
		out[i].Sort = sorts[k]
		if sorts[k] == boites.PlaceRendue {
			sig, err := cles[k].Signer(demandes[i : i+1])
			if err != nil {
				return nil, err
			}
			out[i].Signature = sig[0]
		}
	}
	return out, nil
}
