package store

import (
	"database/sql"
	"testing"
	"time"
)

// Une lecture n'attend pas la transaction en cours, ne voit que ce qui est validé, et n'écrit jamais.
func TestLecture(t *testing.T) {
	db, l := bancLots(t)
	r, err := NewLecture(db)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	lire := func() (n int) {
		if err := r.QueryRow(`SELECT coalesce(sum(n), 0) FROM x`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	var x *sql.Tx
	if err := l.Tx(func(tx *Tx) error {
		if err := ajouter(1, &x, nil)(tx); err != nil {
			return err
		}
		vu := make(chan int)
		go func() { vu <- lire() }()
		select {
		case n := <-vu:
			if n != 0 {
				t.Error("vu avant la validation")
			}
		case <-time.After(2 * time.Second):
			t.Error("lecture bloquée par une écriture")
		}
		return nil
	}); err != nil || lire() != 1 {
		t.Fatal(err)
	}
	if rows, err := r.Query(`INSERT INTO x VALUES(2) RETURNING n`); err == nil {
		if rows.Next(); rows.Err() == nil {
			t.Error("écriture par la connexion de lecture")
		}
		rows.Close()
	}
	if err := Checkpoint(db); err != nil {
		t.Fatal("vidage du WAL :", err)
	}
	if n := lire(); n != 1 {
		t.Fatal(n)
	}
}
