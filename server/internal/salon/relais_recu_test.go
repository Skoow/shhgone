package salon

import (
	"testing"
	"time"
)

// Recu : au moins la moitié des participants (signalements + sièges encore occupés), ou une
// catégorie grave dès le premier signalement (décisions du propriétaire du 14 et du 6 décembre).
func TestSalonSignaleRecu(t *testing.T) {
	cas := []struct {
		autres, grave, sieges int
		recu                  bool
	}{
		{0, 0, 2, false}, // aucun signalement
		{1, 0, 1, true},  // 1 sur 2
		{1, 0, 2, false}, // 1 sur 3
		{2, 0, 1, true},  // 2 sur 3
		{1, 0, 3, false}, // 1 sur 4
		{2, 0, 2, true},  // 2 sur 4
		{2, 0, 3, false}, // 2 sur 5
		{3, 0, 2, true},  // 3 sur 5
		{1, 0, 0, true},  // seul dans le salon
		{0, 1, 9, true},  // grave : dès le premier
	}
	for _, c := range cas {
		var sg SalonSignale
		sg.Categories[5] = c.autres
		sg.Categories[0] = c.grave
		sg.Sieges = c.sieges
		if got := sg.Recu(); got != c.recu {
			t.Errorf("%d autre(s), %d grave(s), %d siège(s) : %v, attendu %v", c.autres, c.grave, c.sieges, got, c.recu)
		}
	}
}

// Dossiers : un salon signalé qui prend la place d'un autre, fini entre deux lectures, change le
// compte ; une relecture, un autre signalement du même salon ou un signalement pas encore reçu non.
// Le même salon devenu grave compte ; un redémarrage aussi (jamais la valeur d'avant).
func TestDossiers(t *testing.T) {
	b := nouveauBanc(t, 10)
	lire := func() int64 { b.m.Signalements(); return b.m.Dossiers() }
	signaler := func(c cles, n int, cat uint8) {
		t.Helper()
		for range n {
			e := b.entrer(t, c, false)
			mb, err := b.m.Membre(e.Jeton[:])
			if err != nil {
				t.Fatal(err)
			}
			if _, err := b.m.QuitterSignaler(mb, cat); err != nil {
				t.Fatal(err)
			}
		}
	}
	d0 := lire()
	un, deux := b.creer(t, 10), b.creer(t, 10)
	b.entrer(t, un, true)
	b.entrer(t, deux, true)
	b.entrer(t, deux, false)
	signaler(un, 1, 6)
	if d := lire(); d != d0+1 {
		t.Fatal("premier salon :", d-d0)
	}
	signaler(un, 1, 6)
	signaler(deux, 1, 6) // 1 signalement pour 2 sièges occupés : pas encore reçu
	if d := lire(); d != d0+1 {
		t.Fatal("rien de nouveau :", d-d0)
	}
	if _, err := b.m.DetruireAdmin(un.acces); err != nil {
		t.Fatal(err)
	}
	signaler(deux, 1, 6)
	if d := lire(); d != d0+2 || len(b.m.Signalements()) != 1 {
		t.Fatal("salon remplacé :", d-d0)
	}
	signaler(deux, 1, 2)
	if d := lire(); d != d0+3 {
		t.Fatal("devenu grave :", d-d0)
	}
	b.h.t = b.h.t.Add(time.Minute)
	m, err := NewManager(b.cfg)
	if err != nil {
		t.Fatal(err)
	}
	if m.Dossiers() <= d0+3 {
		t.Fatal("redémarrage non détectable")
	}
}
