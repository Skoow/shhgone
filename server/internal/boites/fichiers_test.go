package boites

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/segments"
)

// bancF : banc avec les fichiers ouverts, et une boîte d'un auteur et de deux autres lecteurs.
type bancF struct {
	*banc
	st    *blob.Store
	gele  bool // nouveaux fichiers suspendus
	max   int64
	e     [32]byte
	boite [16]byte
	a     [32]byte // auteur
	b, c  [32]byte
}

func bancFichiers(t testing.TB) *bancF {
	t.Helper()
	f := &bancF{banc: nouveauBanc(t), st: &blob.Store{Dir: filepath.Join(t.TempDir(), "fichiers")}, max: 1 << 40,
		a: alea32(), b: alea32(), c: alea32()}
	f.s = f.service(t, 1<<20)
	f.ouvrirFichiers(t)
	placeLibre(t, f.db)
	f.e, f.boite = f.banc.boite(t, f.a, f.b, f.c)
	return f
}

func (f *bancF) ouvrirFichiers(t testing.TB) {
	t.Helper()
	if err := f.s.OuvrirFichiers(f.st, func() bool { return f.gele }, f.max, espaceFaux); err != nil {
		t.Fatal(err)
	}
}

func id16() (x [16]byte) { rand.Read(x[:]); return x }

func decoupe(morceaux int) [][]byte {
	out := make([][]byte, segments.SegmentCount(morceaux))
	for n := range out {
		out[n] = make([]byte, segments.SegmentSize(morceaux, n))
		rand.Read(out[n])
	}
	return out
}

// envoyer : fichier prêt de l'auteur.
func (f *bancF) envoyer(t testing.TB, morceaux int) ([16]byte, [][]byte) {
	t.Helper()
	id := id16()
	if _, err := f.s.CreerFichier(f.e, f.a, id, morceaux, 1); err != nil {
		t.Fatal(err)
	}
	segs := decoupe(morceaux)
	for n, x := range segs {
		if err := f.s.RecevoirSegment(id, n, x); err != nil {
			t.Fatal(err)
		}
	}
	return id, segs
}

func (f *bancF) lireSeg(id [16]byte, j [32]byte, n int) ([]byte, error) {
	r, err := f.s.LireSegment(context.Background(), id, lecteur(j), n)
	if err != nil {
		return nil, err
	}
	defer r.Close()
	return io.ReadAll(r)
}

// absent : plus rien du fichier, ni en base, ni sur le disque, ni dans la place comptée.
func (f *bancF) absent(t testing.TB, id [16]byte) {
	t.Helper()
	if _, err := os.Stat(filepath.Join(f.st.Dir, nomBlob(id))); !errors.Is(err, os.ErrNotExist) {
		t.Error("fichier encore sur le disque :", err)
	}
	if n := f.compter(t, `SELECT (SELECT count(*) FROM fichiers WHERE fichier=?1) + (SELECT count(*) FROM attendus WHERE fichier=?1)`, id[:]); n != 0 {
		t.Error("lignes restantes :", n)
	}
	if n := f.s.OctetsFichiers(); n != 0 {
		t.Error("place non rendue :", n)
	}
	for _, j := range [][32]byte{f.a, f.b, f.c} {
		if _, err := f.lireSeg(id, j, 0); !errors.Is(err, ErrFichier) {
			t.Error("encore lisible :", err)
		}
		if _, err := f.s.OuvrirFichier(f.boite, j, id); !errors.Is(err, ErrFichier) {
			t.Error("encore ouvert :", err)
		}
	}
}

// Envoi dans le désordre, lecture par chaque attendu, effacement quand le dernier a fini.
func TestFichierEnvoiEtLecture(t *testing.T) {
	f := bancFichiers(t)
	id, segs := id16(), decoupe(130)
	x, err := f.s.CreerFichier(f.e, f.a, id, 130, 1)
	if err != nil || x.Pret || x.Morceaux != 130 || !bytes.Equal(x.Masque, []byte{0}) || x.Lecteur != [32]byte{} {
		t.Fatalf("%+v %v", x, err)
	}
	if f.s.OctetsFichiers() != segments.TotalSize(130) || f.s.Place() != 1<<20+segments.TotalSize(130) {
		t.Fatal("place comptée :", f.s.OctetsFichiers(), f.s.Place())
	}
	for _, n := range []int{2, 0, 1} {
		if _, err := f.s.OuvrirFichier(f.boite, f.b, id); !errors.Is(err, ErrFichier) {
			t.Fatal("visible avant d'être prêt :", err)
		}
		if _, err := f.lireSeg(id, f.b, 2); !errors.Is(err, ErrFichier) {
			t.Fatal("lisible avant d'être prêt :", err)
		}
		if err := f.s.RecevoirSegment(id, n, segs[n]); err != nil {
			t.Fatal(err)
		}
	}
	if err := f.s.RecevoirSegment(id, 0, segs[0]); !errors.Is(err, ErrFichier) {
		t.Fatal("segment accepté sur un fichier prêt :", err)
	}
	if x, err := f.s.OuvrirFichier(f.boite, f.a, id); err != nil || !x.Pret || x.Lecteur != [32]byte{} {
		t.Fatalf("auteur : %+v %v", x, err)
	}
	if _, err := f.lireSeg(id, f.a, 0); !errors.Is(err, ErrFichier) {
		t.Fatal("lu par son auteur :", err)
	}
	for i, j := range [][32]byte{f.b, f.c} {
		if x, err := f.s.OuvrirFichier(f.boite, j, id); err != nil || !x.Pret || x.Lecteur != lecteur(j) || x.Masque != nil {
			t.Fatalf("%+v %v", x, err)
		}
		for n := range segs {
			if b, err := f.lireSeg(id, j, n); err != nil || !bytes.Equal(b, segs[n]) {
				t.Fatal("segment différent", n, err)
			}
		}
		if err := f.s.FinirFichier(f.boite, j, id); err != nil {
			t.Fatal(err)
		}
		if err := f.s.FinirFichier(f.boite, j, id); !errors.Is(err, ErrFichier) {
			t.Fatal("fini deux fois :", err)
		}
		if _, err := f.lireSeg(id, j, 0); !errors.Is(err, ErrFichier) {
			t.Fatal("lisible après la fin :", err)
		}
		if i == 0 && f.s.OctetsFichiers() == 0 {
			t.Fatal("effacé avant le dernier lecteur")
		}
	}
	f.absent(t, id)
}

