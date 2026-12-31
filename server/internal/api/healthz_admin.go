package api

import (
	"net/http"

	"github.com/skoow/shhdrop/server/internal/maintenance"
)

// EtatLocal : GET /healthz/admin, lu par « shhdrop admin etat » (décision du propriétaire du
// 6 décembre, campagne d'essais, n° 37) : le processus de la commande ne voit pas la mémoire du
// serveur, il la lui demande ici. Que des booléens et les deux heures publiques de la maintenance.
type EtatLocal struct {
	ComptesGeles  bool `json:"comptes_geles"`
	FichiersGeles bool `json:"fichiers_geles"`
	// Ferme : tout est fermé, app et site (D42-267).
	Ferme bool `json:"ferme,omitempty"`
	// Maintenance : « aucune », « annoncee » (bandeau) ou « imminente » (créations refusées) ;
	// MaintenanceDebut, MaintenanceFin : heures annoncées (secondes Unix), 0 sans maintenance.
	Maintenance      string `json:"maintenance"`
	MaintenanceDebut int64  `json:"maintenance_debut,omitempty"`
	MaintenanceFin   int64  `json:"maintenance_fin,omitempty"`
}

// etatLocal : GET /healthz/admin, comme /healthz : boucle locale seulement (dans le conteneur ;
// Caddy, qui pose X-Shh-Client-IP, et toute requête distante reçoivent 404), non limité, hors de
// /api. Aucune action possible ici.
func (s *server) etatLocal(w http.ResponseWriter, r *http.Request) {
	if !appelLocal(r) {
		writeErr(w, http.StatusNotFound, "not_found")
		return
	}
	e := EtatLocal{ComptesGeles: maintenance.Gele(s.gelComptes), FichiersGeles: maintenance.Gele(s.gelFichiers), Ferme: s.porte.Etat() != nil}
	e.Maintenance, e.MaintenanceDebut, e.MaintenanceFin = s.etatMaintenance()
	writeJSON(w, http.StatusOK, e)
}

// etatMaintenance : « aucune », « annoncee » (bandeau seulement) ou « imminente » (créations
// refusées), avec les heures annoncées ; même lecture que /api/status.
func (s *server) etatMaintenance() (string, int64, int64) {
	m := s.maint.Etat()
	if m.Annonce == nil {
		return "aucune", 0, 0
	}
	etat := "annoncee"
	if m.Imminente {
		etat = "imminente"
	}
	return etat, m.Annonce.Debut.Unix(), m.Annonce.Fin().Unix()
}
