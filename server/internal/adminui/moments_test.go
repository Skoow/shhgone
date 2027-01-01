package adminui

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/compte"
)

type ferme struct{ n *int }

func (f ferme) Close() error { *f.n++; return nil }

// Moments signalés : rien sans jeton ni sans SHH_MOMENTS_PUBLICS ; formes strictes ; le fichier rendu tel quel, puis fermé.
func TestMoments(t *testing.T) {
	b := nouveauBancComptes(true)
	ref := b.faire(req{method: "GET", path: "/api/nimporte"})
	for _, p := range []string{"/api/moments", "/api/moments/action", "/api/moments/file"} {
		if w := b.faire(req{method: "POST", path: p, corps: `{}`, hdr: [][2]string{bon()}}); w.Code != ref.Code || w.Body.String() != ref.Body.String() {
			t.Error(p, "ouverte", w.Code)
		}
	}
	var vus []string
	var refus error
	fermes := 0
	b.h = New(Config{TokenHash: sha256.Sum256([]byte(jeton)), State: func() (State, error) { return State{}, nil }, Moments: &Moments{
		Dossiers: func() ([]annuaire.MomentSignale, int, error) {
			return []annuaire.MomentSignale{{M: "AAAAAAAAAAAAAAAAAAAAAA", Nom: "lea"}}, 1, refus
		},
		Decider: func(m [16]byte, d annuaire.DecisionMoment) error {
			vus = append(vus, fmt.Sprint(m[15], d))
			return refus
		},
		Fichier: func(m [16]byte) (*annuaire.DossierMoment, error) {
			if refus != nil {
				return nil, refus
			}
			return &annuaire.DossierMoment{Reader: strings.NewReader("octets"), Closer: ferme{&fermes}, Taille: 6}, nil
		},
	}})
	if w := b.faire(req{method: "POST", path: "/api/moments/file", corps: `{"m":"AAAAAAAAAAAAAAAAAAAAAA"}`}); w.Code != ref.Code {
		t.Fatal("sans jeton", w.Code)
	}
	for _, x := range []struct {
		path, corps, voulu string
		code               int
	}{
		{"/api/moments", `{}`, `{"moments":[{"m":"AAAAAAAAAAAAAAAAAAAAAA","nom":"lea",`, 200},
		{"/api/moments", `{"page":1}`, `{"error":"bad_request"}`, 400},
		{"/api/moments/action", `{"m":"AAAAAAAAAAAAAAAAAAAAAQ","action":"laisser"}`, `{"ok":true}`, 200},
		{"/api/moments/action", `{"m":"AAAAAAAAAAAAAAAAAAAAAQ","action":"retirer"}`, `{"ok":true}`, 200},
		{"/api/moments/action", `{"m":"AAAAAAAAAAAAAAAAAAAAAQ","action":"bloquer"}`, `{"ok":true}`, 200},
		{"/api/moments/action", `{"m":"AAAAAAAAAAAAAAAAAAAAAQ","action":"bannir"}`, `{"error":"bad_request"}`, 400},
		{"/api/moments/action", `{"m":"../../comptes.db","action":"laisser"}`, `{"error":"bad_request"}`, 400},
		{"/api/moments/file", `{"m":"AAAAAAAAAAAAAAAAAAAAAB"}`, `{"error":"bad_request"}`, 400},
		{"/api/moments/file", `{"m":"AAAAAAAAAAAAAAAAAAAAAA"}`, `octets`, 200},
	} {
		if code, corps := b.post(x.path, x.corps); code != x.code || !strings.HasPrefix(corps, x.voulu) {
			t.Errorf("%s %s : %d %s", x.path, x.corps, code, corps)
		}
	}
	if got := strings.Join(vus, ","); got != "1 1,1 2,1 3" || fermes != 1 {
		t.Fatal(got, fermes)
	}
	for err, code := range map[error]int{compte.ErrEtape: 200, io.ErrUnexpectedEOF: 500, errors.New("x"): 500} {
		refus = err
		for _, p := range []string{"/api/moments/action", "/api/moments/file"} {
			corps := `{"m":"AAAAAAAAAAAAAAAAAAAAAA"}`
			if p == "/api/moments/action" {
				corps = `{"m":"AAAAAAAAAAAAAAAAAAAAAA","action":"retirer"}`
			}
			if c, o := b.post(p, corps); c != code || code == 200 && o != `{"introuvable":true}` {
				t.Error(p, c, o)
			}
		}
	}
}
