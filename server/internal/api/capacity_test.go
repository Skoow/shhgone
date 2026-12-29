package api

import "testing"

// Capacité réglée (config.Capacity, SHH_*) : appliquée aux places du serveur ; valeur nulle :
// valeurs par défaut.
func TestCapaciteAppliquee(t *testing.T) {
	s := newServerCap(nil, nil, nil, nil, false, nil, Capacity{Uploads: 300, Downloads: 1000, Watches: 70, WebSockets: 9, Telephones: 80})
	if s.xfer.ul.Total() != 300 || s.xfer.dl.Total() != 1000 || s.watchSlots.Total() != 70 || s.wsSlots.Total() != 9 ||
		s.connexionsAnonymes.Total() != 80 {
		t.Fatal(s.xfer.ul.Total(), s.xfer.dl.Total(), s.watchSlots.Total(), s.wsSlots.Total())
	}
	s = newServer(nil, nil, nil, nil, false, nil)
	if s.xfer.ul.Total() != ulTotal || s.xfer.dl.Total() != dlTotal || s.watchSlots.Total() != watchTotal || s.wsSlots.Total() != wsTotal ||
		s.connexionsAnonymes.Total() != telephonesTotal {
		t.Fatal("valeurs par défaut")
	}
	// Surveillances de « Mes partages » : réserve à part, le quart de celle des destinataires
	// (au moins 1).
	if s.manageSlots.Total() != watchTotal/4 {
		t.Fatal(s.manageSlots.Total())
	}
	s = newServerCap(nil, nil, nil, nil, false, nil, Capacity{Watches: 70})
	if s.manageSlots.Total() != 17 || s.watchSlots.Total() != 70 {
		t.Fatal(s.manageSlots.Total(), s.watchSlots.Total())
	}
	if s = newServerCap(nil, nil, nil, nil, false, nil, Capacity{Watches: 3}); s.manageSlots.Total() != 1 {
		t.Fatal(s.manageSlots.Total())
	}
}
