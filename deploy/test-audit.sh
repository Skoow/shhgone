#!/usr/bin/env bash
# Banc d'essai de l'enregistrement des commandes (auditd en mémoire ; conception
# 2026-12-08-alertes-urgence §8 bis) : deploy/audit.rules et sa pose par
# deploy/installer-surveillance.sh sur un faux système (SHH_SURV_RACINE), toutes les commandes
# simulées (apt-get, systemctl, auditctl, augenrules). Aucun réseau, rien n'est touché sur la
# machine (make lint-deploy).
set -euo pipefail
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
echec=0
ko() {
	printf 'ÉCHEC : %s\n' "$*" >&2
	echec=1
}
R=$here/audit.rules
[ -f "$R" ] || {
	echo "test-audit : deploy/audit.rules absent" >&2
	exit 1
}

# --- regles : deploy/audit.rules ----------------------------------------------------------------
lignes=$(grep -vE '^[[:space:]]*(#|$)' "$R")
[ "$(head -n 1 <<<"$lignes")" = "-D" ] || ko "regles : -D n'est pas en premier"
[ "$(sed -n 2p <<<"$lignes")" = "-b 8192" ] || ko "regles : -b 8192 n'est pas en deuxième"
[ "$(sed -n 3p <<<"$lignes")" = "-f 1" ] || ko "regles : -f 1 n'est pas en troisième"
[ "$(tail -n 1 <<<"$lignes")" = "-e 2" ] || ko "regles : -e 2 n'est pas en dernier"
[ "$(grep -c '^-e ' <<<"$lignes")" = 1 ] || ko "regles : -e plusieurs fois"
for t in USER_LOGIN USER_AUTH USER_ACCT CRED_ACQ CRED_DISP CRED_REFR USER_START USER_END USER_ERR LOGIN; do
	grep -qxF -- "-a never,exclude -F msgtype=$t" <<<"$lignes" || ko "regles : message $t (adresse IP) non exclu"
done
for a in b64 b32; do
	grep -qxF -- "-a always,exit -F arch=$a -S execve -F key=commande" <<<"$lignes" || ko "regles : execve $a non enregistré"
	n_toujours=$(grep -nxF -- "-a always,exit -F arch=$a -S execve -F key=commande" <<<"$lignes" | cut -d: -f1 | head -n 1)
	for e in /usr/bin/docker /usr/bin/containerd-shim-runc-v2; do
		n=$(grep -nxF -- "-a never,exit -F arch=$a -S execve -F exe=$e" <<<"$lignes" | cut -d: -f1 | head -n 1)
		if [ -z "$n" ]; then ko "regles : bruit de $e ($a) non exclu"; elif [ -n "$n_toujours" ] && [ "$n" -gt "$n_toujours" ]; then
			ko "regles : exclusion de $e ($a) après la règle execve (sans effet)"
		fi
	done
done
for w in /opt/shhdrop/deploy/.env /srv/shhdrop/secrets /etc/shhdrop /etc/shadow /etc/sudoers /etc/sudoers.d /etc/ssh /root/.ssh; do
	grep -qxF -- "-w $w -p rwa -k sensible" <<<"$lignes" || ko "regles : $w non surveillé"
done
# Aucun piège dans le dépôt : ni nom de piège possible (pieges.sh), ni clé « piege » (ajoutés à
# l'installation, depuis /etc/shhdrop/pieges).
for n in $(sed -n '/^CANDIDATS=(/,/^)/p' "$here/pieges.sh" | grep -o '|[^|]*|' | tr -d '|'); do
	! grep -qF -- "$n" "$R" || ko "regles : nom de piège « $n » dans deploy/audit.rules"
done
! grep -qE -- '-k piege|key=piege|/etc/shhdrop/pieges' "$R" || ko "regles : piège ou liste des pièges dans deploy/audit.rules"

