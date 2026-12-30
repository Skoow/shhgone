package adminui

import (
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/historique"
)

// La page montre tout à l'instant, sauf ce qui dirait, avec très peu de monde, qui communique et
// quand : un appel (identifiants du relais) et qui est connecté. Les envois sont masqués par
// historique.MinActifs. Rien de ceci n'est écrit sur disque.
//
// Limite : inscriptions, connexions et octets de fichiers bougent à l'instant ; avec un seul client, ils
// datent ce qu'il fait pour qui regarde la page à ce moment-là.

// periodeLente : sous historique.MinActifs comptes actifs du mois, les identifiants d'appel ne changent
// qu'une fois par periodeLente au plus (variable : réglée par les tests).
var periodeLente = time.Minute

// MinTelephones : en dessous, le nombre de téléphones connectés n'est pas rendu.
const MinTelephones = 10

// appels : identifiants d'appel montrés, et fin de leur période.
type appels struct {
	mu           sync.Mutex
	depuis, mois int64
	jusqu        time.Time
}

// discret : st sans ce que très peu de monde trahirait.
func (a *admin) discret(st *State) {
	if st.Usage.Telephones < MinTelephones {
		st.Usage.Telephones = -1
	}
	p := &a.appels
	p.mu.Lock()
	defer p.mu.Unlock()
	h := st.Historique
	if now := a.now(); h != nil && h.Mois.Actifs >= historique.MinActifs || !now.Before(p.jusqu) {
		p.depuis, p.jusqu = st.Usage.IdentifiantsTurn, now.Add(periodeLente)
		if h != nil {
			p.mois = h.Mois.IdentifiantsTurn
		}
	}
	st.Usage.IdentifiantsTurn = p.depuis
	if h != nil {
		h.Mois.IdentifiantsTurn = p.mois
	}
}

// reposLecture : comptes.db n'a qu'une connexion, partagée avec le site : après une lecture de Repos,
// repos de reposLecture fois sa durée, quel que soit le nombre d'onglets (5 % du temps au plus).
const reposLecture = 20

// Repos : dernière lecture d'une valeur longue à compter, rendue pendant son repos.
type Repos[T any] struct {
	mu    sync.Mutex
	cle   int64
	v     T
	err   error
	jusqu time.Time
}

// Lire : f, ou sa dernière réponse pour la même clé (un mois, par exemple) pendant le repos.
func (r *Repos[T]) Lire(cle int64, f func() (T, error)) (T, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	t0 := time.Now()
	if cle == r.cle && t0.Before(r.jusqu) {
		return r.v, r.err
	}
	r.v, r.err = f()
	fin := time.Now()
	r.cle, r.jusqu = cle, fin.Add(reposLecture*fin.Sub(t0))
	return r.v, r.err
}
