package api

import (
	"net/http"
	"slices"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Gestes graves demandés depuis le site, réponse du téléphone (conception du compte par passkey §3.8).

// gestes : nom de chaque geste dans les routes, d'indice compte.Geste.
var gestes = []string{compte.GesteTelephone: "telephone", compte.GestePasskeyTelephone: "telephone_passkey", compte.GesteCode: "code",
	compte.GesteSupprimer: "supprimer", compte.GesteCle: "cle", compte.GesteAjout: "passkey_ajout", compte.GesteRetrait: "passkey_retrait"}

func gesteDe(nom string) compte.Geste {
	if nom == "" {
		return 0
	}
	return compte.Geste(max(slices.Index(gestes, nom), 0))
}

type demandeJSON struct {
	Geste  string `json:"geste"`
	Fin    int64  `json:"fin"`
	Accord bool   `json:"accord"`
	// Passkey : cred_id de celle à retirer ; vide pour les autres gestes.
	Passkey string `json:"passkey"`
}

func demandeDe(a *compte.Attente) *demandeJSON {
	if a == nil {
		return nil
	}
	return &demandeJSON{gestes[a.Geste], a.Fin, a.Accord, b64.EncodeToString([]byte(a.Passkey))}
}

// demander : request { geste, passkey } (session récente du site ; passkey : cred_id, pour passkey_retrait) → { demande } ; null : le geste peut se faire tout de suite.
func (a compteAPI) demander(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Geste   string `json:"geste"`
		Passkey string `json:"passkey"`
	}
	c, ok := a.sessionEtCorps(w, r, &b, maxJSON)
	if !ok {
		return
	}
	vise, err := b64.DecodeString(b.Passkey)
	if err != nil {
		failCompte(w, errBadRequest)
		return
	}
	d, err := a.c.Demander(c, gesteDe(b.Geste), vise)
	if err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Demande *demandeJSON `json:"demande"`
	}{demandeDe(d)})
}

// annuler : request/cancel {} (session récente du site) → {}.
func (a compteAPI) annuler(w http.ResponseWriter, r *http.Request) {
	var b struct{}
	c, ok := a.sessionEtCorps(w, r, &b, maxJSON)
	if !ok {
		return
	}
	if err := a.c.Annuler(c); err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// repondre : request/answer { geste, fin, accepter } (session de l'app, reauth de moins de 2 min) → {} ; geste et fin :
// la demande affichée ; une autre l'a remplacée : 404.
func (a compteAPI) repondre(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Geste    string `json:"geste"`
		Fin      int64  `json:"fin"`
		Passkey  string `json:"passkey"`
		Accepter *bool  `json:"accepter"`
	}
	c, ok := a.sessionEtCorps(w, r, &b, maxJSON)
	if !ok {
		return
	}
	vue, err := b64.DecodeString(b.Passkey)
	if err != nil || b.Accepter == nil {
		failCompte(w, errBadRequest)
		return
	}
	if err := a.c.Repondre(c, compte.Attente{Geste: gesteDe(b.Geste), Fin: b.Fin, Passkey: string(vue)}, *b.Accepter); err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// reauthCle : reauth/key { a_r } (session) → {} : la clé de récupération, seconde preuve ; 403 identifiants.
func (a compteAPI) reauthCle(w http.ResponseWriter, r *http.Request) {
	var b struct {
		AR string `json:"a_r"`
	}
	c, ok := a.sessionEtCorps(w, r, &b, maxJSON)
	if !ok {
		return
	}
	aR, err := b32(b.AR)
	if err == nil {
		err = a.c.ReauthCle(ipOf(r), c, aR)
	}
	clear(aR[:])
	if err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}
