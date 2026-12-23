package paiement

import (
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

// Effacer : passe quotidienne (janitor.Paiements) : purge des commandes, des pass (nom d'un accès
// offert compris) et des jetons, puis vidage du WAL, qui garderait les lignes effacées.
func (s *Service) Effacer(time.Time) (int, error) {
	if err := s.Purger(); err != nil {
		return 0, err
	}
	if s.jetons != nil {
		if err := s.jetons.Purger(); err != nil {
			return 0, err
		}
	}
	return 0, store.Checkpoint(s.db)
}
