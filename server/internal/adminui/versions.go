package adminui

import (
	"runtime/debug"
	"time"
)

// Versions (GET /api/versions, D42-57) : ce que le binaire sait de lui-même, lu dans ses
// informations de compilation (runtime/debug.ReadBuildInfo), sans aucun accès réseau (le
// serveur n'en a pas vers l'extérieur). Rien qui vienne d'une requête : les chaînes sont fixées
// à la compilation. La date de construction n'est connue que si le binaire porte l'empreinte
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
}

// LireVersions : versions du binaire en marche ; id : SHH_BUILD_ID (voir Build).
func LireVersions(id string) Versions {
	var v Versions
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
	return v
}
