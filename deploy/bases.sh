#!/usr/bin/env bash
# Chargé (source) par commun.sh et test-bases.sh, jamais lancé seul.
# Copie des bases avant une mise à jour, et retour en arrière sûr malgré les migrations de schéma
# (D42-32 de la spécification, README « Mise à jour et retour arrière ») ; effacement de l'ancien
# service (partages, salons, paiement), une fois la mise à jour validée.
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
#     la copie est remise à la copie (l'ancienne image ne l'ouvrirait pas) ; une base au même
#     schéma est gardée telle quelle (rien de perdu). Dit ce qui est perdu. Coupée (courant, kill),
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

# Bases du dossier de données, dans l'ordre de la copie. messagerie.db n'est jamais copiée : ses
# trames ne vivent que 7 jours, copies comprises (décision 11 de l'étape 2 de la messagerie), et
# elle n'est jamais sauvegardée (sauvegarder.sh). La version en ligne (1.0.7) ne la connaît pas :
# un retour vers elle l'ignore. Limite : une fois la messagerie en ligne (schéma 4), une image
# plus ancienne refuserait de l'ouvrir après une montée ; la première montée qui suivra devra dire
# quoi faire au retour arrière. La remettre comme les autres ne suffirait pas : les rangs des trames
# reculeraient, et un appareil déjà plus loin ne relèverait pas les messages suivants.
# shares et paiements : ancien service, pour la seule mise à jour depuis la 1.0.7 ; à ôter à la suivante,
# avec tout « Ancien service » ci-dessous.
BASES_NOMS=(shares comptes paiements)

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

# _effacer <fichier…> : effacement sûr (shred), sinon simple suppression ; absent : rien. Un fichier
# qui porte encore un autre nom perd seulement celui-ci (shred détruirait le contenu de l'autre).
_effacer() {
	local f
	for f in "$@"; do
		[ -e "$f" ] || [ -L "$f" ] || continue
		if [ -f "$f" ] && [ ! -L "$f" ] && [ "$(stat -c %h -- "$f")" = 1 ] && command -v shred >/dev/null 2>&1; then
			shred -u -- "$f" 2>/dev/null || rm -f -- "$f"
		else
			rm -f -- "$f"
		fi
	done
}

