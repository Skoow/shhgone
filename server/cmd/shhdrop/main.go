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
	"sync"
	"syscall"
	"time"

	"github.com/skoow/shhdrop/server/internal/adminui"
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
	"github.com/skoow/shhdrop/server/internal/store"
	"github.com/skoow/shhdrop/server/internal/telephone"
	"github.com/skoow/shhdrop/server/internal/token"
)

func main() {
	// Une panique non rattrapée n'écrit aucune pile ni valeur sur stderr (journaux) : une
	// variable locale peut contenir un identifiant de compte ou un jeton.
	debug.SetTraceback("none")
	os.Exit(runCmd(os.Args, os.Stdout, os.Stderr))
}

// serveFn : serve (variable pour les tests).
var serveFn = serve

// runCmd : commande args[1]. Rien de ce que le programme ne maîtrise pas n'est recopié sur
// stderr : ni l'argument reçu (il peut contenir un secret collé par erreur), ni
// une erreur système (son chemin peut contenir l'identifiant interne d'un fichier), voir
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
		ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
		err = serveFn(ctx, cfg, stdout)
		stop()
		if err != nil {
			fmt.Fprintln(stderr, "erreur:", publicMessage(err))
			return 1
		}
		return 0
	case "admin":
		// L'aide ne demande ni configuration ni dossier de données.
		if len(args) >= 3 && (args[2] == "help" || args[2] == "--help" || args[2] == "-h" || args[2] == "aide") {
			fmt.Fprint(stdout, aideAdmin)
			return 0
		}
		cfg, err := config.FromEnv()
		if err != nil {
			fmt.Fprintln(stderr, "erreur:", err)
			return 1
		}
		// Les commandes d'administration lisent les clés du serveur : même durcissement que lui.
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
// (shownError, store.ErrCheckpointBusy, blob.ErrNoAllocate) est rendu tel quel ; toute autre
// erreur (système, base) est remplacée par un message fixe : son texte peut contenir un
// chemin de fichier, donc un identifiant interne (spec §9.4, §36).
func publicMessage(err error) string {
	var s shownError
	switch {
	case errors.As(err, &s):
		return s.msg
	case errors.Is(err, store.ErrCheckpointBusy):
		return store.ErrCheckpointBusy.Error()
	case errors.Is(err, blob.ErrNoAllocate):
		return blob.ErrNoAllocate.Error()
	}
	return "échec (erreur système, détail non affiché : il peut contenir un identifiant de fichier)"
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
// Un dossier existant doit contenir comptes.db, ou n'avoir rien d'autre que ce que le serveur y
// pose lui-même (premier démarrage) : sinon c'est le dossier d'un autre programme (/var, $HOME…),
// dont tightenPerms forcerait les droits, ou un dossier qui a perdu ses comptes, qu'une base vide
// remplacerait en silence.
func prepareDataDir(dir string) error {
	es, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return os.MkdirAll(dir, 0o700)
	}
	if err != nil {
		return fmt.Errorf("SHH_DATA_DIR %s : %w", dir, err)
	}
	es = slices.DeleteFunc(es, func(e fs.DirEntry) bool {
		switch n := e.Name(); n {
		case "lost+found": // créé par mkfs à la racine d'un volume ext4 dédié
			return e.Type().IsDir()
		case maintenance.Ferme, maintenance.Message, maintenance.VersionMin, "maintenance":
			return e.Type().IsRegular()
		default:
			return (strings.HasPrefix(n, "stats.db") || strings.HasPrefix(n, "gel-")) && e.Type().IsRegular()
		}
	})
	if len(es) == 0 {
		return nil
	}
	if fi, err := os.Lstat(filepath.Join(dir, "comptes.db")); err != nil || !fi.Mode().IsRegular() {
		return shownf("SHH_DATA_DIR %s n'est pas vide et ne contient pas comptes.db : refus (dossier d'un autre "+
			"programme, ou comptes perdus ?) ; indiquer un dossier vide ou celui de Shhgone, ou restaurer une sauvegarde", dir)
	}
	return nil
}

// diskFree : espace libre du système de fichiers (variable pour les tests).
var diskFree = statfsFree

// storageMargin : place laissée libre au-delà de SHH_STORAGE_MAX (base, WAL, système).
const storageMargin = 1 << 30

