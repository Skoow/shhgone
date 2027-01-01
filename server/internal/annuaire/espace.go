package annuaire

import (
	"bytes"
	"context"
	"crypto/rsa"

	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/paris"
	"github.com/skoow/shhdrop/server/internal/privacypass"
)

// Jetons d'espace (conception docs/conception/specs/2027-01-01-gros-fichiers-et-espace-design.md §3) : chacun donne de la
// place à des fichiers dans une conversation (boites/places.go). Une clé par jour, qui signe et vaut boites.JoursEspace jours.

const (
	// LotEspace : jetons d'un jour, toujours tous ensemble : leur nombre ne dit rien des envois. Sept jours : 98 jetons, 5 Go.
	LotEspace = 14

	sorteEspace Sorte = 6
)

// ClesEspace : clés publiques signées des jours dont les jetons valent encore, par jour croissant ; fichiers fermés : aucune.
// Celle du lendemain est tirée d'avance.
func (s *Service) ClesEspace(ctx context.Context) ([]CleDuJour, error) {
	if !s.fichiers {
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

// EmettreEspace : signe en aveugle les LotEspace demandes du jour donné pour le compte de la session c ; limits.LotsEspace fois par
// jour, les jours passés avant les suivants. Refus : ceux d'EmettrePasses ; ErrRequete si les fichiers sont fermés ou le jour échu ou à venir.
func (s *Service) EmettreEspace(ctx context.Context, c compte.Courante, jour int64, reqs [][]byte) ([][]byte, error) {
	auj := paris.Etiquette(s.now())
	if !s.fichiers || jour%jourS != 0 || jour < premierEspace(auj) || jour > auj || len(reqs) != LotEspace {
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
