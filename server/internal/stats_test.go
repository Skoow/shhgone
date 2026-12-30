// Test « aucune statistique » côté serveur (spec §35.1, §9.5), bloquant. Exception : des
// compteurs d'usage globaux, un entier chacun, en mémoire, existent pour le
// tableau de bord d'administration (internal/usage) ; ce test garde le reste : aucune
// télémétrie, aucune table (map) non justifiée, donc rien par personne, par adresse ni par
// partage.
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
	"limits/limits.go:count64":          "§9.5 créations et octets du jour",
	"limits/limits.go:count48":          "§9.5 créations et octets du jour",
	"limits/limits.go:bytes64":          "§9.5 créations et octets du jour",
	"limits/limits.go:bytes48":          "§9.5 créations et octets du jour",
	"limits/limits.go:req":              "§9.5 requêtes et segments de la minute",
	"limits/limits.go:req48":            "§9.5 requêtes et segments de la minute",
	"limits/limits.go:seg":              "§9.5 requêtes et segments de la minute",
	"limits/limits.go:seg48":            "§9.5 requêtes et segments de la minute",
	"limits/limits.go:uploads":          "§9.5 envois anticipés en cours",
	"limits/limits.go:pend64":           "§9.5 envois anticipés en cours",
	"limits/limits.go:pend48":           "§9.5 envois anticipés en cours",
	"limits/limits.go:aband64":          "§9.5 octets abandonnés",
	"limits/limits.go:aband48":          "§9.5 octets abandonnés",
	"limits/limits.go:join64":           "§9.5 entrées de l'heure (§39.3.6)",
	"limits/limits.go:join48":           "§9.5 entrées de l'heure (§39.3.6)",
	"limits/limits.go:inv64":            "§9.5 vérifications du pseudo d'un invité de l'heure",
	"limits/limits.go:inv48":            "§9.5 vérifications du pseudo d'un invité de l'heure",
	"limits/limits.go:frame64":          "§9.5 trames de la minute (§39.3.6)",
	"limits/limits.go:frame48":          "§9.5 trames de la minute (§39.3.6)",
	"limits/limits.go:paid64":           "§9.5 octets utiles du jour des partages payants par connexion (spec §38.6, conception du paiement §11)",
	"limits/limits.go:paid48":           "§9.5 octets utiles du jour des partages payants par /48 (spec §38.6)",
	"limits/limits.go:paie64":           "§9.5 commandes de paiement de l'heure par connexion (conception du paiement §8)",
	"limits/limits.go:paie48":           "§9.5 commandes de paiement de l'heure par /48 (conception du paiement §8)",
	"limits/slots.go:c64":               "§9.5 transferts simultanés",
	"limits/slots.go:c48":               "§9.5 transferts simultanés",
	"limits/slots.go:n":                 "§9.5 transferts simultanés, par envoi et par ouverture (audit I3, M4 ; id interne, durée du transfert)",
	"captcha/captcha.go:used":           "§9.5 défis anti-robot consommés",
	"captcha/captcha.go:creates":        "§9.5 créations de l'heure par connexion",
	"share/budget.go:m":                 "§9.5 budget de lecture par ouverture",
	"share/budget.go:shares":            "§9.5 octets servis par partage (plafond de sortie, 24 novembre)",
	"share/budget.go:stored":            "§9.5 octets lus déjà rangés par ouverture (shares_ouvertures.lus, D42-31)",
	"share/report.go:m":                 "§9.5 voix de signalement d'un partage (20 novembre)",
	"share/report.go:votes":             "§9.5 voix de signalement d'un partage (20 novembre)",
	"share/report.go:qui":               "§9.5 D42-43 connexions pseudonymisées (HMAC du jour) qui ont déjà une voix, en mémoire seulement, oubliées avec le partage",
	"share/service.go:up":               "§9.5 colonnes d'un partage vivant (échéance d'envoi, dernier segment), en mémoire (§36 S5, S12)",
	"share/service.go:part":             "§9.5 colonnes d'un partage vivant (morceaux reçus d'un segment partagé, audit H-2), en mémoire",
	"share/service.go:ids":              "verrou de finalisation (aucun compte : présence seulement, le temps d'un finalize)",
	"share/service.go:sealing":          "verrou de finalisation : segments refusés (présence seulement, le temps d'un finalize, audit F6)",
	"share/detached.go:active":          "§9.5 ouvertures actives (§41.8)",
	"share/detached.go:dead":            "§9.5 ouvertures actives : descripteurs détachés (§41.8)",
	"share/detached.go:opens":           "§9.5 ouvertures actives : ouvertures d'un descripteur détaché (§41.8)",
	"share/detached.go:watch":           "§9.5 requêtes watch tenues (§41.8)",
	"share/detached.go:grants":          "§9.5 octrois d'ouverture (§41.4)",
	"segments/streams.go:live":          "§9.5 flux de segments annulables (§41.8)",
	"api/static_paths.go:pdfFrameFiles": "constante (liste de fichiers), aucun compteur",
	"share/essais.go:p":                 "§9.5 mots de passe faux d'un partage (décision n° 22 du 6 décembre) : id interne → essais, oublié 24 h sans essai faux ou avec le partage",
	"share/essais.go:parQui":            "§9.5 mots de passe faux d'un partage par connexion pseudonymisée (HMAC du jour et de la veille), 24 h après le premier essai",
	"share/essais.go:bloques":           "§9.5 connexions pseudonymisées bloquées 24 h pour ce partage (10 essais faux, décision n° 22 du 6 décembre)",
	"share/gratuit.go:p":                "§9.5 place des partages gratuits (D42-104) : id interne → taille et échéance, oublié à l'échéance",
	"paiement/jetons.go:lots":           "§9.5 demandes d'émission de jetons par pass (empreinte Q) dans la minute (OFFRES-4), vidé à la minute suivante",
	"salon/essais.go:s":                 "D42-38 essais faux par salon vivant (en mémoire), effacés avec le salon ou 24 h après le dernier essai",
	"salon/essais.go:parQui":            "D42-38 essais faux par connexion pseudonymisée (HMAC du jour), même vie que la ligne du salon",
	"salon/essais.go:bloques":           "D42-38 connexions pseudonymisées bloquées 24 h pour ce salon (10 essais faux)",
	"salon/jour.go:n":                   "§9.5 salons créés du jour par compte (D42-109), clé HMAC tirée chaque jour, vidés à minuit à Paris",
	"salon/manager.go:salons":           "§39.3.6 état d'un salon vivant (pas une statistique au sens de §9.5), effacé avec le salon",
	"salon/manager.go:index":            "§39.3.6 empreintes des jetons de membre → salon vivant, effacées avec le salon",
	"salon/salon.go:jetons":             "§39.3.6 empreintes des jetons de membre → siège, effacées avec le salon",
	"salon/salon.go:appelsPayes":        "§9.5 droits d'appel d'un salon vivant : SHA-256 du jeton de membre → fin du droit payant (D42-66), effacés avec le salon",
	"salon/salon.go:revoques":           "§39.3.6 empreintes des jetons révoqués (exclusion, §39.13), effacées avec le salon",
	"salon/salon.go:pieces":             "§39.3.4 auteur d'une pièce en mémoire : rang de la trame → pièce liée (plan, point 2), effacé avec le salon",
	"salon/salon.go:lesPieces":          "§9.5 état d'un salon vivant : pièces vivantes par id, effacées avec elles ou le salon",
	"salon/salon.go:libres":             "§9.5 état d'un salon vivant : pièces pas encore liées (échéances de 15 min), effacées avec elles ou le salon",
	"salon/manager.go:pieceIdx":         "§9.5 état d'un salon vivant : id de pièce → salon (routes à jeton d'envoi), effacé avec la pièce",
	"salon/pieces.go:lus":               "§9.5 budget de lecture par (jeton de membre, pièce) (§24, M1), effacé avec la pièce",
	"salon/manager.go:vivants":          "§9.5 salons vivants par bloc (§39.3.6, 12 novembre) : id interne → clé de bloc, jusqu'à la fin du salon",
	"salon/manager.go:parBloc":          "§9.5 salons vivants par bloc (§39.3.6, 12 novembre) : clé de bloc → nombre, jusqu'à la fin du salon",
	"salon/reprise.go:conv":             "§9.5 démarrage seulement (salons persistants, v3 §5.2) : fichiers de conversation des salons repris, à garder par la purge ; oublié après elle",
	"salon/reprise.go:pieces":           "§9.5 démarrage seulement (salons persistants, v3 §5.2) : pièces des salons repris, à garder par la purge ; oublié après elle",
	"salon/persistance.go:sales":        "§9.5 numéros des blocs de l'index changés depuis la dernière écriture (persistance continue, v3 §5.2) ; aucun identifiant, oubliés avec le salon",
	"salon/persistance.go:enVol":        "§9.5 numéros des blocs pris par la passe d'écriture en cours (persistance continue, v3 §5.2) ; aucun identifiant",
	"salon/reprise.go:octets":           "§9.5 démarrage seulement (salons persistants, v3 §5.2) : budget recompté des salons repris (pieces_bytes) ; oublié après la purge",
	// Limites du compte (conception du compte §8.8 ; conception du compte par passkey §7.2) : clés
	// HMAC du jour, aucune adresse IP ni h en clair, vidées à la minute, à l'heure ou à minuit à Paris.
	"limits/limits.go:insc64":       "conception du compte par passkey §7.2 comptes créés du jour par connexion (3), minuit à Paris",
	"limits/limits.go:insc48":       "conception du compte par passkey §7.2 comptes créés du jour par /48 (10), minuit à Paris",
	"limits/limits.go:cnx48":        "connexion/debut de la minute par /48 (180)",
	"limits/limits.go:wh64":         "webhooks de paiement de la minute par connexion (600)",
	"limits/limits.go:wh48":         "webhooks de paiement de la minute par /48 (6 000)",
	"limits/limits.go:cnx64":        "conception du compte par passkey §7.2 connexion/debut de la minute par connexion (60)",
	"limits/limits.go:jetonsJour":   "§9.5 jetons anonymes de l'annuaire émis du jour par compte (100 de recherche, 150 de demande, 1 d'identité), HMAC du jour de h ; ajouts de passkey du jour par compte (5), HMAC du jour de h",
	"limits/limits.go:rech64":       "§9.5 requêtes sans session de l'annuaire (fenêtres de recherche) et des boîtes de demandes de l'heure par connexion (1 000)",
	"limits/limits.go:rech48":       "§9.5 requêtes sans session de l'annuaire (fenêtres de recherche) et des boîtes de demandes de l'heure par /48 (3 000)",
	"annuaire/fenetre.go:ouvertes":  "§9.5 fenêtres de recherche ouvertes (2 min, 60 suggestions et 10 recherches), identifiant tiré au hasard, ni compte ni adresse",
	"annuaire/qr.go:actifs":         "§9.5 QR affichés (jeton dérivé du secret du QR, 10 min), par boîte, un seul par boîte",
	"limits/limits.go:echec64":      "conception du compte par passkey §7.2 échecs de connexion par passkey de l'heure par connexion (20)",
	"limits/limits.go:echec48":      "conception du compte par passkey §7.2 échecs de connexion par passkey de l'heure par /48 (60)",
	"limits/limits.go:recup64":      "conception du compte par passkey §7.2 essais de la clé de récupération de l'heure par connexion (10)",
	"limits/limits.go:recup48":      "conception du compte par passkey §7.2 essais de la clé de récupération de l'heure par /48 (30)",
	"limits/limits.go:coffreCpt":    "conception du compte §8.8, §21.6.2 écritures des coffres de l'heure par compte (600), HMAC du jour de h",
	"limits/limits.go:pseudoCpt":    "conception du compte §21.5 vérifications de pseudo de l'heure (30), HMAC du jour de h ou de l'étape",
	"limits/limits.go:pointBoite":   "§9.5 seaux du point de reprise (WebSocket des boîtes) par connexion (2/s, rafale de 120), HMAC du jour, pleins oubliés à la minute",
	"limits/limits.go:messages":     "§9.5 seaux anti-spam des dépôts par boîte (1/s, rafale de 60), id de boîte, aucune adresse, pleins oubliés à la minute",
	"limits/limits.go:depot64":      "§9.5 octets déposés dans les boîtes du jour par connexion (256 Mio), HMAC du jour",
	"limits/limits.go:depot48":      "§9.5 octets déposés dans les boîtes du jour par /48 (768 Mio), HMAC du jour",
	"limits/limits.go:boite64":      "§9.5 demandes de la minute des WebSocket des boîtes par connexion (6 000), HMAC du jour de l'ouverture",
	"limits/limits.go:boite48":      "§9.5 demandes de la minute des WebSocket des boîtes par /48 ou IPv4 (60 000), HMAC du jour de l'ouverture",
	"limits/limits.go:page64":       "§9.5 pages et fichiers du site de la minute par connexion (1 500), HMAC du jour",
	"limits/limits.go:page48":       "§9.5 pages et fichiers du site de la minute par /48 ou IPv4 (15 000), HMAC du jour",
	"limits/limits.go:pointBoite48": "§9.5 seaux du point de reprise (WebSocket des boîtes) par /48 (6/s, rafale de 360), HMAC du jour, pleins oubliés à la minute",
	// Boîtes de la messagerie (plan de l'étape 2, tâche 7) : état de transport en mémoire, aucune
	// adresse ni trame, perdu au redémarrage.
	"boites/boites.go:conns":   "§9.5 connexions uniques des boîtes en cours, retirées à leur fermeture (arrêt du serveur)",
	"boites/connexion.go:abos": "§9.5 abonnements d'une connexion : id de boîte → curseur de remise, empreinte du lecteur et son curseur acquitté, au plus 1 024, oubliés avec la connexion",
	"boites/fichiers.go:vifs":  "§9.5 fichiers de la messagerie en cours : id du fichier → dernier segment et octets reçus, oubliés à son effacement",
	"boites/fichiers.go:lus":   "§9.5 octets servis d'un fichier par empreinte de lecteur, oubliés avec lui",
	"boites/relais.go:abonnes": "§9.5 abonnés en direct d'une boîte : id de boîte → abonnements, retirés à la fermeture de chaque connexion",
	// Compte (conception du compte par passkey §6.2) : mémoire seulement, perdue au redémarrage.
	"compte/defis.go:parGroupe": "plafond des étapes WebAuthn : clés (SHA-256 du jeton) des étapes vivantes par bloc et par sorte d'étape, bloc = clé HMAC du jour du /48 (jamais le préfixe en clair) ou compte d'un ajout de passkey, retiré avec la dernière étape du groupe",
	"compte/defis.go:m":         "conception du compte par passkey §6.2 cérémonies WebAuthn en cours (défi, rp.id, passkeys permises, h tiré, empreinte du pseudo réservé), clé SHA-256 du jeton d'étape, usage unique, 5 min, 20 000 au plus ; aucune sortie PRF ni clé",
	"compte/sessions.go:m":      "conception du compte §8.3 dernier usage et « session récente » d'une session, clé t_v (SHA-256 du jeton), oublié 2 h sans usage",
	"compte/service.go:refs":    "conception du compte §21.6.2 salons du compte (GET salons) : ref aléatoire de 16 octets → h et identifiant interne du salon, 10 min, oubliée à la liste suivante une fois échue ; au plus les salons vivants (et finis depuis moins de 10 min) de chaque compte ; perdue au redémarrage",
	// Tableau de bord des comptes.
	"adminui/comptes.go:m": "conception du compte §21.14.3 salons signalés en cours (tableau de bord) : ref aléatoire de 16 octets → identifiant interne du salon, 10 min, oubliée à la liste suivante une fois échue ; au plus les salons vivants signalés ; perdue au redémarrage",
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

// boucleLocale : seule exception, la ligne de commande « shhdrop admin etat|signales »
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
