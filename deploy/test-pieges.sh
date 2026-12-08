#!/usr/bin/env bash
# Banc d'essai de deploy/pieges.sh (make lint-deploy, job deploy-lint ; conception
# 2026-12-08-alertes-urgence §9, §12) : un faux système sous une racine temporaire
# (SHH_PIEGES_RACINE), la copie du dépôt dans <racine>/opt/shhdrop, inotifywait, systemctl et
# integrite.sh remplacés par des simulateurs ; les e-mails sont recueillis dans un fichier (aucun
# réseau). On vérifie : pose (3 à 5 pièges en 0600, jamais dans le dépôt, jamais sur un vrai
# fichier, liste en 0600, aucun chemin à l'écran, base d'intégrité refaite) ; ouverture → URGENT
# tout de suite, « piège n°k », aucun chemin ; ouverture pendant le contrôle d'intégrité ignorée,
# puis de nouveau signalée ; liste illisible ou variables d'essai dans deploy/.env refusées ;
# installation du service (installer-surveillance.sh).
set -euo pipefail
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
w=$(mktemp -d)
trap 'rm -rf -- "$w"' EXIT
echec=0
ko() {
	printf 'ÉCHEC : %s\n' "$*" >&2
	echec=1
}

# Faux système et copie du dépôt sous la racine (le dépôt est dans <racine>/opt/shhdrop : aucun
# piège ne doit y être posé).
r=$w/r
mkdir -p "$r/root/.ssh" "$r/etc/shhdrop" "$r/var/backups" "$r/opt/shhdrop/deploy"
depot=$r/opt/shhdrop
for f in pieges.sh courriel.sh lire-env.sh; do
	[ -f "$here/$f" ] && cp "$here/$f" "$depot/deploy/"
done
P=$depot/deploy/pieges.sh
if [ ! -f "$P" ]; then
	echo "test-pieges : deploy/pieges.sh absent" >&2
	exit 1
fi
# Un vrai fichier au nom tentant : jamais remplacé ni pris pour un piège.
mkdir -p "$r/root/.aws"
printf 'VRAI-FICHIER-DU-PROPRIETAIRE\n' >"$r/root/.aws/credentials"

cat >"$w/env" <<EOF
SHH_ALERTE_A=alerte@exemple.test
SHH_ALERTE_SMTP_HOST=smtp.exemple.test
SHH_ALERTE_SMTP_USER=u
SHH_ALERTE_FROM=a@exemple.test
EOF
chmod 0600 "$w/env"

# Simulateurs : systemctl et integrite.sh notent leurs appels ; integrite.sh affiche, comme le
# vrai, les chemins changés (ceux de la liste du moment et de $w/anciens) : pieges.sh doit les
# masquer.
cat >"$w/systemctl" <<EOF
#!/usr/bin/env bash
printf '%s\n' "\$*" >>"$w/systemctl.log"
case \$1 in is-active) cat "$w/actif" 2>/dev/null || echo active ;; esac
exit 0
EOF
cat >"$w/integrite" <<EOF
#!/usr/bin/env bash
printf '%s\n' "\$*" >>"$w/integrite.log"
echo "Changements acceptés par cette base depuis la précédente (chemins seulement) :"
if [ -f "$w/anciens" ]; then while IFS= read -r p; do echo "- retiré : \$p"; done <"$w/anciens"; fi
while IFS= read -r p; do echo "- ajouté : \$p"; done <"$r/etc/shhdrop/pieges"
# Dossiers des pièges (droits changés, par exemple /root/.ssh ou /opt) : « dossier d'un piège ».
while IFS= read -r p; do echo "- changé : \${p%/*}"; done <"$r/etc/shhdrop/pieges" | sort -u
EOF
# inotifywait : arguments notés ; modes (fichier $w/inotify.mode) : « liste » (les lignes de
# $w/evenements, puis fin), « attente » (la première ligne, puis la même quand $w/go existe).
cat >"$w/inotify" <<EOF
#!/usr/bin/env bash
printf '%s\n' "\$*" >>"$w/inotify.args"
case \$(cat "$w/inotify.mode") in
liste) cat "$w/evenements" ;;
erreur)
	echo "Couldn't watch \$(head -n 1 "$w/evenements"): No such file or directory" >&2
	exit 1
	;;
