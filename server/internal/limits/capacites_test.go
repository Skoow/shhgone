package limits

import (
	"fmt"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/paris"
)

// D42-104 (« Go du jour » de « Mes capacités ») : DayLeft lit les mêmes compteurs que la
// création, sans rien compter ; ils suivent les octets réservés, au plus serré de la connexion
// et du réseau /48, et repartent à minuit à Paris (point 14).
func TestDayLeftVolumeDuJour(t *testing.T) {
	const gib = int64(1) << 30
	now := time.Date(2026, 12, 3, 10, 0, 0, 0, paris.Lieu)
	l := newLim(&now)
	a := ip("2001:db8:7:1::1")
	for i := int64(4); i > 0; i-- {
		if got := l.DayLeft(a, 0); got != i*gib {
			t.Fatalf("reste %d, attendu %d Gio", got, i)
		}
		if got := l.DayLeft(a, 0); got != i*gib { // lecture seule : rien n'est compté
			t.Fatalf("relu %d, attendu %d Gio", got, i)
		}
		if ok, _ := l.AllowCreate(a, gib); !ok {
			t.Fatal("création refusée", i)
		}
	}
	if l.DayLeft(a, 0) != 0 {
		t.Fatal("connexion pleine : reste non nul")
	}
	// Même réseau /48, autre /64 : borné par le réseau (12 - 4 = 8 Gio, puis 4 par connexion).
	if got := l.DayLeft(ip("2001:db8:7:2::1"), 0); got != BytesPer64 {
		t.Fatalf("autre /64 : %d", got)
	}
	for i := 0; i < 2; i++ {
		if ok, _ := l.AllowCreate(ip(fmt.Sprintf("2001:db8:7:%x::1", 2+i)), BytesPer64); !ok {
			t.Fatal("réseau", i)
		}
	}
	if got := l.DayLeft(ip("2001:db8:7:ffff::1"), 0); got != 0 {
		t.Fatalf("réseau plein : %d", got)
	}
	now = time.Date(2026, 12, 3, 23, 0, 1, 0, time.UTC) // 0 h 00 min 01 s à Paris
	if got := l.DayLeft(a, 0); got != BytesPer64 {
		t.Fatalf("lendemain : %d", got)
	}
}
