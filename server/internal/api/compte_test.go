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
		Now: e.clk.Now, Attestation: att})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	e.servir(Reglages{Comptes: s})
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
		"blob_profil": coffreB64("SHH-PROF1", 1), "blob_prive": coffreB64("SHH-ACCT1", 1),
		"cred_etiquette": enc.EncodeToString(rnd(64))})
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
		"etape": d.Etape, "credential": json.RawMessage(cred)}))})
	expect(t, w, 200, "")
	return jsonOf(t, w)
}

// recup : POST recup réussi ; rend le jeton de session.
func (e envCompte) recup(t testing.TB, remote string, in inscrit) string {
	t.Helper()
	w := e.do(req{method: "POST", path: "/api/account/recovery", remote: remote,
		body: mustJSON(e.preuve(t, remote, map[string]any{"a_r": in.aR}))})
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
	{"POST", "/api/account/signout"},
	{"GET", "/api/account/vault/profile"}, {"PUT", "/api/account/vault/profile"}, {"GET", "/api/account/vault/private"},
	{"PUT", "/api/account/vault/private"}, {"POST", "/api/account/username/check"}, {"POST", "/api/account/username"},
	{"GET", "/api/account"}, {"GET", "/api/account/export"}, {"POST", "/api/account/delete"},
	{"POST", "/api/account/signin/code"}, {"POST", "/api/account/phone/code"}, {"POST", "/api/account/phone/close"}, {"POST", "/api/account/site/close"},
	{"POST", "/api/account/request"}, {"POST", "/api/account/request/cancel"}, {"POST", "/api/account/request/answer"}, {"POST", "/api/account/reauth/key"},
}

// Récupération par la clé (A_r) : clé inconnue → identifiants (403), forme fausse → 400 ; juste →
// session récente ; limits.RecupPer64 essais par heure et par connexion (RecupPer48 en IPv4).
func TestRecupHTTP(t *testing.T) {
	e := newEnvCompte(t)
	in := e.inscrire(t, "203.0.113.60:1", "lea")
	w := e.do(req{method: "POST", path: "/api/account/recovery", remote: "203.0.113.61:1",
		body: mustJSON(e.preuve(t, "203.0.113.61:1", map[string]any{"a_r": in.aR}))})
	expect(t, w, 200, "")
	d := jsonOf(t, w)
	if cles(d) != "blob_prive,blob_profil,env_r,gen_prive,gen_profil,h,session" || len(d["env_r"].(string)) != 80 ||
		strings.Contains(w.Body.String(), in.aR) {
		t.Fatal(w.Body.String())
	}
	// Un seul téléphone connecté : la session de l'inscription est fermée.
	expect(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(d["session"].(string))}), 200, "")
	expect(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(in.session)}), 401, `{"error":"session"}`)
	for _, b := range []string{
		`{"a_r":"` + in.aR[:42] + `"}`,
		`{"a_r":"` + in.aR + `"}`,
		`{"a_r":"` + in.aR + `","x":1}`,
	} {
		expect(t, e.do(req{method: "POST", path: "/api/account/recovery", remote: "203.0.113.62:1", body: []byte(b)}), 400, badRequest)
	}
	for i := 0; i < limits.RecupPer48; i++ {
		expect(t, e.do(req{method: "POST", path: "/api/account/recovery", remote: "203.0.113.63:1",
			body: mustJSON(e.preuve(t, "203.0.113.63:1", map[string]any{"a_r": enc.EncodeToString(rnd(32))}))}),
			403, `{"error":"identifiants"}`)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/recovery", remote: "203.0.113.63:1",
		body: mustJSON(e.preuve(t, "203.0.113.63:1", map[string]any{"a_r": in.aR}))}), 429, "")
}