// fichier_efface_a_la_fin_du_minuteur : le serveur ne voit pas le minuteur ; l'auteur demande
// l'effacement à sa fin, sinon le fichier part au plus tard 7 jours après son dépôt.
func TestFichierEffaceALaFinDuMinuteur(t *testing.T) {
	t.Run("à la demande de l'auteur, jamais relevé", func(t *testing.T) {
		f := bancFichiers(t)
		id, _ := f.envoyer(t, 3)
		if err := f.s.FinirFichier(f.boite, f.a, id); err != nil {
			t.Fatal(err)
		}
		f.absent(t, id)
	})
	t.Run("à la demande de l'auteur, envoi inachevé", func(t *testing.T) {
		f := bancFichiers(t)
		id := id16()
		if _, err := f.s.CreerFichier(f.e, f.a, id, 100, 1); err != nil {
			t.Fatal(err)
		}
		if err := f.s.FinirFichier(f.boite, f.a, id); err != nil {
			t.Fatal(err)
		}
		f.absent(t, id)
		if err := f.s.RecevoirSegment(id, 1, make([]byte, segments.SegmentSize(100, 1))); !errors.Is(err, ErrFichier) {
			t.Fatal(err)
		}
	})
	t.Run("pendant une lecture : coupée", func(t *testing.T) {
		f := bancFichiers(t)
		id, _ := f.envoyer(t, 3)
		r, err := f.s.LireSegment(context.Background(), id, lecteur(f.b), 0)
		if err != nil {
			t.Fatal(err)
		}
		defer r.Close()
		if _, err := io.ReadFull(r, make([]byte, 100)); err != nil {
			t.Fatal(err)
		}
		if err := f.s.FinirFichier(f.boite, f.a, id); err != nil {
			t.Fatal(err)
		}
		if _, err := r.Read(make([]byte, 1)); !errors.Is(err, segments.ErrRevoked) {
			t.Fatal("lecture non coupée :", err)
		}
		f.absent(t, id)
	})
	for _, minutes := range []time.Duration{0, 59} {
		t.Run(fmt.Sprintf("sans demande, %d min : 7 jours au plus", minutes), func(t *testing.T) {
			f := bancFichiers(t)
			f.clk.Add(minutes * time.Minute)
			id, _ := f.envoyer(t, 3)
			f.clk.Add(167*time.Hour - time.Second)
			if err := f.s.PurgerFichiers(); err != nil {
				t.Fatal(err)
			}
			if _, err := f.lireSeg(id, f.b, 0); err != nil {
				t.Fatal("effacé avant 167 h :", err)
			}
			f.clk.Add(time.Hour + time.Second)
			if err := f.s.PurgerFichiers(); err != nil {
				t.Fatal(err)
			}
			f.absent(t, id)
		})
	}
}

// Photo, vocal ou vidéo : attend jusqu'à l'effacement de son message, 7 jours au plus ; la durée se
// compte depuis le dernier segment, et aucune autre n'est acceptée (D42-257).
func TestFichierAttendAutantQueSonMessage(t *testing.T) {
	f := bancFichiers(t)
	id := id16()
	for _, jours := range []int{-1, 0, 2, 6, 8, 255} {
		if _, err := f.s.CreerFichier(f.e, f.a, id, 1, jours); !errors.Is(err, ErrRequete) {
			t.Errorf("%d jours : %v", jours, err)
		}
	}
	if _, err := f.s.CreerFichier(f.e, f.a, id, 1, JoursMedia); err != nil {
		t.Fatal(err)
	}
	if _, err := f.s.CreerFichier(f.e, f.a, id, 1, JourDocument); !errors.Is(err, ErrRequete) {
		t.Fatal("durée changée :", err)
	}
	f.clk.Add(59 * time.Minute)
	if err := f.s.RecevoirSegment(id, 0, decoupe(1)[0]); err != nil {
		t.Fatal(err)
	}
	if _, err := f.s.Deposer(f.e, id16(), [][]byte{trame(false)}); err != nil {
		t.Fatal(err)
	}
	purger := func() {
		t.Helper()
		if err := errors.Join(f.s.Purger(f.clk.Now()), f.s.PurgerFichiers()); err != nil {
			t.Fatal(err)
		}
	}
	for f.compter(t, `SELECT count(*) FROM trames`) > 0 {
		if x, err := f.s.OuvrirFichier(f.boite, f.b, id); err != nil || !x.Pret {
			t.Fatal("effacé avant son message :", err)
		}
		f.clk.Add(time.Hour)
		purger()
	}
	f.clk.Add(24 * time.Hour)
	purger()
	f.absent(t, id)
}

