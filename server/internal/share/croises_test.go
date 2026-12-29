package share

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"os"
	"reflect"
	"testing"
	"time"
)

// partageCroise : ce que l'essai sait d'un partage.
type partageCroise struct {
	k       keys
	id      string
	bucket  int
	envoi   bool
	recu    map[int]byte // morceau → octet acquitté
	opens   int
	prises  int
	octrois map[int]string
	exp     time.Time
	mort    bool
	refaits int
}

func (p *partageCroise) verifier(t *testing.T, s *Service, ou string) {
	t.Helper()
	b := fichier(t, s, p.id)
	for c, x := range p.recu {
		if c == 0 || c == p.bucket-1 {
			continue // en-tête et manifeste, réécrits
		}
		if got := chunkAt(b, p.bucket, c/SegChunks, c%SegChunks); !bytes.Equal(got, bytes.Repeat([]byte{x}, ChunkCT)) {
			t.Fatalf("%s : morceau %d acquitté perdu (palier %d)", ou, c, p.bucket)
		}
	}
}

// Actions au hasard (graine fixe) sur quelques partages, plantages compris : un morceau acquitté n'est jamais
// perdu, un compteur d'ouvertures ne bouge pas au redémarrage, un octroi rendu revient, un partage effacé ou
// échu n'est plus servi, et tout revient à zéro à la fin.
func TestCroisesPartageAleatoire(t *testing.T) {
	for g := uint64(1); g <= 10; g++ {
		t.Run(fmt.Sprint(g), func(t *testing.T) { partageAleatoire(t, g, 90) })
	}
}