attente)
	head -n 1 "$w/evenements"
	i=0
	while [ ! -e "$w/go" ] && [ \$i -lt 400 ]; do sleep 0.05; i=\$((i + 1)); done
	head -n 1 "$w/evenements"
	;;
esac
EOF
chmod +x "$w/systemctl" "$w/integrite" "$w/inotify"

export SHH_ENV_FILE=$w/env SHH_PIEGES_RACINE=$r SHH_PIEGES_SYSTEMCTL=$w/systemctl SHH_PIEGES_INTEGRITE=$w/integrite
export SHH_PIEGES_INOTIFY=$w/inotify SHH_INTEGRITE_ETAT=$w/integ SHH_ALERTE_ETAT=$w/alerte
export SHH_COURRIEL_ENVOI=". '$depot/deploy/courriel.sh'; courriel_lisible >>'$w/courriels'"
unset SHH_PIEGES_LISTE
L=$r/etc/shhdrop/pieges
mkdir -p "$w/integ"

# sans_chemin <fichier…> : aucun chemin ni nom de piège (liste du moment et anciens).
sans_chemin() {
	local f p
	for f in "$@"; do
		[ -f "$f" ] || continue
		while IFS= read -r p; do
			[ -n "$p" ] || continue
			if grep -qF -- "${p#"$r"}" "$f"; then ko "$(basename "$f") : chemin d'un piège écrit ($p)"; fi
			if grep -qF -- "${p##*/}" "$f"; then ko "$(basename "$f") : nom d'un piège écrit (${p##*/})"; fi
		done < <(cat "$L" "$w/anciens" 2>/dev/null)
	done
	return 0
}
mails() { grep -c '^Subject: ' "$w/courriels" 2>/dev/null || true; }