// Parcours par HTTP : coffres, session, pseudo, déconnexion.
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
	// Un seul appareil par compte : la nouvelle session ferme la précédente.
	expect(t, e.do(req{method: "GET", path: "/api/account/vault/profile", hdr: sess(a.session)}), 401, `{"error":"session"}`)
	// Pseudo.
	expect(t, e.do(req{method: "POST", path: "/api/account/username/check", hdr: sess(s2),
		body: []byte(`{"p_canon":"lea","pseudo":"lea"}`)}), 200, `{"libre":false}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/check", hdr: sess(s2),
		body: []byte(`{"p_canon":"connard","pseudo":"connard"}`)}), 200, `{"libre":false}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/check", hdr: sess(s2),
		body: []byte(`{"p_canon":"leo","pseudo":"leo"}`)}), 200, `{"libre":true}`)
	// Un changement par an dès l'inscription, le 2e attend (429).
	expect(t, e.do(req{method: "POST", path: "/api/account/username", hdr: sess(s2),
		body: []byte(`{"p_canon":"leo","pseudo":"leo"}`)}), 200, `{}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username", hdr: sess(s2),
		body: []byte(`{"p_canon":"lou","pseudo":"lou"}`)}), 429, "")
	expect(t, e.do(req{method: "POST", path: "/api/account/signout", hdr: sess(s2), body: []byte(`{}`)}), 200, `{}`)
	expect(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(s2)}), 401, `{"error":"session"}`)
	e.clk.Add(48 * time.Hour)
	s3 := e.recup(t, "203.0.113.31:1", a)
	expect(t, e.do(req{method: "POST", path: "/api/account/username", hdr: sess(s3),
		body: []byte(`{"p_canon":"zoe","pseudo":"zoe"}`)}), 429, "")
	// Un an après : permis.
	e.clk.Add(365 * 24 * time.Hour)
	s4 := e.recup(t, "203.0.113.32:1", a)
	expect(t, e.do(req{method: "POST", path: "/api/account/username", hdr: sess(s4),
		body: []byte(`{"p_canon":"zoe","pseudo":"zoe"}`)}), 200, `{}`)
}

// JSON strict (§8.6) : clé inconnue, doublon, casse, longueur fausse, null → 400.
func TestJSONStrictCompte(t *testing.T) {
	e := newEnvCompte(t)
	a := enc.EncodeToString(rnd(32))
	for i, b := range []string{
		`{"a_r":"` + a + `","x":1}`,
		`{"a_r":"` + a + `","a_r":"` + a + `"}`,
		`{"A_r":"` + a + `"}`,
		`{"a_r":"` + a[:42] + `"}`,
		`{"a_r":null}`,
		`{"a_r":"` + a + `"}`,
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
	for _, p := range []string{"internal/api/handlers_boites.go", "internal/api/api.go"} {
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

// État, export, suppression par HTTP.
func TestEtatExportSuppressionHTTP(t *testing.T) {
	e := newEnvCompte(t)
	const ip = "203.0.113.50:1"
	a := e.inscrire(t, ip, "lea")
	S := sess(a.session)
	w := e.do(req{method: "GET", path: "/api/account", hdr: S})
	expect(t, w, 200, "")
	et := jsonOf(t, w)
	if cles(et) != "attend,cle_a_changer,cree_le,demande,gen_profil,h,passkey_restante,site,telephone" || et["site"] != nil || fmt.Sprint(et["telephone"]) != "map[depuis:2026-11 passkey:"+enc.EncodeToString(a.pk.ID)+"]" || et["gen_profil"] != 1.0 || et["h"] != a.h {
		t.Fatal(w.Body.String())
	}
	w = e.do(req{method: "GET", path: "/api/account/export", hdr: S})
	expect(t, w, 200, "")
	x := jsonOf(t, w)
	if cles(x) != "cle,cree_le,passkeys,pseudo_changes,session_mois,telephone,vu_mois" ||
		!strings.Contains(w.Body.String(), `"telephone":{"ajoute":"2026-11","deconnecte":false}`) ||
		strings.Contains(w.Body.String(), "lea") || !strings.Contains(w.Body.String(), `"session_mois":"2026-11"`) ||
		!strings.Contains(w.Body.String(), `"be":true,"prf":true,"cle_pub":"`) {
		t.Fatal(w.Body.String())
	}
	// Suppression : session récente (5 min), sans attente.
	e.clk.Add(6 * time.Minute)
	expect(t, e.do(req{method: "POST", path: "/api/account/delete", hdr: S, body: []byte(`{}`)}), 403, `{"error":"recent"}`)
	S = sess(e.recup(t, ip, a))
	expect(t, e.do(req{method: "POST", path: "/api/account/delete", hdr: S, body: []byte(`{}`)}), 200, `{}`)
	// Dit au téléphone jusqu'à ce qu'il ait tout effacé.
	expect(t, e.do(req{method: "GET", path: "/api/account", hdr: S}), 401, `{"error":"supprime"}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/signout", hdr: S, body: []byte(`{}`)}), 200, `{}`)
	expect(t, e.do(req{method: "GET", path: "/api/account", hdr: S}), 401, `{"error":"session"}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/recovery", remote: ip,
		body: mustJSON(e.preuve(t, ip, map[string]any{"a_r": a.aR}))}), 403, `{"error":"identifiants"}`)
}

