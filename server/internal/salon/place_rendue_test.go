package salon

import (
	"bytes"
	"io"
	"os"
	"path/filepath"
	"testing"
	"testing/synctest"
	"time"
)

// Place rendue (décision du propriétaire du 6 décembre) : ce qui s'efface (24 h, échéance après
// lecture, retrait, départ) est écrasé PUIS rendu : l'emplacement ne compte plus dans les
// trames vivantes, ni dans SHH_STORAGE_MAX (fichier réduit, ou place réutilisée),
// ni dans la réserve des trames en mémoire (entrées retirées de l'index par la compaction).

// salonSeptJours : salon de 7 jours d'un compte Pro, créateur g et un invité connecté une fois
// puis absent (il ne lit jamais : ses messages restent jusqu'à VieMessageMax).
func salonSeptJours(t *testing.T, b *banc) (g, a Membre, ea Entree) {
	t.Helper()
	c, err := b.creerPour(compteTest(1), 4, DureeSalonMaxHeures)
	if err != nil {
		t.Fatal(err)
	}
	_, g = b.entrerMembre(t, c, true)
	ea, a = b.entrerMembre(t, c, false)
	finir(t, b.connecter(ea.Jeton, 0))
	return g, a, ea
}

func palierPro() *Palier {
	return &Palier{Salons: 10, Places: 20, Heures: DureeSalonMaxHeures, Offre: 2}
}

func tailleConv(s *salon) int64 {
	s.mu.Lock()
	c := s.conv
	s.mu.Unlock()
	return c.taille.Load()
}

func vivantesDe(s *salon) (vivantes, index int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.vivantes, len(s.index)
}

// brutEmplacement : octets bruts (chiffrés) de l'emplacement e dans le fichier de conversation.
func brutEmplacement(t *testing.T, s *salon, e uint32) []byte {
	t.Helper()
	s.mu.Lock()
	chemin := s.conv.chemin
	s.mu.Unlock()
	f, err := os.ReadFile(chemin)
	if err != nil {
		t.Fatal(err)
	}
	if int64(len(f)) < decalage(e)+TailleEmplacement {
		t.Fatal("emplacement hors du fichier :", e)
	}
	return bytes.Clone(f[decalage(e) : decalage(e)+TailleEmplacement])
}

// tranches : début, milieu et fin d'un emplacement (64 octets chacun), à ne plus retrouver sur le
// disque une fois l'emplacement écrasé.
func tranches(b []byte) [][]byte { return [][]byte{b[:64], b[len(b)/2:][:64], b[len(b)-64:]} }

// Après VieMessageMax, la place est rendue : trames vivantes à 0, fichier ramené à 0 octet,
// usage compté dans SHH_STORAGE_MAX et trames en mémoire (tableau de bord) en baisse ; les
// octets chiffrés d'origine ne sont plus nulle part sous le dossier du serveur (conversation,
// base, journal de la base).
func TestPlaceRendueApresExpiration(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := bancCompte(t, palierPro(), nil)
		g, _, _ := salonSeptJours(t, b)
		s := g.salon
		usage0 := b.m.UsedBytes()
		var empl []uint32
		for i := range 150 {
			e, _ := entreeDe(s, b.recevoir(t, g, trameD(dCinqMinutes, i)))
			empl = append(empl, e.emplacement)
		}
		b.m.Tick()
		if v, _ := vivantesDe(s); v != 150 {
			t.Fatal("vivantes :", v)
		}
		taille := tailleConv(s)
		usage := b.m.UsedBytes()
		glob := b.m.tramesGlob.Load()
		if taille < 150*TailleEmplacement || usage-usage0 < taille || glob < 150 {
			t.Fatal("pré-condition :", taille, usage-usage0, glob)
		}
		var bruts [][]byte
		for _, e := range []uint32{empl[0], empl[77], empl[149]} {
			bruts = append(bruts, tranches(brutEmplacement(t, s, e))...)
		}

		b.h.avancer(VieMessageMax)
		b.m.Tick()
		if v, _ := vivantesDe(s); v != 0 {
			t.Fatal("trames vivantes après expiration :", v)
		}
		if got := tailleConv(s); got != 0 {
			t.Fatal("fichier de conversation non réduit :", got)
		}
		if got := b.m.UsedBytes(); got > usage0 {
			t.Fatal("usage compté dans SHH_STORAGE_MAX non rendu :", usage0, usage, got)
		}
		// Index compacté (au moins compactionMin entrées effacées) : ici 150, gardées
		// VieMessageMax pour renvoyer leur 0x0E ; la réserve mémoire baisse à la compaction
		// (TestCompactionRendLaMemoire).
		for i, x := range bruts {
			if p := fichiersContiennent(t, b.dir, x); p != "" {
				t.Fatal("octets d'origine encore sur le disque :", i, p)
			}
		}
		// Aucun plafond de trames par salon (7 décembre) : 200 trames de plus passent.
		for i := range 200 {
			if _, err := b.m.Recevoir(g, trameD(dCinqMinutes, 1000+i), nil); err != nil {
				t.Fatal("trame", i, err)
			}
		}
	})
}

