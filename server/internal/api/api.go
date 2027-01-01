// Package api expose l'API HTTP de Shhdrop (spec §8) et pose les en-têtes de sécurité (§10).
//
// Aucun journal d'accès : rien de la requête (adresse, chemin, en-têtes, corps) n'est
// jamais écrit. Les secrets arrivent en base64url sans bourrage, dans des en-têtes ou le
// corps, jamais dans l'URL. Ce qui est inconnu, expiré ou effacé donne la même réponse
// 404 {"error":"not_found"}.
package api

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"net/netip"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/captcha"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/maintenance"
	"github.com/skoow/shhdrop/server/internal/segments"
	"github.com/skoow/shhdrop/server/internal/token"
	"github.com/skoow/shhdrop/server/internal/usage"
)

const (
	maxJSON       = 4 << 10
	maxPasskey    = 8 << 10          // réponse de passkey : identifiant de 1 023 octets, trois fois à l'ajout
	captchaTTL    = 10 * time.Minute // durée du jeton shown_at (= celle du défi ALTCHA)
	maxSegmentLen = segments.Header + segments.SegChunks*segments.ChunkCT
)

// Transferts de segments simultanés : un GET se sert en flux (quelques dizaines
// de Kio de mémoire), un PUT garde son corps entier (≤ 4 Mio) jusqu'à l'écriture, d'où
// une borne plus basse. Au-delà : 429 (connexion ou /48) ou 503 (serveur), avec Retry-After.
// Totaux (dlTotal, ulTotal) : valeurs par défaut des tests et sans configuration ; en
// production, Capacity (config.Capacity, calculée d'après la machine ou réglée par SHH_*).
// Places par connexion et par /48 : limites anti-abus, fixes.
const (
	dlTotal, dlPer64, dlPer48 = 256, 16, 64
	ulTotal, ulPer64, ulPer48 = 64, 8, 32
	// Par fichier envoyé et par fichier lu (un lecteur) : le client garde quelques segments en
	// vol, une place de plus laisse celle d'un nouvel essai pendant qu'une requête coupée finit
	// côté serveur ; un seul fichier ne prend jamais toutes les places d'une connexion.
	ulPerUpload, dlPerOpen = 4, 5
	// Débit minimal d'un transfert, mesuré en continu : au moins xferMinRate ×
	// xferWindow octets (480 Kio) par tranche de xferWindow, sinon la connexion est coupée et
	// rend sa place. L'ancienne échéance absolue (138 s par segment de 4 Mio) laissait un client
	// qui envoie 1 octet tenir sa place jusqu'au bout. Un segment de 4 Mio prend au plus
	// 4 Mio / 16 Kio/s + 30 s = 286 s, sous les 300 s du serveur et de Caddy.
	// 32 Kio/s sur 5 s coupait un téléphone en réseau faible (22 décembre).
	xferWindow  = 30 * time.Second
	xferMinRate = 16 << 10 // octets par seconde
	slotRetry   = 5 * time.Second
)

// transfers : places et débit minimal des segments (réglables par les tests).
type transfers struct {
	dl, ul         *limits.Slots
	perOpen, perUp *limits.Keyed
	window         time.Duration // tranche de mesure du débit
	minRate        int64         // octets par seconde
	// now : horloge du débit minimal (nil : time.Now ; remplacée par les tests pour fixer
	// l'instant où la première tranche commence, après avoir constaté la place prise).
	now func() time.Time
}

// start : instant présent pour le débit minimal.
func (t transfers) start() time.Time {
	if t.now != nil {
		return t.now()
	}
	return time.Now()
}

// transfersFor : places de transfert d'après c (valeur nulle : dlTotal, ulTotal).
func transfersFor(c Capacity) transfers {
	c = c.withDefaults()
	return transfers{dl: limits.NewFairSlots(c.Downloads, dlPer64, dlPer48), ul: limits.NewFairSlots(c.Uploads, ulPer64, ulPer48),
		perOpen: limits.NewKeyed(dlPerOpen), perUp: limits.NewKeyed(ulPerUpload),
		window: xferWindow, minRate: xferMinRate}
}

// Capacity : places du serveur (config.Capacity). Une valeur nulle prend la valeur par défaut
// (dlTotal, ulTotal, telephonesTotal).
type Capacity struct {
	Uploads, Downloads, Telephones int
}

// WithDefaults : places effectives (une valeur nulle prend sa valeur par défaut), pour
// l'affichage du tableau de bord d'administration.
func (c Capacity) WithDefaults() Capacity { return c.withDefaults() }

func (c Capacity) withDefaults() Capacity {
	def := func(v, d int) int {
		if v > 0 {
			return v
		}
		return d
	}
	return Capacity{Uploads: def(c.Uploads, ulTotal), Downloads: def(c.Downloads, dlTotal),
		Telephones: def(c.Telephones, telephonesTotal)}
}

// perWindow : octets exigés par tranche (au moins 1).
func (t transfers) perWindow() int64 {
	return max(1, t.minRate*int64(t.window)/int64(time.Second))
}

