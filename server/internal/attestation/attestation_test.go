package attestation

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/asn1"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"math/big"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/fxamacker/cbor/v2"
	"github.com/go-jose/go-jose/v4"
)

const appTest = "ABCDE12345.fr.exemple.app"

var (
	maintenant = time.Date(2027, 1, 15, 12, 0, 0, 0, time.UTC)
	dTest      = Defi(bytes.Repeat([]byte{1}, 32), bytes.Repeat([]byte{4}, 65), nil)
)

func verifier(t testing.TB, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func TestDefi(t *testing.T) {
	brut, err := os.ReadFile("../../../engine/vectors/attestation-v1.json")
	verifier(t, err)
	var v struct {
		Cas []struct{ Defi, Cle, Telephone, D string }
	}
	verifier(t, json.Unmarshal(brut, &v))
	if len(v.Cas) == 0 {
		t.Fatal("aucun cas")
	}
	for _, c := range v.Cas {
		defi, _ := hex.DecodeString(c.Defi)
		cle, _ := hex.DecodeString(c.Cle)
		tel, _ := hex.DecodeString(c.Telephone)
		if d := Defi(defi, cle, tel); hex.EncodeToString(d[:]) != c.D {
			t.Errorf("D = %x, attendu %s", d, c.D)
		}
	}
}

// Exemple officiel d'Apple (« Attestation Object Validation Guide »), jusqu'à la racine embarquée.
// Son défi y est mis brut, sans SHA-256.
func TestAppleExempleOfficiel(t *testing.T) {
	b64, err := os.ReadFile("testdata/apple-exemple.b64")
	verifier(t, err)
	objet, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(b64)))
	verifier(t, err)
	d, apps := []byte("example_server_challenge"), []string{"1234567890.com.example.myapp"}
	le21 := time.Date(2026, 4, 21, 12, 0, 0, 0, time.UTC)
	v, err := apple(objet, d, apps, racineApple, le21)
	if err != nil || v != (Version{1, 0, 0}) {
		t.Fatalf("exemple officiel : %v, %v", v, err)
	}
	for nom, f := range map[string]func() error{
		"périmé":     func() error { _, err := apple(objet, d, apps, racineApple, maintenant); return err },
		"autre défi": func() error { _, err := apple(objet, []byte("x"), apps, racineApple, le21); return err },
		"autre app":  func() error { _, err := apple(objet, d, []string{appTest}, racineApple, le21); return err },
	} {
		if f() != ErrRefusee {
			t.Errorf("%s : accepté", nom)
		}
	}
}

// fauxApple : une autorité et un objet d'attestation fabriqués, que chaque cas fausse.
type fauxApple struct {
	rpID      [32]byte
	drapeaux  byte
	compteur  uint32
	aaguid    string
	id        []byte
	extension any
	apres     []byte // après authData
	fin       []byte // après l'objet
	fmt       string
	d         []byte
	oid       asn1.ObjectIdentifier
	autreCA   bool
	unSeul    bool
	surplus   bool
	courbe    elliptic.Curve
}

