package compte

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

// Schéma de comptes.db, version 3 (conception du compte par passkey §6.3 ; règles de la
// conception du compte §8.2 : mêmes PRAGMA que shares.db, WITHOUT ROWID, 0600). Seulement des
// BLOB et des INTEGER ; longueurs exactes ; dates au jour (minuit UTC, multiple de 86 400) ou
// au mois (premier du mois, minuit UTC), jamais d'heure. Cette base survit aux redémarrages et
// est sauvegardée (§21.13), contrairement à shares.db.
//
// comptes : h (16, tiré par le serveur, user.id de WebAuthn) ; p_empreinte (empreinte à clé du
// pseudo) ; pseudo_jour (jour du dernier changement de pseudo, 0 tant qu'il n'a jamais changé) ;
// v_r (SHA-256 de A_r, index unique : la clé de récupération seule retrouve le compte) ; env_r
// (K_compte enveloppée par la clé de récupération, 60) ; coffres de profil et privé au palier
// exact (4, 16, 64 ou 256 Kio + 45 octets) avec leur gen ; ancienneté. Aucune adresse, aucun
// mot de passe, aucun TOTP, aucun séquestre.
// passkeys : cred_id (1 à 1 023) ; h ; clé publique COSE (≤ 1 024) ; algorithme (−7, −8,
// −257) ; be (passkey synchronisable) ; etiquette (libellé chiffré par l'appareil, 64, ou
// rien) ; mois d'ajout. Jamais d'AAGUID, de transports, d'attestation, de compteur, de BS ni de
// date d'usage.
// enveloppes : K_compte enveloppée par une sortie PRF de la passkey cred_id (60), au plus 4 par
// passkey (n de 0 à 3) : une même passkey peut rendre des sorties différentes selon le chemin
// (local, QR) ou la version (iCloud, 1Password) ; chaque sortie observée a son enveloppe
// (« enveloppes multiples »). Ni date, ni ordre d'usage ; effacées
// avec la passkey, jamais une à une.
// sessions : t_v (SHA-256 du jeton) ; sid (identifiant montré) ; h (effacées avec le compte) ;
// etiquette (nom d'appareil chiffré par le client, 64) ; mois d'ajout ; jour d'échéance ;
// par_recup (session ouverte par la clé de récupération).
// bannis (bannissement définitif, D42-60 ; le compte banni est effacé, la ligne lui survit) : id
// (8, montré au fondateur) ; p_empreinte (empreinte à clé du pseudo du compte au moment du
// bannissement : ce pseudo reste indisponible) ; jour du bannissement ; motif (catégorie 1 à 10,
// §21.10.1) ; salons fermés. Ni h, ni identité ; aucune échéance : levé seulement à la main.
// bannis_passkeys : SHA-256 de l'identifiant de chaque passkey du compte banni (cred_e, 32),
// refusée ensuite à l'inscription et à l'ajout ; effacées avec le bannissement.
var schemaComptes = `
CREATE TABLE IF NOT EXISTS comptes(
  h BLOB PRIMARY KEY CHECK(` + blobN("h", 16) + `),
  p_empreinte BLOB NOT NULL CHECK(` + blobN("p_empreinte", 32) + `),
  pseudo_jour INTEGER NOT NULL CHECK(` + jourCheck("pseudo_jour") + `),
  v_r BLOB NOT NULL CHECK(` + blobN("v_r", 32) + `),
  env_r BLOB NOT NULL CHECK(` + blobN("env_r", 60) + `),
  blob_profil BLOB NOT NULL CHECK(` + coffreCheck("blob_profil") + `),
  gen_profil INTEGER NOT NULL CHECK(gen_profil >= 0),
  blob_prive BLOB NOT NULL CHECK(` + coffreCheck("blob_prive") + `),
  gen_prive INTEGER NOT NULL CHECK(gen_prive >= 0),
  cree_jour INTEGER NOT NULL CHECK(` + jourCheck("cree_jour") + `),
  compte_des INTEGER NOT NULL CHECK(` + jourCheck("compte_des") + `),
  vu_mois INTEGER NOT NULL CHECK(` + moisCheck("vu_mois") + `)) WITHOUT ROWID;
CREATE UNIQUE INDEX IF NOT EXISTS comptes_p_empreinte ON comptes(p_empreinte);
CREATE UNIQUE INDEX IF NOT EXISTS comptes_v_r ON comptes(v_r);
CREATE TABLE IF NOT EXISTS passkeys(
  cred_id BLOB PRIMARY KEY CHECK(typeof(cred_id)='blob' AND length(cred_id) BETWEEN 1 AND 1023),
  h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE,
  cle_pub BLOB NOT NULL CHECK(typeof(cle_pub)='blob' AND length(cle_pub) BETWEEN 1 AND 1024),
  alg INTEGER NOT NULL CHECK(alg IN (-7,-8,-257)),
  be INTEGER NOT NULL CHECK(be IN (0,1)),
  etiquette BLOB CHECK(etiquette IS NULL OR (` + blobN("etiquette", 64) + `)),
  ajoutee_mois INTEGER NOT NULL CHECK(` + moisCheck("ajoutee_mois") + `),
  sign_count INTEGER NOT NULL DEFAULT 0 CHECK(` + signCountCheck + `)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS passkeys_h ON passkeys(h);
CREATE TABLE IF NOT EXISTS enveloppes(
  cred_id BLOB NOT NULL REFERENCES passkeys(cred_id) ON DELETE CASCADE,
  n INTEGER NOT NULL CHECK(typeof(n)='integer' AND n BETWEEN 0 AND 3),
  env BLOB NOT NULL CHECK(` + blobN("env", 60) + `),
  PRIMARY KEY(cred_id, n)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sessions(
  t_v BLOB PRIMARY KEY CHECK(` + blobN("t_v", 32) + `),
  sid BLOB NOT NULL CHECK(` + blobN("sid", 16) + `),
  h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE,
  etiquette BLOB CHECK(etiquette IS NULL OR (` + blobN("etiquette", 64) + `)),
  cree_mois INTEGER NOT NULL CHECK(` + moisCheck("cree_mois") + `),
  expire_jour INTEGER NOT NULL CHECK(` + jourCheck("expire_jour") + `),
  persistante INTEGER NOT NULL CHECK(persistante IN (0,1)),
  par_recup INTEGER NOT NULL CHECK(par_recup IN (0,1)),
  cred BLOB CHECK(` + credSessionCheck + `)) WITHOUT ROWID;
CREATE UNIQUE INDEX IF NOT EXISTS sessions_sid ON sessions(sid);
CREATE INDEX IF NOT EXISTS sessions_h ON sessions(h);
` + ddlBannis("bannis") + `;
CREATE INDEX IF NOT EXISTS bannis_p_empreinte ON bannis(p_empreinte);
` + ddlBannisPasskeys + `;
CREATE INDEX IF NOT EXISTS bannis_passkeys_id ON bannis_passkeys(id)`

