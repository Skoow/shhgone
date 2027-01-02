package lecture

import (
	"bytes"
	"crypto/ed25519"
	"crypto/hkdf"
	"crypto/sha256"
	"encoding/binary"
	"slices"
)

// EtiquetteMoment : début de ce que signe l'auteur d'un Moment public (annuaire.Moment).
const EtiquetteMoment = "shhgone/v1/moment"

// Moment : un Moment public signalé, tel que le serveur le garde, et la preuve que son auteur l'a signé.
type Moment struct {
	IK           [32]byte
	M            [16]byte
	Video        bool
	Contestation []byte // scellée ; vide : aucune
	Capture      []byte // numéro de sa capture
	Recue        bool   // elle est arrivée
	octets       []byte
}

// LireMoment : énoncé, signature, contestation et octets (annuaire.Service.FichierMoment). Refus : ErrIllisible, et si le serveur
// montre autre chose que ce que l'auteur a signé.
func LireMoment(o []byte) (Moment, error) {
	const suite = len(EtiquetteMoment) + 4 // jour
	const enonce = suite + 32 + 16 + 1 + 4 + 32
	if len(o) < enonce+ed25519.SignatureSize+4 || string(o[:len(EtiquetteMoment)]) != EtiquetteMoment {
		return Moment{}, ErrIllisible
	}
	m := Moment{IK: [32]byte(o[suite:]), M: [16]byte(o[suite+32:]), Video: o[suite+48] == 2}
	signe, reste := o[:enonce], o[enonce:]
	if !ed25519.Verify(m.IK[:], signe, reste[:ed25519.SignatureSize]) {
		return Moment{}, ErrIllisible
	}
	reste = reste[ed25519.SignatureSize:]
	n := int(binary.BigEndian.Uint32(reste))
	if reste = reste[4:]; n > len(reste) {
		return Moment{}, ErrIllisible
	}
	m.Contestation, m.octets = reste[:n], reste[n:]
	if n > 0 {
		if len(m.octets) < 17 {
			return Moment{}, ErrIllisible
		}
		m.Capture, m.Recue, m.octets = m.octets[:16], m.octets[16] == 1, m.octets[17:]
	}
	if h := sha256.Sum256(m.octets); !bytes.Equal(h[:], signe[enonce-32:]) {
		return Moment{}, ErrIllisible
	}
	return m, nil
}

// Ouvrir : la photo ou la vidéo, que toute personne qui connaît l'auteur peut voir. Refus : ErrIllisible.
func (m Moment) Ouvrir() ([]byte, error) {
	r, err := m.graine()
	if err != nil {
		return nil, err
	}
	return ouvrirFichier(r, m.octets)
}

// graine : engine/salon/src/moment.rs ; vecteurs communs engine/vectors/moment-public-v1.json.
func (m Moment) graine() ([]byte, error) {
	return hkdf.Key(sha256.New, slices.Concat(m.IK[:], m.M[:]), nil, "shhgone/v1/moment-cle", 32)
}
