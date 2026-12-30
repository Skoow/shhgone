package api

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/salon"
)

// Spec §36 S2 : le serveur ne lit aucun en-tête hors de la liste blanche, jamais
// User-Agent ni Referer, et l'adresse du pair seulement dans clientip.go (et la page d'administration).
// Accept-Encoding : choix de la variante précompressée d'un fichier du site
// (cmd/shhdrop/static.go) ; même valeur dans tous les navigateurs visés, jamais gardé ni journalisé.
var readHeaders = []string{"Authorization", "X-Shh-Client-IP", "X-Shh-Access", "X-Shh-Manage", "X-Shh-Grant", "Accept-Encoding"}

// salonHeaders : jeton de membre, identifiant de pièce et nouvelle K_accès_s' d'une
// exclusion, lus seulement dans les fichiers handlers_salon*.go (une liste globale
// laissait un gestionnaire de partage les lire sans être vu).
var salonHeaders = []string{"X-Shh-Membre", "X-Shh-Piece", "X-Shh-Access-New"}

// compteHeaders : jeton de session du compte (conception du compte §8.5, §15),
// lu seulement dans handlers_compte.go : il ne part que vers /api/account/* et vers la création
// de salon, qui le lit par sessionCreation (définie dans handlers_compte.go, appelée
// seulement par salonAPI.creer : TestSessionJamaisLueAilleurs). handlers_salon.go n'est
// volontairement pas dans la liste : la règle de fichier reste plus étroite. Jamais
// gardé ni recopié : le serveur n'en garde que SHA-256.
var compteHeaders = []string{"X-Shh-Session"}

// paiementHeaders : pass au porteur et en-tête de signature du prestataire (conception du
// paiement §4, §5.2), lus seulement dans handlers_paiement.go, qui copie le second dans un
// en-tête neuf donné au prestataire ; le pass n'est jamais gardé (seule son empreinte Q l'est).
var paiementHeaders = []string{"X-Shh-Pass", "Signature"}

// gardeHeaders : origine de la requête et type du corps, lus seulement dans api.go (guard,
// crossSite, jsonType) pour refuser les requêtes d'un autre site ; seulement comparés à une
// valeur fixe, jamais gardés, journalisés ni recopiés (§36 S2 à amender en conséquence).
var gardeHeaders = []string{"Sec-Fetch-Site", "Content-Type"}

// appHeaders : version annoncée par une app (D42-155), lue seulement dans apps.go
// (versionRefusee), avec SHH_APP_VERSION_MIN posée ; comparée à la version minimale, jamais
// gardée, journalisée ni recopiée ; le site ne l'envoie pas (§36 S2 à amender en conséquence).
var appHeaders = []string{"X-Shh-App-Version"}

// headerAllowed : en-tête name lisible dans le fichier path (readHeaders partout,
// salonHeaders dans handlers_salon*.go seulement, compteHeaders dans handlers_compte.go
// seulement).
func headerAllowed(path, name string) bool {
	return slices.Contains(readHeaders, name) ||
		slices.Contains(salonHeaders, name) && strings.HasPrefix(filepath.Base(path), "handlers_salon") ||
		slices.Contains(compteHeaders, name) && filepath.Base(path) == "handlers_compte.go" ||
		slices.Contains(paiementHeaders, name) && filepath.Base(path) == "handlers_paiement.go" ||
		slices.Contains(appHeaders, name) && strings.HasSuffix(filepath.ToSlash(path), "internal/api/apps.go") ||
		slices.Contains(gardeHeaders, name) && filepath.Base(path) == "api.go" && strings.HasSuffix(filepath.ToSlash(path), "internal/api/api.go")
}

// wsHeaders : poignée de main des WebSocket du salon (spec §39.3.1 « Origine ») et anonymes, lus
// seulement dans ws.go (origineAnonyme, poigneeWS) et handlers_salon_ws.go (origineWS) : Origin comparé à
// SHH_ORIGIN (absente acceptée pour les anonymes), les autres
// vérifiés (RFC 6455) avant toute place ; rien n'est gardé, journalisé ni recopié dans une
// réponse. websocket.Accept (coder/websocket) relit ensuite Host, Connection, Upgrade, Origin
// et Sec-WebSocket-* (Key, Version, Protocol, Extensions) pour la mise à niveau, sans rien
// garder non plus. Caddy ne doit donc pas retirer Origin sur /api/rooms/ws (§36 S2 à amender).
var wsHeaders = []string{"Origin", "Upgrade", "Connection", "Sec-WebSocket-Version", "Sec-WebSocket-Key"}

