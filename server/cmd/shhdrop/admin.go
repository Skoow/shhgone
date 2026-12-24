package main

import (
	"bytes"
	"crypto/hkdf"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/salon"
	"github.com/skoow/shhdrop/server/internal/share"
	"github.com/skoow/shhdrop/server/internal/store"
)

// maxStdinLink : longueur maximale d'un lien lu sur l'entrée standard (destroy -).
const maxStdinLink = 4096

// Codes de sortie : 0 ok, 1 opération échouée, 2 erreur d'usage.
// La sortie ne reprend jamais l'argument reçu (il peut contenir un secret).
// Les commandes ne créent jamais le dossier de données ni ses bases : il doit exister et
// contenir shares.db. Chaque réussite affiche le
// chemin absolu du dossier et le nombre de partages touchés.
func runAdmin(args []string, cfg config.Config, stdin io.Reader, stdout, stderr io.Writer) int {
	usage := func(msg string) int {
		fmt.Fprintln(stderr, msg)
		fmt.Fprintln(stderr, "usage: shhdrop admin freeze|unfreeze|destroy - (lien lu sur l'entrée standard)|wipe --yes")
		fmt.Fprintln(stderr, "       shhdrop admin bannir - [--motif 1..10] (lien de salon sur l'entrée standard ; définitif, compte effacé)")
		fmt.Fprintln(stderr, "       shhdrop admin paiement revoquer <commande> (32 caractères hexadécimaux, lus chez le prestataire)")
		fmt.Fprintln(stderr, "       shhdrop admin paiement revoquer-pass <empreinte> | offerts | ventes suspendre|retablir|etat")
		fmt.Fprintln(stderr, "       shhdrop admin bannis liste | lever <B-…>")
		fmt.Fprintln(stderr, "       shhdrop admin etat | signales")
		fmt.Fprintln(stderr, aideCourte)
		return 2
	}
	fail := func(err error) int {
		fmt.Fprintln(stderr, "erreur:", publicMessage(err)) // jamais une erreur système
		return 1
	}
	if len(args) == 0 {
		return usage("commande admin manquante")
	}
	switch args[0] {
	case "help", "--help", "-h", "aide":
		fmt.Fprint(stdout, aideAdmin)
		return 0
	case "etat", "signales":
		if len(args) != 1 {
			return usage(args[0] + " n'a pas d'argument")
		}
		if args[0] == "etat" {
			return runEtat(cfg, stdout, stderr)
		}
		return runSignales(cfg, stdout, stderr)
	}
	if args[0] == "bannir" || args[0] == "bannis" {
		return runBannis(args, cfg, stdin, stdout, stderr, usage, fail)
	}
	if args[0] == "paiement" {
		return runPaiement(args, cfg, stdout, stderr, usage, fail)
	}
	switch args[0] {
	case "freeze", "unfreeze":
		if len(args) != 1 {
			return usage(args[0] + " n'a pas d'argument")
		}
	case "destroy":
		if len(args) != 2 || args[1] != "-" {
			// Spec §32 : le lien ne contient plus que la clé (après #) ; en argument, elle irait
			// dans l'historique du shell et dans /proc/<pid>/cmdline.
			return usage("destroy lit le lien signalé sur l'entrée standard : shhdrop admin destroy -")
		}
	case "wipe":
		if len(args) != 2 || args[1] != "--yes" {
			return usage("wipe efface tous les partages et tous les salons : relancer avec --yes pour confirmer")
		}
	default:
		return usage("commande admin inconnue")
	}

	// destroy : le lien est lu avant d'ouvrir quoi que ce soit ; seule K_accès en est gardée
	// (K_accès_s pour un lien de salon #c<43>), effacée à la fin.
	var kAcces []byte
	var estSalon bool
	if args[0] == "destroy" {
		lien, err := lireLienSaisi(stdin, stderr)
		if err != nil {
			return usage(err.Error())
		}
		kAcces, estSalon, err = cleAccesDuLien(lien)
		clear(lien)
		if err != nil {
			return usage(err.Error())
		}
		defer clear(kAcces)
	}

	dir, err := adminDataDir(cfg.DataDir)
	if err != nil {
		return fail(err)
	}
	frozen := filepath.Join(dir, "frozen")
	svc, closeFn, err := openService(cfg, dir)
	if err != nil {
		return fail(err)
	}
	defer closeFn()

	switch args[0] {
	case "freeze":
		if err := freeze(frozen); err != nil {
			return fail(err)
		}
		n, err := countShares(svc)
		if err != nil {
			return fail(err)
		}
		fmt.Fprintf(stdout, "créations suspendues (%s ; %s)\n", dir, pluriel(n, "partage en place", "partages en place"))
	case "unfreeze":
		if err := unfreeze(frozen); err != nil {
			return fail(err)
		}
		fmt.Fprintf(stdout, "créations rétablies (%s)\n", dir)
	case "destroy":
		if estSalon {
			return destroySalon(svc, dir, kAcces, stdout, stderr, fail)
		}
		// D42-95 : même pierre tombale que le bouton « Détruire » du tableau de bord (D42-77) :
		// le lien dira « supprimé par Shhgone » pendant 30 jours.
		if err := svc.ModererAdmin(kAcces); err != nil {
			if errors.Is(err, share.ErrNotFound) {
				fmt.Fprintf(stderr, "introuvable%s (%s ; 0 partage détruit)\n", dejaModere(svc, kAcces), dir)
				return 1
			}
			return fail(err)
		}
		fmt.Fprintf(stdout, "1 partage détruit (%s)\n", dir)
	case "wipe":
		// Gel d'abord, laissé en place : aucune création ne s'intercale pendant l'effacement.
		if err := freeze(frozen); err != nil {
			return fail(err)
		}
		fmt.Fprintf(stdout, "créations suspendues (relancer « shhdrop admin unfreeze » pour les rétablir)\n")
		ids, err := svc.Blobs.List()
		if err != nil {
			return fail(err)
		}
		var errs []error
		for _, id := range ids {
			errs = append(errs, svc.Blobs.Delete(id))
		}
		res, err := svc.DB.Exec(`DELETE FROM shares`)
		errs = append(errs, err)
		var n int64
		if err == nil {
			n, err = res.RowsAffected()
			errs = append(errs, err, store.Checkpoint(svc.DB))
		}
		if err := errors.Join(errs...); err != nil {
			return fail(err)
		}
		fmt.Fprintf(stdout, "%s, fichiers compris (%s)\n", pluriel(int(n), "partage effacé", "partages effacés"), dir)
		// Salons : pièces, conversations et lignes ; le serveur en marche ferme leurs
		// connexions au tick suivant (lignes disparues). Base d'une version antérieure : pas
		// de table du salon, aucun salon à effacer.
		switch err := store.RequireCurrent(svc.DB); {
		case err == nil:
			ns, err := salon.EffacerTout(svc.DB, filepath.Join(dir, dirSalonPieces), filepath.Join(dir, dirSalons))
			if err != nil {
				return fail(err)
			}
			fmt.Fprintf(stdout, "%s, pièces et conversations comprises (%s)\n", pluriel(int(ns), "salon effacé", "salons effacés"), dir)
		case errors.Is(err, store.ErrOldSchema):
			fmt.Fprintf(stdout, "aucun salon (base d'une version antérieure) (%s)\n", dir)
		default:
			return fail(err)
		}
		if _, err := os.Stat(filepath.Join(dir, "messagerie.db")); err == nil {
			fmt.Fprintln(stdout, "messagerie et comptes : non touchés (messages chiffrés en attente gardés)")
		}
		// Un téléchargement commencé sur un partage déjà retiré finit sur un descripteur que
		// seul le serveur en marche tient (grâce de 2 h, spec §41.8) : il doit le couper.
		cut, err := svc.CutAllDetached()
		if err != nil {
			return fail(err)
		}
		if cut {
			fmt.Fprintln(stdout, "lectures en cours coupées par le serveur en marche")
		} else {
			fmt.Fprintln(stdout, "ATTENTION : le serveur n'a pas confirmé la coupure des lectures en cours. "+
				"S'il tourne, le redémarrer maintenant : sinon, un téléchargement déjà commencé peut encore finir (jusqu'à 2 h). "+
				"S'il est arrêté, il n'y a rien à couper.")
		}
	}
	return 0
}

