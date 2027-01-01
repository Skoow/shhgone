package adminui

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/historique"
)

// La page renvoie l'empreinte de ce qu'elle a : seules les parties changées reviennent, et rien du tout
// quand rien n'a bougé. Sans empreinte, fausse ou d'un autre démarrage : tout.
func TestSeulementCeQuiChange(t *testing.T) {
	b := nouveauBanc()
	var st State
	b.etat = func() (State, error) { return st, nil }
	lire := func(methode, suite string) (string, []string) {
		t.Helper()
		w := b.faire(req{method: methode, path: "/api/state", corps: suite, hdr: [][2]string{bon()}})
		var m map[string]json.RawMessage
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &m) != nil {
			t.Fatal(w.Code, w.Body.String())
		}
		var s string
		json.Unmarshal(m["suite"], &s)
		delete(m, "suite")
		noms := []string{}
		for n := range m {
			noms = append(noms, n)
		}
		slices.Sort(noms)
		return s, noms
	}
	vu, tout := lire("POST", "")
	if len(tout) != 10 || vu == "" {
		t.Fatalf("première lecture : %q, %v", vu, tout)
	}
	if w := b.faire(req{method: "POST", path: "/api/state", corps: vu, hdr: [][2]string{bon()}}); w.Body.String() != "{}" {
		t.Fatalf("rien de changé : %s", w.Body.String())
	}
	st.Sante.Pauses = []string{"comptes"}
	vu2, noms := lire("POST", vu)
	if !slices.Equal(noms, []string{"sante"}) || vu2 == vu {
		t.Fatalf("un gel : %v", noms)
	}
	st.Historique = &historique.Resume{Jour: 1}
	st.Machine.Memoire.Utilise = 5
	vu3, noms := lire("POST", vu2)
	if !slices.Equal(noms, []string{"historique", "machine"}) {
		t.Fatalf("deux parties : %v", noms)
	}
	st.Historique = nil // disparue : dite aussi
	if _, noms = lire("POST", vu3); !slices.Equal(noms, []string{"historique"}) {
		t.Fatalf("historique perdu : %v", noms)
	}
	for _, s := range []string{"x", strings.Repeat("0", len(vu)), strings.Repeat("é", 5000)} {
		if _, noms := lire("POST", s); len(noms) != 10 {
			t.Errorf("%.10q : %v", s, noms)
		}
	}
	if _, noms := lire("GET", ""); len(noms) != 10 {
		t.Errorf("GET : %v", noms)
	}
}

// L'état d'entretien passe par la même règle.
func TestEntretienSeulementCeQuiChange(t *testing.T) {
	b := nouveauBanc()
	lire := func(corps string) (string, map[string]json.RawMessage) {
		w := b.faire(req{method: "POST", path: "/api/entretien", corps: corps, hdr: [][2]string{bon()}})
		var m map[string]json.RawMessage
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &m) != nil {
			t.Fatal(w.Code, w.Body.String())
		}
		var s string
		json.Unmarshal(m["suite"], &s)
		return s, m
	}
	vu, m := lire("")
	if m["sauvegarde"] == nil || m["dependances"] == nil {
		t.Fatal(m)
	}
	if _, m := lire(vu); len(m) != 0 {
		t.Fatal(m)
	}
}

func BenchmarkEtat(b *testing.B) {
	ba := nouveauBanc()
	for b.Loop() {
		ba.faire(req{method: "POST", path: "/api/state", hdr: [][2]string{bon()}})
	}
}
