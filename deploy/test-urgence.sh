#!/usr/bin/env bash
# Banc d'essai de deploy/urgence.sh (make lint-deploy, job deploy-lint ; conception
# 2026-12-08-alertes-urgence §7, §8, §12) : une copie du dépôt dans un dossier temporaire (dépôt git,
# .release.commit = HEAD), un faux système (SHH_URGENCE_SYSTEME), et chaque commande système
# remplacée par un simulateur qui note ses appels dans $work/appels (SHH_URGENCE_<CMD>). Aucun
# réseau, rien n'est touché sur la machine. On vérifie : aucune action sans la ligne exacte « oui »,
# jamais de redémarrage de la machine, copie du dépôt modifiée → lecture seule, tri (a), (b), (c) de
# l'intégrité, traces d'incident avec les adresses IP mais sans secret, rapport sans IP ni secret,
# couper et remettre, nettoyage du disque, phrase de reconnaissance, effacement des traces.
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

IP=203.0.113.7
SECRET='SECRET-ESSAI-0123456789'
CUR=sha256:$(printf 'a%.0s' {1..64})
PREV=sha256:$(printf 'b%.0s' {1..64})
AUTRE=sha256:$(printf 'c%.0s' {1..64})
CADDY=$(grep -m1 -oE 'caddy:[0-9.]+@sha256:[0-9a-f]{64}' "$here/compose.yaml")

# --- Copie du dépôt (dépôt git temporaire) ------------------------------------------------------
dep=$work/depot
mkdir -p "$dep/deploy"
for f in urgence.sh lire-env.sh fichiers-secrets.sh compose.yaml; do
	[ -f "$here/$f" ] && cp "$here/$f" "$dep/deploy/"
done
printf 'copie du dépôt\n' >"$dep/LISEZMOI"
git -C "$dep" init -q
git -C "$dep" add -A
git -C "$dep" -c user.name=essai -c user.email=essai@exemple.test -c commit.gpgsign=false commit -qm essai
git -C "$dep" rev-parse HEAD >"$dep/deploy/.release.commit"
printf '%s\n' "$CUR" >"$dep/deploy/.release"
printf '%s\n' "$PREV" >"$dep/deploy/.release.prev"
U=$dep/deploy/urgence.sh

donnees=$work/donnees
mkdir -p "$donnees/secrets" "$donnees/data"
printf '%s\n' "$SECRET" >"$donnees/secrets/shh_oxapay_cle"
cat >"$dep/deploy/.env" <<EOF
SHH_DOMAIN=exemple.test
SHH_DATA_ROOT=$donnees
EOF
chmod 0600 "$dep/deploy/.env"

# Faux système (fichiers lus par urgence.sh).
sys=$work/sys
mkdir -p "$sys/etc/cron.d" "$sys/root/.ssh" "$sys/var/log" "$sys/var/lib/shhdrop-ssh" "$sys/proc" "$sys/etc/shhdrop"
printf 'root:x:0:0:root:/root:/bin/bash\n' >"$sys/etc/passwd"
printf 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIexemple proprietaire\n' >"$sys/root/.ssh/authorized_keys"
printf '17 * * * * root cd / && run-parts --report /etc/cron.hourly\n' >"$sys/etc/crontab"
printf 'ext4 1 0 - Live 0x0\n' >"$sys/proc/modules"
aujourdhui=$(date '+%Y-%m-%d')
printf '%s 06:12:01 upgrade outil:amd64 1.0-1 1.0-2\n%s 06:12:02 status installed outil:amd64 1.0-2\n' \
	"$aujourdhui" "$aujourdhui" >"$sys/var/log/dpkg.log"

