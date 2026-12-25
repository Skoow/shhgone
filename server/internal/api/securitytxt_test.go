package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func lireSecurityTxt(t testing.TB, origin string) *httptest.ResponseRecorder {
	t.Helper()
	m := http.NewServeMux()
	routeSecurityTxt(m, origin)
	m.HandleFunc("/", http.NotFound)
	w := httptest.NewRecorder()
	m.ServeHTTP(w, httptest.NewRequest("GET", "/.well-known/security.txt", nil))
	return w
}

// RFC 9116 : Contact, Policy, Canonical sur l'origine publique, Expires futur à moins d'un an ; texte brut.
func TestSecurityTxt(t *testing.T) {
	w := lireSecurityTxt(t, "https://shhgone.com")
	if w.Code != 200 || w.Header().Get("Content-Type") != "text/plain; charset=utf-8" {
		t.Fatal(w.Code, w.Header())
	}
	champs := map[string]string{}
	for _, l := range strings.Split(strings.TrimSuffix(w.Body.String(), "\n"), "\n") {
		k, v, ok := strings.Cut(l, ": ")
		if !ok {
			t.Fatalf("ligne %q", l)
		}
		champs[k] = v
	}
	if champs["Contact"] != "mailto:contact@shhgone.com" || champs["Canonical"] != "https://shhgone.com/.well-known/security.txt" ||
		champs["Preferred-Languages"] != "fr, en" || champs["Policy"] != "https://github.com/Skoow/shhgone/security/policy" {
		t.Fatal(champs)
	}
	exp, err := time.Parse(time.RFC3339, champs["Expires"])
	if err != nil || !exp.After(time.Now().AddDate(0, 0, 170)) || exp.After(time.Now().AddDate(1, 0, 0)) {
		t.Fatal(champs["Expires"], err)
	}
}

// Sans origine publique (SHH_SALONS=0) : pas servi, 404 comme une page inconnue.
func TestSecurityTxtSansOrigine(t *testing.T) {
	if w := lireSecurityTxt(t, ""); w.Code != 404 {
		t.Fatal(w.Code)
	}
}

func BenchmarkSecurityTxt(bm *testing.B) {
	m := http.NewServeMux()
	routeSecurityTxt(m, "https://shhgone.com")
	r := httptest.NewRequest("GET", "/.well-known/security.txt", nil)
	for bm.Loop() {
		m.ServeHTTP(httptest.NewRecorder(), r)
	}
}
