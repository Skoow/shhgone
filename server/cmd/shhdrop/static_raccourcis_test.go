package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

// Campagne d'essais du 6 décembre (COMPTE-20) : « /login », « /signup »… redirigés (308) vers les
// pages du compte quand le compte est actif ; sans lui, 404 comme toute page inconnue.
func TestRaccourcisCompte(t *testing.T) {
	static := t.TempDir()
	for _, n := range []string{"index.html", "app.html"} {
		if err := os.WriteFile(filepath.Join(static, n), []byte("APP"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	avec, err := staticHandler(static, true, false)
	if err != nil {
		t.Fatal(err)
	}
	sans, err := staticHandler(static, false, false)
	if err != nil {
		t.Fatal(err)
	}
	for p, want := range map[string]string{
		"/login": "/account/sign-in", "/signin": "/account/sign-in", "/sign-in": "/account/sign-in",
		"/signup": "/account/sign-up", "/sign-up": "/account/sign-up", "/register": "/account/sign-up",
	} {
		w := httptest.NewRecorder()
		avec.ServeHTTP(w, httptest.NewRequest("GET", p+"?x=1", nil))
		if w.Code != http.StatusPermanentRedirect || w.Header().Get("Location") != want {
			t.Errorf("%s : %d %q, 308 %q attendu", p, w.Code, w.Header().Get("Location"), want)
		}
		w = httptest.NewRecorder()
		sans.ServeHTTP(w, httptest.NewRequest("GET", p, nil))
		if w.Code != http.StatusNotFound {
			t.Errorf("%s sans compte : %d, 404 attendu", p, w.Code)
		}
	}
}
