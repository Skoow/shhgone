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
# regles_c : « -c » avant toute règle : au démarrage (augenrules), une règle en erreur (piège
# disparu) n'arrête pas le chargement des suivantes (vérifié avec le vrai augenrules).
[ "$(sed -n 4p <<<"$lignes")" = "-c" ] || ko "regles_c : -c n'est pas la première règle après -D, -b, -f"
# Verrou (-e 2) et règles du volume chiffré : pas au démarrage (le volume n'est pas encore monté :
# une surveillance posée avant viserait le dossier vide sous le point de montage) ; ajoutés par
# deverrouiller.sh après le montage (deploy/audit-volume.rules).
! grep -q '^-e ' <<<"$lignes" || ko "regles : -e dans les règles du démarrage (verrou avant le montage du volume)"
! grep -qF /srv/shhdrop <<<"$lignes" || ko "regles : règle du volume dans les règles du démarrage"
grep -qF '64 Mo' "$R" && ko "regles : en-tête de deploy/audit.rules encore à 64 Mo (journal de 256 Mo)"
RV=$here/audit-volume.rules
lv=$(grep -vE '^[[:space:]]*(#|$)' "$RV" 2>/dev/null || true)
grep -qxF -- "-w /srv/shhdrop/secrets -p rwa -k sensible" <<<"$lv" || ko "regles_volume : secrets du volume non surveillés"
[ "$(head -n 1 <<<"$lv")" = "-c" ] || ko "regles_volume : -c n'est pas en premier (Rule exists arrêterait le chargement avant le verrou)"
[ "$(tail -n 1 <<<"$lv")" = "-e 2" ] || ko "regles_volume : -e 2 n'est pas en dernier"
[ "$(grep -c '^-e ' <<<"$lv")" = 1 ] || ko "regles_volume : -e plusieurs fois"
# CRYPTO_KEY_USER et CRYPTO_SESSION (sshd, champ addr=) : exclus aussi (A20, vague finale).
for t in USER_LOGIN USER_AUTH USER_ACCT CRED_ACQ CRED_DISP CRED_REFR USER_START USER_END USER_ERR LOGIN CRYPTO_KEY_USER CRYPTO_SESSION; do
	grep -qxF -- "-a never,exclude -F msgtype=$t" <<<"$lignes" || ko "regles : message $t (adresse IP) non exclu"
done
for a in b64 b32; do
	grep -qxF -- "-a always,exit -F arch=$a -S execve -F key=commande" <<<"$lignes" || ko "regles : execve $a non enregistré"
	n_toujours=$(grep -nxF -- "-a always,exit -F arch=$a -S execve -F key=commande" <<<"$lignes" | cut -d: -f1 | sed -n 1p)
	# Bruit des services seulement (auid non posé) : un « docker exec » lancé depuis une session reste
	# enregistré.
	for e in /usr/bin/docker /usr/bin/runc; do
		n=$(grep -nxF -- "-a never,exit -F arch=$a -S execve -F exe=$e -F auid=unset" <<<"$lignes" | cut -d: -f1 | sed -n 1p)
		if [ -z "$n" ]; then ko "regles : bruit de $e ($a) non exclu"; elif [ -n "$n_toujours" ] && [ "$n" -gt "$n_toujours" ]; then
			ko "regles : exclusion de $e ($a) après la règle execve (sans effet)"
		fi
	done
done
# Bruit des robots SSH (8 décembre) : lancement de sshd avant connexion (auid non posé) exclu,
# avant la règle des commandes ; rien d'autre de sshd.
for a in b64 b32; do
	n_toujours=$(grep -nxF -- "-a always,exit -F arch=$a -S execve -F key=commande" <<<"$lignes" | cut -d: -f1 | sed -n 1p)
	for e in /usr/sbin/sshd /usr/lib/openssh/sshd-session /usr/lib/openssh/sshd-auth; do
		n=$(grep -nxF -- "-a never,exit -F arch=$a -S execve -F exe=$e -F auid=unset" <<<"$lignes" | cut -d: -f1 | sed -n 1p)
		if [ -z "$n" ]; then ko "regles : bruit des robots SSH ($e, $a) non exclu"; elif [ "$n" -gt "${n_toujours:-0}" ]; then
			ko "regles : exclusion de $e ($a) après la règle execve (sans effet)"
		fi
	done
