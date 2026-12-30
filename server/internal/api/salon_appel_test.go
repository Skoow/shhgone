package api

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/cloudflare/circl/blindsign/blindrsa"
	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/privacypass"
)

// ---- Appels du salon : identifiants temporaires du relais (conception des appels) ; gratuits
// 2 min par salon (à partir du premier décroché) puis 30 min d'attente, sans limite pour le siège
// qui présente un jeton d'appel Plus ou Pro (§5.1, D42-66 ; campagne d'essais n° 8 et n° 30) ----

var secretTurn = []byte("0123456789abcdef0123456789abcdef")

var urlsTurn = []string{"turn:turn.example:3478?transport=udp", "turns:turn.example:5349?transport=tcp"}

// appelEnv : salons, paiement (jetons anonymes) et relais configurés ; un salon de 3 places où
// un membre est entré. Rend l'environnement, les clés du salon et le jeton de ce membre.
func appelEnv(t *testing.T) (envPaiement, keys, string) {
	t.Helper()
	e, m := salonEnv(t)
	s, p := servicePaiement(t, e)
	e.h = newHandler(e.srv, htmlStatic(), Salons{Origin: "https://shhdrop.app", M: m, Paiement: s,
		Turn: Turn{URLs: urlsTurn, Secret: secretTurn, Now: e.clk.Now}})
	k := newKeys()
	e.creerSalon(t, k, 3)
	return envPaiement{e, p}, k, entrerAppel(t, e, k)
}

// entrerAppel : un membre de plus ; le serveur annonce les appels.
func entrerAppel(t *testing.T, e *env, k keys) string {
	t.Helper()
	w := e.rejoindre(k, false)
	expect(t, w, 200, "")
	r := jsonOf(t, w)
	if r["calls"] != true {
		t.Fatalf("calls : %v", r["calls"])
	}
	return r["member_token"].(string)
}

func (e *env) appel(hdr map[string]string, body string) *httpResp {
	w := e.do(req{method: "POST", path: "/api/rooms/call", hdr: hdr, body: []byte(body)})
	return &httpResp{w.Code, w.Body.String()}
}

// avecJeton : en-têtes d'une demande d'identifiants qui présente un jeton anonyme.
func avecJeton(membre, jeton string) map[string]string {
	return map[string]string{"X-Shh-Membre": membre, "Authorization": "PrivateToken token=" + jeton}
}

// appelPaye : demande d'identifiants avec un jeton d'appel (campagne d'essais n° 30).
func (e *env) appelPaye(membre, jeton string) *httpResp {
	return e.appel(avecJeton(membre, jeton), `{}`)
}

// jetonAppelEssai : un jeton d'appel du pass, fait côté client avec circl et la clé d'appel du
// jour (après les clés des formules dans la liste) ; le code et le corps de l'émission.
func (e envPaiement) jetonAppelEssai(t *testing.T, pass string) (string, int, string) {
	t.Helper()
	w := e.do(req{method: "GET", path: "/api/payment/tokens/keys"})
	var cl struct {
		Cles []struct{ Jour, Offre, SPKI string }
	}
	n := 2 * (privacypass.JoursAvance + 1)
	if json.Unmarshal(w.Body.Bytes(), &cl); w.Code != 200 || len(cl.Cles) != 3*(privacypass.JoursAvance+1) || cl.Cles[n].Offre != "appel" ||
		cl.Cles[n].Jour != cl.Cles[0].Jour {
		t.Fatal(w.Code, w.Body.String())
	}
	spki, _ := enc.DecodeString(cl.Cles[n].SPKI)
	pk, err := x509.ParsePKCS1PublicKey(spki[72:])
	if err != nil {
		t.Fatal(err)
	}
	c, _ := blindrsa.NewClient(blindrsa.SHA384PSSDeterministic, pk)
	kid := sha256.Sum256(spki)
	dd := sha256.Sum256(privacypass.Defi("shhgone.test"))
	nonce := make([]byte, 32)
	rand.Read(nonce)
	msg := append(append(append([]byte{0, 2}, nonce...), dd[:]...), kid[:]...)
	bl, st, err := c.Blind(rand.Reader, msg)
	if err != nil {
		t.Fatal(err)
	}
	w = e.do(req{method: "POST", path: "/api/payment/tokens", hdr: map[string]string{"X-Shh-Pass": pass},
		body: mustJSON(map[string]any{"usage": "appel", "requetes": []string{enc.EncodeToString(append([]byte{0, 2, kid[31]}, bl...))}})})
	if w.Code != 200 {
		return "", w.Code, w.Body.String()
	}
	var rep struct {
		Offre    string   `json:"offre"`
		Reponses []string `json:"reponses"`
	}
	if json.Unmarshal(w.Body.Bytes(), &rep); rep.Offre != "appel" || len(rep.Reponses) != 1 {
		t.Fatal(w.Code, w.Body.String())
	}
	sig, _ := enc.DecodeString(rep.Reponses[0])
	s, err := c.Finalize(st, sig)
	if err != nil {
		t.Fatal(err)
	}
	return enc.EncodeToString(append(msg, s...)), 200, ""
}

