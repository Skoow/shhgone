package api

import (
	"net/http"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Téléphone du compte et les deux sessions, app et site (conception du compte par passkey §3.7).

// appareilJSON : clé publique d'appareil (65 octets) et signature du défi (64), en base64url ;
// exigé des apps par signup/finish, signin/finish et recovery ; un navigateur n'en a pas.
type appareilJSON struct {
	Cle string `json:"cle"`
	Sig string `json:"sig"`
}

func (j *appareilJSON) lire() (compte.Appareil, error) {
	var a compte.Appareil
	if j == nil {
		return a, errBadRequest
	}
	c, err1 := b64.DecodeString(j.Cle)
	s, err2 := b64.DecodeString(j.Sig)
	if err1 != nil || err2 != nil || len(c) != len(a.Cle) || len(s) != len(a.Sig) {
		return a, errBadRequest
	}
	copy(a.Cle[:], c)
	copy(a.Sig[:], s)
	return a, nil
}

// pour : lire, sans objet pour une session du site.
func (j *appareilJSON) pour(o compte.OptionsSession) (*compte.Appareil, error) {
	if o.Site {
		return nil, nil
	}
	a, err := j.lire()
	return &a, err
}

// duSite : la requête vient d'un navigateur, qui pose lui-même ces en-têtes sans que la page puisse les
// retirer ; une app n'en envoie pas. Une app modifiée qui les ajoute n'obtient qu'une session du site, sans
// messagerie.
func duSite(r *http.Request) bool {
	return len(r.Header.Values("Origin")) != 0 || len(r.Header.Values("Sec-Fetch-Site")) != 0
}

// ouvrirParCode : signin/code { jeton, code } → la réponse de la connexion ; 403 code.
func (a compteAPI) ouvrirParCode(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Jeton string `json:"jeton"`
		Code  string `json:"code"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failCompte(w, err)
		return
	}
	j, err := b32(b.Jeton)
	if err != nil {
		failCompte(w, errBadRequest)
		return
	}
	ov, err := a.c.OuvrirParCode(j, b.Code)
	if err != nil {
		failCompte(w, err)
		return
	}
	ecrireOuverture(w, ov)
}

// codeTelephone : phone/code {} (session récente) → { code, fin }.
func (a compteAPI) codeTelephone(w http.ResponseWriter, r *http.Request) {
	var b struct{}
	c, ok := a.sessionEtCorps(w, r, &b, maxJSON)
	if !ok {
		return
	}
	code, fin, err := a.c.CodeTelephone(c)
	if err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Code string `json:"code"`
		Fin  int64  `json:"fin"`
	}{code, fin})
}

// fermerTelephone : phone/close { passkey } (session récente du site) → {}.
func (a compteAPI) fermerTelephone(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Passkey bool `json:"passkey"`
	}
	c, ok := a.sessionEtCorps(w, r, &b, maxJSON)
	if !ok {
		return
	}
	if err := a.c.FermerTelephone(c, b.Passkey); err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// fermerSite : site/close {} (session récente de l'app) → {}.
func (a compteAPI) fermerSite(w http.ResponseWriter, r *http.Request) {
	var b struct{}
	c, ok := a.sessionEtCorps(w, r, &b, maxJSON)
	if !ok {
		return
	}
	if err := a.c.FermerSite(c); err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}
