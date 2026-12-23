package salon

import (
	"bytes"
	"encoding/binary"
	"errors"
	"slices"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

// Effacement par règle et par lectures (v3 §5).

const (
	dCinqMinutes = byte(CinqMinutes) << 1
	dUneHeure    = byte(UneHeure) << 1
)

func demLu(seq uint64) []byte { return binary.BigEndian.AppendUint64([]byte{DemLu}, seq) }

// effaces : cibles des 0x0E reçus par l, dans l'ordre.
func effaces(l *fauxLien) []uint64 {
	var r []uint64
	for _, e := range l.enrs() {
		if e.ty == 0x0E {
			r = append(r, binary.BigEndian.Uint64(e.corps))
		}
	}
	return r
}

// entreeDe : copie de l'entrée d'index de rang seq (ok = false si absente).
func entreeDe(s *salon, seq uint64) (entree, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, e := range s.index {
		if e.seq == seq {
			return e, true
		}
	}
	return entree{}, false
}

// servie : la trame de rang seq est encore servie au rattrapage.
func servie(t *testing.T, s *salon, seq uint64) bool {
	t.Helper()
	return slices.Contains(stockes(t, s, 0), seq)
}

// effaceeSurDisque : l'entrée de rang seq est marquée effacée (ou déjà retirée de l'index,
// compacterLocked) et son emplacement d'origine ne s'authentifie plus sur le disque (écrasé
// d'aléa : ErrEfface ; rendu en fin de fichier : ErrEmplacement).
func effaceeSurDisque(t *testing.T, s *salon, seq uint64, emplacement uint32) bool {
	t.Helper()
	e, ok := entreeDe(s, seq)
	_, err := s.conv.Lire(emplacement)
	return (!ok || e.efface()) && (errors.Is(err, ErrEfface) || errors.Is(err, ErrEmplacement))
}

// echoir : l'horloge du banc avance de d, puis un Tick (échéances : trames effacées, 0x0E
// diffusés aux connexions).
func (b *banc) echoir(d time.Duration) {
	b.h.avancer(d)
	b.m.Tick()
}

func (b *banc) lu(t *testing.T, mb Membre, seq uint64) {
	t.Helper()
	if err := b.m.Lu(mb, seq); err != nil {
		t.Fatal(err)
	}
}

// Règle 1 (30 s), 3 sièges : B lit → encore servie ; C lit (par le WebSocket) → encore
// servie 29,999 s ; 30 s après la dernière lecture → emplacement nul, 0x0E reçu par A, B et C
// (expéditeur compris), plus servie au rattrapage.
// Délai de la règle 1 (« Dès lu », 12 décembre).
const delaiDesLu = 30 * time.Second

func TestDesLuTousLu(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		eg, g := b.entrerMembre(t, c, true)
		ea, _ := b.entrerMembre(t, c, false)
		eb, _ := b.entrerMembre(t, c, false)
		lg := b.connecter(eg.Jeton, eg.Seq)
		la := b.connecter(ea.Jeton, ea.Seq)
		lb := b.connecter(eb.Jeton, eb.Seq)
		synctest.Wait()
		s := g.salon
		seq := b.recevoir(t, g, trameD(dDesLu, 1))
		e0, _ := entreeDe(s, seq)
		la.envoyer(demLu(seq))
		synctest.Wait()
		if !servie(t, s, seq) || len(effaces(lg)) != 0 {
			t.Fatal("effacée après une seule lecture sur deux")
		}
		lb.envoyer(demLu(seq))
		synctest.Wait()
		b.echoir(delaiDesLu - time.Millisecond)
		synctest.Wait()
		if !servie(t, s, seq) || len(effaces(lg)) != 0 {
			t.Fatal("effacée avant le délai qui suit la dernière lecture")
		}
		b.echoir(time.Millisecond)
		synctest.Wait()
		if !effaceeSurDisque(t, s, seq, e0.emplacement) || servie(t, s, seq) {
			t.Fatal("non effacée 30 s après la dernière lecture")
		}
		for _, l := range []*fauxLien{lg, la, lb} {
			if !slices.Equal(effaces(l), []uint64{seq}) {
				t.Fatal("0x0E :", effaces(l))
			}
			if last := l.brut(len(l.enrs()) - 1); !bytes.Equal(last, EnrEfface(dernierSeq(s), seq)) {
				t.Fatalf("0x0E : %x", last)
			}
			if l.codeFerme() != 0 {
				t.Fatal("fermée :", l.codeFerme())
			}
		}
		finir(t, lg, la, lb)
	})
}

// Lu sans effet : expéditeur, siège arrivé après l'envoi, deux fois le même, règle 10 min,
// volatile, rang inconnu ; membre périmé : ErrNotFound.
func TestLuRefuse(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 5)
	_, g := b.entrerMembre(t, c, true)
	_, a := b.entrerMembre(t, c, false)
	_, bm := b.entrerMembre(t, c, false)
	s := g.salon
	inst := b.recevoir(t, g, trameD(dDesLu, 1))
	dix := b.recevoir(t, g, trameD(dCinqMinutes, 2))
	vol := b.recevoir(t, g, trameD(dVolatile|dDesLu, 3))
	_, tard := b.entrerMembre(t, c, false)
	avant, _ := entreeDe(s, inst)
	if avant.attendus != 1<<a.siege|1<<bm.siege {
		t.Fatalf("attendus %b", avant.attendus)
	}
	b.lu(t, g, inst)    // expéditeur
	b.lu(t, tard, inst) // arrivé après l'envoi
	b.lu(t, a, inst)
	b.lu(t, a, inst) // deux fois
	b.lu(t, a, dix)
	b.lu(t, bm, dix)
	b.lu(t, a, vol)
	b.lu(t, bm, vol)
	b.lu(t, a, 999)
	if e, _ := entreeDe(s, inst); e.efface() || e.attendus != 1<<bm.siege {
		t.Fatalf("instantané : %+v", e)
	}
	if e, _ := entreeDe(s, dix); e.efface() || e.attendus != 0 {
		t.Fatalf("5 min, lue par tous : %+v", e)
	}
	if _, ok := entreeDe(s, vol); ok {
		t.Fatal("volatile indexée")
	}
	if err := b.m.Quitter(a); err != nil {
		t.Fatal(err)
	}
	if err := b.m.Lu(a, inst); !errors.Is(err, ErrNotFound) {
		t.Fatal("membre parti :", err)
	}
	if err := b.m.Lu(Membre{}, inst); !errors.Is(err, ErrNotFound) {
		t.Fatal("membre vide :", err)
	}
}

