#!/usr/bin/env bash
# Lecture de deploy/.env SANS l'exécuter (commun.sh, alerte.sh, sauvegarder.sh, en root) : une ligne
# glissée dedans ne doit pas tourner en root. Lu ligne à ligne en NOM=valeur, refusé (code 1, numéro
# de ligne et nom, jamais la valeur) s'il :
#   - n'est pas un fichier ordinaire, n'appartient pas au compte qui le lit ou est modifiable par le
#     groupe ou les autres ;
#   - contient une ligne autre que vide, commentaire ou [export ]SHH_…=valeur.
# Valeur : brute (sans espace ni " ' \ $ ` ; & | < > ( ) ; « # » précédé d'une espace : commentaire),
# entre guillemets doubles (sans " \ $ `) ou simples. Ces formes ont le même sens pour le shell et
# Docker Compose. Seules les SHH_… sont lues : ni PATH, ni LD_PRELOAD, ni COMPOSE_FILE.
# Les variables des essais sont refusées : elles remplacent des commandes exécutées en root, des
# fichiers lus ou les autorités TLS, et une ligne ferait taire une surveillance :
#   - SHH_ALERTE_* sauf A, FROM, SMTP_HOST, SMTP_USER, DKIM_SELECTEURS, GITHUB_DEPOT, PHRASE ;
#   - SHH_INTEGRITE_*, URGENCE_*, PIEGES_*, SURV_*, PF_*, OSV_*, ACTIONS_*, SSH_*, ENV_* (ses
#     propres motifs), ENTRETIEN_DIR, DEPENDANCES_MAINTENANT, DISQUE, SAUVEGARDE_OK ;
#   - SHH_COURRIEL_ENVOI, SHH_COURRIEL_ETAT_SERVEUR, SHH_CHECK_CA.
# test-outils.sh vérifie que toute variable SHH_… lue par deploy/*.sh est refusée ou nommée réglage.
#
# Phrase de reconnaissance dans un fichier lisible par d'autres : jamais refusé (toutes les alertes se
# tairaient), seulement signalé par env_phrase_lisible=1.
#
#   lire_env <fichier> <exporter 0|1>

SHH_ENV_REGLAGES_ALERTE='^SHH_ALERTE_(A|FROM|SMTP_HOST|SMTP_USER|DKIM_SELECTEURS|GITHUB_DEPOT|PHRASE)$'
SHH_ENV_ESSAIS='^SHH_(COURRIEL_ENVOI|COURRIEL_ETAT_SERVEUR|CHECK_CA|ENTRETIEN_DIR|DEPENDANCES_MAINTENANT|DISQUE|SAUVEGARDE_OK|(ENV|OSV|ALERTE|INTEGRITE|URGENCE|PIEGES|SURV|PF|ACTIONS|SSH)_[A-Z0-9_]+)$'

lire_env() {
	local f=$1 exporter=$2 u m n=0 ligne nom val
	# shellcheck disable=SC2034 # lue par commun.sh (deploy.sh) et alerte.sh
	env_phrase_lisible=0
	if [ -L "$f" ] || [ ! -f "$f" ]; then
		echo "$f : fichier ordinaire attendu (pas un lien)" >&2
		return 1
	fi
	read -r u m < <(stat -c '%u %a' -- "$f") || return 1
	if [ "$u" != "$(id -u)" ]; then
		echo "$f : appartient au compte $u, pas à $(id -un) : chown root:root $f" >&2
		return 1
	fi
	if ((8#$m & 8#022)); then
		echo "$f : modifiable par d'autres comptes (droits 0$m) : chmod 0644 $f (ou 0600)" >&2
		return 1
	fi
	while IFS= read -r ligne || [ -n "$ligne" ]; do
		n=$((n + 1))
		ligne=${ligne%$'\r'}
		[[ $ligne =~ ^[[:space:]]*(#.*)?$ ]] && continue
		if ! [[ $ligne =~ ^(export[[:space:]]+)?(SHH_[A-Z0-9_]+)=(.*)$ ]]; then
			if [[ $ligne =~ ^(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)= ]]; then
				echo "$f, ligne $n : ${BASH_REMATCH[2]} refusée (seules les variables SHH_… sont lues)" >&2
			else
				echo "$f, ligne $n : forme NOM=valeur attendue" >&2
			fi
			return 1
		fi
		nom=${BASH_REMATCH[2]} val=${BASH_REMATCH[3]}
		if [[ $nom =~ $SHH_ENV_ESSAIS ]] && ! [[ $nom =~ $SHH_ENV_REGLAGES_ALERTE ]]; then
			echo "$f, ligne $n : $nom refusée (variable des essais seulement, jamais dans .env)" >&2
			return 1
		fi
		if [[ $val =~ ^\"([^\"\\\$\`]*)\"[[:space:]]*(#.*)?$ ]]; then
			val=${BASH_REMATCH[1]}
		elif [[ $val =~ ^\'([^\']*)\'[[:space:]]*(#.*)?$ ]]; then
			val=${BASH_REMATCH[1]}
		else
			[[ $val =~ ^([^[:space:]]*)([[:space:]]+#.*)?[[:space:]]*$ ]] && val=${BASH_REMATCH[1]}
			if [[ $val =~ [[:space:]\"\'\\\$\`\;\&\|\<\>\(\)] ]]; then
				echo "$f, ligne $n : $nom : valeur refusée (espace, guillemet, \$, \`, \\, ; & | < > ( ) : mettre la valeur entre guillemets simples)" >&2
				return 1
			fi
		fi
		printf -v "$nom" '%s' "$val" || return 1
		if [ "$exporter" = 1 ]; then export "${nom?}"; fi
		# shellcheck disable=SC2034 # idem
		if [ "$nom" = SHH_ALERTE_PHRASE ] && [ -n "$val" ] && ((8#$m & 8#077)); then env_phrase_lisible=1; fi
	done <"$f"
}
