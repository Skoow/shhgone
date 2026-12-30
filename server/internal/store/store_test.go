package store

import (
	"errors"
	"testing"
)

// Réglages appliqués à la connexion ouverte par le DSN.
func TestPragmas(t *testing.T) {
	db, _ := baseVidage(t)
	for nom, attendu := range map[string]string{"journal_mode": "wal", "synchronous": "2", "secure_delete": "1",
		"busy_timeout": busyTimeoutMs, "foreign_keys": "1", "temp_store": "2", "journal_size_limit": "0", "wal_autocheckpoint": "8000"} {
		var v string
		if err := db.QueryRow("PRAGMA " + nom).Scan(&v); err != nil || v != attendu {
			t.Errorf("%s = %q (%v), attendu %q", nom, v, err, attendu)
		}
	}
}

// Un vidage empêché par un lecteur est dit, jamais tu ; il réussit ensuite.
func TestCheckpointBusy(t *testing.T) {
	db, dir := baseVidage(t)
	if _, err := db.Exec("PRAGMA busy_timeout=50"); err != nil {
		t.Fatal(err)
	}
	ecrire(t, db)
	partir := lecteurExterne(t, dir)
	if err := Checkpoint(db); !errors.Is(err, ErrCheckpointBusy) {
		t.Fatal("base occupée :", err)
	}
	partir()
	if err := Checkpoint(db); err != nil || tailleWAL(t, dir) != 0 {
		t.Fatal("vidage :", err, tailleWAL(t, dir))
	}
}