// ddlBannisPasskeys : empreintes des passkeys des comptes bannis (schéma 8).
var ddlBannisPasskeys = `CREATE TABLE IF NOT EXISTS bannis_passkeys(
  cred_e BLOB PRIMARY KEY CHECK(` + blobN("cred_e", 32) + `),
  id BLOB NOT NULL REFERENCES bannis(id) ON DELETE CASCADE) WITHOUT ROWID`

// ddlBannis : table des bannissements définitifs (schéma 8), sous le nom donné (la migration
// 7 → 8 la crée à côté de l'ancienne avant de la renommer).
func ddlBannis(nom string) string {
	return `CREATE TABLE IF NOT EXISTS ` + nom + `(
  id BLOB PRIMARY KEY CHECK(` + blobN("id", 8) + `),
  p_empreinte BLOB NOT NULL CHECK(` + blobN("p_empreinte", 32) + `),
  debut_jour INTEGER NOT NULL CHECK(` + jourCheck("debut_jour") + `),
  motif INTEGER NOT NULL CHECK(motif BETWEEN 1 AND 10),
  salons_fermes INTEGER NOT NULL CHECK(salons_fermes >= 0)) WITHOUT ROWID`
}

func blobN(col string, n int) string {
	return fmt.Sprintf("typeof(%s)='blob' AND length(%s)=%d", col, col, n)
}

