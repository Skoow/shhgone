#!/usr/bin/env bash
# Pièges (conception 2026-12-08-alertes-urgence-design.md §9) : faux fichiers aux noms tentants là où
# un intrus regarde ; le moindre accès envoie l'URGENT « un piège a été ouvert ». Le code est public,
# la liste des pièges n'existe que sur le serveur.
#
#   sudo <dépôt>/deploy/urgence.sh pieges poser    (passe par ici après « oui »)
#   deploy/pieges.sh poser       pose 3 à 5 pièges tirés d'une liste fixe (jamais sur un fichier
#                                existant), contenu factice, 0600 ; anciens retirés ; liste dans
#                                /etc/shhdrop/pieges (0600). Avant : integrite.sh verifier (en cas
#                                de différence, rien n'est posé). Pendant : drapeau pieges-pose
#                                (alerte.sh ne conclut rien). Après : service relancé, règles
#                                d'audit, PUIS integrite.sh refaire --attendu.
#   deploy/pieges.sh liste       état de chaque piège (« piège n°k »), du service et du drapeau
#   deploy/pieges.sh surveiller  service shhdrop-pieges.service (Restart=always) : inotifywait
#                                lit la liste par --fromfile (elle n'est pas dans ps) ; chaque
#                                accès envoie un URGENT, un par 10 min au plus (quota SMTP), puis
#                                drapeau <SHH_ALERTE_ETAT>/piege (« <envoi> <n°> <heure> », envoi 0
#                                si raté : alerte.sh renvoie). Chaque ouverture est comptée dans
#                                piege-ouvertures (« <nombre> <n°,n°…> <dernière> <première> »).
#
# Jamais le chemin ou le nom d'un piège dans une sortie, un e-mail, le journal ou l'état :
# « piège n°k ». Ouvertures ignorées seulement pendant le contrôle d'intégrité (AIDE les lit) :
# drapeau integrite-en-cours ET verrou tenu (un drapeau resté seul ne fait rien taire), 30 min au
# plus. Toute autre ouverture alerte, même la tienne (grep -r).
# Limites (README) : un intrus root averti peut trouver la liste ou lire le disque sans ouvrir les
# fichiers ; inotify ne dit pas quel programme a ouvert le piège.
#
# Essais (deploy/test-pieges.sh ; variables refusées dans deploy/.env) : SHH_PIEGES_RACINE
# (préfixe des dossiers des pièges et de la liste), SHH_PIEGES_LISTE, SHH_PIEGES_INOTIFY,
# SHH_PIEGES_SYSTEMCTL, SHH_PIEGES_INTEGRITE, SHH_PIEGES_SURV (commandes de remplacement) ; SHH_INTEGRITE_ETAT,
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
surv_=${SHH_PIEGES_SURV:-$here/installer-surveillance.sh}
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

