#!/usr/bin/env bash
# Envoi d'un e-mail à l'exploitant (README §4, « Surveillance »), partagé par alerte.sh,
# pieges.sh, integrite.sh, ssh-connexion.sh, urgence.sh et entretien-action.sh ; etat.sh en
# reprend l'état du serveur (courriel_etat_serveur). Chargé par eux (« . courriel.sh »), après
# deploy/.env (lu par lire-env.sh) ; aucune adresse IP ni donnée d'utilisateur ne doit être dans
# le texte donné.
#
#   courriel_envoyer <niveau> <sujet court> <texte> [<objet complet>]
#
# Codes : 0 envoyé ; 1 non envoyé (constat sur la sortie d'erreur : mot de passe illisible, envoi
# SMTP raté ; à retenter) ; 2 aucun destinataire (SHH_ALERTE_A absente : rien n'est envoyé) ;
# 3 réglages incomplets (SHH_ALERTE_A sans SHH_ALERTE_SMTP_HOST, SHH_ALERTE_SMTP_USER et
# SHH_ALERTE_FROM).
#
# Modèle unique (décision du propriétaire, 8 décembre 2026 ; carte unique le 14 décembre ;
# conception docs/conception/specs/2026-12-08-alertes-urgence-design.md §5) : message MIME
# « multipart/alternative », partie texte et partie HTML tirées du même texte. HTML : en tête
# « Shhgone » et la phrase de reconnaissance (SHH_ALERTE_PHRASE, deploy/.env), puis une carte :
#   1. pastille de la gravité (jamais le titre, que l'objet donne déjà : une information n'est
#      dite qu'à un seul endroit, demande du propriétaire du 11 décembre) ;
#   2. résumé (le premier paragraphe du texte, sa première phrase en titre ; ou les points à
#      traiter d'un bilan), sauf pour une connexion SSH ;
#   3. état du serveur (courriel_etat_serveur : site, appels, volume chiffré, disque), sauf pour
#      une connexion SSH ;
#   4. ce qu'il faut faire, seulement s'il y a une action : consignes et commandes ;
#   5. détails (tout le reste) ; dans un bilan, une section par famille, ses contrôles bons
#      comptés (« 7 OK ») et jamais détaillés (demande du propriétaire du 14 décembre). La
#      partie texte garde la liste complète (secours des lecteurs sans HTML).
# Niveaux (bandeau et cadre) : Urgent #c4161c, Important #d9480f, Info #1c64d6
# (_courriel_couleurs). HTML d'e-mail : tableaux et styles en ligne, aucune image, aucun script,
# aucune police externe, aucun lien sauf celui du tableau de bord par le tunnel SSH
# (http://127.0.0.1:<port>/#<section>, texte égal à la cible) ; tout texte inséré est échappé
# (& < > " ').
# Conventions du texte donné : « Raison : <phrase> » en première ligne (résumé) ; le reste du
# premier paragraphe : résumé ; « À faire : » puis des consignes et des lignes
# «   $ <commande> » (rectangle 4, jusqu'à la ligne vide) ; « ✅ », « ⚠️ », « ❌ » en début de
# ligne (un point et son verdict) ; « - … » (liste ; « - URGENT · … », « - À prévoir · … ») ;
# ligne en retrait (note, ou détail du point qui précède s'il commence par « - ») ;
# « Nom : valeur » (tableau des détails). Bilan (niveau « Bilan ») : « À traiter en premier »
# (points ❌ puis ⚠️, chacun suivi de «      $ <commande> ») va au résumé, ses commandes (sans
# doublon) au rectangle 4 ; « N. Titre » : section des détails, points triés (à traiter, à
# voir, bons) ; « N à traiter, voir en haut » : résumé de la section.
# Les deux parties sont en UTF-8, « 8bit », lignes en CRLF ; l'objet est encodé (RFC 2047) s'il
# n'est pas en ASCII ; la frontière MIME est tirée au hasard et absente du contenu.
#
# Réglages (deploy/.env) : SHH_ALERTE_A, SHH_ALERTE_SMTP_HOST (TLS implicite sur 465),
# SHH_ALERTE_SMTP_USER, SHH_ALERTE_FROM ; mot de passe dans /etc/shhdrop/alerte_smtp_mdp (root
# 0600, jamais une variable ; SHH_ALERTE_MDP_FICHIER pour les essais).
# Essais seulement (refusées dans .env par lire-env.sh) : SHH_COURRIEL_ENVOI, commande qui reçoit
# le message complet sur son entrée au lieu de curl ; SHH_COURRIEL_ETAT_SERVEUR, commande qui
# donne l'état du serveur au lieu de le lire (jamais transmises par ssh-connexion.sh, qui vide
# son environnement) ; courriel_lisible (plus bas) rend le message lisible aux bancs d'essai.
#
# Envoi raté (code 1, A15) : noté dans <état des alertes>/envoi-echec (SHH_ALERTE_ETAT, défaut
# /var/lib/shhdrop-alerte), « <premier échec> <dernier échec> <sujet> » (secondes Unix ; le
# premier est gardé tant que ça dure), seulement si ce dossier existe déjà (jamais créé ici) ;
# effacé au premier envoi réussi. Le bilan du lundi, etat.sh et deploy.sh le disent
# (courriel_etat). Une écriture impossible (disque plein) ne change pas le code rendu.

courriel_envoyer() {
	local code=0
	_courriel_envoyer_brut "$@" || code=$?
	local d=${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte} premier="" t
	if [ -d "$d" ]; then
		t=$(date +%s)
		case $code in
		0) if [ -e "$d/envoi-echec" ]; then rm -f -- "$d/envoi-echec" 2>/dev/null || true; fi ;;
		1)
			read -r premier _ <"$d/envoi-echec" 2>/dev/null || true
			[[ $premier =~ ^[0-9]{1,12}$ ]] && [ "$premier" -le $((t + 300)) ] || premier=$t
			{ printf '%s %s %s\n' "$premier" "$t" "${2//[^A-Za-z0-9_.-]/}" >"$d/envoi-echec.neuf" &&
				mv -f -- "$d/envoi-echec.neuf" "$d/envoi-echec"; } 2>/dev/null || rm -f -- "$d/envoi-echec.neuf" 2>/dev/null || true
			;;
		esac
	fi
	return "$code"
}

