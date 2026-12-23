package api

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Gros corps JSON : refusés avant toute lecture sans longueur annoncée,
// au-delà du plafond, ou quand les places sont prises ; les petits corps ne sont pas touchés.
//
// Places tenues sous la clé HMAC du jour du limiteur : jamais sous le préfixe /64 ou /48
// en clair.
func TestGrosCorpsBornes(t *testing.T) {
	const gros = 1 << 20
	e := newEnv(t, false, nil)
	lire := e.srv.lireGros
	req := func(body string, ip string) *http.Request {
		r := httptest.NewRequest("POST", "/api/account/signup/finish", strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		return r.WithContext(context.WithValue(r.Context(), ctxIP{}, netip.MustParseAddr(ip)))
	}
	var v struct {
		A string `json:"a"`
	}
	// Corps valable, longueur annoncée : lu.
	if err := lire(httptest.NewRecorder(), req(`{"a":"x"}`, "2001:db8:1::1"), &v, gros); err != nil || v.A != "x" {
		t.Fatalf("corps valable : %v %q", err, v.A)
	}
	// Envoi par blocs (longueur inconnue) : refusé sans lecture, connexion fermée.
	r := req(`{"a":"x"}`, "2001:db8:1::1")
	r.ContentLength = -1
	w := httptest.NewRecorder()
	if err := lire(w, r, &v, gros); !errors.Is(err, errBadRequest) || w.Header().Get("Connection") != "close" {
		t.Fatalf("par blocs : %v %q", err, w.Header().Get("Connection"))
	}
	// Longueur annoncée au-delà du plafond : refusé sans lecture.
	r = req(`{"a":"x"}`, "2001:db8:1::1")
	r.ContentLength = gros + 1
	if err := lire(httptest.NewRecorder(), r, &v, gros); !errors.Is(err, errBadRequest) {
		t.Fatalf("trop long : %v", err)
	}
	// Deux lectures en cours depuis la même connexion : la troisième est refusée (503 busy),
	// une autre connexion du même bloc passe encore.
	// Clés du limiteur : si lireGros prenait encore le préfixe en clair, ces deux places ne
	// compteraient pas pour la connexion et la troisième lecture passerait.
	k64, k48 := e.srv.lim.Key(netip.MustParseAddr("2001:db8:1::1"))
	var rendre []func()
	for i := 0; i < 2; i++ {
		f, err := grosCorps.Acquire(k64, k48)
		if err != nil {
			t.Fatal(err)
		}
		rendre = append(rendre, f)
	}
	w = httptest.NewRecorder()
	if err := lire(w, req(`{"a":"x"}`, "2001:db8:1::1"), &v, gros); !errors.Is(err, compte.ErrBusy) || w.Header().Get("Connection") != "close" {
		t.Fatalf("connexion pleine : %v", err)
	}
	if err := lire(httptest.NewRecorder(), req(`{"a":"y"}`, "2001:db8:1:1::1"), &v, gros); err != nil {
		t.Fatalf("autre connexion du bloc : %v", err)
	}
	// Un petit corps (plafond ordinaire) ne prend aucune place.
	if err := e.srv.lireGros(httptest.NewRecorder(), req(`{"a":"z"}`, "2001:db8:1::1"), &v, maxJSON); err != nil || v.A != "z" {
		t.Fatalf("petit corps : %v", err)
	}
	for _, f := range rendre {
		f()
	}
	// Places rendues : la connexion relit.
	if err := lire(httptest.NewRecorder(), req(`{"a":"x"}`, "2001:db8:1::1"), &v, gros); err != nil {
		t.Fatalf("après libération : %v", err)
	}
	if n, _ := grosCorps.InUse(); n != 0 {
		t.Fatalf("places tenues après les lectures : %d", n)
	}
}

// lire refuse d'office un gros corps (erreur de programmation) : sans place prise, il passerait
// outre les bornes de grosCorps.
func TestLireGrosCorpsInterdit(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatal("lire a accepté un plafond de gros corps")
		}
	}()
	r := httptest.NewRequest("POST", "/", strings.NewReader(`{}`))
	r.Header.Set("Content-Type", "application/json")
	var v struct{}
	_ = lire(httptest.NewRecorder(), r, &v, maxJSON+1)
}

// jamaisLu : corps qui signale sa lecture.
type jamaisLu struct{ lu bool }

func (j *jamaisLu) Read([]byte) (int, error) { j.lu = true; return 0, io.EOF }

// Places prises : 503 busy, jamais 400 ; exclusion : gestion vérifiée avant toute lecture.
func TestGrosCorpsOccupe(t *testing.T) {
	e, _ := newEnvSalonCompteAvec(t, true)
	in := e.inscrire(t, remoteC, "zoe")
	k := newKeys()
	if code, corps := e.creerPour(t, k, in.session, remoteC, 4, 1); code != 201 {
		t.Fatal(code, corps)
	}
	k64, k48 := e.srv.lim.Key(netip.MustParseAddr(strings.Split(remoteC, ":")[0]))
	for range 8 { // IPv4 : le plafond du bloc
		f, err := grosCorps.Acquire(k64, k48)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(f)
	}
	for nom, r := range map[string]req{
		"coffre": {method: "PUT", path: "/api/account/vault/private", hdr: sess(in.session),
			body: mustJSON(map[string]any{"if_gen": 1, "blob": coffreB64("SHH-ACCT1", 2)})},
		"exclusion": {method: "POST", path: "/api/rooms/exclude", hdr: hdrExclure(k.gestion, newKeys()), body: []byte(`{}`)},
		"jetons": {method: "POST", path: "/api/payment/tokens", hdr: map[string]string{"X-Shh-Pass": passB64(1)},
			body: []byte(`{"requetes":["AA"]}`)},
	} {
		r.remote = remoteC
		w := e.do(r)
		if w.Code != 503 || jsonOf(t, w)["error"] != "busy" || w.Header().Get("Retry-After") == "" {
			t.Errorf("%s : %d %s", nom, w.Code, w.Body)
		}
	}
	// Gestion d'aucun salon : refusée sans lire le corps ni prendre de place.
	c := &jamaisLu{}
	r := httptest.NewRequest("POST", "/api/rooms/exclude", c)
	r.ContentLength = 100 << 10
	r.Header.Set("Content-Type", "application/json")
	for n, x := range hdrExclure(rnd(32), newKeys()) {
		r.Header.Set(n, x)
	}
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	if w.Code != 403 || c.lu {
		t.Fatalf("gestion inconnue : %d, corps lu %v", w.Code, c.lu)
	}
}

// Un bloc /48 ne tient que 8 places.
func TestGrosCorpsParBloc(t *testing.T) {
	e := newEnv(t, false, nil)
	prendre := func(i int) error {
		f, err := grosCorps.Acquire(e.srv.lim.Key(netip.MustParseAddr(fmt.Sprintf("2001:db8:7:%x::1", i))))
		if err == nil {
			t.Cleanup(f)
		}
		return err
	}
	for i := range 8 {
		if err := prendre(i); err != nil {
			t.Fatal(i, err)
		}
	}
	if prendre(8) == nil {
		t.Fatal("neuvième place du bloc accordée")
	}
}
