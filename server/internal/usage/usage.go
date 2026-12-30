// Package usage : compteurs d'usage du service, pour le tableau de bord d'administration
// (lever « aucune statistique » de §35.1 pour des agrégats d'exploitation ; spec §9.5
// amendée).
//
// Règles, vérifiées par les tests :
//   - un entier par compteur, sans aucune clé : rien par personne, par adresse, par conversation
//     ni par fichier ; aucune table (map), aucune liste, aucune date ;
//   - en mémoire seulement : rien n'est écrit sur disque, tout repart de zéro au démarrage ;
//   - lus seulement par l'écouteur d'administration, jamais par une route publique ;
//   - leurs totaux du jour sont rangés, une fois par minute au plus, dans l'historique quotidien
//     du tableau de bord (internal/historique, D42-57) : jamais ces compteurs eux-mêmes.
package usage

import "sync/atomic"

// Counters : compteurs depuis le démarrage du processus. La valeur zéro est prête à servir.
type Counters struct {
	refusDebit, refusCapacite, octetsRecus, octetsServis, identifiantsTurn atomic.Int64
	erreursServeur                                                         [NbGroupes]atomic.Int64
}

// Snapshot : lecture des compteurs à un instant (JSON de la page d'administration).
type Snapshot struct {
	// RefusDebit : requêtes refusées par la limite de débit (429) et demandes refusées par le
	// plafond par adresse du WebSocket des boîtes, sans dire de qui.
	RefusDebit int64 `json:"refus_debit"`
	// RefusCapacite : réponses 503 de l'API (busy, frozen, maintenance) : le service qui refuse
	// faute de place ou par décision de l'exploitant, pas une panne ; comptées à part des erreurs
	// serveur (campagne d'essais du 6 décembre, ROBUSTESSE-5).
	RefusCapacite int64 `json:"refus_capacite"`
	// OctetsRecus, OctetsServis : fichiers chiffrés de la messagerie reçus et servis (segments
	// entiers).
	OctetsRecus  int64 `json:"octets_recus"`
	OctetsServis int64 `json:"octets_servis"`
	// IdentifiantsTurn : identifiants temporaires du relais d'appel délivrés.
	IdentifiantsTurn int64 `json:"identifiants_turn"`
	// ErreursServeur : réponses 5xx de l'API par groupe de routes (Groupe*), sans dire laquelle
	// ni à qui (D42-57).
	ErreursServeur [NbGroupes]int64 `json:"erreurs_serveur"`
}

func (c *Counters) RefusDebit()        { c.refusDebit.Add(1) }
func (c *Counters) RefusCapacite()     { c.refusCapacite.Add(1) }
func (c *Counters) Recu(octets int64)  { c.octetsRecus.Add(octets) }
func (c *Counters) Servi(octets int64) { c.octetsServis.Add(octets) }
func (c *Counters) IdentifiantsTurn()  { c.identifiantsTurn.Add(1) }

// Groupes de routes des erreurs 5xx (indices de Snapshot.ErreursServeur).
const (
	GroupeCompte = iota // /api/account
	GroupeAutres        // le reste de /api
	NbGroupes
)

// ErreurServeur : une réponse 5xx d'une route du groupe g ; hors bornes : comptée dans
// GroupeAutres.
func (c *Counters) ErreurServeur(g int) {
	if g < 0 || g >= NbGroupes {
		g = GroupeAutres
	}
	c.erreursServeur[g].Add(1)
}

// Snapshot : les compteurs à l'instant.
func (c *Counters) Snapshot() Snapshot {
	s := Snapshot{RefusDebit: c.refusDebit.Load(), RefusCapacite: c.refusCapacite.Load(),
		OctetsRecus: c.octetsRecus.Load(), OctetsServis: c.octetsServis.Load(), IdentifiantsTurn: c.identifiantsTurn.Load()}
	for i := range c.erreursServeur {
		s.ErreursServeur[i] = c.erreursServeur[i].Load()
	}
	return s
}
