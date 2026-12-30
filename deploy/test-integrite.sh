#!/usr/bin/env bash
# Banc d'essai de deploy/integrite.sh (make lint-deploy, job deploy-lint) : un faux système dans
# un dossier temporaire (racine préfixée), le vrai AIDE (paquet aide, exigé), dpkg, sshd, Docker
# et /proc remplacés par des sorties fixes ; les e-mails sont recueillis dans un fichier (aucun
# réseau). On vérifie : base refaite ; rien de changé → silence ; fichier changé, ajouté ou
# secret modifié → « URGENT intégrité » avec le chemin ; mise à jour d'un paquet officiel →
# base mise à jour sans alerte ; image, bases de données, conformité ; aucun contenu, aucun
# secret ni adresse IP dans les sorties.
set -euo pipefail
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
command -v aide >/dev/null 2>&1 || {
	echo "test-integrite : AIDE absent (apt-get install --no-install-recommends aide)" >&2
	exit 3
}
w=$(mktemp -d)
trap 'rm -rf -- "$w"' EXIT
echec=0
ko() {
	printf 'ÉCHEC : %s\n' "$*" >&2
	echec=1
}
SECRET=valeur-secrete-de-test-7f3a
IP=203.0.113.77
moi=$(id -u):$(id -g)

# Copie du dépôt (scripts, compose.yaml, versions des schémas) : .release y est écrit.
depot=$w/depot
mkdir -p "$depot/deploy" "$depot/server/internal/compte" \
	"$depot/server/internal/boites" "$depot/server/internal/historique"
cp "$here"/integrite.sh "$here"/courriel.sh "$here"/lire-env.sh "$here"/journaux.sh "$here"/compose.yaml "$depot/deploy/"
printf 'package compte\n\nconst VersionBase = 5\n' >"$depot/server/internal/compte/base.go"
printf 'package boites\n\nconst VersionBase = 1\n' >"$depot/server/internal/boites/base.go"
printf 'package historique\n\nconst Version = 1\n' >"$depot/server/internal/historique/historique.go"
D=sha256:$(printf 'a%.0s' {1..64})
printf '%s\n' "$D" >"$depot/deploy/.release"

# Faux système.
r=$w/r
mkdir -p "$r/etc/ssh" "$r/etc/pam.d" "$r/etc/shhdrop" "$r/etc/systemd/system/timers.target.wants" \
	"$r/root/.ssh" "$r/home/debian/.ssh" "$r/usr/bin" "$r/usr/sbin" "$r/usr/local/bin" "$r/var/lib/dpkg/info" \
	"$r/srv/shhdrop/data" "$r/srv/shhdrop/caddy" "$r/srv/shhdrop/secrets"
printf 'root:x:0:0:root:/root:/bin/bash\ndebian:x:1000:1000::/home/debian:/bin/bash\nnobody:x:65534:65534::/nonexistent:/usr/sbin/nologin\n' >"$r/etc/passwd"
printf 'Include /etc/ssh/sshd_config.d/*.conf\n# Retiré par Shhdrop : Subsystem sftp /usr/lib/openssh/sftp-server\n' >"$r/etc/ssh/sshd_config"
printf 'moduli-v1\n' >"$r/etc/ssh/moduli"
printf '@include common-session\nsession optional pam_exec.so quiet type=open_session /bin/bash -p /opt/shhdrop/deploy/ssh-connexion.sh\n' >"$r/etc/pam.d/sshd"
printf '[Journal]\nStorage=volatile\nMaxRetentionSec=1h\nMaxFileSec=15min\n' >"$r/etc/systemd/journald.conf"
ln -s /etc/systemd/system/shhdrop-journal.timer "$r/etc/systemd/system/timers.target.wants/shhdrop-journal.timer"
printf 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIexemple proprietaire\n' >"$r/home/debian/.ssh/authorized_keys"
printf 'binaire\n' >"$r/usr/bin/ls"
printf '%s\n' "$SECRET" >"$r/etc/shhdrop/alerte_smtp_mdp"
printf '%s\n' "$SECRET" >"$r/srv/shhdrop/secrets/shh_comptes_cle"
# dpkg : ls (paquet coreutils) et moduli (fichier de configuration d'openssh-server).
printf '/usr/bin/ls\n/bin/ls\n' >"$r/var/lib/dpkg/info/coreutils.list"
printf '%s  bin/ls\n' "$(md5sum <"$r/usr/bin/ls" | cut -d' ' -f1)" >"$r/var/lib/dpkg/info/coreutils.md5sums"
printf '/etc/ssh/moduli\n' >"$r/var/lib/dpkg/info/openssh-server.list"
conffile() { printf 'Package: openssh-server\nStatus: install ok installed\nConffiles:\n /etc/ssh/moduli %s\n\n' "$(md5sum <"$r/etc/ssh/moduli" | cut -d' ' -f1)" >"$r/var/lib/dpkg/status"; }
conffile
# Base SQLite factice : en-tête de 100 octets, version du schéma 5 à l'octet 60.
base() { # <fichier> <version>
	{
		printf 'SQLite format 3\0'
		head -c 44 /dev/zero
		# shellcheck disable=SC2059 # octet calculé, écrit par printf (\\xHH)
		printf "\\x00\\x00\\x00\\x$(printf %02x "$2")"
		head -c 36 /dev/zero
	} >"$1"
	chmod 0600 "$1"
}
base "$r/srv/shhdrop/data/comptes.db" 5
base "$r/srv/shhdrop/data/messagerie.db" 1
base "$r/srv/shhdrop/data/stats.db" 1
chmod 0700 "$r/srv/shhdrop/data" "$r/srv/shhdrop/caddy"
# /proc : le serveur (/shhdrop) a comptes.db ouverte en écriture : normal.
proc=$w/proc
mkdir -p "$proc/100/fd" "$proc/100/fdinfo"
ln -s /shhdrop "$proc/100/exe"
ln -s /srv/shhdrop/data/comptes.db "$proc/100/fd/3"
printf 'pos:\t0\nflags:\t0100002\n' >"$proc/100/fdinfo/3"
# Docker : le serveur et Caddy sur l'image vérifiée.
cat >"$w/docker" <<EOF
#!/usr/bin/env bash
case "\$1 \$2" in
"ps -q") cat "$w/docker-ps" ;;
"inspect -f") grep "^\$4 " "$w/docker-inspect" | cut -d' ' -f2- ;;
"image inspect") case "\$5" in "ghcr.io/skoow/shhgone@$D") echo sha256:image-serveur ;; *) exit 1 ;; esac ;;
esac
EOF
chmod +x "$w/docker"
printf 'c1\nc2\n' >"$w/docker-ps"
printf 'c1 /shhdrop-shhdrop-1 ghcr.io/skoow/shhgone@%s sha256:image-serveur\nc2 /shhdrop-caddy-1 ghcr.io/skoow/shhgone@%s sha256:image-serveur\n' "$D" "$D" >"$w/docker-inspect"

cat >"$w/env" <<EOF
SHH_DATA_ROOT=/srv/shhdrop
SHH_ALERTE_A=alerte@exemple.test
SHH_ALERTE_SMTP_HOST=smtp.exemple.test
SHH_ALERTE_SMTP_USER=u
SHH_ALERTE_FROM=a@exemple.test
EOF
export SHH_ENV_FILE=$w/env SHH_INTEGRITE_RACINE=$r SHH_INTEGRITE_ETAT=$w/etat SHH_INTEGRITE_PROC=$proc
export SHH_INTEGRITE_DOCKER=$w/docker SHH_INTEGRITE_MONTE=oui SHH_INTEGRITE_COMPTE=$moi
export SHH_INTEGRITE_SSHD_T='printf "loglevel QUIET\npasswordauthentication no\nkbdinteractiveauthentication no\n"'
export SHH_INTEGRITE_DPKG_VERIFY='true'
export SHH_COURRIEL_ENVOI=". '$depot/deploy/courriel.sh'; courriel_lisible >>'$w/courriels'"
export PAM_RHOST=$IP SSH_CONNECTION="$IP 50000 192.0.2.1 22"

