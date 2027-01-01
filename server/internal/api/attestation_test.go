package api

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"go/ast"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/attestation"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/compte/webauthntest"
	"github.com/skoow/shhdrop/server/internal/limits"
)

// verifierTest : la preuve juste est D ; D suivi de « m » : verdict d'un téléphone marqué ; de « v » :
// preuve juste d'une app trop ancienne.
func verifierTest(p attestation.Preuve, d [32]byte, _ time.Time) (bool, error) {
	switch {
	case bytes.Equal(p.Octets, d[:]):
		return false, nil
	case bytes.Equal(p.Octets, append(d[:], 'm')):
		return true, nil
	case bytes.Equal(p.Octets, append(d[:], 'v')):
		return false, attestation.ErrVersion
	}
	return false, attestation.ErrRefusee
}

func cleAppareil(k *ecdsa.PrivateKey) []byte {
	b, _ := k.PublicKey.Bytes()
	return b
}

// preuveDe : l'attestation juste de la clé k pour ce jeton d'étape.
func preuveDe(etape string, k *ecdsa.PrivateKey) map[string]string {
	j, _ := enc.DecodeString(etape)
	d := attestation.Defi(j, cleAppareil(k), nil)
	return map[string]string{"sorte": "apple", "preuve": enc.EncodeToString(d[:])}
}

// inscrireAttestee : inscription jusqu'à signup/finish, une réponse par attestation essayée.
func (e envCompte) inscrireAttestee(t *testing.T, pseudo string, essais ...func(etape string) any) (l []*httptest.ResponseRecorder, aR string) {
	t.Helper()
	etape, opts := e.debutInscription(t, remoteA)
	cred, _, err := webauthntest.Nouveau(webauthntest.ES256).Creer(opts, origineCompte, "")
	if err != nil {
		t.Fatal(err)
	}
	r := rnd(32)
	for _, essai := range essais {
		c := corpsFin(etape, cred, pseudo, r)
		if a := essai(etape); a != nil {
			c["attestation"] = a
		}
		l = append(l, e.do(req{method: "POST", path: "/api/account/signup/finish", remote: remoteA, body: mustJSON(c)}))
	}
	return l, enc.EncodeToString(r)
}

func sansPreuve(string) any        { return nil }
func preuveJuste(etape string) any { return preuveDe(etape, appTest) }
func preuveFausse(string) any {
	return map[string]string{"sorte": "google", "preuve": enc.EncodeToString([]byte("PREUVE-FAUSSE"))}
}

func (e envCompte) attMois(t *testing.T) (m int64) {
	t.Helper()
	if err := e.cdb.QueryRow(`SELECT max(att_mois) FROM appareils`).Scan(&m); err != nil {
		t.Fatal(err)
	}
	return m
}

const (
	requise = `{"error":"attestation_requise"}`
	refusee = `{"error":"attestation_refusee"}`
)

