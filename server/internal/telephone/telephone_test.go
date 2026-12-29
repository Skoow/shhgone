package telephone

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/attestation"
)

var quand = time.Date(2027, 1, 15, 12, 0, 0, 0, time.UTC)

func verifier(t testing.TB, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func pemDe(t testing.TB, cle any) []byte {
	t.Helper()
	der, err := x509.MarshalPKCS8PrivateKey(cle)
	verifier(t, err)
	return pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der})
}

// lireJWT : en-tête et corps d'un JWT, et ce que sa signature couvre.
func lireJWT(t testing.TB, s string) (entete, corps map[string]any, h [32]byte, sig []byte) {
	t.Helper()
	p := strings.Split(s, ".")
	if len(p) != 3 {
		t.Fatalf("JWT %q", s)
	}
	for i, v := range []*map[string]any{&entete, &corps} {
		b, err := base64.RawURLEncoding.DecodeString(p[i])
		verifier(t, err)
		verifier(t, json.Unmarshal(b, v))
	}
	sig, err := base64.RawURLEncoding.DecodeString(p[2])
	verifier(t, err)
	return entete, corps, sha256.Sum256([]byte(p[0] + "." + p[1])), sig
}

type reponse struct {
	code  int
	corps string
}

func TestApple(t *testing.T) {
	cle, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	verifier(t, err)
	var rep reponse
	var chemin string
	var corps map[string]any
	jwts, transactions := map[string]bool{}, map[any]bool{}
	f := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		jwt, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		jwts[jwt] = true
		e, c, h, sig := lireJWT(t, jwt)
		if !reflect.DeepEqual(e, map[string]any{"alg": "ES256", "kid": "CLE1234567"}) || c["iss"] != "ABCDE12345" || len(c) != 2 || len(sig) != 64 ||
			!ecdsa.Verify(&cle.PublicKey, h[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
			t.Errorf("JWT : %v %v", e, c)
		}
		chemin, corps = r.Method+" "+r.URL.Path, nil
		b, _ := io.ReadAll(r.Body)
		verifier(t, json.Unmarshal(b, &corps))
		transactions[corps["transaction_id"]] = true
		w.WriteHeader(rep.code)
		io.WriteString(w, rep.corps)
	}))
	defer f.Close()
	a, err := NouvelApple(pemDe(t, cle), "CLE1234567", "ABCDE12345")
	verifier(t, err)
	if a.Base != "https://api.devicecheck.apple.com" {
		t.Fatal("adresse", a.Base)
	}
	a.Base = f.URL
	m := &Marques{Apple: a}
	jeton := []byte{0xfb, 0xff, 1}
	p := attestation.Preuve{Sorte: "apple", Telephone: jeton}

	for _, c := range []struct {
		rep   reponse
		banni bool
		err   error
	}{
		{reponse{200, `{"bit0":true,"bit1":false,"last_update_time":"2027-01"}`}, true, nil},
		{reponse{200, `{"bit0":false,"bit1":true,"last_update_time":"2027-01"}`}, false, nil},
		{reponse{200, `Bit State Not Found`}, false, nil},
		{reponse{200, `{}`}, false, ErrIndisponible},
		{reponse{200, `{"bit0":`}, false, ErrIndisponible},
		{reponse{400, `Bad Device Token`}, false, attestation.ErrRefusee},
		{reponse{401, `Invalid Authorization Token`}, false, ErrIndisponible},
		{reponse{429, ``}, false, ErrIndisponible},
		{reponse{500, ``}, false, ErrIndisponible},
		{reponse{302, ``}, false, ErrIndisponible},
	} {
		rep = c.rep
		if b, err := m.Banni(p, true, quand); b != c.banni || err != c.err {
			t.Errorf("%v : %v, %v", c.rep, b, err)
		}
	}
	if chemin != "POST /v1/query_two_bits" || corps["device_token"] != "+/8B" || corps["timestamp"] != float64(quand.UnixMilli()) || len(corps) != 3 {
		t.Error(chemin, corps)
	}
	if len(jwts) != 1 {
		t.Error("un JWT par requête :", len(jwts))
	}
	rep = reponse{200, ""}
	for _, banni := range []bool{true, false} {
		verifier(t, m.Marquer(p, banni, quand.Add(41*time.Minute)))
		if chemin != "POST /v1/update_two_bits" || corps["bit0"] != banni || len(corps) != 4 {
			t.Error(chemin, corps)
		}
	}
	if len(jwts) != 2 {
		t.Error("JWT périmé gardé :", len(jwts))
	}
	if len(transactions) != 12 {
		t.Error("identifiants de transaction répétés :", len(transactions))
	}

	// Sans jeton : refusé avant toute requête.
	chemin = ""
	if _, err := m.Banni(attestation.Preuve{Sorte: "apple"}, false, quand); err != ErrAbsent || chemin != "" {
		t.Error("sans jeton :", err, chemin)
	}
	// Plateforme pas réglée : rien n'est demandé, rien n'est refusé.
	for _, sorte := range []string{"apple", "google"} {
		b, err := (&Marques{}).Banni(attestation.Preuve{Sorte: sorte}, true, quand)
		if b || err != nil || (&Marques{}).Marquer(attestation.Preuve{Sorte: sorte}, true, quand) != nil {
			t.Error(sorte, b, err)
		}
	}
	f.Close()
	if _, err := m.Banni(p, false, quand); err != ErrIndisponible {
		t.Error("serveur éteint :", err)
	}
}

