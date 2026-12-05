package limits

import (
	"fmt"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/paris"
)

// D42-82 (« Mes capacités ») : CreationsLeft lit les mêmes compteurs que la
// création, sans rien compter ; ils suivent les créations et repartent à minuit à Paris (point 14).
func TestCreationsLeft(t *testing.T) {
	now := time.Date(2026, 12, 3, 10, 0, 0, 0, paris.Lieu)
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
	now = time.Date(2026, 12, 3, 23, 0, 1, 0, time.UTC) // 0 h 00 min 01 s à Paris
	if got := l.CreationsLeft(a); got != CreatesPer64 {
		t.Fatalf("lendemain : %d", got)
	}
}
