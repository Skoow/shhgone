package config

import (
	"errors"
	"fmt"
	"os"
)

// Paiement : pass Plus et Pro (conception du paiement §10). Désactivé par défaut : sans
// SHH_PAIEMENT=1, aucune route /api/payment/* (sauf l'offre « fermée »), aucun fichier lu.
// D42-52 (1er décembre 2026) : aucun prestataire, donc aucune vente, tant que le BTCPay Server
// hébergé par nous n'est pas conçu et codé. SHH_PAIEMENT=1 ouvre seulement ce qui ne vend rien :
// pass, jetons anonymes, accès offerts par l'exploitant, révocation à la main (paiements.db).
// Aucune variable de prestataire n'est lue (deploy/commun.sh refuse les fichiers secrets des
// anciens prestataires laissés sur un serveur).
type Paiement struct {
	Essai bool   // SHH_PAIEMENT_ESSAI=1 : base marquée « essai » (paiements.db d'essai)
	TVA   string // SHH_TVA : franchise, france ou oss
}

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
	switch v := os.Getenv("SHH_TVA"); v {
	case "", "franchise", "france", "oss":
		p.TVA = v
	default:
		return fmt.Errorf("SHH_TVA invalide (franchise, france ou oss): %q", v)
	}
	if !c.Paiement {
		return nil
	}
	switch {
	case c.Origin == "":
		return errors.New("SHH_PAIEMENT=1 exige SHH_ORIGIN (émetteur des jetons, liens des accès offerts)")
	case p.TVA == "":
		return errors.New("SHH_PAIEMENT=1 exige SHH_TVA (franchise, france ou oss : régime de TVA choisi par l'exploitant)")
	case p.TVA == "oss":
		// Sous le régime OSS, un paiement en crypto ne donne qu'une preuve de localisation sur les
		// deux exigées (conception §9.1) : rien ne serait vendable, même avec BTCPay.
		return errors.New("SHH_PAIEMENT=1 avec SHH_TVA=oss : aucun moyen de paiement vendable (la crypto, seul moyen, n'est pas vendue sous le régime OSS)")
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
