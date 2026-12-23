#!/usr/bin/env bash
# Résumé lisible de la machine, en une commande, SANS AUCUN SECRET (README « Commandes du
# quotidien ») : état du serveur en une ligne (le même que dans les e-mails), version installée, préproduction ou production, conteneurs, certificat HTTPS,
# disque, volume chiffré, secrets présents ou absents, paiement et appels, tableau de bord,
# mises à jour du système, alertes par e-mail (envoi en échec : en rouge, avec la commande
# d'essai). Ne change rien. Sans secret : peut être lancé sans terminal.
#
#   sudo deploy/etat.sh
set -uo pipefail
export LC_ALL=C.UTF-8

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "$here" || exit 1
[ $# -eq 0 ] || {
	printf 'usage: etat.sh\n' >&2
	exit 2
}
if [ "$(id -u)" != 0 ]; then
	printf 'erreur: à lancer en root : sudo deploy/etat.sh\n' >&2
	exit 1
fi
# shellcheck disable=SC2034 # lue par commun.sh : aucun jeton n'est lu
jeton_preprod=sans
# shellcheck source=deploy/commun.sh
. ./commun.sh
# shellcheck source=deploy/annonce.sh
. ./annonce.sh

titre() { printf '\n%s\n' "$1"; }

printf 'Shhdrop : %s, %s\n' "$SHH_DOMAIN" "$(date '+%d/%m/%Y %H:%M')"
# État du serveur en une ligne, le même que dans les e-mails (courriel.sh, rectangle 2).
# shellcheck source=deploy/courriel.sh
. ./courriel.sh
printf 'État : %s\n' "$(courriel_etat_ligne)"
if [ "$preprod" = 1 ]; then
	echo "Mode : PRÉPRODUCTION (le public ne voit que la page de maintenance)"
else
	echo "Mode : production (site public)"
fi

titre "Version"
case $cur in
preprod:*) echo "  en service : préproduction, commit ${cur#preprod:}" ;;
sha256:*) echo "  en service : web-v${cur_v:-?}, commit ${cur_c:-?}" ;;
*) echo "  aucune version installée" ;;
esac
case $prev in
preprod:*) echo "  précédente : préproduction, commit ${prev#preprod:}" ;;
sha256:*) echo "  précédente : web-v${prev_v:-?}, commit ${prev_c:-?}" ;;
esac

titre "Volume chiffré ($SHH_DATA_ROOT)"
volume=0
if mountpoint -q "$SHH_DATA_ROOT"; then
	volume=1
	src=$(findmnt -no SOURCE -T "$SHH_DATA_ROOT" 2>/dev/null)
	if grep -qx crypt <<<"$(lsblk -s -n -o TYPE "$src" 2>/dev/null)"; then
		echo "  ouvert (chiffré, $src)"
	else
		echo "  monté, mais pas reconnu comme chiffré ($src)"
	fi
	if [ -e "$SHH_DATA_ROOT/retour/versions" ]; then
		echo "  COPIE DES BASES RESTÉE dans $SHH_DATA_ROOT/retour (installation interrompue ou retour arrière en échec) : relance deploy.sh ; elle est effacée dès qu'une mise à jour réussit"
	fi
else
	echo "  FERMÉ : le site est arrêté. L'ouvrir (README §5) :"
	echo "    sudo $here/deverrouiller.sh"
fi

titre "Maintenance programmée (deploy/maintenance.sh)"
if [ "$volume" = 1 ]; then
	echo "  $(annonce_etat "$SHH_DATA_ROOT/data/maintenance" "$(date +%s)" "$(annonce_demarrage)")"
else
	echo "  illisible : volume fermé"
fi

titre "Conteneurs"
if ! command -v docker >/dev/null 2>&1; then
	echo "  docker introuvable"
