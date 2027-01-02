#!/usr/bin/env bash
# Sauvegarde quotidienne chiffrée de comptes.db (conception du compte §21.13) et de stats.db, lancée
# en root par shhdrop-sauvegarde.timer sur la machine : le serveur Go n'a aucune sortie pour elle.
#
# Dans l'ordre :
#   1. copie cohérente (« sqlite3 .backup ») sous le compte 65532, dans <SHH_DATA_ROOT>/sauvegarde/ :
#      le clair ne quitte jamais le volume chiffré ;
#   2. PRAGMA integrity_check ; clés de jetons et demandes retirées de la copie ;
#   3. chiffrement age (X25519) vers la clé PUBLIQUE de l'exploitant, clair effacé aussitôt ;
#   4. envoi du seul chiffré au stockage objet (écriture seule, autre fournisseur que l'hébergeur).
# Envoyés : comptes-<date>.db.age et stats-<date>.db.age (des totaux seulement). Rien d'autre : ni
# messagerie.db, ni ses fichiers, ni K_serveur, gardée hors ligne (README §12). La rotation de
# 30 jours est la règle de cycle de vie du stockage : le compte ne peut ni lister ni effacer.
#
# Comptes supprimés (README §12.4, §12.5 ; D42-114) : le serveur note chaque compte effacé dans
# <SHH_DATA_ROOT>/data/supprimes/, fichier vide nommé par l'identifiant h du compte, jamais en clair
# hors du volume (c'est aussi l'identifiant WebAuthn de ses passkeys). « sauvegarder.sh supprimes »
# (chaque minute) les envoie en un objet supprimes-<date>.txt.age, chiffré de même, les ajoute à
# <SHH_DATA_ROOT>/comptes-supprimes/liste (root 0600, hors sauvegarde ; jamais vide à sa création :
# sur un volume neuf, restaurer.sh refuse sans les objets du stockage ; lignes de plus de 31 jours
# retirées), puis les retire de la file. Un échec laisse la file intacte ; la sauvegarde quotidienne
# la vide aussi et échoue si l'envoi échoue. restaurer.sh efface de nouveau ces comptes d'une copie.
#
# Usage : sauvegarder.sh (sauvegarde quotidienne) | sauvegarder.sh supprimes (file seulement).
#
# Réglages, dans deploy/.env (ou le fichier désigné par SHH_ENV_FILE, pour les essais) :
#   SHH_DATA_ROOT                 point de montage du volume chiffré (comme deploy.sh)
#   SHH_SAUVEGARDE_DESTINATAIRE   clé publique age de l'exploitant (age1…, X25519)
#   SHH_SAUVEGARDE_URL            préfixe de destination, barre finale comprise :
#                                 https://<seau>.<point d'accès S3>/<dossier>/ (production) ou
#                                 file:///<dossier>/ (essais : test-restauration.sh)
#   SHH_AGE_VERSION               version exacte d'age attendue (« age --version »)
#   SHH_SAUVEGARDE_ACCES          (facultatif) fichier de configuration curl de l'accès en
#                                 écriture seule, root 0600 ; défaut :
#                                 <SHH_DATA_ROOT>/sauvegarde-acces.curl (README §12)
#
# Codes : 0 envoyée (ou rien à faire ; « supprimes » : file vide, envoyée, ou laissée à la sauvegarde
# en cours), 1 échec. La sortie n'a que le nom et la taille du fichier envoyé.
set -euo pipefail
umask 077
export LC_ALL=C

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
die() {
	printf 'sauvegarde : %s\n' "$1" >&2
	exit 1
}

# Chaque passage, réussi ou non, est noté au tableau de bord (D42-71), sans nom ni adresse.
# shellcheck source=deploy/entretien.sh
. "$here/entretien.sh"
ok=${SHH_SAUVEGARDE_OK:-/var/lib/shhdrop-sauvegarde/ok}
debut=$(date +%s)
reussie=false
mode=${1:-}
case $mode in
"") ;;
supprimes) noter=0 ;; # seule la sauvegarde quotidienne est notée au tableau de bord
*) die "usage : sauvegarder.sh [supprimes]" ;;
esac
noter_entretien() {
	local r
	[ "${noter:-1}" = 1 ] || return 0
	r=$(cat "$ok" 2>/dev/null || true)
	[[ $r =~ ^[0-9]{1,12}$ ]] || r=0
	entretien_ecrire sauvegarde "{\"ecrit\":$(date +%s),\"tentative\":$debut,\"reussie\":$reussie,\"derniere_reussite\":$r}" || true
}
trap noter_entretien EXIT