func jourCheck(col string) string {
	return fmt.Sprintf("typeof(%s)='integer' AND %s >= 0 AND %s %% 86400 = 0", col, col, col)
}

// moisCheck : premier du mois, minuit UTC (fonctions de date sans « now » : déterministes).
func moisCheck(col string) string {
	return fmt.Sprintf("typeof(%s)='integer' AND %s >= 0 AND strftime('%%d %%H:%%M:%%S', %s, 'unixepoch') = '01 00:00:00'",
		col, col, col)
}

// coffreCheck : « SHH-ACCT1 » ou « SHH-PROF1 » (9) ‖ gen (8) ‖ nonce (12) ‖ chiffré du clair
// bourré au palier ‖ étiquette (16) : palier + 45 octets (engine/vectors/compte-v3.json).
func coffreCheck(col string) string {
	return fmt.Sprintf("typeof(%s)='blob' AND length(%s) IN (%d,%d,%d,%d)", col, col,
		4096+45, 16384+45, 65536+45, 262144+45)
}

// VersionBase : version du schéma de comptes.db (PRAGMA user_version). 3 : compte par
// passkey ; 4 : colonne passkeys.sign_count (ajout en place, 0 pour les passkeys déjà
// enregistrées) ; 5 : table sur_mesure (comptes sur mesure, 25 novembre) ; 6 : table sur_mesure
// retirée (décision du propriétaire du 26 novembre ; une base de version 4 passe directement à
// 6). Les versions 1 et 2 (compte par e-mail) ne sont jamais migrées : le service n'a jamais été
// ouvert (conception du compte par passkey §15).
// 7 : colonne sessions.cred (passkey qui a ouvert ou confirmé la session ; NULL pour les sessions
// d'avant et celles ouvertes par la clé de récupération), 30 novembre.
// 8 : bannissement définitif (D42-60, 2 décembre) : bannis sans h, sans échéance ni suspension,
// avec l'empreinte du pseudo ; table bannis_passkeys ; le compte banni est effacé (migrerBannis).
const VersionBase = 8

// credSessionCheck : identifiant de la passkey liée à une session (WebAuthn : 1 à 1023 octets).
const credSessionCheck = `cred IS NULL OR (typeof(cred)='blob' AND length(cred) BETWEEN 1 AND 1023)`

// signCountCheck : compteur de signatures WebAuthn (entier de 32 bits non signé).
const signCountCheck = `typeof(sign_count)='integer' AND sign_count BETWEEN 0 AND 4294967295`

// ErrBasePlusRecente : comptes.db écrite par une version plus récente ; message fixe, sans chemin.
var ErrBasePlusRecente = errors.New("comptes.db créée par une version plus récente de Shhgone : refus d'ouvrir " +
	"(retour arrière : réinstaller la version récente ; ne jamais effacer cette base, elle garde les comptes)")

// ErrBaseEmail : comptes.db de schéma 1 ou 2 (compte par e-mail) qui contient des comptes ;
// jamais effacée en silence (conception du compte par passkey §15). Message fixe, sans chemin.
var ErrBaseEmail = errors.New("comptes.db contient des comptes par e-mail (schéma 1 ou 2, retiré le 22 novembre) : " +
	"refus d'ouvrir ; la sauvegarder, puis la retirer à la main si ces comptes ne servent plus")

