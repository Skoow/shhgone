package api

// Un corps JSON envoyé au goutte-à-goutte n'avait pas de débit minimal et tenait sa connexion 300 s
// (ReadTimeout) : 50 POST /api/shares/unlock à 0,5 octet/s restaient ouverts après 20 s.

import (
	"bufio"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestCorpsJSONGoutteAGoutteCoupe(t *testing.T) {
	old := jsonReadTimeout
	jsonReadTimeout = time.Second
	t.Cleanup(func() { jsonReadTimeout = old })
	e := newEnv(t, false, nil)
	srv := prodServer(t, e.h)
	const n = 20
	var conns []net.Conn
	for range n {
		cn, err := net.Dial("tcp", srv.Listener.Addr().String())
		if err != nil {
			t.Fatal(err)
		}
		defer cn.Close()
		fmt.Fprintf(cn, "POST /api/shares/unlock HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 4000\r\nX-Shh-Access: %s\r\n\r\n{", enc.EncodeToString(rnd(32)))
		conns = append(conns, cn)
	}
	// Goutte-à-goutte : un octet toutes les 200 ms, bien en dessous de tout débit utile.
	stop := make(chan struct{})
	defer close(stop)
	go func() {
		for {
			select {
			case <-stop:
				return
			case <-time.After(200 * time.Millisecond):
				for _, cn := range conns {
					cn.Write([]byte(" "))
				}
			}
		}
	}()
	var wg sync.WaitGroup
	errs := make(chan string, n)
	for i, cn := range conns {
		wg.Go(func() {
			cn.SetReadDeadline(time.Now().Add(5 * time.Second))
			line, err := bufio.NewReader(cn).ReadString('\n')
			if err != nil || !strings.HasPrefix(line, "HTTP/1.1 400") {
				errs <- fmt.Sprintf("connexion %d : %q %v (attendu 400 au bout d'environ 1 s)", i, line, err)
			}
		})
	}
	wg.Wait()
	close(errs)
	for e := range errs {
		t.Error(e)
	}
}

// Revue finale : l'échéance de lecture d'un corps suit son plafond (jsonReadTimeout, plus le
// plafond au débit minimal de 16 Kio/s) : 1 Mio d'inscription ne passait pas en 10 s sur un lien
// à moins de 105 Kio/s ; les petits corps gardent ≈ 10 s.
func TestEcheanceLectureSelonLePlafond(t *testing.T) {
	for _, c := range []struct {
		max  int64
		want time.Duration
	}{
		{maxJSON, 10*time.Second + 250*time.Millisecond},
		{maxCoffreJSON, 34 * time.Second},
		{maxInscriptionJSON, 74 * time.Second},
	} {
		if got := echeanceLecture(c.max); got != c.want {
			t.Errorf("plafond %d : %v, attendu %v", c.max, got, c.want)
		}
	}
}

// Un corps JSON envoyé normalement passe toujours, même en deux morceaux espacés de moins
// que l'échéance.
func TestCorpsJSONEnDeuxMorceaux(t *testing.T) {
	old := jsonReadTimeout
	jsonReadTimeout = 2 * time.Second
	t.Cleanup(func() { jsonReadTimeout = old })
	e := newEnv(t, false, nil)
	srv := prodServer(t, e.h)
	cn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer cn.Close()
	body := `{"proof":"` + enc.EncodeToString(rnd(32)) + `"}`
	fmt.Fprintf(cn, "POST /api/shares/unlock HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: %d\r\nX-Shh-Access: %s\r\n\r\n%s",
		len(body), enc.EncodeToString(rnd(32)), body[:5])
	time.Sleep(500 * time.Millisecond)
	cn.Write([]byte(body[5:]))
	cn.SetReadDeadline(time.Now().Add(5 * time.Second))
	line, err := bufio.NewReader(cn).ReadString('\n')
	// Partage inconnu : 404 uniforme (le corps a été lu en entier, puis jugé).
	if err != nil || !strings.HasPrefix(line, "HTTP/1.1 404") {
		t.Fatalf("réponse %q %v", line, err)
	}
}

// Audit du 16 décembre (M1) : un corps au goutte-à-goutte sur une route qui ne lit pas de JSON
// tenait la connexion jusqu'à ReadTimeout (300 s) ; il est coupé à jsonReadTimeout, sur les pages
// du site et /healthz aussi.
func TestCorpsLentSansJSONCoupe(t *testing.T) {
	old := jsonReadTimeout
	jsonReadTimeout = time.Second
	t.Cleanup(func() { jsonReadTimeout = old })
	e := newEnv(t, false, nil)
	srv := prodServer(t, e.h)
	for _, c := range [][2]string{{"/api/manage/resume", "400"}, {"/", ""}, {"/healthz", ""}} {
		cn, err := net.Dial("tcp", srv.Listener.Addr().String())
		if err != nil {
			t.Fatal(err)
		}
		defer cn.Close()
		fmt.Fprintf(cn, "POST %s HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\nX-Shh-Manage: %s\r\n\r\n{", c[0], enc.EncodeToString(rnd(32)))
		fermeeAvant(t, cn, "HTTP/1.1 "+c[1], 3*time.Second)
	}
}

// Relecture de la tâche 7 (I1) : une requête sans corps n'a pas d'échéance de lecture. Sinon,
// un gestionnaire plus long que l'échéance voit son contexte annulé par la lecture de fond de
// net/http, et avec lui la connexion partagée derrière Caddy (requêtes suivantes annulées).
func TestPostSansCorpsLentGardeSonContexte(t *testing.T) {
	old := jsonReadTimeout
	jsonReadTimeout = 200 * time.Millisecond
	t.Cleanup(func() { jsonReadTimeout = old })
	srv := prodServer(t, bornerCorps(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/lent" {
			time.Sleep(3 * jsonReadTimeout)
		}
		fmt.Fprint(w, r.Context().Err())
	})))
	c := &http.Client{Transport: &http.Transport{MaxConnsPerHost: 1}}
	for _, p := range []string{"/api/lent", "/api/rapide"} {
		resp, err := c.Post(srv.URL+p, "", nil)
		if err != nil {
			t.Fatal(p, err)
		}
		b, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if string(b) != "<nil>" {
			t.Fatalf("%s : contexte %s", p, b)
		}
	}
}

