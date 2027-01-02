package store

import (
	"bufio"
	"database/sql"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

const schemaCoupure = `CREATE TABLE a(n INTEGER PRIMARY KEY, b BLOB); CREATE TABLE b(n INTEGER PRIMARY KEY, b BLOB)`

// ecrireJusquALaCoupure : le processus tué : écrit chaque numéro dans deux tables d'une même transaction, en efface
// d'anciens, et l'annonce une fois Tx rendu.
func ecrireJusquALaCoupure(chemin string) {
	db, err := Ouvrir(chemin, 1, schemaCoupure)
	if err != nil {
		panic(err)
	}
	var dernier int
	db.QueryRow(`SELECT coalesce(max(n), 0) FROM a`).Scan(&dernier)
	l, v := NewLots(db), NewVidage(db)
	go func() {
		for range time.Tick(20 * time.Millisecond) {
			v.Maintenant()
		}
	}()
	dits := make(chan int, 64)
	for i := range 4 {
		go func() {
			for n := dernier + 1 + i; ; n += 4 {
				if err := l.Tx(func(tx *Tx) error {
					if _, err := tx.Exec(`INSERT INTO a VALUES(?, randomblob(3000))`, n); err != nil {
						return err
					}
					if _, err := tx.Exec(`DELETE FROM a WHERE n=?`, n-400); err != nil {
						return err
					}
					if _, err := tx.Exec(`DELETE FROM b WHERE n=?`, n-400); err != nil {
						return err
					}
					_, err := tx.Exec(`INSERT INTO b VALUES(?, randomblob(3000))`, n)
					return err
				}); err != nil {
					panic(err)
				}
				dits <- n
			}
		}()
	}
	for n := range dits {
		fmt.Println(n)
	}
}

// Serveur tué en pleine écriture (kill -9) : rien d'annoncé n'est perdu, aucune transaction n'est à moitié faite, et la
// base repart.
func TestCoupure(t *testing.T) {
	if p := os.Getenv("SHH_ESSAI_COUPURE"); p != "" {
		ecrireJusquALaCoupure(p)
	}
	chemin := filepath.Join(t.TempDir(), "x.db")
	for tour := range 6 {
		c := exec.Command(os.Args[0], "-test.run", "^TestCoupure$")
		c.Env = append(os.Environ(), "SHH_ESSAI_COUPURE="+chemin)
		sortie, err := c.StdoutPipe()
		if err != nil {
			t.Fatal(err)
		}
		if err := c.Start(); err != nil {
			t.Fatal(err)
		}
		annonces := map[int]bool{}
		for s := bufio.NewScanner(sortie); s.Scan(); {
			var n int
			if k, _ := fmt.Sscan(s.Text(), &n); k == 1 {
				annonces[n] = true
				// Compté depuis la dixième écriture : une machine lente met plus longtemps à démarrer.
				if len(annonces) == 10 {
					time.AfterFunc(time.Duration(50+37*tour)*time.Millisecond, func() { c.Process.Kill() })
				}
			}
		}
		c.Wait()
		if len(annonces) < 10 {
			t.Fatal("tour", tour, ": le processus n'a presque rien écrit :", len(annonces))
		}
		db, err := Ouvrir(chemin, 1, schemaCoupure)
		if err != nil {
			t.Fatal(err)
		}
		verifierCoupure(t, db, annonces)
		db.Close()
	}
}

func verifierCoupure(t *testing.T, db *sql.DB, annonces map[int]bool) {
	t.Helper()
	var integre string
	var moities, dernier int
	if err := db.QueryRow(`SELECT (SELECT * FROM pragma_integrity_check), (SELECT count(*) FROM a WHERE n NOT IN (SELECT n FROM b))
		+ (SELECT count(*) FROM b WHERE n NOT IN (SELECT n FROM a)), (SELECT max(n) FROM a)`).Scan(&integre, &moities, &dernier); err != nil {
		t.Fatal(err)
	}
	if integre != "ok" || moities != 0 {
		t.Fatal(integre, moities, "transactions à moitié faites")
	}
	for n := range annonces {
		var la bool
		if err := db.QueryRow(`SELECT EXISTS(SELECT 1 FROM a WHERE n=?)`, n).Scan(&la); err != nil {
			t.Fatal(err)
		}
		if !la && n > dernier-300 { // plus vieux : effacé depuis
			t.Fatal("annoncé puis perdu :", n, "sur", dernier)
		}
	}
}
