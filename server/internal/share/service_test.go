package share

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/store"
)

// horloge simulée, sûre en parallèle
type clock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *clock) Now() time.Time      { c.mu.Lock(); defer c.mu.Unlock(); return c.t }
func (c *clock) Add(d time.Duration) { c.mu.Lock(); c.t = c.t.Add(d); c.mu.Unlock() }

type keys struct{ acces, preuve, gestion []byte }

func rnd(n int) []byte {
	b := make([]byte, n)
	rand.Read(b)
	return b
}

func sum(b []byte) []byte { h := sha256.Sum256(b); return h[:] }

func newKeys() keys { return keys{rnd(32), rnd(32), rnd(32)} }

// finOf : paramètres de finalisation de chaque envoi créé par req (durée, ouvertures,
// V_preuve), retrouvés par fin(id) au moment de Finalize.
var (
	finMu sync.Mutex
	finOf = map[string]FinalizeReq{}
)

// req : création v2 (id tiré ici, comme HKDF(K_lien) côté client) ; ttl et opens servent
// à la finalisation (fin).
func (k keys) req(bucket, ttl, opens int) CreateReq {
	id := base64.RawURLEncoding.EncodeToString(rnd(16))
	finMu.Lock()
	finOf[id] = FinalizeReq{TTLHours: ttl, MaxOpens: opens, KdfOps: 3, KdfMem: 67108864,
		Salt: rnd(16), ProofV: sum(k.preuve), Envelope: rnd(EnvelopeLen), Bucket: bucket,
		Header: bytes.Repeat([]byte{1}, Header), Tail: bytes.Repeat([]byte{byte(SegmentCount(bucket))}, ChunkCT)}
	finMu.Unlock()
	return CreateReq{ID: id, Bucket: bucket, AccessV: sum(k.acces), ManageV: sum(k.gestion)}
}

// fin : finalisation de l'envoi id (spec §41.14, seule finalisation depuis H-5), au palier
// réservé, en-tête et manifeste tels que ready et upload400 les envoient (segBody(b, n, n+1)) :
// un envoi complet garde ses octets ; tout morceau manquant est rempli d'aléa.
func fin(id string) FinalizeReq {
	finMu.Lock()
	defer finMu.Unlock()
	return finOf[id]
}

