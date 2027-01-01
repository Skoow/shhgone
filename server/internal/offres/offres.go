// Package offres : ce que donne chaque offre (D42-285, D42-294, D42-306). Seul endroit où ces nombres sont écrits.
package offres

// Offre : ses limites, tenues par le serveur, jamais lues dans une demande de l'app.
type Offre struct {
	// JoursMoment : durée d'un Moment public.
	JoursMoment int
	// MoisPseudo : mois entre deux changements de nom de compte.
	MoisPseudo int
}

var (
	Gratuit = Offre{JoursMoment: 3, MoisPseudo: 12}
	Confort = Offre{JoursMoment: 7, MoisPseudo: 1}
	Premium = Offre{JoursMoment: 15, MoisPseudo: 1}
)