type srcFile struct {
	path string
	fset *token.FileSet
	f    *ast.File
}

func serverSources(t *testing.T) []srcFile {
	t.Helper()
	root := filepath.Join("..", "..")
	var out []srcFile
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(p, ".go") || strings.HasSuffix(p, "_test.go") {
			return nil
		}
		fset := token.NewFileSet()
		f, err := parser.ParseFile(fset, p, nil, 0)
		if err != nil {
			return err
		}
		out = append(out, srcFile{p, fset, f})
		return nil
	})
	if err != nil || len(out) < 10 {
		t.Fatal("sources du serveur", len(out), err)
	}
	return out
}

// enclosing : nom de la fonction qui contient pos.
func enclosing(f *ast.File, pos token.Pos) string {
	for _, d := range f.Decls {
		if fd, ok := d.(*ast.FuncDecl); ok && fd.Pos() <= pos && pos <= fd.End() {
			return fd.Name.Name
		}
	}
	return ""
}

func strLit(e ast.Expr) (string, bool) {
	if b, ok := e.(*ast.BasicLit); ok && b.Kind == token.STRING {
		s, err := strconv.Unquote(b.Value)
		return s, err == nil
	}
	return "", false
}

func TestNoHeaderReadOutsideAllowList(t *testing.T) {
	for _, sf := range serverSources(t) {
		where := func(n ast.Node) string { return sf.fset.Position(n.Pos()).String() }
		directs := map[ast.Expr]bool{} // r.Header suivi d'un appel (vérifié plus bas)
		ast.Inspect(sf.f, func(n ast.Node) bool {
			switch x := n.(type) {
			case *ast.SelectorExpr:
				switch x.Sel.Name {
				case "Header":
					if id, ok := x.X.(*ast.Ident); ok && id.Name == "r" && !directs[x] && !strings.Contains(filepath.ToSlash(sf.path), "internal/share/") { // share : r n'y est jamais une requête HTTP
						t.Errorf("%s : r.Header rangé, passé ou parcouru : la liste blanche ne le verrait plus", where(x))
					}
				case "UserAgent", "Referer":
					t.Errorf("%s : %s() interdit (spec §36 S2)", where(x), x.Sel.Name)
				case "RemoteAddr":
					fn := enclosing(sf.f, x.Pos())
					// adminui.peerOK (tableau de bord d'administration) : la page ne
					// répond qu'à la boucle locale ou au pair de confiance ; l'adresse n'y est que
					// comparée, comme dans /healthz.
					adminPeer := strings.HasSuffix(filepath.ToSlash(sf.path), "internal/adminui/adminui.go") && fn == "peerOK"
					if filepath.Base(sf.path) != "clientip.go" && !adminPeer {
						t.Errorf("%s : RemoteAddr lu dans %s (seulement clientip.go et adminui.peerOK)", where(x), fn)
					}
				case "Cookie", "Cookies", "FormValue", "PostFormValue", "UserAgentData":
					t.Errorf("%s : %s interdit", where(x), x.Sel.Name)
				}
			case *ast.CallExpr:
				// headerSecret(r, nom) : vérifié avant le retour des appels qui ne sont pas des
				// sélecteurs (cette vérification, placée après, ne s'exécutait jamais).
				if id, ok := x.Fun.(*ast.Ident); ok && id.Name == "headerSecret" {
					if name, lit := strLit(x.Args[1]); !lit || !headerAllowed(sf.path, name) {
						t.Errorf("%s : headerSecret(%s) hors liste blanche", where(x), name)
					}
				}
				sel, ok := x.Fun.(*ast.SelectorExpr)
				if !ok {
					return true
				}
				directs[sel], directs[sel.X] = true, true
				if inner, ok := sel.X.(*ast.SelectorExpr); ok && inner.Sel.Name == "Header" &&
					(sel.Sel.Name == "Get" || sel.Sel.Name == "Values") {
					name, lit := strLit(x.Args[0])
					switch {
					case lit && headerAllowed(sf.path, name):
					case lit && slices.Contains(wsHeaders, name) && slices.Contains([]string{"ws.go", "handlers_salon_ws.go"}, filepath.Base(sf.path)) &&
						slices.Contains([]string{"origineWS", "origineAnonyme", "poigneeWS"}, enclosing(sf.f, x.Pos())):
						// Poignée de main des WebSocket du salon et des anonymes (wsHeaders).
					case !lit && enclosing(sf.f, x.Pos()) == "headerSecret":
						// nom passé par l'appelant : vérifié sur les appels de headerSecret
					default:
						t.Errorf("%s : lecture d'en-tête hors liste blanche (%s)", where(x), name)
					}
				}
			case *ast.IndexExpr:
				if s, ok := x.X.(*ast.SelectorExpr); ok && s.Sel.Name == "Header" {
					t.Errorf("%s : Header[…] interdit (passer par Values)", where(x))
				}
			}
			return true
		})
	}
}