// jetonsAppel : n jetons d'appel du pass (200 attendu à chaque fois).
func (e envPaiement) jetonsAppel(t *testing.T, pass string, n int) []string {
	t.Helper()
	var out []string
	for range n {
		j, code, body := e.jetonAppelEssai(t, pass)
		if code != 200 {
			t.Fatal("émission d'un jeton d'appel", code, body)
		}
		out = append(out, j)
	}
	return out
}

const corpsPro = `{"offre":"pro","jours":30,"moyen":"carte","renonciation":true}`

// Sans relais configuré : la route n'existe pas (404 uniforme), même pour un membre.
func TestAppelSansRelais(t *testing.T) {
	e, _ := salonEnv(t)
	k := newKeys()
	e.creerSalon(t, k, 3)
	tok := jsonOf(t, e.rejoindre(k, false))["member_token"].(string)
	if r := e.appel(map[string]string{"X-Shh-Membre": tok}, `{}`); r.code != 404 || strings.TrimSpace(r.body) != notFound {
		t.Fatalf("sans relais : %d %q", r.code, r.body)
	}
}

// Relais configuré, paiement fermé (SHH_PAIEMENT=0) : appels annoncés (D42-66), gratuits
// seulement ; {} : 402 (aucun droit payant) ; un jeton présenté : 400 (rien pour le lire).
func TestAppelSansPaiement(t *testing.T) {
	e, m := salonEnv(t)
	e.h = newHandler(e.srv, htmlStatic(), Salons{Origin: "https://shhdrop.app", M: m, Turn: Turn{URLs: urlsTurn, Secret: secretTurn}})
	k := newKeys()
	e.creerSalon(t, k, 3)
	w := e.rejoindre(k, false)
	r := jsonOf(t, w)
	if w.Code != 200 || r["calls"] != true {
		t.Fatalf("calls sans paiement : %d %v", w.Code, r["calls"])
	}
	// GET /api/status dit la même chose que l'entrée : le site le lit quand il reprend un
	// salon (rechargement, liste « Salons ») ; « ferme » y grisait les appels en production
	// (paiement fermé, 10 décembre 2026).
	if st := e.do(req{method: "GET", path: "/api/status"}); st.Code != 200 || !strings.Contains(st.Body.String(), `"appels":"ok"`) {
		t.Fatalf("statut sans paiement : %d %s", st.Code, st.Body)
	}
	tok := r["member_token"].(string)
	if r := e.appel(map[string]string{"X-Shh-Membre": tok}, `{}`); r.code != 402 || strings.TrimSpace(r.body) != `{"error":"offre_requise"}` {
		t.Fatalf("sans paiement, {} : %d %q", r.code, r.body)
	}
	if r := e.appel(avecJeton(tok, enc.EncodeToString(rnd(354))), `{}`); r.code != 400 {
		t.Fatalf("sans paiement, jeton : %d %q", r.code, r.body)
	}
	g := jsonOf(t, e.do(req{method: "POST", path: "/api/rooms/call", hdr: map[string]string{"X-Shh-Membre": tok}, body: []byte(`{"gratuit":true}`)}))
	if g["gratuit"] != true || g["ttl_s"] != float64(120) {
		t.Fatalf("sans paiement, gratuit : %v", g)
	}
}

