package usage

import (
	"testing"
	"time"
)

// Moyenne, 95e centile (borne haute de sa case) et fenêtre d'une heure : une minute de plus
// d'une heure n'est plus comptée.
func TestLatences(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	l := &Latences{Now: func() time.Time { return now }}
	if r := l.Lire(); r != (Latence{}) {
		t.Fatalf("vide : %+v", r)
	}
	for i := 0; i < 95; i++ {
		l.Noter(4 * time.Millisecond) // case « ≤ 5 ms »
	}
	for i := 0; i < 5; i++ {
		l.Noter(400 * time.Millisecond) // case « ≤ 500 ms »
	}
	r := l.Lire()
	if r.Requetes != 100 || r.MoyenneUs != (95*4000+5*400000)/100 || r.P95Us != 5000 {
		t.Fatalf("lecture : %+v", r)
	}
	l.Noter(400 * time.Millisecond) // 96e requête lente sur 101 : le 95e centile monte
	if r := l.Lire(); r.P95Us != 500000 {
		t.Fatalf("p95 : %+v", r)
	}
	l.Noter(2 * time.Minute)
	now = now.Add(59 * time.Minute)
	if r := l.Lire(); r.Requetes != 102 {
		t.Fatalf("59 min plus tard : %+v", r)
	}
	now = now.Add(time.Minute)
	if r := l.Lire(); r != (Latence{}) {
		t.Fatalf("une heure plus tard : %+v", r)
	}
	// Au-delà de la dernière borne : -1.
	for i := 0; i < 3; i++ {
		l.Noter(2 * time.Minute)
	}
	if r := l.Lire(); r.P95Us != -1 || r.Requetes != 3 {
		t.Fatalf("au-delà : %+v", r)
	}
}
