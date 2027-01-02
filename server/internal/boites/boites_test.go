package boites

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

type horloge struct {
	mu sync.Mutex
	t  time.Time
}

func (h *horloge) Now() time.Time      { h.mu.Lock(); defer h.mu.Unlock(); return h.t }
func (h *horloge) Add(d time.Duration) { h.mu.Lock(); h.t = h.t.Add(d); h.mu.Unlock() }

// banc : messagerie.db neuve ; les jetons « demande » sont faux : tout jeton non vide est bon une
// fois (depenses garde l'ordre des dépenses).
type banc struct {
	vidage   *store.Vidage
	db       *sql.DB
	clk      *horloge
	s        *Service
	mu       sync.Mutex
	depenses []string
}

var errJeton = ErrJeton

func nouveauBanc(t testing.TB) *banc {
	t.Helper()
	db, err := OuvrirBase(filepath.Join(t.TempDir(), "messagerie.db"))
	if err != nil {
		t.Fatal(err)
	}
	b := &banc{db: db, vidage: store.NewVidage(db), clk: &horloge{t: time.Date(2026, 12, 15, 10, 0, 0, 0, time.UTC)}}
	ctx, arret := context.WithCancel(context.Background())
	fini := make(chan struct{})
	go func() { b.vidage.Run(ctx); close(fini) }()
	t.Cleanup(func() { arret(); <-fini; db.Close() })
	b.s = b.service(t, 1<<40)
	return b
}

// service : service neuf sur la base du banc, de budget octets.
func (b *banc) service(t testing.TB, budget int64) *Service {
	t.Helper()
	s, err := NewService(b.db, b.depenser, b.clk.Now, budget, 1<<40, b.vidage)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

func (b *banc) depenser(j []byte) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(j) == 0 || slices.Contains(b.depenses, string(j)) {
		return errJeton
	}
	b.depenses = append(b.depenses, string(j))
	return nil
}

func alea32() [32]byte { var x [32]byte; rand.Read(x[:]); return x }
func jeton() []byte    { j := make([]byte, 16); rand.Read(j); return j }

// trame : en-tête SHC4 valide (bit volatil au choix), le reste au hasard.
func trame(volatil bool) []byte {
	t := make([]byte, TailleTrame)
	rand.Read(t)
	copy(t, "SHC4")
	t[4] = 0
	if volatil {
		t[4] = 1
	}
	return t
}

func trames(n int) [][]byte {
	out := make([][]byte, n)
	for i := range out {
		out[i] = trame(false)
	}
	return out
}

// boite : boîte neuve de lecteurs ls ; rend son jeton d'écriture et son identifiant.
func (b *banc) boite(t testing.TB, ls ...[32]byte) ([32]byte, [16]byte) {
	t.Helper()
	e := alea32()
	id, err := b.s.Creer(e, ls, jeton())
	if err != nil {
		t.Fatal(err)
	}
	return e, id
}

