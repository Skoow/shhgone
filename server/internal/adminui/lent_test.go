package adminui

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net/netip"
	"testing"
	"testing/synctest"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/historique"
	"github.com/skoow/shhdrop/server/internal/usage"
)

// Tout est montré à l'instant, sauf, sous MinActifs comptes actifs du mois, les identifiants d'appel
// (une fois par periodeLente, les deux nombres ensemble) et moins de MinTelephones téléphones connectés.
func TestDiscret(t *testing.T) {
	debut := time.Date(2026, 11, 25, 10, 0, 0, 0, time.UTC)
	clk := debut
	n, actifs, avecHist := int64(1), int64(-1), true
	b := &banc{h: New(Config{TokenHash: sha256.Sum256([]byte(jeton)), Peers: []netip.Prefix{netip.MustParsePrefix("172.30.53.1/32")},
		Now: func() time.Time { return clk }, State: func() (State, error) {
			st := State{Usage: Usage{Snapshot: usage.Snapshot{IdentifiantsTurn: n, RefusDebit: n}, Telephones: int(n)}}
			if avecHist {
				st.Historique = &historique.Resume{Mois: historique.Mois{IdentifiantsTurn: 100 + n, Actifs: actifs}}
			}
			return st, nil
		}})}
	verifier := func(quand string, turn int64, tel int) {
		t.Helper()
		var st State
		if err := json.Unmarshal(b.faire(req{method: "GET", path: "/api/state", hdr: [][2]string{bon()}}).Body.Bytes(), &st); err != nil {
			t.Fatal(err)
		}
		if u := st.Usage; u.IdentifiantsTurn != turn || u.RefusDebit != n || u.Telephones != tel ||
			avecHist && st.Historique.Mois.IdentifiantsTurn != 100+turn {
			t.Errorf("%s : %+v, %+v", quand, u, st.Historique)
		}
	}
	verifier("première lecture", 1, -1)
	n = 12
	clk = debut.Add(periodeLente - time.Nanosecond)
	verifier("pendant la période", 1, 12)
	clk = debut.Add(periodeLente)
	verifier("période échue", 12, 12)
	n, actifs = 13, 9
	verifier("neuf actifs", 12, 13)
	actifs = historique.MinActifs
	verifier("dix actifs", 13, 13)
	n, avecHist = 14, false
	verifier("sans historique", 13, 14)
}

// Agrégats des comptes : jamais plus d'une lecture sur vingt fois sa durée, quel que soit le nombre de
// lecteurs ; base illisible : l'état est rendu quand même, sans les comptes.
func TestReposDesAgregats(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		lectures := 0
		var echec error
		b := &banc{h: New(Config{TokenHash: sha256.Sum256([]byte(jeton)), Peers: []netip.Prefix{netip.MustParsePrefix("172.30.53.1/32")},
			State: func() (State, error) { return State{}, nil },
			Comptes: &Comptes{Agregats: func() (compte.AgregatsComptes, error) {
				lectures++
				time.Sleep(10 * time.Millisecond)
				return compte.AgregatsComptes{Comptes: lectures}, echec
			}}})}
		lire := func() *compte.AgregatsComptes {
			var st State
			w := b.faire(req{method: "GET", path: "/api/state", hdr: [][2]string{bon()}})
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &st) != nil {
				t.Fatal(w.Code, w.Body.String())
			}
			return st.Comptes
		}
		for range 50 {
			if a := lire(); a == nil || a.Comptes != 1 {
				t.Fatalf("pendant le repos : %+v", a)
			}
		}
		time.Sleep(reposLecture*10*time.Millisecond + 1)
		if a := lire(); a.Comptes != 2 || lectures != 2 {
			t.Fatalf("après le repos : %+v, %d lectures", a, lectures)
		}
		echec = errors.New("base illisible")
		time.Sleep(time.Second)
		if a := lire(); a != nil {
			t.Fatalf("base illisible : %+v", a)
		}
	})
}

// Comptes utilisés ce mois-ci : rendus à partir de MinActifs, comme dans l'historique.
func TestActifsMasques(t *testing.T) {
	for actifs, voulu := range map[int]int{0: -1, historique.MinActifs - 1: -1, historique.MinActifs: historique.MinActifs} {
		b := &banc{h: New(Config{TokenHash: sha256.Sum256([]byte(jeton)), Peers: []netip.Prefix{netip.MustParsePrefix("172.30.53.1/32")},
			State: func() (State, error) { return State{}, nil },
			Comptes: &Comptes{Agregats: func() (compte.AgregatsComptes, error) {
				return compte.AgregatsComptes{Comptes: 50, Actifs: actifs}, nil
			}}})}
		var st State
		json.Unmarshal(b.faire(req{method: "GET", path: "/api/state", hdr: [][2]string{bon()}}).Body.Bytes(), &st)
		if st.Comptes == nil || st.Comptes.Actifs != voulu || st.Comptes.Comptes != 50 {
			t.Errorf("%d actifs : %+v", actifs, st.Comptes)
		}
	}
}

// Repos : relu tout de suite quand la clé (le mois) change, même pendant le repos.
func TestReposChangeDeCle(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var r Repos[int]
		n := 0
		f := func() (int, error) { n++; time.Sleep(time.Second); return n, nil }
		for _, c := range []struct{ cle, voulu int64 }{{1, 1}, {1, 1}, {2, 2}, {2, 2}} {
			if v, _ := r.Lire(c.cle, f); int64(v) != c.voulu {
				t.Fatalf("clé %d : %d", c.cle, v)
			}
		}
		time.Sleep(reposLecture * time.Second)
		if v, _ := r.Lire(2, f); v != 3 {
			t.Fatal("après le repos :", v)
		}
	})
}
