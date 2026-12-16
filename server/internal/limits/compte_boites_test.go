package limits

import (
	"fmt"
	"testing"
	"time"
)

// Limites des boîtes de conversation (étape 2 de la messagerie, décisions 15 et 26).

// seauEpuise : n accordés de suite, puis refus ; rend la fonction.
func seauEpuise(t *testing.T, nom string, n int, allow func() bool) {
	t.Helper()
	for i := range n {
		if !allow() {
			t.Fatalf("%s : %d refusé dans la rafale de %d", nom, i+1, n)
		}
	}
	if allow() {
		t.Fatalf("%s : %d accordé au-delà de la rafale", nom, n+1)
	}
}

// Point de reprise : 2 par seconde, rafale 120, par /64 ; trois fois plus par /48 (un refus du
// /64 ne prend rien au /48).
func TestPointSeau(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := ip("192.0.2.7")
	seauEpuise(t, "point", PointRafale, func() bool { return l.AllowPoint(a) })
	now = now.Add(time.Second)
	seauEpuise(t, "point", PointSeconde, func() bool { return l.AllowPoint(a) })
	n := 0
	for i := 2; l.AllowPoint(ip(fmt.Sprintf("2001:db8:1:%x::1", i))); i++ {
		n++
	}
	if n != 3*PointRafale {
		t.Fatal("par /48 :", n)
	}
	if PointSeconde != 2 || PointRafale != 120 {
		t.Fatal("bornes : 2 par seconde, rafale 120")
	}
}

// Seaux pleins oubliés à la minute suivante ; un seau entamé est gardé.
func TestSeauxPleinsOublies(t *testing.T) {
	now := t0
	l := newLim(&now)
	l.AllowMessage([16]byte{1})
	now = now.Add(40 * time.Second)
	for range MessagesRafale {
		l.AllowMessage([16]byte{2})
	}
	l.AllowPoint(ip("192.0.2.3"))
	now = now.Add(25 * time.Second)
	l.AllowPoint(ip("192.0.2.3"))
	if len(l.messages) != 1 || len(l.pointBoite) != 1 {
		t.Fatal(len(l.messages), len(l.pointBoite))
	}
}

// Anti-spam (décision du propriétaire du 16 décembre) : 60 dépôts par minute et par boîte,
// rafale 60 puis 1 par seconde, quelle que soit la connexion ; une autre boîte a son seau ;
// rendre() rend le jeton, et un seau redevenu plein est oublié aussitôt (boîte inconnue).
func TestMessagesParBoite(t *testing.T) {
	if MessagesSeconde != 1 || MessagesRafale != 60 {
		t.Fatal("bornes : 1 par seconde, rafale 60")
	}
	now := t0
	l := newLim(&now)
	a := [16]byte{1}
	prendre := func(id [16]byte) bool { _, ok := l.AllowMessage(id); return ok }
	seauEpuise(t, "messages", MessagesRafale, func() bool { return prendre(a) })
	if !prendre([16]byte{2}) {
		t.Fatal("autre boîte refusée")
	}
	now = now.Add(time.Second)
	rendre, ok := l.AllowMessage(a)
	if !ok || prendre(a) {
		t.Fatal("un dépôt par seconde")
	}
	rendre()
	if !prendre(a) {
		t.Fatal("jeton rendu non repris")
	}
	rendre, _ = l.AllowMessage([16]byte{3})
	rendre()
	if _, ok := l.messages[string([]byte{3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0})]; ok {
		t.Fatal("seau d'une boîte refusée gardé")
	}
}

// Dépôts : 10 par seconde, rafale 30, par connexion WebSocket (aucune adresse).
func TestDepotsParConnexion(t *testing.T) {
	now := t0
	l := newLim(&now)
	d1, d2 := l.AllowDepot(), l.AllowDepot()
	seauEpuise(t, "dépôts", DepotRafale, d1)
	if !d2() {
		t.Fatal("seau partagé entre connexions")
	}
	now = now.Add(time.Second)
	seauEpuise(t, "dépôts", DepotSeconde, d1)
	if DepotSeconde != 10 || DepotRafale != 30 {
		t.Fatal("bornes")
	}
}

// Connexions anonymes (boîtes, annuaire) : 500 par /64, et par /48 la part équitable de 10 000
// places (1 250, sous les 1 500 voulus), à part des places du salon.
func TestConnexionsAnonymesPlaces(t *testing.T) {
	s := NewFairSlots(ConnexionsAnonymes, ConnexionsAnonymesPer64, ConnexionsAnonymesPer48)
	var rendres []func()
	for i := range ConnexionsAnonymesPer64 {
		r, err := s.Acquire("a", "x")
		if err != nil {
			t.Fatalf("connexion %d refusée : %v", i+1, err)
		}
		rendres = append(rendres, r)
	}
	if _, err := s.Acquire("a", "x"); err != ErrTooMany {
		t.Fatal("501e connexion du /64 :", err)
	}
	for _, k := range []string{"b", "c"} {
		for range ConnexionsAnonymesPer64 {
			if _, err := s.Acquire(k, "x"); err != nil && k == "b" {
				t.Fatal(err)
			}
		}
	}
	if n := s.Len(); n != ConnexionsAnonymes/FairShare {
		t.Fatal("par /48 :", n)
	}
	rendres[0]()
	if _, err := s.Acquire("c", "x"); err != nil {
		t.Fatal("place rendue non reprise :", err)
	}
	if ConnexionsAnonymes != 10000 || ConnexionsAnonymesPer64 != 500 || ConnexionsAnonymesPer48 != 1500 {
		t.Fatal("bornes : 10 000, 500, 1 500")
	}
}
