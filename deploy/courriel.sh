#!/usr/bin/env bash
# Envoi d'un e-mail à l'exploitant (README §4, « Surveillance »), partagé par alerte.sh,
# integrite.sh et ssh-connexion.sh. Chargé par eux (« . courriel.sh »), après deploy/.env (lu par
# lire-env.sh) ; aucune adresse IP ni donnée d'utilisateur ne doit être dans le texte donné.
#
#   courriel_envoyer <niveau> <sujet court> <texte> [<objet complet>]
#
# Codes : 0 envoyé ; 1 non envoyé (constat sur la sortie d'erreur : mot de passe illisible, envoi
# SMTP raté ; à retenter) ; 2 aucun destinataire (SHH_ALERTE_A absente : rien n'est envoyé) ;
# 3 réglages incomplets (SHH_ALERTE_A sans SHH_ALERTE_SMTP_HOST, SHH_ALERTE_SMTP_USER et
# SHH_ALERTE_FROM).
#
# Message MIME « multipart/alternative » (README §4, « Présentation des e-mails ») :
#   - partie texte : le texte donné, tel quel (lisible partout ; c'est elle que lisent les bancs
#     d'essai et les lecteurs en texte seul) ;
#   - partie HTML, tirée du même texte, sans rien de plus : en-tête avec un état global (tout va
#     bien, à voir, problème, information), puis une ligne par point avec une pastille de couleur
#     ET un symbole (✓ ! ✕ i), problèmes en premier. Tableaux et styles en ligne, aucune image,
#     aucun script, aucun lien, aucune police externe ; mode sombre (prefers-color-scheme).
#     Tout texte inséré est échappé (& < > " ').
# Conventions du texte, reconnues pour la partie HTML : « ✅ », « ⚠️ », « ❌ » en début de ligne
# (un point vérifié et son verdict) ; « 1. Titre » (section, si le texte a des verdicts) ;
# « - … » (élément de liste ; « - URGENT · … », « - À prévoir · … » : constat d'alerte.sh) ;
# ligne en retrait (détail, rattaché au point qui précède s'il commence par « - ») ;
# « Nom : valeur » (texte sans verdict). Tout le reste : paragraphe.
# Texte d'un e-mail de problème (hors bilan) : « Raison : <phrase> » en première ligne (encadré
# « raison », l'explication suit), puis « À faire : » suivi de lignes «   $ <commande> » (encadré
# « À faire », une <code> par commande sans le « $ », puis la ligne contre les faux e-mails).
# « À faire : » sans commande derrière reste un paragraphe (ni encadré vide ni ligne anti-faux).
# Si SHH_ALERTE_PHRASE est posée (deploy/.env), « Phrase : <phrase> » ouvre le texte et le HTML ;
# elle est reconnue par sa valeur, jamais par un texte qui commencerait par « Phrase : ».
# Bilan : un bloc « À traiter en premier » (titre seul sur sa ligne, comme une section) liste les
# points ❌ puis ⚠️, chacun suivi de lignes «      $ <commande> » (rendues sous le point) ; une
# section dont des points sont montés dit « N à traiter, voir en haut » (« N à voir, voir en haut »
# si aucun n'était ❌ ; ligne en retrait) ; une
# section sans problème affiche « Tout est OK ».
# Les deux parties sont en UTF-8, « 8bit », lignes en CRLF ; l'objet est encodé (RFC 2047) s'il
# n'est pas en ASCII ; la frontière MIME est tirée au hasard et absente du contenu.
#
# Réglages (deploy/.env) : SHH_ALERTE_A, SHH_ALERTE_SMTP_HOST (TLS implicite sur 465),
# SHH_ALERTE_SMTP_USER, SHH_ALERTE_FROM ; mot de passe dans /etc/shhdrop/alerte_smtp_mdp (root
# 0600, jamais une variable ; SHH_ALERTE_MDP_FICHIER pour les essais).
# Essais seulement : SHH_COURRIEL_ENVOI, commande qui reçoit le message complet sur son entrée
# au lieu de curl (bancs d'essai ; jamais transmise par ssh-connexion.sh, qui vide son
# environnement) ; courriel_lisible (plus bas) le rend lisible aux bancs d'essai.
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
	# Phrase de reconnaissance (deploy/.env) : en tête du texte, donc de la partie HTML aussi.
	if [ -n "${SHH_ALERTE_PHRASE:-}" ]; then
		texte="Phrase : ${SHH_ALERTE_PHRASE//[$'\r\n']/ }"$'\n\n'"$texte"
	fi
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