# courriel_etat <dossier d'état des alertes> <dossier du dépôt> : rien si les e-mails partent ;
# sinon une ligne « ❌ … » et la commande d'essai en retrait (envoi-echec). Code 1 si en échec.
courriel_etat() {
	local premier="" dernier="" cle=""
	[ -f "$1/envoi-echec" ] || return 0
	read -r premier dernier cle <"$1/envoi-echec" 2>/dev/null || true
	[[ $premier =~ ^[0-9]{1,12}$ ]] || premier=""
	[[ $dernier =~ ^[0-9]{1,12}$ ]] || dernier=""
	printf '❌ E-mails d'"'"'alerte : envoi en échec depuis %s%s : AUCUNE alerte ne part (mot de passe SMTP, quota ou réseau ?)\n' \
		"$(if [ -n "$premier" ]; then date -u -d "@$premier" '+%Y-%m-%d %H:%M UTC'; else echo "une date inconnue"; fi)" \
		"$(if [ -n "$dernier" ]; then date -u -d "@$dernier" '+ (dernier essai le %Y-%m-%d %H:%M UTC)'; fi)"
	printf '     $ sudo %s/deploy/alerte.sh --essai\n' "$2"
	return 1
}

_courriel_envoyer_brut() {
	local niveau=$1 cle=$2 texte=$3 objet=${4:-} de mdp
	[ -n "${SHH_ALERTE_A:-}" ] || return 2
	if [ -z "${SHH_ALERTE_SMTP_HOST:-}" ] || [ -z "${SHH_ALERTE_SMTP_USER:-}" ] || [ -z "${SHH_ALERTE_FROM:-}" ]; then
		return 3
	fi
	[ -n "$objet" ] || objet="Shhgone $niveau : $cle"
	# Objet sur une seule ligne (aucun en-tête ajouté par un texte venu d'ailleurs).
	objet=${objet//[$'\r\n']/ }
	# État du serveur (rectangle 2) : lu une fois, avant de composer le message ; aucun pour une
	# connexion SSH (sans rapport avec la santé du site).
	_COURRIEL_ETAT_SRV=""
	[ "$niveau" = Connexion ] || _COURRIEL_ETAT_SRV=$(courriel_etat_serveur)
	_courriel_message() {
		_courriel_construire "$niveau" "$objet" "$texte"
	}
	if [ -n "${SHH_COURRIEL_ENVOI:-}" ]; then
		if _courriel_message | bash -c "$SHH_COURRIEL_ENVOI"; then return 0; fi
		printf 'alerte : envoi de « %s » impossible (SMTP), nouvel essai au prochain passage\n' "$cle" >&2
		return 1
	fi
	# Mot de passe d'envoi des alertes : celui de /etc/shhdrop (disque système, lisible juste
	# après un redémarrage, quand le volume chiffré est encore verrouillé). Illisible : constat
	# sur la sortie, nouvel essai plus tard.
	mdp=${SHH_ALERTE_MDP_FICHIER:-/etc/shhdrop/alerte_smtp_mdp}
	if [ ! -r "$mdp" ]; then
		printf 'alerte : aucun mot de passe SMTP lisible (/etc/shhdrop/alerte_smtp_mdp absent) : « %s » non envoyée\n' "$cle" >&2
		return 1
	fi
	de=$(printf '%s' "$SHH_ALERTE_FROM" | sed -n 's/.*<\(.*\)>.*/\1/p')
	[ -n "$de" ] || de=$SHH_ALERTE_FROM
	# Mot de passe lu par curl depuis un fichier de configuration (jamais sur la ligne de commande).
	if _courriel_message | curl -sS --fail --max-time 60 --ssl-reqd --url "smtps://$SHH_ALERTE_SMTP_HOST:465" \
		--mail-from "$de" --mail-rcpt "$SHH_ALERTE_A" --upload-file - \
		-K <(printf 'user = "%s:%s"\n' "$SHH_ALERTE_SMTP_USER" "$(cat "$mdp")") >/dev/null; then
		return 0
	fi
	printf 'alerte : envoi de « %s » impossible (SMTP), nouvel essai au prochain passage\n' "$cle" >&2
	return 1
}

# _courriel_construire <niveau> <objet> <texte> : message complet (en-têtes, deux parties), CRLF.
_courriel_construire() {
	local niveau=$1 objet=$2 texte=$3 html f n de a
	texte=${texte//$'\r'/}
	html=$(_courriel_html "$niveau" "$objet" "$texte")
	texte=$(_courriel_texte "$niveau" "$objet" "$texte")
	# Frontière : 24 octets du hasard du système, vérifiée absente des deux parties.
	for n in 1 2 3 4 5; do
		f="=_shhgone_$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"
		[ ${#f} -eq 58 ] || return 1
		case $texte$html in *"$f"*) f="" ;; *) break ;; esac
	done
	[ -n "$f" ] || return 1
	de=${SHH_ALERTE_FROM//[$'\r\n']/}
	a=${SHH_ALERTE_A//[$'\r\n']/}
	{
		printf 'From: %s\nTo: %s\nSubject: %s\nDate: %s\nMIME-Version: 1.0\n' \
			"$de" "$a" "$(_courriel_objet "$objet")" "$(LC_ALL=C date -u -R)"
		printf 'Content-Type: multipart/alternative; boundary="%s"\n\n' "$f"
		printf -- '--%s\nContent-Type: text/plain; charset=utf-8\nContent-Transfer-Encoding: 8bit\n\n%s\n\n' "$f" "$texte"
		printf -- '--%s\nContent-Type: text/html; charset=utf-8\nContent-Transfer-Encoding: 8bit\n\n%s\n\n' "$f" "$html"
		printf -- '--%s--\n' "$f"
	} | fold -s -b -w 990 | sed 's/$/\r/'
}

# _courriel_objet <objet> : tel quel s'il est en ASCII imprimable, sinon en mots encodés RFC 2047
# (UTF-8, base64), coupés entre deux caractères, jamais au milieu d'un caractère.
_courriel_objet() {
	local LC_ALL=C s=$1 o h mot="" n=0 b
	if ! [[ $s =~ [^\ -~] ]]; then
		printf '%s' "$s"
		return
	fi
	o=""
	for h in $(printf '%s' "$s" | od -An -v -tx1); do
		# Coupure avant un octet de début de caractère (pas 80 à bf), mot de 36 octets au plus.
		if [ "$n" -ge 33 ] && [[ $h != [89ab]? ]]; then
			b=$(printf '%b' "$mot" | base64 -w0)
			o+="${o:+$'\n' }=?UTF-8?B?$b?="
			mot="" n=0
		fi
		mot+="\\x$h"
		n=$((n + 1))
	done
	if [ -n "$mot" ]; then
		b=$(printf '%b' "$mot" | base64 -w0)
		o+="${o:+$'\n' }=?UTF-8?B?$b?="
	fi
	printf '%s' "$o"
}

# courriel_lisible : (bancs d'essai) message sur l'entrée, rendu lisible sur la sortie : sans CR,
# objet décodé (RFC 2047) sur une ligne. Le reste tel quel.
courriel_lisible() {
	local l objet="" dans=0 mot
	while IFS= read -r l || [ -n "$l" ]; do
		l=${l%$'\r'}
		if [ "$dans" = 1 ] && [[ $l == " "* ]]; then
			objet+=${l# }
			continue
		fi
		if [ "$dans" = 1 ]; then
			_courriel_decoder "$objet"
			dans=0
		fi
		if [[ $l == "Subject: "* ]]; then
			objet=${l#Subject: } dans=1
			continue
		fi
		printf '%s\n' "$l"
	done
	[ "$dans" = 0 ] || _courriel_decoder "$objet"
	return 0
}
_courriel_decoder() {
	local s=$1 o=""
	if [[ $s != "=?UTF-8?B?"* ]]; then
		printf 'Subject: %s\n' "$s"
		return
	fi
	while [[ $s =~ ^=\?UTF-8\?B\?([A-Za-z0-9+/=]*)\?=(.*)$ ]]; do
		o+=$(printf '%s' "${BASH_REMATCH[1]}" | base64 -d)
		s=${BASH_REMATCH[2]}
	done
	printf 'Subject: %s\n' "$o"
}

# --- État du serveur (rectangle 2) ---------------------------------------------------------------

# courriel_etat_serveur : une ligne par élément, « <ok|av|ko|info> <texte> » : site, appels,
# volume chiffré, disque des données. Lecture seule et courte (docker et df limités à 10 s) ;
# rien n'est écrit. Aussi affiché en tête par etat.sh. SHH_COURRIEL_ETAT_SERVEUR (essais
# seulement, refusée dans .env) : commande qui donne ces lignes.
courriel_etat_serveur() {
	if [ -n "${SHH_COURRIEL_ETAT_SERVEUR:-}" ]; then
		bash -c "$SHH_COURRIEL_ETAT_SERVEUR" 2>/dev/null || true
		return 0
	fi
	local root=${SHH_DATA_ROOT:-/srv/shhdrop} etat=${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}
	local monte=0 ps="" lu=0 site="" turn="" pct=""
	if mountpoint -q -- "$root" 2>/dev/null; then monte=1; fi
	if command -v docker >/dev/null 2>&1 && ps=$(timeout 10 docker ps --format '{{.Label "com.docker.compose.service"}} {{.Status}}' 2>/dev/null); then
		lu=1
		site=$(awk '$1 == "shhdrop" {print; exit}' <<<"$ps")
		turn=$(awk '$1 == "relais-turn" {print; exit}' <<<"$ps")
	fi
	# Site.
	if [ -f "$etat/couper-volontaire" ]; then
		printf 'ko Site coupé volontairement\n'
	elif [ "$monte" = 0 ]; then
		printf 'ko Site hors ligne\n'
	elif [ "$lu" = 0 ]; then
		printf 'av Site : état illisible\n'
	else
		case $site in
		*"(healthy)"*)
			if awk '$1 == "caddy" && $2 == "Up" {f = 1} END {exit !f}' <<<"$ps"; then
				printf 'ok Site en ligne\n'
			else
				printf 'ko Site hors ligne (Caddy arrêté)\n'
			fi
			;;
		*"(health: starting)"*) printf 'av Site en démarrage\n' ;;
		"") printf 'ko Site hors ligne (serveur arrêté)\n' ;;
		*) printf 'ko Site hors ligne (serveur en mauvaise santé)\n' ;;
		esac
	fi
	# Appels (relais TURN).
	if [ "${SHH_APPELS:-1}" = 0 ]; then
		printf 'info Appels désactivés\n'
	elif [ "$lu" = 1 ]; then
		case $turn in
		"relais-turn Up"*) printf 'ok Appels OK\n' ;;
		*) printf 'ko Appels coupés\n' ;;
		esac
	fi
	# Volume chiffré, disque des données (système si le volume est fermé).
	if [ "$monte" = 1 ]; then printf 'ok Volume chiffré ouvert\n'; else printf 'ko Volume chiffré fermé\n'; fi
	pct=$(timeout 10 df --output=pcent -- "$([ "$monte" = 1 ] && printf '%s' "$root" || printf /)" 2>/dev/null | tail -n 1 | tr -dc '0-9') || pct=""
	if [[ $pct =~ ^[0-9]{1,3}$ ]]; then
		if [ "$pct" -ge 90 ]; then printf 'ko Disque %s %%\n' "$pct"; elif [ "$pct" -ge 75 ]; then printf 'av Disque %s %%\n' "$pct"; else printf 'ok Disque %s %%\n' "$pct"; fi
	fi
	return 0
}

