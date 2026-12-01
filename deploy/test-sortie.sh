#!/usr/bin/env bash
# Test des sorties (conception du paiement §4) : le serveur Go n'a aucune route vers Internet,
# même compte ou paiement activé ; le compte par passkey n'a aucune sortie (aucun relais SMTP) ;
# le paiement non plus (D42-52 : aucun prestataire, donc aucun relais ni réseau « sortie », tant
# que le BTCPay Server hébergé par nous n'est pas conçu). Seul le relais TURN des appels (profil
# « appels ») est sur le réseau de la machine, sans accès au réseau interne du serveur.
#
# 1. Statique (docker compose config, sans démon) : sur la vraie compose.yaml,
#    - SHH_COMPTES vaut "1", sans aucune variable SHH_SMTP_* ni
#      SHH_MAIL_FROM ; aucun relais SMTP ni de paiement ; aucun réseau « sortie » ; aucun
#      service ne publie de port ;
#    - le serveur n'est que sur le réseau « interne » (internal: true), sans extra_hosts ;
#    - secrets : /run/secrets en lecture seule, hors de /data, chemins seulement dans
#      l'environnement (aucune valeur de clé ni de mot de passe) ;
#    - paiement : SHH_PAIEMENT et SHH_PAIEMENT_ESSAI valent "0" ou "1" ; aucune variable ni
#      relais d'un prestataire.
# 2. Avec un démon Docker et l'image construite (SHH_IMAGE, binaires de cet arbre) : pile de
#    test (projet à part, mêmes réseaux que la production : à ne PAS lancer sur la machine de
#    production) ; depuis un conteneur du service shhdrop (shhcheck joindre) : une adresse
#    d'Internet (TCP 443, 465, 25), un nom à résoudre et la machine elle-même : injoignables.
#
# Usage : deploy/test-sortie.sh            (statique, puis dynamique si un démon répond)
#         deploy/test-sortie.sh --statique (statique seulement)
#   SHH_IMAGE=…  image construite depuis cet arbre (ex. shhdrop:ci) ; partie dynamique
# Outils : docker (Compose 2.24 ou plus), jq.
# Code de sortie : 0 tout passe ; 1 un contrôle échoue ; 2 erreur d'usage ; 3 partie
# dynamique non faite (aucun démon Docker) : rien n'est alors prouvé sur le réseau réel.
set -euo pipefail
export LC_ALL=C

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
statique=0
[ "${1:-}" = --statique ] && statique=1

fails=0
ok() { printf 'ok    %s\n' "$1"; }
ko() {
	printf 'ÉCHEC %s\n' "$1"
	fails=$((fails + 1))
}
check() {
	local d=$1
	shift
	if "$@" >/dev/null 2>&1; then ok "$d"; else ko "$d"; fi
}
refuse() {
	local d=$1
	shift
	if "$@" >/dev/null 2>&1; then ko "$d"; else ok "$d"; fi
}
die() {
	printf 'erreur: %s\n' "$1" >&2
	exit 2
}
command -v docker >/dev/null || die "docker introuvable"
command -v jq >/dev/null || die "jq introuvable"

work=$(mktemp -d "${TMPDIR:-/tmp}/shh-sortie.XXXXXX")
proj=shhsortie$$
dyn=0
cleanup() {
	if [ "$dyn" = 1 ]; then
		"${dcp[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
	fi
	rm -rf -- "$work"
}
trap cleanup EXIT

# --- 1. Statique ------------------------------------------------------------------------------
cfg() { # cfg <profils> : configuration résolue, en JSON
	env -i PATH="$PATH" HOME="${HOME:-/root}" SHH_IMAGE="${SHH_IMAGE:-registre.test/shhdrop@sha256:$(printf '0%.0s' {1..64})}" \
		SHH_DOMAIN=shhdrop.test SHH_DATA_ROOT="$work/racine" COMPOSE_PROFILES="$1" \
		docker compose -p "$proj" -f "$here/compose.yaml" config --format json
}
cfg "" >"$work/sans.json" || die "docker compose config (sans profil) échoue"
j() { jq -e "$1" "$2" >/dev/null; }
cfg appels >"$work/appels.json" || die "docker compose config (profil appels) échoue"
# T : tous les profils (appels seul depuis D42-52).
S=$work/sans.json T=$work/appels.json P=$work/appels.json

