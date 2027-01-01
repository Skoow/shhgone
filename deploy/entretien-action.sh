#!/bin/bash
# Actions d'entretien demandées depuis le tableau de bord (D42-72 ; README §4, « Tableau de bord
# d'administration », « Boutons d'action »). Lancé chaque minute par le minuteur
# deploy/systemd/shhdrop-action.timer (posé par installer-surveillance.sh, à chaque deploy.sh),
# en root, sur la machine.
#
# Liste FERMÉE, sans aucun paramètre :
#   sauvegarde  « systemctl start shhdrop-sauvegarde.service » : la sauvegarde de la nuit, même
#               unité, mêmes protections (attend sa fin si elle tourne déjà) ;
#   systeme     paquets Debian : « apt-get update », puis « apt-get upgrade » non interactif, qui
#               ne supprime jamais de paquet et n'en installe aucun nouveau (ni dist-upgrade, ni
#               autoremove) ; fichiers de configuration modifiés gardés ; jamais de redémarrage :
#               s'il en faut un, il est seulement dit (tableau de bord et e-mail) ;
#   site        dernière version du site : la plus haute étiquette web-v<x.y.z> du dépôt, si elle
#               est PLUS RÉCENTE que la version en service (jamais la même, jamais une plus
#               ancienne) ; ses release.json, image.json et l'image sont vérifiés comme par
#               deploy.sh (provenance.sh, verifier_image : cosign épinglé, signatures de
#               release.yml sur cette étiquette exactement, image signée dans le registre et liée
#               au manifeste). Elle n'est PAS installée : deploy.sh exige le commit donné par la
#               conversation de développement (verrou V3, README §3.5), que seul le propriétaire
#               apporte ; l'e-mail donne la commande à lancer par SSH, avec l'empreinte vérifiée
#               et la place du commit à confirmer (jamais le commit lui-même, qui serait recopié).
#
# Demande : un fichier du dossier <SHH_DATA_ROOT>/demandes (root:65532 0770, sur le volume chiffré,
# monté en écriture dans le conteneur : /run/demandes), écrit par le serveur sur un POST
# authentifié. Seul son NOM compte, comparé à la liste : le contenu n'est jamais ouvert (aucun
# texte venu du conteneur n'est lu par root ni n'atteint une commande). Un lien, un dossier, un
# autre nom : effacés sans suite. Chaque demande est effacée avant d'être traitée.
#
# Limites : une même action au plus une fois par 15 min (sinon refusée : notée, et un e-mail de
# refus au plus par 15 min et par action) ; une seule action à la fois (verrou, et minuteur d'une
# seule unité) ; chaque action a une durée bornée. Pire cas d'un conteneur piraté (risque accepté,
# README) : lancer ces trois actions sans danger, au plus quatre fois par heure chacune.
#
# Résultat : section « actions » de entretien.json (deploy/entretien.sh), lue par le tableau de
# bord : état (en_cours, reussie, echec, a_jour, pret), dates de début, de fin et du dernier refus,
# nombre de paquets mis à jour et redémarrage demandé (systeme), version et empreinte vérifiées
# (site). Un e-mail au propriétaire à chaque action lancée (courriel.sh), avec le résultat ; jamais
# la sortie brute d'apt ou de cosign (adresses de miroirs, noms de machines), seulement des
# nombres, la version et l'empreinte ; le détail reste dans journald (en mémoire).
#
# Essais (deploy/test-entretien-action.sh) : le banc charge ce fichier (rien n'est lancé quand il
# est chargé), remplace les fonctions qui touchent la machine (lancer_sauvegarde, lancer_apt,
# etiquettes_site, verifier_site) et appelle principal. Variables lues : SHH_ENV_FILE,
# SHH_ACTIONS_ETAT (dossier d'état, défaut /var/lib/shhdrop-actions), SHH_ACTIONS_REBOOT (fichier
# de redémarrage demandé), SHH_ENTRETIEN_DIR (entretien.sh) ; aucune ne saute une vérification.
set -uo pipefail
umask 077
export LC_ALL=C

