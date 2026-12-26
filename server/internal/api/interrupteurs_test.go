package api

import (
	"path/filepath"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/salon"
)

// TestInterrupteurs : chaque fonction a son interrupteur. Le compte, l'annuaire, la messagerie et
// ses appels se servent sans les salons ; sans gestionnaire des salons, aucune de leurs routes
// (celles du compte comprises) ne répond autre chose que la 404 d'une route inconnue ; GET
// /api/status dit la même chose que les routes.
func TestInterrupteurs(t *testing.T) {
	type route struct{ method, path string }
	salons := []route{{"POST", "/api/rooms"}, {"GET", "/api/rooms/meta"}, {"POST", "/api/rooms/join"}, {"GET", "/api/rooms/ws"},
		{"GET", "/api/account/rooms"}, {"POST", "/api/account/rooms/destroy"}}
	appelSalon := []route{{"POST", "/api/rooms/call"}}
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
			e, bs := newEnvBoites(t)
			var sal Salons
			if tt.relais {
				sal.Turn = Turn{URLs: urlsTurn, Secret: secretTurn, Now: e.clk.Now}
			}
			if tt.salons {
				m, err := salon.NewManager(salon.Config{DB: e.db, Pieces: &blob.Store{Dir: filepath.Join(e.dir, "salon-pieces")},
					DossierConversations: filepath.Join(e.dir, "salons"), Now: e.clk.Now, Max: 10, StorageMax: 1 << 40,
					UsedPartages: e.env.svc.Blobs.UsedBytes})
				if err != nil {
					t.Fatal(err)
				}
				sal.Origin, sal.M = origineSalon, m
			}
			if tt.compte {
				e.cles.Annuaire[0] = 1
				a, err := annuaire.NewService(annuaire.Config{DB: e.cdb, Cles: e.cles, Limites: e.srv.lim, Now: e.clk.Now, Emetteur: "shhgone.test"})
				if err != nil {
					t.Fatal(err)
				}
				sal.Origin, sal.Comptes, sal.Annuaire, sal.Boites = origineSalon, e.svc, a, bs
			}
			e.h = newHandler(e.srv, htmlStatic(), sal)
			servie := func(rs []route, attendu bool) {
				t.Helper()
				for _, r := range rs {
					q := req{method: r.method, path: r.path}
					if r.method != "GET" {
						q.body = []byte(`{}`)
					}
					w := e.do(q)
					absente := w.Code == 404 && strings.TrimSpace(w.Body.String()) == notFound
					if absente == attendu {
						t.Errorf("%s %s : %d %s, servie attendu %v", r.method, r.path, w.Code, w.Body, attendu)
					}
				}
			}
			servie(salons[:4], tt.salons)
			servie(salons[4:], tt.salons && tt.compte)
			servie(appelSalon, tt.salons && tt.relais)
			servie(compte, tt.compte)
			if st := e.do(req{method: "GET", path: "/api/status"}); st.Code != 200 || !strings.Contains(st.Body.String(), tt.services) {
				t.Errorf("statut : %d %s, attendu %s", st.Code, st.Body, tt.services)
			}
		})
	}
}