// Expéditeur seul (règle 1) : personne à attendre, le délai part dès la réception : rangée sur
// le disque, servie 29,999 s, puis effacée avec un 0x0E (après le 0x01).
func TestDesLuSeul(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		eg, g := b.entrerMembre(t, c, true)
		lg := b.connecter(eg.Jeton, eg.Seq)
		synctest.Wait()
		s := g.salon
		seq := b.recevoir(t, g, trameD(dDesLu, 1))
		synctest.Wait()
		e0, _ := entreeDe(s, seq)
		if n := s.conv.Taille(); n != TaillePalier || e0.attendus != 0 {
			t.Fatal("non rangée :", n, e0.attendus)
		}
		b.echoir(delaiDesLu - time.Millisecond)
		synctest.Wait()
		if !servie(t, s, seq) || len(effaces(lg)) != 0 {
			t.Fatal("effacée avant le délai")
		}
		b.echoir(time.Millisecond)
		synctest.Wait()
		if !effaceeSurDisque(t, s, seq, e0.emplacement) || servie(t, s, seq) {
			t.Fatal("non effacée 30 s après la réception")
		}
		l := lg.enrs()
		if len(l) < 2 || l[len(l)-2].ty != 0x01 || l[len(l)-2].seq != seq ||
			!bytes.Equal(lg.brut(len(l)-1), EnrEfface(seq, seq)) {
			t.Fatalf("0x01 puis 0x0E attendus : %v", l)
		}
		finir(t, lg)
	})
}

// regleApresLecture : une trame des règles 2 ou 3 attend que tous les sièges présents à
// l'envoi l'aient lue, quel que soit le temps passé (2 h sans lecture :
// gardée) ; elle est effacée exactement duree après la DERNIÈRE lecture (pas 1 ms avant), avec
// un 0x0E pour tous, comptée à l'heure du serveur. La trame porte dans son contenu une heure
// d'émission fausse (rien n'y est lu).
func regleApresLecture(t *testing.T, d byte, duree time.Duration) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		eg, g := b.entrerMembre(t, c, true)
		ea, a := b.entrerMembre(t, c, false)
		eb, bm := b.entrerMembre(t, c, false)
		la := b.connecter(ea.Jeton, ea.Seq) // connecté une fois, puis absent
		synctest.Wait()
		finir(t, la)
		lg := b.connecter(eg.Jeton, eg.Seq)
		lb := b.connecter(eb.Jeton, eb.Seq)
		synctest.Wait()
		s := g.salon
		tr := trameD(d, 1)
		binary.BigEndian.PutUint64(tr[len(marque)+1+24:], uint64(b.h.Now().Add(-48*time.Hour).UnixMilli()))
		un := b.recevoir(t, g, tr)
		e1, _ := entreeDe(s, un)
		b.echoir(2 * time.Hour)
		if !servie(t, s, un) {
			t.Fatal("effacée sans avoir été lue")
		}
		b.lu(t, a, un)
		b.echoir(duree + time.Minute)
		if !servie(t, s, un) {
			t.Fatal("effacée avant la lecture du dernier attendu")
		}
		lb.envoyer(demLu(un)) // dernière lecture
		synctest.Wait()
		b.echoir(duree - time.Millisecond)
		synctest.Wait()
		if !servie(t, s, un) || len(effaces(lg)) != 0 {
			t.Fatal("effacée avant le délai qui suit la dernière lecture")
		}
		b.echoir(time.Millisecond)
		synctest.Wait()
		if !effaceeSurDisque(t, s, un, e1.emplacement) || servie(t, s, un) {
			t.Fatal("non effacée au délai")
		}
		for _, l := range []*fauxLien{lg, lb} {
			if !slices.Equal(effaces(l), []uint64{un}) {
				t.Fatal("0x0E :", effaces(l))
			}
		}
		_ = bm
		finir(t, lg, lb)
	})
}

func TestCinqMinutes(t *testing.T) { regleApresLecture(t, dCinqMinutes, 5*time.Minute) }

func TestUneHeure(t *testing.T) { regleApresLecture(t, dUneHeure, time.Hour) }

// « Désactivé » : jamais effacée par Tick, même 24 h plus tard (jusqu'à la fin du salon).
func TestDesactiveReste(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	_, g := b.entrerMembre(t, c, true)
	seq := b.recevoir(t, g, trameD(0, 1))
	b.h.avancer(23*time.Hour + 50*time.Minute) // échéance à 10:00 le lendemain (D42-63)
	b.m.Tick()
	if !servie(t, g.salon, seq) {
		t.Fatal("trame « désactivé » effacée")
	}
}

// Review Focus 5 : C, hors ligne, n'a pas lu ; la trame l'attend pendant toute la vie du
// salon (aucune libération après une absence) ; son départ (0x03), le dernier attendu, fait
// partir le délai : les trames qui n'attendaient plus que lui sont effacées 30 s plus tard
// (0x0E), pas avant.
func TestInstantaneAttendLAbsent(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		eg, g := b.entrerMembre(t, c, true)
		ea, a := b.entrerMembre(t, c, false)
		ec, cm := b.entrerMembre(t, c, false)
		lc := b.connecter(ec.Jeton, ec.Seq) // connecté une fois, puis hors ligne
		synctest.Wait()
		finir(t, lc)
		lg := b.connecter(eg.Jeton, eg.Seq)
		la := b.connecter(ea.Jeton, ea.Seq)
		synctest.Wait()
		s := g.salon
		un := b.recevoir(t, g, trameD(dDesLu, 1))
		deux := b.recevoir(t, a, trameD(dDesLu, 2))
		trois := b.recevoir(t, g, trameD(dDesLu, 3)) // A ne la lit pas
		b.lu(t, a, un)
		b.lu(t, g, deux)
		for range 23 { // jusqu'à 1 h de l'échéance (24 h, arrondie au quart d'heure)
			b.h.avancer(time.Hour)
			b.m.Tick()
		}
		synctest.Wait()
		if !servie(t, s, un) || !servie(t, s, deux) || len(effaces(lg)) != 0 || len(effaces(la)) != 0 {
			t.Fatal("effacée sans que l'absent ait lu ni soit parti")
		}
		if e, _ := entreeDe(s, un); e.attendus != 1<<cm.siege {
			t.Fatalf("attendus de la 1ʳᵉ : %b", e.attendus)
		}
		if err := b.m.Quitter(cm); err != nil {
			t.Fatal(err)
		}
		synctest.Wait()
		depart := dernierSeq(s)
		b.echoir(delaiDesLu - time.Millisecond)
		synctest.Wait()
		if !servie(t, s, un) || !servie(t, s, deux) || len(effaces(lg)) != 0 {
			t.Fatal("effacée avant le délai qui suit le départ")
		}
		b.echoir(time.Millisecond)
		synctest.Wait()
		for _, l := range []*fauxLien{lg, la} {
			n := len(l.enrs())
			if n < 3 || !bytes.Equal(l.brut(n-3), EnrDepart(depart, cm.siege)) ||
				!bytes.Equal(l.brut(n-2), EnrEfface(depart, un)) || !bytes.Equal(l.brut(n-1), EnrEfface(depart, deux)) {
				var fin []byte
				for _, e := range l.enrs()[max(0, n-3):] {
					fin = append(fin, e.ty)
				}
				t.Fatalf("0x03 puis 0x0E attendus : %x", fin)
			}
		}
		if servie(t, s, un) || servie(t, s, deux) || !servie(t, s, trois) {
			t.Fatal("rattrapage après le départ")
		}
		if e, _ := entreeDe(s, trois); e.attendus != 1<<a.siege {
			t.Fatalf("attendus de la 3ᵉ : %b", e.attendus)
		}
		finir(t, lg, la)
	})
}

