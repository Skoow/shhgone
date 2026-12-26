#!/usr/bin/env bash
# Restauration de comptes.db ou de paiements.db depuis une sauvegarde chiffrée par
# deploy/sauvegarder.sh (conception du compte §21.13 ; conception du paiement §5.1).
# La base est reconnue à ses tables (comptes, sessions, bannis, ou passes, commandes, refs).
# Linux, outils : age, sqlite3, coreutils.
#
#   restaurer.sh verifier <sauvegarde.age> <identité age>
#       Essai mensuel : déchiffre en mémoire (/dev/shm), vérifie l'intégrité et les tables,
#       affiche la version du schéma et le nombre de comptes, efface le clair. Ne touche à
#       aucune base.
#
#   restaurer.sh installer [--remplacer] [--sans-liste] <sauvegarde.age> <identité age>
#                          <dossier de données> [supprimes-….txt.age …]
#       Sur la machine, SERVEUR ARRÊTÉ : déchiffre dans le dossier de données lui-même (le clair
#       ne quitte pas le volume chiffré), vérifie, efface de nouveau les comptes supprimés depuis
#       la copie : ceux de la liste <dossier>/../comptes-supprimes/liste (tenue par
#       sauvegarder.sh), ceux des objets supprimes-*.txt.age du stockage donnés à la suite
#       (déchiffrés par la même identité ; volume perdu ou compromission, README §12.5) et ceux
#       encore dans la file du serveur (<dossier>/supprimes, pas encore envoyés). Ni liste ni
#       objet : refus, sauf --sans-liste (les comptes supprimés depuis la copie reviennent alors).
#       Efface les sessions de la copie (chacun se reconnecte : une session fermée
#       depuis la sauvegarde ne revient pas), puis installe <dossier>/comptes.db
#       (propriétaire du dossier, 0600). Refus si un processus a encore la base ouverte. Une
#       base présente n'est remplacée qu'avec --remplacer : elle est alors gardée à côté
#       (comptes.db.avant-restauration, avec son -wal et son -shm), à effacer une fois le
#       compte de contrôle reconnecté. Un -wal ou un -shm orphelin est mis de côté aussi :
#       SQLite l'appliquerait à la base restaurée.
#
# Règles (README §12) : de préférence la sauvegarde la PLUS RÉCENTE ; ni elle ni une plus
# ancienne (après une compromission) ne fait revenir un compte supprimé depuis, grâce à la liste
# des comptes supprimés (sur le volume, et au stockage : D42-114) ; les pass payés de ces comptes, eux, ne sont pas
# révoqués de nouveau dans paiements.db (README §12.5) ; sans la même clé du serveur (K_serveur, copie hors ligne), les comptes restent
# utilisables mais l'unicité des pseudos est perdue (README §12.2). L'identité age peut être
# protégée par une phrase (age la demande une seule fois : l'identité est déchiffrée en mémoire,
# /dev/shm, effacée à la fin).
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
	exit 2
}

for c in age sqlite3; do
	command -v "$c" >/dev/null || die "$c introuvable"
done

# base_de <clair> : « comptes » ou « paiements » selon les tables ; sinon refus.
base_de() {
	local f=$1
	if [ "$(sqlite3 -bail "$f" "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name IN ('comptes','sessions','bannis');")" = 3 ]; then
		echo comptes
	elif [ "$(sqlite3 -bail "$f" "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name IN ('passes','commandes','refs');")" = 3 ]; then
		echo paiements
	else
		die "ni une base des comptes (comptes, sessions, bannis) ni une base des paiements (passes, commandes, refs)"
	fi
}
# verifier_copie <clair> : intégrité, tables, version ; affiche le résumé (aucune donnée).
verifier_copie() {
	local f=$1 ok v nb base
	ok=$(sqlite3 -bail "$f" "PRAGMA integrity_check;" 2>/dev/null) || ok=
	[ "$ok" = ok ] || die "base déchiffrée abîmée (integrity_check)"
	base=$(base_de "$f")
	v=$(sqlite3 -bail "$f" "PRAGMA user_version;")
	if [ "$base" = comptes ]; then
		nb=$(sqlite3 -bail "$f" "SELECT count(*) FROM comptes;")
		printf 'intégrité : ok ; schéma %s ; %s comptes\n' "$v" "$nb"
	else
		nb=$(sqlite3 -bail "$f" "SELECT count(*) FROM passes;")
		printf 'intégrité : ok ; base des paiements ; schéma %s ; %s pass\n' "$v" "$nb"
	fi
}

