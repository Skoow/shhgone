package api

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/paiement"
)

// prestTest : prestataire factice (le paquet paiement teste OxaPay lui-même, oxapay_test.go) ;
// se présente comme OxaPay (D42-54 : webhook « oxapay ») et garde l'en-tête et le corps reçus.
type prestTest struct {
	svc     *paiement.Service
	url     string
	errC    error
	errL    error
	evs     []paiement.Evenement
	vuH     http.Header
	vuCorps []byte
	vu      []paiement.Demande
	lus     int // appels de Lire
}

func (p *prestTest) Moyen() paiement.Moyen { return paiement.Crypto }
func (p *prestTest) Nom() string           { return "oxapay" }
func (p *prestTest) Origines() []string    { return []string{"https://paie.example/"} }
func (p *prestTest) Creer(_ context.Context, d paiement.Demande) (paiement.Session, error) {
	p.vu = append(p.vu, d)
	return paiement.Session{URL: p.url}, p.errC
}
func (p *prestTest) Lire(_ context.Context, h http.Header, corps []byte) ([]paiement.Evenement, error) {
	p.vuH, p.vuCorps = h, corps
	p.lus++
	return p.evs, p.errL
}

type envPaiement struct {
	*env
	p *prestTest
}

// newEnvPaiement : paiement et compte branchés (une commande exige une session, D42-65) ; un
// compte de test est inscrit et sa session part d'office avec chaque commande (env.do).
func newEnvPaiement(t *testing.T) envPaiement {
	t.Helper()
	e := newEnv(t, false, nil)
	s, p := servicePaiement(t, e)
	cs := serviceCompte(t, e, s)
	e.h = newHandler(e.srv, htmlStatic(), Salons{Paiement: s, Comptes: cs})
	in := envCompte{e, nil, compte.Cles{}, cs}.inscrire(t, remoteC, "acheteur")
	e.sessionCommande = in.session
	return envPaiement{e, p}
}

// servicePaiement : service de paiement de test (prestataire factice, base dans e.dir).
func servicePaiement(t *testing.T, e *env) (*paiement.Service, *prestTest) {
	t.Helper()
	db, err := paiement.OuvrirBase(filepath.Join(e.dir, "paiements.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	p := &prestTest{url: "https://paie.example/i/1"}
	s, err := paiement.NewService(paiement.Config{DB: db, Now: e.clk.Now, Origine: "https://shhgone.test", Emetteur: "shhgone.test",
		Prestataires: []paiement.Prestataire{p}})
	if err != nil {
		t.Fatal(err)
	}
	p.svc = s
	return s, p
}

// webhook : un webhook du prestataire factice, par la route (POST /api/payment/webhook/oxapay).
func (e envPaiement) webhook(corps []byte) *httptest.ResponseRecorder {
	return e.do(req{method: "POST", path: "/api/payment/webhook/oxapay", body: corps})
}

// crediter : webhook accepté (événements e.p.evs appliqués) : 200 « ok », réponse exigée par
// OxaPay.
func (e envPaiement) crediter(t *testing.T, corps []byte) {
	t.Helper()
	expect(t, e.webhook(corps), 200, "ok")
}

func passB64(n byte) string { return base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{n}, 32)) }

// remoteC : adresse de l'inscription du compte de test des commandes (newEnvPaiement).
const remoteC = "198.51.100.3:1"

const corpsCommande = `{"offre":"plus","jours":30,"moyen":"crypto","renonciation":true}`

// preuve : corps de commande avec une preuve anti-robot fraîche.
func (e envPaiement) preuve(t *testing.T, corps, remote string) []byte {
	t.Helper()
	alt, shown := e.captchaFor(t, remote)
	return []byte(strings.TrimSuffix(corps, "}") + `,"altcha":"` + alt + `","hp":"","shown_at":"` + shown + `"}`)
}

