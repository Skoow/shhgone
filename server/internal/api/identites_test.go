package api

import (
	"crypto/ed25519"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/limits"
)

// creation : corps de création d'une identité ajoutée de pseudo p.
func creation(p string, duree int, jeton string) (map[string]any, ed25519.PublicKey) {
	c, ik := corpsEntree(p, "trouvable")
	return map[string]any{"ecriture": c, "duree": duree, "jeton": jeton}, ik
}

// Les cinq routes des identités ajoutées, de la création à la suppression ; supprimer l'une ne
// touche ni l'autre, ni le compte.
func TestIdentitesRoutes(t *testing.T) {
	e, a := newEnvAnnuaire(t)
	lea, bob := e.inscrire(t, remoteA, "lea").session, e.inscrire(t, remoteA, "bob").session
	e.publier(t, lea, "lea", "trouvable")
	faire := func(methode, chemin string, corps any, code int, rep string) map[string]any {
		t.Helper()
		w := e.do(req{method: methode, path: "/api/identities" + chemin, body: mustJSON(corps)})
		expect(t, w, code, rep)
		return jsonOf(t, w)
	}
	trouve := func(p string) bool {
		t.Helper()
		w := e.do(req{method: "POST", path: "/api/directory/search", body: mustJSON(map[string]any{"pseudo": p, "fenetre": e.fenetre(t, bob)})})
		return w.Code == 200 && jsonOf(t, w)["trouve"] == true
	}
	veloC, ik := creation("Velo", 7, e.jetonsAnnuaire(t, lea, "identite", 1)[0])
	d := faire("POST", "", veloC, 200, "")
	o, err := enc.DecodeString(d["entree"].(string))
	cle := a.Cle()
	if err != nil || len(d) != 2 || string(o[1:5]) != "Velo" || string(o[5:37]) != string(ik) ||
		!ed25519.Verify(cle[:], append([]byte("shhgone/v1/annuaire"), o[:41]...), o[41:]) ||
		d["fin"] != float64(e.clk.Now().Unix()+7*86400) {
		t.Fatal(d, err)
	}
	fixeC, _ := creation("fixe", 0, e.jetonsAnnuaire(t, bob, "identite", 1)[0])
	if d := faire("POST", "", fixeC, 200, ""); len(d) != 2 || d["fin"] != nil || len(d["age"].(string)) != 91 {
		t.Fatal("fixe : âge, et pas de fin :", d)
	}
	velo, fixe := veloC["ecriture"].(map[string]any), fixeC["ecriture"].(map[string]any)
	kps := func(c map[string]any) map[string]any {
		return map[string]any{"s_boite": c["s_boite"], "kps": []string{enc.EncodeToString(rnd(2780))}, "dernier_recours": 0}
	}
	faire("POST", "/keypackages", kps(velo), 200, `{}`)
	faire("POST", "/keypackages", kps(fixe), 200, `{}`)
	if !trouve("velo") || !trouve("fixe") {
		t.Fatal("identités introuvables")
	}

	// Réécriture : niveau sans jeton ; clé neuve : jeton de demande.
	velo["niveau"] = "introuvable"
	if d := faire("PUT", "", map[string]any{"ecriture": velo}, 200, ""); len(d) != 1 || trouve("velo") {
		t.Fatal("réécriture :", d)
	}
	autre, _ := corpsEntree("velo", "trouvable")
	autre["s_boite"] = velo["s_boite"]
	faire("PUT", "", map[string]any{"ecriture": autre}, 400, badRequest) // autre ik

	faire("POST", "/extend", map[string]any{"s_boite": velo["s_boite"], "fois": 1}, 200, `{}`)
	faire("POST", "/extend", map[string]any{"s_boite": velo["s_boite"], "fois": 3}, 400, badRequest)
	faire("POST", "/extend", map[string]any{"s_boite": velo["s_boite"]}, 400, badRequest)
	faire("POST", "/extend", map[string]any{"s_boite": "x", "fois": 1}, 400, badRequest)
	faire("POST", "/extend", map[string]any{"s_boite": fixe["s_boite"], "fois": 1}, 400, badRequest)

	faire("POST", "/delete", map[string]any{"s_boite": velo["s_boite"]}, 200, `{}`)
	faire("POST", "/delete", map[string]any{"s_boite": velo["s_boite"]}, 200, `{}`)
	faire("PUT", "", map[string]any{"ecriture": velo}, 404, notFound)
	faire("POST", "/keypackages", kps(velo), 404, notFound)
	if !trouve("fixe") || !trouve("lea") || e.do(req{method: "GET", path: "/api/account", hdr: map[string]string{"X-Shh-Session": lea}}).Code != 200 {
		t.Fatal("supprimer une identité a touché une autre ou le compte")
	}

	// Refus.
	j := e.jetonsAnnuaire(t, e.inscrire(t, remoteA, "paul").session, "identite", 1)[0]
	pris, _ := creation("bob", 7, j)
	faire("POST", "", pris, 409, `{"error":"pseudo_pris"}`)
	for nom, modif := range map[string]func(map[string]any){
		"durée":        func(m map[string]any) { m["duree"] = 2 },
		"sans durée":   func(m map[string]any) { delete(m, "duree") },
		"jeton":        func(m map[string]any) { m["jeton"] = "!" },
		"champ":        func(m map[string]any) { m["h"] = "x" },
		"s_boite":      func(m map[string]any) { m["ecriture"].(map[string]any)["s_boite"] = enc.EncodeToString(rnd(16)) },
		"niveau":       func(m map[string]any) { m["ecriture"].(map[string]any)["niveau"] = "public" },
		"code en trop": func(m map[string]any) { m["ecriture"].(map[string]any)["code"] = "1234" },
	} {
		c, _ := creation("zoe", 7, j)
		modif(c)
		if w := e.do(req{method: "POST", path: "/api/identities", body: mustJSON(c)}); w.Code != 400 {
			t.Errorf("%s : %d %s", nom, w.Code, w.Body.String())
		}
	}
	zoe, _ := creation("zoe", 7, "")
	faire("POST", "", zoe, 403, `{"error":"jeton"}`)
	faire("POST", "/delete", map[string]any{"s_boite": "x"}, 400, badRequest)
}

