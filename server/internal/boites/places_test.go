package boites

import (
	"bytes"
	"database/sql"
	"encoding/binary"
	"errors"
	"fmt"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/paris"
)

// jetonJour : jeton d'espace faux, de la clé du jour donné.
func jetonJour(jour int64) []byte {
	x := id16()
	return append(binary.BigEndian.AppendUint64(bytes.Repeat([]byte{1}, tailleJeton-24), uint64(jour)), x[:]...)
}

func espaceFaux(j []byte) (int64, error) {
	if len(j) != tailleJeton || j[0] != 1 {
		return 0, ErrJeton
	}
	return int64(binary.BigEndian.Uint64(j[tailleJeton-24:])), nil
}

// placeLibre : chaque lecteur ajouté reçoit assez de place pour tout, sans échéance.
func placeLibre(t testing.TB, db *sql.DB) {
	t.Helper()
	if _, err := db.Exec(fmt.Sprintf(`CREATE TABLE suite AS WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x WHERE i<%d) SELECT i FROM x;
		CREATE TRIGGER place_libre AFTER INSERT ON lecteurs BEGIN
			INSERT INTO places SELECT randomblob(32), new.boite, new.l, 86400000000 FROM suite; END`, 2*JetonsMax)); err != nil {
		t.Fatal(err)
	}
}

func bancPlaces(t testing.TB) *bancF {
	t.Helper()
	f := bancFichiers(t)
	if _, err := f.db.Exec(`DROP TRIGGER place_libre; DELETE FROM places`); err != nil {
		t.Fatal(err)
	}
	return f
}

func (f *bancF) jetons(n int) [][]byte {
	out := make([][]byte, n)
	for i := range out {
		out[i] = jetonJour(paris.Etiquette(f.clk.Now()))
	}
	return out
}

func (f *bancF) manque(t *testing.T, e, j [32]byte, morceaux, n int, jetons ...[]byte) {
	t.Helper()
	avant := f.compter(t, `SELECT count(*) FROM places`)
	var m EspaceManque
	if _, err := f.s.CreerFichier(e, j, id16(), morceaux, JoursMedia, jetons...); !errors.As(err, &m) || int(m) != n {
		t.Fatalf("%v, %d jetons attendus", err, n)
	}
	if f.compter(t, `SELECT count(*) FROM places`) != avant {
		t.Fatal("jetons dépensés par un refus")
	}
}

func (f *bancF) cree(t *testing.T, e, j [32]byte, morceaux int, jetons ...[]byte) [16]byte {
	t.Helper()
	id := id16()
	if _, err := f.s.CreerFichier(e, j, id, morceaux, JoursMedia, jetons...); err != nil {
		t.Fatal(err)
	}
	return id
}

// Un jeton par 50 Mo entamés, par personne et par boîte ; un fichier effacé rend sa place là seulement.
func TestEspaceParBoite(t *testing.T) {
	f := bancPlaces(t)
	autre, _ := f.banc.boite(t, f.a, f.b)
	f.manque(t, f.e, f.a, 1, 1)
	f.manque(t, f.e, f.a, MorceauxCanal+1, 1, f.jetons(1)...)
	id := f.cree(t, f.e, f.a, 400, f.jetons(1)...)
	f.cree(t, f.e, f.a, 400)
	f.manque(t, f.e, f.a, 1, 1)
	f.manque(t, f.e, f.b, 1, 1)
	f.manque(t, autre, f.a, 1, 1)
	if err := f.s.FinirFichier(f.boite, f.a, id); err != nil {
		t.Fatal(err)
	}
	f.cree(t, f.e, f.a, 400)
	f.cree(t, f.e, f.b, MorceauxMax, f.jetons(JetonsMax)...)
	if JetonsMax != 41 {
		t.Fatal(JetonsMax)
	}
}

// Un jeton ne sert qu'une fois, même la boîte effacée ; le même envoi rejoué ne demande rien de plus.
func TestEspaceJetonUnique(t *testing.T) {
	f := bancPlaces(t)
	autre, boite := f.banc.boite(t, f.a, f.b)
	j := f.jetons(1)[0]
	id := id16()
	for range 2 {
		if _, err := f.s.CreerFichier(autre, f.a, id, MorceauxCanal, JoursMedia, j); err != nil {
			t.Fatal(err)
		}
	}
	refuse := func(e, l [32]byte, jetons ...[]byte) {
		t.Helper()
		if _, err := f.s.CreerFichier(e, l, id16(), 1, JoursMedia, jetons...); !errors.Is(err, ErrJeton) {
			t.Fatal(err)
		}
	}
	refuse(f.e, f.a, j)
	refuse(autre, f.b, j)
	refuse(f.e, f.a, f.jetons(1)[0], make([]byte, tailleJeton))
	double := f.jetons(1)[0]
	f.manque(t, f.e, f.a, MorceauxCanal+1, 1, double, double)
	if _, err := f.db.Exec(`DELETE FROM boites WHERE boite=?`, boite[:]); err != nil {
		t.Fatal(err)
	}
	refuse(f.e, f.a, j)
}

// La place dure sept jours de Paris, celui du jeton compris ; un fichier encore là continue d'en prendre.
func TestEspaceEcheance(t *testing.T) {
	f := bancPlaces(t)
	f.cree(t, f.e, f.a, 1, f.jetons(1)...)
	f.clk.Add(6 * 24 * time.Hour)
	f.cree(t, f.e, f.a, 1)
	f.clk.Add(24 * time.Hour)
	f.manque(t, f.e, f.a, MorceauxCanal, 2)
	if err := f.s.PurgerFichiers(); err != nil {
		t.Fatal(err)
	}
	if n := f.compter(t, `SELECT count(*) FROM places`); n != 0 {
		t.Fatal(n, "places échues gardées")
	}
}

