package maintenance

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestGels(t *testing.T) {
	g := Gels(t.TempDir())
	if p := g.Pauses(); p == nil || len(p) != 0 {
		t.Fatal(p)
	}
	for _, f := range []string{Position, Comptes} {
		if err := os.WriteFile(g.Fichier(f), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if p := g.Pauses(); !slices.Equal(p, []string{Comptes, Position}) || g.Gele(Appels) {
		t.Fatal(p)
	}
	// Échec fermé : dossier vide, ou illisible (un fichier à sa place).
	for _, x := range []Gels{"", Gels(filepath.Join(string(g), "gel-comptes"))} {
		if p := x.Pauses(); len(p) != len(Fonctions) {
			t.Fatalf("%q : %v", x, p)
		}
	}
}
