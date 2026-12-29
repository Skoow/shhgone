package limits

import (
	"net/netip"
	"strings"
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

// Horloge ramenée de 3 s juste après minuit (NTP) : le même jour ne recommence pas à neuf, un envoi
// en cours reste compté, et une même connexion garde sa voix (signalements).
func TestCroisesReculAMinuit(t *testing.T) {
	now := time.Date(2026, 11, 19, 22, 59, 58, 0, time.UTC) // 23:59:58 à Paris
	l := New(func() time.Time { return now })
	ip := netip.MustParseAddr("198.51.100.7")
	voix := l.Connexion(ip)
	if _, err := l.BeginUpload(ip, "a", 1<<20); err != nil {
		t.Fatal(err)
	}
	for _, d := range []time.Duration{3 * time.Second, -3 * time.Second, 3 * time.Second} {
		now = now.Add(d)
		l.Connexion(ip)
	}
	if !strings.Contains(l.Connexion(ip), voix) {
		t.Error("même connexion, autre voix : un second signalement compterait")
	}
	l.mu.Lock()
	n := len(l.uploads)
	l.mu.Unlock()
	if n != 1 {
		t.Error("envoi en cours oublié :", n)
	}
}
