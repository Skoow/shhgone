package annuaire

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Une identité que son app ne tient plus à jour (compte supprimé ou banni) quitte les suggestions
// en même temps que la recherche, et son pseudo n'est plus en clair.
func TestIdentitePerimeeNonSuggeree(t *testing.T) {
	b := nouveauBanc(t)
	_, e := b.creer(t, "velofixe", 0, b.jetonIdentite(t, "lea"))
	if err := b.a.PoserKeyPackagesIdentite(e.SBoite, kps(2), 1); err != nil {
		t.Fatal(err)
	}
	passe := func(jours int) {
		b.clk.Add(time.Duration(jours) * 24 * time.Hour)
		b.payees(t)
		if _, err := b.c.Effacer(b.clk.Now()); err != nil {
			t.Fatal(err)
		}
	}
	vue := func() bool { return slices.Contains(b.suggerer(t, "velo"), "velofixe") }
	passe(20)
	if !b.trouve(t, "velofixe") || !vue() {
		t.Fatal("identité tenue à jour il y a 20 jours : absente")
	}
	passe(20)
	if b.trouve(t, "velofixe") || vue() {
		t.Fatal("identité périmée encore proposée")
	}
	var n int
	if err := b.db.QueryRow(`SELECT count(*) FROM annuaire WHERE pseudo_affiche IS NOT NULL OR canon IS NOT NULL`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("pseudo encore en clair : %d, %v", n, err)
	}
}

// Le tiret est refusé à tout nouveau pseudo (D42-159), identités ajoutées comprises.
func TestIdentiteSansTiret(t *testing.T) {
	b := nouveauBanc(t)
	if _, _, err := b.a.CreerIdentite(nouvelleIdentite().ecriture("ve-lo", Trouvable), 7, b.jetonIdentite(t, "lea"), nil); !errors.Is(err, compte.ErrRequete) {
		t.Fatalf("« ve-lo » : %v", err)
	}
}

// Une panique dans une transaction rend la seule connexion d'écriture : la suivante n'attend pas.
func TestPaniqueRendLaConnexion(t *testing.T) {
	b := nouveauBanc(t)
	func() {
		defer func() { recover() }()
		b.a.tx(func(*sql.Tx) error { panic("essai") })
	}()
	ctx, fin := context.WithTimeout(context.Background(), 2*time.Second)
	defer fin()
	if err := b.db.PingContext(ctx); err != nil {
		t.Fatal(err)
	}
}
