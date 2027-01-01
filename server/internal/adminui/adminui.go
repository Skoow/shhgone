// Package adminui : tableau de bord d'administration (conception
// docs/conception/specs/2026-11-13-tableau-de-bord-admin-design.md). Servi par un écouteur
// distinct du site public (SHH_ADMIN_LISTEN), jamais par Caddy. Il ne montre que des
// agrégats : aucun identifiant, aucune adresse, aucun contenu (sauf le nom déjà public d'une personne signalée, moderation.go) ; il n'écrit rien sur disque hors du
// fichier de gel, des demandes d'action (actions.go : un nom de la liste fermée, D42-72), d'une
// sauvegarde chiffrée reçue (recue.go) et des bannissements, et ne garde rien (ni journal ni dernier accès), sauf, en mémoire, la dernière lecture
// de quelques nombres (lent.go). L'historique quotidien (stats.db, D42-57) est tenu par
// internal/historique ; la page ne fait que le lire.
package adminui

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"embed"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/netip"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/historique"
	"github.com/skoow/shhdrop/server/internal/maintenance"
)

// Config : ce dont la page a besoin, fourni par cmd/shhdrop. Les fonctions sont celles de
// la ligne de commande (shhdrop admin freeze|unfreeze), dans le processus en marche.
type Config struct {
	// TokenHash : SHA-256 du jeton d'administration (config.Config.AdminTokenHash).
	TokenHash [32]byte
	// Host : hôte de l'adresse d'écoute (SHH_ADMIN_LISTEN, sans le port ; IPv6 sans crochets),
	// seul nom servi en plus de localhost et 127.0.0.1 (hoteOK). Vide : ces deux-là seulement.
	Host string
	// Peers : pairs servis en plus de la boucle locale (SHH_TRUSTED_PROXY : dans le conteneur
	// de production, la machine elle-même, par où arrive le tunnel SSH).
	Peers []netip.Prefix
	// State : état agrégé, lu à chaque demande.
	State func() (State, error)
	// Geler met une fonction en pause ; Retirer efface un fichier du dossier de données (maintenance : gel, Ferme, Message,
	// VersionMin).
	Geler   func(fonction string) error
	Retirer func(fichier string) error
	// Message, Version : ce qui est dit à toutes les apps ; maintenance.ErrAnnonce : refusé.
	Message, Version func(texte string) error
	// Fermer : tout fermé, app et site (D42-267).
	Fermer func(maintenance.Fermeture) error
	// Now : horloge (nil : time.Now).
	Now func() time.Time
	// Comptes : bannissements et agrégats (SHH_COMPTES=1 ; nil sinon : routes refusées comme inconnues).
	Comptes *Comptes
	// Moderation : signalements et blocages (SHH_SIGNALEMENTS=1 ; nil sinon).
	Moderation *Moderation
	// Moments : Moments publics signalés (SHH_MOMENTS_PUBLICS=1 ; nil sinon).
	Moments *Moments
	// Historique : les historique.MaxJours derniers jours finis et tous les mois finis de stats.db (D42-57) ; nil :
	// historique indisponible, route refusée comme inconnue.
	Historique func() (Historique, error)
	// Versions : versions du binaire (LireVersions) ; nil : route refusée comme inconnue.
	Versions func() Versions
	// EntretienFile : état d'entretien écrit par la machine (SHH_ENTRETIEN_FILE, monté en
	// lecture seule ; D42-71), relu à chaque GET /api/entretien ; vide : « non configuré ».
	EntretienFile string
	// DemandesDir : dossier des demandes d'action (SHH_ENTRETIEN_DEMANDES, monté en écriture ;
	// D42-72, actions.go) ; vide : aucun bouton, POST /api/entretien/action refusé comme inconnu.
	DemandesDir string
	// RecueFile : place de la sauvegarde envoyée pour une restauration (recue.go) ; vide : route refusée comme inconnue.
	RecueFile string
}

// Historique : réponse de GET /api/history. Que des entiers : un jour (minuit UTC, secondes
// Unix) ou un mois et ses totaux, du plus ancien au plus récent ; le jour et le mois en cours sont
// dans l'état.
type Historique struct {
	Jours []historique.Jour `json:"jours"`
	Mois  []historique.Mois `json:"mois"`
}

//go:embed page/index.html page/admin.css page/admin.js
var page embed.FS

