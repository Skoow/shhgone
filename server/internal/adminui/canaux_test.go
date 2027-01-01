package adminui

import (
	"fmt"
	"io"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/lecture"
)

// Canaux suspendus : rien sans SHH_CANAUX ; formes strictes ; déjà jugé ou fermé : introuvable.
func TestCanaux(t *testing.T) {
	const b22 = "AAAAAAAAAAAAAAAAAAAAAQ"
	b := nouveauBancComptes(true)
	ref := b.faire(req{method: "GET", path: "/inconnu"})
	for _, p := range []string{"/api/channels", "/api/channels/texts", "/api/channels/action"} {
		if w := b.faire(req{method: "POST", path: p, corps: `{}`, hdr: [][2]string{bon()}}); w.Code != ref.Code || w.Body.String() != ref.Body.String() {
			t.Error(p, "ouverte", w.Code)
		}
	}
	var refus error
	var vus []string
	b.h = New(Config{Acces: acces, State: func() (State, error) { return State{}, nil }, Canaux: &Canaux{
		Suspendus: func() ([]boites.CanalSuspendu, error) {
			return []boites.CanalSuspendu{{B: b22, Membres: 3, Motifs: []int{1, 1}}}, refus
		},
		Textes: func(b [16]byte) (lecture.Dossier, error) {
			return lecture.Dossier{Version: lecture.VersionDossier}, refus
		},
		Trancher: func(b [16]byte, fermer bool) error {
			vus = append(vus, fmt.Sprint(b[15], fermer))
			return refus
		},
	}})
	if w := b.faire(req{method: "POST", path: "/api/channels", corps: `{}`}); w.Code != ref.Code {
		t.Fatal("sans jeton", w.Code)
	}
	for _, x := range []struct {
		path, corps, voulu string
		code               int
	}{
		{"/api/channels", `{}`, `{"canaux":[{"b":"` + b22 + `","membres":3,"depuis":0,"motifs":[1,1]}]}`, 200},
		{"/api/channels", `{"page":1}`, `{"error":"bad_request"}`, 400},
		{"/api/channels/texts", `{"b":"` + b22 + `"}`, `{"version":`, 200},
		{"/api/channels/texts", `{"b":"` + b22[1:] + `"}`, `{"error":"bad_request"}`, 400},
		{"/api/channels/action", `{"b":"` + b22 + `","action":"rouvrir"}`, `{"ok":true}`, 200},
		{"/api/channels/action", `{"b":"` + b22 + `","action":"fermer"}`, `{"ok":true}`, 200},
		{"/api/channels/action", `{"b":"` + b22 + `","action":"bannir"}`, `{"error":"bad_request"}`, 400},
		{"/api/channels/action", `{"b":"","action":"fermer"}`, `{"error":"bad_request"}`, 400},
	} {
		if code, corps := b.post(x.path, x.corps); code != x.code || !strings.HasPrefix(corps, x.voulu) {
			t.Errorf("%s %s : %d %s", x.path, x.corps, code, corps)
		}
	}
	if got := strings.Join(vus, ","); got != "1 false,1 true" {
		t.Fatal(got)
	}
	for err, code := range map[error]int{boites.ErrBoite: 200, boites.ErrFermee: 200, io.ErrUnexpectedEOF: 500} {
		refus = err
		for p, corps := range map[string]string{"/api/channels/texts": `{"b":"` + b22 + `"}`, "/api/channels/action": `{"b":"` + b22 + `","action":"fermer"}`} {
			if c, o := b.post(p, corps); c != code || code == 200 && o != `{"introuvable":true}` {
				t.Error(p, c, o)
			}
		}
	}
}
