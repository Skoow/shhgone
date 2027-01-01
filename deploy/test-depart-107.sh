#!/usr/bin/env bash
# Installation depuis la version en ligne (web-v1.0.7) : bases neuves (D42-221), avec les deux vrais
# serveurs, sur des données factices en mémoire (/dev/shm). À ôter à la version suivante, avec
# « Remise à zéro » de bases.sh.
#
# Ce qui est prouvé :
#   1. un compte et sa passkey créés par la 1.0.7, plus des fichiers de tout son ancien contenu ;
#   2. contrôle raté : la 1.0.7 est relancée sur ses données telles quelles, le compte s'y connecte ;
#   3. contrôle réussi : bases neuves, sans aucun compte ; ancien contenu et secrets inutiles effacés,
#      clé du compte et secret du relais gardés ; la 1.0.7 n'est plus proposée au retour ;
#   4. installation tuée à chaque étape : finie par la même commande, ou défaite en réinstallant la 1.0.7 ;
#   5. un compte créé ensuite survit à l'installation suivante : la remise à zéro n'arrive qu'une fois ;
#   6. une sauvegarde faite par la 1.0.7 est refusée à la restauration.
# Imités : docker compose (dc démarre les vrais binaires) et le contrôle (check). Le reste de
# mettre_en_service est celui de commun.sh.
#
# Usage (root) : deploy/test-depart-107.sh
#   SOURCES_107=…  sources de web-v1.0.7 (défaut : tirées de l'étiquette git du dépôt)
#   PORT_BASE=…    port local libre (défaut : 18476)
# Outils : age, age-keygen, sqlite3, curl, setpriv, Go.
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
for c in age age-keygen sqlite3 curl setpriv go; do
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
ln "$work/neuf" "$work/suivante"

r=$work/r
install -d -o "$uid" -g "$uid" -m 0700 "$r/data"
install -d -o root -g "$uid" -m 0750 "$r/secrets"
for f in shh_comptes_cle shh_salons_cle shh_turn_secret; do
	head -c 32 /dev/urandom >"$r/secrets/$f"
	chown "$uid:$uid" "$r/secrets/$f"
	chmod 0400 "$r/secrets/$f"
done

# demarrer <avant|neuf|suivante> : le vrai serveur ; celui d'avant avec les réglages de son compose.yaml.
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

# --- 1. Données de la 1.0.7 ---------------------------------------------------------------------
demarrer avant
check_que "1.0.7 : compte et passkey créés" compte "$src" inscrire
arreter
[ "$(base comptes 'PRAGMA user_version;')" = 11 ] || ko "1.0.7 : schéma de comptes.db inattendu"
sqlite3 "$r/data/comptes.db" ".backup '$work/sauvegarde-107.db'"
for f in kill/1 salons/1 salon-pieces/1 blobs/ab/1 kill.key ventes-suspendues comptes.db.avant-restauration; do
	mkdir -p "$r/data/$(dirname "$f")"
	[ -s "$r/data/$f" ] || head -c 100 /dev/urandom >"$r/data/$f"
done
chown -R "$uid:$uid" "$r/data"
cp -a "$r" "$work/depart"
sommes() { (cd "$r" && find data secrets -type f ! -name '*-wal' ! -name '*-shm' -exec sha256sum {} + | sort -k2); }
sommes >"$work/avant-installation"
# revenir : la 1.0.7 comme avant l'installation.
revenir() {
	arreter
	rm -rf -- "$r"
	cp -a "$work/depart" "$r"
	printf 'avant\n' >"$r/.release"
	printf '1.0.7\n' >"$r/.release.version"
}
revenir