# Pièges possibles : « dossier|nom|genre de contenu ». Le dossier doit exister (un sous-dossier du
# nom est créé en 0700).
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
numero() { grep -nxF -- "$1" "$liste" 2>/dev/null | sed -n 1p | cut -d: -f1; }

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
# masquer : chaque chemin d'un piège (en pose, ancien ou de la liste) devient son numéro, et le
# dossier en fin de ligne « dossier d'un piège ».
anciens=() nouveaux=() tmp="" ecrits=() crees=() fini=0
poser_fin() {
	local p
	rm -f -- "$etat_alerte/pieges-pose" 2>/dev/null || true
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
# attendu_ecrire : ce que la pose peut changer, dans la forme masquée de integrite.sh refaire ;
# anciens pièges et dossiers en clair.
attendu_ecrire() {
	local i p d q
	for i in "${!nouveaux[@]}"; do
		for q in ajouté changé changé-droits; do printf '%s : piège n°%s\n' "$q" "$((i + 1))"; done
	done
	for q in ajouté changé changé-droits; do
		printf '%s : %s\n' "$q" "dossier d'un piège" "$q" "liste des pièges" "$q" /etc/audit/rules.d/shhdrop.rules
	done
	printf 'changé : %s\n' "${liste%/*}" /etc/audit/rules.d
	for p in "${anciens[@]}" "${nouveaux[@]}"; do
		p=${p#"$racine"} d=${p%/*}
		for q in retiré changé changé-droits; do printf '%s : %s\n' "$q" "$p" "$q" "$d"; done
		printf 'changé : %s\n' "${d%/*}" "${d%/*/*}"
	done
}
poser() {
	local c d n g p base reel depot_reel voulu i code=0 sortie
	[ -n "$racine" ] || [ "$(id -u)" = 0 ] || die "à lancer en root"
		# Contrôle AVANT tout changement : différence ou contrôle impossible, rien n'est posé.
	code=0
	sortie=$("$integrite_" verifier --sans-courriel </dev/null 2>&1) || code=$?
	if [ "$code" != 0 ] || ! grep -q '^intégrité : rien de changé' <<<"$sortie"; then
		printf '%s\n' "$sortie" | masquer
		if [ "$code" = 0 ] && grep -q '^En cause' <<<"$sortie"; then
			dire "des fichiers ont changé AVANT la pose : rien n'est posé (la nouvelle base les accepterait). Trie-les d'abord : sudo $depot/deploy/urgence.sh integrite"
		else
			dire "contrôle d'intégrité impossible (code $code ; un autre contrôle en cours ?) : rien n'est posé. Relance dans quelques minutes, ou sudo $depot/deploy/urgence.sh integrite"
		fi
		exit 1
	fi
	code=0
	depot_reel=$(cd "$depot" && pwd -P)
	if [ -f "$liste" ]; then
		while IFS= read -r p || [ -n "$p" ]; do
			if connu "$p"; then anciens+=("$p"); fi
		done <"$liste"
	fi
		# 3 à 5 pièges au hasard, jamais sur un fichier existant (sauf un ancien piège, retiré avant).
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
		# Pose en cours : alerte.sh ne conclut rien (15 min au plus) ; poser_fin retire le drapeau même
		# en cas d'erreur.
	trap poser_fin EXIT
	{ mkdir -p "$etat_alerte" && chmod 0700 "$etat_alerte"; } 2>/dev/null || true
	date +%s >"$etat_alerte/pieges-pose" 2>/dev/null || true
		# Surveillance arrêtée d'abord (retirer les anciens pièges alerterait).
	if [ "${#anciens[@]}" -gt 0 ]; then
		"$systemctl_" stop "$service" >/dev/null 2>&1 || true
		for p in "${anciens[@]}"; do rm -f -- "$p"; done
		dire "${#anciens[@]} ancien(s) piège(s) retiré(s)"
	fi
	tmp=$(mktemp -d)
		# Pose interrompue : poser_fin retire les pièges déjà écrits et leurs dossiers (aucun piège hors
		# de la liste).
	for i in "${!nouveaux[@]}"; do
		p=${nouveaux[$i]%|*} g=${nouveaux[$i]##*|}
		nouveaux[i]=$p
				# Les erreurs du système citent le chemin : remplacées par un message sans chemin.
		if [ ! -d "${p%/*}" ]; then
			mkdir -m 0700 -- "${p%/*}" 2>/dev/null || die "piège n°$((i + 1)) : dossier impossible à créer, rien n'est posé"
			crees+=("${p%/*}")
		fi
				# set -C (O_EXCL) : jamais un fichier existant écrasé.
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
		# Ouverture déjà signalée : ajoutée à piege.ancien (sans chemin), puis drapeau effacé.
	if [ -f "$etat_alerte/piege" ]; then
				# 0600 dès la création.
		(
			umask 077
			cat -- "$etat_alerte/piege" >>"$etat_alerte/piege.ancien"
		)
		chmod 0600 "$etat_alerte/piege.ancien"
		rm -f -- "$etat_alerte/piege"
	fi
	if [ -f "$etat_alerte/piege-ouvertures" ]; then
		(
			umask 077
			cat -- "$etat_alerte/piege-ouvertures" >>"$etat_alerte/piege-ouvertures.ancien"
		)
		chmod 0600 "$etat_alerte/piege-ouvertures.ancien"
		rm -f -- "$etat_alerte/piege-ouvertures"
	fi
	dire "${#nouveaux[@]} piège(s) posé(s) : piège n°1 à n°${#nouveaux[@]} (liste : $liste, 0600)."
		# Surveillance relancée AVANT la nouvelle base : jamais de pièges sans surveillance.
	if "$systemctl_" enable "$service" >/dev/null 2>&1 && "$systemctl_" restart "$service" >/dev/null 2>&1; then
		dire "surveillance relancée ($service)."
	else
		dire "surveillance NON relancée : systemctl restart $service"
		code=1
	fi
		# Règles d'audit des pièges écrites avant la base, sinon le contrôle de la nuit les signalerait.
	local c2=0
	"$surv_" </dev/null >"$tmp/surv.out" 2>&1 || c2=$?
	masquer <"$tmp/surv.out" | tail -n 20
	if [ "$c2" = 0 ]; then
		dire "Enregistrement par auditd (quelle commande a ouvert un piège) : règles écrites par installer-surveillance.sh ; elles servent après le prochain redémarrage et le déverrouillage du volume (règles d'audit verrouillées jusque-là ; l'alerte des pièges, elle, marche déjà)."
	else
		dire "règles d'audit des pièges NON écrites (installer-surveillance.sh, code $c2) : relance sudo $depot/deploy/installer-surveillance.sh, puis un redémarrage et le déverrouillage du volume (l'alerte des pièges, elle, marche déjà)."
		code=1
	fi
		# Base limitée à ce que la pose change : toute autre différence fait tout refuser.
	attendu_ecrire >"$tmp/attendu"
	local c3=0
	sortie=$("$integrite_" refaire --attendu "$tmp/attendu" "pièges posés" </dev/null 2>&1) || c3=$?
	printf '%s\n' "$sortie" | masquer
	if [ "$c3" != 0 ]; then
		dire "base d'intégrité NON refaite (code $c3) : le contrôle de la nuit signalera les pièges. Trie d'abord : sudo $depot/deploy/urgence.sh integrite"
		code=1
	fi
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
		# stat seulement : rien n'est ouvert. Rang = numéro de ligne, ligne vide comprise.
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
	if [ -f "$etat_alerte/piege-ouvertures" ]; then
		read -r n m _ <"$etat_alerte/piege-ouvertures" || true
		[[ ${n:-} =~ ^[0-9]+$ ]] || n="?"
		[[ ${m:-} =~ ^[0-9?,]+$ ]] || m="?"
		dire "ouvertures depuis la pose : $n (piège(s) n°$m)"
		ko=1
	fi
	[ "$ko" = 0 ]
}

# --- surveiller -----------------------------------------------------------------------------------
# integrite_en_cours : drapeau d'integrite.sh ET son verrou tenu (flock -n en échec : code 75).
integrite_en_cours() {
	local c=0
	[ -f "$integ_etat/integrite-en-cours" ] && [ -f "$integ_etat/verrou" ] || return 1
		# Drapeau de plus de 30 min (contrôle bloqué, ou posé pour faire taire) : plus ignoré.
	[ -n "$(find "$integ_etat/integrite-en-cours" -maxdepth 0 -mmin -30 2>/dev/null)" ] || return 1
	flock -n -E 75 "$integ_etat/verrou" true 2>/dev/null || c=$?
	[ "$c" = 75 ]
}
# ecrire_etat <nom> <ligne> : fichier d'état des alertes en 0600, remplacé d'un coup.
ecrire_etat() {
	mkdir -p "$etat_alerte" && chmod 0700 "$etat_alerte" &&
		printf '%s\n' "$2" >"$etat_alerte/$1.neuf" && chmod 0600 "$etat_alerte/$1.neuf" &&
		mv -f -- "$etat_alerte/$1.neuf" "$etat_alerte/$1"
}
alerter() { # <n°>
	local k=$1 t prec_t="" heure texte code=0 envoi nb=0 nums="" der="" prem=""
	t=$(date +%s)
		# Comptées avant tout envoi. La première ouverture est gardée (4e champ, début de la fenêtre de
		# l'enquête) ; à 3 champs, la dernière sert de première.
	if [ -f "$etat_alerte/piege-ouvertures" ]; then read -r nb nums der prem _ <"$etat_alerte/piege-ouvertures" || true; fi
	[[ $nb =~ ^[0-9]{1,9}$ ]] || nb=0
	[[ $nums =~ ^[0-9?]{1,4}(,[0-9?]{1,4}){0,49}$ ]] || nums=""
	[[ $prem =~ ^[0-9]{1,12}$ ]] || prem=$der
	if ! [[ $prem =~ ^[0-9]{1,12}$ ]] || [ "$nb" = 0 ] || [ "$prem" -gt "$t" ]; then prem=$t; fi
	nb=$((nb + 1))
	case ",$nums," in *",$k,"*) ;; *) nums=${nums:+$nums,}$k ;; esac
	ecrire_etat piege-ouvertures "$nb $nums $t $prem" || dire "piège n°$k : ouverture non notée (disque plein ?)"
		# Un e-mail par 10 min au plus (quota) ; l'heure du drapeau est celle du dernier essai, périmée
		# si à plus de 5 min dans le futur.
	if [ -f "$etat_alerte/piege" ]; then read -r _ _ prec_t <"$etat_alerte/piege" || true; fi
	if [[ $prec_t =~ ^[0-9]+$ ]] && [ "$prec_t" -le $((t + 300)) ] && [ $((t - prec_t)) -lt 600 ]; then
		dire "piège n°$k : ouverture notée ($nb en tout depuis la pose ; un e-mail au plus par 10 min, le suivant dira tout)"
		return 0
	fi
	heure=$(date -u -d "@$t" '+%Y-%m-%d %H:%M UTC')
	dire "piège n°$k ouvert à $heure : e-mail URGENT"
	texte="Raison : Le piège n°$k a été ouvert à $heure.
Un faux fichier posé pour attraper un intrus vient d'être ouvert, modifié, déplacé ou effacé (le programme en cause n'est pas connu). Si ce n'est pas toi (un grep -r, par exemple), traite la machine comme compromise : ne redémarre pas, n'efface rien.
En tout depuis la pose des pièges : $nb ouverture(s), piège(s) n°$nums.

À faire :
  \$ sudo $depot/deploy/urgence.sh integrite"
	courriel_envoyer URGENT piege "$texte" "Shhgone URGENT : un piège a été ouvert" || code=$?
	case $code in 0 | 2) envoi=$t ;; *) envoi=0 ;; esac
	ecrire_etat piege "$envoi $k $t"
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