// Paiement fermé : l'offre répond 200 sans moyen (plus de 404 dans la console
// du navigateur) ; toutes les autres routes restent la 404 uniforme.
func TestPaiementDesactive(t *testing.T) {
	e := newEnv(t, false, nil)
	// Ni liste de pays ni TVA (D42-45) : corps exact.
	expect(t, e.do(req{method: "GET", path: "/api/payment"}), 200, `{"v":1,"moyens":[],"vente":"bientot","bientot":[]}`)
	for _, r := range []req{{method: "POST", path: "/api/payment/order", body: []byte(corpsCommande)},
		{method: "POST", path: "/api/payment/status", hdr: map[string]string{"X-Shh-Pass": passB64(1)}},
		{method: "POST", path: "/api/payment/revoke", hdr: map[string]string{"X-Shh-Pass": passB64(1)}},
		{method: "POST", path: "/api/payment/cancel", hdr: map[string]string{"X-Shh-Pass": passB64(1)}},
		{method: "POST", path: "/api/payment/webhook/oxapay", body: []byte(`{}`)}, {method: "GET", path: "/api/payment/tokens/keys"}} {
		expect(t, e.do(r), 404, `{"error":"not_found"}`)
	}
}

func TestPaiementOffre(t *testing.T) {
	e := newEnvPaiement(t)
	w := e.do(req{method: "GET", path: "/api/payment"})
	m := jsonOf(t, w)
	if w.Code != 200 || m["v"] != 1.0 || len(m["moyens"].([]any)) != 1 || m["moyens"].([]any)[0] != "crypto" || m["vente"] != "ouverte" ||
		!strings.Contains(w.Body.String(), `"bientot":[]`) {
		t.Fatal(w.Code, w.Body.String())
	}
	// D42-45 : plus de liste de pays ; D42-53 : plus de régime ni de taux de TVA (franchise en
	// base, aucun réglage). Corps exact : aucun autre champ.
	if _, ok := m["pays"]; ok || strings.Contains(w.Body.String(), "pays") {
		t.Fatal("pays dans l'offre :", w.Body.String())
	}
	if b := strings.TrimSuffix(w.Body.String(), "\n"); b != `{"v":1,"moyens":["crypto"],"vente":"ouverte","bientot":[]}` {
		t.Fatal(w.Body.String())
	}
	// Plus aucune trace d'un moyen retiré ni d'un abonnement dans l'offre (D42-44).
	if b := w.Body.String(); strings.Contains(b, "carte") || strings.Contains(b, "renouvel") {
		t.Fatal(b)
	}
}

func TestPaiementCommandeEtEtat(t *testing.T) {
	e := newEnvPaiement(t)
	hp := map[string]string{"X-Shh-Pass": passB64(1)}
	w := e.do(req{method: "POST", path: "/api/payment/order", hdr: hp, body: e.preuve(t, corpsCommande, "")})
	if w.Code != 200 || w.Body.String() != `{"url":"https://paie.example/i/1"}` {
		t.Fatal(w.Code, w.Body.String())
	}
	// Commande sans pays (D42-45) : le prestataire reçoit le prix du catalogue, sans TVA (D42-53).
	if len(e.p.vu) != 1 || e.p.vu[0].Montant != 1000 {
		t.Fatalf("%+v", e.p.vu)
	}
	// Le pass ne part pas au prestataire, ni dans la réponse.
	if strings.Contains(w.Body.String(), passB64(1)) {
		t.Fatal("pass recopié")
	}
	w = e.do(req{method: "POST", path: "/api/payment/status", hdr: hp})
	if w.Code != 200 || w.Body.String() != `{"v":1,"etat":"attente","offre":"plus","fin":null,"droits":[]}` {
		t.Fatal(w.Code, w.Body.String())
	}
	// Webhook confirmé : payée, fin dans 30 jours, droits.
	c := e.p.vu[0].Commande
	e.p.evs = []paiement.Evenement{{Sorte: paiement.Confirme, Commande: c, AvecCommande: true, Ref: "pi_1", Montant: 1000, Devise: "eur"}}
	e.crediter(t, []byte(`{"id":"evt"}`))
	w = e.do(req{method: "POST", path: "/api/payment/status", hdr: hp, body: []byte(`{}`)})
	if w.Code != 200 || w.Body.String() != `{"v":1,"etat":"payee","offre":"plus","debut":"2026-11-04","fin":"2026-12-04","droits":["partage_plus","appel_audio","appel_video","salon_nouvelle_duree"],"jetons_restants":15360,"jetons_jour_restants":1536,"recharge":"2026-12-04"}` {
		t.Fatal(w.Code, w.Body.String())
	}
	// Pass inconnu.
	w = e.do(req{method: "POST", path: "/api/payment/status", hdr: map[string]string{"X-Shh-Pass": passB64(9)}})
	if w.Body.String() != `{"v":1,"etat":"inconnue","offre":null,"fin":null,"droits":[]}` {
		t.Fatal(w.Body.String())
	}
	// Même pass pour une seconde commande : conflit.
	expect(t, e.do(req{method: "POST", path: "/api/payment/order", hdr: hp, body: e.preuve(t, corpsCommande, "")}), 409, `{"error":"conflit"}`)
	// L'état ne rend plus le champ « renouvelle » (D42-44), quel que soit l'état.
	for _, pass := range []string{passB64(1), passB64(9)} {
		w := e.do(req{method: "POST", path: "/api/payment/status", hdr: map[string]string{"X-Shh-Pass": pass}})
		if _, ok := jsonOf(t, w)["renouvelle"]; ok || strings.Contains(w.Body.String(), "renouvel") || strings.Contains(w.Body.String(), "abonnement") {
			t.Fatal("champ de renouvellement rendu :", w.Body.String())
		}
	}
}

