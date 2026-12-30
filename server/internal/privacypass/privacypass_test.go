package privacypass

import (
	"bytes"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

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

// Une place libre est toujours prise, même si le délai est déjà passé quand la demande reprend la
// main (machine très chargée) : select choisissait au hasard entre la place et le délai.
func TestPlaceLibrePriseApresLeDelai(t *testing.T) {
	p := NouvellesPlaces()
	for i := range 200 {
		if err := p.prendre(0); err != nil {
			t.Fatalf("essai %d : place libre refusée : %v", i, err)
		}
		p.Rendre()
	}
}
