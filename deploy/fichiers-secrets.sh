#!/usr/bin/env bash
# shellcheck disable=SC2034 # s_* : lues par les scripts qui chargent ce fichier
# Secrets en fichiers (README §12.2, §14, §15) : ceux que la machine tire (tirer_secret, par
# commun.sh) et ceux que seul le propriétaire possède (secret.sh). Règles :
#   - valeur jamais affichée ni passée en argument d'une commande externe (ps la montrerait) ;
#   - écriture atomique (fichier temporaire du même dossier, droits exacts, puis renommage) ;
#   - jamais d'écrasement sans --remplacer, même si deux commandes écrivent à la fois.
# $secrets (dossier sur le volume chiffré) est posé par commun.sh.

# Secrets hors volume chiffré, lisibles après un redémarrage (jeton de préproduction, SMTP).
readonly SECRETS_ETC=/etc/shhdrop

# Secrets du propriétaire, puis ceux que la machine tire ; ordre de « secret.sh --liste » et etat.sh.
readonly SECRETS_SAISIS="alerte_smtp_mdp alerte_github_jeton shh_play_cle"
readonly SECRETS_TIRES="shh_comptes_cle shh_turn_secret preprod-jeton"

# fiche_secret <nom> : pose s_fichier, s_proprio (uid:gid), s_mode (sans le 0 de tête, comme
# stat %a), s_quoi (description, jamais la valeur). Rend 1 pour un nom inconnu.
fiche_secret() {
	s_proprio=65532:65532 s_mode=400 s_fichier=${secrets:-?}/$1
	case $1 in
	alerte_smtp_mdp) s_quoi="alertes : mot de passe SMTP" s_proprio=0:0 s_mode=600 s_fichier=$SECRETS_ETC/$1 ;;
	alerte_github_jeton) s_quoi="bilan du lundi : jeton GitHub en lecture seule (github_pat_…, README §4)" s_proprio=0:0 s_mode=600 s_fichier=$SECRETS_ETC/$1 ;;
	shh_play_cle) s_quoi="attestation de l'app : clé de déchiffrement de la Play Console (README §12)" ;;
	shh_comptes_cle) s_quoi="compte : clé du serveur (tirée par deploy.sh)" ;;
	shh_turn_secret) s_quoi="appels : secret du relais TURN (tiré par deploy.sh)" s_mode=440 ;;
	preprod-jeton) s_quoi="préproduction : jeton d'accès (tiré par preprod.sh)" s_proprio=0:0 s_mode=600 s_fichier=$SECRETS_ETC/$1 ;;
	*) return 1 ;;
	esac
}

# etat_secret <fichier> <uid:gid> <mode> : « présent », « absent » ou « mal réglé (…) », sans lire le
# contenu ; mêmes critères que preflight.
etat_secret() {
	local f=$1 u=${2%%:*} m=$3
	if [ -L "$f" ]; then
		echo "mal réglé (lien symbolique)"
	elif [ ! -e "$f" ]; then
		echo absent
	elif [ ! -f "$f" ]; then
		echo "mal réglé (pas un fichier ordinaire)"
	elif [ "$(stat -c '%u %a' -- "$f")" != "$u $m" ]; then
		echo "mal réglé (attendu : compte $u, droits 0$m)"
	elif [ ! -s "$f" ]; then
		echo "mal réglé (vide)"
	else
		echo présent
	fi
}

