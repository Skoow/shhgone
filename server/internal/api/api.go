// Package api expose l'API HTTP de Shhdrop (spec §8) et pose les en-têtes de sécurité (§10).
//
// Aucun journal d'accès : rien de la requête (adresse, chemin, en-têtes, corps) n'est
// jamais écrit. Les secrets arrivent en base64url sans bourrage, dans des en-têtes ou le
// corps, jamais dans l'URL. Toute clé inconnue, partage expiré, détruit ou inexistant
// donne la même réponse 404 {"error":"not_found"}.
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
	"slices"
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
	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/salon"
	"github.com/skoow/shhdrop/server/internal/segments"
	"github.com/skoow/shhdrop/server/internal/share"
	"github.com/skoow/shhdrop/server/internal/token"
	"github.com/skoow/shhdrop/server/internal/usage"
)

const (
	maxJSON = 4 << 10
	// maxFinalizeJSON : finalize d'un brouillon, avec le manifeste chiffré (65 552 octets en
	// base64url, 87 403 caractères) et l'en-tête.
	maxFinalizeJSON = 96 << 10
	captchaTTL      = 10 * time.Minute // durée du jeton shown_at (= celle du défi ALTCHA)
	// downloadTTL : durée du jeton de téléchargement, qui n'est plus plafonnée à expires_at :
	// elle borne la grâce d'une ouverture active après l'échéance (spec §41.8).
	downloadTTL   = 6 * time.Hour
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
	// Par envoi (jeton d'envoi) et par ouverture (partage, n° d'ouverture).
	// Le site envoie au plus 3 segments à la fois par brouillon (web/src/transfer/draft.ts :
	// PUT_IN_FLIGHT, ou 2 petits éléments d'une plage chacun) et lit au plus 4 segments à la
	// fois par ouverture (segments.ts : le segment demandé et READ_AHEAD = 3 d'avance, D42-50) :
	// une place de plus laisse celle d'un nouvel essai pendant qu'une requête coupée finit côté
	// serveur. Une même ouverture ou un même envoi ne prend donc jamais toutes les places d'une
	// connexion (16 et 8).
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
	// Surveillances tenues (GET /api/shares/watch, spec §41.8) : 25 s au plus, 2 par
	// connexion, 256 au total par défaut (Capacity.Watches ; pas de borne propre au /48 : la
	// spécification n'en fixe pas).
	watchHold              = 25 * time.Second
	watchTotal, watchPer64 = 256, 2
	// manageParts : les surveillances de « Mes partages » (POST /api/manage/watch) ont leur
	// propre réserve, du quart de Capacity.Watches (au moins 1), mêmes bornes par connexion :
	// une page « Mes partages » ne prend plus la place d'un destinataire, ni l'inverse (revue
	// finale). Le quart : une seule surveillance par page ouverte d'un expéditeur, et
	// nofile / 32 descripteurs au plus en plus de ceux des autres catégories (config.Capacity).
	manageParts = 4
	// reportsAlert : signalements dans l'heure à partir desquels /healthz lève l'alerte (§15.2),
	// venus d'au moins reportsConnexions connexions distinctes (campagne d'essais du 6 décembre,
	// ROBUSTESSE-16 : une seule personne ne déclenche plus l'alerte en signalant ses propres
	// partages).
	reportsAlert      = 5
	reportsConnexions = 3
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
// (dlTotal, ulTotal, watchTotal, wsTotal, telephonesTotal).
type Capacity struct {
	Uploads, Downloads, Watches, WebSockets, Telephones int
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
		Watches: def(c.Watches, watchTotal), WebSockets: def(c.WebSockets, wsTotal),
		Telephones: def(c.Telephones, telephonesTotal)}
}

// perWindow : octets exigés par tranche (au moins 1).
func (t transfers) perWindow() int64 {
	return max(1, t.minRate*int64(t.window)/int64(time.Second))
}