# dechiffrer <sauvegarde> <identité> <clair>
dechiffrer() {
	[ -f "$1" ] || die "$1 absent"
	[ -f "$2" ] || die "$2 absent"
	[ "$(head -c 22 "$1")" = "age-encryption.org/v1" ] || die "$1 n'est pas un fichier age"
	age -d -i "$2" -o "$3" "$1" || die "déchiffrement impossible (mauvaise identité, ou fichier abîmé)"
}

# liste_supprimes <identité> <dossier de données> <sans-liste 0|1> <objets…> : liste des comptes
# supprimés (« date h ») assemblée dans $w/supprimes depuis la liste locale (root 0600), les
# objets du stockage déchiffrés et la file du serveur ; refus sans liste ni objet (sauf sans-liste).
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

# rejouer_supprimes <clair> <liste> : les comptes de la liste (liste_supprimes) encore présents
# dans la copie sont effacés, avec leurs passkeys, enveloppes, sessions et liens de pass (clés
# étrangères en cascade, pages écrasées) ; les identités ajoutées de la liste aussi. Les h sont tirés au hasard et jamais réutilisés : toute
# la liste est rejouée. Une ligne mal formée arrête tout, avant toute requête.
rejouer_supprimes() {
	local f=$1 l=$2 n avant apres np
	n=$(grep -cvE '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z [0-9A-F]{32}$' -- "$l" || true)
	[ "$n" = 0 ] || die "liste des comptes supprimés : $n ligne(s) mal formée(s) : rien n'est installé"
	avant=$(sqlite3 -bail "$f" "SELECT count(*) FROM comptes;")
	{
		echo "PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; BEGIN;"
		echo "CREATE TEMP TABLE s(h BLOB PRIMARY KEY);"
		awk -v q="'" '{ print "INSERT OR IGNORE INTO s VALUES(x" q $2 q ");" }' "$l"
		if [ "$(sqlite3 -bail "$f" "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name='comptes_pass';")" = 1 ]; then
			echo "CREATE TEMP TABLE p AS SELECT count(*) AS n FROM comptes_pass WHERE h IN (SELECT h FROM s);"
		else
			echo "CREATE TEMP TABLE p AS SELECT 0 AS n;"
		fi
		echo "DELETE FROM comptes WHERE h IN (SELECT h FROM s);"
		# Identités ajoutées (schéma 19) : notées par leur id, sans lien avec un compte.
		if [ "$(sqlite3 -bail "$f" "SELECT count(*) FROM pragma_table_info('annuaire') WHERE name='id';")" = 1 ]; then
			echo "DELETE FROM annuaire WHERE id IN (SELECT h FROM s);"
		fi
		echo "COMMIT; SELECT 'pass ' || n FROM p; PRAGMA wal_checkpoint(TRUNCATE);"
	} | sqlite3 -bail "$f" >"$f.rejeu" || die "effacement des comptes supprimés depuis la sauvegarde impossible"
	np=$(sed -n 's/^pass //p' "$f.rejeu")
	rm -f -- "$f.rejeu"
	apres=$(sqlite3 -bail "$f" "SELECT count(*) FROM comptes;")
	[ -z "$(sqlite3 -bail "$f" "PRAGMA foreign_key_check;")" ] || die "liens orphelins après l'effacement des comptes supprimés"
	printf 'comptes supprimés depuis la sauvegarde, effacés de nouveau : %s\n' "$((avant - apres))"
	if [ "${np:-0}" != 0 ]; then
		printf 'attention : %s pass payé(s) de ces comptes ne sont pas révoqués dans paiements.db (README §12.5)\n' "$np"
	fi
}