// pacer : débit minimal d'un transfert. Chaque tranche de window doit transférer au moins min
// octets : l'échéance de la connexion (lecture ou écriture) est repoussée d'une tranche à
// chaque fois que min octets sont passés ; sinon elle tombe et la connexion est coupée.
// stop pose une échéance définitive (fichier effacé), que plus rien ne repousse.
type pacer struct {
	set    func(time.Time) error
	now    func() time.Time
	window time.Duration
	min    int64

	mu      sync.Mutex
	got     int64
	stopped bool
}

func newPacer(set func(time.Time) error, x transfers) *pacer {
	return &pacer{set: set, now: x.start, window: x.window, min: x.perWindow()}
}

// arm ouvre la première tranche. Hors connexion réelle (tests en mémoire) : sans effet.
func (p *pacer) arm() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.setLocked(p.now().Add(p.window))
}

func (p *pacer) setLocked(t time.Time) error {
	if err := p.set(t); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return err
	}
	return nil
}

// add compte n octets transférés ; min octets atteints : nouvelle tranche.
func (p *pacer) add(n int) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.stopped {
		return nil
	}
	if p.got += int64(n); p.got < p.min {
		return nil
	}
	p.got = 0
	return p.setLocked(p.now().Add(p.window))
}

// stop : échéance définitive t (dans le passé : coupure immédiate).
func (p *pacer) stop(t time.Time) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.stopped = true
	p.setLocked(t)
}

// paceReader : lecture du corps sous débit minimal.
type paceReader struct {
	r io.Reader
	p *pacer
}

func (r paceReader) Read(b []byte) (int, error) {
	n, err := r.r.Read(b)
	if n > 0 {
		if e := r.p.add(n); e != nil && err == nil {
			err = e
		}
	}
	return n, err
}

// paceWriter : écriture de la réponse sous débit minimal, par morceaux d'au plus min octets
// (un Write plus long devrait sinon finir dans une seule tranche, au-delà du débit minimal).
type paceWriter struct {
	w io.Writer
	p *pacer
}

func (w paceWriter) Write(b []byte) (int, error) {
	total := 0
	for len(b) > 0 {
		k := int(min(int64(len(b)), w.p.min))
		n, err := w.w.Write(b[:k])
		total += n
		if err != nil {
			return total, err
		}
		if err := w.p.add(n); err != nil {
			return total, err
		}
		b = b[k:]
	}
	return total, nil
}

var b64 = base64.RawURLEncoding.Strict()

type server struct {
	sig         *token.Signer
	lim         *limits.Limiter
	cap         *captcha.Captcha
	behindProxy bool
	proxies     []netip.Prefix
	xfer        transfers
	// connexionsAnonymes : WebSocket anonymes ouverts (boîtes).
	connexionsAnonymes *limits.Slots
	// usage : compteurs d'usage (un entier chacun, sans clé), lus par le tableau de bord.
	usage *usage.Counters
	// latences : temps de réponse de l'API sur la dernière heure (mesurer), en mémoire.
	latences *usage.Latences
	now      func() time.Time
	// gels : fonctions en pause (Reglages).
	gels maintenance.Gels
	// annuaire : compté par healthz ; nil : comptes désactivés.
	annuaire *annuaire.Service
	// maint : maintenance annoncée (deploy/maintenance.sh, D42-32) ; nil : jamais de maintenance.
	maint *maintenance.Suivi
	// porte : tout fermé, app et site (D42-267).
	porte *maintenance.Porte
	// offres : services ouverts (GET /api/status), fixés par newHandler.
	offres offres
	// message, versionMin : annonces de l'exploitant à l'app (Reglages).
	message    *maintenance.Lecture[string]
	versionMin *maintenance.Lecture[maintenance.Version]
}

func newServerCap(sig *token.Signer, lim *limits.Limiter, capt *captcha.Captcha,
	behindProxy bool, proxies []netip.Prefix, c Capacity) *server {
	c = c.withDefaults()
	return &server{sig: sig, lim: lim, cap: capt, behindProxy: behindProxy, proxies: proxies, xfer: transfersFor(c),
		connexionsAnonymes: limits.NewFairSlots(c.Telephones, limits.ConnexionsAnonymesPer64,
			limits.ConnexionsAnonymesPer48),
		now: time.Now, usage: &usage.Counters{}, latences: &usage.Latences{}}
}

type ctxIP struct{}

// Probes : lectures agrégées pour le tableau de bord d'administration ; jamais servies par
// une route publique.
type Probes struct {
	// Usage : compteurs d'usage depuis le démarrage.
	Usage func() usage.Snapshot
	// Uploads, Downloads : envois et lectures de segments en cours, et le plus haut atteint.
	Uploads, Downloads func() (enCours, pic int)
	// Telephones : connexions des téléphones ouvertes (WebSocket des boîtes).
	Telephones func() int
	// PicsFenetre : plus hauts envois et lectures simultanés depuis l'appel précédent (pic du
	// jour de l'historique quotidien, D42-57) ; un seul lecteur.
	PicsFenetre func() (envois, lectures int)
	// Latences : temps de réponse de l'API sur la dernière heure (D42-57).
	Latences func() usage.Latence
	// Maintenance : « aucune », « annoncee » ou « imminente », et les heures annoncées (secondes
	// Unix, 0 sans annonce), comme /api/status (ADMIN-4).
	Maintenance func() (etat string, debut, fin int64)
}

