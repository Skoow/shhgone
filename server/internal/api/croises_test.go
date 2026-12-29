package api

import (
	"database/sql"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/salon"
)

// figer : la base refuse toute écriture, comme un disque plein (SQLITE_FULL).
func figer(t *testing.T, db *sql.DB, oui bool) {
	t.Helper()
	if _, err := db.Exec(fmt.Sprintf(`PRAGMA query_only=%t`, oui)); err != nil {
		t.Fatal(err)
	}
}

// envPaiementBase : newEnvPaiement, avec sa base paiements.db.
func envPaiementBase(t *testing.T) (envPaiement, *sql.DB) {
	t.Helper()
	e := newEnv(t, false, nil)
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
	cs := serviceCompte(t, e, s)
	e.h = newHandler(e.srv, htmlStatic(), Salons{Paiement: s, Comptes: cs})
	e.sessionCommande = envCompte{e, nil, compte.Cles{}, cs}.inscrire(t, remoteC, "acheteur").session
	return envPaiement{e, p}, db
}

// Disque plein pendant la création d'un partage payant : panne du serveur (5xx), jamais « mauvaise
// requête », et le jeton reste valable.
func TestCroisesJetonDisquePlein(t *testing.T) {
	e, db := envPaiementBase(t)
	pass := e.passPaye(t, 1, corpsCommande)
	j := e.jetonsPour(t, pass, "plus", 3)
	h := map[string]string{"Authorization": "PrivateToken token=" + j[0]}
	figer(t, db, true)
	code, _ := e.creerAvec(t, newKeys(), 1, h)
	if code < 500 {
		t.Errorf("création : %d", code)
	}
	figer(t, db, false)
	code, c := e.creerAvec(t, newKeys(), 1, h)
	if code != 201 {
		t.Fatal("jeton perdu :", code)
	}
	figer(t, db, true)
	if code, b := e.payer(c, map[string]any{"jetons": j[1:2]}); code < 500 {
		t.Errorf("paiement : %d %s", code, b)
	}
	figer(t, db, false)
	if code, b := e.payer(c, map[string]any{"jetons": j[1:2]}); code != 200 {
		t.Errorf("jeton perdu : %d %s", code, b)
	}
}

// Disque plein pendant chaque étape d'un partage : 5xx, puis tout reprend et rien n'est compté.
func TestCroisesPartageDisquePlein(t *testing.T) {
	e := newEnv(t, false, nil)
	k := newKeys()
	c := e.create(t, "", k, 1, 2)
	essai := func(nom string, r req) {
		t.Helper()
		figer(t, e.db, true)
		w := e.do(r)
		figer(t, e.db, false)
		if w.Code < 500 {
			t.Errorf("%s : %d", nom, w.Code)
		}
	}
	k2 := newKeys()
	alt, shown := e.captchaFor(t, remoteN(3))
	essai("création", req{method: "POST", path: "/api/shares", hdr: k2.createHdr(), body: mustJSON(k2.createBody(1, alt, shown)), remote: remoteN(3)})
	essai("agrandir", req{method: "POST", path: "/api/shares/grow", hdr: auth(c.UploadToken), body: []byte(`{"bucket":16}`)})
	e.upload(t, c, 1)
	e.unlock(t, c.ID, k)
	essai("ouverture", req{method: "POST", path: "/api/shares/unlock", hdr: access(k), body: mustJSON(map[string]string{"proof": enc.EncodeToString(k.preuve)})})
	essai("mauvais mot de passe", req{method: "POST", path: "/api/shares/unlock", hdr: access(k), body: mustJSON(map[string]string{"proof": enc.EncodeToString(rnd(32))})})
	essai("destruction", req{method: "POST", path: "/api/manage/destroy", hdr: map[string]string{"X-Shh-Manage": enc.EncodeToString(k.gestion)}})
	w := e.do(req{method: "GET", path: "/api/manage/status", hdr: map[string]string{"X-Shh-Manage": enc.EncodeToString(k.gestion)}})
	if m := jsonOf(t, w); m["opens_used"] != 1.0 {
		t.Error("ouverture comptée pendant la panne :", w.Body)
	}
	e.unlock(t, c.ID, k)
}