# --- installer-surveillance.sh à blanc ----------------------------------------------------------
depot=$work/depot
mkdir -p "$depot/deploy"
cp "$here/installer-surveillance.sh" "$here/audit.rules" "$depot/deploy/"
cp -r "$here/systemd" "$depot/deploy/"
s=$work/s
mkdir -p "$s/etc/pam.d" "$s/etc/ssh" "$s/etc/shhdrop" "$s/root/.ssh" "$s/home/debian/.ssh" "$s/proc/sys/kernel/random" "$s/usr/sbin"
printf 'session required pam_env.so\n' >"$s/etc/pam.d/sshd"
printf 'UsePAM yes\n' >"$s/etc/ssh/sshd_config"
printf 'root:x:0:0:root:/root:/bin/bash\ndebian:x:1000:1000::/home/debian:/bin/bash\nnobody:x:65534:65534::/nonexistent:/usr/sbin/nologin\n' >"$s/etc/passwd"
printf 'ssh-ed25519 AAAA proprietaire\n' >"$s/root/.ssh/authorized_keys"
printf 'ssh-ed25519 AAAA debian\n' >"$s/home/debian/.ssh/authorized_keys"
printf '/root/env.bak\n/opt/sauvegarde-cles.tar\n' >"$s/etc/shhdrop/pieges"
printf 'boot-1\n' >"$s/proc/sys/kernel/random/boot_id"

# Simulateurs : chaque appel noté dans $work/appels ; modes dans $work/<mode>.
cat >"$work/sim" <<EOF
#!/usr/bin/env bash
w=$work
s=$s
nom=\$1
shift
printf '%s %s\n' "\$nom" "\$*" >>"\$w/appels"
mode() { cat "\$w/\$1" 2>/dev/null || echo "\$2"; }
case "\$nom \$*" in
"apt "*auditd*)
	# auditd ne doit jamais démarrer avec sa configuration d'origine (journal sur le disque).
	if [ -x "\$s/usr/sbin/policy-rc.d" ]; then echo bloque >"\$w/policy-pendant"; else echo libre >"\$w/policy-pendant"; fi
	: >"\$w/auditd-installe" ;;
"auditctl -s") printf 'enabled %s\nfailure 1\npid %s\n' "\$(mode enabled 0)" "\$(mode pid 0)" ;;
"auditctl -l") cat "\$w/chargees" 2>/dev/null || echo "No rules" ;;
"augenrules --load")
	cp "\$s/etc/audit/rules.d/shhdrop.rules" "\$w/chargees"
	grep -q '^-e 2\$' "\$w/chargees" && echo 2 >"\$w/enabled" ;;
"systemctl is-active"*auditd*) [ "\$(mode pid 0)" != 0 ] ;;
"systemctl is-"*) exit 1 ;;
"systemctl enable --now auditd.service") echo 4242 >"\$w/pid"; [ -f "\$s/etc/audit/rules.d/shhdrop.rules" ] && "\$0" augenrules --load ;;
esac
exit 0
EOF
chmod +x "$work/sim"
for c in apt systemctl auditctl augenrules sshd; do
	printf '#!/usr/bin/env bash\nexec %s %s "$@"\n' "$work/sim" "$c" >"$work/$c"
	chmod +x "$work/$c"
done
# auditctl « présent » seulement après l'installation du paquet.
printf '#!/usr/bin/env bash\n[ -e %s/auditd-installe ] || exit 127\nexec %s auditctl "$@"\n' "$work" "$work/sim" >"$work/auditctl"
surv() { # <nom> : installation sur le faux système ; sortie dans $work/<nom>.out et .err, code dans $code
	: >"$work/appels"
	code=0
	SHH_SURV_RACINE=$s SHH_SURV_SYSTEMCTL="$work/systemctl" SHH_SURV_SSHD="$work/sshd" SHH_SURV_APT="$work/apt" SHH_SURV_AIDE=true \
		SHH_SURV_AUDITCTL="$work/auditctl" SHH_SURV_AUGENRULES="$work/augenrules" SHH_DATA_ROOT=/srv/donnees \
		"$depot/deploy/installer-surveillance.sh" >"$work/$1.out" 2>"$work/$1.err" || code=$?
}
appele() { grep -qF -- "$1" "$work/appels"; }

