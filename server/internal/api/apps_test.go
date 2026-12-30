package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestVersionApp(t *testing.T) {
	for _, c := range []struct {
		s  string
		v  [3]int
		ok bool
	}{
		{"1.4.0", [3]int{1, 4, 0}, true},
		{"0.0.1", [3]int{0, 0, 1}, true},
		{"12.345.99999", [3]int{12, 345, 99999}, true},
		{"", [3]int{}, false},
		{"1.4", [3]int{}, false},
		{"1.4.0.1", [3]int{}, false},
		{"1.4.", [3]int{}, false},
		{".4.0", [3]int{}, false},
		{"1..0", [3]int{}, false},
		{"1.4.0 ", [3]int{}, false},
		{"v1.4.0", [3]int{}, false},
		{"1.4.-1", [3]int{}, false},
		{"1.4.100000", [3]int{}, false},
		{"1.4.0-beta", [3]int{}, false},
	} {
		v, ok := versionApp(c.s)
		if ok != c.ok || (ok && v != c.v) {
			t.Errorf("versionApp(%q) = %v, %v", c.s, v, ok)
		}
	}
}

func FuzzVersionApp(f *testing.F) {
	for _, s := range []string{"", "1.4.0", "1..", "99999.99999.99999", "1.4.0\n"} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		v, ok := versionApp(s)
		if ok && (len(s) > 17 || strings.Count(s, ".") != 2 || v[0] > 99999 || v[1] > 99999 || v[2] > 99999) {
			t.Fatalf("%q accepté : %v", s, v)
		}
	})
}

// Version minimale de l'app (D42-155) : sans réglage, l'en-tête X-Shh-App-Version est ignoré ;
// avec, une app plus ancienne ou à la version illisible reçoit 403 app_outdated sur toute
// l'API, et le site, qui n'envoie pas l'en-tête, n'est jamais refusé.
func TestVersionMinApp(t *testing.T) {
	e := newEnv(t, false, nil)
	statut := func(version string) (int, string) {
		t.Helper()
		r := req{method: "GET", path: "/api/status"}
		if version != "-" {
			r.hdr = map[string]string{"X-Shh-App-Version": version}
		}
		w := e.do(r)
		return w.Code, strings.TrimSpace(w.Body.String())
	}
	for _, v := range []string{"-", "0.0.1", "illisible"} {
		if c, b := statut(v); c != 200 {
			t.Fatalf("sans réglage, %q : %d %s", v, c, b)
		}
	}
	e.srv.versionMin = [3]int{1, 4, 0}
	for _, c := range []struct {
		nom, version string
		code         int
	}{
		{"site, sans en-tête", "-", 200},
		{"version minimale", "1.4.0", 200},
		{"correctif plus récent", "1.4.1", 200},
		{"mineure plus récente", "1.10.0", 200},
		{"majeure plus récente", "2.0.0", 200},
		{"correctif plus ancien", "1.3.9", 403},
		{"majeure plus ancienne", "0.99.99", 403},
		{"illisible", "1.4", 403},
		{"vide", "", 403},
	} {
		t.Run(c.nom, func(t *testing.T) {
			code, corps := statut(c.version)
			if code != c.code || (code == 403 && corps != `{"error":"app_outdated"}`) {
				t.Fatalf("%d %s", code, corps)
			}
		})
	}
	// Une route inconnue et une écriture sont refusées de la même façon, avant tout traitement.
	for _, r := range []req{{method: "GET", path: "/api/inconnue"}, {method: "POST", path: "/api/account/signout", body: []byte(`{}`)}} {
		r.hdr = map[string]string{"X-Shh-App-Version": "1.3.9"}
		if w := e.do(r); w.Code != 403 || !strings.Contains(w.Body.String(), "app_outdated") {
			t.Fatalf("%s %s : %d %s", r.method, r.path, w.Code, w.Body.String())
		}
	}
	// Hors de l'API (page du site) : jamais de refus.
	if w := e.do(req{method: "GET", path: "/", hdr: map[string]string{"X-Shh-App-Version": "1.3.9"}}); w.Code != 200 {
		t.Fatal(w.Code)
	}
}

// Le WebSocket de la messagerie refuse l'app trop ancienne à la poignée de main, sans prendre de
// place de connexion ; le site (sans en-tête) et une app à jour entrent.
func TestVersionMinAppBoites(t *testing.T) {
	e, _, url := wsBoites(t)
	e.srv.versionMin = [3]int{1, 4, 0}
	_, resp, err := dialBoites(t, url, http.Header{"Origin": {origineEssai}, "X-Shh-App-Version": {"1.3.9"}})
	if err == nil || resp == nil || resp.StatusCode != 403 {
		t.Fatal(resp, err)
	}
	if n := e.srv.connexionsAnonymes.Len(); n != 0 {
		t.Fatal("place prise", n)
	}
	for _, h := range []http.Header{nil, {"Origin": {origineEssai}, "X-Shh-App-Version": {"1.4.0"}}} {
		c, _, err := dialBoites(t, url, h)
		if err != nil {
			t.Fatal(h, err)
		}
		c.CloseNow()
	}
}

// Vérification de la version, seule (sans réglage : une comparaison de tableau).
func BenchmarkVersionMinApp(b *testing.B) {
	e := newEnv(b, false, nil)
	e.srv.versionMin = [3]int{1, 4, 0}
	for _, c := range []struct{ nom, version string }{{"a_jour", "1.4.2"}, {"ancienne", "1.3.9"}} {
		r := httptest.NewRequest("GET", "/api/status", nil)
		r.Header.Set("X-Shh-App-Version", c.version)
		b.Run(c.nom, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				e.srv.versionRefusee(r)
			}
		})
	}
}

// Route complète (routeur, garde, limite de débit) : sans réglage, app à jour, app refusée.
func BenchmarkRouteVersionApp(b *testing.B) {
	for _, c := range []struct {
		nom, version string
		min          [3]int
		code         int
	}{{"sans_reglage", "1.4.2", [3]int{}, 200}, {"a_jour", "1.4.2", [3]int{1, 4, 0}, 200}, {"refusee", "1.3.9", [3]int{1, 4, 0}, 403}} {
		b.Run(c.nom, func(b *testing.B) {
			e := newEnv(b, false, nil)
			e.srv.versionMin = c.min
			r := req{method: "GET", path: "/api/status", hdr: map[string]string{"X-Shh-App-Version": c.version}}
			b.ReportAllocs()
			for i := range b.N {
				r.remote = remoteN(i % 5000)
				if w := e.do(r); w.Code != c.code {
					b.Fatal(i, w.Code, w.Body.String())
				}
			}
		})
	}
}
