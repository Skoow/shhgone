package api

import "net/http"

// Identités ajoutées (conception docs/conception/specs/2026-12-25-identites-design.md §4.3), sans
// session : X-Shh-Session n'est jamais lue (TestIdentitesSansSession). s_boite, dans le corps, est la
// preuve de propriété et désigne l'identité ; inconnue ou échue : 404.

// creerIdentite : { jeton, duree, ecriture: corpsEcriture } → { entree, fin? } ; jeton « identité » ;
// duree : 0 (fixe) ou 7 jours ; fin (jetable) : secondes depuis 1970. « Pris » dit
// l'existence d'un pseudo : même limite par connexion que sa vérification par un invité.
func (a annuaireAPI) creerIdentite(w http.ResponseWriter, r *http.Request) {
	if !a.lim.AllowPseudoAdresse(ipOf(r)) {
		writeLimit(w, a.lim.HeureRetry())
		return
	}
	var b struct {
		Ecriture corpsEcriture `json:"ecriture"`
		Jeton    string        `json:"jeton"`
		Duree    *int          `json:"duree"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	e, err1 := b.Ecriture.ecriture()
	j, err2 := b64.DecodeString(b.Jeton)
	if err1 != nil || err2 != nil || b.Duree == nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	entree, fin, err := a.a.CreerIdentite(e, *b.Duree, j)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Entree string `json:"entree"`
		Fin    int64  `json:"fin,omitempty"`
	}{b64.EncodeToString(entree), fin})
}

// ecrireIdentite : { ecriture: corpsEcriture, jeton? } → { entree } ; jeton « demande » exigé si la clé de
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
	writeJSON(w, http.StatusOK, struct {
		Entree string `json:"entree"`
	}{b64.EncodeToString(entree)})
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

// prolongerIdentite : { s_boite, fois } → {} ; fois : 1 à 3, dans l'ordre ; rejouable.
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