// Coupure ou redémarrage : l'auteur retrouve ce qui manque ; une création rejouée ne change rien.
func TestFichierRepriseApresCoupure(t *testing.T) {
	f := bancFichiers(t)
	id, segs := id16(), decoupe(10*64)
	if _, err := f.s.CreerFichier(f.e, f.a, id, 10*64, 1); err != nil {
		t.Fatal(err)
	}
	for _, n := range []int{0, 9} {
		if err := f.s.RecevoirSegment(id, n, segs[n]); err != nil {
			t.Fatal(err)
		}
	}
	f.s = f.service(t, 1<<20) // redémarrage
	f.ouvrirFichiers(t)
	for _, essai := range []func() (EtatFichier, error){
		func() (EtatFichier, error) { return f.s.OuvrirFichier(f.boite, f.a, id) },
		func() (EtatFichier, error) { return f.s.CreerFichier(f.e, f.a, id, 10*64, 1) },
	} {
		if x, err := essai(); err != nil || x.Pret || !bytes.Equal(x.Masque, []byte{1, 2}) {
			t.Fatalf("%+v %v", x, err)
		}
	}
	if f.s.OctetsFichiers() != segments.TotalSize(10*64) {
		t.Fatal("place comptée deux fois :", f.s.OctetsFichiers())
	}
	for n := 1; n < 9; n++ {
		if err := f.s.RecevoirSegment(id, n, segs[n]); err != nil {
			t.Fatal(err)
		}
	}
	f.s = f.service(t, 1<<20)
	f.ouvrirFichiers(t)
	for n := range segs {
		if b, err := f.lireSeg(id, f.b, n); err != nil || !bytes.Equal(b, segs[n]) {
			t.Fatal("segment différent", n, err)
		}
	}
}

// Segments envoyés en même temps, renvois compris : le fichier est prêt une fois, entier.
func TestFichierSegmentsSimultanes(t *testing.T) {
	f := bancFichiers(t)
	id, segs := id16(), decoupe(6*64+1)
	if _, err := f.s.CreerFichier(f.e, f.a, id, 6*64+1, 1); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for n, x := range segs {
		for range 2 {
			wg.Go(func() {
				if err := f.s.RecevoirSegment(id, n, x); err != nil && !errors.Is(err, ErrFichier) && !errors.Is(err, segments.ErrBudget) {
					t.Error(err)
				}
			})
		}
	}
	wg.Wait()
	for n := range segs {
		if b, err := f.lireSeg(id, f.c, n); err != nil || !bytes.Equal(b, segs[n]) {
			t.Fatal("segment différent", n, err)
		}
	}
	if n := f.compter(t, `SELECT count(*) FROM attendus`); n != 2 {
		t.Fatal("attendus :", n)
	}
}

func TestFichierRefus(t *testing.T) {
	f := bancFichiers(t)
	id, segs := f.envoyer(t, 65)
	autreE, autreB := f.banc.boite(t, f.a, f.b)
	seulE, _ := f.banc.boite(t, f.a)
	fermeeE, fermee := f.banc.boite(t, f.a, f.b)
	if err := f.s.Fermer(fermee, f.b); err != nil {
		t.Fatal(err)
	}
	inconnu := alea32()
	for _, c := range []struct {
		nom      string
		e, j     [32]byte
		id       [16]byte
		morceaux int
		err      error
	}{
		{"aucun morceau", f.e, f.a, id16(), 0, ErrRequete},
		{"négatif", f.e, f.a, id16(), -1, ErrRequete},
		{"au-delà de 2 Go", f.e, f.a, id16(), MorceauxMax + 1, ErrRequete},
		{"boîte inconnue", inconnu, f.a, id16(), 1, ErrBoite},
		{"pas un lecteur", f.e, inconnu, id16(), 1, ErrBoite},
		{"boîte fermée", fermeeE, f.a, id16(), 1, ErrFermee},
		{"personne d'autre", seulE, f.a, id16(), 1, ErrRequete},
		{"identifiant pris, autre taille", f.e, f.a, id, 64, ErrRequete},
		{"identifiant pris, autre lecteur", f.e, f.b, id, 65, ErrRequete},
		{"identifiant pris, autre boîte", autreE, f.a, id, 65, ErrRequete},
	} {
		if _, err := f.s.CreerFichier(c.e, c.j, c.id, c.morceaux, 1); !errors.Is(err, c.err) {
			t.Errorf("%s : %v", c.nom, err)
		}
	}
	for nom, err := range map[string]error{
		"ouvrir, autre boîte":        func() error { _, err := f.s.OuvrirFichier(autreB, f.b, id); return err }(),
		"ouvrir, inconnu":            func() error { _, err := f.s.OuvrirFichier(f.boite, inconnu, id); return err }(),
		"finir, autre boîte":         f.s.FinirFichier(autreB, f.b, id),
		"finir, auteur, autre boîte": f.s.FinirFichier(autreB, f.a, id),
		"finir, inconnu":             f.s.FinirFichier(f.boite, inconnu, id),
		"segment, inconnu":           f.s.RecevoirSegment(id16(), 0, segs[0]),
	} {
		if !errors.Is(err, ErrFichier) {
			t.Errorf("%s : %v", nom, err)
		}
	}
	for _, n := range []int{-1, 2, 9999} {
		if _, err := f.lireSeg(id, f.b, n); !errors.Is(err, segments.ErrBadRequest) {
			t.Errorf("lecture du segment %d : %v", n, err)
		}
	}
	id2 := id16()
	if _, err := f.s.CreerFichier(f.e, f.a, id2, 65, 1); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		n     int
		corps []byte
	}{{-1, segs[0]}, {2, segs[1]}, {0, segs[1]}, {1, segs[0]}, {0, segs[0][1:]}, {0, append(bytes.Clone(segs[0]), 0)}, {0, nil}} {
		if err := f.s.RecevoirSegment(id2, c.n, c.corps); !errors.Is(err, segments.ErrBadRequest) {
			t.Errorf("segment %d de %d octets : %v", c.n, len(c.corps), err)
		}
	}
	if b, err := f.lireSeg(id, f.b, 1); err != nil || !bytes.Equal(b, segs[1]) {
		t.Fatal("fichier abîmé par les refus :", err)
	}
}

