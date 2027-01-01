package boites

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"math"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

// faux : Lien en mémoire. sortie : messages écrits par le serveur (capacité choisie : 0 bloque
// l'écrivain tant que le test ne lit pas).
type faux struct {
	entree chan []byte
	sortie chan []byte
	ferme  chan struct{}
	once   sync.Once
	code   int
	muet   bool   // aucun pong
	base   []byte // 0x89, mis de côté
	passes []byte // 0x8A, de même
}

var errFerme = errors.New("fermé")

func (f *faux) Lire(ctx context.Context) ([]byte, error) {
	select {
	case b := <-f.entree:
		return b, nil
	case <-f.ferme:
		return nil, errFerme
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (f *faux) Ecrire(ctx context.Context, b []byte) error {
	if b[0] == EnrBase {
		f.base = slices.Clone(b)
		return nil
	}
	if b[0] == EnrPasses {
		f.passes = slices.Clone(b)
		return nil
	}
	select {
	case f.sortie <- slices.Clone(b):
		return nil
	case <-f.ferme:
		return errFerme
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (f *faux) Ping(ctx context.Context) error {
	if !f.muet {
		return nil
	}
	<-ctx.Done()
	return ctx.Err()
}

func (f *faux) Fermer(code int, _ string) error {
	f.once.Do(func() { f.code = code; close(f.ferme) })
	return nil
}

type client struct {
	*faux
	fini chan struct{}
}

// debord : plus de trames que tenuMax n'en laisse attendre.
const debord = 256

// passesLibres : tout laissez-passer vaut 1 000 heures.
type passesLibres struct{}

func (passesLibres) AnnoncePasses() (AnnoncePasses, error)       { return AnnoncePasses{}, nil }
func (passesLibres) VerifierPasse([]byte) (time.Duration, error) { return 1000 * time.Hour, nil }

// passeNeuf : laissez-passer jamais présenté.
func passeNeuf() []byte { return msgPasse([tailleJeton]byte(remplir(rand.Text(), tailleJeton))) }

func toujours() bool { return true }

func sansPlafond(int) bool { return true }

func libres([16]byte) (func(), bool) { return func() {}, true }

func octetsLibres(int) (func(), bool) { return func() {}, true }

// ouvrir : connexion servie jusqu'à la fin du test ; sortie de capacité n.
func (b *banc) ouvrir(t testing.TB, n int, depot func() bool) *client {
	t.Helper()
	return b.ouvrirLim(t, n, Limites{Demande: sansPlafond, Depot: depot, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: toujours})
}

// ouvrirLim : connexion servie sous les limites lim jusqu'à la fin du test ; sortie de capacité n.
func (b *banc) ouvrirLim(t testing.TB, n int, lim Limites) *client {
	t.Helper()
	return b.ouvrirLien(t, &faux{entree: make(chan []byte), sortie: make(chan []byte, n), ferme: make(chan struct{})}, lim)
}

// ouvrirLien : lim sans Passes : laissez-passer accepté, déjà présenté.
func (b *banc) ouvrirLien(t testing.TB, f *faux, lim Limites) *client {
	t.Helper()
	libre := lim.Passes == nil
	if libre {
		lim.Passes = passesLibres{}
	}
	c := &client{faux: f, fini: make(chan struct{})}
	go func() { b.s.Servir(context.Background(), f, lim); close(c.fini) }()
	t.Cleanup(func() { f.Fermer(CodeFin, ""); <-c.fini })
	if libre {
		select {
		case c.entree <- passeNeuf():
		case <-c.ferme:
		}
	}
	return c
}

func (c *client) envoyer(t testing.TB, m []byte) {
	t.Helper()
	select {
	case c.entree <- m:
	case <-c.ferme:
		t.Fatal("connexion fermée")
	case <-time.After(5 * time.Second):
		t.Fatal("envoi bloqué")
	}
}

func (c *client) lire(t testing.TB) []byte {
	t.Helper()
	select {
	case m := <-c.sortie:
		return m
	case <-time.After(5 * time.Second):
		t.Fatal("rien reçu")
	}
	return nil
}

// rien : aucun message pendant d.
func (c *client) rien(t testing.TB, d time.Duration) {
	t.Helper()
	select {
	case m := <-c.sortie:
		t.Fatalf("reçu %x", m[:min(len(m), 25)])
	case <-time.After(d):
	}
}

// fermeture : code de fermeture attendu.
func (c *client) fermeture(t testing.TB, code int) {
	t.Helper()
	select {
	case <-c.fini:
	case <-time.After(5 * time.Second):
		t.Fatal("connexion non fermée")
	}
	if c.code != code {
		t.Fatalf("code %d, attendu %d", c.code, code)
	}
}

func msgAbonner(as ...Abonnement) []byte {
	m := binary.BigEndian.AppendUint16([]byte{DemAbonner}, uint16(len(as)))
	for _, a := range as {
		m = binary.BigEndian.AppendUint64(append(append(m, a.Boite[:]...), a.Lecture[:]...), a.Depuis)
	}
	return m
}

func msgDeposer(id [16]byte, e [32]byte, ts [][]byte) []byte {
	m := append(append(append([]byte{DemDeposer}, id[:]...), e[:]...), byte(len(ts)))
	for _, x := range ts {
		m = append(m, x...)
	}
	return m
}

// msgDeposerRetirer : 0x0D.
func msgDeposerRetirer(id [16]byte, e [32]byte, retire [16]byte, ts [][]byte) []byte {
	m := append(append(append([]byte{DemDeposerRetirer}, id[:]...), e[:]...), retire[:]...)
	return append(m, msgDeposer(id, e, ts)[49:]...)
}

// msgCreer : 0x05 ; jeton nil : remplacement des lecteurs.
func msgCreer(id [16]byte, e [32]byte, ls [][32]byte, j []byte) []byte {
	m := append(append(append([]byte{DemCreer}, id[:]...), e[:]...), byte(len(ls)))
	for _, l := range ls {
		m = append(m, l[:]...)
	}
	return append(binary.BigEndian.AppendUint16(m, uint16(len(j))), j...)
}

func msgPoserPoint(id [16]byte, e [32]byte, p []byte) []byte {
	return append(append(append([]byte{DemPoserPoint}, id[:]...), e[:]...), p...)
}

func msgLirePoint(id [16]byte, e [32]byte) []byte {
	return append(append([]byte{DemLirePoint}, id[:]...), e[:]...)
}

func msgRelais(id, boite [16]byte, l [32]byte) []byte {
	return append(append(append([]byte{DemRelais}, id[:]...), boite[:]...), l[:]...)
}

func msgFermer(id, boite [16]byte, l [32]byte) []byte {
	return append(append(append([]byte{DemFermer}, id[:]...), boite[:]...), l[:]...)
}

func msgVolatil(e [32]byte, tr []byte) []byte {
	return append(append([]byte{DemVolatil}, e[:]...), tr...)
}

func msgLu(id [16]byte, l [32]byte, rang uint64) []byte {
	return binary.BigEndian.AppendUint64(append(append([]byte{DemLu}, id[:]...), l[:]...), rang)
}

// msgMembre : 0x0F ; msgListe : 0x10 ; msgPlace : 0x11.
func msgMembre(j [32]byte, m []byte) []byte { return append(append([]byte{DemMembre}, j[:]...), m...) }

func msgListe(id [16]byte, e [32]byte, epoque uint64, ms []Membre, j []byte) []byte {
	m := append(append([]byte{DemLister}, id[:]...), e[:]...)
	m = append(binary.BigEndian.AppendUint64(m, epoque), byte(len(ms)))
	for _, x := range ms {
		m = append(append(m, x.L[:]...), 0)
		if x.Administre {
			m[len(m)-1] = 1
		}
	}
	return append(binary.BigEndian.AppendUint16(m, uint16(len(j))), j...)
}

func msgPlace(id [16]byte, e, l [32]byte) []byte {
	return append(append(append([]byte{DemPrendrePlace}, id[:]...), e[:]...), l[:]...)
}

// recevoirTrames : 0x81 de la boîte id jusqu'à 0x85 (aJour) ou n trames ; rend les rangs.
func (c *client) recevoirTrames(t testing.TB, id [16]byte, n int, aJour bool) (rangs []uint64, tr [][]byte) {
	t.Helper()
	for len(rangs) < n || aJour {
		m := c.lire(t)
		switch {
		case m[0] == EnrAJour && aJour && len(m) == 25 && bytes.Equal(m[1:17], id[:]):
			if len(rangs) < n {
				t.Fatalf("0x85 après %d trames sur %d", len(rangs), n)
			}
			return rangs, tr
		case m[0] == EnrTrame && len(m) == 25+TailleTrame && bytes.Equal(m[1:17], id[:]):
			rangs = append(rangs, binary.BigEndian.Uint64(m[17:25]))
			tr = append(tr, m[25:])
		default:
			t.Fatalf("message inattendu %x", m[:min(len(m), 25)])
		}
	}
	return rangs, tr
}

func suite(de, a uint64) []uint64 {
	var r []uint64
	for x := de; x <= a; x++ {
		r = append(r, x)
	}
	return r
}

// Rattrapage depuis le curseur puis 0x85, puis direct : une trame déposée par une autre
// connexion arrive aussitôt, et l'accusé va au déposant.
func TestAbonnementRattrapagePuisDirect(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	var ts [][]byte
	for range 2 {
		x := trames(10)
		b.deposer(t, e, x)
		ts = append(ts, x...)
	}
	if _, err := b.s.Acquitter(id, l, 3); err != nil {
		t.Fatal(err)
	}
	c := b.ouvrir(t, 100, toujours)
	c.envoyer(t, msgAbonner(Abonnement{id, l, 5}))
	r, tr := c.recevoirTrames(t, id, 15, true)
	if !slices.Equal(r, suite(6, 20)) {
		t.Fatal(r)
	}
	for i, x := range tr {
		if !bytes.Equal(x, ts[5+i]) {
			t.Fatal("trame", i+6)
		}
	}
	d := b.ouvrir(t, 100, toujours)
	nouvelle := trames(2)
	d.envoyer(t, msgDeposer([16]byte{7}, e, nouvelle))
	if m := d.lire(t); !bytes.Equal(m, EnrAccuseDe([16]byte{7}, 21)) {
		t.Fatalf("accusé %x", m)
	}
	r, tr = c.recevoirTrames(t, id, 2, false)
	if !slices.Equal(r, []uint64{21, 22}) || !bytes.Equal(tr[1], nouvelle[1]) {
		t.Fatal(r)
	}
	d.rien(t, 50*time.Millisecond)
}

// Dépôts pendant le rattrapage, puis client qui ne lit plus (file pleine, retour au
// rattrapage) : chaque rang une fois, dans l'ordre.
func TestAucunTrouNiDoublon(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	for range 30 {
		b.deposer(t, e, trames(MaxDepot))
	}
	c := b.ouvrir(t, 0, toujours)
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		for i := range 20 {
			if _, err := b.s.deposerRelayer(Acces{Ecriture: e}, [16]byte{1, byte(i)}, trames(MaxDepot), nil, libres); err != nil {
				t.Error(err)
			}
		}
	}()
	r, _ := c.recevoirTrames(t, id, 30*MaxDepot, true) // au moins ce qui était là ; le reste selon la course
	wg.Wait()
	r2, _ := c.recevoirTrames(t, id, 50*MaxDepot-len(r), false)
	if r = append(r, r2...); !slices.Equal(r, suite(1, 50*MaxDepot)) {
		t.Fatal("rangs reçus", len(r))
	}
	// Direct, puis plus aucune lecture : la file déborde (tenuMax), l'abonnement repart en
	// rattrapage sans attendre.
	for i := range 2 * debord / MaxDepot {
		if _, err := b.s.deposerRelayer(Acces{Ecriture: e}, [16]byte{2, byte(i)}, trames(MaxDepot), nil, libres); err != nil {
			t.Fatal(err)
		}
	}
	r, _ = c.recevoirTrames(t, id, 2*debord, false)
	if !slices.Equal(r, suite(50*MaxDepot+1, 50*MaxDepot+2*debord)) {
		t.Fatal("après débordement", r[0], len(r))
	}
	c.rien(t, 50*time.Millisecond)
}

// L'accusé n'est écrit qu'après la transaction du dépôt : à sa réception, les trames sont lues
// dans messagerie.db. Un dépôt refusé n'a pas d'accusé.
func TestAccuseApresRangement(t *testing.T) {
	b := nouveauBanc(t)
	e, id := b.boite(t, alea32())
	c := b.ouvrir(t, 10, toujours)
	ts := trames(3)
	for i := range 20 {
		d := [16]byte{byte(i + 1)}
		c.envoyer(t, msgDeposer(d, e, ts[:1+i%3]))
		m := c.lire(t)
		if m[0] != EnrAccuse || !bytes.Equal(m[1:17], d[:]) {
			t.Fatalf("%x", m)
		}
		dernier := binary.BigEndian.Uint64(m[17:]) + uint64(i%3)
		if r := b.rangs(t, id); r[len(r)-1] != dernier {
			t.Fatal("accusé avant rangement", r[len(r)-1], dernier)
		}
	}
	c.envoyer(t, msgDeposer([16]byte{99}, alea32(), ts[:1]))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{99}, RefusBoite)) {
		t.Fatalf("%x", m)
	}
	mauvaise := trame(true)
	c.envoyer(t, msgDeposer([16]byte{98}, e, [][]byte{mauvaise}))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{98}, RefusTrame)) {
		t.Fatalf("%x", m)
	}
}

