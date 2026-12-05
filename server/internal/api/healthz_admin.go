package api

import (
	"errors"
	"net/http"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/salon"
)

// EtatLocal : GET /healthz/admin, lu par « shhdrop admin etat » et « shhdrop admin signales »
// (décision du propriétaire du 6 décembre, campagne d'essais, n° 37 : la ligne de commande voit
// l'état et les salons signalés sans le tableau de bord, désactivé par défaut). Le processus de
// la commande ne voit pas la mémoire du serveur : il la lui demande ici. Que des booléens, des
// nombres et deux heures publiques (la maintenance annoncée) ; aucune référence ni identifiant.
type EtatLocal struct {
	Gel bool `json:"creations_gelees"`
	// Maintenance : « aucune », « annoncee » (bandeau) ou « imminente » (créations refusées) ;
	// MaintenanceDebut, MaintenanceFin : heures annoncées (secondes Unix), 0 sans maintenance.
	Maintenance      string `json:"maintenance"`
	MaintenanceDebut int64  `json:"maintenance_debut,omitempty"`
	MaintenanceFin   int64  `json:"maintenance_fin,omitempty"`
	// Paiement : SHH_PAIEMENT=1 ; VentesSuspendues : suspendues depuis le tableau de bord.
	Paiement         bool                `json:"paiement"`
	VentesSuspendues bool                `json:"ventes_suspendues"`
	AlerteSignal     bool                `json:"reports_alert"`
	SalonActif       bool                `json:"salon_actif"`
	Salons           []SalonSignaleLocal `json:"salons_signales"`
}

// SalonSignaleLocal : un salon vivant signalé : mêmes renseignements que la page Modération,
// sans aucune référence : catégories (indice = code − 1), places, échéance grossière, et pour
// un salon créé par un compte, l'âge du compte, son ancienneté et ses autres salons vivants.
type SalonSignaleLocal struct {
	Categories      [salon.NbCategories]int `json:"categories"`
	Places          int                     `json:"places"`
	Sieges          int                     `json:"sieges"`
	Efface          string                  `json:"efface"` // « moins_6h » ou « 6_24h » (jamais l'heure)
	Compte          bool                    `json:"compte"`
	AgeJours        int                     `json:"age_jours"`
	AncienneteJours int                     `json:"anciennete_jours"`
	AutresSalons    int                     `json:"autres_salons"`
}

// etatLocal : GET /healthz/admin, comme /healthz : boucle locale seulement (dans le conteneur ;
// Caddy, qui pose X-Shh-Client-IP, et toute requête distante reçoivent 404), non limité, hors de
// /api. Aucune action possible ici : détruire ou bannir passe par le lien (« shhdrop admin
// destroy - », « bannir - ») ou le tableau de bord.
func (s *server) etatLocal(comptes *compte.Service, pai *paiement.Service) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !appelLocal(r) {
			writeErr(w, http.StatusNotFound, "not_found")
			return
		}
		now := s.svc.Now()
		e := EtatLocal{Gel: s.svc.Frozen(), Maintenance: "aucune", Paiement: pai != nil,
			AlerteSignal: s.reports.alert(now), SalonActif: s.salons != nil, Salons: []SalonSignaleLocal{}}
		if pai != nil {
			e.VentesSuspendues = pai.Suspendue()
		}
		e.Maintenance, e.MaintenanceDebut, e.MaintenanceFin = s.etatMaintenance()
		if s.salons != nil {
			for _, sg := range s.salons.Signalements() {
				v, ok, err := salonSignaleLocal(s.salons, comptes, sg, now)
				if err != nil {
					writeErr(w, http.StatusInternalServerError, "internal")
					return
				}
				if ok {
					e.Salons = append(e.Salons, v)
				}
			}
		}
		writeJSON(w, http.StatusOK, e)
	}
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

// salonSignaleLocal : vue d'un salon signalé ; ok faux s'il a fini entre-temps.
func salonSignaleLocal(m *salon.Manager, comptes *compte.Service, sg salon.SalonSignale, now time.Time) (SalonSignaleLocal, bool, error) {
	v := SalonSignaleLocal{Categories: sg.Categories, Places: sg.Places, Sieges: sg.Sieges, Efface: "6_24h"}
	if sg.Expire.Sub(now) < 6*time.Hour {
		v.Efface = "moins_6h"
	}
	h, err := m.CompteDuSalonID(sg.ID)
	if errors.Is(err, salon.ErrNotFound) {
		return v, false, nil
	}
	if err != nil {
		return v, false, err
	}
	if h == nil || comptes == nil {
		return v, true, nil
	}
	cv, err := comptes.VueCompte(*h)
	if err != nil {
		return v, false, err
	}
	if cv.Existe {
		v.Compte, v.AgeJours, v.AncienneteJours = true, cv.AgeJours, cv.AncienneteJours
		n, err := m.SalonsDuCompte(*h)
		if err != nil {
			return v, false, err
		}
		v.AutresSalons = max(0, n-1)
	}
	return v, true, nil
}
