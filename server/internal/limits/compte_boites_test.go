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

// PUT /api/boxes/point : 2 par seconde, rafale 120, par /64.
func TestPointSeau(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := ip("192.0.2.7")
	seauEpuise(t, "point", PointRafale, func() bool { return l.AllowPoint(a) })
	now = now.Add(time.Second)
	seauEpuise(t, "point", PointSeconde, func() bool { return l.AllowPoint(a) })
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

// 8 connexions de boîtes à la fois par /64 ; une rendue libère sa place (une seule fois) ; le
// changement de jour ne libère rien des places prises.
func TestConnexionsBoitesPar64(t *testing.T) {
	now := t0
	l := newLim(&now)
	var rendres []func()
	for i := range ConnexionsBoitesPer64 {
		r, ok := l.AllowConnexionBoites(ip(fmt.Sprintf("2001:db8:1:1::%x", i+1)))
		if !ok {
			t.Fatalf("connexion %d refusée", i+1)
		}
		rendres = append(rendres, r)
	}
	if _, ok := l.AllowConnexionBoites(ip("2001:db8:1:1::ff")); ok {
		t.Fatal("9e connexion du /64 acceptée")
	}
	if r, ok := l.AllowConnexionBoites(ip("2001:db8:1:2::1")); !ok {
		t.Fatal("autre /64 refusé")
	} else {
		r()
	}
	rendres[0]()
	rendres[0]()
	if _, ok := l.AllowConnexionBoites(ip("2001:db8:1:1::ff")); !ok {
		t.Fatal("place rendue non reprise")
	}
	if _, ok := l.AllowConnexionBoites(ip("2001:db8:1:1::fe")); ok {
		t.Fatal("rendre compté deux fois")
	}
	for _, r := range rendres[1:] {
		r()
	}
	if len(l.cnxBoites) != 1 {
		t.Fatal("places rendues gardées :", len(l.cnxBoites))
	}
	if ConnexionsBoitesPer64 != 8 {
		t.Fatal("borne : 8")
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
