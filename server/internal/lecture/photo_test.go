package lecture

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
)

// scellerPhoto : ce qu'écrit l'app, refait ici ; TestPhotoVecteurs le compare au vecteur commun.
func scellerPhoto(r, k [32]byte, nom, mime string, image []byte) []byte {
	h := hmac.New(sha256.New, r[:])
	h.Write([]byte("shhdrop/v2/engagement"))
	tete := h.Sum(append([]byte("SHH2\x02"), make([]byte, 11)...))
	clair := make([]byte, jpegMax)
	n := copy(clair, image)
	o := bytes.Clone(tete)
	a := gcm(k[:], "shhdrop/v2/element")
	for i := 0; i*morceau < jpegMax; i++ {
		if i*morceau < n {
			o = a.Seal(o, nonce(i, 0), clair[i*morceau:(i+1)*morceau], []byte("shhdrop/v2/element-ad"))
		} else {
			o = append(o, make([]byte, morceauCt)...)
		}
	}
	var j bytes.Buffer
	e := json.NewEncoder(&j)
	e.SetEscapeHTML(false)
	chaine := func(s string) string {
		j.Reset()
		_ = e.Encode(s)
		return strings.ReplaceAll(string(bytes.TrimSpace(j.Bytes())), `\u2028`, "\u2028")
	}
	m := fmt.Sprintf(`{"v":2,"rights":"enregistrer","items":[{"kind":"file","name":%s,"mime":%s,"size":%d,"offset":0,"k":"%s"}]}`,
		chaine(nom), chaine(mime), n, base64.RawURLEncoding.EncodeToString(k[:]))
	fin := binary.BigEndian.AppendUint32([]byte(m), uint32(len(m)))
	fin = append(make([]byte, morceau-len(fin)), fin...)
	return gcm(r[:], "shhdrop/v2/contenu").Seal(o, nonce(palierPhoto-1, 1), fin, tete)
}

// Le vecteur commun des fichiers, au palier d'une photo : mêmes octets que le moteur, et l'image revient.
func TestPhotoVecteurs(t *testing.T) {
	b, err := os.ReadFile("../../../engine/vectors/fichier-v1.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Cas []struct {
			Nom, Mime, R, K string
			Taille, Palier  int
			Segments        []struct {
				Debut       int    `json:"debut"`
				Sha256Debut string `json:"sha256_debut"`
				Sha256Fin   string `json:"sha256_fin"`
			}
		}
	}
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatal(err)
	}
	h := func(s string) [32]byte { b, _ := hex.DecodeString(s); return [32]byte(b) }
	vus := 0
	for _, c := range v.Cas {
		if c.Palier != palierPhoto {
			continue
		}
		vus++
		image := make([]byte, c.Taille)
		for i := range image {
			image[i] = byte(i / 7 % 251)
		}
		o, s := scellerPhoto(h(c.R), h(c.K), c.Nom, c.Mime, image), c.Segments[0]
		if sha256.Sum256(o[:s.Debut]) != h(s.Sha256Debut) || sha256.Sum256(o[len(o)-morceauCt:]) != h(s.Sha256Fin) {
			t.Error(c.Taille, "autres octets que le moteur")
		}
		if lu, err := (Photo{h(c.R), uint32(c.Taille)}).Ouvrir(o); err != nil || !bytes.Equal(lu, image) {
			t.Error(c.Taille, err)
		}
	}
	if vus < 3 {
		t.Fatal("vecteurs absents")
	}
}

// Ce qu'une app modifiée ou un serveur hostile peut présenter : refusé, sans rien rendre.
func TestPhotoRefusee(t *testing.T) {
	r, image := [32]byte{1}, bytes.Repeat([]byte("jpeg"), 20000)
	o := scellerPhoto(r, [32]byte{2}, "", "image/jpeg", image)
	p := Photo{r, uint32(len(image))}
	if lu, err := p.Ouvrir(o); err != nil || !bytes.Equal(lu, image) {
		t.Fatal("témoin", err)
	}
	change := func(i int) []byte { c := bytes.Clone(o); c[i] ^= 1; return c }
	for nom, c := range map[string]struct {
		p Photo
		o []byte
	}{
		"en-tête":            {p, change(20)},
		"premier morceau":    {p, change(enTeteFichier)},
		"deuxième morceau":   {p, change(enTeteFichier + morceauCt)},
		"manifeste":          {p, change(len(o) - 1)},
		"autre graine":       {Photo{[32]byte{3}, p.Taille}, o},
		"taille trop grande": {Photo{r, jpegMax + 1}, o},
		"bourrage lu":        {Photo{r, 3 * morceau}, o},
		"taille nulle":       {Photo{r, 0}, o},
		"coupée":             {p, o[:len(o)-1]},
		"vide":               {p, nil},
	} {
		if lu, err := c.p.Ouvrir(c.o); !errors.Is(err, ErrIllisible) || lu != nil {
			t.Error(nom, err)
		}
	}
}

func TestLirePhotos(t *testing.T) {
	une := append(bytes.Repeat([]byte{7}, 32), 0, 0, 1, 0)
	zeros := make([]byte, 20)
	for nom, c := range map[string]struct {
		o  []byte
		nb int
		ok bool
	}{
		"sans place":    {nil, 0, true},
		"aucune":        {zeros, 0, true},
		"une":           {append(append([]byte{1}, une...), zeros...), 1, true},
		"trois":         {append([]byte{3}, bytes.Repeat(une, 3)...), 3, true},
		"quatre":        {append([]byte{4}, bytes.Repeat(une, 4)...), 0, false},
		"coupée":        {append([]byte{2}, une...), 0, false},
		"taille nulle":  {append([]byte{1}, make([]byte, 36)...), 0, false},
		"reste non nul": {append(append([]byte{1}, une...), 1), 1, false},
	} {
		if l, ok := lirePhotos(c.o); ok != c.ok || ok && len(l) != c.nb {
			t.Error(nom, l, ok)
		}
	}
}
