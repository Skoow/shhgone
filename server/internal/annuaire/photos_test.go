package annuaire

import (
	"bytes"
	"crypto/rand"
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/segments"
)

type bancPhotos struct {
	*banc
	st   *blob.Store
	gele bool
}

func bancP(t testing.TB) *bancPhotos {
	t.Helper()
	b := &bancPhotos{banc: bancSignale(t), st: &blob.Store{Dir: filepath.Join(t.TempDir(), "signalements")}}
	b.ouvrir(t, 1<<40)
	return b
}

func (b *bancPhotos) ouvrir(t testing.TB, max int64) {
	t.Helper()
	if err := b.a.OuvrirPhotos(b.st, max, func() bool { return b.gele }); err != nil {
		t.Fatal(err)
	}
}

// avec : y signale x avec n photos.
func (b *bancPhotos) avec(t testing.TB, x, y identite, n uint8) [16]byte {
	t.Helper()
	r := b.signalement(x, y, 1)
	r.Photos = n
	p, err := b.a.Signaler(r, b.jetonSignalement(t))
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func photo() []byte {
	o := make([]byte, 1_048_880)
	rand.Read(o)
	return o
}

func (b *bancPhotos) poser(t testing.TB, p [16]byte, n int, o []byte) {
	t.Helper()
	if err := b.a.RecevoirPhoto(p, n, o); err != nil {
		t.Fatal(n, err)
	}
}

// lue : la photo n de p ; nil : pas là.
func (b *bancPhotos) lue(t testing.TB, p [16]byte, n int) []byte {
	t.Helper()
	s, err := b.a.PhotoSignalee(p, n)
	if errors.Is(err, compte.ErrEtape) {
		return nil
	}
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	o, err := io.ReadAll(s)
	if err != nil {
		t.Fatal(err)
	}
	return o
}

func (b *bancPhotos) fichiers(t testing.TB) int {
	t.Helper()
	l, err := b.st.List()
	if err != nil {
		t.Fatal(err)
	}
	return len(l)
}

func (b *bancPhotos) purger(t testing.TB) {
	t.Helper()
	if err := b.a.PurgerPhotos(); err != nil {
		t.Fatal(err)
	}
}

// Trois photos gardées, rendues telles quelles ; renvoyée, une photo ne remplace pas la première ; une de plus n'est
// pas gardée.
func TestPhotosSignalement(t *testing.T) {
	b := bancP(t)
	x, y := b.personne(t, "lea", 40).id, b.personne(t, "marc", 40).id
	p := b.avec(t, x, y, 2)
	u, v := photo(), photo()
	if b.lue(t, p, 0) != nil {
		t.Fatal("lue avant d'arriver")
	}
	b.poser(t, p, 1, v)
	b.poser(t, p, 0, u)
	b.poser(t, p, 0, photo())
	b.poser(t, p, 2, photo())
	if !bytes.Equal(b.lue(t, p, 0), u) || !bytes.Equal(b.lue(t, p, 1), v) || b.lue(t, p, 2) != nil {
		t.Fatal("photos changées")
	}
	for _, n := range []int{-1, 3} {
		if err := b.a.RecevoirPhoto(p, n, u); !errors.Is(err, segments.ErrBadRequest) {
			t.Fatal(n, err)
		}
	}
	if err := b.a.RecevoirPhoto(p, 0, u[1:]); !errors.Is(err, segments.ErrBadRequest) {
		t.Fatal("taille", err)
	}
	b.signaler(t, x, b.personne(t, "zoe", 1).id, MotifEnfant)
	d, err := b.a.Textes(b.file(t)[0].N)
	if err != nil {
		t.Fatal(err)
	}
	vu := 0
	for _, e := range d.Textes {
		if len(e.Photos) > 0 {
			vu++
			if !bytes.Equal(e.Photos, p[:]) || e.Recues != 3 {
				t.Fatal(e.Photos, e.Recues)
			}
		}
	}
	if vu != 1 {
		t.Fatal(vu)
	}
}

// Déjà signalée, inconnue, ou soi-même : un envoi est rendu quand même, et rien n'est gardé.
func TestPhotosMemeReponse(t *testing.T) {
	b := bancP(t)
	x, y := b.personne(t, "lea", 40).id, b.personne(t, "marc", 40).id
	b.avec(t, x, y, 1)
	var vide [16]byte
	l := map[string][16]byte{"déjà signalée": b.avec(t, x, y, 1), "inconnue": b.avec(t, nouvelleIdentite(), y, 1)}
	for nom, p := range l {
		if p == vide {
			t.Fatal(nom, "se distingue")
		}
		b.poser(t, p, 0, photo())
		if b.lue(t, p, 0) != nil {
			t.Fatal(nom, "gardée")
		}
	}
	if b.fichiers(t) != 1 {
		t.Fatal(b.fichiers(t))
	}
	if p := b.avec(t, b.personne(t, "paul", 40).id, y, 0); p != vide {
		t.Fatal("sans photo")
	}
	r := b.signalement(x, y, 1)
	r.Photos = 4
	if _, err := b.a.Signaler(r, b.jetonSignalement(t)); !errors.Is(err, ErrRequete) {
		t.Fatal(err)
	}
}

// Plein, en pause ou fermé : le signalement est pris, sans ses photos.
func TestPhotosPlein(t *testing.T) {
	b := bancP(t)
	y := b.personne(t, "marc", 40).id
	var vide [16]byte
	b.ouvrir(t, 3*1_048_880-1)
	if b.avec(t, b.personne(t, "lea", 40).id, y, 3) != vide || b.avec(t, b.personne(t, "eva", 40).id, y, 2) == vide {
		t.Fatal("place")
	}
	b.ouvrir(t, 1<<40)
	b.gele = true
	if b.avec(t, b.personne(t, "ana", 40).id, y, 1) != vide {
		t.Fatal("en pause")
	}
	var n int
	if err := b.db.QueryRow(`SELECT count(*) FROM signalements`).Scan(&n); err != nil || n != 3 || b.fichiers(t) != 1 {
		t.Fatal(n, b.fichiers(t), err)
	}
}

// Effacées avec le signalement ; jamais envoyées : la place est rendue le surlendemain ; fichier perdu : plus annoncé.
func TestPurgerPhotos(t *testing.T) {
	b := bancP(t)
	x, y := b.personne(t, "lea", 40), b.personne(t, "marc", 40).id
	p := b.avec(t, x.id, y, 1)
	b.poser(t, p, 0, photo())
	q := b.avec(t, b.personne(t, "eva", 40).id, y, 1)
	b.purger(t)
	if b.fichiers(t) != 2 {
		t.Fatal(b.fichiers(t))
	}
	b.clk.Add(48 * time.Hour)
	b.purger(t)
	if b.fichiers(t) != 1 || b.lue(t, p, 0) == nil {
		t.Fatal("jamais envoyées")
	}
	b.poser(t, q, 0, photo())
	if b.lue(t, q, 0) != nil {
		t.Fatal("après coup")
	}
	if _, err := b.db.Exec(`DELETE FROM comptes WHERE h=?`, x.h[:]); err != nil {
		t.Fatal(err)
	}
	b.purger(t)
	if b.fichiers(t) != 0 || b.lue(t, p, 0) != nil {
		t.Fatal("gardées après le compte")
	}
	z := b.avec(t, b.personne(t, "ana", 40).id, y, 1)
	b.poser(t, z, 0, photo())
	if err := b.st.Delete(nomMoment(z[:])); err != nil {
		t.Fatal(err)
	}
	b.purger(t)
	if b.lue(t, z, 0) != nil {
		t.Fatal("annoncée sans fichier")
	}
}

// Le serveur ne garde ni date, ni qui signale à côté des photos.
func TestPhotosSansTrace(t *testing.T) {
	b := bancP(t)
	p := b.avec(t, b.personne(t, "lea", 40).id, b.personne(t, "marc", 40).id, 1)
	b.poser(t, p, 0, photo())
	b.purger(t)
	l, err := os.ReadDir(b.st.Dir)
	if err != nil || len(l) != 1 || l[0].Name() != nomMoment(p[:]) {
		t.Fatal(l, err)
	}
	if i, err := l[0].Info(); err != nil || i.ModTime().Unix() != 0 {
		t.Fatal(i.ModTime(), err)
	}
}

func BenchmarkRecevoirPhoto(bm *testing.B) {
	b := bancP(bm)
	y, o := b.personne(bm, "marc", 40).id, photo()
	x := b.personne(bm, "lea", 40).id
	p := b.avec(bm, x, y, 3)
	bm.ResetTimer()
	for range bm.N {
		if _, err := b.db.Exec(`UPDATE signalements SET recues=0 WHERE photos=?`, p[:]); err != nil {
			bm.Fatal(err)
		}
		if err := b.a.RecevoirPhoto(p, 0, o); err != nil {
			bm.Fatal(err)
		}
	}
}
