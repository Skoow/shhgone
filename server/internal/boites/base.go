package boites

import (
	"database/sql"
	"errors"
	"fmt"

	"github.com/skoow/shhdrop/server/internal/store"
)

// Schéma de messagerie.db. PRAGMA de store.Pragmas (secure_delete compris), 0600, jamais sauvegardée
// (deploy/sauvegarder.sh) : la rétention de 7 jours vaut aussi pour les copies. Jours depuis 1970 UTC ; aucune heure
// (sauf la fin d'un fichier, fichiers.go), aucun compte, aucune IP, aucun jeton. boites : boite (16, SHA-256(« …/id » ‖
// v)[:16]) ; v (SHA-256(« …/verif » ‖ ecriture)) ; jour de création ; jour du dernier dépôt ou abonnement, à
// JoursOuverture jours près ; dernier rang donné (0 : jamais utilisée) ; trou (plus grand rang effacé par l'âge) ;
// époque du point de reprise gardé (u64, 0 : aucun) ; inacheve : jour du premier morceau d'un point pas encore entier
// (0 : aucun ; Purger) ; fermee (1 : conversation finie, définitif : plus aucun dépôt, ni trame ni point gardés ; ni
// qui l'a fermée ni quand) ; groupe (0 : à deux ; sinon époque de la dernière liste des membres, plus un). rowid au
// hasard (Creer) : l'ordre des lignes ne dit pas l'ordre des créations. lecteurs : empreinte l (SHA-256(« …/lecteur » ‖
// jeton)), curseur (dernier rang acquitté) et administre (1 : administrateur anonyme d'un groupe) ; acces (schemaAcces). Une invitation en
// attente a la ligne d'un membre. trames : telles que reçues, avec le jour du dépôt ; id (identifiant du dépôt) sur la
// dernière trame d'un dépôt seulement, NULL sur les autres (tailles : paliers de trame4.go). fichiers, attendus :
// fichiers.go ; places : places.go. morceaux_point : point de reprise scellé (65 536 octets par morceau, un seul sauf
// grand groupe) de l'époque gardée, et morceaux d'un autre pas encore entier. administre (1 : posé par un
// administrateur d'un groupe) ; boites.point_administre : celui du point gardé ; les deux repassent à 0 quand un
// administrateur perd son rôle (creer). Hors de boites, dont chaque dépôt relit et réécrit la ligne. Pas de WITHOUT
// ROWID : SQLite relit la ligne entière à chaque comparaison d'une clé d'une telle table. rowid au hasard, comme
// boites.
const schemaBoites = `
CREATE TABLE boites(
  boite BLOB PRIMARY KEY CHECK(typeof(boite)='blob' AND length(boite)=16),
  v BLOB NOT NULL CHECK(typeof(v)='blob' AND length(v)=32),
  cree INTEGER NOT NULL CHECK(typeof(cree)='integer' AND cree >= 0),
  dernier INTEGER NOT NULL CHECK(typeof(dernier)='integer' AND dernier >= 0),
  rang INTEGER NOT NULL CHECK(typeof(rang)='integer' AND rang >= 0),
  trou INTEGER NOT NULL CHECK(typeof(trou)='integer' AND trou >= 0),
  epoque INTEGER NOT NULL CHECK(typeof(epoque)='integer'),
  inacheve INTEGER NOT NULL DEFAULT 0 CHECK(typeof(inacheve)='integer' AND inacheve >= 0),
  fermee INTEGER NOT NULL DEFAULT 0 CHECK(fermee IN (0, 1)));
CREATE TABLE lecteurs(
  boite BLOB NOT NULL REFERENCES boites(boite) ON DELETE CASCADE,
  l BLOB NOT NULL CHECK(typeof(l)='blob' AND length(l)=32),
  curseur INTEGER NOT NULL CHECK(typeof(curseur)='integer' AND curseur >= 0),
  PRIMARY KEY(boite, l)) WITHOUT ROWID;
CREATE TABLE trames(
  boite BLOB NOT NULL REFERENCES boites(boite) ON DELETE CASCADE,
  rang INTEGER NOT NULL CHECK(typeof(rang)='integer' AND rang >= 1),
  jour INTEGER NOT NULL CHECK(typeof(jour)='integer' AND jour >= 0),
  id BLOB CHECK(id IS NULL OR (typeof(id)='blob' AND length(id)=16)),
  trame BLOB NOT NULL CHECK(typeof(trame)='blob' AND length(trame) IN (512, 1024, 2048, 4140)),
  PRIMARY KEY(boite, rang)) WITHOUT ROWID;
CREATE TABLE morceaux_point(
  boite BLOB NOT NULL REFERENCES boites(boite) ON DELETE CASCADE,
  epoque INTEGER NOT NULL CHECK(typeof(epoque)='integer'),
  i INTEGER NOT NULL CHECK(typeof(i)='integer' AND i >= 0),
  point BLOB NOT NULL CHECK(typeof(point)='blob' AND length(point)=65536),
  PRIMARY KEY(boite, epoque, i));
CREATE UNIQUE INDEX trames_id ON trames(boite, id);
CREATE INDEX trames_jour ON trames(jour);
CREATE INDEX boites_inacheve ON boites(inacheve) WHERE inacheve > 0;`

