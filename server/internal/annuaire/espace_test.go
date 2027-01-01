package annuaire

import (
	"bytes"
	"errors"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/paris"
	"github.com/skoow/shhdrop/server/internal/privacypass"
)

func bancEspace(t testing.TB) *banc {
	b := nouveauBanc(t)
	b.a.fichiers = true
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
	b.a.fichiers = false
	refuse(auj, reqs)
	if l, err := b.a.ClesEspace(t.Context()); l != nil || err != nil {
		t.Fatal(len(l), err)
	}
	b.a.fichiers = true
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