// NewWithProbes construit le gestionnaire HTTP complet (/api/* puis le site statique) et
// les lectures du tableau de bord d'administration.
// behindProxy (SHH_BEHIND_PROXY) : une requête d'un pair qui n'est pas un proxy de
// confiance (boucle locale ou proxies, SHH_TRUSTED_PROXY), ou sans X-Shh-Client-IP
// valide, reçoit 500 au lieu de partager les limites du proxy (échec fermé).
// reg : services ouverts. capa : places du serveur.
func NewWithProbes(sig *token.Signer, lim *limits.Limiter, capt *captcha.Captcha,
	static http.Handler, behindProxy bool, proxies []netip.Prefix, reg Reglages, capa Capacity) (http.Handler, Probes) {
	s := newServerCap(sig, lim, capt, behindProxy, proxies, capa)
	return newHandler(s, static, reg), Probes{
		Usage:       s.usage.Snapshot,
		Uploads:     s.xfer.ul.InUse,
		Downloads:   s.xfer.dl.InUse,
		Telephones:  s.connexionsAnonymes.Len,
		PicsFenetre: func() (int, int) { return s.xfer.ul.PicFenetre(), s.xfer.dl.PicFenetre() },
		Latences:    s.latences.Lire,
		Maintenance: s.etatMaintenance,
	}
}

// Reglages : services ouverts. Valeur zéro : ni compte ni messagerie, créations gelées. Un service nil n'a aucune route (même 404 qu'une route inconnue).
type Reglages struct {
	// Origin : origine publique du site (config.Config.Origin), donnée seulement si SHH_COMPTES=1
	// (WebSocket des boîtes).
	Origin string
	// Turn : relais des appels (SHH_TURN_URLS, SHH_TURN_SECRET_FILE) ; URLs vide : aucun
	// identifiant donné par le WebSocket des boîtes.
	Turn Turn
	// Now : horloge ; nil : time.Now.
	Now func() time.Time
	// Gels : fonctions en pause ; vide : toutes. Celle des fichiers n'est ici qu'annoncée : boites.OuvrirFichiers
	// l'applique.
	Gels maintenance.Gels
	// Comptes : service du compte (SHH_COMPTES=1).
	Comptes *compte.Service
	// Annuaire : annuaire de la messagerie (SHH_COMPTES=1, sur comptes.db) ; sans
	// effet sans Comptes.
	Annuaire *annuaire.Service
	// Boites : boîtes de conversation (SHH_COMPTES=1, messagerie.db) ; sans effet
	// sans Comptes.
	Boites *boites.Service
	// Passes : laissez-passer de leur connexion (l'annuaire) ; nil : aucune ne s'ouvre.
	Passes boites.Passes
	// Fichiers : fichiers de la messagerie ouverts (SHH_FICHIERS=1).
	Fichiers bool
	// Canaux : canaux ouverts (SHH_CANAUX=1).
	Canaux bool
	// Apps : fichiers d'association des apps natives (apps.go) ; vides : non servis.
	Apps Apps
	// VersionMin : version minimale de l'app (apps.go) ; nil : aucune. Message : message à tous ; nil : aucun.
	VersionMin *maintenance.Lecture[maintenance.Version]
	Message    *maintenance.Lecture[string]
	// Maintenance : annonce d'une maintenance programmée (maintenance.go de ce paquet) ; nil :
	// aucune (GET /api/status répond toujours, sans maintenance).
	Maintenance *maintenance.Suivi
	// Porte : tout fermé par l'exploitant (D42-267) ; nil : jamais.
	Porte *maintenance.Porte
}

func newHandler(s *server, static http.Handler, reg Reglages) http.Handler {
	api := http.NewServeMux()
	s.maint, s.porte, s.versionMin, s.message = reg.Maintenance, reg.Porte, reg.VersionMin, reg.Message
	s.gels, s.annuaire = reg.Gels, reg.Annuaire
	if reg.Now != nil {
		s.now, s.latences.Now = reg.Now, reg.Now
	}
	s.offres = offres{compte: reg.Comptes != nil, appels: reg.Turn.actif() && reg.Comptes != nil && reg.Boites != nil}
	api.HandleFunc("GET /api/status", s.etatService)
	api.HandleFunc("GET /api/captcha", s.captcha)
	if reg.Comptes != nil {
		compteAPI{server: s, c: reg.Comptes}.routes(api)
		if reg.Annuaire != nil {
			annuaireAPI{server: s, c: reg.Comptes, a: reg.Annuaire}.routes(api)
		}
		if reg.Boites != nil {
			boitesAPI{server: s, b: reg.Boites, passes: reg.Passes, origin: reg.Origin, turn: reg.Turn, fichiers: reg.Fichiers, canaux: reg.Canaux}.routes(api)
		}
	}
	api.HandleFunc("/api/", notFoundAPI)

	root := http.NewServeMux()
	root.HandleFunc("GET /healthz", s.healthz)
	root.HandleFunc("GET /healthz/admin", s.etatLocal)
	routesApps(root, reg.Apps)
	routeSecurityTxt(root, reg.Origin)
	root.Handle("/api/", s.mesurer(s.guard(api)))
	root.Handle("/api", s.mesurer(s.guard(http.HandlerFunc(notFoundAPI)))) // sans cela : 307 vers /api/
	// /API/x, /Api… : jamais le repli SPA (200 + index.html), la même 404 que /api/… (limites comprises).
	root.Handle("/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isAPIPath(r.URL.Path) {
			s.guard(http.HandlerFunc(notFoundAPI)).ServeHTTP(w, r)
			return
		}
		// Pages et fichiers du site : compteur à part de l'API, par adresse (limits.AllowPage).
		if ip, _, _ := clientIP(r, s.proxies); !s.lim.AllowPage(ip) {
			s.usage.RefusDebit()
			writeRetry(w, http.StatusTooManyRequests, "rate", time.Duration(60-s.now().Unix()%60)*time.Second)
			return
		}
		static.ServeHTTP(w, r)
	}))
	return withHeaders(recoverPanic(bornerCorps(root)))
}