// schemaBase : identifiant de la base, tiré au hasard à sa création : il ne dit que « base neuve » (EnrBase).
const schemaBase = `
CREATE TABLE base(id BLOB NOT NULL CHECK(typeof(id)='blob' AND length(id)=16));
INSERT INTO base VALUES(randomblob(16));`

// schemaGroupes : version 5.
const schemaGroupes = `
ALTER TABLE boites ADD COLUMN groupe INTEGER NOT NULL DEFAULT 0 CHECK(typeof(groupe)='integer' AND groupe >= 0);
ALTER TABLE lecteurs ADD COLUMN administre INTEGER NOT NULL DEFAULT 0 CHECK(administre IN (0, 1));`

// schemaPointAdministre : version 6, le point d'un administrateur l'emporte (D42-279).
const schemaPointAdministre = `
ALTER TABLE boites ADD COLUMN point_administre INTEGER NOT NULL DEFAULT 0 CHECK(point_administre IN (0, 1));
CREATE TABLE morceaux(
  boite BLOB NOT NULL REFERENCES boites(boite) ON DELETE CASCADE,
  epoque INTEGER NOT NULL CHECK(typeof(epoque)='integer'),
  administre INTEGER NOT NULL DEFAULT 0 CHECK(administre IN (0, 1)),
  i INTEGER NOT NULL CHECK(typeof(i)='integer' AND i >= 0),
  point BLOB NOT NULL CHECK(typeof(point)='blob' AND length(point)=65536),
  PRIMARY KEY(boite, epoque, administre, i));
INSERT INTO morceaux(rowid, boite, epoque, i, point) SELECT rowid, boite, epoque, i, point FROM morceaux_point;
DROP TABLE morceaux_point;
ALTER TABLE morceaux RENAME TO morceaux_point;`

