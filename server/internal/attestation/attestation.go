// Package attestation vérifie sur place qu'une clé d'appareil a été créée par notre app officielle, sur
// un vrai téléphone (D42-155, conception 2026-12-25-attestation-design.md §4, §5). Fonctions pures :
// ni réseau, ni base, ni journal ; l'objet reçu n'est jamais gardé.
package attestation

import (
	"crypto/sha256"
	"errors"
)

// ErrRefusee : seule erreur rendue, sans dire quelle étape a refusé.
var ErrRefusee = errors.New("attestation refusée")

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
