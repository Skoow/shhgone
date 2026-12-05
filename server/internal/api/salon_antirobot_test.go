package api

import (
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/paiement"
)

// D42-100 : la preuve anti-robot (ALTCHA) est exigée pour toute création de salon, offres
// payantes comprises : un compte Pro sans preuve, ou avec une preuve fausse, reçoit 400 et rien
// n'est créé ; avec une preuve, la création passe.
func TestSalonPayantSansAntiRobot(t *testing.T) {
	e, ps := newEnvSalonCompteAvec(t, true)
	in := e.inscrire(t, remoteA, "lea")
	p, _, err := ps.Offrir(paiement.JoursOffertAn, "")
	if err != nil {
		t.Fatal(err)
	}
	if code, body := lierPassHTTP(e.envCompte, in.session, p); code != 200 {
		t.Fatal("pass :", code, body)
	}
	k := newKeys()
	h := k.createHdr()
	h["X-Shh-Session"] = in.session
	for _, alt := range [][2]string{{"", ""}, {"%%%", "x"}} {
		w := e.do(req{method: "POST", path: "/api/rooms", hdr: h, remote: remoteA, body: mustJSON(k.salonBody(4, alt[0], alt[1]))})
		if w.Code != 400 || strings.TrimSpace(w.Body.String()) != badRequest {
			t.Fatal("sans preuve :", w.Code, w.Body.String())
		}
	}
	var n int
	if err := e.db.QueryRow(`SELECT count(*) FROM salons`).Scan(&n); err != nil || n != 0 {
		t.Fatal("salon créé sans preuve :", n, err)
	}
	if code, body := e.creerAvec(t, k, in.session, remoteA, 4); code != 201 {
		t.Fatal("avec preuve :", code, body)
	}
}
