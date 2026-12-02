package paiement

import "time"

// Effacer : passe quotidienne (janitor.Quotidien) : purge des commandes, des pass et des jetons.
func (s *Service) Effacer(time.Time) (int, error) {
	if err := s.Purger(); err != nil {
		return 0, err
	}
	if s.jetons != nil {
		if err := s.jetons.Purger(); err != nil {
			return 0, err
		}
	}
	return 0, nil
}
