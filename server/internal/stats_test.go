// Test « aucune statistique » côté serveur (spec §35.1, §9.5), bloquant. Exception : des
// compteurs d'usage globaux, un entier chacun, en mémoire, existent pour le
// tableau de bord d'administration (internal/usage) ; ce test garde le reste : aucune
// télémétrie, aucune table (map) non justifiée, donc rien par personne ni par adresse.
package internal_test

import (
	"errors"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// forbidden : imports de mesure, de télémétrie ou de rapports d'erreurs (spec §35.1).
var forbidden = []string{"expvar", "net/http/pprof", "runtime/pprof", "github.com/prometheus/", "go.opentelemetry.io/",
	"github.com/getsentry/", "gopkg.in/DataDog/", "github.com/newrelic/", "github.com/DataDog/", "statsd"}

// allowedMaps : chaque map déclarée (champ de structure ou variable de paquet) de
// server/internal, avec la ligne de spec §9.5 qui la justifie. Toute autre fait échouer.
var allowedMaps = map[string]string{
	"limits/limits.go:req":       "§9.5 requêtes et segments de la minute",
	"limits/limits.go:req48":     "§9.5 requêtes et segments de la minute",
	"limits/limits.go:seg":       "§9.5 requêtes et segments de la minute",
	"limits/limits.go:seg48":     "§9.5 requêtes et segments de la minute",
	"limits/slots.go:c64":        "§9.5 transferts simultanés",
	"limits/slots.go:c48":        "§9.5 transferts simultanés",
	"limits/slots.go:n":          "§9.5 transferts simultanés, par envoi et par ouverture (audit I3, M4 ; id interne, durée du transfert)",
	"captcha/captcha.go:used":    "§9.5 défis anti-robot consommés",
	"captcha/captcha.go:creates": "§9.5 créations de l'heure par connexion",
	"segments/streams.go:live":   "§9.5 flux de segments annulables (§41.8)",
	// Limites du compte (conception du compte §8.8 ; conception du compte par passkey §7.2) : clés
	// HMAC du jour, aucune adresse IP ni h en clair, vidées à la minute, à l'heure ou à minuit à Paris.
	"limits/limits.go:insc64":       "conception du compte par passkey §7.2 comptes créés du jour par connexion (3), minuit à Paris",
	"limits/limits.go:insc48":       "conception du compte par passkey §7.2 comptes créés du jour par /48 (10), minuit à Paris",
	"limits/limits.go:cnx48":        "connexion/debut de la minute par /48 (180)",
	"limits/limits.go:cnx64":        "conception du compte par passkey §7.2 connexion/debut de la minute par connexion (60)",
	"limits/limits.go:jetonsJour":   "§9.5 jetons anonymes de l'annuaire émis du jour par compte (100 de recherche, 150 de demande, 1 d'identité, 3 de signalement), HMAC du jour de h ; ajouts de passkey (5), attestations (10), codes de téléphone (20) et gestes graves demandés (3 par preuve) du jour par compte, HMAC du jour de h",
	"limits/limits.go:espace":       "§9.5 dernier jour dont un compte a pris les jetons d'espace, deux rangs, HMAC de h sous un secret du processus, oublié après sept jours",
	"compte/service.go:codes":       "§9.5 codes en cours pour connecter un téléphone, un par compte, 2 min, empreinte seule",
	"limits/limits.go:pseudo64":     "§9.5 demandes de changement de pseudo de l'heure par connexion, HMAC du jour",
	"limits/limits.go:pseudo48":     "§9.5 demandes de changement de pseudo de l'heure par /48, HMAC du jour",
	"limits/limits.go:rech64":       "§9.5 requêtes sans session de l'annuaire (fenêtres de recherche) et des boîtes de demandes de l'heure par connexion (1 000)",
	"limits/limits.go:rech48":       "§9.5 requêtes sans session de l'annuaire (fenêtres de recherche) et des boîtes de demandes de l'heure par /48 (3 000)",
	"annuaire/fenetre.go:ouvertes":  "§9.5 fenêtres de recherche ouvertes (2 min, 60 suggestions et 10 recherches), identifiant tiré au hasard, ni compte ni adresse",
	"annuaire/moments.go:lus":       "§9.5 octets d'un Moment public lus par droit de lecture tiré au hasard, oubliés avec le Moment ; ni compte ni adresse",
	"annuaire/qr.go:actifs":         "§9.5 QR affichés (jeton dérivé du secret du QR, 2 min), par boîte, deux au plus par boîte",
	"limits/limits.go:echec64":      "conception du compte par passkey §7.2 échecs de connexion par passkey de l'heure par connexion (20)",
	"limits/limits.go:echec48":      "conception du compte par passkey §7.2 échecs de connexion par passkey de l'heure par /48 (60)",
	"limits/limits.go:recup64":      "conception du compte par passkey §7.2 essais de la clé de récupération de l'heure par connexion (10)",
	"limits/limits.go:recup48":      "conception du compte par passkey §7.2 essais de la clé de récupération de l'heure par /48 (30)",
	"limits/limits.go:coffreCpt":    "conception du compte §8.8, §21.6.2 écritures des coffres (600) et lots de laissez-passer (24) de l'heure par compte, HMAC du jour de h",
	"limits/limits.go:pseudoCpt":    "conception du compte §21.5 vérifications de pseudo de l'heure (30), HMAC du jour de h ou de l'étape",
	"limits/limits.go:pointBoite":   "§9.5 seaux du point de reprise (WebSocket des boîtes) par connexion (2/s, rafale de 120), HMAC du jour, pleins oubliés à la minute",
	"limits/limits.go:messages":     "§9.5 seaux anti-spam des dépôts par boîte (1/s, rafale de 60), id de boîte, aucune adresse, pleins oubliés à la minute",
	"limits/limits.go:depot64":      "§9.5 octets déposés dans les boîtes du jour par connexion (256 Mio), HMAC du jour",
	"limits/limits.go:depot48":      "§9.5 octets déposés dans les boîtes du jour par /48 (768 Mio), HMAC du jour",
	"limits/limits.go:place64":      "§9.5 octets de fichiers créés du jour par connexion (30 Go), HMAC du jour",
	"limits/limits.go:place48":      "§9.5 octets de fichiers créés du jour par /48 (100 Go), HMAC du jour",
	"limits/limits.go:segJour64":    "§9.5 segments du jour par connexion (25 000), HMAC du jour",
	"limits/limits.go:segJour48":    "§9.5 segments du jour par /48 (200 000), HMAC du jour",
	"limits/limits.go:boite64":      "§9.5 demandes de la minute des WebSocket des boîtes par connexion (6 000), HMAC du jour de l'ouverture",
	"limits/limits.go:boite48":      "§9.5 demandes de la minute des WebSocket des boîtes par /48 ou IPv4 (60 000), HMAC du jour de l'ouverture",
	"limits/limits.go:page64":       "§9.5 pages et fichiers du site de la minute par connexion (1 500), HMAC du jour",
	"limits/limits.go:page48":       "§9.5 pages et fichiers du site de la minute par /48 ou IPv4 (15 000), HMAC du jour",
	"limits/limits.go:pointBoite48": "§9.5 seaux du point de reprise (WebSocket des boîtes) par /48 (6/s, rafale de 360), HMAC du jour, pleins oubliés à la minute",
	"store/lots.go:prets":           "§9.5 requêtes SQL préparées, clé : leur texte, sans aucune valeur (64 au plus)",
	"store/lecture.go:prets":        "§9.5 requêtes SQL préparées, clé : leur texte, sans aucune valeur",
	// Boîtes de la messagerie (plan de l'étape 2, tâche 7) : état de transport en mémoire, aucune
	// adresse ni trame, perdu au redémarrage.
	"boites/boites.go:conns":   "§9.5 connexions uniques des boîtes en cours, retirées à leur fermeture (arrêt du serveur)",
	"boites/boites.go:passes":  "§9.5 laissez-passer présentés : leur SHA-256 → la connexion ouverte avec, retiré avec elle",
	"boites/connexion.go:abos": "§9.5 abonnements d'une connexion : id de boîte → curseur de remise, empreinte du lecteur et son curseur acquitté, au plus 1 024, oubliés avec la connexion",
	"boites/fichiers.go:vifs":  "§9.5 fichiers de la messagerie en cours : id du fichier → dernier segment et octets reçus, oubliés à son effacement",
	"boites/fichiers.go:lus":   "§9.5 octets servis d'un fichier par empreinte de lecteur, oubliés avec lui",
	"boites/relais.go:abonnes": "§9.5 abonnés en direct d'une boîte : id de boîte → abonnements, retirés à la fermeture de chaque connexion",
	"boites/canaux.go:pages":   "§9.5 pages d'un canal : requête SQL et taille de chaque sorte de liste, constantes",
	"boites/canaux.go:retires": "§9.5 abonnés retirés par une demande de canal : empreintes lues dans son corps, le temps de la demande",
	// Compte (conception du compte par passkey §6.2) : mémoire seulement, perdue au redémarrage.
	"compte/defis.go:parGroupe":          "plafond des étapes WebAuthn : clés (SHA-256 du jeton) des étapes vivantes par bloc et par sorte d'étape, bloc = clé HMAC du jour du /48 (jamais le préfixe en clair) ou compte d'un ajout de passkey, retiré avec la dernière étape du groupe",
	"compte/defis.go:m":                  "conception du compte par passkey §6.2 cérémonies WebAuthn en cours (défi, rp.id, passkeys permises, h tiré, empreinte du pseudo réservé), clé SHA-256 du jeton d'étape, usage unique, 5 min, 20 000 au plus ; aucune sortie PRF ni clé",
	"compte/sessions.go:m":               "conception du compte §8.3 dernier usage et « session récente » d'une session, clé t_v (SHA-256 du jeton), oublié 2 h sans usage",
	"privacypass/privacypass.go:comptes": "§9.5 comptes dont les jetons sont signés ou attendent leur tour (512 au plus, 15 s au plus), h, retiré à la fin de la demande",
}

type goFile struct {
	rel string
	f   *ast.File
}

func sources(t *testing.T, root string) []goFile {
	t.Helper()
	var out []goFile
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(p, ".go") || strings.HasSuffix(p, "_test.go") {
			return nil
		}
		f, err := parser.ParseFile(token.NewFileSet(), p, nil, 0)
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(root, p)
		out = append(out, goFile{filepath.ToSlash(rel), f})
		return nil
	})
	if err != nil || len(out) < 10 {
		t.Fatal("sources", len(out), err)
	}
	return out
}