func notFoundAPI(w http.ResponseWriter, _ *http.Request) {
	writeErr(w, http.StatusNotFound, "not_found")
}

// methodNotAllowed : routes des segments appelées par une autre
// méthode que GET ou PUT, HEAD compris (le motif « GET » de ServeMux l'accepte aussi) : 405,
// avant tout jeton ni budget de lecture (un HEAD consommait le budget sans rien servir).
func methodNotAllowed(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Allow", "GET, PUT")
	writeErr(w, http.StatusMethodNotAllowed, "method_not_allowed")
}

// isAPIPath : « /api » ou « /api/… », sans tenir compte de la casse.
func isAPIPath(p string) bool {
	return len(p) >= 4 && strings.EqualFold(p[:4], "/api") && (len(p) == 4 || p[4] == '/')
}

// bornerCorps : corps au goutte-à-goutte (audit du 16 décembre, M1), sur toutes les routes, site et
// /healthz compris : net/http lit et jette le corps qu'un gestionnaire n'a pas lu, jusqu'à
// ReadTimeout (300 s). Un GET ou un HEAD n'a pas de corps : refusé s'il en annonce un, connexion
// fermée aussitôt. Toute autre requête qui annonce un corps a jsonReadTimeout pour lui ; les routes
// à gros corps repoussent l'échéance (lecture JSON selon le plafond, débit minimal des segments).
// Sans corps, aucune échéance : elle annulerait le contexte d'un gestionnaire plus long.
func bornerCorps(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rc := http.NewResponseController(w)
		corps := r.ContentLength != 0 || len(r.TransferEncoding) > 0
		if r.Method == http.MethodGet || r.Method == http.MethodHead {
			if corps {
				_ = rc.SetReadDeadline(time.Now())
				w.Header().Set("Connection", "close")
				writeErr(w, http.StatusBadRequest, "bad_request")
				return
			}
		} else if corps {
			if err := rc.SetReadDeadline(time.Now().Add(jsonReadTimeout)); err != nil && !errors.Is(err, http.ErrNotSupported) {
				writeErr(w, http.StatusInternalServerError, "internal")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// guard : adresse du client (de confiance) puis limite de débit, pour tout /api/*.
func (s *server) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ip, trusted, proxied := clientIP(r, s.proxies)
		// Derrière le proxy, seul Caddy (pair de confiance, avec X-Shh-Client-IP) doit parler
		// au serveur : tout autre pair ou en-tête absent révèle une erreur de configuration.
		if s.behindProxy && (!trusted || !proxied) {
			writeErr(w, http.StatusInternalServerError, "internal")
			return
		}
		// Requête d'un autre site (Sec-Fetch-Site posé par le navigateur, jamais par un
		// script) : refusée avant le limiteur, pour qu'un site tiers ne puisse pas faire
		// consommer les quotas d'une adresse partagée par des POST « simples » (sans
		// préflight). Sans l'en-tête (apps, curl, Caddy qui le retire) : rien ne change ; le
		// type de contenu exigé des corps JSON (jsonType) couvre alors ce cas.
		if crossSite(r) {
			writeErr(w, http.StatusForbidden, "cross_site")
			return
		}
		allow := s.lim.AllowRequest
		if s.validSegmentToken(r) {
			allow = s.lim.AllowSegment
		}
		if !allow(ip) {
			s.usage.RefusDebit()
			// Fenêtre fixe alignée sur la minute (limits.AllowRequest). Code propre « rate »
			// (décision du propriétaire du 7 décembre) : le site dit « Trop de requêtes depuis
			// votre connexion », pas une tentative de trop.
			writeRetry(w, http.StatusTooManyRequests, "rate", time.Duration(60-s.now().Unix()%60)*time.Second)
			return
		}
		// Tout fermé : même une app modifiée n'obtient rien d'autre que le message (etatService).
		if r.URL.Path != "/api/status" && s.porte.Etat() != nil {
			writeErr(w, http.StatusServiceUnavailable, "closed")
			return
		}
		if r.URL.Path != "/api/status" && s.versionRefusee(r) {
			writeErr(w, http.StatusForbidden, "app_outdated")
			return
		}
		r.Header.Del("X-Shh-Client-IP") // plus aucune lecture en aval
		next.ServeHTTP(w, withIP(r, ip))
	})
}