// csp : politique propre à la page d'administration, plus stricte que celle du site : rien
// hors de cette origine, aucun style ni script en ligne, aucun cadre, aucun formulaire
// envoyé ; Trusted Types sans aucune politique (la page n'écrit que du texte).
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; " +
	"base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'"

// headers : toutes les réponses ; headersPage : en plus, la page et ses fichiers. Une réponse JSON n'est
// jamais ouverte comme un document : elle ne les porte pas (la page en lit dix par seconde).
var headers = [][2]string{
	{"Cache-Control", "no-store"},
	{"X-Content-Type-Options", "nosniff"},
	{"Cross-Origin-Resource-Policy", "same-origin"},
}

var headersPage = [][2]string{
	{"Content-Security-Policy", csp},
	{"X-Frame-Options", "DENY"},
	{"Referrer-Policy", "no-referrer"},
	{"Cross-Origin-Opener-Policy", "same-origin"},
	{"Permissions-Policy", "geolocation=(), camera=(), microphone=(), display-capture=(), clipboard-read=(), payment=(), usb=()"},
}

type admin struct {
	c        Config
	files    [3]file
	frein    frein
	appels   appels
	agregats Repos[compte.AgregatsComptes]
	moderes  Repos[annuaire.Moderation]
	// reception : une seule sauvegarde reçue à la fois.
	reception sync.Mutex
}

// Délai global après un jeton faux (variables : écourtées par les tests).
var (
	// delaiFaux : ce que chaque jeton faux ajoute au délai en cours.
	delaiFaux = 250 * time.Millisecond
	// delaiFauxMax : plafond du délai, donc de l'attente de l'exploitant légitime.
	delaiFauxMax = 2 * time.Second
)

// frein : délai global après un jeton faux (26 900 essais par seconde, sans aucun frein). Rien
// n'est gardé par adresse :
// une seule heure, en mémoire, « fin du délai en cours ».
//
//   - Chaque jeton faux repousse cette fin de delaiFaux (à partir de maintenant si le délai
//     était écoulé), sans jamais dépasser maintenant + delaiFauxMax.
//   - La réponse à TOUTE vérification de jeton, bonne ou fausse, n'est rendue qu'à la fin du
//     délai en cours à son arrivée (pour une fausse : prolongement compris). Une réussite ne se
//     voit donc pas plus tôt qu'un échec : couper la connexion sans attendre n'apprend rien.
//   - Sans jeton faux récent, aucune attente. L'exploitant légitime n'est jamais refusé : au
//     pire, pendant une attaque, il attend delaiFauxMax par requête.
//
// Ce que cela borne, honnêtement : une connexion qui essaie à la suite fait au plus un essai
// par delaiFaux ; C connexions simultanées en font au plus C par delaiFauxMax (le plafond qui
// protège l'exploitant est aussi ce qui laisse passer une rafale). Ce n'est pas un verrouillage :
// la vraie défense reste un jeton de 256 bits tiré au hasard.
type frein struct {
	mu  sync.Mutex
	fin time.Time
}

// passer attend la fin du délai en cours (prolongé d'abord si le jeton est faux) ; faux si le
// client est parti entretemps (plus rien à répondre).
func (f *frein) passer(ctx context.Context, juste bool) bool {
	now := time.Now()
	f.mu.Lock()
	fin := f.fin
	if !juste {
		if fin.Before(now) {
			fin = now
		}
		if fin = fin.Add(delaiFaux); fin.After(now.Add(delaiFauxMax)) {
			fin = now.Add(delaiFauxMax)
		}
		f.fin = fin
	}
	f.mu.Unlock()
	d := fin.Sub(now)
	if d <= 0 {
		return true
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
		return true
	case <-ctx.Done():
		return false
	}
}

type file struct {
	path, ctype string
	body        []byte
}