func newSvc(t testing.TB) (*Service, *clock) {
	t.Helper()
	dir := t.TempDir()
	db, err := store.Open(filepath.Join(dir, "shares.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	c := &clock{t: time.Date(2026, 11, 4, 10, 2, 0, 0, time.UTC)}
	s, err := NewService(Config{DB: db, Blobs: &blob.Store{Dir: filepath.Join(dir, "blobs")}, Now: c.Now,
		StorageMax: 1 << 40, FrozenFile: filepath.Join(dir, "frozen"),
		// Part gratuite (D42-104, gratuit.go) : tout le stockage, pour que les tests du plein
		// (StorageMax réduit) voient ErrFull ; la part elle-même est éprouvée par gratuit_test.go.
		GratuitPart: 100})
	if err != nil {
		t.Fatal(err)
	}
	return s, c
}

func segBody(bucket, n int, fill byte) []byte {
	return bytes.Repeat([]byte{fill}, SegmentSize(bucket, n))
}

// ready crée un partage complet (segments remplis de n+1) et le finalise.
func ready(t *testing.T, s *Service, k keys, bucket, ttl, opens int) string {
	t.Helper()
	id, segs, err := s.createAny(k.req(bucket, ttl, opens))
	if err != nil {
		t.Fatal(err)
	}
	for n := 0; n < segs; n++ {
		if err := s.PutSegment(id, n, segBody(bucket, n, byte(n+1))); err != nil {
			t.Fatal(n, err)
		}
	}
	if _, err := s.Finalize(id, fin(id)); err != nil {
		t.Fatal(err)
	}
	return id
}

func rowCount(t *testing.T, s *Service, id string) int {
	t.Helper()
	var n int
	if err := s.DB.QueryRow("SELECT count(*) FROM shares WHERE id=?", id).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func gone(t *testing.T, s *Service, id string) {
	t.Helper()
	if rowCount(t, s, id) != 0 {
		t.Fatal("ligne encore présente")
	}
	if _, err := os.Stat(filepath.Join(s.Blobs.Dir, id)); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("fichier encore présent", err)
	}
}

func TestSizing(t *testing.T) {
	if got := SegmentSize(1600, 0); got != 48+64*65552 {
		t.Fatal(got)
	}
	if got := SegmentSize(16, 0); got != 48+16*65552 {
		t.Fatal(got)
	}
	if SegmentCount(1600) != 25 || SegmentCount(1) != 1 || SegmentCount(80) != 2 {
		t.Fatal("SegmentCount")
	}
	if SegmentSize(80, 1) != 16*65552 {
		t.Fatal("dernier segment partiel", SegmentSize(80, 1))
	}
	// Spec §24, §29.3, §41.2 : paliers jusqu'à 32 769 morceaux (2 Gio de données + le morceau
	// du manifeste), 513 segments.
	want := []int{1, 16, 80, 160, 400, 800, 1600, 4000, 8000, 16385, 32769}
	if len(Buckets) != len(want) {
		t.Fatal("Buckets", Buckets)
	}
	for i := range want {
		if Buckets[i] != want[i] {
			t.Fatal("Buckets", Buckets)
		}
	}
	if SegmentCount(32769) != 513 || SegmentSize(32769, 511) != 64*65552 || SegmentSize(32769, 512) != 65552 ||
		totalSize(32769) != 2148073536 || ContentBytes(32769) != 2<<30 {
		t.Fatal("palier de 2 Gio", SegmentCount(32769), totalSize(32769))
	}
	if SegmentCount(16385) != 257 || SegmentCount(4000) != 63 || SegmentCount(8000) != 125 {
		t.Fatal("SegmentCount grands paliers")
	}
	if SegmentSize(16385, 255) != 64*65552 || SegmentSize(16385, 256) != 65552 || SegmentSize(4000, 62) != 32*65552 || SegmentSize(8000, 124) != 64*65552 {
		t.Fatal("SegmentSize grands paliers")
	}
	if totalSize(16385) != 48+16385*65552 || segOffset(16385, 256) != 48+256*64*65552 {
		t.Fatal("totalSize / segOffset 16385")
	}
	if ContentBytes(16385) != 1<<30 || ContentBytes(1) != 0 {
		t.Fatal("ContentBytes")
	}
	for _, b := range Buckets {
		var total int64
		for n := 0; n < SegmentCount(b); n++ {
			if segOffset(b, n) != total {
				t.Fatal("offset", b, n)
			}
			total += int64(SegmentSize(b, n))
		}
		if total != totalSize(b) {
			t.Fatal(b, total)
		}
	}
}

func TestFullFlow(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id, segs, err := s.createAny(k.req(1600, 1, 1))
	if err != nil {
		t.Fatal(err)
	}
	if segs != 25 || len(id) != 22 {
		t.Fatal(segs, id)
	}
	fi, err := os.Stat(filepath.Join(s.Blobs.Dir, id))
	if err != nil || fi.Size() != 48+1600*65552 {
		t.Fatal("réservation", err)
	}
	for n := 0; n < segs; n++ {
		if err := s.PutSegment(id, n, segBody(1600, n, byte(n+1))); err != nil {
			t.Fatal(n, err)
		}
	}
	exp, err := s.Finalize(id, fin(id))
	if err != nil || exp != 73*time.Minute {
		t.Fatal(exp, err)
	}
	m, err := s.Meta(k.acces)
	if err != nil || m.Bucket != 1600 || m.Segments != 25 || m.KdfOps != 3 || m.KdfMem != 67108864 ||
		len(m.Salt) != 16 || m.ExpiresIn != 73*time.Minute || m.OpensLeft != 1 {
		t.Fatalf("%+v %v", m, err)
	}
	openN, _, err := s.Unlock(id, k.acces, k.preuve)
	if err != nil || openN != 1 {
		t.Fatal(openN, err)
	}
	for _, n := range []int{0, 7, 24} {
		got, err := readSegment(s, id, n, openN)
		if err != nil || !bytes.Equal(got, segBody(1600, n, byte(n+1))) {
			t.Fatal("lecture", n, err)
		}
	}
	st, err := s.Status(k.gestion)
	if err != nil || st.State != "draining" || st.OpensUsed != 1 || st.MaxOpens != 1 {
		t.Fatalf("%+v %v", st, err)
	}
	if _, _, err := s.Unlock(id, k.acces, k.preuve); !errors.Is(err, ErrNotFound) {
		t.Fatal("2e ouverture", err)
	}
	if err := s.Done(id, openN); err != nil {
		t.Fatal(err)
	}
	gone(t, s, id)
}

func TestFinalizeRounding(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 1)
	var exp int64
	s.DB.QueryRow("SELECT expires_at FROM shares WHERE id=?", id).Scan(&exp)
	if want := time.Date(2026, 11, 4, 11, 15, 0, 0, time.UTC).Unix(); exp != want {
		t.Fatal(time.Unix(exp, 0).UTC())
	}
	if _, ok := upMem(s, id); ok {
		t.Fatal("échéance d'envoi gardée après finalize (révèle la date de création)")
	}
	if ceil15(900*10) != 900*10 || ceil15(900*10+1) != 900*11 {
		t.Fatal("ceil15")
	}
}

// TestFinalizeIncomplete (segment manquant refusé) appartenait à l'ancienne finalisation sans
// brouillon (retirée, spec H-5). Le brouillon remplit d'aléa tout morceau manquant
// (TestFinalizeFillsAnyMissingSegment) ; ErrIncomplete ne vient plus que de la borne de l'aléa
// (TestFinalizePaddingBoundedByReceived).

func TestPutSegmentRules(t *testing.T) {
	s, c := newSvc(t)
	k := newKeys()
	id, segs, _ := s.createAny(k.req(80, 1, 1))
	if err := s.PutSegment(id, segs, segBody(80, 0, 1)); !errors.Is(err, ErrBadSegment) {
		t.Fatal("n hors palier", err)
	}
	if err := s.PutSegment(id, -1, segBody(80, 0, 1)); !errors.Is(err, ErrBadSegment) {
		t.Fatal("n négatif", err)
	}
	if err := s.PutSegment(id, 0, segBody(80, 0, 1)[1:]); !errors.Is(err, ErrBadSegment) {
		t.Fatal("taille - 1", err)
	}
	if err := s.PutSegment(id, 1, append(segBody(80, 1, 1), 0)); !errors.Is(err, ErrBadSegment) {
		t.Fatal("taille + 1", err)
	}
	// renvoi = remplacement
	s.PutSegment(id, 0, segBody(80, 0, 1))
	s.PutSegment(id, 0, segBody(80, 0, 9))
	s.PutSegment(id, 1, segBody(80, 1, 2))
	r := fin(id)
	r.Header = segBody(80, 0, 9)[:Header] // en-tête du segment renvoyé
	if _, err := s.Finalize(id, r); err != nil {
		t.Fatal(err)
	}
	if n, _, _ := s.Unlock(id, k.acces, k.preuve); n != 1 {
		t.Fatal("unlock", n)
	}
	if got, _ := readSegment(s, id, 0, 1); !bytes.Equal(got, segBody(80, 0, 9)) {
		t.Fatal("remplacement")
	}
	if err := s.PutSegment(id, 0, segBody(80, 0, 1)); !errors.Is(err, ErrNotFound) {
		t.Fatal("après finalize", err)
	}
	// envoi abandonné : délai de 6 h arrondi au quart d'heure (10:02 → 16:15)
	id2, _, _ := s.createAny(newKeys().req(1, 1, 1))
	c.Add(6*time.Hour + 12*time.Minute) // 16:14 : encore accepté
	if err := s.PutSegment(id2, 0, segBody(1, 0, 1)); err != nil {
		t.Fatal("avant délai", err)
	}
	c.Add(time.Minute) // 16:15
	if err := s.PutSegment(id2, 0, segBody(1, 0, 1)); !errors.Is(err, ErrNotFound) {
		t.Fatal("après délai", err)
	}
	if err := s.PutSegment("pas-un-id", 0, nil); !errors.Is(err, ErrNotFound) {
		t.Fatal("id invalide", err)
	}
}

func TestParallelPutSegments(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id, segs, _ := s.createAny(k.req(1600, 1, 1))
	var wg sync.WaitGroup
	for n := 0; n < segs; n++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := s.PutSegment(id, n, segBody(1600, n, byte(n))); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	var mask []byte
	if err := s.DB.QueryRow(`SELECT segments_mask FROM shares WHERE id=?`, id).Scan(&mask); err != nil || !bytes.Equal(mask, fullMask(segs)) {
		t.Fatalf("masque incomplet après envois parallèles : %x %v", mask, err)
	}
	if _, err := s.Finalize(id, fin(id)); err != nil {
		t.Fatal(err)
	}
	b := fileBytes(t, s, id)
	for n := 1; n < segs-1; n++ { // premier et dernier : en-tête et manifeste récrits
		if !bytes.Equal(b[segOffset(1600, n):][:SegmentSize(1600, n)], segBody(1600, n, byte(n))) {
			t.Fatal("segment perdu", n)
		}
	}
}

func TestWrongAccessKey(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 1)
	if _, err := s.Meta(rnd(32)); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	if _, _, err := s.Unlock(id, rnd(32), k.preuve); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	if _, _, err := s.Unlock(id, rnd(32), rnd(32)); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	var fa int
	s.DB.QueryRow("SELECT failed_attempts FROM shares WHERE id=?", id).Scan(&fa)
	if fa != 0 {
		t.Fatal("failed_attempts", fa)
	}
	// La bonne K_accès trouve le partage, sans aucun id (spec §29.8).
	if m, err := s.Meta(k.acces); err != nil || m.ID != id {
		t.Fatal(m.ID, err)
	}
}