# dossier_sur <dossier> : dossier réel (pas un lien), à soi (root sur le serveur), ni groupe ni
# autres en écriture. Un secret ne s'écrit jamais ailleurs.
dossier_sur() {
	local u m
	[ -d "$1" ] && [ ! -L "$1" ] || return 1
	read -r u m < <(stat -c '%u %a' -- "$1") || return 1
	[ "$u" = "$(id -u)" ] && ! ((8#$m & 8#022))
}

# installer_fichier <tmp> <fichier> <uid:gid> <mode> <remplacer 0|1> : met en place <tmp> (écrit,
# du même dossier) sous le nom <fichier>, avec ce propriétaire et ces droits. remplacer=0 : jamais
# d'écrasement (rend 3 si le nom existe). <tmp> est toujours effacé.
installer_fichier() {
	local tmp=$1 f=$2
	if ! chown "$3" -- "$tmp" || ! chmod "$4" -- "$tmp"; then
		rm -f -- "$tmp"
		return 1
	fi
	if [ "$5" = 1 ]; then
		# Renommage : remplace le nom (même un lien symbolique, jamais suivi), d'un coup.
		mv -fT -- "$tmp" "$f" || {
			rm -f -- "$tmp"
			return 1
		}
		return 0
	fi
	# Lien physique : échoue si le nom existe déjà, sans rien toucher.
	if ln -T -- "$tmp" "$f" 2>/dev/null; then
		rm -f -- "$tmp"
		return 0
	fi
	rm -f -- "$tmp"
	if [ -e "$f" ] || [ -L "$f" ]; then return 3; fi
	return 1
}

# valeur_ecrite <fichier> <valeur> : ce que lit le programme : la valeur et une fin de ligne ; pour la
# clé de la Play Console, les 32 octets que son base64 désigne.
valeur_ecrite() {
	case ${1##*/} in
	shh_play_cle) printf '%s' "$2" | base64 -d ;;
	*) printf '%s\n' "$2" ;;
	esac
}

# ecrire_secret <fichier> <uid:gid> <mode> <remplacer 0|1> <valeur> : la valeur ne passe que par le
# printf du shell. Rend 3 si le fichier existe et remplacer=0.
ecrire_secret() {
	local f=$1 d tmp
	d=$(dirname -- "$f")
	dossier_sur "$d" || {
		echo "$d : dossier absent ou mal réglé (à root, ni groupe ni autres en écriture)" >&2
		return 1
	}
	if [ "$4" != 1 ] && { [ -e "$f" ] || [ -L "$f" ]; }; then return 3; fi
	tmp=$(umask 077 && mktemp -- "$d/.${f##*/}.XXXXXX") || return 1
	if ! valeur_ecrite "$f" "$5" >"$tmp"; then
		rm -f -- "$tmp"
		return 1
	fi
	installer_fichier "$tmp" "$f" "$2" "$3" "$4"
}

# tirer_secret <fichier> <uid:gid> <mode> <hex<n>|octets<n>> <libellé> : tire le secret s'il manque
# (n octets, en hexadécimal avec fin de ligne, ou bruts) et contrôle le fichier ; pose secret_cree.
# Un secret présent n'est jamais touché. Rend 1 si dossier ou fichier est mal réglé.
tirer_secret() {
	local f=$1 d tmp n taille e=0
	secret_cree=0
	if [ ! -e "$f" ] && [ ! -L "$f" ]; then
		d=$(dirname -- "$f")
		dossier_sur "$d" || {
			echo "$d : dossier absent ou mal réglé (à root, ni groupe ni autres en écriture)" >&2
			return 1
		}
		tmp=$(umask 077 && mktemp -- "$d/.${f##*/}.XXXXXX") || return 1
		case $4 in
		hex[1-9]*)
			n=${4#hex} taille=$((2 * ${4#hex} + 1))
			{ od -An -v -N"$n" -tx1 /dev/urandom | tr -d ' \n' && printf '\n'; } >"$tmp" || e=1
			;;
		octets[1-9]*)
			n=${4#octets} taille=$n
			head -c "$n" /dev/urandom >"$tmp" || e=1
			;;
		*) e=1 taille=0 ;;
		esac
		if [ "$e" = 1 ] || [ "$(stat -c %s -- "$tmp")" != "$taille" ]; then
			rm -f -- "$tmp"
			echo "$f : tirage impossible" >&2
			return 1
		fi
		installer_fichier "$tmp" "$f" "$2" "$3" 0 || e=$?
		case $e in
		0) secret_cree=1 ;;
		3) ;; # écrit entre-temps par une autre commande : gardé tel quel
		*)
			echo "$f : écriture impossible" >&2
			return 1
			;;
		esac
	fi
	if [ "$(etat_secret "$f" "$2" "$3")" != présent ]; then
		echo "$f mal réglé : fichier ordinaire du compte ${2%%:*}, droits 0$3" >&2
		return 1
	fi
	if [ "$secret_cree" = 1 ]; then
		printf '%s : créé\n' "$5"
	else
		printf '%s : présent\n' "$5"
	fi
}

