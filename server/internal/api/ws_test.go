package api

import (
	"bufio"
	"bytes"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/limits"
)

func TestOrigineHote(t *testing.T) {
	for o, want := range map[string]string{
		"https://shhdrop.app": "shhdrop.app", "http://127.0.0.1:8080": "127.0.0.1:8080",
		"": "", "shhdrop.app": "", "ftp://x": "", "https://*.app": "", "https://a[b": "", "https://": "",
	} {
		if got := origineHote(o); got != want {
			t.Errorf("origineHote(%q) = %q, attendu %q", o, got, want)
		}
	}
}

// wsBanc : boîtes servies par un vrai serveur HTTP aux délais d'une seconde.
type wsBanc struct {
	envCompte
	b    *boites.Service
	addr string // hôte:port du serveur (requêtes brutes)
}

func nouveauWS(t *testing.T) *wsBanc {
	t.Helper()
	e, b := newEnvBoites(t)
	ts := httptest.NewUnstartedServer(e.h)
	ts.Config.ReadTimeout, ts.Config.WriteTimeout = time.Second, time.Second
	ts.Start()
	t.Cleanup(func() {
		b.FermerTout()
		attendre(t, 20*time.Second, func() bool { return e.srv.connexionsAnonymes.Len() == 0 })
		ts.Close()
	})
	return &wsBanc{e, b, ts.Listener.Addr().String()}
}

type rawResp struct {
	StatusCode int
	Header     http.Header
	Body, Raw  string
}

