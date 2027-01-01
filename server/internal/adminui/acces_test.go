package adminui

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestLienUneSeuleFois(t *testing.T) {
	a, now := &Acces{Dir: t.TempDir()}, time.Unix(1_800_000_000, 0)
	lien := func(jours int) string {
		t.Helper()
		l, err := a.Lien(jours, now)
		if err != nil {
			t.Fatal(err)
		}
		return l
	}
	refuse := func(nom, l string, quand time.Time) {
		t.Helper()
		if _, _, ok := a.entrer(l, quand); ok {
			t.Error(nom)
		}
	}
	refuse("aucun lien", "", now)
	vieux := lien(7)
	refuse("remplacé", func() string { lien(7); return vieux }(), now)
	refuse("échu", lien(7), now.Add(dureeLien))
	refuse("vide", "", now)

	// Dix essais en même temps : un seul passe.
	l := lien(15)
	var wg sync.WaitGroup
	var mu sync.Mutex
	var passes []string
	for range 10 {
		wg.Go(func() {
			if s, fin, ok := a.entrer(l, now); ok {
				mu.Lock()
				defer mu.Unlock()
				passes = append(passes, s)
				if fin != now.AddDate(0, 0, 15).Unix() {
					t.Error("fin", fin)
				}
			}
		})
	}
	wg.Wait()
	if len(passes) != 1 {
		t.Fatal(len(passes))
	}
	s := passes[0]
	if !a.vaut(s, now.AddDate(0, 0, 15).Add(-time.Second)) || a.vaut(s, now.AddDate(0, 0, 15)) || a.vaut(l, now) || a.vaut("", now) {
		t.Error("durée de la session")
	}
	// Ni le lien ni la session ne sont sur le disque, et le serveur seul lit ce qui y est.
	l = lien(7)
	for _, nom := range []string{fichierLien, fichierSessions} {
		chemin := filepath.Join(a.Dir, nom)
		b, err := os.ReadFile(chemin)
		if err != nil || strings.Contains(string(b), s) || strings.Contains(string(b), l) {
			t.Error(nom, err)
		}
		if i, err := os.Stat(chemin); err != nil || i.Mode().Perm() != 0o600 {
			t.Error(nom, i.Mode(), err)
		}
	}
	if err := a.Couper(); err != nil || a.vaut(s, now) {
		t.Error("coupée", err)
	}
	refuse("lien coupé", l, now)
	if err := a.Couper(); err != nil {
		t.Error("rien à couper", err)
	}
}

func TestSessionsBornees(t *testing.T) {
	a, now := &Acces{Dir: t.TempDir()}, time.Unix(1_800_000_000, 0)
	var l []string
	for range sessionsMax + 1 {
		lien, _ := a.Lien(7, now)
		s, _, ok := a.entrer(lien, now)
		if !ok {
			t.Fatal("refusé")
		}
		l = append(l, s)
	}
	if a.vaut(l[0], now) || !a.vaut(l[1], now) || !a.vaut(l[sessionsMax], now) {
		t.Error("la plus ancienne seule est fermée")
	}
	if err := a.fermer(l[2], now); err != nil || a.vaut(l[2], now) || !a.vaut(l[3], now) {
		t.Error("fermer", err)
	}
	// Fichier abîmé : personne n'entre.
	os.WriteFile(filepath.Join(a.Dir, fichierSessions), []byte("\n 12\n"+strings.Repeat("a", 64)+"\n"), 0o600)
	if a.vaut(l[3], now) || a.vaut("", now) {
		t.Error("abîmé")
	}
}

// Par les routes : le lien ne vaut qu'à l'échange, la session partout ailleurs.
func TestEntrerParLien(t *testing.T) {
	b, a := nouveauBanc(), &Acces{Dir: t.TempDir()}
	b.h = New(Config{Acces: a, State: func() (State, error) { return State{}, nil }})
	avec := func(s string) [][2]string { return [][2]string{{"Authorization", "Bearer " + s}} }
	lien, err := a.Lien(30, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	for nom, q := range map[string]req{
		"lien pris pour une session": {method: "GET", path: "/api/state", hdr: avec(lien)},
		"sans lien":                  {method: "POST", path: "/api/session"},
		"lien en paramètre":          {method: "POST", path: "/api/session?lien=" + lien},
		"autre méthode":              {method: "GET", path: "/api/session", hdr: avec(lien)},
	} {
		if r := b.faire(q); r.Code != http.StatusNotFound {
			t.Error(nom, r.Code)
		}
	}
	r := b.faire(req{method: "POST", path: "/api/session", hdr: avec(lien)})
	var s struct {
		Session string `json:"session"`
		Fin     int64  `json:"fin"`
	}
	if err := json.Unmarshal(r.Body.Bytes(), &s); err != nil || r.Code != 200 || len(s.Session) != 43 || s.Fin < time.Now().AddDate(0, 0, 29).Unix() {
		t.Fatal(r.Code, r.Body, err)
	}
	if r := b.faire(req{method: "POST", path: "/api/session", hdr: avec(lien)}); r.Code != http.StatusNotFound {
		t.Error("deux fois", r.Code)
	}
	if r := b.faire(req{method: "GET", path: "/api/state", hdr: avec(s.Session)}); r.Code != 200 {
		t.Error("session", r.Code)
	}
	if r := b.faire(req{method: "POST", path: "/api/session/fin", hdr: avec(s.Session)}); r.Code != 200 {
		t.Error("fermer", r.Code)
	}
	if r := b.faire(req{method: "GET", path: "/api/state", hdr: avec(s.Session)}); r.Code != http.StatusNotFound {
		t.Error("fermée", r.Code)
	}
}
