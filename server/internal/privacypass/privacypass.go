// Package privacypass : jetons anonymes de l'annuaire (recherches, demandes, identités ; format : conception du
// paiement §7). Privacy Pass, émission RFC 9578
// type 0x0002, RSABSSA-SHA384-PSS-Deterministic (RFC 9474), RSA 2 048 bits, bibliothèque
// github.com/cloudflare/circl v1.6.5 (exception écrite dans les règles du projet). Le client (moteur Rust,
// blind-rsa-signatures 0.19.0) et ce serveur donnent les mêmes octets : vecteurs communs
// engine/vectors/privacypass.json.
package privacypass

import (
	"bytes"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"database/sql"
	"encoding/binary"
	"errors"
	"math/big"
	"time"

	"github.com/cloudflare/circl/blindsign/blindrsa"
)

// JoursAvance : jours de clés tirées et publiées à l'avance.
const JoursAvance = 7

const (
	// TypeJeton et nkJeton : RFC 9578 §6 (type 0x0002, authentificateur de 256 octets).
	TypeJeton  = 0x0002
	nkJeton    = 256
	requeteLen = 2 + 1 + nkJeton
	jetonLen   = 2 + 32 + 32 + 32 + nkJeton
)

// placesEmission : émissions signées en même temps au plus (100 signatures : 0,3 s d'un cœur) ; une
// demande attend sa place au plus attentePlace, puis ErrOccupe (503).
const (
	placesEmission = 2
	attentePlace   = 2 * time.Second
)

var (
	// ErrJeton : jeton refusé (forme, clé inconnue ou échue, signature, déjà dépensé) ; même
	// erreur pour toutes les causes.
	ErrJeton = errors.New("jeton invalide")
	// ErrOccupe : toutes les places de signature sont prises.
	ErrOccupe = errors.New("serveur occupé")
)

// spkiPrefixe : début de la clé publique SPKI d'une clé RSA de 2 048 bits (exposant 65 537)
// avec l'OID RSASSA-PSS, SHA-384, MGF1-SHA-384 et un sel de 48 octets (RFC 9578 §6.5), tel que
// l'écrit blind-rsa-signatures (vecteurs) ; suivi de RSAPublicKey (PKCS #1, 270 octets).
var spkiPrefixe = []byte{
	0x30, 0x82, 0x01, 0x52, 0x30, 0x3d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0a, 0x30, 0x30,
	0xa0, 0x0d, 0x30, 0x0b, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x02,
	0xa1, 0x1a, 0x30, 0x18, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x08,
	0x30, 0x0b, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x02,
	0xa2, 0x03, 0x02, 0x01, 0x30, 0x03, 0x82, 0x01, 0x0f, 0x00,
}

// SPKI : clé publique au format du client (RFC 9578 §6.5).
func SPKI(pk *rsa.PublicKey) ([]byte, error) {
	if pk.N.BitLen() != 2048 || pk.E != 65537 {
		return nil, ErrJeton
	}
	der := x509.MarshalPKCS1PublicKey(pk)
	if len(der) != 270 {
		return nil, ErrJeton
	}
	return append(bytes.Clone(spkiPrefixe), der...), nil
}

// Defi : TokenChallenge commun (type ‖ issuer_name ‖ contexte vide ‖ origine vide).
func Defi(emetteur string) []byte {
	d := []byte{0, TypeJeton}
	d = binary.BigEndian.AppendUint16(d, uint16(len(emetteur)))
	d = append(d, emetteur...)
	return append(d, 0, 0, 0)
}

// Cle : clé d'émission (RSA 2 048 bits), sa clé publique SPKI et token_key_id (SHA-256 de SPKI).
// Mêmes règles pour les jetons des offres, des appels et de l'annuaire (internal/annuaire).
type Cle struct {
	SK   *rsa.PrivateKey
	SPKI []byte
	Kid  [32]byte
}

