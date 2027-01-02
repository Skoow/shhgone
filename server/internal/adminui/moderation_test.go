package adminui

import (
	"bytes"
	"fmt"
	"io"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/lecture"
)

// Signalements : rien sans jeton ni sans SHH_SIGNALEMENTS ; formes strictes ; l'état en dit le nombre.
func TestModeration(t *testing.T) {
	b := nouveauBancComptes(true)
	ref := b.faire(req{method: "GET", path: "/api/nimporte"})
	for _, p := range []string{"/api/limited", "/api/limited/action", "/api/limited/texts", "/api/limited/photo", "/api/support", "/api/support/texts", "/api/support/reply", "/api/support/close"} {
		if w := b.faire(req{method: "POST", path: p, corps: `{}`, hdr: [][2]string{bon()}}); w.Code != ref.Code || w.Body.String() != ref.Body.String() {
			t.Error(p, "ouverte sans signalements", w.Code)
		}
	}
	var vus []string
	var refus error
	c := Config{Acces: acces, State: func() (State, error) { return State{}, nil }, Moderation: &Moderation{
		Compter: func() (annuaire.Moderation, error) { return annuaire.Moderation{Contestent: 2, ADecider: 1}, nil },
		Personnes: func(v annuaire.Vue, nom []byte) ([]annuaire.Personne, int, error) {
			vus = append(vus, string(v)+string(nom))
			return []annuaire.Personne{{N: 7, Nom: "lea"}}, 1, refus
		},
		Decider: func(n int64, etat int) error { vus = append(vus, fmt.Sprint(n, etat)); return refus },
		Textes: func(n int64) (lecture.Dossier, error) {
			return lecture.Dossier{Version: 1, Nom: "lea", Textes: []lecture.Texte{{Motif: 2, Scelle: []byte{1}}}}, refus
		},
		Photo: func(p [16]byte, n int) (io.ReadCloser, int64, error) {
			vus = append(vus, fmt.Sprint(p[15], n))
			return io.NopCloser(strings.NewReader("chiffre")), 7, refus
		},
		DuBan: func(id string) (*annuaire.Personne, error) {
			if id == "B-1" {
				return nil, refus
			}
			return &annuaire.Personne{N: 9}, refus
		},
		Dossiers: Dossiers{
			File: func() ([]annuaire.DossierVu, int, error) {
				return []annuaire.DossierVu{{Numero: "D-0000-0001", Jour: 86400}}, 1, refus
			},
			Lire: func(n [5]byte) (lecture.Correspondance, error) {
				vus = append(vus, fmt.Sprint("lu", n[4]))
				return lecture.Correspondance{Version: 1}, refus
			},
			Repondre: func(n [5]byte, s, c []byte, fermer bool) error {
				vus = append(vus, fmt.Sprint("rep", n[4], s[0], c[0], fermer))
				return refus
			},
			Fermer: func(n [5]byte) error { vus = append(vus, fmt.Sprint("fin", n[4])); return refus },
		},
	}, Comptes: &Comptes{
		Agregats: func() (compte.AgregatsComptes, error) { return compte.AgregatsComptes{}, nil },
		Liste:    func(int) ([]compte.BanVue, int, error) { return []compte.BanVue{}, 0, nil },
		Trouver:  func(id string) (compte.BanVue, error) { return compte.BanVue{ID: id}, nil },
	}}
	b.h = New(c)
	if w := b.faire(req{method: "POST", path: "/api/limited", corps: `{"vue":"contestent"}`}); w.Code != ref.Code || len(vus) != 0 {
		t.Fatal("sans jeton", w.Code)
	}
	envoi := lecture.EcrireEnvoi([5]byte{4: 3}, bytes.Repeat([]byte{7}, lecture.TailleReponse), bytes.Repeat([]byte{8}, lecture.TailleReponse), true)
	for _, x := range []struct {
		path, corps, voulu string
		code               int
	}{
		{"/api/limited", `{"vue":"contestent"}`, `{"gens":[{"n":7,"nom":"lea",`, 200},
		{"/api/limited", `{"vue":1}`, `{"error":"bad_request"}`, 400},
		{"/api/limited", `{"vue":"nom","pseudo":"lea"}`, `{"gens":[{"n":7,`, 200},
		{"/api/limited", `{"vue":"nom","pseudo":["lea"]}`, `{"error":"bad_request"}`, 400},
		{"/api/limited/action", `{"n":7,"action":"lever"}`, `{"ok":true}`, 200},
		{"/api/limited/action", `{"n":7,"action":"garder"}`, `{"ok":true}`, 200},
		{"/api/limited/action", `{"n":7,"action":"bannir"}`, `{"ok":true}`, 200},
		{"/api/limited/action", `{"n":7,"action":"effacer"}`, `{"error":"bad_request"}`, 400},
		{"/api/limited/action", `{"n":"7","action":"lever"}`, `{"error":"bad_request"}`, 400},
		{"/api/limited/texts", `{"n":7}`, `{"version":1,"nom":"lea","ik":null,"textes":[{"motif":2,"jour":0,"scelle":"AQ=="}],"restent":0}`, 200},
		{"/api/limited/texts", `{"n":"7"}`, `{"error":"bad_request"}`, 400},
		{"/api/limited/photo", `{"p":"AAAAAAAAAAAAAAAAAAAABQ","n":2}`, `chiffre`, 200},
		{"/api/limited/photo", `{"p":"AAAA","n":2}`, `{"error":"bad_request"}`, 400},
		{"/api/support", `{}`, `{"dossiers":[{"numero":"D-0000-0001","etat":0,"jour":86400}],"total":1}`, 200},
		{"/api/support", `{"page":1}`, `{"error":"bad_request"}`, 400},
		{"/api/support/texts", `{"d":"D-0000-0001"}`, `{"version":1,"messages":null}`, 200},
		{"/api/support/texts", `{"d":"../x"}`, `{"error":"bad_request"}`, 400},
		{"/api/support/close", `{"d":"D-0000-0002"}`, `{"ok":true}`, 200},
		{"/api/support/close", `{"d":2}`, `{"error":"bad_request"}`, 400},
		{"/api/support/reply", string(envoi), `{"ok":true}`, 200},
		{"/api/support/reply", string(envoi) + "x", `{"error":"bad_request"}`, 400},
		{"/api/support/reply", string(envoi[1:]), `{"error":"bad_request"}`, 400},
		{"/api/banned", `{"id":"B-2"}`, `{"bannis":[{"id":"B-2","debut":"","motif":0}],"total":1,"page":0,"par_page":50,"dossier":{"n":9,`, 200},
		{"/api/banned", `{"id":"B-1"}`, `{"bannis":[{"id":"B-1","debut":"","motif":0}],"total":1,"page":0,"par_page":50}`, 200},
		{"/api/banned", `{"page":0}`, `{"bannis":[],"total":0,"page":0,"par_page":50}`, 200},
	} {
		if code, corps := b.post(x.path, x.corps); code != x.code || !strings.HasPrefix(corps, x.voulu) {
			t.Errorf("%s %s : %d %s", x.path, x.corps, code, corps)
		}
	}
	if got := strings.Join(vus, ","); got != fmt.Sprintf("contestent,nomlea,7 %d,7 %d,7 %d,5 2,lu1,fin2,rep3 7 8 true", annuaire.Leve, annuaire.Garde, annuaire.Banni) {
		t.Fatal(got)
	}
	refus = compte.ErrEtape
	if code, corps := b.post("/api/limited/action", `{"n":7,"action":"lever"}`); code != 200 || corps != `{"introuvable":true}` {
		t.Fatal(code, corps)
	}
	if code, corps := b.get("/api/state"); code != 200 || !strings.Contains(corps, `"moderation":{"contestent":2,"a_decider":1,"en_cours":0,"dossiers":0}`) {
		t.Fatal(code, corps)
	}
}
