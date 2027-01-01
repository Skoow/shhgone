package api

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/attestation"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/compte/webauthntest"
	"github.com/skoow/shhdrop/server/internal/telephone"
)

// fauxMagasins : Apple et Google simulés. Un jeton d'iPhone s'écrit « téléphone:n » ; marques retient
// les téléphones marqués chez Apple, ecrits les écritures reçues par Google.
type fauxMagasins struct {
	mu      sync.Mutex
	marques map[string]bool
	appels  int
	panne   string // début du chemin en panne
	ecrits  []string
}

func (f *fauxMagasins) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.appels++
	if f.panne != "" && strings.HasPrefix(r.URL.Path, f.panne) {
		w.WriteHeader(500)
		return
	}
	var c struct {
		Jeton string          `json:"device_token"`
		Bit0  bool            `json:"bit0"`
		Bits  json.RawMessage `json:"newValues"`
	}
	if r.URL.Path == "/token" {
		io.WriteString(w, `{"access_token":"a","expires_in":3600}`)
		return
	}
	json.NewDecoder(r.Body).Decode(&c)
	b, _ := base64.StdEncoding.DecodeString(c.Jeton)
	tel, _, _ := strings.Cut(string(b), ":")
	switch r.URL.Path {
	case "/v1/query_two_bits":
		m, connu := f.marques[tel]
		if !connu {
			io.WriteString(w, "Bit State Not Found")
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"bit0": m, "bit1": false, "last_update_time": "2026-12"})
	case "/v1/update_two_bits":
		f.marques[tel] = c.Bit0
	case "/v1/fr.exemple.app/deviceRecall:write":
		f.ecrits = append(f.ecrits, string(c.Bits))
		io.WriteString(w, "{}")
	default:
		w.WriteHeader(404)
	}
}

func pemPKCS8(t testing.TB, cle any) []byte {
	t.Helper()
	der, err := x509.MarshalPKCS8PrivateKey(cle)
	if err != nil {
		t.Fatal(err)
	}
	return pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der})
}

func newEnvTelephone(t testing.TB, exigee bool) (envCompte, *fauxMagasins) {
	t.Helper()
	f := &fauxMagasins{marques: map[string]bool{}}
	srv := httptest.NewServer(f)
	t.Cleanup(srv.Close)
	a, err := telephone.NouvelApple(pemPKCS8(t, nouvelleCle()), "CLE1234567", "ABCDE12345")
	if err != nil {
		t.Fatal(err)
	}
	r, _ := rsa.GenerateKey(rand.Reader, 2048)
	g, err := telephone.NouveauGoogle(mustJSON(map[string]string{"client_email": "s@p", "private_key": string(pemPKCS8(t, r))}), "fr.exemple.app")
	if err != nil {
		t.Fatal(err)
	}
	a.Base, g.Base, g.OAuth = srv.URL, srv.URL, srv.URL+"/token"
	return newEnvAttestation(t, &compte.Attestation{Exigee: exigee, Verifier: verifierTest,
		Telephone: &telephone.Marques{Apple: a, Google: g}}), f
}

func nouvelleCle() *ecdsa.PrivateKey {
	k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	return k
}

// iphone, android : la preuve jointe pour ce jeton d'étape.
func iphone(jeton string, k *ecdsa.PrivateKey, tel, levee string) map[string]string {
	j, _ := enc.DecodeString(jeton)
	d := attestation.Defi(j, cleAppareil(k), []byte(tel))
	return map[string]string{"sorte": "apple", "preuve": enc.EncodeToString(d[:]), "telephone": enc.EncodeToString([]byte(tel)), "levee": levee}
}

func android(jeton string, k *ecdsa.PrivateKey, marque, levee string) map[string]string {
	j, _ := enc.DecodeString(jeton)
	d := attestation.Defi(j, cleAppareil(k), nil)
	return map[string]string{"sorte": "google", "preuve": enc.EncodeToString(append(d[:], marque...)), "levee": levee}
}

// nouveau : une inscription commencée depuis un téléphone (clé d'appareil neuve) ; finir : signup/finish
// avec cette preuve, autant de fois qu'on veut.
type nouveau struct {
	e         envCompte
	cle       *ecdsa.PrivateKey
	etape, aR string
	corps     map[string]any
	auth      *webauthntest.Authentificateur
	pk        *webauthntest.Passkey
}

