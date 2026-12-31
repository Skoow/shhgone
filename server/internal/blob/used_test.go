package blob

import (
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"testing"
)

const id3 = "CCCCCCCCCCCCCCCCCCCCCC"

// scanned : somme des tailles relue sur le disque (la vérité du moment).
func scanned(t *testing.T, s *Store) int64 {
	t.Helper()
	n, err := s.scan()
	if err != nil {
		t.Fatal(err)
	}
	return n
}

func used(t *testing.T, s *Store) int64 {
	t.Helper()
	n, err := s.UsedBytes()
	if err != nil {
		t.Fatal(err)
	}
	return n
}

// UsedBytes ne relit plus le dossier à chaque appel. Un compteur en
// mémoire, initialisé par une lecture du dossier, suit Reserve et Delete.
func TestUsedBytesIsACounter(t *testing.T) {
	s := newStore(t)
	if err := s.Reserve(id1, 100); err != nil { // avant la première lecture : vu par elle
		t.Fatal(err)
	}
	if n := used(t, s); n != 100 {
		t.Fatal(n)
	}
	if err := s.Reserve(id2, 50); err != nil {
		t.Fatal(err)
	}
	if n := used(t, s); n != 150 {
		t.Fatal("après Reserve", n)
	}
	// Échecs : rien ne bouge.
	if err := s.Reserve(id1, 500); err == nil {
		t.Fatal("réservation en double acceptée")
	}
	if err := s.Delete(id3); err != nil {
		t.Fatal(err)
	}
	if n := used(t, s); n != 150 {
		t.Fatal("après des échecs", n)
	}
	if err := s.Delete(id2); err != nil {
		t.Fatal(err)
	}
	if n := used(t, s); n != 100 {
		t.Fatal("après Delete", n)
	}
	// Pas de relecture du dossier : un fichier posé hors du Store n'est vu qu'au redémarrage.
	if err := os.WriteFile(filepath.Join(s.Dir, id3), make([]byte, 7), 0o600); err != nil {
		t.Fatal(err)
	}
	if n := used(t, s); n != 100 {
		t.Fatal("le dossier a été relu", n)
	}
	if n := used(t, &Store{Dir: s.Dir}); n != 107 {
		t.Fatal("après un redémarrage", n)
	}
}

// Fichiers déjà là au démarrage, première opération avant toute lecture du compteur : rien d'oublié ni de compté
// deux fois.
func TestUsedBytesAuDemarrage(t *testing.T) {
	avant := newStore(t)
	for id, n := range map[string]int64{id1: 100, id2: 50} {
		if err := avant.Reserve(id, n); err != nil {
			t.Fatal(err)
		}
	}
	for quoi, c := range map[string]struct {
		f func(*Store) error
		n int64
	}{
		"réservation": {func(s *Store) error { return s.Reserve(id3, 30) }, 180},
		"suppression": {func(s *Store) error { return s.Delete(id3) }, 150},
	} {
		s := &Store{Dir: avant.Dir}
		if err := c.f(s); err != nil {
			t.Fatal(err)
		}
		if n := used(t, s); n != c.n {
			t.Error(quoi, n)
		}
		s.Delete(id3)
	}
}

// Opérations en parallèle dès la première lecture du dossier (à lancer avec -race) : au repos, le compteur est
// la somme réelle.
func TestUsedBytesConcurrent(t *testing.T) {
	s := newStore(t)
	if err := os.MkdirAll(s.Dir, 0o700); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for g := 0; g < 8; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 60; i++ {
				id := fmt.Sprintf("%022d", g*1000+i)
				if err := s.Reserve(id, int64(1000+i)); err != nil {
					t.Error(err)
				}
				if _, err := s.UsedBytes(); err != nil {
					t.Error(err)
				}
				if i%3 != 0 {
					if err := s.Delete(id); err != nil {
						t.Error(err)
					}
				}
			}
		}()
	}
	wg.Wait()
	truth := scanned(t, s)
	if truth == 0 {
		t.Fatal("aucun fichier gardé")
	}
	if n := used(t, s); n != truth {
		t.Fatalf("compteur %d, somme réelle %d", n, truth)
	}
}
