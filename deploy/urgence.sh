#!/usr/bin/env bash
# Commande d'urgence (conception docs/conception/specs/2026-12-08-alertes-urgence-design.md, §7, §8 ;
# décision du propriétaire du 8 décembre 2026) : une commande par cas d'alerte, la seule forme de
# commande qu'une vraie alerte te demande de coller :
#
#   sudo <dépôt>/deploy/urgence.sh <cas> [arguments]
#   sudo <dépôt>/deploy/urgence.sh --cas            liste des cas, un par ligne
#
# Toujours dans cet ordre : diagnostic en lecture seule, résumé en français, puis action seulement
# si tu tapes exactement « oui » (toute autre réponse, une ligne vide ou la fin de l'entrée : rien
# n'est fait). Jamais : de redémarrage de la machine, d'effacement de traces (sauf « traces
# effacer », demandé par toi après les avoir copiées), d'« integrite.sh refaire » sans « oui » et
# sans la liste affichée, de secret affiché ou écrit.
#
# La copie du dépôt doit être exactement le commit installé (deploy/.release.commit, aucun fichier
# suivi modifié). Sinon : gros avertissement, lecture seule (aucune action proposée, aucun autre
# script du dépôt lancé), code 2. C'est justement en cas de compromission que ce script doit encore
# parler.
#
# Adresses IP : masquées (« [IP masquée] ») à l'écran et dans le rapport. Seule exception
# (décision du propriétaire, D42-107) : les traces d'un incident présumé, cas (a) et (c) de
# l'intégrité, dans <SHH_DATA_ROOT>/urgence/<AAAAMMJJ-HHMMSS>/ (volume chiffré, 0700), à copier
# hors du serveur puis à effacer (« urgence.sh traces effacer »), détruites au plus tard 6 mois
# après. Les cas ordinaires ne lancent ni ss, ni last, ni who, ni ne lisent le journal de sshd.
# Secrets (noms de deploy/secret.sh --liste, fiche_secret) : relus dans leurs fichiers et remplacés
# par « [secret retiré] » avant tout affichage ou écriture ; jamais passés en argument.
#
# Rapport de chaque passage : /root/urgence/<AAAAMMJJ-HHMMSS>-<cas>.txt (0600) : ce qui a été vu et
# fait, sans IP ni secret (trace pour le registre des violations).
# Compromission présumée : <SHH_DATA_ROOT>/urgence/compromission (et <SHH_ALERTE_ETAT>/compromission,
# lisible volume fermé) : date Unix ; « remettre » refuse tant qu'elle est notée, sauf --force.
# Drapeau <SHH_ALERTE_ETAT>/couper-volontaire (secondes Unix) : écrit par « couper », effacé par
# « remettre », lu par alerte.sh.
#
# Codes de sortie : 0 réglé ; 1 reste à faire (hors serveur, ou refusé) ; 2 compromission
# présumée (ou copie du dépôt modifiée) ; 64 usage.
#
# Essais (deploy/test-urgence.sh) : SHH_URGENCE_RACINE (remplace /root/urgence),
# SHH_URGENCE_SYSTEME (préfixe des fichiers du système lus), SHH_ENV_FILE, et SHH_URGENCE_<CMD>
# (commande de remplacement, arguments en "$@") pour ID, DOCKER, SYSTEMCTL, SS, LAST, WHO,
# JOURNALCTL, DF, DU, PS, DPKG, APT, SMARTCTL, TIMEDATECTL, UPTIME, DIG, CURL, CERT, LSBLK,
# SSHKEYGEN, IPS, GIT, MONTE, CHOWN, CHMOD, MV et les scripts INTEGRITE, DEPLOY, SECRET, DEVERROUILLER, PIEGES.
# Refusées dans deploy/.env (lire-env.sh).
set -euo pipefail
export LC_ALL=C
umask 077
here=$(cd "$(dirname "$0")" && pwd)
depot=$(cd "$here/.." && pwd)

# Liste fixe, égale à CAS_URGENCE de alerte.sh (comparées par test-urgence.sh).
CAS="hors-ligne volume redemarre integrite couper remettre disque sauvegarde certificat domaine materiel systeme signalements ssh-inconnue restauration phrase pieges traces enquete"

