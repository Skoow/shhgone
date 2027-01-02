package api

import (
	"crypto/sha256"
	"encoding/json"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/compte/webauthntest"
)

// Temps de réponse, du routeur à la base (SQLite sur le disque du dossier temporaire), des routes
// les plus attendues à l'écran. Préparation (défi anti-robot, passkey) hors du temps
// mesuré.
//
//	go test -run '^$' -bench 'Route' -benchmem ./internal/api/

func BenchmarkRouteConnexionFin(b *testing.B) {
	e := newEnvCompte(b)
	in := e.inscrire(b, remoteN(0), "banc")
	for i := range b.N {
		b.StopTimer()
		ip := remoteN(i % 5000)
		var d struct {
			Etape   string
			Options json.RawMessage
		}
		w := e.do(req{method: "POST", path: "/api/account/signin/begin", remote: ip, body: []byte(`{}`)})
		if err := json.Unmarshal(w.Body.Bytes(), &d); err != nil {
			b.Fatal(err)
		}
		cred, err := in.auth.Obtenir(d.Options, origineCompte, in.pk)
		if err != nil {
			b.Fatal(err)
		}
		r := req{method: "POST", path: "/api/account/signin/finish", remote: ip, body: mustJSON(e.preuve(b, ip, map[string]any{
			"etape": d.Etape, "credential": json.RawMessage(cred)}))}
		b.StartTimer()
		if w := e.do(r); w.Code != 200 {
			b.Fatal(i, w.Code, w.Body.String())
		}
	}
}

func BenchmarkRouteEcrireCoffre(b *testing.B) {
	e := newEnvCompte(b)
	in := e.inscrire(b, remoteN(0), "banc")
	b.ResetTimer()
	for i := range b.N {
		b.StopTimer()
		e.clk.Add(10 * time.Second) // écritures bornées par compte et par heure
		r := req{method: "PUT", path: "/api/account/vault/private", remote: remoteN(i % 5000), hdr: sess(in.session),
			body: mustJSON(map[string]any{"if_gen": i + 1, "blob": coffreB64("SHH-ACCT1", uint64(i+2))})}
		b.StartTimer()
		if w := e.do(r); w.Code != 200 {
			b.Fatal(i, w.Code, w.Body.String())
		}
	}
}

func BenchmarkRouteEtatCompte(b *testing.B) {
	e := newEnvCompte(b)
	in := e.inscrire(b, remoteN(0), "banc")
	b.ResetTimer()
	for i := range b.N {
		if w := e.do(req{method: "GET", path: "/api/account", remote: remoteN(i % 5000), hdr: sess(in.session)}); w.Code != 200 {
			b.Fatal(i, w.Code, w.Body.String())
		}
	}
}

func BenchmarkRouteEtatService(b *testing.B) {
	e := newEnvCompte(b)
	e.servir(Reglages{Comptes: e.svc})
	for i := range b.N {
		if w := e.do(req{method: "GET", path: "/api/status", remote: remoteN(i % 5000)}); w.Code != 200 {
			b.Fatal(i, w.Code, w.Body.String())
		}
	}
}

// BenchmarkRoutePage : une page du site (hors /api), avec son compteur par adresse.
func BenchmarkRoutePage(b *testing.B) {
	e := newEnv(b, false, nil)
	r := req{method: "GET", path: "/"}
	for i := range b.N {
		r.remote = remoteN(i % 5000)
		if w := e.do(r); w.Code != 200 {
			b.Fatal(i, w.Code)
		}
	}
}

func BenchmarkRouteSignaler(b *testing.B) {
	e, _ := envSignalements(b)
	x, y := e.gens(b, remoteN(0), "bob"), e.gens(b, remoteN(1), "lea")
	e.vieux(b)
	corps := mustJSON(corpsSignalement(x, y, 1, e.jetonsAnnuaire(b, y.session, "signalement", 1)[0]))
	for i := range b.N {
		b.StopTimer()
		if _, err := e.cdb.Exec(`DELETE FROM annuaire_depenses; DELETE FROM signalements`); err != nil {
			b.Fatal(err)
		}
		b.StartTimer()
		if w := e.do(req{method: "POST", path: "/api/reports", remote: remoteN(i % 5000), body: corps}); w.Code != 200 {
			b.Fatal(i, w.Code, w.Body.String())
		}
	}
}