# courriel_etat_ligne [<lignes de courriel_etat_serveur>] : l'état sur une ligne,
# « ✓ Site en ligne · ✗ Appels coupés · … » (partie texte des e-mails, etat.sh).
courriel_etat_ligne() {
	local k l o="" e
	if [ $# -gt 0 ]; then e=$1; else e=$(courriel_etat_serveur); fi
	while read -r k l; do
		[ -n "$l" ] || continue
		_courriel_symbole "$k"
		o+="${o:+ · }$_ss $l"
	done <<<"$e"
	printf '%s' "${o:-non lu}"
}

# --- Modèle (cinq rectangles) ----------------------------------------------------------------------

# _courriel_verdict <ligne> : état de la ligne « ✅ … », « ⚠️ … », « ❌ … » dans _cv, texte dans _cx.
_courriel_verdict() {
	case $1 in "✅ "*) _cv=ok ;; "⚠️ "*) _cv=av ;; *) _cv=ko ;; esac
	_cx=${1#* }
}
# _courriel_cmd <commande> : ajoutée à _CM, sans doublon.
_courriel_cmd() {
	local c
	for c in "${_CM[@]}"; do [ "$c" != "$1" ] || return 0; done
	_CM+=("$1")
}
_courriel_rogner() { _cx=${1#"${1%%[![:space:]]*}"}; } # espaces de tête retirés, dans _cx

# _courriel_analyser <niveau> <objet> <texte> : le modèle, dans des variables :
#   _G (urgent|signal|prevoir|rappel|retabli|info), _GN (mot de la gravité), _TI (titre) ;
#   résumé : _RT (P paragraphe, R point), _RE (état), _RV (texte), _RD (détails d'un point) ;
#   rectangle 4 : _FI (consignes), _CM (commandes, sans doublon) ;
#   détails : _DT (S section, R point, L liste, K nom : valeur, N note, P paragraphe), _DE, _DV,
#   _DD (détails d'un point, un par ligne ; d'une section : « N à …, voir en haut »).
_courriel_analyser() {
	local niveau=$1 objet=$2 texte=$3 l bloc=0 faire=0 haut=0 bilan=0 sec=-1 dz="" di=-1 info=0 ldef n_ko=0 n_av=0 t
	_RT=() _RE=() _RV=() _RD=() _FI=() _CM=() _DS=() _DT=() _DE=() _DV=() _DD=()
	[ "$niveau" != Bilan ] || bilan=1
	case $niveau in URGENT) ldef=ko ;; "À prévoir" | Rappel | Signalement | Bilan) ldef=av ;; *) ldef=info info=1 ;; esac
	if [ "$bilan" = 0 ] && [ -n "${SHH_DOMAIN:-}" ]; then
		_DS+=("$sec") _DT+=(K) _DE+=("") _DV+=("Serveur : ${SHH_DOMAIN//[$'\r\n']/ }") _DD+=("")
	fi
	while IFS= read -r l || [ -n "$l" ]; do
		if [ -z "${l//[[:space:]]/}" ]; then
			bloc=$((bloc + 1)) faire=0 haut=0 sec=-1 dz="" di=-1
			continue
		fi
		if [ "$faire" = 1 ]; then
			if [[ $l =~ ^[[:space:]]+\$\ (.+)$ ]]; then _courriel_cmd "${BASH_REMATCH[1]}"; else _courriel_rogner "$l" && _FI+=("$_cx"); fi
			continue
		fi
		if [ "$l" = "À faire :" ]; then
			faire=1
			continue
		fi
		if [ "$bilan" = 1 ] && [ "$l" = "À traiter en premier" ]; then
			haut=1
			continue
		fi
		# Commande sous un point (bilan) : rectangle 4.
		if [ -n "$dz" ] && [[ $l =~ ^[[:space:]]+\$\ (.+)$ ]]; then
			_courriel_cmd "${BASH_REMATCH[1]}"
			continue
		fi
		case $l in
		"✅ "* | "⚠️ "* | "❌ "*)
			_courriel_verdict "$l"
			case $_cv in ko) n_ko=$((n_ko + 1)) ;; av) n_av=$((n_av + 1)) ;; esac
			if [ "$haut" = 1 ] || { [ "$bloc" = 0 ] && [ "$bilan" = 0 ]; }; then
				_RT+=(R) _RE+=("$_cv") _RV+=("$_cx") _RD+=("")
				dz=R di=$((${#_RT[@]} - 1))
			else
				_DS+=("$sec") _DT+=(R) _DE+=("$_cv") _DV+=("$_cx") _DD+=("")
				dz=D di=$((${#_DT[@]} - 1))
			fi
			continue
			;;
		esac
		# Détail d'un point (ligne en retrait commençant par « - ») ; renvoi d'une section.
		if [[ $l =~ ^[[:space:]]+-\ (.*)$ ]] && [ -n "$dz" ]; then
			if [ "$dz" = R ]; then _RD[di]+="${_RD[di]:+$'\n'}${BASH_REMATCH[1]}"; else _DD[di]+="${_DD[di]:+$'\n'}${BASH_REMATCH[1]}"; fi
			continue
		fi
		if [ "$sec" -ge 0 ] && [[ $l =~ ^[[:space:]]+([0-9]+\ à\ (traiter|voir),\ voir\ en\ haut)$ ]]; then
			_DD[sec]=${BASH_REMATCH[1]}
			continue
		fi
		if [[ $l =~ ^[[:space:]]+-\ (.*)$ ]]; then
			_DS+=("$sec") _DT+=(N) _DE+=("-") _DV+=("${BASH_REMATCH[1]}") _DD+=("")
			continue
		fi
		_courriel_rogner "$l"
		if [ "$haut" = 1 ]; then
			_RT+=(P) _RE+=("") _RV+=("$_cx") _RD+=("")
			continue
		fi
		if [ "$bilan" = 1 ] && [[ $l =~ ^[0-9]{1,2}\.\ (.{1,80})$ ]]; then
			_DS+=("$sec") _DT+=(S) _DE+=("") _DV+=("${BASH_REMATCH[1]}") _DD+=("")
			sec=$((${#_DT[@]} - 1)) dz="" di=-1
			continue
		fi
		if [ "$bloc" = 0 ] && [ "$bilan" = 0 ]; then
			if [ "${#_RT[@]}" = 0 ] && [[ $l =~ ^Raison\ :\ (.+)$ ]]; then
				_RT+=(P) _RE+=("") _RV+=("${BASH_REMATCH[1]}") _RD+=("")
			elif [ "$info" = 1 ] && { [ "${#_RT[@]}" -gt 0 ] || [ "$niveau" = Connexion ]; } && [[ $l =~ ^[^:]{1,40}\ :\ .+$ ]]; then
				_DS+=("$sec") _DT+=(K) _DE+=("") _DV+=("$l") _DD+=("")
			else
				_RT+=(P) _RE+=("") _RV+=("$_cx") _RD+=("")
			fi
			continue
		fi
		if [ "$bilan" = 1 ] && [ "$bloc" = 0 ]; then
			# Introduction du bilan, sans la légende des verdicts.
			t=${_cx/ ✅ bon, ⚠️ à voir, ❌ à traiter./}
			_DS+=("$sec") _DT+=(P) _DE+=("") _DV+=("${t% ✅ bon, ⚠️ à voir, ❌ à traiter.}") _DD+=("")
			continue
		fi
		if [[ $l =~ ^-\ (.*)$ ]]; then
			t=${BASH_REMATCH[1]} _cv=$ldef
			case $t in
			"URGENT · "*) _cv=ko t=${t#URGENT · } ;;
			"À prévoir · "*) _cv=av t=${t#À prévoir · } ;;
			"Rappel · "*) _cv=av t=${t#Rappel · } ;;
			esac
			_DS+=("$sec") _DT+=(L) _DE+=("$_cv") _DV+=("$t") _DD+=("")
			dz=D di=$((${#_DT[@]} - 1))
		elif [ "$l" != "$_cx" ]; then
			_DS+=("$sec") _DT+=(N) _DE+=("") _DV+=("$_cx") _DD+=("")
		elif [ "$bilan" = 0 ] && [[ $l =~ ^[^:]{1,40}\ :\ .+$ ]]; then
			_DS+=("$sec") _DT+=(K) _DE+=("") _DV+=("$l") _DD+=("")
		else
			_DS+=("$sec") _DT+=(P) _DE+=("") _DV+=("$l") _DD+=("")
		fi
	done <<<"$texte"
	# Bilan sans « À traiter en premier » : le résumé dit le compte.
	if [ "$bilan" = 1 ] && [ "${#_RT[@]}" = 0 ]; then
		if [ $((n_ko + n_av)) = 0 ]; then t="Rien à signaler : tous les points vérifiés sont bons."; else t="$n_ko à traiter, $n_av à voir : voir les détails."; fi
		_RT+=(P) _RE+=("") _RV+=("$t") _RD+=("")
	fi

	# Gravité : niveau donné, ou verdicts (bilan, action du tableau de bord).
	case $niveau in
	URGENT) _G=urgent _GN=URGENT ;;
	Signalement) _G=signal _GN=Signalement ;;
	"À prévoir") _G=prevoir _GN="À prévoir" ;;
	Rappel) _G=rappel _GN=Rappel ;;
	Rétabli) _G=retabli _GN=Rétabli ;;
	Bilan)
		_GN="Bilan du lundi"
		if [ "$n_ko" -gt 0 ]; then _G=urgent; elif [ "$n_av" -gt 0 ]; then _G=prevoir; else _G=retabli; fi
		;;
	Action)
		# Le nom dit ce que c'est (une action demandée) ; la couleur, son résultat.
		_GN=Action
		if [ "$n_ko" -gt 0 ]; then _G=signal; elif [ "$n_av" -gt 0 ]; then _G=prevoir; else _G=info; fi
		;;
	Connexion) _G=info _GN="Connexion SSH" ;;
	Traces) _G=urgent _GN=Traces ;;
	*) _G=info _GN=Information ;;
	esac
	# Titre : l'objet, sans « Shhgone » ni le niveau.
	t=${objet#Shhgone}
	t=${t# }
	case $niveau in
	Bilan) t=${t#Bilan du lundi : } ;;
	URGENT | Signalement | "À prévoir" | Rappel | Action) t=${t#"$niveau : "} t=${t#"$niveau "} ;;
	esac
	t=${t#": "}
	# Majuscule initiale, accents compris (en UTF-8, quelle que soit la langue de l'appelant).
	_TI=$(printf '%s' "$t" | LC_ALL=C.UTF-8 sed '1s/^./\U&/' 2>/dev/null) || _TI=$t
	[ -n "$_TI" ] || _TI=$t
}

# Niveau vu d'un coup d'œil (demande du propriétaire du 14 décembre) : trois seulement, dans
# _NV, avec sa couleur _gc (cadre de la carte, bandeau, trait des consignes) et _gt (texte sur
# ce fond) : Urgent (rouge), Important (orange : signalement, à prévoir, rappel), Info (bleu :
# information, rétabli, bilan sans problème, connexion SSH).
_courriel_couleurs() {
	_gt='#ffffff'
	case $1 in
	urgent) _NV=Urgent _gc='#c4161c' ;;
	signal | prevoir | rappel) _NV=Important _gc='#d9480f' ;;
	*) _NV=Info _gc='#1c64d6' ;;
	esac
}
# Symbole d'un état : _ss (symbole), _sc (couleur), _sm (mot, pour les lecteurs d'écran).
_courriel_symbole() {
	case $1 in
	ok) _ss='✓' _sc='#1f8a4c' _sm='Bon' ;;
	ko) _ss='✗' _sc='#c4161c' _sm='Problème' ;;
	av) _ss='!' _sc='#9a6a00' _sm='À voir' ;;
	*) _ss='i' _sc='#4a5866' _sm='Information' ;;
	esac
}
# Symbole d'un point dans la partie texte.
_courriel_emoji() {
	case $1 in ok) _se='✅' ;; ko) _se='❌' ;; av) _se='⚠️' ;; *) _se='-' ;; esac
}