done
! grep -E -- '-F exe=' <<<"$lignes" | grep -cv -- '-F auid=unset$' >/dev/null || ko "regles : exclusion d'un programme lancé depuis une session (docker exec d'un intrus non enregistré)"
! grep -qF containerd-shim <<<"$lignes" || ko "regles : exclusion de containerd-shim (sans effet : exe est le nouveau programme)"
for w in /opt/shhdrop/deploy/.env /etc/shhdrop /etc/shadow /etc/sudoers /etc/sudoers.d /etc/ssh /root/.ssh; do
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
cp "$here/installer-surveillance.sh" "$here/lire-env.sh" "$here/audit.rules" "$here/audit-volume.rules" "$depot/deploy/"
cp -R "$here/systemd" "$depot/deploy/"
s=$work/s
mkdir -p "$s/etc/pam.d" "$s/etc/ssh" "$s/etc/shhdrop" "$s/root/.ssh" "$s/home/debian/.ssh" "$s/proc/sys/kernel/random" "$s/usr/sbin"
printf 'session required pam_env.so\n' >"$s/etc/pam.d/sshd"
printf 'UsePAM yes\n' >"$s/etc/ssh/sshd_config"
# Programmes de sshd de la fausse machine : sshd et sshd-session, pas sshd-auth.
mkdir -p "$s/usr/lib/openssh"
: >"$s/usr/sbin/sshd"
: >"$s/usr/lib/openssh/sshd-session"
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
"auditctl -s") [ "\$(mode s_echec non)" = non ] || exit 1; printf 'enabled %s\nfailure 1\npid %s\n' "\$(mode enabled 0)" "\$(mode pid 0)" ;;
"auditctl -l")
	cat "\$w/chargees" 2>/dev/null || echo "No rules"
	# gros : longue liste (grep -q s'arrête avant la fin : SIGPIPE pour auditctl).
	if [ "\$(mode gros non)" = oui ]; then seq 1 200000 | sed 's/^/-w \/x\//'; exit \$?; fi ;;
"auditctl -R "*)
	[ "\$(mode enabled 0)" != 2 ] || exit 1
	# r_partiel : la surveillance du volume refusée, le verrou posé quand même (-c) ; r_doublon :
	# une règle déjà là (code 1), tout de même chargée.
	if [ "\$(mode r_partiel non)" = oui ]; then echo 2 >"\$w/enabled"; exit 1; fi
	if [ "\$(mode r_doublon non)" = oui ]; then
		f=\$2
		[ -f "\$f" ] || f=\$s\$2
		grep -vE '^-(e|c)( |\$)' "\$f" >>"\$w/chargees"
		echo 2 >"\$w/enabled"
		exit 1
	fi
	f=\$2
	[ -f "\$f" ] || f=\$s\$2
	grep -vE '^-(e|c)( |\$)' "\$f" >>"\$w/chargees"
	if grep -q '^-e 2\$' "\$f"; then echo 2 >"\$w/enabled"; fi ;;
"augenrules --load")
	[ "\$(mode enabled 0)" != 2 ] || exit 1
	grep -v '^-e ' "\$s/etc/audit/rules.d/shhdrop.rules" >"\$w/chargees"
	echo 1 >"\$w/enabled" ;;
"mountpoint -q "*) [ "\$(mode monte oui)" = oui ] || exit 1 ;;
"systemctl kill --signal=TERM auditd.service") echo 0 >"\$w/pid" ;;
"systemctl start auditd.service") echo 4242 >"\$w/pid" ;;
"systemctl is-active"*auditd*) [ "\$(mode pid 0)" != 0 ] ;;
"systemctl is-"*) exit 1 ;;
"systemctl enable --now auditd.service") echo 4242 >"\$w/pid"; [ -f "\$s/etc/audit/rules.d/shhdrop.rules" ] && "\$0" augenrules --load ;;
esac
exit 0
EOF
chmod +x "$work/sim"
for c in apt systemctl auditctl augenrules sshd mountpoint; do
	printf '#!/usr/bin/env bash\nexec %s %s "$@"\n' "$work/sim" "$c" >"$work/$c"
	chmod +x "$work/$c"
