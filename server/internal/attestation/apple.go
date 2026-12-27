package attestation

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/sha256"
	"crypto/x509"
	_ "embed"
	"encoding/asn1"
	"encoding/binary"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/fxamacker/cbor/v2"
)

// Apple App Attestation Root CA, valable jusqu'au 15 mars 2045, SHA-256
// 1cb9823ba28ba6ad2d33a006941de2ae4f513ef1d4e831b9f7e0fa7b6242c932.
//
//go:embed racine-apple.pem
var racinePEM []byte

var racineApple = func() *x509.CertPool {
	p := x509.NewCertPool()
	if !p.AppendCertsFromPEM(racinePEM) {
		panic("racine App Attest illisible")
	}
	return p
}()

var (
	oidNonce   = asn1.ObjectIdentifier{1, 2, 840, 113635, 100, 8, 2}
	aaguid     = []byte("appattest\x00\x00\x00\x00\x00\x00\x00")
	cborStrict = func() cbor.DecMode {
		m, err := cbor.DecOptions{DupMapKey: cbor.DupMapKeyEnforcedAPF, IndefLength: cbor.IndefLengthForbidden,
			TagsMd: cbor.TagsForbidden, ExtraReturnErrors: cbor.ExtraDecErrorUnknownField}.DecMode()
		if err != nil {
			panic(err)
		}
		return m
	}()
)

type objetApple struct {
	Fmt     string `cbor:"fmt"`
	AttStmt struct {
		X5c  [][]byte `cbor:"x5c"`
		Recu []byte   `cbor:"receipt"`
	} `cbor:"attStmt"`
	AuthData []byte `cbor:"authData"`
}

// tailleFixe d'authData : rpIdHash (32), drapeaux (1), compteur (4), aaguid (16), longueur (2) et credentialId (32).
const tailleFixe = 87

// Apple vérifie un objet App Attest de production pour l'une des apps (« TEAMID.identifiant »).
func Apple(objet []byte, d [32]byte, apps []string, maintenant time.Time) (Version, error) {
	return apple(objet, d[:], apps, racineApple, maintenant)
}

func apple(objet, d []byte, apps []string, racine *x509.CertPool, maintenant time.Time) (Version, error) {
	var o objetApple
	if cborStrict.Unmarshal(objet, &o) != nil || o.Fmt != "apple-appattest" || len(o.AttStmt.X5c) != 2 {
		return Version{}, ErrRefusee
	}
	cert, err := x509.ParseCertificate(o.AttStmt.X5c[0])
	if err != nil {
		return Version{}, ErrRefusee
	}
	inter, err := x509.ParseCertificate(o.AttStmt.X5c[1])
	if err != nil {
		return Version{}, ErrRefusee
	}
	inters := x509.NewCertPool()
	inters.AddCert(inter)
	if _, err := cert.Verify(x509.VerifyOptions{Roots: racine, Intermediates: inters, CurrentTime: maintenant,
		KeyUsages: []x509.ExtKeyUsage{x509.ExtKeyUsageAny}}); err != nil {
		return Version{}, ErrRefusee
	}

	a := o.AuthData
	if n := sha256.Sum256(slices.Concat(a, d)); !bytes.Equal(nonce(cert), n[:]) {
		return Version{}, ErrRefusee
	}
	cle, ok := cert.PublicKey.(*ecdsa.PublicKey)
	if !ok || cle.Curve != elliptic.P256() {
		return Version{}, ErrRefusee
	}
	point, err := cle.Bytes()
	if err != nil {
		return Version{}, ErrRefusee
	}
	id := sha256.Sum256(point)
	if len(a) < tailleFixe || a[32]&0x40 == 0 || binary.BigEndian.Uint32(a[33:]) != 0 || !bytes.Equal(a[37:53], aaguid) ||
		binary.BigEndian.Uint16(a[53:]) != 32 || !bytes.Equal(a[55:87], id[:]) {
		return Version{}, ErrRefusee
	}
	if !slices.ContainsFunc(apps, func(app string) bool {
		h := sha256.Sum256([]byte(app))
		return bytes.Equal(a[:32], h[:])
	}) {
		return Version{}, ErrRefusee
	}
	return versionApple(a[tailleFixe:])
}

// nonce : contenu de l'extension d'Apple, SEQUENCE { [1] EXPLICIT OCTET STRING } ; nil si absente ou malformée.
func nonce(cert *x509.Certificate) []byte {
	for _, e := range cert.Extensions {
		if e.Id.Equal(oidNonce) {
			var v struct {
				N []byte `asn1:"tag:1,explicit"`
			}
			if reste, err := asn1.Unmarshal(e.Value, &v); err != nil || len(reste) != 0 {
				return nil
			}
			return v.N
		}
	}
	return nil
}

// versionApple lit la suite d'authData : la clé COSE (déjà prouvée par le certificat), puis les
// extensions. Apple les ajoute sans lever le drapeau ED ; un ancien iOS ne les donne pas.
func versionApple(b []byte) (Version, error) {
	var cose cbor.RawMessage
	b, err := cborStrict.UnmarshalFirst(b, &cose)
	if err != nil {
		return Version{}, ErrRefusee
	}
	if len(b) == 0 {
		return Version{}, nil
	}
	var ext map[string]any
	if cborStrict.Unmarshal(b, &ext) != nil {
		return Version{}, ErrRefusee
	}
	brute, presente := ext["apple_bundle_version_01"]
	if !presente {
		return Version{}, nil
	}
	s, _ := brute.(string)
	nombres := strings.Split(s, ".")
	var v Version
	if len(nombres) > len(v) {
		return Version{}, ErrRefusee
	}
	for i, n := range nombres {
		x, err := strconv.ParseUint(n, 10, 31)
		if err != nil {
			return Version{}, ErrRefusee
		}
		v[i] = int(x)
	}
	v[2] /= parCorrectif
	return v, nil
}
