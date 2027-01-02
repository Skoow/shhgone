package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/lecture"
)

// Un dossier lu, puis répondu : seuls la personne et le propriétaire ouvrent la réponse ; ni clé de lecture, ni texte en clair
// ne partent au serveur.
func TestDossierLuRepondu(t *testing.T) {
	b, o := banc(t), vecteurs(t, "dossier-v1.json")
	g, e := [32]byte(o("graine_proprietaire")), [32]byte(o("graine_personne"))
	elle, _ := lecture.NouvelleCle(e)
	moi, _ := lecture.NouvelleCle(g)
	n := [5]byte{1, 2, 3, 4, 5}
	d := lecture.EcrireNumero(n)
	c := lecture.Correspondance{Version: lecture.VersionDossier, Messages: []lecture.MessageDossier{{Jour: 20820, Scelle: o("scelle"), Capture: make([]byte, 16), Recue: true}}}
	var envoi []byte
	b.rep = func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/support/reply" {
			v := b.recu()
			envoi = []byte(v[len(v)-lecture.TailleEnvoi:])
			ecrire(w, 200, []byte(`{"ok":true}`))
			return
		}
		j, _ := json.Marshal(c)
		ecrire(w, 200, j)
	}
	lire := func(graine [32]byte) (f lectureFaite) {
		t.Helper()
		j, _ := json.Marshal(map[string]any{"d": d, "cle": lecture.Ecrire(graine)})
		r := b.faire("POST", "/lire", string(j))
		if json.NewDecoder(r.Body).Decode(&f); r.StatusCode != 200 || len(f.Textes) != len(c.Messages) {
			t.Fatalf("%d %+v", r.StatusCode, f)
		}
		return f
	}
	repondre := func(corps string) *http.Response { return b.faire("POST", "/repondre", corps) }
	const reponse = "Corrigé, merci."
	bonne := `{"d":"` + d + `","texte":"` + reponse + `","fermer":true}`
	if r := repondre(bonne); r.StatusCode != 400 || envoi != nil {
		t.Fatal("répondu sans avoir lu", r.StatusCode)
	}
	if f := lire([32]byte{9}); !f.Textes[0].Illisible {
		t.Fatal("autre clé")
	}
	if r := repondre(bonne); r.StatusCode != 400 || envoi != nil {
		t.Fatal("répondu sans avoir ouvert", r.StatusCode)
	}
	if x := lire(g).Textes[0]; x.Illisible || x.Nom != "Léa" || x.Motif != 1 || x.Journal == nil || len(x.Journal.Lignes) != 1 || len(x.Photos) != 1 || !strings.HasPrefix(x.Photos[0], "/vu/") {
		t.Fatalf("%+v", x)
	}
	for _, corps := range []string{`{}`, strings.Replace(bonne, d, "D-0000-0000", 1), strings.Replace(bonne, reponse, "", 1), strings.Replace(bonne, reponse, strings.Repeat("a", 6001), 1)} {
		if r := repondre(corps); r.StatusCode != 400 || envoi != nil {
			t.Error("accepté", r.StatusCode)
		}
	}
	if r := repondre(bonne); r.StatusCode != 200 || corpsDe(r) != `{"ok":true,"introuvable":false}` {
		t.Fatal(r.StatusCode)
	}
	k, s, copie, fermer, ok := lecture.LireEnvoi(envoi)
	t1, err1 := elle.OuvrirReponse(k, s)
	t2, err2 := moi.OuvrirReponse(k, copie)
	if !ok || !fermer || k != n || err1 != nil || err2 != nil || t1 != reponse || t2 != reponse {
		t.Fatal(ok, t1, t2, err1, err2)
	}
	if r := repondre(bonne); r.StatusCode != 400 {
		t.Error("deux fois", r.StatusCode)
	}
	c.Messages = append(c.Messages, lecture.MessageDossier{Nous: true, Jour: 20821, Scelle: copie})
	if x := lire(g).Textes[1]; !x.Nous || x.Texte != reponse {
		t.Fatalf("%+v", x)
	}
	lire(g)
	b.faire("POST", "/sortir", "")
	if r := repondre(bonne); r.StatusCode != 400 {
		t.Error("après la sortie", r.StatusCode)
	}
	if v := b.recu(); strings.Contains(v, lecture.Ecrire(g)) || strings.Contains(v, reponse) {
		t.Error("clé ou texte parti au serveur")
	}
	for _, p := range []string{"/api/support/texts", "/api/support/reply"} {
		if b.faire("POST", p, `{}`).StatusCode != 404 {
			t.Error(p, "relayée")
		}
	}
}
