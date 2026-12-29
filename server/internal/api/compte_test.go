package api

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"go/ast"
	"net/http/httptest"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/compte/webauthntest"
	"github.com/skoow/shhdrop/server/internal/limits"
)

// Routes du compte (conception du compte §8.6, §21.6.2 ; conception du compte par passkey §6.4).

type envCompte struct {
	*env
	cdb  *sql.DB // comptes.db
	cles compte.Cles
	svc  *compte.Service
}

// origineCompte : SHH_ORIGIN des tests du compte (rp.id localhost : les navigateurs refusent une
// adresse IP comme rp.id).
const origineCompte = "http://localhost:8080"

func ceremoniesTest(t testing.TB) *compte.Ceremonies {
	t.Helper()
	wa, err := compte.NouvellesCeremonies(origineCompte, nil)
	if err != nil {
		t.Fatal(err)
	}
	return wa
}

func newEnvCompte(t testing.TB) envCompte { return newEnvAttestation(t, nil) }

// newEnvAttestation : att, vérification de l'attestation de l'app (nil : éteinte).
func newEnvAttestation(t testing.TB, att *compte.Attestation) envCompte {
	t.Helper()
	e := newEnv(t, false, nil)
	db, err := compte.OuvrirBase(filepath.Join(e.dir, "comptes.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	var c compte.Cles
	rand.Read(c.Pseudo[:])
	s, err := compte.NewService(compte.Config{DB: db, Cles: c, Ceremonies: ceremoniesTest(t), Limites: e.srv.lim,
		Now: e.clk.Now, Max: 100, Attestation: att})
	if err != nil {
		t.Fatal(err)
	}
	e.h = newHandler(e.srv, htmlStatic(), Salons{Comptes: s})
	return envCompte{e, db, c, s}
}

func coffre(magic string, gen uint64) []byte {
	b := make([]byte, 4096+45)
	rand.Read(b)
	copy(b, magic)
	binary.BigEndian.PutUint64(b[9:], gen)
	return b
}

func coffreB64(magic string, gen uint64) string { return enc.EncodeToString(coffre(magic, gen)) }

// inscrit : un compte de test. aR : A_r de sa clé de récupération (base64url) ; session : jeton
// d'une session récente ; auth, pk : l'authentificateur logiciel et sa passkey.
type inscrit struct {
	h, session, aR string
	auth           *webauthntest.Authentificateur
	pk             *webauthntest.Passkey
}

// debutInscription : preuve ALTCHA puis inscription/debut ; rend l'étape et les options.
func (e envCompte) debutInscription(t testing.TB, remote string) (string, json.RawMessage) {
	t.Helper()
	alt, shown := e.captchaFor(t, remote)
	w := e.do(req{method: "POST", path: "/api/account/signup/begin", remote: remote,
		body: mustJSON(map[string]any{"altcha": alt, "hp": "", "shown_at": shown})})
	expect(t, w, 200, "")
	var d struct {
		Etape   string          `json:"etape"`
		Options json.RawMessage `json:"options"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &d); err != nil || len(d.Etape) != 43 || len(d.Options) < 100 {
		t.Fatalf("inscription/debut : %q", w.Body.String())
	}
	return d.Etape, d.Options
}

// preuve : m complété de la preuve anti-robot d'un défi résolu pour remote (connexion/fin, recup ;
// horloge avancée de 3 s, comme captchaFor).
func (e envCompte) preuve(t testing.TB, remote string, m map[string]any) map[string]any {
	t.Helper()
	alt, shown := e.captchaFor(t, remote)
	m["altcha"], m["hp"], m["shown_at"] = alt, "", shown
	if _, ok := m["appareil"]; !ok {
		appareil(appTest, m)
	}
	return m
}

// appTest : la clé d'appareil des tests (un seul appareil, connu de chaque compte dès son
// inscription) ; un test d'un nouvel appareil tire la sienne.
var appTest, _ = ecdsa.GenerateKey(elliptic.P256(), rand.Reader)

// appareil : m complété de la signature du défi par k, comme le site : l'étape (inscription/fin,
// connexion/fin) ou SHA-256 de la preuve ALTCHA (recup) ; m inchangé sans l'un ni l'autre.
func appareil(k *ecdsa.PrivateKey, m map[string]any) map[string]any {
	var defi [32]byte
	if s, ok := m["etape"].(string); ok {
		b, _ := enc.DecodeString(s)
		copy(defi[:], b)
	} else if alt, ok := m["altcha"].(string); ok && m["a_r"] != nil {
		defi = compte.DefiRecup(alt)
	} else {
		return m
	}
	pub, _ := k.PublicKey.Bytes()
	d := sha256.Sum256(append([]byte("shhdrop/v3/compte/appareil\x00"), defi[:]...))
	r, s, _ := ecdsa.Sign(rand.Reader, k, d[:])
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	m["appareil"] = map[string]string{"cle": enc.EncodeToString(pub), "sig": enc.EncodeToString(sig)}
	return m
}

// corpsFin : corps d'inscription/fin (enveloppes et coffres aléatoires : le serveur ne les
// ouvre jamais) ; aR : A_r tiré pour ce compte.
func corpsFin(etape string, cred []byte, pseudo string, aR []byte) map[string]any {
	vr := sha256.Sum256(aR)
	return appareil(appTest, map[string]any{"etape": etape, "credential": json.RawMessage(cred), "p_canon": pseudo, "pseudo": pseudo,
		"env": enc.EncodeToString(rnd(60)), "v_r": enc.EncodeToString(vr[:]), "env_r": enc.EncodeToString(rnd(60)),
		"blob_profil": coffreB64("SHH-PROF1", 1), "blob_prive": coffreB64("SHH-ACCT1", 1), "persistante": false,
		"etiquette": "", "cred_etiquette": enc.EncodeToString(rnd(64))})
}

// inscrire : parcours complet par HTTP (ALTCHA, inscription/debut, pseudo/verifier, passkey de
// l'authentificateur logiciel, inscription/fin), comme le site.
func (e envCompte) inscrire(t testing.TB, remote, pseudo string) inscrit {
	t.Helper()
	etape, opts := e.debutInscription(t, remote)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/check", remote: remote,
		body: mustJSON(map[string]any{"etape": etape, "p_canon": pseudo, "pseudo": pseudo})}), 200, `{"libre":true}`)
	a := webauthntest.Nouveau(webauthntest.ES256)
	cred, p, err := a.Creer(opts, origineCompte, "")
	if err != nil {
		t.Fatal(err)
	}
	aR := rnd(32)
	w := e.do(req{method: "POST", path: "/api/account/signup/finish", remote: remote, body: mustJSON(corpsFin(etape, cred, pseudo, aR))})
	expect(t, w, 201, "")
	d := jsonOf(t, w)
	s, _ := d["session"].(string)
	h, _ := d["h"].(string)
	if len(s) != 43 || len(h) != 22 || len(d) != 2 || h != enc.EncodeToString(p.UserHandle) {
		t.Fatalf("inscription/fin : %q", w.Body.String())
	}
	return inscrit{h: h, session: s, aR: enc.EncodeToString(aR), auth: a, pk: p}
}

// connecter : connexion/debut puis connexion/fin avec la passkey de in ; rend la réponse.
func (e envCompte) connecter(t *testing.T, remote string, in inscrit) map[string]any {
	t.Helper()
	w := e.do(req{method: "POST", path: "/api/account/signin/begin", remote: remote, body: []byte(`{}`)})
	expect(t, w, 200, "")
	var d struct {
		Etape   string          `json:"etape"`
		Options json.RawMessage `json:"options"`
	}
	json.Unmarshal(w.Body.Bytes(), &d)
	cred, err := in.auth.Obtenir(d.Options, origineCompte, in.pk)
	if err != nil {
		t.Fatal(err)
	}
	w = e.do(req{method: "POST", path: "/api/account/signin/finish", remote: remote, body: mustJSON(e.preuve(t, remote, map[string]any{
		"etape": d.Etape, "credential": json.RawMessage(cred), "persistante": false, "etiquette": ""}))})
	expect(t, w, 200, "")
	return jsonOf(t, w)
}

// recup : POST recup réussi ; rend le jeton de session.
func (e envCompte) recup(t *testing.T, remote string, in inscrit) string {
	t.Helper()
	w := e.do(req{method: "POST", path: "/api/account/recovery", remote: remote,
		body: mustJSON(e.preuve(t, remote, map[string]any{"a_r": in.aR, "persistante": false, "etiquette": ""}))})
	expect(t, w, 200, "")
	d := jsonOf(t, w)
	s, _ := d["session"].(string)
	if len(s) != 43 || d["h"] != in.h {
		t.Fatalf("recup : %q", w.Body.String())
	}
	return s
}

func sess(s string) map[string]string { return map[string]string{"X-Shh-Session": s} }

func cles(m map[string]any) string {
	var k []string
	for x := range m {
		k = append(k, x)
	}
	sort.Strings(k)
	return strings.Join(k, ",")
}

// SHH_COMPTES=0 : aucune route /api/account/* ; la même 404 qu'une route inconnue.
func TestRoutesCompteAbsentes(t *testing.T) {
	e := newEnv(t, false, nil)
	ref := e.do(req{method: "GET", path: "/api/inconnue"})
	for _, r := range routesCompte {
		var body []byte
		if r[0] != "GET" {
			body = []byte(`{}`)
		}
		w := e.do(req{method: r[0], path: r[1], body: body, hdr: sess(enc.EncodeToString(rnd(32)))})
		if w.Code != ref.Code || w.Body.String() != ref.Body.String() {
			t.Fatalf("%s %s : %d %q", r[0], r[1], w.Code, w.Body.String())
		}
	}
}

var routesCompte = [][2]string{
	{"POST", "/api/account/signup/begin"}, {"POST", "/api/account/signup/finish"},
	{"POST", "/api/account/signin/begin"}, {"POST", "/api/account/signin/finish"}, {"POST", "/api/account/recovery"},
	{"POST", "/api/account/reauth/begin"}, {"POST", "/api/account/reauth/finish"}, {"GET", "/api/account/passkeys"},
	{"POST", "/api/account/passkeys/begin"}, {"POST", "/api/account/passkeys/finish"}, {"POST", "/api/account/passkeys/envelope"},
	{"POST", "/api/account/passkeys/rename"}, {"POST", "/api/account/passkeys/remove"}, {"POST", "/api/account/recovery/renew"}, {"GET", "/api/account/recovery/envelope"},
	{"GET", "/api/account/sessions"}, {"POST", "/api/account/sessions/close"}, {"POST", "/api/account/signout"},
	{"POST", "/api/account/sessions/label"},
	{"GET", "/api/account/vault/profile"}, {"PUT", "/api/account/vault/profile"}, {"GET", "/api/account/vault/private"},
	{"PUT", "/api/account/vault/private"}, {"POST", "/api/account/username/check"}, {"POST", "/api/account/username"}, {"POST", "/api/account/username/available"},
	{"GET", "/api/account"}, {"GET", "/api/account/export"}, {"POST", "/api/account/delete"},
	{"POST", "/api/account/device/wait"}, {"POST", "/api/account/device/answer"},
	{"GET", "/api/account/rooms"}, {"POST", "/api/account/rooms/destroy"},
}

// routesRetirees : le compte par e-mail : ces routes n'existent plus, même
// SHH_COMPTES=1 (404 uniforme, comme une route inconnue).
var routesRetirees = [][2]string{
	{"POST", "/api/account/signup/resend"}, {"POST", "/api/account/signin"}, {"POST", "/api/account/reauth"},
	{"POST", "/api/account/signin/totp"}, {"POST", "/api/account/forgot/begin"}, {"POST", "/api/account/forgot/resend"},
	{"POST", "/api/account/forgot/check"}, {"POST", "/api/account/forgot/finish"}, {"POST", "/api/account/password"},
	{"POST", "/api/account/email/begin"}, {"POST", "/api/account/email/resend"}, {"POST", "/api/account/email/finish"},
	{"POST", "/api/account/totp/begin"}, {"POST", "/api/account/totp/finish"}, {"POST", "/api/account/totp/remove"},
	{"POST", "/api/account/totp/cancel-removal"},
}

func TestRoutesEmailRetirees(t *testing.T) {
	e := newEnvCompte(t)
	ref := e.do(req{method: "GET", path: "/api/inconnue"})
	for _, r := range routesRetirees {
		w := e.do(req{method: r[0], path: r[1], body: []byte(`{}`)})
		if w.Code != ref.Code || w.Body.String() != ref.Body.String() {
			t.Errorf("%s %s : %d %q", r[0], r[1], w.Code, w.Body.String())
		}
	}
}

// Récupération par la clé (A_r) : clé inconnue → identifiants (403), forme fausse → 400 ; juste →
// session récente marquée « par la clé » ; limits.RecupPer64 essais par heure et par connexion (RecupPer48 en IPv4).
func TestRecupHTTP(t *testing.T) {
	e := newEnvCompte(t)
	in := e.inscrire(t, "203.0.113.60:1", "lea")
	w := e.do(req{method: "POST", path: "/api/account/recovery", remote: "203.0.113.61:1",
		body: mustJSON(e.preuve(t, "203.0.113.61:1", map[string]any{"a_r": in.aR, "persistante": true, "etiquette": enc.EncodeToString(rnd(64))}))})
	expect(t, w, 200, "")
	d := jsonOf(t, w)
	if cles(d) != "blob_prive,blob_profil,env_r,gen_prive,gen_profil,h,session" || len(d["env_r"].(string)) != 80 ||
		strings.Contains(w.Body.String(), in.aR) {
		t.Fatal(w.Body.String())
	}
	w = e.do(req{method: "GET", path: "/api/account/sessions", hdr: sess(d["session"].(string))})
	// Un seul appareil par compte : la session de l'inscription est fermée.
	if strings.Count(w.Body.String(), `"par_recup":true`) != 1 || strings.Count(w.Body.String(), `"par_recup":false`) != 0 {
		t.Fatal(w.Body.String())
	}
	for _, b := range []string{
		`{"a_r":"` + in.aR[:42] + `","persistante":false,"etiquette":""}`,
		`{"a_r":"` + in.aR + `","persistante":false}`,
		`{"a_r":"` + in.aR + `","persistante":null,"etiquette":""}`,
		`{"a_r":"` + in.aR + `","persistante":false,"etiquette":"","x":1}`,
	} {
		expect(t, e.do(req{method: "POST", path: "/api/account/recovery", remote: "203.0.113.62:1", body: []byte(b)}), 400, badRequest)
	}
	for i := 0; i < limits.RecupPer48; i++ {
		expect(t, e.do(req{method: "POST", path: "/api/account/recovery", remote: "203.0.113.63:1",
			body: mustJSON(e.preuve(t, "203.0.113.63:1", map[string]any{"a_r": enc.EncodeToString(rnd(32)), "persistante": false, "etiquette": ""}))}),
			403, `{"error":"identifiants"}`)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/recovery", remote: "203.0.113.63:1",
		body: mustJSON(e.preuve(t, "203.0.113.63:1", map[string]any{"a_r": in.aR, "persistante": false, "etiquette": ""}))}), 429, "")
}

// Parcours par HTTP : coffres, sessions, étiquette, pseudo, déconnexion.
func TestParcoursCompteHTTP(t *testing.T) {
	e := newEnvCompte(t)
	const ip = "203.0.113.20:1"
	a := e.inscrire(t, ip, "lea")
	// Sans session, session inconnue ou mal formée : 401.
	for _, h := range []map[string]string{nil, sess(enc.EncodeToString(rnd(32))), sess("court")} {
		w := e.do(req{method: "GET", path: "/api/account/vault/profile", hdr: h})
		expect(t, w, 401, `{"error":"session"}`)
	}
	w := e.do(req{method: "GET", path: "/api/account/vault/private", hdr: sess(a.session)})
	expect(t, w, 200, "")
	if d := jsonOf(t, w); d["gen"] != float64(1) || len(d["blob"].(string)) < 5000 {
		t.Fatal(w.Body.String())
	}
	w = e.do(req{method: "PUT", path: "/api/account/vault/private", hdr: sess(a.session),
		body: mustJSON(map[string]any{"if_gen": 1, "blob": coffreB64("SHH-ACCT1", 2)})})
	expect(t, w, 200, `{"gen":2}`)
	w = e.do(req{method: "PUT", path: "/api/account/vault/private", hdr: sess(a.session),
		body: mustJSON(map[string]any{"if_gen": 1, "blob": coffreB64("SHH-ACCT1", 2)})})
	expect(t, w, 409, `{"error":"conflict","gen":2}`)
	s2 := e.recup(t, "203.0.113.30:1", a)
	// Un seul appareil par compte (13 décembre) : la nouvelle session ferme la précédente.
	expect(t, e.do(req{method: "GET", path: "/api/account/vault/profile", hdr: sess(a.session)}), 401, `{"error":"session"}`)
	// Nom d'appareil posé après la connexion : 64 octets exactement, session exigée.
	etiq := enc.EncodeToString(rnd(64))
	for _, x := range []string{"", enc.EncodeToString(rnd(63)), etiq + "A"} {
		expect(t, e.do(req{method: "POST", path: "/api/account/sessions/label", hdr: sess(s2),
			body: mustJSON(map[string]any{"etiquette": x})}), 400, badRequest)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/sessions/label",
		body: mustJSON(map[string]any{"etiquette": etiq})}), 401, `{"error":"session"}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/sessions/label", hdr: sess(s2),
		body: mustJSON(map[string]any{"etiquette": etiq})}), 200, `{}`)
	w = e.do(req{method: "GET", path: "/api/account/sessions", hdr: sess(s2)})
	if strings.Count(w.Body.String(), `"etiquette":"`+etiq+`"`) != 1 {
		t.Fatal(w.Body.String())
	}
	expect(t, w, 200, "")
	if !strings.Contains(w.Body.String(), `"courante":true`) || strings.Count(w.Body.String(), `"sid"`) != 1 {
		t.Fatal(w.Body.String())
	}
	// Pseudo.
	expect(t, e.do(req{method: "POST", path: "/api/account/username/check", hdr: sess(s2),
		body: []byte(`{"p_canon":"lea","pseudo":"lea"}`)}), 200, `{"libre":false}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/check", hdr: sess(s2),
		body: []byte(`{"p_canon":"connard","pseudo":"connard"}`)}), 200, `{"libre":false}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/check", hdr: sess(s2),
		body: []byte(`{"p_canon":"leo","pseudo":"leo"}`)}), 200, `{"libre":true}`)
	// Invité d'un salon : sans session ; pseudo d'un compte, réservé ou interdit
	// refusés de la même façon ; 1 000 par heure et par adresse IPv4.
	expect(t, e.do(req{method: "POST", path: "/api/account/username/available", body: []byte(`{"p_canon":"lea","pseudo":"lea"}`)}), 200, `{"libre":false}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/available", body: []byte(`{"p_canon":"adrnln","pseudo":"adrnln"}`)}), 200, `{"libre":false}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/available", body: []byte(`{"p_canon":"leo","pseudo":"leo"}`)}), 200, `{"libre":true}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/available", body: []byte(`{"p_canon":"","pseudo":""}`)}), 400, "")
	for i := 3; i < limits.PseudoInvitePer48; i++ { // la requête vide n'est pas comptée
		expect(t, e.do(req{method: "POST", path: "/api/account/username/available", body: []byte(`{"p_canon":"leo","pseudo":"leo"}`)}), 200, `{"libre":true}`)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/username/available", body: []byte(`{"p_canon":"leo","pseudo":"leo"}`)}), 429, "")
	// Dès l'inscription : 3 changements sur 12 mois glissants, le 4ᵉ attend (429).
	expect(t, e.do(req{method: "POST", path: "/api/account/username", hdr: sess(s2),
		body: []byte(`{"p_canon":"leo","pseudo":"leo"}`)}), 200, `{}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username", hdr: sess(s2),
		body: []byte(`{"p_canon":"lou","pseudo":"lou"}`)}), 200, `{}`)
	// Fermer les autres, puis se déconnecter.
	expect(t, e.do(req{method: "POST", path: "/api/account/sessions/close", hdr: sess(s2),
		body: []byte(`{"autres":true}`)}), 200, `{}`)
	expect(t, e.do(req{method: "GET", path: "/api/account/sessions", hdr: sess(a.session)}), 401, `{"error":"session"}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/signout", hdr: sess(s2), body: []byte(`{}`)}), 200, `{}`)
	expect(t, e.do(req{method: "GET", path: "/api/account/sessions", hdr: sess(s2)}), 401, `{"error":"session"}`)
	e.clk.Add(48 * time.Hour)
	s3 := e.recup(t, "203.0.113.31:1", a)
	for _, p := range []string{"zoe"} {
		expect(t, e.do(req{method: "POST", path: "/api/account/username", hdr: sess(s3),
			body: []byte(`{"p_canon":"` + p + `","pseudo":"` + p + `"}`)}), 200, `{}`)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/username", hdr: sess(s3),
		body: []byte(`{"p_canon":"zoa","pseudo":"zoa"}`)}), 429, "")
}

