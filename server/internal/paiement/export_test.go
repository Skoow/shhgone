package paiement

import (
	"errors"
	"net/http"
)

// clientTest : client des tests (faux serveur httptest, son propre transport).
func clientTest(c *http.Client) *Client { return &Client{c: c} }

// prendreJour : prendreDuJour rendu comme avant (nombre pris, 0 si refusé sans erreur de base).
func prendreJour(s *Service, p Pass, n int) (int, error) {
	switch err := s.prendreDuJour(p, n); {
	case err == nil:
		return n, nil
	case errors.Is(err, ErrPasDeJetons), errors.Is(err, ErrLimiteJour):
		return 0, nil
	default:
		return 0, err
	}
}

// prendre : jusqu'à n jetons de la réserve du pass, sans la limite du jour (réserve lue et remise à
// neuf par lirePrise, comme à l'émission).
func prendre(s *Service, p Pass, n int) (int, Offre, error) {
	q := p.Empreinte()
	x, ok, err := lirePrise(s.db.QueryRow(`SELECT `+colonnesPrise+` FROM passes WHERE q=?`, q[:]), jourDe(s.now()))
	if err != nil || !ok {
		return 0, 0, err
	}
	pris := min(n, x.jetons)
	_, err = s.db.Exec(`UPDATE passes SET jetons=?, recharge_jour=? WHERE q=?`, x.jetons-pris, x.recharge, q[:])
	return pris, x.offre, err
}

// offreDuPass : formule d'un pass valable (peutPrendre sans jeton).
func (s *Service) offreDuPass(p Pass) (Offre, error) { return s.peutPrendre(p, 0) }
