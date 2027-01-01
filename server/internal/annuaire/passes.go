package annuaire

import (
	"bytes"
	"context"
	"crypto/rsa"
	"time"

	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/privacypass"
)

// Laissez-passer des boîtes (conception docs/conception/specs/2026-12-31-laissez-passer-design.md) : jetons anonymes
// signés pour une session ouverte, qui ouvrent et gardent la connexion des boîtes. Une clé signe pendant sa demi-heure
// (annuaire_cles, sorte 4, « jour » : son début) et ses jetons valent jusqu'à une heure après ce début.

const (
	// PeriodePasse : secondes pendant lesquelles une clé signe ; dureePasse : depuis le même début, pendant
	// lesquelles ses jetons valent.
	PeriodePasse = 1800
	dureePasse   = 2 * PeriodePasse
	// LotPasses : jetons par demande, toujours : leur nombre ne dit pas celui des identités.
	LotPasses = 6
	// avancePasses : clés tirées après celle du moment (TirerPasses, chaque heure).
	avancePasses = 3

	sortePasse Sorte = 4
)

// Passes : Cles : clés publiques de la demi-heure Periode et de la suivante ; Reste : temps que vaudra un jeton de
// la première ; Signatures vides : rien n'était demandé, ou pour une autre demi-heure (à refaire).
type Passes struct {
	Periode    int64
	Reste      time.Duration
	Cles       [2][]byte
	Signatures [][]byte
}

func (s *Service) periode() int64 { return s.now().Unix() / PeriodePasse }

func (j *jetons) clePasse(p int64, creer bool) (cleJeton, error) {
	return j.cle(p*PeriodePasse, sortePasse, creer)
}

// restePasse : temps que vaut encore un jeton de la demi-heure p.
func (s *Service) restePasse(p int64) time.Duration {
	return time.Unix(p*PeriodePasse+dureePasse, 0).Sub(s.now())
}

// TirerPasses : clés du moment et des suivantes, tirées d'avance par janitor.Cles.
func (s *Service) TirerPasses(ctx context.Context) error {
	for p, d := s.periode(), int64(0); d <= avancePasses; d++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		if _, err := s.jetons.clePasse(p+d, true); err != nil {
			return err
		}
	}
	return nil
}

// EmettrePasses : signe en aveugle LotPasses demandes du compte de la session c, faites pour la demi-heure periode.
// Refus : lot d'une autre taille ou mal formé (ErrRequete), file des signatures (privacypass.ErrOccupe), session fermée
// (compte.ErrSession), compte supprimé sans lot de reste (compte.ErrSupprime), limite de l'heure (compte.ErrLimit).
func (s *Service) EmettrePasses(ctx context.Context, c compte.Courante, periode int64, reqs [][]byte) (Passes, error) {
	p := Passes{Periode: s.periode()}
	p.Reste = s.restePasse(p.Periode)
	cle, err := s.jetons.clePasse(p.Periode, true)
	if err != nil {
		return Passes{}, err
	}
	suivante, err := s.jetons.clePasse(p.Periode+1, true)
	if err != nil {
		return Passes{}, err
	}
	p.Cles = [2][]byte{cle.SPKI, suivante.SPKI}
	if len(reqs) == 0 || periode != p.Periode {
		return p, nil
	}
	if len(reqs) != LotPasses {
		return Passes{}, ErrRequete
	}
	for _, r := range reqs {
		if !cle.RequeteValide(r) {
			return Passes{}, ErrRequete
		}
	}
	rendre, err := s.jetons.passes.Prendre(ctx, c.H)
	if err != nil {
		return Passes{}, err
	}
	defer rendre()
	if err := compte.PrendreLot(s.lecture, s.db, c); err != nil {
		return Passes{}, err
	}
	if !s.lim.AllowPasses(c.H) {
		return Passes{}, compte.ErrLimit{Retry: s.lim.HeureRetry()}
	}
	p.Signatures, err = cle.Signer(reqs)
	return p, err
}

// AnnoncePasses : empreintes des clés de la demi-heure passée, en cours et suivante, les mêmes pour tous. L'app y
// compare la clé reçue par sa session avant de présenter un jeton.
func (s *Service) AnnoncePasses() (boites.AnnoncePasses, error) {
	a := boites.AnnoncePasses{Periode: s.periode()}
	for i := range a.Kids {
		c, err := s.jetons.clePasse(a.Periode+int64(i)-1, i > 0)
		if err != nil {
			return a, err
		}
		a.Kids[i] = c.Kid
	}
	return a, nil
}

// VerifierPasse : temps que vaut encore ce laissez-passer ; ErrJeton : faux ou échu.
func (s *Service) VerifierPasse(jeton []byte) (reste time.Duration, err error) {
	p := s.periode()
	err = privacypass.VerifierJeton(s.jetons.emetteur, jeton, func(kid []byte) (*rsa.PublicKey, error) {
		for _, x := range []int64{p, p - 1} {
			c, err := s.jetons.clePasse(x, false)
			if err != nil {
				return nil, err
			}
			if c.SK != nil && bytes.Equal(c.Kid[:], kid) {
				reste = s.restePasse(x)
				return &c.SK.PublicKey, nil
			}
		}
		return nil, nil
	})
	return reste, err
}
