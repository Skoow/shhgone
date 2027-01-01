package limits

import (
	"fmt"
	"net/netip"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/paris"
)

var t0 = time.Date(2026, 11, 4, 15, 30, 0, 0, paris.Lieu)

func ip(s string) netip.Addr { return netip.MustParseAddr(s) }

func newLim(now *time.Time) *Limiter { return New(func() time.Time { return *now }) }

func TestPrefixes(t *testing.T) {
	cases := []struct{ in, p64, p48 string }{
		{"1.2.3.4", "1.2.3.4", "1.2.3.4"},
		{"::ffff:1.2.3.4", "1.2.3.4", "1.2.3.4"},
		{"2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64", "2001:db8:1::/48"},
		{"fe80::1%eth0", "fe80::/64", "fe80::/48"},
	}
	for _, c := range cases {
		p64, p48 := Prefixes(ip(c.in))
		if p64 != c.p64 || p48 != c.p48 {
			t.Fatalf("Prefixes(%s) = %s, %s", c.in, p64, p48)
		}
	}
	if a, b := Prefixes(netip.Addr{}); a == "" || b == "" {
		t.Fatal("adresse invalide : préfixe vide")
	}
}

func TestKeyPseudonymous(t *testing.T) {
	now := t0
	l := newLim(&now)
	k64, k48 := l.Key(ip("2001:db8:1:2::1"))
	if len(k64) != 64 || len(k48) != 64 || k64 == k48 {
		t.Fatalf("clés : %q %q", k64, k48)
	}
	a, _ := l.Key(ip("2001:db8:1:2::ffff"))
	if a != k64 {
		t.Fatal("même /64, clés différentes")
	}
	if m, _ := l.Key(ip("::ffff:1.2.3.4")); m != func() string { k, _ := l.Key(ip("1.2.3.4")); return k }() {
		t.Fatal("IPv4 dans IPv6 traitée différemment")
	}
	now = t0.Add(24 * time.Hour)
	if b, _ := l.Key(ip("2001:db8:1:2::1")); b == k64 {
		t.Fatal("le secret du jour n'a pas tourné")
	}
}

func TestRequestRate(t *testing.T) {
	now := t0
	l := newLim(&now)
	if RequestsPerMin != 600 || RequestsPer48Min != 6000 {
		t.Fatal(RequestsPerMin, RequestsPer48Min)
	}
	for i := 0; i < RequestsPerMin; i++ {
		if !l.AllowRequest(ip(fmt.Sprintf("2001:db8::%x", i+1))) {
			t.Fatalf("requête %d refusée", i+1)
		}
	}
	if l.AllowRequest(ip("2001:db8::ffff")) {
		t.Fatal("601e requête du /64 acceptée")
	}
	if !l.AllowRequest(ip("1.2.3.4")) {
		t.Fatal("autre connexion refusée")
	}
	now = t0.Add(time.Minute)
	if !l.AllowRequest(ip("2001:db8::1")) {
		t.Fatal("pas de remise à zéro à la minute suivante")
	}
	if len(l.req) != 1 {
		t.Fatalf("compteurs de la minute passée conservés : %d", len(l.req))
	}
}

// Requêtes de segments à jeton valide : 1 500 par minute et par connexion compteur à
// part.
func TestSegmentRate(t *testing.T) {
	now := t0
	l := newLim(&now)
	for i := 0; i < SegmentsPerMin; i++ {
		if !l.AllowSegment(ip("2001:db8:1:4::1")) {
			t.Fatalf("segment %d refusé", i+1)
		}
	}
	if SegmentsPerMin != 1500 || l.AllowSegment(ip("2001:db8:1:4::1")) {
		t.Fatal("1 501ᵉ segment accepté")
	}
	if !l.AllowRequest(ip("2001:db8:1:4::1")) {
		t.Fatal("compteur général touché par les segments")
	}
	if !l.AllowSegment(ip("2001:db8:1:5::1")) {
		t.Fatal("autre connexion refusée")
	}
	now = now.Add(time.Minute)
	if !l.AllowSegment(ip("2001:db8:1:4::1")) {
		t.Fatal("pas de remise à zéro à la minute")
	}
}