// Spec §36 S14 : reason absent ou exactement "report" ; toute autre valeur → 400 ; jamais
// recopiée dans une réponse.
func TestDestroyReasonClosed(t *testing.T) {
	e := newEnv(t, false, nil)
	for i, tc := range []struct {
		name string
		body map[string]any
		code int
	}{
		{"absent", map[string]any{}, 204},
		{"report", map[string]any{"reason": "report"}, 200},
		{"sans octroi", map[string]any{"reason": "report", "grant": nil}, 400},
		{"destruction sans octroi", map[string]any{"grant": nil}, 400},
		{"libre", map[string]any{"reason": "ReperRaison"}, 400},
		{"vide", map[string]any{"reason": ""}, 400},
		{"majuscules", map[string]any{"reason": "REPORT"}, 400},
		{"null", map[string]any{"reason": nil}, 400},
		{"nombre", map[string]any{"reason": 1}, 400},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e.clk.Add(time.Minute)
			k := newKeys()
			c := e.create(t, remoteN(i), k, 1, 1)
			e.upload(t, c, 1)
			g := e.grant(t, k) // dernière ouverture : la destruction simple est permise
			if v, ok := tc.body["grant"]; ok && v == nil {
				delete(tc.body, "grant") // octroi absent : toujours obligatoire
			} else {
				tc.body["grant"] = g
			}
			tc.body["proof"] = enc.EncodeToString(k.preuve)
			w := e.do(req{method: "POST", path: "/api/shares/destroy", hdr: access(k), body: mustJSON(tc.body)})
			if w.Code != tc.code || strings.Contains(w.Body.String(), "ReperRaison") {
				t.Fatal(w.Code, w.Body.String())
			}
			if tc.code == 400 {
				expect(t, w, 400, badRequest)
				// intact : encore là pour la dernière ouverture (meta ne répond plus en « draining »)
				expect(t, e.do(req{method: "POST", path: "/api/shares/destroy", hdr: access(k),
					body: mustJSON(map[string]string{"proof": enc.EncodeToString(k.preuve), "grant": g})}), 204, "")
			}
		})
	}
}

// routeCode : une route enregistrée par le code (mux.HandleFunc), paramètres du chemin remplis.
type routeCode struct{ method, path string }

// routesDuCode : routes de internal/api dont le chemin commence par prefixe, lues dans les
// sources : une route neuve entre d'elle-même dans les tests qui les parcourent.
func routesDuCode(t *testing.T, prefixe string) (out []routeCode) {
	t.Helper()
	for _, sf := range serverSources(t) {
		if !strings.Contains(filepath.ToSlash(sf.path), "internal/api/") {
			continue
		}
		ast.Inspect(sf.f, func(n ast.Node) bool {
			c, ok := n.(*ast.CallExpr)
			if !ok {
				return true
			}
			if sel, ok := c.Fun.(*ast.SelectorExpr); !ok || sel.Sel.Name != "HandleFunc" {
				return true
			}
			motif, _ := strLit(c.Args[0])
			m, p, ok := strings.Cut(motif, " ")
			if !ok {
				m, p = "PATCH", motif // route sans méthode : 405
			}
			if strings.HasPrefix(p, prefixe) {
				p = strings.NewReplacer("{n}", "0", "{nom}", "essai", "{boite}", "ReperIdAAAAAAAAAAAAAAA").Replace(p)
				out = append(out, routeCode{m, p})
			}
			return true
		})
	}
	if len(out) < 10 {
		t.Fatal("routes du code :", out)
	}
	return out
}

