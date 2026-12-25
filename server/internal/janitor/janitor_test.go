package janitor

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/share"
	"github.com/skoow/shhdrop/server/internal/store"
)

type clock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *clock) Now() time.Time      { c.mu.Lock(); defer c.mu.Unlock(); return c.t }
func (c *clock) Add(d time.Duration) { c.mu.Lock(); c.t = c.t.Add(d); c.mu.Unlock() }

func newSvc(t *testing.T) (*share.Service, *clock) {
	t.Helper()
	dir := t.TempDir()
	db, err := store.Open(filepath.Join(dir, "shares.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	c := &clock{t: time.Date(2026, 11, 4, 10, 2, 0, 0, time.UTC)}
	s, err := share.NewService(share.Config{DB: db, Blobs: &blob.Store{Dir: filepath.Join(dir, "blobs")}, Now: c.Now,
		StorageMax: 1 << 40, FrozenFile: filepath.Join(dir, "frozen")})
	if err != nil {
		t.Fatal(err)
	}
	return s, c
}

func rnd(n int) []byte    { b := make([]byte, n); rand.Read(b); return b }
func sum(b []byte) []byte { h := sha256.Sum256(b); return h[:] }

func create(t *testing.T, s *share.Service) (string, int) {
	t.Helper()
	id, segs, err := s.Create(share.CreateReq{ID: base64.RawURLEncoding.EncodeToString(rnd(16)), Bucket: 1,
		AccessV: sum(rnd(8)), ManageV: sum(rnd(8))})
	if err != nil {
		t.Fatal(err)
	}
	return id, segs
}

func ready(t *testing.T, s *share.Service) string {
	t.Helper()
	id, segs := create(t, s)
	for n := 0; n < segs; n++ {
		if err := s.PutSegment(id, n, bytes.Repeat([]byte{1}, share.SegmentSize(1, n))); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Finalize(id, share.FinalizeReq{TTLHours: 1, MaxOpens: 1, KdfOps: 3, KdfMem: 67108864,
		Salt: rnd(16), ProofV: sum(rnd(8)), Envelope: rnd(share.EnvelopeLen),
		Bucket: 1, Header: rnd(share.Header), Tail: rnd(share.ChunkCT)}); err != nil {
		t.Fatal(err)
	}
	return id
}

func rows(t *testing.T, s *share.Service, id string) int {
	t.Helper()
	var n int
	if err := s.DB.QueryRow("SELECT count(*) FROM shares WHERE id=?", id).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func fileExists(s *share.Service, id string) bool {
	_, err := os.Stat(filepath.Join(s.Blobs.Dir, id))
	return !errors.Is(err, os.ErrNotExist)
}

func TestSweepExpired(t *testing.T) {
	s, c := newSvc(t)
	id := ready(t, s)
	var e int64
	s.DB.QueryRow("SELECT expires_at FROM shares WHERE id=?", id).Scan(&e)
	exp := time.Unix(e, 0)
	c.Add(exp.Sub(c.Now()) - time.Second)
	if n, err := s.Sweep(); err != nil || n != 0 {
		t.Fatal("trop tôt", n, err)
	}
	c.Add(2 * time.Second)
	if n, err := s.Sweep(); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	if rows(t, s, id) != 0 || fileExists(s, id) {
		t.Fatal("partage expiré encore présent")
	}
}

func TestSweepUnfinishedUpload(t *testing.T) {
	s, c := newSvc(t)
	id, _ := create(t, s) // 10:02 : upload_deadline = 16:15
	// Un segment toutes les 10 min : l'envoi n'est ni « vide » ni bloqué, il vit jusqu'à l'échéance.
	for i := 0; i < 37; i++ { // 10:02 … 16:02
		if err := s.PutSegment(id, 0, bytes.Repeat([]byte{1}, share.SegmentSize(1, 0))); err != nil {
			t.Fatal(err)
		}
		if i < 36 {
			c.Add(10 * time.Minute)
		}
	}
	c.Add(12 * time.Minute) // 16:14
	s.Sweep()
	if rows(t, s, id) != 1 {
		t.Fatal("effacé avant upload_deadline")
	}
	c.Add(time.Minute) // 16:15
	if n, err := s.Sweep(); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	if rows(t, s, id) != 0 || fileExists(s, id) {
		t.Fatal("envoi abandonné encore présent")
	}
}

func TestReconcile(t *testing.T) {
	s, _ := newSvc(t)
	keep := ready(t, s)
	noFile, _ := create(t, s) // ligne dont on supprime le fichier
	if err := s.Blobs.Delete(noFile); err != nil {
		t.Fatal(err)
	}
	orphan := "AAAAAAAAAAAAAAAAAAAAAA"
	if err := s.Blobs.Reserve(orphan, 100); err != nil {
		t.Fatal(err)
	}
	foreign := filepath.Join(s.Blobs.Dir, "notes.txt")
	os.WriteFile(foreign, []byte("x"), 0o600)

	if err := Reconcile(s); err != nil {
		t.Fatal(err)
	}
	if fileExists(s, orphan) {
		t.Fatal("fichier orphelin conservé")
	}
	if rows(t, s, noFile) != 0 {
		t.Fatal("ligne orpheline conservée")
	}
	if rows(t, s, keep) != 1 || !fileExists(s, keep) {
		t.Fatal("partage valide touché")
	}
	if _, err := os.Stat(foreign); err != nil {
		t.Fatal("fichier étranger touché")
	}
}

func TestRun(t *testing.T) {
	s, c := newSvc(t)
	id, _ := create(t, s)
	c.Add(2 * time.Hour)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { Run(ctx, s, 10*time.Millisecond); close(done) }()
	deadline := time.Now().Add(5 * time.Second)
	for rows(t, s, id) != 0 {
		if time.Now().After(deadline) {
			t.Fatal("Run n'a rien nettoyé")
		}
		time.Sleep(10 * time.Millisecond)
	}
	cancel()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("Run ne s'arrête pas")
	}
}

// La place utilisée est comptée en mémoire (blob.Store.UsedBytes) ; le
// balayage la recale sur le disque, pour voir la place rendue par la commande
// d'administration, qui supprime les fichiers depuis un autre processus.
func TestRunResyncsUsedBytes(t *testing.T) {
	s, _ := newSvc(t)
	id := ready(t, s)
	before, err := s.Blobs.UsedBytes()
	if err != nil || before == 0 {
		t.Fatal(before, err)
	}
	if err := os.Remove(filepath.Join(s.Blobs.Dir, id)); err != nil { // autre processus
		t.Fatal(err)
	}
	if n, _ := s.Blobs.UsedBytes(); n != before {
		t.Fatal("compteur changé sans balayage", n)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { Run(ctx, s, 10*time.Millisecond); close(done) }()
	deadline := time.Now().Add(2 * time.Second)
	for {
		if n, _ := s.Blobs.UsedBytes(); n == 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("Run n'a pas recalé la place utilisée")
		}
		time.Sleep(10 * time.Millisecond)
	}
	cancel()
	<-done
}

// D42-31 : Watch range les octets lus chaque seconde et une dernière fois à l'arrêt (aucune
// lecture perdue par un arrêt propre).
func TestWatchRangeLesLectures(t *testing.T) {
	s, _ := newSvc(t)
	ka, kp := rnd(32), rnd(32)
	id, segs, err := s.Create(share.CreateReq{ID: base64.RawURLEncoding.EncodeToString(rnd(16)), Bucket: 1,
		AccessV: sum(ka), ManageV: sum(rnd(8))})
	if err != nil {
		t.Fatal(err)
	}
	for n := 0; n < segs; n++ {
		if err := s.PutSegment(id, n, bytes.Repeat([]byte{1}, share.SegmentSize(1, n))); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Finalize(id, share.FinalizeReq{TTLHours: 1, MaxOpens: 1, KdfOps: 3, KdfMem: 67108864,
		Salt: rnd(16), ProofV: sum(kp), Envelope: rnd(share.EnvelopeLen),
		Bucket: 1, Header: rnd(share.Header), Tail: rnd(share.ChunkCT)}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.UnlockGrantDe(id, ka, kp, "", ""); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { Watch(ctx, s, time.Hour); close(done) }() // aucun tour avant l'arrêt
	g, err := s.OpenSegmentCtx(t.Context(), id, 0, 1)
	if err != nil {
		t.Fatal(err)
	}
	g.Close()
	cancel()
	<-done
	var lus int64
	if err := s.DB.QueryRow(`SELECT lus FROM shares_ouvertures WHERE share_id=? AND n=1`, id).Scan(&lus); err != nil || lus != int64(share.SegmentSize(1, 0)) {
		t.Fatal("octets lus non rangés à l'arrêt :", lus, err)
	}
}

// Une panique dans un tour (ici, un service nil) ne fait plus
// tomber le processus ; la boucle continue et s'arrête avec son contexte.
func TestRunWatchRecuperentLesPaniques(t *testing.T) {
	for nom, boucle := range map[string]func(context.Context, *share.Service, time.Duration){"Run": Run, "Watch": Watch} {
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		e0 := Echecs()
		go func() { boucle(ctx, nil, time.Millisecond); close(done) }()
		// Au moins trois tours, chacun en panique : le premier n'arrête pas la boucle.
		for i := 0; i < 5000 && Echecs()-e0 < 3; i++ {
			time.Sleep(time.Millisecond)
		}
		n := Echecs() - e0
		cancel()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			t.Fatal(nom, "non arrêtée")
		}
		if n < 3 {
			t.Fatal(nom, ": tours après une panique :", n)
		}
	}
	p0, e0 := Paniques(), Echecs()
	if err := protect(func() error { panic("x") }); err != errPanic {
		t.Fatal("panique non convertie :", err)
	}
	// Tableau de bord (D42-57) : une panique compte comme panique et comme tour raté ; une
	// erreur, comme tour raté ; un tour réussi, rien.
	protect(func() error { return errors.New("disque") })
	protect(func() error { return nil })
	if Paniques()-p0 != 1 || Echecs()-e0 != 2 {
		t.Fatalf("paniques +%d, échecs +%d", Paniques()-p0, Echecs()-e0)
	}
}

// sortieTest : stderr du janitor, lu par les tests (écrit depuis la boucle).
type sortieTest struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (s *sortieTest) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.Write(p)
}
func (s *sortieTest) String() string { s.mu.Lock(); defer s.mu.Unlock(); return s.b.String() }

// Revue finale : Run n'écrit sa ligne d'erreur qu'une fois par série d'échecs (comme Watch),
// pas à chaque passage : des dizaines de tours en échec, une seule ligne.
func TestRunUneLigneParSerieDErreurs(t *testing.T) {
	s := &sortieTest{}
	old := sortie
	sortie = s
	t.Cleanup(func() { sortie = old })
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { Run(ctx, nil, time.Millisecond); close(done) }() // service nil : chaque tour échoue
	time.Sleep(50 * time.Millisecond)
	cancel()
	<-done
	if got := s.String(); got != "janitor: erreur de nettoyage\n" {
		t.Fatalf("sortie %q", got)
	}
}

// Passe quotidienne du compte : au démarrage, puis une fois par jour
// UTC (vérifié à chaque période) ; une erreur ou une panique n'arrête pas la boucle.
type effaceur struct {
	mu    sync.Mutex
	jours []time.Time
	err   error
}

func (f *effaceur) Effacer(now time.Time) (int, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.jours = append(f.jours, now)
	if f.err != nil {
		e := f.err
		f.err = nil
		panic(e)
	}
	return 0, nil
}

func (f *effaceur) n() int { f.mu.Lock(); defer f.mu.Unlock(); return len(f.jours) }

func TestComptesQuotidien(t *testing.T) {
	c := &clock{t: time.Date(2026, 11, 14, 23, 59, 0, 0, time.UTC)}
	f := &effaceur{err: errors.New("x")}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { Comptes(ctx, f, c.Now, time.Millisecond); close(done) }()
	attendre := func(n int) {
		t.Helper()
		for i := 0; i < 2000 && f.n() < n; i++ {
			time.Sleep(time.Millisecond)
		}
		if f.n() != n {
			t.Fatalf("%d passes, attendu %d", f.n(), n)
		}
	}
	// Au démarrage : la passe paniquée est réessayée au tour suivant, le même jour.
	attendre(2)
	time.Sleep(20 * time.Millisecond)
	attendre(2) // une seule passe réussie par jour
	c.Add(2 * time.Minute)
	attendre(3)
	time.Sleep(20 * time.Millisecond)
	cancel()
	<-done
	if f.n() != 3 {
		t.Fatal(f.n())
	}
}

// purgeur : faux service des boîtes ; panique au premier appel si err.
type purgeur struct{ effaceur }

func (p *purgeur) Purger(now time.Time) error { _, err := p.Effacer(now); return err }

// Boîtes : purge au démarrage puis au premier tour de chaque jour UTC ; une panique est
// réessayée au tour suivant.
func TestBoitesAuDemarrageEtChaqueJour(t *testing.T) {
	c := &clock{t: time.Date(2026, 12, 15, 23, 59, 0, 0, time.UTC)}
	p := &purgeur{effaceur{err: errors.New("x")}}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { Boites(ctx, p, c.Now, time.Millisecond); close(done) }()
	attendre := func(n int) {
		t.Helper()
		for i := 0; i < 2000 && p.n() < n; i++ {
			time.Sleep(time.Millisecond)
		}
		if p.n() != n {
			t.Fatalf("%d passes, attendu %d", p.n(), n)
		}
	}
	attendre(2)
	time.Sleep(20 * time.Millisecond)
	attendre(2)
	c.Add(2 * time.Minute)
	attendre(3)
	cancel()
	<-done
	if p.n() != 3 {
		t.Fatal(p.n())
	}
}

// Fichiers de la messagerie : une passe par période, une ligne par série d'erreurs ou de paniques.
func TestFichiersAChaquePeriode(t *testing.T) {
	s := &sortieTest{}
	old := sortie
	sortie = s
	t.Cleanup(func() { sortie = old })
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	n := 0
	go func() {
		Fichiers(ctx, func() error {
			n++
			switch n {
			case 1, 5:
				return errors.New("x")
			case 2:
				panic("y")
			case 6:
				cancel()
			}
			return nil
		}, time.Millisecond)
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("jamais fini")
	}
	if got := s.String(); got != strings.Repeat("janitor: erreur d'effacement des fichiers\n", 2) {
		t.Fatalf("sortie %q", got)
	}
}