func (e envCompte) commencer(t testing.TB, pseudo string) nouveau {
	t.Helper()
	n := nouveau{e: e, cle: nouvelleCle(), auth: webauthntest.Nouveau(webauthntest.ES256)}
	etape, opts := e.debutInscription(t, remoteA)
	cred, pk, err := n.auth.Creer(opts, origineCompte, "")
	if err != nil {
		t.Fatal(err)
	}
	r := rnd(32)
	n.etape, n.pk, n.aR = etape, pk, enc.EncodeToString(r)
	n.corps = appareil(n.cle, corpsFin(etape, cred, pseudo, r))
	return n
}

func (n nouveau) finir(preuve any) *httptest.ResponseRecorder {
	n.corps["attestation"] = preuve
	return n.e.do(req{method: "POST", path: "/api/account/signup/finish", remote: remoteA, body: mustJSON(n.corps)})
}

func (n nouveau) recup(t testing.TB) *httptest.ResponseRecorder {
	t.Helper()
	m := map[string]any{"a_r": n.aR, "persistante": false}
	alt, shown := n.e.captchaFor(t, remoteA)
	m["altcha"], m["hp"], m["shown_at"] = alt, "", shown
	return n.e.do(req{method: "POST", path: "/api/account/recovery", remote: remoteA, body: mustJSON(appareil(n.cle, m))})
}

func (n nouveau) connexion(t testing.TB) *httptest.ResponseRecorder {
	t.Helper()
	w := n.e.do(req{method: "POST", path: "/api/account/signin/begin", remote: remoteA, body: []byte(`{}`)})
	var d struct {
		Etape   string
		Options json.RawMessage
	}
	json.Unmarshal(w.Body.Bytes(), &d)
	cred, err := n.auth.Obtenir(d.Options, origineCompte, n.pk)
	if err != nil {
		t.Fatal(err)
	}
	return n.e.do(req{method: "POST", path: "/api/account/signin/finish", remote: remoteA, body: mustJSON(n.e.preuve(t, remoteA,
		appareil(n.cle, map[string]any{"etape": d.Etape, "credential": json.RawMessage(cred), "persistante": false})))})
}

func (e envCompte) marquer(jeton string, k *ecdsa.PrivateKey, preuve any) *httptest.ResponseRecorder {
	return e.do(req{method: "POST", path: "/api/account/ban/phone", remote: remoteA, body: mustJSON(map[string]any{
		"jeton": jeton, "appareil": appareil(k, map[string]any{"etape": jeton})["appareil"], "attestation": preuve})})
}

func (e envCompte) bannirH(t testing.TB, w *httptest.ResponseRecorder) string {
	t.Helper()
	var r struct{ H string }
	json.Unmarshal(w.Body.Bytes(), &r)
	h, _ := enc.DecodeString(r.H)
	b, err := e.svc.Bannir([16]byte(h), 6)
	if err != nil {
		t.Fatal(err)
	}
	return b.ID
}

func (e envCompte) lever(t testing.TB, id string) {
	t.Helper()
	if _, err := e.svc.LeverBan(id); err != nil {
		t.Fatal(err)
	}
}

// jetonBan : le jeton donné avec la réponse « banni ».
func jetonBan(t *testing.T, w *httptest.ResponseRecorder) string {
	t.Helper()
	expect(t, w, 403, "")
	m := jsonOf(t, w)
	j, _ := m["jeton"].(string)
	if m["error"] != "banni" || len(j) != 43 {
		t.Fatal(w.Body.String())
	}
	return j
}

const (
	telBanni = `{"error":"telephone_banni"}`
	inconnu  = `{"error":"not_found"}`
)

