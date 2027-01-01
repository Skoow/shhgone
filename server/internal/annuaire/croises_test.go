package annuaire

import (
	"crypto/rand"
	"testing"
	"time"
)

// Minuit passé, avant la purge du jour : une identité échue n'est plus trouvée, donc plus suggérée.
func TestCroisesEchueSuggeree(t *testing.T) {
	b := nouveauBanc(t)
	b.creer(t, "velo", 7, b.jetonIdentite(t, "compte"))
	b.clk.Add(8 * 24 * time.Hour)
	var id [16]byte
	rand.Read(id[:])
	b.a.fenetres.ouvertes[id] = &fenetre{fin: b.clk.Now().Add(FenetreRecherche)}
	s, err := b.a.Suggerer("velo", id)
	if err != nil {
		t.Fatal(err)
	}
	if trouve := b.trouve(t, "velo"); len(s) != 0 && !trouve {
		t.Fatal("suggérée mais introuvable :", s)
	}
}