func BenchmarkRouteBlocage(b *testing.B) {
	e, _ := envSignalements(b)
	x, y := e.gens(b, remoteN(0), "bob"), e.gens(b, remoteN(1), "lea")
	if w := e.poster("/api/reports", corpsSignalement(x, y, 5, e.jetonsAnnuaire(b, y.session, "signalement", 1)[0])); w.Code != 200 {
		b.Fatal(w.Body.String())
	}
	if _, err := e.cdb.Exec(`UPDATE blocages SET niveau=1, fin=?`, (jourEnv+3)*86400); err != nil {
		b.Fatal(err)
	}
	for nom, corps := range map[string][]byte{"read": mustJSON(corpsLimite(x)), "contest": mustJSON(corpsContestation(x))} {
		b.Run(nom, func(b *testing.B) {
			for i := range b.N {
				b.StopTimer()
				if _, err := e.cdb.Exec(`DELETE FROM contestations; UPDATE blocages SET conteste=0`); err != nil {
					b.Fatal(err)
				}
				b.StartTimer()
				if w := e.do(req{method: "POST", path: "/api/limited/" + nom, remote: remoteN(i % 5000), body: corps}); w.Code != 200 {
					b.Fatal(i, w.Code, w.Body.String())
				}
			}
		})
	}
}

// cas : une route et sa demande n° i, préparée hors du temps mesuré.
type cas struct {
	nom string
	r   func(b *testing.B, i int) req
}

func mesurerRoutes(b *testing.B, e envCompte, l []cas) {
	for _, c := range l {
		b.Run(c.nom, func(b *testing.B) {
			for i := range b.N {
				b.StopTimer()
				r := c.r(b, i)
				b.StartTimer()
				if w := e.do(r); w.Code >= 300 {
					b.Fatal(i, w.Code, w.Body.String())
				}
			}
		})
	}
}

// lettres : n en lettres minuscules, pour un pseudo neuf à chaque tour.
func lettres(n int) string {
	s := []byte("zzzzz")
	for i := range s {
		s[i] = "abcdefgh"[n>>(3*i)&7]
	}
	return "q" + string(s)
}

