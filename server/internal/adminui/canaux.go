package adminui

import (
	"errors"
	"net/http"

	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/lecture"
)

// Canaux : crochets des canaux suspendus, dont une publication signalée n'a pas d'auteur trouvable. Rien ne dit leur nom : le serveur ne
// le connaît pas.
type Canaux struct {
	Suspendus func() ([]boites.CanalSuspendu, error)
	Textes    func(boite [16]byte) (lecture.Dossier, error)
	Trancher  func(boite [16]byte, fermer bool) error
}

func erreurCanal(w http.ResponseWriter, err error) {
	if errors.Is(err, boites.ErrBoite) || errors.Is(err, boites.ErrFermee) {
		err = compte.ErrEtape
	}
	erreurAction(w, err)
}

// canaux : {} → { canaux }.
func (a *admin) canaux(w http.ResponseWriter, r *http.Request) {
	if _, ok := lireJSON(r, &struct{}{}); !ok {
		requeteFausse(w)
		return
	}
	l, err := a.c.Canaux.Suspendus()
	if err != nil {
		erreurCanal(w, err)
		return
	}
	writeJSON(w, struct {
		Canaux []boites.CanalSuspendu `json:"canaux"`
	}{l})
}

// canalTextes : { b } → lecture.Dossier, sans identité.
func (a *admin) canalTextes(w http.ResponseWriter, r *http.Request) {
	var q struct {
		B string `json:"b"`
	}
	_, ok := lireJSON(r, &q)
	b, okB := numero(q.B)
	if !ok || !okB {
		requeteFausse(w)
		return
	}
	d, err := a.c.Canaux.Textes(b)
	if err != nil {
		erreurCanal(w, err)
		return
	}
	writeJSON(w, d)
}

// canalAction : { b, action } ; action : rouvrir ou fermer.
func (a *admin) canalAction(w http.ResponseWriter, r *http.Request) {
	var q struct {
		B      string `json:"b"`
		Action string `json:"action"`
	}
	_, ok := lireJSON(r, &q)
	b, okB := numero(q.B)
	if !ok || !okB || q.Action != "rouvrir" && q.Action != "fermer" {
		requeteFausse(w)
		return
	}
	if err := a.c.Canaux.Trancher(b, q.Action == "fermer"); err != nil {
		erreurCanal(w, err)
		return
	}
	write(w, http.StatusOK, []byte(`{"ok":true}`))
}
