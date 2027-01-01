package api

import (
	"encoding/json"
	"testing"
	"time"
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
			"etape": d.Etape, "credential": json.RawMessage(cred), "persistante": false}))}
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