// Du bannissement du compte à celui du téléphone, puis à la levée (D42-208), sur un iPhone.
func TestTelephoneBanniApple(t *testing.T) {
	e, f := newEnvTelephone(t, true)
	lea := e.commencer(t, "lea")
	// Sans jeton, ou avec celui d'un autre téléphone, que la preuve ne couvre pas : Apple n'est pas interrogé.
	expect(t, lea.finir(android(lea.etape, lea.cle, "v", "")), 403, "")
	sans := iphone(lea.etape, lea.cle, "", "")
	delete(sans, "telephone")
	expect(t, lea.finir(sans), 403, requise)
	autre := iphone(lea.etape, lea.cle, "A:jeton-1", "")
	autre["telephone"] = enc.EncodeToString([]byte("B:jeton-1"))
	expect(t, lea.finir(autre), 403, refusee)
	if f.appels != 0 || compter(t, e, "comptes") != 0 {
		t.Fatal(f.appels, "appels")
	}
	w := lea.finir(iphone(lea.etape, lea.cle, "A:jeton-1", ""))
	expect(t, w, 201, "")
	if f.appels != 1 {
		t.Fatal(f.appels, "appels")
	}

	// Compte pas banni : aucun jeton, rien à marquer, même en demandant.
	r := lea.recup(t)
	expect(t, r, 200, "")
	if _, y := jsonOf(t, r)["jeton"]; y {
		t.Fatal("jeton pour un compte pas banni")
	}
	expect(t, e.marquer(lea.etape, lea.cle, iphone(lea.etape, lea.cle, "A:jeton-2", "")), 404, inconnu)
	eva := e.commencer(t, "eva")
	expect(t, e.marquer(eva.etape, eva.cle, iphone(eva.etape, eva.cle, "A:jeton-2", "")), 404, inconnu)

	id := e.bannirH(t, w)
	j := jetonBan(t, lea.connexion(t))
	expect(t, e.marquer(j, lea.cle, iphone(lea.etape, lea.cle, "A:jeton-1", "")), 403, refusee) // preuve rejouée
	expect(t, e.marquer(j, lea.cle, iphone(j, lea.cle, "A:jeton-3", "")), 404, inconnu)         // jeton déjà servi
	if len(f.marques) != 0 {
		t.Fatal("marqué sans preuve juste", f.marques)
	}
	j = jetonBan(t, lea.recup(t))
	f.panne = "/v1/update"
	expect(t, e.marquer(j, lea.cle, iphone(j, lea.cle, "A:jeton-3", "")), 503, "")
	f.panne = ""
	j = jetonBan(t, lea.recup(t))
	expect(t, e.marquer(j, lea.cle, iphone(j, lea.cle, "A:jeton-3", "")), 204, "")
	if !f.marques["A"] {
		t.Fatal("téléphone pas marqué")
	}
	// Déjà marqué : pas compté une fois de plus.
	j = jetonBan(t, lea.recup(t))
	expect(t, e.marquer(j, lea.cle, iphone(j, lea.cle, "A:jeton-6", "")), 204, "")

	// App réinstallée (autre clé d'appareil) : ce téléphone est refusé, un autre passe.
	zoe := e.commencer(t, "zoe")
	expect(t, zoe.finir(iphone(zoe.etape, zoe.cle, "A:jeton-4", "")), 403, telBanni)
	expect(t, zoe.finir(iphone(zoe.etape, zoe.cle, "A:jeton-4", id)), 403, telBanni) // pas encore levé
	if compter(t, e, "comptes") != 1 {
		t.Fatal("compte créé")
	}
	// Apple en panne : aucun compte créé, l'étape reste ; les comptes existants ne voient rien.
	f.panne = "/"
	expect(t, eva.finir(iphone(eva.etape, eva.cle, "B:jeton-1", "")), 503, "")
	f.panne = ""
	expect(t, eva.finir(iphone(eva.etape, eva.cle, "B:jeton-1", "")), 201, "")
	f.panne = "/"
	expect(t, eva.recup(t), 200, "")
	expect(t, eva.connexion(t), 200, "")
	f.panne = ""

	// Compte effacé : la passkey bannie permet encore de marquer un autre téléphone.
	if _, err := e.svc.Effacer(e.clk.Now().Add((compte.BlocageJours + 1) * 24 * time.Hour)); err != nil {
		t.Fatal(err)
	}
	lea.cle = nouvelleCle()
	j = jetonBan(t, lea.connexion(t))
	expect(t, e.marquer(j, lea.cle, iphone(j, lea.cle, "C:jeton-1", "")), 204, "")
	j = jetonBan(t, lea.connexion(t))
	e.lever(t, id)
	expect(t, e.marquer(j, lea.cle, iphone(j, lea.cle, "D:jeton-1", "")), 404, inconnu) // levé entre-temps
	if !f.marques["C"] || f.marques["D"] {
		t.Fatal(f.marques)
	}

	// Levé : le numéro du bannissement efface la marque, une fois par téléphone marqué (le raté compris).
	hugo := e.commencer(t, "hugo")
	expect(t, hugo.finir(iphone(hugo.etape, hugo.cle, "A:jeton-5", "")), 403, telBanni)
	expect(t, hugo.finir(iphone(hugo.etape, hugo.cle, "A:jeton-5", "B-0000-0000-00000")), 403, telBanni)
	expect(t, hugo.finir(iphone(hugo.etape, hugo.cle, "A:jeton-5", "x")), 403, telBanni)
	f.panne = "/v1/update"
	for range 4 { // une panne ne coûte aucune levée
		expect(t, hugo.finir(iphone(hugo.etape, hugo.cle, "A:jeton-5", id)), 503, "")
	}
	f.panne = ""
	expect(t, hugo.finir(iphone(hugo.etape, hugo.cle, "A:jeton-5", id)), 201, "")
	if f.marques["A"] {
		t.Fatal("marque gardée")
	}
	for i, pseudo := range []string{"lou", "paco", "noa"} {
		f.marques["C"] = true
		n := e.commencer(t, pseudo)
		w := n.finir(iphone(n.etape, n.cle, "C:jeton-2", id))
		if i < 2 {
			expect(t, w, 201, "")
		} else {
			expect(t, w, 403, telBanni)
		}
	}
	if _, err := e.svc.Effacer(e.clk.Now()); err != nil || compter(t, e, "bans_leves") != 0 {
		t.Fatal("levée épuisée gardée")
	}
	e.rienSurDisque(t, "A:jeton-3", "C:jeton-1", "apple", iphone(j, lea.cle, "D:jeton-1", "")["preuve"])
}