// pacer : débit minimal d'un transfert. Chaque tranche de window doit transférer au moins min
// octets : l'échéance de la connexion (lecture ou écriture) est repoussée d'une tranche à
// chaque fois que min octets sont passés ; sinon elle tombe et la connexion est coupée.
// stop pose une échéance définitive (révocation), que plus rien ne repousse.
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
	svc         *share.Service
	sig         *token.Signer
	lim         *limits.Limiter
	cap         *captcha.Captcha
	behindProxy bool
	proxies     []netip.Prefix
	xfer        transfers
	dlTTL       time.Duration // durée des jetons de téléchargement
	watchSlots  *limits.Slots // surveillances tenues des destinataires (GET /api/shares/watch)
	manageSlots *limits.Slots // surveillances tenues de « Mes partages » (POST /api/manage/watch)
	wsSlots     *limits.Slots // WebSocket du salon ouverts
	// connexionsAnonymes : WebSocket anonymes ouverts (boîtes), à part des places du
	// salon.
	connexionsAnonymes *limits.Slots
	// salons : gestionnaire du salon (nil : salon désactivé), pour validSegmentToken.
	salons *salon.Manager
	// wait : attente d'une surveillance (minuterie ; remplacée par les tests) ; stop la libère.
	wait    func(time.Duration) (c <-chan time.Time, stop func() bool)
	reports reportCounter
	// usage : compteurs d'usage (un entier chacun, sans clé), lus par le tableau de bord.
	usage *usage.Counters
	// latences : temps de réponse de l'API sur la dernière heure (mesurer), en mémoire.
	latences *usage.Latences
	// jetons : jetons anonymes des partages payants (SHH_PAIEMENT=1), sinon nil : un en-tête
	// PrivateToken est alors refusé (400).
	jetons *paiement.Jetons
	// maint : maintenance annoncée (deploy/maintenance.sh, D42-32) ; nil : jamais de maintenance.
	maint *maintenance.Suivi
	// offres : services ouverts (GET /api/status), fixés par newHandler.
	offres offres
	// paiementSvc : service du paiement (SHH_PAIEMENT=1), sinon nil ; « paiement » de
	// GET /api/status lu à chaque requête (vente possible, ventes suspendues).
	paiementSvc *paiement.Service
	// versionMin : version minimale de l'app (apps.go) ; zéro : aucune exigence.
	versionMin [3]int
}

// reportCounter : signalements de l'heure en cours, un seul entier sans identifiant, remis à
// zéro chaque heure (spec §9.5, §36 S21) ; exposé seulement en booléen sur /healthz local.
// Connexions distinctes de l'heure (ROBUSTESSE-16) : clés pseudonymisées du jour
// (limits.Connexion, jamais l'adresse), en mémoire seulement, oubliées à l'heure suivante ;
// deux clés qui partagent une partie (« aujourd'hui|hier ») sont la même connexion. Clé vide
// (aucune connexion connue) : comptée à part à chaque fois.
type reportCounter struct {
	mu         sync.Mutex
	hour       int64
	n          int
	connexions [][]string
}

func (c *reportCounter) add(now time.Time, qui string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if h := now.Unix() / 3600; h != c.hour {
		c.hour, c.n, c.connexions = h, 0, nil
	}
	c.n++
	parts := strings.Split(qui, "|")
	if qui != "" {
		for _, connue := range c.connexions {
			for _, p := range parts {
				if slices.Contains(connue, p) {
					return
				}
			}
		}
	}
	c.connexions = append(c.connexions, parts)
}

func (c *reportCounter) alert(now time.Time) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return now.Unix()/3600 == c.hour && c.n >= reportsAlert && len(c.connexions) >= reportsConnexions
}

func timerWait(d time.Duration) (<-chan time.Time, func() bool) {
	t := time.NewTimer(d)
	return t.C, t.Stop
}

func newServerCap(svc *share.Service, sig *token.Signer, lim *limits.Limiter, capt *captcha.Captcha,
	behindProxy bool, proxies []netip.Prefix, c Capacity) *server {
	c = c.withDefaults()
	s := &server{svc: svc, sig: sig, lim: lim, cap: capt, behindProxy: behindProxy, proxies: proxies,
		xfer: transfersFor(c), dlTTL: downloadTTL, watchSlots: limits.NewFairSlots(c.Watches, watchPer64, c.Watches),
		manageSlots: limits.NewFairSlots(max(1, c.Watches/manageParts), watchPer64, max(1, c.Watches/manageParts)),
		wsSlots:     limits.NewFairSlots(c.WebSockets, wsPer64, wsPer48),
		connexionsAnonymes: limits.NewFairSlots(c.Telephones, limits.ConnexionsAnonymesPer64,
			limits.ConnexionsAnonymesPer48),
		wait: timerWait, usage: &usage.Counters{}, latences: &usage.Latences{}}
	if svc != nil {
		s.latences.Now = svc.Now
	}
	return s
}

type ctxIP struct{}

