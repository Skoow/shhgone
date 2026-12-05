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

// offreDuPass : formule d'un pass valable (peutPrendre sans jeton).
func (s *Service) offreDuPass(p Pass) (Offre, error) { return s.peutPrendre(p, 0) }
