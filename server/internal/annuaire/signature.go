package annuaire

import (
	"crypto/ed25519"
	"encoding/binary"
	"encoding/hex"
	"errors"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Formats communs avec le moteur (engine/salon/src/demande.rs ; vecteurs
// engine/vectors/demande-v1.json, sections entrees, refus_entree, cles, refus_cle_demandes,
// boites).
const (
	// EtiquetteAnnuaire : préfixe de l'énoncé signé d'une entrée d'annuaire.
	EtiquetteAnnuaire = "shhgone/v1/annuaire"
	// EtiquetteCleDemandes : préfixe de l'énoncé signé par ik pour certifier la clé de demandes.
	EtiquetteCleDemandes = "shhgone/v1/cle-demandes"
	// EtiquetteCleJetons : préfixe de l'énoncé signé par le serveur pour publier une clé de jetons
	// (Signataire.CleJetons).
	EtiquetteCleJetons = "shhgone/v1/cle-jetons"
	// TailleCleDemandes : clé publique X-Wing de la suite MLS 0x004E.
	TailleCleDemandes = 1216
	// PseudoMax : longueur au plus du pseudo d'une entrée signée (octets UTF-8).
	PseudoMax = 64
)

// ErrPseudoSignable : pseudo que le serveur ne signe pas (PseudoSignable).
var ErrPseudoSignable = errors.New("annuaire : pseudo non signable")

// Signataire : clé Ed25519 du serveur pour l'annuaire, de graine compte.Cles.Annuaire (HKDF de
// K_serveur, « shhgone/v1/serveur/annuaire »). Publique : servie par GET /api/directory/key.
type Signataire struct {
	cle ed25519.PrivateKey
}

// NouveauSignataire : clé tirée de la graine (RFC 8032).
func NouveauSignataire(graine [32]byte) Signataire {
	return Signataire{cle: ed25519.NewKeyFromSeed(graine[:])}
}

// Publique : clé publique (32 octets).
func (s Signataire) Publique() [32]byte {
	return [32]byte(s.cle.Public().(ed25519.PublicKey))
}

// PseudoSignable : pseudo que le serveur accepte de signer : un pseudo de compte
// (compte.PseudoExactForme : A-Z, a-z, 0-9, « - » et « _ », 2 à 24 caractères, un séparateur ni
// au bord ni doublé). Il remplit donc sans calcul Unicode la règle de lire_entree_signee du moteur
// (NFC, sans blanc autour, sans contrôle, inversion de sens ni étiquette, 1 à 64 octets) : le
// serveur Go n'a pas de tables Unicode (aucune dépendance de plus) et ne saurait pas vérifier la
// forme NFC d'un pseudo non ASCII ; il n'en reçoit d'ailleurs jamais (D42-47).
func PseudoSignable(p []byte) bool {
	return compte.PseudoExactForme(p)
}

// Entree : entrée d'annuaire signée (format du moteur) : longueur (u8) ‖ pseudo ‖ ik (32) ‖ jour
// (u32 gros-boutiste, jours depuis 1970 UTC) ‖ sig (64), sig = Ed25519(« shhgone/v1/annuaire » ‖
// longueur ‖ pseudo ‖ ik ‖ jour). Pseudo non signable : ErrPseudoSignable.
func (s Signataire) Entree(pseudo []byte, ik [32]byte, jour uint32) ([]byte, error) {
	if !PseudoSignable(pseudo) {
		return nil, ErrPseudoSignable
	}
	return s.signer(pseudo, ik, jour), nil
}

// signer : l'entrée, sans la règle du pseudo (1 à PseudoMax octets, vérifié par l'appelant) :
// rejoue aussi les vecteurs du moteur dont le pseudo n'est pas un pseudo de compte.
func (s Signataire) signer(pseudo []byte, ik [32]byte, jour uint32) []byte {
	if len(pseudo) < 1 || len(pseudo) > PseudoMax {
		panic("annuaire : pseudo de 1 à 64 octets")
	}
	m := enonceEntree(pseudo, ik, jour)
	out := make([]byte, 0, 1+len(pseudo)+36+ed25519.SignatureSize)
	out = append(out, m[len(EtiquetteAnnuaire):]...)
	return append(out, ed25519.Sign(s.cle, m)...)
}

// enonceEntree : « shhgone/v1/annuaire » ‖ longueur (u8) ‖ pseudo ‖ ik ‖ jour (u32 BE).
func enonceEntree(pseudo []byte, ik [32]byte, jour uint32) []byte {
	m := make([]byte, 0, len(EtiquetteAnnuaire)+1+len(pseudo)+36)
	m = append(m, EtiquetteAnnuaire...)
	m = append(m, byte(len(pseudo)))
	m = append(m, pseudo...)
	m = append(m, ik[:]...)
	return binary.BigEndian.AppendUint32(m, jour)
}

// CleJetons : signature de la clé de jetons spki de la sorte so pour le jour (jours depuis 1970 du
// jour de Paris) : Ed25519(« shhgone/v1/cle-jetons » ‖ sorte (u8) ‖ jour (u32 gros-boutiste) ‖
// spki). Après une restauration, les clés de jetons sont tirées à nouveau (jamais sauvegardées) :
// l'appareil accepte une autre clé pour un jour déjà vu seulement avec cette signature.
func (s Signataire) CleJetons(so Sorte, jour uint32, spki []byte) []byte {
	m := make([]byte, 0, len(EtiquetteCleJetons)+5+len(spki))
	m = append(append(m, EtiquetteCleJetons...), byte(so))
	m = binary.BigEndian.AppendUint32(m, jour)
	return ed25519.Sign(s.cle, append(m, spki...))
}

// CleDemandesCertifiee : cert est la signature Ed25519 de ik sur « shhgone/v1/cle-demandes » ‖
// cle, la clé faisant exactement TailleCleDemandes octets ; mêmes verdicts que
// verifier_cle_demandes du moteur (verify_strict) : ed25519.Verify (point de la courbe, S
// canonique, R comparé octet pour octet), plus le refus d'une ik ou d'un R de petit ordre, que
// verify_strict refuse et ed25519.Verify accepterait (signature valable pour tout message avec
// le point neutre). Vecteurs : refus_cle_demandes de demande-v1.json (dont ik_petit_ordre).
func CleDemandesCertifiee(ik, cle, cert []byte) bool {
	if len(ik) != ed25519.PublicKeySize || len(cert) != ed25519.SignatureSize || len(cle) != TailleCleDemandes ||
		petitOrdre(ik) || petitOrdre(cert[:32]) {
		return false
	}
	m := make([]byte, 0, len(EtiquetteCleDemandes)+len(cle))
	m = append(append(m, EtiquetteCleDemandes...), cle...)
	return ed25519.Verify(ik, m, cert)
}

// petitsOrdres : écritures (y, bit de signe à zéro) des points de petit ordre d'Ed25519, y
// compris les y non canoniques (p, p + 1) : liste de libsodium (has_small_order). Le bit de signe
// est ignoré à la comparaison.
var petitsOrdres = [...]string{
	"0000000000000000000000000000000000000000000000000000000000000000", // y = 0 (ordre 4)
	"0100000000000000000000000000000000000000000000000000000000000000", // neutre
	"26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05", // ordre 8
	"c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a", // ordre 8
	"ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f", // y = p − 1 (ordre 2)
	"edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f", // y = p (≡ 0)
	"eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f", // y = p + 1 (≡ 1)
}

var petitsOrdresOctets = func() (out [len(petitsOrdres)][32]byte) {
	for i, h := range petitsOrdres {
		if n, err := hex.Decode(out[i][:], []byte(h)); n != 32 || err != nil {
			panic("annuaire : petitsOrdres")
		}
	}
	return out
}()

// petitOrdre : p (32 octets) est l'écriture d'un point de petit ordre (bit de signe ignoré).
// Données publiques : comparaison ordinaire.
func petitOrdre(p []byte) bool {
	for _, q := range petitsOrdresOctets {
		if [31]byte(p[:31]) == [31]byte(q[:31]) && p[31]&0x7f == q[31] {
			return true
		}
	}
	return false
}
