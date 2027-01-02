#!/usr/bin/env bash
# Restauration de comptes.db ou stats.db (reconnue à ses tables) depuis une sauvegarde chiffrée par
# sauvegarder.sh (conception du compte §21.13). Le serveur migre une version plus ancienne, sauf
# celles d'avant la remise à zéro (schéma 24, D42-221).
# Linux, outils : age, sqlite3, coreutils.
#
#   restaurer.sh verifier <sauvegarde.age> <identité age>
#       Essai mensuel : déchiffre en mémoire (/dev/shm), vérifie intégrité et tables, affiche la
#       version du schéma et des nombres, efface le clair. Ne touche à aucune base.
#
#   restaurer.sh installer [--remplacer] [--sans-liste] <sauvegarde.age> <identité age>
#                          <dossier de données> [supprimes-….txt.age …]
#       SERVEUR ARRÊTÉ. Déchiffre dans le dossier de données (le clair reste sur le volume chiffré),
#       vérifie, efface de nouveau les comptes supprimés depuis la copie : liste locale
#       <dossier>/../comptes-supprimes/liste, objets supprimes-*.txt.age donnés (volume perdu ou
#       compromission, README §12.5) et file du serveur. Ni liste ni objet : refus, sauf
#       --sans-liste (ces comptes reviennent alors). Efface les sessions, puis installe comptes.db
#       (0600). Refus si un processus a la base ouverte. Une base présente n'est remplacée qu'avec
#       --remplacer, gardée à côté (.avant-restauration, -wal et -shm), à effacer après contrôle. Un
#       -wal ou -shm orphelin est mis de côté : SQLite l'appliquerait. stats.db : ni liste ni
#       session.
#
#   restaurer.sh recue <empreinte> [<identité age>]
#       En root : installe la sauvegarde envoyée depuis le tableau de bord (data/recue.age).
#       <empreinte> : SHA-256 calculé par le navigateur, un fichier remplacé depuis est refusé. App
#       et site en maintenance. Sans <identité>, la clé est demandée en saisie masquée et reste en
#       mémoire. Vérifie, arrête le serveur, installe comme « --remplacer », relance, efface la
#       copie reçue. Rien ne rouvre tout seul.
#
# Règles (README §12) : la sauvegarde la PLUS RÉCENTE de préférence ; aucune ne fait revenir un
# compte supprimé depuis (D42-114). Sans la même K_serveur, les comptes restent utilisables mais
# l'unicité des pseudos est perdue (§12.2). Une identité protégée par phrase est déchiffrée en
# mémoire (/dev/shm) et effacée à la fin.
#
# Codes de sortie : 0 réussite, 1 échec, 2 erreur d'usage.
set -euo pipefail
umask 077
export LC_ALL=C

die() {
	printf 'restauration : %s\n' "$1" >&2
	exit 1
}
usage() {
	printf 'usage: restaurer.sh verifier <sauvegarde.age> <identité age>\n' >&2
	printf '       restaurer.sh installer [--remplacer] [--sans-liste] <sauvegarde.age> <identité age> <dossier de données> [supprimes-….txt.age …]\n' >&2
	printf '       restaurer.sh recue <empreinte> [<identité age>]\n' >&2
	exit 2
}

for c in age sqlite3; do
	command -v "$c" >/dev/null || die "$c introuvable"
done

# verifier_copie <clair> : intégrité, tables, version ; résumé sans donnée ; pose $base.
verifier_copie() {
	local f=$1 ok v nb
	ok=$(sqlite3 -bail "$f" "PRAGMA integrity_check;" 2>/dev/null) || ok=
	[ "$ok" = ok ] || die "base déchiffrée abîmée (integrity_check)"
	v=$(sqlite3 -bail "$f" "PRAGMA user_version;")
	# stats.db : ces deux tables seulement, en nombres entiers (même contrôle dans sauvegarder.sh).
	if [ "$(sqlite3 -bail "$f" "SELECT (SELECT group_concat(name) FROM (SELECT name FROM sqlite_schema ORDER BY name)) = 'jours,mois'
			AND NOT EXISTS (SELECT 1 FROM sqlite_schema m, pragma_table_info(m.name) c WHERE c.type <> 'INTEGER');")" = 1 ]; then
		base=stats
		sqlite3 -bail "$f" "SELECT 'intégrité : ok ; schéma $v ; ' || (SELECT count(*) FROM jours) || ' jours, ' || (SELECT count(*) FROM mois) || ' mois';"
		return
	fi
	base=comptes
	[ "$(sqlite3 -bail "$f" "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name IN ('comptes','sessions','bannis');")" = 3 ] ||
		die "ni une base des comptes (tables comptes, sessions, bannis), ni les totaux du tableau de bord (jours, mois)"
	[ "$v" -ge 24 ] || die "sauvegarde d'avant la remise à zéro (schéma $v) : aucune version ne l'ouvre plus"
	nb=$(sqlite3 -bail "$f" "SELECT count(*) FROM comptes;")
	printf 'intégrité : ok ; schéma %s ; %s comptes\n' "$v" "$nb"
}