# Passage à vide (A13, vague finale du 8 décembre) : lancé chaque minute, il ne lance AUCUNE
# commande quand il n'y a rien à faire (commandes internes de bash seulement) : chaque commande
# lancée est écrite dans le journal d'audit en mémoire (~22 Mio par jour mesurés avant). Seul le
# dossier des demandes est regardé (SHH_DATA_ROOT lu dans deploy/.env, rien n'est exécuté) ; vide
# ou absent : fin. Sinon, ou réglage illisible ici : passage complet (lire_env et ses contrôles).
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
	rapide_env=${SHH_ENV_FILE:-${BASH_SOURCE[0]%/*}/.env} rapide_racine="" rapide_l=""
	if [ -f "$rapide_env" ] && [ ! -L "$rapide_env" ]; then
		while IFS= read -r rapide_l || [ -n "$rapide_l" ]; do
			if [[ $rapide_l =~ ^[[:space:]]*(export[[:space:]]+)?SHH_DATA_ROOT=([\"\']?)(/[A-Za-z0-9/._-]+)([\"\']?)[[:space:]]*$ ]] &&
				[ "${BASH_REMATCH[2]}" = "${BASH_REMATCH[4]}" ]; then
				rapide_racine=${BASH_REMATCH[3]}
			fi
		done <"$rapide_env"
	fi
	if [ -n "$rapide_racine" ]; then
		[ -d "$rapide_racine/demandes" ] || exit 0
		if [ ! -L "$rapide_racine/demandes" ]; then
			shopt -s nullglob dotglob
			rapide=("$rapide_racine/demandes"/*)
			shopt -u nullglob dotglob
			[ ${#rapide[@]} -gt 0 ] || exit 0
		fi
	fi
	unset rapide_env rapide_racine rapide_l rapide
fi

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=deploy/lire-env.sh
. "$here/lire-env.sh"
# shellcheck source=deploy/entretien.sh
. "$here/entretien.sh"
# shellcheck source=deploy/courriel.sh
. "$here/courriel.sh"
# shellcheck source=deploy/provenance.sh
. "$here/provenance.sh"

ACTIONS=(sauvegarde systeme site)
FREQUENCE=900
declare -A NOMS=([sauvegarde]="Sauvegarde" [systeme]="Mises à jour du système" [site]="Dernière version du site")

journal() { printf 'action : %s\n' "$*" >&2; }

# noter <action> <objet JSON> [remplacer] : état de cette action dans la section « actions » de
# entretien.json (fusionné avec le précédent, ou remplacé). Ne fait jamais échouer l'appelant.
noter() {
	local a=$1 o=$2 mode=${3:-fusion} d=${SHH_ENTRETIEN_DIR:-/var/lib/shhdrop-entretien} prec
	prec=$(jq -c 'select(type == "object" and .v == 1) | .actions | select(type == "object")' "$d/entretien.json" 2>/dev/null) || prec=""
	[ -n "$prec" ] || prec='{}'
	prec=$(jq -cn --argjson p "$prec" --arg a "$a" --arg m "$mode" --argjson o "$o" --argjson t "$(date +%s)" \
		'$p | .ecrit = $t | .[$a] = (if $m == "remplacer" then $o else ((.[$a] // {}) + $o) end)') || return 0
	entretien_ecrire actions "$prec" || true
}

# courriel <action> <mot de l'objet> <texte> : e-mail au propriétaire (rien si non configuré).
courriel() {
	courriel_envoyer Action "${NOMS[$1]}" "$3" "Shhgone Action : ${NOMS[$1]}, $2" >/dev/null 2>&1 || true
}

# --- Actions : chacune pose r_etat (reussie, echec, a_jour, pret), r_json (champs en plus, JSON
# commençant par une virgule) et r_texte (corps de l'e-mail). -------------------------------------

lancer_sauvegarde() { timeout 2h systemctl start shhdrop-sauvegarde.service; }

action_sauvegarde() {
	if lancer_sauvegarde >&2; then
		r_etat=reussie
		r_texte="✅ Sauvegarde chiffrée envoyée (comptes.db et stats.db)"
	else
		r_etat=echec
		r_texte="❌ Sauvegarde ratée : rien d'envoyé
   - détail : journalctl -u shhdrop-sauvegarde.service (README §12.4)"
	fi
}

# lancer_apt <arguments> : apt-get non interactif, verrou de dpkg attendu 10 min au plus.
lancer_apt() {
	DEBIAN_FRONTEND=noninteractive timeout 1h apt-get -q -o DPkg::Lock::Timeout=600 "$@"
}

action_systeme() {
	local sortie n=0 reboot=false
	r_json=""
	# --error-on=any : sans lui, un miroir injoignable n'est qu'un avertissement (code 0).
	if ! lancer_apt --error-on=any update >&2; then
		r_etat=echec
		r_texte="❌ Mises à jour du système : liste des paquets non relue (apt-get update ; miroir injoignable ?)"
		return
	fi
	# upgrade (pas full-upgrade, pas --with-new-pkgs) : ne supprime ni n'ajoute aucun paquet.
	if sortie=$(lancer_apt -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold upgrade); then
		r_etat=reussie
	else
		r_etat=echec
	fi
	printf '%s\n' "$sortie" >&2
	if [ "$r_etat" = echec ]; then
		n=$(grep -c '^Setting up ' <<<"$sortie" || true)
	elif [[ $sortie =~ (^|$'\n')([0-9]{1,6})\ upgraded, ]]; then
		n=${BASH_REMATCH[2]}
	fi
	if [ -e "${SHH_ACTIONS_REBOOT:-/var/run/reboot-required}" ]; then reboot=true; fi
	r_json=",\"paquets\":$n,\"redemarrage\":$reboot"
	if [ "$r_etat" = reussie ]; then
		r_texte="✅ Mises à jour du système installées : $n paquet(s), aucun supprimé"
	else
		r_texte="❌ Mises à jour du système : apt-get upgrade a échoué ($n paquet(s) mis à jour avant)
   - détail : journalctl -u shhdrop-action.service"
	fi
	if [ "$reboot" = true ]; then
		r_texte+=$'\n'"⚠️ Redémarrage demandé (noyau ou bibliothèques) : à prévoir par toi, rien n'est redémarré (README §5)"
	else
		r_texte+=$'\n'"✅ Aucun redémarrage demandé"
	fi
	# Compte d'alerte.sh refait au prochain passage (15 min au plus) : le tableau de bord suit.
	rm -f -- "${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}/maj-securite-nombre" 2>/dev/null || true
}

# etiquettes_site : les étiquettes web-v* du dépôt (« git ls-remote », sans rien changer à la copie).
etiquettes_site() {
	timeout 60 git -C "$here/.." ls-remote --tags --refs origin 'refs/tags/web-v*'
}

# verifier_site <x.y.z> : vérifie la Release web-v<x.y.z> comme deploy.sh (avant tout
# téléchargement de l'image) ; écrit son empreinte d'image sur la sortie. Aucune option ne saute
# une vérification : cosign est contrôlé par son empreinte épinglée.
verifier_site() {
	local v=$1 cosign tmp ligne digest
	cosign=$(command -v cosign || true)
	controle_cosign "$cosign" "$COSIGN_SHA256" || return 1
	tmp=$(mktemp -d) || return 1
	# L'empreinte n'est prise dans image.json qu'une fois sa signature vérifiée ; verifier_image
	# refait ensuite toute la chaîne avec elle (image.json recalculé, signature de l'image).
	if telecharger curl "$(url_release "$v" image.json)" "$tmp/image.json" &&
		telecharger curl "$(url_release "$v" image.json.sigstore.json)" "$tmp/image.json.sigstore.json" &&
		verifier_signature "$cosign" "$v" "$tmp/image.json" "$tmp/image.json.sigstore.json"; then
		ligne=$(sed -n '6p' -- "$tmp/image.json")
		[[ $ligne =~ ^\ \ \"image\":\ \"[a-z0-9./-]+@(sha256:[0-9a-f]{64})\",$ ]] && digest=${BASH_REMATCH[1]}
	fi
	# Cache jetable : un fichier ajouté dans deploy/.provenance serait un écart d'intégrité.
	if [ -n "${digest:-}" ] && verifier_image "$cosign" curl "$digest" "$v" "$tmp/provenance" >&2; then
		printf '%s\n' "$digest"
	else
		digest=
	fi
	rm -rf -- "$tmp"
	[ -n "$digest" ]
}

action_site() {
	local cur dern digest
	r_json=""
	cur=$(cat "$here/.release.version" 2>/dev/null || true)
	if ! version_valide "$cur"; then
		r_etat=echec
		r_texte="❌ Dernière version du site : version en service inconnue (deploy/.release.version) : rien de préparé"
		return
	fi
	dern=$(etiquettes_site | sed -nE 's#^[0-9a-f]{40}[[:space:]]+refs/tags/web-v([0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6})$#\1#p' |
		while IFS= read -r v; do version_valide "$v" && printf '%s\n' "$v"; done | sort -V | tail -n 1)
	if ! version_valide "$dern"; then
		r_etat=echec
		r_texte="❌ Dernière version du site : étiquettes web-v* illisibles (GitHub injoignable ?)"
		return
	fi
	# Jamais la même, jamais une plus ancienne : seulement une version strictement plus récente.
	if [ "$dern" = "$cur" ] || [ "$(printf '%s\n%s\n' "$cur" "$dern" | sort -V | tail -n 1)" = "$cur" ]; then
		r_etat=a_jour
		r_json=",\"version\":\"$cur\""
		r_texte="✅ Dernière version du site : web-v$cur est déjà en service (la plus récente) ; rien à installer"
		return
	fi
	if ! digest=$(verifier_site "$dern") || ! empreinte_valide "$digest"; then
		r_etat=echec
		r_json=",\"version\":\"$dern\""
		r_texte="❌ Dernière version du site : web-v$dern REFUSÉE (signature, image ou liaison au manifeste) : ne pas l'installer
   - détail : journalctl -u shhdrop-action.service"
		return
	fi
	r_etat=pret
	r_json=",\"version\":\"$dern\",\"empreinte\":\"$digest\""
	r_texte="✅ Dernière version du site : web-v$dern vérifiée (signatures de release.yml, image signée et liée à son manifeste)
⚠️ Installation à lancer par toi, par SSH (verrou V3 : le commit vient de la conversation de développement, jamais de cet e-mail ni de GitHub) :
   - cd $(cd "$here/.." && pwd) && git fetch origin
   - deploy/deploy.sh $digest $dern <commit complet donné par la conversation de développement>"
}

# traiter <action> : limite de fréquence, état « en cours », action, résultat, e-mail.
traiter() {
	local a=$1 now debut dernier fin
	now=$(date +%s)
	debut=$(cat "$etat/$a.debut" 2>/dev/null || true)
	[[ $debut =~ ^[0-9]{1,12}$ ]] || debut=0
	if [ $((now - debut)) -lt "$FREQUENCE" ] && [ $((debut - now)) -lt "$FREQUENCE" ]; then
		journal "$a refusée : déjà lancée il y a moins de 15 min"
		noter "$a" "{\"refus\":$now}"
		dernier=$(cat "$etat/$a.refus" 2>/dev/null || true)
		[[ $dernier =~ ^[0-9]{1,12}$ ]] || dernier=0
		if [ $((now - dernier)) -ge "$FREQUENCE" ] || [ "$dernier" -gt "$now" ]; then
			printf '%s' "$now" >"$etat/$a.refus"
			courriel "$a" "refusée" "⚠️ ${NOMS[$a]} : demandée depuis le tableau de bord moins de 15 min après la précédente, refusée (une fois par 15 min au plus)
Si ce n'est pas toi, une session du panneau ou le serveur est peut-être compromis : sudo deploy/admin-lien.sh --couper (README, « Que faire si une alerte d'intégrité arrive »)."
		fi
		return 0
	fi
	printf '%s' "$now" >"$etat/$a.debut"
	noter "$a" "{\"etat\":\"en_cours\",\"debut\":$now,\"fin\":0,\"refus\":0}" remplacer
	journal "$a : lancée"
	r_etat=echec r_json="" r_texte=""
	"action_$a"
	fin=$(date +%s)
	noter "$a" "{\"etat\":\"$r_etat\",\"fin\":$fin$r_json}"
	journal "$a : $r_etat"
	local mot
	case $r_etat in reussie) mot="réussie" ;; a_jour) mot="déjà à jour" ;; pret) mot="vérifiée, à installer" ;; *) mot="ÉCHEC" ;; esac
	courriel "$a" "$mot" "${NOMS[$a]}, demandée depuis le tableau de bord ($(date -u -d "@$now" '+%Y-%m-%d %H:%M UTC')) :
$r_texte

Si ce n'est pas toi qui l'as demandée, une session du panneau ou le serveur est peut-être compromis : sudo deploy/admin-lien.sh --couper (README, « Que faire si une alerte d'intégrité arrive »)."
}

# lire_demandes <dossier> : actions demandées (fichiers ordinaires dont le nom est dans la
# liste), dans l'ordre de la liste ; tout est effacé, demandes comprises. Le contenu n'est jamais lu.
lire_demandes() {
	local d=$1 a p
	demandes=()
	for a in "${ACTIONS[@]}"; do
		p=$d/$a
		[ -e "$p" ] || [ -L "$p" ] || continue
		if [ -f "$p" ] && [ ! -L "$p" ]; then demandes+=("$a"); fi
		rm -rf -- "$p"
	done
	find "$d" -mindepth 1 -maxdepth 1 ! -name sauvegarde ! -name systeme ! -name site -exec rm -rf -- {} + 2>/dev/null || true
}

principal() {
	local env_file=${SHH_ENV_FILE:-$here/.env} root d a
	etat=${SHH_ACTIONS_ETAT:-/var/lib/shhdrop-actions}
	[ -f "$env_file" ] || {
		journal "$env_file absent"
		return 1
	}
	lire_env "$env_file" 1 || return 1
	root=${SHH_DATA_ROOT:-}
	[[ $root =~ ^/[A-Za-z0-9/._-]+$ ]] || {
		journal "SHH_DATA_ROOT manquant ou invalide"
		return 1
	}
	mkdir -p -- "$etat" && chmod 0700 "$etat" || return 1
	# Une seule action à la fois : un passage qui trouve le verrou pris laisse les demandes.
	exec 8>"$etat/verrou"
	flock -n 8 || return 0
	d=$root/demandes
	# Volume chiffré verrouillé, ou dossier pas encore créé par deploy.sh : rien à faire.
	[ -d "$d" ] && [ ! -L "$d" ] || return 0
	lire_demandes "$d"
	for a in "${demandes[@]}"; do traiter "$a"; done
	return 0
}

# Chargé par le banc d'essai : rien n'est lancé.
[ "${BASH_SOURCE[0]}" = "$0" ] || return 0
principal
