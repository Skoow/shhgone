#!/usr/bin/env bash
# Chargé (source) par commun.sh et test-bases.sh, jamais lancé seul.
# Copie des bases avant une mise à jour, et retour en arrière sûr malgré les migrations de schéma
# (D42-32 de la spécification, README « Mise à jour et retour arrière ») ; remise à zéro au départ de la
# 1.0.7 (D42-221).
#
# Une image plus récente peut faire monter le schéma d'une base (PRAGMA user_version) ; une image plus ancienne refuse alors de l'ouvrir. Le retour arrière
# automatique de deploy.sh et de preprod.sh, après un contrôle de santé raté, laisserait donc le
# service arrêté. Ici :
#   - copie_bases : serveur ARRÊTÉ (aucun outil n'écrit dans une base pendant qu'il
#     tourne), copie cohérente de chaque base présente par l'API de sauvegarde de SQLite
#     (« sqlite3 .backup », sous le compte propriétaire de la base), intégrité vérifiée, droits
#     0600, sur le volume chiffré (dossier <SHH_DATA_ROOT>/retour, même système de fichiers que
#     les données, refus sinon), avec la version du schéma de chaque base ; l'ancienne copie est
#     d'abord effacée (shred), sauf celle d'une installation interrompue après la montée d'un
#     schéma : la seule que l'image en service (notée dans « image ») sache ouvrir ;
#   - restaurer_bases : retour arrière, serveur arrêté : chaque base dont le schéma a changé depuis
#     la copie est remise à la copie (l'ancienne image ne l'ouvrirait pas ; messagerie.db : à l'ancien
#     schéma seulement) ; une base au même schéma est gardée telle quelle (rien de perdu). Dit ce qui est perdu. Coupée (courant, kill),
#     elle se reprend : les bases en cours de remise sont notées dans « remise » avant d'y toucher ;
#   - reprendre_bases : début de l'installation suivante, une remise coupée est terminée, ou, si l'image
#     en service est réinstallée, faite ;
#   - effacer_copie : la copie est effacée (shred) dès que la mise à jour est validée, ou après le
#     retour arrière : elle garderait sinon des lignes que le serveur a effacées depuis.
#
# Limites (dites dans le README) : shred réécrit les fichiers en place, ce qui suffit sur ext4
# (sans journal des données) au-dessus de LUKS ; sur un autre système de fichiers ou un disque à
# copie sur écriture, des blocs anciens peuvent rester (le volume reste chiffré). Une base remise
# perd tout ce qui a été écrit entre la mise à jour et le retour arrière.

# Bases du dossier de données, dans l'ordre de la copie. messagerie.db : seul son schéma est copié, sans
# aucune ligne. La remettre comme les autres ferait revenir des messages livrés ou effacés et reculer les
# rangs (un appareil déjà plus loin ne relèverait plus rien). Au retour arrière, la base vide à l'ancien
# schéma reçoit donc les lignes du moment (_remplir). Limites (README) : une ligne que l'ancien schéma
# refuse est perdue ; une version qui retire ou renomme une colonne doit prévoir son retour ; il faut
# la place d'une seconde messagerie.db.
BASES_NOMS=(messagerie comptes stats)

# _sous <fichier> <commande…> : commande sous le compte propriétaire du fichier ; root seulement le
# change.
_sous() {
	local uid gid
	uid=$(stat -c %u "$1") || return 1
	gid=$(stat -c %g "$1") || return 1
	shift
	if [ "$(id -u)" = 0 ] && [ "$uid" != 0 ]; then
		setpriv --reuid="$uid" --regid="$gid" --clear-groups -- "$@"
	else
		"$@"
	fi
}
# _base_sql <base> <arguments de sqlite3…> : sqlite3 sous le compte propriétaire de la base : ses
# fichiers -wal et -shm, s'il les crée, restent ceux du serveur.
_base_sql() {
	local db=$1
	shift
	_sous "$db" sqlite3 -bail "$db" "$@"
}

