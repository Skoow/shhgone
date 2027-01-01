package adminui

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Comptes : tableau de bord (conception du compte §21.14) :
// bannissements, comptes. Jamais une adresse, une empreinte, un h, un pseudo ni une IP dans une
// réponse.

const pseudoTape = "Lea-Dupont.4821"

// bancComptes : banc avec les crochets des comptes, et ce qu'ils ont reçu.
type bancComptes struct {
	*banc
	recus     [][]byte // tampons reçus (pseudo) : effacés après la réponse
	bannis    []string
	errBannir error
	errBan    error
	avant     compte.BanVue
}

func nouveauBancComptes(avecComptes bool) *bancComptes {
	b := &bancComptes{banc: &banc{}}
	vue := compte.BanVue{ID: "B-0000-0000-00000", Debut: "2026-11-14", Motif: 6}
	c := Config{
		TokenHash: sha256.Sum256([]byte(jeton)),
		Peers:     []netip.Prefix{netip.MustParsePrefix("172.30.53.1/32")},
		State:     func() (State, error) { b.etats++; return State{}, nil },
		Geler:     func(f string) error { b.gels = append(b.gels, f); return nil },
		Retirer:   func(f string) error { b.degels = append(b.degels, f); return nil },
	}
	if avecComptes {
		c.Comptes = &Comptes{
			Agregats: func() (compte.AgregatsComptes, error) {
				b.etats++
				return compte.AgregatsComptes{Comptes: 3}, nil
			},
			Liste: func(page int) ([]compte.BanVue, int, error) {
				b.bannis = append(b.bannis, "liste "+itoa(page))
				return []compte.BanVue{vue}, 1, b.errBan
			},
			Trouver: func(id string) (compte.BanVue, error) {
				b.bannis = append(b.bannis, "trouver "+id)
				return vue, b.errBan
			},
			Lever: func(id string) (compte.BanVue, error) {
				b.bannis = append(b.bannis, "lever "+id)
				return b.avant, b.errBan
			},
			Bannir: func(pseudo []byte, motif uint8) (compte.BanVue, error) {
				b.recus = append(b.recus, pseudo)
				b.bannis = append(b.bannis, "bannir "+string(pseudo)+" "+itoa(int(motif)))
				return vue, b.errBannir
			},
		}
	}
	b.h = New(c)
	return b
}

func itoa(n int) string { return strconv.Itoa(n) }

func (b *bancComptes) post(path, corps string) (int, string) {
	w := b.faire(req{method: "POST", path: path, corps: corps, hdr: [][2]string{bon()}})
	return w.Code, w.Body.String()
}

func (b *bancComptes) get(path string) (int, string) {
	w := b.faire(req{method: "GET", path: path, hdr: [][2]string{bon()}})
	return w.Code, w.Body.String()
}

// Les routes des comptes suivent les règles de toutes les autres : sans jeton, avec un paramètre
// d'URL, ou comptes désactivés (SHH_COMPTES=0) : le refus uniforme, aucun crochet appelé.
func TestRefusUniformeLot7(t *testing.T) {
	routes := [][2]string{{"POST", "/api/banned"}, {"POST", "/api/banned/action"}, {"POST", "/api/ban"}}
	b := nouveauBancComptes(true)
	ref := b.faire(req{method: "GET", path: "/api/nimporte"})
	pareil := func(nom string, q req, bb *bancComptes) {
		w := bb.faire(q)
		if w.Code != ref.Code || !bytes.Equal(w.Body.Bytes(), ref.Body.Bytes()) {
			t.Errorf("%s : %d %s", nom, w.Code, w.Body.String())
		}
	}
	for _, r := range routes {
		pareil(r[1]+" sans jeton", req{method: r[0], path: r[1], corps: `{}`}, b)
		pareil(r[1]+" jeton faux", req{method: r[0], path: r[1], corps: `{}`,
			hdr: [][2]string{{"Authorization", "Bearer " + strings.Repeat("f", 64)}}}, b)
		pareil(r[1]+" paramètre", req{method: r[0], path: r[1] + "?filtre=actifs&pseudo=" + pseudoTape, corps: `{}`,
			hdr: [][2]string{bon()}}, b)
		autre := "POST"
		if r[0] == "POST" {
			autre = "GET"
		}
		pareil(r[1]+" méthode", req{method: autre, path: r[1], hdr: [][2]string{bon()}}, b)
	}
	if b.etats != 0 || len(b.bannis) != 0 {
		t.Fatalf("crochet appelé : %d %v", b.etats, b.bannis)
	}
	sans := nouveauBancComptes(false)
	for _, r := range routes {
		pareil(r[1]+" sans comptes", req{method: r[0], path: r[1], corps: `{}`, hdr: [][2]string{bon()}}, sans)
	}
}

