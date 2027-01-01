package api

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/json"
	"errors"
	"net/netip"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/cloudflare/circl/blindsign/blindrsa"
	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/privacypass"
)

func newEnvEspace(t testing.TB, fichiers bool) envCompte {
	e, _ := newEnvPlaces(t, fichiers)
	return e
}

// newEnvPlaces : annuaire et boîtes réunis, place donnée par les vrais jetons d'espace.
func newEnvPlaces(t testing.TB, fichiers bool) (envCompte, *boites.Service) {
	t.Helper()
	e := newEnvCompte(t)
	db, err := boites.OuvrirBase(filepath.Join(e.dir, "messagerie.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	b, err := boites.NewService(db, func([]byte) error { return nil }, e.clk.Now, 1<<40, 1<<40, nil)
	if err != nil {
		t.Fatal(err)
	}
	var places annuaire.Places
	if fichiers {
		places = b
	}
	e.cles.Annuaire[0] = 1
	a, err := annuaire.NewService(annuaire.Config{DB: e.cdb, Cles: e.cles, Limites: e.srv.lim, Now: e.clk.Now, Emetteur: "shhgone.test", Places: places})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.Close() })
	if err := b.OuvrirFichiers(&blob.Store{Dir: filepath.Join(e.dir, "fichiers")}, func() bool { return false }, 1<<42, a.VerifierEspace); err != nil {
		t.Fatal(err)
	}
	e.servir(Reglages{Comptes: e.svc, Annuaire: a})
	return e, b
}

type cleEspace struct{ Jour, Sorte, SPKI, Sig string }

func (e envCompte) clesEspace(t testing.TB) []cleEspace {
	t.Helper()
	var r struct{ Espace []cleEspace }
	w := e.do(req{method: "GET", path: "/api/directory/token-keys"})
	if json.Unmarshal(w.Body.Bytes(), &r); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	return r.Espace
}

// aveugles : n demandes de jetons pour cette clé, et de quoi finir le jeton i avec sa signature.
func aveugles(t testing.TB, c cleEspace, n int) ([]string, func(i int, sig string) string) {
	t.Helper()
	k, _ := enc.DecodeString(c.SPKI)
	pk, err := x509.ParsePKCS1PublicKey(k[72:])
	if err != nil {
		t.Fatal(err)
	}
	cl, _ := blindrsa.NewClient(blindrsa.SHA384PSSDeterministic, pk)
	kid, defi := sha256.Sum256(k), sha256.Sum256(privacypass.Defi("shhgone.test"))
	reqs, msgs, etats := make([]string, n), make([][]byte, n), make([]blindrsa.State, n)
	for i := range reqs {
		msgs[i] = slices.Concat([]byte{0, 2}, rnd(32), defi[:], kid[:])
		b, etat, err := cl.Blind(rand.Reader, msgs[i])
		if err != nil {
			t.Fatal(err)
		}
		reqs[i], etats[i] = enc.EncodeToString(append([]byte{0, 2, kid[31]}, b...)), etat
	}
	return reqs, func(i int, sig string) string {
		b, _ := enc.DecodeString(sig)
		f, err := cl.Finalize(etats[i], b)
		if err != nil {
			t.Fatal(err)
		}
		return enc.EncodeToString(append(msgs[i], f...))
	}
}

// lotEspace : corps d'une demande de n jetons pour cette clé.
func lotEspace(t testing.TB, c cleEspace, n int) []byte {
	reqs, _ := aveugles(t, c, n)
	return mustJSON(map[string]any{"jour": c.Jour, "requetes": reqs})
}

// jetonsEspace : un lot fini de chacune des clés.
func (e envCompte) jetonsEspace(t testing.TB, session string, cles []cleEspace) []string {
	t.Helper()
	var out []string
	for _, c := range cles {
		reqs, finir := aveugles(t, c, annuaire.LotEspace)
		w := e.do(e.espace(session, mustJSON(map[string]any{"jour": c.Jour, "requetes": reqs})))
		var r struct{ Signatures []string }
		if json.Unmarshal(w.Body.Bytes(), &r); w.Code != 200 || len(r.Signatures) != len(reqs) {
			t.Fatal(w.Code, w.Body)
		}
		for i, s := range r.Signatures {
			out = append(out, finir(i, s))
		}
	}
	return out
}

type placeRendue struct{ Etat, Signature string }

// rendre : requête sans session.
func (e envCompte) rendre(t testing.TB, jetons, demandes []string, remote string) []placeRendue {
	t.Helper()
	corps := mustJSON(map[string]any{"jetons": jetons, "demandes": demandes})
	w := e.do(req{method: "POST", path: "/api/directory/space/return", remote: remote, body: corps})
	var r struct{ Places []placeRendue }
	if json.Unmarshal(w.Body.Bytes(), &r); w.Code != 200 || len(r.Places) != len(jetons) || len(corps) > maxRenduJSON {
		t.Fatal(w.Code, w.Body, len(corps))
	}
	return r.Places
}