// Renvoi d'un dépôt (accusé perdu) : même rang, et les abonnés ne le voient qu'une fois.
func TestRenvoiMemeRang(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	c := b.ouvrir(t, 10, toujours)
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
	c.recevoirTrames(t, id, 0, true)
	ts := trames(2)
	d := [16]byte{5}
	for range 2 {
		c.envoyer(t, msgDeposer(d, e, ts))
	}
	var accuses [][]byte
	var rangs []uint64
	for len(accuses) < 2 || len(rangs) < 2 {
		m := c.lire(t)
		switch m[0] {
		case EnrAccuse:
			accuses = append(accuses, m)
		case EnrTrame:
			rangs = append(rangs, binary.BigEndian.Uint64(m[17:25]))
		}
	}
	if !bytes.Equal(accuses[0], EnrAccuseDe(d, 1)) || !bytes.Equal(accuses[1], accuses[0]) || !slices.Equal(rangs, []uint64{1, 2}) {
		t.Fatal(accuses, rangs)
	}
	c.rien(t, 50*time.Millisecond)
}

// Boîte inconnue et jeton de lecture faux : exactement les mêmes octets.
func TestAbonnementRefuseIdentique(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	_, id := b.boite(t, l)
	c := b.ouvrir(t, 10, toujours)
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: alea32()}))
	faux := c.lire(t)
	b.clk.Add(JoursVide * 24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
	inconnue := c.lire(t)
	if !bytes.Equal(faux, inconnue) || !bytes.Equal(faux, append([]byte{EnrAbonnementRefuse}, id[:]...)) {
		t.Fatalf("%x / %x", faux, inconnue)
	}
	c.rien(t, 50*time.Millisecond)
}

// Lecteur sous le trou laissé par la purge : 0x86, puis les trames gardées, puis 0x85.
func TestTrouSignale(t *testing.T) {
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
	c := b.ouvrir(t, 10, toujours)
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: la}))
	if m := c.lire(t); !bytes.Equal(m, append([]byte{EnrTrou}, id[:]...)) {
		t.Fatalf("%x", m[:min(len(m), 25)])
	}
	if r, _ := c.recevoirTrames(t, id, 1, true); !slices.Equal(r, []uint64{3}) {
		t.Fatal(r)
	}
	d := b.ouvrir(t, 10, toujours)
	d.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: lb}))
	if r, _ := d.recevoirTrames(t, id, 1, true); !slices.Equal(r, []uint64{3}) {
		t.Fatal("lecteur à jour :", r)
	}
}

// depuis au-delà du rang de la boîte (boîte effacée puis recréée, rangs repartis de 1) : borné
// au rang, les trames suivantes arrivent.
func TestDepuisBorneAuRang(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	b.deposer(t, e, trames(3))
	c := b.ouvrir(t, 10, toujours)
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l, Depuis: 50}))
	if m := c.lire(t); !bytes.Equal(m, enrAJour(id, 3)) {
		t.Fatalf("0x85 porte le rang atteint : %x", m)
	}
	if _, err := b.s.deposerRelayer(Acces{Ecriture: e}, [16]byte{1}, trames(1), nil, libres); err != nil {
		t.Fatal(err)
	}
	if r, _ := c.recevoirTrames(t, id, 1, false); !slices.Equal(r, []uint64{4}) {
		t.Fatal(r)
	}
}