done
# auditctl « présent » seulement après l'installation du paquet.
printf '#!/usr/bin/env bash\n[ -e %s/auditd-installe ] || exit 127\nexec %s auditctl "$@"\n' "$work" "$work/sim" >"$work/auditctl"
racine_env=/srv/donnees
surv() { # <nom> : installation sur le faux système ; sortie dans $work/<nom>.out et .err, code dans $code
	: >"$work/appels"
	code=0
	SHH_SURV_RACINE=$s SHH_SURV_SYSTEMCTL="$work/systemctl" SHH_SURV_SSHD="$work/sshd" SHH_SURV_APT="$work/apt" SHH_SURV_AIDE=true \
		SHH_SURV_AUDITCTL="$work/auditctl" SHH_SURV_AUGENRULES="$work/augenrules" SHH_SURV_MOUNTPOINT="$work/mountpoint" SHH_DATA_ROOT="$racine_env" \
		"$depot/deploy/installer-surveillance.sh" >"$work/$1.out" 2>"$work/$1.err" || code=$?
}
appele() { grep -qF -- "$1" "$work/appels"; }

# interrompu : arrêté pendant l'installation du paquet, policy-rc.d est remis comme avant ; laissé par
# une coupure nette, il est retiré au passage suivant (sinon plus aucun service relancé par apt).
prc=$s/usr/sbin/policy-rc.d
printf '#!/bin/sh\nexit 0\n' >"$prc"
cp "$work/apt" "$work/apt.sauve"
# shellcheck disable=SC2016 # développé par le faux apt
printf '#!/usr/bin/env bash\ncase "$*" in *auditd*) kill -TERM "$PPID"; sleep 1 ;; esac\n' >"$work/apt"
surv interrompu
[ "$code" != 0 ] || ko "interrompu : cas d'essai faux"
[ "$(cat "$prc" 2>/dev/null)" = $'#!/bin/sh\nexit 0' ] || ko "interrompu : policy-rc.d d'origine non remis"
mv "$work/apt.sauve" "$work/apt"
printf '#!/bin/sh\n# Shhdrop : aucun service lancé pendant cette installation.\nexit 101\n' >"$prc"