// OuvrirBase ouvre (ou crée) comptes.db : fichier créé en 0600 avant SQLite, droits resserrés
// (base, -wal, -shm), mêmes PRAGMA que shares.db, une seule connexion, schéma exact. Une base
// d'une version plus récente n'est pas touchée ; une base de schéma 1 ou 2 sans compte est
// recréée, avec des comptes refusée (ErrBaseEmail). chemin : absolu, sans « ? », « # » ni « % »
// (SHH_DATA_DIR, vérifié par config).
func OuvrirBase(chemin string) (*sql.DB, error) {
	f, err := os.OpenFile(chemin, os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return nil, err
	}
	f.Close()
	if err := serrer(chemin); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", "file:"+chemin+"?"+store.Pragmas)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	var v int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&v); err != nil {
		db.Close()
		return nil, fmt.Errorf("lecture de la version de comptes.db : %w", err)
	}
	if v > VersionBase {
		db.Close()
		return nil, ErrBasePlusRecente
	}
	if v == 1 || v == 2 {
		if err := retirerSchemaEmail(db); err != nil {
			db.Close()
			if errors.Is(err, ErrBaseEmail) {
				return nil, err
			}
			return nil, fmt.Errorf("retrait du schéma 2 de comptes.db : %w", err)
		}
	}
	if v == 3 && !colonne(db, "passkeys", "sign_count") {
		// Version 3 → 4 : compteur de signatures, 0 pour les passkeys existantes (rien n'était
		// gardé : le premier compteur reçu le pose, sans refus).
		if _, err := db.Exec(`ALTER TABLE passkeys ADD COLUMN sign_count INTEGER NOT NULL DEFAULT 0 CHECK(` +
			signCountCheck + `)`); err != nil {
			db.Close()
			return nil, fmt.Errorf("migration 3 → 4 de comptes.db : %w", err)
		}
	}
	if v >= 3 && v <= 6 && colonne(db, "sessions", "sid") && !colonne(db, "sessions", "cred") {
		// Version 6 → 7 : passkey liée à la session, gardée (NULL pour les sessions existantes).
		if _, err := db.Exec(`ALTER TABLE sessions ADD COLUMN cred BLOB CHECK(` + credSessionCheck + `)`); err != nil {
			db.Close()
			return nil, fmt.Errorf("migration 6 → 7 de comptes.db : %w", err)
		}
	}
	if v == 5 {
		// Version 5 → 6 : comptes sur mesure retirés (limites et noms donnés par l'exploitant).
		if err := retirerSurMesure(db); err != nil {
			db.Close()
			return nil, fmt.Errorf("migration 5 → 6 de comptes.db : %w", err)
		}
	}
	if colonne(db, "bannis", "jusqu_jour") {
		// Version 7 (ou avant) → 8 : bannissements définitifs.
		if err := migrerBannis(db, time.Now()); err != nil {
			db.Close()
			return nil, fmt.Errorf("migration 7 → 8 de comptes.db (bannissements) : %w", err)
		}
	}
	if _, err := db.Exec(schemaComptes); err != nil {
		db.Close()
		return nil, fmt.Errorf("création du schéma de comptes.db : %w", err)
	}
	if _, err := db.Exec(fmt.Sprintf(`PRAGMA user_version=%d`, VersionBase)); err != nil {
		db.Close()
		return nil, err
	}
	if err := serrer(chemin); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