// JSON strict (§8.6) : clé inconnue, doublon, casse, longueur fausse, null → 400.
func TestJSONStrictCompte(t *testing.T) {
	e := newEnvCompte(t)
	a := enc.EncodeToString(rnd(32))
	for i, b := range []string{
		`{"a_r":"` + a + `","persistante":false,"etiquette":"","x":1}`,
		`{"a_r":"` + a + `","a_r":"` + a + `","persistante":false,"etiquette":""}`,
		`{"A_r":"` + a + `","persistante":false,"etiquette":""}`,
		`{"a_r":"` + a[:42] + `","persistante":false,"etiquette":""}`,
		`{"a_r":null,"persistante":false,"etiquette":""}`,
		`{"a_r":"` + a + `","persistante":null,"etiquette":""}`,
		`{"a_r":"` + a + `","etiquette":""}`,
		`{"a_r":"` + a + `","persistante":false,"etiquette":"court"}`,
		`null`, `[]`, ``,
	} {
		w := e.do(req{method: "POST", path: "/api/account/recovery", body: []byte(b)})
		if w.Code != 400 || w.Body.String() != badRequest {
			t.Fatalf("cas %d : %d %q", i, w.Code, w.Body.String())
		}
	}
	// Corps de coffre au-delà du plafond : 400.
	big := bytes.Repeat([]byte("A"), 2<<20)
	in := e.inscrire(t, "203.0.113.70:1", "lea")
	w := e.do(req{method: "PUT", path: "/api/account/vault/private", hdr: sess(in.session), body: big})
	expect(t, w, 400, badRequest)
}

