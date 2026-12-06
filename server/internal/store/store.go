// Package store ouvre la base SQLite des partages (métadonnées uniquement, jamais de contenu clair).
package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

// id : identifiant interne tiré par le serveur (share.NewID), jamais dérivé du lien ni montré
// dans un chemin. Les partages se trouvent par access_v (destinataire) ou manage_v
// (expéditeur), index uniques (spec §29.8, §32) : sans K_accès ni S_gestion, aucune
// requête ne désigne un partage, et une création ne peut heurter qu'un vérificateur dont
// l'auteur connaît le secret (aucun oracle d'existence).
// WITHOUT ROWID : pas de compteur d'insertion qui trahirait l'ordre de création (spec §9.1).
// Schéma v2 (spec §29.8) : max_opens, salt, kdf_*, proof_v et envelope (E, 60 octets)
// restent NULL jusqu'à finalize ; un partage « ready » les a tous (CHECK).
// Minimisation (spec §36 S5) : aucune échéance d'envoi, de blocage ni de
// purge en base (elles vivent en mémoire, share.Service) ; ttl_hours reste NULL après
// finalize (il donnerait l'heure de création à 15 min près) ; seule date : expires_at.
const tableDef = `(
  id TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('uploading','ready','draining')),
  bucket INTEGER NOT NULL, ttl_hours INTEGER, max_opens INTEGER,
  opens_left INTEGER NOT NULL, opens_issued INTEGER NOT NULL DEFAULT 0, done_mask INTEGER NOT NULL DEFAULT 0,
  failed_attempts INTEGER NOT NULL DEFAULT 0, segments_mask BLOB NOT NULL,
  salt BLOB, kdf_ops INTEGER, kdf_mem INTEGER,
  access_v BLOB NOT NULL, proof_v BLOB, manage_v BLOB NOT NULL, envelope BLOB,
  expires_at INTEGER,
  CHECK(state='uploading' OR (max_opens IS NOT NULL AND salt IS NOT NULL AND
    kdf_ops IS NOT NULL AND kdf_mem IS NOT NULL AND proof_v IS NOT NULL AND envelope IS NOT NULL AND length(envelope)=60))) WITHOUT ROWID`

const schema = `CREATE TABLE IF NOT EXISTS shares` + tableDef

// keptColumns : colonnes recopiées par la migration (toutes celles du schéma actuel).
const keptColumns = `id,state,bucket,ttl_hours,max_opens,opens_left,opens_issued,done_mask,failed_attempts,
  segments_mask,salt,kdf_ops,kdf_mem,access_v,proof_v,manage_v,envelope,expires_at`

// indexes : créés après le contrôle du format (une base v1 n'a pas les mêmes colonnes).
const indexes = `CREATE UNIQUE INDEX IF NOT EXISTS shares_access_v ON shares(access_v);
CREATE UNIQUE INDEX IF NOT EXISTS shares_manage_v ON shares(manage_v)`

