package share

import (
	"bytes"
	"errors"
	"fmt"
	"reflect"
	"testing"

	"github.com/skoow/shhdrop/server/internal/blob"
)

// hookSync remplace syncBlob le temps du test.
func hookSync(t *testing.T, f func(b *blob.Store, id string) error) {
	t.Helper()
	orig := syncBlob
	syncBlob = f
	t.Cleanup(func() { syncBlob = orig })
}

func stateOf(t *testing.T, s *Service, id string) string {
	t.Helper()
	var st string
	if err := s.DB.QueryRow(`SELECT state FROM shares WHERE id=?`, id).Scan(&st); err != nil {
		t.Fatal(err)
	}
	return st
}

// Le fichier est forcé sur le disque (fdatasync) avant que le partage passe en
// « ready » ; plus rien n'y est écrit après la dernière synchronisation (la fin d'un palier plus
// petit est coupée ensuite). Sans cela, une panne
// de courant juste après la finalisation laisserait un partage « ready » au contenu perdu.
func TestFinalizeSyncsBeforeReady(t *testing.T) {
	for name, tc := range map[string]struct {
		bucket  int // palier final
		prepare func(t *testing.T, s *Service) (string, FinalizeReq)
	}{
		"brouillon, segments 1 à 5 manquants": {400, func(t *testing.T, s *Service) (string, FinalizeReq) {
			id := upload400(t, s, newKeys(), 1, 2, 3, 4, 5)
			return id, fin(id)
		}},
		"brouillon ramené à un palier plus petit": {80, func(t *testing.T, s *Service) (string, FinalizeReq) {
			id, _, err := s.createAny(newKeys().req(160, 1, 1))
			if err != nil {
				t.Fatal(err)
			}
			if err := s.PutSegment(id, 0, segBody(160, 0, 1)); err != nil {
				t.Fatal(err)
			}
			return id, draftFin(id, 80)
		}},
	} {
		t.Run(name, func(t *testing.T) {
			s, _ := newSvc(t)
			id, r := tc.prepare(t, s)
			var last []byte
			calls := 0
			hookSync(t, func(b *blob.Store, got string) error {
				calls++
				if got != id {
					t.Errorf("synchronisation de %q", got)
				}
				if st := stateOf(t, s, id); st != "uploading" {
					t.Errorf("synchronisation après le passage à %q", st)
				}
				last = fileBytes(t, s, id)
				return b.Sync(got)
			})
			if _, err := s.Finalize(id, r); err != nil {
				t.Fatal(err)
			}
			if calls == 0 {
				t.Fatal("fichier jamais synchronisé avant « ready »")
			}
			if stateOf(t, s, id) != "ready" || !bytes.HasPrefix(last, fileBytes(t, s, id)) || len(fileBytes(t, s, id)) != int(totalSize(tc.bucket)) {
				t.Fatal("fichier modifié après la dernière synchronisation")
			}
		})
	}
}

// Une synchronisation qui échoue (disque en erreur), la première ou celle de l'en-tête et du
// manifeste, empêche la finalisation : l'envoi reste « uploading », et un nouvel essai aboutit.
func TestFinalizeAbortsWhenSyncFails(t *testing.T) {
	boom := errors.New("disque en erreur")
	for _, bucket := range []int{160, 80} { // palier réservé, puis palier plus petit
		for echec := 1; echec <= 2; echec++ {
			t.Run(fmt.Sprintf("palier %d, synchronisation %d", bucket, echec), func(t *testing.T) {
				s, _ := newSvc(t)
				id, segs, err := s.createAny(newKeys().req(160, 1, 1))
				if err != nil {
					t.Fatal(err)
				}
				for n := range segs {
					if err := s.PutSegment(id, n, segBody(160, n, 1)); err != nil {
						t.Fatal(err)
					}
				}
				r := draftFin(id, bucket)
				appels := 0
				hookSync(t, func(b *blob.Store, id string) error {
					if appels++; appels == echec {
						return boom
					}
					return b.Sync(id)
				})
				if _, err := s.Finalize(id, r); !errors.Is(err, boom) {
					t.Fatal("finalisation malgré l'échec de la synchronisation :", err)
				}
				if st := stateOf(t, s, id); st != "uploading" {
					t.Fatal("état", st)
				}
				if _, err := s.Finalize(id, r); err != nil {
					t.Fatal(err)
				}
				if st := stateOf(t, s, id); st != "ready" {
					t.Fatal("état", st)
				}
			})
		}
	}
}

// Un segment est sur le disque (fdatasync) avant d'être compté reçu : une coupure de courant ne
// laisse jamais un segment annoncé et absent.
func TestSegmentSynchroniseAvantLeMasque(t *testing.T) {
	if reflect.ValueOf(writeSegment).Pointer() != reflect.ValueOf((*blob.Store).WriteAtSync).Pointer() {
		t.Fatal("segments écrits sans synchronisation")
	}
	s, _ := newSvc(t)
	id, _, err := s.createAny(newKeys().req(16, 1, 1))
	if err != nil {
		t.Fatal(err)
	}
	masque := func() (m []byte) {
		if err := s.DB.QueryRow(`SELECT segments_mask FROM shares WHERE id=?`, id).Scan(&m); err != nil {
			t.Error(err)
		}
		return m
	}
	orig, ecrits := writeSegment, 0
	t.Cleanup(func() { writeSegment = orig })
	writeSegment = func(b *blob.Store, id string, off int64, p []byte) error {
		ecrits++
		err := orig(b, id, off, p)
		if m := masque(); m[0] != 0 {
			t.Errorf("segment compté avant la fin de son écriture : %x", m)
		}
		return err
	}
	if err := s.PutSegment(id, 0, segBody(16, 0, 1)); err != nil {
		t.Fatal(err)
	}
	if ecrits != 1 || masque()[0] != 1 {
		t.Fatal(ecrits, masque())
	}
}