// Décision du propriétaire du 6 décembre 2026 (campagne d'essais, n° 22) : 10 essais faux
// bloquent la connexion pour ce partage, mot de passe juste compris ; le partage reste, et une
// autre connexion l'ouvre.
func TestWrongPasswordSequence(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 1)
	for want := EssaisParConnexion - 1; want >= 1; want-- {
		_, err := s.UnlockGrantDe(id, k.acces, rnd(32), "", "a")
		var bp *BadPassword
		if !errors.As(err, &bp) || bp.AttemptsLeft != want {
			t.Fatal(want, err)
		}
	}
	var bl *Bloque
	if _, err := s.UnlockGrantDe(id, k.acces, rnd(32), "", "a"); !errors.As(err, &bl) || bl.Attente != BlocageEssais {
		t.Fatal("10ᵉ essai faux :", err)
	}
	if _, err := s.UnlockGrantDe(id, k.acces, k.preuve, "", "a"); !errors.As(err, &bl) {
		t.Fatal("connexion bloquée, mot de passe juste :", err)
	}
	if failed(t, s, id) != EssaisParConnexion || rowCount(t, s, id) != 1 {
		t.Fatal("le partage ne doit pas être supprimé", failed(t, s, id))
	}
	if _, err := s.UnlockGrantDe(id, k.acces, k.preuve, "", "b"); err != nil {
		t.Fatal("autre connexion :", err)
	}
	if s.CauseFin(k.gestion) != 0 {
		t.Fatal("aucune cause de fin")
	}
}

// Clé « aujourd'hui|hier » (limits.Connexion) : un blocage pris sous la clé d'hier tient
// encore après minuit ; les essais d'hier sont repris sous la clé du jour.
func TestWrongPasswordBlockSurvivesMidnight(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 1)
	for range EssaisParConnexion {
		s.UnlockGrantDe(id, k.acces, rnd(32), "", "j1")
	}
	var bl *Bloque
	if _, err := s.UnlockGrantDe(id, k.acces, k.preuve, "", "j2|j1"); !errors.As(err, &bl) {
		t.Fatal("bloqué sous la clé de la veille :", err)
	}
}

// Filet (n° 22) : au-delà de 50 essais faux au total, toutes connexions confondues, le partage
// est supprimé ; l'auteur du 50ᵉ reçoit « introuvable » et l'expéditeur lit la cause par son
// lien de gestion, rien d'autre (aucune adresse, aucune clé de connexion sur le disque).
func TestFiftyWrongPasswordsDelete(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 1)
	for i := range maxAttempts - 1 {
		_, err := s.UnlockGrantDe(id, k.acces, rnd(32), "", fmt.Sprintf("c%d", i/EssaisParConnexion))
		var bp *BadPassword
		var bl *Bloque
		if !errors.As(err, &bp) && !errors.As(err, &bl) {
			t.Fatal(i, err)
		}
	}
	if rowCount(t, s, id) != 1 {
		t.Fatal("supprimé trop tôt")
	}
	if _, err := s.UnlockGrantDe(id, k.acces, rnd(32), "", "dernier"); !errors.Is(err, ErrNotFound) {
		t.Fatal("50ᵉ essai faux :", err)
	}
	gone(t, s, id)
	if s.CauseFin(k.gestion) != FinEssais {
		t.Fatal("cause de fin non gardée")
	}
	if s.CauseFin(k.acces) != 0 || s.CauseFin(rnd(32)) != 0 {
		t.Fatal("cause lisible sans le lien de gestion")
	}
	var n int
	// Une seule ligne, effacée à l'échéance du partage (réponses finales du 6 décembre, n° 3).
	if err := s.DB.QueryRow(`SELECT count(*) FROM fins_partages WHERE fin > ?`, s.Now().Unix()).Scan(&n); err != nil || n != 1 {
		t.Fatal("une seule ligne, échéance à venir :", n, err)
	}
}

func TestParallelWrongUnlock(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 1)
	var wg sync.WaitGroup
	var mu sync.Mutex
	bad, bloque := 0, 0
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _, err := s.Unlock(id, k.acces, rnd(32))
			var bp *BadPassword
			var bl *Bloque
			mu.Lock()
			defer mu.Unlock()
			switch {
			case errors.As(err, &bp):
				bad++
			case errors.As(err, &bl):
				bloque++
			default:
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	// Une seule connexion : jamais plus de 10 essais évalués ; le partage reste (n° 22).
	if bad != EssaisParConnexion-1 || bloque != 21-EssaisParConnexion || failed(t, s, id) != EssaisParConnexion || rowCount(t, s, id) != 1 {
		t.Fatal("essais comptés", bad, bloque, failed(t, s, id))
	}
}

func TestParallelCorrectUnlock(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 3)
	var wg sync.WaitGroup
	var mu sync.Mutex
	got := map[int]bool{}
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			n, _, err := s.Unlock(id, k.acces, k.preuve)
			mu.Lock()
			defer mu.Unlock()
			if err == nil {
				if got[n] {
					t.Error("numéro d'ouverture en double", n)
				}
				got[n] = true
			} else if !errors.Is(err, ErrNotFound) {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if len(got) != 3 || !got[1] || !got[2] || !got[3] {
		t.Fatal(got)
	}
	st, _ := s.Status(k.gestion)
	if st.State != "draining" || st.OpensUsed != 3 {
		t.Fatalf("%+v", st)
	}
}

func TestDoneIdempotent(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 2)
	n1, _, _ := s.Unlock(id, k.acces, k.preuve)
	if err := s.Done(id, n1); err != nil {
		t.Fatal(err)
	}
	if err := s.Done(id, n1); err != nil {
		t.Fatal(err)
	}
	n2, _, err := s.Unlock(id, k.acces, k.preuve)
	if err != nil || n2 != 2 {
		t.Fatal(n2, err)
	}
	// Le doublon de Done(n1) ne doit pas compter pour n2.
	if err := s.Done(id, n1); err != nil {
		t.Fatal(err)
	}
	if rowCount(t, s, id) != 1 {
		t.Fatal("détruit alors que l'ouverture 2 n'a pas fini")
	}
	if err := s.Done(id, 3); !errors.Is(err, ErrNotFound) {
		t.Fatal("ouverture non délivrée", err)
	}
	// Ouverture 0 : celle du créateur (createur.go, décision du propriétaire du 5 décembre) ;
	// « done » sans effet, et sans rien terminer pour les autres.
	if err := s.Done(id, ouvertureCreateur); err != nil || rowCount(t, s, id) != 1 {
		t.Fatal("ouverture du créateur", err)
	}
	if err := s.Done(id, -1); !errors.Is(err, ErrNotFound) {
		t.Fatal("ouverture -1", err)
	}
	if err := s.Done(id, n2); err != nil {
		t.Fatal(err)
	}
	gone(t, s, id)
}

// D42-22 : un « draining » reste jusqu'à son échéance, pour que les personnes qui l'ont ouvert y
// reviennent ; jamais échu entre la dernière ouverture prise en base et son octroi en mémoire.
func TestDrainingJusquALEcheance(t *testing.T) {
	s, c := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 2) // expires_at = 11:15
	o1, _, err := s.Unlock(id, k.acces, k.preuve)
	if err != nil {
		t.Fatal(err)
	}
	if _, left, _, _, _, err := s.consumeOpen(id, s.now()); err != nil || left != 0 {
		t.Fatal(left, err)
	}
	if _, err := readSegment(s, id, 0, o1); err != nil {
		t.Fatal("première ouverture pendant la dernière :", err)
	}
	c.Add(72 * time.Minute) // 11:14
	if _, err := s.Sweep(); err != nil || rowCount(t, s, id) != 1 {
		t.Fatal("« draining » effacé avant son échéance :", err)
	}
	c.Add(time.Minute)
	if _, err := s.Sweep(); err != nil {
		t.Fatal(err)
	}
	gone(t, s, id)
}

