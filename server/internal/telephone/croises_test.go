package telephone

import (
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// Google refuse le jeton d'accès (401) : la demande suivante en prend un neuf.
func TestCroisesGoogleAccesRefuse(t *testing.T) {
	cle, err := rsa.GenerateKey(rand.Reader, 2048)
	verifier(t, err)
	n := 0
	f := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/oauth" {
			n++
			fmt.Fprintf(w, `{"access_token":"a%d","expires_in":3600}`, n)
			return
		}
		if r.Header.Get("Authorization") == "Bearer a1" {
			w.WriteHeader(401)
			return
		}
		w.Write([]byte(`{}`))
	}))
	defer f.Close()
	compte, _ := json.Marshal(map[string]string{"client_email": "x@y", "private_key_id": "k", "private_key": string(pemDe(t, cle))})
	g, err := NouveauGoogle(compte, "app")
	verifier(t, err)
	g.Base, g.OAuth = f.URL, f.URL+"/oauth"
	g.marquer("bon", true, quand)
	if err := g.marquer("bon", true, quand.Add(30*time.Minute)); err != nil {
		t.Error("jeton d'accès périmé gardé :", err)
	}
}
