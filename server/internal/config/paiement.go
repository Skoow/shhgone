package config

import (
	"errors"
	"fmt"
	"os"
)

// Paiement : pass Plus et Pro (conception du paiement §10). Désactivé par défaut : sans
// SHH_PAIEMENT=1, aucune route /api/payment/* (sauf l'offre « fermée »), aucun fichier lu.
// D42-54 (1er décembre 2026) : la vente passe par OxaPay, par redirection vers sa page de
// paiement. Sans SHH_OXAPAY_CLE_FILE (clé marchand pas encore posée par deploy/secret.sh),
// SHH_PAIEMENT=1 ouvre seulement ce qui ne vend rien (pass, jetons anonymes, accès offerts,
// révocation à la main) et les offres payantes restent « Bientôt », comme sous D42-52.
type Paiement struct {
	Essai bool // SHH_PAIEMENT_ESSAI=1 : base marquée « essai », factures OxaPay en bac à sable
	// OxaPayCleFile : SHH_OXAPAY_CLE_FILE, fichier de la clé marchand d'OxaPay (en-tête
	// merchant_api_key des appels et clé HMAC des webhooks) ; vide : aucun prestataire.
	OxaPayCleFile string
}

// AvecOxaPay : la clé marchand d'OxaPay est posée (le moyen « crypto » devient vendable).
func (p Paiement) AvecOxaPay() bool { return p.OxaPayCleFile != "" }

// ErrTVARetiree : SHH_TVA a été retiré (D42-53, 1er décembre 2026 : franchise en base de TVA,
// art. 293 B du CGI, aucun régime à choisir). Une valeur encore posée fait refuser le démarrage,
// jamais ignorée en silence : elle vient d'un déploiement ancien (comme sansEmail).
var ErrTVARetiree = errors.New("SHH_TVA a été retiré le 1er décembre (D42-53 : franchise en base de TVA, aucun réglage) ; " +
	"effacer la ligne SHH_TVA de deploy/.env")

// paiementFromEnv : comme comptesFromEnv, toute valeur posée est vérifiée même désactivé ; les
// règles de cohérence ne s'appliquent qu'avec SHH_PAIEMENT=1. Aucun fichier n'est lu ici.
func paiementFromEnv(c *Config) error {
	p := &c.Pay
	var err error
	if c.Paiement, err = bit("SHH_PAIEMENT"); err != nil {
		return err
	}
	if p.Essai, err = bit("SHH_PAIEMENT_ESSAI"); err != nil {
		return err
	}
	if os.Getenv("SHH_TVA") != "" {
		return ErrTVARetiree
	}
	// Chemin absolu, hors de SHH_DATA_DIR ; vérifié même paiement désactivé. Le fichier n'est lu
	// qu'au démarrage du paiement (cmd/shhdrop, paiement.LireSecret).
	if p.OxaPayCleFile, err = secretFile("SHH_OXAPAY_CLE_FILE", c.DataDir); err != nil {
		return err
	}
	if c.Paiement && c.Origin == "" {
		return errors.New("SHH_PAIEMENT=1 exige SHH_ORIGIN (émetteur des jetons, liens des accès offerts)")
	}
	return nil
}

func bit(nom string) (bool, error) {
	switch v := os.Getenv(nom); v {
	case "", "0":
		return false, nil
	case "1":
		return true, nil
	default:
		return false, fmt.Errorf("%s invalide (0 ou 1): %q", nom, v)
	}
}