// Plus grand palier gratuit (spec §41.2) : 32 769 morceaux, 513 segments, fichier réservé de
// 2 148 073 536 octets. Le fichier est réservé (fallocate) mais seuls quatre segments sont
// écrits ; le masque des autres est posé en base, pour ne pas écrire 2 Gio dans le test.
func TestLargestBucket(t *testing.T) {
	if testing.Short() {
		t.Skip("réserve 2 Gio sur le disque")
	}
	s, _ := newSvc(t)
	k := newKeys()
	const b = 32769
	id, segs, err := s.createAny(k.req(b, 1, 1))
	if err != nil || segs != 513 {
		t.Fatal(segs, err)
	}
	if _, _, err := s.createAny(newKeys().req(32770, 1, 1)); !errors.Is(err, ErrBadRequest) {
		t.Fatal("palier 32 770 :", err)
	}
	fi, err := os.Stat(filepath.Join(s.Blobs.Dir, id))
	if err != nil || fi.Size() != 2148073536 {
		t.Fatal("fichier réservé", fi, err)
	}
	body := make([]byte, SegmentSize(b, 1))
	if err := s.PutSegment(id, 511, body); err != nil {
		t.Fatal(err)
	}
	if err := s.PutSegment(id, segs-1, body); !errors.Is(err, ErrBadSegment) {
		t.Fatal("dernier segment de mauvaise taille", err)
	}
	if err := s.PutSegment(id, segs-1, make([]byte, ChunkCT)); err != nil {
		t.Fatal(err)
	}
	if err := s.PutSegment(id, segs, body); !errors.Is(err, ErrBadSegment) {
		t.Fatal("segment 513", err)
	}
	if _, err := s.Finalize(id, fin(id)); !errors.Is(err, ErrIncomplete) {
		t.Fatal("segments manquants", err)
	}
	if err := s.PutSegment(id, 0, make([]byte, SegmentSize(b, 0))); err != nil {
		t.Fatal(err)
	}
	if _, err := s.DB.Exec(`UPDATE shares SET segments_mask=? WHERE id=?`, fullMask(segs), id); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Finalize(id, fin(id)); err != nil {
		t.Fatal(err)
	}
}

// Les dates stockées sont arrondies au quart d'heure : elles ne donnent pas la minute de création.
func TestUploadDeadlineRounded(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id, _, err := s.createAny(k.req(1, 1, 1)) // 10:02
	if err != nil {
		t.Fatal(err)
	}
	u, _ := upMem(s, id)
	dl := u.deadline
	if want := time.Date(2026, 11, 4, 16, 15, 0, 0, time.UTC).Unix(); dl != want {
		t.Fatal("upload_deadline = ceil15(now+6h)", time.Unix(dl, 0).UTC())
	}
}

// Un envoi sans aucun segment est balayé dès upload_deadline − 5 h 55 (5 à 20 min après
// la création, selon l'arrondi) : une réservation vide ne bloque pas l'espace 6 heures.
func TestSweepEmptyUpload(t *testing.T) {
	s, c := newSvc(t)
	k := newKeys()
	empty, _, err := s.createAny(k.req(16, 1, 1)) // 10:02, échéance 16:15, balayage vide à 10:20
	if err != nil {
		t.Fatal(err)
	}
	started, _, err := s.createAny(newKeys().req(16, 1, 1))
	if err != nil {
		t.Fatal(err)
	}
	if err := s.PutSegment(started, 0, segBody(16, 0, 1)); err != nil {
		t.Fatal(err)
	}
	c.Add(10 * time.Minute) // 10:12 : l'envoi commencé progresse (reprise du segment 0)
	if err := s.PutSegment(started, 0, segBody(16, 0, 1)); err != nil {
		t.Fatal(err)
	}
	c.Add(7 * time.Minute) // 10:19
	if n, err := s.Sweep(); err != nil || n != 0 {
		t.Fatal("trop tôt", n, err)
	}
	c.Add(time.Minute) // 10:20
	if n, err := s.Sweep(); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	gone(t, s, empty)
	if rowCount(t, s, started) != 1 {
		t.Fatal("envoi commencé effacé")
	}
	// Un envoi qui progresse (un segment toutes les 14 min) vit jusqu'à l'échéance de 6 h, pas plus.
	for c.Now().Before(time.Date(2026, 11, 4, 16, 0, 0, 0, time.UTC)) {
		c.Add(14 * time.Minute)
		if err := s.PutSegment(started, 0, segBody(16, 0, 1)); err != nil {
			t.Fatal(c.Now(), err)
		}
		if n, err := s.Sweep(); err != nil || n != 0 {
			t.Fatal(c.Now(), n, err)
		}
	}
	c.Add(time.Date(2026, 11, 4, 16, 14, 0, 0, time.UTC).Sub(c.Now())) // 16:14
	if n, err := s.Sweep(); err != nil || n != 0 {
		t.Fatal(n, err)
	}
	c.Add(time.Minute) // 16:15 = upload_deadline
	if n, err := s.Sweep(); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	gone(t, s, started)
}

func TestReadAfterExpiry(t *testing.T) {
	s, c := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 16, 1, 2)
	s.Unlock(id, k.acces, k.preuve)
	if _, err := readSegment(s, id, 1, 1); !errors.Is(err, ErrBadSegment) {
		t.Fatal("n hors palier", err)
	}
	if _, err := readSegment(s, id, 0, 1); err != nil {
		t.Fatal(err)
	}
	c.Add(73 * time.Minute) // = expires_at ; ouverture inactive (dernier segment il y a 73 min)
	if _, err := readSegment(s, id, 0, 1); !errors.Is(err, ErrGone) {
		t.Fatal(err)
	}
	if _, err := s.Meta(k.acces); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	if _, _, err := s.Unlock(id, k.acces, k.preuve); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
}

func TestReadUploading(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id, _, _ := s.createAny(k.req(1, 1, 1))
	if _, err := readSegment(s, id, 0, 1); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	if _, err := s.Meta(k.acces); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
}

func TestDestroy(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 1)
	if err := s.DestroyManaged(rnd(32)); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	if err := s.DestroyWithProof(k.acces, rnd(32), ""); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	if err := s.DestroyWithProof(rnd(32), k.preuve, ""); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	if rowCount(t, s, id) != 1 {
		t.Fatal("détruit à tort")
	}
	if err := s.DestroyManaged(k.gestion); err != nil {
		t.Fatal(err)
	}
	gone(t, s, id)
	if err := s.DestroyManaged(k.gestion); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	id2 := ready(t, s, k, 1, 1, 1)
	if err := s.DestroyWithProof(k.acces, k.preuve, ""); !errors.Is(err, ErrGrantInvalid) {
		t.Fatal("détruit par un destinataire sans ouverture", err)
	}
	o, err := s.UnlockGrant(id2, k.acces, k.preuve, "")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.DestroyWithProof(k.acces, k.preuve, o.Grant); err != nil {
		t.Fatal(err)
	}
	gone(t, s, id2)
}

