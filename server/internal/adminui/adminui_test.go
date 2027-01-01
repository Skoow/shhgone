package adminui

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/skoow/shhdrop/server/internal/maintenance"
)

// Délai après un jeton faux : écourté pour toute la suite (TestFreinApresJetonFaux le règle
// lui-même).
func TestMain(m *testing.M) {
	delaiFaux, delaiFauxMax = time.Millisecond, 4*time.Millisecond
	os.Exit(m.Run())
}

const jeton = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

// banc : gestionnaire de test, avec le compte des appels à chaque fonction.
type banc struct {
	h            http.Handler
	etats        int
	gels, degels []string
	dits         []string // messages et versions posés
	etat         func() (State, error)
	fermetures   []maintenance.Fermeture
}

func nouveauBanc() *banc {
	b := &banc{}
	b.h = New(Config{
		TokenHash: sha256.Sum256([]byte(jeton)),
		Peers:     []netip.Prefix{netip.MustParsePrefix("172.30.53.1/32")},
		Host:      "172.30.53.2",
		State: func() (State, error) {
			b.etats++
			if b.etat != nil {
				return b.etat()
			}
			return State{}, nil
		},
		Geler:   func(f string) error { b.gels = append(b.gels, f); return nil },
		Retirer: func(f string) error { b.degels = append(b.degels, f); return nil },
		Message: func(s string) error { return b.dire("message " + s) },
		Version: func(s string) error { return b.dire("version " + s) },
		Fermer: func(f maintenance.Fermeture) error {
			if f.Retour == 1 {
				return maintenance.ErrFermeture
			}
			b.fermetures = append(b.fermetures, f)
			return nil
		},
	})
	return b
}

type req struct {
	method, path, pair, corps string
	hote                      string // en-tête Host ("" : localhost:9191, comme par le tunnel SSH)
	hdr                       [][2]string
}

func (b *banc) faire(q req) *httptest.ResponseRecorder {
	if q.pair == "" {
		q.pair = "127.0.0.1:40000"
	}
	r := httptest.NewRequest(q.method, q.path, strings.NewReader(q.corps))
	r.RemoteAddr = q.pair
	r.Host = "localhost:9191"
	if q.hote != "" {
		r.Host = q.hote
	}
	for _, kv := range q.hdr {
		r.Header.Add(kv[0], kv[1])
	}
	w := httptest.NewRecorder()
	b.h.ServeHTTP(w, r)
	return w
}

func bon() [2]string { return [2]string{"Authorization", "Bearer " + jeton} }

func (b *banc) dire(s string) error {
	if strings.HasSuffix(s, "refus") {
		return maintenance.ErrAnnonce
	}
	b.dits = append(b.dits, s)
	return nil
}

func (b *banc) appels() int {
	return b.etats + len(b.gels) + len(b.degels) + len(b.dits) + len(b.fermetures)
}

