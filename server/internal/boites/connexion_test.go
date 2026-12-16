package boites

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"slices"
	"sync"
	"testing"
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
	select {
	case f.sortie <- slices.Clone(b):
		return nil
	case <-f.ferme:
		return errFerme
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (f *faux) Ping(context.Context) error { return nil }

func (f *faux) Fermer(code int, _ string) error {
	f.once.Do(func() { f.code = code; close(f.ferme) })
	return nil
}

type client struct {
	*faux
	fini chan struct{}
}

func toujours() bool { return true }

func libres(int) (func(), bool) { return func() {}, true }

// ouvrir : connexion servie jusqu'à la fin du test ; sortie de capacité n.
func (b *banc) ouvrir(t testing.TB, n int, depot func() bool) *client {
	t.Helper()
	return b.ouvrirOctets(t, n, depot, libres)
}

// ouvrirOctets : ouvrir, avec les octets du jour de la connexion.
func (b *banc) ouvrirOctets(t testing.TB, n int, depot func() bool, octets func(int) (func(), bool)) *client {
	t.Helper()
	f := &faux{entree: make(chan []byte), sortie: make(chan []byte, n), ferme: make(chan struct{})}
	c := &client{faux: f, fini: make(chan struct{})}
	go func() { b.s.Servir(context.Background(), f, depot, octets, toujours); close(c.fini) }()
	t.Cleanup(func() { f.Fermer(CodeFin, ""); <-c.fini })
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

func msgVolatil(e [32]byte, tr []byte) []byte {
	return append(append([]byte{DemVolatil}, e[:]...), tr...)
}

func msgLu(id [16]byte, l [32]byte, rang uint64) []byte {
	return binary.BigEndian.AppendUint64(append(append([]byte{DemLu}, id[:]...), l[:]...), rang)
}

// recevoirTrames : 0x81 de la boîte id jusqu'à 0x85 (aJour) ou n trames ; rend les rangs.
func (c *client) recevoirTrames(t testing.TB, id [16]byte, n int, aJour bool) (rangs []uint64, tr [][]byte) {
	t.Helper()
	for len(rangs) < n || aJour {
		m := c.lire(t)
		switch {
		case m[0] == EnrAJour && aJour && bytes.Equal(m[1:], id[:]):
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
	if err := b.s.Acquitter(id, l, 3); err != nil {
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
			if _, err := b.s.deposerRelayer(e, [16]byte{1, byte(i)}, trames(MaxDepot)); err != nil {
				t.Error(err)
			}
		}
	}()
	r, _ := c.recevoirTrames(t, id, 50*MaxDepot, true)
	wg.Wait()
	r2, _ := c.recevoirTrames(t, id, 50*MaxDepot-len(r), false)
	if r = append(r, r2...); !slices.Equal(r, suite(1, 50*MaxDepot)) {
		t.Fatal("rangs reçus", len(r))
	}
	// Direct, puis plus aucune lecture : la file déborde (fileMax), l'abonnement repart en
	// rattrapage sans attendre.
	for i := range 2 * fileMax / MaxDepot {
		if _, err := b.s.deposerRelayer(e, [16]byte{2, byte(i)}, trames(MaxDepot)); err != nil {
			t.Fatal(err)
		}
	}
	r, _ = c.recevoirTrames(t, id, 2*fileMax, false)
	if !slices.Equal(r, suite(50*MaxDepot+1, 50*MaxDepot+2*fileMax)) {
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
	if err := b.s.Acquitter(id, lb, 2); err != nil {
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
	c.recevoirTrames(t, id, 0, true)
	if _, err := b.s.deposerRelayer(e, [16]byte{1}, trames(1)); err != nil {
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

// Octets du jour de l'adresse : n × 4 140 demandés avant le dépôt ; refus : 0x83 « pleine »
// (le client renvoie plus tard), rien d'écrit ; dépôt refusé par le service : octets rendus ;
// trame volatile jamais comptée.
func TestDepotOctetsDuJour(t *testing.T) {
	b := nouveauBanc(t)
	b.s = b.service(t, 2*TailleTrame)
	e, _ := b.boite(t, alea32())
	var pris, rendus int
	reste := 3 * TailleTrame
	c := b.ouvrirOctets(t, 10, toujours, func(n int) (func(), bool) {
		if n > reste {
			return func() {}, false
		}
		reste -= n
		pris += n
		return func() { rendus += n; reste += n }, true
	})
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
	c.envoyer(t, msgVolatil(e, trame(true)))
	c.rien(t, 100*time.Millisecond)
	if pris != 3*TailleTrame || b.compter(t, `SELECT count(*) FROM trames`) != 2 {
		t.Fatal(pris)
	}
}

// Acquittement par la connexion : curseur porté, trames lues effacées ; rang jamais donné :
// acquittement du dernier rang, la connexion reste ouverte.
func TestLuParLaConnexion(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, id := b.boite(t, l)
	b.deposer(t, e, trames(3))
	c := b.ouvrir(t, 10, toujours)
	c.envoyer(t, msgLu(id, alea32(), 2)) // lecteur inconnu : rien
	c.envoyer(t, msgLu(id, l, 2))
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
	if r, _ := c.recevoirTrames(t, id, 1, true); !slices.Equal(r, []uint64{3}) {
		t.Fatal(r)
	}
	c.envoyer(t, msgLu(id, l, 1<<63))
	for fin := time.Now().Add(5 * time.Second); len(b.rangs(t, id)) != 0; time.Sleep(time.Millisecond) {
		if time.Now().After(fin) {
			t.Fatal("trame 3 non acquittée")
		}
	}
	if c, _, _ := b.abonner(id, l); c != 3 {
		t.Fatal(c)
	}
	if _, err := b.s.deposerRelayer(e, [16]byte{1}, trames(1)); err != nil {
		t.Fatal(err)
	}
	if r, _ := c.recevoirTrames(t, id, 1, false); !slices.Equal(r, []uint64{4}) {
		t.Fatal(r)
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

// Toutes les trames suivantes effacées entre deux lots : le rattrapage finit vide (0x85), et la
// trame déposée ensuite arrive précédée de 0x86.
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
	if r, _ := c.recevoirTrames(t, id, lotRattrapage-1, true); !slices.Equal(r, suite(2, lotRattrapage)) {
		t.Fatal(r)
	}
	if _, err := b.s.deposerRelayer(e, [16]byte{1}, trames(1)); err != nil {
		t.Fatal(err)
	}
	if m := c.lire(t); !bytes.Equal(m, append([]byte{EnrTrou}, id[:]...)) {
		t.Fatalf("%x", m[:min(len(m), 25)])
	}
	if r, _ := c.recevoirTrames(t, id, 1, false); !slices.Equal(r, []uint64{lotRattrapage + 5}) {
		t.Fatal(r)
	}
	if _, err := b.s.deposerRelayer(e, [16]byte{2}, trames(1)); err != nil {
		t.Fatal(err)
	}
	if r, _ := c.recevoirTrames(t, id, 1, false); !slices.Equal(r, []uint64{lotRattrapage + 6}) {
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
