#!/usr/bin/env bash
# Installation depuis la version en ligne (web-v1.0.7), avec les deux vrais serveurs, sur des données
# factices en mémoire (/dev/shm). À ôter à la version suivante, avec « Ancien service » de bases.sh.
#
# Ce qui est prouvé :
#   1. un compte et sa passkey créés par la 1.0.7, plus des fichiers de l'ancien service (partages,
#      salons, paiement) ;
#   2. contrôle raté : la 1.0.7 est relancée, le compte s'y connecte, rien de l'ancien service touché ;
#   3. contrôle réussi : le compte se connecte et se récupère sur le nouveau serveur, l'ancien service
#      est effacé, clé des salons comprise, et la 1.0.7 n'est plus proposée au retour ;
#   4. une sauvegarde de comptes.db faite par la 1.0.7 se restaure et s'ouvre dans le nouveau serveur ;
#      une sauvegarde de paiements.db est refusée.
# Imités : docker compose (dc démarre les vrais binaires) et le contrôle (check). Le reste de
# mettre_en_service est celui de commun.sh.
#
# Usage (root) : deploy/test-depart-107.sh
#   SOURCES_107=…  sources de web-v1.0.7 (défaut : tirées de l'étiquette git du dépôt)
#   PORT_BASE=…    port local libre (défaut : 18476)
# Outils : age, age-keygen, sqlite3, curl, jq, setpriv, openssl, python3, Go.
set -euo pipefail
export LC_ALL=C

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
repo=$(dirname "$here")
port=${PORT_BASE:-18476}
uid=65532
fails=0
ok() { printf 'ok    %s\n' "$1"; }
ko() {
	printf 'ÉCHEC %s\n' "$1"
	fails=$((fails + 1))
}
check_que() { # <description> <commande…>
	local d=$1
	shift
	if "$@" >/dev/null 2>&1; then ok "$d"; else ko "$d"; fi
}
[ "$(id -u)" = 0 ] || { echo "test-depart-107 : à lancer en root" >&2 && exit 2; }
for c in age age-keygen sqlite3 curl jq setpriv openssl python3 go; do
	command -v "$c" >/dev/null || { echo "test-depart-107 : $c introuvable" >&2 && exit 2; }
done

work=$(mktemp -d /dev/shm/shh-107.XXXXXX)
export SHH_ENTRETIEN_DIR="$work/entretien" SHH_ALERTE_ETAT="$work/alerte"
# Numéro du serveur gardé dans un fichier : mettre_en_service tourne dans un sous-shell.
arreter() {
	local p
	p=$(cat "$work/pid" 2>/dev/null) || return 0
	rm -f -- "$work/pid"
	kill "$p" 2>/dev/null || return 0
	while kill -0 "$p" 2>/dev/null && [ "$(ps -o stat= -p "$p")" != Z ]; do sleep 0.1; done
}
trap 'arreter; rm -rf -- "$work"' EXIT
chmod 0711 "$work"

src=${SOURCES_107:-}
if [ -z "$src" ]; then
	src=$work/src
	mkdir "$src"
	git -C "$repo" archive web-v1.0.7 server deploy/shhcheck | tar -x -C "$src"
fi
(cd "$src/server" && CGO_ENABLED=0 go build -trimpath -o "$work/avant" ./cmd/shhdrop)
(cd "$repo/server" && CGO_ENABLED=0 go build -trimpath -o "$work/neuf" ./cmd/shhdrop)
chmod 0755 "$work/avant" "$work/neuf"

r=$work/r
install -d -o "$uid" -g "$uid" -m 0700 "$r/data"
install -d -o root -g "$uid" -m 0750 "$r/secrets"
for f in shh_comptes_cle shh_salons_cle; do
	head -c 32 /dev/urandom >"$r/secrets/$f"
	chown "$uid:$uid" "$r/secrets/$f"
	chmod 0400 "$r/secrets/$f"
done