# --- poser --------------------------------------------------------------------------------------
for tour in 1 2 3 4 5 6; do
	: >"$w/integrite.log"
	: >"$w/systemctl.log"
	if [ -f "$L" ]; then cp "$L" "$w/anciens"; fi
	c=0
	"$P" poser >"$w/poser.out" 2>&1 || c=$?
	[ "$c" = 0 ] || ko "poser ($tour) : code $c ($(tail -n 3 "$w/poser.out"))"
	# poser_auditd : l'ouverture par auditd (qui ? quelle commande ?) ne vaut qu'après la pose des
	# règles et un redémarrage (règles verrouillées) : dit.
	if ! { grep -qF "installer-surveillance.sh" "$w/poser.out" && grep -qF "déverrouillage du volume" "$w/poser.out"; }; then
		ko "poser_auditd : délai de la surveillance par auditd non dit"
	fi
	[ -f "$L" ] || {
		ko "poser ($tour) : liste absente"
		break
	}
	[ "$(stat -c %a "$L")" = 600 ] || ko "poser ($tour) : liste en $(stat -c %a "$L")"
	n=$(grep -c . "$L")
	if [ "$n" -lt 3 ] || [ "$n" -gt 5 ]; then ko "poser ($tour) : $n pièges (3 à 5 attendus)"; fi
	[ "$(sort -u "$L" | grep -c .)" = "$n" ] || ko "poser ($tour) : piège en double"
	while IFS= read -r p; do
		case $p in "$r"/*) ;; *) ko "poser ($tour) : piège hors de la racine : $p" ;; esac
		case $p in "$depot"/*) ko "poser ($tour) : piège dans le dépôt : $p" ;; esac
		[ "$p" != "$r/root/.aws/credentials" ] || ko "poser ($tour) : vrai fichier pris pour un piège"
		[ -f "$p" ] && [ ! -L "$p" ] || ko "poser ($tour) : piège absent : $p"
		[ "$(stat -c %a "$p" 2>/dev/null)" = 600 ] || ko "poser ($tour) : piège en $(stat -c %a "$p" 2>/dev/null) : $p"
		[ -s "$p" ] || ko "poser ($tour) : piège vide : $p"
		sha256sum <"$p" | cut -d' ' -f1 >>"$w/sommes"
		case ${p##*/} in id_*) head -n 1 "$p" | grep -qx -- '-----BEGIN OPENSSH PRIVATE KEY-----' || ko "poser ($tour) : fausse clé SSH mal formée" ;; esac
	done <"$L"
	grep -qxF 'VRAI-FICHIER-DU-PROPRIETAIRE' "$r/root/.aws/credentials" || ko "poser ($tour) : vrai fichier remplacé"
	sans_chemin "$w/poser.out"
	while IFS= read -r p; do
		if grep -qxF -- "- changé : ${p%/*}" "$w/poser.out"; then ko "poser ($tour) : dossier d'un piège affiché (${p%/*})"; fi
	done <"$L"
	grep -qxF -- "- changé : dossier d'un piège" "$w/poser.out" || ko "poser ($tour) : « dossier d'un piège » absent"
	grep -qxF 'refaire pièges posés' "$w/integrite.log" || ko "poser ($tour) : integrite.sh refaire « pièges posés » non lancé ($(cat "$w/integrite.log"))"
	grep -qF 'piège n°1' "$w/poser.out" || ko "poser ($tour) : liste de integrite.sh non masquée en « piège n°k »"
	grep -qx 'restart shhdrop-pieges.service' "$w/systemctl.log" || ko "poser ($tour) : service non relancé ($(cat "$w/systemctl.log"))"
	# Anciens pièges retirés (sauf s'ils ont été tirés de nouveau).
	if [ -f "$w/anciens" ]; then
		while IFS= read -r p; do
			grep -qxF -- "$p" "$L" || [ ! -e "$p" ] || ko "poser ($tour) : ancien piège laissé : $p"
		done <"$w/anciens"
		grep -qx 'stop shhdrop-pieges.service' "$w/systemctl.log" || ko "poser ($tour) : service non arrêté avant de retirer les anciens pièges"
	fi
	cat "$L" >>"$w/tous"
done
# Faux contenu tiré au hasard : jamais deux fois le même.
[ -z "$(sort "$w/sommes" | uniq -d)" ] || ko "poser : même contenu dans deux pièges"
grep -q '/root/' "$w/tous" || ko "poser : jamais de piège dans /root (tirage)"
rm -f "$w/anciens"
# Racine sans aucun dossier visité (pas assez de place pour 3 pièges) : refus, rien d'écrit.
v=$w/vide
mkdir -p "$v/etc/shhdrop"
c=0
SHH_PIEGES_RACINE=$v "$P" poser >"$w/vide.out" 2>&1 || c=$?
[ "$c" != 0 ] || ko "poser_vide : code 0 sans dossier où poser"
[ ! -e "$v/etc/shhdrop/pieges" ] || ko "poser_vide : liste écrite"

# --- liste --------------------------------------------------------------------------------------
c=0
"$P" liste >"$w/liste.out" 2>&1 || c=$?
[ "$c" = 0 ] || ko "liste : code $c ($(cat "$w/liste.out"))"
grep -qF 'piège n°1' "$w/liste.out" || ko "liste : « piège n°1 » absent"
sans_chemin "$w/liste.out"
p1=$(head -n 1 "$L")
mv "$p1" "$w/p1"
c=0
"$P" liste >"$w/liste2.out" 2>&1 || c=$?
[ "$c" != 0 ] || ko "liste : piège absent non signalé par le code"
grep -qF 'piège n°1 : absent' "$w/liste2.out" || ko "liste : piège absent non dit ($(cat "$w/liste2.out"))"
mv "$w/p1" "$p1"