// D42-44 : la résiliation n'existe plus (aucun abonnement). POST /api/payment/cancel répond la
// 404 uniforme des routes inconnues, avec ou sans pass, payé ou non, et ne change rien au pass.
func TestPaiementCancelRetire(t *testing.T) {
	e := newEnvPaiement(t)
	hp := map[string]string{"X-Shh-Pass": passB64(1)}
	if w := e.do(req{method: "POST", path: "/api/payment/order", hdr: hp, body: e.preuve(t, corpsCommande, "")}); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	e.p.evs = []paiement.Evenement{{Sorte: paiement.Confirme, Commande: e.p.vu[0].Commande, AvecCommande: true, Ref: "np_1", Montant: 1000, Devise: "eur"}}
	e.crediter(t, []byte(`{}`))
	inconnue := e.do(req{method: "POST", path: "/api/payment/inconnue", hdr: hp})
	for _, r := range []req{{method: "POST", hdr: hp}, {method: "POST", hdr: hp, body: []byte(`{}`)}, {method: "POST"}, {method: "GET"}} {
		r.path = "/api/payment/cancel"
		w := e.do(r)
		expect(t, w, 404, `{"error":"not_found"}`)
		if r.method == "POST" && w.Body.String() != inconnue.Body.String() {
			t.Fatal("réponse différente d'une route inconnue :", w.Body.String(), inconnue.Body.String())
		}
	}
	expect(t, e.do(req{method: "POST", path: "/api/payment/status", hdr: hp}), 200,
		`{"v":1,"etat":"payee","offre":"plus","debut":"2026-11-04","fin":"2026-12-04","droits":["partage_plus","appel_audio","appel_video","salon_nouvelle_duree"],"jetons_restants":15360,"jetons_jour_restants":1536,"recharge":"2026-12-04"}`)
}

