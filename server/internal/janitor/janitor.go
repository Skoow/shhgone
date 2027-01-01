// Package janitor : entretien du serveur en marche (vidage du WAL, dates des fichiers, passes
// d'effacement). Il n'écrit jamais d'identifiant ni de donnée : au plus une ligne fixe sur stderr.
package janitor

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"sync/atomic"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/store"
)

// Run vide le WAL des bases (attente courte d'une base occupée par un autre processus, échec
// compté pour le tableau de bord), puis brouille les dates du dossier de données dir, à chaque
// période, jusqu'à l'annulation de ctx.
func Run(ctx context.Context, dir string, gate *blob.Gate, vidages []*store.Vidage, every time.Duration) {
	boucle(ctx, func() error {
		var errs []error
		for _, v := range vidages {
			errs = append(errs, v.Maintenant())
		}
		// Après les vidages, qui viennent d'écrire dans les bases.
		return errors.Join(append(errs, brouillerDates(dir, gate))...)
	}, every, "janitor: erreur de nettoyage")
}

// Fichiers : fichiers de la messagerie échus ou abandonnés (boites.Service.PurgerFichiers), à chaque
// période jusqu'à l'annulation de ctx.
func Fichiers(ctx context.Context, purger func() error, every time.Duration) {
	boucle(ctx, purger, every, "janitor: erreur d'effacement des fichiers")
}

// Demandes : gestes graves du site échus (compte.Service.Echeances), à chaque période jusqu'à l'annulation de ctx.
func Demandes(ctx context.Context, executer func() error, every time.Duration) {
	boucle(ctx, executer, every, "janitor: erreur d'exécution des demandes")
}

// Recue : sauvegarde envoyée depuis le tableau de bord et restée là (adminui.EffacerRecue), à chaque période jusqu'à
// l'annulation de ctx.
func Recue(ctx context.Context, effacer func() error, every time.Duration) {
	boucle(ctx, effacer, every, "janitor: erreur d'effacement de la sauvegarde reçue")
}

// Cles : clés des jetons de l'annuaire tirées d'avance (annuaire.Service.Cles), les anciennes et les jetons
// dépensés effacés (annuaire.Service.Purger), au démarrage puis à chaque
// période, jusqu'à l'annulation de ctx : aucune requête ne les attend.
func Cles(ctx context.Context, tirer func(context.Context) error, every time.Duration) {
	f := func() error {
		if err := tirer(ctx); ctx.Err() == nil {
			return err
		}
		return nil // arrêt pendant le tirage
	}
	const msg = "janitor: erreur sur les clés des jetons"
	if protect(f) != nil {
		fmt.Fprintln(sortie, msg)
	}
	boucle(ctx, f, every, msg)
}

// boucle : f à chaque période ; au plus une ligne fixe par série d'erreurs.
func boucle(ctx context.Context, f func() error, every time.Duration, msg string) {
	t := time.NewTicker(every)
	defer t.Stop()
	failed := false
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		err := protect(f)
		if err != nil && !failed {
			fmt.Fprintln(sortie, msg)
		}
		failed = err != nil
	}
}

// sortie : où vont les lignes fixes d'erreur (stderr ; remplacée par les tests).
var sortie io.Writer = os.Stderr

// errPanic : panique récupérée dans un tour d'entretien.
var errPanic = errors.New("janitor : panique récupérée")

// Compteurs du tableau de bord (D42-57), depuis le démarrage, un entier chacun : tours
// d'entretien ratés (toutes boucles de ce paquet) et paniques récupérées par protect.
var echecs, paniques atomic.Int64

// Echecs : tours d'entretien ratés depuis le démarrage, sans dire lesquels.
func Echecs() int64 { return echecs.Load() }

// Paniques : paniques récupérées dans l'entretien depuis le démarrage.
func Paniques() int64 { return paniques.Load() }

// protect exécute un tour de boucle et récupère une panique (une donnée inattendue en base ne doit pas arrêter le
// processus) : elle devient errPanic, donc la ligne fixe habituelle sur stderr, sans la valeur ni la pile (elles
// pourraient contenir un identifiant). Le tour suivant a lieu normalement.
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

type purge struct{ Purgeur }

func (p purge) Effacer(now time.Time) (int, error) { return 0, p.Purger(now) }

// Boites : comme Comptes, pour messagerie.db.
func Boites(ctx context.Context, p Purgeur, now func() time.Time, every time.Duration) {
	quotidien(ctx, purge{p}, now, every, "janitor: erreur d'effacement des boîtes")
}