# installation : paquet posé sans démarrer auditd (policy-rc.d), configuration en mémoire, règles.
surv pose
[ "$code" = 0 ] || ko "pose : code $code ($(cat "$work/pose.err"))"
appele "apt install -y --no-install-recommends auditd" || ko "pose : paquet auditd non installé"
[ "$(cat "$work/policy-pendant" 2>/dev/null)" = bloque ] || ko "pose : auditd libre de démarrer pendant l'installation du paquet (journal sur le disque)"
[ ! -e "$s/usr/sbin/policy-rc.d" ] || ko "pose : policy-rc.d laissé après l'installation"
conf=$s/etc/audit/auditd.conf
grep -qxF 'log_file = /run/shhdrop-audit/audit.log' "$conf" || ko "pose : log_file absent de auditd.conf"
grep -qxF 'max_log_file_action = ROTATE' "$conf" || ko "pose : max_log_file_action"
# journal_256 (A13, vague finale) : 8 fichiers de 32 Mo (256 Mo) ; le bruit de nos minuteurs
# (~46 Mio par jour mesurés le 8 décembre) effaçait 32 Mo en moins d'un jour.
grep -qxF 'max_log_file = 32' "$conf" || ko "journal_256 : max_log_file"
grep -qxF 'num_logs = 8' "$conf" || ko "journal_256 : num_logs"
# Place restante : jamais de suspension (admin_space_left plus petit que l'espace libre du tmpfs).
grep -qxF 'admin_space_left_action = ROTATE' "$conf" || ko "pose : admin_space_left_action (auditd suspendu quand le tmpfs se remplit)"
if grep -rqF '/var/log/audit' "$s/etc"; then ko "pose : un chemin sous /var/log/audit (disque) : $(grep -rlF '/var/log/audit' "$s/etc")"; fi
montage=$s/etc/systemd/system/'run-shhdrop\x2daudit.mount'
grep -qxF 'Where=/run/shhdrop-audit' "$montage" || ko "pose : unité de montage absente"
grep -qxF 'Type=tmpfs' "$montage" || ko "pose : montage pas en tmpfs"
# journal_256 : tmpfs borné, plus grand que les 8 × 32 Mo du journal (marge : jamais plein avant
# la rotation).
taille=$(sed -nE 's/^Options=.*size=([0-9]+)M.*/\1/p' "$montage")
[ -n "$taille" ] && [ "$taille" -gt 256 ] && [ "$taille" -le 320 ] || ko "journal_256 : tmpfs de ${taille:-?} Mo (plus de 256, 320 au plus)"
grep -qxF 'RequiresMountsFor=/run/shhdrop-audit' "$s/etc/systemd/system/auditd.service.d/shhdrop.conf" || ko "pose : auditd non lié au montage"
# audit_rules_0600 : /etc/audit/audit.rules (chemins des pièges), réécrit en 0640 par augenrules à
# chaque démarrage d'auditd : remis en 0600 juste après (ExecStartPost, après celui d'auditd).
grep -qxF 'ExecStartPost=-/bin/chmod 0600 /etc/audit/audit.rules /etc/audit/audit.rules.prev' "$s/etc/systemd/system/auditd.service.d/shhdrop.conf" || ko "audit_rules_0600 : audit.rules pas remis en 0600 à chaque démarrage"
appele "systemctl mask --now systemd-journald-audit.socket" || ko "pose : copie des évènements d'audit dans journald non coupée"
regles=$s/etc/audit/rules.d/shhdrop.rules
[ "$(stat -c %a "$regles" 2>/dev/null)" = 600 ] || ko "pose : règles en $(stat -c %a "$regles" 2>/dev/null)"
grep -qxF -- "-w $depot/deploy/.env -p rwa -k sensible" "$regles" || ko "pose : deploy/.env de la copie non surveillé"
! grep -v '^#' "$regles" | grep -cF /srv/donnees >/dev/null || ko "pose : règle du volume dans les règles du démarrage"
# Bruit des robots SSH : exclusion gardée pour les programmes de sshd présents, retirée pour un absent.
grep -qxF -- "-a never,exit -F arch=b64 -S execve -F exe=/usr/sbin/sshd -F auid=unset" "$regles" || ko "robots_ssh : sshd non exclu"
grep -qxF -- "-a never,exit -F arch=b64 -S execve -F exe=/usr/lib/openssh/sshd-session -F auid=unset" "$regles" || ko "robots_ssh : sshd-session non exclu"
! grep -q "^-a .*exe=/usr/lib/openssh/sshd-auth" "$regles" || ko "robots_ssh : exclusion de sshd-auth, absent de la machine, gardée"
volume=$s/etc/audit/shhdrop-volume.rules
grep -qxF -- "-w /srv/donnees/secrets -p rwa -k sensible" "$volume" || ko "pose : secrets du volume non surveillés"
[ "$(grep -vE '^[[:space:]]*(#|$)' "$volume" | tail -n 1)" = "-e 2" ] || ko "pose : -e 2 n'est pas la dernière règle du volume"
[ "$(stat -c %a "$volume" 2>/dev/null)" = 600 ] || ko "pose : règles du volume en $(stat -c %a "$volume" 2>/dev/null)"
appele "auditctl -R /etc/audit/shhdrop-volume.rules" || ko "pose : volume monté, règles du volume non ajoutées ni verrouillées"
[ "$(cat "$work/enabled" 2>/dev/null)" = 2 ] || ko "pose : règles non verrouillées"
# pieges_avant_sensible : la première règle qui correspond l'emporte ; un piège dans /root/.ssh doit
# sortir « piege », pas « sensible ».
n_p=$(grep -n -- '-k piege$' "$regles" | tail -n 1 | cut -d: -f1)
n_s=$(grep -n -- '-k sensible$' "$regles" | sed -n 1p | cut -d: -f1)
[ -n "$n_p" ] && [ -n "$n_s" ] && [ "$n_p" -lt "$n_s" ] || ko "pieges_avant_sensible : règles des pièges après les fichiers sensibles"
! grep -qF '/opt/shhdrop/' "$regles" || ko "pose : /opt/shhdrop en dur dans les règles"
grep -qxF -- "-w /home/debian/.ssh/authorized_keys -p rwa -k sensible" "$regles" || ko "pose : authorized_keys de debian non surveillé"
grep -qxF -- "-w /root/env.bak -p rwa -k piege" "$regles" || ko "pose : piège n°1 non surveillé"
grep -qxF -- "-w /opt/sauvegarde-cles.tar -p rwa -k piege" "$regles" || ko "pose : piège n°2 non surveillé"
grep -- '-k piege' "$regles" | grep -cvE -- '-k piege$' >/dev/null && ko "pose : clé d'audit d'un piège avec autre chose que « piege »"
! grep -q '^-e ' "$regles" || ko "pose : -e dans les règles du démarrage"
[ "$(grep -vE '^[[:space:]]*(#|$)' "$regles" | sort | uniq -d)" = "" ] || ko "pose : règle en double (auditctl s'arrête, verrou jamais posé)"
appele "augenrules --load" || ko "pose : règles non chargées"
appele "systemctl enable --now auditd.service" || ko "pose : auditd non lancé"
if grep -qE 'id_ed25519|env\.bak|sauvegarde-cles' "$work/pose.out" "$work/pose.err"; then ko "pose : chemin d'un piège affiché"; fi