# --- ouverture ----------------------------------------------------------------------------------
# inotifywait émet le chemin du piège 2 : URGENT tout de suite, « piège n°2 », aucun chemin.
p2=$(sed -n 2p "$L")
p1=$(sed -n 1p "$L")
printf '%s\n' "$p2" >"$w/evenements"
echo liste >"$w/inotify.mode"
: >"$w/courriels"
: >"$w/inotify.args"
"$P" surveiller >"$w/ouverture.out" 2>&1 || true
args=$(cat "$w/inotify.args")
[ "$args" = "-m -q -e open,modify,attrib,move_self,delete_self --format %w --fromfile $L" ] || ko "ouverture : arguments d'inotifywait « $args »"
[ "$(mails)" = 1 ] || ko "ouverture : $(mails) e-mail(s) au lieu de 1"
grep -qxF 'Subject: Shhgone URGENT : un piège a été ouvert' "$w/courriels" || ko "ouverture : objet ($(grep '^Subject' "$w/courriels"))"
grep -qF 'piège n°2' "$w/courriels" || ko "ouverture : « piège n°2 » absent"
t=$(sed -n '/^Content-Type: text\/plain; charset=utf-8$/,/^--=_shhgone_/p' "$w/courriels" | sed '1,3d')
case $(head -n 1 <<<"$t") in "Raison : "?*) ;; *) ko "ouverture : « Raison : » pas en première ligne" ;; esac
grep -qxF "  \$ sudo $depot/deploy/urgence.sh integrite" <<<"$t" || ko "ouverture : commande urgence.sh integrite absente ou au mauvais chemin"
grep -qE 'vous|votre|vos ' <<<"$t" && ko "ouverture : vouvoiement"
sans_chemin "$w/courriels" "$w/ouverture.out" "$w/alerte/piege"
read -r envoi k quand <"$w/alerte/piege" || true
[ "$k" = 2 ] || ko "ouverture : drapeau piege sans le numéro 2 ($(cat "$w/alerte/piege"))"
[[ $quand =~ ^[0-9]+$ ]] && [ "$envoi" = "$quand" ] || ko "ouverture : drapeau piege « $(cat "$w/alerte/piege") »"
[ "$(stat -c %a "$w/alerte/piege")" = 600 ] || ko "ouverture : drapeau en $(stat -c %a "$w/alerte/piege")"
# Même piège juste après : pas de nouvel e-mail (une ouverture donne souvent plusieurs
# évènements) ; un autre piège : un e-mail de plus, tout de suite.
printf '%s\n%s\n%s\n' "$p2" "$p2" "$p1" >"$w/evenements"
: >"$w/courriels"
"$P" surveiller >"$w/ouverture2.out" 2>&1 || true
[ "$(mails)" = 1 ] || ko "ouverture2 : $(mails) e-mail(s) au lieu de 1"
grep -qF 'piège n°1' "$w/courriels" || ko "ouverture2 : « piège n°1 » absent"
grep -qF 'piège n°2' "$w/courriels" && ko "ouverture2 : piège n°2 renvoyé moins de 10 min après"
# Envoi raté : drapeau gardé, date d'envoi 0 (alerte.sh renvoie au passage suivant).
rm -f "$w/alerte/piege"
printf '%s\n' "$p2" >"$w/evenements"
SHH_COURRIEL_ENVOI='cat >/dev/null; false' "$P" surveiller >"$w/rate.out" 2>&1 || true
read -r envoi k quand <"$w/alerte/piege" || true
[ "$envoi" = 0 ] && [ "$k" = 2 ] || ko "envoi_rate : drapeau « $(cat "$w/alerte/piege" 2>/dev/null) »"