// mesurer (tableau de bord, D42-57) : réponses 5xx comptées (un entier, sans route ni
// adresse) ; une 503 (busy, frozen, maintenance : refus de capacité ou décision
// de l'exploitant) est comptée à part, jamais comme une erreur serveur (ROBUSTESSE-5) ; temps de réponse des requêtes courtes
// notés (usage.Latences). Le WebSocket des boîtes n'est pas enveloppé : sa mise à niveau prend la connexion du ResponseWriter
// d'origine.
// Les segments sont comptés pour leurs erreurs, pas pour leur durée, qui dépend du débit du client.
func (s *server) mesurer(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/boxes/ws" {
			next.ServeHTTP(w, r)
			return
		}
		debut := time.Now()
		sw := &statutW{ResponseWriter: w}
		next.ServeHTTP(sw, r)
		switch {
		case sw.code == http.StatusServiceUnavailable:
			s.usage.RefusCapacite()
		case sw.code >= 500:
			s.usage.ErreurServeur(groupe(r.URL.Path))
		}
		if !strings.Contains(r.URL.Path, "/segments/") {
			s.latences.Noter(time.Since(debut))
		}
	})
}

// groupe : groupe fixe d'une route pour les erreurs 5xx (usage.Groupe*), jamais le chemin
// lui-même.
func groupe(p string) int {
	if p == "/api/account" || strings.HasPrefix(p, "/api/account/") {
		return usage.GroupeCompte
	}
	return usage.GroupeAutres
}

// statutW : retient le code de la réponse. Unwrap : http.ResponseController (Flush, échéances)
// atteint l'original.
type statutW struct {
	http.ResponseWriter
	code int
}

func (w *statutW) WriteHeader(c int) {
	if w.code == 0 {
		w.code = c
	}
	w.ResponseWriter.WriteHeader(c)
}

func (w *statutW) Write(b []byte) (int, error) {
	if w.code == 0 {
		w.code = http.StatusOK
	}
	return w.ResponseWriter.Write(b)
}

func (w *statutW) Unwrap() http.ResponseWriter { return w.ResponseWriter }

// crossSite : au moins un en-tête Sec-Fetch-Site vaut « cross-site ».
func crossSite(r *http.Request) bool {
	for _, v := range r.Header.Values("Sec-Fetch-Site") {
		if strings.EqualFold(strings.TrimSpace(v), "cross-site") {
			return true
		}
	}
	return false
}

// jsonType : Content-Type « application/json », seul ou suivi exactement de « ; charset=utf-8 »
// (casse ignorée), un seul en-tête. Un formulaire ou un fetch « no-cors » d'un autre site ne
// peut envoyer que text/plain, application/x-www-form-urlencoded ou multipart/form-data sans
// préflight CORS (que ce serveur n'accorde jamais) : exiger ce type sur toute route à corps JSON
// lui ferme ces routes, même sans Sec-Fetch-Site. « ; charset=utf-8 » n'est pas un type CORS
// sûr non plus (il exige le même préflight) ; le paquet http de Dart l'ajoute de lui-même dès
// que le corps est une chaîne : accepté pour les futures apps (campagne d'essais du 6 décembre,
// ROBUSTESSE-7). Tout autre paramètre, ou une autre forme, est refusé.
func jsonType(r *http.Request) bool {
	v := r.Header.Values("Content-Type")
	if len(v) != 1 {
		return false
	}
	return v[0] == "application/json" || strings.EqualFold(v[0], "application/json; charset=utf-8")
}

// validSegmentToken : segment d'un fichier de la messagerie ou d'un Moment public, ou photo d'un signalement (PUT avec un jeton d'envoi, GET
// avec un jeton de lecture) dont le jeton est signé et non expiré : ces requêtes ont leur propre
// limite (SegmentsPerMin) ; l'état du fichier est revérifié ensuite.
func (s *server) validSegmentToken(r *http.Request) bool {
	i := strings.LastIndexByte(r.URL.Path, '/') + 1
	var kind byte
	switch r.Method + " " + r.URL.Path[:i] {
	case "PUT /api/boxes/files/segments/":
		kind = token.FichierEnvoi
	case "GET /api/boxes/files/segments/":
		kind = token.FichierLecture
	case "PUT /api/moments/segments/":
		kind = token.MomentEnvoi
	case "GET /api/moments/segments/":
		kind = token.MomentLecture
	case "PUT /api/reports/photos/":
		kind = token.PhotoEnvoi
	default:
		return false
	}
	if i == len(r.URL.Path) {
		return false
	}
	tok, err := bearer(r)
	if err != nil {
		return false
	}
	_, err = s.sig.Subject(tok, kind)
	return err == nil
}

