#!/usr/bin/env bash
# Empreinte du serveur sain, vérifiée chaque nuit (décision du propriétaire du 28 novembre ;
# README, « Intégrité du serveur »). Lancé par systemd/shhdrop-integrite.timer (verifier), et
# par deploy.sh, preprod.sh, secret.sh et admin-jeton.sh après un changement légitime (refaire).
#
#   deploy/integrite.sh verifier           contrôle de la nuit ; e-mail « URGENT intégrité » si
#                                          quelque chose a changé (chemins seulement)
#   deploy/integrite.sh verifier --sans-courriel
#                                          idem, sans e-mail (urgence.sh, qui affiche la liste)
#   deploy/integrite.sh refaire [raison]   nouvelle base après une mise à jour légitime ; liste
#                                          acceptée affichée (sans e-mail : bilan du lundi)
#   deploy/integrite.sh refaire --attendu <fichier> [raison]
#                                          idem, mais refusé (rien n'est écrit) si une différence
#                                          du moment n'est ni dans <fichier> (lignes « <quoi> :
#                                          <chemin> », celles affichées avant « oui » par
#                                          urgence.sh) ni le contenu d'un paquet officiel
#   deploy/integrite.sh empreinte          affiche l'empreinte de la base en service
#
# Ce qui est contrôlé :
#   1. fichiers des paquets Debian : « dpkg --verify » (sommes des paquets officiels ; un fichier
#      remplacé par une mise à jour redevient conforme). Les fichiers de configuration (« c »)
#      sont laissés à AIDE. Un écart déjà présent à la base (rare : fichier qu'un paquet réécrit
#      lui-même) est accepté, avec l'empreinte du fichier, et dit à l'écran quand la base est
#      refaite ;
#   2. AIDE (paquet Debian), limité à ce que les paquets ne couvrent pas : une partie de /etc
#      (SSH, sudo, systemd, Docker, APT, cron, comptes, PAM, chargeur, sysctl, /etc/shhdrop…),
#      ~/.ssh et fichiers de démarrage du shell des comptes, crontabs, /usr/local, /opt (dont la
#      copie du dépôt, hors objets de git), binaires et unités système hors paquets (présence et
#      droits seulement : leur contenu est celui de dpkg --verify), et, volume chiffré monté, ses
#      dossiers et ses secrets (droits, taille et dates, jamais d'empreinte ni la valeur). Un
#      fichier changé ou ajouté dont le contenu est exactement celui d'un paquet officiel (mise à
#      jour automatique), un lien d'un paquet installé ou mis à jour depuis la base (dpkg.log), ou
#      un fichier retiré par dpkg, est accepté : la base est alors mise à jour seule (dite dans le
#      bilan du lundi, sans e-mail). Tout le reste est une différence ;
#   3. bases de données (pas leur contenu, qui change sans cesse) : propriétaire, droits,
#      version du schéma (en-tête du fichier, lu sans ouvrir SQLite : aucun verrou) égale à celle
#      du code installé, et aucun autre programme que le serveur (ou la sauvegarde) qui les a
#      ouvertes en écriture ;
#   4. conteneurs en marche (serveur, Caddy, relais) = image signée vérifiée par deploy.sh
#      (deploy/.release) ; aucun autre conteneur ;
#   5. conformité : SFTP coupé, alerte de connexion SSH en place, journaux sans adresse IP
#      (journaux.sh, comme deploy.sh).
#
# Jamais dans un e-mail, une sortie ou l'état : le contenu d'un fichier, une empreinte d'un
# fichier, une adresse IP. Le rapport d'AIDE (qui contient des empreintes) reste en mémoire.
# Pièges (deploy/pieges.sh, conception 2026-12-08 §9) : le chemin d'un piège est remplacé par
# « piège n°k » (rang dans /etc/shhdrop/pieges) et celui de leur liste par « liste des pièges »,
# dans tout ce qui s'affiche ou s'envoie (la configuration d'AIDE ne les nomme pas). Pendant que
# ce script tient son verrou, le drapeau <état>/integrite-en-cours dit à pieges.sh d'ignorer les
# ouvertures (AIDE lit aussi les pièges).
# État (aucun chemin) : /var/lib/shhdrop-integrite/etat, lu par alerte.sh pour le bilan du lundi ;
# dernier-ok (heure du dernier contrôle propre), lu par urgence.sh enquete (début de la fenêtre).
# Configuration d'auditd (/etc/audit : auditd.conf, rules.d) comprise dans la base, sauf
# audit.rules et audit.rules.prev (générés par augenrules depuis rules.d) ; son journal (tmpfs
# /run/shhdrop-audit) n'en est pas, comme tout /run.
#
# Essais (deploy/test-integrite.sh) : SHH_INTEGRITE_RACINE (préfixe de tous les chemins lus),
# SHH_INTEGRITE_ETAT, SHH_INTEGRITE_MAINTENANT, SHH_INTEGRITE_AIDE (binaire),
# SHH_INTEGRITE_DPKG_VERIFY, SHH_INTEGRITE_SSHD_T, SHH_INTEGRITE_DOCKER, SHH_INTEGRITE_MONTE
# (« oui »/« non »), SHH_INTEGRITE_PROC ; SHH_PIEGES_LISTE (liste des pièges, chemins avec la
# racine) ; SHH_ENV_FILE ; SHH_COURRIEL_ENVOI (courriel.sh).
set -euo pipefail
export LC_ALL=C
umask 077
here=$(cd "$(dirname "$0")" && pwd)
depot=$(cd "$here/.." && pwd)
die() {
	printf 'intégrité : %s\n' "$*" >&2
	exit 1
}
usage() {
	printf 'usage: integrite.sh verifier [--sans-courriel] | refaire [--attendu <fichier>] [raison] | empreinte\n' >&2
	exit 2
}
[ $# -ge 1 ] || usage
cmd=$1
shift

r=${SHH_INTEGRITE_RACINE:-}
etat=${SHH_INTEGRITE_ETAT:-/var/lib/shhdrop-integrite}
confdir=$r/etc/shhdrop
pieges_liste=${SHH_PIEGES_LISTE:-$r/etc/shhdrop/pieges}
now=${SHH_INTEGRITE_MAINTENANT:-$(date +%s)}
aide_bin=${SHH_INTEGRITE_AIDE:-aide}
# Compte du serveur (propriétaire des bases) ; changé seulement par les essais.
compte=${SHH_INTEGRITE_COMPTE:-65532:65532}

env_file=${SHH_ENV_FILE:-$here/.env}
if [ -f "$env_file" ]; then
	# shellcheck source=deploy/lire-env.sh
	. "$here/lire-env.sh"
	lire_env "$env_file" 0 || die "$env_file refusé (voir ci-dessus)"
fi
# shellcheck source=deploy/courriel.sh
. "$here/courriel.sh"
# shellcheck source=deploy/journaux.sh
. "$here/journaux.sh"
donnees=$r${SHH_DATA_ROOT:-/srv/shhdrop}

mkdir -p "$etat"
chmod 0700 "$etat"
exec 8>"$etat/verrou"
flock -w 600 8 || die "un autre contrôle d'intégrité est en cours"
# Drapeau lu par pieges.sh (avec ce verrou) : ses ouvertures des pièges sont ignorées.
: >"$etat/integrite-en-cours"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"; rm -f -- "$etat/integrite-en-cours"' EXIT

# propre <texte> : un chemin ou une ligne sans caractère de contrôle (un nom de fichier choisi
# par un attaquant ne doit rien ajouter à l'e-mail).
propre() { printf '%s' "$1" | tr -c '[:print:]' '?'; }
# propre_raison <texte> : raison tapée par l'exploitant ; caractères de contrôle retirés, accents
# gardés (tr -c '[:print:]' sous LC_ALL=C les changeait en « ?? »).
propre_raison() { printf '%s' "$1" | tr -d '\000-\037\177'; }
# masquer_pieges <texte> : chaque chemin d'un piège devient « piège n°k » (k : numéro de ligne
# dans la liste, une ligne vide compte, comme pieges.sh), celui de leur liste « liste des
# pièges », et une ligne qui finit par « : <dossier exact d'un piège> » finit par « dossier d'un
# piège » (liste de pieges.sh, chemins avec la racine des essais).
masquer_pieges() {
	local t=$1 p k=0 l d fin="" sortie="" dossiers=()
	if [ -f "$pieges_liste" ]; then
		while IFS= read -r p || [ -n "$p" ]; do
			k=$((k + 1))
			p=${p#"$r"}
			[ -n "$p" ] || continue
			t=${t//"$p"/piège n°$k}
			dossiers+=("${p%/*}")
		done <"$pieges_liste"
	fi
	t=${t//"${pieges_liste#"$r"}"/liste des pièges}
	if [ ${#dossiers[@]} -gt 0 ]; then
		[[ $t != *$'\n' ]] || fin=$'\n'
		while IFS= read -r l || [ -n "$l" ]; do
			for d in "${dossiers[@]}"; do
				if [ -n "$d" ] && [[ $l == *" : $d" ]]; then l="${l%"$d"}dossier d'un piège"; fi
			done
			sortie+=$l$'\n'
		done <<<"${t%$'\n'}"
		t=${sortie%$'\n'}$fin
	fi
	printf '%s' "$t"
}
# re <chemin> : chemin en expression régulière d'AIDE.
# shellcheck disable=SC2016 # « $ » est un caractère à échapper, pas une variable
re() { printf '%s' "$1" | sed 's/[]*.[\\^$()+?{}|]/\\&/g'; }

# --- Configuration d'AIDE -------------------------------------------------------------------------
entete() { # <nom de la base>
	printf 'database_in=file:%s/%s.db\ndatabase_out=file:%s/%s.db.neuf\ngzip_dbout=no\n' "$etat" "$1" "$etat" "$1"
	if [ -n "$r" ]; then printf 'root_prefix=%s\n' "$r"; fi
	cat <<'EOF'
report_level=list_entries
report_url=stdout
log_level=warning
# Contenu : droits, propriétaire, taille, empreinte, type, cible d'un lien, capacités, attributs
# étendus (xattrs : sans eux, AIDE 0.18.6 ne signale pas des capacités ajoutées, seulement
# « +caps » sur sa sortie d'erreur ; dpkg --verify ne les regarde pas).
Contenu = p+u+g+s+sha256+ftype+l+caps+xattrs
# Presence : sans le contenu (celui des fichiers des paquets est contrôlé par dpkg --verify).
Presence = p+u+g+ftype+l+caps+xattrs
# Dossier : ni taille ni dates (elles changent à chaque fichier ajouté ou retiré).
Dossier = p+u+g+ftype
# Secret : secrets du volume chiffré, sans empreinte (la base est sur le disque système, non
# chiffré : une empreinte permettrait d'y vérifier une supposition, audit du 5 décembre 2026) ;
# une réécriture se voit à la taille, aux dates de modification et de changement, au nœud.
Secret = p+u+g+s+m+c+i+ftype+l+caps+xattrs
EOF
}
arbre() { # <chemin> <règle des fichiers et liens>
	local p
	p=$(re "$1")
	printf '%s f %s\n%s l %s\n%s d Dossier\n' "$p" "$2" "$p" "$2" "$p"
}
fichier() { printf '%s$ f Contenu\n%s$ l Contenu\n' "$(re "$1")" "$(re "$1")"; }

conf_systeme() {
	local d h
	entete systeme
	echo "# /etc : seulement ce qui commande l'accès et le démarrage (le reste change avec les paquets)."
	for d in ssh sudoers.d systemd docker apt cron.d cron.daily cron.hourly cron.weekly cron.monthly \
		pam.d security ld.so.conf.d profile.d sysctl.d modprobe.d modules-load.d shhdrop ufw \
		tmpfiles.d update-motd.d audit alternatives; do
		arbre "/etc/$d" Contenu
	done
	# Règles d'audit GÉNÉRÉES (A2, vague finale) : augenrules (au démarrage d'auditd) réécrit
	# /etc/audit/audit.rules et sa copie .prev depuis rules.d, qui reste contrôlé (comme
	# auditd.conf) ; les règles en service sont comparées par installer-surveillance.sh et
	# alerte.sh (audit-muet). Sinon : fausse différence au premier redémarrage qui charge de
	# nouvelles règles.
	printf '!/etc/audit/audit\\.rules$\n!/etc/audit/audit\\.rules\\.prev$\n'
	for f in sudoers sudo.conf crontab anacrontab passwd shadow group gshadow subuid subgid \
		ld.so.preload ld.so.conf profile bash.bashrc environment sysctl.conf modules hosts \
		nsswitch.conf rc.local; do
		fichier "/etc/$f"
	done
	echo "# Comptes : clés SSH et démarrage du shell (known_hosts exclu : il change à chaque hôte joint)."
	while IFS=: read -r _ _ uid _ _ h _; do
		[ -n "$h" ] && [ "$h" != / ] && [ -d "$r$h" ] || continue
		[[ $uid =~ ^[0-9]+$ ]] || continue
		[ "$uid" = 0 ] || { [ "$uid" -ge 1000 ] && [ "$uid" -lt 65534 ]; } || continue
		arbre "$h/.ssh" Contenu
		printf '!%s/\\.ssh/known_hosts\n' "$(re "$h")"
		for f in .bashrc .profile .bash_profile .bash_login .bash_logout; do fichier "$h/$f"; done
	done <"$r/etc/passwd"
	arbre /var/spool/cron/crontabs Contenu
	echo "# Hors paquets : contenu complet."
	arbre /usr/local Contenu
	arbre /opt Contenu
	# Copie du dépôt : ses objets et références changent à chaque « git fetch » (alerte.sh, une
	# fois par jour) ; ils sont vérifiés par les verrous de deploy.sh (commits signés). Restent
	# contrôlés : les fichiers suivis, .git/config, .git/hooks, .git/HEAD.
	d=$(re "$depot")
	printf '!%s/\\.git/(objects|refs|logs|FETCH_HEAD|ORIG_HEAD|packed-refs|index|COMMIT_EDITMSG|AUTO_MERGE|shallow|lost-found|gc\\.log|gc\\.pid)\n' "$d"
	printf '!%s/deploy/\\.deploy\\.lock$\n' "$d"
	if [[ $depot != /opt/* ]]; then arbre "$depot" Contenu; fi
	echo "# Binaires et unités système : présence et droits (leur contenu : dpkg --verify)."
	arbre /usr/bin Presence
	arbre /usr/sbin Presence
	arbre /usr/lib/systemd/system Presence
}
conf_volume() {
	local v
	v=$(re "${donnees#"$r"}")
	entete volume
	echo "# Volume chiffré : ses dossiers (droits seulement), jamais les données ; ses secrets"
	echo "# (droits, taille et dates, sans empreinte : la valeur n'est jamais dans un rapport)."
	printf '=%s$ Dossier\n=%s/data$ Dossier\n=%s/caddy$ Dossier\n' "$v" "$v" "$v"
	arbre "${donnees#"$r"}/secrets" Secret
}

# aide_lancer <systeme|volume> <--init|--check|--update> : rapport (liste des entrées, gardé en
# mémoire) dans aide_rapport, code d'AIDE dans aide_code (0 rien, 1 à 7 des différences, 14 et plus : erreur).
aide_code=0 aide_rapport=""
aide_lancer() {
	aide_code=0
	aide_rapport=$("$aide_bin" -c "$confdir/integrite-$1.conf" "$2" 2>"$tmp/aide.err") || aide_code=$?
}
# entrees <rapport> : « ajouté|retiré|changé|changé-droits <chemin> » par ligne. « changé-droits » :
# droits, propriétaire, groupe, capacités, ACL, attributs étendus, SELinux ou attributs ext2
# changés (lettres p, u, g, C, A, X, S, E du résumé d'AIDE après le type du fichier), ou un
# attribut apparu ou disparu (+ ou -, après la colonne de la taille) ; jamais pris pour une mise
# à jour officielle (setuid sur un binaire, capacité ajoutée…).
entrees() {
	local s="" l q drapeaux chemin
	while IFS= read -r l; do
		case $l in
		"Added entries:") s=ajouté ;;
		"Removed entries:") s=retiré ;;
		"Changed entries:") s=changé ;;
		"The attributes of"*) s="" ;;
		*)
			if [ -n "$s" ] && [[ $l =~ ^([^/]*):\ (/.*)$ ]]; then
				q=$s drapeaux=${BASH_REMATCH[1]} chemin=${BASH_REMATCH[2]}
				if [ "$s" = changé ] && { [[ ${drapeaux:1} =~ [pugCAXSE] ]] || [[ ${drapeaux:3} =~ [-+] ]]; }; then q=changé-droits; fi
				printf '%s %s\n' "$q" "$chemin"
			fi
			;;
		esac
	done <<<"$1"
}

# compte_ok <entrées lues> : le nombre d'entrées lues est celui du résumé d'AIDE (« Added »,
# « Removed » et « Changed entries: N », rapport d'aide_lancer) ; 0 sans différence (code 0).
# Sinon (rapport d'un format inattendu, entrée illisible) : rend 1, jamais « rien de changé ».
compte_ok() {
	local l total="" lues
	lues=$(grep -c . <<<"$1" || true)
	if [ "$aide_code" -eq 0 ]; then [ "$lues" -eq 0 ]; return; fi
	while IFS= read -r l; do
		if [[ $l =~ ^[[:space:]]+(Added|Removed|Changed)\ entries:[[:space:]]+([0-9]{1,9})$ ]]; then
			total=$((${total:-0} + 10#${BASH_REMATCH[2]}))
		fi
	done <<<"$aide_rapport"
	[ "$total" = "$lues" ]
}

# --- Paquets officiels --------------------------------------------------------------------------
# possedes : chemins installés par un paquet (avec /bin… → /usr/bin… : /usr fusionné) ; sommes :
# « md5  chemin » de chaque fichier ordinaire et de chaque fichier de configuration.
usrmerge() { sed -E 'p; s#^(([0-9a-f]{32}  )?/?)(bin|sbin|lib|lib32|lib64|libx32)/#\1usr/\3/#' | sort -u; }
preparer_paquets() {
	local info=$r/var/lib/dpkg/info
	cat "$info"/*.list 2>/dev/null | usrmerge >"$tmp/possedes" || true
	{
		cat "$info"/*.md5sums 2>/dev/null || true
		# Fichiers de configuration (Conffiles de /var/lib/dpkg/status) : « /etc/x md5 ».
		awk '/^Conffiles:/{c=1; next} /^[^ ]/{c=0} c && $1 ~ /^\// {sub(/^\//, "", $1); print $2 "  " $1}' \
			"$r/var/lib/dpkg/status" 2>/dev/null || true
	} | usrmerge >"$tmp/sommes"
	# Paquets installés ou mis à jour depuis la base (dpkg.log et sa rotation, heure locale). Si
	# l'heure a changé depuis la base, une heure de marge : celle du passage à l'heure d'hiver est
	# écrite deux fois.
	local base
	base=$(tail -n 1 "$etat/journal-base" 2>/dev/null | grep -oE '^[0-9]+' || echo 0)
	if [ "$base" -ge 3600 ] && [ "$(date -d "@$base" +%z)" != "$(date -d "@$now" +%z)" ]; then base=$((base - 3600)); fi
	{ cat "$r/var/log/dpkg.log.1" "$r/var/log/dpkg.log" 2>/dev/null || true; } |
		awk -v base="$(date -d "@$base" '+%F %T')" \
			'($1 " " $2) >= base && ($3 == "install" || $3 == "upgrade") {print $4; sub(/:.*/, "", $4); print $4}' | sort -u >"$tmp/recents"
}
# lien_recent <chemin> <cible> : vrai si un paquet qui installe ce chemin a changé depuis la base. dpkg ne garde
# pas la cible des liens : hors du système (/usr, /etc) ou de /dev/null, ce n'est pas celle d'un paquet.
lien_recent() {
	local l m=$2
	[[ $m == /* ]] || m=${1%/*}/$m
	[[ $(realpath -ms -- "$m") =~ ^(/(usr|etc|bin|sbin|lib|lib64)/|/dev/null$) ]] || return 1
	while IFS= read -r l; do
		l=${l##*/}
		if grep -qxF -- "${l%.list}" "$tmp/recents"; then return 0; fi
	done < <(grep -lxF -e "$1" -e "/${1#/usr/}" "$r"/var/lib/dpkg/info/*.list 2>/dev/null || true)
	return 1
}
# officiel <ajouté|changé|retiré> <chemin> : 0 si le changement vient d'un paquet officiel.
officiel() {
	local quoi=$1 p=$2 f=$r$2 m
	# Droits, propriétaire ou capacités changés : jamais officiel (le contenu seul est comparé
	# aux paquets). Fichier ajouté setuid, setgid ou avec des capacités : jamais non plus.
	[ "$quoi" != changé-droits ] || return 1
	if [ "$quoi" = ajouté ] && { [ -u "$f" ] || [ -g "$f" ] || [ -n "$(getcap "$f" 2>/dev/null)" ]; }; then return 1; fi
	if [ "$quoi" = retiré ]; then
		# Retiré par dpkg : il était installé par un paquet à la base, il ne l'est plus.
		grep -qxF -- "$p" "$etat/paquets-avant" 2>/dev/null && ! grep -qxF -- "$p" "$tmp/possedes"
		return
	fi
	if grep -qxF -- "$p" "$tmp/possedes"; then
		if [ -f "$f" ] && [ ! -L "$f" ]; then
			m=$(md5sum <"$f" | cut -d' ' -f1)
			grep -qxF -- "$m  ${p#/}" "$tmp/sommes"
			return
		fi
		[ ! -L "$f" ] || lien_recent "$p" "$(readlink "$f")"
		return
	fi
	[ -L "$f" ] || return 1
	m=$(readlink "$f")
	# update-alternatives : /usr/bin/x → /etc/alternatives/x → fichier d'un paquet, connu de dpkg.
	if [[ $p == /etc/alternatives/* ]]; then
		grep -qxF -- "$m" "$tmp/possedes" && grep -qxFs -- "$m" "$r"/var/lib/dpkg/alternatives/*
		return
	fi
	[[ $m =~ ^/etc/alternatives/[^/]+$ ]] && grep -qxFs -e "$p" -e "${p#/usr}" "$r"/var/lib/dpkg/alternatives/*
}
dpkg_ecarts() { # lignes de dpkg --verify hors fichiers de configuration, triées
	local s
	if [ -n "${SHH_INTEGRITE_DPKG_VERIFY:-}" ]; then
		s=$(bash -c "$SHH_INTEGRITE_DPKG_VERIFY" 2>/dev/null) || true
	else
		s=$(dpkg --verify 2>/dev/null) || true
	fi
	printf '%s\n' "$s" | grep -vE '^.{9} c /' | grep -E ' /' | sort -u || true
}
# dpkg_empreintes : « empreinte  chemin » des fichiers des lignes de dpkg_ecarts reçues.
dpkg_empreintes() {
	local l p
	while IFS= read -r l; do
		p=/${l#* /}
		if [ -f "$r$p" ]; then printf '%s  %s\n' "$(sha256sum <"$r$p" | cut -d' ' -f1)" "$p"; fi
	done
}
# dpkg_accepte <ligne de dpkg_ecarts> : vrai si l'écart, et le contenu du fichier, sont ceux de la
# base (base d'une version sans dpkg-empreintes : l'écart seul).
dpkg_accepte() {
	grep -qxF -- "$1" "$etat/dpkg-acceptes" 2>/dev/null || return 1
	[ -f "$etat/dpkg-empreintes" ] || return 0
	local e
	e=$(dpkg_empreintes <<<"$1")
	[ -z "$e" ] || grep -qxF -- "$e" "$etat/dpkg-empreintes"
}
dpkg_dire() { printf 'fichier de paquet modifié (dpkg --verify) : %s' "$(propre "/${1#* /}")"; }

# --- Bases de données, conteneurs, conformité ---------------------------------------------------
version_attendue() { # <fichier source> <constante>
	sed -nE "s/^const $2 = ([0-9]+)\$/\\1/p" "$depot/$1" 2>/dev/null | sed -n 1p
}
controle_bases() { # écrit un problème par ligne
	local nom src cst f v attendu ext m
	for nom in comptes:server/internal/compte/base.go:VersionBase messagerie:server/internal/boites/base.go:VersionBase \
		stats:server/internal/historique/historique.go:Version; do
		IFS=: read -r nom src cst <<<"$nom"
		f=$donnees/data/$nom.db
		[ -e "$f" ] || continue
		for ext in "" -wal -shm; do
			[ -e "$f$ext" ] || continue
			m=$(stat -c '%u:%g %a %F' "$f$ext")
			[ "$m" = "$compte 600 regular file" ] || [ "$m" = "$compte 600 regular empty file" ] ||
				echo "base $nom.db$ext : propriétaire ou droits inattendus ($(propre "${m%% regular*}") au lieu de $compte 600)"
		done
		attendu=$(version_attendue "$src" "$cst")
		# Version du schéma : 4 octets (grand-boutiste) à l'octet 60 de l'en-tête de SQLite.
		v=$(od -An -tu1 -j60 -N4 "$f" 2>/dev/null | awk '{print $1*16777216 + $2*65536 + $3*256 + $4}')
		if [ -n "$attendu" ] && [ -n "$v" ] && [ "$v" != "$attendu" ]; then
			# Juste après une migration, l'en-tête peut attendre le vidage du journal (-wal).
			if [ -s "$f-wal" ]; then continue; fi
			echo "base $nom.db : version du schéma $v au lieu de $attendu (code installé)"
		fi
	done
}
controle_ecrivains() {
	# Un seul « find » pour tous les descripteurs (une commande par descripteur remplissait le
	# journal d'audit en mémoire : ~600 commandes par passage, exercice du 8 décembre) ; drapeaux
	# lus par « read » (interne) ; readlink seulement pour les descripteurs ouverts sur une base.
	local proc=${SHH_INTEGRITE_PROC:-$r/proc} d=${donnees#"$r"}/data fd pid cible exe flags l vus=""
	while IFS= read -r fd; do
		pid=${fd%/fd/*}
		cible=$(readlink "$fd" 2>/dev/null) || continue
		case $cible in "$d"/*.db | "$d"/*.db-wal) ;; *) continue ;; esac
		flags=""
		while IFS= read -r l; do
			if [[ $l =~ ^flags:[[:space:]]*([0-7]+)$ ]]; then flags=${BASH_REMATCH[1]}; fi
		done 2>/dev/null <"$pid/fdinfo/${fd##*/}" || true
		[ -n "$flags" ] && [ $((8#$flags & 3)) -ne 0 ] || continue # O_WRONLY ou O_RDWR
		exe=$(readlink "$pid/exe" 2>/dev/null || echo "?")
		case $exe in /shhdrop) continue ;; esac
		# La sauvegarde quotidienne (sqlite3, unité shhdrop-sauvegarde) copie comptes.db et stats.db.
		if [ "${exe##*/}" = sqlite3 ] && grep -q 'shhdrop-sauvegarde' "$pid/cgroup" 2>/dev/null; then continue; fi
		case " $vus " in *" $exe:${cible##*/} "*) continue ;; esac
		vus="$vus $exe:${cible##*/}"
		echo "base ${cible##*/} : ouverte en écriture par un autre programme que le serveur ($(propre "$exe"))"
	done < <(find "$proc"/[0-9]*/fd -mindepth 1 -maxdepth 1 -type l \( -lname "$d/*.db" -o -lname "$d/*.db-wal" \) -print 2>/dev/null || true)
}
image_etat="" # ok, ou la raison de l'écart (sans chemin ni adresse)
controle_images() {
	local docker=${SHH_INTEGRITE_DOCKER:-docker} cur attendue id nom ref img voulu vu=0
	cur=$(cat "$here/.release" 2>/dev/null || true)
	case $cur in
	sha256:*) attendue="ghcr.io/skoow/shhgone@$cur" ;;
	preprod:*) attendue="shhdrop-preprod:${cur#preprod:}" ;;
	*)
		image_etat="aucune version installée"
		return 0
		;;
	esac
	image_etat=ok
	for id in $("$docker" ps -q 2>/dev/null); do
		read -r nom ref img < <("$docker" inspect -f '{{.Name}} {{.Config.Image}} {{.Image}}' "$id" 2>/dev/null) || continue
		nom=${nom#/}
		if [ "$ref" != "$attendue" ]; then
			echo "conteneur $(propre "$nom") : image $(propre "$ref") inattendue (pas la version vérifiée par deploy.sh)"
			image_etat="conteneur inattendu"
			continue
		fi
		voulu=$("$docker" image inspect -f '{{.Id}}' "$ref" 2>/dev/null || true)
		if [ -z "$voulu" ] || [ "$img" != "$voulu" ]; then
			echo "conteneur $(propre "$nom") : ne tourne pas sur l'image $(propre "$ref") (empreinte différente)"
			image_etat="empreinte différente"
		fi
		if [ "$ref" = "$attendue" ] && [[ $nom =~ ^shhdrop-shhdrop-[0-9]+$ ]]; then vu=1; fi
	done
	if [ "$vu" = 0 ] && [ "$image_etat" = ok ]; then image_etat="serveur arrêté"; fi
}
controle_conformite() {
	local sshd_t pam=$r/etc/pam.d/sshd
	if [ -n "${SHH_INTEGRITE_SSHD_T:-}" ]; then
		sshd_t=$(bash -c "$SHH_INTEGRITE_SSHD_T" 2>/dev/null) || sshd_t=
	else
		sshd_t=$(PATH=$PATH:/usr/sbin sshd -T 2>/dev/null) || sshd_t=
	fi
	if [ -z "$sshd_t" ]; then
		echo "conformité : configuration de sshd illisible (sshd -T)"
	elif grep -qiE '^subsystem[[:space:]]+sftp' <<<"$sshd_t"; then
		echo "conformité : SFTP (et scp) de nouveau ouvert dans sshd (Subsystem sftp)"
	fi
	grep -qE '^[[:space:]]*session[[:space:]]+optional[[:space:]]+pam_exec\.so[[:space:]].*ssh-connexion\.sh' "$pam" 2>/dev/null ||
		echo "conformité : alerte de connexion SSH absente de /etc/pam.d/sshd"
	if grep -qE '^[[:space:]]*[^#].*user_readenv=1' "$pam" 2>/dev/null; then
		echo "conformité : /etc/pam.d/sshd lit l'environnement des comptes (user_readenv=1)"
	fi
	local pbs
	if ! pbs=$(controle_journaux "$r" "${sshd_t:-absent}"); then
		while IFS= read -r l; do printf 'conformité : %s\n' "$l"; done <<<"$pbs"
	fi
}

# --- Empreinte de la base, état -----------------------------------------------------------------
empreinte() {
	local f
	for f in "$etat/systeme.db" "$etat/volume.db" "$confdir/integrite-systeme.conf" "$confdir/integrite-volume.conf" \
		"$etat/dpkg-acceptes" "$etat/dpkg-empreintes" "$etat/paquets-avant"; do
		# « if » et non « && » : un dernier fichier absent (aucune base, dossier d'état effacé)
		# ne doit pas rendre 1, ce qui arrêtait verifier (set -e) avant l'URGENT.
		if [ -f "$f" ]; then sha256sum <"$f" | cut -d' ' -f1; fi
	done | sha256sum | cut -c1-16 | sed -E 's/(....)(....)(....)(....)/\1-\2-\3-\4/'
}
n_paquets=0 n_ecarts=0
# ecrire_etat <resultat> <volume> [--sans-courriel] : avec --sans-courriel (contrôle lancé par
# deploy.sh, pieges.sh poser ou urgence.sh : liste affichée à l'écran, aucun e-mail), la ligne
# « courriel=non » dit à alerte.sh qu'aucun e-mail n'est parti : ni URGENT de sa part, ni
# « déjà envoyé » (I2). Le contrôle de la nuit (sans l'option) envoie son URGENT lui-même.
ecrire_etat() {
	{
		printf 'resultat=%s\ndate=%s\nbase=%s\nimage=%s\nvolume=%s\npaquets=%s\necarts=%s\n' "$1" "$now" "$(empreinte)" "$image_etat" "$2" "$n_paquets" "$n_ecarts"
		if [ "${3:-}" = --sans-courriel ]; then printf 'courriel=non\n'; fi
	} >"$etat/etat.neuf"
	mv -f "$etat/etat.neuf" "$etat/etat"
	# Dernier contrôle propre (heure Unix) : début de la fenêtre de « urgence.sh enquete », gardé
	# quand un contrôle suivant trouve des différences.
	if [ "$1" = ok ]; then printf '%s\n' "$now" >"$etat/dernier-ok"; fi
}
journal_base() { # <ancienne> <nouvelle> <raison>
	printf '%s %s %s %s\n' "$now" "$1" "$2" "$(propre_raison "$3")" >>"$etat/journal-base"
}
volume_monte() {
	if [ -n "${SHH_INTEGRITE_MONTE:-}" ]; then [ "$SHH_INTEGRITE_MONTE" = oui ]; else mountpoint -q "$donnees"; fi
}
installee() { command -v "$aide_bin" >/dev/null 2>&1 && [ -f "$etat/systeme.db" ]; }
# jamais_posee : aucune base n'a jamais été posée ici (ni base, ni journal des bases, ni
# configuration d'AIDE). Même règle que integrite_jamais_posee (commun.sh).
jamais_posee() { [ ! -e "$etat/systeme.db" ] && [ ! -e "$etat/journal-base" ] && [ ! -e "$confdir/integrite-systeme.conf" ]; }

# --- refaire ------------------------------------------------------------------------------------
# lister_refaire <systeme|volume> : ajoute les différences du moment à liste (affichée, 200 au plus)
# et à tout (complète) ; rend 1 si la liste ne peut pas être lue.
lister_refaire() {
	local ents q p
	aide_lancer "$1" --check
	[ "$aide_code" -lt 14 ] || return 1
	ents=$(entrees "$aide_rapport") || return 1
	compte_ok "$ents" || return 1
	while read -r q p; do
		[ -n "$p" ] || continue
		if [ "$n" -lt 200 ]; then liste+="- $q : $(propre "$p")"$'\n'; fi
		tout+="$1 $q $p"$'\n'
		n=$((n + 1))
	done <<<"$ents"
}
refaire() { # <fichier attendu ou vide> [raison]
	local attendu=$1 raison=${2:-mise à jour} avant apres volume=vérifié liste="" n=0 p tout="" hors=""
	command -v "$aide_bin" >/dev/null 2>&1 || die "AIDE absent (apt-get install aide ; deploy.sh l'installe)"
	avant=$(installee && empreinte || echo aucune)
	# Ce qui a changé depuis l'ancienne base (accepté par cette nouvelle base) : chemins seulement.
	# Liste illisible (AIDE en erreur, lecture des entrées en échec, différences annoncées sans
	# aucune entrée lue) : arrêt avant d'écrire ou de remplacer quoi que ce soit.
	if installee; then
		lister_refaire systeme || die "liste des changements illisible (base du système, AIDE code $aide_code) : rien n'est accepté, la base reste la même"
		if volume_monte && [ -f "$etat/volume.db" ]; then
			lister_refaire volume || die "liste des changements illisible (base du volume, AIDE code $aide_code) : rien n'est accepté, la base reste la même"
		fi
	fi
	dpkg_ecarts >"$tmp/dpkg"
	dpkg_empreintes <"$tmp/dpkg" >"$tmp/dpkg-empreintes"
	preparer_paquets
	# Liste attendue (affichée avant « oui ») : une différence apparue depuis, ni attendue ni
	# contenu d'un paquet officiel, fait tout refuser, avant d'écrire quoi que ce soit.
	if [ -n "$attendu" ]; then
		[ -f "$attendu" ] || die "liste attendue $attendu absente : rien n'est accepté"
		local base_ q2 p2
		while read -r base_ q2 p2; do
			[ -n "$p2" ] || continue
			# Liste affichée masquée (pièges) : comparée masquée.
			grep -qxF -- "$(masquer_pieges "$q2 : $(propre "$p2")")" "$attendu" && continue
			if [ "$base_" = systeme ] && officiel "$q2" "$p2"; then continue; fi
			hors+="- $q2 : $(propre "$p2")"$'\n'
		done <<<"$tout"
		while IFS= read -r p2; do
			dpkg_accepte "$p2" || grep -qxF -- "$(masquer_pieges "$(dpkg_dire "$p2")")" "$attendu" || hors+="- $(dpkg_dire "$p2")"$'\n'
		done <"$tmp/dpkg"
		if [ -n "$hors" ]; then
			masquer_pieges "La liste a changé depuis son affichage : rien n'est accepté, la base reste la même. En plus :
$hors" >&2
			exit 1
		fi
	fi
	mkdir -p "$confdir"
	conf_systeme >"$confdir/integrite-systeme.conf"
	conf_volume >"$confdir/integrite-volume.conf"
	chmod 0600 "$confdir"/integrite-*.conf
	aide_lancer systeme --init
	[ "$aide_code" -lt 14 ] && [ -f "$etat/systeme.db.neuf" ] || die "$(masquer_pieges "AIDE : base du système impossible ($(head -c 300 "$tmp/aide.err" | tr -c '[:print:]\n' '?'))")"
	if volume_monte; then
		aide_lancer volume --init
		[ "$aide_code" -lt 14 ] && [ -f "$etat/volume.db.neuf" ] || die "AIDE : base du volume impossible"
		mv -f "$etat/volume.db.neuf" "$etat/volume.db"
	else
		volume="non monté (base du volume gardée)"
	fi
	mv -f "$etat/systeme.db.neuf" "$etat/systeme.db"
	cp "$tmp/dpkg" "$etat/dpkg-acceptes"
	cp "$tmp/dpkg-empreintes" "$etat/dpkg-empreintes"
	cp "$tmp/possedes" "$etat/paquets-avant"
	controle_images >/dev/null || true
	apres=$(empreinte)
	journal_base "$avant" "$apres" "$raison"
	ecrire_etat ok "$volume"
	local texte
	texte="Nouvelle base d'intégrité du serveur ($(propre_raison "$raison")).
Base d'intégrité : $apres (précédente : $avant)

Changements acceptés par cette base depuis la précédente (chemins seulement) : $n"
	if [ -n "$liste" ]; then texte+=$'\n'"$liste"; fi
	if [ -s "$etat/dpkg-acceptes" ]; then
		texte+=$'\n'"Fichiers de paquets déjà différents des paquets officiels, acceptés : $(wc -l <"$etat/dpkg-acceptes")"$'\n'
		while read -r _ p; do texte+="- $(propre "${p##* }")"$'\n'; done < <(head -n 30 "$etat/dpkg-acceptes")
		if [ "$(wc -l <"$etat/dpkg-acceptes")" -gt 30 ]; then texte+="- … (30 premiers seulement ; souvent des fichiers de documentation absents, sans effet)"$'\n'; fi
	fi
	texte+="
Si tu n'as lancé ni mise à jour ni commande ces dernières minutes : README, « Que faire si une alerte d'intégrité arrive »."
	# Aucun e-mail (décision du propriétaire, 8 décembre 2026 : trop d'e-mails, un à chaque
	# installation) : la liste s'affiche ici, dans la fenêtre de qui a lancé la commande, et le
	# bilan du lundi liste chaque base refaite de la semaine (journal-base). Une base refaite par
	# un intrus avec les droits root passe par une connexion SSH, qui envoie son propre e-mail.
	printf '%s\n' "$(masquer_pieges "$texte")"
}

# --- verifier -----------------------------------------------------------------------------------
verifier() { # [--sans-courriel]
	local pbs=() maj=() q p l volume=vérifié avant apres rapport code ents sans_courriel=${1:-}
	image_etat=""
	if ! command -v "$aide_bin" >/dev/null 2>&1; then
		# Jamais posée (première installation où le paquet n'a pas pu s'installer) ou retiré.
		if jamais_posee; then
			pbs+=("AIDE absent : il n'a jamais été installé sur cette machine (aucune base posée ; installation incomplète ?)")
		else
			pbs+=("AIDE absent : il a été retiré")
		fi
	elif [ ! -f "$etat/systeme.db" ]; then
		pbs+=("base d'intégrité absente (effacée ?)")
	else
		avant=$(empreinte)
		preparer_paquets
		aide_lancer systeme --update
		code=$aide_code rapport=$aide_rapport
		if [ "$code" -ge 14 ]; then
			pbs+=("AIDE en erreur (code $code) sur la base du système")
		else
			ents=$(entrees "$rapport") || ents=""
			compte_ok "$ents" || pbs+=("rapport d'AIDE illisible sur la base du système (entrées lues ≠ résumé, code $code)")
			while read -r q p; do
				[ -n "$p" ] || continue
				if officiel "$q" "$p"; then maj+=("$q : $(propre "$p")"); else pbs+=("$q : $(propre "$p")"); fi
			done <<<"$ents"
		fi
		# Seulement des mises à jour officielles : la base les prend (dit dans le bilan du lundi).
		while IFS= read -r l; do
			[ -n "$l" ] || continue
			dpkg_accepte "$l" && continue
			pbs+=("$(dpkg_dire "$l")")
			n_paquets=$((n_paquets + 1))
		done < <(dpkg_ecarts)
		if [ ${#pbs[@]} -eq 0 ] && [ ${#maj[@]} -gt 0 ] && [ -f "$etat/systeme.db.neuf" ]; then
			mv -f "$etat/systeme.db.neuf" "$etat/systeme.db"
			cp "$tmp/possedes" "$etat/paquets-avant"
			apres=$(empreinte)
			journal_base "$avant" "$apres" "mises à jour des paquets officiels"
			local t="La base d'intégrité a pris ${#maj[@]} changement(s) venus des paquets officiels (mises à jour automatiques ; contenu identique à celui des paquets Debian) :"
			for l in "${maj[@]}"; do t+=$'\n'"- $l"; done
			t+=$'\n\n'"Base d'intégrité : $apres (précédente : $avant)"
			printf '%s\n' "$(masquer_pieges "$t")" # sans e-mail : dite dans le bilan du lundi (journal-base)
		fi
		rm -f "$etat/systeme.db.neuf"
	fi
	if volume_monte; then
		if [ -f "$etat/systeme.db" ] && [ ! -f "$etat/volume.db" ]; then
			pbs+=("base d'intégrité du volume absente (effacée ?)")
		elif [ -f "$etat/volume.db" ] && command -v "$aide_bin" >/dev/null 2>&1; then
			aide_lancer volume --check
			if [ "$aide_code" -ge 14 ]; then pbs+=("AIDE en erreur (code $aide_code) sur la base du volume"); fi
			ents=$(entrees "$aide_rapport") || ents=""
			if [ "$aide_code" -lt 14 ] && ! compte_ok "$ents"; then pbs+=("rapport d'AIDE illisible sur la base du volume (entrées lues ≠ résumé, code $aide_code)"); fi
			while read -r q p; do [ -n "$p" ] && pbs+=("$q : $(propre "$p")"); done <<<"$ents"
		fi
		while IFS= read -r l; do [ -n "$l" ] && pbs+=("$l"); done < <(controle_bases; controle_ecrivains)
	else
		volume="non monté (non vérifié)"
	fi
	controle_images >"$tmp/images" # dans ce shell : image_etat est lu par ecrire_etat
	while IFS= read -r l; do [ -n "$l" ] && pbs+=("$l"); done <"$tmp/images"
	while IFS= read -r l; do [ -n "$l" ] && pbs+=("$l"); done < <(controle_conformite)
	if [ ${#pbs[@]} -eq 0 ]; then
		ecrire_etat ok "$volume" "$sans_courriel"
		echo "intégrité : rien de changé (base $(empreinte))"
		return 0
	fi
	n_ecarts=${#pbs[@]}
	ecrire_etat alerte "$volume" "$sans_courriel"
	local texte="Raison : Le contrôle d'intégrité a trouvé un écart.
Le contrôle d'intégrité de la nuit (deploy/integrite.sh) a trouvé ${#pbs[@]} différence(s) avec l'empreinte du serveur sain.
NE TOUCHE À RIEN, NE REDÉMARRE PAS : suis README, « Que faire si une alerte d'intégrité arrive ».

En cause (chemins et contrôles seulement, jamais de contenu) :"
	# E-mail : 200 lignes au plus. Sans e-mail (deploy.sh, urgence.sh) : liste entière, sinon les
	# lignes non listées ne pouvaient jamais être acceptées comme attendues (installation de la
	# 1.0.5 arrêtée le 10 décembre : 328 fichiers suivis changés, tous attendus).
	local max=200
	if [ "$sans_courriel" = --sans-courriel ]; then max=${#pbs[@]}; fi
	for l in "${pbs[@]:0:max}"; do texte+=$'\n'"- $l"; done
	if [ ${#pbs[@]} -gt "$max" ]; then texte+=$'\n'"- … et $((${#pbs[@]} - max)) autre(s) (non listées : trop nombreuses)"; fi
	texte+="

Base d'intégrité : $(empreinte) (inchangée ; elle doit être la dernière du bilan du lundi ou celle de ta dernière installation)
Volume chiffré : $volume

À faire :
Même si c'est toi, ne refais pas la base à la main : la commande ci-dessous trie (mises à jour Debian ou non) et ne propose d'accepter que la liste affichée.
  \$ sudo $depot/deploy/urgence.sh integrite"
	texte=$(masquer_pieges "$texte")
	printf '%s\n' "$texte"
	# Lancé par urgence.sh (--sans-courriel) : la liste est affichée là, pas d'e-mail de plus.
	[ "$sans_courriel" = --sans-courriel ] && return 0
	courriel_envoyer URGENT integrite "$texte" "Shhgone URGENT intégrité : ${#pbs[@]} différence(s)" || true
	return 0
}

case $cmd in
verifier)
	[ $# -eq 0 ] || { [ $# -eq 1 ] && [ "$1" = --sans-courriel ]; } || usage
	verifier "$@"
	;;
refaire)
	if [ "${1:-}" = --attendu ]; then
		[ $# -ge 2 ] && [ $# -le 3 ] || usage
		refaire "$2" "${3:-}"
	else
		[ $# -le 1 ] || usage
		refaire "" "${1:-}"
	fi
	;;
empreinte)
	[ $# -eq 0 ] || usage
	installee || die "aucune base d'intégrité"
	empreinte
	;;
*) usage ;;
esac
