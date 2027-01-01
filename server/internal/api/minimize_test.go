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

	jetons "github.com/skoow/shhdrop/server/internal/token"
)

// Spec §36 S2 : le serveur ne lit aucun en-tête hors de la liste blanche, jamais
// User-Agent ni Referer, et l'adresse du pair seulement dans clientip.go (et la page d'administration).
// Accept-Encoding : choix de la variante précompressée d'un fichier du site
// (cmd/shhdrop/static.go) ; même valeur dans tous les navigateurs visés, jamais gardé ni journalisé.
var readHeaders = []string{"Authorization", "X-Shh-Client-IP", "Accept-Encoding"}

// compteHeaders : jeton de session du compte (conception du compte §8.5, §15), lu seulement dans
// handlers_compte.go : il ne part que vers les routes du compte et de l'annuaire. Jamais gardé ni
// recopié : le serveur n'en garde que SHA-256.
var compteHeaders = []string{"X-Shh-Session"}

// gardeHeaders : origine de la requête et type du corps, lus seulement dans api.go (guard,
// crossSite, jsonType) pour refuser les requêtes d'un autre site ; seulement comparés à une
// valeur fixe, jamais gardés, journalisés ni recopiés (§36 S2 à amender en conséquence).
var gardeHeaders = []string{"Sec-Fetch-Site", "Content-Type"}

// appHeaders : version annoncée par une app (D42-155), lue seulement dans apps.go
// (versionRefusee), avec SHH_APP_VERSION_MIN posée ; comparée à la version minimale, jamais
// gardée, journalisée ni recopiée ; le site ne l'envoie pas (§36 S2 à amender en conséquence).
var appHeaders = []string{"X-Shh-App-Version"}

// sorteHeaders : posés par les navigateurs seulement ; lus dans handlers_appareil.go (duSite) pour leur seule
// présence, qui décide de la sorte de session (app ou site), jamais gardés, journalisés ni recopiés.
var sorteHeaders = []string{"Origin", "Sec-Fetch-Site"}

// headerAllowed : en-tête name lisible dans le fichier path (readHeaders partout, les autres dans
// leur seul fichier).
func headerAllowed(path, name string) bool {
	return slices.Contains(readHeaders, name) ||
		slices.Contains(compteHeaders, name) && filepath.Base(path) == "handlers_compte.go" ||
		slices.Contains(sorteHeaders, name) && filepath.Base(path) == "handlers_appareil.go" ||
		slices.Contains(appHeaders, name) && strings.HasSuffix(filepath.ToSlash(path), "internal/api/apps.go") ||
		slices.Contains(gardeHeaders, name) && filepath.Base(path) == "api.go" && strings.HasSuffix(filepath.ToSlash(path), "internal/api/api.go")
}

// wsHeaders : poignée de main du WebSocket des boîtes, lue seulement dans ws.go (origineAnonyme,
// poigneeWS) : Origin comparé à SHH_ORIGIN (absente acceptée), les autres vérifiés (RFC 6455) avant
// toute place ; rien n'est gardé, journalisé ni recopié dans une réponse. websocket.Accept
// (coder/websocket) relit ensuite Host, Connection, Upgrade, Origin et Sec-WebSocket-* (Key,
// Version, Protocol, Extensions) pour la mise à niveau, sans rien garder non plus.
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
		if d.IsDir() && d.Name() == "shhlire" {
			return filepath.SkipDir // programme de l'ordinateur du propriétaire, jamais dans l'image (D42-296)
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
					if id, ok := x.X.(*ast.Ident); ok && id.Name == "r" && !directs[x] {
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
					case lit && slices.Contains(wsHeaders, name) && filepath.Base(sf.path) == "ws.go" &&
						slices.Contains([]string{"origineAnonyme", "poigneeWS"}, enclosing(sf.f, x.Pos())):
						// Poignée de main du WebSocket des boîtes (wsHeaders).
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
				p = strings.NewReplacer("{n}", "0").Replace(p)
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

// newEnvTout : serveur avec toutes ses options (compte, annuaire, boîtes, fichiers, appels).
func newEnvTout(t *testing.T) envCompte {
	t.Helper()
	e, bs := newEnvBoites(t)
	e, a := e.avecAnnuaire(t, nil)
	e.servir(Reglages{Origin: origineEssai, Comptes: e.svc, Annuaire: a, Boites: bs, Passes: a, Fichiers: true, Turn: turnEssai(e.clk.Now)})
	return e
}

// Spec §36 S18 : aucune réponse (corps ou en-têtes) ne recopie un identifiant, un chemin,
// un en-tête ou un corps reçu ; une erreur n'est qu'un code court. Serveur avec toutes ses
// options, toutes ses routes.
func TestNoEcho(t *testing.T) {
	e := newEnvTout(t)
	dl := e.sig.Issue(jetons.FichierLecture, string(rnd(48)), e.clk.Now().Add(24*time.Hour))
	const idOK, idBad = "ReperIdAAAAAAAAAAAAAAA", "ReperIdAAAAAAAAAAAAAAAAAAAA"
	secret := "ReperEntete" + strings.Repeat("A", 32) // forme d'un secret de 32 octets
	markers := []string{"ReperId", "ReperEntete", "ReperCorps"}
	code := regexp.MustCompile(`^[a-z0-9_]{2,24}$`)
	bodies := [][]byte{nil, []byte(`{"but":"ReperCorps","pseudo":"ReperCorps"}`), []byte(`ReperCorps`),
		mustJSON(map[string]string{"ReperCorps": "ReperCorps"})}
	routes := append(routesDuCode(t, "/api/"), routeCode{"GET", "/api/" + idOK}, routeCode{"GET", "/api/account/" + idBad},
		routeCode{"PUT", "/api/boxes/files/segments/" + idOK}, routeCode{"GET", "/API/" + idOK}, routeCode{"GET", "/healthz"},
		routeCode{"GET", "/healthz/admin"})
	hdrs := []map[string]string{
		{"X-Repere": "ReperEntete", "X-Shh-Session": idOK, "Origin": "https://ReperEntete"},
		{"X-Shh-Session": secret, "X-Shh-App-Version": "ReperEntete"},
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
