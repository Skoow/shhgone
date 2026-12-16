package annuaire

import (
	"crypto/rand"
	"errors"
	"sync"
	"time"
)

// Fenêtre de recherche (lot de corrections du 16 décembre, décision 15) : un jeton de recherche
// ouvre pour FenetreRecherche un identifiant tiré au hasard, gardé en mémoire seulement (ni
// compte, ni adresse), qui porte au plus SuggestionsParFenetre suggestions et
// RecherchesParFenetre recherches, dont CodesParFenetre avec un code : une recherche complète
// (frappe, suggestions, pseudo exact) coûte un jeton. Fenêtre échue, épuisée ou inconnue :
// ErrFenetre, l'appareil en ouvre une autre.
const (
	FenetreRecherche      = 2 * time.Minute
	SuggestionsParFenetre = 60
	RecherchesParFenetre  = 10
	CodesParFenetre       = 3
)

// ErrFenetre : fenêtre échue, épuisée ou inconnue.
var ErrFenetre = errors.New("fenetre")

type fenetre struct {
	fin                            time.Time
	suggestions, recherches, codes int
}

type fenetres struct {
	mu       sync.Mutex
	ouvertes map[[16]byte]*fenetre
	menage   time.Time // dernier retrait des fenêtres échues
}

// OuvrirFenetre : dépense un jeton de recherche (ErrJeton sinon) et rend l'identifiant d'une
// fenêtre neuve. Les fenêtres échues sont retirées au plus une fois par FenetreRecherche.
func (s *Service) OuvrirFenetre(jeton []byte) ([16]byte, error) {
	var id [16]byte
	if err := s.jetons.depenser(Recherche, jeton); err != nil {
		return id, err
	}
	rand.Read(id[:])
	now := s.now()
	f := &s.fenetres
	f.mu.Lock()
	defer f.mu.Unlock()
	if now.Sub(f.menage) >= FenetreRecherche {
		for k, x := range f.ouvertes {
			if !now.Before(x.fin) {
				delete(f.ouvertes, k)
			}
		}
		f.menage = now
	}
	f.ouvertes[id] = &fenetre{fin: now.Add(FenetreRecherche)}
	return id, nil
}

// prendre : une requête de la fenêtre id, si elle est ouverte et que compter l'accepte (compter
// tient les compteurs de la fenêtre, sous le verrou).
func (s *Service) prendre(id [16]byte, compter func(*fenetre) bool) error {
	now := s.now()
	f := &s.fenetres
	f.mu.Lock()
	defer f.mu.Unlock()
	if x := f.ouvertes[id]; x != nil && now.Before(x.fin) && compter(x) {
		return nil
	}
	return ErrFenetre
}
