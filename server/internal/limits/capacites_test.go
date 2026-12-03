package limits

import (
	"fmt"
	"testing"
	"time"
)

// D42-82 (« Mes capacités ») : CreationsLeft et SalonsLeft lisent les mêmes compteurs que la
// création, sans rien compter ; ils suivent les créations et repartent à minuit UTC.
func TestCreationsLeft(t *testing.T) {
	now := time.Date(2026, 12, 3, 10, 0, 0, 0, time.UTC)
	l := newLim(&now)
	a := ip("2001:db8:7:1::1")
	for i := CreatesPer64; i > 0; i-- {
		if got := l.CreationsLeft(a); got != i {
			t.Fatalf("reste %d, attendu %d", got, i)
		}
		if got := l.CreationsLeft(a); got != i { // lecture seule : rien n'est compté
			t.Fatalf("relu %d, attendu %d", got, i)
		}
		if ok, _ := l.AllowCreate(a, 1); !ok {
			t.Fatal("création refusée", i)
		}
	}
	if l.CreationsLeft(a) != 0 {
		t.Fatal("connexion pleine : reste non nul")
	}
	// Même réseau /48, autre /64 : borné par le réseau (10 - 3).
	if got := l.CreationsLeft(ip("2001:db8:7:2::1")); got != CreatesPer64 {
		t.Fatalf("autre /64 : %d", got)
	}
	for i := 0; i < CreatesPer48-CreatesPer64; i++ {
		if ok, _ := l.AllowCreate(ip(fmt.Sprintf("2001:db8:7:%x::1", 2+i/CreatesPer64)), 1); !ok {
			t.Fatal("réseau", i)
		}
	}
	if got := l.CreationsLeft(ip("2001:db8:7:ffff::1")); got != 0 {
		t.Fatalf("réseau plein : %d", got)
	}
	now = time.Date(2026, 12, 4, 0, 0, 1, 0, time.UTC)
	if got := l.CreationsLeft(a); got != CreatesPer64 {
		t.Fatalf("lendemain : %d", got)
	}
}

func TestSalonsLeft(t *testing.T) {
	now := time.Date(2026, 12, 3, 10, 0, 0, 0, time.UTC)
	l := newLim(&now)
	a := ip("2001:db8:8:1::1")
	h1, h2 := [16]byte{1}, [16]byte{2}
	if l.SalonsLeft(a, h1) != SalonCreatesParCompte || l.SalonsLeft(a, h1) != 1 {
		t.Fatal("au départ : 1 salon")
	}
	if !l.AllowSalonCreate(a, &h1) {
		t.Fatal("création refusée")
	}
	if l.SalonsLeft(a, h1) != 0 || l.SalonsLeft(ip("198.51.100.4"), h1) != 0 {
		t.Fatal("compte : plus aucun salon aujourd'hui, quelle que soit la connexion")
	}
	if l.SalonsLeft(a, h2) != 1 {
		t.Fatal("autre compte : le sien")
	}
	// Connexion pleine (renouvellements) : 0 même pour un compte neuf.
	for i := 0; i < SalonCreatesPer64-1; i++ {
		if !l.AllowSalonCreate(a, nil) {
			t.Fatal("renouvellement", i)
		}
	}
	if l.SalonsLeft(a, h2) != 0 {
		t.Fatal("connexion pleine : 0")
	}
	now = time.Date(2026, 12, 4, 0, 0, 1, 0, time.UTC)
	if l.SalonsLeft(a, h1) != 1 {
		t.Fatal("lendemain : 1")
	}
}
