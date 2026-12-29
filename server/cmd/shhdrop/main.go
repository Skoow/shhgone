package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"runtime/debug"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/api"
	"github.com/skoow/shhdrop/server/internal/attestation"
	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/captcha"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/janitor"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/maintenance"
	"github.com/skoow/shhdrop/server/internal/salon"
	"github.com/skoow/shhdrop/server/internal/share"
	"github.com/skoow/shhdrop/server/internal/store"
	"github.com/skoow/shhdrop/server/internal/telephone"
	"github.com/skoow/shhdrop/server/internal/token"
)

func main() {
	// Une panique non rattrapée n'écrit aucune pile ni valeur sur stderr (journaux) : une
	// variable locale peut contenir un identifiant de partage ou un jeton (audit du 5 décembre).
	debug.SetTraceback("none")
	os.Exit(runCmd(os.Args, os.Stdout, os.Stderr))
}

// serveFn : serve (variable pour les tests).
var serveFn = serve

// runCmd : commande args[1]. Rien de ce que le programme ne maîtrise pas n'est recopié sur
// stderr : ni l'argument reçu (il peut contenir un lien collé par erreur), ni
// une erreur système (son chemin peut contenir l'identifiant interne d'un partage), voir
// publicMessage. Les erreurs de configuration (config.FromEnv) ne reprennent que les valeurs
// données par l'exploitant.
func runCmd(args []string, stdout, stderr io.Writer) int {
	if len(args) < 2 {
		fmt.Fprintln(stderr, "usage: shhdrop serve|admin")
		return 2
	}
	switch args[1] {
	case "help", "--help", "-h":
		fmt.Fprintln(stdout, "usage: shhdrop serve|admin")
		fmt.Fprint(stdout, aideAdmin)
		return 0
	case "serve":
		cfg, err := config.FromEnv()
		if err != nil {
			fmt.Fprintln(stderr, "erreur:", err)
			return 1
		}
		if cfg.SalonsCleFile != "" && !cfg.Salons {
			fmt.Fprintln(stderr, "attention: SHH_SALONS_CLE_FILE ignorée : salons coupés (SHH_SALONS), clé jamais lue")
		}
		ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
		err = serveFn(ctx, cfg, stdout)
		stop()
		if err != nil {
			fmt.Fprintln(stderr, "erreur:", publicMessage(err))
			return 1
		}
		return 0
	case "admin":
		// L'aide ne demande ni configuration ni dossier de données (ADMIN-13).
		if len(args) >= 3 && (args[2] == "help" || args[2] == "--help" || args[2] == "-h" || args[2] == "aide") {
			fmt.Fprint(stdout, aideAdmin)
			return 0
		}
		cfg, err := config.FromEnv()
		if err != nil {
			fmt.Fprintln(stderr, "erreur:", err)
			return 1
		}
		// Les commandes d'administration lisent le lien signalé (K_accès en mémoire) : même
		// durcissement que le serveur.
		if err := durcir(cfg); err != nil {
			fmt.Fprintln(stderr, "erreur:", publicMessage(err))
			return 1
		}
		return runAdmin(args[2:], cfg, os.Stdin, stdout, stderr)
	default:
		fmt.Fprintln(stderr, "commande inconnue ; usage: shhdrop serve|admin (aide : shhdrop help)")
		return 2
	}
}

// durcir : interdit core dump et lecture de /proc/<pid>/mem par un autre processus (clés en
// mémoire ; durcirProcessus, sans effet hors Linux).
// SHH_DISABLE_DUMPABLE_HARDENING=1, qui l'éteint pour le test « le serveur ne voit rien », est
// refusée en production (SHH_BEHIND_PROXY=1) : un fichier compose ajouté ne peut pas ouvrir
// cette porte sans que le serveur le dise.
func durcir(cfg config.Config) error {
	if cfg.BehindProxy && os.Getenv("SHH_DISABLE_DUMPABLE_HARDENING") == "1" {
		return shown("SHH_DISABLE_DUMPABLE_HARDENING=1 est réservée aux essais (elle rend la mémoire du serveur " +
			"lisible par un autre processus) : refusée avec SHH_BEHIND_PROXY=1 ; retirer cette variable")
	}
	durcirProcessus()
	return nil
}

// shownError : message écrit pour l'exploitant (règle de configuration, consigne), sûr à
// afficher : il ne reprend que des valeurs de la configuration, jamais une erreur système.
type shownError struct{ msg string }

func (e shownError) Error() string { return e.msg }

func shown(msg string) error { return shownError{msg} }

func shownf(format string, a ...any) error { return shownError{fmt.Sprintf(format, a...)} }