# verifier_format <nom> <valeur> : 0 si la valeur a la forme attendue pour ce secret ;
# sinon la raison sur la sortie d'erreur (jamais la valeur), et 1.
verifier_format() {
	local nom=$1 v=$2
	if [ "$nom" = alerte_smtp_mdp ]; then
		# Écrit tel quel dans la configuration de curl : ni guillemet ni barre oblique inverse.
		if [ -z "$v" ] || [ "${#v}" -gt 256 ]; then
			echo "mot de passe vide ou trop long (256 caractères au plus)" >&2
			return 1
		fi
		if ! [[ $v =~ ^[\ -~]+$ ]] || [[ $v == *[\"\\]* ]]; then
			echo "caractère refusé : accents, guillemet (\") et barre oblique inverse (\\) ne passent pas dans l'envoi des alertes (changer le mot de passe chez le fournisseur)" >&2
			return 1
		fi
		return 0
	fi
	# Secrets lus par le serveur : 1 à 1 024 caractères ASCII imprimables, sans espace.
	if [ -z "$v" ] || [ "${#v}" -gt 1024 ] || ! [[ $v =~ ^[!-~]+$ ]]; then
		echo "valeur vide, trop longue, ou avec une espace ou un caractère non imprimable" >&2
		return 1
	fi
	case $nom in
	alerte_github_jeton)
		# Jeton « fine-grained » seulement : un jeton classique donne accès à tous les dépôts.
		if [[ $v == ghp_* ]] || [[ $v == gho_* ]]; then
			echo "jeton classique (ghp_…) refusé : créer un jeton « Fine-grained » limité au dépôt, en lecture seule (README §4)" >&2
			return 1
		fi
		[[ $v =~ ^github_pat_[A-Za-z0-9_]{20,255}$ ]] || {
			echo "jeton GitHub « fine-grained » attendu (github_pat_…)" >&2
			return 1
		}
		;;
	shh_play_cle)
		# 32 octets en base64 ; la clé de vérification, bien plus longue, est publique (deploy/.env).
		[[ $v =~ ^[A-Za-z0-9+/]{43}=$ ]] || {
			echo "clé de déchiffrement attendue : 44 caractères finis par « = » (Play Console, clés de réponse) ; la clé de vérification, plus longue, va dans deploy/.env" >&2
			return 1
		}
		;;
	*)
		echo "$nom : secret inconnu" >&2
		return 1
		;;
	esac
}

# liste_secrets <volume ouvert 0|1> : un nom par ligne, son état et sa description ; jamais la
# valeur. Volume fermé : les secrets du serveur sont dits « inconnu ».
liste_secrets() {
	local nom e
	for nom in $SECRETS_SAISIS - $SECRETS_TIRES; do
		if [ "$nom" = - ]; then
			echo "  tirés par la machine elle-même (rien à taper) :"
			continue
		fi
		fiche_secret "$nom"
		if [ "$1" != 1 ] && [ "${s_fichier#"$SECRETS_ETC"/}" = "$s_fichier" ]; then
			e="inconnu (volume chiffré fermé)"
		else
			e=$(etat_secret "$s_fichier" "$s_proprio" "$s_mode")
		fi
		printf '  %-20s %-10s %s\n' "$nom" "$e" "$s_quoi"
	done
}
