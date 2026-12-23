package share

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"testing"
)

// D42-99, partages sans bourrage (docs/conception/specs/2026-12-05-sans-bourrage.md) : la
// finalisation accepte la taille réelle calculée par le client (vecteurs communs
// engine/vectors/v7-sans-bourrage.json), ramène le fichier à cette taille, et le budget de
// lecture comme le plafond de sortie se calculent sur elle.

type v7 struct {
	ReadMax   int            `json:"read_max_bucket"`
	MaxBucket map[string]int `json:"max_bucket"`
	Exact     []struct {
		DataEnd int64  `json:"data_end"`
		Palier  string `json:"palier"`
		Bucket  int    `json:"bucket"`
		Error   string `json:"error"`
	} `json:"exact_bucket"`
}

var tierDe = map[string]Tier{"gratuit": Gratuit, "plus": Plus, "pro": Pro}

func TestSansBourrageVecteurs(t *testing.T) {
	raw, err := os.ReadFile("../../../engine/vectors/v7-sans-bourrage.json")
	if err != nil {
		t.Fatal(err)
	}
	var v v7
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	if v.ReadMax != PaidBuckets[len(PaidBuckets)-1] {
		t.Fatal("read_max_bucket", v.ReadMax)
	}
	for nom, b := range v.MaxBucket {
		if tierDe[nom].MaxBucket() != b {
			t.Fatal("plafond de la formule", nom, b)
		}
	}
	base := FinalizeReq{TTLHours: 1, MaxOpens: 1, KdfOps: 3, KdfMem: 64 << 20, Salt: make([]byte, 16),
		ProofV: append([]byte{1}, make([]byte, 31)...), Envelope: make([]byte, EnvelopeLen),
		Header: make([]byte, Header), Tail: make([]byte, ChunkCT)}
	n := 0
	for _, c := range v.Exact {
		tier := tierDe[c.Palier]
		r := base
		switch c.Error {
		case "":
			// Toute taille réelle permise par la formule est acceptée à la finalisation.
			r.Bucket = c.Bucket
			if err := ValidateFinalizeTier(r, tier); err != nil {
				t.Errorf("%+v : %v", c, err)
			}
			n++
		case "trop_gros":
			// La taille réelle qu'aurait ce contenu dépasse la formule : refusée.
			r.Bucket = int((c.DataEnd+65535)/65536) + 1
			if err := ValidateFinalizeTier(r, tier); !errors.Is(err, ErrBadRequest) {
				t.Errorf("%+v accepté", c)
			}
		case "taille_invalide": // entier refusé par le client : le serveur ne reçoit qu'une taille en morceaux
		default:
			t.Errorf("cas inconnu : %+v", c)
		}
	}
	if n < 40 {
		t.Fatal("trop peu de cas", n)
	}
	for _, c := range []struct {
		b  int
		t  Tier
		ok bool
	}{{0, Gratuit, false}, {1, Gratuit, true}, {2, Gratuit, true}, {209, Gratuit, true}, {32769, Gratuit, true},
		{32770, Gratuit, false}, {81921, Plus, true}, {163842, Plus, false}, {327681, Pro, true}, {327682, Pro, false},
		{491521, Pro, false}} {
		if finalAllowed(c.b, c.t) != c.ok {
			t.Errorf("finalAllowed %+v", c)
		}
	}
	// Les réservations restent aux paliers.
	if bucketAllowed(209, Gratuit) || !bucketAllowed(400, Gratuit) {
		t.Fatal("réservation hors palier")
	}
}

// Réservé au palier 160, envoyé (segment 0 plein, 16 morceaux du segment 1), finalisé à sa
// taille réelle de 81 morceaux : fichier ramené à 81 morceaux, données gardées, morceau du
// manifeste au bon endroit, meta et budget de lecture sur 81.
func TestFinalizeSansBourrage(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id, _, err := s.createAny(k.req(160, 1, 1))
	if err != nil {
		t.Fatal(err)
	}
	if err := s.PutSegment(id, 0, segBody(160, 0, 7)); err != nil {
		t.Fatal(err)
	}
	if err := s.PutChunks(id, 1, 0, chunkBody(1, 0, 16, 8)); err != nil {
		t.Fatal(err)
	}
	r := draftFin(id, 81)
	if _, err := s.Finalize(id, r); err != nil {
		t.Fatal(err)
	}
	b := fileBytes(t, s, id)
	if int64(len(b)) != totalSize(81) {
		t.Fatalf("taille %d, attendu %d (taille réelle)", len(b), totalSize(81))
	}
	if !bytes.Equal(b[:Header], r.Header) || !bytes.Equal(b[len(b)-ChunkCT:], r.Tail) {
		t.Fatal("en-tête ou manifeste")
	}
	if !bytes.Equal(chunkAt(b, 81, 0, 5), bytes.Repeat([]byte{7}, ChunkCT)) ||
		!bytes.Equal(chunkAt(b, 81, 1, 15), bytes.Repeat([]byte{8}, ChunkCT)) {
		t.Fatal("données perdues")
	}
	var bucket int
	if err := s.DB.QueryRow(`SELECT bucket FROM shares WHERE id=?`, id).Scan(&bucket); err != nil || bucket != 81 {
		t.Fatal("taille en base", bucket, err)
	}
	m, err := s.Meta(k.acces)
	if err != nil || m.Bucket != 81 || m.Segments != 2 {
		t.Fatalf("meta %+v %v", m, err)
	}
	if ReadBudget(81) != 2*totalSize(81)+int64(SegmentSize(81, 0))+int64(SegmentSize(81, 1)) || ReadBudget(81) >= ReadBudget(160) {
		t.Fatal("budget de lecture sur la taille réelle")
	}
}

// Au-delà de la réservation ou de la formule : refus, même sans bourrage.
func TestFinalizeSansBourrageBornes(t *testing.T) {
	s, _ := newSvc(t)
	id, _, err := s.createAny(newKeys().req(80, 1, 1))
	if err != nil {
		t.Fatal(err)
	}
	if err := s.PutSegment(id, 0, segBody(80, 0, 7)); err != nil {
		t.Fatal(err)
	}
	for _, b := range []int{0, 81, 32770} {
		if _, err := s.Finalize(id, draftFin(id, b)); !errors.Is(err, ErrBadRequest) {
			t.Fatal(b, err)
		}
	}
	if _, err := s.Finalize(id, draftFin(id, 66)); err != nil {
		t.Fatal(err)
	}
	if got := int64(len(fileBytes(t, s, id))); got != totalSize(66) {
		t.Fatal("taille", got)
	}
}