// Quitter : même effet (délai à partir du départ).
func TestDesLuQuitter(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		eg, g := b.entrerMembre(t, c, true)
		_, a := b.entrerMembre(t, c, false)
		_, cm := b.entrerMembre(t, c, false)
		lg := b.connecter(eg.Jeton, eg.Seq)
		synctest.Wait()
		s := g.salon
		seq := b.recevoir(t, g, trameD(dDesLu, 1))
		b.lu(t, a, seq)
		if err := b.m.Quitter(cm); err != nil {
			t.Fatal(err)
		}
		synctest.Wait()
		if !servie(t, s, seq) {
			t.Fatal("effacée au départ, sans délai")
		}
		b.echoir(time.Minute)
		synctest.Wait()
		if servie(t, s, seq) || !slices.Equal(effaces(lg), []uint64{seq}) {
			t.Fatal("non effacée au départ :", effaces(lg))
		}
		finir(t, lg)
	})
}

// Reprise (0x0A) : B n'est plus attendu pour les trames d'avant son 0x0A, il l'est pour les
// suivantes ; même chose pour le créateur qui reprend le siège 0 par rejoindre.
func TestRepriseNeComptePlus(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		_, g := b.entrerMembre(t, c, true)
		eb, bm := b.entrerMembre(t, c, false)
		_, cm := b.entrerMembre(t, c, false)
		s := g.salon
		avant := b.recevoir(t, g, trameD(dDesLu, 1))
		lb := b.connecter(eb.Jeton, DepuisReprise)
		synctest.Wait()
		if e, _ := entreeDe(s, avant); e.attendus != 1<<cm.siege {
			t.Fatalf("attendus après la reprise : %b", e.attendus)
		}
		apres := b.recevoir(t, g, trameD(dDesLu, 2))
		b.lu(t, cm, avant)
		b.lu(t, cm, apres)
		b.echoir(time.Minute)
		if servie(t, s, avant) == true || !servie(t, s, apres) {
			t.Fatal("avant : effacée par C seul ; après : B encore attendu")
		}
		lb.envoyer(demLu(apres))
		synctest.Wait()
		b.echoir(time.Minute)
		if servie(t, s, apres) {
			t.Fatal("après : non effacée par la lecture de B")
		}
		finir(t, lb)

		// Créateur : reprise du siège 0 par rejoindre.
		x := b.recevoir(t, bm, trameD(dDesLu, 3))
		b.entrer(t, c, true)
		if e, _ := entreeDe(s, x); e.attendus != 1<<cm.siege {
			t.Fatalf("attendus après la reprise du créateur : %b", e.attendus)
		}
	})
}

// C revient après 23 h d'absence (siège réservé pour la vie du salon) : il reçoit la
// trame (règle 2) au rattrapage, la lit → effacée 5 min plus tard, pas avant, 0x0E pour tous.
func TestAbsentRevientTard(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		eg, g := b.entrerMembre(t, c, true)
		_, a := b.entrerMembre(t, c, false)
		ec, _ := b.entrerMembre(t, c, false)
		l0 := b.connecter(ec.Jeton, ec.Seq) // connecté une fois, puis absent
		synctest.Wait()
		finir(t, l0)
		lg := b.connecter(eg.Jeton, eg.Seq)
		synctest.Wait()
		s := g.salon
		seq := b.recevoir(t, g, trameD(dCinqMinutes, 1))
		b.lu(t, a, seq)
		for range 23 {
			b.h.avancer(time.Hour)
			b.m.Tick()
		}
		lc := b.connecter(ec.Jeton, ec.Seq)
		synctest.Wait()
		if !slices.Contains(rangs(lc.enrs()), seq) {
			t.Fatal("trame non reçue au rattrapage")
		}
		lc.envoyer(demLu(seq))
		synctest.Wait()
		b.echoir(5*time.Minute - time.Millisecond)
		synctest.Wait()
		if !servie(t, s, seq) || len(effaces(lg)) != 0 {
			t.Fatal("effacée avant 5 min après la lecture de C")
		}
		b.echoir(time.Millisecond)
		synctest.Wait()
		if servie(t, s, seq) || !slices.Equal(effaces(lg), []uint64{seq}) || !slices.Equal(effaces(lc), []uint64{seq}) {
			t.Fatal("non effacée après la lecture de C")
		}
		b.h.avancer(30 * time.Minute)
		b.m.Tick()
		var libere bool
		sous(s, func() {
			libere = s.sieges[ec.Siege] == nil
		})
		if libere {
			t.Fatal("siège de C libéré alors qu'il est en ligne")
		}
		finir(t, lg, lc)
	})
}