env_file=${SHH_ENV_FILE:-$here/.env}
[ -f "$env_file" ] || die "$env_file absent"
# Lu en NOM=valeur, jamais exécuté (lire-env.sh le refuse s'il n'est pas à root ou modifiable par
# d'autres) ; ses variables sont exportées.
# shellcheck source=deploy/lire-env.sh
. "$here/lire-env.sh"
lire_env "$env_file" 1 || die "$env_file refusé (voir ci-dessus)"

root=${SHH_DATA_ROOT:-}
dest=${SHH_SAUVEGARDE_DESTINATAIRE:-}
url=${SHH_SAUVEGARDE_URL:-}
version=${SHH_AGE_VERSION:-}
[[ $root =~ ^/[A-Za-z0-9/._-]+$ ]] || die "SHH_DATA_ROOT manquant ou invalide (chemin absolu, [A-Za-z0-9/._-])"
file=$root/data/supprimes
if [ "$mode" = supprimes ] && [ -z "$(find "$file" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]; then
	exit 0
fi
[[ $dest =~ ^age1[02-9ac-hj-np-z]{58}$ ]] ||
	die "SHH_SAUVEGARDE_DESTINATAIRE manquant ou invalide (clé publique age X25519 : age1…)"
case $url in
https://?*/ | file:///?*/) ;;
*) die "SHH_SAUVEGARDE_URL invalide : https://…/ (ou file:///…/ pour les essais), barre finale comprise" ;;
esac
[[ $url =~ ^[A-Za-z0-9:/._~%-]+$ ]] || die "SHH_SAUVEGARDE_URL : caractère non permis"
# verifier_acces <fichier> : accès au stockage, lu par « curl -K » (qui accepte toute option) :
# fichier ordinaire, au compte qui lance, droits 0600 ou 0400.
verifier_acces() {
	local f=$1 u m
	[ ! -L "$f" ] || die "$f : lien symbolique refusé (accès au stockage : fichier ordinaire attendu)"
	[ -e "$f" ] || die "$f absent (accès au stockage, README §12)"
	[ -f "$f" ] || die "$f : fichier ordinaire attendu (accès au stockage)"
	read -r u m < <(stat -c '%u %a' -- "$f") || die "$f : illisible"
	[ "$u" = "$(id -u)" ] || die "$f : propriétaire $u refusé ($(id -un) attendu : chown root:root $f)"
	[[ $m =~ ^[46]00$ ]] || die "$f : droits 0$m refusés (0600 attendus : chmod 0600 $f)"
}
case $url in https://*) acces=${SHH_SAUVEGARDE_ACCES:-$root/sauvegarde-acces.curl} && verifier_acces "$acces" ;; esac
[ -n "$version" ] || die "SHH_AGE_VERSION manquant (version exacte d'age, README §12)"
for c in age sqlite3 curl findmnt mountpoint flock; do
	command -v "$c" >/dev/null || die "$c introuvable"
done
v=$(age --version)
[ "${v#v}" = "${version#v}" ] || die "age $v installé, $version attendu (SHH_AGE_VERSION)"

# --- Le clair temporaire reste sur le volume chiffré ----------------------------------------
mountpoint -q "$root" || die "$root n'est pas un point de montage : volume chiffré non monté ?"
tmp=$root/sauvegarde
cible=$(findmnt -no TARGET -T "$root")
[ -d "$tmp" ] && [ ! -L "$tmp" ] ||
	die "$tmp absent (install -d -o 65532 -g 65532 -m 0700 $tmp, README §12)"
[ "$(findmnt -no TARGET -T "$tmp")" = "$cible" ] && [ "$(stat -c %d "$tmp")" = "$(stat -c %d "$root")" ] ||
	die "$tmp n'est pas sur le volume chiffré $root : refus (le clair n'en sort jamais)"

# Fichiers temporaires de SQLite (VACUUM réécrit toute la copie) : sur le volume chiffré aussi.
export SQLITE_TMPDIR=$tmp

# Une seule sauvegarde à la fois ; restes d'un passage interrompu (clair compris) effacés.
exec 9<"$tmp"
# Une autre sauvegarde en cours : c'est elle qui notera son résultat (et videra la file).
if ! flock -n 9; then
	[ "$mode" != supprimes ] || exit 0
	noter=0
	die "une sauvegarde est déjà en cours"
