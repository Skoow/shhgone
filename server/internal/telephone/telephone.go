// Package telephone pose, efface et lit la marque « banni » d'un téléphone, gardée par Apple (DeviceCheck,
// premier bit) ou Google (rappel d'appareil de Play Integrity, premier bit) : D42-208, conception
// 2026-12-25-attestation-design.md §7. Seule sortie du serveur vers Internet ; aucun identifiant de
// téléphone n'est reçu, et le jeton du téléphone n'est ni gardé ni journalisé.
package telephone

import (
	"bytes"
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
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/attestation"
)

const (
	adresseApple  = "https://api.devicecheck.apple.com"
	adresseGoogle = "https://playintegrity.googleapis.com"
	adresseOAuth  = "https://oauth2.googleapis.com/token"
)

var (
	// ErrAbsent : preuve d'iPhone sans jeton DeviceCheck.
	ErrAbsent = errors.New("jeton du téléphone absent")
	// ErrIndisponible : Apple ou Google en panne, injoignable, ou refuse notre clé.
	ErrIndisponible = errors.New("marque du téléphone indisponible")
)

// client : délai court ; aucune redirection suivie (elle emporterait nos jetons d'accès).
var client = &http.Client{Timeout: 3 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

// Marques : plateformes réglées ; nil : ses téléphones ne sont ni lus ni marqués.
type Marques struct {
	Apple  *Apple
	Google *Google
}

// Banni : le téléphone de p porte la marque. vu : la marque lue dans le verdict de Google
// (attestation.Google). ErrAbsent, attestation.ErrRefusee (jeton refusé par Apple) ou ErrIndisponible.
func (m *Marques) Banni(p attestation.Preuve, vu bool, now time.Time) (bool, error) {
	switch {
	case p.Sorte == "apple" && m.Apple != nil:
		return m.Apple.banni(p.Telephone, now)
	case p.Sorte == "google" && m.Google != nil:
		return vu, nil
	}
	return false, nil
}

// Marquer pose ou efface la marque ; mêmes erreurs que Banni.
func (m *Marques) Marquer(p attestation.Preuve, banni bool, now time.Time) error {
	switch {
	case p.Sorte == "apple" && m.Apple != nil:
		_, err := m.Apple.demander("/v1/update_two_bits", p.Telephone, &banni, now)
		return err
	case p.Sorte == "google" && m.Google != nil:
		return m.Google.marquer(string(p.Octets), banni, now)
	}
	return nil
}

// Apple : clé DeviceCheck de l'équipe.
type Apple struct {
	Base         string
	cleID, equip string
	cle          *ecdsa.PrivateKey
	acces        acces
}

// NouvelApple : p8, fichier de clé téléchargé chez Apple.
func NouvelApple(p8 []byte, cleID, equipe string) (*Apple, error) {
	cle, ok := clePEM(p8).(*ecdsa.PrivateKey)
	if !ok || cle.Curve != elliptic.P256() {
		return nil, errors.New("clé DeviceCheck illisible (fichier .p8 d'Apple attendu)")
	}
	return &Apple{Base: adresseApple, cleID: cleID, equip: equipe, cle: cle}, nil
}

func (a *Apple) banni(jeton []byte, now time.Time) (bool, error) {
	b, err := a.demander("/v1/query_two_bits", jeton, nil, now)
	if err != nil {
		return false, err
	}
	if !bytes.HasPrefix(b, []byte("{")) { // « Bit State Not Found » : jamais marqué
		return false, nil
	}
	var r struct {
		Bit0 *bool `json:"bit0"`
	}
	if json.Unmarshal(b, &r) != nil || r.Bit0 == nil {
		return false, ErrIndisponible
	}
	return *r.Bit0, nil
}

func (a *Apple) demander(chemin string, jeton []byte, bit0 *bool, now time.Time) ([]byte, error) {
	if len(jeton) == 0 {
		return nil, ErrAbsent
	}
	// Apple : un JWT neuf toutes les 20 à 60 minutes.
	jwt, err := a.acces.lire(now, func() (string, time.Duration, error) {
		s, err := signer(map[string]string{"alg": "ES256", "kid": a.cleID}, map[string]any{"iss": a.equip, "iat": now.Unix()},
			func(h []byte) ([]byte, error) {
				r, s, err := ecdsa.Sign(rand.Reader, a.cle, h)
				if err != nil {
					return nil, err
				}
				sig := make([]byte, 64)
				r.FillBytes(sig[:32])
				s.FillBytes(sig[32:])
				return sig, nil
			})
		return s, 40 * time.Minute, err
	})
	if err != nil {
		return nil, err
	}
	code, b, err := poster(a.Base+chemin, jwt, struct {
		Jeton       string `json:"device_token"`
		Transaction string `json:"transaction_id"`
		Quand       int64  `json:"timestamp"`
		Bit0        *bool  `json:"bit0,omitempty"`
	}{base64.StdEncoding.EncodeToString(jeton), rand.Text(), now.UnixMilli(), bit0})
	if code == http.StatusBadRequest {
		return nil, attestation.ErrRefusee
	}
	return b, err
}

// Google : compte de service lié à la Play Console.
type Google struct {
	Base, OAuth         string
	paquet, mail, cleID string
	cle                 *rsa.PrivateKey
	acces               acces
}

// NouveauGoogle : compte, fichier JSON du compte de service ; ses adresses sont ignorées.
func NouveauGoogle(compte []byte, paquet string) (*Google, error) {
	var c struct {
		Mail  string `json:"client_email"`
		CleID string `json:"private_key_id"`
		Cle   string `json:"private_key"`
	}
	err := json.Unmarshal(compte, &c)
	cle, ok := clePEM([]byte(c.Cle)).(*rsa.PrivateKey)
	if err != nil || !ok || c.Mail == "" {
		return nil, errors.New("compte de service illisible (fichier JSON de Google attendu)")
	}
	return &Google{Base: adresseGoogle, OAuth: adresseOAuth, paquet: paquet, mail: c.Mail, cleID: c.CleID, cle: cle}, nil
}

func (g *Google) marquer(jeton string, banni bool, now time.Time) error {
	jwt, err := g.acces.lire(now, func() (string, time.Duration, error) { return g.demanderAcces(now) })
	if err != nil {
		return err
	}
	type bits struct {
		Premier bool `json:"bitFirst"`
	}
	code, _, err := poster(g.Base+"/v1/"+g.paquet+"/deviceRecall:write", jwt, struct {
		Jeton string `json:"integrityToken"`
		Bits  bits   `json:"newValues"`
	}{jeton, bits{banni}})
	if code == http.StatusUnauthorized {
		g.acces.oublier()
	}
	return err
}

func (g *Google) demanderAcces(now time.Time) (string, time.Duration, error) {
	s, err := signer(map[string]string{"alg": "RS256", "typ": "JWT", "kid": g.cleID}, map[string]any{"iss": g.mail,
		"scope": "https://www.googleapis.com/auth/playintegrity", "aud": adresseOAuth, "iat": now.Unix(), "exp": now.Unix() + 3600},
		func(h []byte) ([]byte, error) { return rsa.SignPKCS1v15(nil, g.cle, crypto.SHA256, h) })
	if err != nil {
		return "", 0, err
	}
	_, b, err := envoyer(g.OAuth, "", "application/x-www-form-urlencoded", url.Values{
		"grant_type": {"urn:ietf:params:oauth:grant-type:jwt-bearer"}, "assertion": {s}}.Encode())
	if err != nil {
		return "", 0, err
	}
	var r struct {
		Acces string `json:"access_token"`
		Duree int64  `json:"expires_in"`
	}
	if json.Unmarshal(b, &r) != nil || r.Acces == "" {
		return "", 0, ErrIndisponible
	}
	return r.Acces, time.Duration(r.Duree)*time.Second - time.Minute, nil
}

// acces : jeton d'accès gardé en mémoire jusqu'à fin.
type acces struct {
	mu  sync.Mutex
	v   string
	fin time.Time
}

func (a *acces) lire(now time.Time, neuf func() (string, time.Duration, error)) (string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if now.Before(a.fin) {
		return a.v, nil
	}
	v, duree, err := neuf()
	if err != nil {
		return "", err
	}
	a.v, a.fin = v, now.Add(duree)
	return v, nil
}

// oublier : jeton d'accès refusé, un neuf à la demande suivante.
func (a *acces) oublier() {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.fin = time.Time{}
}

func poster(adresse, jwt string, corps any) (int, []byte, error) {
	b, err := json.Marshal(corps)
	if err != nil {
		return 0, nil, err
	}
	return envoyer(adresse, jwt, "application/json", string(b))
}

// envoyer : réponse 200, sinon ErrIndisponible ; l'erreur d'origine citerait l'adresse demandée.
func envoyer(adresse, jwt, sorte, corps string) (int, []byte, error) {
	r, err := http.NewRequest(http.MethodPost, adresse, strings.NewReader(corps))
	if err != nil {
		return 0, nil, ErrIndisponible
	}
	r.Header.Set("Content-Type", sorte)
	if jwt != "" {
		r.Header.Set("Authorization", "Bearer "+jwt)
	}
	res, err := client.Do(r)
	if err != nil {
		return 0, nil, ErrIndisponible
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, 16<<10))
	if err != nil || res.StatusCode != http.StatusOK {
		return res.StatusCode, nil, ErrIndisponible
	}
	return res.StatusCode, b, nil
}

func signer(entete, corps any, signe func(h []byte) ([]byte, error)) (string, error) {
	e, err1 := json.Marshal(entete)
	c, err2 := json.Marshal(corps)
	b64 := base64.RawURLEncoding.EncodeToString
	s := b64(e) + "." + b64(c)
	h := sha256.Sum256([]byte(s))
	sig, err3 := signe(h[:])
	return s + "." + b64(sig), errors.Join(err1, err2, err3)
}

// clePEM : clé privée PKCS #8, ou nil.
func clePEM(b []byte) any {
	p, _ := pem.Decode(b)
	if p == nil {
		return nil
	}
	k, _ := x509.ParsePKCS8PrivateKey(p.Bytes)
	return k
}
