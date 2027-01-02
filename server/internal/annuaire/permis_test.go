package annuaire

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// payees : toutes les identités ajoutées ont payé l'exercice en cours (essais qui ne portent pas sur les permis).
func (b *banc) payees(t testing.TB) {
	t.Helper()
	x := b.a.exercice()
	if _, err := b.db.Exec(`UPDATE annuaire SET exercice=?, fin_jour=min(efface_jour, ?) WHERE h IS NULL AND exercice<?`, x, debutExercice(x+1), x); err != nil {
		t.Fatal(err)
	}
}

// permis : les permis (fixe, jetable) du compte h pour l'exercice x.
func (b *banc) permis(t testing.TB, h [16]byte, x int64) [2][]byte {
	t.Helper()
	p, err := b.emettrePermis(t, h, x)
	if err != nil {
		t.Fatal(x, err)
	}
	return p
}

func (b *banc) emettrePermis(t testing.TB, h [16]byte, x int64) (p [2][]byte, err error) {
	t.Helper()
	_, cles, err := b.a.ClesPermis(x)
	if err != nil {
		return p, err
	}
	var reqs [2][]byte
	var finir [2]func([][]byte) [][]byte
	for i, c := range cles {
		r, f := b.aveugler(t, c.SPKI, 1)
		reqs[i], finir[i] = r[0], f
	}
	sigs, err := b.a.EmettrePermis(context.Background(), b.courante(h), x, reqs)
	if err != nil {
		return p, err
	}
	for i := range p {
		p[i] = finir[i](sigs[i : i+1])[0]
	}
	return p, nil
}

func exiger(t testing.TB) {
	permisExige = true
	t.Cleanup(func() { permisExige = false })
}

func (b *banc) vivantes(t testing.TB, jetable bool) int {
	t.Helper()
	return b.compter(t, `SELECT count(*) FROM annuaire WHERE h IS NULL AND jetable=? AND fin_jour>?`, jetable, int64(b.a.jour())*jourS)
}

func (b *banc) aExercice(x int64, jours int) {
	b.clk.Add(time.Unix(debutExercice(x), 0).Add(time.Duration(jours)*24*time.Hour + time.Hour).Sub(b.clk.Now()))
}

// App modifiée, cent jours : chaque jour elle demande tout ce que le serveur donne, crée, paie, supprime et se fait rendre ce
// qu'elle peut. Jamais plus d'une fixe et d'une jetable vivantes ; son compte banni, plus aucune.
func TestJamaisPlusQuePermis(t *testing.T) {
	exiger(t)
	b := nouveauBanc(t)
	h := b.compte(t, "lea")
	b.aExercice(b.a.exercice()+1, 0)
	var libres [2]map[int64][][]byte // permis en main, par exercice
	libres[0], libres[1] = map[int64][][]byte{}, map[int64][][]byte{}
	type tenue struct {
		e       Ecriture
		jetable int
	}
	var l []tenue
	prendre := func(s int, x int64) []byte {
		p := libres[s][x]
		if len(p) == 0 {
			return nil
		}
		libres[s][x] = p[1:]
		return p[0]
	}
	total := 0
	for jour := range 100 {
		if jour == 80 {
			if _, err := b.c.Bannir(h, 1); err != nil {
				t.Fatal(err)
			}
		}
		c := b.a.exercice()
		for x := c - 1; x <= c+1; x++ {
			if p, err := b.emettrePermis(t, h, x); err == nil {
				libres[0][x], libres[1][x] = append(libres[0][x], p[0]), append(libres[1][x], p[1])
			}
		}
		for i, j := range l {
			for x := c - 1; x <= c+1; x++ {
				if p := prendre(j.jetable, x); p != nil {
					if n, err := b.a.PayerPermis(j.e.SBoite, x, p); err != nil || n < x {
						libres[j.jetable][x] = append(libres[j.jetable][x], p)
					}
				}
				for range 2 {
					_, cles, err := b.a.ClesPermis(x)
					if err != nil {
						continue
					}
					r, f := b.aveugler(t, cles[j.jetable].SPKI, 1)
					if s, err := b.a.RendrePermis(context.Background(), j.e.SBoite, x, r[0]); err == nil {
						libres[j.jetable][x] = append(libres[j.jetable][x], f([][]byte{s})[0])
					}
				}
			}
			if i%5 == jour%5 && jour%3 == 0 {
				if err := b.a.SupprimerIdentite(j.e.SBoite); err != nil {
					t.Fatal(err)
				}
			}
		}
		for s := range 2 {
			if p := prendre(s, c); p != nil {
				js, err := b.emettre(t, h, Identite, 1)
				if err != nil {
					libres[s][c] = append(libres[s][c], p)
					continue
				}
				e := nouvelleIdentite().cleDu(b.a.jour()).ecriture(fmt.Sprintf("x%05d", total), Trouvable)
				if _, _, err := b.a.CreerIdentite(e, s*7, js[0], p); err != nil {
					t.Fatal(jour, err)
				}
				total++
				l = append(l, tenue{e, s})
			}
		}
		if f, j := b.vivantes(t, false), b.vivantes(t, true); f > 1 || j > 1 {
			t.Fatalf("jour %d : %d fixes, %d jetables", jour, f, j)
		}
		if _, err := b.c.Effacer(b.clk.Now()); err != nil {
			t.Fatal(err)
		}
		if err := b.a.Purger(); err != nil {
			t.Fatal(err)
		}
		b.clk.Add(24 * time.Hour)
		l = l[max(0, len(l)-8):]
	}
	if total < 12 {
		t.Fatal("l'essai ne crée rien :", total)
	}
	b.clk.Add((compte.JoursExercice + avancePermis) * 24 * time.Hour)
	if f, j := b.vivantes(t, false), b.vivantes(t, true); f+j != 0 {
		t.Fatal("compte banni :", f, j)
	}
}