fi
# Liste des comptes supprimés : dossier root 0700 sur le volume chiffré, jamais un lien.
sup=$root/comptes-supprimes
[ ! -L "$sup" ] || die "$sup : lien symbolique refusé"
[ -d "$sup" ] || mkdir -m 0700 -- "$sup" || die "$sup : création impossible"
[ "$(findmnt -no TARGET -T "$sup")" = "$cible" ] || die "$sup n'est pas sur le volume chiffré $root : refus"
rm -f -- "$sup/presents" "$sup/presents.nouveau" "$sup/liste.nouvelle" "$sup/envoi" "$sup/envoi.age"
find "$tmp" -mindepth 1 -maxdepth 1 \( -name 'comptes-*' -o -name 'stats-*' -o -name 'etilqs_*' \) -exec rm -f -- {} + 2>/dev/null || true
stamp=$(date -u +%Y-%m-%dT%H%M%SZ)
clair="" chiffre=""
effacer_clair() { [ -z "$clair" ] || rm -f -- "$clair" "$clair-journal" "$clair-wal" "$clair-shm"; }

# retirer_tables <table…> : vide ces tables de la copie, sans page libre qui garde leurs octets
# (secure_delete, VACUUM), et le vérifie. Tables absentes d'une base ancienne : sautées.
retirer_tables() {
	local t n q="" maj=""
	for t in "$@"; do
		if [ "$("${as_owner[@]}" sqlite3 -bail "$clair" "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name='$t';")" = 1 ]; then
			q+="DELETE FROM $t; "
		fi
	done
	[ -n "$q" ] || return 0
	# Permis d'identité signés : sans leur clé, retirée aussi, ils ne valent plus rien ; la base rétablie en signe d'autres.
	if [ "$("${as_owner[@]}" sqlite3 -bail "$clair" "SELECT count(*) FROM pragma_table_info('comptes') WHERE name='permis';")" = 1 ]; then
		maj="UPDATE comptes SET permis=0, permis_demandes=NULL, permis_avant=NULL;"
	fi
	"${as_owner[@]}" sqlite3 -bail "$clair" "PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; $maj $q VACUUM;" >/dev/null ||
		die "retrait des tables de la copie impossible : rien n'est envoyé"
	n=$("${as_owner[@]}" sqlite3 -bail "$clair" "${q//DELETE/SELECT count(*)}" | sort -u) || n=
	[ "$n" = 0 ] || die "lignes à retirer encore dans la copie : rien n'est envoyé"
}
trap 'effacer_clair; [ -z "$chiffre" ] || rm -f -- "$chiffre"; noter_entretien' EXIT

