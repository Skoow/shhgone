package main

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"os"
	"path/filepath"
	"time"

	"github.com/skoow/shhdrop/server/internal/adminui"
	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/api"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/historique"
	"github.com/skoow/shhdrop/server/internal/maintenance"
	"github.com/skoow/shhdrop/server/internal/store"
)

// adminDeps : ce que le tableau de bord d'administration lit et commande dans le serveur
// en marche.
type adminDeps struct {
	probes api.Probes // compteurs d'usage, transferts en cours
	start  time.Time  // démarrage du processus, en mémoire seulement
	// Service du compte (SHH_COMPTES=1 ; nil sinon).
	cpt *compte.Service
	// annuaire : signalements et blocages (SHH_COMPTES=1 ; nil sinon).
	annuaire *annuaire.Service
	// boites : place prise sous SHH_STORAGE_MAX (SHH_COMPTES=1 ; nil sinon) ; vidages : ceux du WAL
	// de comptes.db et de messagerie.db.
	boites  *boites.Service
	vidages []*store.Vidage
	// hist : historique quotidien (stats.db, D42-57) ; nil : indisponible.
	hist *historique.Historique
	// presents : comptes comptés dans comptes.db.
	presents *adminui.Repos[compte.Presents]
	machine  *adminui.Mesures
}

// vidagesRates : vidages du WAL ratés depuis le démarrage, toutes bases confondues.
func (d adminDeps) vidagesRates() (n int64) {
	for _, v := range d.vidages {
		n += v.Rates()
	}
	return n
}

// buildID : empreinte du commit compilé, posée à la compilation (-ldflags "-X main.buildID=…", deploy/Dockerfile) :
// l'image de production est construite sans dossier .git ni empreinte vcs (-buildvcs=false). Vide : repli sur
// l'empreinte vcs du binaire.
var buildID string

// adminListen : ouverture de l'écouteur d'administration (variable pour les tests).
var adminListen = func(addr string) (net.Listener, error) { return net.Listen("tcp", addr) }

// startAdmin : écouteur d'administration (SHH_ADMIN_LISTEN), distinct de l'écouteur public.
// Désactivé sans SHH_ADMIN_LISTEN. Le tableau de bord est un plus, jamais une dépendance :
// si son écouteur ne s'ouvre pas, une ligne fixe le dit (« SHH_ADMIN_INDISPONIBLE », sans
// détail système) et le serveur public continue. Rend l'arrêt de l'écouteur.
func startAdmin(cfg config.Config, out io.Writer, d adminDeps) (stop func()) {
	if cfg.AdminListen == "" {
		return func() {}
	}
	ln, err := adminListen(cfg.AdminListen)
	if err != nil {
		fmt.Fprintln(out, "SHH_ADMIN_INDISPONIBLE")
		return func() {}
	}
	srv := adminui.Server(adminui.New(adminConfig(cfg, d)))
	fmt.Fprintf(out, "SHH_ADMIN_LISTENING %s\n", ln.Addr())
	done := make(chan struct{})
	go func() { srv.Serve(ln); close(done) }()
	return func() { srv.Close(); <-done }
}

