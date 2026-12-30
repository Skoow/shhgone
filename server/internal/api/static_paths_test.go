package api

import (
	"strings"
	"testing"
)

func get(e *env, p string) map[string][]string {
	return e.do(req{method: "GET", path: p}).Header()
}

// Spec §32 : liens à la racine (« /#clé ») ; X-Robots-Tag n'a plus d'usage, nulle part.
func TestNoRobotsHeader(t *testing.T) {
	e := newEnv(t, false, nil)
	for _, p := range []string{"/", "/index.html", "/s/abc", "/m/abc", "/s/", "/m/x/y", "/api/health"} {
		if got := get(e, p)["X-Robots-Tag"]; len(got) != 0 {
			t.Errorf("%s : X-Robots-Tag inattendu %v", p, got)
		}
	}
}

// Workers (preuve de travail, chiffrement) : seulement ceux du site, dit explicitement.
func TestWorkerSrc(t *testing.T) {
	e := newEnv(t, false, nil)
	for _, p := range []string{"/", "/s/x", "/api/health"} {
		c := get(e, p)["Content-Security-Policy"]
		if len(c) != 1 || !strings.Contains(c[0], "; worker-src blob:;") {
			t.Errorf("%s : worker-src absent : %v", p, c)
		}
	}
}

func TestSecurityHeadersKept(t *testing.T) {
	e := newEnv(t, false, nil)
	for _, p := range []string{"/", "/s/x", "/assets/x.js", "/api/health"} {
		h := get(e, p)
		for _, kv := range securityHeaders {
			if got := h[kv[0]]; len(got) != 1 || got[0] != kv[1] {
				t.Errorf("%s : %s = %q, attendu %q", p, kv[0], got, kv[1])
			}
		}
	}
}
