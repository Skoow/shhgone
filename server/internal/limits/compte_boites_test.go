package limits

import (
	"fmt"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/paris"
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

// POST /api/boxes : 1 par seconde, rafale 30, par /64 ; un autre /64 du même /48 a son seau.
func TestCreerBoiteSeau(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := ip("2001:db8:1:1::1")
	seauEpuise(t, "creer", CreerBoiteRafale, func() bool { return l.AllowCreerBoite(a) })
	if l.AllowCreerBoite(ip("2001:db8:1:1::2")) {
		t.Fatal("même /64 : seau commun attendu")
	}
	if !l.AllowCreerBoite(ip("2001:db8:1:2::1")) {
		t.Fatal("autre /64 refusé")
	}
	now = now.Add(time.Second)
	if !l.AllowCreerBoite(a) || l.AllowCreerBoite(a) {
		t.Fatal("un jeton par seconde")
	}
	if CreerBoiteSeconde != 1 || CreerBoiteRafale != 30 {
		t.Fatal("bornes : 1 par seconde, rafale 30")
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
	l.AllowCreerBoite(ip("192.0.2.1"))
	for range CreerBoiteRafale {
		l.AllowCreerBoite(ip("192.0.2.2"))
	}
	now = now.Add(2 * time.Second)
	l.AllowPoint(ip("192.0.2.3"))
	now = now.Add(time.Minute)
	l.AllowPoint(ip("192.0.2.3"))
	if len(l.creerBoite) != 0 || len(l.pointBoite) != 1 {
		t.Fatal(len(l.creerBoite), len(l.pointBoite))
	}
}

// Dépôts : 10 par seconde, rafale 30, par connexion WebSocket (aucune adresse) ; acquittements :
// 20 par seconde, rafale 600.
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
	lu := l.AllowLu()
	seauEpuise(t, "lus", LuRafale, lu)
	now = now.Add(time.Second)
	seauEpuise(t, "lus", LuSeconde, lu)
	if DepotSeconde != 10 || DepotRafale != 30 || LuSeconde != 20 || LuRafale != 600 {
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

// Octets déposés dans les boîtes par jour de Paris : 256 Mio par /64, 768 Mio par /48 ; un refus
// ne compte rien ; rendre() les rend ; minuit remet à zéro.
func TestDepotOctetsPar64EtPar48(t *testing.T) {
	if DepotOctetsPer64Jour != 256<<20 || DepotOctetsPer48Jour != 768<<20 {
		t.Fatal("bornes : 256 Mio par /64, 768 Mio par /48")
	}
	now := t0
	l := newLim(&now)
	a := l.AllowDepotOctets(ip("2001:db8:1:1::1"))
	if _, ok := a(DepotOctetsPer64Jour); !ok {
		t.Fatal("plafond du /64 refusé")
	}
	if _, ok := l.AllowDepotOctets(ip("2001:db8:1:1::2"))(1); ok {
		t.Fatal("même /64 : compteur commun attendu")
	}
	b := l.AllowDepotOctets(ip("2001:db8:1:2::1"))
	rendre, ok := b(DepotOctetsPer64Jour)
	if !ok {
		t.Fatal("autre /64 refusé")
	}
	if _, ok := l.AllowDepotOctets(ip("2001:db8:1:3::1"))(DepotOctetsPer64Jour + 1); ok {
		t.Fatal("au-delà du /64 accepté")
	}
	if _, ok := l.AllowDepotOctets(ip("2001:db8:1:3::1"))(DepotOctetsPer64Jour); !ok {
		t.Fatal("troisième /64 refusé")
	}
	if _, ok := l.AllowDepotOctets(ip("2001:db8:1:4::1"))(1); ok {
		t.Fatal("plafond du /48 dépassé")
	}
	rendre()
	if _, ok := l.AllowDepotOctets(ip("2001:db8:1:4::1"))(DepotOctetsPer64Jour); !ok {
		t.Fatal("octets rendus non repris")
	}
	if _, ok := l.AllowDepotOctets(ip("2001:db8:2::1"))(DepotOctetsPer64Jour); !ok {
		t.Fatal("autre /48 refusé")
	}
	now = paris.ProchainMinuit(now)
	if _, ok := a(DepotOctetsPer64Jour); !ok {
		t.Fatal("minuit : compteurs du jour non remis à zéro")
	}
}