// TestPseudoVerifierParConnexion : ouvrir plusieurs étapes d'inscription
// ne multiplie pas les vérifications de pseudo. Plafond par connexion (PseudoAdressePer64), en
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
	for i := 0; i < limits.PseudoAdressePer64; i++ {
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

// Le serveur recalcule p_canon depuis le pseudo affiché qu'il reçoit déjà
// (compte.CanonCorrespond) ; vérification, inscription (passkey_test.go) et changement de
// pseudo refusent (400) un p_canon qui n'est pas celui du pseudo, sans compter la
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
		expect(t, e.do(req{method: "POST", path: "/api/account/username/check", hdr: sess(in.session), body: mustJSON(b)}), 400, badRequest)
		be := map[string]any{"etape": etape}
		for k, v := range b {
			be[k] = v
		}
		expect(t, e.do(req{method: "POST", path: "/api/account/username/check", remote: "203.0.113.121:1", body: mustJSON(be)}), 400, badRequest)
		expect(t, e.do(req{method: "POST", path: "/api/account/username", hdr: sess(in.session), body: mustJSON(b)}), 400, badRequest)
	}
	// Client honnête : sosies et séparateurs dans le canon du moteur.
	expect(t, e.do(req{method: "POST", path: "/api/account/username/check", hdr: sess(in.session),
		body: []byte(`{"p_canon":"adrnln","pseudo":"admin"}`)}), 200, `{"libre":false}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/check", hdr: sess(in.session),
		body: []byte(`{"p_canon":"ernrna","pseudo":"emma"}`)}), 200, `{"libre":true}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/check", hdr: sess(in.session),
		body: []byte(`{"p_canon":"lea","pseudo":"le_a"}`)}), 200, `{"libre":true}`) // un autre nom que « lea » (D42-183)
	// Rien n'a changé : le pseudo est toujours « lea », puis un vrai changement passe.
	expect(t, e.do(req{method: "POST", path: "/api/account/username", hdr: sess(in.session),
		body: []byte(`{"p_canon":"bobl","pseudo":"b0b1"}`)}), 200, `{}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/username/check", hdr: sess(in.session),
		body: []byte(`{"p_canon":"bobl","pseudo":"B0B1"}`)}), 200, `{"libre":false}`)
}

// navigateur : ce qu'un navigateur ajoute de lui-même à un POST ; session (facultative).
func navigateur(session string) map[string]string {
	h := map[string]string{"Origin": origineCompte, "Sec-Fetch-Site": "same-origin"}
	if session != "" {
		h["X-Shh-Session"] = session
	}
	return h
}

// ouvrirSite : session du site par la clé de récupération, dans un navigateur jamais vu.
func (e envCompte) ouvrirSite(t testing.TB, remote, aR string) string {
	t.Helper()
	m := e.preuve(t, remote, map[string]any{"a_r": aR})
	delete(m, "appareil")
	w := e.do(req{method: "POST", path: "/api/account/recovery", remote: remote, hdr: navigateur(""), body: mustJSON(m)})
	expect(t, w, 200, "")
	d := jsonOf(t, w)
	if cles(d) != "blob_profil,env_r,gen_profil,h,session" { // jamais le coffre privé
		t.Fatal(cles(d))
	}
	return d["session"].(string)
}

// parCode : finit la connexion w (202) avec un code donné par la session s.
func (e envCompte) parCode(t testing.TB, w *httptest.ResponseRecorder, s string) *httptest.ResponseRecorder {
	t.Helper()
	expect(t, w, 202, "")
	d := jsonOf(t, w)
	if cles(d) != "code_demande,fin,jeton" || d["code_demande"] != true {
		t.Fatal(w.Body.String())
	}
	c := e.do(req{method: "POST", path: "/api/account/phone/code", hdr: sess(s), body: []byte(`{}`)})
	expect(t, c, 200, "")
	return e.do(req{method: "POST", path: "/api/account/signin/code", body: mustJSON(map[string]any{"jeton": d["jeton"], "code": jsonOf(t, c)["code"]})})
}

// Téléphone volé, plus aucun appareil : la personne ouvre le site avec sa clé de récupération dans un navigateur
// jamais vu, demande la déconnexion du téléphone ; 24 h sans réponse : il reçoit l'ordre d'effacer et rien d'autre ; elle
// en connecte un autre avec le code du site ; le volé reste dehors.
func TestTelephoneVoleHTTP(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	const ip = "203.0.113.150:1"
	a := e.inscrire(t, ip, "lea")
	recup := func(k *ecdsa.PrivateKey) *httptest.ResponseRecorder {
		m := e.preuve(t, ip, map[string]any{"a_r": a.aR})
		delete(m, "appareil")
		return e.do(req{method: "POST", path: "/api/account/recovery", remote: ip, body: mustJSON(appareil(k, m))})
	}
	vivante := func(s string) int { return e.do(req{method: "GET", path: "/api/account", hdr: sess(s)}).Code }
	site := e.ouvrirSite(t, ip, a.aR)
	S := navigateur(site)
	w := e.do(req{method: "GET", path: "/api/account", hdr: S})
	expect(t, w, 200, "")
	if d := jsonOf(t, w); fmt.Sprint(d["telephone"], d["site"]) != "map[depuis:2026-11 passkey:"+enc.EncodeToString(a.pk.ID)+"] map[depuis:2026-11]" {
		t.Fatal(w.Body.String())
	}
	if vivante(a.session) != 200 {
		t.Fatal("ouvrir le site a fermé le téléphone")
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/phone/close", hdr: sess(a.session), body: []byte(`{}`)}), 403, `{"error":"sorte"}`)
	for route, corps := range map[string]string{"phone/close": `{"passkey":false}`, "phone/code": `{}`, "delete": `{}`, "passkeys/begin": `{}`,
		"recovery/renew": string(mustJSON(map[string]any{"v_r": enc.EncodeToString(rnd(32)), "env_r": enc.EncodeToString(rnd(60))}))} {
		expect(t, e.do(req{method: "POST", path: "/api/account/" + route, hdr: S, body: []byte(corps)}), 403, `{"error":"attente"}`)
	}
	for _, g := range []string{"", "autre"} {
		expect(t, e.do(req{method: "POST", path: "/api/account/request", hdr: S, body: mustJSON(map[string]any{"geste": g})}), 400, badRequest)
	}
	for _, corps := range []string{`{"geste":"passkey_retrait"}`, `{"geste":"passkey_retrait","passkey":"AAAA"}`} {
		expect(t, e.do(req{method: "POST", path: "/api/account/request", hdr: S, body: []byte(corps)}), 404, notFound)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/request", hdr: S, body: []byte(`{"geste":"passkey_retrait","passkey":"?"}`)}), 400, badRequest)
	w = e.do(req{method: "POST", path: "/api/account/request", hdr: S, body: []byte(`{"geste":"telephone"}`)})
	expect(t, w, 200, "")
	demande := fmt.Sprintf(`"demande":{"geste":"telephone","fin":%d,"accord":false,"passkey":""}`, e.clk.Now().Add(24*time.Hour+time.Minute-1).Truncate(time.Minute).Unix())
	if w.Body.String() != "{"+demande+"}" {
		t.Fatal(w.Body.String())
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/request", hdr: S, body: []byte(`{"geste":"code"}`)}), 409, `{"error":"demande"}`)
	w = e.do(req{method: "GET", path: "/api/account", hdr: sess(a.session)})
	expect(t, w, 200, "")
	if !strings.Contains(w.Body.String(), demande) {
		t.Fatal(w.Body.String())
	}
	if _, err := e.cdb.Exec(`UPDATE sessions SET expire_jour=expire_jour+864000`); err != nil {
		t.Fatal(err)
	}
	e.clk.Add(24*time.Hour + time.Minute)
	if err := e.svc.Echeances(e.clk.Now()); err != nil {
		t.Fatal(err)
	}
	for _, r := range [][3]string{{"GET", "/api/account"}, {"GET", "/api/account/vault/profile"}, {"DELETE", "/api/directory/entry"},
		{"POST", "/api/account/request/cancel", `{}`}} {
		expect(t, e.do(req{method: r[0], path: r[1], hdr: sess(a.session), body: []byte(r[2])}), 401, `{"error":"effacer"}`)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/signout", hdr: sess(a.session), body: []byte(`{}`)}), 200, `{}`)
	expect(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(a.session)}), 401, `{"error":"session"}`)
	site = e.ouvrirSite(t, ip, a.aR)
	S = navigateur(site)
	vole := recup(appTest)
	expect(t, vole, 202, "")
	neuf, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	w = e.parCode(t, recup(neuf), site)
	expect(t, w, 200, "")
	d := jsonOf(t, w)
	if cles(d) != "blob_prive,blob_profil,env_r,gen_prive,gen_profil,h,session" {
		t.Fatal(w.Body.String())
	}
	if vivante(d["session"].(string)) != 200 || vivante(site) != 200 {
		t.Fatal("nouveau téléphone pas entré")
	}
	const refus = `{"error":"code"}`
	for _, code := range []string{"", "12345678", "123456789012345678901234567890"} {
		expect(t, e.do(req{method: "POST", path: "/api/account/signin/code", body: mustJSON(map[string]any{"jeton": jsonOf(t, vole)["jeton"], "code": code})}), 403, refus)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/signin/code", body: mustJSON(map[string]any{"jeton": enc.EncodeToString(rnd(32)), "code": "12345678"})}), 404, notFound)
	// L'app ferme le site.
	app := sess(d["session"].(string))
	expect(t, e.do(req{method: "POST", path: "/api/account/site/close", hdr: S, body: []byte(`{}`)}), 403, `{"error":"sorte"}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/site/close", hdr: app, body: []byte(`{}`)}), 200, `{}`)
	if vivante(site) != 401 {
		t.Fatal("site encore ouvert")
	}
}

