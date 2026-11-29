package salon

import (
	"testing"
	"time"
)

func TestDelaiSalonTriple(t *testing.T) {
	for n, want := range map[int]time.Duration{0: 0, 4: 0, 5: time.Second, 6: 3 * time.Second, 7: 9 * time.Second, 9: 81 * time.Second, 14: 19683 * time.Second, 15: DelaiEssaisMax, 500: DelaiEssaisMax} {
		if got := delaiSalon(n); got != want {
			t.Errorf("delaiSalon(%d) = %v, attendu %v", n, got, want)
		}
	}
}

func TestEssaisParConnexionEtSalon(t *testing.T) {
	var e essais
	t0 := time.Unix(1_800_000_000, 0)
	for i := 1; i < EssaisParConnexion; i++ {
		if left := e.echec("s", "a", t0); left != EssaisParConnexion-i {
			t.Fatal(i, left)
		}
	}
	if left := e.echec("s", "a", t0); left != 0 {
		t.Fatal("3ᵉ : bloqué", left)
	}
	if d := e.attente("s", "a", t0.Add(time.Hour), false); d != BlocageEssais-time.Hour {
		t.Fatal("blocage de a :", d)
	}
	// Le créateur n'est jamais bloqué ni retardé.
	if d := e.attente("s", "a", t0, true); d != 0 {
		t.Fatal("créateur :", d)
	}
	// 3 faux au total : aucun délai pour les autres connexions.
	if d := e.attente("s", "b", t0, false); d != 0 {
		t.Fatal("pas de délai du salon à 3 :", d)
	}
	e.echec("s", "b", t0)
	e.echec("s", "c", t0) // 5 faux au total (proxys) : 1 s pour tous, puis 3 s, 9 s…
	if d := e.attente("s", "d", t0, false); d != time.Second {
		t.Fatal("délai du salon à 5 :", d)
	}
	e.echec("s", "d", t0.Add(time.Second))
	if d := e.attente("s", "f", t0.Add(time.Second), false); d != 3*time.Second {
		t.Fatal("délai du salon à 6 :", d)
	}
	// Autre salon : rien.
	if d := e.attente("autre", "a", t0, false); d != 0 {
		t.Fatal("autre salon :", d)
	}
	// Blocage levé après 24 h.
	if d := e.attente("s", "a", t0.Add(BlocageEssais+time.Second), false); d != 0 {
		t.Fatal("blocage levé :", d)
	}
	// Nouvelle invitation (oublier) : tout repart de zéro.
	e.oublier("s")
	if d := e.attente("s", "f", t0, false); d != 0 {
		t.Fatal("oublié :", d)
	}
}

func TestEssaisMemoireBornee(t *testing.T) {
	var e essais
	t0 := time.Unix(1_800_000_000, 0)
	for i := range connexionsSuiviesMax + 50 {
		e.echec("s", string(rune(0x4e00+i)), t0)
	}
	if n := len(e.s["s"].parQui); n != connexionsSuiviesMax {
		t.Fatal("connexions suivies :", n)
	}
}