// salonsSchema (schéma 2, spec §39.3.5) : seules colonnes du salon en base.
// Ni durée, ni sièges, ni nombre de messages, ni pseudonyme : tout ce qui décrit les
// personnes reste en mémoire. Comme shares : id interne jamais montré, salon trouvé par
// access_v ou manage_v (index uniques), WITHOUT ROWID (aucun ordre de création), seule date
// expires_at (arrondie au quart d'heure par l'appelant). salon_pieces : pièces jointes,
// effacées avec leur salon (ON DELETE CASCADE, foreign_keys(ON) dans le DSN).
// Bornes : pieces_bytes ≤ budget de 2 147 483 648 octets (hors vocaux, 1 Gio avant ; schéma 2
// jamais publié : changé sans migration), palier d'une pièce de 1 à 8 000. rotation_r : numéro de
// la dernière rotation de l'invitation (exclure, spec §39.13.1b ; 0 : aucune), en base pour qu'un
// ancien exclure rejoué après un redémarrage ne fasse pas revivre une invitation morte (colonne
// ajoutée au schéma 2 sans migration : jamais publié en production).
//
// max_members : 2 à 20 depuis le schéma 8 (20 places pour toutes les offres, D42-102 : migration
// 7 → 8, migrerPlaces) ; 2 à 10 aux schémas 2, 3 et 5 à 7 ; 2 à 50 au seul schéma 4 (comptes sur
// mesure du 25 novembre, retirés le 26 : migration 4 → 5).
//
// vocaux_bytes (schéma 10, décision du propriétaire du 6 décembre) : octets des vocaux du salon
// (réservés à la création, rendus à l'effacement), comptés avec pieces_bytes dans le budget de
// 2 Gio du salon (décision du propriétaire du 6 décembre, salon v3 §21) ; ensemble, ils forment
// aussi ce que le salon prend dans le budget de pièces et de vocaux du compte créateur
// (Gratuit 2 Gio, Plus 6 Gio, Pro 10 Gio, pour tous ses salons). Rien de neuf sur le disque :
// la somme des paliers des lignes salon_pieces, moins pieces_bytes, le donnait déjà.
const salonsDef = `(
  id TEXT PRIMARY KEY, access_v BLOB NOT NULL, manage_v BLOB NOT NULL, proof_v BLOB NOT NULL,
  salt BLOB NOT NULL, kdf_ops INTEGER NOT NULL, kdf_mem INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  max_members INTEGER NOT NULL CHECK(max_members BETWEEN 2 AND 20),
  members_can_destroy INTEGER NOT NULL CHECK(members_can_destroy IN (0,1)),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  pieces_bytes INTEGER NOT NULL DEFAULT 0 CHECK(pieces_bytes BETWEEN 0 AND 2147483648),
  vocaux_bytes INTEGER NOT NULL DEFAULT 0 CHECK(vocaux_bytes >= 0),
  rotation_r INTEGER NOT NULL DEFAULT 0 CHECK(rotation_r BETWEEN 0 AND 4294967295),
  compte BLOB ` + compteCheck + `,
  CHECK(length(access_v)=32 AND length(manage_v)=32 AND length(proof_v)=32 AND length(salt)=16)) WITHOUT ROWID`

// salonsColonnes : colonnes recopiées par les migrations 4 → 5 et 7 → 8 (toutes celles de salonsDef).
const salonsColonnes = `id,access_v,manage_v,proof_v,salt,kdf_ops,kdf_mem,expires_at,max_members,members_can_destroy,
  failed_attempts,pieces_bytes,vocaux_bytes,rotation_r,compte`

// salonsIndexUniques : index de la table salons recréés par les migrations 4 → 5 et 7 → 8.
const salonsIndexUniques = `CREATE UNIQUE INDEX IF NOT EXISTS salons_access_v ON salons(access_v);
CREATE UNIQUE INDEX IF NOT EXISTS salons_manage_v ON salons(manage_v)`

const salonsSchema = `CREATE TABLE IF NOT EXISTS salons` + salonsDef + `;
` + salonsIndexUniques + `;
CREATE TABLE IF NOT EXISTS salon_pieces(
  id TEXT PRIMARY KEY, salon_id TEXT NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
  bucket INTEGER NOT NULL CHECK(bucket BETWEEN 1 AND 8000), state TEXT NOT NULL CHECK(state IN ('uploading','ready')),
  segments_mask BLOB NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS salon_pieces_salon ON salon_pieces(salon_id)`

// compteCheck : salons.compte (schéma 3, conception du compte §8.2) : NULL (salon créé sans
// compte) ou h du compte créateur, 16 octets. C'est le seul lien compte ↔ salons ; il
// disparaît avec la ligne du salon. Aucun lien avec les partages.
const compteCheck = `CHECK(compte IS NULL OR (typeof(compte)='blob' AND length(compte)=16))`

// salonsIndexes : après la migration 2 → 3 (la colonne compte doit exister).
const salonsIndexes = `CREATE INDEX IF NOT EXISTS salons_compte ON salons(compte)`