// publicMessage : texte d'une erreur pour stderr. Un message écrit pour l'exploitant
// (shownError, store.ErrNewerSchema, blob.ErrNoAllocate) est rendu tel quel ; toute autre
// erreur (système, base) est remplacée par un message fixe : son texte peut contenir un
// chemin de fichier de partage, donc un identifiant interne (spec §9.4, §36).
func publicMessage(err error) string {
	var s shownError
	switch {
	case errors.As(err, &s):
		return s.msg
	case errors.Is(err, store.ErrNewerSchema), errors.Is(err, store.ErrOldSchema), errors.Is(err, store.ErrSalonsPerimes),
		errors.Is(err, store.ErrCheckpointBusy),
		errors.Is(err, blob.ErrNoAllocate):
		return firstKnown(err).Error()
	}
	return "échec (erreur système, détail non affiché : il peut contenir un identifiant de partage)"
}

// firstKnown : l'erreur connue de publicMessage contenue dans err.
func firstKnown(err error) error {
	for _, k := range []error{store.ErrNewerSchema, store.ErrOldSchema, store.ErrSalonsPerimes, store.ErrCheckpointBusy,
		blob.ErrNoAllocate} {
		if errors.Is(err, k) {
			return k
		}
	}
	return err
}

func randomKey() ([]byte, error) {
	k := make([]byte, 32)
	_, err := rand.Read(k)
	return k, err
}

// placeholder : page d'attente tant que le site (web/dist) n'est pas fourni.
func placeholder() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		io.WriteString(w, "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><title>Shhgone</title><p>Shhgone</p></html>\n")
	})
}

// prepareDataDir : SHH_DATA_DIR (absolu, vérifié par config) est créé s'il n'existe pas.
// Un dossier existant doit être vide (premier démarrage) ou contenir shares.db et blobs/ :
// sinon c'est sans doute le dossier d'un autre programme (/var, $HOME…), dont tightenPerms
// forcerait les droits et dont Reconcile effacerait des fichiers.
func prepareDataDir(dir string) error {
	es, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return os.MkdirAll(dir, 0o700)
	}
	if err != nil {
		return fmt.Errorf("SHH_DATA_DIR %s : %w", dir, err)
	}
	// lost+found : dossier créé par mkfs à la racine d'un volume ext4 dédié ; ignoré ici.
	// Un simple fichier de ce nom, lui, n'est pas celui de mkfs.
	es = slices.DeleteFunc(es, func(e fs.DirEntry) bool { return e.Name() == "lost+found" && e.Type().IsDir() })
	if len(es) == 0 {
		return nil
	}
	db, err1 := os.Stat(filepath.Join(dir, "shares.db"))
	blobs, err2 := os.Stat(filepath.Join(dir, "blobs"))
	if err1 != nil || err2 != nil || !db.Mode().IsRegular() || !blobs.IsDir() {
		return shownf("SHH_DATA_DIR %s n'est pas vide et ne contient pas shares.db et blobs/ : refus "+
			"(dossier d'un autre programme ?) ; indiquer un dossier vide ou celui de Shhgone", dir)
	}
	return nil
}

// diskFree : espace libre du système de fichiers (variable pour les tests).
var diskFree = statfsFree

// storageMargin : place laissée libre au-delà de SHH_STORAGE_MAX (base, WAL, système).
const storageMargin = 1 << 30

// checkStorage : SHH_STORAGE_MAX doit tenir dans l'espace libre plus la place déjà
// réservée par les fichiers, moins 1 Gio de marge.
func checkStorage(dataDir string, max int64, used int64) error {
	free, err := diskFree(dataDir)
	if err != nil {
		return fmt.Errorf("espace disque de %s : %w", dataDir, err)
	}
	avail := free + uint64(used)
	if avail < storageMargin || uint64(max) > avail-storageMargin {
		return shownf("SHH_STORAGE_MAX (%d octets) dépasse l'espace utilisable de %s "+
			"(%d libres + %d déjà réservés − 1 Gio de marge) : réduire SHH_STORAGE_MAX ou agrandir le disque",
			max, dataDir, free, used)
	}
	return nil
}