func TestNoTelemetryImports(t *testing.T) {
	for _, g := range sources(t, "..") {
		for _, imp := range g.f.Imports {
			p, _ := strconv.Unquote(imp.Path.Value)
			for _, f := range forbidden {
				if p == f || strings.Contains(p, f) {
					t.Errorf("%s : import interdit %s (spec §35.1)", g.rel, p)
				}
			}
		}
	}
	sum, err := os.ReadFile(filepath.Join("..", "go.sum"))
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range forbidden[3:] {
		if strings.Contains(string(sum), f) {
			t.Errorf("go.sum : %s (spec §35.1)", f)
		}
	}
}

// mapDecls : champs de structure et variables de paquet de type map (déclarations qui
// survivent à une requête ; les variables locales, transitoires, ne comptent pas ;
// un champ d'un type nommé qui est une map ne se voit pas ici).
func mapDecls(f *ast.File) []string {
	var names []string
	isMap := func(e ast.Expr) bool {
		if s, ok := e.(*ast.SelectorExpr); ok && s.Sel.Name == "Map" {
			id, ok := s.X.(*ast.Ident)
			return ok && id.Name == "sync"
		}
		_, ok := e.(*ast.MapType)
		return ok
	}
	ast.Inspect(f, func(n ast.Node) bool {
		switch x := n.(type) {
		case *ast.FuncDecl:
			return false // corps de fonctions : locaux
		case *ast.StructType:
			for _, fl := range x.Fields.List {
				if isMap(fl.Type) {
					for _, nm := range fl.Names {
						names = append(names, nm.Name)
					}
				}
			}
		case *ast.ValueSpec:
			for i, nm := range x.Names {
				if (x.Type != nil && isMap(x.Type)) || (i < len(x.Values) && isCompositeMap(x.Values[i])) {
					names = append(names, nm.Name)
				}
			}
		}
		return true
	})
	return names
}