func TestPaiementCommandeRefus(t *testing.T) {
	e := newEnvPaiement(t)
	bad := `{"error":"bad_request"}`
	cas := []req{
		{body: []byte(corpsCommande)}, // sans pass
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)[:42]}, body: []byte(corpsCommande)},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `"plus"`, `"max"`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `"crypto"`, `"card"`, 1))},
		// Moyens retirés (D42-44), casse, moyen vide ou absent : 400.
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `"crypto"`, `"carte"`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `"crypto"`, `"Crypto"`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `"crypto"`, `""`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `"moyen":"crypto",`, ``, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `"moyen":"crypto"`, `"moyen":3`, 1))},
		// Le champ « pays » n'existe plus (D42-45) : champ inconnu, quel que soit le pays, vide, nul
		// ou d'un autre type ; de même « country ».
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `}`, `,"pays":"FR"}`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `}`, `,"pays":"DE"}`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `}`, `,"pays":"GB"}`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `}`, `,"pays":""}`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `}`, `,"pays":null}`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `}`, `,"Pays":"FR"}`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `}`, `,"country":"FR"}`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `"renonciation":true`, `"renonciation":false`, 1))},
		// Le champ « renouvelle » n'existe plus (D42-44) : champ inconnu, vrai comme faux.
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `}`, `,"renouvelle":true}`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `}`, `,"renouvelle":false}`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `"moyen":"crypto"`, `"moyen":"carte","renouvelle":true`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `"jours":30`, `"jours":31`, 1))},
		{hdr: map[string]string{"X-Shh-Pass": passB64(1)}, body: []byte(strings.Replace(corpsCommande, `}`, `,"email":"x@y.z"}`, 1))},
	}
	for i, r := range cas {
		r.method, r.path = "POST", "/api/payment/order"
		r.body = e.preuve(t, string(r.body), "")
		if w := e.do(r); w.Code != 400 || w.Body.String() != bad {
			t.Errorf("cas %d : %d %s", i, w.Code, w.Body.String())
		}
	}
	if len(e.p.vu) != 0 {
		t.Fatal("commande transmise", len(e.p.vu))
	}
	// Preuve anti-robot absente, fausse, piège rempli, déjà servie : 400, rien de créé.
	hp := map[string]string{"X-Shh-Pass": passB64(4)}
	bonne := e.preuve(t, corpsCommande, "")
	alt, shown := e.captchaFor(t, "")
	for i, corps := range [][]byte{
		[]byte(corpsCommande),
		[]byte(strings.TrimSuffix(corpsCommande, "}") + `,"altcha":"` + alt + `","hp":"x","shown_at":"` + shown + `"}`),
		[]byte(strings.TrimSuffix(corpsCommande, "}") + `,"altcha":"` + alt[:len(alt)-4] + `AAA=","hp":"","shown_at":"` + shown + `"}`),
		[]byte(strings.TrimSuffix(corpsCommande, "}") + `,"altcha":"` + alt + `","hp":"","shown_at":"autre"}`),
	} {
		if w := e.do(req{method: "POST", path: "/api/payment/order", hdr: hp, body: corps}); w.Code != 400 || w.Body.String() != bad {
			t.Errorf("preuve %d : %d %s", i, w.Code, w.Body.String())
		}
	}
	if len(e.p.vu) != 0 {
		t.Fatal("commande sans preuve transmise")
	}
	expect(t, e.do(req{method: "POST", path: "/api/payment/order", hdr: hp, body: bonne}), 200, "")
	expect(t, e.do(req{method: "POST", path: "/api/payment/order", hdr: map[string]string{"X-Shh-Pass": passB64(5)}, body: bonne}), 400, bad)
	e.p.vu = nil
	// Prestataire en panne ou adresse refusée : 502, rien de gardé.
	e.p.errC = errors.New("panne")
	expect(t, e.do(req{method: "POST", path: "/api/payment/order", hdr: map[string]string{"X-Shh-Pass": passB64(2)}, body: e.preuve(t, corpsCommande, "")}), 502, `{"error":"prestataire"}`)
	e.p.errC, e.p.url = nil, "https://evil.example/pay"
	expect(t, e.do(req{method: "POST", path: "/api/payment/order", hdr: map[string]string{"X-Shh-Pass": passB64(3)}, body: e.preuve(t, corpsCommande, "")}), 502, `{"error":"prestataire"}`)
}

