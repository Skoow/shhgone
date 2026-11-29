package salon

import (
	"sync"
	"time"
)

// Mots de passe faux à l'entrée d'un salon (décision du propriétaire, 29 novembre ; remplace la
// destruction au 10ᵉ essai, Q-SAL3) : un salon n'est plus jamais détruit par des essais faux.
//
//   - Par connexion (clé /64 ou IPv4 pseudonymisée du limiteur, jamais l'adresse ; la même avec
//     ou sans compte) : 3 essais faux, puis cette connexion est bloquée pour ce salon pendant
//     BlocageEssais (décision du propriétaire, 29 novembre).
//   - Pour tout le salon : à partir de SeuilSalon essais faux au total, chaque nouvel essai attend
//     3^(n−SeuilSalon) s après le précédent essai faux (1 s, 3 s, 9 s, 27 s…), DelaiEssaisMax au
//     plus ; une attaque répartie sur beaucoup d'adresses (proxys) ralentit d'autant. Le créateur
//     (S_gestion juste) n'attend jamais ; une nouvelle invitation remet tout à zéro.
//
// En mémoire seulement (aucune adresse ni clé de connexion sur le disque) : un redémarrage du
// serveur remet les compteurs à zéro.
const (
	EssaisParConnexion = 3
	SeuilSalon         = 5
	BlocageEssais      = 24 * time.Hour
	DelaiEssaisMax     = 6 * time.Hour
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

// delaiSalon : attente imposée à tout le salon après n essais faux.
func delaiSalon(n int) time.Duration {
	if n < SeuilSalon {
		return 0
	}
	d := time.Second
	for range n - SeuilSalon {
		if d >= DelaiEssaisMax {
			return DelaiEssaisMax
		}
		d *= 3
	}
	return min(d, DelaiEssaisMax)
}

// attente : délai avant qu'un nouvel essai soit permis pour qui dans le salon id ; 0 : permis.
// createur : S_gestion juste, ni blocage ni délai.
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
	if t, ok := x.bloques[qui]; ok && qui != "" {
		if now.Before(t) {
			return t.Sub(now)
		}
		delete(x.bloques, qui)
		delete(x.parQui, qui)
	}
	if fin := x.dernier.Add(delaiSalon(x.total)); now.Before(fin) {
		return fin.Sub(now)
	}
	return 0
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