// runBannis : « bannir - » et « bannis … » (conception du compte §13, §21.11, §21.14.5 ;
// conception du compte par passkey §7.4 : par compte seulement, plus d'adresse).
// Exige SHH_COMPTES=1 (clé du serveur) et une comptes.db existante. Le lien se lit sur l'entrée
// standard, jamais en argument (historique du shell, /proc/<pid>/cmdline) ; la sortie ne le
// reprend jamais : seulement l'identifiant B-…. Bannissement définitif (D42-60) : les salons du
// compte et le compte lui-même sont effacés ; « bannis lever <B-…> » corrige une erreur.
// Les salons du compte sont détruits hors ligne (le serveur en marche ferme leurs connexions
// à sa passe suivante). La limite de 20 bannissements par heure ne vaut ici que pour cette
// commande (mémoire du processus) : qui l'exécute a déjà la machine.
func runBannis(args []string, cfg config.Config, stdin io.Reader, stdout, stderr io.Writer,
	usage func(string) int, fail func(error) int) int {
	motif := uint8(10)
	var id, action string
	if args[0] == "bannir" {
		if len(args) < 2 || args[1] != "-" {
			return usage("bannir lit le lien du salon sur l'entrée standard : shhdrop admin bannir -")
		}
		for r := args[2:]; len(r) > 0; r = r[2:] {
			if len(r) < 2 {
				return usage("option sans valeur")
			}
			n, err := strconv.Atoi(r[1])
			switch {
			case err != nil:
				return usage("valeur non numérique")
			case r[0] == "--motif" && n >= 1 && n <= 10:
				motif = uint8(n)
			default:
				return usage("--motif 1 à 10 (plus de durée : bannissement définitif)")
			}
		}
	} else {
		if len(args) < 2 {
			return usage("bannis : action manquante")
		}
		action = args[1]
		switch {
		case action == "liste" && len(args) == 2:
		case action == "lever" && len(args) == 3:
			id = args[2]
		default:
			return usage("bannis : action ou arguments inconnus")
		}
	}
	if !cfg.Comptes {
		return usage("bannir et bannis exigent SHH_COMPTES=1 (et SHH_COMPTES_CLE_FILE)")
	}
	var lu []byte
	if args[0] == "bannir" {
		var err error
		if lu, err = lireLienSaisi(stdin, stderr); err != nil {
			return usage(err.Error())
		}
		defer clear(lu)
	}
	dir, err := adminDataDir(cfg.DataDir)
	if err != nil {
		return fail(err)
	}
	cles, err := compte.LireCles(cfg.ComptesCleFile)
	if err != nil {
		return fail(shown(err.Error()))
	}
	chemin := filepath.Join(dir, "comptes.db")
	if fi, err := os.Stat(chemin); err != nil || !fi.Mode().IsRegular() {
		return fail(shownf("%s ne contient pas comptes.db : aucun compte (rien n'a été fait)", dir))
	}
	cdb, err := compte.OuvrirBase(chemin)
	if errors.Is(err, compte.ErrBasePlusRecente) || errors.Is(err, compte.ErrBaseEmail) {
		return fail(shown(err.Error()))
	}
	if err != nil {
		return fail(err)
	}
	defer cdb.Close()
	svc, closeFn, err := openService(cfg, dir)
	if err != nil {
		return fail(err)
	}
	defer closeFn()
	pieces, conv := &blob.Store{Dir: filepath.Join(dir, dirSalonPieces)}, filepath.Join(dir, dirSalons)
	now := cfg.Now
	if now == nil {
		now = time.Now
	}
	// Pass rattachés au compte (D42-61) : révoqués dans paiements.db, si elle existe (paiement
	// jamais activé : aucun pass à révoquer).
	var revoquerPass func(q [32]byte) (bool, error)
	if cp := filepath.Join(dir, "paiements.db"); args[0] == "bannir" {
		if fi, err := os.Stat(cp); err == nil && fi.Mode().IsRegular() {
			pdb, err := ouvrirPaiements(cp)
			if err != nil {
				return fail(err)
			}
			defer pdb.Close()
			revoquerPass = func(q [32]byte) (bool, error) { return paiement.RevoquerEmpreinteBase(pdb, now, q) }
		}
	}
	cs, err := compte.NewService(compte.Config{DB: cdb, Cles: cles, Limites: limits.New(now), Now: now,
		Max: max(1, cfg.ComptesMax), RevoquerPass: revoquerPass, Supprimes: filepath.Join(dir, compte.DossierSupprimes),
		FermerSalons: func(h [16]byte) (int, error) {
			if err := store.RequireCurrent(svc.DB); err != nil {
				return 0, err
			}
			n, err := salon.FermerDuCompteHorsLigne(svc.DB, pieces, conv, h, now())
			if err == nil {
				err = store.Checkpoint(svc.DB)
			}
			return n, err
		}})
	if err != nil {
		return fail(err)
	}
	if args[0] == "bannis" {
		return bannisCmd(cs, action, id, dir, stdout, stderr, usage, fail)
	}
	return bannirCmd(cs, svc, lu, motif, dir, stdout, stderr, usage, fail)
}