# lance <nom> <commande…> : sortie dans $w/<nom>.out, e-mails de ce passage dans $w/<nom>.mail.
lance() {
	local n=$1
	shift
	: >"$w/courriels"
	"$depot/deploy/integrite.sh" "$@" >"$w/$n.out" 2>"$w/$n.err" || ko "$n : code $? ($(cat "$w/$n.err"))"
	cp "$w/courriels" "$w/$n.mail"
}
etat() { sed -n "s/^$1=//p" "$w/etat/etat"; }
propre() { # aucune valeur de secret, aucune adresse IP, aucune empreinte de fichier
	local f
	for f in "$w/$1.out" "$w/$1.err" "$w/$1.mail" "$w/etat/etat"; do
		grep -qF "$SECRET" "$f" && ko "$1 : valeur d'un secret dans $(basename "$f")"
		grep -qF "$IP" "$f" && ko "$1 : adresse IP dans $(basename "$f")"
		grep -qE '[A-Za-z0-9+/]{43}=' "$f" && ko "$1 : empreinte de fichier dans $(basename "$f")"
	done
	return 0
}

# 1. Première base : liste affichée, aucun e-mail (bilan du lundi), état ok, image vérifiée.
lance base refaire "première installation"
[ ! -s "$w/base.mail" ] || ko "base : e-mail envoyé ($(grep Subject "$w/base.mail"))"
grep -q "première installation" "$w/etat/journal-base" || ko "base : absente du journal (bilan du lundi)"
[ "$(etat resultat)" = ok ] || ko "base : état $(etat resultat)"
[ "$(etat image)" = ok ] || ko "base : image $(etat image)"
b1=$(etat base)
[[ $b1 =~ ^[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}$ ]] || ko "base : empreinte « $b1 »"
grep -q "Base d'intégrité : $b1 (précédente : aucune)" "$w/base.out" || ko "base : empreinte non affichée"
propre base
# tutoiement (A20) : texte affiché par refaire.
grep -qE '\b(vous|votre|vos)\b' "$w/base.out" && ko "tutoiement : vouvoiement dans la sortie de refaire ($(grep -aE '\b(vous|votre|vos)\b' "$w/base.out"))"

# 2. Rien de changé : silence (aucun e-mail), même empreinte.
lance rien verifier
[ ! -s "$w/rien.mail" ] || ko "rien : e-mail envoyé sans changement : $(grep Subject "$w/rien.mail")"
[ "$(etat resultat)" = ok ] || ko "rien : état $(etat resultat) ($(cat "$w/rien.out"))"
[ "$(etat base)" = "$b1" ] || ko "rien : empreinte changée"
propre rien

# 3. Fichiers changés : configuration SSH, clé ajoutée, binaire hors paquet, secret du volume.
printf 'PermitRootLogin yes\n%s\n' "$SECRET" >>"$r/etc/ssh/sshd_config"
printf 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIattaquant\n' >>"$r/home/debian/.ssh/authorized_keys"
printf 'porte\n' >"$r/usr/bin/porte"
# Nom de fichier choisi par un intrus, avec du HTML : échappé dans la partie HTML de l'e-mail.
printf 'x\n' >"$r/usr/bin/<b>piege\"'"
printf 'autre-%s\n' "$SECRET" >"$r/srv/shhdrop/secrets/shh_comptes_cle"
lance change verifier
grep -q '^Subject: Shhgone URGENT intégrité : ' "$w/change.mail" || ko "change : pas d'URGENT"
h=$(sed -n '/^Content-Type: text\/html; charset=utf-8$/,/^--=_shhgone_/p' "$w/change.mail")
grep -qF 'class="gravite" style="background:#c4161c;' <<<"$h" || ko "change : bandeau rouge absent du HTML"
grep -qF '>Urgent</td>' <<<"$h" || ko "change : niveau « Urgent » absent du HTML"
grep -qF '/usr/bin/&lt;b&gt;piege&quot;&#39;' <<<"$h" || ko "change : nom de fichier piégé absent ou non échappé dans le HTML ($(grep -o 'usr/bin/[^ ]*piege[^ ]*' "$w/change.mail" | head -3))"
grep -qF '<b>piege' <<<"$h" && ko "change : HTML d'un nom de fichier inséré tel quel"
for p in "changé : /etc/ssh/sshd_config" "changé : /home/debian/.ssh/authorized_keys" "ajouté : /usr/bin/porte" \
	"changé : /srv/shhdrop/secrets/shh_comptes_cle"; do
	grep -qF -- "- $p" "$w/change.mail" || ko "change : « $p » absent de l'e-mail"
done
[ "$(etat resultat)" = alerte ] || ko "change : état $(etat resultat)"
[ -z "$(etat courriel)" ] || ko "change : contrôle de la nuit (e-mail envoyé) noté courriel=$(etat courriel)"
[ "$(etat base)" = "$b1" ] || ko "change : la base a changé malgré une différence"
propre change
# integrite_modele : modèle des e-mails de problème (raison, explication, commande d'urgence
# au vrai chemin du dépôt, jamais /opt/shhdrop en dur).
t=$(sed -n '/^Content-Type: text\/plain; charset=utf-8$/,/^--=_shhgone_/p' "$w/change.mail")
# (courriel.sh : la raison ouvre le résumé.)
[ "$(sed -n '/^Résumé$/{n;p;q;}' <<<"$t")" = "Le contrôle d'intégrité a trouvé un écart." ] || ko "integrite_modele : raison absente du début du résumé"
grep -qxF '  $ sudo '"$depot"'/deploy/urgence.sh integrite' <<<"$t" || ko "integrite_modele : commande urgence.sh integrite absente ou au mauvais chemin"
grep -q '^Ce que tu dois faire$' <<<"$t" || ko "integrite_modele : bloc « Ce que tu dois faire » absent"
grep -q 'sudo deploy/' "$w/change.mail" && ko "integrite_modele : chemin relatif « sudo deploy/ » dans l'e-mail"
# integrite_sans_refaire (A1, I7) : l'e-mail ne propose jamais « refaire » (qui accepte tout sans
# tri) ni « deploy.sh la refait / le réinstalle » : seulement urgence.sh integrite, qui trie.
grep -qE 'integrite\.sh refaire|deploy\.sh (la refait|le réinstalle|l.installe)' "$w/change.mail" && ko "integrite_sans_refaire : l'e-mail propose de refaire la base sans tri ($(grep -aE 'refaire|deploy\.sh' "$w/change.mail" | head -n 3))"
grep -qF '/opt/shhdrop' "$w/change.mail" && ko "integrite_modele : /opt/shhdrop en dur"
grep -qF ">Le contrôle d&#39;intégrité a trouvé un écart.</div>" <<<"$h" || ko "integrite_modele : raison absente du résumé HTML"
grep -qF 'class="faire"' <<<"$h" || ko "integrite_modele : rectangle « Ce que tu dois faire » absent du HTML"
grep -qE 'vous|votre|vos ' <<<"$t" && ko "integrite_modele : vouvoiement dans l'e-mail"
# Toujours là la nuit suivante (la base n'a pas pris le changement).
lance change2 verifier
grep -q 'URGENT intégrité' "$w/change2.mail" || ko "change2 : différence oubliée"

# 4. Réinitialisation après une mise à jour légitime (deploy.sh) : la liste acceptée est dite,
#    puis plus rien.
lance refaite refaire "deploy.sh web-v1.2.3"
grep -qF -- "- changé : /etc/ssh/sshd_config" "$w/refaite.out" || ko "refaite : changement accepté non listé"
b2=$(etat base)
[ "$b2" != "$b1" ] || ko "refaite : même empreinte"
grep -q "Base d'intégrité : $b2 (précédente : $b1)" "$w/refaite.out" || ko "refaite : chaîne des empreintes"
propre refaite
lance apres verifier
[ ! -s "$w/apres.mail" ] || ko "apres : e-mail après réinitialisation : $(grep Subject "$w/apres.mail")"

