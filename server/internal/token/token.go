// Package token émet et vérifie les jetons signés (spec §7.7).
//
// Jeton = b64u(type ‖ len(id) ‖ id ‖ expiration) "." b64u(HMAC-SHA-256).
// Les jetons ne sont jamais stockés ; la clé vit en mémoire et change à chaque démarrage.
package token

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"strings"
	"time"
)

// Types de jetons.
const (
	CaptchaShown byte = 'c'
	// FichierEnvoi, FichierLecture : segments d'un fichier de la messagerie.
	FichierEnvoi   byte = 'e'
	FichierLecture byte = 'l'
	// MomentEnvoi, MomentLecture : segments d'un Moment public.
	MomentEnvoi   byte = 'm'
	MomentLecture byte = 'n'
	// PhotoEnvoi : photos d'un signalement.
	PhotoEnvoi byte = 'p'
)

// ErrInvalid : jeton malformé, falsifié, expiré ou destiné à autre chose.
var ErrInvalid = errors.New("jeton invalide")

const maxTokenLen = 1024

var b64 = base64.RawURLEncoding.Strict()

type Signer struct {
	key []byte
	now func() time.Time
}

// New prend une clé aléatoire d'au moins 32 octets.
func New(key []byte, now func() time.Time) *Signer {
	if len(key) < 32 {
		panic("token: clé trop courte")
	}
	return &Signer{key: append([]byte(nil), key...), now: now}
}

func (s *Signer) mac(b []byte) []byte {
	h := hmac.New(sha256.New, s.key)
	h.Write(b)
	return h.Sum(nil)
}

func (s *Signer) encode(raw []byte) string {
	return b64.EncodeToString(raw) + "." + b64.EncodeToString(s.mac(raw))
}

// Issue signe un jeton. len(id) ≤ 255 (sinon erreur de programmation : panique).
func (s *Signer) Issue(kind byte, id string, exp time.Time) string {
	if len(id) > 255 {
		panic("token: id trop long")
	}
	b := make([]byte, 0, 2+len(id)+8)
	b = append(b, kind, byte(len(id)))
	b = append(b, id...)
	b = binary.BigEndian.AppendUint64(b, uint64(exp.Unix()))
	return s.encode(b)
}

// CheckExp vérifie un jeton de type kind pour id et rend son expiration signée.
func (s *Signer) CheckExp(tok string, kind byte, id string) (time.Time, error) {
	got, exp, err := s.parse(tok, kind)
	if err != nil || got != id {
		return time.Time{}, ErrInvalid
	}
	return time.Unix(exp, 0), nil
}

// Subject vérifie la signature, le type et l'expiration, et rend l'id signé : le jeton désigne
// lui-même le fichier (spec §32 : aucun id dans le chemin).
func (s *Signer) Subject(tok string, kind byte) (string, error) {
	id, _, err := s.parse(tok, kind)
	return id, err
}

func (s *Signer) parse(tok string, kind byte) (string, int64, error) {
	fail := func() (string, int64, error) { return "", 0, ErrInvalid }
	if len(tok) > maxTokenLen {
		return fail()
	}
	// Alphabet base64url et «. » seulement : le décodeur de Go ignore \r et \n.
	for i := 0; i < len(tok); i++ {
		c := tok[i]
		if !(c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-' || c == '_' || c == '.') {
			return fail()
		}
	}
	p, m, ok := strings.Cut(tok, ".")
	if !ok {
		return fail()
	}
	raw, err := b64.DecodeString(p)
	if err != nil {
		return fail()
	}
	sig, err := b64.DecodeString(m)
	if err != nil || !hmac.Equal(sig, s.mac(raw)) {
		return fail()
	}
	if len(raw) < 2 || raw[0] != kind {
		return fail()
	}
	l := int(raw[1])
	if len(raw) != 2+l+8 {
		return fail()
	}
	exp := int64(binary.BigEndian.Uint64(raw[2+l:]))
	if exp <= s.now().Unix() {
		return fail()
	}
	return string(raw[2 : 2+l]), exp, nil
}