# --- pendant_integrite --------------------------------------------------------------------------
# Drapeau integrite-en-cours posé et verrou d'intégrité tenu : évènement ignoré, aucun e-mail.
# Drapeau retiré, verrou rendu : l'évènement suivant envoie l'e-mail.
rm -f "$w/alerte/piege" "$w/go" "$w/stop"
printf '%s\n' "$p1" >"$w/evenements"
echo attente >"$w/inotify.mode"
: >"$w/courriels"
: >"$w/integ/integrite-en-cours"
flock "$w/integ/verrou" -c "i=0; while [ ! -e '$w/stop' ] && [ \$i -lt 400 ]; do sleep 0.05; i=\$((i + 1)); done" &
verrou=$!
sleep 0.2
"$P" surveiller >"$w/pendant.out" 2>&1 &
surv=$!
i=0
while ! grep -q 'ignoré' "$w/pendant.out" && [ $i -lt 200 ]; do
	sleep 0.05
	i=$((i + 1))
done
grep -q 'ignoré' "$w/pendant.out" || ko "pendant_integrite : évènement non ignoré ($(cat "$w/pendant.out"))"
[ "$(mails)" = 0 ] || ko "pendant_integrite : e-mail pendant le contrôle d'intégrité"
rm -f "$w/integ/integrite-en-cours"
touch "$w/stop"
wait "$verrou" || true
touch "$w/go"
wait "$surv" || true
[ "$(mails)" = 1 ] || ko "pendant_integrite : $(mails) e-mail(s) après la fin du contrôle (1 attendu)"
grep -qF 'piège n°1' "$w/courriels" || ko "pendant_integrite : « piège n°1 » absent après la fin du contrôle"
sans_chemin "$w/pendant.out"
# Drapeau resté seul (contrôle tué, verrou libre) : rien n'est ignoré.
rm -f "$w/alerte/piege"
echo liste >"$w/inotify.mode"
: >"$w/integ/integrite-en-cours"
: >"$w/courriels"
"$P" surveiller >"$w/perime.out" 2>&1 || true
[ "$(mails)" = 1 ] || ko "drapeau_perime : ouverture ignorée sans verrou tenu"
rm -f "$w/integ/integrite-en-cours"

# --- Liste absente ou vide, réglages refusés ----------------------------------------------------
cp "$L" "$w/liste.sauve"
: >"$L"
: >"$w/inotify.args"
c=0
"$P" surveiller >"$w/vide2.out" 2>&1 || c=$?
[ "$c" != 0 ] || ko "liste_vide : code 0"
[ ! -s "$w/inotify.args" ] || ko "liste_vide : inotifywait lancé"
rm -f "$L"
c=0
"$P" surveiller >"$w/absente.out" 2>&1 || c=$?
[ "$c" != 0 ] || ko "liste_absente : code 0"
cp "$w/liste.sauve" "$L"
chmod 0600 "$L"
# Variable d'essai dans deploy/.env : refusée (elle remplacerait inotifywait, lancé en root).
cp "$w/env" "$w/env.sauve"
printf 'SHH_PIEGES_INOTIFY=/bin/true\n' >>"$w/env"
: >"$w/inotify.args"
c=0
"$P" surveiller >"$w/env.out" 2>&1 || c=$?
[ "$c" != 0 ] || ko "env : SHH_PIEGES_INOTIFY acceptée dans deploy/.env"
[ ! -s "$w/inotify.args" ] || ko "env : inotifywait lancé malgré deploy/.env refusé"
cp "$w/env.sauve" "$w/env"