# audit_rules_genere (A2) : /etc/audit/audit.rules et sa copie .prev, réécrits par augenrules au
# démarrage depuis rules.d (contrôlé), sont hors de la base : un redémarrage qui charge de
# nouvelles règles ne donne aucune différence. rules.d et auditd.conf restent contrôlés.
mkdir -p "$r/etc/audit/rules.d"
printf -- '-D\n' >"$r/etc/audit/rules.d/shhdrop.rules"
printf 'log_file = /run/shhdrop-audit/audit.log\n' >"$r/etc/audit/auditd.conf"
printf -- '-D\n' >"$r/etc/audit/audit.rules"
lance audit-base refaire "règles d'audit"
printf -- '-D\n-w /root/env.bak -p rwa -k piege\n' >"$r/etc/audit/audit.rules"
printf -- '-D\n' >"$r/etc/audit/audit.rules.prev"
chmod 0600 "$r/etc/audit/audit.rules"
lance audit-genere verifier
[ ! -s "$w/audit-genere.mail" ] || ko "audit_rules_genere : alerte pour audit.rules réécrit par augenrules ($(grep -a '^- ' "$w/audit-genere.mail" | head -n 3))"
[ "$(etat resultat)" = ok ] || ko "audit_rules_genere : état $(etat resultat)"
printf -- '-D\n-w /tmp -p rwa\n' >"$r/etc/audit/rules.d/shhdrop.rules"
printf 'log_file = /var/log/audit/audit.log\n' >"$r/etc/audit/auditd.conf"
lance audit-regles verifier
grep -qF -- "- changé : /etc/audit/rules.d/shhdrop.rules" "$w/audit-regles.mail" || ko "audit_rules_genere : rules.d plus contrôlé"
grep -qF -- "- changé : /etc/audit/auditd.conf" "$w/audit-regles.mail" || ko "audit_rules_genere : auditd.conf plus contrôlé"
rm -rf "$r/etc/audit"
lance audit-fin refaire "règles d'audit retirées"

# liste_longue (B5) : plus de 200 différences : la liste s'arrête à 200, avec le nombre des
# autres, sans renvoyer à « integrite.sh verifier » (qui enverrait un URGENT de plus et ne donne
# pas plus de 200 lignes non plus).
mkdir -p "$r/usr/local/lib/beaucoup"
for i in $(seq 1 205); do : >"$r/usr/local/lib/beaucoup/f$i"; done
lance longue verifier
grep -qE -- "^- … et [0-9]+ autre\(s\)" "$w/longue.mail" || ko "liste_longue : nombre des autres absent ($(grep -a -- '- …' "$w/longue.mail"))"
grep -qF 'integrite.sh verifier' "$w/longue.mail" && ko "liste_longue : renvoi à integrite.sh verifier"
# liste_entiere : sans e-mail (deploy.sh, urgence.sh), toutes les lignes : deploy.sh ne pouvait
# pas accepter des lignes non listées (installation de la 1.0.5 arrêtée, 10 décembre).
lance longue-entiere verifier --sans-courriel
[ "$(grep -c -- '^- .*/usr/local/lib/beaucoup/f' "$w/longue-entiere.out")" -ge 205 ] || ko "liste_entiere : liste coupée ($(grep -c -- '^- ' "$w/longue-entiere.out") lignes)"
grep -qE -- "^- … et [0-9]+ autre\(s\)" "$w/longue-entiere.out" && ko "liste_entiere : « … et N autre(s) » sans e-mail"
rm -rf "$r/usr/local/lib/beaucoup"
lance longue-fin refaire "fichiers retirés"

# 5. Mise à jour automatique d'un paquet officiel (fichier de configuration identique au
#    paquet) : pas d'alerte, base mise à jour seule, sans e-mail (bilan du lundi).
printf 'moduli-v2\n' >"$r/etc/ssh/moduli"
conffile
lance paquet verifier
grep -q 'URGENT' "$w/paquet.mail" && ko "paquet : URGENT pour une mise à jour officielle"
[ ! -s "$w/paquet.mail" ] || ko "paquet : e-mail pour une mise à jour officielle ($(grep Subject "$w/paquet.mail"))"
grep -q "mises à jour des paquets officiels" "$w/etat/journal-base" || ko "paquet : absente du journal (bilan du lundi)"
[ "$(etat resultat)" = ok ] || ko "paquet : état $(etat resultat)"
b3=$(etat base)
[ "$b3" != "$b2" ] || ko "paquet : base inchangée"
lance paquet2 verifier
[ ! -s "$w/paquet2.mail" ] || ko "paquet2 : bavard"
# Même fichier, contenu qui n'est PAS celui du paquet : différence.
printf 'moduli-pirate\n' >"$r/etc/ssh/moduli"
lance pirate verifier
grep -qF -- "- changé : /etc/ssh/moduli" "$w/pirate.mail" || ko "pirate : conffile modifié non signalé"
printf 'moduli-v2\n' >"$r/etc/ssh/moduli"

# 5 bis. Droits d'un fichier de paquet changés (setuid), contenu identique au paquet : jamais
#    « officiel », différence signalée ; la base ne le prend pas (moduli : contenu identique au
#    fichier de configuration du paquet, accepté seul juste avant).
chmod u+s "$r/etc/ssh/moduli"
lance suid verifier
grep -qF -- "- changé-droits : /etc/ssh/moduli" "$w/suid.mail" || ko "suid : setuid sur un binaire de paquet non signalé ($(grep -a moduli "$w/suid.out" || true))"
[ "$(etat resultat)" = alerte ] || ko "suid : état $(etat resultat)"
b4=$(etat base)
# refaire --attendu : la liste du moment doit être celle qui a été affichée.
printf 'changé : /etc/ssh/sshd_config\n' >"$w/attendu"
if "$depot/deploy/integrite.sh" refaire --attendu "$w/attendu" "liste fausse" >"$w/att1.out" 2>&1; then ko "attendu : liste différente acceptée"; fi
grep -qF "/etc/ssh/moduli" "$w/att1.out" || ko "attendu : différence en plus non dite ($(cat "$w/att1.out"))"
[ "$(etat base)" = "$b4" ] || ko "attendu : base changée malgré le refus"
grep -q "liste fausse" "$w/etat/journal-base" && ko "attendu : refus noté au journal"
printf 'changé-droits : /etc/ssh/moduli\n' >"$w/attendu"
lance att2 refaire --attendu "$w/attendu" "liste juste"
[ "$(etat base)" != "$b4" ] || ko "attendu : liste juste refusée ($(cat "$w/att2.err"))"
# phrase_env (I3) : urgence.sh phrase réécrit deploy/.env et le remet en 0600. Sortie réelle
# (vrai AIDE) : .env en 0644 avant → « changé-droits : » (pas « changé : ») ; déjà en 0600 →
# « changé : ». La liste attendue d'urgence.sh doit être celle-là (test-urgence.sh).
envp=/opt/shhdrop/deploy/.env
mkdir -p "$r/opt/shhdrop/deploy"
printf 'SHH_DOMAIN=exemple.test\n' >"$r$envp"
chmod 0644 "$r$envp"
lance env-base refaire "essai .env"
printf "SHH_DOMAIN=exemple.test\nSHH_ALERTE_PHRASE='essai'\n" >"$r$envp"
chmod 0600 "$r$envp"
lance env-liste verifier --sans-courriel
grep -qxF -- "- changé-droits : $envp" "$w/env-liste.out" || ko "phrase_env : 0644 → 0600 pas « changé-droits » ($(grep -aF "$envp" "$w/env-liste.out"))"
printf 'changé : %s\n' "$envp" >"$w/attendu"
if "$depot/deploy/integrite.sh" refaire --attendu "$w/attendu" "phrase" >"$w/env1.out" 2>&1; then ko "phrase_env : « changé : » accepté pour des droits changés"; fi
printf 'changé-droits : %s\n' "$envp" >"$w/attendu"
b5=$(etat base)
lance env-droits refaire --attendu "$w/attendu" "phrase de reconnaissance"
[ "$(etat base)" != "$b5" ] || ko "phrase_env : « changé-droits : » refusé ($(cat "$w/env-droits.err"))"
printf "SHH_DOMAIN=exemple.test\nSHH_ALERTE_PHRASE='autre'\n" >"$r$envp"
lance env-contenu verifier --sans-courriel
grep -qxF -- "- changé : $envp" "$w/env-contenu.out" || ko "phrase_env : 0600 → 0600 pas « changé » ($(grep -aF "$envp" "$w/env-contenu.out"))"
printf 'changé : %s\n' "$envp" >"$w/attendu"
lance env-refait refaire --attendu "$w/attendu" "phrase de reconnaissance"
rm -rf "${r:?}/opt/shhdrop"
lance env-fin refaire "fin de l'essai .env"
chmod u-s "$r/etc/ssh/moduli"
lance att3 refaire "setuid retiré"

