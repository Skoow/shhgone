package api

import (
	"bufio"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/share"
)

// prodServer : serveur net/http réglé comme en production (cmd/shhdrop newHTTPServer).
func prodServer(t *testing.T, h http.Handler) *httptest.Server {
	t.Helper()
	srv := httptest.NewUnstartedServer(h)
	srv.Config = &http.Server{Handler: h, ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 300 * time.Second,
		WriteTimeout: 300 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16 << 10,
		// Petit tampon d'émission : sans lui, le noyau absorbe un segment entier (tcp_wmem
		// jusqu'à 4 Mio) et un client qui ne lit pas libère sa place trop tôt (test instable).
		ConnState: func(c net.Conn, st http.ConnState) {
			if tc, ok := c.(*net.TCPConn); ok && st == http.StateNew {
				tc.SetWriteBuffer(4096)
			}
		}}
	srv.Start()
	t.Cleanup(srv.Close)
	return srv
}

// slowGET envoie un GET de segment et ne lit jamais la réponse (petite fenêtre TCP).
// clientIP passe par X-Shh-Client-IP, cru d'un pair en boucle locale.
func slowGET(t *testing.T, srv *httptest.Server, id string, n int, tok, clientIP string) net.Conn {
	t.Helper()
	cn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { cn.Close() })
	if tc, ok := cn.(*net.TCPConn); ok {
		tc.SetReadBuffer(4096)
	}
	_ = id // le jeton désigne le partage (spec §32)
	fmt.Fprintf(cn, "GET /api/shares/segments/%d HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer %s\r\nX-Shh-Client-IP: %s\r\n\r\n",
		n, tok, clientIP)
	return cn
}

// getSeg fait un GET complet (lu jusqu'au bout) et rend la réponse et son corps.
func getSeg(t *testing.T, srv *httptest.Server, id string, n int, tok, clientIP string) (*http.Response, []byte) {
	t.Helper()
	r, _ := http.NewRequest("GET", fmt.Sprintf("%s/api/shares/segments/%d", srv.URL, n), nil)
	r.Header.Set("Authorization", "Bearer "+tok)
	r.Header.Set("X-Shh-Client-IP", clientIP)
	resp, err := srv.Client().Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	return resp, b
}

// tokens crée des partages du palier donné (share.MaxOpens ouvertures chacun) et rend count jetons
// de téléchargement, chacun avec son propre budget de lecture.
func (e *env) tokens(t *testing.T, bucket, count int) (ids, toks []string) {
	t.Helper()
	for len(toks) < count {
		k := newKeys()
		c := e.create(t, remoteN(len(toks)), k, bucket, share.MaxOpens)
		e.upload(t, c, bucket)
		for i := 0; i < share.MaxOpens && len(toks) < count; i++ {
			dl, _ := e.unlock(t, c.ID, k)
			ids, toks = append(ids, c.ID), append(toks, dl)
		}
		e.clk.Add(time.Minute) // limite générale : 60 requêtes par minute
	}
	return ids, toks
}

// waitFor réessaie f jusqu'à ce qu'il rende vrai (5 s au plus).
func waitFor(t *testing.T, what string, f func() bool) {
	t.Helper()
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		if f() {
			return
		}
	}
	t.Fatal("délai dépassé :", what)
}

// 150 GET de segments de 4 Mio que le client ne lit pas. Avant : chaque requête
// gardait le segment entier en mémoire (+805 Mio mesurés pour 200).
// Servis en flux, ils ne tiennent que leurs tampons de copie.
func TestSlowReadersHeapBounded(t *testing.T) {
	if testing.Short() {
		t.Skip("lent")
	}
	const N = 150
	x := defaultTransfers()
	x.dl = limits.NewSlots(1000, 1000, 1000) // pas de borne : seule la mémoire est mesurée
	e := newEnvFull(t, false, nil, nil, x)
	ids, toks := e.tokens(t, 80, N/3) // 3 lectures du segment 0 par jeton (budget)
	srv := prodServer(t, e.h)
	runtime.GC()
	var before runtime.MemStats
	runtime.ReadMemStats(&before)
	for i := 0; i < N; i++ {
		slowGET(t, srv, ids[i/3], 0, toks[i/3], "2001:db8::1")
	}
	waitFor(t, "toutes les lectures en cours", func() bool { return x.dl.Len() == N })
	time.Sleep(2 * time.Second)
	runtime.GC()
	var after runtime.MemStats
	runtime.ReadMemStats(&after)
	grow := int64(after.HeapInuse) - int64(before.HeapInuse)
	t.Logf("%d GET non lus : tas en usage %+d Kio", N, grow>>10)
	if grow > 48<<20 {
		t.Fatalf("tas en usage +%d Mio pour %d GET non lus (borne : 48 Mio)", grow>>20, N)
	}
	// Témoin : les requêtes étaient bien en cours (un GET lu en entier passe toujours).
	if resp, b := getSeg(t, srv, ids[len(ids)-1], 1, toks[len(toks)-1], "2001:db8:5::1"); resp.StatusCode != 200 ||
		len(b) != share.SegmentSize(80, 1) {
		t.Fatal(resp.Status, len(b))
	}
}

