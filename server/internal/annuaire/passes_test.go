package annuaire

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/privacypass"
)

// passesDe : un lot de laissez-passer du compte h, clé demandée puis signée, comme l'app.
func (b *banc) passesDe(t testing.TB, h [16]byte) ([][]byte, error) {
	t.Helper()
	p, err := b.a.EmettrePasses(context.Background(), b.courante(h), 0, nil)
	if err != nil {
		return nil, err
	}
	reqs, finir := b.aveugler(t, p.Cles[0], LotPasses)
	if p, err = b.a.EmettrePasses(context.Background(), b.courante(h), p.Periode, reqs); err != nil {
		return nil, err
	}
	return finir(p.Signatures), nil
}

// Une heure au plus depuis le début de la demi-heure qui signe ; refusé ensuite.
func TestPasseUneHeureAuPlus(t *testing.T) {
	b := nouveauBanc(t)
	b.clk.Add(time.Duration(PeriodePasse-b.clk.Now().Unix()%PeriodePasse) * time.Second) // début de demi-heure
	l, err := b.passesDe(t, b.compte(t, "moi"))
	if err != nil || len(l) != LotPasses {
		t.Fatal(len(l), err)
	}
	for _, c := range []struct{ avance, reste time.Duration }{{0, time.Hour}, {29 * time.Minute, 31 * time.Minute}, {30*time.Minute + 59*time.Second, time.Second}} {
		b.clk.Add(c.avance)
		if r, err := b.a.VerifierPasse(l[0]); err != nil || r != c.reste {
			t.Fatal(c, r, err)
		}
	}
	if _, err := b.a.VerifierPasse(l[0]); err != nil {
		t.Fatal("un laissez-passer resert :", err)
	}
	b.clk.Add(time.Second)
	if _, err := b.a.VerifierPasse(l[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("après une heure :", err)
	}
}

// Autre sorte de jeton, signature fausse ou clé d'une demi-heure à venir : refusés.
func TestPasseFaux(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "moi")
	l, err := b.passesDe(t, h)
	if err != nil {
		t.Fatal(err)
	}
	faux := bytes.Clone(l[0])
	faux[len(faux)-1] ^= 1
	for _, j := range [][]byte{faux, nil, l[0][1:], b.jetonsDe(t, h, Demande, 1)[0]} {
		if _, err := b.a.VerifierPasse(j); !errors.Is(err, ErrJeton) {
			t.Fatal(err)
		}
	}
	if _, err := b.a.OuvrirFenetre(l[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("laissez-passer pris pour un jeton de recherche :", err)
	}
	p, err := b.a.EmettrePasses(t.Context(), b.courante(h), 0, nil)
	if err != nil {
		t.Fatal(err)
	}
	reqs, _ := b.aveugler(t, p.Cles[1], LotPasses)
	if reqs[0][2] != sha256.Sum256(p.Cles[0])[31] {
		if _, err := b.a.EmettrePasses(t.Context(), b.courante(h), p.Periode, reqs); !errors.Is(err, ErrRequete) {
			t.Fatal("clé à venir signée :", err)
		}
	}
	// Demi-heure passée ou à venir : rien n'est signé, les clés du moment sont rendues.
	for _, d := range []int64{-1, 1} {
		if q, err := b.a.EmettrePasses(t.Context(), b.courante(h), p.Periode+d, reqs); err != nil || len(q.Signatures) != 0 || q.Periode != p.Periode {
			t.Fatal(q, err)
		}
	}
}

// Session fermée, lot d'une autre taille, plafond de l'heure, compte déjà dans la file : rien n'est signé.
func TestPassesRefuses(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "moi")
	p, err := b.a.EmettrePasses(t.Context(), b.courante(h), 0, nil)
	if err != nil {
		t.Fatal(err)
	}
	reqs, _ := b.aveugler(t, p.Cles[0], LotPasses)
	for _, n := range []int{1, LotPasses - 1} {
		if _, err := b.a.EmettrePasses(t.Context(), b.courante(h), p.Periode, reqs[:n]); !errors.Is(err, ErrRequete) {
			t.Fatal(n, err)
		}
	}
	rendre, err := b.a.jetons.passes.Prendre(t.Context(), h)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.EmettrePasses(t.Context(), b.courante(h), p.Periode, reqs); !errors.Is(err, privacypass.ErrOccupe) {
		t.Fatal(err)
	}
	rendre()
	c := b.courante(h)
	if _, err := b.db.Exec(`DELETE FROM sessions WHERE h=?`, h[:]); err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.EmettrePasses(t.Context(), c, p.Periode, reqs); !errors.Is(err, compte.ErrSession) {
		t.Fatal("session fermée :", err)
	}
	c = b.courante(b.compte(t, "autre"))
	for range 24 {
		if _, err := b.a.EmettrePasses(t.Context(), c, p.Periode, reqs); err != nil {
			t.Fatal(err)
		}
	}
	var lim compte.ErrLimit
	if _, err := b.a.EmettrePasses(t.Context(), c, p.Periode, reqs); !errors.As(err, &lim) {
		t.Fatal("25e lot :", err)
	}
}

