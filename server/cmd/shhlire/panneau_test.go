package main

import (
	"bytes"
	"context"
	"crypto/hpke"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"image"
	"image/jpeg"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"strings"
	"sync"
	"testing"

	"github.com/skoow/shhdrop/server/internal/adminui"
	"github.com/skoow/shhdrop/server/internal/lecture"
)

var secret = strings.Repeat("0123456789a", 4)[:43]

// bancP : le panneau devant un serveur tenu par l'essai, qui note tout ce qu'il reçoit.
type bancP struct {
	p   *panneau
	mu  sync.Mutex
	vu  bytes.Buffer // demandes entières, telles qu'elles arrivent
	rep func(w http.ResponseWriter, r *http.Request)
}

func banc(t *testing.T) *bancP {
	b := &bancP{}
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		corps, _ := io.ReadAll(r.Body)
		b.mu.Lock()
		r.Body = io.NopCloser(bytes.NewReader(corps))
		r.Write(&b.vu)
		b.mu.Unlock()
		b.rep(w, r)
	}))
	t.Cleanup(s.Close)
	b.rep = func(w http.ResponseWriter, _ *http.Request) { ecrire(w, 200, []byte(`{"ok":true}`)) }
	b.p = nouveauPanneau(portPanneau, func(ctx context.Context) (net.Conn, error) {
		return new(net.Dialer).DialContext(ctx, "tcp", s.Listener.Addr().String())
	})
	return b
}

func (b *bancP) recu() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.vu.String()
}

// faire : une demande de la page ; en-têtes en plus ou, vides, retirés.
func (b *bancP) faire(methode, chemin, corps string, entetes ...string) *http.Response {
	r := httptest.NewRequest(methode, chemin, strings.NewReader(corps))
	r.Host = adminui.Local
	r.Header.Set("Sec-Fetch-Site", "same-origin")
	if methode != http.MethodGet {
		r.Header.Set("Origin", "http://"+adminui.Local)
	}
	r.Header.Set("Cookie", nomCookie+"="+secret)
	for i := 0; i < len(entetes); i += 2 {
		if entetes[i] == "Host" {
			r.Host = entetes[i+1]
		} else if r.Header.Set(entetes[i], entetes[i+1]); entetes[i+1] == "" {
			r.Header.Del(entetes[i])
		}
	}
	w := httptest.NewRecorder()
	b.p.ServeHTTP(w, r)
	return w.Result()
}

func corpsDe(r *http.Response) string {
	b, _ := io.ReadAll(r.Body)
	return string(b)
}

// Autre site, autre nom, autre programme du navigateur : rien n'est servi, et rien ne part au serveur.
func TestAutrePage(t *testing.T) {
	b := banc(t)
	if portPanneau != 9191 || b.p.hote != adminui.Local {
		t.Fatal("les liens ne mènent pas ici")
	}
	for nom, e := range map[string][]string{
		"autre origine": {"Origin", "https://exemple.fr"}, "origine nulle": {"Origin", "null"}, "autre port": {"Origin", "http://127.0.0.1:8080"},
		"autre site": {"Sec-Fetch-Site", "cross-site"}, "même site": {"Sec-Fetch-Site", "same-site"},
		"autre nom": {"Host", "exemple.fr:9191"}, "localhost": {"Host", "localhost:9191"}, "sans port": {"Host", "127.0.0.1"},
	} {
		for _, q := range [][2]string{{"POST", "/api/close"}, {"GET", "/api/state"}, {"POST", "/lire"}, {"POST", "/entrer"}, {"POST", "/sortir"}, {"GET", "/"}, {"GET", "/vu/x"}} {
			if r := b.faire(q[0], q[1], "{}", e...); r.StatusCode != 404 || len(r.Cookies()) > 0 {
				t.Error(nom, q, r.StatusCode)
			}
		}
	}
	if r := b.faire("POST", "/api/close", "{}", "Origin", ""); r.StatusCode != 404 {
		t.Error("sans origine", r.StatusCode)
	}
	for _, c := range []string{"/api/session", "/api/session/fin", "/api/limited/texts", "/api/limited/photo", "/api/moments/file", "/api/destroy", "/api/state?x=1", "//exemple.fr/", "/../etc/passwd"} {
		if r := b.faire("POST", c, ""); r.StatusCode != 404 {
			t.Error(c, r.StatusCode)
		}
	}
	if s := b.recu(); s != "" {
		t.Error("parti au serveur :", s)
	}
}