# demarrer <avant|neuf> : le vrai serveur ; celui d'avant avec les réglages de son compose.yaml.
demarrer() {
	local e=(SHH_DATA_DIR="$r/data" SHH_LISTEN="127.0.0.1:$port" SHH_STORAGE_MAX=1048576 SHH_ORIGIN="http://localhost:$port"
		SHH_COMPTES=1 SHH_COMPTES_CLE_FILE="$r/secrets/shh_comptes_cle") _
	if [ "$1" = avant ]; then e+=(SHH_SALONS=1 SHH_SALONS_CLE_FILE="$r/secrets/shh_salons_cle" SHH_PAIEMENT=1 SHH_PAIEMENT_ESSAI=1); fi
	: >"$work/$1.out"
	env -i PATH="$PATH" "${e[@]}" setpriv --reuid="$uid" --regid="$uid" --clear-groups -- "$work/$1" serve >>"$work/$1.out" 2>>"$work/$1.err" &
	local p=$!
	echo "$p" >"$work/pid"
	for _ in $(seq 1 100); do
		grep -q '^SHH_LISTENING ' "$work/$1.out" && return 0
		kill -0 "$p" 2>/dev/null || break
		sleep 0.1
	done
	cat "$work/$1.err" >&2
	return 1
}
# compte <sources> <étape> : go test du compte de test (deploy/shhcheck/compte_test.go) de ces sources.
compte() {
	(cd "$1/deploy/shhcheck" && SHH_COMPTE_URL="http://127.0.0.1:$port" SHH_COMPTE_ETAPE="$2" SHH_COMPTE_ETAT="$work/etat.json" \
		SHH_COMPTE_ORIGINE="http://localhost:$port" go test -count=1 -run '^TestCompteRestauration$' -v . >"$work/compte.txt" 2>&1) &&
		grep -q '^--- PASS: TestCompteRestauration' "$work/compte.txt"
}
base() { sqlite3 -bail "$r/data/$1.db" "$2"; }
octets() { python3 -I -c 'import sys; sys.stdout.buffer.write(bytes.fromhex(sys.stdin.read()))'; } # hexadécimal vers octets
b64u() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }

# --- 1. Données de la 1.0.7 ---------------------------------------------------------------------
demarrer avant
check_que "1.0.7 : compte et passkey créés" compte "$src" inscrire
arreter
cp "$work/etat.json" "$work/etat-107.json"
# État attendu par l'essai d'aujourd'hui : une clé d'appareil, et ce que la 1.0.7 gardait.
jq -c --arg app "$(openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 | openssl pkcs8 -topk8 -nocrypt -outform DER | b64u)" \
	--arg prive "$(base comptes 'SELECT hex(blob_prive) FROM comptes;' | octets | sha256sum | cut -d' ' -f1)" \
	--arg envr "$(base comptes 'SELECT hex(env_r) FROM comptes;' | octets | b64u)" \
	'. + {app: $app, blob_prive_sha256: $prive, env_r: $envr}' "$work/etat-107.json" >"$work/etat-neuf.json"
[ "$(base comptes 'PRAGMA user_version;')" = 11 ] || ko "1.0.7 : schéma de comptes.db inattendu"
[ -f "$r/data/paiements.db" ] && [ -f "$r/data/shares.db" ] || ko "1.0.7 : shares.db ou paiements.db absente"
passkey=$(base comptes 'SELECT hex(cred_id) || hex(cle_pub) FROM passkeys;')
sqlite3 "$r/data/comptes.db" ".backup '$work/sauvegarde-107.db'"
sqlite3 "$r/data/paiements.db" ".backup '$work/paiements-107.db'"
ancien=(kill/1 salons/1 salon-pieces/1 blobs/ab/1 kill.key ventes-suspendues)
for f in "${ancien[@]}"; do
	mkdir -p "$r/data/$(dirname "$f")"
	[ -s "$r/data/$f" ] || head -c 100 /dev/urandom >"$r/data/$f"
done
chown -R "$uid:$uid" "$r/data"
sommes() { (cd "$r" && sha256sum data/shares.db data/paiements.db secrets/shh_salons_cle "${ancien[@]/#/data/}"); }

