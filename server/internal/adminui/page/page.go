// Package page : les fichiers du panneau, embarqués dans le programme du propriétaire (cmd/shhlire) et jamais servis par le serveur.
package page

import "embed"

//go:embed index.html admin.css admin.js
var Fichiers embed.FS
