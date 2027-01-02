package api

import (
	"context"
	"errors"
	"net/http"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/segments"
	"github.com/skoow/shhdrop/server/internal/token"
)

// Moments publics (D42-292 ; conception docs/conception/specs/2026-12-31-moments-publics-design.md), sans session :
// X-Shh-Session n'est jamais lue. Routes enregistrées seulement si l'annuaire les ouvre.

// publierMoment : { ik, m, sorte, morceaux, jour, empreinte, sig, geste, jetons? } → { jeton } des segments à envoyer. jetons :
// jetons d'espace, 41 au plus. 409 full : plus de place au serveur ; 409 espace, manque : il faut ce nombre de jetons de plus.
func (a annuaireAPI) publierMoment(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		IK        string   `json:"ik"`
		M         string   `json:"m"`
		Sorte     uint8    `json:"sorte"`
		Morceaux  int      `json:"morceaux"`
		Jour      uint32   `json:"jour"`
		Empreinte string   `json:"empreinte"`
		Sig       string   `json:"sig"`
		Geste     string   `json:"geste"`
		Jetons    []string `json:"jetons"`
	}
	if err := a.lireGros(w, r, &b, maxRenduJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	ik, err1 := secret(b.IK, 32)
	m, err2 := secret(b.M, 16)
	empreinte, err3 := secret(b.Empreinte, 32)
	sig, err4 := secret(b.Sig, 64)
	geste, err5 := secret(b.Geste, 64)
	jetons, err6 := decoderTous(b.Jetons)
	if errors.Join(err1, err2, err3, err4, err5, err6) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	rendre, ok := a.lim.AllowPlaceFichiers(ipOf(r))(segments.TotalSize(min(max(b.Morceaux, 0), boites.MorceauxMax)))
	if !ok {
		failAnnuaire(w, annuaire.ErrMomentsPleins)
		return
	}
	err := a.a.PublierMoment(annuaire.Moment{IK: [32]byte(ik), M: [16]byte(m), Sorte: b.Sorte, Morceaux: b.Morceaux, Jour: b.Jour,
		Empreinte: [32]byte(empreinte), Sig: [64]byte(sig)}, [64]byte(geste), jetons...)
	if err != nil {
		rendre()
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Jeton string `json:"jeton"`
	}{a.sig.Issue(token.MomentEnvoi, string(m), a.now().Add(fichierTTL))})
}

func (a annuaireAPI) envoyerMoment(w http.ResponseWriter, r *http.Request) {
	a.recevoirSegment(w, r, token.MomentEnvoi, a.a.EnvoiMoment, a.a.RecevoirMoment)
}

func (a annuaireAPI) lireMoment(w http.ResponseWriter, r *http.Request) {
	a.servirSegment(w, r, token.MomentLecture, func(ctx context.Context, sujet string, n int) (*segments.Lecture, error) {
		return a.a.LireMoment(ctx, [32]byte([]byte(sujet)), n)
	})
}

