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

// Preuve : ce que l'app envoie. Sorte : « apple » ou « google ». Telephone : jeton DeviceCheck de
// l'iPhone, couvert par D. Levee : numéro du bannissement levé dont la marque est à effacer (D42-208).
type Preuve struct {
	Sorte     string
	Octets    []byte
	Telephone []byte
	Levee     string
}

// Reglages : nos apps. Apple vide ou Google nil : preuves de cette sorte refusées.
type Reglages struct {
	Apple      []string // « TEAMID.identifiant »
	Google     *ReglagesGoogle
	VersionMin Version
}

// Verifier : nil, ErrRefusee ou ErrVersion ; marque : téléphone marqué d'après le verdict de Google
// (D42-208 ; toujours faux pour Apple, qu'il faut interroger).
func (r Reglages) Verifier(p Preuve, d [32]byte, maintenant time.Time) (marque bool, err error) {
	var v Version
	switch {
	case p.Sorte == "apple":
		v, err = Apple(p.Octets, d, r.Apple, maintenant)
	case p.Sorte == "google" && r.Google != nil:
		v, marque, err = Google(string(p.Octets), d, *r.Google, maintenant)
	default:
		err = ErrRefusee
	}
	return marque, r.minimum(v, err)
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

// Defi : D, la valeur que l'app fait attester (§4). defi : jeton d'étape, 32 octets ; cle : clé publique
// d'appareil, 65 octets ; telephone : jeton DeviceCheck joint, ou rien (D ne change pas).
func Defi(defi, cle, telephone []byte) [32]byte {
	b := slices.Concat([]byte("shhdrop/v3/compte/attestation\x00"), defi, cle)
	if len(telephone) > 0 {
		h := sha256.Sum256(telephone)
		b = append(b, h[:]...)
	}
	return sha256.Sum256(b)
}
