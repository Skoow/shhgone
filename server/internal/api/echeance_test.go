package api

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// Réponse plus longue que l'échéance du corps, déjà lu : ni elle ni la requête suivante de la même connexion
// (celle d'une autre personne derrière Caddy) n'a son contexte annulé.
func TestEcheanceDuCorpsLeveeApresLecture(t *testing.T) {
	defer func(d time.Duration) { jsonReadTimeout = d }(jsonReadTimeout)
	jsonReadTimeout = 50 * time.Millisecond
	for nom, corps := range map[string]func(http.ResponseWriter, *http.Request) error{
		"readJSONMax": func(w http.ResponseWriter, r *http.Request) error {
			var v struct{}
			return readJSONMax(w, r, &v, 16)
		},
		"lire": func(w http.ResponseWriter, r *http.Request) error {
			var v struct{}
			return lire(w, r, &v, 16)
		},
	} {
		t.Run(nom, func(t *testing.T) {
			srv := httptest.NewServer(bornerCorps(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method == http.MethodPost {
					if err := corps(w, r); err != nil {
						t.Error(err)
					}
					time.Sleep(200 * time.Millisecond)
				}
				if err := r.Context().Err(); err != nil {
					t.Error(r.Method, err)
				}
			})))
			defer srv.Close()
			for _, m := range []string{http.MethodPost, http.MethodGet} {
				q, _ := http.NewRequest(m, srv.URL, nil)
				if m == http.MethodPost {
					q, _ = http.NewRequest(m, srv.URL, strings.NewReader("{}"))
					q.Header.Set("Content-Type", "application/json")
				}
				w, err := srv.Client().Do(q)
				if err != nil {
					t.Fatal(err)
				}
				io.Copy(io.Discard, w.Body)
				w.Body.Close()
			}
		})
	}
}
