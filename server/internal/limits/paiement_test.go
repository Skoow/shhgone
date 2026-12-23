package limits

import (
	"errors"
	"fmt"
	"net/netip"
	"testing"
	"time"
)

// TestPartagesPayants : quotas à part (Plus 40 Gio par jour et par connexion, Pro 100), aucune
// création gratuite prise, vie de 24 h 15 (report à minuit compris).
func TestPartagesPayants(t *testing.T) {
	now := time.Date(2026, 11, 20, 10, 0, 0, 0, time.UTC)
	l := newLim(&now)
	a := ip("2001:db8:5:1::1")
	if _, err := l.BeginPaidUpload(a, "p1", 30<<30, 1); err != nil {
		t.Fatal(err)
	}
	if _, err := l.Receive("p1", 30<<30+ManifestChunk); err != nil {
		t.Fatal(err)
	}
	l.FinishUpload("p1", a)
	// 10 Gio de plus en Plus : 40 atteints ; au-delà : refus.
	if _, err := l.BeginPaidUpload(a, "p2", 10<<30, 1); err != nil {
		t.Fatal(err)
	}
	l.FinishUpload("p2", a)
	if _, err := l.BeginPaidUpload(a, "p3", 1<<20, 1); !errors.Is(err, ErrQuota) {
		t.Fatal("au-delà de 40 Gio en Plus", err)
	}
	// Pro : 100 Gio par jour (60 de plus ici).
	if _, err := l.BeginPaidUpload(a, "p4", 60<<30, 2); err != nil {
		t.Fatal(err)
	}
	l.FinishUpload("p4", a)
	if _, err := l.BeginPaidUpload(a, "p5", 1<<20, 2); !errors.Is(err, ErrQuota) {
		t.Fatal("au-delà de 100 Gio en Pro", err)
	}
	// Les quotas gratuits sont intacts : créations du jour, 4 Gio (D42-104).
	if l.count64[l.mustKey64(a)] != 0 {
		t.Fatal("création gratuite prise par un partage payant")
	}
	if _, err := l.BeginUpload(a, "g1", BytesPer64); err != nil {
		t.Fatal("quota gratuit pris par les partages payants", err)
	}
	l.CancelUpload("g1")
	if _, err := l.BeginPaidUpload(a, "x", 1, 3); err != ErrQuota {
		t.Fatal("formule inconnue")
	}
	// Plafonds du /48 : 80 Gio en Plus, 200 en Pro, quel que soit le nombre de connexions.
	for i, o := range []struct {
		offre int
		max64 int64
	}{{1, PaidBytesPlus64}, {2, PaidBytesPro64}} {
		bloc := func(n int) netip.Addr { return ip(fmt.Sprintf("2001:db8:%x:%x::1", 0x70+i, n)) }
		for n := range 2 {
			id := fmt.Sprint("bloc", i, n)
			if _, err := l.BeginPaidUpload(bloc(n), id, o.max64, o.offre); err != nil {
				t.Fatal(o.offre, n, err)
			}
			l.FinishUpload(id, bloc(n))
		}
		if _, err := l.BeginPaidUpload(bloc(2), "bloc", 1<<20, o.offre); !errors.Is(err, ErrQuota) {
			t.Fatal("au-delà du plafond du /48", o.offre, err)
		}
	}
	// Envoi payant de 20 h, à cheval sur minuit : toujours compté le lendemain.
	b := ip("2001:db8:6:1::1")
	now = time.Date(2026, 11, 20, 22, 0, 0, 0, time.UTC) // 23 h à Paris : minuit à Paris (23 h UTC) passe pendant l'envoi
	if _, err := l.BeginPaidUpload(b, "long", 1<<30, 1); err != nil {
		t.Fatal(err)
	}
	now = time.Date(2026, 11, 21, 18, 0, 0, 0, time.UTC)
	if _, err := l.Receive("long", 1<<20); err != nil {
		t.Fatal("envoi payant oublié avant 24 h", err)
	}
	now = time.Date(2026, 11, 22, 0, 30, 0, 0, time.UTC)
	if _, err := l.Receive("long", 1<<20); !errors.Is(err, ErrQuotaJour) {
		t.Fatal("envoi payant gardé au-delà de 24 h 15", err)
	}
	if PaidUploadLife != 24*time.Hour+15*time.Minute || PaidBytesPlus64 != 40<<30 || PaidBytesPro48 != 200<<30 {
		t.Fatal("constantes")
	}
}

func (l *Limiter) mustKey64(a netip.Addr) string {
	k, _ := l.Key(a)
	return k
}

// TestAllowCommandeHeure : commandes de paiement, 10 par heure par connexion, 30 par /48
// (conception du paiement §8), fenêtre fixe UTC.
func TestAllowCommandeHeure(t *testing.T) {
	if CommandesPer64 != 10 || CommandesPer48 != 30 {
		t.Fatal(CommandesPer64, CommandesPer48)
	}
	now := time.Date(2026, 11, 19, 10, 0, 0, 0, time.UTC)
	l := newLim(&now)
	for i := 0; i < 10; i++ {
		if !l.AllowCommande(ip(fmt.Sprintf("2001:db8:7:1::%x", i+1))) {
			t.Fatalf("commande %d refusée", i+1)
		}
	}
	if l.AllowCommande(ip("2001:db8:7:1::ff")) {
		t.Fatal("11e commande de l'heure acceptée")
	}
	for p := 2; p <= 3; p++ {
		for i := 0; i < 10; i++ {
			if !l.AllowCommande(ip(fmt.Sprintf("2001:db8:7:%x::1", p))) {
				t.Fatalf("/64 n° %d, commande %d refusée", p, i+1)
			}
		}
	}
	if l.AllowCommande(ip("2001:db8:7:ff::1")) {
		t.Fatal("/48 plein mais commande acceptée")
	}
	if !l.AllowJoin(ip("2001:db8:7:1::1")) {
		t.Fatal("les commandes ne doivent pas prendre les entrées de salon")
	}
	now = time.Date(2026, 11, 19, 11, 0, 0, 0, time.UTC)
	if !l.AllowCommande(ip("2001:db8:7:1::1")) {
		t.Fatal("pas remis à zéro à l'heure suivante")
	}
}

// TestMinuteRetry : délai jusqu'à la minute suivante (repris du test de la limite des webhooks
// PayPal, retirée le 1er décembre 2026, D42-44 ; MinuteRetry sert encore aux limites du compte).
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
