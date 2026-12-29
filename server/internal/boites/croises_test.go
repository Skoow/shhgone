package boites

import (
	"bytes"
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"testing"
	"time"
)

type boiteCroisee struct {
	e        [32]byte
	id       [16]byte
	ls       [][32]byte
	curseurs map[[32]byte]uint64
	trames   map[uint64][]byte // gardées, telles qu'attendues
	jours    map[uint64]int64
	rang     uint64
	epoque   uint64
	fermee   bool
	depots   map[[16]byte]uint64
}

// Actions au hasard (graine fixe) sur trois boîtes : trames, renvois, acquittements, lecteurs remplacés,
// points entiers ou en morceaux, fichiers, fermeture, purge, jour qui passe, redémarrage. Après chacune, les octets
// comptés sont ceux de la base, chaque trame non lue par tous est rendue telle quelle, et aucun fichier n'est orphelin.
func TestCroisesBoitesAleatoire(t *testing.T) {
	for g := uint64(1); g <= 15; g++ {
		t.Run(fmt.Sprint(g), func(t *testing.T) { boitesAleatoire(t, g, 250) })
	}
}

func boitesAleatoire(t *testing.T, graine uint64, pas int) {
	r := rand.New(rand.NewPCG(graine, 3))
	f := bancFichiers(t)
	nouvelle := func() *boiteCroisee {
		b := &boiteCroisee{ls: [][32]byte{alea32(), alea32(), alea32()}, curseurs: map[[32]byte]uint64{},
			trames: map[uint64][]byte{}, jours: map[uint64]int64{}, depots: map[[16]byte]uint64{}}
		b.e, b.id = f.banc.boite(t, b.ls...)
		for _, l := range b.ls {
			b.curseurs[l] = 0
		}
		return b
	}
	bs := []*boiteCroisee{nouvelle(), nouvelle(), nouvelle()}
	oublierLus := func(b *boiteCroisee) {
		m := b.rang
		for _, l := range b.ls {
			m = min(m, b.curseurs[l])
		}
		for x := range b.trames {
			if x <= m {
				delete(b.trames, x)
			}
		}
	}
	verifier := func(i int, quoi string) {
		t.Helper()
		var o int64
		if err := f.db.QueryRow(`SELECT (SELECT coalesce(sum(length(trame)), 0) FROM trames) + ((SELECT count(point) FROM boites) + (SELECT count(*) FROM morceaux_point)) * ?`, TaillePoint).Scan(&o); err != nil {
			t.Fatal(err)
		}
		if got := f.s.Octets(); got != o {
			t.Fatalf("pas %d (%s) : %d octets comptés, %d en base", i, quoi, got, o)
		}
		for k, b := range bs {
			ts, err := f.s.Lire(b.id, 0, 10000)
			if err != nil {
				t.Fatal(err)
			}
			if len(ts) != len(b.trames) {
				t.Fatalf("pas %d (%s) boîte %d : %d trames, %d attendues", i, quoi, k, len(ts), len(b.trames))
			}
			for _, x := range ts {
				if !bytes.Equal(x.Trame, b.trames[x.Rang]) {
					t.Fatalf("pas %d (%s) boîte %d : trame %d différente", i, quoi, k, x.Rang)
				}
			}
		}
		es, _ := os.ReadDir(f.st.Dir)
		if n := f.compter(t, `SELECT count(*) FROM fichiers`); n != len(es) {
			t.Fatalf("pas %d (%s) : %d lignes, %d fichiers", i, quoi, n, len(es))
		}
		if n := f.compter(t, `SELECT count(*) FROM fichiers x WHERE masque IS NULL AND NOT EXISTS(SELECT 1 FROM attendus a WHERE a.fichier=x.fichier)`); n != 0 {
			t.Fatalf("pas %d (%s) : %d fichiers prêts que personne n'attend", i, quoi, n)
		}
	}
	type fich struct {
		b   *boiteCroisee
		id  [16]byte
		a   [32]byte
		ouv bool
	}
	var fs []*fich
	for i := range pas {
		b := bs[r.IntN(len(bs))]
		quoi := ""
		switch a := r.IntN(22); {
		case a < 6:
			quoi = "déposer"
			ts := trames(1 + r.IntN(4))
			d := id16()
			p, err := f.s.Deposer(b.e, d, ts)
			if b.fermee != errors.Is(err, ErrFermee) || !b.fermee && (err != nil || p != b.rang+1) {
				t.Fatal(i, p, b.rang, err)
			}
			if b.fermee {
				break
			}
			for k, x := range ts {
				b.trames[p+uint64(k)], b.jours[p+uint64(k)] = x, f.s.jour()
			}
			b.rang += uint64(len(ts))
			if r.IntN(2) == 0 { // accusé perdu, renvoi
				if p2, err := f.s.Deposer(b.e, d, ts); err != nil || p2 != p {
					t.Fatal(i, "renvoi", p2, p, err)
				}
			}
			b.depots[d] = p
		case a < 10:
			quoi = "acquitter"
			l := b.ls[r.IntN(len(b.ls))]
			x := uint64(r.IntN(int(b.rang) + 3))
			c, err := f.s.Acquitter(b.id, l, x)
			b.curseurs[l] = max(b.curseurs[l], min(x, b.rang))
			if err != nil || c != b.curseurs[l] {
				t.Fatal(i, c, b.curseurs[l], err)
			}
			oublierLus(b)
		case a < 12:
			quoi = "lecteurs"
			ls := append([][32]byte{}, b.ls...)
			if len(ls) > 2 || r.IntN(2) == 0 && len(ls) > 1 {
				ls = ls[1:]
			}
			ls = append(ls, alea32())
			_, err := f.s.Creer(b.e, ls, nil)
			if b.fermee {
				if !errors.Is(err, ErrFermee) {
					t.Fatal(i, err)
				}
				break
			}
			if err != nil {
				t.Fatal(i, err)
			}
			n := map[[32]byte]uint64{}
			for _, l := range ls {
				if c, ok := b.curseurs[l]; ok {
					n[l] = c
				} else {
					n[l] = b.rang
				}
			}
			b.ls, b.curseurs = ls, n
			oublierLus(b)
		case a < 15:
			quoi = "point"
			b.epoque++
			var err error
			if r.IntN(2) == 0 {
				err = f.s.PoserPoint(b.e, point(b.epoque, byte(i)))
			} else {
				n := byte(2 + r.IntN(3))
				for _, k := range r.Perm(int(n)) {
					if r.IntN(8) == 0 {
						break // envoi coupé
					}
					if err = f.s.PoserPoint(b.e, morceau(b.epoque, byte(k), n, byte(i))); err != nil {
						break
					}
				}
			}
			if err != nil && !(b.fermee && errors.Is(err, ErrFermee)) {
				t.Fatal(i, err)
			}
		case a < 17:
			quoi = "fichier"
			au := b.ls[r.IntN(len(b.ls))]
			x := &fich{b: b, id: id16(), a: au, ouv: true}
			const m = 70
			_, err := f.s.CreerFichier(b.e, au, x.id, m)
			if b.fermee || len(b.ls) == 1 {
				if err == nil {
					t.Fatal(i, "fichier accepté")
				}
				break
			}
			if err != nil {
				t.Fatal(i, err)
			}
			segs := segments(m)
			for n, s := range segs[:r.IntN(len(segs)+1)] {
				if err := f.s.RecevoirSegment(x.id, n, s); err != nil {
					t.Fatal(i, err)
				}
			}
			fs = append(fs, x)
		case a == 17 && len(fs) > 0:
			quoi = "finir fichier"
			x := fs[r.IntN(len(fs))]
			if err := f.s.FinirFichier(x.b.id, x.b.ls[r.IntN(len(x.b.ls))], x.id); err != nil && !errors.Is(err, ErrFichier) {
				t.Fatal(i, err)
			}
		case a == 18 && r.IntN(4) == 0:
			quoi = "fermer"
			if err := f.s.Fermer(b.id, b.ls[0]); err != nil {
				t.Fatal(i, err)
			}
			b.fermee = true
			clear(b.trames)
		case a == 19:
			quoi = "jour"
			f.clk.Add(time.Duration(1+r.IntN(60)) * time.Hour)
			if err := f.s.Purger(f.clk.Now()); err != nil {
				t.Fatal(err)
			}
			if err := f.s.PurgerFichiers(); err != nil {
				t.Fatal(err)
			}
			for _, b := range bs {
				for x := range b.trames {
					if b.jours[x] <= f.s.jour()-JoursTrames {
						delete(b.trames, x)
					}
				}
			}
			for k, b := range bs { // boîtes jamais utilisées effacées au bout de 30 jours
				if f.compter(t, `SELECT count(*) FROM boites WHERE boite=?`, b.id[:]) == 0 {
					if b.rang != 0 {
						t.Fatal(i, "boîte utilisée effacée")
					}
					bs[k] = nouvelle()
				}
			}
		case a == 20:
			quoi = "redémarrage"
			f.s = f.service(t, 1<<30)
			f.ouvrirFichiers(t)
		}
		verifier(i, quoi)
	}
	if err := f.s.Purger(f.clk.Now().AddDate(2, 0, 0)); err != nil {
		t.Fatal(err)
	}
	if err := f.s.PurgerFichiers(); err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{"boites", "lecteurs", "trames", "morceaux_point", "fichiers", "attendus"} {
		if n := f.compter(t, "SELECT count(*) FROM "+q); n != 0 {
			t.Errorf("%s : %d lignes à la fin", q, n)
		}
	}
	if o, of := f.s.Octets(), f.s.OctetsFichiers(); o != 0 || of != 0 {
		t.Errorf("octets à la fin : %d, fichiers %d", o, of)
	}
	if len(f.s.fic.vifs) != 0 {
		t.Errorf("%d compteurs de fichiers restants", len(f.s.fic.vifs))
	}
	var ok string
	if err := f.db.QueryRow("PRAGMA integrity_check").Scan(&ok); err != nil || ok != "ok" {
		t.Error(ok, err)
	}
}

// Horloge en avance d'un mois pendant un dépôt, puis corrigée : les deux trames se lisent ; la purge de la plus
// récente emporte celle d'avant, que le trou couvre et qu'aucun lecteur ne lirait plus.
func TestCroisesHorlogeCorrigee(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	b.clk.Add(30 * 24 * time.Hour)
	b.deposer(t, e, trames(1))
	b.clk.Add(-30 * 24 * time.Hour)
	b.deposer(t, e, trames(1))
	if ts, err := b.s.Lire(id, 0, 10); err != nil || len(ts) != 2 {
		t.Fatal(len(ts), err)
	}
	b.clk.Add(8 * 24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if _, trou, err := b.abonner(id, l); err != nil || !trou {
		t.Fatal("trou tu", err)
	}
	if r := b.rangs(t, id); len(r) != 0 || b.s.octets.Load() != 0 {
		t.Fatal("gardées", r, "octets", b.s.octets.Load())
	}
	b.deposer(t, e, trames(1))
	if ts, err := b.s.Lire(id, 0, 10); err != nil || len(ts) != 1 {
		t.Fatal("après la purge :", len(ts), err)
	}
}
