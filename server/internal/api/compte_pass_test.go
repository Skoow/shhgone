package api

import (
	"crypto/rand"
	"path/filepath"
	"testing"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/paiement"
)

// envComptePaiement : compte et paiement branchés comme en production (brancherComptes : crochets
// des pass, D42-61).
func newEnvComptePaiement(t *testing.T) (envCompte, *paiement.Service) {
	t.Helper()
	e := newEnv(t, false, nil)
	ps, _ := servicePaiement(t, e)
	db, err := compte.OuvrirBase(filepath.Join(e.dir, "comptes.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	var c compte.Cles
	rand.Read(c.Pseudo[:])
	s, err := compte.NewService(compte.Config{DB: db, Cles: c, Ceremonies: ceremoniesTest(t), Limites: e.srv.lim,
		Now: e.clk.Now, Max: 100, PassConnu: ps.Connu, RevoquerPass: ps.RevoquerEmpreinte})
	if err != nil {
		t.Fatal(err)
	}
	e.h = newHandler(e.srv, htmlStatic(), Salons{Comptes: s, Paiement: ps})
	return envCompte{e, db, c, s}, ps
}

func passOffert(t *testing.T, ps *paiement.Service) paiement.Pass {
	t.Helper()
	p, _, err := ps.Offrir(paiement.JoursOffertMois, "")
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func lierPassHTTP(e envCompte, session string, p paiement.Pass) (int, string) {
	w := e.do(req{method: "POST", path: "/api/account/pass", hdr: sess(session),
		body: mustJSON(map[string]any{"pass": enc.EncodeToString(p[:])})})
	return w.Code, w.Body.String()
}

// D42-61 : POST /api/account/pass rattache un pass payé au compte (empreinte Q seule, jamais P) ;
// pass inconnu : 404, rien n'est gardé ; pass mal formé : 400 ; sans session : 401. Bannir le
// compte révoque le pass (plus de jetons) et efface le lien ; le pass d'un autre compte reste.
func TestPassRattacheRevoqueAuBannissement(t *testing.T) {
	e, ps := newEnvComptePaiement(t)
	in := e.inscrire(t, remoteA, "lea")
	autre := e.inscrire(t, remoteB, "zoe")
	p, pz := passOffert(t, ps), passOffert(t, ps)
	if code, body := lierPassHTTP(e, in.session, p); code != 200 || body != `{}` {
		t.Fatal(code, body)
	}
	if code, _ := lierPassHTTP(e, autre.session, pz); code != 200 {
		t.Fatal(code)
	}
	var inconnu paiement.Pass
	rand.Read(inconnu[:])
	if code, _ := lierPassHTTP(e, in.session, inconnu); code != 404 {
		t.Fatal("pass inconnu :", code)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/pass", hdr: sess(in.session), body: []byte(`{"pass":"court"}`)}), 400, "")
	expect(t, e.do(req{method: "POST", path: "/api/account/pass", body: mustJSON(map[string]any{"pass": enc.EncodeToString(p[:])})}), 401, "")
	q := p.Empreinte()
	if n := compter(t, e, "comptes_pass"); n != 2 {
		t.Fatal("liens :", n)
	}
	var x int
	if err := e.cdb.QueryRow(`SELECT count(*) FROM comptes_pass WHERE q=?`, q[:]).Scan(&x); err != nil || x != 1 {
		t.Fatal("empreinte Q non gardée", err)
	}
	h, _ := enc.DecodeString(in.h)
	if _, err := e.svc.Bannir([16]byte(h), 6); err != nil {
		t.Fatal(err)
	}
	if et, err := ps.EtatDe(p); err != nil || et.Etat != "revoquee" {
		t.Fatal("pass du banni :", et, err)
	}
	if k, _, err := ps.Prendre(p, 1); err != nil || k != 0 {
		t.Fatal("jetons encore émis pour le pass du banni")
	}
	if et, err := ps.EtatDe(pz); err != nil || et.Etat != "payee" {
		t.Fatal("pass d'un autre compte touché :", et, err)
	}
	if n := compter(t, e, "comptes_pass"); n != 1 {
		t.Fatal("lien du banni gardé :", n)
	}
}

// Suppression du compte par la personne (D42-61) : le pass rattaché est révoqué (offre perdue),
// puis le lien est effacé avec le compte.
func TestPassRevoqueALaSuppression(t *testing.T) {
	e, ps := newEnvComptePaiement(t)
	in := e.inscrire(t, remoteA, "lea")
	p := passOffert(t, ps)
	if code, _ := lierPassHTTP(e, in.session, p); code != 200 {
		t.Fatal(code)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/delete", hdr: sess(in.session), body: []byte(`{}`)}), 200, "")
	if et, err := ps.EtatDe(p); err != nil || et.Etat != "revoquee" {
		t.Fatal("pass après la suppression :", et, err)
	}
	if n := compter(t, e, "comptes_pass"); n != 0 {
		t.Fatal("lien gardé :", n)
	}
}
