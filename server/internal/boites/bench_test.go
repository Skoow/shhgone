package boites

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"strconv"
	"sync"
	"testing"
	"time"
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
					if err := b.s.PoserPoint(e, point(1, 0)); err != nil {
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

// Fermeture d'une boîte de 16 trames et un point par un de ses lecteurs.
func BenchmarkFermer(bm *testing.B) {
	b := nouveauBanc(bm)
	l := alea32()
	ids := make([][16]byte, bm.N)
	for i := range ids {
		var e [32]byte
		e, ids[i] = b.boite(bm, l)
		b.deposer(bm, e, trames(MaxDepot))
		if err := b.s.PoserPoint(e, point(1, 0)); err != nil {
			bm.Fatal(err)
		}
	}
	bm.ResetTimer()
	for i := range bm.N {
		if err := b.s.fermerPrevenir(ids[i], l); err != nil {
			bm.Fatal(err)
		}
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
		if _, err := b.s.Acquitter(ids[i/MaxTrames], l, uint64(i%MaxTrames+1)); err != nil {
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
	copy(p, marquePoint)
	bm.ResetTimer()
	for i := range bm.N {
		binary.BigEndian.PutUint64(p[4:12], uint64(i+1))
		if err := b.s.PoserPoint(e, p); err != nil {
			bm.Fatal(err)
		}
	}
}

// Abonnement d'un lecteur (lecture du curseur, du rang et du trou), boîte déjà ouverte ce jour.
func BenchmarkAbonner(bm *testing.B) {
	b := nouveauBanc(bm)
	l := alea32()
	_, id := b.boite(bm, l)
	bm.ResetTimer()
	for range bm.N {
		if _, _, _, _, err := b.s.abonner(id, l); err != nil {
			bm.Fatal(err)
		}
	}
}

// Première ouverture du jour d'une boîte, un jour après l'autre.
func BenchmarkAbonnerNouveauJour(bm *testing.B) {
	b := nouveauBanc(bm)
	l := alea32()
	_, id := b.boite(bm, l)
	bm.ResetTimer()
	for range bm.N {
		b.clk.Add(24 * time.Hour)
		if _, _, _, _, err := b.s.abonner(id, l); err != nil {
			bm.Fatal(err)
		}
	}
}

func BenchmarkLirePoint(bm *testing.B) {
	b := nouveauBanc(bm)
	e, _ := b.boite(bm, alea32())
	if err := b.s.PoserPoint(e, point(1, 0)); err != nil {
		bm.Fatal(err)
	}
	bm.ResetTimer()
	for range bm.N {
		if _, p, err := b.s.LirePoint(Acces{Ecriture: e}, 0); err != nil || len(p) != TaillePoint {
			bm.Fatal(err)
		}
	}
}

// Passe quotidienne : 10 000 boîtes d'une trame du jour, rien à effacer (cas courant) ; 25 000
// trames échues dans 1 600 boîtes (trois lots), redéposées hors mesure avant chaque passe.
func BenchmarkPurger(bm *testing.B) {
	bm.Run("rien", func(bm *testing.B) {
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
	})
	bm.Run("25000_echues", func(bm *testing.B) {
		b := nouveauBanc(bm)
		es := make([][32]byte, 25000/MaxDepot+1)
		for i := range es {
			es[i], _ = b.boite(bm, alea32())
		}
		ts := trames(MaxDepot)
		bm.ResetTimer()
		for range bm.N {
			bm.StopTimer()
			for i, e := range es {
				n := MaxDepot
				if i == len(es)-1 {
					n = 25000 % MaxDepot
				}
				b.deposer(bm, e, ts[:n])
			}
			b.clk.Add(JoursTrames * 24 * time.Hour)
			bm.StartTimer()
			if err := b.s.Purger(b.clk.Now()); err != nil {
				bm.Fatal(err)
			}
		}
	})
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
		if _, err := b.s.Acquitter(id, l, uint64(i+1)); err != nil {
			bm.Fatal(err)
		}
		bm.StartTimer()
	}
}

// puits : Lien qui jette ce qu'on lui écrit (bancs : seul le relais est mesuré).
type puits struct {
	entree chan []byte
	ferme  chan struct{}
	une    *sync.Once
}

func (p puits) Lire(ctx context.Context) ([]byte, error) {
	select {
	case b := <-p.entree:
		return b, nil
	case <-p.ferme:
	case <-ctx.Done():
	}
	return nil, errFerme
}
func (puits) Ecrire(context.Context, []byte) error { return nil }
func (puits) Ping(context.Context) error           { return nil }
func (p puits) Fermer(int, string) error {
	p.une.Do(func() { close(p.ferme) })
	return nil
}

// Une trame déposée puis remise à n abonnés en direct (enregistrement 0x81 construit une fois,
// mis dans la file de chaque connexion) : dépôt de la connexion unique, transaction comprise.
func BenchmarkRelais4(bm *testing.B) {
	for _, n := range []int{2, 50, 200} {
		bm.Run(strconv.Itoa(n), func(bm *testing.B) {
			b := nouveauBanc(bm)
			ls := make([][32]byte, n)
			for i := range ls {
				ls[i] = alea32()
			}
			e, id := b.boite(bm, ls...)
			for _, l := range ls {
				p := puits{make(chan []byte), make(chan struct{}), new(sync.Once)}
				fini := make(chan struct{})
				go func() {
					b.s.Servir(context.Background(), p, Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: toujours, Passes: passesLibres{}})
					close(fini)
				}()
				bm.Cleanup(func() { p.Fermer(CodeFin, ""); <-fini })
				p.entree <- passeNeuf()
				p.entree <- msgAbonner(Abonnement{Boite: id, Lecture: l})
			}
			for !b.s.tousDirects(id, n) {
				time.Sleep(time.Millisecond)
			}
			t := trames(1)
			bm.ResetTimer()
			for i := range bm.N {
				if i%(MaxTrames-1) == MaxTrames-2 {
					bm.StopTimer()
					if _, err := b.db.Exec(`DELETE FROM trames`); err != nil {
						bm.Fatal(err)
					}
					bm.StartTimer()
				}
				var d [16]byte
				rand.Read(d[:])
				if _, err := b.s.deposerRelayer(Acces{Ecriture: e}, d, t, nil, libres); err != nil {
					bm.Fatal(err)
				}
			}
		})
	}
}

// tousDirects : n abonnements en direct sur la boîte id.
func (s *Service) tousDirects(id [16]byte, n int) bool {
	t := s.tranche(id)
	t.mu.Lock()
	defer t.mu.Unlock()
	k := 0
	for a := range t.abonnes[id] {
		if a.direct {
			k++
		}
	}
	return k == n
}

// Acquittements reçus par la connexion : un même rang, déjà acquitté, renvoyé (« connu ») ; ou
// un rang de plus à chaque fois (« avance »). Message suivant pris quand le lecteur a traité le
// précédent.
func BenchmarkLuWS(bm *testing.B) {
	for _, connu := range []bool{true, false} {
		bm.Run(map[bool]string{true: "connu", false: "avance"}[connu], func(bm *testing.B) {
			b := nouveauBanc(bm)
			l := alea32()
			e, id := b.boite(bm, l)
			for range MaxTrames / MaxDepot {
				b.deposer(bm, e, trames(MaxDepot))
			}
			p := puits{make(chan []byte), make(chan struct{}), new(sync.Once)}
			fini := make(chan struct{})
			go func() {
				b.s.Servir(context.Background(), p, Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: toujours, Passes: passesLibres{}})
				close(fini)
			}()
			bm.Cleanup(func() { p.Fermer(CodeFin, ""); <-fini })
			p.entree <- passeNeuf()
			p.entree <- msgAbonner(Abonnement{Boite: id, Lecture: l})
			p.entree <- msgLu(id, l, 1)
			bm.ResetTimer()
			for i := range bm.N {
				r := uint64(1)
				if !connu {
					r = uint64(i%(MaxTrames-1) + 2)
				}
				p.entree <- msgLu(id, l, r)
			}
		})
	}
}

