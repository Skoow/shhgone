package adminui

import (
	"runtime/debug"
	"time"
)

// Versions (GET /api/versions, D42-57) : ce que le binaire sait de lui-même, lu dans ses
// informations de compilation (runtime/debug.ReadBuildInfo), sans aucun accès réseau (le
// serveur n'en a pas vers l'extérieur). Rien qui vienne d'une requête : les chaînes sont fixées
// à la compilation, et filtrées (propre) en plus.
//
// L'état des mises à jour des dépendances n'est pas connu ici : il se vérifie sur GitHub
// (Dependabot, CI). La date de construction n'est connue que si le binaire porte l'empreinte
// vcs (développement) : l'image de production est construite sans (-buildvcs=false,
// reproductibilité, spec §28.1).
type Versions struct {
	// Go : version de Go du binaire. Revision : identifiant de build (SHH_BUILD_ID), le même
	// que celui du site servi (deploy/Dockerfile : un seul identifiant pour le site et le
	// serveur).
	Go       string `json:"go"`
	Revision string `json:"revision"`
	// DateCommit : date du commit compilé (vcs.time, secondes Unix) ; 0 : inconnue.
	DateCommit int64 `json:"date_commit"`
	// Modifie : le binaire a été compilé avec des changements non commités (vcs.modified).
	Modifie bool `json:"modifie"`
	// Modules : modules Go compilés dans le binaire, chemin et version (go.sum).
	Modules []Module `json:"modules"`
}

// Module : un module Go du binaire.
type Module struct {
	Chemin  string `json:"chemin"`
	Version string `json:"version"`
}

// maxModules : modules rendus au plus (le binaire en compte une vingtaine).
const maxModules = 200

// LireVersions : versions du binaire en marche ; id : SHH_BUILD_ID (voir Build).
func LireVersions(id string) Versions {
	v := Versions{Modules: []Module{}}
	v.Go, v.Revision = Build(id)
	bi, ok := debug.ReadBuildInfo()
	if !ok {
		return v
	}
	for _, s := range bi.Settings {
		switch s.Key {
		case "vcs.time":
			if t, err := time.Parse(time.RFC3339, s.Value); err == nil {
				v.DateCommit = t.Unix()
			}
		case "vcs.modified":
			v.Modifie = s.Value == "true"
		}
	}
	for _, d := range bi.Deps {
		if len(v.Modules) == maxModules {
			break
		}
		m := d
		if d.Replace != nil {
			m = d.Replace
		}
		v.Modules = append(v.Modules, Module{Chemin: propre(m.Path, 128), Version: propre(m.Version, 64)})
	}
	return v
}

// propre : seuls les caractères d'un chemin de module ou d'une version sont gardés (lettres,
// chiffres, « . », « - », « _ », « / », « + », « ~ »), longueur bornée.
func propre(s string, n int) string {
	b := make([]byte, 0, min(len(s), n))
	for i := 0; i < len(s) && len(b) < n; i++ {
		c := s[i]
		if c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '.' || c == '-' || c == '_' ||
			c == '/' || c == '+' || c == '~' {
			b = append(b, c)
		}
	}
	return string(b)
}