// newEnvTout : serveur avec toutes ses options (salons, appels, comptes, paiement, annuaire, boîtes).
func newEnvTout(t *testing.T) envCompte {
	t.Helper()
	e, bs := newEnvBoites(t)
	ps, _ := servicePaiement(t, e.env)
	m, err := salon.NewManager(salon.Config{DB: e.db, Pieces: &blob.Store{Dir: filepath.Join(e.dir, "salon-pieces")},
		DossierConversations: filepath.Join(e.dir, "salons"), Now: e.clk.Now, Max: 10, StorageMax: 1 << 40, UsedPartages: e.env.svc.Blobs.UsedBytes})
	if err != nil {
		t.Fatal(err)
	}
	e.cles.Annuaire[0] = 1
	a, err := annuaire.NewService(annuaire.Config{DB: e.cdb, Cles: e.cles, Limites: e.srv.lim, Now: e.clk.Now, Emetteur: "shhgone.test"})
	if err != nil {
		t.Fatal(err)
	}
	e.h = newHandler(e.srv, htmlStatic(), Salons{Origin: origineSalon, M: m, Comptes: e.svc, Paiement: ps, Annuaire: a, Boites: bs,
		Turn: Turn{URLs: urlsTurn, Secret: secretTurn, Now: e.clk.Now}})
	return e
}

// Spec §36 S18 : aucune réponse (corps ou en-têtes) ne recopie un identifiant, un chemin,
// un en-tête ou un corps reçu ; une erreur n'est qu'un code court. Serveur avec toutes ses
// options (salons, appels, comptes, paiement, annuaire, boîtes), toutes ses routes.
func TestNoEcho(t *testing.T) {
	e := newEnvTout(t)
	k := newKeys()
	c := e.create(t, "", k, 1, 1)
	e.upload(t, c, 1)
	dl, _ := e.unlock(t, c.ID, k)
	const idOK, idBad = "ReperIdAAAAAAAAAAAAAAA", "ReperIdAAAAAAAAAAAAAAAAAAAA"
	secret := "ReperEntete" + strings.Repeat("A", 32) // forme d'un secret de 32 octets
	markers := []string{"ReperId", "ReperEntete", "ReperCorps"}
	code := regexp.MustCompile(`^[a-z0-9_]{2,24}$`)
	bodies := [][]byte{nil, []byte(`{"proof":"ReperCorps","reason":"ReperCorps"}`), []byte(`ReperCorps`),
		mustJSON(map[string]string{"ReperCorps": "ReperCorps"})}
	routes := append(routesDuCode(t, "/api/"), routeCode{"GET", "/api/" + idOK}, routeCode{"GET", "/api/shares/" + idBad},
		routeCode{"PUT", "/api/shares/segments/" + idOK}, routeCode{"GET", "/API/" + idOK}, routeCode{"GET", "/healthz"},
		routeCode{"GET", "/healthz/admin"})
	hdrs := []map[string]string{
		{"X-Repere": "ReperEntete", "X-Shh-Access": idOK, "X-Shh-Manage": "ReperEntete", "Origin": "https://ReperEntete"},
		{"X-Shh-Access": secret, "X-Shh-Manage": secret, "X-Shh-Membre": secret, "X-Shh-Session": secret, "X-Shh-Pass": secret,
			"X-Shh-Grant": secret, "X-Shh-Piece": idOK, "X-Shh-Access-New": secret, "Signature": "ReperEntete"},
		{"X-Repere": "ReperEntete", "Authorization": "Bearer ReperEntete." + idOK},
		{"X-Repere": "ReperEntete", "Authorization": "Bearer " + dl, "User-Agent": "ReperEntete/1.0", "Referer": "https://ReperEntete/" + idOK},
	}
	servies := 0
	for _, r := range routes {
		absente := true
		for _, b := range bodies {
			for _, h := range hdrs {
				e.clk.Add(time.Minute) // nouvelle fenêtre de débit
				w := e.do(req{method: r.method, path: r.path, body: b, hdr: h})
				all := w.Body.String()
				for name, vs := range w.Header() {
					all += name + ":" + strings.Join(vs, ",")
				}
				for _, m := range markers {
					if strings.Contains(all, m) {
						t.Fatalf("%s %s : la réponse recopie %s : %q", r.method, r.path, m, all)
					}
				}
				absente = absente && w.Code == 404
				if w.Code >= 400 {
					if m, _ := jsonOf(t, w)["error"].(string); !code.MatchString(m) {
						t.Fatalf("%s %s : erreur sans code court %q", r.method, r.path, w.Body.String())
					}
				}
			}
		}
		if !absente {
			servies++
		}
	}
	// Presque toutes les routes répondent autre chose que 404 à l'un au moins de ces essais : les
	// options sont bien allumées.
	if servies < len(routes)*8/10 {
		t.Fatalf("%d routes servies sur %d", servies, len(routes))
	}
}