// Probes : lectures agrégées pour le tableau de bord d'administration ; jamais servies par
// une route publique.
type Probes struct {
	// Alert : alerte des signalements (le même booléen que /healthz : au moins 5 dans
	// l'heure en cours, spec §15.2, §36 S21). Jamais le nombre.
	Alert func() bool
	// Usage : compteurs d'usage depuis le démarrage.
	Usage func() usage.Snapshot
	// Uploads, Downloads : envois et lectures de segments en cours, et le plus haut atteint.
	Uploads, Downloads func() (enCours, pic int)
	// PicsFenetre : plus hauts envois et lectures simultanés depuis l'appel précédent (pic du
	// jour de l'historique quotidien, D42-57) ; un seul lecteur, une fois par minute.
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
// sal : réglages du salon ; valeur zéro = salon désactivé. capa : places du serveur.
func NewWithProbes(svc *share.Service, sig *token.Signer, lim *limits.Limiter, capt *captcha.Captcha,
	static http.Handler, behindProxy bool, proxies []netip.Prefix, sal Salons, capa Capacity) (http.Handler, Probes) {
	s := newServerCap(svc, sig, lim, capt, behindProxy, proxies, capa)
	return newHandler(s, static, sal), Probes{
		Alert:       func() bool { return s.reports.alert(s.svc.Now()) },
		Usage:       s.usage.Snapshot,
		Uploads:     s.xfer.ul.InUse,
		Downloads:   s.xfer.dl.InUse,
		PicsFenetre: func() (int, int) { return s.xfer.ul.PicFenetre(), s.xfer.dl.PicFenetre() },
		Latences:    s.latences.Lire,
		Maintenance: s.etatMaintenance,
	}
}

// Salons : réglages du salon. Valeur zéro : salon désactivé (aucune route, CSP inchangée).
// Origin : origine publique du site (config.Config.Origin), donnée seulement si SHH_SALONS=1 ou
// SHH_COMPTES=1 (WebSocket du salon et des boîtes).
// M : gestionnaire des salons ; nil → aucune route /api/rooms/* ni /api/account/rooms* (même
// 404 qu'une route inconnue). Les quotas du salon restent dans cette couche (limiteur lim passé
// à NewWithProbes).
//
// Comptes : service du compte (SHH_COMPTES=1, sans lien avec SHH_SALONS) ; nil → aucune route
// /api/account/* (même 404 qu'une route inconnue).
//
// Paiement : service du paiement (SHH_PAIEMENT=1, conception du paiement §10) ; nil → aucune
// route /api/payment/* (même 404 qu'une route inconnue). Rangé ici pour garder la signature de
// NewWithProbes ; indépendant du salon et du compte.
type Salons struct {
	Origin string
	// Turn : relais des appels (SHH_TURN_URLS, SHH_TURN_SECRET_FILE), du salon et de la
	// messagerie ; URLs vide : pas d'appels (aucune route /api/rooms/call, `calls: false`, aucun
	// identifiant donné par le WebSocket des boîtes).
	Turn    Turn
	M       *salon.Manager
	Comptes *compte.Service
	// Annuaire : annuaire de la messagerie (SHH_COMPTES=1, sur comptes.db) ; nil, ou sans
	// Comptes : aucune route /api/directory/* (même 404 qu'une route inconnue).
	Annuaire *annuaire.Service
	// Boites : boîtes de conversation (SHH_COMPTES=1, messagerie.db) ; nil, ou sans Comptes :
	// aucun WebSocket /api/boxes/ws (même 404 qu'une route inconnue).
	Boites *boites.Service
	// Fichiers : fichiers de la messagerie ouverts (SHH_FICHIERS=1).
	Fichiers bool
	Paiement *paiement.Service
	// Apps : fichiers d'association des apps natives (apps.go) ; vides : non servis.
	Apps Apps
	// AppVersionMin : version minimale de l'app (SHH_APP_VERSION_MIN, apps.go) ; zéro : aucune.
	AppVersionMin [3]int
	// Maintenance : annonce d'une maintenance programmée (maintenance.go de ce paquet) ; nil :
	// aucune (GET /api/status répond toujours, sans maintenance).
	Maintenance *maintenance.Suivi
}

func newHandler(s *server, static http.Handler, sal Salons) http.Handler {
	api := http.NewServeMux()
	s.maint = sal.Maintenance
	s.paiementSvc = sal.Paiement
	s.versionMin = sal.AppVersionMin
	s.offres = offres{salons: sal.M != nil, compte: sal.Comptes != nil, paiement: sal.Paiement != nil,
		// Comme « calls » à l'entrée (salonAPI.appels) : relais seulement, paiement ouvert ou non
		// (appels gratuits, D42-66 ; exiger le paiement fermait les appels en production, 10 décembre).
		// Relais et de quoi appeler : un salon, ou la messagerie (identifiants donnés par le
		// WebSocket des boîtes).
		appels: sal.Turn.actif() && (sal.M != nil || sal.Comptes != nil && sal.Boites != nil)}
	api.HandleFunc("GET /api/status", s.etatService)
	api.HandleFunc("GET /api/captcha", s.captcha)
	api.HandleFunc("GET /api/shares/day-left", s.dayLeft)
	api.HandleFunc("POST /api/shares", s.create)
	// Aucun identifiant dans les chemins (spec §29.8, §32) : le partage est désigné par un
	// jeton signé (envoi, lecture), par K_accès (meta, unlock, destroy) ou par S_gestion.
	api.HandleFunc("PUT /api/shares/segments/{n}", s.putSegment)
	api.HandleFunc("POST /api/shares/finalize", s.finalize)
	api.HandleFunc("POST /api/shares/grow", s.grow)
	api.HandleFunc("POST /api/shares/pay", s.pay)
	api.HandleFunc("POST /api/shares/erase", s.erase)
	api.HandleFunc("POST /api/shares/keep", s.keep)
	api.HandleFunc("GET /api/shares/meta", s.meta)
	api.HandleFunc("POST /api/shares/unlock", s.unlock)
	api.HandleFunc("GET /api/shares/segments/{n}", s.getSegment)
	api.HandleFunc("/api/shares/segments/{n}", methodNotAllowed)
	api.HandleFunc("POST /api/shares/done", s.done)
	api.HandleFunc("POST /api/shares/destroy", s.destroy)
	api.HandleFunc("GET /api/shares/watch", s.watch)
	api.HandleFunc("GET /api/manage/status", s.manageStatus)
	api.HandleFunc("POST /api/manage/watch", s.manageSurveiller)
	api.HandleFunc("POST /api/manage/destroy", s.manageDestroy)
	api.HandleFunc("POST /api/manage/resume", s.manageResume)
	// Salon (SHH_SALONS=1) : sans gestionnaire, aucune route /api/rooms/* (404 uniforme).
	s.salons = sal.M
	// Jetons anonymes posés avant les routes du salon : les appels en dépendent (réservés aux
	// offres payantes, handlers_salon_appel.go).
	if sal.Paiement != nil {
		s.jetons = sal.Paiement.Jetons()
	}
	if sal.M != nil {
		salonAPI{server: s, m: sal.M, origin: sal.Origin, comptes: sal.Comptes, turn: sal.Turn}.routes(api)
	}
	if sal.Comptes != nil {
		c := compteAPI{server: s, c: sal.Comptes}
		c.routes(api)
		if sal.M != nil {
			c.routesSalons(api)
		}
		if sal.Annuaire != nil {
			annuaireAPI{server: s, c: sal.Comptes, a: sal.Annuaire}.routes(api)
		}
		if sal.Boites != nil {
			boitesAPI{server: s, b: sal.Boites, origin: sal.Origin, turn: sal.Turn, fichiers: sal.Fichiers}.routes(api)
		}
	}
	if sal.Paiement != nil {
		paiementAPI{server: s, p: sal.Paiement, comptes: sal.Comptes}.routes(api)
	} else {
		// Paiement fermé : l'offre répond 200 « aucun moyen » plutôt qu'une 404 que le
		// navigateur affichait en erreur dans la console. Rien d'autre.
		api.HandleFunc("GET /api/payment", paiementFerme)
	}
	api.HandleFunc("/api/", notFoundAPI)

	root := http.NewServeMux()
	root.HandleFunc("GET /healthz", s.healthz)
	root.HandleFunc("GET /healthz/admin", s.etatLocal(sal.Comptes, sal.Paiement))
	routesApps(root, sal.Apps)
	routeSecurityTxt(root, sal.Origin)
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
			writeRetry(w, http.StatusTooManyRequests, "rate", time.Duration(60-s.svc.Now().Unix()%60)*time.Second)
			return
		}
		static.ServeHTTP(w, r)
	}))
	return withHeaders(cspFor(sal.Origin), recoverPanic(bornerCorps(root)))
}