// New : gestionnaire de l'écouteur d'administration.
//
//	GET  /, /admin.css, /admin.js   la page (aucune donnée, aucun secret : servie sans jeton)
//	GET  /api/state                  état agrégé (State)
//	POST /api/state                  le même, seulement ce qui a changé (suite.go) ; relu sans cesse
//	                                 par la page ouverte
//	GET  /api/history                totaux des jours et des mois finis (D42-57)
//	GET  /api/versions               Go et révision du binaire (Versions, D42-57)
//	GET, POST /api/entretien         état d'entretien écrit par la machine (D42-71), de même
//	POST /api/entretien/action       nom d'une action de la liste fermée (Actions, D42-72), dans le
//	                                 CORPS ; seulement un fichier de demande déposé (actions.go)
//	POST /api/restauration           sauvegarde chiffrée, gardée telle quelle (recue.go)
//	POST /api/pause                 { fonction, pause } : une fonction (maintenance.Fonctions) en pause, ou rétablie
//	POST /api/message, /api/version  { texte } : message à tous, version minimale de l'app ; vide : retiré
//	POST /api/banned                { page } (liste) ou { id } (un numéro) ; jamais de paramètre d'URL
//	POST /api/banned/action         { id, action: "lever" }
//	POST /api/ban                { pseudo, motif }
//	POST /api/limited               { vue, pseudo? } : personnes signalées (moderation.go)
//	POST /api/limited/texts         { n } : ses textes, encore scellés
//	POST /api/limited/photo         { p, n } : une photo de ses signalements, encore chiffrée
//	POST /api/moments               {} : Moments publics à juger (moments.go)
//	POST /api/moments/file          { m } : énoncé signé et octets encore chiffrés
//	POST /api/moments/action        { m, action: "laisser", "retirer" ou "bloquer" }
//	POST /api/limited/action        { n, action: "lever", "garder" ou "bannir" }
//
// Tout /api/* exige « Authorization: Bearer <jeton> ». Jeton absent, faux, de mauvaise
// longueur, route inconnue, mauvaise méthode, pair hors boucle locale, requête relayée, hôte
// étranger (hoteOK) : la même réponse (refuse), sans rien qui les distingue dans son contenu.
// Seule sa date diffère : un jeton faux est répondu après le délai global (frein) ; un pair ou
// un hôte refusé, qui n'a jamais droit à une vérification de jeton, tout de suite.
func New(c Config) http.Handler {
	a := &admin{c: c}
	for i, f := range []file{
		{path: "/", ctype: "text/html; charset=utf-8"},
		{path: "/admin.css", ctype: "text/css; charset=utf-8"},
		{path: "/admin.js", ctype: "text/javascript; charset=utf-8"},
	} {
		name := "page" + f.path
		if f.path == "/" {
			name = "page/index.html"
		}
		b, err := page.ReadFile(name)
		if err != nil {
			panic(err) // fichiers embarqués à la compilation
		}
		f.body = b
		a.files[i] = f
	}
	return a
}

// Server : serveur HTTP de la page, délais courts (allongés par recue.go seulement), en-têtes
// plafonnés, messages internes de net/http jetés (ils peuvent contenir l'adresse du pair).
func Server(h http.Handler) *http.Server {
	return &http.Server{
		Handler:           h,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      20 * time.Second,
		IdleTimeout:       30 * time.Second,
		MaxHeaderBytes:    8 << 10,
		ErrorLog:          log.New(io.Discard, "", 0),
	}
}

func refuse(w http.ResponseWriter) {
	write(w, http.StatusNotFound, []byte(`{"error":"not_found"}`))
}

func write(w http.ResponseWriter, code int, body []byte) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	w.Write(body)
}

func writeJSON(w http.ResponseWriter, v any) {
	b, err := json.Marshal(v)
	if err != nil {
		write(w, http.StatusInternalServerError, []byte(`{"error":"internal"}`))
		return
	}
	write(w, http.StatusOK, b)
}