// Routes du compte que ne mesure aucun autre banc.
func BenchmarkRoutesCompte(b *testing.B) {
	e := newEnvCompte(b)
	sql := func(b *testing.B, q string, args ...any) {
		b.Helper()
		if _, err := e.cdb.Exec(q, args...); err != nil {
			b.Fatal(err)
		}
	}
	in := e.inscrire(b, remoteN(0), "banc")
	s, tour := in.session, 0
	ip := func() string { tour++; return remoteN(tour % 5000) }
	// neuve : session récente.
	neuve := func(b *testing.B) { s = e.recup(b, ip(), in) }
	lire := func(chemin string) func(*testing.B, int) req {
		return func(*testing.B, int) req { return req{method: "GET", path: chemin, remote: ip(), hdr: sess(s)} }
	}
	poste := func(chemin string, corps map[string]any) req {
		return req{method: "POST", path: "/api/account/" + chemin, remote: ip(), hdr: sess(s), body: mustJSON(corps)}
	}
	etape := func(b *testing.B, chemin string, corps map[string]any) (string, json.RawMessage) {
		w := e.do(poste(chemin, corps))
		expect(b, w, 200, "")
		return etapeOptions(b, w.Body.Bytes())
	}
	ajout := func(b *testing.B) (req, *webauthntest.Passkey) {
		e.clk.Add(24 * time.Hour)
		neuve(b)
		sql(b, `DELETE FROM passkeys WHERE cred_id<>?`, in.pk.ID)
		et, opts := etape(b, "passkeys/begin", map[string]any{})
		cred, p, err := webauthntest.Nouveau(webauthntest.ES256).Creer(opts, origineCompte, "")
		if err != nil {
			b.Fatal(err)
		}
		return poste("passkeys/finish", map[string]any{"etape": et, "credential": json.RawMessage(cred), "env": enc.EncodeToString(rnd(60)),
			"etiquette": enc.EncodeToString(rnd(64))}), p
	}
	reauthFin := func(b *testing.B) req {
		et, opts := etape(b, "reauth/begin", map[string]any{"but": "compte"})
		cred, err := in.auth.Obtenir(opts, origineCompte, in.pk)
		if err != nil {
			b.Fatal(err)
		}
		return poste("reauth/finish", map[string]any{"but": "compte", "etape": et, "credential": json.RawMessage(cred)})
	}
	mesurerRoutes(b, e, []cas{
		{"passkeys", lire("/api/account/passkeys")},
		{"recovery-envelope", lire("/api/account/recovery/envelope")},
		{"export", lire("/api/account/export")},
		{"signin-begin", func(*testing.B, int) req { return poste("signin/begin", map[string]any{}) }},
		{"reauth-begin", func(*testing.B, int) req { return poste("reauth/begin", map[string]any{"but": "compte"}) }},
		{"reauth-finish", func(b *testing.B, _ int) req { return reauthFin(b) }},
		{"passkeys-begin", func(b *testing.B, _ int) req { neuve(b); return poste("passkeys/begin", map[string]any{}) }},
		{"passkeys-finish", func(b *testing.B, _ int) req { r, _ := ajout(b); return r }},
		{"passkeys-remove", func(b *testing.B, _ int) req {
			r, p := ajout(b)
			expect(b, e.do(r), 200, "")
			return poste("passkeys/remove", map[string]any{"cred_id": enc.EncodeToString(p.ID)})
		}},
		{"passkeys-envelope", func(b *testing.B, i int) req {
			if i == 0 {
				neuve(b)
				expect(b, e.do(reauthFin(b)), 200, "")
			}
			sql(b, `DELETE FROM enveloppes`)
			return poste("passkeys/envelope", map[string]any{"env": enc.EncodeToString(rnd(60))})
		}},
		{"passkeys-rename", func(*testing.B, int) req {
			return poste("passkeys/rename", map[string]any{"cred_id": enc.EncodeToString(in.pk.ID), "etiquette": enc.EncodeToString(rnd(64))})
		}},
		{"username-check", func(b *testing.B, i int) req {
			e.clk.Add(15 * time.Second)
			return poste("username/check", map[string]any{"p_canon": lettres(i), "pseudo": lettres(i)})
		}},
		{"username", func(b *testing.B, _ int) req {
			e.clk.Add(15 * time.Second)
			sql(b, `DELETE FROM pseudos_liberes`)
			sql(b, `UPDATE comptes SET pseudo_jour=0`)
			return poste("username", map[string]any{"p_canon": "p" + lettres(tour), "pseudo": "p" + lettres(tour)})
		}},
		{"recovery-renew", func(b *testing.B, _ int) req {
			neuve(b)
			aR := rnd(32)
			vr := sha256.Sum256(aR)
			in.aR = enc.EncodeToString(aR)
			return poste("recovery/renew", map[string]any{"v_r": enc.EncodeToString(vr[:]), "env_r": enc.EncodeToString(rnd(60))})
		}},
		{"signout", func(b *testing.B, _ int) req { neuve(b); return poste("signout", map[string]any{}) }},
		{"signup-finish", func(b *testing.B, _ int) req {
			et, opts := e.debutInscription(b, ip())
			cred, _, err := webauthntest.Nouveau(webauthntest.ES256).Creer(opts, origineCompte, "")
			if err != nil {
				b.Fatal(err)
			}
			p := "r" + lettres(tour)
			return req{method: "POST", path: "/api/account/signup/finish", remote: remoteN(tour % 5000), body: mustJSON(corpsFin(et, cred, p, rnd(32)))}
		}},
		{"captcha", lire("/api/captcha")},
		{"healthz", func(*testing.B, int) req { return req{method: "GET", path: "/healthz", remote: "127.0.0.1:1"} }},
	})
}

