package api

import (
	"fmt"
	"net/http/httptest"
	"testing"

	"github.com/skoow/shhdrop/server/internal/limits"
)

// Requêtes d'un autre site : un formulaire ou un fetch « no-cors » d'un site tiers peut envoyer
// un POST text/plain sans préflight CORS, depuis le navigateur d'une personne qui partage son
// adresse avec d'autres. Il consommait les quotas de cette adresse (essais de la clé de
// récupération, échecs de connexion comptés par adresse). Corps JSON exigés en
// application/json, et Sec-Fetch-Site: cross-site refusé avant le limiteur.

// Corps JSON valable (vraie clé, vraie preuve) sans le bon type : 400 avant toute lecture, rien de
// compté (les essais de la clé de récupération restent entiers, limits.RecupPer48 en IPv4).
func TestCorpsJSONTypeExige(t *testing.T) {
	e := newEnvCompte(t)
	in := e.inscrire(t, "203.0.113.60:1", "lea")
	const ip = "203.0.113.64:1"
	corps := mustJSON(e.preuve(t, ip, map[string]any{"a_r": in.aR, "persistante": false, "etiquette": ""}))
	recup := func(ct string) *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/account/recovery", remote: ip, body: corps, hdr: map[string]string{"Content-Type": ct}})
	}
	types := []string{"", "text/plain", "text/plain;charset=UTF-8", "application/x-www-form-urlencoded",
		"multipart/form-data", "Application/JSON", "application/json; charset=latin1", "application/json;charset=utf-8",
		"application/json; charset=utf-8; x=1", "application/json ; charset=utf-8"}
	for i := range max(len(types), limits.RecupPer48) {
		expect(t, recup(types[i%len(types)]), 400, badRequest)
	}
	expect(t, recup("application/json"), 200, "")
}

// « application/json; charset=utf-8 » (casse ignorée) : accepté, comme « application/json » ; le
// paquet http de Dart l'envoie de lui-même (campagne d'essais du 6 décembre, ROBUSTESSE-7). Il
// exige lui aussi un préflight CORS : la protection contre les autres sites n'en dépend pas.
func TestCorpsJSONCharsetUTF8(t *testing.T) {
	e := newEnvCompte(t)
	for i, ct := range []string{"application/json", "application/json; charset=utf-8", "application/json; charset=UTF-8",
		"APPLICATION/JSON; CHARSET=UTF-8"} {
		w := e.do(req{method: "POST", path: "/api/account/signin/begin", remote: fmt.Sprintf("203.0.113.65:%d", i+1),
			body: []byte(`{}`), hdr: map[string]string{"Content-Type": ct}})
		if w.Code != 200 {
			t.Fatalf("Content-Type %q refusé : %d %s", ct, w.Code, w.Body.String())
		}
	}
}

// Sec-Fetch-Site: cross-site : 403 avant le limiteur (rien compté) ; same-origin, same-site,
// none ou absent (apps, curl) : servis.
func TestAutreSiteRefuse(t *testing.T) {
	e := newEnv(t, false, nil)
	const ip = "203.0.113.70:1"
	for range limits.RequestsPerMin + 5 {
		w := e.do(req{method: "POST", path: "/api/account/recovery", remote: ip, body: []byte(`{}`),
			hdr: map[string]string{"Sec-Fetch-Site": "cross-site"}})
		expect(t, w, 403, `{"error":"cross_site"}`)
	}
	for _, v := range []string{"same-origin", "same-site", "none", ""} {
		h := map[string]string{}
		if v != "" {
			h["Sec-Fetch-Site"] = v
		}
		if w := e.do(req{method: "GET", path: "/api/inconnue", remote: ip, hdr: h}); w.Code == 403 || w.Code == 429 {
			t.Fatalf("Sec-Fetch-Site %q : %d", v, w.Code)
		}
	}
}
