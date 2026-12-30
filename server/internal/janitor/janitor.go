// Package janitor efface les partages échus et réconcilie base et fichiers.
// Il n'écrit jamais d'identifiant ni de donnée : au plus une ligne fixe sur stderr.
package janitor

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sync/atomic"
	"time"

	"github.com/skoow/shhdrop/server/internal/share"
)

// Run appelle Sweep, recale la place utilisée sur le disque (blob.Store.Resync : la commande
// d'administration supprime des fichiers depuis un autre processus), brouille les dates
// d'inode des fichiers (blob.Store.ScrubTimes), puis vide le WAL
// (svc.Vidage.Maintenant : attente courte d'une base occupée par un autre processus, échec
// compté pour le tableau de bord), et enfin brouille les dates du dossier de données
// (brouillerDates), à chaque période, jusqu'à l'annulation de ctx.
func Run(ctx context.Context, svc *share.Service, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	failed := false
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		err := protect(func() error {
			_, err := svc.Sweep()
			if rerr := svc.Blobs.Resync(); rerr != nil {
				err = errors.Join(err, rerr)
			}
			// Dates d'inode des fichiers de partages ramenées à l'heure de ce passage, la même
			// pour tous.
			if serr := svc.Blobs.ScrubTimes(); serr != nil {
				err = errors.Join(err, serr)
			}
			if cerr := svc.Vidage.Maintenant(); cerr != nil {
				err = errors.Join(err, cerr)
			}
			// Puis celles du dossier de données (gel, demandes de destruction, base), après le
			// vidage qui vient d'écrire dans la base.
			if derr := brouillerDates(filepath.Dir(svc.FrozenFile), svc.Blobs.Gate); derr != nil {
				err = errors.Join(err, derr)
			}
			return err
		})
		// Au plus une ligne fixe par série d'erreurs, comme Watch (revue finale : une ligne
		// par minute tant qu'une erreur durait).
		if err != nil && !failed {
			fmt.Fprintln(sortie, "janitor: erreur de nettoyage")
			failed = true
		} else if err == nil {
			failed = false
		}
	}
}

// Watch appelle PollRemoved à chaque période (une seconde en production), jusqu'à
// l'annulation de ctx : un partage effacé par « shhdrop admin destroy » (autre processus)
// voit ses flux coupés et ses surveillances prévenues (spec §41.8). Aucune requête quand
// rien n'est surveillé ni en cours de lecture. Range aussi les octets lus par les ouvertures
// (RangerLectures, D42-31 : aucune requête quand rien n'a été lu), une dernière fois à l'arrêt.
func Watch(ctx context.Context, svc *share.Service, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	failed := false
	for {
		select {
		case <-ctx.Done():
			if protect(svc.RangerLectures) != nil {
				fmt.Fprintln(sortie, "janitor: erreur de surveillance")
			}
			return
		case <-t.C:
		}
		// Au plus une ligne fixe par série d'erreurs (jamais d'identifiant).
		err := protect(func() error { return errors.Join(svc.PollRemoved(), svc.RangerLectures()) })
		if err != nil && !failed {
			fmt.Fprintln(sortie, "janitor: erreur de surveillance")
			failed = true
		} else if err == nil {
			failed = false
		}
	}
}

// sortie : où vont les lignes fixes d'erreur (stderr ; remplacée par les tests).
var sortie io.Writer = os.Stderr

// errPanic : panique récupérée dans un tour de Run ou de Watch.
var errPanic = errors.New("janitor : panique récupérée")

// Compteurs du tableau de bord (D42-57), depuis le démarrage, un entier chacun : tours
// d'entretien ratés (toutes boucles de ce paquet) et paniques récupérées par protect.
var echecs, paniques atomic.Int64

// Echecs : tours d'entretien ratés depuis le démarrage (partages, surveillance, comptes,
// paiement), sans dire lesquels.
func Echecs() int64 { return echecs.Load() }

// Paniques : paniques récupérées dans l'entretien depuis le démarrage.
func Paniques() int64 { return paniques.Load() }

// protect exécute un tour de boucle et récupère une panique (une donnée inattendue en base
// arrêtait tout le processus) : elle devient errPanic, donc la ligne fixe habituelle sur
// stderr, sans la valeur ni la pile (elles pourraient contenir un identifiant). Le tour
// suivant a lieu normalement.
func protect(f func() error) (err error) {
	defer func() {
		if recover() != nil {
			paniques.Add(1)
			err = errPanic
		}
		if err != nil {
			echecs.Add(1)
		}
	}()
	return f()
}

