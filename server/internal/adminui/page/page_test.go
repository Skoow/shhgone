package page

import (
	"regexp"
	"strings"
	"testing"
)

func lire(t *testing.T, nom string) string {
	t.Helper()
	b, err := Fichiers.ReadFile(nom)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// Aucune ressource d'ailleurs, aucun stockage dans le navigateur, aucun HTML écrit par le script.
func TestPage(t *testing.T) {
	for _, p := range []string{"index.html", "admin.css", "admin.js"} {
		corps := strings.ToLower(lire(t, p))
		if p == "admin.js" {
			// L'espace de noms XML du SVG est un identifiant, jamais chargé.
			if strings.Count(corps, "'http://www.w3.org/2000/svg'") != 1 {
				t.Errorf("espace de noms SVG : attendu une fois dans admin.js")
			}
			corps = strings.Replace(corps, "'http://www.w3.org/2000/svg'", "", 1)
		}
		for _, interdit := range []string{"http://", "https://", "src=\"//", "url(", "@import", "innerhtml", "outerhtml",
			"insertadjacenthtml", "document.write", "eval(", "localstorage", "sessionstorage", "document.cookie", "indexeddb",
			"style=\"", "onclick", "<script>", "sendbeacon", "createobjecturl", "authorization"} {
			if strings.Contains(corps, interdit) {
				t.Errorf("%s contient %q", p, interdit)
			}
		}
	}
}

// Le panneau ne tutoie pas (D42-273).
func TestPageSansTu(t *testing.T) {
	tu := regexp.MustCompile(`(?i)[^\n]*(?:^|[^\p{L}])(?:tu|ton|ta|tes|toi|t’\p{L}+)(?:[^\p{L}][^\n]*|\n)`)
	for _, f := range []string{"index.html", "admin.js"} {
		for _, l := range tu.FindAllString(lire(t, f), -1) {
			t.Error(f, strings.TrimSpace(l))
		}
	}
}
