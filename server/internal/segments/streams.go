package segments

import (
	"context"
	"errors"
	"sync"
)

// ErrRevoked : cause de l'annulation d'un flux révoqué (signalement, administrateur,
// exclusion d'un salon, lien révoqué ; spec §41.8).
var ErrRevoked = errors.New("flux révoqué")

// Streams : flux de segments en cours, par clé de révocation (spec §41.8, §9.5) : (id
// interne, n° d'ouverture) pour un partage (share.ShareKey) ; empreinte du jeton de membre pour un
// salon ; (id, étiquette du lien) pour un lien révoqué. Mémoire seulement ; une entrée vit
// le temps du flux. Valeur zéro prête à l'emploi.
type Streams struct {
	mu   sync.Mutex
	seq  uint64
	live map[string]map[uint64]context.CancelCauseFunc
}

// Start inscrit un flux sous key : le contexte rendu est annulé par Revoke(key) ou par
// l'annulation de parent ; end (idempotent) le désinscrit et libère le contexte.
func (r *Streams) Start(parent context.Context, key string) (ctx context.Context, end func()) {
	ctx, cancel := context.WithCancelCause(parent)
	r.mu.Lock()
	if r.live == nil {
		r.live = map[string]map[uint64]context.CancelCauseFunc{}
	}
	r.seq++
	n := r.seq
	if r.live[key] == nil {
		r.live[key] = map[uint64]context.CancelCauseFunc{}
	}
	r.live[key][n] = cancel
	r.mu.Unlock()
	var once sync.Once
	return ctx, func() {
		once.Do(func() {
			r.mu.Lock()
			if m := r.live[key]; m != nil {
				delete(m, n)
				if len(m) == 0 {
					delete(r.live, key)
				}
			}
			r.mu.Unlock()
			cancel(context.Canceled)
		})
	}
}

// Revoke annule tout de suite tous les flux en cours de key (coupure en cours de segment)
// et rend leur nombre. Les flux suivants ne sont pas concernés : l'appelant refuse lui-même
// les requêtes suivantes (ligne effacée, jeton révoqué).
func (r *Streams) Revoke(key string) int {
	r.mu.Lock()
	m := r.live[key]
	delete(r.live, key)
	r.mu.Unlock()
	for _, cancel := range m {
		cancel(ErrRevoked)
	}
	return len(m)
}

// Len : nombre de flux inscrits (tests).
func (r *Streams) Len() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	n := 0
	for _, m := range r.live {
		n += len(m)
	}
	return n
}