func TestDestroyAdmin(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 1)
	if err := s.DestroyAdmin(rnd(32)); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	if err := s.DestroyAdmin(k.acces); err != nil {
		t.Fatal(err)
	}
	gone(t, s, id)
	for _, bad := range [][]byte{k.acces, nil, []byte("../../etc/passwd"), k.acces[:31]} {
		if err := s.DestroyAdmin(bad); !errors.Is(err, ErrNotFound) {
			t.Fatal(err)
		}
	}
}

func TestStatus(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id, _, _ := s.createAny(k.req(1, 6, 4))
	st, err := s.Status(k.gestion)
	// v2 : les ouvertures ne sont connues qu'à la finalisation (spec §29.8).
	if err != nil || st.State != "uploading" || st.MaxOpens != 0 || st.OpensUsed != 0 {
		t.Fatalf("%+v %v", st, err)
	}
	if _, err := s.Status(rnd(32)); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	s.PutSegment(id, 0, segBody(1, 0, 1))
	s.Finalize(id, fin(id))
	s.Unlock(id, k.acces, k.preuve)
	st, err = s.Status(k.gestion)
	if err != nil || st.State != "ready" || st.OpensUsed != 1 || st.MaxOpens != 4 || st.ExpiresIn != 6*time.Hour+13*time.Minute {
		t.Fatalf("%+v %v", st, err)
	}
}

// Statuts (revue finale, « Mes partages » en direct) : les mêmes états que Status, partage par
// partage, lus en une requête ; introuvable ou secret mal formé : nil ; doublons servis.
func TestStatuts(t *testing.T) {
	s, _ := newSvc(t)
	k1, k2, k3 := newKeys(), newKeys(), newKeys()
	id1, _, _ := s.createAny(k1.req(1, 6, 4))
	s.PutSegment(id1, 0, segBody(1, 0, 1))
	s.Finalize(id1, fin(id1))
	s.Unlock(id1, k1.acces, k1.preuve)
	s.createAny(k2.req(1, 6, 4)) // en cours d'envoi
	ready(t, s, k3, 1, 6, 2)
	if err := s.DestroyManaged(k3.gestion); err != nil {
		t.Fatal(err)
	}
	sgs := [][]byte{k1.gestion, rnd(32), k2.gestion, k3.gestion, k1.gestion, rnd(5)}
	st, err := s.Statuts(sgs)
	if err != nil || len(st) != len(sgs) {
		t.Fatal(st, err)
	}
	for i, sg := range sgs {
		want, werr := s.Status(sg)
		switch {
		case errors.Is(werr, ErrNotFound):
			if st[i] != nil {
				t.Errorf("%d : %+v, attendu absent", i, *st[i])
			}
		case werr != nil:
			t.Fatal(werr)
		case st[i] == nil || *st[i] != want:
			t.Errorf("%d : %v, attendu %+v", i, st[i], want)
		}
	}
	if st[0] == nil || st[0].OpensUsed != 1 || st[2] == nil || st[2].State != "uploading" || st[3] != nil {
		t.Fatal("états inattendus")
	}
	if st, err := s.Statuts(nil); err != nil || len(st) != 0 {
		t.Fatal(st, err)
	}
}