# --- Simulateur de commandes ---------------------------------------------------------------------
# Modes (fichiers de $work) : conteneurs (arretes, marche, absents), image (bonne, autre),
# integ (propre, a, b, c).
cat >"$work/sim" <<EOF
#!/usr/bin/env bash
w=$work
nom=\$1
shift
printf '%s %s\n' "\$nom" "\$*" >>"\$w/appels"
mode() { cat "\$w/\$1" 2>/dev/null || echo "\$2"; }
case "\$nom \$*" in
"docker ps -aq"*service=shhdrop*) [ "\$(mode conteneurs arretes)" = absents ] || echo c-shhdrop ;;
"docker ps -aq"*service=caddy*) [ "\$(mode conteneurs arretes)" = absents ] || echo c-caddy ;;
"docker inspect"*c-shhdrop)
	e=exited; [ "\$(mode conteneurs arretes)" = marche ] && e=running
	ref=ghcr.io/skoow/shhgone@$CUR; [ "\$(mode image bonne)" = autre ] && ref=ghcr.io/skoow/shhgone@$AUTRE
	echo "\$e \$ref id-\${ref: -8}" ;;
"docker inspect"*c-caddy)
	e=exited; [ "\$(mode conteneurs arretes)" = marche ] && e=running
	echo "\$e $CADDY id-\$(printf '%s' "$CADDY" | tail -c 8)" ;;
"docker image inspect"*) ref=\${*: -1}; echo "id-\${ref: -8}" ;;
"docker ps -a --format"*) echo "shhdrop-shhdrop-1 exited Exited (1) 3 minutes ago" ;;
"integrite verifier")
	case \$(mode integ propre) in
	propre) echo "intégrité : rien de changé (base 1111-2222-3333-4444)" ;;
	a) printf 'Raison : Des fichiers du système ont changé.\n\nEn cause (chemins et contrôles seulement, jamais de contenu) :\n- conteneur shhdrop-shhdrop-1 : ne tourne pas sur l%simage ghcr.io/skoow/shhgone@$CUR (empreinte différente)\n\nBase d%sintégrité : 1111\n' "'" "'" ;;
	b) printf 'Raison : Des fichiers du système ont changé.\n\nEn cause (chemins et contrôles seulement, jamais de contenu) :\n- ajouté : /usr/bin/nouvel-outil\n- changé : /etc/outil/outil.conf\n\nBase d%sintégrité : 1111\n' "'" ;;
	c) printf 'Raison : Des fichiers du système ont changé.\n\nEn cause (chemins et contrôles seulement, jamais de contenu) :\n- changé : /usr/sbin/sshd\n\nBase d%sintégrité : 1111\n' "'" ;;
	cb) printf 'En cause :\n- ajouté : /usr/bin/nouvel-outil\n- changé : /usr/sbin/sshd\n\n' ;;
	ac) printf 'En cause :\n- conteneur shhdrop-shhdrop-1 : ne tourne pas sur l%simage x (empreinte différente)\n- changé : /etc/sudoers\n\n' "'" ;;
	esac ;;
"integrite refaire"*) echo "Nouvelle base d'intégrité du serveur." ;;
"deploy health") echo '{"ok":true,"reports_alert":false}' ;;
"deploy admin signales") echo "aucun signalement" ;;
"secret --liste")
	echo "Secrets (valeurs jamais affichées) :"
	echo "  shh_oxapay_cle       présent    OxaPay : clé marchand"
	echo "  alerte_smtp_mdp      absent     alertes : mot de passe SMTP"
	echo "  tirés par la machine elle-même (rien à taper) :"
	echo "  shh_comptes_cle      présent    compte : clé du serveur (tirée par deploy.sh)"
	echo "  secret_essai_banc    présent    essai" ;;
"dpkg -S /usr/bin/nouvel-outil") echo "outil: /usr/bin/nouvel-outil" ;;
"dpkg -S /etc/outil/outil.conf") echo "outil: /etc/outil/outil.conf" ;;
"dpkg -S /usr/sbin/sshd") echo "openssh-server: /usr/sbin/sshd" ;;
"dpkg --verify"*) ;;
"ss "*) echo "tcp ESTAB 0 0 [::ffff:192.0.2.10]:443 $IP:51234 users:((\"caddy\",pid=7,fd=3))" ;;
"ps "*) printf '  1     0 root     /usr/sbin/sshd -D\n 99     1 root     curl -H %s https://exemple.test\n' "$SECRET" ;;
"who"*) echo "debian pts/0 2026-12-08 10:00 ($IP)" ;;
"last "*) echo "debian pts/0 $IP Tue Dec  8 10:00 still logged in" ;;
"journalctl "*) echo "déc. 08 10:00:00 sshd[42]: Accepted publickey for debian from $IP port 51234" ;;
"df --output"*) printf 'Use%%\n 40%%\n' ;;
"df "*) printf 'Filesystem Size Used Avail Use%% Mounted on\n/dev/sda1 20G 8G 12G 40%% /\n' ;;
"uptime "*) echo "2026-12-08 09:58:00" ;;
"timedatectl "*) echo yes ;;
esac
exit 0
EOF
chmod +x "$work/sim"
for c in DOCKER SYSTEMCTL SS LAST JOURNALCTL DF DU INTEGRITE DEPLOY APT SMARTCTL TIMEDATECTL PS WHO \
	DPKG SECRET DEVERROUILLER UPTIME DIG CURL CERT LSBLK SSHKEYGEN IPS PIEGES; do
	n=${c,,}
	export "SHH_URGENCE_$c=$work/sim $n \"\$@\""
