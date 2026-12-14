package api

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/binary"
	"testing"

	"github.com/skoow/shhdrop/server/internal/annuaire"
)

// envAnnuaire : compte (SHH_COMPTES=1) et annuaire sur la même comptes.db.
func newEnvAnnuaire(t *testing.T) (envCompte, *annuaire.Service) {
	t.Helper()
	e := newEnvCompte(t)
	e.cles.Annuaire[0] = 1
	a, err := annuaire.NewService(annuaire.Config{DB: e.cdb, Cles: e.cles, Limites: e.srv.lim, Now: e.clk.Now})
	if err != nil {
		t.Fatal(err)
	}
	e.h = newHandler(e.srv, htmlStatic(), Salons{Comptes: e.svc, Annuaire: a})
	return e, a
}

func corpsEntree(pseudo, niveau string, code *string) (map[string]any, ed25519.PublicKey) {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	cle := rnd(annuaire.TailleCleDemandes)
	cert := ed25519.Sign(priv, append([]byte(annuaire.EtiquetteCleDemandes), cle...))
	b := map[string]any{"pseudo": pseudo, "ik": enc.EncodeToString(pub), "cle_demandes": enc.EncodeToString(cle),
		"cert_cle": enc.EncodeToString(cert), "boite": enc.EncodeToString(rnd(16)), "niveau": niveau}
	if code != nil {
		b["code"] = *code
	}
	return b, pub
}

// Routes de l'annuaire (session) : PUT de l'entrée → entrée signée vérifiable par la clé de
// GET /api/directory/key ; KeyPackages ; effacement. Sans session : 401, rien n'est écrit.
func TestAnnuaireRoutes(t *testing.T) {
	e, a := newEnvAnnuaire(t)
	in := e.inscrire(t, remoteA, "lea")
	s := map[string]string{"X-Shh-Session": in.session}

	w := e.do(req{method: "GET", path: "/api/directory/key"})
	expect(t, w, 200, "")
	cle := a.Cle()
	if jsonOf(t, w)["cle"] != enc.EncodeToString(cle[:]) || len(jsonOf(t, w)) != 1 {
		t.Fatalf("clé : %s", w.Body.String())
	}

	code := "0042"
	for _, c := range []struct {
		niveau string
		code   *string
	}{{"trouvable", nil}, {"code", &code}, {"introuvable", nil}} {
		corps, ik := corpsEntree("lea", c.niveau, c.code)
		w = e.do(req{method: "PUT", path: "/api/directory/entry", hdr: s, body: mustJSON(corps)})
		expect(t, w, 200, "")
		d := jsonOf(t, w)
		o, err := enc.DecodeString(d["entree"].(string))
		if err != nil || len(d) != 1 || len(o) != 1+3+32+4+64 || string(o[1:4]) != "lea" || string(o[4:36]) != string(ik) {
			t.Fatalf("%s : %s", c.niveau, w.Body.String())
		}
		m := append([]byte(annuaire.EtiquetteAnnuaire), o[:40]...)
		if !ed25519.Verify(cle[:], m, o[40:]) || int64(binary.BigEndian.Uint32(o[36:40])) != e.clk.Now().Unix()/86400 {
			t.Fatalf("%s : entrée non vérifiable", c.niveau)
		}
	}

	corps, _ := corpsEntree("lea", "trouvable", nil)
	// Refus : sans session, autre pseudo, champ en trop, null, certificat faux, niveau inconnu.
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", body: mustJSON(corps)}), 401, `{"error":"session"}`)
	autre, _ := corpsEntree("bob", "trouvable", nil)
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", hdr: s, body: mustJSON(autre)}), 409, `{"error":"pseudo"}`)
	for nom, modif := range map[string]func(map[string]any){
		"champ en trop": func(m map[string]any) { m["x"] = 1 },
		"null":          func(m map[string]any) { m["code"] = nil },
		"certificat":    func(m map[string]any) { m["cert_cle"] = enc.EncodeToString(rnd(64)) },
		"niveau":        func(m map[string]any) { m["niveau"] = "public" },
		"code absent":   func(m map[string]any) { m["niveau"] = "code" },
		"code en trop":  func(m map[string]any) { m["code"] = "1234" },
		"ik courte":     func(m map[string]any) { m["ik"] = enc.EncodeToString(rnd(31)) },
		"boite longue":  func(m map[string]any) { m["boite"] = enc.EncodeToString(rnd(17)) },
		"pseudo vide":   func(m map[string]any) { m["pseudo"] = "" },
	} {
		c, _ := corpsEntree("lea", "trouvable", nil)
		modif(c)
		if w := e.do(req{method: "PUT", path: "/api/directory/entry", hdr: s, body: mustJSON(c)}); w.Code != 400 ||
			w.Body.String() != badRequest+"\n" && w.Body.String() != badRequest {
			t.Errorf("%s : %d %s", nom, w.Code, w.Body.String())
		}
	}
	// Boîte d'un autre compte.
	in2 := e.inscrire(t, remoteB, "bob")
	c2, _ := corpsEntree("bob", "trouvable", nil)
	c2["boite"] = corps["boite"]
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", hdr: s, body: mustJSON(corps)}), 200, "")
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", hdr: map[string]string{"X-Shh-Session": in2.session},
		body: mustJSON(c2)}), 409, `{"error":"boite_prise"}`)

	// KeyPackages : 1 à 20, un de dernier recours.
	kps := []string{enc.EncodeToString(rnd(2780)), enc.EncodeToString(rnd(2780))}
	expect(t, e.do(req{method: "POST", path: "/api/directory/keypackages", hdr: s,
		body: mustJSON(map[string]any{"kps": kps, "dernier_recours": 1})}), 200, `{}`)
	expect(t, e.do(req{method: "POST", path: "/api/directory/keypackages", hdr: s,
		body: mustJSON(map[string]any{"kps": kps, "dernier_recours": 2})}), 400, badRequest)
	expect(t, e.do(req{method: "POST", path: "/api/directory/keypackages",
		body: mustJSON(map[string]any{"kps": kps, "dernier_recours": 0})}), 401, `{"error":"session"}`)
	expect(t, e.do(req{method: "POST", path: "/api/directory/keypackages", hdr: map[string]string{"X-Shh-Session": in2.session},
		body: mustJSON(map[string]any{"kps": kps, "dernier_recours": 0})}), 404, notFound)
	var n int
	e.cdb.QueryRow(`SELECT count(*) FROM kp`).Scan(&n)
	if n != 2 {
		t.Fatalf("%d KeyPackages", n)
	}

	// Effacement : l'entrée et les KeyPackages partent.
	expect(t, e.do(req{method: "DELETE", path: "/api/directory/entry"}), 401, `{"error":"session"}`)
	expect(t, e.do(req{method: "DELETE", path: "/api/directory/entry", hdr: s}), 200, `{}`)
	e.cdb.QueryRow(`SELECT (SELECT count(*) FROM kp) + (SELECT count(*) FROM annuaire)`).Scan(&n)
	if n != 0 {
		t.Fatalf("%d lignes restées", n)
	}
}

// Sans annuaire (SHH_COMPTES=0) : la 404 uniforme des routes inconnues.
func TestAnnuaireAbsent(t *testing.T) {
	e := newEnvCompte(t)
	for _, r := range []req{{method: "GET", path: "/api/directory/key"}, {method: "PUT", path: "/api/directory/entry", body: []byte(`{}`)}} {
		expect(t, e.do(r), 404, notFound)
	}
}