// Salon de 7 jours : chaque jour le même nombre de trames (parJour, chacune effacée dans les
// 24 h), soit 7 fois ce nombre au total : jamais « plein », et le fichier ne dépasse jamais la
// place d'une journée (emplacements réutilisés).
func TestSeptJoursJamaisPlein(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		const plafond = 120 // trames par jour
		b := bancCompte(t, palierPro(), nil)
		g, _, _ := salonSeptJours(t, b)
		s := g.salon
		envoyees := 0
		for jour := range 7 {
			for i := range plafond {
				if _, err := b.m.Recevoir(g, trameD(dCinqMinutes, jour*plafond+i), nil); err != nil {
					t.Fatalf("jour %d, trame %d : %v", jour, i, err)
				}
				envoyees++
				if i%10 == 9 {
					b.h.avancer(VieMessageMax / plafond * 10)
					b.m.Tick()
				}
			}
			if got := tailleConv(s); got > tailleDe(plafond) {
				t.Fatal("fichier au-delà du plafond :", jour, got, tailleDe(plafond))
			}
		}
		if envoyees <= 6*plafond {
			t.Fatal("pré-condition :", envoyees)
		}
	})
}

// Rattrapage d'un absent après réutilisation des emplacements : le premier lot expire, le
// troisième reprend ses emplacements ; l'absent reçoit exactement le deuxième et le troisième
// lot, dans l'ordre, avec leurs octets, jamais une trame du premier.
func TestRattrapageApresReutilisation(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := bancCompte(t, palierPro(), nil)
		g, _, _ := salonSeptJours(t, b)
		s := g.salon
		envoi := func(depart int) (seqs []uint64, empl map[uint32]bool) {
			empl = map[uint32]bool{}
			for i := range 40 {
				seq := b.recevoir(t, g, trameD(dCinqMinutes, depart+i))
				e, _ := entreeDe(s, seq)
				seqs, empl[e.emplacement] = append(seqs, seq), true
			}
			return seqs, empl
		}
		lot1, empl1 := envoi(0)
		b.h.avancer(VieMessageMax - time.Hour)
		lot2, _ := envoi(100)
		b.h.avancer(time.Hour)
		b.m.Tick()
		for _, seq := range lot1 {
			if servie(t, s, seq) {
				t.Fatal("lot 1 encore servi :", seq)
			}
		}
		lot3, empl3 := envoi(200)
		repris := 0
		for e := range empl3 {
			if empl1[e] {
				repris++
			}
		}
		if repris != 40 {
			t.Fatal("emplacements du lot 1 non réutilisés :", repris)
		}
		attendu := map[uint64][]byte{}
		for i, seq := range lot2 {
			attendu[seq] = trameD(dCinqMinutes, 100+i)
		}
		for i, seq := range lot3 {
			attendu[seq] = trameD(dCinqMinutes, 200+i)
		}
		var vus []uint64
		for _, e := range lireSuite(t, s, 0, 1<<30) {
			if want, ok := attendu[e.seq]; ok {
				if !bytes.Equal(e.trame, want) {
					t.Fatal("octets servis différents :", e.seq)
				}
				vus = append(vus, e.seq)
			}
			for _, seq := range lot1 {
				if e.seq == seq {
					t.Fatal("trame du lot 1 servie :", seq)
				}
			}
		}
		if want := append(append([]uint64{}, lot2...), lot3...); !egal(vus, want) {
			t.Fatal("rattrapage :", vus, want)
		}
	})
}