// Une session du site ne donne aucun accès à la messagerie : ni secrets, ni entrée d'annuaire, ni jetons ; un compte ne
// se crée pas depuis un navigateur ; un seul des deux en-têtes suffit à reconnaître un navigateur.
func TestSiteSansMessagerie(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	const ip = "203.0.113.151:1"
	a := e.inscrire(t, ip, "lea")
	S := navigateur(e.ouvrirSite(t, ip, a.aR))
	entree, _ := corpsEntree("lea", "trouvable")
	const sorte = `{"error":"sorte"}`
	for _, x := range []struct {
		methode, route string
		corps          any
	}{
		{"PUT", "/api/directory/entry", entree},
		{"DELETE", "/api/directory/entry", nil},
		{"POST", "/api/directory/keypackages", map[string]any{"kps": []string{enc.EncodeToString(rnd(300))}, "dernier_recours": 0}},
		{"POST", "/api/directory/tokens", map[string]any{"recherche": []string{enc.EncodeToString(rnd(259))}}},
		{"POST", "/api/directory/passes", map[string]any{"periode": 0, "requetes": []string{}}},
		{"POST", "/api/directory/space", map[string]any{"jour": "2026-11-04", "requetes": []string{}}},
		{"PUT", "/api/account/vault/private", map[string]any{"if_gen": 1, "blob": coffreB64("SHH-ACCT1", 2)}},
		{"PUT", "/api/account/vault/profile", map[string]any{"if_gen": 1, "blob": coffreB64("SHH-PROF1", 2)}},
		{"POST", "/api/account/username", map[string]any{"p_canon": "zoe", "pseudo": "zoe"}},
		{"POST", "/api/account/username/check", map[string]any{"p_canon": "zoe", "pseudo": "zoe"}},
	} {
		expect(t, e.do(req{method: x.methode, path: x.route, hdr: S, body: mustJSON(x.corps)}), 403, sorte)
	}
	expect(t, e.do(req{method: "GET", path: "/api/account/vault/private", hdr: S}), 403, `{"error":"recent"}`)
	expect(t, e.do(req{method: "GET", path: "/api/account/vault/profile", hdr: S}), 200, "")
	etape, opts := e.debutInscription(t, ip)
	cred, _, err := webauthntest.Nouveau(webauthntest.ES256).Creer(opts, origineCompte, "")
	if err != nil {
		t.Fatal(err)
	}
	for _, h := range []string{"Origin", "Sec-Fetch-Site"} {
		expect(t, e.do(req{method: "POST", path: "/api/account/signup/finish", remote: ip, hdr: map[string]string{h: navigateur("")[h]},
			body: mustJSON(corpsFin(etape, cred, "zoe", rnd(32)))}), 403, sorte)
	}
}