// Client lent sorti du direct, trame déjà reçue effacée pendant son
// rattrapage → 0x0E reçu quand même, au retour dans le direct, après la trame.
func TestEffaceePendantRattrapage(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		_, g := b.entrerMembre(t, c, true)
		ea, a := b.entrerMembre(t, c, false)
		eb, bm := b.entrerMembre(t, c, false)
		la := b.connecter(ea.Jeton, ea.Seq)
		lb := b.connecter(eb.Jeton, eb.Seq)
		synctest.Wait()
		s := g.salon
		x := b.recevoir(t, g, trameD(dDesLu, 0))
		synctest.Wait()
		if !slices.Contains(rangs(lb.enrs()), x) {
			t.Fatal("trame non reçue en direct")
		}
		lb.set(func(f *fauxLien) { f.delai = 5 * time.Millisecond })
		sorti := false
		for i := 1; i < 1000 && !sorti; i++ {
			b.recevoir(t, g, trameD(0, i))
			time.Sleep(time.Millisecond)
			cb := connDe(s, eb.Siege)
			sous(s, func() {
				sorti = !cb.direct
			})
		}
		if !sorti {
			t.Fatal("jamais sorti du direct")
		}
		b.lu(t, a, x)
		b.lu(t, bm, x)
		b.echoir(time.Minute) // échéance pendant le rattrapage : 0x0E à B au retour au direct
		if cb := connDe(s, eb.Siege); func() bool { s.mu.Lock(); defer s.mu.Unlock(); return cb.direct }() {
			t.Fatal("revenu au direct avant l'effacement : le test ne prouve rien")
		}
		lb.set(func(f *fauxLien) { f.delai = 0 })
		time.Sleep(time.Second)
		synctest.Wait()
		if lb.codeFerme() != 0 {
			t.Fatal("client lent fermé :", lb.codeFerme())
		}
		if !slices.Equal(effaces(lb), []uint64{x}) || !slices.Equal(effaces(la), []uint64{x}) {
			t.Fatal("0x0E :", effaces(lb), effaces(la))
		}
		l := lb.enrs()
		iTrame, iEff := -1, -1
		for i, e := range l {
			if e.ty == 0x01 && e.seq == x {
				iTrame = i
			}
			if e.ty == 0x0E {
				iEff = i
			}
		}
		if iTrame < 0 || iEff < iTrame {
			t.Fatal("0x0E avant la trame :", iTrame, iEff)
		}
		finir(t, la, lb)
	})
}

// Concurrence (temps réel, -race) : trois lecteurs lisent 200 trames « instantané » dans le
// désordre pendant que Tick tourne et que l'un d'eux part en cours de route ; chaque trame
// est effacée, et l'expéditeur, connecté, reçoit exactement un 0x0E par trame.
func TestLuConcurrent(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	eg, g := b.entrerMembre(t, c, true)
	var lecteurs [3]Membre
	for i := range lecteurs {
		_, lecteurs[i] = b.entrerMembre(t, c, false)
	}
	s := g.salon
	lg := b.connecter(eg.Jeton, eg.Seq)
	attendre(t, func() bool { cg := connDe(s, 0); return cg != nil })
	const n = 200
	seqs := make([]uint64, n)
	for i := range seqs {
		seqs[i] = b.recevoir(t, g, trameD(dDesLu, i))
	}
	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		for {
			select {
			case <-stop:
				return
			default:
				b.m.Tick()
			}
		}
	}()
	var lus sync.WaitGroup
	for k, mb := range lecteurs {
		lus.Add(1)
		go func() {
			defer lus.Done()
			ordre := slices.Clone(seqs)
			if k%2 == 1 {
				slices.Reverse(ordre)
			}
			for i, seq := range ordre {
				if k == 2 && i == n/2 {
					if err := b.m.Quitter(mb); err != nil {
						t.Error(err)
					}
					return
				}
				if err := b.m.Lu(mb, seq); err != nil {
					t.Error(err)
					return
				}
			}
		}()
	}
	lus.Wait()
	b.h.avancer(time.Minute) // échéances atteintes pendant que Tick tourne
	attendre(t, func() bool { return len(effaces(lg)) >= n })
	close(stop)
	wg.Wait()
	for _, seq := range seqs {
		if servie(t, s, seq) {
			t.Fatal("non effacée :", seq)
		}
	}
	attendre(t, func() bool { return len(effaces(lg)) >= n })
	recus := effaces(lg)
	slices.Sort(recus)
	if !slices.Equal(recus, seqs) {
		t.Fatal("0x0E : manquant ou en double", len(recus))
	}
	finir(t, lg)
}

// Écriture des zéros en échec (disque) : ErrES rendue (retrait), mais la trame n'est plus
// jamais servie, quelle que soit la voie (retrait, échéance après lecture par tous).
func TestEffacementEchecPlusServie(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	_, g := b.entrerMembre(t, c, true)
	_, a := b.entrerMembre(t, c, false)
	s := g.salon
	ret := b.recevoir(t, g, trameD(0, 1))
	inst := b.recevoir(t, g, trameD(dDesLu, 2))
	dix := b.recevoir(t, g, trameD(dCinqMinutes, 3))
	avecPanne(t, s.conv).ecriturePartielle = true
	if err := b.m.Retirer(g, ret); !errors.Is(err, ErrES) {
		t.Fatal("Retirer :", err)
	}
	b.lu(t, a, inst) // Lu n'écrit rien : l'effacement se fait à l'échéance
	b.lu(t, a, dix)
	b.h.avancer(5 * time.Minute)
	b.m.Tick()
	for _, seq := range []uint64{ret, inst, dix} {
		if e, _ := entreeDe(s, seq); !e.efface() {
			t.Fatal("encore servie après un échec d'écriture :", seq)
		}
	}
	if l := stockes(t, s, 0); slices.ContainsFunc(l, func(q uint64) bool { return q == ret || q == inst || q == dix }) {
		t.Fatal("rattrapage :", l)
	}
}

// I1 : une trame « instantané » retirée par son auteur n'attend plus personne : le départ
// ultérieur de ses lecteurs n'envoie aucun 0x0E.
func TestRetireePuisDepartSans0x0E(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		eg, g := b.entrerMembre(t, c, true)
		_, cm := b.entrerMembre(t, c, false)
		lg := b.connecter(eg.Jeton, eg.Seq)
		synctest.Wait()
		seq := b.recevoir(t, g, trameD(dDesLu, 1))
		if err := b.m.Retirer(g, seq); err != nil {
			t.Fatal(err)
		}
		if e, _ := entreeDe(g.salon, seq); !e.efface() || e.attendus != 0 {
			t.Fatalf("après retrait : %+v", e)
		}
		if err := b.m.Quitter(cm); err != nil {
			t.Fatal(err)
		}
		synctest.Wait()
		if l := effaces(lg); len(l) != 0 {
			t.Fatal("0x0E pour une trame retirée :", l)
		}
		finir(t, lg)
	})
}

// I2 : un départ qui efface 1 500 trames d'un coup (à leur échéance commune) ne ferme aucune connexion (un 0x0E ne
// fait jamais fermer) ; chaque connexion reçoit les 1 500 0x0E.
func TestDepartEffaceBeaucoup(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		eg, g := b.entrerMembre(t, c, true)
		ea, a := b.entrerMembre(t, c, false)
		_, cm := b.entrerMembre(t, c, false)
		lg := b.connecter(eg.Jeton, eg.Seq)
		la := b.connecter(ea.Jeton, ea.Seq)
		synctest.Wait()
		const n = 1500
		var seqs []uint64
		for i := range n {
			seq := b.recevoir(t, g, trameD(dDesLu, i))
			b.lu(t, a, seq)
			seqs = append(seqs, seq)
			if i%100 == 0 {
				synctest.Wait()
			}
		}
		synctest.Wait()
		if err := b.m.Quitter(cm); err != nil {
			t.Fatal(err)
		}
		b.echoir(time.Minute)
		synctest.Wait()
		for _, l := range []*fauxLien{lg, la} {
			if l.codeFerme() != 0 {
				t.Fatal("connexion fermée :", l.codeFerme())
			}
			if got := effaces(l); !slices.Equal(got, seqs) {
				t.Fatal("0x0E reçus :", len(got))
			}
		}
		finir(t, lg, la)
	})
}