// repriseSchema : salons persistants (conception du salon v3 §5.2 ; arrêt propre le 25 novembre,
// persistance continue le 26 : un plantage ou une coupure ne perd plus les salons ouverts). Une
// ligne par salon ouvert, écrite EN MARCHE par salon.Manager (à chaque entrée, départ,
// exclusion, retrait, renouvellement, ouverture des appels, et au plus une seconde après tout
// autre changement), relue au démarrage. salons_reprise : cle, clé du fichier de conversation
// enveloppée par la clé maîtresse des salons (SHH_SALONS_CLE_FILE, hors de la base et des
// sauvegardes) : nonce (12) ‖ AES-256-GCM (32 + 16) ; etat, tête de l'état du salon (sièges,
// jetons hachés, compteurs, pièces) chiffrée sous la clé de la conversation.
// salons_reprise_blocs : journal des annonces (genre 0) et index des trames (genre 1) par blocs
// de 256 entrées, chacun chiffré sous la clé de la conversation (seuls les blocs changés sont
// récrits). Aucune colonne en clair hormis l'identifiant interne (déjà dans salons) et le
// numéro de bloc ; effacées avec la ligne du salon (ON DELETE CASCADE, en chaîne).
const repriseSchema = `CREATE TABLE IF NOT EXISTS salons_reprise(
  salon_id TEXT PRIMARY KEY REFERENCES salons(id) ON DELETE CASCADE,
  cle BLOB NOT NULL CHECK(typeof(cle)='blob' AND length(cle)=60),
  etat BLOB NOT NULL CHECK(typeof(etat)='blob')) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS salons_reprise_blocs(
  salon_id TEXT NOT NULL REFERENCES salons_reprise(salon_id) ON DELETE CASCADE,
  genre INTEGER NOT NULL CHECK(genre IN (0,1)),
  n INTEGER NOT NULL CHECK(n BETWEEN 0 AND 1048575),
  donnees BLOB NOT NULL CHECK(typeof(donnees)='blob'),
  PRIMARY KEY(salon_id, genre, n)) WITHOUT ROWID`

// partagesRepriseSchema (schéma 6, D42-31 : « rien ne se perd après un redémarrage ») : ce qu'un
// partage en cours d'envoi ou ouvert ne doit pas perdre à un arrêt, propre ou brutal, écrit EN
// MARCHE par share.Service avant chaque réponse qui en dépend. Seulement ce que le serveur
// gardait déjà en mémoire ; ni contenu, ni clé, ni adresse, ni secret en clair.
//
// shares_envoi : un envoi en cours (state 'uploading'), effacé à la finalisation.
// echeance : échéance de l'envoi, arrondie au quart d'heure (comme expires_at) ; formule :
// formule payante (0, 1, 2) chiffrée sous une clé tirée de S_gestion (que seul l'expéditeur
// détient : HKDF-SHA-256 puis AES-256-GCM, share/reprise.go), 12 + 1 + 16 octets ; recus, haut :
// morceaux reçus et 1 + plus haut segment touché (bornes de l'aléa et de grow, D42-6) ;
// partiels : morceaux reçus des segments incomplets, 12 octets par segment (numéro sur 4,
// bits sur 8). Le masque des segments complets reste dans shares.segments_mask.
//
// shares_ouvertures : une ouverture émise d'un partage prêt. octroi : SHA-256 de l'octroi
// d'ouverture rendu au destinataire (jamais l'octroi), retours acceptés (au plus 20), octets
// lus (budget de lecture, plafond de sortie du partage), voix de signalement (0 ou 1).
// Effacées avec le partage (ON DELETE CASCADE).
const partagesRepriseSchema = `CREATE TABLE IF NOT EXISTS shares_envoi(
  share_id TEXT PRIMARY KEY REFERENCES shares(id) ON DELETE CASCADE,
  echeance INTEGER NOT NULL CHECK(echeance > 0 AND echeance % 900 = 0),
  formule BLOB NOT NULL CHECK(typeof(formule)='blob' AND length(formule)=29),
  recus INTEGER NOT NULL DEFAULT 0 CHECK(recus >= 0),
  haut INTEGER NOT NULL DEFAULT 0 CHECK(haut BETWEEN 0 AND 1048576),
  partiels BLOB NOT NULL DEFAULT x'' CHECK(typeof(partiels)='blob' AND length(partiels) % 12 = 0)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS shares_ouvertures(
  share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  n INTEGER NOT NULL CHECK(n BETWEEN 1 AND 64),
  octroi BLOB NOT NULL CHECK(typeof(octroi)='blob' AND length(octroi)=32),
  retours INTEGER NOT NULL DEFAULT 0 CHECK(retours >= 0),
  lus INTEGER NOT NULL DEFAULT 0 CHECK(lus >= 0),
  voix INTEGER NOT NULL DEFAULT 0 CHECK(voix IN (0,1)),
  PRIMARY KEY(share_id, n)) WITHOUT ROWID`

