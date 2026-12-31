package adminui

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func bancRecue(chemin string, libre uint64) *banc {
	b := &banc{}
	b.h = New(Config{
		TokenHash: sha256.Sum256([]byte(jeton)),
		State:     func() (State, error) { return State{Stockage: Stockage{DisqueLibre: libre}}, nil },
		RecueFile: chemin,
	})
	return b
}

const enteteAge = "age-encryption.org/v1\n"

// Une sauvegarde chiffrée est gardée telle quelle, à une seule place, avec l'empreinte rendue à la page ;
// rien d'autre n'est écrit : ni sans jeton, ni un fichier qui n'est pas de nous, ni sans place.
func TestSauvegardeRecue(t *testing.T) {
	d := t.TempDir()
	f := filepath.Join(d, "recue.age")
	b := bancRecue(f, 100<<30)
	envoyer := func(b *banc, corps string, hdr ...[2]string) (int, string) {
		w := b.faire(req{method: "POST", path: "/api/restauration", corps: corps, hdr: hdr})
		return w.Code, w.Body.String()
	}
	bonne := enteteAge + strings.Repeat("x", 100000)
	for nom, c := range map[string]struct {
		b     *banc
		corps string
		hdr   [][2]string
		code  int
	}{
		"sans jeton":     {b, bonne, nil, 404},
		"jeton faux":     {b, bonne, [][2]string{{"Authorization", "Bearer " + jeton + "x"}}, 404},
		"non configurée": {bancRecue("", 100<<30), bonne, [][2]string{bon()}, 404},
		"pas chiffrée":   {b, "SQLite format 3\x00" + bonne, [][2]string{bon()}, 400},
		"trop courte":    {b, "age", [][2]string{bon()}, 400},
		"vide":           {b, "", [][2]string{bon()}, 400},
		"disque plein":   {bancRecue(f, 1<<30), bonne, [][2]string{bon()}, http.StatusInsufficientStorage},
	} {
		if code, corps := envoyer(c.b, c.corps, c.hdr...); code != c.code {
			t.Errorf("%s : %d %s", nom, code, corps)
		}
		if l := contenuDossier(t, d); len(l) != 0 {
			t.Fatalf("%s : %v écrit", nom, l)
		}
	}
	for _, x := range []string{bonne, enteteAge + "autre"} {
		s := sha256.Sum256([]byte(x))
		if code, corps := envoyer(b, x, bon()); code != 200 || !strings.Contains(corps, hex.EncodeToString(s[:])) {
			t.Fatal(code, corps)
		}
		if g, _ := os.ReadFile(f); string(g) != x || len(contenuDossier(t, d)) != 1 {
			t.Fatal("copie gardée différente, ou en plusieurs fichiers :", contenuDossier(t, d))
		}
	}
	if i, _ := os.Stat(f); i.Mode().Perm() != 0o600 {
		t.Fatal(i.Mode())
	}
	e := b.faire(req{method: "GET", path: "/api/entretien", hdr: [][2]string{bon()}})
	if !strings.Contains(e.Body.String(), `"recue":{"possible":true,"octets":27,"date":`) {
		t.Fatal(e.Body.String())
	}
}

// Trop grande ou de taille non annoncée : refusée avant toute lecture. Coupée en route : la copie d'avant reste.
func TestSauvegardeRecueBornee(t *testing.T) {
	d := t.TempDir()
	f := filepath.Join(d, "recue.age")
	b := bancRecue(f, 1<<50)
	if err := os.WriteFile(f, []byte("avant"), 0o600); err != nil {
		t.Fatal(err)
	}
	for nom, c := range map[string]struct {
		taille int64
		corps  io.Reader
		code   int
	}{
		"trop grande": {RecueMax + 1, bytes.NewReader(nil), http.StatusRequestEntityTooLarge},
		"sans taille": {-1, strings.NewReader(enteteAge + "x"), http.StatusBadRequest},
		"coupée":      {1000, strings.NewReader(enteteAge + "x"), http.StatusBadRequest},
		"plus longue": {int64(len(enteteAge)) + 2, strings.NewReader(enteteAge + "xyz"), http.StatusBadRequest},
	} {
		if code := envoiBrut(b, c.corps, c.taille); code != c.code {
			t.Errorf("%s : %d", nom, code)
		}
		if g, _ := os.ReadFile(f); string(g) != "avant" || len(contenuDossier(t, d)) != 1 {
			t.Fatalf("%s : copie d'avant perdue ou reste laissé : %q %v", nom, g, contenuDossier(t, d))
		}
	}
}