// Siège sans droit payant : sans jeton, 402 offre_requise, et rien n'est ouvert (ni droit payant,
// ni fenêtre gratuite : elle n'est ouverte que par {"gratuit":true}).
func TestAppelReserveAuxOffres(t *testing.T) {
	e, _, tok := appelEnv(t)
	for i := range 65 {
		if r := e.appel(map[string]string{"X-Shh-Membre": tok}, `{}`); r.code != 402 || strings.TrimSpace(r.body) != `{"error":"offre_requise"}` {
			t.Fatalf("sans jeton (%d) : %d %q", i, r.code, r.body)
		}
	}
	if u := e.srv.usage.Snapshot(); u.AppelsGratuits != 0 || u.IdentifiantsTurn != 0 {
		t.Fatalf("rien d'ouvert : %+v", u)
	}
	if r := e.appel(map[string]string{"X-Shh-Membre": tok}, `{"gratuit":true}`); r.code != 200 {
		t.Fatalf("les 402 ont été comptés : %d %q", r.code, r.body)
	}
}

// Un membre qui a Plus prend le droit payant avec UN jeton d'appel (dépensé, rien de décompté
// du volume de partage) : SON siège reçoit ensuite des identifiants sans jeton, jusqu'à la fin du
// salon et jamais au-delà ; un autre membre n'en profite pas (402, puis gratuit) ; un jeton
// présenté par un siège qui a déjà le droit n'est pas dépensé.
func TestAppelOuvertParUnJeton(t *testing.T) {
	e, k, tok := appelEnv(t)
	pass := e.passPaye(t, 1, corpsCommande)
	jetons := e.jetonsAppel(t, pass, 2)
	// Campagne d'essais n° 30 : le volume de partage du pass n'a pas bougé.
	etat := jsonOf(t, e.do(req{method: "POST", path: "/api/payment/status", hdr: map[string]string{"X-Shh-Pass": pass}}))
	if etat["jetons_restants"] != float64(15360) {
		t.Fatalf("volume décompté : %v", etat["jetons_restants"])
	}

	w := e.do(req{method: "POST", path: "/api/rooms/call", hdr: avecJeton(tok, jetons[0]), body: []byte(`{}`)})
	expect(t, w, 200, "")
	if cc := w.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("Cache-Control : %q", cc)
	}
	r := jsonOf(t, w)
	if got := clesDe(r); !reflect.DeepEqual(got, []string{"attente_s", "credential", "gratuit", "ttl_s", "urls", "username"}) {
		t.Fatalf("clés : %v", got)
	}
	// Salon d'une heure (quart d'heure inférieur, D42-63) : identifiants jusqu'à sa fin, pas 4 h.
	ttl := int64(r["ttl_s"].(float64))
	if ttl < 3600-900 || ttl > 3600 {
		t.Fatalf("ttl_s : %d", ttl)
	}
	nom := r["username"].(string)
	// Échéance (horloge + ttl), étiquette du siège (8 octets, sous HMAC) et 8 octets aléatoires.
	if !regexp.MustCompile(`^` + strconv.FormatInt(e.clk.Now().Unix()+ttl, 10) + `:[0-9a-f]{32}$`).MatchString(nom) {
		t.Fatalf("username : %q", nom)
	}
	mac := hmac.New(sha1.New, secretTurn)
	mac.Write([]byte(nom))
	if r["credential"] != base64.StdEncoding.EncodeToString(mac.Sum(nil)) {
		t.Fatalf("credential : %v", r["credential"])
	}
	if !reflect.DeepEqual(r["urls"], []any{urlsTurn[0], urlsTurn[1]}) {
		t.Fatalf("urls : %v", r["urls"])
	}
	if b := w.Body.String(); strings.Contains(b, tok) || strings.Contains(b, jetons[0]) {
		t.Fatal("le jeton de membre ou le jeton anonyme est dans la réponse")
	}
	if r["gratuit"] != false || r["attente_s"] != float64(0) {
		t.Fatalf("droit payant : %v", r)
	}
	// Un autre membre, sans jeton : rien de payant pour lui ; en gratuit, 2 min, autre nom.
	autre := entrerAppel(t, e.env, k)
	if r := e.appel(map[string]string{"X-Shh-Membre": autre}, `{}`); r.code != 402 {
		t.Fatalf("autre membre, {} : %d %q", r.code, r.body)
	}
	r2 := jsonOf(t, e.do(req{method: "POST", path: "/api/rooms/call", hdr: map[string]string{"X-Shh-Membre": autre}, body: []byte(`{"gratuit":true}`)}))
	if r2["username"] == nom || r2["ttl_s"] != float64(120) || r2["gratuit"] != true || r2["attente_s"] != float64(32*60) {
		t.Fatalf("autre membre, gratuit : %v", r2)
	}
	// Étiquette de siège (8 premiers octets, audit du 5 décembre) : autre siège, autre étiquette ;
	// même siège, même étiquette et aléa différent (le relais compte par siège).
	etq := func(n string) (string, string) { _, a, _ := strings.Cut(n, ":"); return a[:16], a[16:] }
	e1, a1 := etq(nom)
	e2, _ := etq(r2["username"].(string))
	if e1 == e2 {
		t.Fatal("deux sièges ont la même étiquette")
	}
	r3 := jsonOf(t, e.do(req{method: "POST", path: "/api/rooms/call", hdr: map[string]string{"X-Shh-Membre": tok}, body: []byte(`{}`)}))
	if e3, a3 := etq(r3["username"].(string)); e3 != e1 || a3 == a1 {
		t.Fatalf("même siège : étiquette %q/%q, aléa %q/%q", e1, e3, a1, a3)
	}
	// Le siège payant qui demande en gratuit garde son droit payant (et n'est pas compté gratuit).
	if r := jsonOf(t, e.do(req{method: "POST", path: "/api/rooms/call", hdr: map[string]string{"X-Shh-Membre": tok}, body: []byte(`{"gratuit":true}`)})); r["gratuit"] != false || r["ttl_s"] != float64(ttl) {
		t.Fatalf("payant en gratuit : %v", r)
	}
	// Jeton présenté par un siège qui a déjà le droit : rendu, pas dépensé (il sert ailleurs).
	if r := e.appelPaye(tok, jetons[1]); r.code != 200 {
		t.Fatalf("jeton en trop : %d %q", r.code, r.body)
	}
	// Plus tard : le temps restant diminue avec l'horloge, jamais au-delà de la fin du salon.
	e.clk.Add(30 * time.Minute)
	if r3 := jsonOf(t, e.do(req{method: "POST", path: "/api/rooms/call", hdr: map[string]string{"X-Shh-Membre": tok}, body: []byte(`{}`)})); r3["ttl_s"] != float64(ttl-1800) {
		t.Fatalf("après 30 min : %v", r3["ttl_s"])
	}

	// Autre salon : le jeton déjà dépensé est refusé (400) et n'ouvre rien ; celui qui n'a pas
	// été dépensé ouvre les appels.
	k2 := newKeys()
	e.creerSalon(t, k2, 3)
	tok2 := entrerAppel(t, e.env, k2)
	if r := e.appelPaye(tok2, jetons[0]); r.code != 400 || strings.TrimSpace(r.body) != badRequest {
		t.Fatalf("jeton dépensé : %d %q", r.code, r.body)
	}
	if r := e.appel(map[string]string{"X-Shh-Membre": tok2}, `{}`); r.code != 402 {
		t.Fatalf("toujours fermés : %d %q", r.code, r.body)
	}
	if r := e.appelPaye(tok2, jetons[1]); r.code != 200 {
		t.Fatalf("jeton non dépensé : %d %q", r.code, r.body)
	}
	// Tableau de bord : deux droits payants, un appel gratuit, sept identifiants délivrés.
	if u := e.srv.usage.Snapshot(); u.AppelsOuverts != 2 || u.AppelsGratuits != 1 || u.IdentifiantsTurn != 7 {
		t.Fatalf("compteurs : payants %d, gratuits %d, identifiants %d", u.AppelsOuverts, u.AppelsGratuits, u.IdentifiantsTurn)
	}

	// Salon échu : plus rien.
	e.clk.Add(2 * time.Hour)
	if r := e.appel(map[string]string{"X-Shh-Membre": tok}, `{}`); r.code != 404 {
		t.Fatalf("salon échu : %d %q", r.code, r.body)
	}
}