// ModerationsSchema : pierres tombales de la modération (D42-77, share/moderation.go) :
// empreinte du vérificateur d'un partage ou d'un salon détruit par l'administration, et jour
// de fin (minuit UTC, 30 à 31 jours après la destruction). Rien d'autre. Table neuve, créée
// vide ; un binaire plus ancien l'ignore (pas de changement de SchemaVersion : rien à migrer,
// aucune donnée qu'il perdrait ou lirait mal).
const ModerationsSchema = `CREATE TABLE IF NOT EXISTS moderations(
  empreinte BLOB PRIMARY KEY CHECK(typeof(empreinte)='blob' AND length(empreinte)=32),
  fin INTEGER NOT NULL CHECK(fin > 0 AND fin % 86400 = 0)) WITHOUT ROWID`

// FinsSchema : cause de la suppression d'un partage, lisible par son seul expéditeur (lien de
// gestion), décision du propriétaire du 6 décembre 2026 (campagne d'essais, n° 22 ;
// share/fins.go) : empreinte de V_gestion, code de la cause et instant de fin, l'échéance prévue
// du partage en secondes Unix (réponses finales du 6 décembre, n° 3 : effacée à cette heure-là ;
// avant, minuit UTC qui suivait). Rien d'autre : ni adresse, ni contenu, ni heure de la
// suppression. Schéma 9 : contrainte « fin % 86400 = 0 » retirée (migrerFins).
const FinsSchema = `CREATE TABLE IF NOT EXISTS fins_partages` + finsColonnes

const finsColonnes = `(
  empreinte BLOB PRIMARY KEY CHECK(typeof(empreinte)='blob' AND length(empreinte)=32),
  cause INTEGER NOT NULL CHECK(cause BETWEEN 1 AND 9),
  fin INTEGER NOT NULL CHECK(fin > 0)) WITHOUT ROWID`