func (b *banc) deposer(t testing.TB, e [32]byte, ts [][]byte) uint64 {
	t.Helper()
	var id [16]byte
	rand.Read(id[:])
	p, err := b.s.Deposer(e, id, ts)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

// abonner : curseur du lecteur j et trou (trames non acquittées effacées par l'âge).
func (b *banc) abonner(id [16]byte, j [32]byte) (uint64, bool, error) {
	c, _, trou, _, err := b.s.abonner(id, j)
	return c, c < trou, err
}

// point : point SHP1 de l'époque ep, rempli de x.
func point(ep uint64, x byte) []byte {
	p := bytes.Repeat([]byte{x}, TaillePoint)
	copy(p, marquePoint)
	binary.BigEndian.PutUint64(p[4:12], ep)
	return p
}

func (b *banc) compter(t testing.TB, q string, args ...any) int {
	t.Helper()
	var n int
	if err := b.db.QueryRow(q, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func (b *banc) rangs(t testing.TB, boite [16]byte) []uint64 {
	t.Helper()
	ts, err := b.s.Lire(boite, 0, 10000)
	if err != nil {
		t.Fatal(err)
	}
	var r []uint64
	for _, x := range ts {
		r = append(r, x.Rang)
	}
	return r
}

func unhex(t testing.TB, s string) []byte {
	t.Helper()
	b, err := hex.DecodeString(s)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func vecteurs(t testing.TB, nom string, v any) {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "engine", "vectors", nom))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, v); err != nil {
		t.Fatal(err)
	}
}

// v et boite recalculés du seul jeton d'écriture, empreinte d'un lecteur de son jeton :
// engine/vectors/transport-v1.json.
func TestBoiteDeriveeDuJeton(t *testing.T) {
	var v struct {
		Boites []struct {
			Boite, Ecriture, V string
		} `json:"boites"`
		Lecteurs []struct {
			Jeton, Empreinte string
		} `json:"lecteurs"`
	}
	vecteurs(t, "transport-v1.json", &v)
	if len(v.Boites) == 0 || len(v.Lecteurs) == 0 {
		t.Fatal("vecteurs vides")
	}
	for _, c := range v.Boites {
		vv, id := deriver([32]byte(unhex(t, c.Ecriture)))
		if !bytes.Equal(vv[:], unhex(t, c.V)) || !bytes.Equal(id[:], unhex(t, c.Boite)) {
			t.Errorf("%s : %x %x", c.Ecriture, vv, id)
		}
	}
	for _, c := range v.Lecteurs {
		if l := lecteur([32]byte(unhex(t, c.Jeton))); !bytes.Equal(l[:], unhex(t, c.Empreinte)) {
			t.Errorf("%s : %x", c.Jeton, l)
		}
	}
	b := nouveauBanc(t)
	c := v.Boites[0]
	id, err := b.s.Creer([32]byte(unhex(t, c.Ecriture)), [][32]byte{alea32()}, jeton())
	if err != nil || !bytes.Equal(id[:], unhex(t, c.Boite)) {
		t.Fatal(id, err)
	}
}

// Boîte neuve : un jeton dépensé, lecteurs au curseur 0 ; jour de création seulement.
func TestCreationContreJeton(t *testing.T) {
	b := nouveauBanc(t)
	if _, err := b.s.Creer(alea32(), [][32]byte{alea32()}, nil); !errors.Is(err, errJeton) {
		t.Fatal(err)
	}
	for _, n := range []int{0, MaxLecteurs + 1} {
		ls := make([][32]byte, n)
		for i := range ls {
			ls[i] = alea32()
		}
		if _, err := b.s.Creer(alea32(), ls, jeton()); !errors.Is(err, ErrRequete) {
			t.Errorf("%d lecteurs : %v", n, err)
		}
	}
	if len(b.depenses) != 0 || b.compter(t, `SELECT count(*) FROM boites`) != 0 {
		t.Fatal("rien ne devait être dépensé ni créé")
	}
	la := alea32()
	_, id := b.boite(t, la, alea32())
	if len(b.depenses) != 1 {
		t.Fatal(b.depenses)
	}
	if c, trou, err := b.abonner(id, la); c != 0 || trou || err != nil {
		t.Fatal(c, trou, err)
	}
	var cree, dernier int64
	if err := b.db.QueryRow(`SELECT cree, dernier FROM boites`).Scan(&cree, &dernier); err != nil {
		t.Fatal(err)
	}
	if j := b.clk.Now().Unix() / 86400; cree != j || dernier != j {
		t.Fatal(cree, dernier, j)
	}
	if _, _, err := b.abonner(id, alea32()); !errors.Is(err, ErrBoite) {
		t.Fatal("lecteur inconnu :", err)
	}
}

// Boîte existante : lecteurs remplacés sans jeton ; un lecteur gardé garde son curseur, un
// nouveau part du dernier rang, un retiré ne s'abonne plus.
func TestLecteursRemplacesCurseursGardes(t *testing.T) {
	b := nouveauBanc(t)
	la, lb, lc := alea32(), alea32(), alea32()
	e, id := b.boite(t, la, lb)
	b.deposer(t, e, trames(3))
	if _, err := b.s.Acquitter(id, la, 2); err != nil {
		t.Fatal(err)
	}
	if got, err := b.s.Creer(e, [][32]byte{la, lc}, nil); err != nil || got != id {
		t.Fatal(got, err)
	}
	if len(b.depenses) != 1 {
		t.Fatal("jeton dépensé au remplacement")
	}
	for l, want := range map[[32]byte]uint64{la: 2, lc: 3} {
		if c, _, err := b.abonner(id, l); c != want || err != nil {
			t.Error(c, want, err)
		}
	}
	if _, _, err := b.abonner(id, lb); !errors.Is(err, ErrBoite) {
		t.Fatal(err)
	}
	// lb retiré : les trames lues par tous les lecteurs restants (rangs ≤ 2) sont effacées.
	if r := b.rangs(t, id); !slices.Equal(r, []uint64{3}) {
		t.Fatal(r)
	}
}

// Un renvoi (même id) rend le même premier rang et n'ajoute rien.
func TestDepotIdempotent(t *testing.T) {
	b := nouveauBanc(t)
	e, id := b.boite(t, alea32())
	b.deposer(t, e, trames(1))
	var d [16]byte
	rand.Read(d[:])
	ts := trames(3)
	p1, err := b.s.Deposer(e, d, ts)
	if err != nil || p1 != 2 {
		t.Fatal(p1, err)
	}
	b.deposer(t, e, trames(1))
	p2, err := b.s.Deposer(e, d, ts)
	if err != nil || p2 != p1 {
		t.Fatal(p2, err)
	}
	if r := b.rangs(t, id); !slices.Equal(r, []uint64{1, 2, 3, 4, 5}) {
		t.Fatal(r)
	}
}

// Même id de dépôt avec plus de trames que de rangs avant lui : refusé, jamais un rang négatif.
func TestDepotRenvoiPlusLong(t *testing.T) {
	b := nouveauBanc(t)
	e, id := b.boite(t, alea32())
	var d [16]byte
	rand.Read(d[:])
	if p, err := b.s.Deposer(e, d, trames(2)); err != nil || p != 1 {
		t.Fatal(p, err)
	}
	if p, err := b.s.Deposer(e, d, trames(3)); !errors.Is(err, ErrRequete) {
		t.Fatal(p, err)
	}
	if r := b.rangs(t, id); !slices.Equal(r, []uint64{1, 2}) {
		t.Fatal(r)
	}
}

// 16 trames d'un bloc : rangs consécutifs, dans l'ordre, telles que reçues.
func TestDepotAtomique16(t *testing.T) {
	b := nouveauBanc(t)
	e, id := b.boite(t, alea32())
	b.deposer(t, e, trames(2))
	ts := trames(MaxDepot)
	if p := b.deposer(t, e, ts); p != 3 {
		t.Fatal(p)
	}
	lus, err := b.s.Lire(id, 2, 100)
	if err != nil || len(lus) != MaxDepot {
		t.Fatal(len(lus), err)
	}
	for i, x := range lus {
		if x.Rang != uint64(3+i) || !bytes.Equal(x.Trame, ts[i]) {
			t.Fatal(i, x.Rang)
		}
	}
	if lus, _ := b.s.Lire(id, 5, 3); len(lus) != 3 || lus[0].Rang != 6 {
		t.Fatal(lus)
	}
}

// 0 ou 17 trames : refusé, rien n'est rangé.
func TestDepot17Refuse(t *testing.T) {
	b := nouveauBanc(t)
	e, id := b.boite(t, alea32())
	for _, n := range []int{0, MaxDepot + 1} {
		if _, err := b.s.Deposer(e, [16]byte{1}, trames(n)); !errors.Is(err, ErrRequete) {
			t.Error(n, err)
		}
	}
	if r := b.rangs(t, id); len(r) != 0 {
		t.Fatal(r)
	}
}

// Cas « en-tete » de la section refus de shc4-v1.json : refusés au dépôt, même au milieu d'un
// bloc valide ; trames valides de la section trames : lues comme le moteur (bit volatil).
func TestEnTeteInvalideRefuse(t *testing.T) {
	var v struct {
		Trames []struct {
			Label, Trame string
			EnTete       struct {
				Volatile bool `json:"volatile"`
			} `json:"en_tete"`
		} `json:"trames"`
		Refus []struct {
			Label, Trame, Couche string
		} `json:"refus"`
	}
	vecteurs(t, "shc4-v1.json", &v)
	for _, c := range v.Trames {
		if vol, err := LireEnTete4(unhex(t, c.Trame)); err != nil || vol != c.EnTete.Volatile {
			t.Errorf("%s : %v %v", c.Label, vol, err)
		}
	}
	b := nouveauBanc(t)
	e, id := b.boite(t, alea32())
	n := 0
	for _, c := range v.Refus {
		if c.Couche != "en-tete" {
			continue
		}
		n++
		tr := unhex(t, c.Trame)
		if _, err := LireEnTete4(tr); !errors.Is(err, ErrRequete) {
			t.Errorf("%s : %v", c.Label, err)
		}
		if _, err := b.s.Deposer(e, [16]byte{byte(n)}, [][]byte{trame(false), tr}); !errors.Is(err, ErrRequete) {
			t.Errorf("%s : %v", c.Label, err)
		}
	}
	if n == 0 {
		t.Fatal("aucun cas en-tete")
	}
	if r := b.rangs(t, id); len(r) != 0 {
		t.Fatal(r)
	}
}

// Une trame volatile n'est jamais rangée : le dépôt la refuse.
func TestVolatilJamaisRange(t *testing.T) {
	b := nouveauBanc(t)
	e, id := b.boite(t, alea32())
	if _, err := b.s.Deposer(e, [16]byte{1}, [][]byte{trame(true)}); !errors.Is(err, ErrRequete) {
		t.Fatal(err)
	}
	if _, err := b.s.Deposer(e, [16]byte{2}, [][]byte{trame(false), trame(true)}); !errors.Is(err, ErrRequete) {
		t.Fatal(err)
	}
	if r := b.rangs(t, id); len(r) != 0 {
		t.Fatal(r)
	}
}

// Jeton déjà dépensé : refus, rien n'est créé.
func TestJetonDepenseAvantCreation(t *testing.T) {
	b := nouveauBanc(t)
	j := jeton()
	if _, err := b.s.Creer(alea32(), [][32]byte{alea32()}, j); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Creer(alea32(), [][32]byte{alea32()}, j); !errors.Is(err, errJeton) {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT count(*) FROM boites`); n != 1 {
		t.Fatal(n)
	}
}

// Verifier rend la boîte du jeton sans rien écrire ; jeton inconnu : ErrBoite.
func TestVerifierSansEcrire(t *testing.T) {
	b := nouveauBanc(t)
	e, id := b.boite(t, alea32())
	ch := b.compter(t, `SELECT total_changes()`)
	if got, err := b.s.Verifier(Acces{Ecriture: e}); err != nil || got != id {
		t.Fatal(got, err)
	}
	if _, err := b.s.Verifier(Acces{Ecriture: alea32()}); !errors.Is(err, ErrBoite) {
		t.Fatal(err)
	}
	if b.compter(t, `SELECT total_changes()`) != ch {
		t.Fatal("Verifier a écrit")
	}
	if _, err := b.s.Deposer(alea32(), [16]byte{1}, trames(1)); !errors.Is(err, ErrBoite) {
		t.Fatal(err)
	}
}

// MaxTrames gardées au plus : au-delà ErrPleine, rien d'ajouté ; de la place après lecture.
func TestBoitePleine(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	for range MaxTrames / MaxDepot {
		b.deposer(t, e, trames(MaxDepot))
	}
	if _, err := b.s.Deposer(e, [16]byte{1}, trames(1)); !errors.Is(err, ErrPleine) {
		t.Fatal(err)
	}
	if _, err := b.s.Acquitter(id, l, 1); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Deposer(e, [16]byte{1}, trames(2)); !errors.Is(err, ErrPleine) {
		t.Fatal(err)
	}
	if p := b.deposer(t, e, trames(1)); p != MaxTrames+1 {
		t.Fatal(p)
	}
}

// Les trames effacées par l'âge (les plus anciennes) rendent leur place, comme les trames lues.
func TestPleineApresPurge(t *testing.T) {
	b := nouveauBanc(t)
	e, id := b.boite(t, alea32())
	for range MaxTrames/MaxDepot - 1 {
		b.deposer(t, e, trames(MaxDepot))
	}
	b.clk.Add(24 * time.Hour)
	b.deposer(t, e, trames(MaxDepot))
	if _, err := b.s.Deposer(e, [16]byte{1}, trames(1)); !errors.Is(err, ErrPleine) {
		t.Fatal(err)
	}
	b.clk.Add((JoursTrames - 1) * 24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if r := b.rangs(t, id); len(r) != MaxDepot {
		t.Fatal(len(r))
	}
	for range MaxTrames/MaxDepot - 1 {
		b.deposer(t, e, trames(MaxDepot))
	}
	if _, err := b.s.Deposer(e, [16]byte{1}, trames(1)); !errors.Is(err, ErrPleine) {
		t.Fatal(err)
	}
}

// Boîte effacée par la purge entre la vérification de Creer (boîte vue : aucun jeton dépensé) et
// sa transaction : rien n'est recréé sans jeton, ErrReessayer (le client refait, et dépense alors
// un jeton).
func TestCreerCourseAvecPurge(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, _ := b.boite(t, l)
	b.clk.Add(JoursVide * 24 * time.Hour)
	crochetCreer = func() {
		if err := b.s.Purger(b.clk.Now()); err != nil {
			t.Error(err)
		}
	}
	defer func() { crochetCreer = nil }()
	if _, err := b.s.Creer(e, [][32]byte{l}, nil); !errors.Is(err, ErrReessayer) {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT count(*) FROM boites`); n != 0 || len(b.depenses) != 1 {
		t.Fatal("boîte recréée sans jeton", n, b.depenses)
	}
	crochetCreer = nil
	if _, err := b.s.Creer(e, [][32]byte{l}, jeton()); err != nil || len(b.depenses) != 2 {
		t.Fatal(err, b.depenses)
	}
}

// Boîte fermée entre la vérification de Creer et sa transaction : refusée, lecteurs inchangés.
func TestCreerCourseAvecFermeture(t *testing.T) {
	b := nouveauBanc(t)
	l, neuf := alea32(), alea32()
	e, id := b.boite(t, l)
	crochetCreer = func() {
		if err := b.s.Fermer(id, l); err != nil {
			t.Error(err)
		}
	}
	defer func() { crochetCreer = nil }()
	if _, err := b.s.Creer(e, [][32]byte{neuf}, nil); !errors.Is(err, ErrFermee) {
		t.Fatal(err)
	}
	h := lecteur(neuf)
	if n := b.compter(t, `SELECT count(*) FROM lecteurs WHERE l=?`, h[:]); n != 0 {
		t.Fatal("lecteur posé sur une boîte fermée")
	}
}

// Une trame est effacée quand tous les lecteurs l'ont acquittée.
func TestEffaceQuandTousOntLu(t *testing.T) {
	b := nouveauBanc(t)
	la, lb := alea32(), alea32()
	e, id := b.boite(t, la, lb)
	b.deposer(t, e, trames(3))
	if _, err := b.s.Acquitter(id, la, 3); err != nil {
		t.Fatal(err)
	}
	if r := b.rangs(t, id); len(r) != 3 {
		t.Fatal(r)
	}
	if _, err := b.s.Acquitter(id, lb, 2); err != nil {
		t.Fatal(err)
	}
	if r := b.rangs(t, id); !slices.Equal(r, []uint64{3}) {
		t.Fatal(r)
	}
	if _, err := b.s.Acquitter(id, alea32(), 3); !errors.Is(err, ErrBoite) {
		t.Fatal(err)
	}
}

// Le curseur ne recule pas.
func TestCurseurNeReculePas(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l, alea32())
	b.deposer(t, e, trames(3))
	if _, err := b.s.Acquitter(id, l, 3); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Acquitter(id, l, 1); err != nil {
		t.Fatal(err)
	}
	if c, _, _ := b.abonner(id, l); c != 3 {
		t.Fatal(c)
	}
}