// WebSocket des boîtes coupés brutalement, abonnés, un dépôt en vol : toutes les goroutines et
// toutes les places sont rendues.
func TestCroisesGoroutinesBoites(t *testing.T) {
	e, b, url := wsBoites(t)
	l, ecr := rnd(32), rnd(32)
	id := creerBoite(t, b, ecr, l)
	base := runtime.NumGoroutine()
	for tour := range 3 {
		var cs []*websocket.Conn
		for i := range 4 {
			c, _, err := dialBoites(t, url, http.Header{"Origin": {origineSalon}, "X-Shh-Client-Ip": {fmt.Sprintf("198.51.100.%d", i+1)}})
			if err != nil {
				t.Fatal(err)
			}
			ecrireWS(t, c, binary.BigEndian.AppendUint64(append(append([]byte{boites.DemAbonner, 0, 1}, id[:]...), l...), 0))
			lireWS(t, c)
			cs = append(cs, c)
		}
		for i, c := range cs {
			ecrireWS(t, c, depotWS([16]byte{byte(tour + 1), byte(i + 1)}, ecr, trameSHC4()))
			c.CloseNow()
		}
	}
	waitFor(t, "places rendues", func() bool { return e.srv.connexionsAnonymes.Len() == 0 })
	http.DefaultTransport.(*http.Transport).CloseIdleConnections()
	fin := time.Now().Add(10 * time.Second)
	for runtime.NumGoroutine() > base+1 && time.Now().Before(fin) {
		time.Sleep(50 * time.Millisecond)
	}
	if n := runtime.NumGoroutine(); n > base+1 {
		var buf [1 << 16]byte
		t.Fatalf("%d goroutines, %d au départ\n%s", n, base, buf[:runtime.Stack(buf[:], true)])
	}
}

// Minuit à Paris et changements d'heure pendant une action : jeton émis avant minuit, dépensé après ;
// envoi commencé la veille, fini le lendemain ; fin du partage inchangée par le changement d'heure.
func TestCroisesMinuitEtHeure(t *testing.T) {
	for nom, minuit := range map[string]time.Time{
		"veille de l'heure d'été": time.Date(2027, 3, 27, 23, 0, 0, 0, time.UTC),
		"veille de l'hiver":       time.Date(2027, 10, 30, 22, 0, 0, 0, time.UTC),
	} {
		t.Run(nom, func(t *testing.T) {
			e, _ := envPaiementBase(t)
			e.clk.Add(minuit.Add(-time.Minute).Sub(e.clk.Now()))
			e.sessionCommande = envCompte{e.env, nil, compte.Cles{}, nil}.inscrire(t, remoteN(9), "bob").session
			pass := e.passPaye(t, 1, corpsCommande)
			j := e.jetonsPour(t, pass, "plus", 2)
			hdr := map[string]string{"Authorization": "PrivateToken token=" + j[0]}
			code, c := e.creerAvec(t, newKeys(), 1, hdr)
			if code != 201 {
				t.Fatal("avant minuit", code)
			}
			e.clk.Add(minuit.Add(time.Second).Sub(e.clk.Now()))
			if code, ttl := finaliser(e, c, 1, 24); code != 200 || ttl < 24*3600 || ttl > 24*3600+900 {
				t.Fatal("fin après minuit", code, ttl)
			}
			hdr["Authorization"] = "PrivateToken token=" + j[1]
			if code, _ := e.creerAvec(t, newKeys(), 1, hdr); code != 201 {
				t.Fatal("jeton de la veille après minuit", code)
			}
			if n := len(e.jetonsPour(t, pass, "plus", 1)); n != 1 {
				t.Fatal("émission après minuit")
			}
		})
	}
}

// Base des comptes illisible à la fin de la connexion : panne (5xx), jamais « passkey refusée ».
func TestCroisesConnexionBaseIllisible(t *testing.T) {
	e := newEnvCompte(t)
	in := e.inscrire(t, remoteA, "lea")
	w := e.do(req{method: "POST", path: "/api/account/signin/begin", remote: remoteA, body: []byte(`{}`)})
	var d struct {
		Etape   string          `json:"etape"`
		Options json.RawMessage `json:"options"`
	}
	json.Unmarshal(w.Body.Bytes(), &d)
	cred, err := in.auth.Obtenir(d.Options, origineCompte, in.pk)
	if err != nil {
		t.Fatal(err)
	}
	corps := mustJSON(e.preuve(t, remoteA, map[string]any{"etape": d.Etape, "credential": json.RawMessage(cred), "persistante": false, "etiquette": ""}))
	e.cdb.Close()
	if w := e.do(req{method: "POST", path: "/api/account/signin/finish", remote: remoteA, body: corps}); w.Code < 500 {
		t.Fatal(w.Code, w.Body)
	}
}

