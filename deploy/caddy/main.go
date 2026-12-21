// Caddy, compilé dans l'image de Shhdrop (deploy/Dockerfile) : le même programme que
// cmd/caddy/main.go de Caddy (modules standard seulement, fuseaux horaires embarqués : l'image
// n'en a pas).
package main

import (
	_ "time/tzdata"

	caddycmd "github.com/caddyserver/caddy/v2/cmd"

	_ "github.com/caddyserver/caddy/v2/modules/standard"
)

func main() {
	caddycmd.Main()
}