# journal_256_remontage : unité de montage changée (ancien tmpfs de 64 Mo en service) : le tmpfs
# est agrandi tout de suite (systemctl reload : remontage avec les nouvelles options, sans
# démonter : auditd y écrit), pas seulement au prochain redémarrage.
sed -i 's/size=[0-9]*M/size=64M/' "$montage"
surv remontage
appele "systemctl reload run-shhdrop\x2daudit.mount" || ko "journal_256_remontage : tmpfs non agrandi ($(grep -a mount "$work/appels" || true))"
: >"$work/appels"

# identiques : règles chargées = voulues (forme de « auditctl -l », clé en
# key=) → rien n'est rechargé.
# Forme réelle de « auditctl -l » (auditd 3.1.2, relevée) : -w tel quel, auid=unset affiché
# auid=-1 ; auditd 3.0.9 (Debian 12) peut afficher un dossier avec « / » final.
sed -E -e '/^[[:space:]]*(#|$)/d; /^-(D|b|f|e) /d; /^-c$/d; /^-D$/d' \
	-e 's#^-w (/etc/ssh|/root/\.ssh) #-w \1/ #' -e 's#auid=unset#auid=-1#' "$regles" "$volume" >"$work/chargees"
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
# Pas encore verrouillées : chargées (augenrules --load), règles du volume et verrou, attente effacée.
echo 1 >"$work/enabled"
surv deverrouillees
appele "augenrules --load" || ko "regles_non_verrouillees : règles non chargées"
appele "auditctl -R /etc/audit/shhdrop-volume.rules" || ko "regles_non_verrouillees : non verrouillées"
[ "$(cat "$work/enabled")" = 2 ] || ko "regles_non_verrouillees : enabled $(cat "$work/enabled")"
[ ! -e "$s/var/lib/shhdrop-audit/en-attente" ] || ko "regles_non_verrouillees : attente gardée"
[ "$code" = 0 ] || ko "regles_non_verrouillees : code $code"

# volume_ferme : volume chiffré pas encore monté : règles du démarrage chargées, ni règles du
# volume ni verrou (deverrouiller.sh les pose après le montage), pas un échec, dit.
echo 1 >"$work/enabled"
echo non >"$work/monte"
printf '/root/env.bak\n/opt/sauvegarde-cles.tar\n' >"$s/etc/shhdrop/pieges"
surv volume_ferme
[ "$code" = 0 ] || ko "volume_ferme : code $code ($(cat "$work/volume_ferme.err"))"
appele "augenrules --load" || ko "volume_ferme : règles du démarrage non chargées"
! appele "auditctl -R" || ko "volume_ferme : verrou posé avant le montage du volume"
grep -qF "déverrouillage du volume" "$work/volume_ferme.out" || ko "volume_ferme : non dit ($(cat "$work/volume_ferme.out"))"
echo oui >"$work/monte"

