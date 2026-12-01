package main

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"

	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/paiement"
)

// paiements : base et service du paiement (conception du paiement §10).
type paiements struct {
	db  *sql.DB
	svc *paiement.Service
}

// setupPaiement : sans SHH_PAIEMENT=1, rien (nil : aucun fichier lu ni créé, aucun client
// sortant). Sinon les secrets sont lus et vérifiés (refus de démarrer, message sans valeur),
// paiements.db ouverte (créée en 0600) dans SHH_DATA_DIR, puis le service avec son prestataire.
func setupPaiement(cfg config.Config) (*paiements, error) {
	if !cfg.Paiement {
		return nil, nil
	}
	p := cfg.Pay
	regime, ok := paiement.RegimeDe(p.TVA)
	if !ok {
		return nil, shown("SHH_TVA invalide")
	}
	// Refus avant d'ouvrir (donc de créer) paiements.db ; config.FromEnv les refuse déjà.
	if regime == paiement.OSS {
		return nil, shown("SHH_PAIEMENT=1 avec SHH_TVA=oss : aucun moyen de paiement vendable (la crypto n'est pas vendue sous le régime OSS)")
	}
	if !p.AvecNOWPayments() {
		return nil, shown("SHH_PAIEMENT=1 exige le prestataire complet (NOWPayments)")
	}
	var prest []paiement.Prestataire
	var cl *paiement.Client
	// Condition redondante avec le retour ci-dessus, gardée exprès : TestClientPaiementSeulementAvecPaiement
	// vérifie que le seul client sortant n'est créé que dans un « if …Paiement ».
	if cfg.Paiement {
		cl = paiement.NouveauClient()
	}
	if p.AvecNOWPayments() {
		cle, err := paiement.LireSecret("SHH_NOWPAYMENTS_CLE_FILE", p.NOWPaymentsCleFile)
		if err != nil {
			return nil, shown(err.Error())
		}
		ipn, err := paiement.LireSecret("SHH_NOWPAYMENTS_IPN_FILE", p.NOWPaymentsIPNFile)
		if err != nil {
			return nil, shown(err.Error())
		}
		prest = append(prest, paiement.NouveauNOWPayments(cle, ipn, p.Essai, cl))
	}
	db, err := paiement.OuvrirBase(filepath.Join(cfg.DataDir, "paiements.db"))
	if errors.Is(err, paiement.ErrBasePlusRecente) {
		return nil, shown(err.Error())
	}
	if err != nil {
		return nil, err
	}
	if err := paiement.MarquerMode(db, p.Essai); err != nil {
		db.Close()
		if errors.Is(err, paiement.ErrBaseEssai) || errors.Is(err, paiement.ErrBaseReelle) {
			return nil, shown(err.Error())
		}
		return nil, err
	}
	// Émetteur des jetons anonymes : l'hôte public du site (SHH_ORIGIN sans schéma ni port).
	emetteur := strings.TrimPrefix(strings.TrimPrefix(cfg.Origin, "https://"), "http://")
	if h, _, err := net.SplitHostPort(emetteur); err == nil {
		emetteur = h
	}
	svc, err := paiement.NewService(paiement.Config{DB: db, Now: cfg.Now, Origine: cfg.Origin, Regime: regime, Prestataires: prest,
		Emetteur: emetteur})
	if err != nil {
		db.Close()
		return nil, err
	}
	return &paiements{db: db, svc: svc}, nil
}

// runPaiement : « shhdrop admin paiement revoquer <commande> » (conception du paiement §5.5) :
// remboursement partiel ou abus constaté. L'identifiant de commande n'est pas un secret (il est
// dans les métadonnées du prestataire) ; il est lu en argument. paiements.db doit exister.
func runPaiement(args []string, cfg config.Config, stdout, stderr io.Writer, usage func(string) int, fail func(error) int) int {
	if len(args) != 3 || args[1] != "revoquer" {
		return usage("paiement : shhdrop admin paiement revoquer <commande>")
	}
	c, ok := paiement.CommandeDe(args[2])
	if !ok {
		return usage("commande : 32 caractères hexadécimaux minuscules")
	}
	dir, err := adminDataDir(cfg.DataDir)
	if err != nil {
		return fail(err)
	}
	chemin := filepath.Join(dir, "paiements.db")
	if fi, err := os.Stat(chemin); err != nil || !fi.Mode().IsRegular() {
		return fail(shownf("%s ne contient pas paiements.db (paiement jamais activé ?) : rien n'a été fait", dir))
	}
	db, err := paiement.OuvrirBase(chemin)
	if err != nil {
		return fail(err)
	}
	defer db.Close()
	trouve, err := paiement.RevoquerBase(db, cfg.Now, c)
	if err != nil {
		return fail(err)
	}
	if !trouve {
		fmt.Fprintf(stderr, "commande introuvable (%s ; rien n'a été fait)\n", dir)
		return 1
	}
	fmt.Fprintf(stdout, "pass de la commande révoqué (%s)\n", dir)
	return 0
}