func (f *fauxApple) objet(t testing.TB) ([]byte, *x509.CertPool) {
	t.Helper()
	ca := func(nom string, parent *x509.Certificate, cleParent *ecdsa.PrivateKey) (*x509.Certificate, *ecdsa.PrivateKey) {
		cle, err := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
		verifier(t, err)
		m := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: nom}, IsCA: true,
			BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign,
			NotBefore: maintenant.Add(-time.Hour), NotAfter: maintenant.Add(time.Hour)}
		if parent == nil {
			parent, cleParent = m, cle
		}
		der, err := x509.CreateCertificate(rand.Reader, m, parent, &cle.PublicKey, cleParent)
		verifier(t, err)
		c, err := x509.ParseCertificate(der)
		verifier(t, err)
		return c, cle
	}
	racine, cleRacine := ca("racine", nil, nil)
	inter, cleInter := ca("intermédiaire", racine, cleRacine)
	if f.autreCA {
		racine, _ = ca("racine", nil, nil)
	}
	cle, err := ecdsa.GenerateKey(f.courbe, rand.Reader)
	verifier(t, err)
	point, err := cle.PublicKey.Bytes()
	verifier(t, err)
	id := sha256.Sum256(point)
	if f.id == nil {
		f.id = id[:]
	}
	auth := append(f.rpID[:], f.drapeaux)
	auth = binary.BigEndian.AppendUint32(auth, f.compteur)
	auth = append(auth, f.aaguid...)
	auth = binary.BigEndian.AppendUint16(auth, uint16(len(f.id)))
	auth = append(auth, f.id...)
	cose, err := cbor.Marshal(map[int]any{1: 2, 3: -7})
	verifier(t, err)
	auth = append(auth, cose...)
	if f.extension != nil {
		e, err := cbor.Marshal(f.extension)
		verifier(t, err)
		auth = append(auth, e...)
	}
	auth = append(auth, f.apres...)
	n := sha256.Sum256(append(bytes.Clone(auth), f.d...))
	ext, err := asn1.Marshal(struct {
		N []byte `asn1:"tag:1,explicit"`
	}{n[:]})
	verifier(t, err)
	der, err := x509.CreateCertificate(rand.Reader, &x509.Certificate{SerialNumber: big.NewInt(2),
		NotBefore: maintenant.Add(-time.Minute), NotAfter: maintenant.Add(time.Minute),
		ExtraExtensions: []pkix.Extension{{Id: f.oid, Value: ext}}}, inter, &cle.PublicKey, cleInter)
	verifier(t, err)
	x5c := [][]byte{der, inter.Raw}
	if f.unSeul {
		x5c = x5c[:1]
	}
	o := map[string]any{"fmt": f.fmt, "authData": auth, "attStmt": map[string]any{"x5c": x5c, "receipt": []byte("reçu")}}
	if f.surplus {
		o["plus"] = 1
	}
	objet, err := cbor.Marshal(o)
	verifier(t, err)
	pool := x509.NewCertPool()
	pool.AddCert(racine)
	return append(objet, f.fin...), pool
}

func appleJuste() *fauxApple {
	return &fauxApple{rpID: sha256.Sum256([]byte(appTest)), drapeaux: 0x40, aaguid: "appattest\x00\x00\x00\x00\x00\x00\x00",
		extension: map[string]any{"apple_bundle_version_01": "1.4.203"}, fmt: "apple-appattest", d: dTest[:],
		oid: asn1.ObjectIdentifier{1, 2, 840, 113635, 100, 8, 2}, courbe: elliptic.P256()}
}

func TestApple(t *testing.T) {
	passe := func(f *fauxApple, d []byte) (Version, error) {
		o, racine := f.objet(t)
		return apple(o, d, []string{"AUTRE12345.x.y", appTest}, racine, maintenant)
	}
	if v, err := passe(appleJuste(), dTest[:]); err != nil || v != (Version{1, 4, 2}) {
		t.Fatalf("objet juste : %v, %v", v, err)
	}
	ancien := appleJuste()
	ancien.extension = nil
	if v, err := passe(ancien, dTest[:]); err != nil || v != (Version{}) {
		t.Fatalf("sans version : %v, %v", v, err)
	}
	for nom, fausser := range map[string]func(*fauxApple){
		"format":                func(f *fauxApple) { f.fmt = "packed" },
		"un seul certificat":    func(f *fauxApple) { f.unSeul = true },
		"champ en plus":         func(f *fauxApple) { f.surplus = true },
		"octets après":          func(f *fauxApple) { f.fin = []byte{0} },
		"autre racine":          func(f *fauxApple) { f.autreCA = true },
		"autre défi":            func(f *fauxApple) { f.d = make([]byte, 32) },
		"extension absente":     func(f *fauxApple) { f.oid = asn1.ObjectIdentifier{1, 2, 840, 113635, 100, 8, 5} },
		"autre clé":             func(f *fauxApple) { f.id = make([]byte, 32) },
		"clé d'une autre sorte": func(f *fauxApple) { f.courbe = elliptic.P384() },
		"autre app":             func(f *fauxApple) { f.rpID[0] ^= 1 },
		"compteur":              func(f *fauxApple) { f.compteur = 1 },
		"essai (develop)":       func(f *fauxApple) { f.aaguid = "appattestdevelop" },
		"essai (sandbox)":       func(f *fauxApple) { f.aaguid = "appattestsandbox" },
		"identifiant court":     func(f *fauxApple) { f.id = []byte{1} },
		"sans clé attestée":     func(f *fauxApple) { f.drapeaux = 0 },
		"suite d'authData":      func(f *fauxApple) { f.apres = []byte{0xa0} },
		"version illisible":     func(f *fauxApple) { f.extension = map[string]any{"apple_bundle_version_01": "1.x"} },
		"version pas un texte":  func(f *fauxApple) { f.extension = map[string]any{"apple_bundle_version_01": 3} },
	} {
		f := appleJuste()
		fausser(f)
		if v, err := passe(f, dTest[:]); err != ErrRefusee || v != (Version{}) {
			t.Errorf("%s : %v, %v", nom, v, err)
		}
	}
	// Heure du serveur hors de la validité du certificat.
	o, racine := appleJuste().objet(t)
	if _, err := apple(o, dTest[:], []string{appTest}, racine, maintenant.Add(2*time.Minute)); err != ErrRefusee {
		t.Error("certificat périmé accepté")
	}
	if _, err := Apple(o, dTest, []string{appTest}, maintenant); err != ErrRefusee {
		t.Error("autorité inconnue acceptée par la racine embarquée")
	}
}