# effacer_copie <dossier de la copie> : la copie (bases, versions, puis « remise ») effacée ; le
# dossier reste.
effacer_copie() {
	local d=$1
	[ -d "$d" ] && [ ! -L "$d" ] || return 0
	_effacer "$d"/*.db "$d"/*.db-wal "$d"/*.db-shm "$d"/*.db-journal "$d/versions" "$d/versions.tmp" "$d/image" "$d/remise"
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
		if [ ! -f "$db" ] || [ -L "$db" ] || ! _base_sql "$db" ".timeout 10000" ".backup '$dest/$b.db'" ||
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

# restaurer_bases <dossier des données> <dossier de la copie> : serveur arrêté ; chaque base dont
# le schéma a changé depuis la copie est remise à la copie. Rend 1 si une remise échoue (la
# copie de cette base reste alors dans le dossier de la copie). Coupée à n'importe quelle étape, elle
# se relance : jusqu'au renommage final, la bonne base reste dans le dossier de la copie.
restaurer_bases() {
	local data=$1 dest=$2 b v n db err=0
	[ -f "$dest/versions" ] || { echo "retour arrière : aucune copie des bases ($dest/versions absent)" >&2 && return 1; }
	while read -r b v; do
		[[ $b =~ ^(shares|comptes|paiements)$ ]] && [[ $v =~ ^[0-9]+$ ]] || {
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
		# Notée d'abord : sans son WAL, la base en place peut se dire à l'ancien schéma. Puis
		# journaux effacés, copie mise à la place de la base par un seul renommage (-T : un lien posé
		# là par le serveur est remplacé, jamais suivi), et ancienne base, gardée jusque-là sous un
		# second nom, effacée.
		if printf '%s\n' "$b" >>"$dest/remise" && sync -- "$dest/remise" "$dest" &&
			_effacer "$db.ancienne" "$db-wal" "$db-shm" "$db-journal" &&
			{ [ ! -f "$db" ] || [ -L "$db" ] || ln -T -- "$db" "$db.ancienne"; } &&
			mv -fT -- "$dest/$b.db" "$db" && sync -- "$data" && _effacer "$db.ancienne"; then
			echo "  $b.db : remise à la copie d'avant la mise à jour (schéma ${n:-?} → $v) ; perdu : ce qui y a été écrit depuis la mise à jour"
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

# --- Ancien service (partages, salons, paiement ; docs/plans/2026-12-30-retrait-ancien-service.md §3) ---
# Le nouveau serveur ne lit ni ne purge plus ces données : elles partent dès que la mise à jour est
# validée. Noms fixes, jamais un motif ; comptes.db, messagerie.db, fichiers/, supprimes/ et stats.db n'y sont pas.
# Clés d'abord : ce qu'elles chiffrent est illisible sans elles.
ANCIEN_FICHIERS=(kill.key paiements.db.efface paiements.db-wal paiements.db-shm paiements.db-journal
	paiements.db.avant-restauration paiements.db-wal.avant-restauration paiements.db-shm.avant-restauration
	ventes-suspendues shares.db shares.db-wal shares.db-shm shares.db-journal)
ANCIEN_DOSSIERS=(kill salons salon-pieces blobs)
ANCIEN_SECRET=shh_salons_cle
# Schéma de comptes.db que la 1.0.7 ne sait plus ouvrir : preuve que le retour vers elle est fini.
readonly SCHEMA_SANS_ANCIEN=23

# paiements_libres <dossier des données> : vrai si paiements.db est absente, ou lisible et sans
# argent reçu (commande payée, en anomalie ou révoquée ; pass qui n'est pas un accès offert).
paiements_libres() {
	local db=$1/paiements.db n
	[ -e "$db" ] || [ -L "$db" ] || return 0
	if [ ! -f "$db" ] || [ -L "$db" ] ||
		! n=$(_base_sql "$db" ".timeout 10000" "SELECT (SELECT count(*) FROM commandes WHERE etat IN (2, 4, 5)) + (SELECT count(*) FROM passes WHERE offert = 0);" 2>/dev/null) ||
		! [[ $n =~ ^[0-9]+$ ]]; then
		echo "paiements.db illisible : impossible de savoir si une commande a été payée" >&2
		return 1
	fi
	[ "$n" = 0 ] && return 0
	echo "paiements.db contient $n commande(s) ou pass payé(s) : à régler (remboursement) avant de retirer le paiement" >&2
	return 1
}

# ancien_service <dossier des données> <dossier des secrets> : ce qui reste de l'ancien service.
ancien_service() {
	local n
	for n in "$2/$ANCIEN_SECRET" "$1/paiements.db" "${ANCIEN_FICHIERS[@]/#/$1/}" "${ANCIEN_DOSSIERS[@]/#/$1/}"; do
		if [ -e "$n" ] || [ -L "$n" ]; then printf '%s\n' "$n"; fi
	done
}

# effacer_ancien_service <dossier des données> <dossier des secrets> <fichier…> : après une mise à jour validée,
# serveur en marche. Fichiers donnés (état de la version d'avant, qui n'ouvrirait plus comptes.db) : ôtés d'abord. Refus si comptes.db est absente, illisible, ou encore ouvrable par la 1.0.7.
# Coupée à n'importe quelle étape, elle se relance. Dans le dossier des données, sous le compte du serveur :
# un lien qu'il y aurait posé ne fait rien effacer de plus que ce qu'il peut déjà effacer.
effacer_ancien_service() {
	local data=$1 v f
	[ -n "$(ancien_service "$data" "$2")" ] || return 0
	if [ ! -f "$data/comptes.db" ] || [ -L "$data/comptes.db" ] ||
		! v=$(_base_sql "$data/comptes.db" ".timeout 10000" "PRAGMA quick_check(1); SELECT count(*) >= 0 FROM comptes; PRAGMA user_version;" 2>/dev/null) ||
		[[ $v != ok$'\n'1$'\n'* ]] || [ "${v##*$'\n'}" -lt "$SCHEMA_SANS_ANCIEN" ]; then
		echo "ancien service gardé : comptes.db absente, illisible ou pas encore au schéma $SCHEMA_SANS_ANCIEN" >&2
		return 1
	fi
	paiements_libres "$data" || return 1
	rm -f -- "${@:3}"
	_effacer "$2/$ANCIEN_SECRET"
	# Renommée d'abord : abîmée par un effacement coupé, elle ferait refuser la reprise.
	if [ -e "$data/paiements.db" ]; then _sous "$data" mv -fT -- "$data/paiements.db" "$data/paiements.db.efface"; fi
	for f in "${ANCIEN_FICHIERS[@]/#/$data/}"; do
		if [ -f "$f" ] && [ ! -L "$f" ]; then _sous "$data" shred -u -- "$f" 2>/dev/null || true; fi
		_sous "$data" rm -f -- "$f" || true
	done
	for f in "${ANCIEN_DOSSIERS[@]/#/$data/}"; do _sous "$data" rm -rf --one-file-system -- "$f" || true; done
	sync -- "$data" "$2"
	f=$(ancien_service "$data" "$2")
	[ -z "$f" ] || { printf 'ancien service : effacement incomplet, reste :\n%s\n' "$f" >&2 && return 1; }
	echo "ancien service (partages, salons, paiement) : données effacées"
}