# ouverte <fichier> : un processus de la machine (conteneurs compris) a ce fichier ouvert.
# Comparaison par périphérique et inode : le chemin vu dans un conteneur n'est pas celui-ci.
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
	trap 'rm -rf -- "$w"' EXIT
	# Identité protégée par une phrase : déchiffrée une fois (la copie et chaque objet du
	# stockage), en mémoire seulement.
	if [ -f "$id" ] && [ "$(head -c 22 "$id")" = "age-encryption.org/v1" ]; then
		[ -d /dev/shm ] || die "/dev/shm absent : l'identité ne se déchiffre qu'en mémoire"
		clair_id=$(mktemp /dev/shm/shh-identite.XXXXXX)
		trap 'rm -rf -- "$w" "$clair_id"' EXIT
		age -d -o "$clair_id" "$id" || die "identité : déchiffrement impossible"
		id=$clair_id
	fi
	dechiffrer "$src" "$id" "$w/copie.db"
	verifier_copie "$w/copie.db"
	base=$(base_de "$w/copie.db")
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
		# Demandes de contact : jamais dans une sauvegarde ; une copie d'avant leur retrait les
		# perd ici (avant la vérification des liens de rejouer_supprimes).
		if [ "$(sqlite3 -bail "$w/copie.db" "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name='demandes';")" = 1 ]; then
			sqlite3 -bail "$w/copie.db" "PRAGMA secure_delete=ON; DELETE FROM demandes; PRAGMA wal_checkpoint(TRUNCATE);" >/dev/null ||
				die "effacement des demandes de contact de la copie impossible"
		fi
		liste_supprimes "$id" "$dir" "$sans" "$@"
		rejouer_supprimes "$w/copie.db" "$w/supprimes"
		# Sessions effacées : une session fermée après la sauvegarde (déconnexion, mot de passe
		# changé, appareil retiré) ne doit pas revenir. Chacun se reconnecte (README §12.5).
		sqlite3 -bail "$w/copie.db" "PRAGMA secure_delete=ON; DELETE FROM sessions; PRAGMA wal_checkpoint(TRUNCATE);" >/dev/null ||
			die "effacement des sessions de la copie impossible"
		[ "$(sqlite3 -bail "$w/copie.db" "SELECT count(*) FROM sessions;")" = 0 ] || die "sessions encore présentes"
		# Demande d'un nouvel appareil : refusée après la sauvegarde, elle le laisserait entrer.
		# Table absente des sauvegardes d'avant le schéma 15.
		if [ "$(sqlite3 -bail "$w/copie.db" "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name='demandes_appareil';")" = 1 ]; then
			sqlite3 -bail "$w/copie.db" "PRAGMA secure_delete=ON; DELETE FROM demandes_appareil; PRAGMA wal_checkpoint(TRUNCATE);" >/dev/null ||
				die "effacement des demandes d'appareil de la copie impossible"
		fi
	else
		# Paiements : jetons dépensés depuis la sauvegarde inconnus de la copie ; leurs clés du
		# jour aussi : effacées, de nouvelles sont tirées (un jeton d'avant ne passe plus, S9).
		sqlite3 -bail "$w/copie.db" "PRAGMA secure_delete=ON; DELETE FROM cles_jetons; PRAGMA wal_checkpoint(TRUNCATE);" >/dev/null ||
			die "effacement des clés de jetons de la copie impossible"
		# Table absente des sauvegardes d'avant les appels.
		if [ "$(sqlite3 -bail "$w/copie.db" "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name='cles_appel';")" = 1 ]; then
			sqlite3 -bail "$w/copie.db" "PRAGMA secure_delete=ON; DELETE FROM cles_appel; PRAGMA wal_checkpoint(TRUNCATE);" >/dev/null ||
				die "effacement des clés de jetons d'appel de la copie impossible"
		fi
	fi
	rm -f -- "$w/copie.db-wal" "$w/copie.db-shm" "$w/copie.db-journal" "$w/copie.db.rejeu"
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
	if [ "$base" = comptes ]; then
		echo "suite : relancer le serveur (deploy/deploy.sh \"\$(cat deploy/.release)\"), puis se connecter avec le compte de contrôle."
	else
		echo "suite : relancer le serveur (deploy/deploy.sh \"\$(cat deploy/.release)\"), puis vérifier l'état d'un pass de contrôle (page /pricing/return)."
	fi
	;;
*) usage ;;
esac
