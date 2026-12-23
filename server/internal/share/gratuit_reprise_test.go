package share

import (
	"errors"
	"testing"
	"time"
)

// ROBUSTESSE-9 (campagne d'essais du 6 décembre) : après un redémarrage (nouveau Service sur la
// même base), les partages finalisés qui pourraient être gratuits sont comptés dans la part
// gratuite (par excès) : un nouvel envoi gratuit au-delà de la part reste refusé. Un partage
// dont l'échéance dépasse la plus longue durée gratuite (payant forcément) n'est pas compté.
func TestPartGratuiteApresRedemarrage(t *testing.T) {
	s, c := newSvc(t)
	s.GratuitPart = 50
	s.StorageMax = 4*totalSize(160) - 1 // part de 50 % : 2 × palier 160 moins un octet
	ready(t, s, newKeys(), 160, 1, 1)   // gratuit, 1 h
	ready(t, s, newKeys(), 16, 24, 1)   // gratuit, 24 h
	k := newKeys()
	if _, _, err := s.Unlock(ready(t, s, k, 80, 24, 1), k.acces, k.preuve); err != nil { // toutes les ouvertures prises
		t.Fatal(err)
	}
	// Payant de 7 jours, écrit tel quel : seule son échéance compte ici.
	pro := newKeys().req(80, 168, 1)
	pro.Tier = Pro
	id, _, err := s.createAny(pro)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.DB.Exec(`UPDATE shares SET state='ready', max_opens=1, salt=x'00', kdf_ops=1, kdf_mem=1, proof_v=x'00',
		envelope=zeroblob(60), expires_at=? WHERE id=?`, c.Now().Unix()+7*24*3600, id); err != nil {
		t.Fatal(err)
	}

	s2, err := NewService(Config{DB: s.DB, Blobs: s.Blobs, Now: s.Now, StorageMax: s.StorageMax, FrozenFile: s.FrozenFile, GratuitPart: 50})
	if err != nil {
		t.Fatal(err)
	}
	if got := s2.GratuitUtilise(); got != totalSize(160)+totalSize(16)+totalSize(80) {
		t.Fatal("place gratuite reprise :", got)
	}
	if _, _, err := s2.createAny(newKeys().req(160, 1, 1)); !errors.Is(err, ErrGratuitSature) {
		t.Fatal("part gratuite rouverte par le redémarrage :", err)
	}
	// Oubliée après l'échéance et la purge.
	c.Add(time.Hour + time.Duration(purgeWindow+900)*time.Second)
	if got := s2.GratuitUtilise(); got != totalSize(16)+totalSize(80) {
		t.Fatal("partages de 24 h, après l'échéance du premier :", got)
	}
	c.Add(23 * time.Hour)
	if got := s2.GratuitUtilise(); got != 0 {
		t.Fatal("place gardée après l'échéance :", got)
	}
}

// « admin destroy » et « wipe » effacent hors de ce processus : le balayage rend leur place gratuite.
func TestPlaceGratuiteRendueApresAdmin(t *testing.T) {
	s, _ := newSvc(t)
	garde, efface := ready(t, s, newKeys(), 16, 1, 1), ready(t, s, newKeys(), 80, 1, 1)
	if _, err := s.DB.Exec(`DELETE FROM shares WHERE id=?`, efface); err != nil {
		t.Fatal(err)
	}
	if err := s.Blobs.Delete(efface); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Sweep(); err != nil {
		t.Fatal(err)
	}
	if got := s.GratuitUtilise(); got != totalSize(16) || rowCount(t, s, garde) != 1 {
		t.Fatal("place gratuite après le balayage :", got, totalSize(16))
	}
}
