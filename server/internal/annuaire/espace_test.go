package annuaire

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/paris"
	"github.com/skoow/shhdrop/server/internal/privacypass"
)

// placesFausses : sort de chaque jeton, par empreinte ; absent : boites.PlacePrise.
type placesFausses map[[32]byte]boites.SortPlace

func (p placesFausses) RendrePlaces(l []boites.Rendu) ([]boites.SortPlace, error) {
	out := make([]boites.SortPlace, len(l))
	for i, r := range l {
		out[i] = p[r.Jeton]
	}
	return out, nil
}

func (placesFausses) PlacerMoment([32]byte, [16]byte, int, []boites.JetonEspace) error { return nil }
func (placesFausses) LibererMoments(func([16]byte) bool) error                         { return nil }

func bancEspace(t testing.TB) *banc {
	b := nouveauBanc(t)
	b.a.places = placesFausses{}
	return b
}

func (b *banc) auj() int64 { return paris.Etiquette(b.clk.Now()) }

// espaceDe : lot d'espace du jour donné pour le compte h.
func (b *banc) espaceDe(t testing.TB, h [16]byte, jour int64) ([][]byte, error) {
	t.Helper()
	cle, err := b.a.jetons.cle(jour, sorteEspace, true)
	if err != nil {
		t.Fatal(err)
	}
	reqs, finir := b.aveugler(t, cle.SPKI, LotEspace)
	sigs, err := b.a.EmettreEspace(t.Context(), b.courante(h), jour, reqs)
	if err != nil {
		return nil, err
	}
	return finir(sigs), nil
}

// Sept jours pour un compte neuf, puis un par jour : un lot de chacun fait 5 Go.
func TestEspaceLots(t *testing.T) {
	b := bancEspace(t)
	h := b.compte(t, "moi")
	limite := func(jour int64) {
		t.Helper()
		var lim compte.ErrLimit
		if _, err := b.espaceDe(t, h, jour); !errors.As(err, &lim) || lim.Retry <= 0 {
			t.Fatal(err)
		}
	}
	auj := b.auj()
	for j := premierEspace(auj); j <= auj; j += jourS {
		for range limits.LotsEspace {
			if l, err := b.espaceDe(t, h, j); err != nil || len(l) != LotEspace {
				t.Fatal(len(l), err)
			}
		}
		limite(j)
	}
	limite(premierEspace(auj))
	if _, err := b.espaceDe(t, b.compte(t, "autre"), auj); err != nil {
		t.Fatal(err)
	}
	b.clk.Add(24 * time.Hour)
	if _, err := b.espaceDe(t, h, b.auj()); err != nil {
		t.Fatal(err)
	}
	if o := int64(boites.JoursEspace*LotEspace*boites.MorceauxCanal) << 16; o < 5_000_000_000 || o > 5_200_000_000 {
		t.Fatal(o)
	}
}