// Plafond du jour (campagne d'essais n° 30 ; anti-abus seulement depuis D42-111) :
// paiement.AppelsParJour salons avec appels par jour, Plus comme Pro ;
// au-delà, 409 limite_appels avec le délai jusqu'à minuit à Paris ; à minuit, le compte repart
// de zéro. Un jeton d'appel n'est accepté que le jour de sa clé.
func TestAppelPlafondDuJour(t *testing.T) {
	e, _, _ := appelEnv(t)
	for _, c := range []struct {
		n      byte
		corps  string
		limite int
	}{{6, corpsCommande, paiement.AppelsParJour(paiement.Plus)}, {7, corpsPro, paiement.AppelsParJour(paiement.Pro)}} {
		pass := e.passPaye(t, c.n, c.corps)
		if got := len(e.jetonsAppel(t, pass, c.limite)); got != c.limite {
			t.Fatal(got)
		}
		_, code, body := e.jetonAppelEssai(t, pass)
		var rep struct {
			Error string `json:"error"`
			Retry int64  `json:"retry_after_s"`
		}
		json.Unmarshal([]byte(body), &rep)
		if code != 409 || rep.Error != "limite_appels" || rep.Retry < 1 || rep.Retry > 25*3600 {
			t.Fatalf("au-delà de %d : %d %q", c.limite, code, body)
		}
		if c.n == 6 {
			// Un jeton d'hier n'ouvre plus rien ; le plafond repart à zéro à minuit (Paris).
			hier := e.jetonsAppel(t, e.passPaye(t, 8, corpsCommande), 1)[0]
			e.clk.Add(time.Duration(rep.Retry) * time.Second)
			if _, code, body := e.jetonAppelEssai(t, pass); code != 200 {
				t.Fatalf("après minuit : %d %q", code, body)
			}
			k := newKeys()
			e.creerSalon(t, k, 3)
			if r := e.appelPaye(entrerAppel(t, e.env, k), hier); r.code != 400 {
				t.Fatalf("jeton d'hier : %d %q", r.code, r.body)
			}
		}
	}
}