# 5 bis b. Liens : celui d'un paquet n'est accepté que si ce paquet a changé depuis la base ; celui
#    d'update-alternatives, que s'il mène à un choix connu de dpkg.
mkdir -p "$r/etc/alternatives" "$r/var/lib/dpkg/alternatives" "$r/var/log"
ln -s dash "$r/usr/bin/sh"
printf 'x\n' >"$r/usr/bin/dash"
printf 'x\n' >"$r/usr/bin/mawk"
printf '/usr/bin/sh\n/usr/bin/dash\n' >"$r/var/lib/dpkg/info/dash.list"
printf '%s  usr/bin/dash\n' "$(md5sum <"$r/usr/bin/dash" | cut -d' ' -f1)" >"$r/var/lib/dpkg/info/dash.md5sums"
printf '/usr/bin/mawk\n' >"$r/var/lib/dpkg/info/mawk:amd64.list"
printf 'auto\n/usr/bin/awk\n\n/usr/bin/mawk\n5\n' >"$r/var/lib/dpkg/alternatives/awk"
ln -s /etc/alternatives/awk "$r/usr/bin/awk"
ln -s /usr/bin/gawk "$r/etc/alternatives/awk"
printf '%s upgrade dash:amd64 1 2\n' "$(date -d '-2 days' '+%F %T')" >"$r/var/log/dpkg.log"
lance liens-base refaire "liens"
ln -sfn /var/lib/x/evil "$r/usr/bin/sh"
ln -sfn /var/lib/x/evil "$r/etc/alternatives/awk"
lance liens verifier
for p in /usr/bin/sh /etc/alternatives/awk; do
	grep -qF -- "- changé : $p" "$w/liens.mail" || ko "liens : $p détourné non signalé ($(cat "$w/liens.out"))"
done
ln -sfn bash "$r/usr/bin/sh"
ln -sfn /usr/bin/mawk "$r/etc/alternatives/awk"
printf '%s upgrade dash:amd64 2 3\n' "$(date -d '+1 min' '+%F %T')" >>"$r/var/log/dpkg.log"
lance liens-maj verifier
[ ! -s "$w/liens-maj.mail" ] && [ "$(etat resultat)" = ok ] || ko "liens : mise à jour officielle signalée ($(grep -a '^- ' "$w/liens-maj.out"))"
# Détournés vers un fichier qu'AIDE ne surveille pas, paquet à jour ou non ; déclaré par update-alternatives,
# posé dans un dossier que lui n'emploie jamais, ou sorti de /etc/alternatives par « .. » : tous signalés.
ln -sfn ../../var/tmp/evil "$r/usr/bin/sh"
ln -sfn /etc/alternatives/../../var/tmp/evil "$r/usr/bin/awk"
ln -s /etc/alternatives/awk "$r/usr/bin/inconnu"
ln -s /etc/alternatives/../../var/tmp/evil "$r/root/.ssh/authorized_keys2"
ln -s /etc/alternatives/awk "$r/home/debian/.bash_profile"
lance liens-ailleurs verifier
for l in "changé : /usr/bin/sh" "changé : /usr/bin/awk" "ajouté : /usr/bin/inconnu" "ajouté : /root/.ssh/authorized_keys2" \
	"ajouté : /home/debian/.bash_profile"; do
	grep -qF -- "- $l" "$w/liens-ailleurs.mail" || ko "liens : « $l » non signalé ($(cat "$w/liens-ailleurs.out"))"
done
rm -f "$r/usr/bin/inconnu" "$r/usr/bin/awk" "$r/root/.ssh/authorized_keys2" "$r/home/debian/.bash_profile"
ln -sfn bash "$r/usr/bin/sh"
lance liens-sans refaire "liens retirés"
# Nouveau choix posé par update-alternatives : accepté.
ln -s /etc/alternatives/awk "$r/usr/bin/awk"
lance liens-pose verifier
[ ! -s "$w/liens-pose.mail" ] && [ "$(etat resultat)" = ok ] || ko "liens : lien d'update-alternatives signalé ($(grep -a '^- ' "$w/liens-pose.out"))"
# Passage à l'heure d'hiver : base à 2 h 50 (été), paquet mis à jour à 2 h 10 (hiver), 20 min après.
mkdir -p "$w/hiver/tmp" "$w/hiver/var/log" "$w/hiver/var/lib/dpkg/info"
echo "$(date -d 2026-10-25T00:50:00Z +%s) x" >"$w/hiver/journal-base"
echo "2026-10-25 02:10:00 upgrade dash:amd64 1 2" >"$w/hiver/var/log/dpkg.log"
{
	printf 'r=%q etat=%q tmp=%q now=%s\n' "$w/hiver" "$w/hiver" "$w/hiver/tmp" "$(date -d 2026-10-26T03:00:00Z +%s)"
	sed -n '/^usrmerge() /p;/^preparer_paquets() {$/,/^}$/p' "$here/integrite.sh"
	echo preparer_paquets
} >"$w/hiver/essai"
TZ=Europe/Paris bash "$w/hiver/essai" 2>/dev/null || true
grep -qx dash "$w/hiver/tmp/recents" || ko "heure d'hiver : mise à jour officielle prise pour antérieure à la base"
# Fichier ajouté par un paquet dont les sommes sont encore sous « bin/ » (/usr fusionné).
printf 'neuf\n' >"$r/usr/bin/neuf"
printf '/bin/neuf\n' >"$r/var/lib/dpkg/info/neuf.list"
printf '%s  bin/neuf\n' "$(md5sum <"$r/usr/bin/neuf" | cut -d' ' -f1)" >"$r/var/lib/dpkg/info/neuf.md5sums"
lance sommes-bin verifier
[ ! -s "$w/sommes-bin.mail" ] || ko "sommes_bin : fichier officiel signalé ($(grep -a '^- ' "$w/sommes-bin.out"))"

# 5 ter. Liste illisible pendant refaire (AIDE en erreur au contrôle, ou rapport qui fait échouer la
#    lecture des entrées) : arrêt, code non nul, rien d'écrit ni remplacé.
printf 'changé-pour-voir\n' >>"$r/etc/ssh/sshd_config"
for panne in erreur entrees; do
	cat >"$w/aide-panne" <<EOF2
#!/usr/bin/env bash
for a in "\$@"; do
	if [ "\$a" = --check ]; then
		if [ "$panne" = erreur ]; then echo "AIDE : erreur de lecture" >&2; exit 17; fi
		# Des différences annoncées (code 4), mais aucune entrée lisible (format inattendu).
		printf 'Changed entries:\nentrée sans chemin\n'
		exit 4
	fi
done
exec aide "\$@"
EOF2
	chmod +x "$w/aide-panne"
	b5=$(etat base)
	cp "$w/etat/systeme.db" "$w/systeme.avant"
	cp "$w/etat/dpkg-acceptes" "$w/dpkg.avant" 2>/dev/null || : >"$w/dpkg.avant"
	jb=$(wc -l <"$w/etat/journal-base")
	c=0
	SHH_INTEGRITE_AIDE=$w/aide-panne "$depot/deploy/integrite.sh" refaire "panne $panne" >"$w/panne.out" 2>&1 || c=$?
	[ "$c" != 0 ] || ko "refaire_panne ($panne) : code 0"
	[ "$(etat base)" = "$b5" ] || ko "refaire_panne ($panne) : base changée"
	cmp -s "$w/systeme.avant" "$w/etat/systeme.db" || ko "refaire_panne ($panne) : systeme.db remplacée"
	cmp -s "$w/dpkg.avant" "$w/etat/dpkg-acceptes" || ko "refaire_panne ($panne) : dpkg-acceptes réécrit"
	[ "$(wc -l <"$w/etat/journal-base")" = "$jb" ] || ko "refaire_panne ($panne) : journal écrit"
	grep -q "rien n'est accepté" "$w/panne.out" || ko "refaire_panne ($panne) : message absent ($(tail -n 2 "$w/panne.out"))"
