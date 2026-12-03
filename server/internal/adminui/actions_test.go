package adminui

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// bancActions : tableau de bord avec un dossier de demandes d'action (D42-72).
func bancActions(t *testing.T, dossier string) *banc {
	t.Helper()
	b := &banc{}
	b.h = New(Config{
		TokenHash:   sha256.Sum256([]byte(jeton)),
		State:       func() (State, error) { return State{}, nil },
		DemandesDir: dossier,
		Now:         func() time.Time { return maintenant },
	})
	return b
}

func contenuDossier(t *testing.T, d string) []string {
	t.Helper()
	es, err := os.ReadDir(d)
	if err != nil {
		t.Fatal(err)
	}
	var noms []string
	for _, e := range es {
		noms = append(noms, e.Name())
	}
	return noms
}

// Seul un POST authentifié, de la page elle-même, avec un nom de la liste fermée, dépose une
// demande ; rien d'autre n'écrit dans le dossier.
func TestActionDemandee(t *testing.T) {
	d := t.TempDir()
	b := bancActions(t, d)
	texte := [2]string{"Content-Type", "text/plain"}
	refus := []struct {
		nom  string
		q    req
		code int
	}{
		{"sans jeton", req{method: "POST", path: "/api/entretien/action", corps: "sauvegarde", hdr: [][2]string{texte}}, http.StatusNotFound},
		{"jeton faux", req{method: "POST", path: "/api/entretien/action", corps: "sauvegarde",
			hdr: [][2]string{{"Authorization", "Bearer " + jeton + "x"}}}, http.StatusNotFound},
		// Requête forgée par un autre site : sans jeton (il ne peut pas poser Authorization).
		{"formulaire d'un autre site", req{method: "POST", path: "/api/entretien/action", corps: "sauvegarde",
			hdr: [][2]string{{"Content-Type", "application/x-www-form-urlencoded"}, {"Origin", "https://exemple.test"}}}, http.StatusNotFound},
		// Site qui fait pointer son nom vers la boucle locale (DNS rebinding) : hôte refusé.
		{"hôte étranger", req{method: "POST", path: "/api/entretien/action", corps: "sauvegarde", hote: "exemple.test:9191",
			hdr: [][2]string{bon()}}, http.StatusNotFound},
		{"GET", req{method: "GET", path: "/api/entretien/action", hdr: [][2]string{bon()}}, http.StatusNotFound},
		{"paramètre d'URL", req{method: "POST", path: "/api/entretien/action?a=site", corps: "site", hdr: [][2]string{bon()}}, http.StatusNotFound},
		{"action inconnue", req{method: "POST", path: "/api/entretien/action", corps: "reboot", hdr: [][2]string{bon()}}, http.StatusBadRequest},
		{"vide", req{method: "POST", path: "/api/entretien/action", corps: "", hdr: [][2]string{bon()}}, http.StatusBadRequest},
		{"saut de ligne", req{method: "POST", path: "/api/entretien/action", corps: "site\n", hdr: [][2]string{bon()}}, http.StatusBadRequest},
		{"majuscules", req{method: "POST", path: "/api/entretien/action", corps: "Site", hdr: [][2]string{bon()}}, http.StatusBadRequest},
		{"chemin", req{method: "POST", path: "/api/entretien/action", corps: "../site", hdr: [][2]string{bon()}}, http.StatusBadRequest},
		{"commande", req{method: "POST", path: "/api/entretien/action", corps: "site;reboot", hdr: [][2]string{bon()}}, http.StatusBadRequest},
		{"paramètre", req{method: "POST", path: "/api/entretien/action", corps: "site 1.2.3", hdr: [][2]string{bon()}}, http.StatusBadRequest},
		{"trop long", req{method: "POST", path: "/api/entretien/action", corps: "sauvegarde" + string(make([]byte, 64)), hdr: [][2]string{bon()}}, http.StatusBadRequest},
	}
	for _, c := range refus {
		if w := b.faire(c.q); w.Code != c.code {
			t.Errorf("%s : %d %s, %d attendu", c.nom, w.Code, w.Body.String(), c.code)
		}
	}
	if n := contenuDossier(t, d); len(n) != 0 {
		t.Fatalf("demandes écrites par des requêtes refusées : %v", n)
	}
	// Page elle-même (avec Origin, sans effet), puis curl par le tunnel.
	for i, a := range Actions {
		h := [][2]string{bon(), texte}
		if i == 0 {
			h = append(h, [2]string{"Origin", "http://localhost:9191"})
		}
		if w := b.faire(req{method: "POST", path: "/api/entretien/action", corps: a, hdr: h}); w.Code != http.StatusAccepted {
			t.Fatalf("%s : %d %s", a, w.Code, w.Body.String())
		}
		got, err := os.ReadFile(filepath.Join(d, a))
		if err != nil || string(got) != a {
			t.Fatalf("%s : fichier %q %v", a, got, err)
		}
		st, _ := os.Lstat(filepath.Join(d, a))
		if !st.Mode().IsRegular() || st.Mode().Perm() != 0o640 {
			t.Fatalf("%s : mode %v", a, st.Mode())
		}
	}
	if n := contenuDossier(t, d); fmt.Sprint(n) != "[sauvegarde site systeme]" {
		t.Fatalf("dossier : %v", n)
	}
	// Déjà demandée (la machine ne l'a pas encore prise) : 409, fichier inchangé.
	if w := b.faire(req{method: "POST", path: "/api/entretien/action", corps: "site", hdr: [][2]string{bon()}}); w.Code != http.StatusConflict {
		t.Fatalf("deuxième demande : %d", w.Code)
	}
	// En attente : dit par GET /api/entretien.
	w := b.faire(req{method: "GET", path: "/api/entretien", hdr: [][2]string{bon()}})
	var e Entretien
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &e) != nil || !e.Actions.Possibles ||
		!e.Actions.Sauvegarde.EnAttente || !e.Actions.Systeme.EnAttente || !e.Actions.Site.EnAttente {
		t.Fatalf("en attente : %d %s", w.Code, w.Body.String())
	}
}

