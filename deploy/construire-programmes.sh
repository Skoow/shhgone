#!/usr/bin/env bash
# Programme du panneau (server/cmd/shhlire), un fichier par ordinateur du propriétaire, et PROGRAMMES,
# leurs SHA-256. Même commit, mêmes octets sur n'importe quelle machine : release.yml les construit sur
# deux machines, exige la même liste, puis la signe (README §4).
#
#   deploy/construire-programmes.sh <dossier de sortie>
set -euo pipefail
umask 022
[ $# -eq 1 ] && [ -n "$1" ] || {
	echo "usage : deploy/construire-programmes.sh <dossier de sortie>" >&2
	exit 2
}
mkdir -p -- "$1"
out=$(cd "$1" && pwd)
cd "$(dirname "${BASH_SOURCE[0]}")/../server"
construire() { # <système> <processeur> <nom>
	GOOS=$1 GOARCH=$2 CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags='-s -w -buildid=' -o "$out/$3" ./cmd/shhlire
}
construire windows amd64 shhlire-windows-amd64.exe
construire darwin arm64 shhlire-mac-arm64
construire darwin amd64 shhlire-mac-amd64
cd "$out"
sha256sum shhlire-windows-amd64.exe shhlire-mac-arm64 shhlire-mac-amd64 >PROGRAMMES
