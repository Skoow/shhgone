package api

import (
	"encoding/json"
	"testing"
	"time"
)

// Temps de réponse, du routeur à la base (SQLite sur le disque du dossier temporaire), des routes
// les plus attendues à l'écran. Préparation (défi anti-robot, passkey, création) hors du temps
// mesuré ; Argon2id est calculé par le client.
//
//	go test -run '^$' -bench 'Route' -benchmem ./internal/api/

func BenchmarkRouteOuvrirPartage(b *testing.B) {
	const ouvertures = 10
	e := newEnv(b, false, nil)
	var r req
	for i := range b.N {
		if i%ouvertures == 0 {
			b.StopTimer()
			k := newKeys()
			c := e.create(b, remoteN(i%5000), k, 1, ouvertures)
			e.upload(b, c, 1)
			r = req{method: "POST", path: "/api/shares/unlock", hdr: access(k), body: mustJSON(map[string]string{"proof": enc.EncodeToString(k.preuve)})}
			b.StartTimer()
		}
		r.remote = remoteN(i % 5000)
		if w := e.do(r); w.Code != 200 {
			b.Fatal(i, w.Code, w.Body.String())
		}
	}
}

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
			"etape": d.Etape, "credential": json.RawMessage(cred), "persistante": false, "etiquette": ""}))}
		b.StartTimer()
		if w := e.do(r); w.Code != 200 {
			b.Fatal(i, w.Code, w.Body.String())
		}
	}
}

// Entrées d'invités (la reprise du siège du créateur est bornée par heure), dans un
// salon neuf dès que le précédent est plein.
func BenchmarkRouteEntrerSalon(b *testing.B) {
	const places = 10
	e, _ := salonEnvMax(b, 1<<20)
	var r req
	for i := range b.N {
		if i%(places-1) == 0 {
			b.StopTimer()
			k := newKeys()
			ip := remoteN(i % 5000)
			alt, shown := e.captchaFor(b, ip)
			w := e.do(req{method: "POST", path: "/api/rooms", remote: ip, hdr: k.createHdr(), body: mustJSON(k.salonBody(places, alt, shown))})
			if w.Code != 201 {
				b.Fatal(i, w.Code, w.Body.String())
			}
			r = req{method: "POST", path: "/api/rooms/join", hdr: acces(k), body: mustJSON(map[string]string{"proof": enc.EncodeToString(k.preuve)})}
			b.StartTimer()
		}
		r.remote = remoteN(i % 5000)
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