// Un lien posé à la place d'une demande n'est jamais suivi : O_EXCL refuse, rien n'est écrit
// à travers.
func TestActionLienPasSuivi(t *testing.T) {
	d := t.TempDir()
	cible := filepath.Join(t.TempDir(), "cible")
	if err := os.Symlink(cible, filepath.Join(d, "site")); err != nil {
		t.Fatal(err)
	}
	b := bancActions(t, d)
	if w := b.faire(req{method: "POST", path: "/api/entretien/action", corps: "site", hdr: [][2]string{bon()}}); w.Code != http.StatusConflict {
		t.Fatalf("lien : %d", w.Code)
	}
	if _, err := os.Lstat(cible); !os.IsNotExist(err) {
		t.Fatalf("écrit à travers le lien : %v", err)
	}
}

// Sans dossier configuré : aucun bouton, la route est refusée comme inconnue.
func TestActionNonConfiguree(t *testing.T) {
	b := bancActions(t, "")
	if w := b.faire(req{method: "POST", path: "/api/entretien/action", corps: "site", hdr: [][2]string{bon()}}); w.Code != http.StatusNotFound {
		t.Fatalf("non configuré : %d", w.Code)
	}
	w := b.faire(req{method: "GET", path: "/api/entretien", hdr: [][2]string{bon()}})
	var e Entretien
	if json.Unmarshal(w.Body.Bytes(), &e) != nil || e.Actions.Possibles || e.Actions.Site.Etat != "aucune" {
		t.Fatalf("%s", w.Body.String())
	}
}

// Résultats écrits par la machine (section « actions » de entretien.json) : lus, validés.
func TestEntretienActions(t *testing.T) {
	sha := "sha256:" + fmt.Sprintf("%064x", 7)
	bon := fmt.Sprintf(`{"v":1,"actions":{"ecrit":%d,`+
		`"sauvegarde":{"etat":"reussie","debut":%d,"fin":%d,"refus":%d},`+
		`"systeme":{"etat":"en_cours","debut":%d,"fin":0,"refus":0},`+
		`"site":{"etat":"pret","debut":%d,"fin":%d,"refus":0,"version":"1.5.0","empreinte":"%s"}}}`,
		ilYa(time.Minute), ilYa(time.Hour), ilYa(50*time.Minute), ilYa(2*time.Minute), ilYa(7*time.Hour),
		ilYa(3*time.Minute), ilYa(2*time.Minute), sha)
	e := LireEntretien(ecrireEntretien(t, bon), maintenant)
	if e.Fichier != "lu" || e.Actions.Sauvegarde.Etat != "reussie" || e.Actions.Sauvegarde.Refus != ilYa(2*time.Minute) ||
		e.Actions.Systeme.Etat != "interrompue" || e.Actions.Site.Etat != "pret" || e.Actions.Site.Empreinte != sha ||
		e.Actions.Site.Version != "1.5.0" {
		t.Fatalf("%+v", e.Actions)
	}
	// Refus noté avant toute action : état vide, sans début.
	e = LireEntretien(ecrireEntretien(t, fmt.Sprintf(`{"v":1,"actions":{"ecrit":%d,"site":{"refus":%d}}}`, ilYa(time.Minute), ilYa(time.Minute))), maintenant)
	if e.Fichier != "lu" || e.Actions.Site.Etat != "aucune" || e.Actions.Site.Refus == 0 || e.Actions.Systeme.Etat != "aucune" {
		t.Fatalf("refus seul : %+v", e)
	}
	for nom, x := range map[string]string{
		"état inconnu":       `{"etat":"lancee","debut":1700000000}`,
		"état sans début":    `{"etat":"reussie","debut":0}`,
		"début sans état":    `{"debut":1700000000}`,
		"version":            `{"etat":"pret","debut":1700000000,"version":"1.2"}`,
		"version preprod":    `{"etat":"pret","debut":1700000000,"version":"preprod"}`,
		"empreinte":          `{"etat":"pret","debut":1700000000,"empreinte":"sha256:abc"}`,
		"paquets négatifs":   `{"etat":"reussie","debut":1700000000,"paquets":-1}`,
		"champ inconnu":      `{"etat":"reussie","debut":1700000000,"commande":"rm"}`,
		"date future":        fmt.Sprintf(`{"etat":"reussie","debut":%d}`, maintenant.Add(time.Hour).Unix()),
		"redémarrage chaîne": `{"etat":"reussie","debut":1700000000,"redemarrage":"oui"}`,
	} {
		f := fmt.Sprintf(`{"v":1,"actions":{"ecrit":%d,"systeme":%s}}`, ilYa(time.Minute), x)
		if e := LireEntretien(ecrireEntretien(t, f), maintenant); e.Fichier != "invalide" {
			t.Errorf("%s accepté : %+v", nom, e.Actions)
		}
	}
	if e := LireEntretien(ecrireEntretien(t, `{"v":1,"actions":{"ecrit":0}}`), maintenant); e.Fichier != "invalide" {
		t.Error("section sans date d'écriture acceptée")
	}
	if e := LireEntretien(ecrireEntretien(t, fmt.Sprintf(`{"v":1,"actions":{"ecrit":%d,"reboot":{}}}`, ilYa(time.Minute))), maintenant); e.Fichier != "invalide" {
		t.Error("action hors liste acceptée")
	}
}
