package limits

import (
	"errors"
	"sync"
)

var (
	// ErrBusy : toutes les places du serveur sont prises (réponse 503).
	ErrBusy = errors.New("limits : serveur occupé")
	// ErrTooMany : la connexion ou son bloc /48 a déjà toutes ses places (réponse 429).
	ErrTooMany = errors.New("limits : trop de transferts simultanés")
)

// Slots borne les transferts simultanés (sémaphore) : au total, par connexion (/64 ou
// IPv4) et par bloc /48, sur les clés pseudonymisées de Limiter.Key. Tout est en mémoire ;
// une clé sans transfert en cours est oubliée aussitôt.
//
// Limite connue (revue finale) : la clé change à minuit à Paris (secret du jour de Limiter). Une
// place prise juste avant minuit reste comptée sous la clé de la veille ; juste après, la même
// connexion repart de zéro sous sa nouvelle clé et peut tenir, le temps que ses anciennes places
// se libèrent (au plus ReadTimeout et WriteTimeout du serveur, 300 s ; 25 s pour une
// surveillance), jusqu'au double de ses places par connexion et par /48. Le total du serveur
// et la réserve des nouveaux venus restent tenus. Compter aussi la clé de la veille demanderait
// de garder le secret de la veille au-delà des seuls envois en cours (Limiter.dropPrevLocked),
// donc de garder plus longtemps de quoi relier deux jours d'une même adresse : non fait, la
// fenêtre étant courte et bornée.
type Slots struct {
	total, per64, per48 int
	// reserve : dernières places, ouvertes seulement à un bloc /48 qui n'en tient aucune
	// (NewFairSlots) ; 0 : aucune réserve.
	reserve int

	mu sync.Mutex
	n  int
	// peak : plus grand nombre de transferts simultanés depuis le démarrage (un entier, pour
	// le tableau de bord d'administration).
	peak int
	// picFenetre : plus grand nombre de transferts simultanés depuis la dernière lecture par
	// PicFenetre (pic du jour de l'historique du tableau de bord, D42-57).
	picFenetre int
	c64        map[string]int
	c48        map[string]int
}

// NewSlots : limites > 0.
func NewSlots(total, per64, per48 int) *Slots {
	if total <= 0 || per64 <= 0 || per48 <= 0 {
		panic("limits : places de transfert ≤ 0")
	}
	return &Slots{total: total, per64: per64, per48: per48, c64: map[string]int{}, c48: map[string]int{}}
}

// Part équitable des plafonds globaux (quelques adresses prenaient toutes les places du
// serveur). FairShare : une connexion ou un bloc /48 prend au plus 1/8 des places, en plus
// de ses propres plafonds ; FairReserve : le dernier quart des places ne va qu'à un bloc qui
// n'en tient aucune (nouveau venu). Saturer le serveur exige alors au moins 6 blocs pour les
// 3/4 partagés, puis un bloc de plus par place réservée.
const (
	FairShare   = 8
	FairReserve = 4
)

// NewFairSlots : NewSlots avec la part équitable : per64 et per48 ramenés à
// max(1, total / FairShare), et total / FairReserve places réservées aux nouveaux venus.
func NewFairSlots(total, per64, per48 int) *Slots {
	share := max(1, total/FairShare)
	s := NewSlots(total, min(per64, share), min(per48, share))
	s.reserve = total / FairReserve
	return s
}

// Acquire prend une place pour (k64, k48) ou refuse sans attendre (ErrBusy, ErrTooMany).
// Places réservées (NewFairSlots) : refusées (ErrBusy) à un bloc qui tient déjà une place.
// release rend la place ; l'appeler une seule fois.
func (s *Slots) Acquire(k64, k48 string) (release func(), err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	switch {
	case atteint(s.c64, s.c48, k64, k48, s.per64, s.per48):
		return nil, ErrTooMany
	case s.n >= s.total:
		return nil, ErrBusy
	case s.n >= s.total-s.reserve && s.c48[k48] > 0:
		return nil, ErrBusy
	}
	s.n++
	s.peak = max(s.peak, s.n)
	s.picFenetre = max(s.picFenetre, s.n)
	s.c64[k64]++
	s.c48[k48]++
	var once sync.Once
	return func() { once.Do(func() { s.release(k64, k48) }) }, nil
}

func (s *Slots) release(k64, k48 string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.n--
	if s.c64[k64]--; s.c64[k64] == 0 {
		delete(s.c64, k64)
	}
	if s.c48[k48]--; s.c48[k48] == 0 {
		delete(s.c48, k48)
	}
}

// Total : places du serveur.
func (s *Slots) Total() int { return s.total }

// Len : transferts en cours au total.
func (s *Slots) Len() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.n
}

// InUse : transferts en cours et plus haut atteint depuis le démarrage (tableau de bord
// d'administration : deux entiers, sans clé).
func (s *Slots) InUse() (n, peak int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.n, s.peak
}

// PicFenetre : plus haut nombre de transferts simultanés depuis l'appel précédent (ou le
// démarrage), puis la fenêtre repart du nombre en cours. Un seul lecteur : l'historique
// quotidien du tableau de bord, une fois par minute.
func (s *Slots) PicFenetre() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	p := max(s.picFenetre, s.n)
	s.picFenetre = s.n
	return p
}

// Keyed borne les transferts simultanés d'une même clé : un envoi (id interne)
// ou une ouverture (id interne et numéro). En mémoire seulement ; une clé sans transfert en
// cours est oubliée aussitôt.
type Keyed struct {
	max int

	mu sync.Mutex
	n  map[string]int
}

// NewKeyed : max > 0.
func NewKeyed(max int) *Keyed {
	if max <= 0 {
		panic("limits : places par clé ≤ 0")
	}
	return &Keyed{max: max, n: map[string]int{}}
}

// Acquire prend une place pour key ou refuse sans attendre (ErrTooMany). release rend la
// place ; l'appeler une seule fois.
func (k *Keyed) Acquire(key string) (release func(), err error) {
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.n[key] >= k.max {
		return nil, ErrTooMany
	}
	k.n[key]++
	var once sync.Once
	return func() {
		once.Do(func() {
			k.mu.Lock()
			defer k.mu.Unlock()
			if k.n[key]--; k.n[key] == 0 {
				delete(k.n, key)
			}
		})
	}, nil
}
