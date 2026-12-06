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
		if c := runCmd(a, &o, &e); c != 0 || !strings.Contains(o.String(), "signales") ||
			!strings.Contains(o.String(), "destroy -") || e.Len() != 0 {
			t.Fatalf("%v : %d %q %q", a, c, o.String(), e.String())
		}
	}
	cfg := config.Config{DataDir: t.TempDir(), Now: time.Now}
	for _, a := range [][]string{{}, {"inconnue"}, {"destroy"}, {"etat", "x"}, {"signales", "x"}} {
		code, out, errOut := run(cfg, a...)
		if code != 2 || out != "" || !strings.Contains(errOut, aideCourte) {
			t.Fatalf("%v : %d %q %q", a, code, out, errOut)
		}
	}
}

// etat et signales lisent GET /healthz/admin du serveur en marche, sur 127.0.0.1 et le port de
// SHH_LISTEN ; serveur arrêté : code 1 et une phrase claire.
func TestAdminEtatSignales(t *testing.T) {
	corps := `{"creations_gelees":true,"maintenance":"imminente","maintenance_debut":1764950400,
		"maintenance_fin":1764957600,"paiement":true,"ventes_suspendues":false,"reports_alert":true,
		"salon_actif":true,"salons_signales":[
		{"categories":[0,1,0,0,0,0,0,0,0,0],"places":5,"sieges":3,"efface":"moins_6h","compte":true,
		 "autres_salons":1},
		{"categories":[0,0,0,0,0,0,0,2,0,0],"places":2,"sieges":2,"efface":"6_24h","compte":false}]}`
	var chemin string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		chemin = r.Method + " " + r.URL.Path
		w.Write([]byte(corps))
	}))
	defer srv.Close()
	cfg := config.Config{DataDir: t.TempDir(), Now: time.Now, Listen: "0.0.0.0:" + srv.URL[strings.LastIndexByte(srv.URL, ':')+1:]}

	code, out, errOut := run(cfg, "etat")
	if code != 0 || chemin != "GET /healthz/admin" || errOut != "" {
		t.Fatal(code, chemin, errOut)
	}
	for _, m := range []string{"GELÉES", "IMMINENTE", "Ventes : ouvertes", "ALERTE", "en attente : 2", "dont 1 pour terrorisme ou mineurs"} {
		if !strings.Contains(out, m) {
			t.Fatalf("etat sans %q : %s", m, out)
		}
	}
	code, out, _ = run(cfg, "signales")
	for _, m := range []string{"1. URGENT · Abus sexuels sur mineurs × 1", "3 sur 5 places", "moins de 6 h",
		"créateur : un compte · 1 autre salon vivant",
		"2. Arnaque × 2", "dans plus de 6 h", "créateur : sans compte"} {
		if code != 0 || !strings.Contains(out, m) {
			t.Fatalf("signales sans %q : %d %s", m, code, out)
		}
	}
	// Ni âge ni ancienneté du compte (décision du propriétaire du 6 décembre, réponse finale sur ADMIN-3).
	if strings.Contains(out, "ancienneté") || strings.Contains(out, "il y a") {
		t.Fatalf("âge ou ancienneté du compte affiché : %s", out)
	}

	corps = `{"maintenance":"aucune","salon_actif":true,"salons_signales":[]}`
	if code, out, _ := run(cfg, "signales"); code != 0 || !strings.Contains(out, "aucun salon signalé") {
		t.Fatal(code, out)
	}
	srv.Close()
	for _, c := range []string{"etat", "signales"} {
		if code, out, errOut := run(cfg, c); code != 1 || out != "" || !strings.Contains(errOut, "serveur injoignable") {
			t.Fatal(c, code, out, errOut)
		}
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
	if _, err := lireLigne(strings.NewReader(strings.Repeat("a", maxStdinLink+1))); err == nil {
		t.Fatal("ligne trop longue acceptée")
	}
}
