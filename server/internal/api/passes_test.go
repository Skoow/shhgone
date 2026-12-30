package api

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/binary"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/cloudflare/circl/blindsign/blindrsa"
	"github.com/coder/websocket"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/privacypass"
)

// passesLibres : tout laissez-passer vaut 1 000 heures.
type passesLibres struct{}

func (passesLibres) AnnoncePasses() (boites.AnnoncePasses, error) { return boites.AnnoncePasses{}, nil }
func (passesLibres) VerifierPasse([]byte) (time.Duration, error)  { return 1000 * time.Hour, nil }

type reponsePasses struct {
	Periode    int64
	Reste      int64 `json:"reste_s"`
	Cles       []string
	Signatures []string
}

func (e envCompte) passes(t testing.TB, session string, periode int64, reqs []string) reponsePasses {
	t.Helper()
	w := e.do(req{method: "POST", path: "/api/directory/passes", hdr: sess(session), body: mustJSON(map[string]any{"periode": periode, "requetes": append([]string{}, reqs...)})})
	var r reponsePasses
	if json.Unmarshal(w.Body.Bytes(), &r); w.Code != 200 || len(r.Cles) != 2 || r.Reste <= 0 || r.Reste > 3600 {
		t.Fatal(w.Code, w.Body.String())
	}
	return r
}

// demandePasses : un lot pour la clé spki, et de quoi finaliser ses signatures.
func demandePasses(t testing.TB, spki string) ([]string, func([]string) [][]byte) {
	t.Helper()
	k, _ := enc.DecodeString(spki)
	pk, err := x509.ParsePKCS1PublicKey(k[72:])
	if err != nil {
		t.Fatal(err)
	}
	c, _ := blindrsa.NewClient(blindrsa.SHA384PSSDeterministic, pk)
	kid, defi := sha256.Sum256(k), sha256.Sum256(privacypass.Defi("shhgone.test"))
	reqs, msgs, etats := make([]string, annuaire.LotPasses), make([][]byte, annuaire.LotPasses), make([]blindrsa.State, annuaire.LotPasses)
	for i := range reqs {
		msgs[i] = append(append(append([]byte{0, 2}, rnd(32)...), defi[:]...), kid[:]...)
		bl, st, err := c.Blind(rand.Reader, msgs[i])
		if err != nil {
			t.Fatal(err)
		}
		reqs[i], etats[i] = enc.EncodeToString(append([]byte{0, 2, kid[31]}, bl...)), st
	}
	return reqs, func(sigs []string) [][]byte {
		out := make([][]byte, len(sigs))
		for i, s := range sigs {
			b, _ := enc.DecodeString(s)
			f, err := c.Finalize(etats[i], b)
			if err != nil {
				t.Fatal(err)
			}
			out[i] = append(msgs[i], f...)
		}
		return out
	}
}

// D'une session ouverte à la connexion des boîtes : les clés de la session sont celles que la connexion annonce. Le
// téléphone fermé ne reçoit plus rien, et sa connexion se ferme quand son laissez-passer finit.
func TestPassesDeBoutEnBout(t *testing.T) {
	e := newEnvTout(t)
	ts := httptest.NewServer(e.h)
	t.Cleanup(ts.Close)
	url := "ws" + strings.TrimPrefix(ts.URL, "http") + "/api/boxes/ws"
	in := e.inscrire(t, remoteA, "lea")
	r := e.passes(t, in.session, 0, nil)
	if len(r.Signatures) != 0 {
		t.Fatal(r)
	}
	reqs, finir := demandePasses(t, r.Cles[0])
	r = e.passes(t, in.session, r.Periode, reqs)
	l := finir(r.Signatures)
	if len(l) != 6 {
		t.Fatal(len(l))
	}

	ouvrir := func(j []byte) *websocket.Conn {
		t.Helper()
		c, _, err := websocket.Dial(t.Context(), url, nil)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { c.CloseNow() })
		if m := lireWS(t, c); m[0] != boites.EnrBase {
			t.Fatalf("%x", m)
		}
		a := lireWS(t, c)
		k0, _ := enc.DecodeString(r.Cles[0])
		k1, _ := enc.DecodeString(r.Cles[1])
		s0, s1 := sha256.Sum256(k0), sha256.Sum256(k1)
		if len(a) != 101 || a[0] != boites.EnrPasses || int64(binary.BigEndian.Uint32(a[1:])) != r.Periode || !bytes.Equal(a[37:], append(s0[:], s1[:]...)) {
			t.Fatalf("%x", a)
		}
		ecrireWS(t, c, append([]byte{boites.DemPasse}, j...))
		return c
	}
	c := ouvrir(l[0])
	if m := lireWS(t, c); m[0] != boites.EnrPasses {
		t.Fatalf("%x", m)
	}
	if m := requeteWS(t, c, lirePointWS([16]byte{1}, rnd(32))); m[0] != boites.EnrRefus {
		t.Fatalf("%x", m)
	}
	faux := bytes.Clone(l[1])
	faux[353] ^= 1
	if _, _, err := ouvrir(faux).Read(t.Context()); websocket.CloseStatus(err) != boites.CodePasse {
		t.Fatal(err)
	}

	expect(t, e.do(req{method: "POST", path: "/api/account/signout", hdr: sess(in.session), body: []byte(`{}`)}), 200, "")
	w := e.do(req{method: "POST", path: "/api/directory/passes", hdr: sess(in.session), body: mustJSON(map[string]any{"periode": r.Periode, "requetes": append([]string{}, reqs...)})})
	if w.Code != 401 {
		t.Fatal("téléphone fermé :", w.Code, w.Body.String())
	}
	e.clk.Add(time.Hour)
	if _, _, err := ouvrirApres(t, url, l[1]).Read(t.Context()); websocket.CloseStatus(err) != boites.CodePasse {
		t.Fatal("une heure après :", err)
	}

	// Le serveur ne garde ni le jeton, ni son empreinte, ni la demande, ni le lien avec le compte.
	h := sha256.Sum256(l[0])
	req0, _ := enc.DecodeString(reqs[0])
	fs, err := filepath.Glob(filepath.Join(e.dir, "*.db*"))
	if err != nil || len(fs) < 2 {
		t.Fatal(fs, err)
	}
	for _, f := range fs {
		b, err := os.ReadFile(f)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			t.Fatal(err)
		}
		for _, x := range [][]byte{l[0][2:34], l[0][98:130], h[:], req0[3:35]} {
			if bytes.Contains(b, x) {
				t.Fatalf("%s garde un laissez-passer (%x)", filepath.Base(f), x[:4])
			}
		}
	}
}