check "SHH_COMPTES vaut \"1\" dans compose.yaml" j '.services.shhdrop.environment.SHH_COMPTES == "1"' "$S"
check "compte par passkey : aucune variable d'e-mail (SHH_SMTP_*, SHH_MAIL_FROM)" \
	j '[.services[] | .environment // {} | keys[] | select(startswith("SHH_SMTP_") or . == "SHH_MAIL_FROM")] == []' "$T"
check "aucun relais SMTP, quel que soit le profil" j '[.services | keys[] | select(. == "relais-smtp")] == []' "$T"
check "sans profil : ni relais ni réseau « sortie »" j '(.services | keys) == ["caddy","shhdrop"] and (.networks | keys) == ["interne"]' "$S"
check "tous les profils : aucun réseau « sortie »" j '(.networks | keys) == ["interne"]' "$T"
check "aucun port publié" j '[.services[] | .ports // [] | length] | add == 0' "$S"
check "serveur : réseau interne seul, internal: true" \
	j '(.services.shhdrop.networks | keys) == ["interne"] and .networks.interne.internal == true' "$S"
check "serveur : aucun nom d'hôte ajouté (extra_hosts)" j '(.services.shhdrop.extra_hosts // []) == []' "$S"
check "aucun prestataire de paiement : ni variable (IPN, webhook, hôte), ni relais, ni profil de paiement" \
	j '[.services[] | .environment // {} | keys[] | select(test("IPN|WEBHOOK|HOTE"))] == [] and [.services | keys[] | select(startswith("relais-") and . != "relais-turn")] == [] and [.services[] | .profiles // [] | .[] | select(startswith("paiement"))] == []' "$T"
check "secrets : /run/secrets en lecture seule, hors de /data, jamais créé par Docker" \
	j '[.services.shhdrop.volumes[] | select(.target == "/run/secrets")] | length == 1 and .[0].read_only == true and .[0].bind.create_host_path == false and (.[0].source | endswith("/secrets"))' "$S"
check "secrets : chemins seulement (…_FILE sous /run/secrets)" \
	j '.services.shhdrop.environment.SHH_COMPTES_CLE_FILE == "/run/secrets/shh_comptes_cle"' "$S"
# Exceptions : …_SHA256 (empreinte d'un jeton, jamais le jeton : tableau de bord, README §4) ;
# SHH_PREPROD_JETON (jeton de la barrière de préproduction, donné à Caddy seul par deploy.sh depuis
# /etc/shhdrop/preprod-jeton, vide hors préproduction ; risque faible assumé, README §15).
check "aucune variable de secret en valeur (mot de passe, clé, jeton) : des chemins …_FILE seulement" \
	j '[.services[] | .environment // {} | keys[] | select(test("PASSWORD|MDP|SECRET|TOKEN|CLE|KEY|JETON") and (endswith("_FILE") or endswith("_SHA256") or . == "SHH_PREPROD_JETON" | not))] == []' "$S"

# Appels (README §14) : relais TURN de notre image, profil « appels », réseau de la machine
# (adresse publique) mais sans aucun accès au réseau interne du serveur ni au disque.
check "profil « appels » : le seul relais TURN" j '(.services | keys) == ["caddy","relais-turn","shhdrop"]' "$P"
check "relais TURN : même image, /shhcheck turn, réseau de la machine" \
	j '.services["relais-turn"].image == .services.shhdrop.image and (.services["relais-turn"] | .entrypoint == ["/shhcheck"] and .command == ["turn"] and .network_mode == "host" and .profiles == ["appels"])' "$P"
check "relais TURN : compte 65532, lecture seule, sans capacité, no-new-privileges, sans journal" \
	j '.services["relais-turn"] | .user == "65532:65532" and .read_only == true and .cap_drop == ["ALL"] and .security_opt == ["no-new-privileges:true"] and .logging.driver == "none" and .cap_add == null and .privileged != true' "$P"
