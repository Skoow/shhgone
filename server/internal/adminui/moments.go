package adminui

import (
	"encoding/base64"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/skoow/shhdrop/server/internal/annuaire"
)

const envoiInactif = 30 * time.Second // rien pris par le navigateur depuis : réponse coupée

// Moments : crochets des Moments publics signalés (D42-292). Le panneau ne montre jamais l'image : Fichier la rend encore chiffrée,
// pour le programme du propriétaire.
type Moments struct {
	Dossiers func() ([]annuaire.MomentSignale, int, error)
	Decider  func(m [16]byte, d annuaire.DecisionMoment) error
	Fichier  func(m [16]byte) (*annuaire.DossierMoment, error)
}

func numero(s string) (m [16]byte, ok bool) {
	b, err := base64.RawURLEncoding.Strict().DecodeString(s)
	if err != nil || len(b) != 16 || len(s) != 22 {
		return m, false
	}
	return [16]byte(b), true
}

// moments : {} → { moments, total }.
func (a *admin) moments(w http.ResponseWriter, r *http.Request) {
	if _, ok := lireJSON(r, &struct{}{}); !ok {
		requeteFausse(w)
		return
	}
	l, total, err := a.c.Moments.Dossiers()
	if err != nil {
		erreurAction(w, err)
		return
	}
	writeJSON(w, struct {
		Moments []annuaire.MomentSignale `json:"moments"`
		Total   int                      `json:"total"`
	}{l, total})
}

// momentAction : { m, action } ; action : laisser, retirer ou bloquer (retirer, et bloquer l'auteur).
func (a *admin) momentAction(w http.ResponseWriter, r *http.Request) {
	var q struct {
		M      string `json:"m"`
		Action string `json:"action"`
	}
	_, ok := lireJSON(r, &q)
	d, okD := map[string]annuaire.DecisionMoment{"laisser": annuaire.LaisserMoment, "retirer": annuaire.RetirerMoment,
		"bloquer": annuaire.RetirerBloquerMoment}[q.Action]
	m, okM := numero(q.M)
	if !ok || !okD || !okM {
		requeteFausse(w)
		return
	}
	if err := a.c.Moments.Decider(m, d); err != nil {
		erreurAction(w, err)
		return
	}
	write(w, http.StatusOK, []byte(`{"ok":true}`))
}

// momentFichier : { m } → annuaire.DossierMoment, en flux.
func (a *admin) momentFichier(w http.ResponseWriter, r *http.Request) {
	var q struct {
		M string `json:"m"`
	}
	_, ok := lireJSON(r, &q)
	m, okM := numero(q.M)
	if !ok || !okM {
		requeteFausse(w)
		return
	}
	f, err := a.c.Moments.Fichier(m)
	if err != nil {
		erreurAction(w, err)
		return
	}
	defer f.Close()
	octets(w, f, f.Taille)
}

func octets(w http.ResponseWriter, r io.Reader, taille int64) {
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.FormatInt(taille, 10))
	if _, err := io.Copy(envoiSuivi{w, http.NewResponseController(w)}, r); err != nil {
		panic(http.ErrAbortHandler) // réponse tronquée : connexion coupée
	}
}

// envoiSuivi repousse l'échéance d'écriture à chaque morceau : une connexion lente reçoit tout, une connexion arrêtée est coupée.
type envoiSuivi struct {
	w  io.Writer
	rc *http.ResponseController
}

func (e envoiSuivi) Write(p []byte) (int, error) {
	e.rc.SetWriteDeadline(time.Now().Add(envoiInactif))
	return e.w.Write(p)
}