func partageAleatoire(t *testing.T, graine uint64, pas int) {
	r := rand.New(rand.NewPCG(graine, 7))
	b, s := nouveauBanc(t)
	var ps []*partageCroise
	vivant := func(envoi bool) *partageCroise {
		var l []*partageCroise
		for _, p := range ps {
			if !p.mort && p.envoi == envoi {
				l = append(l, p)
			}
		}
		if len(l) == 0 {
			return nil
		}
		return l[r.IntN(len(l))]
	}
	photo := func() map[string]any {
		m := map[string]any{}
		for _, p := range ps {
			st, err := s.Status(p.k.gestion)
			m[p.id+"/etat"] = fmt.Sprint(st, err)
			me, err := s.Meta(p.k.acces)
			m[p.id+"/meta"] = fmt.Sprintf("%+v %v", me, err)
			for n, o := range p.octrois {
				if p.mort {
					continue // grâce d'un partage effacé : en mémoire seulement, voulu
				}
				_, ok := s.verifyGrant(p.id, o)
				m[fmt.Sprint(p.id, "/octroi", n)] = ok
			}
		}
		u, err := s.Blobs.UsedBytes()
		m["octets"] = fmt.Sprint(u, err)
		return m
	}
	var journal []string
	note := func(f string, a ...any) { journal = append(journal, fmt.Sprintf(f, a...)) }
	defer func() {
		if t.Failed() {
			for _, l := range journal {
				t.Log(l)
			}
		}
	}()
	for i := range pas {
		// Rien d'effacé n'est encore servi, rien de vivant n'a disparu.
		for _, p := range ps {
			if !p.envoi && !b.c.Now().Before(p.exp) {
				p.mort = true
			}
			_, err := s.Status(p.k.gestion)
			if p.mort != errors.Is(err, ErrNotFound) {
				t.Fatalf("pas %d : partage %s mort=%v, Status : %v", i, p.id, p.mort, err)
			}
		}
		switch a := r.IntN(20); {
		case a < 3:
			p := &partageCroise{k: newKeys(), bucket: []int{1, 16, 80}[r.IntN(3)], envoi: true, recu: map[int]byte{}, octrois: map[int]string{}}
			p.id = creerRepris(t, s, p.k, p.bucket, Gratuit)
			ps = append(ps, p)
			note("%d créer %s palier %d", i, p.id, p.bucket)
		case a < 8: // morceaux ou segment entier
			p := vivant(true)
			if p == nil {
				continue
			}
			n := r.IntN(SegmentCount(p.bucket))
			x := byte(1 + r.IntN(250))
			from, k := 0, chunksIn(p.bucket, n)
			if (n+1)*SegChunks >= p.bucket {
				k-- // jamais le morceau du manifeste, comme le client
			}
			if k <= 0 {
				continue
			}
			if k == chunksIn(p.bucket, n) && r.IntN(2) == 0 {
				if err := s.PutSegment(p.id, n, segBody(p.bucket, n, x)); err != nil {
					t.Fatal(i, err)
				}
			} else {
				from = r.IntN(k)
				k = 1 + r.IntN(k-from)
				if err := s.PutChunks(p.id, n, from, chunkBody(n, from, k, x)); err != nil {
					t.Fatal(i, err)
				}
			}
			for c := range k {
				p.recu[n*SegChunks+from+c] = x
			}
			note("%d reçu %s segment %d [%d,+%d)", i, p.id, n, from, k)
		case a == 8:
			p := vivant(true)
			if p == nil {
				continue
			}
			nb := map[int]int{1: 16, 16: 80, 80: 160}[p.bucket]
			err := s.Grow(p.id, nb)
			if nb == 0 {
				continue
			}
			if err != nil {
				t.Fatal(i, err)
			}
			p.bucket = nb
			note("%d agrandir %s %d", i, p.id, nb)
		case a == 9:
			p := vivant(true)
			if p == nil {
				continue
			}
			n := r.IntN(SegmentCount(p.bucket))
			if err := s.Erase(p.id, n, n+1); err != nil {
				t.Fatal(i, err)
			}
			for c := range SegChunks {
				delete(p.recu, n*SegChunks+c)
			}
			note("%d effacer %s segment %d", i, p.id, n)
		case a < 12:
			p := vivant(true)
			if p == nil {
				continue
			}
			f := draftFin(p.id, p.bucket)
			f.MaxOpens, f.TTLHours = 1+r.IntN(3), []int{1, 6}[r.IntN(2)]
			d, err := s.Finalize(p.id, f)
			if err != nil {
				t.Fatal(i, err)
			}
			p.envoi, p.opens, p.exp = false, f.MaxOpens, b.c.Now().Add(d)
			note("%d finaliser %s ouvertures %d", i, p.id, p.opens)
			p.verifier(t, s, "finalisé")
		case a < 15: // ouvrir ou rouvrir, puis lire
			p := vivant(false)
			if p == nil {
				continue
			}
			g := ""
			if len(p.octrois) > 0 && r.IntN(2) == 0 {
				for _, x := range p.octrois {
					g = x
				}
			}
			o, err := s.UnlockGrant(p.id, p.k.acces, p.k.preuve, g)
			note("%d ouvrir %s retour=%v → %d %v", i, p.id, g != "", o.N, err)
			if g == "" && p.prises == p.opens {
				if err == nil {
					t.Fatalf("pas %d : ouverture de trop", i)
				}
				continue
			}
			if g != "" && errors.Is(err, ErrBudget) {
				continue
			}
			if err != nil {
				t.Fatalf("pas %d : %v", i, err)
			}
			if g == "" {
				p.prises++
				p.octrois[o.N] = o.Grant
			}
			n := r.IntN(SegmentCount(p.bucket))
			seg, err := s.OpenSegment(p.id, n, o.N)
			if errors.Is(err, ErrBudget) {
				continue
			}
			if err != nil {
				t.Fatalf("pas %d lecture : %v", i, err)
			}
			got, err := io.ReadAll(seg)
			seg.Close()
			if err != nil || len(got) != SegmentSize(p.bucket, n) {
				t.Fatalf("pas %d lecture : %d octets %v", i, len(got), err)
			}
		case a == 15:
			p := vivant(false)
			if r.IntN(2) == 0 {
				p = vivant(true)
			}
			if p == nil {
				continue
			}
			if err := s.DestroyManaged(p.k.gestion); err != nil {
				t.Fatal(i, err)
			}
			p.mort = true
			note("%d détruire %s", i, p.id)
		case a == 16:
			d := time.Duration(1+r.IntN(20)) * time.Minute
			b.c.Add(d)
			// Un envoi vivant garde sa page ouverte.
			for _, p := range ps {
				if !p.mort && p.envoi {
					if err := s.Keep(p.id); err != nil && !errors.Is(err, ErrNotFound) {
						t.Fatal(i, err)
					} else if err != nil {
						p.mort = true
					}
				}
			}
			note("%d horloge +%v", i, d)
		case a == 17:
			if _, err := s.Sweep(); err != nil {
				t.Fatal(i, err)
			}
			note("%d ménage", i)
		default:
			if r.IntN(2) == 0 {
				if err := s.RangerLectures(); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := s.Sweep(); err != nil {
				t.Fatal(err)
			}
			avant := photo()
			s = b.redemarrer(t, s)
			note("%d redémarrage", i)
			for k, v := range photo() {
				if !reflect.DeepEqual(avant[k], v) {
					t.Fatalf("pas %d : %s avant %v, après %v", i, k, avant[k], v)
				}
			}
			for _, p := range ps {
				if p.mort {
					continue
				}
				if p.envoi { // comme la page qui revient
					x, err := s.Resume(p.k.gestion)
					if err != nil || x.Bucket != p.bucket {
						t.Fatalf("pas %d : reprise %+v %v", i, x, err)
					}
				}
				p.verifier(t, s, "redémarrage")
			}
		}
	}
	for range 3 {
		b.c.Add(48 * time.Hour)
		if _, err := s.Sweep(); err != nil {
			t.Fatal(err)
		}
	}
	for _, q := range []string{"shares", "shares_envoi", "shares_ouvertures"} {
		var n int
		if err := s.DB.QueryRow("SELECT count(*) FROM " + q).Scan(&n); err != nil || n != 0 {
			t.Errorf("%s : %d lignes à la fin (%v)", q, n, err)
		}
	}
	var ok string
	if err := s.DB.QueryRow("PRAGMA integrity_check").Scan(&ok); err != nil || ok != "ok" {
		t.Error(ok, err)
	}
	if n := s.GrantCount(); n != 0 {
		t.Errorf("%d octrois à la fin", n)
	}
	if n := s.BudgetCount(); n != 0 {
		t.Errorf("%d budgets à la fin", n)
	}
	if n := s.GratuitUtilise(); n != 0 {
		t.Errorf("part gratuite : %d octets à la fin", n)
	}
	s.mem.mu.Lock()
	if len(s.mem.up) != 0 || len(s.mem.part) != 0 {
		t.Errorf("envois en mémoire : %d, %d", len(s.mem.up), len(s.mem.part))
	}
	s.mem.mu.Unlock()
	if n := s.detachedBytes(); n != 0 {
		t.Errorf("%d octets détachés", n)
	}
	es, _ := os.ReadDir(s.Blobs.Dir)
	if len(es) != 0 {
		t.Errorf("%d fichiers à la fin", len(es))
	}
}

// Base qui refuse la plage qui complète un segment : le client renvoie cette plage seule, les précédentes,
// acquittées, sont toujours là.
func TestCroisesPlageFinaleRefusee(t *testing.T) {
	s, _ := newSvc(t)
	id, _, err := s.createAny(newKeys().req(80, 1, 1))
	if err != nil {
		t.Fatal(err)
	}
	if err := s.PutChunks(id, 0, 0, chunkBody(0, 0, 40, 1)); err != nil {
		t.Fatal(err)
	}
	figer := func(oui bool) {
		if _, err := s.DB.Exec(fmt.Sprintf(`PRAGMA query_only=%t`, oui)); err != nil {
			t.Fatal(err)
		}
	}
	figer(true)
	if err := s.PutChunks(id, 0, 40, chunkBody(0, 40, 24, 2)); err == nil {
		t.Fatal("acquittée sans être rangée")
	}
	figer(false)
	if err := s.PutChunks(id, 0, 40, chunkBody(0, 40, 24, 2)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Finalize(id, draftFin(id, 80)); err != nil {
		t.Fatal(err)
	}
	b := fileBytes(t, s, id)
	for _, c := range []int{1, 39, 40, 63} {
		x := byte(1)
		if c >= 40 {
			x = 2
		}
		if !bytes.Equal(chunkAt(b, 80, 0, c), bytes.Repeat([]byte{x}, ChunkCT)) {
			t.Errorf("morceau %d perdu", c)
		}
	}
}