func (e envCompte) rienSurDisque(t *testing.T, textes ...string) {
	t.Helper()
	fichiers, _ := filepath.Glob(filepath.Join(e.dir, "comptes.db*"))
	for _, f := range fichiers {
		octets, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for _, x := range textes {
			if bytes.Contains(octets, []byte(x)) || bytes.Contains(octets, []byte(base64.StdEncoding.EncodeToString([]byte(x)))) {
				t.Errorf("%s contient %q", f, x)
			}
		}
	}
}

// Android : marque lue dans le verdict, écrite par le serveur.
func TestTelephoneBanniGoogle(t *testing.T) {
	e, f := newEnvTelephone(t, true)
	lea := e.commencer(t, "lea")
	w := lea.finir(android(lea.etape, lea.cle, "", ""))
	expect(t, w, 201, "")
	if f.appels != 0 {
		t.Fatal("Google appelé à l'inscription")
	}
	id := e.bannirH(t, w)
	j := jetonBan(t, lea.recup(t))
	expect(t, e.marquer(j, lea.cle, android(j, lea.cle, "", "")), 204, "")
	zoe := e.commencer(t, "zoe")
	expect(t, zoe.finir(android(zoe.etape, zoe.cle, "m", "")), 403, telBanni)
	e.lever(t, id)
	expect(t, zoe.finir(android(zoe.etape, zoe.cle, "m", id)), 201, "")
	if len(f.ecrits) != 2 || f.ecrits[0] != `{"bitFirst":true}` || f.ecrits[1] != `{"bitFirst":false}` {
		t.Fatal(f.ecrits)
	}
}

func (n nouveau) attester(session, tel, levee string) *httptest.ResponseRecorder {
	S := sess(session)
	w := n.e.do(req{method: "POST", path: "/api/account/attest/begin", hdr: S, body: []byte(`{}`)})
	var d struct{ Jeton string }
	json.Unmarshal(w.Body.Bytes(), &d)
	preuve := android(d.Jeton, n.cle, "m", levee)
	if tel != "" {
		preuve = iphone(d.Jeton, n.cle, tel, levee)
	}
	return n.e.do(req{method: "POST", path: "/api/account/attest/finish", hdr: S, body: mustJSON(map[string]any{"jeton": d.Jeton,
		"appareil": appareil(n.cle, map[string]any{"etape": d.Jeton})["appareil"], "attestation": preuve})})
}

func ouverte(t testing.TB, w *httptest.ResponseRecorder) string {
	t.Helper()
	expect(t, w, 200, "")
	return jsonOf(t, w)["session"].(string)
}

