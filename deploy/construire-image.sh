#!/usr/bin/env bash
# Image du serveur reproductible (spec §28.1, §28.7 ; README §3.2) : même commit, même empreinte sur
# toute machine linux/amd64 avec Docker et buildx. Lancé par release.yml sur deux machines et par qui
# veut comparer l'image publiée.
#
#   [SHH_VERSION=x.y.z] deploy/construire-image.sh <dossier de sortie>
#
# SHH_VERSION : numéro de la Release, qui entre dans les octets : le donner pour refaire son image.
#
# Écrit <dossier>/image.tar (archive OCI, non chargée) et <dossier>/empreinte (sha256:… du manifeste,
# celle que reçoit deploy.sh).
#
# Ce qui fixe les octets : le commit (SHH_BUILD_ID, SOURCE_DATE_EPOCH), SHH_VERSION, les images de
# base et BuildKit épinglés par empreinte (constructeur recréé), les dates réécrites, une seule
# plateforme et aucune attestation (elles portent l'heure du build).
set -euo pipefail

# BuildKit, index multi-architecture identique sur registry-1.docker.io et mirror.gcr.io. Le changer
# change l'empreinte de l'image : à monter avec une Release.
readonly BUILDKIT_IMAGE=moby/buildkit:v0.35.2@sha256:806a47f64ca083ba5729962932a9a5221cce2caf09948e20e671161835091f0c
readonly CONSTRUCTEUR=shhdrop-repro

die() {
	printf 'construire-image : %s\n' "$1" >&2
	exit 1
}
[ $# -eq 1 ] && [ -n "$1" ] || {
	echo "usage : deploy/construire-image.sh <dossier de sortie>" >&2
	exit 2
}
out=$1
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd "$here/.." && pwd)
# shellcheck source=deploy/provenance.sh
. "$here/provenance.sh"
cd "$repo"
# Des fichiers modifiés ou non suivis entreraient dans l'image sans changer SHH_BUILD_ID.
[ -z "$(git status --porcelain)" ] || die "fichiers modifiés ou non suivis (git status) : construire depuis un arbre propre"
SHH_BUILD_ID=$(git rev-parse --short=7 HEAD)
SOURCE_DATE_EPOCH=$(git log -1 --format=%ct)
SHH_VERSION=${SHH_VERSION:-}
[ -z "$SHH_VERSION" ] || version_valide "$SHH_VERSION" || die "SHH_VERSION invalide : « $SHH_VERSION » (x.y.z, étiquette web-v<x.y.z>, ou vide)"
export SHH_BUILD_ID SHH_VERSION SOURCE_DATE_EPOCH
mkdir -p -- "$out"
rm -f -- "$out/image.tar" "$out/empreinte"

# Constructeur recréé : un ancien, d'une autre version de BuildKit, donnerait une autre image.
docker buildx rm "$CONSTRUCTEUR" >/dev/null 2>&1 || true
docker buildx create --name "$CONSTRUCTEUR" --driver docker-container --driver-opt "image=$BUILDKIT_IMAGE" --bootstrap >/dev/null
docker buildx build --builder "$CONSTRUCTEUR" -f deploy/Dockerfile \
	--build-arg SHH_BUILD_ID --build-arg SHH_VERSION --build-arg SOURCE_DATE_EPOCH \
	--platform linux/amd64 --provenance=false --sbom=false \
	--output "type=oci,dest=$out/image.tar,rewrite-timestamp=true" .
docker buildx rm "$CONSTRUCTEUR" >/dev/null 2>&1 || true

empreinte_oci "$out/image.tar" >"$out/empreinte.tmp" || die "$out/image.tar : archive OCI refusée"
mv -- "$out/empreinte.tmp" "$out/empreinte"
echo "image $PROVENANCE_IMAGE@$(cat "$out/empreinte") (commit $(git rev-parse HEAD), SHH_BUILD_ID=$SHH_BUILD_ID, SHH_VERSION=${SHH_VERSION:-}, SOURCE_DATE_EPOCH=$SOURCE_DATE_EPOCH)"
