package api

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/captcha"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/maintenance"
	"github.com/skoow/shhdrop/server/internal/token"
)

var enc = base64.RawURLEncoding

type clock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *clock) Now() time.Time      { c.mu.Lock(); defer c.mu.Unlock(); return c.t }
func (c *clock) Add(d time.Duration) { c.mu.Lock(); c.t = c.t.Add(d); c.mu.Unlock() }

type env struct {
	h   http.Handler
	srv *server
	sig *token.Signer
	clk *clock
	dir string
}

// gel : fichier de gel nom ; absent : rien n'est gelé.
func (e *env) gel(fonction string) string { return maintenance.Gels(e.dir).Fichier(fonction) }

func rnd(n int) []byte {
	b := make([]byte, n)
	rand.Read(b)
	return b
}

func htmlStatic() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write([]byte("<!doctype html><title>Shhdrop</title>"))
	})
}

func newEnv(t testing.TB, behindProxy bool, static http.Handler) *env {
	t.Helper()
	return newEnvWith(t, behindProxy, nil, static)
}

func newEnvProxies(t *testing.T, proxies []netip.Prefix) *env {
	t.Helper()
	return newEnvWith(t, true, proxies, nil)
}

func newEnvWith(t testing.TB, behindProxy bool, proxies []netip.Prefix, static http.Handler) *env {
	t.Helper()
	return newEnvFull(t, behindProxy, proxies, static, defaultTransfers())
}

func newEnvFull(t testing.TB, behindProxy bool, proxies []netip.Prefix, static http.Handler, x transfers) *env {
	t.Helper()
	// Pas t.TempDir() : sous un fuzz, son nom contient « seed#0 », et le DSN « file:… » d'une base
	// couperait le chemin au « # ».
	dir, err := os.MkdirTemp("", "shhdrop-api-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(dir) })
	c := &clock{t: time.Date(2026, 11, 4, 10, 2, 0, 0, time.UTC)}
	lim := limits.New(c.Now)
	if static == nil {
		static = htmlStatic()
	}
	sig := token.New(rnd(32), c.Now)
	srv := newServer(sig, lim, captcha.New(rnd(32), c.Now), behindProxy, proxies)
	srv.xfer = x
	e := &env{srv: srv, sig: sig, clk: c, dir: dir}
	e.h = newHandler(srv, static, Reglages{Now: c.Now, Gels: maintenance.Gels(dir)})
	return e
}

// servir : gestionnaire de e pour les services de reg, à l'horloge et au gel de e.
func (e *env) servir(reg Reglages) {
	reg.Now, reg.Gels, reg.Message = e.clk.Now, maintenance.Gels(e.dir), maintenance.NouveauMessage(filepath.Join(e.dir, maintenance.Message), e.clk.Now)
	reg.VersionMin = maintenance.NouvelleVersionMin(filepath.Join(e.dir, maintenance.VersionMin), maintenance.Version{}, e.clk.Now)
	reg.Porte = maintenance.NouvellePorte(filepath.Join(e.dir, maintenance.Ferme), e.clk.Now)
	e.h = newHandler(e.srv, htmlStatic(), reg)
}

func attendre(t testing.TB, d time.Duration, ok func() bool) {
	t.Helper()
	for fin := time.Now().Add(d); !ok(); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(fin) {
			t.Fatalf("délai de %v dépassé", d)
		}
	}
}

func geler(t testing.TB, e *env, nom string) {
	t.Helper()
	if err := os.WriteFile(e.gel(nom), nil, 0o600); err != nil {
		t.Fatal(err)
	}
}

type req struct {
	method, path string
	body         []byte
	hdr          map[string]string
	remote       string
}

func (e *env) do(r req) *httptest.ResponseRecorder {
	var body *bytes.Reader
	if r.body != nil {
		body = bytes.NewReader(r.body)
	} else {
		body = bytes.NewReader(nil)
	}
	hr := httptest.NewRequest(r.method, r.path, body)
	hr.RemoteAddr = "203.0.113.7:4444"
	if r.remote != "" {
		hr.RemoteAddr = r.remote
	}
	// Corps : application/json, comme le site (exigé des routes à corps JSON, jsonType) ; les
	// segments l'ignorent. Un en-tête donné par le test l'emporte (vide : retiré).
	if r.body != nil {
		hr.Header.Set("Content-Type", "application/json")
	}
	for k, v := range r.hdr {
		hr.Header.Set(k, v)
	}
	if hr.Header.Get("Content-Type") == "" {
		hr.Header.Del("Content-Type")
	}
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, hr)
	return w
}