// Téléphone marqué : aucun compte existant ne s'y ouvre, ni n'y reste ouvert ; ailleurs, rien ne change.
func TestTelephoneBanniCompteExistant(t *testing.T) {
	e, f := newEnvTelephone(t, true)
	f.marques["A"] = true
	vivante := func(session string) int {
		return e.do(req{method: "GET", path: "/api/account", hdr: sess(session)}).Code
	}
	droit := func(session string) bool {
		j, _ := enc.DecodeString(session)
		c, err := e.svc.Session([32]byte(j))
		return err == nil && e.svc.Attestee(c) == nil
	}
	for pseudo, tel := range map[string]string{"hugo": "A:jeton-2", "zoe": ""} { // iPhone, Android
		n := e.commencer(t, pseudo)
		expect(t, n.finir(iphone(n.etape, n.cle, "B:jeton-1", "")), 201, "")
		chezLui := ouverte(t, n.connexion(t))
		banni := n
		banni.cle = nouvelleCle()
		w := banni.connexion(t)
		expect(t, w, 202, "")
		S := ouverte(t, e.parCode(t, w, chezLui))
		if tel != "" { // panne : la session reste, sans jetons, et l'app réessaie
			f.panne = "/"
			expect(t, banni.attester(S, tel, ""), 503, "")
			f.panne = ""
			if vivante(S) != 200 || droit(S) {
				t.Fatal("panne : session fermée, ou jetons donnés sans réponse d'Apple")
			}
		}
		expect(t, banni.attester(S, tel, ""), 403, telBanni)
		if vivante(S) != 401 {
			t.Fatal("session ouverte sur un téléphone banni")
		}
		// Un seul téléphone à la fois : le sien s'est fermé ; il y revient avec un code du site, et l'app atteste
		// de nouveau.
		site := e.ouvrirSite(t, remoteA, n.aR)
		if c, m := e.reauth(t, site, n.auth, n.pk); c != 200 {
			t.Fatal(m)
		}
		chezLui = ouverte(t, e.parCode(t, n.recup(t), site))
		expect(t, n.attester(chezLui, "B:jeton-3", ""), 204, "")
		if !droit(chezLui) {
			t.Fatal("le compte est gêné sur un autre téléphone")
		}

		// Attesté avant d'être marqué : il perd aussi ses droits, même si l'app rouvre une session
		// sans plus rien prouver.
		f.marques["B"] = true
		expect(t, n.attester(chezLui, "B:jeton-2", ""), 403, telBanni)
		if S := ouverte(t, n.recup(t)); vivante(chezLui) != 401 || droit(S) {
			t.Fatal("droits gardés")
		}
		f.marques["B"] = false
	}
}

// Compte rendu avant son effacement : attest/finish efface la marque avec le numéro.
func TestTelephoneLeveCompteRendu(t *testing.T) {
	e, f := newEnvTelephone(t, true)
	lea := e.commencer(t, "lea")
	w := lea.finir(iphone(lea.etape, lea.cle, "A:jeton-1", ""))
	expect(t, w, 201, "")
	id := e.bannirH(t, w)
	j := jetonBan(t, lea.recup(t))
	expect(t, e.marquer(j, lea.cle, iphone(j, lea.cle, "A:jeton-2", "")), 204, "")
	e.lever(t, id)
	expect(t, lea.attester(ouverte(t, lea.recup(t)), "A:jeton-3", ""), 403, telBanni)
	if S := ouverte(t, lea.recup(t)); !f.marques["A"] {
		t.Fatal("marque effacée sans numéro")
	} else if expect(t, lea.attester(S, "A:jeton-3", id), 204, ""); f.marques["A"] {
		t.Fatal("marque gardée")
	}
}

// Sans réglage, ou en « mesure » : aucune requête sortante, aucun jeton, aucun refus.
func TestTelephoneEteint(t *testing.T) {
	mesure, f := newEnvTelephone(t, false)
	for nom, e := range map[string]envCompte{"mesure": mesure, "éteint": newEnvCompte(t),
		"sans marque": newEnvAttestation(t, &compte.Attestation{Exigee: true, Verifier: verifierTest})} {
		lea := e.commencer(t, "lea")
		w := lea.finir(iphone(lea.etape, lea.cle, "A:jeton-1", ""))
		expect(t, w, 201, "")
		zoe := e.commencer(t, "zoe")
		expect(t, zoe.finir(android(zoe.etape, zoe.cle, "m", "")), 201, "")
		e.bannirH(t, w)
		w = lea.recup(t)
		expect(t, w, 403, "")
		if _, y := jsonOf(t, w)["jeton"]; y {
			t.Error(nom, ": jeton donné")
		}
		expect(t, e.marquer(lea.etape, lea.cle, iphone(lea.etape, lea.cle, "A:jeton-1", "")), 404, inconnu)
	}
	if f.appels != 0 {
		t.Error(f.appels, "requêtes sortantes")
	}
}

func BenchmarkRouteBannirTelephone(b *testing.B) {
	e, _ := newEnvTelephone(b, true)
	lea := e.commencer(b, "lea")
	e.bannirH(b, lea.finir(iphone(lea.etape, lea.cle, "A:jeton-1", "")))
	for i := range b.N {
		b.StopTimer()
		if i%8 == 0 {
			e.clk.Add(time.Hour) // 10 récupérations par heure
		}
		j, _ := jsonOf(b, lea.recup(b))["jeton"].(string)
		b.StartTimer()
		if w := e.marquer(j, lea.cle, iphone(j, lea.cle, "A:jeton-2", "")); w.Code != 204 {
			b.Fatal(i, w.Code, w.Body.String())
		}
	}
}
