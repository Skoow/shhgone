#!/usr/bin/env bash
# Jeton du tableau de bord d'administration (README §4) : le propriétaire le génère dans son
# gestionnaire de mots de passe et le tape (ou le colle) deux fois, sans écho ; son EMPREINTE
# (SHA-256) et SHH_ADMIN_LISTEN vont dans deploy/.env. Le jeton n'est jamais affiché (audit du
# 5 décembre 2026) ni écrit sur le serveur (seule l'empreinte l'est, dont on ne peut pas le
# retrouver).
# En root, dans SA PROPRE fenêtre SSH, jamais dans une session partagée :
#
#   sudo deploy/admin-jeton.sh               premier jeton
#   sudo deploy/admin-jeton.sh --remplacer   nouveau jeton (l'ancien ne marche plus)
#
# Refusé si l'entrée ou la sortie n'est pas un terminal (session sans terminal, tuyau, fichier). Puis
# la commande exacte du tunnel SSH à lancer depuis Windows (PowerShell) est donnée, et la
# réinstallation qui active le tableau de bord est proposée.
set -euo pipefail
umask 077

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "$here"
usage() {
	printf 'usage: admin-jeton.sh [--remplacer]\n' >&2
	exit 2
}
remplacer=0
case $# in
0) ;;
1)
	[ "$1" = --remplacer ] || usage
	remplacer=1
	;;
*) usage ;;
esac
if [ "$(id -u)" != 0 ]; then
	printf 'erreur: à lancer en root : sudo deploy/admin-jeton.sh\n' >&2
	exit 1
fi
if [ ! -t 0 ] || [ ! -t 1 ]; then
	printf 'erreur: le jeton est un secret : lancez cette commande vous-même, dans votre propre fenêtre SSH (jamais dans une session partagée, jamais vers un fichier ou un tuyau)\n' >&2
	exit 1
fi
# shellcheck disable=SC2034 # lue par commun.sh : le site n'est pas joint
jeton_preprod=sans
# shellcheck source=deploy/commun.sh
. ./commun.sh

readonly ADMIN_ECOUTE=172.30.53.2:9191
# shellcheck disable=SC2016 # lignes littérales de compose.yaml
if ! grep -qxF '      SHH_ADMIN_LISTEN: ${SHH_ADMIN_LISTEN:-}' compose.yaml ||
	! grep -qxF '      SHH_ADMIN_TOKEN_SHA256: ${SHH_ADMIN_TOKEN_SHA256:-}' compose.yaml; then
	die "compose.yaml ne transmet pas SHH_ADMIN_LISTEN et SHH_ADMIN_TOKEN_SHA256 au serveur (README §4)"
fi
if [ -n "${SHH_ADMIN_TOKEN_SHA256:-}" ] && [ "$remplacer" = 0 ]; then
	die "un jeton existe déjà (empreinte dans deploy/.env). Pour en changer : sudo deploy/admin-jeton.sh --remplacer (l'ancien ne marchera plus)"
fi
[ ! -L .env ] || die "deploy/.env est un lien symbolique : refusé"
# Base d'intégrité jamais refaite en aveugle (A1) : contrôle avant tout changement (commun.sh) ;
# des différences arrêtent ici, avant la saisie.
integrite_avant

echo "Générez dans votre gestionnaire de mots de passe un mot de passe aléatoire de 32 caractères"
echo "au moins (lettres et chiffres), rangé pour le site 127.0.0.1, identifiant admin-preprod ou"
echo "admin-prod. Puis collez-le ici (rien ne s'affiche, c'est normal), et Entrée."
jeton='' j2=''
IFS= read -rs -p "Jeton : " jeton || true
echo
IFS= read -rs -p "Encore une fois, pour confirmer : " j2 || true
echo
jeton=${jeton%$'\r'} j2=${j2%$'\r'}
if [ "$jeton" != "$j2" ]; then
	jeton='' j2=''
	die "les deux saisies diffèrent : rien n'est enregistré, recommencez"
fi
j2=
# 32 caractères visibles au moins, sans espace ni caractère de contrôle : il est collé dans un
# champ du navigateur, tel quel.
if ! [[ $jeton =~ ^[[:graph:]]{32,256}$ ]] || [[ $jeton =~ [^[:print:]] ]]; then
	jeton=
	die "jeton refusé : 32 caractères au moins, sans espace (rien n'est enregistré)"
fi
# printf est interne au shell : le jeton n'est l'argument d'aucune commande (ps).
empreinte=$(printf '%s' "$jeton" | sha256sum | cut -c1-64)
[[ $empreinte =~ ^[0-9a-f]{64}$ ]] || die "empreinte impossible"

