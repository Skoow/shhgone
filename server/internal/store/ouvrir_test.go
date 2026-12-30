package store

import (
	"bytes"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

const (
	depart = `CREATE TABLE a(x INTEGER NOT NULL)`
	ajout  = `ALTER TABLE a ADD COLUMN y INTEGER NOT NULL DEFAULT 7`
)

// Une version suivante monte depuis le schéma de départ, tout ou rien ; une base neuve passe par les
// mêmes étapes ; droits resserrés.
func TestOuvrirMonte(t *testing.T) {
	p := filepath.Join(t.TempDir(), "a.db")
	db, err := Ouvrir(p, 24, depart)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO a VALUES(1)`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	os.Chmod(p, 0o644)
	etat := func(p string) (v, n, y int) {
		t.Helper()
		db, err := sql.Open("sqlite", "file:"+p+"?"+Pragmas)
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		if err := db.QueryRow(`SELECT (SELECT user_version FROM pragma_user_version), count(*) FROM a`).Scan(&v, &n); err != nil {
			t.Fatal(err)
		}
		db.QueryRow(`SELECT sum(y) FROM a`).Scan(&y)
		return v, n, y
	}
	if _, err := Ouvrir(p, 25, depart, ajout+`; CREATE TABLE a(x)`); err == nil {
		t.Fatal("étape fausse acceptée")
	}
	if v, n, y := etat(p); v != 24 || n != 1 || y != 0 {
		t.Fatal("étape ratée, à moitié faite :", v, n, y)
	}
	for range 2 { // la seconde ouverture n'a plus rien à faire
		if db, err = Ouvrir(p, 25, depart, ajout); err != nil {
			t.Fatal(err)
		}
		db.Close()
		if v, n, y := etat(p); v != 25 || n != 1 || y != 7 {
			t.Fatal("montée :", v, n, y)
		}
	}
	if st, _ := os.Stat(p); st.Mode().Perm() != 0o600 {
		t.Errorf("droits : %o", st.Mode().Perm())
	}
	neuve := filepath.Join(t.TempDir(), "b.db")
	if db, err = Ouvrir(neuve, 25, depart, ajout); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if v, n, _ := etat(neuve); v != 25 || n != 0 {
		t.Fatal("base neuve :", v, n)
	}
}

// Version sans étape qui en parte (plus ancienne ou plus récente) : refusée, pas un octet changé ;
// base sans version mais pas vide : refusée aussi.
func TestOuvrirAutreVersion(t *testing.T) {
	for _, v := range []string{"1", "23", "26", "0"} {
		p := filepath.Join(t.TempDir(), "a.db")
		db, err := sql.Open("sqlite", "file:"+p+"?"+Pragmas)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`CREATE TABLE a(z); PRAGMA user_version=` + v); err != nil {
			t.Fatal(err)
		}
		db.Close()
		avant, _ := os.ReadFile(p)
		db, err = Ouvrir(p, 25, depart, ajout)
		if db != nil || err == nil || v != "0" && !errors.Is(err, ErrVersion) {
			t.Fatal("version", v, ":", err)
		}
		if apres, _ := os.ReadFile(p); !bytes.Equal(avant, apres) {
			t.Fatal("version", v, ": base touchée")
		}
	}
}