done
# Une entrée de moins que ce qu'annonce le résumé d'AIDE (« Added entries: 1 » mais aucune ligne
# lue pour ce fichier) : refaire refuse sans rien écrire ; verifier le signale.
printf 'x\n' >"$r/usr/bin/porte2"
cat >"$w/aide-compte" <<'EOF2'
#!/usr/bin/env bash
c=0
out=$(aide "$@") || c=$?
printf '%s\n' "$out" | grep -v ': /usr/bin/porte2$'
exit "$c"
EOF2
chmod +x "$w/aide-compte"
b5=$(etat base)
cp "$w/etat/systeme.db" "$w/systeme.avant"
c=0
SHH_INTEGRITE_AIDE=$w/aide-compte "$depot/deploy/integrite.sh" refaire "compte faux" >"$w/compte.out" 2>&1 || c=$?
[ "$c" != 0 ] || ko "refaire_compte : code 0"
[ "$(etat base)" = "$b5" ] || ko "refaire_compte : base changée"
cmp -s "$w/systeme.avant" "$w/etat/systeme.db" || ko "refaire_compte : systeme.db remplacée"
grep -q "rien n'est accepté" "$w/compte.out" || ko "refaire_compte : message absent ($(tail -n 2 "$w/compte.out"))"
: >"$w/courriels"
SHH_INTEGRITE_AIDE=$w/aide-compte "$depot/deploy/integrite.sh" verifier >"$w/compte-v.out" 2>&1 || true
grep -qF "rapport d'AIDE illisible" "$w/courriels" || ko "verifier_compte : entrée manquante non signalée ($(grep -a -m3 '^- ' "$w/courriels" || true))"
[ "$(etat resultat)" = alerte ] || ko "verifier_compte : état $(etat resultat)"
rm -f "$r/usr/bin/porte2"
lance panne-fin refaire "fin des pannes"

