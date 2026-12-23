package salon

import "testing"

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
