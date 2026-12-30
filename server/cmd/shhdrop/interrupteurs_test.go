package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestInterrupteurs : le serveur entier, pour chaque combinaison de SHH_COMPTES et du relais des
// appels ; GET /api/status suit ce qui est servi, et les routes de l'ancien service n'existent plus.
func TestInterrupteurs(t *testing.T) {
	const absente = `{"error":"not_found"}`
	relais := filepath.Join(t.TempDir(), "turn")
	if err := os.WriteFile(relais, []byte(strings.Repeat("s", 32)), 0o400); err != nil {
		t.Fatal(err)
	}
	type route struct{ method, path string }
	compte := []route{{"GET", "/api/account"}, {"POST", "/api/account/signin/begin"}, {"GET", "/api/directory/key"},
		{"POST", "/api/directory/search"}, {"POST", "/api/identities/delete"}, {"GET", "/api/boxes/ws"}}
	ancien := []route{{"POST", "/api/shares"}, {"GET", "/api/shares/meta"}, {"POST", "/api/manage/destroy"}, {"POST", "/api/rooms"},
		{"GET", "/api/rooms/ws"}, {"POST", "/api/rooms/call"}, {"POST", "/api/payment/begin"}, {"GET", "/api/account/rooms"},
		{"POST", "/api/account/pass"}, {"POST", "/api/account/username/available"}}
	tests := []struct {
		name           string
		compte, relais bool
		services       string
	}{
		{name: "rien", services: `"appels":"ferme","compte":"ferme"`},
		{name: "relais seul", relais: true, services: `"appels":"ferme","compte":"ferme"`},
		{name: "compte", compte: true, services: `"appels":"ferme","compte":"ok"`},
		{name: "compte et relais", compte: true, relais: true, services: `"appels":"ok","compte":"ok"`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cfg := baseCfg(filepath.Join(t.TempDir(), "data"))
			cfg.Origin = origineTest
			if tt.compte {
				cfg.Comptes, cfg.ComptesCleFile, cfg.ComptesMax, cfg.ComptesJour = true, cleCompteTest(t), 10, 500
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
					code, b := appel(t, addr, r.method, r.path, body)
					if (code == 404 && strings.TrimSpace(string(b)) == absente) == attendu {
						t.Errorf("%s %s : %d %s, servie attendu %v", r.method, r.path, code, b, attendu)
					}
				}
			}
			servie(compte, tt.compte)
			servie(ancien, false)
			if code, b := appel(t, addr, "GET", "/api/status", nil); code != 200 || !strings.Contains(string(b), tt.services) {
				t.Errorf("statut : %d %s, attendu %s", code, b, tt.services)
			}
			voulus := map[string]bool{"comptes.db": tt.compte, "messagerie.db": tt.compte}
			es, err := os.ReadDir(cfg.DataDir)
			if err != nil {
				t.Fatal(err)
			}
			for _, e := range es {
				if n := e.Name(); !voulus[strings.TrimSuffix(strings.TrimSuffix(n, "-wal"), "-shm")] {
					t.Errorf("inattendu dans le dossier de données : %s", n)
				}
			}
			for n, voulu := range voulus {
				if _, err := os.Stat(filepath.Join(cfg.DataDir, n)); (err == nil) != voulu {
					t.Errorf("%s : %v", n, err)
				}
			}
		})
	}
}