// Octets reçus et servis bornés par fichier.
func TestFichierOctetsBornes(t *testing.T) {
	f := bancFichiers(t)
	id, corps := id16(), decoupe(65)
	if _, err := f.s.CreerFichier(f.e, f.a, id, 65, 1); err != nil {
		t.Fatal(err)
	}
	for i := range 3 {
		if err := f.s.RecevoirSegment(id, 0, corps[0]); (err == nil) != (i < 2) || i == 2 && !errors.Is(err, segments.ErrBudget) {
			t.Fatal("renvoi", i, err)
		}
	}
	id, _ = f.envoyer(t, 1)
	for i := range 5 {
		if _, err := f.lireSeg(id, f.b, 0); (err == nil) != (i < 4) || i == 4 && !errors.Is(err, segments.ErrBudget) {
			t.Fatal("lecture", i, err)
		}
	}
	if _, err := f.lireSeg(id, f.c, 0); err != nil {
		t.Fatal("budget commun aux lecteurs :", err)
	}
}

// Plafond commun, disque plein : un refus ne laisse rien.
func TestFichierPlace(t *testing.T) {
	f := bancFichiers(t)
	refus := func(nom string, j [32]byte, morceaux int) {
		t.Helper()
		avant, lignes := f.s.OctetsFichiers(), f.compter(t, `SELECT count(*) FROM fichiers`)
		if _, err := f.s.CreerFichier(f.e, j, id16(), morceaux, 1); !errors.Is(err, ErrPleine) {
			t.Fatal(nom, ":", err)
		}
		if f.s.OctetsFichiers() != avant || f.compter(t, `SELECT count(*) FROM fichiers`) != lignes {
			t.Fatal(nom, ": reste après un refus")
		}
	}
	f.envoyer(t, 10)
	// Plafond : à l'octet près, messages compris.
	f.max = f.s.Place() + segments.TotalSize(1) - 1
	f.ouvrirFichiers(t)
	refus("plafond", f.c, 1)
	f.max++
	f.ouvrirFichiers(t)
	// Gel : aucun nouveau fichier ; un envoi commencé se rejoue et se finit.
	f.gele = true
	refus("gel", f.c, 1)
	f.gele = false
	id := id16()
	if _, err := f.s.CreerFichier(f.e, f.c, id, 1, 1); err != nil {
		t.Fatal("sous le plafond :", err)
	}
	f.gele = true
	if _, err := f.s.CreerFichier(f.e, f.c, id, 1, 1); err != nil {
		t.Fatal("création rejouée, disque plein et gel :", err)
	}
	f.gele = false
	refus("plafond atteint", f.c, 1)

	f.max = 1 << 40
	f.ouvrirFichiers(t)
	defer func(r func(*blob.Store, string, int64) error) { reserverFichier = r }(reserverFichier)
	for _, e := range []error{syscall.ENOSPC, syscall.EDQUOT, blob.ErrNoAllocate} {
		reserverFichier = func(*blob.Store, string, int64) error { return e }
		refus("disque plein", f.c, 1)
	}
}

// Lecteur retiré : plus attendu, son envoi inachevé effacé ; un nouveau lecteur n'est pas attendu
// pour les fichiers envoyés avant son arrivée.
func TestFichierLecteursRemplaces(t *testing.T) {
	f := bancFichiers(t)
	id, _ := f.envoyer(t, 1)
	inacheve := id16()
	if _, err := f.s.CreerFichier(f.e, f.b, inacheve, 1, 1); err != nil {
		t.Fatal(err)
	}
	d := alea32()
	if _, err := f.s.Creer(f.e, [][32]byte{f.a, f.c, d}, nil); err != nil {
		t.Fatal(err)
	}
	for _, j := range [][32]byte{f.b, d} {
		if _, err := f.lireSeg(id, j, 0); !errors.Is(err, ErrFichier) {
			t.Fatal(err)
		}
	}
	if _, err := f.lireSeg(id, f.c, 0); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(f.st.Dir, nomBlob(inacheve))); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("envoi d'un lecteur retiré gardé :", err)
	}
	if _, err := f.s.Creer(f.e, [][32]byte{f.a, d}, nil); err != nil {
		t.Fatal(err)
	}
	f.absent(t, id)

	// Seul dans la boîte au dernier segment : personne n'attend, rien n'est gardé.
	if _, err := f.s.CreerFichier(f.e, f.a, id, 1, 1); err != nil {
		t.Fatal(err)
	}
	if _, err := f.s.Creer(f.e, [][32]byte{f.a}, nil); err != nil {
		t.Fatal(err)
	}
	if err := f.s.RecevoirSegment(id, 0, decoupe(1)[0]); !errors.Is(err, ErrFichier) {
		t.Fatal(err)
	}
	f.absent(t, id)
}

