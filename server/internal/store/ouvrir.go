package store

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
)

// ErrVersion : base écrite par une autre version, dont aucune étape ne part ; elle n'est pas touchée.
var ErrVersion = errors.New("base d'une autre version")

// Ouvrir ouvre (ou crée) la base chemin : fichier créé en 0600 avant SQLite, droits resserrés (base,
// -wal, -shm), Pragmas, une seule connexion. etapes[0] crée le schéma de départ, chaque suivante monte
// d'une version ; la dernière mène à version (PRAGMA user_version). Celles qui manquent passent dans une
// seule transaction : tout ou rien, même coupée. chemin : absolu, sans « ? », « # » ni « % »
// (SHH_DATA_DIR, vérifié par config).
func Ouvrir(chemin string, version int, etapes ...string) (*sql.DB, error) {
	f, err := os.OpenFile(chemin, os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return nil, err
	}
	f.Close()
	if err := serrer(chemin); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", "file:"+chemin+"?"+Pragmas)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if err := errors.Join(monter(db, version, etapes), serrer(chemin)); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func monter(db *sql.DB, version int, etapes []string) error {
	var v int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&v); err != nil {
		return err
	}
	if v != 0 {
		faites := v - (version - len(etapes))
		if faites < 1 || faites > len(etapes) {
			return ErrVersion
		}
		etapes = etapes[faites:]
	}
	if len(etapes) == 0 {
		return nil
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, e := range append(etapes[:len(etapes):len(etapes)], fmt.Sprintf(`PRAGMA user_version=%d`, version)) {
		if _, err := tx.Exec(e); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// serrer : base et annexes en 0600 (SQLite crée -wal et -shm avec les droits de la base).
func serrer(chemin string) error {
	for _, f := range []string{chemin, chemin + "-wal", chemin + "-shm"} {
		if err := os.Chmod(f, 0o600); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return nil
}
