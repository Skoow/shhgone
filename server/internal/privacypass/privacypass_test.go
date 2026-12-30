package privacypass

import (
	"bytes"
	"context"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/cloudflare/circl/blindsign/blindrsa"
)

// TestVecteursCommuns : engine/vectors/privacypass.json (produit par le moteur Rust,
// blind-rsa-signatures) rejoué avec circl : même SPKI, même signature aveugle (déterministe),
// jeton accepté.
func TestVecteursCommuns(t *testing.T) {
	b, err := os.ReadFile(filepath.Join("..", "..", "..", "engine", "vectors", "privacypass.json"))
	if err != nil {
		t.Fatal(err)
	}
	var v map[string]string
	json.Unmarshal(b, &v)
	h := func(k string) []byte {
		x, err := hex.DecodeString(v[k])
		if err != nil || len(x) == 0 {
			t.Fatal(k, err)
		}
		return x
	}
	k, err := x509.ParsePKCS8PrivateKey(h("sk_pkcs8_hex"))
	if err != nil {
		t.Fatal(err)
	}
	sk := k.(*rsa.PrivateKey)
	spki, err := SPKI(&sk.PublicKey)
	if err != nil || !bytes.Equal(spki, h("spki_hex")) {
		t.Fatalf("SPKI différente de celle du moteur : %x", spki)
	}
	if kid := sha256.Sum256(spki); !bytes.Equal(kid[:], h("token_key_id_hex")) {
		t.Fatal("token_key_id")
	}
	if !bytes.Equal(Defi(v["issuer_name"]), h("challenge_hex")) {
		t.Fatal("défi")
	}
	req := h("token_request_hex")
	sig, err := blindrsa.NewSigner(sk).BlindSign(req[3:])
	if err != nil || !bytes.Equal(sig, h("token_response_hex")) {
		t.Fatal("signature aveugle différente du moteur", err)
	}
	tok := h("token_hex")
	ver, _ := blindrsa.NewVerifier(blindrsa.SHA384PSSDeterministic, &sk.PublicKey)
	if err := ver.Verify(tok[:98], tok[98:]); err != nil {
		t.Fatal("jeton du moteur refusé :", err)
	}
	d := sha256.Sum256(h("challenge_hex"))
	if !bytes.Equal(tok[34:66], d[:]) || !bytes.Equal(tok[66:98], h("token_key_id_hex")) || binary.BigEndian.Uint16(tok) != TypeJeton {
		t.Fatal("forme du jeton")
	}
}

// Places prises : les suivants attendent et passent tous ; le même compte une deuxième fois et
// une file pleine sont refusés sans attendre ; une demande abandonnée laisse sa place.
func TestFile(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := NouvelleFile()
		n := 0
		compte := func() [16]byte { n++; return [16]byte{byte(n), byte(n >> 8)} }
		taille := func() int { f.mu.Lock(); defer f.mu.Unlock(); return len(f.comptes) }
		occupe := func(ctx context.Context, h [16]byte, attendu time.Duration) {
			t.Helper()
			debut := time.Now()
			if _, err := f.Prendre(ctx, h); err != ErrOccupe || time.Since(debut) != attendu {
				t.Fatalf("%v après %v, attendu ErrOccupe après %v", err, time.Since(debut), attendu)
			}
		}
		var rendre []func()
		premier := compte()
		for _, h := range [][16]byte{premier, compte()} {
			r, err := f.Prendre(t.Context(), h)
			if err != nil {
				t.Fatal(err)
			}
			rendre = append(rendre, r)
		}
		occupe(t.Context(), premier, 0)
		occupe(t.Context(), compte(), attentePlace)
		parti, partir := context.WithTimeout(t.Context(), time.Second)
		defer partir()
		occupe(parti, compte(), time.Second)
		if taille() != placesEmission {
			t.Fatalf("%d comptes dans la file, attendu %d", taille(), placesEmission)
		}
		var passes atomic.Int64
		for taille() < filePlaces {
			h := compte()
			go func() {
				r, err := f.Prendre(t.Context(), h)
				if err != nil {
					t.Error(err)
					return
				}
				time.Sleep(10 * time.Millisecond)
				passes.Add(1)
				r()
			}()
			synctest.Wait()
		}
		occupe(t.Context(), compte(), 0)
		for _, r := range rendre {
			r()
		}
		time.Sleep(attentePlace)
		if passes.Load() != filePlaces-placesEmission || taille() != 0 {
			t.Fatalf("%d passés, %d restés", passes.Load(), taille())
		}
	})
}