func etatBan(v compte.BanVue) string {
	return fmt.Sprintf("%s définitif depuis le %s, motif %d, salons fermés : %d", v.ID, v.Debut, v.Motif, v.SalonsFermes)
}

// bannirCmd : lien de salon (#c<43>) : son compte créateur est banni.
func bannirCmd(cs *compte.Service, svc *share.Service, lu []byte, motif uint8, dir string,
	stdout, stderr io.Writer, usage func(string) int, fail func(error) int) int {
	ligne, ok := seuleLigne(lu)
	if !ok {
		return usage(errUneLigne.Error())
	}
	k, estSalon, err := cleAccesDuLien(ligne)
	if err != nil || !estSalon {
		clear(k)
		return usage("lien de salon (#c<clé>) attendu")
	}
	if err := store.RequireCurrent(svc.DB); err != nil {
		clear(k)
		return fail(err)
	}
	var cb []byte
	err = svc.DB.QueryRow(`SELECT compte FROM salons WHERE access_v=?`, share.Verifier(k)).Scan(&cb)
	clear(k)
	if errors.Is(err, sql.ErrNoRows) {
		fmt.Fprintf(stderr, "introuvable : aucun salon pour ce lien (%s ; rien n'a été fait)\n", dir)
		return 1
	}
	if err != nil {
		return fail(err)
	}
	if len(cb) != 16 {
		fmt.Fprintf(stderr, "aucun compte à bannir : salon créé sans compte ; « shhdrop admin destroy - » le détruit (%s)\n", dir)
		return 1
	}
	b, err := cs.Bannir([16]byte(cb), motif)
	switch {
	case errors.Is(err, compte.ErrEtape):
		fmt.Fprintf(stderr, "aucun compte à bannir : le compte du salon n'existe plus (%s)\n", dir)
		return 1
	case err != nil:
		return fail(err)
	}
	// Décision du propriétaire du 6 décembre (campagne d'essais, n° 14) : le nombre de pass
	// révoqués est toujours dit (0 compris) ; accords par pluriel (0 et 1 au singulier).
	fmt.Fprintf(stdout, "compte banni définitivement %s (motif %d) ; %s ; %s ; compte effacé (%s)\n", b.Vue.ID,
		b.Vue.Motif, pluriel(b.SalonsFermes, "salon fermé", "salons fermés"), pluriel(b.PassRevoques, "pass révoqué", "pass révoqués"), dir)
	return 0
}

