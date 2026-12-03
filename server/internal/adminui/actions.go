package adminui

import (
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
)

// Boutons d'action de la section « Entretien » (D42-72). Le serveur, exposé à Internet, ne lance
// RIEN sur la machine : sur un POST authentifié, il dépose dans un dossier dédié
// (SHH_ENTRETIEN_DEMANDES, seul dossier monté en écriture avec /data, séparé de l'état lu en
// lecture seule) un fichier dont le NOM est une action de la liste fermée ci-dessous. Sur la
// machine, deploy/entretien-action.sh (minuteur systemd, chaque minute, en root) ne regarde que ce
// nom, jamais le contenu, efface tout le reste, limite chaque action à une fois par 15 min, n'en
// lance qu'une à la fois, envoie un e-mail au propriétaire et écrit le résultat dans l'état
// d'entretien. Aucun paramètre, aucun texte venu de la page n'atteint une commande.
//
// Pire cas d'un conteneur piraté (risque accepté, deploy/README.md) : déposer ces demandes, donc
// lancer une sauvegarde, des mises à jour Debian ou la vérification d'une Release signée, au plus
// quatre fois par heure chacune, chaque fois avec un e-mail au propriétaire.

// Actions : la liste fermée (même liste dans deploy/entretien-action.sh).
var Actions = [...]string{"sauvegarde", "systeme", "site"}

// maxAction : taille maximale du corps (nom d'action).
const maxAction = 16

func actionConnue(nom string) bool {
	for _, a := range Actions {
		if nom == a {
			return true
		}
	}
	return false
}

// demanderAction : POST /api/entretien/action, corps text/plain = nom d'une action de la liste.
// 202 : demande déposée ; 400 : action inconnue ; 409 : une demande de cette action attend déjà
// la machine ; 404 (refuse) : boutons non configurés. Protection contre les requêtes forgées
// par un autre site (CSRF) : le jeton, dans l'en-tête Authorization, qu'un autre site ne peut
// pas poser (aucune autorisation CORS n'est jamais donnée ; aucun cookie), et hoteOK (DNS
// rebinding) ; aucun autre en-tête n'est lu (spec §36 S2, liste blanche).
func (a *admin) demanderAction(w http.ResponseWriter, r *http.Request) {
	if a.c.DemandesDir == "" {
		refuse(w)
		return
	}
	var tampon [maxAction + 1]byte
	n, err := io.ReadFull(r.Body, tampon[:])
	if (err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF)) || n > maxAction ||
		!actionConnue(string(tampon[:n])) {
		write(w, http.StatusBadRequest, []byte(`{"error":"action_inconnue"}`))
		return
	}
	nom := string(tampon[:n])
	// O_EXCL : jamais un fichier existant (ni un lien) suivi ou réécrit. Le contenu (le nom de
	// l'action) n'est pas lu par la machine : seul le nom du fichier compte.
	f, err := os.OpenFile(filepath.Join(a.c.DemandesDir, nom), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o640)
	if errors.Is(err, fs.ErrExist) {
		write(w, http.StatusConflict, []byte(`{"error":"deja_demandee"}`))
		return
	}
	if err != nil {
		write(w, http.StatusInternalServerError, []byte(`{"error":"internal"}`))
		return
	}
	_, err = f.WriteString(nom)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		write(w, http.StatusInternalServerError, []byte(`{"error":"internal"}`))
		return
	}
	write(w, http.StatusAccepted, []byte(`{"ok":true}`))
}

// demandesEnAttente : boutons possibles, et demandes déposées que la machine n'a pas encore prises.
func (a *admin) demandesEnAttente(e *Entretien) {
	if a.c.DemandesDir == "" {
		return
	}
	e.Actions.Possibles = true
	for _, x := range []struct {
		nom string
		act *EntAction
	}{{"sauvegarde", &e.Actions.Sauvegarde}, {"systeme", &e.Actions.Systeme}, {"site", &e.Actions.Site}} {
		if _, err := os.Lstat(filepath.Join(a.c.DemandesDir, x.nom)); err == nil {
			x.act.EnAttente = true
		}
	}
}