// Un jeton de partage n'ouvre pas les appels, un jeton d'appel ne crée pas de partage (clés
// différentes) ; un jeton refusé n'est pas dépensé.
func TestAppelJetonsSepares(t *testing.T) {
	e, _, tok := appelEnv(t)
	pass := e.passPaye(t, 9, corpsCommande)
	partage := e.jetonsPour(t, pass, "plus", 1)[0]
	if r := e.appelPaye(tok, partage); r.code != 400 {
		t.Fatalf("jeton de partage : %d %q", r.code, r.body)
	}
	ja := e.jetonsAppel(t, pass, 1)[0]
	if code, _ := e.creerAvec(t, newKeys(), 1, map[string]string{"Authorization": "PrivateToken token=" + ja}); code != 400 {
		t.Fatalf("partage avec un jeton d'appel : %d", code)
	}
	if r := e.appelPaye(tok, ja); r.code != 200 {
		t.Fatalf("jeton d'appel : %d %q", r.code, r.body)
	}
	// Émission d'appel : une seule demande, usage connu.
	for _, b := range []any{
		map[string]any{"usage": "appel", "requetes": []string{"AAAA", "AAAA"}},
		map[string]any{"usage": "partage", "requetes": []string{"AAAA"}},
	} {
		if w := e.do(req{method: "POST", path: "/api/payment/tokens", hdr: map[string]string{"X-Shh-Pass": pass}, body: mustJSON(b)}); w.Code != 400 {
			t.Fatalf("%v : %d %s", b, w.Code, w.Body.String())
		}
	}
}