// L'annonce dit les empreintes des clés passée (zéro si elle n'a jamais existé), en cours et suivante, celles que
// rend la session ; un redémarrage n'en change aucune, et les clés anciennes sont effacées.
func TestAnnoncePasses(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "moi")
	p, err := b.a.EmettrePasses(t.Context(), b.courante(h), 0, nil)
	if err != nil {
		t.Fatal(err)
	}
	a, err := b.a.AnnoncePasses()
	k0, k1 := sha256.Sum256(p.Cles[0]), sha256.Sum256(p.Cles[1])
	if err != nil || a.Periode != p.Periode || a.Kids != [3][32]byte{{}, k0, k1} {
		t.Fatal(a, err)
	}
	b.a.jetons.cache = nil // redémarrage
	if c, err := b.a.AnnoncePasses(); err != nil || c != a {
		t.Fatal(c, err)
	}
	b.clk.Add(PeriodePasse * time.Second)
	if c, err := b.a.AnnoncePasses(); err != nil || c.Kids[0] != k0 || c.Kids[1] != k1 || c.Kids[2] == ([32]byte{}) {
		t.Fatal(c, err)
	}
	if err := b.a.TirerPasses(t.Context()); err != nil {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT count(*) FROM annuaire_cles WHERE sorte=4`); n != avancePasses+2 {
		t.Fatal(n, "clés tirées d'avance")
	}
	b.clk.Add(72 * time.Hour)
	if _, err := b.a.AnnoncePasses(); err != nil {
		t.Fatal(err)
	}
	if err := b.a.Purger(); err != nil {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT count(*) FROM annuaire_cles WHERE sorte=4`); n != 2 {
		t.Fatal(n, "clés gardées")
	}
}

// BenchmarkEmettrePasses : POST /api/directory/passes, 6 signatures aveugles.
func BenchmarkEmettrePasses(bm *testing.B) {
	b := nouveauBanc(bm)
	hs := make([][16]byte, (bm.N+23)/24)
	for i := range hs {
		hs[i] = b.compte(bm, nom("passe", i))
	}
	p, err := b.a.EmettrePasses(bm.Context(), b.courante(hs[0]), 0, nil)
	if err != nil {
		bm.Fatal(err)
	}
	reqs, _ := b.aveugler(bm, p.Cles[0], LotPasses)
	bm.ResetTimer()
	for i := range bm.N {
		if _, err := b.a.EmettrePasses(context.Background(), b.courante(hs[i/24]), p.Periode, reqs); err != nil {
			bm.Fatal(err)
		}
	}
}

// BenchmarkVerifierPasse : chaque ouverture de la connexion des boîtes et chaque renouvellement ; « inconnue » : une
// clé que le serveur n'a pas, refusée sans calcul RSA.
func BenchmarkVerifierPasse(bm *testing.B) {
	b := nouveauBanc(bm)
	l, err := b.passesDe(bm, b.compte(bm, "moi"))
	if err != nil {
		bm.Fatal(err)
	}
	bm.Run("bonne", func(bm *testing.B) {
		for bm.Loop() {
			if _, err := b.a.VerifierPasse(l[0]); err != nil {
				bm.Fatal(err)
			}
		}
	})
	inconnue := bytes.Clone(l[0])
	rand.Read(inconnue[66:98])
	bm.Run("inconnue", func(bm *testing.B) {
		for bm.Loop() {
			if _, err := b.a.VerifierPasse(inconnue); err == nil {
				bm.Fatal("acceptée")
			}
		}
	})
}
