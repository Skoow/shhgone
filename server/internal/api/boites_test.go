package api

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"go/ast"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/limits"
)

// envBoites : compte (SHH_COMPTES=1) et boîtes sur une messagerie.db neuve ; les jetons
// « demande » sont faux : tout jeton non vide est bon une fois (sinon annuaire.ErrJeton).
func newEnvBoites(t testing.TB) (envCompte, *boites.Service) {
	t.Helper()
	return newEnvBoitesBudget(t, 1<<40)
}

// newEnvBoitesBudget : newEnvBoites, budget de la messagerie de budget octets.
func newEnvBoitesBudget(t testing.TB, budget int64) (envCompte, *boites.Service) {
	t.Helper()
	e := newEnvCompte(t)
	db, err := boites.OuvrirBase(filepath.Join(e.dir, "messagerie.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	var mu sync.Mutex
	vus := map[string]bool{}
	b, err := boites.NewService(db, func(j []byte) error {
		mu.Lock()
		defer mu.Unlock()
		if len(j) == 0 || vus[string(j)] {
			return annuaire.ErrJeton
		}
		vus[string(j)] = true
		return nil
	}, e.clk.Now, budget)
	if err != nil {
		t.Fatal(err)
	}
	e.h = newHandler(e.srv, htmlStatic(), Salons{Origin: origineSalon, Comptes: e.svc, Boites: b})
	return e, b
}

// creerBoite : POST /api/boxes de la boîte d'écriture e et des lecteurs ls, avec un jeton neuf.
func creerBoite(t testing.TB, e envCompte, ecriture []byte, ls ...[]byte) [16]byte {
	t.Helper()
	w := e.do(req{method: "POST", path: "/api/boxes", body: corpsBoite(ecriture, enc.EncodeToString(rnd(16)), ls...)})
	var r struct {
		Boite string `json:"boite"`
	}
	json.Unmarshal(w.Body.Bytes(), &r)
	id, err := enc.DecodeString(r.Boite)
	if w.Code != 200 || err != nil || len(id) != 16 {
		t.Fatal(w.Code, w.Body.String())
	}
	return [16]byte(id)
}

func corpsBoite(ecriture []byte, jeton string, ls ...[]byte) []byte {
	b := map[string]any{"ecriture": enc.EncodeToString(ecriture), "lecteurs": []string{}}
	for _, l := range ls {
		b["lecteurs"] = append(b["lecteurs"].([]string), enc.EncodeToString(l))
	}
	if jeton != "" {
		b["jeton"] = jeton
	}
	return mustJSON(b)
}

// corpsPoint : p (12 octets au moins) reçoit en place la marque « SHP1 » et l'époque, que le
// service lit dans le point ; le champ séparé du corps n'est plus lu.
func corpsPoint(ecriture []byte, epoque uint64, p []byte) []byte {
	copy(p, "SHP1")
	binary.BigEndian.PutUint64(p[4:12], epoque)
	return append(binary.BigEndian.AppendUint64(bytes.Clone(ecriture), epoque), p...)
}

// POST /api/boxes contre un jeton, PUT et lecture du point : 404 sans point et pour un jeton
// faux ; époque dépassée 409 ; taille fausse 400.
func TestPointRoutes(t *testing.T) {
	e, _ := newEnvBoites(t)
	ecr := rnd(32)
	w := e.do(req{method: "POST", path: "/api/boxes", body: corpsBoite(ecr, "", rnd(32))})
	expect(t, w, 403, `{"error":"jeton"}`)
	expect(t, e.do(req{method: "POST", path: "/api/boxes", body: corpsBoite(ecr, enc.EncodeToString(rnd(16)))}), 400, badRequest)
	creerBoite(t, e, ecr, rnd(32))
	lireP := func(ecriture []byte) *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/boxes/point/read", body: mustJSON(map[string]string{"ecriture": enc.EncodeToString(ecriture)})})
	}
	expect(t, lireP(ecr), 404, notFound)
	p := rnd(boites.TaillePoint)
	expect(t, e.do(req{method: "PUT", path: "/api/boxes/point", body: corpsPoint(ecr, 3, p)}), 200, `{}`)
	w = lireP(ecr)
	if w.Code != 200 || w.Header().Get("Content-Type") != "application/octet-stream" ||
		!bytes.Equal(w.Body.Bytes(), append(binary.BigEndian.AppendUint64(nil, 3), p...)) {
		t.Fatal(w.Code, w.Header(), w.Body.Len())
	}
	expect(t, e.do(req{method: "PUT", path: "/api/boxes/point", body: corpsPoint(ecr, 3, p)}), 409, `{"error":"perime"}`)
	expect(t, e.do(req{method: "PUT", path: "/api/boxes/point", body: corpsPoint(rnd(32), 4, p)}), 404, notFound)
	expect(t, e.do(req{method: "PUT", path: "/api/boxes/point", body: corpsPoint(ecr, 4, p[1:])}), 400, badRequest)
	expect(t, lireP(rnd(32)), 404, notFound)
}

// Premier point d'une boîte au-delà du budget de la messagerie : 507 boite_pleine.
func TestPointBudgetAtteint(t *testing.T) {
	e, _ := newEnvBoitesBudget(t, boites.TaillePoint)
	a, b := rnd(32), rnd(32)
	creerBoite(t, e, a, rnd(32))
	creerBoite(t, e, b, rnd(32))
	expect(t, e.do(req{method: "PUT", path: "/api/boxes/point", body: corpsPoint(a, 1, rnd(boites.TaillePoint))}), 200, `{}`)
	expect(t, e.do(req{method: "PUT", path: "/api/boxes/point", body: corpsPoint(b, 1, rnd(boites.TaillePoint))}), 507,
		`{"error":"boite_pleine"}`)
}

// POST /api/boxes : 1 par seconde, rafale 30, par connexion.
func TestLimiteCreerBoites(t *testing.T) {
	e, _ := newEnvBoites(t)
	for range limits.CreerBoiteRafale {
		creerBoite(t, e, rnd(32), rnd(32))
	}
	w := e.do(req{method: "POST", path: "/api/boxes", body: corpsBoite(rnd(32), enc.EncodeToString(rnd(16)), rnd(32))})
	expect(t, w, 429, "")
	if w.Header().Get("Retry-After") != "1" {
		t.Fatal(w.Header())
	}
	expect(t, e.do(req{method: "POST", path: "/api/boxes", remote: "198.51.100.9:1", body: corpsBoite(rnd(32), enc.EncodeToString(rnd(16)), rnd(32))}), 200, "")
	e.clk.Add(time.Second)
	creerBoite(t, e, rnd(32), rnd(32))
}

// PUT /api/boxes/point : 2 par seconde, rafale 120, par connexion (compté avant la lecture du
// corps).
func TestLimitePoint(t *testing.T) {
	e, _ := newEnvBoites(t)
	for range limits.PointRafale {
		expect(t, e.do(req{method: "PUT", path: "/api/boxes/point", body: []byte{1}}), 400, badRequest)
	}
	expect(t, e.do(req{method: "PUT", path: "/api/boxes/point", body: []byte{1}}), 429, "")
	e.clk.Add(time.Second)
	for range limits.PointSeconde {
		expect(t, e.do(req{method: "PUT", path: "/api/boxes/point", body: []byte{1}}), 400, badRequest)
	}
	expect(t, e.do(req{method: "PUT", path: "/api/boxes/point", body: []byte{1}}), 429, "")
}

// wsBoites : envBoites servi par un vrai serveur HTTP ; url du WebSocket des boîtes.
func wsBoites(t *testing.T) (envCompte, *boites.Service, string) {
	t.Helper()
	e, b := newEnvBoites(t)
	ts := httptest.NewServer(e.h)
	t.Cleanup(func() {
		b.FermerTout()
		attendre(t, 20*time.Second, func() bool { return e.srv.wsSlots.Len() == 0 })
		ts.Close()
	})
	return e, b, "ws" + strings.TrimPrefix(ts.URL, "http") + "/api/boxes/ws"
}

func dialBoites(t *testing.T, url string, h http.Header) (*websocket.Conn, *http.Response, error) {
	t.Helper()
	if h == nil {
		h = http.Header{"Origin": {origineSalon}}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c, resp, err := websocket.Dial(ctx, url, &websocket.DialOptions{HTTPHeader: h})
	if c != nil {
		c.SetReadLimit(1 << 20)
		t.Cleanup(func() { c.CloseNow() })
	}
	return c, resp, err
}

func lireWS(t *testing.T, c *websocket.Conn) []byte {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, b, err := c.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func ecrireWS(t *testing.T, c *websocket.Conn, b []byte) {
	t.Helper()
	if err := c.Write(context.Background(), websocket.MessageBinary, b); err != nil {
		t.Fatal(err)
	}
}

func trameSHC4() []byte {
	t := rnd(boites.TailleTrame)
	copy(t, "SHC4")
	t[4] = 0
	return t
}

func depotWS(id [16]byte, ecriture []byte, ts ...[]byte) []byte {
	m := append(append(append([]byte{boites.DemDeposer}, id[:]...), ecriture...), byte(len(ts)))
	for _, x := range ts {
		m = append(m, x...)
	}
	return m
}

// Par le vrai WebSocket : abonnement, rattrapage, 0x85, dépôt, accusé, trame en direct ; Origin
// étrangère : 403 ; message texte : 4003.
func TestBoitesWS(t *testing.T) {
	e, _, url := wsBoites(t)
	ecr, l := rnd(32), rnd(32)
	id := creerBoite(t, e, ecr, l)
	if _, resp, err := dialBoites(t, url, http.Header{"Origin": {"https://evil.test"}}); err == nil || resp.StatusCode != 403 {
		t.Fatal("Origin étrangère acceptée")
	}
	c, _, err := dialBoites(t, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	ab := binary.BigEndian.AppendUint64(append(append([]byte{boites.DemAbonner, 0, 1}, id[:]...), l...), 0)
	ecrireWS(t, c, ab)
	if m := lireWS(t, c); !bytes.Equal(m, append([]byte{boites.EnrAJour}, id[:]...)) {
		t.Fatalf("%x", m)
	}
	ts := [][]byte{trameSHC4(), trameSHC4()}
	ecrireWS(t, c, depotWS([16]byte{9}, ecr, ts...))
	var recus [][]byte
	for len(recus) < 3 {
		recus = append(recus, lireWS(t, c))
	}
	attendus := [][]byte{boites.EnrAccuseDe([16]byte{9}, 1), boites.EnrTrameDe(id, 1, ts[0]), boites.EnrTrameDe(id, 2, ts[1])}
	for _, a := range attendus {
		trouve := false
		for _, r := range recus {
			trouve = trouve || bytes.Equal(a, r)
		}
		if !trouve {
			t.Fatalf("manque %x", a[:25])
		}
	}
	if err := c.Write(context.Background(), websocket.MessageText, []byte("x")); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, _, err := c.Read(ctx); websocket.CloseStatus(err) != boites.CodeInvalide {
		t.Fatal(err)
	}
}

// Dépôts par WebSocket : rafale de 30 puis 10 par seconde (0x83 code 4 au-delà, rien de rangé).
func TestLimiteDepots(t *testing.T) {
	e, b, url := wsBoites(t)
	ecr := rnd(32)
	creerBoite(t, e, ecr, rnd(32))
	c, _, err := dialBoites(t, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	tr := trameSHC4()
	for i := range limits.DepotRafale + 1 {
		ecrireWS(t, c, depotWS([16]byte{byte(i)}, ecr, tr))
		m := lireWS(t, c)
		if i < limits.DepotRafale && m[0] != boites.EnrAccuse || i == limits.DepotRafale && !bytes.Equal(m, boites.EnrRefusDe([16]byte{byte(i)}, boites.RefusLimite)) {
			t.Fatalf("dépôt %d : %x", i+1, m)
		}
	}
	e.clk.Add(time.Second)
	for i := range limits.DepotSeconde + 1 {
		ecrireWS(t, c, depotWS([16]byte{0xf0, byte(i)}, ecr, tr))
		if m := lireWS(t, c); (m[0] == boites.EnrAccuse) != (i < limits.DepotSeconde) {
			t.Fatalf("seconde suivante, dépôt %d : %x", i+1, m)
		}
	}
	if p, err := b.Deposer([32]byte(ecr), [16]byte{0xee}, [][]byte{tr}); err != nil || p != limits.DepotRafale+limits.DepotSeconde+1 {
		t.Fatal("rangées :", p-1, err)
	}
}

// 8 WebSocket de boîtes à la fois par connexion : le 9e reçoit 429 avant la mise à niveau ; une
// place rendue se reprend.
func TestHuitConnexionsParBloc(t *testing.T) {
	_, _, url := wsBoites(t)
	var cs []*websocket.Conn
	for range limits.ConnexionsBoitesPer64 {
		c, _, err := dialBoites(t, url, nil)
		if err != nil {
			t.Fatal(err)
		}
		cs = append(cs, c)
	}
	if _, resp, err := dialBoites(t, url, nil); err == nil || resp.StatusCode != 429 {
		t.Fatal("9e connexion acceptée")
	}
	cs[0].Close(websocket.StatusNormalClosure, "")
	var err error
	attendre(t, 5*time.Second, func() bool {
		var c *websocket.Conn
		c, _, err = dialBoites(t, url, nil)
		return err == nil && c != nil
	})
}

// Aucune route des boîtes ne lit X-Shh-Session : mêmes réponses avec et sans, octet pour octet ;
// handlers_boites.go n'appelle aucune fonction de session et ne nomme pas l'en-tête.
func TestSessionJamaisLueBoites(t *testing.T) {
	e, _ := newEnvBoites(t)
	in := e.inscrire(t, remoteA, "lea")
	ecr := rnd(32)
	creerBoite(t, e, ecr, rnd(32))
	routes := []struct {
		method, path string
		body         []byte
	}{
		{"POST", "/api/boxes", corpsBoite(rnd(32), "", rnd(32))},
		{"POST", "/api/boxes", corpsBoite(ecr, "", rnd(32))},
		{"PUT", "/api/boxes/point", corpsPoint(rnd(32), 1, rnd(boites.TaillePoint))},
		{"POST", "/api/boxes/point/read", mustJSON(map[string]string{"ecriture": enc.EncodeToString(ecr)})},
		{"GET", "/api/boxes/ws", nil},
	}
	for _, r := range routes {
		var rep [2]string
		for i, avec := range []bool{false, true} {
			h := map[string]string{"Origin": origineSalon}
			if avec {
				h["X-Shh-Session"] = in.session
			}
			e.clk.Add(time.Minute)
			w := e.do(req{method: r.method, path: r.path, hdr: h, body: r.body, remote: remoteB})
			rep[i] = w.Result().Status + w.Body.String()
		}
		if rep[0] != rep[1] {
			t.Errorf("%s %s : %q sans session, %q avec", r.method, r.path, rep[0], rep[1])
		}
	}
	for _, sf := range serverSources(t) {
		if filepath.Base(sf.path) != "handlers_boites.go" {
			continue
		}
		ast.Inspect(sf.f, func(n ast.Node) bool {
			switch x := n.(type) {
			case *ast.Ident:
				if strings.HasPrefix(strings.ToLower(x.Name), "session") {
					t.Errorf("%s : %s", sf.fset.Position(x.Pos()), x.Name)
				}
			case *ast.BasicLit:
				if strings.Contains(x.Value, "X-Shh-Session") {
					t.Errorf("%s : en-tête de session nommé", sf.fset.Position(x.Pos()))
				}
			}
			return true
		})
		return
	}
	t.Fatal("handlers_boites.go introuvable")
}

// Bancs des routes des boîtes par la pile HTTP entière (limiteurs, JSON) ; horloge avancée d'une
// minute à chaque requête (seaux et fenêtres remis à neuf).

func BenchmarkRouteCreer(bm *testing.B) {
	e, _ := newEnvBoites(bm)
	corps := make([][]byte, bm.N)
	for i := range corps {
		corps[i] = corpsBoite(rnd(32), enc.EncodeToString(rnd(16)), rnd(32), rnd(32))
	}
	bm.ResetTimer()
	for i := range bm.N {
		e.clk.Add(time.Minute)
		if w := e.do(req{method: "POST", path: "/api/boxes", body: corps[i]}); w.Code != 200 {
			bm.Fatal(w.Code, w.Body.String())
		}
	}
}

func BenchmarkRoutePoint(bm *testing.B) {
	e, _ := newEnvBoites(bm)
	ecr := rnd(32)
	creerBoite(bm, e, ecr, rnd(32))
	p := rnd(boites.TaillePoint)
	bm.ResetTimer()
	for i := range bm.N {
		e.clk.Add(time.Minute)
		if w := e.do(req{method: "PUT", path: "/api/boxes/point", body: corpsPoint(ecr, uint64(i+1), p)}); w.Code != 200 {
			bm.Fatal(w.Code, w.Body.String())
		}
	}
}

func BenchmarkRouteLirePoint(bm *testing.B) {
	e, _ := newEnvBoites(bm)
	ecr := rnd(32)
	creerBoite(bm, e, ecr, rnd(32))
	if w := e.do(req{method: "PUT", path: "/api/boxes/point", body: corpsPoint(ecr, 1, rnd(boites.TaillePoint))}); w.Code != 200 {
		bm.Fatal(w.Code)
	}
	corps := mustJSON(map[string]string{"ecriture": enc.EncodeToString(ecr)})
	bm.ResetTimer()
	for range bm.N {
		e.clk.Add(time.Minute)
		if w := e.do(req{method: "POST", path: "/api/boxes/point/read", body: corps}); w.Code != 200 {
			bm.Fatal(w.Code)
		}
	}
}
