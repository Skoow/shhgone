package attestation

import (
	"crypto/ecdsa"
	"encoding/base64"
	"encoding/json"
	"slices"
	"time"

	"github.com/go-jose/go-jose/v4"
)

// ReglagesGoogle : notre app et les deux clés de réponse de la Play Console.
type ReglagesGoogle struct {
	Paquet      string
	Empreintes  [][32]byte // SHA-256 des certificats de signature acceptés
	Cle         []byte     // AES-256, déchiffre les jetons
	ClePublique *ecdsa.PublicKey
}

const (
	// ageMax : 30 min d'inscription et 5 min d'écart d'horloge.
	ageMax    = 35 * time.Minute
	avanceMax = 2 * time.Minute
)

type verdict struct {
	RequestDetails struct {
		RequestPackageName string `json:"requestPackageName"`
		Nonce              string `json:"nonce"`
		TimestampMillis    int64  `json:"timestampMillis,string"`
	} `json:"requestDetails"`
	AppIntegrity struct {
		AppRecognitionVerdict   string   `json:"appRecognitionVerdict"`
		PackageName             string   `json:"packageName"`
		CertificateSha256Digest []string `json:"certificateSha256Digest"`
		VersionCode             int32    `json:"versionCode,string"`
	} `json:"appIntegrity"`
	DeviceIntegrity struct {
		DeviceRecognitionVerdict []string        `json:"deviceRecognitionVerdict"`
		DeviceRecall             json.RawMessage `json:"deviceRecall"`
	} `json:"deviceIntegrity"`
}

// Google vérifie un jeton Play Integrity « classic », déchiffré sur place. marque : premier bit du rappel
// d'appareil (bêta) ; faux s'il est absent ou non évalué.
func Google(jeton string, d [32]byte, r ReglagesGoogle, maintenant time.Time) (version Version, marque bool, err error) {
	e, err := jose.ParseEncryptedCompact(jeton, []jose.KeyAlgorithm{jose.A256KW}, []jose.ContentEncryption{jose.A256GCM})
	if err != nil {
		return Version{}, false, ErrRefusee
	}
	jws, err := e.Decrypt(r.Cle)
	if err != nil {
		return Version{}, false, ErrRefusee
	}
	s, err := jose.ParseSignedCompact(string(jws), []jose.SignatureAlgorithm{jose.ES256})
	if err != nil {
		return Version{}, false, ErrRefusee
	}
	charge, err := s.Verify(r.ClePublique)
	if err != nil {
		return Version{}, false, ErrRefusee
	}
	var v verdict
	if json.Unmarshal(charge, &v) != nil {
		return Version{}, false, ErrRefusee
	}
	req, app := v.RequestDetails, v.AppIntegrity
	age := maintenant.Sub(time.UnixMilli(req.TimestampMillis))
	if req.RequestPackageName != r.Paquet || app.PackageName != r.Paquet ||
		req.Nonce != base64.RawURLEncoding.EncodeToString(d[:]) || age > ageMax || age < -avanceMax ||
		app.AppRecognitionVerdict != "PLAY_RECOGNIZED" || !r.certificat(app.CertificateSha256Digest) || app.VersionCode <= 0 ||
		!slices.Contains(v.DeviceIntegrity.DeviceRecognitionVerdict, "MEETS_DEVICE_INTEGRITY") {
		return Version{}, false, ErrRefusee
	}
	c := int(app.VersionCode)
	return Version{c / 1e7, c / 1e4 % 1e3, c % 1e4 / parCorrectif}, marquee(v.DeviceIntegrity.DeviceRecall), nil
}

// marquee : lu à part, une forme changée par Google ne doit refuser personne.
func marquee(rappel json.RawMessage) bool {
	var r struct {
		Values struct {
			BitFirst bool `json:"bitFirst"`
		} `json:"values"`
	}
	return json.Unmarshal(rappel, &r) == nil && r.Values.BitFirst
}

// certificat : tous les certificats annoncés sont les nôtres, et il y en a un au moins.
func (r *ReglagesGoogle) certificat(annonces []string) bool {
	return len(annonces) > 0 && !slices.ContainsFunc(annonces, func(a string) bool {
		return !slices.ContainsFunc(r.Empreintes, func(e [32]byte) bool {
			return a == base64.RawURLEncoding.EncodeToString(e[:])
		})
	})
}