// Bannissements définitifs (D42-60) : liste (page dans le corps : aucun paramètre d'URL n'est
// accepté), levée (seule action ; l'état d'avant est rendu), bannissement par pseudo exact, sans signalement
// ni autre pièce. Le pseudo n'est jamais repris, et son tampon est effacé après la réponse.
func TestRoutesBannissements(t *testing.T) {
	b := nouveauBancComptes(true)
	code, corps := b.post("/api/banned", `{"page":2}`)
	if code != 200 || corps != `{"bannis":[{"id":"B-0000-0000-00000","debut":"2026-11-14","motif":6}],"total":1,"page":2,"par_page":50}` {
		t.Fatal(code, corps)
	}
	code, corps = b.post("/api/banned", `{"id":"B-1"}`)
	if code != 200 || corps != `{"bannis":[{"id":"B-0000-0000-00000","debut":"2026-11-14","motif":6}],"total":1,"page":0,"par_page":50}` {
		t.Fatal(code, corps)
	}
	b.avant = compte.BanVue{ID: "B-1", Debut: "2026-11-14", Motif: 3}
	code, corps = b.post("/api/banned/action", `{"id":"B-1","action":"lever"}`)
	if code != 200 || corps != `{"avant":{"id":"B-1","debut":"2026-11-14","motif":3}}` {
		t.Fatal(code, corps)
	}
	code, corps = b.post("/api/ban", `{"pseudo":"`+pseudoTape+`","motif":4}`)
	if code != 200 || corps != `{"ban":{"id":"B-0000-0000-00000","debut":"2026-11-14","motif":6}}` {
		t.Fatal(code, corps)
	}
	want := []string{"liste 2", "trouver B-1", "lever B-1", "bannir " + pseudoTape + " 4"}
	if strings.Join(b.bannis, ";") != strings.Join(want, ";") {
		t.Fatalf("%q", b.bannis)
	}
	for i, r := range b.recus {
		if !bytes.Equal(r, make([]byte, len(r))) {
			t.Errorf("tampon %d non effacé : %q", i, r)
		}
	}
	n := len(b.bannis)
	for _, c := range []struct{ path, corps, body string }{
		{"/api/ban", `{"lien":"x","pseudo":"x","motif":1}`, `{"error":"bad_request"}`},
		{"/api/ban", `{"lien":"https://shhgone.com/#x","motif":1}`, `{"error":"bad_request"}`},
		{"/api/ban", `{"motif":1}`, `{"error":"bad_request"}`},
		{"/api/ban", `{"pseudo":"a\u0040b","motif":1}`, `{"error":"bad_request"}`},
		{"/api/ban", `{"pseudo":"x","motif":1,"x":1}`, `{"error":"bad_request"}`},
		{"/api/ban", `{"pseudo":12,"motif":1}`, `{"error":"bad_request"}`},
		{"/api/ban", `{"pseudo":"x","duree_jours":30,"motif":1}`, `{"error":"bad_request"}`},
		{"/api/ban", `{"pseudo":"x","motif":11}`, `{"error":"bad_request"}`},
		{"/api/banned", `{"page":"1"}`, `{"error":"bad_request"}`},
		{"/api/banned", `{"filtre":"actifs","page":1}`, `{"error":"bad_request"}`},
		{"/api/banned/action", `{"id":"B-1","action":"suspendre"}`, `{"error":"bad_request"}`},
		{"/api/banned/action", `{"id":"B-1","action":"lever","jusqu":"2030-01-01"}`, `{"error":"bad_request"}`},
		{"/api/ban", `{"pseudo":"` + strings.Repeat("a", 9000) + `","motif":1}`, `{"error":"bad_request"}`},
	} {
		if code, corps := b.post(c.path, c.corps); code != 400 || corps != c.body {
			t.Errorf("%s %.60s : %d %s", c.path, c.corps, code, corps)
		}
	}
	if len(b.bannis) != n {
		t.Fatal("crochet appelé pour une demande mal formée :", b.bannis[n:])
	}
	for _, c := range []struct {
		err  error
		code int
		body string
	}{
		{compte.ErrRequete, 400, `{"error":"bad_request"}`},
		{compte.ErrEtape, 200, `{"introuvable":true}`},
		{compte.ErrLimit{Retry: time.Minute}, 429, `{"error":"limit"}`},
		{errors.New("base /data/comptes.db IDSECRET"), 500, `{"error":"internal"}`},
	} {
		b.errBannir = c.err
		if code, corps := b.post("/api/ban", `{"pseudo":"x","motif":1}`); code != c.code || corps != c.body {
			t.Errorf("%v : %d %s", c.err, code, corps)
		}
	}
	if code, corps := b.get("/api/state"); code != 200 || !strings.Contains(corps, `"comptes":3`) || strings.Contains(corps, `"courriel"`) ||
		!strings.Contains(corps, `"passkeys":0`) {
		t.Fatal(code, corps)
	}
}