func (a *admin) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	for _, kv := range headers {
		h.Set(kv[0], kv[1])
	}
	// Une panique d'un gestionnaire d'administration ne sort pas d'ici : 500 sans détail, rien
	// de journalisé ; le serveur public (autre écouteur) n'est pas touché.
	defer func() {
		if v := recover(); v != nil {
			if v == http.ErrAbortHandler {
				panic(v)
			}
			write(w, http.StatusInternalServerError, []byte(`{"error":"internal"}`))
		}
	}()
	if !a.peerOK(r) || relayed(r) || !a.hoteOK(r.Host) {
		refuse(w)
		return
	}
	if r.Method == http.MethodGet && r.URL.RawQuery == "" {
		for _, f := range a.files {
			if r.URL.Path == f.path {
				for _, kv := range headersPage {
					h.Set(kv[0], kv[1])
				}
				h.Set("Content-Type", f.ctype)
				w.Write(f.body)
				return
			}
		}
	}
	// Le jeton est toujours vérifié, avant de regarder la route : une route inconnue et un
	// jeton faux prennent le même chemin.
	juste := a.authorized(r)
	if !a.frein.passer(r.Context(), juste) {
		return // client parti pendant le délai : rien à répondre, rien d'appelé
	}
	if !juste {
		refuse(w)
		return
	}
	// Aucun paramètre d'URL n'est accepté : rien de sensible ne doit pouvoir y être mis.
	if r.URL.RawQuery != "" {
		refuse(w)
		return
	}
	switch r.Method + " " + r.URL.Path {
	case "GET /api/state", "POST /api/state":
		st, err := a.c.State()
		if err != nil {
			write(w, http.StatusInternalServerError, []byte(`{"error":"internal"}`))
			return
		}
		a.discret(&st)
		if a.c.Comptes != nil {
			if ag, err := a.agregats.Lire(0, a.c.Comptes.Agregats); err == nil {
				// Comme les totaux du mois (historique.MinActifs).
				if ag.Actifs < historique.MinActifs {
					ag.Actifs = -1
				}
				st.Comptes = &ag
			}
		}
		if a.c.Moderation != nil {
			if m, err := a.moderes.Lire(0, a.c.Moderation.Compter); err == nil {
				st.Moderation = &m
			}
		}
		repondreSuite(w, r, st)
	case "GET /api/history":
		if a.c.Historique == nil {
			refuse(w)
			return
		}
		x, err := a.c.Historique()
		if err != nil {
			write(w, http.StatusInternalServerError, []byte(`{"error":"internal"}`))
			return
		}
		writeJSON(w, x)
	case "GET /api/versions":
		if a.c.Versions == nil {
			refuse(w)
			return
		}
		writeJSON(w, a.c.Versions())
	case "GET /api/entretien", "POST /api/entretien":
		e := LireEntretien(a.c.EntretienFile, a.now())
		a.demandesEnAttente(&e)
		e.Recue = a.recue()
		repondreSuite(w, r, e)
	case "POST /api/entretien/action":
		a.demanderAction(w, r)
	case "POST /api/restauration":
		a.recevoir(w, r)
	case "POST /api/pause":
		a.pause(w, r)
	case "POST /api/message":
		a.annoncer(w, r, a.c.Message, maintenance.Message)
	case "POST /api/version":
		a.annoncer(w, r, a.c.Version, maintenance.VersionMin)
	case "POST /api/close":
		a.fermer(w, r)
	case "POST /api/open":
		agir(w, a.c.Retirer, maintenance.Ferme)
	case "POST /api/banned", "POST /api/banned/action", "POST /api/ban":
		if a.c.Comptes == nil {
			refuse(w)
			return
		}
		switch r.URL.Path {
		case "/api/banned":
			a.bannisListe(w, r)
		case "/api/banned/action":
			a.bannisAction(w, r)
		default:
			a.bannir(w, r)
		}
	case "POST /api/limited", "POST /api/limited/action", "POST /api/limited/texts", "POST /api/limited/photo":
		switch {
		case a.c.Moderation == nil:
			refuse(w)
		case r.URL.Path == "/api/limited":
			a.limites(w, r)
		case r.URL.Path == "/api/limited/texts":
			a.textes(w, r)
		case r.URL.Path == "/api/limited/photo":
			a.photo(w, r)
		default:
			a.limitesAction(w, r)
		}
	case "POST /api/moments", "POST /api/moments/action", "POST /api/moments/file":
		switch {
		case a.c.Moments == nil:
			refuse(w)
		case r.URL.Path == "/api/moments":
			a.moments(w, r)
		case r.URL.Path == "/api/moments/file":
			a.momentFichier(w, r)
		default:
			a.momentAction(w, r)
		}
	default:
		refuse(w)
	}
}

// peerOK : pair de la connexion en boucle locale, ou parmi Peers. Seul endroit du paquet qui
// lit l'adresse du pair ; elle n'est ni gardée, ni journalisée, ni recopiée (spec §36 S2).
func (a *admin) peerOK(r *http.Request) bool {
	ap, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return false
	}
	ip := ap.Addr().Unmap()
	if ip.IsLoopback() {
		return true
	}
	for _, p := range a.c.Peers {
		if p.Contains(ip) {
			return true
		}
	}
	return false
}

