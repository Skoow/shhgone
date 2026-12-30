package segments

import "testing"

func TestTailles(t *testing.T) {
	if SegmentCount(16385) != 257 || SegmentCount(4000) != 63 || SegmentCount(8000) != 125 {
		t.Fatal("SegmentCount")
	}
	if SegmentSize(16385, 255) != 64*65552 || SegmentSize(16385, 256) != 65552 || SegmentSize(4000, 62) != 32*65552 || SegmentSize(8000, 124) != 64*65552 {
		t.Fatal("SegmentSize")
	}
	if TotalSize(32769) != 2148073536 || TotalSize(16385) != 48+16385*65552 || SegOffset(16385, 256) != 48+256*64*65552 {
		t.Fatal("TotalSize, SegOffset")
	}
	// 81 921 : plus grand fichier de la messagerie (5 Gio).
	for _, b := range []int{1, 16, 64, 65, 80, 160, 400, 1600, 8000, 16385, 32769, 81921} {
		var total int64
		for n := 0; n < SegmentCount(b); n++ {
			if SegOffset(b, n) != total {
				t.Fatal("offset", b, n)
			}
			total += int64(SegmentSize(b, n))
		}
		if total != TotalSize(b) {
			t.Fatal(b, total)
		}
		last := SegmentCount(b) - 1
		if got, want := ReadBudget(b), 2*total+int64(SegmentSize(b, 0))+int64(SegmentSize(b, last)); got != want {
			t.Fatalf("budget de %d morceaux : %d, attendu %d", b, got, want)
		}
	}
}