func notFoundAPI(w http.ResponseWriter, _ *http.Request) {
	writeErr(w, http.StatusNotFound, "not_found")
}

// methodNotAllowed : routes des segments (partages, pièces du salon) appelées par une autre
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
// à gros corps repoussent l'échéance (lecture JSON selon le plafond, débit minimal des segments,
// webhook). Sans corps, aucune échéance : elle annulerait le contexte d'un gestionnaire plus long.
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
		webhook := isWebhook(r)
		// Requête d'un autre site (Sec-Fetch-Site posé par le navigateur, jamais par un
		// script) : refusée avant le limiteur, pour qu'un site tiers ne puisse pas faire
		// consommer les quotas d'une adresse partagée par des POST « simples » (sans
		// préflight). Sans l'en-tête (apps, curl, Caddy qui le retire) : rien ne change ; le
		// type de contenu exigé des corps JSON (jsonType) couvre alors ce cas. Webhooks : appelés
		// par le prestataire, pas par un navigateur.
		if !webhook && crossSite(r) {
			writeErr(w, http.StatusForbidden, "cross_site")
			return
		}
		allowed := false
		switch {
		case webhook:
			allowed = s.lim.AllowWebhook(ip)
		case s.validSegmentToken(r):
			allowed = s.lim.AllowSegment(ip)
		default:
			allowed = s.lim.AllowRequest(ip)
		}
		if !allowed {
			s.usage.RefusDebit()
			// Fenêtre fixe alignée sur la minute (limits.AllowRequest). Code propre « rate »
			// (décision du propriétaire du 7 décembre) : le site dit « Trop de requêtes depuis
			// votre connexion », pas une limite d'offre ni une tentative ; les webhooks gardent
			// « limit » (prestataire, aucun écran).
			e := "rate"
			if webhook {
				e = "limit"
			}
			writeRetry(w, http.StatusTooManyRequests, e, time.Duration(60-s.svc.Now().Unix()%60)*time.Second)
			return
		}
		if s.versionRefusee(r) {
			writeErr(w, http.StatusForbidden, "app_outdated")
			return
		}
		r.Header.Del("X-Shh-Client-IP") // plus aucune lecture en aval
		next.ServeHTTP(w, withIP(r, ip))
	})
}

