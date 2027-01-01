package maintenance

import (
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"
	"time"
)

// Fichiers du dossier de données posés et retirés par le panneau, annoncés à l'app par GET /api/status : une ligne affichée en haut
// de l'app, et la version sous laquelle elle demande à être mise à jour. Ils survivent à un redémarrage.
const (
	Message    = "message"
	VersionMin = "version-min"
)

// tailleAnnonceMax : TexteMax caractères de quatre octets.
const tailleAnnonceMax = 4 * TexteMax

// ErrAnnonce : message ou version refusés.
var ErrAnnonce = errors.New("maintenance : message ou version refusés")

// PoserMessage écrit le message à tous, à la place du précédent.
func PoserMessage(fichier, texte string) error {
	if strings.TrimSpace(texte) == "" || !texteOK(texte) {
		return ErrAnnonce
	}
	return os.WriteFile(fichier, []byte(texte), 0o600)
}

// NouveauMessage : le message à tous ; vide : aucun, ou fichier abîmé. now nil : time.Now.
func NouveauMessage(fichier string, now func() time.Time) *Lecture[string] {
	return nouvelleLecture(now, func() string {
		b, err := lireBorne(fichier, tailleAnnonceMax)
		if err != nil || !texteOK(string(b)) {
			return ""
		}
		return string(b)
	})
}

// Version de l'app : majeure, mineure, correctif.
type Version [3]int

func (v Version) String() string { return fmt.Sprintf("%d.%d.%d", v[0], v[1], v[2]) }

// Avant : v plus ancienne que min.
func (v Version) Avant(min Version) bool { return slices.Compare(v[:], min[:]) < 0 }

// LireVersion : « 1.4.0 » → {1, 4, 0} ; trois nombres de 1 à 5 chiffres, rien d'autre.
func LireVersion(s string) (v Version, ok bool) {
	i := 0
	for n := range v {
		debut := i
		for ; i < len(s) && i-debut < 5 && s[i] >= '0' && s[i] <= '9'; i++ {
			v[n] = v[n]*10 + int(s[i]-'0')
		}
		if i == debut {
			return v, false
		}
		if n < 2 {
			if i == len(s) || s[i] != '.' {
				return v, false
			}
			i++
		}
	}
	return v, i == len(s)
}

// PoserVersion écrit la version minimale de l'app.
func PoserVersion(fichier, version string) error {
	if v, ok := LireVersion(version); !ok || v == (Version{}) {
		return ErrAnnonce
	}
	return os.WriteFile(fichier, []byte(version), 0o600)
}

// NouvelleVersionMin : la version minimale, jamais sous plancher (SHH_APP_VERSION_MIN) ; fichier absent ou abîmé : plancher.
// now nil : time.Now.
func NouvelleVersionMin(fichier string, plancher Version, now func() time.Time) *Lecture[Version] {
	return nouvelleLecture(now, func() Version {
		b, err := lireBorne(fichier, tailleAnnonceMax)
		if v, ok := LireVersion(string(b)); err == nil && ok && plancher.Avant(v) {
			return v
		}
		return plancher
	})
}
