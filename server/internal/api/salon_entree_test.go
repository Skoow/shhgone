package api

import (
	"bytes"
	"testing"
)

// ---- Salon à entrée libre (handlers_salon_entree.go ; conception 2026-12-08 §7.4) ----

func membre(m membreSalon) map[string]string { return map[string]string{"X-Shh-Membre": m.jeton} }

func TestEntreeLibreHTTP(t *testing.T) {
	e, _ := salonEnv(t)
	k := newKeys()
	ms := salonExclusion(t, e, k, 4, 2)
	desc := func(o byte) string { return enc.EncodeToString(bytes.Repeat([]byte{o}, 65536)) }
	put := func(m membreSalon, path string, body any) int {
		return e.do(req{method: "PUT", path: path, hdr: membre(m), body: mustJSON(body)}).Code
	}
	expect(t, e.do(req{method: "GET", path: "/api/rooms/description", hdr: membre(ms[1])}), 404,
		`{"error":"no_description"}`)
	// Sans jeton, jeton inconnu : refus ; taille fausse, R_d absent : 400 ; R_d au-delà : 409.
	expect(t, e.do(req{method: "GET", path: "/api/rooms/description"}), 400, "")
	if c := put(membreSalon{jeton: enc.EncodeToString(rnd(32))}, "/api/rooms/description",
		map[string]any{"r_d": 1, "description": desc(1)}); c != 404 {
		t.Fatal("jeton inconnu :", c)
	}
	if c := put(ms[0], "/api/rooms/description", map[string]any{"r_d": 1, "description": desc(1)[2:]}); c != 400 {
		t.Fatal("taille fausse :", c)
	}
	if c := put(ms[0], "/api/rooms/description", map[string]any{"description": desc(1)}); c != 400 {
		t.Fatal("R_d absent :", c)
	}
	if c := put(ms[0], "/api/rooms/description", map[string]any{"r_d": 1 << 40, "description": desc(1)}); c != 409 {
		t.Fatal("R_d au-delà :", c)
	}
	if c := put(ms[0], "/api/rooms/description", map[string]any{"r_d": 2, "description": desc(1)}); c != 200 {
		t.Fatal("dépôt :", c)
	}
	w := e.do(req{method: "GET", path: "/api/rooms/description", hdr: membre(ms[2])})
	expect(t, w, 200, "")
	if r := jsonOf(t, w); r["r_d"].(float64) != 2 || r["description"].(string) != desc(1) {
		t.Fatal("lecture :", r["r_d"])
	}
	// Clés de retour : J_gestion seulement.
	cle := enc.EncodeToString(bytes.Repeat([]byte{5}, 1312))
	if c := put(ms[1], "/api/rooms/return-key", map[string]any{"key": cle}); c != 200 {
		t.Fatal("clé de retour :", c)
	}
	if c := put(ms[1], "/api/rooms/return-key", map[string]any{"key": cle[3:]}); c != 400 {
		t.Fatal("clé de retour, taille fausse :", c)
	}
	expect(t, e.do(req{method: "GET", path: "/api/rooms/return-keys", hdr: membre(ms[1])}), 404, "")
	w = e.do(req{method: "GET", path: "/api/rooms/return-keys",
		hdr: map[string]string{"X-Shh-Manage": enc.EncodeToString(k.gestion)}})
	expect(t, w, 200, "")
	l := jsonOf(t, w)["keys"].([]any)
	if len(l) != 1 || l[0].(map[string]any)["key"] != cle || l[0].(map[string]any)["nonce_arrivee"] != ms[1].nonce {
		t.Fatal("clés de retour :", l)
	}
	// Exclusion de ms[2] avec description et colis pour ms[1].
	n := invitationDe(k)
	b := corpsExclure(n, &ms[2], 1)
	b["description"], b["r_d"] = desc(9), 2
	b["parcels"] = []map[string]any{{"seat": ms[1].siege, "nonce_arrivee": ms[1].nonce,
		"parcel": enc.EncodeToString(bytes.Repeat([]byte{7}, 1236))}}
	sans := corpsExclure(n, &ms[2], 1)
	sans["parcels"] = b["parcels"]
	expect(t, e.exclure(hdrExclure(k.gestion, n), mustJSON(sans)), 400, "") // colis sans description
	expect(t, e.exclure(hdrExclure(k.gestion, n), mustJSON(b)), 200, `{}`)
	w = e.do(req{method: "GET", path: "/api/rooms/parcel", hdr: membre(ms[1])})
	expect(t, w, 200, "")
	if jsonOf(t, w)["parcel"] != enc.EncodeToString(bytes.Repeat([]byte{7}, 1236)) {
		t.Fatal("colis")
	}
	expect(t, e.do(req{method: "GET", path: "/api/rooms/parcel", hdr: membre(ms[0])}), 404, `{"error":"no_parcel"}`)
	for _, p := range []string{"/api/rooms/parcel", "/api/rooms/description"} {
		expect(t, e.do(req{method: "GET", path: p, hdr: membre(ms[2])}), 403, `{"error":"excluded"}`)
	}
	w = e.do(req{method: "GET", path: "/api/rooms/description", hdr: membre(ms[0])})
	if r := jsonOf(t, w); r["description"].(string) != desc(9) {
		t.Fatal("description du nouveau groupe")
	}
}