// Jeton absent, faux, de mauvaise longueur, mal présenté ; route inconnue, mauvaise méthode,
// paramètre d'URL, pair hors boucle locale, requête relayée : exactement la même réponse
// (statut, en-têtes, corps), et aucune fonction appelée.
func TestRefusUniforme(t *testing.T) {
	b := nouveauBanc()
	ref := b.faire(req{method: "GET", path: "/api/nimporte"})
	if ref.Code != http.StatusNotFound {
		t.Fatalf("statut de référence %d", ref.Code)
	}
	cas := map[string]req{
		"sans jeton":              {method: "GET", path: "/api/state"},
		"jeton faux":              {method: "GET", path: "/api/state", hdr: [][2]string{{"Authorization", "Bearer " + strings.Repeat("f", 64)}}},
		"un caractère faux":       {method: "GET", path: "/api/state", hdr: [][2]string{{"Authorization", "Bearer " + jeton[:63] + "0"}}},
		"trop court":              {method: "GET", path: "/api/state", hdr: [][2]string{{"Authorization", "Bearer " + jeton[:10]}}},
		"trop long":               {method: "GET", path: "/api/state", hdr: [][2]string{{"Authorization", "Bearer " + jeton + "0"}}},
		"vide":                    {method: "GET", path: "/api/state", hdr: [][2]string{{"Authorization", "Bearer "}}},
		"sans Bearer":             {method: "GET", path: "/api/state", hdr: [][2]string{{"Authorization", jeton}}},
		"Basic":                   {method: "GET", path: "/api/state", hdr: [][2]string{{"Authorization", "Basic " + jeton}}},
		"deux en-têtes":           {method: "GET", path: "/api/state", hdr: [][2]string{bon(), bon()}},
		"geler sans jeton":        {method: "POST", path: "/api/pause"},
		"route inconnue":          {method: "GET", path: "/api/secret", hdr: [][2]string{bon()}},
		"mauvaise méthode":        {method: "GET", path: "/api/pause", hdr: [][2]string{bon()}},
		"mauvaise méthode 2":      {method: "PUT", path: "/api/state", hdr: [][2]string{bon()}},
		"paramètre d'URL":         {method: "GET", path: "/api/state?x=1", hdr: [][2]string{bon()}},
		"jeton dans l'URL":        {method: "GET", path: "/api/state?token=" + jeton},
		"pair distant":            {method: "GET", path: "/api/state", pair: "203.0.113.7:5000", hdr: [][2]string{bon()}},
		"pair distant, page":      {method: "GET", path: "/", pair: "203.0.113.7:5000"},
		"pair IPv6 distant":       {method: "GET", path: "/api/state", pair: "[2001:db8::1]:5000", hdr: [][2]string{bon()}},
		"relayée par Caddy, page": {method: "GET", path: "/", hdr: [][2]string{{"X-Shh-Client-IP", "203.0.113.7"}}},
		"relayée par Caddy":       {method: "GET", path: "/api/state", hdr: [][2]string{bon(), {"X-Shh-Client-IP", "203.0.113.7"}}},
	}
	for nom, q := range cas {
		w := b.faire(q)
		if w.Code != ref.Code || !bytes.Equal(w.Body.Bytes(), ref.Body.Bytes()) || !reflect.DeepEqual(w.Header(), ref.Header()) {
			t.Errorf("%s : réponse distincte : %d %q %v", nom, w.Code, w.Body.String(), w.Header())
		}
	}
	if b.appels() != 0 {
		t.Fatalf("une fonction a été appelée malgré le refus : %+v", b)
	}
}

// Aucune route d'effacement d'urgence, sous aucun nom ni méthode, même avec le bon jeton ;
// et le script de la page n'en appelle aucune.
func TestPasDeWipe(t *testing.T) {
	b := nouveauBanc()
	ref := b.faire(req{method: "GET", path: "/api/nimporte"})
	for _, p := range []string{"/api/wipe", "/api/effacer", "/api/tout-effacer", "/api/purger", "/wipe", "/api/admin/wipe"} {
		for _, m := range []string{"GET", "POST", "DELETE", "PUT"} {
			w := b.faire(req{method: m, path: p, hdr: [][2]string{bon()}})
			if w.Code != ref.Code || w.Body.String() != ref.Body.String() {
				t.Errorf("%s %s : %d %q", m, p, w.Code, w.Body.String())
			}
		}
	}
	js, _ := page.ReadFile("page/admin.js")
	if bytes.Contains(bytes.ToLower(js), []byte("wipe")) {
		t.Fatal("le script de la page parle de wipe")
	}
}

