package boites

import (
	"database/sql"
	"errors"
	"fmt"
	"os"

	"github.com/skoow/shhdrop/server/internal/store"
)

// Schéma de messagerie.db, version 3 (plan de l'étape 2 de la messagerie, décisions 11 à 14).
// Mêmes PRAGMA que shares.db (secure_delete compris), 0600, jamais sauvegardée
// (deploy/sauvegarder.sh) : la rétention de 7 jours vaut aussi pour les copies. Jours depuis
// 1970 UTC ; aucune heure (sauf la fin d'un fichier, fichiers.go), aucun compte, aucune IP, aucun jeton.
// boites : boite (16, SHA-256(« …/id » ‖ v)[:16]) ; v (SHA-256(« …/verif » ‖ ecriture)) ; jour de
// création ; jour du dernier dépôt ou abonnement ; dernier rang donné (0 : jamais utilisée) ; trou
// (plus grand rang effacé par l'âge) ; point de reprise scellé (65 536) et son époque (u64, 0 : aucun) ;
// fermee (version 2 ; 1 : conversation finie, définitif : plus aucun dépôt, ni trame ni point gardés ;
// ni qui l'a fermée ni quand).
// lecteurs : empreinte l (SHA-256(« …/lecteur » ‖ jeton)) et curseur (dernier rang acquitté).
// trames : telles que reçues, avec le jour du dépôt ; id (identifiant du dépôt) sur la dernière
// trame d'un dépôt seulement, NULL sur les autres.
// fichiers, attendus (version 3) : fichiers.go.
// trames de taille variable (version 4) : paliers de trame4.go.
// morceaux_point (version 4) : point d'un grand groupe, morceaux 1 et suivants de l'époque gardée, et
// tous ceux d'une époque plus haute pas encore entière.
const schema = schemaBoites + schemaFichiers + `
PRAGMA user_version=4;`

const schemaBoites = `
CREATE TABLE IF NOT EXISTS boites(
  boite BLOB PRIMARY KEY CHECK(typeof(boite)='blob' AND length(boite)=16),
  v BLOB NOT NULL CHECK(typeof(v)='blob' AND length(v)=32),
  cree INTEGER NOT NULL CHECK(typeof(cree)='integer' AND cree >= 0),
  dernier INTEGER NOT NULL CHECK(typeof(dernier)='integer' AND dernier >= 0),
  rang INTEGER NOT NULL CHECK(typeof(rang)='integer' AND rang >= 0),
  trou INTEGER NOT NULL CHECK(typeof(trou)='integer' AND trou >= 0),
  epoque INTEGER NOT NULL CHECK(typeof(epoque)='integer'),
  point BLOB CHECK(point IS NULL OR (typeof(point)='blob' AND length(point)=65536)),
  fermee INTEGER NOT NULL DEFAULT 0 CHECK(fermee IN (0, 1))) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS lecteurs(
  boite BLOB NOT NULL REFERENCES boites(boite) ON DELETE CASCADE,
  l BLOB NOT NULL CHECK(typeof(l)='blob' AND length(l)=32),
  curseur INTEGER NOT NULL CHECK(typeof(curseur)='integer' AND curseur >= 0),
  PRIMARY KEY(boite, l)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS trames(
  boite BLOB NOT NULL REFERENCES boites(boite) ON DELETE CASCADE,
  rang INTEGER NOT NULL CHECK(typeof(rang)='integer' AND rang >= 1),
  jour INTEGER NOT NULL CHECK(typeof(jour)='integer' AND jour >= 0),
  id BLOB CHECK(id IS NULL OR (typeof(id)='blob' AND length(id)=16)),
  trame BLOB NOT NULL CHECK(typeof(trame)='blob' AND length(trame) IN (512, 1024, 2048, 4140)),
  PRIMARY KEY(boite, rang)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS morceaux_point(
  boite BLOB NOT NULL REFERENCES boites(boite) ON DELETE CASCADE,
  epoque INTEGER NOT NULL CHECK(typeof(epoque)='integer'),
  i INTEGER NOT NULL CHECK(typeof(i)='integer' AND i >= 0),
  point BLOB NOT NULL CHECK(typeof(point)='blob' AND length(point)=65536),
  PRIMARY KEY(boite, epoque, i)) WITHOUT ROWID;
CREATE UNIQUE INDEX IF NOT EXISTS trames_id ON trames(boite, id);
CREATE INDEX IF NOT EXISTS trames_jour ON trames(jour);`

// VersionBase : version du schéma de messagerie.db.
const VersionBase = 4

// versLa2 : colonne fermee ajoutée à une base de version 1, les lignes gardées (0 : ouverte).
const versLa2 = `ALTER TABLE boites ADD COLUMN fermee INTEGER NOT NULL DEFAULT 0 CHECK(fermee IN (0, 1))`

// ErrBasePlusRecente : messagerie.db écrite par une version plus récente ; message fixe.
var ErrBasePlusRecente = errors.New("messagerie.db créée par une version plus récente de Shhgone : refus d'ouvrir")

// OuvrirBase ouvre (ou crée) messagerie.db comme comptes.db : fichier créé en 0600 avant
// SQLite, droits resserrés (base, -wal, -shm), mêmes PRAGMA que shares.db, une seule connexion.
// chemin : absolu, sans « ? », « # » ni « % » (SHH_DATA_DIR).
func OuvrirBase(chemin string) (*sql.DB, error) {
	f, err := os.OpenFile(chemin, os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return nil, err
	}
	f.Close()
	db, err := sql.Open("sqlite", "file:"+chemin+"?"+store.Pragmas)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	var v int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&v); err != nil {
		db.Close()
		return nil, fmt.Errorf("lecture de la version de messagerie.db : %w", err)
	}
	if v > VersionBase {
		db.Close()
		return nil, ErrBasePlusRecente
	}
	if v > 0 && v < VersionBase {
		if err := migrer(db, v); err != nil {
			db.Close()
			return nil, fmt.Errorf("migration de messagerie.db : %w", err)
		}
	}
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("création du schéma de messagerie.db : %w", err)
	}
	for _, f := range []string{chemin, chemin + "-wal", chemin + "-shm"} {
		if err := os.Chmod(f, 0o600); err != nil && !errors.Is(err, os.ErrNotExist) {
			db.Close()
			return nil, err
		}
	}
	return db, nil
}

// versLa4 : table des trames refaite avec sa nouvelle contrainte de taille, les lignes gardées ; les
// tables nouvelles des versions 3 et 4 viennent du schéma.
const versLa4 = `
DROP INDEX trames_id;
DROP INDEX trames_jour;
ALTER TABLE trames RENAME TO trames_v3;` + schema + `
INSERT INTO trames SELECT boite, rang, jour, id, trame FROM trames_v3;
DROP TABLE trames_v3;`

// migrer : de la version v à VersionBase, tout ou rien (la version est posée dans la même
// transaction).
func migrer(db *sql.DB, v int) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if v == 1 {
		if _, err := tx.Exec(versLa2); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(versLa4); err != nil {
		return err
	}
	return tx.Commit()
}
