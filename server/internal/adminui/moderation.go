package adminui

import (
	"encoding/json"
	"net/http"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/lecture"
)

// Moderation : crochets des signalements et des blocages (D42-208 ; SHH_SIGNALEMENTS=1 ; nil sinon : routes refusées comme
// inconnues). Le nom de compte n'est rendu que s'il est déjà en clair dans l'annuaire ; jamais qui a signalé, ni les textes,
// chiffrés vers la clé du propriétaire.
type Moderation struct {
	Compter   func() (annuaire.Moderation, error)
	Personnes func(v annuaire.Vue, nom []byte) ([]annuaire.Personne, int, error)
	Decider   func(n int64, etat int) error
	// Textes : textes encore scellés de la personne du blocage n.
	Textes func(n int64) (lecture.Dossier, error)
	// DuBan : les signalements du compte de ce numéro « B-… » ; nil : aucun, ou compte déjà effacé.
	DuBan func(id string) (*annuaire.Personne, error)
}

// limites : { vue, pseudo? } → { gens, total } ; pseudo : nom exact, avec la vue « nom » seulement, effacé comme dans bannir.
func (a *admin) limites(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Vue    annuaire.Vue    `json:"vue"`
		Pseudo json.RawMessage `json:"pseudo"`
	}
	tampon, ok := lireJSON(r, &q)
	defer clear(tampon)
	defer clear(q.Pseudo)
	nom, okN := brut(q.Pseudo)
	if !ok || !okN {
		requeteFausse(w)
		return
	}
	l, total, err := a.c.Moderation.Personnes(q.Vue, nom)
	if err != nil {
		erreurAction(w, err)
		return
	}
	writeJSON(w, struct {
		Gens  []annuaire.Personne `json:"gens"`
		Total int                 `json:"total"`
	}{l, total})
}

// textes : { n } → lecture.Dossier, que le programme shhlire ouvre sur l'ordinateur du propriétaire.
func (a *admin) textes(w http.ResponseWriter, r *http.Request) {
	var q struct {
		N int64 `json:"n"`
	}
	if _, ok := lireJSON(r, &q); !ok {
		requeteFausse(w)
		return
	}
	d, err := a.c.Moderation.Textes(q.N)
	if err != nil {
		erreurAction(w, err)
		return
	}
	writeJSON(w, d)
}

// limitesAction : { n, action } ; action : lever, garder ou bannir.
func (a *admin) limitesAction(w http.ResponseWriter, r *http.Request) {
	var q struct {
		N      int64  `json:"n"`
		Action string `json:"action"`
	}
	_, ok := lireJSON(r, &q)
	var etat int
	switch q.Action {
	case "lever":
		etat = annuaire.Leve
	case "garder":
		etat = annuaire.Garde
	case "bannir":
		etat = annuaire.Banni
	default:
		ok = false
	}
	if !ok {
		requeteFausse(w)
		return
	}
	if err := a.c.Moderation.Decider(q.N, etat); err != nil {
		erreurAction(w, err)
		return
	}
	write(w, http.StatusOK, []byte(`{"ok":true}`))
}
