package share

import (
	"errors"
	"math"
	"testing"
	"time"
)

// D42-104 : les partages gratuits n'occupent pas plus de GratuitPart pour cent du stockage ;
// au-delà, création et agrandissement gratuits sont refusés (ErrGratuitSature) et le payant
// reste servi ; la place est ramenée à la taille finale à la finalisation, rendue à
// l'effacement, et oubliée d'office après la vie la plus longue d'un partage gratuit.
func TestPartGratuite(t *testing.T) {
	s, c := newSvc(t)
	s.GratuitPart = 50
	s.StorageMax = 4*totalSize(160) - 1 // part de 50 % : 2 × palier 160 moins un octet
	if s.gratuitMax() != s.StorageMax/2 {
		t.Fatal("part :", s.gratuitMax())
	}
	a, _, err := s.createAny(newKeys().req(160, 1, 1))
	if err != nil {
		t.Fatal(err)
	}
	if got := s.GratuitUtilise(); got != totalSize(160) {
		t.Fatal("place gratuite après création :", got)
	}
	// Deuxième partage gratuit : la part (2 × palier 160 moins un octet) ne le tient plus.
	if _, _, err := s.createAny(newKeys().req(160, 1, 1)); !errors.Is(err, ErrGratuitSature) {
		t.Fatal("part gratuite dépassée :", err)
	}
	// Un petit partage gratuit tient encore.
	b, _, err := s.createAny(newKeys().req(80, 1, 1))
	if err != nil {
		t.Fatal("petit partage gratuit :", err)
	}
	// Le payant reste servi : la place hors de la part gratuite est à lui.
	p := newKeys().req(160, 24, 1)
	p.Tier = Plus
	if _, _, err := s.createAny(p); err != nil {
		t.Fatal("partage payant refusé :", err)
	}
	if got := s.GratuitUtilise(); got != totalSize(160)+totalSize(80) {
		t.Fatal("un partage payant compté dans la part gratuite :", got)
	}
	// Agrandir un envoi gratuit au-delà de la part : refusé, réservation inchangée.
	if err := s.Grow(b, 160); !errors.Is(err, ErrGratuitSature) {
		t.Fatal("agrandissement gratuit au-delà de la part :", err)
	}
	if got, _ := s.UploadBucket(b); got != 80 {
		t.Fatal("palier changé malgré le refus :", got)
	}
	// Effacé : sa place est rendue.
	if ok, err := s.destroy(a); err != nil || !ok {
		t.Fatal("effacement :", ok, err)
	}
	if got := s.GratuitUtilise(); got != totalSize(80) {
		t.Fatal("place non rendue à l'effacement :", got)
	}
	if err := s.Grow(b, 160); err != nil {
		t.Fatal("agrandissement dans la part :", err)
	}
	if got := s.GratuitUtilise(); got != totalSize(160) {
		t.Fatal("agrandissement non compté :", got)
	}
	// Oubliée d'office après la vie la plus longue d'un partage gratuit.
	c.Add(time.Duration(gratuitVieMax) * time.Second)
	if got := s.GratuitUtilise(); got != 0 {
		t.Fatal("place gardée au-delà de la vie d'un partage gratuit :", got)
	}
}

// Finalisation : la place gratuite suit la taille finale, jusqu'à l'échéance plus la purge.
func TestPartGratuiteFinalisee(t *testing.T) {
	s, c := newSvc(t)
	s.GratuitPart = 50
	id := ready(t, s, newKeys(), 80, 1, 1)
	if got := s.GratuitUtilise(); got != totalSize(80) {
		t.Fatal("place après finalisation :", got)
	}
	s.gratuit.mu.Lock()
	e := s.gratuit.p[id]
	s.gratuit.mu.Unlock()
	if want := ceil15(c.Now().Unix()+3600) + purgeWindow; e.fin != want {
		t.Fatal("échéance de la place :", e.fin, want)
	}
	// Un partage payant finalisé n'est jamais compté.
	p := newKeys().req(80, 24, 1)
	p.Tier = Plus
	idP, segs, err := s.createAny(p)
	if err != nil {
		t.Fatal(err)
	}
	for n := range segs {
		if err := s.PutSegment(idP, n, segBody(80, n, 1)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Finalize(idP, fin(idP)); err != nil {
		t.Fatal(err)
	}
	if got := s.GratuitUtilise(); got != totalSize(80) {
		t.Fatal("payant compté :", got)
	}
}

// Part par défaut : 0 ou hors de 1 à 100 donne GratuitPartDefaut (jamais illimitée par oubli).
func TestPartGratuiteDefaut(t *testing.T) {
	s, _ := newSvc(t)
	for _, part := range []int{0, -5, 101} {
		s.GratuitPart = part
		if s.gratuitMax() != s.StorageMax/2 {
			t.Fatal("part", part, s.gratuitMax())
		}
	}
	if GratuitPartDefaut != 50 {
		t.Fatal(GratuitPartDefaut)
	}
}

// La part est ⌊StorageMax × part / 100⌋ exactement : 100 % donne tout StorageMax (avant, le
// reste de StorageMax / 100 était perdu), sans débordement près de la borne de int64.
func TestPartGratuiteExacte(t *testing.T) {
	s, _ := newSvc(t)
	for _, c := range []struct{ max, part, want int64 }{
		{199, 100, 199}, {199, 50, 99}, {199, 90, 179}, {99, 10, 9}, {1 << 40, 50, 1 << 39},
		{2*(48+16*65552) + 48 + 65552, 100, 2*(48+16*65552) + 48 + 65552},
		{math.MaxInt64, 100, math.MaxInt64}, {math.MaxInt64, 90, 8301034833169298226},
	} {
		s.StorageMax, s.GratuitPart = c.max, int(c.part)
		if got := s.gratuitMax(); got != c.want {
			t.Errorf("%d × %d %% : %d, attendu %d", c.max, c.part, got, c.want)
		}
	}
}
