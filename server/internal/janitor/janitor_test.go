package janitor

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

type clock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *clock) Now() time.Time      { c.mu.Lock(); defer c.mu.Unlock(); return c.t }
func (c *clock) Add(d time.Duration) { c.mu.Lock(); c.t = c.t.Add(d); c.mu.Unlock() }

// Run : le WAL est vidé et les dates du dossier sont à l'epoch, à chaque période ; une base
// occupée ailleurs (fermée ici) compte comme tour raté et n'arrête ni les dates ni la boucle.
func TestRun(t *testing.T) {
	s := &sortieTest{}
	old := sortie
	sortie = s
	t.Cleanup(func() { sortie = old })
	dir := t.TempDir()
	db, err := sql.Open("sqlite", "file:"+filepath.Join(dir, "comptes.db")+"?"+store.Pragmas)
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	defer db.Close()
	if _, err := db.Exec(`CREATE TABLE a(b); INSERT INTO a VALUES('valeur-effacée'); DELETE FROM a`); err != nil {
		t.Fatal(err)
	}
	wal := filepath.Join(dir, "comptes.db-wal")
	if fi, err := os.Stat(wal); err != nil || fi.Size() == 0 {
		t.Fatal("témoin : WAL vide", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { Run(ctx, dir, nil, []*store.Vidage{store.NewVidage(db)}, time.Millisecond); close(done) }()
	attendre := func(quoi string, ok func() bool) {
		t.Helper()
		for range 5000 {
			if ok() {
				return
			}
			time.Sleep(time.Millisecond)
		}
		t.Fatal(quoi)
	}
	attendre("WAL non vidé, ou dates gardées", func() bool {
		w, err1 := os.Stat(wal)
		b, err2 := os.Stat(filepath.Join(dir, "comptes.db"))
		return err1 == nil && err2 == nil && w.Size() == 0 && b.ModTime().Equal(time.Unix(0, 0))
	})
	e0 := Echecs()
	db.Close()
	attendre("la boucle s'arrête à la première erreur", func() bool { return Echecs()-e0 >= 3 })
	cancel()
	<-done
	if got := s.String(); got != "janitor: erreur de nettoyage\n" {
		t.Fatalf("sortie %q", got)
	}
}

// Une panique ne fait pas tomber le processus.
func TestPaniqueRecuperee(t *testing.T) {
	p0, e0 := Paniques(), Echecs()
	if err := protect(func() error { panic("x") }); err != errPanic {
		t.Fatal("panique non convertie :", err)
	}
	// Tableau de bord (D42-57) : une panique compte comme panique et comme tour raté ; une
	// erreur, comme tour raté ; un tour réussi, rien.
	protect(func() error { return errors.New("disque") })
	protect(func() error { return nil })
	if Paniques()-p0 != 1 || Echecs()-e0 != 2 {
		t.Fatalf("paniques +%d, échecs +%d", Paniques()-p0, Echecs()-e0)
	}
}

// sortieTest : stderr du janitor, lu par les tests (écrit depuis la boucle).
type sortieTest struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (s *sortieTest) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.Write(p)
}
func (s *sortieTest) String() string { s.mu.Lock(); defer s.mu.Unlock(); return s.b.String() }

// Passe quotidienne du compte : au démarrage, puis une fois par jour
// UTC (vérifié à chaque période) ; une erreur ou une panique n'arrête pas la boucle.
type effaceur struct {
	mu    sync.Mutex
	jours []time.Time
	err   error
}

func (f *effaceur) Effacer(now time.Time) (int, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.jours = append(f.jours, now)
	if f.err != nil {
		e := f.err
		f.err = nil
		panic(e)
	}
	return 0, nil
}

func (f *effaceur) n() int { f.mu.Lock(); defer f.mu.Unlock(); return len(f.jours) }

func TestComptesQuotidien(t *testing.T) {
	c := &clock{t: time.Date(2026, 11, 14, 23, 59, 0, 0, time.UTC)}
	f := &effaceur{err: errors.New("x")}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { Comptes(ctx, f, c.Now, time.Millisecond); close(done) }()
	attendre := func(n int) {
		t.Helper()
		for i := 0; i < 2000 && f.n() < n; i++ {
			time.Sleep(time.Millisecond)
		}
		if f.n() != n {
			t.Fatalf("%d passes, attendu %d", f.n(), n)
		}
	}
	// Au démarrage : la passe paniquée est réessayée au tour suivant, le même jour.
	attendre(2)
	time.Sleep(20 * time.Millisecond)
	attendre(2) // une seule passe réussie par jour
	c.Add(2 * time.Minute)
	attendre(3)
	time.Sleep(20 * time.Millisecond)
	cancel()
	<-done
	if f.n() != 3 {
		t.Fatal(f.n())
	}
}

// purgeur : faux service des boîtes ; panique au premier appel si err.
type purgeur struct{ effaceur }

func (p *purgeur) Purger(now time.Time) error { _, err := p.Effacer(now); return err }

// Boîtes : purge au démarrage puis au premier tour de chaque jour UTC ; une panique est
// réessayée au tour suivant.
func TestBoitesAuDemarrageEtChaqueJour(t *testing.T) {
	c := &clock{t: time.Date(2026, 12, 15, 23, 59, 0, 0, time.UTC)}
	p := &purgeur{effaceur{err: errors.New("x")}}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { Boites(ctx, p, c.Now, time.Millisecond); close(done) }()
	attendre := func(n int) {
		t.Helper()
		for i := 0; i < 2000 && p.n() < n; i++ {
			time.Sleep(time.Millisecond)
		}
		if p.n() != n {
			t.Fatalf("%d passes, attendu %d", p.n(), n)
		}
	}
	attendre(2)
	time.Sleep(20 * time.Millisecond)
	attendre(2)
	c.Add(2 * time.Minute)
	attendre(3)
	cancel()
	<-done
	if p.n() != 3 {
		t.Fatal(p.n())
	}
}

// Fichiers de la messagerie : une passe par période, une ligne par série d'erreurs ou de paniques.
func TestFichiersAChaquePeriode(t *testing.T) {
	s := &sortieTest{}
	old := sortie
	sortie = s
	t.Cleanup(func() { sortie = old })
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	n := 0
	go func() {
		Fichiers(ctx, func() error {
			n++
			switch n {
			case 1, 5:
				return errors.New("x")
			case 2:
				panic("y")
			case 6:
				cancel()
			}
			return nil
		}, time.Millisecond)
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("jamais fini")
	}
	if got := s.String(); got != strings.Repeat("janitor: erreur d'effacement des fichiers\n", 2) {
		t.Fatalf("sortie %q", got)
	}
}