// Acquittement au-delà du dernier rang (jusqu'à 2^64 - 1) : celui du dernier rang, sans erreur ;
// les trames lues par tous sont effacées, les suivantes restent à lire.
func TestAcquitterAuDelaDuDernier(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	b.deposer(t, e, trames(3))
	for _, r := range []uint64{4, 1 << 63, ^uint64(0)} {
		if _, err := b.s.Acquitter(id, l, r); err != nil {
			t.Fatal(r, err)
		}
		if c, _, _ := b.abonner(id, l); c != 3 {
			t.Fatal(r, c)
		}
	}
	if r := b.rangs(t, id); len(r) != 0 {
		t.Fatal(r)
	}
	if b.deposer(t, e, trames(1)) != 4 || !slices.Equal(b.rangs(t, id), []uint64{4}) {
		t.Fatal(b.rangs(t, id))
	}
}

// Trame du jour J gardée à J+6, effacée à J+7 ; seul le jour est rangé.
func TestPurge7Jours(t *testing.T) {
	if JoursTrames != 7 || JoursVide != 30 {
		t.Fatal("bornes : 7 jours pour les trames, 30 pour une boîte jamais utilisée")
	}
	b := nouveauBanc(t)
	e, id := b.boite(t, alea32())
	b.deposer(t, e, trames(1))
	b.clk.Add(24 * time.Hour)
	b.deposer(t, e, trames(1))
	if n := b.compter(t, `SELECT count(*) FROM trames WHERE jour=?`, b.clk.Now().Unix()/86400); n != 1 {
		t.Fatal(n)
	}
	b.clk.Add((JoursTrames - 2) * 24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil || len(b.rangs(t, id)) != 2 {
		t.Fatal(err)
	}
	b.clk.Add(24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if r := b.rangs(t, id); !slices.Equal(r, []uint64{2}) {
		t.Fatal(r)
	}
}

// Un lecteur dont le curseur est sous le plus grand rang effacé par l'âge l'apprend à
// l'abonnement ; un lecteur à jour, non.
func TestTrouApresPurge(t *testing.T) {
	b := nouveauBanc(t)
	la, lb := alea32(), alea32()
	e, id := b.boite(t, la, lb)
	b.deposer(t, e, trames(2))
	if _, err := b.s.Acquitter(id, lb, 2); err != nil {
		t.Fatal(err)
	}
	b.clk.Add(JoursTrames * 24 * time.Hour)
	b.deposer(t, e, trames(1))
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if c, trou, err := b.abonner(id, la); c != 0 || !trou || err != nil {
		t.Fatal(c, trou, err)
	}
	if _, trou, _ := b.abonner(id, lb); trou {
		t.Fatal("lecteur à jour")
	}
	if lus, _ := b.s.Lire(id, 0, 10); len(lus) != 1 || lus[0].Rang != 3 {
		t.Fatal(lus)
	}
}

// Le point le plus haut est gardé ; une époque égale ou inférieure ne change rien.
func TestPointPlusHautGarde(t *testing.T) {
	b := nouveauBanc(t)
	e, _ := b.boite(t, alea32())
	if err := b.s.PoserPoint(e, point(3, 3)[:TaillePoint-1]); !errors.Is(err, ErrRequete) {
		t.Fatal(err)
	}
	if err := b.s.PoserPoint(e, point(0, 0)); !errors.Is(err, ErrPerime) {
		t.Fatal(err)
	}
	if err := b.s.PoserPoint(e, point(3, 3)); err != nil {
		t.Fatal(err)
	}
	for _, ep := range []uint64{3, 2} {
		if err := b.s.PoserPoint(e, point(ep, 9)); !errors.Is(err, ErrPerime) {
			t.Fatal(ep, err)
		}
	}
	if ep, p, err := b.s.LirePoint(Acces{Ecriture: e}, 0); ep != 3 || !bytes.Equal(p, point(3, 3)) || err != nil {
		t.Fatal(ep, err)
	}
	if err := b.s.PoserPoint(alea32(), point(9, 9)); !errors.Is(err, ErrBoite) {
		t.Fatal(err)
	}
}

// L'époque gardée est celle des octets 4 à 11 du point ; EpoqueMax (2^53) acceptée.
func TestPointEpoqueLueDansLePoint(t *testing.T) {
	b := nouveauBanc(t)
	e, _ := b.boite(t, alea32())
	for _, ep := range []uint64{0x0102030405060708 & (EpoqueMax - 1), EpoqueMax} {
		if err := b.s.PoserPoint(e, point(ep, 1)); err != nil {
			t.Fatal(ep, err)
		}
		if got, p, err := b.s.LirePoint(Acces{Ecriture: e}, 0); got != ep || !bytes.Equal(p, point(ep, 1)) || err != nil {
			t.Fatal(ep, got, err)
		}
	}
}

// Point sans la marque « SHP1 » : refusé, rien de gardé.
func TestPointMarqueFausse(t *testing.T) {
	b := nouveauBanc(t)
	e, _ := b.boite(t, alea32())
	for _, m := range []string{"SHP0", "shp1", "SHC4", "\x00\x00\x00\x00"} {
		p := point(1, 1)
		copy(p, m)
		if err := b.s.PoserPoint(e, p); !errors.Is(err, ErrRequete) {
			t.Fatal(m, err)
		}
	}
	if _, _, err := b.s.LirePoint(Acces{Ecriture: e}, 0); !errors.Is(err, ErrPasDePoint) {
		t.Fatal(err)
	}
}

// Époque au-delà de 2^53 (non exacte en JavaScript) : refusée, le point gardé reste.
func TestPointEpoqueTropGrande(t *testing.T) {
	b := nouveauBanc(t)
	e, _ := b.boite(t, alea32())
	if err := b.s.PoserPoint(e, point(5, 5)); err != nil {
		t.Fatal(err)
	}
	for _, ep := range []uint64{EpoqueMax + 1, 1 << 63, ^uint64(0)} {
		if err := b.s.PoserPoint(e, point(ep, 9)); !errors.Is(err, ErrRequete) {
			t.Fatal(ep, err)
		}
	}
	if ep, p, _ := b.s.LirePoint(Acces{Ecriture: e}, 0); ep != 5 || !bytes.Equal(p, point(5, 5)) {
		t.Fatal(ep)
	}
}

// Boîte connue sans point : ErrPasDePoint (à relire), distinct d'une boîte inconnue.
func TestLirePointAbsent(t *testing.T) {
	b := nouveauBanc(t)
	e, _ := b.boite(t, alea32())
	if ep, p, err := b.s.LirePoint(Acces{Ecriture: e}, 0); !errors.Is(err, ErrPasDePoint) || errors.Is(err, ErrBoite) || ep != 0 || p != nil {
		t.Fatal(ep, p, err)
	}
}

// Boîte inconnue (jamais créée, ou effacée par la purge) : ErrBoite, jamais ErrPasDePoint.
func TestLirePointBoiteInconnue(t *testing.T) {
	b := nouveauBanc(t)
	if _, _, err := b.s.LirePoint(Acces{Ecriture: alea32()}, 0); !errors.Is(err, ErrBoite) {
		t.Fatal(err)
	}
	e, _ := b.boite(t, alea32())
	if err := b.s.PoserPoint(e, point(1, 0)); err != nil {
		t.Fatal(err)
	}
	b.clk.Add(396 * 24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if _, _, err := b.s.LirePoint(Acces{Ecriture: e}, 0); !errors.Is(err, ErrBoite) {
		t.Fatal(err)
	}
}

// Boîte effacée, lecteurs, trames et point compris, JoursBoite jours après son dernier dépôt.
func TestBoiteEcheance(t *testing.T) {
	b := nouveauBanc(t)
	e, _ := b.boite(t, alea32())
	b.clk.Add(10 * 24 * time.Hour)
	b.deposer(t, e, trames(1))
	if err := b.s.PoserPoint(e, point(1, 0)); err != nil {
		t.Fatal(err)
	}
	b.clk.Add((JoursBoite - 1) * 24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Verifier(Acces{Ecriture: e}); err != nil {
		t.Fatal("effacée trop tôt :", err)
	}
	b.clk.Add(24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	for _, tb := range []string{"boites", "lecteurs", "trames", "morceaux_point"} {
		if n := b.compter(t, `SELECT count(*) FROM `+tb); n != 0 {
			t.Error(tb, n)
		}
	}
}

// Boîte jamais utilisée : effacée 30 jours après sa création.
func TestBoiteJamaisUtilisee30Jours(t *testing.T) {
	b := nouveauBanc(t)
	e, _ := b.boite(t, alea32())
	b.clk.Add(29 * 24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Verifier(Acces{Ecriture: e}); err != nil {
		t.Fatal(err)
	}
	b.clk.Add(24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if b.compter(t, `SELECT count(*) FROM boites`)+b.compter(t, `SELECT count(*) FROM lecteurs`) != 0 {
		t.Fatal("boîte jamais utilisée gardée")
	}
}

// Colonnes exactement celles du plan : aucune heure (sauf fichiers.fin, canaux.fin et la fin d'un lien de groupe),
// aucun compte, aucune IP.
func TestColonnesBoites(t *testing.T) {
	b := nouveauBanc(t)
	for tb, want := range map[string][]string{
		"boites":          {"boite", "v", "cree", "dernier", "rang", "trou", "epoque", "inacheve", "fermee", "groupe", "point_administre", "canal"},
		"lecteurs":        {"boite", "l", "curseur", "administre", "acces"},
		"trames":          {"boite", "rang", "jour", "id", "trame"},
		"fichiers":        {"fichier", "boite", "auteur", "morceaux", "jours", "fin", "masque"},
		"attendus":        {"fichier", "l"},
		"liens_groupe":    {"boite", "marque", "lien", "fin", "seul", "accueil"},
		"liens_poses":     {"lien", "boite", "fin", "seul", "accueil"},
		"demandes_groupe": {"boite", "l", "marque", "jour", "demande"},
		"canaux":          {"boite", "n", "v", "marque", "avis", "lien", "fin", "suspendu", "accueil"},
		"abonnes":         {"boite", "l", "numero", "servi", "marque", "jour", "remise", "fiche", "reponses"},
		"colis":           {"boite", "l", "v", "colis"},
		"partis":          {"boite", "l", "fiche"},
		"cles_canal":      {"cle", "boite", "fin"},
		"signales_canal":  {"publication", "boite", "jour", "motif", "texte"},
		"demandes_canal":  {"boite", "l", "marque", "jour", "demande"},
		"places":          {"h", "boite", "l", "jour", "rendu", "moments"},
		"places_moments":  {"m", "l", "morceaux"},
		"morceaux_point":  {"boite", "epoque", "administre", "i", "point"},
	} {
		rows, err := b.db.Query(`SELECT name FROM pragma_table_info(?)`, tb)
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for rows.Next() {
			var n string
			rows.Scan(&n)
			got = append(got, n)
		}
		rows.Close()
		if !slices.Equal(got, want) {
			t.Errorf("%s : %v", tb, got)
		}
	}
	if n := b.compter(t, `SELECT count(*) FROM sqlite_schema WHERE type='table'`); n != 19 {
		t.Fatal(n, "tables")
	}
	var sd int
	if err := b.db.QueryRow(`PRAGMA secure_delete`).Scan(&sd); err != nil || sd != 1 {
		t.Fatal("secure_delete", sd, err)
	}
	if fi, err := os.Stat(b.chemin(t)); err != nil || fi.Mode().Perm() != 0o600 {
		t.Fatal(fi.Mode(), err)
	}
}

func (b *banc) chemin(t testing.TB) string {
	t.Helper()
	var f string
	if err := b.db.QueryRow(`SELECT file FROM pragma_database_list WHERE name='main'`).Scan(&f); err != nil {
		t.Fatal(err)
	}
	return f
}

// deploy/sauvegarder.sh ne sauvegarde que comptes.db et stats.db : messagerie.db jamais
// (trames gardées JoursTrames jours, copies comprises).
func TestJamaisSauvegardee(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "deploy", "sauvegarder.sh"))
	if err != nil {
		t.Fatal(err)
	}
	var bases []string
	for _, m := range regexp.MustCompile(`(?m)^\s*sauver (\S+)$|\bdata/(\S+)\.db`).FindAllSubmatch(raw, -1) {
		bases = append(bases, string(m[1])+string(m[2]))
	}
	if !slices.Equal(bases, []string{"$1", "comptes", "stats"}) || regexp.MustCompile(`(?m)^[^#\n]*messagerie`).Match(raw) {
		t.Fatal(bases)
	}
}

// Rien d'autre que ecriture et jetons de lecture n'entre : la base ne garde ni l'un ni l'autre,
// seulement v et les empreintes des lecteurs.
func TestJetonsJamaisGardes(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, _ := b.boite(t, l)
	b.deposer(t, e, trames(1))
	b.db.Exec(`PRAGMA wal_checkpoint(TRUNCATE)`)
	raw, err := os.ReadFile(b.chemin(t))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, e[:]) || bytes.Contains(raw, l[:]) {
		t.Fatal("jeton en clair dans messagerie.db")
	}
	v := sha256.Sum256(append([]byte(prefixeVerif), e[:]...))
	if !bytes.Contains(raw, v[:]) {
		t.Fatal("v absent : lecture de la base ratée")
	}
}

// Budget de la messagerie : trames × 4 140 et points gardés × 65 536 ; au-delà, ErrPleine, rien
// d'écrit ; un point remplacé ne prend rien de plus.
func TestBudgetMessagerieRefuse(t *testing.T) {
	b := nouveauBanc(t)
	b.s = b.service(t, 3*TailleTrame+TaillePoint)
	e, id := b.boite(t, alea32())
	if err := b.s.PoserPoint(e, point(1, 1)); err != nil {
		t.Fatal(err)
	}
	b.deposer(t, e, trames(2))
	if _, err := b.s.Deposer(e, [16]byte{1}, trames(2)); !errors.Is(err, ErrPleine) {
		t.Fatal(err)
	}
	b.deposer(t, e, trames(1))
	if o := b.s.Octets(); o != 3*TailleTrame+TaillePoint {
		t.Fatal(o)
	}
	if err := b.s.PoserPoint(e, point(2, 2)); err != nil {
		t.Fatal("point remplacé refusé :", err)
	}
	e2, _ := b.boite(t, alea32())
	if err := b.s.PoserPoint(e2, point(1, 1)); !errors.Is(err, ErrPleine) {
		t.Fatal(err)
	}
	if _, err := b.s.Deposer(e, [16]byte{2}, trames(1)); !errors.Is(err, ErrPleine) {
		t.Fatal(err)
	}
	if o := b.s.Octets(); o != 3*TailleTrame+TaillePoint || len(b.rangs(t, id)) != 3 {
		t.Fatal(o, b.rangs(t, id))
	}
	if _, _, err := b.s.LirePoint(Acces{Ecriture: e2}, 0); !errors.Is(err, ErrPasDePoint) {
		t.Fatal(err)
	}
}

// La place revient quand les trames sont lues par tous, effacées par l'âge, ou que la boîte et
// son point sont effacés ; un renvoi d'un dépôt gardé ne prend rien.
func TestBudgetLibereApresEffacement(t *testing.T) {
	b := nouveauBanc(t)
	b.s = b.service(t, 2*TailleTrame+TaillePoint)
	l := alea32()
	e, id := b.boite(t, l)
	if err := b.s.PoserPoint(e, point(1, 1)); err != nil {
		t.Fatal(err)
	}
	b.deposer(t, e, trames(2))
	if _, err := b.s.Deposer(e, [16]byte{1}, trames(1)); !errors.Is(err, ErrPleine) {
		t.Fatal(err)
	}
	if _, err := b.s.Acquitter(id, l, 2); err != nil {
		t.Fatal(err)
	}
	if o := b.s.Octets(); o != TaillePoint {
		t.Fatal("après lecture :", o)
	}
	if p, err := b.s.Deposer(e, [16]byte{1}, trames(2)); err != nil || p != 3 {
		t.Fatal(p, err)
	}
	if p, err := b.s.Deposer(e, [16]byte{1}, trames(2)); err != nil || p != 3 || b.s.Octets() != 2*TailleTrame+TaillePoint {
		t.Fatal("renvoi :", p, err, b.s.Octets())
	}
	b.clk.Add(JoursTrames * 24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if o := b.s.Octets(); o != TaillePoint {
		t.Fatal("après la purge des trames :", o)
	}
	b.clk.Add(JoursBoite * 24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if o := b.s.Octets(); o != 0 || b.compter(t, `SELECT count(*) FROM boites`) != 0 {
		t.Fatal("après l'effacement de la boîte :", o)
	}
	// Lecteurs remplacés : les trames que les lecteurs gardés ont toutes lues sont effacées.
	l2 := alea32()
	e, id = b.boite(t, l, l2)
	b.deposer(t, e, trames(2))
	if _, err := b.s.Acquitter(id, l, 2); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Creer(e, [][32]byte{l}, nil); err != nil || b.s.Octets() != 0 {
		t.Fatal(err, b.s.Octets())
	}
}

// Octets lus dans messagerie.db au démarrage du service ; place réservée : le budget, ou les octets
// s'ils le dépassent.
func TestOctetsAuDemarrage(t *testing.T) {
	b := nouveauBanc(t)
	e, _ := b.boite(t, alea32())
	b.deposer(t, e, trames(3))
	if err := b.s.PoserPoint(e, point(1, 1)); err != nil {
		t.Fatal(err)
	}
	b.boite(t, alea32())
	s := b.service(t, 1)
	if o := s.Octets(); o != 3*TailleTrame+TaillePoint || s.Place() != o {
		t.Fatal(o, s.Place())
	}
	if p := b.s.Place(); p != 1<<40 {
		t.Fatal("place réservée :", p)
	}
}

// Purge par lots de PurgeLot trames, une transaction par lot ; après chaque lot, chaque boîte a
// son trou au rang qui précède sa première trame gardée (trou et effacement du même lot dans la
// même transaction).
func TestPurgeParLots(t *testing.T) {
	b := nouveauBanc(t)
	const n = 2500
	var ids [][16]byte
	for i := 0; i < n; i += MaxTrames {
		e, id := b.boite(t, alea32())
		ids = append(ids, id)
		for j := 0; j < min(MaxTrames, n-i); j += MaxDepot {
			b.deposer(t, e, trames(min(MaxDepot, n-i-j)))
		}
	}
	b.clk.Add(JoursTrames * 24 * time.Hour)
	var restes []int
	crochetPurge = func() {
		restes = append(restes, b.compter(t, `SELECT count(*) FROM trames`))
		for _, id := range ids {
			var trou, rang int64
			var premier sql.NullInt64
			if err := b.db.QueryRow(`SELECT trou, rang, (SELECT min(rang) FROM trames WHERE boite=?1) FROM boites WHERE boite=?1`,
				id[:]).Scan(&trou, &rang, &premier); err != nil {
				t.Fatal(err)
			}
			if premier.Valid && premier.Int64 != trou+1 || !premier.Valid && trou != rang {
				t.Fatalf("lot %d : trou %d, première trame %v, rang %d", len(restes), trou, premier, rang)
			}
		}
	}
	t.Cleanup(func() { crochetPurge = nil })
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(restes, []int{n - PurgeLot, n - 2*PurgeLot, 0}) || PurgeLot != 1000 {
		t.Fatal(restes)
	}
	if o := b.s.Octets(); o != 0 {
		t.Fatal(o)
	}
}

// Le choix des boîtes échues parcourt la table hors de l'écriture ; celle-ci ne passe que par la clé.
func TestPurgerBoitesSansParcours(t *testing.T) {
	b := nouveauBanc(t)
	rows, err := b.db.Query(`EXPLAIN QUERY PLAN DELETE FROM boites WHERE boite IN `+lotBoites, 0, 0, "[]")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var x int
		var plan string
		if err := rows.Scan(&x, &x, &x, &plan); err != nil {
			t.Fatal(err)
		}
		if strings.Contains(plan, "SCAN boites") {
			t.Error(plan)
		}
	}
}

// Seules partent les boîtes du lot encore échues au moment d'écrire : ni une boîte utilisée entre-temps, ni une boîte hors du lot.
func TestPurgerBoiteRouverte(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	_, hors := b.boite(t, l)
	e, _ := b.boite(t, l)
	b.deposer(t, e, trames(1))
	_, vide := b.boite(t, l)
	b.clk.Add(JoursVide * 24 * time.Hour)
	_, neuve := b.boite(t, l)
	j := b.clk.Now().Unix() / jourS
	_, utilisee := deriver(e)
	if err := b.s.effacerBoites(j, [][16]byte{vide, neuve, utilisee}); err != nil {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT count(*) FROM boites WHERE boite IN (?,?,?)`, hors[:], neuve[:], utilisee[:]); n != 3 {
		t.Fatal(n)
	}
	if n := b.compter(t, `SELECT count(*) FROM boites`); n != 3 {
		t.Fatal(n)
	}
}

// La durée de vie d'une boîte compte depuis son dernier dépôt ou abonnement : gardée au 429e jour après
// lui, qu'il ait été écrit ou non ; un abonnement n'écrit que si le jour gardé a plus de 7 jours.
func TestBoiteGardeeSiOuverte(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	b.deposer(t, e, trames(1))
	ecrit := func(jours int) bool {
		t.Helper()
		b.clk.Add(time.Duration(jours) * 24 * time.Hour)
		avant := b.compter(t, `SELECT total_changes()`)
		if _, _, err := b.abonner(id, l); err != nil {
			t.Fatal(err)
		}
		return b.compter(t, `SELECT total_changes()`) != avant
	}
	if ecrit(0) || ecrit(1) || ecrit(6) || !ecrit(1) || ecrit(0) || ecrit(7) {
		t.Fatal("écritures")
	}
	b.clk.Add(429 * 24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Verifier(Acces{Ecriture: e}); err != nil {
		t.Fatal("boîte ouverte il y a 429 jours effacée :", err)
	}
	b.clk.Add(24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Verifier(Acces{Ecriture: e}); !errors.Is(err, ErrBoite) {
		t.Fatal(err)
	}
}

// Trames lues par tous, trames et boîtes échues, point remplacé : illisibles aussi dans le WAL.
func TestEffaceVideLeWAL(t *testing.T) {
	lisible := func(b *banc, x []byte) bool {
		for _, f := range []string{b.chemin(t), b.chemin(t) + "-wal"} {
			raw, err := os.ReadFile(f)
			if err != nil {
				t.Fatal(err)
			}
			if bytes.Contains(raw, x[200:264]) {
				return true
			}
		}
		return false
	}
	l := alea32()
	for nom, effacer := range map[string]func(b *banc, e [32]byte, id [16]byte) error{
		"acquitter": func(b *banc, _ [32]byte, id [16]byte) error { _, err := b.s.Acquitter(id, l, 1); return err },
		"creer": func(b *banc, e [32]byte, id [16]byte) error {
			l2 := alea32()
			if _, err := b.s.Creer(e, [][32]byte{l, l2}, nil); err != nil {
				return err
			}
			_, err := b.s.Creer(e, [][32]byte{l2}, nil)
			return err
		},
		"purger": func(b *banc, _ [32]byte, _ [16]byte) error {
			return b.s.Purger(b.clk.Now().Add(JoursTrames * 24 * time.Hour))
		},
		"point":            func(b *banc, e [32]byte, _ [16]byte) error { return b.s.PoserPoint(e, point(2, 0xB1)) },
		"point, fermeture": func(b *banc, _ [32]byte, id [16]byte) error { return b.s.Fermer(id, l) },
	} {
		t.Run(nom, func(t *testing.T) {
			b := nouveauBanc(t)
			e, id := b.boite(t, l)
			x := trame(false)
			if strings.HasPrefix(nom, "point") {
				x = point(1, 0xA7)
				if err := b.s.PoserPoint(e, x); err != nil {
					t.Fatal(err)
				}
			} else {
				b.deposer(t, e, [][]byte{x})
			}
			if !lisible(b, x) {
				t.Fatal("jamais écrit : la recherche ne prouve rien")
			}
			if err := effacer(b, e, id); err != nil {
				t.Fatal(err)
			}
			for fin := time.Now().Add(5 * time.Second); lisible(b, x); time.Sleep(20 * time.Millisecond) {
				if time.Now().After(fin) {
					t.Fatal("encore lisible sur le disque")
				}
			}
		})
	}
}

// Tables ordinaires (une clé WITHOUT ROWID relirait les points voisins à chaque recherche), à des rowid au
// hasard : ni l'ordre des créations ni celui des points posés n'est écrit.
func TestBoitesRowidAuHasard(t *testing.T) {
	b := nouveauBanc(t)
	for range 3 {
		e, _ := b.boite(t, alea32())
		if err := b.s.PoserPoint(e, point(1, 1)); err != nil {
			t.Fatal(err)
		}
	}
	for _, tb := range []string{"boites", "morceaux_point"} {
		if n := b.compter(t, `SELECT count(*) FROM `+tb+` WHERE abs(rowid) > 1000`); n != 3 {
			t.Fatal(tb, n, "rowid au hasard sur 3")
		}
	}
}

// Coupure de courant à n'importe quel octet écrit pendant le remplacement d'un point (journal coupé là) : la
// boîte garde un point entier, celui de son époque, l'ancien ou le nouveau, et son compte d'octets est juste.
func TestPointCoupure(t *testing.T) {
	b := nouveauBanc(t)
	e, _ := b.boite(t, alea32())
	points := map[uint64][]byte{1: point(1, 1), 2: point(2, 2), 3: morceau(3, 0, 2, 3)}
	if err := b.s.PoserPoint(e, points[1]); err != nil {
		t.Fatal(err)
	}
	if err := store.Checkpoint(b.db); err != nil {
		t.Fatal(err)
	}
	s, err := NewService(b.db, nil, b.clk.Now, 1<<40, 1<<30, nil) // sans vidage : tout reste au journal
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	for _, p := range [][]byte{points[2], points[3], morceau(3, 1, 2, 4)} {
		if err := s.PoserPoint(e, p); err != nil {
			t.Fatal(err)
		}
	}
	base, err := os.ReadFile(b.chemin(t))
	if err != nil {
		t.Fatal(err)
	}
	journal, err := os.ReadFile(b.chemin(t) + "-wal")
	if err != nil {
		t.Fatal(err)
	}
	vus := map[uint64]int{}
	const cadre = 24 + 4096
	for fin := 32 + cadre/2; fin < len(journal)+cadre/2; fin += cadre / 2 {
		f := filepath.Join(t.TempDir(), "messagerie.db")
		if err := errors.Join(os.WriteFile(f, base, 0o600), os.WriteFile(f+"-wal", journal[:min(fin, len(journal))], 0o600)); err != nil {
			t.Fatal(err)
		}
		db, err := OuvrirBase(f)
		if err != nil {
			t.Fatal(err)
		}
		s, err := NewService(db, nil, b.clk.Now, 1<<40, 1<<30, nil)
		if err != nil {
			t.Fatal(err)
		}
		ep, p, err := s.LirePoint(Acces{Ecriture: e}, 0)
		if err != nil || !bytes.Equal(p, points[ep]) {
			t.Fatal("coupure à l'octet", fin, ": époque", ep, err)
		}
		var n int64
		if err := db.QueryRow(`SELECT count(*) FROM morceaux_point`).Scan(&n); err != nil || s.Octets() != n*TaillePoint {
			t.Fatal(n, s.Octets(), err)
		}
		if _, p, err = s.LirePoint(Acces{Ecriture: e}, 1); ep == 3 && (err != nil || !bytes.Equal(p, morceau(3, 1, 2, 4))) {
			t.Fatal("coupure à l'octet", fin, ": second morceau", err)
		}
		vus[ep]++
		s.Close()
		db.Close()
	}
	if len(vus) != 3 {
		t.Fatal("époques vues :", vus)
	}
}

// Boîte et point changent ensemble : la mise à jour de l'une refusée, l'autre ne bouge pas.
func TestPointEtBoiteEnsemble(t *testing.T) {
	b := nouveauBanc(t)
	e, _ := b.boite(t, alea32())
	if err := b.s.PoserPoint(e, point(1, 1)); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`CREATE TRIGGER panne BEFORE UPDATE OF epoque ON boites BEGIN SELECT raise(ABORT, 'panne'); END`); err != nil {
		t.Fatal(err)
	}
	if err := b.s.PoserPoint(e, point(2, 2)); err == nil {
		t.Fatal("accepté")
	}
	if ep, p, err := b.s.LirePoint(Acces{Ecriture: e}, 0); ep != 1 || !bytes.Equal(p, point(1, 1)) || err != nil || b.s.Octets() != TaillePoint {
		t.Fatal(ep, err, b.s.Octets())
	}
}

// Base d'une autre version, plus ancienne ou plus récente : jamais ouverte, jamais changée.
func TestBaseAutreVersion(t *testing.T) {
	for _, v := range []int{1, 3, VersionBase + 1} {
		p := filepath.Join(t.TempDir(), "messagerie.db")
		db, err := OuvrirBase(p)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(fmt.Sprintf(`PRAGMA user_version=%d`, v)); err != nil {
			t.Fatal(err)
		}
		db.Close()
		if db, err := OuvrirBase(p); !errors.Is(err, ErrBaseVersion) || db != nil {
			t.Fatal(v, err)
		}
	}
}

// Fermeture par un lecteur : trames et point effacés, place rendue, plus aucun dépôt, trame
// volatile, point ni remplacement de lecteurs ; définitif ; les lecteurs restent et l'apprennent
// en s'abonnant. La base ne garde qu'un bit : ni qui a fermé ni quand.
func TestFermer(t *testing.T) {
	b := nouveauBanc(t)
	l1, l2 := alea32(), alea32()
	e, id := b.boite(t, l1, l2)
	b.deposer(t, e, trames(3))
	if err := b.s.PoserPoint(e, point(1, 1)); err != nil {
		t.Fatal(err)
	}
	avant := b.compter(t, `SELECT dernier FROM boites`)
	b.clk.Add(24 * time.Hour)
	if err := b.s.Fermer(id, l1); err != nil {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT count(*) FROM trames`); n != 0 {
		t.Fatal(n, "trames gardées")
	}
	if n := b.compter(t, `SELECT count(*) FROM boites WHERE fermee=1 AND NOT EXISTS (SELECT * FROM morceaux_point) AND rang=3 AND dernier=?`, avant); n != 1 {
		t.Fatal("boîte fermée :", n)
	}
	if n := b.compter(t, `SELECT count(*) FROM lecteurs`); n != 2 {
		t.Fatal(n, "lecteurs")
	}
	if o := b.s.Octets(); o != 0 {
		t.Fatal(o, "octets")
	}
	refus := map[string]error{}
	_, refus["dépôt"] = b.s.Deposer(e, [16]byte{1}, trames(1))
	_, refus["volatile"] = b.s.Verifier(Acces{Ecriture: e})
	refus["point posé"] = b.s.PoserPoint(e, point(2, 2))
	_, _, refus["point lu"] = b.s.LirePoint(Acces{Ecriture: e}, 0)
	_, refus["lecteurs remplacés"] = b.s.Creer(e, [][32]byte{alea32()}, nil)
	_, refus["recréée"] = b.s.Creer(e, [][32]byte{alea32()}, jeton())
	for quoi, err := range refus {
		if !errors.Is(err, ErrFermee) {
			t.Errorf("%s : %v", quoi, err)
		}
	}
	if len(b.depenses) != 1 {
		t.Fatal("jeton dépensé pour une boîte fermée")
	}
	for _, l := range [][32]byte{l1, l2} {
		if _, _, _, fermee, err := b.s.abonner(id, l); err != nil || !fermee {
			t.Fatal(fermee, err)
		}
	}
	if err := b.s.Fermer(id, l2); err != nil {
		t.Fatal("seconde fermeture :", err)
	}
	if n := b.compter(t, `SELECT count(*) FROM boites WHERE fermee=1`); n != 1 || b.s.Octets() != 0 {
		t.Fatal(n, b.s.Octets())
	}
}

// Volatile en attente pendant la fermeture : refusée, jamais remise après l'annonce.
func TestVolatileApresFermeture(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	tr := b.s.tranche(id)
	tr.mu.Lock()
	fin := make(chan error, 1)
	go func() { fin <- b.s.relayerVolatil(Acces{Ecriture: e}, trame(true), nil) }()
	time.Sleep(50 * time.Millisecond)
	err := b.s.Fermer(id, l)
	tr.mu.Unlock()
	if err != nil {
		t.Fatal(err)
	}
	if err := <-fin; err != ErrFermee {
		t.Fatal(err)
	}
}

// Fermeture refusée à qui n'est pas lecteur : jeton de lecture inconnu, jeton d'écriture, lecteur
// d'une autre boîte, boîte inconnue ; même erreur, rien ne change.
func TestFermerNonLecteurRefuse(t *testing.T) {
	b := nouveauBanc(t)
	l, autre := alea32(), alea32()
	e, id := b.boite(t, l)
	_, id2 := b.boite(t, autre)
	b.deposer(t, e, trames(1))
	for quoi, c := range map[string]struct {
		id [16]byte
		j  [32]byte
	}{"jeton inconnu": {id, alea32()}, "jeton d'écriture": {id, e}, "lecteur d'une autre boîte": {id, autre},
		"boîte inconnue": {[16]byte{1}, l}, "autre boîte": {id2, l}} {
		if err := b.s.Fermer(c.id, c.j); !errors.Is(err, ErrBoite) {
			t.Errorf("%s : %v", quoi, err)
		}
	}
	if n := b.compter(t, `SELECT count(*) FROM boites WHERE fermee=1`); n != 0 {
		t.Fatal(n, "boîtes fermées")
	}
	if n := b.compter(t, `SELECT count(*) FROM trames`); n != 1 {
		t.Fatal(n, "trames")
	}
}

// Boîte fermée : effacée par la purge à l'échéance d'une boîte inactive (JoursBoite après son
// dernier dépôt ou abonnement, JoursVide si elle n'a jamais servi), pas avant.
func TestBoiteFermeePurgee(t *testing.T) {
	b := nouveauBanc(t)
	l, l2 := alea32(), alea32()
	e, id := b.boite(t, l)
	_, vide := b.boite(t, l2)
	b.deposer(t, e, trames(1))
	for id, l := range map[[16]byte][32]byte{id: l, vide: l2} {
		if err := b.s.Fermer(id, l); err != nil {
			t.Fatal(err)
		}
	}
	purger := func(jours int) int {
		t.Helper()
		b.clk.Add(time.Duration(jours) * 24 * time.Hour)
		if err := b.s.Purger(b.clk.Now()); err != nil {
			t.Fatal(err)
		}
		return b.compter(t, `SELECT count(*) FROM boites`)
	}
	if n := purger(JoursVide - 1); n != 2 {
		t.Fatal("effacée trop tôt :", n)
	}
	if n := purger(1); n != 1 {
		t.Fatal("boîte jamais utilisée :", n)
	}
	if n := purger(JoursBoite - JoursVide - 1); n != 1 {
		t.Fatal("effacée trop tôt :", n)
	}
	if n := purger(1); n != 0 || b.compter(t, `SELECT count(*) FROM lecteurs`) != 0 {
		t.Fatal("boîte fermée gardée :", n)
	}
}

// morceau : morceau i sur n d'un point SHP2 de l'époque ep, rempli de x.
func morceau(ep uint64, i, n, x byte) []byte {
	p := point(ep, x)
	copy(p, marqueMorceau)
	p[12], p[13] = i, n
	return p
}

// Point d'un grand groupe : gardé quand tous ses morceaux sont là ; d'ici là, le précédent reste
// lisible. Octets comptés, repris au remplacement, à la fermeture et au redémarrage.
func TestPointEnMorceaux(t *testing.T) {
	b := nouveauBanc(t)
	lj := alea32()
	e, id := b.boite(t, lj)
	poser := func(p []byte, attendu error) {
		t.Helper()
		if err := b.s.PoserPoint(e, p); !errors.Is(err, attendu) {
			t.Fatal(err, attendu)
		}
	}
	lire := func(i byte, attendu []byte) {
		t.Helper()
		ep, p, err := b.s.LirePoint(Acces{Ecriture: e}, i)
		if attendu == nil {
			if !errors.Is(err, ErrPasDePoint) {
				t.Fatal(err)
			}
			return
		}
		if err != nil || !bytes.Equal(p, attendu) || ep != binary.BigEndian.Uint64(p[4:12]) {
			t.Fatal(ep, err)
		}
	}
	octets := func(points int64) {
		t.Helper()
		if o := b.s.Octets(); o != points*TaillePoint {
			t.Fatal(o/TaillePoint, points)
		}
	}
	poser(point(1, 1), nil)
	poser(morceau(5, 2, 3, 0x52), nil)
	poser(morceau(5, 0, 3, 0x50), nil)
	poser(morceau(5, 0, 3, 0x50), nil) // renvoi
	lire(0, point(1, 1))
	lire(2, nil)
	octets(3)
	// Une époque plus basse que celle en cours d'arrivée est périmée ; une plus haute la remplace.
	poser(morceau(4, 0, 2, 0x40), ErrPerime)
	poser(morceau(6, 1, 2, 0x61), nil)
	octets(2)
	poser(morceau(5, 1, 3, 0x51), ErrPerime)
	poser(morceau(6, 0, 2, 0x60), nil)
	lire(0, morceau(6, 0, 2, 0x60))
	lire(1, morceau(6, 1, 2, 0x61))
	lire(2, nil)
	octets(2)
	poser(morceau(6, 0, 2, 0x60), ErrPerime)
	if o := b.service(t, 1<<40).Octets(); o != 2*TaillePoint {
		t.Fatal(o)
	}
	// Groupe redevenu petit : un seul morceau.
	poser(point(7, 7), nil)
	lire(0, point(7, 7))
	lire(1, nil)
	octets(1)
	for _, p := range [][]byte{morceau(9, 0, 1, 1), morceau(9, 2, 2, 1), morceau(9, 0, MorceauxPoint+1, 1), morceau(EpoqueMax+1, 0, 2, 1)} {
		poser(p, ErrRequete)
	}
	poser(morceau(9, 0, 2, 0x90), nil)
	poser(morceau(9, 1, 2, 0x91), nil)
	poser(morceau(10, 0, 2, 0xA0), nil)
	octets(3)
	if err := b.s.Fermer(id, lj); err != nil {
		t.Fatal(err)
	}
	octets(0)
	if n := b.compter(t, `SELECT count(*) FROM morceaux_point`); n != 0 {
		t.Fatal(n)
	}
}

// Budget atteint : le morceau est refusé et rien ne change ; purge : les octets sont rendus.
func TestPointEnMorceauxBudgetEtPurge(t *testing.T) {
	b := nouveauBanc(t)
	b.s = b.service(t, 2*TaillePoint)
	e, _ := b.boite(t, alea32())
	for i, attendu := range []error{nil, nil, ErrPleine} {
		if err := b.s.PoserPoint(e, morceau(3, byte(i), 3, 1)); !errors.Is(err, attendu) {
			t.Fatal(i, err)
		}
	}
	if o := b.s.Octets(); o != 2*TaillePoint {
		t.Fatal(o)
	}
	if err := b.s.Purger(b.clk.Now().AddDate(1, 0, 0)); err != nil {
		t.Fatal(err)
	}
	if o := b.s.Octets(); o != 0 || b.compter(t, `SELECT count(*) FROM morceaux_point`) != 0 {
		t.Fatal(o)
	}
}

// Point jamais entier : ses morceaux sont effacés plus d'un jour après le premier, même renvoyés entre-temps,
// et leur place rendue ; le point gardé, un point entier et un envoi récent restent.
func TestPointInacheveEfface(t *testing.T) {
	b := nouveauBanc(t)
	poser := func(e [32]byte, ps ...[]byte) {
		t.Helper()
		for _, p := range ps {
			if err := b.s.PoserPoint(e, p); err != nil {
				t.Fatal(err)
			}
		}
	}
	purger := func(points int64) {
		t.Helper()
		if err := b.s.Purger(b.clk.Now()); err != nil {
			t.Fatal(err)
		}
		if n := int64(b.compter(t, `SELECT count(*) FROM morceaux_point`)); n != points || b.s.Octets() != points*TaillePoint {
			t.Fatal(n, b.s.Octets()/TaillePoint, points)
		}
	}
	e, _ := b.boite(t, alea32())
	entier, _ := b.boite(t, alea32())
	recent, _ := b.boite(t, alea32())
	poser(e, point(1, 1), morceau(2, 0, 3, 2), morceau(2, 1, 3, 2))
	poser(entier, morceau(1, 0, 2, 1), morceau(1, 1, 2, 1))
	poser(recent, morceau(1, 0, 3, 1))
	b.clk.Add(24 * time.Hour)
	poser(e, morceau(2, 0, 3, 2))      // renvoi : ne prolonge pas
	poser(recent, morceau(2, 0, 3, 2)) // époque plus haute : un nouvel envoi
	purger(6)
	b.clk.Add(24 * time.Hour)
	purger(4)
	if ep, p, err := b.s.LirePoint(Acces{Ecriture: e}, 0); err != nil || ep != 1 || !bytes.Equal(p, point(1, 1)) {
		t.Fatal(ep, err)
	}
	b.clk.Add(24 * time.Hour)
	purger(3)
	poser(e, morceau(2, 0, 2, 2), morceau(2, 1, 2, 2))
	purger(4)
}

// tramePalier : trame du palier p (0 à 3), rangée ou volatile.
func tramePalier(p byte, volatil bool) []byte {
	t := trame(volatil)[:tailles[p]]
	t[4] |= p << 1
	return t
}

// Trames de taille variable : chacune gardée et rendue telle quelle, comptée pour son poids, qui
// est rendu à la lecture, à la purge et à la fermeture ; taille et palier qui ne vont pas
// ensemble : refusé.
func TestTramesParPalier(t *testing.T) {
	b := nouveauBanc(t)
	lj := alea32()
	e, id := b.boite(t, lj)
	ts := [][]byte{tramePalier(1, false), tramePalier(0, false), tramePalier(3, false), tramePalier(2, false)}
	const total = 512 + 4140 + 2048 + 1024
	octets := func(n int64) {
		t.Helper()
		if o := b.s.Octets(); o != n {
			t.Fatal(o, n)
		}
	}
	b.deposer(t, e, ts)
	octets(total)
	if o := b.service(t, 1<<40).Octets(); o != total {
		t.Fatal(o)
	}
	lus, err := b.s.Lire(id, 0, 8)
	if err != nil || len(lus) != 4 {
		t.Fatal(len(lus), err)
	}
	for i, l := range lus {
		if !bytes.Equal(l.Trame, ts[i]) {
			t.Fatal(i)
		}
	}
	d, err := LireDemande(msgDeposer([16]byte{1}, e, ts))
	if err != nil || !slices.EqualFunc(d.Trames, ts, bytes.Equal) {
		t.Fatal(err)
	}
	if _, err := LireDemande(msgVolatil(e, tramePalier(1, true))); err != nil {
		t.Fatal(err)
	}
	faux := tramePalier(1, false)
	faux[4] = 2 << 1
	for _, m := range [][]byte{msgDeposer([16]byte{1}, e, [][]byte{faux}), append(msgDeposer([16]byte{1}, e, ts), 0), msgVolatil(e, faux), msgDeposer([16]byte{1}, e, ts)[:60]} {
		if _, err := LireDemande(m); !errors.Is(err, ErrProtocole) {
			t.Fatal(err)
		}
	}
	if _, err := b.s.Deposer(e, [16]byte{9}, [][]byte{faux}); !errors.Is(err, ErrRequete) {
		t.Fatal(err)
	}
	if _, err := b.s.Acquitter(id, lj, 2); err != nil {
		t.Fatal(err)
	}
	octets(2048 + 1024)
	if err := b.s.Fermer(id, lj); err != nil {
		t.Fatal(err)
	}
	octets(0)
	e, _ = b.boite(t, alea32())
	b.deposer(t, e, ts)
	if err := b.s.Purger(b.clk.Now().AddDate(1, 0, 0)); err != nil {
		t.Fatal(err)
	}
	octets(0)
}

// Message effacé avant d'avoir été remis : son dépôt n'a plus aucun contenu, au même rang et à la
// même taille ; les dépôts voisins restent, un dépôt inconnu ou déjà lu ne gêne pas.
func TestDeposerEnRetirant(t *testing.T) {
	b := nouveauBanc(t)
	e, id := b.boite(t, alea32())
	avant, retire, apres := trames(1), trames(3), trames(2)
	for i, ts := range [][][]byte{avant, retire, apres} {
		if _, err := b.s.Deposer(e, [16]byte{byte(i + 1)}, ts); err != nil {
			t.Fatal(err)
		}
	}
	pris := b.s.Octets()
	r := [16]byte{2}
	for range 2 {
		if p, err := b.s.deposer(Acces{Ecriture: e}, [16]byte{4}, trames(1), &r); err != nil || p != 7 {
			t.Fatal(p, err)
		}
	}
	if got := b.s.Octets() - pris; got != TailleTrame {
		t.Fatalf("place : %d", got)
	}
	// Un dépôt compte une fois, quels que soient ses trames et ses renvois ; un refus ne compte pas.
	if _, err := b.s.Deposer(alea32(), [16]byte{9}, trames(1)); err == nil || b.s.Depots() != 4 {
		t.Fatalf("dépôts : %d (%v)", b.s.Depots(), err)
	}
	lues, err := b.s.Lire(id, 0, 100)
	if err != nil || len(lues) != 7 {
		t.Fatal(len(lues), err)
	}
	vide := make([]byte, TailleTrame-5)
	for i, x := range lues {
		if x.Rang != uint64(i+1) {
			t.Fatalf("rang %d : %d", i+1, x.Rang)
		}
		if efface := i >= 1 && i <= 3; efface != bytes.Equal(x.Trame[5:], vide) {
			t.Fatalf("rang %d : effacée %v", x.Rang, !efface)
		}
		if _, err := LireEnTete4(x.Trame); err != nil {
			t.Fatal(err)
		}
	}
	if !bytes.Equal(lues[0].Trame, avant[0]) || !bytes.Equal(lues[5].Trame, apres[1]) {
		t.Fatal("un voisin a changé")
	}
	inconnu := [16]byte{99}
	if _, err := b.s.deposer(Acces{Ecriture: e}, [16]byte{5}, trames(1), &inconnu); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.deposer(Acces{Ecriture: alea32()}, [16]byte{6}, trames(1), &r); !errors.Is(err, ErrBoite) {
		t.Fatal(err)
	}
}

// Chaque ancienne version monte jusqu'à celle d'aujourd'hui avec ses lignes, et finit au même schéma qu'une base neuve.
func TestBaseDeChaqueVersion(t *testing.T) {
	const schema = `SELECT group_concat(x, char(10)) FROM (SELECT type || name || coalesce(sql, '') AS x FROM sqlite_schema ORDER BY 1)`
	lire := func(db *sql.DB, q string) (s string) {
		t.Helper()
		if err := db.QueryRow(q).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	neuve, err := OuvrirBase(filepath.Join(t.TempDir(), "messagerie.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer neuve.Close()
	attendu := lire(neuve, schema)
	for k := 1; k < len(schemas); k++ {
		v := VersionBase - len(schemas) + k
		p := filepath.Join(t.TempDir(), "messagerie.db")
		db, err := store.Ouvrir(p, v, schemas[:k]...)
		if err != nil {
			t.Fatal(v, err)
		}
		q := `INSERT INTO boites(boite, v, cree, dernier, rang, trou, epoque) VALUES(zeroblob(16), zeroblob(32), 1, 1, 1, 0, 7);
			INSERT INTO lecteurs(boite, l, curseur) VALUES(zeroblob(16), zeroblob(32), 0);
			INSERT INTO trames(boite, rang, jour, trame) VALUES(zeroblob(16), 1, 1, zeroblob(512));
			INSERT INTO morceaux_point(boite, epoque, i, point) VALUES(zeroblob(16), 7, 0, zeroblob(65536));`
		lien := 0
		if v >= 8 && v < 12 {
			lien = 1
			q += `INSERT INTO liens_groupe(boite, lien, fin, seul, accueil) VALUES(zeroblob(16), zeroblob(32), 9, 1, x'01')`
		}
		if _, err := db.Exec(q); err != nil {
			t.Fatal(v, err)
		}
		id := lire(db, `SELECT hex(id) FROM base`)
		db.Close()
		if db, err = OuvrirBase(p); err != nil {
			t.Fatal(v, err)
		}
		if n := lire(db, `SELECT (SELECT count(*) FROM trames JOIN lecteurs USING(boite) JOIN morceaux_point USING(boite) JOIN boites USING(boite))
			|| '/' || (SELECT count(*) FROM liens_poses WHERE fin=9 AND seul=1 AND accueil=x'01')`); n != "1/"+strconv.Itoa(lien) {
			t.Errorf("version %d : %s", v, n)
		}
		if lire(db, `SELECT hex(id) FROM base`) != id {
			t.Errorf("version %d : identifiant de la base changé", v)
		}
		if lire(db, schema) != attendu {
			t.Errorf("version %d : schéma différent d'une base neuve", v)
		}
		if s := lire(db, `SELECT (SELECT * FROM pragma_integrity_check) || (SELECT count(*) FROM pragma_foreign_key_check)`); s != "ok0" {
			t.Errorf("version %d : %s", v, s)
		}
		db.Close()
	}
}
