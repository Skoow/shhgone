#!/usr/bin/env bash
# Pièges (conception docs/conception/specs/2026-12-08-alertes-urgence-design.md, §9 ; décision du
# propriétaire du 8 décembre 2026) : faux fichiers aux noms tentants, posés là où un intrus
# regarde (/root, /root/.ssh, /etc, /opt, /var/backups). Le moindre accès envoie tout de suite
# l'URGENT « un piège a été ouvert ». Code public, réglages secrets : ce script est dans le dépôt,
# la liste des pièges n'existe que sur le serveur.
#
#   sudo <dépôt>/deploy/urgence.sh pieges poser    (passe par ici après « oui »)
#   deploy/pieges.sh poser       tire 3 à 5 pièges au hasard dans une liste fixe (jamais dans le
#                                dépôt, jamais sur un fichier existant), contenu factice tiré au
#                                hasard (aucun vrai secret), fichiers 0600 ; anciens pièges retirés ;
#                                liste dans /etc/shhdrop/pieges (0600) ; drapeau « piege » effacé ;
#                                puis integrite.sh refaire "pièges posés" et relance du service
#   deploy/pieges.sh liste       état de chaque piège (« piège n°k »), du service et du drapeau
#   deploy/pieges.sh surveiller  service shhdrop-pieges.service (Restart=always) : inotifywait
#                                lit la liste par --fromfile (elle n'est pas dans ps) ; à chaque
#                                ouverture, modification, changement de droits, déplacement ou
#                                effacement : e-mail URGENT tout de suite (le même piège au plus
#                                une fois par 10 min), puis drapeau <SHH_ALERTE_ETAT>/piege
#                                (« <envoi> <n°> <heure> », envoi 0 si l'e-mail n'est pas parti :
#                                alerte.sh le renvoie), rappelé chaque jour par alerte.sh.
#
# Jamais dans une sortie, un e-mail, le journal ou l'état : le chemin ou le nom d'un piège
# (« piège n°k », son rang dans la liste). La liste n'est ni dans le dépôt, ni dans deploy/.env.
# Ouvertures ignorées seulement pendant le contrôle d'intégrité (AIDE lit aussi les pièges) :
# drapeau integrite-en-cours d'integrite.sh ET son verrou tenu (un drapeau resté seul après un
# contrôle tué ne fait rien taire). Toute autre ouverture, même la tienne (grep -r), alerte.
# Limites (README) : un intrus root averti peut trouver la liste ou lire le disque sans ouvrir les
# fichiers ; inotify ne dit pas quel programme a ouvert le piège.
#
# Essais (deploy/test-pieges.sh ; variables refusées dans deploy/.env) : SHH_PIEGES_RACINE
# (préfixe des dossiers des pièges et de la liste), SHH_PIEGES_LISTE, SHH_PIEGES_INOTIFY,
# SHH_PIEGES_SYSTEMCTL, SHH_PIEGES_INTEGRITE (commandes de remplacement) ; SHH_INTEGRITE_ETAT,
# SHH_ALERTE_ETAT, SHH_ENV_FILE ; SHH_COURRIEL_ENVOI (courriel.sh).
set -euo pipefail
export LC_ALL=C
umask 077
here=$(cd "$(dirname "$0")" && pwd)
depot=$(cd "$here/.." && pwd)
die() {
	printf 'pièges : %s\n' "$*" >&2
	exit 1
}
dire() { printf 'pièges : %s\n' "$*"; }
usage() {
	printf 'usage : pieges.sh poser | liste | surveiller\n' >&2
	exit 64
}
[ $# -eq 1 ] || usage

racine=${SHH_PIEGES_RACINE:-}
liste=${SHH_PIEGES_LISTE:-$racine/etc/shhdrop/pieges}
integ_etat=${SHH_INTEGRITE_ETAT:-/var/lib/shhdrop-integrite}
systemctl_=${SHH_PIEGES_SYSTEMCTL:-systemctl}
inotify_=${SHH_PIEGES_INOTIFY:-inotifywait}
integrite_=${SHH_PIEGES_INTEGRITE:-$here/integrite.sh}
service=shhdrop-pieges.service

env_file=${SHH_ENV_FILE:-$here/.env}
if [ -f "$env_file" ]; then
	# shellcheck source=deploy/lire-env.sh
	. "$here/lire-env.sh"
	lire_env "$env_file" 0 || die "$env_file refusé (voir ci-dessus)"
fi
# shellcheck source=deploy/courriel.sh
. "$here/courriel.sh"
etat_alerte=${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}

# Pièges possibles : « dossier|nom|genre de contenu ». Dossier : il doit déjà exister (un
# sous-dossier du nom, comme .aws, est créé en 0700).
CANDIDATS=(
	"/root/.ssh|id_ed25519_ancien|ssh"
	"/root/.ssh|id_ed25519_github|ssh"
	"/root|.aws/credentials|aws"
	"/root|env.bak|cle"
	"/etc|shhdrop.env.bak|cle"
	"/opt|sauvegarde-cles.tar|tar"
	"/var/backups|env-production.bak|cle"
)

# numero <chemin> : rang du piège dans la liste (vide s'il n'y est pas).
numero() { grep -nxF -- "$1" "$liste" 2>/dev/null | head -n 1 | cut -d: -f1; }

# --- Contenu factice ------------------------------------------------------------------------------
# hasard <n> : n caractères [A-Za-z0-9] tirés de /dev/urandom (n ≤ 64).
hasard() {
	local x
	x=$(head -c 512 /dev/urandom | base64 -w0 | tr -dc 'A-Za-z0-9')
	printf '%s' "${x:0:$1}"
}
contenu_cle() {
	printf '# Ancienne configuration de production (garder jusqu%sà la migration)\n' "'"
	printf 'DB_PASSWORD=%s\nAPI_KEY=%s\nSMTP_PASSWORD=%s\nBACKUP_PASSPHRASE=%s\n' \
		"$(hasard 24)" "$(hasard 40)" "$(hasard 20)" "$(hasard 32)"
}
contenu() { # <genre> <dossier temporaire>
	local id
	case $1 in
	ssh)
		if command -v ssh-keygen >/dev/null 2>&1 &&
			ssh-keygen -q -N '' -t ed25519 -C "root@$(hostname -s 2>/dev/null || echo serveur)" -f "$2/k" </dev/null >/dev/null 2>&1; then
			cat "$2/k"
			rm -f -- "$2/k" "$2/k.pub"
		else
			contenu_cle
		fi
		;;
	aws)
		id=$(hasard 64 | tr '[:lower:]' '[:upper:]' | tr -dc 'A-Z2-7')
		printf '[default]\naws_access_key_id = AKIA%s\naws_secret_access_key = %s\nregion = eu-west-3\n' "${id:0:16}" "$(hasard 40)"
		;;
	tar)
		mkdir -p "$2/t"
		contenu_cle >"$2/t/.env"
		tar -C "$2/t" --owner=0 --group=0 --numeric-owner -cf - .env
		rm -rf -- "$2/t"
		;;
	*) contenu_cle ;;
	esac
}

