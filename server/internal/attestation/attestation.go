// Package attestation vérifie sur place qu'une clé d'appareil a été créée par notre app officielle, sur
// un vrai téléphone (D42-155, conception 2026-12-25-attestation-design.md §4, §5). Fonctions pures :
// ni réseau, ni base, ni journal ; l'objet reçu n'est jamais gardé.
package attestation

import (
	"crypto/sha256"
	"errors"
	"slices"
	"time"
)

var (
	// ErrRefusee : ne dit pas quelle étape a refusé.
	ErrRefusee = errors.New("attestation refusée")
	// ErrVersion : preuve juste, app plus ancienne que Reglages.VersionMin.
	ErrVersion = errors.New("app trop ancienne")
)

// Preuve : ce que l'app envoie. Sorte : « apple » ou « google ».
type Preuve struct {
	Sorte  string
	Octets []byte
}

// Reglages : nos apps. Apple vide ou Google nil : preuves de cette sorte refusées.
type Reglages struct {
	Apple      []string // « TEAMID.identifiant »
	Google     *ReglagesGoogle
	VersionMin Version
}

// Verifier : nil, ErrRefusee ou ErrVersion.
func (r Reglages) Verifier(p Preuve, d [32]byte, maintenant time.Time) error {
	switch {
	case p.Sorte == "apple":
		return r.minimum(Apple(p.Octets, d, r.Apple, maintenant))
	case p.Sorte == "google" && r.Google != nil:
		return r.minimum(Google(string(p.Octets), d, *r.Google, maintenant))
	}
	return ErrRefusee
}

func (r Reglages) minimum(v Version, err error) error {
	if err == nil && v != (Version{}) && slices.Compare(v[:], r.VersionMin[:]) < 0 {
		return ErrVersion
	}
	return err
}

// Version de l'app attestée : majeure, mineure, correctif. Nulle : l'attestation ne la dit pas.
type Version [3]int

// parCorrectif : le dernier nombre envoyé aux magasins vaut correctif × 100 + construction (§8).
const parCorrectif = 100

// Defi : D, la valeur que l'app fait attester (§4). defi : jeton d'étape, 32 octets ; cle : clé
// publique d'appareil, 65 octets.
func Defi(defi, cle []byte) [32]byte {
	b := append([]byte("shhdrop/v3/compte/attestation\x00"), defi...)
	return sha256.Sum256(append(b, cle...))
}
