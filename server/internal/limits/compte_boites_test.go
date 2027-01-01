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

// Point de reprise : 2 par seconde, rafale 120, par /64 ; trois fois plus par /48 (un refus du
// /64 ne prend rien au /48).
func TestPointSeau(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := ip("2001:db8:2:7::1")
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
func TestMessagesSuiventLeMembre(t *testing.T) {
	now := t0
	l := newLim(&now)
	a, b := [16]byte{1}, [16]byte{2}
	prendre := func(id [16]byte) bool { _, ok := l.AllowMessage(id); return ok }
	for prendre(a) {
	}
	l.SuivreMessages(a, b)
	if prendre(b) {
		t.Fatal("jeton changé, seau neuf")
	}
	l.SuivreMessages([16]byte{3}, b)
	if prendre(b) {
		t.Fatal("seau d'un autre rempli")
	}
}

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

// Connexions anonymes (boîtes) : 500 par /64, et par /48 la part équitable de 10 000
// places (1 250, sous les 1 500 voulus).
func TestConnexionsAnonymesPlaces(t *testing.T) {
	const places = 10000
	s := NewFairSlots(places, ConnexionsAnonymesPer64, ConnexionsAnonymesPer48)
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
	if n := s.Len(); n != places/FairShare {
		t.Fatal("par /48 :", n)
	}
	rendres[0]()
	if _, err := s.Acquire("c", "x"); err != nil {
		t.Fatal("place rendue non reprise :", err)
	}
	if ConnexionsAnonymesPer64 != 500 || ConnexionsAnonymesPer48 != 1500 {
		t.Fatal("bornes : 500, 1 500")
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

// Une IPv4, souvent partagée, n'a que le plafond du bloc (D42-120).
func TestDepotOctetsIPv4(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := l.AllowDepotOctets(ip("192.0.2.7"))
	if _, ok := a(DepotOctetsPer48Jour); !ok {
		t.Fatal("IPv4 : plafond du /64 appliqué")
	}
	if _, ok := a(1); ok {
		t.Fatal("IPv4 : plafond du bloc dépassé")
	}
}

// Octets d'un dépôt pris puis rendus sous les clés de la connexion et de son /48.
func BenchmarkAllowDepotOctets(bm *testing.B) {
	now := t0
	l := newLim(&now)
	a := l.AllowDepotOctets(ip("2001:db8:1:1::1"))
	for bm.Loop() {
		rendre, ok := a(16 * 4140)
		if !ok {
			bm.Fatal("refusé")
		}
		rendre()
	}
}

// Demandes des WebSocket de boîtes : BoitesPer64 par minute par /64, BoitesPer48 par /48 ou par
// IPv4 ; un lot compte pour sa taille, un refus ne compte rien, une autre adresse n'est pas
// touchée ; remise à zéro à la minute.
func TestGardeBoites(t *testing.T) {
	now := t0
	l := newLim(&now)
	a, b := l.GardeBoites(ip("2001:db8:1:1::1")), l.GardeBoites(ip("2001:db8:1:1::2"))
	if !a(BoitesPer64-64) || !b(63) {
		t.Fatal("sous le plafond du /64 refusé")
	}
	if a(2) {
		t.Fatal("lot au-delà du /64 accepté")
	}
	if !b(1) || a(1) {
		t.Fatal("refus compté, ou plafond du /64 dépassé")
	}
	if !l.GardeBoites(ip("2001:db8:1:2::1"))(1) || !l.GardeBoites(ip("198.51.100.7"))(1) {
		t.Fatal("autre adresse touchée")
	}
	if !l.AllowRequest(ip("2001:db8:1:1::1")) {
		t.Fatal("autres compteurs touchés")
	}
	now = now.Add(time.Minute)
	if !a(1) {
		t.Fatal("pas de remise à zéro à la minute")
	}
	v4 := l.GardeBoites(ip("198.51.100.8"))
	if !v4(BoitesPer48) || v4(1) {
		t.Fatal("IPv4 : plafond du bloc attendu")
	}
	for i := range BoitesPer48 / BoitesPer64 {
		if !l.GardeBoites(ip(fmt.Sprintf("2001:db8:3:%x::1", i)))(BoitesPer64) {
			t.Fatal("/64 du bloc refusé", i)
		}
	}
	if l.GardeBoites(ip("2001:db8:3:ffff::1"))(1) {
		t.Fatal("plafond du /48 dépassé")
	}
}

func BenchmarkGardeBoites(bm *testing.B) {
	now := t0
	l := newLim(&now)
	a := l.GardeBoites(ip("2001:db8:1:1::1"))
	for bm.Loop() {
		now = now.Add(20 * time.Millisecond)
		if !a(1) {
			bm.Fatal("refusé")
		}
	}
}

// Octets de fichiers réservés : comptés à part des messages, sous leurs propres plafonds ; un fichier de 5 Go passe.
func TestPlaceFichiers(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := l.AllowPlaceFichiers(ip("2001:db8:1:1::1"))
	rendre, ok := a(PlaceFichiersPer64Jour)
	if !ok {
		t.Fatal("plafond du /64 refusé")
	}
	if _, ok := l.AllowPlaceFichiers(ip("2001:db8:1:1::2"))(1); ok {
		t.Fatal("même /64 : compteur commun attendu")
	}
	if _, ok := l.AllowDepotOctets(ip("2001:db8:1:1::1"))(1); !ok {
		t.Fatal("les fichiers comptent dans les messages")
	}
	rendre()
	if _, ok := a(5 << 30); !ok {
		t.Fatal("fichier de 5 Go refusé")
	}
	b := l.AllowPlaceFichiers(ip("192.0.2.7"))
	if _, ok := b(PlaceFichiersPer48Jour); !ok {
		t.Fatal("IPv4 : plafond du /64 appliqué")
	}
	if _, ok := b(1); ok {
		t.Fatal("plafond du bloc dépassé")
	}
}