func TestCreateLimits(t *testing.T) {
	s, _ := newSvc(t)
	s.StorageMax = 2*(48+16*65552) + 48 + 65552
	if _, _, err := s.createAny(newKeys().req(16, 1, 1)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.createAny(newKeys().req(16, 1, 1)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.createAny(newKeys().req(16, 1, 1)); !errors.Is(err, ErrFull) {
		t.Fatal(err)
	}
	if _, _, err := s.createAny(newKeys().req(1, 1, 1)); err != nil {
		t.Fatal("encore de la place pour un petit", err)
	}
	if err := os.WriteFile(s.FrozenFile, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	s.StorageMax = 1 << 40
	if _, _, err := s.createAny(newKeys().req(1, 1, 1)); !errors.Is(err, ErrFrozen) {
		t.Fatal(err)
	}
}

func TestParallelCreateFull(t *testing.T) {
	s, _ := newSvc(t)
	s.StorageMax = 3 * (48 + 16*65552)
	var wg sync.WaitGroup
	var mu sync.Mutex
	ok := 0
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _, err := s.createAny(newKeys().req(16, 1, 1))
			mu.Lock()
			defer mu.Unlock()
			if err == nil {
				ok++
			} else if !errors.Is(err, ErrFull) {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if ok != 3 {
		t.Fatal("réservations au-delà du plafond", ok)
	}
}

func TestCreateValidation(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	bad := []func(*CreateReq){
		func(r *CreateReq) { r.Bucket = 17 },
		func(r *CreateReq) { r.Bucket = 0 },
		func(r *CreateReq) { r.ID = "" },
		func(r *CreateReq) { r.ID = r.ID[:21] },
		func(r *CreateReq) { r.ID = r.ID + "A" },
		func(r *CreateReq) { r.ID = "../" + r.ID[3:] },
		func(r *CreateReq) { r.AccessV = rnd(31) },
		func(r *CreateReq) { r.ManageV = nil },
	}
	for i, f := range bad {
		r := k.req(1, 1, 1)
		f(&r)
		if _, _, err := s.createAny(r); !errors.Is(err, ErrBadRequest) {
			t.Fatal(i, err)
		}
	}
	for _, b := range Buckets[:2] { // évite de réserver 100 Mio par cas
		if _, _, err := s.createAny(newKeys().req(b, 1, 10)); err != nil {
			t.Fatal(b, err)
		}
	}
	ids, _ := s.Blobs.List()
	if len(ids) != 2 {
		t.Fatal("refus sans réservation", len(ids))
	}
}

func TestFinalizeValidation(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	bad := []func(*FinalizeReq){
		func(r *FinalizeReq) { r.TTLHours = 2 },
		func(r *FinalizeReq) { r.TTLHours = 48 },
		func(r *FinalizeReq) { r.MaxOpens = 0 },
		func(r *FinalizeReq) { r.MaxOpens = 11 },
		func(r *FinalizeReq) { r.MaxOpens = MaxOpens + 1 }, // 11 : refusé (D42-90)
		func(r *FinalizeReq) { r.MaxOpens = 20 },
		func(r *FinalizeReq) { r.KdfOps = 2 },
		func(r *FinalizeReq) { r.KdfOps = 4 }, // plafond = paramètres de création (3 passes, 64 Mio)
		func(r *FinalizeReq) { r.KdfMem = 67108863 },
		func(r *FinalizeReq) { r.KdfMem = 67108865 },
		func(r *FinalizeReq) { r.Salt = rnd(15) },
		func(r *FinalizeReq) { r.ProofV = rnd(33) },
		func(r *FinalizeReq) { r.Envelope = rnd(59) },
		func(r *FinalizeReq) { r.Envelope = rnd(61) },
		func(r *FinalizeReq) { r.Envelope = nil },
	}
	id, _, err := s.createAny(k.req(1, 1, 1))
	if err != nil {
		t.Fatal(err)
	}
	if err := s.PutSegment(id, 0, segBody(1, 0, 1)); err != nil {
		t.Fatal(err)
	}
	for i, f := range bad {
		r := fin(id)
		f(&r)
		if _, err := s.Finalize(id, r); !errors.Is(err, ErrBadRequest) {
			t.Fatal(i, err)
		}
	}
	for _, ttl := range []int{1, 6, 12, 24} {
		r := fin(id)
		r.TTLHours, r.KdfOps, r.KdfMem = ttl, 3, 67108864
		if err := ValidateFinalize(r); err != nil {
			t.Fatal(ttl, err)
		}
	}
	if _, err := s.Finalize(id, fin(id)); err != nil {
		t.Fatal(err)
	}
}

func TestSweep(t *testing.T) {
	s, c := newSvc(t)
	k := newKeys()
	abandoned, _, _ := s.createAny(newKeys().req(1, 1, 1))
	expired := ready(t, s, newKeys(), 1, 1, 1) // 11:15
	long := ready(t, s, newKeys(), 1, 24, 2)   // 10:15 le lendemain
	drained := ready(t, s, k, 1, 24, 1)        // draining, gardé jusqu'à son échéance (D42-22)
	s.Unlock(drained, k.acces, k.preuve)
	if n, err := s.Sweep(); err != nil || n != 0 {
		t.Fatal(n, err)
	}
	c.Add(time.Hour) // 11:02 : l'envoi abandonné (vide) est déjà échu
	if n, err := s.Sweep(); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	gone(t, s, abandoned)
	if rowCount(t, s, drained) != 1 { // D42-22 : plus de fin d'ouverture à 30 min
		t.Fatal("draining effacé avant son échéance")
	}
	c.Add(13 * time.Minute) // 11:15
	if n, err := s.Sweep(); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	gone(t, s, expired)
	c.Add(5*time.Hour - time.Minute) // 16:14
	if n, err := s.Sweep(); err != nil || n != 0 {
		t.Fatal(n, err)
	}
	c.Add(time.Minute) // 16:15
	if n, err := s.Sweep(); err != nil || n != 0 {
		t.Fatal(n, err)
	}
	if rowCount(t, s, long) != 1 || rowCount(t, s, drained) != 1 {
		t.Fatal("partage vivant effacé")
	}
	c.Add(18 * time.Hour) // 10:15 le lendemain : échéance des deux
	if n, err := s.Sweep(); err != nil || n != 2 {
		t.Fatal(n, err)
	}
	gone(t, s, drained)
}

// --- Correctifs, tour 1 ---

func failed(t *testing.T, s *Service, id string) int {
	t.Helper()
	var n int
	s.DB.QueryRow("SELECT failed_attempts FROM shares WHERE id=?", id).Scan(&n)
	return n
}

// blocage rend le fichier impossible à supprimer (dossier non vide à sa place).
func blocage(t *testing.T, s *Service, id string) func() {
	t.Helper()
	p := filepath.Join(s.Blobs.Dir, id)
	if err := os.Remove(p); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(p, "x"), 0o700); err != nil {
		t.Fatal(err)
	}
	return func() { os.RemoveAll(p) }
}

// Mots de passe faux de la destruction par le destinataire : comptés comme ceux de l'ouverture
// (décision du propriétaire du 6 décembre, campagne d'essais, n° 22) : la connexion qui se trompe
// EssaisParConnexion fois est bloquée pour ce partage, qui reste ; au-delà de maxAttempts essais
// faux au total (autres connexions), le partage est supprimé.
func TestDestroyCountsAttempts(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 1)
	for i := 1; i < EssaisParConnexion; i++ {
		if err := s.DestroyWithProof(k.acces, rnd(32), ""); !errors.Is(err, ErrNotFound) {
			t.Fatal(err)
		}
		if failed(t, s, id) != i {
			t.Fatal("essai non compté", i)
		}
	}
	// kAcces faux : ne compte pas.
	s.DestroyWithProof(rnd(32), rnd(32), "")
	if failed(t, s, id) != EssaisParConnexion-1 {
		t.Fatal("kAcces faux compté")
	}
	// Dernier essai de la connexion : compté, puis elle est bloquée ; le partage reste.
	if err := s.DestroyWithProof(k.acces, rnd(32), ""); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	var bl *Bloque
	if err := s.DestroyWithProof(k.acces, rnd(32), ""); !errors.As(err, &bl) {
		t.Fatal("connexion non bloquée :", err)
	}
	if failed(t, s, id) != EssaisParConnexion || rowCount(t, s, id) != 1 {
		t.Fatal("le partage doit rester", failed(t, s, id))
	}
	// Filet du partage : d'autres connexions jusqu'à maxAttempts essais faux au total.
	for i := EssaisParConnexion; i < maxAttempts; i++ {
		if err := s.DestroyWithProofDe(k.acces, rnd(32), "", fmt.Sprintf("c%d", i/EssaisParConnexion)); !errors.Is(err, ErrNotFound) {
			t.Fatal(i, err)
		}
	}
	gone(t, s, id)
	if err := s.DestroyWithProofDe(k.acces, rnd(32), "", "autre"); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	if _, _, err := s.Unlock(id, k.acces, k.preuve); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
}

func TestMixedAttemptsShareCounter(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 1)
	for range EssaisParConnexion / 2 {
		s.Unlock(id, k.acces, rnd(32))
		s.DestroyWithProof(k.acces, rnd(32), "")
	}
	_, _, err := s.Unlock(id, k.acces, rnd(32))
	var bl *Bloque
	if !errors.As(err, &bl) {
		t.Fatal(err)
	}
	// Connexion bloquée sur tous les chemins qui évaluent le mot de passe (n° 22).
	if err := s.DestroyWithProof(k.acces, k.preuve, ""); !errors.As(err, &bl) {
		t.Fatal("destruction :", err)
	}
	if failed(t, s, id) != EssaisParConnexion || rowCount(t, s, id) != 1 {
		t.Fatal("le partage reste", failed(t, s, id))
	}
}

func TestSweepContinuesOnError(t *testing.T) {
	s, c := newSvc(t)
	k := newKeys()
	a := ready(t, s, k, 1, 1, 1)
	b := ready(t, s, newKeys(), 1, 1, 1)
	d := ready(t, s, newKeys(), 1, 1, 1)
	defer blocage(t, s, b)()
	c.Add(2 * time.Hour)
	n, err := s.Sweep()
	if err == nil || n != 2 {
		t.Fatal(n, err)
	}
	gone(t, s, a)
	gone(t, s, d)
	if rowCount(t, s, b) != 1 {
		t.Fatal("ligne effacée alors que le fichier reste")
	}
}

func TestFailedDestructionRetried(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 24, 2)
	o, _, err := s.Unlock(id, k.acces, k.preuve)
	if err != nil {
		t.Fatal(err)
	}
	unblock := blocage(t, s, id)
	for i := range maxAttempts {
		s.UnlockGrantDe(id, k.acces, rnd(32), "", fmt.Sprintf("c%d", i/EssaisParConnexion))
	}
	if failed(t, s, id) != maxAttempts || rowCount(t, s, id) != 1 {
		t.Fatal("la destruction aurait dû échouer")
	}
	if _, err := s.Meta(k.acces); !errors.Is(err, ErrNotFound) {
		t.Fatal("Meta", err)
	}
	if _, err := readSegment(s, id, 0, o); err == nil { // ouverture prise avant : plus servie non plus
		t.Fatal("ReadSegment", err)
	}
	if _, _, err := s.Unlock(id, k.acces, k.preuve); !errors.Is(err, ErrNotFound) {
		t.Fatal("Unlock", err)
	}
	unblock()
	if n, err := s.Sweep(); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	gone(t, s, id)
}