# dechiffrer <sauvegarde> <identité> <clair>
dechiffrer() {
	[ -f "$1" ] || die "$1 absent"
	[ -f "$2" ] || die "$2 absent"
	[ "$(head -c 22 "$1")" = "age-encryption.org/v1" ] || die "$1 n'est pas un fichier age"
	age -d -i "$2" -o "$3" "$1" || die "déchiffrement impossible (mauvaise identité, ou fichier abîmé)"
}

# liste_supprimes <identité> <données> <sans-liste 0|1> <objets…> : assemble dans $w/supprimes les
# comptes supprimés (« date h ») : liste locale (root 0600), objets déchiffrés et file du serveur ;
# refus sans liste ni objet (sauf sans-liste).
liste_supprimes() {
	local id=$1 dir=$2 sans=$3 l u m o f n sources=0
	shift 3
	l=$(dirname "$dir")/comptes-supprimes/liste
	: >"$w/supprimes"
	if [ -e "$l" ] || [ -L "$l" ]; then
		[ -f "$l" ] && [ ! -L "$l" ] || die "$l : fichier ordinaire attendu (liste des comptes supprimés)"
		read -r u m < <(stat -c '%u %a' -- "$l") || die "$l : illisible"
		[ "$u" = 0 ] && [[ $m =~ ^[46]00$ ]] || die "$l : root et 0600 attendus (propriétaire $u, droits 0$m)"
		cat -- "$l" >>"$w/supprimes"
		sources=1
	fi
	for o in "$@"; do
		dechiffrer "$o" "$id" "$w/objet"
		cat -- "$w/objet" >>"$w/supprimes"
		rm -f -- "$w/objet"
		sources=1
	done
	if [ "$sources" = 0 ]; then
		[ "$sans" = 1 ] || die "aucune liste des comptes supprimés ($l, ni objet supprimes-*.txt.age du stockage) : rien n'est installé ; la refaire depuis le stockage (README §12.5), ou --sans-liste (les comptes supprimés depuis la copie reviendraient)"
		echo "comptes supprimés depuis la sauvegarde : sans liste (--sans-liste), ils reviennent (sauf ceux de la file)"
	fi
	for f in "$dir/supprimes"/*; do
		[ -e "$f" ] || continue
		n=${f##*/}
		[[ $n =~ ^[0-9a-f]{32}$ ]] || die "$f : nom inattendu dans la file des comptes supprimés : rien n'est installé"
		printf '%s %s\n' "$(date -u +%Y-%m-%dT%H%M%SZ)" "${n^^}" >>"$w/supprimes"
	done
}

# rejouer_supprimes <clair> <liste> : efface de la copie ces comptes (cascade, pages écrasées) et les
# identités ajoutées. Identifiants jamais réutilisés : toute la liste est rejouée. Une ligne mal
# formée arrête tout avant toute requête.
rejouer_supprimes() {
	local f=$1 l=$2 n avant apres
	n=$(grep -cvE '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z [0-9A-F]{32}$' -- "$l" || true)
	[ "$n" = 0 ] || die "liste des comptes supprimés : $n ligne(s) mal formée(s) : rien n'est installé"
	avant=$(sqlite3 -bail "$f" "SELECT count(*) FROM comptes;")
	{
		echo "PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; BEGIN;"
		echo "CREATE TEMP TABLE s(h BLOB PRIMARY KEY);"
		awk -v q="'" '{ print "INSERT OR IGNORE INTO s VALUES(x" q $2 q ");" }' "$l"
		echo "DELETE FROM comptes WHERE h IN (SELECT h FROM s);"
		# Identités ajoutées : notées par leur id, sans lien avec un compte.
		echo "DELETE FROM annuaire WHERE id IN (SELECT h FROM s);"
		echo "COMMIT; PRAGMA wal_checkpoint(TRUNCATE);"
	} | sqlite3 -bail "$f" >/dev/null || die "effacement des comptes supprimés depuis la sauvegarde impossible"
	apres=$(sqlite3 -bail "$f" "SELECT count(*) FROM comptes;")
	[ -z "$(sqlite3 -bail "$f" "PRAGMA foreign_key_check;")" ] || die "liens orphelins après l'effacement des comptes supprimés"
	printf 'comptes supprimés depuis la sauvegarde, effacés de nouveau : %s\n' "$((avant - apres))"
}

