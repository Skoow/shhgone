package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/config"
)

// Aides communes aux tests de la commande.

const origineTest = "https://shhdrop.app"

func alea(n int) []byte {
	b := make([]byte, n)
	rand.Read(b)
	return b
}

// adminSetup : dossier de données d'un serveur arrêté, avec sa base des comptes (rend sa clé).
func adminSetup(t *testing.T) config.Config {
	t.Helper()
	cfg := config.Config{DataDir: t.TempDir(), Now: time.Now, StorageMaxBytes: 1 << 40, Comptes: true,
		ComptesCleFile: cleCompteTest(t), ComptesMax: 10, ComptesJour: 500, Origin: origineTest}
	db, err := compte.OuvrirBase(filepath.Join(cfg.DataDir, "comptes.db"))
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	return cfg
}

func run(cfg config.Config, args ...string) (int, string, string) { return runIn(cfg, "", args...) }

func runIn(cfg config.Config, stdin string, args ...string) (int, string, string) {
	var o, e bytes.Buffer
	c := runAdmin(args, cfg, strings.NewReader(stdin), &o, &e)
	return c, o.String(), e.String()
}

// appel : requête vers le serveur en marche ; rend le code et le corps.
func appel(t *testing.T, addr, method, path string, body []byte) (int, []byte) {
	t.Helper()
	r, err := http.NewRequest(method, "http://"+addr+path, bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if body != nil {
		r.Header.Set("Content-Type", "application/json") // comme le site (corps JSON exigés ainsi)
	}
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, b
}

// serveur : serve avec cfg ; rend l'adresse, la sortie standard et l'arrêt (aussi fait à la fin du
// test).
func serveur(t *testing.T, cfg config.Config) (addr string, stdout *bytes.Buffer, stop func()) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	pr, pw := io.Pipe()
	errc := make(chan error, 1)
	go func() { errc <- serve(ctx, cfg, pw); pw.Close() }()
	stdout = &bytes.Buffer{}
	br := bufio.NewReader(pr)
	line, err := br.ReadString('\n')
	if err != nil {
		cancel()
		t.Fatalf("serve n'a pas démarré : %v", <-errc)
	}
	stdout.WriteString(line)
	copied := make(chan struct{})
	go func() { io.Copy(stdout, br); close(copied) }()
	stopped := false
	stop = func() {
		if stopped {
			return
		}
		stopped = true
		cancel()
		if err := <-errc; err != nil {
			t.Error("serve :", err)
		}
		<-copied
	}
	t.Cleanup(stop)
	return strings.TrimSuffix(strings.TrimPrefix(line, "SHH_LISTENING "), "\n"), stdout, stop
}

// capturerStderr : os.Stderr redirigé pendant le test ; la fonction rendue le restaure et rend
// ce qui y a été écrit.
func capturerStderr(t *testing.T) func() string {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	orig := os.Stderr
	os.Stderr = w
	var buf bytes.Buffer
	done := make(chan struct{})
	go func() { io.Copy(&buf, r); close(done) }()
	fini := false
	rendre := func() string {
		if !fini {
			fini = true
			os.Stderr = orig
			w.Close()
			<-done
		}
		return buf.String()
	}
	t.Cleanup(func() { rendre() })
	return rendre
}