// Le lien devient un cookie que la page ne lit pas ; la session part au serveur, jamais le cookie ni les en-têtes du navigateur.
func TestEntrer(t *testing.T) {
	b := banc(t)
	b.rep = func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Set-Cookie", "vole=1")
		ecrire(w, 200, []byte(`{"session":"`+strings.Repeat("s", 43)+`","fin":9999999999}`))
	}
	r := b.faire("POST", "/entrer", strings.Repeat("l", 43))
	c := r.Cookies()
	if r.StatusCode != 200 || len(c) != 1 || c[0].Value != strings.Repeat("s", 43) || !c[0].HttpOnly || c[0].SameSite != http.SameSiteStrictMode ||
		c[0].MaxAge != 31*86400 || strings.Contains(corpsDe(r), "sss") {
		t.Fatal(r.StatusCode, c)
	}
	for _, l := range []string{"", "court", strings.Repeat("l", 44), strings.Repeat("l", 42) + "\n"} {
		if r := b.faire("POST", "/entrer", l); r.StatusCode != 404 {
			t.Error(l, r.StatusCode)
		}
	}
	b.rep = func(w http.ResponseWriter, _ *http.Request) { ecrire(w, 404, nil) }
	if r := b.faire("POST", "/entrer", strings.Repeat("l", 43)); r.StatusCode != 404 || len(r.Cookies()) > 0 {
		t.Error("refusé", r.StatusCode)
	}
	b.faire("GET", "/api/state", "", "Accept-Language", "fr-temoin", "User-Agent", "temoin")
	s := b.recu()
	if strings.Count(s, "Bearer "+secret+"\r\n") != 1 || strings.Contains(s, "Cookie") || strings.Contains(s, "temoin") {
		t.Error(s)
	}
	if r := b.faire("POST", "/sortir", ""); len(r.Cookies()) != 1 || r.Cookies()[0].MaxAge >= 0 || !strings.Contains(b.recu(), "POST /api/session/fin") {
		t.Error("sortir", r.Cookies())
	}
}

// Serveur pris par un pirate : ni page, ni script, ni cookie, ni redirection ne passent ; que du JSON, borné.
func TestServeurHostile(t *testing.T) {
	b := banc(t)
	b.rep = func(w http.ResponseWriter, _ *http.Request) {
		h := w.Header()
		h.Set("Content-Type", "text/html")
		h.Set("Set-Cookie", nomCookie+"=x")
		h.Set("Location", "https://exemple.fr")
		h.Set("Access-Control-Allow-Origin", "*")
		h.Set("Content-Security-Policy", "")
		h.Set("Clear-Site-Data", "*")
		w.WriteHeader(302)
		io.WriteString(w, "<script>1</script>")
	}
	r := b.faire("GET", "/api/state", "")
	if h := r.Header; r.StatusCode != 302 || h.Get("Content-Type") != "application/json" || h.Get("Location") != "" || h.Get("Set-Cookie") != "" ||
		h.Get("Access-Control-Allow-Origin") != "" || h.Get("Content-Security-Policy") != csp || h.Get("X-Content-Type-Options") != "nosniff" || h.Get("Clear-Site-Data") != "" {
		t.Error(r.StatusCode, h)
	}
	b.rep = func(w http.ResponseWriter, _ *http.Request) { io.CopyN(w, rienQueDesZeros{}, reponseMax+1) }
	if r := b.faire("GET", "/api/state", ""); r.StatusCode != 502 {
		t.Error("sans fin", r.StatusCode)
	}
	for _, faux := range []string{"{", "[]", `{"version":9}`, `{"version":1,"textes":[{"motif":9,"scelle":"AAAA","recues":255}]}`} {
		b.rep = func(w http.ResponseWriter, _ *http.Request) { ecrire(w, 200, []byte(faux)) }
		if r := b.faire("POST", "/lire", `{"n":1,"cle":"`+lecture.Ecrire([32]byte{1})+`"}`); strings.Contains(corpsDe(r), "/vu/") {
			t.Error(faux)
		}
	}
	// Les pages viennent de ce programme, sous la même protection.
	r = b.faire("GET", "/", "", "Sec-Fetch-Site", "none", "Cookie", "")
	if s := corpsDe(r); r.StatusCode != 200 || !strings.Contains(s, "Poste de pilotage") || r.Header.Get("Content-Security-Policy") != csp || r.Header.Get("X-Frame-Options") != "DENY" {
		t.Error("page", r.StatusCode)
	}
	if strings.Contains(csp, "unsafe") || strings.Contains(csp, "*") || strings.Contains(csp, "data:") || strings.Contains(csp, "blob:") {
		t.Error(csp)
	}
}