// adminConfig : ce que la page lit et commande. Bannissements et comptes : avec
// SHH_COMPTES=1 (sinon ces routes répondent comme une route inconnue).
func adminConfig(cfg config.Config, d adminDeps) adminui.Config {
	hote, _, _ := net.SplitHostPort(cfg.AdminListen) // forme vérifiée par config
	c := adminui.Config{
		Acces: &adminui.Acces{Dir: cfg.DataDir}, Peers: cfg.TrustedProxies, Host: hote, Now: cfg.Now,
		State:   func() (adminui.State, error) { return adminState(cfg, d) },
		Geler:   func(f string) error { return freeze(maintenance.Gels(cfg.DataDir).Fichier(f)) },
		Retirer: func(f string) error { return unfreeze(filepath.Join(cfg.DataDir, f)) },
		Fermer: func(f maintenance.Fermeture) error {
			return poser(cfg.DataDir, maintenance.Ferme, func(p string) error { return maintenance.Fermer(p, f, time.Now()) })
		},
		Message: func(s string) error {
			return poser(cfg.DataDir, maintenance.Message, func(p string) error { return maintenance.PoserMessage(p, s) })
		},
		Version: func(s string) error {
			return poser(cfg.DataDir, maintenance.VersionMin, func(p string) error { return maintenance.PoserVersion(p, s) })
		},
	}
	if d.cpt != nil {
		c.Comptes = &adminui.Comptes{Agregats: d.cpt.Agregats, Liste: d.cpt.ListeBans, Trouver: d.cpt.Ban, Lever: d.cpt.LeverBan,
			Bannir: func(pseudo []byte, motif uint8) (compte.BanVue, error) { return bannirPseudo(d.cpt, pseudo, motif) }}
	}
	if a := d.annuaire; a != nil && a.SignalementsOuverts() {
		c.Moderation = &adminui.Moderation{Compter: a.LireModeration, Personnes: a.Personnes, Textes: a.Textes,
			Dossiers: adminui.Dossiers{File: a.Dossiers, Lire: a.Correspondance, Repondre: a.RepondreDossier, Fermer: a.FermerDossier},
			Decider:  func(n int64, etat int) error { return decider(a, d.cpt, n, etat) },
			Photo: func(p [16]byte, n int) (io.ReadCloser, int64, error) {
				f, err := a.PhotoSignalee(p, n)
				if err != nil {
					return nil, 0, err
				}
				return f, f.Size(), nil
			},
			DuBan: func(id string) (*annuaire.Personne, error) {
				h, err := d.cpt.CompteDuBan(id)
				if errors.Is(err, compte.ErrEtape) {
					return nil, nil
				}
				if err != nil {
					return nil, err
				}
				return a.DuCompte(h)
			}}
	}
	if a := d.annuaire; a != nil && a.MomentsOuverts() {
		c.Moments = &adminui.Moments{Dossiers: a.MomentsADecider, Decider: a.DeciderMoment, Fichier: a.FichierMoment}
	}
	if b := d.boites; c.Moderation != nil && b != nil && cfg.Canaux {
		c.Canaux = &adminui.Canaux{Suspendus: b.CanauxADecider, Textes: b.TextesCanal, Trancher: b.TrancherCanal}
	}
	if d.hist != nil {
		c.Historique = func() (x adminui.Historique, err error) {
			if x.Jours, err = d.hist.Jours(); err == nil {
				x.Mois, err = d.hist.Mois()
			}
			return x, err
		}
	}
	versions := adminui.LireVersions(buildID) // fixé à la compilation : lu une fois
	c.Versions = func() adminui.Versions { return versions }
	c.EntretienFile = cfg.EntretienFile // D42-71 : écrit par la machine, monté en lecture seule
	c.DemandesDir = cfg.DemandesDir     // D42-72 : demandes d'action, traitées par la machine
	c.RecueFile = recueFile(cfg)
	return c
}

// recueFile : sauvegarde envoyée depuis le tableau de bord, lue par deploy/restaurer.sh recue.
func recueFile(cfg config.Config) string { return filepath.Join(cfg.DataDir, "recue.age") }

// bannirPseudo : bannissement du compte de ce pseudo principal exact, sans signalement ni autre
// pièce (compte.ErrRequete : pas un pseudo ; compte.ErrEtape : aucun compte actif).
func bannirPseudo(s *compte.Service, pseudo []byte, motif uint8) (compte.BanVue, error) {
	h, err := s.CompteDe(pseudo)
	if err != nil {
		return compte.BanVue{}, err
	}
	return s.Bannir(h, motif)
}

// decider : la réponse du propriétaire au blocage n ; bannir passe par le bannissement de toujours (compte.Bannir).
func decider(a *annuaire.Service, s *compte.Service, n int64, etat int) error {
	if etat == annuaire.Banni {
		h, categorie, err := a.ABannir(n)
		if err != nil {
			return err
		}
		if _, err := s.Bannir(h, categorie); err != nil {
			return err
		}
	}
	return a.Decider(n, etat)
}

