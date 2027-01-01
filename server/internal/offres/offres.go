// Package offres : ce que donne chaque offre (D42-285, D42-294). Seul endroit où ces nombres sont écrits.
package offres

// Offre : ses limites, tenues par le serveur, jamais lues dans une demande de l'app.
type Offre struct {
	// JoursMoment : durée d'un Moment public.
	JoursMoment int
}

var (
	Gratuit = Offre{JoursMoment: 3}
	Confort = Offre{JoursMoment: 7}
	Premium = Offre{JoursMoment: 15}
)