# --- Ronde 1 de relecture ------------------------------------------------------------------------
# stderr d'inotifywait (« Couldn't watch <chemin> ») : masqué.
printf '%s\n' "$(sed -n 2p "$L")" >"$w/evenements"
echo erreur >"$w/inotify.mode"
"$P" surveiller >"$w/inotify-err.out" 2>&1 || true
grep -qF "Couldn't watch piège n°2" "$w/inotify-err.out" || ko "inotify_stderr : erreur d'inotifywait non masquée ($(cat "$w/inotify-err.out"))"
sans_chemin "$w/inotify-err.out"
echo liste >"$w/inotify.mode"
# numerotation : une ligne vide compte (rang = numéro de ligne, comme integrite.sh et numero).
cp "$L" "$w/liste.sauve"
{ sed -n 1p "$w/liste.sauve"; echo; sed -n 2p "$w/liste.sauve"; } >"$L"
"$P" liste >"$w/numeros.out" 2>&1 || true
grep -qF 'piège n°3 : en place' "$w/numeros.out" || ko "numerotation : 2e piège après une ligne vide pas n°3 ($(cat "$w/numeros.out"))"
grep -qF 'piège n°2' "$w/numeros.out" && ko "numerotation : ligne vide comptée comme un piège"
cp "$w/liste.sauve" "$L"
# piege_ancien : poser archive le drapeau d'une ouverture (piege.ancien, ajouté) avant de l'effacer.
mkdir -p "$w/alerte"
printf '111 2 111\n' >"$w/alerte/piege"
printf '100 1 100\n' >"$w/alerte/piege.ancien"
"$P" poser >"$w/archive.out" 2>&1 || ko "piege_ancien : poser en échec"
[ ! -e "$w/alerte/piege" ] || ko "piege_ancien : drapeau non effacé"
[ "$(cat "$w/alerte/piege.ancien" 2>/dev/null)" = "100 1 100"$'\n'"111 2 111" ] || ko "piege_ancien : archive « $(cat "$w/alerte/piege.ancien" 2>/dev/null) »"
[ "$(stat -c %a "$w/alerte/piege.ancien")" = 600 ] || ko "piege_ancien : archive en $(stat -c %a "$w/alerte/piege.ancien")"
# poser_interrompu : écriture impossible d'un piège (.aws est un fichier : mkdir échoue) : aucun
# piège laissé, aucune liste, aucun chemin dans la sortie (erreur de mkdir masquée).
v3=$w/v3
mkdir -p "$v3/root/.ssh" "$v3/etc/shhdrop"
: >"$v3/root/.aws"
: >"$v3/root/.ssh/id_ed25519_ancien"
: >"$v3/root/.ssh/id_ed25519_github"
# Ordre d'écriture tiré au hasard : plusieurs essais (.aws souvent après un autre piège).
for essai in 1 2 3 4 5 6 7 8; do
	c=0
	SHH_PIEGES_RACINE=$v3 "$P" poser >"$w/interrompu.out" 2>&1 || c=$?
	[ "$c" != 0 ] || ko "poser_interrompu ($essai) : code 0"
	[ ! -e "$v3/root/env.bak" ] && [ ! -e "$v3/etc/shhdrop.env.bak" ] || ko "poser_interrompu ($essai) : piège orphelin laissé"
	rm -f "$v3/root/env.bak" "$v3/etc/shhdrop.env.bak"
	[ ! -e "$v3/etc/shhdrop/pieges" ] || ko "poser_interrompu ($essai) : liste écrite"
	for n in .aws credentials env.bak shhdrop.env.bak "$v3"; do
		if grep -qF -- "$n" "$w/interrompu.out"; then ko "poser_interrompu ($essai) : « $n » dans la sortie ($(cat "$w/interrompu.out"))"; fi
	done
done

# poser_chmod : chmod d'un piège en échec (son message cite le chemin) : arrêt sans chemin dans la
# sortie, aucun piège laissé, aucune liste.
mkdir -p "$w/faux-chmod"
cat >"$w/faux-chmod/chmod" <<EOF
#!/usr/bin/env bash
for a in "\$@"; do
	case \$a in */id_ed25519_* | */credentials | */*env.bak | */sauvegarde-cles.tar | */env-production.bak)
		echo "chmod: changing permissions of '\$a': Operation not permitted" >&2
		exit 1 ;;
	esac