func TestFichiersEffacesAvecLaBoite(t *testing.T) {
	f := bancFichiers(t)
	id, _ := f.envoyer(t, 2)
	if _, err := f.s.CreerFichier(f.e, f.b, id16(), 2, 1); err != nil {
		t.Fatal(err)
	}
	if err := f.s.Fermer(f.boite, f.c); err != nil {
		t.Fatal(err)
	}
	f.absent(t, id)
	if n := f.compter(t, `SELECT count(*) FROM fichiers`); n != 0 {
		t.Fatal(n)
	}
}

// Envoi abandonné, ligne sans fichier et fichier sans ligne (arrêt brutal) : effacés.
func TestFichiersAbandonnes(t *testing.T) {
	f := bancFichiers(t)
	pret, _ := f.envoyer(t, 1)
	lent, vieux := id16(), id16()
	for _, id := range [][16]byte{lent, vieux} {
		if _, err := f.s.CreerFichier(f.e, f.a, id, 65, 1); err != nil {
			t.Fatal(err)
		}
	}
	purger := func() {
		t.Helper()
		if err := f.s.PurgerFichiers(); err != nil {
			t.Fatal(err)
		}
	}
	f.clk.Add(FichierSansSegment - time.Second)
	if err := f.s.RecevoirSegment(lent, 0, decoupe(65)[0]); err != nil {
		t.Fatal(err)
	}
	purger()
	if ok, err := f.s.EnvoiOuvert(vieux); err != nil || !ok {
		t.Fatal("abandonné trop tôt :", err)
	}
	f.clk.Add(time.Second)
	purger()
	for id, voulu := range map[[16]byte]bool{lent: true, vieux: false} {
		if ok, err := f.s.EnvoiOuvert(id); err != nil || ok != voulu {
			t.Fatal("envoi ouvert :", ok, err)
		}
	}
	if _, err := f.lireSeg(pret, f.b, 0); err != nil {
		t.Fatal(err)
	}

	orphelin := id16()
	if err := f.st.Reserve(nomBlob(orphelin), 10); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(f.st.Dir, nomBlob(lent))); err != nil {
		t.Fatal(err)
	}
	f.s = f.service(t, 1<<20)
	f.ouvrirFichiers(t)
	if noms, err := f.st.List(); err != nil || len(noms) != 1 || noms[0] != nomBlob(pret) {
		t.Fatal(noms, err)
	}
	if n := f.compter(t, `SELECT count(*) FROM fichiers`); n != 1 {
		t.Fatal("lignes :", n)
	}
}

// Fichier effacé pendant qu'un segment arrive : son compteur, recréé après coup, part au passage suivant.
func TestFichierCompteurOrphelin(t *testing.T) {
	f := bancFichiers(t)
	seg := decoupe(65)[0]
	for range 50 {
		id := id16()
		if _, err := f.s.CreerFichier(f.e, f.a, id, 65, 1); err != nil {
			t.Fatal(err)
		}
		var wg sync.WaitGroup
		wg.Go(func() {
			if err := f.s.RecevoirSegment(id, 0, seg); err != nil && !errors.Is(err, ErrFichier) {
				t.Error(err)
			}
		})
		wg.Go(func() {
			if err := f.s.FinirFichier(f.boite, f.a, id); err != nil {
				t.Error(err)
			}
		})
		wg.Wait()
		f.s.toucher(id) // pire ordre : le compteur recréé en dernier
	}
	garde, _ := f.envoyer(t, 1)
	if err := f.s.PurgerFichiers(); err != nil {
		t.Fatal(err)
	}
	if n := len(f.s.fic.vifs); n != 1 || f.s.fic.vifs[garde] == nil {
		t.Fatal("compteurs gardés :", n)
	}
}

func msgCreerFichier(id [16]byte, e, l [32]byte, morceaux uint32, jours byte, jetons ...[]byte) []byte {
	b := append(append(append([]byte{DemCreerFic}, id[:]...), e[:]...), l[:]...)
	return append(append(binary.BigEndian.AppendUint32(b, morceaux), jours), bytes.Join(jetons, nil)...)
}

func msgFichier(dem byte, id, boite [16]byte, l [32]byte, fichier [16]byte) []byte {
	return append(append(append(append([]byte{dem}, id[:]...), boite[:]...), l[:]...), fichier[:]...)
}