func isCompositeMap(e ast.Expr) bool {
	if c, ok := e.(*ast.CallExpr); ok && len(c.Args) > 0 { // make(map[…]…)
		_, ok := c.Args[0].(*ast.MapType)
		return ok
	}
	c, ok := e.(*ast.CompositeLit)
	if !ok {
		return false
	}
	_, ok = c.Type.(*ast.MapType)
	return ok
}

func TestNoUnlistedCounter(t *testing.T) {
	seen := map[string]bool{}
	for _, g := range sources(t, ".") {
		for _, nm := range mapDecls(g.f) {
			k := g.rel + ":" + nm
			seen[k] = true
			if _, ok := allowedMaps[k]; !ok {
				t.Errorf("%s : nouveau compteur : ajouter une ligne justifiée à spec §9.5 (puis à allowedMaps)", k)
			}
		}
	}
	for k := range allowedMaps {
		if !seen[k] {
			t.Errorf("liste blanche périmée : %s n'existe plus", k)
		}
	}
}

// sortants : appels qui ouvrent une connexion sortante (spec §35.1) ; interdits partout, sauf
// boucleLocale.
// Plus aucune sortie SMTP (compte par passkey) : net/smtp est interdit
// partout.
var sortants = map[string]bool{
	"http.Client": true, "http.Get": true, "http.Post": true, "http.PostForm": true, "http.Head": true,
	"http.DefaultClient": true, "http.NewRequest": true, "http.NewRequestWithContext": true,
	"http.Transport": true, "http.DefaultTransport": true,
	"net.Dial": true, "net.DialTCP": true, "net.DialUDP": true, "net.DialIP": true, "net.DialUnix": true,
	"net.DialTimeout": true, "net.Dialer": true,
	"smtp.Dial": true, "smtp.SendMail": true, "smtp.NewClient": true,
	"tls.Dial": true, "tls.DialWithDialer": true, "tls.Dialer": true, "tls.Client": true,
}