# --- Partie texte ----------------------------------------------------------------------------------

# _courriel_texte <niveau> <objet> <texte> : la partie texte, mêmes cinq blocs que le HTML.
_courriel_texte() {
	local j k e l n ns=0
	_courriel_analyser "$@"
	printf '%s\n' "$_GN"
	if [ -n "${SHH_ALERTE_PHRASE:-}" ]; then
		printf 'Phrase : %s\n' "${SHH_ALERTE_PHRASE//[$'\r\n']/ }"
	fi
	[ "$1" = Connexion ] || printf '\nÉtat du serveur : %s\n' "$(courriel_etat_ligne "${_COURRIEL_ETAT_SRV:-}")"
	n=${#_RT[@]}
	if [ "$n" -gt 0 ]; then
		printf '\nRésumé\n'
		for ((j = 0; j < n; j++)); do
			if [ "${_RT[j]}" = R ]; then
				_courriel_emoji "${_RE[j]}"
				printf '%s %s\n' "$_se" "${_RV[j]}"
				[ -z "${_RD[j]}" ] || while IFS= read -r l; do printf '     - %s\n' "$l"; done <<<"${_RD[j]}"
			else
				printf '%s\n' "${_RV[j]}"
			fi
		done
	fi
	if [ "${#_FI[@]}" -gt 0 ] || [ "${#_CM[@]}" -gt 0 ]; then
		printf '\nCe que tu dois faire\n'
		for l in "${_FI[@]}"; do printf -- '- %s\n' "$l"; done
		for l in "${_CM[@]}"; do printf '  $ %s\n' "$l"; done
	fi
	n=${#_DT[@]}
	if [ "$n" -gt 0 ]; then
		printf '\nDétails\n'
		for ((j = 0; j < n; j++)); do
			case ${_DT[j]} in
			S)
				# Section : « N. Titre », points triés (à traiter, à voir, bons), puis son renvoi.
				ns=$((ns + 1))
				printf '\n%s. %s\n' "$ns" "${_DV[j]}"
				for e in ko av ok; do
					for ((k = j + 1; k < n; k++)); do
						[ "${_DT[k]}" != S ] || break
						if [ "${_DS[k]}" = "$j" ] && [ "${_DT[k]}" = R ] && [ "${_DE[k]}" = "$e" ]; then
							_courriel_emoji "$e"
							printf '%s %s\n' "$_se" "${_DV[k]}"
							[ -z "${_DD[k]}" ] || while IFS= read -r l; do printf '     - %s\n' "$l"; done <<<"${_DD[k]}"
						fi
					done
				done
				[ -z "${_DD[j]}" ] || printf '   %s\n' "${_DD[j]}"
				;;
			R) [ "${_DS[j]}" -ge 0 ] || {
				_courriel_emoji "${_DE[j]}"
				printf '%s %s\n' "$_se" "${_DV[j]}"
				[ -z "${_DD[j]}" ] || while IFS= read -r l; do printf '     - %s\n' "$l"; done <<<"${_DD[j]}"
			} ;;
			L)
				printf -- '- %s\n' "${_DV[j]}"
				[ -z "${_DD[j]}" ] || while IFS= read -r l; do printf '     - %s\n' "$l"; done <<<"${_DD[j]}"
				;;
			N) if [ "${_DE[j]}" = - ]; then printf '     - %s\n' "${_DV[j]}"; else printf '   %s\n' "${_DV[j]}"; fi ;;
			*) printf '%s\n' "${_DV[j]}" ;;
			esac
		done
	fi
}