// hoteOK : nom sous lequel la page est demandée (en-tête Host de la requête, lu par net/http
// dans http.Request.Host). Servis : localhost, 127.0.0.1 et l'adresse d'écoute (Config.Host),
// écrits exactement ainsi, avec ou sans port, quel que soit le port (le tunnel SSH choisit le
// port local). Tout autre nom est refusé comme une route inconnue : un site qui fait pointer
// son nom vers la boucle locale (« DNS rebinding ») ne devient pas de même origine que la
// page, et un Caddy mal réglé, qui relaierait le nom public vers cet écouteur, n'est pas
// servi. Le nom n'est ni gardé, ni journalisé, ni recopié.
func (a *admin) hoteOK(hote string) bool {
	h := hote
	if i := strings.LastIndexByte(hote, ':'); i >= 0 && !strings.HasSuffix(hote, "]") {
		port := hote[i+1:]
		if len(port) == 0 || len(port) > 5 {
			return false
		}
		n := 0
		for _, c := range []byte(port) {
			if c < '0' || c > '9' {
				return false
			}
			n = n*10 + int(c-'0')
		}
		if n < 1 || n > 65535 {
			return false
		}
		h = hote[:i]
	}
	if h == "localhost" || h == "127.0.0.1" {
		return true
	}
	if a.c.Host == "" {
		return false
	}
	if strings.Contains(a.c.Host, ":") { // adresse IPv6 : entre crochets dans Host
		return h == "["+a.c.Host+"]"
	}
	return h == a.c.Host
}

// relayed : requête passée par Caddy (qui pose toujours X-Shh-Client-IP). La page ne se sert
// jamais à travers le proxy public : refusée comme une route inconnue.
func relayed(r *http.Request) bool { return len(r.Header.Values("X-Shh-Client-IP")) != 0 }

// authorized : « Authorization: Bearer <jeton> », comparé par empreinte SHA-256 en temps
// constant : ni la longueur ni le premier octet faux ne changent la durée. L'empreinte est
// calculée même sans en-tête.
func (a *admin) authorized(r *http.Request) bool {
	var tok string
	vs := r.Header.Values("Authorization")
	if len(vs) == 1 {
		tok, _ = strings.CutPrefix(vs[0], "Bearer ")
		if tok == vs[0] {
			tok = ""
		}
	}
	sum := sha256.Sum256([]byte(tok))
	return subtle.ConstantTimeCompare(sum[:], a.c.TokenHash[:]) == 1 && tok != ""
}

// fermer : { texte, retour } ; refusés (maintenance.ErrFermeture) : 400, rien n'est fermé.
func (a *admin) fermer(w http.ResponseWriter, r *http.Request) {
	var f maintenance.Fermeture
	if _, ok := lireJSON(r, &f); !ok {
		requeteFausse(w)
		return
	}
	err := a.c.Fermer(f)
	if errors.Is(err, maintenance.ErrFermeture) {
		requeteFausse(w)
		return
	}
	agir(w, func(string) error { return err }, "")
}

func (a *admin) pause(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Fonction string `json:"fonction"`
		Pause    bool   `json:"pause"`
	}
	if _, ok := lireJSON(r, &q); !ok || !slices.Contains(maintenance.Fonctions[:], q.Fonction) {
		requeteFausse(w)
		return
	}
	if q.Pause {
		agir(w, a.c.Geler, q.Fonction)
		return
	}
	agir(w, a.c.Retirer, maintenance.Gels("").Fichier(q.Fonction))
}

// annoncer : { texte } ; vide : fichier retiré ; refusé : 400, rien n'a changé.
func (a *admin) annoncer(w http.ResponseWriter, r *http.Request, poser func(string) error, fichier string) {
	var q struct {
		Texte string `json:"texte"`
	}
	if _, ok := lireJSON(r, &q); !ok {
		requeteFausse(w)
		return
	}
	if q.Texte == "" {
		agir(w, a.c.Retirer, fichier)
		return
	}
	err := poser(q.Texte)
	if errors.Is(err, maintenance.ErrAnnonce) {
		requeteFausse(w)
		return
	}
	agir(w, func(string) error { return err }, "")
}

// agir : pause, reprise ou annonce. Pas de contrôle d'origine en plus : une requête forgée par un autre
// site ne peut pas poser l'en-tête Authorization (il exige une autorisation CORS que ce
// serveur ne donne jamais), et le serveur ne lit aucun en-tête hors de sa liste blanche (§36 S2).
func agir(w http.ResponseWriter, f func(string) error, quoi string) {
	if err := f(quoi); err != nil {
		write(w, http.StatusInternalServerError, []byte(`{"error":"internal"}`))
		return
	}
	write(w, http.StatusOK, []byte(`{"ok":true}`))
}