// bannisCmd : liste (toutes les pages) ou levée d'un bannissement ; l'état d'avant est affiché.
func bannisCmd(cs *compte.Service, action, id, dir string, stdout, stderr io.Writer,
	usage func(string) int, fail func(error) int) int {
	if action == "liste" {
		for page := 0; ; page++ {
			l, total, err := cs.ListeBans(page)
			if err != nil {
				return fail(err)
			}
			for _, v := range l {
				fmt.Fprintln(stdout, etatBan(v))
			}
			if (page+1)*50 >= total {
				fmt.Fprintf(stdout, "%s (%s)\n", pluriel(total, "bannissement", "bannissements"), dir)
				return 0
			}
		}
	}
	avant, err := cs.LeverBan(id)
	switch {
	case errors.Is(err, compte.ErrRequete):
		return usage("identifiant B-XXXX-XXXX-XXXXX invalide")
	case errors.Is(err, compte.ErrEtape):
		fmt.Fprintf(stderr, "introuvable : aucun bannissement sous cet identifiant (%s)\n", dir)
		return 1
	case err != nil:
		return fail(err)
	}
	fmt.Fprintln(stdout, "avant :", etatBan(avant))
	fmt.Fprintf(stdout, "après : levé (pseudo exact et passkeys de nouveau disponibles ; le compte effacé ne revient pas) (%s)\n", dir)
	return 0
}

// adminKillWait : attente de la réponse du serveur en marche (kill.go).
var adminKillWait = 3 * time.Second

// adminDataDir : chemin absolu d'un dossier existant qui contient shares.db.
func adminDataDir(dir string) (string, error) {
	if !filepath.IsAbs(dir) {
		return "", shownf("SHH_DATA_DIR doit être un chemin absolu (dossier contenant shares.db) : %q", dir)
	}
	fi, err := os.Stat(filepath.Join(dir, "shares.db"))
	if err != nil || !fi.Mode().IsRegular() {
		return "", shownf("SHH_DATA_DIR %s ne contient pas shares.db : mauvais dossier ? (rien n'a été fait)", dir)
	}
	return dir, nil
}

