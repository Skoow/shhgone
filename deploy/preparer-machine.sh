#!/usr/bin/env bash
# Prépare la machine (README §1) : pose les réglages système que deploy.sh vérifie et refuse
# d'installer sans eux (décision du propriétaire du 6 décembre, campagne d'essais, n° 36 ;
# ADMIN-16). Idempotent : un réglage déjà en place n'est pas touché ; relancer ne change rien.
#
#   sudo deploy/preparer-machine.sh
#
# Liste d'abord ce qui manque, demande « o/N », puis applique et dit ce qu'il a fait. Aucun
# secret : rien n'est lu, demandé ni écrit qui ouvre quoi que ce soit. Ne touche pas au pare-feu
# (règles d'entrée), aux paquets à installer, ni au volume chiffré : ils restent à faire à la main
# (README §1, §2), et le contrôle de fin dit ce qui manque encore.
#
# SSH : un fichier /etc/ssh/sshd_config.d/10-shhdrop.conf est posé puis sshd rechargé après
# « sshd -t ». Avant de fermer cette fenêtre, vérifier depuis une DEUXIÈME session que la
# connexion par clé marche encore.
set -euo pipefail
export LC_ALL=C.UTF-8

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
die() {
	printf 'erreur: %s\n' "$*" >&2
	exit 1
}
[ $# -eq 0 ] || die "usage: sudo deploy/preparer-machine.sh"
[ "$(id -u)" = 0 ] || die "à lancer en root : sudo deploy/preparer-machine.sh"
# shellcheck source=deploy/journaux.sh
. "$here/journaux.sh"

SYSCTL=/etc/sysctl.d/60-shhdrop.conf
JOURNALD=/etc/systemd/journald.conf.d/60-shhdrop.conf
SSHD=/etc/ssh/sshd_config.d/10-shhdrop.conf
CONNTRACK=/etc/modules-load.d/shhdrop-conntrack.conf
TMPFILES=/etc/tmpfiles.d/00-shhdrop-connexions.conf

sysctl_voulu='net.ipv4.ip_unprivileged_port_start=80
kernel.core_pattern=|/bin/false
net.netfilter.nf_conntrack_tcp_timeout_established=1800
net.netfilter.nf_conntrack_max=524288
net.ipv4.tcp_syncookies=1
net.core.rmem_max=7500000
net.core.wmem_max=7500000'
journald_voulu='[Journal]
Storage=volatile
MaxRetentionSec=1h
MaxFileSec=15min'
sshd_voulu='LogLevel QUIET
PasswordAuthentication no
KbdInteractiveAuthentication no
X11Forwarding no'

# Chaque étape : manque_<x> (vrai s'il manque quelque chose) et poser_<x> ; libellé dans etapes.
meme() { [ -f "$1" ] && [ "$(cat "$1")" = "$2" ]; }

manque_sysctl() { ! meme "$SYSCTL" "$sysctl_voulu" || ! meme "$CONNTRACK" nf_conntrack; }
poser_sysctl() {
	printf '%s\n' "$sysctl_voulu" >"$SYSCTL"
	printf 'nf_conntrack\n' >"$CONNTRACK"
	modprobe nf_conntrack 2>/dev/null || true
	sysctl --system >/dev/null
}

manque_apport() {
	[ -e /etc/default/apport ] || systemctl list-unit-files apport.service >/dev/null 2>&1 || return 1
	[ "$(systemctl is-enabled apport.service 2>/dev/null || true)" != masked ] ||
		{ [ -f /etc/default/apport ] && ! grep -qx 'enabled=0' /etc/default/apport; }
}
poser_apport() {
	systemctl mask apport.service apport-autoreport.path apport-autoreport.service apport-forward.socket >/dev/null 2>&1 || true
	if [ -f /etc/default/apport ]; then
		sed -i 's/^enabled=.*/enabled=0/' /etc/default/apport
		grep -qx 'enabled=0' /etc/default/apport || printf 'enabled=0\n' >>/etc/default/apport
	fi
	sysctl --system >/dev/null
}

manque_docker() { ! grep -qE '"log-driver"[[:space:]]*:[[:space:]]*"none"' /etc/docker/daemon.json 2>/dev/null; }
poser_docker() {
	# Un daemon.json avec d'autres réglages n'est jamais réécrit : il se corrige à la main.
	if [ -s /etc/docker/daemon.json ]; then
		echo "  /etc/docker/daemon.json a déjà d'autres réglages : y ajouter \"log-driver\": \"none\" à la main, puis systemctl restart docker"
		return 0
	fi
	install -d -m 0755 /etc/docker
	printf '{ "log-driver": "none" }\n' >/etc/docker/daemon.json
	systemctl restart docker 2>/dev/null || true
}

syslogs() { dpkg-query -W -f='${Status} ${Package}\n' rsyslog syslog-ng 2>/dev/null | awk '/ installed /{print $4}'; }
manque_syslog() { [ -n "$(syslogs)" ] || compgen -G '/var/log/auth.log*' >/dev/null || compgen -G '/var/log/syslog*' >/dev/null; }
poser_syslog() {
	local p
	p=$(syslogs)
	# shellcheck disable=SC2086 # liste de noms de paquets
	[ -z "$p" ] || DEBIAN_FRONTEND=noninteractive apt-get purge -y $p >/dev/null
	rm -f /var/log/auth.log* /var/log/syslog* /var/log/kern.log* /var/log/ufw.log* /var/log/messages*
}

manque_journald() { ! meme "$JOURNALD" "$journald_voulu" || compgen -G '/var/log/journal/*' >/dev/null; }
poser_journald() {
	install -d -m 0755 "${JOURNALD%/*}"
	printf '%s\n' "$journald_voulu" >"$JOURNALD"
	systemctl restart systemd-journald
	rm -rf /var/log/journal/*
}

# cle_presente [racine] : une clé SSH est autorisée pour root ou pour un compte de personne.
cle_presente() {
	local uid h
	while IFS=: read -r _ _ uid _ _ h _; do
		[ "$uid" = 0 ] || { [ "$uid" -ge 1000 ] && [ "$uid" -lt 65534 ]; } || continue
		if grep -qE '^[^#]*(ssh-|ecdsa-|sk-)[a-z0-9@.-]+ AAAA' "${1:-}$h/.ssh/authorized_keys" 2>/dev/null; then return 0; fi
	done <"${1:-}/etc/passwd"
	return 1
}
manque_sshd() { ! meme "$SSHD" "$sshd_voulu"; }
poser_sshd() {
	local avant=
	if ! cle_presente ""; then
		echo "  aucune clé dans ~/.ssh/authorized_keys : mots de passe SSH laissés en place (sinon, plus aucun accès). Pose ta clé, puis relance."
		return 0
	fi
	[ -f "$SSHD" ] && avant=$(cat "$SSHD")
	install -d -m 0755 "${SSHD%/*}"
	printf '%s\n' "$sshd_voulu" >"$SSHD"
	if ! PATH=$PATH:/usr/sbin sshd -t; then
		# Configuration refusée : on remet l'état d'avant, rien n'est rechargé.
		if [ -n "$avant" ]; then printf '%s\n' "$avant" >"$SSHD"; else rm -f "$SSHD"; fi
		echo "  sshd -t refuse la configuration : rien n'a été changé pour SSH"
		return 0
	fi
	systemctl reload ssh 2>/dev/null || systemctl reload sshd
	echo "  SSH rechargé : vérifiez MAINTENANT depuis une deuxième fenêtre que la connexion par clé marche."
}

manque_ufw() { command -v ufw >/dev/null 2>&1 && ! grep -qx 'LOGLEVEL=off' /etc/ufw/ufw.conf 2>/dev/null; }
poser_ufw() { ufw logging off >/dev/null; }

manque_registres() {
	local f
	meme "$TMPFILES" "$(cat "$here/systemd/00-shhdrop-connexions.conf")" || return 0
	[ ! -e /etc/logrotate.d/wtmp ] && [ ! -e /etc/logrotate.d/btmp ] || return 0
	for f in /var/log/wtmp /var/log/btmp /var/log/lastlog; do
		[ ! -e "$f" ] || [ "$(readlink "$f")" = /dev/null ] || return 0
	done
	return 1
}
poser_registres() {
	install -m 0644 "$here/systemd/00-shhdrop-connexions.conf" /etc/tmpfiles.d/
	systemd-tmpfiles --create "$TMPFILES"
	rm -f /etc/logrotate.d/wtmp /etc/logrotate.d/btmp /var/log/wtmp.1 /var/log/btmp.1
}

manque_swap() { [ "$(wc -l </proc/swaps)" -gt 1 ] || grep -qE '^[^#].*[[:space:]]swap[[:space:]]' /etc/fstab; }
poser_swap() {
	swapoff -a
	sed -i -E 's/^([^#].*[[:space:]]swap[[:space:]].*)$/# \1  # retiré par preparer-machine.sh (spec §22)/' /etc/fstab
}

manque_ntp() { [ "$(timedatectl show -p NTP --value 2>/dev/null || echo no)" != yes ]; }
poser_ntp() { timedatectl set-ntp true; }

etapes=(
	"sysctl:Caddy non root, vidages mémoire coupés, suivi des connexions à 30 min et 524 288 au plus, cookies SYN, tampons UDP ($SYSCTL)"
	"apport:apport masqué (il réécrit kernel.core_pattern au démarrage)"
	"docker:Docker sans journal par défaut (/etc/docker/daemon.json)"
	"syslog:aucun syslog sur le disque (rsyslog ou syslog-ng retiré, anciens fichiers effacés)"
	"journald:journald en mémoire, une heure au plus ($JOURNALD)"
	"sshd:sshd silencieux, sans mot de passe ($SSHD)"
	"ufw:pare-feu sans journal (ufw logging off)"
	"registres:registres des connexions vers /dev/null (wtmp, btmp, lastlog)"
	"swap:pas de mémoire d'échange (swapoff, /etc/fstab)"
	"ntp:heure synchronisée (NTP)"
)

a_faire=()
echo "Réglages de la machine (README §1) :"
for e in "${etapes[@]}"; do
	id=${e%%:*}
	if ( "manque_$id" ); then
		a_faire+=("$id")
		printf '  à poser   %s\n' "${e#*:}"
	else
		printf '  en place  %s\n' "${e#*:}"
	fi
done

if [ "${#a_faire[@]}" -eq 0 ]; then
	echo "Rien à changer."
else
	printf 'Appliquer ces %d réglages ? [o/N] ' "${#a_faire[@]}"
	rep=
	read -r rep || true
	if [[ $rep =~ ^[oOyY]$ ]]; then
		for id in "${a_faire[@]}"; do
			printf '%s… ' "$id"
			"poser_$id"
			if ( "manque_$id" ); then echo "PAS FAIT : à finir à la main"; else echo "fait"; fi
		done
	else
		echo "Rien n'a été changé."
	fi
fi

# Contrôle de fin : le même que deploy.sh (journaux.sh) ; dit ce qui manque encore.
echo
sshd_t=absent
if command -v sshd >/dev/null 2>&1 || [ -x /usr/sbin/sshd ]; then
	sshd_t=$(PATH=$PATH:/usr/sbin sshd -T 2>/dev/null) || sshd_t=
fi
if pbs=$(controle_journaux "" "$sshd_t"); then
	echo "Journaux de la machine : conformes."
else
	echo "Encore à faire à la main (README §1) :"
	printf '%s\n' "$pbs"
fi
echo "Restent à faire à la main : pare-feu (README §1), paquets sqlite3, age et curl, mises à jour automatiques sans redémarrage, volume chiffré (§2)."
echo "Le minuteur de purge du journal et la surveillance sont posés par deploy.sh (installer-surveillance.sh)."
