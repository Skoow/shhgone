package salon

import (
	"testing"
	"time"
)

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
	// Le créateur n'est jamais bloqué ; les autres connexions jamais retardées.
	if d := e.attente("s", "a", t0, true); d != 0 {
		t.Fatal("créateur :", d)
	}
	if d := e.attente("s", "b", t0, false); d != 0 {
		t.Fatal("autre connexion :", d)
	}
	// Moins de SeuilSalon faux au total : pas de preuve anti-robot.
	if e.exige("s", false) {
		t.Fatal("preuve exigée trop tôt")
	}
	e.echec("s", "b", t0)
	e.echec("s", "c", t0) // 5 faux au total (proxys)
	if !e.exige("s", false) || e.exige("s", true) {
		t.Fatal("preuve anti-robot : exigée pour tous sauf le créateur")
	}
	if e.exige("autre", false) {
		t.Fatal("autre salon")
	}
	// Blocage levé après 24 h.
	if d := e.attente("s", "a", t0.Add(BlocageEssais+time.Second), false); d != 0 {
		t.Fatal("blocage levé :", d)
	}
	// Nouvelle invitation (oublier) : tout repart de zéro.
	e.oublier("s")
	if e.exige("s", false) {
		t.Fatal("oublié")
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
