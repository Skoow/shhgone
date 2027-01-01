#!/usr/bin/env bash
# Mise à jour en une commande :
#
#   deploy/maj.sh <x.y.z> <commit>
#
# La version et le commit complet confirmé par la conversation de développement (V3, README §3.5).
# L'empreinte de l'image est lue dans image.json de la Release, signature vérifiée, et seulement s'il
# désigne ce commit. Release pas encore publiée : attente (2 h au plus). Puis deploy.sh fait toutes
# ses vérifications.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=deploy/provenance.sh
. "$here/provenance.sh"

die() {
	echo "maj : $*" >&2
	exit 1
}

[ "$(id -u)" = 0 ] || die "à lancer en root : sudo deploy/maj.sh <x.y.z> <commit complet>"
[ $# -eq 2 ] || die "usage : deploy/maj.sh <x.y.z> <commit complet>"
version=$1 commit=$2
version_valide "$version" || die "version « $version » invalide (forme x.y.z)"
[[ $commit =~ ^[0-9a-f]{40}$ ]] || die "commit « $commit » invalide : les 40 caractères donnés par la conversation de développement"

cosign=$(command -v cosign || true)
controle_cosign "$cosign" "$COSIGN_SHA256" || exit 1

tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

# Attente de la Release (release.yml dure environ une heure).
essais=${MAJ_ESSAIS:-120}
for ((i = 1; ; i++)); do
	if telecharger curl "$(url_release "$version" image.json)" "$tmp/image.json" 2>/dev/null &&
		telecharger curl "$(url_release "$version" image.json.sigstore.json)" "$tmp/image.json.sigstore.json" 2>/dev/null; then
		break
	fi
	[ "$i" -lt "$essais" ] || die "Release web-v$version introuvable après $essais essais : vérifier l'onglet Actions (release)"
	echo "Release web-v$version pas encore publiée : nouvel essai dans une minute ($i/$essais)"
	sleep "${MAJ_PAUSE:-60}"
done

verifier_signature "$cosign" "$version" "$tmp/image.json" "$tmp/image.json.sigstore.json" 2>"$tmp/cosign.err" || {
	cat "$tmp/cosign.err" >&2
	die "signature de la Release refusée : ne rien installer"
}
digest=$(empreinte_signee "$tmp/image.json" "$version" "$commit") || die "ne rien installer"
empreinte_valide "$digest" || die "empreinte illisible"

echo "Release web-v$version signée, commit $commit, image $digest : installation"
rm -rf -- "$tmp" # exec n'exécute pas le « trap … EXIT »
cd "$here"
exec ./deploy.sh "$digest" "$version" "$commit"
