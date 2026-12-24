// Package usage : compteurs d'usage du service, pour le tableau de bord d'administration
// (lever « aucune statistique » de §35.1 pour des agrégats d'exploitation ; spec §9.5
// amendée).
//
// Règles, vérifiées par les tests :
//   - un entier par compteur, sans aucune clé : rien par personne, par adresse, par partage
//     ni par salon ; aucune table (map), aucune liste, aucune date ;
//   - en mémoire seulement : rien n'est écrit sur disque, tout repart de zéro au démarrage ;
//   - lus seulement par l'écouteur d'administration, jamais par une route publique ;
//   - leurs totaux du jour sont rangés, une fois par minute au plus, dans l'historique quotidien
//     du tableau de bord (internal/historique, D42-57) : jamais ces compteurs eux-mêmes ;
//   - signalements : un entier par catégorie (codes 1 à 10 de la conception du compte §21.10.1)
//     et par sorte (partage, salon), depuis le démarrage (R14, sous réserve de l'avis du
//     juriste). Un signalement de partage compte aussi dans « destructions demandées ».
//     L'alerte de /healthz reste un booléen (§15.2, §36 S21).
package usage

import "sync/atomic"

// Counters : compteurs depuis le démarrage du processus. La valeur zéro est prête à servir.
type Counters struct {
	partagesCrees, envoisTermines, deverrouillages, destructions atomic.Int64
	refusDebit, octetsRecus, octetsServis, refusCapacite         atomic.Int64
	salonsCrees, entreesSalon                                    atomic.Int64
	// partagesPayants : partages créés avec un jeton anonyme, indice 0 = Plus, 1 = Pro.
	partagesPayants [2]atomic.Int64
	// appelsOuverts : sièges qui ont pris le droit d'appel payant (un jeton dépensé) ;
	// appelsGratuits : fenêtres d'appel gratuit ouvertes (D42-66) ; identifiantsTurn :
	// identifiants temporaires du relais délivrés.
	appelsOuverts, appelsGratuits, identifiantsTurn atomic.Int64
	// signalementsPartage, signalementsSalon : indice = code de la catégorie − 1.
	signalementsPartage, signalementsSalon [NbCategories]atomic.Int64
	// erreursServeur : réponses 5xx de l'API (/api/*) par groupe de routes (Groupe*), sans dire
	// laquelle ni à qui (D42-57).
	erreursServeur [NbGroupes]atomic.Int64
}

// NbCategories : catégories de signalement (codes 1 à NbCategories, le dernier « Autre »).
const NbCategories = 10

// Snapshot : lecture des compteurs à un instant (JSON de la page d'administration).
type Snapshot struct {
	// PartagesCrees : créations de partage acceptées (lien réservé, envoi commencé).
	PartagesCrees int64 `json:"partages_crees"`
	// EnvoisTermines : partages finalisés (lien prêt à être ouvert).
	EnvoisTermines int64 `json:"envois_termines"`
	// Deverrouillages : mots de passe justes (ouvertures et reprises d'une ouverture).
	Deverrouillages int64 `json:"deverrouillages"`
	// Destructions : destructions demandées par une personne (destinataire, expéditeur,
	// signalement), confondues.
	Destructions int64 `json:"destructions_demandees"`
	// RefusDebit : requêtes refusées par la limite de débit (429) et demandes refusées par le
	// plafond par adresse du WebSocket des boîtes, sans dire de qui.
	RefusDebit int64 `json:"refus_debit"`
	// OctetsRecus, OctetsServis : volume chiffré reçu (segments envoyés) et servi (segments lus
	// en entier), partages seulement.
	OctetsRecus  int64 `json:"octets_recus"`
	OctetsServis int64 `json:"octets_servis"`
	// SalonsCrees, EntreesSalon : salons créés et entrées réussies dans un salon.
	SalonsCrees  int64 `json:"salons_crees"`
	EntreesSalon int64 `json:"entrees_salon"`
	// SignalementsPartage, SignalementsSalon : signalements par catégorie (indice 0 = code 1,
	// indice 9 = code 10 « Autre »), partages ouverts et salons.
	SignalementsPartage [NbCategories]int64 `json:"signalements_partage"`
	SignalementsSalon   [NbCategories]int64 `json:"signalements_salon"`
	// PartagesPayants : partages créés avec un jeton anonyme d'une offre payante (indice 0 =
	// Plus, 1 = Pro) ; comptés aussi dans PartagesCrees. Jamais lequel ni par qui.
	PartagesPayants [2]int64 `json:"partages_payants"`
	// AppelsOuverts : droits d'appel payants pris (un jeton payant dépensé, pour un siège) ;
	// AppelsGratuits : appels gratuits lancés (fenêtres de 2 min, D42-66) ;
	// IdentifiantsTurn : identifiants temporaires du relais délivrés à un membre.
	AppelsOuverts    int64 `json:"appels_ouverts"`
	AppelsGratuits   int64 `json:"appels_gratuits"`
	IdentifiantsTurn int64 `json:"identifiants_turn"`
	// ErreursServeur : réponses 5xx de l'API depuis le démarrage, par groupe de routes
	// (indice : GroupePartages, GroupeSalons, GroupeCompte, GroupePaiement, GroupeAutres ;
	// D42-57).
	ErreursServeur [NbGroupes]int64 `json:"erreurs_serveur"`
	// RefusCapacite : réponses 503 de l'API depuis le démarrage (busy, gratuit_sature, frozen,
	// maintenance) : le service qui refuse faute de place ou par décision de l'exploitant, pas
	// une panne ; comptées à part des erreurs serveur (campagne d'essais du 6 décembre,
	// ROBUSTESSE-5). Un entier, sans route ni adresse.
	RefusCapacite int64 `json:"refus_capacite"`
}

