// Package lecture ouvre les textes scellés vers la clé du propriétaire : signalements et contestations (conception
// docs/conception/specs/2026-12-31-blocages-design.md §9). Le serveur n'en utilise que les types : il n'a jamais la clé. Le programme
// shhlire, sur l'ordinateur du propriétaire, ouvre.
package lecture

import (
	"bytes"
	"crypto/hpke"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"unicode/utf8"
)

// Dossier : les textes d'une personne signalée, encore scellés, téléchargés du panneau. Jamais qui a signalé.
type Dossier struct {
	Version int    `json:"version"` // VersionDossier
	Nom     string `json:"nom"`     // vide : non public, ou compte effacé
	IK      []byte `json:"ik"`      // clé d'identité ; absente : entrée effacée
	// Textes : les plus récents d'abord ; Restent : plus anciens, pas dans ce fichier.
	Textes  []Texte `json:"textes"`
	Restent int     `json:"restent"`
}

const VersionDossier = 1

// Texte : Motif 0 : contestation de la personne elle-même.
type Texte struct {
	Motif  uint8  `json:"motif"`
	Jour   uint32 `json:"jour"` // arrivée, en jours depuis 1970 UTC
	Scelle []byte `json:"scelle"`
	// Photos : numéro de ses photos ; Recues : un bit par photo arrivée.
	Photos []byte `json:"photos,omitempty"`
	Recues uint8  `json:"recues,omitempty"`
}

const (
	infoSignalement  = "shhgone/v1/texte/signalement"
	infoContestation = "shhgone/v1/texte/contestation"
	tailleClair      = 15248
	enTete           = 1 + 32 + 1 + 4 + 2
)

var (
	// ErrIllisible : scellé pour une autre clé, abîmé, ou mal formé par une app modifiée.
	ErrIllisible = errors.New("illisible")
	// ErrCle : clé de lecture mal recopiée.
	ErrCle = errors.New("clé de lecture mal recopiée")
)

func kem() hpke.KEM { return hpke.MLKEM768X25519() }

// Cle : clé de lecture, tirée d'une graine de 32 octets.
type Cle struct{ prive hpke.PrivateKey }

// NouvelleCle : de la graine.
func NouvelleCle(graine [32]byte) (Cle, error) {
	p, err := kem().DeriveKeyPair(graine[:])
	return Cle{p}, err
}

// Publique : 1 216 octets, pour le code de l'app.
func (c Cle) Publique() []byte { return c.prive.PublicKey().Bytes() }

// Ecrire : forme à garder d'une graine : base64url de la graine et de 4 octets de contrôle, 48 caractères.
func Ecrire(graine [32]byte) string {
	h := sha256.Sum256(graine[:])
	return base64.RawURLEncoding.EncodeToString(append(graine[:], h[:4]...))
}

// Lire : clé écrite par Ecrire. Refus : ErrCle.
func Lire(s []byte) (Cle, error) {
	var o [36]byte
	defer clear(o[:])
	if len(s) != 48 {
		return Cle{}, ErrCle
	}
	if _, err := base64.RawURLEncoding.Strict().Decode(o[:], s); err != nil {
		return Cle{}, ErrCle
	}
	if h := sha256.Sum256(o[:32]); !bytes.Equal(h[:4], o[32:]) {
		return Cle{}, ErrCle
	}
	return NouvelleCle([32]byte(o[:32]))
}

// OuvrirBloc : o, scellé par HPKE vers cette clé sous info. Refus : ErrIllisible.
func (c Cle) OuvrirBloc(info, o []byte) ([]byte, error) {
	clair, err := hpke.Open(c.prive, hpke.HKDFSHA384(), hpke.AES256GCM(), info, o)
	if err != nil {
		return nil, ErrIllisible
	}
	return clair, nil
}

// Clair : ce que l'app a scellé. Jour : celui du téléphone. Photos : dans l'ordre de leur envoi.
type Clair struct {
	IK     [32]byte
	Motif  uint8
	Jour   uint32
	Texte  string
	Photos []Photo
}

// Ouvrir : le texte t. Refus : ErrIllisible.
func (c Cle) Ouvrir(t Texte) (Clair, error) {
	info := infoSignalement
	if t.Motif == 0 {
		info = infoContestation
	}
	o, err := c.OuvrirBloc([]byte(info), t.Scelle)
	if err != nil || len(o) != tailleClair || o[0] != 1 {
		return Clair{}, ErrIllisible
	}
	n := enTete + int(binary.BigEndian.Uint16(o[38:]))
	if n > len(o) || !utf8.Valid(o[enTete:n]) {
		return Clair{}, ErrIllisible
	}
	photos, ok := lirePhotos(o[n:])
	if !ok || t.Motif == 0 && len(photos) > 1 {
		return Clair{}, ErrIllisible
	}
	return Clair{[32]byte(o[1:33]), o[33], binary.BigEndian.Uint32(o[34:]), string(o[enTete:n]), photos}, nil
}