// Comptes, disque plein : chaque écriture refusée est une panne (5xx), rien n'est à moitié fait.
func TestCroisesCompteDisquePlein(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	in := e.inscrire(t, remoteA, "lea")
	corps, _ := corpsEntree("lea", "trouvable")
	for nom, r := range map[string]req{
		"entrée":  {method: "PUT", path: "/api/directory/entry", hdr: sess(in.session), body: mustJSON(corps)},
		"session": {method: "POST", path: "/api/account/signout", hdr: sess(in.session), body: []byte(`{}`)},
		"pseudo":  {method: "POST", path: "/api/account/username", hdr: sess(in.session), body: mustJSON(map[string]any{"p_canon": "bob", "pseudo": "bob"})},
	} {
		figer(t, e.cdb, true)
		w := e.do(r)
		figer(t, e.cdb, false)
		if w.Code < 500 {
			t.Errorf("%s : %d %s", nom, w.Code, w.Body)
		}
	}
	e.connecter(t, remoteA, in)
}

// Du signalement au bannissement, puis à la levée : un salon signalé par deux membres, son créateur banni, le
// compte rendu, banni de nouveau, effacé, puis levé. À chaque étape, ce que voient l'intéressé et les autres.
func TestCroisesSignalerBannirLever(t *testing.T) {
	e := newEnvSalonCompte(t)
	e.cles.Annuaire[0] = 1
	a, err := annuaire.NewService(annuaire.Config{DB: e.cdb, Cles: e.cles, Limites: e.srv.lim, Now: e.clk.Now, Emetteur: "shhgone.test"})
	if err != nil {
		t.Fatal(err)
	}
	e.h = newHandler(e.srv, htmlStatic(), Salons{Origin: origineSalon, M: e.m, Comptes: e.svc, Annuaire: a})
	ts := httptest.NewServer(e.h)
	t.Cleanup(func() { e.m.FermerTout(); ts.Close() })
	b := &wsBanc{e: e.env, m: e.m, url: "ws" + strings.TrimPrefix(ts.URL, "http") + "/api/rooms/ws"}

	lea, zoe := e.inscrire(t, remoteA, "lea"), e.inscrire(t, remoteB, "zoe")
	e.publier(t, lea.session, "lea", "trouvable")
	trouvee := func() bool {
		t.Helper()
		w := e.do(req{method: "POST", path: "/api/directory/search", body: mustJSON(map[string]any{"pseudo": "lea", "fenetre": e.fenetre(t, zoe.session)})})
		expect(t, w, 200, "")
		return jsonOf(t, w)["trouve"] == true
	}
	k := newKeys()
	if code, body := e.creerAvec(t, k, lea.session, remoteA, 4); code != 201 {
		t.Fatal(code, body)
	}
	var js []string
	for i := range 4 {
		w := e.rejoindre(k, i == 0)
		expect(t, w, 200, "")
		js = append(js, jsonOf(t, w)["member_token"].(string))
	}
	reste := b.entrer(t, js[3])
	lireJusqua(t, reste, 0x0D)
	for i, cat := range []int{6, 6} {
		if r := e.signaler(map[string]string{"X-Shh-Membre": js[i+1]}, fmt.Sprintf(`{"categorie":%d}`, cat)); r.code != 200 {
			t.Fatal(r.code, r.body)
		}
	}
	bannir := func(id string) string {
		t.Helper()
		h, err := e.m.CompteDuSalonID(id)
		if err != nil || h == nil {
			t.Fatal("créateur inconnu", err)
		}
		x, err := e.svc.Bannir(*h, 6)
		if err != nil || x.SalonsFermes != 1 {
			t.Fatal(x, err)
		}
		return x.Vue.ID
	}
	sg := e.m.Signalements()
	if len(sg) != 1 || sg[0].Categories[5] != 2 || !trouvee() {
		t.Fatal(sg)
	}
	id := bannir(sg[0].ID)

	// Le salon s'est fermé pour le membre resté, et plus rien n'est à modérer.
	if fin := lireJusqua(t, reste, 0x05); fin[len(fin)-1] != salon.RaisonDetruit {
		t.Fatalf("fin : %x", fin)
	}
	codeFermeture(t, reste)
	expect(t, e.rejoindre(k, false), 404, notFound)
	if n := len(e.m.Signalements()); n != 0 {
		t.Fatal(n, "salons encore signalés")
	}
	connexion := func(in inscrit) *httptest.ResponseRecorder {
		t.Helper()
		w := e.do(req{method: "POST", path: "/api/account/signin/begin", remote: remoteA, body: []byte(`{}`)})
		var d struct {
			Etape   string
			Options json.RawMessage
		}
		json.Unmarshal(w.Body.Bytes(), &d)
		cred, err := in.auth.Obtenir(d.Options, origineCompte, in.pk)
		if err != nil {
			t.Fatal(err)
		}
		return e.do(req{method: "POST", path: "/api/account/signin/finish", remote: remoteA, body: mustJSON(e.preuve(t, remoteA,
			map[string]any{"etape": d.Etape, "credential": json.RawMessage(cred), "persistante": false, "etiquette": ""}))})
	}
	cle := func() *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/account/recovery", remote: remoteA,
			body: mustJSON(e.preuve(t, remoteA, map[string]any{"a_r": lea.aR, "persistante": false, "etiquette": ""}))})
	}
	bannie := func(quand string, w *httptest.ResponseRecorder) {
		t.Helper()
		if w.Code != 403 || jsonOf(t, w)["error"] != "banni" {
			t.Fatal(quand, w.Code, w.Body)
		}
	}
	corps, _ := corpsEntree("lea", "trouvable")
	for _, r := range []req{{method: "PUT", path: "/api/directory/entry", body: mustJSON(corps)},
		{method: "POST", path: "/api/directory/tokens", body: []byte(`{"recherche":[]}`)}} {
		r.hdr = sess(lea.session)
		expect(t, e.do(r), 401, "")
	}
	if code, body := e.creerAvec(t, newKeys(), lea.session, remoteA, 4); code != 401 {
		t.Fatal("salon créé par une bannie :", code, body)
	}
	bannie("passkey", connexion(lea))
	bannie("clé", cle())
	if trouvee() {
		t.Fatal("bannie encore dans l'annuaire")
	}
	libre := func() bool {
		t.Helper()
		etape, _ := e.debutInscription(t, remoteB)
		w := e.do(req{method: "POST", path: "/api/account/username/check", remote: remoteB,
			body: mustJSON(map[string]any{"etape": etape, "p_canon": "lea", "pseudo": "lea"})})
		expect(t, w, 200, "")
		return jsonOf(t, w)["libre"] == true
	}
	if libre() {
		t.Fatal("pseudo d'une bannie offert")
	}

	// Levé pendant le blocage : le compte revient, sans son salon.
	e.lever(t, id)
	w := connexion(lea)
	expect(t, w, 200, "")
	lea.session = jsonOf(t, w)["session"].(string)
	expect(t, e.rejoindre(k, false), 404, notFound)
	e.publier(t, lea.session, "lea", "trouvable")
	if !trouvee() {
		t.Fatal("introuvable après la levée")
	}

	// Banni de nouveau par son salon du lendemain, puis effacé : le pseudo et la passkey restent refusés.
	e.clk.Add(24 * time.Hour)
	lea.session, zoe.session = e.recup(t, remoteA, lea), e.recup(t, remoteB, zoe)
	k = newKeys()
	if code, body := e.creerAvec(t, k, lea.session, remoteA, 4); code != 201 {
		t.Fatal(code, body)
	}
	expect(t, e.rejoindre(k, true), 200, "")
	w = e.rejoindre(k, false)
	expect(t, w, 200, "")
	if r := e.signaler(map[string]string{"X-Shh-Membre": jsonOf(t, w)["member_token"].(string)}, `{"categorie":2}`); r.code != 200 {
		t.Fatal(r.code, r.body)
	}
	id = bannir(e.m.Signalements()[0].ID)
	e.clk.Add((compte.BlocageJours + 1) * 24 * time.Hour)
	if _, err := e.svc.Effacer(e.clk.Now()); err != nil || compter(t, e.envCompte, "comptes") != 1 {
		t.Fatal("compte gardé", err)
	}
	bannie("passkey, compte effacé", connexion(lea))
	if libre() {
		t.Fatal("pseudo d'un compte banni et effacé offert")
	}

	// Levé après l'effacement : la passkey ne mène plus à rien, personne d'autre n'est touché.
	e.lever(t, id)
	if w := connexion(lea); w.Code == 200 || jsonOf(t, w)["error"] == "banni" {
		t.Fatal(w.Code, w.Body)
	}
	if e.connecter(t, remoteB, zoe)["session"] == nil {
		t.Fatal("zoe touchée")
	}
}
