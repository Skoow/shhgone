package api

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/json"
	"strings"
	"testing"

	"github.com/cloudflare/circl/blindsign/blindrsa"
	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/limits"
)

func newEnvEspace(t testing.TB, fichiers bool) envCompte {
	t.Helper()
	e := newEnvCompte(t)
	e.cles.Annuaire[0] = 1
	a, err := annuaire.NewService(annuaire.Config{DB: e.cdb, Cles: e.cles, Limites: e.srv.lim, Now: e.clk.Now, Emetteur: "shhgone.test", Fichiers: fichiers})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.Close() })
	e.servir(Reglages{Comptes: e.svc, Annuaire: a})
	return e
}

type cleEspace struct{ Jour, Sorte, SPKI, Sig string }

func (e envCompte) clesEspace(t testing.TB) []cleEspace {
	t.Helper()
	var r struct{ Espace []cleEspace }
	w := e.do(req{method: "GET", path: "/api/directory/token-keys"})
	if json.Unmarshal(w.Body.Bytes(), &r); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	return r.Espace
}

// lotEspace : corps d'une demande de n jetons pour cette clé.
func lotEspace(t testing.TB, c cleEspace, n int) []byte {
	t.Helper()
	k, _ := enc.DecodeString(c.SPKI)
	pk, err := x509.ParsePKCS1PublicKey(k[72:])
	if err != nil {
		t.Fatal(err)
	}
	cl, _ := blindrsa.NewClient(blindrsa.SHA384PSSDeterministic, pk)
	kid := sha256.Sum256(k)
	reqs := make([]string, n)
	for i := range reqs {
		b, _, err := cl.Blind(rand.Reader, rnd(98))
		if err != nil {
			t.Fatal(err)
		}
		reqs[i] = enc.EncodeToString(append([]byte{0, 2, kid[31]}, b...))
	}
	return mustJSON(map[string]any{"jour": c.Jour, "requetes": reqs})
}

func (e envCompte) espace(session string, corps []byte) req {
	return req{method: "POST", path: "/api/directory/space", hdr: sess(session), body: corps}
}

// Deux lots par jour et par compte au plus, toujours entiers, pour un jour dont les jetons valent encore.
func TestRouteEspace(t *testing.T) {
	e := newEnvEspace(t, true)
	in := e.inscrire(t, remoteA, "lea")
	cles := e.clesEspace(t)
	if len(cles) != 7 || cles[6].Jour != "2026-11-04" || cles[0].Jour != "2026-10-29" || cles[0].Sorte != "" || cles[0].Sig == "" {
		t.Fatalf("%+v", cles)
	}
	for _, corps := range []string{`{}`, `{"jour":"04/11/2026","requetes":[]}`, `{"jour":"2026-11-04","requetes":["é"]}`, `{"jour":"2026-11-04","requetes":[],"x":1}`,
		string(lotEspace(t, cles[6], annuaire.LotEspace-1)), strings.Replace(string(lotEspace(t, cles[6], annuaire.LotEspace)), "11-04", "11-05", 1),
		strings.Repeat(" ", maxEspaceJSON) + "{}"} {
		if w := e.do(e.espace(in.session, []byte(corps))); w.Code != 400 && w.Code != 413 {
			t.Errorf("%.60s : %d %s", corps, w.Code, w.Body)
		}
	}
	expect(t, e.do(req{method: "POST", path: "/api/directory/space", body: lotEspace(t, cles[6], annuaire.LotEspace)}), 401, "")
	for _, c := range cles {
		corps := lotEspace(t, c, annuaire.LotEspace)
		if len(corps) > maxEspaceJSON {
			t.Fatal(len(corps))
		}
		for range limits.LotsEspace {
			w := e.do(e.espace(in.session, corps))
			var r struct{ Signatures []string }
			if json.Unmarshal(w.Body.Bytes(), &r); w.Code != 200 || len(r.Signatures) != annuaire.LotEspace {
				t.Fatal(w.Code, w.Body)
			}
		}
		if w := e.do(e.espace(in.session, corps)); w.Code != 429 || w.Header().Get("Retry-After") == "" {
			t.Fatal("lot repris :", w.Code, w.Body)
		}
	}
}

func TestRouteEspaceFermee(t *testing.T) {
	e := newEnvEspace(t, false)
	in := e.inscrire(t, remoteA, "lea")
	if c := e.clesEspace(t); c != nil {
		t.Fatal(c)
	}
	expect(t, e.do(e.espace(in.session, []byte(`{"jour":"2026-11-04","requetes":[]}`))), 400, "")
}

func BenchmarkRouteEspace(b *testing.B) {
	e := newEnvEspace(b, true)
	const c = "bfghjkpt"
	ss := make([]string, 64)
	for i := range ss {
		ss[i] = e.inscrire(b, remoteN(i), "be"+c[i/8:i/8+1]+c[i%8:i%8+1]).session
	}
	cles := e.clesEspace(b)
	corps := make([][]byte, len(cles))
	for i, c := range cles {
		corps[i] = lotEspace(b, c, annuaire.LotEspace)
	}
	i := 0
	for b.Loop() {
		r := e.espace(ss[i%len(ss)], corps[i/len(ss)])
		r.remote = remoteN(i % 5000)
		if w := e.do(r); w.Code != 200 {
			b.Fatal(w.Code, w.Body)
		}
		i++
	}
}