// schemaCanaux : version 7, les canaux (canaux.go). boites.canal (1 : canal). canaux : numéros de l'avis et de la clé,
// avis scellé, marque (dernière donnée à une réponse ou à une demande), empreinte du jeton du lien, fin (heures depuis
// 1970 UTC, 0 : sans fin) et accueil scellé. abonnes : d'un membre, numéro et clé publique de remise, dernier numéro de
// clé remis (servi), fiche et réponses scellées, marque et jour des réponses. colis : clés scellées pour lui, pas
// encore prises. partis : fiche scellée de qui a quitté, jusqu'à l'avis suivant : sans elle, un administrateur ne
// pourrait pas vérifier la liste. cles_canal : clés qui signent les publications, sans dire de quel membre ; fin : jour
// du départ de l'administrateur (0 : en place), effacée ClesPubliees jours après. suspendu : plus de publication avant
// la décision du propriétaire. signales_canal : publication signalée dont l'auteur est introuvable, et le texte scellé
// du signalement jusqu'à cette décision. rowid au hasard : rien ne dit l'ordre des entrées.
const schemaCanaux = `
ALTER TABLE boites ADD COLUMN canal INTEGER NOT NULL DEFAULT 0 CHECK(canal IN (0, 1));
CREATE TABLE canaux(
  boite BLOB PRIMARY KEY REFERENCES boites(boite) ON DELETE CASCADE,
  n INTEGER NOT NULL CHECK(typeof(n)='integer' AND n >= 1),
  v INTEGER NOT NULL CHECK(typeof(v)='integer' AND v >= 1),
  marque INTEGER NOT NULL DEFAULT 0 CHECK(typeof(marque)='integer' AND marque >= 0),
  avis BLOB NOT NULL CHECK(typeof(avis)='blob' AND length(avis) BETWEEN 1 AND 32768),
  lien BLOB UNIQUE CHECK(lien IS NULL OR (typeof(lien)='blob' AND length(lien)=32)),
  fin INTEGER NOT NULL DEFAULT 0 CHECK(typeof(fin)='integer' AND fin >= 0),
  suspendu INTEGER NOT NULL DEFAULT 0 CHECK(suspendu IN (0, 1)),
  accueil BLOB CHECK(accueil IS NULL OR (typeof(accueil)='blob' AND length(accueil) BETWEEN 1 AND 32768)));
CREATE TABLE abonnes(
  boite BLOB NOT NULL,
  l BLOB NOT NULL,
  numero INTEGER NOT NULL CHECK(typeof(numero)='integer' AND numero >= 0),
  servi INTEGER NOT NULL DEFAULT 0 CHECK(typeof(servi)='integer' AND servi >= 0),
  marque INTEGER NOT NULL DEFAULT 0 CHECK(typeof(marque)='integer' AND marque >= 0),
  jour INTEGER NOT NULL DEFAULT 0 CHECK(typeof(jour)='integer' AND jour >= 0),
  remise BLOB NOT NULL CHECK(typeof(remise)='blob' AND length(remise)=1284),
  fiche BLOB NOT NULL CHECK(typeof(fiche)='blob' AND length(fiche)=254),
  reponses BLOB CHECK(reponses IS NULL OR (typeof(reponses)='blob' AND length(reponses)=4096)),
  PRIMARY KEY(boite, l),
  FOREIGN KEY(boite, l) REFERENCES lecteurs(boite, l) ON DELETE CASCADE);
CREATE TABLE colis(
  boite BLOB NOT NULL,
  l BLOB NOT NULL,
  v INTEGER NOT NULL CHECK(typeof(v)='integer' AND v >= 1),
  colis BLOB NOT NULL CHECK(typeof(colis)='blob' AND length(colis) IN (1264, 1297)),
  PRIMARY KEY(boite, l, v),
  FOREIGN KEY(boite, l) REFERENCES abonnes(boite, l) ON DELETE CASCADE);
CREATE TABLE demandes_canal(
  boite BLOB NOT NULL REFERENCES canaux(boite) ON DELETE CASCADE,
  l BLOB NOT NULL CHECK(typeof(l)='blob' AND length(l)=32),
  marque INTEGER NOT NULL CHECK(typeof(marque)='integer' AND marque >= 1),
  jour INTEGER NOT NULL CHECK(typeof(jour)='integer' AND jour >= 0),
  demande BLOB NOT NULL CHECK(typeof(demande)='blob' AND length(demande)=12288),
  PRIMARY KEY(boite, l));
CREATE TABLE partis(
  boite BLOB NOT NULL REFERENCES canaux(boite) ON DELETE CASCADE,
  l BLOB NOT NULL CHECK(typeof(l)='blob' AND length(l)=32),
  fiche BLOB NOT NULL CHECK(typeof(fiche)='blob' AND length(fiche)=254),
  PRIMARY KEY(boite, l));
CREATE TABLE cles_canal(
  cle BLOB PRIMARY KEY CHECK(typeof(cle)='blob' AND length(cle)=32),
  boite BLOB NOT NULL REFERENCES canaux(boite) ON DELETE CASCADE,
  fin INTEGER NOT NULL DEFAULT 0 CHECK(typeof(fin)='integer' AND fin >= 0)) WITHOUT ROWID;
CREATE TABLE signales_canal(
  publication BLOB PRIMARY KEY CHECK(typeof(publication)='blob' AND length(publication)=32),
  boite BLOB NOT NULL REFERENCES canaux(boite) ON DELETE CASCADE,
  jour INTEGER NOT NULL CHECK(typeof(jour)='integer' AND jour >= 0),
  motif INTEGER NOT NULL CHECK(motif BETWEEN 1 AND 6),
  texte BLOB CHECK(texte IS NULL OR (typeof(texte)='blob' AND length(texte)=16384)));
CREATE INDEX cles_canal_boite ON cles_canal(boite);
CREATE INDEX cles_canal_fin ON cles_canal(fin) WHERE fin>0;
CREATE INDEX signales_canal_boite ON signales_canal(boite);
CREATE INDEX canaux_suspendus ON canaux(boite) WHERE suspendu=1;
CREATE INDEX abonnes_marque ON abonnes(boite, marque);
CREATE INDEX demandes_canal_jour ON demandes_canal(jour);`

// schemaAcces : version 13. lecteurs.acces : empreinte du jeton d'accès échangé contre la place (PrendrePlace). Une
// liste qui le porte encore est partie avant l'entrée.
const schemaAcces = `
ALTER TABLE lecteurs ADD COLUMN acces BLOB CHECK(acces IS NULL OR (typeof(acces)='blob' AND length(acces)=32));`

// VersionBase : PRAGMA user_version de messagerie.db ; 4 : le schéma de départ (D42-221). Une version suivante
// ajoute son étape à OuvrirBase et ce numéro monte d'un ; deploy/integrite.sh le lit ici, et deploy/bases.sh
// sait revenir en arrière tant qu'aucune colonne n'est retirée ni renommée.
const VersionBase = 13

// ErrBaseVersion : messagerie.db d'une autre version, pas touchée ; message fixe, sans chemin.
var ErrBaseVersion = errors.New("messagerie.db créée par une autre version de Shhgone : refus d'ouvrir (réinstaller cette version)")

// schemas : schéma de départ (version 4), puis une étape par version.
var schemas = []string{schemaBoites + schemaFichiers + schemaBase, schemaGroupes, schemaPointAdministre, schemaCanaux,
	schemaLienGroupe, schemaPlaces, schemaRendus, schemaPlacesMoments, schemaLiensPoses, schemaAcces}

// OuvrirBase ouvre (ou crée) messagerie.db (store.Ouvrir).
func OuvrirBase(chemin string) (*sql.DB, error) {
	db, err := store.Ouvrir(chemin, VersionBase, schemas...)
	if errors.Is(err, store.ErrVersion) {
		return nil, ErrBaseVersion
	}
	if err != nil {
		return nil, fmt.Errorf("messagerie.db : %w", err)
	}
	return db, nil
}
