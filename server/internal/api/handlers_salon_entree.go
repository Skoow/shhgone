package api

import (
	"errors"
	"net/http"

	"github.com/skoow/shhdrop/server/internal/salon"
	"github.com/skoow/shhdrop/server/internal/share"
)

// Salon à entrée libre (conception 2026-12-08-salon-entree-libre-design.md §7.4, D42-113) :
// description du groupe, clés de retour et colis de rotation. Tout est chiffré ou public, de
// taille fixe ; le serveur ne fait que garder, borner et servir (salon/entree.go).

// maxDescriptionJSON : {"r_d": …, "description": base64url de 65 536 octets} (87 382 caractères).
const maxDescriptionJSON = 96 << 10

// maxExclureJSON : corps d'une exclusion avec description et 19 colis (1 648 caractères chacun).
const maxExclureJSON = 160 << 10

func (a salonAPI) routesEntree(mux *http.ServeMux) {
	mux.HandleFunc("PUT /api/rooms/description", a.deposerDescription)
	mux.HandleFunc("GET /api/rooms/description", a.lireDescription)
	mux.HandleFunc("PUT /api/rooms/return-key", a.deposerCleRetour)
	mux.HandleFunc("GET /api/rooms/return-keys", a.clesRetour)
	mux.HandleFunc("GET /api/rooms/parcel", a.colis)
}

// failEntree404 : absences propres à l'entrée libre (404 avec leur code), sinon failSalon.
func failEntreeLibre(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, salon.ErrSansDescription):
		writeErr(w, http.StatusNotFound, "no_description")
	case errors.Is(err, salon.ErrSansColis):
		writeErr(w, http.StatusNotFound, "no_parcel")
	default:
		failSalon(w, err)
	}
}

// deposerDescription : PUT /api/rooms/description (X-Shh-Membre ; corps {r_d, description})
// → {} ; R_d périmé ou au-delà du dernier rang : 409 stale ; taille fausse : 400 ; trop de
// dépôts : 429 ; exclu : 403 excluded ; inconnu : 404.
func (a salonAPI) deposerDescription(w http.ResponseWriter, r *http.Request) {
	mb, _, err := a.membre(r)
	if err != nil {
		failSalon(w, err)
		return
	}
	var b struct {
		RD   *uint64 `json:"r_d"`
		Desc string  `json:"description"`
	}
	if err := readJSONMax(w, r, &b, maxDescriptionJSON); err != nil || b.RD == nil {
		failSalon(w, errBadRequest)
		return
	}
	d, err := secret(b.Desc, salon.TailleDescription)
	if err != nil {
		failSalon(w, errBadRequest)
		return
	}
	if err := a.m.DeposerDescription(mb, *b.RD, d); err != nil {
		failSalon(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// lireDescription : GET /api/rooms/description (X-Shh-Membre) → {r_d, description} ; aucune :
// 404 no_description.
func (a salonAPI) lireDescription(w http.ResponseWriter, r *http.Request) {
	mb, _, err := a.membre(r)
	if err != nil {
		failSalon(w, err)
		return
	}
	rD, d, err := a.m.Description(mb)
	if err != nil {
		failEntreeLibre(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		RD   uint64 `json:"r_d"`
		Desc string `json:"description"`
	}{rD, b64.EncodeToString(d)})
}

// deposerCleRetour : PUT /api/rooms/return-key (X-Shh-Membre ; corps {key}, 1 312 octets :
// clé publique HPKE ‖ clé de la feuille ‖ signature) → {}.
func (a salonAPI) deposerCleRetour(w http.ResponseWriter, r *http.Request) {
	mb, _, err := a.membre(r)
	if err != nil {
		failSalon(w, err)
		return
	}
	var b struct {
		Cle string `json:"key"`
	}
	if err := readJSON(w, r, &b); err != nil {
		failSalon(w, errBadRequest)
		return
	}
	k, err := secret(b.Cle, salon.TailleCleRetour)
	if err != nil {
		failSalon(w, errBadRequest)
		return
	}
	if err := a.m.DeposerCleRetour(mb, k); err != nil {
		failSalon(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// clesRetour : GET /api/rooms/return-keys (X-Shh-Manage = J_gestion) → {keys: [{seat,
// nonce_arrivee, key}]} ; d'aucun salon vivant : 404.
func (a salonAPI) clesRetour(w http.ResponseWriter, r *http.Request) {
	jg, err := headerSecret(r, "X-Shh-Manage")
	if err != nil {
		failSalon(w, salon.ErrNotFound)
		return
	}
	l, err := a.m.ClesRetour(share.Verifier(jg))
	if err != nil {
		failSalon(w, err)
		return
	}
	type cle struct {
		Siege uint8  `json:"seat"`
		Nonce string `json:"nonce_arrivee"`
		Cle   string `json:"key"`
	}
	out := make([]cle, 0, len(l))
	for _, c := range l {
		out = append(out, cle{c.Siege, b64.EncodeToString(c.Nonce[:]), b64.EncodeToString(c.Cle)})
	}
	writeJSON(w, http.StatusOK, struct {
		Cles []cle `json:"keys"`
	}{out})
}

// colis : GET /api/rooms/parcel (X-Shh-Membre) → {parcel} ; aucun : 404 no_parcel.
func (a salonAPI) colis(w http.ResponseWriter, r *http.Request) {
	mb, _, err := a.membre(r)
	if err != nil {
		failSalon(w, err)
		return
	}
	c, err := a.m.ColisDe(mb)
	if err != nil {
		failEntreeLibre(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Colis string `json:"parcel"`
	}{b64.EncodeToString(c)})
}
