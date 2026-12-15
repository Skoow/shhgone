package boites

import (
	"crypto/rand"
	"testing"
)

// boitesPour : boîtes du seul lecteur l, assez pour n trames.
func (b *banc) boitesPour(t testing.TB, n int, l [32]byte) [][32]byte {
	es := make([][32]byte, n/MaxTrames+1)
	for i := range es {
		es[i], _ = b.boite(t, l)
	}
	return es
}

func BenchmarkCreer(bm *testing.B) {
	b := nouveauBanc(bm)
	ls := [][32]byte{alea32(), alea32()}
	es := make([][32]byte, bm.N)
	for i := range es {
		es[i] = alea32()
	}
	bm.ResetTimer()
	for i := range bm.N {
		if _, err := b.s.Creer(es[i], ls, jeton()); err != nil {
			bm.Fatal(err)
		}
	}
}

func BenchmarkDeposer(bm *testing.B) {
	for _, c := range []struct {
		nom   string
		point bool
		n     int
	}{{"1", false, 1}, {"1_avec_point", true, 1}, {"16", false, MaxDepot}} {
		bm.Run(c.nom, func(bm *testing.B) {
			b := nouveauBanc(bm)
			es := b.boitesPour(bm, bm.N*c.n, alea32())
			if c.point {
				for _, e := range es {
					if err := b.s.PoserPoint(e, 1, make([]byte, TaillePoint)); err != nil {
						bm.Fatal(err)
					}
				}
			}
			ts := trames(c.n)
			bm.ResetTimer()
			for i := range bm.N {
				var d [16]byte
				rand.Read(d[:])
				if _, err := b.s.Deposer(es[i*c.n/MaxTrames], d, ts); err != nil {
					bm.Fatal(err)
				}
			}
		})
	}
}

func BenchmarkAcquitter(bm *testing.B) {
	b := nouveauBanc(bm)
	l := alea32()
	es := b.boitesPour(bm, bm.N, l)
	ids := make([][16]byte, len(es))
	for i, e := range es {
		_, ids[i] = deriver(e)
		for n := 0; n < MaxTrames && i*MaxTrames+n < bm.N; n += MaxDepot {
			b.deposer(bm, e, trames(MaxDepot))
		}
	}
	bm.ResetTimer()
	for i := range bm.N {
		if err := b.s.Acquitter(ids[i/MaxTrames], l, uint64(i%MaxTrames+1)); err != nil {
			bm.Fatal(err)
		}
	}
}

func BenchmarkLire(bm *testing.B) {
	b := nouveauBanc(bm)
	e, id := b.boite(bm, alea32())
	for range MaxTrames / MaxDepot {
		b.deposer(bm, e, trames(MaxDepot))
	}
	bm.ResetTimer()
	for i := range bm.N {
		if ts, err := b.s.Lire(id, uint64(i%(MaxTrames-MaxDepot)), MaxDepot); err != nil || len(ts) != MaxDepot {
			bm.Fatal(len(ts), err)
		}
	}
}

func BenchmarkPoserPoint(bm *testing.B) {
	b := nouveauBanc(bm)
	e, _ := b.boite(bm, alea32())
	p := make([]byte, TaillePoint)
	rand.Read(p)
	bm.ResetTimer()
	for i := range bm.N {
		if err := b.s.PoserPoint(e, uint64(i+1), p); err != nil {
			bm.Fatal(err)
		}
	}
}

func BenchmarkLirePoint(bm *testing.B) {
	b := nouveauBanc(bm)
	e, _ := b.boite(bm, alea32())
	if err := b.s.PoserPoint(e, 1, make([]byte, TaillePoint)); err != nil {
		bm.Fatal(err)
	}
	bm.ResetTimer()
	for range bm.N {
		if _, p, err := b.s.LirePoint(e); err != nil || len(p) != TaillePoint {
			bm.Fatal(err)
		}
	}
}

// Passe quotidienne sur 10 000 boîtes d'une trame du jour : rien à effacer (cas courant).
func BenchmarkPurger(bm *testing.B) {
	b := nouveauBanc(bm)
	t := trames(1)
	for range 10000 {
		e, _ := b.boite(bm, alea32())
		var d [16]byte
		rand.Read(d[:])
		if _, err := b.s.Deposer(e, d, t); err != nil {
			bm.Fatal(err)
		}
	}
	bm.ResetTimer()
	for range bm.N {
		if err := b.s.Purger(b.clk.Now()); err != nil {
			bm.Fatal(err)
		}
	}
}

// Dépôt d'une trame dans une boîte presque pleine (MaxTrames − 96 trames gardées) : le compte
// des trames gardées ne doit pas les parcourir. Chaque dépôt est suivi, hors mesure, d'un
// acquittement de la plus ancienne (la boîte reste presque pleine).
func BenchmarkDeposerPresquePleine(bm *testing.B) {
	b := nouveauBanc(bm)
	l := alea32()
	e, id := b.boite(bm, l)
	const gardees = MaxTrames - 96
	for range gardees / MaxDepot {
		b.deposer(bm, e, trames(MaxDepot))
	}
	t := trames(1)
	bm.ResetTimer()
	for i := range bm.N {
		var d [16]byte
		rand.Read(d[:])
		if _, err := b.s.Deposer(e, d, t); err != nil {
			bm.Fatal(err)
		}
		bm.StopTimer()
		if err := b.s.Acquitter(id, l, uint64(i+1)); err != nil {
			bm.Fatal(err)
		}
		bm.StartTimer()
	}
}