func TestEtatEtActions(t *testing.T) {
	b := nouveauBanc()
	b.etat = func() (State, error) { return State{Sante: Sante{Pauses: []string{"comptes"}}}, nil }
	w := b.faire(req{method: "GET", path: "/api/state", hdr: [][2]string{bon()}})
	var st State
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &st) != nil || len(st.Sante.Pauses) != 1 {
		t.Fatalf("état : %d %s", w.Code, w.Body.String())
	}
	// Pair de confiance (la machine, par où arrive le tunnel dans le conteneur de production).
	if w := b.faire(req{method: "GET", path: "/api/state", pair: "172.30.53.1:999", hdr: [][2]string{bon()}}); w.Code != 200 {
		t.Fatalf("pair de confiance refusé : %d", w.Code)
	}
	b.etat = func() (State, error) { return State{}, errors.New("base /data/blobs/IDSECRET illisible") }
	w = b.faire(req{method: "GET", path: "/api/state", hdr: [][2]string{bon()}})
	if w.Code != 500 || strings.Contains(w.Body.String(), "IDSECRET") {
		t.Fatalf("erreur d'état : %d %s", w.Code, w.Body.String())
	}
}

// Pauses : une fonction de la liste fermée, rien d'autre ; annonces : vide retire, refusée : 400.
func TestPausesEtAnnonces(t *testing.T) {
	b := nouveauBanc()
	for _, c := range []struct {
		chemin, corps string
		code          int
	}{
		{"pause", `{"fonction":"appels","pause":true}`, 200}, {"pause", `{"fonction":"appels","pause":false}`, 200},
		{"pause", `{"fonction":"position"}`, 200}, {"pause", `{"fonction":"../ferme","pause":true}`, 400},
		{"pause", `{"fonction":"","pause":true}`, 400}, {"pause", `{"fonction":"appels","pause":1}`, 400}, {"pause", ``, 400},
		{"message", `{"texte":"Bonjour."}`, 200}, {"message", `{"texte":""}`, 200}, {"message", `{"texte":"refus"}`, 400}, {"message", `{"x":""}`, 400},
		{"version", `{"texte":"1.4.0"}`, 200}, {"version", `{"texte":""}`, 200}, {"version", `{"texte":["1.4.0"]}`, 400},
	} {
		if w := b.faire(req{method: "POST", path: "/api/" + c.chemin, corps: c.corps, hdr: [][2]string{bon()}}); w.Code != c.code {
			t.Errorf("%s %s : %d", c.chemin, c.corps, w.Code)
		}
	}
	if !slices.Equal(b.gels, []string{"appels"}) || !slices.Equal(b.dits, []string{"message Bonjour.", "version 1.4.0"}) ||
		!slices.Equal(b.degels, []string{"gel-appels", "gel-position", maintenance.Message, maintenance.VersionMin}) {
		t.Fatal(b.gels, b.dits, b.degels)
	}
}

func TestFermerOuvrir(t *testing.T) {
	b := nouveauBanc()
	poster := func(p, corps string) int {
		return b.faire(req{method: "POST", path: p, corps: corps, hdr: [][2]string{bon()}}).Code
	}
	for _, faux := range []string{"", "{", `{"texte":1}`, `{"autre":""}`, `{"texte":"","retour":1}`} {
		if c := poster("/api/close", faux); c != 400 {
			t.Fatalf("%q : %d", faux, c)
		}
	}
	if len(b.fermetures) != 0 {
		t.Fatal(b.fermetures)
	}
	if c := poster("/api/close", `{"texte":"Nous revenons vite.","retour":0}`); c != 200 || !slices.Equal(b.fermetures, []maintenance.Fermeture{{Texte: "Nous revenons vite."}}) {
		t.Fatal(c, b.fermetures)
	}
	if c := poster("/api/open", ""); c != 200 || !slices.Equal(b.degels, []string{maintenance.Ferme}) {
		t.Fatal(c, b.degels)
	}
}

