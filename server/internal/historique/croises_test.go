package historique

import (
	"testing"
	"time"
)

// Horloge en avance d'un jour au moment d'un relevé (NTP non encore réglé, redémarrage de la machine),
// puis corrigée : les relevés suivants doivent compter au jour réel.
func TestCroisesHorlogeCorrigee(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	vrai := b.now
	b.now = vrai.Add(48 * time.Hour)
	releve(t, h)
	b.now = vrai.Add(time.Hour)
	releve(t, h) // premier relevé après la correction
	b.now = vrai.Add(2 * time.Hour)
	b.lu.PartagesCrees = 9
	releve(t, h)
	var n int
	if err := h.db.QueryRow(`SELECT count(*) FROM jours WHERE jour > ? AND partages_crees > 0`, jourUnix(b.now)).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 0 {
		t.Fatal("9 partages comptés dans un jour futur")
	}
}

// Horloge en avance de 2 ans le temps d'un relevé : l'historique ne doit pas disparaître.
func TestCroisesSautEffaceTout(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	b.lu.PartagesCrees = 9
	releve(t, h)
	vrai := b.now
	b.now = vrai.AddDate(2, 0, 0)
	releve(t, h)
	b.now = vrai.Add(time.Hour)
	releve(t, h)
	var n int
	if err := h.db.QueryRow(`SELECT count(*) FROM jours WHERE partages_crees = 9`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n == 0 {
		t.Fatal("historique effacé par un saut d'horloge")
	}
}