func jsonOf(t testing.TB, w *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &m); err != nil {
		t.Fatalf("JSON invalide (%d): %q", w.Code, w.Body.String())
	}
	return m
}

func expect(t testing.TB, w *httptest.ResponseRecorder, code int, body string) {
	t.Helper()
	if w.Code != code || (body != "" && strings.TrimSpace(w.Body.String()) != body) {
		t.Fatalf("attendu %d %s, reçu %d %q", code, body, w.Code, w.Body.String())
	}
}

const (
	budgetBody = `{"error":"budget"}` // 403, sans délai (ROBUSTESSE-10)
	notFound   = `{"error":"not_found"}`
	badRequest = `{"error":"bad_request"}`
	healthOK   = `{"ok":true,"refus_debit":0,"refus_capacite":0}`
)

// solve trouve le nombre par force brute, comme le widget ALTCHA.
func solve(t testing.TB, ch captcha.Challenge) int64 {
	t.Helper()
	for n := int64(0); n <= ch.MaxNumber; n++ {
		h := sha256.Sum256([]byte(ch.Salt + strconv.FormatInt(n, 10)))
		if hex.EncodeToString(h[:]) == ch.Challenge {
			return n
		}
	}
	t.Fatal("défi insoluble")
	return 0
}

// captchaFor rend une solution ALTCHA et le jeton shown_at, après les 3 s minimales.
func (e *env) captchaFor(t testing.TB, remote string) (string, string) {
	t.Helper()
	w := e.do(req{method: "GET", path: "/api/captcha", remote: remote})
	expect(t, w, 200, "")
	var c struct {
		captcha.Challenge
		ShownAt string `json:"shown_at"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &c); err != nil || c.ShownAt == "" || c.Salt == "" {
		t.Fatalf("défi: %q %v", w.Body.String(), err)
	}
	n := solve(t, c.Challenge)
	p, _ := json.Marshal(map[string]any{"algorithm": c.Algorithm, "challenge": c.Challenge.Challenge,
		"number": n, "salt": c.Salt, "signature": c.Signature})
	e.clk.Add(3 * time.Second)
	return base64.StdEncoding.EncodeToString(p), c.ShownAt
}

func mustJSON(x any) []byte { b, _ := json.Marshal(x); return b }

// remoteN : adresse du client n, dans un /48 à elle (quotas de création distincts).
func remoteN(n int) string { return fmt.Sprintf("[2001:db8:%x::1]:4444", 0x100+n) }

const remoteA, remoteB, remoteC = "198.51.100.1:1", "198.51.100.2:1", "198.51.100.3:1"

func auth(tok string) map[string]string { return map[string]string{"Authorization": "Bearer " + tok} }

var wantHeaders = map[string]string{
	"Content-Security-Policy": "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; " +
		"img-src 'self' blob:; media-src 'self' blob:; connect-src 'self' blob:; worker-src blob:; frame-src 'none'; " +
		"object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types svelte-trusted-html shhdrop",
	"Referrer-Policy":              "no-referrer",
	"X-Content-Type-Options":       "nosniff",
	"Permissions-Policy":           "microphone=(), camera=(), publickey-credentials-create=(self), publickey-credentials-get=(self), geolocation=(), display-capture=(), clipboard-read=(), usb=(), serial=(), hid=(), payment=(), gyroscope=(), accelerometer=(), magnetometer=(), midi=(), xr-spatial-tracking=()",
	"Cross-Origin-Opener-Policy":   "same-origin",
	"Cross-Origin-Resource-Policy": "same-origin",
	"Strict-Transport-Security":    "max-age=63072000; includeSubDomains; preload",
	"Cache-Control":                "no-store",
}

func checkHeaders(t *testing.T, name string, w *httptest.ResponseRecorder) {
	t.Helper()
	for k, want := range wantHeaders {
		if got := w.Header().Values(k); len(got) != 1 || got[0] != want {
			t.Errorf("%s : %s = %q, attendu %q", name, k, got, want)
		}
	}
}

func TestSecurityHeaders(t *testing.T) {
	e := newEnv(t, false, nil)
	w := e.do(req{method: "GET", path: "/"})
	expect(t, w, 200, "")
	checkHeaders(t, "/", w)
	w = e.do(req{method: "GET", path: "/api/captcha"})
	expect(t, w, 200, "")
	checkHeaders(t, "/api/captcha", w)
	if ct := w.Header().Get("Content-Type"); ct != "application/json" {
		t.Errorf("Content-Type = %q", ct)
	}
	w = e.do(req{method: "GET", path: "/api/nope"})
	expect(t, w, 404, notFound)
	checkHeaders(t, "404", w)
}

func TestPanicRecovered(t *testing.T) {
	e := newEnv(t, false, http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		panic("secret détail 1.2.3.4")
	}))
	w := e.do(req{method: "GET", path: "/"})
	expect(t, w, 500, `{"error":"internal"}`)
	checkHeaders(t, "panic", w)
}

// Limite générale des requêtes (décision du propriétaire du 7 décembre : 6 000 par minute pour
// une adresse IPv4) : 429 avec son propre code, {"error":"rate"}, et Retry-After.
func TestRateLimit(t *testing.T) {
	e := newEnv(t, false, nil)
	for i := 0; i < limits.RequestsPer48Min; i++ {
		expect(t, e.do(req{method: "GET", path: "/api/nope"}), 404, notFound)
	}
	w := e.do(req{method: "GET", path: "/api/captcha"})
	expect(t, w, 429, `{"error":"rate","retry_after_s":60}`)
	if w.Header().Get("Retry-After") != "60" {
		t.Fatal("Retry-After", w.Header().Get("Retry-After"))
	}
	checkHeaders(t, "429", w)
	expect(t, e.do(req{method: "GET", path: "/"}), 200, "")                                      // le site a son propre compteur
	expect(t, e.do(req{method: "GET", path: "/api/captcha", remote: "198.51.100.1:1"}), 200, "") // autre connexion
	e.clk.Add(time.Minute)
	expect(t, e.do(req{method: "GET", path: "/api/captcha"}), 200, "")
}

// Pages et fichiers du site (hors /api) : compteur à part (limits.AllowPage), 429 rate au-delà ;
// l'API et une autre adresse ne sont pas touchées ; le refus est compté (refus_debit).
func TestPagesLimitees(t *testing.T) {
	e := newEnv(t, false, nil)
	const a = "[2001:db8:5::1]:1"
	for i := range limits.PagesPerMin {
		if w := e.do(req{method: "GET", path: "/", remote: a}); w.Code != 200 {
			t.Fatal(i, w.Code)
		}
	}
	w := e.do(req{method: "GET", path: "/assets/app.js", remote: a})
	expect(t, w, 429, `{"error":"rate","retry_after_s":60}`)
	if w.Header().Get("Retry-After") != "60" {
		t.Fatal("Retry-After", w.Header().Get("Retry-After"))
	}
	checkHeaders(t, "429", w)
	expect(t, e.do(req{method: "GET", path: "/api/nope", remote: a}), 404, notFound)
	expect(t, e.do(req{method: "GET", path: "/", remote: "[2001:db8:6::1]:1"}), 200, "")
	if n := e.srv.usage.Snapshot().RefusDebit; n != 1 {
		t.Fatal("refus comptés :", n)
	}
	e.clk.Add(time.Minute)
	expect(t, e.do(req{method: "GET", path: "/", remote: a}), 200, "")
}

func TestBehindProxy(t *testing.T) {
	e := newEnv(t, true, nil)
	expect(t, e.do(req{method: "GET", path: "/api/captcha", remote: "127.0.0.1:5000"}), 500, `{"error":"internal"}`)
	expect(t, e.do(req{method: "GET", path: "/api/captcha", remote: "127.0.0.1:5000",
		hdr: map[string]string{"X-Shh-Client-IP": "pas-une-ip"}}), 500, `{"error":"internal"}`)
	expect(t, e.do(req{method: "GET", path: "/api/captcha", remote: "127.0.0.1:5000",
		hdr: map[string]string{"X-Shh-Client-IP": "198.51.100.4"}}), 200, "")
	// Pair distant (Caddy contourné) : refusé, avec ou sans en-tête.
	expect(t, e.do(req{method: "GET", path: "/api/captcha", remote: "198.51.100.9:443"}), 500, `{"error":"internal"}`)
	expect(t, e.do(req{method: "GET", path: "/api/captcha", remote: "198.51.100.9:443",
		hdr: map[string]string{"X-Shh-Client-IP": "198.51.100.4"}}), 500, `{"error":"internal"}`)
	// Chaque client derrière le proxy a sa propre limite.
	for i := 0; i < limits.RequestsPer48Min; i++ {
		e.do(req{method: "GET", path: "/api/nope", remote: "127.0.0.1:5000",
			hdr: map[string]string{"X-Shh-Client-IP": "198.51.100.5"}})
	}
	expect(t, e.do(req{method: "GET", path: "/api/captcha", remote: "127.0.0.1:5000",
		hdr: map[string]string{"X-Shh-Client-IP": "198.51.100.5"}}), 429, "")
	expect(t, e.do(req{method: "GET", path: "/api/captcha", remote: "127.0.0.1:5000",
		hdr: map[string]string{"X-Shh-Client-IP": "198.51.100.6"}}), 200, "")

	plain := newEnv(t, false, nil)
	expect(t, plain.do(req{method: "GET", path: "/api/captcha", remote: "127.0.0.1:5000"}), 200, "")
}

// Derrière le proxy, seul un pair de SHH_TRUSTED_PROXY (ou local) est servi.
func TestBehindTrustedProxy(t *testing.T) {
	e := newEnvProxies(t, []netip.Prefix{netip.MustParsePrefix("172.18.0.0/16")})
	hdr := map[string]string{"X-Shh-Client-IP": "198.51.100.4"}
	expect(t, e.do(req{method: "GET", path: "/api/captcha", remote: "172.18.0.2:5000", hdr: hdr}), 200, "")
	expect(t, e.do(req{method: "GET", path: "/api/captcha", remote: "127.0.0.1:5000", hdr: hdr}), 200, "")
	expect(t, e.do(req{method: "GET", path: "/api/captcha", remote: "172.19.0.2:5000", hdr: hdr}), 500, `{"error":"internal"}`)
	expect(t, e.do(req{method: "GET", path: "/api/captcha", remote: "172.18.0.2:5000"}), 500, `{"error":"internal"}`)
}

// /API/x ou /Api : la 404 uniforme de /api/…, jamais une page du site.
func TestAPIPrefixCaseInsensitive404(t *testing.T) {
	e := newEnv(t, false, nil)
	want := e.do(req{method: "GET", path: "/api/inconnu"})
	expect(t, want, 404, notFound)
	for _, p := range []string{"/API/x", "/Api", "/aPi/", "/API/account", "/Api/captcha", "/api", "/API"} {
		got := e.do(req{method: "GET", path: p})
		expect(t, got, 404, notFound)
		if got.Header().Get("Content-Type") != want.Header().Get("Content-Type") {
			t.Fatalf("%s : réponse différente de /api/… : %q", p, got.Body.String())
		}
	}
	expect(t, e.do(req{method: "GET", path: "/apiary"}), 200, "") // servi par le site
}

// Secrets : base64url sans bourrage, longueur exacte, une seule écriture possible.
func FuzzSecret(f *testing.F) {
	for _, s := range []string{"", "AAAA", "AAAAAAAAAAAAAAAAAAAAAA", "AAAAAAAAAAAAAAAAAAAAAB", "AAAAAAAAAAAAAAAAAAAA\r\n",
		"AAAAAAAAAAAAAAAAAAAAAA==", "+/AAAAAAAAAAAAAAAAAAAA", "__________________________________________8"} {
		for _, n := range []int{16, 32, 48} {
			f.Add(s, n)
		}
	}
	f.Fuzz(func(t *testing.T, s string, n int) {
		if n < 0 || n > 1<<16 {
			return
		}
		b, err := secret(s, n)
		if err != nil {
			return
		}
		if len(b) != n {
			t.Fatalf("%d octets pour n = %d", len(b), n)
		}
		if got := enc.EncodeToString(b); got != s {
			t.Fatalf("forme non canonique acceptée : %q (réencodé %q)", s, got)
		}
	})
}

// En-tête secret : présent une seule fois, 32 octets, forme exacte.
func TestSecretsFormat(t *testing.T) {
	s := rnd(32)
	bon := enc.EncodeToString(s)
	lire := func(vs ...string) ([]byte, error) {
		r := httptest.NewRequest("GET", "/", nil)
		r.Header["X-Shh-Session"] = vs
		return headerSecret(r, "X-Shh-Session")
	}
	if b, err := lire(bon); err != nil || string(b) != string(s) {
		t.Fatal(err)
	}
	for _, vs := range [][]string{nil, {""}, {"abc"}, {base64.URLEncoding.EncodeToString(s)}, {enc.EncodeToString(s[:31])},
		{bon, bon}, {bon[:20] + "\n" + bon[20:]}, {bon[:20] + "\r" + bon[21:]}, {bon + "\n"}} {
		if _, err := lire(vs...); err == nil {
			t.Errorf("accepté : %q", vs)
		}
	}
}

func TestHealthz(t *testing.T) {
	for _, proxy := range []bool{false, true} {
		e := newEnv(t, proxy, nil)
		for i := 0; i < limits.RequestsPerMin+5; i++ { // non limité
			w := e.do(req{method: "GET", path: "/healthz", remote: "127.0.0.1:9"})
			expect(t, w, 200, healthOK)
			checkHeaders(t, "healthz", w)
		}
		expect(t, e.do(req{method: "GET", path: "/healthz", remote: "[::1]:9"}), 200, healthOK)
		expect(t, e.do(req{method: "GET", path: "/healthz", remote: "198.51.100.1:9"}), 404, notFound)
		// Relayé par Caddy (en-tête posé) : refusé même si le pair est local.
		expect(t, e.do(req{method: "GET", path: "/healthz", remote: "127.0.0.1:9",
			hdr: map[string]string{"X-Shh-Client-IP": "198.51.100.1"}}), 404, notFound)
	}
}

// refus_debit de /healthz (lu par deploy/alerte.sh) : requêtes refusées par une limite par adresse,
// HTTP (429 rate) ou demandes du WebSocket des boîtes ; un entier, sans adresse.
func TestHealthzRefus(t *testing.T) {
	e := newEnv(t, false, nil)
	for range limits.RequestsPerMin {
		e.do(req{method: "GET", path: "/api/nope", remote: "[2001:db8::1]:9"})
	}
	for range 3 {
		if w := e.do(req{method: "GET", path: "/api/nope", remote: "[2001:db8::1]:9"}); w.Code != 429 {
			t.Fatal(w.Code)
		}
	}
	w := e.do(req{method: "GET", path: "/healthz", remote: "127.0.0.1:9"})
	if !strings.Contains(w.Body.String(), `"refus_debit":3,"refus_capacite":0}`) {
		t.Fatal(w.Body.String())
	}
}

func TestPanicAfterWriteAborts(t *testing.T) {
	for name, h := range map[string]http.HandlerFunc{
		"après écriture": func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(200)
			w.Write([]byte("partiel"))
			panic("boum")
		},
		"ErrAbortHandler": func(http.ResponseWriter, *http.Request) { panic(http.ErrAbortHandler) },
	} {
		e := newEnv(t, false, h)
		w := httptest.NewRecorder()
		func() {
			defer func() {
				if v := recover(); v != http.ErrAbortHandler {
					t.Fatalf("%s : panic %v, attendu ErrAbortHandler", name, v)
				}
			}()
			e.h.ServeHTTP(w, httptest.NewRequest("GET", "/", nil))
		}()
		if strings.Contains(w.Body.String(), "internal") {
			t.Fatalf("%s : corps ajouté %q", name, w.Body.String())
		}
	}
}
