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
printf 'systemctl %s\n' "\$*" >>"$w/ordre.log"
case \$1 in is-active) cat "$w/actif" 2>/dev/null || echo active ;; esac
exit 0
EOF
# Modes ($w/integ.mode) : propre (défaut), differences, impossible (verifier) ; refus (refaire).
cat >"$w/integrite" <<EOF
#!/usr/bin/env bash
printf '%s\n' "\$*" >>"$w/integrite.log"
printf 'integrite %s\n' "\$1" >>"$w/ordre.log"
mode=\$(cat "$w/integ.mode" 2>/dev/null || true)
if [ "\$1" = verifier ]; then
	[ "\$2" = --sans-courriel ] || exit 64
	case \$mode in
	differences)
		echo "En cause (chemins et contrôles seulement, jamais de contenu) :"
		echo "- changé : /usr/sbin/sshd"
		if [ -f "$r/etc/shhdrop/pieges" ]; then echo "- changé : \$(head -n 1 "$r/etc/shhdrop/pieges")"; fi
		;;
	impossible) echo "AIDE : verrou tenu" ; exit 1 ;;
	*) echo "intégrité : rien de changé (base abc)" ;;
	esac
	exit 0
fi
[ "\$1 \$2" = "refaire --attendu" ] && [ -f "\$3" ] || { echo "refaire sans --attendu" >&2; exit 64; }
cp "\$3" "$w/attendu.copie"
if [ -f "$w/alerte/pieges-pose" ]; then echo pose-oui >>"$w/ordre.log"; fi
if [ "\$mode" = refus ]; then echo "La liste a changé depuis son affichage : rien n'est accepté" >&2; exit 1; fi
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
# installer-surveillance.sh : noté (règles d'audit des pièges écrites avant la nouvelle base).
printf '#!/usr/bin/env bash\necho surv >>"%s/ordre.log"\n' "$w" >"$w/surv-faux"
chmod +x "$w/systemctl" "$w/integrite" "$w/inotify" "$w/surv-faux"

