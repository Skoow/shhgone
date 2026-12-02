package usage

import (
	"sync"
	"time"
)

// Temps de réponse de l'API pour le tableau de bord (D42-57) : la dernière heure seulement, en
// mémoire, par minute UTC (60 cases réutilisées), chacune un histogramme à bornes fixes. Rien
// par route, par personne ni par requête : un nombre de requêtes, une somme de durées et un
// nombre par case de l'histogramme. Perdu au redémarrage, jamais écrit sur disque.

// bornesMs : bornes hautes des cases de l'histogramme, en millisecondes ; une dernière case
// prend tout ce qui dépasse la dernière borne.
var bornesMs = [...]int64{1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100, 150, 200, 300, 500, 700,
	1000, 1500, 2000, 3000, 5000, 7000, 10000, 20000, 30000, 60000}

const nbCases = len(bornesMs) + 1

type minuteLatences struct {
	minute  int64 // minutes depuis 1970 (UTC)
	n       int64
	sommeUs int64
	cases   [nbCases]int64
}

// Latences : temps de réponse de la dernière heure. La valeur zéro est prête à servir (horloge
// time.Now) ; Now : horloge injectée par les tests.
type Latences struct {
	Now func() time.Time

	mu  sync.Mutex
	min [60]minuteLatences
}

// Latence : lecture agrégée de la dernière heure. MoyenneUs : moyenne en microsecondes ;
// P95Us : borne haute de la case où tombe le 95e centile (estimation par excès, à la largeur de
// case près), en microsecondes ; -1 au-delà de la dernière borne (60 s). Sans requête : tout à 0.
type Latence struct {
	Requetes  int64 `json:"requetes_heure"`
	MoyenneUs int64 `json:"latence_moyenne_us"`
	P95Us     int64 `json:"latence_p95_us"`
}

func (l *Latences) now() time.Time {
	if l.Now != nil {
		return l.Now()
	}
	return time.Now()
}

// Noter : une requête servie en d.
func (l *Latences) Noter(d time.Duration) {
	m := l.now().Unix() / 60
	us := max(0, d.Microseconds())
	i := 0
	for i < len(bornesMs) && us > bornesMs[i]*1000 {
		i++
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	c := &l.min[m%60]
	if c.minute != m {
		*c = minuteLatences{minute: m}
	}
	c.n++
	c.sommeUs += us
	c.cases[i]++
}

// Lire : les 60 dernières minutes (celle en cours comprise).
func (l *Latences) Lire() Latence {
	m := l.now().Unix() / 60
	var n, somme int64
	var cases [nbCases]int64
	l.mu.Lock()
	for _, c := range l.min {
		if c.n > 0 && c.minute > m-60 && c.minute <= m {
			n += c.n
			somme += c.sommeUs
			for i, v := range c.cases {
				cases[i] += v
			}
		}
	}
	l.mu.Unlock()
	if n == 0 {
		return Latence{}
	}
	r := Latence{Requetes: n, MoyenneUs: somme / n, P95Us: -1}
	seuil := (n*95 + 99) / 100 // rang du 95e centile, arrondi au-dessus
	var cumul int64
	for i, v := range cases {
		cumul += v
		if cumul >= seuil {
			if i < len(bornesMs) {
				r.P95Us = bornesMs[i] * 1000
			}
			break
		}
	}
	return r
}
