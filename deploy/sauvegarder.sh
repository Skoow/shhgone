#!/usr/bin/env bash
# Sauvegarde quotidienne chiffrée de comptes.db et de paiements.db (conception du compte §21.13 ;
# conception du paiement §5.1 : perdre paiements.db perdrait les pass payés).
# Lancée par le minuteur systemd deploy/systemd/shhdrop-sauvegarde.timer, en root, sur la
# machine (jamais dans le conteneur : le serveur Go n'a aucune sortie de plus pour elle).
#
# Ce qu'elle fait, dans l'ordre :
#   pour chaque base présente (comptes.db, puis paiements.db ; une base absente est sautée) :
#   1. copie cohérente de la base (« sqlite3 .backup », serveur en marche ou non), faite
#      sous le compte propriétaire de la base (65532), dans <SHH_DATA_ROOT>/sauvegarde/ : le
#      clair temporaire ne quitte jamais le volume chiffré (refus sinon) ;
#   2. PRAGMA integrity_check de la copie (une copie abîmée n'est pas envoyée) ; pour
#      paiements.db, les clés privées d'émission des jetons sont retirées de la copie ;
#   3. chiffrement par age (format age-encryption.org/v1, X25519) vers la clé PUBLIQUE de
#      l'exploitant ; le clair est effacé aussitôt après ;
#   4. envoi du seul chiffré au stockage objet (compte en écriture seule, chez un autre
#      fournisseur que l'hébergeur), puis effacement du chiffré local.
# Chaque base part dans son propre fichier : comptes-<date>.db.age, paiements-<date>.db.age.
# Rien d'autre n'est sauvegardé : ni shares.db, ni messagerie.db, ni stats.db, ni partages, ni
# salons, ni la clé du serveur
# (K_serveur), qui se garde à part, hors ligne (README §12). La rotation (30 jours, README §12) est
# la règle de cycle de vie du stockage, pas ce script : le compte en écriture seule ne peut ni
# lister ni effacer.
#
# Comptes supprimés (README §12.4, §12.5 ; D42-114) : le serveur note chaque compte qu'il efface
# (suppression, bannissement, inactivité) dans <SHH_DATA_ROOT>/data/supprimes/, un fichier vide
# nommé par l'identifiant h du compte (16 octets tirés au hasard, jamais réutilisés ; c'est aussi
# l'identifiant WebAuthn de ses passkeys, connu des appareils et des gestionnaires de passkeys
# avec le pseudo : jamais en clair hors du volume). « sauvegarder.sh supprimes » (minuteur
# shhdrop-supprimes.timer, chaque minute) les envoie, datés de l'envoi, en un objet
# supprimes-<date>.txt.age chiffré par age vers la même clé publique que les copies, au même
# stockage et par le même accès en écriture seule (30 jours, même règle de cycle de vie), les
# ajoute à <SHH_DATA_ROOT>/comptes-supprimes/liste (root 0600, volume chiffré, hors de toute
# sauvegarde ; créée au premier envoi, jamais vide à sa création : sur un volume neuf, restaurer.sh
# refuse sans les objets du stockage ; lignes de plus de 31 jours retirées par la sauvegarde
# quotidienne), puis les
# retire de la file. Un échec laisse la file intacte : le passage suivant la reprend ; la
# sauvegarde quotidienne la vide aussi, et échoue (alerte après 26 h) si l'envoi échoue.
# restaurer.sh efface ces comptes de nouveau d'une copie restaurée.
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
# Codes de sortie : 0 sauvegardes envoyées (ou rien à sauvegarder : compte et paiement
# désactivés ; « supprimes » : file vide, envoyée, ou sauvegarde en cours qui s'en charge), 1 échec.
# La sortie ne contient ni clé, ni adresse, ni contenu : le nom du fichier envoyé et sa taille.
set -euo pipefail
umask 077
export LC_ALL=C

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
die() {
	printf 'sauvegarde : %s\n' "$1" >&2
	exit 1
}

# Tableau de bord (D42-71, deploy/entretien.sh) : chaque passage, réussi ou non, est noté à sa
# sortie (heure de l'essai, réussite, dernière réussite) ; jamais de nom de fichier ni d'adresse.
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
# Lu en NOM=valeur, jamais exécuté (lire-env.sh : refusé s'il n'est pas à root ou modifiable par
# d'autres) ; ses variables sont exportées, comme avant.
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
# verifier_acces <fichier> : fichier d'accès au stockage (configuration curl, lue par « curl -K » :
# identifiants, et toute option de curl) ; même règle que lire-env.sh pour .env, plus stricte sur
# la lecture : fichier ordinaire (pas un lien), au compte qui lance (root), droits 0600 ou 0400.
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
find "$tmp" -mindepth 1 -maxdepth 1 \( -name 'comptes-*' -o -name 'paiements-*' \) -exec rm -f -- {} + 2>/dev/null || true
stamp=$(date -u +%Y-%m-%dT%H%M%SZ)
clair="" chiffre=""
effacer_clair() { [ -z "$clair" ] || rm -f -- "$clair" "$clair-journal" "$clair-wal" "$clair-shm"; }

