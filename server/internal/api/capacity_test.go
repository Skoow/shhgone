package api

import "testing"

// Capacité réglée (config.Capacity, SHH_*) : appliquée aux places du serveur ; valeur nulle :
// valeurs par défaut.
func TestCapaciteAppliquee(t *testing.T) {
	places := func(c Capacity) [3]int {
		s := newServerCap(nil, nil, nil, false, nil, c)
		return [3]int{s.xfer.ul.Total(), s.xfer.dl.Total(), s.connexionsAnonymes.Total()}
	}
	if x := places(Capacity{Uploads: 300, Downloads: 1000, Telephones: 80}); x != [3]int{300, 1000, 80} {
		t.Fatal(x)
	}
	if x := places(Capacity{}); x != [3]int{ulTotal, dlTotal, telephonesTotal} {
		t.Fatal("valeurs par défaut", x)
	}
}
