package api

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/usage"
)

// mesurer (tableau de bord, D42-57) : réponses 5xx comptées, durées notées hors flux longs, le
// WebSocket des boîtes jamais enveloppé, Flush toujours atteint.
func TestMesurer(t *testing.T) {
	s := &server{usage: &usage.Counters{}, latences: &usage.Latences{}}
	var vu http.ResponseWriter
	code := 0
	h := s.mesurer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		vu = w
		switch {
		case code == 0:
			io.Copy(w, strings.NewReader("corps")) // code implicite 200
		case code == 1:
			if err := http.NewResponseController(w).Flush(); err != nil {
				t.Errorf("Flush : %v", err)
			}
		default:
			w.WriteHeader(code)
			w.WriteHeader(200) // ignoré : le premier code compte
		}
	}))
	faire := func(methode, chemin string, c int) *httptest.ResponseRecorder {
		code = c
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(methode, chemin, nil))
		return w
	}
	if w := faire("POST", "/api/account", 0); w.Body.String() != "corps" {
		t.Fatalf("corps : %q", w.Body.String())
	}
	faire("GET", "/api/status", 1)
	faire("POST", "/api/account/signup/finish", 500)
	faire("GET", "/api/boxes/files/segments/3", 503)
	faire("POST", "/api/account", 429)
	faire("POST", "/api/account", 404)
	faire("POST", "/api/account/signup/finish", 502)
	// 503 (busy, frozen, maintenance) : refus de capacité, compté à part, jamais
	// comme une erreur serveur (ROBUSTESSE-5).
	if n := s.usage.Snapshot().ErreursServeur; n != [usage.NbGroupes]int64{usage.GroupeCompte: 2} {
		t.Fatalf("5xx : %v, attendu 2 pour le compte (500 et 502)", n)
	}
	if n := s.usage.Snapshot().RefusCapacite; n != 1 {
		t.Fatalf("refus de capacité : %d, attendu 1", n)
	}
	// Durées : pas les segments (débit du client).
	if n := s.latences.Lire().Requetes; n != 6 {
		t.Fatalf("durées notées : %d, attendu 6", n)
	}
	faire("GET", "/api/boxes/ws", 500)
	if _, enveloppe := vu.(*statutW); enveloppe {
		t.Fatal("WebSocket enveloppé : la mise à niveau perdrait la connexion")
	}
	if n := s.usage.Snapshot().ErreursServeur; n != [usage.NbGroupes]int64{usage.GroupeCompte: 2} {
		t.Fatalf("WebSocket compté : %v", n)
	}
}
