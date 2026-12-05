package share

import (
	"bytes"
	"encoding/json"
	"os"
	"testing"
)

// Empaquetage contigu (décision du propriétaire du 6 décembre 2026, campagne d'essais, n° 23 ;
// spec §41.14) : le client place tout élément bout à bout, à cheval sur des segments. Le serveur
// ne connaît ni les éléments ni leur place : il acceptait déjà toute plage d'un segment
// (PutChunks). Ces tests le prouvent sur les vecteurs communs engine/vectors/v8-empaquetage.json
// et sur un envoi comme celui du client.

type v8 struct {
	DataChunks map[string]int `json:"data_chunks"`
	Pieces     []struct {
		Size   int64  `json:"size"`
		First  int    `json:"first"`
		Palier string `json:"palier"`
		Pieces []struct {
			Seg, From, Chunks int
		} `json:"pieces"`
		Error string `json:"error"`
	} `json:"pieces"`
}

func TestEmpaquetageVecteurs(t *testing.T) {
	raw, err := os.ReadFile("../../../engine/vectors/v8-empaquetage.json")
	if err != nil {
		t.Fatal(err)
	}
	var v v8
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	// Morceaux de données d'une formule : son plus grand palier moins le morceau du manifeste.
	for nom, d := range v.DataChunks {
		if tierDe[nom].MaxBucket()-1 != d {
			t.Fatal("morceaux de données", nom, d)
		}
	}
	// Toute plage d'un vecteur est une plage que PutChunks accepte (dans un segment, au plus
	// 64 morceaux), dans le plus grand palier de la formule.
	n := 0
	for _, c := range v.Pieces {
		top := tierDe[c.Palier].MaxBucket()
		for _, p := range c.Pieces {
			if p.Seg < 0 || p.Seg >= SegmentCount(top) || p.From < 0 || p.Chunks < 1 || p.From+p.Chunks > chunksIn(top, p.Seg) {
				t.Fatalf("plage %+v de %+v hors du palier %d", p, c, top)
			}
			n++
		}
	}
	if n < 1000 {
		t.Fatal("trop peu de plages", n)
	}
}

// Comme le client : a (morceau 0), b (morceaux 1 à 129 : segment 0 partagé, segment 1 entier,
// 2 morceaux du segment 2), c (morceaux 130 et 131). Finalisé au palier puis à la taille réelle :
// données gardées à leur place. Puis b retiré : son segment 1 effacé, ses plages des segments
// partagés remplacées d'aléa (Void) ; a et c intacts.
func TestEmpaquetageContigu(t *testing.T) {
	envoyer := func(t *testing.T, s *Service, id string) {
		t.Helper()
		for _, p := range []struct {
			n, from, k int
			fill       byte
		}{{0, 0, 1, 0xA1}, {0, 1, 63, 0xB2}, {1, 0, 64, 0xB2}, {2, 0, 2, 0xB2}, {2, 2, 2, 0xC3}} {
			var err error
			if p.from == 0 && p.k == SegChunks {
				err = s.PutSegment(id, p.n, segBody(400, p.n, p.fill))
			} else {
				err = s.PutChunks(id, p.n, p.from, chunkBody(p.n, p.from, p.k, p.fill))
			}
			if err != nil {
				t.Fatalf("plage %+v : %v", p, err)
			}
		}
	}
	verifier := func(t *testing.T, b []byte, bucket int, bGarde bool) {
		t.Helper()
		want := func(n, c int, fill byte, ok bool) {
			if got := bytes.Equal(chunkAt(b, bucket, n, c), bytes.Repeat([]byte{fill}, ChunkCT)); got != ok {
				t.Fatalf("segment %d, morceau %d : %v, attendu %v", n, c, got, ok)
			}
		}
		want(0, 0, 0xA1, true)
		for _, nc := range [][2]int{{0, 1}, {0, 63}, {1, 0}, {1, 63}, {2, 0}, {2, 1}} {
			want(nc[0], nc[1], 0xB2, bGarde)
		}
		want(2, 2, 0xC3, true)
		want(2, 3, 0xC3, true)
	}
	for _, b := range []int{400, 133} { // palier canonique, puis taille réelle (D42-99)
		s, _ := newSvc(t)
		id, _, err := s.createAny(newKeys().req(400, 1, 1))
		if err != nil {
			t.Fatal(err)
		}
		envoyer(t, s, id)
		if _, err := s.Finalize(id, draftFin(id, b)); err != nil {
			t.Fatal(b, err)
		}
		f := fileBytes(t, s, id)
		if int64(len(f)) != totalSize(b) {
			t.Fatal("taille", len(f))
		}
		verifier(t, f, b, true)
	}

	s, _ := newSvc(t)
	id, _, err := s.createAny(newKeys().req(400, 1, 1))
	if err != nil {
		t.Fatal(err)
	}
	envoyer(t, s, id)
	if err := s.Erase(id, 1, 2); err != nil {
		t.Fatal(err)
	}
	r := draftFin(id, 400)
	r.Void = [][2]int{{1, 64}, {128, 130}}
	if _, err := s.Finalize(id, r); err != nil {
		t.Fatal(err)
	}
	f := fileBytes(t, s, id)
	verifier(t, f, 400, false)
	if !mostlyRandom(chunkAt(f, 400, 1, 0)) || !mostlyRandom(chunkAt(f, 400, 0, 1)) || !mostlyRandom(chunkAt(f, 400, 2, 0)) {
		t.Fatal("place de b non remplie d'aléa")
	}
}