// bancEnvois : boîtes neuves où un même lecteur envoie.
type bancEnvois struct {
	e       envCompte
	b       *boites.Service
	moi     [32]byte
	session string
	cles    []cleEspace
}

func newBancEnvois(t testing.TB) *bancEnvois {
	e, b := newEnvPlaces(t, true)
	return &bancEnvois{e, b, [32]byte(rnd(32)), e.inscrire(t, remoteA, "lea").session, e.clesEspace(t)}
}

func (x *bancEnvois) boite(t testing.TB) ([32]byte, [16]byte) {
	t.Helper()
	ecriture := [32]byte(rnd(32))
	boite, err := x.b.Creer(ecriture, [][32]byte{x.moi, [32]byte(rnd(32))}, []byte{1})
	if err != nil {
		t.Fatal(err)
	}
	return ecriture, boite
}

func (x *bancEnvois) envoyer(ecriture [32]byte, morceaux int, jetons []string) ([16]byte, error) {
	l := make([][]byte, len(jetons))
	for i, j := range jetons {
		l[i], _ = enc.DecodeString(j)
	}
	id := [16]byte(rnd(16))
	_, err := x.b.CreerFichier(ecriture, x.moi, id, morceaux, boites.JoursMedia, l...)
	return id, err
}

// Trois fois 2 Go dans la même semaine, à trois personnes, avec un seul lot par jour : chaque envoi attend que le précédent soit effacé.
func TestTroisGrosFichiers(t *testing.T) {
	x := newBancEnvois(t)
	stock := x.e.jetonsEspace(t, x.session, x.cles)
	type depot struct {
		boite  [16]byte
		id     [16]byte
		jetons []string
	}
	var passes []depot
	envoi := func() {
		t.Helper()
		e, boite := x.boite(t)
		id, err := x.envoyer(e, boites.MorceauxMax, stock[:boites.JetonsMax])
		if err != nil {
			t.Fatal(err)
		}
		passes = append(passes, depot{boite, id, stock[:boites.JetonsMax]})
		stock = stock[boites.JetonsMax:]
	}
	envoi()
	envoi()
	if len(stock) >= boites.JetonsMax {
		t.Fatal(len(stock))
	}
	d := passes[0]
	cles := map[string]cleEspace{}
	for _, c := range x.cles {
		k, _ := enc.DecodeString(c.SPKI)
		kid := sha256.Sum256(k)
		cles[string(kid[:])] = c
	}
	demandes, finir := make([]string, len(d.jetons)), make([]func(int, string) string, len(d.jetons))
	for i, j := range d.jetons {
		b, _ := enc.DecodeString(j)
		l, f := aveugles(t, cles[string(b[66:98])], 1)
		demandes[i], finir[i] = l[0], f
	}
	for _, p := range x.e.rendre(t, d.jetons, demandes, "") {
		if p != (placeRendue{Etat: "prise"}) {
			t.Fatal("place rendue avant la réception :", p)
		}
	}
	if err := x.b.FinirFichier(d.boite, x.moi, d.id); err != nil {
		t.Fatal(err)
	}
	premiers := x.e.rendre(t, d.jetons, demandes, "")
	if r := x.e.rendre(t, d.jetons, demandes, ""); !slices.Equal(r, premiers) {
		t.Fatal("réponse perdue puis redemandée : autre réponse")
	}
	for i, p := range premiers {
		if p.Etat != "rendue" {
			t.Fatal(i, p)
		}
		stock = append(stock, finir[i](0, p.Signature))
	}
	e, _ := x.boite(t)
	if _, err := x.envoyer(e, 1, d.jetons[:1]); !errors.Is(err, boites.ErrJeton) {
		t.Fatal("jeton rendu présenté ailleurs :", err)
	}
	envoi()
}

func TestRouteRendreRefus(t *testing.T) {
	e := newEnvEspace(t, true)
	un := enc.EncodeToString(rnd(354))
	for _, corps := range []string{`{}`, `{"jetons":[],"demandes":[]}`, `{"jetons":["é"],"demandes":["AA"]}`, `{"jetons":["` + un + `"],"demandes":[]}`,
		`{"jetons":[],"demandes":[],"x":1}`, strings.Repeat(" ", maxRenduJSON) + "{}"} {
		if w := e.do(req{method: "POST", path: "/api/directory/space/return", body: []byte(corps)}); w.Code != 400 && w.Code != 413 {
			t.Errorf("%.40s : %d %s", corps, w.Code, w.Body)
		}
	}
	if r := e.rendre(t, []string{un}, []string{"AA"}, ""); r[0] != (placeRendue{Etat: "perdu"}) {
		t.Fatal(r)
	}
	ferme := newEnvEspace(t, false)
	expect(t, ferme.do(req{method: "POST", path: "/api/directory/space/return", body: mustJSON(map[string]any{"jetons": []string{un}, "demandes": []string{"AA"}})}), 400, "")
	for range limits.RecherchesPer48 {
		e.srv.lim.AllowRecherche(netip.MustParseAddrPort(remoteA).Addr())
	}
	expect(t, e.do(req{method: "POST", path: "/api/directory/space/return", remote: remoteA, body: []byte(`{}`)}), 429, "")
}