func ouvrirApres(t *testing.T, url string, j []byte) *websocket.Conn {
	t.Helper()
	c, _, err := websocket.Dial(t.Context(), url, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.CloseNow() })
	lireWS(t, c)
	lireWS(t, c)
	ecrireWS(t, c, append([]byte{boites.DemPasse}, j...))
	return c
}

// Compte supprimé : son téléphone prévient encore ses contacts (D42-236), avec 6 lots en tout ; un téléphone
// seulement déconnecté n'en a aucun.
func TestPassesDuCompteSupprime(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	in := e.inscrire(t, remoteA, "lea")
	r := e.passes(t, in.session, 0, nil)
	reqs, _ := demandePasses(t, r.Cles[0])
	poster := func() *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/directory/passes", hdr: sess(in.session), body: mustJSON(map[string]any{"periode": r.Periode, "requetes": reqs})})
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/delete", hdr: sess(in.session), body: []byte(`{}`)}), 200, "")
	for range 6 {
		if len(e.passes(t, in.session, 0, nil).Signatures) != 0 || len(e.passes(t, in.session, r.Periode, reqs).Signatures) != 6 {
			t.Fatal("lot refusé")
		}
	}
	expect(t, poster(), 401, `{"error":"supprime"}`)
	expect(t, e.do(req{method: "POST", path: "/api/directory/tokens", hdr: sess(in.session), body: []byte(`{}`)}), 401, `{"error":"supprime"}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/signout", hdr: sess(in.session), body: []byte(`{}`)}), 200, "")
	if w := poster(); w.Code != 401 {
		t.Fatal(w.Code)
	}
}

// Lot faux : 400 ; 24 lots signés par heure, puis 429.
func TestPassesBornes(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	s := e.inscrire(t, remoteA, "lea").session
	r := e.passes(t, s, 0, nil)
	reqs, _ := demandePasses(t, r.Cles[0])
	poster := func(corps string) *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/directory/passes", hdr: sess(s), body: []byte(corps)})
	}
	for _, c := range []string{`{}`, `{"periode":0,"requetes":["!"]}`, string(mustJSON(map[string]any{"periode": r.Periode, "requetes": reqs[:5]})),
		string(mustJSON(map[string]any{"periode": r.Periode, "requetes": append(reqs[:5:5], enc.EncodeToString(rnd(259)))})),
		`{"periode":0,"requetes":["` + strings.Repeat("A", maxJSON) + `"]}`} {
		if w := poster(c); w.Code != 400 && w.Code != 413 {
			t.Fatal(c[:min(len(c), 40)], w.Code, w.Body.String())
		}
	}
	for range 24 {
		e.passes(t, s, r.Periode, reqs)
	}
	w := poster(string(mustJSON(map[string]any{"periode": r.Periode, "requetes": reqs})))
	if w.Code != 429 || w.Header().Get("Retry-After") == "" {
		t.Fatal(w.Code, w.Body.String())
	}
}

// BenchmarkRoutePasses : POST /api/directory/passes, 6 signatures (« lot ») ou les clés seules (« cles »).
func BenchmarkRoutePasses(b *testing.B) {
	e, _ := newEnvCompte(b).avecAnnuaire(b, nil)
	var ss []string // 24 lots par heure chacun
	const c = "bfghjkpt"
	for i := range 60 {
		ss = append(ss, e.inscrire(b, remoteN(i), "be"+c[i/8:i/8+1]+c[i%8:i%8+1]).session)
	}
	r := e.passes(b, ss[0], 0, nil)
	reqs, _ := demandePasses(b, r.Cles[0])
	for _, x := range []struct {
		nom  string
		reqs []string
	}{{"cles", []string{}}, {"lot", reqs}} {
		corps := mustJSON(map[string]any{"periode": r.Periode, "requetes": x.reqs})
		b.Run(x.nom, func(b *testing.B) {
			i := 0
			for b.Loop() {
				i++
				if w := e.do(req{method: "POST", path: "/api/directory/passes", remote: remoteN(i % 5000), hdr: sess(ss[i%len(ss)]), body: corps}); w.Code != 200 {
					b.Fatal(w.Code, w.Body.String())
				}
			}
		})
	}
}

// BenchmarkOuvrirWS : de l'appel à la connexion ouverte, laissez-passer présenté et accepté.
func BenchmarkOuvrirWS(b *testing.B) {
	_, _, url := wsBoites(b)
	for b.Loop() {
		c, _, err := dialBoites(b, url, nil)
		if err != nil {
			b.Fatal(err)
		}
		c.CloseNow()
	}
}
