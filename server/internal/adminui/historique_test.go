package adminui

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/historique"
)

// GET /api/history (D42-57) : refusé comme une route inconnue sans historique ; sinon que des
// entiers (jours en secondes Unix et totaux), aucune chaîne, et le même refus uniforme sans
// jeton ou avec un paramètre d'URL.
func TestHistoriqueRoute(t *testing.T) {
	b := nouveauBanc()
	ref := b.faire(req{method: "GET", path: "/api/nimporte", hdr: [][2]string{bon()}})
	if w := b.faire(req{method: "GET", path: "/api/history", hdr: [][2]string{bon()}}); w.Code != ref.Code || w.Body.String() != ref.Body.String() {
		t.Fatalf("sans historique : %d %s", w.Code, w.Body.String())
	}

	var echec error
	h := New(Config{TokenHash: sha256.Sum256([]byte(jeton)), State: func() (State, error) { return State{}, nil },
		Historique: func() (Historique, error) {
			if echec != nil {
				return Historique{}, echec
			}
			return Historique{Jours: []historique.Jour{{Jour: 1_796_169_600, Compteurs: historique.Compteurs{Inscriptions: 3}},
				{Jour: 1_796_256_000}}, Mois: []historique.Mois{{Mois: 1_796_083_200, Actifs: -1}}}, nil
		}})
	b2 := &banc{h: h}
	w := b2.faire(req{method: "GET", path: "/api/history", hdr: [][2]string{bon()}})
	if w.Code != 200 {
		t.Fatalf("historique : %d", w.Code)
	}
	var v any
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatal(err)
	}
	if c := chainesDe(v); len(c) != 0 {
		t.Fatalf("chaînes : %q", c)
	}
	var r Historique
	json.Unmarshal(w.Body.Bytes(), &r)
	if len(r.Jours) != 2 || len(r.Mois) != 1 || r.Mois[0].Actifs != -1 || r.Jours[0].Inscriptions != 3 || r.Jours[1].Jour != 1_796_256_000 ||
		!strings.Contains(w.Body.String(), `"inscriptions":3`) {
		t.Fatalf("réponse : %s", w.Body.String())
	}
	for _, q := range []req{{method: "GET", path: "/api/history"}, {method: "GET", path: "/api/history?jours=400", hdr: [][2]string{bon()}},
		{method: "POST", path: "/api/history", hdr: [][2]string{bon()}}} {
		if w := b2.faire(q); w.Code != 404 {
			t.Errorf("%s %s : %d", q.method, q.path, w.Code)
		}
	}
	echec = errors.New("stats.db : /data/stats.db illisible")
	if w := b2.faire(req{method: "GET", path: "/api/history", hdr: [][2]string{bon()}}); w.Code != 500 || strings.Contains(w.Body.String(), "stats") {
		t.Fatalf("erreur : %d %s", w.Code, w.Body.String())
	}
}

// Le type de la réponse ne porte que des entiers : deux listes (les jours, les mois), de structures
// d'entiers ; un champ texte, une table ou une liste ajoutés plus tard font échouer ce test.
func TestHistoriqueQueDesEntiers(t *testing.T) {
	var voir func(chemin string, ty reflect.Type)
	voir = func(chemin string, ty reflect.Type) {
		switch ty.Kind() {
		case reflect.Struct:
			for i := 0; i < ty.NumField(); i++ {
				voir(chemin+"."+ty.Field(i).Name, ty.Field(i).Type)
			}
		case reflect.Slice:
			if chemin != ".Jours" && chemin != ".Mois" {
				t.Errorf("liste non prévue : %s", chemin)
			}
			voir(chemin, ty.Elem())
		case reflect.Int64:
		default:
			t.Errorf("type non entier : %s (%s)", chemin, ty.Kind())
		}
	}
	voir("", reflect.TypeOf(Historique{}))
}

// Disque bas : moins de 10 % libre, messages ou fichiers à plus de 90 % de leur place, ou moins de
// 14 jours au rythme des 7 derniers jours ; jours inconnus (-1) ou sans baisse (-2) : pas d'alerte.
func TestDisqueBas(t *testing.T) {
	ok := Stockage{DisqueLibre: 50, DisqueTotal: 100, Messages: 10, MessagesMax: 20, Fichiers: 40, FichiersMax: 80}
	avec := func(f func(*Stockage)) Stockage { s := ok; f(&s); return s }
	cas := []struct {
		st   Stockage
		h    *historique.Resume
		bas  bool
		desc string
	}{
		{ok, nil, false, "sain"},
		{avec(func(s *Stockage) { s.DisqueLibre = 9 }), nil, true, "disque à 9 %"},
		{avec(func(s *Stockage) { s.Messages = 18 }), nil, false, "messages à 90 %"},
		{avec(func(s *Stockage) { s.Messages = 19 }), nil, true, "messages à 95 %, fichiers à moitié"},
		{avec(func(s *Stockage) { s.Fichiers = 73 }), nil, true, "fichiers à 91 %, messages à moitié"},
		{ok, &historique.Resume{JoursDisque: 13, JoursPlafond: -2}, true, "13 jours de disque"},
		{ok, &historique.Resume{JoursDisque: -1, JoursPlafond: 5}, true, "5 jours de plafond"},
		{ok, &historique.Resume{JoursDisque: 14, JoursPlafond: -1}, false, "14 jours"},
		{ok, &historique.Resume{JoursDisque: -2, JoursPlafond: -2}, false, "rien ne se remplit"},
		{Stockage{}, nil, false, "disque illisible, sans plafond"},
	}
	for _, c := range cas {
		if DisqueBas(c.st, c.h) != c.bas {
			t.Errorf("%s : attendu %v", c.desc, c.bas)
		}
	}
}

// GET /api/versions (D42-57) : refusée sans crochet ; sinon Go et révision du binaire.
func TestVersions(t *testing.T) {
	if w := nouveauBanc().faire(req{method: "GET", path: "/api/versions", hdr: [][2]string{bon()}}); w.Code != 404 {
		t.Fatalf("sans crochet : %d", w.Code)
	}
	v := LireVersions("abc1234")
	b := &banc{h: New(Config{TokenHash: sha256.Sum256([]byte(jeton)), Versions: func() Versions { return v }})}
	w := b.faire(req{method: "GET", path: "/api/versions", hdr: [][2]string{bon()}})
	var r Versions
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &r) != nil || r.Revision != "abc1234" || !strings.HasPrefix(r.Go, "go") {
		t.Fatalf("versions : %d %s", w.Code, w.Body.String())
	}
}

// chainesDe : toutes les chaînes (valeurs) d'un JSON décodé.
func chainesDe(x any) (out []string) {
	switch y := x.(type) {
	case map[string]any:
		for _, e := range y {
			out = append(out, chainesDe(e)...)
		}
	case []any:
		for _, e := range y {
			out = append(out, chainesDe(e)...)
		}
	case string:
		out = append(out, y)
	}
	return out
}
