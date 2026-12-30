package api

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/netip"

	"github.com/skoow/shhdrop/server/internal/captcha"
	"github.com/skoow/shhdrop/server/internal/token"
)

// saltID lie un jeton shown_at à un seul défi : 128 bits de SHA-256 du sel ALTCHA.
func saltID(salt string) string {
	h := sha256.Sum256([]byte(salt))
	return hex.EncodeToString(h[:16])
}

// altchaSalt extrait le sel d'une solution ALTCHA (vérifiée ensuite par captcha.Verify).
func altchaSalt(payload string) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(payload)
	var p struct {
		Salt string `json:"salt"`
	}
	if err != nil || json.Unmarshal(raw, &p) != nil || p.Salt == "" {
		return "", errBadRequest
	}
	return p.Salt, nil
}

// GET /api/captcha : défi ALTCHA + jeton signé de l'heure d'affichage (valable captchaTTL),
// lié à ce défi : un shown_at ne sert qu'une fois, puisque le défi est à usage unique.
func (s *server) captcha(w http.ResponseWriter, r *http.Request) {
	ch, err := s.cap.Challenge(ipOf(r))
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		captcha.Challenge
		ShownAt string `json:"shown_at"`
	}{ch, s.sig.Issue(token.CaptchaShown, saltID(ch.Salt), 0, s.svc.Now().Add(captchaTTL))})
}

// antiRobot vérifie la preuve anti-robot d'une requête (création, inscription, connexion, récupération) et consomme le
// défi. shown_at ne vient que d'un jeton signé, lié au sel du défi résolu ; absent, invalide,
// expiré ou d'un autre défi → errBadRequest ; solution fausse, trop rapide ou champ piège
// rempli → captcha.ErrInvalid.
func (s *server) antiRobot(alt, shownAt, hp string, ip netip.Addr) error {
	salt, err := altchaSalt(alt)
	if err != nil {
		return err
	}
	_, exp, err := s.sig.CheckExp(shownAt, token.CaptchaShown, saltID(salt))
	if err != nil || exp.IsZero() {
		return errBadRequest
	}
	return s.cap.Verify(alt, ip, hp, exp.Add(-captchaTTL))
}