elif etat_valide "$cur"; then
	dc "$cur" ps -a --format '  {{.Service}}\t{{.Status}}' 2>/dev/null | sort || echo "  illisibles (docker compose ps)"
	n=$(dc "$cur" ps -q 2>/dev/null | grep -c . || true)
	[ "$n" -gt 0 ] || echo "  aucun conteneur en marche"
else
	echo "  aucune version installée"
fi

titre "Certificat HTTPS"
# Début et fin lus sur le certificat servi. Le site prend des certificats de 6 jours (Caddyfile,
# profil « shortlived » de Let's Encrypt), que Caddy renouvelle seul vers 2 jours restants : il
# reste donc normalement 2 à 6 jours. Mêmes seuils que l'alerte (alerte.sh) et la sonde
# (sonde.yml) : moins de 36 h pour un certificat court, moins de 21 jours pour un certificat de
# 90 jours (si l'on y revient) : le renouvellement aurait déjà dû se faire.
cert=$(timeout 10 openssl s_client -connect 127.0.0.1:443 -servername "$SHH_DOMAIN" </dev/null 2>/dev/null |
	openssl x509 -noout -startdate -enddate 2>/dev/null)
debut=$(sed -n 's/^notBefore=//p' <<<"$cert")
fin=$(sed -n 's/^notAfter=//p' <<<"$cert")
if [ -n "$debut" ] && [ -n "$fin" ] && debut_s=$(date -d "$debut" +%s 2>/dev/null) && fin_s=$(date -d "$fin" +%s 2>/dev/null); then
	reste=$((fin_s - $(date +%s)))
	duree=$(((fin_s - debut_s + 43200) / 86400))
	avis=""
	seuil=$((21 * 86400))
	[ "$duree" -gt 10 ] || seuil=$((36 * 3600))
	[ "$reste" -ge "$seuil" ] || avis="  ← À SURVEILLER : le renouvellement aurait dû se faire (README, « Hébergeur et certificat »)"
	echo "  expire le $(date -d "$fin" '+%d/%m/%Y') (dans $((reste / 86400)) jours ; certificat de $duree jours, renouvelé seul par Caddy)$avis"
else
	echo "  illisible (Caddy arrêté, ou port 443 fermé)"
fi

titre "Disque"
# (Volume fermé : les deux lignes sont celles de /, gardées une fois.)
df -h --output=target,size,used,avail,pcent / "$SHH_DATA_ROOT" 2>/dev/null | uniq | sed 's/^/  /'

titre "Secrets (valeurs jamais affichées)"
volume_secrets=0
if [ "$volume" = 1 ] && [ -d "$secrets" ] && [ ! -L "$secrets" ] && [ "$(stat -c '%u:%g %a' "$secrets")" = "0:65532 750" ]; then
	volume_secrets=1
fi
liste_secrets "$volume_secrets"
echo "  enregistrer un secret : sudo deploy/secret.sh <nom>, dans ta propre fenêtre SSH"

titre "Fonctions"
if [ "$paiement" = 1 ]; then
	m="réel"
	[ "$essai" = 0 ] || m="ESSAI (bac à sable d'OxaPay, base d'essai)"
	p="aucun (clé OxaPay absente : aucune vente, « Bientôt »)"
	[ "$avec_oxapay" = 0 ] || p=OxaPay
	echo "  paiement : activé, $m ; prestataire : $p"
else
	echo "  paiement : désactivé"