// healthz : santé, pour les appels locaux directs seulement (spec §8). Une requête
// relayée par Caddy (porteuse de X-Shh-Client-IP) ou distante reçoit 404. Non limité.
// refus_debit, refus_capacite : requêtes
// refusées par une limite par adresse et réponses 503 depuis le démarrage (usage.Snapshot ;
// deploy/alerte.sh alerte quand ils montent vite) ; moderation : personnes qui attendent le propriétaire (D42-208), si les
// signalements sont ouverts. Aucun identifiant, aucun contenu.
func (s *server) healthz(w http.ResponseWriter, r *http.Request) {
	if !appelLocal(r) {
		writeErr(w, http.StatusNotFound, "not_found")
		return
	}
	u := s.usage.Snapshot()
	sante := struct {
		OK         bool  `json:"ok"`
		Debit      int64 `json:"refus_debit"`
		Capacite   int64 `json:"refus_capacite"`
		Moderation *int  `json:"moderation,omitempty"`
	}{OK: true, Debit: u.RefusDebit, Capacite: u.RefusCapacite}
	if s.annuaire != nil && s.annuaire.SignalementsOuverts() {
		if m, err := s.annuaire.LireModeration(); err == nil {
			n := m.Contestent + m.ADecider
			if m.Moments != nil {
				n += *m.Moments
			}
			if m.Canaux != nil {
				n += *m.Canaux
			}
			sante.Moderation = &n
		}
	}
	writeJSON(w, http.StatusOK, sante)
}

// sentWriter retient si l'en-tête de réponse est déjà parti.
type sentWriter struct {
	http.ResponseWriter
	sent bool
}

func (w *sentWriter) WriteHeader(code int) { w.sent = true; w.ResponseWriter.WriteHeader(code) }
func (w *sentWriter) Write(b []byte) (int, error) {
	w.sent = true
	return w.ResponseWriter.Write(b)
}
func (w *sentWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

// paniquesAPI : paniques récupérées dans les gestionnaires de l'API depuis le démarrage (un
// entier, sans route ni requête ; tableau de bord, D42-57). Une coupure volontaire
// (http.ErrAbortHandler) n'en est pas une.
var paniquesAPI atomic.Int64

// PaniquesAPI : voir paniquesAPI.
func PaniquesAPI() int64 { return paniquesAPI.Load() }

// recoverPanic : 500 sans détail ; rien n'est journalisé (pas même la pile).
// Si la réponse a déjà commencé, rien n'y est ajouté : la connexion est coupée
// (http.ErrAbortHandler, que net/http ne journalise pas) pour qu'une réponse tronquée
// ne passe pas pour complète. Un http.ErrAbortHandler reçu est relancé tel quel.
func recoverPanic(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sw := &sentWriter{ResponseWriter: w}
		defer func() {
			v := recover()
			if v == nil {
				return
			}
			if v != http.ErrAbortHandler {
				paniquesAPI.Add(1)
			}
			if v == http.ErrAbortHandler || sw.sent {
				panic(http.ErrAbortHandler)
			}
			writeErr(w, http.StatusInternalServerError, "internal")
		}()
		next.ServeHTTP(sw, r)
	})
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	b, err := json.Marshal(v)
	if err != nil {
		code, b = http.StatusInternalServerError, []byte(`{"error":"internal"}`)
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	w.Write(b)
}

func writeErr(w http.ResponseWriter, code int, e string) {
	writeJSON(w, code, map[string]string{"error": e})
}

func writeLimit(w http.ResponseWriter, retry time.Duration) {
	writeRetry(w, http.StatusTooManyRequests, "limit", retry)
}

// writeRetry : refus temporaire, délai dans Retry-After et dans retry_after_s.
func writeRetry(w http.ResponseWriter, code int, e string, retry time.Duration) {
	secs := max(1, int64(math.Ceil(retry.Seconds())))
	w.Header().Set("Retry-After", strconv.FormatInt(secs, 10))
	writeJSON(w, code, struct {
		Error string `json:"error"`
		Retry int64  `json:"retry_after_s"`
	}{e, secs})
}

// slot prend une place de transfert pour le client de r, ou répond 429/503 et rend false.
// Clés du jour : à minuit à Paris, les places par connexion repartent de zéro (limite connue,
// bornée dans le temps, décrite sur limits.Slots).
func (s *server) slot(w http.ResponseWriter, sl *limits.Slots, k64, k48 string) (release func(), ok bool) {
	release, err := sl.Acquire(k64, k48)
	switch {
	case errors.Is(err, limits.ErrBusy):
		writeRetry(w, http.StatusServiceUnavailable, "busy", slotRetry)
	case err != nil:
		writeLimit(w, slotRetry)
	}
	return release, err == nil
}

// xferSlot : place de la clé key (fichier envoyé ou lu, dans per), puis slot. Un refus par clé
// (429) ne prend aucune place du serveur.
func (s *server) xferSlot(w http.ResponseWriter, r *http.Request, per *limits.Keyed, key string, sl *limits.Slots) (release func(), ok bool) {
	relKey, err := per.Acquire(key)
	if err != nil {
		writeLimit(w, slotRetry)
		return nil, false
	}
	k64, k48 := s.lim.Key(ipOf(r))
	rel, ok := s.slot(w, sl, k64, k48)
	if !ok {
		relKey()
		return nil, false
	}
	return func() { rel(); relKey() }, true
}