type rienQueDesZeros struct{}

func (rienQueDesZeros) Read(p []byte) (int, error) { clear(p); return len(p), nil }

func vecteurs(t *testing.T, nom string) func(string) []byte {
	var v map[string]any
	b, err := os.ReadFile("../../../engine/vectors/" + nom)
	if err != nil || json.Unmarshal(b, &v) != nil {
		t.Fatal(err)
	}
	return func(champ string) []byte { x, _ := hex.DecodeString(v[champ].(string)); return x }
}

// Les textes s'ouvrent ici : la clé de lecture ne part jamais, et la réponse dit ce qui ne colle pas.
func TestCleJamaisEnvoyee(t *testing.T) {
	b, o := banc(t), vecteurs(t, "texte-scelle-v1.json")
	d := lecture.Dossier{Version: lecture.VersionDossier, IK: o("ik"), Restent: 3, Textes: []lecture.Texte{
		{Scelle: o("contestation")}, {Motif: 2, Jour: 20820, Scelle: o("signalement"), Photos: make([]byte, 16), Recues: 1}}}
	b.rep = func(w http.ResponseWriter, _ *http.Request) { j, _ := json.Marshal(d); ecrire(w, 200, j) }
	bonne, autre := lecture.Ecrire([32]byte(o("graine"))), lecture.Ecrire([32]byte{1})
	lire := func(cle, ancienne string) (f lectureFaite, code int) {
		j, _ := json.Marshal(map[string]any{"n": 7, "cle": cle, "ancienne": ancienne})
		r := b.faire("POST", "/lire", string(j))
		json.NewDecoder(r.Body).Decode(&f)
		return f, r.StatusCode
	}
	f, code := lire(" "+bonne+"\n", "")
	if code != 200 || f.Restent != 3 || len(f.Textes) != 2 || f.Textes[0].Illisible || f.Textes[1].Illisible || f.Textes[1].Ecart ||
		!strings.HasPrefix(f.Textes[1].Texte, "Il me menace.\nTous les soirs") || f.Textes[1].Jour != 20820 {
		t.Fatalf("%d %+v", code, f)
	}
	if f, _ := lire(autre, bonne); f.Textes[0].Illisible || f.Textes[1].Illisible {
		t.Error("ancienne clé")
	}
	for _, c := range []string{autre, ""} {
		if f, _ := lire(c, ""); !f.Textes[0].Illisible || !f.Textes[1].Illisible {
			t.Error("sans la bonne clé")
		}
	}
	if _, code := lire("fausse", ""); code != 400 {
		t.Error("mal recopiée", code)
	}
	d.Textes[1].Motif = 5
	if f, _ := lire(bonne, ""); !f.Textes[1].Ecart || f.Textes[0].Ecart {
		t.Error("autre motif")
	}
	s := b.recu()
	if !strings.Contains(s, `{"n":7}`) || strings.Contains(s, bonne) || strings.Contains(s, autre) || strings.Contains(s, "fausse") {
		t.Error("clé partie au serveur")
	}
}