// Demandes 0x0A à 0x0C : jetons selon le rôle, codes de refus, fichiers fermés, limite.
func TestFichierParLaConnexion(t *testing.T) {
	f := bancFichiers(t)
	point := true
	lim := Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Jeton: toujours,
		Point: func() bool { return point }}
	jetons := lim
	jetons.Place = func(int64) (func(), bool) { return func() {}, true }
	jetons.Fichier = func(id [16]byte, l [32]byte) string {
		if l == [32]byte{} {
			return "envoi"
		}
		return "lecture"
	}
	c := f.ouvrirLim(t, 1, jetons)
	attendre := func(m, voulu []byte) {
		t.Helper()
		c.envoyer(t, m)
		if r := c.lire(t); !bytes.Equal(r, voulu) {
			t.Fatalf("%x, attendu %x", r, voulu)
		}
	}
	id, req := id16(), id16()
	attendre(msgCreerFichier(id, f.e, f.a, 1, 1), EnrResultatDe(id, []byte("\x00\x00\x00\x00\x01\x00\x05envoi\x00")))
	attendre(msgFichier(DemOuvrirFic, req, f.boite, f.a, id), EnrResultatDe(req, []byte("\x00\x00\x00\x00\x01\x00\x05envoi\x00")))
	attendre(msgFichier(DemOuvrirFic, req, f.boite, f.b, id), EnrRefusDe(req, RefusFichier))
	if err := f.s.RecevoirSegment(id, 0, decoupe(1)[0]); err != nil {
		t.Fatal(err)
	}
	attendre(msgFichier(DemOuvrirFic, req, f.boite, f.a, id), EnrResultatDe(req, []byte("\x01\x00\x00\x00\x01\x00\x00")))
	attendre(msgFichier(DemOuvrirFic, req, f.boite, f.b, id), EnrResultatDe(req, []byte("\x01\x00\x00\x00\x01\x00\x07lecture")))
	attendre(msgFichier(DemFinirFic, req, f.boite, f.b, id), EnrResultatDe(req, nil))
	attendre(msgFichier(DemFinirFic, req, f.boite, f.b, id), EnrRefusDe(req, RefusFichier))
	attendre(msgCreerFichier(req, f.e, f.a, MorceauxMax+1, 1), EnrRefusDe(req, RefusRequete))
	attendre(msgCreerFichier(req, f.e, f.a, 1<<32-1, 1), EnrRefusDe(req, RefusRequete))
	attendre(msgCreerFichier(req, alea32(), f.a, 1, 1), EnrRefusDe(req, RefusBoite))
	point = false
	attendre(msgFichier(DemFinirFic, req, f.boite, f.a, id), EnrRefusDe(req, RefusLimite))
	point = true

	c = f.ouvrirLim(t, 1, lim) // fichiers fermés
	attendre(msgCreerFichier(req, f.e, f.a, 1, 1), EnrRefusDe(req, RefusRequete))
	attendre(msgFichier(DemOuvrirFic, req, f.boite, f.a, id), EnrRefusDe(req, RefusRequete))
	attendre(msgFichier(DemFinirFic, req, f.boite, f.a, id), EnrResultatDe(req, nil))
	f.absent(t, id)

	for _, m := range [][]byte{msgCreerFichier(id, f.e, f.a, 1, 1), msgFichier(DemOuvrirFic, id, f.boite, f.a, id), msgFichier(DemFinirFic, id, f.boite, f.a, id)} {
		for _, x := range [][]byte{m[:len(m)-1], append(bytes.Clone(m), 0), m[:1]} {
			if _, err := LireDemande(x); !errors.Is(err, ErrProtocole) {
				t.Errorf("0x%02x de %d octets accepté", m[0], len(x))
			}
		}
	}
}