export SHH_ENV_FILE=$w/env SHH_PIEGES_RACINE=$r SHH_PIEGES_SYSTEMCTL=$w/systemctl SHH_PIEGES_INTEGRITE=$w/integrite
export SHH_PIEGES_INOTIFY=$w/inotify SHH_INTEGRITE_ETAT=$w/integ SHH_ALERTE_ETAT=$w/alerte SHH_PIEGES_SURV=$w/surv-faux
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
	: >"$w/ordre.log"
	rm -f "$w/attendu.copie"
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
		case ${p##*/} in id_*) head -n 1 "$p" | grep -cx -- '-----BEGIN OPENSSH PRIVATE KEY-----' >/dev/null || ko "poser ($tour) : fausse clé SSH mal formée" ;; esac
	done <"$L"
	grep -qxF 'VRAI-FICHIER-DU-PROPRIETAIRE' "$r/root/.aws/credentials" || ko "poser ($tour) : vrai fichier remplacé"
	sans_chemin "$w/poser.out"
	while IFS= read -r p; do
		if grep -qxF -- "- changé : ${p%/*}" "$w/poser.out"; then ko "poser ($tour) : dossier d'un piège affiché (${p%/*})"; fi
	done <"$L"
	grep -qxF -- "- changé : dossier d'un piège" "$w/poser.out" || ko "poser ($tour) : « dossier d'un piège » absent"
	grep -qE '^refaire --attendu .+ pièges posés$' "$w/integrite.log" || ko "poser ($tour) : integrite.sh refaire --attendu … « pièges posés » non lancé ($(cat "$w/integrite.log"))"
	# A1 : contrôle d'intégrité avant tout changement ; A18 : service relancé et règles d'audit
	# écrites AVANT la nouvelle base, drapeau de pose pendant la pose, retiré à la fin.
	[ "$(head -n 1 "$w/ordre.log")" = "integrite verifier" ] || ko "poser ($tour) : pas de contrôle d'intégrité en premier ($(paste -sd, "$w/ordre.log"))"
	o=$(grep -nE '^(systemctl restart|surv|integrite refaire)' "$w/ordre.log" | cut -d: -f2- | sed 's/ shhdrop-pieges.service//' | paste -sd, -)
	[ "$o" = "systemctl restart,surv,integrite refaire" ] || ko "poser ($tour) : ordre « $o » (relance, règles d'audit, puis base)"
	grep -qx pose-oui "$w/ordre.log" || ko "poser ($tour) : drapeau pieges-pose absent pendant la nouvelle base"
	[ ! -e "$w/alerte/pieges-pose" ] || ko "poser ($tour) : drapeau pieges-pose laissé"
	for a in "ajouté : piège n°1" "changé : dossier d'un piège" "ajouté : liste des pièges" "changé : /etc/audit/rules.d/shhdrop.rules"; do
		grep -qxF -- "$a" "$w/attendu.copie" 2>/dev/null || ko "poser ($tour) : « $a » absent de la liste attendue"
	done
	f=$(sed -n 's/^refaire --attendu \(.*\) pièges posés$/\1/p' "$w/integrite.log")
	[ -z "$f" ] || [ ! -e "$f" ] || ko "poser ($tour) : liste attendue laissée ($f)"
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

# A1 : différences ou contrôle impossible avant la pose : rien n'est changé, liste masquée,
# renvoi à urgence.sh integrite.
cp "$L" "$w/liste.avant"
for mode in differences impossible; do
	echo "$mode" >"$w/integ.mode"
	: >"$w/systemctl.log"
	: >"$w/integrite.log"
	c=0
	"$P" poser >"$w/a1-$mode.out" 2>&1 || c=$?
	[ "$c" != 0 ] || ko "a1 $mode : pose faite (code 0)"
	cmp -s "$L" "$w/liste.avant" || ko "a1 $mode : liste changée"
	while IFS= read -r p; do [ -f "$p" ] || ko "a1 $mode : piège retiré ($p)"; done <"$L"
	[ ! -s "$w/systemctl.log" ] || ko "a1 $mode : service touché ($(cat "$w/systemctl.log"))"
	grep -q '^refaire' "$w/integrite.log" && ko "a1 $mode : base refaite"
	grep -qF "sudo $depot/deploy/urgence.sh integrite" "$w/a1-$mode.out" || ko "a1 $mode : commande urgence.sh integrite absente ($(cat "$w/a1-$mode.out"))"
	[ ! -e "$w/alerte/pieges-pose" ] || ko "a1 $mode : drapeau pieges-pose laissé"
	sans_chemin "$w/a1-$mode.out"
done
grep -qF -- '- changé : piège n°1' "$w/a1-differences.out" || ko "a1 : liste des différences non masquée ($(cat "$w/a1-differences.out"))"
grep -qF -- '- changé : /usr/sbin/sshd' "$w/a1-differences.out" || ko "a1 : liste des différences absente"
# Nouvelle base refusée (différence apparue entre-temps) : code 1, dit, drapeau retiré.
echo refus >"$w/integ.mode"
c=0
"$P" poser >"$w/refus.out" 2>&1 || c=$?
[ "$c" = 1 ] || ko "refus : code $c"
grep -qF "base d'intégrité NON refaite" "$w/refus.out" || ko "refus : non dit ($(cat "$w/refus.out"))"
[ ! -e "$w/alerte/pieges-pose" ] || ko "refus : drapeau pieges-pose laissé"
rm -f "$w/integ.mode"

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
# Gravité seule en première ligne : le titre n'est que dans l'objet (demande du 11 décembre).
case $(head -n 1 <<<"$t") in URGENT) ;; *) ko "ouverture : gravité pas seule en première ligne" ;; esac
sed -n '/^Résumé$/{n;p;q;}' <<<"$t" | grep -c '^Le piège n°2 a été ouvert à ' >/dev/null || ko "ouverture : raison absente du début du résumé"
grep -qxF "  \$ sudo $depot/deploy/urgence.sh integrite" <<<"$t" || ko "ouverture : commande urgence.sh integrite absente ou au mauvais chemin"
grep -qE 'vous|votre|vos ' <<<"$t" && ko "ouverture : vouvoiement"
sans_chemin "$w/courriels" "$w/ouverture.out" "$w/alerte/piege"
read -r envoi k quand <"$w/alerte/piege" || true
[ "$k" = 2 ] || ko "ouverture : drapeau piege sans le numéro 2 ($(cat "$w/alerte/piege"))"
[[ $quand =~ ^[0-9]+$ ]] && [ "$envoi" = "$quand" ] || ko "ouverture : drapeau piege « $(cat "$w/alerte/piege") »"
[ "$(stat -c %a "$w/alerte/piege")" = 600 ] || ko "ouverture : drapeau en $(stat -c %a "$w/alerte/piege")"
# I3 : un e-mail « piège » au plus par 10 min, tous pièges confondus (quota SMTP) ; les ouvertures
# suivantes sont notées (nombre, numéros), aucune perdue, et dites dans l'e-mail suivant.
printf '%s\n%s\n%s\n' "$p2" "$p2" "$p1" >"$w/evenements"
: >"$w/courriels"
"$P" surveiller >"$w/ouverture2.out" 2>&1 || true
[ "$(mails)" = 0 ] || ko "ouverture2 : $(mails) e-mail(s) moins de 10 min après le précédent"
read -r nb nums _ <"$w/alerte/piege-ouvertures" 2>/dev/null || true
[ "${nb:-}" = 4 ] && [ "${nums:-}" = 2,1 ] || ko "ouverture2 : ouvertures notées « $(cat "$w/alerte/piege-ouvertures" 2>/dev/null) »"
[ "$(stat -c %a "$w/alerte/piege-ouvertures")" = 600 ] || ko "ouverture2 : ouvertures en $(stat -c %a "$w/alerte/piege-ouvertures")"
sans_chemin "$w/alerte/piege-ouvertures" "$w/ouverture2.out"
# Rafale (40 ouvertures, 11 min après le dernier e-mail) : un seul e-mail, qui dit tout.
read -r envoi k quand <"$w/alerte/piege"
printf '%s %s %s\n' "$((quand - 660))" "$k" "$((quand - 660))" >"$w/alerte/piege"
p3=$(sed -n 3p "$L")
{ for _ in $(seq 39); do printf '%s\n' "$p1"; done; printf '%s\n' "$p3"; } >"$w/evenements"
: >"$w/courriels"
"$P" surveiller >"$w/rafale.out" 2>&1 || true
[ "$(mails)" = 1 ] || ko "rafale : $(mails) e-mail(s) au lieu de 1"
# L'e-mail (à la première ouverture de la rafale) dit les ouvertures regroupées jusque-là ; les
# suivantes sont comptées, dites dans le prochain.
grep -qF ': 5 ouverture(s), piège(s) n°2,1.' "$w/courriels" || ko "rafale : ouvertures regroupées absentes de l'e-mail"
grep -qF 'piège n°1 a été ouvert' "$w/courriels" || ko "rafale : première ouverture absente"
read -r nb nums _ <"$w/alerte/piege-ouvertures" 2>/dev/null || true
[ "${nb:-}" = 44 ] && [ "${nums:-}" = 2,1,3 ] || ko "rafale : ouvertures perdues « $(cat "$w/alerte/piege-ouvertures" 2>/dev/null) »"
# I5 : la PREMIÈRE ouverture depuis la pose est gardée (4e champ ; fenêtre de l'enquête, A10),
# la dernière avance : « <nombre> <n°…> <dernière> <première> ».
read -r _ _ der prem <"$w/alerte/piege-ouvertures" 2>/dev/null || true
[[ ${prem:-} =~ ^[0-9]+$ ]] && [ "$prem" = "$quand" ] || ko "premiere_ouverture : première ouverture « ${prem:-} » au lieu de $quand"
[[ ${der:-} =~ ^[0-9]+$ ]] && [ "$der" -ge "$quand" ] || ko "premiere_ouverture : dernière ouverture « ${der:-} »"
# Ancien format (3 champs) : la dernière connue sert de première.
cp "$w/alerte/piege-ouvertures" "$w/ouvertures.sauve"
# Disque plein : l'échec est rendu, les ouvertures déjà notées restent.
(
	# shellcheck disable=SC2034 # lue par ecrire_etat
	etat_alerte=$w/alerte
	eval "$(sed -n '/^ecrire_etat() {$/,/^}$/p' "$P")"
	trap '' XFSZ
	ulimit -f 0
	if ecrire_etat piege-ouvertures "1 1 1 1" 2>/dev/null; then exit 1; fi
) || ko "disque plein : ouverture dite notée"
cmp -s "$w/alerte/piege-ouvertures" "$w/ouvertures.sauve" || ko "disque plein : ouvertures déjà notées perdues"
rm -f -- "$w/alerte/piege-ouvertures.neuf"
cp "$w/alerte/piege" "$w/piege.sauve"
printf '3 2 %s\n' $((quand - 50)) >"$w/alerte/piege-ouvertures"
printf '%s\n' "$p1" >"$w/evenements"
"$P" surveiller >/dev/null 2>&1 || true
read -r _ _ _ prem <"$w/alerte/piege-ouvertures" 2>/dev/null || true
[ "${prem:-}" = $((quand - 50)) ] || ko "premiere_ouverture : ancien format, première « ${prem:-} »"
cp "$w/ouvertures.sauve" "$w/alerte/piege-ouvertures"
cp "$w/piege.sauve" "$w/alerte/piege"
# I5 : drapeau daté de plus de 5 min dans le futur (horloge corrigée) : périmé, e-mail envoyé.
printf '%s 2 %s\n' "$(($(date +%s) + 5 * 86400))" "$(($(date +%s) + 5 * 86400))" >"$w/alerte/piege"
printf '%s\n' "$p1" >"$w/evenements"
: >"$w/courriels"
"$P" surveiller >"$w/futur.out" 2>&1 || true
[ "$(mails)" = 1 ] || ko "futur : drapeau daté dans le futur qui fait taire les pièges ($(mails) e-mail)"
grep -qF ': 45 ouverture(s), piège(s) n°2,1,3.' "$w/courriels" || ko "futur : ouvertures de la rafale absentes de l'e-mail suivant"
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
# M10 : contrôle d'intégrité de plus de 30 min (bloqué ?) : les ouvertures ne sont plus ignorées.
rm -f "$w/alerte/piege" "$w/stop"
touch -d '-31 min' "$w/integ/integrite-en-cours"
flock "$w/integ/verrou" -c "i=0; while [ ! -e '$w/stop' ] && [ \$i -lt 400 ]; do sleep 0.05; i=\$((i + 1)); done" &
verrou=$!
sleep 0.2
: >"$w/courriels"
"$P" surveiller >"$w/long.out" 2>&1 || true
touch "$w/stop"
wait "$verrou" || true
[ "$(mails)" = 1 ] || ko "integrite_longue : ouverture ignorée pendant un contrôle de plus de 30 min"
rm -f "$w/integ/integrite-en-cours" "$w/stop"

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
cp -R "$here/systemd" "$depot/deploy/"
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
