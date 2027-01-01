package janitor

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

// Les dates du dossier de données, du gel, des bases et de la file des comptes effacés disent l'heure du dernier gel,
// de la dernière connexion, du dernier message ou du dernier effacement. Après brouillerDates, leurs dates de contenu
// et d'accès sont à l'epoch (le ctime prend l'heure du passage).
func TestBrouillageDesDatesDuDossierDeDonnees(t *testing.T) {
	dir := t.TempDir()
	noms := []string{"", "gel-comptes", "gel-fichiers", "ferme", "comptes.db", "comptes.db-wal", "comptes.db-shm", "stats.db", "stats.db-wal", "stats.db-shm",
		"messagerie.db", "messagerie.db-wal", "messagerie.db-shm", "supprimes"}
	for _, n := range noms[1:] {
		if err := os.WriteFile(filepath.Join(dir, n), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	maintenant := time.Now()
	for _, n := range noms {
		p := filepath.Join(dir, n)
		if err := os.Chtimes(p, maintenant, maintenant); err != nil {
			t.Fatal(err)
		}
	}
	if err := brouillerDates(dir, nil); err != nil {
		t.Fatal(err)
	}
	for _, n := range noms {
		fi, err := os.Stat(filepath.Join(dir, n))
		if err != nil {
			t.Fatal(err)
		}
		if !fi.ModTime().Equal(time.Unix(0, 0)) {
			t.Errorf("%q : date de modification %v après le brouillage (attendu : epoch)", "data/"+n, fi.ModTime())
		}
		if a := fi.Sys().(*syscall.Stat_t).Atim; a.Sec != 0 {
			t.Errorf("%q : date d'accès %v après le brouillage (attendu : epoch)", "data/"+n, a)
		}
	}
	// Fichiers absents (pas de gel) : pas une erreur.
	if err := os.Remove(filepath.Join(dir, "gel-comptes")); err != nil {
		t.Fatal(err)
	}
	if err := brouillerDates(dir, nil); err != nil {
		t.Fatal("sans gel :", err)
	}
}