// Un seul envoi à la fois.
func TestSauvegardeRecueUneSeule(t *testing.T) {
	b := bancRecue(filepath.Join(t.TempDir(), "recue.age"), 1<<50)
	r, w := io.Pipe()
	fini := make(chan int)
	go func() { fini <- envoiBrut(b, r, int64(len(enteteAge))+1) }()
	io.WriteString(w, enteteAge)
	if code := envoiBrut(b, strings.NewReader(enteteAge+"y"), int64(len(enteteAge))+1); code != http.StatusConflict {
		t.Error("second envoi en même temps :", code)
	}
	io.WriteString(w, "x")
	w.Close()
	if code := <-fini; code != 200 {
		t.Error(code)
	}
}

// Effacée au bout d'un jour, jamais avant.
func TestSauvegardeRecueEffacee(t *testing.T) {
	f := filepath.Join(t.TempDir(), "recue.age")
	if err := EffacerRecue(f, time.Now()); err != nil {
		t.Fatal("absente :", err)
	}
	os.WriteFile(f, []byte(enteteAge), 0o600)
	for _, c := range []struct {
		apres time.Duration
		reste bool
	}{{23 * time.Hour, true}, {25 * time.Hour, false}} {
		if err := EffacerRecue(f, time.Now().Add(c.apres)); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(f); (err == nil) != c.reste {
			t.Fatal(c.apres, err)
		}
	}
}

func BenchmarkSauvegardeRecue(b *testing.B) {
	d := bancRecue(filepath.Join(b.TempDir(), "recue.age"), 1<<50)
	corps := []byte(enteteAge + strings.Repeat("x", 8<<20))
	b.SetBytes(int64(len(corps)))
	for b.Loop() {
		if code := envoiBrut(d, bytes.NewReader(corps), int64(len(corps))); code != 200 {
			b.Fatal(code)
		}
	}
}

func envoiBrut(b *banc, corps io.Reader, taille int64) int {
	r := httptest.NewRequest("POST", "/api/restauration", corps)
	r.ContentLength = taille
	r.RemoteAddr, r.Host = "127.0.0.1:40000", "localhost:9191"
	r.Header.Set("Authorization", "Bearer "+jeton)
	w := httptest.NewRecorder()
	b.h.ServeHTTP(w, r)
	return w.Code
}

// Un envoi plus long que les délais courts de la page passe tant qu'il avance.
func TestSauvegardeRecueLente(t *testing.T) {
	b := bancRecue(filepath.Join(t.TempDir(), "recue.age"), 1<<50)
	s := Server(b.h)
	s.ReadTimeout, s.WriteTimeout = 150*time.Millisecond, 150*time.Millisecond
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go s.Serve(l)
	defer s.Close()
	r, w := io.Pipe()
	go func() {
		io.WriteString(w, enteteAge)
		for range 5 {
			time.Sleep(80 * time.Millisecond)
			io.WriteString(w, "x")
		}
		w.Close()
	}()
	q, _ := http.NewRequest("POST", "http://"+l.Addr().String()+"/api/restauration", r)
	q.ContentLength = int64(len(enteteAge)) + 5
	q.Header.Set("Authorization", "Bearer "+jeton)
	rep, err := http.DefaultClient.Do(q)
	if err != nil {
		t.Fatal(err)
	}
	rep.Body.Close()
	if rep.StatusCode != 200 {
		t.Fatal(rep.StatusCode)
	}
}