// mesurer (tableau de bord, D42-57) : réponses 5xx comptées (un entier, sans route ni
// adresse) ; une 503 (busy, gratuit_sature, frozen, maintenance : refus de capacité ou décision
// de l'exploitant) est comptée à part, jamais comme une erreur serveur (ROBUSTESSE-5) et temps de réponse des requêtes courtes notés (usage.Latences). Les WebSocket
// (salon, boîtes) ne sont pas enveloppés : leur mise à niveau prend la connexion du ResponseWriter
// d'origine.
// Les flux longs (segments, surveillances) sont comptés pour leurs erreurs, pas pour leur
// durée, qui dépend du débit ou de l'attente du client.
func (s *server) mesurer(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/rooms/ws" || r.URL.Path == "/api/boxes/ws" {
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
		if !long(r.URL.Path) {
			s.latences.Noter(time.Since(debut))
		}
	})
}

// groupe : groupe fixe d'une route pour les erreurs 5xx (usage.Groupe*), jamais le chemin
// lui-même.
func groupe(p string) int {
	switch {
	case strings.HasPrefix(p, "/api/shares/"), p == "/api/shares", strings.HasPrefix(p, "/api/manage/"):
		return usage.GroupePartages
	case strings.HasPrefix(p, "/api/rooms/"), p == "/api/rooms":
		return usage.GroupeSalons
	case strings.HasPrefix(p, "/api/account/"), p == "/api/account":
		return usage.GroupeCompte
	case strings.HasPrefix(p, "/api/payment/"), p == "/api/payment":
		return usage.GroupePaiement
	}
	return usage.GroupeAutres
}