done
export SHH_URGENCE_ID='echo 0' SHH_URGENCE_MONTE='true'
export SHH_URGENCE_RACINE=$work/rapports SHH_URGENCE_SYSTEME=$sys SHH_ALERTE_ETAT=$work/etat
unset SHH_ENV_FILE

# lancer <entrée (printf %b) | -> <arguments…> : sortie dans $work/sortie, code dans $code,
# appels dans $work/appels (« - » : entrée /dev/null).
code=0
lancer() {
	local entree=$1
	shift
	: >"$work/appels"
	code=0
	if [ "$entree" = - ]; then
		"$U" "$@" </dev/null >"$work/sortie" 2>&1 || code=$?
	else
		printf '%b' "$entree" | "$U" "$@" >"$work/sortie" 2>&1 || code=$?
	fi
}
mode() { printf '%s\n' "$2" >"$work/$1"; }
modes_defaut() { mode conteneurs arretes; mode image bonne; mode integ propre; }
appele() { grep -qF -- "$1" "$work/appels"; }
dit() { grep -qF -- "$1" "$work/sortie"; }
dernier_rapport() { { find "$work/rapports" -name "*-$1.txt" 2>/dev/null || true; } | sort | tail -n 1; }
dossiers_traces() { find "$donnees/urgence" -mindepth 1 -maxdepth 1 -type d -name '2*' 2>/dev/null || true; }
ACTIONS='up -d|prune|freeze|stop caddy|refaire|restart|start |upgrade|deverrouiller|tag |rm '

if [ ! -f "$U" ]; then
	echo "test-urgence : deploy/urgence.sh absent" >&2
	exit 1
fi

# --- Génériques --------------------------------------------------------------------------------
# --cas : exactement la liste CAS_URGENCE de alerte.sh.
modes_defaut
attendu=$(sed -n 's/^CAS_URGENCE="\(.*\)"$/\1/p' "$here/alerte.sh" | tr ' ' '\n')
lancer - --cas
[ "$code" = 0 ] || ko "--cas : code $code"
[ "$(cat "$work/sortie")" = "$attendu" ] || ko "--cas : liste différente de CAS_URGENCE (alerte.sh) : $(tr '\n' ' ' <"$work/sortie")"

# cas_inconnu : code 64, liste sur la sortie d'erreur.
: >"$work/appels"
code=0
"$U" inconnu </dev/null >"$work/sortie" 2>"$work/erreur" || code=$?
[ "$code" = 64 ] || ko "cas_inconnu : code $code"
if ! { grep -qx 'hors-ligne' "$work/erreur" && grep -qx 'traces' "$work/erreur"; }; then ko "cas_inconnu : liste absente de la sortie d'erreur"; fi
[ ! -s "$work/appels" ] || ko "cas_inconnu : commandes lancées"
lancer - || true
[ "$code" = 64 ] || ko "sans cas : code $code"

# jamais_reboot
if grep -nE '\b(reboot|shutdown|poweroff|init 6)\b' "$here/urgence.sh"; then ko "jamais_reboot : mot interdit dans urgence.sh"; fi

# Variables d'essai refusées dans deploy/.env (elles remplacent une commande lancée en root).
cp "$dep/deploy/.env" "$work/env.sauve"
printf 'SHH_URGENCE_DOCKER=true\n' >>"$dep/deploy/.env"
lancer 'oui\n' disque
[ "$code" != 0 ] || ko "env : SHH_URGENCE_DOCKER acceptée dans deploy/.env"
! appele "docker" || ko "env : commandes lancées malgré deploy/.env refusé"
cp "$work/env.sauve" "$dep/deploy/.env"