// Pro ouvre aussi les appels (les deux offres comprennent l'audio et la vidéo).
func TestAppelOuvertParPro(t *testing.T) {
	e, _, tok := appelEnv(t)
	j := e.jetonsAppel(t, e.passPaye(t, 2, corpsPro), 1)
	if r := e.appelPaye(tok, j[0]); r.code != 200 {
		t.Fatalf("Pro : %d %q", r.code, r.body)
	}
}

// Jetons faux : 400, rien d'ouvert ; un vrai jeton refusé pour une autre raison (membre
// inconnu, corps, ancien lot de D42-97) n'est pas dépensé.
func TestAppelJetonRefuse(t *testing.T) {
	e, _, tok := appelEnv(t)
	jeton := e.jetonsAppel(t, e.passPaye(t, 3, corpsCommande), 1)[0]
	for _, h := range []string{"PrivateToken token=abc", "PrivateToken " + jeton, "Bearer x", "PrivateToken token=" + enc.EncodeToString(rnd(354))} {
		if r := e.appel(map[string]string{"X-Shh-Membre": tok, "Authorization": h}, `{}`); r.code != 400 || strings.TrimSpace(r.body) != badRequest {
			t.Fatalf("%s : %d %q", h, r.code, r.body)
		}
	}
	if r := e.appel(map[string]string{"X-Shh-Membre": tok}, `{}`); r.code != 402 {
		t.Fatalf("rien d'ouvert : %d %q", r.code, r.body)
	}
	// Membre inconnu : 404 avant toute dépense.
	if r := e.appelPaye(enc.EncodeToString(rnd(32)), jeton); r.code != 404 {
		t.Fatalf("membre inconnu : %d %q", r.code, r.body)
	}
	// Corps faux, ancien champ « jetons » (D42-97) : 400 avant toute dépense.
	for _, b := range []string{`{"x":1}`, `{"jetons":[]}`, `{"sonde":true}`} {
		if r := e.appel(avecJeton(tok, jeton), b); r.code != 400 {
			t.Fatalf("corps %s : %d %q", b, r.code, r.body)
		}
	}
	// Le jeton n'a jamais été dépensé : il ouvre encore les appels.
	if r := e.appelPaye(tok, jeton); r.code != 200 {
		t.Fatalf("jeton gardé : %d %q", r.code, r.body)
	}
}

// Refus du membre : sans en-tête, en-tête mal formé, corps autre que {}, jeton inconnu.
func TestAppelRefus(t *testing.T) {
	e, _, tok := appelEnv(t)
	for nomCas, c := range map[string]struct {
		hdr  map[string]string
		body string
		code int
		want string
	}{
		"sans en-tête": {nil, `{}`, 400, badRequest},
		"mal formé":    {map[string]string{"X-Shh-Membre": "abc"}, `{}`, 400, badRequest},
		"corps":        {map[string]string{"X-Shh-Membre": tok}, `{"x":1}`, 400, badRequest},
		"inconnu":      {map[string]string{"X-Shh-Membre": enc.EncodeToString(rnd(32))}, `{}`, 404, notFound},
	} {
		if r := e.appel(c.hdr, c.body); r.code != c.code || strings.TrimSpace(r.body) != c.want {
			t.Fatalf("%s : %d %q", nomCas, r.code, r.body)
		}
	}
}