// Aucune route pour lister, fermer à distance ou nommer les sessions (une app et un site au plus par compte) : 404
// comme une route inconnue, même avec une session, et la session reste ouverte.
func TestRoutesDesSessionsRetirees(t *testing.T) {
	e := newEnvCompte(t)
	in := e.inscrire(t, remoteA, "lea")
	for _, r := range []struct{ method, path, corps string }{
		{"GET", "/api/account/sessions", ""},
		{"POST", "/api/account/sessions/close", `{"autres":true}`},
		{"POST", "/api/account/sessions/label", `{"etiquette":""}`},
	} {
		expect(t, e.do(req{method: r.method, path: r.path, body: []byte(r.corps), hdr: sess(in.session)}), 404, notFound)
	}
	expect(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(in.session)}), 200, "")
}

// Le téléphone refuse : le site se ferme, la clé qui l'avait ouvert est à changer. Deux preuves : plus d'attente, et le
// téléphone est déconnecté aussitôt.
func TestDemandeRefuseePuisDeuxPreuves(t *testing.T) {
	e := newEnvCompte(t)
	const ip = "203.0.113.152:1"
	a := e.inscrire(t, ip, "lea")
	poste := func(hdr map[string]string, route string, corps any) *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/account/" + route, remote: ip, hdr: hdr, body: mustJSON(corps)})
	}
	app := sess(a.session)
	S := navigateur(e.ouvrirSite(t, ip, a.aR))
	w := poste(S, "request", map[string]any{"geste": "cle"})
	expect(t, w, 200, "")
	rep := jsonOf(t, w)["demande"].(map[string]any)
	delete(rep, "accord")
	expect(t, poste(app, "request/answer", rep), 400, badRequest)
	rep["accepter"] = false
	expect(t, poste(app, "request/answer", rep), 403, `{"error":"recent"}`)
	e.reauth(t, a.session, a.auth, a.pk)
	expect(t, poste(S, "request/answer", rep), 403, `{"error":"sorte"}`)
	expect(t, poste(app, "request/answer", rep), 200, `{}`)
	expect(t, poste(app, "request/answer", rep), 404, notFound)
	expect(t, e.do(req{method: "GET", path: "/api/account", hdr: S}), 401, `{"error":"refus"}`)
	w = e.do(req{method: "GET", path: "/api/account", hdr: app})
	if d := jsonOf(t, w); d["demande"] != nil || d["cle_a_changer"] != true || d["attend"] != false {
		t.Fatal(w.Body.String())
	}

	b := e.inscrire(t, "203.0.113.153:1", "zoe")
	S = navigateur(e.ouvrirSite(t, ip, b.aR))
	expect(t, poste(S, "phone/close", map[string]any{"passkey": false}), 403, `{"error":"attente"}`)
	expect(t, poste(S, "reauth/key", map[string]any{"a_r": a.aR}), 403, `{"error":"identifiants"}`)
	expect(t, poste(S, "reauth/key", map[string]any{"a_r": b.aR}), 200, `{}`)
	expect(t, poste(S, "phone/close", map[string]any{"passkey": false}), 403, `{"error":"attente"}`) // la clé deux fois
	e.reauth(t, S["X-Shh-Session"], b.auth, b.pk)
	expect(t, poste(S, "request", map[string]any{"geste": "telephone"}), 200, `{"demande":null}`)
	expect(t, poste(S, "phone/close", map[string]any{"passkey": false}), 200, `{}`)
	expect(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(b.session)}), 401, `{"error":"effacer"}`)
}

// 401 disparu : compte effacé faute d'usage ; signout acquitte, puis le jeton n'est plus qu'inconnu.
func TestSessionDisparue(t *testing.T) {
	e := newEnvCompte(t)
	j := rnd(32)
	tv := sha256.Sum256(j)
	if _, err := e.cdb.Exec(`INSERT INTO a_effacer(t_v, supprime, lots) VALUES(?, 2, 0)`, tv[:]); err != nil {
		t.Fatal(err)
	}
	S := map[string]string{"X-Shh-Session": enc.EncodeToString(j)}
	etat := req{method: "GET", path: "/api/account", hdr: S}
	expect(t, e.do(etat), 401, `{"error":"disparu"}`)
	expect(t, e.do(req{method: "POST", path: "/api/account/signout", hdr: S, body: []byte(`{}`)}), 200, `{}`)
	expect(t, e.do(etat), 401, `{"error":"session"}`)
}
