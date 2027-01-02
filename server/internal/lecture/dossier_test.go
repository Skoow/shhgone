package lecture

import (
	"bytes"
	"crypto/hpke"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"flag"
	"os"
	"reflect"
	"strings"
	"testing"
)

var ecrireVecteurs = flag.Bool("ecrire", false, "réécrit engine/vectors/dossier-v1.json")

const bonJournal = `{"v":1,"app":"1.4.0+123","systeme":"ios","version":"19.2","modele":"iPhone17,2","lignes":[{"t":1798800000,"c":"envoi_coupe","e":503}]}`

func clairDossier(motif byte, cle []byte, nom, texte, journal string, photos []byte) []byte {
	o := append([]byte{1, motif}, cle...)
	o = append(append(o, byte(len(nom))), nom...)
	o = append(binary.BigEndian.AppendUint16(o, uint16(len(texte))), texte...)
	o = append(binary.BigEndian.AppendUint16(o, uint16(len(journal))), journal...)
	return append(append(o, photos...), make([]byte, max(0, tailleClair-len(o)-len(photos)))...)
}

func scellerVers(t testing.TB, c Cle, info string, clair []byte) []byte {
	t.Helper()
	s, err := hpke.Seal(c.prive.PublicKey(), hpke.HKDFSHA384(), hpke.AES256GCM(), []byte(info), clair)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

// Vecteurs communs : un message complet et sa réponse. « go test -run TestVecteursDossier -ecrire » les refait.
func TestVecteursDossier(t *testing.T) {
	const fichier = "../../../engine/vectors/dossier-v1.json"
	type vecteurs struct {
		GraineProprietaire string `json:"graine_proprietaire"`
		GrainePersonne     string `json:"graine_personne"`
		Motif              uint8  `json:"motif"`
		Nom                string `json:"nom"`
		Texte              string `json:"texte"`
		Journal            string `json:"journal"`
		CaptureR           string `json:"capture_r"`
		CaptureTaille      uint32 `json:"capture_taille"`
		Clair              string `json:"clair"`
		Scelle             string `json:"scelle"`
		Numero             string `json:"numero"`
		Reponse            string `json:"reponse"`
		ReponseScellee     string `json:"reponse_scellee"`
	}
	moi, _ := NouvelleCle([32]byte(bytes.Repeat([]byte{1}, 32)))
	elle, _ := NouvelleCle([32]byte(bytes.Repeat([]byte{2}, 32)))
	var v vecteurs
	if *ecrireVecteurs {
		r := bytes.Repeat([]byte{3}, 32)
		v = vecteurs{strings.Repeat("01", 32), strings.Repeat("02", 32), 1, "Léa", "L'app se ferme.\nÀ chaque appel.", bonJournal, hex.EncodeToString(r), 1234,
			"", "", EcrireNumero([5]byte{1, 2, 3, 4, 5}), "C'est corrigé dans la 1.4.1.", ""}
		clair := clairDossier(v.Motif, elle.Publique(), v.Nom, v.Texte, v.Journal, binary.BigEndian.AppendUint32(append([]byte{1}, r...), v.CaptureTaille))
		rep, err := ScellerReponse(elle.Publique(), [5]byte{1, 2, 3, 4, 5}, v.Reponse)
		if err != nil {
			t.Fatal(err)
		}
		v.Clair, v.Scelle, v.ReponseScellee = hex.EncodeToString(clair), hex.EncodeToString(scellerVers(t, moi, infoDossier, clair)), hex.EncodeToString(rep)
		b, _ := json.MarshalIndent(v, "", "  ")
		if err := os.WriteFile(fichier, append(b, '\n'), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	b, err := os.ReadFile(fichier)
	if err != nil || json.Unmarshal(b, &v) != nil {
		t.Fatal(err)
	}
	h := func(s string) []byte { b, _ := hex.DecodeString(s); return b }
	if len(h(v.Scelle)) != 16384 || len(h(v.ReponseScellee)) != TailleReponse {
		t.Fatal("tailles")
	}
	d, err := moi.OuvrirDemande(h(v.Scelle))
	if err != nil || !bytes.Equal(d.Cle, elle.Publique()) {
		t.Fatal(err)
	}
	d.Cle = nil
	if want := (Demande{Motif: 1, Nom: "Léa", Texte: v.Texte, Capture: &Photo{[32]byte(h(v.CaptureR)), 1234},
		Journal: &Journal{1, "1.4.0+123", "ios", "19.2", "iPhone17,2", []Ligne{{1798800000, "envoi_coupe", 503}}}}); !reflect.DeepEqual(d, want) {
		t.Fatalf("%+v", d)
	}
	n, ok := LireNumero(v.Numero)
	if s, err := elle.OuvrirReponse(n, h(v.ReponseScellee)); !ok || err != nil || s != v.Reponse {
		t.Fatal(ok, s, err)
	}
	if _, err := elle.OuvrirReponse([5]byte{9}, h(v.ReponseScellee)); err == nil {
		t.Error("réponse d'un autre dossier")
	}
	if _, err := moi.OuvrirReponse(n, h(v.ReponseScellee)); err == nil {
		t.Error("autre clé")
	}
	if _, err := moi.Ouvrir(Texte{Motif: 1, Scelle: h(v.Scelle)}); err == nil {
		t.Error("prise pour un signalement")
	}
}

// Le journal ne porte que la liste fermée, sous une seule écriture.
func TestJournalListeFermee(t *testing.T) {
	if _, ok := lireJournal([]byte(bonJournal)); !ok {
		t.Fatal("bon journal refusé")
	}
	if _, ok := lireJournal([]byte(`{"v":1,"app":"1","systeme":"android","version":"16","modele":"Pixel 9","lignes":[]}`)); !ok {
		t.Fatal("sans ligne")
	}
	r := strings.NewReplacer
	for nom, j := range map[string]string{
		"champ en plus":          r(`"v":1,`, `"v":1,"nom":"lea",`).Replace(bonJournal),
		"champ en plus, ligne":   r(`"e":503`, `"e":503,"texte":"bonjour"`).Replace(bonJournal),
		"champ doublé":           r(`"v":1,`, `"v":1,"v":1,`).Replace(bonJournal),
		"autre casse":            r(`"app"`, `"App"`).Replace(bonJournal),
		"espace":                 r(`"v":1,`, `"v": 1,`).Replace(bonJournal),
		"champ absent":           r(`"app":"1.4.0+123",`, ``).Replace(bonJournal),
		"adresse IP":             r(`iPhone17,2`, `2001:db8::1`).Replace(bonJournal),
		"nom en accents":         r(`iPhone17,2`, `iPhone de Léa`).Replace(bonJournal),
		"texte dans le code":     r(`envoi_coupe`, `Bonjour toi`).Replace(bonJournal),
		"identifiant, trop long": r(`envoi_coupe`, strings.Repeat("a", 43)).Replace(bonJournal),
		"à la seconde":           r(`1798800000`, `1798800001`).Replace(bonJournal),
		"état":                   r(`503`, `33612345678`).Replace(bonJournal),
		"état en texte":          r(`503`, `"503"`).Replace(bonJournal),
		"système":                r(`"ios"`, `"web"`).Replace(bonJournal),
		"lignes nulles":          r(`[{"t":1798800000,"c":"envoi_coupe","e":503}]`, `null`).Replace(bonJournal),
		"trop de lignes":         r(`[{`, `[`+strings.Repeat(`{"t":0,"c":"a","e":0},`, 100)+`{`).Replace(bonJournal),
		"suite":                  bonJournal + `{}`,
		"pas un objet":           `[]`,
	} {
		if _, ok := lireJournal([]byte(j)); ok {
			t.Error(nom)
		}
	}
}

// Un message fait par une app modifiée : longueurs, motif, UTF-8, octets en trop ; un mauvais journal n'empêche pas de lire.
func TestDemandeMalFormee(t *testing.T) {
	c, _ := NouvelleCle([32]byte{4})
	cle := c.Publique()
	bon := func() []byte { return clairDossier(6, cle, "lea", "bonjour", "", nil) }
	fin := 2 + tailleCle
	for nom, f := range map[string]func(o []byte) []byte{
		"bon":             func(o []byte) []byte { return o },
		"version":         func(o []byte) []byte { o[0] = 2; return o },
		"motif 0":         func(o []byte) []byte { o[1] = 0; return o },
		"motif 7":         func(o []byte) []byte { o[1] = 7; return o },
		"nom trop long":   func(o []byte) []byte { o[fin] = 65; return o },
		"nom utf-8":       func(o []byte) []byte { o[fin+1] = 0xff; return o },
		"texte trop long": func(o []byte) []byte { o[fin+4] = 0xff; return o },
		"sans texte":      func([]byte) []byte { return clairDossier(6, cle, "lea", "", "", nil) },
		"reste":           func(o []byte) []byte { o[tailleClair-1] = 1; return o },
		"deux captures": func([]byte) []byte {
			return clairDossier(6, cle, "lea", "a", "", append([]byte{2}, bytes.Repeat([]byte{0, 0, 1, 1}, 18)...))
		},
		"capture sans fin": func([]byte) []byte {
			return clairDossier(6, cle, "lea", "a", "", append([]byte{1}, bytes.Repeat([]byte{255}, 36)...))
		},
		"taille": func(o []byte) []byte { return o[:2000] },
	} {
		if _, err := c.OuvrirDemande(scellerVers(t, c, infoDossier, f(bon()))); (err == nil) != (nom == "bon") {
			t.Error(nom, err)
		}
	}
	if d, err := c.OuvrirDemande(scellerVers(t, c, infoDossier, clairDossier(6, cle, "lea", "a", `{"ip":"1.2.3.4"}`, nil))); err != nil || !d.JournalRefuse || d.Journal != nil {
		t.Errorf("%+v %v", d, err)
	}
	for _, x := range []string{"", strings.Repeat("a", 6001), "\xff"} {
		if _, err := ScellerReponse(cle, [5]byte{}, x); err == nil {
			t.Error("réponse", len(x))
		}
	}
	if _, err := ScellerReponse(cle[1:], [5]byte{}, "a"); err == nil {
		t.Error("clé")
	}
}

func TestNumero(t *testing.T) {
	n := [5]byte{1, 2, 3, 4, 255}
	s := EcrireNumero(n)
	if g, ok := LireNumero(s); !ok || g != n || len(s) != 11 {
		t.Fatal(s, g, ok)
	}
	for _, x := range []string{"", "D-", s[2:], strings.ToLower(s), strings.ReplaceAll(s, "-", ""), s + "0", " " + s, "D-OOOO-OOOO"} {
		if _, ok := LireNumero(x); ok {
			t.Error(x)
		}
	}
}
