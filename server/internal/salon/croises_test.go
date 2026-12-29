package salon

import (
	"bytes"
	"errors"
	"fmt"
	"math/rand"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/share"
)

// Essais croisés : même état avant et après un redémarrage.

// Reprise par WebSocket, arrêt propre : la clé de retour et le colis du titulaire restent.
func TestCroisesCleRetourApresRepriseEtRedemarrage(t *testing.T) {
	b := nouveauBancReprise(t)
	c := b.creer(t, 4)
	_, g := b.entrerMembre(t, c, true)
	ea, a := b.entrerMembre(t, c, false)
	if err := b.m.DeposerCleRetour(a, cleRetourT(3)); err != nil {
		t.Fatal(err)
	}
	req := reqExclure(c, invitation(c), nil, nil, 1)
	req.Description, req.RD = blobDesc(9), dernierSeqDe(g.salon)
	req.Colis = []Colis{{Siege: ea.Siege, Nonce: ea.Nonce, Blob: colisT(7)}}
	if err := b.m.Exclure(req); err != nil {
		t.Fatal(err)
	}
	b.passe(t)
	b.passe(t)
	la := b.connecter(ea.Jeton, DepuisReprise)
	attendre(t, func() bool { return len(la.enrs()) > 0 })
	// Témoin : avant le redémarrage, tout est là.
	if k, err := b.m.ColisDe(a); err != nil || !bytes.Equal(k, colisT(7)) {
		t.Fatal("témoin, colis :", err)
	}
	if l, err := b.m.ClesRetour(share.Verifier(c.gestion)); err != nil || len(l) != 1 {
		t.Fatal("témoin, clés de retour :", len(l), err)
	}
	b2 := b.redemarrer(t)
	if l, err := b2.m.ClesRetour(share.Verifier(c.gestion)); err != nil || len(l) != 1 {
		t.Error("clés de retour après le redémarrage :", len(l), err)
	}
	if _, err := b2.m.ColisDe(b2.membreDe(t, ea)); err != nil {
		t.Error("colis après le redémarrage :", err)
	}
}

// Arrivée après le dernier dépôt, arrêt propre : le nouveau venu garde son plancher (R_d).
func TestCroisesPlancherArriveeApresRedemarrage(t *testing.T) {
	b := nouveauBancReprise(t)
	c := b.creer(t, 4)
	e0, g := b.entrerMembre(t, c, true)
	if err := b.m.DeposerDescription(g, dernierSeqDe(g.salon), blobDesc(5)); err != nil {
		t.Fatal(err)
	}
	b.passe(t)
	b.passe(t)
	manquee := b.recevoir(t, g, trameD(0, 1)) // entre R_d et l'arrivée
	en := b.entrer(t, c, false)
	avant := g.salon.sieges[en.Siege].trames
	if avant >= manquee {
		t.Fatal("témoin, plancher :", avant, manquee)
	}
	b2 := b.redemarrer(t)
	g2 := b2.membreDe(t, e0)
	if got := g2.salon.sieges[en.Siege].trames; got != avant {
		t.Errorf("plancher après le redémarrage : %d, attendu %d", got, avant)
	}
	fin := b2.recevoir(t, g2, trameD(0, 2))
	l := b2.connecter(en.Jeton, avant)
	attendre(t, func() bool { return slices.Contains(rangsTrames(l), fin) })
	if !slices.Contains(rangsTrames(l), manquee) {
		t.Errorf("trame %d (après R_d) jamais servie au nouveau venu : %v", manquee, rangsTrames(l))
	}
	finir(t, l)
}

// photo : tout ce qu'un redémarrage propre doit rendre à l'identique.
func photo(s *salon) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	o := fmt.Sprintf("rD=%d rot=%d desc=%x depart=%d journal=%d jetons=%d occ=%d\n",
		s.rD, s.rotSeq, premier(s.desc), s.depart, len(s.journal), len(s.jetons), s.occupesLocked())
	for n, x := range s.sieges {
		if x != nil {
			o += fmt.Sprintf("%d nonce=%x trames=%d emis=%d repris=%d arrivee=%d retour=%x colis=%x expires=%d jamais=%v\n",
				n, x.nonce[:4], x.trames, x.emis, x.repris, x.arrivee, premier(x.retour), premier(x.colis), x.expires, x.jamaisConnecte)
		}
	}
	return o
}

func premier(b []byte) []byte { return b[:min(1, len(b))] }

// Suite d'actions tirée au sort (graine fixe), redémarrages propres intercalés : même état avant
// et après ; à la fin, base saine, aucune ligne, aucun fichier, aucune place restants.
func TestCroisesSalonAleatoire(t *testing.T) {
	for graine := range int64(12) {
		t.Run(fmt.Sprint(graine), func(t *testing.T) { croisesSalon(t, graine) })
	}
}