// Disque plein : les jetons déposés restent la place de l'auteur, et le même envoi les présente de nouveau.
func TestEspaceDisquePlein(t *testing.T) {
	f := bancPlaces(t)
	defer func(r func(*blob.Store, string, int64) error) { reserverFichier = r }(reserverFichier)
	vrai := reserverFichier
	reserverFichier = func(*blob.Store, string, int64) error { return syscall.ENOSPC }
	j := f.jetons(1)[0]
	if _, err := f.s.CreerFichier(f.e, f.a, id16(), 1, JoursMedia, j); !errors.Is(err, ErrPleine) {
		t.Fatal(err)
	}
	reserverFichier = vrai
	f.cree(t, f.e, f.a, 1, j)
	f.cree(t, f.e, f.a, MorceauxCanal-1)
}

// Un jeton présenté en même temps dans vingt boîtes n'en sert qu'une, et une place ne sert pas à deux fichiers ensemble.
func TestEspaceCourses(t *testing.T) {
	f := bancPlaces(t)
	j := f.jetons(2)
	var attente sync.WaitGroup
	memes, places := make([]error, 20), make([]error, 20)
	f.cree(t, f.e, f.b, 1, j[1])
	for i := range memes {
		e, _ := f.banc.boite(t, f.a, f.b)
		attente.Go(func() { _, memes[i] = f.s.CreerFichier(e, f.a, id16(), 1, JoursMedia, j[0]) })
		attente.Go(func() { _, places[i] = f.s.CreerFichier(f.e, f.b, id16(), MorceauxCanal-1, JoursMedia) })
	}
	attente.Wait()
	reussis := func(l []error) (n int) {
		for _, err := range l {
			if err == nil {
				n++
			}
		}
		return n
	}
	if a, b := reussis(memes), reussis(places); a != 1 || b != 1 {
		t.Fatal(a, "boîtes pour un jeton,", b, "fichiers pour une place")
	}
}

// Qui change de jeton d'accès garde sa place.
func TestEspaceSuitLeMembre(t *testing.T) {
	f := bancPlaces(t)
	moi, neuf, chef := alea32(), alea32(), alea32()
	e := alea32()
	if _, err := f.s.Lister(Acces{Ecriture: e, Membre: &chef}, 1, []Membre{{lecteur(chef), true}, {L: lecteur(moi)}}, f.jetons(1)[0]); err != nil {
		t.Fatal(err)
	}
	id := f.cree(t, e, moi, 1, f.jetons(1)...)
	_, boite := deriver(e)
	if err := f.s.FinirFichier(boite, moi, id); err != nil {
		t.Fatal(err)
	}
	if err := f.s.PrendrePlace(Acces{Ecriture: e, Membre: &moi}, lecteur(neuf)); err != nil {
		t.Fatal(err)
	}
	f.cree(t, e, neuf, MorceauxCanal)
}

// Sur la connexion : le nombre de jetons qui manquent, puis la même demande avec eux.
func TestEspaceConnexion(t *testing.T) {
	f := bancPlaces(t)
	rendues := 0
	c := f.ouvrirLim(t, 1, Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: toujours,
		Fichier: func([16]byte, [32]byte) string { return "envoi" },
		Place:   func(int64) (func(), bool) { return func() { rendues++ }, true }})
	attendre := func(m, voulu []byte) {
		t.Helper()
		c.envoyer(t, m)
		if r := c.lire(t); !bytes.Equal(r, voulu) {
			t.Fatalf("%x, attendu %x", r, voulu)
		}
	}
	id := id16()
	attendre(msgCreerFichier(id, f.e, f.a, 801, 7), EnrResultatDe(id, []byte{2, 2}))
	attendre(msgCreerFichier(id, f.e, f.a, 801, 7, f.jetons(1)...), EnrResultatDe(id, []byte{2, 1}))
	attendre(msgCreerFichier(id, f.e, f.a, 801, 7, make([]byte, tailleJeton)), EnrRefusDe(id, RefusJeton))
	if rendues != 3 {
		t.Fatal(rendues)
	}
	attendre(msgCreerFichier(id, f.e, f.a, 801, 7, f.jetons(2)...), EnrResultatDe(id, []byte("\x00\x00\x00\x03\x21\x00\x05envoi\x00\x00")))
	if _, err := LireDemande(msgCreerFichier(id, f.e, f.a, 801, 7, f.jetons(JetonsMax+1)...)); !errors.Is(err, ErrProtocole) {
		t.Fatal(err)
	}
}

// Création avec les jetons du plus gros fichier, 100 000 places déjà gardées.
func BenchmarkCreerFichierJetons(bm *testing.B) {
	for _, n := range []int{0, 1, JetonsMax} {
		bm.Run(fmt.Sprint(n), func(bm *testing.B) {
			f := bancPlaces(bm)
			if _, err := f.db.Exec(`WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x WHERE i<100000)
				INSERT INTO places SELECT randomblob(32), NULL, randomblob(32), 86400000000 FROM x`); err != nil {
				bm.Fatal(err)
			}
			if _, err := f.s.CreerFichier(f.e, f.a, id16(), 1, JoursMedia, f.jetons(1)...); err != nil {
				bm.Fatal(err)
			}
			for bm.Loop() {
				bm.StopTimer()
				id, j := id16(), f.jetons(n)
				bm.StartTimer()
				if _, err := f.s.CreerFichier(f.e, f.a, id, 1, JoursMedia, j...); err != nil {
					bm.Fatal(err)
				}
				bm.StopTimer()
				if err := f.s.FinirFichier(f.boite, f.a, id); err != nil {
					bm.Fatal(err)
				}
				bm.StartTimer()
			}
		})
	}
}
