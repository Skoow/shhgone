package compte

import (
	"errors"
	"net/netip"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/limits"
)

// Audit visuel du 15 décembre (« À vérifier ») : même connexion, même moment, « Trop de comptes
// créés » disait 2 h 21 sur un appareil et 21 min sur l'autre. Les essais refusés par la limite
// du jour usaient celle des débuts par heure, dont le délai (heure suivante) prenait le dessus.
// Une connexion qui a créé ses comptes du jour reçoit toujours le délai jusqu'à minuit, quel que
// soit le nombre d'essais.
func TestInscriptionMemeDelaiTelephoneEtOrdinateur(t *testing.T) {
	b := nouveauBanc(t)
	b.clk.Add(11*time.Hour + 39*time.Minute) // 22 h 39 à Paris
	s, err := NewService(Config{DB: b.db, Cles: b.cles, Ceremonies: ceremoniesTest(t), Limites: b.lim, Now: b.clk.Now, Max: 100})
	if err != nil {
		t.Fatal(err)
	}
	ip := netip.MustParseAddr("2001:db8:1:1::1")
	for range limits.InscriptionsPer64 {
		b.lim.NoterCompte(ip)
	}
	minuit := jourSuivant(b.clk.Now())
	for i := range 2 * limits.InscriptionsDebutParHeure {
		_, _, err := s.InscriptionDebut(ip)
		var lim ErrLimit
		if !errors.As(err, &lim) || lim.Retry != minuit {
			t.Fatalf("essai %d : %v, attendu un délai de %v", i+1, err, minuit)
		}
	}
	if !b.lim.AllowInscriptionDebut(ip) {
		t.Fatal("les essais refusés pour la journée ont usé la limite des débuts par heure")
	}
}

// BenchmarkInscriptionDebutRefusJour : inscription/debut d'une connexion qui a créé ses comptes
// du jour (refus jusqu'à minuit).
//
//	go test -run '^$' -bench 'InscriptionDebutRefusJour' -benchmem ./internal/compte/
func BenchmarkInscriptionDebutRefusJour(b *testing.B) {
	bc := nouveauBanc(b)
	s, err := NewService(Config{DB: bc.db, Cles: bc.cles, Ceremonies: ceremoniesTest(b), Limites: bc.lim, Now: bc.clk.Now, Max: 100})
	if err != nil {
		b.Fatal(err)
	}
	ip := netip.MustParseAddr("2001:db8:1:1::1")
	for range limits.InscriptionsPer64 {
		bc.lim.NoterCompte(ip)
	}
	b.ReportAllocs()
	b.ResetTimer()
	for range b.N {
		if _, _, err := s.InscriptionDebut(ip); err == nil {
			b.Fatal("permis")
		}
	}
}