# --- poser ----------------------------------------------------------------------------------------
# masquer : filtre ; chaque chemin d'un piège (en cours de pose, ancien, ou de la liste : rang =
# numéro de ligne) remplacé par son numéro ; une ligne qui finit par « : <dossier exact d'un
# piège> » finit par « dossier d'un piège ». Chemins avec et sans la racine des essais.
anciens=() nouveaux=() tmp="" ecrits=() crees=() fini=0
poser_fin() {
	local p
	rm -rf -- "${tmp:-}"
	[ "$fini" != 1 ] || return 0
	for p in "${ecrits[@]}"; do rm -f -- "$p"; done
	for p in "${crees[@]}"; do rmdir -- "$p" 2>/dev/null || true; done
}
masquer() {
	local l i x p d k=0 chemins=() noms=()
	for i in "${!nouveaux[@]}"; do
		chemins+=("${nouveaux[$i]%|*}")
		noms+=("piège n°$((i + 1))")
	done
	for i in "${!anciens[@]}"; do
		chemins+=("${anciens[$i]}")
		noms+=("ancien piège n°$((i + 1))")
	done
	if [ -f "$liste" ]; then
		while IFS= read -r p || [ -n "$p" ]; do
			k=$((k + 1))
			[ -n "$p" ] || continue
			chemins+=("$p")
			noms+=("piège n°$k")
		done <"$liste"
	fi
	while IFS= read -r l || [ -n "$l" ]; do
		for i in "${!chemins[@]}"; do
			p=${chemins[$i]} d=${chemins[$i]%/*}
			for x in "$d" "${d#"$racine"}"; do
				if [ -n "$x" ] && [[ $l == *" : $x" ]]; then l="${l%"$x"}dossier d'un piège"; fi
			done
			l=${l//"$p"/${noms[$i]}}
			if [ -n "$racine" ]; then l=${l//"${p#"$racine"}"/${noms[$i]}}; fi
		done
		printf '%s\n' "$l"
	done
}
# connu <chemin> : 0 si c'est l'emplacement d'un des pièges possibles (seuls ceux-là sont retirés).
connu() {
	local c d n
	for c in "${CANDIDATS[@]}"; do
		IFS='|' read -r d n _ <<<"$c"
		[ "$1" = "$racine$d/$n" ] && return 0
	done
	return 1
}
poser() {
	local c d n g p base reel depot_reel voulu i code=0 sortie
	[ -n "$racine" ] || [ "$(id -u)" = 0 ] || die "à lancer en root"
	depot_reel=$(cd "$depot" && pwd -P)
	if [ -f "$liste" ]; then
		while IFS= read -r p || [ -n "$p" ]; do
			if connu "$p"; then anciens+=("$p"); fi
		done <"$liste"
	fi
	# Tirage : 3 à 5 pièges, dans un ordre tiré au hasard ; jamais dans le dépôt ni sur un fichier
	# existant (sauf un ancien piège, retiré juste avant).
	voulu=$((3 + $(od -An -N1 -tu1 /dev/urandom | tr -d ' ') % 3))
	while IFS= read -r c; do
		[ "${#nouveaux[@]}" -lt "$voulu" ] || break
		IFS='|' read -r d n g <<<"$c"
		base=$racine$d
		[ -d "$base" ] && [ ! -L "$base" ] || continue
		p=$base/$n
		reel=$(cd "$base" && pwd -P)
		case "$reel/${n%/*}/" in "$depot_reel"/*) continue ;; esac
		if [ -e "$p" ] || [ -L "$p" ]; then
			case " ${anciens[*]} " in *" $p "*) ;; *) continue ;; esac
		fi
		nouveaux+=("$p|$g")
	done < <(printf '%s\n' "${CANDIDATS[@]}" | shuf --random-source=/dev/urandom)
	[ "${#nouveaux[@]}" -ge 3 ] || die "moins de 3 emplacements possibles (dossiers absents ?) : rien n'est posé"
	# Anciens pièges : surveillance arrêtée d'abord (les retirer alerterait), puis retirés.
	if [ "${#anciens[@]}" -gt 0 ]; then
		"$systemctl_" stop "$service" >/dev/null 2>&1 || true
		for p in "${anciens[@]}"; do rm -f -- "$p"; done
		dire "${#anciens[@]} ancien(s) piège(s) retiré(s)"
	fi
	tmp=$(mktemp -d)
	# Pose interrompue (erreur, signal) : les pièges déjà écrits et les dossiers créés pour eux
	# sont retirés (aucun piège hors de la liste).
	trap poser_fin EXIT
	for i in "${!nouveaux[@]}"; do
		p=${nouveaux[$i]%|*} g=${nouveaux[$i]##*|}
		nouveaux[i]=$p
		# Erreurs du système (elles citent le chemin) remplacées par un message sans chemin.
		if [ ! -d "${p%/*}" ]; then
			mkdir -m 0700 -- "${p%/*}" 2>/dev/null || die "piège n°$((i + 1)) : dossier impossible à créer, rien n'est posé"
			crees+=("${p%/*}")
		fi
		# set -C (O_EXCL) : jamais un fichier existant écrasé (créé entre le tirage et l'écriture).
		(
			set -C
			: >"$p"
		) 2>/dev/null || die "piège n°$((i + 1)) : fichier apparu entre-temps, rien n'est posé"
		ecrits+=("$p")
		chmod 0600 -- "$p" 2>/dev/null || die "piège n°$((i + 1)) : droits impossibles à régler, rien n'est posé"
		contenu "$g" "$tmp" >>"$p" 2>/dev/null || die "piège n°$((i + 1)) : écriture impossible, rien n'est posé"
	done
	mkdir -p "${liste%/*}"
	printf '%s\n' "${nouveaux[@]}" >"$liste.neuf"
	chmod 0600 "$liste.neuf"
	mv -f -- "$liste.neuf" "$liste"
	fini=1
	# Ouverture déjà signalée : gardée (ajoutée à piege.ancien, « <envoi> <n°> <heure> », sans
	# chemin), puis le drapeau est effacé (acquittement).
	if [ -f "$etat_alerte/piege" ]; then
		# Créée en 0600 dès le départ (umask 077 de ce script, redit ici : jamais lisible par d'autres).
		(
			umask 077
			cat -- "$etat_alerte/piege" >>"$etat_alerte/piege.ancien"
		)
		chmod 0600 "$etat_alerte/piege.ancien"
		rm -f -- "$etat_alerte/piege"
	fi
	dire "${#nouveaux[@]} piège(s) posé(s) : piège n°1 à n°${#nouveaux[@]} (liste : $liste, 0600)."
	# Les pièges sont des différences pour AIDE : nouvelle base, liste affichée, chemins masqués.
	sortie=$("$integrite_" refaire "pièges posés" </dev/null 2>&1) || code=$?
	printf '%s\n' "$sortie" | masquer
	if [ "$code" != 0 ]; then
		dire "base d'intégrité NON refaite (code $code) : le contrôle de la nuit signalera les pièges. Relance : sudo $depot/deploy/integrite.sh refaire \"pièges posés\""
	fi
	if "$systemctl_" enable "$service" >/dev/null 2>&1 && "$systemctl_" restart "$service" >/dev/null 2>&1; then
		dire "surveillance relancée ($service)."
	else
		dire "surveillance NON relancée : systemctl restart $service"
		code=1
	fi
	dire "Enregistrement par auditd (quelle commande a ouvert un piège) : seulement après sudo $depot/deploy/installer-surveillance.sh, puis un redémarrage et le déverrouillage du volume (règles d'audit verrouillées jusque-là ; l'alerte des pièges, elle, marche déjà)."
	dire "Pour voir où ils sont, dans ta propre fenêtre SSH seulement : sudo cat $liste (n'ouvre pas les pièges : ça déclenche l'alerte)."
	[ "$code" = 0 ]
}

# --- liste ----------------------------------------------------------------------------------------
lister() {
	local p k=0 ko=0 m e n t
	if [ ! -f "$liste" ]; then
		dire "aucun piège posé (sudo $depot/deploy/urgence.sh pieges poser)."
		return 1
	fi
	n=$(grep -c . "$liste" || true)
	dire "$n piège(s) dans la liste ($liste)."
	if [ "$n" = 0 ]; then ko=1; fi
	# stat seulement : rien n'est ouvert (aucune alerte).
	# Rang = numéro de ligne (une ligne vide compte), comme numero, masquer et integrite.sh.
	while IFS= read -r p || [ -n "$p" ]; do
		k=$((k + 1))
		[ -n "$p" ] || continue
		if [ -L "$p" ]; then
			dire "piège n°$k : remplacé par un lien"
			ko=1
		elif [ -f "$p" ]; then
			m=$(stat -c '%a' -- "$p")
			if [ "$m" = 600 ]; then dire "piège n°$k : en place"; else
				dire "piège n°$k : droits $m au lieu de 600"
				ko=1
			fi
		else
			dire "piège n°$k : absent"
			ko=1
		fi
	done <"$liste"
	e=$("$systemctl_" is-active "$service" 2>/dev/null || true)
	if [ "$e" = active ]; then dire "surveillance : active."; else
		dire "surveillance : ARRÊTÉE ($e) : systemctl status $service"
		ko=1
	fi
	if [ -f "$etat_alerte/piege" ]; then
		read -r _ k t <"$etat_alerte/piege" || true
		[[ ${k:-} =~ ^[0-9]+$ ]] || k="?"
		dire "ALERTE : le piège n°$k a été ouvert le $(date -u -d "@${t:-x}" '+%Y-%m-%d %H:%M UTC' 2>/dev/null || echo "?") : sudo $depot/deploy/urgence.sh integrite"
		ko=1
	fi
	[ "$ko" = 0 ]
}

# --- surveiller -----------------------------------------------------------------------------------
# integrite_en_cours : drapeau d'integrite.sh ET son verrou tenu (flock -n en échec : code 75).
integrite_en_cours() {
	local c=0
	[ -f "$integ_etat/integrite-en-cours" ] && [ -f "$integ_etat/verrou" ] || return 1
	flock -n -E 75 "$integ_etat/verrou" true 2>/dev/null || c=$?
	[ "$c" = 75 ]
}
alerter() { # <n°>
	local k=$1 t prec_k="" prec_t="" heure texte code=0 envoi
	t=$(date +%s)
	if [ -f "$etat_alerte/piege" ]; then read -r _ prec_k prec_t <"$etat_alerte/piege" || true; fi
	if [ "$prec_k" = "$k" ] && [[ $prec_t =~ ^[0-9]+$ ]] && [ $((t - prec_t)) -lt 600 ]; then
		dire "piège n°$k : nouvel évènement (déjà signalé il y a moins de 10 min)"
		return 0
	fi
	heure=$(date -u -d "@$t" '+%Y-%m-%d %H:%M UTC')
	dire "piège n°$k ouvert à $heure : e-mail URGENT"
	texte="Raison : Le piège n°$k a été ouvert à $heure.
Un faux fichier posé pour attraper un intrus vient d'être ouvert, modifié, déplacé ou effacé (le programme en cause n'est pas connu). Si ce n'est pas toi (un grep -r, par exemple), traite la machine comme compromise : ne redémarre pas, n'efface rien.

À faire :
  \$ sudo $depot/deploy/urgence.sh integrite"
	courriel_envoyer URGENT piege "$texte" "Shhgone URGENT : un piège a été ouvert" || code=$?
	case $code in 0 | 2) envoi=$t ;; *) envoi=0 ;; esac
	mkdir -p "$etat_alerte"
	chmod 0700 "$etat_alerte"
	printf '%s %s %s\n' "$envoi" "$k" "$t" >"$etat_alerte/piege.neuf"
	chmod 0600 "$etat_alerte/piege.neuf"
	mv -f -- "$etat_alerte/piege.neuf" "$etat_alerte/piege"
}
surveiller() {
	local p k n=0
	[ -f "$liste" ] && [ -s "$liste" ] || die "liste des pièges absente ou vide : rien n'est surveillé"
	while IFS= read -r p || [ -n "$p" ]; do
		n=$((n + 1))
		[ -e "$p" ] || die "piège n°$n absent : rien n'est surveillé (sudo $depot/deploy/urgence.sh pieges)"
	done <"$liste"
	dire "surveillance de $n piège(s)"
	while IFS= read -r p; do
		k=$(numero "$p")
		[ -n "$k" ] || k="?"
		if integrite_en_cours; then
			dire "piège n°$k : ignoré (contrôle d'intégrité en cours)"
			continue
		fi
		alerter "$k" || dire "piège n°$k : alerte impossible (voir ci-dessus)"
	done < <("$inotify_" -m -q -e open,modify,attrib,move_self,delete_self --format '%w' --fromfile "$liste" 2> >(masquer >&2))
	die "surveillance arrêtée (inotifywait terminé) : relancée par systemd"
}

case $1 in
poser) poser ;;
liste) lister ;;
surveiller) surveiller ;;
*) usage ;;
esac