// Trou comparé à max(curseur gardé, depuis) : un client qui a reçu les trames effacées sans les
// avoir acquittées ne reçoit pas 0x86.
func TestTrouSelonDepuis(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	b.deposer(t, e, trames(2))
	b.clk.Add(JoursTrames * 24 * time.Hour)
	b.deposer(t, e, trames(1))
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	c := b.ouvrir(t, 10, toujours)
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l, Depuis: 2}))
	if r, _ := c.recevoirTrames(t, id, 1, true); !slices.Equal(r, []uint64{3}) {
		t.Fatal(r)
	}
}

// Trame volatile : relayée (rang 0) aux autres abonnés en direct, ni à l'expéditeur ni rangée.
func TestVolatilRelayeNonRange(t *testing.T) {
	b := nouveauBanc(t)
	la, lb := alea32(), alea32()
	e, id := b.boite(t, la, lb)
	ca, cb := b.ouvrir(t, 10, toujours), b.ouvrir(t, 10, toujours)
	ca.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: la}))
	cb.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: lb}))
	ca.recevoirTrames(t, id, 0, true)
	cb.recevoirTrames(t, id, 0, true)
	v := trame(true)
	ca.envoyer(t, msgVolatil(e, v))
	if m := cb.lire(t); !bytes.Equal(m, EnrTrameDe(id, 0, v)) {
		t.Fatalf("%x", m[:25])
	}
	ca.rien(t, 50*time.Millisecond)
	if n := b.compter(t, `SELECT count(*) FROM trames`); n != 0 {
		t.Fatal("volatile rangée")
	}
}

// Trame volatile d'une boîte inconnue : 0x83, id nul, code 1 ; non volatile : code 3.
func TestVolatilBoiteInconnueRefuse(t *testing.T) {
	b := nouveauBanc(t)
	e, _ := b.boite(t, alea32())
	c := b.ouvrir(t, 10, toujours)
	c.envoyer(t, msgVolatil(alea32(), trame(true)))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{}, RefusBoite)) {
		t.Fatalf("%x", m)
	}
	c.envoyer(t, msgVolatil(e, trame(false)))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{}, RefusTrame)) {
		t.Fatalf("%x", m)
	}
}

// 1 024 abonnements demandés au plus par connexion (refusés compris) : le suivant ferme en 4007.
func Test1025BoitesRefuse(t *testing.T) {
	b := nouveauBanc(t)
	c := b.ouvrir(t, MaxAbonnements, toujours)
	var as []Abonnement
	for i := range MaxAbonnements {
		as = append(as, Abonnement{Boite: [16]byte{byte(i >> 8), byte(i)}})
	}
	for i := 0; i < len(as); i += MaxAbonnerParMessage {
		c.envoyer(t, msgAbonner(as[i:i+MaxAbonnerParMessage]...))
	}
	for range MaxAbonnements {
		if m := c.lire(t); m[0] != EnrAbonnementRefuse {
			t.Fatalf("%x", m)
		}
	}
	c.envoyer(t, msgAbonner(Abonnement{Boite: [16]byte{0xff}}))
	c.fermeture(t, CodeAbonnements)
}

// Abonnement en double sur une connexion : 4003.
func TestAbonnementDoubleRefuse(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	_, id := b.boite(t, l)
	c := b.ouvrir(t, 10, toujours)
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
	c.recevoirTrames(t, id, 0, true)
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
	c.fermeture(t, CodeInvalide)
}

// Dépôt ou volatile refusé par la limite de la connexion : 0x83 code 4, rien de rangé.
func TestDepotLimite(t *testing.T) {
	b := nouveauBanc(t)
	e, _ := b.boite(t, alea32())
	c := b.ouvrir(t, 10, func() bool { return false })
	c.envoyer(t, msgDeposer([16]byte{3}, e, trames(1)))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{3}, RefusLimite)) {
		t.Fatalf("%x", m)
	}
	c.envoyer(t, msgVolatil(e, trame(true)))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{}, RefusLimite)) {
		t.Fatalf("%x", m)
	}
	if n := b.compter(t, `SELECT count(*) FROM trames`); n != 0 {
		t.Fatal(n)
	}
}

// Plafond de demandes de l'adresse (Limites.Demande) : chaque message lu compte 1, un lot
// d'abonnements pour son nombre de boîtes. Atteint : abonnement → 4006 ; acquittement → ignoré ;
// autre demande → 0x83 code 4, rien de fait.
func TestDemandesDeLAdresse(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	var pris []int
	reste := 4
	lim := Limites{Depot: toujours, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: toujours,
		Demande: func(n int) bool {
			pris = append(pris, n)
			if n > reste {
				return false
			}
			reste -= n
			return true
		}}
	c := b.ouvrirLim(t, 10, lim)
	c.envoyer(t, msgAbonner(Abonnement{Boite: [16]byte{9}}, Abonnement{Boite: id, Lecture: l}))
	if m := c.lire(t); m[0] != EnrAbonnementRefuse {
		t.Fatalf("%x", m)
	}
	c.recevoirTrames(t, id, 0, true)
	c.envoyer(t, msgDeposer([16]byte{1}, e, trames(1)))
	// Accusé et trame du dépôt : une fois chacun, dans un ordre libre (la trame est dans la file
	// dès le dépôt, l'accusé mis ensuite par le lecteur : l'écrivain peut passer entre les deux).
	var accuses, rangs int
	for range 2 {
		switch m := c.lire(t); {
		case bytes.Equal(m, EnrAccuseDe([16]byte{1}, 1)):
			accuses++
		case m[0] == EnrTrame && bytes.Equal(m[1:17], id[:]) && binary.BigEndian.Uint64(m[17:25]) == 1:
			rangs++
		default:
			t.Fatalf("%x", m[:min(len(m), 25)])
		}
	}
	if accuses != 1 || rangs != 1 {
		t.Fatal(accuses, rangs)
	}
	c.envoyer(t, msgDeposer([16]byte{2}, e, trames(1)))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{2}, RefusLimite)) {
		t.Fatalf("%x", m)
	}
	c.envoyer(t, msgVolatil(e, trame(true)))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{}, RefusLimite)) {
		t.Fatalf("%x", m)
	}
	c.envoyer(t, msgLu(id, l, 1))
	c.envoyer(t, msgLirePoint([16]byte{3}, e))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{3}, RefusLimite)) {
		t.Fatalf("%x", m)
	}
	if n := b.compter(t, `SELECT count(*) FROM trames`); n != 1 {
		t.Fatal(n)
	}
	if n := b.compter(t, `SELECT coalesce(max(curseur), 0) FROM lecteurs`); n != 0 {
		t.Fatal("acquittement refusé écrit :", n)
	}
	c.envoyer(t, msgAbonner(Abonnement{Boite: [16]byte{8}}))
	c.fermeture(t, CodeTropLent)
	if want := []int{1, 2, 1, 1, 1, 1, 1, 1}; !slices.Equal(pris, want) {
		t.Fatal(pris)
	}
}

// Seau de la boîte (anti-spam) : pris pour la boîte du dépôt avant son écriture ; refus : 0x83
// code 4 (le client renvoie plus tard), rien d'écrit ; dépôt refusé par le service : rendu ;
// trame volatile jamais comptée.
func TestMessagesParBoite(t *testing.T) {
	b := nouveauBanc(t)
	b.s = b.service(t, 2*TailleTrame)
	e, id := b.boite(t, alea32())
	var pris, rendus int
	reste := 2
	c := b.ouvrirLim(t, 10, Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: func(x [16]byte) (func(), bool) {
		if x != id || reste == 0 {
			return nil, false
		}
		reste--
		pris++
		return func() { rendus++; reste++ }, true
	}, Point: toujours, Jeton: toujours})
	c.envoyer(t, msgDeposer([16]byte{1}, e, trames(2)))
	if m := c.lire(t); !bytes.Equal(m, EnrAccuseDe([16]byte{1}, 1)) {
		t.Fatalf("%x", m)
	}
	c.envoyer(t, msgDeposer([16]byte{2}, e, trames(1)))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{2}, RefusPleine)) || rendus != 1 {
		t.Fatalf("%x %d", m, rendus)
	}
	b.s.budget = 4 * TailleTrame
	c.envoyer(t, msgDeposer([16]byte{3}, e, trames(1)))
	if m := c.lire(t); !bytes.Equal(m, EnrAccuseDe([16]byte{3}, 3)) {
		t.Fatalf("%x", m)
	}
	c.envoyer(t, msgDeposer([16]byte{4}, e, trames(1)))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{4}, RefusLimite)) {
		t.Fatalf("%x", m)
	}
	c.envoyer(t, msgVolatil(e, trame(true)))
	c.rien(t, 100*time.Millisecond)
	if pris != 3 || b.compter(t, `SELECT count(*) FROM trames`) != 3 {
		t.Fatal(pris)
	}
}