# refus_sans_oui : chaque cas, réponses o, « OUI  », vide, fin de l'entrée : aucune action, ni ss
# ni last, aucune trace ; code 0, 1 ou 2.
mkdir -p "$donnees/urgence/20260101-000000"
for integ in propre b c; do
	for cas in hors-ligne volume redemarre integrite couper remettre disque sauvegarde certificat domaine \
		materiel systeme signalements ssh-inconnue restauration phrase traces "traces effacer" enquete pieges; do
		for e in 'o\n' 'OUI \n' '\n' -; do
			modes_defaut
			mode integ "$integ"
			# shellcheck disable=SC2086 # « traces effacer » : deux arguments
			lancer "$e" $cas
			case $code in 0 | 1 | 2) ;; *) ko "refus_sans_oui ($cas, $integ, « $e ») : code $code" ;; esac
			if grep -qE "$ACTIONS" "$work/appels"; then
				ko "refus_sans_oui ($cas, $integ, « $e ») : action lancée : $(grep -E "$ACTIONS" "$work/appels" | head -n 1)"
			fi
			if grep -qE '^(ss|last|who) ' "$work/appels"; then ko "refus_sans_oui ($cas, $integ, « $e ») : ss, last ou who lancé"; fi
			[ "$(dossiers_traces | wc -l)" = 1 ] || ko "refus_sans_oui ($cas, $integ, « $e ») : traces écrites ou effacées"
			[ ! -e "$work/etat/couper-volontaire" ] || ko "refus_sans_oui ($cas) : drapeau couper-volontaire écrit"
			! grep -q SHH_ALERTE_PHRASE "$dep/deploy/.env" || ko "refus_sans_oui ($cas) : phrase écrite"
		done
	done
done
rm -rf "$donnees/urgence" "$work/etat"

# copie_modifiee : un fichier suivi modifié → avertissement, lecture seule, code 2.
modes_defaut
printf 'modifié\n' >>"$dep/LISEZMOI"
lancer 'oui\n' hors-ligne
dit "ce script a pu être modifié" || ko "copie_modifiee : avertissement absent"
[ "$code" = 2 ] || ko "copie_modifiee : code $code"
if grep -E "$ACTIONS|^integrite |^deploy " "$work/appels"; then ko "copie_modifiee : action ou script du dépôt lancé"; fi
lancer 'oui\n' couper
if ! { [ "$code" = 2 ] && ! appele freeze && ! appele "stop caddy"; }; then ko "copie_modifiee : couper a agi (code $code)"; fi
git -C "$dep" checkout -q -- LISEZMOI
# Commit installé différent de HEAD : pareil.
c=$(cat "$dep/deploy/.release.commit")
printf '%s\n' "$(printf 'f%.0s' {1..40})" >"$dep/deploy/.release.commit"
lancer 'oui\n' disque
if ! { dit "ce script a pu être modifié" && [ "$code" = 2 ] && ! appele prune; }; then ko "copie_modifiee : commit installé différent non vu"; fi
printf '%s\n' "$c" >"$dep/deploy/.release.commit"

# --- Cas ---------------------------------------------------------------------------------------
# hors_ligne_relance : conteneurs arrêtés, image = .release → relance (sans recréer), puis santé.
modes_defaut
lancer 'oui\n' hors-ligne
appele "compose -f $dep/deploy/compose.yaml up -d --no-recreate shhdrop caddy" || ko "hors_ligne_relance : relance absente : $(cat "$work/appels")"
{ grep -n 'up -d' "$work/appels" || true; } | head -n 1 | cut -d: -f1 >"$work/n-up"
n_sante=$({ grep -n 'deploy health' "$work/appels" || true; } | tail -n 1 | cut -d: -f1)
if ! { [ -n "$n_sante" ] && [ -s "$work/n-up" ] && [ "$n_sante" -gt "$(cat "$work/n-up")" ]; }; then ko "hors_ligne_relance : santé non vérifiée après la relance"; fi
[ "$code" = 0 ] || ko "hors_ligne_relance : code $code"
! appele "deploy diagnose" || ko "hors_ligne_relance : diagnose lancé (il arrête le serveur)"
# Site coupé volontairement : Caddy n'est pas relancé.
mkdir -p "$work/etat" && date +%s >"$work/etat/couper-volontaire"
lancer 'oui\n' hors-ligne
! appele "shhdrop caddy" || ko "hors_ligne : Caddy relancé malgré couper-volontaire"
rm -f "$work/etat/couper-volontaire"