func TestPaiementCommandesLimitees(t *testing.T) {
	e := newEnvPaiement(t)
	for i := 0; i < limits.CommandesPer48; i++ {
		w := e.do(req{method: "POST", path: "/api/payment/order", hdr: map[string]string{"X-Shh-Pass": passB64(byte(10 + i))}, body: e.preuve(t, corpsCommande, "")})
		if w.Code != 200 {
			t.Fatal(i, w.Code, w.Body.String())
		}
	}
	w := e.do(req{method: "POST", path: "/api/payment/order", hdr: map[string]string{"X-Shh-Pass": passB64(99)}, body: e.preuve(t, corpsCommande, "")})
	if w.Code != 429 || w.Header().Get("Retry-After") == "" {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestPaiementWebhook(t *testing.T) {
	e := newEnvPaiement(t)
	corps := []byte(`{"track_id":"151811887","status":"Paid","type":"invoice"}`)
	hdr := map[string]string{"Cookie": "x=1", "X-Shh-Pass": passB64(1), "Authorization": "Bearer y", "X-Nowpayments-Sig": "vieux",
		"Stripe-Signature": "t=1,v1=ab", "HMAC": "sig", "Sec-Fetch-Site": "cross-site"}
	w := e.do(req{method: "POST", path: "/api/payment/webhook/oxapay", hdr: hdr, body: corps})
	expect(t, w, 200, "ok")
	if ct := w.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/plain") {
		t.Fatal("type de la réponse :", ct)
	}
	// Seul l'en-tête de signature d'OxaPay (HMAC) arrive au prestataire ; le corps, brut.
	if len(e.p.vuH) != 1 || e.p.vuH.Get("Hmac") != "sig" || !bytes.Equal(e.p.vuCorps, corps) {
		t.Fatal(e.p.vuH, string(e.p.vuCorps))
	}
	e.p.errL = paiement.ErrSignature
	expect(t, e.webhook(corps), 400, `{"error":"bad_request"}`)
	e.p.errL = errors.New("relecture impossible")
	expect(t, e.webhook(corps), 500, `{"error":"internal"}`)
	e.p.errL = paiement.ErrOccupe
	if w := e.webhook(corps); w.Code != 503 {
		t.Fatal(w.Code)
	}
	e.p.errL = nil
	// Autres noms (anciens prestataires, inconnus) : la 404 uniforme des routes inconnues, rien
	// de lu ; corps trop grand : 400 ; GET : 404.
	e.p.lus = 0
	inconnue := e.do(req{method: "POST", path: "/api/payment/inconnue", body: []byte(`{}`)})
	for _, nom := range []string{"nowpayments", "btcpay", "stripe", "paypal", "admin", "essai", "OxaPay"} {
		w := e.do(req{method: "POST", path: "/api/payment/webhook/" + nom, hdr: hdr, body: corps})
		expect(t, w, 404, `{"error":"not_found"}`)
		if w.Body.String() != inconnue.Body.String() {
			t.Fatal("réponse différente d'une route inconnue :", w.Body.String())
		}
	}
	if e.p.lus != 0 {
		t.Fatal("webhook d'un autre nom lu :", e.p.lus)
	}
	expect(t, e.webhook(bytes.Repeat([]byte("a"), 16<<10+1)), 400, `{"error":"bad_request"}`)
	if e.p.lus != 0 {
		t.Fatal("corps trop grand lu")
	}
	if w := e.do(req{method: "GET", path: "/api/payment/webhook/oxapay"}); w.Code != 404 {
		t.Fatal(w.Code)
	}
}

// Webhook à la signature fausse : 400, aucun crédit ; le même, vérifié : crédité une seule fois
// (rejeu sans effet) ; montant inattendu : anomalie, aucun droit.
func TestPaiementWebhookSignatureEtRejeu(t *testing.T) {
	e := newEnvPaiement(t)
	hp := map[string]string{"X-Shh-Pass": passB64(1)}
	if w := e.do(req{method: "POST", path: "/api/payment/order", hdr: hp, body: e.preuve(t, corpsCommande, "")}); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	c := e.p.vu[0].Commande
	e.p.evs = []paiement.Evenement{{Sorte: paiement.Confirme, Commande: c, AvecCommande: true, Ref: "np_1", Montant: 1000, Devise: "eur"}}
	e.p.errL = paiement.ErrSignature
	expect(t, e.webhook([]byte(`{}`)), 400, `{"error":"bad_request"}`)
	expect(t, e.do(req{method: "POST", path: "/api/payment/status", hdr: hp}), 200, `{"v":1,"etat":"attente","offre":"plus","fin":null,"droits":[]}`)
	e.p.errL = nil
	for range 3 {
		e.crediter(t, []byte(`{}`))
	}
	expect(t, e.do(req{method: "POST", path: "/api/payment/status", hdr: hp}), 200,
		`{"v":1,"etat":"payee","offre":"plus","debut":"2026-11-04","fin":"2026-12-04","droits":["partage_plus","appel_audio","appel_video","salon_nouvelle_duree"],"jetons_restants":15360,"jetons_jour_restants":1536,"recharge":"2026-12-04"}`)
	// Autre commande, montant inattendu : anomalie.
	hp2 := map[string]string{"X-Shh-Pass": passB64(2)}
	if w := e.do(req{method: "POST", path: "/api/payment/order", hdr: hp2, body: e.preuve(t, corpsCommande, "")}); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	e.p.evs = []paiement.Evenement{{Sorte: paiement.Confirme, Commande: e.p.vu[1].Commande, AvecCommande: true, Ref: "np_2", Montant: 999, Devise: "eur"}}
	e.crediter(t, []byte(`{}`))
	expect(t, e.do(req{method: "POST", path: "/api/payment/status", hdr: hp2}), 200, `{"v":1,"etat":"anomalie","offre":"plus","fin":null,"droits":[]}`)
}
