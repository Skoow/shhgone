package config

import (
	"errors"
	"fmt"
	"os"
)

// Paiement : vente de Plus et Pro (conception du paiement §10). Désactivé par défaut : sans
// SHH_PAIEMENT=1, aucune route /api/payment/*, aucun fichier lu, aucun appel sortant. Paiement
// unique en cryptomonnaie seulement (D42-44, 1er décembre 2026 : Stripe, PayPal et les
// abonnements retirés ; leurs variables SHH_STRIPE_* et SHH_PAYPAL_* ne sont plus lues).
type Paiement struct {
	Essai bool   // SHH_PAIEMENT_ESSAI=1 : bac à sable
	TVA   string // SHH_TVA : franchise, france ou oss
	// NOWPayments : SHH_NOWPAYMENTS_CLE_FILE et SHH_NOWPAYMENTS_IPN_FILE (les deux ou aucun).
	NOWPaymentsCleFile, NOWPaymentsIPNFile string
}

// AvecNOWPayments : prestataire complètement configuré.
func (p Paiement) AvecNOWPayments() bool { return p.NOWPaymentsCleFile != "" }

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
	for _, f := range []struct {
		nom string
		dst *string
	}{{"SHH_NOWPAYMENTS_CLE_FILE", &p.NOWPaymentsCleFile}, {"SHH_NOWPAYMENTS_IPN_FILE", &p.NOWPaymentsIPNFile}} {
		if *f.dst, err = secretFile(f.nom, c.DataDir); err != nil {
			return err
		}
	}
	// Prestataire à moitié configuré : refus, même paiement désactivé (erreur visible tout de suite).
	if (p.NOWPaymentsCleFile == "") != (p.NOWPaymentsIPNFile == "") {
		return errors.New("NOWPayments : SHH_NOWPAYMENTS_CLE_FILE et SHH_NOWPAYMENTS_IPN_FILE vont ensemble")
	}
	if !c.Paiement {
		return nil
	}
	switch {
	case c.Origin == "":
		return errors.New("SHH_PAIEMENT=1 exige SHH_ORIGIN (adresses de retour et des webhooks)")
	case p.TVA == "":
		return errors.New("SHH_PAIEMENT=1 exige SHH_TVA (franchise, france ou oss : régime de TVA choisi par l'exploitant)")
	case p.TVA == "oss":
		// Sous le régime OSS, un paiement en crypto ne donne qu'une preuve de localisation sur les
		// deux exigées (conception §9.1) : rien ne serait vendable. Refus au démarrage plutôt
		// qu'un paiement « activé » qui ne propose rien.
		return errors.New("SHH_PAIEMENT=1 avec SHH_TVA=oss : aucun moyen de paiement vendable (la crypto, seul moyen, n'est pas vendue sous le régime OSS)")
	case !p.AvecNOWPayments():
		return errors.New("SHH_PAIEMENT=1 exige le prestataire complet (NOWPayments)")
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