// Le jeton de session n'est lu que par handlers_compte.go (minimize : liste par fichier), et
// son nom n'apparaît dans aucune autre source du serveur.
func TestEnTeteSessionSeulementIci(t *testing.T) {
	if !headerAllowed("internal/api/handlers_compte.go", "X-Shh-Session") {
		t.Fatal("X-Shh-Session refusé dans handlers_compte.go")
	}
	for _, p := range []string{"internal/api/handlers_share.go", "internal/api/handlers_salon.go", "internal/api/api.go"} {
		if headerAllowed(p, "X-Shh-Session") {
			t.Fatalf("X-Shh-Session permis dans %s", p)
		}
	}
	vu := false
	for _, sf := range serverSources(t) {
		ast.Inspect(sf.f, func(n ast.Node) bool {
			if s, ok := strLit(asExpr(n)); ok && strings.Contains(s, "X-Shh-Session") {
				if filepath.Base(sf.path) != "handlers_compte.go" {
					t.Errorf("%s : X-Shh-Session hors de handlers_compte.go", sf.fset.Position(n.Pos()))
				}
				vu = true
			}
			return true
		})
	}
	if !vu {
		t.Fatal("X-Shh-Session introuvable")
	}
}

func asExpr(n ast.Node) ast.Expr {
	if e, ok := n.(ast.Expr); ok {
		return e
	}
	return nil
}