// Aucune de ces routes ne lit la session : même réponse avec ou sans, même avec celle d'un compte.
func TestIdentitesSansSession(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	s := e.inscrire(t, remoteA, "lea").session
	j := e.jetonsAnnuaire(t, s, "demande", 1)[0]
	c, _ := creation("velo", 7, j)
	p, _ := corpsEntree("velo", "trouvable")
	sb := enc.EncodeToString(rnd(32))
	for i, r := range []req{
		{method: "POST", path: "/api/identities", body: mustJSON(c)},
		{method: "PUT", path: "/api/identities", body: mustJSON(map[string]any{"ecriture": p})},
		{method: "POST", path: "/api/identities/keypackages", body: mustJSON(map[string]any{"s_boite": sb, "kps": []string{enc.EncodeToString(rnd(2780))}, "dernier_recours": 0})},
		{method: "POST", path: "/api/identities/delete", body: mustJSON(map[string]any{"s_boite": sb})},
		{method: "POST", path: "/api/identities/extend", body: mustJSON(map[string]any{"s_boite": sb, "fois": 1})},
		{method: "POST", path: "/api/identities/renew", body: mustJSON(map[string]any{"s_boite": sb, "exercice": compte.Exercice(e.clk.Now()), "permis": ""})},
		{method: "POST", path: "/api/identities/refund", body: mustJSON(map[string]any{"s_boite": sb, "exercice": compte.Exercice(e.clk.Now()), "demande": ""})},
	} {
		sans := e.do(r)
		r.hdr = map[string]string{"X-Shh-Session": s}
		avec := e.do(r)
		if sans.Code != []int{403, 404, 404, 200, 404, 404, 404}[i] || sans.Code != avec.Code || sans.Body.String() != avec.Body.String() {
			t.Errorf("%s %s : %d %q sans session, %d %q avec", r.method, r.path, sans.Code, sans.Body.String(), avec.Code, avec.Body.String())
		}
	}
}

// Création : limitée par connexion comme la vérification d'un pseudo (« pris » dit qu'un
// pseudo existe).
func TestCreerIdentiteLimite(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	r := req{method: "POST", path: "/api/identities", remote: "203.0.113.9:1", body: []byte(`{}`)}
	for i := range limits.PseudoAdressePer48 {
		if i%200 == 199 {
			e.clk.Add(time.Second)
		}
		expect(t, e.do(r), 400, badRequest)
	}
	if w := e.do(r); w.Code != 429 {
		t.Fatal(w.Code, w.Body.String())
	}
}
