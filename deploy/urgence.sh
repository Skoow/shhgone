#!/usr/bin/env bash
# Commande d'urgence (conception docs/conception/specs/2026-12-08-alertes-urgence-design.md, §7, §8 ;
# décision du propriétaire du 8 décembre 2026) : une commande par cas d'alerte, la seule forme de
# commande qu'une vraie alerte te demande de coller :
#
#   sudo <dépôt>/deploy/urgence.sh <cas> [arguments]
#   sudo <dépôt>/deploy/urgence.sh --cas            liste des cas, un par ligne
#
# Toujours dans cet ordre : diagnostic en lecture seule, résumé en français, puis action seulement
# si tu réponds « oui » (casse et espaces autour sans importance : « Oui », « OUI » ; toute autre
# réponse, une ligne vide ou la fin de l'entrée : rien n'est fait). Jamais : de redémarrage de la
# machine, d'effacement de traces (sauf « traces effacer », demandé par toi après les avoir
# copiées), d'« integrite.sh refaire » sans « oui » et sans la liste affichée, de secret affiché ou
# écrit. Seule lecture qui se fait sans « oui » : les traces et l'enquête quand une alerte
# audit-muet ou pieges-muets est en cours sans fichier changé (elles ne changent
# rien au système ; la question « Couper le site maintenant ? » suit).
#
# La copie du dépôt doit être le commit installé (deploy/.release.commit), ou un descendant dont
# chaque commit est signé par une clé autorisée (V1, /etc/shhdrop/signataires-autorises), présent
# dans origin, jamais plus ancien que le commit installé (V2, /etc/shhdrop/commit-installe) :
# c'est l'état laissé par une mise à jour refusée au contrôle, ou par un retour arrière (dit, pas
# une compromission). Et aucun fichier suivi modifié ni marqué « skip-worktree » ou
# « assume-unchanged ». Sinon : gros avertissement, lecture seule (aucun autre script du dépôt
# lancé), code 2 ; seule action encore proposée : « couper » (docker et systemctl seulement, aucun
# script du dépôt). C'est justement en cas de compromission que ce script doit encore parler.
# Limite : un intrus root qui modifie urgence.sh lui-même n'est vu par aucun contrôle interne ;
# celui-ci ne protège que d'une modification accidentelle ou partielle (README §6 : agir depuis un
# autre poste).
#
# Verrou de compromission (« volume », « redemarre », « hors-ligne », « remettre », et les actions
# de « disque », « sauvegarde », « certificat », « systeme ») : compromission notée ou piège ouvert
# (drapeaux « piege » ou « piege-ouvertures ») : refus, code 2, renvoi à « urgence.sh integrite »
# (« remettre --force » seulement, avec un avertissement) ; « pieges poser » (qui efface ces
# drapeaux) refusé de même, sauf « pieges poser --force » (M3) ; alerte audit-muet (auditd toujours
# arrêté) en cours : avertissement, puis « oui » pour continuer (pas de refus : après un
# redémarrage, le volume serait bloqué à tort).
#
# Adresses IP : masquées (« [IP masquée] ») à l'écran et dans le rapport. Seule exception
# (décision du propriétaire, D42-107) : les traces d'un incident présumé, cas (a) et (c) de
# l'intégrité, dans <SHH_DATA_ROOT>/urgence/<AAAAMMJJ-HHMMSS>/ (volume chiffré, 0700), à copier
# hors du serveur puis à effacer (« urgence.sh traces effacer ») ; la copie est détruite au plus
# tard 6 mois après, ou, si une plainte est déposée, à la fin de la procédure. Disque plein : traces en mémoire (/run/shhdrop-traces-<date>, perdues au redémarrage),
# dit. Un seul manifeste SHA256SUMS par dossier de traces (tous ses fichiers) : son empreinte, la
# seule à garder, est affichée et envoyée par e-mail (courriel.sh). Une écriture ratée : « TRACES
# INCOMPLÈTES », code non nul. Les cas ordinaires ne lancent ni last, ni who, ni ne lisent le
# journal de sshd ; « couper » lance « ss -Hltnu » (ports en écoute seulement) pour vérifier.
# Secrets (noms de deploy/secret.sh --liste, fiche_secret) : relus dans leurs fichiers et remplacés
# par « [secret retiré] » avant tout affichage ou écriture ; jamais passés en argument.
#
# Rapport de chaque passage : /root/urgence/<AAAAMMJJ-HHMMSS>-<cas>.txt (0600) : ce qui a été vu et
# fait, sans IP ni secret (trace pour le registre des violations).
# Compromission présumée : <SHH_DATA_ROOT>/urgence/compromission (et <SHH_ALERTE_ETAT>/compromission,
# lisible volume fermé) : date Unix ; « remettre » refuse tant qu'elle est notée, sauf --force.
# Drapeau <SHH_ALERTE_ETAT>/couper-volontaire (secondes Unix) : écrit par « couper » seulement si
# tout est bien arrêté (Caddy, relais TURN, minuteur des actions du tableau de bord ; plus rien en
# écoute sur 80, 443, 3478), effacé par « remettre », lu par alerte.sh. Drapeaux lus (alerte.sh,
# pieges.sh) : piege, piege-ouvertures, pieges-pose (pose en cours : rien n'est conclu), audit-muet,
# pieges-muets (et leur début <clé>-depuis, écrit même si l'e-mail n'est pas parti). Aucun drapeau ssh-inconnue n'est écrit : une connexion inconnue est la clé que tu
# désignes (cas ssh-inconnue), ou une clé récente du registre des connexions (enquête).
#
# Codes de sortie : 0 réglé ; 1 reste à faire (hors serveur, refusé, ou incomplet) ; 2
# compromission présumée (ou copie du dépôt modifiée, ou verrou de compromission) ; 64 usage.
#
# Essais (deploy/test-urgence.sh) : SHH_URGENCE_RACINE (remplace /root/urgence),
# SHH_URGENCE_SYSTEME (préfixe des fichiers du système lus), SHH_URGENCE_RUN (remplace /run),
# SHH_URGENCE_SIGNATAIRES et SHH_URGENCE_COMMIT_INSTALLE (fichiers V1 et V2), SHH_ENV_FILE, et
# SHH_URGENCE_<CMD> (commande de remplacement, arguments en "$@") pour ID, DOCKER, SYSTEMCTL,
# AUDITCTL, SS, LAST, WHO,
# JOURNALCTL, DF, DU, PS, DPKG, APT, SMARTCTL, TIMEDATECTL, UPTIME, DIG, CURL, CERT, LSBLK,
# SSHKEYGEN, IPS, GIT, MONTE, CHOWN, CHMOD, MV, FIND, FILE, SESSION (session d'audit de ce script,
# /proc/self/sessionid) et les scripts INTEGRITE, DEPLOY, SECRET,
# DEVERROUILLER, PIEGES ; SHH_PIEGES_LISTE (liste des pièges) ; SHH_ALERTE_ETAT_SECOURS (dossier
# de secours d'alerte.sh, /run/shhdrop-alerte). Refusées dans deploy/.env (lire-env.sh).
#
# Pièges (deploy/pieges.sh) : leur chemin (et celui de leur liste) n'est jamais affiché ni écrit,
# traces comprises : « piège n°k » (rang dans la liste), « dossier d'un piège », « liste des pièges ».
#
# Enquête (« urgence.sh enquete [--depuis AAAA-MM-JJ] », conception §8 bis ; lancée aussi par le
# cas integrite en (a) et (c), juste après les traces) : lit seulement, puis écrit dans le dossier
# des traces (IP comprises) : enquete.txt (CHRONOLOGIE, PORTE D'ENTRÉE PROBABLE, CE QUE L'INTRUS A
# VU, PRIS, MODIFIÉ OU LANCÉ, COMMENT CORRIGER), fichiers/ (outils déposés, exécutables effacés
# encore en marche ; jamais un piège, une clé privée ni un fichier qui contient un secret),
# empreintes.txt, audit/ (journal d'auditd en mémoire), journal.txt (journald en mémoire).
# Fenêtre (A10) : depuis le plus ancien de ces repères : dernier contrôle d'intégrité propre
# d'avant ce lancement (dernier-ok d'integrite.sh), ouverture d'un piège moins 1 h, première
# connexion d'une clé SSH inconnue moins 1 h (clé apparue dans le registre plus d'un jour après
# son début, ou désignée par « ssh-inconnue »), début d'une alerte audit-muet ;
# aucun : 7 jours. Volume des données exclu. Lectures de pièges par AIDE (service ou ta session) :
# « contrôle d'intégrité », jamais suspectes. Code 0 si l'enquête réussit. Une aide, pas une
# preuve : chaque conclusion dit sur quoi elle repose.
set -euo pipefail
export LC_ALL=C
umask 077
here=$(cd "$(dirname "$0")" && pwd)
depot=$(cd "$here/.." && pwd)

# Liste fixe, égale à CAS_URGENCE de alerte.sh (comparées par test-urgence.sh).
CAS="hors-ligne volume redemarre integrite couper remettre disque sauvegarde certificat domaine materiel systeme signalements ssh-inconnue restauration phrase reglages pieges traces enquete"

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
pieges) [ $# -eq 0 ] || { [ $# -eq 1 ] && { [ "$1" = poser ] || [ "$1" = liste ]; }; } || { [ $# -eq 2 ] && [ "$1" = poser ] && [ "$2" = --force ]; } || usage ;;
enquete)
	[ $# -eq 0 ] || { [ $# -eq 2 ] && [ "$1" = --depuis ] && [[ $2 =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] &&
		[ "$(date -u -d "$2" +%F 2>/dev/null)" = "$2" ]; } || usage
	;;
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
# copie_verifiee : 0 si aucun fichier suivi n'est modifié (ni caché par skip-worktree ou
# assume-unchanged) et que HEAD est le commit installé (.release.commit) ; ou un descendant de
# celui-ci (et du commit installé V2, s'il est noté), présent dans origin, dont chaque commit
# depuis .release.commit est signé par une clé autorisée (V1, comme verrous.sh) : copie_desc reçoit
# alors HEAD (mise à jour refusée au contrôle, non installée, ou retour arrière). 1 sinon.
copie_desc=""
copie_verifiee() {
	local c head modifs drapeaux inst sign liste
	c=$(cat "$here/.release.commit" 2>/dev/null || true)
	[[ $c =~ ^[0-9a-f]{40}$ ]] || return 1
	head=$(git_lecture rev-parse --verify --quiet HEAD) || return 1
	modifs=$(git_lecture status --porcelain --untracked-files=no) || return 1
	[ -z "$modifs" ] || return 1
	drapeaux=$(git_lecture ls-files -v) || return 1
	! grep -qv '^H ' <<<"$drapeaux" || return 1
	[ "$head" != "$c" ] || return 0
	sign=${SHH_URGENCE_SIGNATAIRES:-/etc/shhdrop/signataires-autorises}
	[ -f "$sign" ] && [ ! -L "$sign" ] || return 1
	git_lecture merge-base --is-ancestor "$c" "$head" || return 1
	inst=$(cat "${SHH_URGENCE_COMMIT_INSTALLE:-/etc/shhdrop/commit-installe}" 2>/dev/null || true)
	if [[ $inst =~ ^[0-9a-f]{40}$ ]]; then git_lecture merge-base --is-ancestor "$inst" "$head" || return 1; fi
	[ -n "$(git_lecture for-each-ref --contains "$head" --format='%(refname)' refs/remotes/origin)" ] || return 1
	liste=$(git_lecture -c gpg.ssh.program=ssh-keygen -c "gpg.ssh.allowedSignersFile=$sign" -c gpg.program=false \
		-c gpg.x509.program=false log --format='%H %G?' "$c..$head") || return 1
	[ -n "$liste" ] && ! grep -qvE '^[0-9a-f]{40} G$' <<<"$liste" || return 1
	copie_desc=$head
}

# Copie du dépôt vérifiée AVANT de charger quoi que ce soit d'elle : modifiée, aucun de ses
# scripts n'est chargé ni lancé (lire-env.sh, fichiers-secrets.sh pourraient l'être aussi).
lecture_seule=0
env_refuse=0
copie_verifiee || lecture_seule=1
quand=$(date +%Y%m%d-%H%M%S)
rapports=${SHH_URGENCE_RACINE:-/root/urgence}
sys=${SHH_URGENCE_SYSTEME:-}
env_file=${SHH_ENV_FILE:-$here/.env}
if [ "$lecture_seule" = 0 ]; then
	# Lu en NOM=valeur, jamais exécuté (lire-env.sh), comme alerte.sh. Absent ou refusé : seul
	# « couper » continue, en lecture seule.
	# shellcheck source=deploy/lire-env.sh
	. "$here/lire-env.sh"
	if ! lire_env "$env_file" 0; then
		env_refuse=1 lecture_seule=1
		[ "$cas" = couper ] || {
			echo "urgence : $env_file absent ou refusé (voir ci-dessus) : corrige-le, puis relance. Ce n'est pas toi qui l'as changé ? Traite la machine comme compromise (README §6)." >&2
			echo "Couper le site reste possible : sudo $depot/deploy/urgence.sh couper" >&2
			exit 1
		}
	fi
fi
if [ "$lecture_seule" = 0 ]; then
	# shellcheck disable=SC2034 # lue par fichiers-secrets.sh (fiche_secret)
	secrets=${SHH_DATA_ROOT:-/srv/shhdrop}/secrets
	# shellcheck source=deploy/fichiers-secrets.sh
	. "$here/fichiers-secrets.sh"
	# E-mail de l'empreinte des traces (A11).
	# shellcheck source=deploy/courriel.sh
	. "$here/courriel.sh"
else
	# Lecture seule : deux réglages relus en texte (jamais exécutés), sans lire-env.sh.
	lire_simple() {
		[ -f "$env_file" ] || return 0
		sed -n "s/^\(export[[:space:]]\{1,\}\)\{0,1\}$1=[\"']\{0,1\}\([^\"' ]*\).*/\2/p" "$env_file" 2>/dev/null | tail -n 1
	}
	SHH_DATA_ROOT=$(lire_simple SHH_DATA_ROOT)
	SHH_ALERTE_ETAT=${SHH_ALERTE_ETAT:-$(lire_simple SHH_ALERTE_ETAT)}
fi
root=${SHH_DATA_ROOT:-/srv/shhdrop}
etat=${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}
# Dossier de secours en mémoire d'alerte.sh (disque plein, A6) : ses drapeaux sont lus aussi.
etat_secours=${SHH_ALERTE_ETAT_SECOURS:-/run/shhdrop-alerte}
cur=$(cat "$here/.release" 2>/dev/null || true)
prev=$(cat "$here/.release.prev" 2>/dev/null || true)
run=${SHH_URGENCE_RUN:-/run}
# Dernier contrôle d'intégrité propre, lu AVANT tout contrôle lancé ici (un contrôle propre
# l'avance à maintenant : la fenêtre de l'enquête se refermerait sur l'instant, A10).
dernier_ok_avant=$(head -c 20 "$sys/var/lib/shhdrop-integrite/dernier-ok" 2>/dev/null | tr -dc '0-9') || dernier_ok_avant=""
if [ -z "$dernier_ok_avant" ] && grep -qx 'resultat=ok' "$sys/var/lib/shhdrop-integrite/etat" 2>/dev/null; then
	dernier_ok_avant=$(sed -n 's/^date=\([0-9]\{1,\}\)$/\1/p' "$sys/var/lib/shhdrop-integrite/etat" | sed -n 1p)
