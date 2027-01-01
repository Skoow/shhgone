package maintenance

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
)

// Gels : dossier des fichiers de gel, un par fonction en pause (panneau, « shhdrop admin freeze <fonction> ») ; vide : tout est
// gelé. Un fichier survit à un redémarrage.
type Gels string

// Fonctions qui se mettent en pause, dans l'ordre où GET /api/status les annonce. Le serveur refuse lui-même les comptes, les contacts, les
// appels et les fichiers. Messages et Position ne sont qu'annoncés, l'app les tient : les boîtes sont chiffrées, et un
// refus couperait aussi l'appel à l'aide.
const (
	Comptes  = "comptes"
	Contacts = "contacts"
	Messages = "messages"
	Appels   = "appels"
	Fichiers = "fichiers"
	Position = "position"
)

var Fonctions = [...]string{Comptes, Contacts, Messages, Appels, Fichiers, Position}

// Fichier de gel d'une fonction.
func (g Gels) Fichier(fonction string) string { return filepath.Join(string(g), "gel-"+fonction) }

// Gele : fonction en pause. Échec fermé : tout autre résultat que « absent » gèle.
func (g Gels) Gele(fonction string) bool { return g == "" || Pose(g.Fichier(fonction)) }

// Pauses : les fonctions en pause, jamais nil.
func (g Gels) Pauses() []string {
	out := []string{}
	for _, f := range Fonctions {
		if g.Gele(f) {
			out = append(out, f)
		}
	}
	return out
}

// Pose : fichier présent, ou qui ne se laisse pas lire.
func Pose(fichier string) bool {
	_, err := os.Stat(fichier)
	return !errors.Is(err, fs.ErrNotExist)
}
