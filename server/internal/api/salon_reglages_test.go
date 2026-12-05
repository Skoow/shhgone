package api

import (
	"github.com/skoow/shhdrop/server/internal/paris"
	"maps"
	"net/http/httptest"
	"os"
	"strconv"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/paiement"
)

// POST /api/rooms/settings (spec 2026-11-13) : places et renouvellement par le créateur.

func (e *env) reglages(hdr map[string]string, body map[string]any, remote string) *httptest.ResponseRecorder {
	return e.do(req{method: "POST", path: "/api/rooms/settings", hdr: hdr, body: mustJSON(body), remote: remote})
}

// renouveler : corps d'un renouvellement de h heures avec une preuve anti-robot neuve.
func (e *env) corpsRenouveler(t *testing.T, h int, remote string) map[string]any {
	t.Helper()
	alt, shown := e.captchaFor(t, remote)
	return map[string]any{"renouveler_h": h, "altcha": alt, "hp": "", "shown_at": shown}
}

// renouvEnv : salons et paiement (jetons anonymes) : le renouvellement est réservé aux offres
// Plus et Pro (D42-64). jeton() rend un lot neuf de paiement.JetonsAcces jetons Pro (D42-97 : 10
// jetons de 10 Mio par renouvellement) à chaque appel (n lots).
func renouvEnv(t *testing.T, n int) (envPaiement, func() []string) {
	t.Helper()
	e, m := salonEnv(t)
	s, p := servicePaiement(t, e)
	e.h = newHandler(e.srv, htmlStatic(), Salons{Origin: "https://shhdrop.app", M: m, Paiement: s})
	ep := envPaiement{e, p}
	pass := ep.passPaye(t, 1, corpsPro)
	jetons := ep.jetonsEnLots(t, pass, "pro", n*paiement.JetonsAcces)
	return ep, func() []string {
		t.Helper()
		if len(jetons) < paiement.JetonsAcces {
			t.Fatal("plus de jeton")
		}
		lot := jetons[:paiement.JetonsAcces]
		jetons = jetons[paiement.JetonsAcces:]
		return lot
	}
}

// reglagesPaye : renouvellement payé par un lot de jetons anonymes (D42-97) : le premier dans
// « Authorization: PrivateToken », les autres dans le champ « jetons » du corps.
func (e envPaiement) reglagesPaye(k keys, lot []string, body map[string]any, remote string) *httptest.ResponseRecorder {
	b := maps.Clone(body)
	b["jetons"] = lot[1:]
	return e.reglages(avecJetonGestion(k, lot[0]), b, remote)
}

// avecJetonGestion : X-Shh-Manage et un jeton anonyme (renouvellement).
func avecJetonGestion(k keys, jeton string) map[string]string {
	h := manage(k)
	h["Authorization"] = "PrivateToken token=" + jeton
	return h
}

func reponseReglages(places int, expiresIn int64, depuis uint64) string {
	return `{"max_members":` + strconv.Itoa(places) + `,"expires_in_s":` + strconv.FormatInt(expiresIn, 10) +
		`,"depuis":` + strconv.FormatUint(depuis, 10) + `}`
}

func TestReglagesPlacesHTTP(t *testing.T) {
	e, _ := salonEnv(t)
	k := newKeys()
	e.creerSalon(t, k, 2)
	expect(t, e.rejoindre(k, true), 200, "")
	expect(t, e.rejoindre(k, false), 200, "")
	expect(t, e.rejoindre(k, false), 409, `{"error":"full"}`)
	for _, b := range []map[string]any{
		{}, {"max_members": 1}, {"max_members": 0}, {"max_members": -3}, {"max_members": 21},
		{"max_members": "3"}, {"max_members": 3.5}, {"max_members": nil}, {"max_members": 3, "inconnu": 1},
		{"Max_members": 3}, {"max_members": 3, "hp": "x"}, {"max_members": 3, "altcha": "x"},
	} {
		expect(t, e.reglages(manage(k), b, ""), 400, badRequest)
	}
	expect(t, e.reglages(manage(k), map[string]any{"max_members": 3}, ""), 200, reponseReglages(3, 3477, 0))
	expect(t, e.rejoindre(k, false), 200, "")
	expect(t, e.reglages(manage(k), map[string]any{"max_members": 2}, ""), 409, `{"error":"occupied"}`)
	expect(t, e.reglages(manage(k), map[string]any{"max_members": 10}, ""), 200, reponseReglages(10, 3477, 0))
	w := e.rejoindre(k, false)
	expect(t, w, 200, "")
	if m := jsonOf(t, w); m["max_members"] != 10.0 {
		t.Fatal("rejoindre : max_members", m["max_members"])
	}
}

