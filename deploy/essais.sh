#!/usr/bin/env bash
# Série complète des tests SUR LE SERVEUR (docs/suivi/essais-serveur-reel.md, partie 0) : les
# mêmes tests que la CI de GitHub (moteur, serveur, site, bout en bout avec essai de charge,
# navigateurs Chromium et WebKit, banc du moteur), sur cette machine, pour mesurer ce qu'elle
# tient et ce qu'on peut régler. Lancé en root depuis la copie du dépôt (/opt/shhdrop) :
#
#   deploy/essais.sh <commit de 40 chiffres hexadécimaux> [rapide|complet]
#
# Sûreté (sans option pour la contourner) :
#   - commit signé par une clé autorisée (V1 de verrous.sh) : seul un code vérifié est construit
#     et exécuté ici ;
#   - image construite depuis les seuls fichiers suivis du commit (git archive), jamais la copie
#     de travail ni deploy/.env ;
#   - tests lancés dans un conteneur à part : aucun réseau (--network none), aucun volume, donc
#     ni données, ni bases, ni secrets du site ; aucune capacité, utilisateur sans droits,
#     mémoire et processeurs bornés, priorité processeur basse (--cpu-shares 128 : le site en
#     service passe toujours devant) ;
#   - le site en service n'est ni arrêté ni touché.
# Réglages : SHH_ESSAIS_CPUS (défaut : processeurs − 2), SHH_ESSAIS_MEM (défaut : la moitié de la
# mémoire). Compte rendu : /var/lib/shhdrop-essais/<date>-<commit court>.log (root, 0600),
# résumé à la fin (étape, durée, résultat). Place : 40 Gio libres exigés pour Docker (l'image et
# ses builds en prennent environ 15 à 25 ; « docker image prune » la retire ensuite).
set -euo pipefail
cd "$(dirname "$0")"
die() {
	echo "erreur : $*" >&2
	exit 1
}
# shellcheck source=deploy/verrous.sh
. ./verrous.sh

[ "$(id -u)" = 0 ] || die "à lancer en root (sudo deploy/essais.sh <commit> [rapide|complet])"
c=${1:-}
mode=${2:-complet}
commit_valide "$c" || die "commit refusé : « $c » (le commit complet, 40 chiffres hexadécimaux)"
case $mode in rapide | complet) ;; *) die "mode inconnu : $mode (rapide ou complet)" ;; esac
command -v docker >/dev/null || die "docker absent"
depot=$(cd .. && pwd)

# V1 : commit présent et signé par une clé autorisée.
controle_signataires "$VERROUS_SIGNATAIRES" 0 || die "signataires autorisés illisibles"
objet_commit "$depot" "$VERROUS_SIGNATAIRES" "$c" || die "commit $c absent de la copie du dépôt : git fetch origin, puis relancer"
git_sur "$depot" "$VERROUS_SIGNATAIRES" verify-commit "$c" >/dev/null 2>&1 ||
	die "le commit $c n'est pas signé par une clé autorisée ($VERROUS_SIGNATAIRES)"

# Une seule série à la fois.
exec 9>/run/shhdrop-essais.lock
flock -n 9 || die "une autre série de tests est en cours"

racine=$(docker info -f '{{.DockerRootDir}}')
libres=$(df -Pk "$racine" | awk 'NR==2 {print int($4/1048576)}')
[ "$libres" -ge 40 ] || die "$libres Gio libres sous $racine : 40 exigés (docker image prune, docker builder prune)"

n=$(nproc)
mem_kio=$(awk '/MemTotal/ {print $2}' /proc/meminfo)
cpus=${SHH_ESSAIS_CPUS:-$((n > 3 ? n - 2 : 1))}
mem=${SHH_ESSAIS_MEM:-$((mem_kio / 2 / 1024))m}
[[ $cpus =~ ^[0-9]+(\.[0-9]+)?$ ]] || die "SHH_ESSAIS_CPUS illisible : $cpus"
[[ $mem =~ ^[0-9]+[mg]$ ]] || die "SHH_ESSAIS_MEM illisible : $mem (ex. 16g)"

court=${c:0:12}
image=shhdrop-essais:$court
mkdir -p /var/lib/shhdrop-essais && chmod 0700 /var/lib/shhdrop-essais
journal=/var/lib/shhdrop-essais/$(date +%Y%m%d-%H%M)-$court.log
(umask 077 && : >"$journal")

ctx=$(mktemp -d)
trap 'rm -rf -- "$ctx"' EXIT
contexte_du_commit "$depot" "$VERROUS_SIGNATAIRES" "$c" "$ctx" || die "fichiers du commit illisibles (git archive $c)"
printf '%s\n' "$c" >"$ctx/.commit"
echo "construction de $image (fichiers suivis du commit $c ; la première fois : 15 à 30 min)"
docker build -f "$ctx/deploy/essais/Dockerfile" -t "$image" "$ctx" 2>&1 | tail -n 3
rm -rf -- "$ctx"

echo "tests : mode $mode, $cpus processeurs, $mem de mémoire, sans réseau ; compte rendu : $journal"
echo "à finir avant 02:43 UTC : le contrôle d'intégrité de la nuit prendrait ce conteneur pour un intrus (e-mail URGENT)"
set +e
docker run --rm --name shhdrop-essais --network none --cap-drop ALL --security-opt no-new-privileges \
	--pids-limit 16384 --cpus "$cpus" --cpu-shares 128 --memory "$mem" --shm-size 2g \
	"$image" "$mode" 2>&1 | tee -a "$journal"
r=${PIPESTATUS[0]}
set -e
echo "compte rendu complet : $journal"
exit "$r"
