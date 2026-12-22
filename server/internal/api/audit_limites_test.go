package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/share"
)

// Audit « rien ne se modifie depuis le navigateur » (docs/suivi/2026-12-05-audit-limites-serveur.md) :
// requêtes forgées comme par un client modifié, contre les vrais handlers. Chaque test complète
// ceux qui existent déjà (le tableau de l'audit les cite) là où une limite n'était prouvée qu'au
// niveau d'un paquet, pas par HTTP.

// creerPartageAvec : POST /api/shares depuis remote, avec les en-têtes de plus extra et les
// champs de plus du corps champs ; rend le code et la réponse. Adresse choisie par l'appelant
// (pas le compteur global de creerAvec).
func creerPartageAvec(t *testing.T, e *env, remote string, k keys, bucket int, extra map[string]string, champs map[string]any) (int, created) {
	t.Helper()
	alt, shown := e.captchaFor(t, remote)
	h := k.createHdr()
	for a, b := range extra {
		h[a] = b
	}
	corps := k.createBody(bucket, 1, alt, shown)
	for a, b := range champs {
		corps[a] = b
	}
	w := e.do(req{method: "POST", path: "/api/shares", hdr: h, body: mustJSON(corps), remote: remote})
	c := created{k: k}
	if w.Code == 201 {
		if err := json.Unmarshal(w.Body.Bytes(), &c); err != nil {
			t.Fatal(err)
		}
	}
	return w.Code, c
}

// TestAuditPartageGratuitForge : un partage gratuit ne prend jamais les limites d'une offre
// payante, quoi que dise la requête : champ « tier » ou « offre » ajouté au corps (JSON strict),
// palier d'une offre payante à la création ou à l'agrandissement, durée de 3 ou 7 jours, plus
// de 10 ouvertures. La formule ne vient que d'un jeton anonyme vérifié (jetonDeCreation).
func TestAuditPartageGratuitForge(t *testing.T) {
	e := newEnv(t, false, nil)
	const remote = "198.51.100.71:4444"
	// Champs de formule ajoutés au corps : refusés (clé inconnue), rien de créé.
	for _, champ := range []map[string]any{{"tier": 2}, {"offre": "pro"}, {"ttl_hours": 168}, {"max_opens": 100}} {
		if code, _ := creerPartageAvec(t, e, remote, newKeys(), 1, nil, champ); code != 400 {
			t.Fatalf("champ forgé %v accepté : %d", champ, code)
		}
	}
	// Paliers payants (5 et 10 Gio) sans jeton : refusés à la création.
	for _, b := range []int{share.PaidBuckets[0], share.PaidBuckets[1], share.PaidBuckets[2]} {
		if code, _ := creerPartageAvec(t, e, remote, newKeys(), b, nil, nil); code != 400 {
			t.Fatalf("palier payant %d sans jeton : %d", b, code)
		}
	}
	// Aucune de ces requêtes n'a compté comme création (refus avant la réservation).
	if !e.srv.lim.Newcomer(netip.MustParseAddrPort(remote).Addr()) {
		t.Fatal("création ou octets comptés pour des requêtes refusées")
	}
	code, c := creerPartageAvec(t, e, remote, newKeys(), 1, nil, nil)
	if code != 201 {
		t.Fatal("création gratuite :", code)
	}
	// Agrandir jusqu'à un palier payant : refusé.
	for _, b := range []int{share.PaidBuckets[0], share.PaidBuckets[1]} {
		w := e.do(req{method: "POST", path: "/api/shares/grow", hdr: auth(c.UploadToken), body: mustJSON(map[string]int{"bucket": b})})
		expect(t, w, 400, badRequest)
	}
	for n := 0; n < c.Segments; n++ {
		expect(t, e.do(req{method: "PUT", path: fmt.Sprintf("/api/shares/segments/%d", n), body: rnd(share.SegmentSize(1, n)),
			hdr: auth(c.UploadToken)}), 204, "")
	}
	fin := func(opens, ttl int) *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/shares/finalize", hdr: auth(c.UploadToken), body: mustJSON(c.k.finBody(opens, ttl, 1))})
	}
	// Durées des offres payantes (2, 3, 7 jours) ou inconnues, ouvertures hors de 1 à 10 : 400,
	// et la finalisation reste possible ensuite (rien n'est consommé par un refus).
	for _, cas := range []struct{ opens, ttl int }{
		{10, 48}, {10, 72}, {10, 168}, {10, 25}, {10, 0}, {10, -1},
		{11, 24}, {100, 24}, {0, 24}, {-1, 24},
	} {
		expect(t, fin(cas.opens, cas.ttl), 400, badRequest)
	}
	w := fin(share.MaxOpens, 24)
	expect(t, w, 200, "")
	if s := jsonOf(t, w)["expires_in_s"].(float64); s > 24*3600+900 {
		t.Fatal("durée au-delà de 24 h :", s)
	}
}