// État, export, suppression par HTTP : plus de TOTP, d'attente ni d'adresse.
func TestEtatExportSuppressionHTTP(t *testing.T) {
	e := newEnvCompte(t)
	const ip = "203.0.113.50:1"
	a := e.inscrire(t, ip, "lea")
	S := sess(a.session)
	w := e.do(req{method: "GET", path: "/api/account", hdr: S})
	expect(t, w, 200, "")
	et := jsonOf(t, w)
	if cles(et) != "cree_le,demande,h,limites,offre,salons_actifs" || et["offre"] != 0.0 || et["demande"] != nil ||
		et["h"] != a.h ||
		fmt.Sprint(et["limites"]) != "map[heures:24 places:20 salons:1]" { // 20 places (D42-102)
		t.Fatal(w.Body.String())
	}
	w = e.do(req{method: "GET", path: "/api/account/export", hdr: S})
	expect(t, w, 200, "")
	x := jsonOf(t, w)
	if cles(x) != "appareils,cree_le,demande,pass,passkeys,pause_appareil,pseudo_changes,salons_actifs,sessions,vu_mois" ||
		!strings.Contains(w.Body.String(), `"refuse":false,"cle_pub":"`) ||
		strings.Contains(w.Body.String(), "lea") || !strings.Contains(w.Body.String(), `"par_recup":false`) ||
		!strings.Contains(w.Body.String(), `"be":true,"prf":true,"cle_pub":"`) {
		t.Fatal(w.Body.String())
	}
	// Suppression : session récente (5 min), sans attente.
	e.clk.Add(6 * time.Minute)
	expect(t, e.do(req{method: "POST", path: "/api/account/delete", hdr: S, body: []byte(`{}`)}), 403, `{"error":"recent"}`)
	S = sess(e.recup(t, ip, a))
	expect(t, e.do(req{method: "POST", path: "/api/account/delete", hdr: S, body: []byte(`{}`)}), 200, `{"salons_fermes":0}`)
	expect(t, e.do(req{method: "GET", path: "/api/account", hdr: S}), 401, `{"error":"session"}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/recovery", remote: ip,
		body: mustJSON(e.preuve(t, ip, map[string]any{"a_r": a.aR, "persistante": false, "etiquette": ""}))}), 403, `{"error":"identifiants"}`)
}

// TestPseudoVerifierParConnexion (audit du 5 décembre) : ouvrir plusieurs étapes d'inscription
// ne multiplie pas les vérifications de pseudo. Plafond par connexion (PseudoInvitePer64), en
// plus du plafond par étape ; une autre connexion garde les siennes.
func TestPseudoVerifierParConnexion(t *testing.T) {
	e := newEnvCompte(t)
	const remote = "[2001:db8:70:1::1]:1"
	verifier := func(etape string, i int) int {
		p := "zebu" + string("abcdefghjk"[i/100]) + string("abcdefghjk"[i/10%10]) + string("abcdefghjk"[i%10])
		return e.do(req{method: "POST", path: "/api/account/username/check", remote: remote,
			body: mustJSON(map[string]any{"etape": etape, "p_canon": p, "pseudo": p})}).Code
	}
	e1, _ := e.debutInscription(t, remote)
	e2, _ := e.debutInscription(t, remote)
	n := 0
	for i := 0; i < limits.PseudoInvitePer64; i++ {
		et := e1
		if i%2 == 1 {
			et = e2
		}
		if c := verifier(et, i); c != 200 {
			t.Fatalf("vérification %d : %d", i, c)
		}
		n++
	}
	if c := verifier(e2, n); c != 429 {
		t.Fatalf("au-delà du plafond de la connexion : %d, 429 attendu", c)
	}
	// Une étape neuve sur la même connexion ne rend rien.
	e3, _ := e.debutInscription(t, remote)
	if c := verifier(e3, n+1); c != 429 {
		t.Fatalf("étape neuve, même connexion : %d, 429 attendu", c)
	}
	// Autre connexion : servie.
	e4, _ := e.debutInscription(t, "198.51.100.70:1")
	expect(t, e.do(req{method: "POST", path: "/api/account/username/check", remote: "198.51.100.70:1",
		body: mustJSON(map[string]any{"etape": e4, "p_canon": "autre2", "pseudo": "autre2"})}), 200, `{"libre":true}`)
}

// Audit R2 (5 décembre) : le serveur recalcule p_canon depuis le pseudo affiché qu'il reçoit déjà
// (compte.CanonCorrespond) ; vérification, inscription (passkey_test.go), changement de pseudo et
// vérification d'un invité refusent (400) un p_canon qui n'est pas celui du pseudo, sans compter la
// requête ni rien changer. Un client honnête (p_canon du moteur) passe.
func TestPseudoCanonRecalculeHTTP(t *testing.T) {
	e := newEnvCompte(t)
	const remote = "203.0.113.120:1"
	in := e.inscrire(t, remote, "lea")
	etape, _ := e.debutInscription(t, "203.0.113.121:1")
	faux := []map[string]any{
		{"p_canon": "libre", "pseudo": "admin"},  // réservé sous un canon libre
		{"p_canon": "emma", "pseudo": "emma"},    // canon sans les sosies (« rn »)
		{"p_canon": "leo", "pseudo": "lea"},      // pseudo pris sous le canon d'un autre
		{"p_canon": "lea", "pseudo": "l\u00e9a"}, // pseudo hors forme
		{"p_canon": "lea", "pseudo": ""},
	}
	for _, b := range faux {
		expect(t, e.do(req{method: "POST", path: "/api/account/username/available", remote: remote, body: mustJSON(b)}), 400, badRequest)
		expect(t, e.do(req{method: "POST", path: "/api/account/username/check", hdr: sess(in.session), body: mustJSON(b)}), 400, badRequest)
		be := map[string]any{"etape": etape}
		for k, v := range b {
			be[k] = v
		}
		expect(t, e.do(req{method: "POST", path: "/api/account/username/check", remote: "203.0.113.121:1", body: mustJSON(be)}), 400, badRequest)
		expect(t, e.do(req{method: "POST", path: "/api/account/username", hdr: sess(in.session), body: mustJSON(b)}), 400, badRequest)
	}
	// Client honnête : sosies et séparateurs dans le canon du moteur.
	expect(t, e.do(req{method: "POST", path: "/api/account/username/available", remote: remote,
		body: []byte(`{"p_canon":"adrnln","pseudo":"admin"}`)}), 200, `{"libre":false}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/available", remote: remote,
		body: []byte(`{"p_canon":"ernrna","pseudo":"emma"}`)}), 200, `{"libre":true}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/available", remote: remote,
		body: []byte(`{"p_canon":"lea","pseudo":"le_a"}`)}), 200, `{"libre":true}`) // un autre nom que « lea » (D42-183)
	// Rien n'a changé : le pseudo est toujours « lea », puis un vrai changement passe.
	expect(t, e.do(req{method: "POST", path: "/api/account/username", hdr: sess(in.session),
		body: []byte(`{"p_canon":"bobl","pseudo":"b0b1"}`)}), 200, `{}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/available", remote: remote,
		body: []byte(`{"p_canon":"bobl","pseudo":"B0B1"}`)}), 200, `{"libre":false}`)
}

