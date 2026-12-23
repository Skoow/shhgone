#!/usr/bin/env bash
# Série des tests, DANS le conteneur de deploy/essais/Dockerfile (lancé par deploy/essais.sh,
# hors ligne). Commandes du Makefile, comme la CI. Mode :
#   rapide  : moteur, serveur, site (tests unitaires et contrôles) ;
#   complet : rapide, plus les builds du site (production, compte, démo), les tests de bout en
#             bout (vrai serveur, essai de charge compris) et tous les navigateurs (Playwright :
#             Chromium et WebKit, ordinateur et téléphone).
# Chaque étape est chronométrée ; le résumé (étape, durée, résultat) finit la sortie. Code de
# sortie : 0 si tout est passé, 1 sinon. Ce qui n'est pas lancé ici est rappelé à la fin.
set -uo pipefail
mode=${1:-complet}
case $mode in rapide | complet) ;; *)
	echo "mode inconnu : $mode (rapide ou complet)" >&2
	exit 2
	;;
esac
cd /essais || exit 2
# Numéro de version des builds : celui du commit testé (pied de page, manifeste).
SHH_BUILD_ID=$(head -c 7 /essais/.commit 2>/dev/null || true)
export SHH_BUILD_ID
resume=()
echecs=0
etape() {
	local nom=$1
	shift
	local t0 t1 r
	printf '\n===== %s =====\n' "$nom"
	t0=$(date +%s)
	"$@"
	r=$?
	t1=$(date +%s)
	if [ "$r" = 0 ]; then
		resume+=("$(printf '%-34s %6ss  réussi' "$nom" "$((t1 - t0))")")
	else
		resume+=("$(printf '%-34s %6ss  ÉCHEC (code %s)' "$nom" "$((t1 - t0))" "$r")")
		echecs=$((echecs + 1))
	fi
}
echo "Machine : $(nproc) processeurs, $(awk '/MemTotal/ {printf "%.1f Gio", $2/1048576}' /proc/meminfo) de mémoire"
echo "Commit : $(cat /essais/.commit 2>/dev/null || echo '?'), mode : $mode"
echo "Outils : $(rustc --version), $(go version | cut -d' ' -f3), node $(node --version)"

etape "moteur Rust (fmt, clippy, tests)" make test-engine
etape "serveur Go (vet, tests -race)" make test-go
etape "relais TURN (vet, tests)" bash -c 'cd deploy/shhcheck && go vet ./... && go test -race ./...'
etape "site (vitest, types)" bash -c 'cd web && npm test'
etape "site (svelte-check)" bash -c 'cd web && npm run check'
if [ "$mode" = complet ]; then
	etape "site (builds et check-dist)" bash -c 'cd web && npm run build && node scripts/check-dist.mjs && SHH_SITE_COMPTES=1 npm run build && node scripts/check-dist.mjs --comptes && npm run build:demo && node scripts/check-dist.mjs --demo'
	etape "bout en bout (vrai serveur, charge)" make test-e2e
	etape "navigateurs (Playwright)" bash -c 'cd web && npx playwright test --trace off'
	etape "banc du moteur (Chromium)" bash -c 'cd web && node bench/run.mjs /tmp/banc.json && cat /tmp/banc.json'
fi

printf '\n===== RÉSUMÉ (%s, %s) =====\n' "$mode" "$(date '+%d/%m/%Y %H:%M')"
printf '%s\n' "${resume[@]}"
echo "Non lancés ici (la CI les fait) : make lint-deploy, test-proxy, test-restauration, test-sortie, test-repro."
if [ "$echecs" = 0 ]; then
	echo "Tout ce qui est lancé ici est passé."
	exit 0
fi
echo "$echecs étape(s) en échec : le détail est plus haut dans la sortie."
exit 1