// Acquittement par la connexion : seulement pour une boîte abonnée sur elle, avec son jeton de
// lecture (avant l'abonnement, ou lecteur inconnu : rien) ; curseur porté, trames lues
// effacées ; rang jamais donné : acquittement du dernier rang, la connexion reste ouverte.
func TestLuParLaConnexion(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	b.deposer(t, e, trames(3))
	c := b.ouvrir(t, 10, toujours)
	c.envoyer(t, msgLu(id, l, 2))
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
	if r, _ := c.recevoirTrames(t, id, 3, true); !slices.Equal(r, []uint64{1, 2, 3}) {
		t.Fatal(r)
	}
	c.envoyer(t, msgLu(id, alea32(), 2))
	c.envoyer(t, msgLu(id, l, 1<<63))
	for fin := time.Now().Add(5 * time.Second); len(b.rangs(t, id)) != 0; time.Sleep(time.Millisecond) {
		if time.Now().After(fin) {
			t.Fatal("trame 3 non acquittée")
		}
	}
	if c, _, _ := b.abonner(id, l); c != 3 {
		t.Fatal(c)
	}
	if _, err := b.s.deposerRelayer(Acces{Ecriture: e}, [16]byte{1}, trames(1), nil, libres); err != nil {
		t.Fatal(err)
	}
	if r, _ := c.recevoirTrames(t, id, 1, false); !slices.Equal(r, []uint64{4}) {
		t.Fatal(r)
	}
}

// Acquittements qui n'avancent rien : rang déjà couvert, rang au-delà du dernier remis (borné à
// celui-ci, répété ; l'acquittement suivant d'un rang remis passe), autre jeton de lecture, boîte non abonnée, abonnement dont les lecteurs ont
// été remplacés : ignorés en mémoire, sans transaction (base fermée : la connexion reste
// ouverte, puis une lecture du point la ferme en 1011).
func TestAcquittementConnuSansTransaction(t *testing.T) {
	b := nouveauBanc(t)
	l, l2 := alea32(), alea32()
	e, id := b.boite(t, l)
	e2, id2 := b.boite(t, l2)
	b.deposer(t, e, trames(3))
	b.deposer(t, e2, trames(1))
	c := b.ouvrir(t, 10, toujours)
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}, Abonnement{Boite: id2, Lecture: l2}))
	for _, x := range []struct {
		id [16]byte
		n  int
	}{{id, 3}, {id2, 1}} {
		if r, _ := c.recevoirTrames(t, x.id, x.n, true); len(r) != x.n {
			t.Fatal(r)
		}
	}
	c.envoyer(t, msgLu(id, l, math.MaxUint64))
	for fin := time.Now().Add(5 * time.Second); len(b.rangs(t, id)) != 0; time.Sleep(time.Millisecond) {
		if time.Now().After(fin) {
			t.Fatal("trames non acquittées")
		}
	}
	d := b.ouvrir(t, 10, toujours)
	d.envoyer(t, msgDeposer([16]byte{7}, e, trames(1)))
	d.lire(t)
	if r, _ := c.recevoirTrames(t, id, 1, false); !slices.Equal(r, []uint64{4}) {
		t.Fatal(r)
	}
	c.envoyer(t, msgLu(id, l, 4))
	for fin := time.Now().Add(5 * time.Second); len(b.rangs(t, id)) != 0; time.Sleep(time.Millisecond) {
		if time.Now().After(fin) {
			t.Fatal("rang 4 non acquitté après un acquittement au-delà du dernier")
		}
	}
	if _, err := b.s.Creer(e2, [][32]byte{alea32()}, nil); err != nil {
		t.Fatal(err)
	}
	d.envoyer(t, msgDeposer([16]byte{8}, e2, trames(1)))
	d.lire(t)
	if r, _ := c.recevoirTrames(t, id2, 1, false); !slices.Equal(r, []uint64{2}) {
		t.Fatal(r)
	}
	c.envoyer(t, msgLu(id2, l2, 2))
	c.envoyer(t, msgLirePoint(id, e))
	c.lire(t)
	b.s.Close()
	b.db.Close()
	for _, m := range [][]byte{msgLu(id, l, 3), msgLu(id, l, 4), msgLu(id, l, 5), msgLu(id, l, math.MaxUint64),
		msgLu(id, l, math.MaxUint64), msgLu(id, alea32(), 9), msgLu([16]byte{7}, l, 9), msgLu(id2, l2, 2), msgLu(id2, l2, 2)} {
		c.envoyer(t, m)
	}
	c.rien(t, 300*time.Millisecond)
	c.envoyer(t, msgLirePoint(id, e))
	c.fermeture(t, CodeInterne)
	if n := b.s.Pannes(); n != 1 {
		t.Fatalf("%d pannes comptées", n)
	}
}

// Trames effacées par l'âge entre deux lots du rattrapage (écrivain bloqué sur le premier) :
// 0x86 avant la trame suivante gardée, puis 0x85 ; aucune trame effacée n'est remise.
func TestTrouPendantRattrapage(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	b.deposer(t, e, trames(2*lotRattrapage))
	b.clk.Add(JoursTrames * 24 * time.Hour)
	b.deposer(t, e, trames(2))
	c := b.ouvrir(t, 0, toujours)
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
	r, _ := c.recevoirTrames(t, id, 1, false)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	r2, _ := c.recevoirTrames(t, id, lotRattrapage-1, false)
	if r = append(r, r2...); !slices.Equal(r, suite(1, lotRattrapage)) {
		t.Fatal(r)
	}
	if m := c.lire(t); !bytes.Equal(m, append([]byte{EnrTrou}, id[:]...)) {
		t.Fatalf("%x", m[:min(len(m), 25)])
	}
	if r, _ := c.recevoirTrames(t, id, 2, true); !slices.Equal(r, suite(2*lotRattrapage+1, 2*lotRattrapage+2)) {
		t.Fatal(r)
	}
}

