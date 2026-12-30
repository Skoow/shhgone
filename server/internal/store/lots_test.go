package store

import (
	"database/sql"
	"errors"
	"path/filepath"
	"strconv"
	"sync"
	"testing"
)

var errRefus = errors.New("refus")

func bancLots(t *testing.T) (*sql.DB, *Lots) {
	db, err := Ouvrir(filepath.Join(t.TempDir(), "x.db"), 1, `CREATE TABLE x(n INTEGER PRIMARY KEY)`)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db, NewLots(db)
}

func somme(t *testing.T, db *sql.DB) (n int) {
	if err := db.QueryRow(`SELECT coalesce(sum(n), 0) FROM x`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// ensemble : fs demandées pendant qu'une première transaction est en cours, donc réunies dans la suivante ;
// rend l'erreur de chacune.
func ensemble(t *testing.T, l *Lots, fs ...func(*Tx) error) []error {
	errs := make([]error, len(fs))
	var wg sync.WaitGroup
	if err := l.Tx(func(*Tx) error {
		for i, f := range fs {
			wg.Go(func() { errs[i] = l.Tx(f) })
			for {
				l.mu.Lock()
				n := len(l.attente)
				l.mu.Unlock()
				if n == i+1 {
					break
				}
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	wg.Wait()
	return errs
}

func ajouter(n int, vu **sql.Tx, err error) func(*Tx) error {
	return func(tx *Tx) error {
		*vu = tx.Tx
		if _, err := tx.Exec(`INSERT INTO x VALUES(?)`, n); err != nil {
			return err
		}
		return err
	}
}

// Demandes en attente : une seule transaction ; celle qui échoue ou panique ne défait que ses écritures.
func TestLots(t *testing.T) {
	db, l := bancLots(t)
	var a, b, c, d *sql.Tx
	errs := ensemble(t, l, ajouter(1, &a, nil), ajouter(2, &b, errRefus), func(tx *Tx) error {
		ajouter(4, &c, nil)(tx)
		panic("x")
	}, ajouter(8, &d, nil))
	if a == nil || a != b || a != c || a != d {
		t.Fatal("transactions différentes")
	}
	if errs[0] != nil || errs[1] != errRefus || errs[2] != ErrPanique || errs[3] != nil {
		t.Fatal(errs)
	}
	if n := somme(t, db); n != 9 {
		t.Fatal(n)
	}
}

// Seule, une demande qui échoue ou panique n'écrit rien et rend la connexion.
func TestLotsSeule(t *testing.T) {
	db, l := bancLots(t)
	var x *sql.Tx
	if err := l.Tx(ajouter(1, &x, errRefus)); err != errRefus {
		t.Fatal(err)
	}
	if err := l.Tx(func(tx *Tx) error { ajouter(1, &x, nil)(tx); panic("x") }); err != ErrPanique {
		t.Fatal(err)
	}
	if n := somme(t, db); n != 0 {
		t.Fatal(n)
	}
}

// Transaction perdue en route (disque plein, par exemple) : aucune demande du lot n'est dite faite.
func TestLotsTransactionPerdue(t *testing.T) {
	db, l := bancLots(t)
	var x *sql.Tx
	errs := ensemble(t, l, ajouter(1, &x, nil), func(tx *Tx) error {
		if _, err := tx.Exec(`ROLLBACK`); err != nil {
			t.Error(err)
		}
		return errRefus
	}, ajouter(2, &x, nil))
	if errs[0] == nil || errs[1] == nil || errs[2] == nil {
		t.Fatal(errs)
	}
	if n := somme(t, db); n != 0 {
		t.Fatal(n)
	}
	if err := l.Tx(ajouter(4, &x, nil)); err != nil || somme(t, db) != 4 {
		t.Fatal(err)
	}
}

// Un refus décidé sur l'écriture d'une autre demande ne tient plus si la transaction se perd.
func TestLotsRefusNonValide(t *testing.T) {
	db, l := bancLots(t)
	var x *sql.Tx
	errs := ensemble(t, l, ajouter(1, &x, nil), func(tx *Tx) error {
		var n int
		if err := tx.QueryRow(`SELECT count(*) FROM x`).Scan(&n); err != nil || n != 1 {
			t.Error(n, err)
		}
		return errRefus
	}, func(tx *Tx) error {
		_, err := tx.Exec(`ROLLBACK`)
		return errors.Join(err, errors.New("perdue"))
	})
	if n := somme(t, db); n != 0 || errs[1] == nil || errors.Is(errs[1], errRefus) {
		t.Fatal(n, errs)
	}
}

func TestLotsEnMeme(t *testing.T) {
	db, l := bancLots(t)
	var wg sync.WaitGroup
	for i := range 500 {
		wg.Go(func() {
			var x *sql.Tx
			var err error
			if i%5 == 0 {
				err = errRefus
			}
			if e := l.Tx(ajouter(i, &x, err)); e != err {
				t.Error(e)
			}
		})
	}
	wg.Wait()
	if n := somme(t, db); n != 500*499/2-5*(100*99/2) {
		t.Fatal(n)
	}
}

// Une requête vue une fois est préparée ; au-delà de pretsMax, elle marche sans l'être.
func TestLotsPrets(t *testing.T) {
	db, l := bancLots(t)
	for i := range pretsMax + 10 {
		for range 2 {
			if err := l.Tx(func(tx *Tx) error {
				_, err := tx.Exec("INSERT INTO x SELECT coalesce(max(n), 0) + 1 FROM x -- " + strconv.Itoa(i))
				return err
			}); err != nil {
				t.Fatal(err)
			}
		}
	}
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM x`).Scan(&n); err != nil || n != 2*(pretsMax+10) || len(l.prets) != pretsMax {
		t.Fatal(n, len(l.prets), err)
	}
}