func egal(a, b []uint64) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// Reprise après un redémarrage (tête version 5) : emplacements rendus et réutilisés avant
// l'arrêt ; après la reprise, les trames vivantes sont servies à l'identique, les trames
// nouvelles reprennent des emplacements rendus sans jamais écraser une trame vivante.
func TestRepriseApresReutilisation(t *testing.T) {
	b := nouveauBancReprise(t)
	c := b.creer(t, 4)
	e0, g := b.entrerMembre(t, c, true)
	_, a := b.entrerMembre(t, c, false)
	s := g.salon
	var seqs []uint64
	for i := range 30 {
		seqs = append(seqs, b.recevoir(t, g, trameD(dDesLu, i)))
	}
	for _, seq := range seqs[:20] {
		b.lu(t, a, seq)
	}
	b.h.avancer(2 * time.Minute)
	b.m.Tick() // 20 premières effacées en mémoire
	b.passe(t) // effacement sur le disque de la base d'abord (aEcraserSurs)
	b.m.Tick() // puis emplacements écrasés et rendus
	if l := s.conv.Libres(); l != 20 {
		t.Fatal("emplacements rendus :", l, servie(t, s, seqs[0]))
	}
	vivants := map[uint64][]byte{}
	for i, seq := range seqs[20:] {
		vivants[seq] = trameD(dDesLu, 20+i)
	}
	for i := range 10 { // réutilisation avant l'arrêt
		seq := b.recevoir(t, g, trameD(0, 100+i))
		vivants[seq] = trameD(0, 100+i)
	}
	if l := s.conv.Libres(); l != 10 {
		t.Fatal("emplacements libres avant l'arrêt :", l)
	}
	b2 := b.redemarrer(t)
	s2 := b2.membreDe(t, e0).salon
	verifier := func(quand string) {
		t.Helper()
		n := 0
		for _, e := range lireSuite(t, s2, 0, 1<<30) {
			if want, ok := vivants[e.seq]; ok {
				if !bytes.Equal(e.trame, want) {
					t.Fatal(quand, ": octets différents :", e.seq)
				}
				n++
			}
		}
		if n != len(vivants) {
			t.Fatal(quand, ": trames vivantes servies :", n, len(vivants))
		}
	}
	verifier("après la reprise")
	// À la reprise, les emplacements sans trame vivante sont remis à écraser (apresDecodage) :
	// écrasés une fois de plus, puis rendus.
	b2.passe(t)
	b2.m.Tick()
	if l := s2.conv.Libres(); l != 10 {
		t.Fatal("emplacements libres après la reprise :", l)
	}
	g2 := b2.membreDe(t, e0)
	for i := range 15 { // 10 reprises, puis 5 à la fin
		seq := b2.recevoir(t, g2, trameD(0, 200+i))
		vivants[seq] = trameD(0, 200+i)
	}
	verifier("après de nouvelles trames")
	if l := s2.conv.Libres(); l != 0 {
		t.Fatal("emplacements libres non repris :", l)
	}
}

// Compaction : au-delà de compactionMin entrées effacées, les entrées retirées (sans 0x0E à
// renvoyer) quittent l'index ; la réserve des trames en mémoire baisse d'autant ; le rattrapage
// d'un absent reste exact.
func TestCompactionRendLaMemoire(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	_, g := b.entrerMembre(t, c, true)
	_, a := b.entrerMembre(t, c, false)
	s := g.salon
	var retirees []uint64
	for i := range compactionMin + 10 {
		seq := b.recevoir(t, g, trameD(0, i))
		retirees = append(retirees, seq)
	}
	garde := b.recevoir(t, g, trameD(0, 9999))
	for _, seq := range retirees {
		if err := b.m.Retirer(g, seq); err != nil {
			t.Fatal(err)
		}
	}
	_, avant := vivantesDe(s)
	glob := b.m.tramesGlob.Load()
	b.m.Tick()
	v, apres := vivantesDe(s)
	if v != 1 || apres >= avant-compactionMin {
		t.Fatal("index non compacté :", v, avant, apres)
	}
	sous(s, func() {
		if n := cap(s.index); n >= compactionMin {
			t.Fatal("tableau de l'index gardé :", n)
		}
	})
	if got := b.m.tramesGlob.Load(); got > glob-int64(compactionMin) {
		t.Fatal("réserve mémoire non rendue :", glob, got)
	}
	got := stockes(t, s, 0)
	if !egal(got[len(got)-1:], []uint64{garde}) {
		t.Fatal("rattrapage après compaction :", got)
	}
	for _, seq := range retirees {
		if servie(t, s, seq) {
			t.Fatal("trame retirée servie :", seq)
		}
	}
	_ = a
}

// À la fin et au renouvellement (Detruire), chaque emplacement encore écrit est écrasé d'aléa
// avant la suppression du fichier : relu par un descripteur ouvert avant (le fichier supprimé
// reste lisible par lui), aucun emplacement n'a gardé ses octets d'origine.
func TestDetruireEcraseAvantSuppression(t *testing.T) {
	dir := t.TempDir()
	c := nouvelleConv(t, dir, idConv)
	ajouter(t, c, 70) // deux paliers de 64
	f, err := os.Open(filepath.Join(dir, idConv))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	avant, err := io.ReadAll(f)
	if err != nil || len(avant) < 70*TailleEmplacement {
		t.Fatal(err, len(avant))
	}
	if err := c.Detruire(); err != nil {
		t.Fatal(err)
	}
	apres := make([]byte, len(avant))
	if _, err := f.ReadAt(apres, 0); err != nil {
		t.Fatal(err)
	}
	for e := range 70 {
		o := e * TailleEmplacement
		if bytes.Equal(avant[o:o+64], apres[o:o+64]) {
			t.Fatal("emplacement non écrasé avant la suppression :", e)
		}
	}
}

// Libres : emplacements rendus et réutilisables.
func (c *Conversation) Libres() int {
	c.mu.RLock()
	defer c.mu.RUnlock()
	k := 0
	for e := range c.n {
		if c.estLibre(e) {
			k++
		}
	}
	return k
}
