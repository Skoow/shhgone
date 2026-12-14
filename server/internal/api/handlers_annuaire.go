package api

import (
	"errors"
	"net/http"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/compte"
)

// Routes de l'annuaire écrites par le compte connecté (conception de la messagerie §6 ; plan de
// l'étape 1, tâche 5), enregistrées seulement avec SHH_COMPTES=1 (sinon la 404 uniforme des
// routes inconnues). JSON strict, sans `null` ; octets en base64url sans bourrage de longueur
// exacte. Le pseudo affiché n'est que comparé aux empreintes du compte, jamais gardé ; l'entrée
// signée est rendue, jamais gardée. Recherche, jetons et route du QR : tâche 6.

type annuaireAPI struct {
	*server
	c *compte.Service
	a *annuaire.Service
}

// maxKeyPackagesJSON : 20 KeyPackages de 4 Kio au plus en base64url (5 462 caractères chacun),
// plus les clés et la marge.
const maxKeyPackagesJSON = 128 << 10

func (a annuaireAPI) routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/directory/key", a.cle)
	mux.HandleFunc("PUT /api/directory/entry", a.ecrire)
	mux.HandleFunc("DELETE /api/directory/entry", a.effacer)
	mux.HandleFunc("POST /api/directory/keypackages", a.keyPackages)
}

// session : la session du compte (X-Shh-Session, lue seulement par handlers_compte.go).
func (a annuaireAPI) session(r *http.Request) (compte.Courante, error) {
	return sessionAnnuaire(a.c, r)
}

// failAnnuaire : erreurs propres à l'annuaire, puis celles du compte (failCompte).
func failAnnuaire(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, compte.ErrPseudoAutre):
		// Le pseudo envoyé n'est pas (ou plus) celui du compte : l'appareil relit son pseudo.
		writeErr(w, http.StatusConflict, "pseudo")
	case errors.Is(err, annuaire.ErrBoitePrise):
		writeErr(w, http.StatusConflict, "boite_prise")
	case errors.Is(err, annuaire.ErrSansEntree):
		writeErr(w, http.StatusNotFound, "not_found")
	default:
		failCompte(w, err)
	}
}

// cle : { cle } : clé publique Ed25519 qui signe les entrées (sans session : publique).
func (a annuaireAPI) cle(w http.ResponseWriter, _ *http.Request) {
	c := a.a.Cle()
	writeJSON(w, http.StatusOK, struct {
		Cle string `json:"cle"`
	}{b64.EncodeToString(c[:])})
}

// niveau : « trouvable », « code » ou « introuvable » (0 : inconnu).
func niveau(s string) annuaire.Niveau {
	switch s {
	case "trouvable":
		return annuaire.Trouvable
	case "code":
		return annuaire.AvecCode
	case "introuvable":
		return annuaire.Introuvable
	}
	return 0
}

// ecrire : { pseudo, ik, cle_demandes, cert_cle, boite, niveau, code? } → { entree } (entrée
// signée du jour du serveur ; niveau « trouvable », « code » (code : 4 chiffres) ou
// « introuvable »).
func (a annuaireAPI) ecrire(w http.ResponseWriter, r *http.Request) {
	c, err := a.session(r)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	var b struct {
		Pseudo      string  `json:"pseudo"`
		IK          string  `json:"ik"`
		CleDemandes string  `json:"cle_demandes"`
		CertCle     string  `json:"cert_cle"`
		Boite       string  `json:"boite"`
		Niveau      string  `json:"niveau"`
		Code        *string `json:"code"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	n := niveau(b.Niveau)
	ik, err1 := secret(b.IK, 32)
	cle, err2 := secret(b.CleDemandes, annuaire.TailleCleDemandes)
	cert, err3 := secret(b.CertCle, 64)
	boite, err4 := secret(b.Boite, 16)
	if n == 0 || errors.Join(err1, err2, err3, err4) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	e := annuaire.Ecriture{Pseudo: []byte(b.Pseudo), IK: [32]byte(ik), CleDemandes: cle, CertCle: [64]byte(cert),
		Boite: [16]byte(boite), Niveau: n}
	if b.Code != nil {
		e.Code = []byte(*b.Code)
	}
	entree, err := a.a.EcrireEntree(c.H, e)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Entree string `json:"entree"`
	}{b64.EncodeToString(entree)})
}

// effacer : {} ; l'entrée du compte et ses KeyPackages (sans entrée : rien, 200).
func (a annuaireAPI) effacer(w http.ResponseWriter, r *http.Request) {
	c, err := a.session(r)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	if err := a.a.EffacerEntree(c.H); err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// keyPackages : { kps: [1 à 20 KeyPackages MLS], dernier_recours: rang } → {} ; remplace les
// KeyPackages publiés du compte (entrée exigée, sinon 404).
func (a annuaireAPI) keyPackages(w http.ResponseWriter, r *http.Request) {
	c, err := a.session(r)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	var b struct {
		KPs     []string `json:"kps"`
		Dernier *int     `json:"dernier_recours"`
	}
	if err := a.lireGros(w, r, &b, maxKeyPackagesJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	if b.Dernier == nil || len(b.KPs) < 1 || len(b.KPs) > compte.KPMax {
		failAnnuaire(w, errBadRequest)
		return
	}
	kps := make([][]byte, len(b.KPs))
	for i, s := range b.KPs {
		// Tailles vérifiées par PoserKeyPackages (le corps est déjà borné).
		if kps[i], err = b64.DecodeString(s); err != nil {
			failAnnuaire(w, errBadRequest)
			return
		}
	}
	if err := a.a.PoserKeyPackages(c.H, kps, *b.Dernier); err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}
