package compte

import (
	"errors"
	"testing"
	"time"
)

// Décision du propriétaire du 6 décembre (campagne d'essais, n° 13 ; COMPTE-5) : corrections
// libres jusqu'à la fin du jour UTC qui suit l'inscription (24 h au moins, la base ne gardant que
// des jours), puis 3 changements sur 12 mois glissants ; seuls les jours des 3 derniers
// changements comptés sont gardés.
func TestPseudoTroisParAnEtCorrectionsLibres(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, lettres(500))
	n := 501
	changer := func() error {
		t.Helper()
		b.clk.Add(time.Hour) // hors de la limite horaire des vérifications
		o, err := b.connecter(h)
		if err != nil {
			t.Fatal(err)
		}
		p := lettres(n)
		n++
		return b.s.ChangerPseudo(b.session(t, o.Jeton), []byte(p), []byte(p))
	}
	jours := func() [3]int64 {
		var j [3]int64
		if err := b.db.QueryRow(`SELECT pseudo_jour, pseudo_jour2, pseudo_jour3 FROM comptes WHERE h=?`, h[:]).Scan(&j[0], &j[1], &j[2]); err != nil {
			t.Fatal(err)
		}
		return j
	}
	// Jour de l'inscription, puis le lendemain : autant de corrections que voulu, rien de compté.
	for i := 0; i < 4; i++ {
		if err := changer(); err != nil {
			t.Fatalf("correction libre %d : %v", i, err)
		}
	}
	b.clk.Add(time.Duration(jourS) * time.Second)
	if err := changer(); err != nil {
		t.Fatal("correction libre le lendemain :", err)
	}
	if j := jours(); j != [3]int64{} {
		t.Fatalf("corrections libres comptées : %v", j)
	}
	// Ensuite : 3 changements, puis refus jusqu'à un an après le plus ancien des trois.
	b.clk.Add(time.Duration(2*jourS) * time.Second)
	premier := jourDe(b.clk.Now().Add(time.Hour))
	for i := 0; i < PseudoChangementsAn; i++ {
		if err := changer(); err != nil {
			t.Fatalf("changement %d : %v", i+1, err)
		}
	}
	if j := jours(); j[2] != premier || j[0] == 0 || j[1] == 0 {
		t.Fatalf("jours gardés : %v (premier %d)", j, premier)
	}
	err := changer()
	var lim ErrLimit
	if !errors.As(err, &lim) {
		t.Fatal("4ᵉ changement dans l'année :", err)
	}
	if fin := b.clk.Now().Add(lim.Retry); !fin.Equal(unAnApres(premier)) {
		t.Fatalf("attente jusqu'à %v, attendu %v", fin, unAnApres(premier))
	}
	// Un an après le premier : permis de nouveau.
	b.clk.Add(unAnApres(premier).Sub(b.clk.Now()))
	if err := changer(); err != nil {
		t.Fatal("changement un an plus tard :", err)
	}
}

func TestPseudoAttente(t *testing.T) {
	j := func(s string) int64 {
		d, _ := time.Parse("2006-01-02", s)
		return d.Unix()
	}
	now := time.Date(2027, 2, 1, 12, 0, 0, 0, time.UTC)
	if d := pseudoAttente(now, [3]int64{}); d != 0 {
		t.Fatal("aucun changement :", d)
	}
	if d := pseudoAttente(now, [3]int64{j("2027-01-10"), j("2026-12-10"), 0}); d != 0 {
		t.Fatal("deux changements :", d)
	}
	if d := pseudoAttente(now, [3]int64{j("2027-01-10"), j("2026-12-10"), j("2026-02-01")}); d != 0 {
		t.Fatal("le plus ancien a un an :", d)
	}
	trois := [3]int64{j("2027-01-10"), j("2026-12-10"), j("2026-02-02")}
	if d := pseudoAttente(now, trois); !now.Add(d).Equal(time.Date(2027, 2, 2, 0, 0, 0, 0, time.UTC)) {
		t.Fatal("attente :", d)
	}
	// 29 février : un an plus tard, le 1er mars.
	if got := unAnApres(j("2028-02-29")); !got.Equal(time.Date(2029, 3, 1, 0, 0, 0, 0, time.UTC)) {
		t.Fatal(got)
	}
}
