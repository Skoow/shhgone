package api

import (
	"fmt"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// demandePermis : corps d'une demande des permis de l'exercice x, et de quoi finir ceux que rend la réponse.
func (e envCompte) demandePermis(t testing.TB, x int64) (map[string]any, func(rep map[string]any) map[string]string) {
	t.Helper()
	w := e.do(req{method: "GET", path: fmt.Sprintf("/api/identities/permits/keys?exercice=%d", x)})
	expect(t, w, 200, "")
	d := jsonOf(t, w)
	if d["v"] != 1. || d["exercice"] != float64(x) || d["courant"] != float64(compte.Exercice(e.clk.Now())) || len(d) != 5 {
		t.Fatal(d)
	}
	corps := map[string]any{"exercice": x}
	finir := map[string]func(int, string) string{}
	for _, s := range []string{"fixe", "jetable"} {
		c := d[s].(map[string]any)
		if jour := time.Unix(x*compte.JoursExercice*86400, 0).UTC().Format(time.DateOnly); c["jour"] != jour {
			t.Fatal(s, c["jour"], jour)
		}
		r, f := aveugles(t, cleEspace{SPKI: c["spki"].(string)}, 1)
		corps[s], finir[s] = r[0], f
	}
	return corps, func(rep map[string]any) map[string]string {
		out := map[string]string{}
		for s, f := range finir {
			out[s] = f(0, rep[s].(string))
		}
		return out
	}
}

// Les quatre routes des permis : signés pour la session de l'app, payés et rendus sans elle.
func TestPermisRoutes(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	lea := e.inscrire(t, remoteA, "lea").session
	poster := func(chemin string, corps any, code int, rep string) map[string]any {
		t.Helper()
		w := e.do(req{method: "POST", path: "/api/identities" + chemin, hdr: map[string]string{"X-Shh-Session": lea}, body: mustJSON(corps)})
		expect(t, w, code, rep)
		return jsonOf(t, w)
	}
	x := compte.Exercice(e.clk.Now())
	corps, finir := e.demandePermis(t, x)
	expect(t, e.do(req{method: "POST", path: "/api/identities/permits", body: mustJSON(corps)}), 401, "")
	permis := finir(poster("/permits", corps, 200, ""))
	poster("/permits", corps, 200, "") // réponse perdue
	autre, _ := e.demandePermis(t, x)
	poster("/permits", autre, 409, `{"error":"permis_pris"}`)
	poster("/permits", map[string]any{"exercice": x + 2, "fixe": autre["fixe"], "jetable": autre["jetable"]}, 400, badRequest)
	poster("/permits", map[string]any{"exercice": x, "fixe": "!", "jetable": "!"}, 400, badRequest)
	for _, q := range []string{"a", "-1", fmt.Sprint(x + 2), "99999999999"} {
		expect(t, e.do(req{method: "GET", path: "/api/identities/permits/keys?exercice=" + q}), 400, badRequest)
	}
	expect(t, e.do(req{method: "GET", path: "/api/identities/permits/keys"}), 200, "")

	c, _ := creation("velo", 0, e.jetonsAnnuaire(t, lea, "identite", 1)[0])
	c["permis"] = permis["jetable"]
	poster("", c, 403, `{"error":"jeton"}`)
	c["permis"] = permis["fixe"]
	poster("", c, 200, "")
	sb := c["ecriture"].(map[string]any)["s_boite"]
	poster("/refund", map[string]any{"s_boite": sb, "exercice": x, "demande": autre["fixe"]}, 404, notFound)

	e.clk.Add(compte.JoursExercice * 24 * time.Hour)
	kps := map[string]any{"s_boite": sb, "kps": []string{enc.EncodeToString(rnd(2780))}, "dernier_recours": 0}
	poster("/keypackages", kps, 409, `{"error":"endormie"}`)
	corps, finir = e.demandePermis(t, x+1)
	permis = finir(poster("/permits", corps, 200, ""))
	poster("/renew", map[string]any{"s_boite": sb, "exercice": x + 1, "permis": permis["jetable"]}, 403, `{"error":"jeton"}`)
	for range 2 {
		poster("/renew", map[string]any{"s_boite": sb, "exercice": x + 1, "permis": permis["fixe"]}, 200, fmt.Sprintf(`{"exercice":%d}`, x+1))
	}
	poster("/keypackages", kps, 200, `{}`)
	poster("/renew", map[string]any{"s_boite": enc.EncodeToString(rnd(32)), "exercice": x + 1, "permis": permis["fixe"]}, 404, notFound)
	poster("/renew", map[string]any{"s_boite": "x", "exercice": x + 1, "permis": permis["fixe"]}, 400, badRequest)
	poster("/renew", map[string]any{"s_boite": sb, "exercice": x + 1, "permis": permis["fixe"], "h": "x"}, 400, badRequest)

	poster("/delete", map[string]any{"s_boite": sb}, 200, `{}`)
	neuf, _ := e.demandePermis(t, x+1)
	rendre := map[string]any{"s_boite": sb, "exercice": x + 1, "demande": neuf["fixe"]}
	if a, b := poster("/refund", rendre, 200, ""), poster("/refund", rendre, 200, ""); len(a) != 1 || a["signature"] != b["signature"] {
		t.Fatal("rejouée :", a, b)
	}
	neuf, _ = e.demandePermis(t, x+1)
	rendre["demande"] = neuf["fixe"]
	poster("/refund", rendre, 409, `{"error":"permis_pris"}`)
}