// paquetsReseau : imports qui ne doivent jamais être renommés (un alias tromperait la recherche
// par nom de paquet ci-dessous).
var paquetsReseau = map[string]bool{"net": true, "net/http": true, "net/smtp": true, "crypto/tls": true}

// boucleLocale : seule exception, la ligne de commande « shhdrop admin etat »
// (cmd/shhdrop/admin_aide.go), qui lit GET /healthz/admin du serveur en marche sur la boucle
// locale (spec §15.3 ; campagne d'essais du 6 décembre, ADMIN-12 à 17). Un seul http.Client et
// un seul http.Transport, sans mandataire, vers 127.0.0.1 en littéral : vérifié par le texte
// exact ci-dessous (boucleLocaleTexte), pour qu'aucune autre adresse ne s'y glisse.
var boucleLocale = map[string]bool{"http.Client": true, "http.Transport": true}

var boucleLocaleTexte = []string{
	`c := &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{Proxy: nil}}`,
	`c.Get("http://" + net.JoinHostPort("127.0.0.1", port) + "/healthz/admin")`,
}

// magasins : seule sortie vers Internet, le bannissement du téléphone (internal/telephone, décision du
// propriétaire du 29 décembre, D42-208), éteinte sans réglage : un client, une requête, trois adresses
// d'Apple et de Google écrites en toutes lettres.
var magasins = map[string]bool{"http.Client": true, "http.NewRequest": true}

