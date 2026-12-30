package janitor

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

// Le brouillage des dates du janitor ne visitait que les
// dossiers des partages et du salon. Le dossier de données, frozen, kill/,
// kill.key et les fichiers de la base gardaient l'heure du dernier gel, de la dernière
// destruction par l'administrateur ou de la dernière écriture. Après brouillerDates, leurs dates
// de contenu et d'accès sont à l'epoch (le ctime, lui, prend l'heure du passage), et la base
// reste utilisable.
func TestBrouillageDesDatesDuDossierDeDonnees(t *testing.T) {
	s, _ := newSvc(t)
	ready(t, s) // écrit dans shares.db-wal
	dir := filepath.Dir(s.FrozenFile)
	if err := s.PollRemoved(); err != nil { // écrit kill/ et kill.key
		t.Fatal(err)
	}
	if err := os.WriteFile(s.FrozenFile, nil, 0o600); err != nil { // gel (cmd/shhdrop freeze)
		t.Fatal(err)
	}
	// Bases du compte et du paiement (ouvertes par cmd/shhdrop dans le même dossier, revue
	// finale) : leurs dates disaient l'heure de la dernière connexion ou du dernier paiement ;
	// historique du tableau de bord (stats.db, D42-57) ; boîtes de la messagerie (messagerie.db) :
	// l'heure du dernier message ; file des comptes effacés (supprimes/) : celle du dernier effacement.
	autres := []string{"comptes.db", "comptes.db-wal", "comptes.db-shm", "paiements.db", "paiements.db-wal", "paiements.db-shm",
		"stats.db", "stats.db-wal", "stats.db-shm", "messagerie.db", "messagerie.db-wal", "messagerie.db-shm", "supprimes"}
	for _, n := range autres {
		if err := os.WriteFile(filepath.Join(dir, n), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	noms := append([]string{"", "frozen", "kill", "kill.key", "shares.db", "shares.db-wal", "shares.db-shm"}, autres...)
	maintenant := time.Now()
	for _, n := range noms {
		p := filepath.Join(dir, n)
		if _, err := os.Stat(p); err != nil {
			t.Fatalf("témoin : %q absent (%v)", n, err)
		}
		if err := os.Chtimes(p, maintenant, maintenant); err != nil {
			t.Fatal(err)
		}
	}
	if err := brouillerDates(dir, s.Blobs.Gate); err != nil {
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
	// Fichiers absents (pas de gel) : pas une erreur ; la base continue de servir normalement
	// (écriture et lecture).
	if err := os.Remove(s.FrozenFile); err != nil {
		t.Fatal(err)
	}
	if err := brouillerDates(dir, s.Blobs.Gate); err != nil {
		t.Fatal("sans frozen :", err)
	}
	if id, _ := create(t, s); rows(t, s, id) != 1 {
		t.Fatal("lecture après le brouillage")
	}
}
