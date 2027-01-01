package boites

import (
	"errors"
	"testing"
	"time"
)

// Le point d'un administrateur l'emporte (D42-279).

// lit : octet du point gardé et son époque ; 0, 0 : aucun.
func (g *groupe) lit(t testing.TB) (uint64, byte) {
	t.Helper()
	ep, p, err := g.b.s.LirePoint(g.au(g.chef), 0)
	if err != nil && !errors.Is(err, ErrPasDePoint) {
		t.Fatal(err)
	}
	if err != nil {
		return 0, 0
	}
	return ep, p[len(p)-1]
}

func (g *groupe) poser(t testing.TB, j [32]byte, p []byte, attendu error) {
	t.Helper()
	if _, err := g.b.s.poserPoint(g.au(j), p); !errors.Is(err, attendu) {
		t.Fatal(err)
	}
}

func (g *groupe) verifie(t testing.TB, ep uint64, x byte) {
	t.Helper()
	if e, y := g.lit(t); e != ep || y != x {
		t.Fatalf("point %d de l'époque %d, attendu %d de %d", y, e, x, ep)
	}
	var gardes int64
	if err := g.b.db.QueryRow(`SELECT count(*) FROM morceaux_point`).Scan(&gardes); err != nil {
		t.Fatal(err)
	}
	if o := g.b.s.octets.Load(); o != gardes*TaillePoint {
		t.Fatalf("%d octets comptés pour %d morceaux", o, gardes)
	}
}

func (g *groupe) morceaux(t testing.TB, attendus int) {
	t.Helper()
	if n := g.b.compter(t, `SELECT count(*) FROM morceaux_point`); n != attendus {
		t.Fatal(n, "morceaux")
	}
}

// Attaque : un membre pose un faux point à une époque énorme. L'administrateur pose le sien par-dessus, que le
// membre soit encore là ou retiré ; sans administrateur, les autres membres ne le peuvent pas.
func TestFauxPointDUnMembre(t *testing.T) {
	for _, retire := range []bool{false, true} {
		g := nouveauGroupe(t)
		autre := alea32()
		if err := g.lister(g.chef, 3, inscrit(g.chef, true), inscrit(g.membre, false), inscrit(autre, false)); err != nil {
			t.Fatal(err)
		}
		g.poser(t, g.chef, point(3, 1), nil)
		g.poser(t, g.membre, point(EpoqueMax, 0xFA), nil)
		if retire {
			if err := g.lister(g.chef, 4, inscrit(g.chef, true), inscrit(autre, false)); err != nil {
				t.Fatal(err)
			}
			g.poser(t, g.membre, point(EpoqueMax, 0xFB), ErrBoite)
		}
		g.poser(t, autre, point(4, 2), ErrPerime)
		g.poser(t, g.chef, point(4, 3), nil)
		g.verifie(t, 4, 3)
		// Le groupe continue : le Commit d'un membre, puis celui de l'administrateur.
		g.poser(t, autre, point(4, 4), ErrPerime)
		g.poser(t, autre, point(5, 5), nil)
		g.poser(t, g.chef, point(6, 6), nil)
		g.verifie(t, 6, 6)
		g.poser(t, g.chef, point(5, 7), ErrPerime)
		g.poser(t, g.chef, point(6, 7), ErrPerime)
		g.verifie(t, 6, 6)
		g.morceaux(t, 1)
	}
}

