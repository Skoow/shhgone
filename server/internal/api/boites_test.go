package api

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"go/ast"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/maintenance"
)

// envBoites : compte (SHH_COMPTES=1) et boîtes sur une messagerie.db neuve ; les jetons
// « demande » sont faux : tout jeton non vide est bon une fois (sinon annuaire.ErrJeton).
func newEnvBoites(t testing.TB) (envCompte, *boites.Service) {
	t.Helper()
	return newEnvBoitesBudget(t, 1<<40)
}

// newEnvBoitesBudget : newEnvBoites, budget de la messagerie de budget octets.
func newEnvBoitesBudget(t testing.TB, budget int64) (envCompte, *boites.Service) {
	t.Helper()
	e := newEnvCompte(t)
	db, err := boites.OuvrirBase(filepath.Join(e.dir, "messagerie.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	var mu sync.Mutex
	vus := map[string]bool{}
	b, err := boites.NewService(db, func(j []byte) error {
		mu.Lock()
		defer mu.Unlock()
		if len(j) == 0 || vus[string(j)] {
			return annuaire.ErrJeton
		}
		vus[string(j)] = true
		return nil
	}, e.clk.Now, budget, 1<<40, nil)
	if err != nil {
		t.Fatal(err)
	}
	// Chaque lecteur a la place de huit fichiers de 50 Mo.
	if _, err := db.Exec(`CREATE TRIGGER place_libre AFTER INSERT ON lecteurs BEGIN
		INSERT INTO places(h, boite, l, jour) SELECT randomblob(32), new.boite, new.l, 86400000000 FROM (VALUES(1),(2),(3),(4),(5),(6),(7),(8)); END`); err != nil {
		t.Fatal(err)
	}
	if err := b.OuvrirFichiers(&blob.Store{Dir: filepath.Join(e.dir, "fichiers")}, func() bool { return maintenance.Gels(e.dir).Gele(maintenance.Fichiers) }, 1<<42, nil); err != nil {
		t.Fatal(err)
	}
	e.servir(Reglages{Origin: origineEssai, Comptes: e.svc, Boites: b, Passes: passesLibres{}, Fichiers: true, Turn: turnEssai(e.clk.Now)})
	return e, b
}

// creerBoite : boîte d'écriture e et des lecteurs ls, créée par le service contre un jeton neuf.
func creerBoite(t testing.TB, b *boites.Service, ecriture []byte, ls ...[]byte) [16]byte {
	t.Helper()
	lec := make([][32]byte, len(ls))
	for i, l := range ls {
		lec[i] = [32]byte(l)
	}
	id, err := b.Creer([32]byte(ecriture), lec, rnd(16))
	if err != nil {
		t.Fatal(err)
	}
	return id
}

// wsBoites : envBoites servi par un vrai serveur HTTP ; url du WebSocket des boîtes.
func wsBoites(t testing.TB) (envCompte, *boites.Service, string) {
	t.Helper()
	return wsBoitesBudget(t, 1<<40)
}

// wsBoitesBudget : wsBoites, budget de la messagerie de budget octets.
func wsBoitesBudget(t testing.TB, budget int64) (envCompte, *boites.Service, string) {
	t.Helper()
	e, b := newEnvBoitesBudget(t, budget)
	ts := httptest.NewServer(e.h)
	t.Cleanup(func() {
		b.FermerTout()
		attendre(t, 20*time.Second, func() bool { return e.srv.connexionsAnonymes.Len() == 0 })
		ts.Close()
	})
	return e, b, "ws" + strings.TrimPrefix(ts.URL, "http") + "/api/boxes/ws"
}

// dialBoites : connexion des boîtes, son laissez-passer accepté.
func dialBoites(t testing.TB, url string, h http.Header) (*websocket.Conn, *http.Response, error) {
	t.Helper()
	if h == nil {
		h = http.Header{"Origin": {origineEssai}}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c, resp, err := websocket.Dial(ctx, url, &websocket.DialOptions{HTTPHeader: h})
	if c != nil {
		c.SetReadLimit(1 << 20)
		t.Cleanup(func() { c.CloseNow() })
		if m := lireWS(t, c); m[0] != boites.EnrBase || len(m) != 17 {
			t.Fatalf("premier message %x", m)
		}
		lireWS(t, c)
		if m := requeteWS(t, c, append([]byte{boites.DemPasse}, rnd(354)...)); m[0] != boites.EnrPasses {
			t.Fatalf("laissez-passer %x", m)
		}
	}
	return c, resp, err
}

func lireWS(t testing.TB, c *websocket.Conn) []byte {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, b, err := c.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func ecrireWS(t testing.TB, c *websocket.Conn, b []byte) {
	t.Helper()
	if err := c.Write(context.Background(), websocket.MessageBinary, b); err != nil {
		t.Fatal(err)
	}
}

func trameSHC4() []byte {
	t := rnd(boites.TailleTrame)
	copy(t, "SHC4")
	t[4] = 0
	return t
}

func depotWS(id [16]byte, ecriture []byte, ts ...[]byte) []byte {
	m := append(append(append([]byte{boites.DemDeposer}, id[:]...), ecriture...), byte(len(ts)))
	for _, x := range ts {
		m = append(m, x...)
	}
	return m
}

// requeteWS : une requête, sa réponse.
func requeteWS(t testing.TB, c *websocket.Conn, m []byte) []byte {
	t.Helper()
	ecrireWS(t, c, m)
	return lireWS(t, c)
}

func creerWS(id [16]byte, ecriture []byte, jeton []byte, ls ...[]byte) []byte {
	m := append(append(append([]byte{boites.DemCreer}, id[:]...), ecriture...), byte(len(ls)))
	for _, l := range ls {
		m = append(m, l...)
	}
	return append(binary.BigEndian.AppendUint16(m, uint16(len(jeton))), jeton...)
}

// pointSHP1 : point de l'époque ep, rempli au hasard.
func pointSHP1(ep uint64) []byte {
	p := rnd(boites.TaillePoint)
	copy(p, "SHP1")
	binary.BigEndian.PutUint64(p[4:12], ep)
	return p
}

func poserPointWS(id [16]byte, ecriture, p []byte) []byte {
	return append(append(append([]byte{boites.DemPoserPoint}, id[:]...), ecriture...), p...)
}

func lirePointWS(id [16]byte, ecriture []byte) []byte {
	return append(append([]byte{boites.DemLirePoint}, id[:]...), ecriture...)
}

// Par le vrai WebSocket : abonnement, rattrapage, 0x85, dépôt, accusé, trame en direct ; Origin
// étrangère : 403 ; message texte : 4003.
func TestBoitesWS(t *testing.T) {
	_, b, url := wsBoites(t)
	ecr, l := rnd(32), rnd(32)
	id := creerBoite(t, b, ecr, l)
	if _, resp, err := dialBoites(t, url, http.Header{"Origin": {"https://evil.test"}}); err == nil || resp.StatusCode != 403 {
		t.Fatal("Origin étrangère acceptée")
	}
	c, _, err := dialBoites(t, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	ab := binary.BigEndian.AppendUint64(append(append([]byte{boites.DemAbonner, 0, 1}, id[:]...), l...), 0)
	ecrireWS(t, c, ab)
	if m := lireWS(t, c); !bytes.Equal(m, append(append([]byte{boites.EnrAJour}, id[:]...), 0, 0, 0, 0, 0, 0, 0, 0)) {
		t.Fatalf("%x", m)
	}
	ts := [][]byte{trameSHC4(), trameSHC4()}
	ecrireWS(t, c, depotWS([16]byte{9}, ecr, ts...))
	var recus [][]byte
	for len(recus) < 3 {
		recus = append(recus, lireWS(t, c))
	}
	attendus := [][]byte{boites.EnrAccuseDe([16]byte{9}, 1), boites.EnrTrameDe(id, 1, ts[0]), boites.EnrTrameDe(id, 2, ts[1])}
	for _, a := range attendus {
		trouve := false
		for _, r := range recus {
			trouve = trouve || bytes.Equal(a, r)
		}
		if !trouve {
			t.Fatalf("manque %x", a[:25])
		}
	}
	if err := c.Write(context.Background(), websocket.MessageText, []byte("x")); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, _, err := c.Read(ctx); websocket.CloseStatus(err) != boites.CodeInvalide {
		t.Fatal(err)
	}
}

// Dépôts par WebSocket : rafale de 30 puis 10 par seconde (0x83 code 4 au-delà, rien de rangé).
func TestLimiteDepots(t *testing.T) {
	e, b, url := wsBoites(t)
	ecr := rnd(32)
	creerBoite(t, b, ecr, rnd(32))
	c, _, err := dialBoites(t, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	tr := trameSHC4()
	for i := range limits.DepotRafale + 1 {
		ecrireWS(t, c, depotWS([16]byte{byte(i)}, ecr, tr))
		m := lireWS(t, c)
		if i < limits.DepotRafale && m[0] != boites.EnrAccuse || i == limits.DepotRafale && !bytes.Equal(m, boites.EnrRefusDe([16]byte{byte(i)}, boites.RefusLimite)) {
			t.Fatalf("dépôt %d : %x", i+1, m)
		}
	}
	e.clk.Add(time.Second)
	for i := range limits.DepotSeconde + 1 {
		ecrireWS(t, c, depotWS([16]byte{0xf0, byte(i)}, ecr, tr))
		if m := lireWS(t, c); (m[0] == boites.EnrAccuse) != (i < limits.DepotSeconde) {
			t.Fatalf("seconde suivante, dépôt %d : %x", i+1, m)
		}
	}
	if p, err := b.Deposer([32]byte(ecr), [16]byte{0xee}, [][]byte{tr}); err != nil || p != limits.DepotRafale+limits.DepotSeconde+1 {
		t.Fatal("rangées :", p-1, err)
	}
}

// Anti-spam : 60 messages par minute et par
// conversation, quelle que soit la connexion : deux connexions en déposent 30 chacune, le 61e
// est refusé (0x83 code 4, rien de rangé) même sur une troisième ; une seconde plus tard, un de
// plus passe ; une autre boîte n'est pas touchée.
func TestAntiSpamParConversation(t *testing.T) {
	e, b, url := wsBoites(t)
	ecr, autre := rnd(32), rnd(32)
	creerBoite(t, b, ecr, rnd(32))
	creerBoite(t, b, autre, rnd(32))
	var cs []*websocket.Conn
	for range 3 {
		c, _, err := dialBoites(t, url, nil)
		if err != nil {
			t.Fatal(err)
		}
		cs = append(cs, c)
	}
	tr := trameSHC4()
	for i := range limits.MessagesRafale {
		if m := requeteWS(t, cs[i%2], depotWS([16]byte{1, byte(i)}, ecr, tr)); m[0] != boites.EnrAccuse {
			t.Fatalf("dépôt %d : %x", i+1, m)
		}
	}
	if m := requeteWS(t, cs[2], depotWS([16]byte{2}, ecr, tr)); !bytes.Equal(m, boites.EnrRefusDe([16]byte{2}, boites.RefusLimite)) {
		t.Fatalf("61e : %x", m)
	}
	if m := requeteWS(t, cs[2], depotWS([16]byte{3}, autre, tr)); m[0] != boites.EnrAccuse {
		t.Fatalf("autre boîte : %x", m)
	}
	e.clk.Add(time.Second)
	if m := requeteWS(t, cs[2], depotWS([16]byte{4}, ecr, tr)); m[0] != boites.EnrAccuse {
		t.Fatalf("seconde suivante : %x", m)
	}
	if m := requeteWS(t, cs[2], depotWS([16]byte{5}, ecr, tr)); m[0] != boites.EnrRefus {
		t.Fatalf("un par seconde : %x", m)
	}
	if p, err := b.Deposer([32]byte(ecr), [16]byte{0xee}, [][]byte{tr}); err != nil || p != limits.MessagesRafale+2 {
		t.Fatal("rangées :", p-1, err)
	}
}

// Création par le WebSocket : contre un jeton (0x87 boîte), jeton refusé (0x83 code 5), lecteurs
// remplacés sans jeton ; la boîte créée sert aussitôt (abonnement).
func TestCreerParWebSocket(t *testing.T) {
	_, b, url := wsBoites(t)
	c, _, err := dialBoites(t, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	ecr, l := rnd(32), rnd(32)
	if m := requeteWS(t, c, creerWS([16]byte{1}, ecr, nil, l)); !bytes.Equal(m, boites.EnrRefusDe([16]byte{1}, boites.RefusJeton)) {
		t.Fatalf("%x", m)
	}
	m := requeteWS(t, c, creerWS([16]byte{2}, ecr, rnd(16), l))
	if len(m) != 33 || !bytes.Equal(m[:17], append([]byte{boites.EnrResultat}, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)) {
		t.Fatalf("%x", m)
	}
	id := [16]byte(m[17:])
	if v, err := b.Verifier(boites.Acces{Ecriture: [32]byte(ecr)}); err != nil || v != id {
		t.Fatal(v, err)
	}
	l2 := rnd(32)
	if m := requeteWS(t, c, creerWS([16]byte{3}, ecr, nil, l2)); !bytes.Equal(m, boites.EnrResultatDe([16]byte{3}, id[:])) {
		t.Fatalf("%x", m)
	}
	ab := binary.BigEndian.AppendUint64(append(append([]byte{boites.DemAbonner, 0, 1}, id[:]...), l2...), 0)
	if m := requeteWS(t, c, ab); !bytes.Equal(m, append(append([]byte{boites.EnrAJour}, id[:]...), 0, 0, 0, 0, 0, 0, 0, 0)) {
		t.Fatalf("%x", m)
	}
}

// Point par le WebSocket : absent (7), posé, lu (0x87, octets exacts), époque déjà atteinte (6),
// boîte inconnue (1) ; premier point au-delà du budget : « pleine » (2), à renvoyer plus tard.
func TestPointParWebSocket(t *testing.T) {
	_, b, url := wsBoitesBudget(t, boites.TaillePoint)
	ecr, autre := rnd(32), rnd(32)
	creerBoite(t, b, ecr, rnd(32))
	creerBoite(t, b, autre, rnd(32))
	c, _, err := dialBoites(t, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	p := pointSHP1(3)
	for _, x := range []struct{ m, r []byte }{
		{lirePointWS([16]byte{1}, ecr), boites.EnrRefusDe([16]byte{1}, boites.RefusNoPoint)},
		{poserPointWS([16]byte{2}, ecr, p), boites.EnrResultatDe([16]byte{2}, nil)},
		{lirePointWS([16]byte{3}, ecr), boites.EnrResultatDe([16]byte{3}, p)},
		{poserPointWS([16]byte{4}, ecr, pointSHP1(3)), boites.EnrRefusDe([16]byte{4}, boites.RefusPerime)},
		{poserPointWS([16]byte{5}, rnd(32), pointSHP1(4)), boites.EnrRefusDe([16]byte{5}, boites.RefusBoite)},
		{lirePointWS([16]byte{6}, rnd(32)), boites.EnrRefusDe([16]byte{6}, boites.RefusBoite)},
		{poserPointWS([16]byte{7}, autre, pointSHP1(1)), boites.EnrRefusDe([16]byte{7}, boites.RefusPleine)},
	} {
		if m := requeteWS(t, c, x.m); !bytes.Equal(m, x.r) {
			t.Fatalf("%x : %x, attendu %x", x.m[:17], m[:min(len(m), 20)], x.r[:min(len(x.r), 20)])
		}
	}
}

// origineEssai : origine publique des tests.
const origineEssai = "https://shhdrop.app"

func turnEssai(now func() time.Time) Turn {
	return Turn{URLs: []string{"turn:relais.example:3478"}, Secret: []byte("secret-du-relais"), Now: now}
}

// Relais d'appel : identifiants de 4 h vérifiables par le relais, étiquette propre au lecteur et la
// même à chaque demande, reste du nom tiré au hasard ; rien de la boîte ni du jeton dans la réponse.
func TestRelaisDAppelWS(t *testing.T) {
	e, b, url := wsBoites(t)
	ecr, l1, l2 := rnd(32), rnd(32), rnd(32)
	id := creerBoite(t, b, ecr, l1, l2)
	type relais struct {
		URLs       []string `json:"urls"`
		Username   string   `json:"username"`
		Credential string   `json:"credential"`
		TTL        int64    `json:"ttl_s"`
	}
	demander := func(l []byte) relais {
		t.Helper()
		c, _, err := dialBoites(t, url, nil)
		if err != nil {
			t.Fatal(err)
		}
		abo := append(append(append([]byte{boites.DemAbonner, 0, 1}, id[:]...), l...), make([]byte, 8)...)
		if m := requeteWS(t, c, abo); m[0] != boites.EnrAJour {
			t.Fatalf("%x", m)
		}
		m := requeteWS(t, c, append(append(append([]byte{boites.DemRelais}, rnd(16)...), id[:]...), l...))
		if m[0] != boites.EnrResultat {
			t.Fatalf("%x", m)
		}
		if bytes.Contains(m, []byte(hex.EncodeToString(id[:]))) || bytes.Contains(m, []byte(hex.EncodeToString(l))) {
			t.Fatal("boîte ou jeton dans la réponse")
		}
		var r relais
		if err := json.Unmarshal(m[17:], &r); err != nil {
			t.Fatal(err)
		}
		return r
	}
	a, a2, x := demander(l1), demander(l1), demander(l2)
	// Appels en pause : refusés comme quand ils sont fermés, même sur une connexion déjà ouverte.
	c, _, err := dialBoites(t, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	requeteWS(t, c, append(append(append([]byte{boites.DemAbonner, 0, 1}, id[:]...), l1...), make([]byte, 8)...))
	geler(t, e.env, maintenance.Appels)
	dem := rnd(16)
	if m := requeteWS(t, c, append(append(append([]byte{boites.DemRelais}, dem...), id[:]...), l1...)); !bytes.Equal(m, boites.EnrRefusDe([16]byte(dem), boites.RefusRequete)) {
		t.Fatalf("appels en pause : %x", m[:min(len(m), 20)])
	}
	exp, nom, _ := strings.Cut(a.Username, ":")
	if exp != strconv.FormatInt(e.clk.Now().Add(turnTTL).Unix(), 10) || a.TTL != int64(turnTTL/time.Second) || len(a.URLs) != 1 {
		t.Fatalf("%+v", a)
	}
	mac := hmac.New(sha1.New, []byte("secret-du-relais"))
	mac.Write([]byte(a.Username))
	if a.Credential != base64.StdEncoding.EncodeToString(mac.Sum(nil)) {
		t.Fatal("mot de passe refusé par le relais")
	}
	_, nom2, _ := strings.Cut(a2.Username, ":")
	_, nomX, _ := strings.Cut(x.Username, ":")
	if len(nom) != 32 || nom[:16] != nom2[:16] || nom == nom2 || nom[:16] == nomX[:16] {
		t.Fatalf("étiquettes : %s %s %s", nom, nom2, nomX)
	}
}

// Point posé ou lu : 2 par seconde, rafale 120, par connexion (trois fois plus par IPv4) (refus 0x83 code 4), toutes ses
// WebSocket comprises.
func TestLimitePointWS(t *testing.T) {
	e, _, url := wsBoites(t)
	c, _, err := dialBoites(t, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	d, _, err := dialBoites(t, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	for i := range 3 * limits.PointRafale {
		if m := requeteWS(t, []*websocket.Conn{c, d}[i%2], lirePointWS([16]byte{byte(i), byte(i >> 8)}, rnd(32))); m[17] != boites.RefusBoite {
			t.Fatalf("%d : %x", i, m)
		}
	}
	if m := requeteWS(t, c, lirePointWS([16]byte{0xff, 0xff}, rnd(32))); !bytes.Equal(m, boites.EnrRefusDe([16]byte{0xff, 0xff}, boites.RefusLimite)) {
		t.Fatalf("%x", m)
	}
	e.clk.Add(time.Second)
	if m := requeteWS(t, d, lirePointWS([16]byte{0xfe}, rnd(32))); m[17] != boites.RefusBoite {
		t.Fatalf("%x", m)
	}
}

// Origin absente (apps) : acceptée.
func TestOrigineAbsenteAcceptee(t *testing.T) {
	_, _, url := wsBoites(t)
	c, _, err := dialBoites(t, url, http.Header{})
	if err != nil {
		t.Fatal(err)
	}
	if m := requeteWS(t, c, lirePointWS([16]byte{1}, rnd(32))); !bytes.Equal(m, boites.EnrRefusDe([16]byte{1}, boites.RefusBoite)) {
		t.Fatalf("%x", m)
	}
}

// Origin d'un autre site, ou en double : 403 avant la mise à niveau.
func TestOrigineDifferenteRefusee(t *testing.T) {
	_, _, url := wsBoites(t)
	for _, o := range [][]string{{"https://evil.test"}, {"null"}, {origineEssai, origineEssai}, {origineEssai + "/"}} {
		if _, resp, err := dialBoites(t, url, http.Header{"Origin": o}); err == nil || resp == nil || resp.StatusCode != 403 {
			t.Fatalf("Origin %q acceptée", o)
		}
	}
}

// 1 250 WebSocket anonymes à la fois par adresse IPv4 (part équitable) : la suivante reçoit 429 avant la mise à niveau ;
// une place rendue se reprend.
func TestConnexionsAnonymesParIPv4(t *testing.T) {
	_, _, url := wsBoites(t)
	var cs []*websocket.Conn
	for range telephonesTotal / limits.FairShare {
		c, _, err := dialBoites(t, url, nil)
		if err != nil {
			t.Fatal(err)
		}
		cs = append(cs, c)
	}
	if _, resp, err := dialBoites(t, url, nil); err == nil || resp.StatusCode != 429 {
		t.Fatal("connexion de trop acceptée")
	}
	cs[0].Close(websocket.StatusNormalClosure, "")
	attendre(t, 5*time.Second, func() bool {
		c, _, err := dialBoites(t, url, nil)
		return err == nil && c != nil
	})
}

// Demandes des WebSocket de boîtes par adresse (limits.GardeBoites) : plafond de la minute atteint
// sur plusieurs connexions d'une adresse, la demande suivante est refusée (0x83 code 4) et un
// abonnement ferme en 4006 ; une autre adresse n'est pas touchée ; la minute suivante rouvre.
func TestDemandesBoitesParAdresse(t *testing.T) {
	e, b, url := wsBoites(t)
	ecr := rnd(32)
	creerBoite(t, b, ecr, rnd(32))
	c1, _, err := dialBoites(t, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	c2, _, err := dialBoites(t, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	lu := append([]byte{boites.DemLu}, make([]byte, 16+32+8)...)
	for i := range limits.BoitesPer48 {
		ecrireWS(t, []*websocket.Conn{c1, c2}[i%2], lu)
	}
	refus := boites.EnrRefusDe([16]byte{1}, boites.RefusLimite)
	requeteWS(t, c1, lirePointWS([16]byte{1}, ecr)) // tout ce que c1 a envoyé est compté
	for _, c := range []*websocket.Conn{c2, c1} {
		if m := requeteWS(t, c, lirePointWS([16]byte{1}, ecr)); !bytes.Equal(m, refus) {
			t.Fatalf("%x", m)
		}
	}
	autre := &http.Client{Transport: &http.Transport{DialContext: (&net.Dialer{
		LocalAddr: &net.TCPAddr{IP: net.IPv4(127, 0, 0, 2)}}).DialContext}}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c3, _, err := websocket.Dial(ctx, url, &websocket.DialOptions{HTTPClient: autre, HTTPHeader: http.Header{"Origin": {origineEssai}}})
	if err != nil {
		t.Fatal(err)
	}
	defer c3.CloseNow()
	c3.SetReadLimit(1 << 20)
	lireWS(t, c3) // identifiant de la base
	lireWS(t, c3)
	requeteWS(t, c3, append([]byte{boites.DemPasse}, rnd(354)...))
	if m := requeteWS(t, c3, lirePointWS([16]byte{1}, ecr)); m[0] != boites.EnrRefus || m[17] != boites.RefusNoPoint {
		t.Fatalf("autre adresse : %x", m)
	}
	ecrireWS(t, c2, append([]byte{boites.DemAbonner, 0, 1}, make([]byte, 16+32+8)...))
	if _, _, err := c2.Read(ctx); websocket.CloseStatus(err) != boites.CodeTropLent {
		t.Fatal(err)
	}
	e.clk.Add(time.Minute)
	if m := requeteWS(t, c1, lirePointWS([16]byte{1}, ecr)); m[0] != boites.EnrRefus || m[17] != boites.RefusNoPoint {
		t.Fatalf("minute suivante : %x", m)
	}
	// Les refus sont comptés pour l'alerte (refus_debit de /healthz) : les trois ci-dessus au moins.
	if n := e.srv.usage.Snapshot().RefusDebit; n < 3 {
		t.Fatal("refus comptés :", n)
	}
}

// Plus de place pour un WebSocket : 503 comptée comme les autres refus de capacité, lus par l'alerte de
// saturation (deploy/alerte.sh), bien que mesurer n'enveloppe pas cette route.
func TestWebSocketRefusDeCapaciteCompte(t *testing.T) {
	e, _, url := wsBoites(t)
	e.srv.connexionsAnonymes = limits.NewSlots(1, 1, 1)
	rendre, err := e.srv.connexionsAnonymes.Acquire("a", "b")
	if err != nil {
		t.Fatal(err)
	}
	defer rendre()
	if _, resp, err := dialBoites(t, url, nil); err == nil || resp == nil || resp.StatusCode != 503 {
		t.Fatal(resp, err)
	}
	if n := e.srv.usage.Snapshot().RefusCapacite; n != 1 {
		t.Fatalf("refus de capacité : %d, attendu 1", n)
	}
}

// Création et point ne passent par aucune route HTTP : 404 comme une route inconnue.
func TestRoutesHTTPDesBoitesRetirees(t *testing.T) {
	e, b := newEnvBoites(t)
	ecr := rnd(32)
	creerBoite(t, b, ecr, rnd(32))
	for _, r := range []struct {
		method, path string
		body         []byte
	}{
		{"POST", "/api/boxes", mustJSON(map[string]any{"ecriture": enc.EncodeToString(ecr), "lecteurs": []string{enc.EncodeToString(rnd(32))}})},
		{"PUT", "/api/boxes/point", append(bytes.Clone(ecr), pointSHP1(1)...)},
		{"POST", "/api/boxes/point/read", mustJSON(map[string]string{"ecriture": enc.EncodeToString(ecr)})},
	} {
		expect(t, e.do(req{method: r.method, path: r.path, body: r.body}), 404, notFound)
	}
}

// Le WebSocket des boîtes ne lit pas X-Shh-Session : même refus avec et sans (requête sans mise à
// niveau : la comparaison s'arrête là) ;
// handlers_boites.go n'appelle aucune fonction de session et ne nomme pas l'en-tête.
func TestSessionJamaisLueBoites(t *testing.T) {
	e, _ := newEnvBoites(t)
	in := e.inscrire(t, remoteA, "lea")
	routes := []struct {
		method, path string
		body         []byte
	}{
		{"GET", "/api/boxes/ws", nil},
		{"POST", "/api/boxes", nil},
		{"PUT", "/api/boxes/files/segments/0", rnd(10)},
		{"GET", "/api/boxes/files/segments/0", nil},
	}
	for _, r := range routes {
		var rep [2]string
		for i, avec := range []bool{false, true} {
			h := map[string]string{"Origin": origineEssai}
			if avec {
				h["X-Shh-Session"] = in.session
			}
			e.clk.Add(time.Minute)
			w := e.do(req{method: r.method, path: r.path, hdr: h, body: r.body, remote: remoteB})
			rep[i] = w.Result().Status + w.Body.String()
		}
		if rep[0] != rep[1] {
			t.Errorf("%s %s : %q sans session, %q avec", r.method, r.path, rep[0], rep[1])
		}
	}
	vus := 0
	for _, sf := range serverSources(t) {
		if f := filepath.Base(sf.path); f != "handlers_boites.go" && f != "handlers_boites_fichiers.go" {
			continue
		}
		vus++
		ast.Inspect(sf.f, func(n ast.Node) bool {
			switch x := n.(type) {
			case *ast.Ident:
				if strings.HasPrefix(strings.ToLower(x.Name), "session") {
					t.Errorf("%s : %s", sf.fset.Position(x.Pos()), x.Name)
				}
			case *ast.BasicLit:
				if strings.Contains(x.Value, "X-Shh-Session") {
					t.Errorf("%s : en-tête de session nommé", sf.fset.Position(x.Pos()))
				}
			}
			return true
		})
	}
	if vus != 2 {
		t.Fatal("handlers_boites.go ou handlers_boites_fichiers.go introuvable")
	}
}

// Bancs du WebSocket des boîtes : une requête et sa réponse par un vrai WebSocket (boucle
// locale), limiteurs compris ; horloge avancée d'une minute à chaque requête (seaux remis à neuf).

func BenchmarkCreerWS(bm *testing.B) {
	e, _, url := wsBoites(bm)
	c, _, err := dialBoites(bm, url, nil)
	if err != nil {
		bm.Fatal(err)
	}
	ms := make([][]byte, bm.N)
	for i := range ms {
		ms[i] = creerWS([16]byte{1}, rnd(32), rnd(16), rnd(32), rnd(32))
	}
	bm.ResetTimer()
	for i := range bm.N {
		e.clk.Add(time.Minute)
		if m := requeteWS(bm, c, ms[i]); m[0] != boites.EnrResultat {
			bm.Fatalf("%x", m)
		}
	}
}

func BenchmarkPointWS(bm *testing.B) {
	for _, lire := range []bool{false, true} {
		bm.Run(map[bool]string{false: "poser", true: "lire"}[lire], func(bm *testing.B) {
			e, b, url := wsBoites(bm)
			ecr := rnd(32)
			creerBoite(bm, b, ecr, rnd(32))
			c, _, err := dialBoites(bm, url, nil)
			if err != nil {
				bm.Fatal(err)
			}
			p := pointSHP1(1)
			if m := requeteWS(bm, c, poserPointWS([16]byte{}, ecr, p)); m[0] != boites.EnrResultat {
				bm.Fatalf("%x", m)
			}
			bm.ResetTimer()
			for i := range bm.N {
				e.clk.Add(time.Minute)
				m := lirePointWS([16]byte{1}, ecr)
				if !lire {
					binary.BigEndian.PutUint64(p[4:12], uint64(i+2))
					m = poserPointWS([16]byte{1}, ecr, p)
				}
				if r := requeteWS(bm, c, m); r[0] != boites.EnrResultat {
					bm.Fatalf("%x", r[:18])
				}
			}
		})
	}
}

// Un dépôt d'une trame et son accusé ; nouvelle boîte, hors du temps mesuré, avant que la
// précédente soit pleine.
func BenchmarkDeposerWS(bm *testing.B) {
	e, b, url := wsBoites(bm)
	ecr := rnd(32)
	creerBoite(bm, b, ecr, rnd(32))
	c, _, err := dialBoites(bm, url, nil)
	if err != nil {
		bm.Fatal(err)
	}
	tr := trameSHC4()
	bm.ResetTimer()
	for i := range bm.N {
		if i%(boites.MaxTrames-1) == boites.MaxTrames-2 {
			bm.StopTimer()
			ecr = rnd(32)
			creerBoite(bm, b, ecr, rnd(32))
			bm.StartTimer()
		}
		e.clk.Add(time.Minute)
		var id [16]byte
		binary.BigEndian.PutUint64(id[:], uint64(i))
		if m := requeteWS(bm, c, depotWS(id, ecr, tr)); m[0] != boites.EnrAccuse {
			bm.Fatalf("%x", m)
		}
	}
}