// Les mêmes demandes sont signées de nouveau ; d'autres, jamais, ni pour un exercice dépassé ; le suivant ne se demande
// que 7 jours avant.
func TestEmettrePermis(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "lea")
	x := b.a.exercice() + 1
	b.aExercice(x, 20)
	if _, err := b.emettrePermis(t, h, x+1); !errors.Is(err, ErrRequete) {
		t.Fatal("trop tôt :", err)
	}
	b.aExercice(x, 21)
	demandes := func(x int64) (r [2][]byte) {
		_, cles, err := b.a.ClesPermis(x)
		if err != nil {
			t.Fatal(err)
		}
		for i, c := range cles {
			l, _ := b.aveugler(t, c.SPKI, 1)
			r[i] = l[0]
		}
		return r
	}
	signer := func(x int64, r [2][]byte) error {
		_, err := b.a.EmettrePermis(context.Background(), b.courante(h), x, r)
		return err
	}
	r, suite := demandes(x), demandes(x+1)
	for i, c := range []struct {
		x    int64
		r    [2][]byte
		veut error
	}{{x, r, nil}, {x, r, nil}, {x, demandes(x), ErrPermisPris}, {x + 1, suite, nil}, {x, r, nil},
		{x + 1, suite, nil}, {x - 1, demandes(x - 1), ErrPermisPris}, {x, demandes(x), ErrPermisPris}, {x - exercicesGardes - 1, r, ErrRequete}} {
		if err := signer(c.x, c.r); err != c.veut && !errors.Is(err, c.veut) {
			t.Fatal(i, err)
		}
	}
	if _, err := b.c.Bannir(h, 1); err != nil {
		t.Fatal(err)
	}
	if err := signer(x, r); !errors.Is(err, compte.ErrSession) {
		t.Fatal("compte banni :", err)
	}
}