func (c *Counters) PartageCree()       { c.partagesCrees.Add(1) }
func (c *Counters) EnvoiTermine()      { c.envoisTermines.Add(1) }
func (c *Counters) Deverrouillage()    { c.deverrouillages.Add(1) }
func (c *Counters) Destruction()       { c.destructions.Add(1) }
func (c *Counters) RefusDebit()        { c.refusDebit.Add(1) }
func (c *Counters) RefusCapacite()     { c.refusCapacite.Add(1) }
func (c *Counters) Recu(octets int64)  { c.octetsRecus.Add(octets) }
func (c *Counters) Servi(octets int64) { c.octetsServis.Add(octets) }
func (c *Counters) SalonCree()         { c.salonsCrees.Add(1) }
func (c *Counters) EntreeSalon()       { c.entreesSalon.Add(1) }
func (c *Counters) AppelsOuverts()     { c.appelsOuverts.Add(1) }
func (c *Counters) AppelsGratuits()    { c.appelsGratuits.Add(1) }
func (c *Counters) IdentifiantsTurn()  { c.identifiantsTurn.Add(1) }

// Groupes de routes des erreurs 5xx (indices de Snapshot.ErreursServeur).
const (
	GroupePartages = iota // /api/shares, /api/manage
	GroupeSalons          // /api/rooms
	GroupeCompte          // /api/account
	GroupePaiement        // /api/payment
	GroupeAutres          // le reste de /api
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

// PartagePayant : un partage créé avec un jeton de l'offre o (1 = Plus, 2 = Pro, comme
// paiement.Offre) ; toute autre valeur n'est pas comptée.
func (c *Counters) PartagePayant(o uint8) {
	if o == 1 || o == 2 {
		c.partagesPayants[o-1].Add(1)
	}
}

// SignalementPartage, SignalementSalon : un signalement de la catégorie code (1 à 10) ; un code
// hors de ces bornes n'est pas compté (l'API le refuse avant).
func (c *Counters) SignalementPartage(code uint8) { compter(&c.signalementsPartage, code) }
func (c *Counters) SignalementSalon(code uint8)   { compter(&c.signalementsSalon, code) }

func compter(t *[NbCategories]atomic.Int64, code uint8) {
	if code >= 1 && int(code) <= NbCategories {
		t[code-1].Add(1)
	}
}

func lire(t *[NbCategories]atomic.Int64) (out [NbCategories]int64) {
	for i := range t {
		out[i] = t[i].Load()
	}
	return out
}

func lireGroupes(t *[NbGroupes]atomic.Int64) (out [NbGroupes]int64) {
	for i := range t {
		out[i] = t[i].Load()
	}
	return out
}

// Snapshot lit tous les compteurs.
func (c *Counters) Snapshot() Snapshot {
	return Snapshot{
		PartagesCrees: c.partagesCrees.Load(), EnvoisTermines: c.envoisTermines.Load(),
		Deverrouillages: c.deverrouillages.Load(), Destructions: c.destructions.Load(),
		RefusDebit: c.refusDebit.Load(), OctetsRecus: c.octetsRecus.Load(), OctetsServis: c.octetsServis.Load(),
		SalonsCrees: c.salonsCrees.Load(), EntreesSalon: c.entreesSalon.Load(),
		SignalementsPartage: lire(&c.signalementsPartage), SignalementsSalon: lire(&c.signalementsSalon),
		PartagesPayants: [2]int64{c.partagesPayants[0].Load(), c.partagesPayants[1].Load()},
		AppelsOuverts:   c.appelsOuverts.Load(), AppelsGratuits: c.appelsGratuits.Load(), IdentifiantsTurn: c.identifiantsTurn.Load(),
		ErreursServeur: lireGroupes(&c.erreursServeur), RefusCapacite: c.refusCapacite.Load(),
	}
}