// Une panique d'un gestionnaire d'administration : 500 sans détail, et la suite répond.
func TestPaniqueContenue(t *testing.T) {
	b := nouveauBanc()
	b.etat = func() (State, error) { panic("boum IDSECRET") }
	w := b.faire(req{method: "GET", path: "/api/state", hdr: [][2]string{bon()}})
	if w.Code != 500 || strings.Contains(w.Body.String(), "IDSECRET") {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	b.etat = nil
	if w := b.faire(req{method: "GET", path: "/api/state", hdr: [][2]string{bon()}}); w.Code != 200 {
		t.Fatalf("après la panique : %d", w.Code)
	}
}

// La page : servie sans jeton (elle ne contient rien), en-têtes stricts, aucune ressource
// tierce, aucun stockage dans le navigateur, aucun
// HTML écrit par le script.
func TestPage(t *testing.T) {
	b := nouveauBanc()
	for p, ct := range map[string]string{"/": "text/html", "/admin.css": "text/css", "/admin.js": "text/javascript"} {
		w := b.faire(req{method: "GET", path: p})
		if w.Code != 200 || !strings.HasPrefix(w.Header().Get("Content-Type"), ct) || w.Body.Len() == 0 {
			t.Fatalf("%s : %d %s", p, w.Code, w.Header().Get("Content-Type"))
		}
		h := w.Header()
		if h.Get("Content-Security-Policy") != csp || h.Get("Cache-Control") != "no-store" || h.Get("X-Frame-Options") != "DENY" ||
			h.Get("X-Content-Type-Options") != "nosniff" || h.Get("Referrer-Policy") != "no-referrer" {
			t.Fatalf("%s : en-têtes %v", p, h)
		}
		corps := strings.ToLower(w.Body.String())
		// Courbes (D42-57) : l'espace de noms XML du SVG est un identifiant, jamais chargé ;
		// une seule occurrence admise, dans admin.js, retirée avant la recherche.
		if p == "/admin.js" {
			if strings.Count(corps, "'http://www.w3.org/2000/svg'") != 1 {
				t.Errorf("espace de noms SVG : attendu une fois dans admin.js")
			}
			corps = strings.Replace(corps, "'http://www.w3.org/2000/svg'", "", 1)
			// Fichiers encore chiffrés (textes, Moments), faits dans la page : une adresse blob:, jamais chargée d'ailleurs.
			for _, blob := range []string{"url.createobjecturl(blob)", "url.revokeobjecturl(url)"} {
				if strings.Count(corps, blob) != 1 {
					t.Errorf("%s : attendu une fois", blob)
				}
				corps = strings.Replace(corps, blob, "", 1)
			}
		}
		for _, interdit := range []string{"http://", "https://", "src=\"//", "url(", "@import", "innerhtml", "outerhtml",
			"insertadjacenthtml", "document.write", "eval(", "localstorage", "sessionstorage", "document.cookie", "indexeddb",
			"style=\"", "onclick", "<script>", "sendbeacon"} {
			if strings.Contains(corps, interdit) {
				t.Errorf("%s contient %q", p, interdit)
			}
		}
	}
	for _, d := range []string{"default-src 'none'", "script-src 'self'", "style-src 'self'", "frame-ancestors 'none'",
		"form-action 'none'", "base-uri 'none'", "require-trusted-types-for 'script'"} {
		if !strings.Contains(csp, d) {
			t.Errorf("CSP sans %q", d)
		}
	}
	if strings.Contains(csp, "unsafe") || strings.Contains(csp, "*") || strings.Contains(csp, "data:") {
		t.Fatalf("CSP trop large : %s", csp)
	}
	// La page elle-même ne reçoit pas de paramètres, et aucune autre méthode.
	if w := b.faire(req{method: "GET", path: "/?x=1"}); w.Code != 404 {
		t.Fatalf("/?x=1 : %d", w.Code)
	}
	if w := b.faire(req{method: "POST", path: "/"}); w.Code != 404 {
		t.Fatalf("POST / : %d", w.Code)
	}
}

// L'état ne porte que des nombres, des booléens, les chaînes écrites par l'exploitant (réglages, message à tous), ses fonctions en pause et l'état
// de la maintenance (« aucune », « annoncee » ou « imminente », ADMIN-4 de la campagne d'essais
// du 6 décembre ; valeurs vérifiées par TestTableauDeBord) : le
// type lui-même est vérifié, pour qu'un champ ajouté plus tard (liste, identifiant, date)
// fasse échouer ce test.
func TestEtatQueDesAgregats(t *testing.T) {
	chaines := map[string]bool{"Sante.Origine": true, "Sante.Maintenance": true, "Sante.Message": true, "Sante.VersionMin": true}
	var voir func(chemin string, ty reflect.Type)
	voir = func(chemin string, ty reflect.Type) {
		switch ty.Kind() {
		case reflect.Struct:
			for i := 0; i < ty.NumField(); i++ {
				f := ty.Field(i)
				sous := f.Name
				if chemin != "" {
					sous = chemin + "." + f.Name
				}
				voir(sous, f.Type)
			}
		case reflect.Pointer:
			voir(chemin, ty.Elem())
		case reflect.Array:
			// Tableau de taille fixe d'entiers seulement (erreurs par groupe de routes) :
			// jamais une liste qui grandit.
			if k := ty.Elem().Kind(); k != reflect.Int64 && k != reflect.Int {
				t.Errorf("tableau non agrégé dans l'état : %s (%s)", chemin, ty.Elem().Kind())
			}
		case reflect.Bool, reflect.Int, reflect.Int64, reflect.Uint32, reflect.Uint64:
		case reflect.String:
			if !chaines[chemin] {
				t.Errorf("chaîne non prévue dans l'état : %s", chemin)
			}
		case reflect.Slice:
			if chemin != "Sante.Pauses" { // noms de maintenance.Fonctions
				t.Errorf("liste non prévue dans l'état : %s", chemin)
			}
		default:
			t.Errorf("type non agrégé dans l'état : %s (%s)", chemin, ty.Kind())
		}
	}
	voir("", reflect.TypeOf(State{}))
}

// L'en-tête Host est contrôlé. Seuls localhost,
// 127.0.0.1 et l'adresse d'écoute sont servis, sur n'importe quel port (le tunnel SSH choisit
// le port local) ; tout autre nom (un site qui fait pointer son nom vers la boucle locale, ou
// Caddy qui relaierait le nom public) reçoit le refus uniforme, page comprise, même avec le bon
// jeton.
func TestHoteControle(t *testing.T) {
	b := nouveauBanc()
	ref := b.faire(req{method: "GET", path: "/api/nimporte"})
	for _, h := range []string{"evil.example:9191", "evil.example", "shhgone.com", "localhost.evil.example:9191",
		"evil.example.localhost:9191", "LOCALHOST:9191", "127.0.0.2:9191", "127.1:9191", "[::1]:9191", "172.30.53.1:9191",
		"localhost:", "localhost:99999", "localhost:0x50", "localhost:9191:9191", "localhost:9191 ", " localhost:9191",
		"localhost.", "localhost:9191/", "user@localhost:9191", "0.0.0.0:9191"} {
		for _, q := range []req{{method: "GET", path: "/"}, {method: "GET", path: "/admin.js"},
			{method: "GET", path: "/api/state", hdr: [][2]string{bon()}}, {method: "POST", path: "/api/pause", hdr: [][2]string{bon()}}} {
			q.hote = h
			w := b.faire(q)
			if w.Code != ref.Code || !bytes.Equal(w.Body.Bytes(), ref.Body.Bytes()) || !reflect.DeepEqual(w.Header(), ref.Header()) {
				t.Errorf("Host %q, %s %s : servi (%d, %d octets)", h, q.method, q.path, w.Code, w.Body.Len())
			}
		}
	}
	if b.appels() != 0 {
		t.Fatalf("une fonction a été appelée sous un hôte étranger : %+v", b)
	}
	for _, h := range []string{"localhost:9191", "localhost:8000", "localhost", "127.0.0.1:9191", "127.0.0.1:1", "127.0.0.1",
		"172.30.53.2:9191", "172.30.53.2:65535"} {
		if w := b.faire(req{method: "GET", path: "/", hote: h}); w.Code != 200 {
			t.Errorf("Host %q : page refusée (%d)", h, w.Code)
		}
		if w := b.faire(req{method: "GET", path: "/api/state", hote: h, hdr: [][2]string{bon()}}); w.Code != 200 {
			t.Errorf("Host %q : état refusé (%d)", h, w.Code)
		}
	}
	// Écouteur en IPv6 : son adresse est servie entre crochets.
	b6 := New(Config{TokenHash: sha256.Sum256([]byte(jeton)), Host: "::1", State: func() (State, error) { return State{}, nil }})
	for h, code := range map[string]int{"[::1]:9191": 200, "[::1]": 200, "::1": 404, "[::2]:9191": 404} {
		r := httptest.NewRequest("GET", "/", nil)
		r.RemoteAddr, r.Host = "[::1]:40000", h
		w := httptest.NewRecorder()
		b6.ServeHTTP(w, r)
		if w.Code != code {
			t.Errorf("écouteur ::1, Host %q : %d, attendu %d", h, w.Code, code)
		}
	}
}

// Aucun frein aux essais de jeton (26 900 par seconde mesurés). Un jeton faux pose maintenant
// un délai global (rien par adresse) : sa réponse, et celle de toute vérification arrivée
// entretemps, bonne ou fausse, n'est rendue qu'à la fin du délai ; chaque jeton faux le
// prolonge, jusqu'à un plafond. L'exploitant n'est jamais refusé : au pire il attend le plafond.
//
// Horloge de testing/synctest : le temps n'avance que quand toutes les goroutines du test
// attendent, donc les durées mesurées sont exactes, même sur une machine chargée.
func TestFreinApresJetonFaux(t *testing.T) {
	const pas, plafond = 40 * time.Millisecond, 160 * time.Millisecond
	av, avMax := delaiFaux, delaiFauxMax
	delaiFaux, delaiFauxMax = pas, plafond
	defer func() { delaiFaux, delaiFauxMax = av, avMax }()
	faux := req{method: "GET", path: "/api/state", hdr: [][2]string{{"Authorization", "Bearer " + strings.Repeat("f", 64)}}}
	juste := req{method: "GET", path: "/api/state", hdr: [][2]string{bon()}}
	duree := func(b *banc, q req) (time.Duration, int) {
		t0 := time.Now()
		w := b.faire(q)
		return time.Since(t0), w.Code
	}

	synctest.Test(t, func(t *testing.T) {
		// Sans jeton faux : aucune attente.
		b := nouveauBanc()
		if d, code := duree(b, juste); code != 200 || d != 0 {
			t.Fatalf("bon jeton, aucun essai faux : %d après %v", code, d)
		}
		// Essais faux à la suite : un pas chacun (force brute sur une connexion : 1 par pas au plus).
		for i := range 4 {
			if d, code := duree(b, faux); code != 404 || d != pas {
				t.Fatalf("FAIBLESSE F4 : essai faux %d : %d après %v (%v attendu)", i+1, code, d, pas)
			}
		}
		// Le délai est écoulé : le bon jeton passe de nouveau sans attendre.
		if d, code := duree(b, juste); code != 200 || d != 0 {
			t.Fatalf("bon jeton après les essais faux : %d après %v", code, d)
		}
	})

	// Rafale d'essais faux en même temps : le délai monte jusqu'au plafond, pas au-delà ; un bon
	// jeton arrivé pendant la rafale est servi (jamais refusé), au plafond, et pas avant la fin du
	// délai en cours (sa réussite ne se voit pas plus tôt qu'un échec).
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc()
		var wg sync.WaitGroup
		debut := time.Now()
		var mu sync.Mutex
		var durees []time.Duration
		for range 50 {
			wg.Go(func() {
				d, code := duree(b, faux)
				if code != 404 {
					t.Error("jeton faux accepté :", code)
				}
				mu.Lock()
				durees = append(durees, d)
				mu.Unlock()
			})
		}
		synctest.Wait() // les 50 essais faux attendent tous
		time.Sleep(pas / 4)
		d, code := duree(b, juste)
		wg.Wait()
		if code != 200 {
			t.Fatal("DÉNI DE SERVICE : bon jeton refusé pendant une rafale d'essais faux :", code)
		}
		// Arrivé à pas/4, il attend la fin du délai en cours : le plafond, ni plus tôt ni plus tard.
		if d != plafond-pas/4 {
			t.Fatalf("bon jeton servi en %v pendant une rafale (%v attendu : fin du délai en cours)", d, plafond-pas/4)
		}
		// Le délai monte d'un pas par essai faux, jusqu'au plafond : k-ième essai servi à
		// min(k × pas, plafond).
		slices.Sort(durees)
		for k, d := range durees {
			if want := min(time.Duration(k+1)*pas, plafond); d != want {
				t.Fatalf("essai faux n° %d servi après %v (%v attendu)", k+1, d, want)
			}
		}
		if tout := time.Since(debut); tout != plafond {
			t.Fatalf("rafale finie en %v (plafond %v)", tout, plafond)
		}
		if b.etats != 1 {
			t.Fatal("appels à State :", b.etats)
		}
	})
}

