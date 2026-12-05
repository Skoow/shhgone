package paiement

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// Décision du propriétaire du 6 décembre (campagne d'essais, n° 35 ; ADMIN-7) : avec un fichier
// de suspension, la suspension des ventes est écrite sur disque (0600) et survit au redémarrage
// (un nouveau Service sur le même fichier la lit) ; rétablie, le fichier disparaît. Un fichier
// illisible suspend (échec fermé).
func TestSuspensionSurDisque(t *testing.T) {
	b := nouveauBanc(t)
	f := filepath.Join(t.TempDir(), "ventes-suspendues")
	nouveau := func() *Service {
		s, err := NewService(Config{DB: b.db, Now: func() time.Time { return b.now }, Origine: "https://shhgone.test",
			Prestataires: []Prestataire{b.f}, FichierSuspension: f})
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	s := nouveau()
	if s.Suspendue() {
		t.Fatal("suspendue sans fichier")
	}
	if err := s.Suspendre(true); err != nil {
		t.Fatal(err)
	}
	if fi, err := os.Stat(f); err != nil || fi.Mode().Perm() != 0o600 {
		t.Fatal("fichier :", err)
	}
	s = nouveau() // redémarrage
	if !s.Suspendue() {
		t.Fatal("suspension perdue au redémarrage")
	}
	if _, err := s.Commander(context.Background(), passN(1), plusMois, true); !errors.Is(err, ErrSuspendu) {
		t.Fatal("commande après redémarrage :", err)
	}
	if a, _ := s.Agregats(); !a.Suspendu {
		t.Fatal("agrégats")
	}
	if err := s.Suspendre(false); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(f); !os.IsNotExist(err) {
		t.Fatal("fichier gardé :", err)
	}
	if err := s.Suspendre(false); err != nil { // idempotent
		t.Fatal(err)
	}
	if nouveau().Suspendue() {
		t.Fatal("rétablie puis suspendue au redémarrage")
	}
	// Échec fermé : un chemin qui ne peut pas être lu (dossier parent remplacé par un fichier).
	bloque := filepath.Join(f+".x", "ventes-suspendues")
	os.WriteFile(f+".x", nil, 0o600)
	if !FichierSuspenduPresent(bloque) {
		t.Fatal("chemin illisible : ventes ouvertes")
	}
}