// fail traduit une erreur du service ; toute erreur inattendue → 500 sans détail.
func fail(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, segments.ErrRevoked):
		writeErr(w, http.StatusGone, "gone")
	case errors.Is(err, segments.ErrNotFound), errors.Is(err, token.ErrInvalid):
		writeErr(w, http.StatusNotFound, "not_found")
	case errors.Is(err, segments.ErrBadRequest), errors.Is(err, errBadRequest), errors.Is(err, captcha.ErrInvalid):
		writeErr(w, http.StatusBadRequest, "bad_request")
	case errors.Is(err, segments.ErrBudget):
		// Le budget de lecture d'un fichier ne se recharge pas (ROBUSTESSE-10) : 403, sans délai.
		writeErr(w, http.StatusForbidden, "budget")
	default:
		writeErr(w, http.StatusInternalServerError, "internal")
	}
}

var errBadRequest = errors.New("format invalide")

// errInterne : erreur de programmation (readJSONMax sans pointeur) ; fail la traduit en 500 internal, sans détail.
var errInterne = errors.New("erreur interne")

// secret décode strictement une valeur base64url sans bourrage de n octets : longueur exacte en
// caractères et une seule écriture possible (ni \r ni \n, que le décodeur de Go ignore, ni bits de
// fin non nuls).
func secret(s string, n int) ([]byte, error) {
	if len(s) != b64.EncodedLen(n) || strings.ContainsAny(s, "\r\n") {
		return nil, errBadRequest
	}
	b, err := b64.DecodeString(s)
	if err != nil {
		return nil, errBadRequest
	}
	return b, nil
}

// headerSecret lit un en-tête secret présent exactement une fois.
func headerSecret(r *http.Request, name string) ([]byte, error) {
	v := r.Header.Values(name)
	if len(v) != 1 {
		return nil, errBadRequest
	}
	return secret(v[0], 32)
}

// bearer lit « Authorization: Bearer <jeton> » ; un en-tête absent ou mal formé → 400.
func bearer(r *http.Request) (string, error) {
	v := r.Header.Values("Authorization")
	if len(v) != 1 {
		return "", errBadRequest
	}
	tok, ok := strings.CutPrefix(v[0], "Bearer ")
	if !ok || tok == "" {
		return "", errBadRequest
	}
	return tok, nil
}

// readJSON : corps ≤ 4 Kio, un seul objet, aucun champ inconnu. encoding/json ignore la
// casse des clés et garde le dernier doublon : les clés sont d'abord vérifiées
// une à une (exactes, sensibles à la casse, sans doublon) par strictKeys.
func readJSON(w http.ResponseWriter, r *http.Request, v any) error {
	return readJSONMax(w, r, v, maxJSON)
}

// readJSONMax : readJSON avec un plafond de corps choisi.
func readJSONMax(w http.ResponseWriter, r *http.Request, v any, max int64) error {
	body, err := lireOctets(w, r, max)
	if err != nil {
		return err
	}
	return decoderJSON(body, v)
}

// lireOctets : le corps d'une requête JSON, max octets au plus.
func lireOctets(w http.ResponseWriter, r *http.Request, max int64) ([]byte, error) {
	if !jsonType(r) {
		return nil, errBadRequest
	}
	// Échéance de lecture du corps : un corps de quelques Kio envoyé au goutte-à-goutte
	// tenait sinon sa connexion jusqu'à ReadTimeout (300 s). Sans connexion réelle (tests
	// en mémoire) : sans effet. net/http repose ses délais à la requête suivante de la même
	// connexion.
	rc := http.NewResponseController(w)
	if err := rc.SetReadDeadline(time.Now().Add(echeanceLecture(max))); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return nil, errBadRequest
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, max))
	if err != nil {
		return nil, errBadRequest
	}
	leverEcheance(rc)
	return body, nil
}

// decoderJSON : body, un seul objet, dans v.
func decoderJSON(body []byte, v any) error {
	// v : pointeur non nul exigé par Decode ; autre chose est une erreur de programmation :
	// erreur interne (500 sans détail), jamais une panique.
	if t := reflect.TypeOf(v); t == nil || t.Kind() != reflect.Pointer || reflect.ValueOf(v).IsNil() {
		return errInterne
	}
	scan := json.NewDecoder(bytes.NewReader(body))
	if err := strictKeys(scan, reflect.TypeOf(v).Elem()); err != nil {
		return errBadRequest
	}
	if _, err := scan.Token(); err != io.EOF {
		return errBadRequest
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return errBadRequest
	}
	return nil
}

// leverEcheance : corps lu, plus d'échéance de lecture. Passée pendant une réponse longue, elle annulerait le
// contexte de la connexion, donc aussi celui de sa requête suivante, d'une autre personne derrière Caddy.
func leverEcheance(rc *http.ResponseController) { _ = rc.SetReadDeadline(time.Time{}) }

