package api

import (
	"net/http"

	"github.com/skoow/shhdrop/server/internal/attestation"
)

const (
	maxPreuve          = 16 << 10
	maxAttestationJSON = 24 << 10
)

// preuveJSON : attestation de l'app (D42-155), « apple » ou « google », preuve en base64url. Lue
// seulement par signup/finish et attest/finish, jamais gardée ni journalisée.
type preuveJSON struct {
	Sorte  string `json:"sorte"`
	Preuve string `json:"preuve"`
}

func (j *preuveJSON) lire() (*attestation.Preuve, error) {
	if j == nil || j.Sorte != "apple" && j.Sorte != "google" {
		return nil, errBadRequest
	}
	b, err := b64.DecodeString(j.Preuve)
	if err != nil || len(b) == 0 || len(b) > maxPreuve {
		return nil, errBadRequest
	}
	return &attestation.Preuve{Sorte: j.Sorte, Octets: b}, nil
}

// attestationDebut : {} → { jeton }, à attester dans les 15 min.
func (a compteAPI) attestationDebut(w http.ResponseWriter, r *http.Request) {
	var b struct{}
	c, ok := a.sessionEtCorps(w, r, &b)
	if !ok {
		return
	}
	j, err := a.c.AttestationDebut(c)
	if err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Jeton string `json:"jeton"`
	}{b64.EncodeToString(j[:])})
}

// attestationFin : { jeton, appareil, attestation } → 204 ; appareil : signature du jeton (D42-119).
func (a compteAPI) attestationFin(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Jeton       string        `json:"jeton"`
		Appareil    *appareilJSON `json:"appareil"`
		Attestation *preuveJSON   `json:"attestation"`
	}
	c, err := a.sessionPuis(r, func() error { return a.lireGros(w, r, &b, maxAttestationJSON) })
	if err != nil {
		failCompte(w, err)
		return
	}
	j, err1 := b32(b.Jeton)
	app, err2 := b.Appareil.lire()
	p, err3 := b.Attestation.lire()
	if err1 != nil || err2 != nil || err3 != nil {
		failCompte(w, errBadRequest)
		return
	}
	if err := a.c.AttestationFin(c, j, app, *p); err != nil {
		failCompte(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