// Apple ne répond pas : délai court.
func TestDelai(t *testing.T) {
	garde := client.Timeout
	defer func() { client.Timeout = garde }()
	if garde > 3*time.Second {
		t.Error("délai", garde)
	}
	client.Timeout = 50 * time.Millisecond
	fin := make(chan struct{})
	f := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { <-fin }))
	defer f.Close()
	defer close(fin)
	cle, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	a, err := NouvelApple(pemDe(t, cle), "CLE1234567", "ABCDE12345")
	verifier(t, err)
	a.Base = f.URL
	if _, err := (&Marques{Apple: a}).Banni(attestation.Preuve{Sorte: "apple", Telephone: []byte{1}}, false, quand); err != ErrIndisponible {
		t.Fatal(err)
	}
}

func compteDeService(t testing.TB, cle any, mail string) []byte {
	b, err := json.Marshal(map[string]string{"type": "service_account", "client_email": mail, "private_key_id": "k1",
		"private_key": string(pemDe(t, cle)), "token_uri": "https://ailleurs.exemple"})
	verifier(t, err)
	return b
}

func TestGoogle(t *testing.T) {
	cle, err := rsa.GenerateKey(rand.Reader, 2048)
	verifier(t, err)
	oauth, ecriture := 0, reponse{200, "{}"}
	var recu string
	f := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/token":
			oauth++
			if r.FormValue("grant_type") != "urn:ietf:params:oauth:grant-type:jwt-bearer" {
				t.Error("grant_type", r.Form)
			}
			e, c, h, sig := lireJWT(t, r.FormValue("assertion"))
			if !reflect.DeepEqual(e, map[string]any{"alg": "RS256", "typ": "JWT", "kid": "k1"}) || rsa.VerifyPKCS1v15(&cle.PublicKey, crypto.SHA256, h[:], sig) != nil ||
				!reflect.DeepEqual(c, map[string]any{"iss": "s@p.iam.gserviceaccount.com", "scope": "https://www.googleapis.com/auth/playintegrity",
					"aud": "https://oauth2.googleapis.com/token", "iat": c["iat"], "exp": c["iat"].(float64) + 3600}) {
				t.Errorf("JWT : %v %v", e, c)
			}
			io.WriteString(w, `{"access_token":"acces","expires_in":3599,"token_type":"Bearer"}`)
		case "/v1/fr.exemple.app/deviceRecall:write":
			b, _ := io.ReadAll(r.Body)
			recu = r.Method + " " + r.Header.Get("Authorization") + " " + string(b)
			w.WriteHeader(ecriture.code)
			io.WriteString(w, ecriture.corps)
		default:
			t.Error(r.URL.Path)
		}
	}))
	defer f.Close()
	g, err := NouveauGoogle(compteDeService(t, cle, "s@p.iam.gserviceaccount.com"), "fr.exemple.app")
	verifier(t, err)
	if g.Base != "https://playintegrity.googleapis.com" || g.OAuth != "https://oauth2.googleapis.com/token" {
		t.Fatal("adresses", g.Base, g.OAuth)
	}
	g.Base, g.OAuth = f.URL, f.URL+"/token"
	m := &Marques{Google: g}
	p := attestation.Preuve{Sorte: "google", Octets: []byte("a.b.c")}
	for _, vu := range []bool{true, false} { // lue dans le verdict, sans requête
		if b, err := m.Banni(p, vu, quand); b != vu || err != nil || oauth != 0 {
			t.Error(vu, b, err, oauth)
		}
	}
	for _, banni := range []string{"true", "false"} {
		verifier(t, m.Marquer(p, banni == "true", quand))
		if recu != `POST Bearer acces {"integrityToken":"a.b.c","newValues":{"bitFirst":`+banni+`}}` {
			t.Error(recu)
		}
	}
	if oauth != 1 {
		t.Error("jeton d'accès redemandé :", oauth)
	}
	verifier(t, m.Marquer(p, true, quand.Add(time.Hour)))
	if oauth != 2 {
		t.Error("jeton d'accès périmé gardé")
	}
	for _, code := range []int{400, 403, 500} {
		ecriture.code = code
		if err := m.Marquer(p, true, quand); err != ErrIndisponible {
			t.Error(code, err)
		}
	}
	g, _ = NouveauGoogle(compteDeService(t, cle, "s@p"), "fr.exemple.app")
	g.OAuth = f.URL + "/token/refuse"
	f.Config.Handler = http.NotFoundHandler()
	if err := (&Marques{Google: g}).Marquer(p, true, quand); err != ErrIndisponible {
		t.Error("jeton d'accès refusé :", err)
	}
}

func TestClesRefusees(t *testing.T) {
	p256, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	p384, _ := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	r, _ := rsa.GenerateKey(rand.Reader, 2048)
	for nom, b := range map[string][]byte{"vide": nil, "texte": []byte("x"), "P-384": pemDe(t, p384), "RSA": pemDe(t, r)} {
		if _, err := NouvelApple(b, "CLE1234567", "ABCDE12345"); err == nil {
			t.Error("Apple,", nom)
		}
	}
	for nom, b := range map[string][]byte{"vide": nil, "objet vide": []byte("{}"), "ECDSA": compteDeService(t, p256, "s@p"), "sans adresse": compteDeService(t, r, "")} {
		if _, err := NouveauGoogle(b, "fr.exemple.app"); err == nil {
			t.Error("Google,", nom)
		}
	}
}