# deploy/.env : les anciennes lignes du tableau de bord retirées (dont SHH_ADMIN_TOKEN, le jeton
# en clair, refusé en production), les deux nouvelles ajoutées ; même propriétaire et mêmes
# droits ; remplacé d'un coup.
if grep -qE '^[[:space:]]*(export[[:space:]]+)?SHH_ADMIN_TOKEN=' .env; then
	echo "deploy/.env : ancienne ligne SHH_ADMIN_TOKEN (jeton en clair) retirée."
fi
tmp=$(mktemp .env.XXXXXX)
trap 'rm -f -- "$tmp"' EXIT
grep -vE '^[[:space:]]*(export[[:space:]]+)?SHH_ADMIN_(LISTEN|TOKEN_SHA256|TOKEN)=' .env >"$tmp" || true
if [ -s "$tmp" ] && [ -n "$(tail -c1 -- "$tmp")" ]; then printf '\n' >>"$tmp"; fi
printf 'SHH_ADMIN_LISTEN=%s\nSHH_ADMIN_TOKEN_SHA256=%s\n' "$ADMIN_ECOUTE" "$empreinte" >>"$tmp"
chown --reference=.env -- "$tmp" && chmod --reference=.env -- "$tmp"
mv -fT -- "$tmp" .env
trap - EXIT
# deploy/.env a changé (voulu), contrôlé propre juste avant (integrite_avant) : nouvelle base
# d'intégrité, liste acceptée affichée ; le bilan du lundi le dit. Rien si aucune base n'a
# jamais été posée (deploy.sh la pose).
if ! integrite_jamais_posee; then integrite_refaire "admin-jeton.sh" || true; fi

# Adresse de la machine pour le tunnel : celle de la connexion SSH en cours si elle est connue,
# sinon l'adresse publique de la machine, sinon le nom du site.
hote=
if [ -n "${SSH_CONNECTION:-}" ]; then
	read -r _ _ hote _ <<<"$SSH_CONNECTION"
fi
if [ -z "$hote" ]; then
	hote=$(ip -4 -o route get 192.0.2.1 2>/dev/null | sed -nE 's/.* src ([0-9.]+).*/\1/p') || hote=
	case $hote in 10.* | 127.* | 192.168.* | 172.1[6-9].* | 172.2[0-9].* | 172.3[01].* | "") hote=$SHH_DOMAIN ;; esac
fi
compte=${SUDO_USER:-$(id -un)}

jeton=
echo "Perdu : relancer sudo deploy/admin-jeton.sh --remplacer. Ne le collez dans aucun message ni conversation."
echo "Empreinte du jeton et SHH_ADMIN_LISTEN=$ADMIN_ECOUTE enregistrées dans deploy/.env."
echo
echo "Ensuite :"
echo "1. Tunnel, une seule fois : ajouter ce bloc au fichier de configuration SSH de votre poste"
echo "   (Windows : %USERPROFILE%\\.ssh\\config ; Mac et Linux : ~/.ssh/config ; aucun secret dedans) :"
echo
echo "     Host shhgone-admin"
echo "         HostName $hote"
echo "         User $compte"
echo "         LocalForward 127.0.0.1:9191 $ADMIN_ECOUTE"
echo "         ExitOnForwardFailure yes"
echo
echo "   Puis, à chaque fois, depuis PowerShell (la fenêtre reste ouverte sans rien afficher) :"
echo "     ssh -N shhgone-admin"
echo "   (sans le bloc : ssh -N -L 127.0.0.1:9191:$ADMIN_ECOUTE $compte@$hote)"
echo "2. Dans le navigateur : http://127.0.0.1:9191 (exactement 127.0.0.1), coller le jeton depuis votre gestionnaire."
echo "3. Fermer : l'onglet, puis Ctrl-C dans la fenêtre du tunnel."
r=$(commande_reinstallation)
if [ -z "$r" ]; then
	echo "Le tableau de bord s'ouvrira après la première installation (deploy.sh ou preprod.sh)."
	exit 0
fi
echo
echo "Le tableau de bord s'active quand le site est réinstallé : $r"
read -r -p "Réinstaller maintenant ? (o/N) " ok || ok=
case $ok in
o | O | oui | Oui | OUI)
	# Même procédure que tapée à la main (verrous et contrôles revérifiés), dans un environnement
	# propre : rien de ce que ce script a posé ou lu de l'ancien deploy/.env n'est transmis.
	propre=(env -i HOME=/root "PATH=$PATH" "TERM=${TERM:-dumb}" "LANG=${LANG:-C.UTF-8}")
	if [[ $cur == preprod:* ]]; then exec "${propre[@]}" "$here/preprod.sh" "${cur#preprod:}"; fi
	exec "${propre[@]}" "$here/deploy.sh" "$cur"
	;;
*) echo "Non réinstallé. Plus tard : $r" ;;
esac