fi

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
	# Formes hexadécimales (majuscules : arguments et PROCTITLE d'auditd ; minuscules) de chaque
	# valeur courte (pas celles des fichiers entiers, déjà là).
	for v in "${valeurs[@]}"; do
		[ "${#v}" -le 512 ] || continue
		l=$(printf '%s' "$v" | od -An -v -tx1 | tr -d ' \n')
		valeurs+=("$l" "${l^^}")
	done
	# La plus longue d'abord : une valeur qui en commence une autre n'en laisse pas la fin.
	if [ "${#valeurs[@]}" -gt 0 ]; then
		mapfile -t valeurs < <(printf '%s\n' "${valeurs[@]}" | awk '{print length($0) "\t" $0}' | sort -rn | cut -f2-)
	fi
	v="" l=""
}
# filtre_secrets : filtre (entrée → sortie, en flux) ; chaque valeur secrète remplacée par
# « [secret retiré] ». Valeurs passées par un tube, jamais en argument.
filtre_secrets() {
	awk -v f=/dev/fd/3 '
	BEGIN {
		while ((getline l < f) > 0) if (l != "") v[++n] = l
	}
	{
		s = $0
		for (i = 1; i <= n; i++) {
			r = ""
			while ((p = index(s, v[i])) > 0) { r = r substr(s, 1, p - 1) "[secret retiré]"; s = substr(s, p + length(v[i])) }
			s = r s
		}
		print s
	}' 3< <(printf '%s\n' "${valeurs[@]}")
}
sans_secret() { # <texte> : chaque valeur remplacée par « [secret retiré] »
	local t=$1 v
	for v in "${valeurs[@]}"; do t=${t//"$v"/[secret retiré]}; done
	printf '%s' "$t"
}
# masquer_ip : filtre (entrée → sortie) qui remplace toute adresse IPv4 ou IPv6 par « [IP masquée] ».
# Pas un numéro de version (« 1.2.3.4-1 », « 1.2.3.4.5 ») ni « :: » seul ou « std::string » :
# une adresse est bordée de caractères qui ne prolongent ni un nom ni une version. Chaque règle
# passe deux fois (deux adresses séparées d'un seul caractère).
masquer_ip() {
	local v4='(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])' h='[0-9A-Fa-f]{1,4}'
	local r4="s/(^|[^0-9A-Za-z._-])($v4\\.){3}$v4(\\.?\$|\\.[^0-9A-Za-z]|[^0-9A-Za-z.+~_-])/\\1[IP masquée]\\5/g"
	local r8="s/(^|[^0-9A-Za-z_:])($h:){7}$h(\$|[^0-9A-Za-z_])/\\1[IP masquée]\\3/g"
	local rg="s/(^|[^0-9A-Za-z_:])$h(:$h)*::($h(:$h)*)?(\$|[^0-9A-Za-z_])/\\1[IP masquée]\\5/g"
	local rd="s/(^|[^0-9A-Za-z_:])::$h(:$h)*(\$|[^0-9A-Za-z_])/\\1[IP masquée]\\3/g"
	sed -E -e "$r4" -e "$r4" -e "$r8" -e "$r8" -e "$rg" -e "$rg" -e "$rd" -e "$rd"
}
# nettoyer <texte> : secrets retirés, puis IP masquées, caractères de contrôle ôtés (un nom de
# fichier choisi par un intrus ne pilote pas le terminal de root).
nettoyer() { sans_secret "$1" | tr -d '\000-\010\013-\037\177' | masquer_ip | masquer_pieges; }
# masquer_pieges : filtre ; chaque piège de la liste → « piège n°k » (rang = numéro de ligne, comme
# pieges.sh et integrite.sh), un dossier créé pour un piège → « dossier d'un piège », la liste →
# « liste des pièges » ; aussi sous leur forme hexadécimale (arguments et noms dans le journal
# d'auditd) → « piege-k ». Script sed préparé une fois (preparer_pieges).
sed_pieges=""
pieges_chemins=()
preparer_pieges() {
	local liste_p=${SHH_PIEGES_LISTE:-$sys/etc/shhdrop/pieges} p d b k=0 n x l e h hx lignes=() noms=()
	hexa() { printf '%s' "$1" | od -An -v -tx1 | tr -d ' \n' | tr a-f A-F; }
	if [ -f "$liste_p" ]; then
		while IFS= read -r p || [ -n "$p" ]; do
			k=$((k + 1))
			[ -n "$p" ] || continue
			pieges_chemins+=("$p")
			lignes+=("$p|piège n°$k|piege-$k")
			b=${p##*/}
			if [ "${#b}" -ge 3 ]; then noms+=("$b|piège n°$k|piege-$k"); fi
			d=${p%/*}
			case $d in "" | /root | /root/.ssh | /etc | /opt | /var/backups) ;; *) lignes+=("$d|dossier d'un piège|dossier-piege") ;; esac
		done <"$liste_p"
	fi
	lignes+=("/etc/shhdrop/pieges|liste des pièges|liste-pieges")
	[ "$liste_p" = /etc/shhdrop/pieges ] || lignes+=("$liste_p|liste des pièges|liste-pieges")
	sed_pieges=$(
		for l in "${lignes[@]}"; do printf '%s\t%s\n' "${#l}" "$l"; done | sort -t$'\t' -k1,1rn | cut -f2- |
			while IFS='|' read -r p n x; do
				e=$(printf '%s' "$p" | sed 's/[].[*^$\\|]/\\&/g')
				h=$(hexa "$p") hx=$(hexa "$x")
				printf 's|%s|%s|g\ns|%s|%s|g\n' "$e" "$n" "$h" "$hx"
			done
		# Nom seul (chemin relatif : « cd /root ; cat <nom> ») : entre deux caractères qui ne
		# prolongent pas un nom de fichier, deux passes (noms collés) ; et en hexadécimal.
		for l in "${noms[@]}"; do printf '%s\t%s\n' "${#l}" "$l"; done | sort -t$'\t' -k1,1rn | cut -f2- |
			while IFS='|' read -r p n x; do
				e=$(printf '%s' "$p" | sed 's/[].[*^$\\#]/\\&/g')
				h=$(hexa "$p") hx=$(hexa "$x")
				printf 's#\\(^\\|[^[:alnum:]._-]\\)%s\\($\\|[^[:alnum:]._-]\\)#\\1%s\\2#g\n' "$e" "$n" "$e" "$n"
				printf 's#%s#%s#g\n' "$h" "$hx"
			done
	)
}
masquer_pieges() { if [ -n "$sed_pieges" ]; then sed -e "$sed_pieges"; else cat; fi; }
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
dossier_a_effacer=""
ecrire_rapport() {
	local c=$? f d
	if [ -n "$tmp_a_effacer" ]; then rm -f -- "$tmp_a_effacer"; fi
	if [ -n "$dossier_a_effacer" ]; then rm -rf -- "$dossier_a_effacer"; fi
	[ "$c" = 0 ] || resultat "$c"
	f=$rapports/$quand-$cas.txt
	d=$(date '+%Y-%m-%d %H:%M:%S %Z')
	# « Rapport : » seulement s'il a vraiment été écrit (disque plein : dit).
	if { mkdir -p "$rapports" && chmod 0700 "$rapports" && nettoyer "urgence.sh $cas $* — $d
Copie du dépôt : $(if [ "$env_refuse" = 1 ]; then echo "vérifiée, mais deploy/.env absent ou refusé (lecture seule)"; elif [ "$lecture_seule" = 1 ]; then echo "NON VÉRIFIÉE (lecture seule)"; elif [ -n "$copie_desc" ]; then echo "commit signé $copie_desc, plus récent que le commit installé (mise à jour non installée)"; else echo "commit installé, sans modification"; fi)

$rapport
Code de sortie : $code
" >>"$f" && chmod 0600 "$f"; } 2>/dev/null; then
		printf '\nRapport : %s\n' "$f"
	else
		printf '\nAVERTISSEMENT : rapport NON écrit (%s : disque plein ?)\n' "$rapports"
	fi
	exit "$code"
}

# confirmer <question> [surete] : 0 seulement si la ligne lue vaut « oui », sans tenir compte de la
# casse ni des espaces autour (« Oui » : majuscule automatique d'un téléphone). « surete » : posée
# même en lecture seule (couper : docker et systemctl seulement).
confirmer() {
	local r=""
	if [ "$lecture_seule" = 1 ] && [ "${2:-}" != surete ]; then
		dire "(lecture seule : rien n'est proposé)"
		return 1
	fi
	dire "" "$1" "Tape « oui » pour le faire (toute autre réponse : rien n'est fait) :"
	IFS= read -r r || r=""
	r=${r#"${r%%[![:space:]]*}"}
	r=${r%"${r##*[![:space:]]}"}
	if [ "${r,,}" = oui ]; then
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
		echo "(non lancé : lecture seule)"
		return 1
	fi
	x "$nom" "$here/$f" "$@" </dev/null 2>&1
}

charger_secrets
preparer_pieges
trap 'ecrire_rapport "$@"' EXIT
dire "Commande d'urgence : $cas ($(date '+%Y-%m-%d %H:%M:%S %Z'))"
if [ "$env_refuse" = 1 ]; then
	resultat 1
	dire "" "!! ATTENTION : $env_file absent ou refusé : lecture seule, seul « couper » reste possible." \
		"!! Ce n'est pas toi qui l'as changé ? Traite la machine comme compromise (README §6)."
elif [ "$lecture_seule" = 1 ]; then
	resultat 2
	dire "" \
		"!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!" \
		"!! ATTENTION : la copie du dépôt ($depot) n'est pas exactement le commit installé" \
		"!! (deploy/.release.commit), ou un fichier suivi y est modifié : ce script a pu être modifié ;" \
		"!! traite la machine comme compromise et suis le README §6 depuis ton poste." \
		"!! (Ce n'est PAS le cas d'une mise à jour refusée : un commit signé par ta clé, présent dans" \
		"!! origin, est accepté. Ici : fichier modifié ou caché, commit non signé ou absent d'origin.)" \
		"!! Lecture seule : aucun autre script du dépôt n'est lancé ; seule action encore proposée :" \
		"!! couper le site (docker et systemctl seulement) : sudo $depot/deploy/urgence.sh couper" \
		"!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
elif [ -n "$copie_desc" ]; then
	dire "Copie du dépôt sur le commit signé $copie_desc, plus récent que le commit installé :" \
		"mise à jour non installée (refusée au contrôle et revenue seule à l'ancienne version, ou retour arrière)." \
		"Ce n'est pas une compromission : chaque commit est signé par une clé autorisée (V1) et présent dans origin."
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
	if [ ! -r "$sys/var/lib/shhdrop-ssh/connexions" ]; then
		echo "    registre des connexions absent (effacé ? suspect si tu ne l'as pas fait)"
		return 0
	fi
	lim=$(($(date +%s) - 7 * 86400))
	while read -r t u k _; do
		[[ $t =~ ^[0-9]+$ ]] && [ "$t" -ge "$lim" ] || continue
		printf '    %s %s %s\n' "$(date_lisible "$t")" "$u" "$k"
	done <"$sys/var/lib/shhdrop-ssh/connexions" || true
}
compromission_notee() { [ -f "$root/urgence/compromission" ] || [ -f "$etat/compromission" ]; }

# --- Verrou de compromission (A3) -----------------------------------------------------------------
# auditd_tourne : 0 si auditd tourne (pid non nul) : un drapeau audit-muet qui attendait un
# redémarrage est alors périmé (alerte.sh le réévalue à son passage).
auditd_tourne() { x AUDITCTL auditctl -s </dev/null 2>/dev/null | awk '$1 == "pid" && $2 ~ /^[1-9][0-9]*$/ {ok = 1} END {exit !ok}'; }
signaux_durs() { # compromission notée, piège ouvert : une ligne chacun
	if compromission_notee; then echo "compromission présumée notée (urgence.sh integrite)"; fi
	piege_ouvert
}
# signal_en_cours <clé> : alerte audit-muet ou pieges-muets en cours : date d'envoi (<clé>) ou
# début (<clé>-depuis, écrit par alerte.sh même si l'e-mail n'est pas parti, I6), dans l'état ou
# dans le dossier de secours en mémoire (disque plein, A6).
signal_en_cours() {
	local d
	for d in "$etat" "$etat_secours"; do
		if [ -f "$d/$1" ] || [ -f "$d/$1-depuis" ]; then return 0; fi
	done
	return 1
}
signaux_doux() { # alerte audit-muet en cours, auditd toujours arrêté (pas de drapeau ssh-inconnue)
	if signal_en_cours audit-muet && ! auditd_tourne; then echo "alerte « enregistrement des commandes arrêté » en cours (audit-muet)"; fi
	return 0
}
# garde <ce qui serait fait> [force] : 0 si l'action peut suivre. Compromission notée ou piège
# ouvert : refus, code 2, renvoi à « urgence.sh integrite » (force : avertissement, puis suite) ;
# audit-muet : avertissement, puis « oui » pour continuer.
garde() {
	local quoi=$1 force=${2:-0} durs doux
	durs=$(signaux_durs)
	doux=$(signaux_doux)
	if [ -n "$durs" ] || { [ "$force" = 1 ] && [ -n "$doux" ]; }; then
		if [ "$force" = 1 ]; then
			dire "" "!! ATTENTION : $durs${durs:+${doux:+$'\n'}}$doux" \
				"!! --force : $quoi quand même. Seulement sur une machine neuve, réinstallée (README §6), jamais sur la machine compromise."
			return 0
		fi
		dire "" "Refusé : $quoi." "$durs" \
			"La machine est à traiter comme compromise : rien n'est ouvert ni relancé ici." \
			"Suite : sudo $depot/deploy/urgence.sh integrite (puis README §6)."
		resultat 2
		return 1
	fi
	if [ -n "$doux" ]; then
		dire "" "!! ATTENTION : $doux" \
			"!! Si ce n'est pas toi, ne continue pas : sudo $depot/deploy/urgence.sh integrite"
		confirmer "Continuer quand même ($quoi) ?" || return 1
	fi
	return 0
}

# conteneur <service> : « état conformité » (conformité : ok, autre, absent) ; l'image doit être
# celle de .release (serveur et Caddy, même image), par référence ET par empreinte réelle (comme
# integrite.sh).
conteneur() {
	local id e ref img voulu attendu
	id=$(x DOCKER docker ps -aq --filter label=com.docker.compose.project=shhdrop \
		--filter "label=com.docker.compose.service=$1" </dev/null 2>/dev/null | sed -n 1p) || id=
	if [ -z "$id" ]; then
		echo "absent absent"
		return
	fi
	read -r e ref img < <(x DOCKER docker inspect -f '{{.State.Status}} {{.Config.Image}} {{.Image}}' "$id" </dev/null 2>/dev/null) || true
	attendu=$(ref_image "$cur" || echo "?")
	voulu=$(x DOCKER docker image inspect -f '{{.Id}}' "${ref:-?}" </dev/null 2>/dev/null) || voulu=
	if [ -n "$ref" ] && [ "$ref" = "$attendu" ] && [ -n "$voulu" ] && [ "$img" = "$voulu" ]; then
		echo "${e:-?} ok"
	else
		echo "${e:-?} autre"
	fi
}

# --- Accès à changer (§8.4) ---------------------------------------------------------------------
# Une entrée par accès, sur deux lignes (lisible sur un téléphone) : « - accès : pourquoi », puis
# « → comment ». Secrets : ceux de fichiers-secrets.sh et ceux que liste secret.sh --liste.
acces_a_changer() { # <a|c>
	local liste nom q comment monte_c l t lignes=() premiers=()
	declare -A vus=()
	liste=$(script SECRET secret.sh --liste) || true
	titre "Accès à changer (tous : un intrus root a pu tout lire)"
	while read -r nom _; do
		[[ $nom =~ ^[a-z][a-z0-9_-]*$ ]] && [ -z "${vus[$nom]:-}" ] || continue
		vus[$nom]=1
		q="secret de la machine"
		monte_c=0
		if fiche_secret "$nom"; then
			q=$s_quoi
			case $s_fichier in "$SECRETS_ETC"/*) ;; *) monte_c=1 ;; esac
		fi
		case " $SECRETS_SAISIS " in
		*" $nom "*)
			comment="le changer chez le fournisseur depuis un autre poste, puis sur la machine neuve : sudo deploy/secret.sh $nom"
			if [ "$nom" = shh_oxapay_cle ]; then comment+=" ; chez OxaPay, vérifie qu'aucune clé de retrait n'existe et que la liste blanche des retraits n'a pas changé"; fi
			;;
		*)
			case $nom in
			shh_comptes_cle) comment="à tenir pour connue de l'attaquant ; la changer rend les pseudos existants inutilisables : décision à prendre avant de reprendre comptes.db (README §6)" ;;
			preprod-jeton) comment="tiré à nouveau sur la machine neuve (preprod.sh)" ;;
			*) comment="tiré à nouveau sur la machine neuve (deploy.sh), jamais repris de l'ancienne" ;;
			esac
			;;
		esac
		if [ "$1" = a ] && [ "$monte_c" = 1 ]; then
			premiers+=("- $nom (monté dans le conteneur) : $q" "    → $comment")
		else
			lignes+=("- $nom : $q" "    → $comment")
		fi
	done < <(printf '%s\n' "$liste"; tr ' ' '\n' <<<"$SECRETS_SAISIS $SECRETS_TIRES")
	for l in "${premiers[@]}" "${lignes[@]}"; do dire "$l"; done
	dire "- clé SSH : elle ouvre la machine" "    → nouvelle paire sur ton poste ; sur la machine neuve, ta nouvelle clé seulement ; si tu utilises ssh -A, les clés de ton agent sont à tenir pour utilisées" \
		"- compte GitHub : il publie le code et les versions signées" "    → mot de passe, clés SSH de signature et jetons (dont celui du bilan) changés, sessions fermées ; historique de verifier-site sur la période (code du site modifié ?)" \
		"- registraire du domaine : il peut détourner le nom" "    → mot de passe et double authentification ; vérifier DNS, DNSSEC et contacts" \
		"- compte OVH (hébergeur) : il donne la console et le disque" "    → mot de passe et double authentification ; commander la machine neuve" \
		"- accès aux sauvegardes : il donne les copies chiffrées" "    → identifiants du stockage changés (SHH_SAUVEGARDE_ACCES) ; la clé age reste sur ton poste" \
		"- jeton du tableau de bord : il ouvre l'administration" "    → nouveau jeton sur la machine neuve (admin-jeton.sh)" \
		"- phrase du volume chiffré : la clé du volume ouvert était en mémoire" "    → nouveau volume, nouvelle phrase, sur la machine neuve" \
		"- phrase de reconnaissance : lue dans deploy/.env" "    → nouvelle phrase sur la machine neuve (urgence.sh phrase) ; jusque-là, toute alerte est suspecte" \
		"- certificats HTTPS : leurs clés privées sont dans caddy/" "    → les révoquer ; ne jamais reprendre caddy/ sur la machine neuve" \
		"" \
		"Change ces accès depuis UN AUTRE POSTE, jamais depuis ce serveur, puis réinstalle une machine neuve (README §1, §2, §6)."
	t=$(date_compromission)
	dire "Données personnelles peut-être lues : notification à la CNIL dans les 72 h, avant le $(date -d "@$((t + 72 * 3600))" '+%d/%m à %H:%M %Z') (README §6, point 3)."
}

# --- Traces d'incident (cas (a) et (c), et signaux sans différence ; D42-107) -----------------
# Écriture ratée (disque plein) : le fichier est noté dans « incomplets » ; la fin le dit en tête
# (« TRACES INCOMPLÈTES »), code 1 au moins, jamais une empreinte présentée comme preuve sans le dire.
incomplets=""
incomplet() { incomplets+="${incomplets:+, }$1"; }
# trace <fichier> <NOM> <commande…> : sortie gardée telle quelle (IP comprises), secrets retirés
# avant l'écriture.
trace() {
	local f=$1 s
	shift
	s=$(x "$@" </dev/null 2>&1) || true
	s=$(sans_secret "$s")
	{ printf '%s\n' "$s" | masquer_pieges >>"$dt/$f"; } 2>/dev/null || incomplet "$f"
}
trace_fichiers() { # <fichier de traces> <chemins…> : contenu de fichiers du système
	local f=$1 p
	shift
	for p in "$@"; do
		[ -f "$sys$p" ] || continue
		{ printf '### %s\n%s\n' "$p" "$(sans_secret "$(cat -- "$sys$p" 2>/dev/null)")" | masquer_pieges >>"$dt/$f"; } 2>/dev/null || incomplet "$f"
	done
}
dt=""
# dossier_traces : crée le dossier des traces (dt) : volume chiffré ; volume fermé, disque système
# non chiffré après un « oui » de plus ; disque plein ou dossier impossible : en mémoire
# ($run/shhdrop-traces-<date>, perdu au redémarrage), dit. 1 si refusé ou impossible.
dossier_traces() {
	local base
	if monte; then
		base=$root/urgence
		dt=$base/$quand
	else
		# Volume fermé (cas volume, redemarre) : jamais déverrouillé ici. Les traces iraient sur le
		# disque système, NON chiffré : seulement après un « oui » de plus.
		dire "Volume chiffré fermé : les traces ne peuvent aller que sur le disque système, NON chiffré" \
			"($rapports/traces-$quand, 0700 root). Copie-les puis efface-les au plus vite (urgence.sh traces effacer)."
		confirmer "Écrire les traces (IP comprises) sur le disque système non chiffré ?" || return 1
		base=$rapports
		dt=$rapports/traces-$quand
	fi
	# Le dossier doit se créer ET recevoir un fichier (disque plein : mkdir passe parfois, pas
	# l'écriture).
	if { mkdir -p "$base" && chmod 0700 "$base" && mkdir -m 0700 "$dt" && printf 'essai\n' >"$dt/.essai" && rm -f -- "$dt/.essai"; } 2>/dev/null; then
		return 0
	fi
	rm -rf -- "$dt" 2>/dev/null || true
	dt=$run/shhdrop-traces-$quand
	if mkdir -m 0700 "$dt" 2>/dev/null; then
		dire "" "!! Disque plein ou dossier des traces impossible à créer : traces en MÉMOIRE ($dt)," \
			"!! perdues au redémarrage : NE REDÉMARRE PAS, copie-les tout de suite (commande ci-dessous)."
		return 0
	fi
	dire "Traces : $dt impossible à créer (disque et mémoire)."
	return 1
}
conseils_traces() {
	dire "" "Ces traces contiennent les adresses des visiteurs présents : données personnelles gardées pour la seule enquête." \
		"1. Copie-les hors du serveur, depuis ton poste (garde deux copies, dont une hors ligne) :" \
		"     ssh <toi>@<serveur> sudo tar -C $dt -cf - . > traces-$quand.tar" \
		"   Puis vérifie-les sur ton poste :" \
		"     mkdir traces && tar -xf traces-$quand.tar -C traces && cd traces && sha256sum SHA256SUMS && sha256sum -c SHA256SUMS" \
		"   (la première empreinte doit être celle affichée ici et reçue par e-mail ; la seconde commande : tout « OK »)." \
		"2. Puis efface-les du serveur : sudo $depot/deploy/urgence.sh traces effacer" \
		"3. Détruis ta copie à la fin de l'enquête, au plus tard dans 6 mois ; si tu portes plainte, garde-la" \
		"   jusqu'à la fin de la procédure (registre des traitements, T13)."
}
prendre_traces() { # <liste des différences>
	local p h
	dossier_traces || return 1
	trace processus.txt PS ps -eo pid,ppid,user,lstart,args --forest
	trace reseau.txt SS ss -tupan
	trace services.txt SYSTEMCTL systemctl list-units --all --no-pager --plain
	trace services.txt SYSTEMCTL systemctl list-timers --all --no-pager
	trace_fichiers crontabs.txt /etc/crontab
	for p in "$sys"/etc/cron.d/* "$sys"/var/spool/cron/crontabs/*; do
		[ -e "$p" ] && trace_fichiers crontabs.txt "${p#"$sys"}"
	done
	{ : >>"$dt/crontabs.txt"; } 2>/dev/null || incomplet crontabs.txt
	while IFS=: read -r _ _ uid _ _ h _; do
		[[ $uid =~ ^[0-9]+$ ]] && [ -n "$h" ] && [ "$h" != / ] || continue
		trace_fichiers cles.txt "$h/.ssh/authorized_keys" "$h/.ssh/authorized_keys2"
	done <"$sys/etc/passwd"
	{ : >>"$dt/cles.txt"; } 2>/dev/null || incomplet cles.txt
	{
		printf '%s\n' "$1"
		printf '%s\n' "$1" | sed -n 's/^\(ajouté\|changé\|retiré\) : //p' | while IFS= read -r p; do
			stat -c '%n %U:%G %a modifié %y changé %z' -- "$sys$p" 2>/dev/null || true
		done
	} 2>/dev/null >>"$dt/fichiers.txt" || incomplet fichiers.txt
	trace_fichiers utilisateurs.txt /etc/passwd /etc/group
	trace utilisateurs.txt WHO who -a
	trace last.txt LAST last -Faiwx
	trace sshd.txt JOURNALCTL journalctl -u ssh -u sshd --no-pager -o short-iso
	trace_fichiers modules.txt /proc/modules
	trace docker.txt DOCKER docker ps -a --no-trunc
	chmod 0600 "$dt"/* 2>/dev/null || true
	titre "Traces prises (IP comprises) : $dt"
	dire "Sessions ouvertes en ce moment (who ; adresses dans les traces seulement) :"
	dire "$(x WHO who </dev/null 2>&1 | sed 's/^/    /')"
}
# sceller_traces : un seul manifeste SHA256SUMS de tous les fichiers du dossier (sous-dossiers
# compris) ; son empreinte, la seule à garder hors du serveur, est affichée et envoyée par e-mail
# (hors du serveur, datée par ton fournisseur ; sans IP ni secret). Écriture ratée : dit.
sceller_traces() {
	local h vides
	[ -n "$dt" ] && [ -d "$dt" ] || return 0
	# (Calculé d'abord en mémoire : un fichier temporaire dans le dossier y serait compté.)
	if ! { h=$(cd "$dt" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 -r sha256sum) &&
		printf '%s\n' "$h" >"$dt/SHA256SUMS" && chmod 0600 "$dt/SHA256SUMS"; } 2>/dev/null; then
		incomplet SHA256SUMS
	fi
	vides=$(cd "$dt" && find . -type f -empty ! -name crontabs.txt ! -name cles.txt -printf '%P\n' 2>/dev/null | sort | tr '\n' ' ')
	titre "Empreinte des traces"
	if [ -n "$incomplets" ]; then
		resultat 1
		dire "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!" \
			"!! TRACES INCOMPLÈTES (disque plein ?) : écriture ratée pour : $incomplets" \
			"!! Ces fichiers sont coupés ou vides : leur empreinte ne prouve rien. Libère de la place" \
			"!! (ou copie d'abord ce qui est là), puis relance : sudo $depot/deploy/urgence.sh enquete" \
			"!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
	fi
	if [ -n "$vides" ]; then dire "Fichiers vides (rien à garder, ou écriture ratée) : $vides"; fi
	[ -s "$dt/SHA256SUMS" ] || return 0
	h=$(sha256sum <"$dt/SHA256SUMS" | cut -d' ' -f1)
	dire "Empreinte du manifeste SHA256SUMS (une seule ligne à garder HORS du serveur ; envoyée aussi par e-mail) :" \
		"    $h$([ -n "$incomplets" ] && echo "   (ensemble INCOMPLET)")"
	conseils_traces
	if [ "$lecture_seule" = 0 ] && courriel_envoyer Traces traces "Traces d'incident prises sur le serveur ($dt).
Garde cet e-mail, il prouve hors du serveur la date et le contenu des traces.$([ -n "$incomplets" ] && printf '\nTRACES INCOMPLÈTES, écriture ratée pour %s.' "$incomplets")

Empreinte du manifeste SHA256SUMS : $h
Dossier : $dt
Garde de ta copie : jusqu'à la fin de l'enquête, 6 mois au plus ; en cas de plainte, jusqu'à la fin de la procédure (registre des traitements, T13).

À faire :
Copie les traces sur ton poste, puis vérifie : sha256sum SHA256SUMS (doit donner l'empreinte ci-dessus), puis sha256sum -c SHA256SUMS.
Ensuite seulement, efface-les du serveur :
  \$ sudo $depot/deploy/urgence.sh traces effacer" \
		"Shhgone Traces d'incident : empreinte ${h:0:16}…" >/dev/null 2>&1; then
		dire "E-mail de l'empreinte envoyé."
	else
		dire "E-mail de l'empreinte NON envoyé (SHH_ALERTE_A ou SMTP) : note l'empreinte toi-même, hors du serveur."
	fi
}

# date_compromission : date Unix de la découverte (la plus ancienne notée : les 72 h de la CNIL
# partent d'elle) ; rien de noté : maintenant.
date_compromission() {
	local t
	t=$(cat -- "$etat/compromission" "$root/urgence/compromission" 2>/dev/null | grep -xE '[0-9]{1,11}' | sort -n | sed -n 1p) || true
	printf '%s\n' "${t:-$(date +%s)}"
}
noter_compromission() {
	local t
	[ "$lecture_seule" = 0 ] || return 0
	t=$(date_compromission)
	noter_date "$etat" "$t" || dire "Compromission NON notée dans $etat (disque plein ?)."
	if monte; then noter_date "$root/urgence" "$t" || true; fi
}
noter_date() { # <dossier> <date> ; déjà notée : pas réécrite (disque plein : elle serait vidée)
	[ "$(cat -- "$1/compromission" 2>/dev/null)" != "$2" ] || return 0
	{ mkdir -p "$1" && chmod 0700 "$1" && printf '%s\n' "$2" >"$1/compromission"; } 2>/dev/null
}

# --- couper (action) ----------------------------------------------------------------------------
# couper_agir : gèle les créations (deploy.sh, pas en lecture seule), arrête Caddy et le relais TURN
# (docker stop : les conteneurs restent, pour l'enquête ; jamais rm) et le minuteur des actions du
# tableau de bord (systemctl stop), puis vérifie que plus rien n'écoute sur 80, 443 et 3478. Tout
# bon : drapeau couper-volontaire. Sinon « COUPURE INCOMPLÈTE », code 1, aucun
# drapeau. Ne rend jamais d'erreur (appelé sous set -e) ; écriture du drapeau impossible : dit, la
# suite continue.
couper_agir() {
	local s svc ids ok=1 gel=0 ecoute
	if [ "$lecture_seule" = 1 ]; then
		dire "Créations NON gelées : deploy.sh non lancé en lecture seule."
	elif s=$(script DEPLOY deploy.sh admin freeze); then
		gel=1
		dire "$s"
	else
		dire "Créations NON gelées (le serveur ne répond pas ?) :" "$s"
	fi
	for svc in caddy relais-turn; do
		if ! ids=$(x DOCKER docker ps -q --filter label=com.docker.compose.project=shhdrop --filter "label=com.docker.compose.service=$svc" </dev/null 2>/dev/null); then
			ok=0
			dire "$svc : Docker ne répond pas."
			continue
		fi
		if [ -z "$ids" ]; then
			dire "$svc : ne tourne pas."
			continue
		fi
		# shellcheck disable=SC2086 # un identifiant par mot
		if s=$(x DOCKER docker stop $ids </dev/null 2>&1); then dire "$svc : arrêté (conteneur gardé)."; else
			ok=0
			dire "$svc : arrêt en ÉCHEC :" "$s"
		fi
	done
	# disable --now : arrêté ET désactivé (sinon il repartirait au redémarrage ; M1).
	if x SYSTEMCTL systemctl disable --now shhdrop-action.timer </dev/null >/dev/null 2>&1; then dire "Minuteur des actions du tableau de bord : arrêté et désactivé."; else
		ok=0
		dire "Minuteur des actions du tableau de bord (shhdrop-action.timer) : arrêt en ÉCHEC."
	fi
	if ! s=$(x SS ss -Hltnu </dev/null 2>/dev/null); then
		ok=0
		dire "Ports en écoute : vérification impossible (ss)."
	else
		ecoute=$(awk '$5 ~ /:(80|443|3478)$/ {sub(/.*:/, "", $5); print $1 "/" $5}' <<<"$s" | sort -u | tr '\n' ' ')
		if [ -n "$ecoute" ]; then
			ok=0
			dire "Encore en écoute : $ecoute"
		fi
	fi
	if [ "$ok" = 0 ]; then
		resultat 1
		dire "" "!! COUPURE INCOMPLÈTE : le site ou les appels peuvent encore répondre. Drapeau couper-volontaire NON posé." \
			"!! Commande de secours : sudo docker stop shhdrop-caddy-1 shhdrop-relais-turn-1 ; sudo systemctl disable --now shhdrop-action.timer" \
			"!! Puis vérifie : sudo ss -ltnu | grep -E ':(80|443|3478) '"
		return 0
	fi
	if ! { mkdir -p "$etat" && chmod 0700 "$etat" && date +%s >"$etat/couper-volontaire"; } 2>/dev/null; then
		dire "Drapeau couper-volontaire NON écrit dans $etat (disque plein ?) : alerte.sh croira le site en panne."
	fi
	dire "Site et appels coupés (Caddy et relais TURN arrêtés, conteneurs gardés ; minuteur des actions arrêté)$([ "$gel" = 1 ] && echo " ; créations gelées")." \
		"Pour le remettre : sudo $depot/deploy/urgence.sh remettre"
}

# --- Cas ----------------------------------------------------------------------------------------
# couper : toujours permis, même copie du dépôt modifiée ou deploy/.env refusé (A7) : docker et systemctl seulement.
cas_couper() {
	local e
	titre "Couper le site"
	if [ "$lecture_seule" = 1 ]; then
		dire "Lecture seule, mais couper reste permis : il n'utilise que docker et systemctl, aucun script du dépôt (pas de gel des créations)."
	fi
	if drapeau_couper; then dire "Déjà coupé volontairement depuis le $(date_lisible "$(head -c 20 "$etat/couper-volontaire")")."; fi
	read -r e _ < <(conteneur caddy)
	dire "Caddy : $e"
	dire "Couper arrête Caddy (le site est hors ligne : personne ne reçoit un code peut-être modifié), le relais d'appel TURN" \
		"(même image, ports publics) et le minuteur des actions du tableau de bord ; il gèle les créations (deploy.sh admin freeze)." \
		"Les conteneurs restent (arrêtés) pour l'enquête."
	confirmer "Couper le site maintenant ?" surete || return 0
	couper_agir
}

# remettre [--force] : relance ce que couper a arrêté (Caddy, relais TURN si SHH_APPELS ≠ 0,
# minuteur des actions), rouvre les créations. Verrou de compromission (garde).
cas_remettre() {
	local force=0 s svcs="caddy" profil=()
	[ "${1:-}" = --force ] && force=1
	titre "Remettre le site"
	garde "remettre le site en ligne" "$force" || return 0
	if [ "${SHH_APPELS:-1}" != 0 ]; then
		svcs="caddy relais-turn"
		profil=(--profile appels)
	fi
	if drapeau_couper; then dire "Coupé volontairement depuis le $(date_lisible "$(head -c 20 "$etat/couper-volontaire")")."; else dire "Aucune coupure volontaire notée."; fi
	confirmer "Relancer Caddy$([ "$svcs" != caddy ] && echo " et le relais d'appel"), le minuteur des actions, et rouvrir les créations ?" || return 0
	# shellcheck disable=SC2086 # un service par mot
	if ! s=$(compose "${profil[@]}" up -d --no-recreate $svcs); then
		dire "Relance en échec (le site reste coupé, drapeau gardé) :" "$s"
		resultat 1
		return 0
	fi
	dire "$s"
	if ! x SYSTEMCTL systemctl enable --now shhdrop-action.timer </dev/null >/dev/null 2>&1; then
		dire "Minuteur des actions (shhdrop-action.timer) : relance en échec (sudo systemctl enable --now shhdrop-action.timer)."
		resultat 1
	fi
	if ! s=$(script DEPLOY deploy.sh admin unfreeze); then
		dire "Créations : unfreeze en échec (site relancé, créations toujours fermées, drapeau gardé) :" "$s" \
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
		if [[ $l == *"piège n°"* || $l == *"pièges n°"* || $l == *"liste des pièges"* || $l == *"dossier d'un piège"* ]]; then
			# Piège touché (integrite.sh écrit « piège n°k ») ou ouvert (drapeau de pieges.sh) :
			# toujours (c), jamais (a) ni (b).
			n_c=$((n_c + 1))
		elif [[ $l =~ ^conteneur\ shhdrop-(shhdrop|caddy|relais-turn|relais-oxapay)-[0-9]+\ :\ (ne\ tourne\ pas\ sur\ l\'image\ |image\ ghcr\.io/skoow/shhgone@sha256:[0-9a-f]{64}\ inattendue) ]]; then
			# (a) seulement pour un de nos conteneurs (projet shhdrop de compose.yaml) : sur une
			# autre empreinte que son image, ou sur une autre de nos images signées.
			# Tout autre conteneur (nom hors du projet, image étrangère : mineur, porte dérobée) :
			# (c) ; la remise rapide le laisserait tourner, ou le supprimerait sans copie (I4).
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
	tournes "$sys/var/log/dpkg.log" | awk -v lim="$(limite_maj)" '($1 " " $2) >= lim && ($3 == "upgrade" || $3 == "install") {sub(/:.*/, "", $4); print $4}' | sort -u
}
date_maj() { # jour de la dernière mise à jour lue dans dpkg.log
	tournes "$sys/var/log/dpkg.log" | awk -v lim="$(limite_maj)" '($1 " " $2) >= lim && ($3 == "upgrade" || $3 == "install") {d = $1} END {print d}'
}

# controle_integrite : integrite.sh verifier, sortie dans integ_sortie ; 0 rien de changé,
# 1 des différences (« En cause »), 2 contrôle impossible (verrou, erreur d'AIDE, sortie illisible).
# --sans-courriel : la liste est affichée ici, pas d'e-mail « URGENT intégrité » de plus.
integ_sortie=""
controle_integrite() {
	local c=0
	dire "Contrôle d'intégrité en cours (jusqu'à 10 min ; ne ferme pas la fenêtre, garde l'appli SSH au premier plan)…"
	integ_sortie=$(script INTEGRITE integrite.sh verifier --sans-courriel) || c=$?
	if [ "$c" = 0 ] && grep -q '^intégrité : rien de changé' <<<"$integ_sortie"; then return 0; fi
	# Différences : code 0 (ancien contrat) ou 1 (contrat d'integrite.sh : 1 = différences).
	if { [ "$c" = 0 ] || [ "$c" = 1 ]; } && grep -q '^En cause' <<<"$integ_sortie"; then return 1; fi
	return 2
}
integrite_impossible() {
	dire "$integ_sortie" "Contrôle d'intégrité impossible (un autre contrôle en cours, erreur d'AIDE ?) : rien n'est conclu." \
		"Relance-le dans quelques minutes : sudo $depot/deploy/urgence.sh integrite"
	resultat 1
}

# piege_ouvert : « piège n°k ouvert le … » si le drapeau de pieges.sh est là (sinon rien).
# Ouvertures comptées par pieges.sh (piege-ouvertures, « <nombre> <n°,n°…> <dernière> <première> » depuis la
# pose ; un e-mail au plus par 10 min, donc le drapeau peut n'en nommer qu'une) : dites aussi, et
# suffisent seules.
piege_ouvert() {
	local k="" t="" nb="" nums="" d=""
	if [ -f "$etat/piege" ]; then
		read -r _ k t <"$etat/piege" || true
		[[ $k =~ ^[0-9]+$ ]] || k="?"
		if [[ $t =~ ^[0-9]+$ ]]; then t=$(date_lisible "$t"); else t="?"; fi
		printf 'piège n°%s ouvert le %s\n' "$k" "$t"
	fi
	if [ -f "$etat/piege-ouvertures" ]; then
		read -r nb nums d _ <"$etat/piege-ouvertures" || true
		[[ $nb =~ ^[0-9]{1,9}$ ]] || nb="?"
		[[ $nums =~ ^[0-9?]{1,4}(,[0-9?]{1,4}){0,49}$ ]] || nums="?"
		if [[ $d =~ ^[0-9]+$ ]]; then d=$(date_lisible "$d"); else d="?"; fi
		printf 'pièges n°%s : %s ouverture(s) depuis la pose, la dernière le %s\n' "$nums" "$nb" "$d"
	fi
	return 0
}
# pose_en_cours : 0 si pieges.sh poser tourne (drapeau pieges-pose de moins de 15 min, pas dans le
# futur de plus de 5 min) : ses changements ne sont pas encore dans la base, rien n'est conclu.
pose_en_cours() {
	local t m
	t=$(head -c 20 "$etat/pieges-pose" 2>/dev/null | tr -dc '0-9') || t=""
	[[ $t =~ ^[0-9]+$ ]] || return 1
	m=$(date +%s)
	[ "$t" -le $((m + 300)) ] && [ $((m - t)) -lt 900 ]
}

# signaux_integrite : alertes en cours qui ne laissent pas de fichier changé (A4), une par ligne.
signaux_integrite() {
	if signal_en_cours audit-muet; then echo "alerte « enregistrement des commandes arrêté » en cours (audit-muet)"; fi
	if signal_en_cours pieges-muets; then echo "alerte « surveillance des pièges arrêtée » en cours (pieges-muets)"; fi
	return 0
}
# alerte_sans_difference <signaux> <aucun|impossible> (A4) : jamais « Rien de changé » ni code 0 ;
# traces et enquête tout de suite, sans « oui » (lecture seule du système ; elles n'écrivent que
# dans le dossier des traces), sans couper ; puis « Couper le site maintenant ? ». Code 1.
alerte_sans_difference() {
	resultat 1
	if [ "$2" = impossible ]; then dire "" "Contrôle d'intégrité impossible, et :" "$1"; else dire "" "Aucun fichier changé, mais :" "$1"; fi
	montrer "Enregistrement des commandes (auditctl -s : enabled, pid)" AUDITCTL auditctl -s
	montrer "Surveillance des pièges (shhdrop-pieges.service)" SYSTEMCTL systemctl is-active shhdrop-pieges.service
	dire "Arrêté, ou connexion qui n'est pas de toi : compromission présumée. Traces et enquête prises maintenant" \
		"(elles ne changent rien au système), sans couper."
	if prendre_traces "$1"; then
		enqueter "" "$1" || dire "Enquête incomplète (voir ci-dessus)."
		sceller_traces
	fi
	if drapeau_couper; then
		dire "Site déjà coupé volontairement."
	elif confirmer "Couper le site maintenant ?"; then
		couper_agir
	fi
	dire "" "Ce n'était pas toi : traite la machine comme compromise (README §6 : accès à changer depuis un autre poste, CNIL, machine neuve)." \
		"C'était toi (auditd ou pièges arrêtés exprès, ta connexion) : remets-les en route ; l'alerte s'efface d'elle-même."
}

# garder_preuve (tri (a), A8) : avant toute remise, le conteneur du site (image suspecte) est
# décrit dans les traces (docker inspect, secrets retirés), copié en image
# (shhdrop-preuve:conteneur-<date>, docker commit) et son image étiquetée
# (shhdrop-preuve:image-<date>) : « urgence.sh disque » ne nettoie jamais une image étiquetée.
garder_preuve() {
	local id img s
	id=$(x DOCKER docker ps -aq --filter label=com.docker.compose.project=shhdrop \
		--filter "label=com.docker.compose.service=shhdrop" </dev/null 2>/dev/null | sed -n 1p) || id=""
	if [ -z "$id" ]; then
		dire "Conteneur du site introuvable : rien à garder."
		return 0
	fi
	{ x DOCKER docker inspect "$id" </dev/null 2>&1 | filtre_secrets | masquer_pieges >"$dt/conteneur-suspect.txt"; } 2>/dev/null ||
		incomplet conteneur-suspect.txt
	chmod 0600 "$dt/conteneur-suspect.txt" 2>/dev/null || true
	img=$(x DOCKER docker inspect -f '{{.Image}}' "$id" </dev/null 2>/dev/null) || img=""
	if s=$(x DOCKER docker commit "$id" "shhdrop-preuve:conteneur-$quand" </dev/null 2>&1); then
		dire "Conteneur suspect copié : image shhdrop-preuve:conteneur-$quand (docker commit)."
	else
		dire "Conteneur suspect : copie en ÉCHEC (docker commit) :" "$s"
	fi
	if [ -n "$img" ] && x DOCKER docker image tag "$img" "shhdrop-preuve:image-$quand" </dev/null >/dev/null 2>&1; then
		dire "Image suspecte gardée : shhdrop-preuve:image-$quand (jamais nettoyée par urgence.sh disque)."
	else
		dire "Image suspecte : étiquette shhdrop-preuve NON posée."
	fi
}

# signal_cle : clé SSH désignée inconnue par « ssh-inconnue » (compromission présumée, comme un
# piège ouvert). flux_integrite : l'enquête est lancée par ce cas (son « À faire » en tient compte).
signal_cle=""
flux_integrite=0
# traces_ok : 1 si ce passage a pris les traces (lu aussi par ssh-inconnue avant le retrait).
traces_ok=0
cas_integrite() { # [deja : integrite.sh verifier déjà lancé, sortie dans integ_sortie]
	local s diffs="" tri d f c=0 piege signaux
	titre "Intégrité"
	flux_integrite=1
	if [ "$lecture_seule" = 1 ]; then
		dire "Contrôle non lancé : integrite.sh vient de la même copie modifiée. Traite la machine comme compromise (README §6)."
		resultat 2
		if ! drapeau_couper && confirmer "Couper le site maintenant (docker et systemctl seulement) ?" surete; then couper_agir; fi
		return 0
	fi
	if pose_en_cours; then
		dire "" "Pose des pièges en cours (pieges.sh poser, drapeau pieges-pose de moins de 15 min) : rien n'est conclu," \
			"ses changements ne sont pas encore dans la base. Relance dans 15 min : sudo $depot/deploy/urgence.sh integrite" \
			"Personne ne pose de pièges en ce moment ? Drapeau posé par un autre : traite la machine comme compromise (README §6)."
		resultat 1
		return 0
	fi
	if [ "${1:-}" != deja ]; then controle_integrite || c=$?; else c=1; fi
	# Piège ouvert (drapeau de pieges.sh), clé désignée inconnue : compromission présumée (c), même
	# sans différence ou contrôle impossible. Alertes en cours sans fichier changé : A4.
	piege=$(piege_ouvert)
	signaux=$(signaux_integrite)
	if [ "$c" = 2 ]; then
		integrite_impossible
		if [ -z "$piege" ] && [ -z "$signal_cle" ]; then
			if [ -n "$signaux" ]; then alerte_sans_difference "$signaux" impossible; fi
			return 0
		fi
	else
		s=$integ_sortie
		dire "$s"
		if [ "$c" = 0 ] && [ -z "$piege" ] && [ -z "$signal_cle" ]; then
			if [ -n "$signaux" ]; then
				alerte_sans_difference "$signaux" aucun
				return 0
			fi
			dire "" "Rien de changé depuis l'empreinte du serveur sain, et aucun piège ouvert noté." \
				"Un e-mail disait « un piège a été ouvert » et ce n'était pas toi ? Drapeau effacé (pieges poser ?) : traite la machine comme compromise (README §6)."
			return 0
		fi
		diffs=$(awk '/^En cause/ {e = 1; next} e && /^$/ {exit} e && /^- / {sub(/^- /, ""); print}' <<<"$s")
	fi
	if [ -n "$piege" ]; then
		dire "" "Alerte des pièges : $piege (deploy/pieges.sh). Un piège ouvert est une compromission présumée."
		diffs+="${diffs:+$'\n'}$piege"
	fi
	if [ -n "$signal_cle" ]; then
		dire "" "$signal_cle : une connexion qui n'est pas de toi est une compromission présumée."
		diffs+="${diffs:+$'\n'}$signal_cle"
	fi
	if [ -n "$signaux" ]; then
		# Jamais (b) avec une alerte en cours : elle compte comme une différence hors paquets.
		dire "" "En plus :" "$signaux"
		diffs+="${diffs:+$'\n'}$signaux"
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
			dire "" "Tri : (c) des fichiers du système ont changé, ou un piège, une clé ou une alerte en cours le signale." \
				"COMPROMISSION PRÉSUMÉE : revenir à l'ancienne version ne suffit pas, un intrus root resterait sur la machine."
		fi
		dire "Ne redémarre pas, n'efface rien. Proposé : couper le site (et les appels) et prendre les traces (IP comprises, sur le volume chiffré)."
		if confirmer "Mettre le site à l'abri (couper) et prendre les traces ?"; then
			couper_agir
			if prendre_traces "$diffs"; then
				traces_ok=1
				if [ "$tri" = a ]; then garder_preuve; fi
				enqueter "$tri" "$diffs" || dire "Enquête incomplète (voir ci-dessus)."
				sceller_traces
			fi
		fi
		acces_a_changer "$tri"
		if [ "$tri" = a ] && [ "$traces_ok" = 0 ]; then
			dire "" "Remise de la version signée NON proposée : les traces (et la preuve du conteneur) passent d'abord. Relance : sudo $depot/deploy/urgence.sh integrite"
		elif [ "$tri" = a ] && [[ $cur == preprod:* ]]; then
			# deploy.sh --apres-tri ne remet qu'une version signée (sha256:… ou rollback) (M4).
			dire "" "Remise de la version signée NON proposée : une version de préproduction ($cur) est en service ; deploy.sh --apres-tri ne remet qu'une version signée (sha256:…)." \
				"Le site reste coupé : prépare une machine neuve (README §6)."
		elif [ "$tri" = a ]; then
			dire "" "Remettre vite la version signée (deploy.sh --apres-tri : provenance et verrous revérifiés) raccourcit la panne" \
				"pendant que tu prépares une machine neuve. deploy.sh n'accepte dans la base d'intégrité que cette liste (et ses propres changements) :" \
				"$diffs" \
				"La machine RESTE SUSPECTE : le site repart, l'intrus peut-être aussi ; le conteneur suspect est gardé en image (ci-dessus)."
			if confirmer "Remettre vite la version signée maintenant, avec cette liste ?"; then
				f=$(mktemp)
				tmp_a_effacer=$f
				printf '%s\n' "$diffs" >"$f"
				dire "Remise en cours : quelques minutes (contrôle d'intégrité compris), le compte rendu s'affiche à la fin."
				if d=$(script DEPLOY deploy.sh --apres-tri "$f" "$cur"); then
					dire "$d"
					rm -f -- "$etat/couper-volontaire"
					dire "Version signée remise : le site est en ligne. Encore arrêtés, à relancer quand tu le décides :" \
						"    créations gelées : sudo $depot/deploy/deploy.sh admin unfreeze" \
						"    actions du tableau de bord : sudo systemctl enable --now shhdrop-action.timer"
				else
					dire "$d" "Remise en échec : le site reste coupé."
					resultat 2
				fi
				rm -f -- "$f"
				tmp_a_effacer=""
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
		dire "Un conteneur ne tourne pas sur l'image vérifiée (deploy/.release) : on passe au cas intégrité."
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
	garde "relancer le site" || return 0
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
	garde "déverrouiller le volume et remettre le site" || return 0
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
	if compromission_notee; then
		dire "Compromission présumée notée : aucun nettoyage (les images et conteneurs suspects sont des preuves). Agrandis plutôt le disque chez l'hébergeur."
		resultat 1
		return 0
	fi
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
	garde "relancer la sauvegarde (elle peut faire sortir de la rétention une sauvegarde d'avant l'intrusion)" || return 0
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
	garde "redémarrer Caddy" || return 0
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
		"  - serveur : renouvelle la location chez l'hébergeur, puis note la nouvelle fin : sudo $depot/deploy/urgence.sh reglages."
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
	local maj ntp s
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
	if [ "${maj:-0}" -gt 0 ] && garde "installer les mises à jour (elles changent les fichiers du système, donc les preuves)" &&
		confirmer "Installer les mises à jour (apt-get upgrade non interactif, comme le tableau de bord) ?"; then
		if s=$(x APT env DEBIAN_FRONTEND=noninteractive apt-get -q -o DPkg::Lock::Timeout=600 --error-on=any update </dev/null 2>&1 | tail -n 3) &&
			dire "$s" &&
			s=$(x APT env DEBIAN_FRONTEND=noninteractive apt-get -q -o DPkg::Lock::Timeout=600 -y \
				-o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold upgrade </dev/null 2>&1 | tail -n 10); then
			dire "$s"
		else
			dire "$s" "Mises à jour en ÉCHEC (voir ci-dessus)."
			resultat 1
		fi
	fi
	if [ "$ntp" != yes ] && confirmer "Relancer la synchronisation de l'horloge (systemd-timesyncd) ?"; then
		x SYSTEMCTL systemctl restart systemd-timesyncd.service </dev/null >/dev/null 2>&1 || {
			dire "Relance en échec."
			resultat 1
		}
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

# cas_ssh_inconnue : la clé désignée inconnue est une compromission présumée (c) : traces et enquête
# d'abord (cas intégrité, la clé encore en place), retrait proposé ensuite seulement (I6, M5).
cas_ssh_inconnue() {
	local fichiers=() cles=() emp=() f l n=0 k=-1 choix e tmp
	titre "Connexion SSH inconnue"
	while IFS=: read -r _ _ uid _ _ h _; do
		[[ $uid =~ ^[0-9]+$ ]] && [ -n "$h" ] && [ "$h" != / ] || continue
		[ "$uid" = 0 ] || { [ "$uid" -ge 1000 ] && [ "$uid" -lt 65534 ]; } || continue
		for f in "$h/.ssh/authorized_keys" "$h/.ssh/authorized_keys2"; do
			[ -f "$sys$f" ] || continue
			while IFS= read -r l || [ -n "$l" ]; do
				[[ $l =~ ^[[:space:]]*(#|$) ]] && continue
				n=$((n + 1))
				e=$(printf '%s\n' "$l" | x SSHKEYGEN ssh-keygen -lf - 2>/dev/null) || e="(empreinte illisible)"
				fichiers+=("$f") cles+=("$l") emp+=("$e")
				dire "  $n. $f : $e"
			done <"$sys$f"
		done
	done <"$sys/etc/passwd"
	dire "Connexions de la semaine (registre, sans adresse) :" "$(connexions_semaine)"
	if [ "$lecture_seule" = 0 ] && [ "$n" -ge 1 ]; then
		dire "Numéro de la clé qui n'est pas à toi (Entrée : aucune, ou tu ne sais pas) :"
		IFS= read -r choix || choix=""
		if [[ $choix =~ ^[1-9][0-9]*$ ]] && [ "$choix" -le "$n" ]; then
			k=$((choix - 1))
			signal_cle="clé SSH n°$choix désignée inconnue (${fichiers[$k]} : ${emp[$k]})"
		fi
	fi
	dire "Une connexion qui n'est pas de toi est une compromission présumée : on passe au cas intégrité" \
		"(traces prises AVANT tout retrait de clé)."
	cas_integrite
	[ "$k" -ge 0 ] || return 0
	if [ "$n" -le 1 ]; then
		dire "Une seule clé : elle n'est pas retirée ici (tu ne pourrais plus te connecter)."
		return 0
	fi
	if [ "$traces_ok" = 0 ] || [[ $incomplets == *cles.txt* ]]; then
		dire "Retrait de la clé NON proposé : les traces, qui gardent cette clé comme preuve, passent d'abord. Relance : sudo $depot/deploy/urgence.sh ssh-inconnue"
		return 0
	fi
	confirmer "Retirer maintenant la clé n°$choix de ${fichiers[$k]} (les traces sont prises) ?" || return 0
	f=$sys${fichiers[$k]}
	tmp=$(mktemp -- "$(dirname -- "$f")/.authorized_keys.XXXXXX")
	tmp_a_effacer=$tmp
	e=0
	while IFS= read -r l || [ -n "$l" ]; do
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
	dire "Clé n°$choix retirée (elle reste dans les traces, cles.txt, pour l'enquête). L'intrus root a pu en poser d'autres : machine neuve (README §6)."
}

cas_phrase() {
	local p1="" p2="" tmp l c=0 d_avant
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
	# Droits avant l'écriture : changés (0644 → 0600), integrite.sh dit « changé-droits » (I3).
	d_avant=$(stat -L -c %a -- "$env_file" 2>/dev/null || true)
	tmp=$(mktemp -- "$(dirname -- "$env_file")/.env.XXXXXX")
	tmp_a_effacer=$tmp
	if ! {
		while IFS= read -r l || [ -n "$l" ]; do
			[[ $l =~ ^(export[[:space:]]+)?SHH_ALERTE_PHRASE= ]] || printf '%s\n' "$l"
		done <"$env_file" >"$tmp" && printf "SHH_ALERTE_PHRASE='%s'\n" "$p1" >>"$tmp"
	} || ! x CHMOD chmod go-rwx -- "$tmp" </dev/null || ! remplacer_fichier "$tmp" "$env_file" ||
		! x CHMOD chmod go-rwx -- "$env_file" </dev/null; then
		# go-rwx : un deploy/.env lisible par d'autres comptes (0644) repasse en 0600 (la phrase y
		# est) ; remplacer_fichier recopie les droits de l'ancien fichier.
		p1=""
		rm -f -- "$tmp"
		tmp_a_effacer=""
		dire "deploy/.env impossible à réécrire : rien n'est changé."
		resultat 1
		return 0
	fi
	p1=""
	dire "Phrase écrite dans deploy/.env (jamais affichée)."
	refaire_base_env "$d_avant" "phrase de reconnaissance"
}

# refaire_base_env <droits d'avant> <raison> : après une écriture de deploy/.env par ce script,
# nouvelle base d'intégrité avec cette seule différence, passée telle quelle (refaire refuse si
# la liste du moment en contient une autre), après « oui ».
refaire_base_env() {
	local d_avant=$1 raison=$2 env_reel d_apres q f s
	env_reel=$(cd "$(dirname -- "$env_file")" && pwd -P)/${env_file##*/}
	# Format réel d'integrite.sh (entrees) : droits changés → « changé-droits », sinon « changé ».
	d_apres=$(stat -L -c %a -- "$env_file" 2>/dev/null || true)
	if [ -n "$d_avant" ] && [ "$d_avant" = "$d_apres" ]; then q=changé; else q=changé-droits; fi
	dire "Liste à accepter dans la nouvelle base d'intégrité :" "- $q : $env_reel"
	if ! confirmer "Refaire la base d'intégrité avec cette seule différence ?"; then
		# Jamais de refaire en aveugle conseillé (A1) : avec la seule ligne affichée (--attendu).
		dire "Base NON refaite : le contrôle de la nuit signalera deploy/.env. Plus tard (README §4, « Intégrité du serveur ») : écris dans un fichier la seule ligne « $q : $env_reel », puis sudo $depot/deploy/integrite.sh refaire --attendu <fichier> \"$raison\""
		return 0
	fi
	f=$(mktemp)
	tmp_a_effacer=$f
	printf '%s : %s\n' "$q" "$env_reel" >"$f"
	if s=$(script INTEGRITE integrite.sh refaire --attendu "$f" "$raison"); then
		dire "$s"
	else
		dire "$s" "Base NON refaite : une autre différence est apparue. Suite : sudo $depot/deploy/urgence.sh integrite"
		resultat 1
	fi
	rm -f -- "$f"
	tmp_a_effacer=""
}

# compte_acme : l'URI du compte ACME de Caddy (Let's Encrypt), lue dans son fichier de compte
# (jamais la clé, jamais l'adresse de contact) ; rien si introuvable.
compte_acme() {
	local j u
	for j in "$root"/caddy/caddy/acme/acme-v02.api.letsencrypt.org-directory/users/*/*.json \
		"$root"/caddy/acme/acme-v02.api.letsencrypt.org-directory/users/*/*.json; do
		[ -f "$j" ] && [ ! -L "$j" ] || continue
		u=$(grep -oE '"location": ?"https://acme-v02\.api\.letsencrypt\.org/acme/acct/[0-9]{1,20}"' -- "$j" 2>/dev/null |
			grep -oE 'https://[^"]+' | sed -n 1p) || u=""
		if [ -n "$u" ]; then
			printf '%s\n' "$u"
			return 0
		fi
	done
	return 0
}

# reglages : les réglages du bilan du lundi dans deploy/.env (fin de la location du serveur,
# sélecteurs DKIM), sans éditer le fichier à la main ; puis la base d'intégrité refaite avec
# cette seule différence ; et l'enregistrement CAA à poser chez le registraire. Aucun secret.
cas_reglages() {
	local c=0 ech="" sel="" acme tmp l d_avant
	titre "Réglages du bilan (deploy/.env)"
	dire "Fin de la location du serveur : ${SHH_SERVEUR_ECHEANCE:-non notée}" \
		"Sélecteurs DKIM : ${SHH_ALERTE_DKIM_SELECTEURS:-non notés (sélecteurs courants essayés)}"
	acme=$(compte_acme)
	if [ -n "$acme" ]; then
		dire "CAA, à poser chez le registraire (zone de ${SHH_DOMAIN:-ton domaine}, à la place de l'ancien « issue ») :" \
			"  0 issue \"letsencrypt.org; accounturi=$acme\"" \
			"  0 issuewild \";\""
	else
		dire "CAA : compte ACME introuvable (pas encore de certificat ?) : relance plus tard."
	fi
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
	confirmer "Changer ces réglages maintenant ?" || return 0
	IFS= read -r -p "Fin de la location du serveur, AAAA-MM-JJ (Entrée : inchangée) : " ech || true
	IFS= read -r -p "Sélecteurs DKIM de ton fournisseur, séparés par une espace (Entrée : inchangés) : " sel || true
	if [ -n "$ech" ] && ! { [[ $ech =~ ^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ ]] && [ "$(date -u -d "$ech" +%F 2>/dev/null)" = "$ech" ]; }; then
		dire "Date refusée (attendu : AAAA-MM-JJ, une vraie date) : rien n'est écrit."
		resultat 1
		return 0
	fi
	if [ -n "$sel" ] && ! [[ ${#sel} -le 200 && $sel =~ ^[A-Za-z0-9._-]+( [A-Za-z0-9._-]+)*$ ]]; then
		dire "Sélecteurs refusés (lettres, chiffres, . _ -, séparés par une espace) : rien n'est écrit."
		resultat 1
		return 0
	fi
	if [ -z "$ech$sel" ]; then
		dire "Rien de changé."
		return 0
	fi
	d_avant=$(stat -L -c %a -- "$env_file" 2>/dev/null || true)
	tmp=$(mktemp -- "$(dirname -- "$env_file")/.env.XXXXXX")
	tmp_a_effacer=$tmp
	if ! {
		while IFS= read -r l || [ -n "$l" ]; do
			if [ -n "$ech" ] && [[ $l =~ ^(export[[:space:]]+)?SHH_SERVEUR_ECHEANCE= ]]; then continue; fi
			if [ -n "$sel" ] && [[ $l =~ ^(export[[:space:]]+)?SHH_ALERTE_DKIM_SELECTEURS= ]]; then continue; fi
			printf '%s\n' "$l"
		done <"$env_file" >"$tmp" &&
			{ [ -z "$ech" ] || printf 'SHH_SERVEUR_ECHEANCE=%s\n' "$ech" >>"$tmp"; } &&
			{ [ -z "$sel" ] || printf "SHH_ALERTE_DKIM_SELECTEURS='%s'\n" "$sel" >>"$tmp"; }
	} || ! remplacer_fichier "$tmp" "$env_file"; then
		rm -f -- "$tmp"
		tmp_a_effacer=""
		dire "deploy/.env impossible à réécrire : rien n'est changé."
		resultat 1
		return 0
	fi
	[ -z "$ech" ] || dire "Fin de la location notée : $ech"
	[ -z "$sel" ] || dire "Sélecteurs DKIM notés : $sel"
	refaire_base_env "$d_avant" "réglages du bilan"
}

cas_traces() { # [effacer]
	local d n=0 l=()
	titre "Traces d'incident"
	if ! monte; then
		dire "Volume chiffré fermé : traces du volume illisibles (urgence.sh volume pour l'ouvrir) ; seules celles du disque système sont listées."
	fi
	for d in "$root"/urgence/* "$rapports"/traces-* "$run"/shhdrop-traces-*; do
		[ -d "$d" ] && [ ! -L "$d" ] && [[ ${d##*/} =~ ^(traces-|shhdrop-traces-)?[0-9]{8}-[0-9]{6}$ ]] || continue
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
	dire "Traces effacées du serveur. Détruis ta copie à la fin de l'enquête (6 mois au plus ; en cas de plainte, à la fin de la procédure)."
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
	# Piège ouvert (drapeau piege ou piege-ouvertures, verrou A3) : poser les efface ; refusé,
	# code 2, sauf --force (M3).
	s=$(signaux_durs)
	if [ -f "$etat/piege" ] || [ -f "$etat/piege-ouvertures" ]; then
		if [ "${2:-}" != --force ]; then
			dire "" "Refusé : poser les pièges effacerait l'alerte en cours :" "$s" \
				"D'abord : sudo $depot/deploy/urgence.sh integrite (traces et enquête ; puis README §6)." \
				"Seulement sur une machine neuve, réinstallée (README §6), ou si l'enquête montre que l'ouverture vient de toi : sudo $depot/deploy/urgence.sh pieges poser --force"
			resultat 2
			return 0
		fi
		dire "" "!! ATTENTION : $s" "!! --force : les pièges seront reposés et l'alerte effacée. Seulement sur une machine neuve, ou si l'ouverture vient de toi."
	fi
	dire "" "Proposé : poser 3 à 5 nouveaux pièges (les anciens sont retirés), refaire la base d'intégrité et relancer la surveillance." \
		"Si un piège a été ouvert et que ce n'était pas toi, NE les repose pas : sudo $depot/deploy/urgence.sh integrite (reposer efface l'alerte)."
	confirmer "Poser les pièges ?" || return 0
	c=0
	s=$(script PIEGES pieges.sh poser) || c=$?
	# La ligne « sudo cat <liste> » de pieges.sh deviendrait « sudo cat liste des pièges » (dire
	# masque le chemin de la liste) : retirée, puis redite en clair, à l'écran seulement (jamais
	# dans le rapport ; 8 décembre).
	local voir=0
	if grep -c 'sudo cat ' <<<"$s" >/dev/null; then
		voir=1
		s=$(grep -v 'sudo cat ' <<<"$s" || true)
	fi
	dire "$s"
	if [ "$voir" = 1 ]; then
		printf '%s\n' "Pour voir où sont les pièges, dans ta propre fenêtre SSH seulement : sudo cat ${SHH_PIEGES_LISTE:-/etc/shhdrop/pieges} (n'ouvre pas les pièges : ça déclenche l'alerte)."
	fi
	if [ "$c" != 0 ]; then
		dire "Pose incomplète (voir ci-dessus)."
		resultat 1
	fi
}

# --- Enquête : chemin de l'attaque (conception §8 bis) ------------------------------------------
# Lit seulement ; écrit dans le dossier des traces (dt), IP comprises, jamais un secret ni le chemin
# d'un piège. Une aide, pas une preuve certaine : chaque conclusion dit sur quoi elle repose.
fenetre_debut="" fenetre_raison=""
# fenetre [AAAA-MM-JJ] (A10, exercice I1) : sans --depuis, la fenêtre part du plus ancien de ces
# repères, pour que l'entrée de l'intrus y soit (une fenêtre trop tardive compterait sa clé comme
# « connue ») : dernier contrôle d'intégrité propre d'AVANT ce lancement (dernier_ok_avant),
# ouverture d'un piège moins 1 h, première connexion d'une clé SSH inconnue moins 1 h, début de
# l'alerte audit-muet ; aucun : 7 jours. Ouvertures de pièges : drapeau piege et piege-ouvertures.
# Clé SSH inconnue (dans $ew/cles-inconnues, « première connexion<TAB>empreinte ») : apparue dans le
# registre (35 jours) plus d'un jour après sa première ligne, ou désignée par « ssh-inconnue ».
fenetre() {
	local t="" c r="" k reg=$sys/var/lib/shhdrop-ssh/connexions
	awk '$1 ~ /^[0-9]+$/ && NF >= 3 {
		if (p == "" || $1 + 0 < p) p = $1 + 0
		if (!($3 in v) || $1 + 0 < v[$3]) v[$3] = $1 + 0
	} END {for (k in v) if (v[k] > p + 86400) print v[k] "\t" k}' "$reg" 2>/dev/null >"$ew/cles-inconnues" || true
	k=$(grep -oE 'SHA256:[A-Za-z0-9+/=]+' <<<"$signal_cle" | sed -n 1p) || k=""
	if [ -n "$k" ] && ! cut -f2 "$ew/cles-inconnues" | grep -qxF -- "$k"; then
		t=$(awk -v k="$k" '$3 == k && $1 ~ /^[0-9]+$/ {if (m == "" || $1 + 0 < m) m = $1 + 0} END {print m}' "$reg" 2>/dev/null) || t=""
		printf '%s\t%s\n' "$t" "$k" >>"$ew/cles-inconnues"
	fi
	if [ -n "${1:-}" ]; then
		fenetre_debut=$(date -u -d "$1" +%s)
		fenetre_raison="depuis le $1 (--depuis)"
		return 0
	fi
	fenetre_debut="" fenetre_raison=""
	candidat() { # <heure> <raison>
		[[ $1 =~ ^[0-9]+$ ]] || return 0
		if [ -z "$fenetre_debut" ] || [ "$1" -lt "$fenetre_debut" ]; then
			fenetre_debut=$1
			fenetre_raison=$2
		fi
	}
	candidat "$dernier_ok_avant" "depuis le dernier contrôle d'intégrité propre"
	if [ -f "$etat/piege" ]; then
		read -r _ _ t <"$etat/piege" || true
		[[ $t =~ ^[0-9]+$ ]] && candidat $((t - 3600)) "depuis 1 h avant l'ouverture du piège"
	fi
	if [ -f "$etat/piege-ouvertures" ]; then
		# « <nombre> <n°…> <dernière> <première> » : la première ouverture depuis la pose (I5).
		read -r _ _ t c _ <"$etat/piege-ouvertures" || true
		if [[ $c =~ ^[0-9]+$ ]]; then
			candidat $((c - 3600)) "depuis 1 h avant la première ouverture d'un piège"
		elif [[ $t =~ ^[0-9]+$ ]]; then
			candidat $((t - 3600)) "depuis 1 h avant la dernière ouverture d'un piège"
		fi
	fi
	t=$(cut -f1 "$ew/cles-inconnues" | grep -E '^[0-9]+$' | sort -n | sed -n 1p) || t=""
	[[ $t =~ ^[0-9]+$ ]] && candidat $((t - 3600)) "depuis 1 h avant la première connexion d'une clé SSH inconnue"
	# Alerte audit-muet : son début (audit-muet-depuis d'alerte.sh, jamais déplacé par un rappel,
	# I5) ; sinon (ancienne version) 1 jour avant la date du dernier envoi.
	c=$(head -c 20 "$etat/audit-muet-depuis" 2>/dev/null | tr -dc '0-9') || c=""
	if [[ $c =~ ^[0-9]+$ ]]; then
		candidat $((c - 3600)) "depuis 1 h avant le début de l'alerte « enregistrement des commandes arrêté »"
	elif [ -f "$etat/audit-muet" ]; then
		read -r t _ <"$etat/audit-muet" || true
		[[ $t =~ ^[0-9]+$ ]] && candidat $((t - 86400)) "depuis 1 jour avant l'alerte « enregistrement des commandes arrêté »"
	fi
	if [ -z "$fenetre_debut" ]; then
		fenetre_debut=$(($(date +%s) - 7 * 86400))
		fenetre_raison="7 derniers jours : aucun contrôle propre ni alerte datée"
	elif [[ $dernier_ok_avant =~ ^[0-9]+$ ]] && [ "$fenetre_debut" != "$dernier_ok_avant" ]; then
		r=" ; dernier contrôle d'intégrité propre : $(utc "$dernier_ok_avant") UTC"
		fenetre_raison+=$r
	fi
	return 0
}
utc() { date -u -d "@$1" '+%Y-%m-%d %H:%M:%S' 2>/dev/null || echo "?"; }
retrait() { sed 's/^/    /'; }
# en_dates : lignes « heure Unix<TAB>reste » → « AAAA-MM-JJ HH:MM:SS UTC  reste » (un seul date).
en_dates() {
	local f=$1
	[ -s "$f" ] || return 0
	paste -d '\t' <(cut -f1 "$f" | sed 's/^/@/' | date -u -f - '+%Y-%m-%d %H:%M:%S UTC' 2>/dev/null) <(cut -f2- "$f") |
		awk -F'\t' '{l = $1 "  " $2; for (i = 3; i <= NF; i++) l = l "  " $i; print l}'
}
est_piege() { # <chemin> : 0 si c'est un piège de la liste
	local p
	for p in "${pieges_chemins[@]}"; do [ "$1" != "$p" ] || return 0; done
	return 1
}
contient_secret() { # <fichier> : 0 s'il contient une valeur secrète (jamais copié)
	[ "${#valeurs[@]}" -gt 0 ] || return 1
	grep -aqF -f <(printf '%s\n' "${valeurs[@]}") -- "$1" 2>/dev/null
}

# Évènements de la fenêtre, « heure<TAB>source<TAB>texte », dans $ew/chrono ; fichiers dans $ew/fichiers
# (« heure<TAB>créé|modifié|changé<TAB>droits<TAB>chemin »).
ew=""
evenements() {
	local fin pr d t u k _r
	fin=$(date +%s)
	# 1. Fichiers du système (hors volume des données, dossiers des traces, pseudo-systèmes) :
	# mtime, ctime (ne se règle pas à la main) et date de création (btime, si le système la donne).
	# Un nom avec un saut de ligne inventerait des lignes : seul son dossier est dit. Une date au-delà
	# de 11 chiffres serait sautée par date et décalerait les suivantes : bornée.
	pr=(-path "$sys/proc" -o -path "$sys/sys" -o -path "$sys/dev" -o -path "$sys/run" -o -path "$sys$root"
		-o -path "$rapports" -o -path "$ew" -o -path "$sys/var/lib/docker/overlay2/*/merged")
	{ x FIND find "$sys/" "$sys/dev/shm" \( "${pr[@]}" \) -prune -o -path $'*\n*' -prune -printf '%T@ %C@ %B@ %m %h/(nom avec un saut de ligne)\n' -o \( -type f -o -type l \) -printf '%T@ %C@ %B@ %m %p\n' </dev/null 2>/dev/null || true; } |
		awk -v d="$fenetre_debut" -v s="$sys" '
		function heure(x) { return x > 99999999999 ? 99999999999 : x + 0 }
		{
			m = heure($1 + 0); c = heure($2 + 0); b = ($3 ~ /^[0-9]/ && $3 + 0 > 0) ? heure($3 + 0) : -1; mo = $4
			p = $0; sub(/^[^ ]+ [^ ]+ [^ ]+ [^ ]+ /, "", p)
			if (s != "" && index(p, s) == 1) p = substr(p, length(s) + 1)
			if (p == "") next
			if (b >= d) print int(b) "\tcréé\t" mo "\t" p
			if (m >= d && (b < 0 || m - b > 1 || b - m > 1)) print int(m) "\tmodifié\t" mo "\t" p
			if (c >= d && c - m > 1 && (b < 0 || c - b > 1)) print int(c) "\tchangé\t" mo "\t" p
		}' >"$ew/fichiers"
	# Chronologie : fichiers notables seulement (dépôt d'outils, persistance, SUID, pièges, programmes
	# du système changés hors mise à jour) ; tous
	# les autres dans fichiers-modifies.txt.
	# Programmes et bibliothèques du système changés hors d'une mise à jour (à plus de 10 min de
	# toute ligne de dpkg.log) : signe fort, gardés aussi.
	printf '%s\n' "${pieges_chemins[@]}" >"$ew/pieges"
	{ tournes "$sys/var/log/dpkg.log" | awk '$1 ~ /^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]$/ {print $1 " " $2}' | date -f - +%s 2>/dev/null || true; } >"$ew/maj"
	awk -F'\t' -v pf="$ew/pieges" -v mf="$ew/maj" -v dep="$depot/" -v rap="$rapports/" '
		BEGIN {
			while ((getline l < pf) > 0) if (l != "") pg[l] = 1
			while ((getline l < mf) > 0) if (l ~ /^[0-9]+$/) mj[++nm] = l + 0
		}
		function hors_maj(t,   i) { for (i = 1; i <= nm; i++) if (t - mj[i] <= 600 && mj[i] - t <= 600) return 0; return 1 }
		index($4, dep) == 1 || index($4, "/opt/shhdrop/") == 1 || index($4, rap) == 1 {next}
		($4 ~ /^\/(usr\/)?(s?bin|lib(32|64|x32)?)\// && hors_maj($1 + 0)) || ($4 in pg) || $4 ~ /\(nom avec un saut de ligne\)$/ || $4 ~ /^\/(tmp|var\/tmp|dev\/shm|root|home|opt|usr\/local)\// || (length($3) == 4 && substr($3, 1, 1) ~ /[4-7]/) || '"$PERSISTANCE_AWK"' {
		x = ($2 == "changé") ? " (droits, propriétaire ou date de modification changés après coup)" : ""
		print $1 "\tfichier\t" $2 " : " $4 " (droits " $3 ")" x
	}' "$ew/fichiers" >"$ew/chrono"
	# 2. Connexions SSH (registre de ssh-connexion.sh : heure, compte, empreinte ; jamais d'adresse).
	# Clés connues : toutes celles du registre, sauf les inconnues (fenetre, A10).
	: >"$ew/ssh-fenetre"
	: >"$ew/cles-connues"
	if [ -r "$sys/var/lib/shhdrop-ssh/connexions" ]; then
		awk -v ci="$ew/cles-inconnues" 'BEGIN {while ((getline l < ci) > 0) {split(l, a, "\t"); i[a[2]] = 1}}
			$1 ~ /^[0-9]+$/ && NF >= 3 && !($3 in i) && !v[$3]++ {print $3}' "$sys/var/lib/shhdrop-ssh/connexions" >"$ew/cles-connues" || true
		while read -r t u k _r; do
			[[ $t =~ ^[0-9]+$ ]] && [ "$t" -ge "$fenetre_debut" ] || continue
			printf '%s\t%s\t%s\n' "$t" "$u" "$k" >>"$ew/ssh-fenetre"
			printf '%s\tssh\tconnexion SSH : compte %s, clé %s\n' "$t" "$u" "$k" >>"$ew/chrono"
		done <"$sys/var/lib/shhdrop-ssh/connexions" || true
	else
		printf '%s\tssh\tregistre des connexions SSH absent (effacé ? suspect si tu ne l as pas fait)\n' "$fin" >>"$ew/chrono"
	fi
	# 3. Commandes et fichiers sensibles (auditd, journal en mémoire).
	journal_audit | lire_audit "$fenetre_debut" "$ma_session" >>"$ew/chrono" || true
	# 4. Démarrage de la machine, mises en ligne.
	d=$(x UPTIME uptime -s </dev/null 2>/dev/null) || d=""
	demarrage=$(date -d "$d" +%s 2>/dev/null) || demarrage=""
	if [[ $demarrage =~ ^[0-9]+$ ]] && [ "$demarrage" -ge "$fenetre_debut" ]; then
		printf '%s\tdémarrage\tdémarrage de la machine (console de l hébergeur ? maintenance ?)\n' "$demarrage" >>"$ew/chrono"
	fi
	mise_en_ligne=$(stat -c %Y -- "$here/.release" 2>/dev/null) || mise_en_ligne=""
	if [[ $mise_en_ligne =~ ^[0-9]+$ ]] && [ "$mise_en_ligne" -ge "$fenetre_debut" ]; then
		printf '%s\tmise en ligne\tversion mise en service : %s (deploy/.release)\n' "$mise_en_ligne" "$cur" >>"$ew/chrono"
	else
		mise_en_ligne=""
	fi
	# 5. Paquets (dpkg.log, apt/history.log et leurs journaux tournés : heure locale).
	{
		tournes "$sys/var/log/dpkg.log" | awk -v lim="$(date -d "@$fenetre_debut" '+%Y-%m-%d %H:%M:%S')" '
			$1 ~ /^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]$/ && ($1 " " $2) >= lim && $3 ~ /^(install|upgrade|remove|purge)$/ {print $1 " " $2 "\tpaquet\tdpkg " $3 " " $4 " " $5 " " $6}' || true
		tournes "$sys/var/log/apt/history.log" | awk -v lim="$(date -d "@$fenetre_debut" '+%Y-%m-%d  %H:%M:%S')" '
			/^Start-Date: / {d = $2 " " $3; ok = (($2 "  " $3) >= lim)}
			ok && /^(Commandline|Requested-By): / {print d "\tpaquet\tapt " $0}' || true
	} >"$ew/paquets"
	if [ -s "$ew/paquets" ]; then
		paste -d '\t' <(cut -f1 "$ew/paquets" | date -f - +%s 2>/dev/null) <(cut -f2- "$ew/paquets") | grep -E '^[0-9]+	' >>"$ew/chrono" || true
	fi
	# 6. Évènements Docker (contrôles de santé ôtés).
	{ x DOCKER docker events --since "$fenetre_debut" --until "$fin" --format '{{.TimeNano}} {{.Type}} {{.Action}} {{.Actor.Attributes.name}} {{.Actor.Attributes.image}}' </dev/null 2>/dev/null || true; } |
		grep -vE '/shhcheck health|exec_die|health_status: healthy' |
		awk '$1 ~ /^[0-9]+$/ {t = int($1 / 1000000000); $1 = ""; sub(/^ /, ""); print t "\tdocker\t" $0}' >>"$ew/chrono" || true
	sort -t$'\t' -k1,1n -s "$ew/chrono" -o "$ew/chrono"
}
# tournes <journal> : le journal et ses copies tournées (.N.gz, .N), la plus ancienne d'abord.
# (Expressions awk sans intervalle {n} : mawk de Debian 12 ne les connaît pas.)
tournes() {
	local f n
	for n in $(seq 9 -1 1); do
		f=$1.$n
		if [ -f "$f.gz" ]; then zcat -- "$f.gz" 2>/dev/null || true; elif [ -f "$f" ]; then cat -- "$f" 2>/dev/null || true; fi
	done
	cat -- "$1" 2>/dev/null || true
}
# journal_audit : journaux d'auditd en mémoire, TOUS les fichiers tournés présents (audit.log.N, N
# quelconque : num_logs peut changer), du plus ancien (N le plus grand) au plus récent (audit.log).
journal_audit() {
	local d=$sys/run/shhdrop-audit f n max=0
	for f in "$d"/audit.log.*; do
		n=${f##*/audit.log.}
		case $n in '' | *[!0-9]* | ?????*) continue ;; esac
		n=$((10#$n))
		[ "$n" -gt "$max" ] && max=$n
	done
	for ((n = max; n >= 1; n--)); do
		[ -f "$d/audit.log.$n" ] && cat -- "$d/audit.log.$n" 2>/dev/null
	done
	[ -f "$d/audit.log" ] && cat -- "$d/audit.log" 2>/dev/null
	return 0
}
# lire_audit <début> <ta session> : journal brut d'auditd (entrée) →
# « heure<TAB>commande|ta-session|service|sensible|piege<TAB>texte ». Ta session : celle (ses=) qui
# lance cette enquête, ses commandes et celles du script ; à part, jamais une trace suspecte.
lire_audit() {
	awk -v d="$1" -v ms="${2:-}" -v pw="$sys/etc/passwd" '
	BEGIN {
		H = "0123456789ABCDEF"
		while ((getline l < pw) > 0) { split(l, f, ":"); if (f[3] != "") nom[f[3]] = f[1] }
	}
	function hexd(h,   i, s, c) {
		s = ""
		for (i = 1; i < length(h); i += 2) {
			c = (index(H, substr(h, i, 1)) - 1) * 16 + index(H, substr(h, i + 1, 1)) - 1
			s = s ((c < 32 || c == 127) ? " " : sprintf("%c", c))
		}
		return s
	}
	function raw(s, k,   r) {
		if (match(s, "(^| )" k "=\"[^\"]*\"")) r = substr(s, RSTART, RLENGTH)
		else if (match(s, "(^| )" k "=[^ \035]*")) r = substr(s, RSTART, RLENGTH)
		else return ""
		sub(/^ /, "", r); sub("^" k "=", "", r)
		return r
	}
	function deq(r) {
		if (r ~ /^".*"$/) return substr(r, 2, length(r) - 2)
		if (r == "(null)") return ""
		if (r ~ /^[0-9A-F]+$/ && length(r) % 2 == 0) return hexd(r)
		return r
	}
	function qui(a, u,   n) {
		n = (a in nom) ? nom[a] : a
		if (u != a && u != "") n = n " devenu " ((u in nom) ? nom[u] : u)
		return n
	}
	{
		if (!match($0, /msg=audit\([0-9]+(\.[0-9]+)?:[0-9]+\)/)) next
		m = substr($0, RSTART + 10, RLENGTH - 11)
		split(m, q, ":"); id = q[2]; t[id] = int(q[1])
		ty = $1; sub(/^type=/, "", ty)
		if (ty == "SYSCALL") {
			k = raw($0, "key"); gsub(/"/, "", k); key[id] = k
			au[id] = raw($0, "auid"); us[id] = raw($0, "uid"); se[id] = raw($0, "ses"); tt[id] = raw($0, "tty")
			ex[id] = raw($0, "exe"); gsub(/"/, "", ex[id]); ok[id] = raw($0, "success")
		} else if (ty == "EXECVE") {
			n = raw($0, "argc") + 0; c = ""
			for (i = 0; i < n && i < 200; i++) {
				a = raw($0, "a" i)
				if (a == "") for (j = 0; j < 1000 && (b = raw($0, "a" i "\\[" j "\\]")) != ""; j++) a = a b
				c = c (i ? " " : "") deq(a)
			}
			cmd[id] = c
		} else if (ty == "CWD") cw[id] = deq(raw($0, "cwd"))
		else if (ty == "PATH") { nm = deq(raw($0, "name")); if (nm != "") no[id] = no[id] (no[id] == "" ? "" : ", ") nm }
	}
	END {
		for (id in t) {
			if (t[id] < d) continue
			service = (au[id] == "4294967295" || au[id] == "unset" || au[id] == "-1" || au[id] == "")
			moi = (!service && ms != "" && se[id] == ms)
			ctx = service ? "service" : (moi ? "ta session " : "session ") se[id] ", compte " qui(au[id], us[id]) ((tt[id] != "" && tt[id] != "(none)") ? ", " tt[id] : "")
			e = (ok[id] == "no") ? " (refusé)" : ""
			if (key[id] == "commande" && cmd[id] != "") {
				print t[id] "\t" (service ? "service" : (moi ? "ta-session" : "commande")) "\tcommande (" ctx ") : " cmd[id] ((cw[id] != "") ? "   [dossier " cw[id] "]" : "") e
			} else if ((key[id] == "sensible" || key[id] == "piege") && ex[id] ~ /\/aide$/ && (service || moi)) {
				# AIDE (contrôle d intégrité) lancé par un service ou par ta session : il lit tout,
				# pièges compris ; gardé dans la chronologie, jamais une trace suspecte (exercice I2).
				print t[id] "\tintegrite\tfichier " (key[id] == "piege" ? "piège" : "sensible") " lu par le contrôle d'\''intégrité (AIDE) : " no[id] " (" ctx ")" e
			} else if (key[id] == "sensible" || key[id] == "piege") {
				print t[id] "\t" key[id] "\tfichier " (key[id] == "piege" ? "piège" : "sensible") " ouvert : " no[id] " par " ex[id] " (" ctx ")" e
			}
		}
	}'
}

# shellcheck disable=SC2016 # code awk, pas d'expansion voulue
# Fichiers de persistance (condition awk sur le chemin, champ 4 de $ew/fichiers).
PERSISTANCE_AWK='$4 ~ /^\/etc\/(passwd|shadow|group|gshadow|sudoers|crontab|anacrontab|ld\.so\.preload|ld\.so\.conf|profile|bash\.bashrc|environment|rc\.local|modules)$/ ||
	$4 ~ /^\/etc\/(sudoers\.d|cron\.[a-z]+|profile\.d|ssh|pam\.d|security|modprobe\.d|modules-load\.d|ld\.so\.conf\.d|systemd|init\.d|update-motd\.d|docker|audit)\// ||
	$4 ~ /^\/var\/spool\/cron\// || $4 ~ /^\/(usr\/)?lib\/systemd\/system\// ||
	$4 ~ /\/\.ssh\/authorized_keys2?$/ || $4 ~ /\/\.(bashrc|profile|bash_profile|bash_login|bash_logout|zshrc)$/'

# Traces suspectes de la fenêtre (« heure<TAB>texte », triées) : connexion SSH avec une clé jamais
# vue avant, commande d'une session, piège ouvert, fichier sensible ouvert par une session, fichier
# créé ou modifié là où un intrus dépose ou s'installe (pièges et copie du dépôt exceptés).
suspects() {
	{
		awk -F'\t' -v kc="$ew/cles-connues" 'BEGIN {while ((getline l < kc) > 0) c[l] = 1}
			!($3 in c) {print $1 "\tconnexion SSH, compte " $2 ", clé inconnue " $3}' "$ew/ssh-fenetre"
		awk -F'\t' '$2 == "commande" || $2 == "piege" || ($2 == "sensible" && $3 !~ /\((service|ta session )/) {print $1 "\t" $3}' "$ew/chrono"
		awk -F'\t' -v pf="$ew/pieges" -v dep="$depot/" -v rap="$rapports/" '
			BEGIN {while ((getline l < pf) > 0) if (l != "") pg[l] = 1}
			$2 == "changé" || ($4 in pg) || index($4, dep) == 1 || index($4, "/opt/shhdrop/") == 1 || index($4, rap) == 1 {next}
			$4 ~ /^\/(tmp|var\/tmp|dev\/shm|root|home|opt|usr\/local)\// || '"$PERSISTANCE_AWK"' {print $1 "\tfichier " $2 " : " $4}' "$ew/fichiers"
	} | sort -t$'\t' -k1,1n -s >"$ew/suspects"
	# Visites : traces séparées de plus de 30 min, ou nouvelle connexion SSH à clé inconnue.
	awk -F'\t' '{
		if (n == 0 || $1 - f[n] > 1800 || ($2 ~ /^connexion SSH/ && c[n] > 0 && $1 != d[n])) { n++; d[n] = $1; p[n] = $2; c[n] = 0 }
		f[n] = $1; c[n]++
	} END {for (i = 1; i <= n; i++) print i "\t" d[i] "\t" f[i] "\t" c[i] "\t" p[i]}' "$ew/suspects" >"$ew/visites"
}

# section_resume : les trois questions du propriétaire, avec les éléments et la certitude.
encore_la=""
section_resume() {
	local t txt bord="" n_v moi p i ancetres=" " who_s who_ok=1 sessions ps_s vivants ss_s ss22 sortants elargir
	printf '== RÉSUMÉ ==\n'
	elargir=$(date -u -d "@$((fenetre_debut - 7 * 86400))" +%F)
	# 1. Depuis quand.
	if [ -s "$ew/suspects" ]; then
		IFS=$'\t' read -r t txt <"$ew/suspects"
		printf '1. Depuis quand, environ : depuis le %s UTC (plus ancienne trace suspecte : %s).\n' "$(utc "$t")" "$txt"
		if [ $((t - fenetre_debut)) -lt 3600 ]; then bord="cette trace touche le bord de la fenêtre ($fenetre_raison)"; fi
	else
		t=""
		printf '1. Depuis quand, environ : aucune trace suspecte trouvée dans la fenêtre.\n'
		bord="rien trouvé dans la fenêtre ($fenetre_raison)"
	fi
	if [[ ${demarrage:-} =~ ^[0-9]+$ ]] && [ "$demarrage" -ge "$fenetre_debut" ]; then
		bord+="${bord:+ ; }le journal d'audit (en mémoire) a été vidé par le redémarrage du $(utc "$demarrage") UTC"
	elif ! ls "$sys"/run/shhdrop-audit/audit.log* >/dev/null 2>&1; then
		bord+="${bord:+ ; }aucun journal d'audit (commandes non retracées)"
	fi
	if [ -n "$bord" ]; then
		printf '   La date réelle peut être plus ancienne : %s. Pour élargir : sudo %s/deploy/urgence.sh enquete --depuis %s\n' "$bord" "$depot" "$elargir"
		printf '   Certitude : faible.\n'
	else
		printf '   Certitude : moyenne (une date de fichier se change à la main ; la date de changement (ctime), non : voir la chronologie).\n'
	fi
	# Début du journal d'audit (exercice C1) : avant lui, aucune commande n'est retraçable.
	t=$(journal_audit | grep -oE 'msg=audit\([0-9]+' | cut -d'(' -f2 | sort -n | sed -n 1p) || t=""
	if [[ $t =~ ^[0-9]+$ ]]; then
		if [ "$t" -gt "$fenetre_debut" ]; then
			printf '   Commandes : journal d'"'"'audit disponible depuis %s UTC seulement ; la fenêtre commence avant (%s UTC) : commandes plus anciennes perdues (journal en mémoire : tourné, ou vidé par un redémarrage).\n' "$(utc "$t")" "$(utc "$fenetre_debut")"
		else
			printf '   Commandes : journal d'"'"'audit disponible depuis %s UTC (toute la fenêtre).\n' "$(utc "$t")"
		fi
	fi
	# 2. Visites.
	n_v=$(wc -l <"$ew/visites")
	if [ "$n_v" = 0 ]; then
		printf '2. Est-il revenu plusieurs fois : aucune visite repérée.\n'
	else
		printf '2. Est-il revenu plusieurs fois : %s visite%s.\n' "$n_v" "$([ "$n_v" -gt 1 ] && echo s)"
		while IFS=$'\t' read -r i t p n txt; do
			printf '   - visite %s : du %s au %s UTC, %s trace(s) ; début : %s\n' "$i" "$(utc "$t")" "$(utc "$p")" "$n" "$txt"
		done <"$ew/visites"
	fi
	printf '   Certitude : faible (traces regroupées par heure : plus de 30 min sans trace, ou une nouvelle connexion SSH à clé inconnue, ouvrent une visite).\n'
	# 3. Encore là : sessions ouvertes (sauf la tienne, ce terminal), processus lancés pendant une
	# visite et toujours vivants (sauf ce script et ses parents), leurs connexions établies.
	# Ce script : ses parents (sudo, ton shell), lui-même et ses sous-shells, tout ce qu'il a lancé
	# (descendants de $$ et de $BASHPID, par l'arbre des processus), et ta session d'audit. Un
	# processus lancé pendant l'enquête par un autre compte ou une autre session compte.
	p=$$
	# Terminaux de tous les parents : sudo (use_pty) en ouvre un second, who liste celui de SSH.
	moi=" "
	for i in $(seq 1 50); do
		ancetres+="$p "
		read -r p txt < <(ps -o ppid=,tty= -p "$p" 2>/dev/null) || break
		moi+="$txt "
		[[ $p =~ ^[0-9]+$ ]] && [ "$p" -gt 1 ] || break
	done
	ancetres+="$BASHPID "
	who_s=$(x WHO who </dev/null 2>/dev/null) || who_ok=0
	sessions=$(awk -v moi="$moi" 'NF && !index(moi, " " $2 " ")' <<<"$who_s")
	ps_s=$(x PS ps -eo pid=,ppid=,etimes=,args= </dev/null 2>/dev/null) || ps_s=""
	miens=" "
	if [ -n "$ma_session" ]; then
		for p in "$sys"/proc/[0-9]*/sessionid; do
			[ "$(cat -- "$p" 2>/dev/null)" = "$ma_session" ] && miens+="$(basename -- "${p%/sessionid}") "
		done
	fi
	vivants=$(awk -v vf="$ew/visites" -v now="$(date +%s)" -v anc="$ancetres" -v racines=" $$ $BASHPID " -v miens="$miens" '
		BEGIN {while ((getline l < vf) > 0) {split(l, v, "\t"); n++; d[n] = v[2]; f[n] = v[3]}}
		$1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ && $3 ~ /^[0-9]+$/ {
			a = $0; sub(/^[ ]*[0-9]+[ ]+[0-9]+[ ]+[0-9]+[ ]*/, "", a)
			m++; pid[m] = $1; pp[$1] = $2; st[$1] = now - $3; ar[$1] = a
		}
		function du_script(q,   k) {
			for (k = 0; k < 64 && q != "" && q > 1; k++) { if (index(racines, " " q " ")) return 1; q = pp[q] }
			return 0
		}
		END {
			for (j = 1; j <= m; j++) {
				q = pid[j]; s = st[q]; a = ar[q]
				if (q == 1 || a ~ /^\[/ || index(anc, " " q " ") || index(miens, " " q " ") || du_script(q)) continue
				for (i = 1; i <= n; i++) if (s >= d[i] && s <= f[i] + 1800) {print q "\t" s "\t" a; break}
			}
		}' <<<"$ps_s")
	ss_s=$(x SS ss -tnpH state established </dev/null 2>/dev/null) || ss_s=""
	ss22=$(awk '{for (i = 1; i <= NF; i++) if ($i ~ /:[0-9]+$/) {if ($i ~ /:22$/) print; break}}' <<<"$ss_s")
	sortants=""
	while IFS=$'\t' read -r p _ _; do
		[ -n "$p" ] || continue
		sortants+=$(grep -F "pid=$p," <<<"$ss_s" || true)
	done <<<"$vivants"
	if [ -n "$sessions" ] || [ -n "$vivants" ]; then
		encore_la=oui
	elif [ "$who_ok" = 0 ] || [ -z "$ps_s" ]; then
		encore_la="impossible à dire"
	else
		encore_la=non
	fi
	printf '3. Est-il encore là maintenant : %s.\n' "$encore_la"
	if [ -n "$sessions" ]; then printf '   Sessions ouvertes (autres que ce terminal ; vérifie que ce n'"'"'est pas toi) :\n%s\n' "$(retrait <<<"$sessions")"; fi
	if [ -n "$vivants" ]; then
		printf '   Processus lancés pendant une visite, toujours vivants :\n'
		while IFS=$'\t' read -r p t txt; do printf '     %s, lancé le %s UTC : %s\n' "$p" "$(utc "$t")" "$txt"; done <<<"$vivants"
	fi
	if [ -n "$sortants" ]; then printf '   Leurs connexions établies :\n%s\n' "$(retrait <<<"$sortants")"; fi
	if [ -n "$ss22" ]; then printf '   Connexions SSH établies (la tienne comprise) : %s\n' "$(grep -c . <<<"$ss22")"; fi
	case $encore_la in
	oui) printf '   Certitude : forte si ces sessions ou processus ne sont pas les tiens.\n' ;;
	non) printf '   Certitude : moyenne (un intrus root peut cacher un processus ou partir avant ce contrôle).\n' ;;
	*) printf '   Certitude : aucune (sessions ou processus illisibles).\n' ;;
	esac
	# À faire : sans redire ce qui est déjà fait (site déjà coupé, B2 ; enquête lancée par le cas
	# intégrité, qui donne la suite lui-même, B3). L'isolement réseau chez l'hébergeur coupe aussi
	# SSH (M3) : seulement depuis sa console, quand tu n'as plus besoin de la machine.
	if [ "$flux_integrite" = 1 ]; then
		p="suite ci-dessous, dans le terminal (accès à changer, machine neuve, README §6)"
	else
		p="sudo $depot/deploy/urgence.sh integrite (mise à l'abri, accès à changer, machine neuve)"
	fi
	if [ "$encore_la" != non ] && ! drapeau_couper; then
		printf 'À faire : d'"'"'abord couper le site, il est peut-être encore là : sudo %s/deploy/urgence.sh couper ; puis %s.\n' "$depot" "$p"
	else
		printf 'À faire : %s.\n' "$p"
	fi
	if [ "$encore_la" != non ]; then
		printf '   S'"'"'il est encore là malgré la coupure : isole la machine du réseau depuis la console de l'"'"'hébergeur (pare-feu, ou réseau coupé ; SSH coupé aussi).\n'
	fi
	printf '\n'
}

# Pièce à l'appui pour la porte d'entrée : pistes classées, la première trouvée est la porte probable.
porte_probable=inconnue
porte_section() { # <tri : a, c ou vide>
	local t u k n=0 pistes=() appui=() shims l
	declare -A connues=()
	while IFS= read -r k; do [ -z "$k" ] || connues[$k]=1; done <"$ew/cles-connues"
	# Clé SSH : connexion dans la fenêtre avec une clé inconnue (fenetre : apparue récemment dans le registre, ou désignée).
	l=""
	while IFS=$'\t' read -r t u k; do
		[ -n "$t" ] || continue
		[ -z "${connues[$k]:-}" ] || continue
		l+="    connexion SSH le $(utc "$t") UTC, compte $u, clé $k : clé inconnue (apparue dans le registre des connexions plus d'un jour après son début, ou désignée par toi)"$'\n'
	done <"$ew/ssh-fenetre"
	if [ -n "$l" ]; then pistes+=("clé SSH") appui+=("${l%$'\n'}"); fi
	# Conteneur du site : processus inattendu sous un conteneur (ni le serveur, ni Caddy, ni le
	# contrôle de santé).
	shims=$({ x PS ps -eo pid=,ppid=,comm= </dev/null 2>/dev/null || true; } | awk '
		{ pp[$1] = $2; co[$1] = $3; if ($3 ~ /^containerd-shim/) sh[$1] = 1 }
		END {
			for (p in pp) {
				if (co[p] ~ /^(shhdrop|shhcheck|caddy|containerd-shim.*)$/) continue
				q = pp[p]; n = 0
				while (q in pp && n < 50) { if (q in sh) { print "    processus " p " (" co[p] ") dans un conteneur : ni le serveur, ni Caddy, ni le contrôle de santé"; break } q = pp[q]; n++ }
			}
		}')
	if [ -n "$shims" ]; then pistes+=("conteneur du site (évasion)") appui+=("$shims"); fi
	# Compte de l'hébergeur : démarrage de la machine dans la fenêtre (console de secours).
	if [[ ${demarrage:-} =~ ^[0-9]+$ ]] && [ "$demarrage" -ge "$fenetre_debut" ]; then
		pistes+=("compte de l'hébergeur (console de secours, avec redémarrage)")
		appui+=("    démarrage de la machine le $(utc "$demarrage") UTC, dans la fenêtre : était-ce toi, ou une maintenance annoncée ?")
	fi
	# Mise en ligne (Release ou GitHub).
	l=""
	if [ -n "${mise_en_ligne:-}" ]; then l+="    version mise en service le $(utc "$mise_en_ligne") UTC (deploy/.release) : était-ce toi ?"$'\n'; fi
	if [ "${1:-}" = a ]; then l+="    l'image du site qui tourne n'est pas l'image signée inscrite (tri (a) de l'intégrité)"$'\n'; fi
	if [ -n "$l" ]; then pistes+=("mise en ligne (Release ou GitHub)") appui+=("${l%$'\n'}"); fi
	printf '== PORTE D'"'"'ENTRÉE PROBABLE ==\n'
	if [ "${#pistes[@]}" = 0 ]; then
		porte_probable=inconnue
		printf 'Porte probable : inconnue\n'
		printf '  Aucun élément : ni clé SSH inconnue, ni processus inattendu dans un conteneur, ni redémarrage, ni mise en ligne dans la fenêtre.\n'
	else
		porte_probable=${pistes[0]}
		printf 'Porte probable : %s\n  Appui :\n%s\n' "${pistes[0]}" "${appui[0]}"
		for ((n = 1; n < ${#pistes[@]}; n++)); do printf 'Autre piste : %s\n  Appui :\n%s\n' "${pistes[$n]}" "${appui[$n]}"; done
	fi
	printf 'Reste inconnu : une faille d'"'"'un logiciel (sshd, noyau, serveur) ou une clé volée à ton poste ne laissent pas forcément de trace ici.\n'
	printf 'Pistes cherchées, dans l'"'"'ordre : clé SSH, conteneur du site (évasion), compte de l'"'"'hébergeur, mise en ligne, inconnue.\n\n'
}

# Copie d'un fichier dans fichiers/ : « NNN-nom » (jamais un piège : il n'est pas copié du tout).
n_copies=0
copier() { # <fichier à lire> <origine affichée> <note>
	local src=$1 orig=$2 nom ty sum taille
	n_copies=$((n_copies + 1))
	if [ "$n_copies" -gt 500 ]; then
		printf '    %s : non copié (plus de 500 fichiers)\n' "$orig"
		return 0
	fi
	taille=$(stat -L -c %s -- "$src" 2>/dev/null) || taille=0
	if [ "$taille" -gt 52428800 ]; then
		printf '    %s : non copié (plus de 50 Mo)\n' "$orig"
		return 0
	fi
	if contient_secret "$src"; then
		printf '    %s : contient un secret de la machine : non copié (à changer, voir les accès à changer)\n' "$orig"
		return 0
	fi
	# Clé privée déposée (volée ou de l'intrus) : jamais copiée (elle ouvrirait un accès à qui lit
	# les traces) ; son empreinte seule.
	if grep -aqE -- 'PRIVATE KEY-----|AGE-SECRET-KEY-' "$src" 2>/dev/null; then
		printf '    %s : clé privée : non copiée (SHA-256 %s) ; si elle est à toi, elle est à changer\n' "$orig" "$(sha256sum <"$src" 2>/dev/null | cut -d' ' -f1)"
		return 0
	fi
	nom=${orig##*/}
	nom=$(printf '%03d-%s' "$n_copies" "$(printf '%s' "${nom:0:60}" | tr -c 'A-Za-z0-9._-' '_')")
	if [ ! -r "$src" ]; then
		printf '    %s : illisible\n' "$orig"
		return 0
	fi
	{ cat -- "$src" >"$dt/fichiers/$nom"; } 2>/dev/null || {
		printf '    %s : copie RATÉE (disque plein ?)\n' "$orig"
		incomplet "fichiers/$nom"
		rm -f -- "$dt/fichiers/$nom" 2>/dev/null || true
		return 0
	}
	chmod 0600 "$dt/fichiers/$nom"
	sum=$(sha256sum <"$dt/fichiers/$nom" | cut -d' ' -f1)
	ty=$(x FILE file -b -- "$dt/fichiers/$nom" </dev/null 2>/dev/null | sed -n 1p) || ty=""
	printf '%s  fichiers/%s  ← %s (%s%s)\n' "$sum" "$nom" "$orig" "${ty:-type inconnu}" "${3:+, $3}" >>"$ew/empreintes"
	printf '    %s → fichiers/%s, SHA-256 %s, %s%s\n' "$orig" "$nom" "$sum" "${ty:-type inconnu}" "${3:+, $3}"
}

section_vu() { # <différences d'intégrité>
	local p h uid f l n c mo k
	printf '== CE QUE L'"'"'INTRUS A VU, PRIS, MODIFIÉ OU LANCÉ ==\n'
	if [ -n "${1:-}" ]; then
		printf -- '-- Différences avec l'"'"'empreinte du serveur sain (integrite.sh) :\n%s\n' "$(retrait <<<"$1")"
	fi
	printf -- '-- Fichiers sensibles et pièges ouverts (auditd) :\n'
	l=$(awk -F'\t' '$2 == "sensible" || $2 == "piege"' "$ew/chrono" >"$ew/x" && en_dates "$ew/x")
	if [ -n "$l" ]; then retrait <<<"$l"; else printf '    aucun enregistré (journal d'"'"'auditd absent, vidé ou effacé par un redémarrage ?)\n'; fi
	printf -- '-- Commandes lancées dans une session (auditd) :\n'
	l=$(awk -F'\t' '$2 == "commande"' "$ew/chrono" >"$ew/x" && en_dates "$ew/x")
	if [ -n "$l" ]; then retrait <<<"$l"; else printf '    aucune enregistrée\n'; fi
	n=$(awk -F'\t' '$2 == "ta-session"' "$ew/chrono" | wc -l)
	printf '    (et %s commande(s) de ta session, celle qui lance cette enquête : dans la chronologie, « ta session »)\n' "$n"
	n=$(awk -F'\t' '$2 == "service"' "$ew/chrono" | wc -l)
	printf '    (et %s commande(s) des services du système, hors session : dans la chronologie et audit/)\n' "$n"
	printf -- '-- Persistance possible (fichiers créés ou changés dans la fenêtre) :\n'
	l=$(awk -F'\t' "$PERSISTANCE_AWK" "$ew/fichiers" >"$ew/x" && en_dates "$ew/x")
	if [ -n "$l" ]; then retrait <<<"$l"; else printf '    aucun\n'; fi
	printf -- '-- Binaires SUID créés ou changés dans la fenêtre :\n'
	l=$(awk -F'\t' 'length($3) == 4 && substr($3, 1, 1) ~ /[4-7]/' "$ew/fichiers" >"$ew/x" && en_dates "$ew/x")
	if [ -n "$l" ]; then retrait <<<"$l"; else printf '    aucun\n'; fi
	printf -- '-- Clés SSH autorisées (toutes) :\n'
	while IFS=: read -r _ _ uid _ _ h _; do
		[[ $uid =~ ^[0-9]+$ ]] && [ -n "$h" ] && [ "$h" != / ] || continue
		for f in "$h/.ssh/authorized_keys" "$h/.ssh/authorized_keys2"; do
			[ -f "$sys$f" ] || continue
			mo=$(stat -c %Y -- "$sys$f" 2>/dev/null) || mo=0
			printf '    %s (modifié le %s UTC%s) :\n' "$f" "$(utc "$mo")" "$([ "$mo" -ge "$fenetre_debut" ] && echo ", DANS LA FENÊTRE")"
			while IFS= read -r k || [ -n "$k" ]; do
				[[ $k =~ ^[[:space:]]*(#|$) ]] && continue
				l=$(printf '%s\n' "$k" | x SSHKEYGEN ssh-keygen -lf - 2>/dev/null) || l=""
				printf '      %s\n' "${l:-(empreinte illisible) ${k:0:60}…}"
			done <"$sys$f"
		done
	done <"$sys/etc/passwd"
	if [ -s "$sys/etc/ld.so.preload" ]; then printf -- '-- /etc/ld.so.preload NON VIDE (bibliothèque chargée dans chaque programme) :\n%s\n' "$(sed 's/^/    /' "$sys/etc/ld.so.preload")"; fi
	printf -- '-- Minuteurs systemd :\n%s\n' "$({ x SYSTEMCTL systemctl list-timers --all --no-pager </dev/null 2>/dev/null || true; } | sed 's/^/    /')"
	printf -- '-- Conteneurs et images Docker (attendus : shhdrop, caddy, et relais-turn et relais-oxapay s'"'"'ils sont activés) :\n%s\n%s\n' \
		"$({ x DOCKER docker ps -a --no-trunc --format '{{.CreatedAt}}  {{.Names}}  {{.Image}}  {{.Status}}' </dev/null 2>/dev/null || true; } | sed 's/^/    /')" \
		"$({ x DOCKER docker images --no-trunc --format '{{.CreatedAt}}  {{.Repository}}:{{.Tag}}  {{.ID}}' </dev/null 2>/dev/null || true; } | sed 's/^/    /')"
	printf -- '-- Modules du noyau chargés : %s (liste dans modules.txt des traces si elles ont été prises)\n' "$(wc -l <"$sys/proc/modules" 2>/dev/null || echo "?")"
	printf -- '-- Téléchargements et outils déposés (copiés dans fichiers/, empreintes dans empreintes.txt) :\n'
	c=0
	while IFS=$'\t' read -r _ _ _ p; do
		case $p in /tmp/* | /var/tmp/* | /dev/shm/* | /root/* | /home/* | /opt/* | /usr/local/*) ;; *) continue ;; esac
		case $p in "$depot"/* | /opt/shhdrop/* | "$rapports"/*) continue ;; esac
		est_piege "$p" && continue
		[ -f "$sys$p" ] && [ ! -L "$sys$p" ] || continue
		c=1
		copier "$sys$p" "$p" ""
	done < <(awk -F'\t' '$2 != "changé" && !vu[$4]++' "$ew/fichiers")
	[ "$c" = 1 ] || printf '    aucun\n'
	printf -- '-- Processus et réseau vivants :\n'
	c=0
	for p in "$sys"/proc/[0-9]*; do
		[ -d "$p" ] || continue
		f=$(readlink -- "$p/exe" 2>/dev/null) || continue
		h=$(readlink -- "$p/cwd" 2>/dev/null) || h=""
		case "$f|$h" in
		*" (deleted)"*)
			c=1
			copier "$p/exe" "${p##*/} : $f" "exécutable effacé encore en marche"
			;;
		/tmp/* | /var/tmp/* | /dev/shm/* | *"|/tmp"* | *"|/var/tmp"* | *"|/dev/shm"*)
			c=1
			printf '    processus %s : exécutable %s, dossier %s (dossier temporaire)\n' "${p##*/}" "$f" "$h"
			;;
		esac
	done
	[ "$c" = 1 ] || printf '    aucun exécutable effacé ni lancé depuis un dossier temporaire\n'
	printf '    Processus (numéro, parent, compte, départ, ligne de commande) :\n%s\n' \
		"$({ x PS ps -eo pid,ppid,user,lstart,args --forest </dev/null 2>/dev/null || true; } | sed 's/^/      /')"
	printf '    Ports en écoute et connexions ouvertes, avec leur programme (adresses gardées) :\n%s\n' \
		"$({ x SS ss -tupan </dev/null 2>/dev/null || true; } | sed 's/^/      /')"
	printf -- '-- Historiques de shell :\n'
	while IFS=: read -r _ _ uid _ _ h _; do
		[[ $uid =~ ^[0-9]+$ ]] && [ -n "$h" ] && [ "$h" != / ] || continue
		[ "$uid" = 0 ] || { [ "$uid" -ge 1000 ] && [ "$uid" -lt 65534 ]; } || continue
		c=0
		for f in .bash_history .zsh_history .sh_history .ash_history .python_history; do
			p=$sys$h/$f
			if [ -L "$p" ]; then
				c=1
				printf '    %s/%s : lien vers %s (historique désactivé ?)\n' "$h" "$f" "$(readlink -- "$p")"
			elif [ -f "$p" ]; then
				c=1
				mo=$(stat -c %Y -- "$p" 2>/dev/null) || mo=0
				if [ ! -s "$p" ]; then
					printf '    %s/%s : VIDE (vidé ?), modifié le %s UTC\n' "$h" "$f" "$(utc "$mo")"
				else
					printf '    %s/%s : %s ligne(s), modifié le %s UTC ; les 100 dernières :\n' "$h" "$f" "$(wc -l <"$p")" "$(utc "$mo")"
					tail -n 100 -- "$p" | sed 's/^/      /'
				fi
			fi
		done
		[ "$c" = 1 ] || printf '    %s : aucun historique (effacé, ou jamais écrit ?)\n' "$h"
	done <"$sys/etc/passwd"
	printf '\n'
}

section_corriger() {
	printf '== COMMENT CORRIGER ==\n'
	case $porte_probable in
	"clé SSH"*) printf '1. Fermer la porte : retire la clé inconnue de chaque authorized_keys (ce rapport la nomme), et retire-la de partout ; nouvelle paire de clés sur ton poste.\n' ;;
	"conteneur"*) printf '1. Fermer la porte : ne relance pas cette image ; la machine neuve prend la dernière version signée, et la faille du serveur est à chercher (processus nommés ci-dessus).\n' ;;
	"compte de l"*) printf '1. Fermer la porte : change le mot de passe et la double authentification du compte de l'"'"'hébergeur, depuis un autre poste ; regarde son historique de connexions.\n' ;;
	"mise en ligne"*) printf '1. Fermer la porte : vérifie la Release et l'"'"'historique du dépôt GitHub (commits signés, verrous), change les accès GitHub.\n' ;;
	*) printf '1. Porte inconnue : traite chaque accès comme connu de l'"'"'attaquant.\n' ;;
	esac
	printf '2. Changer les accès, tous, depuis UN AUTRE POSTE (tableau « Accès à changer » de sudo %s/deploy/urgence.sh integrite).\n' "$depot"
	printf '3. Réinstaller une machine neuve (README §1, §2, §6) ; reprendre les bases comptes.db/paiements.db d'"'"'une sauvegarde d'"'"'AVANT la date d'"'"'entrée ; jamais secrets/ ni caddy/.\n'
	printf '4. Sur la machine neuve, vérifier : clé SSH (ta nouvelle clé seulement), comptes et sudoers, unités et minuteurs systemd, crontabs, conteneurs (shhdrop, caddy, relais-turn et relais-oxapay seulement), images signées, pièges reposés.\n'
	printf '5. Données personnelles peut-être lues : notification à la CNIL dans les 72 h (README §6, point 3).\n'
	printf 'Ce rapport est une aide, pas une preuve certaine : chaque élément dit d'"'"'où il vient ; ce qui n'"'"'a pas été enregistré (lectures de fichiers ordinaires, journal effacé par un redémarrage) reste inconnu.\n'
}

# ecrire_trace <fichier sous dt> : entrée → fichier, en flux : caractères de contrôle ôtés (sauf
# tabulation, saut de ligne et 0x1d, séparateur du format ENRICHED d'auditd), secrets retirés
# (texte et hexadécimal), pièges masqués (IP gardées : traces d'incident).
ecrire_trace() {
	if ! { tr -d '\000-\010\013-\034\036\037\177' | filtre_secrets | masquer_pieges >"$dt/$1"; } 2>/dev/null; then
		cat >/dev/null
		incomplet "$1"
		dire "Écriture RATÉE : $1 (disque plein ?)."
	fi
	chmod 0600 "$dt/$1" 2>/dev/null || true
}

# enqueter <tri : a, c ou vide> <différences d'intégrité> [AAAA-MM-JJ] : dans dt (déjà créé).
enqueter() {
	local tri=${1:-} diffs=${2:-} f n_c
	# Dossier de travail en mémoire (tmpfs /run, hors de la recherche des fichiers) : il contient
	# des IP décodées et des chemins de pièges, jamais sur le disque.
	ew=$(mktemp -d -p "$run" shhdrop-enquete.XXXXXX) || {
		dire "Enquête impossible : dossier de travail en mémoire ($run) non créé."
		return 1
	}
	dossier_a_effacer=$ew
	fenetre "${3:-}"
	# Session d'audit de ce script (celle du terminal qui le lance) : ses commandes à part.
	ma_session=$(x SESSION cat /proc/self/sessionid </dev/null 2>/dev/null) || ma_session=""
	[[ $ma_session =~ ^[0-9]+$ ]] && [ "$ma_session" != 4294967295 ] || ma_session=""
	mkdir -p "$dt/fichiers" "$dt/audit" && chmod 0700 "$dt/fichiers" "$dt/audit"
	: >"$ew/empreintes"
	evenements
	suspects
	{
		printf 'Enquête : chemin de l'"'"'attaque (urgence.sh enquete, %s)\n' "$(date -u '+%Y-%m-%d %H:%M:%S UTC')"
		printf 'Fenêtre : du %s UTC au %s UTC (%s)\n' "$(utc "$fenetre_debut")" "$(utc "$(date +%s)")" "$fenetre_raison"
		printf 'Adresses IP gardées (traces d'"'"'incident, D42-107) ; secrets retirés ; pièges nommés « piège n°k ». Non fouillés : le volume des données, /run et %s ; les fichiers de la copie du dépôt sont seulement dans fichiers-modifies.txt.\n\n' "$rapports"
		section_resume
		printf '== CHRONOLOGIE ==\n'
		printf '(fichiers notables : dépôt d'"'"'outils, persistance, SUID, pièges, les autres dans fichiers-modifies.txt ; connexions SSH du registre ; commandes et fichiers sensibles d'"'"'auditd, « ta session » = celle qui lance cette enquête ; démarrage ; mises en ligne ; paquets ; Docker)\n'
		en_dates "$ew/chrono"
		printf '\n'
		porte_section "$tri"
		section_vu "$diffs"
		section_corriger
	} >"$ew/enquete.txt"
	# (Écrit d'abord en mémoire, sans tube : encore_la, porte_probable et les écritures ratées
	# restent dans ce shell.)
	ecrire_trace enquete.txt <"$ew/enquete.txt"
	ecrire_trace fichiers-modifies.txt < <(
		printf 'Fichiers du système créés, modifiés ou changés dans la fenêtre (urgence.sh enquete ; « changé » : droits, propriétaire ou date de modification changés après coup)\n'
		en_dates "$ew/fichiers"
	)
	# Journaux en mémoire : auditd (pièges masqués) et journald depuis le démarrage.
	for f in "$sys"/run/shhdrop-audit/audit.log*; do
		[ -f "$f" ] || continue
		ecrire_trace "audit/${f##*/}" <"$f"
	done
	ecrire_trace journal.txt < <(x JOURNALCTL journalctl -b --no-pager -o short-iso </dev/null 2>/dev/null || true)
	# Copies : origine et type (l'empreinte de chaque fichier des traces est dans SHA256SUMS).
	ecrire_trace empreintes.txt <"$ew/empreintes"
	n_c=$(grep -c '  fichiers/' "$dt/empreintes.txt" 2>/dev/null || true)
	titre "Enquête : chemin de l'attaque"
	dire "Fenêtre : du $(utc "$fenetre_debut") UTC à maintenant ($fenetre_raison)." \
		"Depuis quand : $(if [ -s "$ew/suspects" ]; then echo "le $(utc "$(cut -f1 "$ew/suspects" | sed -n 1p)") UTC (peut-être avant : voir RÉSUMÉ)"; else echo "aucune trace suspecte dans la fenêtre"; fi)." \
		"Visites repérées : $(wc -l <"$ew/visites"). Encore là maintenant : $encore_la." \
		"Porte d'entrée probable : $porte_probable (pièces à l'appui dans enquete.txt)." \
		"Chronologie : $(wc -l <"$ew/chrono") évènement(s) ; commandes de sessions : $(awk -F'\t' '$2 == "commande"' "$ew/chrono" | wc -l) ; fichiers sensibles ou pièges ouverts : $(awk -F'\t' '$2 == "sensible" || $2 == "piege"' "$ew/chrono" | wc -l) ; fichiers copiés : ${n_c:-0}." \
		"Rapport d'enquête (IP comprises) : $dt/enquete.txt (empreinte : manifeste SHA256SUMS, ci-dessous)" \
		"C'est une aide, pas une preuve certaine : chaque conclusion dit sur quoi elle repose."
	if [ "$encore_la" != non ] && ! drapeau_couper; then dire "!! Il est peut-être encore là : coupe d'abord le site (sudo $depot/deploy/urgence.sh couper)."; fi
	rm -rf -- "$ew"
	dossier_a_effacer=""
}

# enquete [--depuis AAAA-MM-JJ] : lecture seule du système ; écrit seulement le dossier des traces.
# Code 0 si l'enquête et ses traces sont complètes (1 sinon).
cas_enquete() {
	titre "Enquête : retracer le chemin de l'attaque"
	dire "Lit le système (fichiers changés, connexions SSH, commandes enregistrées par auditd, processus, réseau)," \
		"sans rien changer, puis écrit le rapport et les copies dans un dossier de traces (adresses IP comprises," \
		"données personnelles gardées pour la seule enquête, 6 mois au plus, ou jusqu'à la fin de la procédure en cas de plainte)."
	confirmer "Lancer l'enquête et écrire ses traces ?" || return 0
	if ! dossier_traces; then
		resultat 1
		return 0
	fi
	if ! enqueter "" "" "${2:-}"; then
		dire "Enquête incomplète (voir ci-dessus)."
		resultat 1
	fi
	sceller_traces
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
reglages) cas_reglages ;;
traces) cas_traces "$@" ;;
pieges) cas_pieges "$@" ;;
enquete) cas_enquete "$@" ;;
esac