// I3 : B reçoit une trame « instantané », lit, se coupe ; la trame est effacée par la
// dernière lecture ; B se reconnecte avec depuis = ce rang → 0x0E dans l'accueil, après le
// 0x0D et les 0x07.
func TestReconnexionRecoit0x0E(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		_, g := b.entrerMembre(t, c, true)
		eb, bm := b.entrerMembre(t, c, false)
		_, cm := b.entrerMembre(t, c, false)
		s := g.salon
		lb := b.connecter(eb.Jeton, eb.Seq)
		synctest.Wait()
		x := b.recevoir(t, g, trameD(dDesLu, 1))
		synctest.Wait()
		if !slices.Contains(rangs(lb.enrs()), x) {
			t.Fatal("trame non reçue")
		}
		b.lu(t, bm, x)
		finir(t, lb)
		b.lu(t, cm, x)
		b.echoir(time.Minute)
		lb2 := b.connecter(eb.Jeton, x)
		synctest.Wait()
		l := lb2.enrs()
		if len(l) != 1+3+1+1 || l[0].ty != 0x0D || l[1].ty != 0x07 || l[3].ty != 0x07 ||
			!bytes.Equal(lb2.brut(5), EnrEfface(dernierSeq(s), x)) {
			t.Fatalf("accueil : %v", l)
		}
		finir(t, lb2)
	})
}

// I3, ce que l'accueil renvoie : les 0x0E des trames des règles 1 à 3 effacées après lecture
// par tous, de rang dans (émission du jeton, depuis] (règle 2 comprise depuis le 13 novembre) ;
// pas une trame retirée, ni une trame de rang > depuis (jamais reçue : le rattrapage ne la sert
// pas) ou ≤ rang d'émission du jeton (jamais reçue) ; et une reprise ne renvoie aucun 0x0E.
func TestReconnexion0x0EExclus(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		_, g := b.entrerMembre(t, c, true)
		_, a := b.entrerMembre(t, c, false)
		avantB := b.recevoir(t, g, trameD(dDesLu, 0)) // attend A seul
		eb, bm := b.entrerMembre(t, c, false)
		b.lu(t, a, avantB) // effacée par lecture, rang ≤ émission du jeton de B
		retiree := b.recevoir(t, g, trameD(dDesLu, 1))
		dix := b.recevoir(t, g, trameD(dCinqMinutes, 2))
		lue := b.recevoir(t, g, trameD(dDesLu, 3))
		point := lue
		tard := b.recevoir(t, g, trameD(dDesLu, 4))
		if err := b.m.Retirer(g, retiree); err != nil {
			t.Fatal(err)
		}
		for _, seq := range []uint64{lue, tard} {
			b.lu(t, a, seq)
			b.lu(t, bm, seq)
		}
		b.lu(t, a, dix)
		b.lu(t, bm, dix)
		b.h.avancer(5 * time.Minute)
		func() { // échéances sans Tick
			s := g.salon
			s.mu.Lock()
			defer s.mu.Unlock()
			s.effacerEchuesLocked(b.h.Now().UnixMilli())
		}()
		for _, seq := range []uint64{avantB, dix, lue, tard} {
			if e, _ := entreeDe(g.salon, seq); !e.efface() {
				t.Fatal("non effacée à son échéance :", seq)
			}
		}
		lb := b.connecter(eb.Jeton, point)
		synctest.Wait()
		if got := effaces(lb); !slices.Equal(got, []uint64{dix, lue}) {
			t.Fatal("0x0E à l'accueil :", got)
		}
		finir(t, lb)
		lr := b.connecter(eb.Jeton, DepuisReprise)
		synctest.Wait()
		if got := effaces(lr); len(got) != 0 {
			t.Fatal("0x0E après une reprise :", got)
		}
		finir(t, lr)
	})
}

// M2 : une trame échue n'est jamais servie, même avant le passage de Tick.
func TestEchueJamaisServie(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		_, g := b.entrerMembre(t, c, true)
		ea, a := b.entrerMembre(t, c, false)
		s := g.salon
		seq := b.recevoir(t, g, trameD(dCinqMinutes, 1))
		b.lu(t, a, seq)
		b.h.avancer(5 * time.Minute)
		if servie(t, s, seq) {
			t.Fatal("servie par suite après l'échéance, avant Tick")
		}
		seq2 := b.recevoir(t, g, trameD(dCinqMinutes, 2))
		b.lu(t, a, seq2)
		b.h.avancer(5 * time.Minute)
		la := b.connecter(ea.Jeton, ea.Seq)
		synctest.Wait()
		if r := rangs(la.enrs()); slices.Contains(r, seq) || slices.Contains(r, seq2) {
			t.Fatal("servie au rattrapage après l'échéance :", r)
		}
		finir(t, la)
	})
}

// Un message reçu depuis VieMessageMax n'est jamais servi, même avant le passage de Tick.
func TestVieMessageMaxSansTick(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		_, g := b.entrerMembre(t, c, true)
		ea := b.entrer(t, c, false)
		seq := b.recevoir(t, g, trameD(dDesLu, 1))
		sous(g.salon, func() { g.salon.expires = b.h.Now().Add(2 * VieMessageMax) })
		b.h.avancer(VieMessageMax)
		la := b.connecter(ea.Jeton, ea.Seq)
		synctest.Wait()
		if r := rangs(la.enrs()); slices.Contains(r, seq) {
			t.Fatal("servie après VieMessageMax :", r)
		}
		finir(t, la)
	})
}

// M4 : l'ancien Membre du créateur, après sa reprise par rejoindre, ne lit plus rien.
func TestLuAncienMembreApresReprise(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	_, ancien := b.entrerMembre(t, c, true)
	_, a := b.entrerMembre(t, c, false)
	seq := b.recevoir(t, a, trameD(dDesLu, 1))
	b.entrer(t, c, true)
	if err := b.m.Lu(ancien, seq); !errors.Is(err, ErrNotFound) {
		t.Fatal("ancien membre :", err)
	}
}

