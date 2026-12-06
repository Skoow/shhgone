package paiement

import (
	"testing"
	"time"
)

// Point 14 (4 décembre) : le jour du paiement (émissions du jour, clé du jour des jetons, début
// et fin d'un pass) est le jour de Paris, écrit comme minuit UTC de la même date.
func TestJourDeParisDuPaiement(t *testing.T) {
	for _, c := range []struct {
		at   time.Time
		date string
	}{
		{time.Date(2026, 11, 19, 22, 59, 59, 0, time.UTC), "2026-11-19"},
		{time.Date(2026, 11, 19, 23, 0, 0, 0, time.UTC), "2026-11-20"}, // minuit à Paris (hiver)
		{time.Date(2026, 7, 14, 22, 0, 0, 0, time.UTC), "2026-07-15"},  // minuit à Paris (été)
		{time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC), "2026-03-29"},  // jour de 23 h
		{time.Date(2026, 3, 29, 21, 59, 59, 0, time.UTC), "2026-03-29"},
		{time.Date(2026, 3, 29, 22, 0, 0, 0, time.UTC), "2026-03-30"},
		{time.Date(2026, 10, 25, 22, 59, 59, 0, time.UTC), "2026-10-25"}, // jour de 25 h
		{time.Date(2026, 10, 25, 23, 0, 0, 0, time.UTC), "2026-10-26"},
	} {
		j := jourDe(c.at)
		if j%jourS != 0 || time.Unix(j, 0).UTC().Format("2006-01-02") != c.date {
			t.Errorf("%v : jour %v, attendu %s", c.at, time.Unix(j, 0).UTC(), c.date)
		}
	}
}

// Émissions du jour d'un pass (EmisParJour) : remises à zéro à minuit à Paris, pas à minuit UTC.
func TestEmisParJourMinuitParis(t *testing.T) {
	b := nouveauBanc(t)
	c := b.commander(t, passN(1), plusMois)
	if err := b.webhook(t, confirme(c, "pi_1", Prix(Plus, JoursMois))); err != nil {
		t.Fatal(err)
	}
	b.now = time.Date(2026, 11, 19, 22, 59, 0, 0, time.UTC) // 23 h 59 à Paris
	if n, err := prendreJour(b.s, passN(1), EmisParJour(Plus)); err != nil || n != EmisParJour(Plus) {
		t.Fatal("émissions du jour :", n, err)
	}
	if n, _ := prendreJour(b.s, passN(1), 1); n != 0 {
		t.Fatal("au-delà des émissions du jour")
	}
	b.now = time.Date(2026, 11, 19, 23, 0, 0, 0, time.UTC) // minuit à Paris
	if n, err := prendreJour(b.s, passN(1), 1); err != nil || n != 1 {
		t.Fatal("pas de remise à zéro à minuit à Paris :", n, err)
	}
}