// listerMoments : { fenetre, ik } → { moments }, chacun avec son énoncé signé, sa fin (secondes) et son jeton de lecture.
func (a annuaireAPI) listerMoments(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Fenetre string `json:"fenetre"`
		IK      string `json:"ik"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	fen, err1 := secret(b.Fenetre, 16)
	ik, err2 := secret(b.IK, 32)
	if errors.Join(err1, err2) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	l, err := a.a.MomentsDe([16]byte(fen), [32]byte(ik))
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	type moment struct {
		M         string `json:"m"`
		Sorte     uint8  `json:"sorte"`
		Morceaux  int    `json:"morceaux"`
		Jour      uint32 `json:"jour"`
		Empreinte string `json:"empreinte"`
		Sig       string `json:"sig"`
		Fin       int64  `json:"fin"`
		Jeton     string `json:"jeton"`
	}
	out, exp := make([]moment, len(l)), a.now().Add(fichierTTL)
	for i, x := range l {
		d := annuaire.DroitMoment(x.M)
		out[i] = moment{b64.EncodeToString(x.M[:]), x.Sorte, x.Morceaux, x.Jour, b64.EncodeToString(x.Empreinte[:]), b64.EncodeToString(x.Sig[:]),
			x.Fin * 3600, a.sig.Issue(token.MomentLecture, string(d[:]), exp)}
	}
	writeJSON(w, http.StatusOK, struct {
		Moments []moment `json:"moments"`
	}{out})
}

// gesteMoment : { ik, m, jour, texte, sig, capture } ; champs absents : vides, refusés par le service s'ils manquent.
func (a annuaireAPI) gesteMoment(w http.ResponseWriter, r *http.Request) (g annuaire.GesteMoment, capture, ok bool) {
	if !a.limiteConnexion(w, r) {
		return g, false, false
	}
	var b struct {
		IK      string `json:"ik"`
		M       string `json:"m"`
		Jour    uint32 `json:"jour"`
		Texte   string `json:"texte"`
		Sig     string `json:"sig"`
		Capture bool   `json:"capture"`
	}
	if err := a.lireGros(w, r, &b, maxTexteJSON); err != nil {
		failAnnuaire(w, err)
		return g, false, false
	}
	ik, err1 := secret(b.IK, 32)
	sig, err2 := secret(b.Sig, 64)
	err := errors.Join(err1, err2)
	if b.M != "" {
		m, e := secret(b.M, 16)
		if err = errors.Join(err, e); e == nil {
			g.M = [16]byte(m)
		}
	}
	if b.Texte != "" {
		var e error
		g.Texte, e = secret(b.Texte, compte.TailleTexte)
		err = errors.Join(err, e)
	}
	if err != nil {
		failAnnuaire(w, errBadRequest)
		return g, false, false
	}
	g.IK, g.Jour, g.Sig = [32]byte(ik), b.Jour, [64]byte(sig)
	return g, b.Capture, true
}

// mesMoments : → { moments } de l'auteur ; vues : ouvertures, pas personnes ; motif : 0 tant que le Moment est servi.
func (a annuaireAPI) mesMoments(w http.ResponseWriter, r *http.Request) {
	g, _, ok := a.gesteMoment(w, r)
	if !ok {
		return
	}
	l, err := a.a.MesMoments(g)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	type moment struct {
		M            string `json:"m"`
		Etat         string `json:"etat"`
		Motif        int    `json:"motif"`
		Contestation string `json:"contestation"`
		Fin          int64  `json:"fin"`
		Vues         int64  `json:"vues"`
	}
	out := make([]moment, len(l))
	for i, x := range l {
		out[i] = moment{b64.EncodeToString(x.M[:]), [...]string{"visible", "masque", "visible", "retire"}[x.Etat], x.Motif,
			[...]string{"", "attend", "repondue"}[x.Contestation], x.Fin * 3600, x.Vues}
	}
	writeJSON(w, http.StatusOK, struct {
		Moments []moment `json:"moments"`
	}{out})
}

func (a annuaireAPI) supprimerMoment(w http.ResponseWriter, r *http.Request) {
	g, _, ok := a.gesteMoment(w, r)
	if !ok {
		return
	}
	if err := a.a.SupprimerMoment(g); err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// contesterMoment : → {}, ou { envoi } : jeton de la capture annoncée, par PUT /api/reports/photos/0.
func (a annuaireAPI) contesterMoment(w http.ResponseWriter, r *http.Request) {
	g, capture, ok := a.gesteMoment(w, r)
	if !ok {
		return
	}
	p, err := a.a.ContesterMoment(g, capture)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	a.rendreEnvoi(w, p)
}

// signalerMoment : { jeton, m, auteur, jour, motif, sig } → {} ; déjà signalé, ou plus servi : même réponse, jeton dépensé.
func (a annuaireAPI) signalerMoment(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		Jeton  string `json:"jeton"`
		M      string `json:"m"`
		Auteur string `json:"auteur"`
		Jour   uint32 `json:"jour"`
		Motif  uint8  `json:"motif"`
		Sig    string `json:"sig"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	jeton, err1 := b64.DecodeString(b.Jeton)
	m, err2 := secret(b.M, 16)
	auteur, err3 := secret(b.Auteur, 32)
	sig, err4 := secret(b.Sig, 64)
	if errors.Join(err1, err2, err3, err4) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	if err := a.a.SignalerMoment(annuaire.SignalementMoment{M: [16]byte(m), Auteur: [32]byte(auteur), Jour: b.Jour, Motif: b.Motif,
		Sig: [64]byte(sig)}, jeton); err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}