# sauver <base> : <base>.db, copiée, vérifiée, chiffrée, envoyée.
sauver() {
	local base=$1 db=$root/data/$1.db
	if [ ! -e "$db" ]; then
		echo "sauvegarde : aucun $base.db (désactivé) : sautée"
		return 0
	fi
	[ -f "$db" ] && [ ! -L "$db" ] && [ "$(findmnt -no TARGET -T "$db")" = "$cible" ] ||
		die "$db : fichier ordinaire sur le volume chiffré attendu"

	# Sous le compte propriétaire : les fichiers -wal et -shm créés restent lisibles par le serveur.
	local owner_uid owner_gid as_owner
	owner_uid=$(stat -c %u "$db")
	owner_gid=$(stat -c %g "$db")
	as_owner=()
	if [ "$(id -u)" = 0 ] && [ "$owner_uid" != 0 ]; then
		command -v setpriv >/dev/null || die "setpriv introuvable (util-linux)"
		as_owner=(setpriv --reuid="$owner_uid" --regid="$owner_gid" --clear-groups --)
	fi

	clair=$tmp/$base-$stamp.db
	chiffre=$clair.age
	local nom=${chiffre##*/} integre tables n taille

	# 1. Copie cohérente (API de sauvegarde de SQLite). Lecture ouverte avant : sans elle, chaque écriture du
	# serveur la ferait recommencer, et elle ne finirait jamais.
	"${as_owner[@]}" sqlite3 -bail "$db" ".timeout 10000" "BEGIN; SELECT count(*) FROM sqlite_schema;" ".backup '$clair'" >/dev/null ||
		die "copie de $base.db impossible"

	# 2. Intégrité et bonne base ; stats.db n'a que ses deux tables de nombres entiers (même contrôle
	# dans restaurer.sh).
	integre=$("${as_owner[@]}" sqlite3 -bail "$clair" "PRAGMA integrity_check;") || integre=
	[ "$integre" = ok ] || die "copie de $base.db abîmée (integrity_check) : rien n'est envoyé"
	if [ "$base" = stats ]; then
		tables="SELECT (SELECT group_concat(name) FROM (SELECT name FROM sqlite_schema ORDER BY name)) = 'jours,mois'
			AND NOT EXISTS (SELECT 1 FROM sqlite_schema m, pragma_table_info(m.name) c WHERE c.type <> 'INTEGER');"
	else
		tables="SELECT count(*) = 3 FROM sqlite_schema WHERE type='table' AND name IN ('comptes','sessions','bannis');"
	fi
	n=$("${as_owner[@]}" sqlite3 -bail "$clair" "$tables") || n=
	[ "$n" = 1 ] || die "copie de $base.db sans les tables attendues : rien n'est envoyé"

	# 2 bis. Retirés de la copie : clés privées des jetons de l'annuaire (volées, elles signeraient
	# des jetons), demandes de contact (une demande effacée par l'appareil n'y survit pas), gestes
	# demandés depuis le site, signalements, contestations, captures, messages « Nous contacter » et Moments publics. Les blocages restent.
	retirer_tables annuaire_cles demandes attentes signalements contestations moments signalements_moments permis_rendus dossiers messages_dossier captures

	# 3. Chiffrement, puis effacement du clair.
	age -r "$dest" -o "$chiffre" "$clair" || die "chiffrement par age impossible"
	effacer_clair
	[ "$(head -c 22 "$chiffre")" = "age-encryption.org/v1" ] || die "fichier chiffré inattendu (en-tête age absent)"
	taille=$(stat -c %s "$chiffre")

	# 4. Envoi du seul chiffré.
	envoyer "$chiffre" "$nom" 3600
	printf 'sauvegarde envoyée : %s (%s octets)\n' "$nom" "$taille"
	rm -f -- "$chiffre"
	chiffre=
}

# envoyer <fichier> <nom> <délai max en s> : dépôt sous $url<nom>, repris après 60 s de blocage.
# Identifiants dans le fichier de configuration curl, invisibles dans la liste des processus.
envoyer() {
	local args
	args=(-sS --fail --connect-timeout 15 --speed-limit 1 --speed-time 60 --max-time "$3" --retry 3 --retry-delay 30 -o /dev/null -T "$1")
	case $url in
	https://*)
		verifier_acces "$acces"
		args+=(--proto "=https" --proto-redir "=https" -K "$acces")
		;;
	file://*) args+=(--proto "=file") ;;
	esac
	curl "${args[@]}" "$url$2" || die "envoi de $2 impossible"
}

# envoyer_supprimes : envoie la file en un objet, l'ajoute à la liste locale, puis vide ce qui est
# parti. Un nom inattendu arrête tout.
envoyer_supprimes() {
	local f n noms=()
	[ -d "$file" ] && [ ! -L "$file" ] || return 0
	for f in "$file"/*; do
		[ -e "$f" ] || continue
		n=${f##*/}
		[[ $n =~ ^[0-9a-f]{32}$ ]] && [ -f "$f" ] && [ ! -L "$f" ] ||
			die "file des comptes supprimés : $n inattendu (fichier vide nommé par 32 chiffres hexadécimaux)"
		noms+=("$n")
	done
	[ ${#noms[@]} -gt 0 ] || return 0
	printf '%s\n' "${noms[@]^^}" | sed "s/^/$stamp /" >"$sup/envoi" || die "liste des comptes supprimés : écriture impossible"
	age -r "$dest" -o "$sup/envoi.age" "$sup/envoi" || die "chiffrement de la liste des comptes supprimés impossible"
	envoyer "$sup/envoi.age" "supprimes-$stamp.txt.age" 600
	# Écrite à part puis renommée : une ligne coupée ferait refuser toute restauration.
	[ -f "$sup/liste" ] || : >"$sup/liste"
	if ! cat -- "$sup/liste" "$sup/envoi" >"$sup/liste.nouvelle" || ! sync -- "$sup/liste.nouvelle" ||
		! mv -f -- "$sup/liste.nouvelle" "$sup/liste"; then
		die "liste des comptes supprimés : écriture impossible"
	fi
	rm -f -- "$sup/envoi" "$sup/envoi.age"
	for n in "${noms[@]}"; do rm -f -- "${file:?}/$n"; done
	printf 'comptes supprimés envoyés : %s\n' "${#noms[@]}"
}

if [ "$mode" = supprimes ]; then
	envoyer_supprimes
	exit 0
fi
sauver comptes
envoyer_supprimes
# Lignes de la liste locale de plus de 31 jours retirées (la plus vieille copie a 30 jours).
if [ -f "$sup/liste" ]; then
	awk -v s="$(date -u -d '31 days ago' +%Y-%m-%dT%H%M%SZ)" '$1 >= s' "$sup/liste" >"$sup/liste.nouvelle" ||
		die "liste des comptes supprimés : tri impossible"
	mv -f -- "$sup/liste.nouvelle" "$sup/liste" || die "liste des comptes supprimés : écriture impossible"
fi
# Après les comptes et la liste : une panne ici se signale sans les priver de leur copie.
sauver stats
# Réussite datée (heure Unix seulement), lue par alerte.sh : rien depuis 26 h → alerte.
mkdir -p "$(dirname "$ok")"
date +%s >"$ok"
reussie=true