// Boîte d'un groupe de n membres : dépôt au nom d'un membre, liste remplacée, invité qui prend sa place.
func BenchmarkGroupe(bm *testing.B) {
	for _, n := range []int{10, MaxLecteurs} {
		b := nouveauBanc(bm)
		a := Acces{alea32(), new([32]byte)}
		l := []Membre{inscrit(*a.Membre, true)}
		for len(l) < n {
			l = append(l, inscrit(alea32(), false))
		}
		epoque := uint64(1)
		if _, err := b.s.Lister(a, epoque, l, jeton()); err != nil {
			bm.Fatal(err)
		}
		bm.Run("deposer/"+strconv.Itoa(n), func(bm *testing.B) {
			ts := trames(1)
			for i := range bm.N {
				if i%MaxTrames == 0 {
					bm.StopTimer()
					if _, err := b.db.Exec(`DELETE FROM trames`); err != nil {
						bm.Fatal(err)
					}
					bm.StartTimer()
				}
				if _, err := b.s.deposer(a, depot(), ts, nil); err != nil {
					bm.Fatal(err)
				}
			}
		})
		bm.Run("lister/"+strconv.Itoa(n), func(bm *testing.B) {
			for range bm.N {
				epoque++
				l[n-1] = inscrit(alea32(), false) // un retrait et une arrivée
				if _, err := b.s.Lister(a, epoque, l, nil); err != nil {
					bm.Fatal(err)
				}
			}
		})
		bm.Run("place/"+strconv.Itoa(n), func(bm *testing.B) {
			acces := alea32()
			l[n-1] = inscrit(acces, false)
			if _, err := b.s.Lister(a, epoque+1, l, nil); err != nil {
				bm.Fatal(err)
			}
			epoque++
			for range bm.N {
				sien := alea32()
				if err := b.s.PrendrePlace(Acces{a.Ecriture, &acces}, lecteur(sien)); err != nil {
					bm.Fatal(err)
				}
				acces = sien
			}
		})
	}
}