// M4 : l'horloge recule de 5 min entre deux réceptions (expéditeur seul : délai de 5 min dès
// la réception) : chaque trame est effacée à sa propre échéance (tas, pas une file dans
// l'ordre des rangs).
func TestHorlogeRecule(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	_, g := b.entrerMembre(t, c, true)
	s := g.salon
	un := b.recevoir(t, g, trameD(dCinqMinutes, 1))
	b.h.avancer(-5 * time.Minute)
	deux := b.recevoir(t, g, trameD(dCinqMinutes, 2))
	b.h.avancer(5 * time.Minute) // échéance de la seconde
	b.m.Tick()
	if a, d := entreeDeEfface(s, un), entreeDeEfface(s, deux); a || !d {
		t.Fatal("à l'échéance de la seconde :", a, d)
	}
	b.h.avancer(5*time.Minute - time.Millisecond)
	b.m.Tick()
	if entreeDeEfface(s, un) {
		t.Fatal("première effacée avant son échéance")
	}
	b.h.avancer(time.Millisecond)
	b.m.Tick()
	if !entreeDeEfface(s, un) {
		t.Fatal("première non effacée à son échéance")
	}
}

func entreeDeEfface(s *salon, seq uint64) bool {
	e, _ := entreeDe(s, seq)
	return e.efface()
}

// Les 0x0E en attente partent par lots de lotEffaces au plus,
// dans l'ordre et sans perte ; le reste demeure dans c.effaces et l'écrivain est réveillé.
func TestEffacesParLots(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	_, g := b.entrerMembre(t, c, true)
	s := g.salon
	cn := &connexion{s: s, reveil: make(chan struct{}, 1)}
	const n = 2*lotEffaces + 500
	for i := range n {
		cn.effaces = append(cn.effaces, uint64(1000+i))
	}
	var recus []uint64
	for tour := 0; ; tour++ {
		var lot [][]byte
		var reste int
		sous(s, func() {
			lot = cn.ajouterEffaces(nil)
			reste = len(cn.effaces)
		})
		if len(lot) > lotEffaces {
			t.Fatal("lot trop grand :", len(lot))
		}
		for _, r := range lot {
			recus = append(recus, binary.BigEndian.Uint64(r[9:17]))
		}
		select {
		case <-cn.reveil:
			if reste == 0 {
				t.Fatal("réveil sans reste")
			}
		default:
			if reste != 0 {
				t.Fatal("reste sans réveil :", reste)
			}
		}
		if reste == 0 {
			if tour != 2 {
				t.Fatal("tours :", tour)
			}
			break
		}
	}
	if len(recus) != n {
		t.Fatal("0x0E :", len(recus))
	}
	for i, r := range recus {
		if r != uint64(1000+i) {
			t.Fatal("ordre :", i, r)
		}
	}
}

// 1 500 trames effacées par lecture pendant une coupure ; la reconnexion reçoit les 1 500 0x0E,
// dans l'ordre, par lots.
func TestReconnexionBeaucoupDe0x0E(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		_, g := b.entrerMembre(t, c, true)
		eb, bm := b.entrerMembre(t, c, false)
		_, cm := b.entrerMembre(t, c, false)
		const n = 1500
		var seqs []uint64
		for i := range n {
			seq := b.recevoir(t, g, trameD(dDesLu, i))
			b.lu(t, bm, seq)
			b.lu(t, cm, seq)
			seqs = append(seqs, seq)
		}
		b.echoir(time.Minute)
		lb := b.connecter(eb.Jeton, seqs[n-1])
		synctest.Wait()
		if got := effaces(lb); !slices.Equal(got, seqs) {
			t.Fatal("0x0E reçus :", len(got))
		}
		finir(t, lb)
	})
}

// Une connexion arrêtée ne garde rien en attente (0x0E, file,
// réponses), qu'elle soit désinscrite, remplacée ou que l'écrivain voie l'arrêt.
func TestConnexionArreteeVidee(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		eg, g := b.entrerMembre(t, c, true)
		eb, bm := b.entrerMembre(t, c, false)
		s := g.salon
		vide := func(cn *connexion) bool {
			s.mu.Lock()
			defer s.mu.Unlock()
			return cn.effaces == nil && cn.file == nil && cn.prive == nil
		}
		remplir := func(cn *connexion, l *fauxLien) {
			l.set(func(f *fauxLien) { f.bloqueApres = len(f.recus) })
			b.recevoir(t, bm, trameD(dVolatile, 99))
			synctest.Wait() // écrivain bloqué dans Ecrire : la suite reste en attente
			for i := range 5 {
				seq := b.recevoir(t, g, trameD(dDesLu, i))
				b.lu(t, bm, seq) // effacée à l'échéance : 0x0E pour G
				b.recevoir(t, bm, trameD(dVolatile, i))
			}
			b.echoir(time.Minute)
			synctest.Wait()
			s.mu.Lock()
			defer s.mu.Unlock()
			if len(cn.effaces) == 0 {
				t.Fatal("aucun 0x0E en attente : le test ne prouve rien")
			}
		}
		// Remplacée : l'ancienne connexion n'occupe plus le siège quand elle est désinscrite.
		l1 := b.connecter(eg.Jeton, eg.Seq)
		lb := b.connecter(eb.Jeton, eb.Seq)
		synctest.Wait()
		c1 := connDe(s, 0)
		remplir(c1, l1)
		l2 := b.connecter(eg.Jeton, eg.Seq)
		attendreFin(t, l1)
		if !vide(c1) {
			t.Fatal("connexion remplacée : attente non vidée")
		}
		// Désinscrite : le client s'en va pendant une écriture bloquée.
		synctest.Wait()
		c2 := connDe(s, 0)
		remplir(c2, l2)
		finir(t, l2)
		if !vide(c2) {
			t.Fatal("connexion désinscrite : attente non vidée")
		}
		finir(t, lb)
		// L'écrivain voit l'arrêt (eArreter) : vidé sous s.mu, avant la désinscription.
		cn := &connexion{s: s, m: b.m, stop: make(chan struct{}), reveil: make(chan struct{}, 1),
			effaces: []uint64{1}, file: [][]byte{{1}}, prive: [][]byte{{2}}}
		cn.arreter(CodeFin, nil)
		if _, _, _, e := cn.etapeLocked(); e != eArreter || !vide(cn) {
			t.Fatal("eArreter : attente non vidée", e)
		}
	})
}