// LireCle : clé lue par la requête lire (args) ; absente et creer : tirée, écrite par ecrire
// (args puis la clé PKCS #1) puis relue (une autre requête a pu l'écrire entre-temps : la base
// fait foi). ok faux : absente.
func LireCle(db *sql.DB, lire, ecrire string, args []any, creer bool) (c Cle, ok bool, err error) {
	var der []byte
	err = db.QueryRow(lire, args...).Scan(&der)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		if !creer {
			return Cle{}, false, nil
		}
		sk, err := rsa.GenerateKey(rand.Reader, 2048)
		if err != nil {
			return Cle{}, false, err
		}
		if _, err := db.Exec(ecrire, append(args, x509.MarshalPKCS1PrivateKey(sk))...); err != nil {
			return Cle{}, false, err
		}
		if err := db.QueryRow(lire, args...).Scan(&der); err != nil {
			return Cle{}, false, err
		}
	case err != nil:
		return Cle{}, false, err
	}
	sk, err := x509.ParsePKCS1PrivateKey(der)
	if err != nil {
		return Cle{}, false, err
	}
	spki, err := SPKI(&sk.PublicKey)
	if err != nil {
		return Cle{}, false, err
	}
	return Cle{sk, spki, sha256.Sum256(spki)}, true, nil
}

// RequeteValide : TokenRequest pour c (RFC 9578 §6.2) : taille, type, dernier octet de
// token_key_id, message aveuglé plus petit que le module.
func (c Cle) RequeteValide(r []byte) bool {
	return len(r) == requeteLen && binary.BigEndian.Uint16(r) == TypeJeton && r[2] == c.Kid[31] &&
		new(big.Int).SetBytes(r[3:]).Cmp(c.SK.N) < 0
}

// Signer : signatures aveugles des demandes (vérifiées par RequeteValide), dans le même ordre ;
// ErrJeton si l'une échoue.
func (c Cle) Signer(reqs [][]byte) ([][]byte, error) {
	sig := blindrsa.NewSigner(c.SK)
	out := make([][]byte, len(reqs))
	for i, r := range reqs {
		var err error
		if out[i], err = sig.BlindSign(r[3:]); err != nil {
			return nil, ErrJeton
		}
	}
	return out, nil
}

// VerifierJeton : jeton de type 2 pour le défi de emetteur, signé par la clé que cle trouve pour
// son token_key_id (nil : inconnue ou échue) ; ErrJeton pour toute cause qui vient du jeton.
func VerifierJeton(emetteur string, jeton []byte, cle func(kid []byte) (*rsa.PublicKey, error)) error {
	if len(jeton) != jetonLen || binary.BigEndian.Uint16(jeton) != TypeJeton {
		return ErrJeton
	}
	dd := sha256.Sum256(Defi(emetteur))
	if !bytes.Equal(jeton[34:66], dd[:]) {
		return ErrJeton
	}
	pk, err := cle(jeton[66:98])
	if err != nil {
		return err
	}
	if pk == nil {
		return ErrJeton
	}
	v, err := blindrsa.NewVerifier(blindrsa.SHA384PSSDeterministic, pk)
	if err != nil {
		return err
	}
	if v.Verify(jeton[:98], jeton[98:]) != nil {
		return ErrJeton
	}
	return nil
}

// Executeur : *sql.DB, ou *sql.Tx quand la dépense tient à d'autres écritures.
type Executeur interface {
	Exec(q string, args ...any) (sql.Result, error)
}

// Marquer : garde l'empreinte SHA-256 du jeton avec le jour (inserer : INSERT OR IGNORE de
// (h, jour)) ; ErrJeton s'il est déjà dépensé.
func Marquer(db Executeur, inserer string, jeton []byte, jour int64) error {
	h := sha256.Sum256(jeton)
	res, err := db.Exec(inserer, h[:], jour)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return ErrJeton
	}
	return nil
}

// Places : signatures aveugles en cours (placesEmission au plus), une file par service qui signe.
type Places chan struct{}

// NouvellesPlaces : placesEmission places libres.
func NouvellesPlaces() Places { return make(Places, placesEmission) }

// Prendre : une place, attendue au plus attentePlace, puis ErrOccupe ; Rendre après la signature.
func (p Places) Prendre() error { return p.prendre(attentePlace) }

func (p Places) prendre(attente time.Duration) error {
	select {
	case p <- struct{}{}:
		return nil
	default:
	}
	t := time.NewTimer(attente)
	defer t.Stop()
	select {
	case p <- struct{}{}:
		return nil
	case <-t.C:
		return ErrOccupe
	}
}

// Rendre : libère une place prise par Prendre.
func (p Places) Rendre() { <-p }