# ouverte <fichier> : un processus (conteneurs compris) a ce fichier ouvert. Comparaison par
# périphérique et inode : le chemin vu dans un conteneur diffère.
ouverte() {
	local id fd
	[ -e "$1" ] || return 1
	id=$(stat -L -c %d:%i "$1")
	for fd in /proc/[0-9]*/fd/*; do
		[ "$(stat -L -c %d:%i "$fd" 2>/dev/null)" = "$id" ] && return 0
	done
	return 1
}

[ $# -ge 1 ] || usage
mode=$1
shift
case $mode in
verifier)
	[ $# -eq 2 ] || usage
	[ -d /dev/shm ] || die "/dev/shm absent : le clair ne s'écrit qu'en mémoire"
	w=$(mktemp -d /dev/shm/shh-verif.XXXXXX)
	trap 'rm -rf -- "$w"' EXIT
	dechiffrer "$1" "$2" "$w/copie.db"
	verifier_copie "$w/copie.db"
	;;
installer)
	remplacer=0 sans=0
	while :; do
		case ${1:-} in
		--remplacer) remplacer=1 ;;
		--sans-liste) sans=1 ;;
		*) break ;;
		esac
		shift
	done
	[ $# -ge 3 ] || usage
	[ "$(id -u)" = 0 ] || die "installer se lance en root (processus des conteneurs, propriétaire du fichier)"
	src=$1 id=$2 dir=$3
	shift 3
	[ -d "$dir" ] && [ ! -L "$dir" ] || die "$dir : dossier de données absent"
	w=$(mktemp -d "$dir/.restauration.XXXXXX")
	export SQLITE_TMPDIR=$w # rien en clair hors du volume chiffré
	trap 'rm -rf -- "$w"' EXIT
	# Identité protégée par une phrase : déchiffrée une fois, en mémoire seulement.
	if [ -f "$id" ] && [ "$(head -c 22 "$id")" = "age-encryption.org/v1" ]; then
		[ -d /dev/shm ] || die "/dev/shm absent : l'identité ne se déchiffre qu'en mémoire"
		clair_id=$(mktemp /dev/shm/shh-identite.XXXXXX)
		trap 'rm -rf -- "$w" "$clair_id"' EXIT
		age -d -o "$clair_id" "$id" || die "identité : déchiffrement impossible"
		id=$clair_id
	fi
	dechiffrer "$src" "$id" "$w/copie.db"
	verifier_copie "$w/copie.db"
	db=$dir/$base.db
	for f in "$db" "$db-wal" "$db-shm"; do
		if ouverte "$f"; then die "$f est ouvert par un processus : arrêter le serveur d'abord (deploy.sh, README §12)"; fi
	done
	if [ -e "$db" ] && [ "$remplacer" = 0 ]; then
		die "$db existe : --remplacer pour la remplacer (elle sera gardée à côté)"
	fi
	for f in "$db" "$db-wal" "$db-shm"; do
		[ ! -e "$f.avant-restauration" ] || die "$f.avant-restauration existe déjà (restauration précédente) : l'effacer d'abord"
	done
	if [ "$base" = comptes ]; then
		# Demandes de contact d'une ancienne copie : retirées avant la vérification des liens.
		sqlite3 -bail "$w/copie.db" "PRAGMA secure_delete=ON; DELETE FROM demandes; PRAGMA wal_checkpoint(TRUNCATE);" >/dev/null ||
			die "effacement des demandes de contact de la copie impossible"
		# Geste demandé avant la sauvegarde, peut-être refusé depuis : il s'exécuterait au démarrage.
		sqlite3 -bail "$w/copie.db" "PRAGMA secure_delete=ON; DELETE FROM attentes; PRAGMA wal_checkpoint(TRUNCATE);" >/dev/null ||
			die "effacement des gestes demandés de la copie impossible"
		liste_supprimes "$id" "$dir" "$sans" "$@"
		rejouer_supprimes "$w/copie.db" "$w/supprimes"
		# Sessions effacées : une session fermée après la sauvegarde ne doit pas revenir (§12.5).
		sqlite3 -bail "$w/copie.db" "PRAGMA secure_delete=ON; DELETE FROM sessions; PRAGMA wal_checkpoint(TRUNCATE);" >/dev/null ||
			die "effacement des sessions de la copie impossible"
		[ "$(sqlite3 -bail "$w/copie.db" "SELECT count(*) FROM sessions;")" = 0 ] || die "sessions encore présentes"
	fi
	rm -f -- "$w/copie.db-wal" "$w/copie.db-shm" "$w/copie.db-journal"
	chown --reference="$dir" "$w/copie.db"
	chmod 0600 "$w/copie.db"
	for f in "$db" "$db-wal" "$db-shm"; do
		if [ -e "$f" ]; then mv -T -- "$f" "$f.avant-restauration"; fi
	done
	mv -T -- "$w/copie.db" "$db"
	sync -f "$db" 2>/dev/null || sync
	printf 'installée : %s (sauvegarde %s)\n' "$db" "${src##*/}"
	if [ "$remplacer" = 1 ]; then
		printf 'ancienne base gardée : %s.avant-restauration (à effacer après contrôle)\n' "$db"
	fi
	echo "suite : relancer le serveur (deploy/deploy.sh \"\$(cat deploy/.release)\" ; en préproduction : deploy/preprod.sh \"\$(cat deploy/.release.commit)\"), puis se connecter avec le compte de contrôle$([ "$base" = comptes ] || echo " et ouvrir le tableau de bord")."
	;;