func croisesSalon(t *testing.T, graine int64) {
	r := rand.New(rand.NewSource(graine))
	b := nouveauBancReprise(t)
	type sal struct {
		c     cles
		id    string
		e     map[uint8]Entree
		rot   uint32
		morts []Entree
	}
	var ss []*sal
	for range 3 {
		c := b.creer(t, 6)
		x := &sal{c: c, id: b.idDe(t, c), e: map[uint8]Entree{}}
		x.e[0] = b.entrer(t, c, true)
		ss = append(ss, x)
	}
	trace := []string{}
	for i := range 160 {
		x := ss[r.Intn(len(ss))]
		if len(x.e) == 0 {
			continue
		}
		ks := []uint8{}
		for k := range x.e {
			ks = append(ks, k)
		}
		slices.Sort(ks)
		e := x.e[ks[r.Intn(len(ks))]]
		mb, err := b.m.Membre(e.Jeton[:])
		if errors.Is(err, ErrNotFound) && e.Siege != 0 {
			delete(x.e, e.Siege) // jamais connecté : place rendue par l'entretien
			continue
		}
		if err != nil {
			t.Fatal(err, trace)
		}
		a := r.Intn(11)
		trace = append(trace, fmt.Sprintf("%d:a%d s%d", i, a, e.Siege))
		switch a {
		case 0, 1:
			b.recevoir(t, mb, trameD(0, i))
		case 2:
			n, err := b.m.Rejoindre(x.c.acces, x.c.preuve, nil, "", false)
			if err == nil {
				x.e[n.Siege] = n
			} else if !errors.Is(err, ErrFull) {
				t.Fatal("entrée :", err)
			}
		case 3:
			if e.Siege != 0 {
				if err := b.m.Quitter(mb); err != nil {
					t.Fatal(err)
				}
				delete(x.e, e.Siege)
				x.morts = append(x.morts, e)
			}
		case 4:
			if err := b.m.DeposerCleRetour(mb, cleRetourT(byte(i))); err != nil {
				var at *Attente
				if !errors.As(err, &at) {
					t.Fatal(err)
				}
			}
		case 5:
			if err := b.m.DeposerDescription(mb, dernierSeqDe(mb.salon), blobDesc(byte(i))); err != nil && !errors.Is(err, ErrStale) {
				var at *Attente
				if !errors.As(err, &at) {
					t.Fatal(err)
				}
			}
		case 6:
			l := b.connecter(e.Jeton, DepuisReprise)
			attendre(t, func() bool { return len(l.enrs()) > 0 || l.codeFerme() != 0 })
			finir(t, l)
			mb.salon.mu.Lock()
			e.Nonce = mb.salon.sieges[e.Siege].nonce
			mb.salon.mu.Unlock()
			x.e[e.Siege] = e
		case 7:
			x.rot++
			n := invitation(x.c)
			q := reqExclure(x.c, n, nil, nil, x.rot)
			if e.Siege != 0 {
				q.Siege, q.Nonce = siegeP(e.Siege), &e.Nonce
			}
			q.Description, q.RD = blobDesc(byte(i)), dernierSeqDe(mb.salon)
			for _, k := range ks {
				if k != e.Siege && k != 0 {
					q.Colis = append(q.Colis, Colis{Siege: k, Nonce: x.e[k].Nonce, Blob: colisT(byte(i))})
				}
			}
			if err := b.m.Exclure(q); err != nil {
				t.Fatal("exclure :", err, trace)
			}
			x.c = n
			if e.Siege != 0 {
				delete(x.e, e.Siege)
				x.morts = append(x.morts, e)
			}
		case 8:
			b.passe(t)
		case 9:
			b.h.avancer(time.Duration(r.Intn(600)) * time.Second)
			b.m.Tick()
		case 10:
			avant := map[string]string{}
			for _, y := range ss {
				b.m.mu.Lock()
				s := b.m.salons[y.id]
				b.m.mu.Unlock()
				avant[y.id] = photo(s)
			}
			b = b.redemarrer(t)
			for _, y := range ss {
				b.m.mu.Lock()
				s := b.m.salons[y.id]
				b.m.mu.Unlock()
				if s == nil {
					t.Fatal("salon non repris", trace)
				}
				if ap := photo(s); ap != avant[y.id] {
					t.Fatalf("état changé par le redémarrage\navant :\n%saprès :\n%s%v", avant[y.id], ap, trace)
				}
				for _, m := range y.morts {
					if _, err := b.m.Membre(m.Jeton[:]); err == nil {
						t.Fatal("jeton mort revenu")
					}
				}
			}
		}
	}
	b.h.avancer(48 * time.Hour)
	b.m.Tick()
	b.passe(t)
	for _, q := range []string{"salons", "salon_pieces", "salons_reprise", "salons_reprise_blocs", "salons_reprise_entree"} {
		var n int
		if err := b.db.QueryRow(`SELECT count(*) FROM ` + q).Scan(&n); err != nil || n != 0 {
			t.Error("lignes restantes", q, n, err)
		}
	}
	var ok string
	if err := b.db.QueryRow(`PRAGMA integrity_check`).Scan(&ok); err != nil || ok != "ok" {
		t.Error(ok, err)
	}
	if n := b.m.UsedBytes(); n != 0 {
		t.Error("octets restants :", n)
	}
	fs, _ := os.ReadDir(b.cfg.DossierConversations)
	for _, f := range fs {
		t.Error("fichier restant :", f.Name())
	}
}
