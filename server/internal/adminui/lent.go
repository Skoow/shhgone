package adminui

import (
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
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

// reposAgregats : comptes.db n'a qu'une connexion, partagée avec le site : après une lecture des
// agrégats, repos de reposAgregats fois sa durée, quel que soit le nombre d'onglets (5 % du temps au plus).
const reposAgregats = 20

type agregats struct {
	mu    sync.Mutex
	v     compte.AgregatsComptes
	err   error
	jusqu time.Time
}

func (g *agregats) lire(f func() (compte.AgregatsComptes, error)) (compte.AgregatsComptes, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	t0 := time.Now()
	if t0.Before(g.jusqu) {
		return g.v, g.err
	}
	g.v, g.err = f()
	fin := time.Now()
	g.jusqu = fin.Add(reposAgregats * fin.Sub(t0))
	return g.v, g.err
}
