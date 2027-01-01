package boites

import (
	"bytes"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"
)

var cleServeur = bytes.Repeat([]byte{7}, 1216)

// inscrites : clés de publication rendues au membre j, et si la clé du serveur les suit.
func (c *canalTest) inscrites(t testing.TB, j [32]byte) (cles [][32]byte, serveur bool) {
	t.Helper()
	o, err := c.lire(j, LireCanal)
	if err != nil {
		t.Fatal(err)
	}
	r := champs{b: o[21:]}
	r.pris(r.u16())
	for range r.u8() {
		cles = append(cles, r.cle())
	}
	return cles, bytes.HasPrefix(r.b, cleServeur)
}

func memesCles(a, b [][32]byte) bool {
	m := map[[32]byte]bool{}
	for _, x := range a {
		m[x] = true
	}
	for _, x := range b {
		if !m[x] {
			return false
		}
	}
	return len(a) == len(b)
}

// Clés de publication : lues de tous, effacées huit jours après le départ de l'administrateur, et toutes quand le canal
// ferme.
func TestCanalClesDePublication(t *testing.T) {
	c := nouveauCanal(t)
	s := c.b.s
	s.OuvrirAuteurs(cleServeur)
	for j, chef := range map[[32]byte]bool{c.chef: true, c.autre: true, c.membre: false} {
		if cles, serveur := c.inscrites(t, j); !memesCles(cles, c.cles) || serveur != chef {
			t.Errorf("%x, clé du serveur %v", cles, serveur)
		}
	}
	// Une clé d'un autre canal ne se prend pas : un signalement le viserait.
	d := nouveauCanalSur(t, c.b)
	if _, err := s.ChangerCanal(d.au(d.chef), corpsChangement(d.n+1, d.v, nil, nil, nil, d.cles[0], c.cles[0])); !errors.Is(err, ErrRequete) {
		t.Error("clé d'un autre canal :", err)
	}
	if err := s.QuitterCanal(c.au(c.autre), nil); !errors.Is(err, ErrRequete) {
		t.Error("départ sans sa clé :", err)
	}
	if err := s.QuitterCanal(c.au(c.autre), c.cles[1][:]); err != nil {
		t.Fatal(err)
	}
	if err := c.changer(c.chef, true, [][32]byte{c.autre}); err != nil { // l'app donne encore les deux clés
		t.Fatal(err)
	}
	c.cles = c.cles[:1]
	if err := c.changer(c.chef, false, nil); err != nil {
		t.Fatal(err)
	}
	restent := func(n int) {
		t.Helper()
		if err := s.Purger(c.b.clk.Now()); err != nil {
			t.Fatal(err)
		}
		if cles, _ := c.inscrites(t, c.membre); len(cles) != n {
			t.Errorf("%d clés, voulu %d", len(cles), n)
		}
	}
	c.b.clk.Add((ClesPubliees - 1) * 24 * time.Hour)
	restent(2)
	c.b.clk.Add(24 * time.Hour)
	restent(1)
	for range clesCanalMax - 1 {
		c.cles = [][32]byte{alea32()}
		if err := c.changer(c.chef, false, nil); err != nil {
			t.Fatal(err)
		}
	}
	c.cles = [][32]byte{alea32()}
	if err := c.changer(c.chef, false, nil); !errors.Is(err, ErrRequete) {
		t.Error("clé de trop :", err)
	}
	if err := errors.Join(s.Fermer(c.id, c.chef), s.Fermer(d.id, d.chef)); err != nil {
		t.Fatal(err)
	}
	if n := c.b.compter(t, `SELECT count(*) FROM cles_canal`); n != 0 {
		t.Error("clés d'un canal fermé :", n)
	}
}

// contenu : toutes les tables, sauf les trames et la boîte elle-même.
func contenu(t testing.TB, b *banc) string {
	t.Helper()
	var s strings.Builder
	noms, err := b.db.Query(`SELECT name FROM sqlite_schema WHERE type='table' AND name NOT IN ('trames', 'boites')`)
	if err != nil {
		t.Fatal(err)
	}
	var l []string
	for noms.Next() {
		var n string
		if err := noms.Scan(&n); err != nil {
			t.Fatal(err)
		}
		l = append(l, n)
	}
	noms.Close()
	for _, n := range l {
		rows, err := b.db.Query(`SELECT * FROM ` + n)
		if err != nil {
			t.Fatal(err)
		}
		cols, _ := rows.Columns()
		for rows.Next() {
			v, p := make([]any, len(cols)), make([]any, len(cols))
			for i := range v {
				p[i] = &v[i]
			}
			if err := rows.Scan(p...); err != nil {
				t.Fatal(err)
			}
			fmt.Fprintln(&s, n, v)
		}
		rows.Close()
	}
	return s.String()
}

