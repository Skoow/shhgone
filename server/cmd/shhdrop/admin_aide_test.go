package main

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/config"
)

// Décision du propriétaire du 6 décembre (campagne d'essais, n° 37 ; ADMIN-13) : « help » sans
// configuration ni dossier de données ; chaque erreur d'usage renvoie vers l'aide.
func TestAdminAide(t *testing.T) {
	for _, a := range [][]string{{"shhdrop", "help"}, {"shhdrop", "--help"}, {"shhdrop", "admin", "help"}, {"shhdrop", "admin", "-h"}} {
		var o, e bytes.Buffer
		if c := runCmd(a, &o, &e); c != 0 || !strings.Contains(o.String(), "bannir -") ||
			!strings.Contains(o.String(), "freeze | unfreeze") || e.Len() != 0 {
			t.Fatalf("%v : %d %q %q", a, c, o.String(), e.String())
		}
	}
	cfg := config.Config{DataDir: t.TempDir(), Now: time.Now}
	for _, a := range [][]string{{}, {"inconnue"}, {"bannir"}, {"etat", "x"}} {
		code, out, errOut := run(cfg, a...)
		if code != 2 || out != "" || !strings.Contains(errOut, aideCourte) {
			t.Fatalf("%v : %d %q %q", a, code, out, errOut)
		}
	}
}

// etat lit GET /healthz/admin du serveur en marche, sur 127.0.0.1 et le port de SHH_LISTEN ; serveur
// arrêté : code 1 et une phrase claire.
func TestAdminEtat(t *testing.T) {
	corps := `{"comptes_geles":true,"fichiers_geles":false,"maintenance":"imminente","maintenance_debut":1764950400,"maintenance_fin":1764957600}`
	var chemin string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		chemin = r.Method + " " + r.URL.Path
		w.Write([]byte(corps))
	}))
	defer srv.Close()
	cfg := config.Config{DataDir: t.TempDir(), Now: time.Now, Listen: "0.0.0.0:" + srv.URL[strings.LastIndexByte(srv.URL, ':')+1:]}
	code, out, errOut := run(cfg, "etat")
	if code != 0 || chemin != "GET /healthz/admin" || errOut != "" || !strings.Contains(out, "Nouveaux comptes : GELÉS") || !strings.Contains(out, "Nouveaux fichiers : ouverts") || !strings.Contains(out, "IMMINENTE") {
		t.Fatal(code, chemin, out, errOut)
	}
	corps = `{"comptes_geles":false,"fichiers_geles":true,"maintenance":"aucune"}`
	if code, out, _ := run(cfg, "etat"); code != 0 || !strings.Contains(out, "Nouveaux comptes : ouverts") || !strings.Contains(out, "Nouveaux fichiers : GELÉS") || !strings.Contains(out, "Maintenance : aucune") {
		t.Fatal(code, out)
	}
	srv.Close()
	if code, out, errOut := run(cfg, "etat"); code != 1 || out != "" || !strings.Contains(errOut, "serveur injoignable") {
		t.Fatal(code, out, errOut)
	}
}

// Saisie sur un terminal : la première ligne suffit (Entrée), bornée.
func TestLireLigne(t *testing.T) {
	if b, err := lireLigne(strings.NewReader("abc\nreste")); err != nil || string(b) != "abc" {
		t.Fatal(string(b), err)
	}
	if b, err := lireLigne(strings.NewReader("sans fin")); err != nil || string(b) != "sans fin" {
		t.Fatal(string(b), err)
	}
	if _, err := lireLigne(strings.NewReader(strings.Repeat("a", maxSaisie+1))); err == nil {
		t.Fatal("ligne trop longue acceptée")
	}
}
