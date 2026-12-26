package api

import (
	"crypto/rand"
	"database/sql"
	"path/filepath"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/paiement"
)

// envComptePaiement : compte et paiement branchés comme en production (brancherComptes : crochets
// des pass, D42-61).
func newEnvComptePaiement(t *testing.T) (envCompte, *paiement.Service) {
	t.Helper()
	e := newEnv(t, false, nil)
	ps, _ := servicePaiement(t, e)
	db, c, s := baseCompte(t, e, ps)
	e.h = newHandler(e.srv, htmlStatic(), Salons{Comptes: s, Paiement: ps})
	return envCompte{e, db, c, s}, ps
}

// serviceCompte : service du compte de test branché sur le paiement ps (crochets des pass).
func serviceCompte(t *testing.T, e *env, ps *paiement.Service) *compte.Service {
	t.Helper()
	_, _, s := baseCompte(t, e, ps)
	return s
}

func baseCompte(t *testing.T, e *env, ps *paiement.Service) (*sql.DB, compte.Cles, *compte.Service) {
	t.Helper()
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
	return db, c, s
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
// pass inconnu : 404, rien n'est gardé ; pass mal formé : 400 ; sans session : 401. Compte
// banni puis effacé : pass révoqué (plus de jetons) et lien effacé ; le pass d'un autre compte reste.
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
	// N° 14 du 6 décembre : le pass de « lea » ne passe pas à « zoe » (409), et inversement.
	if code, body := lierPassHTTP(e, autre.session, p); code != 409 || body != `{"error":"pass_autre_compte"}` {
		t.Fatal("pass repris par un autre compte :", code, body)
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
	if _, err := e.svc.Effacer(e.clk.Now().Add((compte.BlocageJours + 1) * 24 * time.Hour)); err != nil {
		t.Fatal(err)
	}
	if et, err := ps.EtatDe(p); err != nil || et.Etat != "revoquee" {
		t.Fatal("pass du banni :", et, err)
	}
	if o, _, err := ps.OffreActive(q); err != nil || o != 0 {
		t.Fatal("pass du banni encore actif", o, err)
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

// D42-65 : une commande exige la session d'un compte (401 compte_requis sinon, avant la preuve
// anti-robot, qui n'est pas consommée) ; le pass est rattaché au compte dès la commande
// (empreinte Q seule), puis révoqué avec le compte comme un pass rattaché par l'appareil.
func TestCommandeExigeUnCompteEtRattacheLePass(t *testing.T) {
	e, ps := newEnvComptePaiement(t)
	in := e.inscrire(t, remoteA, "lea")
	ep := envPaiement{e.env, nil}
	pass := passB64(7)
	corps := ep.preuve(t, corpsCommande, "")
	for _, h := range []map[string]string{{"X-Shh-Pass": pass}, {"X-Shh-Pass": pass, "X-Shh-Session": enc.EncodeToString(rnd(32))}} {
		expect(t, e.do(req{method: "POST", path: "/api/payment/order", hdr: h, body: corps}), 401, `{"error":"compte_requis"}`)
	}
	if n := compter(t, e, "comptes_pass"); n != 0 {
		t.Fatal("lien sans session :", n)
	}
	// Même preuve : pas consommée par les refus sans session.
	expect(t, e.do(req{method: "POST", path: "/api/payment/order", hdr: map[string]string{"X-Shh-Pass": pass, "X-Shh-Session": in.session}, body: corps}), 200, "")
	p, err := paiement.PassDe(pass)
	if err != nil {
		t.Fatal(err)
	}
	q := p.Empreinte()
	h, _ := enc.DecodeString(in.h)
	var x int
	if err := e.cdb.QueryRow(`SELECT count(*) FROM comptes_pass WHERE q=? AND h=?`, q[:], h).Scan(&x); err != nil || x != 1 {
		t.Fatal("pass non rattaché dès la commande", x, err)
	}
	// Suppression du compte : le lien part avec lui.
	expect(t, e.do(req{method: "POST", path: "/api/account/delete", hdr: sess(in.session), body: []byte(`{}`)}), 200, "")
	if n := compter(t, e, "comptes_pass"); n != 0 {
		t.Fatal("lien gardé :", n)
	}
	_ = ps
}