// Toutes les trames suivantes effacées entre deux lots : le rattrapage finit vide, 0x86 (trou relu
// au passage au direct) puis 0x85 ; la trame déposée ensuite arrive seule.
func TestTrouPendantRattrapageVide(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	b.deposer(t, e, trames(lotRattrapage+4))
	c := b.ouvrir(t, 0, toujours)
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
	c.recevoirTrames(t, id, 1, false)
	b.clk.Add(JoursTrames * 24 * time.Hour)
	if err := b.s.Purger(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if r, _ := c.recevoirTrames(t, id, lotRattrapage-1, false); !slices.Equal(r, suite(2, lotRattrapage)) {
		t.Fatal(r)
	}
	for _, a := range [][]byte{enrBoite(EnrTrou, id), enrAJour(id, lotRattrapage+4)} {
		if m := c.lire(t); !bytes.Equal(m, a) {
			t.Fatalf("%x, attendu %x", m[:min(len(m), 25)], a)
		}
	}
	if _, err := b.s.deposerRelayer(Acces{Ecriture: e}, [16]byte{1}, trames(1), nil, libres); err != nil {
		t.Fatal(err)
	}
	if r, _ := c.recevoirTrames(t, id, 1, false); !slices.Equal(r, []uint64{lotRattrapage + 5}) {
		t.Fatal("0x86 une seule fois :", r)
	}
}

// Message invalide (type inconnu, taille inexacte, 0 ou 17 trames) : 4003.
func TestMessageInvalideFerme(t *testing.T) {
	b := nouveauBanc(t)
	for _, m := range [][]byte{{0x09}, {DemLu, 1}, msgDeposer([16]byte{}, [32]byte{}, nil), msgDeposer([16]byte{}, [32]byte{}, trames(MaxDepot+1)),
		msgAbonner(), append(msgAbonner(Abonnement{}), 0)} {
		c := b.ouvrir(t, 10, toujours)
		c.envoyer(t, m)
		c.fermeture(t, CodeInvalide)
	}
}

// FermerTout : connexions fermées en 1001, une nouvelle aussitôt fermée.
func TestFermerTout(t *testing.T) {
	b := nouveauBanc(t)
	c := b.ouvrir(t, 10, toujours)
	c.envoyer(t, msgAbonner(Abonnement{Boite: [16]byte{1}}))
	c.lire(t)
	b.s.FermerTout()
	c.fermeture(t, CodeArret)
	if !b.s.AttendreConnexions(time.Second) {
		t.Fatal("connexion encore servie")
	}
	d := b.ouvrir(t, 10, toujours)
	d.fermeture(t, CodeArret)
}

// 0x05 : création contre un jeton (0x87 boîte), remplacement des lecteurs sans jeton, refus
// (jeton faux 5, aucun lecteur 8) ; 0x06 et 0x07 : point posé puis lu (0x87), époque déjà
// atteinte 6, aucun point 7, boîte inconnue 1, point mal formé 8.
func TestCreationEtPointParLaConnexion(t *testing.T) {
	b := nouveauBanc(t)
	c := b.ouvrir(t, 10, toujours)
	e, l := alea32(), alea32()
	reponse := func(m []byte) []byte {
		t.Helper()
		c.envoyer(t, m)
		return c.lire(t)
	}
	_, id := deriver(e)
	if r := reponse(msgCreer([16]byte{1}, e, [][32]byte{l}, jeton())); !bytes.Equal(r, EnrResultatDe([16]byte{1}, id[:])) {
		t.Fatalf("%x", r)
	}
	for _, x := range []struct {
		m []byte
		r []byte
	}{
		{msgCreer([16]byte{2}, e, [][32]byte{alea32(), l}, nil), EnrResultatDe([16]byte{2}, id[:])},
		{msgCreer([16]byte{3}, alea32(), [][32]byte{l}, nil), EnrRefusDe([16]byte{3}, RefusJeton)},
		{msgCreer([16]byte{4}, alea32(), nil, jeton()), EnrRefusDe([16]byte{4}, RefusRequete)},
		{msgLirePoint([16]byte{5}, e), EnrRefusDe([16]byte{5}, RefusNoPoint)},
		{msgPoserPoint([16]byte{6}, e, point(3, 7)), EnrResultatDe([16]byte{6}, nil)},
		{msgLirePoint([16]byte{7}, e), EnrResultatDe([16]byte{7}, point(3, 7))},
		{msgPoserPoint([16]byte{12}, e, morceau(4, 1, 2, 9)), EnrResultatDe([16]byte{12}, nil)},
		{msgPoserPoint([16]byte{13}, e, morceau(4, 0, 2, 8)), EnrResultatDe([16]byte{13}, nil)},
		{append(msgLirePoint([16]byte{14}, e), 1), EnrResultatDe([16]byte{14}, morceau(4, 1, 2, 9))},
		{append(msgLirePoint([16]byte{15}, e), 2), EnrRefusDe([16]byte{15}, RefusNoPoint)},
		{msgPoserPoint([16]byte{8}, e, point(3, 8)), EnrRefusDe([16]byte{8}, RefusPerime)},
		{msgPoserPoint([16]byte{9}, alea32(), point(5, 8)), EnrRefusDe([16]byte{9}, RefusBoite)},
		{msgPoserPoint([16]byte{10}, e, make([]byte, TaillePoint)), EnrRefusDe([16]byte{10}, RefusRequete)},
		{msgLirePoint([16]byte{11}, alea32()), EnrRefusDe([16]byte{11}, RefusBoite)},
	} {
		if r := reponse(x.m); !bytes.Equal(r, x.r) {
			t.Fatalf("%x : %x, attendu %x", x.m[:17], r[:min(len(r), 40)], x.r[:min(len(x.r), 40)])
		}
	}
	if n := b.compter(t, `SELECT count(*) FROM lecteurs WHERE boite=?`, id[:]); n != 2 {
		t.Fatal("lecteurs :", n)
	}
}

// Création comptée sur le seau des dépôts, point (pose et lecture) sur le sien : refus 4, rien
// d'écrit.
func TestCreationEtPointLimites(t *testing.T) {
	b := nouveauBanc(t)
	non := func() bool { return false }
	c := b.ouvrirLim(t, 10, Limites{Demande: sansPlafond, Depot: non, Octets: octetsLibres, Message: libres, Point: non, Jeton: non})
	e := alea32()
	for _, m := range [][]byte{msgCreer([16]byte{1}, e, [][32]byte{alea32()}, jeton()), msgPoserPoint([16]byte{2}, e, point(1, 1)),
		msgLirePoint([16]byte{3}, e)} {
		c.envoyer(t, m)
		if r := c.lire(t); !bytes.Equal(r, EnrRefusDe([16]byte(m[1:17]), RefusLimite)) {
			t.Fatalf("%x", r)
		}
	}
	if n := b.compter(t, `SELECT count(*) FROM boites`); n != 0 {
		t.Fatal(n)
	}
}

// Création, pose et lecture du point mal formées (tailles inexactes) : 4003.
func TestCreationEtPointInvalidesFerment(t *testing.T) {
	b := nouveauBanc(t)
	cr := msgCreer([16]byte{}, [32]byte{}, [][32]byte{{}}, []byte{1, 2})
	for _, m := range [][]byte{cr[:len(cr)-1], append(cr, 0), cr[:49], msgPoserPoint([16]byte{}, [32]byte{}, make([]byte, TaillePoint-1)),
		append(msgLirePoint([16]byte{}, [32]byte{}), 0), append(msgRelais([16]byte{}, [16]byte{}, [32]byte{}), 0)} {
		c := b.ouvrir(t, 10, toujours)
		c.envoyer(t, m)
		c.fermeture(t, CodeInvalide)
	}
}

// Relais d'appel : rendu au seul lecteur abonné sur cette connexion, à qui l'étiquette est propre ;
// autre boîte, jeton faux ou pas encore abonné : refus « boîte » ; limite ; appels fermés.
func TestRelaisDAppel(t *testing.T) {
	b := nouveauBanc(t)
	e, l := alea32(), alea32()
	permis, vus := true, [][]byte{}
	lim := Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: func() bool { return permis }, Jeton: toujours,
		Relais: func(x []byte) ([]byte, error) { vus = append(vus, slices.Clone(x)); return []byte("{}"), nil }}
	c := b.ouvrirLim(t, 10, lim)
	_, id := deriver(e)
	c.envoyer(t, msgCreer([16]byte{1}, e, [][32]byte{l}, jeton()))
	c.lire(t)
	demander := func(c *client, n byte, boite [16]byte, l [32]byte, attendu []byte) {
		t.Helper()
		c.envoyer(t, msgRelais([16]byte{n}, boite, l))
		if r := c.lire(t); !bytes.Equal(r, attendu) {
			t.Fatalf("%d : %x, attendu %x", n, r, attendu)
		}
	}
	demander(c, 2, id, l, EnrRefusDe([16]byte{2}, RefusBoite))
	c.envoyer(t, msgAbonner(Abonnement{id, l, 0}))
	c.recevoirTrames(t, id, 0, true)
	demander(c, 3, id, alea32(), EnrRefusDe([16]byte{3}, RefusBoite))
	demander(c, 4, [16]byte{9}, l, EnrRefusDe([16]byte{4}, RefusBoite))
	if len(vus) != 0 {
		t.Fatal("identifiants tirés pour un refus")
	}
	demander(c, 5, id, l, EnrResultatDe([16]byte{5}, []byte("{}")))
	if v := lecteur(l); len(vus) != 1 || !bytes.Equal(vus[0], v[:]) {
		t.Fatalf("%x", vus)
	}
	permis = false
	demander(c, 6, id, l, EnrRefusDe([16]byte{6}, RefusLimite))

	ferme := b.ouvrir(t, 10, toujours)
	ferme.envoyer(t, msgAbonner(Abonnement{id, l, 0}))
	ferme.recevoirTrames(t, id, 0, true)
	demander(ferme, 7, id, l, EnrRefusDe([16]byte{7}, RefusRequete))
}

