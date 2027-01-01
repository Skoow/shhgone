package main

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/skoow/shhdrop/server/internal/adminui"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/maintenance"
)

// Codes de sortie : 0 ok, 1 opération échouée, 2 erreur d'usage.
// La sortie ne reprend jamais l'argument reçu (il peut contenir un secret).
// Les commandes ne créent jamais le dossier de données ni ses bases : il doit exister et
// contenir comptes.db. Chaque réussite affiche le chemin absolu du dossier.
func runAdmin(args []string, cfg config.Config, stdin io.Reader, stdout, stderr io.Writer) int {
	usage := func(msg string) int {
		fmt.Fprintln(stderr, msg)
		fmt.Fprintln(stderr, "usage: shhdrop admin etat")
		fmt.Fprintln(stderr, "       shhdrop admin freeze|unfreeze [comptes|fichiers] (sans rien : les deux)")
		fmt.Fprintln(stderr, "       shhdrop admin fermer|ouvrir (tout, app et site)")
		fmt.Fprintln(stderr, "       shhdrop admin bannir - [--motif 1..10] (pseudo exact sur l'entrée standard ; compte bloqué 7 jours, puis effacé)")
		fmt.Fprintln(stderr, "       shhdrop admin bannis liste | lever <B-…>")
		fmt.Fprintln(stderr, "       shhdrop admin panneau 7|15|30 | couper")
		fmt.Fprintln(stderr, aideCourte)
		return 2
	}
	fail := func(err error) int {
		fmt.Fprintln(stderr, "erreur:", publicMessage(err)) // jamais une erreur système
		return 1
	}
	if len(args) == 0 {
		return usage("commande admin manquante")
	}
	switch args[0] {
	case "help", "--help", "-h", "aide":
		fmt.Fprint(stdout, aideAdmin)
		return 0
	case "bannir", "bannis":
		return runBannis(args, cfg, stdin, stdout, stderr, usage, fail)
	case "etat":
		if len(args) != 1 {
			return usage("etat n'a pas d'argument")
		}
		return runEtat(cfg, stdout, stderr)
	case "freeze", "unfreeze":
		return runGel(args, cfg, stdout, usage, fail)
	case "fermer", "ouvrir":
		if len(args) != 1 {
			return usage(args[0] + " n'a pas d'argument")
		}
		return runPorte(args[0] == "fermer", cfg, stdout, fail)
	case "panneau":
		return runPanneau(args[1:], cfg, stdout, usage, fail)
	default:
		return usage("commande admin inconnue")
	}
}

// runPanneau : « panneau 7|15|30 » (lien à usage unique, secret : deploy/admin-lien.sh ne le montre que dans un terminal) et
// « panneau couper ».
func runPanneau(args []string, cfg config.Config, stdout io.Writer, usage func(string) int, fail func(error) int) int {
	var jours int
	if len(args) == 1 {
		jours, _ = strconv.Atoi(args[0])
	}
	couper := len(args) == 1 && args[0] == "couper"
	if !couper && !slices.Contains(adminui.DureesSession[:], jours) {
		return usage("panneau : durée de la session, 7, 15 ou 30 jours, ou couper")
	}
	dir, err := adminDataDir(cfg.DataDir)
	if err != nil {
		return fail(err)
	}
	a := &adminui.Acces{Dir: dir}
	if couper {
		if err := a.Couper(); err != nil {
			return fail(err)
		}
		fmt.Fprintln(stdout, "Panneau fermé partout : plus aucune session, plus aucun lien.")
		return 0
	}
	lien, err := a.Lien(jours, time.Now())
	if err != nil {
		return fail(err)
	}
	fmt.Fprintf(stdout, "http://%s/#%s\n", adminui.Local, lien)
	return 0
}

// runGel : « freeze|unfreeze [<fonction>] » (maintenance.Fonctions) ; sans rien, comptes et fichiers (deploy/urgence.sh).
func runGel(args []string, cfg config.Config, stdout io.Writer, usage func(string) int, fail func(error) int) int {
	fonctions := []string{maintenance.Comptes, maintenance.Fichiers}
	switch {
	case len(args) == 1:
	case len(args) == 2 && slices.Contains(maintenance.Fonctions[:], args[1]):
		fonctions = args[1:]
	default:
		return usage(args[0] + " : " + strings.Join(maintenance.Fonctions[:], ", ") + ", ou rien pour comptes et fichiers")
	}
	dir, err := adminDataDir(cfg.DataDir)
	if err != nil {
		return fail(err)
	}
	faire, fait := freeze, "en pause"
	if args[0] == "unfreeze" {
		faire, fait = unfreeze, "de retour"
	}
	for _, f := range fonctions {
		if err := faire(maintenance.Gels(dir).Fichier(f)); err != nil {
			return fail(err)
		}
	}
	fmt.Fprintf(stdout, "%s : %s (%s)\n", strings.Join(fonctions, ", "), fait, dir)
	return 0
}