// Toutes les réponses des comptes et la page : jamais le pseudo tapé. La seule recherche est celle des signalements (D42-208).
func TestPageSansIdentite(t *testing.T) {
	b := nouveauBancComptes(true)
	var tout strings.Builder
	for _, q := range [][3]string{{"GET", "/api/state", ""}, {"POST", "/api/banned", `{}`},
		{"POST", "/api/ban", `{"pseudo":"` + pseudoTape + `","motif":1}`},
		{"GET", "/", ""}, {"GET", "/admin.js", ""}, {"GET", "/admin.css", ""}} {
		w := b.faire(req{method: q[0], path: q[1], corps: q[2], hdr: [][2]string{bon()}})
		if w.Code != http.StatusOK {
			t.Fatalf("%s : %d %s", q[1], w.Code, w.Body.String())
		}
		tout.WriteString(w.Body.String())
	}
	s := strings.ToLower(tout.String())
	for _, interdit := range []string{"dupont", "4821", "e_canon",
		"p_empreinte", "pseudo\":", "\"h\":", "cred_id", "chercher un compte", "recherche par adresse", "bannir par adresse",
		"adresse e-mail", "e-mails envoyés", "totp", "double auth"} {
		if strings.Contains(s, interdit) {
			t.Errorf("réponse ou page contient %q", interdit)
		}
	}
}

// Le panneau ne tutoie pas (D42-273).
func TestPageSansTu(t *testing.T) {
	b := nouveauBanc()
	tu := regexp.MustCompile(`(?i)[^\n]*(?:^|[^\p{L}])(?:tu|ton|ta|tes|toi|t’\p{L}+)(?:[^\p{L}][^\n]*|\n)`)
	for _, f := range []string{"/", "/admin.js"} {
		for _, l := range tu.FindAllString(b.faire(req{method: "GET", path: f}).Body.String(), -1) {
			t.Error(f, strings.TrimSpace(l))
		}
	}
}

// corpsVu : corps d'une requête qui retient les tampons où le serveur l'a lu.
type corpsVu struct {
	io.Reader
	tampons [][]byte
}

func (c *corpsVu) Read(p []byte) (int, error) {
	c.tampons = append(c.tampons, p)
	return c.Reader.Read(p)
}

// Le tampon du corps (pseudo) est effacé après la réponse.
func TestBannirEffaceLeCorps(t *testing.T) {
	b := nouveauBancComptes(true)
	corps := &corpsVu{Reader: strings.NewReader(`{"pseudo":"` + pseudoTape + `","motif":4}`)}
	r := httptest.NewRequest("POST", "/api/ban", corps)
	r.RemoteAddr, r.Host = "127.0.0.1:40000", "localhost:9191"
	r.Header.Set("Authorization", bon()[1])
	w := httptest.NewRecorder()
	b.h.ServeHTTP(w, r)
	if w.Code != 200 || len(corps.tampons) == 0 {
		t.Fatal(w.Code, w.Body.String())
	}
	for _, p := range corps.tampons {
		if bytes.Contains(p, []byte(pseudoTape)) {
			t.Fatal("corps non effacé")
		}
	}
}
