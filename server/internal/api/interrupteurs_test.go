package api

import (
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/annuaire"
)

// Le compte, l'annuaire et la messagerie s'ouvrent ensemble, les appels avec le relais ; fermés,
// leurs routes rendent la 404 d'une route inconnue ; GET /api/status dit la même chose que les routes.
func TestInterrupteurs(t *testing.T) {
	routes := [][2]string{{"GET", "/api/account"}, {"POST", "/api/account/signin/begin"}, {"GET", "/api/directory/key"},
		{"POST", "/api/directory/search"}, {"POST", "/api/identities/delete"}, {"GET", "/api/boxes/ws"}}
	for _, tt := range []struct {
		nom            string
		compte, relais bool
		services       string
	}{
		{"rien", false, false, `{"appels":"ferme","compte":"ferme"}`},
		{"relais seul", false, true, `{"appels":"ferme","compte":"ferme"}`},
		{"compte", true, false, `{"appels":"ferme","compte":"ok"}`},
		{"tout", true, true, `{"appels":"ok","compte":"ok"}`},
	} {
		t.Run(tt.nom, func(t *testing.T) {
			e, bs := newEnvBoites(t)
			var a *annuaire.Service
			e, a = e.avecAnnuaire(t, nil)
			var reg Reglages
			if tt.relais {
				reg.Turn = turnEssai(e.clk.Now)
			}
			if tt.compte {
				reg.Origin, reg.Comptes, reg.Annuaire, reg.Boites = origineEssai, e.svc, a, bs
			}
			e.servir(reg)
			for _, r := range routes {
				q := req{method: r[0], path: r[1]}
				if r[0] != "GET" {
					q.body = []byte(`{}`)
				}
				w := e.do(q)
				if absente := w.Code == 404 && strings.TrimSpace(w.Body.String()) == notFound; absente == tt.compte {
					t.Errorf("%s : %d %s, servie attendu %v", r, w.Code, w.Body, tt.compte)
				}
			}
			expect(t, e.do(req{method: "GET", path: "/api/status"}), 200, `{"maintenance":null,"services":`+tt.services+`}`)
		})
	}
}