// dejaModere : « : déjà supprimé par Shhgone le JJ/MM/AAAA » si le lien porte une pierre tombale
// de modération (D42-77 ; ADMIN-19), sinon rien.
func dejaModere(svc *share.Service, kAcces []byte) string {
	if j, ok := share.JourModeration(svc.DB, share.Verifier(kAcces), svc.Now()); ok {
		return " : déjà supprimé par Shhgone le " + j.Format("02/01/2006") + " (marque gardée 30 jours)"
	}
	return ""
}

// lireLien lit l'entrée standard, bornée, dans un seul tampon (à effacer par l'appelant).
func lireLien(r io.Reader) ([]byte, error) {
	buf := make([]byte, maxStdinLink+1)
	n, err := io.ReadFull(r, buf)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		clear(buf)
		return nil, errors.New("entrée standard illisible")
	}
	if n > maxStdinLink {
		clear(buf)
		return nil, errors.New("entrée standard trop longue")
	}
	return buf[:n], nil
}

var (
	errUneLigne    = errors.New("entrée standard : une seule ligne attendue (le lien)")
	errLienAttendu = errors.New("lien invalide (attendu : https://…/#<clé de 43 caractères>, #l<clé> sans mot de passe, ou #c<clé> pour un salon)")
)

// cleAccesDuLien tire K_accès du lien signalé, traité en OCTETS de bout en bout (jamais de
// chaîne, qu'on ne peut pas effacer :
// le lien, donc K_lien, restait en plusieurs exemplaires dans le tas). lien : une seule ligne
// non vide (espaces et lignes vides autour ignorés). Partage : les 43 caractères base64url
// après le dernier « # » (spec §32), ou la clé seule ; K_accès = HKDF-SHA-256(K_lien, sel
// vide, « shhdrop/v2/acces », 32) (spec §29.2). Salon : « c » puis 43 caractères (spec
// §39.3) ; K_accès_s = HKDF-SHA-256(K_lien, sel vide, « shhdrop/v2/salon/acces », 32)
// (vecteurs « cles » de engine/vectors/salon-v4.json). Tout autre lien (gestion #m<43>…) :
// erreur. K_lien décodée est effacée ici ; lien n'est pas modifié (à effacer par l'appelant, de
// même que la clé rendue). Ce qui ne peut pas être effacé : l'état interne de HMAC pendant le
// calcul, et les tampons de lecture du système ou de net/http.
func cleAccesDuLien(lien []byte) (k []byte, estSalon bool, err error) {
	ligne, ok := seuleLigne(lien)
	if !ok {
		return nil, false, errUneLigne
	}
	cle := ligne
	if i := bytes.LastIndexByte(ligne, '#'); i >= 0 {
		cle = ligne[i+1:]
	}
	info := "shhdrop/v2/acces"
	switch {
	case len(cle) == 44 && cle[0] == 'c':
		cle, estSalon, info = cle[1:], true, "shhdrop/v2/salon/acces"
	case len(cle) == 44 && cle[0] == 'l':
		// Partage sans mot de passe (« #l<43> », spec D42-28) : même K_accès, la marque « l »
		// n'est qu'une indication pour le navigateur (le serveur ne la reçoit jamais en ligne).
		cle = cle[1:]
	}
	var kLien [32]byte
	defer clear(kLien[:])
	if !decoderCle(&kLien, cle) {
		return nil, false, errLienAttendu
	}
	if k, err = hkdf.Key(sha256.New, kLien[:], nil, info, 32); err != nil {
		return nil, false, errLienAttendu
	}
	return k, estSalon, nil
}

// seuleLigne : la seule ligne non vide de b (sous-tranche de b, sans copie), espaces retirés.
func seuleLigne(b []byte) ([]byte, bool) {
	var ligne []byte
	for len(b) > 0 {
		l := b
		if i := bytes.IndexByte(b, '\n'); i >= 0 {
			l, b = b[:i], b[i+1:]
		} else {
			b = nil
		}
		if l = bytes.TrimSpace(l); len(l) == 0 {
			continue
		}
		if ligne != nil {
			return nil, false
		}
		ligne = l
	}
	return ligne, ligne != nil
}