// Sweep revérifie la condition avant d'effacer : un envoi finalisé entre la
// sélection et l'effacement n'est jamais détruit.
func TestSweepRechecksFinalized(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 24, 1)
	deadline := time.Date(2026, 11, 4, 13, 15, 0, 0, time.UTC).Unix() // l'ancien upload_deadline
	ok, err := s.sweepOne(id, deadline)
	if err != nil || ok {
		t.Fatal(ok, err)
	}
	if rowCount(t, s, id) != 1 {
		t.Fatal("partage finalisé détruit")
	}
	if _, _, err := s.Unlock(id, k.acces, k.preuve); err != nil {
		t.Fatal("unlock", err)
	}
	if _, err := readSegment(s, id, 0, 1); err != nil {
		t.Fatal("fichier détruit", err)
	}
}

func TestCreateCleansUpOnInsertError(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	if _, err := s.DB.Exec(`CREATE TRIGGER refus BEFORE INSERT ON shares BEGIN SELECT RAISE(ABORT, 'refus'); END`); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.createAny(k.req(1, 1, 1)); err == nil || !strings.Contains(err.Error(), "refus") {
		t.Fatal("erreur de l'insertion attendue :", err)
	}
	if ids, _ := s.Blobs.List(); len(ids) != 0 {
		t.Fatal("réservation orpheline", ids)
	}
}

// Le n° d'ouverture du jeton limite la lecture : ouverture émise, pas encore terminée.
func TestReadSegmentOpenN(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 24, 3)
	if _, err := readSegment(s, id, 0, 1); !errors.Is(err, ErrNotFound) {
		t.Fatal("avant toute ouverture", err)
	}
	n1, _, _ := s.Unlock(id, k.acces, k.preuve)
	n2, _, _ := s.Unlock(id, k.acces, k.preuve)
	for _, n := range []int{n1, n2} {
		if _, err := readSegment(s, id, 0, n); err != nil {
			t.Fatal(n, err)
		}
	}
	for _, n := range []int{-1, 3, 11} {
		if _, err := readSegment(s, id, 0, n); !errors.Is(err, ErrNotFound) {
			t.Fatal("ouverture non émise", n, err)
		}
	}
	// Ouverture 0 : celle du créateur (createur.go, décision du propriétaire du 5 décembre), dont
	// le jeton n'est signé qu'après UnlockCreateur (lien, S_gestion et mot de passe) ; elle lit sans
	// avoir été émise (createur_test.go éprouve les preuves).
	if _, err := readSegment(s, id, 0, ouvertureCreateur); err != nil {
		t.Fatal("ouverture du créateur", err)
	}
	if err := s.Done(id, n1); err != nil {
		t.Fatal(err)
	}
	if _, err := readSegment(s, id, 0, n1); !errors.Is(err, ErrGone) {
		t.Fatal("jeton mort après done", err)
	}
	if _, err := readSegment(s, id, 0, n2); err != nil {
		t.Fatal("autre ouverture", err)
	}
}

// Destroy respecte l'expiration comme Status : 404 et aucun essai compté.
func TestDestroyExpired(t *testing.T) {
	s, c := newSvc(t)
	k, ku := newKeys(), newKeys()
	id := ready(t, s, k, 1, 1, 1)
	up, _, _ := s.createAny(ku.req(1, 1, 1))
	c.Add(6*time.Hour + 15*time.Minute) // 16:17 : partage expiré, envoi échu (16:15)
	for x, k := range map[string]keys{id: k, up: ku} {
		if err := s.DestroyWithProof(k.acces, rnd(32), ""); !errors.Is(err, ErrNotFound) {
			t.Fatal(err)
		}
		if err := s.DestroyManaged(k.gestion); !errors.Is(err, ErrNotFound) {
			t.Fatal("gestion après expiration", err)
		}
		if failed(t, s, x) != 0 || rowCount(t, s, x) != 1 {
			t.Fatal("essai compté ou ligne effacée hors Sweep")
		}
	}
}

func TestValidateAndFrozen(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	if err := Validate(k.req(1, 1, 1)); err != nil {
		t.Fatal(err)
	}
	bad := k.req(1, 1, 1)
	bad.Bucket = 2
	if err := Validate(bad); !errors.Is(err, ErrBadRequest) {
		t.Fatal(err)
	}
	if s.Frozen() {
		t.Fatal("gelé sans fichier")
	}
	os.WriteFile(s.FrozenFile, nil, 0o600)
	if !s.Frozen() {
		t.Fatal("non gelé")
	}
}

// progressAt : minute du dernier segment reçu, en mémoire (spec §36 S5) ; invalide hors envoi.
func progressAt(t *testing.T, s *Service, id string) sql.NullInt64 {
	t.Helper()
	u, ok := upMem(s, id)
	return sql.NullInt64{Int64: u.progress, Valid: ok && u.progress != 0}
}

// Envoi bloqué : aucun nouveau segment depuis 15 min → effacé (avant l'échéance de 3 h).
// progress_at (minute du dernier segment reçu) n'existe que pendant l'envoi : NULL à la
// création (la minute de création n'est pas stockée) et remis à NULL à la finalisation.
func TestSweepStalledUpload(t *testing.T) {
	s, c := newSvc(t)
	k := newKeys()
	c.Add(30 * time.Second) // 10:02:30
	id, _, err := s.createAny(k.req(80, 1, 1))
	if err != nil {
		t.Fatal(err)
	}
	if p := progressAt(t, s, id); p.Valid {
		t.Fatal("progress_at renseigné à la création", p)
	}
	if err := s.PutSegment(id, 0, segBody(80, 0, 1)); err != nil {
		t.Fatal(err)
	}
	if p := progressAt(t, s, id); !p.Valid || p.Int64 != time.Date(2026, 11, 4, 10, 2, 0, 0, time.UTC).Unix() {
		t.Fatal("progress_at à la minute", p)
	}
	c.Add(10 * time.Minute) // 10:12:30 : nouveau segment (remplacement compris)
	if err := s.PutSegment(id, 0, segBody(80, 0, 2)); err != nil {
		t.Fatal(err)
	}
	c.Add(14 * time.Minute) // 10:26:30 : 14 min 30 sans segment
	if n, err := s.Sweep(); err != nil || n != 0 {
		t.Fatal("trop tôt", n, err)
	}
	c.Add(30 * time.Second) // 10:27 = 10:12 + 15 min
	if n, err := s.Sweep(); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	gone(t, s, id)

	// Finalisé : progress_at effacé, et le partage n'est jamais balayé comme envoi bloqué.
	done := ready(t, s, k, 1, 24, 1)
	if p := progressAt(t, s, done); p.Valid {
		t.Fatal("progress_at conservé après finalisation", p)
	}
	c.Add(time.Hour)
	if n, err := s.Sweep(); err != nil || n != 0 {
		t.Fatal(n, err)
	}
}

