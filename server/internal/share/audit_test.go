package share

// Test offensif des partages, écrit en assertion : il échouait avant la correction.

import (
	"errors"
	"sync"
	"testing"
)

// Un premier déverrouillage concurrent d'une destruction recréait, après le retrait,
// un octroi et un budget de lecture pour un partage effacé (et rendait 200 avec un jeton).
// Sous gone.mu, UnlockGrant refuse un partage mort ou en retrait et relit la ligne avant
// grantLocked : rien ne reste en mémoire. L'ordre fautif est joué à coup sûr d'abord (l'octroi
// demandé après la destruction), puis au hasard.
func TestAuditUnlockVsDestroyLeak(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 24, MaxOpens)
	if err := s.DestroyManaged(k.gestion); err != nil {
		t.Fatal(err)
	}
	if err := s.grantIfLive(id, 1, s.now()+3600, [32]byte{1}); !errors.Is(err, ErrNotFound) || s.GrantCount() != 0 {
		t.Fatal("octroi donné après la destruction :", err, s.GrantCount())
	}
	for manche := range 50 {
		s, _ := newSvc(t)
		k := newKeys()
		id := ready(t, s, k, 1, 24, MaxOpens)
		var wg sync.WaitGroup
		for range 4 {
			wg.Add(1)
			go func() { defer wg.Done(); s.UnlockGrant(id, k.acces, k.preuve, "") }()
		}
		wg.Add(1)
		go func() { defer wg.Done(); s.DestroyManaged(k.gestion) }()
		wg.Wait()
		s.DestroyManaged(k.gestion)
		var un int
		if s.DB.QueryRow(`SELECT 1 FROM shares WHERE id=?`, id).Scan(&un) == nil {
			t.Fatal("partage encore présent après la destruction")
		}
		if s.GrantCount() > 0 || s.BudgetCount() > 0 {
			t.Fatalf("manche %d : octrois %d, budgets %d pour un partage disparu", manche, s.GrantCount(), s.BudgetCount())
		}
	}
}