// poser écrit le fichier nom du dossier de données. Dates à l'epoch, comme un gel.
func poser(dir, nom string, ecrire func(fichier string) error) error {
	p := filepath.Join(dir, nom)
	if err := ecrire(p); err != nil {
		return err
	}
	sansDate(p)
	sansDate(dir)
	return nil
}

// unfreeze retire un fichier de gel ; idempotent.
func unfreeze(gel string) error {
	if err := os.Remove(gel); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	sansDate(filepath.Dir(gel)) // l'heure du dégel ne reste pas sur le dossier (freeze)
	return nil
}

// adminState : état agrégé, lu à l'instant. Rien n'est gardé d'une lecture à l'autre, sauf les derniers relevés de la
// machine.
func adminState(cfg config.Config, d adminDeps) (adminui.State, error) {
	var st adminui.State
	depuis := time.Since(d.start)
	if depuis > time.Minute {
		depuis = depuis.Truncate(time.Minute)
	}
	st.Sante = adminui.Sante{DepuisS: int64(depuis / time.Second), FichiersActif: cfg.Fichiers, SignalementsActif: cfg.Signalements, MomentsActif: cfg.Moments, CanauxActif: cfg.Canaux && cfg.Signalements,
		Pauses: maintenance.Gels(cfg.DataDir).Pauses(), ComptesActif: d.cpt != nil, Origine: cfg.Origin,
		VidagesRates: d.vidagesRates(), RelaisTurn: len(cfg.TurnURLs) != 0}
	st.Sante.AppelsOfferts = st.Sante.RelaisTurn && st.Sante.ComptesActif // comme /api/status
	st.Sante.Ferme = maintenance.Pose(filepath.Join(cfg.DataDir, maintenance.Ferme))
	st.Sante.Message = maintenance.NouveauMessage(filepath.Join(cfg.DataDir, maintenance.Message), nil).Etat()
	if v := versionMin(cfg).Etat(); v != (maintenance.Version{}) {
		st.Sante.VersionMin = v.String()
	}
	st.Sante.Maintenance = "aucune"
	if d.probes.Maintenance != nil {
		st.Sante.Maintenance, st.Sante.MaintenanceDebut, st.Sante.MaintenanceFin = d.probes.Maintenance()
	}

	// Disque illisible (système non pris en charge) : 0, la page le montre tel quel.
	libre, _ := diskFree(cfg.DataDir)
	total, _ := statfsTotal(cfg.DataDir)
	st.Stockage = adminui.Stockage{DisqueLibre: adminui.AuMio(libre), DisqueTotal: total, FichiersMax: plafondFichiers(cfg, d)}
	if b := d.boites; b != nil {
		st.Stockage.Messages, st.Stockage.MessagesMax, st.Stockage.Fichiers = b.Octets(), b.Budget(), b.OctetsFichiers()
	}

	st.Machine = d.machine.Lire()

	c := capacityOf(cfg).WithDefaults()
	st.Capacite = adminui.Capacite{EnvoisMax: c.Uploads, LecturesMax: c.Downloads, TelephonesMax: c.Telephones}

	ul, ulPic := d.probes.Uploads()
	dl, dlPic := d.probes.Downloads()
	st.Usage = adminui.Usage{Snapshot: d.probes.Usage(), EnvoisEnCours: ul, EnvoisPic: ulPic, LecturesEnCours: dl, LecturesPic: dlPic}
	if d.probes.Telephones != nil {
		st.Usage.Telephones = d.probes.Telephones()
	}

	// Accueil et santé (D42-57) : temps de réponse de la dernière heure, résumé de
	// l'historique, alertes.
	if d.probes.Latences != nil {
		st.API = d.probes.Latences()
	}
	if d.hist != nil {
		r := d.hist.Resume()
		// Déjà dans Stockage ; ici, il change sans cesse et ferait renvoyer tout l'historique.
		r.Aujourdhui.DisqueLibre = 0
		st.Historique = &r
	}
	st.Alertes = adminui.Alertes{DisqueBas: adminui.DisqueBas(st.Stockage, st.Historique)}
	return st, nil
}
