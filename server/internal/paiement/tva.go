package paiement

import "errors"

// Régime de TVA choisi par l'exploitant (SHH_TVA, conception §9.1) : aucune valeur par défaut.
type Regime uint8

const (
	// Franchise en base (art. 293 B du CGI) : aucune TVA facturée.
	Franchise Regime = 1
	// France : TVA française sur toutes les ventes (sous le seuil de 10 000 € de ventes à des
	// particuliers d'autres pays de l'UE ; au-delà : à voir avec le comptable, D42-45).
	France Regime = 2
	// OSS : TVA du pays du client (guichet unique). Plus vendable : le pays n'est plus demandé.
	OSS Regime = 3
)

// RegimeDe : « franchise », « france » ou « oss ».
func RegimeDe(s string) (Regime, bool) {
	switch s {
	case "franchise":
		return Franchise, true
	case "france":
		return France, true
	case "oss":
		return OSS, true
	}
	return 0, false
}

// String : « franchise », « france » ou « oss » ; "" pour un régime inconnu.
func (r Regime) String() string {
	switch r {
	case Franchise:
		return "franchise"
	case France:
		return "france"
	case OSS:
		return "oss"
	}
	return ""
}

// tauxFR : taux normal de la TVA française, en points de base (2000 = 20 %), à vérifier par le
// comptable avant la première vente.
const tauxFR = 2000

// Taux appliqué sous ce régime, en points de base : le même que Ventiler. Public (aucun secret) :
// la note de vente du site le recopie (conception §9.3).
func Taux(r Regime) int64 {
	if r == France {
		return tauxFR
	}
	return 0
}

// Ventilation d'un prix TTC (centimes) : HT + TVA = TTC.
type Ventilation struct {
	HT, TVA int64
	Taux    int64 // points de base
}

// Ventiler : HT = arrondi au plus proche (moitié vers le haut) de TTC × 10 000 / (10 000 + taux),
// TVA = TTC − HT (conception §9.1). Le pays de l'acheteur n'est ni demandé ni connu (décision
// du propriétaire, 1er décembre 2026, D42-45 : paiement en cryptomonnaie seulement) : franchise,
// aucune TVA ; France, TVA française sur toutes les ventes, où que soit l'acheteur. Le régime
// OSS (TVA du pays du client) n'est donc plus vendable : erreur (le serveur le refuse déjà au
// démarrage avec le paiement activé).
func Ventiler(r Regime, ttc int64) (Ventilation, error) {
	switch r {
	case Franchise:
		return Ventilation{HT: ttc}, nil
	case France:
		d := int64(10000 + tauxFR)
		ht := (ttc*10000*2 + d) / (2 * d)
		return Ventilation{HT: ht, TVA: ttc - ht, Taux: tauxFR}, nil
	case OSS:
		return Ventilation{}, errors.New("régime OSS : aucune vente sans le pays de l'acheteur")
	}
	return Ventilation{}, errors.New("régime de TVA inconnu")
}