// Spec §36 S21, §9.5 : /healthz (boucle locale) rend {"ok":true,"reports_alert":…,
// "salon_signale":…,"salon_signale_grave":…} ; reports_alert vrai à partir de 5 signalements
// dans l'heure venus d'au moins 3 connexions (ROBUSTESSE-16 : une seule connexion qui signale
// ses propres partages ne le lève pas), faux l'heure suivante ; aucun autre champ.
func TestHealthzReportsAlert(t *testing.T) {
	e := newEnv(t, false, nil)
	const faux = `{"ok":true,"reports_alert":false,"salon_signale":false,"salon_signale_grave":false,"refus_debit":0,"refus_capacite":0}`
	health := func() string {
		w := e.do(req{method: "GET", path: "/healthz", remote: "127.0.0.1:9"})
		expect(t, w, 200, "")
		if w.Header().Get("Content-Type") != "application/json" {
			t.Fatal(w.Header())
		}
		return strings.TrimSpace(w.Body.String())
	}
	if h := health(); h != faux {
		t.Fatal(h)
	}
	e.clk.Add(58 * time.Minute) // 11:00
	cree := 0
	signaler := func(depuis string) {
		k := newKeys()
		cree++ // chaque partage créé d'ailleurs : seule la connexion qui signale compte
		c := e.create(t, remoteN(0x40+cree), k, 1, 1)
		e.upload(t, c, 1)
		expect(t, e.do(req{method: "POST", path: "/api/shares/destroy", remote: depuis, hdr: access(k),
			body: reportBody(k, e.grant(t, k), nil)}), 200, `{"detruit":1}`)
	}
	// Une seule connexion, 6 signalements : pas d'alerte.
	for range 6 {
		signaler(remoteN(0))
		if h := health(); h != faux {
			t.Fatal("une seule connexion", h)
		}
	}
	// Une deuxième connexion : toujours rien ; une troisième : alerte.
	signaler(remoteN(1))
	if h := health(); h != faux {
		t.Fatal("deux connexions", h)
	}
	signaler(remoteN(2))
	if h := health(); h != `{"ok":true,"reports_alert":true,"salon_signale":false,"salon_signale_grave":false,"refus_debit":0,"refus_capacite":0}` {
		t.Fatal(h)
	}
	e.clk.Add(time.Hour)
	if h := health(); h != faux {
		t.Fatal("heure suivante", h)
	}
	// Trois connexions : pas d'alerte à 3 ni 4 signalements, alerte au 5e.
	for i := range 5 {
		signaler(remoteN(i % 3))
		if h := health(); (h != faux) != (i == 4) {
			t.Fatal(i+1, "signalements de trois connexions", h)
		}
	}
}

// Catégorie 1 (terrorisme) ou 2 (abus sexuels sur mineurs) : la première voix efface un partage
// de 3 ouvertures (décision du propriétaire du 6 décembre, campagne d'essais, n° 1) ; une autre
// catégorie ne l'efface pas.
func TestSignalementGraveUneVoix(t *testing.T) {
	e := newEnv(t, false, nil)
	for _, c := range []struct {
		cat     int
		detruit string
	}{{8, `{"detruit":0}`}, {6, `{"detruit":0}`}, {1, `{"detruit":1}`}, {2, `{"detruit":1}`}} {
		k := newKeys()
		cr := e.create(t, remoteN(c.cat), k, 1, 3)
		e.upload(t, cr, 1)
		expect(t, e.do(req{method: "POST", path: "/api/shares/destroy", remote: remoteN(c.cat), hdr: access(k),
			body: reportBody(k, e.grant(t, k), map[string]any{"categorie": c.cat})}), 200, c.detruit)
	}
}