// TestAuditJetonAltere : un jeton anonyme (Privacy Pass) dont un seul bit change (nonce,
// empreinte du défi, identifiant de clé, signature) est refusé par POST /api/shares (400), et
// ce refus ne dépense pas le vrai jeton ; le vrai jeton ne sert qu'une fois ; un jeton signé
// par la clé d'avant-hier est refusé (clés du jour et de la veille seulement).
func TestAuditJetonAltere(t *testing.T) {
	e := newEnvPaiement(t)
	pass := e.passPaye(t, 1, corpsCommande)
	j := e.jetonsPour(t, pass, "plus", 2)
	brut, err := enc.DecodeString(j[0])
	if err != nil || len(brut) != 354 {
		t.Fatal("jeton :", len(brut), err)
	}
	pt := func(b []byte) map[string]string {
		return map[string]string{"Authorization": "PrivateToken token=" + enc.EncodeToString(b)}
	}
	n := 0
	remote := func() string { n++; return fmt.Sprintf("192.0.2.%d:4444", n) }
	// Octets 2 à 33 : nonce ; 34 à 65 : empreinte du défi ; 66 à 97 : identifiant de la clé ;
	// 98 à 353 : signature.
	for _, pos := range []int{0, 1, 10, 40, 80, 98, 200, 353} {
		faux := bytes.Clone(brut)
		faux[pos] ^= 1
		if code, _ := creerPartageAvec(t, e.env, remote(), newKeys(), 1, pt(faux), nil); code != 400 {
			t.Fatalf("jeton altéré à l'octet %d accepté : %d", pos, code)
		}
	}
	// Tronqué, allongé : refusés.
	for _, faux := range [][]byte{brut[:353], append(bytes.Clone(brut), 0)} {
		if code, _ := creerPartageAvec(t, e.env, remote(), newKeys(), 1, pt(faux), nil); code != 400 {
			t.Fatal("jeton de mauvaise longueur accepté :", len(faux), code)
		}
	}
	// Le vrai jeton n'a pas été dépensé par ces refus ; il ne sert qu'une fois.
	if code, _ := creerPartageAvec(t, e.env, remote(), newKeys(), 1, pt(brut), nil); code != 201 {
		t.Fatal("vrai jeton refusé après des essais altérés :", code)
	}
	if code, _ := creerPartageAvec(t, e.env, remote(), newKeys(), 1, pt(brut), nil); code != 400 {
		t.Fatal("jeton rejoué accepté :", code)
	}
	// Deux jours plus tard : la clé qui a signé j[1] n'est plus acceptée.
	e.clk.Add(48 * time.Hour)
	vieux, _ := enc.DecodeString(j[1])
	if code, _ := creerPartageAvec(t, e.env, remote(), newKeys(), 1, pt(vieux), nil); code != 400 {
		t.Fatal("jeton d'avant-hier accepté :", code)
	}
}

// TestAuditAdresseForgee : sans proxy de confiance devant lui, le serveur ne lit ni
// X-Forwarded-For ni X-Shh-Client-IP envoyés par le client : changer ces en-têtes à chaque
// requête ne donne pas de nouveaux envois en cours (limits.PendingPer48) ni de nouvelles créations.
func TestAuditAdresseForgee(t *testing.T) {
	e := newEnv(t, false, nil)
	const remote = "198.51.100.72:4444"
	for i := range limits.PendingPer48 {
		faux := map[string]string{"X-Forwarded-For": fmt.Sprintf("203.0.113.%d", 10+i), "X-Shh-Client-IP": fmt.Sprintf("192.0.2.%d", 10+i)}
		if code, _ := creerPartageAvec(t, e, remote, newKeys(), 1, faux, nil); code != 201 {
			t.Fatal("création", i+1, code)
		}
	}
	faux := map[string]string{"X-Forwarded-For": "203.0.113.99", "X-Shh-Client-IP": "192.0.2.99"}
	if code, _ := creerPartageAvec(t, e, remote, newKeys(), 1, faux, nil); code != 429 {
		t.Fatal("envoi en cours accepté avec une adresse forgée :", code)
	}
	// Créations comptées à l'adresse réelle, jamais aux adresses forgées.
	if e.srv.lim.Newcomer(netip.MustParseAddrPort(remote).Addr()) {
		t.Fatal("créations non comptées à l'adresse réelle")
	}
	for _, a := range []string{"203.0.113.10", "192.0.2.10", "203.0.113.99", "192.0.2.99"} {
		if !e.srv.lim.Newcomer(netip.MustParseAddr(a)) {
			t.Fatal("création comptée à une adresse forgée :", a)
		}
	}
}

