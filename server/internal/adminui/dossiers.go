package adminui

import (
	"io"
	"net/http"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/lecture"
)

// Dossiers : crochets de « Nous contacter » (conception docs/conception/specs/2027-01-02-nous-contacter-design.md), dans
// Moderation. Textes, captures et réponses sont scellés : le programme du propriétaire les ouvre et les écrit.
type Dossiers struct {
	File     func() ([]annuaire.DossierVu, int, error)
	Lire     func(numero [5]byte) (lecture.Correspondance, error)
	Repondre func(numero [5]byte, scelle, copie []byte, fermer bool) error
	Fermer   func(numero [5]byte) error
}

// dossiers : {} → { dossiers, total } ; total : sans réponse.
func (a *admin) dossiers(w http.ResponseWriter, r *http.Request) {
	if _, ok := lireJSON(r, &struct{}{}); !ok {
		requeteFausse(w)
		return
	}
	l, total, err := a.c.Moderation.Dossiers.File()
	if err != nil {
		erreurAction(w, err)
		return
	}
	writeJSON(w, struct {
		Dossiers []annuaire.DossierVu `json:"dossiers"`
		Total    int                  `json:"total"`
	}{l, total})
}

func numeroDossier(w http.ResponseWriter, r *http.Request) (n [5]byte, ok bool) {
	var q struct {
		D string `json:"d"`
	}
	if _, ok = lireJSON(r, &q); ok {
		n, ok = lecture.LireNumero(q.D)
	}
	if !ok {
		requeteFausse(w)
	}
	return n, ok
}

// dossierTextes : { d } → lecture.Correspondance.
func (a *admin) dossierTextes(w http.ResponseWriter, r *http.Request) {
	n, ok := numeroDossier(w, r)
	if !ok {
		return
	}
	c, err := a.c.Moderation.Dossiers.Lire(n)
	if err != nil {
		erreurAction(w, err)
		return
	}
	writeJSON(w, c)
}

// dossierFermer : { d }.
func (a *admin) dossierFermer(w http.ResponseWriter, r *http.Request) {
	n, ok := numeroDossier(w, r)
	if !ok {
		return
	}
	if err := a.c.Moderation.Dossiers.Fermer(n); err != nil {
		erreurAction(w, err)
		return
	}
	write(w, http.StatusOK, []byte(`{"ok":true}`))
}

// dossierRepondre : octets écrits par le programme du propriétaire (lecture.EcrireEnvoi).
func (a *admin) dossierRepondre(w http.ResponseWriter, r *http.Request) {
	o, err := io.ReadAll(io.LimitReader(r.Body, lecture.TailleEnvoi+1))
	n, scelle, copie, fermer, ok := lecture.LireEnvoi(o)
	if err != nil || !ok {
		requeteFausse(w)
		return
	}
	if err := a.c.Moderation.Dossiers.Repondre(n, scelle, copie, fermer); err != nil {
		erreurAction(w, err)
		return
	}
	write(w, http.StatusOK, []byte(`{"ok":true}`))
}
