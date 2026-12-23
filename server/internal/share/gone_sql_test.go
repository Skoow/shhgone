package share

// Retire, Watch et grantIfLive lisaient la base en
// tenant gone.mu, que prend chaque lecture de segment ; une base lente (verrouillée par
// « shhdrop admin », busy_timeout de 5 s, vidage du WAL) suspendait alors tous les
// téléchargements. La base n'a qu'une connexion (store.Open) : une transaction ouverte ici la
// retient, et chaque appel attend sa requête SQL. gone.mu doit rester libre pendant ce temps.

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

func TestAucunSQLSousGoneMu(t *testing.T) {
	cas := map[string]func(s *Service, id string){
		"retire":      func(s *Service, id string) { s.retire(id, true, s.now()) },
		"Watch":       func(s *Service, id string) { s.Watch(id, 1) },
		"grantIfLive": func(s *Service, id string) { s.grantIfLive(id, 1, s.now()+3600, [32]byte{}) },
		"OpenSegment": func(s *Service, id string) {
			if g, err := s.OpenSegmentCtx(context.Background(), id, 0, 1); err == nil {
				g.Close()
			}
		},
	}
	for nom, f := range cas {
		t.Run(nom, func(t *testing.T) {
			s, _ := newSvc(t)
			k := newKeys()
			id := ready(t, s, k, 1, 24, MaxOpens)
			if _, err := s.UnlockGrant(id, k.acces, k.preuve, ""); err != nil {
				t.Fatal(err)
			}
			tx, err := s.DB.Begin() // la seule connexion : toute requête attend
			if err != nil {
				t.Fatal(err)
			}
			done := make(chan struct{})
			go func() { f(s, id); close(done) }()
			time.Sleep(100 * time.Millisecond)
			select {
			case <-done:
				t.Fatal("témoin : l'appel n'a pas attendu la base")
			default:
			}
			libre := s.gone.mu.TryLock()
			if libre {
				s.gone.mu.Unlock()
			}
			tx.Rollback()
			select {
			case <-done:
			case <-time.After(5 * time.Second):
				t.Fatal("appel non terminé")
			}
			if !libre {
				t.Fatalf("%s : gone.mu tenu pendant une requête SQL", nom)
			}
		})
	}
}

// Un retour avec un octroi (reopen) range son nombre de retours : cette écriture attend un autre
// programme qui tient la base (« shhdrop admin », busy_timeout de 5 s) ; gone.mu reste libre.
func TestRetourRangeHorsDeGoneMu(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 24, MaxOpens)
	o, err := s.UnlockGrant(id, k.acces, k.preuve, "")
	if err != nil {
		t.Fatal(err)
	}
	autre, err := store.Open(filepath.Join(filepath.Dir(s.FrozenFile), "shares.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer autre.Close()
	tx, err := autre.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`UPDATE shares SET bucket=bucket WHERE id=?`, id); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() {
		_, err := s.UnlockGrant(id, k.acces, k.preuve, o.Grant)
		done <- err
	}()
	time.Sleep(200 * time.Millisecond)
	select {
	case err := <-done:
		t.Fatal("témoin : le retour n'a pas attendu la base", err)
	default:
	}
	libre := s.gone.mu.TryLock()
	if libre {
		s.gone.mu.Unlock()
	}
	tx.Rollback()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if !libre {
		t.Fatal("gone.mu tenu pendant le rangement du retour")
	}
}