// Sans S_gestion valide : la même réponse fixe que gestion (400 absent ou mal formé, 404
// inconnu), et ni la preuve ni le quota ne sont consommés.
func TestReglagesSansGestionHTTP(t *testing.T) {
	e, jeton := renouvEnv(t, 8)
	k := newKeys()
	e.creerSalon(t, k, 3)
	corps := e.corpsRenouveler(t, 1, "")
	for _, h := range []map[string]string{nil, {"X-Shh-Manage": "x"}, manage(newKeys()),
		{"X-Shh-Manage": enc.EncodeToString(k.acces)}} {
		g := e.do(req{method: "GET", path: "/api/rooms/manage", hdr: h})
		for _, b := range []map[string]any{{"max_members": 3}, corps} {
			w := e.reglages(h, b, "")
			if w.Code != g.Code || w.Body.String() != g.Body.String() {
				t.Fatalf("%v : %d %s, gestion %d %s", h, w.Code, w.Body.String(), g.Code, g.Body.String())
			}
		}
	}
	// Défi et quota intacts : le renouvellement passe avec la même preuve (2ᵉ opération du jour,
	// après la création), puis 2 autres.
	expect(t, e.reglagesPaye(k, jeton(), corps, ""), 200, "")
	for range 2 {
		expect(t, e.reglagesPaye(k, jeton(), e.corpsRenouveler(t, 1, ""), ""), 200, "")
	}
	// Places sous l'occupation avec un renouvellement : refus avant la preuve et le quota.
	expect(t, e.rejoindre(k, true), 200, "")
	expect(t, e.rejoindre(k, false), 200, "")
	expect(t, e.rejoindre(k, false), 200, "")
	b := e.corpsRenouveler(t, 1, "")
	b["max_members"] = 2
	expect(t, e.reglagesPaye(k, jeton(), b, ""), 409, `{"error":"occupied"}`)
	b["max_members"] = 3
	expect(t, e.reglagesPaye(k, jeton(), b, ""), 200, "") // même preuve : non consommée ; 5ᵉ du jour
	expect(t, e.reglagesPaye(k, jeton(), e.corpsRenouveler(t, 1, ""), ""), 429, "")
}