// Octets des demandes sur les fichiers : engine/vectors/boites-fichiers-ws-v1.json, à part de
// boites-ws-v1.json, écrit par ce test avec SHH_GEN_BOITES_WS=1.
func TestVecteursFichiersWS(t *testing.T) {
	const nom = "boites-fichiers-ws-v1.json"
	e, l, req, boite, fic := h32("ecriture"), h32("lecture"), h16("id"), h16("boite"), h16("fichier")
	jeton := "amV0b24.c2lnbmF0dXJl"
	j0, j1 := remplir("jeton-espace-0", tailleJeton), remplir("jeton-espace-1", tailleJeton)
	champs := map[string]string{"id": x(req[:]), "boite": x(boite[:]), "lecture": x(l[:]), "fichier": x(fic[:])}
	resultat := func(label string, etat EtatFichier, jeton string) messageWS {
		pret := "0"
		if etat.Pret {
			pret = "1"
		}
		return messageWS{map[string]string{"id": x(req[:]), "pret": pret, "morceaux": "130", "jeton": jeton, "masque": x(etat.Masque)},
			label, x(EnrFichierDe(req, etat, jeton)), EnrResultat}
	}
	v := vecteursWS{
		About: "Fichiers de la messagerie sur le WebSocket des boîtes (server/internal/boites/protocole.go, 0x0A à 0x0C), " +
			"mêmes conventions et mêmes octets d'exemple que boites-ws-v1.json ; écrit par le serveur Go " +
			"(server/internal/boites/fichiers_test.go, SHH_GEN_BOITES_WS=1). Résultat de 0x0A et 0x0B : prêt u8 ‖ morceaux " +
			"u32 ‖ longueur u16 ‖ jeton ASCII ‖ masque (bit n % 8 de l'octet n / 8 : segment n reçu).",
		Codes: map[string]int{"fichier": RefusFichier},
		Client: []messageWS{
			{map[string]string{"id": x(fic[:]), "ecriture": x(e[:]), "lecture": x(l[:]), "morceaux": "130", "jours": "7"}, "créer un fichier",
				x(msgCreerFichier(fic, e, l, 130, 7)), DemCreerFic},
			{map[string]string{"id": x(fic[:]), "ecriture": x(e[:]), "lecture": x(l[:]), "morceaux": "801", "jours": "7", "jeton_0": x(j0), "jeton_1": x(j1)},
				"créer un fichier, deux jetons d'espace", x(msgCreerFichier(fic, e, l, 801, 7, j0, j1)), DemCreerFic},
			{champs, "ouvrir un fichier", x(msgFichier(DemOuvrirFic, req, boite, l, fic)), DemOuvrirFic},
			{champs, "finir un fichier", x(msgFichier(DemFinirFic, req, boite, l, fic)), DemFinirFic},
		},
		Serveur: []messageWS{
			resultat("envoi à continuer, segments 0 et 2 reçus", EtatFichier{Morceaux: 130, Masque: []byte{5}}, jeton),
			resultat("prêt, pour un lecteur attendu", EtatFichier{Morceaux: 130, Pret: true}, jeton),
			resultat("prêt, pour son auteur", EtatFichier{Morceaux: 130, Pret: true}, ""),
			{map[string]string{"id": x(req[:]), "manque": "2"}, "il manque deux jetons d'espace", x(EnrResultatDe(req, []byte{2, 2})), EnrResultat},
			{map[string]string{"id": x(req[:]), "code": "10"}, "refus, fichier", x(EnrRefusDe(req, RefusFichier)), EnrRefus},
		},
	}
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	b = append(b, '\n')
	chemin := filepath.Join("..", "..", "..", "engine", "vectors", nom)
	if os.Getenv("SHH_GEN_BOITES_WS") == "1" {
		if err := os.WriteFile(chemin, b, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if lu, err := os.ReadFile(chemin); err != nil || !bytes.Equal(lu, b) {
		t.Fatalf("%s n'est plus celui du serveur : SHH_GEN_BOITES_WS=1 pour le réécrire, après revue (%v)", nom, err)
	}
	for i, m := range v.Client {
		d, err := LireDemande(unhex(t, m.Octets))
		if err != nil || int(d.Type) != m.Type || d.Lecture != l {
			t.Fatal(m.Label, err)
		}
		if i < 2 && (d.Id != fic || d.Ecriture != e || d.Morceaux != []uint32{130, 801}[i] || d.Jours != 7 || len(d.Jetons) != 2*i) || i > 1 && (d.Id != req || d.Boite != boite || d.Fichier != fic) {
			t.Errorf("%s : champs relus différents", m.Label)
		}
	}
}

func BenchmarkFichierPurger(bm *testing.B) {
	f := bancFichiers(bm)
	for range 1000 {
		f.envoyer(bm, 1)
	}
	bm.ResetTimer()
	for range bm.N {
		if err := f.s.PurgerFichiers(); err != nil {
			bm.Fatal(err)
		}
	}
}

// Le dernier quart de la place ne va qu'aux fichiers de 50 Mo au plus : quelques gros fichiers n'arrêtent pas les photos.
func TestFichierGrosReserve(t *testing.T) {
	f := bancFichiers(t)
	gros := segments.TotalSize(MorceauxCanal + 1)
	f.max = f.s.budget + gros*16/5
	f.ouvrirFichiers(t)
	for i, j := range [][32]byte{f.a, f.b, f.c} {
		if _, err := f.s.CreerFichier(f.e, j, id16(), MorceauxCanal+1, 1); (err == nil) != (i < 2) || i == 2 && !errors.Is(err, ErrPleine) {
			t.Fatal(i, err)
		}
	}
	if _, err := f.s.CreerFichier(f.e, f.a, id16(), MorceauxCanal, 1); err != nil {
		t.Fatal("50 Mo refusés :", err)
	}
}

// Place du jour de l'adresse : prise avant la création, rendue si elle échoue ; refus : 0x83 code 2, rien de créé.
func TestFichierPlaceDuJour(t *testing.T) {
	f := bancFichiers(t)
	var pris, rendus []int64
	permis := true
	lim := Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: toujours,
		Fichier: func([16]byte, [32]byte) string { return "j" },
		Place: func(n int64) (func(), bool) {
			pris = append(pris, n)
			return func() { rendus = append(rendus, n) }, permis
		}}
	c := f.ouvrirLim(t, 10, lim)
	x, y, z := id16(), id16(), id16()
	c.envoyer(t, msgCreerFichier(x, f.e, f.a, 16, 1))
	if m := c.lire(t); m[0] != EnrResultat {
		t.Fatalf("%x", m)
	}
	c.envoyer(t, msgCreerFichier(y, f.e, f.a, 16, 3)) // durée refusée
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe(y, RefusRequete)) {
		t.Fatalf("%x", m)
	}
	permis = false
	c.envoyer(t, msgCreerFichier(z, f.e, f.a, 16, 1))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe(z, RefusPleine)) {
		t.Fatalf("%x", m)
	}
	n := segments.TotalSize(16)
	if !slices.Equal(pris, []int64{n, n, n}) || !slices.Equal(rendus, []int64{n}) {
		t.Fatal(pris, rendus)
	}
	if k := f.compter(t, `SELECT count(*) FROM fichiers`); k != 1 {
		t.Fatal(k)
	}
}

