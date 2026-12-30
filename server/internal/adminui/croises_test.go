package adminui

import (
	"crypto/sha256"
	"encoding/json"
	"net/netip"
	"reflect"
	"regexp"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/historique"
)

// clesJSON : noms JSON de t et de tout ce qu'il contient.
func clesJSON(t reflect.Type, out map[string]bool) {
	switch t.Kind() {
	case reflect.Pointer, reflect.Slice, reflect.Array, reflect.Map:
		clesJSON(t.Elem(), out)
	case reflect.Struct:
		for f := range t.Fields() {
			if nom, _, _ := strings.Cut(f.Tag.Get("json"), ","); nom != "" {
				out[nom] = true
			}
			clesJSON(f.Type, out)
		}
	}
}

// Chaque champ lu par admin.js est envoyé par le serveur. Les noms composés (a_b) sont cherchés dans toutes les
// réponses ; dans les fonctions qui affichent l'état, chaque chemin est suivi dans la vraie réponse.
func TestCroisesChampsLusParLaPage(t *testing.T) {
	src, err := page.ReadFile("page/admin.js")
	if err != nil {
		t.Fatal(err)
	}
	js := regexp.MustCompile(`(?m)(^|\s)//.*$`).ReplaceAllString(string(src), "")
	envoyes := map[string]bool{"par_page": true} // réponse sans type nommé
	for _, v := range []any{State{}, Historique{}, Versions{}, Entretien{}, compte.AgregatsComptes{}, compte.BanVue{}} {
		clesJSON(reflect.TypeOf(v), envoyes)
	}
	for _, m := range regexp.MustCompile(`\.([a-z0-9]+(?:_[a-z0-9]+)+)\b`).FindAllStringSubmatch(js, -1) {
		if !envoyes[m[1]] {
			t.Errorf("%s lu, jamais envoyé", m[1])
		}
	}

	fonction := func(nom string) string {
		_, f, ok := strings.Cut(js, "function "+nom+"(")
		if f, _, _ = strings.Cut(f, "\n}\n"); !ok || f == "" {
			t.Fatal("fonction absente :", nom)
		}
		return f
	}
	suivre := func(rep map[string]any, nom, variable string) {
		t.Helper()
		l := regexp.MustCompile(`\b`+variable+`\.([a-z]\w*)(?:\.([a-z]\w*))?`).FindAllStringSubmatch(fonction(nom), -1)
		if len(l) == 0 {
			t.Errorf("%s : %s n'est plus lu", nom, variable)
		}
		for _, m := range l {
			v, ok := rep[m[1]]
			if x, objet := v.(map[string]any); ok && objet && m[2] != "" {
				_, ok = x[m[2]]
			}
			if !ok {
				t.Errorf("%s : %s absent de la réponse", nom, m[0])
			}
		}
	}
	b := &banc{h: New(Config{TokenHash: sha256.Sum256([]byte(jeton)), Peers: []netip.Prefix{netip.MustParsePrefix("172.30.53.1/32")},
		State:    func() (State, error) { return State{Historique: &historique.Resume{}}, nil },
		Versions: func() Versions { return LireVersions("") },
		Comptes:  &Comptes{Agregats: func() (compte.AgregatsComptes, error) { return compte.AgregatsComptes{}, nil }}})}
	lire := func(chemin string) map[string]any {
		w := b.faire(req{method: "GET", path: chemin, hdr: [][2]string{bon()}})
		var v map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &v); w.Code != 200 || err != nil {
			t.Fatal(chemin, w.Code, err)
		}
		return v
	}
	etat := lire("/api/state")
	for _, f := range []string{"afficher", "appels", "afficherIndicateurs", "feuDisque", "feuMemoire", "feuErreurs", "feuMaintenance"} {
		suivre(etat, f, "e")
	}
	suivre(etat["sante"].(map[string]any), "sections", "s")
	suivre(lire("/api/versions"), "chargerVersions", "v")
	suivre(lire("/api/entretien"), "afficherEntretien", "x")
	suivre(lire("/api/accounts"), "afficherComptes", "a")
}
