package limits

import (
	"net/netip"
	"testing"
	"time"
)

// Envoi repris après un redémarrage puis abandonné : il n'a compté aucune création, il ne doit pas effacer
// celle qu'un autre envoi de la même connexion a comptée.
func TestCroisesRepriseAbandonneeEtCreations(t *testing.T) {
	now := time.Date(2026, 12, 29, 10, 0, 0, 0, time.UTC)
	l := newLim(&now)
	ip := netip.MustParseAddr("203.0.113.7")
	l.ResumeUpload(ip, "repris", 1<<20, 0)
	if _, err := l.BeginUpload(ip, "neuf", 1<<20); err != nil {
		t.Fatal(err)
	}
	l.FinishUpload("neuf", ip)
	if n := l.DistinctCreators(); n != 1 {
		t.Fatal(n)
	}
	l.AbandonUpload("repris")
	if n := l.DistinctCreators(); n != 1 {
		t.Errorf("%d créateur du jour après l'abandon d'un envoi repris, 1 attendu", n)
	}
}
