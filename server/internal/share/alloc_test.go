package share

import (
	"io"
	"runtime"
	"testing"
)

// Un seul tampon pour toutes les plages d'aléa, à la taille de la plus grande et plafonné à
// fillChunk : un morceau (trou d'un petit élément retiré) n'alloue pas 4 Mio, plusieurs grands
// trous n'en allouent pas chacun autant.
func TestFillRangesUnSeulTampon(t *testing.T) {
	s, _ := newSvc(t)
	id, _, err := s.createAny(newKeys().req(160, 1, 1))
	if err != nil {
		t.Fatal(err)
	}
	var sizes []int
	orig := fillWrite
	fillWrite = func(w io.WriterAt, off int64, b []byte) error {
		sizes = append(sizes, len(b))
		return orig(w, off, b)
	}
	defer func() { fillWrite = orig }()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	const rounds = 8
	for i := 0; i < rounds; i++ {
		if err := s.fillRanges(id, [][2]int64{{Header, Header + ChunkCT}}); err != nil {
			t.Fatal(err)
		}
	}
	runtime.ReadMemStats(&after)
	if got := (after.TotalAlloc - before.TotalAlloc) / rounds; got > 1<<20 {
		t.Fatalf("fillRanges d'un morceau (%d octets) alloue %d octets par appel", ChunkCT, got)
	}
	// Une grande plage reste écrite par tranches de fillChunk au plus, sans rien omettre.
	sizes = nil
	const big = 2*fillChunk + 123
	if err := s.fillRanges(id, [][2]int64{{Header, Header + big}}); err != nil {
		t.Fatal(err)
	}
	if len(sizes) != 3 || sizes[0] != fillChunk || sizes[1] != fillChunk || sizes[2] != 123 {
		t.Fatal("tranches", sizes)
	}
	// Trois grands trous : un tampon de fillChunk, pas trois.
	sizes = nil
	runtime.ReadMemStats(&before)
	if err := s.fillRanges(id, [][2]int64{{0, fillChunk}, {fillChunk, 2 * fillChunk}, {2 * fillChunk, 2*fillChunk + 5}}); err != nil {
		t.Fatal(err)
	}
	runtime.ReadMemStats(&after)
	if got := after.TotalAlloc - before.TotalAlloc; got > fillChunk+1<<20 {
		t.Fatalf("trois trous : %d octets alloués", got)
	}
	if len(sizes) != 3 || sizes[0] != fillChunk || sizes[1] != fillChunk || sizes[2] != 5 {
		t.Fatal("trous", sizes)
	}
	// Aucune plage, ou une plage vide : aucune écriture.
	sizes = nil
	if err := s.fillRanges(id, nil); err != nil || len(sizes) != 0 {
		t.Fatal(err, sizes)
	}
	if err := s.fillRanges(id, [][2]int64{{100, 100}}); err != nil || len(sizes) != 0 {
		t.Fatal(err, sizes)
	}
}