// brut envoie la requête HTTP req telle quelle (TCP) et lit la réponse entière.
func (b *wsBanc) brut(t *testing.T, req string) *rawResp {
	t.Helper()
	c, err := net.Dial("tcp", b.addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	c.SetDeadline(time.Now().Add(5 * time.Second))
	if _, err := io.WriteString(c, req); err != nil {
		t.Fatal(err)
	}
	var raw bytes.Buffer
	var hr *http.Request // HEAD : réponse sans corps
	if strings.HasPrefix(req, "HEAD ") {
		hr = &http.Request{Method: http.MethodHead}
	}
	resp, err := http.ReadResponse(bufio.NewReader(io.TeeReader(c, &raw)), hr)
	if err != nil {
		t.Fatal(err)
	}
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	return &rawResp{StatusCode: resp.StatusCode, Header: resp.Header, Body: string(body), Raw: raw.String()}
}

// Une requête refusée (bonne origine, corps annoncé) garde les délais HTTP. Corps envoyé
// au goutte-à-goutte : la connexion est coupée par ReadTimeout (1 s), pas tenue sans fin.
func TestRefusGardeLesDelais(t *testing.T) {
	b := nouveauWS(t)
	for nom, h := range map[string]string{
		"sans Upgrade": "",
		"avec Upgrade": "Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n" +
			"Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n",
	} {
		c, err := net.Dial("tcp", b.addr)
		if err != nil {
			t.Fatal(err)
		}
		t0 := time.Now()
		io.WriteString(c, "GET /api/boxes/ws HTTP/1.1\r\nHost: x\r\nOrigin: "+origineEssai+"\r\n"+h+
			"Content-Length: 100000\r\n\r\n")
		stop := make(chan struct{})
		go func() {
			for {
				select {
				case <-stop:
					return
				case <-time.After(100 * time.Millisecond):
					if _, err := c.Write([]byte{'x'}); err != nil {
						return
					}
				}
			}
		}()
		c.SetReadDeadline(time.Now().Add(5 * time.Second))
		_, err = io.Copy(io.Discard, c) // jusqu'à la coupure par le serveur
		d := time.Since(t0)
		close(stop)
		c.Close()
		if err != nil || d > 1500*time.Millisecond {
			t.Fatalf("%s : coupée après %v (%v), attendu moins de 1,5 s", nom, d, err)
		}
	}
	if n := b.srv.connexionsAnonymes.Len(); n != 0 {
		t.Fatalf("%d places prises", n)
	}
}

// Poignée de main invalide (bonne origine) : 400 bad_request fixe, avant toute place ; la
// réponse ne recopie rien de la requête.
func TestPoigneeInvalide(t *testing.T) {
	b := nouveauWS(t)
	const m = "MARQUEURclient"
	const ok = "Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n"
	const cle = "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n"
	debut := "GET /api/boxes/ws HTTP/1.1\r\nHost: x\r\nOrigin: " + origineEssai + "\r\nX-Autre: " + m + "\r\n"
	for nom, r := range map[string]string{
		"sans Upgrade":    debut + "\r\n",
		"Upgrade faux":    debut + "Upgrade: " + m + "\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n" + cle + "\r\n",
		"Connection faux": debut + "Upgrade: websocket\r\nConnection: " + m + "\r\nSec-WebSocket-Version: 13\r\n" + cle + "\r\n",
		"version fausse":  debut + "Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: " + m + "\r\n" + cle + "\r\n",
		"version absente": debut + "Upgrade: websocket\r\nConnection: Upgrade\r\n" + cle + "\r\n",
		"version 8":       debut + "Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 8\r\n" + cle + "\r\n",
		"version en double": debut + "Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n" +
			"Sec-WebSocket-Version: 13\r\n" + cle + "\r\n",
		"clé fausse":      debut + ok + "Sec-WebSocket-Key: " + m + "\r\n\r\n",
		"clé courte":      debut + ok + "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=\r\n\r\n",
		"clé 17 octets":   debut + ok + "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZSE=\r\n\r\n",
		"clé absente":     debut + ok + "\r\n",
		"clé en double":   debut + ok + cle + cle + "\r\n",
		"corps":           debut + ok + cle + "Content-Length: 3\r\n\r\nabc",
		"corps par blocs": debut + ok + cle + "Transfer-Encoding: chunked\r\n\r\n0\r\n\r\n",
		"HEAD":            strings.Replace(debut, "GET", "HEAD", 1) + ok + cle + "\r\n",
		"HTTP/1.0":        strings.Replace(debut, "HTTP/1.1", "HTTP/1.0", 1) + ok + cle + "\r\n",
	} {
		resp := b.brut(t, r)
		want := `{"error":"bad_request"}`
		if nom == "HEAD" {
			want = ""
		}
		if resp.StatusCode != 400 || resp.Body != want || resp.Header.Get("Upgrade") != "" {
			t.Errorf("%s : %d %q %v", nom, resp.StatusCode, resp.Body, resp.Header)
		}
		// RFC 6455 §4.2.2 : refus de version → Sec-WebSocket-Version des versions comprises
		// (constante) ; aucun autre refus ne l'annonce.
		v := resp.Header.Values("Sec-WebSocket-Version")
		if strings.HasPrefix(nom, "version") != (len(v) == 1 && v[0] == "13") || len(v) > 1 {
			t.Errorf("%s : Sec-WebSocket-Version %v", nom, v)
		}
		for _, x := range []string{m, "dGhl", "websocket", "Upgrade"} {
			if strings.Contains(resp.Raw, x) {
				t.Errorf("%s : la réponse recopie %q :\n%s", nom, x, resp.Raw)
			}
		}
	}
	if n := b.srv.connexionsAnonymes.Len(); n != 0 {
		t.Fatalf("%d places prises", n)
	}
}

// Poignées de main réelles (navigateurs, mandataires, clients des apps) : 101 et le bon
// Sec-WebSocket-Accept (RFC 6455 §1.3 : clé de l'exemple de la RFC).
func TestPoigneesReelles(t *testing.T) {
	b := nouveauWS(t)
	const accept = "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="
	const cle = "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n"
	const v13 = "Sec-WebSocket-Version: 13\r\n"
	debut := "GET /api/boxes/ws HTTP/1.1\r\nHost: x\r\nOrigin: " + origineEssai + "\r\n"
	for _, c := range []struct{ nom, entetes string }{
		{"Firefox", "Upgrade: websocket\r\nConnection: keep-alive, Upgrade\r\n" + v13 + cle +
			"Sec-WebSocket-Extensions: permessage-deflate\r\n"},
		{"casse", "Upgrade: WebSocket\r\nConnection: UPGRADE\r\n" + v13 + cle},
		{"deux lignes Connection", "Upgrade: websocket\r\nConnection: keep-alive\r\nConnection: Upgrade\r\n" + v13 + cle},
		{"Upgrade en liste", "Upgrade: h2c, websocket\r\nConnection: Upgrade\r\n" + v13 + cle},
		{"clé entourée d'espaces", "Upgrade: websocket\r\nConnection: Upgrade\r\n" + v13 +
			"Sec-WebSocket-Key:   dGhlIHNhbXBsZSBub25jZQ==  \r\n"},
		{"Content-Length: 0", "Upgrade: websocket\r\nConnection: Upgrade\r\n" + v13 + cle + "Content-Length: 0\r\n"},
		{"tabulations", "Upgrade:\th2c,\twebsocket\t\r\nConnection:\tkeep-alive,\tUpgrade\t\r\n" +
			"Sec-WebSocket-Version:\t13\r\nSec-WebSocket-Key:\tdGhlIHNhbXBsZSBub25jZQ==\t\r\n"},
		{"liste sans espaces", "Upgrade: h2c,websocket\r\nConnection: keep-alive,Upgrade\r\n" + v13 + cle},
	} {
		resp := b.brut(t, debut+c.entetes+"\r\n")
		if resp.StatusCode != http.StatusSwitchingProtocols || resp.Header.Get("Sec-WebSocket-Accept") != accept {
			t.Errorf("%s : %d %v", c.nom, resp.StatusCode, resp.Header)
		}
		if v := resp.Header.Values("Sec-WebSocket-Extensions"); len(v) != 0 {
			t.Errorf("%s : Sec-WebSocket-Extensions %v", c.nom, v)
		}
		// Connexion coupée par brut : la place est rendue avant le cas suivant.
		attendre(t, 5*time.Second, func() bool { return b.srv.connexionsAnonymes.Len() == 0 })
	}
}

// Les délais HTTP (ReadTimeout, WriteTimeout) posés avant la mise à niveau ne coupent pas le WebSocket.
func TestWSSurvitAuxDelaisHTTP(t *testing.T) {
	b := nouveauWS(t)
	ecr := rnd(32)
	creerBoite(t, b.b, ecr, rnd(32))
	c, _, err := dialBoites(t, "ws://"+b.addr+"/api/boxes/ws", nil)
	if err != nil {
		t.Fatal(err)
	}
	for i := range 8 {
		time.Sleep(300 * time.Millisecond)
		b.clk.Add(time.Second)
		if m := requeteWS(t, c, depotWS([16]byte{byte(i)}, ecr, trameSHC4())); m[0] != boites.EnrAccuse {
			t.Fatalf("%x", m)
		}
	}
}

// Une connexion gardée ouverte compte encore pour son adresse le lendemain, et les suivants.
func TestPlacesTenuesPasseMinuit(t *testing.T) {
	b := nouveauWS(t)
	b.srv.connexionsAnonymes = limits.NewSlots(10, 1, 1)
	url := "ws://" + b.addr + "/api/boxes/ws"
	c, _, err := dialBoites(t, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer c.CloseNow()
	for range 3 {
		b.clk.Add(24 * time.Hour)
		if _, resp, err := dialBoites(t, url, nil); err == nil || resp == nil || resp.StatusCode != 429 {
			t.Fatal("seconde connexion de la même adresse acceptée après minuit")
		}
	}
}

// Les places des WebSocket et l'état des boîtes ne gardent aucune adresse : seules des clés HMAC
// (limits.Limiter.KeyConnexion) servent aux places.
func TestAucuneIPDansLesBoites(t *testing.T) {
	b := nouveauWS(t)
	ecr, l := rnd(32), rnd(32)
	creerBoite(t, b.b, ecr, l)
	c, _, err := dialBoites(t, "ws://"+b.addr+"/api/boxes/ws", nil)
	if err != nil {
		t.Fatal(err)
	}
	if m := requeteWS(t, c, depotWS([16]byte{1}, ecr, trameSHC4())); m[0] != boites.EnrAccuse {
		t.Fatalf("%x", m)
	}
	ip := netip.MustParseAddr("127.0.0.1")
	if b.srv.connexionsAnonymes.Len() != 1 {
		t.Fatal("places")
	}
	k64, k48 := b.srv.lim.KeyConnexion(ip)
	if cles := clesSlots(b.srv.connexionsAnonymes); !reflect.DeepEqual(cles, map[string]bool{k64: true, k48: true}) {
		t.Fatalf("clés des places : %v", cles)
	}
	sansAdresse(t, "places", b.srv.connexionsAnonymes, ip)
	// État des boîtes : parcouru une fois la connexion finie (plus aucune goroutine ne l'écrit).
	b.b.FermerTout()
	c.CloseNow()
	attendre(t, 20*time.Second, func() bool { return b.srv.connexionsAnonymes.Len() == 0 })
	sansAdresse(t, "boîtes", b.b, ip)

	// Le parcours voit bien une adresse gardée (témoin).
	w := marcheur{vu: map[uintptr]bool{}}
	w.marcher(reflect.ValueOf(&struct {
		a netip.Addr
		s string
	}{ip, "x"}))
	if w.adresse == "" || len(w.octets) != 1 || string(w.octets[0]) != "x" {
		t.Fatalf("témoin : %+v", w)
	}
}

// sansAdresse : aucune adresse (type, ou octets de ip et de ::1) dans v.
func sansAdresse(t *testing.T, nom string, v any, ip netip.Addr) {
	t.Helper()
	w := marcheur{vu: map[uintptr]bool{}}
	w.marcher(reflect.ValueOf(v))
	if len(w.octets) == 0 {
		t.Fatalf("%s : parcours vide (%d)", nom, len(w.octets))
	}
	if w.adresse != "" {
		t.Fatalf("%s : adresse gardée (%s)", nom, w.adresse)
	}
	for _, s := range w.octets {
		for _, x := range [][]byte{[]byte(ip.String()), ip.AsSlice(), []byte("::1")} {
			if bytes.Contains(s, x) {
				t.Fatalf("%s : %q contient %q", nom, s, x)
			}
		}
	}
}

// marcheur parcourt une valeur (champs non exportés compris) et en rassemble les chaînes et
// octets ; il s'arrête au WebSocket lui-même (la socket connaît son pair, en mémoire seulement)
// et à la base de données.
type marcheur struct {
	vu      map[uintptr]bool
	octets  [][]byte
	adresse string
}

var typesAdresse = map[reflect.Type]bool{
	reflect.TypeFor[netip.Addr](): true, reflect.TypeFor[netip.AddrPort](): true, reflect.TypeFor[netip.Prefix](): true,
}

func (w *marcheur) marcher(v reflect.Value) {
	if !v.IsValid() {
		return
	}
	t := v.Type()
	if typesAdresse[t] {
		w.adresse = t.String()
		return
	}
	pkg := t.PkgPath()
	if t.Kind() == reflect.Pointer {
		pkg = t.Elem().PkgPath()
	}
	if strings.HasPrefix(pkg, "github.com/coder/websocket") || pkg == "database/sql" || pkg == "net" ||
		strings.HasPrefix(pkg, "sync") || pkg == "time" || pkg == "context" {
		return
	}
	switch v.Kind() {
	case reflect.Pointer, reflect.Map, reflect.Slice:
		if v.IsNil() {
			return
		}
		if v.Kind() != reflect.Slice {
			if p := v.Pointer(); w.vu[p] {
				return
			} else {
				w.vu[p] = true
			}
		}
	}
	switch v.Kind() {
	case reflect.Pointer, reflect.Interface:
		w.marcher(v.Elem())
	case reflect.Struct:
		for i := range v.NumField() {
			w.marcher(v.Field(i))
		}
	case reflect.Map:
		it := v.MapRange()
		for it.Next() {
			w.marcher(it.Key())
			w.marcher(it.Value())
		}
	case reflect.Slice, reflect.Array:
		if t.Elem().Kind() == reflect.Uint8 {
			b := make([]byte, v.Len())
			for i := range b {
				b[i] = byte(v.Index(i).Uint())
			}
			w.octets = append(w.octets, b)
			return
		}
		for i := range v.Len() {
			w.marcher(v.Index(i))
		}
	case reflect.String:
		w.octets = append(w.octets, []byte(v.String()))
	}
}

// clesSlots : clés des places prises (champs c64 et c48 de limits.Slots).
func clesSlots(s any) map[string]bool {
	out := map[string]bool{}
	v := reflect.ValueOf(s).Elem()
	for _, f := range []string{"c64", "c48"} {
		for _, k := range v.FieldByName(f).MapKeys() {
			out[k.String()] = true
		}
	}
	return out
}