// runPorte : « fermer » et « ouvrir », tout, app et site (D42-267) ; sans message ni heure (ceux du
// panneau) : le secours quand il n'est pas joignable.
func runPorte(ferme bool, cfg config.Config, stdout io.Writer, fail func(error) int) int {
	dir, err := adminDataDir(cfg.DataDir)
	if err != nil {
		return fail(err)
	}
	if !ferme {
		if err := unfreeze(filepath.Join(dir, maintenance.Ferme)); err != nil {
			return fail(err)
		}
		fmt.Fprintf(stdout, "app et site rouverts (%s)\n", dir)
		return 0
	}
	err = poser(dir, maintenance.Ferme, func(p string) error { return maintenance.Fermer(p, maintenance.Fermeture{}, time.Now()) })
	if err != nil {
		return fail(err)
	}
	fmt.Fprintf(stdout, "app et site fermés (%s) ; rouvrir : shhdrop admin ouvrir\n", dir)
	return 0
}

// runBannis : « bannir - » et « bannis … » (conception du compte §13, §21.11, §21.14.5).
// Exige SHH_COMPTES=1 (clé du serveur) et une comptes.db existante. Le pseudo se lit sur l'entrée
// standard, jamais en argument (historique du shell, /proc/<pid>/cmdline) ; la sortie ne le
// reprend jamais : seulement l'identifiant B-…. Le compte est bloqué (D42-167) ; le serveur
// l'efface 7 jours plus tard, sauf « bannis lever <B-…> ». La limite de 20 bannissements par heure
// ne vaut ici que pour cette commande (mémoire du processus) : qui l'exécute a déjà la machine.
func runBannis(args []string, cfg config.Config, stdin io.Reader, stdout, stderr io.Writer,
	usage func(string) int, fail func(error) int) int {
	motif := uint8(10)
	var id, action string
	if args[0] == "bannir" {
		if len(args) < 2 || args[1] != "-" {
			return usage("bannir lit le pseudo sur l'entrée standard : shhdrop admin bannir -")
		}
		switch r := args[2:]; {
		case len(r) == 0:
		case len(r) == 2 && r[0] == "--motif":
			n, err := strconv.Atoi(r[1])
			if err != nil || n < 1 || n > 10 {
				return usage("--motif 1 à 10")
			}
			motif = uint8(n)
		default:
			return usage("bannir : option inconnue")
		}
	} else {
		if len(args) < 2 {
			return usage("bannis : action manquante")
		}
		action = args[1]
		switch {
		case action == "liste" && len(args) == 2:
		case action == "lever" && len(args) == 3:
			id = args[2]
		default:
			return usage("bannis : action ou arguments inconnus")
		}
	}
	if !cfg.Comptes {
		return usage("bannir et bannis exigent SHH_COMPTES=1 (et SHH_COMPTES_CLE_FILE)")
	}
	var pseudo []byte
	if args[0] == "bannir" {
		lu, err := lireSaisie(stdin, stderr)
		if err != nil {
			return usage(err.Error())
		}
		defer clear(lu)
		var ok bool
		if pseudo, ok = seuleLigne(lu); !ok {
			return usage("entrée standard : une seule ligne attendue (le pseudo)")
		}
	}
	dir, err := adminDataDir(cfg.DataDir)
	if err != nil {
		return fail(err)
	}
	cles, err := compte.LireCles(cfg.ComptesCleFile)
	if err != nil {
		return fail(shown(err.Error()))
	}
	db, err := compte.OuvrirBase(filepath.Join(dir, "comptes.db"))
	if errors.Is(err, compte.ErrBaseVersion) {
		return fail(shown(err.Error()))
	}
	if err != nil {
		return fail(err)
	}
	defer db.Close()
	now := cfg.Now
	if now == nil {
		now = time.Now
	}
	cs, err := compte.NewService(compte.Config{DB: db, Cles: cles, Limites: limits.New(now), Now: now})
	if err != nil {
		return fail(err)
	}
	defer cs.Close()
	if args[0] == "bannis" {
		return bannisCmd(cs, action, id, dir, stdout, stderr, usage, fail)
	}
	b, err := bannirPseudo(cs, pseudo, motif)
	switch {
	case errors.Is(err, compte.ErrRequete):
		return usage("ce n'est pas un pseudo : rien n'a été fait")
	case errors.Is(err, compte.ErrEtape):
		fmt.Fprintf(stderr, "introuvable : aucun compte actif avec ce pseudo exact, ou déjà banni (%s ; rien n'a été fait)\n", dir)
		return 1
	case err != nil:
		return fail(err)
	}
	fmt.Fprintf(stdout, "compte banni %s (motif %d) ; %s (%s)\n", b.ID, b.Motif, etatCompte(b), dir)
	return 0
}