// Transferts simultanés bornés par connexion (/64), par /48 et au total, avec
// 429 ou 503 et Retry-After ; les places reviennent quand les clients partent.
func TestSegmentConcurrencyCap(t *testing.T) {
	x := defaultTransfers()
	x.dl = limits.NewSlots(4, 2, 3)
	e := newEnvFull(t, false, nil, nil, x)
	ids, toks := e.tokens(t, 80, 10)
	srv := prodServer(t, e.h)
	const a1, a2, a3, b = "2001:db8:1:1::1", "2001:db8:1:2::1", "2001:db8:1:3::1", "2001:db8:2::1"
	refused := func(ip string, code int, e string) func() bool {
		return func() bool {
			// Segment hors palier : une place libre donne 400 sans rien lire, donc sans
			// entamer le budget de lecture du jeton (qui s'épuiserait pendant l'attente).
			resp, body := getSeg(t, srv, ids[9], 7, toks[9], ip)
			return resp.StatusCode == code && strings.Contains(string(body), `"error":"`+e+`"`) &&
				resp.Header.Get("Retry-After") == "5"
		}
	}
	// Une sonde rend sa place juste après sa réponse : un GET tenu lancé à cet instant peut
	// être refusé. On ne garde donc qu'un GET tenu qui a bien reçu 200 (sinon on recommence).
	hold := func(id, tok, ip string) net.Conn {
		t.Helper()
		for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
			cn := slowGET(t, srv, id, 0, tok, ip)
			cn.SetReadDeadline(time.Now().Add(2 * time.Second))
			line := make([]byte, 12)
			_, err := io.ReadFull(cn, line)
			cn.SetReadDeadline(time.Time{})
			if err == nil && string(line) == "HTTP/1.1 200" {
				return cn
			}
			cn.Close()
		}
		t.Fatal("GET tenu jamais accepté")
		return nil
	}
	var held []net.Conn
	held = append(held, hold(ids[0], toks[0], a1), hold(ids[1], toks[1], a1))
	waitFor(t, "3ᵉ transfert de la connexion refusé (429)", refused(a1, 429, "limit"))
	held = append(held, hold(ids[2], toks[2], a2))
	waitFor(t, "4ᵉ transfert du /48 refusé (429)", refused(a3, 429, "limit"))
	held = append(held, hold(ids[3], toks[3], b))
	waitFor(t, "5ᵉ transfert du serveur refusé (503)", refused("2001:db8:3::1", 503, "busy"))
	for _, cn := range held {
		cn.Close()
	}
	waitFor(t, "places rendues", func() bool {
		resp, body := getSeg(t, srv, ids[9], 1, toks[9], a1)
		return resp.StatusCode == 200 && len(body) == share.SegmentSize(80, 1)
	})
}

