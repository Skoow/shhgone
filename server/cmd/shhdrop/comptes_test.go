package main

import (
	"bytes"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/api"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/limits"
)

// Compte désactivé : setupComptes ne lit rien et ne crée rien.
func TestSetupComptesDesactive(t *testing.T) {
	dir := t.TempDir()
	c, err := setupComptes(config.Config{DataDir: dir, ComptesCleFile: filepath.Join(dir, "absente")})
	if err != nil || c != nil {
		t.Fatalf("%v %v", c, err)
	}
	if es, _ := os.ReadDir(dir); len(es) != 0 {
		t.Fatalf("fichiers créés : %v", es)
	}
}

// Compte activé : clé du serveur lue (refus au démarrage si elle est fausse), comptes.db créée
// en 0600 dans SHH_DATA_DIR ; rien n'est encore servi.
func TestSetupComptesActive(t *testing.T) {
	dir, secrets := t.TempDir(), t.TempDir()
	cle := filepath.Join(secrets, "cle")
	if err := os.WriteFile(cle, bytes.Repeat([]byte{9}, 32), 0o400); err != nil {
		t.Fatal(err)
	}
	cfg := config.Config{DataDir: dir, Comptes: true, ComptesCleFile: cle}
	c, err := setupComptes(cfg)
	if err != nil || c == nil || c.db == nil || c.cles.Pseudo == [32]byte{} {
		t.Fatalf("%v %v", c, err)
	}
	c.db.Close()
	c.msg.Close()
	for _, f := range []string{"comptes.db", "messagerie.db"} {
		st, err := os.Stat(filepath.Join(dir, f))
		if err != nil || st.Mode().Perm() != 0o600 {
			t.Fatalf("%s : %v %v", f, st, err)
		}
	}
	if err := os.Chmod(cle, 0o644); err != nil {
		t.Fatal(err)
	}
	if c, err := setupComptes(cfg); err == nil {
		c.db.Close()
		c.msg.Close()
		t.Fatal("clé lisible par tous acceptée")
	} else if msg := publicMessage(err); !strings.Contains(msg, "SHH_COMPTES_CLE_FILE") {
		t.Fatal("message pour l'exploitant attendu :", msg)
	}
}

// SHH_COMPTES=0 : ni service, ni routes du compte, ni origine. Version minimale de l'app :
// transmise avec ou sans compte.
func TestReglages(t *testing.T) {
	cfg := config.Config{DataDir: t.TempDir(), Origin: origineTest, AppVersionMin: [3]int{1, 4, 0}}
	if err := brancherComptes(cfg, nil, nil, nil); err != nil {
		t.Fatal(err)
	}
	if r := reglages(cfg, nil, api.Turn{}); r.Comptes != nil || r.Annuaire != nil || r.Boites != nil || r.Origin != "" ||
		r.VersionMin.Etat() != cfg.AppVersionMin {
		t.Fatalf("%+v", r)
	}
	cfg = adminSetup(t)
	cfg.AppVersionMin = [3]int{1, 4, 0}
	cpt, err := setupComptes(cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer cpt.db.Close()
	defer cpt.msg.Close()
	if err := brancherComptes(cfg, cpt, limits.New(time.Now), nil); err != nil || cpt.svc == nil {
		t.Fatal(err)
	}
	if r := reglages(cfg, cpt, api.Turn{}); r.Comptes != cpt.svc || r.Annuaire != cpt.annuaire || r.Boites != cpt.boites ||
		r.Origin != origineTest || r.VersionMin.Etat() != cfg.AppVersionMin {
		t.Fatalf("%+v", r)
	}
}

// Compte banni par le service branché comme par serve, puis effacé : il est noté dans supprimes/ (une
// sauvegarde restaurée l'efface de nouveau).
func TestBrancherComptesEffacement(t *testing.T) {
	cfg := adminSetup(t)
	cpt, err := setupComptes(cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer cpt.db.Close()
	defer cpt.msg.Close()
	if err := brancherComptes(cfg, cpt, limits.New(time.Now), nil); err != nil {
		t.Fatal(err)
	}
	h := inscrireTest(t, cpt.db, cpt.cles, "lea")
	if _, err := cpt.svc.Bannir(h, 6); err != nil {
		t.Fatal(err)
	}
	if _, err := cpt.svc.Effacer(time.Now().Add((compte.BlocageJours + 1) * 24 * time.Hour)); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(cfg.DataDir, compte.DossierSupprimes, hex.EncodeToString(h[:]))); err != nil {
		t.Fatal("compte effacé non noté :", err)
	}
}
