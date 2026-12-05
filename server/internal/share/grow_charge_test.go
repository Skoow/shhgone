package share

import (
	"errors"
	"io"
	"reflect"
	"testing"
)

// Le débit du quota d'un agrandissement se fait dans Grow, sous la réservation
// de l'envoi (claimFinalize), avec l'ancien palier lu au même moment : jamais rendu à partir
// d'un palier lu plus tôt, jamais débité pour une demande refusée d'avance.
func TestGrowChargedChargesUnderClaim(t *testing.T) {
	newDraft := func(t *testing.T) (*Service, string) {
		s, _ := newSvc(t)
		id, _, err := s.createAny(newKeys().req(80, 1, 1))
		if err != nil {
			t.Fatal(err)
		}
		return s, id
	}
	bucketOf := func(t *testing.T, s *Service, id string) int {
		b, err := s.UploadBucket(id)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	t.Run("accepté : un seul débit, au nouveau palier", func(t *testing.T) {
		s, id := newDraft(t)
		var calls []int
		err := s.GrowCharged(id, 160, func(b int) error { calls = append(calls, b); return nil })
		if err != nil || !reflect.DeepEqual(calls, []int{160}) || bucketOf(t, s, id) != 160 {
			t.Fatal(err, calls)
		}
	})
	t.Run("demande refusée d'avance : aucun débit", func(t *testing.T) {
		s, id := newDraft(t)
		for _, b := range []int{16, 81, 800, 32769} { // plus petit, hors paliers, au-delà de la marge
			calls := 0
			if err := s.GrowCharged(id, b, func(int) error { calls++; return nil }); !errors.Is(err, ErrBadRequest) || calls != 0 {
				t.Fatal(b, err, calls)
			}
		}
	})
	t.Run("égal : grow rejoué, aucun débit (D42-31)", func(t *testing.T) {
		s, id := newDraft(t)
		calls := 0
		if err := s.GrowCharged(id, 80, func(int) error { calls++; return nil }); err != nil || calls != 0 || bucketOf(t, s, id) != 80 {
			t.Fatal(err, calls)
		}
	})
	t.Run("quota refusé : rien ne change", func(t *testing.T) {
		s, id := newDraft(t)
		quota := errors.New("quota")
		if err := s.GrowCharged(id, 160, func(int) error { return quota }); !errors.Is(err, quota) {
			t.Fatal(err)
		}
		if bucketOf(t, s, id) != 80 || int64(len(fileBytes(t, s, id))) != totalSize(80) {
			t.Fatal("agrandi malgré le refus du quota")
		}
	})
	t.Run("échec après le débit : rendu à l'ancien palier", func(t *testing.T) {
		s, id := newDraft(t)
		s.StorageMax = totalSize(80) + 10
		var calls []int
		err := s.GrowCharged(id, 160, func(b int) error { calls = append(calls, b); return nil })
		if !errors.Is(err, ErrFull) || !reflect.DeepEqual(calls, []int{160, 80}) {
			t.Fatal(err, calls)
		}
	})
	t.Run("un autre agrandissement pendant le débit : ErrBusy, sans débit", func(t *testing.T) {
		s, id := newDraft(t)
		in, out := make(chan struct{}), make(chan struct{})
		done := make(chan error, 1)
		go func() {
			done <- s.GrowCharged(id, 160, func(int) error { close(in); <-out; return nil })
		}()
		<-in
		calls := 0
		for _, b := range []int{16, 160, 400} {
			if err := s.GrowCharged(id, b, func(int) error { calls++; return nil }); !errors.Is(err, ErrBusy) {
				t.Fatal(b, err)
			}
		}
		close(out)
		if err := <-done; err != nil || calls != 0 || bucketOf(t, s, id) != 160 {
			t.Fatal(err, calls)
		}
	})
}

// Un brouillon réservé d'emblée à un grand palier ne peut pas être finalisé
// à ce palier sans y avoir rien envoyé (le serveur écrirait jusqu'à 2 Gio d'aléa pour rien) :
// le palier final ne dépasse pas ce que les segments reçus justifient, avec la même marge que
// Grow (growLimit), et l'aléa ne dépasse pas padAllowed des morceaux reçus (D42-6). Le vrai
// client finalise au plus petit palier qui contient son dernier morceau envoyé, toujours sous
// ces bornes (amplify_test.go).
func TestFinalizeDraftBoundedByReceivedSegments(t *testing.T) {
	fills := func(t *testing.T) *int64 {
		var n int64
		orig := fillWrite
		fillWrite = func(w io.WriterAt, off int64, b []byte) error {
			n += int64(len(b))
			return orig(w, off, b)
		}
		t.Cleanup(func() { fillWrite = orig })
		return &n
	}
	t.Run("rien reçu : grand palier refusé, sans rien écrire", func(t *testing.T) {
		s, _ := newSvc(t)
		n := fills(t)
		id, _, err := s.createAny(newKeys().req(4000, 1, 1))
		if err != nil {
			t.Fatal(err)
		}
		for _, b := range []int{4000, 1600, 800} {
			if _, err := s.Finalize(id, draftFin(id, b)); !errors.Is(err, ErrBadRequest) {
				t.Fatal(b, err)
			}
		}
		if *n != 0 || stateOf(t, s, id) != "uploading" {
			t.Fatal("aléa écrit pour une finalisation refusée :", *n)
		}
		// Sous la marge (3 segments au-delà du dernier reçu, ici aucun) : accepté.
		if _, err := s.Finalize(id, draftFin(id, 160)); err != nil {
			t.Fatal(err)
		}
	})
	t.Run("dernier morceau reçu seul : aléa borné par les morceaux reçus (D42-6)", func(t *testing.T) {
		s, _ := newSvc(t)
		n := fills(t)
		id, _, err := s.createAny(newKeys().req(4000, 1, 1))
		if err != nil {
			t.Fatal(err)
		}
		// Un petit élément au segment 20 (morceaux 1280 à 1282) : palier 1600 sous la marge de
		// Grow, mais 1 596 morceaux d'aléa pour 3 reçus.
		if err := s.PutChunks(id, 20, 0, chunkBody(20, 0, 3, 7)); err != nil {
			t.Fatal(err)
		}
		if _, err := s.Finalize(id, draftFin(id, 4000)); !errors.Is(err, ErrBadRequest) {
			t.Fatal("au-delà de la marge", err)
		}
		if _, err := s.Finalize(id, draftFin(id, 1600)); !errors.Is(err, ErrIncomplete) {
			t.Fatal("aléa au-delà de la borne", err)
		}
		if *n != 0 || stateOf(t, s, id) != "uploading" {
			t.Fatal("aléa écrit pour une finalisation refusée :", *n)
		}
	})
}

// D42-97 : jetons de 10 Mio comptés en octets (10 Mio n'est pas un multiple du segment de 4 Mio).
func TestJetonsAuSegmentPres(t *testing.T) {
	for _, c := range []struct{ top, jetons int }{
		{0, 1}, {1, 1}, {2, 1}, {3, 2}, {5, 2}, {6, 3}, {25, 10}, {26, 11},
		// 2,03 Gio envoyés (520 segments, 2 080 Mio) : 208 jetons, 2,03 Go décomptés.
		{520, 208},
		{2560, 1024}, {5120, 2048},
	} {
		if got := JetonsPour(c.top); got != c.jetons {
			t.Fatal("JetonsPour", c.top, got, c.jetons)
		}
		if c.top > 0 && (!Couvert(c.top-1, c.jetons) || Couvert(c.top-1, c.jetons-1)) {
			t.Fatal("Couvert", c.top, c.jetons)
		}
	}
	if Couvert(-1, 5) || Couvert(0, 0) {
		t.Fatal("Couvert hors bornes")
	}
}

// D42-85, D42-97 : un envoi payant paie ses segments, pas son palier. Le jeton de la création
// (10 Mio) couvre les 2 premiers segments (8 Mio ; le troisième finirait à 12 Mio) ; au-delà, rien
// n'est écrit sans Payer (*NonPaye, avec ce qui manque) ; agrandir ne coûte rien ; Payer est borné
// (1 à 100, total au plus MaxJetons, jamais pour un envoi gratuit) et ne change rien si la
// dépense échoue.
func TestEnvoiPayantParSegments(t *testing.T) {
	s, _ := newSvc(t)
	s.Blobs.CreuxPourTests = true
	r := newKeys().req(400, 24, 1)
	r.Tier = Plus
	id, _, err := s.create(r, validCreate)
	if err != nil {
		t.Fatal(err)
	}
	if s.Payes(id) != 1 || OctetsParJeton != 10<<20 || JetonsParPaiement != 100 || Plus.MaxJetons() != 1024 || Pro.MaxJetons() != 2048 || Gratuit.MaxJetons() != 0 {
		t.Fatal("jetons de départ ou bornes", s.Payes(id), OctetsParJeton, Plus.MaxJetons(), Pro.MaxJetons())
	}
	morceau := make([]byte, ChunkCT)
	var np *NonPaye
	// Le jeton de la création : segments 0 et 1 (8 Mio) ; le segment 2 finirait à 12 Mio.
	if err := s.PutChunks(id, 1, 0, morceau); err != nil {
		t.Fatal("segment 1 couvert par le jeton de la création", err)
	}
	if err := s.PutChunks(id, 2, 0, morceau); !errors.As(err, &np) || np.Manque != 1 {
		t.Fatal("segment 2 sans payer", err)
	}
	refus := errors.New("refus")
	var vu Tier
	if _, err := s.Payer(id, 1, func(t Tier) (func(), error) { vu = t; return nil, refus }); !errors.Is(err, refus) || vu != Plus || s.Payes(id) != 1 {
		t.Fatal("dépense refusée", err, vu, s.Payes(id))
	}
	paye := func(n int) (int, error) { return s.Payer(id, n, func(Tier) (func(), error) { return func() {}, nil }) }
	for _, n := range []int{0, -1, JetonsParPaiement + 1} {
		if _, err := paye(n); !errors.Is(err, ErrBadRequest) {
			t.Fatal("nombre hors bornes accepté", n, err)
		}
	}
	// 10 jetons : 100 Mio, segments 0 à 24.
	if total, err := paye(9); err != nil || total != 10 {
		t.Fatal(total, err)
	}
	b := 400
	for _, next := range []int{800, 1600, 4000} { // agrandir ne coûte aucun jeton
		if err := s.PutChunks(id, min((b-1)/SegChunks-1, 24), 0, morceau); err != nil {
			t.Fatal(b, err)
		}
		if err := s.GrowCharged(id, next, nil); err != nil {
			t.Fatal(next, err)
		}
		b = next
	}
	if s.Payes(id) != 10 {
		t.Fatal("agrandir a coûté des jetons", s.Payes(id))
	}
	if err := s.PutChunks(id, 24, 0, morceau); err != nil {
		t.Fatal("segment 24 payé refusé", err)
	}
	if err := s.PutChunks(id, 25, 0, morceau); !errors.As(err, &np) || np.Manque != 1 {
		t.Fatal("segment 25 sans payer", err)
	}
	// Segment 60 : 244 Mio, 25 jetons.
	if err := s.PutChunks(id, 60, 0, morceau); !errors.As(err, &np) || np.Manque != 15 {
		t.Fatal("segment 60 sans payer", err)
	}
	if err := s.PutSegment(id, 30, make([]byte, SegmentSize(4000, 30))); !errors.As(err, &np) {
		t.Fatal("segment entier sans payer", err)
	}
	if _, top := s.received(id); top != 25 {
		t.Fatal("écrit sans être payé : top", top)
	}
	// 11 jetons : 110 Mio, jusqu'au segment 26 (108 Mio) ; le segment 27 (112 Mio) non.
	if total, err := paye(1); err != nil || total != 11 {
		t.Fatal(total, err)
	}
	for _, n := range []int{25, 26} {
		if err := s.PutChunks(id, n, 0, morceau); err != nil {
			t.Fatal("segment payé refusé", n, err)
		}
	}
	if err := s.PutChunks(id, 27, 0, morceau); !errors.As(err, &np) || np.Manque != 1 {
		t.Fatal("segment 27 avec 11 jetons", err)
	}
	for s.Payes(id)+100 <= Plus.MaxJetons() {
		if _, err := paye(100); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := paye(Plus.MaxJetons() - s.Payes(id) + 1); !errors.Is(err, ErrBadRequest) {
		t.Fatal("payé au-delà de la plus grande taille Plus", s.Payes(id), err)
	}
	if total, err := paye(Plus.MaxJetons() - s.Payes(id)); err != nil || total != 1024 {
		t.Fatal(total, err)
	}
	// Envoi gratuit : aucun paiement, aucune borne de jetons sur ses segments.
	g, _, err := s.create(newKeys().req(400, 24, 1), validCreate)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Payer(g, 1, func(Tier) (func(), error) { t.Fatal("dépense d'un envoi gratuit"); return nil, nil }); !errors.Is(err, ErrBadRequest) {
		t.Fatal(err)
	}
	if s.Payes(g) != 0 {
		t.Fatal(s.Payes(g))
	}
	if _, err := s.Payer("inconnu", 1, nil); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
}