// tightenPerms resserre les droits au démarrage, même sur un dossier ou une base
// créés auparavant avec des droits plus larges : dossiers 0700, base et annexes 0600.
// SQLite crée les fichiers -wal et -shm avec les droits de la base.
func tightenPerms(dataDir string) error {
	blobs := filepath.Join(dataDir, "blobs")
	if err := os.MkdirAll(blobs, 0o700); err != nil {
		return err
	}
	for _, d := range []string{dataDir, blobs} {
		if err := os.Chmod(d, 0o700); err != nil {
			return err
		}
	}
	db := filepath.Join(dataDir, "shares.db")
	for _, f := range []string{db, db + "-wal", db + "-shm"} {
		if err := os.Chmod(f, 0o600); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return nil
}

// salonsOf : ce que l'API sert, chaque fonction selon son interrupteur. m : gestionnaire des
// salons (SHH_SALONS=1, sinon nil : aucune de leurs routes). cpt : compte, annuaire et
// messagerie (SHH_COMPTES=1, sinon nil : aucune de leurs routes). turn : relais des appels du
// salon et de la messagerie. L'origine n'est donnée qu'avec un salon ou un compte (WebSocket) :
// sans eux, la CSP reste celle d'avant le salon, même si SHH_ORIGIN est posée.
func salonsOf(cfg config.Config, m *salon.Manager, cpt *comptes, turn api.Turn) api.Salons {
	s := api.Salons{M: m, Turn: turn, AppVersionMin: cfg.AppVersionMin,
		Apps: api.NouvellesApps(cfg.AppleAppIDs, cfg.AndroidPaquet, cfg.AndroidEmpreintes)}
	if cpt != nil {
		s.Comptes, s.Annuaire, s.Boites, s.Fichiers = cpt.svc, cpt.annuaire, cpt.boites, cfg.Fichiers
	}
	if cfg.Salons || cpt != nil {
		s.Origin = cfg.Origin
	}
	return s
}

// capacityOf : places du serveur (config.Capacity) données à l'API.
func capacityOf(cfg config.Config) api.Capacity {
	c := cfg.Capacity
	return api.Capacity{Uploads: c.Uploads, Downloads: c.Downloads, Watches: c.Watches, WebSockets: c.WebSockets,
		Telephones: c.Telephones}
}

// Dossiers du salon sous SHH_DATA_DIR : conversations et pièces (jamais blobs/, que
// janitor.Reconcile vide de ce qu'il n'y connaît pas).
const dirSalons, dirSalonPieces = "salons", "salon-pieces"

// dirFichiers : fichiers de la messagerie sous SHH_DATA_DIR (jamais blobs/, comme les pièces).
const dirFichiers = "fichiers"

// ouvrirFichiers : fichiers de la messagerie sous SHH_STORAGE_MAX, avec les partages et les salons
// (sm nil : sans salons). Ouverts même avec SHH_FICHIERS=0, pour effacer ceux déjà gardés.
func ouvrirFichiers(cfg config.Config, cpt *comptes, svc *share.Service, sm *salon.Manager, gate *blob.Gate) error {
	return cpt.boites.OuvrirFichiers(&blob.Store{Dir: filepath.Join(cfg.DataDir, dirFichiers), NoSparse: cfg.BehindProxy, Gate: gate},
		func() (int64, error) {
			u, err := svc.UsedShares()
			if sm != nil {
				u += sm.UsedBytes()
			}
			return u, err
		}, cfg.StorageMaxBytes)
}

// salonWait : attente, à l'arrêt, de la fin des WebSocket du salon avant la fermeture de la
// base (FermerTout ne les attend pas ; l'écrivain d'un client qui ne lit plus rend au plus
// après 1 s).
const salonWait = 5 * time.Second

// setupSalons : sans SHH_SALONS=1, rien (nil : aucune route, aucun dossier créé ; ExtraUsed des
// partages : la place réservée de la messagerie seule, ou non câblé sans elle). Sinon le gestionnaire du salon, dossiers en 0700, purge au démarrage
// faite (avant l'écoute), et l'usage du salon ajouté à celui des partages (ExtraUsed). Le
// gestionnaire voit les partages par UsedShares, qui n'inclut jamais ExtraUsed : aucun double
// compte. cpt (SHH_COMPTES=1, sinon nil) : le gestionnaire lit le palier d'un compte dans
// cpt.svc, créé ensuite par brancherComptes (avant l'écoute), et la place réservée de la
// messagerie (son budget) est vue des deux côtés.
func setupSalons(cfg config.Config, db *sql.DB, svc *share.Service, lim *limits.Limiter, gate *blob.Gate,
	vidage *store.Vidage, cpt *comptes) (*salon.Manager, error) {
	if !cfg.Salons {
		if cpt != nil {
			svc.ExtraUsed = cpt.boites.Place
		}
		return nil, nil
	}
	var palier func([16]byte) (salon.Palier, error)
	if cpt != nil {
		palier = api.PalierDuCompte(&cpt.svc)
	}
	// Salons persistants (conception du salon v3 §5.2) : clé maîtresse lue (tirée si elle manque),
	// sans elle aucun salon n'est repris après un redémarrage. Message : le chemin, jamais la clé.
	var cleReprise *[32]byte
	if cfg.SalonsCleFile != "" {
		k, _, err := salon.LireCleMaitresse(cfg.SalonsCleFile)
		if err != nil {
			return nil, shown(err.Error())
		}
		cleReprise = &k
	}
	// Messagerie (SHH_COMPTES=1) : sa place réservée (boites.Service.Place) vue par les salons avec
	// les partages, et par les partages avec les salons.
	messagerie := func() int64 { return 0 }
	if cpt != nil {
		messagerie = cpt.boites.Place
	}
	partages := func() (int64, error) {
		u, err := svc.UsedShares()
		return u + messagerie(), err
	}
	m, err := salon.NewManager(salon.Config{DB: db,
		Pieces:               &blob.Store{Dir: filepath.Join(cfg.DataDir, dirSalonPieces), NoSparse: cfg.BehindProxy, Gate: gate},
		DossierConversations: filepath.Join(cfg.DataDir, dirSalons), Now: cfg.Now, Max: cfg.SalonsMax,
		StorageMax: cfg.StorageMaxBytes, UsedPartages: partages, OnAbandon: lim.AbandonUpload,
		SalonFramesTotal: cfg.Capacity.SalonFramesTotal,
		ConvDiskOps:      cfg.Capacity.ConvDiskOps, Vidage: vidage, Palier: palier, CleReprise: cleReprise})
	if err != nil {
		return nil, err
	}
	if err := m.PurgerAuDemarrage(); err != nil {
		return nil, err
	}
	svc.ExtraUsed = func() int64 { return m.UsedBytes() + messagerie() }
	return m, nil
}

// comptes : clé du serveur et base des comptes (conception du compte par passkey §6), puis, au
// branchement (brancherComptes), le service servi par l'API.
type comptes struct {
	db   *sql.DB
	cles compte.Cles
	svc  *compte.Service
	// annuaire : annuaire de la messagerie, sur comptes.db (routes /api/directory/*).
	annuaire *annuaire.Service
	// msg : messagerie.db (boîtes de conversation, jamais sauvegardée) et son service.
	msg    *sql.DB
	boites *boites.Service
	// vidage : vidages du WAL de messagerie.db.
	vidage *store.Vidage
}

// setupComptes : sans SHH_COMPTES=1, rien (nil : aucun fichier lu ni créé). Sinon K_serveur lu
// (refus de démarrer si le fichier est faux) et comptes.db ouverte (créée en 0600) dans
// SHH_DATA_DIR, puis messagerie.db (boîtes de conversation, SHH_STORAGE_MAX / PartMessagerie
// octets au plus ; jetons « demande » dépensés par l'annuaire, posé par brancherComptes).
// Messages pour l'exploitant : le chemin donné par lui seulement.
func setupComptes(cfg config.Config) (*comptes, error) {
	if !cfg.Comptes {
		return nil, nil
	}
	cles, err := compte.LireCles(cfg.ComptesCleFile)
	if err != nil {
		return nil, shown(err.Error())
	}
	db, err := compte.OuvrirBase(filepath.Join(cfg.DataDir, "comptes.db"))
	if errors.Is(err, compte.ErrBasePlusRecente) || errors.Is(err, compte.ErrBaseEmail) {
		return nil, shown(err.Error())
	}
	if err != nil {
		return nil, err
	}
	msg, err := boites.OuvrirBase(filepath.Join(cfg.DataDir, "messagerie.db"))
	if errors.Is(err, boites.ErrBasePlusRecente) {
		err = shown(err.Error())
	}
	if err != nil {
		db.Close()
		return nil, err
	}
	c := &comptes{db: db, cles: cles, msg: msg, vidage: store.NewVidage(msg)}
	if c.boites, err = boites.NewService(msg, func(j []byte) error { return c.annuaire.DepenserJeton(annuaire.Demande, j) },
		cfg.Now, cfg.StorageMaxBytes/boites.PartMessagerie, cfg.Capacity.BoitesMem, c.vidage); err != nil {
		msg.Close()
		db.Close()
		return nil, err
	}
	return c, nil
}

// attestationDe : vérification de l'attestation de l'app (D42-155), nil si elle est éteinte.
func attestationDe(cfg config.Config) (*compte.Attestation, error) {
	if cfg.Attestation == "" {
		return nil, nil
	}
	r := attestation.Reglages{Apple: cfg.AppleAppIDs, VersionMin: cfg.AppVersionMin}
	if cfg.AndroidPaquet != "" && cfg.PlayCleFile != "" {
		cle, err := compte.LireSecret("SHH_PLAY_CLE_FILE", cfg.PlayCleFile)
		if err != nil {
			return nil, err
		}
		g := &attestation.ReglagesGoogle{Paquet: cfg.AndroidPaquet, Cle: cle, ClePublique: cfg.PlayClePublique}
		for _, e := range cfg.AndroidEmpreintes {
			b, err := hex.DecodeString(strings.ReplaceAll(e, ":", ""))
			if err != nil {
				return nil, err
			}
			g.Empreintes = append(g.Empreintes, [32]byte(b))
		}
		r.Google = g
	}
	tel, err := telephoneDe(cfg)
	if err != nil {
		return nil, err
	}
	return &compte.Attestation{Exigee: cfg.Attestation == "exigee", Verifier: r.Verifier, Telephone: tel}, nil
}

// telephoneDe : bannissement du téléphone (D42-208), nil sans réglage.
func telephoneDe(cfg config.Config) (*telephone.Marques, error) {
	if cfg.DeviceCheckCleFile == "" && cfg.PlayCompteFile == "" {
		return nil, nil
	}
	const max = 16 << 10
	var m telephone.Marques
	if cfg.DeviceCheckCleFile != "" {
		b, err := compte.LireFichierSecret("SHH_DEVICECHECK_CLE_FILE", cfg.DeviceCheckCleFile, max)
		if err != nil {
			return nil, err
		}
		equipe, _, _ := strings.Cut(cfg.AppleAppIDs[0], ".")
		if m.Apple, err = telephone.NouvelApple(b, cfg.DeviceCheckCleID, equipe); err != nil {
			return nil, err
		}
	}
	if cfg.PlayCompteFile != "" {
		b, err := compte.LireFichierSecret("SHH_PLAY_COMPTE_FILE", cfg.PlayCompteFile, max)
		if err != nil {
			return nil, err
		}
		if m.Google, err = telephone.NouveauGoogle(b, cfg.AndroidPaquet); err != nil {
			return nil, err
		}
	}
	return &m, nil
}

// brancherComptes : service du compte (aucune connexion sortante, sauf telephoneDe), sur le
// limiteur de l'API. sm (SHH_SALONS=1, sinon nil) : crochets des salons du
// compte (fermeture, nombre, liste, destruction). pai (SHH_PAIEMENT=1, sinon nil) : crochets des
// pass rattachés au compte (pass connu, révocation à l'effacement d'un banni ; D42-61).
func brancherComptes(cfg config.Config, cpt *comptes, lim *limits.Limiter, sm *salon.Manager, pai *paiements) error {
	if cpt != nil {
		wa, err := compte.NouvellesCeremonies(cfg.Origin, cfg.WebAuthnOriginesApps)
		if err != nil {
			return shown(err.Error())
		}
		cc := compte.Config{DB: cpt.db, Cles: cpt.cles, Ceremonies: wa, Limites: lim, Now: cfg.Now, Max: cfg.ComptesMax,
			Jour: cfg.ComptesJour, Supprimes: filepath.Join(cfg.DataDir, compte.DossierSupprimes)}
		if cc.Attestation, err = attestationDe(cfg); err != nil {
			return shown(err.Error())
		}
		if sm != nil {
			api.BrancherSalonsDuCompte(&cc, sm)
		}
		if pai != nil {
			cc.PassConnu, cc.RevoquerPass = pai.svc.Connu, pai.svc.RevoquerEmpreinte
			// D42-86 : limites des salons selon l'offre d'un pass rattaché au compte.
			cc.OffreDuPass = func(q [32]byte) (int, int64, error) {
				o, r, err := pai.svc.OffreActive(q)
				return int(o), r, err
			}
		}
		svc, err := compte.NewService(cc)
		if err != nil {
			return err
		}
		cpt.svc = svc
		if cpt.annuaire, err = annuaire.NewService(annuaire.Config{DB: cpt.db, Cles: cpt.cles, Limites: lim,
			Now: cfg.Now, Emetteur: emetteurJetons(cfg.Origin)}); err != nil {
			return err
		}
	}
	return nil
}

// usedAtStart : place déjà prise sous SHH_STORAGE_MAX au démarrage (checkStorage) : partages,
// salon actif, pièces et conversations (rien après la purge, compté quand même), et, compte actif,
// trames, points et fichiers de la messagerie.
func usedAtStart(svc *share.Service, m *salon.Manager, cpt *comptes) (int64, error) {
	used, err := svc.UsedShares()
	if err != nil {
		return 0, err
	}
	if cpt != nil {
		used += cpt.boites.Octets() + cpt.boites.OctetsFichiers()
	}
	if m == nil {
		return used, nil
	}
	u, err := m.Usage()
	return used + u, err
}

// shutdownTimeout : délai laissé aux requêtes en cours à l'arrêt (variable pour les tests).
var shutdownTimeout = 30 * time.Second

// entretienDemarre : appelé avec le contexte de l'entretien dès sa création (tests seulement ;
// nil en production).
var entretienDemarre func(context.Context)

// newHTTPServer : délais contre les connexions lentes et en-têtes plafonnés à 16 Kio.
// Les 300 s ne sont qu'un filet : chaque transfert de segment pose sa propre échéance,
// plus courte (api, xferMinRate).
func newHTTPServer(h http.Handler) *http.Server {
	return &http.Server{
		Handler:           h,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       300 * time.Second,
		WriteTimeout:      300 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    16 << 10,
		// Les messages internes de net/http peuvent contenir l'adresse du client : jetés.
		ErrorLog: log.New(io.Discard, "", 0),
	}
}

// serve démarre le serveur et s'arrête proprement quand ctx est annulé.
// Seule sortie sur out : « SHH_LISTENING <hôte:port> » une fois l'écoute ouverte, puis, si le
// tableau de bord est demandé (SHH_ADMIN_LISTEN), « SHH_ADMIN_LISTENING <hôte:port> » ou
// « SHH_ADMIN_INDISPONIBLE ».
func serve(ctx context.Context, cfg config.Config, out io.Writer) error {
	if err := durcir(cfg); err != nil {
		return err
	}
	start := time.Now()
	if !filepath.IsAbs(cfg.DataDir) {
		return shown("SHH_DATA_DIR doit être un chemin absolu")
	}
	// Site vérifié avant de toucher au dossier de données.
	static := placeholder()
	if cfg.StaticDir != "" {
		var err error
		if static, err = staticHandler(cfg.StaticDir, cfg.Comptes, cfg.Comptes && cfg.Salons); err != nil {
			return err
		}
	}
	if err := prepareDataDir(cfg.DataDir); err != nil {
		return err
	}
	// Avant l'ouverture (fichiers existants) et après (fichiers que SQLite vient de créer).
	if err := tightenPerms(cfg.DataDir); err != nil {
		return err
	}
	db, err := store.Open(filepath.Join(cfg.DataDir, "shares.db"))
	if err != nil {
		return err
	}
	defer db.Close()
	if err := tightenPerms(cfg.DataDir); err != nil {
		return err
	}
	// En production (derrière le proxy), pas de fichier creux : la place doit être allouée.
	// Limites en mémoire ; un envoi effacé sans finalize compte en octets abandonnés (§29.5).
	// Une seule borne des appels de fichiers pour les partages et les pièces.
	gate := blob.NewGate(max(1, cfg.Capacity.DiskOps))
	// Vidages regroupés du WAL, communs aux partages et aux salons ; leur boucle
	// tourne plus bas, avec le janitor.
	vidage := store.NewVidage(db)
	lim := limits.New(cfg.Now)
	lim.SetStorage(cfg.StorageMaxBytes) // part équitable du stockage
	lim.SetSegmentsPerMin(cfg.Capacity.SegmentsPerMin)
	svc, err := share.NewService(share.Config{DB: db, OnAbandon: func(id string, _ int) { lim.AbandonUpload(id) },
		Blobs: &blob.Store{Dir: filepath.Join(cfg.DataDir, "blobs"), NoSparse: cfg.BehindProxy, Gate: gate},
		Now:   cfg.Now, StorageMax: cfg.StorageMaxBytes, FrozenFile: filepath.Join(cfg.DataDir, "frozen"), Vidage: vidage,
		EgressMax: cfg.ShareEgressMax, GratuitPart: cfg.GratuitPart})
	if err != nil {
		return err
	}
	// Envois en cours, « draining » et ouvertures des partages vivants repris (D42-31 : rien ne
	// se perd après un redémarrage) ; envois sans ligne de reprise ou échus et partages échus
	// effacés (spec §36 S12, §41.8) ; puis fichiers sans ligne et lignes sans fichier.
	if _, err := svc.PurgeAtStart(); err != nil {
		return err
	}
	if err := janitor.Reconcile(svc); err != nil {
		return err
	}
	// Comptes avant salons : le gestionnaire lit le palier dans le service du compte, qui reçoit
	// ensuite les crochets du gestionnaire (brancherComptes).
	cpt, err := setupComptes(cfg)
	if err != nil {
		return err
	}
	if cpt != nil {
		defer cpt.db.Close()
		defer cpt.msg.Close()
	}
	sm, err := setupSalons(cfg, db, svc, lim, gate, vidage, cpt)
	if err != nil {
		return err
	}
	if cpt != nil {
		if err := ouvrirFichiers(cfg, cpt, svc, sm, gate); err != nil {
			return err
		}
	}
	// Paiement (SHH_PAIEMENT=1) : base à part ouverte avant l'écoute, et avant le service du compte, qui en reçoit les crochets des pass (D42-61).
	pai, err := setupPaiement(cfg)
	if err != nil {
		return err
	}
	if pai != nil {
		defer pai.db.Close()
	}
	if err := brancherComptes(cfg, cpt, lim, sm, pai); err != nil {
		return err
	}
	// Vidage du WAL au démarrage, APRÈS les purges (partages : PurgeAtStart et Reconcile ;
	// salons : PurgerAuDemarrage) et avant l'écoute : ni un -wal laissé par un arrêt brutal ni
	// les lignes que les purges viennent d'effacer ne restent lisibles dans shares.db-wal ou
	// dans shares.db (placé avant les purges, il laissait les partages purgés dans la base
	// jusqu'au premier passage du janitor, ≈ 55 s). Base occupée : seul un autre processus peut
	// la tenir ici (outil de sauvegarde, sqlite3) ; refus de démarrer, message fixe
	// (store.ErrCheckpointBusy), comme le fait déjà la purge des salons.
	if err := store.Checkpoint(db); err != nil {
		return err
	}
	used, err := usedAtStart(svc, sm, cpt)
	if err != nil {
		return err
	}
	if err := checkStorage(cfg.DataDir, cfg.StorageMaxBytes, used); err != nil {
		return err
	}
	// Sondes laissées par un arrêt brutal pendant CheckAllocate.
	if err := svc.Blobs.RemoveProbes(); err != nil {
		return err
	}
	if svc.Blobs.NoSparse {
		if err := svc.Blobs.CheckAllocate(); err != nil {
			return fmt.Errorf("SHH_BEHIND_PROXY=1 : %w", err)
		}
	}

	// Clés tirées à chaque démarrage, gardées en mémoire seulement (spec §7.7).
	tokKey, err := randomKey()
	if err != nil {
		return err
	}
	capKey, err := randomKey()
	if err != nil {
		return err
	}
	var turn api.Turn
	if len(cfg.TurnURLs) != 0 {
		sec, err := config.LireSecretTurn(cfg.TurnSecretFile)
		if err != nil {
			return shown(err.Error())
		}
		turn = api.Turn{URLs: cfg.TurnURLs, Secret: sec}
	}
	sal := salonsOf(cfg, sm, cpt, turn)
	if pai != nil {
		sal.Paiement = pai.svc // SHH_PAIEMENT=0 : nil, aucune route /api/payment/*
	}
	// Maintenance annoncée par deploy/maintenance.sh (D42-32) : fichier du dossier de données,
	// relu à chaque démarrage (l'annonce survit au redémarrage du conteneur).
	sal.Maintenance = maintenance.Nouveau(filepath.Join(cfg.DataDir, "maintenance"), cfg.Now)
	handler, probes := api.NewWithProbes(svc, token.New(tokKey, cfg.Now), lim,
		captcha.New(capKey, cfg.Now), static, cfg.BehindProxy, cfg.TrustedProxies, sal, capacityOf(cfg))
	srv := newHTTPServer(handler)
	if sm != nil {
		// net/http ne suit plus une connexion mise à niveau : Shutdown ne l'attend pas.
		srv.RegisterOnShutdown(sm.FermerTout)
		// Exécuté avant db.Close (defer) et après l'arrêt de l'entretien (defer posé plus bas, donc
		// exécuté avant celui-ci) : WebSocket fermés et attendus (au plus salonWait), puis salons
		// ouverts rangés pour le démarrage suivant (salons persistants ; sans clé maîtresse, rien).
		// Aucune sortie : une erreur laisse le salon non repris (repli du client : rejoindre).
		defer func() {
			sm.FermerTout()
			sm.AttendreConnexions(salonWait)
			_, _ = sm.Sauvegarder()
		}()
	}
	if cpt != nil {
		// Comme les salons : WebSocket des boîtes fermés à l'arrêt, puis attendus avant la
		// fermeture de messagerie.db (defer posé plus haut, donc exécuté après celui-ci).
		srv.RegisterOnShutdown(cpt.boites.FermerTout)
		defer func() {
			cpt.boites.FermerTout()
			cpt.boites.AttendreConnexions(salonWait)
		}()
	}
	ln, err := net.Listen("tcp", cfg.Listen)
	if err != nil {
		return err
	}
	if _, err := fmt.Fprintf(out, "SHH_LISTENING %s\n", ln.Addr()); err != nil {
		ln.Close()
		return err
	}
	// Tableau de bord d'administration : écouteur à part, après l'écouteur public ; s'il ne
	// s'ouvre pas, le serveur public tourne quand même.
	ad := adminDeps{svc: svc, sm: sm, db: db, gate: gate, lim: lim, probes: probes, start: start}
	if cpt != nil {
		ad.cpt, ad.boites = cpt.svc, cpt.boites
	}
	if pai != nil {
		ad.pai = pai.svc
	}
	// Historique quotidien du tableau de bord (stats.db, D42-57) : seulement avec
	// SHH_ADMIN_LISTEN ; fermé après l'arrêt de son relevé (defer posé avant celui de jcancel).
	if ad.hist = setupHistorique(cfg, ad); ad.hist != nil {
		defer ad.hist.Close()
	}
	defer startAdmin(cfg, out, ad)()
	// Entretien hors de ctx (revue finale) : à l'arrêt (SIGTERM), srv.Shutdown laisse jusqu'à
	// shutdownTimeout aux téléchargements en cours ; l'entretien (octets lus rangés, vidages du
	// WAL, salon) doit tourner jusqu'au bout. Arrêté par jcancel (defer ci-dessous), donc après
	// srv.Shutdown et la fin de Serve, ou au retour sur une erreur de Serve.
	jctx, jcancel := context.WithCancel(context.Background())
	if entretienDemarre != nil {
		entretienDemarre(jctx)
	}
	jdone := make(chan struct{})
	wdone := make(chan struct{})
	go func() { janitor.Run(jctx, svc, 60*time.Second); close(jdone) }()
	// Vidages du WAL demandés par les effacements : au plus un par seconde, hors des requêtes.
	vdone := make(chan struct{})
	go func() { vidage.Run(jctx); close(vdone) }()
	mdone := make(chan struct{})
	if cpt != nil {
		go func() { cpt.vidage.Run(jctx); close(mdone) }()
	} else {
		close(mdone)
	}
	// Chaque seconde : partages effacés hors du serveur (shhdrop admin destroy) → flux
	// coupés et surveillances prévenues (spec §41.8).
	go func() { janitor.Watch(jctx, svc, time.Second); close(wdone) }()
	// Compte : passe quotidienne (inactifs depuis 13 mois pleins, soit 14 au plus : effacement.go, bannis depuis 7 jours, sessions échues, demandes de contact de 30 jours),
	// au démarrage puis au premier tour de chaque jour UTC.
	edone := make(chan struct{})
	if cpt != nil {
		go func() { janitor.Comptes(jctx, cpt.svc, cfg.Now, time.Hour); close(edone) }()
	} else {
		close(edone)
	}
	// Fichiers de la messagerie : chaque minute.
	// Boîtes de conversation : passe quotidienne (trames de 7 jours, boîtes échues), au
	// démarrage puis au premier tour de chaque jour UTC.
	bdone, fdone := make(chan struct{}), make(chan struct{})
	if cpt != nil {
		go func() { janitor.Fichiers(jctx, cpt.boites.PurgerFichiers, time.Minute); close(fdone) }()
		go func() { janitor.Boites(jctx, cpt.boites, cfg.Now, time.Hour); close(bdone) }()
	} else {
		close(fdone)
		close(bdone)
	}
	// Paiement : passe quotidienne (commandes non payées, commandes et pass échus).
	pdone := make(chan struct{})
	if pai != nil {
		go func() { janitor.Paiements(jctx, pai.svc, cfg.Now, time.Hour); close(pdone) }()
	} else {
		close(pdone)
	}
	// Historique : relevé chaque minute et à minuit UTC, un dernier à l'arrêt.
	hdone := make(chan struct{})
	if ad.hist != nil {
		go func() { ad.hist.Run(jctx); close(hdone) }()
	} else {
		close(hdone)
	}
	// Salon : entretien chaque seconde, passe mémoire et passe disque dans deux boucles
	// (échéances, sièges hors ligne, pièces, salons échus, lignes supprimées par
	// l'administrateur), arrêté avant la fermeture de la base.
	rdone := make(chan struct{})
	if sm != nil {
		go func() { sm.Run(jctx); close(rdone) }()
	} else {
		close(rdone)
	}
	defer func() {
		jcancel()
		<-jdone
		<-wdone
		<-rdone
		<-vdone
		<-mdone
		<-edone
		<-bdone
		<-fdone
		<-pdone
		<-hdone
	}()
	errc := make(chan error, 1)
	go func() { errc <- srv.Serve(ln) }()
	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	sctx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	serr := srv.Shutdown(sctx)
	if serr != nil {
		// Délai dépassé : connexions fermées de force.
		srv.Close()
	}
	// Attendre la fin de Serve avant que defer ne ferme la base.
	if err := <-errc; !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	if serr != nil {
		return fmt.Errorf("arrêt forcé : %w", serr)
	}
	return nil
}
