package limits

import (
	"errors"
	"fmt"
	"net/netip"
	"reflect"
	"strings"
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

// D42-104 (5 décembre) : plus de nombre de partages gratuits par jour ; seul le volume du jour
// (BytesPer64 par connexion, BytesPer48 par /48) borne, jusqu'à minuit à Paris.
func TestFreeVolumeNoCount(t *testing.T) {
	if BytesPer64 != 4<<30 || BytesPer48 != 12<<30 {
		t.Fatal(BytesPer64, BytesPer48)
	}
	now := t0
	l := newLim(&now)
	for i := 0; i < 20; i++ {
		// Deux adresses du même /64 partagent le compteur ; 20 petits partages passent, chacun
		// compté PartageMin (D42-104).
		addr := ip(fmt.Sprintf("2001:db8:0:1::%x", i+1))
		if ok, _ := l.AllowCreate(addr, 1); !ok {
			t.Fatalf("création %d refusée", i+1)
		}
	}
	if ok, _ := l.AllowCreate(ip("2001:db8:0:1::ab"), BytesPer64-20*PartageMin); !ok {
		t.Fatal("reste du volume du jour refusé")
	}
	ok, ra := l.AllowCreate(ip("2001:db8:0:1::abcd"), 1)
	if ok || ra <= 0 {
		t.Fatalf("volume du jour dépassé : ok=%v retryAfter=%v", ok, ra)
	}
	want := time.Date(2026, 11, 5, 0, 0, 0, 0, paris.Lieu).Sub(t0)
	if ra != want {
		t.Fatalf("retryAfter = %v, attendu %v", ra, want)
	}
	// Un autre /64 n'est pas touché.
	if ok, _ := l.AllowCreate(ip("2001:db8:0:2::1"), 1); !ok {
		t.Fatal("autre /64 refusé")
	}
}

func TestIPv4MappedSharesCounter(t *testing.T) {
	now := t0
	l := newLim(&now)
	for i := 0; i < 4; i++ {
		a := "1.2.3.4"
		if i%2 == 1 {
			a = "::ffff:1.2.3.4"
		}
		if ok, _ := l.AllowCreate(ip(a), BytesPer64/4); !ok {
			t.Fatalf("création %d refusée", i+1)
		}
	}
	if ok, _ := l.AllowCreate(ip("::ffff:1.2.3.4"), 1); ok {
		t.Fatal("contournement par IPv4 dans IPv6")
	}
	if ok, _ := l.AllowCreate(ip("1.2.3.5"), 1); !ok {
		t.Fatal("autre IPv4 refusée")
	}
}

func TestBytesPerDay(t *testing.T) {
	now := t0
	l := newLim(&now)
	// D42-104 : 4 Gio utiles par jour et par connexion (deux partages de 2 Gio).
	for i := 0; i < 2; i++ {
		if ok, _ := l.AllowCreate(ip("1.2.3.4"), 32768*65536); !ok {
			t.Fatalf("envoi %d refusé", i+1)
		}
	}
	if ok, ra := l.AllowCreate(ip("1.2.3.4"), 32768*65536); ok || ra <= 0 {
		t.Fatalf("3ᵉ partage de 2 Gio : ok=%v retryAfter=%v", ok, ra)
	}
	// Un partage de 3 Gio, puis 2 Gio : refusé par les octets.
	l2 := newLim(&now)
	if ok, _ := l2.AllowCreate(ip("5.6.7.8"), 3<<30); !ok {
		t.Fatal("partage de 3 Gio refusé")
	}
	if ok, _ := l2.AllowCreate(ip("5.6.7.8"), 2<<30); ok {
		t.Fatal("partage au-delà de 4 Gio accepté")
	}
	if ok, _ := l2.AllowCreate(ip("5.6.7.8"), 1<<30); !ok {
		t.Fatal("dernier Gio du jour refusé")
	}
}

func TestRefusalDoesNotCount(t *testing.T) {
	now := t0
	l := newLim(&now)
	if ok, _ := l.AllowCreate(ip("1.2.3.4"), BytesPer64+1); ok {
		t.Fatal("4 Gio + 1 octet accepté")
	}
	if ok, _ := l.AllowCreate(ip("1.2.3.4"), -1); ok {
		t.Fatal("taille négative acceptée")
	}
	if ok, _ := l.AllowCreate(ip("1.2.3.4"), 1<<62); ok {
		t.Fatal("taille énorme acceptée")
	}
	// Les refus n'ont rien consommé : les 4 Gio du jour restent possibles.
	for i := 0; i < 4; i++ {
		if ok, _ := l.AllowCreate(ip("1.2.3.4"), BytesPer64/4); !ok {
			t.Fatalf("création %d refusée", i+1)
		}
	}
}

func TestDailyReset(t *testing.T) {
	now := t0
	l := newLim(&now)
	for i := 0; i < 4; i++ {
		l.AllowCreate(ip("1.2.3.4"), BytesPer64/4)
	}
	if ok, _ := l.AllowCreate(ip("1.2.3.4"), 1); ok {
		t.Fatal("octet de plus que le volume du jour accepté")
	}
	now = time.Date(2026, 11, 4, 23, 59, 59, 0, paris.Lieu)
	if ok, ra := l.AllowCreate(ip("1.2.3.4"), 1); ok || ra != time.Second {
		t.Fatalf("avant minuit : ok=%v retryAfter=%v", ok, ra)
	}
	now = time.Date(2026, 11, 5, 0, 0, 0, 0, paris.Lieu)
	if ok, _ := l.AllowCreate(ip("1.2.3.4"), 1); !ok {
		t.Fatal("pas de remise à zéro le lendemain")
	}
	if len(l.count64) != 1 || len(l.count48) != 1 || len(l.bytes64) != 1 {
		t.Fatal("anciens compteurs conservés")
	}
}

// Point 14 (4 décembre) : le jour des compteurs est celui de Paris (Europe/Paris), quel que
// soit le fuseau de l'horloge : 23 h 30 UTC le 4 novembre = 0 h 30 le 5 à Paris (jour neuf) ;
// 22 h 30 UTC = 23 h 30 à Paris (encore 30 min).
func TestResetAtParisMidnight(t *testing.T) {
	now := time.Date(2026, 11, 4, 23, 30, 0, 0, time.UTC)
	l := newLim(&now)
	if _, ra := l.AllowCreate(ip("1.2.3.4"), BytesPer64+1); ra != 23*time.Hour+30*time.Minute {
		t.Fatalf("retryAfter = %v", ra)
	}
	now = time.Date(2026, 11, 4, 22, 30, 0, 0, time.UTC)
	l = newLim(&now)
	if _, ra := l.AllowCreate(ip("1.2.3.4"), BytesPer64+1); ra != 30*time.Minute {
		t.Fatalf("retryAfter = %v", ra)
	}
	// Une horloge dans un autre fuseau ne change rien.
	now = time.Date(2026, 11, 4, 18, 30, 0, 0, time.FixedZone("EST", -5*3600)) // 23:30 UTC
	l = newLim(&now)
	if _, ra := l.AllowCreate(ip("1.2.3.4"), BytesPer64+1); ra != 23*time.Hour+30*time.Minute {
		t.Fatalf("retryAfter (EST) = %v", ra)
	}
}

// Changements d'heure : remise à zéro à minuit à Paris le dernier dimanche de mars (jour de
// 23 h) et d'octobre (jour de 25 h) ; jamais à minuit à Paris ni 24 h après le minuit précédent.
func TestResetChangementDHeure(t *testing.T) {
	for _, c := range []struct {
		nom                string
		debut, veille, fin time.Time // minuit qui ouvre le jour, juste avant le suivant, minuit suivant
		duree              time.Duration
	}{
		{"mars", time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC), time.Date(2026, 3, 29, 21, 59, 59, 0, time.UTC),
			time.Date(2026, 3, 29, 22, 0, 0, 0, time.UTC), 23 * time.Hour},
		{"octobre", time.Date(2026, 10, 24, 22, 0, 0, 0, time.UTC), time.Date(2026, 10, 25, 22, 59, 59, 0, time.UTC),
			time.Date(2026, 10, 25, 23, 0, 0, 0, time.UTC), 25 * time.Hour},
	} {
		now := c.debut
		l := newLim(&now)
		if ok, _ := l.AllowCreate(ip("1.2.3.4"), BytesPer64); !ok {
			t.Fatalf("%s : volume du jour refusé", c.nom)
		}
		if ok, ra := l.AllowCreate(ip("1.2.3.4"), 1); ok || ra != c.duree {
			t.Fatalf("%s : à minuit, ok=%v retryAfter=%v, attendu %v", c.nom, ok, ra, c.duree)
		}
		// Minuit UTC, puis 24 h après le minuit de Paris : toujours le même jour à Paris.
		for _, at := range []time.Time{time.Date(c.debut.Year(), c.debut.Month(), c.debut.Day()+1, 0, 0, 0, 0, time.UTC), c.veille} {
			now = at
			if ok, ra := l.AllowCreate(ip("1.2.3.4"), 1); ok || ra != c.fin.Sub(at) {
				t.Fatalf("%s, %v : ok=%v retryAfter=%v", c.nom, at, ok, ra)
			}
		}
		now = c.fin
		if ok, _ := l.AllowCreate(ip("1.2.3.4"), 1); !ok {
			t.Fatalf("%s : pas de remise à zéro à minuit à Paris", c.nom)
		}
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

func TestConcurrent(t *testing.T) {
	now := t0
	l := newLim(&now)
	done := make(chan bool, 50)
	for i := 0; i < 50; i++ {
		go func() {
			ok, _ := l.AllowCreate(ip("1.2.3.4"), BytesPer64/4)
			l.AllowRequest(ip("1.2.3.4"))
			done <- ok
		}()
	}
	n := 0
	for i := 0; i < 50; i++ {
		if <-done {
			n++
		}
	}
	// En parallèle, une création peut être refusée parce que PendingPer64 envois de la même
	// connexion sont déjà en cours (§29.5) : le nombre accepté dépend de l'ordonnancement. L'invariant
	// est le volume du jour (D42-104) : jamais plus de 4 partages d'un quart de BytesPer64, et
	// exactement 4 une fois les places libérées.
	const parJour = 4
	if n < 1 || n > parJour {
		t.Fatalf("%d créations acceptées en parallèle, attendu entre 1 et %d", n, parJour)
	}
	for {
		ok, _ := l.AllowCreate(ip("1.2.3.4"), BytesPer64/4)
		if !ok {
			break
		}
		if n++; n > parJour {
			t.Fatalf("volume du jour dépassé : %d créations", n)
		}
	}
	if n != parJour {
		t.Fatalf("%d créations au total, attendu %d", n, parJour)
	}
}

// Anti-saturation : 12 Gio utiles par jour et par /48, en plus des 4 Gio par /64.
func TestBytesPer48(t *testing.T) {
	now := t0
	l := newLim(&now)
	if BytesPer48 != 12<<30 {
		t.Fatal("BytesPer48", BytesPer48)
	}
	const gib = 2 * 16384 * 65536 // 2 Gio
	for i := 0; i < 6; i++ {
		a := ip(fmt.Sprintf("2001:db8:1:%x::1", i)) // six /64 du même /48
		if ok, _ := l.AllowCreate(a, gib); !ok {
			t.Fatalf("lien %d refusé", i+1)
		}
	}
	if ok, ra := l.AllowCreate(ip("2001:db8:1:ff::1"), 1); ok || ra <= 0 {
		t.Fatalf("12 Gio + 1 octet par /48 : ok=%v retryAfter=%v", ok, ra)
	}
	if ok, _ := l.AllowCreate(ip("2001:db8:2::1"), gib); !ok {
		t.Fatal("autre /48 refusé")
	}
	// Un refus par /48 ne consomme rien sur le /64.
	if ok, _ := l.AllowCreate(ip("2001:db8:1:ff::1"), 1); ok {
		t.Fatal("toujours refusé")
	}
	now = now.Add(24 * time.Hour)
	if ok, _ := l.AllowCreate(ip("2001:db8:1:ff::1"), gib); !ok {
		t.Fatal("remise à zéro quotidienne")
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

var testUploadN atomic.Int64

// AllowCreate (tests) : une création réservée puis finalisée aussitôt.
func (l *Limiter) AllowCreate(ip netip.Addr, bytes int64) (bool, time.Duration) {
	id := fmt.Sprintf("test-%d", testUploadN.Add(1))
	ra, err := l.BeginUpload(ip, id, bytes)
	if err != nil {
		return false, ra
	}
	l.FinishUpload(id, ip)
	return true, 0
}

// Spec §29.5 : quotas débités à la finalisation (un envoi abandonné ne les consomme pas),
// création refusée quand ils sont atteints, envois en cours bornés (PendingPer64, PendingPer48),
// octets abandonnés débités à l'effacement (12 Gio par jour, puis 429).
func TestUploadQuotas(t *testing.T) {
	const gib = 1 << 30
	t.Run("volume du jour finalisé, puis refus jusqu'à minuit à Paris", func(t *testing.T) {
		l := New(fixed(time.Date(2026, 11, 5, 10, 0, 0, 0, paris.Lieu)))
		if ok, _ := l.AllowCreate(ip("2001:db8:1:4::1"), BytesPer64); !ok {
			t.Fatal("volume du jour refusé")
		}
		ra, err := l.BeginUpload(ip("2001:db8:1:4::1"), "x", 1)
		if !errors.Is(err, ErrQuota) || ra != 14*time.Hour {
			t.Fatal(ra, err)
		}
	})
	t.Run("envoi abandonné ou annulé sans octet reçu : sa réservation est rendue", func(t *testing.T) {
		l := New(fixed(time.Date(2026, 11, 5, 10, 0, 0, 0, paris.Lieu)))
		for i := 0; i < 9; i++ {
			id := fmt.Sprint("a", i)
			if _, err := l.BeginUpload(ip("2001:db8:1:4::1"), id, 1); err != nil {
				t.Fatal(i, err)
			}
			if i%2 == 0 {
				l.AbandonUpload(id)
			} else {
				l.CancelUpload(id)
			}
		}
		if ok, _ := l.AllowCreate(ip("2001:db8:1:4::1"), BytesPer64); !ok {
			t.Fatal("quota consommé par des envois non finalisés")
		}
	})
	t.Run("5 envois en cours par connexion, 15 par /48", func(t *testing.T) {
		if PendingPer64 != 5 || PendingPer48 != 15 {
			t.Fatal(PendingPer64, PendingPer48)
		}
		l := New(fixed(time.Date(2026, 11, 5, 10, 0, 0, 0, paris.Lieu)))
		for i := range PendingPer64 {
			if _, err := l.BeginUpload(ip("2001:db8:1:4::1"), fmt.Sprint("p", i+1), 1); err != nil {
				t.Fatal(err)
			}
		}
		if ra, err := l.BeginUpload(ip("2001:db8:1:4::1"), "p-de-trop", 1); !errors.Is(err, ErrQuota) || ra != time.Minute {
			t.Fatal(ra, err)
		}
		l.FinishUpload("p1", ip("2001:db8:1:4::1"))
		if _, err := l.BeginUpload(ip("2001:db8:1:4::1"), "p-de-trop", 1); err != nil {
			t.Fatal("place libérée par la finalisation", err)
		}
		for i := 0; i < PendingPer48; i++ {
			if _, err := l.BeginUpload(ip(fmt.Sprintf("2001:db8:9:%x::1", i)), fmt.Sprint("q", i), 1); err != nil {
				t.Fatal(i, err)
			}
		}
		if _, err := l.BeginUpload(ip("2001:db8:9:ff::1"), "q-de-trop", 1); !errors.Is(err, ErrQuota) {
			t.Fatal(err)
		}
	})
	t.Run("octets abandonnés : 12 Gio par jour, puis 429", func(t *testing.T) {
		l := New(fixed(time.Date(2026, 11, 5, 10, 0, 0, 0, paris.Lieu)))
		for i := 0; i < 12; i++ {
			id := fmt.Sprint("g", i)
			if _, err := l.BeginUpload(ip("2001:db8:1:4::1"), id, gib); err != nil {
				t.Fatal(i, err)
			}
			l.AbandonUpload(id)
		}
		if _, err := l.BeginUpload(ip("2001:db8:1:4::1"), "g12", 1); !errors.Is(err, ErrQuota) {
			t.Fatal("13ᵉ Gio abandonné accepté", err)
		}
		if _, err := l.BeginUpload(ip("2001:db8:1:5::1"), "autre", 1); err != nil {
			t.Fatal("autre connexion touchée", err)
		}
	})
	t.Run("deux partages de 2 Gio finalisés, le 3ᵉ refusé ; un de 3 Gio, puis 2 Gio refusés (4 Gio par jour)", func(t *testing.T) {
		l := New(fixed(time.Date(2026, 11, 5, 10, 0, 0, 0, paris.Lieu)))
		for i := 0; i < 2; i++ {
			id := fmt.Sprint("b", i)
			if _, err := l.BeginUpload(ip("2001:db8:1:4::1"), id, 2*gib); err != nil {
				t.Fatal(i, err)
			}
			l.FinishUpload(id, ip("2001:db8:1:4::1"))
		}
		if ra, err := l.BeginUpload(ip("2001:db8:1:4::1"), "b3", 2*gib); !errors.Is(err, ErrQuota) || ra <= 0 {
			t.Fatal("3ᵉ partage de 2 Gio accepté", ra, err)
		}
		if _, err := l.BeginUpload(ip("2001:db8:5:6::1"), "c0", 3*gib); err != nil {
			t.Fatal(err)
		}
		l.FinishUpload("c0", ip("2001:db8:5:6::1"))
		if _, err := l.BeginUpload(ip("2001:db8:5:6::1"), "c1", 2*gib); !errors.Is(err, ErrQuota) {
			t.Fatal("partage au-delà de 4 Gio accepté", err)
		}
	})
	t.Run("id déjà en cours : ErrDuplicate, ses octets comptés (sonde), l'envoi existant intact", func(t *testing.T) {
		l := New(fixed(time.Date(2026, 11, 5, 10, 0, 0, 0, paris.Lieu)))
		if _, err := l.BeginUpload(ip("2001:db8:1:4::1"), "d", 1); err != nil {
			t.Fatal(err)
		}
		for i := 0; i < 4; i++ {
			if _, err := l.BeginUpload(ip("2001:db8:5:6::1"), "d", BytesPer64/4); !errors.Is(err, ErrDuplicate) {
				t.Fatal(i, err)
			}
		}
		if _, err := l.BeginUpload(ip("2001:db8:5:6::1"), "d", 1); !errors.Is(err, ErrQuota) {
			t.Fatal("sonde de trop : le quota devrait être épuisé", err)
		}
		if ok, _ := l.AllowCreate(ip("2001:db8:5:6::1"), 1); ok {
			t.Fatal("les sondes ne comptent pas dans le quota")
		}
		for i := range PendingPer64 - 1 {
			if _, err := l.BeginUpload(ip("2001:db8:1:4::1"), fmt.Sprint("e", i), 1); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := l.BeginUpload(ip("2001:db8:1:4::1"), "f", 1); !errors.Is(err, ErrQuota) {
			t.Fatal("l'envoi d est toujours en cours", err)
		}
	})
	t.Run("minuit : envois en cours gardés (places et octets), envois terminés oubliés", func(t *testing.T) {
		c := &stepClock{t: time.Date(2026, 11, 5, 23, 59, 0, 0, paris.Lieu)}
		l := New(c.Now)
		for i := range PendingPer64 {
			if _, err := l.BeginUpload(ip("2001:db8:1:4::1"), fmt.Sprint("m", i+1), 1); err != nil {
				t.Fatal(err)
			}
		}
		c.t = c.t.Add(2 * time.Minute)
		if ra, err := l.BeginUpload(ip("2001:db8:1:4::1"), "m-de-trop", 1); !errors.Is(err, ErrQuota) || ra != pendingRetry {
			t.Fatal("envoi en cours de trop accepté après minuit", ra, err)
		}
		l.FinishUpload("m1", ip("2001:db8:1:4::1")) // toujours connu après minuit : sa place est rendue
		if _, err := l.BeginUpload(ip("2001:db8:1:4::1"), "m-de-trop", 1); err != nil {
			t.Fatal(err)
		}
	})
}

// Minuit à Paris : un envoi en cours à minuit reste compté le lendemain (création, octets,
// place d'envoi en cours) sous sa clé de la veille, retrouvée par le
// secret de la veille, gardé en mémoire tant qu'un tel envoi vit. Les envois terminés la
// veille, eux, sont oubliés à minuit comme avant.
func TestMidnightCarriesInFlightUploads(t *testing.T) {
	const gib = int64(1) << 30
	eve := time.Date(2026, 11, 5, 23, 59, 0, 0, paris.Lieu)
	t.Run("octets d'un envoi en cours comptés le lendemain, Reserve et Receive aussi", func(t *testing.T) {
		now := eve
		l := newLim(&now)
		if _, err := l.BeginUpload(ip("2001:db8:1:1::1"), "a", gib); err != nil {
			t.Fatal(err)
		}
		if _, err := l.BeginUpload(ip("2001:db8:1:1::1"), "fini", 3*gib); err != nil {
			t.Fatal(err)
		}
		l.FinishUpload("fini", ip("1.2.3.4")) // terminé la veille : oublié à minuit
		now = now.Add(2 * time.Minute)
		if _, err := l.Reserve("a", 3*gib); err != nil {
			t.Fatal("grow d'un envoi de la veille", err)
		}
		if ra, err := l.BeginUpload(ip("2001:db8:1:1::2"), "b", 2*gib); !errors.Is(err, ErrQuota) || ra <= pendingRetry {
			t.Fatal("3 Gio en cours depuis la veille + 2 Gio acceptés", ra, err)
		}
		// Même /48, autres /64 : le bloc compte aussi l'envoi de la veille (12 Gio par /48).
		for i, id := range []string{"c", "e"} {
			if _, err := l.BeginUpload(ip(fmt.Sprintf("2001:db8:1:%d::1", i+2)), id, 4*gib); err != nil {
				t.Fatal(id, err)
			}
			l.FinishUpload(id, ip("1.2.3.4"))
		}
		if _, err := l.BeginUpload(ip("2001:db8:1:4::1"), "d", 2*gib); !errors.Is(err, ErrQuota) {
			t.Fatal("/48 : 3 Gio de la veille + 8 Gio + 2 Gio acceptés", err)
		}
		if _, err := l.BeginUpload(ip("2001:db8:1:1::2"), "b", gib); err != nil {
			t.Fatal("3 Gio en cours + 1 Gio refusé", err)
		}
		if _, err := l.Receive("a", 4*gib); err != nil {
			t.Fatal(err)
		}
		// Le morceau du manifeste (64 Kio) n'est pas compté.
		if ra, err := l.Receive("a", ManifestChunk+1); !errors.Is(err, ErrQuota) || ra <= 0 {
			t.Fatal("octets reçus par un envoi de la veille non comptés", ra, err)
		}
	})
	t.Run("le secret de la veille est jeté dès le dernier envoi de la veille terminé", func(t *testing.T) {
		now := eve
		l := newLim(&now)
		old := l.secret
		for _, id := range []string{"a", "b"} {
			if _, err := l.BeginUpload(ip("1.2.3.4"), id, 2*gib); err != nil {
				t.Fatal(err)
			}
		}
		now = now.Add(2 * time.Minute)
		l.Key(ip("1.2.3.4")) // rotation
		if string(l.prev) != string(old) || string(l.secret) == string(old) {
			t.Fatal("secret de la veille non gardé pendant un envoi en cours")
		}
		l.AbandonUpload("a")
		if l.prev == nil {
			t.Fatal("secret de la veille jeté alors qu'un envoi de la veille vit encore")
		}
		l.FinishUpload("b", ip("1.2.3.4"))
		if l.prev != nil {
			t.Fatal("secret de la veille gardé sans envoi de la veille")
		}
		// B, fini aujourd'hui, compte dans les quotas du jour
		// sous la clé du jour (création et octets, par connexion et par bloc : 4 entrées) ;
		// plus rien sous la clé de la veille.
		if n := len(l.count64) + len(l.count48) + len(l.bytes64) + len(l.bytes48) + len(l.uploads) +
			len(l.pend64) + len(l.pend48) + len(l.aband64) + len(l.aband48); n != 4 {
			t.Fatal("compteurs après le report", n)
		}
		k64, _ := l.Key(ip("1.2.3.4"))
		if l.count64[k64] != 1 || l.bytes64[k64] != 2*gib {
			t.Fatal("envoi b non compté sous la clé du jour", l.count64[k64], l.bytes64[k64])
		}
		if _, err := l.BeginUpload(ip("1.2.3.4"), "c", 3*gib); !errors.Is(err, ErrQuota) {
			t.Fatal("2 Gio finis aujourd'hui + 3 Gio acceptés", err)
		}
		if _, err := l.BeginUpload(ip("1.2.3.4"), "c", 2*gib); err != nil {
			t.Fatal(err)
		}
	})
	t.Run("aucun envoi en cours à minuit : aucun secret gardé", func(t *testing.T) {
		now := eve
		l := newLim(&now)
		if _, err := l.BeginUpload(ip("1.2.3.4"), "a", gib); err != nil {
			t.Fatal(err)
		}
		l.FinishUpload("a", ip("1.2.3.4"))
		now = now.Add(2 * time.Minute)
		l.Key(ip("1.2.3.4"))
		if l.prev != nil {
			t.Fatal("secret de la veille gardé sans envoi en cours")
		}
	})
	t.Run("un envoi de la veille jamais terminé est oublié après la vie maximale d'un envoi", func(t *testing.T) {
		now := eve
		l := newLim(&now)
		for _, id := range []string{"a", "b"} {
			if _, err := l.BeginUpload(ip("1.2.3.4"), id, 2*gib); err != nil {
				t.Fatal(err)
			}
		}
		now = eve.Add(UploadLife - time.Second)
		if _, err := l.BeginUpload(ip("1.2.3.4"), "c", 1); !errors.Is(err, ErrQuota) || l.prev == nil {
			t.Fatal("envois de la veille oubliés trop tôt", err)
		}
		now = eve.Add(UploadLife)
		if _, err := l.BeginUpload(ip("1.2.3.4"), "c", 4*gib); err != nil {
			t.Fatal(err)
		}
		if l.prev != nil || len(l.uploads) != 1 || len(l.pend64) != 1 || len(l.bytes64) != 1 {
			t.Fatal("secret ou compteurs de la veille gardés", len(l.uploads), len(l.pend64), len(l.bytes64))
		}
		l.FinishUpload("a", ip("1.2.3.4")) // oublié : ignoré
	})
	t.Run("deux minuits : un envoi de l'avant-veille n'est pas gardé", func(t *testing.T) {
		now := eve
		l := newLim(&now)
		if _, err := l.BeginUpload(ip("1.2.3.4"), "a", gib); err != nil {
			t.Fatal(err)
		}
		now = eve.Add(48 * time.Hour)
		l.Key(ip("1.2.3.4"))
		if l.prev != nil || len(l.uploads) != 0 {
			t.Fatal("envoi de l'avant-veille gardé")
		}
	})
}

func fixed(t time.Time) func() time.Time { return func() time.Time { return t } }

type stepClock struct{ t time.Time }

func (c *stepClock) Now() time.Time { return c.t }

// Spec §9.5, §35.1 : chaque compteur est vide après sa durée de vie (horloge
// injectée) : ceux de la minute à la minute suivante, ceux du jour à minuit à Paris ; une place
// de transfert est rendue à la fin du transfert. Un envoi encore en
// cours à minuit reste compté jusqu'à sa fin (6 h 15 au plus), avec le secret de la veille.
func TestCountersEmptyAfterRotation(t *testing.T) {
	now := time.Date(2026, 11, 4, 23, 58, 10, 0, paris.Lieu)
	l := newLim(&now)
	lens := func() (minute, day int) {
		l.mu.Lock()
		defer l.mu.Unlock()
		l.rotateLocked(now)
		minute = len(l.req) + len(l.seg) + len(l.seg48)
		day = len(l.count64) + len(l.count48) + len(l.bytes64) + len(l.bytes48) + len(l.uploads) +
			len(l.pend64) + len(l.pend48) + len(l.aband64) + len(l.aband48)
		return
	}
	for i, a := range []string{"2001:db8:1:1::1", "2001:db8:2:1::1", "198.51.100.9"} {
		l.AllowRequest(ip(a))
		l.AllowSegment(ip(a))
		if _, err := l.BeginUpload(ip(a), fmt.Sprintf("id-%d", i), 1<<20); err != nil {
			t.Fatal(err)
		}
	}
	l.AbandonUpload("id-0")
	l.FinishUpload("id-1", ip("1.2.3.4"))
	if m, d := lens(); m == 0 || d == 0 {
		t.Fatal("compteurs non remplis", m, d)
	}
	now = now.Add(time.Minute) // 23:59:10
	if m, d := lens(); m != 0 || d == 0 {
		t.Fatal("minute", m, d)
	}
	now = time.Date(2026, 11, 5, 0, 0, 0, 0, paris.Lieu) // minuit à Paris
	// Seul l'envoi encore en cours (id-2) reste compté : lui-même, sa création, ses octets et
	// sa place, par connexion et par bloc (7 entrées), sous le secret de la veille.
	if m, d := lens(); m != 0 || d != 7 || l.prev == nil {
		t.Fatal("minuit à Paris", m, d)
	}
	l.FinishUpload("id-2", ip("198.51.100.9"))
	// Fini aujourd'hui, id-2 compte sous la clé du jour (création et octets, par
	// connexion et par bloc : 4 entrées), jusqu'au prochain minuit ; le secret de la veille est jeté.
	if m, d := lens(); m != 0 || d != 4 || l.prev != nil {
		t.Fatal("après le dernier envoi de la veille", m, d)
	}
	s := NewSlots(3, 2, 3)
	rel, err := s.Acquire("a", "b")
	if err != nil || s.Len() != 1 {
		t.Fatal(err, s.Len())
	}
	rel()
	s.mu.Lock()
	n := len(s.c64) + len(s.c48)
	s.mu.Unlock()
	if s.Len() != 0 || n != 0 {
		t.Fatal("place non rendue", s.Len(), n)
	}
}

// Envoi dès l'ajout (spec §41.14) : les octets reçus comptent au quota du jour, même
// effacés ou abandonnés ; la réservation (création, grow) est débitée d'avance et couvre
// les octets reçus jusqu'à elle (compte = max(réservé, reçus)).
func TestReceivedBytesCount(t *testing.T) {
	now := t0
	l := newLim(&now)
	const gib = int64(1) << 30
	if _, err := l.BeginUpload(ip("1.2.3.4"), "a", 0); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 3; i++ {
		if _, err := l.Receive("a", gib); err != nil {
			t.Fatal(i, err)
		}
	}
	l.AbandonUpload("a") // reçus puis abandonnés : toujours comptés
	if _, err := l.BeginUpload(ip("1.2.3.4"), "b", 0); err != nil {
		t.Fatal(err)
	}
	if _, err := l.Receive("b", gib/2); err != nil {
		t.Fatal(err)
	}
	if ra, err := l.Receive("b", gib); !errors.Is(err, ErrQuota) || ra <= 0 {
		t.Fatal("au-delà de 4 Gio reçus", ra, err)
	}
	// Envoi inconnu (fini, abandonné, plus vieux qu'UploadLife) : refusé, jamais gratuit
	// (un jeton d'envoi finalisé lisait des Gio hors quota).
	if _, err := l.Receive("inconnu", gib); !errors.Is(err, ErrQuota) {
		t.Fatal("envoi inconnu : ErrQuota attendu", err)
	}
	if _, err := l.Receive("a", 1); !errors.Is(err, ErrQuota) {
		t.Fatal("envoi abandonné : ErrQuota attendu", err)
	}
}

func TestReserveDebitsQuota(t *testing.T) {
	now := t0
	l := newLim(&now)
	const gib = int64(1) << 30
	if _, err := l.BeginUpload(ip("1.2.3.4"), "a", gib); err != nil {
		t.Fatal(err)
	}
	if _, err := l.Reserve("a", 3*gib); err != nil {
		t.Fatal(err)
	}
	if _, err := l.Receive("a", 2*gib); err != nil { // couverts par la réservation
		t.Fatal(err)
	}
	if ra, err := l.Reserve("a", 5*gib); !errors.Is(err, ErrQuota) || ra <= 0 {
		t.Fatal("réservation au-delà du quota", err)
	}
	if _, err := l.Receive("a", 2*gib); err != nil { // 4 Gio reçus : +1 Gio
		t.Fatal(err)
	}
	// Le morceau du manifeste n'est pas compté : 64 Kio de plus passent, pas au-delà.
	if _, err := l.Receive("a", ManifestChunk+1); !errors.Is(err, ErrQuota) {
		t.Fatal(err)
	}
	l.AbandonUpload("a") // tout a été reçu : rien à rendre
	if _, err := l.BeginUpload(ip("1.2.3.4"), "b", ManifestChunk+1); !errors.Is(err, ErrQuota) {
		t.Fatal("quota rendu à tort", err)
	}
	// Réservation non remplie, abandonnée : rendue.
	if _, err := l.BeginUpload(ip("5.6.7.8"), "c", 0); err != nil {
		t.Fatal(err)
	}
	if _, err := l.Reserve("c", 4*gib); err != nil {
		t.Fatal(err)
	}
	if _, err := l.Receive("c", gib); err != nil {
		t.Fatal(err)
	}
	l.AbandonUpload("c")
	if _, err := l.BeginUpload(ip("5.6.7.8"), "d", 3*gib); err != nil {
		t.Fatal("réservation non remplie non rendue", err)
	}
}

// Un envoi commencé la veille et finalisé après minuit compte dans les quotas du
// jour où il se termine (création et octets), sous la clé du jour de l'adresse qui le
// finalise ; aucune adresse n'est gardée.
func TestMidnightFinishedUploadCountsToday(t *testing.T) {
	now := time.Date(2026, 11, 4, 23, 59, 0, 0, paris.Lieu)
	l := newLim(&now)
	a := ip("1.2.3.4")
	small := int64(399) * 65536
	for _, id := range []string{"a", "b"} {
		if _, err := l.BeginUpload(a, id, small); err != nil {
			t.Fatal(err)
		}
	}
	now = now.Add(2 * time.Minute) // après minuit
	for _, id := range []string{"a", "b"} {
		if _, err := l.Reserve(id, 2<<30); err != nil {
			t.Fatal("reserve", err)
		}
		l.FinishUpload(id, a)
	}
	if l.prev != nil {
		t.Fatal("secret de la veille gardé après le dernier envoi reporté")
	}
	got := 0
	for i := 0; i < 3; i++ {
		id := string(rune('c' + i))
		if _, err := l.BeginUpload(a, id, 2<<30); err == nil {
			got++
			l.FinishUpload(id, a)
		}
	}
	if got != 0 {
		t.Fatalf("partages de 2 Gio acceptés après 4 Gio reportés : %d, attendu 0 (4 Gio par jour)", got)
	}
	// Créations reportées aussi, sous la clé du jour (Newcomer, DistinctCreators).
	k64, _ := l.Key(a)
	l.mu.Lock()
	n := l.count64[k64]
	l.mu.Unlock()
	if n != 2 {
		t.Fatal("créations reportées non comptées", n)
	}
}

// Deux envois de la veille sous la même clé : le premier fini passe au jour sans rester
// compté sous la clé de la veille (pas de double compte tant que le second vit).
func TestMidnightFinishNoDoubleCount(t *testing.T) {
	now := time.Date(2026, 11, 4, 23, 59, 0, 0, paris.Lieu)
	l := newLim(&now)
	a := ip("1.2.3.4")
	for _, id := range []string{"a", "b"} {
		if _, err := l.BeginUpload(a, id, 1<<30); err != nil {
			t.Fatal(err)
		}
	}
	now = now.Add(2 * time.Minute)
	l.FinishUpload("a", a)
	// Comptés : a (1 Gio, jour) + b (1 Gio, veille) = 2 Gio ; 2 Gio restent.
	if _, err := l.BeginUpload(a, "c", 2<<30); err != nil {
		t.Fatal("double compte de l'envoi fini", err)
	}
	if _, err := l.BeginUpload(ip("1.2.3.5"), "d", 1); err != nil {
		t.Fatal(err)
	}
}

// Un partage plein (palier de 32 769 morceaux) envoie le morceau du manifeste en
// plus de ses 2 Gio de données : il n'est pas compté, et deux partages pleins tiennent dans
// les 4 Gio du jour (D42-104).
func TestFullBucketTwoPerDay(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := ip("1.2.3.5")
	const bucket = 32769
	content := int64(bucket-1) * 65536
	payload := int64(bucket) * 65536 // morceaux reçus, manifeste compris, en données utiles
	for i := 0; i < 2; i++ {
		id := fmt.Sprint("x", i)
		if _, err := l.BeginUpload(a, id, content); err != nil {
			t.Fatal(i, err)
		}
		if _, err := l.Receive(id, payload); err != nil {
			t.Fatal("partage plein refusé", i, err)
		}
		l.FinishUpload(id, a)
	}
	if _, err := l.BeginUpload(a, "x2", 1); !errors.Is(err, ErrQuota) {
		t.Fatal("3ᵉ partage accepté", err)
	}
}

// Entrées (rejoindre) : 120 par heure par connexion, 1 200 par /48, fenêtre horaire fixe UTC.
func TestAllowJoinHeure(t *testing.T) {
	if JoinsPer64 != 120 || JoinsPer48 != 1200 {
		t.Fatal(JoinsPer64, JoinsPer48)
	}
	now := time.Date(2026, 11, 4, 10, 0, 0, 0, paris.Lieu)
	l := newLim(&now)
	for i := 0; i < JoinsPer64; i++ {
		if !l.AllowJoin(ip(fmt.Sprintf("2001:db8:9:1::%x", i+1))) {
			t.Fatalf("entrée %d refusée", i+1)
		}
	}
	if l.AllowJoin(ip("2001:db8:9:1::ff")) {
		t.Fatal("121e entrée de l'heure acceptée")
	}
	for p := 2; p <= JoinsPer48/JoinsPer64; p++ {
		for i := 0; i < JoinsPer64; i++ {
			if !l.AllowJoin(ip(fmt.Sprintf("2001:db8:9:%x::1", p))) {
				t.Fatalf("/64 n° %d, entrée %d refusée", p, i+1)
			}
		}
	}
	if l.AllowJoin(ip("2001:db8:9:ff::1")) {
		t.Fatal("/48 plein mais entrée acceptée depuis un /64 neuf")
	}
	if !l.AllowJoin(ip("2001:db8:a::1")) {
		t.Fatal("autre /48 refusé")
	}
	// Fenêtre fixe : 10:59:59 encore refusé, 11:00:00 remis à zéro.
	now = time.Date(2026, 11, 4, 10, 59, 59, 0, paris.Lieu)
	if l.AllowJoin(ip("2001:db8:9:1::1")) {
		t.Fatal("remis à zéro avant l'heure")
	}
	now = time.Date(2026, 11, 4, 11, 0, 0, 0, paris.Lieu)
	if !l.AllowJoin(ip("2001:db8:9:1::1")) {
		t.Fatal("pas de remise à zéro à l'heure UTC")
	}
	if got := l.JoinRetry(); got != time.Hour {
		t.Fatalf("JoinRetry à 11:00:00 = %v", got)
	}
	now = time.Date(2026, 11, 4, 11, 59, 30, 0, paris.Lieu)
	if got := l.JoinRetry(); got != 30*time.Second {
		t.Fatalf("JoinRetry à 11:59:30 = %v", got)
	}
}

// Trames montantes : 2 400 par minute par connexion, 24 000 par /48 (une famille ou un bureau
// derrière un même NAT, environ 48 trames par minute et par membre actif).
// trame : une trame d'une connexion de salon ouverte à l'instant depuis a (FrameGuard).
func trame(l *Limiter, a netip.Addr) bool { return l.FrameGuard(a)() }

func TestTramesMinute(t *testing.T) {
	if FramesPer64 != 2400 || FramesPer48 != 24000 {
		t.Fatal(FramesPer64, FramesPer48)
	}
	now := time.Date(2026, 11, 4, 10, 0, 0, 0, paris.Lieu)
	l := newLim(&now)
	for i := 0; i < FramesPer64; i++ {
		if !trame(l, ip("2001:db8:b:1::1")) {
			t.Fatalf("trame %d refusée", i+1)
		}
	}
	if trame(l, ip("2001:db8:b:1::2")) {
		t.Fatal("2 401e trame de la minute acceptée")
	}
	for i := FramesPer64; i < FramesPer48; i++ {
		if !trame(l, ip(fmt.Sprintf("2001:db8:b:%x::1", 1+i/FramesPer64))) {
			t.Fatalf("trame %d du /48 refusée", i+1)
		}
	}
	if trame(l, ip("2001:db8:b:ff::1")) {
		t.Fatal("/48 plein mais trame acceptée depuis un /64 neuf")
	}
	if !trame(l, ip("2001:db8:c::1")) {
		t.Fatal("autre /48 refusé")
	}
	// Indépendant des requêtes HTTP (compteur à part).
	if !l.AllowRequest(ip("2001:db8:b:1::1")) {
		t.Fatal("requêtes touchées par les trames")
	}
	now = now.Add(59 * time.Second)
	if trame(l, ip("2001:db8:b:1::1")) {
		t.Fatal("remis à zéro avant la minute")
	}
	now = now.Add(time.Second)
	if !trame(l, ip("2001:db8:b:1::1")) {
		t.Fatal("pas de remise à zéro à la minute")
	}
}

// FrameGuard : une connexion de salon ne garde que des empreintes. Mêmes
// plafonds qu'FrameGuard et mêmes compteurs (deux connexions du même /64 se partagent la
// minute) ; remise à zéro à la minute et au jour ; l'empreinte ne contient pas l'adresse.
func TestFrameGuard(t *testing.T) {
	now := time.Date(2026, 11, 4, 23, 59, 0, 0, paris.Lieu)
	l := newLim(&now)
	a, b := l.FrameGuard(ip("2001:db8:b:1::1")), l.FrameGuard(ip("2001:db8:b:1::2"))
	for i := 0; i < FramesPer64/2; i++ {
		if !a() || !b() {
			t.Fatalf("trame %d refusée", 2*i+1)
		}
	}
	if a() || b() || trame(l, ip("2001:db8:b:1::3")) {
		t.Fatal("2 401e trame de la minute acceptée")
	}
	now = now.Add(time.Minute) // minuit passé : nouvelle minute, nouveau jour
	if !a() {
		t.Fatal("pas de remise à zéro après minuit")
	}
	// Les clés sont des empreintes (64 chiffres hexadécimaux), jamais l'adresse ni son
	// préfixe en clair.
	l.mu.Lock()
	for k := range l.frame64 {
		if len(k) != 64 || strings.ContainsAny(k, ":.") {
			t.Fatal("clé qui n'est pas une empreinte", k)
		}
	}
	l.mu.Unlock()
}

// IPv4 : l'adresse est à la fois la connexion et le bloc , souvent
// partagée : le plafond du bloc vaut pour elle.
func TestTramesIPv4(t *testing.T) {
	now := time.Date(2026, 11, 4, 10, 0, 0, 0, paris.Lieu)
	l := newLim(&now)
	for i := 0; i < FramesPer48; i++ {
		if !trame(l, ip("198.51.100.7")) {
			t.Fatalf("trame %d refusée", i+1)
		}
	}
	if trame(l, ip("198.51.100.7")) {
		t.Fatal("trame au-delà du plafond acceptée")
	}
}

// Les compteurs du salon sont oubliés à leur fenêtre (minute, heure, jour) : aucune clé de
// la veille ne survit.
func TestCompteursSalonEffaces(t *testing.T) {
	now := time.Date(2026, 11, 4, 23, 58, 10, 0, paris.Lieu)
	l := newLim(&now)
	lens := func() (minute, hour int) {
		l.mu.Lock()
		defer l.mu.Unlock()
		l.rotateLocked(now)
		return len(l.frame64) + len(l.frame48), len(l.join64) + len(l.join48)
	}
	for _, a := range []string{"2001:db8:1:1::1", "198.51.100.9"} {
		trame(l, ip(a))
		l.AllowJoin(ip(a))
	}
	if m, h := lens(); m != 4 || h != 4 {
		t.Fatal("compteurs non remplis", m, h)
	}
	now = now.Add(time.Minute) // 23:59:10
	if m, h := lens(); m != 0 || h != 4 {
		t.Fatal("minute", m, h)
	}
	now = time.Date(2026, 11, 5, 0, 0, 0, 0, paris.Lieu)
	if m, h := lens(); m != 0 || h != 0 {
		t.Fatal("minuit à Paris", m, h)
	}
}

// CleBloc : HMAC-SHA-256 du /48 (de l'adresse en IPv4) : même bloc → même clé dans la journée ;
// autre bloc, autre processus ou lendemain (clé remplacée à minuit) → autre clé ;
// jamais l'adresse en clair.
func TestCleBloc(t *testing.T) {
	now := time.Date(2026, 11, 12, 23, 59, 0, 0, paris.Lieu)
	l := newLim(&now)
	a := l.CleBloc(ip("2001:db8:9:1::1"))
	if a != l.CleBloc(ip("2001:db8:9:ffff::2")) {
		t.Fatal("même /48, clés différentes")
	}
	if a == l.CleBloc(ip("2001:db8:a::1")) {
		t.Fatal("autre /48, même clé")
	}
	v4 := l.CleBloc(ip("198.51.100.1"))
	if v4 == l.CleBloc(ip("198.51.100.2")) {
		t.Fatal("IPv4 : deux adresses, même clé")
	}
	if v4 != l.CleBloc(ip("::ffff:198.51.100.1")) {
		t.Fatal("IPv4 mappée : clé différente")
	}
	now = now.Add(2 * time.Minute) // lendemain : la clé a été remplacée
	if a == l.CleBloc(ip("2001:db8:9:1::1")) {
		t.Fatal("clé gardée après minuit")
	}
	if a == newLim(&now).CleBloc(ip("2001:db8:9:1::1")) {
		t.Fatal("deux processus, même clé")
	}
	if a == ([32]byte{}) {
		t.Fatal("clé nulle")
	}
}

// Pièce jointe du salon (BeginPiece) : pas une création de partage (le quota des créations n'est ni
// consulté ni débité, même à travers minuit) ; ses octets utiles et sa place d'envoi en cours
// comptent comme ceux d'un partage.
func TestBeginPieceSansCreation(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := ip("2001:db8:3:9::1")
	const partages = 3 // D42-104 : aucun nombre de partages par jour ; seuls les octets comptent
	for i := range partages {
		id := fmt.Sprintf("p%d", i)
		if _, err := l.BeginUpload(a, id, 1); err != nil {
			t.Fatal("partage", i, err)
		}
		l.FinishUpload(id, a)
	}
	for i := range 3 * partages {
		id := fmt.Sprintf("piece%d", i)
		if _, err := l.BeginPiece(a, id, 1<<20); err != nil {
			t.Fatal("pièce", i, err)
		}
		if i%2 == 0 {
			l.FinishUpload(id, a)
		} else {
			l.CancelUpload(id) // rendue : jamais de création à rendre
		}
	}
	k64, _ := l.Key(a)
	l.mu.Lock()
	n, b := l.count64[k64], l.bytes64[k64]
	l.mu.Unlock()
	// Partages gratuits comptés PartageMin chacun (D42-104) ; pièces à leur taille, sans plancher.
	if n != partages || b != partages*PartageMin+(3*partages+1)/2<<20 { // pièces paires finalisées
		t.Fatal("créations, octets :", n, b)
	}
	// Envois en cours : PendingPer64 par connexion, pièces et partages confondus.
	for i := range PendingPer64 {
		if _, err := l.BeginPiece(a, fmt.Sprintf("enc%d", i), 0); err != nil {
			t.Fatal(err)
		}
	}
	// Place d'envoi en cours manquante : ErrQuota, jamais le volume du jour (SM-5).
	if _, err := l.BeginPiece(a, "enc9", 0); !errors.Is(err, ErrQuota) || errors.Is(err, ErrQuotaJour) {
		t.Fatal("envoi en cours de trop :", err)
	}
	// Octets du jour : refus au-delà de BytesPer64, ErrQuotaJour (429 quota pour une pièce du
	// salon), délai jusqu'à minuit.
	l.CancelUpload("enc0")
	if ra, err := l.BeginPiece(a, "gros", BytesPer64); !errors.Is(err, ErrQuotaJour) || !errors.Is(err, ErrQuota) || ra <= 0 {
		t.Fatal("octets :", ra, err)
	}
	// Envoi en cours à cheval sur minuit : la pièce n'est pas recomptée comme création.
	now = time.Date(2026, 11, 5, 0, 0, 1, 0, paris.Lieu)
	l.Key(a) // rotation
	l.FinishUpload("enc1", a)
	k64, _ = l.Key(a)
	l.mu.Lock()
	n = l.count64[k64]
	l.mu.Unlock()
	if n != 0 {
		t.Fatal("pièce de la veille comptée comme création :", n)
	}
}

// Part équitable du stockage. Avec 20 Gio de stockage, une
// adresse ne réserve plus 4 Gio par jour, mais 20/8 = 2,5 Gio.
func TestPartEquitableStockage(t *testing.T) {
	now := t0
	l := newLim(&now)
	const gib = int64(1) << 30
	l.SetStorage(20 * gib)
	if _, err := l.BeginUpload(ip("1.2.3.4"), "a", 2*gib); err != nil {
		t.Fatal(err)
	}
	if _, err := l.BeginUpload(ip("1.2.3.4"), "b", gib); !errors.Is(err, ErrQuota) {
		t.Fatal("au-delà de 2,5 Gio :", err)
	}
	if _, err := l.Receive("a", 3*gib); !errors.Is(err, ErrQuota) {
		t.Fatal("reçus au-delà de 2,5 Gio :", err)
	}
	// 200 Gio (production) : les quotas par personne restent les plus bas.
	l.SetStorage(200 * gib)
	if _, err := l.BeginUpload(ip("5.6.7.8"), "c", 4*gib); err != nil {
		t.Fatal(err)
	}
}

func TestNouveauVenu(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := ip("1.2.3.4")
	if !l.Newcomer(a) {
		t.Fatal("adresse neuve")
	}
	if _, err := l.BeginUpload(a, "a", 1); err != nil {
		t.Fatal(err)
	}
	l.CancelUpload("a") // création rendue : de nouveau rien aujourd'hui
	if !l.Newcomer(a) {
		t.Fatal("création annulée")
	}
	if _, err := l.BeginUpload(a, "b", 1); err != nil {
		t.Fatal(err)
	}
	if l.Newcomer(a) {
		t.Fatal("envoi en cours")
	}
	l.FinishUpload("b", a)
	if l.Newcomer(a) || !l.Newcomer(ip("1.2.3.5")) {
		t.Fatal("après une création")
	}
	now = now.Add(24 * time.Hour)
	if !l.Newcomer(a) {
		t.Fatal("jour suivant")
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

func BenchmarkAllowPage(bm *testing.B) {
	now := t0
	l := newLim(&now)
	a := ip("2001:db8:7:1::1")
	for bm.Loop() {
		now = now.Add(50 * time.Millisecond)
		if !l.AllowPage(a) {
			bm.Fatal("refusé")
		}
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

// Pseudo d'un invité : 300 par heure et par connexion, 1 000 par /48, remis à zéro
// à l'heure ; compteurs propres (les entrées de salon n'y comptent pas).
func TestAllowPseudoInvite(t *testing.T) {
	if PseudoInvitePer64 != 300 || PseudoInvitePer48 != 1000 {
		t.Fatal(PseudoInvitePer64, PseudoInvitePer48)
	}
	now := time.Date(2026, 11, 4, 10, 0, 0, 0, paris.Lieu)
	l := newLim(&now)
	for i := 0; i < JoinsPer64; i++ {
		l.AllowJoin(ip("2001:db8:7:1::1"))
	}
	for i := 0; i < PseudoInvitePer64; i++ {
		if !l.AllowPseudoInvite(ip(fmt.Sprintf("2001:db8:7:1::%x", i+1))) {
			t.Fatalf("vérification %d refusée", i+1)
		}
	}
	if l.AllowPseudoInvite(ip("2001:db8:7:1::ff")) {
		t.Fatal("301e vérification de l'heure acceptée")
	}
	for p := 2; p <= 3; p++ {
		for i := 0; i < PseudoInvitePer64; i++ {
			if !l.AllowPseudoInvite(ip(fmt.Sprintf("2001:db8:7:%x::1", p))) {
				t.Fatalf("/64 n° %d, vérification %d refusée", p, i+1)
			}
		}
	}
	for range PseudoInvitePer48 % PseudoInvitePer64 {
		l.AllowPseudoInvite(ip("2001:db8:7:4::1"))
	}
	if l.AllowPseudoInvite(ip("2001:db8:7:ff::1")) {
		t.Fatal("/48 plein mais vérification acceptée")
	}
	now = time.Date(2026, 11, 4, 11, 0, 0, 0, paris.Lieu)
	if !l.AllowPseudoInvite(ip("2001:db8:7:1::1")) {
		t.Fatal("pas remis à zéro à l'heure")
	}
}

// Webhooks de paiement : leur propre plafond, au moins aussi large que les requêtes ordinaires,
// et séparé (une rafale de webhooks ne prend rien aux requêtes de la même adresse).
func TestWebhooks(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := ip("2001:db8:2:7::1")
	allowN(t, "webhook", WebhooksPerMin, func() bool { return l.AllowWebhook(a) })
	if !l.AllowRequest(a) {
		t.Fatal("les webhooks ont pris sur les requêtes")
	}
	if WebhooksPerMin < RequestsPerMin || WebhooksPer48Min < WebhooksPerMin {
		t.Fatal("plafond des webhooks moins large")
	}
	now = t0.Add(time.Minute)
	if !l.AllowWebhook(a) {
		t.Fatal("plafond des webhooks non oublié à la minute")
	}
}

func TestDayLeft(t *testing.T) {
	now := t0
	l := newLim(&now)
	const gib = int64(1) << 30
	if got := l.DayLeft(ip("1.2.3.4"), 0); got != BytesPer64 {
		t.Fatalf("connexion neuve : %d", got)
	}
	if _, err := l.BeginUpload(ip("1.2.3.4"), "a", gib); err != nil {
		t.Fatal(err)
	}
	if _, err := l.Reserve("a", 2*gib); err != nil {
		t.Fatal(err)
	}
	if got := l.DayLeft(ip("1.2.3.4"), 0); got != BytesPer64-2*gib {
		t.Fatalf("après 2 Gio réservés : %d", got)
	}
	if got := l.DayLeft(ip("5.6.7.8"), 0); got != BytesPer64 {
		t.Fatalf("autre connexion : %d", got)
	}
	l.SetStorage(4 * gib) // part équitable : 512 Mio
	if got := l.DayLeft(ip("5.6.7.8"), 0); got != gib/2 {
		t.Fatalf("part équitable : %d", got)
	}
	if got := l.DayLeft(ip("1.2.3.4"), 0); got != 0 {
		t.Fatalf("jamais négatif : %d", got)
	}
}

// D42-87, D42-101 (5 décembre : D42-100 abandonnée) : aucune limite de salons créés par compte
// (ni du jour, ni du mois) ; décision du propriétaire du 7 décembre : plus aucune limite de
// créations de salons par jour et par connexion non plus (preuve anti-robot à chaque création,
// VivantsParBloc, palier du compte et SHH_SALONS_MAX restent). Garde-fou contre un retour
// silencieux.
func TestPlusDeSalonsParCompte(t *testing.T) {
	ty := reflect.TypeFor[Limiter]()
	for _, n := range []string{"salonCpt", "mois", "salon64", "salon48"} {
		if _, ok := ty.FieldByName(n); ok {
			t.Errorf("compteur %s encore là", n)
		}
	}
	pt := reflect.TypeFor[*Limiter]()
	for _, n := range []string{"AllowSalonCreate", "RefundSalonCreate", "SalonCreateRetry"} {
		if _, ok := pt.MethodByName(n); ok {
			t.Errorf("méthode %s encore là", n)
		}
	}
}

// D42-104 (5 décembre) : chaque partage gratuit compte au moins PartageMin (10 Mio) dans le volume
// du jour, à la création comme à la finalisation (max(taille, 10 Mio)), soit 409 partages par
// jour et par connexion au plus ; ni les partages payants ni les pièces jointes des salons.
func TestPartageMinimum(t *testing.T) {
	if PartageMin != 10<<20 || BytesPer64/PartageMin != 409 {
		t.Fatal(PartageMin, BytesPer64/PartageMin)
	}
	octets := func(l *Limiter, a netip.Addr) int64 {
		k64, _ := l.Key(a)
		l.mu.Lock()
		defer l.mu.Unlock()
		return l.bytes64[k64]
	}
	now := t0
	t.Run("création, grow, finalisation, annulation", func(t *testing.T) {
		l := newLim(&now)
		a := ip("1.2.3.4")
		if _, err := l.BeginUpload(a, "n", 0); err != nil {
			t.Fatal(err)
		}
		if got := octets(l, a); got != PartageMin {
			t.Fatal("création d'une note :", got)
		}
		if got := l.DayLeft(a, 0); got != BytesPer64-PartageMin {
			t.Fatal("reste :", got)
		}
		// Grow au-delà du plancher : seul le supplément au-delà de 10 Mio est débité.
		if _, err := l.Reserve("n", 30<<20); err != nil {
			t.Fatal(err)
		}
		if got := octets(l, a); got != 30<<20 {
			t.Fatal("grow :", got)
		}
		// Finalisation (ramenée à la taille finale, handlers_share.finalize) : jamais sous 10 Mio.
		if _, err := l.Reserve("n", 65536); err != nil {
			t.Fatal(err)
		}
		l.FinishUpload("n", a)
		if got := octets(l, a); got != PartageMin {
			t.Fatal("finalisation :", got)
		}
		// Octets reçus au-delà du plancher : comptés tels quels.
		if _, err := l.BeginUpload(a, "r", 0); err != nil {
			t.Fatal(err)
		}
		if _, err := l.Receive("r", 20<<20+ManifestChunk); err != nil {
			t.Fatal(err)
		}
		if got := octets(l, a); got != PartageMin+20<<20 {
			t.Fatal("reçus :", got)
		}
		l.FinishUpload("r", a)
		// Création annulée : le plancher est rendu.
		if _, err := l.BeginUpload(a, "c", 1); err != nil {
			t.Fatal(err)
		}
		l.CancelUpload("c")
		if got := octets(l, a); got != PartageMin+20<<20 {
			t.Fatal("annulation :", got)
		}
	})
	t.Run("409 petits partages par jour, le 410ᵉ refusé jusqu'à minuit", func(t *testing.T) {
		l := newLim(&now)
		a := ip("5.6.7.8")
		for i := range BytesPer64 / PartageMin {
			if ok, _ := l.AllowCreate(a, 1); !ok {
				t.Fatal("partage", i+1, "refusé")
			}
		}
		if ok, ra := l.AllowCreate(a, 1); ok || ra <= 0 {
			t.Fatal("410ᵉ petit partage accepté", ra)
		}
		// Reste sous 10 Mio : même un partage d'un octet est refusé (il compte 10 Mio).
		if left := l.DayLeft(a, 0); left != BytesPer64%PartageMin || left >= PartageMin {
			t.Fatal("reste :", left)
		}
	})
	t.Run("sonde (id en double) : comptée au moins 10 Mio", func(t *testing.T) {
		l := newLim(&now)
		if _, err := l.BeginUpload(ip("1.2.3.4"), "d", 1); err != nil {
			t.Fatal(err)
		}
		if _, err := l.BeginUpload(ip("5.6.7.8"), "d", 1); !errors.Is(err, ErrDuplicate) {
			t.Fatal(err)
		}
		if got := octets(l, ip("5.6.7.8")); got != PartageMin {
			t.Fatal("sonde :", got)
		}
	})
	t.Run("ni les partages payants ni les pièces jointes", func(t *testing.T) {
		l := newLim(&now)
		a := ip("2001:db8:5:1::1")
		if _, err := l.BeginPiece(a, "piece", 65536); err != nil {
			t.Fatal(err)
		}
		if got := octets(l, a); got != 65536 {
			t.Fatal("pièce :", got)
		}
		l.ResumePiece(ip("2001:db8:6:1::1"), "piece2", 65536)
		if got := octets(l, ip("2001:db8:6:1::1")); got != 65536 {
			t.Fatal("pièce reprise :", got)
		}
		if _, err := l.BeginPaidUpload(a, "payant", 65536, 1); err != nil {
			t.Fatal(err)
		}
		k64, _ := l.Key(a)
		l.mu.Lock()
		p := l.paid64[k64]
		l.mu.Unlock()
		if p != 65536 {
			t.Fatal("payant :", p)
		}
	})
	t.Run("partage gratuit repris après un redémarrage : au moins 10 Mio", func(t *testing.T) {
		l := newLim(&now)
		a := ip("9.9.9.9")
		l.ResumeUpload(a, "repris", 0, 0)
		if got := octets(l, a); got != PartageMin {
			t.Fatal("reprise :", got)
		}
	})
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
	allowN(t, "entrées", JoinsPer48, func() bool { return l.AllowJoin(a) })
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
	i := 0
	allowN(t, "envois en cours", PendingPer48, func() bool {
		i++
		_, err := l.BeginPiece(a, fmt.Sprint("p", i), 0)
		return err == nil
	})
	s := NewFairSlots(256, 16, 32)
	allowN(t, "places", 32, func() bool { _, err := s.Acquire(l.Key(a)); return err == nil })
}

// Connexion : la clé de la veille reste connue tout le lendemain, qu'un envoi ait chevauché
// minuit ou non (blocages de 24 h, une voix par connexion), puis est oubliée.
func TestConnexionGardeLaVeille(t *testing.T) {
	now := time.Date(2026, 11, 12, 23, 50, 0, 0, paris.Lieu)
	l := newLim(&now)
	a := ip("2001:db8:9:1::1")
	auj := l.Connexion(a)
	if auj == "" || strings.Contains(auj, "|") || auj != l.Connexion(ip("2001:db8:9:1::2")) || auj == l.Connexion(ip("2001:db8:9:2::1")) {
		t.Fatal("clé du premier jour :", auj)
	}
	if k64, _ := l.Key(a); k64 == auj {
		t.Fatal("clé des quotas réutilisée")
	}
	now = now.Add(20 * time.Minute)
	jour, hier, ok := strings.Cut(l.Connexion(a), "|")
	if !ok || hier != auj || jour == auj {
		t.Fatal("clé de la veille perdue à minuit")
	}
	now = now.Add(24 * time.Hour)
	if k := l.Connexion(a); strings.Contains(k, auj) || !strings.HasSuffix(k, "|"+jour) {
		t.Fatal("surlendemain :", k)
	}
}
