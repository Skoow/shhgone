package lecture

import (
	"crypto/hpke"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"testing"
)

type vecteurs struct {
	Graine            string `json:"graine"`
	ClePublique       string `json:"cle_publique"`
	IK                string `json:"ik"`
	Jour              uint32 `json:"jour"`
	Motif             uint8  `json:"motif"`
	TexteSignalement  string `json:"texte_signalement"`
	PhotoR            string `json:"photo_r"`
	PhotoTaille       uint32 `json:"photo_taille"`
	Signalement       string `json:"signalement"`
	TexteContestation string `json:"texte_contestation"`
	Contestation      string `json:"contestation"`
}

func lireVecteurs(t testing.TB) (v vecteurs, o func(string) []byte) {
	t.Helper()
	b, err := os.ReadFile("../../../engine/vectors/texte-scelle-v1.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatal(err)
	}
	return v, func(s string) []byte {
		b, err := hex.DecodeString(s)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
}

// Ce que le moteur a scellé s'ouvre ici ; rien d'autre.
func TestVecteurs(t *testing.T) {
	v, o := lireVecteurs(t)
	cle, err := NouvelleCle([32]byte(o(v.Graine)))
	if err != nil || hex.EncodeToString(cle.Publique()) != v.ClePublique {
		t.Fatal("clé publique", err)
	}
	sig, con := Texte{Motif: v.Motif, Scelle: o(v.Signalement)}, Texte{Scelle: o(v.Contestation)}
	if c, err := cle.Ouvrir(sig); err != nil || !reflect.DeepEqual(c, Clair{[32]byte(o(v.IK)), v.Motif, v.Jour, v.TexteSignalement, []Photo{{[32]byte(o(v.PhotoR)), v.PhotoTaille}}}) {
		t.Fatalf("%+v %v", c, err)
	}
	if c, err := cle.Ouvrir(con); err != nil || !reflect.DeepEqual(c, Clair{[32]byte(o(v.IK)), 0, v.Jour, v.TexteContestation, nil}) {
		t.Fatalf("%+v %v", c, err)
	}
	abime := append([]byte{}, sig.Scelle...)
	abime[5000] ^= 1
	autre, _ := NouvelleCle([32]byte{1})
	for nom, err := range map[string]error{
		"autre clé":                              ouvre(autre, sig),
		"contestation prise pour un signalement": ouvre(cle, Texte{Motif: 1, Scelle: con.Scelle}),
		"abîmé":                                  ouvre(cle, Texte{Motif: 2, Scelle: abime}),
		"vide":                                   ouvre(cle, Texte{Motif: 2}),
		"coupé":                                  ouvre(cle, Texte{Motif: 2, Scelle: sig.Scelle[:1200]}),
	} {
		if !errors.Is(err, ErrIllisible) {
			t.Error(nom, err)
		}
	}
}

func ouvre(c Cle, t Texte) error { _, err := c.Ouvrir(t); return err }

func TestCleRecopiee(t *testing.T) {
	g := [32]byte{1, 2, 3}
	s := Ecrire(g)
	c, err := Lire([]byte(s))
	if err != nil {
		t.Fatal(err)
	}
	if d, _ := NouvelleCle(g); string(c.Publique()) != string(d.Publique()) {
		t.Fatal("autre clé")
	}
	for _, x := range []string{"", s[:47], s + "A", "B" + s[1:], " " + s[1:]} {
		if _, err := Lire([]byte(x)); !errors.Is(err, ErrCle) {
			t.Error(x, err)
		}
	}
}

// Un clair écrit par une app modifiée : longueur, version, octets après le texte, UTF-8.
func TestClairMalForme(t *testing.T) {
	cle, err := NouvelleCle([32]byte{4})
	if err != nil {
		t.Fatal(err)
	}
	bon := func() []byte { o := make([]byte, tailleClair); o[0], o[39], o[40] = 1, 1, 'a'; return o }
	for nom, f := range map[string]func(o []byte) []byte{
		"bon":      func(o []byte) []byte { return o },
		"version":  func(o []byte) []byte { o[0] = 2; return o },
		"longueur": func(o []byte) []byte { o[38] = 0xFF; return o },
		"reste":    func(o []byte) []byte { o[9000] = 1; return o },
		"utf-8":    func(o []byte) []byte { o[40] = 0xFF; return o },
		"taille":   func(o []byte) []byte { return o[:100] },
	} {
		s := sceller(t, cle, f(bon()))
		if err := ouvre(cle, Texte{Motif: 1, Scelle: s}); (err == nil) != (nom == "bon") {
			t.Error(nom, err)
		}
	}
}

func sceller(t testing.TB, c Cle, clair []byte) []byte {
	t.Helper()
	s, err := hpke.Seal(c.prive.PublicKey(), hpke.HKDFSHA384(), hpke.AES256GCM(), []byte(infoSignalement), clair)
	if err != nil {
		t.Fatal(err)
	}
	return s
}
