package compte

import (
	"errors"
	"testing"
	"time"
)

// Décision du propriétaire du 26 décembre : le pseudo choisi à l'inscription est définitif, tout
// changement compte dès le premier jour, 3 sur 12 mois glissants ; seuls les jours des 3 derniers
// changements sont gardés.
func TestPseudoTroisParAnDesLInscription(t *testing.T) {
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

// Réponse perdue ou coffre pas écrit : l'app redemande le même pseudo ; ce n'est pas un changement,
// la limite de l'année ne le refuse pas.
func TestPseudoMemeApresLaLimite(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, lettres(600))
	changer := func(n int) error {
		t.Helper()
		b.clk.Add(time.Hour)
		o, err := b.connecter(h)
		if err != nil {
			t.Fatal(err)
		}
		p := lettres(n)
		return b.s.ChangerPseudo(b.session(t, o.Jeton), []byte(p), []byte(p))
	}
	for i := 1; i <= PseudoChangementsAn; i++ {
		if err := changer(600 + i); err != nil {
			t.Fatal(err)
		}
	}
	if err := changer(600 + PseudoChangementsAn); err != nil {
		t.Fatal("même pseudo après le dernier changement permis :", err)
	}
	var lim ErrLimit
	if err := changer(700); !errors.As(err, &lim) {
		t.Fatal("autre pseudo :", err)
	}
}
