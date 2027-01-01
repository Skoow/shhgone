package api

import (
	"math"
	"net/http"
	"slices"
	"strconv"
	"time"

	"github.com/skoow/shhdrop/server/internal/maintenance"
)

// Maintenance programmée (deploy/maintenance.sh, D42-32 de la spécification) : le site lit
// l'annonce (bandeau) et, en mode « redémarrage imminent », le serveur refuse les NOUVELLES
// inscriptions ; ce qui est en cours continue.

// offres : services ouverts sur ce serveur (réglages du démarrage), pour GET /api/status.
type offres struct{ appels, compte bool }

// États d'un service, page « État du service » du site et apps : « ok » ; « maintenance »
// (redémarrage imminent : nouvelles créations fermées, ce qui est en cours continue) ;
// « suspendu » (en pause, par l'administrateur) ; « ferme » (service
// pas ouvert sur ce serveur). Rien d'autre (ni version, ni charge, ni erreur) : ce que dit ce
// serveur de lui-même, sans détail interne.
const (
	etatOK          = "ok"
	etatMaintenance = "maintenance"
	etatSuspendu    = "suspendu"
	etatFerme       = "ferme"
)

// etatService : GET /api/status. Public, sans donnée d'utilisateur : l'horaire annoncé,
// en secondes Unix (le site l'affiche à l'heure locale du visiteur ; les apps de même), et l'état
// de chaque service. {"maintenance":null,"services":{…}} sans annonce.
func (s *server) etatService(w http.ResponseWriter, _ *http.Request) {
	type annonce struct {
		Debut     int64 `json:"debut"`
		DureeMin  int64 `json:"duree_min"`
		Retour    int64 `json:"retour"`
		Imminente bool  `json:"imminente"`
		// Fermeture : heure (secondes Unix) où les nouvelles créations ferment (bandeau).
		Fermeture int64 `json:"fermeture"`
	}
	type services struct {
		Appels string `json:"appels"`
		Compte string `json:"compte"`
	}
	var a *annonce
	imminente := false
	if e := s.maint.Etat(); e.Annonce != nil {
		a = &annonce{e.Annonce.Debut.Unix(), int64(e.Annonce.Duree / time.Minute), e.Annonce.Fin().Unix(), e.Imminente, e.Annonce.Seuil().Unix()}
		imminente = e.Imminente
	}
	ferme := s.porte.Etat()
	pauses, vmin := s.gels.Pauses(), ""
	if v := s.versionMin.Etat(); v != (maintenance.Version{}) {
		vmin = v.String()
	}
	etat := func(ouvert bool, fonction string) string {
		switch {
		case !ouvert:
			return etatFerme
		case imminente, ferme != nil:
			return etatMaintenance
		case slices.Contains(pauses, fonction):
			return etatSuspendu
		}
		return etatOK
	}
	writeJSON(w, http.StatusOK, struct {
		Maintenance *annonce `json:"maintenance"`
		Services    services `json:"services"`
		// Ferme : tout est fermé (D42-267), et ce qu'en dit l'exploitant.
		Ferme *maintenance.Fermeture `json:"ferme,omitempty"`
		// Pauses : fonctions en pause (maintenance.Fonctions) ; l'app dit laquelle, et cesse de la proposer.
		Pauses []string `json:"pauses,omitempty"`
		// Message à tous, une ligne en haut de l'app ; VersionMin : en dessous, l'app demande à être mise à jour.
		Message    string `json:"message,omitempty"`
		VersionMin string `json:"version_min,omitempty"`
	}{a, services{Appels: etat(s.offres.appels, maintenance.Appels), Compte: etat(s.offres.compte, maintenance.Comptes)}, ferme,
		pauses, s.message.Etat(), vmin})
}

// refusMaintenance : en mode « redémarrage imminent », répond 503 {"error":"maintenance",
// "retour":<secondes Unix>, "retry_after_s"} (Retry-After jusqu'au retour estimé) et rend vrai.
// À appeler en tête de l'inscription.
func (s *server) refusMaintenance(w http.ResponseWriter) bool {
	e := s.maint.Etat()
	if !e.Imminente {
		return false
	}
	fin := e.Annonce.Fin()
	secs := max(1, int64(math.Ceil(fin.Sub(s.now()).Seconds())))
	w.Header().Set("Retry-After", strconv.FormatInt(secs, 10))
	writeJSON(w, http.StatusServiceUnavailable, struct {
		Error  string `json:"error"`
		Retour int64  `json:"retour"`
		Retry  int64  `json:"retry_after_s"`
	}{"maintenance", fin.Unix(), secs})
	return true
}

// refusGel : 503 frozen si l'exploitant a mis la fonction en pause.
func (s *server) refusGel(w http.ResponseWriter, fonction string) bool {
	if !s.gels.Gele(fonction) {
		return false
	}
	writeErr(w, http.StatusServiceUnavailable, "frozen")
	return true
}