# --- 2 et 3. mettre_en_service -------------------------------------------------------------------
# shellcheck source=deploy/bases.sh
. "$here/bases.sh"
# shellcheck source=deploy/entretien.sh
. "$here/entretien.sh"
eval "$(sed -n '/^mettre_en_service() {$/,/^}$/p;/^noter_release() {$/,/^}$/p;/^lever_coupure() {$/,/^}$/p' "$here/commun.sh")"
# installer <ok|ko> : installe la nouvelle version ; le contrôle exige que le serveur réponde, et rate
# la nouvelle avec « ko ».
# shellcheck disable=SC2034,SC2317,SC2329 # lues et appelées par mettre_en_service (eval)
installer() (
	cd "$r"
	SHH_DATA_ROOT=$r secrets=$r/secrets depot=$repo cur=avant cur_v=1.0.7 cur_c=$(printf 'a%.0s' {1..40})
	VERROUS_COMMIT_INSTALLE=$r/commit appels=1 issue=$1 bilan_titre="" bilan_lignes=() cause_controle=""
	printf 'avant\n' >.release
	etat_valide() { [ -n "$1" ]; }
	commit_valide() { [ ${#1} = 40 ]; }
	ecrire_commit_installe() { :; }
	noter_deploiement() { :; }
	sortie_sure() { :; }
	die() {
		echo "erreur: $1" >&2
		exit 1
	}
	dc() {
		case $2 in
		stop) arreter ;;
		up)
			arreter
			# Avant que la 1.0.7 ne reparte (elle purge elle-même les fichiers orphelins).
			if [ "$1" = avant ]; then sommes >"$work/au-retour"; fi
			demarrer "$1"
			;;
		esac
	}
	check() { curl -fsS --noproxy '*' -o /dev/null "http://127.0.0.1:$port/api/status" && { [ "$1" = avant ] || [ "$issue" = ok ]; }; }
	mettre_en_service neuf 2.0.0 "$(printf 'b%.0s' {1..40})" suite
)
sommes >"$work/avant-installation"
if installer ko >"$work/ko.txt" 2>&1; then ko "contrôle raté : succès rendu"; fi
[ "$(cat "$r/.release")" = avant ] || ko "contrôle raté : état changé"
check_que "contrôle raté : ancien service intact au moment où la 1.0.7 repart" cmp "$work/avant-installation" "$work/au-retour"
[ "$(base comptes 'PRAGMA user_version;')" = 11 ] || ko "contrôle raté : comptes.db non remise au schéma de la 1.0.7"
cp "$work/etat-107.json" "$work/etat.json"
check_que "contrôle raté : le compte se connecte à la 1.0.7 relancée" compte "$src" connecter
arreter

installer ok >"$work/ok.txt" 2>&1 || { ko "installation : échec" && cat "$work/ok.txt"; }
[ "$(cat "$r/.release")" = neuf ] && [ ! -e "$r/.release.prev" ] || ko "installation : état"
reste=$(ancien_service "$r/data" "$r/secrets" | tr '\n' ' ')
check_que "ancien service effacé, clé des salons comprise${reste:+ (reste : $reste)}" test -z "$reste"
[ "$(base comptes 'PRAGMA user_version;')" = "$SCHEMA_SANS_ANCIEN" ] || ko "schéma de comptes.db : $(base comptes 'PRAGMA user_version;')"
check_que "passkey gardée" test "$(base comptes 'SELECT hex(cred_id) || hex(cle_pub) FROM passkeys;')" = "$passkey"
[ -f "$r/data/messagerie.db" ] && [ -f "$r/secrets/shh_comptes_cle" ] || ko "messagerie.db ou clé des comptes absente"
cp "$work/etat-neuf.json" "$work/etat.json"
check_que "le compte de la 1.0.7 se connecte et se récupère sur la nouvelle version" compte "$repo" connecter
arreter
check_que "redémarrage de la nouvelle version" demarrer neuf
arreter

# --- 4. Sauvegardes de la 1.0.7 --------------------------------------------------------------------
age-keygen -o "$work/identite.txt" 2>/dev/null
pub=$(age-keygen -y "$work/identite.txt")
for b in sauvegarde paiements; do age -r "$pub" -o "$work/$b.age" "$work/$b-107.db"; done
check_que "sauvegarde de comptes.db faite par la 1.0.7 : restaurée" \
	"$here/restaurer.sh" installer --remplacer --sans-liste "$work/sauvegarde.age" "$work/identite.txt" "$r/data"
check_que "nouvelle version démarrée sur cette sauvegarde" demarrer neuf
check_que "le compte s'y connecte" compte "$repo" connecter
arreter
if "$here/restaurer.sh" installer --remplacer --sans-liste "$work/paiements.age" "$work/identite.txt" "$r/data" >"$work/p.txt" 2>&1; then
	ko "sauvegarde de paiements.db acceptée"
elif grep -q "pas une base des comptes" "$work/p.txt"; then ok "sauvegarde de paiements.db refusée"; else ko "paiements.db : $(tail -n 1 "$work/p.txt")"; fi

if [ "$fails" != 0 ]; then
	tail -n 30 "$work/compte.txt" "$work/ok.txt" "$work/ko.txt"
	echo "test-depart-107 : $fails échec(s)"
	exit 1
fi
echo "test-depart-107 : tout passe"