var magasinsAdresses = []string{"https://api.devicecheck.apple.com", "https://oauth2.googleapis.com/token", "https://playintegrity.googleapis.com"}

// TestNoOutgoingHTTP : aucun client sortant hors du client de boucle locale de la ligne de commande (boucleLocale)
// et du bannissement du téléphone (magasins) ;
// aucun client SMTP nulle part (plus d'exception SMTP, conception du compte par passkey §8).
func TestNoOutgoingHTTP(t *testing.T) {
	locaux, dehors := map[string]int{}, map[string]int{}
	var adresses []string
	for _, g := range sources(t, "..") {
		if strings.HasPrefix(g.rel, "cmd/shhlire/") {
			continue // programme de l'ordinateur du propriétaire, jamais dans l'image : il ne joint que ssh (D42-296)
		}
		aideGo := g.rel == "cmd/shhdrop/admin_aide.go"
		telephoneGo := g.rel == "internal/telephone/telephone.go"
		for _, imp := range g.f.Imports {
			p, _ := strconv.Unquote(imp.Path.Value)
			if paquetsReseau[p] && imp.Name != nil {
				t.Errorf("%s : import renommé de %s (interdit : la recherche des clients sortants se fait par nom)", g.rel, p)
			}
			if p == "net/smtp" {
				t.Errorf("%s : net/smtp (plus aucune sortie SMTP depuis le 22 novembre)", g.rel)
			}
		}
		ast.Inspect(g.f, func(n ast.Node) bool {
			if l, ok := n.(*ast.BasicLit); ok && telephoneGo && strings.Contains(l.Value, "://") {
				a, _ := strconv.Unquote(l.Value)
				adresses = append(adresses, a)
			}
			sel, ok := n.(*ast.SelectorExpr)
			if !ok {
				return true
			}
			if id, ok := sel.X.(*ast.Ident); ok {
				k := id.Name + "." + sel.Sel.Name
				switch {
				case telephoneGo && magasins[k]:
					dehors[k]++
				case aideGo && boucleLocale[k]:
					locaux[k]++
				case sortants[k]:
					t.Errorf("%s : %s (client sortant interdit, spec §35.1)", g.rel, k)
				}
			}
			return true
		})
	}
	slices.Sort(adresses)
	if want := append([]string{"https://www.googleapis.com/auth/playintegrity"}, magasinsAdresses...); dehors["http.Client"] != 1 || dehors["http.NewRequest"] != 1 ||
		!slices.Equal(adresses, slices.Sorted(slices.Values(want))) {
		t.Errorf("internal/telephone : %v, adresses %q", dehors, adresses)
	}
	if locaux["http.Client"] != 1 || locaux["http.Transport"] != 1 {
		t.Errorf("cmd/shhdrop/admin_aide.go : %v (attendu un seul client et un seul transport, de boucle locale ; sinon exemption périmée)", locaux)
	}
	aide, err := os.ReadFile(filepath.Join("..", "cmd", "shhdrop", "admin_aide.go"))
	if err != nil {
		t.Fatal(err)
	}
	for _, l := range boucleLocaleTexte {
		if strings.Count(string(aide), l) != 1 {
			t.Errorf("cmd/shhdrop/admin_aide.go : client de boucle locale changé, attendu une fois : %s", l)
		}
	}
}

// TestPlusDeCourriel : le paquet internal/courriel n'existe plus, et aucune source du serveur
// n'importe un paquet d'envoi d'e-mails (conception du compte par passkey §8).
func TestPlusDeCourriel(t *testing.T) {
	if _, err := os.Stat("courriel"); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("internal/courriel existe encore :", err)
	}
	for _, g := range sources(t, "..") {
		for _, imp := range g.f.Imports {
			p, _ := strconv.Unquote(imp.Path.Value)
			if strings.HasSuffix(p, "/courriel") || p == "net/smtp" || p == "net/mail" {
				t.Errorf("%s : import %s (plus d'e-mail)", g.rel, p)
			}
		}
	}
}