// Ce que le serveur garde ne dit pas quel administrateur a publié : deux dépôts, de l'un et de l'autre, laissent les
// mêmes lignes, et rien ailleurs ; une clé de publication ne mène à aucun membre.
func TestCanalAuteurPasGarde(t *testing.T) {
	c := nouveauCanal(t)
	avant := contenu(t, c.b)
	tr := trames(1)
	lignes := []string{}
	for _, j := range [][32]byte{c.chef, c.autre} {
		rang, err := c.b.s.deposer(c.au(j), depot(), tr, nil)
		if err != nil {
			t.Fatal(err)
		}
		var l string
		if err := c.b.db.QueryRow(`SELECT hex(boite) || '.' || jour || '.' || length(id) || '.' || hex(trame) FROM trames WHERE rang=?`, rang).Scan(&l); err != nil {
			t.Fatal(err)
		}
		lignes = append(lignes, l)
	}
	if lignes[0] != lignes[1] || contenu(t, c.b) != avant {
		t.Error("un dépôt dit qui l'a fait")
	}
	for _, cle := range c.cles {
		if n := strings.Count(avant, fmt.Sprint(cle[:])); n != 1 {
			t.Errorf("clé gardée %d fois", n)
		}
	}
	// Dans l'ordre des clés, sans numéro de ligne : pas celui des nominations.
	if _, err := c.b.db.Exec(`SELECT rowid FROM cles_canal`); err == nil {
		t.Error("lignes numérotées")
	}
}

func texteScelle() []byte { return bloc(tailleTexte) }

// Auteur introuvable : plus rien ne se publie avant la décision du propriétaire ; rien ne change pour les autres
// canaux, et une publication jugée ne suspend pas deux fois.
func TestCanalSuspendu(t *testing.T) {
	c := nouveauCanal(t)
	s := c.b.s
	d := nouveauCanalSur(t, c.b)
	publier := func(c *canalTest) error { _, err := s.deposer(c.au(c.chef), depot(), trames(1), nil); return err }
	role := func() byte {
		t.Helper()
		o, err := c.lire(c.chef, LireCanal)
		if err != nil {
			t.Fatal(err)
		}
		return o[20]
	}
	nombre := func(veut int) {
		t.Helper()
		if n, err := s.CanauxSuspendus(); err != nil || n != veut {
			t.Errorf("%d suspendus, voulu %d : %v", n, veut, err)
		}
	}
	p := alea32()
	if err := s.SuspendreCanal(alea32(), p, 1, texteScelle()); err != nil {
		t.Fatal("clé inconnue :", err)
	}
	nombre(0)
	for range 2 {
		if err := errors.Join(s.SuspendreCanal(c.cles[1], p, 5, texteScelle()), s.SuspendreCanal(c.cles[0], alea32(), 2, texteScelle())); err != nil {
			t.Fatal(err)
		}
	}
	nombre(1)
	if err := publier(c); !errors.Is(err, ErrBoite) || role() != 5 || publier(d) != nil {
		t.Error("canal suspendu :", err, role())
	}
	c.compte(t)
	l, err := s.CanauxADecider()
	if err != nil || len(l) != 1 || l[0].B != base64.RawURLEncoding.EncodeToString(c.id[:]) || l[0].Membres != 3 || len(l[0].Motifs) < 2 || l[0].Depuis != s.jour()*jourS {
		t.Errorf("file : %+v, %v", l, err)
	}
	for c.b.compter(t, `SELECT count(*) FROM signales_canal`) < TextesCanalMax {
		if err := s.SuspendreCanal(c.cles[0], alea32(), 1, texteScelle()); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.SuspendreCanal(c.cles[0], alea32(), 1, texteScelle()); err != nil {
		t.Fatal(err)
	}
	if x, err := s.TextesCanal(c.id); err != nil || len(x.Textes) != TextesCanalMax || len(x.Textes[0].Scelle) != tailleTexte || x.IK != nil {
		t.Error("textes :", len(x.Textes), err)
	}
	for _, fermer := range []bool{false, true} {
		if err := s.TrancherCanal(d.id, fermer); !errors.Is(err, ErrBoite) {
			t.Error("rien à juger :", err)
		}
	}

	if err := s.TrancherCanal(c.id, false); err != nil {
		t.Fatal(err)
	}
	nombre(0)
	if err := publier(c); err != nil || role() != 1 {
		t.Error("rendu :", err)
	}
	if _, err := s.TextesCanal(c.id); !errors.Is(err, ErrBoite) || c.b.compter(t, `SELECT count(*) FROM signales_canal WHERE texte IS NOT NULL`) != 0 {
		t.Error("textes gardés :", err)
	}
	c.compte(t)
	if err := s.SuspendreCanal(c.cles[1], p, 5, texteScelle()); err != nil {
		t.Fatal(err)
	}
	nombre(0)
	if err := s.SuspendreCanal(c.cles[1], alea32(), 5, texteScelle()); err != nil {
		t.Fatal(err)
	}
	nombre(1)
	if err := s.TrancherCanal(c.id, true); err != nil {
		t.Fatal(err)
	}
	nombre(0)
	if _, err := c.lire(c.membre, LireCanal); !errors.Is(err, ErrFermee) || c.b.compter(t, `SELECT count(*) FROM signales_canal`) != 0 {
		t.Error("fermé :", err)
	}
	if err := publier(d); err != nil {
		t.Error(err)
	}
	c.compte(t)
}