// Le jeton ne part jamais vers un port qui ne sert pas cette page, et il est oublié dès un refus (404),
// à la fermeture ou après une longue coupure. Le comportement est prouvé dans un navigateur
// (web/ui-e2e/admin-direct.spec.ts) ; ici, garde-fou de structure : ses pièces sont dans le script servi.
func TestPageOublieLeJeton(t *testing.T) {
	js, err := page.ReadFile("page/admin.js")
	if err != nil {
		t.Fatal(err)
	}
	s := string(js)
	i := strings.Index(s, "function fermer(")
	if i < 0 {
		t.Fatal("le script n'a plus de fonction fermer")
	}
	corps := s[i:]
	corps = corps[:strings.Index(corps, "\n}\n")]
	for _, attendu := range []string{"session.fin.abort()", "session = null", "querySelectorAll(CHIFFRES)", "$('entree').hidden = false", "$('tableau').hidden = true"} {
		if !strings.Contains(corps, attendu) {
			t.Errorf("fermer ne fait plus %q", attendu)
		}
	}
	for _, attendu := range []string{"r.statut === 404 ? 'refus'", "Date.now() - debut > GRACE", "addEventListener('pagehide', () => fermer(''))",
		"AbortSignal.timeout(", "if (!s) throw", "t === maPage", "coupe = true", "if (coupe) return", "if (document.hidden)"} {
		if !strings.Contains(s, attendu) {
			t.Errorf("le script n'a plus %q", attendu)
		}
	}
}

// L'empreinte posée à la compilation (-ldflags -X
// main.buildID, deploy/Dockerfile) est celle affichée ; vide, repli sur l'empreinte vcs du
// binaire. Abrégée à 12 caractères, et rien d'autre que les caractères
// d'une empreinte ou d'une étiquette n'arrive dans l'état.
func TestEmpreinteDeCompilation(t *testing.T) {
	for id, want := range map[string]string{
		"0123abc": "0123abc", "0123456789abcdef0123": "0123456789ab", "v1.2-rc_3": "v1.2-rc_3",
		"<script>a</script>": "scriptascrip", "a\"b\nc": "abc",
	} {
		if g, r := Build(id); g == "" || r != want {
			t.Errorf("Build(%q) = %q, attendu %q", id, r, want)
		}
	}
	if _, r := Build(""); len(r) > 12 {
		t.Errorf("repli vcs : %q", r)
	}
}
