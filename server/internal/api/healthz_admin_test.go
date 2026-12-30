package api

import (
	"encoding/json"
	"testing"
)

// GET /healthz/admin (décision du propriétaire du 6 décembre, campagne d'essais, n° 37) :
// boucle locale seulement, sans X-Shh-Client-IP ; distante ou relayée par Caddy : 404 uniforme.
// Rien que des booléens, des nombres et l'état de la maintenance ; aucune référence.
func TestHealthzAdminLocalSeulement(t *testing.T) {
	e := newEnv(t, false, nil)
	for _, r := range []req{
		{method: "GET", path: "/healthz/admin", remote: "203.0.113.9:1"},
		{method: "GET", path: "/healthz/admin", remote: "127.0.0.1:9", hdr: map[string]string{"X-Shh-Client-IP": "127.0.0.1"}},
	} {
		expect(t, e.do(r), 404, notFound)
	}
	w := e.do(req{method: "GET", path: "/healthz/admin", remote: "127.0.0.1:9"})
	expect(t, w, 200, "")
	var v map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatal(err)
	}
	if v["comptes_geles"] != false || v["fichiers_geles"] != false || v["maintenance"] != "aucune" {
		t.Fatalf("état : %s", w.Body.String())
	}
	// Aucune autre chaîne que l'état de la maintenance.
	for k, x := range v {
		if s, ok := x.(string); ok && k != "maintenance" {
			t.Fatalf("chaîne inattendue %s=%q", k, s)
		}
	}
}