func TestRenouvelerHTTP(t *testing.T) {
	e, jeton := renouvEnv(t, 6)
	k := newKeys()
	e.creerSalon(t, k, 4)
	w := e.rejoindre(k, true)
	expect(t, w, 200, "")
	seq := uint64(jsonOf(t, w)["seq"].(float64))
	// Format : durée hors de {1, 6, 12, 24}, preuve absente ou fausse : 400.
	for _, h := range []any{2, 0, -1, 48, "6", nil} {
		b := e.corpsRenouveler(t, 6, "")
		b["renouveler_h"] = h
		expect(t, e.reglages(manage(k), b, ""), 400, badRequest)
	}
	expect(t, e.reglagesPaye(k, jeton(), map[string]any{"renouveler_h": 6}, ""), 400, badRequest)
	b := e.corpsRenouveler(t, 6, "")
	b["hp"] = "robot"
	expect(t, e.reglagesPaye(k, jeton(), b, ""), 400, badRequest)
	// Gel : 503 frozen, rien de consommé.
	b = e.corpsRenouveler(t, 6, "")
	if err := os.WriteFile(e.svc.FrozenFile, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	expect(t, e.reglagesPaye(k, jeton(), b, ""), 503, `{"error":"frozen"}`)
	os.Remove(e.svc.FrozenFile)
	now := e.clk.Now().Unix()
	exp := (now + 6*3600) / 900 * 900 // quart d'heure inférieur (D42-63)
	expect(t, e.reglagesPaye(k, jeton(), b, ""), 200, reponseReglages(4, exp-now, seq))
	gw := e.do(req{method: "GET", path: "/api/rooms/manage", hdr: manage(k)})
	expect(t, gw, 200, `{"expires_in_s":`+strconv.FormatInt(exp-now, 10)+`,"present":1}`)
	// Même preuve rejouée : refusée (consommée par le succès).
	expect(t, e.reglagesPaye(k, jeton(), b, ""), 400, badRequest)
}

// Quota : un renouvellement compte comme une création (5 par jour et par connexion) : la 6ᵉ
// opération du jour, renouvellement ou création, est refusée en 429 jusqu'à minuit à Paris.
func TestRenouvelerQuotaHTTP(t *testing.T) {
	e, jeton := renouvEnv(t, 16)
	k := newKeys()
	e.creerSalon(t, k, 2) // 1
	for range 4 {         // 2 à 5
		expect(t, e.reglagesPaye(k, jeton(), e.corpsRenouveler(t, 24, ""), ""), 200, "")
	}
	now := e.clk.Now()
	minuit := paris.ProchainMinuit(now) // jour de Paris (point 14)
	limite := func(w *httptest.ResponseRecorder) {
		t.Helper()
		secs := strconv.FormatInt(int64(minuit.Sub(e.clk.Now())/time.Second), 10)
		expect(t, w, 429, `{"error":"limit","retry_after_s":`+secs+`}`)
		if w.Header().Get("Retry-After") != secs {
			t.Fatal("Retry-After", w.Header().Get("Retry-After"))
		}
	}
	limite(e.reglagesPaye(k, jeton(), e.corpsRenouveler(t, 24, ""), ""))
	k2 := newKeys()
	alt, shown := e.captchaFor(t, "")
	limite(e.do(req{method: "POST", path: "/api/rooms", hdr: k2.createHdr(), body: mustJSON(k2.salonBody(2, alt, shown))}))
	// Les places seules ne comptent pas.
	expect(t, e.reglages(manage(k), map[string]any{"max_members": 3}, ""), 200, "")
	// Une autre connexion : 5 renouvellements, puis 429 ; le lendemain, de nouveau permis.
	const autre = "198.51.100.20:1"
	for range 5 {
		expect(t, e.reglagesPaye(k, jeton(), e.corpsRenouveler(t, 24, autre), autre), 200, "")
	}
	expect(t, e.reglagesPaye(k, jeton(), e.corpsRenouveler(t, 24, autre), autre), 429, "")
	e.clk.Add(minuit.Sub(e.clk.Now()))
	expect(t, e.reglagesPaye(k, jeton(), e.corpsRenouveler(t, 24, autre), autre), 200, "")
}

// Renouvellement réservé aux offres Plus et Pro (D42-64) : créateur sans jeton (offre gratuite,
// ou serveur sans paiement) : 402 offre_requise, rien de renouvelé, preuve anti-robot et quota
// non consommés ; jeton faux : 400 ; jeton sans renouvellement : 400 ; un jeton Plus renouvelle,
// une fois (dépensé). Les jetons Plus et Pro ont le même droit (salon_nouvelle_duree).
func TestRenouvelerReserveAuxOffresHTTP(t *testing.T) {
	// Sans paiement sur ce serveur (production d'aujourd'hui) : jamais.
	e0, _ := salonEnv(t)
	k0 := newKeys()
	e0.creerSalon(t, k0, 3)
	expect(t, e0.reglages(manage(k0), e0.corpsRenouveler(t, 6, ""), ""), 402, `{"error":"offre_requise"}`)

	e, jeton := renouvEnv(t, 4)
	k := newKeys()
	e.creerSalon(t, k, 3)
	avant := jsonOf(t, e.do(req{method: "GET", path: "/api/rooms/manage", hdr: manage(k)}))["expires_in_s"].(float64)
	b := e.corpsRenouveler(t, 6, "")
	expect(t, e.reglages(manage(k), b, ""), 402, `{"error":"offre_requise"}`)
	if apres := jsonOf(t, e.do(req{method: "GET", path: "/api/rooms/manage", hdr: manage(k)}))["expires_in_s"].(float64); apres > avant {
		t.Fatal("renouvelé sans offre :", avant, apres)
	}
	// La preuve n'a pas été consommée par le 402 : le jeton Pro renouvelle avec elle, une fois.
	jt := jeton()
	expect(t, e.reglagesPaye(k, jt, b, ""), 200, "")
	expect(t, e.reglagesPaye(k, jt, e.corpsRenouveler(t, 6, ""), ""), 400, badRequest) // jeton dépensé
	faux := manage(k)
	faux["Authorization"] = "PrivateToken token=" + enc.EncodeToString(rnd(354))
	expect(t, e.reglages(faux, e.corpsRenouveler(t, 6, ""), ""), 400, badRequest)
	// D42-97 : un seul jeton, sans le champ « jetons » (site d'avant D42-97 en cache) : 400 avant
	// la preuve, qui n'est pas consommée, et rien n'est dépensé ; 9 jetons dont un en double : 400,
	// tous rendus. Le même lot renouvelle ensuite, avec la même première preuve.
	lot := jeton()
	b2 := e.corpsRenouveler(t, 6, "")
	expect(t, e.reglages(avecJetonGestion(k, lot[0]), b2, ""), 400, badRequest)
	double := append([]string{}, lot[1:]...)
	double[len(double)-1] = lot[1]
	b3 := e.corpsRenouveler(t, 6, "")
	b3["jetons"] = double
	expect(t, e.reglages(avecJetonGestion(k, lot[0]), b3, ""), 400, badRequest)
	b3["jetons"] = lot[1:3] // trop peu
	expect(t, e.reglages(avecJetonGestion(k, lot[0]), b3, ""), 400, badRequest)
	expect(t, e.reglagesPaye(k, lot, b2, ""), 200, "")
	// Champ « jetons » sans en-tête : 402 offre_requise, comme sans jeton (rien dépensé).
	b4 := e.corpsRenouveler(t, 6, "")
	b4["jetons"] = jeton()[1:]
	expect(t, e.reglages(manage(k), b4, ""), 402, `{"error":"offre_requise"}`)
	// Jeton sans renouvellement (places seules) : en-têtes stricts, 400.
	expect(t, e.reglagesPaye(k, jeton(), map[string]any{"max_members": 3}, ""), 400, badRequest)
}