# 5 quater. Attribut étendu ajouté (capacités : security.capability ; en essai sans root, un
#    attribut user.*, que seule la règle xattrs voit) sur un fichier de paquet (règles Presence et
#    Contenu) ou sur un secret du volume (règle Secret) : « changé-droits », jamais officiel, la
#    base ne le prend pas. Retiré : plus rien.
xattr() { python3 -c 'import os, sys
if sys.argv[1] == "pose": os.setxattr(sys.argv[2], "user.shhdrop-essai", b"1")
else: os.removexattr(sys.argv[2], "user.shhdrop-essai")' "$@"; }
for f in /usr/bin/ls /etc/ssh/moduli /srv/shhdrop/secrets/shh_comptes_cle; do
	b6=$(etat base)
	xattr pose "$r$f"
	lance xattr verifier
	grep -qF -- "- changé-droits : $f" "$w/xattr.mail" || ko "xattr : attribut étendu sur $f non signalé ($(grep -a "${f##*/}" "$w/xattr.out" || true))"
	[ "$(etat resultat)" = alerte ] || ko "xattr : état $(etat resultat) ($f)"
	[ "$(etat base)" = "$b6" ] || ko "xattr : base changée ($f)"
	xattr retire "$r$f"
	lance xattr-fin refaire "attribut retiré"
done
# Vraies capacités (setcap, root seulement) : cap_setuid sur un binaire de paquet.
if [ "$(id -u)" = 0 ] && command -v setcap >/dev/null 2>&1; then
	setcap cap_setuid+ep "$r/usr/bin/ls"
	lance caps verifier
	grep -qF -- "- changé-droits : /usr/bin/ls" "$w/caps.mail" || ko "caps : cap_setuid sur un binaire de paquet non signalé"
	setcap -r "$r/usr/bin/ls"
	lance caps-fin refaire "capacité retirée"
fi

# 5 quinquies. Passage à de nouvelles règles d'AIDE (installation d'une version d'integrite.sh
#    qui en ajoute) : base et configuration faites avec les anciennes règles (sans xattrs).
#    refaire (deploy.sh, à chaque installation) liste avec l'ancienne configuration (aucune
#    différence de règles prise pour un changement), puis écrit la nouvelle et refait la base :
#    aucune liste à rallonge, et la nuit suivante, l'attribut ajouté est vu.
sed -i 's/+xattrs//' "$r/etc/shhdrop/integrite-systeme.conf" "$r/etc/shhdrop/integrite-volume.conf"
aide -c "$r/etc/shhdrop/integrite-systeme.conf" --init >/dev/null 2>&1 || true
mv -f "$w/etat/systeme.db.neuf" "$w/etat/systeme.db"
aide -c "$r/etc/shhdrop/integrite-volume.conf" --init >/dev/null 2>&1 || true
mv -f "$w/etat/volume.db.neuf" "$w/etat/volume.db"
lance regles-avant verifier
[ "$(etat resultat)" = ok ] || ko "regles : anciennes règles, état $(etat resultat)"
lance regles refaire "nouvelles règles"
grep -q "depuis la précédente (chemins seulement) : 0$" "$w/regles.out" || ko "regles : changements de règles listés ($(grep -m1 'depuis la précédente' "$w/regles.out"))"
grep -q 'xattrs' "$r/etc/shhdrop/integrite-systeme.conf" || ko "regles : configuration non réécrite"
xattr pose "$r/usr/bin/ls"
lance regles-apres verifier
grep -qF -- "- changé-droits : /usr/bin/ls" "$w/regles-apres.mail" || ko "regles : attribut non vu après le passage"
xattr retire "$r/usr/bin/ls"
lance regles-fin verifier

# 6. dpkg --verify : fichier d'un paquet modifié.
export SHH_INTEGRITE_DPKG_VERIFY='printf "??5??????   /usr/bin/ls\n??5?????? c /etc/ssh/moduli\n"'
lance dpkg verifier
grep -qF -- "- fichier de paquet modifié (dpkg --verify) : /usr/bin/ls" "$w/dpkg.mail" || ko "dpkg : /usr/bin/ls non signalé"
grep -qF -- "/etc/ssh/moduli" "$w/dpkg.mail" && ko "dpkg : fichier de configuration signalé par dpkg (laissé à AIDE)"
# Écart de paquet absent de la liste affichée : refaire --attendu refuse. Accepté : plus rien,
# jusqu'à ce que le fichier change encore. Base d'une version sans empreintes : l'écart seul.
: >"$w/attendu"
b7=$(etat base)
if "$depot/deploy/integrite.sh" refaire --attendu "$w/attendu" "écart caché" >"$w/dpkg-att.out" 2>&1; then ko "dpkg : écart absent de la liste accepté"; fi
grep -qF "dpkg --verify) : /usr/bin/ls" "$w/dpkg-att.out" || ko "dpkg : écart en plus non dit ($(cat "$w/dpkg-att.out"))"
[ "$(etat base)" = "$b7" ] || ko "dpkg : base changée malgré le refus"
printf 'fichier de paquet modifié (dpkg --verify) : /usr/bin/ls\n' >"$w/attendu"
lance dpkg-att2 refaire --attendu "$w/attendu" "écart accepté"
lance dpkg-ok verifier
[ "$(etat resultat)" = ok ] || ko "dpkg : écart accepté encore signalé ($(grep -a '^- ' "$w/dpkg-ok.out"))"
printf 'encore changé\n' >>"$r/usr/bin/ls"
lance dpkg-encore verifier
grep -qF -- "dpkg --verify) : /usr/bin/ls" "$w/dpkg-encore.mail" || ko "dpkg : fichier accepté puis changé de nouveau, non signalé"
mv "$w/etat/dpkg-empreintes" "$w/empreintes"
lance dpkg-ancienne verifier
[ "$(etat resultat)" = ok ] || ko "dpkg : base d'une version précédente refusée ($(grep -a '^- ' "$w/dpkg-ancienne.out"))"
mv "$w/empreintes" "$w/etat/dpkg-empreintes"
printf 'binaire\n' >"$r/usr/bin/ls"
export SHH_INTEGRITE_DPKG_VERIFY='true'

# 7. Conteneurs : image différente, conteneur en plus.
printf 'c1 /shhdrop-shhdrop-1 ghcr.io/skoow/shhgone@%s sha256:autre\nc2 /shhdrop-caddy-1 ghcr.io/skoow/shhgone@%s sha256:image-serveur\nc3 /mineur alpine:latest sha256:x\n' "$D" "$D" >"$w/docker-inspect"
printf 'c1\nc2\nc3\n' >"$w/docker-ps"
lance image verifier
grep -qF "conteneur shhdrop-shhdrop-1 : ne tourne pas sur l'image" "$w/image.mail" || ko "image : empreinte différente non signalée"
grep -qF "conteneur mineur : image alpine:latest inattendue" "$w/image.mail" || ko "image : conteneur en plus non signalé"
[ "$(etat image)" != ok ] || ko "image : état ok"
# Caddy sur une autre image que celle du serveur (l'officielle d'avant le 21 décembre 2026) :
# inattendue ; Caddy seul en marche : serveur arrêté.
printf 'c1 /shhdrop-shhdrop-1 ghcr.io/skoow/shhgone@%s sha256:image-serveur\nc2 /shhdrop-caddy-1 caddy:2.11.9@sha256:%s sha256:image-caddy\n' "$D" "$(printf 'e%.0s' {1..64})" >"$w/docker-inspect"
printf 'c1\nc2\n' >"$w/docker-ps"
lance image verifier
grep -qF "conteneur shhdrop-caddy-1 : image caddy:2.11.9@sha256:" "$w/image.mail" || ko "image : Caddy sur une autre image non signalé"
printf 'c2 /shhdrop-caddy-1 ghcr.io/skoow/shhgone@%s sha256:image-serveur\n' "$D" >"$w/docker-inspect"
printf 'c2\n' >"$w/docker-ps"
lance image verifier
[ "$(etat image)" = "serveur arrêté" ] || ko "image : Caddy seul en marche, état $(etat image)"
printf 'c1 /shhdrop-shhdrop-1 ghcr.io/skoow/shhgone@%s sha256:image-serveur\nc2 /shhdrop-caddy-1 ghcr.io/skoow/shhgone@%s sha256:image-serveur\n' "$D" "$D" >"$w/docker-inspect"
printf 'c1\nc2\n' >"$w/docker-ps"

# 8. Bases de données : version, droits, autre programme en écriture.
base "$r/srv/shhdrop/data/comptes.db" 6
base "$r/srv/shhdrop/data/messagerie.db" 2
chmod 0640 "$r/srv/shhdrop/data/messagerie.db"
base "$r/srv/shhdrop/data/stats.db" 2
chmod 0644 "$r/srv/shhdrop/data/stats.db"
mkdir -p "$proc/200/fd" "$proc/200/fdinfo"
ln -s /usr/bin/python3 "$proc/200/exe"
ln -s /srv/shhdrop/data/stats.db "$proc/200/fd/5"
printf 'flags:\t0100002\n' >"$proc/200/fdinfo/5"
lance bases verifier
grep -qF "base comptes.db : version du schéma 6 au lieu de 5 au plus" "$w/bases.mail" || ko "bases : version non signalée"
grep -qF "base stats.db : propriétaire ou droits inattendus" "$w/bases.mail" || ko "bases : droits non signalés"
grep -qF "base messagerie.db : version du schéma 2 au lieu de 1 au plus" "$w/bases.mail" || ko "bases : version de messagerie.db non signalée"
grep -qF "base messagerie.db : propriétaire ou droits inattendus" "$w/bases.mail" || ko "bases : droits de messagerie.db non signalés"
grep -qF "base stats.db : ouverte en écriture par un autre programme que le serveur (/usr/bin/python3)" "$w/bases.mail" || ko "bases : écrivain non signalé"
base "$r/srv/shhdrop/data/comptes.db" 5
grep -qF "base stats.db : version du schéma 2 au lieu de 1 au plus" "$w/bases.mail" || ko "bases : version de stats.db non signalée"
base "$r/srv/shhdrop/data/messagerie.db" 1
base "$r/srv/shhdrop/data/stats.db" 1
rm -rf "$proc/200"
# Mise à jour arrêtée après l'avance de la copie, ou sauvegarde plus ancienne remise : le serveur
# migrera la base ; la relance ne doit pas y voir une compromission.
base "$r/srv/shhdrop/data/comptes.db" 3
lance ancienne verifier
grep -qF "version du schéma" "$w/ancienne.mail" && ko "bases : base plus ancienne que la copie signalée"
base "$r/srv/shhdrop/data/comptes.db" 5
# ecrivains_peu_de_commandes (A13, B4 de l'exercice) : un processus aux nombreux descripteurs
# (aucun sur une base) ne lance pas une commande par descripteur (chaque commande remplit le
# journal d'audit en mémoire) : quelques commandes en tout.
mkdir -p "$proc/300/fd" "$proc/300/fdinfo" "$w/espion"
ln -s /usr/bin/bavard "$proc/300/exe"
for i in $(seq 1 60); do ln -s "/tmp/autre-$i" "$proc/300/fd/$i"; done
printf '#!/bin/sh\necho x >>"%s/readlink.log"\nexec /usr/bin/readlink "$@"\n' "$w" >"$w/espion/readlink"
chmod +x "$w/espion/readlink"
: >"$w/readlink.log"
PATH=$w/espion:$PATH lance ecrivains verifier
n=$(wc -l <"$w/readlink.log")
[ "$n" -le 5 ] || ko "ecrivains_peu_de_commandes : $n readlink pour 61 descripteurs"
grep -qF "ouverte en écriture" "$w/ecrivains.mail" && ko "ecrivains_peu_de_commandes : écrivain inventé"
rm -rf "$proc/300"

# 9. Conformité : SFTP rouvert, alerte SSH retirée, journal de sshd bavard.
export SHH_INTEGRITE_SSHD_T='printf "loglevel INFO\npasswordauthentication no\nkbdinteractiveauthentication no\nsubsystem sftp /usr/lib/openssh/sftp-server\n"'
cp "$r/etc/pam.d/sshd" "$w/pam"
printf '@include common-session\n' >"$r/etc/pam.d/sshd"
lance conforme verifier
grep -qF "SFTP (et scp) de nouveau ouvert" "$w/conforme.mail" || ko "conforme : SFTP non signalé"
grep -qF "alerte de connexion SSH absente" "$w/conforme.mail" || ko "conforme : PAM non signalé"
grep -qF "LogLevel n'est pas QUIET" "$w/conforme.mail" || ko "conforme : journal de sshd non signalé"
cp "$w/pam" "$r/etc/pam.d/sshd"
export SHH_INTEGRITE_SSHD_T='printf "loglevel QUIET\npasswordauthentication no\nkbdinteractiveauthentication no\n"'

# 9 bis. Pièges (deploy/pieges.sh, conception §9) : le chemin d'un piège et celui de leur liste
#    ne sont jamais écrits (« piège n°k », « liste des pièges »), ni à l'écran ni dans l'e-mail ;
#    drapeau integrite-en-cours pendant tout le verrou (les pièges ignorent les ouvertures du
#    contrôle) ; verifier --sans-courriel (lancé par urgence.sh) : aucun e-mail.
lance pieges-avant refaire "avant les pièges"
printf 'fausse clé 1\n' >"$r/root/.ssh/id_ed25519_ancien"
printf 'fausse clé 2\n' >"$r/root/.ssh/id_ed25519_github"
chmod 0600 "$r/root/.ssh/id_ed25519_ancien" "$r/root/.ssh/id_ed25519_github"
printf '%s\n%s\n' "$r/root/.ssh/id_ed25519_ancien" "$r/root/.ssh/id_ed25519_github" >"$r/etc/shhdrop/pieges"
chmod 0600 "$r/etc/shhdrop/pieges"
sans_piege() { # <essai>
	local f n
	for f in "$w/$1.out" "$w/$1.err" "$w/$1.mail" "$w/etat/etat"; do
		for n in id_ed25519_ancien id_ed25519_github /etc/shhdrop/pieges; do
			if grep -qF -- "$n" "$f"; then ko "$1 : chemin d'un piège ou de la liste dans $(basename "$f") ($n)"; fi
		done
	done
	return 0
}
lance pieges-pose refaire "pièges posés"
grep -qxF -- "- ajouté : piège n°1" "$w/pieges-pose.out" || ko "pieges_pose : « ajouté : piège n°1 » absent ($(grep -a '^- ' "$w/pieges-pose.out" | head -n 5))"
grep -qxF -- "- ajouté : piège n°2" "$w/pieges-pose.out" || ko "pieges_pose : « ajouté : piège n°2 » absent"
grep -qxF -- "- ajouté : liste des pièges" "$w/pieges-pose.out" || ko "pieges_pose : liste des pièges non masquée"
sans_piege pieges-pose
# integrite_masque : un piège modifié → l'e-mail dit « piège n°1 », aucun chemin de piège.
printf 'touché\n' >>"$r/root/.ssh/id_ed25519_ancien"
lance integrite_masque verifier
grep -q '^Subject: Shhgone URGENT intégrité' "$w/integrite_masque.mail" || ko "integrite_masque : pas d'URGENT"
grep -qxF -- "- changé : piège n°1" "$w/integrite_masque.mail" || ko "integrite_masque : « changé : piège n°1 » absent de l'e-mail"
grep -qF 'piège n°1' <(sed -n '/^Content-Type: text\/html; charset=utf-8$/,/^--=_shhgone_/p' "$w/integrite_masque.mail") || ko "integrite_masque : « piège n°1 » absent du HTML"
sans_piege integrite_masque
# refaire --attendu : la liste affichée (masquée) est comparée masquée.
printf 'changé : piège n°1\n' >"$w/attendu-piege"
lance pieges-attendu refaire --attendu "$w/attendu-piege" "piège touché pour l'essai"
sans_piege pieges-attendu
printf 'touché encore\n' >>"$r/root/.ssh/id_ed25519_github"
# numerotation : une ligne vide de la liste compte (rang = numéro de ligne, comme pieges.sh).
printf '%s\n\n%s\n' "$r/root/.ssh/id_ed25519_ancien" "$r/root/.ssh/id_ed25519_github" >"$r/etc/shhdrop/pieges"
# dossier_piege : le dossier d'un piège (droits changés) est dit « dossier d'un piège ».
chmod 0750 "$r/root/.ssh"
# sans_courriel : verifier --sans-courriel (urgence.sh) : la liste est affichée, aucun e-mail.
lance sans-courriel verifier --sans-courriel
[ ! -s "$w/sans-courriel.mail" ] || ko "sans_courriel : e-mail envoyé ($(grep Subject "$w/sans-courriel.mail"))"
grep -q '^En cause' "$w/sans-courriel.out" || ko "sans_courriel : liste absente de la sortie"
grep -qxF -- "- changé : piège n°3" "$w/sans-courriel.out" || ko "numerotation : piège après une ligne vide pas « piège n°3 » ($(grep -a 'piège' "$w/sans-courriel.out"))"
grep -qxF -- "- changé-droits : dossier d'un piège" "$w/sans-courriel.out" || ko "dossier_piege : dossier non masqué ($(grep -a '^- ' "$w/sans-courriel.out"))"
grep -qE ' : /root/\.ssh$' "$w/sans-courriel.out" && ko "dossier_piege : /root/.ssh affiché"
[ "$(etat resultat)" = alerte ] || ko "sans_courriel : état $(etat resultat)"
[ "$(etat courriel)" = non ] || ko "sans_courriel : état sans courriel=non (alerte.sh le prendrait pour un e-mail envoyé)"
sans_piege sans-courriel
if "$depot/deploy/integrite.sh" verifier --autre >/dev/null 2>&1; then ko "sans_courriel : option inconnue acceptée"; fi
# Drapeau integrite-en-cours : présent pendant chaque passage d'AIDE, retiré à la fin (même en erreur).
cat >"$w/aide-drapeau" <<EOF2
#!/usr/bin/env bash
if [ -f "$w/etat/integrite-en-cours" ]; then echo oui >>"$w/drapeau.log"; else echo non >>"$w/drapeau.log"; fi
exec aide "\$@"
EOF2
chmod +x "$w/aide-drapeau"
: >"$w/drapeau.log"
SHH_INTEGRITE_AIDE=$w/aide-drapeau lance drapeau verifier
SHH_INTEGRITE_AIDE=$w/aide-drapeau lance drapeau-refaire refaire "fin de l'essai des pièges"
grep -qx oui "$w/drapeau.log" || ko "drapeau : integrite-en-cours absent pendant AIDE"
grep -qx non "$w/drapeau.log" && ko "drapeau : AIDE lancé sans integrite-en-cours"
[ ! -e "$w/etat/integrite-en-cours" ] || ko "drapeau : integrite-en-cours laissé après la fin"
c=0
SHH_INTEGRITE_AIDE=$w/aide-panne "$depot/deploy/integrite.sh" refaire "panne" >/dev/null 2>&1 || c=$?
[ ! -e "$w/etat/integrite-en-cours" ] || ko "drapeau : integrite-en-cours laissé après une erreur"
# aide_err : message d'erreur d'AIDE (base impossible) masqué lui aussi.
cat >"$w/aide-init-ko" <<EOF2
#!/usr/bin/env bash
for a in "\$@"; do
	if [ "\$a" = --init ]; then echo "lstat failed: $r/root/.ssh/id_ed25519_ancien" >&2; exit 17; fi
done
exec aide "\$@"
EOF2
chmod +x "$w/aide-init-ko"
SHH_INTEGRITE_AIDE=$w/aide-init-ko "$depot/deploy/integrite.sh" refaire "panne init" >"$w/aide-err.out" 2>&1 || true
grep -qF "base du système impossible" "$w/aide-err.out" || ko "aide_err : message absent ($(cat "$w/aide-err.out"))"
grep -qF "id_ed25519_ancien" "$w/aide-err.out" && ko "aide_err : chemin d'un piège dans l'erreur d'AIDE"
grep -qF "piège n°1" "$w/aide-err.out" || ko "aide_err : « piège n°1 » absent"
# volume_ko : base du volume impossible : aucune des deux bases n'est remplacée.
cat >"$w/aide-volume-ko" <<EOF2
#!/usr/bin/env bash
case "\$*" in *integrite-volume.conf*--init*) exit 17 ;; esac
exec aide "\$@"
EOF2
chmod +x "$w/aide-volume-ko"
cp "$w/etat/systeme.db" "$w/systeme.avant"
if SHH_INTEGRITE_AIDE=$w/aide-volume-ko "$depot/deploy/integrite.sh" refaire "panne volume" >/dev/null 2>&1; then ko "volume_ko : succès"; fi
cmp -s "$w/systeme.avant" "$w/etat/systeme.db" || ko "volume_ko : base du système remplacée sans celle du volume"
chmod 0700 "$r/root/.ssh"
rm -f "$r/root/.ssh/id_ed25519_ancien" "$r/root/.ssh/id_ed25519_github" "$r/etc/shhdrop/pieges"
lance pieges-fin refaire "pièges retirés"

# 10. Volume verrouillé : non vérifié, dit dans l'état ; AIDE retiré : URGENT.
lance refaite2 refaire "mises à jour du système"$'\033'"[2J"
# Raison : accents gardés (« ?? » le 8 décembre), caractères de contrôle retirés.
grep -qF "Nouvelle base d'intégrité du serveur (mises à jour du système[2J)." "$w/refaite2.out" || ko "refaite2 : raison abîmée : $(grep -a 'Nouvelle base' "$w/refaite2.out")"
grep -q $'\033' "$w/refaite2.out" "$w/etat/journal-base" && ko "refaite2 : caractère de contrôle affiché ou noté"
export SHH_INTEGRITE_MONTE=non
lance verrouille verifier
[ ! -s "$w/verrouille.mail" ] || ko "verrouille : e-mail : $(grep Subject "$w/verrouille.mail")"
case $(etat volume) in "non monté"*) ;; *) ko "verrouille : volume « $(etat volume) »" ;; esac
export SHH_INTEGRITE_MONTE=oui SHH_INTEGRITE_AIDE=$w/aide-absent
lance sans-aide verifier
grep -qF "AIDE absent" "$w/sans-aide.mail" || ko "sans-aide : non signalé"
grep -qE 'deploy\.sh (la refait|le réinstalle|l.installe)|integrite\.sh refaire' "$w/sans-aide.mail" && ko "sans-aide : l'e-mail renvoie à deploy.sh ou à refaire ($(grep -aE 'deploy\.sh|refaire' "$w/sans-aide.mail" | head -n 2))"
grep -qF 'il a été retiré' "$w/sans-aide.mail" || ko "sans-aide : base présente, retrait non dit"
# jamais_installe (M3) : AIDE absent et aucune base n'a jamais été posée (première installation
# où le paquet n'a pas pu être installé) : dit tel quel, pas « retiré ».
mkdir -p "$w/r-vierge"
SHH_INTEGRITE_ETAT=$w/etat-vierge SHH_INTEGRITE_RACINE=$w/r-vierge lance jamais verifier
grep -qF 'il a été retiré' "$w/jamais.mail" && ko "jamais_installe : « retiré » alors qu'aucune base n'a jamais été posée"
grep -qF 'jamais été installé' "$w/jamais.mail" || ko "jamais_installe : non dit ($(grep -a -A2 '^En cause' "$w/jamais.mail"))"
unset SHH_INTEGRITE_AIDE