# _base_vide <base> <copie> : base neuve au schéma de <base>, sans aucune ligne. « -safe » : le schéma vient
# d'un fichier du serveur.
_base_vide() {
	local s
	s=$(_base_sql "$1" ".timeout 10000" "SELECT sql || ';' FROM sqlite_schema WHERE type IN ('table', 'index') AND sql IS NOT NULL ORDER BY rowid;
		SELECT 'PRAGMA user_version=' || user_version || ';' FROM pragma_user_version;") &&
		_sous "$1" sqlite3 -safe -bail "$2" "BEGIN; $s COMMIT;"
}

# _remplir <base vide> <base en place> : ses lignes remplacées par celles de la base en place, colonnes de
# l'ancien schéma seulement, tout ou rien. Écrit le nombre de lignes que l'ancien schéma a refusées.
_remplir() {
	local s
	s=$(_base_sql "$1" "ATTACH '$2' AS neuve;" "
		WITH t(nom, cols) AS (SELECT m.name, (SELECT group_concat(printf('\"%w\"', name)) FROM pragma_table_info(m.name, 'main')
			WHERE name IN (SELECT name FROM pragma_table_info(m.name, 'neuve')))
			FROM main.sqlite_schema m JOIN neuve.sqlite_schema n USING(type, name) WHERE type = 'table')
		SELECT printf('DELETE FROM main.\"%w\"; INSERT OR IGNORE INTO main.\"%w\"(%s) SELECT %s FROM neuve.\"%w\";', nom, nom, cols, cols, nom) FROM t
		UNION ALL SELECT 'SELECT 0' || group_concat(printf(' + (SELECT count(*) FROM neuve.\"%w\") - (SELECT count(*) FROM main.\"%w\")', nom, nom), '') || ';' FROM t;") &&
		_base_sql "$1" "ATTACH '$2' AS neuve;" "BEGIN; $s COMMIT;"
}

# _effacer <fichier…> : effacement sûr (shred), ou simple suppression s'il échoue ; absent : rien. Un fichier
# qui porte encore un autre nom perd seulement celui-ci (shred détruirait le contenu de l'autre).
_effacer() {
	local f
	for f in "$@"; do
		[ -e "$f" ] || [ -L "$f" ] || continue
		# Sans -u : coupé, shred laisserait un fichier renommé que rien n'effacerait plus.
		if [ -f "$f" ] && [ ! -L "$f" ] && [ "$(stat -c %h -- "$f")" = 1 ]; then shred -- "$f" 2>/dev/null || true; fi
		rm -f -- "$f"
	done
}

# effacer_copie <dossier de la copie> : la copie effacée ; le dossier reste. « versions » d'abord : sans
# elle, une copie à moitié effacée ne sert plus à rien (reprendre_bases la finit).
effacer_copie() {
	local d=$1
	[ -d "$d" ] && [ ! -L "$d" ] || return 0
	rm -f -- "$d/versions" "$d/versions.tmp" "$d/remise" "$d/image"
	_effacer "$d"/*.db "$d"/*.db-wal "$d"/*.db-shm "$d"/*.db-journal
}

# copie_a_garder <dossier des données> <dossier de la copie> <image en service> : vrai si une
# installation interrompue a laissé une copie complète, faite pour cette même image, et qu'une base
# a changé de schéma depuis.
copie_a_garder() {
	local b v
	[ -f "$2/versions" ] && [ -n "$3" ] && [ "$(cat "$2/image" 2>/dev/null)" = "$3" ] || return 1
	while read -r b v; do
		[ "$(_base_sql "$1/$b.db" ".timeout 10000" "PRAGMA user_version;" 2>/dev/null)" = "$v" ] || return 0
	done <"$2/versions"
	return 1
}

# copie_bases <dossier des données> <dossier de la copie> [image en service] : copie cohérente de
# chaque base présente, serveur arrêté. Rend 1 (et efface ce qui a été copié) si une copie échoue.
copie_bases() {
	local data=$1 dest=$2 image=${3:-} b db v ok uid gid
	command -v sqlite3 >/dev/null 2>&1 ||
		{ echo "copie des bases : sqlite3 introuvable (apt install sqlite3, README §1)" >&2 && return 1; }
	[ -d "$data" ] && [ ! -L "$data" ] || { echo "copie des bases : $data absent" >&2 && return 1; }
	uid=$(stat -c %u "$data") gid=$(stat -c %g "$data")
	if [ ! -e "$dest" ] && [ ! -L "$dest" ]; then
		install -d -o "$uid" -g "$gid" -m 0700 "$dest" || return 1
	fi
	[ -d "$dest" ] && [ ! -L "$dest" ] && [ "$(stat -c '%u:%g %a' "$dest")" = "$uid:$gid 700" ] ||
		{ echo "copie des bases : $dest doit être un dossier $uid:$gid 0700" >&2 && return 1; }
	# Même système de fichiers que les données : le clair des bases ne quitte jamais le volume
	# chiffré, et la remise est un simple renommage.
	[ "$(stat -c %d "$dest")" = "$(stat -c %d "$data")" ] ||
		{ echo "copie des bases : $dest n'est pas sur le volume des données : refus" >&2 && return 1; }
	if copie_a_garder "$data" "$dest" "$image"; then
		echo "  copie du $(date -r "$dest/versions" '+%d/%m/%Y à %H:%M') gardée (installation interrompue après la montée d'un schéma)"
		return 0
	fi
	effacer_copie "$dest"
	(umask 077 && : >"$dest/versions.tmp") || return 1
	for b in "${BASES_NOMS[@]}"; do
		db=$data/$b.db
		[ -e "$db" ] || [ -L "$db" ] || continue
		if [ ! -f "$db" ] || [ -L "$db" ] ||
			! if [ "$b" = messagerie ]; then _base_vide "$db" "$dest/$b.db"; else _base_sql "$db" ".timeout 10000" ".backup '$dest/$b.db'"; fi ||
			! ok=$(_base_sql "$dest/$b.db" "PRAGMA integrity_check;") || [ "$ok" != ok ] ||
			! v=$(_base_sql "$dest/$b.db" "PRAGMA user_version;") || ! [[ $v =~ ^[0-9]+$ ]] ||
			! chmod 0600 "$dest/$b.db"; then
			echo "copie des bases : copie de $b.db impossible ou abîmée" >&2
			effacer_copie "$dest"
			return 1
		fi
		printf '%s %s\n' "$b" "$v" >>"$dest/versions.tmp"
	done
	# Sur le disque avant que la nouvelle image ne touche aux bases : « versions » vide après une
	# coupure ferait refaire, donc perdre, la seule bonne copie.
	printf '%s\n' "$image" >"$dest/image" && sync -- "$dest/image" "$dest/versions.tmp" &&
		mv -f -- "$dest/versions.tmp" "$dest/versions" && sync -- "$dest" || return 1
	sed 's/^/  copie : /; s/ \([0-9]*\)$/.db (schéma \1)/' "$dest/versions"
}

# _resupprimer <copie> <dossier des données> : les comptes et identités supprimés depuis la copie (file du serveur, liste
# tenue par sauvegarder.sh) en sont effacés avant sa remise : une suppression faite ne revient jamais. Les identifiants
# sont tirés au hasard et jamais réutilisés : toute la liste est rejouée.
_resupprimer() {
	local f=$1 data=$2 l ids t
	l=$(dirname "$data")/comptes-supprimes/liste
	ids=$({
		[ ! -f "$l" ] || [ -L "$l" ] || cut -d' ' -f2 -- "$l"
		[ ! -d "$data/supprimes" ] || ls -A -- "$data/supprimes"
	} | grep -xE '[0-9A-Fa-f]{32}' | sort -u) || true
	[ -n "$ids" ] || return 0
	{
		echo ".timeout 10000"
		echo "PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; BEGIN;"
		for t in comptes:h annuaire:id; do
			[ "$(_base_sql "$f" "SELECT count(*) FROM pragma_table_info('${t%:*}') WHERE name='${t#*:}';")" = 1 ] || continue
			printf '%s\n' "$ids" | awk -v q="'" -v t="${t%:*}" -v c="${t#*:}" '{ print "DELETE FROM " t " WHERE " c "=x" q $1 q ";" }'
		done
		echo "COMMIT; PRAGMA wal_checkpoint(TRUNCATE);"
	} | _base_sql "$f" >/dev/null && _effacer "$f-wal" "$f-shm" "$f-journal"
}

# restaurer_bases <dossier des données> <dossier de la copie> : serveur arrêté ; chaque base dont
# le schéma a changé depuis la copie est remise à la copie. Rend 1 si une remise échoue (la
# copie de cette base reste alors dans le dossier de la copie). Coupée à n'importe quelle étape, elle
# se relance : jusqu'au renommage final, la bonne base reste dans le dossier de la copie.
restaurer_bases() {
	local data=$1 dest=$2 b v n db dit refus err=0
	[ -f "$dest/versions" ] || { echo "retour arrière : aucune copie des bases ($dest/versions absent)" >&2 && return 1; }
	while read -r b v; do
		[[ " ${BASES_NOMS[*]} " = *" $b "* ]] && [[ $v =~ ^[0-9]+$ ]] || {
			echo "retour arrière : copie illisible ($dest/versions)" >&2
			err=1
			continue
		}
		db=$data/$b.db
		n=
		[ -f "$db" ] && n=$(_base_sql "$db" ".timeout 10000" "PRAGMA user_version;" 2>/dev/null)
		if [ ! -f "$dest/$b.db" ]; then
			if [ "$n" = "$v" ]; then
				_effacer "$db.ancienne" # déjà remise avant une coupure
			else
				echo "retour arrière : copie de $b.db absente ($dest)" >&2
				err=1
			fi
			continue
		fi
		if [ "$n" = "$v" ] && ! grep -qxF -- "$b" "$dest/remise" 2>/dev/null; then
			echo "  $b.db : schéma inchangé ($v), gardée telle quelle (rien de perdu)"
			continue
		fi
		dit="remise à la copie d'avant la mise à jour (schéma ${n:-?} → $v) ; perdu : ce qui y a été écrit depuis la mise à jour"
		if [ "$b" = messagerie ]; then
			refus=0
			if ! grep -qxF -- "$b" "$dest/remise" 2>/dev/null && ! refus=$(_remplir "$dest/$b.db" "$db"); then
				echo "retour arrière : messages de $b.db pas repris à l'ancien schéma" >&2
				err=1
				continue
			fi
			dit="ramenée à son ancien schéma (${n:-?} → $v) ; perdu : $refus ligne(s) qu'il refuse"
		fi
		if [ "$b" = comptes ] && ! _resupprimer "$dest/$b.db" "$data"; then
			echo "retour arrière : comptes supprimés pas effacés de la copie de $b.db" >&2
			err=1
			continue
		fi
		# Notée d'abord : sans son WAL, la base en place peut se dire à l'ancien schéma. Puis
		# journaux effacés, copie mise à la place de la base par un seul renommage (-T : un lien posé
		# là par le serveur est remplacé, jamais suivi), et ancienne base, gardée jusque-là sous un
		# second nom, effacée.
		if printf '%s\n' "$b" >>"$dest/remise" && sync -- "$dest/remise" "$dest" &&
			_effacer "$db.ancienne" "$db-wal" "$db-shm" "$db-journal" &&
			{ [ ! -f "$db" ] || [ -L "$db" ] || ln -T -- "$db" "$db.ancienne"; } &&
			mv -fT -- "$dest/$b.db" "$db" && sync -- "$data" && _effacer "$db.ancienne"; then
			echo "  $b.db : $dit"
		else
			echo "retour arrière : remise de $b.db impossible" >&2
			err=1
		fi
	done <"$dest/versions"
	return "$err"
}

# reprendre_bases <dossier des données> <dossier de la copie> [image] : serveur arrêté. Remise coupée
# en route : terminée. [image] (réinstallation de l'image en service) : copie faite pour elle, donc
# installation d'une autre coupée : bases remises ; copie d'une image d'avant, donc mise à jour déjà
# validée : effacée, comme une copie incomplète. Sinon rien (copie_bases garde la copie). Rend 1 si une remise échoue.
reprendre_bases() {
	if [ ! -f "$2/versions" ]; then
		:
	elif [ -e "$2/remise" ] || { [ -n "${3:-}" ] && [ "$(cat "$2/image" 2>/dev/null)" = "$3" ]; }; then
		echo "installation précédente interrompue : bases remises à la copie si leur schéma a changé"
		restaurer_bases "$1" "$2" || return 1
	elif [ -z "${3:-}" ]; then
		return 0
	fi
	effacer_copie "$2"
}

# --- Remise à zéro au départ de la 1.0.7 (D42-221 ; à ôter à la version suivante) ---
# Personne n'utilise la 1.0.7 : la version suivante part de bases neuves. L'ancien dossier des données
# est écarté entier (un renommage) dans <SHH_DATA_ROOT>/remise-107, puis effacé une fois la nouvelle
# version contrôlée, ou remis tel quel si elle rate. « image » : la version en service au départ ;
# tant que l'état noté dit encore elle, rien n'est validé.
# Noms fixes, jamais un motif. Clés d'abord : ce qu'elles chiffrent est illisible sans elles.
DEPART_FICHIERS=(kill.key
	{comptes,paiements,shares,stats}.db{,-wal,-shm,-journal}
	{comptes,paiements,shares}.db{,-wal,-shm}.avant-restauration
	ventes-suspendues frozen maintenance)
DEPART_DOSSIERS=(kill salons salon-pieces blobs)

# base_107 <dossier des données> : données de la 1.0.7, et d'elle seule : comptes.db au schéma 11 (une
# version suivante ne l'écrit jamais) à côté de shares.db (qu'elle ne crée plus).
base_107() {
	[ -f "$1/shares.db" ] && [ ! -L "$1/shares.db" ] && [ -f "$1/comptes.db" ] && [ ! -L "$1/comptes.db" ] &&
		[ "$(_base_sql "$1/comptes.db" ".timeout 10000" "PRAGMA user_version;" 2>/dev/null)" = 11 ]
}

# ecarter_107 <SHH_DATA_ROOT> <image en service> : serveur arrêté ; dossier des données neuf à la place
# de l'ancien, avec le gel des créations et la maintenance en cours.
ecarter_107() {
	local d=$1/data r=$1/remise-107 uid gid f
	uid=$(stat -c %u "$d") && gid=$(stat -c %g "$d") &&
		install -d -o "$uid" -g "$gid" -m 0700 "$r" "$r/neuf" && printf '%s\n' "$2" >"$r/image" || return 1
	# Le gel de la 1.0.7 (frozen) valait pour tout : il devient les deux d'aujourd'hui.
	for f in frozen:gel-comptes frozen:gel-fichiers maintenance:maintenance; do
		if [ -f "$d/${f%:*}" ] && [ ! -L "$d/${f%:*}" ]; then cp -p -- "$d/${f%:*}" "$r/neuf/${f#*:}" || return 1; fi
	done
	sync -- "$r/image" "$r/neuf" "$r" && mv -T -- "$d" "$r/data" && mv -T -- "$r/neuf" "$d" && sync -- "$1" "$r"
}

# remettre_107 <SHH_DATA_ROOT> : serveur arrêté ; l'ancien dossier des données remis tel quel s'il
# était écarté, le neuf jeté. Coupée, elle se relance.
remettre_107() {
	local d=$1/data r=$1/remise-107
	if [ -d "$r/data" ]; then
		if [ -e "$d" ] || [ -L "$d" ]; then
			rm -rf --one-file-system -- "$r/jete" && mv -T -- "$d" "$r/jete" || return 1
		fi
		mv -T -- "$r/data" "$d" && sync -- "$1" "$r" || return 1
	fi
	rm -rf --one-file-system -- "$r"
}

# reprendre_107 <SHH_DATA_ROOT> <image en service> : serveur arrêté ; remise à zéro coupée avant d'être
# validée : défaite. Validée : rien, la fin de l'installation l'efface.
reprendre_107() {
	local r=$1/remise-107
	[ -d "$r" ] || return 0
	if [ -d "$r/data" ]; then
		[ -n "$2" ] || { echo "$r : données de la 1.0.7 écartées, mais deploy/.release ne dit pas quelle version est en service" >&2 && return 1; }
		[ "$(cat "$r/image")" = "$2" ] || return 0
		echo "installation précédente interrompue : données de la 1.0.7 remises"
	fi
	remettre_107 "$1"
}

# effacer_107 <SHH_DATA_ROOT> : nouvelle version validée ; données écartées effacées (le serveur en
# marche n'y a plus accès ; un lien qu'il y aurait laissé n'est pas suivi). Un nom inconnu reste, et est dit.
effacer_107() {
	local r=$1/remise-107
	local d=$r/data
	if [ -d "$d" ]; then
		_effacer "${DEPART_FICHIERS[@]/#/$d/}"
		rm -rf --one-file-system -- "${DEPART_DOSSIERS[@]/#/$d/}"
		rmdir -- "$d" 2>/dev/null ||
			{ printf 'données de la 1.0.7 : effacement incomplet, reste dans %s :\n%s\n' "$d" "$(ls -A -- "$d")" >&2 && return 1; }
	fi
	rm -rf --one-file-system -- "$r"
}