# doublons : un piège en double dans la liste → une seule règle ; piège au chemin refusé par
# auditd → signalé (sans son chemin), pas ignoré.
echo 1 >"$work/enabled"
printf '/root/env.bak\n/root/env.bak\n/root/mon fichier.bak\n' >"$s/etc/shhdrop/pieges"
surv doublons
[ "$(grep -cxF -- "-w /root/env.bak -p rwa -k piege" "$regles")" = 1 ] || ko "doublons : règle de piège en double"
[ "$code" = 1 ] || ko "doublons : piège refusé non signalé (code $code)"
grep -qF "piège n°3" "$work/doublons.err" || ko "doublons : piège refusé non nommé par son numéro ($(cat "$work/doublons.err"))"
grep -qF "mon fichier" "$work/doublons.out" "$work/doublons.err" && ko "doublons : chemin d'un piège affiché"
printf '/root/env.bak\n/opt/sauvegarde-cles.tar\n' >"$s/etc/shhdrop/pieges"

# log_file : auditd en marche avec son journal ailleurs (ancien auditd.conf) : relancé (un « reload »
# ne change pas de fichier) ; « systemctl restart » est refusé par auditd.service (RefuseManualStop).
echo 4242 >"$work/pid"
sed -i 's#^log_file = .*#log_file = /var/log/audit/audit.log#' "$conf"
surv log_file
appele "systemctl kill --signal=TERM auditd.service" || ko "log_file : auditd non arrêté"
appele "systemctl start auditd.service" || ko "log_file : auditd non relancé"
grep -qxF 'log_file = /run/shhdrop-audit/audit.log' "$conf" || ko "log_file : auditd.conf non réécrit"

# deverrouiller.sh : après le montage du volume, règles du volume puis verrou ; déjà verrouillé : rien.
vf=$(sed -n '/^verrouiller_audit() {/,/^}/p' "$here/deverrouiller.sh")
if [ -z "$vf" ]; then ko "deverrouiller : verrouiller_audit absente"; else
	# shellcheck disable=SC2329 # appelée par verrouiller_audit (eval)
	auditctl() { "$work/sim" auditctl "$@"; }
	eval "$vf"
	# shellcheck disable=SC2034 # lues par verrouiller_audit (deverrouiller.sh)
	audit_volume=$volume audit_marque=$work/sans-volume boot_id_fichier=$s/proc/sys/kernel/random/boot_id
	echo 1 >"$work/enabled"
	: >"$work/appels"
	verrouiller_audit >/dev/null 2>&1
	appele "auditctl -R $volume" || ko "deverrouiller : règles du volume non posées"
	[ "$(cat "$work/enabled")" = 2 ] || ko "deverrouiller : non verrouillé"
	: >"$work/appels"
	verrouiller_audit >/dev/null 2>&1
	! appele "auditctl -R" || ko "deverrouiller : règles reposées alors que déjà verrouillées"
	# deverrouiller_audit_illisible : auditctl -s en échec (set -euo pipefail de deverrouiller.sh) :
	# la remise en service continue, l'audit est dit non verrouillé.
	echo 1 >"$work/enabled"
	echo oui >"$work/s_echec"
	set +e
	( set -euo pipefail; verrouiller_audit; echo SUITE ) >"$work/dv-illisible.out" 2>&1
	set -e
	grep -qx SUITE "$work/dv-illisible.out" || ko "deverrouiller_audit_illisible : deverrouiller.sh arrêté ($(cat "$work/dv-illisible.out"))"
	grep -qF "NON verrouillé" "$work/dv-illisible.out" || ko "deverrouiller_audit_illisible : non dit"
	rm -f "$work/s_echec"
	# deverrouiller_sans_volume : règle du volume refusée, verrou posé : dit, et marque (boot_id)
	# pour l'URGENT d'alerte.sh.
	: >"$work/chargees"
	echo 1 >"$work/enabled"
	echo oui >"$work/r_partiel"
	set +e
	( set -euo pipefail; verrouiller_audit; echo SUITE ) >"$work/dv-partiel.out" 2>&1
	set -e
	grep -qF "SANS la surveillance des secrets du volume" "$work/dv-partiel.out" || ko "deverrouiller_sans_volume : non dit ($(cat "$work/dv-partiel.out"))"
	[ "$(cat "$work/sans-volume" 2>/dev/null)" = boot-1 ] || ko "deverrouiller_sans_volume : marque absente"
	grep -qx SUITE "$work/dv-partiel.out" || ko "deverrouiller_sans_volume : deverrouiller.sh arrêté"
	rm -f "$work/r_partiel" "$work/sans-volume"
	# deverrouiller_sigpipe : même cas que installer_sigpipe.
	: >"$work/chargees"
	echo 1 >"$work/enabled"
	echo oui >"$work/r_doublon"
	echo oui >"$work/gros"
	set +e
	( set -euo pipefail; verrouiller_audit; echo SUITE ) >"$work/dv-sigpipe.out" 2>&1
	set -e
	grep -qF "SANS la surveillance" "$work/dv-sigpipe.out" && ko "deverrouiller_sigpipe : surveillance du volume dite absente à tort"
	rm -f "$work/r_doublon" "$work/gros"
	unset -f auditctl verrouiller_audit