# 11. Base effacée : URGENT ; empreinte affichée sur demande.
lance empreinte empreinte
[ "$(cat "$w/empreinte.out")" = "$(etat base)" ] || ko "empreinte : $(cat "$w/empreinte.out")"
# volume_efface : base du volume disparue, volume ouvert : signalé.
mv "$w/etat/volume.db" "$w/volume.db"
lance volume-efface verifier
grep -qF "base d'intégrité du volume absente" "$w/volume-efface.mail" || ko "volume_efface : non signalé"
mv "$w/volume.db" "$w/etat/volume.db"
rm -f "$w/etat/systeme.db"
lance effacee verifier
grep -qF "base d'intégrité absente" "$w/effacee.mail" || ko "effacee : non signalé"
grep -qE 'deploy\.sh (la refait|le réinstalle|l.installe)|integrite\.sh refaire' "$w/effacee.mail" && ko "effacee : l'e-mail renvoie à deploy.sh ou à refaire"
# etat_efface : tout le dossier d'état effacé (configuration d'AIDE gardée) : URGENT quand même
# (empreinte() rendait 1 sans paquets-avant : verifier s'arrêtait sans rien envoyer, code 1).
rm -rf "$w/etat"
lance etat-efface verifier
grep -qF "base d'intégrité absente" "$w/etat-efface.mail" || ko "etat_efface : aucun URGENT ($(cat "$w/etat-efface.err"))"

