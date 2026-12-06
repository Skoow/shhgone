package api

import (
	"net/http/httptest"
	"testing"

	"github.com/skoow/shhdrop/server/internal/share"
)

// Plafond de sortie d'un partage : 403 egress_limit, réponse fixe, sans Retry-After
// (définitif pour ce partage), différente du budget d'une ouverture : 403 budget, lui aussi
// définitif et sans délai depuis ROBUSTESSE-10 (campagne d'essais du 6 décembre ; avant : 429).
func TestFailEgressLimit(t *testing.T) {
	w := httptest.NewRecorder()
	fail(w, share.ErrEgressLimit)
	if w.Code != 403 || w.Body.String() != `{"error":"egress_limit"}` || w.Header().Get("Retry-After") != "" {
		t.Fatal(w.Code, w.Body.String(), w.Header())
	}
	w = httptest.NewRecorder()
	fail(w, share.ErrBudget)
	if w.Code != 403 || w.Body.String() != `{"error":"budget"}` || w.Header().Get("Retry-After") != "" {
		t.Fatal("budget d'une ouverture :", w.Code, w.Body.String(), w.Header())
	}
}
