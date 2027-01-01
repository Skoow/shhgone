#!/usr/bin/env bash
# Préproduction (README §15) : installe une version de développement construite SUR LE SERVEUR depuis
# un commit précis, derrière la barrière du Caddyfile. Lancé en root depuis la copie du dépôt.
#
#   deploy/preprod.sh <commit de 40 chiffres hexadécimaux>
#
# Vérifié, sans option pour le sauter :
#   - SHH_PREPROD=1 et jeton bien réglé (une image non signée n'est jamais servie au public) ;
#   - verrous V1, V2, V3 comme deploy.sh ; la copie est avancée et le preprod.sh du commit vérifié
#     relancé ;
#   - contrôles de la machine, contrôle de santé, retour à la version d'avant en cas d'échec.
# Pas vérifié (compromis de la préproduction, sans utilisateurs ni données ; spec §28.7) : aucune
# signature ni build reproductible ; le site est comparé au manifeste calculé ici.
# Ouverture au public : retirer SHH_PREPROD, puis deploy.sh avec la Release.
set -euo pipefail
# Comme deploy.sh : manifeste lisible par le contrôle (65532).
umask 022

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "$here"
usage() {
	printf 'usage: preprod.sh <commit de 40 chiffres hexadécimaux>\n' >&2
	exit 2
}
[ $# -eq 1 ] || usage
args=("$@")
# shellcheck disable=SC2034 # lue par commun.sh (verrous)
relance=preprod.sh
# Le jeton de préproduction qui manque est tiré par preflight (commun.sh), après les verrous.
# shellcheck disable=SC2034 # lue par commun.sh
jeton_preprod=installer
# shellcheck source=deploy/commun.sh
. ./commun.sh

[ "$preprod" = 1 ] ||
	die "SHH_PREPROD=1 exigé dans deploy/.env : preprod.sh ne sert qu'avec la barrière de préproduction (README §15)"
c=$1
# V3 : le commit complet, jamais une forme courte.
commit_valide "$c" ||
	die "commit refusé : « $c » (le commit complet, 40 chiffres hexadécimaux, donné par la conversation de développement : README §3.5)" 2
etat=preprod:$c

# Une seule installation à la fois (même verrou que deploy.sh).
exec 9>.deploy.lock
flock -w 5 9 || die "une autre installation est en cours"
# Verrous V1 et V2, avant tout le reste (README §3.5) ; la copie est alors propre, au commit $c.
verrous "$c" suite
preflight
heure_exigee "$etat" suite
ports_turn
pare_feu_relais
pare_feu_debit

# Contexte : « git archive » du commit vérifié, jamais la copie de travail, où un fichier non suivi
# serait compilé sans que les verrous le voient. Même Dockerfile et mêmes arguments que release.yml.
build_id=$(git_sur "$depot" "$VERROUS_SIGNATAIRES" rev-parse --short=7 "$c")
date_commit=$(git_sur "$depot" "$VERROUS_SIGNATAIRES" log -1 --format=%ct "$c")
image=$(ref_image "$etat")
ctx=$(mktemp -d)
trap 'rm -rf -- "$ctx"; integrite_fin' EXIT # integrite_fin : nouvelle base d'intégrité (commun.sh)
contexte_du_commit "$depot" "$VERROUS_SIGNATAIRES" "$c" "$ctx" || die "contexte de construction illisible (git archive $c)"
echo "construction de $image (SHH_BUILD_ID=$build_id, fichiers suivis du commit $c)"
SHH_BUILD_ID=$build_id SOURCE_DATE_EPOCH=$date_commit docker build -f "$ctx/deploy/Dockerfile" \
	--build-arg SHH_BUILD_ID --build-arg SOURCE_DATE_EPOCH --platform linux/amd64 \
	-t "$image" "$ctx" || die "construction de l'image refusée"
rm -rf -- "$ctx"

# Manifeste du site de l'image (non signé), contre lequel le contrôle de santé compare le site servi.
tmp=$(mktemp -d)
if ! site_de_l_image docker "$image" "$tmp" || ! mkdir -p ".preprod/$c" ||
	! manifeste_de "$tmp/site" 0.0.0 "$c" >".preprod/$c/release.json"; then
	rm -rf -- "$tmp"
	die "site de $image illisible"
fi
rm -rf -- "$tmp"

mettre_en_service "$etat" preprod "$c" suite