check "relais TURN : seul montage, son seul secret en lecture seule (ni les autres secrets, ni données, ni socket Docker)" \
	j '[.services["relais-turn"].volumes[] | .target] == ["/run/secrets/shh_turn_secret"] and (.services["relais-turn"].volumes[0].source | endswith("/secrets/shh_turn_secret")) and (.services["relais-turn"].volumes[0].read_only == true)' "$P"
check "relais TURN : secret par fichier seulement" \
	j '.services["relais-turn"].environment.SHH_TURN_SECRET_FILE == "/run/secrets/shh_turn_secret" and ([.services["relais-turn"].environment | keys[] | select(test("SECRET") and (endswith("_FILE") | not))] == [])' "$P"

# Paiement : interrupteurs dans compose.yaml seulement, aucun relais (D42-52).
check "SHH_PAIEMENT et SHH_PAIEMENT_ESSAI valent \"0\" ou \"1\" (fichier commité)" \
	j '.services.shhdrop.environment | (.SHH_PAIEMENT == "0" or .SHH_PAIEMENT == "1") and (.SHH_PAIEMENT_ESSAI == "0" or .SHH_PAIEMENT_ESSAI == "1")' "$T"
check "sans profil : aucun relais" j '[.services | keys[] | select(startswith("relais-"))] == []' "$S"
check "tous les profils : serveur sur le réseau interne seul" j '(.services.shhdrop.networks | keys) == ["interne"] and .networks.interne.internal == true' "$T"
check "tous les profils : aucun port publié" j '[.services[] | .ports // [] | length] | add == 0' "$T"
check "tous les profils : aucune variable de secret en valeur" \
	j '[.services[] | .environment // {} | keys[] | select(test("PASSWORD|MDP|SECRET|TOKEN|CLE|KEY|JETON|IPN|WEBHOOK_FILE") and (endswith("_FILE") or endswith("_SHA256") or . == "SHH_PREPROD_JETON" | not))] == []' "$T"
# shellcheck disable=SC2016 # filtre jq
check "caddy : non root (65532), aucune capacité, no-new-privileges, lecture seule" \
	j '.services.caddy | .user == "65532:65532" and .cap_drop == ["ALL"] and (.cap_add // [] | length) == 0 and (.security_opt | index("no-new-privileges:true")) != null and .read_only == true' "$T"
if [ "$statique" = 1 ]; then
	[ "$fails" -eq 0 ] || {
		echo "$fails échec(s)"
		exit 1
	}
	echo "partie statique : tous les contrôles passent (partie dynamique non demandée)"
	exit 0
fi

# --- 2. Dynamique -----------------------------------------------------------------------------
if ! docker info >/dev/null 2>&1; then
	echo "$fails échec(s) statique(s) ; partie dynamique NON FAITE : aucun démon Docker" >&2
	[ "$fails" -eq 0 ] || exit 1
	exit 3
fi
: "${SHH_IMAGE:?SHH_IMAGE manquant : image construite depuis cet arbre (docker build -f deploy/Dockerfile …)}"
mkdir -p "$work/racine/data" "$work/racine/caddy" "$work/racine/secrets"
dcp=(env SHH_IMAGE="$SHH_IMAGE" SHH_DOMAIN=shhdrop.test SHH_DATA_ROOT="$work/racine"
	docker compose -p "$proj" -f "$here/compose.yaml")
dyn=1
# sonde <hôte:port> : shhcheck joindre dans un conteneur du service shhdrop (mêmes réseaux,
# /etc/hosts, lecture seule).
sonde() {
	"${dcp[@]}" run --rm --no-deps -T --entrypoint /shhcheck shhdrop joindre "$1"
}
refuse "serveur → Internet (1.1.1.1:443) : injoignable" sonde 1.1.1.1:443
refuse "serveur → Internet (9.9.9.9:465) : injoignable" sonde 9.9.9.9:465
refuse "serveur → Internet (8.8.8.8:25) : injoignable" sonde 8.8.8.8:25
refuse "serveur → nom à résoudre (example.com:443) : injoignable" sonde example.com:443
gw=$(docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}' 2>/dev/null || echo 172.17.0.1)
refuse "serveur → la machine par le pont de Docker ($gw:443) : injoignable" sonde "$gw:443"

if [ "$fails" -ne 0 ]; then
	echo "$fails échec(s)"
	exit 1
fi
echo "tous les contrôles passent"
