// Package store : réglages et vidage du WAL communs aux bases SQLite du serveur (comptes.db,
// messagerie.db ; métadonnées uniquement, jamais de contenu clair).
package store

import (
	"database/sql"
	"errors"

	_ "modernc.org/sqlite"
)

// Pragmas : dans le DSN, pour s'appliquer à chaque connexion. synchronous(FULL) : valeur par
// défaut, écrite pour qu'un changement du pilote ne l'abaisse pas en silence (NORMAL perdrait les
// dernières transactions à une coupure de courant). journal_size_limit(0) : le fichier -wal est
// ramené à zéro après CHAQUE point de contrôle, y compris les automatiques ; sinon les blocs déjà
// repliés, lignes supprimées comprises, restent écrits dans le fichier entre deux TRUNCATE du janitor.
// wal_autocheckpoint(8000) : point de contrôle automatique tous les 32 Mio au lieu de 4 (chacun attend deux
// fois le disque) ; Vidage passe de toute façon dans la seconde qui suit un effacement.
const Pragmas = "_pragma=journal_mode(WAL)&_pragma=synchronous(FULL)&_pragma=secure_delete(ON)" +
	"&_pragma=busy_timeout(" + busyTimeoutMs + ")&_pragma=foreign_keys(ON)&_pragma=temp_store(MEMORY)" +
	"&_pragma=journal_size_limit(0)&_pragma=wal_autocheckpoint(8000)"

// busyTimeoutMs : attente d'une base occupée par un autre processus (millisecondes), pour
// toutes les requêtes sauf les vidages regroupés (vidage.go : attente courte).
const busyTimeoutMs = "5000"

// ErrCheckpointBusy : le vidage du WAL n'a pas pu finir (lecteur ou écrivain en cours) ;
// le WAL garde encore des pages, à revider au prochain passage (spec §9.1).
var ErrCheckpointBusy = errors.New("vidage du WAL incomplet (base occupée)")

// Checkpoint replie le WAL dans la base et le tronque. Le PRAGMA ne rend pas d'erreur quand
// un lecteur l'empêche de finir : il le dit dans sa première colonne (busy), lue ici ;
// ErrCheckpointBusy alors.
func Checkpoint(db *sql.DB) error {
	var busy, logFrames, done int
	if err := db.QueryRow("PRAGMA wal_checkpoint(TRUNCATE)").Scan(&busy, &logFrames, &done); err != nil {
		return err
	}
	if busy != 0 {
		return ErrCheckpointBusy
	}
	return nil
}
