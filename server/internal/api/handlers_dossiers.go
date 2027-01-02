package api

import (
	"errors"
	"net/http"
	"time"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/lecture"
	"github.com/skoow/shhdrop/server/internal/token"
)

// « Nous contacter » (conception docs/conception/specs/2027-01-02-nous-contacter-design.md) : session de l'app attestée, qui
// désigne seule le dossier. Ouvert avec les signalements : même clé du propriétaire.

// lireDossier : → {}, ou { numero, etat, jour, reponses: [{ jour, scelle }] } ; etat : attend, repondu ou ferme.
func (a annuaireAPI) lireDossier(w http.ResponseWriter, r *http.Request) {
	c, err := sessionAnnuaire(a.c, r, func() error { return nil })
	if err == nil {
		err = a.c.Attestee(c)
	}
	var d *annuaire.Dossier
	if err == nil {
		d, err = a.a.LireDossier(c)
	}
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	if d == nil {
		writeJSON(w, http.StatusOK, struct{}{})
		return
	}
	type reponse struct {
		Jour   int64  `json:"jour"`
		Scelle string `json:"scelle"`
	}
	l := make([]reponse, len(d.Reponses))
	for i, x := range d.Reponses {
		l[i] = reponse{x.Jour, b64.EncodeToString(x.Scelle)}
	}
	writeJSON(w, http.StatusOK, struct {
		Numero   string    `json:"numero"`
		Etat     string    `json:"etat"`
		Jour     int64     `json:"jour"`
		Reponses []reponse `json:"reponses"`
	}{lecture.EcrireNumero(d.Numero), [...]string{"attend", "repondu", "ferme"}[d.Etat], d.Jour, l})
}

// ecrireDossier : { texte, capture? } → { numero, envoi? } ; envoi : jeton de la capture, par PUT /api/reports/photos/0 ;
// absent : pas annoncée, ou pas de place. 409 attend : pas encore de réponse au message d'avant. Rejouable.
func (a annuaireAPI) ecrireDossier(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Texte   string `json:"texte"`
		Capture bool   `json:"capture"`
	}
	c, err := sessionAnnuaire(a.c, r, func() error { return a.lireGros(w, r, &b, maxTexteJSON) })
	if err == nil {
		err = a.c.Attestee(c)
	}
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	texte, err := secret(b.Texte, compte.TailleTexte)
	if err != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	n, p, err := a.a.EcrireDossier(c, texte, b.Capture)
	if errors.Is(err, annuaire.ErrDossiersPleins) {
		writeRetry(w, http.StatusServiceUnavailable, "busy", dossiersRetry)
		return
	}
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Numero string `json:"numero"`
		Envoi  string `json:"envoi,omitempty"`
	}{lecture.EcrireNumero(n), a.jetonPhoto(p)})
}

const dossiersRetry = 24 * time.Hour

// jetonPhoto : envoi des photos de numéro p ; vide : aucune.
func (a annuaireAPI) jetonPhoto(p [16]byte) string {
	if p == [16]byte{} {
		return ""
	}
	return a.sig.Issue(token.PhotoEnvoi, string(p[:]), a.now().Add(fichierTTL))
}
