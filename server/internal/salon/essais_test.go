package salon

import (
	"testing"
	"time"
)

func TestDelaiSalonDouble(t *testing.T) {
	for n, want := range map[int]time.Duration{0: 0, 9: 0, 10: time.Second, 11: 2 * time.Second, 13: 8 * time.Second, 21: 2048 * time.Second, 22: time.Hour, 500: time.Hour} {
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
		t.Fatal("10ᵉ : bloqué", left)
	}
	if d := e.attente("s", "a", t0.Add(time.Hour)); d != BlocageEssais-time.Hour {
		t.Fatal("blocage de a :", d)
	}
	// 3 faux au total : aucun délai pour les autres connexions.
	if d := e.attente("s", "b", t0); d != 0 {
		t.Fatal("pas de délai du salon à 3 :", d)
	}
	for _, q := range []string{"b", "b", "c", "c", "d", "d", "e"} { // 10 faux au total
		e.echec("s", q, t0)
	}
	// 10 faux au total : 1 s d'attente pour tous, puis permis.
	if d := e.attente("s", "b", t0); d != time.Second {
		t.Fatal("délai du salon :", d)
	}
	if d := e.attente("s", "b", t0.Add(time.Second)); d != 0 {
		t.Fatal("après le délai :", d)
	}
	// Autre salon : rien.
	if d := e.attente("autre", "a", t0); d != 0 {
		t.Fatal("autre salon :", d)
	}
	// Blocage levé après 24 h, compteur de la connexion remis à zéro.
	if d := e.attente("s", "a", t0.Add(BlocageEssais+time.Second)); d != 0 {
		t.Fatal("blocage levé :", d)
	}
	e.oublier("s")
	if d := e.attente("s", "b", t0); d != 0 {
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