// Création contre un jeton refusée par la limite de l'adresse (vérification RSA bornée comme les
// routes de l'annuaire) : 0x83 code 4, aucune boîte ; sans jeton (lecteurs remplacés), pas comptée.
func TestCreerLimiteJeton(t *testing.T) {
	b := nouveauBanc(t)
	jetons := 0
	c := b.ouvrirLim(t, 10, Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: func() bool { jetons++; return false }})
	e := alea32()
	c.envoyer(t, msgCreer([16]byte{1}, e, [][32]byte{alea32()}, jeton()))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{1}, RefusLimite)) {
		t.Fatalf("%x", m)
	}
	if n := b.compter(t, `SELECT count(*) FROM boites`); n != 0 {
		t.Fatal(n)
	}
	c.envoyer(t, msgCreer([16]byte{2}, e, [][32]byte{alea32()}, nil))
	c.lire(t)
	if jetons != 1 {
		t.Fatal("limite des jetons consultée sans jeton :", jetons)
	}
}

// Octets du jour de l'adresse : n × 4 140 demandés avant le dépôt ; refus : 0x83 « pleine »
// (le client renvoie plus tard), rien d'écrit ; dépôt refusé par le service : octets rendus ;
// trame volatile jamais comptée.
func TestDepotOctetsDuJour(t *testing.T) {
	b := nouveauBanc(t)
	b.s = b.service(t, 2*TailleTrame)
	e, _ := b.boite(t, alea32())
	plein, idPlein := b.boite(t, alea32())
	var pris, rendus int
	reste := 3 * TailleTrame
	c := b.ouvrirLim(t, 10, Limites{Demande: sansPlafond, Depot: toujours, Octets: func(n int) (func(), bool) {
		if n > reste {
			return func() {}, false
		}
		reste -= n
		pris += n
		return func() { rendus += n; reste += n }, true
	}, Message: func(id [16]byte) (func(), bool) { return func() {}, id != idPlein }, Point: toujours, Jeton: toujours})
	c.envoyer(t, msgDeposer([16]byte{1}, e, trames(2)))
	if m := c.lire(t); !bytes.Equal(m, EnrAccuseDe([16]byte{1}, 1)) {
		t.Fatalf("%x", m)
	}
	c.envoyer(t, msgDeposer([16]byte{2}, e, trames(1)))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{2}, RefusPleine)) || rendus != TailleTrame {
		t.Fatalf("%x %d", m, rendus)
	}
	c.envoyer(t, msgDeposer([16]byte{3}, e, trames(2)))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{3}, RefusPleine)) || pris != 3*TailleTrame {
		t.Fatalf("%x %d", m, pris)
	}
	for _, x := range []struct {
		e    [32]byte
		tr   []byte
		code byte
	}{{alea32(), trame(false), RefusBoite}, {e, trame(true), RefusTrame}, {plein, trame(false), RefusLimite}} {
		avant := rendus
		c.envoyer(t, msgDeposer([16]byte{4}, x.e, [][]byte{x.tr}))
		if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{4}, x.code)) || rendus != avant+TailleTrame {
			t.Fatalf("%x : octets rendus %d", m, rendus-avant)
		}
	}
	pris = 3 * TailleTrame
	c.envoyer(t, msgVolatil(e, trame(true)))
	c.rien(t, 100*time.Millisecond)
	if pris != 3*TailleTrame || b.compter(t, `SELECT count(*) FROM trames`) != 2 {
		t.Fatal(pris)
	}
}

// Points sous les mêmes octets du jour que les trames : seule la place ajoutée reste comptée (renvoi, point
// remplacé, refus : rendus) ; plafond atteint : 0x83 « pleine », rien d'écrit.
func TestPointOctetsDuJour(t *testing.T) {
	b := nouveauBanc(t)
	e, _ := b.boite(t, alea32())
	reste := 3 * TaillePoint
	c := b.ouvrirLim(t, 10, Limites{Demande: sansPlafond, Depot: toujours, Octets: func(n int) (func(), bool) {
		if n > reste {
			return func() {}, false
		}
		reste -= n
		return func() { reste += n }, true
	}, Message: libres, Point: toujours, Jeton: toujours})
	for i, x := range []struct {
		e     [32]byte
		p     []byte
		refus byte // 0 : gardé
		reste int
	}{
		{e, point(1, 1), 0, 2},
		{e, point(2, 2), 0, 2},
		{e, point(2, 2), RefusPerime, 2},
		{alea32(), point(1, 1), RefusBoite, 2},
		{e, morceau(3, 0, 3, 3), 0, 1},
		{e, morceau(3, 0, 3, 3), 0, 1},
		{e, morceau(3, 1, 3, 3), 0, 0},
		{e, morceau(3, 2, 3, 3), RefusPleine, 0},
	} {
		id := [16]byte{byte(i + 1)}
		veut := EnrResultatDe(id, nil)
		if x.refus != 0 {
			veut = EnrRefusDe(id, x.refus)
		}
		c.envoyer(t, msgPoserPoint(id, x.e, x.p))
		if m := c.lire(t); !bytes.Equal(m, veut) || reste != x.reste*TaillePoint {
			t.Fatalf("%d : %x, reste %d", i, m, reste/TaillePoint)
		}
	}
	if n := b.compter(t, `SELECT count(*) FROM morceaux_point`); n != 3 {
		t.Fatal(n)
	}
}

// Des connexions qui ne lisent plus ne retiennent, à elles toutes, que le budget commun ; au-delà,
// chacune garde sa franchise, une connexion qui lit reçoit toujours les dépôts, et tout est rendu
// à la fin.
func TestMemoireBornee(t *testing.T) {
	b := nouveauBanc(t)
	b.s.memoireMax = 1 << 20
	l := alea32()
	e, id := b.boite(t, l)
	env := b.ouvrir(t, 0, toujours)
	const n = 4
	var muets []*client
	for range n {
		c := b.ouvrir(t, 0, toujours)
		c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
		c.lire(t) // 0x85
		muets = append(muets, c)
	}
	v := msgVolatil(e, trame(true))
	for range debord + 10 {
		env.envoyer(t, v)
	}
	// Sa réponse vient après les volatiles : aucune n'arrive encore quand le lecteur s'abonne.
	env.envoyer(t, msgLirePoint([16]byte{8}, e))
	env.lire(t)
	lecteur := b.ouvrir(t, 1, toujours)
	lecteur.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
	lecteur.lire(t) // 0x85
	if m := b.s.memoire.Load(); m < b.s.memoireMax/2 || m > b.s.memoireMax+n*franchise {
		t.Fatalf("%d octets en attente pour un budget de %d", m, b.s.memoireMax)
	}
	env.envoyer(t, v)
	if m := lecteur.lire(t); m[0] != EnrTrame {
		t.Fatalf("volatile sous la franchise : %x", m[0])
	}
	for i := range byte(3) {
		env.envoyer(t, msgDeposer([16]byte{i + 1}, e, trames(3)))
		env.lire(t)
		for range 3 {
			if m := lecteur.lire(t); m[0] != EnrTrame {
				t.Fatalf("dépôt au-delà du budget : %x", m[0])
			}
		}
	}
	if err := b.s.PoserPoint(e, point(1, 1)); err != nil {
		t.Fatal(err)
	}
	lecteur.envoyer(t, msgLirePoint([16]byte{9}, e))
	if m := lecteur.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{9}, RefusLimite)) {
		t.Fatalf("point au-delà du budget : %x", m[:min(len(m), 18)])
	}
	for _, c := range append(muets, env, lecteur) {
		c.Fermer(CodeFin, "")
		<-c.fini
	}
	if m := b.s.memoire.Load(); m != 0 {
		t.Fatalf("%d octets encore comptés", m)
	}
}