// Canal suspendu : ses textes, scellés sans identité, se lisent sans écart, et le disent.
func TestLireCanal(t *testing.T) {
	b := banc(t)
	cle, err := lecture.NouvelleCle([32]byte{4})
	if err != nil {
		t.Fatal(err)
	}
	pub, err := hpke.MLKEM768X25519().NewPublicKey(cle.Publique())
	if err != nil {
		t.Fatal(err)
	}
	clair := make([]byte, 15248)
	clair[0], clair[33], clair[39], clair[40] = 1, 2, 1, 'a'
	scelle, err := hpke.Seal(pub, hpke.HKDFSHA384(), hpke.AES256GCM(), []byte("shhgone/v1/texte/signalement"), clair)
	if err != nil {
		t.Fatal(err)
	}
	d := lecture.Dossier{Version: lecture.VersionDossier, Textes: []lecture.Texte{{Motif: 2, Jour: 20820, Scelle: scelle}}}
	b.rep = func(w http.ResponseWriter, _ *http.Request) { j, _ := json.Marshal(d); ecrire(w, 200, j) }
	for _, ik := range [][]byte{nil, make([]byte, 32), bytes.Repeat([]byte{1}, 32)} {
		d.IK = ik
		j, _ := json.Marshal(map[string]any{"b": "AAAAAAAAAAAAAAAAAAAAAQ", "cle": lecture.Ecrire([32]byte{4})})
		var f lectureFaite
		json.NewDecoder(b.faire("POST", "/lire", string(j)).Body).Decode(&f)
		if len(f.Textes) != 1 || f.Textes[0].Texte != "a" || f.Textes[0].Ecart || !f.Textes[0].Canal {
			t.Errorf("%+v", f)
		}
	}
	if s := b.recu(); !strings.Contains(s, "/api/channels/texts") || !strings.Contains(s, `{"b":"AAAAAAAAAAAAAAAAAAAAAQ"}`) {
		t.Error(s)
	}
}

// Image d'une app modifiée : jamais telle quelle ; redessinée, ou refusée.
func TestPhotoPiegee(t *testing.T) {
	var j bytes.Buffer
	jpeg.Encode(&j, image.NewGray(image.Rect(0, 0, 40, 30)), nil)
	avec := func(segment string) []byte { // glissé juste après le début du fichier
		s := binary.BigEndian.AppendUint16([]byte{0xff, 0xe1}, uint16(len(segment)+2))
		return append(append(bytes.Clone(j.Bytes()[:2]), append(s, segment...)...), j.Bytes()[2:]...)
	}
	b := banc(t)
	var lu []byte
	b.p.ouvert.poser(map[string]media{"a": {lire: func(context.Context, string) ([]byte, error) { return lu, nil }}})
	lu = append(avec("<script>temoin</script>"), "temoin"...)
	r := b.faire("GET", "/vu/a", "")
	if s := corpsDe(r); r.StatusCode != 200 || r.Header.Get("Content-Type") != "image/jpeg" || strings.Contains(s, "temoin") || len(s) == 0 {
		t.Error(r.StatusCode, r.Header)
	}
	immense := bytes.Clone(j.Bytes())
	k := bytes.Index(immense, []byte{0xff, 0xc0})
	binary.BigEndian.PutUint16(immense[k+5:], 60000)
	binary.BigEndian.PutUint16(immense[k+7:], 60000)
	for nom, x := range map[string][]byte{"immense": immense, "html": []byte("<html>"), "vide": nil, "passes": append(bytes.Clone(j.Bytes()), bytes.Repeat([]byte{0xff, 0xda}, 65)...)} {
		if lu = x; b.faire("GET", "/vu/a", "").StatusCode != 404 {
			t.Error(nom)
		}
	}
	lu = j.Bytes()
	if b.faire("GET", "/vu/a", "", "Cookie", "").StatusCode != 404 || b.faire("GET", "/vu/b", "").StatusCode != 404 {
		t.Error("sans session, ou inconnue")
	}
	b.faire("POST", "/sortir", "")
	if b.faire("GET", "/vu/a", "").StatusCode != 404 {
		t.Error("gardée après la sortie")
	}
}

// Le tunnel : le vrai conn, avec un faux ssh qui ne sait que relayer.
func TestConn(t *testing.T) {
	cmd := exec.Command("cat")
	e, _ := cmd.StdinPipe()
	s, _ := cmd.StdoutPipe()
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	c := &conn{Reader: s, WriteCloser: e, cmd: cmd}
	io.WriteString(c, "abc")
	o := make([]byte, 3)
	if _, err := io.ReadFull(c, o); err != nil || string(o) != "abc" {
		t.Fatal(err, o)
	}
	c.Close()
	if _, err := c.Read(o); err == nil {
		t.Fatal("encore ouvert")
	}
}