// retirerSchemaEmail : base de schéma 1 ou 2. Un compte au moins : ErrBaseEmail, rien n'est
// touché. Aucun compte : les tables de l'ancien schéma (et leurs index) sont effacées dans une
// transaction (pages écrasées : secure_delete) ; sessions et bannissements d'une base sans
// compte ne désignent plus personne qui puisse se connecter.
func retirerSchemaEmail(db *sql.DB) error {
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE type='table' AND name='comptes'`).Scan(&n); err != nil {
		return err
	}
	if n == 1 {
		if err := db.QueryRow(`SELECT count(*) FROM comptes`).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return ErrBaseEmail
		}
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	for _, t := range []string{"sessions", "bannis", "comptes"} {
		if _, err := tx.Exec(`DROP TABLE IF EXISTS ` + t); err != nil {
			tx.Rollback()
			return err
		}
	}
	return tx.Commit()
}

// retirerSurMesure : table sur_mesure (version 5) réécrite de zéros puis supprimée, dans une
// transaction (secure_delete écrase aussi les pages libérées), puis WAL vidé : les noms donnés
// par l'exploitant ne restent ni dans la base ni dans le WAL. Table absente : rien à faire.
func retirerSurMesure(db *sql.DB) error {
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE type='table' AND name='sur_mesure'`).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		return nil
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, q := range []string{`UPDATE sur_mesure SET nom=zeroblob(length(nom))`, `DELETE FROM sur_mesure`,
		`DROP TABLE sur_mesure`} {
		if _, err := tx.Exec(q); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	return store.Checkpoint(db)
}

// migrerBannis (version 7 → 8, D42-60), dans une transaction : les bannissements échus
// (échéance passée, que la passe quotidienne aurait effacés) et suspendus (mis hors d'effet par
// le fondateur) sont effacés : les rendre définitifs imposerait une sanction déjà finie ou
// écartée. Les autres (actifs, non échus) deviennent définitifs, avec l'empreinte du pseudo et
// celles des passkeys de leur compte, et ce compte est effacé (passkeys, enveloppes, sessions
// par cascade), comme le fait désormais Bannir. Leurs salons avaient été fermés au bannissement
// et toute création leur était refusée depuis ; un salon créé avant reste impossible à créer de
// nouveau (compte inconnu) et finit à son échéance.
func migrerBannis(db *sql.DB, now time.Time) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`DELETE FROM bannis WHERE jusqu_jour<=? OR actif=0`, jourDe(now)); err != nil {
		return err
	}
	// Empreintes des passkeys lues avant l'effacement des comptes.
	type paire struct {
		id []byte
		e  [32]byte
	}
	rows, err := tx.Query(`SELECT b.id, p.cred_id FROM bannis b JOIN passkeys p ON p.h = b.h`)
	if err != nil {
		return err
	}
	var ps []paire
	for rows.Next() {
		var id, cred []byte
		if err := rows.Scan(&id, &cred); err != nil {
			rows.Close()
			return err
		}
		ps = append(ps, paire{id, empreinteCred(cred)})
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, q := range []string{
		ddlBannis("bannis_v8"),
		`INSERT INTO bannis_v8(id, p_empreinte, debut_jour, motif, salons_fermes)
			SELECT b.id, c.p_empreinte, b.debut_jour, b.motif, b.salons_fermes FROM bannis b JOIN comptes c ON c.h = b.h`,
		`CREATE TEMP TABLE bannis_h8 AS SELECT h FROM bannis`,
		`DELETE FROM comptes WHERE h IN (SELECT h FROM temp.bannis_h8)`,
		`DROP TABLE temp.bannis_h8`,
		`DROP TABLE bannis`,
		`ALTER TABLE bannis_v8 RENAME TO bannis`,
		ddlBannisPasskeys,
	} {
		if _, err := tx.Exec(q); err != nil {
			return err
		}
	}
	for _, p := range ps {
		if _, err := tx.Exec(`INSERT OR IGNORE INTO bannis_passkeys(cred_e, id) VALUES(?,?)`, p.e[:], p.id); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	return store.Checkpoint(db)
}

// serrer : base et annexes en 0600 (SQLite crée -wal et -shm avec les droits de la base).
func serrer(chemin string) error {
	for _, f := range []string{chemin, chemin + "-wal", chemin + "-shm"} {
		if err := os.Chmod(f, 0o600); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return nil
}

// colonne : la table a cette colonne (migration rejouée sans erreur).
func colonne(db *sql.DB, table, nom string) bool {
	var n int
	return db.QueryRow(`SELECT count(*) FROM pragma_table_info(?) WHERE name=?`, table, nom).Scan(&n) == nil && n == 1
}