// Fermetures décidées par le serveur : client muet, écriture bloquée, réponses jamais lues, panique.
func TestFermeturesDuServeur(t *testing.T) {
	refus := msgLirePoint([16]byte{1}, alea32()) // refusée par la limite : une réponse, sans la base
	lim := Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: func() bool { return false }, Jeton: toujours}
	ouvrir := func(t *testing.T, muet bool) *client {
		return nouveauBanc(t).ouvrirLien(t, &faux{entree: make(chan []byte), sortie: make(chan []byte), ferme: make(chan struct{}), muet: muet}, lim)
	}
	reste := func(t *testing.T, c *client, d time.Duration) {
		t.Helper()
		time.Sleep(d)
		synctest.Wait()
		select {
		case <-c.ferme:
			t.Fatalf("fermée (%d) avant son délai", c.code)
		default:
		}
	}
	for _, c := range []struct {
		nom string
		f   func(*testing.T)
	}{
		{"pong", func(t *testing.T) { reste(t, ouvrir(t, false), 10*silenceMax) }},
		{"silence", func(t *testing.T) {
			c := ouvrir(t, true)
			reste(t, c, silenceMax-time.Second)
			c.fermeture(t, CodeArret)
		}},
		{"tout fermé", func(t *testing.T) {
			var fermee atomic.Bool
			libre := lim
			defer func() { lim = libre }()
			lim.Fermee = fermee.Load
			c := ouvrir(t, false)
			reste(t, c, 3*periodeVeille)
			fermee.Store(true)
			time.Sleep(periodeVeille)
			c.fermeture(t, CodeArret)
		}},
		{"message puis silence", func(t *testing.T) {
			c := ouvrir(t, true)
			reste(t, c, silenceMax-time.Second)
			c.envoyer(t, refus)
			c.lire(t)
			reste(t, c, silenceMax-time.Second)
			c.fermeture(t, CodeArret)
		}},
		{"écriture bloquée", func(t *testing.T) {
			c := ouvrir(t, false)
			c.envoyer(t, refus)
			reste(t, c, ecritureMax-time.Second)
			c.fermeture(t, CodeTropLent)
		}},
		{"réponses jamais lues", func(t *testing.T) {
			c := ouvrir(t, false)
			c.envoyer(t, refus)
			synctest.Wait() // la première attend dans Ecrire
			for range priveMax {
				c.envoyer(t, refus)
			}
			reste(t, c, 0)
			c.envoyer(t, refus)
			synctest.Wait()
			select {
			case <-c.fini:
			default:
				t.Fatal("encore ouverte")
			}
			c.fermeture(t, CodeTropLent)
		}},
		{"panique", func(t *testing.T) {
			b := nouveauBanc(t)
			l := lim
			l.Point = func() bool { panic("essai") }
			c := b.ouvrirLim(t, 1, l)
			c.envoyer(t, refus)
			c.fermeture(t, CodeInterne)
		}},
	} {
		t.Run(c.nom, func(t *testing.T) { synctest.Test(t, c.f) })
	}
}

// Connexion finie : ses abonnements quittent le relais.
func TestDesinscriptionALaFermeture(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	_, id := b.boite(t, l)
	c := b.ouvrir(t, 1, toujours)
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
	c.lire(t) // 0x85
	if len(b.s.tranche(id).abonnes[id]) != 1 {
		t.Fatal("abonnement non inscrit")
	}
	c.Fermer(CodeFin, "")
	<-c.fini
	if n := len(b.s.tranche(id).abonnes); n != 0 {
		t.Fatal(n, "boîtes encore suivies")
	}
}

// Abonnement en direct dont des rangs manquent (effacés par l'âge) : 0x86 avant la trame suivante.
func TestTrouEnDirect(t *testing.T) {
	b := nouveauBanc(t)
	c := &connexion{s: b.s, reveil: make(chan struct{}, 1)}
	a := &abonnement{c: c, boite: [16]byte{7}, direct: true, curseur: 2}
	tr := EnrTrameDe(a.boite, 5, trame(false))
	a.remettre(5, [][]byte{tr})
	if len(c.file) != 2 || !bytes.Equal(c.file[0], enrBoite(EnrTrou, a.boite)) || !bytes.Equal(c.file[1], tr) || a.curseur != 5 {
		t.Fatal(len(c.file), a.curseur)
	}
	a.remettre(6, [][]byte{tr})
	if len(c.file) != 3 {
		t.Fatal("trou signalé sans rang manquant")
	}
}

// Fermeture par le WebSocket : un lecteur, abonné ou non, ferme ; les abonnés, en direct ou en
// rattrapage, reçoivent 0x88 aussitôt ; ensuite dépôt, volatile et point refusés (code 9), un
// abonnement reçoit 0x88 à la place de 0x85, sur cette connexion comme sur une neuve.
func TestFermerParLaConnexion(t *testing.T) {
	b := nouveauBanc(t)
	l1, l2 := alea32(), alea32()
	e, id := b.boite(t, l1, l2)
	b.deposer(t, e, trames(2))
	fermee := enrBoite(EnrFermee, id)

	bloque := b.ouvrir(t, 10, toujours)
	bloque.envoyer(t, msgAbonner(Abonnement{id, l2, 0}))
	bloque.recevoirTrames(t, id, 2, true)
	retard := b.ouvrir(t, 0, toujours)
	retard.envoyer(t, msgAbonner(Abonnement{id, l2, 0}))

	c := b.ouvrir(t, 10, toujours)
	c.envoyer(t, msgFermer([16]byte{1}, id, l1))
	if m := c.lire(t); !bytes.Equal(m, EnrResultatDe([16]byte{1}, nil)) {
		t.Fatalf("%x", m)
	}
	if m := bloque.lire(t); !bytes.Equal(m, fermee) {
		t.Fatalf("abonné en direct : %x", m)
	}
	for vu := false; !vu; {
		vu = bytes.Equal(retard.lire(t), fermee)
	}
	if n := b.compter(t, `SELECT count(*) FROM trames`); n != 0 {
		t.Fatal(n, "trames gardées")
	}

	for i, m := range [][]byte{
		msgDeposer([16]byte{2}, e, trames(1)),
		msgPoserPoint([16]byte{3}, e, point(1, 1)),
		msgLirePoint([16]byte{4}, e),
		msgCreer([16]byte{5}, e, [][32]byte{alea32()}, nil),
	} {
		c.envoyer(t, m)
		if r := c.lire(t); !bytes.Equal(r, EnrRefusDe([16]byte{byte(i + 2)}, RefusFermee)) {
			t.Fatalf("demande %d : %x", i, r)
		}
	}
	c.envoyer(t, msgVolatil(e, trame(true)))
	if r := c.lire(t); !bytes.Equal(r, EnrRefusDe([16]byte{}, RefusFermee)) {
		t.Fatalf("volatile : %x", r)
	}
	bloque.rien(t, 50*time.Millisecond)
	c.envoyer(t, msgFermer([16]byte{6}, id, l2))
	if m := c.lire(t); !bytes.Equal(m, EnrResultatDe([16]byte{6}, nil)) {
		t.Fatalf("seconde fermeture : %x", m)
	}

	c.envoyer(t, msgAbonner(Abonnement{id, l1, 0}))
	if m := c.lire(t); !bytes.Equal(m, fermee) {
		t.Fatalf("abonnement après fermeture : %x", m)
	}
	retour := b.ouvrir(t, 10, toujours)
	retour.envoyer(t, msgAbonner(Abonnement{id, l2, 2}))
	if m := retour.lire(t); !bytes.Equal(m, fermee) {
		t.Fatalf("reconnexion : %x", m)
	}
	retour.rien(t, 50*time.Millisecond)
	retour.envoyer(t, msgAbonner(Abonnement{id, alea32(), 0}))
	if m := retour.lire(t); !bytes.Equal(m, enrBoite(EnrAbonnementRefuse, id)) {
		t.Fatalf("non-lecteur d'une boîte fermée : %x", m)
	}
}

// Fermeture refusée par le WebSocket : non-lecteur ou boîte inconnue (code 1, mêmes octets),
// limite de l'adresse (code 4) ; la boîte reste ouverte et ses abonnés ne reçoivent rien.
func TestFermerRefuseParLaConnexion(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	abonne := b.ouvrir(t, 10, toujours)
	abonne.envoyer(t, msgAbonner(Abonnement{id, l, 0}))
	abonne.recevoirTrames(t, id, 0, true)
	permis := true
	c := b.ouvrirLim(t, 10, Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres,
		Point: func() bool { return permis }, Jeton: toujours})
	for i, x := range []struct {
		boite [16]byte
		j     [32]byte
	}{{id, alea32()}, {id, e}, {[16]byte{9}, l}} {
		c.envoyer(t, msgFermer([16]byte{byte(i + 1)}, x.boite, x.j))
		if r := c.lire(t); !bytes.Equal(r, EnrRefusDe([16]byte{byte(i + 1)}, RefusBoite)) {
			t.Fatalf("%d : %x", i, r)
		}
	}
	permis = false
	c.envoyer(t, msgFermer([16]byte{7}, id, l))
	if r := c.lire(t); !bytes.Equal(r, EnrRefusDe([16]byte{7}, RefusLimite)) {
		t.Fatalf("%x", r)
	}
	abonne.rien(t, 50*time.Millisecond)
	if n := b.compter(t, `SELECT count(*) FROM boites WHERE fermee=1`); n != 0 {
		t.Fatal("boîte fermée par un refus")
	}
	if p := b.deposer(t, e, trames(1)); p != 1 {
		t.Fatal(p)
	}
}

