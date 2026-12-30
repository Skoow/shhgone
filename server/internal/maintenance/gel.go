package maintenance

import (
	"errors"
	"io/fs"
	"os"
)

// Fichiers de gel du dossier de données, un par chose gelée (« shhdrop admin freeze comptes|fichiers »).
const (
	GelComptes  = "gel-comptes"
	GelFichiers = "gel-fichiers"
)

// Gele : créations suspendues par l'exploitant (fichier de gel présent).
// Échec fermé : tout autre résultat que « absent » gèle, et un chemin vide aussi.
func Gele(fichier string) bool {
	if fichier == "" {
		return true
	}
	_, err := os.Stat(fichier)
	return !errors.Is(err, fs.ErrNotExist)
}