# _courriel_section <indice de la section> : son résumé dans _sr (« 2 à traiter · 1 à voir »,
# « Tout est OK », renvoi « N à …, voir en haut ») et son état dans _se2.
_courriel_section() {
	local j=$1 k s_ko=0 s_av=0 r_ok=0
	for ((k = j + 1; k < ${#_DT[@]}; k++)); do
		[ "${_DT[k]}" != S ] || break
		[ "${_DS[k]}" = "$j" ] || continue
		case ${_DE[k]} in ko) s_ko=$((s_ko + 1)) ;; av) s_av=$((s_av + 1)) ;; ok) r_ok=$((r_ok + 1)) ;; esac
	done
	_sr=${_DD[j]} _se2=ok
	if [ -n "$_sr" ]; then
		_se2=av
		case $_sr in *" à traiter,"*) _se2=ko ;; esac
	fi
	if [ "$s_ko" -gt 0 ]; then _sr+="${_sr:+ · }$s_ko à traiter" _se2=ko; fi
	if [ "$s_av" -gt 0 ]; then
		_sr+="${_sr:+ · }$s_av à voir"
		[ "$_se2" = ko ] || _se2=av
	fi
	if [ -z "$_sr" ] && [ "$r_ok" -gt 0 ]; then _sr="Tout est OK"; fi
}