// long : route dont la durée ne mesure pas le serveur (transfert de segments, surveillance
// tenue jusqu'à un événement).
func long(p string) bool {
	return strings.Contains(p, "/segments/") || p == "/api/shares/watch" || p == "/api/manage/watch"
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

// isWebhook : webhook de paiement (POST /api/payment/webhook/{nom}), limité à part
// (AllowWebhook), sans contrôle de Sec-Fetch-Site.
func isWebhook(r *http.Request) bool {
	return r.Method == http.MethodPost && strings.HasPrefix(r.URL.Path, "/api/payment/webhook/")
}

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

// validSegmentToken : requête de segment (PUT avec jeton d'envoi, GET avec jeton de
// téléchargement) ou surveillance (GET /api/shares/watch, hors de la limite des requêtes par minute,
// spec §41.8) dont le jeton est signé et non expiré ; salon actif : segment de pièce (PUT avec
// jeton d'envoi de pièce, GET avec un X-Shh-Membre valable) ; segment d'un fichier de la
// messagerie (jetons FichierEnvoi, FichierLecture). Ces requêtes ont leur propre
// limite (SegmentsPerMin) ; l'état du partage ou de la pièce est revérifié ensuite.
func (s *server) validSegmentToken(r *http.Request) bool {
	if n, ok := strings.CutPrefix(r.URL.Path, "/api/rooms/attachments/segments/"); ok {
		return s.validPieceSegment(r, n) // handlers_salon_pieces.go
	}
	var kind byte
	if r.URL.Path == "/api/shares/watch" && r.Method == http.MethodGet {
		kind = token.Download
	} else {
		envoi, lecture := token.Upload, token.Download
		n, ok := strings.CutPrefix(r.URL.Path, "/api/shares/segments/")
		if !ok {
			envoi, lecture = token.FichierEnvoi, token.FichierLecture
			n, ok = strings.CutPrefix(r.URL.Path, "/api/boxes/files/segments/")
		}
		if !ok || n == "" || strings.Contains(n, "/") {
			return false
		}
		switch r.Method {
		case http.MethodPut:
			kind = envoi
		case http.MethodGet:
			kind = lecture
		default:
			return false
		}
	}
	tok, err := bearer(r)
	if err != nil {
		return false
	}
	_, _, err = s.sig.Subject(tok, kind)
	return err == nil
}

// healthz : santé, pour les appels locaux directs seulement (spec §8). Une requête
// relayée par Caddy (porteuse de X-Shh-Client-IP) ou distante reçoit 404. Non limité.
// reports_alert : au moins 5 signalements dans l'heure en cours, venus d'au moins 3 connexions
// (spec §15.2, §36 S21, ROBUSTESSE-16) ; salon_signale : au moins un salon vivant signalé par
// au moins la moitié de ses participants (décision du propriétaire du 14 décembre), ou en
// catégorie grave ; salon_signale_grave : au moins un salon vivant signalé en catégorie 1
// (terrorisme) ou 2 (abus sexuels sur mineurs), dès le premier signalement (décision du
// propriétaire du 6 décembre, campagne d'essais, n° 1 : deploy/alerte.sh en fait un e-mail,
// « URGENT » pour les catégories graves). Avec un salon
// signalé (décision du propriétaire du 14 décembre, détails de l'e-mail) : salons_signales, leur
// nombre ; salon_fin, la fin la plus proche (secondes Unix, au quart d'heure comme l'échéance
// du salon) ; salon_categories, les signalements par catégorie (indice = code − 1), sommés sur
// ces salons ; salons_dossiers, un entier qui change à chaque nouveau dossier (salon.Manager.Dossiers),
// à comparer par « différent » d'un passage à l'autre. refus_debit, refus_capacite : requêtes
// refusées par une limite par adresse et réponses 503 depuis le démarrage (usage.Snapshot ;
// deploy/alerte.sh alerte quand ils montent vite). Aucun identifiant, aucun contenu.
func (s *server) healthz(w http.ResponseWriter, r *http.Request) {
	if !appelLocal(r) {
		writeErr(w, http.StatusNotFound, "not_found")
		return
	}
	sg, u := s.salonsSignales(), s.usage.Snapshot()
	writeJSON(w, http.StatusOK, struct {
		OK         bool                     `json:"ok"`
		Alert      bool                     `json:"reports_alert"`
		Salon      bool                     `json:"salon_signale"`
		Grave      bool                     `json:"salon_signale_grave"`
		Nombre     int                      `json:"salons_signales,omitempty"`
		Dossiers   int64                    `json:"salons_dossiers,omitempty"`
		Fin        int64                    `json:"salon_fin,omitempty"`
		Categories *[salon.NbCategories]int `json:"salon_categories,omitempty"`
		Debit      int64                    `json:"refus_debit"`
		Capacite   int64                    `json:"refus_capacite"`
	}{true, s.reports.alert(s.svc.Now()), sg.nombre > 0, sg.grave, sg.nombre, sg.dossiers, sg.fin, sg.categories,
		u.RefusDebit, u.RefusCapacite})
}

// signalesResume : salons vivants signalés (aucun identifiant) : nombre, au moins un en
// catégorie grave (1 ou 2), dossiers ouverts, fin la plus proche (secondes Unix) et signalements par catégorie
// sommés (nil sans salon signalé).
type signalesResume struct {
	nombre     int
	dossiers   int64
	grave      bool
	fin        int64
	categories *[salon.NbCategories]int
}

// salonsSignales : résumé des salons vivants signalés par au moins la moitié de leurs
// participants, ou en catégorie grave (salon.SalonSignale.Recu). Salon désactivé : vide.
func (s *server) salonsSignales() (r signalesResume) {
	if s.salons == nil {
		return r
	}
	for _, sg := range s.salons.Signalements() {
		if !sg.Recu() {
			continue // moins de la moitié des participants (salon.SalonSignale.Recu)
		}
		if r.categories == nil {
			r.categories = new([salon.NbCategories]int)
		}
		r.nombre++
		r.grave = r.grave || salon.CategorieGrave(sg.Categories)
		if f := sg.Expire.Unix(); r.fin == 0 || f < r.fin {
			r.fin = f
		}
		for i, n := range sg.Categories {
			r.categories[i] += n
		}
	}
	if r.nombre > 0 {
		r.dossiers = s.salons.Dossiers()
	}
	return r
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
func (s *server) slot(w http.ResponseWriter, r *http.Request, sl *limits.Slots) (release func(), ok bool) {
	k64, k48 := s.lim.Key(ipOf(r))
	release, err := sl.Acquire(k64, k48)
	switch {
	case errors.Is(err, limits.ErrBusy):
		writeRetry(w, http.StatusServiceUnavailable, "busy", slotRetry)
	case err != nil:
		writeLimit(w, slotRetry)
	}
	return release, err == nil
}

// xferSlot : place de la clé key (envoi ou ouverture, dans per), puis slot. Un refus par clé
// (429) ne prend aucune place du serveur.
func (s *server) xferSlot(w http.ResponseWriter, r *http.Request, per *limits.Keyed, key string, sl *limits.Slots) (release func(), ok bool) {
	relKey, err := per.Acquire(key)
	if err != nil {
		writeLimit(w, slotRetry)
		return nil, false
	}
	rel, ok := s.slot(w, r, sl)
	if !ok {
		relKey()
		return nil, false
	}
	return func() { rel(); relKey() }, true
}

// fail traduit une erreur du service ; toute erreur inattendue → 500 sans détail.
func fail(w http.ResponseWriter, err error) {
	var bp *share.BadPassword
	var np *share.NonPaye
	var bl *share.Bloque
	switch {
	case errors.As(err, &bl) && bl != nil:
		// Décision du propriétaire du 6 décembre 2026 (campagne d'essais, n° 22) : cette connexion
		// a fait share.EssaisParConnexion essais faux sur ce partage ; elle est bloquée pour lui (le partage reste ouvert
		// aux autres). 403 : aucun client ne doit réessayer seul ; le délai est dans le corps.
		writeJSON(w, http.StatusForbidden, struct {
			Error string `json:"error"`
			Retry int64  `json:"retry_after_s"`
		}{"attempts", max(1, int64(math.Ceil(bl.Attente.Seconds())))})
	case errors.As(err, &np) && np != nil:
		// D42-85 : segment au-delà des jetons payés de l'envoi (POST /api/shares/pay d'abord).
		writeJSON(w, http.StatusPaymentRequired, struct {
			Error  string `json:"error"`
			Manque int    `json:"manque"`
		}{"jetons", np.Manque})
	case errors.As(err, &bp) && bp.AttemptsLeft > 0:
		writeJSON(w, http.StatusForbidden, struct {
			Error string `json:"error"`
			Left  int    `json:"attempts_left"`
		}{"bad_password", bp.AttemptsLeft})
	case errors.Is(err, share.ErrGone):
		// Seulement derrière un jeton signé valide (segment, done, watch) : spec §41.8.
		writeErr(w, http.StatusGone, "gone")
	case errors.As(err, &bp), errors.Is(err, share.ErrNotFound), errors.Is(err, token.ErrInvalid):
		// Filet des 50 essais faux au total : le partage est supprimé, réponse « introuvable »
		// uniforme (l'expéditeur en lit la cause par son lien de gestion).
		writeErr(w, http.StatusNotFound, "not_found")
	case errors.Is(err, share.ErrBadSegment), errors.Is(err, share.ErrBadRequest), errors.Is(err, errBadRequest),
		errors.Is(err, captcha.ErrInvalid):
		writeErr(w, http.StatusBadRequest, "bad_request")
	case errors.Is(err, share.ErrBusy):
		writeRetry(w, http.StatusServiceUnavailable, "busy", slotRetry)
	case errors.Is(err, share.ErrIncomplete):
		writeErr(w, http.StatusConflict, "incomplete")
	case errors.Is(err, share.ErrGratuitSature):
		// D42-104 : part gratuite du stockage pleine ; le payant reste servi.
		writeErr(w, http.StatusServiceUnavailable, "gratuit_sature")
	case errors.Is(err, share.ErrFull):
		writeErr(w, http.StatusInsufficientStorage, "full")
	case errors.Is(err, share.ErrGrantInvalid):
		writeErr(w, http.StatusConflict, "grant_invalid")
	case errors.Is(err, share.ErrStillOpen):
		writeErr(w, http.StatusConflict, "still_open")
	case errors.Is(err, share.ErrReopenLimit):
		// Définitif pour cette ouverture (campagne d'essais, ROBUSTESSE-10) : 403 sans délai,
		// comme egress_limit ; 429 laissait croire à un client générique qu'il suffisait d'attendre.
		writeErr(w, http.StatusForbidden, "reopen_limit")
	case errors.Is(err, share.ErrBudget):
		// Le budget de lecture d'une ouverture ne se recharge pas (ROBUSTESSE-10) : 403, sans délai.
		writeErr(w, http.StatusForbidden, "budget")
	case errors.Is(err, share.ErrEgressLimit):
		// Plafond de sortie du partage (SHH_SHARE_EGRESS_MAX) : définitif, aucun délai utile.
		// Seulement derrière le mot de passe (unlock) ou un jeton signé (segment).
		writeErr(w, http.StatusForbidden, "egress_limit")
	case errors.Is(err, share.ErrFrozen):
		writeErr(w, http.StatusServiceUnavailable, "frozen")
	default:
		writeErr(w, http.StatusInternalServerError, "internal")
	}
}

var errBadRequest = errors.New("format invalide")

// errInterne : erreur de programmation (readJSONMax sans pointeur) ; fail et failSalon la
// traduisent en 500 internal, sans détail.
var errInterne = errors.New("erreur interne")

// secret décode strictement une valeur base64url sans bourrage de n octets
// (longueur exacte en caractères, ni \r ni \n : share.DecodeB64).
func secret(s string, n int) ([]byte, error) {
	b, err := share.DecodeB64(s, n)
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

// readJSONMax : readJSON avec un plafond de corps choisi (finalize d'un brouillon porte le
// morceau chiffré du manifeste, spec §41.14).
func readJSONMax(w http.ResponseWriter, r *http.Request, v any, max int64) error {
	// v : pointeur non nul exigé par Decode ; autre chose est une erreur de programmation :
	// erreur interne (500 sans détail), jamais une panique.
	if t := reflect.TypeOf(v); t == nil || t.Kind() != reflect.Pointer || reflect.ValueOf(v).IsNil() {
		return errInterne
	}
	if !jsonType(r) {
		return errBadRequest
	}
	// Échéance de lecture du corps : un corps de quelques Kio envoyé au goutte-à-goutte
	// tenait sinon sa connexion jusqu'à ReadTimeout (300 s). Sans connexion réelle (tests
	// en mémoire) : sans effet. net/http repose ses délais à la requête suivante de la même
	// connexion.
	rc := http.NewResponseController(w)
	if err := rc.SetReadDeadline(time.Now().Add(echeanceLecture(max))); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return errBadRequest
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, max))
	if err != nil {
		return errBadRequest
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

// jsonReadTimeout : temps de base laissé pour lire un corps JSON ; variable pour les tests.
var jsonReadTimeout = 10 * time.Second

// echeanceLecture : temps laissé pour lire un corps JSON de max octets au plus :
// jsonReadTimeout, plus le plafond lu au débit minimal des transferts (xferMinRate, 16 Kio/s).
// 4 Kio : ≈ 10 s ; 96 Kio (finalize) : 16 s ; 384 Kio (coffre) : 34 s ; 1 Mio (inscription) :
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

// paiementFerme : GET /api/payment quand le paiement n'est pas ouvert : même forme que
// l'offre, sans moyen, vente « bientot » ; le site la lit comme « paiement fermé ».
func paiementFerme(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, struct {
		V       int      `json:"v"`
		Moyens  []string `json:"moyens"`
		Vente   string   `json:"vente"`
		Bientot []string `json:"bientot"`
	}{1, []string{}, venteDe(nil), []string{}})
}
