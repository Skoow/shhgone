package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/maintenance"
)

func TestAdminFreeze(t *testing.T) {
	cfg := adminSetup(t)
	for _, c := range []struct {
		args              []string
		comptes, fichiers bool // gelés après la commande
	}{
		{[]string{"freeze", "comptes"}, true, false},
		{[]string{"freeze", "comptes"}, true, false}, // idempotent
		{[]string{"freeze", "fichiers"}, true, true},
		{[]string{"unfreeze", "comptes"}, false, true},
		{[]string{"unfreeze", "fichiers"}, false, false},
		{[]string{"freeze"}, true, true},
		{[]string{"unfreeze"}, false, false},
		{[]string{"unfreeze"}, false, false},
	} {
		fait := map[string]string{"freeze": "en pause", "unfreeze": "de retour"}[c.args[0]]
		if code, out, e := run(cfg, c.args...); code != 0 || !strings.Contains(out, cfg.DataDir) || !strings.Contains(out, fait) {
			t.Fatal(c.args, code, out, e)
		}
		for f, gele := range map[string]bool{maintenance.Comptes: c.comptes, maintenance.Fichiers: c.fichiers, maintenance.Appels: false} {
			fi, err := os.Stat(maintenance.Gels(cfg.DataDir).Fichier(f))
			if (err == nil) != gele || err == nil && fi.Mode().Perm() != 0o600 {
				t.Fatal(c.args, f, err, fi)
			}
		}
	}
}

func TestAdminFermerOuvrir(t *testing.T) {
	cfg := adminSetup(t)
	f := filepath.Join(cfg.DataDir, maintenance.Ferme)
	for _, c := range []struct {
		cmd, dit string
		ferme    bool
	}{{"fermer", "fermés", true}, {"fermer", "fermés", true}, {"ouvrir", "rouverts", false}, {"ouvrir", "rouverts", false}} {
		if code, out, e := run(cfg, c.cmd); code != 0 || !strings.Contains(out, c.dit) {
			t.Fatal(c.cmd, code, out, e)
		}
		if maintenance.Pose(f) != c.ferme {
			t.Fatal(c.cmd)
		}
	}
}

func TestAdminUsage(t *testing.T) {
	cfg := adminSetup(t)
	for _, a := range [][]string{{}, {"inconnu"}, {"freeze", "x"}, {"unfreeze", "x"}, {"freeze", "comptes", "fichiers"}, {"etat", "x"}, {"fermer", "x"}, {"ouvrir", "x"}, {"wipe", "--yes"}} {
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
		for _, a := range [][]string{{"freeze"}, {"unfreeze"}, {"fermer"}, {"ouvrir"}, {"bannir", "-"}, {"bannis", "liste"}} {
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
// le fichier de gel ni sur le dossier de données (dates de contenu et d'accès à l'epoch tout de suite ; le
// ctime est ramené par le janitor).
func TestGelSansDate(t *testing.T) {
	dir := t.TempDir()
	gel := maintenance.Gels(dir).Fichier(maintenance.Comptes)
	epoch := time.Unix(0, 0)
	if err := freeze(gel); err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{gel, dir} {
		if fi, err := os.Stat(p); err != nil || !fi.ModTime().Equal(epoch) {
			t.Fatalf("après le gel, %s : %v %v", p, fi.ModTime(), err)
		}
	}
	if err := unfreeze(gel); err != nil {
		t.Fatal(err)
	}
	if fi, err := os.Stat(dir); err != nil || !fi.ModTime().Equal(epoch) {
		t.Fatalf("après le dégel, dossier : %v %v", fi.ModTime(), err)
	}
}