# --- 2 à 5. mettre_en_service --------------------------------------------------------------------
# shellcheck source=deploy/bases.sh
. "$here/bases.sh"
# shellcheck source=deploy/entretien.sh
. "$here/entretien.sh"
eval "$(sed -n '/^mettre_en_service() {$/,/^}$/p;/^noter_release() {$/,/^}$/p;/^lever_coupure() {$/,/^}$/p' "$here/commun.sh")"
# installer <version> <ok|ko> [étape] : installe cette version ; le contrôle exige que le serveur réponde,
# et rate avec « ko » sauf la version en service. Tuée (kill -9) juste avant la n-ième commande qui écrit,
# ou pendant le contrôle ; un shred, après avoir abîmé le fichier.
# shellcheck disable=SC2034,SC2317,SC2329 # lues et appelées par mettre_en_service (eval)
installer() (
	cd "$r"
	SHH_DATA_ROOT=$r secrets=$r/secrets depot=$repo cur=$(cat .release) cur_v=$(cat .release.version) cur_c=$(printf 'a%.0s' {1..40})
	VERROUS_COMMIT_INSTALLE=$r/commit appels=1 issue=$2 bilan_titre="" bilan_lignes=() cause_controle="" couper=${3:-0} etape=0
	etat_valide() { [ -n "$1" ]; }
	commit_valide() { [ ${#1} = 40 ]; }
	ecrire_commit_installe() { :; }
	noter_deploiement() { :; }
	sortie_sure() { :; }
	die() {
		echo "erreur: $1" >&2
		exit 1
	}
	pas() {
		etape=$((etape + 1))
		[ "$etape" != "$couper" ] || { [ "$1" != shred ] || printf 'XXXXXXXXXXXXXXXXXXXX' | dd of="${!#}" conv=notrunc status=none; kill -9 "$BASHPID"; }
	}
	mv() { pas mv && command mv "$@"; }
	rm() { pas rm && command rm "$@"; }
	sync() { pas sync && command sync "$@"; }
	shred() { pas shred "$@" && command shred "$@"; }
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
	check() {
		pas controle
		curl -fsS --noproxy '*' -o /dev/null "http://127.0.0.1:$port/api/status" && { [ "$1" = "$cur" ] || [ "$issue" = ok ]; }
	}
	v=2.0.0
	case $1 in avant) v=1.0.7 ;; suivante) v=2.0.1 ;; esac
	mettre_en_service "$1" "$v" "$(printf 'b%.0s' {1..40})" suite
)
comptes() { base comptes 'SELECT count(*) FROM comptes;'; }
schema=$(sed -nE 's/^const VersionBase = ([0-9]+)$/\1/p' "$repo/server/internal/compte/base.go")
# neuves : bases neuves et vides, secrets utiles seulement, plus rien de la 1.0.7.
neuves() {
	[ "$(cat "$r/.release")" = neuf ] && [ ! -e "$r/.release.prev" ] && [ ! -e "$r/remise-107" ] &&
		[ "$(base comptes 'PRAGMA user_version;')" = "$schema" ] && [ "$(comptes)" = 0 ] &&
		[ -z "$(cd "$r/data" && find . -mindepth 1 ! -name 'comptes.db*' ! -name 'messagerie.db*' ! -name 'stats.db*' ! -name fichiers ! -name supprimes)" ] &&
		[ ! -e "$r/data/comptes.db.avant-restauration" ] &&
		[ "$(find "$r/secrets" -type f -printf '%f\n' | sort | tr '\n' ' ')" = "shh_comptes_cle shh_turn_secret " ] &&
		cmp "$r/secrets/shh_comptes_cle" "$work/depart/secrets/shh_comptes_cle"
}
if installer neuf ko >"$work/ko.txt" 2>&1; then ko "contrôle raté : succès rendu"; fi
[ "$(cat "$r/.release")" = avant ] || ko "contrôle raté : état changé"
check_que "contrôle raté : données telles quelles au moment où la 1.0.7 repart" cmp "$work/avant-installation" "$work/au-retour"
check_que "contrôle raté : le compte se connecte à la 1.0.7 relancée" compte "$src" connecter

n=1
while :; do
	revenir
	c=0
	installer neuf ok "$n" >"$work/coupe.txt" 2>&1 || c=$?
	[ "$c" = 137 ] || break
	if [ "$(cat "$r/.release")" = avant ]; then
		installer avant ok >"$work/coupe2.txt" 2>&1 || { ko "coupure n°$n, 1.0.7 réinstallée : échec" && cat "$work/coupe2.txt"; }
		cmp -s "$work/avant-installation" "$work/au-retour" || ko "coupure n°$n, 1.0.7 réinstallée : données changées"
		revenir
		installer neuf ok "$n" >"$work/coupe.txt" 2>&1 || true
	fi
	installer neuf ok >"$work/coupe2.txt" 2>&1 || { ko "coupure n°$n, relance : échec" && cat "$work/coupe2.txt"; }
	neuves >/dev/null || ko "coupure n°$n, relance : pas une base neuve"
	n=$((n + 1))
done
check_que "installation tuée à chacune de ses $((n - 1)) étapes : finie, ou défaite" test "$c:$((n > 20))" = 0:1

revenir
installer neuf ok >"$work/ok.txt" 2>&1 || { ko "installation : échec" && cat "$work/ok.txt"; }
check_que "installation : bases neuves, ancien contenu effacé, clé du compte gardée" neuves
check_que "nouveau compte créé" compte "$repo" inscrire
installer suivante ko >"$work/ko.txt" 2>&1 && ko "installation suivante, contrôle raté : succès rendu"
check_que "installation suivante ratée : le compte se connecte" compte "$repo" connecter
installer suivante ok >"$work/ok.txt" 2>&1 || { ko "installation suivante : échec" && cat "$work/ok.txt"; }
check_que "installation suivante : le compte se connecte et se récupère" compte "$repo" connecter
check_que "installation suivante : un compte" test "$(comptes):$(cat "$r/.release")" = 1:suivante
arreter

# --- 6. Sauvegarde de la 1.0.7 ---------------------------------------------------------------------
age-keygen -o "$work/identite.txt" 2>/dev/null
age -r "$(age-keygen -y "$work/identite.txt")" -o "$work/sauvegarde.age" "$work/sauvegarde-107.db"
if "$here/restaurer.sh" installer --remplacer --sans-liste "$work/sauvegarde.age" "$work/identite.txt" "$r/data" >"$work/p.txt" 2>&1; then
	ko "sauvegarde de la 1.0.7 acceptée"
elif grep -q "avant la remise à zéro" "$work/p.txt"; then ok "sauvegarde de la 1.0.7 refusée"; else ko "sauvegarde de la 1.0.7 : $(tail -n 1 "$work/p.txt")"; fi

if [ "$fails" != 0 ]; then
	tail -n 30 "$work/compte.txt" "$work/ok.txt" "$work/ko.txt"
	echo "test-depart-107 : $fails échec(s)"
	exit 1
fi
echo "test-depart-107 : tout passe"
