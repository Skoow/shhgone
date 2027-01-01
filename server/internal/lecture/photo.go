package lecture

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
)

// Photo jointe à un signalement : sa graine et sa taille, dans le texte scellé. Le serveur garde la photo chiffrée, au
// format d'un fichier de conversation (engine/core/src/fichier.rs), palier 16.
type Photo struct {
	R      [32]byte
	Taille uint32
}

const (
	photosMax     = 3
	palierPhoto   = 16
	morceau       = 64 << 10
	morceauCt     = morceau + 16
	enTeteFichier = 48
	taillePhoto   = enTeteFichier + palierPhoto*morceauCt
	jpegMax       = (palierPhoto - 1) * morceau
)

// lirePhotos : nombre (u8), puis graine (32) ‖ taille (u32) de chacune ; le reste à zéro.
func lirePhotos(o []byte) ([]Photo, bool) {
	if len(o) == 0 {
		return nil, true
	}
	nb, o := int(o[0]), o[1:]
	if nb > photosMax || len(o) < nb*36 {
		return nil, false
	}
	var l []Photo
	for ; nb > 0; nb-- {
		p := Photo{[32]byte(o[:32]), binary.BigEndian.Uint32(o[32:])}
		if p.Taille == 0 || p.Taille > jpegMax {
			return nil, false
		}
		l, o = append(l, p), o[36:]
	}
	return l, len(bytes.Trim(o, "\x00")) == 0
}

// Ouvrir : les octets de l'image, tels que l'app les a choisis : jamais affichés sans être redessinés. Refus : ErrIllisible.
func (p Photo) Ouvrir(o []byte) ([]byte, error) {
	if len(o) != taillePhoto || p.Taille == 0 || p.Taille > jpegMax {
		return nil, ErrIllisible
	}
	image, err := ouvrirFichier(p.R[:], o)
	if err != nil || len(image) != int(p.Taille) {
		return nil, ErrIllisible
	}
	return image, nil
}

// ouvrirFichier : fichier de conversation o, de graine r.
func ouvrirFichier(r, o []byte) ([]byte, error) {
	h := hmac.New(sha256.New, r)
	h.Write([]byte("shhdrop/v2/engagement"))
	tete := h.Sum(append([]byte("SHH2\x02"), make([]byte, 11)...))
	dernier := (len(o)-enTeteFichier)/morceauCt - 1
	if dernier < 0 || (len(o)-enTeteFichier)%morceauCt != 0 || !bytes.Equal(o[:enTeteFichier], tete) {
		return nil, ErrIllisible
	}
	o = o[enTeteFichier:]
	m, err := gcm(r, "shhdrop/v2/contenu").Open(nil, nonce(dernier, 1), o[dernier*morceauCt:], tete)
	if err != nil {
		return nil, ErrIllisible
	}
	fin := len(m) - 4
	n := int(binary.BigEndian.Uint32(m[fin:]))
	var man struct {
		Items []struct {
			K      string `json:"k"`
			Taille int    `json:"size"`
		} `json:"items"`
	}
	if n > fin || json.Unmarshal(m[fin-n:fin], &man) != nil || len(man.Items) != 1 {
		return nil, ErrIllisible
	}
	taille := man.Items[0].Taille
	k, err := base64.RawURLEncoding.DecodeString(man.Items[0].K)
	if err != nil || len(k) != 32 || taille < 1 || taille > dernier*morceau {
		return nil, ErrIllisible
	}
	a := gcm(k, "shhdrop/v2/element")
	clair := make([]byte, 0, taille+morceau)
	for i := 0; i*morceau < taille; i++ {
		if clair, err = a.Open(clair, nonce(i, 0), o[i*morceauCt:(i+1)*morceauCt], []byte("shhdrop/v2/element-ad")); err != nil {
			return nil, ErrIllisible
		}
	}
	return clair[:taille], nil
}

// gcm : AES-256-GCM sous HKDF-SHA-256(graine, info) ; ces tailles ne peuvent pas échouer.
func gcm(graine []byte, info string) cipher.AEAD {
	cle, err := hkdf.Key(sha256.New, graine, nil, info, 32)
	if err != nil {
		panic(err)
	}
	b, err := aes.NewCipher(cle)
	if err != nil {
		panic(err)
	}
	a, err := cipher.NewGCM(b)
	if err != nil {
		panic(err)
	}
	return a
}

func nonce(n, dernier int) []byte {
	iv := make([]byte, 12)
	binary.BigEndian.PutUint64(iv[3:], uint64(n))
	iv[11] = byte(dernier)
	return iv
}