# hors_ligne_image_autre : image différente → cas integrite.
modes_defaut
mode image autre
lancer '\n' hors-ligne
appele "integrite verifier" || ko "hors_ligne_image_autre : cas integrite non lancé"
! appele "up -d" || ko "hors_ligne_image_autre : relance d'une image inconnue"

# tri_b : mises à jour Debian → b, puis refaire après oui.
modes_defaut
mode integ b
lancer 'oui\n' integrite
dit "Tri : (b)" || ko "tri_b : tri absent : $(grep Tri "$work/sortie")"
appele "integrite refaire mises à jour Debian du $aujourdhui" || ko "tri_b : refaire absent : $(grep refaire "$work/appels")"
[ "$code" = 0 ] || ko "tri_b : code $code"
[ -z "$(dossiers_traces)" ] || ko "tri_b : traces prises hors incident"
! grep -qE '^(ss|last|who) ' "$work/appels" || ko "tri_b : ss, last ou who lancé"
# Paquet absent de dpkg.log : (c).
mv "$sys/var/log/dpkg.log" "$work/dpkg.log"
lancer '\n' integrite
dit "Tri : (c)" || ko "tri_b : sans dpkg.log, pas (c)"
mv "$work/dpkg.log" "$sys/var/log/dpkg.log"
rm -rf "$donnees/urgence" "$work/etat/compromission"

# Mélanges : une seule différence hors (a) et (b) suffit pour (c).
for m in cb ac; do
	modes_defaut
	mode integ "$m"
	lancer '\n' integrite
	dit "Tri : (c)" || ko "tri mélangé ($m) : pas (c) : $(grep Tri "$work/sortie")"
	[ "$code" = 2 ] || ko "tri mélangé ($m) : code $code"
done
rm -rf "$donnees/urgence" "$work/etat"

# tri_a : image seule → code 2, couper, traces, puis remise de la version signée proposée.
modes_defaut
mode integ a
mode conteneurs marche
lancer 'oui\n' integrite
dit "Tri : (a)" || ko "tri_a : tri absent"
[ "$code" = 2 ] || ko "tri_a : code $code"
if ! { appele "admin freeze" && appele "stop caddy"; }; then ko "tri_a : couper non fait"; fi
[ -n "$(dossiers_traces)" ] || ko "tri_a : traces absentes"
dit "Remettre vite la version signée" || ko "tri_a : remise de la version signée non proposée"
! appele "deploy $CUR" || ko "tri_a : remise faite sans second oui"
[ -f "$donnees/urgence/compromission" ] || ko "tri_a : compromission non notée"
rm -rf "$donnees/urgence" "$work/etat"
# Second oui : la version signée est réinstallée.
lancer 'oui\noui\n' integrite
appele "deploy $CUR" || ko "tri_a : version signée non réinstallée après le second oui"
rm -rf "$donnees/urgence" "$work/etat"

# tri_c : sshd changé → code 2, traces, pas de remise, tableau des accès.
modes_defaut
mode integ c
mode conteneurs marche
lancer 'oui\noui\n' integrite
dit "Tri : (c)" || ko "tri_c : tri absent"
[ "$code" = 2 ] || ko "tri_c : code $code"
[ -n "$(dossiers_traces)" ] || ko "tri_c : traces absentes"
! dit "Remettre vite la version signée" || ko "tri_c : remise proposée"
if ! { ! appele "deploy $CUR" && ! appele "rollback"; }; then ko "tri_c : version remise"; fi
for a in shh_oxapay_cle alerte_smtp_mdp shh_comptes_cle secret_essai_banc "clé SSH" GitHub registraire OVH; do
	grep -F -- "$a" "$work/sortie" | grep -qF '|' || ko "tri_c : accès « $a » absent du tableau"