fi
n_m=$(grep -n 'mount -o noatime' "$here/deverrouiller.sh" | sed -n 1p | cut -d: -f1 || true)
n_v=$(grep -n '^verrouiller_audit$' "$here/deverrouiller.sh" | sed -n 1p | cut -d: -f1 || true)
n_g=$(grep -n 'if site_garde_coupe' "$here/deverrouiller.sh" | sed -n 1p | cut -d: -f1 || true)
if ! { [ -n "$n_m" ] && [ -n "$n_v" ] && [ -n "$n_g" ] && [ "$n_m" -lt "$n_v" ] && [ "$n_v" -lt "$n_g" ]; }; then
	ko "deverrouiller : verrou de l'audit absent, avant le montage, ou après la garde du site coupé"
fi

# installer_sans_volume : règle du volume refusée, verrou posé : signalé (pas « verrouillées »),
# marque pour alerte.sh.
echo 1 >"$work/enabled"
: >"$work/chargees"
echo oui >"$work/r_partiel"
surv sans_volume
grep -qF "SANS la surveillance des secrets du volume" "$work/sans_volume.err" || ko "installer_sans_volume : non signalé ($(cat "$work/sans_volume.out" "$work/sans_volume.err"))"
[ "$(cat "$s/var/lib/shhdrop-audit/sans-volume" 2>/dev/null)" = boot-1 ] || ko "installer_sans_volume : marque absente"
rm -f "$work/r_partiel"
# installer_sigpipe : auditctl -R en échec (règle déjà là) mais surveillance du volume bien
# chargée, en tête d'une longue liste : pas « SANS » (grep -q et pipefail : SIGPIPE).
echo 1 >"$work/enabled"
: >"$work/chargees"
rm -f "$s/var/lib/shhdrop-audit/sans-volume"
echo oui >"$work/r_doublon"
echo oui >"$work/gros"
surv sigpipe
grep -qF "SANS la surveillance" "$work/sigpipe.err" && ko "installer_sigpipe : surveillance du volume dite absente à tort"
[ ! -e "$s/var/lib/shhdrop-audit/sans-volume" ] || ko "installer_sigpipe : marque posée à tort"
rm -f "$work/r_doublon" "$work/gros"

# auditd arrêté (pid 0) : relancé.
echo 0 >"$work/pid"
surv arrete
appele "systemctl enable --now auditd.service" || ko "arrete : auditd non relancé"

# Lancé à la main : volume de deploy/.env, pas celui par défaut.
printf 'SHH_DATA_ROOT=/srv/autre\n' >"$depot/deploy/.env"
chmod 0600 "$depot/deploy/.env"
racine_env="" surv env_file
grep -qxF -- "-w /srv/autre/secrets -p rwa -k sensible" "$volume" || ko "env_file : secrets du volume de deploy/.env non surveillés"
rm "$depot/deploy/.env"

# Ancien journal d'audit sur le disque (auditd d'avant) : signalé.
mkdir -p "$s/var/log/audit" && printf 'type=USER_LOGIN addr=192.0.2.1\n' >"$s/var/log/audit/audit.log"
surv disque
grep -qF '/var/log/audit' "$work/disque.err" || ko "disque : ancien journal d'audit sur le disque non signalé"
[ "$code" = 1 ] || ko "disque : code $code"

[ "$echec" = 0 ] && printf 'test-audit : ok\n'
exit "$echec"
