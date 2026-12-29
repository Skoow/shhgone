#!/usr/bin/env bash
# Installe et tient à jour la surveillance de la machine (README, « Intégrité du serveur ») ;
# lancé en root par deploy.sh et preprod.sh (commun.sh, preflight), à chaque installation, sans
# rien à taper ni aucun secret. Idempotent : ne change que ce qui diffère, et le dit.
#
#   1. AIDE (paquet Debian, sans ses recommandations) ; le contrôle quotidien d'aide-common, s'il
#      est là, est masqué (il couvrirait tout /etc avec sa propre base : doublon bruyant) ;
#   2. unités systemd de deploy/systemd : alerte (toutes les 15 min), purge du journal (tous les
#      quarts d'heure), intégrité (chaque nuit), actions du tableau de bord (chaque minute,
#      D42-72), envoi des comptes supprimés (chaque minute, si la sauvegarde est installée,
#      D42-114), surveillance des pièges (service activé ; lancé seulement si la liste
#      /etc/shhdrop/pieges existe, relancé si son unité change ; paquet inotify-tools), avec le
#      chemin de cette copie du dépôt ;
#   3. alerte à chaque connexion SSH : ligne pam_exec « optional » dans /etc/pam.d/sshd, et
#      « user_readenv=1 » retiré (l'environnement d'un compte ne doit pas atteindre un
#      programme lancé en root par PAM) ;
#   4. SFTP et scp coupés : ligne « Subsystem sftp » mise en commentaire dans la configuration de
#      sshd, après « sshd -t » (sinon remise telle quelle), puis rechargement de sshd (les
#      sessions ouvertes ne sont pas coupées ; la connexion SSH par clé et les tunnels -L restent) ;
#   5. auditd (conception 2026-12-08 §8 bis) : commandes et fichiers sensibles enregistrés dans un
#      journal en mémoire (tmpfs /run/shhdrop-audit, 8 × 32 Mo), jamais sur le disque ; règles de
#      deploy/audit.rules (+ pièges de la liste, + authorized_keys) chargées ; volume monté : règles
#      de deploy/audit-volume.rules puis verrou (-e 2), comme deverrouiller.sh ; déjà verrouillées
#      et différentes, elles attendent le prochain redémarrage (dit, pas un échec).
#
# Code 0 : tout est en place ; 1 : un point n'a pas pu être posé (dit sur la sortie d'erreur) :
# deploy.sh continue (une panne du miroir Debian ne doit pas bloquer un correctif), l'intégrité
# de la nuit et le bilan du lundi le disent.
#
# Essais (deploy/test-integrite.sh) : SHH_SURV_RACINE (préfixe des fichiers de /etc),
# SHH_SURV_SYSTEMCTL, SHH_SURV_SSHD, SHH_SURV_APT, SHH_SURV_AIDE, SHH_SURV_AUDITCTL,
# SHH_SURV_AUGENRULES, SHH_SURV_MOUNTPOINT (commandes de remplacement), SHH_ALERTE_ETAT (dossier du
# drapeau couper-volontaire) ; deploy/test-audit.sh pour auditd.
set -uo pipefail
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
depot=$(cd "$here/.." && pwd)
r=${SHH_SURV_RACINE:-}
# Lancé à la main : SHH_DATA_ROOT vient de deploy/.env.
if [ -f "$here/.env" ]; then
	# shellcheck source=deploy/lire-env.sh
	. "$here/lire-env.sh"
	lire_env "$here/.env" 0 || {
		printf 'surveillance : deploy/.env refusé (voir ci-dessus)\n' >&2
		exit 1
	}
fi
systemctl_=${SHH_SURV_SYSTEMCTL:-systemctl}
sshd_=${SHH_SURV_SSHD:-$(command -v sshd || echo /usr/sbin/sshd)}
apt_=${SHH_SURV_APT:-apt-get}
aide_=${SHH_SURV_AIDE:-aide}
ko=0
pb() {
	printf 'surveillance : %s\n' "$*" >&2
	ko=1
}

# 1. AIDE.
if ! command -v "$aide_" >/dev/null 2>&1; then
	echo "surveillance : installation d'AIDE (paquet aide)"
	DEBIAN_FRONTEND=noninteractive "$apt_" install -y --no-install-recommends aide >/dev/null ||
		pb "AIDE non installé (apt-get install aide) : l'intégrité ne sera pas vérifiée"
