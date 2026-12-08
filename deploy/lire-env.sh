#!/usr/bin/env bash
# Lecture de deploy/.env SANS l'exécuter (commun.sh, alerte.sh, sauvegarder.sh, tous en root) :
# avant, le fichier était chargé par « . .env », donc exécuté par root ; une ligne glissée dedans
# aurait tourné en root. Il est maintenant lu ligne à ligne, en NOM=valeur, et refusé (code 1,
# raison sur la sortie d'erreur, numéro de ligne et nom, jamais la valeur) s'il :
#   - n'est pas un fichier ordinaire (lien refusé), n'appartient pas au compte qui le lit (root
#     sur le serveur) ou est modifiable par le groupe ou les autres ;
#   - contient une ligne autre que : vide, commentaire (#…), ou [export ]SHH_…=valeur.
# Valeur : brute (sans espace ni aucun de " ' \ $ ` ; & | < > ( ), un « # » précédé d'une espace
# commence un commentaire), entre guillemets doubles (sans " \ $ `) ou simples (sans '). Ces
# formes donnent la même valeur au shell d'avant et à Docker Compose, qui lit aussi ce fichier
# (substitution de compose.yaml) : rien de ce qu'il accepte ne change de sens. Seules les
# variables SHH_… sont lues : ni PATH, ni LD_PRELOAD, ni COMPOSE_FILE, ni une variable interne
# des scripts (en minuscules).
# Variables des essais refusées (audit du 5 décembre ; liste blanche depuis le 8 décembre) : elles
# remplacent une commande réelle par une commande exécutée en root, changent un fichier ou un
# dossier lu (état, intégrité, pièges, traces) ou les autorités du contrôle TLS ; un intrus root
# ferait taire une surveillance d'une ligne dans .env. Refusées :
#   - toute SHH_ALERTE_* SAUF les réglages documentés (deploy/env.example, README) : SHH_ALERTE_A,
#     _FROM, _SMTP_HOST, _SMTP_USER, _DKIM_SELECTEURS, _GITHUB_DEPOT, _PHRASE ;
#   - toute SHH_INTEGRITE_*, SHH_URGENCE_*, SHH_PIEGES_*, SHH_SURV_* (installer-surveillance.sh,
#     lancé en root par deploy.sh après « lire_env .env 1 »), SHH_PF_* (pare-feu, commun.sh),
#     SHH_OSV_*, SHH_ACTIONS_*, SHH_SSH_* (ssh-connexion.sh), SHH_ENV_* (dont les motifs de ce
#     fichier : les écraser lèverait ces refus) ; SHH_ENTRETIEN_DIR, SHH_DEPENDANCES_MAINTENANT,
#     SHH_DISQUE, SHH_SAUVEGARDE_OK ;
#   - SHH_COURRIEL_ENVOI, SHH_COURRIEL_ETAT_SERVEUR, SHH_CHECK_CA.
# Seuls les scripts d'essai les posent (dans l'environnement), jamais .env. Essai systématique
# (deploy/test-outils.sh, env_systematique) : toute variable SHH_… lue par deploy/*.sh est soit
# refusée ici, soit un réglage légitime nommé dans l'essai.
#
# Phrase de reconnaissance (SHH_ALERTE_PHRASE) dans un fichier lisible par d'autres comptes
# (groupe ou autres) : JAMAIS refusé (alerte.sh ne lirait plus rien, toutes les alertes se
# tairaient), seulement indiqué : env_phrase_lisible=1 (sinon 0), variable interne lue par
# deploy.sh (remis en 0600 après son contrôle d'intégrité) et par le bilan d'alerte.sh.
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