type objet = map[string]any

// fauxGoogle : un verdict et ses deux enveloppes, que chaque cas fausse.
type fauxGoogle struct {
	verdict   objet
	alg       jose.SignatureAlgorithm
	cleSig    any
	algCle    jose.KeyAlgorithm
	enc       jose.ContentEncryption
	cle       any
	signature string // JWS tout fait
}

func (f *fauxGoogle) jeton(t testing.TB) string {
	t.Helper()
	jws := f.signature
	if jws == "" {
		s, err := jose.NewSigner(jose.SigningKey{Algorithm: f.alg, Key: f.cleSig}, nil)
		verifier(t, err)
		charge, err := json.Marshal(f.verdict)
		verifier(t, err)
		o, err := s.Sign(charge)
		verifier(t, err)
		jws, err = o.CompactSerialize()
		verifier(t, err)
	}
	c, err := jose.NewEncrypter(f.enc, jose.Recipient{Algorithm: f.algCle, Key: f.cle}, nil)
	verifier(t, err)
	e, err := c.Encrypt([]byte(jws))
	verifier(t, err)
	r, err := e.CompactSerialize()
	verifier(t, err)
	return r
}

func TestGoogle(t *testing.T) {
	aes := bytes.Repeat([]byte{7}, 32)
	cle, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	verifier(t, err)
	autre, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	verifier(t, err)
	p384, err := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	verifier(t, err)
	empreinte := sha256.Sum256([]byte("certificat"))
	r := ReglagesGoogle{Paquet: "fr.exemple.app", Empreintes: [][32]byte{{9}, empreinte}, Cle: aes, ClePublique: &cle.PublicKey}
	quand := func(d time.Duration) string { return big.NewInt(maintenant.Add(d).UnixMilli()).String() }
	juste := func() *fauxGoogle {
		return &fauxGoogle{alg: jose.ES256, cleSig: cle, algCle: jose.A256KW, enc: jose.A256GCM, cle: aes, verdict: objet{
			"requestDetails": objet{"requestPackageName": r.Paquet, "nonce": base64.RawURLEncoding.EncodeToString(dTest[:]),
				"timestampMillis": quand(-time.Minute)},
			"appIntegrity": objet{"appRecognitionVerdict": "PLAY_RECOGNIZED", "packageName": r.Paquet,
				"certificateSha256Digest": []string{base64.RawURLEncoding.EncodeToString(empreinte[:])}, "versionCode": "10040203"},
			"deviceIntegrity": objet{"deviceRecognitionVerdict": []string{"MEETS_BASIC_INTEGRITY", "MEETS_DEVICE_INTEGRITY"}},
			"accountDetails":  objet{"appLicensingVerdict": "UNLICENSED"},
		}}
	}
	if v, m, err := Google(juste().jeton(t), dTest, r, maintenant); err != nil || m || v != (Version{1, 4, 2}) {
		t.Fatalf("jeton juste : %v, %v, %v", v, m, err)
	}
	// Rappel d'appareil : le premier bit seul compte ; non évalué ou d'une autre forme, aucun refus.
	for _, c := range []struct {
		rappel any
		marque bool
	}{
		{objet{"values": objet{"bitFirst": true, "bitSecond": false, "bitThird": false}, "writeDates": objet{"yyyymmFirst": 202612}}, true},
		{objet{"values": objet{"bitFirst": false, "bitSecond": true, "bitThird": true}, "writeDates": objet{}}, false},
		{objet{"values": objet{}, "writeDates": objet{}}, false},
		{"autre forme", false},
	} {
		f := juste()
		f.verdict["deviceIntegrity"].(objet)["deviceRecall"] = c.rappel
		if _, m, err := Google(f.jeton(t), dTest, r, maintenant); err != nil || m != c.marque {
			t.Errorf("rappel %v : %v, %v", c.rappel, m, err)
		}
	}
	requete := func(k string, v any) func(*fauxGoogle) {
		return func(f *fauxGoogle) { f.verdict["requestDetails"].(objet)[k] = v }
	}
	app := func(k string, v any) func(*fauxGoogle) {
		return func(f *fauxGoogle) { f.verdict["appIntegrity"].(objet)[k] = v }
	}
	sansSignature := func(f *fauxGoogle) {
		charge, _ := json.Marshal(f.verdict)
		b := base64.RawURLEncoding.EncodeToString
		f.signature = b([]byte(`{"alg":"none"}`)) + "." + b(charge) + "."
	}
	for nom, fausser := range map[string]func(*fauxGoogle){
		"signature none":    sansSignature,
		"signature HS256":   func(f *fauxGoogle) { f.alg, f.cleSig = jose.HS256, aes },
		"signature ES384":   func(f *fauxGoogle) { f.alg, f.cleSig = jose.ES384, p384 },
		"autre signataire":  func(f *fauxGoogle) { f.cleSig = autre },
		"clé directe":       func(f *fauxGoogle) { f.algCle = jose.DIRECT },
		"clé A256GCMKW":     func(f *fauxGoogle) { f.algCle = jose.A256GCMKW },
		"contenu CBC":       func(f *fauxGoogle) { f.enc = jose.A256CBC_HS512 },
		"autre clé AES":     func(f *fauxGoogle) { f.cle = make([]byte, 32) },
		"paquet demandeur":  requete("requestPackageName", "fr.autre.app"),
		"nonce":             requete("nonce", base64.RawURLEncoding.EncodeToString(make([]byte, 32))),
		"trop vieux":        requete("timestampMillis", quand(-35*time.Minute-time.Second)),
		"dans le futur":     requete("timestampMillis", quand(2*time.Minute+time.Second)),
		"sans date":         requete("timestampMillis", ""),
		"app inconnue":      app("appRecognitionVerdict", "UNRECOGNIZED_VERSION"),
		"paquet":            app("packageName", "fr.autre.app"),
		"certificat":        app("certificateSha256Digest", []string{base64.RawURLEncoding.EncodeToString(make([]byte, 32))}),
		"deux certificats":  app("certificateSha256Digest", []string{base64.RawURLEncoding.EncodeToString(empreinte[:]), "AAAA"}),
		"sans certificat":   app("certificateSha256Digest", nil),
		"version illisible": app("versionCode", "1.4"),
		"version négative":  app("versionCode", "-1"),
		"téléphone non reconnu": func(f *fauxGoogle) {
			f.verdict["deviceIntegrity"] = objet{"deviceRecognitionVerdict": []string{"MEETS_BASIC_INTEGRITY"}}
		},
		"sans verdict": func(f *fauxGoogle) { f.verdict["deviceIntegrity"] = objet{} },
	} {
		f := juste()
		fausser(f)
		if v, m, err := Google(f.jeton(t), dTest, r, maintenant); err != ErrRefusee || m || v != (Version{}) {
			t.Errorf("%s : %v, %v", nom, v, err)
		}
	}
	if _, _, err := Google("", dTest, r, maintenant); err != ErrRefusee {
		t.Error("jeton vide accepté")
	}
}

