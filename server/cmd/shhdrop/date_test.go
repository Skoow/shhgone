package main

import (
	"bufio"
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

// Les apps se fient à l'en-tête Date (D42-218) : présent une seule fois et juste sur toute réponse, refus et
// ouverture du WebSocket compris ; sous /api, jamais gardée en cache (une vieille réponse redonnerait une
// vieille heure).
func TestDateDeToutesLesReponses(t *testing.T) {
	cfg := adminSetup(t)
	cfg.Listen, cfg.StorageMaxBytes, cfg.Origin = "127.0.0.1:0", 1<<30, "https://shhgone.test"
	ctx, cancel := context.WithCancel(context.Background())
	pr, pw := io.Pipe()
	errc := make(chan error, 1)
	go func() { errc <- serve(ctx, cfg, pw); pw.Close() }()
	sc := bufio.NewScanner(pr)
	sc.Scan()
	base := "http://" + strings.TrimPrefix(sc.Text(), "SHH_LISTENING ")
	go io.Copy(io.Discard, pr)
	defer func() { cancel(); <-errc }()

	ws := http.Header{"Connection": {"Upgrade"}, "Upgrade": {"websocket"}, "Sec-Websocket-Version": {"13"},
		"Sec-Websocket-Key": {"AAAAAAAAAAAAAAAAAAAAAA=="}}
	etranger := ws.Clone()
	etranger.Set("Origin", "https://ailleurs.test")
	for _, c := range []struct {
		methode, chemin string
		h               http.Header
		code            int
	}{
		{"GET", "/", nil, 200},
		{"GET", "/healthz", nil, 200},
		{"GET", "/api/status", nil, 200},
		{"GET", "/api/directory/key", nil, 200},
		{"GET", "/api/inconnue", nil, 404},
		{"DELETE", "/api/status", nil, 404},
		{"GET", "/api/account", nil, 401},
		{"POST", "/api/directory/search", nil, 400},
		{"PUT", "/api/boxes/files/segments/0", nil, 400},
		{"GET", "/api/boxes/ws", nil, 400},
		{"GET", "/api/boxes/ws", etranger, 403},
		{"GET", "/api/boxes/ws", ws, 101},
	} {
		r, err := http.NewRequest(c.methode, base+c.chemin, nil)
		if err != nil {
			t.Fatal(err)
		}
		if c.h != nil {
			r.Header = c.h
		}
		res, err := http.DefaultTransport.RoundTrip(r)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		d := res.Header.Values("Date")
		if len(d) != 1 {
			t.Errorf("%s %s %d : %d en-têtes Date", c.methode, c.chemin, res.StatusCode, len(d))
			continue
		}
		if q, err := http.ParseTime(d[0]); err != nil || time.Since(q).Abs() > 2*time.Second {
			t.Errorf("%s %s : Date %q", c.methode, c.chemin, d[0])
		}
		if res.StatusCode != c.code {
			t.Errorf("%s %s : %d au lieu de %d", c.methode, c.chemin, res.StatusCode, c.code)
		}
		if cc := res.Header.Get("Cache-Control"); strings.HasPrefix(c.chemin, "/api/") && cc != "no-store" {
			t.Errorf("%s %s %d : Cache-Control %q", c.methode, c.chemin, res.StatusCode, cc)
		}
	}
}