func (e envCompte) espace(session string, corps []byte) req {
	return req{method: "POST", path: "/api/directory/space", hdr: sess(session), body: corps}
}

// Deux lots par jour et par compte au plus, toujours entiers, pour un jour dont les jetons valent encore.
func TestRouteEspace(t *testing.T) {
	e := newEnvEspace(t, true)
	in := e.inscrire(t, remoteA, "lea")
	cles := e.clesEspace(t)
	if len(cles) != 7 || cles[6].Jour != "2026-11-04" || cles[0].Jour != "2026-10-29" || cles[0].Sorte != "" || cles[0].Sig == "" {
		t.Fatalf("%+v", cles)
	}
	for _, corps := range []string{`{}`, `{"jour":"04/11/2026","requetes":[]}`, `{"jour":"2026-11-04","requetes":["é"]}`, `{"jour":"2026-11-04","requetes":[],"x":1}`,
		string(lotEspace(t, cles[6], annuaire.LotEspace-1)), strings.Replace(string(lotEspace(t, cles[6], annuaire.LotEspace)), "11-04", "11-05", 1),
		strings.Repeat(" ", maxEspaceJSON) + "{}"} {
		if w := e.do(e.espace(in.session, []byte(corps))); w.Code != 400 && w.Code != 413 {
			t.Errorf("%.60s : %d %s", corps, w.Code, w.Body)
		}
	}
	expect(t, e.do(req{method: "POST", path: "/api/directory/space", body: lotEspace(t, cles[6], annuaire.LotEspace)}), 401, "")
	for _, c := range cles {
		corps := lotEspace(t, c, annuaire.LotEspace)
		if len(corps) > maxEspaceJSON {
			t.Fatal(len(corps))
		}
		for range limits.LotsEspace {
			w := e.do(e.espace(in.session, corps))
			var r struct{ Signatures []string }
			if json.Unmarshal(w.Body.Bytes(), &r); w.Code != 200 || len(r.Signatures) != annuaire.LotEspace {
				t.Fatal(w.Code, w.Body)
			}
		}
		if w := e.do(e.espace(in.session, corps)); w.Code != 429 || w.Header().Get("Retry-After") == "" {
			t.Fatal("lot repris :", w.Code, w.Body)
		}
	}
}

func TestRouteEspaceFermee(t *testing.T) {
	e := newEnvEspace(t, false)
	in := e.inscrire(t, remoteA, "lea")
	if c := e.clesEspace(t); c != nil {
		t.Fatal(c)
	}
	expect(t, e.do(e.espace(in.session, []byte(`{"jour":"2026-11-04","requetes":[]}`))), 400, "")
}

func BenchmarkRouteEspace(b *testing.B) {
	e := newEnvEspace(b, true)
	const c = "bfghjkpt"
	ss := make([]string, 64)
	for i := range ss {
		ss[i] = e.inscrire(b, remoteN(i), "be"+c[i/8:i/8+1]+c[i%8:i%8+1]).session
	}
	cles := e.clesEspace(b)
	corps := make([][]byte, len(cles))
	for i, c := range cles {
		corps[i] = lotEspace(b, c, annuaire.LotEspace)
	}
	i := 0
	for b.Loop() {
		r := e.espace(ss[i%len(ss)], corps[i/len(ss)])
		r.remote = remoteN(i % 5000)
		if w := e.do(r); w.Code != 200 {
			b.Fatal(w.Code, w.Body)
		}
		i++
	}
}

// Places d'un fichier de 50 Mo, puis de 2 Go, rendues et signées.
func BenchmarkRouteRendre(b *testing.B) {
	for _, n := range []int{1, boites.JetonsMax} {
		b.Run(strconv.Itoa(n), func(b *testing.B) {
			x := newBancEnvois(b)
			e, boite := x.boite(b)
			var jetons []string
			for k := 0; len(jetons) < n; k++ {
				jetons = append(jetons, x.e.jetonsEspace(b, x.e.inscrire(b, remoteN(k), "be"+string(rune('a'+k))).session, x.cles[6:])...)
			}
			jetons = jetons[:n]
			i := 0
			for b.Loop() {
				b.StopTimer()
				demandes, finir := aveugles(b, x.cles[6], n)
				id, err := x.envoyer(e, 1, jetons)
				if err != nil {
					b.Fatal(err)
				}
				if err := x.b.FinirFichier(boite, x.moi, id); err != nil {
					b.Fatal(err)
				}
				i++
				b.StartTimer()
				r := x.e.rendre(b, jetons[:n], demandes, remoteN(i%5000))
				b.StopTimer()
				for k, p := range r {
					jetons[k] = finir(k, p.Signature)
				}
				b.StartTimer()
			}
		})
	}
}
