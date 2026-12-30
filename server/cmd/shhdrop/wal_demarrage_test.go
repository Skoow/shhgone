package main

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/store"
)

// Vidage des WAL avant l'écoute : une ligne effacée par un serveur arrêté brutalement (son -wal
// resté sur le disque) n'est plus lisible dès que le serveur écoute.
func TestVidageAvantLEcoute(t *testing.T) {
	cfg := adminSetup(t)
	cfg.Listen, cfg.StorageMaxBytes = "127.0.0.1:0", 1<<30
	cles, err := compte.LireCles(cfg.ComptesCleFile)
	if err != nil {
		t.Fatal(err)
	}
	base := filepath.Join(cfg.DataDir, "comptes.db")
	db, err := compte.OuvrirBase(base)
	if err != nil {
		t.Fatal(err)
	}
	h := inscrireTest(t, db, cles, "zorglubien")
	if err := store.Checkpoint(db); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`DELETE FROM comptes WHERE h=?`, h[:]); err != nil {
		t.Fatal(err)
	}
	// Arrêt brutal : copie des fichiers tels quels, base encore ouverte (la fermer viderait le WAL).
	copie := adminSetup(t)
	copie.Listen, copie.StorageMaxBytes, copie.ComptesCleFile = cfg.Listen, cfg.StorageMaxBytes, cfg.ComptesCleFile
	base2 := filepath.Join(copie.DataDir, "comptes.db")
	for _, f := range []string{"", "-wal"} {
		b, err := os.ReadFile(base + f)
		if err != nil || os.WriteFile(base2+f, b, 0o600) != nil {
			t.Fatal(f, err)
		}
	}
	db.Close()
	lisible := func() bool {
		for _, f := range []string{base2, base2 + "-wal"} {
			if b, _ := os.ReadFile(f); bytes.Contains(b, h[:]) {
				return true
			}
		}
		return false
	}
	if !lisible() {
		t.Fatal("témoin : compte effacé déjà illisible avant le démarrage")
	}
	startServe(t, copie)
	if lisible() {
		t.Error("compte effacé encore lisible pendant que le serveur écoute")
	}
}
