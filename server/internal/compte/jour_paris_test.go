package compte

import (
	"net/netip"
	"testing"
	"time"
)

// Point 14 (4 décembre) : les limites au jour du compte (comptes créés par connexion, plafond
// SHH_COMPTES_JOUR du serveur) se remettent à zéro à minuit à Paris, heure d'été comprise.
func TestJourDeParisDuCompte(t *testing.T) {
	for _, c := range []struct {
		at    time.Time
		reste time.Duration
	}{
		{time.Date(2026, 11, 4, 22, 30, 0, 0, time.UTC), 30 * time.Minute},              // 23 h 30 à Paris (hiver)
		{time.Date(2026, 11, 4, 23, 30, 0, 0, time.UTC), 23*time.Hour + 30*time.Minute}, // 0 h 30 à Paris
		{time.Date(2026, 7, 14, 21, 30, 0, 0, time.UTC), 30 * time.Minute},              // 23 h 30 à Paris (été)
		{time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC), 23 * time.Hour},                 // 29 mars : jour de 23 h
		{time.Date(2026, 10, 24, 22, 0, 0, 0, time.UTC), 25 * time.Hour},                // 25 octobre : jour de 25 h
	} {
		if got := jourSuivant(c.at); got != c.reste {
			t.Errorf("%v : jourSuivant = %v, attendu %v", c.at, got, c.reste)
		}
	}
	s := &Service{jour: 1}
	avant := time.Date(2026, 11, 4, 22, 59, 59, 0, time.UTC)
	if s.plafondJourLocked(avant, netip.Addr{}) {
		t.Fatal("plafond atteint sans compte créé")
	}
	s.creesJour++
	if !s.plafondJourLocked(avant, netip.Addr{}) {
		t.Fatal("plafond du jour non tenu")
	}
	if s.plafondJourLocked(avant.Add(time.Second), netip.Addr{}) { // minuit à Paris
		t.Fatal("plafond non remis à zéro à minuit à Paris")
	}
}