# retirer_table <table> <quoi> : vide la table de la copie $clair (sous as_owner de sauver), sans
# page libre qui garde ses octets (secure_delete, VACUUM), et le vérifie.
retirer_table() {
	local n
	"${as_owner[@]}" sqlite3 -bail "$clair" "PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; DELETE FROM $1; VACUUM;" >/dev/null ||
		die "retrait des $2 de la copie impossible : rien n'est envoyé"
	n=$("${as_owner[@]}" sqlite3 -bail "$clair" "SELECT count(*) FROM $1;") || n=
	[ "$n" = 0 ] || die "$2 encore dans la copie : rien n'est envoyé"
}
trap 'effacer_clair; [ -z "$chiffre" ] || rm -f -- "$chiffre"; noter_entretien' EXIT

# sauver <base> <table> <table> <table> : une base, ses trois tables attendues.
sauver() {
	local base=$1 db=$root/data/$1.db
	if [ ! -e "$db" ]; then
		echo "sauvegarde : aucun $base.db (désactivé) : sautée"
		return 0
	fi
	[ -f "$db" ] && [ ! -L "$db" ] && [ "$(findmnt -no TARGET -T "$db")" = "$cible" ] ||
		die "$db : fichier ordinaire sur le volume chiffré attendu"

	# SQLite sous le compte propriétaire de la base : ses fichiers -wal et -shm, s'il les crée
	# (serveur arrêté), restent lisibles par le serveur.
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
	local nom=${chiffre##*/} integre n taille

	# 1. Copie cohérente (API de sauvegarde de SQLite ; attend au plus 10 s une écriture en cours).
	"${as_owner[@]}" sqlite3 -bail "$db" ".timeout 10000" ".backup '$clair'" ||
		die "copie de $base.db impossible"

	# 2. Intégrité, et c'est bien la base attendue (ses trois tables).
	integre=$("${as_owner[@]}" sqlite3 -bail "$clair" "PRAGMA integrity_check;") || integre=
	[ "$integre" = ok ] || die "copie de $base.db abîmée (integrity_check) : rien n'est envoyé"
	n=$("${as_owner[@]}" sqlite3 -bail "$clair" \
		"SELECT count(*) FROM sqlite_schema WHERE type='table' AND name IN ('$2','$3','$4');") || n=
	[ "$n" = 3 ] || die "copie de $base.db sans les tables $2, $3 et $4 : rien n'est envoyé"

	# 2 bis. paiements.db : clés privées d'émission des jetons retirées de la copie (jamais dans
	# une sauvegarde : une copie volée ne doit pas permettre de signer des jetons ; les clés du
	# jour et des 7 jours publiés d'avance (JoursAvance), offres et appels, y seraient ; la
	# restauration les retire de toute façon, S9). VACUUM : aucune
	# page libre ne garde leurs octets.
	if [ "$base" = paiements ]; then
		retirer_table cles_jetons "clés de jetons"
		if [ "$("${as_owner[@]}" sqlite3 -bail "$clair" "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name='cles_appel';")" = 1 ]; then
			retirer_table cles_appel "clés de jetons d'appel"
		fi
	fi

	# 2 ter. comptes.db : clés privées des jetons de l'annuaire retirées de la copie (même règle
	# que 2 bis) ; demandes de contact scellées aussi (jamais dans une sauvegarde : une demande
	# effacée par l'appareil n'y survit pas ; perdues à la restauration, README §12.5), et demandes
	# de nouvel appareil en attente.
	if [ "$base" = comptes ]; then
		retirer_table annuaire_cles "clés de jetons de l'annuaire"
		if [ "$("${as_owner[@]}" sqlite3 -bail "$clair" "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name='demandes';")" = 1 ]; then
			retirer_table demandes "demandes de contact"
		fi
		if [ "$("${as_owner[@]}" sqlite3 -bail "$clair" "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name='demandes_appareil';")" = 1 ]; then
			retirer_table demandes_appareil "demandes d'appareil"
		fi
	fi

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

# envoyer <fichier> <nom> <délai max en s> : dépôt au stockage, sous $url<nom> ; un envoi bloqué
# 60 s est repris. Accès https :
# fichier de configuration curl (identifiants hors de la ligne de commande, invisibles dans la
# liste des processus).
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

# envoyer_supprimes : file des comptes effacés par le serveur envoyée en un objet, ajoutée à la
# liste locale, puis vidée de ce qui est parti (en-tête du script). Un nom inattendu arrête tout.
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
	# Liste entière à part, puis renommée : un ajout coupé (disque plein) y laisserait une ligne
	# mal formée, et restaurer.sh refuserait toute restauration.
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
sauver comptes comptes sessions bannis
sauver paiements passes commandes refs
envoyer_supprimes
# Lignes de la liste locale de plus de 31 jours retirées (la plus vieille copie a 30 jours).
if [ -f "$sup/liste" ]; then
	awk -v s="$(date -u -d '31 days ago' +%Y-%m-%dT%H%M%SZ)" '$1 >= s' "$sup/liste" >"$sup/liste.nouvelle" ||
		die "liste des comptes supprimés : tri impossible"
	mv -f -- "$sup/liste.nouvelle" "$sup/liste" || die "liste des comptes supprimés : écriture impossible"
fi
# Réussite datée (heure Unix seulement), lue par alerte.sh : rien depuis 26 h → alerte.
mkdir -p "$(dirname "$ok")"
date +%s >"$ok"
reussie=true