// Aucune limite par heure (décision du propriétaire du 15 décembre) : 100 demandes gratuites
// du même membre dans l'heure, puis 100 d'un siège payant, toutes servies.
func TestAppelsSansLimiteParHeure(t *testing.T) {
	e, k, tok := appelEnv(t)
	for i := range 100 {
		if r := e.appel(map[string]string{"X-Shh-Membre": tok}, `{"gratuit":true}`); r.code != 200 {
			t.Fatalf("demande %d : %d %q", i, r.code, r.body)
		}
	}
	autre := entrerAppel(t, e.env, k)
	j := e.jetonsAppel(t, e.passPaye(t, 4, corpsCommande), 1)
	if r := e.appelPaye(autre, j[0]); r.code != 200 {
		t.Fatalf("siège payant : %d %q", r.code, r.body)
	}
	for i := range 100 {
		if r := e.appel(map[string]string{"X-Shh-Membre": autre}, `{}`); r.code != 200 {
			t.Fatalf("siège payant, demande %d : %d %q", i, r.code, r.body)
		}
	}
}

// Appel gratuit (D42-66) : fenêtre de 2 min par salon, comptée par l'horloge du serveur, ouverte
// par la première demande d'identifiants (celle de qui décroche : l'appelant ne fait que sonder,
// campagne d'essais n° 8) ; un second membre y entre pour le temps qui reste ; moins de 10 s
// avant la fin, 429 appel_se_termine ; ensuite 429 appel_attente avec le délai exact jusqu'à
// 30 min après la fin ; puis une nouvelle fenêtre. Corps faux ou jeton avec le corps gratuit : 400.
func TestAppelGratuit(t *testing.T) {
	e, k, tok := appelEnv(t)
	gratuit := func(m string) *httpResp { return e.appel(map[string]string{"X-Shh-Membre": m}, `{"gratuit":true}`) }
	sonde := func(m string) *httpResp {
		return e.appel(map[string]string{"X-Shh-Membre": m}, `{"gratuit":true,"sonde":true}`)
	}
	for _, c := range []struct {
		hdr  map[string]string
		body string
	}{
		{map[string]string{"X-Shh-Membre": tok}, `{"gratuit":false}`},
		{map[string]string{"X-Shh-Membre": tok}, `{"gratuit":1}`},
		{avecJeton(tok, enc.EncodeToString(rnd(354))), `{"gratuit":true}`},
		{map[string]string{"X-Shh-Membre": tok}, `{"gratuit":true,"jetons":[]}`},
		{map[string]string{"X-Shh-Membre": tok}, `{"gratuit":true,"sonde":false}`},
		{map[string]string{"X-Shh-Membre": tok}, `{"sonde":true}`},
	} {
		if r := e.appel(c.hdr, c.body); r.code != 400 || strings.TrimSpace(r.body) != badRequest {
			t.Fatalf("%s : %d %q", c.body, r.code, r.body)
		}
	}
	// L'appelant sonde pendant que ça sonne : rien d'ouvert, aucun identifiant.
	for range 3 {
		if r := sonde(tok); r.code != 200 || strings.TrimSpace(r.body) != `{"gratuit":true,"ttl_s":120}` {
			t.Fatalf("sonde : %d %q", r.code, r.body)
		}
		e.clk.Add(30 * time.Second)
	}
	if u := e.srv.usage.Snapshot(); u.AppelsGratuits != 0 || u.IdentifiantsTurn != 0 {
		t.Fatalf("la sonde a ouvert quelque chose : %+v", u)
	}
	r := gratuit(tok)
	g := jsonDe(t, r)
	if r.code != 200 || g["gratuit"] != true || g["ttl_s"] != float64(120) || g["attente_s"] != float64(32*60) {
		t.Fatalf("ouverture : %d %v", r.code, g)
	}
	nom := g["username"].(string)
	if !strings.HasPrefix(nom, strconv.FormatInt(e.clk.Now().Unix()+120, 10)+":") {
		t.Fatalf("échéance des identifiants : %q", nom)
	}
	e.clk.Add(100 * time.Second)
	autre := entrerAppel(t, e.env, k)
	if r := sonde(autre); r.code != 200 || strings.TrimSpace(r.body) != `{"gratuit":true,"ttl_s":20}` {
		t.Fatalf("sonde, fenêtre ouverte : %d %q", r.code, r.body)
	}
	if g := jsonDe(t, gratuit(autre)); g["ttl_s"] != float64(20) || g["attente_s"] != float64(20+30*60) {
		t.Fatalf("second membre : %v", g)
	}
	e.clk.Add(15 * time.Second) // 5 s avant la fin : refusé, la fenêtre se termine
	if r := gratuit(tok); r.code != 429 || strings.TrimSpace(r.body) != `{"error":"appel_se_termine","retry_after_s":1805}` {
		t.Fatalf("trop tard : %d %q", r.code, r.body)
	}
	if r := sonde(tok); r.code != 429 || strings.TrimSpace(r.body) != `{"error":"appel_se_termine","retry_after_s":1805}` {
		t.Fatalf("sonde trop tard : %d %q", r.code, r.body)
	}
	e.clk.Add(5*time.Second + 30*time.Minute - time.Second)
	if r := gratuit(autre); r.code != 429 || strings.TrimSpace(r.body) != `{"error":"appel_attente","retry_after_s":1}` {
		t.Fatalf("attente : %d %q", r.code, r.body)
	}
	e.clk.Add(time.Second)
	if g := jsonDe(t, gratuit(autre)); g["ttl_s"] != float64(120) {
		t.Fatalf("nouvelle fenêtre : %v", g)
	}
	if u := e.srv.usage.Snapshot(); u.AppelsGratuits != 2 || u.AppelsOuverts != 0 {
		t.Fatalf("compteurs : %+v", u)
	}
}

