package lecture

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"os"
	"slices"
	"testing"
)

func TestGraineMoment(t *testing.T) {
	b, err := os.ReadFile("../../../engine/vectors/moment-public-v1.json")
	var v struct{ IK, M, Graine string }
	if err != nil || json.Unmarshal(b, &v) != nil {
		t.Fatal(err)
	}
	ik, _ := hex.DecodeString(v.IK)
	m, _ := hex.DecodeString(v.M)
	if g, err := (Moment{IK: [32]byte(ik), M: [16]byte(m)}).graine(); err != nil || hex.EncodeToString(g) != v.Graine {
		t.Fatal(hex.EncodeToString(g), err)
	}
}

// Le serveur ne peut ni mettre un Moment sous un autre nom, ni en changer l'image, ni abîmer le programme.
func TestLireMoment(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	fichier := []byte("octets chiffrés")
	h := sha256.Sum256(fichier)
	e := binary.BigEndian.AppendUint32([]byte(EtiquetteMoment), 20819)
	ik := len(e)
	e = append(append(append(append(append(e, pub...), make([]byte, 16)...), 2), 0, 0, 0, 1), h[:]...)
	fait := func(e []byte, n uint32) []byte {
		return append(binary.BigEndian.AppendUint32(slices.Concat(e, ed25519.Sign(priv, e)), n), fichier...)
	}
	if m, err := LireMoment(fait(e, 0)); err != nil || m.IK != [32]byte(pub) || !m.Video {
		t.Fatal(err)
	}
	autre, _, _ := ed25519.GenerateKey(rand.Reader)
	nomme := slices.Clone(e)
	copy(nomme[ik:], autre)
	change := fait(e, 0)
	change[len(change)-1] ^= 1
	for nom, o := range map[string][]byte{"autre auteur": fait(nomme, 0), "image changée": change, "longueur": fait(e, 1<<31), "court": e} {
		if _, err := LireMoment(o); err == nil {
			t.Error(nom)
		}
	}
}