func TestAttestationExigee(t *testing.T) {
	e, _ := newEnvAttestation(t, &compte.Attestation{Exigee: true, Verifier: verifierTest}).avecAnnuaire(t, nil)
	forme := func(sorte, preuve string) func(string) any {
		return func(string) any { return map[string]string{"sorte": sorte, "preuve": preuve} }
	}
	l, aR := e.inscrireAttestee(t, "lea", sansPreuve, preuveFausse,
		func(s string) any {
			p := preuveDe(s, appTest)
			b, _ := enc.DecodeString(p["preuve"])
			p["preuve"] = enc.EncodeToString(append(b, 'v'))
			return p
		},
		forme("autre", "AAAA"), forme("apple", ""), forme("apple", enc.EncodeToString(make([]byte, 16<<10+1))), preuveJuste)
	for i, w := range []struct {
		code  int
		corps string
	}{{403, requise}, {403, refusee}, {403, `{"error":"app_outdated"}`}, {400, badRequest}, {400, badRequest}, {400, badRequest}, {201, ""}} {
		expect(t, l[i], w.code, w.corps)
	}
	in := inscrit{h: jsonOf(t, l[6])["h"].(string), session: jsonOf(t, l[6])["session"].(string), aR: aR}

	// Un compte par téléphone ; supprimer le compte libère le téléphone.
	l, _ = e.inscrireAttestee(t, "zoe", preuveJuste)
	expect(t, l[0], 409, `{"error":"telephone_deja_lie"}`)

	ouvert := func(s string, code int, corps string) {
		t.Helper()
		c, _ := corpsEntree("lea", "introuvable")
		c["jour_cle"] = e.clk.Now().Unix() / 86400
		for _, r := range []req{{method: "PUT", path: "/api/directory/entry", body: mustJSON(c)},
			{method: "POST", path: "/api/directory/keypackages", body: mustJSON(map[string]any{"kps": []string{enc.EncodeToString(rnd(2780))}, "dernier_recours": 0})},
			{method: "POST", path: "/api/directory/passes", body: []byte(`{"periode":0,"requetes":[]}`)},
			{method: "POST", path: "/api/directory/space", body: []byte(`{"jour":"2026-11-04","requetes":[]}`)},
			{method: "POST", path: "/api/directory/tokens", body: []byte(`{}`)}} {
			r.hdr = sess(s)
			w := e.do(r)
			if code == 403 {
				expect(t, w, code, corps)
			} else if w.Code == 403 {
				t.Errorf("%s : %s", r.path, w.Body.String())
			}
		}
	}
	ouvert(in.session, 200, "")

	// Attestée en novembre : valable jusqu'à la fin de décembre.
	e.clk.Add(time.Date(2026, 12, 31, 12, 0, 0, 0, time.UTC).Sub(e.clk.Now()))
	s := e.recup(t, remoteA, in)
	ouvert(s, 200, "")
	e.clk.Add(12 * time.Hour)
	s = e.recup(t, remoteA, in)
	ouvert(s, 403, requise)
	// Périmée, elle ne coupe rien d'autre.
	for _, r := range []req{{method: "GET", path: "/api/account"}, {method: "GET", path: "/api/account/export"},
		{method: "GET", path: "/api/account/vault/private"}, {method: "DELETE", path: "/api/directory/entry"}} {
		r.hdr = sess(s)
		expect(t, e.do(r), 200, "")
	}

	debut := func(s string) string {
		t.Helper()
		w := e.do(req{method: "POST", path: "/api/account/attest/begin", hdr: sess(s), body: []byte(`{}`)})
		expect(t, w, 200, "")
		return jsonOf(t, w)["jeton"].(string)
	}
	fin := func(s, jeton string, k *ecdsa.PrivateKey, preuve any) *httptest.ResponseRecorder {
		c := appareil(k, map[string]any{"etape": jeton})
		return e.do(req{method: "POST", path: "/api/account/attest/finish", hdr: sess(s),
			body: mustJSON(map[string]any{"jeton": jeton, "appareil": c["appareil"], "attestation": preuve})})
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/attest/begin", body: []byte(`{}`)}), 401, `{"error":"session"}`)
	j := debut(s)
	expect(t, fin(s, j, appTest, nil), 400, badRequest)
	expect(t, fin(s, j, appTest, preuveFausse("")), 403, refusee)
	expect(t, fin(s, j, appTest, preuveDe(j, appTest)), 404, `{"error":"not_found"}`) // défi déjà servi
	autre, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	j = debut(s)
	expect(t, fin(s, j, autre, preuveDe(j, autre)), 400, badRequest) // pas l'appareil de la session
	j = debut(s)
	e.clk.Add(15 * time.Minute)
	expect(t, fin(s, j, appTest, preuveDe(j, appTest)), 404, `{"error":"not_found"}`) // défi échu
	ouvert(s, 403, requise)
	j = debut(s)
	expect(t, fin(s, j, appTest, preuveDe(j, appTest)), 204, "")
	if m := e.attMois(t); m != time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC).Unix() {
		t.Fatal("att_mois", m)
	}
	ouvert(s, 200, "")
	for range limits.AttestationsParJour - 4 {
		debut(s)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/attest/begin", hdr: sess(s), body: []byte(`{}`)}), 429, "")

	expect(t, e.do(req{method: "POST", path: "/api/account/delete", hdr: sess(e.recup(t, remoteA, in)), body: []byte(`{}`)}), 200, "")
	l, _ = e.inscrireAttestee(t, "zoe", preuveJuste)
	expect(t, l[0], 201, "")
	// Défi d'un autre compte : inconnu.
	zoe := jsonOf(t, l[0])["session"].(string)
	b, _ := e.inscrireAutre(t, "eva", autre)
	j = debut(b)
	expect(t, fin(zoe, j, appTest, preuveDe(j, appTest)), 404, `{"error":"not_found"}`)

	// Rien de l'attestation sur le disque.
	d := attestation.Defi(func() []byte { x, _ := enc.DecodeString(j); return x }(), cleAppareil(appTest), nil)
	fichiers, _ := filepath.Glob(filepath.Join(e.dir, "comptes.db*"))
	for _, f := range fichiers {
		octets, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for _, x := range [][]byte{[]byte("PREUVE-FAUSSE"), d[:], []byte("apple"), []byte("google")} {
			if bytes.Contains(octets, x) {
				t.Errorf("%s contient %q", f, x)
			}
		}
	}
}

// inscrireAutre : un compte attesté depuis un autre téléphone.
func (e envCompte) inscrireAutre(t *testing.T, pseudo string, k *ecdsa.PrivateKey) (session, aR string) {
	t.Helper()
	garde := appTest
	appTest = k
	defer func() { appTest = garde }()
	l, aR := e.inscrireAttestee(t, pseudo, preuveJuste)
	expect(t, l[0], 201, "")
	return jsonOf(t, l[0])["session"].(string), aR
}

// « mesure » : vérifie, compte, garde le mois d'une preuve juste, ne refuse rien.
func TestAttestationMesure(t *testing.T) {
	e, _ := newEnvAttestation(t, &compte.Attestation{Verifier: verifierTest}).avecAnnuaire(t, nil)
	l, _ := e.inscrireAttestee(t, "lea", sansPreuve)
	expect(t, l[0], 201, "")
	l, _ = e.inscrireAttestee(t, "zoe", preuveFausse)
	expect(t, l[0], 201, "")
	if e.attMois(t) != 0 {
		t.Fatal("mois gardé sans preuve juste")
	}
	expect(t, e.do(req{method: "POST", path: "/api/directory/tokens", hdr: sess(jsonOf(t, l[0])["session"].(string)), body: []byte(`{}`)}), 400, "")
	l, _ = e.inscrireAttestee(t, "eva", preuveJuste)
	expect(t, l[0], 201, "")
	if e.attMois(t) == 0 {
		t.Fatal("mois non gardé")
	}
	a, err := e.svc.Agregats()
	if err != nil || a.AttJustes != 1 || a.AttAbsentes != 1 || a.AttRefusees != 1 || a.AttVersions != 0 {
		t.Fatal(a, err)
	}
}

// Éteinte (défaut) : le site s'inscrit sans attestation, les routes n'existent pas.
func TestAttestationEteinte(t *testing.T) {
	e := newEnvCompte(t)
	l, _ := e.inscrireAttestee(t, "lea", preuveFausse)
	expect(t, l[0], 201, "")
	S := sess(jsonOf(t, l[0])["session"].(string))
	expect(t, e.do(req{method: "POST", path: "/api/account/attest/begin", hdr: S, body: []byte(`{}`)}), 404, `{"error":"not_found"}`)
}

// Seules l'inscription et attest/finish lisent une attestation : sur une route anonyme, elle
// relierait un compte à ses recherches et à ses messages (conception §6).
func TestAttestationJamaisLueAilleurs(t *testing.T) {
	vu := map[string]bool{}
	for _, sf := range serverSources(t) {
		ast.Inspect(sf.f, func(n ast.Node) bool {
			if id, ok := n.(*ast.Ident); ok && id.Name == "preuveJSON" {
				vu[filepath.Base(sf.path)] = true
			}
			return true
		})
	}
	if len(vu) != 2 || !vu["handlers_attestation.go"] || !vu["handlers_passkey.go"] {
		t.Fatal("attestation lue dans", vu)
	}
}
