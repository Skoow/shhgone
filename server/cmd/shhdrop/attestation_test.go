package main

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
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
	if err := a.Verifier(p, d, now); err != nil {
		t.Fatal(err)
	}
	cfg.Attestation, cfg.AppVersionMin = "mesure", [3]int{1, 5, 0}
	if a, err = attestationDe(cfg); err != nil || a.Exigee || a.Verifier(p, d, now) != attestation.ErrVersion {
		t.Fatal("mesure, version 1.5.0 :", a, err)
	}
	if err := os.Chmod(f, 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := attestationDe(cfg); err == nil {
		t.Fatal("clé lisible par tous acceptée")
	}
}