// Un GET ou un HEAD qui annonce un corps : 400 et connexion fermée aussitôt, sans attendre le corps.
func TestGetAvecCorpsRefuse(t *testing.T) {
	e := newEnv(t, false, nil)
	srv := prodServer(t, e.h)
	for _, entete := range []string{"Content-Length: 5", "Transfer-Encoding: chunked"} {
		for _, m := range []string{"GET /api/status", "HEAD /api/status", "GET /", "GET /healthz"} {
			cn, err := net.Dial("tcp", srv.Listener.Addr().String())
			if err != nil {
				t.Fatal(err)
			}
			defer cn.Close()
			fmt.Fprintf(cn, "%s HTTP/1.1\r\nHost: x\r\n%s\r\n\r\n", m, entete)
			fermeeAvant(t, cn, "HTTP/1.1 400", time.Second)
		}
	}
}

// fermeeAvant : la réponse commence par debut, puis la connexion est fermée avant d.
func fermeeAvant(t *testing.T, cn net.Conn, debut string, d time.Duration) {
	t.Helper()
	cn.SetReadDeadline(time.Now().Add(d))
	r := bufio.NewReader(cn)
	if line, err := r.ReadString('\n'); err != nil || !strings.HasPrefix(line, debut) {
		t.Fatalf("réponse %q %v", line, err)
	}
	if _, err := io.Copy(io.Discard, r); err != nil {
		t.Fatal("connexion encore ouverte :", err)
	}
}