// Les /64 d'un même /48 partagent un compteur de 15 000 segments par minute.
func TestSegmentRatePer48(t *testing.T) {
	now := t0
	l := newLim(&now)
	if SegmentsPer48Min != 15000 {
		t.Fatal(SegmentsPer48Min)
	}
	for p := 0; p < SegmentsPer48Min/SegmentsPerMin; p++ {
		a := ip(fmt.Sprintf("2001:db8:7:%x::1", p))
		for i := 0; i < SegmentsPerMin; i++ {
			if !l.AllowSegment(a) {
				t.Fatalf("/64 n° %d, segment %d refusé", p, i+1)
			}
		}
	}
	if l.AllowSegment(ip("2001:db8:7:ff::1")) {
		t.Fatal("/48 plein mais segment accepté depuis un /64 neuf")
	}
	if !l.AllowSegment(ip("2001:db8:8::1")) {
		t.Fatal("autre /48 refusé")
	}
	now = now.Add(time.Minute)
	if !l.AllowSegment(ip("2001:db8:7:ff::1")) {
		t.Fatal("pas de remise à zéro à la minute")
	}
}

// Point D8 du rapport de performance : SegmentsPerMin réglable (SHH_SEGMENTS_PER_MIN).
func TestSegmentRateReglable(t *testing.T) {
	now := t0
	l := newLim(&now)
	l.SetSegmentsPerMin(3)
	for range 3 {
		if !l.AllowSegment(ip("2001:db8:1:4::1")) {
			t.Fatal("refusé sous 3")
		}
	}
	if l.AllowSegment(ip("2001:db8:1:4::1")) {
		t.Fatal("4ᵉ accepté")
	}
	// /48 : 10 × 3.
	n := 0
	for p := range 20 {
		for range 3 {
			if l.AllowSegment(ip(fmt.Sprintf("2001:db8:9:%x::1", p))) {
				n++
			}
		}
	}
	if n != 30 {
		t.Fatal("/48 :", n)
	}
}

// Pages et fichiers du site : PagesPerMin par minute par /64, PagesPer48Min par /48 ou IPv4, à
// part des requêtes de l'API ; une autre adresse n'est pas touchée.
func TestAllowPage(t *testing.T) {
	if PagesPerMin != 1500 || PagesPer48Min != 15000 {
		t.Fatal(PagesPerMin, PagesPer48Min)
	}
	now := t0
	l := newLim(&now)
	allowN(t, "pages du /64", PagesPerMin, func() bool { return l.AllowPage(ip("2001:db8:7:1::1")) })
	if l.AllowPage(ip("2001:db8:7:1::2")) {
		t.Fatal("/64 plein : page servie")
	}
	if !l.AllowRequest(ip("2001:db8:7:1::1")) || !l.AllowPage(ip("2001:db8:7:2::1")) {
		t.Fatal("API ou autre /64 touché")
	}
	allowN(t, "pages de l'IPv4", PagesPer48Min, func() bool { return l.AllowPage(ip("198.51.100.7")) })
	if l.AllowPage(ip("198.51.100.7")) || !l.AllowPage(ip("198.51.100.8")) {
		t.Fatal("IPv4 : plafond du bloc attendu, autre adresse libre")
	}
	now = now.Add(time.Minute)
	if !l.AllowPage(ip("2001:db8:7:1::2")) {
		t.Fatal("minute suivante : toujours refusé")
	}
}

// Requêtes par bloc /48 : dix connexions d'un même /48 épuisent le bloc ; une onzième est
// refusée, un autre bloc n'est pas touché.
func TestAllowRequestPar48(t *testing.T) {
	now := t0
	l := newLim(&now)
	for s := 0; s < RequestsPer48Min/RequestsPerMin; s++ {
		for i := 0; i < RequestsPerMin; i++ {
			if !l.AllowRequest(ip(fmt.Sprintf("2001:db8:7:%x::1", s))) {
				t.Fatalf("connexion %d, requête %d refusée", s, i)
			}
		}
	}
	if l.AllowRequest(ip("2001:db8:7:ffff::1")) {
		t.Fatal("bloc /48 plein : requête acceptée")
	}
	if !l.AllowRequest(ip("2001:db8:8::1")) {
		t.Fatal("autre bloc refusé")
	}
	now = now.Add(time.Minute)
	if !l.AllowRequest(ip("2001:db8:7:ffff::1")) {
		t.Fatal("minute suivante : toujours refusé")
	}
}

