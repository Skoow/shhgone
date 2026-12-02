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
	if d := e.attente("s", "a", t0.Add(time.Hour)); d != BlocageEssais-time.Hour {
		t.Fatal("blocage de a :", d)
	}
	// Le créateur n'est jamais bloqué ; les autres connexions jamais retardées.
	if d := e.attente("s", cleCreateur("a"), t0); d != 0 {
		t.Fatal("créateur :", d)
	}
	if d := e.attente("s", "b", t0); d != 0 {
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
	if d := e.attente("s", "a", t0.Add(BlocageEssais+time.Second)); d != 0 {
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

// Changement de jour UTC : la clé de la connexion change ; le blocage (24 h) et les essais déjà
// comptés suivent par la clé de la veille (« aujourd'hui|hier », Limiter.Connexion).
func TestEssaisAChevalSurMinuit(t *testing.T) {
	var e essais
	t0 := time.Unix(1_800_000_000, 0)
	e.echec("s", "J1", t0)
	e.echec("s", "J1", t0)
	// Lendemain : nouvelle clé J2, ancienne J1 donnée comme « hier » : 3ᵉ essai → bloqué.
	if left := e.echec("s", "J2|J1", t0.Add(time.Hour)); left != 0 {
		t.Fatal("essais d'hier non repris :", left)
	}
	var f essais
	for range EssaisParConnexion {
		f.echec("s", "J1", t0)
	}
	if d := f.attente("s", "J2|J1", t0.Add(time.Hour)); d != BlocageEssais-time.Hour {
		t.Fatal("blocage perdu au changement de jour :", d)
	}
}

// Essais oubliés à l'entrée réussie et après FenetreEssais ; créateur compté à part ; borne ferme.
func TestEssaisOublisCreateurEtBorne(t *testing.T) {
	t0 := time.Unix(1_800_000_000, 0)
	var e essais
	e.echec("s", "a", t0)
	e.echec("s", "a", t0)
	e.reussi("s", "a")
	if left := e.echec("s", "a", t0); left != EssaisParConnexion-1 {
		t.Fatal("essais gardés après une entrée réussie", left)
	}
	// Deux fautes puis une troisième plus de FenetreEssais après la première : pas de blocage.
	e.echec("s", "b", t0)
	e.echec("s", "b", t0.Add(time.Hour))
	if left := e.echec("s", "b", t0.Add(FenetreEssais+time.Minute)); left != EssaisParConnexion-1 {
		t.Fatal("essais anciens gardés", left)
	}
	// Créateur : ses fautes ne bloquent pas la même connexion sans S_gestion, et l'inverse.
	g := cleCreateur("c|c0")
	if g != "g:c|g:c0" || cleCreateur("") != "" {
		t.Fatal(g)
	}
	for i := 0; i < EssaisParConnexion; i++ {
		e.echec("s", g, t0)
	}
	if e.attente("s", g, t0) == 0 || e.attente("s", "c|c0", t0) != 0 {
		t.Fatal("créateur : blocage à part attendu")
	}
	// Borne ferme : au-delà de salonsSuivisMax, un salon de plus n'est pas suivi.
	var f essais
	f.s = map[string]*essaisSalon{}
	for i := 0; i < salonsSuivisMax; i++ {
		f.s[string(rune(i))+"x"] = &essaisSalon{dernier: t0}
	}
	for i := 0; i < 5; i++ {
		f.echec("nouveau", "z", t0)
	}
	if len(f.s) != salonsSuivisMax || f.attente("nouveau", "z", t0) != 0 {
		t.Fatal("borne dépassée", len(f.s))
	}
}