// Appareil connu par HTTP (D42-119) : un nouvel appareil attend (202), l'appareil connu voit la
// demande et l'accepte (session récente) ; le nouveau entre par device/wait. Un refus bloque
// l'appareil et met en pause les demandes.
func TestAppareilHTTP(t *testing.T) {
	e := newEnvCompte(t)
	const ip = "203.0.113.150:1"
	a := e.inscrire(t, ip, "lea")
	S := sess(a.session)
	b, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	demander := func(k *ecdsa.PrivateKey) *httptest.ResponseRecorder {
		m := e.preuve(t, ip, map[string]any{"a_r": a.aR, "persistante": false, "etiquette": ""})
		delete(m, "appareil")
		return e.do(req{method: "POST", path: "/api/account/recovery", remote: ip, body: mustJSON(appareil(k, m))})
	}
	w := demander(b)
	expect(t, w, 202, "")
	d := jsonOf(t, w)
	jeton, _ := d["jeton"].(string)
	if cles(d) != "attente,fin,jeton" || d["attente"] != true || len(jeton) != 43 {
		t.Fatal(w.Body.String())
	}
	attendre := func() *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/account/device/wait", body: mustJSON(map[string]string{"jeton": jeton})})
	}
	w = attendre()
	expect(t, w, 202, "")
	if cles(jsonOf(t, w)) != "attente,fin" {
		t.Fatal(w.Body.String())
	}
	// L'appareil connu reste connecté et voit la demande.
	w = e.do(req{method: "GET", path: "/api/account", hdr: S})
	expect(t, w, 200, "")
	if fmt.Sprint(jsonOf(t, w)["demande"]) != fmt.Sprintf("map[fin:%v sorte:cle]", d["fin"]) {
		t.Fatal(w.Body.String())
	}
	// Un autre nouvel appareil : une demande à la fois.
	c, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	expect(t, demander(c), 409, "")
	for _, x := range []string{`{}`, `{"accepter":null}`} {
		expect(t, e.do(req{method: "POST", path: "/api/account/device/answer", hdr: S, body: []byte(x)}), 400, badRequest)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/device/answer", body: []byte(`{"accepter":true}`)}), 401, `{"error":"session"}`)
	e.clk.Add(6 * time.Minute)
	expect(t, e.do(req{method: "POST", path: "/api/account/device/answer", hdr: S, body: []byte(`{"accepter":true}`)}), 403, `{"error":"recent"}`)
	// Session rouverte par la clé : récente, mais sans geste de passkey (Face ID) : refusée.
	r := e.recup(t, ip, a)
	S = sess(r)
	expect(t, e.do(req{method: "POST", path: "/api/account/device/answer", hdr: S, body: []byte(`{"accepter":true}`)}), 403, `{"error":"recent"}`)
	if c, _ := e.reauth(t, r, a.auth, a.pk); c != 200 {
		t.Fatal(c)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/device/answer", hdr: S, body: []byte(`{"accepter":true}`)}), 200, `{}`)
	// Acceptée, pas encore entrée : à part, pour se refuser encore.
	w = e.do(req{method: "GET", path: "/api/account", hdr: S})
	if m := jsonOf(t, w); m["demande"] != nil || fmt.Sprint(m["demande_acceptee"]) != fmt.Sprintf("map[fin:%v sorte:cle]", d["fin"]) {
		t.Fatal(w.Body.String())
	}
	w = attendre()
	expect(t, w, 200, "")
	if cles(jsonOf(t, w)) != "blob_prive,blob_profil,env_r,gen_prive,gen_profil,h,session" {
		t.Fatal(w.Body.String())
	}
	expect(t, attendre(), 403, `{"error":"appareil_refuse"}`) // jeton déjà servi
	// b est connu : il entre aussitôt. c demande, a refuse : c bloqué, pause des demandes.
	e.recup(t, ip, a)
	if w := demander(b); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	S = sess(e.recup(t, ip, a))
	expect(t, demander(c), 202, "")
	expect(t, e.do(req{method: "POST", path: "/api/account/device/answer", hdr: S, body: []byte(`{"accepter":false}`)}), 200, `{}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/device/answer", hdr: S, body: []byte(`{"accepter":false}`)}), 404, `{"error":"not_found"}`)
	expect(t, demander(c), 403, `{"error":"appareil_refuse"}`)
	d2, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	w = demander(d2)
	expect(t, w, 403, "")
	if jsonOf(t, w)["error"] != "pause_appareil" {
		t.Fatal(w.Body.String())
	}
	// Signature fausse : 400.
	m := e.preuve(t, ip, map[string]any{"a_r": a.aR, "persistante": false, "etiquette": ""})
	m["appareil"].(map[string]string)["sig"] = enc.EncodeToString(rnd(64))
	expect(t, e.do(req{method: "POST", path: "/api/account/recovery", remote: ip, body: mustJSON(m)}), 400, badRequest)
}