fi
if [ "$appels" = 1 ]; then
	if [ "$paiement" = 1 ]; then echo "  appels : activés (gratuits 2 min, sans limite avec Plus ou Pro)"; else echo "  appels : activés (gratuits 2 min seulement, paiement fermé)"; fi
	# Relais vérifié en direct (5 décembre) : requête STUN sur l'adresse de la machine, comme
	# deploy.sh (adresse_relais, commun.sh : jamais 127.0.0.1, que le pare-feu du relais lui
	# interdit). Les ports vus d'Internet (3478 UDP et TCP, 49160 à 49999 UDP) ne se vérifient que
	# de l'extérieur.
	if command -v docker >/dev/null 2>&1 && etat_valide "$cur" && img=$(ref_image "$cur"); then
		ip_relais=$(adresse_relais)
		if [ -z "$ip_relais" ]; then
			echo "  relais des appels : non vérifié, adresse de la machine introuvable (README §14 : SHH_TURN_IP)"
		elif docker run --rm --network host --read-only --cap-drop ALL --security-opt no-new-privileges:true \
			--log-driver none --entrypoint /shhcheck "$img" stun "$ip_relais:3478" >/dev/null 2>&1; then
			echo "  relais des appels : répond sur $ip_relais:3478 (adresse de la machine)"
		else
			echo "  relais des appels : NE RÉPOND PAS sur $ip_relais:3478 (README §14 : SHH_TURN_IP derrière un routeur, ports du pare-feu)"
		fi
	fi
	# Ce que le site annonce aux pages de salon (/api/status) : la 1.0.6 fermait les appels sans
	# paiement, relais en marche.
	if st=$(site "https://$SHH_DOMAIN/api/status" 2>/dev/null); then
		case $st in
		*'"appels":"ok"'*) echo "  appels annoncés par le site : ouverts" ;;
		*'"appels":'*) echo "  appels annoncés par le site : FERMÉS (/api/status) alors que SHH_APPELS=1" ;;
		*) echo "  appels annoncés par le site : non vérifié (réponse illisible$([ "$preprod" = 0 ] || echo " : barrière de préproduction"))" ;;
		esac
	else
		echo "  appels annoncés par le site : non vérifié (site injoignable)"
	fi
else
	echo "  appels : désactivés (SHH_APPELS=0)"
fi
[ "$comptes" = 1 ] && echo "  compte par passkey : activé" || echo "  compte par passkey : désactivé"
if [ -n "${SHH_ADMIN_LISTEN:-}" ]; then
	echo "  tableau de bord : activé ($SHH_ADMIN_LISTEN, par tunnel SSH)"
else
	echo "  tableau de bord : désactivé (sudo deploy/admin-jeton.sh pour l'activer)"
fi

titre "Mises à jour du système"
if command -v apt-get >/dev/null 2>&1; then
	if inst=$(apt-get -s -o Debug::NoLocking=1 upgrade 2>/dev/null); then
		n=$(grep -c '^Inst ' <<<"$inst" || true)
		ns=$(grep '^Inst ' <<<"$inst" | grep -ci security || true)
		echo "  en attente : $n, dont $ns de sécurité (installées seules chaque nuit par unattended-upgrades)"
	else
		echo "  illisibles : apt en échec (sudo apt-get -s upgrade pour voir la cause)"
	fi
else
	echo "  apt-get introuvable"
fi
if [ -e /var/run/reboot-required ]; then
	echo "  REDÉMARRAGE DEMANDÉ par une mise à jour : à faire à un moment calme ; ensuite, volume à rouvrir (README §5)"
else
	echo "  aucun redémarrage demandé"
fi

titre "Alertes par e-mail"
if [ -z "${SHH_ALERTE_A:-}" ]; then
	echo "  AUCUNE alerte envoyée : SHH_ALERTE_A absente de deploy/.env (README §4)"
else
	# envoi-echec (courriel.sh) : envoi raté depuis… ; en rouge dans un terminal.
	if txt=$(courriel_etat "${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}" "$(cd .. && pwd)"); then
		echo "  destinataire : posé ; aucun envoi en échec noté"
	elif [ -t 1 ]; then
		printf '\033[1;31m  %s\033[0m\n' "${txt//$'\n'/$'\n'  }"
	else
		printf '  %s\n' "${txt//$'\n'/$'\n'  }"
	fi
	[ -r /etc/shhdrop/alerte_smtp_mdp ] || echo "  mot de passe d'envoi absent (/etc/shhdrop/alerte_smtp_mdp) : AUCUNE alerte ne part"
fi
