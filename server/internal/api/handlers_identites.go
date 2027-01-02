package api

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/compte"
)

// Identités ajoutées (conception docs/conception/specs/2026-12-25-identites-design.md §4.3), sans
// session : X-Shh-Session n'est jamais lue (TestIdentitesSansSession). s_boite, dans le corps, est la
// preuve de propriété et désigne l'identité ; inconnue ou échue : 404.

// creerIdentite : { jeton, permis, duree, ecriture: corpsEcriture } → { entree, age?, fin? } ; jeton « identité » ; permis
// de l'exercice en cours ; duree : 0 (fixe) ou 7 jours ; fin (jetable) : secondes depuis 1970. « Pris » dit l'existence d'un pseudo : même limite par
// connexion que sa vérification par un invité.
func (a annuaireAPI) creerIdentite(w http.ResponseWriter, r *http.Request) {
	if !a.lim.AllowPseudoAdresse(ipOf(r)) {
		writeLimit(w, a.lim.HeureRetry())
		return
	}
	var b struct {
		Ecriture corpsEcriture `json:"ecriture"`
		Jeton    string        `json:"jeton"`
		Permis   string        `json:"permis"`
		Duree    *int          `json:"duree"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	e, err1 := b.Ecriture.ecriture()
	j, err2 := b64.DecodeString(b.Jeton)
	p, err3 := b64.DecodeString(b.Permis)
	if errors.Join(err1, err2, err3) != nil || b.Duree == nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	entree, fin, err := a.a.CreerIdentite(e, *b.Duree, j, p)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	a.rendreEntree(w, e.IK, entree, fin)
}

// ecrireIdentite : { ecriture: corpsEcriture, jeton? } → { entree, age? } ; jeton « demande » exigé si la clé de
// demandes ou son jour changent.
func (a annuaireAPI) ecrireIdentite(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		Ecriture corpsEcriture `json:"ecriture"`
		Jeton    string        `json:"jeton"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	e, err1 := b.Ecriture.ecriture()
	j, err2 := b64.DecodeString(b.Jeton)
	if err1 != nil || err2 != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	entree, err := a.a.EcrireIdentite(e, j)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	a.rendreEntree(w, e.IK, entree, 0)
}

// keyPackagesIdentite : { s_boite, kps, dernier_recours } → {}.
func (a annuaireAPI) keyPackagesIdentite(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		SBoite  string   `json:"s_boite"`
		KPs     []string `json:"kps"`
		Dernier *int     `json:"dernier_recours"`
	}
	if err := a.lireGros(w, r, &b, maxKeyPackagesJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	sb, err1 := b32(b.SBoite)
	kps, err2 := decoderTous(b.KPs)
	if err1 != nil || err2 != nil || b.Dernier == nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	if err := a.a.PoserKeyPackagesIdentite(sb, kps, *b.Dernier); err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// prolongerIdentite : { s_boite, fois } → {} ; fois : 1 ; rejouable.
func (a annuaireAPI) prolongerIdentite(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		SBoite string `json:"s_boite"`
		Fois   int    `json:"fois"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	sb, err := b32(b.SBoite)
	if err != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	if err := a.a.ProlongerIdentite(sb, b.Fois); err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// supprimerIdentite : { s_boite } → {} ; cette identité seule ; inconnue : {} aussi (rejouable).
func (a annuaireAPI) supprimerIdentite(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		SBoite string `json:"s_boite"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	sb, err := b32(b.SBoite)
	if err == nil {
		err = a.a.SupprimerIdentite(sb)
	}
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// clesPermis : ?exercice= (celui en cours s'il manque) → { v, exercice, courant, fixe, jetable }, chacun { jour, spki, sig } :
// clés des permis de cet exercice, les mêmes pour tous ; 400 : pas payable.
func (a annuaireAPI) clesPermis(w http.ResponseWriter, r *http.Request) {
	x := compte.Exercice(a.now())
	if q := r.URL.Query(); q.Has("exercice") {
		var err error
		if x, err = strconv.ParseInt(q.Get("exercice"), 10, 32); err != nil {
			failAnnuaire(w, errBadRequest)
			return
		}
	}
	courant, l, err := a.a.ClesPermis(x)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	type cle struct {
		Jour string `json:"jour"`
		SPKI string `json:"spki"`
		Sig  string `json:"sig"`
	}
	ecrire := func(c annuaire.CleDuJour) cle {
		return cle{time.Unix(c.Jour, 0).UTC().Format(time.DateOnly), b64.EncodeToString(c.SPKI), b64.EncodeToString(c.Sig)}
	}
	writeJSON(w, http.StatusOK, struct {
		V        int   `json:"v"`
		Exercice int64 `json:"exercice"`
		Courant  int64 `json:"courant"`
		Fixe     cle   `json:"fixe"`
		Jetable  cle   `json:"jetable"`
	}{1, x, courant, ecrire(l[0]), ecrire(l[1])})
}

// permis : { exercice, fixe, jetable } (TokenRequest) → { fixe, jetable } (signatures aveugles). Session de l'app.
func (a annuaireAPI) permis(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Exercice int64  `json:"exercice"`
		Fixe     string `json:"fixe"`
		Jetable  string `json:"jetable"`
	}
	c, err := sessionAnnuaire(a.c, r, func() error { return lire(w, r, &b, maxJSON) })
	if err == nil {
		err = a.c.Attestee(c)
	}
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	reqs, err := decoderTous([]string{b.Fixe, b.Jetable})
	if err != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	s, err := a.a.EmettrePermis(r.Context(), c, b.Exercice, [2][]byte(reqs))
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Fixe    string `json:"fixe"`
		Jetable string `json:"jetable"`
	}{b64.EncodeToString(s[0]), b64.EncodeToString(s[1])})
}

// payerPermis : { s_boite, exercice, permis } → { exercice } : le dernier payé ; rejouable.
func (a annuaireAPI) payerPermis(w http.ResponseWriter, r *http.Request) {
	a.gestePermis(w, r, func(sb [32]byte, b corpsPermis) (any, error) {
		p, err := b64.DecodeString(b.Permis)
		if err != nil {
			return nil, errBadRequest
		}
		x, err := a.a.PayerPermis(sb, b.Exercice, p)
		return struct {
			Exercice int64 `json:"exercice"`
		}{x}, err
	})
}

// rendrePermis : { s_boite, exercice, demande } → { signature } ; rejouable avec la même demande.
func (a annuaireAPI) rendrePermis(w http.ResponseWriter, r *http.Request) {
	a.gestePermis(w, r, func(sb [32]byte, b corpsPermis) (any, error) {
		d, err := b64.DecodeString(b.Demande)
		if err != nil {
			return nil, errBadRequest
		}
		s, err := a.a.RendrePermis(r.Context(), sb, b.Exercice, d)
		return struct {
			Signature string `json:"signature"`
		}{b64.EncodeToString(s)}, err
	})
}

type corpsPermis struct {
	SBoite   string `json:"s_boite"`
	Exercice int64  `json:"exercice"`
	Permis   string `json:"permis"`
	Demande  string `json:"demande"`
}

func (a annuaireAPI) gestePermis(w http.ResponseWriter, r *http.Request, faire func([32]byte, corpsPermis) (any, error)) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b corpsPermis
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	sb, err := b32(b.SBoite)
	if err != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	v, err := faire(sb, b)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, v)
}