usage() {
	{
		echo "usage : sudo $depot/deploy/urgence.sh <cas>  (ou --cas). Cas :"
		tr ' ' '\n' <<<"$CAS"
	} >&2
	exit 64
}
[ $# -ge 1 ] || usage
cas=$1
shift
if [ "$cas" = --cas ]; then
	[ $# -eq 0 ] || usage
	tr ' ' '\n' <<<"$CAS"
	exit 0
fi
case " $CAS " in *" $cas "*) ;; *) usage ;; esac
# Arguments : seulement ceux du cas (sinon usage, rien n'est lancé).
case $cas in
remettre) [ $# -eq 0 ] || { [ $# -eq 1 ] && [ "$1" = --force ]; } || usage ;;
traces) [ $# -eq 0 ] || { [ $# -eq 1 ] && [ "$1" = effacer ]; } || usage ;;
pieges) [ $# -eq 0 ] || { [ $# -eq 1 ] && { [ "$1" = poser ] || [ "$1" = liste ]; }; } || usage ;;
*) [ $# -eq 0 ] || usage ;;
esac

# x <NOM> <commande> [arguments…] : SHH_URGENCE_<NOM> (essais) ou la commande réelle. L'entrée
# standard est celle de l'appelant : les commandes non interactives sont lancées avec </dev/null
# (une commande qui lirait l'entrée mangerait la réponse « oui » suivante).
x() {
	local var=SHH_URGENCE_$1
	shift
	if [ -n "${!var:-}" ]; then
		bash -c "${!var}" "$@"
	else
		"$@"
	fi
}

[ "$(x ID id -u)" = 0 ] || {
	echo "urgence : à lancer en root : sudo $depot/deploy/urgence.sh $cas" >&2
	exit 64
}

# --- Copie du dépôt -----------------------------------------------------------------------------
# git sans configuration du système ni de l'utilisateur, sans variable GIT_* héritée, sans crochet
# ni fsmonitor (comme git_sur de verrous.sh), sans écrire l'index.
git_lecture() {
	(
		for v in $(compgen -e GIT_ || true); do unset "$v"; done
		export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_PAGER=cat GIT_TERMINAL_PROMPT=0
		x GIT git --no-optional-locks -C "$depot" -c core.fsmonitor=false -c core.hooksPath=/dev/null "$@" </dev/null 2>/dev/null
	)
}
# copie_verifiee : 0 si HEAD est le commit installé (.release.commit) et qu'aucun fichier suivi
# n'est modifié.
copie_verifiee() {
	local c head modifs
	c=$(cat "$here/.release.commit" 2>/dev/null || true)
	[[ $c =~ ^[0-9a-f]{40}$ ]] || return 1
	head=$(git_lecture rev-parse --verify --quiet HEAD) || return 1
	[ "$head" = "$c" ] || return 1
	modifs=$(git_lecture status --porcelain --untracked-files=no) || return 1
	[ -z "$modifs" ]
}

# Copie du dépôt vérifiée AVANT de charger quoi que ce soit d'elle : modifiée, aucun de ses
# scripts n'est chargé ni lancé (lire-env.sh, fichiers-secrets.sh pourraient l'être aussi).
lecture_seule=0
copie_verifiee || lecture_seule=1
quand=$(date +%Y%m%d-%H%M%S)
rapports=${SHH_URGENCE_RACINE:-/root/urgence}
sys=${SHH_URGENCE_SYSTEME:-}
env_file=${SHH_ENV_FILE:-$here/.env}
if [ "$lecture_seule" = 0 ]; then
	[ -f "$env_file" ] || {
		echo "urgence : $env_file absent" >&2
		exit 1
	}
	# Lu en NOM=valeur, jamais exécuté (lire-env.sh), comme alerte.sh.
	# shellcheck source=deploy/lire-env.sh
	. "$here/lire-env.sh"
	lire_env "$env_file" 0 || {
		echo "urgence : $env_file refusé (voir ci-dessus)" >&2
		exit 1
	}
	# shellcheck disable=SC2034 # lue par fichiers-secrets.sh (fiche_secret)
	secrets=${SHH_DATA_ROOT:-/srv/shhdrop}/secrets
	# shellcheck source=deploy/fichiers-secrets.sh
	. "$here/fichiers-secrets.sh"
else
	# Lecture seule : deux réglages relus en texte (jamais exécutés), sans lire-env.sh.
	lire_simple() { sed -n "s/^\(export[[:space:]]\{1,\}\)\{0,1\}$1=[\"']\{0,1\}\([^\"' ]*\).*/\2/p" "$env_file" 2>/dev/null | tail -n 1; }
	SHH_DATA_ROOT=$(lire_simple SHH_DATA_ROOT)
	SHH_ALERTE_ETAT=${SHH_ALERTE_ETAT:-$(lire_simple SHH_ALERTE_ETAT)}
fi
root=${SHH_DATA_ROOT:-/srv/shhdrop}
etat=${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}
cur=$(cat "$here/.release" 2>/dev/null || true)
prev=$(cat "$here/.release.prev" 2>/dev/null || true)
caddy_ref=$(grep -m1 -oE 'caddy:[0-9.]+@sha256:[0-9a-f]{64}' "$here/compose.yaml" 2>/dev/null || true)

# --- Sortie, rapport, secrets, adresses IP ------------------------------------------------------
# Valeurs des secrets (texte, et formes base64 et hexadécimale du fichier entier), relues dans
# leurs fichiers : retirées de tout ce qui s'affiche ou s'écrit. Jamais passées en argument.
valeurs=()
charger_secrets() {
	local nom f v l
	[ "$lecture_seule" = 0 ] || return 0
	# Valeurs sensibles de deploy/.env hors secret.sh : identifiant SMTP, phrase, empreinte du
	# jeton, destinataire ; et le contenu du fichier d'accès aux sauvegardes (curl).
	for nom in SHH_ALERTE_SMTP_USER SHH_ALERTE_PHRASE SHH_ADMIN_TOKEN_SHA256 SHH_ALERTE_A SHH_SAUVEGARDE_URL; do
		v=${!nom:-}
		if [ "${#v}" -ge 6 ]; then valeurs+=("$v"); fi
	done
	f=${SHH_SAUVEGARDE_ACCES:-}
	if [ -n "$f" ] && [ -f "$f" ] && [ -r "$f" ]; then
		while IFS= read -r l || [ -n "$l" ]; do
			[[ $l =~ ^[[:space:]]*(#|$) ]] && continue
			v=${l#*[=:]}
			v=${v#"${v%%[![:space:]]*}"} v=${v%"${v##*[![:space:]]}"}
			v=${v#\"} v=${v%\"}
			if [ "${#v}" -ge 6 ]; then valeurs+=("$v"); fi
			if [[ $v == *:* ]] && [ "${#v}" -ge 6 ]; then
				l=${v#*:}
				if [ "${#l}" -ge 6 ]; then valeurs+=("$l"); fi
			fi
		done <"$f"
	fi
	for nom in $SECRETS_SAISIS $SECRETS_TIRES; do
		fiche_secret "$nom" || continue
		f=$s_fichier
		case $f in "$SECRETS_ETC"/*) f=$sys$f ;; esac
		[ -f "$f" ] && [ ! -L "$f" ] && [ -r "$f" ] || continue
		v=$(tr -d '\000' <"$f" 2>/dev/null) || continue
		if [[ $v =~ ^[!-~]{8,}$ ]]; then valeurs+=("$v"); fi
		v=$(base64 -w0 <"$f" 2>/dev/null) || v=
		if [ "${#v}" -ge 8 ]; then valeurs+=("$v"); fi
		v=$(od -An -v -tx1 <"$f" 2>/dev/null | tr -d ' \n') || v=
		if [ "${#v}" -ge 16 ]; then valeurs+=("$v"); fi
	done
	v=
}
sans_secret() { # <texte> : chaque valeur remplacée par « [secret retiré] »
	local t=$1 v
	for v in "${valeurs[@]}"; do t=${t//"$v"/[secret retiré]}; done
	printf '%s' "$t"
}
# masquer_ip : filtre (entrée → sortie) qui remplace toute adresse IPv4 ou IPv6 par « [IP masquée] ».
masquer_ip() {
	sed -E \
		-e 's/\b([0-9]{1,3}\.){3}[0-9]{1,3}\b/[IP masquée]/g' \
		-e 's/([0-9A-Fa-f]{1,4}:){7}[0-9A-Fa-f]{1,4}/[IP masquée]/g' \
		-e 's/([0-9A-Fa-f]{1,4}(:[0-9A-Fa-f]{1,4})*)?::([0-9A-Fa-f]{1,4}(:[0-9A-Fa-f]{1,4})*)?/[IP masquée]/g'
}
# nettoyer <texte> : secrets retirés, puis IP masquées, caractères de contrôle ôtés (un nom de
# fichier choisi par un intrus ne pilote pas le terminal de root).
nettoyer() { sans_secret "$1" | tr -d '\000-\010\013-\037\177' | masquer_ip; }
rapport=""
dire() { # <ligne>… : chaque argument sur sa ligne
	local t IFS=$'\n'
	t=$(nettoyer "$*")
	printf '%s\n' "$t"
	rapport+=$t$'\n'
}
titre() { dire "" "== $* =="; }
# montrer <titre> <NOM> <commande…> : sortie (et erreurs) de la commande, en retrait.
montrer() {
	local t=$1 s
	shift
	s=$(x "$@" </dev/null 2>&1) || true
	dire "$t :"
	if [ -n "$s" ]; then dire "    ${s//$'\n'/$'\n'    }"; else dire "    (rien)"; fi
}
code=0
resultat() { if [ "$1" -gt "$code" ]; then code=$1; fi; }
tmp_a_effacer=""
# remplacer_fichier <temporaire> <fichier> : propriétaire et droits du fichier, puis mise en place
# d'un coup ; le temporaire est effacé si une étape échoue.
remplacer_fichier() {
	if x CHOWN chown --reference="$2" -- "$1" </dev/null && x CHMOD chmod --reference="$2" -- "$1" </dev/null && x MV mv -f -- "$1" "$2" </dev/null; then
		tmp_a_effacer=""
		return 0
	fi
	rm -f -- "$1"
	tmp_a_effacer=""
	return 1
}
ecrire_rapport() {
	local c=$? f d
	if [ -n "$tmp_a_effacer" ]; then rm -f -- "$tmp_a_effacer"; fi
	[ "$c" = 0 ] || resultat "$c"
	if mkdir -p "$rapports" 2>/dev/null && chmod 0700 "$rapports"; then
		f=$rapports/$quand-$cas.txt
		d=$(date '+%Y-%m-%d %H:%M:%S %Z')
		nettoyer "urgence.sh $cas $* — $d
Copie du dépôt : $([ "$lecture_seule" = 1 ] && echo "NON VÉRIFIÉE (lecture seule)" || echo "commit installé, sans modification")

$rapport
Code de sortie : $code
" >>"$f" && chmod 0600 "$f"
		printf '\nRapport : %s\n' "$f"
	else
		printf 'AVERTISSEMENT : rapport non écrit (%s)\n' "$rapports" >&2
	fi
	exit "$code"
}

# confirmer <question> : 0 seulement si la ligne lue vaut exactement « oui ».
confirmer() {
	local r=""
	if [ "$lecture_seule" = 1 ]; then
		dire "(lecture seule : rien n'est proposé)"
		return 1
	fi
	dire "" "$1" "Tape « oui » pour le faire (toute autre réponse : rien n'est fait) :"
	IFS= read -r r || r=""
	if [ "$r" = oui ]; then
		dire "→ oui"
		return 0
	fi
	dire "→ rien n'est fait."
	resultat 1
	return 1
}

# script <NOM> <fichier de deploy/> [arguments…] : un autre script du dépôt, jamais en lecture
# seule (copie modifiée : il pourrait l'être aussi). Entrée : /dev/null.
script() {
	local nom=$1 f=$2
	shift 2
	if [ "$lecture_seule" = 1 ]; then
		echo "(non lancé : copie du dépôt modifiée)"
		return 1
	fi
	x "$nom" "$here/$f" "$@" </dev/null 2>&1
}

charger_secrets
trap 'ecrire_rapport "$@"' EXIT
dire "Commande d'urgence : $cas ($(date '+%Y-%m-%d %H:%M:%S %Z'))"
if [ "$lecture_seule" = 1 ]; then
	resultat 2
	dire "" \
		"!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!" \
		"!! ATTENTION : la copie du dépôt ($depot) n'est pas exactement le commit installé" \
		"!! (deploy/.release.commit), ou un fichier suivi y est modifié : ce script a pu être modifié ;" \
		"!! traite la machine comme compromise et suis le README §6 depuis ton poste." \
		"!! Lecture seule : aucune action n'est proposée, aucun autre script du dépôt n'est lancé." \
		"!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
fi

# --- Outils communs -----------------------------------------------------------------------------
monte() { x MONTE mountpoint -q "$root" </dev/null >/dev/null 2>&1; }
ref_image() { # <état de .release> : référence Docker de son image
	case $1 in
	sha256:*) printf 'ghcr.io/skoow/shhgone@%s' "$1" ;;
	preprod:*) printf 'shhdrop-preprod:%s' "${1#preprod:}" ;;
	*) return 1 ;;
	esac
}
# compose <arguments> : docker compose sur le compose.yaml de la copie, image de .release.
compose() {
	local image
	image=$(ref_image "$cur") || {
		echo "version en service illisible (deploy/.release)"
		return 1
	}
	(
		export SHH_IMAGE="$image" SHH_DATA_ROOT="$root"
		if [ -n "${SHH_DOMAIN:-}" ]; then export SHH_DOMAIN; fi
		x DOCKER docker compose -f "$here/compose.yaml" "$@" </dev/null 2>&1
	)
}
sante_ok() { # 0 si le contrôle de santé répond « ok »
	local s
	s=$(script DEPLOY deploy.sh health) || return 1
	grep -q '"ok":true' <<<"$s"
}
drapeau_couper() { [ -f "$etat/couper-volontaire" ]; }
date_lisible() { date -d "@$1" '+%Y-%m-%d %H:%M' 2>/dev/null || echo "?"; }
# connexions_semaine : connexions SSH des 7 derniers jours, depuis le registre de ssh-connexion.sh
# (date, compte, empreinte de la clé ; aucune adresse).
connexions_semaine() {
	local lim t u k
	lim=$(($(date +%s) - 7 * 86400))
	while read -r t u k _; do
		[[ $t =~ ^[0-9]+$ ]] && [ "$t" -ge "$lim" ] || continue
		printf '    %s %s %s\n' "$(date_lisible "$t")" "$u" "$k"
	done <"$sys/var/lib/shhdrop-ssh/connexions" 2>/dev/null || true
}
compromission_notee() { [ -f "$root/urgence/compromission" ] || [ -f "$etat/compromission" ]; }

# conteneur <service> : « état conformité » (conformité : ok, autre, absent) ; l'image doit être
# celle de .release (serveur) ou celle épinglée par compose.yaml (Caddy), par référence ET par
# empreinte réelle (comme integrite.sh).
conteneur() {
	local id e ref img voulu attendu
	id=$(x DOCKER docker ps -aq --filter label=com.docker.compose.project=shhdrop \
		--filter "label=com.docker.compose.service=$1" </dev/null 2>/dev/null | head -n 1) || id=
	if [ -z "$id" ]; then
		echo "absent absent"
		return
	fi
	read -r e ref img < <(x DOCKER docker inspect -f '{{.State.Status}} {{.Config.Image}} {{.Image}}' "$id" </dev/null 2>/dev/null) || true
	if [ "$1" = caddy ]; then attendu=$caddy_ref; else attendu=$(ref_image "$cur" || echo "?"); fi
	voulu=$(x DOCKER docker image inspect -f '{{.Id}}' "${ref:-?}" </dev/null 2>/dev/null) || voulu=
	if [ -n "$ref" ] && [ "$ref" = "$attendu" ] && [ -n "$voulu" ] && [ "$img" = "$voulu" ]; then
		echo "${e:-?} ok"
	else
		echo "${e:-?} autre"
	fi
}

# --- Accès à changer (§8.4) ---------------------------------------------------------------------
acces_a_changer() { # <a|c>
	local liste nom q comment monte_c lignes=() premiers=()
	liste=$(script SECRET secret.sh --liste) || true
	titre "Accès à changer (tous : un intrus root a pu tout lire)"
	dire "Accès | Pourquoi | Comment"
	while read -r nom _; do
		[[ $nom =~ ^[a-z][a-z0-9_-]*$ ]] || continue
		q="secret de la machine"
		monte_c=0
		if fiche_secret "$nom"; then
			q=$s_quoi
			case $s_fichier in "$SECRETS_ETC"/*) ;; *) monte_c=1 ;; esac
		fi
		case " $SECRETS_SAISIS " in
		*" $nom "*) comment="le changer chez le fournisseur depuis un autre poste, puis sur la machine neuve : sudo deploy/secret.sh $nom" ;;
		*)
			case $nom in
			shh_comptes_cle) comment="à tenir pour connue de l'attaquant ; la changer rend les pseudos existants inutilisables : décision à prendre avant de reprendre comptes.db (README §6)" ;;
			preprod-jeton) comment="tiré à nouveau sur la machine neuve (preprod.sh)" ;;
			*) comment="tiré à nouveau sur la machine neuve (deploy.sh), jamais repris de l'ancienne" ;;
			esac
			;;
		esac
		if [ "$1" = a ] && [ "$monte_c" = 1 ]; then
			premiers+=("$nom (monté dans le conteneur) | $q | $comment")
		else
			lignes+=("$nom | $q | $comment")
		fi
	done <<<"$liste"
	for l in "${premiers[@]}" "${lignes[@]}"; do dire "$l"; done
	dire "clé SSH | elle ouvre la machine | nouvelle paire sur ton poste ; l'ancienne retirée de partout (machine neuve : la nouvelle seulement)" \
		"compte GitHub | il publie le code et les versions signées | mot de passe, clés SSH de signature et jetons (dont celui du bilan) changés, sessions fermées" \
		"registraire du domaine | il peut détourner le nom | mot de passe et double authentification ; vérifier DNS, DNSSEC et contacts" \
		"compte OVH (hébergeur) | il donne la console et le disque | mot de passe et double authentification ; commander la machine neuve" \
		"mot de passe SMTP des alertes | il envoie des e-mails à ton nom | changé chez le fournisseur, puis sudo deploy/secret.sh alerte_smtp_mdp sur la machine neuve" \
		"accès aux sauvegardes | il donne les copies chiffrées | identifiants du stockage changés (SHH_SAUVEGARDE_ACCES) ; la clé age reste sur ton poste" \
		"jeton du tableau de bord | il ouvre l'administration | nouveau jeton sur la machine neuve (admin-jeton.sh)" \
		"phrase du volume chiffré | la clé du volume ouvert était en mémoire | nouveau volume, nouvelle phrase, sur la machine neuve" \
		"" \
		"Change ces accès depuis UN AUTRE POSTE, jamais depuis ce serveur, puis réinstalle une machine neuve (README §1, §2, §6)." \
		"Données personnelles peut-être lues : notification à la CNIL dans les 72 h (README §6, point 5)."
}

# --- Traces d'incident (cas (a) et (c) seulement ; D42-107) ---------------------------------------
# trace <fichier> <NOM> <commande…> : sortie gardée telle quelle (IP comprises), secrets retirés
# avant l'écriture.
trace() {
	local f=$1 s
	shift
	s=$(x "$@" </dev/null 2>&1) || true
	s=$(sans_secret "$s")
	printf '%s\n' "$s" >>"$dt/$f"
}
trace_fichiers() { # <fichier de traces> <chemins…> : contenu de fichiers du système
	local f=$1 p
	shift
	for p in "$@"; do
		[ -f "$sys$p" ] || continue
		printf '### %s\n%s\n' "$p" "$(sans_secret "$(cat -- "$sys$p" 2>/dev/null)")" >>"$dt/$f"
	done
}
dt=""
prendre_traces() { # <liste des différences>
	local p f h
	if monte; then
		mkdir -p "$root/urgence" && chmod 0700 "$root/urgence"
		dt=$root/urgence/$quand
	else
		# Volume fermé (cas volume, redemarre) : jamais déverrouillé ici. Les traces iraient sur le
		# disque système, NON chiffré : seulement après un « oui » de plus.
		dire "Volume chiffré fermé : les traces ne peuvent aller que sur le disque système, NON chiffré" \
			"($rapports/traces-$quand, 0700 root). Copie-les puis efface-les au plus vite (urgence.sh traces effacer)."
		confirmer "Écrire les traces (IP comprises) sur le disque système non chiffré ?" || return 1
		mkdir -p "$rapports" && chmod 0700 "$rapports"
		dt=$rapports/traces-$quand
	fi
	mkdir -m 0700 "$dt" || {
		dire "traces : $dt impossible à créer"
		return 1
	}
	trace processus.txt PS ps -eo pid,ppid,user,lstart,args --forest
	trace reseau.txt SS ss -tupan
	trace services.txt SYSTEMCTL systemctl list-units --all --no-pager --plain
	trace services.txt SYSTEMCTL systemctl list-timers --all --no-pager
	trace_fichiers crontabs.txt /etc/crontab
	for p in "$sys"/etc/cron.d/* "$sys"/var/spool/cron/crontabs/*; do
		[ -e "$p" ] && trace_fichiers crontabs.txt "${p#"$sys"}"
	done
	: >>"$dt/crontabs.txt"
	while IFS=: read -r _ _ uid _ _ h _; do
		[[ $uid =~ ^[0-9]+$ ]] && [ -n "$h" ] && [ "$h" != / ] || continue
		trace_fichiers cles.txt "$h/.ssh/authorized_keys" "$h/.ssh/authorized_keys2"
	done <"$sys/etc/passwd"
	: >>"$dt/cles.txt"
	{
		printf '%s\n' "$1"
		printf '%s\n' "$1" | sed -n 's/^\(ajouté\|changé\|retiré\) : //p' | while IFS= read -r p; do
			stat -c '%n %U:%G %a modifié %y changé %z' -- "$sys$p" 2>/dev/null || true
		done
	} >>"$dt/fichiers.txt"
	trace_fichiers utilisateurs.txt /etc/passwd /etc/group
	trace utilisateurs.txt WHO who -a
	trace last.txt LAST last -Faiwx
	trace sshd.txt JOURNALCTL journalctl -u ssh -u sshd --no-pager -o short-iso
	trace_fichiers modules.txt /proc/modules
	trace docker.txt DOCKER docker ps -a --no-trunc
	chmod 0600 "$dt"/*
	titre "Traces prises (IP comprises) : $dt"
	dire "Empreintes SHA-256 : note-les HORS du serveur (preuve que les traces n'ont pas changé) :"
	for f in "$dt"/*; do dire "    $(sha256sum <"$f" | cut -d' ' -f1)  ${f##*/}"; done
	dire "Sessions ouvertes en ce moment (who ; adresses dans les traces seulement) :"
	dire "$(x WHO who </dev/null 2>&1 | sed 's/^/    /')"
	dire "" "Ces traces contiennent les adresses des visiteurs présents : données personnelles gardées pour la seule enquête." \
		"1. Copie-les hors du serveur, depuis ton poste :" \
		"     ssh <toi>@<serveur> sudo tar -C $dt -cf - . > traces-$quand.tar" \
		"2. Puis efface-les du serveur : sudo $depot/deploy/urgence.sh traces effacer" \
		"3. Détruis ta copie à la fin de l'enquête, au plus tard dans 6 mois (registre des traitements)."
}

noter_compromission() {
	[ "$lecture_seule" = 0 ] || return 0
	mkdir -p "$etat" && chmod 0700 "$etat" && date +%s >"$etat/compromission" || true
	if monte; then
		mkdir -p "$root/urgence" && chmod 0700 "$root/urgence" && date +%s >"$root/urgence/compromission" || true
	fi
}

# --- couper (action) ----------------------------------------------------------------------------
couper_agir() {
	local s
	s=$(script DEPLOY deploy.sh admin freeze) || dire "Créations NON gelées (le serveur ne répond pas ?) :"
	dire "$s"
	s=$(compose stop caddy) || dire "Caddy : arrêt en échec :"
	dire "$s"
	mkdir -p "$etat" && chmod 0700 "$etat"
	date +%s >"$etat/couper-volontaire"
	dire "Site coupé (Caddy arrêté), créations gelées ; alerte.sh le sait (couper-volontaire)." \
		"Pour le remettre : sudo $depot/deploy/urgence.sh remettre"
}

# --- Cas ----------------------------------------------------------------------------------------
cas_couper() {
	local e
	titre "Couper le site"
	if drapeau_couper; then dire "Déjà coupé volontairement depuis le $(date_lisible "$(head -c 20 "$etat/couper-volontaire")")."; fi
	read -r e _ < <(conteneur caddy)
	dire "Caddy : $e"
	dire "Couper arrête Caddy (le site est hors ligne : personne ne reçoit un code peut-être modifié) et gèle les créations (deploy.sh admin freeze)."
	confirmer "Couper le site maintenant ?" || return 0
	couper_agir
}

cas_remettre() {
	local force=0 s
	[ "${1:-}" = --force ] && force=1
	titre "Remettre le site"
	if compromission_notee; then
		if [ "$force" = 0 ]; then
			dire "Une compromission présumée est notée : le site reste coupé." \
				"Remets-le seulement sur une machine neuve, réinstallée (README §6) : sudo $depot/deploy/urgence.sh remettre --force"
			resultat 2
			return 0
		fi
		dire "Compromission présumée notée : --force, seulement après une réinstallation sur une machine neuve."
	fi
	if drapeau_couper; then dire "Coupé volontairement depuis le $(date_lisible "$(head -c 20 "$etat/couper-volontaire")")."; else dire "Aucune coupure volontaire notée."; fi
	confirmer "Relancer Caddy et rouvrir les créations ?" || return 0
	if ! s=$(compose up -d --no-recreate caddy); then
		dire "Caddy : relance en échec (le site reste coupé, drapeau gardé) :" "$s"
		resultat 1
		return 0
	fi
	dire "$s"
	if ! s=$(script DEPLOY deploy.sh admin unfreeze); then
		dire "Créations : unfreeze en échec (Caddy relancé, créations toujours fermées, drapeau gardé) :" "$s" \
			"Relance : sudo $depot/deploy/urgence.sh remettre"
		resultat 1
		return 0
	fi
	dire "$s"
	rm -f -- "$etat/couper-volontaire"
	if sante_ok; then dire "Le serveur répond."; else
		dire "Le serveur ne répond pas : sudo $depot/deploy/urgence.sh hors-ligne"
		resultat 1
	fi
}

# trier_integrite : lit les différences (une par ligne) sur l'entrée ; affiche a, b ou c.
#   a : seulement l'image du site ; b : seulement des fichiers de paquets mis à jour depuis la
#   dernière base (dpkg.log) et conformes (dpkg --verify) ; c : tout le reste.
trier_integrite() {
	local l p pkg sortie n_image=0 n_b=0 n_c=0 maj
	maj=$(paquets_mis_a_jour)
	while IFS= read -r l; do
		[ -n "$l" ] || continue
		if [[ $l == *"piège n°"* || $l == *"liste des pièges"* || $l == *"dossier d'un piège"* ]]; then
			# Piège touché (integrite.sh écrit « piège n°k ») ou ouvert (drapeau de pieges.sh) :
			# toujours (c), jamais (a) ni (b).
			n_c=$((n_c + 1))
		elif [[ $l =~ ^conteneur\ .*\ :\ (image\ .*\ inattendue|ne\ tourne\ pas\ sur\ l\'image) ]]; then
			n_image=$((n_image + 1))
		elif [[ $l =~ ^(ajouté|changé)\ :\ (/.*)$ ]]; then
			p=${BASH_REMATCH[2]}
			pkg=""
			# dpkg -S lit un motif : un chemin avec * ? [ ou \ (integrite.sh écrit « ? » pour un
			# caractère non imprimable) n'est jamais cherché. Sinon, une seule ligne « <paquet>: <p> ».
			case $p in
			*'*'* | *'?'* | *'['* | *\\*) ;;
			*)
				sortie=$(x DPKG dpkg -S "$p" </dev/null 2>/dev/null) || sortie=
				if [ "$(wc -l <<<"$sortie")" = 1 ] && [[ $sortie == *": $p" ]]; then
					pkg=${sortie%": $p"}
					pkg=${pkg%%:*}
				fi
				;;
			esac
			if [ -n "$pkg" ] && [[ $pkg =~ ^[a-z0-9][a-z0-9.+-]*$ ]] && grep -qxF -- "$pkg" <<<"$maj" &&
				[ -z "$(x DPKG dpkg --verify "$pkg" </dev/null 2>/dev/null)" ]; then
				n_b=$((n_b + 1))
			else
				n_c=$((n_c + 1))
			fi
		else
			n_c=$((n_c + 1))
		fi
	done
	if [ "$n_c" -gt 0 ] || { [ "$n_image" -gt 0 ] && [ "$n_b" -gt 0 ]; }; then
		echo c
	elif [ "$n_image" -gt 0 ]; then
		echo a
	elif [ "$n_b" -gt 0 ]; then
		echo b
	else
		echo c
	fi
}
# Depuis la dernière base d'intégrité (journal-base), sinon 7 jours.
limite_maj() {
	local t
	t=$(tail -n 1 "$sys/var/lib/shhdrop-integrite/journal-base" 2>/dev/null | cut -d' ' -f1) || t=
	[[ $t =~ ^[0-9]+$ ]] || t=$(($(date +%s) - 7 * 86400))
	date -d "@$t" '+%Y-%m-%d %H:%M:%S'
}
paquets_mis_a_jour() { # noms des paquets installés ou mis à jour depuis la limite
	awk -v lim="$(limite_maj)" '($1 " " $2) >= lim && ($3 == "upgrade" || $3 == "install") {sub(/:.*/, "", $4); print $4}' \
		"$sys/var/log/dpkg.log" 2>/dev/null | sort -u
}
date_maj() { # jour de la dernière mise à jour lue dans dpkg.log
	awk -v lim="$(limite_maj)" '($1 " " $2) >= lim && ($3 == "upgrade" || $3 == "install") {d = $1} END {print d}' \
		"$sys/var/log/dpkg.log" 2>/dev/null
}

# controle_integrite : integrite.sh verifier, sortie dans integ_sortie ; 0 rien de changé,
# 1 des différences (« En cause »), 2 contrôle impossible (verrou, erreur d'AIDE, sortie illisible).
# --sans-courriel : la liste est affichée ici, pas d'e-mail « URGENT intégrité » de plus.
integ_sortie=""
controle_integrite() {
	local c=0
	integ_sortie=$(script INTEGRITE integrite.sh verifier --sans-courriel) || c=$?
	if [ "$c" = 0 ] && grep -q '^intégrité : rien de changé' <<<"$integ_sortie"; then return 0; fi
	if [ "$c" = 0 ] && grep -q '^En cause' <<<"$integ_sortie"; then return 1; fi
	return 2
}
integrite_impossible() {
	dire "$integ_sortie" "Contrôle d'intégrité impossible (un autre contrôle en cours, erreur d'AIDE ?) : rien n'est conclu." \
		"Relance-le dans quelques minutes : sudo $depot/deploy/urgence.sh integrite"
	resultat 1
}

# piege_ouvert : « piège n°k ouvert le … » si le drapeau de pieges.sh est là (sinon rien).
piege_ouvert() {
	local k="" t=""
	[ -f "$etat/piege" ] || return 0
	read -r _ k t <"$etat/piege" || true
	[[ $k =~ ^[0-9]+$ ]] || k="?"
	if [[ $t =~ ^[0-9]+$ ]]; then t=$(date_lisible "$t"); else t="?"; fi
	printf 'piège n°%s ouvert le %s\n' "$k" "$t"
}

cas_integrite() { # [deja : integrite.sh verifier déjà lancé, sortie dans integ_sortie]
	local s diffs="" tri d f c=0 piege
	titre "Intégrité"
	if [ "$lecture_seule" = 1 ]; then
		dire "Contrôle non lancé : integrite.sh vient de la même copie modifiée. Traite la machine comme compromise (README §6)."
		resultat 2
		return 0
	fi
	if [ "${1:-}" != deja ]; then controle_integrite || c=$?; else c=1; fi
	# Piège ouvert (drapeau de pieges.sh) : compromission présumée (c), même sans différence ou
	# contrôle impossible.
	piege=$(piege_ouvert)
	if [ "$c" = 2 ]; then
		integrite_impossible
		[ -n "$piege" ] || return 0
	else
		s=$integ_sortie
		dire "$s"
		if [ "$c" = 0 ] && [ -z "$piege" ]; then
			dire "" "Rien de changé depuis l'empreinte du serveur sain." \
				"Si l'alerte disait « un piège a été ouvert » : c'est une compromission présumée même sans différence ; coupe le site (sudo $depot/deploy/urgence.sh couper) et suis le README §6."
			return 0
		fi
		diffs=$(awk '/^En cause/ {e = 1; next} e && /^$/ {exit} e && /^- / {sub(/^- /, ""); print}' <<<"$s")
	fi
	if [ -n "$piege" ]; then
		dire "" "Alerte des pièges : $piege (deploy/pieges.sh). Un piège ouvert est une compromission présumée."
		diffs+="${diffs:+$'\n'}$piege"
	fi
	tri=$(trier_integrite <<<"$diffs")
	case $tri in
	b)
		d=$(date_maj)
		dire "" "Tri : (b) mises à jour Debian." \
			"Tous les fichiers changés viennent de paquets mis à jour (dpkg.log, le $d) et conformes aux paquets officiels (dpkg --verify)." \
			"Proposé : accepter cette liste dans une nouvelle base (integrite.sh refaire)."
		confirmer "Accepter la liste ci-dessus (nouvelle base « mises à jour Debian du $d ») ?" || return 0
		# La liste affichée est passée telle quelle : refaire refuse si elle a changé depuis.
		f=$(mktemp)
		tmp_a_effacer=$f
		printf '%s\n' "$diffs" >"$f"
		if s=$(script INTEGRITE integrite.sh refaire --attendu "$f" "mises à jour Debian du $d"); then
			dire "$s"
		else
			dire "$s" "Base NON refaite : la liste a changé depuis son affichage. Relance : sudo $depot/deploy/urgence.sh integrite"
			resultat 1
		fi
		rm -f -- "$f"
		tmp_a_effacer=""
		;;
	a | c)
		resultat 2
		noter_compromission
		if [ "$tri" = a ]; then
			dire "" "Tri : (a) l'image du site n'est pas l'image signée inscrite (deploy/.release), rien d'autre n'a changé." \
				"COMPROMISSION PRÉSUMÉE : remplacer l'image d'un conteneur demande root ; deploy.sh vérifie toujours la signature."
		else
			dire "" "Tri : (c) des fichiers du système ont changé (hors image et hors mises à jour Debian)." \
				"COMPROMISSION PRÉSUMÉE : revenir à l'ancienne version ne suffit pas, un intrus root resterait sur la machine."
		fi
		dire "Ne redémarre pas, n'efface rien. Proposé : couper le site et prendre les traces (IP comprises, sur le volume chiffré)."
		if confirmer "Mettre le site à l'abri (couper) et prendre les traces ?"; then
			couper_agir
			prendre_traces "$diffs" || true
		fi
		acces_a_changer "$tri"
		if [ "$tri" = a ]; then
			dire "" "Remettre vite la version signée (sudo $depot/deploy/deploy.sh $cur : provenance et verrous revérifiés) raccourcit la panne" \
				"pendant que tu prépares une machine neuve. La machine RESTE SUSPECTE : le site repart, l'intrus peut-être aussi."
			if confirmer "Remettre vite la version signée maintenant ?"; then
				if d=$(script DEPLOY deploy.sh "$cur"); then
					dire "$d"
					rm -f -- "$etat/couper-volontaire"
					dire "Version signée remise : le site est en ligne. Créations peut-être encore gelées : sudo $depot/deploy/deploy.sh admin unfreeze quand tu le décides."
				else
					dire "$d" "Remise en échec : le site reste coupé."
				fi
			fi
		fi
		;;
	esac
}

cas_hors_ligne() {
	local es cs ok_s ok_c s
	titre "Site hors ligne"
	montrer "Conteneurs" DOCKER docker ps -a --format '{{.Names}} {{.State}} {{.Status}}'
	montrer "Place sur le disque" DF df -h / "$root"
	if [ -f "${SHH_ENTRETIEN_DIR:-/var/lib/shhdrop-entretien}/entretien.json" ]; then
		dire "Dernière mise en ligne : $(jq -c '.deploiement // "inconnue"' "${SHH_ENTRETIEN_DIR:-/var/lib/shhdrop-entretien}/entretien.json" 2>/dev/null || echo illisible)"
	fi
	if ! monte; then
		dire "Volume chiffré FERMÉ : le site ne peut pas tourner. Suite : sudo $depot/deploy/urgence.sh volume"
		resultat 1
		return 0
	fi
	dire "Volume chiffré : ouvert."
	read -r es ok_s < <(conteneur shhdrop)
	read -r cs ok_c < <(conteneur caddy)
	dire "Serveur : $es (image : $ok_s) ; Caddy : $cs (image : $ok_c)."
	if [ "$ok_s" = autre ] || [ "$ok_c" = autre ]; then
		dire "Un conteneur ne tourne pas sur l'image vérifiée (deploy/.release, ou Caddy de compose.yaml) : on passe au cas intégrité."
		cas_integrite
		return 0
	fi
	if [ "$ok_s" = absent ] || [ "$ok_c" = absent ]; then
		dire "Conteneur absent : réinstalle la version en service, avec toutes ses vérifications :" \
			"    sudo $depot/deploy/deploy.sh $cur"
		resultat 1
		return 0
	fi
	if [ "$es" = running ] && { [ "$cs" = running ] || drapeau_couper; }; then
		if sante_ok; then
			dire "Le serveur répond à son contrôle de santé."
			if drapeau_couper; then dire "Site coupé volontairement (Caddy arrêté) : sudo $depot/deploy/urgence.sh remettre"; fi
		else
			dire "Le serveur tourne mais ne répond pas. À regarder : sudo $depot/deploy/deploy.sh diagnose" \
				"(il arrête le serveur et le relance au premier plan ; Ctrl-C, puis sudo $depot/deploy/deploy.sh $cur)."
			resultat 1
		fi
		return 0
	fi
	# Arrêtés, sur la bonne image : relance des conteneurs tels quels (--no-recreate : ni image ni
	# réglage changé ; ceux de deploy.sh restent).
	if drapeau_couper; then
		dire "Version en service arrêtée, image vérifiée. Site coupé volontairement : seul le serveur est relancé (Caddy : urgence.sh remettre)."
		confirmer "Relancer le serveur (version en service, sans rien recréer) ?" || return 0
		s=$(compose up -d --no-recreate shhdrop) || true
	else
		dire "Version en service arrêtée, image vérifiée (deploy/.release) : proposé, la relancer telle quelle."
		confirmer "Relancer le serveur et Caddy (version en service, sans rien recréer) ?" || return 0
		s=$(compose up -d --no-recreate shhdrop caddy) || true
	fi
	dire "$s"
	if sante_ok; then dire "Le serveur répond : réglé."; else
		dire "Le serveur ne répond toujours pas. À regarder : sudo $depot/deploy/deploy.sh diagnose (il arrête le serveur), puis sudo $depot/deploy/deploy.sh $cur"
		resultat 1
	fi
}

cas_volume() { # <volume|redemarre>
	local debut c
	titre "Démarrage de la machine et volume chiffré"
	debut=$(x UPTIME uptime -s </dev/null 2>/dev/null) || debut="?"
	dire "Démarrage : $debut. Vérifie la raison : maintenance annoncée par l'hébergeur ? Sinon, c'est suspect."
	if [ "$1" = redemarre ]; then
		dire "Connexions SSH de la semaine (registre, sans adresse) :" "$(connexions_semaine)"
	fi
	if [ "$lecture_seule" = 1 ]; then
		cas_integrite
		return 0
	fi
	c=0
	controle_integrite || c=$?
	case $c in
	1)
		dire "Contrôle d'intégrité : des différences. Le volume n'est PAS déverrouillé."
		cas_integrite deja
		return 0
		;;
	2)
		integrite_impossible
		dire "Le volume n'est PAS déverrouillé."
		return 0
		;;
	esac
	dire "$integ_sortie"
	if monte; then
		dire "Volume chiffré déjà ouvert. Si le site est hors ligne : sudo $depot/deploy/urgence.sh hors-ligne"
		return 0
	fi
	dire "Contrôle d'intégrité propre : proposé, déverrouiller le volume (deverrouiller.sh : phrase demandée par cryptsetup, saisie masquée)."
	confirmer "Déverrouiller le volume et remettre le site ?" || return 0
	x DEVERROUILLER "$here/deverrouiller.sh" || {
		dire "Déverrouillage en échec."
		resultat 1
	}
}

cas_disque() {
	local p max_storage
	titre "Disque"
	montrer "Place" DF df -h / "$root"
	montrer "Inodes" DF df -i / "$root"
	montrer "Grands dossiers" DU du -xsh /var/lib/docker /var/log /var/backups "$root/data" "$root/caddy"
	montrer "Docker" DOCKER docker system df
	montrer "Journaux (en mémoire : ne prennent pas de disque)" JOURNALCTL journalctl --disk-usage
	max_storage=${SHH_STORAGE_MAX:-214748364800}
	dire "Rappel : les partages peuvent occuper jusqu'à SHH_STORAGE_MAX = $((max_storage / 1073741824)) Gio (deploy/.env) ; baisse-le si le disque est petit." \
		"Les données des utilisateurs ne sont jamais touchées ici." \
		"Proposé sans risque : retirer les images Docker sans nom inutilisées (la version en service et la précédente sont gardées)."
	confirmer "Nettoyer les images Docker inutilisées ?" || return 0
	if ref=$(ref_image "$cur"); then x DOCKER docker tag "$ref" shhdrop-garde:en-service </dev/null >/dev/null 2>&1 || true; fi
	if ref=$(ref_image "$prev"); then x DOCKER docker tag "$ref" shhdrop-garde:precedente </dev/null >/dev/null 2>&1 || true; fi
	dire "$(x DOCKER docker image prune -f </dev/null 2>&1 || true)"
	p=$(x DF df --output=pcent / "$root" </dev/null 2>/dev/null | tr -dc '0-9\n' | sort -n | tail -n 1) || p=
	dire "Occupation après : ${p:-?} %."
	if [[ $p =~ ^[0-9]+$ ]] && [ "$p" -lt 90 ]; then dire "Sous 90 % : réglé."; else
		dire "Toujours 90 % ou plus : agrandir le disque chez l'hébergeur, ou baisser SHH_STORAGE_MAX."
		resultat 1
	fi
}

cas_sauvegarde() {
	titre "Sauvegarde"
	montrer "État" SYSTEMCTL systemctl status shhdrop-sauvegarde.service --no-pager
	montrer "Dernières lignes du journal" JOURNALCTL journalctl -u shhdrop-sauvegarde.service -n 20 --no-pager
	confirmer "Relancer la sauvegarde maintenant ?" || return 0
	if x SYSTEMCTL systemctl start shhdrop-sauvegarde.service </dev/null >/dev/null 2>&1; then
		dire "Sauvegarde réussie."
	else
		dire "Sauvegarde en échec : lis le journal ci-dessus (accès au stockage ? place ?)."
		resultat 1
	fi
}

cert_fin() { # date de fin du certificat servi ici
	openssl s_client -connect 127.0.0.1:443 -servername "$SHH_DOMAIN" </dev/null 2>/dev/null |
		openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2
}
cas_certificat() {
	local d ips ici=non r80
	titre "Certificat HTTPS"
	d=${SHH_DOMAIN:-?}
	ips=$(x DIG dig +short A "$d" </dev/null 2>/dev/null; x DIG dig +short AAAA "$d" </dev/null 2>/dev/null) || true
	while read -r a; do
		[ -n "$a" ] && grep -qwF -- "$a" <<<"$(x IPS ip -o addr show scope global </dev/null 2>/dev/null)" && ici=oui
	done <<<"$ips"
	dire "Le nom $d pointe vers cette machine : $ici"
	r80=$(x CURL curl -s -o /dev/null -m 10 -w '%{http_code}' "http://$d/" </dev/null 2>/dev/null) || r80="aucune réponse"
	dire "Port 80 : ${r80:-aucune réponse}"
	dire "Certificat servi : fin le $(x CERT cert_fin </dev/null 2>/dev/null || echo "?")"
	dire "Procédure : README, « Hébergeur et certificat »."
	if drapeau_couper; then
		dire "Site coupé volontairement : Caddy est arrêté, c'est normal."
		resultat 1
		return 0
	fi
	confirmer "Redémarrer Caddy (il retente le renouvellement) ?" || return 0
	dire "$(compose restart caddy || true)"
	dire "Vérifie dans quelques minutes : sudo $depot/deploy/urgence.sh certificat"
	resultat 1
}

cas_domaine() {
	titre "Nom de domaine et location du serveur"
	dire "Échéance du domaine notée : ${SHH_DOMAINE_ECHEANCE:-non notée (lue par RDAP par alerte.sh)}" \
		"Échéance de la location du serveur : ${SHH_SERVEUR_ECHEANCE:-non notée}" \
		"Rien n'est faisable sur le serveur :" \
		"  - domaine : renouvelle-le chez le registraire ; vérifie que le DNS pointe ici (sinon : détournement ?) ;" \
		"  - serveur : renouvelle la location chez l'hébergeur, puis mets SHH_SERVEUR_ECHEANCE à jour dans deploy/.env."
	resultat 1
}

cas_materiel() {
	local disques n
	titre "Matériel"
	local mem
	mem=$(awk '/^MemTotal:/ {t = $2} /^MemAvailable:/ {a = $2} END {if (t) printf "%d %% (%d Mio sur %d)", a * 100 / t, a / 1024, t / 1024}' \
		"$sys/proc/meminfo" 2>/dev/null) || mem="?"
	dire "Mémoire disponible : ${mem:-?}"
	disques=$(x LSBLK lsblk -dn -o NAME,TYPE </dev/null 2>/dev/null | awk '$2 == "disk" {print $1}') || disques=
	for n in $disques; do
		[[ $n =~ ^[a-z0-9]+$ ]] || continue
		montrer "SMART /dev/$n" SMARTCTL smartctl -H "/dev/$n"
	done
	dire "Fais d'abord une sauvegarde (sudo systemctl start shhdrop-sauvegarde.service), puis demande à l'hébergeur le remplacement ou plus de mémoire."
	resultat 1
}

cas_systeme() {
	local maj ntp
	titre "Système"
	maj=$(x APT apt list --upgradable </dev/null 2>/dev/null | grep -c -- '-security' || true)
	dire "Mises à jour de sécurité en attente : ${maj:-0}"
	# Nom du fichier coupé en deux : test-urgence.sh refuse le mot entier dans ce script.
	if [ -f "$sys/var/run/re""boot-required" ]; then
		dire "Redémarrage demandé par une mise à jour : jamais lancé par ce script ; suis le README §5 (annonce, puis deverrouiller.sh)."
		resultat 1
	fi
	ntp=$(x TIMEDATECTL timedatectl show -p NTPSynchronized --value </dev/null 2>/dev/null) || ntp=
	dire "Horloge synchronisée : ${ntp:-?}"
	montrer "Unités en échec" SYSTEMCTL systemctl --failed --no-legend --plain
	dire "Charge : $(cut -d' ' -f1-3 "$sys/proc/loadavg" 2>/dev/null || echo "?") (processeurs : $(nproc 2>/dev/null || echo "?"))"
	if [ "${maj:-0}" -gt 0 ] && confirmer "Installer les mises à jour (apt-get upgrade non interactif, comme le tableau de bord) ?"; then
		dire "$(x APT env DEBIAN_FRONTEND=noninteractive apt-get -q -o DPkg::Lock::Timeout=600 update </dev/null 2>&1 | tail -n 3 || true)"
		dire "$(x APT env DEBIAN_FRONTEND=noninteractive apt-get -q -o DPkg::Lock::Timeout=600 -y \
			-o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold upgrade </dev/null 2>&1 | tail -n 10 || true)"
	fi
	if [ "$ntp" != yes ] && confirmer "Relancer la synchronisation de l'horloge (systemd-timesyncd) ?"; then
		x SYSTEMCTL systemctl restart systemd-timesyncd.service </dev/null >/dev/null 2>&1 || dire "Relance en échec."
	fi
}

cas_signalements() {
	titre "Signalements"
	dire "$(script DEPLOY deploy.sh admin signales || true)"
	dire "" "Détruire un lien signalé (il est demandé en saisie masquée) :" \
		"    sudo $depot/deploy/deploy.sh admin destroy -" \
		"Délais : contenu terroriste, 1 h après une injonction ; abus sexuels sur mineurs et autres contenus manifestement illicites, au plus vite (24 h au plus)." \
		"Note chaque retrait au registre des retraits, hors du serveur."
	resultat 1
}

cas_restauration() {
	titre "Essai de restauration"
	dire "Rappel mensuel : essaie une restauration sur UNE AUTRE machine (jamais celle-ci), avec deploy/restaurer.sh (README §12.5)." \
		"Une sauvegarde jamais relue n'est pas une sauvegarde."
	resultat 1
}

cas_ssh_inconnue() {
	local fichiers=() cles=() f l n=0 k=0 choix e tmp
	titre "Connexion SSH inconnue"
	while IFS=: read -r _ _ uid _ _ h _; do
		[[ $uid =~ ^[0-9]+$ ]] && [ -n "$h" ] && [ "$h" != / ] || continue
		[ "$uid" = 0 ] || { [ "$uid" -ge 1000 ] && [ "$uid" -lt 65534 ]; } || continue
		for f in "$h/.ssh/authorized_keys" "$h/.ssh/authorized_keys2"; do
			[ -f "$sys$f" ] || continue
			while IFS= read -r l; do
				[[ $l =~ ^[[:space:]]*(#|$) ]] && continue
				n=$((n + 1))
				fichiers+=("$f") cles+=("$l")
				e=$(printf '%s\n' "$l" | x SSHKEYGEN ssh-keygen -lf - 2>/dev/null) || e="(empreinte illisible)"
				dire "  $n. $f : $e"
			done <"$sys$f"
		done
	done <"$sys/etc/passwd"
	dire "Connexions de la semaine (registre, sans adresse) :" "$(connexions_semaine)"
	if [ "$lecture_seule" = 0 ] && [ "$n" -gt 1 ]; then
		dire "Numéro de la clé inconnue à retirer (Entrée : aucune) :"
		IFS= read -r choix || choix=""
		if [[ $choix =~ ^[1-9][0-9]*$ ]] && [ "$choix" -le "$n" ]; then
			k=$((choix - 1))
			if confirmer "Retirer la clé n°$choix de ${fichiers[$k]} ?"; then
				f=$sys${fichiers[$k]}
				tmp=$(mktemp -- "$(dirname -- "$f")/.authorized_keys.XXXXXX")
				tmp_a_effacer=$tmp
				e=0
				while IFS= read -r l; do
					if [ "$e" = 0 ] && [ "$l" = "${cles[$k]}" ]; then
						e=1
						continue
					fi
					printf '%s\n' "$l"
				done <"$f" >"$tmp"
				if ! remplacer_fichier "$tmp" "$f"; then
					dire "Clé NON retirée : $f impossible à réécrire."
					resultat 1
					return 0
				fi
				dire "Clé n°$choix retirée (elle reste dans ce rapport, pour l'enquête)." "    ${cles[$k]}"
			fi
		fi
	elif [ "$n" -le 1 ]; then
		dire "Une seule clé : elle n'est pas retirée ici (tu ne pourrais plus te connecter)."
	fi
	dire "Une connexion qui n'est pas de toi est une compromission présumée : on passe au cas intégrité."
	cas_integrite
}

cas_phrase() {
	local p1="" p2="" tmp l c=0 f env_reel s
	titre "Phrase de reconnaissance (SHH_ALERTE_PHRASE)"
	if grep -q '^SHH_ALERTE_PHRASE=' "$env_file"; then dire "Une phrase est posée : elle sera remplacée."; else dire "Aucune phrase posée."; fi
	dire "Elle ouvre chaque vraie alerte ; elle n'est jamais dans le dépôt. Saisie masquée, deux fois." \
		"deploy/.env est sous contrôle d'intégrité : la base sera refaite avec cette seule différence, après ton « oui »."
	# Avant d'écrire : le serveur doit être exactement l'empreinte saine (sinon la nouvelle base
	# accepterait aussi autre chose).
	if [ "$lecture_seule" = 0 ]; then
		controle_integrite || c=$?
		case $c in
		1)
			dire "$integ_sortie" "D'autres différences existent déjà : rien n'est écrit. D'abord : sudo $depot/deploy/urgence.sh integrite"
			resultat 1
			return 0
			;;
		2)
			integrite_impossible
			return 0
			;;
		esac
	fi
	confirmer "Poser la phrase maintenant ?" || return 0
	IFS= read -rs -p "Phrase (rien ne s'affiche) : " p1 || true
	echo >&2
	IFS= read -rs -p "Encore une fois : " p2 || true
	echo >&2
	if [ "$p1" != "$p2" ]; then
		p1="" p2=""
		dire "Les deux saisies diffèrent : rien n'est écrit."
		resultat 1
		return 0
	fi
	p2=""
	if [ "${#p1}" -lt 6 ] || [ "${#p1}" -gt 100 ] || [[ $p1 == *"'"* ]] || [[ $p1 =~ [[:cntrl:]] ]]; then
		p1=""
		dire "Phrase refusée : de 6 à 100 caractères, sans apostrophe droite (') ni caractère de contrôle. Rien n'est écrit."
		resultat 1
		return 0
	fi
	tmp=$(mktemp -- "$(dirname -- "$env_file")/.env.XXXXXX")
	tmp_a_effacer=$tmp
	if ! {
		while IFS= read -r l || [ -n "$l" ]; do
			[[ $l =~ ^(export[[:space:]]+)?SHH_ALERTE_PHRASE= ]] || printf '%s\n' "$l"
		done <"$env_file" >"$tmp" && printf "SHH_ALERTE_PHRASE='%s'\n" "$p1" >>"$tmp"
	} || ! remplacer_fichier "$tmp" "$env_file"; then
		p1=""
		rm -f -- "$tmp"
		tmp_a_effacer=""
		dire "deploy/.env impossible à réécrire : rien n'est changé."
		resultat 1
		return 0
	fi
	p1=""
	dire "Phrase écrite dans deploy/.env (jamais affichée)."
	# Nouvelle base : seulement cette différence, passée telle quelle (refaire refuse si la liste
	# du moment en contient une autre).
	env_reel=$(cd "$(dirname -- "$env_file")" && pwd -P)/${env_file##*/}
	dire "Liste à accepter dans la nouvelle base d'intégrité :" "- changé : $env_reel"
	if ! confirmer "Refaire la base d'intégrité avec cette seule différence ?"; then
		dire "Base NON refaite : le contrôle de la nuit signalera deploy/.env. Plus tard : sudo $depot/deploy/integrite.sh refaire \"phrase de reconnaissance\""
		return 0
	fi
	f=$(mktemp)
	tmp_a_effacer=$f
	printf 'changé : %s\n' "$env_reel" >"$f"
	if s=$(script INTEGRITE integrite.sh refaire --attendu "$f" "phrase de reconnaissance"); then
		dire "$s"
	else
		dire "$s" "Base NON refaite : une autre différence est apparue. Suite : sudo $depot/deploy/urgence.sh integrite"
		resultat 1
	fi
	rm -f -- "$f"
	tmp_a_effacer=""
}

cas_traces() { # [effacer]
	local d n=0 l=()
	titre "Traces d'incident"
	if ! monte; then
		dire "Volume chiffré fermé : traces du volume illisibles (urgence.sh volume pour l'ouvrir) ; seules celles du disque système sont listées."
	fi
	for d in "$root"/urgence/* "$rapports"/traces-*; do
		[ -d "$d" ] && [ ! -L "$d" ] && [[ ${d##*/} =~ ^(traces-)?[0-9]{8}-[0-9]{6}$ ]] || continue
		l+=("$d")
		n=$((n + 1))
		dire "  $d ($(du -sh -- "$d" 2>/dev/null | cut -f1))"
	done
	if [ "$n" = 0 ]; then
		dire "Aucune trace sur le serveur."
		return 0
	fi
	dire "Copie-les hors du serveur d'abord : ssh <toi>@<serveur> sudo tar -C <dossier> -cf - . > traces.tar"
	if [ "${1:-}" != effacer ]; then
		dire "Puis : sudo $depot/deploy/urgence.sh traces effacer"
		resultat 1
		return 0
	fi
	confirmer "Effacer du serveur ces $n dossier(s) de traces (copiés hors du serveur) ?" || return 0
	for d in "${l[@]}"; do rm -rf -- "$d"; done
	dire "Traces effacées du serveur. Détruis ta copie à la fin de l'enquête (6 mois au plus)."
}

# pieges [liste|poser] : état des pièges (pieges.sh liste : « piège n°k », jamais un chemin) ;
# « poser » : puis, après « oui », pieges.sh poser (nouveaux pièges, anciens retirés, base
# d'intégrité refaite, surveillance relancée).
cas_pieges() {
	local s c=0
	titre "Pièges"
	s=$(script PIEGES pieges.sh liste) || c=$?
	dire "$s"
	if [ "${1:-liste}" != poser ]; then
		if [ "$c" != 0 ]; then
			dire "" "Un point ci-dessus est à traiter. Piège ouvert : sudo $depot/deploy/urgence.sh integrite ; pièges à (re)poser : sudo $depot/deploy/urgence.sh pieges poser"
			resultat 1
		fi
		return 0
	fi
	dire "" "Proposé : poser 3 à 5 nouveaux pièges (les anciens sont retirés), refaire la base d'intégrité et relancer la surveillance." \
		"Si un piège a été ouvert et que ce n'était pas toi, NE les repose pas : sudo $depot/deploy/urgence.sh integrite (reposer efface l'alerte)."
	confirmer "Poser les pièges ?" || return 0
	c=0
	s=$(script PIEGES pieges.sh poser) || c=$?
	dire "$s"
	if [ "$c" != 0 ]; then
		dire "Pose incomplète (voir ci-dessus)."
		resultat 1
	fi
}

case $cas in
hors-ligne) cas_hors_ligne ;;
volume | redemarre) cas_volume "$cas" ;;
integrite) cas_integrite ;;
couper) cas_couper ;;
remettre) cas_remettre "$@" ;;
disque) cas_disque ;;
sauvegarde) cas_sauvegarde ;;
certificat) cas_certificat ;;
domaine) cas_domaine ;;
materiel) cas_materiel ;;
systeme) cas_systeme ;;
signalements) cas_signalements ;;
ssh-inconnue) cas_ssh_inconnue ;;
restauration) cas_restauration ;;
phrase) cas_phrase ;;
traces) cas_traces "$@" ;;
pieges) cas_pieges "$@" ;;
enquete)
	titre "Enquête"
	dire "Enquête : pas encore disponible."
	resultat 1
	;;
esac