// jsonReadTimeout : temps de base laissé pour lire un corps JSON ; variable pour les tests.
var jsonReadTimeout = 10 * time.Second

// echeanceLecture : temps laissé pour lire un corps JSON de max octets au plus :
// jsonReadTimeout, plus le plafond lu au débit minimal des transferts (xferMinRate, 16 Kio/s).
// 4 Kio : ≈ 10 s ; 384 Kio (coffre) : 34 s ; 1 Mio (inscription) :
// 74 s. Une échéance fixe de 10 s refusait 1 Mio sur un lien de moins de 105 Kio/s (revue
// finale). Un goutte-à-goutte reste coupé à cette échéance, bien avant ReadTimeout (300 s) ;
// les gros corps ont en plus leurs places comptées (grosCorps).
func echeanceLecture(max int64) time.Duration {
	return jsonReadTimeout + time.Duration(max)*time.Second/xferMinRate
}

var errKeys = errors.New("clés JSON invalides")

// strictKeys lit une valeur JSON et vérifie que chaque clé d'objet est exactement le nom
// JSON (balise `json`) d'un champ du type attendu, et n'apparaît qu'une fois, et qu'un tableau
// de taille fixe a exactement ce nombre d'éléments. Les types des valeurs sont vérifiés
// ensuite par Decode. `null` à la place d'un objet (structure qui n'est pas derrière un
// pointeur : le corps entier, ou un champ objet obligatoire) → errKeys (sinon un corps `null`
// passait pour `{}`) ; un champ pointeur facultatif peut valoir `null`.
//
// json.RawMessage (objet WebAuthn du compte par passkey, lu ensuite par sa bibliothèque) : une
// valeur JSON quelconque, lue sans contrôle des clés (sansNull refuse déjà tout null du corps).
func strictKeys(dec *json.Decoder, t reflect.Type) error {
	if t == typeRawMessage {
		return passerValeur(dec)
	}
	nullable := t == nil || t.Kind() == reflect.Pointer
	for t != nil && t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	tok, err := dec.Token()
	if err != nil {
		return err
	}
	switch tok {
	case json.Delim('{'):
		if t == nil || t.Kind() != reflect.Struct {
			return errKeys
		}
		fields := jsonFields(t)
		seen := map[string]bool{}
		for dec.More() {
			k, err := dec.Token()
			if err != nil {
				return err
			}
			name, _ := k.(string)
			ft, ok := fields[name]
			if !ok || seen[name] {
				return errKeys
			}
			seen[name] = true
			if err := strictKeys(dec, ft); err != nil {
				return err
			}
		}
		_, err = dec.Token() // '}'
		return err
	case json.Delim('['):
		if t == nil || (t.Kind() != reflect.Slice && t.Kind() != reflect.Array) {
			return errKeys
		}
		n := 0
		for dec.More() {
			// Tableau de taille fixe ([2]int) : encoding/json ignore les éléments en trop et
			// complète par des zéros ; exactement t.Len() éléments ici.
			if n++; t.Kind() == reflect.Array && n > t.Len() {
				return errKeys
			}
			if err := strictKeys(dec, t.Elem()); err != nil {
				return err
			}
		}
		if t.Kind() == reflect.Array && n != t.Len() {
			return errKeys
		}
		_, err = dec.Token() // ']'
		return err
	}
	if tok == nil && !nullable && t.Kind() == reflect.Struct {
		return errKeys
	}
	return nil // valeur simple
}

var typeRawMessage = reflect.TypeFor[json.RawMessage]()

// passerValeur : lit une valeur JSON entière (objets et tableaux imbriqués compris).
func passerValeur(dec *json.Decoder) error {
	n := 0
	for {
		tok, err := dec.Token()
		if err != nil {
			return err
		}
		switch tok {
		case json.Delim('{'), json.Delim('['):
			n++
		case json.Delim('}'), json.Delim(']'):
			n--
		}
		if n == 0 {
			return nil
		}
	}
}

// jsonFields : nom JSON exact → type, pour les champs exportés d'une structure.
func jsonFields(t reflect.Type) map[string]reflect.Type {
	m := map[string]reflect.Type{}
	for i := 0; i < t.NumField(); i++ {
		f := t.Field(i)
		if !f.IsExported() {
			continue
		}
		name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
		if name == "-" {
			continue
		}
		if name == "" {
			name = f.Name
		}
		m[name] = f.Type
	}
	return m
}

// segNum : numéro de segment en chiffres décimaux canoniques (pas de signe ni de zéro initial).
func segNum(s string) (int, error) {
	if len(s) == 0 || len(s) > 4 || (len(s) > 1 && s[0] == '0') {
		return 0, errBadRequest
	}
	n := 0
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return 0, errBadRequest
		}
		n = n*10 + int(s[i]-'0')
	}
	return n, nil
}

func withIP(r *http.Request, ip netip.Addr) *http.Request {
	return r.WithContext(context.WithValue(r.Context(), ctxIP{}, ip))
}

func ipOf(r *http.Request) netip.Addr {
	ip, _ := r.Context().Value(ctxIP{}).(netip.Addr)
	return ip
}
