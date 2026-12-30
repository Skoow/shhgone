package janitor

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
)

// fichiersDeDonnees : fichiers du dossier de données hors des dossiers de fichiers chiffrés
// (blobs/, salons/, salon-pieces/, brouillés par leurs propres passes), relatifs au dossier de
// données : gel, demandes de destruction, clé de leurs noms, bases SQLite (noms ouverts par
// cmd/shhdrop, avec leurs deux fichiers du mode WAL) : partages et salons, comptes (SHH_COMPTES)
// et paiements (SHH_PAIEMENT), absentes quand le service est coupé (revue finale : les dates de
// comptes.db disaient l'heure de la dernière connexion ou inscription), et historique quotidien
// du tableau de bord (stats.db, SHH_ADMIN_LISTEN, D42-57 : sa date dirait la minute du dernier
// relevé où quelque chose a changé), et boîtes de la messagerie (messagerie.db : l'heure du
// dernier message) ; file des comptes effacés (compte.DossierSupprimes : l'heure du dernier
// effacement).
var fichiersDeDonnees = []string{"frozen", "kill", "kill.key",
	"shares.db", "shares.db-wal", "shares.db-shm",
	"comptes.db", "comptes.db-wal", "comptes.db-shm",
	"paiements.db", "paiements.db-wal", "paiements.db-shm",
	"stats.db", "stats.db-wal", "stats.db-shm",
	"messagerie.db", "messagerie.db-wal", "messagerie.db-shm",
	"supprimes"}

// brouillerDates (Run, à chaque passage) : dates de contenu et d'accès de fichiersDeDonnees
// et du dossier de données dir remises à l'epoch ; leur date de changement d'inode (ctime) prend
// l'heure de ce passage, comme pour les autres fichiers (blob.Store.ScrubTimes). Sans cela,
// ils donnaient à qui lit le disque l'heure du dernier gel ou dégel (frozen, dossier), de la
// dernière destruction par l'administrateur (kill/) et de la dernière écriture en base
// (shares.db, comptes.db, paiements.db, messagerie.db et leurs -wal), à la milliseconde. Après
// un passage, ces heures ne sont plus lisibles qu'à la période du janitor près. Sans effet sur
// SQLite, qui ne lit jamais les dates de ses fichiers (son compteur de changements est dans l'en-tête). La date de création (btime)
// reste : celle de frozen dit l'heure du gel en cours (README §9). Fichier absent : ignoré ; la
// première autre erreur est rendue, sans arrêter le passage. Sous gate, la borne des
// appels disque.
func brouillerDates(dir string, gate *blob.Gate) error {
	var first error
	for _, n := range append(fichiersDeDonnees, "") {
		p := filepath.Join(dir, n)
		err := gate.Do(func() error { return os.Chtimes(p, time.Unix(0, 0), time.Unix(0, 0)) })
		if err != nil && !errors.Is(err, fs.ErrNotExist) && first == nil {
			first = err
		}
	}
	return first
}
