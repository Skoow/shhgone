package maintenance

import (
	"errors"
	"io/fs"
	"os"
)

// Gele : créations suspendues par l'exploitant (fichier de gel présent, « shhdrop admin freeze »).
// Échec fermé : tout autre résultat que « absent » gèle, et un chemin vide aussi.
func Gele(fichier string) bool {
	if fichier == "" {
		return true
	}
	_, err := os.Stat(fichier)
	return !errors.Is(err, fs.ErrNotExist)
}