# Couleurs (contraste du blanc sur la pastille : 4,5 au moins), symbole et mot de chaque état.
_courriel_etat() { # <ko|av|ok|info> : variables _cc (couleur), _ct (teinte), _cs (symbole), _cm (mot)
	case $1 in
	ko) _cc='#c62828' _ct='#fdecea' _cs='✕' _cm='Problème' ;;
	av) _cc='#b45309' _ct='#fef3c7' _cs='!' _cm='À voir' ;;
	ok) _cc='#15803d' _ct='#e7f6ec' _cs='✓' _cm='Bon' ;;
	*) _cc='#1d4ed8' _ct='#e8effd' _cs='i' _cm='Information' ;;
	esac
}

_COURRIEL_POLICE="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"

# _courriel_pastille <état> <taille en px> : rond de couleur avec son symbole (le mot pour les
# lecteurs d'écran).
_courriel_pastille() {
	_courriel_etat "$1"
	local t=$2 p=$(($2 * 3 / 5))
	printf '\n<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>\n<td width="%s" height="%s" align="center" valign="middle" bgcolor="%s" role="img" aria-label="%s" title="%s" style="width:%spx;height:%spx;border-radius:%spx;background:%s;color:#ffffff;font-family:%s;font-size:%spx;font-weight:700;line-height:%spx;text-align:center;mso-line-height-rule:exactly;">%s</td></tr></table>\n' \
		"$t" "$t" "$_cc" "$_cm" "$_cm" "$t" "$t" $((t / 2)) "$_cc" "$_COURRIEL_POLICE" "$p" "$t" "$_cs"
}

