package share

import (
	"strings"
	"sync"
	"time"
)

// Mots de passe faux à l'ouverture d'un partage (décision du propriétaire du 6 décembre 2026,
// campagne d'essais, n° 22 ; remplace la suppression au 5ᵉ essai faux, spec §7.5).
//
//   - Par connexion (clé /64 ou IPv4 pseudonymisée du limiteur, limits.Limiter.Connexion, jamais
//     l'adresse) : EssaisParConnexion essais faux, puis cette connexion est bloquée pour CE
//     partage pendant BlocageEssais (mot de passe juste compris : sinon le blocage ne servirait
//     à rien). Le partage reste ouvert à tous les autres.
//   - Filet pour tout le partage (robot qui change d'adresse) : au-delà de maxAttempts essais
//     faux au total (compteur failed_attempts, en base, sans adresse), le partage est supprimé, et
//     l'expéditeur en voit la cause par son lien de gestion (fins.go).
//   - Le créateur (S_gestion juste) a ses essais comptés à part (cleCreateurPartage) : ses
//     voisins de réseau ne paient pas ses fautes, ni lui les leurs.
//   - Les essais d'une connexion sont oubliés BlocageEssais après le premier.
//
// En mémoire seulement, comme toutes les limites par connexion (aucune adresse ni clé de
// connexion sur le disque) : un redémarrage du serveur remet ces compteurs à zéro (le total en
// base, lui, reste). La clé de connexion change à minuit (heure de Paris) ; elle porte aussi celle
// de la veille (« aujourd'hui|hier ») : un blocage pris avant minuit tient jusqu'à son terme.
// Au-delà de deux jours, aucune clé ne relie plus une connexion à ses essais (pseudonymisation) :
// BlocageEssais ne peut donc pas dépasser 24 h.
const (
	EssaisParConnexion = 10
	BlocageEssais      = 24 * time.Hour
	// Bornes de la mémoire : connexions suivies par partage, partages suivis en tout.
	connexionsSuiviesPartage = 1000
	partagesSuivisMax        = 20000
)

// Bloque : la connexion a fait EssaisParConnexion essais faux sur ce partage ; elle pourra de
// nouveau essayer dans Attente. Rien n'est évalué ni compté.
type Bloque struct{ Attente time.Duration }

func (e *Bloque) Error() string { return "trop d'essais faux depuis cette connexion" }

type essaisPartage struct {
	dernier time.Time
	parQui  map[string]essaisQui
	bloques map[string]time.Time
}

// essaisQui : essais faux d'une connexion, et l'heure du premier.
type essaisQui struct {
	n       int
	premier time.Time
}

type essais struct {
	mu sync.Mutex
	p  map[string]*essaisPartage
}

// cleQui : clé des essais. "" (outils, tests sans connexion) : une clé commune « - ».
func cleQui(qui string) string {
	if qui == "" {
		return "-"
	}
	return qui
}

// cleCreateurPartage : clé des essais faits avec un S_gestion juste, à part de la même connexion.
func cleCreateurPartage(qui string) string {
	p := strings.Split(cleQui(qui), "|")
	for i := range p {
		if p[i] != "" {
			p[i] = "g:" + p[i]
		}
	}
	return strings.Join(p, "|")
}

// attente : délai avant que qui puisse de nouveau essayer sur le partage id ; 0 : permis.
func (e *essais) attente(id, qui string, now time.Time) time.Duration {
	e.mu.Lock()
	defer e.mu.Unlock()
	x := e.p[id]
	if x == nil {
		return 0
	}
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

// echec compte un essai faux de qui ; rend ses essais restants (0 : qui vient d'être bloqué).
func (e *essais) echec(id, qui string, now time.Time) int {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.p == nil {
		e.p = map[string]*essaisPartage{}
	}
	x := e.p[id]
	if x == nil {
		if len(e.p) >= partagesSuivisMax {
			e.purgerLocked(now)
		}
		if len(e.p) >= partagesSuivisMax {
			// Borne ferme de la mémoire : ce partage n'est pas suivi (reste le filet du total).
			return EssaisParConnexion - 1
		}
		x = &essaisPartage{parQui: map[string]essaisQui{}, bloques: map[string]time.Time{}}
		e.p[id] = x
	}
	x.dernier = now
	// Clés échues oubliées à chaque essai : aucune clé de connexion ne reste en mémoire plus de
	// BlocageEssais après son premier essai faux, ni après la fin de son blocage (48 h au plus).
	for q, e := range x.parQui {
		if now.Sub(e.premier) >= BlocageEssais {
			if _, b := x.bloques[q]; !b {
				delete(x.parQui, q)
			}
		}
	}
	for q, t := range x.bloques {
		if !now.Before(t) {
			delete(x.bloques, q)
			delete(x.parQui, q)
		}
	}
	// Clé du jour ; les essais comptés hier sous la clé de la veille sont repris.
	k, hier, _ := strings.Cut(qui, "|")
	if _, ok := x.parQui[k]; !ok && hier != "" {
		if n, ok := x.parQui[hier]; ok {
			x.parQui[k] = n
		}
	}
	if q, ok := x.parQui[k]; ok && now.Sub(q.premier) >= BlocageEssais {
		delete(x.parQui, k) // essais trop anciens : oubliés
	}
	if _, suivi := x.parQui[k]; !suivi && len(x.parQui) >= connexionsSuiviesPartage {
		return EssaisParConnexion - 1 // au-delà de la borne : seul le filet du total s'applique
	}
	q := x.parQui[k]
	if q.n == 0 {
		q.premier = now
	}
	q.n++
	x.parQui[k] = q
	if q.n < EssaisParConnexion {
		return EssaisParConnexion - q.n
	}
	x.bloques[k] = now.Add(BlocageEssais)
	return 0
}

// oublier : partage supprimé.
func (e *essais) oublier(id string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	delete(e.p, id)
}

// purger : appelé par Sweep ; les partages sans essai faux depuis BlocageEssais sont oubliés.
func (e *essais) purger(now time.Time) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.purgerLocked(now)
}

func (e *essais) purgerLocked(now time.Time) {
	for id, x := range e.p {
		if now.Sub(x.dernier) > BlocageEssais {
			delete(e.p, id)
		}
	}
}
