package api

import (
	"net/http"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Appareil connu (D42-119 ; conception du compte par passkey §3.7).

// appareilJSON : clé publique d'appareil (65 octets) et signature du défi (64), en base64url ;
// exigé par signup/finish, signin/finish et recovery.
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

// attendre : device/wait { jeton } → 202 { attente, fin } ; 200, la réponse de la connexion ;
// 403 appareil_refuse.
func (a compteAPI) attendre(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Jeton string `json:"jeton"`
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
	ov, err := a.c.Attendre(j)
	if err != nil {
		failCompte(w, err)
		return
	}
	ecrireOuverture(w, ov)
}

// repondre : device/answer { accepter } (session ; récente pour accepter) → {}.
func (a compteAPI) repondre(w http.ResponseWriter, r *http.Request) {
	c, err := a.session(r)
	if err != nil {
		failCompte(w, err)
		return
	}
	var b struct {
		Accepter *bool `json:"accepter"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failCompte(w, err)
		return
	}
	if b.Accepter == nil {
		failCompte(w, errBadRequest)
		return
	}
	if err := a.c.Repondre(c, *b.Accepter); err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// demandeJSON : la demande d'un nouvel appareil dans GET /api/account (null : aucune).
type demandeJSON struct {
	Sorte string `json:"sorte"` // « passkey » ou « cle »
	Fin   int64  `json:"fin"`
}

func demandeDe(d *compte.DemandeVue) *demandeJSON {
	if d == nil {
		return nil
	}
	s := "passkey"
	if d.ParRecup {
		s = "cle"
	}
	return &demandeJSON{s, d.Fin}
}
