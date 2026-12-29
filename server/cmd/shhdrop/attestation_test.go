package main

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"

	"github.com/skoow/shhdrop/server/internal/attestation"
	"github.com/skoow/shhdrop/server/internal/config"
)

// Réglages du serveur → vérification : un vrai jeton Play Integrity (clés du test) passe, la version
// minimale s'applique ; clé AES mal protégée : refus de démarrer.
func TestAttestationDe(t *testing.T) {
	if a, err := attestationDe(config.Config{}); a != nil || err != nil {
		t.Fatal("éteinte par défaut", a, err)
	}
	k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	aes := bytes.Repeat([]byte{5}, 32)
	f := filepath.Join(t.TempDir(), "play")
	if err := os.WriteFile(f, aes, 0o400); err != nil {
		t.Fatal(err)
	}
	cfg := config.Config{Attestation: "exigee", AppleAppIDs: []string{"ABCDE12345.fr.exemple.app"}, AndroidPaquet: "fr.exemple.app",
		AndroidEmpreintes: []string{strings.TrimSuffix(strings.Repeat("AB:", 32), ":")}, PlayCleFile: f, PlayClePublique: &k.PublicKey}
	now, d := time.Now(), sha256.Sum256([]byte("d"))
	b64 := base64.RawURLEncoding.EncodeToString
	charge, _ := json.Marshal(map[string]any{
		"requestDetails": map[string]any{"requestPackageName": "fr.exemple.app", "nonce": b64(d[:]), "timestampMillis": strconv.FormatInt(now.UnixMilli(), 10)},
		"appIntegrity": map[string]any{"appRecognitionVerdict": "PLAY_RECOGNIZED", "packageName": "fr.exemple.app", "versionCode": "10040203",
			"certificateSha256Digest": []string{b64(bytes.Repeat([]byte{0xab}, 32))}},
		"deviceIntegrity": map[string]any{"deviceRecognitionVerdict": []string{"MEETS_DEVICE_INTEGRITY"}}})
	s, _ := jose.NewSigner(jose.SigningKey{Algorithm: jose.ES256, Key: k}, nil)
	jws, _ := s.Sign(charge)
	signe, _ := jws.CompactSerialize()
	c, _ := jose.NewEncrypter(jose.A256GCM, jose.Recipient{Algorithm: jose.A256KW, Key: aes}, nil)
	jwe, _ := c.Encrypt([]byte(signe))
	jeton, _ := jwe.CompactSerialize()
	p := attestation.Preuve{Sorte: "google", Octets: []byte(jeton)}

	a, err := attestationDe(cfg)
	if err != nil || !a.Exigee {
		t.Fatal(a, err)
	}
	if _, err := a.Verifier(p, d, now); err != nil {
		t.Fatal(err)
	}
	if a.Telephone != nil {
		t.Fatal("téléphones suivis sans réglage")
	}
	cfg.Attestation, cfg.AppVersionMin = "mesure", [3]int{1, 5, 0}
	if a, err = attestationDe(cfg); err != nil || a.Exigee {
		t.Fatal("mesure :", a, err)
	}
	if _, err := a.Verifier(p, d, now); err != attestation.ErrVersion {
		t.Fatal("version 1.5.0 :", err)
	}
	if err := os.Chmod(f, 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := attestationDe(cfg); err == nil {
		t.Fatal("clé lisible par tous acceptée")
	}
}

// Bannissement du téléphone (D42-208) : clés lues dans leurs fichiers, refusées si elles sont fausses ou
// lisibles par d'autres ; le message ne montre jamais leur contenu.
func TestTelephoneDe(t *testing.T) {
	ec, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	r, _ := rsa.GenerateKey(rand.Reader, 2048)
	pk8 := func(k any) []byte {
		der, _ := x509.MarshalPKCS8PrivateKey(k)
		return pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der})
	}
	compte, _ := json.Marshal(map[string]string{"client_email": "s@p", "private_key": string(pk8(r))})
	d := t.TempDir()
	poser := func(nom string, b []byte, droits os.FileMode) string {
		p := filepath.Join(d, nom)
		if err := os.WriteFile(p, b, droits); err != nil {
			t.Fatal(err)
		}
		return p
	}
	cfg := config.Config{Attestation: "exigee", AppleAppIDs: []string{"ABCDE12345.fr.exemple.app"}, DeviceCheckCleID: "CLE1234567",
		DeviceCheckCleFile: poser("a", pk8(ec), 0o400), AndroidPaquet: "fr.exemple.app", PlayCompteFile: poser("g", compte, 0o400)}
	a, err := attestationDe(cfg)
	if err != nil || a.Telephone.Apple == nil || a.Telephone.Google == nil {
		t.Fatal(a, err)
	}
	seul := cfg
	seul.PlayCompteFile = ""
	if a, err := attestationDe(seul); err != nil || a.Telephone.Apple == nil || a.Telephone.Google != nil {
		t.Fatal(a, err)
	}
	for nom, fausser := range map[string]func(c *config.Config){
		"clé d'Apple illisible": func(c *config.Config) { c.DeviceCheckCleFile = poser("a1", []byte("SECRET"), 0o400) },
		"compte illisible":      func(c *config.Config) { c.PlayCompteFile = poser("g1", []byte("SECRET"), 0o400) },
		"clé lisible par tous":  func(c *config.Config) { c.DeviceCheckCleFile = poser("a2", pk8(ec), 0o444) },
		"compte trop gros":      func(c *config.Config) { c.PlayCompteFile = poser("g2", bytes.Repeat([]byte("SECRET"), 4000), 0o400) },
		"fichier absent":        func(c *config.Config) { c.PlayCompteFile = filepath.Join(d, "rien") },
	} {
		c := cfg
		fausser(&c)
		if _, err := attestationDe(c); err == nil || strings.Contains(err.Error(), "SECRET") {
			t.Error(nom, err)
		}
	}
}
