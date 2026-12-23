package salon

import (
	"math"
	"time"
)

// Limites des trames montantes par siège : seaux à jetons, en mémoire seulement, sous s.mu.
// Les limites par connexion et par /48 (limits.FramesPer64, FramesPer48) sont celles de
// limits.FrameGuard, consultées par Servir avant Recevoir.
//   - cadence : trames non volatiles, rafale de 60 puis 1 par seconde (60 par minute), seul
//     garde-fou par siège des trames non volatiles (le seau horaire de 1 200 par heure est
//     retiré, décision du propriétaire du 7 décembre) ;
//   - volatile : trames volatiles (« en train d'écrire », accusés), rafale de 30 puis 2 par
//     seconde (120 par minute), seau à part (sinon elles consommaient le seau des messages,
//     retenus 2 s après une rafale).
//
// Les seaux d'un siège invité sont remis à neuf à l'arrivée d'un nouvel occupant (0x02,
// installerLocked) : il n'hérite pas du compte d'un autre (une arrivée coûte déjà une place
// sur 5 × max_members et un rejoindre limité). Une reprise (0x0A, par WebSocket ou du
// créateur par rejoindre) les garde : recharger la page ne remet rien à zéro. Le siège 0 garde
// toujours les siens : le créateur, hors du plafond des arrivées, ne les recharge pas par
// « Quitter » puis rejoindre.

const (
	// rafaleSiege : 60 depuis D42-48 (20 avant) : un Commit et un Welcome post-quantiques
	// prennent chacun 2 à 5 trames ; une arrivée et un renouvellement vidaient la rafale de 20.
	// Le disque est borné par cette cadence (au plus 1 trame non volatile par seconde et par
	// siège en régime établi, plus la rafale), par les plafonds par connexion et par /48 et
	// par SHH_STORAGE_MAX.
	rafaleSiege    = 60
	cadenceSeconde = 1.0
	// rafaleVolatile, volatileSeconde : borne contre le flood des volatiles, qui ne sont ni
	// écrites ni gardées (relais seulement) : 2,5 fois les quelque 48 trames par minute d'un
	// membre actif, et toujours sous le plafond de la connexion (limits.FramesPer64).
	rafaleVolatile  = 30
	volatileSeconde = 2.0
)

// seau : jetons disponibles (au plus cap), remplis de parSeconde par seconde depuis dernier.
type seau struct {
	jetons     float64
	cap        float64
	parSeconde float64
	dernier    time.Time
}

// remplir ajoute les jetons gagnés depuis dernier. Horloge qui recule : aucun jeton gagné,
// et le décompte repart de now (sinon le seau resterait vide le temps du recul).
func (b *seau) remplir(now time.Time) {
	if d := now.Sub(b.dernier); !b.dernier.IsZero() && d > 0 {
		b.jetons = min(b.cap, b.jetons+d.Seconds()*b.parSeconde)
	}
	b.dernier = now
}

// attente : délai avant le prochain jeton (au moins 1 ns quand il en manque).
func (b *seau) attente() time.Duration {
	if b.jetons >= 1 {
		return 0
	}
	return time.Duration(math.Ceil((1 - b.jetons) / b.parSeconde * float64(time.Second)))
}

// prendre prend un jeton s'il y en a un ; sinon rien n'est pris et attente dit quand
// réessayer.
func (b *seau) prendre(now time.Time) (ok bool, attente time.Duration) {
	b.remplir(now)
	if b.jetons < 1 {
		return false, b.attente()
	}
	b.jetons--
	return true, 0
}

// rendre : jeton rendu (au plus cap), pour une trame refusée après prendre.
func (b *seau) rendre() { b.jetons = min(b.cap, b.jetons+1) }

// limiteSiege : seaux des trames d'un numéro de siège.
type limiteSiege struct {
	cadence, volatile seau
	// depot : dépôts de description et de clé de retour (entree.go).
	depot seau
}

// nouvelleLimite : seaux pleins.
func nouvelleLimite() limiteSiege {
	return limiteSiege{
		cadence:  seau{jetons: rafaleSiege, cap: rafaleSiege, parSeconde: cadenceSeconde},
		volatile: seau{jetons: rafaleVolatile, cap: rafaleVolatile, parSeconde: volatileSeconde},
		depot:    seau{jetons: rafaleDepot, cap: rafaleDepot, parSeconde: depotSeconde},
	}
}

// prendre : une trame (non volatile ou pas) ; 0 si elle passe, sinon le délai avant de
// réessayer, et aucun jeton n'est pris dans aucun seau.
func (l *limiteSiege) prendre(now time.Time, nonVolatile bool) time.Duration {
	if !nonVolatile {
		_, d := l.volatile.prendre(now)
		return d
	}
	_, d := l.cadence.prendre(now)
	return d
}

// rendre : jetons de prendre(now, nonVolatile) rendus (écriture en échec, relais.go).
func (l *limiteSiege) rendre(nonVolatile bool) {
	if !nonVolatile {
		l.volatile.rendre()
		return
	}
	l.cadence.rendre()
}