done
exec /bin/chmod "\$@"
EOF
/bin/chmod +x "$w/faux-chmod/chmod"
v4=$w/v4
mkdir -p "$v4/root/.ssh" "$v4/etc/shhdrop" "$v4/var/backups" "$v4/opt"
c=0
PATH="$w/faux-chmod:$PATH" SHH_PIEGES_RACINE=$v4 "$P" poser >"$w/chmod.out" 2>&1 || c=$?
[ "$c" != 0 ] || ko "poser_chmod : code 0"
if grep -qE "$v4|id_ed25519|credentials|env\.bak|sauvegarde-cles|env-production" "$w/chmod.out"; then ko "poser_chmod : chemin dans la sortie ($(cat "$w/chmod.out"))"; fi
[ -z "$(find "$v4" -type f)" ] || ko "poser_chmod : fichiers laissés : $(find "$v4" -type f)"
# piege_ancien_umask : l'archive créée par poser est en 0600 même sous un umask permissif.
rm -f "$w/alerte/piege.ancien"
printf '112 3 112\n' >"$w/alerte/piege"
(
	umask 000
	"$P" poser >"$w/archive2.out" 2>&1
) || ko "piege_ancien_umask : poser en échec"
[ "$(stat -c %a "$w/alerte/piege.ancien" 2>/dev/null)" = 600 ] || ko "piege_ancien_umask : archive en $(stat -c %a "$w/alerte/piege.ancien" 2>/dev/null)"

# --- installer-surveillance.sh : paquet inotify-tools, unité shhdrop-pieges.service ---------------
s=$w/s
mkdir -p "$s/etc/pam.d" "$s/etc/ssh" "$s/etc/shhdrop"
printf '@include common-session\n' >"$s/etc/pam.d/sshd"
cp "$here/installer-surveillance.sh" "$here/audit.rules" "$here/audit-volume.rules" "$depot/deploy/"
cp -r "$here/systemd" "$depot/deploy/"
printf '#!/bin/sh\necho "$@" >>%s/apt.log\n' "$w" >"$w/apt"
# shellcheck disable=SC2016 # script écrit tel quel
printf '#!/bin/sh\necho "$@" >>%s/surv-systemctl.log\ncase $1 in is-*) exit 1 ;; esac\n' "$w" >"$w/surv-systemctl"
chmod +x "$w/apt" "$w/surv-systemctl"
surv() {
	SHH_SURV_RACINE=$s SHH_SURV_SYSTEMCTL="$w/surv-systemctl" SHH_SURV_SSHD=true SHH_SURV_APT="$w/apt" SHH_SURV_AIDE=true \
		"$depot/deploy/installer-surveillance.sh" >"$w/$1.out" 2>"$w/$1.err" || true
}
surv surv1
u=$s/etc/systemd/system/shhdrop-pieges.service
[ -f "$u" ] || ko "installer : unité shhdrop-pieges.service absente"
grep -qxF "ExecStart=$depot/deploy/pieges.sh surveiller" "$u" || ko "installer : ExecStart au mauvais chemin"
grep -qx 'Restart=always' "$u" || ko "installer : Restart=always absent"
grep -qx 'ConditionPathExists=/etc/shhdrop/pieges' "$u" || ko "installer : sans condition sur la liste"
grep -qx 'enable shhdrop-pieges.service' "$w/surv-systemctl.log" || ko "installer : service non activé ($(cat "$w/surv-systemctl.log"))"
grep -q 'shhdrop-pieges.service' <(grep -E '^(start|restart)' "$w/surv-systemctl.log") && ko "installer : service lancé sans liste"
if ! command -v inotifywait >/dev/null 2>&1; then
	grep -q 'inotify-tools' "$w/apt.log" || ko "installer : paquet inotify-tools non installé"
fi
# Liste présente : le service est lancé.
: >"$s/etc/shhdrop/pieges"
: >"$w/surv-systemctl.log"
surv surv2
grep -qE '^(start|restart) shhdrop-pieges.service$' "$w/surv-systemctl.log" || ko "installer : service non lancé alors que la liste existe"

# lint : la liste et inotifywait par --fromfile (jamais la liste sur la ligne de commande).
grep -q -- '--fromfile' "$P" || ko "pieges.sh : --fromfile absent"

[ "$echec" = 0 ] && printf 'test-pieges : ok\n'
exit "$echec"
