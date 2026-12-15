package api

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/usage"
)

// mesurer (tableau de bord, D42-57) : réponses 5xx comptées, durées notées hors flux longs, les
// WebSocket (salon, boîtes) jamais enveloppés, Flush et copie directe toujours atteints.
func TestMesurer(t *testing.T) {
	s := &server{usage: &usage.Counters{}, latences: &usage.Latences{}}
	var vu http.ResponseWriter
	code := 0
	h := s.mesurer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		vu = w
		switch {
		case code == 0:
			io.Copy(w, strings.NewReader("corps")) // ReadFrom, code implicite 200
		case code == 1:
			if err := http.NewResponseController(w).Flush(); err != nil {
				t.Errorf("Flush : %v", err)
			}
		default:
			w.WriteHeader(code)
			w.WriteHeader(200) // ignoré : le premier code compte
		}
	}))
	faire := func(methode, chemin string, c int) {
		code = c
		h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(methode, chemin, nil))
	}
	faire("POST", "/api/shares", 0)
	faire("GET", "/api/shares/watch", 1)
	faire("POST", "/api/shares/finalize", 500)
	faire("GET", "/api/shares/segments/3", 503)
	faire("POST", "/api/shares", 429)
	faire("POST", "/api/shares", 404)
	faire("POST", "/api/shares/finalize", 502)
	// 503 (busy, gratuit_sature, frozen, maintenance) : refus de capacité, compté à part, jamais
	// comme une erreur serveur (ROBUSTESSE-5).
	if n := s.usage.Snapshot().ErreursServeur; n != [usage.NbGroupes]int64{usage.GroupePartages: 2} {
		t.Fatalf("5xx : %v, attendu 2 partages (500 et 502)", n)
	}
	if n := s.usage.Snapshot().RefusCapacite; n != 1 {
		t.Fatalf("refus de capacité : %d, attendu 1", n)
	}
	// Durées : ni la surveillance ni les segments (débit ou attente du client).
	if n := s.latences.Lire().Requetes; n != 5 {
		t.Fatalf("durées notées : %d, attendu 5", n)
	}
	for _, ws := range []string{"/api/rooms/ws", "/api/boxes/ws"} {
		faire("GET", ws, 500)
		if _, enveloppe := vu.(*statutW); enveloppe {
			t.Fatalf("%s enveloppé : la mise à niveau perdrait la connexion", ws)
		}
	}
	if n := s.usage.Snapshot().ErreursServeur; n != [usage.NbGroupes]int64{usage.GroupePartages: 2} {
		t.Fatalf("WebSocket compté : %v", n)
	}
	// Routes des boîtes : durées notées, 5xx comptées.
	faire("POST", "/api/boxes", 0)
	faire("PUT", "/api/boxes/point", 0)
	faire("POST", "/api/boxes/point/read", 500)
	if n := s.latences.Lire().Requetes; n != 8 {
		t.Fatalf("durées notées : %d, attendu 8", n)
	}
	if n := s.usage.Snapshot().ErreursServeur; n != [usage.NbGroupes]int64{usage.GroupePartages: 2, usage.GroupeAutres: 1} {
		t.Fatalf("5xx des boîtes : %v", n)
	}
}
