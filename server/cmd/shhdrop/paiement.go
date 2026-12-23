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
	"time"

	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/paiement"
)

// paiements : base et service du paiement (conception du paiement §10).
type paiements struct {
	db  *sql.DB
	svc *paiement.Service
}

// setupPaiement : sans SHH_PAIEMENT=1, rien (nil : aucun fichier lu ni créé, aucun client
// sortant). Sinon la clé marchand d'OxaPay, si elle est posée (SHH_OXAPAY_CLE_FILE, D42-54),
// est lue et vérifiée (refus de démarrer, message sans valeur), paiements.db ouverte (créée en
// 0600) dans SHH_DATA_DIR, puis le service avec OxaPay. Sans clé : aucun prestataire, aucun
// client sortant, aucune vente (« Bientôt ») ; pass, jetons et accès offerts fonctionnent.
func setupPaiement(cfg config.Config) (*paiements, error) {
	if !cfg.Paiement {
		return nil, nil
	}
	p := cfg.Pay
	var prest []paiement.Prestataire
	if p.AvecOxaPay() {
		cle, err := paiement.LireSecret("SHH_OXAPAY_CLE_FILE", p.OxaPayCleFile)
		if err != nil {
			return nil, shown(err.Error())
		}
		var cl *paiement.Client
		// Condition redondante avec le retour ci-dessus, gardée exprès :
		// TestClientPaiementSeulementAvecPaiement vérifie que le seul client sortant n'est créé
		// que dans un « if …Paiement ».
		if cfg.Paiement {
			cl = paiement.NouveauClient()
		}
		prest = append(prest, paiement.NouvelOxaPay(cle, p.Essai, cl))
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
	svc, err := paiement.NewService(paiement.Config{DB: db, Now: cfg.Now, Origine: cfg.Origin, Prestataires: prest,
		Emetteur: emetteurJetons(cfg.Origin), FichierSuspension: filepath.Join(cfg.DataDir, FichierVentesSuspendues)})
	if err != nil {
		db.Close()
		return nil, err
	}
	return &paiements{db: db, svc: svc}, nil
}

// FichierVentesSuspendues : fichier du dossier de données dont la présence suspend les ventes
// (décision du propriétaire du 6 décembre, campagne d'essais, n° 35 ; ADMIN-7) : posé et retiré
// par le tableau de bord et par « shhdrop admin paiement ventes suspendre|retablir », lu à
// chaque commande ; il survit donc au redémarrage (deploy.sh, retour arrière, plantage).
const FichierVentesSuspendues = "ventes-suspendues"

// runPaiement : commandes d'exploitation du paiement (paiements.db doit exister, sauf pour
// « ventes ») :
//   - « revoquer <commande> » (conception du paiement §5.5) : remboursement partiel ou abus
//     constaté. L'identifiant de commande n'est pas un secret (il est dans les métadonnées du
//     prestataire) ; il est lu en argument.
//   - « revoquer-pass <empreinte> » (OFFRES-19, campagne d'essais du 6 décembre) : un pass (accès
//     offert dont le lien a fuité, par exemple) révoqué par son empreinte Q, l'identifiant de 64
//     caractères hexadécimaux de la liste des accès offerts : elle ne donne aucun droit.
//   - « offerts » : liste des accès offerts (identifiant, nom, dates, état). La création reste au
//     tableau de bord : le lien d'accès ne doit pas sortir dans un terminal.
//   - « ventes suspendre|retablir|etat » (n° 35 du 6 décembre) : le fichier de suspension.
func runPaiement(args []string, cfg config.Config, stdout, stderr io.Writer, usage func(string) int, fail func(error) int) int {
	const aide = "paiement : shhdrop admin paiement revoquer <commande> | revoquer-pass <empreinte> | offerts | ventes suspendre|retablir|etat"
	if len(args) < 2 {
		return usage(aide)
	}
	switch {
	case args[1] == "revoquer" && len(args) == 3:
		if _, ok := paiement.CommandeDe(args[2]); !ok {
			return usage("commande : 32 caractères hexadécimaux minuscules")
		}
	case args[1] == "revoquer-pass" && len(args) == 3:
		if _, ok := paiement.EmpreinteDe(args[2]); !ok {
			return usage("empreinte : 64 caractères hexadécimaux minuscules (liste « shhdrop admin paiement offerts »)")
		}
	case args[1] == "offerts" && len(args) == 2:
	case args[1] == "ventes" && len(args) == 3 && (args[2] == "suspendre" || args[2] == "retablir" || args[2] == "etat"):
	default:
		return usage(aide)
	}
	dir, err := adminDataDir(cfg.DataDir)
	if err != nil {
		return fail(err)
	}
	if args[1] == "ventes" {
		f := filepath.Join(dir, FichierVentesSuspendues)
		if args[2] != "etat" {
			if err := paiement.SuspendreFichier(f, args[2] == "suspendre"); err != nil {
				return fail(err)
			}
		}
		if paiement.FichierSuspenduPresent(f) {
			fmt.Fprintf(stdout, "ventes suspendues : aucune nouvelle commande, même après un redémarrage (%s)\n", dir)
		} else {
			fmt.Fprintf(stdout, "ventes ouvertes (si la clé OxaPay est posée) (%s)\n", dir)
		}
		return 0
	}
	chemin := filepath.Join(dir, "paiements.db")
	if fi, err := os.Stat(chemin); err != nil || !fi.Mode().IsRegular() {
		return fail(shownf("%s ne contient pas paiements.db (paiement jamais activé ?) : rien n'a été fait", dir))
	}
	db, err := ouvrirPaiements(chemin)
	if err != nil {
		return fail(err)
	}
	defer db.Close()
	now := cfg.Now
	if now == nil {
		now = time.Now
	}
	switch args[1] {
	case "revoquer-pass":
		q, _ := paiement.EmpreinteDe(args[2])
		fait, err := paiement.RevoquerEmpreinteBase(db, now, q)
		if err != nil {
			return fail(err)
		}
		if !fait {
			fmt.Fprintf(stderr, "aucun pass actif de cette empreinte (inconnu, déjà révoqué ou fini) (%s ; rien n'a été fait)\n", dir)
			return 1
		}
		fmt.Fprintf(stdout, "pass révoqué : plus aucun jeton émis ; ceux déjà émis meurent au plus tard après-demain (%s)\n", dir)
		return 0
	case "offerts":
		l, err := paiement.AccesOffertsBase(db, now)
		if err != nil {
			return fail(err)
		}
		for _, a := range l {
			// Nom donné par l'exploitant : caractères de contrôle déjà refusés à l'écriture (nom.Propre).
			fmt.Fprintf(stdout, "%s  %-8s du %s, fin %s (exclue)  %q\n", a.ID, a.Etat, a.Cree, a.Fin, a.Nom)
		}
		fmt.Fprintf(stdout, "%d accès offert(s) (%s)\n", len(l), dir)
		return 0
	}
	c, _ := paiement.CommandeDe(args[2])
	trouve, err := paiement.RevoquerBase(db, now, c)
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

// emetteurJetons : issuer_name des jetons anonymes (offres et annuaire) : l'hôte public du site
// (SHH_ORIGIN sans schéma ni port).
func emetteurJetons(origine string) string {
	e := strings.TrimPrefix(strings.TrimPrefix(origine, "https://"), "http://")
	if h, _, err := net.SplitHostPort(e); err == nil {
		return h
	}
	return e
}

// ouvrirPaiements : paiements.db pour une commande ; base d'une version plus récente dite telle quelle.
func ouvrirPaiements(chemin string) (*sql.DB, error) {
	db, err := paiement.OuvrirBase(chemin)
	if errors.Is(err, paiement.ErrBasePlusRecente) {
		return nil, shown(err.Error())
	}
	return db, err
}
