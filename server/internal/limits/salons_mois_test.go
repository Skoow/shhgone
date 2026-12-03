package limits

import (
	"testing"
	"time"
)

// D42-86 : compteur du mois des salons payants : 60 Plus, 200 Pro par période (jusqu'au jour de
// la remise à neuf), remis à neuf à la période suivante, rendu dans la même période seulement ;
// offre inconnue ou période finie : refus ; comptes indépendants.
func TestSalonsMois(t *testing.T) {
	now := time.Date(2026, 12, 3, 10, 0, 0, 0, time.UTC)
	l := New(func() time.Time { return now })
	rec := time.Date(2026, 12, 20, 0, 0, 0, 0, time.UTC).Unix()
	a, b := [16]byte{1}, [16]byte{2}
	for i := range 60 {
		if !l.AllowSalonMois(a, 1, rec) {
			t.Fatal("Plus refusé à", i)
		}
	}
	if l.AllowSalonMois(a, 1, rec) || l.SalonsMoisLeft(a, 1, rec) != 0 {
		t.Fatal("61e salon Plus accepté")
	}
	// Passage à Pro dans la même période : la limite Pro s'applique au même compteur.
	if l.SalonsMoisLeft(a, 2, rec) != 140 {
		t.Fatal("Pro après 60 :", l.SalonsMoisLeft(a, 2, rec))
	}
	l.RefundSalonMois(a, rec)
	if l.SalonsMoisLeft(a, 1, rec) != 1 {
		t.Fatal("remboursement")
	}
	l.RefundSalonMois(a, rec+86400) // autre période : rien
	if l.SalonsMoisLeft(a, 1, rec) != 1 {
		t.Fatal("remboursement d'une autre période")
	}
	if l.SalonsMoisLeft(b, 2, rec) != 200 || l.AllowSalonMois(b, 0, rec) || l.AllowSalonMois(b, 3, rec) {
		t.Fatal("compte b")
	}
	// Période finie (remise à neuf aujourd'hui ou avant) : refus.
	auj := time.Date(2026, 12, 3, 0, 0, 0, 0, time.UTC).Unix()
	if l.AllowSalonMois(b, 2, auj) || l.SalonsMoisLeft(b, 2, auj) != 0 {
		t.Fatal("période finie acceptée")
	}
	// Période suivante : compteur neuf.
	now = time.Date(2026, 12, 20, 1, 0, 0, 0, time.UTC)
	next := time.Date(2027, 1, 20, 0, 0, 0, 0, time.UTC).Unix()
	if l.SalonsMoisLeft(a, 1, next) != 60 || !l.AllowSalonMois(a, 1, next) {
		t.Fatal("période suivante")
	}
}
