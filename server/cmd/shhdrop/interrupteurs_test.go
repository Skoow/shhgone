package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/config"
)

// TestInterrupteurs : le serveur entier, pour chaque combinaison de SHH_SALONS, SHH_COMPTES et
// du relais des appels. Le compte, l'annuaire et la messagerie se servent sans les salons ;
// SHH_SALONS=0 : aucune route des salons, ni dossier des salons ; GET /api/status et la CSP
// suivent ce qui est servi.
func TestInterrupteurs(t *testing.T) {
	const absente = `{"error":"not_found"}`
	secrets := t.TempDir()
	cle, relais := filepath.Join(secrets, "cle"), filepath.Join(secrets, "turn")
	if err := os.WriteFile(cle, bytes.Repeat([]byte{9}, 32), 0o400); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(relais, bytes.Repeat([]byte{'s'}, 32), 0o400); err != nil {
		t.Fatal(err)
	}
	type route struct{ method, path string }
	salons := []route{{"POST", "/api/rooms"}, {"GET", "/api/rooms/meta"}, {"POST", "/api/rooms/join"}, {"GET", "/api/rooms/ws"}}
	salonsCompte := []route{{"GET", "/api/account/rooms"}, {"POST", "/api/account/rooms/destroy"}}
	compte := []route{{"GET", "/api/account"}, {"POST", "/api/account/signin/begin"}, {"GET", "/api/directory/key"},
		{"POST", "/api/directory/search"}, {"POST", "/api/identities/delete"}, {"GET", "/api/boxes/ws"}}
	tests := []struct {
		name                   string
		salons, compte, relais bool
		services               string
	}{
		{name: "rien", services: `"salons":"ferme","appels":"ferme","compte":"ferme"`},
		{name: "relais seul", relais: true, services: `"salons":"ferme","appels":"ferme","compte":"ferme"`},
		{name: "salons", salons: true, services: `"salons":"ok","appels":"ferme","compte":"ferme"`},
		{name: "salons et relais", salons: true, relais: true, services: `"salons":"ok","appels":"ok","compte":"ferme"`},
		{name: "compte", compte: true, services: `"salons":"ferme","appels":"ferme","compte":"ok"`},
		{name: "compte et relais", compte: true, relais: true, services: `"salons":"ferme","appels":"ok","compte":"ok"`},
		{name: "salons et compte", salons: true, compte: true, services: `"salons":"ok","appels":"ferme","compte":"ok"`},
		{name: "tout", salons: true, compte: true, relais: true, services: `"salons":"ok","appels":"ok","compte":"ok"`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dir := filepath.Join(t.TempDir(), "data")
			cfg := config.Config{DataDir: dir, Listen: "127.0.0.1:0", StorageMaxBytes: 1 << 30, Now: time.Now,
				Salons: tt.salons, SalonsMax: 200, Origin: origineTest}
			if tt.compte {
				cfg.Comptes, cfg.ComptesCleFile, cfg.ComptesMax, cfg.ComptesJour = true, cle, 10, 500
			}
			if tt.relais {
				cfg.TurnURLs, cfg.TurnSecretFile = []string{"turn:turn.shhgone.com:3478"}, relais
			}
			addr, _, _ := serveur(t, cfg)
			servie := func(rs []route, attendu bool) {
				t.Helper()
				for _, r := range rs {
					var body []byte
					if r.method != "GET" {
						body = []byte(`{}`)
					}
					code, b := appel(t, addr, r.method, r.path, nil, body)
					if (code == 404 && strings.TrimSpace(string(b)) == absente) == attendu {
						t.Errorf("%s %s : %d %s, servie attendu %v", r.method, r.path, code, b, attendu)
					}
				}
			}
			servie(salons, tt.salons)
			servie(salonsCompte, tt.salons && tt.compte)
			servie([]route{{"POST", "/api/rooms/call"}}, tt.salons && tt.relais)
			servie(compte, tt.compte)
			if code, b := appel(t, addr, "GET", "/api/status", nil, nil); code != 200 || !strings.Contains(string(b), tt.services) {
				t.Errorf("statut : %d %s, attendu %s", code, b, tt.services)
			}
			for _, d := range []string{dirSalons, dirSalonPieces} {
				if _, err := os.Stat(filepath.Join(dir, d)); (err == nil) != tt.salons {
					t.Errorf("dossier %s : %v", d, err)
				}
			}
			for f, voulu := range map[string]bool{"comptes.db": tt.compte, "messagerie.db": tt.compte} {
				if _, err := os.Stat(filepath.Join(dir, f)); (err == nil) != voulu {
					t.Errorf("%s : %v", f, err)
				}
			}
		})
	}
}
