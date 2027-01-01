package api

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"database/sql"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"regexp"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
)

// figer : la base refuse toute écriture, comme un disque plein (SQLITE_FULL).
func figer(t *testing.T, db *sql.DB, oui bool) {
	t.Helper()
	if _, err := db.Exec(fmt.Sprintf(`PRAGMA query_only=%t`, oui)); err != nil {
		t.Fatal(err)
	}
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
			c, _, err := dialBoites(t, url, http.Header{"Origin": {origineEssai}, "X-Shh-Client-Ip": {fmt.Sprintf("198.51.100.%d", i+1)}})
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
	corps := mustJSON(e.preuve(t, remoteA, map[string]any{"etape": d.Etape, "credential": json.RawMessage(cred), "persistante": false}))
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

// Du bannissement à la levée : ce que voient l'intéressé et les autres à chaque étape, compte
// encore là, puis effacé.
func TestCroisesBannirLever(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	lea, zoe := e.inscrire(t, remoteA, "lea"), e.inscrire(t, remoteB, "zoe")
	e.publier(t, lea.session, "lea", "trouvable")
	trouvee := func() bool {
		t.Helper()
		w := e.do(req{method: "POST", path: "/api/directory/search", body: mustJSON(map[string]any{"pseudo": "lea", "fenetre": e.fenetre(t, zoe.session)})})
		expect(t, w, 200, "")
		return jsonOf(t, w)["trouve"] == true
	}
	bannir := func() string {
		t.Helper()
		h, err := e.svc.CompteDe([]byte("lea"))
		if err != nil {
			t.Fatal("compte introuvable", err)
		}
		x, err := e.svc.Bannir(h, 6)
		if err != nil {
			t.Fatal(err)
		}
		return x.ID
	}
	if !trouvee() {
		t.Fatal("introuvable avant le bannissement")
	}
	id := bannir()
	autre, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	// depuis : connexion depuis ce téléphone ; nil : depuis le site.
	depuis := func(in inscrit, tel *ecdsa.PrivateKey, signee bool) *httptest.ResponseRecorder {
		t.Helper()
		w := e.do(req{method: "POST", path: "/api/account/signin/begin", remote: remoteA, body: []byte(`{}`)})
		etape, opts := etapeOptions(t, w.Body.Bytes())
		cred, err := in.auth.Obtenir(opts, origineCompte, in.pk)
		if err != nil {
			t.Fatal(err)
		}
		if !signee {
			cred = regexp.MustCompile(`"signature":"(.{20})`).ReplaceAll(cred, []byte(`"signature":"AAAAAAAAAAAAAAAAAAAA`))
		}
		m := map[string]any{"etape": etape, "credential": json.RawMessage(cred), "persistante": false}
		var hdr map[string]string
		if tel != nil {
			appareil(tel, m)
		}
		e.preuve(t, remoteA, m)
		if tel == nil {
			hdr = map[string]string{"Origin": origineCompte}
			delete(m, "appareil")
		}
		return e.do(req{method: "POST", path: "/api/account/signin/finish", remote: remoteA, hdr: hdr, body: mustJSON(m)})
	}
	connexion := func(in inscrit) *httptest.ResponseRecorder { t.Helper(); return depuis(in, appTest, true) }
	cle := func() *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/account/recovery", remote: remoteA,
			body: mustJSON(e.preuve(t, remoteA, map[string]any{"a_r": lea.aR, "persistante": false}))})
	}
	bannie := func(quand string, w *httptest.ResponseRecorder) {
		t.Helper()
		if w.Code != 403 || jsonOf(t, w)["error"] != "banni" {
			t.Fatal(quand, w.Code, w.Body)
		}
	}
	corps, _ := corpsEntree("lea", "trouvable")
	for _, r := range []req{{method: "PUT", path: "/api/directory/entry", body: mustJSON(corps)},
		{method: "GET", path: "/api/account"},
		{method: "POST", path: "/api/directory/passes", body: []byte(`{"periode":0,"requetes":[]}`)},
		{method: "POST", path: "/api/directory/space", body: []byte(`{"jour":"2026-11-04","requetes":[]}`)},
		{method: "POST", path: "/api/directory/tokens", body: []byte(`{"recherche":[]}`)}} {
		r.hdr = sess(lea.session)
		expect(t, e.do(r), 401, "")
	}
	bannie("passkey", connexion(lea))
	bannie("clé", cle())
	// L'app lit le nom du compte dans son coffre de profil, sur preuve seulement.
	w := depuis(lea, autre, true)
	bannie("app", w)
	m := jsonOf(t, w)
	if m["h"] == nil || m["cred_id"] == nil || m["enveloppes"] == nil || m["blob_profil"] == nil || m["gen_profil"] == nil || m["session"] != nil || m["blob_prive"] != nil {
		t.Fatal(w.Body)
	}
	if s := depuis(lea, nil, true).Body.String(); !strings.Contains(s, "banni") || strings.Contains(s, "blob_profil") || strings.Contains(s, `"h"`) {
		t.Fatal("coffre donné au site", s)
	}
	expect(t, depuis(lea, autre, false), 403, `{"error":"identifiants"}`)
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

	// Levé pendant le blocage : le compte revient.
	e.lever(t, id)
	w = connexion(lea)
	expect(t, w, 200, "")
	lea.session = jsonOf(t, w)["session"].(string)
	e.publier(t, lea.session, "lea", "trouvable")
	if !trouvee() {
		t.Fatal("introuvable après la levée")
	}

	// Banni de nouveau, puis effacé : le pseudo et la passkey restent refusés.
	e.clk.Add(24 * time.Hour)
	zoe.session = e.recup(t, remoteB, zoe)
	id = bannir()
	e.clk.Add((compte.BlocageJours + 1) * 24 * time.Hour)
	if _, err := e.svc.Effacer(e.clk.Now()); err != nil || compter(t, e, "comptes") != 1 {
		t.Fatal("compte gardé", err)
	}
	bannie("passkey, compte effacé", connexion(lea))
	if w := depuis(lea, autre, true); jsonOf(t, w)["error"] != "banni" || strings.Contains(w.Body.String(), "blob_profil") {
		t.Fatal("compte effacé", w.Body)
	}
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
