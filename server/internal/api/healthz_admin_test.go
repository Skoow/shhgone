package api

import (
	"encoding/json"
	"strings"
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
	if v["creations_gelees"] != false || v["maintenance"] != "aucune" || v["reports_alert"] != false {
		t.Fatalf("état : %s", w.Body.String())
	}
	if l, ok := v["salons_signales"].([]any); !ok || len(l) != 0 {
		t.Fatalf("salons signalés : %s", w.Body.String())
	}
	// Aucune autre chaîne que l'état de la maintenance.
	for k, x := range v {
		if s, ok := x.(string); ok && k != "maintenance" {
			t.Fatalf("chaîne inattendue %s=%q", k, s)
		}
	}
}

// Un salon signalé apparaît avec ses catégories, sans référence ni identifiant.
func TestHealthzAdminSalonSignale(t *testing.T) {
	b := nouveauWS(t, nil)
	js := b.membres(t, 2)
	for _, j := range js {
		lireJusqua(t, b.entrer(t, j), 0x0D)
	}
	if r := b.e.signaler(map[string]string{"X-Shh-Membre": js[1]}, `{"categorie":2}`); r.code != 200 {
		t.Fatal(r.code, r.body)
	}
	w := b.e.do(req{method: "GET", path: "/healthz/admin", remote: "127.0.0.1:9"})
	expect(t, w, 200, "")
	var v struct {
		Salons []map[string]any `json:"salons_signales"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil || len(v.Salons) != 1 {
		t.Fatalf("%v %s", err, w.Body.String())
	}
	s := v.Salons[0]
	if c, _ := s["categories"].([]any); len(c) != 10 || c[1] != float64(1) {
		t.Fatalf("catégories : %s", w.Body.String())
	}
	for k := range s {
		if strings.Contains(k, "ref") || k == "id" {
			t.Fatalf("identifiant exposé : %s", k)
		}
		// Ni âge ni ancienneté du compte (6 décembre, campagne d'essais, réponse finale sur ADMIN-3).
		if k == "age_jours" || k == "anciennete_jours" {
			t.Fatalf("âge ou ancienneté du compte exposé : %s", k)
		}
	}
}
