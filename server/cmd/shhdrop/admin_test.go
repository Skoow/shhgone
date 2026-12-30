package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/config"
)

func TestAdminFreeze(t *testing.T) {
	cfg := adminSetup(t)
	f := filepath.Join(cfg.DataDir, "frozen")
	for range 2 { // idempotent
		if code, out, e := run(cfg, "freeze"); code != 0 || !strings.Contains(out, cfg.DataDir) || !strings.Contains(out, "suspendus") {
			t.Fatal(code, out, e)
		}
		fi, err := os.Stat(f)
		if err != nil || fi.Mode().Perm() != 0o600 {
			t.Fatal(err, fi)
		}
	}
	for range 2 {
		if code, out, e := run(cfg, "unfreeze"); code != 0 || !strings.Contains(out, cfg.DataDir) || !strings.Contains(out, "rétablis") {
			t.Fatal(code, out, e)
		}
		if _, err := os.Stat(f); err == nil {
			t.Fatal("fichier encore là")
		}
	}
}

// Les commandes de l'ancien service sont inconnues, comme toute autre faute.
func TestAdminUsage(t *testing.T) {
	cfg := adminSetup(t)
	for _, a := range [][]string{{}, {"inconnu"}, {"freeze", "x"}, {"unfreeze", "x"}, {"destroy", "-"}, {"wipe", "--yes"},
		{"signales"}, {"paiement", "etat"}} {
		if code, _, _ := run(cfg, a...); code != 2 {
			t.Fatalf("%v: code %d", a, code)
		}
	}
}

// Sur un SHH_DATA_DIR mal orthographié ou vide, rien ne doit être créé, et le code de sortie doit
// être non nul.
func TestAdminRefusesWrongDataDir(t *testing.T) {
	parent := t.TempDir()
	empty := filepath.Join(parent, "vide")
	os.Mkdir(empty, 0o700)
	for _, dir := range []string{filepath.Join(parent, "typo"), empty, "relatif/data"} {
		cfg := config.Config{DataDir: dir, Now: time.Now, StorageMaxBytes: 1 << 40, Comptes: true, ComptesCleFile: cleCompteTest(t)}
		for _, a := range [][]string{{"freeze"}, {"unfreeze"}, {"bannir", "-"}, {"bannis", "liste"}} {
			code, out, errOut := runIn(cfg, "zorglubien\n", a...)
			if code != 1 || out != "" || !strings.Contains(errOut, "comptes.db") || strings.Contains(errOut, "zorglubien") {
				t.Fatalf("%s %v : code %d, %q %q", dir, a, code, out, errOut)
			}
		}
		if _, err := os.Stat(filepath.Join(parent, "typo")); !os.IsNotExist(err) {
			t.Fatal("dossier créé")
		}
		if es, _ := os.ReadDir(empty); len(es) != 0 {
			t.Fatalf("fichiers créés : %v", es)
		}
	}
}

// Le gel et le dégel ne laissent l'heure de l'action ni sur
// frozen ni sur le dossier de données (dates de contenu et d'accès à l'epoch tout de suite ; le
// ctime est ramené par le janitor).
func TestGelSansDate(t *testing.T) {
	dir := t.TempDir()
	frozen := filepath.Join(dir, "frozen")
	epoch := time.Unix(0, 0)
	if err := freeze(frozen); err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{frozen, dir} {
		if fi, err := os.Stat(p); err != nil || !fi.ModTime().Equal(epoch) {
			t.Fatalf("après le gel, %s : %v %v", p, fi.ModTime(), err)
		}
	}
	if err := unfreeze(frozen); err != nil {
		t.Fatal(err)
	}
	if fi, err := os.Stat(dir); err != nil || !fi.ModTime().Equal(epoch) {
		t.Fatalf("après le dégel, dossier : %v %v", fi.ModTime(), err)
	}
}