// Un client plus lent que le débit minimal est coupé à la fin de la première
// tranche (1 s ici, débit exigé inatteignable) et rend sa place, sans attendre le
// WriteTimeout de 300 s ; il ne reçoit jamais un segment complet.
//
// Déterministe : la tranche (1 s) ne part qu'une fois la place du client lent constatée.
// Avant, le test devait voir le refus 429 dans la seconde de l'échéance, ce qui échouait sur
// une machine chargée (« place prise par le client lent »).
func TestSlowReaderCutOff(t *testing.T) {
	x := defaultTransfers()
	x.dl = limits.NewSlots(1, 1, 1)
	x.window, x.minRate = time.Second, 1<<40
	// Le prochain départ d'échéance (celui du GET lent) attend release, place prise.
	var hold atomic.Bool
	armed, release := make(chan struct{}), make(chan struct{})
	x.now = func() time.Time {
		if hold.CompareAndSwap(true, false) {
			close(armed)
			<-release
		}
		return time.Now()
	}
	e := newEnvFull(t, false, nil, nil, x)
	ids, toks := e.tokens(t, 80, 2)
	srv := prodServer(t, e.h)
	var once sync.Once
	free := func() { once.Do(func() { close(release) }) }
	t.Cleanup(free) // avant srv.Close (ordre inverse) : jamais de gestionnaire bloqué
	hold.Store(true)
	cn := slowGET(t, srv, ids[0], 0, toks[0], "2001:db8::1")
	select {
	case <-armed:
	case <-time.After(30 * time.Second):
		t.Fatal("GET lent jamais servi")
	}
	if resp, _ := getSeg(t, srv, ids[1], 1, toks[1], "2001:db8::1"); resp.StatusCode != 429 {
		t.Fatal("place du client lent non prise :", resp.Status)
	}
	start := time.Now()
	free() // l'échéance de 1 s part maintenant
	for x.dl.Len() != 0 {
		if time.Since(start) > 60*time.Second {
			t.Fatal("place jamais rendue (le WriteTimeout est de 300 s)")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if d := time.Since(start); d < time.Second {
		t.Fatalf("coupé après %v, avant l'échéance de 1 s", d)
	}
	if resp, b := getSeg(t, srv, ids[1], 1, toks[1], "2001:db8::1"); resp.StatusCode != 200 || len(b) != share.SegmentSize(80, 1) {
		t.Fatal("place rendue mais GET refusé :", resp.Status, len(b))
	}
	// La place rendue prouve que le gestionnaire est sorti. Le noyau finit d'envoyer ce qu'il
	// avait déjà en file (hors du tas Go), mais le client ne reçoit jamais le segment entier.
	cn.SetReadDeadline(time.Now().Add(2 * time.Second))
	resp, err := http.ReadResponse(bufio.NewReader(cn), nil)
	if err != nil {
		t.Fatal(err)
	}
	k, _ := io.Copy(io.Discard, resp.Body)
	if k >= int64(share.SegmentSize(80, 0)) {
		t.Fatalf("segment reçu en entier (%d octets)", k)
	}
}

// Un jeton lit au plus share.ReadBudget octets. Une lecture complète et un
// nouvel essai de chaque segment passent ; relire au-delà donne 429 « budget ».
func TestDownloadBudget(t *testing.T) {
	e := newEnv(t, false, nil)
	k := newKeys()
	const bucket = 160 // 3 segments
	c := e.create(t, "", k, bucket, 2)
	segs := e.upload(t, c, bucket)
	dl, n := e.unlock(t, c.ID, k)
	seg := func(i int) string { return fmt.Sprintf("/api/shares/segments/%d", i) }
	var served int64
	for pass := 0; pass < 2; pass++ {
		for i := 0; i < n; i++ {
			w := e.do(req{method: "GET", path: seg(i), hdr: auth(dl)})
			expect(t, w, 200, "")
			if w.Body.String() != string(segs[i]) {
				t.Fatalf("segment %d altéré", i)
			}
			served += int64(w.Body.Len())
		}
	}
	var w *httptest.ResponseRecorder
	for i := 0; i < 10; i++ {
		if w = e.do(req{method: "GET", path: seg(1), hdr: auth(dl)}); w.Code != 200 {
			break
		}
		served += int64(w.Body.Len())
	}
	expect(t, w, 403, budgetBody)
	if w.Header().Get("Retry-After") != "" { // définitif : aucun délai (ROBUSTESSE-10)
		t.Fatalf("Retry-After = %q", w.Header().Get("Retry-After"))
	}
	if served > share.ReadBudget(bucket) {
		t.Fatalf("%d octets servis, budget %d", served, share.ReadBudget(bucket))
	}
	// Une nouvelle ouverture a son propre budget.
	dl2, _ := e.unlock(t, c.ID, k)
	expect(t, e.do(req{method: "GET", path: seg(1), hdr: auth(dl2)}), 200, "")
}

// slowPUT ouvre un PUT de segment qui annonce le plus grand segment et n'envoie que first.
func slowPUT(t *testing.T, srv *httptest.Server, tok, clientIP, first string) net.Conn {
	t.Helper()
	cn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { cn.Close() })
	fmt.Fprintf(cn, "PUT /api/shares/segments/1 HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer %s\r\nX-Shh-Client-IP: %s\r\nContent-Length: %d\r\n\r\n%s",
		tok, clientIP, maxSegmentLen, first)
	return cn
}

// putSeg envoie le segment n en entier (jeton d'envoi tok) et rend le code de réponse.
func putSeg(t *testing.T, srv *httptest.Server, tok string, n int, body []byte, clientIP string) int {
	t.Helper()
	r, _ := http.NewRequest("PUT", fmt.Sprintf("%s/api/shares/segments/%d", srv.URL, n), strings.NewReader(string(body)))
	r.Header.Set("Authorization", "Bearer "+tok)
	r.Header.Set("X-Shh-Client-IP", clientIP)
	resp, err := srv.Client().Do(r)
	if err != nil {
		t.Fatal(err)
	}
	io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	return resp.StatusCode
}

// Un transfert juste au débit minimal n'est jamais coupé, si long soit-il : chaque tranche servie
// repousse l'échéance ; juste en dessous, elle tombe.
func TestDebitMinimalTenu(t *testing.T) {
	const debit = 1000
	depart := time.Unix(1000, 0)
	for _, c := range []struct {
		nom     string
		parSec  int
		tranche int // tranche où l'échéance tombe (0 : jamais)
	}{{"au débit", debit, 0}, {"en dessous", debit - 1, 1}} {
		for sens, passer := range map[string]func(*pacer, int) error{
			"envoi": func(p *pacer, n int) error {
				_, err := io.ReadFull(paceReader{strings.NewReader(strings.Repeat("a", n)), p}, make([]byte, n))
				return err
			},
			"lecture": func(p *pacer, n int) error { _, err := paceWriter{io.Discard, p}.Write(make([]byte, n)); return err },
		} {
			t.Run(c.nom+", "+sens, func(t *testing.T) {
				now := depart
				var echeance time.Time
				p := newPacer(func(x time.Time) error { echeance = x; return nil },
					transfers{window: 10 * time.Second, minRate: debit, now: func() time.Time { return now }})
				if err := p.arm(); err != nil {
					t.Fatal(err)
				}
				tombe := 0
				for s := 1; s <= 30 && tombe == 0; s++ {
					now = now.Add(time.Second)
					if now.After(echeance) {
						tombe = (s - 1) / 10
						break
					}
					if err := passer(p, c.parSec); err != nil {
						t.Fatal(err)
					}
				}
				if tombe != c.tranche {
					t.Fatalf("échéance tombée à la tranche %d, attendu %d", tombe, c.tranche)
				}
			})
		}
	}
}

// 64 PUT lents (1 octet sur 4 Mio annoncés) depuis 8 adresses IPv4, 2 envois
// chacune, prenaient toutes les places d'envoi pendant 138 s (échéance absolue) ; un envoi
// honnête recevait 503. Avec le débit minimal mesuré par tranche, ils sont
// coupés dès la première tranche trop lente et rendent leur place.
func TestSlowPUTsCutByMinRate(t *testing.T) {
	x := defaultTransfers()
	x.window = time.Second
	e := newEnvFull(t, false, nil, nil, x)
	var toks []string
	for i := 0; i < 8; i++ {
		for j := 0; j < 2; j++ {
			c := e.create(t, fmt.Sprintf("198.51.100.%d:1000", 10+i), newKeys(), 80, 1)
			toks = append(toks, c.UploadToken)
		}
	}
	honest := e.create(t, "203.0.113.9:1000", newKeys(), 80, 1)
	srv := prodServer(t, e.h)
	for i := 0; i < 64; i++ {
		slowPUT(t, srv, toks[i/4], fmt.Sprintf("198.51.100.%d", i/8), "x")
	}
	waitFor(t, "places prises par les PUT lents", func() bool { return e.srv.xfer.ul.Len() >= 48 })
	waitFor(t, "PUT lents coupés", func() bool { return e.srv.xfer.ul.Len() == 0 })
	if code := putSeg(t, srv, honest.UploadToken, 1, make([]byte, share.SegmentSize(80, 1)), "203.0.113.9"); code != 204 {
		t.Fatal("envoi honnête refusé :", code)
	}
}

// Un PUT qui envoie sans cesse, mais moins que le débit minimal sur chaque tranche,
// est coupé (l'ancienne échéance absolue le laissait tenir 138 s).
func TestTricklePUTCut(t *testing.T) {
	x := defaultTransfers()
	x.window, x.minRate = 500*time.Millisecond, 64<<10
	e := newEnvFull(t, false, nil, nil, x)
	c := e.create(t, "", newKeys(), 80, 1)
	srv := prodServer(t, e.h)
	cn := slowPUT(t, srv, c.UploadToken, "198.51.100.1", "x")
	stop := make(chan struct{})
	defer close(stop)
	go func() {
		for {
			select {
			case <-stop:
				return
			case <-time.After(20 * time.Millisecond):
				if _, err := cn.Write([]byte("xxxxxxxxxx")); err != nil { // 500 o/s
					return
				}
			}
		}
	}()
	waitFor(t, "place prise", func() bool { return e.srv.xfer.ul.Len() == 1 })
	waitFor(t, "PUT au compte-gouttes coupé", func() bool { return e.srv.xfer.ul.Len() == 0 })
}

// 4 PUT simultanés au plus par envoi (jeton), quelle que soit l'adresse ; le
// suivant reçoit 429 sans prendre de place du serveur.
func TestPUTsPerUpload(t *testing.T) {
	e := newEnv(t, false, nil)
	c := e.create(t, "", newKeys(), 80, 1)
	srv := prodServer(t, e.h)
	for i := 0; i < ulPerUpload; i++ {
		slowPUT(t, srv, c.UploadToken, fmt.Sprintf("198.51.100.%d", i), "x")
	}
	waitFor(t, "places prises", func() bool { return e.srv.xfer.ul.Len() == ulPerUpload })
	if code := putSeg(t, srv, c.UploadToken, 0, make([]byte, share.SegmentSize(80, 0)), "198.51.100.200"); code != 429 {
		t.Fatal("5ᵉ PUT du même envoi :", code)
	}
	if n := e.srv.xfer.ul.Len(); n != ulPerUpload {
		t.Fatal("place du serveur prise par un PUT refusé :", n)
	}
	other := e.create(t, "198.51.100.77:1", newKeys(), 80, 1)
	if code := putSeg(t, srv, other.UploadToken, 1, make([]byte, share.SegmentSize(80, 1)), "198.51.100.77"); code != 204 {
		t.Fatal("autre envoi refusé :", code)
	}
}

// dlPerOpen GET simultanés au plus par ouverture (partage, n° d'ouverture).
func TestGETsPerOpen(t *testing.T) {
	e := newEnv(t, false, nil)
	ids, toks := e.tokens(t, 80, 2)
	srv := prodServer(t, e.h)
	for i := 0; i < dlPerOpen; i++ { // segment 1 (1 Mio) : les lectures tiennent dans le budget
		slowGET(t, srv, ids[0], 1, toks[0], fmt.Sprintf("198.51.100.%d", i))
	}
	waitFor(t, "places prises", func() bool { return e.srv.xfer.dl.Len() == dlPerOpen })
	if resp, _ := getSeg(t, srv, ids[0], 1, toks[0], "198.51.100.200"); resp.StatusCode != 429 {
		t.Fatal("GET de trop de la même ouverture :", resp.Status)
	}
	if resp, b := getSeg(t, srv, ids[1], 1, toks[1], "198.51.100.200"); resp.StatusCode != 200 || len(b) != share.SegmentSize(80, 1) {
		t.Fatal("autre ouverture refusée :", resp.Status)
	}
}

// Un lecteur qui lit sans cesse, mais moins que le débit minimal sur chaque
// tranche, est coupé (l'ancienne échéance absolue le laissait tenir 138 s par segment).
func TestTrickleGETCut(t *testing.T) {
	x := defaultTransfers()
	x.window, x.minRate = 500*time.Millisecond, 64<<10
	e := newEnvFull(t, false, nil, nil, x)
	ids, toks := e.tokens(t, 80, 1)
	srv := prodServer(t, e.h)
	cn := slowGET(t, srv, ids[0], 0, toks[0], "198.51.100.1")
	stop := make(chan struct{})
	defer close(stop)
	go func() {
		b := make([]byte, 10)
		for {
			select {
			case <-stop:
				return
			case <-time.After(20 * time.Millisecond):
				if _, err := cn.Read(b); err != nil {
					return
				}
			}
		}
	}()
	waitFor(t, "place prise", func() bool { return e.srv.xfer.dl.Len() == 1 })
	waitFor(t, "GET au compte-gouttes coupé", func() bool { return e.srv.xfer.dl.Len() == 0 })
}

// Débit minimal par défaut : 16 Kio/s mesurés par tranches de 30 s (480 Kio par tranche).
func TestTransferMinRate(t *testing.T) {
	x := defaultTransfers()
	if x.window != 30*time.Second || x.perWindow() != 480<<10 {
		t.Fatal(x.window, x.perWindow())
	}
	x.window, x.minRate = 10*time.Millisecond, 1
	if x.perWindow() != 1 {
		t.Fatal("tranche minimale d'un octet", x.perWindow())
	}
}