func etatBan(v compte.BanVue) string {
	return fmt.Sprintf("%s depuis le %s, motif %d, %s", v.ID, v.Debut, v.Motif, etatCompte(v))
}

func etatCompte(v compte.BanVue) string {
	if v.Efface == "" {
		return "compte effacé"
	}
	return "compte bloqué, effacé le " + v.Efface
}

// bannisCmd : liste (toutes les pages) ou levée d'un bannissement ; l'état d'avant est affiché.
func bannisCmd(cs *compte.Service, action, id, dir string, stdout, stderr io.Writer,
	usage func(string) int, fail func(error) int) int {
	if action == "liste" {
		for page := 0; ; page++ {
			l, total, err := cs.ListeBans(page)
			if err != nil {
				return fail(err)
			}
			for _, v := range l {
				fmt.Fprintln(stdout, etatBan(v))
			}
			if (page+1)*50 >= total {
				fmt.Fprintf(stdout, "%s (%s)\n", pluriel(total, "bannissement", "bannissements"), dir)
				return 0
			}
		}
	}
	avant, err := cs.LeverBan(id)
	switch {
	case errors.Is(err, compte.ErrRequete):
		return usage("identifiant B-XXXX-XXXX-XXXXX invalide")
	case errors.Is(err, compte.ErrEtape):
		fmt.Fprintf(stderr, "introuvable : aucun bannissement sous cet identifiant (%s)\n", dir)
		return 1
	case err != nil:
		return fail(err)
	}
	fmt.Fprintln(stdout, "avant :", etatBan(avant))
	effet := "compte rendu"
	if avant.Efface == "" {
		effet = "pseudo exact et passkeys de nouveau disponibles ; le compte effacé ne revient pas"
	}
	fmt.Fprintf(stdout, "après : levé (%s) (%s)\n", effet, dir)
	return 0
}

// adminDataDir : chemin absolu d'un dossier existant qui contient comptes.db.
func adminDataDir(dir string) (string, error) {
	if !filepath.IsAbs(dir) {
		return "", shownf("SHH_DATA_DIR doit être un chemin absolu (dossier contenant comptes.db) : %q", dir)
	}
	fi, err := os.Lstat(filepath.Join(dir, "comptes.db"))
	if err != nil || !fi.Mode().IsRegular() {
		return "", shownf("SHH_DATA_DIR %s ne contient pas comptes.db : mauvais dossier ? (rien n'a été fait)", dir)
	}
	return dir, nil
}

// seuleLigne : la seule ligne non vide de b (sous-tranche de b, sans copie), espaces retirés.
func seuleLigne(b []byte) ([]byte, bool) {
	var ligne []byte
	for len(b) > 0 {
		l := b
		if i := bytes.IndexByte(b, '\n'); i >= 0 {
			l, b = b[:i], b[i+1:]
		} else {
			b = nil
		}
		if l = bytes.TrimSpace(l); len(l) == 0 {
			continue
		}
		if ligne != nil {
			return nil, false
		}
		ligne = l
	}
	return ligne, ligne != nil
}

// freeze crée un fichier de gel (0600) dans un dossier existant ; idempotent.
// Dates du fichier et du dossier de données remises à l'epoch tout de suite (elles donnaient
// l'heure du gel à la milliseconde) ; leur ctime est ramené par le janitor
// (janitor.brouillerDates), à la minute près. Au mieux : un échec de Chtimes ne change
// pas le gel.
func freeze(gel string) error {
	f, err := os.OpenFile(gel, os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	sansDate(gel)
	sansDate(filepath.Dir(gel))
	return nil
}

// sansDate : dates de contenu et d'accès de p à l'epoch, au mieux.
func sansDate(p string) { _ = os.Chtimes(p, time.Unix(0, 0), time.Unix(0, 0)) }
