package main

import (
	"net/http"
	"regexp"
	"strings"
	"testing"
)

// shhdrop admin panneau : le lien ouvre une session, une seule fois ; couper les ferme toutes, sans relancer le serveur.
func TestAdminPanneau(t *testing.T) {
	f := nouvelleFixture(t)
	dire := func(args ...string) (int, string) {
		var out, err strings.Builder
		c := runAdmin(append([]string{"panneau"}, args...), f.cfg, nil, &out, &err)
		return c, out.String() + err.String()
	}
	for _, a := range [][]string{{}, {"8"}, {"0"}, {"7", "15"}, {"-7"}, {"lien"}} {
		if c, _ := dire(a...); c != 2 {
			t.Error(a, c)
		}
	}
	c, lien := dire("15")
	m := regexp.MustCompile(`^http://127\.0\.0\.1:9191/#([\w-]{43})\n$`).FindStringSubmatch(lien)
	if c != 0 || m == nil {
		t.Fatal(c, lien)
	}
	if c, _ := f.avec(m[1], "POST", "/api/session", ""); c != 200 {
		t.Fatal("entrer", c)
	}
	if c, _ := f.avec(m[1], "POST", "/api/session", ""); c != http.StatusNotFound {
		t.Error("deux fois", c)
	}
	if c, _ := f.req(t, "GET", "/api/state", ""); c != 200 {
		t.Fatal("session", c)
	}
	if c, s := dire("couper"); c != 0 {
		t.Fatal(c, s)
	}
	if c, _ := f.req(t, "GET", "/api/state", ""); c != http.StatusNotFound {
		t.Error("coupée", c)
	}
}
