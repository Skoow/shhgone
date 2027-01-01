package main

// Aide et état en ligne de commande (décision du propriétaire du 6 décembre, campagne d'essais, n° 37 ;
// ADMIN-12, ADMIN-13) : la commande de secours (SSH seul, parfois depuis un téléphone) doit
// suffire sans le tableau de bord, désactivé par défaut.

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/skoow/shhdrop/server/internal/api"
	"github.com/skoow/shhdrop/server/internal/config"
)

// aideAdmin : « shhdrop admin help ». Sur la machine, chaque commande se tape
// « cd /opt/shhdrop && sudo deploy/deploy.sh admin … » (deploy/README.md §4).
const aideAdmin = `Commandes d'administration (sur la machine : cd /opt/shhdrop && sudo deploy/deploy.sh admin <commande>)

  help                  cette aide
  etat                  gel et maintenance
  bannir - [--motif N]  bannit le compte d'un pseudo exact : bloqué 7 jours, puis effacé (le
                        pseudo est demandé, saisie masquée validée par Entrée, jamais en
                        argument ; N de 1 à 10, catégorie du motif)
  bannis liste          bannissements en cours
  bannis lever <B-…>    lève un bannissement (compte rendu s'il n'est pas encore effacé)
  freeze | unfreeze [comptes|contacts|messages|appels|fichiers|position]
                        met une fonction en pause ou la rétablit ; sans rien : nouveaux comptes et
                        nouveaux fichiers. messages et position : l'app seule les tient
  panneau 7|15|30       lien à usage unique vers le panneau, valable 10 minutes ; la session dure
                        7, 15 ou 30 jours (deploy/admin-lien.sh le montre)
  panneau couper        ferme toutes les sessions du panneau
  fermer | ouvrir       ferme ou rouvre tout, app et site ; rien n'est effacé
`

// aideCourte : seule ligne ajoutée après une erreur d'usage (plus les quatre lignes d'usage
// répétées à chaque erreur).
const aideCourte = "aide : shhdrop admin help"

// maxSaisie : longueur maximale lue sur l'entrée standard.
const maxSaisie = 4096

// lireSaisie : le pseudo, depuis un terminal (invite sur stderr, saisie sans écho quand le système
// le permet, validée par Entrée) ou depuis un tuyau (lu jusqu'à la fin), dans un seul tampon à
// effacer par l'appelant. Jamais réaffiché.
func lireSaisie(stdin io.Reader, stderr io.Writer) ([]byte, error) {
	f, ok := stdin.(*os.File)
	if ok {
		fi, err := f.Stat()
		ok = err == nil && fi.Mode()&os.ModeCharDevice != 0
	}
	if !ok {
		buf := make([]byte, maxSaisie+1)
		n, err := io.ReadFull(stdin, buf)
		if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
			clear(buf)
			return nil, errors.New("entrée standard illisible")
		}
		if n > maxSaisie {
			clear(buf)
			return nil, errors.New("entrée standard trop longue")
		}
		return buf[:n], nil
	}
	fmt.Fprint(stderr, "Pseudo exact, puis Entrée (rien ne s'affiche) : ")
	retablir := sansEcho(f)
	defer fmt.Fprintln(stderr)
	defer retablir()
	return lireLigne(f)
}

// lireLigne : la première ligne (sans le saut de ligne), bornée, dans un seul tampon.
func lireLigne(r io.Reader) ([]byte, error) {
	buf := make([]byte, 0, maxSaisie+1)
	var un [1]byte
	for {
		n, err := r.Read(un[:])
		if n == 1 {
			if un[0] == '\n' {
				return buf, nil
			}
			if len(buf) == maxSaisie {
				clear(buf)
				return nil, errors.New("entrée trop longue")
			}
			buf = append(buf, un[0])
		}
		if errors.Is(err, io.EOF) {
			return buf, nil
		}
		if err != nil {
			clear(buf)
			return nil, errors.New("entrée standard illisible")
		}
	}
}

// etatLocal : état du serveur en marche, demandé à GET /healthz/admin sur la boucle locale (la
// commande tourne dans le même conteneur ; elle ne voit pas la mémoire du serveur).
func etatLocal(cfg config.Config) (api.EtatLocal, error) {
	_, port, err := net.SplitHostPort(cfg.Listen)
	if err != nil {
		return api.EtatLocal{}, err
	}
	// Proxy : nil. Jamais de variable HTTP_PROXY ici : la requête doit rester locale.
	c := &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{Proxy: nil}}
	resp, err := c.Get("http://" + net.JoinHostPort("127.0.0.1", port) + "/healthz/admin")
	if err != nil {
		return api.EtatLocal{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return api.EtatLocal{}, fmt.Errorf("statut %d", resp.StatusCode)
	}
	var e api.EtatLocal
	err = json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&e)
	return e, err
}

// pluriel : « 1 bannissement », « 2 bannissements ».
func pluriel(n int, un, plusieurs string) string {
	if n >= 2 || n <= -2 {
		return fmt.Sprintf("%d %s", n, plusieurs)
	}
	return fmt.Sprintf("%d %s", n, un)
}

// runEtat : « shhdrop admin etat ».
func runEtat(cfg config.Config, stdout, stderr io.Writer) int {
	e, err := etatLocal(cfg)
	if err != nil {
		fmt.Fprintln(stderr, "serveur injoignable : il est arrêté, ou il démarre (deploy/deploy.sh status)")
		return 1
	}
	if len(e.Pauses) == 0 {
		fmt.Fprintln(stdout, "En pause : rien")
	} else {
		fmt.Fprintf(stdout, "EN PAUSE : %s (shhdrop admin unfreeze <fonction> pour rétablir)\n", strings.Join(e.Pauses, ", "))
	}
	if e.Ferme {
		fmt.Fprintln(stdout, "App et site : FERMÉS (shhdrop admin ouvrir pour rouvrir)")
	}
	switch e.Maintenance {
	case "annoncee", "imminente":
		quand := time.Unix(e.MaintenanceDebut, 0).In(paris()).Format("02/01 à 15:04")
		fin := time.Unix(e.MaintenanceFin, 0).In(paris()).Format("02/01 à 15:04")
		etat := "annoncée"
		if e.Maintenance == "imminente" {
			etat = "IMMINENTE : nouveaux comptes et nouveaux fichiers refusés"
		}
		fmt.Fprintf(stdout, "Maintenance : %s (début %s, fin prévue %s, heure de Paris)\n", etat, quand, fin)
	default:
		fmt.Fprintln(stdout, "Maintenance : aucune")
	}
	return 0
}

// paris : fuseau de Paris (heure annoncée de la maintenance) ; UTC si la base des fuseaux manque.
func paris() *time.Location {
	if l, err := time.LoadLocation("Europe/Paris"); err == nil {
		return l
	}
	return time.UTC
}
