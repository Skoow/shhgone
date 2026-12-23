#!/usr/bin/env bash
# Test des sorties (conception du paiement §4) : le serveur Go n'a aucune route vers Internet,
# même compte ou paiement activé ; le compte par passkey n'a aucune sortie (aucun relais SMTP) ;
# la seule sortie est le relais du prestataire de paiement (OxaPay, D42-54), qui ne joint que
# l'hôte de son API, sur 443.
#
# 1. Statique (docker compose config, sans démon) : sur la vraie compose.yaml,
#    - SHH_COMPTES vaut "1", sans aucune variable SHH_SMTP_* ni
#      SHH_MAIL_FROM ; aucun relais SMTP ; sans profil, ni relais ni réseau « sortie » ; aucun
#      service ne publie de port ;
#    - le serveur n'est que sur le réseau « interne » (internal: true) ;
#    - secrets : /run/secrets en lecture seule, hors de /data, chemins seulement dans
#      l'environnement (aucune valeur de clé ni de mot de passe) ;
#    - paiement : SHH_PAIEMENT et SHH_PAIEMENT_ESSAI valent "0" ou "1" ; un seul relais, celui
#      d'OxaPay (profil « paiement-oxapay »), 172.30.53.6, cible api.oxapay.com
#      sur 443 ; ce nom désigne le relais dans /etc/hosts du serveur ; compte 65532, lecture
#      seule, sans capacité, no-new-privileges, sans journal ; plus rien de Stripe, de PayPal ni de NOWPayments
#      (retirés) : ni relais, ni variable, ni nom d'hôte.
# 2. Avec un démon Docker et l'image construite (SHH_IMAGE, binaires de cet arbre) : pile de
#    test (projet à part, mêmes réseaux que la production : à ne PAS lancer sur la machine de
#    production), faux prestataire en TLS sur la machine (certificat pour le vrai nom) ;
#    - depuis un conteneur du service shhdrop (shhcheck joindre) : l'API joignable à
#      travers son relais, TLS vérifié ; une adresse d'Internet (TCP 443, 465, 25), un nom à
#      résoudre et le faux prestataire joint directement : injoignables ; relais arrêté :
#      injoignable.
#
# Usage : deploy/test-sortie.sh            (statique, puis dynamique si un démon répond)
#         deploy/test-sortie.sh --statique (statique seulement)
#   SHH_IMAGE=…  image construite depuis cet arbre (ex. shhdrop:ci) ; partie dynamique
#   PORT_FAUX=…  port du faux prestataire sur la machine (défaut : 18465)
# Outils : docker (Compose 2.24 ou plus), jq ; partie dynamique : openssl, python3.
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
pid_faux=
dyn=0
cleanup() {
	if [ "$dyn" = 1 ]; then
		COMPOSE_PROFILES=$tous "${dcp[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
	fi
	if [ -n "$pid_faux" ]; then kill "$pid_faux" 2>/dev/null || true; fi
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
tous=paiement-oxapay
cfg "$tous" >"$work/tous.json" || die "docker compose config (tous les profils) échoue"
j() { jq -e "$1" "$2" >/dev/null; }
cfg appels >"$work/appels.json" || die "docker compose config (profil appels) échoue"
S=$work/sans.json T=$work/tous.json P=$work/appels.json

check "SHH_COMPTES vaut \"1\" dans compose.yaml" j '.services.shhdrop.environment.SHH_COMPTES == "1"' "$S"
check "compte par passkey : aucune variable d'e-mail (SHH_SMTP_*, SHH_MAIL_FROM)" \
	j '[.services[] | .environment // {} | keys[] | select(startswith("SHH_SMTP_") or . == "SHH_MAIL_FROM")] == []' "$T"
check "aucun relais SMTP, quel que soit le profil" j '[.services | keys[] | select(. == "relais-smtp")] == []' "$T"
check "sans profil : ni relais ni réseau « sortie »" j '(.services | keys) == ["caddy","shhdrop"] and (.networks | keys) == ["interne"]' "$S"
check "aucun port publié" j '[.services[] | .ports // [] | length] | add == 0' "$S"
check "serveur : réseau interne seul, internal: true" \
	j '(.services.shhdrop.networks | keys) == ["interne"] and .networks.interne.internal == true' "$S"
check "serveur : le nom de l'API de paiement désigne son relais, rien d'autre" \
	j '(.services.shhdrop.extra_hosts | map(sub("=";":"))) == ["api.oxapay.com:172.30.53.6"]' "$S"
check "Stripe, PayPal et NOWPayments retirés : aucune variable (SHH_STRIPE_*, SHH_PAYPAL_*, SHH_NOWPAYMENTS_*), aucun relais" \
	j '[.services[] | .environment // {} | keys[] | select(test("STRIPE|PAYPAL|NOWPAYMENTS"))] == [] and [.services | keys[] | select(test("stripe|paypal|nowpayments"))] == []' "$T"
check "secrets : /run/secrets en lecture seule, hors de /data, jamais créé par Docker" \
	j '[.services.shhdrop.volumes[] | select(.target == "/run/secrets")] | length == 1 and .[0].read_only == true and .[0].bind.create_host_path == false and (.[0].source | endswith("/secrets"))' "$S"
check "écriture : /data et le dossier des demandes d'action (D42-72) seulement, tous deux sur le volume chiffré, jamais créés par Docker" \
	j '[.services.shhdrop.volumes[] | select(.read_only != true)] | (map(.target) | sort) == ["/data", "/run/demandes"] and all(.bind.create_host_path == false) and (map(.source) | all(endswith("/data") or endswith("/demandes")))' "$S"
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
check "relais TURN : compte 65533 (pas celui de Caddy), lecture seule, sans capacité, no-new-privileges, sans journal" \
	j '.services["relais-turn"] | .user == "65533:65532" and .read_only == true and .cap_drop == ["ALL"] and .security_opt == ["no-new-privileges:true"] and .logging.driver == "none" and .cap_add == null and .privileged != true' "$P"
check "relais TURN : seul montage, son seul secret en lecture seule (ni les autres secrets, ni données, ni socket Docker)" \
	j '[.services["relais-turn"].volumes[] | .target] == ["/run/secrets/shh_turn_secret"] and (.services["relais-turn"].volumes[0].source | endswith("/secrets/shh_turn_secret")) and (.services["relais-turn"].volumes[0].read_only == true)' "$P"
check "relais TURN : secret par fichier seulement" \
	j '.services["relais-turn"].environment.SHH_TURN_SECRET_FILE == "/run/secrets/shh_turn_secret" and ([.services["relais-turn"].environment | keys[] | select(test("SECRET") and (endswith("_FILE") | not))] == [])' "$P"

# Paiement : interrupteurs dans compose.yaml seulement, un seul relais (OxaPay, D42-54).
check "SHH_PAIEMENT et SHH_PAIEMENT_ESSAI valent \"0\" ou \"1\" (fichier commité)" \
	j '.services.shhdrop.environment | (.SHH_PAIEMENT == "0" or .SHH_PAIEMENT == "1") and (.SHH_PAIEMENT_ESSAI == "0" or .SHH_PAIEMENT_ESSAI == "1")' "$T"
check "sans profil de paiement : aucun relais de paiement" j '[.services | keys[] | select(startswith("relais-"))] == []' "$S"
check "profil de paiement : le seul relais d'OxaPay" \
	j '(.services | keys) == ["caddy","relais-oxapay","shhdrop"] and (.networks | keys) == ["interne","sortie"]' "$T"
check "tous les profils : serveur sur le réseau interne seul" j '(.services.shhdrop.networks | keys) == ["interne"] and .networks.interne.internal == true' "$T"
check "tous les profils : seul le relais est sur « sortie »" \
	j '[.services | to_entries[] | select(.value.networks.sortie != null) | .key] == ["relais-oxapay"]' "$T"
check "tous les profils : aucun port publié" j '[.services[] | .ports // [] | length] | add == 0' "$T"
check "tous les profils : aucune variable de secret en valeur" \
	j '[.services[] | .environment // {} | keys[] | select(test("PASSWORD|MDP|SECRET|TOKEN|CLE|KEY|JETON|IPN|WEBHOOK_FILE") and (endswith("_FILE") or endswith("_SHA256") or . == "SHH_PREPROD_JETON" | not))] == []' "$T"
# shellcheck disable=SC2016 # filtre jq
check "caddy : non root (65532), aucune capacité, no-new-privileges, lecture seule" \
	j '.services.caddy | .user == "65532:65532" and .cap_drop == ["ALL"] and (.cap_add // [] | length) == 0 and (.security_opt | index("no-new-privileges:true")) != null and .read_only == true' "$T"
check "caddy : même image que le serveur, /caddy run, dossiers /config et /data" \
	j '.services.caddy.image == .services.shhdrop.image and (.services.caddy | .entrypoint == ["/caddy"] and .command == ["run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"] and .environment.XDG_CONFIG_HOME == "/config" and .environment.XDG_DATA_HOME == "/data")' "$T"
# jr <filtre> : filtre jq sur la configuration de tous les profils, avec $n (relais), $ip et $h.
jr() { jq -e --arg n "$n" --arg ip "$ip" --arg h "$h" "$1" "$T" >/dev/null; }
n=oxapay ip=172.30.53.6 h=api.oxapay.com
# shellcheck disable=SC2016 # variables de jq, pas du shell
{
	check "relais-$n : profil « paiement-$n », interne $ip et sortie" \
		jr '.services["relais-" + $n] | .profiles == ["paiement-" + $n] and (.networks | keys) == ["interne","sortie"] and .networks.interne.ipv4_address == $ip'
	check "relais-$n : écoute $ip:443, cible $h:443, 16 connexions" \
		jr '.services["relais-" + $n] | .entrypoint == ["/shhcheck"] and .command == ["relais", $ip + ":443", $h + ":443", "16"]'
	check "relais-$n : même image, 65532, lecture seule, sans capacité, no-new-privileges, sans journal, bornes" \
		jr '.services as $s | $s["relais-" + $n] | .image == $s.shhdrop.image and .user == "65532:65532" and .read_only == true and .cap_drop == ["ALL"] and .security_opt == ["no-new-privileges:true"] and .logging.driver == "none" and .restart == "unless-stopped" and .pids_limit == 64 and .mem_limit != null'
}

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
for c in openssl python3; do command -v "$c" >/dev/null || die "$c introuvable"; done
port=${PORT_FAUX:-18465}

# Faux prestataire : TLS (certificat pour le vrai nom de l'API, autorité de test), sur toutes
# les interfaces de la machine : le relais le joint par host-gateway ; le serveur ne doit pas.
# Ce nom n'est résolu que par les /etc/hosts des conteneurs de test.
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 1 -subj "/CN=api.oxapay.com" \
	-addext "subjectAltName=DNS:api.oxapay.com" \
	-keyout "$work/faux.key" -out "$work/faux.pem" >/dev/null 2>&1
chmod 0644 "$work/faux.pem"
cat >"$work/faux.py" <<'EOF'
import socket, ssl, sys, threading
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(sys.argv[2], sys.argv[3])
s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.bind(("0.0.0.0", int(sys.argv[1]))); s.listen(16)
def servir(c):
    try:
        t = ctx.wrap_socket(c, server_side=True); t.settimeout(5)
        t.recv(64); t.close()
    except Exception:
        c.close()
while True:
    c, _ = s.accept()
    threading.Thread(target=servir, args=(c,), daemon=True).start()
EOF
python3 -I "$work/faux.py" "$port" "$work/faux.pem" "$work/faux.key" &
pid_faux=$!

mkdir -p "$work/racine/data" "$work/racine/caddy" "$work/racine/secrets" "$work/racine/demandes" "$work/entretien"
cat >"$work/override.yaml" <<EOF
services:
  shhdrop:
    volumes:
      - type: bind
        source: $work/entretien
        target: /run/entretien
        read_only: true
  relais-oxapay:
    command: ["relais", "172.30.53.6:443", "api.oxapay.com:$port", "16"]
    extra_hosts: ["api.oxapay.com:host-gateway"]
EOF
dcp=(env SHH_IMAGE="$SHH_IMAGE" SHH_DOMAIN=shhdrop.test SHH_DATA_ROOT="$work/racine"
	docker compose -p "$proj" -f "$here/compose.yaml" -f "$work/override.yaml")
dyn=1
COMPOSE_PROFILES=$tous "${dcp[@]}" up -d --wait relais-oxapay >/dev/null 2>&1 ||
	die "relais de test non démarré"
# sonde [tcp] <hôte:port> : shhcheck joindre dans un conteneur du service shhdrop (mêmes réseaux,
# /etc/hosts, lecture seule), autorité du faux prestataire acceptée. « tcp » : réussit dès que la
# connexion s'ouvre, quel que soit le certificat (toutes les preuves d'absence de route).
sonde() {
	COMPOSE_PROFILES=$tous "${dcp[@]}" run --rm --no-deps -T -v "$work/faux.pem:/ca.pem:ro" -e SSL_CERT_FILE=/ca.pem \
		--entrypoint /shhcheck shhdrop joindre "$@"
}
# Témoins d'abord : sans eux, chaque « injoignable » plus bas passerait aussi si la sonde ne
# démarrait pas.
if ! sonde api.oxapay.com:443 >"$work/temoin" 2>&1; then
	cat "$work/temoin" >&2
	die "la sonde ne joint pas api.oxapay.com à travers son relais : rien d'autre n'est prouvé"
fi
ok "serveur → api.oxapay.com:443, à travers son relais, TLS vérifié"
gw=$(docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}' 2>/dev/null || echo 172.17.0.1)
check "témoin : la même sonde, hors du réseau interne, joint le faux prestataire ($gw)" \
	docker run --rm --entrypoint /shhcheck "$SHH_IMAGE" joindre tcp "$gw:$port"
refuse "serveur → Internet (1.1.1.1:443) : injoignable" sonde tcp 1.1.1.1:443
refuse "serveur → Internet (9.9.9.9:465) : injoignable" sonde tcp 9.9.9.9:465
refuse "serveur → Internet (8.8.8.8:25) : injoignable" sonde tcp 8.8.8.8:25
refuse "serveur → nom à résoudre (example.com:443) : injoignable" sonde tcp example.com:443
refuse "serveur → faux prestataire joint directement ($gw) : injoignable" sonde tcp "$gw:$port"
check "aucun port publié (docker port)" test -z "$(COMPOSE_PROFILES=$tous "${dcp[@]}" port relais-oxapay 443 2>/dev/null)"
refuse "serveur → api.oxapay.com sur un autre port (8443) : injoignable" sonde tcp api.oxapay.com:8443
# Anciens prestataires (retirés) : plus de relais ni de nom dans /etc/hosts.
for h in api.stripe.com api-m.paypal.com api.nowpayments.io; do
	refuse "serveur → $h:443 (retiré) : injoignable" sonde tcp "$h:443"
done
COMPOSE_PROFILES=$tous "${dcp[@]}" rm -sf relais-oxapay >/dev/null 2>&1
refuse "relais arrêté (paiement désactivé) : api.oxapay.com injoignable" sonde tcp api.oxapay.com:443

if [ "$fails" -ne 0 ]; then
	echo "$fails échec(s)"
	exit 1
fi
echo "tous les contrôles passent"