// Le même, en morceaux jamais finis : ils ne gênent pas l'administrateur, et partent avec son point.
func TestFauxMorceauxDUnMembre(t *testing.T) {
	g := nouveauGroupe(t)
	g.poser(t, g.chef, point(3, 1), nil)
	g.poser(t, g.membre, morceau(EpoqueMax, 0, 16, 0xFA), nil)
	g.poser(t, g.chef, morceau(4, 0, 2, 2), nil)
	g.poser(t, g.membre, morceau(EpoqueMax, 1, 16, 0xFA), nil)
	// Au milieu, le membre va jusqu'au bout : le point commencé par l'administrateur n'en souffre pas.
	g.poser(t, g.membre, point(EpoqueMax, 0xFB), nil)
	g.verifie(t, EpoqueMax, 0xFB)
	g.poser(t, g.chef, morceau(4, 1, 2, 3), nil)
	g.verifie(t, 4, 2)
	if _, p, err := g.b.s.LirePoint(g.au(g.membre), 1); err != nil || p[TaillePoint-1] != 3 {
		t.Fatal(err)
	}
	g.morceaux(t, 2)
	// Même époque que lui : ses morceaux ne se mêlent pas aux siens.
	g.poser(t, g.chef, morceau(5, 0, 2, 4), nil)
	g.poser(t, g.membre, morceau(5, 1, 2, 0xFC), nil)
	g.verifie(t, 4, 2)
	g.poser(t, g.chef, morceau(5, 1, 2, 5), nil)
	g.verifie(t, 5, 4)
	if _, p, err := g.b.s.LirePoint(g.au(g.membre), 1); err != nil || p[TaillePoint-1] != 5 {
		t.Fatal(err)
	}
	// Point entier d'un membre, le même commencé par l'administrateur : pas encore lu, puis dépassé.
	g.poser(t, g.membre, point(6, 6), nil)
	g.poser(t, g.chef, morceau(6, 1, 2, 7), nil)
	if _, _, err := g.b.s.LirePoint(g.au(g.membre), 1); !errors.Is(err, ErrPasDePoint) {
		t.Fatal(err)
	}
	g.poser(t, g.chef, point(7, 7), nil)
	g.morceaux(t, 1)
}

// Une liste où chaque administrateur reste n'affaiblit pas leur point, ni ce qu'ils ont commencé.
func TestPointDAdministrateurGardeParLaListe(t *testing.T) {
	g := nouveauGroupe(t)
	g.poser(t, g.chef, point(3, 1), nil)
	g.poser(t, g.chef, morceau(4, 0, 2, 2), nil)
	if err := g.lister(g.chef, 4, inscrit(g.chef, true)); err != nil {
		t.Fatal(err)
	}
	g.poser(t, g.chef, point(3, 9), ErrPerime)
	g.poser(t, g.chef, morceau(4, 1, 2, 3), nil)
	g.verifie(t, 4, 2)
}

// Attaque : un administrateur pose un faux point, puis perd son rôle ou sa place. La liste qui le dit rend son
// point aussi faible que celui d'un membre, entier ou commencé.
func TestFauxPointDUnAncienAdministrateur(t *testing.T) {
	for _, faux := range [][]byte{point(EpoqueMax, 0xFA), morceau(EpoqueMax, 0, 16, 0xFA), morceau(2, 0, 2, 0xFA)} {
		for _, reste := range []bool{true, false} {
			g := nouveauGroupe(t)
			ancien := alea32()
			if err := g.lister(g.chef, 3, inscrit(g.chef, true), inscrit(g.membre, false), inscrit(ancien, true)); err != nil {
				t.Fatal(err)
			}
			g.poser(t, g.membre, point(2, 1), nil)
			g.poser(t, ancien, faux, nil)
			l := []Membre{inscrit(g.chef, true), inscrit(g.membre, false)}
			if reste {
				l = append(l, inscrit(ancien, false))
			}
			if err := g.lister(g.chef, 4, l...); err != nil {
				t.Fatal(err)
			}
			g.morceaux(t, 1)
			g.poser(t, g.chef, point(4, 2), nil)
			g.verifie(t, 4, 2)
			g.morceaux(t, 1)
		}
	}
}

// Aucun administrateur en ligne : les Commits des membres gardent leur point à jour, comme avant.
func TestPointDesMembresSansAdministrateur(t *testing.T) {
	g := nouveauGroupe(t)
	g.poser(t, g.chef, point(3, 1), nil)
	for ep := uint64(4); ep < 8; ep++ {
		g.poser(t, g.membre, morceau(ep, 1, 2, byte(ep)), nil)
		g.verifie(t, ep-1, map[bool]byte{true: 1, false: byte(ep) - 1}[ep == 4])
		g.poser(t, g.membre, morceau(ep, 0, 2, byte(ep)), nil)
		g.verifie(t, ep, byte(ep))
		g.morceaux(t, 2)
	}
}

// Point commencé par un administrateur et jamais fini, dépassé par celui d'un membre : effacé par la purge.
func TestPointDAdministrateurInacheve(t *testing.T) {
	g := nouveauGroupe(t)
	g.poser(t, g.chef, morceau(3, 0, 2, 1), nil)
	g.poser(t, g.membre, point(4, 2), nil)
	g.morceaux(t, 2)
	g.b.clk.Add(JoursInacheve * 24 * time.Hour)
	if err := g.b.s.Purger(g.b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	g.morceaux(t, 1)
	g.verifie(t, 4, 2)
}
