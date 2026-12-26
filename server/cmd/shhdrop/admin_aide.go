package main

// Aide, état et salons signalés en ligne de commande (décision du propriétaire du 6 décembre,
// campagne d'essais, n° 37 ; ADMIN-12, ADMIN-13) : la commande de secours (SSH seul, parfois
// depuis un téléphone) doit suffire sans le tableau de bord, désactivé par défaut.

import (
	"bufio"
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
  etat                  gel, maintenance, ventes, alertes et nombre de salons signalés
  signales              salons signalés en cours : catégories, places, échéance, créateur
                        (sans référence : pour agir, il faut le lien d'invitation)
  destroy -             détruit un partage ou un salon par son lien : le lien est demandé
                        (saisie masquée, validée par Entrée), jamais en argument
  bannir - [--motif N]  bannit le créateur d'un salon : compte bloqué 7 jours, puis effacé
                        (lien d'invitation demandé comme pour destroy ; N de 1 à 10,
                        catégorie du motif)
  bannis liste          bannissements en cours
  bannis lever <B-…>    lève un bannissement (compte rendu s'il n'est pas encore effacé)
  paiement revoquer <commande>
                        révoque le pass d'une commande (32 caractères hexadécimaux)
  paiement revoquer-pass <empreinte>
                        révoque un pass par son empreinte (64 caractères hexadécimaux)
  paiement offerts      accès offerts : empreinte, état, dates et nom donné
  paiement ventes suspendre | retablir | etat
                        suspend ou rouvre les ventes (gardé après un redémarrage)
  freeze | unfreeze     suspend ou rétablit les nouveaux envois et salons
  wipe --yes            URGENCE : efface tous les partages ET tous les salons (gel posé d'abord) ;
                        pas la messagerie ni les comptes
`

// aideCourte : seule ligne ajoutée après une erreur d'usage (plus les quatre lignes d'usage
// répétées à chaque erreur).
const aideCourte = "aide : shhdrop admin help"

// lireLienSaisi : le lien, depuis un terminal (invite sur stderr, saisie sans écho quand le
// système le permet, validée par Entrée : la première ligne suffit, plus besoin de Ctrl-D), ou
// depuis un tuyau (lu jusqu'à la fin, comme avant). Le lien n'est jamais réaffiché.
func lireLienSaisi(stdin io.Reader, stderr io.Writer) ([]byte, error) {
	f, ok := stdin.(*os.File)
	if !ok {
		return lireLien(stdin)
	}
	fi, err := f.Stat()
	if err != nil || fi.Mode()&os.ModeCharDevice == 0 {
		return lireLien(stdin)
	}
	fmt.Fprint(stderr, "Collez le lien, puis Entrée (rien ne s'affiche) : ")
	retablir := sansEcho(f)
	defer fmt.Fprintln(stderr)
	defer retablir()
	return lireLigne(f)
}

// lireLigne : la première ligne (sans le saut de ligne), bornée, dans un seul tampon.
func lireLigne(r io.Reader) ([]byte, error) {
	buf := make([]byte, 0, maxStdinLink+1)
	var un [1]byte
	for {
		n, err := r.Read(un[:])
		if n == 1 {
			if un[0] == '\n' {
				return buf, nil
			}
			if len(buf) == maxStdinLink {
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

var nomsCategories = [10]string{"Terrorisme", "Abus sexuels sur mineurs", "Contenu sexuel non consenti",
	"Violence ou menaces", "Haine ou discrimination", "Harcèlement", "Piratage ou logiciel malveillant",
	"Arnaque", "Données personnelles exposées", "Autre"}

// pluriel : « 1 salon », « 2 salons ».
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
	oui := func(b bool, vrai, faux string) string {
		if b {
			return vrai
		}
		return faux
	}
	fmt.Fprintln(stdout, "Créations :", oui(e.Gel, "GELÉES (shhdrop admin unfreeze pour rétablir)", "ouvertes"))
	switch e.Maintenance {
	case "annoncee", "imminente":
		quand := time.Unix(e.MaintenanceDebut, 0).In(paris()).Format("02/01 à 15:04")
		fin := time.Unix(e.MaintenanceFin, 0).In(paris()).Format("02/01 à 15:04")
		etat := "annoncée"
		if e.Maintenance == "imminente" {
			etat = "IMMINENTE : nouveaux envois, salons, comptes et commandes refusés"
		}
		fmt.Fprintf(stdout, "Maintenance : %s (début %s, fin prévue %s, heure de Paris)\n", etat, quand, fin)
	default:
		fmt.Fprintln(stdout, "Maintenance : aucune")
	}
	if e.Paiement {
		fmt.Fprintln(stdout, "Ventes :", oui(e.VentesSuspendues, "SUSPENDUES", "ouvertes"))
	} else {
		fmt.Fprintln(stdout, "Ventes : paiement désactivé")
	}
	fmt.Fprintln(stdout, "Signalements :", oui(e.AlerteSignal, "ALERTE (au moins 5 dans l'heure, d'au moins 3 connexions)", "rien d'anormal dans l'heure"))
	if e.SalonActif {
		graves := 0
		for _, s := range e.Salons {
			if s.Categories[0]+s.Categories[1] > 0 {
				graves++
			}
		}
		l := fmt.Sprintf("Salons signalés en attente : %d", len(e.Salons))
		if graves > 0 {
			l += fmt.Sprintf(" (dont %d pour terrorisme ou mineurs : URGENT)", graves)
		}
		if len(e.Salons) > 0 {
			l += " ; détail : shhdrop admin signales"
		}
		fmt.Fprintln(stdout, l)
	}
	return 0
}

// runSignales : « shhdrop admin signales ».
func runSignales(cfg config.Config, stdout, stderr io.Writer) int {
	e, err := etatLocal(cfg)
	if err != nil {
		fmt.Fprintln(stderr, "serveur injoignable : il est arrêté, ou il démarre (deploy/deploy.sh status)")
		return 1
	}
	if !e.SalonActif {
		fmt.Fprintln(stdout, "salons désactivés (SHH_SALONS) : aucun salon signalé possible")
		return 0
	}
	if len(e.Salons) == 0 {
		fmt.Fprintln(stdout, "aucun salon signalé en cours")
		return 0
	}
	w := bufio.NewWriter(stdout)
	for i, s := range e.Salons {
		var cats []string
		for c, n := range s.Categories {
			if n > 0 {
				cats = append(cats, fmt.Sprintf("%s × %d", nomsCategories[c], n))
			}
		}
		grave := ""
		if s.Categories[0]+s.Categories[1] > 0 {
			grave = "URGENT · "
		}
		efface := "dans plus de 6 h"
		if s.Efface == "moins_6h" {
			efface = "dans moins de 6 h"
		}
		fmt.Fprintf(w, "%d. %s%s\n   %d sur %d places occupées · s'efface %s\n", i+1, grave, strings.Join(cats, ", "),
			s.Sieges, s.Places, efface)
		if s.Compte {
			// Plus d'âge ni d'ancienneté du compte (décision du propriétaire du 6 décembre,
			// campagne d'essais, réponse finale sur ADMIN-3).
			fmt.Fprintf(w, "   créateur : un compte · %s\n", pluriel(s.AutresSalons, "autre salon vivant", "autres salons vivants"))
		} else {
			fmt.Fprintln(w, "   créateur : sans compte")
		}
	}
	fmt.Fprintln(w, "Pour agir : le lien d'invitation (écrit par la personne qui signale) avec « destroy - » ou « bannir - »,")
	fmt.Fprintln(w, "ou le tableau de bord (Modération), qui agit sans le lien.")
	if err := w.Flush(); err != nil {
		return 1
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