// Fermetures et abonnements en même temps : chaque abonné apprend la fermeture, par 0x88 à
// l'abonnement ou en direct, jamais 0x85 seul.
func TestFermerPendantAbonnements(t *testing.T) {
	b := nouveauBanc(t)
	for range 20 {
		l := alea32()
		_, id := b.boite(t, l)
		var cs []*client
		for range 4 {
			cs = append(cs, b.ouvrir(t, 10, toujours))
		}
		var wg sync.WaitGroup
		for _, c := range cs {
			wg.Go(func() { c.envoyer(t, msgAbonner(Abonnement{id, l, 0})) })
		}
		f := b.ouvrir(t, 10, toujours)
		f.envoyer(t, msgFermer([16]byte{1}, id, l))
		wg.Wait()
		for _, c := range cs {
			for vu := false; !vu; {
				vu = bytes.Equal(c.lire(t), enrBoite(EnrFermee, id))
			}
		}
	}
}

// figer : messagerie.db et son journal copiés tels qu'ils sont à cet instant, puis ouverts par un
// service neuf : ce que retrouve un serveur arrêté net (ni fermeture, ni point de contrôle ; le
// -shm, jamais relu après un arrêt, n'est pas copié).
func figer(t *testing.T, chemin string) *Service {
	t.Helper()
	copie := filepath.Join(t.TempDir(), "messagerie.db")
	for _, x := range []string{"", "-wal"} {
		o, err := os.ReadFile(chemin + x)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(copie+x, o, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	db, err := OuvrirBase(copie)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	s, err := NewService(db, func([]byte) error { return nil }, time.Now, 1<<40, 1<<40, nil)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

// Arrêt brutal juste après une réponse : ce qu'elle annonce est déjà dans messagerie.db. Dépôt
// accusé (0x82) : trames aux rangs accusés, boîte ouverte ; point posé (0x87) : relu ; boîte
// fermée (0x87) : fermée, trames et point effacés. Sans vidage : aucun point de contrôle pendant
// la copie.
func TestReponseApresEcriture(t *testing.T) {
	chemin := filepath.Join(t.TempDir(), "messagerie.db")
	db, err := OuvrirBase(chemin)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	b := &banc{db: db, clk: &horloge{t: time.Date(2026, 12, 15, 10, 0, 0, 0, time.UTC)}}
	if b.s, err = NewService(db, b.depenser, b.clk.Now, 1<<40, 1<<40, nil); err != nil {
		t.Fatal(err)
	}
	l := alea32()
	e, id := b.boite(t, l)
	b.deposer(t, e, trames(2))
	c := b.ouvrir(t, 10, toujours)

	ts := trames(3)
	c.envoyer(t, msgDeposer([16]byte{1}, e, ts))
	if m := c.lire(t); !bytes.Equal(m, EnrAccuseDe([16]byte{1}, 3)) {
		t.Fatalf("%x", m)
	}
	s := figer(t, chemin)
	lues, err := s.Lire(id, 2, 10)
	if err != nil || len(lues) != 3 {
		t.Fatal("trames accusées :", len(lues), err)
	}
	for i, x := range lues {
		if x.Rang != uint64(3+i) || !bytes.Equal(x.Trame, ts[i]) {
			t.Fatal("trame accusée changée, rang", x.Rang)
		}
	}
	if _, rang, _, fermee, err := s.abonner(id, l); err != nil || rang != 5 || fermee {
		t.Fatal("boîte après le dépôt :", rang, fermee, err)
	}

	p := point(7, 0xab)
	c.envoyer(t, msgPoserPoint([16]byte{2}, e, p))
	if m := c.lire(t); !bytes.Equal(m, EnrResultatDe([16]byte{2}, nil)) {
		t.Fatalf("%x", m)
	}
	s = figer(t, chemin)
	if ep, lu, err := s.LirePoint(Acces{Ecriture: e}, 0); err != nil || ep != 7 || !bytes.Equal(lu, p) {
		t.Fatal("point posé :", ep, err)
	}

	c.envoyer(t, msgFermer([16]byte{3}, id, l))
	if m := c.lire(t); !bytes.Equal(m, EnrResultatDe([16]byte{3}, nil)) {
		t.Fatalf("%x", m)
	}
	s = figer(t, chemin)
	if _, _, _, fermee, err := s.abonner(id, l); err != nil || !fermee {
		t.Fatal("boîte fermée :", fermee, err)
	}
	if lues, err := s.Lire(id, 0, 10); err != nil || len(lues) != 0 {
		t.Fatal("trames d'une boîte fermée :", len(lues), err)
	}
	if _, _, err := s.LirePoint(Acces{Ecriture: e}, 0); !errors.Is(err, ErrFermee) {
		t.Fatal("point d'une boîte fermée :", err)
	}
}

// Rien à rattraper : l'abonnement est en direct dès sa vérification, 0x85 mis avant toute trame ; une trame en
// attente ou un trou à annoncer : rattrapage.
func TestAbonnerDejaAJour(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	abonner := func(depuis uint64) *connexion {
		c := &connexion{s: b.s, abos: map[[16]byte]*abonnement{}, reveil: make(chan struct{}, 1), stop: make(chan struct{})}
		if code := c.abonner([]Abonnement{{Boite: id, Lecture: l, Depuis: depuis}}); code != 0 {
			t.Fatal(code)
		}
		return c
	}
	direct := func(c *connexion, rang uint64) {
		t.Helper()
		if a := c.abos[id]; !a.direct || !a.aJour || len(c.retard) != 0 || len(c.prive) != 1 || !bytes.Equal(c.prive[0], enrAJour(id, rang)) {
			t.Fatalf("%+v %v %x", a, c.retard, c.prive)
		}
	}
	c := abonner(0)
	direct(c, 0)
	b.s.deposerRelayer(Acces{Ecriture: e}, [16]byte{1}, trames(2), nil, libres)
	if len(c.file) != 2 {
		t.Fatal(len(c.file), "trames remises")
	}
	if c := abonner(1); c.abos[id].direct || len(c.retard) != 1 || len(c.prive) != 0 {
		t.Fatal("trame en attente sautée")
	}
	direct(abonner(2), 2)
}

// Une conversation occupée n'arrête pas celles dont l'identifiant commence par le même octet.
func TestTranchesDistinctes(t *testing.T) {
	b := nouveauBanc(t)
	_, id := b.boite(t, alea32())
	var e [32]byte
	for {
		e = alea32()
		if _, x := deriver(e); x[0] == id[0] && x[1] != id[1] {
			break
		}
	}
	if _, err := b.s.Creer(e, [][32]byte{alea32()}, jeton()); err != nil {
		t.Fatal(err)
	}
	b.s.tranche(id).mu.Lock()
	defer b.s.tranche(id).mu.Unlock()
	fait := make(chan error, 1)
	go func() {
		_, err := b.s.deposerRelayer(Acces{Ecriture: e}, [16]byte{1}, trames(1), nil, libres)
		fait <- err
	}()
	select {
	case err := <-fait:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("dépôt bloqué par une autre conversation")
	}
}

// Identifiant de la base : premier message de chaque connexion, le même tant que la base vit, gardé
// d'un démarrage à l'autre, neuf avec une base neuve.
func TestIdentifiantDeLaBase(t *testing.T) {
	base := func(b *banc) []byte {
		c := b.ouvrir(t, 1, toujours)
		c.envoyer(t, msgAbonner(Abonnement{Boite: [16]byte{1}}))
		if m := c.lire(t); m[0] != EnrAbonnementRefuse {
			t.Fatalf("reçu %x", m)
		}
		if len(c.base) != 17 || bytes.Equal(c.base[1:], make([]byte, 16)) {
			t.Fatalf("identifiant %x", c.base)
		}
		return c.base
	}
	b := nouveauBanc(t)
	un := base(b)
	if !bytes.Equal(un, base(b)) {
		t.Fatal("identifiant changé d'une connexion à l'autre")
	}
	if s := b.service(t, 1); !bytes.Equal(un[1:], s.base[:]) {
		t.Fatal("identifiant changé au redémarrage")
	}
	if bytes.Equal(un, base(nouveauBanc(t))) {
		t.Fatal("même identifiant pour deux bases")
	}
}
