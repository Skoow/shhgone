package adminui

import (
	"crypto/sha256"
	"encoding/json"
	"net/netip"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/usage"
)

// Compteurs lents : avec une lecture toutes les 5 s, une inscription ou un appel se
// datait à 5 s près. Les compteurs qui les trahissent ne changent qu'une fois par
// periodeLente ; l'état de ce que l'exploitant règle lui-même (gel, bannissements) et
// la charge restent lus à l'instant.
func TestCompteursLents(t *testing.T) {
	clk := time.Date(2026, 11, 25, 10, 0, 0, 0, time.UTC)
	n := int64(1) // valeur de tous les compteurs à l'instant
	gele := false
	st := func() (State, error) {
		return State{
			Sante: Sante{Gele: gele},
			Usage: Usage{Snapshot: usage.Snapshot{IdentifiantsTurn: n, RefusDebit: n}},
		}, nil
	}
	cpt := func() (compte.AgregatsComptes, error) {
		var a compte.AgregatsComptes
		a.Comptes, a.InscritsJour, a.Inscrits7Jours, a.Sessions, a.Inscriptions = int(n), int(n), int(n), int(n), n
		a.Max, a.Bannis = int(n), int(n)
		return a, nil
	}
	b := &banc{}
	b.h = New(Config{TokenHash: sha256.Sum256([]byte(jeton)), Peers: []netip.Prefix{netip.MustParsePrefix("172.30.53.1/32")},
		Now: func() time.Time { return clk }, State: st,
		Comptes: &Comptes{Agregats: cpt}})
	lire := func(path string) map[string]any {
		t.Helper()
		w := b.faire(req{method: "GET", path: path, hdr: [][2]string{bon()}})
		if w.Code != 200 {
			t.Fatal(path, w.Code)
		}
		var v map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	champ := func(v map[string]any, cles ...string) any {
		var x any = v
		for _, c := range cles {
			x = x.(map[string]any)[c]
		}
		return x
	}
	type attendu struct {
		path   string
		chemin []string
		lent   bool
	}
	cas := []attendu{
		{"/api/state", []string{"usage", "identifiants_turn"}, true},
		{"/api/state", []string{"usage", "refus_debit"}, false},
		{"/api/accounts", []string{"inscrits_aujourdhui"}, true},
		{"/api/accounts", []string{"inscrits_7_jours"}, true},
		{"/api/accounts", []string{"comptes"}, true},
		{"/api/accounts", []string{"sessions"}, true},
		{"/api/accounts", []string{"inscriptions"}, true},
		{"/api/accounts", []string{"comptes_max"}, false},
		{"/api/accounts", []string{"bannis"}, false},
	}
	verifier := func(quand string, lents, frais float64) {
		t.Helper()
		vus := map[string]map[string]any{}
		for _, p := range []string{"/api/state", "/api/accounts"} {
			vus[p] = lire(p)
		}
		for _, c := range cas {
			want := frais
			if c.lent {
				want = lents
			}
			if got := champ(vus[c.path], c.chemin...); got != want {
				t.Errorf("%s : %s %v = %v, attendu %v", quand, c.path, c.chemin, got, want)
			}
		}
		if got := champ(vus["/api/state"], "sante", "creations_gelees"); got != gele {
			t.Errorf("%s : gel = %v, attendu %v (lu à l'instant)", quand, got, gele)
		}
	}

	verifier("première lecture", 1, 1)
	// Événements pendant la période : les compteurs lents ne bougent pas, l'état réglé par
	// l'exploitant si.
	n, gele = 2, true
	for _, d := range []time.Duration{5 * time.Second, 30 * time.Second, periodeLente - time.Nanosecond} {
		clk = time.Date(2026, 11, 25, 10, 0, 0, 0, time.UTC).Add(d)
		verifier("pendant la période", 1, 2)
	}
	// Période échue : la nouvelle valeur, gardée à son tour pour une période.
	clk = time.Date(2026, 11, 25, 10, 0, 0, 0, time.UTC).Add(periodeLente)
	verifier("période échue", 2, 2)
	n = 3
	clk = clk.Add(periodeLente / 2)
	verifier("période suivante", 2, 3)
}