// checkStorage : au premier démarrage, SHH_STORAGE_MAX doit tenir dans l'espace libre, moins 1 Gio de
// marge. Ensuite, jamais un refus : un disque rempli se vide en servant (messages livrés, purge), et
// deploy/alerte.sh prévient bien avant.
func checkStorage(dataDir string, max int64) error {
	if _, err := os.Lstat(filepath.Join(dataDir, "comptes.db")); err == nil {
		return nil
	}
	free, err := diskFree(dataDir)
	if err != nil {
		return fmt.Errorf("espace disque de %s : %w", dataDir, err)
	}
	if free < storageMargin || uint64(max) > free-storageMargin {
		return shownf("SHH_STORAGE_MAX (%d octets) dépasse l'espace utilisable de %s "+
			"(%d libres − 1 Gio de marge) : réduire SHH_STORAGE_MAX ou agrandir le disque", max, dataDir, free)
	}
	return nil
}

// tightenPerms resserre les droits du dossier de données (0700) au démarrage, même créé auparavant
// avec des droits plus larges ; chaque base resserre les siens à son ouverture.
func tightenPerms(dataDir string) error { return os.Chmod(dataDir, 0o700) }

// reglages : ce que l'API sert. cpt : compte, annuaire et messagerie (SHH_COMPTES=1, sinon nil :
// aucune de leurs routes, ni origine). turn : relais des appels.
func reglages(cfg config.Config, cpt *comptes, turn api.Turn) api.Reglages {
	r := api.Reglages{Turn: turn, Now: cfg.Now, Gels: maintenance.Gels(cfg.DataDir), VersionMin: versionMin(cfg),
		Message: maintenance.NouveauMessage(filepath.Join(cfg.DataDir, maintenance.Message), cfg.Now),
		Apps:    api.NouvellesApps(cfg.AppleAppIDs, cfg.AndroidPaquet, cfg.AndroidEmpreintes),
		// Maintenance annoncée par deploy/maintenance.sh (D42-32) : fichier du dossier de données,
		// relu à chaque démarrage (l'annonce survit au redémarrage du conteneur).
		Maintenance: maintenance.Nouveau(filepath.Join(cfg.DataDir, "maintenance"), cfg.Now),
		Porte:       maintenance.NouvellePorte(filepath.Join(cfg.DataDir, maintenance.Ferme), cfg.Now)}
	if cpt != nil {
		r.Origin, r.Comptes, r.Annuaire, r.Boites, r.Passes, r.Fichiers, r.Canaux = cfg.Origin, cpt.svc, cpt.annuaire, cpt.boites, cpt.annuaire, cfg.Fichiers, cfg.Canaux
	}
	return r
}

// versionMin : version minimale de l'app, la plus haute de SHH_APP_VERSION_MIN et du panneau.
func versionMin(cfg config.Config) *maintenance.Lecture[maintenance.Version] {
	return maintenance.NouvelleVersionMin(filepath.Join(cfg.DataDir, maintenance.VersionMin), cfg.AppVersionMin, cfg.Now)
}

// capacityOf : places du serveur (config.Capacity) données à l'API.
func capacityOf(cfg config.Config) api.Capacity {
	c := cfg.Capacity
	return api.Capacity{Uploads: c.Uploads, Downloads: c.Downloads, Telephones: c.Telephones}
}

// Dossiers de SHH_DATA_DIR : fichiers de la messagerie, Moments publics, photos des signalements. Moments et photos : au plus
// SHH_STORAGE_MAX / partMoments et / partPhotos, en plus des fichiers.
const (
	dirFichiers = "fichiers"
	dirMoments  = "moments"
	partMoments = 4
	dirPhotos   = "signalements"
	partPhotos  = 16
)

// ouvrirFichiers : fichiers de la messagerie sous SHH_STORAGE_MAX, refusés pendant leur gel. Ouverts
// même avec SHH_FICHIERS=0, pour effacer ceux déjà gardés. En production (derrière le proxy), pas de
// fichier creux : le disque doit savoir réserver la place.
func ouvrirFichiers(cfg config.Config, cpt *comptes, gate *blob.Gate) error {
	st := &blob.Store{Dir: filepath.Join(cfg.DataDir, dirFichiers), NoSparse: cfg.BehindProxy, Gate: gate}
	gels := maintenance.Gels(cfg.DataDir)
	// L'annuaire s'ouvre après les fichiers.
	espace := func(j []byte) (int64, error) { return cpt.annuaire.VerifierEspace(j) }
	if err := cpt.boites.OuvrirFichiers(st, func() bool { return gels.Gele(maintenance.Fichiers) }, cfg.StorageMaxBytes, espace); err != nil {
		return err
	}
	// Sondes laissées par un arrêt brutal pendant CheckAllocate.
	if err := st.RemoveProbes(); err != nil {
		return err
	}
	if st.NoSparse {
		if err := st.CheckAllocate(); err != nil {
			return fmt.Errorf("SHH_BEHIND_PROXY=1 : %w", err)
		}
	}
	return nil
}