# _courriel_texte_ligne <texte> : « Nom : valeur » avec le nom en gras (court), le reste échappé.
_courriel_texte_ligne() {
	local s=$1 k
	# Nom : jusqu'au premier « : » hors parenthèses.
	local re='^(([^:()]|\([^)]*\))+) : (.+)$'
	if [[ $s =~ $re ]] && [ ${#BASH_REMATCH[1]} -le 90 ]; then
		k=${BASH_REMATCH[1]}
		_courriel_e "${BASH_REMATCH[3]}"
		local v=$_ce
		_courriel_e "$k"
		printf '<strong style="font-weight:600;">%s</strong> : %s' "$_ce" "$v"
	else
		_courriel_e "$s"
		printf '%s' "$_ce"
	fi
}

# _courriel_rang <état> <texte> [<détails, un par ligne>] [<commandes, une par ligne>] : une ligne
# du tableau des points ; chaque commande dans son encadré (sans le « $ »).
_courriel_rang() {
	local etat=$1 s=$2 d=${3:-} c=${4:-} l
	printf '<tr><td class="ligne" width="34" valign="top" style="padding:11px 0 11px 0;border-top:1px solid #eceef1;">'
	_courriel_pastille "$etat" 22
	printf '</td>\n<td class="ligne texte" valign="top" style="padding:12px 0 11px 0;border-top:1px solid #eceef1;font-family:%s;font-size:15px;line-height:21px;color:#1f2328;">' "$_COURRIEL_POLICE"
	_courriel_texte_ligne "$s"
	if [ -n "$d" ]; then
		while IFS= read -r l; do
			_courriel_e "$l"
			printf '\n<div class="doux" style="font-size:13px;line-height:19px;color:#57606a;padding-top:3px;">· %s</div>' "$_ce"
		done <<<"$d"
	fi
	if [ -n "$c" ]; then
		while IFS= read -r l; do
			_courriel_e "$l"
			printf '\n<div class="cmd" style="margin-top:6px;background:#f6f8fa;border:1px solid #d0d7de;border-radius:6px;padding:6px 10px;"><code style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:19px;color:#1f2328;word-break:break-all;">%s</code></div>' "$_ce"
		done <<<"$c"
	fi
	printf '</td></tr>\n'
}

_courriel_titre_section() { # <titre> <résumé> <état du résumé>
	_courriel_e "$1"
	printf '<tr><td style="padding:22px 24px 4px 24px;"><table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0"><tr>'
	printf '<td class="texte" style="font-family:%s;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#1f2328;">%s</td>' "$_COURRIEL_POLICE" "$_ce"
	if [ -n "$2" ]; then
		_courriel_etat "$3"
		local c=$_cc
		_courriel_e "$2"
		printf '<td align="right" style="font-family:%s;font-size:13px;font-weight:600;color:%s;white-space:nowrap;">%s</td>' "$_COURRIEL_POLICE" "$c" "$_ce"
	fi
	printf '</tr></table></td></tr>\n'
}

_courriel_ouvrir_rangs() {
	printf '<tr><td style="padding:0 24px;"><table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0">\n'
}
_courriel_fermer_rangs() { printf '</table></td></tr>\n'; }

_courriel_paragraphe() { # <texte> [<classe> <taille> <couleur>]
	_courriel_e "$1"
	printf '<tr><td class="%s" style="padding:10px 24px 2px 24px;font-family:%s;font-size:%spx;line-height:1.5;color:%s;">%s</td></tr>\n' \
		"${2:-texte}" "$_COURRIEL_POLICE" "${3:-15}" "${4:-#1f2328}" "$_ce"
}

# _courriel_html <niveau> <objet> <texte> : la page HTML.
_courriel_html() {
	local niveau=$1 objet=$2 texte=$3
	local -a T=() V=() E=() D=() BL=() CM=()
	local l i=0 j bloc=0 sec=-1 bilan=0 dernier=-1 etat_liste etat titre n_ko=0 n_av=0 k e
	local phrase="" afaire=0 a_raison=0 p
	# Phrase de reconnaissance en tête (posée par courriel_envoyer) : petit encadré, hors du texte
	# analysé ci-dessous. Reconnue par sa valeur (SHH_ALERTE_PHRASE), jamais par un texte qui
	# commencerait par « Phrase : ».
	if [ -n "${SHH_ALERTE_PHRASE:-}" ]; then
		p=${SHH_ALERTE_PHRASE//[$'\r\n']/ }
		if [[ $texte == "Phrase : $p"$'\n'* ]]; then
			phrase=$p
			texte=${texte#*$'\n'}
			texte=${texte#$'\n'}
		fi
	fi
	case $texte in *$'\n✅ '* | *$'\n⚠️ '* | *$'\n❌ '* | '✅ '* | '⚠️ '* | '❌ '*) bilan=1 ;; esac
	case $niveau in
	URGENT) etat_liste=ko ;;
	"À prévoir" | Rappel | Signalement) etat_liste=av ;;
	*) etat_liste=info ;;
	esac
	# 1. Une entrée par ligne : T type (S section, R point, D détail d'un point, N note, L liste,
	#    K nom : valeur, P paragraphe), V texte, E état, BL bloc (une ligne vide ferme une
	#    section, un paragraphe).
	while IFS= read -r l || [ -n "$l" ]; do
		if [ -z "${l//[[:space:]]/}" ]; then
			bloc=$((bloc + 1)) sec=-1 dernier=-1 afaire=0
			continue
		fi
		T[i]=P V[i]=$l E[i]="" D[i]="" BL[i]=$bloc
		if [ "$bilan" = 0 ] && [ "$i" = 0 ] && [[ $l =~ ^Raison\ :\ (.+)$ ]]; then
			T[i]=A V[i]=${BASH_REMATCH[1]} a_raison=1
		elif [ "$bilan" = 0 ] && [ "$l" = "À faire :" ]; then
			T[i]=F afaire=1
		elif [ "$bilan" = 0 ] && [ "$afaire" = 1 ] && [[ $l =~ ^\ \ \$\ (.+)$ ]]; then
			T[i]=C V[i]=${BASH_REMATCH[1]}
		elif [ "$bilan" = 1 ] && [[ $l == "✅ "* || $l == "⚠️ "* || $l == "❌ "* ]]; then
			T[i]=R V[i]=${l#* }
			case $l in "✅ "*) E[i]=ok ;; "⚠️ "*) E[i]=av ;; *) E[i]=ko ;; esac
			dernier=$i
		elif [ "$bilan" = 1 ] && [ "$dernier" -ge 0 ] && [[ $l =~ ^\ +\$\ (.+)$ ]]; then
			# Commande d'un point du bilan (« À traiter en premier ») : rendue sous le point.
			CM[dernier]+="${CM[dernier]:+$'\n'}${BASH_REMATCH[1]}"
			T[i]=X
		elif [ "$bilan" = 1 ] && [[ $l =~ ^[0-9]{1,2}\.\ (.{1,80})$ || $l == "À traiter en premier" ]]; then
			T[i]=S V[i]=${BASH_REMATCH[1]:-$l}
			sec=$i dernier=-1
		elif [[ $l =~ ^\ +-\ (.*)$ ]]; then
			if [ "$dernier" -ge 0 ]; then
				D[dernier]+="${D[dernier]:+$'\n'}${BASH_REMATCH[1]}"
				T[i]=X
			else
				T[i]=N V[i]=${BASH_REMATCH[1]}
			fi
		elif [[ $l =~ ^\ +(.*)$ ]]; then
			T[i]=N V[i]=${BASH_REMATCH[1]}
		elif [[ $l =~ ^-\ (.*)$ ]]; then
			T[i]=L V[i]=${BASH_REMATCH[1]} E[i]=$etat_liste
			case ${V[i]} in
			"URGENT · "*) E[i]=ko V[i]=${V[i]#URGENT · } ;;
			"À prévoir · "*) E[i]=av V[i]=${V[i]#À prévoir · } ;;
			"Rappel · "*) E[i]=av V[i]=${V[i]#Rappel · } ;;
			esac
		elif [ "$bilan" = 0 ] && [ "$bloc" -gt 0 ] && [[ $l =~ ^[^:]{1,40}\ :\ .+$ ]]; then
			T[i]=K
		elif [ "$bilan" = 0 ] && [ "$bloc" = 0 ] && [ "$i" -gt 0 ] && [ "$etat_liste" = info ] && [[ $l =~ ^[^:]{1,40}\ :\ .+$ ]]; then
			T[i]=K
		fi
		[ "$sec" -ge 0 ] && [ "${T[i]}" != S ] && BL[i]="s$sec"
		if [ "${T[i]}" != F ] && [ "$i" -gt 0 ] && [ "${T[i - 1]}" = F ] && [ "${T[i]}" != C ]; then T[i - 1]=P; fi
		case ${E[i]} in ko) n_ko=$((n_ko + 1)) ;; av) n_av=$((n_av + 1)) ;; esac
		i=$((i + 1))
	done <<<"$texte"
	# « À faire : » en dernière ligne, sans rien derrière : un paragraphe.
	if [ "$i" -gt 0 ] && [ "${T[i - 1]}" = F ]; then T[i - 1]=P; fi

	# 2. État global : verdicts du texte (bilan) ou niveau de l'e-mail.
	if [ "$bilan" = 1 ]; then
		if [ "$n_ko" -gt 0 ]; then etat=ko titre="À traiter"
		elif [ "$n_av" -gt 0 ]; then etat=av titre="À voir"
		else etat=ok titre="Tout est OK"
		fi
	else
		case $niveau in
		URGENT) etat=ko titre="Problème urgent" ;;
		"À prévoir") etat=av titre="À prévoir" ;;
		Rappel) etat=av titre="Rappel" ;;
		Signalement) etat=av titre="Signalement à traiter" ;;
		Connexion) etat=info titre="Connexion au serveur" ;;
		*) etat=info titre="Pour information" ;;
		esac
	fi
	# Sous-titre : l'objet, sans « Shhgone » ni le niveau déjà dit par le titre.
	local sous_titre=${objet#Shhgone }
	case $niveau in
	URGENT | "À prévoir" | Rappel)
		sous_titre=${sous_titre#"$niveau : "}
		sous_titre=${sous_titre#"$niveau "}
		sous_titre=${sous_titre^}
		;;
	esac
	_courriel_etat "$etat"
	local cg=$_cc

	# 3. Page.
	_courriel_e "$objet"
	cat <<EOF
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
.fond { background: #0f1115 !important; }
.carte { background: #1a1d23 !important; border-color: #2c313a !important; }
.texte { color: #e6e8eb !important; }
.doux { color: #a2aab5 !important; }
.ligne { border-color: #2c313a !important; }
.encadre-ko { background: #3b1e1e !important; }
.encadre-av { background: #3a2a12 !important; }
.encadre-info { background: #1b2740 !important; }
.phrase { background: #1f232b !important; }
.raison { background: #1f232b !important; }
.afaire { background: #1f232b !important; border-color: #3a4049 !important; }
.afaire code { color: #e6e8eb !important; }
.cmd { background: #1f232b !important; border-color: #3a4049 !important; }
.cmd code { color: #e6e8eb !important; }
}
[data-ogsc] .texte { color: #e6e8eb !important; }
[data-ogsc] .doux { color: #a2aab5 !important; }
[data-ogsb] .fond { background: #0f1115 !important; }
[data-ogsb] .carte { background: #1a1d23 !important; }
</style>
</head>
<body class="fond" style="margin:0;padding:0;background:#f2f3f5;">
EOF
	printf '<table role="presentation" class="fond" width="100%%" cellpadding="0" cellspacing="0" border="0" style="background:#f2f3f5;"><tr><td align="center" style="padding:20px 10px;">\n'
	printf '<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->\n'
	printf '<table role="presentation" class="carte" width="100%%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid #e3e6ea;border-radius:14px;">\n'
	# En-tête : service, puis état global (couleur, symbole et mot).
	if [ -n "$phrase" ]; then
		_courriel_e "$phrase"
		printf '<tr><td style="padding:14px 24px 0 24px;"><table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0"><tr><td class="phrase texte" bgcolor="#f2f3f5" style="background:#f2f3f5;border-radius:8px;padding:6px 12px;font-family:%s;font-size:13px;line-height:19px;color:#1f2328;">Phrase : %s</td></tr></table></td></tr>\n' "$_COURRIEL_POLICE" "$_ce"
	fi
	printf '<tr><td class="doux" style="padding:18px 24px 0 24px;font-family:%s;font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#57606a;">Shhgone · surveillance du serveur</td></tr>\n' "$_COURRIEL_POLICE"
	printf '<tr><td style="padding:12px 24px 6px 24px;"><table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0" bgcolor="%s" style="background:%s;border-radius:12px;"><tr>' "$cg" "$cg"
	printf '<td width="56" valign="middle" style="padding:16px 0 16px 16px;">'
	# Pastille de l'en-tête : blanche, symbole de la couleur de l'état.
	_courriel_etat "$etat"
	printf '\n<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>\n<td width="40" height="40" align="center" valign="middle" bgcolor="#ffffff" role="img" aria-label="%s" style="width:40px;height:40px;border-radius:20px;background:#ffffff;color:%s;font-family:%s;font-size:22px;font-weight:700;line-height:40px;text-align:center;mso-line-height-rule:exactly;">%s</td></tr></table>' "$_cm" "$_cc" "$_COURRIEL_POLICE" "$_cs"
	printf '</td><td valign="middle" style="padding:14px 16px 14px 14px;font-family:%s;color:#ffffff;">' "$_COURRIEL_POLICE"
	_courriel_e "$titre"
	printf '<div style="font-size:22px;line-height:28px;font-weight:700;color:#ffffff;">%s</div>' "$_ce"
	_courriel_e "$sous_titre"
	printf '<div style="font-size:14px;line-height:20px;color:#ffffff;">%s</div>' "$_ce"
	printf '</td></tr></table></td></tr>\n'

	local n=$i b ouvert=0 vu_premier=0 s_ko s_av r_ok resume passe a_liste a_cmd renvoi
	if [ "$bilan" = 1 ]; then
		# Bilan : chaque information une seule fois (D42-72). L'en-tête ne donne que l'état
		# global et les nombres (sous-titre tiré de l'objet) ; puis les listes hors section, puis
		# chaque section, ses points triés (à traiter, à voir, bons), puis les autres paragraphes.
		for ((j = 0; j < n; j++)); do
			if [ "${T[j]}" != P ] || [ "${BL[j]}" != 0 ]; then continue; fi
			l=${V[j]/ ✅ bon, ⚠️ à voir, ❌ à traiter./}
			_courriel_paragraphe "$l" doux 14 '#57606a'
		done
		for passe in 1 2; do
			b=""
			for ((j = 0; j < n; j++)); do
				[ "${BL[j]}" != 0 ] || continue
				[ "${BL[j]}" != "$b" ] || continue
				b=${BL[j]}
				if [ "${T[j]}" = S ]; then
					b="s$j"
					[ "$passe" = 2 ] || continue
					# Section : titre, résumé, points triés, notes.
					s_ko=0 s_av=0 r_ok=0 a_cmd=0 renvoi=""
					for ((k = j + 1; k < n; k++)); do
						[ "${BL[k]}" = "s$j" ] || break
						case ${E[k]} in ko) s_ko=$((s_ko + 1)) ;; av) s_av=$((s_av + 1)) ;; ok) r_ok=$((r_ok + 1)) ;; esac
						[ -z "${CM[k]:-}" ] || a_cmd=1
						# Points déplacés dans « À traiter en premier » : « N à traiter, voir en haut ».
						if [ "${T[k]}" = N ] && [[ ${V[k]} =~ ^[0-9]+\ à\ (traiter|voir),\ voir\ en\ haut$ ]]; then renvoi=${V[k]}; fi
					done
					resume="" e=ok
					if [ -n "$renvoi" ]; then
						# « N à traiter » : la section a perdu un point rouge ; « N à voir » : orange seulement.
						resume=$renvoi e=av
						case $renvoi in *" à traiter,"*) e=ko ;; esac
					fi
					if [ "$s_ko" -gt 0 ]; then resume+="${resume:+ · }$s_ko à traiter" e=ko; fi
					if [ "$s_av" -gt 0 ]; then resume+="${resume:+ · }$s_av à voir"; [ "$e" = ko ] || e=av; fi
					if [ -z "$resume" ] && [ "$r_ok" -gt 0 ]; then resume="Tout est OK"; fi
					_courriel_titre_section "${V[j]}" "$resume" "$e"
					_courriel_ouvrir_rangs
					for e in ko av ok; do
						for ((k = j + 1; k < n; k++)); do
							[ "${BL[k]}" = "s$j" ] || break
							if [ "${T[k]}" = R ] && [ "${E[k]}" = "$e" ]; then _courriel_rang "$e" "${V[k]}" "${D[k]}" "${CM[k]:-}"; fi
						done
					done
					_courriel_fermer_rangs
					if [ "$a_cmd" = 1 ]; then
						_courriel_paragraphe "Une vraie alerte porte ta phrase et ne demande que urgence.sh ou alerte.sh --essai. Sinon, ne colle rien." doux 13 '#57606a'
					fi
					for ((k = j + 1; k < n; k++)); do
						[ "${BL[k]}" = "s$j" ] || break
						if [ "${T[k]}" = N ] && [ "${V[k]}" != "$renvoi" ]; then _courriel_paragraphe "${V[k]}" doux 14 '#57606a'; fi
					done
					continue
				fi
				a_liste=0
				for ((k = j; k < n; k++)); do
					[ "${BL[k]}" = "$b" ] || break
					[ "${T[k]}" != L ] || a_liste=1
				done
				if [ "$passe" = 1 ] && [ "$a_liste" = 1 ]; then
					# Liste hors section (constats en cours) : son paragraphe en titre, puis ses
					# éléments triés.
					for ((k = j; k < n; k++)); do
						[ "${BL[k]}" = "$b" ] || break
						if [ "${T[k]}" != L ]; then
							l=${V[k]% :}
							_courriel_titre_section "${l%:}" "" ok
						fi
					done
					_courriel_ouvrir_rangs
					for e in ko av info ok; do
						for ((k = j; k < n; k++)); do
							[ "${BL[k]}" = "$b" ] || break
							if [ "${T[k]}" = L ] && [ "${E[k]}" = "$e" ]; then _courriel_rang "$e" "${V[k]}"; fi
						done
					done
					_courriel_fermer_rangs
				elif [ "$passe" = 2 ] && [ "$a_liste" = 0 ]; then
					for ((k = j; k < n; k++)); do
						[ "${BL[k]}" = "$b" ] || break
						_courriel_paragraphe "${V[k]}" doux 14 '#57606a'
					done
				fi
			done
		done
	else
		# Alerte : premier paragraphe dans un encadré de la couleur de l'état (sauf information),
		# puis dans l'ordre du texte : listes en points, « Nom : valeur » en tableau, paragraphes.
		ouvert=""
		for ((j = 0; j < n; j++)); do
			if [ "${T[j]}" = A ]; then
				# Raison : encadré sous le bandeau, de la couleur de l'état.
				_courriel_etat "$etat"
				_courriel_e "${V[j]}"
				printf '<tr><td style="padding:12px 24px 4px 24px;"><table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0"><tr><td class="raison" bgcolor="%s" style="background:%s;border-left:4px solid %s;border-radius:8px;padding:12px 14px;font-family:%s;font-size:15px;line-height:22px;color:#1f2328;"><strong style="font-weight:600;">Raison :</strong> %s</td></tr></table></td></tr>\n' \
					"$_ct" "$_ct" "$_cc" "$_COURRIEL_POLICE" "$_ce"
				continue
			fi
			if [ "${T[j]}" = F ]; then
				[ -z "$ouvert" ] || [ "$ouvert" = P ] || _courriel_fermer_rangs
				ouvert=""
				printf '<tr><td style="padding:10px 24px 4px 24px;"><table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0"><tr><td class="afaire" bgcolor="#f6f8fa" style="background:#f6f8fa;border:1px solid #d0d7de;border-radius:8px;padding:10px 14px;font-family:%s;font-size:14px;line-height:20px;color:#1f2328;"><div class="doux" style="font-size:13px;font-weight:600;color:#57606a;padding-bottom:4px;">À faire :</div>' "$_COURRIEL_POLICE"
				for ((k = j + 1; k < n; k++)); do
					[ "${T[k]}" = C ] || break
					_courriel_e "${V[k]}"
					printf '\n<div style="padding:2px 0;"><code style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:19px;color:#1f2328;word-break:break-all;">%s</code></div>' "$_ce"
				done
				printf '</td></tr></table></td></tr>\n'
				_courriel_paragraphe "Une vraie alerte porte ta phrase et ne demande que urgence.sh ou alerte.sh --essai. Sinon, ne colle rien." doux 13 '#57606a'
				j=$((k - 1))
				continue
			fi
			if [ "${BL[j]}" = 0 ] && [ "$etat" != info ] && [ "$a_raison" = 0 ]; then
				if [ "$vu_premier" = 0 ]; then
					_courriel_etat "$etat"
					printf '<tr><td style="padding:12px 24px 4px 24px;"><table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0"><tr><td class="encadre-%s texte" bgcolor="%s" style="background:%s;border-left:4px solid %s;border-radius:8px;padding:12px 14px;font-family:%s;font-size:15px;line-height:22px;color:#1f2328;">' \
						"$etat" "$_ct" "$_ct" "$_cc" "$_COURRIEL_POLICE"
					vu_premier=1
				else
					printf '<br>\n'
				fi
				l=${V[j]}
				_courriel_e "${l^}"
				printf '%s' "$_ce"
				if [ $((j + 1)) -ge "$n" ] || [ "${BL[j + 1]}" != 0 ]; then printf '</td></tr></table></td></tr>\n'; fi
				continue
			fi
			case ${T[j]} in L) k=L ;; K) k=K ;; *) k=P ;; esac
			if [ "$ouvert" != "$k" ] || { [ $j -gt 0 ] && [ "${BL[j]}" != "${BL[j - 1]}" ]; }; then
				[ -z "$ouvert" ] || [ "$ouvert" = P ] || _courriel_fermer_rangs
				ouvert=""
				case $k in
				L)
					_courriel_ouvrir_rangs
					ouvert=L
					;;
				K)
					printf '<tr><td style="padding:8px 24px 0 24px;"><table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0">\n'
					ouvert=K
					;;
				esac
			fi
			case $k in
			L) _courriel_rang "${E[j]}" "${V[j]}" ;;
			K)
				[[ ${V[j]} =~ ^([^:]{1,40})\ :\ (.+)$ ]]
				_courriel_e "${BASH_REMATCH[1]}"
				printf '<tr><td class="doux ligne" valign="top" width="34%%" style="padding:9px 12px 9px 0;border-top:1px solid #eceef1;font-family:%s;font-size:14px;line-height:20px;color:#57606a;">%s</td>' "$_COURRIEL_POLICE" "$_ce"
				_courriel_e "${BASH_REMATCH[2]}"
				printf '<td class="texte ligne" valign="top" style="padding:9px 0;border-top:1px solid #eceef1;font-family:%s;font-size:14px;line-height:20px;color:#1f2328;word-break:break-word;">%s</td></tr>\n' "$_COURRIEL_POLICE" "$_ce"
				;;
			*)
				if [ "${T[j]}" = N ]; then
					_courriel_paragraphe "${V[j]}" doux 14 '#57606a'
				else
					_courriel_paragraphe "${V[j]}"
				fi
				;;
			esac
		done
		[ -z "$ouvert" ] || [ "$ouvert" = P ] || _courriel_fermer_rangs
	fi

	# Sans pied (retiré le 8 décembre 2026, décision du propriétaire : lignes inutiles).
	printf '</table>\n<!--[if mso]></td></tr></table><![endif]-->\n</td></tr></table>\n</body>\n</html>'
}
