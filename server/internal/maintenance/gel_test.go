package maintenance

import (
	"os"
	"path/filepath"
	"testing"
)

func TestGele(t *testing.T) {
	d := t.TempDir()
	f := filepath.Join(d, GelComptes)
	if Gele(f) {
		t.Fatal("gelé sans fichier")
	}
	if err := os.WriteFile(f, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	// Échec fermé : chemin vide, ou illisible (un fichier à la place d'un dossier).
	for _, p := range []string{f, "", filepath.Join(f, "x")} {
		if !Gele(p) {
			t.Fatalf("%q : pas gelé", p)
		}
	}
}