// boitesWait : attente, à l'arrêt, de la fin des WebSocket des boîtes avant la fermeture de la
// base (FermerTout ne les attend pas ; l'écrivain d'un client qui ne lit plus rend au plus
// après 1 s).
const boitesWait = 5 * time.Second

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
	// vidage, vidageComptes : vidages du WAL de messagerie.db et de comptes.db.
	vidage, vidageComptes *store.Vidage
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
	if errors.Is(err, compte.ErrBaseVersion) {
		return nil, shown(err.Error())
	}
	if err != nil {
		return nil, err
	}
	msg, err := boites.OuvrirBase(filepath.Join(cfg.DataDir, "messagerie.db"))
	if errors.Is(err, boites.ErrBaseVersion) {
		err = shown(err.Error())
	}
	if err != nil {
		db.Close()
		return nil, err
	}
	c := &comptes{db: db, cles: cles, msg: msg, vidage: store.NewVidage(msg), vidageComptes: store.NewVidage(db)}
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

// emetteurJetons : issuer_name des jetons anonymes de l'annuaire : l'hôte public du site
// (SHH_ORIGIN sans schéma ni port).
func emetteurJetons(origine string) string {
	e := strings.TrimPrefix(strings.TrimPrefix(origine, "https://"), "http://")
	if h, _, err := net.SplitHostPort(e); err == nil {
		return h
	}
	return e
}