// Gros fichier : un seul en attente par auteur, HeuresGros depuis la fin de son envoi, trois lectures entières ; une
// lecture en cours à l'échéance a jusqu'à la fin de l'heure.
func TestFichierGros(t *testing.T) {
	f := bancFichiers(t)
	const n = MorceauxCanal + 1
	envoyer := func() [16]byte {
		t.Helper()
		id, segs := id16(), decoupe(n)
		if _, err := f.s.CreerFichier(f.e, f.a, id, n, JoursMedia); err != nil {
			t.Fatal(err)
		}
		f.clk.Add((HeuresGros+1)*time.Hour + 59*time.Minute) // envoi lent
		for i, x := range segs {
			if err := f.s.RecevoirSegment(id, i, x); err != nil {
				t.Fatal(err)
			}
		}
		return id
	}
	la := func(id [16]byte) bool {
		t.Helper()
		if err := f.s.PurgerFichiers(); err != nil {
			t.Fatal(err)
		}
		return f.compter(t, `SELECT count(*) FROM fichiers WHERE fichier=?`, id[:]) == 1
	}
	// echeance : amène l'horloge à l'heure de fin de id, plus d.
	echeance := func(id [16]byte, d time.Duration) {
		fin := int64(f.compter(t, `SELECT fin FROM fichiers WHERE fichier=?`, id[:]))
		if reste := time.Duration(fin*3600-f.clk.Now().Unix()) * time.Second; reste < HeuresGros*time.Hour || reste >= (HeuresGros+1)*time.Hour {
			t.Fatal("durée :", reste)
		} else {
			f.clk.Add(reste + d)
		}
	}
	id := envoyer()
	if _, err := f.s.CreerFichier(f.e, f.a, id16(), n, JoursMedia); !errors.Is(err, ErrPleine) {
		t.Fatal("deuxième gros fichier :", err)
	}
	if _, err := f.s.CreerFichier(f.e, f.a, id, n, JoursMedia); err != nil {
		t.Fatal("création rejouée :", err)
	}
	if _, err := f.s.CreerFichier(f.e, f.a, id16(), 1, JoursMedia); err != nil {
		t.Fatal("petit fichier à côté :", err)
	}
	for i := range 3 {
		for m := range segments.SegmentCount(n) {
			if _, err := f.lireSeg(id, f.b, m); err != nil {
				t.Fatal("lecture", i, m, err)
			}
		}
	}
	var err error
	for range 3 {
		_, err = f.lireSeg(id, f.b, 1)
	}
	if !errors.Is(err, segments.ErrBudget) {
		t.Fatal("quatrième lecture :", err)
	}
	echeance(id, -time.Second)
	if !la(id) {
		t.Fatal("effacé avant l'échéance")
	}
	f.clk.Add(time.Second)
	if la(id) {
		t.Fatal("encore là, sans lecteur")
	}

	id = envoyer()
	echeance(id, time.Minute)
	if _, err := f.lireSeg(id, f.b, 0); err != nil {
		t.Fatal(err)
	}
	f.clk.Add(4 * time.Minute)
	if !la(id) {
		t.Fatal("lecture en cours coupée")
	}
	f.clk.Add(time.Minute)
	if la(id) {
		t.Fatal("encore là 5 min après le dernier segment")
	}

	id = envoyer()
	echeance(id, 59*time.Minute)
	if _, err := f.lireSeg(id, f.b, 0); err != nil || !la(id) {
		t.Fatal("dans l'heure :", err)
	}
	f.clk.Add(time.Minute)
	if la(id) {
		t.Fatal("gardé au-delà d'une heure de plus")
	}
}

// Durée : 7 jours pour tout fichier d'au plus 50 Mo, quoi que dise l'app (D42-299).
func TestFichierSeptJours(t *testing.T) {
	f := bancFichiers(t)
	for _, jours := range []int{1, 7} {
		id := id16()
		if _, err := f.s.CreerFichier(f.e, f.a, id, 1, jours); err != nil {
			t.Fatal(err)
		}
		if err := f.s.RecevoirSegment(id, 0, decoupe(1)[0]); err != nil {
			t.Fatal(err)
		}
		if fin := int64(f.compter(t, `SELECT fin FROM fichiers WHERE fichier=?`, id[:])); fin != f.clk.Now().Unix()/3600+7*24 {
			t.Fatal(jours, fin)
		}
	}
}

// Gros fichier : à GrosLecteurs membres au plus, auteur compris ; au-delà, 50 Mo passent encore (D42-299).
func TestFichierGrosGroupe(t *testing.T) {
	f := bancFichiers(t)
	js := [][32]byte{f.a}
	for len(js) < GrosLecteurs {
		js = append(js, alea32())
	}
	e, _ := f.banc.boite(t, js...)
	if _, err := f.s.CreerFichier(e, f.a, id16(), MorceauxCanal+1, 7); err != nil {
		t.Fatal("20 membres :", err)
	}
	e, _ = f.banc.boite(t, append(js, alea32())...)
	if _, err := f.s.CreerFichier(e, f.a, id16(), MorceauxCanal+1, 7); !errors.Is(err, ErrRequete) {
		t.Fatal("21 membres :", err)
	}
	if _, err := f.s.CreerFichier(e, f.a, id16(), MorceauxCanal, 7); err != nil {
		t.Fatal("50 Mo à 21 :", err)
	}
}