// Un jeton dit le jour de sa clé, vaut sept jours, et ne sert à rien d'autre ; la clé échue est effacée.
func TestEspaceValidite(t *testing.T) {
	b := bancEspace(t)
	h := b.compte(t, "moi")
	jour := b.auj()
	l, err := b.espaceDe(t, h, jour)
	if err != nil {
		t.Fatal(err)
	}
	faux := bytes.Clone(l[0])
	faux[len(faux)-1] ^= 1
	for _, j := range [][]byte{nil, faux, l[0][1:], b.jetonsDe(t, h, Demande, 1)[0]} {
		if _, err := b.a.VerifierEspace(j); !errors.Is(err, ErrJeton) {
			t.Fatal(err)
		}
	}
	if err := b.a.DepenserJeton(Demande, l[0]); !errors.Is(err, ErrJeton) {
		t.Fatal(err)
	}
	b.clk.Add(6 * 24 * time.Hour)
	if err := b.a.Purger(); err != nil {
		t.Fatal(err)
	}
	if j, err := b.a.VerifierEspace(l[0]); err != nil || j != jour {
		t.Fatal(j, err)
	}
	b.clk.Add(24 * time.Hour)
	if _, err := b.a.VerifierEspace(l[0]); !errors.Is(err, ErrJeton) {
		t.Fatal(err)
	}
	if err := b.a.Purger(); err != nil {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT count(*) FROM annuaire_cles WHERE sorte=6 AND jour<=?`, jour); n != 0 {
		t.Fatal("clé échue gardée")
	}
}

func TestEspaceRefus(t *testing.T) {
	b := bancEspace(t)
	h := b.compte(t, "moi")
	auj := b.auj()
	cle, err := b.a.jetons.cle(auj, sorteEspace, true)
	if err != nil {
		t.Fatal(err)
	}
	reqs, _ := b.aveugler(t, cle.SPKI, LotEspace)
	refuse := func(jour int64, reqs [][]byte) {
		t.Helper()
		if _, err := b.a.EmettreEspace(t.Context(), b.courante(h), jour, reqs); !errors.Is(err, ErrRequete) {
			t.Fatal(err)
		}
	}
	refuse(auj, nil)
	refuse(auj, reqs[1:])
	refuse(auj+1, reqs)
	refuse(auj+jourS, reqs)
	refuse(auj-boites.JoursEspace*jourS, reqs)
	refuse(auj-jourS, reqs) // faites pour une autre clé
	b.a.places = nil
	refuse(auj, reqs)
	if l, err := b.a.ClesEspace(t.Context()); l != nil || err != nil {
		t.Fatal(len(l), err)
	}
	b.a.places = placesFausses{}
	l, err := b.a.ClesEspace(t.Context())
	if err != nil || len(l) != boites.JoursEspace || l[6].Jour != auj || !bytes.Equal(l[6].SPKI, cle.SPKI) {
		t.Fatal(len(l), err)
	}
	if b.compter(t, `SELECT count(*) FROM annuaire_cles WHERE sorte=6 AND jour=?`, auj+jourS) != 1 {
		t.Fatal("clé du lendemain pas tirée")
	}
	if _, err := b.a.EmettreEspace(t.Context(), b.courante(h), auj, reqs); err != nil {
		t.Fatal(err)
	}
}

func BenchmarkVerifierEspace(bm *testing.B) {
	b := bancEspace(bm)
	l, err := b.espaceDe(bm, b.compte(bm, "moi"), b.auj())
	if err != nil {
		bm.Fatal(err)
	}
	for bm.Loop() {
		if _, err := b.a.VerifierEspace(l[0]); err != nil {
			bm.Fatal(err)
		}
	}
}

// Un compte prend ses lots d'espace pendant qu'il demande ses autres jetons ; un seul lot à la fois.
func TestEspaceEnMemeTemps(t *testing.T) {
	b := bancEspace(t)
	h := b.compte(t, "moi")
	for _, f := range []*privacypass.File{b.a.jetons.file, b.a.jetons.passes} {
		rendre, err := f.Prendre(t.Context(), h)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := b.espaceDe(t, h, b.auj()); err != nil {
			t.Error(err)
		}
		rendre()
	}
	rendre, err := b.a.jetons.espace.Prendre(t.Context(), h)
	if err != nil {
		t.Fatal(err)
	}
	defer rendre()
	if _, err := b.espaceDe(t, h, b.auj()); !errors.Is(err, privacypass.ErrOccupe) {
		t.Fatal(err)
	}
}

// Seul un jeton dont la place est libre est échangé, contre un jeton du même jour.
func TestEspaceRendu(t *testing.T) {
	b := bancEspace(t)
	h := b.compte(t, "moi")
	jour := b.auj() - 2*jourS
	l, err := b.espaceDe(t, h, jour)
	if err != nil {
		t.Fatal(err)
	}
	cle, err := b.a.jetons.cle(jour, sorteEspace, false)
	if err != nil {
		t.Fatal(err)
	}
	p := placesFausses{sha256.Sum256(l[0]): boites.PlaceRendue, sha256.Sum256(l[2]): boites.JetonNeuf}
	b.a.places = p
	faux := bytes.Clone(l[3])
	faux[200] ^= 1
	reqs, finir := b.aveugler(t, cle.SPKI, 4)
	r, err := b.a.RendreEspace(t.Context(), [][]byte{l[0], l[1], l[2], faux}, reqs)
	if err != nil {
		t.Fatal(err)
	}
	for i, sort := range []boites.SortPlace{boites.PlaceRendue, boites.PlacePrise, boites.JetonNeuf, boites.JetonPerdu} {
		if r[i].Sort != sort || (r[i].Signature != nil) != (i == 0) {
			t.Fatal(i, r[i].Sort, len(r[i].Signature))
		}
	}
	neuf := finir([][]byte{r[0].Signature})[0]
	if j, err := b.a.VerifierEspace(neuf); err != nil || j != jour {
		t.Fatal(j, err)
	}
	// Réponse perdue : la même demande rend la même signature.
	if x, err := b.a.RendreEspace(t.Context(), l[:1], reqs[:1]); err != nil || !bytes.Equal(x[0].Signature, r[0].Signature) {
		t.Fatal(err)
	}
	// Échu.
	b.clk.Add(boites.JoursEspace * 24 * time.Hour)
	if x, err := b.a.RendreEspace(t.Context(), l[:1], reqs[:1]); err != nil || x[0].Sort != boites.JetonPerdu || x[0].Signature != nil {
		t.Fatal(x, err)
	}
}

func TestEspaceRenduRefus(t *testing.T) {
	b := bancEspace(t)
	h := b.compte(t, "moi")
	l, err := b.espaceDe(t, h, b.auj())
	if err != nil {
		t.Fatal(err)
	}
	cle, _ := b.a.jetons.cle(b.auj(), sorteEspace, false)
	hier, _ := b.a.jetons.cle(b.auj()-jourS, sorteEspace, true)
	reqs, _ := b.aveugler(t, cle.SPKI, boites.JetonsMax+1)
	autres, _ := b.aveugler(t, hier.SPKI, 1)
	refuse := func(jetons, demandes [][]byte) {
		t.Helper()
		if _, err := b.a.RendreEspace(t.Context(), jetons, demandes); !errors.Is(err, ErrRequete) {
			t.Error(err)
		}
	}
	refuse(nil, nil)
	refuse(l[:2], reqs[:1])
	refuse(slices.Repeat(l[:1], boites.JetonsMax+1), reqs)
	refuse(l[:1], [][]byte{nil})
	if cle.Kid[31] != hier.Kid[31] {
		refuse(l[:1], autres)
	}
	h0 := sha256.Sum256(l[0])
	rendre, err := b.a.jetons.espace.Prendre(t.Context(), [16]byte(h0[:]))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.RendreEspace(t.Context(), l[:1], reqs[:1]); !errors.Is(err, privacypass.ErrOccupe) {
		t.Error(err)
	}
	rendre()
	b.a.places = nil
	refuse(l[:1], reqs[:1])
}
