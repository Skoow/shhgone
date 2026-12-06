package salon

import (
	"errors"
	"strconv"
	"time"
)

// Erreurs du gestionnaire : messages fixes, sans identifiant, chemin ni secret. La couche
// HTTP les traduit en réponses fixes (spec §39.3.9).
var (
	// ErrNotFound : salon inconnu, échu, détruit, mauvaise K_accès_s ou S_gestion, jeton
	// inconnu (place libérée, remplacé, redémarrage) : même erreur partout (aucun oracle).
	ErrNotFound = errors.New("salon: introuvable")
	// ErrFull : plus de siège libre, ou plafond des arrivées atteint (409 full).
	ErrFull = errors.New("salon: complet")
	// ErrBusy : SHH_SALONS_MAX atteint, ou place disque insuffisante pour un nouveau salon.
	ErrBusy = errors.New("salon: service occupé")
	// ErrSansPlace : place disque insuffisante pour un nouveau salon, même pour un nouveau venu
	// (ROBUSTESSE-6, 6 décembre) : 507 plein, pas « très demandé » (aucune fin prévisible).
	ErrSansPlace = errors.New("salon: plus de place")
	// ErrBadRequest : valeur hors des bornes de la spécification.
	ErrBadRequest = errors.New("salon: requête invalide")
	// ErrConflict : access_v ou manage_v déjà pris.
	ErrConflict = errors.New("salon: déjà présent")
	// ErrExcluded : jeton révoqué par une exclusion (4002).
	ErrExcluded = errors.New("salon: exclu")
	// ErrForbidden : action réservée (créateur, auteur d'une trame ou d'une pièce).
	ErrForbidden = errors.New("salon: action interdite")
	// ErrBudget : budget de pièces du salon (2 Gio) ou budget de lecture épuisé.
	ErrBudget = errors.New("salon: budget épuisé")
	// ErrBudgetCompte : budget de pièces jointes et de vocaux du compte créateur du salon
	// atteint, pour l'ensemble de ses salons (BudgetCompte ; 409 budget_compte, sans chiffre).
	// Distinct d'ErrBudget : la place revient à mesure que les pièces de ses salons s'effacent.
	ErrBudgetCompte = errors.New("salon: budget de pièces du compte atteint")
	// ErrSortie : plafond de sortie de la pièce atteint (SortieMax, toutes lectures et tous
	// jetons confondus ; 403 egress_limit) : définitif, aucun nouvel essai utile.
	ErrSortie = errors.New("salon: plafond de sortie de la pièce atteint")
	// ErrStale : exclusion qui ne correspond plus à l'état (siège, nonce_arrivée).
	ErrStale = errors.New("salon: état dépassé")
	// ErrLimit : limite atteinte sans délai d'attente utile.
	ErrLimit = errors.New("salon: limite atteinte")
	// ErrAntiRobot : trop d'essais faux sur ce salon ; l'entrée doit joindre une preuve
	// anti-robot (403 antirobot ; le site la calcule et réessaie seul).
	ErrAntiRobot = errors.New("salon: preuve anti-robot exigée")
	// ErrTropEcrit : pièce dont les segments reçus, réécritures comprises, dépasseraient
	// 2 × sa taille (EcritureMax ; 413 too_large) : la pièce est à abandonner, pas à réessayer.
	ErrTropEcrit = errors.New("salon: pièce trop réécrite")
	// ErrPlein : disque plein, trame non rangée (0x0C).
	ErrPlein = errors.New("salon: disque plein")
	// ErrBase : erreur de la base (message fixe, sans requête ni chemin).
	ErrBase = errors.New("salon: erreur de la base")
)

// BadPassword : K_preuve_s fausse, avec les essais restants de cette connexion (au 3ᵉ, elle
// est bloquée pour ce salon : Attente). Champ attempts_left des réponses.
type BadPassword struct{ AttemptsLeft int }

func (e *BadPassword) Error() string { return "salon: mot de passe incorrect" }

// PlaceSalon : budget de pièces du salon (2 Gio, fichiers et vocaux) trop juste pour ce palier ;
// Reste : octets encore libres (Budget − pieces_bytes − vocaux_bytes, jamais négatif), pour que l'écran dise combien il reste
// au lieu de « 2 Go atteints » (décision du propriétaire du 6 décembre, campagne d'essais,
// SM-12). errors.Is(err, ErrBudget) reste vrai.
type PlaceSalon struct{ Reste int64 }

func (e *PlaceSalon) Error() string { return ErrBudget.Error() }

// Is : une PlaceSalon est un ErrBudget.
func (e *PlaceSalon) Is(t error) bool { return t == ErrBudget }

// Attente : limite atteinte ; réessayer après Retry.
type Attente struct{ Retry time.Duration }

func (e *Attente) Error() string {
	return "salon: limite atteinte, réessayer dans " + strconv.FormatInt(int64(e.Retry.Seconds()), 10) + " s"
}