// Vérifications de pseudo : 300 par heure et par connexion, 1 000 par /48, remises à zéro à l'heure.
func TestAllowPseudoAdresse(t *testing.T) {
	if PseudoAdressePer64 != 300 || PseudoAdressePer48 != 1000 {
		t.Fatal(PseudoAdressePer64, PseudoAdressePer48)
	}
	now := time.Date(2026, 11, 4, 10, 0, 0, 0, paris.Lieu)
	l := newLim(&now)
	for i := 0; i < PseudoAdressePer64; i++ {
		if !l.AllowPseudoAdresse(ip(fmt.Sprintf("2001:db8:7:1::%x", i+1))) {
			t.Fatalf("vérification %d refusée", i+1)
		}
	}
	if l.AllowPseudoAdresse(ip("2001:db8:7:1::ff")) {
		t.Fatal("301e vérification de l'heure acceptée")
	}
	for p := 2; p <= 3; p++ {
		for i := 0; i < PseudoAdressePer64; i++ {
			if !l.AllowPseudoAdresse(ip(fmt.Sprintf("2001:db8:7:%x::1", p))) {
				t.Fatalf("/64 n° %d, vérification %d refusée", p, i+1)
			}
		}
	}
	for range PseudoAdressePer48 % PseudoAdressePer64 {
		l.AllowPseudoAdresse(ip("2001:db8:7:4::1"))
	}
	if l.AllowPseudoAdresse(ip("2001:db8:7:ff::1")) {
		t.Fatal("/48 plein mais vérification acceptée")
	}
	now = time.Date(2026, 11, 4, 11, 0, 0, 0, paris.Lieu)
	if !l.AllowPseudoAdresse(ip("2001:db8:7:1::1")) {
		t.Fatal("pas remis à zéro à l'heure")
	}
}

// IPv4 : une adresse porte souvent toute une famille, une école ou un opérateur mobile ; seul le
// plafond du bloc vaut pour elle, pour les nombres (décision du propriétaire, 22 décembre 2026) ;
// les octets du jour gardent le plafond de la connexion.
func TestIPv4Partagee(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := ip("198.51.100.7")
	allowN(t, "requêtes", RequestsPer48Min, func() bool { return l.AllowRequest(a) })
	allowN(t, "segments", SegmentsPer48Min, func() bool { return l.AllowSegment(a) })
	allowN(t, "connexions", ConnexionsDebutPer48Minute, func() bool { return l.AllowConnexionDebut(a) })
	allowN(t, "points", 3*PointRafale, func() bool { return l.AllowPoint(a) })
	allowN(t, "comptes", InscriptionsPer48, func() bool {
		ok := l.PeutCreerCompte(a)
		if ok {
			l.NoterCompte(a)
		}
		return ok
	})
	allowN(t, "échecs", EchecsConnexionPer48, func() bool { _, ok := l.ReserverEchecConnexion(a); return ok })
	s := NewFairSlots(256, 16, 32)
	allowN(t, "places", 32, func() bool { _, err := s.Acquire(l.Key(a)); return err == nil })
}

// Un compte créé depuis a aujourd'hui, sans refus.
func creer(t *testing.T, l *Limiter, a string) {
	t.Helper()
	if !l.PeutCreerCompte(ip(a)) {
		t.Fatal("création refusée :", a)
	}
	l.NoterCompte(ip(a))
}

// ::ffff:a.b.c.d et a.b.c.d : le même compteur.
func TestIPv4DansIPv6(t *testing.T) {
	now := t0
	l := newLim(&now)
	for i := range InscriptionsPer48 {
		creer(t, l, []string{"1.2.3.4", "::ffff:1.2.3.4"}[i%2])
	}
	if l.PeutCreerCompte(ip("::ffff:1.2.3.4")) || l.PeutCreerCompte(ip("1.2.3.4")) || !l.PeutCreerCompte(ip("1.2.3.5")) {
		t.Fatal("contournement par IPv4 dans IPv6, ou autre adresse refusée")
	}
}