// Reconcile, à appeler avant d'écouter : efface les fichiers sans ligne et les
// lignes sans fichier. Les fichiers qui ne sont pas des identifiants valides sont ignorés.
func Reconcile(svc *share.Service) error {
	files, err := svc.Blobs.List()
	if err != nil {
		return err
	}
	onDisk := make(map[string]bool, len(files))
	for _, id := range files {
		onDisk[id] = true
	}
	rs, err := svc.DB.Query(`SELECT id FROM shares`)
	if err != nil {
		return err
	}
	var ids []string
	for rs.Next() {
		var id string
		if err := rs.Scan(&id); err != nil {
			rs.Close()
			return err
		}
		ids = append(ids, id)
	}
	rs.Close()
	if err := rs.Err(); err != nil {
		return err
	}
	inDB := make(map[string]bool, len(ids))
	var errs []error
	for _, id := range ids {
		inDB[id] = true
		if !onDisk[id] {
			if _, err := svc.DB.Exec(`DELETE FROM shares WHERE id=?`, id); err != nil {
				errs = append(errs, err)
			}
		}
	}
	for _, id := range files {
		if !inDB[id] {
			if err := svc.Blobs.Delete(id); err != nil {
				errs = append(errs, err)
			}
		}
	}
	return errors.Join(errs...)
}

// Effaceur : la passe quotidienne du compte (compte.Service.Effacer : comptes inactifs depuis
// 13 mois, comptes bannis depuis 7 jours, sessions échues, demandes de contact de 30 jours ; les
// bannissements eux-mêmes, jamais).
type Effaceur interface {
	Effacer(now time.Time) (int, error)
}

// Comptes appelle eff.Effacer une fois par jour UTC : au démarrage, puis au premier tour de
// chaque nouveau jour (vérifié à chaque période), jusqu'à l'annulation de ctx. Une passe en
// erreur (ou en panique) est réessayée au tour suivant ; au plus une ligne fixe sur stderr par
// série d'erreurs, jamais d'identifiant ni de nombre.
func Comptes(ctx context.Context, eff Effaceur, now func() time.Time, every time.Duration) {
	quotidien(ctx, eff, now, every, "janitor: erreur d'effacement des comptes")
}

// Paiements : comme Comptes, pour paiements.db (paiement.Service.Effacer : commandes non payées,
// commandes et pass échus ; conception du paiement §5.7).
func Paiements(ctx context.Context, eff Effaceur, now func() time.Time, every time.Duration) {
	quotidien(ctx, eff, now, every, "janitor: erreur d'effacement des paiements")
}

func quotidien(ctx context.Context, eff Effaceur, now func() time.Time, every time.Duration, msg string) {
	t := time.NewTicker(every)
	defer t.Stop()
	fait, failed := "", false
	for {
		if j := now().UTC().Format("2006-01-02"); j != fait {
			err := protect(func() error { _, err := eff.Effacer(now()); return err })
			if err == nil {
				fait, failed = j, false
			} else if !failed {
				fmt.Fprintln(sortie, msg)
				failed = true
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// Purgeur : la passe quotidienne des boîtes de conversation (boites.Service.Purger : trames de
// 7 jours, boîtes échues).
type Purgeur interface {
	Purger(now time.Time) error
}

// Fichiers : fichiers de la messagerie échus ou abandonnés (boites.Service.PurgerFichiers), à chaque
// période jusqu'à l'annulation de ctx ; au plus une ligne fixe par série d'erreurs.
func Fichiers(ctx context.Context, purger func() error, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	failed := false
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		err := protect(purger)
		if err != nil && !failed {
			fmt.Fprintln(sortie, "janitor: erreur d'effacement des fichiers")
		}
		failed = err != nil
	}
}

type purge struct{ Purgeur }

func (p purge) Effacer(now time.Time) (int, error) { return 0, p.Purger(now) }

// Boites : comme Comptes, pour messagerie.db.
func Boites(ctx context.Context, p Purgeur, now func() time.Time, every time.Duration) {
	quotidien(ctx, purge{p}, now, every, "janitor: erreur d'effacement des boîtes")
}
