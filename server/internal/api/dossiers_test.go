package api

import (
	"net/http/httptest"
	"testing"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/lecture"
)

// « Nous contacter » de bout en bout : la session désigne le dossier, un message attend sa réponse, le serveur ne rend que
// des textes scellés.
func TestDossierRoutes(t *testing.T) {
	e, a := envSignalements(t)
	x, y := e.gens(t, remoteA, "bob"), e.gens(t, remoteB, "lea")
	lire := func(s string) *httptest.ResponseRecorder {
		return e.do(req{method: "GET", path: "/api/support", hdr: map[string]string{"X-Shh-Session": s}})
	}
	ecrire := func(s string, corps any) *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/support", hdr: map[string]string{"X-Shh-Session": s}, body: mustJSON(corps)})
	}
	expect(t, e.do(req{method: "GET", path: "/api/support"}), 401, "")
	expect(t, e.do(req{method: "POST", path: "/api/support", body: mustJSON(map[string]any{})}), 401, "")
	expect(t, lire(x.session), 200, `{}`)
	corps := map[string]any{"texte": enc.EncodeToString(rnd(16384)), "capture": true}
	for nom, c := range map[string]map[string]any{
		"vide": {}, "court": {"texte": "AAAA"}, "de plus": {"texte": corps["texte"], "email": "a@b.fr"}, "pour un autre": {"texte": corps["texte"], "numero": "D-0000-0000"},
	} {
		if w := ecrire(x.session, c); w.Code != 400 {
			t.Error(nom, w.Code)
		}
	}
	w := ecrire(x.session, corps)
	expect(t, w, 200, "")
	d := jsonOf(t, w)
	n, ok := lecture.LireNumero(d["numero"].(string))
	if !ok || len(d) != 2 {
		t.Fatal(d)
	}
	if r := jsonOf(t, ecrire(x.session, corps)); r["numero"] != d["numero"] || r["envoi"] == nil {
		t.Fatal("rejoué", r)
	}
	expect(t, ecrire(x.session, map[string]any{"texte": enc.EncodeToString(rnd(16384))}), 409, `{"error":"attend"}`)
	o := rnd(1_048_880)
	expect(t, e.do(req{method: "PUT", path: "/api/reports/photos/0", hdr: map[string]string{"Authorization": "Bearer " + d["envoi"].(string)}, body: o}), 204, "")
	c, err := a.Correspondance(n)
	if err != nil || len(c.Messages) != 1 || !c.Messages[0].Recue {
		t.Fatal(c, err)
	}
	r := jsonOf(t, lire(x.session))
	if len(r) != 4 || r["etat"] != "attend" || r["numero"] != d["numero"] || r["jour"] != float64(jourEnv*86400) || len(r["reponses"].([]any)) != 0 {
		t.Fatal(r)
	}
	s := rnd(compte.TailleReponse)
	if err := a.RepondreDossier(n, s, rnd(compte.TailleReponse), false); err != nil {
		t.Fatal(err)
	}
	r = jsonOf(t, lire(x.session))
	l := r["reponses"].([]any)
	if z := l[0].(map[string]any); r["etat"] != "repondu" || len(l) != 1 || len(z) != 2 || z["scelle"] != enc.EncodeToString(s) {
		t.Fatal(r)
	}
	expect(t, lire(y.session), 200, `{}`)
}

func TestDossiersFermes(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	s := e.inscrire(t, remoteA, "lea").session
	expect(t, e.do(req{method: "GET", path: "/api/support", hdr: map[string]string{"X-Shh-Session": s}}), 404, notFound)
}