// Reprise par WebSocket, puis reconnexion ordinaire : aucun 0x0E
// pour une trame antérieure à la reprise (l'identité d'avant ne compte plus).
func TestReprisePuisReconnexionSans0x0EAnterieur(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		_, g := b.entrerMembre(t, c, true)
		eb, _ := b.entrerMembre(t, c, false)
		_, cm := b.entrerMembre(t, c, false)
		s := g.salon
		lb := b.connecter(eb.Jeton, eb.Seq)
		synctest.Wait()
		x := b.recevoir(t, g, trameD(dDesLu, 1)) // attend B et C
		synctest.Wait()
		finir(t, lb)
		lr := b.connecter(eb.Jeton, DepuisReprise) // B n'est plus attendu par x
		synctest.Wait()
		reprise := dernierSeq(s)
		finir(t, lr)
		b.lu(t, cm, x) // dernière lecture : x effacée à l'échéance (drapeauLu)
		b.echoir(time.Minute)
		if e, _ := entreeDe(s, x); !e.efface() || e.drapeaux&drapeauLu == 0 {
			t.Fatalf("x : %+v", e)
		}
		l := b.connecter(eb.Jeton, reprise)
		synctest.Wait()
		if got := effaces(l); len(got) != 0 {
			t.Fatal("0x0E d'une trame antérieure à la reprise :", got)
		}
		finir(t, l)
	})
}

// Accueil d'une trame effacée par un départ : B a reçu x, l'a lue, s'est coupé ; C part
// (dernier attendu) ; B se reconnecte avec depuis = x → 0x0E de x.
func TestReconnexion0x0EApresDepart(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		_, g := b.entrerMembre(t, c, true)
		eb, bm := b.entrerMembre(t, c, false)
		_, cm := b.entrerMembre(t, c, false)
		s := g.salon
		lb := b.connecter(eb.Jeton, eb.Seq)
		synctest.Wait()
		x := b.recevoir(t, g, trameD(dDesLu, 1))
		synctest.Wait()
		b.lu(t, bm, x)
		finir(t, lb)
		if err := b.m.Quitter(cm); err != nil {
			t.Fatal(err)
		}
		b.echoir(time.Minute)
		if e, _ := entreeDe(s, x); !e.efface() {
			t.Fatal("non effacée après le départ")
		}
		l := b.connecter(eb.Jeton, x)
		synctest.Wait()
		if got := effaces(l); !slices.Equal(got, []uint64{x}) {
			t.Fatal("0x0E à l'accueil :", got)
		}
		finir(t, l)
	})
}

// Accueil d'une trame de règle 1 envoyée seul : effacée 30 s après sa réception ; l'expéditeur,
// coupé avant, puis reconnecté avec depuis = x, reçoit son 0x0E (il l'a manqué).
func TestReconnexion0x0EDesLuSeul(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		eg, g := b.entrerMembre(t, c, true)
		lg := b.connecter(eg.Jeton, eg.Seq)
		synctest.Wait()
		x := b.recevoir(t, g, trameD(dDesLu, 1))
		synctest.Wait()
		finir(t, lg)
		b.echoir(time.Minute)
		l := b.connecter(eg.Jeton, x)
		synctest.Wait()
		if got := effaces(l); !slices.Equal(got, []uint64{x}) {
			t.Fatal("0x0E à l'accueil :", got)
		}
		finir(t, l)
	})
}

// Reprise par WebSocket, puis reconnexion ordinaire
// avec depuis = 0 : le rattrapage part du dernier 0x0A ; aucune trame antérieure n'est servie.
func TestReprisePuisReconnexionDepuisZero(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		_, g := b.entrerMembre(t, c, true)
		eb, _ := b.entrerMembre(t, c, false)
		s := g.salon
		avant := b.recevoir(t, g, trameD(0, 1))
		lr := b.connecter(eb.Jeton, DepuisReprise)
		synctest.Wait()
		reprise := dernierSeq(s)
		finir(t, lr)
		apres := b.recevoir(t, g, trameD(0, 2))
		l := b.connecter(eb.Jeton, 0)
		synctest.Wait()
		r := rangs(l.enrs())
		if slices.Contains(r, avant) || !slices.Equal(r, []uint64{apres}) {
			t.Fatal("rattrapage après la reprise :", r, "reprise au rang", reprise)
		}
		if l.enrs()[0].seq != reprise {
			t.Fatal("0x0D au rang", l.enrs()[0].seq)
		}
		finir(t, l)
	})
}

// Décision du propriétaire du 6 décembre (campagne d'essais) : durées d'un salon 1, 6, 12 ou
// 24 h, plus 3 jours (Plus) et 7 jours (Pro), à la création comme au renouvellement ; toute
// autre durée est refusée. Sans compte (crochet Palier absent, ou salon créé sans compte) :
// celles de Gratuit seulement (409 palier). Avec un compte : plafond Heures de son palier.
func TestDureesSalon(t *testing.T) {
	if VieMessageMax != 24*time.Hour {
		t.Fatal("VieMessageMax :", VieMessageMax)
	}
	c := nouvellesCles()
	var creation, renouvellement []int
	for h := -1; h <= 24*31; h++ {
		r := reqValide(c)
		r.TTLHours = h
		if r.Valide() {
			creation = append(creation, h)
		}
		if (ReglagesReq{Heures: h}).Valide() {
			renouvellement = append(renouvellement, h)
		}
	}
	permises := []int{1, 6, 12, 24, 72, 168}
	if !slices.Equal(creation, permises) || !slices.Equal(renouvellement, permises) {
		t.Fatal("durées acceptées :", creation, renouvellement)
	}

	// Sans compte : 3 et 7 jours refusés (palier), 24 h acceptées ; de même au renouvellement.
	b := nouveauBanc(t, 200)
	for _, h := range []int{72, 168} {
		r := reqValide(nouvellesCles())
		r.TTLHours = h
		if err := b.m.VerifierPalier(r); !palierDepasse(err) {
			t.Fatal("VerifierPalier sans compte :", h, err)
		}
		if _, err := b.m.Creer(r); !palierDepasse(err) {
			t.Fatal("Creer sans compte :", h, err)
		}
	}
	sc := b.creer(t, 4) // 24 h (reqValide)
	if _, err := b.m.Regler(sc.gestion, ReglagesReq{Heures: 72}, nil); !palierDepasse(err) {
		t.Fatal("renouvellement de 3 jours sans compte :", err)
	}
	b.regler(t, sc, ReglagesReq{Heures: 24})

	// Avec un compte : plafond du palier (Plus 72, Pro 168), à la création et au renouvellement.
	p := Palier{Salons: 10, Places: 20, Heures: 72, Offre: 1}
	bc := bancCompte(t, &p, nil)
	h := compteTest(3)
	if _, err := bc.creerPour(h, 4, 168); !palierDepasse(err) {
		t.Fatal("7 jours en Plus :", err)
	}
	cp, err := bc.creerPour(h, 4, 72)
	if err != nil {
		t.Fatal("3 jours en Plus :", err)
	}
	if _, err := bc.m.Regler(cp.gestion, ReglagesReq{Heures: 168}, nil); !palierDepasse(err) {
		t.Fatal("renouvellement de 7 jours en Plus :", err)
	}
	p.Heures, p.Offre = 168, 2
	if _, err := bc.creerPour(h, 4, 168); err != nil {
		t.Fatal("7 jours en Pro :", err)
	}
	if res := bc.regler(t, cp, ReglagesReq{Heures: 168}); res.ExpiresIn <= 167*time.Hour || res.ExpiresIn > 168*time.Hour {
		t.Fatal("renouvellement de 7 jours en Pro :", res.ExpiresIn)
	}
}