// decoderCle décode 43 caractères base64url sans bourrage, canoniques, vers 32 octets (comme
// share.DecodeB64, sans passer par une chaîne). En cas d'échec, dst est effacé.
func decoderCle(dst *[32]byte, src []byte) bool {
	if len(src) != 43 {
		return false
	}
	var tmp [33]byte // Decode peut écrire au-delà de 32 octets avant de refuser
	defer clear(tmp[:])
	n, err := base64.RawURLEncoding.Strict().Decode(tmp[:], src)
	if err != nil || n != 32 {
		return false
	}
	copy(dst[:], tmp[:32])
	return true
}

// freeze crée le fichier de gel (0600) dans un dossier existant ; idempotent.
// Dates de frozen et du dossier de données remises à l'epoch tout de suite (elles donnaient
// l'heure du gel à la milliseconde) ; leur ctime est ramené par le janitor
// (share.Service.ScrubDataTimes), à la minute près. Au mieux : un échec de Chtimes ne change
// pas le gel.
func freeze(frozen string) error {
	f, err := os.OpenFile(frozen, os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	sansDate(frozen)
	sansDate(filepath.Dir(frozen))
	return nil
}

// sansDate : dates de contenu et d'accès de p à l'epoch, au mieux.
func sansDate(p string) { _ = os.Chtimes(p, time.Unix(0, 0), time.Unix(0, 0)) }

func countShares(svc *share.Service) (int, error) {
	var n int
	err := svc.DB.QueryRow(`SELECT count(*) FROM shares`).Scan(&n)
	return n, err
}

func openService(cfg config.Config, dir string) (*share.Service, func(), error) {
	db, err := store.OpenExisting(filepath.Join(dir, "shares.db"))
	if err != nil {
		return nil, nil, err
	}
	svc, err := share.NewService(share.Config{DB: db, Blobs: &blob.Store{Dir: filepath.Join(dir, "blobs")},
		Now: cfg.Now, StorageMax: cfg.StorageMaxBytes, FrozenFile: filepath.Join(dir, "frozen"),
		// Partage déjà retiré mais encore lu (grâce) : le serveur en marche le coupe (kill.go).
		KillWait: adminKillWait})
	if err != nil {
		db.Close()
		return nil, nil, err
	}
	return svc, func() { db.Close() }, nil
}

// destroySalon : destroy - d'un lien de salon : ligne rendue morte, puis pièces, conversation
// et ligne supprimées (salon.DetruireHorsLigne), pierre tombale de modération (D42-95), puis
// vidage du WAL ; le serveur en marche
// ferme les connexions en raison 2 à sa passe suivante. Exige le schéma courant (tables du salon). Ni le lien ni l'identifiant ne sont
// affichés.
func destroySalon(svc *share.Service, dir string, kAcces []byte, stdout, stderr io.Writer, fail func(error) int) int {
	if err := store.RequireCurrent(svc.DB); err != nil {
		return fail(err)
	}
	complet, err := salon.DetruireHorsLigne(svc.DB, &blob.Store{Dir: filepath.Join(dir, dirSalonPieces)},
		filepath.Join(dir, dirSalons), kAcces)
	if errors.Is(err, salon.ErrNotFound) {
		fmt.Fprintf(stderr, "introuvable%s (%s ; 0 salon détruit)\n", dejaModere(svc, kAcces), dir)
		return 1
	}
	if err != nil {
		return fail(err)
	}
	// D42-95 : pierre tombale de modération, comme le tableau de bord (D42-77) ; posée dès que le
	// salon est mort pour tous, même si un effacement de pièce reste à finir.
	if err := share.PoserModeration(svc.DB, share.Verifier(kAcces), svc.Now()); err != nil {
		fmt.Fprintf(stderr, "salon détruit, mais la marque « supprimé par Shhgone » n'a pas pu être écrite : son lien dira "+
			"seulement « n'existe plus » (%s)\n", dir)
	}
	if !complet {
		// Jamais « détruit » pour une ligne encore en base.
		fmt.Fprintf(stderr, "salon rendu inaccessible (plus aucune requête ne le voit), mais des pièces déposées pendant la "+
			"commande restent à effacer (%s) : le serveur en marche le fait dans la seconde ; relancer la commande pour "+
			"vérifier (réponse attendue : introuvable)\n", dir)
		return 1
	}
	if err := store.Checkpoint(svc.DB); err != nil {
		return fail(err)
	}
	fmt.Fprintf(stdout, "1 salon détruit (%s)\n", dir)
	return 0
}
