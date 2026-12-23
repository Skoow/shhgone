package salon

import (
	"maps"
	"strings"
	"sync"
	"time"
)

// Mots de passe faux à l'entrée d'un salon (décisions du propriétaire, 29 novembre ; remplacent
// la destruction au 10ᵉ essai, Q-SAL3) : un salon n'est jamais détruit par des essais faux, et
// seule la personne fautive est bloquée.
//
//   - Par connexion (clé /64 ou IPv4 pseudonymisée du limiteur, jamais l'adresse ; la même avec
//     ou sans compte) : 3 essais faux, puis cette connexion est bloquée pour ce salon, de plus en
//     plus longtemps (décision du propriétaire du 6 décembre, campagne d'essais, n° 7, qui remplace
//     le blocage de 24 h dès le 3ᵉ essai) : 1 min au 3ᵉ essai faux, 5 min au 4ᵉ, 30 min du 5ᵉ au
//     10ᵉ, puis BlocageEssais (24 h) au-delà de 10 (delaiBlocage). À la fin d'un blocage, les
//     essais déjà comptés restent : l'essai suivant, s'il est faux, bloque de nouveau, plus
//     longtemps. Une famille ou un bureau derrière une même adresse ne perd donc plus le salon
//     pour une faute de frappe d'un seul, et la force brute reste bornée (au plus une vingtaine
//     d'essais par jour et par connexion, chacun payé d'un Argon2id).
//   - Pour tout le salon, à partir de SeuilSalon essais faux au total (robot qui change d'adresse) :
//     toute nouvelle entrée doit joindre une preuve anti-robot (ALTCHA, comme une création de
//     partage). Personne n'attend : un vrai invité calcule quelques secondes, sans rien faire ;
//     un robot paie ce calcul à chaque essai. Le créateur (S_gestion juste) n'en a pas besoin ;
//     les membres qui reviennent passent par leur preuve de membre (aucun essai de mot de passe).
//     Une nouvelle invitation remet tout à zéro.
//   - Les essais d'une connexion sont oubliés à son entrée réussie, et FenetreEssais après le
//     premier : deux fautes un jour et une trois jours plus tard ne bloquent pas.
//   - Le créateur (S_gestion juste) n'est jamais bloqué par les essais des autres, mais ses
//     propres essais faux sont comptés à part (cleCreateur) : qui détient le lien de gestion
//     sans le mot de passe n'a pas plus d'essais qu'un autre.
//
// En mémoire seulement (aucune adresse ni clé de connexion sur le disque) : un redémarrage du
// serveur remet les compteurs à zéro.
const (
	EssaisParConnexion = 3
	SeuilSalon         = 5
	// BlocageEssais : blocage le plus long (au-delà de EssaisAvantJour essais faux), et délai
	// après lequel un salon sans essai faux est oublié (purger).
	BlocageEssais = 24 * time.Hour
	// EssaisAvantJour : au-delà, chaque essai faux bloque BlocageEssais.
	EssaisAvantJour = 10
	FenetreEssais   = 24 * time.Hour
	// Bornes de la mémoire : connexions suivies par salon, salons suivis en tout.
	connexionsSuiviesMax = 1000
	salonsSuivisMax      = 20000
)

type essaisSalon struct {
	total   int
	dernier time.Time
	parQui  map[string]essaisQui
	bloques map[string]time.Time
}

// essaisQui : essais faux d'une connexion, et l'heure du premier.
type essaisQui struct {
	n       int
	premier time.Time
}

// cleCreateur : clé des essais faits avec un S_gestion juste, à part de celle de la même
// connexion sans lui (les voisins de réseau du créateur ne paient pas ses fautes, ni lui les leurs).
func cleCreateur(qui string) string {
	if qui == "" {
		return ""
	}
	p := strings.Split(qui, "|")
	for i := range p {
		if p[i] != "" {
			p[i] = "g:" + p[i]
		}
	}
	return strings.Join(p, "|")
}

type essais struct {
	mu sync.Mutex
	s  map[string]*essaisSalon
}

// attente : délai avant que qui puisse de nouveau essayer dans le salon id (connexion bloquée) ;
// 0 : permis.
func (e *essais) attente(id, qui string, now time.Time) time.Duration {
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
			// Blocage fini : les essais comptés restent (le suivant, faux, bloque plus longtemps).
			delete(x.bloques, k)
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

// delaiBlocage : blocage après le n-ième essai faux d'une connexion (n ≥ EssaisParConnexion) :
// 1 min, 5 min, 30 min (5ᵉ à 10ᵉ), puis BlocageEssais (décision n° 7 du 6 décembre).
func delaiBlocage(n int) time.Duration {
	switch {
	case n <= EssaisParConnexion:
		return time.Minute
	case n == EssaisParConnexion+1:
		return 5 * time.Minute
	case n <= EssaisAvantJour:
		return 30 * time.Minute
	default:
		return BlocageEssais
	}
}

// echec compte un essai faux ; rend les essais restants de qui et, à 0, la durée du blocage
// qui commence.
func (e *essais) echec(id, qui string, now time.Time) (int, time.Duration) {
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
		if len(e.s) >= salonsSuivisMax {
			// Borne ferme de la mémoire : ce salon n'est pas suivi (restent les limites de débit).
			return EssaisParConnexion - 1, 0
		}
		x = &essaisSalon{parQui: map[string]essaisQui{}, bloques: map[string]time.Time{}}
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
	if q, ok := x.parQui[qui]; ok && now.Sub(q.premier) >= FenetreEssais {
		delete(x.parQui, qui) // essais trop anciens : oubliés
	}
	if qui == "" {
		return EssaisParConnexion - 1, 0
	}
	if _, suivi := x.parQui[qui]; !suivi && len(x.parQui) >= connexionsSuiviesMax {
		maps.DeleteFunc(x.parQui, func(_ string, q essaisQui) bool { return now.Sub(q.premier) >= FenetreEssais })
		maps.DeleteFunc(x.bloques, func(_ string, fin time.Time) bool { return !now.Before(fin) })
		if len(x.parQui) >= connexionsSuiviesMax {
			return EssaisParConnexion - 1, 0 // non suivie : reste la preuve anti-robot du salon
		}
	}
	q := x.parQui[qui]
	if q.n == 0 {
		q.premier = now
	}
	q.n++
	x.parQui[qui] = q
	if q.n < EssaisParConnexion {
		return EssaisParConnexion - q.n, 0
	}
	d := delaiBlocage(q.n)
	x.bloques[qui] = now.Add(d)
	return 0, d
}

// reussi : entrée réussie de qui dans le salon id : ses essais faux sont oubliés.
func (e *essais) reussi(id, qui string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if x := e.s[id]; x != nil {
		for _, k := range strings.Split(qui, "|") {
			delete(x.parQui, k)
		}
	}
}

// oublier : salon détruit ou échu.
func (e *essais) oublier(id string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	delete(e.s, id)
}

// purger : appelé par l'entretien (entretienMemoire) ; un salon où personne n'est entré n'a pas d'état en mémoire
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