func FuzzApple(f *testing.F) {
	o, racine := appleJuste().objet(f)
	f.Add(o)
	f.Fuzz(func(t *testing.T, b []byte) {
		if _, err := apple(b, dTest[:], []string{appTest}, racine, maintenant); err == nil && !bytes.Equal(b, o) {
			// Seul le reçu, non signé pour nous, peut changer sans refus.
			var a, c objetApple
			if cborStrict.Unmarshal(b, &a) != nil || cborStrict.Unmarshal(o, &c) != nil || !bytes.Equal(a.AuthData, c.AuthData) {
				t.Fatal("objet modifié accepté")
			}
		}
	})
}

func FuzzGoogle(f *testing.F) {
	cle, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	verifier(f, err)
	g := &fauxGoogle{verdict: objet{}, alg: jose.ES256, cleSig: cle, algCle: jose.A256KW, enc: jose.A256GCM, cle: make([]byte, 32)}
	f.Add(g.jeton(f))
	r := ReglagesGoogle{Paquet: "fr.exemple.app", Empreintes: [][32]byte{{}}, Cle: make([]byte, 32), ClePublique: &cle.PublicKey}
	f.Fuzz(func(t *testing.T, s string) {
		if _, _, err := Google(s, dTest, r, maintenant); err != ErrRefusee {
			t.Fatal("jeton fabriqué accepté")
		}
	})
}

