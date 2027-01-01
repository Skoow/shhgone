package main

import (
	"bytes"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/maintenance"
	"github.com/skoow/shhdrop/server/internal/segments"
)

// messagerieTest : une messagerie.db d'un démarrage précédent sous cfg : une boîte (rend son jeton
// d'écriture) de n trames et, si point, un point.
func messagerieTest(t *testing.T, cfg config.Config, n int, point bool) [32]byte {
	t.Helper()
	msg, err := boites.OuvrirBase(filepath.Join(cfg.DataDir, "messagerie.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer msg.Close()
	b, err := boites.NewService(msg, func([]byte) error { return nil }, time.Now, 1<<40, 1<<40, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	e := [32]byte(alea(32))
	if _, err := b.Creer(e, [][32]byte{[32]byte(alea(32))}, nil); err != nil {
		t.Fatal(err)
	}
	if n > 0 {
		if _, err := b.Deposer(e, [16]byte{1}, slices.Repeat([][]byte{trame4()}, n)); err != nil {
			t.Fatal(err)
		}
	}
	if point {
		p := make([]byte, boites.TaillePoint)
		copy(p, "SHP1")
		p[11] = 1
		if err := b.PoserPoint(e, p); err != nil {
			t.Fatal(err)
		}
	}
	return e
}

// trame4 : trame SHC4 non volatile.
func trame4() []byte {
	tr := bytes.Repeat([]byte{0x5A}, boites.TailleTrame)
	copy(tr, "SHC4\x00\x00\x00\x00")
	return tr
}

// Un serveur complet qui sert puis s'arrête n'écrit que sa ligne d'écoute, rien sur stderr.
func TestSortieDuServeur(t *testing.T) {
	stderr := capturerStderr(t)
	cfg := adminSetup(t)
	cfg.Listen, cfg.StorageMaxBytes = "127.0.0.1:0", 1<<30
	addr, stdout, stop := serveur(t, cfg)
	appel(t, addr, "POST", "/api/account/signin/begin", []byte(`{}`))
	appel(t, addr, "GET", "/api/boxes/ws", nil)
	stop()
	if got := stdout.String(); !strings.HasPrefix(got, "SHH_LISTENING 127.0.0.1:") || strings.Count(got, "\n") != 1 {
		t.Fatalf("stdout : %q", got)
	}
	if got := stderr(); got != "" {
		t.Fatalf("stderr : %q", got)
	}
}

// SHH_STORAGE_MAX ne tient plus sur le disque : le redémarrage n'est pas refusé (il faut servir pour
// livrer et effacer, donc rendre de la place).
func TestDisquePleinAuRedemarrage(t *testing.T) {
	cfg := adminSetup(t)
	cfg.Listen, cfg.StorageMaxBytes = "127.0.0.1:0", 1<<30
	orig := diskFree
	t.Cleanup(func() { diskFree = orig })
	diskFree = func(string) (uint64, error) { return 1 << 20, nil }
	startServe(t, cfg)
}

// donnerPlace : à chaque lecteur la place d'un fichier de 50 Mo, comme un jeton d'espace déposé.
func donnerPlace(t *testing.T, cfg config.Config) {
	t.Helper()
	db, err := sql.Open("sqlite", "file:"+filepath.Join(cfg.DataDir, "messagerie.db")+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`INSERT INTO places(h, boite, l, jour) SELECT randomblob(32), boite, l, 86400000000 FROM lecteurs`); err != nil {
		t.Fatal(err)
	}
}

// Fichiers de la messagerie, branchés comme par serve : dans fichiers/, sous SHH_STORAGE_MAX moins
// la place des messages, et aucun nouveau pendant un gel.
func TestFichiersSousLePlafond(t *testing.T) {
	cfg := adminSetup(t)
	e := messagerieTest(t, cfg, 0, false)
	ouvrir := func() *comptes {
		t.Helper()
		cpt, err := setupComptes(cfg)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { cpt.msg.Close(); cpt.db.Close() })
		if err := ouvrirFichiers(cfg, cpt, nil); err != nil {
			t.Fatal(err)
		}
		return cpt
	}
	a, b := [32]byte(alea(32)), [32]byte(alea(32))
	cpt := ouvrir()
	if _, err := cpt.boites.Creer(e, [][32]byte{a, b}, nil); err != nil {
		t.Fatal(err)
	}
	donnerPlace(t, cfg)
	if err := freeze(maintenance.Gels(cfg.DataDir).Fichier(maintenance.Fichiers)); err != nil {
		t.Fatal(err)
	}
	if _, err := cpt.boites.CreerFichier(e, a, [16]byte(alea(16)), 1, 1); !errors.Is(err, boites.ErrPleine) {
		t.Fatal("fichier accepté pendant le gel :", err)
	}
	// Les messages passent toujours.
	if _, err := cpt.boites.Deposer(e, [16]byte{1}, [][]byte{trame4()}); err != nil {
		t.Fatal("message refusé pendant le gel :", err)
	}
	if err := unfreeze(maintenance.Gels(cfg.DataDir).Fichier(maintenance.Fichiers)); err != nil {
		t.Fatal(err)
	}
	avant := cpt.boites.Place()
	if _, err := cpt.boites.CreerFichier(e, a, [16]byte(alea(16)), 3, 1); err != nil {
		t.Fatal(err)
	}
	if u := cpt.boites.Place() - avant; u != segments.TotalSize(3) || cpt.boites.OctetsFichiers() != u {
		t.Fatal("place d'un fichier :", u)
	}
	if es, err := os.ReadDir(filepath.Join(cfg.DataDir, dirFichiers)); err != nil || len(es) != 1 {
		t.Fatal("dossier des fichiers :", es, err)
	}
	// Plafond trop petit pour un fichier de plus.
	cfg.StorageMaxBytes = segments.TotalSize(3)
	if _, err := ouvrir().boites.CreerFichier(e, a, [16]byte(alea(16)), 1, 1); !errors.Is(err, boites.ErrPleine) {
		t.Fatal("fichier au-delà du plafond :", err)
	}
}

// Purge des trames échues au démarrage : effacées aussi du WAL de messagerie.db, serveur en marche.
func TestPurgeMessagerieVideLeWAL(t *testing.T) {
	cfg := adminSetup(t)
	cfg.Listen, cfg.StorageMaxBytes = "127.0.0.1:0", 1<<30
	messagerieTest(t, cfg, 2, false)
	db := filepath.Join(cfg.DataDir, "messagerie.db")
	lisible := func() bool {
		for _, f := range []string{db, db + "-wal"} {
			if raw, _ := os.ReadFile(f); bytes.Contains(raw, trame4()[64:128]) {
				return true
			}
		}
		return false
	}
	if !lisible() {
		t.Fatal("trames jamais écrites : la recherche ne prouve rien")
	}
	cfg.Now = func() time.Time { return time.Now().AddDate(0, 0, boites.JoursTrames) }
	startServe(t, cfg)
	for fin := time.Now().Add(5 * time.Second); lisible(); time.Sleep(20 * time.Millisecond) {
		if time.Now().After(fin) {
			t.Fatal("trames échues encore lisibles sur le disque")
		}
	}
}