# --- Partie HTML ---------------------------------------------------------------------------------

# _courriel_e <texte> : texte échappé pour le HTML, dans la variable _ce (sans sous-shell).
_courriel_e() {
	_ce=$1
	_ce=${_ce//"&"/"&amp;"}
	_ce=${_ce//"<"/"&lt;"}
	_ce=${_ce//">"/"&gt;"}
	_ce=${_ce//'"'/"&quot;"}
	_ce=${_ce//"'"/"&#39;"}
}

_COURRIEL_POLICE="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
_COURRIEL_MONO="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"

# Carte unique (demande du propriétaire du 14 décembre : sobre, comme le site) : en tête
# « Shhgone » et la phrase de reconnaissance ; puis une carte blanche : pastille de la gravité,
# résumé (sa première phrase en titre), état du serveur, ce qu'il faut faire (trait de la couleur
# de la gravité), détails ; dans un bilan, une section par famille, ses contrôles bons comptés
# (« 7 OK ») sans être détaillés, ses problèmes déjà en haut.
_COURRIEL_TEXTE='#111418'
_COURRIEL_DOUX='#6b7480'
_COURRIEL_FILET='#eceef0'

# _courriel_bloc <classe> [<style>] : ouvre un bloc de la carte.
_courriel_bloc() { printf '<div class="%s" style="%s">' "$1" "${2:-}"; }

# _courriel_point <état> <texte> [<détails, un par ligne>] : une ligne avec son symbole.
_courriel_point() {
	local l
	_courriel_symbole "$1"
	_courriel_e "$2"
	printf '<table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0"><tr><td width="20" valign="top" role="img" aria-label="%s" style="width:20px;font-weight:700;color:%s;padding:3px 0;">%s</td><td class="texte" valign="top" style="padding:3px 0;color:%s;">%s' "$_sm" "$_sc" "$_ss" "$_COURRIEL_TEXTE" "$_ce"
	if [ -n "${3:-}" ]; then
		while IFS= read -r l; do
			_courriel_e "$l"
			printf '<div class="doux" style="font-size:13px;line-height:19px;color:%s;">· %s</div>' "$_COURRIEL_DOUX" "$_ce"
		done <<<"$3"
	fi
	printf '</td></tr></table>\n'
}

# _courriel_famille <indice de la section> : l'état d'une famille du bilan, dans _sr et _se2 :
# « 1 à voir · 6 OK », « 7 OK » ; jamais le détail des contrôles bons.
_courriel_famille() {
	local j=$1 k r_ok=0
	_courriel_section "$j"
	for ((k = j + 1; k < ${#_DT[@]}; k++)); do
		[ "${_DT[k]}" != S ] || break
		if [ "${_DS[k]}" = "$j" ] && [ "${_DT[k]}" = R ] && [ "${_DE[k]}" = ok ]; then r_ok=$((r_ok + 1)); fi
	done
	[ "$_sr" != "Tout est OK" ] || _sr=""
	# Les problèmes sont juste au-dessus : « voir en haut » ne dirait rien de plus.
	_sr=${_sr//, voir en haut/}
	if [ "$r_ok" -gt 0 ]; then _sr+="${_sr:+ · }$r_ok OK"; fi
}

# _courriel_html <niveau> <objet> <texte> : la page HTML.
_courriel_html() {
	local j k e l n t v premier=1 tab=0 fam=0
	_courriel_analyser "$@"
	_courriel_couleurs "$_G"
	_courriel_e "$2"
	cat <<FIN
<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>$_ce</title>
<style>
:root { color-scheme: light dark; supported-color-schemes: light dark; }
body { margin: 0; padding: 0; -webkit-text-size-adjust: 100%; }
@media (prefers-color-scheme: dark) {
.fond { background: #0f1316 !important; }
.carte { background: #161c20 !important; border-color: #2a3238 !important; }
.famille { background: #1c2328 !important; }
.texte, .carte, .marque { color: #e8ecef !important; }
.doux, .phrase { color: #9aa6b0 !important; }
.filet { border-color: #2a3238 !important; }
}
[data-ogsc] .texte, [data-ogsc] .marque { color: #e8ecef !important; }
[data-ogsc] .doux { color: #9aa6b0 !important; }
[data-ogsb] .fond { background: #0f1316 !important; }
[data-ogsb] .carte { background: #161c20 !important; }
</style>
</head>
<body class="fond" style="margin:0;padding:0;background:#f3f4f6;">
FIN
	printf '<table role="presentation" class="fond" width="100%%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f4f6;"><tr><td align="center" style="padding:20px 10px;">\n'
	printf '<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->\n'
	printf '<table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;font-family:%s;">\n' "$_COURRIEL_POLICE"

	# En tête : la marque, et la phrase de reconnaissance à droite (vue d'abord : elle prouve que
	# l'e-mail vient du serveur ; demande du propriétaire du 11 décembre).
	printf '<tr><td style="padding:0 4px 12px 4px;"><table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0"><tr><td class="marque" style="font-size:14px;line-height:20px;font-weight:700;color:%s;"><span style="color:#2fbf8f;">&#9679;</span> Shhgone</td>' "$_COURRIEL_TEXTE"
	if [ -n "${SHH_ALERTE_PHRASE:-}" ]; then
		_courriel_e "${SHH_ALERTE_PHRASE//[$'\r\n']/ }"
		printf '<td class="phrase" align="right" title="Phrase de reconnaissance" style="font-size:13px;line-height:20px;font-style:italic;color:%s;word-break:break-all;">%s</td>' "$_COURRIEL_DOUX" "$_ce"
	fi
	printf '</tr></table></td></tr>\n'

	# La carte.
	printf '<tr><td class="carte" style="background:#ffffff;border:2px solid %s;border-radius:16px;padding:0;font-size:14px;line-height:21px;color:%s;overflow-wrap:anywhere;word-break:break-word;">\n' "$_gc" "$_COURRIEL_TEXTE"

	# Bandeau : le niveau (Urgent, Important, Info), et à droite le type s'il dit autre chose.
	# Pas de titre : l'objet le donne.
	_courriel_e "$_NV"
	printf '<table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0"><tr><td class="gravite" style="background:%s;border-radius:13px 13px 0 0;padding:10px 22px;font-size:15px;line-height:22px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;color:%s;">%s' "$_gc" "$_gt" "$_ce"
	t=$(printf '%s' "$_GN" | tr '[:upper:]' '[:lower:]')
	case $t in urgent | information | info) ;; *)
		_courriel_e "$_GN"
		printf '<span class="type" style="float:right;font-size:13px;font-weight:600;letter-spacing:0;text-transform:none;opacity:0.9;">%s</span>' "$_ce"
		;;
	esac
	printf '</td></tr></table>\n<div style="padding:16px 22px 20px;">\n'

	# Résumé : sa première phrase en titre ; les points (problèmes du bilan) avec leurs détails.
	n=${#_RT[@]}
	if [ "$n" -gt 0 ]; then
		_courriel_bloc blanc ""
		for ((j = 0; j < n; j++)); do
			if [ "${_RT[j]}" = R ]; then
				_courriel_point "${_RE[j]}" "${_RV[j]}" "${_RD[j]}"
			elif [ "$premier" = 1 ]; then
				# Titre : majuscule initiale (accents compris), sans « : » final.
				t=$(printf '%s' "${_RV[j]% :}" | LC_ALL=C.UTF-8 sed '1s/^./\U&/' 2>/dev/null) || t=""
				_courriel_e "${t:-${_RV[j]}}"
				printf '<div class="texte" style="font-size:19px;line-height:26px;font-weight:600;color:%s;padding-bottom:6px;">%s</div>\n' "$_COURRIEL_TEXTE" "$_ce"
			else
				_courriel_e "${_RV[j]}"
				printf '<div class="texte" style="padding:2px 0;font-size:15px;line-height:22px;color:%s;">%s</div>\n' "$_COURRIEL_TEXTE" "$_ce"
			fi
			premier=0
		done
		printf '</div>\n'
	fi

	# État du serveur (aucun pour une connexion SSH) : une ligne de points de couleur.
	if [ "$1" != Connexion ]; then
		_courriel_bloc "gris etat" "padding-top:12px;"
		n=0
		while read -r k l; do
			[ -n "$l" ] || continue
			_courriel_symbole "$k"
			# Sur une ligne (demande du propriétaire du 14 décembre) : un élément bon ne dit que
			# son nom, le point vert dit le reste ; un problème garde tout son texte.
			if [ "$k" = ok ]; then
				case $l in "Site en ligne") l=Site ;; "Appels OK") l=Appels ;; "Volume chiffré ouvert") l=Volume ;; esac
			fi
			_courriel_e "$l"
			printf '<span style="display:inline-block;white-space:nowrap;margin:0 12px 4px 0;font-size:13px;color:%s;"><span role="img" aria-label="%s">&#9679;</span> %s</span>' "$_sc" "$_sm" "$_ce"
			n=$((n + 1))
		done <<<"${_COURRIEL_ETAT_SRV:-}"
		[ "$n" -gt 0 ] || printf '<span class="doux" style="font-size:13px;color:%s;">État du serveur non lu</span>' "$_COURRIEL_DOUX"
		printf '</div>\n'
	fi

	# Ce que tu dois faire (seulement s'il y a une action) : un trait de la couleur de la gravité.
	if [ "${#_FI[@]}" -gt 0 ] || [ "${#_CM[@]}" -gt 0 ]; then
		_courriel_bloc faire "margin-top:14px;border-left:3px solid $_gc;padding:2px 0 2px 14px;"
		if [ "${#_FI[@]}" = 1 ]; then
			# Une seule consigne : sans numéro.
			_courriel_e "${_FI[0]}"
			printf '<div class="texte" style="margin:2px 0 4px;color:%s;">%s</div>\n' "$_COURRIEL_TEXTE" "$_ce"
		elif [ "${#_FI[@]}" -gt 1 ]; then
			printf '<ol style="margin:0;padding-left:20px;">'
			for l in "${_FI[@]}"; do
				_courriel_e "$l"
				printf '<li class="texte" style="margin:3px 0;color:%s;">%s</li>' "$_COURRIEL_TEXTE" "$_ce"
			done
			printf '</ol>\n'
		fi
		for l in "${_CM[@]}"; do
			_courriel_e "$l"
			printf '<div style="margin-top:8px;background:#111418;border-radius:10px;padding:10px 12px;"><code style="font-family:%s;font-size:13px;line-height:19px;color:#e8edf2;word-break:break-all;">%s</code></div>\n' "$_COURRIEL_MONO" "$_ce"
		done
		printf '</div>\n'
	fi

	# Détails.
	n=${#_DT[@]}
	if [ "$n" -gt 0 ]; then
		_courriel_bloc "gris details" "margin-top:16px;"
		for ((j = 0; j < n; j++)); do
			if [ "${_DT[j]}" = K ] && [ "$tab" = 0 ]; then
				printf '<table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0">\n'
				tab=1
			elif [ "${_DT[j]}" != K ] && [ "$tab" = 1 ]; then
				printf '</table>\n'
				tab=0
			fi
			# Fin de la famille précédente (bilan) : avant une autre famille ou une ligne hors famille.
			if [ "$fam" = 1 ] && { [ "${_DT[j]}" = S ] || [ "${_DS[j]}" -lt 0 ]; }; then
				printf '</div>\n'
				fam=0
			fi
			case ${_DT[j]} in
			K)
				[[ ${_DV[j]} =~ ^([^:]{1,40})\ :\ (.+)$ ]]
				_courriel_e "${BASH_REMATCH[1]}"
				printf '<tr><td class="doux filet" valign="top" width="36%%" style="padding:7px 12px 7px 0;border-top:1px solid %s;font-size:13px;color:%s;">%s</td>' "$_COURRIEL_FILET" "$_COURRIEL_DOUX" "$_ce"
				v=${BASH_REMATCH[2]}
				_courriel_e "$v"
				# Seul lien permis : le tableau de bord, par le tunnel SSH (127.0.0.1, jamais une
				# adresse publique), son texte égal à sa cible.
				if [[ $v =~ ^http://127\.0\.0\.1:[0-9]{1,5}/#[a-z-]{1,30}$ ]]; then
					_ce="<a href=\"$v\" style=\"color:$_gc;font-weight:600;\">$_ce</a>"
				fi
				printf '<td class="texte filet" valign="top" style="padding:7px 0;border-top:1px solid %s;font-size:13px;color:%s;word-break:break-word;">%s</td></tr>\n' "$_COURRIEL_FILET" "$_COURRIEL_TEXTE" "$_ce"
				;;
			S)
				# Une famille du bilan : son nom, et à droite son état ; ses contrôles bons comptés,
				# jamais détaillés (demande du propriétaire du 14 décembre).
				_courriel_famille "$j"
				printf '<div class="famille" style="margin-top:10px;background:#f6f7f9;border-radius:12px;padding:10px 12px;">'
				fam=1
				_courriel_e "${_DV[j]}"
				printf '<table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0"><tr><td class="texte" style="font-size:14px;font-weight:600;color:%s;">%s</td>' "$_COURRIEL_TEXTE" "$_ce"
				if [ -n "$_sr" ]; then
					_courriel_symbole "$_se2"
					_courriel_e "$_sr"
					printf '<td align="right" style="font-size:13px;font-weight:600;color:%s;white-space:nowrap;padding-left:8px;">%s</td>' "$_sc" "$_ce"
				fi
				printf '</tr></table>\n'
				# Ses problèmes restés là (d'ordinaire, le bilan les a mis en haut), à traiter
				# d'abord ; ses points bons ne sont jamais détaillés.
				for e in ko av; do
					for ((k = j + 1; k < n; k++)); do
						[ "${_DT[k]}" != S ] || break
						if [ "${_DS[k]}" = "$j" ] && [ "${_DT[k]}" = R ] && [ "${_DE[k]}" = "$e" ]; then _courriel_point "$e" "${_DV[k]}" "${_DD[k]}"; fi
					done
				done
				;;
			R) [ "${_DS[j]}" -ge 0 ] || _courriel_point "${_DE[j]}" "${_DV[j]}" "${_DD[j]}" ;;
			L) _courriel_point "${_DE[j]}" "${_DV[j]}" "${_DD[j]}" ;;
			N)
				_courriel_e "${_DV[j]}"
				printf '<div class="doux" style="padding:2px 0;font-size:13px;line-height:19px;color:%s;">%s</div>\n' "$_COURRIEL_DOUX" "$_ce"
				;;
			*)
				# Bilan : ni son introduction ni « Rien à signaler », que la pastille et le titre
				# disent déjà (une information à un seul endroit).
				if [ "$1" = Bilan ] && [[ ${_DV[j]} == "Bilan du lundi de la machine"* || ${_DV[j]} == "Rien à signaler"* ]]; then continue; fi
				_courriel_e "${_DV[j]}"
				printf '<div class="doux" style="padding:6px 0 2px;font-size:13px;line-height:19px;color:%s;">%s</div>\n' "$_COURRIEL_DOUX" "$_ce"
				;;
			esac
		done
		[ "$tab" = 0 ] || printf '</table>\n'
		[ "$fam" = 0 ] || printf '</div>\n'
		printf '</div>\n'
	fi

	printf '</div></td></tr>\n</table>\n<!--[if mso]></td></tr></table><![endif]-->\n</td></tr></table>\n</body>\n</html>'
}