// TestAuditSalonOffreForgee : salons. Un compte Pro ne dépasse pas les bornes techniques (20
// places, 7 jours ; une durée de 2 ou 14 jours est refusée à la création comme aux réglages) ; un
// compte gratuit qui ajoute un champ d'offre au corps, un pass forgé en en-tête ou un jeton
// forgé ne prend pas les limites payantes (1 salon ouvert ; 20 places pour toutes les offres depuis D42-102).
func TestAuditSalonOffreForgee(t *testing.T) {
	e, _ := newEnvSalonCompteOffre(t, false, 2)
	in := e.inscrire(t, remoteA, "lea")
	var p paiement.Pass
	p[0] = 1
	if code, body := lierPassHTTP(e.envCompte, in.session, p); code != 200 {
		t.Fatal("pass :", code, body)
	}
	for _, cas := range []struct{ places, ttl int }{{21, 24}, {20, 48}, {20, 336}, {20, 25}, {1, 24}} {
		if code, body := e.creerPour(t, newKeys(), in.session, remoteA, cas.places, cas.ttl); code != 400 {
			t.Fatal("Pro hors bornes", cas, code, body)
		}
	}
	k := newKeys()
	if code, body := e.creerPour(t, k, in.session, remoteA, 20, 24); code != 201 {
		t.Fatal("Pro, 20 places, 24 h :", code, body)
	}
	expect(t, e.reglages(manage(k), map[string]any{"max_members": 21}, remoteA), 400, badRequest)
	expect(t, e.reglages(manage(k), map[string]any{"renouveler_h": 48}, remoteA), 400, badRequest)

	// Compte gratuit (sans pass) sur une autre connexion.
	in2 := e.inscrire(t, remoteB, "zoe")
	const gratuit = `{"error":"palier","salons":1,"places":20,"heures":24}`
	creer := func(k keys, places int, extra map[string]string, champs map[string]any) (int, string) {
		t.Helper()
		alt, shown := e.captchaFor(t, remoteB)
		h := k.createHdr()
		h["X-Shh-Session"] = in2.session
		for a, b := range extra {
			h[a] = b
		}
		b := k.salonBody(places, alt, shown)
		for a, v := range champs {
			b[a] = v
		}
		w := e.do(req{method: "POST", path: "/api/rooms", hdr: h, remote: remoteB, body: mustJSON(b)})
		return w.Code, w.Body.String()
	}
	for _, champ := range []map[string]any{{"offre": 2}, {"places_max": 10}, {"salons": 10}} {
		if code, body := creer(newKeys(), 10, nil, champ); code != 400 {
			t.Fatal("champ forgé accepté :", champ, code, body)
		}
	}
	forges := []map[string]string{
		{"X-Shh-Pass": enc.EncodeToString(p[:])},
		{"Authorization": "PrivateToken token=" + enc.EncodeToString(rnd(354))},
	}
	if code, body := creer(newKeys(), 4, nil, nil); code != 201 {
		t.Fatal("gratuit, 1er salon :", code, body)
	}
	for _, h := range forges {
		if code, body := creer(newKeys(), 4, h, nil); code != 429 || !strings.HasPrefix(body, `{"error":"salon_jour",`) {
			t.Fatal("2e salon du jour avec un en-tête forgé :", h, code, body)
		}
	}
	// ROBUSTESSE-3 (6 décembre) : limite atteinte dite avant la preuve anti-robot (aucune preuve
	// jointe : 409 palier pour la durée, 429 salon_jour pour le 2e salon du jour, pas 400).
	h := newKeys().createHdr()
	h["X-Shh-Session"] = in2.session
	w := e.do(req{method: "POST", path: "/api/rooms", hdr: h, remote: remoteB, body: mustJSON(newKeys().salonBody(4, "", ""))})
	if w.Code != 429 || !strings.HasPrefix(w.Body.String(), `{"error":"salon_jour",`) {
		t.Fatal("limite du jour avant l'anti-robot :", w.Code, w.Body.String())
	}
	b := newKeys().salonBody(4, "", "")
	b["ttl_hours"] = 72
	w = e.do(req{method: "POST", path: "/api/rooms", hdr: h, remote: remoteB, body: mustJSON(b)})
	if w.Code != 409 || w.Body.String() != gratuit {
		t.Fatal("palier avant l'anti-robot :", w.Code, w.Body.String())
	}
}