# installation : paquet posé sans démarrer auditd (policy-rc.d), configuration en mémoire, règles.
surv pose
[ "$code" = 0 ] || ko "pose : code $code ($(cat "$work/pose.err"))"
appele "apt install -y --no-install-recommends auditd" || ko "pose : paquet auditd non installé"
[ "$(cat "$work/policy-pendant" 2>/dev/null)" = bloque ] || ko "pose : auditd libre de démarrer pendant l'installation du paquet (journal sur le disque)"
[ ! -e "$s/usr/sbin/policy-rc.d" ] || ko "pose : policy-rc.d laissé après l'installation"
conf=$s/etc/audit/auditd.conf
grep -qxF 'log_file = /run/shhdrop-audit/audit.log' "$conf" || ko "pose : log_file absent de auditd.conf"
grep -qxF 'max_log_file_action = ROTATE' "$conf" || ko "pose : max_log_file_action"
grep -qxF 'max_log_file = 8' "$conf" || ko "pose : max_log_file"
grep -qxF 'num_logs = 4' "$conf" || ko "pose : num_logs"
# Place restante : jamais de suspension (admin_space_left plus petit que l'espace libre du tmpfs).
grep -qxF 'admin_space_left_action = ROTATE' "$conf" || ko "pose : admin_space_left_action (auditd suspendu quand le tmpfs se remplit)"
if grep -rqF '/var/log/audit' "$s/etc"; then ko "pose : un chemin sous /var/log/audit (disque) : $(grep -rlF '/var/log/audit' "$s/etc")"; fi
montage=$s/etc/systemd/system/'run-shhdrop\x2daudit.mount'
grep -qxF 'Where=/run/shhdrop-audit' "$montage" || ko "pose : unité de montage absente"
grep -qxF 'Type=tmpfs' "$montage" || ko "pose : montage pas en tmpfs"
grep -q '^Options=.*size=64M' "$montage" || ko "pose : tmpfs non borné à 64 Mo"
grep -qxF 'RequiresMountsFor=/run/shhdrop-audit' "$s/etc/systemd/system/auditd.service.d/shhdrop.conf" || ko "pose : auditd non lié au montage"
appele "systemctl mask --now systemd-journald-audit.socket" || ko "pose : copie des évènements d'audit dans journald non coupée"
regles=$s/etc/audit/rules.d/shhdrop.rules
[ "$(stat -c %a "$regles" 2>/dev/null)" = 600 ] || ko "pose : règles en $(stat -c %a "$regles" 2>/dev/null)"
grep -qxF -- "-w $depot/deploy/.env -p rwa -k sensible" "$regles" || ko "pose : deploy/.env de la copie non surveillé"
grep -qxF -- "-w /srv/donnees/secrets -p rwa -k sensible" "$regles" || ko "pose : secrets du volume non surveillés"
! grep -qF '/opt/shhdrop/' "$regles" || ko "pose : /opt/shhdrop en dur dans les règles"
grep -qxF -- "-w /home/debian/.ssh/authorized_keys -p rwa -k sensible" "$regles" || ko "pose : authorized_keys de debian non surveillé"
grep -qxF -- "-w /root/env.bak -p rwa -k piege" "$regles" || ko "pose : piège n°1 non surveillé"
grep -qxF -- "-w /opt/sauvegarde-cles.tar -p rwa -k piege" "$regles" || ko "pose : piège n°2 non surveillé"
grep -- '-k piege' "$regles" | grep -qvE -- '-k piege$' && ko "pose : clé d'audit d'un piège avec autre chose que « piege »"
[ "$(grep -vE '^[[:space:]]*(#|$)' "$regles" | tail -n 1)" = "-e 2" ] || ko "pose : -e 2 n'est pas la dernière règle posée"
appele "augenrules --load" || ko "pose : règles non chargées"
appele "systemctl enable --now auditd.service" || ko "pose : auditd non lancé"
if grep -qE 'id_ed25519|env\.bak|sauvegarde-cles' "$work/pose.out" "$work/pose.err"; then ko "pose : chemin d'un piège affiché"; fi