// Vie maximale d'un message (décision du propriétaire du 6 décembre) dans un salon de 7 jours :
// un message de fichier (pièce liée, règle 0) et un message des règles 1 à 3, lus ou non, sont
// effacés VieMessageMax après leur réception (0x0E diffusé, emplacement écrasé, pièce effacée du
// disque) ; une trame de protocole (règle 0 sans pièce : Commit, Welcome, profil…) reste, pour
// l'état MLS d'un membre qui revient. Un message reçu plus tard reste jusqu'à son tour.
func TestMessageJamaisGardePlusDeVieMessageMax(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p := Palier{Salons: 10, Places: 20, Heures: DureeSalonMaxHeures, Offre: 2}
		b := bancCompte(t, &p, nil)
		c, err := b.creerPour(compteTest(1), 4, DureeSalonMaxHeures)
		if err != nil {
			t.Fatal(err)
		}
		_, g := b.entrerMembre(t, c, true)
		ea, _ := b.entrerMembre(t, c, false)
		finir(t, b.connecter(ea.Jeton, 0)) // connecté une fois, puis absent : ne lit jamais
		s := g.salon
		piece := b.pretePiece(t, g, 1, false)
		fichier := b.lier(t, g, 0, piece)
		texte := b.recevoir(t, g, trameD(dCinqMinutes, 1))
		protocole := b.recevoir(t, g, trameD(0, 2))
		eFichier, _ := entreeDe(s, fichier)
		eTexte, _ := entreeDe(s, texte)
		if eTexte.attendus == 0 || eFichier.attendus == 0 || !servie(t, s, fichier) {
			t.Fatal("messages non rangés ou déjà lus")
		}
		b.h.avancer(VieMessageMax - time.Minute)
		tard := b.recevoir(t, g, trameD(dCinqMinutes, 3))
		b.m.Tick()
		if !servie(t, s, fichier) || !servie(t, s, texte) {
			t.Fatal("message effacé avant VieMessageMax")
		}
		b.h.avancer(time.Minute)
		b.m.Tick()
		for _, x := range []struct {
			seq uint64
			e   entree
		}{{fichier, eFichier}, {texte, eTexte}} {
			if servie(t, s, x.seq) || !effaceeSurDisque(t, s, x.seq, x.e.emplacement) {
				t.Fatal("message gardé après VieMessageMax :", x.seq)
			}
		}
		if f, l := b.surDisque(t, piece); f || l {
			t.Fatalf("pièce gardée : fichier=%v ligne=%v", f, l)
		}
		if !servie(t, s, protocole) || !servie(t, s, tard) {
			t.Fatal("trame de protocole ou message récent effacé")
		}
		if s.fini {
			t.Fatal("salon fini")
		}
	})
}

// enrExpires : nombre porté par le 0x11 reçu par l (ok = false sans 0x11).
func enrExpires(t *testing.T, l *fauxLien) (n uint32, ok bool) {
	t.Helper()
	for _, e := range l.enrs() {
		if e.ty == 0x11 {
			if len(e.corps) != 4 || ok {
				t.Fatal("0x11 :", e.corps)
			}
			n, ok = binary.BigEndian.Uint32(e.corps), true
		}
	}
	return n, ok
}

// Retour d'un absent (décision du propriétaire du 6 décembre) : à l'accueil, un 0x11 dit
// combien de messages ont été effacés à VieMessageMax sans qu'il les ait lus ; compteur remis à
// zéro (rien au retour suivant). Un message lu (0x05, fichier compris) ne compte pas ;
// l'expéditeur n'est jamais compté ; ni trame de protocole ni trame encore vivante. Un siège
// qui part emporte son compteur (un nouvel occupant n'hérite de rien).
func TestExpiresAvantRetour(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p := Palier{Salons: 10, Places: 20, Heures: DureeSalonMaxHeures, Offre: 2}
		b := bancCompte(t, &p, nil)
		c, err := b.creerPour(compteTest(1), 5, DureeSalonMaxHeures)
		if err != nil {
			t.Fatal(err)
		}
		e0, g := b.entrerMembre(t, c, true)
		ea, _ := b.entrerMembre(t, c, false)  // absent
		el, ml := b.entrerMembre(t, c, false) // lit tout
		ep, mp := b.entrerMembre(t, c, false) // part
		finir(t, b.connecter(ea.Jeton, 0), b.connecter(el.Jeton, 0), b.connecter(ep.Jeton, 0))
		piece := b.pretePiece(t, g, 1, false)
		fichier := b.lier(t, g, 0, piece)
		texte := b.recevoir(t, g, trameD(dCinqMinutes, 1))
		b.recevoir(t, g, trameD(0, 2)) // protocole
		for _, seq := range []uint64{fichier, texte} {
			if err := b.m.Lu(ml, seq); err != nil {
				t.Fatal(err)
			}
		}
		b.h.avancer(VieMessageMax)
		b.recevoir(t, g, trameD(dCinqMinutes, 3)) // encore vivant
		b.m.Tick()
		if err := b.m.Quitter(mp); err != nil {
			t.Fatal(err)
		}
		attendu := map[[32]byte]uint32{ea.Jeton: 2, el.Jeton: 0, e0.Jeton: 0}
		for j, n := range attendu {
			l := b.connecter(j, 0)
			synctest.Wait()
			k, ok := enrExpires(t, l)
			if ok != (n > 0) || k != n {
				t.Fatal("0x11 :", n, k, ok)
			}
			finir(t, l)
		}
		l := b.connecter(ea.Jeton, 0) // remis à zéro
		synctest.Wait()
		if _, ok := enrExpires(t, l); ok {
			t.Fatal("0x11 redit")
		}
		finir(t, l)
		s := g.salon
		s.mu.Lock()
		defer s.mu.Unlock()
		b0 := bitSiege(mp.siege)
		for _, e := range s.index {
			if e.attendus&b0 != 0 {
				t.Fatal("bit d'un siège parti gardé :", e.seq)
			}
		}
	})
}
