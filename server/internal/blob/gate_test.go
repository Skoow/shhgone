package blob

import (
	"bytes"
	"io"
	"path/filepath"
	"sync"
	"testing"
	"testing/synctest"
)

// Au plus n appels système de fichiers à la fois, quel que soit le
// nombre de transferts (écritures, lectures en flux, réservations, suppressions).
func TestGateBorneLesAppels(t *testing.T) {
	g := NewGate(3)
	s := &Store{Dir: filepath.Join(t.TempDir(), "b"), Gate: g}
	const n = 40
	ids := make([]string, n)
	for i := range ids {
		ids[i] = string(bytes.Repeat([]byte{byte('A' + i%26)}, 21)) + string(rune('a'+i/26))
		if err := s.Reserve(ids[i], 1<<20); err != nil {
			t.Fatal(err)
		}
	}
	var wg sync.WaitGroup
	for _, id := range ids {
		wg.Go(func() {
			if err := s.WriteAtSync(id, 0, bytes.Repeat([]byte{1}, 1<<20)); err != nil {
				t.Error(err)
			}
			sec, err := s.Open(id, 0, 1<<20)
			if err != nil {
				t.Error(err)
				return
			}
			io.Copy(io.Discard, io.LimitReader(sec, 1<<20))
			sec.Close()
			if err := s.Delete(id); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if p := g.Peak(); p < 1 || p > 3 {
		t.Fatal("appels simultanés :", p)
	}
	if len(g.c) != 0 || g.used.Load() != 0 {
		t.Fatal("places non rendues")
	}
}

// Chaque appel disque attend une place : borne prise, aucun n'avance.
func TestGateChaqueAppelAttend(t *testing.T) {
	const autre = "BBBBBBBBBBBBBBBBBBBBBB"
	for _, c := range []struct {
		nom string
		f   func(*Store, *Section) error
	}{
		{"Reserve", func(s *Store, _ *Section) error { return s.Reserve(autre, 10) }},
		{"WriteAtSync", func(s *Store, _ *Section) error { return s.WriteAtSync(id1, 0, []byte("a")) }},
		{"Open", func(s *Store, _ *Section) error { return fermer(s.Open(id1, 0, 1)) }},
		{"lecture", func(_ *Store, l *Section) error { _, err := l.ReadAt(make([]byte, 1), 0); return err }},
		{"Delete", func(s *Store, _ *Section) error { return s.Delete(id1) }},
		{"Resync", func(s *Store, _ *Section) error { return s.Resync() }},
		{"ScrubTimes", func(s *Store, _ *Section) error { return s.ScrubTimes() }},
	} {
		t.Run(c.nom, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				s := &Store{Dir: filepath.Join(t.TempDir(), "b"), Gate: NewGate(1)}
				if err := s.Reserve(id1, 10); err != nil {
					t.Fatal(err)
				}
				l, err := s.Open(id1, 0, 10)
				if err != nil {
					t.Fatal(err)
				}
				defer l.Close()
				s.Gate.c <- struct{}{}
				var fini bool
				go func() {
					if err := c.f(s, l); err != nil {
						t.Error(err)
					}
					fini = true
				}()
				synctest.Wait()
				if fini {
					t.Error("sans attendre de place")
				}
				<-s.Gate.c
				synctest.Wait()
				if !fini {
					t.Error("bloqué une fois la place rendue")
				}
			})
		})
	}
}

func fermer(c io.Closer, err error) error {
	if err != nil {
		return err
	}
	return c.Close()
}