// Téléphone éteint un an : l'identité s'endort, garde son pseudo, puis paie chaque exercice manqué et revit.
func TestReveil(t *testing.T) {
	exiger(t)
	b := nouveauBanc(t)
	h := b.compte(t, "lea")
	x := b.a.exercice() + 1
	b.aExercice(x, 2)
	id, e := b.creerAvec(t, "velo", 0, h, b.permis(t, h, x)[0])
	if err := b.a.PoserKeyPackagesIdentite(e.SBoite, kps(2), 1); err != nil {
		t.Fatal(err)
	}
	b.aExercice(x+13, 1)
	if _, err := b.c.Effacer(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if b.trouve(t, "velo") || slices.Contains(b.suggerer(t, "velo"), "velo") || b.compter(t, `SELECT count(*) FROM annuaire WHERE canon IS NOT NULL`) != 0 {
		t.Fatal("endormie et trouvée")
	}
	id = id.cleDu(b.a.jour())
	e = id.dans(id.ecriture("velo", Trouvable), e.SBoite)
	for nom, err := range map[string]error{
		"écriture":     func() error { _, err := b.a.EcrireIdentite(e, nil); return err }(),
		"KeyPackages":  b.a.PoserKeyPackagesIdentite(e.SBoite, kps(1), 0),
		"prolongation": b.a.ProlongerIdentite(e.SBoite, 1),
	} {
		if !errors.Is(err, ErrEndormie) {
			t.Error(nom, err)
		}
	}
	b.clk.Add(time.Hour)
	if err := b.a.Deposer(Boite(e.SBoite), demande(), b.jetonsDe(t, h, Demande, 1)[0]); err != nil || b.compter(t, `SELECT count(*) FROM demandes`) != 0 {
		t.Fatal("demande gardée :", err)
	}
	p := b.permis(t, h, x+1)
	if _, err := b.a.PayerPermis(e.SBoite, x+13, p[0]); !errors.Is(err, ErrRequete) {
		t.Fatal("exercice sauté :", err)
	}
	for y := x + 1; y <= x+13; y++ {
		if b.vivantes(t, false) != 0 {
			t.Fatal("réveillée trop tôt", y)
		}
		if y > x+1 {
			p = b.permis(t, h, y)
		}
		if _, err := b.a.PayerPermis(e.SBoite, y, p[1]); !errors.Is(err, ErrJeton) {
			t.Fatal("permis de jetable :", err)
		}
		for range 2 { // réponse perdue
			if n, err := b.a.PayerPermis(e.SBoite, y, p[0]); err != nil || n != y {
				t.Fatal(n, err)
			}
		}
	}
	if _, err := b.a.EcrireIdentite(e, b.jetonsDe(t, h, Demande, 1)[0]); err != nil || !b.trouve(t, "velo") {
		t.Fatal("réveillée :", err)
	}
}

// creerAvec : identité ajoutée de pseudo p du compte h, avec ce permis.
func (b *banc) creerAvec(t testing.TB, p string, jours int, h [16]byte, permis []byte) (identite, Ecriture) {
	t.Helper()
	id := nouvelleIdentite().cleDu(b.a.jour())
	e := id.ecriture(p, Trouvable)
	if _, _, err := b.a.CreerIdentite(e, jours, b.jetonsDe(t, h, Identite, 1)[0], permis); err != nil {
		t.Fatal(err)
	}
	return id, e
}

// Permis rendu une fois, à la suppression comme à la fin, ligne effacée ou non ; jamais tant qu'elle vit, ni bloquée.
func TestRendrePermis(t *testing.T) {
	exiger(t)
	b := nouveauBanc(t)
	h := b.compte(t, "lea")
	x := b.a.exercice() + 1
	b.aExercice(x, 2)
	p := b.permis(t, h, x)
	_, e := b.creerAvec(t, "velo", 7, h, p[1])
	b.clk.Add(24 * time.Hour)
	rendre := func(e Ecriture, veut error) []byte {
		t.Helper()
		_, cles, err := b.a.ClesPermis(x)
		if err != nil {
			t.Fatal(err)
		}
		r, f := b.aveugler(t, cles[1].SPKI, 1)
		var s []byte
		for range 2 {
			if s, err = b.a.RendrePermis(context.Background(), e.SBoite, x, r[0]); err != veut && !errors.Is(err, veut) {
				t.Fatal(err)
			}
		}
		if err != nil {
			return nil
		}
		return f([][]byte{s})[0]
	}
	rendre(e, ErrSansEntree)
	if _, _, err := b.a.CreerIdentite(nouvelleIdentite().cleDu(b.a.jour()).ecriture("bis", Trouvable), 7, b.jetonsDe(t, h, Identite, 1)[0], p[1]); !errors.Is(err, ErrJeton) {
		t.Fatal("permis rejoué :", err)
	}
	if err := b.a.SupprimerIdentite(e.SBoite); err != nil {
		t.Fatal(err)
	}
	neuf := rendre(e, nil)
	rendre(e, ErrPermisPris)
	b.clk.Add(24 * time.Hour)
	_, e = b.creerAvec(t, "velo2", 7, h, neuf)
	// Finie pendant que le téléphone dormait, et sa ligne effacée.
	b.clk.Add(9 * 24 * time.Hour)
	if _, err := b.c.Effacer(b.clk.Now()); err != nil || b.compter(t, `SELECT count(*) FROM annuaire WHERE h IS NULL`) != 0 {
		t.Fatal(err)
	}
	_, e = b.creerAvec(t, "velo3", 7, h, rendre(e, nil))
	if _, err := b.db.Exec(`INSERT INTO blocages(n, id, rang, niveau, motif, debut_jour, fin, etat) SELECT 1, id, 1, 1, 1, 0, 9999997200, 0 FROM annuaire WHERE h IS NULL`); err != nil {
		t.Fatal(err)
	}
	if err := b.a.SupprimerIdentite(e.SBoite); err != nil {
		t.Fatal(err)
	}
	rendre(e, ErrSansEntree)
}
