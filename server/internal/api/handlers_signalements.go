package api

import (
	"errors"
	"net/http"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/token"
)

// Signalements et blocages (D42-208 ; conception docs/conception/specs/2026-12-31-blocages-design.md), sans session :
// X-Shh-Session n'est jamais lue. Une personne est désignée par sa clé d'identité, prouvée par sa signature. Routes
// enregistrées seulement si l'annuaire les ouvre.

// maxTexteJSON : un texte scellé en base64url (21 846 caractères), les clés, les signatures et le jeton.
const maxTexteJSON = 32 << 10

// signaler : { jeton, vise, auteur, jour_parle, parle, jour, motif, texte, sig, photos } → {}, ou { envoi } : jeton des photos à envoyer, si elles sont
// annoncées et prises ; une publication de canal : canal (sa
// preuve) à la place de jour_parle et parle. Déjà signalée par la même personne, ou
// inconnue : même réponse, jeton dépensé.
func (a annuaireAPI) signaler(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		Jeton     string `json:"jeton"`
		Vise      string `json:"vise"`
		Auteur    string `json:"auteur"`
		JourParle uint32 `json:"jour_parle"`
		Parle     string `json:"parle"`
		Canal     string `json:"canal"`
		Jour      uint32 `json:"jour"`
		Motif     uint8  `json:"motif"`
		Texte     string `json:"texte"`
		Sig       string `json:"sig"`
		Photos    uint8  `json:"photos"`
	}
	if err := a.lireGros(w, r, &b, maxTexteJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	jeton, err1 := b64.DecodeString(b.Jeton)
	vise, err2 := secret(b.Vise, 32)
	auteur, err3 := secret(b.Auteur, 32)
	s := annuaire.Signalement{JourParle: b.JourParle, Jour: b.Jour, Motif: b.Motif, Photos: b.Photos}
	var err4 error
	if b.Canal != "" {
		s.Canal, err4 = secret(b.Canal, annuaire.TaillePreuveCanal)
	} else {
		var parle []byte
		parle, err4 = secret(b.Parle, 64)
		copy(s.Parle[:], parle)
	}
	texte, err5 := secret(b.Texte, compte.TailleTexte)
	sig, err6 := secret(b.Sig, 64)
	if errors.Join(err1, err2, err3, err4, err5, err6) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	s.Vise, s.Auteur, s.Sig, s.Texte = [32]byte(vise), [32]byte(auteur), [64]byte(sig), texte
	p, err := a.a.Signaler(s, jeton)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	a.rendreEnvoi(w, p)
}

// rendreEnvoi : {}, ou { envoi } si des photos de numéro p sont attendues.
func (a annuaireAPI) rendreEnvoi(w http.ResponseWriter, p [16]byte) {
	writeJSON(w, http.StatusOK, struct {
		Envoi string `json:"envoi,omitempty"`
	}{a.jetonPhoto(p)})
}

func (a annuaireAPI) envoyerPhoto(w http.ResponseWriter, r *http.Request) {
	a.recevoirSegment(w, r, token.PhotoEnvoi, func([16]byte) (bool, error) { return true, nil }, a.a.RecevoirPhoto)
}

// lireLimite : { ik, jour, sig } → {} sans blocage, ou { niveau, motif, debut, fin, etat, contestation }. Jamais qui a signalé, ni
// combien.
func (a annuaireAPI) lireLimite(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		IK   string `json:"ik"`
		Jour uint32 `json:"jour"`
		Sig  string `json:"sig"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	ik, err1 := secret(b.IK, 32)
	sig, err2 := secret(b.Sig, 64)
	if errors.Join(err1, err2) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	l, err := a.a.LireLimite([32]byte(ik), b.Jour, [64]byte(sig))
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	if l == nil {
		writeJSON(w, http.StatusOK, struct{}{})
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Niveau       int    `json:"niveau"`
		Motif        int    `json:"motif"`
		Debut        int64  `json:"debut"`
		Fin          int64  `json:"fin"`
		Etat         string `json:"etat"`
		Contestation string `json:"contestation"`
	}{l.Niveau, l.Motif, l.Debut, l.Fin, [...]string{"en_cours", "a_decider", "leve", "garde", "banni"}[l.Etat],
		[...]string{"", "attend", "repondue"}[l.Contestation]})
}

// contester : { ik, jour, texte, sig } → {} ; une fois par blocage (409 deja_contestee) ; aucun blocage, ou levé : 404.
func (a annuaireAPI) contester(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		IK    string `json:"ik"`
		Jour  uint32 `json:"jour"`
		Texte string `json:"texte"`
		Sig   string `json:"sig"`
	}
	if err := a.lireGros(w, r, &b, maxTexteJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	ik, err1 := secret(b.IK, 32)
	texte, err2 := secret(b.Texte, compte.TailleTexte)
	sig, err3 := secret(b.Sig, 64)
	if errors.Join(err1, err2, err3) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	if err := a.a.Contester([32]byte(ik), b.Jour, texte, [64]byte(sig)); err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}