// migrerFins : schéma 8 → 9, table fins_partages reconstruite sans la contrainte du jour
// (« fin % 86400 = 0 ») qui refuserait l'heure exacte de l'échéance. Les lignes gardées le sont
// telles quelles : leur minuit UTC est au plus 24 h après l'échéance, qu'on ne connaît plus ; le
// balayage les efface à ce minuit, comme promis avant. Sans effet sur une table déjà au schéma 9.
func migrerFins(db *sql.DB) error {
	var def string
	if err := db.QueryRow(`SELECT sql FROM sqlite_master WHERE type='table' AND name='fins_partages'`).Scan(&def); err != nil {
		return err
	}
	if !strings.Contains(def, "86400") {
		return nil
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, q := range []string{
		`CREATE TABLE fins_partages_9` + finsColonnes,
		`INSERT INTO fins_partages_9(empreinte, cause, fin) SELECT empreinte, cause, fin FROM fins_partages`,
		`DROP TABLE fins_partages`,
		`ALTER TABLE fins_partages_9 RENAME TO fins_partages`,
	} {
		if _, err := tx.Exec(q); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// Les PRAGMA passent par le DSN pour s'appliquer à chaque connexion. synchronous(FULL) :
// valeur par défaut, écrite pour qu'un changement du pilote ne l'abaisse pas en silence
// (NORMAL perdrait les dernières transactions à une coupure de courant).
// journal_size_limit(0) : le fichier -wal est ramené à zéro après CHAQUE point de contrôle, y
// compris les points de contrôle automatiques PASSIVE (tous les 1 000 blocs) ; sinon les blocs
// déjà repliés (dont les métadonnées d'un partage supprimé) restent écrits dans le fichier
// entre deux TRUNCATE du janitor.
const pragmas = "_pragma=journal_mode(WAL)&_pragma=synchronous(FULL)&_pragma=secure_delete(ON)" +
	"&_pragma=busy_timeout(" + busyTimeoutMs + ")&_pragma=foreign_keys(ON)&_pragma=temp_store(MEMORY)" +
	"&_pragma=journal_size_limit(0)"

// Pragmas : les mêmes réglages pour comptes.db (internal/compte), qui suit les règles de
// shares.db (conception du compte §8.2).
const Pragmas = pragmas

// busyTimeoutMs : attente d'une base occupée par un autre processus (millisecondes), pour
// toutes les requêtes sauf les vidages regroupés (vidage.go : attente courte).
const busyTimeoutMs = "5000"

// SchemaVersion : version du schéma, écrite dans PRAGMA user_version. Un binaire refuse une
// base d'une version plus récente (ErrNewerSchema) : un retour arrière ne réécrit jamais une
// base qu'il ne connaît pas. À incrémenter avec toute migration.
// 1 : partages ; 2 : tables salons et salon_pieces (tables neuves, aucune donnée migrée) ;
// 3 : colonne salons.compte et index salons_compte (ajout en place, salons gardés, compte NULL) ;
// 4 : salons.max_members de 2 à 50 (comptes sur mesure, 25 novembre) ; 5 : retour à 2 à 10
// (comptes sur mesure retirés le 26 novembre ; table salons reconstruite, salons et pièces
// gardés, places et échéance ramenées aux bornes d'un salon ordinaire : migrerPlaces), et table
// salons_reprise_blocs (persistance continue des salons, créée vide). Un binaire du schéma 4 ne
// rouvre plus la base (ErrNewerSchema) : pas de retour arrière sans effacer shares.db.
// 6 : tables shares_envoi et shares_ouvertures (envois et ouvertures repris après un
// redémarrage, D42-31 ; tables neuves, créées vides). Un binaire du schéma 5 ne rouvre plus la base.
// 7 : aucune table changée ; les lignes de salons_reprise passent à la tête de version 3 (pièces
// en envoi comprises, D42-32), qu'un binaire du schéma 6 ne saurait pas lire (il perdrait les
// salons ouverts) : il refuse donc la base, et le retour arrière de deploy.sh remet la copie des
// bases prise avant la mise à jour (deploy/bases.sh).
// 8 : salons.max_members de 2 à 20 (20 places pour toutes les offres, D42-102 ; table salons
// reconstruite, salons, places, échéances et pièces gardés tels quels : migrerPlaces) ; les
// lignes de salons_reprise passent à la tête de version 4 (attendus sur 32 bits), qu'un binaire
// du schéma 7 ne saurait pas lire : il refuse la base (même retour arrière que pour 7).
// 9 : fins_partages reconstruite sans la contrainte du jour (instant exact de l'échéance, réponses
// finales du 6 décembre, n° 3 ; causes gardées : migrerFins). Un binaire du schéma 8 la lirait
// sans erreur, mais la règle « une migration, une version » est suivie (même retour arrière).
// 10 : colonne salons.vocaux_bytes (ajout en place, 0 pour les salons existants ; budget de pièces
// et de vocaux par compte, décision du propriétaire du 6 décembre : migrerVocaux). Un binaire du
// schéma 9 ne décompterait pas les vocaux : il refuse la base (même retour arrière).
const SchemaVersion = 10

var (
	// ErrNewerSchema : message fixe, sans chemin.
	ErrNewerSchema = errors.New("base créée par une version plus récente de Shhgone : refus d'ouvrir " +
		"(retour arrière : réinstaller la version récente, ou effacer la base)")
	// ErrSalonsPerimes : table salons du schéma 2 d'avant la colonne rotation_r (base de
	// développement, jamais publiée) ; message fixe, sans chemin.
	ErrSalonsPerimes = errors.New("base de développement au schéma du salon périmé (sans rotation_r) : " +
		"l'effacer avant de démarrer (rien n'a été fait)")
	// ErrOldSchema : base d'une version antérieure (commandes d'administration du salon) ;
	// message fixe, sans chemin.
	ErrOldSchema = errors.New("base d'une version antérieure de Shhgone (sans les tables ou colonnes du salon) : " +
		"démarrer le serveur une fois pour la mettre à jour (rien n'a été fait)")
	// ErrCheckpointBusy : le vidage du WAL n'a pas pu finir (lecteur ou écrivain en cours) ;
	// le WAL garde encore des pages, à revider au prochain passage (spec §9.1).
	ErrCheckpointBusy = errors.New("vidage du WAL incomplet (base occupée)")
)

// checkVersion refuse une base d'une version plus récente et rend la version lue.
func checkVersion(db *sql.DB) (int, error) {
	var v int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&v); err != nil {
		return 0, fmt.Errorf("lecture de la version du schéma : %w", err)
	}
	if v > SchemaVersion {
		return v, ErrNewerSchema
	}
	return v, nil
}

func open(dsn string) (*sql.DB, error) {
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	return db, nil
}

// OpenExisting ouvre une base qui doit déjà exister et contenir la table shares, sans
// jamais rien créer (mode=rw) : pour les commandes d'administration.
// path : chemin absolu sans « ? », « # » ni « % » (vérifié par config).
func OpenExisting(path string) (*sql.DB, error) {
	db, err := open("file:" + path + "?mode=rw&" + pragmas)
	if err != nil {
		return nil, err
	}
	if _, err := checkVersion(db); err != nil {
		db.Close()
		return nil, err
	}
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM shares`).Scan(&n); err != nil {
		db.Close()
		return nil, fmt.Errorf("base %s illisible : %w", path, err)
	}
	return db, nil
}

// RequireCurrent : la base est au schéma courant (SchemaVersion), sinon ErrOldSchema. Pour les
// commandes d'administration du salon : OpenExisting accepte une base plus ancienne, que
// seul le serveur met à jour.
func RequireCurrent(db *sql.DB) error {
	v, err := checkVersion(db)
	if err != nil {
		return err
	}
	if v != SchemaVersion {
		return ErrOldSchema
	}
	return nil
}

// Open ouvre (ou crée) la base : WAL, effacement sûr, temporaires en mémoire, une seule connexion.
func Open(path string) (*sql.DB, error) {
	db, err := open("file:" + path + "?" + pragmas)
	if err != nil {
		return nil, err
	}
	// Version d'abord : une base plus récente n'est pas touchée (ni schéma, ni migration).
	version, err := checkVersion(db)
	if err != nil {
		db.Close()
		return nil, err
	}
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("création du schéma : %w", err)
	}
	// Base d'un serveur v1 (sans colonne envelope) : refus, sans rien toucher. Aucun partage
	// v1 n'existe en production ; un partage v1 serait illisible par le client v2.
	var has int
	if err := db.QueryRow(`SELECT count(*) FROM pragma_table_info('shares') WHERE name='envelope'`).Scan(&has); err != nil {
		db.Close()
		return nil, fmt.Errorf("lecture du schéma : %w", err)
	}
	if has == 0 {
		db.Close()
		return nil, fmt.Errorf("base au format v1 (sans colonne envelope) : à effacer avant de démarrer le serveur v2")
	}
	if err := migrate(db); err != nil {
		db.Close()
		return nil, fmt.Errorf("migration du schéma : %w", err)
	}
	if _, err := db.Exec(indexes); err != nil {
		db.Close()
		return nil, fmt.Errorf("création des index : %w", err)
	}
	if _, err := db.Exec(salonsSchema); err != nil {
		db.Close()
		return nil, fmt.Errorf("création des tables du salon : %w", err)
	}
	// CREATE TABLE IF NOT EXISTS ne touche pas une table salons plus ancienne : sans
	// rotation_r, exclure échouerait plus tard.
	var rot int
	if err := db.QueryRow(`SELECT count(*) FROM pragma_table_info('salons') WHERE name='rotation_r'`).Scan(&rot); err != nil {
		db.Close()
		return nil, fmt.Errorf("lecture du schéma du salon : %w", err)
	}
	if rot == 0 {
		db.Close()
		return nil, ErrSalonsPerimes
	}
	if err := migrateCompte(db); err != nil {
		db.Close()
		return nil, fmt.Errorf("migration du schéma (salons.compte) : %w", err)
	}
	// Avant migrerPlaces : sa reconstruction recopie toutes les colonnes de salonsDef.
	if err := migrerVocaux(db); err != nil {
		db.Close()
		return nil, fmt.Errorf("migration du schéma (salons.vocaux_bytes) : %w", err)
	}
	if err := migrerPlaces(db, time.Now().Unix()); err != nil {
		db.Close()
		return nil, fmt.Errorf("migration du schéma (salons.max_members) : %w", err)
	}
	if _, err := db.Exec(salonsIndexes); err != nil {
		db.Close()
		return nil, fmt.Errorf("création des index du salon : %w", err)
	}
	if _, err := db.Exec(repriseSchema); err != nil {
		db.Close()
		return nil, fmt.Errorf("création de la table de reprise des salons : %w", err)
	}
	if _, err := db.Exec(partagesRepriseSchema); err != nil {
		db.Close()
		return nil, fmt.Errorf("création des tables de reprise des partages : %w", err)
	}
	if _, err := db.Exec(ModerationsSchema); err != nil {
		db.Close()
		return nil, fmt.Errorf("création de la table de modération : %w", err)
	}
	if _, err := db.Exec(FinsSchema); err != nil {
		db.Close()
		return nil, fmt.Errorf("création de la table des fins de partage : %w", err)
	}
	if err := migrerFins(db); err != nil {
		db.Close()
		return nil, fmt.Errorf("migration du schéma (fins_partages) : %w", err)
	}
	if version < SchemaVersion {
		if _, err := db.Exec(fmt.Sprintf(`PRAGMA user_version=%d`, SchemaVersion)); err != nil {
			db.Close()
			return nil, fmt.Errorf("écriture de la version du schéma : %w", err)
		}
	}
	return db, nil
}

// migrateCompte : schéma 2 → 3, colonne salons.compte ajoutée en place (ALTER TABLE ADD
// COLUMN : lignes existantes à NULL, aucune copie). Déjà là : rien.
func migrateCompte(db *sql.DB) error {
	var has int
	if err := db.QueryRow(`SELECT count(*) FROM pragma_table_info('salons') WHERE name='compte'`).Scan(&has); err != nil {
		return err
	}
	if has != 0 {
		return nil
	}
	_, err := db.Exec(`ALTER TABLE salons ADD COLUMN compte BLOB ` + compteCheck)
	return err
}

// migrerVocaux : schéma 9 → 10, colonne salons.vocaux_bytes ajoutée en place (lignes
// existantes à 0, aucune copie). Les vocaux d'un salon repris au démarrage sont recomptés par le
// gestionnaire du salon (PurgerAuDemarrage). Déjà là : rien.
func migrerVocaux(db *sql.DB) error {
	var has int
	if err := db.QueryRow(`SELECT count(*) FROM pragma_table_info('salons') WHERE name='vocaux_bytes'`).Scan(&has); err != nil {
		return err
	}
	if has != 0 {
		return nil
	}
	_, err := db.Exec(`ALTER TABLE salons ADD COLUMN vocaux_bytes INTEGER NOT NULL DEFAULT 0 CHECK(vocaux_bytes >= 0)`)
	return err
}

// migrerPlaces : schémas 4 → 5 et 7 → 8 (CHECK de salons.max_members). Schéma 7 (ou 5, 6) : 2 à
// 10 ; la table est reconstruite au CHECK 2 à 20 (D42-102) par la même procédure, sans rien
// changer aux lignes (places, échéances, comptes, pièces et lignes de reprise gardés).
//
// Schéma 4 → 5 : les comptes sur mesure (schéma 4) permettaient 50 places et
// 30 jours ; ils sont retirés, et le CHECK de salons.max_members revient à celui de salonsDef
// (2..10 au schéma 5, 2..20 depuis le schéma 8 : une base du schéma 4 passe directement). SQLite ne
// change pas un CHECK en place : la table est reconstruite (procédure de la documentation de
// SQLite, « ALTER TABLE », 12 étapes), dans une transaction, sur une connexion tenue, avec les
// clés étrangères coupées le temps de la copie (sinon le DROP de l'ancienne table effacerait
// pièces et lignes de reprise par ON DELETE CASCADE) puis vérifiées (foreign_key_check) avant
// la validation. Table déjà au CHECK 2 à 20 : rien.
//
// Stratégie pour un salon d'un compte sur mesure encore vivant (préproduction seulement) : il
// est GARDÉ, lien et mot de passe valables, ramené aux bornes d'un salon ordinaire : 10 places
// au plus (max_members = min(max_members, 10)) et une échéance d'au plus 24 h à partir de la
// migration (au quart d'heure supérieur, comme toute échéance). Ni salon détruit sans prévenir,
// ni démarrage refusé, ni exception laissée en base (un salon de 30 jours ouvrirait encore les
// appels pour 30 jours par un seul jeton). S'il avait plus de 10 personnes, son état rangé ne
// se reprend pas s'il occupait un siège au-delà de 19 : les membres
// rentrent par « rejoindre », 10 au plus.
func migrerPlaces(db *sql.DB, now int64) error {
	var def string
	if err := db.QueryRow(`SELECT sql FROM sqlite_master WHERE type='table' AND name='salons'`).Scan(&def); err != nil {
		return err
	}
	var selection string
	switch {
	case strings.Contains(def, "max_members BETWEEN 2 AND 50"):
		selection = strings.NewReplacer("expires_at", fmt.Sprintf("min(expires_at,%d)", (now+24*3600+899)/900*900),
			"max_members", "min(max_members,10)").Replace(salonsColonnes)
	case strings.Contains(def, "max_members BETWEEN 2 AND 10"):
		selection = salonsColonnes
	default:
		return nil
	}
	if err := reconstruireSalons(db, selection); err != nil {
		return err
	}
	// Pages de l'ancienne table : effacées par secure_delete ; le WAL est vidé (après avoir
	// rendu la connexion tenue : une seule connexion ouverte au plus).
	return Checkpoint(db)
}

// reconstruireSalons : la reconstruction elle-même, sur une connexion tenue puis rendue ;
// selection : expressions recopiées, dans l'ordre de salonsColonnes.
func reconstruireSalons(db *sql.DB, selection string) error {
	ctx := context.Background()
	c, err := db.Conn(ctx)
	if err != nil {
		return err
	}
	defer c.Close()
	if _, err := c.ExecContext(ctx, `PRAGMA foreign_keys=OFF`); err != nil {
		return err
	}
	defer c.ExecContext(ctx, `PRAGMA foreign_keys=ON`)
	tx, err := c.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, stmt := range []string{
		`DROP TABLE IF EXISTS salons_m5`,
		`CREATE TABLE salons_m5` + salonsDef,
		`INSERT INTO salons_m5(` + salonsColonnes + `) SELECT ` + selection + ` FROM salons`,
		`DROP TABLE salons`, // ses index avec elle ; salon_pieces et salons_reprise gardent leur référence à « salons »
		`ALTER TABLE salons_m5 RENAME TO salons`,
		salonsIndexUniques,
		salonsIndexes,
	} {
		if _, err := tx.ExecContext(ctx, stmt); err != nil {
			return err
		}
	}
	rows, err := tx.QueryContext(ctx, `PRAGMA foreign_key_check`)
	if err != nil {
		return err
	}
	casse := rows.Next()
	rows.Close()
	if casse {
		return errors.New("pièce sans salon après la reconstruction de la table salons")
	}
	return tx.Commit()
}

// migrate retire les colonnes de dates de l'ancien schéma v2 : copie dans une
// nouvelle table WITHOUT ROWID sans elles (ttl_hours mis à NULL hors envoi), remplacement
// de l'ancienne, puis VACUUM et vidage du WAL. secure_delete (DSN) efface les pages
// libérées : aucun octet des colonnes retirées ne reste dans le fichier. Sans ces colonnes,
// rien à faire.
func migrate(db *sql.DB) error {
	var old int
	q := `SELECT count(*) FROM pragma_table_info('shares') WHERE name IN ('upload_deadline','purge_at','progress_at')`
	if err := db.QueryRow(q).Scan(&old); err != nil {
		return err
	}
	if old == 0 {
		return nil
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, stmt := range []string{
		`DROP TABLE IF EXISTS shares_m2`,
		`CREATE TABLE shares_m2` + tableDef,
		`INSERT INTO shares_m2(` + keptColumns + `) SELECT ` + keptColumns + ` FROM shares`,
		`UPDATE shares_m2 SET ttl_hours=NULL WHERE state<>'uploading'`,
		`DROP TABLE shares`, // ses index avec elle
		`ALTER TABLE shares_m2 RENAME TO shares`,
	} {
		if _, err := tx.Exec(stmt); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if _, err := db.Exec(`VACUUM`); err != nil {
		return err
	}
	return Checkpoint(db)
}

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