// Tâche M, point 8 : un système de fichiers qui ne sait pas allouer (ErrNoAllocate, mode
// SHH_BEHIND_PROXY=1) est refusé comme un disque plein, et ne laisse ni fichier ni ligne.
func TestCreateNoAllocateIsFull(t *testing.T) {
	s, _ := newSvc(t)
	orig := reserveBlob
	t.Cleanup(func() { reserveBlob = orig })
	reserveBlob = func(*blob.Store, string, int64) error { return blob.ErrNoAllocate }
	k := newKeys()
	_, _, err := s.createAny(k.req(1, 1, 1))
	if !errors.Is(err, ErrFull) || errors.Is(err, blob.ErrNoAllocate) {
		t.Fatal(err)
	}
	if ids, _ := s.Blobs.List(); len(ids) != 0 {
		t.Fatal("fichier laissé", ids)
	}
	var n int
	if err := s.DB.QueryRow(`SELECT COUNT(*) FROM shares`).Scan(&n); err != nil || n != 0 {
		t.Fatal("ligne laissée", n, err)
	}
	// Une autre erreur n'est pas convertie en « plein ».
	boom := errors.New("boum")
	reserveBlob = func(*blob.Store, string, int64) error { return boom }
	if _, _, err := s.createAny(k.req(1, 1, 1)); !errors.Is(err, boom) || errors.Is(err, ErrFull) {
		t.Fatal(err)
	}
}

// readSegment lit un segment entier avec OpenSegment.
func readSegment(s *Service, id string, n, openN int) ([]byte, error) {
	sec, err := s.OpenSegment(id, n, openN)
	if err != nil {
		return nil, err
	}
	defer sec.Close()
	return io.ReadAll(sec)
}

// F1 : vérification et décompte atomiques. 19 faux et 1 juste en parallèle depuis une même
// connexion : au plus 10 essais évalués en tout (faux comptés + juste accepté), jamais un 11ᵉ ;
// 10 faux comptés ⇒ connexion bloquée, partage gardé (campagne d'essais, n° 22).
func TestParallelUnlockAtomicAttempts(t *testing.T) {
	for round := 0; round < 40; round++ {
		s, _ := newSvc(t)
		k := newKeys()
		id := ready(t, s, k, 1, 1, 1)
		var wg sync.WaitGroup
		var mu sync.Mutex
		bad, ok, absent := 0, 0, 0
		start := make(chan struct{})
		for i := 0; i < 20; i++ {
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				p := rnd(32)
				if i == 13 {
					p = k.preuve
				}
				<-start
				_, _, err := s.Unlock(id, k.acces, p)
				var bp *BadPassword
				var bl *Bloque
				mu.Lock()
				defer mu.Unlock()
				switch {
				case err == nil:
					ok++
				case errors.As(err, &bp):
					bad++
				case errors.As(err, &bl):
				case errors.Is(err, ErrNotFound):
					// La seule ouverture est prise par le mot de passe juste : le partage passe
					// en « draining » et n'ouvre plus rien (D42-22).
					absent++
				default:
					t.Error(err)
				}
			}(i)
		}
		close(start)
		wg.Wait()
		f := failed(t, s, id)
		if f+ok > EssaisParConnexion || (ok == 0 && (f != EssaisParConnexion || bad != EssaisParConnexion-1)) || (absent > 0 && ok != 1) || rowCount(t, s, id) != 1 {
			t.Fatalf("tour %d : %d faux comptés, %d juste accepté, %d introuvables", round, f, ok, absent)
		}
	}
}

// Les partages comptent l'usage du salon (Config.ExtraUsed) à la
// création et à l'agrandissement.
func TestPartagesVoientLeSalon(t *testing.T) {
	s, _ := newSvc(t)
	s.ExtraUsed = func() int64 { return 3 << 30 }
	s.StorageMax = 4 << 30
	if ContentBytes(32769) != 2<<30 {
		t.Fatal("palier de 2 Gio :", ContentBytes(32769))
	}
	if _, _, err := s.createAny(newKeys().req(32769, 1, 1)); !errors.Is(err, ErrFull) {
		t.Fatal("palier de 2 Gio :", err)
	}
	if _, _, err := s.createAny(newKeys().req(1, 1, 1)); err != nil {
		t.Fatal("petit palier :", err)
	}
	id, _, err := s.createAny(newKeys().req(80, 1, 1))
	if err != nil {
		t.Fatal(err)
	}
	used, err := s.Blobs.UsedBytes()
	if err != nil {
		t.Fatal(err)
	}
	// Sans l'usage du salon, l'agrandissement tiendrait largement. Un agrandissement n'entre
	// pas dans la réserve des nouveaux venus (StorageLimit) : plus petit StorageMax
	// dont la part hors réserve suffit.
	need := 3<<30 + used + totalSize(160) - totalSize(80)
	s.StorageMax = need * StorageReserve / (StorageReserve - 1)
	for StorageLimit(s.StorageMax-1, false) >= need {
		s.StorageMax--
	}
	for StorageLimit(s.StorageMax, false) < need {
		s.StorageMax++
	}
	s.StorageMax--
	if err := s.Grow(id, 160); !errors.Is(err, ErrFull) {
		t.Fatal("agrandissement :", err)
	}
	s.StorageMax++
	if err := s.Grow(id, 160); err != nil {
		t.Fatal("agrandissement juste :", err)
	}
}

// UsedShares n'inclut jamais ExtraUsed (le salon compte
// les partages par elle : aucun double compte) ; un téléchargement de partage reste servi
// pendant que le salon remplit le disque (seules les créations sont refusées).
func TestUsedSharesSansSalon(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 2)
	blobs, err := s.Blobs.UsedBytes()
	if err != nil {
		t.Fatal(err)
	}
	s.ExtraUsed = func() int64 { return s.StorageMax } // salon plein
	if u, err := s.UsedShares(); err != nil || u != blobs || u != totalSize(1) {
		t.Fatal("UsedShares :", u, err, blobs)
	}
	if _, _, err := s.createAny(newKeys().req(1, 1, 1)); !errors.Is(err, ErrFull) {
		t.Fatal("création pendant que le salon est plein :", err)
	}
	open, _, err := s.Unlock(id, k.acces, k.preuve)
	if err != nil {
		t.Fatal("ouverture pendant que le salon est plein :", err)
	}
	seg, err := s.OpenSegment(id, 0, open)
	if err != nil {
		t.Fatal("téléchargement pendant que le salon est plein :", err)
	}
	seg.Close()
}

// Réserve de stockage des nouveaux venus. Une création d'un auteur
// qui a déjà créé aujourd'hui (Returning) s'arrête à 7/8 de StorageMax ; un nouveau venu peut
// encore créer dans le dernier huitième.
func TestReserveStockageNouveauxVenus(t *testing.T) {
	s, _ := newSvc(t)
	s.StorageMax = 8 * totalSize(80)
	for range 7 {
		r := newKeys().req(80, 1, 1)
		r.Returning = true
		if _, _, err := s.createAny(r); err != nil {
			t.Fatal(err)
		}
	}
	r := newKeys().req(80, 1, 1)
	r.Returning = true
	if _, _, err := s.createAny(r); !errors.Is(err, ErrFull) {
		t.Fatal("réserve prise par un auteur déjà venu :", err)
	}
	if _, _, err := s.createAny(newKeys().req(80, 1, 1)); err != nil {
		t.Fatal("nouveau venu refusé :", err)
	}
}