// D42-43 : identifiants du relais valables 4 h au plus (6 avant), même dans un salon de 24 h : un
// membre exclu ne les garde pas plus longtemps, et un appel dure 4 h au plus. Changer cette durée
// est une décision du propriétaire. Exclu : 403, plus aucun identifiant.
func TestTurnTTLQuatreHeures(t *testing.T) {
	e, _, _ := appelEnv(t)
	k := newKeys()
	alt, shown := e.captchaFor(t, "")
	b := k.salonBody(3, alt, shown)
	b["ttl_hours"] = 24
	expect(t, e.do(req{method: "POST", path: "/api/rooms", hdr: k.createHdr(), body: mustJSON(b)}), 201, "")
	r := jsonOf(t, e.rejoindre(k, false))
	m := membreSalon{r["member_token"].(string), r["nonce_arrivee"].(string), int(r["seat"].(float64))}
	rep := e.appelPaye(m.jeton, e.jetonsAppel(t, e.passPaye(t, 1, corpsCommande), 1)[0])
	if rep.code != 200 {
		t.Fatal(rep.code, rep.body)
	}
	g := jsonDe(t, rep)
	exp, _, _ := strings.Cut(g["username"].(string), ":")
	if g["ttl_s"] != 14400.0 || exp != strconv.FormatInt(e.clk.Now().Add(4*time.Hour).Unix(), 10) {
		t.Fatalf("ttl_s %v, échéance %s", g["ttl_s"], exp)
	}
	// Siège qui a déjà le droit payant : la sonde le dit, sans identifiants.
	if s := e.appel(membreHdr(m.jeton), `{"gratuit":true,"sonde":true}`); s.code != 200 || strings.TrimSpace(s.body) != `{"gratuit":false,"ttl_s":14400}` {
		t.Fatal("sonde payée :", s.code, s.body)
	}
	expect(t, e.exclure(hdrExclure(k.gestion, newKeys()), mustJSON(corpsExclure(newKeys(), &m, 1))), 200, "")
	if x := e.appel(membreHdr(m.jeton), `{}`); x.code != 403 || strings.TrimSpace(x.body) != `{"error":"excluded"}` {
		t.Fatal("exclu :", x.code, x.body)
	}
}

// jsonDe : le corps JSON d'une réponse de e.appel.
func jsonDe(t *testing.T, r *httpResp) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal([]byte(r.body), &m); err != nil {
		t.Fatalf("JSON invalide (%d): %q", r.code, r.body)
	}
	return m
}