func BenchmarkApple(b *testing.B) {
	o, racine := appleJuste().objet(b)
	for b.Loop() {
		if _, err := apple(o, dTest[:], []string{appTest}, racine, maintenant); err != nil {
			b.Fatal(err)
		}
	}
}

func TestReglages(t *testing.T) {
	cle, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	verifier(t, err)
	empreinte := sha256.Sum256([]byte("c"))
	g := &ReglagesGoogle{Paquet: "fr.exemple.app", Empreintes: [][32]byte{empreinte}, Cle: make([]byte, 32), ClePublique: &cle.PublicKey}
	jeton := (&fauxGoogle{alg: jose.ES256, cleSig: cle, algCle: jose.A256KW, enc: jose.A256GCM, cle: g.Cle, verdict: objet{
		"requestDetails": objet{"requestPackageName": g.Paquet, "nonce": base64.RawURLEncoding.EncodeToString(dTest[:]),
			"timestampMillis": big.NewInt(maintenant.UnixMilli()).String()},
		"appIntegrity": objet{"appRecognitionVerdict": "PLAY_RECOGNIZED", "packageName": g.Paquet, "versionCode": "10040203",
			"certificateSha256Digest": []string{base64.RawURLEncoding.EncodeToString(empreinte[:])}},
		"deviceIntegrity": objet{"deviceRecognitionVerdict": []string{"MEETS_DEVICE_INTEGRITY"}}}}).jeton(t)
	for _, c := range []struct {
		sorte string
		r     Reglages
		err   error
	}{
		{"google", Reglages{Google: g}, nil},
		{"google", Reglages{Google: g, VersionMin: Version{1, 4, 2}}, nil},
		{"google", Reglages{Google: g, VersionMin: Version{1, 4, 3}}, ErrVersion},
		{"google", Reglages{Apple: []string{appTest}}, ErrRefusee},
		{"apple", Reglages{Google: g, Apple: []string{appTest}}, ErrRefusee},
		{"autre", Reglages{Google: g}, ErrRefusee},
	} {
		if _, err := c.r.Verifier(Preuve{Sorte: c.sorte, Octets: []byte(jeton)}, dTest, maintenant); err != c.err {
			t.Errorf("%s, %v : %v, attendu %v", c.sorte, c.r.VersionMin, err, c.err)
		}
	}
	// Un ancien iPhone ne dit pas la version : pas un refus.
	if err := (Reglages{VersionMin: Version{9, 0, 0}}).minimum(Version{}, nil); err != nil {
		t.Error(err)
	}
}