// Point 14 (4 décembre) : le jour des compteurs est celui de Paris, quel que soit le fuseau de
// l'horloge, dernier dimanche de mars (23 h) et d'octobre (25 h) compris.
func TestJourDeParis(t *testing.T) {
	for _, c := range []struct {
		nom                string
		debut, veille, fin time.Time // ouverture du jour, juste avant le suivant, minuit suivant
		duree              time.Duration
	}{
		{"novembre, horloge à New York", time.Date(2026, 11, 4, 18, 0, 0, 0, time.FixedZone("EST", -5*3600)),
			time.Date(2026, 11, 5, 22, 59, 59, 0, time.UTC), time.Date(2026, 11, 5, 23, 0, 0, 0, time.UTC), 24 * time.Hour},
		{"mars", time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC), time.Date(2026, 3, 29, 21, 59, 59, 0, time.UTC),
			time.Date(2026, 3, 29, 22, 0, 0, 0, time.UTC), 23 * time.Hour},
		{"octobre", time.Date(2026, 10, 24, 22, 0, 0, 0, time.UTC), time.Date(2026, 10, 25, 22, 59, 59, 0, time.UTC),
			time.Date(2026, 10, 25, 23, 0, 0, 0, time.UTC), 25 * time.Hour},
	} {
		now := c.debut
		l := newLim(&now)
		for range InscriptionsPer48 {
			creer(t, l, "1.2.3.4")
		}
		cle, _ := l.Key(ip("1.2.3.4"))
		if d := l.JourRetry(); d != c.duree {
			t.Fatalf("%s : %v avant minuit, attendu %v", c.nom, d, c.duree)
		}
		now = c.veille
		if l.PeutCreerCompte(ip("1.2.3.4")) || l.JourRetry() != time.Second {
			t.Fatalf("%s : remis à zéro avant minuit", c.nom)
		}
		now = c.fin
		if k, _ := l.Key(ip("1.2.3.4")); !l.PeutCreerCompte(ip("1.2.3.4")) || k == cle || len(l.insc64)+len(l.insc48) != 0 {
			t.Fatalf("%s : compteurs ou secret de la veille gardés", c.nom)
		}
		// Horloge ramenée de 3 s juste après minuit (NTP) : le jour ouvert continue.
		creer(t, l, "1.2.3.4")
		now = c.fin.Add(-3 * time.Second)
		if l.JourRetry(); len(l.insc48) != 1 {
			t.Fatalf("%s : le jour recommence", c.nom)
		}
	}
}

// En parallèle, jamais plus que le plafond.
func TestConcurrent(t *testing.T) {
	now := t0
	l := newLim(&now)
	var n atomic.Int64
	var wg sync.WaitGroup
	for range 50 {
		wg.Go(func() {
			for range RequestsPerMin / 10 {
				if l.AllowRequest(ip("2001:db8::1")) {
					n.Add(1)
				}
			}
		})
	}
	wg.Wait()
	if n.Load() != RequestsPerMin {
		t.Fatal(n.Load())
	}
}

// TestMinuteRetry : délai jusqu'à la minute suivante.
func TestMinuteRetry(t *testing.T) {
	now := time.Date(2026, 11, 20, 10, 0, 15, 0, time.UTC)
	l := newLim(&now)
	if d := l.MinuteRetry(); d != 45*time.Second {
		t.Fatal(d)
	}
	now = now.Add(45 * time.Second)
	if d := l.MinuteRetry(); d != time.Minute {
		t.Fatal(d)
	}
}

// Segments du jour : une adresse ne prend pas la ligne toute la journée, même sous son plafond de la minute.
func TestSegmentsParJour(t *testing.T) {
	now := t0
	l := newLim(&now)
	epuiser := func(a string, jour int) {
		t.Helper()
		for i := range jour {
			if i%SegmentsPerMin == 0 {
				now = now.Add(time.Minute)
			}
			if !l.AllowSegment(ip(a)) {
				t.Fatalf("%s : segment %d refusé", a, i+1)
			}
		}
		now = now.Add(time.Minute)
		if l.AllowSegment(ip(a)) {
			t.Fatal(a, ": plafond du jour dépassé")
		}
	}
	epuiser("2001:db8:1:4::1", SegmentsPer64Jour)
	if !l.AllowSegment(ip("2001:db8:1:5::1")) {
		t.Fatal("autre /64 refusé")
	}
	epuiser("192.0.2.7", SegmentsPer48Jour)
	now = paris.ProchainMinuit(now)
	if !l.AllowSegment(ip("2001:db8:1:4::1")) || !l.AllowSegment(ip("192.0.2.7")) {
		t.Fatal("pas de remise à zéro à minuit")
	}
}
