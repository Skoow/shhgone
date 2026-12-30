package adminui

import (
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Compteurs lents. Avec très peu de clients, une lecture toutes les 5 s d'un compteur qui monte
// d'un à chaque inscription ou appel date cet événement à 5 s près. Ces compteurs
// ne sont donc recalculés qu'une fois par periodeLente au plus : la page montre la valeur de la
// première lecture de la période, gardée en mémoire seulement (jamais sur disque), quel que soit
// le nombre de lectures. Le reste (santé, gel, bannissements, charge) est
// lu à chaque demande : l'exploitant voit tout de suite l'effet de ses propres actions.
//
// Ce que cela borne : un événement est daté à periodeLente près, pas mieux. Avec un seul client
// dans la période, il reste daté à la minute.

// periodeLente : durée de validité d'une valeur lente (variable : réglée par les tests).
var periodeLente = time.Minute

// lent : une valeur recalculée au plus une fois par periodeLente.
type lent[T any] struct {
	mu    sync.Mutex
	v     T
	jusqu time.Time // zéro : aucune valeur encore
}

// lire : la valeur gardée si elle vaut encore à now, sinon frais (gardé pour la période).
func (l *lent[T]) lire(now time.Time, frais T) T {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.jusqu.IsZero() || !now.Before(l.jusqu) {
		l.v, l.jusqu = frais, now.Add(periodeLente)
	}
	return l.v
}

// lents : les valeurs lentes de la page. etat : identifiants du relais, qui datent un appel.
type lents struct {
	etat    lent[int64]
	comptes lent[compte.AgregatsComptes]
}

// ralentirEtat : st avec ses compteurs lents.
func (a *admin) ralentirEtat(st State) State {
	st.Usage.IdentifiantsTurn = a.lents.etat.lire(a.now(), st.Usage.IdentifiantsTurn)
	return st
}

// ralentirComptes : tous les agrégats des comptes sont lents (inscrits, sessions, connexions…),
// sauf le plafond et les bannissements (qui ne changent que par l'exploitant).
func (a *admin) ralentirComptes(frais compte.AgregatsComptes) compte.AgregatsComptes {
	ag := a.lents.comptes.lire(a.now(), frais)
	ag.Max, ag.Bannis = frais.Max, frais.Bannis
	return ag
}