# identiques : règles chargées = voulues (forme de « auditctl -l » : dossier en dir=, clé en
# key=) → rien n'est rechargé.
sed -E -e '/^[[:space:]]*(#|$)/d; /^-(D|b|f|e) /d; /^-D$/d' \
	-e 's#^-w (/etc/ssh|/etc/sudoers\.d|/root/\.ssh|/etc/shhdrop) -p rwa -k sensible$#-a always,exit -F dir=\1/ -F perm=rwa -F key=sensible#' \
	-e 's#^-a never,exclude#-a exclude,never#' "$regles" >"$work/chargees"
surv identiques
[ "$code" = 0 ] || ko "identiques : code $code"
! appele "augenrules" || ko "identiques : règles rechargées sans changement"
! grep -qi audit "$work/identiques.out" || ko "identiques : bavard : $(cat "$work/identiques.out")"

# regles_verrouillees : nouvelles règles (un piège en plus), règles chargées verrouillées (-e 2) :
# fichier réécrit, rien de chargé, message, pas un échec ; noté pour le bilan (boot_id).
printf '/root/env.bak\n/opt/sauvegarde-cles.tar\n/etc/shhdrop.env.bak\n' >"$s/etc/shhdrop/pieges"
echo 2 >"$work/enabled"
surv verrouillees
[ "$code" = 0 ] || ko "regles_verrouillees : code $code ($(cat "$work/verrouillees.err"))"
! appele "augenrules" || ko "regles_verrouillees : chargement tenté malgré le verrou"
grep -qF "nouvelles règles d'audit au prochain redémarrage" "$work/verrouillees.out" || ko "regles_verrouillees : message absent"
grep -qxF -- "-w /etc/shhdrop.env.bak -p rwa -k piege" "$regles" || ko "regles_verrouillees : fichier des règles non réécrit"
[ "$(cat "$s/var/lib/shhdrop-audit/en-attente" 2>/dev/null)" = boot-1 ] || ko "regles_verrouillees : attente non notée pour le bilan"
grep -qE 'shhdrop\.env\.bak' "$work/verrouillees.out" "$work/verrouillees.err" && ko "regles_verrouillees : chemin d'un piège affiché"
# Pas encore verrouillées : chargées (augenrules --load), attente effacée.
echo 1 >"$work/enabled"
surv deverrouillees
appele "augenrules --load" || ko "regles_non_verrouillees : règles non chargées"
[ ! -e "$s/var/lib/shhdrop-audit/en-attente" ] || ko "regles_non_verrouillees : attente gardée"
[ "$code" = 0 ] || ko "regles_non_verrouillees : code $code"

# auditd arrêté (pid 0) : relancé.
echo 0 >"$work/pid"
surv arrete
appele "systemctl enable --now auditd.service" || ko "arrete : auditd non relancé"

# Ancien journal d'audit sur le disque (auditd d'avant) : signalé.
mkdir -p "$s/var/log/audit" && printf 'type=USER_LOGIN addr=192.0.2.1\n' >"$s/var/log/audit/audit.log"
surv disque
grep -qF '/var/log/audit' "$work/disque.err" || ko "disque : ancien journal d'audit sur le disque non signalé"
[ "$code" = 1 ] || ko "disque : code $code"

[ "$echec" = 0 ] && printf 'test-audit : ok\n'
exit "$echec"