// brancherComptes : service du compte (aucune connexion sortante, sauf telephoneDe), sur le
// limiteur de l'API.
func brancherComptes(cfg config.Config, cpt *comptes, lim *limits.Limiter, gate *blob.Gate) error {
	if cpt != nil {
		wa, err := compte.NouvellesCeremonies(cfg.Origin, cfg.WebAuthnOriginesApps)
		if err != nil {
			return shown(err.Error())
		}
		cc := compte.Config{DB: cpt.db, Cles: cpt.cles, Ceremonies: wa, Limites: lim, Now: cfg.Now,
			Jour: cfg.ComptesJour, Supprimes: filepath.Join(cfg.DataDir, compte.DossierSupprimes)}
		if cc.Attestation, err = attestationDe(cfg); err != nil {
			return shown(err.Error())
		}
		svc, err := compte.NewService(cc)
		if err != nil {
			return err
		}
		cpt.svc = svc
		var places annuaire.Places
		if cfg.Fichiers {
			places = cpt.boites
		}
		if cpt.annuaire, err = annuaire.NewService(annuaire.Config{DB: cpt.db, Cles: cpt.cles, Limites: lim,
			Now: cfg.Now, Emetteur: emetteurJetons(cfg.Origin), Signalements: cfg.Signalements, Moments: cfg.Moments, Places: places}); err != nil {
			return err
		}
		if cfg.Canaux {
			cle, err := cpt.annuaire.OuvrirCanaux(cpt.boites)
			if err != nil {
				return err
			}
			cpt.boites.OuvrirAuteurs(cle)
		}
		gels := maintenance.Gels(cfg.DataDir)
		gele := func() bool { return gels.Gele(maintenance.Fichiers) }
		dossier := func(nom string) *blob.Store {
			return &blob.Store{Dir: filepath.Join(cfg.DataDir, nom), NoSparse: cfg.BehindProxy, Gate: gate}
		}
		if err := cpt.annuaire.OuvrirMoments(dossier(dirMoments), cfg.StorageMaxBytes/partMoments, gele); err != nil {
			return err
		}
		if err := cpt.annuaire.OuvrirPhotos(dossier(dirPhotos), cfg.StorageMaxBytes/partPhotos, gele); err != nil {
			return err
		}
	}
	return nil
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
		if static, err = staticHandler(cfg.StaticDir, cfg.Comptes); err != nil {
			return err
		}
	}
	if err := prepareDataDir(cfg.DataDir); err != nil {
		return err
	}
	if err := tightenPerms(cfg.DataDir); err != nil {
		return err
	}
	if err := checkStorage(cfg.DataDir, cfg.StorageMaxBytes); err != nil {
		return err
	}
	gate := blob.NewGate(max(1, cfg.Capacity.DiskOps))
	lim := limits.New(cfg.Now)
	lim.SetSegmentsPerMin(cfg.Capacity.SegmentsPerMin)
	cpt, err := setupComptes(cfg)
	if err != nil {
		return err
	}
	if cpt != nil {
		defer cpt.db.Close()
		defer cpt.msg.Close()
		defer cpt.boites.Close()
		if err := ouvrirFichiers(cfg, cpt, gate); err != nil {
			return err
		}
		if err := brancherComptes(cfg, cpt, lim, gate); err != nil {
			return err
		}
		defer cpt.svc.Close()
		defer cpt.annuaire.Close()
		// Vidage des WAL avant l'écoute : ni un -wal laissé par un arrêt brutal ni des lignes
		// effacées n'y restent lisibles. Base occupée : seul un autre processus peut la tenir ici
		// (outil de sauvegarde, sqlite3) ; refus de démarrer, message fixe.
		for _, db := range []*sql.DB{cpt.db, cpt.msg} {
			if err := store.Checkpoint(db); err != nil {
				return err
			}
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
	handler, probes := api.NewWithProbes(token.New(tokKey, cfg.Now), lim, captcha.New(capKey, cfg.Now), static,
		cfg.BehindProxy, cfg.TrustedProxies, reglages(cfg, cpt, turn), capacityOf(cfg))
	srv := newHTTPServer(handler)
	if cpt != nil {
		// net/http ne suit plus une connexion mise à niveau : WebSocket des boîtes fermés à l'arrêt,
		// puis attendus avant la fermeture de messagerie.db (defer posé plus haut, donc exécuté après).
		srv.RegisterOnShutdown(cpt.boites.FermerTout)
		defer func() {
			cpt.boites.FermerTout()
			cpt.boites.AttendreConnexions(boitesWait)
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
	ad := adminDeps{probes: probes, start: start, presents: &adminui.Repos[compte.Presents]{}, machine: &adminui.Mesures{}}
	if cpt != nil {
		ad.cpt, ad.annuaire, ad.boites, ad.vidages = cpt.svc, cpt.annuaire, cpt.boites, []*store.Vidage{cpt.vidageComptes, cpt.vidage}
	}
	// Historique quotidien du tableau de bord (stats.db, D42-57) : seulement avec
	// SHH_ADMIN_LISTEN ; fermé après l'arrêt de son relevé (defer posé avant celui de jcancel).
	if ad.hist = setupHistorique(cfg, ad); ad.hist != nil {
		defer ad.hist.Close()
	}
	defer startAdmin(cfg, out, ad)()
	// Entretien hors de ctx : à l'arrêt (SIGTERM), srv.Shutdown laisse jusqu'à
	// shutdownTimeout aux requêtes en cours ; l'entretien (vidages du WAL) tourne jusqu'au bout.
	// Arrêté par jcancel (defer ci-dessous), donc après srv.Shutdown et la fin de Serve, ou au
	// retour sur une erreur de Serve.
	jctx, jcancel := context.WithCancel(context.Background())
	if entretienDemarre != nil {
		entretienDemarre(jctx)
	}
	var entretien sync.WaitGroup
	entretien.Go(func() { janitor.Run(jctx, cfg.DataDir, gate, ad.vidages, 60*time.Second) })
	entretien.Go(func() {
		janitor.Recue(jctx, func() error { return adminui.EffacerRecue(recueFile(cfg), time.Now()) }, time.Hour)
	})
	if cpt != nil {
		// Vidages du WAL demandés par les effacements : au plus un par seconde, hors des requêtes.
		entretien.Go(func() { cpt.vidage.Run(jctx) })
		// Compte : passe quotidienne (inactifs depuis 13 mois pleins, soit 14 au plus ; bannis depuis 7 jours,
		// sessions échues, demandes de contact de 30 jours), au démarrage puis au premier tour de chaque jour UTC.
		entretien.Go(func() { janitor.Comptes(jctx, cpt.svc, cfg.Now, time.Hour) })
		entretien.Go(func() { janitor.Demandes(jctx, func() error { return cpt.svc.Echeances(cfg.Now()) }, time.Minute) })
		entretien.Go(func() { janitor.Fichiers(jctx, cpt.boites.PurgerFichiers, time.Minute) })
		entretien.Go(func() { janitor.Fichiers(jctx, cpt.annuaire.PurgerMoments, time.Minute) })
		entretien.Go(func() { janitor.Fichiers(jctx, cpt.annuaire.PurgerPhotos, time.Minute) })
		entretien.Go(func() {
			janitor.Cles(jctx, func(ctx context.Context) error {
				// Les laissez-passer d'abord : la connexion des boîtes les attend.
				passes := cpt.annuaire.TirerPasses(ctx)
				_, err := cpt.annuaire.Cles(ctx)
				_, errEspace := cpt.annuaire.ClesEspace(ctx)
				return errors.Join(passes, err, errEspace, cpt.annuaire.TirerPermis(ctx), cpt.annuaire.Purger())
			}, time.Hour)
		})
		// Boîtes de conversation : passe quotidienne (trames de 7 jours, boîtes échues).
		entretien.Go(func() { janitor.Boites(jctx, cpt.boites, cfg.Now, time.Hour) })
	}
	// Historique : relevé chaque minute et à minuit UTC, un dernier à l'arrêt.
	if ad.hist != nil {
		entretien.Go(func() { ad.hist.Run(jctx) })
	}
	defer func() {
		jcancel()
		entretien.Wait()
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
