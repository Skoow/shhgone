package salon

import (
	"strings"
	"sync"
	"time"
)

// Mots de passe faux à l'entrée d'un salon (décisions du propriétaire, 29 novembre ; remplacent
// la destruction au 10ᵉ essai, Q-SAL3) : un salon n'est jamais détruit par des essais faux, et
// seule la personne fautive est bloquée.
//
//   - Par connexion (clé /64 ou IPv4 pseudonymisée du limiteur, jamais l'adresse ; la même avec
//     ou sans compte) : 3 essais faux, puis cette connexion est bloquée pour ce salon pendant
//     BlocageEssais.
//   - Pour tout le salon, à partir de SeuilSalon essais faux au total (robot qui change d'adresse) :
//     toute nouvelle entrée doit joindre une preuve anti-robot (ALTCHA, comme une création de
//     partage). Personne n'attend : un vrai invité calcule quelques secondes, sans rien faire ;
//     un robot paie ce calcul à chaque essai. Le créateur (S_gestion juste) n'en a pas besoin ;
//     les membres qui reviennent passent par leur preuve de membre (aucun essai de mot de passe).
//     Une nouvelle invitation remet tout à zéro.
//
// En mémoire seulement (aucune adresse ni clé de connexion sur le disque) : un redémarrage du
// serveur remet les compteurs à zéro.
const (
	EssaisParConnexion = 3
	SeuilSalon         = 5
	BlocageEssais      = 24 * time.Hour
	// Bornes de la mémoire : connexions suivies par salon, salons suivis en tout.
	connexionsSuiviesMax = 1000
	salonsSuivisMax      = 20000
)

type essaisSalon struct {
	total   int
	dernier time.Time
	parQui  map[string]int
	bloques map[string]time.Time
}

type essais struct {
	mu sync.Mutex
	s  map[string]*essaisSalon
}

// attente : délai avant que qui puisse de nouveau essayer dans le salon id (connexion bloquée) ;
// 0 : permis. createur : S_gestion juste, jamais bloqué.
func (e *essais) attente(id, qui string, now time.Time, createur bool) time.Duration {
	if createur {
		return 0
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	x := e.s[id]
	if x == nil {
		return 0
	}
	// qui : « aujourd'hui|hier » (Limiter.Connexion) ; bloqué sous l'une ou l'autre clé.
	for _, k := range strings.Split(qui, "|") {
		if t, ok := x.bloques[k]; ok && k != "" {
			if now.Before(t) {
				return t.Sub(now)
			}
			delete(x.bloques, k)
			delete(x.parQui, k)
		}
	}
	return 0
}

// exige : le salon id a reçu SeuilSalon essais faux ou plus : toute entrée (sauf le créateur)
// joint une preuve anti-robot.
func (e *essais) exige(id string, createur bool) bool {
	if createur {
		return false
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	x := e.s[id]
	return x != nil && x.total >= SeuilSalon
}

// echec compte un essai faux ; rend les essais restants de qui (0 : qui vient d'être bloqué).
func (e *essais) echec(id, qui string, now time.Time) int {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.s == nil {
		e.s = map[string]*essaisSalon{}
	}
	x := e.s[id]
	if x == nil {
		if len(e.s) >= salonsSuivisMax {
			e.purgerLocked(now)
		}
		x = &essaisSalon{parQui: map[string]int{}, bloques: map[string]time.Time{}}
		e.s[id] = x
	}
	x.total++
	x.dernier = now
	// Clé du jour ; les essais comptés hier sous la clé de la veille sont repris.
	qui, hier, _ := strings.Cut(qui, "|")
	if _, ok := x.parQui[qui]; !ok && hier != "" {
		if n, ok := x.parQui[hier]; ok {
			x.parQui[qui] = n
		}
	}
	if qui == "" {
		return EssaisParConnexion - 1
	}
	if _, suivi := x.parQui[qui]; !suivi && len(x.parQui) >= connexionsSuiviesMax {
		return EssaisParConnexion - 1 // au-delà de la borne : seul le délai du salon s'applique
	}
	x.parQui[qui]++
	if n := x.parQui[qui]; n < EssaisParConnexion {
		return EssaisParConnexion - n
	}
	x.bloques[qui] = now.Add(BlocageEssais)
	return 0
}

// oublier : salon détruit ou échu.
func (e *essais) oublier(id string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	delete(e.s, id)
}

// purger : appelé par Manager.Tick ; un salon où personne n'est entré n'a pas d'état en mémoire
// (oublier n'est pas appelé pour lui) : ses essais partent ici, BlocageEssais après le dernier.
func (e *essais) purger(now time.Time) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.purgerLocked(now)
}

// purgerLocked : salons sans essai faux depuis BlocageEssais (aucun blocage encore actif).
func (e *essais) purgerLocked(now time.Time) {
	for id, x := range e.s {
		if now.Sub(x.dernier) > BlocageEssais {
			delete(e.s, id)
		}
	}
}