done
dit "Accès | Pourquoi | Comment" || ko "tri_c : en-tête du tableau absent"

# traces_ip : traces avec l'IP, rapport sans IP ; aucun secret ; empreintes affichées.
t=$(dossiers_traces | head -n 1)
grep -rqF "$IP" "$t" || ko "traces_ip : IP absente des traces"
r=$(dernier_rapport integrite)
[ -n "$r" ] || ko "traces_ip : rapport absent"
if [ -n "$r" ]; then
	grep -qF '[IP masquée]' "$r" || ko "traces_ip : [IP masquée] absent du rapport"
	! grep -qF "$IP" "$r" || ko "traces_ip : IP dans le rapport"
	[ "$(stat -c %a "$r")" = 600 ] || ko "traces_ip : rapport en $(stat -c %a "$r")"
fi
! grep -rqF "SECRET-ESSAI" "$t" "$work/rapports" || ko "traces_ip : secret écrit"
! grep -qF "SECRET-ESSAI" "$work/sortie" || ko "traces_ip : secret affiché"
! grep -qF "$IP" "$work/sortie" || ko "traces_ip : IP affichée"
[ "$(stat -c %a "$t")" = 700 ] || ko "traces_ip : dossier des traces en $(stat -c %a "$t")"
for f in "$t"/*; do
	grep -qF "$(sha256sum <"$f" | cut -d' ' -f1)" "$work/sortie" || ko "traces_ip : empreinte de ${f##*/} non affichée"
done
for f in reseau processus last sshd cles crontabs utilisateurs modules services; do
	[ -s "$t/$f.txt" ] || ko "traces_ip : $f.txt absent ou vide"
done
rm -rf "$donnees/urgence" "$work/etat"

# pas_de_traces_ordinaires : disque, puis oui → ni traces, ni ss, ni last ; rapport sans IP.
modes_defaut
lancer 'oui\n' disque
[ -z "$(dossiers_traces)" ] || ko "pas_de_traces_ordinaires : traces écrites"
! grep -qE '^(ss|last|who) ' "$work/appels" || ko "pas_de_traces_ordinaires : ss, last ou who lancé"

# disque_prune : images de .release et .release.prev gardées (étiquetées), puis prune sans -a.
appele "docker tag ghcr.io/skoow/shhgone@$CUR shhdrop-garde:en-service" || ko "disque_prune : image en service non gardée"
appele "docker tag ghcr.io/skoow/shhgone@$PREV shhdrop-garde:precedente" || ko "disque_prune : image précédente non gardée"
appele "docker image prune -f" || ko "disque_prune : prune absent"
! grep -E 'prune.* -a|prune -a|--all' "$work/appels" || ko "disque_prune : prune -a (enlèverait la précédente)"
n_tag=$({ grep -n 'shhdrop-garde:precedente' "$work/appels" || true; } | head -n 1 | cut -d: -f1)
n_prune=$({ grep -n 'image prune' "$work/appels" || true; } | head -n 1 | cut -d: -f1)
if ! { [ -n "$n_tag" ] && [ -n "$n_prune" ] && [ "$n_tag" -lt "$n_prune" ]; }; then ko "disque_prune : prune avant les étiquettes"; fi
! appele "journalctl --vacuum" || ko "disque : journaux effacés (traces)"

# couper_remettre
modes_defaut
mode conteneurs marche
lancer 'oui\n' couper
if ! { appele "admin freeze" && appele "stop caddy"; }; then ko "couper : freeze ou stop caddy absent"; fi
[[ $(cat "$work/etat/couper-volontaire" 2>/dev/null) =~ ^[0-9]+$ ]] || ko "couper : drapeau absent ou illisible"
[ "$code" = 0 ] || ko "couper : code $code"
lancer 'oui\n' remettre
if ! { appele "up -d --no-recreate caddy" && appele "admin unfreeze"; }; then ko "remettre : relance ou unfreeze absent"; fi
[ ! -e "$work/etat/couper-volontaire" ] || ko "remettre : drapeau non effacé"

