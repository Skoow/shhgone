#!/usr/bin/env bash
# Entrée du panneau d'administration (README §4) : un lien à usage unique, valable 10 minutes, à
# ouvrir dans le navigateur de son poste, où le programme du panneau tourne déjà. Le navigateur
# reste ensuite connecté 7, 15 ou 30 jours. Le serveur ne garde que des empreintes.
# En root, dans SA PROPRE fenêtre SSH, jamais dans une session partagée :
#
#   sudo deploy/admin-lien.sh [7|15|30]   un lien (7 jours par défaut)
#   sudo deploy/admin-lien.sh --couper    ferme le panneau partout (sessions et lien)
#
# La première fois : pose SHH_ADMIN_LISTEN dans deploy/.env, donne le bloc SSH de son poste et
# propose la réinstallation qui active le panneau.
set -euo pipefail
umask 077

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "$here"
usage() {
	printf 'usage: admin-lien.sh [7|15|30|--couper]\n' >&2
	exit 2
}
[ $# -le 1 ] || usage
geste=${1:-7}
case $geste in 7 | 15 | 30 | --couper) ;; *) usage ;; esac
if [ "$(id -u)" != 0 ]; then
	printf 'erreur: à lancer en root : sudo deploy/admin-lien.sh\n' >&2
	exit 1
fi
[ "$geste" != --couper ] || exec ./deploy.sh admin panneau couper
if [ ! -t 0 ] || [ ! -t 1 ]; then
	printf 'erreur: le lien est un secret : lancez cette commande vous-même, dans votre propre fenêtre SSH (jamais dans une session partagée, jamais vers un fichier ou un tuyau)\n' >&2
	exit 1
fi
# shellcheck disable=SC2034 # lue par commun.sh : le site n'est pas joint
jeton_preprod=sans
# shellcheck source=deploy/commun.sh
. ./commun.sh

if [ -n "${SHH_ADMIN_LISTEN:-}" ]; then
	echo "À ouvrir dans les 10 minutes, sur votre poste, programme du panneau lancé. Il ne sert qu'une fois :"
	echo
	./deploy.sh admin panneau "$geste"
	exit 0
fi

readonly ADMIN_ECOUTE=172.30.53.2:9191
# shellcheck disable=SC2016 # ligne littérale de compose.yaml
grep -qxF '      SHH_ADMIN_LISTEN: ${SHH_ADMIN_LISTEN:-}' compose.yaml ||
	die "compose.yaml ne transmet pas SHH_ADMIN_LISTEN au serveur (README §4)"
[ ! -L .env ] || die "deploy/.env est un lien symbolique : refusé"
# Base d'intégrité jamais refaite en aveugle (A1) : contrôle avant tout changement (commun.sh).
integrite_avant
# Même propriétaire et mêmes droits ; remplacé d'un coup. Les lignes de l'ancien jeton partent aussi.
tmp=$(mktemp .env.XXXXXX)
trap 'rm -f -- "$tmp"' EXIT
grep -vE '^[[:space:]]*(export[[:space:]]+)?SHH_ADMIN_[A-Z0-9_]*=' .env >"$tmp" || true
if [ -s "$tmp" ] && [ -n "$(tail -c1 -- "$tmp")" ]; then printf '\n' >>"$tmp"; fi
printf 'SHH_ADMIN_LISTEN=%s\n' "$ADMIN_ECOUTE" >>"$tmp"
chown --reference=.env -- "$tmp" && chmod --reference=.env -- "$tmp"
mv -fT -- "$tmp" .env
trap - EXIT
# Changement voulu, contrôlé propre juste avant : nouvelle base d'intégrité. Rien si aucune n'a
# jamais été posée (deploy.sh la pose).
if ! integrite_jamais_posee; then integrite_refaire "admin-lien.sh" || true; fi

# Adresse de la machine : celle de la connexion SSH en cours si elle est connue, sinon l'adresse
# publique de la machine, sinon le nom du site.
hote=
if [ -n "${SSH_CONNECTION:-}" ]; then
	read -r _ _ hote _ <<<"$SSH_CONNECTION"
fi
if [ -z "$hote" ]; then
	hote=$(ip -4 -o route get 192.0.2.1 2>/dev/null | sed -nE 's/.* src ([0-9.]+).*/\1/p') || hote=
	case $hote in 10.* | 127.* | 192.168.* | 172.1[6-9].* | 172.2[0-9].* | 172.3[01].* | "") hote=$SHH_DOMAIN ;; esac
fi

echo "SHH_ADMIN_LISTEN=$ADMIN_ECOUTE enregistré dans deploy/.env."
echo
echo "Sur votre poste, une seule fois : ajouter ce bloc au fichier de configuration SSH"
echo "(Windows : %USERPROFILE%\\.ssh\\config ; Mac : ~/.ssh/config ; aucun secret dedans) :"
echo
echo "     Host shhgone-admin"
echo "         HostName $hote"
echo "         User ${SUDO_USER:-$(id -un)}"
echo
echo "Puis lancer le programme du panneau (README §4), et ici, après la réinstallation :"
echo "     sudo deploy/admin-lien.sh"
r=$(commande_reinstallation)
if [ -z "$r" ]; then
	echo "Le panneau s'ouvrira après la première installation (deploy.sh ou preprod.sh)."
	exit 0
fi
echo
echo "Le panneau s'active quand le site est réinstallé : $r"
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