recue)
	[ $# -ge 1 ] && [ $# -le 2 ] && [[ $1 =~ ^[0-9a-f]{64}$ ]] || usage
	[ "$(id -u)" = 0 ] || die "recue se lance en root"
	[ -d /dev/shm ] || die "/dev/shm absent : la clé ne s'écrit qu'en mémoire"
	command -v docker >/dev/null || die "docker introuvable"
	here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
	# shellcheck source=deploy/lire-env.sh
	. "$here/lire-env.sh"
	lire_env "${SHH_ENV_FILE:-$here/.env}" 0 || die "réglages illisibles"
	racine=${SHH_DATA_ROOT:-}
	dir=$racine/data recue=$racine/data/recue.age
	[ -n "$racine" ] && [ -d "$dir" ] && [ ! -L "$dir" ] || die "dossier de données absent (SHH_DATA_ROOT)"
	[ -f "$recue" ] && [ ! -L "$recue" ] || die "aucune sauvegarde reçue : l'envoyer depuis le tableau de bord (effacée au bout d'un jour)"
	[ -e "$dir/ferme" ] || die "l'app et le site sont ouverts : les fermer d'abord (tableau de bord, « Maintenance »)"
	w=$(mktemp -d "$racine/.recue.XXXXXX") cle=$(mktemp /dev/shm/shh-identite.XXXXXX) arrete=0
	fin() {
		rm -rf -- "$w" "$cle"
		if [ "$arrete" = 1 ]; then
			docker start shhdrop-shhdrop-1 >/dev/null || echo "serveur pas relancé : docker start shhdrop-shhdrop-1" >&2
			systemctl start shhdrop-supprimes.timer || echo "minuteur pas relancé : systemctl start shhdrop-supprimes.timer" >&2
		fi
	}
	trap fin EXIT
	trap 'exit 1' HUP INT TERM
	# Copie à root d'abord : le conteneur, qui écrit dans le dossier de données, ne la change plus
	# après le contrôle.
	cp -- "$recue" "$w/sauvegarde.age"
	[ "$(sha256sum <"$w/sauvegarde.age" | cut -c1-64)" = "$1" ] ||
		die "la sauvegarde reçue n'est pas celle de ton ordinateur (empreinte différente) : l'envoyer de nouveau"
	if [ $# = 2 ]; then
		cat -- "$2" >"$cle"
	else
		read -rsp "Clé de sauvegarde (AGE-SECRET-KEY-…, rien ne s'affiche) : " secret
		echo
		[[ $secret =~ ^AGE-SECRET-KEY-1[0-9A-Z]{58}$ ]] || die "ce n'est pas une clé de sauvegarde ; protégée par une phrase, la donner en fichier : restaurer.sh recue <empreinte> <fichier>"
		printf '%s\n' "$secret" >"$cle"
		unset secret
	fi
	"${BASH_SOURCE[0]}" verifier "$w/sauvegarde.age" "$cle" || exit 1
	arrete=1
	systemctl stop shhdrop-supprimes.timer
	docker stop shhdrop-shhdrop-1 >/dev/null || die "serveur pas arrêté"
	"${BASH_SOURCE[0]}" installer --remplacer "$w/sauvegarde.age" "$cle" "$dir" || exit 1
	rm -f -- "$recue"
	echo "Serveur relancé. Vérifie ton compte, puis rouvre l'app et le site depuis le tableau de bord."
	;;
*) usage ;;
esac