# remettre_refuse : compromission notée → code 2 ; --force puis oui → passe.
mkdir -p "$donnees/urgence"
date +%s >"$donnees/urgence/compromission"
date +%s >"$work/etat/couper-volontaire"
lancer 'oui\n' remettre
[ "$code" = 2 ] || ko "remettre_refuse : code $code"
! appele "up -d" || ko "remettre_refuse : relancé malgré la compromission"
lancer 'oui\n' remettre --force
appele "up -d --no-recreate caddy" || ko "remettre --force : pas de relance"
[ -f "$donnees/urgence/compromission" ] || ko "remettre --force : compromission effacée"
# Noté aussi hors du volume (volume fermé) : refusé de même.
rm -f "$donnees/urgence/compromission"
date +%s >"$work/etat/compromission"
lancer 'oui\n' remettre
if ! { [ "$code" = 2 ] && ! appele "up -d"; }; then ko "remettre_refuse : compromission notée hors du volume ignorée"; fi
rm -rf "$donnees/urgence" "$work/etat"

# phrase : deux saisies identiques → écrite, puis refaire ; différentes → rien.
cp "$dep/deploy/.env" "$work/env.sauve"
lancer 'oui\nmon chat roux 42\nmon chat roux 42\n' phrase
grep -qx "SHH_ALERTE_PHRASE='mon chat roux 42'" "$dep/deploy/.env" || ko "phrase : non écrite : $(cat "$dep/deploy/.env")"
appele "integrite refaire phrase de reconnaissance" || ko "phrase : refaire absent"
[ "$(stat -c %a "$dep/deploy/.env")" = 600 ] || ko "phrase : droits de .env changés"
! grep -qF "chat roux" "$work/sortie" || ko "phrase : affichée"
! grep -rqF "chat roux" "$work/rapports" || ko "phrase : dans le rapport"
lancer 'oui\nautre phrase 1\nautre phrase 2\n' phrase
grep -qx "SHH_ALERTE_PHRASE='mon chat roux 42'" "$dep/deploy/.env" || ko "phrase : remplacée malgré deux saisies différentes"
! appele "refaire" || ko "phrase : refaire malgré deux saisies différentes"
# Remplacement : une seule ligne.
lancer "oui\nchien bleu 7\nchien bleu 7\n" phrase
if ! { [ "$(grep -c SHH_ALERTE_PHRASE "$dep/deploy/.env")" = 1 ] && grep -qx "SHH_ALERTE_PHRASE='chien bleu 7'" "$dep/deploy/.env"; }; then ko "phrase : remplacement : $(grep SHH_ALERTE_PHRASE "$dep/deploy/.env")"; fi
lancer "oui\nl'apostrophe\nl'apostrophe\n" phrase
! grep -qF "apostrophe" "$dep/deploy/.env" || ko "phrase : apostrophe acceptée (casserait deploy/.env)"
cp "$work/env.sauve" "$dep/deploy/.env"

# traces_effacer : effacées après oui, et seulement les dossiers datés.
mkdir -p "$donnees/urgence/20261208-101010"
printf 'trace\n' >"$donnees/urgence/20261208-101010/reseau.txt"
date +%s >"$donnees/urgence/compromission"
lancer 'oui\n' traces effacer
[ ! -e "$donnees/urgence/20261208-101010" ] || ko "traces_effacer : traces non effacées"
[ -f "$donnees/urgence/compromission" ] || ko "traces_effacer : compromission effacée"
rm -rf "$donnees/urgence"

# Cas sans action possible : enquete (tâche 5) et pieges sans pieges.sh disent « pas encore disponible ».
lancer - enquete
dit "pas encore disponible" || ko "enquete : message absent"

# Rapports : 0600, dossier 0700, aucune IP ni secret dans aucun.
[ "$(stat -c %a "$work/rapports")" = 700 ] || ko "rapports : dossier en $(stat -c %a "$work/rapports")"
if find "$work/rapports" -type f ! -perm 600 | grep .; then ko "rapports : droits autres que 0600"; fi
! grep -rqF "$IP" "$work/rapports" || ko "rapports : IP écrite"
! grep -rqF "SECRET-ESSAI" "$work/rapports" || ko "rapports : secret écrit"

if [ "$echec" = 0 ]; then echo "test-urgence : ok"; else exit 1; fi
