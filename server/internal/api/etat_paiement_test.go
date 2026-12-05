package api

import (
	"encoding/json"
	"path/filepath"
	"testing"

	"github.com/skoow/shhdrop/server/internal/paiement"
)

// etatPaiement : « services.paiement » de GET /api/status.
func etatPaiement(t *testing.T, e *env) string {
	t.Helper()
	w := e.do(req{method: "GET", path: "/api/status"})
	var v struct {
		Services struct {
			Paiement string `json:"paiement"`
		} `json:"services"`
	}
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &v) != nil {
		t.Fatal(w.Code, w.Body.String())
	}
	return v.Services.Paiement
}

// OFFRES-15 et ROBUSTESSE-13 (campagne d'essais du 6 décembre) : « État du service » ne dit
// « ok » pour le paiement que si une vente est possible : sans prestataire (clé OxaPay non
// posée, offres « Bientôt ») : « ferme » ; ventes suspendues par l'exploitant : « suspendu ».
func TestEtatServicePaiement(t *testing.T) {
	e := newEnvPaiement(t)
	if got := etatPaiement(t, e.env); got != "ok" {
		t.Fatal("prestataire configuré :", got)
	}
	e.p.svc.Suspendre(true)
	if got := etatPaiement(t, e.env); got != "suspendu" {
		t.Fatal("ventes suspendues :", got)
	}
	e.p.svc.Suspendre(false)

	e2 := newEnv(t, false, nil)
	db, err := paiement.OuvrirBase(filepath.Join(e2.dir, "paiements.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	s, err := paiement.NewService(paiement.Config{DB: db, Now: e2.clk.Now, Origine: "https://shhgone.test", Emetteur: "shhgone.test"})
	if err != nil {
		t.Fatal(err)
	}
	e2.h = newHandler(e2.srv, htmlStatic(), Salons{Paiement: s})
	if got := etatPaiement(t, e2); got != "ferme" {
		t.Fatal("sans prestataire (« Bientôt ») :", got)
	}
}