# 12. installer-surveillance.sh (deploy.sh) : PAM, SFTP coupé, unités ; idempotent.
s=$w/s
mkdir -p "$s/etc/pam.d" "$s/etc/ssh/sshd_config.d"
printf 'session required pam_env.so user_readenv=1 envfile=/etc/default/locale\n@include common-session\n' >"$s/etc/pam.d/sshd"
printf 'Include /etc/ssh/sshd_config.d/*.conf\nSubsystem\tsftp\t/usr/lib/openssh/sftp-server\nUsePAM yes\n' >"$s/etc/ssh/sshd_config"
printf 'subsystem sftp internal-sftp\n' >"$s/etc/ssh/sshd_config.d/50-autre.conf"
cp "$here/installer-surveillance.sh" "$here/audit.rules" "$here/audit-volume.rules" "$depot/deploy/"
cp -R "$here/systemd" "$depot/deploy/"
surv() { # <nom> : lance l'installation sur le faux /etc
	SHH_SURV_RACINE=$s SHH_SURV_SYSTEMCTL="$w/systemctl" SHH_SURV_SSHD="$w/sshd" SHH_SURV_APT=true SHH_SURV_AIDE=aide \
		SHH_SURV_AUDITCTL="$w/auditctl" SHH_SURV_AUGENRULES=true \
		"$depot/deploy/installer-surveillance.sh" >"$w/$1.out" 2>"$w/$1.err"
}
# shellcheck disable=SC2016 # script écrit tel quel
printf '#!/bin/sh\necho "$@" >>%s/systemctl.log\ncase $1 in is-*) exit 1 ;; esac\n' "$w" >"$w/systemctl"
printf '#!/bin/sh\nexit 0\n' >"$w/sshd"
# auditd (test-audit.sh l'essaie en détail) : posé, en marche, règles verrouillées.
# shellcheck disable=SC2016 # script écrit tel quel
printf '#!/bin/sh\ncase $1 in -s) printf "enabled 2\\npid 7\\n" ;; esac\n' >"$w/auditctl"
chmod +x "$w/systemctl" "$w/sshd" "$w/auditctl"
surv surv1 || ko "surv1 : code ($(cat "$w/surv1.err"))"
grep -qxF "session optional pam_exec.so quiet type=open_session /bin/bash -p $depot/deploy/ssh-connexion.sh" "$s/etc/pam.d/sshd" || ko "surv1 : ligne PAM absente"
grep -q 'user_readenv=1' "$s/etc/pam.d/sshd" && ko "surv1 : user_readenv=1 resté"
grep -qiE '^[[:space:]]*subsystem[[:space:]]+sftp' "$s/etc/ssh/sshd_config" "$s/etc/ssh/sshd_config.d/50-autre.conf" && ko "surv1 : SFTP resté ouvert"
grep -q '^UsePAM yes' "$s/etc/ssh/sshd_config" || ko "surv1 : configuration de sshd abîmée"
grep -q 'try-reload-or-restart ssh.service' "$w/systemctl.log" || ko "surv1 : sshd non rechargé"
grep -qxF "ExecStart=$depot/deploy/integrite.sh verifier" "$s/etc/systemd/system/shhdrop-integrite.service" || ko "surv1 : unité d'intégrité (chemin)"
grep -q 'enable --now shhdrop-integrite.timer' "$w/systemctl.log" || ko "surv1 : minuteur d'intégrité non activé"
[ -e "$s/etc/systemd/system/shhdrop-supprimes.timer" ] && ko "surv1 : envoi des comptes supprimés posé sans sauvegarde"
# Sauvegarde installée : l'envoi des comptes supprimés est posé et activé avec elle (D42-114).
: >"$s/etc/systemd/system/shhdrop-sauvegarde.timer"
surv surv1b || ko "surv1b : code ($(cat "$w/surv1b.err"))"
grep -qxF "ExecStart=$depot/deploy/sauvegarder.sh supprimes" "$s/etc/systemd/system/shhdrop-supprimes.service" || ko "surv1b : unité d'envoi des comptes supprimés (chemin)"
grep -q 'enable --now shhdrop-supprimes.timer' "$w/systemctl.log" || ko "surv1b : minuteur d'envoi des comptes supprimés non activé"
# Deuxième passage : rien ne change (PAM identique, aucune unité réécrite).
cp "$s/etc/pam.d/sshd" "$w/pam1"
: >"$w/systemctl.log"
surv surv2 || ko "surv2 : code"
cmp -s "$w/pam1" "$s/etc/pam.d/sshd" || ko "surv2 : PAM réécrit ($(diff "$w/pam1" "$s/etc/pam.d/sshd"))"
[ "$(grep -c 'ssh-connexion' "$s/etc/pam.d/sshd")" = 1 ] || ko "surv2 : ligne PAM en double"
grep -q 'daemon-reload' "$w/systemctl.log" && ko "surv2 : unités réécrites sans changement"
# pieges.sh poser relance installer-surveillance.sh avant refaire --attendu : aucun autre
# fichier suivi par AIDE ne doit bouger au second passage (auditd.conf, tmpfs du journal).
grep -qE 'reload (auditd|run-shhdrop)' "$w/systemctl.log" && ko "surv2 : auditd ou tmpfs du journal rechargé sans changement ($(cat "$w/systemctl.log"))"
# M1 : site coupé volontairement (urgence.sh couper : drapeau couper-volontaire) : le minuteur
# des actions du tableau de bord n'est pas relancé ; les autres le sont.
mkdir -p "$s/var/lib/shhdrop-alerte"
date +%s >"$s/var/lib/shhdrop-alerte/couper-volontaire"
: >"$w/systemctl.log"
surv surv-coupe || ko "surv_coupe : code ($(cat "$w/surv-coupe.err"))"
grep -q 'enable --now shhdrop-action.timer' "$w/systemctl.log" && ko "surv_coupe : minuteur des actions relancé alors que le site est coupé"
grep -q 'enable --now shhdrop-integrite.timer' "$w/systemctl.log" || ko "surv_coupe : minuteur d'intégrité non activé"
grep -qF 'shhdrop-action.timer' "$w/surv-coupe.out" || ko "surv_coupe : non dit ($(cat "$w/surv-coupe.out"))"
rm -rf "$s/var/lib/shhdrop-alerte"
# sshd -t refuse : configuration remise telle quelle, échec dit.
printf 'Subsystem sftp /usr/lib/openssh/sftp-server\n' >"$s/etc/ssh/sshd_config"
cp "$s/etc/ssh/sshd_config" "$w/sshd1"
printf '#!/bin/sh\nexit 1\n' >"$w/sshd"
if surv surv3; then ko "surv3 : succès malgré sshd -t"; fi
cmp -s "$w/sshd1" "$s/etc/ssh/sshd_config" || ko "surv3 : configuration non remise"
grep -q 'remise telle quelle' "$w/surv3.err" || ko "surv3 : message ($(cat "$w/surv3.err"))"

# Aucun e-mail d'intégrité ne demande au propriétaire de lancer integrite.sh lui-même
# (verifier ou refaire) : seulement urgence.sh integrite.
for m in "$w"/*.mail; do
	[ -f "$m" ] || continue
	grep -qE 'integrite\.sh (verifier|refaire)' "$m" && ko "courriels_sans_integrite_sh : ${m##*/} ($(grep -aE 'integrite\.sh (verifier|refaire)' "$m" | head -n 2))"
done
[ "$echec" = 0 ] && printf 'test-integrite : ok\n'
exit "$echec"
