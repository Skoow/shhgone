package share

import "testing"

// Tableau de bord d'administration : décompte des partages par état, un agrégat sans aucun
// identifiant (deux prêts, trois envois en cours, un en fin de lecture ; base vide : 0).
func TestCountByState(t *testing.T) {
	s, _ := newSvc(t)
	if got, err := s.CountByState(); err != nil || got.Uploading != 0 || got.Ready != 0 || got.Draining != 0 {
		t.Fatalf("base vide : %+v, %v", got, err)
	}
	ready(t, s, newKeys(), 1, 24, 1)
	ready(t, s, newKeys(), 1, 24, 1)
	k := newKeys()
	if _, _, err := s.Unlock(ready(t, s, k, 1, 24, 1), k.acces, k.preuve); err != nil {
		t.Fatal(err)
	}
	for range 3 {
		if _, _, err := s.createAny(newKeys().req(1, 24, 1)); err != nil {
			t.Fatal(err)
		}
	}
	got, err := s.CountByState()
	if err != nil {
		t.Fatal(err)
	}
	if got.Ready != 2 || got.Uploading != 3 || got.Draining != 1 {
		t.Fatalf("décompte : %+v, attendu 2 prêts, 3 envois en cours, 1 en fin de lecture", got)
	}
}