fi
# Outils du bilan du lundi (alerte.sh) et du tableau de bord (entretien.sh, dependances.sh,
# D42-71) : jq (réponses de GitHub et d'OSV, état d'entretien), dig (DNSSEC, CAA,
# SPF, DKIM, DMARC) ; des pièges (pieges.sh) : inotifywait. Paquets Debian.
manque=()
command -v jq >/dev/null 2>&1 || manque+=(jq)
command -v dig >/dev/null 2>&1 || manque+=(bind9-dnsutils)
command -v inotifywait >/dev/null 2>&1 || manque+=(inotify-tools)
if [ ${#manque[@]} -gt 0 ]; then
	echo "surveillance : installation de ${manque[*]} (bilan du lundi, pièges)"
	DEBIAN_FRONTEND=noninteractive "$apt_" install -y --no-install-recommends "${manque[@]}" >/dev/null ||
		pb "${manque[*]} non installé(s) : le bilan du lundi le dira"
fi
for u in dailyaidecheck.timer dailyaidecheck.service; do
	if [ -e "$r/lib/systemd/system/$u" ] || [ -e "$r/usr/lib/systemd/system/$u" ]; then
		[ -L "$r/etc/systemd/system/$u" ] || "$systemctl_" mask --now "$u" >/dev/null 2>&1 || true
	fi
done

# 2. Unités systemd (chemin de cette copie du dépôt) ; envoi des comptes supprimés seulement là où
# la sauvegarde quotidienne est installée (README §12.4).
recharger=0
pieges_change=0
actives=()
unites=(shhdrop-alerte.service shhdrop-alerte.timer shhdrop-journal.service shhdrop-journal.timer
	shhdrop-integrite.service shhdrop-integrite.timer shhdrop-action.service shhdrop-action.timer
	shhdrop-pieges.service)
if [ -e "$r/etc/systemd/system/shhdrop-sauvegarde.timer" ]; then
	unites+=(shhdrop-supprimes.service shhdrop-supprimes.timer)
fi
for u in "${unites[@]}"; do
	neuf=$(sed "s#/opt/shhdrop/#$depot/#g" "$here/systemd/$u") || {
		pb "deploy/systemd/$u illisible"
		continue
	}
	f=$r/etc/systemd/system/$u
	if [ "$(cat "$f" 2>/dev/null)" != "$neuf" ]; then
		if mkdir -p "${f%/*}" && printf '%s\n' "$neuf" >"$f.neuf" && chmod 0644 "$f.neuf" && mv -f "$f.neuf" "$f"; then
			echo "surveillance : unité $u posée"
			recharger=1
			[ "$u" != shhdrop-pieges.service ] || pieges_change=1
		else
			pb "$u : écriture impossible"
		fi
	fi
	case $u in *.timer) actives+=("$u") ;; esac
done
if [ "$recharger" = 1 ]; then "$systemctl_" daemon-reload || pb "systemctl daemon-reload"; fi
# Site coupé volontairement (urgence.sh couper : drapeau couper-volontaire) : le minuteur des
# actions du tableau de bord reste arrêté et désactivé ; urgence.sh remettre le relance (M1).
coupe=${SHH_ALERTE_ETAT:-$r/var/lib/shhdrop-alerte}/couper-volontaire
for u in "${actives[@]}"; do
	if [ "$u" = shhdrop-action.timer ] && [ -f "$coupe" ]; then
		echo "surveillance : minuteur $u laissé arrêté (site coupé volontairement ; urgence.sh remettre le relance)"
		continue
	fi
	"$systemctl_" is-enabled --quiet "$u" 2>/dev/null && "$systemctl_" is-active --quiet "$u" 2>/dev/null && continue
	if "$systemctl_" enable --now "$u" >/dev/null 2>&1; then
		echo "surveillance : minuteur $u activé"
	else
		pb "$u : activation impossible"
	fi
done
# Pièges : service activé (démarrage de la machine) ; lancé, ou relancé si son unité a changé,
# seulement si la liste existe (sinon ConditionPathExists le laisse arrêté).
u=shhdrop-pieges.service
"$systemctl_" is-enabled --quiet "$u" 2>/dev/null || "$systemctl_" enable "$u" >/dev/null 2>&1 || pb "$u : activation impossible"
if [ -f "$r/etc/shhdrop/pieges" ]; then
	if [ "$pieges_change" = 1 ]; then
		"$systemctl_" restart "$u" >/dev/null 2>&1 || pb "$u : relance impossible"
	elif ! "$systemctl_" is-active --quiet "$u" 2>/dev/null; then
		if "$systemctl_" start "$u" >/dev/null 2>&1; then
			echo "surveillance : pièges surveillés de nouveau ($u)"
		else
			pb "$u : lancement impossible"
		fi
	fi
fi

# 3. PAM : alerte de connexion SSH.
pam=$r/etc/pam.d/sshd
ligne="session optional pam_exec.so quiet type=open_session /bin/bash -p $depot/deploy/ssh-connexion.sh"
if [ -f "$pam" ]; then
	avant=$(cat "$pam")
	apres=$(grep -vE 'ssh-connexion\.sh|^# Alerte de connexion SSH \(Shhdrop' "$pam" | sed -E 's/[[:space:]]+user_readenv=1([[:space:]]|$)/\1/')
	apres+=$'\n'"# Alerte de connexion SSH (Shhdrop, deploy/installer-surveillance.sh) : optional, ne bloque jamais."$'\n'"$ligne"
	if [ "$avant" != "$apres" ]; then
		if printf '%s\n' "$apres" >"$pam.neuf" && chmod --reference="$pam" "$pam.neuf" && mv -f "$pam.neuf" "$pam"; then
			echo "surveillance : alerte de connexion SSH posée dans /etc/pam.d/sshd"
		else
			pb "/etc/pam.d/sshd : écriture impossible"
		fi
	fi
else
	pb "/etc/pam.d/sshd absent : alerte de connexion SSH non posée"
fi

# 4. SFTP coupé.
sauve=$(mktemp -d)
prc="" prc_garde=0
# rendre_policy : policy-rc.d (point 5) remis comme avant, même si le script est arrêté en route.
rendre_policy() {
	[ -n "$prc" ] || return 0
	if [ "$prc_garde" = 1 ]; then cp -p "$sauve/policy-rc.d" "$prc"; else rm -f -- "$prc"; fi
	prc=""
}
trap 'rendre_policy; rm -rf -- "$sauve"' EXIT
change=0
for f in "$r/etc/ssh/sshd_config" "$r"/etc/ssh/sshd_config.d/*.conf; do
	[ -f "$f" ] || continue
	grep -qiE '^[[:space:]]*Subsystem[[:space:]]+sftp([[:space:]]|$)' "$f" || continue
	n=$(printf '%s' "$f" | sha256sum | cut -c1-16)
	cp -p "$f" "$sauve/$n" && printf '%s\n' "$f" >>"$sauve/liste"
	sed -i -E 's/^([[:space:]]*[Ss][Uu][Bb][Ss][Yy][Ss][Tt][Ee][Mm][[:space:]]+sftp([[:space:]].*)?)$/# Retiré par Shhdrop (SFTP et scp coupés, README « Intégrité du serveur ») : \1/' "$f"
	change=1
done
if [ "$change" = 1 ]; then
	if "$sshd_" -t >/dev/null 2>&1; then
		if "$systemctl_" try-reload-or-restart ssh.service >/dev/null 2>&1 ||
			"$systemctl_" try-reload-or-restart sshd.service >/dev/null 2>&1; then
			echo "surveillance : SFTP et scp coupés (Subsystem sftp retiré de la configuration de sshd)"
		else
			pb "sshd non rechargé : SFTP et scp restent ouverts jusqu'à « systemctl reload ssh »"
		fi
	else
		while IFS= read -r f; do
			cp -p "$sauve/$(printf '%s' "$f" | sha256sum | cut -c1-16)" "$f"
		done <"$sauve/liste"
		pb "sshd -t refuse la configuration sans SFTP : remise telle quelle, SFTP reste ouvert"
	fi
fi

# 5. auditd en mémoire (conception 2026-12-08 §8 bis) : chaque commande et chaque ouverture d'un
# fichier sensible, journal dans un tmpfs (/run/shhdrop-audit), jamais sur le disque.
# Taille (A13, vague finale du 8 décembre) : AUDIT_FICHIERS fichiers de AUDIT_FICHIER_MO Mo
# (256 Mo) ; tmpfs d'un fichier de plus (marge : jamais plein avant la rotation ; la mémoire
# n'est prise qu'à mesure que le journal se remplit). Nos minuteurs écrivaient ~46 Mio par jour
# (mesure de l'exercice) : 32 Mo tenaient moins d'un jour. Réglable ici (commit signé).
#   - paquet auditd installé sans le laisser démarrer avec sa configuration d'origine (journal dans
#     /var/log/audit, sur le disque) : policy-rc.d le temps de l'installation ;
#   - auditd.conf, montage tmpfs, auditd lié au montage ; copie des évènements dans journald coupée
#     (systemd-journald-audit.socket masqué : le journal en mémoire n'est pas noyé) ;
#   - règles de deploy/audit.rules (+ pièges de la liste, clé « piege », avant les fichiers
#     sensibles ; + authorized_keys des comptes) dans /etc/audit/rules.d/shhdrop.rules (0600),
#     chargées au démarrage sans verrou ; celles du volume chiffré et le verrou (-e 2) dans
#     /etc/audit/shhdrop-volume.rules (0600), posées après le montage (deverrouiller.sh, ou ici si le
#     volume est monté). Non verrouillées : chargées (augenrules) ; déjà verrouillées et différentes :
#     écrites pour le prochain démarrage, dit (pas un échec), noté pour le bilan du lundi
#     (/var/lib/shhdrop-audit/en-attente : boot_id du démarrage en cours) ;
#   - /etc/audit/audit.rules (chemins des pièges), réécrit en 0640 par augenrules à chaque
#     démarrage d'auditd : remis en 0600 juste après (ExecStartPost).
auditctl_=${SHH_SURV_AUDITCTL:-auditctl}
augenrules_=${SHH_SURV_AUGENRULES:-augenrules}
mountpoint_=${SHH_SURV_MOUNTPOINT:-mountpoint}
# Laissé par une installation d'auditd coupée net (courant) : plus aucun service ne serait relancé
# par une mise à jour du système.
if grep -qsxF '# Shhdrop : aucun service lancé pendant cette installation.' "$r/usr/sbin/policy-rc.d"; then
	rm -f -- "$r/usr/sbin/policy-rc.d"
	echo "surveillance : policy-rc.d d'une installation interrompue retiré"
fi
if ! "$auditctl_" -v >/dev/null 2>&1; then
	echo "surveillance : installation d'auditd (enregistrement des commandes, en mémoire)"
	prc=$r/usr/sbin/policy-rc.d
	if [ -e "$prc" ]; then cp -p "$prc" "$sauve/policy-rc.d" && prc_garde=1; fi
	if mkdir -p "${prc%/*}" && printf '#!/bin/sh\n# Shhdrop : aucun service lancé pendant cette installation.\nexit 101\n' >"$prc" && chmod 0755 "$prc"; then
		DEBIAN_FRONTEND=noninteractive "$apt_" install -y --no-install-recommends auditd >/dev/null ||
			pb "auditd non installé (apt-get install auditd) : commandes non enregistrées"
	else
		pb "policy-rc.d impossible à poser : auditd non installé (il démarrerait avec un journal sur le disque)"
	fi
	rendre_policy
fi
if [ ! -r "$here/audit.rules" ]; then
	pb "deploy/audit.rules illisible : règles d'audit non posées"
elif "$auditctl_" -v >/dev/null 2>&1; then
	audit_change=0
	AUDIT_FICHIERS=8 AUDIT_FICHIER_MO=32
	audit_tmpfs_mo=$(((AUDIT_FICHIERS + 1) * AUDIT_FICHIER_MO))
	# ecrire_si_change <fichier> <droits> <contenu> : 0 si écrit, 1 si identique, 2 en échec.
	ecrire_si_change() {
		[ "$(cat "$1" 2>/dev/null)" != "$3" ] || return 1
		if mkdir -p "${1%/*}" && printf '%s\n' "$3" >"$1.neuf" && chmod "$2" "$1.neuf" && mv -f "$1.neuf" "$1"; then return 0; fi
		rm -f -- "$1.neuf"
		return 2
	}
	c=0
	log_avant=$(grep -E '^[[:space:]]*log_file[[:space:]]*=' "$r/etc/audit/auditd.conf" 2>/dev/null || true)
	ecrire_si_change "$r/etc/audit/auditd.conf" 0640 "# Posé par Shhdrop (deploy/installer-surveillance.sh ; conception 2026-12-08 §8 bis) : journal
# d'audit en mémoire seulement (tmpfs /run/shhdrop-audit, $audit_tmpfs_mo Mo), jamais sur le disque ;
# $AUDIT_FICHIERS fichiers de $AUDIT_FICHIER_MO Mo au plus, le plus ancien remplacé. Places restantes sous l'espace
# libre du tmpfs : jamais de suspension.
local_events = yes
write_logs = yes
log_file = /run/shhdrop-audit/audit.log
log_group = root
log_format = ENRICHED
flush = INCREMENTAL_ASYNC
freq = 50
max_log_file = $AUDIT_FICHIER_MO
num_logs = $AUDIT_FICHIERS
max_log_file_action = ROTATE
priority_boost = 4
name_format = NONE
space_left = 16
space_left_action = SYSLOG
admin_space_left = 8
admin_space_left_action = ROTATE
disk_full_action = ROTATE
disk_error_action = SYSLOG
verify_email = no
action_mail_acct = root" || c=$?
	case $c in 0) audit_change=1 ;; 2) pb "/etc/audit/auditd.conf : écriture impossible" ;; esac
	recharger=0
	c=0
	ecrire_si_change "$r/etc/systemd/system/run-shhdrop\\x2daudit.mount" 0644 "# Journal d'audit en mémoire (Shhdrop, deploy/installer-surveillance.sh) : tmpfs borné, jamais le disque.
[Unit]
Description=Journal d'audit en mémoire (Shhgone)
DefaultDependencies=no
Conflicts=umount.target
Before=local-fs.target umount.target auditd.service

[Mount]
What=tmpfs
Where=/run/shhdrop-audit
Type=tmpfs
Options=size=${audit_tmpfs_mo}M,mode=0700,nosuid,nodev,noexec

[Install]
WantedBy=local-fs.target" || c=$?
	montage_change=0
	case $c in 0) recharger=1 montage_change=1 ;; 2) pb "unité de montage du journal d'audit : écriture impossible" ;; esac
	c=0
	ecrire_si_change "$r/etc/systemd/system/auditd.service.d/shhdrop.conf" 0644 "# Shhdrop : le journal d'audit est dans le tmpfs /run/shhdrop-audit (jamais sur le disque).
# /etc/audit/audit.rules (chemins des pièges) réécrit en 0640 par augenrules (ExecStartPost
# d'auditd), et sa copie .prev : remis en 0600 juste après (les ExecStartPost d'un ajout passent après ceux de l'unité).
[Unit]
RequiresMountsFor=/run/shhdrop-audit

[Service]
ExecStartPost=-/bin/chmod 0600 /etc/audit/audit.rules /etc/audit/audit.rules.prev" || c=$?
	case $c in 0) recharger=1 ;; 2) pb "auditd.service.d/shhdrop.conf : écriture impossible" ;; esac
	if [ "$recharger" = 1 ]; then "$systemctl_" daemon-reload || pb "systemctl daemon-reload"; fi
	# Taille changée, tmpfs déjà monté (auditd y écrit) : remonté avec les nouvelles options, sans
	# le démonter (« reload » d'une unité de montage) ; sinon la taille n'aurait changé qu'au
	# prochain redémarrage.
	if [ "$montage_change" = 1 ] && "$mountpoint_" -q "$r/run/shhdrop-audit" >/dev/null 2>&1; then
		"$systemctl_" reload 'run-shhdrop\x2daudit.mount' >/dev/null 2>&1 ||
			pb "journal d'audit : tmpfs non agrandi (systemctl reload 'run-shhdrop\\x2daudit.mount')"
	fi
	"$systemctl_" is-enabled --quiet 'run-shhdrop\x2daudit.mount' 2>/dev/null && "$systemctl_" is-active --quiet 'run-shhdrop\x2daudit.mount' 2>/dev/null ||
		"$systemctl_" enable --now 'run-shhdrop\x2daudit.mount' >/dev/null 2>&1 || pb "montage du journal d'audit en mémoire impossible"
	[ -L "$r/etc/systemd/system/systemd-journald-audit.socket" ] ||
		"$systemctl_" mask --now systemd-journald-audit.socket >/dev/null 2>&1 || pb "systemd-journald-audit.socket : masquage impossible"

	# Règles voulues : celles du dépôt, chemins de cette machine ; les pièges avant les fichiers
	# sensibles (la première règle qui correspond l'emporte : un piège dans /root/.ssh sort
	# « piege »), puis l'authorized_keys de chaque compte ; sans doublon (auditctl s'arrête sur
	# « Rule exists »). Un piège au chemin refusé ici est signalé par son numéro, jamais son chemin.
	audit_pieges=()
	audit_cles=()
	if [ -f "$r/etc/shhdrop/pieges" ]; then
		k=0
		while IFS= read -r p || [ -n "$p" ]; do
			k=$((k + 1))
			[ -n "$p" ] || continue
			if [[ $p =~ ^/[A-Za-z0-9._/-]+$ ]]; then
				audit_pieges+=("-w $p -p rwa -k piege")
			else
				pb "piège n°$k : chemin refusé pour auditd (lettres, chiffres, « . _ - / » seulement), son ouverture n'est pas enregistrée"
			fi
		done <"$r/etc/shhdrop/pieges"
	fi
	while IFS=: read -r _ _ uid _ _ h _; do
		[[ $uid =~ ^[0-9]+$ ]] && [ -n "$h" ] && [ "$h" != / ] || continue
		[ "$uid" = 0 ] || { [ "$uid" -ge 1000 ] && [ "$uid" -lt 65534 ]; } || continue
		for f in "$h/.ssh/authorized_keys" "$h/.ssh/authorized_keys2"; do
			[[ $f =~ ^/[A-Za-z0-9._/-]+$ ]] && [ -f "$r$f" ] && audit_cles+=("-w $f -p rwa -k sensible")
		done
	done <"$r/etc/passwd"
	donnees_audit=${SHH_DATA_ROOT:-/srv/shhdrop}
	chemins_machine() { # entrée → sortie : /opt/shhdrop/ et /srv/shhdrop/ de cette machine
		local l
		while IFS= read -r l || [ -n "$l" ]; do
			l=${l//\/opt\/shhdrop\//$depot/}
			l=${l//\/srv\/shhdrop\//${donnees_audit%/}/}
			printf '%s\n' "$l"
		done
	}
	voulues=$(
		p=0
		while IFS= read -r l || [ -n "$l" ]; do
			if [ "$p" = 0 ] && [[ $l == "-w "* ]]; then
				p=1
				for e in "${audit_pieges[@]}"; do printf '%s\n' "$e"; done
			fi
			# Bruit des robots SSH : exclusion d'un programme de sshd absent de cette machine
			# retirée (auditctl la refuserait ; règles chargées ≠ voulues).
			if [[ $l =~ -F\ exe=(/usr/sbin/sshd|/usr/lib/openssh/[a-z-]+)\  ]] && [ ! -e "$r${BASH_REMATCH[1]}" ]; then continue; fi
			printf '%s\n' "$l"
		done <"$here/audit.rules"
		[ "$p" = 1 ] || for e in "${audit_pieges[@]}"; do printf '%s\n' "$e"; done
		for e in "${audit_cles[@]}"; do printf '%s\n' "$e"; done
	)
	voulues=$(chemins_machine <<<"$voulues" | awk '/^[[:space:]]*(#|$)/ || !vu[$0]++')
	regles=$r/etc/audit/rules.d/shhdrop.rules
	volume_regles=/etc/audit/shhdrop-volume.rules
	c=0
	ecrire_si_change "$regles" 0600 "$voulues" || c=$?
	[ "$c" != 2 ] || pb "/etc/audit/rules.d/shhdrop.rules : écriture impossible"
	c=0
	if [ -r "$here/audit-volume.rules" ]; then
		ecrire_si_change "$r$volume_regles" 0600 "$(chemins_machine <"$here/audit-volume.rules")" || c=$?
	else
		c=2
	fi
	[ "$c" != 2 ] || pb "$volume_regles : écriture impossible (deploy/audit-volume.rules lisible ?)"
	# canon : règles (fichier ou « auditctl -l ») ramenées à une forme comparable, une par ligne,
	# triées : options de contrôle (-D, -b, -f, -e, -c) retirées ; -w et dir=/path= → chemin= (sans « / »
	# final) ; -p → perm= ; -k → key= ; « -a liste,action » dans l'ordre alphabétique ; auid non
	# posé (unset, -1, 4294967295) → auid=unset.
	canon() {
		awk '
		/^[[:space:]]*(#|$)/ || $0 == "No rules" {next}
		$1 == "-D" || $1 == "-b" || $1 == "-f" || $1 == "-e" || $1 == "-c" || $1 ~ /^--/ {next}
		{
			n = 0; split("", t); ch = 0
			for (i = 1; i <= NF; i++) {
				o = $i; v = $(i + 1)
				if (o == "-w") { sub(/\/$/, "", v); t[++n] = "chemin=" v; ch = 1; i++ }
				else if (o == "-p") { t[++n] = "perm=" v; i++ }
				else if (o == "-k") { t[++n] = "key=" v; i++ }
				else if (o == "-S") { t[++n] = "S=" v; i++ }
				else if (o == "-a") { split(v, a, ","); t[++n] = "a=" (a[1] < a[2] ? a[1] "," a[2] : a[2] "," a[1]); i++ }
				else if (o == "-F") {
					if (v ~ /^(dir|path)=/) { sub(/^(dir|path)=/, "", v); sub(/\/$/, "", v); v = "chemin=" v; ch = 1 }
					if (v ~ /^auid=(-1|4294967295)$/) v = "auid=unset"
					t[++n] = v; i++
				} else t[++n] = o
			}
			# Surveillance d une liste de chemins : « -a always,exit » est implicite pour -w.
			# Mots triés dans awk (tri par insertion : mawk sans asort), aucun processus par règle
			# (une longue liste ne doit pas prendre des minutes).
			m = 0; split("", u)
			for (j = 1; j <= n; j++) if (t[j] != "" && !(ch && t[j] == "a=always,exit")) {
				x = t[j]; k = ++m
				while (k > 1 && u[k - 1] > x) { u[k] = u[k - 1]; k-- }
				u[k] = x
			}
			s = ""
			for (j = 1; j <= m; j++) s = s u[j] " "
			print s
		}' | LC_ALL=C sort
	}
	audit_etat() { "$auditctl_" -s 2>/dev/null | awk '$1 == "enabled" {e = $2} $1 == "pid" {p = $2} END {print (e == "" ? "?" : e), (p == "" ? 0 : p)}'; }
	read -r a_enabled a_pid < <(audit_etat)
	attente=$r/var/lib/shhdrop-audit/en-attente
	if ! [[ $a_pid =~ ^[1-9][0-9]*$ ]]; then
		# auditd arrêté : lancé (il charge les règles à son démarrage, ExecStartPost=augenrules).
		if "$systemctl_" enable --now auditd.service >/dev/null 2>&1; then
			echo "surveillance : auditd lancé (commandes enregistrées en mémoire)"
		else
			pb "auditd : lancement impossible (systemctl status auditd)"
		fi
		read -r a_enabled a_pid < <(audit_etat)
	elif [ "$audit_change" = 1 ] && [ "$log_avant" != "log_file = /run/shhdrop-audit/audit.log" ]; then
		# Journal ailleurs (sur le disque ?) : un « reload » ne change pas de fichier ; « systemctl
		# restart » est refusé (RefuseManualStop d'auditd.service) : arrêté par signal, puis lancé.
		"$systemctl_" kill --signal=TERM auditd.service >/dev/null 2>&1 || pb "auditd : arrêt impossible"
		for _ in 1 2 3 4 5 6 7 8 9 10; do
			"$systemctl_" is-active --quiet auditd.service 2>/dev/null || break
			sleep 1
		done
		if "$systemctl_" start auditd.service >/dev/null 2>&1; then
			echo "surveillance : auditd relancé (journal en mémoire)"
		else
			pb "auditd : relance impossible (systemctl start auditd)"
		fi
		read -r a_enabled a_pid < <(audit_etat)
	elif [ "$audit_change" = 1 ]; then
		"$systemctl_" reload auditd.service >/dev/null 2>&1 || pb "auditd : configuration non relue (systemctl reload auditd)"
	fi
	# Volume monté : règles voulues = démarrage + volume (et verrou) ; sinon démarrage seulement.
	volume_monte=0
	if "$mountpoint_" -q "$donnees_audit" >/dev/null 2>&1; then volume_monte=1; fi
	# verrouiller : règles du volume puis -e 2 (comme deverrouiller.sh) ; 0 si verrouillées. auditctl
	# en échec (une règle refusée, -c continue) : chaque surveillance du volume est cherchée dans
	# « auditctl -l » ; absente : dit, et marque de ce démarrage pour l'URGENT d'alerte.sh.
	sans_volume=$r/var/lib/shhdrop-audit/sans-volume
	verrouiller() {
		local rc=0 w sans=0 l
		"$auditctl_" -R "$volume_regles" >/dev/null 2>&1 || rc=$?
		read -r a_enabled a_pid < <(audit_etat)
		[ "$a_enabled" = 2 ] || return 1
		if [ "$rc" != 0 ]; then
			# Liste lue en entier d'abord (grep -q sur un tube, sous pipefail : SIGPIPE = « absente »).
			l=$("$auditctl_" -l 2>/dev/null) || l=""
			while read -r w; do
				grep -qE -- "(-w |dir=|path=)${w%/}/?( |$)" <<<"$l" || sans=1
			done < <(awk '$1 == "-w" {print $2}' "$r$volume_regles" 2>/dev/null)
		fi
		if [ "$sans" = 1 ]; then
			pb "règles d'audit verrouillées SANS la surveillance des secrets du volume (auditctl -l) : alerte.sh le signale ; corrigé au prochain redémarrage"
			if mkdir -p "${sans_volume%/*}"; then cat "$r/proc/sys/kernel/random/boot_id" >"$sans_volume" 2>/dev/null || true; fi
			return 2
		fi
		rm -f -- "$sans_volume"
		return 0
	}
	if [ "$volume_monte" = 1 ]; then
		attendues=$(cat "$regles" "$r$volume_regles" 2>/dev/null | canon)
	else
		attendues=$(canon <"$regles")
	fi
	if [ "$attendues" = "$("$auditctl_" -l 2>/dev/null | canon)" ]; then
		rm -f -- "$attente"
		if [ "$a_enabled" != 2 ] && [ "$volume_monte" = 1 ]; then
			c=0
			verrouiller || c=$?
			[ "$c" != 1 ] || pb "règles d'audit non verrouillées (auditctl -R $volume_regles ; auditctl -s) : alerte.sh le signale"
		fi
	elif [ "$a_enabled" = 2 ]; then
		echo "surveillance : nouvelles règles d'audit au prochain redémarrage (règles en service verrouillées, -e 2)"
		b=$(cat "$r/proc/sys/kernel/random/boot_id" 2>/dev/null || true)
		if ! { mkdir -p "${attente%/*}" && chmod 0700 "${attente%/*}" && printf '%s\n' "$b" >"$attente"; }; then
			pb "attente des règles d'audit non notée"
		fi
	elif "$augenrules_" --load >/dev/null 2>&1; then
		rm -f -- "$attente"
		chmod 0600 "$r/etc/audit/audit.rules" 2>/dev/null || true
		if [ "$volume_monte" = 0 ]; then
			echo "surveillance : règles d'audit chargées ; verrouillées au déverrouillage du volume (deverrouiller.sh)"
		else
			c=0
			verrouiller || c=$?
			case $c in
			0) echo "surveillance : règles d'audit chargées et verrouillées" ;;
			1) pb "règles d'audit chargées mais non verrouillées (auditctl -R $volume_regles ; auditctl -s) : alerte.sh le signale" ;;
			esac
		fi
	else
		pb "règles d'audit non chargées (augenrules --load ; auditctl -s) : alerte.sh le signale"
	fi
	if [ -n "$(ls -A "$r/var/log/audit" 2>/dev/null)" ]; then
		pb "ancien journal d'audit sur le disque (/var/log/audit, peut contenir des adresses IP) : à effacer, rm -f /var/log/audit/*"
	fi
else
	pb "auditd absent : commandes non enregistrées (alerte.sh le signale)"
fi
exit "$ko"
