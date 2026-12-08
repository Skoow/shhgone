#!/usr/bin/env bash
# Après un redémarrage de la machine : déverrouille le volume chiffré, le monte avec les bonnes
# options, remet la version en service, puis affiche l'état (README §5 ; décision du propriétaire
# du 6 décembre, campagne d'essais, n° 36 ; ADMIN-16).
#
#   sudo deploy/deverrouiller.sh
#
# À lancer dans VOTRE propre fenêtre SSH, jamais dans une session partagée ni par un outil :
# la phrase de passe du volume est demandée par cryptsetup lui-même, au clavier, en saisie
# masquée. Ce script ne la lit pas, ne l'affiche pas, ne l'écrit nulle part et ne la passe à
# aucune commande. Sans terminal (tuyau, tâche planifiée), il refuse.
#
# Le volume est retrouvé par son UUID (un nom comme /dev/sdb peut changer d'un démarrage à
# l'autre) : SHH_VOLUME_UUID dans deploy/.env, sinon le seul volume LUKS de la machine (l'UUID
# trouvé est affiché, à recopier dans deploy/.env). Options de montage fixes :
# noatime,nodev,nosuid,noexec (une faute de frappe ne peut plus en oublier une).
# Idempotent : volume déjà ouvert ou déjà monté, l'étape est sautée.
set -euo pipefail
export LC_ALL=C.UTF-8

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "$here/.."
die() {
	printf 'erreur: %s\n' "$*" >&2
	exit 1
}
[ $# -eq 0 ] || die "usage: sudo deploy/deverrouiller.sh"
[ "$(id -u)" = 0 ] || die "à lancer en root : sudo deploy/deverrouiller.sh"
{ [ -t 0 ] && [ -t 1 ]; } || die "à lancer dans votre propre fenêtre SSH (terminal exigé : la phrase de passe se tape au clavier)"

# shellcheck source=deploy/lire-env.sh
. deploy/lire-env.sh
lire_env deploy/.env 0 || die "deploy/.env refusé (voir ci-dessus)"
racine=${SHH_DATA_ROOT:-/srv/shhdrop}
nom=shhdrop

uuid=${SHH_VOLUME_UUID:-}
if [ -z "$uuid" ]; then
	mapfile -t luks < <(blkid -t TYPE=crypto_LUKS -o value -s UUID 2>/dev/null || true)
	[ "${#luks[@]}" -eq 1 ] ||
		die "${#luks[@]} volumes LUKS trouvés : poser SHH_VOLUME_UUID=<UUID> dans deploy/.env (sudo blkid -t TYPE=crypto_LUKS)"
	uuid=${luks[0]}
	printf 'Volume LUKS trouvé : UUID %s. À noter dans deploy/.env : SHH_VOLUME_UUID=%s\n' "$uuid" "$uuid"
fi
[[ $uuid =~ ^[0-9a-fA-F-]{8,64}$ ]] || die "SHH_VOLUME_UUID invalide"
dev=/dev/disk/by-uuid/$uuid
[ -b "$dev" ] || die "aucun disque d'UUID $uuid (sudo blkid -t TYPE=crypto_LUKS)"

# 1. Ouvrir le volume (cryptsetup demande la phrase, saisie masquée).
if [ -b "/dev/mapper/$nom" ]; then
	echo "1. Volume déjà ouvert."
else
	echo "1. Ouverture du volume : tapez la phrase de passe (rien ne s'affiche), puis Entrée."
	cryptsetup open "$dev" "$nom" || die "volume non ouvert (phrase refusée ?) ; relancer sudo deploy/deverrouiller.sh"
fi

# 2. Monter avec les options exigées par deploy.sh (noatime) et le durcissement du README.
if mountpoint -q "$racine"; then
	echo "2. $racine déjà monté."
else
	install -d -m 0755 "$racine"
	mount -o noatime,nodev,nosuid,noexec "/dev/mapper/$nom" "$racine" || die "montage de $racine impossible"
	echo "2. $racine monté (noatime,nodev,nosuid,noexec)."
fi

# 2 bis. Enregistrement des commandes (auditd, conception 2026-12-08 §8 bis) : maintenant que le
#        volume est monté, surveillance de ses secrets puis verrou des règles (-e 2), depuis
#        /etc/audit/shhdrop-volume.rules (posé par installer-surveillance.sh). Déjà verrouillées :
#        rien. Échec : dit, sans arrêter la remise en service (alerte.sh envoie l'URGENT).
#        auditctl en échec (une règle refusée, « -c » continue) : chaque surveillance du volume est
#        cherchée dans « auditctl -l » ; absente : dit, et marque de ce démarrage (boot_id) pour
#        l'URGENT d'alerte.sh. Jamais d'arrêt du script (set -e) : la remise en service suit.
audit_volume=/etc/audit/shhdrop-volume.rules
audit_marque=/var/lib/shhdrop-audit/sans-volume
boot_id_fichier=/proc/sys/kernel/random/boot_id
verrouiller_audit() {
	local e rc=0 w manque=0 l ws=()
	[ -f "$audit_volume" ] || return 0
	e=$(auditctl -s 2>/dev/null | awk '$1 == "enabled" {print $2; exit}') || e=""
	if [ "$e" = 2 ]; then
		echo "2 bis. Enregistrement des commandes déjà verrouillé."
		return 0
	fi
	auditctl -R "$audit_volume" >/dev/null 2>&1 || rc=$?
	e=$(auditctl -s 2>/dev/null | awk '$1 == "enabled" {print $2; exit}') || e=""
	if [ "$e" != 2 ]; then
		echo "2 bis. ATTENTION : enregistrement des commandes NON verrouillé (sudo auditctl -s ; sudo deploy/installer-surveillance.sh)." >&2
		return 0
	fi
	if [ "$rc" != 0 ]; then
		l=$(auditctl -l 2>/dev/null) || l=""
		mapfile -t ws < <(awk '$1 == "-w" {print $2}' "$audit_volume" 2>/dev/null || true)
		for w in "${ws[@]}"; do
			grep -qE -- "(-w |dir=|path=)${w%/}/?( |$)" < <(printf '%s\n' "$l") || manque=1
		done
	fi
	if [ "$manque" = 1 ]; then
		echo "2 bis. ATTENTION : enregistrement des commandes verrouillé SANS la surveillance des secrets du volume (sudo auditctl -l) ; corrigé au prochain redémarrage. L'alerte le signale." >&2
		{ mkdir -p "${audit_marque%/*}" && cat "$boot_id_fichier" >"$audit_marque"; } 2>/dev/null || true
	else
		rm -f -- "$audit_marque"
		echo "2 bis. Enregistrement des commandes verrouillé (secrets du volume compris)."
	fi
}
verrouiller_audit

# site_garde_coupe : 0 si le site doit rester coupé : coupé volontairement (urgence.sh couper) ou
# compromission présumée notée (urgence.sh integrite). Le remettre : urgence.sh remettre.
site_garde_coupe() {
	local etat_alerte=${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}
	[ -f "$etat_alerte/couper-volontaire" ] || [ -f "$etat_alerte/compromission" ] ||
		[ -f "$racine/urgence/compromission" ]
}

# 3. Remettre la version en service (provenance et verrous revérifiés par deploy.sh), sauf site
#    coupé exprès ou compromission présumée notée.
if site_garde_coupe; then
	echo "3. Site NON remis en service : il a été coupé volontairement, ou une compromission présumée est notée (urgence.sh)."
	echo "   Pour le remettre, quand vous le décidez : sudo $PWD/deploy/urgence.sh remettre"
	exit 0
fi
[ -f deploy/.release ] || die "deploy/.release absent : aucune version installée (README §2)"
rel=$(cat deploy/.release)
echo "3. Remise en service de la version installée."
if [[ $rel == preprod:* ]]; then
	[ -f deploy/.release.commit ] || die "deploy/.release.commit absent (préproduction, README §15)"
	deploy/preprod.sh "$(cat deploy/.release.commit)"
else
	deploy/deploy.sh "$rel"
fi

# 4. État : maintenance « faite », conteneurs en bonne santé, certificat.
echo "4. État de la machine :"
deploy/etat.sh