// Routes de l'annuaire et des Moments que ne mesure aucun autre banc.
func BenchmarkRoutesAnnuaire(b *testing.B) {
	e, _ := envMoments(b)
	sql := func(b *testing.B, q string, args ...any) {
		b.Helper()
		if _, err := e.cdb.Exec(q, args...); err != nil {
			b.Fatal(err)
		}
	}
	x, y := e.gens(b, remoteN(0), "bob"), e.gens(b, remoteN(1), "lea")
	sql(b, `UPDATE annuaire SET cle_recherche=randomblob(32)`)
	e.placeMoments(b, x)
	m, octets := e.publierMoment(b, x)
	sql(b, `CREATE TABLE copie AS SELECT * FROM moments`)
	remettre := func(b *testing.B, masque bool) {
		sql(b, `DELETE FROM moments`)
		sql(b, `INSERT INTO moments SELECT * FROM copie`)
		if masque {
			sql(b, `UPDATE moments SET masque=x'01', motif=5, etat=1`)
		}
	}
	c, _ := creation("velo", 7, e.jetonsAnnuaire(b, y.session, "identite", 1)[0])
	expect(b, e.do(req{method: "POST", path: "/api/identities", body: mustJSON(c)}), 200, "")
	ecriture := c["ecriture"].(map[string]any)
	sb, _ := enc.DecodeString(x.sBoite)
	boite := annuaire.Boite([32]byte(sb))
	lire := func(chemin string) func(*testing.B, int) req {
		return func(_ *testing.B, i int) req {
			return req{method: "GET", path: chemin, remote: remoteN(i % 5000), hdr: sess(y.session)}
		}
	}
	poste := func(i int, chemin string, corps any) req {
		return req{method: "POST", path: chemin, remote: remoteN(i % 5000), body: mustJSON(corps)}
	}
	signalement := corpsSignalementMoment(y, m, 5, e.jetonsAnnuaire(b, y.session, "signalement", 1)[0])
	jeton := map[string]any{"jeton": e.jetonsAnnuaire(b, y.session, "recherche", 1)[0]}
	reponse := func(b *testing.B, chemin string, corps map[string]any) map[string]any {
		w := e.poster(chemin, corps)
		expect(b, w, 200, "")
		return jsonOf(b, w)
	}
	lister := func(b *testing.B) map[string]any {
		sql(b, `DELETE FROM annuaire_depenses`)
		return map[string]any{"fenetre": reponse(b, "/api/directory/window", jeton)["fenetre"], "ik": enc.EncodeToString(x.ik())}
	}
	ex := compte.Exercice(e.clk.Now())
	permis, finir := e.demandePermis(b, ex)
	w := e.do(req{method: "POST", path: "/api/identities/permits", hdr: sess(y.session), body: mustJSON(permis)})
	expect(b, w, 200, "")
	jetable := finir(jsonOf(b, w))["jetable"]
	texteDossier := enc.EncodeToString(rnd(16384))
	mesurerRoutes(b, e, []cas{
		{"permits-keys", lire("/api/identities/permits/keys")},
		{"permits", func(_ *testing.B, i int) req {
			e.clk.Add(2 * time.Minute)
			r := poste(i, "/api/identities/permits", permis)
			r.hdr = sess(y.session)
			return r
		}},
		{"renew", func(b *testing.B, i int) req {
			sql(b, `DELETE FROM annuaire_depenses`)
			sql(b, `UPDATE annuaire SET exercice=exercice-1 WHERE h IS NULL`)
			return poste(i, "/api/identities/renew", map[string]any{"s_boite": ecriture["s_boite"], "exercice": ex, "permis": jetable})
		}},
		{"refund", func(b *testing.B, i int) req {
			sql(b, `DELETE FROM permis_rendus`)
			sql(b, `INSERT INTO permis_rendus(boite, exercice, jetable) SELECT boite, ?, 1 FROM annuaire WHERE h IS NULL`, ex)
			return poste(i, "/api/identities/refund", map[string]any{"s_boite": ecriture["s_boite"], "exercice": ex, "demande": permis["jetable"]})
		}},
		{"support-read", lire("/api/support")},
		{"support", func(b *testing.B, i int) req {
			sql(b, `DELETE FROM dossiers`)
			r := poste(i, "/api/support", map[string]any{"texte": texteDossier, "capture": false})
			r.hdr = sess(y.session)
			return r
		}},
		{"key", lire("/api/directory/key")},
		{"token-keys", lire("/api/directory/token-keys")},
		{"identities-keypackages", func(_ *testing.B, i int) req {
			return poste(i, "/api/identities/keypackages", map[string]any{"s_boite": ecriture["s_boite"], "kps": []string{enc.EncodeToString(rnd(2780))}, "dernier_recours": 0})
		}},
		{"qr", func(_ *testing.B, i int) req {
			return poste(i, "/api/requests/"+enc.EncodeToString(boite[:])+"/qr", map[string]any{"s_boite": x.sBoite, "qr": enc.EncodeToString(rnd(32)), "garde": true})
		}},
		{"moments-list", func(b *testing.B, i int) req { return poste(i, "/api/moments/list", lister(b)) }},
		{"moments-segment", func(b *testing.B, i int) req {
			lecture := reponse(b, "/api/moments/list", lister(b))["moments"].([]any)[0].(map[string]any)["jeton"].(string)
			return req{method: "GET", path: "/api/moments/segments/0", remote: remoteN(i % 5000), hdr: auth(lecture)}
		}},
		{"moments-contest", func(b *testing.B, i int) req {
			remettre(b, true)
			return poste(i, "/api/moments/contest", x.corpsGeste(2, m, octets[:16384]))
		}},
		{"moments-report", func(b *testing.B, i int) req {
			remettre(b, false)
			sql(b, `DELETE FROM annuaire_depenses`)
			return poste(i, "/api/moments/report", signalement)
		}},
		{"moments-delete", func(b *testing.B, i int) req {
			remettre(b, false)
			return poste(i, "/api/moments/delete", x.corpsGeste(1, m, nil))
		}},
	})
}
