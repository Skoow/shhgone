#!/usr/bin/env bash
# Banc d'essai de deploy/alerte.sh (make lint-deploy, job deploy-lint) : chaque contrôle est
# remplacé par une sortie fixe (variables SHH_ALERTE_*), rien n'est envoyé (pas de SHH_ALERTE_A),
# aucun accès au réseau. On vérifie quels sujets sortent, à quel niveau, et le rythme d'envoi.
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

NOW=1794827200 # heure fixe des essais : lundi 16 novembre 2026, 11:06 UTC (bilan du lundi)
jour() { date -u -d "@$((NOW + $1 * 86400))" +%Y-%m-%d; }

cat >"$work/env" <<EOF
SHH_DOMAIN=exemple.test
SHH_DATA_ROOT=$work/donnees
SHH_SAUVEGARDE_URL=file:///nulle-part/
EOF
mkdir -p "$work/donnees"

# API de GitHub (bilan du lundi) : réponses d'essai selon $work/gh-mode (vert, rouge, panne).
cat >"$work/gh.sh" <<EOF
#!/usr/bin/env bash
mode=\$(cat "$work/gh-mode" 2>/dev/null || echo vert)
[ "\$mode" = panne ] && exit 22
case \$1 in
/actions/workflows/securite.yml/runs*) echo '{"workflow_runs":[{"id":4242,"conclusion":"success","created_at":"$(jour -0)T04:20:00Z"}]}' ;;
/actions/workflows/verifier-site.yml/runs*)
	# Contrôle horaire (verifier-site.yml), derniers passages : selon \$work/vs-mode.
	case "\$(cat "$work/vs-mode" 2>/dev/null)" in
	vieux) echo '{"workflow_runs":[{"id":77,"conclusion":"success","created_at":"$(jour -1)T10:41:00Z"}]}' ;;
	echec1) echo '{"workflow_runs":[{"id":79,"conclusion":"failure","created_at":"$(jour -0)T10:41:00Z"},{"id":78,"conclusion":"success","created_at":"$(jour -0)T09:41:00Z"},{"id":77,"conclusion":"success","created_at":"$(jour -0)T08:41:00Z"}]}' ;;
	echec3) echo '{"workflow_runs":[{"id":79,"conclusion":"failure","created_at":"$(jour -0)T10:41:00Z"},{"id":78,"conclusion":"failure","created_at":"$(jour -0)T09:41:00Z"},{"id":77,"conclusion":"failure","created_at":"$(jour -0)T08:41:00Z"}]}' ;;
	*) echo '{"workflow_runs":[{"id":77,"conclusion":"success","created_at":"$(jour -0)T10:41:00Z"}]}' ;;
	esac ;;
/actions/runs/4242/jobs*)
	if [ "\$mode" = rouge ]; then c=failure s=skipped; else c=success s=success; fi
	echo '{"jobs":[{"name":"go","conclusion":"success"},{"name":"gosec","conclusion":"'\$c'"},{"name":"outils","conclusion":"'\$c'"},{"name":"site","conclusion":"'\$s'"}]}' ;;
/pulls*)
	if [ "\$mode" = rouge ]; then
		echo '[{"title":"build(deps): bump caddy from 2.11.9 to 2.11.10 in /deploy","user":{"login":"dependabot[bot]"}},{"title":"autre","user":{"login":"Skoow"}}]'
	else
		echo '[{"title":"autre","user":{"login":"Skoow"}}]'
	fi ;;
*) exit 22 ;;
esac
EOF
chmod +x "$work/gh.sh"
# DNS (dig +short) : tout présent.
cat >"$work/dig.sh" <<'EOF'
#!/usr/bin/env bash
case "$1 $2" in
"DS exemple.test") echo "2371 13 2 ABCDEF" ;;
"CAA exemple.test") echo '0 issue "letsencrypt.org; accounturi=https://acme/1"' ;;
"TXT exemple.test") echo '"v=spf1 include:_spf.exemple.test -all"' ;;
"TXT _dmarc.exemple.test") echo '"v=DMARC1; p=reject"' ;;
"TXT default._domainkey.exemple.test") [ -e "${0%/*}/sans-dkim" ] || echo '"v=DKIM1; k=rsa; p=MIIB"' ;;
esac
EOF
chmod +x "$work/dig.sh"
# API OSV (deploy/dependances.sh) : aucune faille ; chaque appel noté dans $work/osv-appels.
cat >"$work/osv.sh" <<EOF
#!/usr/bin/env bash
echo "\$1" >>"$work/osv-appels"
jq -c '{results: [.queries[] | {}]}'
EOF
chmod +x "$work/osv.sh"
# Registre des connexions SSH (ssh-connexion.sh) : une cette semaine, une vieille.
printf '%s debian SHA256:YyVEEg6JAlVene7LI/FZlR/WRtBxP+UbvCD83BdgZWQ\n%s debian SHA256:vieillevieillevieillevieillevieillevieille00\n' \
	$((NOW - 2 * 86400)) $((NOW - 20 * 86400)) >"$work/ssh"

# Tout va bien : chaque remplacement donne un état sain.
sain() {
	export SHH_ALERTE_GITHUB="$work/gh.sh \"\$1\"" SHH_ALERTE_DIG="$work/dig.sh \"\$@\"" SHH_ALERTE_SSH="$work/ssh"
	export SHH_ALERTE_TEMPS='echo "200 0.123"' SHH_ALERTE_CERT_EMETTEUR="Let's Encrypt"
	echo vert >"$work/gh-mode"
	export SHH_ENV_FILE="$work/env" SHH_ALERTE_MAINTENANT=$NOW SHH_ALERTE_DEMARRAGE_SERVEUR=$((NOW - 86400))
	rm -f "$work/donnees/data/maintenance"
	export SHH_ALERTE_SANTE='echo "{\"ok\":true,\"reports_alert\":false}"'
	export SHH_ALERTE_CADDY='echo 200' SHH_ALERTE_DOCKER='true'
	export SHH_ALERTE_PARE_FEU='printf "\tmeta skuid 65533 ip daddr { 127.0.0.0/8, 172.16.0.0/12 } drop\n\tmeta skuid 65533 ip6 daddr ::1 drop\n"'
	export SHH_ALERTE_DF='printf "Use%% IUse%%\n 40%%  2%%\n"'
	export SHH_ALERTE_SMART_DISQUES='echo "sda disk"' SHH_ALERTE_SMART='echo "SMART overall-health self-assessment test result: PASSED"'
	export SHH_ALERTE_MEMINFO='printf "MemTotal: 1000 kB\nMemAvailable: 600 kB\n"'
	export SHH_ALERTE_LOADAVG='echo "0.5 0.4 0.3 1/100 42"' SHH_ALERTE_NPROC='echo 2'
	export SHH_ALERTE_CERT_FIN
	SHH_ALERTE_CERT_FIN="$(jour 60) 12:00:00 GMT"
	export SHH_ALERTE_RDAP
	SHH_ALERTE_RDAP="echo '{\"status\":[\"client transfer prohibited\"],\"events\":[{\"eventAction\":\"registration\",\"eventDate\":\"2026-01-01T00:00:00Z\"},{\"eventAction\":\"expiration\",\"eventDate\":\"$(jour 300)T00:00:00Z\"}]}'"
	# Certificate Transparency (format de crt.sh) : le certificat servi (série 0a:1b, émis hier) et
	# un ancien de 40 jours (renouvelé depuis) : rien de suspect.
	export SHH_ALERTE_CERT_SERIE='0A1B' SHH_ALERTE_CT
	SHH_ALERTE_CT="echo '[{\"id\":1,\"entry_timestamp\":\"x\",\"not_before\":\"$(jour -1)T10:00:00\",\"serial_number\":\"0a1b\"},{\"id\":2,\"not_before\":\"$(jour -40)T10:00:00\",\"serial_number\":\"ffee\"}]'"
	# www.<nom> (redirection 308) : son certificat (série 0c:1d, émis hier) est servi aussi.
	export SHH_ALERTE_CERT_WWW='echo serial=0C1D' SHH_ALERTE_CT_WWW
	SHH_ALERTE_CT_WWW="echo '[{\"id\":3,\"not_before\":\"$(jour -1)T11:00:00\",\"serial_number\":\"0c1d\"}]'"
	export SHH_ALERTE_DNS='echo "192.0.2.10 STREAM exemple.test"' SHH_ALERTE_IPS='echo "1: lo inet 127.0.0.1/8"; echo "2: eth0 inet 192.0.2.10/24"'
	export SHH_ALERTE_SAUVEGARDE_OK="$work/sauvegarde-ok"
	echo $((NOW - 3600)) >"$work/sauvegarde-ok"
	export SHH_ALERTE_APT='echo "Inst libc6 [2.36-9] (2.36-9+deb12u9 Debian:12.9/stable [amd64])"'
	export SHH_ALERTE_REBOOT="$work/pas-de-redemarrage"
	export SHH_ALERTE_RETARD='echo 0' SHH_ALERTE_NTP='echo yes' SHH_ALERTE_UNITES='true'
	# Tableau de bord (D42-71) : aucune version en service par défaut (pas de contrôle OSV) ;
	# fausse API OSV sans faille, qui compte ses appels (jamais de réseau).
	export SHH_ALERTE_RELEASE_COMMIT="$work/pas-de-commit" SHH_OSV_COMMANDE="$work/osv.sh"
	export SHH_ALERTE_INTEGRITE="$work/integrite-etat"
	printf "resultat=ok\ndate=%s\nbase=3f2a-91c0-77de-0b12\nimage=ok\nvolume=vérifié\npaquets=0\necarts=0\n" $((NOW - 8 * 3600)) >"$work/integrite-etat"
	# Bases refaites (integrite.sh) : une cette semaine, une trop ancienne pour le bilan.
	printf '%s 91ea-997f-b714-ea17 aaaa-bbbb-cccc-dddd deploy.sh ancien\n%s aaaa-bbbb-cccc-dddd 3f2a-91c0-77de-0b12 mises à jour du système\n' \
		$((NOW - 9 * 86400)) $((NOW - 2 * 86400)) >"$work/journal-base"
	export SHH_ALERTE_BOOT_ID='echo boot-1' SHH_ALERTE_DEMARRAGE='echo "2026-11-22 03:12:00"' SHH_ALERTE_MONTE='echo oui'
	# Pièges (deploy/pieges.sh) : un posé, surveillé ; phrase de reconnaissance posée (bilan
	# « Tout est OK » seulement si ces défenses sont en place, A16).
	printf '/root/.ssh/id_ed25519_ancien\n' >"$work/pieges-sain"
	export SHH_PIEGES_LISTE="$work/pieges-sain" SHH_ALERTE_PIEGES='echo active' SHH_ALERTE_PHRASE='phrase-du-banc'
	rm -f "$work/vs-mode"
	# État de secours en mémoire (A6) : dans le banc, jamais /run ; journal d'audit (C1) : couvre 2 jours.
	export SHH_ALERTE_ETAT_SECOURS="$work/secours" SHH_ALERTE_AUDIT_JOURNAL="echo $((NOW - 2 * 86400)) 4"
	rm -rf "$work/secours"
	# Enregistrement des commandes (auditd) : posé, actif, règles verrouillées ; aucune trace
	# d'incident sur le serveur.
	: >"$work/audit-regles"
	export SHH_ALERTE_AUDIT_REGLES="$work/audit-regles" SHH_ALERTE_AUDIT='printf "enabled 2\nfailure 1\npid 42\n"'
	export SHH_ALERTE_AUDIT_ATTENTE="$work/audit-attente" SHH_URGENCE_RACINE="$work/urgence-racine"
	rm -f "$work/audit-attente"
	unset SHH_SERVEUR_ECHEANCE SHH_ALERTE_A
}

# lance <nom de l'essai> : nouvel état, sortie dans $work/<nom>.out
lance() {
	export SHH_ALERTE_ETAT="$work/etat-$1" SHH_ENTRETIEN_DIR="$work/entretien-$1"
	"${ALERTE_BIN:-$here/alerte.sh}" >"$work/$1.out" 2>"$work/$1.err" || ko "$1 : code $? ($(cat "$work/$1.err"))"
}
relance() { "${ALERTE_BIN:-$here/alerte.sh}" >"$work/$1.out2" 2>>"$work/$1.err" || ko "$1 (2e passage) : code $?"; }
sujets() { sed -n 's/^ALERTE \(URGENT\|À prévoir\|Bilan\|Rappel\|Signalement\) \([^ ]*\) :.*/\1 \2/p' "$1" | sort; }
nb_alertes() { grep -c '^ALERTE ' "$1" || true; }
attendu() { # <essai> <lignes « niveau sujet » attendues, triées, séparées par des virgules>
	local got want
	got=$(sujets "$work/$1.out" | paste -sd, -)
	want=$(printf '%s' "$2" | tr ',' '\n' | sort | paste -sd, -)
	[ "$got" = "$want" ] || ko "$1 : attendu [$want], obtenu [$got]"
}

# 1. Tout va bien : seul le bilan sort, « Rien à signaler » ; le passage suivant ne dit rien.
sain
lance sain
# Aucun rappel de restauration (retiré le 8 décembre 2026, essai « neuve »).
attendu sain "Bilan bilan"
grep -q "^✅ Nom de domaine : échéance le $(jour 300) (299 jours)" "$work/sain.out" || ko "sain : échéance RDAP non lue"
grep -q "^✅ Certificat HTTPS (Let's Encrypt) : fin le $(jour 60) 12:00 UTC, renouvellement automatique OK" "$work/sain.out" || ko "sain : certificat"
grep -q "^   Base refaite le .* : 3f2a-91c0-77de-0b12 (mises à jour du système)$" "$work/sain.out" || ko "sain : base refaite de la semaine absente du bilan"
grep -q "deploy.sh ancien" "$work/sain.out" && ko "sain : base refaite il y a plus de 7 jours dans le bilan"
grep -q "^⚠️ Hébergement : échéance non renseignée" "$work/sain.out" || ko "sain : location non renseignée"
relance sain
[ ! -s "$work/sain.out2" ] || ko "sain : deuxième passage bavard : $(cat "$work/sain.out2")"
# Tableau de bord : section « systeme » écrite à chaque passage, sans contrôle OSV (aucune
# version en service).
jq -e --argjson t "$NOW" '.systeme == {ecrit: $t, maj: 1, maj_securite: 0, redemarrage: false, retard: 0} and (has("dependances") | not)' \
	"$work/entretien-sain/entretien.json" >/dev/null || ko "sain : entretien $(cat "$work/entretien-sain/entretien.json" 2>&1)"
[ ! -e "$work/osv-appels" ] || ko "sain : OSV appelé sans version en service"
# Version en service (commit de cette copie) : contrôle OSV au premier passage, pas au suivant,
# de nouveau le lendemain ; sans réponse, « lu »: false, et l'heure suivante un nouvel essai.
if c_essai=$(git -C "$here/.." rev-parse HEAD 2>/dev/null); then
	echo "$c_essai" >"$work/commit-en-service"
	export SHH_ALERTE_RELEASE_COMMIT="$work/commit-en-service"
	lance osv
	jq -e --arg c "$c_essai" --argjson t "$NOW" '.dependances | .lu and .commit == $c and .date_controle == $t and .failles == []
		and (.ecosystemes | map(.nom) == ["go", "npm", "crates"]) and all(.ecosystemes[]; .paquets > 0)' \
		"$work/entretien-osv/entretien.json" >/dev/null || ko "osv : $(jq -c '.dependances' "$work/entretien-osv/entretien.json" 2>&1 | head -c 400)"
	[ "$(grep -c querybatch "$work/osv-appels")" = 1 ] || ko "osv : appels $(cat "$work/osv-appels")"
	SHH_ALERTE_MAINTENANT=$((NOW + 3600)) relance osv
	[ "$(grep -c querybatch "$work/osv-appels")" = 1 ] || ko "osv : contrôle refait avant un jour"
	SHH_OSV_COMMANDE=false SHH_ALERTE_MAINTENANT=$((NOW + 86400)) relance osv
	[ "$(grep -c querybatch "$work/osv-appels")" = 1 ] || ko "osv : fausse API appelée"
	jq -e --argjson t "$NOW" '.dependances | (.lu | not) and .date_controle == $t' "$work/entretien-osv/entretien.json" >/dev/null ||
		ko "osv : essai raté mal noté $(jq -c '.dependances' "$work/entretien-osv/entretien.json" | head -c 300)"
	SHH_ALERTE_MAINTENANT=$((NOW + 86400 + 3600)) relance osv
	[ "$(grep -c querybatch "$work/osv-appels")" = 2 ] || ko "osv : pas de nouvel essai une heure après un échec"
	jq -e --argjson t "$((NOW + 86400 + 3600))" '.dependances | .lu and .date_controle == $t' "$work/entretien-osv/entretien.json" >/dev/null ||
		ko "osv : nouvel essai non noté"
	export SHH_ALERTE_RELEASE_COMMIT="$work/pas-de-commit"
else
	echo "test-alerte : copie sans git, contrôle OSV de l'alerte non essayé" >&2
fi
# Une semaine plus tard : nouveau bilan.
SHH_ALERTE_MAINTENANT=$((NOW + 604800)) relance sain
grep -q "^ALERTE Bilan bilan" "$work/sain.out2" || ko "sain : pas de bilan la semaine suivante"

# urgences : après sain, chaque contrôle en panne (section 2 et section 11).
urgences() {
	export SHH_ALERTE_SANTE='echo "{\"ok\":false}"' SHH_ALERTE_DOCKER='echo abc123'
	export SHH_ALERTE_DF='printf "Use%% IUse%%\n 93%%  95%%\n"' SHH_ALERTE_SMART='echo "test result: FAILED!"'
	export SHH_ALERTE_MEMINFO='printf "MemTotal: 1000 kB\nMemAvailable: 50 kB\n"'
	SHH_ALERTE_CERT_FIN="$(jour 3) 12:00:00 GMT"
	SHH_ALERTE_RDAP="echo '{\"events\":[{\"eventDate\":\"$(jour 2)T00:00:00Z\",\"eventAction\":\"expiration\"}]}'"
	SHH_ALERTE_CT="echo '[{\"not_before\":\"$(jour -1)T10:00:00\",\"serial_number\":\"0a1b\"},{\"serial_number\":\"c0ffee\",\"not_before\":\"$(jour -2)T08:00:00\"}]'"
	export SHH_ALERTE_DNS='echo "203.0.113.99 STREAM exemple.test"' SHH_SERVEUR_ECHEANCE
	SHH_SERVEUR_ECHEANCE=$(jour 5)
	echo $((NOW - 30 * 3600)) >"$work/sauvegarde-ok"
}

# 2. Urgences.
sain
urgences
lance urgent
attendu urgent "Bilan bilan,URGENT certificat,URGENT certificat-inconnu,URGENT conteneur,URGENT disque-données,URGENT disque-données-inodes,URGENT disque-système,URGENT disque-système-inodes,URGENT dns,URGENT domaine,URGENT hebergement,URGENT memoire,URGENT sauvegarde,URGENT serveur,URGENT smart"
grep -q "203.0.113.99\|192.0.2.10" "$work/urgent.out" && ko "urgent : une adresse IP dans l'alerte"
grep -q "^5. Autres alertes en cours" "$work/urgent.out" || ko "urgent : bilan sans les autres alertes"
# Chaque information une seule fois (D42-72) : la sauvegarde, la mémoire, le certificat, le
# domaine sont dans « Santé », pas répétés dans les autres alertes ; aucune ligne en double.
# Un sujet : sa ligne de section, ou le texte de son alerte (jamais les deux).
for mot in "Sauvegarde :|aucune sauvegarde réussie" "Mémoire :|mémoire disponible" "Certificat HTTPS|certificat TLS" \
	"Hébergement :|location du serveur"; do
	n=$(grep -E '^(✅|⚠️|❌) ' "$work/urgent.out" | grep -cE -- "$mot" || true)
	[ "$n" -le 1 ] || ko "urgent : « $mot » dit $n fois dans le bilan"
done
d=$(grep -E '^(✅|⚠️|❌) ' "$work/urgent.out" | sort | uniq -d)
[ -z "$d" ] || ko "urgent : lignes répétées : $d"
# Une heure plus tard : rien n'est répété (une urgence au plus une fois par jour, décision du
# 8 décembre) ; un jour plus tard : rappel.
SHH_ALERTE_MAINTENANT=$((NOW + 3600)) relance urgent
s2=$(sujets "$work/urgent.out2" | paste -sd, -)
case $s2 in *"URGENT serveur"*) ko "urgent : serveur répété après 1 h ($s2)" ;; esac
SHH_ALERTE_MAINTENANT=$((NOW + 86400)) relance urgent
case $(sujets "$work/urgent.out2" | paste -sd, -) in *"URGENT serveur"*) ;; *) ko "urgent : serveur pas rappelé après un jour" ;; esac
grep -q "Le serveur ne répond plus à son contrôle de santé" "$work/urgent.out" || ko "urgent : site hors ligne pas dit clairement"
case $s2 in *bilan* | *sauvegarde*) ko "urgent : bilan ou sauvegarde répétés trop tôt ($s2)" ;; esac
# Serveur revenu : un seul « Rétabli », puis plus rien.
SHH_ALERTE_SANTE='echo "{\"ok\":true}"' SHH_ALERTE_MAINTENANT=$((NOW + 90000)) relance urgent
grep -q "^ALERTE Rétabli serveur : Le site est de nouveau en ligne" "$work/urgent.out2" || ko "urgent : retour en ligne non dit"
[ ! -f "$work/etat-urgent/serveur" ] || ko "urgent : état de la panne gardé après le retour"
SHH_ALERTE_SANTE='echo "{\"ok\":true}"' SHH_ALERTE_MAINTENANT=$((NOW + 93600)) relance urgent
grep -q "Rétabli" "$work/urgent.out2" && ko "urgent : retour en ligne répété"

# 2 bis. Caddy arrêté, serveur sain dans son conteneur : site hors ligne, URGENT, puis « Rétabli ».
sain
export SHH_ALERTE_CADDY='echo 000'
lance caddy
attendu caddy "Bilan bilan,URGENT serveur"
grep -q "URGENT serveur : Caddy ne répond plus" "$work/caddy.out" || ko "caddy : cause non dite"
SHH_ALERTE_CADDY='echo 503' SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance caddy
grep -q "^ALERTE Rétabli serveur" "$work/caddy.out2" || ko "caddy : retour non dit"

# 2 ter. Une panne finie depuis 2 h puis revenue le même jour est envoyée ; revenue avant (elle va
# et vient) : pas de second e-mail.
sain
panne_vague() { export SHH_ALERTE_SANTE='echo "{\"ok\":true,\"reports_alert\":'"$1"'}"' SHH_ALERTE_DF='printf "Use%% IUse%%\n '"$2"'%%  2%%\n"'; }
panne_vague true 95
lance retour
attendu retour "Bilan bilan,URGENT disque-données,URGENT disque-système,URGENT signalements"
panne_vague false 40
SHH_ALERTE_MAINTENANT=$((NOW + 3600)) relance retour
panne_vague true 95
SHH_ALERTE_MAINTENANT=$((NOW + 4500)) relance retour
[ "$(nb_alertes "$work/retour.out2")" = 0 ] || ko "retour : e-mail répété pour une panne qui va et vient"
panne_vague false 40
for h in 2 3 4; do SHH_ALERTE_MAINTENANT=$((NOW + h * 3600)) relance retour; done
panne_vague true 95
SHH_ALERTE_MAINTENANT=$((NOW + 5 * 3600)) relance retour
attendu2=$(sujets "$work/retour.out2" | paste -sd, -)
[ "$attendu2" = "URGENT disque-données,URGENT disque-système,URGENT signalements" ] || ko "retour : panne revenue le même jour muette ($attendu2)"

# 2 quater. Commandes réelles, avec un faux docker : un conteneur malade OU en boucle suffit ; apt
# en échec : « illisible », jamais « à jour ».
sain
mkdir -p "$work/bin"
cat >"$work/bin/docker" <<'EOF'
#!/bin/sh
case "$*" in
*health=unhealthy*status=restarting*) ;;
*status=restarting*) echo abc123 ;;
esac
EOF
printf '#!/bin/sh\necho "E: dépendances cassées" >&2\nexit 100\n' >"$work/bin/apt-get"
chmod +x "$work/bin/docker" "$work/bin/apt-get"
unset SHH_ALERTE_DOCKER SHH_ALERTE_APT
PATH="$work/bin:$PATH" lance reelles
attendu reelles "Bilan bilan,URGENT conteneur"
grep -q "Système à jour" "$work/reelles.out" && ko "reelles : « à jour » alors qu'apt a échoué"
grep -q "mises à jour en attente illisibles" "$work/reelles.out" || ko "reelles : échec d'apt non dit"
[ "$(jq -r '.systeme // "rien"' "$work/entretien-reelles/entretien.json" 2>/dev/null || echo rien)" = rien ] || ko "reelles : état du système écrit malgré l'échec d'apt"

# 2 quinquies. Isolement du relais effacé : URGENT ; appels fermés : rien.
sain
export SHH_ALERTE_PARE_FEU='false'
lance pare-feu
attendu pare-feu "Bilan bilan,URGENT relais-pare-feu"
echo SHH_APPELS=0 >>"$work/env"
lance pare-feu-ferme
attendu pare-feu-ferme "Bilan bilan"
sed -i '/^SHH_APPELS=/d' "$work/env"

# 2 sexies. Nom qui ne se résout plus : URGENT au second passage (pas sur une réponse manquée).
sain
export SHH_ALERTE_DNS='true'
lance dns-vide
attendu dns-vide "Bilan bilan"
SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance dns-vide
[ "$(sujets "$work/dns-vide.out2" | paste -sd, -)" = "URGENT dns" ] || ko "dns-vide : nom introuvable non signalé"

# 2 septies. 503 en production : pas « joignable » ; en préproduction : attendu.
sain
export SHH_ALERTE_TEMPS='echo "503 0.1"'
lance site-503
grep -q "❌ Site : .*503" "$work/site-503.out" || ko "site-503 : 503 accepté en production"
echo SHH_PREPROD=1 >>"$work/env"
lance site-503-pp
grep -q "✅ Site joignable .*préproduction" "$work/site-503-pp.out" || ko "site-503 : refusé en préproduction"
sed -i '/^SHH_PREPROD=/d' "$work/env"

# 3. À prévoir.
sain
export SHH_ALERTE_SANTE='echo "{\"ok\":true,\"reports_alert\":true}"'
export SHH_ALERTE_DF='printf "Use%% IUse%%\n 84%%  2%%\n"'
export SHH_ALERTE_LOADAVG='echo "9 9 9 1/100 42"'
SHH_ALERTE_CERT_FIN="$(jour 15) 12:00:00 GMT"
SHH_ALERTE_RDAP="echo '{\"events\":[{\"eventAction\":\"expiration\",\"eventDate\":\"$(jour 30)T00:00:00Z\"}]}'"
export SHH_SERVEUR_ECHEANCE
SHH_SERVEUR_ECHEANCE=$(jour 40)
export SHH_ALERTE_APT='printf "Inst openssl [3.0.15-1] (3.0.16-1~deb12u1 Debian-Security:12/stable-security [amd64])\nInst libssl3 [3.0.15-1] (3.0.16-1~deb12u1 Debian-Security:12/stable-security [amd64])\n"'
export SHH_ALERTE_REBOOT="$work/redemarrage"
: >"$work/redemarrage"
export SHH_ALERTE_RETARD='echo 3' SHH_ALERTE_NTP='echo no' SHH_ALERTE_UNITES='echo "shhdrop-sauvegarde.service failed"'
# Rythme (projection_90) : 80 % hier, 84 % aujourd'hui → 4 points par jour, plein (90 %) dans
# environ 1 jour (vers 95 %, ce serait 2).
mkdir -p "$work/etat-prevoir"
echo "$((NOW - 86400)) 80" >"$work/etat-prevoir/echantillon-données"
lance prevoir
attendu prevoir "Bilan bilan,URGENT signalements,À prévoir certificat-bientot,À prévoir charge,À prévoir disque-données-bientot,À prévoir disque-données-rythme-bientot,À prévoir disque-système-bientot,À prévoir domaine-bientot,À prévoir hebergement-bientot,À prévoir horloge,À prévoir maj-securite,À prévoir redemarrage,À prévoir unites"
# Commits de retard (3 ici) : aucun e-mail, aucune ligne du bilan (décision du 8 décembre).
grep -q "de retard sur GitHub" "$work/prevoir.out" && ko "prevoir : commits de retard encore annoncés (e-mail ou bilan)"
grep -q "2 mise(s) à jour de sécurité" "$work/prevoir.out" || ko "prevoir : nombre de mises à jour"
jq -e '.systeme | .maj == 2 and .maj_securite == 2 and .redemarrage and .retard == 3' "$work/entretien-prevoir/entretien.json" >/dev/null ||
	ko "prevoir : entretien $(cat "$work/entretien-prevoir/entretien.json" 2>&1)"
grep -q "plein dans environ 1 jour(s)" "$work/prevoir.out" || ko "projection_90 : rythme du disque, calcul vers 90 % ($(grep 'plein dans' "$work/prevoir.out"))"
[ "$(cut -d' ' -f2 "$work/etat-prevoir/echantillon-données")" = 84 ] || ko "prevoir : échantillon non mis à jour"

# 3 bis. Certificat de 6 jours : sain à 4 jours de la fin, URGENT à 20 h.
sain
export SHH_ALERTE_CERT_DEBUT
SHH_ALERTE_CERT_DEBUT="$(jour -2) 12:00:00 GMT"
SHH_ALERTE_CERT_FIN="$(jour 4) 12:00:00 GMT"
lance court-sain
attendu court-sain "Bilan bilan"
SHH_ALERTE_CERT_DEBUT="$(date -u -d "@$((NOW - 5 * 86400))" '+%Y-%m-%d %H:%M:%S GMT')"
SHH_ALERTE_CERT_FIN="$(date -u -d "@$((NOW + 20 * 3600))" '+%Y-%m-%d %H:%M:%S GMT')"
lance court-fin
attendu court-fin "Bilan bilan,URGENT certificat"
grep -q "à 20 h de sa fin" "$work/court-fin.out" || ko "court-fin : heures restantes"
unset SHH_ALERTE_CERT_DEBUT

# 3 ter. Deux certificats légitimes dans la fenêtre : l'ancien (série 0a1a) a été servi au
# passage précédent, le nouveau (0a1b) maintenant ; rien de suspect. Un troisième jamais servi : alerte.
sain
export SHH_ALERTE_CERT_SERIE='0a1a'
SHH_ALERTE_CT="echo '[{\"not_before\":\"$(jour -2)T10:00:00\",\"serial_number\":\"0a1a\"}]'"
lance renouv
case $(sujets "$work/renouv.out" | paste -sd, -) in *certificat-inconnu*) ko "renouv : certificat servi pris pour suspect" ;; esac
export SHH_ALERTE_CERT_SERIE='0a1b'
SHH_ALERTE_CT="echo '[{\"not_before\":\"$(jour -2)T10:00:00\",\"serial_number\":\"0a1a\"},{\"not_before\":\"$(jour -1)T10:00:00\",\"serial_number\":\"0A:1B\"}]'"
SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance renouv
case $(sujets "$work/renouv.out2" | paste -sd, -) in *certificat-inconnu*) ko "renouv : renouvellement pris pour suspect" ;; esac
SHH_ALERTE_CT="echo '[{\"not_before\":\"$(jour -1)T10:00:00\",\"serial_number\":\"dead\"}]'"
SHH_ALERTE_MAINTENANT=$((NOW + 1800)) relance renouv
case $(sujets "$work/renouv.out2" | paste -sd, -) in *"URGENT certificat-inconnu"*) ;; *) ko "renouv : certificat jamais servi non signalé" ;; esac

# 3 ter bis. www.<nom> : son certificat servi est connu ; un certificat www jamais servi : alerte ;
# www sans certificat (enregistrement pas encore posé) : le site seul compte.
sain
lance www
case $(sujets "$work/www.out" | paste -sd, -) in *certificat-inconnu*) ko "www : certificat servi de www pris pour suspect" ;; esac
SHH_ALERTE_CT_WWW="echo '[{\"not_before\":\"$(jour -1)T10:00:00\",\"serial_number\":\"beef\"}]'"
lance www-inconnu
case $(sujets "$work/www-inconnu.out" | paste -sd, -) in *"URGENT certificat-inconnu"*) ;; *) ko "www : certificat www jamais servi non signalé" ;; esac
grep -q "pour exemple.test ou www.exemple.test" "$work/www-inconnu.out" || ko "www : message sans www"
export SHH_ALERTE_CERT_WWW='true' SHH_ALERTE_CT_WWW="echo '[]'"
lance www-absent
attendu www-absent "Bilan bilan"

# 3 quater. Redémarrage : premier passage, l'identifiant est retenu sans alerte ; nouveau
# démarrage → URGENT redemarre et volume verrouillé ; ensuite, plus d'alerte de redémarrage.
sain
lance boot
attendu boot "Bilan bilan"
export SHH_ALERTE_BOOT_ID='echo boot-2' SHH_ALERTE_MONTE='echo non'
SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance boot
s2=$(sujets "$work/boot.out2" | paste -sd, -)
[ "$s2" = "URGENT redemarre" ] || ko "boot : un seul URGENT attendu (redemarre, A17), obtenu [$s2]"
grep -q "Volume chiffré : fermé" "$work/boot.out2" || ko "boot : état du volume absent de l'URGENT redemarre"
grep -q "Démarrage à 2026-11-22 03:12:00" "$work/boot.out2" || ko "boot : heure de démarrage"
export SHH_ALERTE_MONTE='echo oui'
SHH_ALERTE_MAINTENANT=$((NOW + 2 * 3600)) relance boot
# Volume rouvert : un seul « Rétabli », aucune alerte de redémarrage répétée.
[ "$(cat "$work/boot.out2")" = "ALERTE Rétabli volume : Le volume chiffré est de nouveau déverrouillé." ] || ko "boot : après le même démarrage : $(cat "$work/boot.out2")"
# Volume verrouillé, aucun mot de passe lisible avec un destinataire : pas d'arrêt du script.
printf 'SHH_ALERTE_A=alerte@exemple.test\nSHH_ALERTE_SMTP_HOST=smtp.exemple.test\nSHH_ALERTE_SMTP_USER=u\nSHH_ALERTE_FROM=a@exemple.test\n' >>"$work/env"
export SHH_ALERTE_MDP_FICHIER="$work/absent" SHH_ALERTE_BOOT_ID='echo boot-3' SHH_ALERTE_MONTE='echo non'
export SHH_ALERTE_ETAT="$work/etat-boot"
SHH_ALERTE_MAINTENANT=$((NOW + 3 * 3600)) "$here/alerte.sh" >"$work/boot3.out" 2>"$work/boot3.err" || ko "boot3 : arrêt sans mot de passe lisible ($(cat "$work/boot3.err"))"
grep -q "aucun mot de passe SMTP lisible" "$work/boot3.err" || ko "boot3 : constat absent"
grep -q "^ALERTE URGENT redemarre" "$work/boot3.out" || ko "boot3 : redémarrage non constaté"
[ "$(cat "$work/etat-boot/boot-id")" = boot-1 ] || [ "$(cat "$work/etat-boot/boot-id")" = boot-2 ] || ko "boot3 : identifiant retenu sans envoi"
sed -i '/^SHH_ALERTE_A=/d;/^SHH_ALERTE_SMTP_HOST=/d;/^SHH_ALERTE_SMTP_USER=/d;/^SHH_ALERTE_FROM=/d' "$work/env"
unset SHH_ALERTE_MDP_FICHIER

# 4. Domaine illisible (RDAP muet, pas de date notée) puis date notée en secours.
sain
export SHH_ALERTE_RDAP='false'
lance domaine
attendu domaine "Bilan bilan,À prévoir domaine-illisible"
printf 'SHH_DOMAINE_ECHEANCE=%s\n' "$(jour 20)" >>"$work/env"
lance domaine2
attendu domaine2 "Bilan bilan,À prévoir domaine-bientot"
sed -i '/^SHH_DOMAINE_ECHEANCE=/d' "$work/env"
# RDAP muet : la dernière date lue sert encore.
mkdir -p "$work/etat-rdap-muet"
echo "$(jour 5)T00:00:00Z" >"$work/etat-rdap-muet/domaine-echeance"
lance rdap-muet
attendu rdap-muet "Bilan bilan,URGENT domaine"

# 5. Sans SHH_SAUVEGARDE_URL : sauvegarde non surveillée.
sain
sed -i '/^SHH_SAUVEGARDE_URL=/d' "$work/env"
rm -f "$work/sauvegarde-ok"
lance sans-sauvegarde
attendu sans-sauvegarde "Bilan bilan"

# 6. Destinataire sans SMTP : refus clair, code non nul.
sain
printf 'SHH_ALERTE_A=alerte@exemple.test\n' >>"$work/env"
export SHH_ALERTE_ETAT="$work/etat-smtp"
if "$here/alerte.sh" >/dev/null 2>"$work/smtp.err"; then ko "smtp : accepté sans SHH_ALERTE_SMTP_HOST"; fi
grep -q "SHH_ALERTE_SMTP_HOST" "$work/smtp.err" || ko "smtp : message $(cat "$work/smtp.err")"

sed -i '/^SHH_ALERTE_A=/d' "$work/env"

# 7. Bilan du lundi, tout vert (bilan_ok) : un seul e-mail, quatre sections, « Tout est OK ».
{
	printf "SHH_SAUVEGARDE_URL=file:///nulle-part/\nSHH_SERVEUR_ECHEANCE=%s\n" "$(jour 200)"
	printf 'SHH_ALERTE_A=alerte@exemple.test\nSHH_ALERTE_SMTP_HOST=smtp.exemple.test\nSHH_ALERTE_SMTP_USER=u\n'
	printf "SHH_ALERTE_FROM='Shhgone <a@exemple.test>'\n"
} >>"$work/env"
# Message rendu lisible (courriel.sh : CRLF retirés, objet décodé), parties texte et HTML.
export SHH_COURRIEL_ENVOI=". '$here/courriel.sh'; courriel_lisible >>'$work/courriels'"
# État du serveur des e-mails (rectangle 2 de courriel.sh) : fixe dans le banc.
export SHH_COURRIEL_ETAT_SERVEUR="printf 'ok Site en ligne\nok Appels OK\nok Volume chiffré ouvert\n'"
courriel() { # <essai> : lance, puis garde le bilan envoyé dans $work/<essai>.mail
	: >"$work/courriels"
	lance "$1"
	sed -n '/^Subject: Shhgone Bilan du lundi/,$p' "$work/courriels" >"$work/$1.mail"
}
# html <fichier> : partie HTML du message (courriel.sh) ; verifier_html <essai> <couleur de la
# gravité attendue> (rectangle 1 : vert sans problème, rouge s'il y a à traiter, ambre sinon).
html() { sed -n '/^Content-Type: text\/html; charset=utf-8$/,/^--=_shhgone_/p' "$1"; }
verifier_html() {
	local m=$work/$1.mail h
	h=$(html "$m")
	grep -q '^Content-Type: multipart/alternative; boundary="=_shhgone_[0-9a-f]\{48\}"$' "$work/courriels" || ko "$1 : pas de multipart/alternative"
	grep -q '^Content-Type: text/plain; charset=utf-8$' "$m" || ko "$1 : partie texte absente"
	[ -n "$h" ] || ko "$1 : partie HTML absente"
	grep -qF "class=\"gravite\" style=\"background:$2;" <<<"$h" || ko "$1 : gravité de couleur $2 absente du HTML"
	grep -qF '>Bilan du lundi</span>' <<<"$h" || ko "$1 : « Bilan du lundi » absent du rectangle 1"
	grep -v 'https://exemple.test/' <<<"$h" | sed 's|<a href="http://127.0.0.1:9191/#moderation"||' | grep -ciE '<script|<img|<link|<iframe|<form|src=|href=|url\(|@import|https?://[a-z]' >/dev/null &&
		ko "$1 : script, image, lien ou ressource externe dans le HTML"
	return 0
}
# repete <nom> : aucune ligne répétée, ni dans le texte (verdicts) ni dans le HTML (D42-72).
repete() {
	local d
	d=$(grep -E '^(✅|⚠️|❌) ' "$work/$1.mail" | sort | uniq -d)
	[ -z "$d" ] || ko "$1 : lignes répétées dans le texte : $d"
	d=$(html "$work/$1.mail" | sed -e 's/<[^>]*>//g; s/^[[:space:]]*//; s/[[:space:]]*$//' | grep -v '^$' |
		grep -vxE '[[:punct:][:space:]✓✗!i·]{0,6}|&[a-z#0-9]+;|[0-9]+|Tout est OK|[0-9]+ à (traiter|voir), voir en haut|sudo [^ ]*urgence\.sh [a-z-]+|[0-9]+ à (traiter|voir)( · [0-9]+ à voir)?' | sort | uniq -d)
	[ -z "$d" ] || ko "$1 : lignes répétées dans le HTML : $d"
}
propre() { # aucun secret, aucune adresse IP dans le bilan
	grep -qE '192\.0\.2\.10|203\.0\.113' "$work/$1.mail" && ko "$1 : adresse IP dans le bilan"
	grep -qF 'jeton-secret-de-test' "$work/$1.mail" && ko "$1 : jeton dans le bilan"
	return 0
}
sain
export SHH_ALERTE_APT='true'
courriel vert
m=$work/vert.mail
grep -q "^Subject: Shhgone Bilan du lundi : Tout est OK" "$m" || ko "vert : objet ($(grep '^Subject' "$work/courriels" | head -3))"
for s in "1. Intégrité du serveur" "2. Mises à jour à faire" "3. Santé" "4. Connexions SSH de la semaine"; do
	grep -q "^$s" "$m" || ko "vert : section « $s » absente"
done
grep -q '^⚠️\|^❌' "$m" && ko "vert : avertissement dans un bilan tout vert : $(grep '^⚠️\|^❌' "$m" | head -3)"
for l in "✅ Empreinte du serveur : rien de changé" "✅ Fichiers des paquets Debian conformes" "✅ Image en cours" \
	"   Base d'intégrité : 3f2a-91c0-77de-0b12" "✅ Système à jour" "✅ Aucun redémarrage nécessaire" \
	"✅ analyse de notre code Go (gosec) : rien trouvé" "✅ Dependabot : aucune proposition ouverte" \
	"✅ DNSSEC : actif" "✅ CAA : présent, lié au compte ACME" "✅ SPF : présent" "✅ DKIM : présent (sélecteur default)" \
	"✅ DMARC : présent" "✅ Site joignable : https://exemple.test/ répond 200 en 123 ms" "✅ Version servie = Release signée" \
	"✅ Nom de domaine : verrou de transfert actif" "✅ Hébergement : fin de la location le $(jour 200)" \
	"✅ Mémoire : 60 % disponible" "✅ Sauvegarde : dernière réussie le" "   Dernier redémarrage de la machine : 2026-11-22 03:12:00" \
	"   1 connexion(s) ces 7 derniers jours" "     - $(date -u -d "@$((NOW - 2 * 86400))" '+%Y-%m-%d %H:%M UTC'), compte debian, clé SHA256:YyVEEg6J" \
	"✅ Pièges : 1 posé(s), surveillance active" "✅ Phrase de reconnaissance : posée" \
	"✅ Journal d'audit : couvre les 48 dernières heures" \
	"Rien à signaler : Tout est OK."; do
	grep -qF -- "$l" "$m" || ko "vert : « $l » absent"
done
grep -qF "vieille" "$m" && ko "vert : connexion de plus de 7 jours listée"
grep -q "^To: alerte@exemple.test" "$work/courriels" || ko "vert : destinataire"
propre vert
repete vert
verifier_html vert "#1c64d6"
grep -qF 'Ce que tu dois faire' "$m" && ko "bilan_ok : « Ce que tu dois faire » dans un bilan vert"
grep -qE '>[0-9]+ OK</td>' <(html "$m") || ko "bilan_ok : « N OK » à droite du nom d'une famille"
grep -qF 'tout bon' <(html "$m") && ko "bilan_ok : ancien « ✓ tout bon »"
grep -q 'aria-label="Bon"' <(html "$m") || ko "vert : pastille sans mot pour les lecteurs d'écran"
grep -q 'aria-label="Problème"\|aria-label="À voir"' <(html "$m") && ko "vert : pastille d'avertissement dans un bilan tout vert"
grep -qF "✅ Maintenance programmée : aucune maintenance annoncée" "$m" || ko "vert : maintenance programmée absente du bilan"
# Maintenance programmée (deploy/maintenance.sh, D42-32) : annoncée (✅, avec son heure),
# dépassée sans redémarrage du serveur (⚠️), faite (✅).
mkdir -p "$work/donnees/data"
for cas in "annoncee $((NOW - 3600)) $((NOW + 2 * 86400)) ✅ Maintenance programmée : annoncée : " \
	"depassee $((NOW - 7200)) $((NOW - 3600)) ⚠️ Maintenance programmée : DÉPASSÉE sans redémarrage" \
	"faite $((NOW - 7200 - 86400)) $((NOW - 3600 - 86400)) ✅ Maintenance programmée : faite : serveur redémarré"; do
	read -r nom annonce debut attendu <<<"$cas"
	sain
	printf 'v1 %s %s 30 10\n' "$annonce" "$debut" >"$work/donnees/data/maintenance"
	courriel "maint-$nom"
	grep -qF -- "$attendu" "$work/maint-$nom.mail" || ko "maintenance $nom : « $attendu » absent ($(grep -F 'Maintenance' "$work/maint-$nom.mail"))"
done
rm -f "$work/donnees/data/maintenance"
# Un autre jour que le lundi : pas de bilan.
sain
export SHH_ALERTE_MAINTENANT=$((NOW + 86400))
lance mardi
attendu mardi ""

# 8. Avertissements : mises à jour, Dependabot (dont Caddy), DKIM absent, jeton GitHub absent.
sain
export SHH_ALERTE_APT='printf "Inst openssl [3.0.15-1] (3.0.16-1~deb12u1 Debian-Security:12/stable-security [amd64])\nInst vim [9] (9.1 Debian:12/stable [amd64])\n"'
export SHH_ALERTE_REBOOT="$work/redemarrage"
: >"$work/redemarrage"
echo rouge >"$work/gh-mode"
: >"$work/sans-dkim"
courriel avert
m=$work/avert.mail
grep -q "^Subject: Shhgone Bilan du lundi : [1-9][0-9]* à traiter, [1-9][0-9]* à voir" "$m" || ko "avert : objet $(head -1 "$m")"
for l in "⚠️ Système : 1 mise(s) à jour de sécurité en attente (sur 2)" "⚠️ Redémarrage nécessaire" \
	"❌ analyse de notre code Go (gosec) : failure" "❌ outils épinglés à jour (deploy/outils-a-jour.sh) : failure" \
	"⚠️ contrôle externe du site (ports, TLS, en-têtes) : sauté" "⚠️ Dependabot : 1 proposition(s) ouverte(s)" \
	"     - build(deps): bump caddy from 2.11.9 to 2.11.10 in /deploy" \
	"⚠️ DKIM : introuvable"; do
	grep -qF -- "$l" "$m" || ko "avert : « $l » absent"
done
grep -qF "autre" "$m" && ko "avert : proposition qui n'est pas de Dependabot listée"
propre avert
verifier_html avert "#c4161c"
# Les points à traiter montent dans le résumé (rectangle 3, avant la première section des
# détails) : ❌ avant ⚠️, jamais répétés dans leur section (D42-72) ; aucune ligne du
# HTML ni du texte en double.
h=$(html "$m")
grep -q '>En premier<' <<<"$h" && ko "avert : bloc « En premier » qui répète les points"
for mot in "gosec" "Dependabot" "Système :"; do
	n=$(printf '%s\n' "$h" | sed -e 's/<[^>]*>//g' | grep -c -- "$mot" || true)
	[ "$n" = 1 ] || ko "avert : « $mot » $n fois dans le HTML"
done
repete avert
p_haut=$(awk '/class="blanc"/ {print NR; exit}' <<<"$h")
p_sec=$(awk '/Mises à jour à faire/ {print NR; exit}' <<<"$h")
p_go=$(awk '/analyse de notre code Go \(gosec\)/ {print NR; exit}' <<<"$h")
[ -n "$p_haut" ] || ko "avert : résumé absent du HTML"
[ -z "$p_haut" ] || [ -z "$p_go" ] || [ "$p_haut" -le "$p_go" ] || ko "avert : point ❌ avant le bloc du haut"
[ -z "$p_go" ] || [ -z "$p_sec" ] || [ "$p_go" -lt "$p_sec" ] || ko "avert : point ❌ pas dans le bloc du haut (avant les sections)"
rm -f "$work/sans-dkim" "$work/redemarrage"
# Jeton absent (aucun remplacement, fichier introuvable) : « non configuré », sans échouer.
sain
unset SHH_ALERTE_GITHUB
export SHH_ALERTE_GITHUB_JETON="$work/pas-de-jeton"
courriel sans-jeton
grep -qF "✅ GitHub : facultatif, non configuré" "$work/sans-jeton.mail" || ko "sans-jeton : section GitHub"
grep -qF "Version servie = Release signée" "$work/sans-jeton.mail" && ko "sans-jeton : contrôle GitHub inventé"
# Seulement des ⚠️ : état global « À voir ».
grep -q '^❌' "$work/sans-jeton.mail" && ko "sans-jeton : ❌ inattendu"
verifier_html sans-jeton "#d9480f"
# API en panne : dit, sans échouer.
sain
echo panne >"$work/gh-mode"
courriel panne
grep -qF "⚠️ GitHub : vérification de sécurité illisible" "$work/panne.mail" || ko "panne : non dit"
unset SHH_ALERTE_GITHUB_JETON

# 9. Échecs : intégrité en différence, sauvegarde ancienne, certificat non renouvelé, site muet ;
#    rappel URGENT des différences ; contrôle muet depuis 36 h.
sain
printf "resultat=alerte\ndate=%s\nbase=3f2a-91c0-77de-0b12\nimage=conteneur inattendu\npaquets=2\necarts=5\n" $((NOW - 3600)) >"$work/integrite-etat"
echo $((NOW - 30 * 3600)) >"$work/sauvegarde-ok"
SHH_ALERTE_CERT_FIN="$(jour 3) 12:00:00 GMT"
export SHH_ALERTE_TEMPS='false' SHH_ALERTE_DNS='echo "203.0.113.99 STREAM exemple.test"'
courriel echecs
m=$work/echecs.mail
for l in "❌ Empreinte du serveur : 5 différence(s)" "❌ Fichiers des paquets Debian : 2 fichier(s)" "❌ Image : conteneur inattendu" \
	"❌ Sauvegarde : dernière réussie le" "❌ Certificat HTTPS (Let's Encrypt) : fin le $(jour 3) 12:00 UTC, renouvellement automatique EN ÉCHEC" \
	"❌ Site : https://exemple.test/ ne répond pas" "5. Autres alertes en cours"; do
	grep -qF -- "$l" "$m" || ko "echecs : « $l » absent"
done
# B3 : contrôle de la nuit il y a 1 h (son propre URGENT est parti) : pas de second URGENT tout de
# suite ; rappel un jour après ; envoi d'integrite.sh raté (envoi-echec) : envoyé tout de suite.
grep -q "^ALERTE URGENT integrite-differences" "$work/echecs.out" && ko "echecs : URGENT des différences en double 1 h après celui d'integrite.sh"
SHH_ALERTE_MAINTENANT=$((NOW + 82800)) relance echecs
grep -q "^ALERTE URGENT integrite-differences" "$work/echecs.out2" || ko "echecs : pas de rappel des différences un jour après le contrôle"
mkdir -p "$work/etat-echecs-rate"
printf '%s %s integrite\n' $((NOW - 3600)) $((NOW - 3600)) >"$work/etat-echecs-rate/envoi-echec"
lance echecs-rate
grep -q "^ALERTE URGENT integrite-differences" "$work/echecs-rate.out" || ko "echecs : différences non envoyées alors que l'e-mail d'integrite.sh a échoué"
# I2 (a) : contrôle lancé par deploy.sh, pieges.sh poser ou urgence.sh (--sans-courriel :
# courriel=non, liste affichée à l'écran, aucun e-mail) pendant une installation, après un
# premier incident (integrite-differences vieux de 10 jours) : aucun URGENT, ni maintenant ni au
# rappel du lendemain ; l'état d'avant n'est pas pris pour un e-mail envoyé.
sain
printf "resultat=alerte\ndate=%s\nbase=3f2a-91c0-77de-0b12\nimage=ok\npaquets=0\necarts=3\ncourriel=non\n" $((NOW - 120)) >"$work/integrite-etat"
mkdir -p "$work/etat-installation"
echo $((NOW - 10 * 86400)) >"$work/etat-installation/integrite-differences"
lance installation
grep -q "^ALERTE URGENT integrite-differences" "$work/installation.out" && ko "installation : faux URGENT intégrité pendant une installation (courriel=non)"
[ "$(cat "$work/etat-installation/integrite-differences")" = $((NOW - 10 * 86400)) ] || ko "installation : contrôle sans e-mail noté comme envoyé"
# I2 (b) : second incident : integrite-differences du premier (10 jours) ; le contrôle de la nuit
# vient d'envoyer son URGENT (il y a 1 h) : pas de second URGENT ; rappel un jour après.
sain
printf "resultat=alerte\ndate=%s\nbase=3f2a-91c0-77de-0b12\nimage=ok\npaquets=0\necarts=5\n" $((NOW - 3600)) >"$work/integrite-etat"
mkdir -p "$work/etat-second"
echo $((NOW - 10 * 86400)) >"$work/etat-second/integrite-differences"
lance second
grep -q "^ALERTE URGENT integrite-differences" "$work/second.out" && ko "second : URGENT en double après le premier incident"
SHH_ALERTE_MAINTENANT=$((NOW + 82800)) relance second
grep -q "^ALERTE URGENT integrite-differences" "$work/second.out2" || ko "second : pas de rappel un jour après le contrôle"
# I2 (c) : résultat redevenu ok : integrite-differences effacé.
sain
mkdir -p "$work/etat-revenu"
echo $((NOW - 10 * 86400)) >"$work/etat-revenu/integrite-differences"
lance revenu
[ ! -e "$work/etat-revenu/integrite-differences" ] || ko "revenu : integrite-differences gardé après un contrôle propre"
propre echecs
verifier_html echecs "#c4161c"
grep -qF 'Autres alertes en cours' <(html "$work/echecs.mail") || ko "echecs : autres alertes absentes du HTML"
n=$(grep -E '^(✅|⚠️|❌) ' "$work/echecs.mail" | grep -cE 'Sauvegarde :|aucune sauvegarde réussie' || true)
[ "$n" = 1 ] || ko "echecs : sauvegarde dite $n fois"
repete echecs
sain
printf "resultat=ok\ndate=%s\nbase=3f2a-91c0-77de-0b12\nimage=ok\npaquets=0\necarts=0\n" $((NOW - 40 * 3600)) >"$work/integrite-etat"
courriel muette
grep -q "^ALERTE URGENT integrite-muette" "$work/muette.out" || ko "muette : pas d'URGENT"
grep -qF "❌ Empreinte du serveur : contrôle muet depuis plus de 36 h" "$work/muette.mail" || ko "muette : bilan"
# Non installée (aucun état) : rien d'urgent, dit dans le bilan.
sain
rm -f "$work/integrite-etat"
courriel sans-integrite
grep -q "^ALERTE URGENT integrite" "$work/sans-integrite.out" && ko "sans-integrite : URGENT"
grep -qF "⚠️ Empreinte du serveur : contrôle non installé" "$work/sans-integrite.mail" || ko "sans-integrite : bilan"

# 9 quater. Pièges (deploy/pieges.sh, conception §9) : liste présente et service inactif, ou liste
# vide → URGENT « pieges-muets » ; liste absente (pièges non posés) → rien. Drapeau « piege »
# (« <envoi> <n°> <heure> », écrit par pieges.sh, qui a déjà envoyé l'e-mail) : rappel une fois
# par jour, dans le bilan (« À traiter en premier ») ; jamais de chemin de piège.
sain
printf '/root/.ssh/id_ed25519_ancien\n' >"$work/pieges"
export SHH_PIEGES_LISTE="$work/pieges" SHH_ALERTE_PIEGES='echo inactive'
: >"$work/courriels"
lance muet
grep -q "^ALERTE URGENT pieges-muets : Le service des pièges ne tourne plus" "$work/muet.out" || ko "muet : pas d'URGENT pieges-muets ($(grep ALERTE "$work/muet.out"))"
grep -qxF 'Subject: Shhgone URGENT : surveillance des pièges arrêtée' "$work/courriels" || ko "muet : objet absent"
grep -qF 'id_ed25519_ancien' "$work/courriels" "$work/muet.out" && ko "muet : chemin d'un piège écrit"
cp "$work/courriels" "$work/courriels-pieges"
# deux_passages_pieges_muets : passage suivant (15 min), toujours arrêté : pas de nouvel e-mail.
SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance muet
grep -q 'ALERTE URGENT pieges-muets' "$work/muet.out2" && ko "deux_passages_pieges_muets : URGENT renvoyé 15 min après"
export SHH_ALERTE_PIEGES='echo active'
SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance muet
grep -q 'pieges-muets' "$work/muet.out2" && ko "muet : alerte alors que le service tourne"
[ ! -e "$work/etat-muet/pieges-muets" ] || ko "muet : état gardé après le retour du service (la prochaine coupure attendrait un jour)"
: >"$work/pieges"
lance muet-vide
grep -q "^ALERTE URGENT pieges-muets : La liste des pièges est vide" "$work/muet-vide.out" || ko "muet : liste vide non signalée"
rm -f "$work/pieges"
export SHH_ALERTE_PIEGES='echo inactive'
lance muet-sans
grep -q 'pieges-muets' "$work/muet-sans.out" && ko "muet : alerte sans pièges posés"
# Drapeau « piege » : envoyé par pieges.sh il y a une heure → pas de nouvel e-mail, mais le
# bilan le met en haut avec sa commande.
sain
mkdir -p "$work/etat-piege"
printf '%s 2 %s\n' $((NOW - 3600)) $((NOW - 3600)) >"$work/etat-piege/piege"
courriel piege
grep -qF "❌ Le piège n°2 a été ouvert à $(date -u -d "@$((NOW - 3600))" '+%Y-%m-%d %H:%M') UTC." "$work/piege.mail" || ko "piege : absent du bilan ($(grep -a 'piège' "$work/piege.mail" | head -n 3))"
grep -q '^ALERTE URGENT piege' "$work/piege.out" && ko "piege : renvoyé moins d'un jour après pieges.sh"
grep -q '^Subject: Shhgone URGENT : un piège a été ouvert' "$work/courriels" && ko "piege : e-mail renvoyé moins d'un jour après celui de pieges.sh"
haut=$(sed -n '/^Content-Type: text\/plain; charset=utf-8$/,/^--=_shhgone_/p' "$work/piege.mail" | awk '/^Résumé$/ {d = 1; next} /^Détails$/ {d = 0} d')
grep -qF '❌ Le piège n°2 a été ouvert' <<<"$haut" || ko "piege : absent du résumé"
grep -qF "urgence.sh integrite" <<<"$haut" || ko "piege : commande urgence.sh integrite absente du haut du bilan"
read -r envoi k quand <"$work/etat-piege/piege"
[ "$envoi $k $quand" = "$((NOW - 3600)) 2 $((NOW - 3600))" ] || ko "piege : drapeau changé ($envoi $k $quand)"
# Envoi raté par pieges.sh (date d'envoi 0) : alerte.sh l'envoie, garde le numéro et l'heure.
printf '0 3 %s\n' $((NOW - 600)) >"$work/etat-piege/piege"
# I3 : ouvertures regroupées par pieges.sh (piege-ouvertures) : dites dans le rappel.
printf '7 3,1 %s\n' $((NOW - 300)) >"$work/etat-piege/piege-ouvertures"
: >"$work/courriels"
SHH_ALERTE_MAINTENANT=$((NOW + 60)) relance piege
grep -qxF 'Subject: Shhgone URGENT : un piège a été ouvert' "$work/courriels" || ko "piege : e-mail non renvoyé après un envoi raté"
grep -qF 'piège n°3' "$work/courriels" || ko "piege : numéro absent de l'e-mail"
grep -qF 'En tout depuis la pose des pièges : 7 ouverture(s), piège(s) n°3,1.' "$work/courriels" || ko "piege : ouvertures regroupées absentes du rappel"
rm -f "$work/etat-piege/piege-ouvertures"
cat "$work/courriels" >>"$work/courriels-pieges"
read -r envoi k quand <"$work/etat-piege/piege"
[ "$envoi $k $quand" = "$((NOW + 60)) 3 $((NOW - 600))" ] || ko "piege : drapeau après envoi « $envoi $k $quand »"
# deux_passages_piege : passage suivant (15 min) : pas de nouvel e-mail.
: >"$work/courriels"
SHH_ALERTE_MAINTENANT=$((NOW + 960)) relance piege
grep -q '^ALERTE URGENT piege ' "$work/piege.out2" && ko "deux_passages_piege : URGENT renvoyé 15 min après"
# Ouverture plus récente écrite par pieges.sh pendant l'envoi : jamais écrasée ; réécriture d'un
# coup (aucun fichier .neuf laissé).
printf '0 3 %s\n' $((NOW - 600)) >"$work/etat-piege/piege"
SHH_COURRIEL_ENVOI="cat >/dev/null; printf '5 4 6\\n' >'$work/etat-piege/piege'" SHH_ALERTE_MAINTENANT=$((NOW + 120)) relance piege
[ "$(cat "$work/etat-piege/piege")" = "5 4 6" ] || ko "piege_course : ouverture plus récente écrasée ($(cat "$work/etat-piege/piege"))"
[ ! -e "$work/etat-piege/piege.neuf" ] || ko "piege_course : piege.neuf laissé"
printf '0 3 %s\n' $((NOW - 600)) >"$work/etat-piege/piege"
SHH_ALERTE_MAINTENANT=$((NOW + 180)) relance piege
[ ! -e "$work/etat-piege/piege.neuf" ] || ko "piege_atomique : piege.neuf laissé"
[ "$(cat "$work/etat-piege/piege")" = "$((NOW + 180)) 3 $((NOW - 600))" ] || ko "piege_atomique : drapeau « $(cat "$work/etat-piege/piege") »"

# 9 quinquies. Enregistrement des commandes (auditd en mémoire, conception §8 bis) : auditd
# arrêté ou règles non verrouillées → URGENT « audit-muet » (cas integrite) ; non posé → rien.
sain
export SHH_ALERTE_AUDIT='printf "enabled 1\nfailure 1\npid 42\n"'
: >"$work/courriels"
lance audit-muet
grep -q "^ALERTE URGENT audit-muet : Les règles d'audit ne sont pas verrouillées" "$work/audit-muet.out" || ko "audit_muet : pas d'URGENT pour enabled 1 ($(grep ALERTE "$work/audit-muet.out"))"
grep -qxF 'Subject: Shhgone URGENT : enregistrement des commandes arrêté' "$work/courriels" || ko "audit_muet : objet absent"
# deux_passages_audit_muet : passage suivant, même état : un seul e-mail.
SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance audit-muet
grep -q 'ALERTE URGENT audit-muet' "$work/audit-muet.out2" && ko "deux_passages_audit_muet : URGENT renvoyé 15 min après"
# I5, I6 : début de l'alerte dans audit-muet-depuis, écrit même si l'e-mail ne part pas (drapeau
# lu par urgence.sh et deverrouiller.sh, A3, A4) ; il ne bouge pas aux rappels (fenêtre de
# l'enquête, A10) ; effacé au retour à la normale.
sain
export SHH_ALERTE_AUDIT='printf "enabled 2\nfailure 1\npid 0\n"'
SHH_COURRIEL_ENVOI='cat >/dev/null; false' lance debut-muet
[ ! -f "$work/etat-debut-muet/audit-muet" ] || ko "audit_muet_depuis : date d'envoi retenue malgré l'échec"
[ "$(cat "$work/etat-debut-muet/audit-muet-depuis" 2>/dev/null)" = "$NOW" ] || ko "audit_muet_depuis : drapeau absent quand l'e-mail échoue ($(cat "$work/etat-debut-muet/audit-muet-depuis" 2>&1))"
for j in 0 1 2; do SHH_ALERTE_MAINTENANT=$((NOW + j * 86400 + 900)) relance debut-muet; done
grep -q 'ALERTE URGENT audit-muet' "$work/debut-muet.out2" || ko "audit_muet_depuis : pas de rappel le 3e jour"
[ "$(cat "$work/etat-debut-muet/audit-muet-depuis" 2>/dev/null)" = "$NOW" ] || ko "audit_muet_depuis : début déplacé par les rappels ($(cat "$work/etat-debut-muet/audit-muet-depuis" 2>&1))"
read -r am_envoi _ <"$work/etat-debut-muet/audit-muet" || true
[ "${am_envoi:-}" = $((NOW + 2 * 86400 + 900)) ] || ko "audit_muet_depuis : date du dernier envoi « ${am_envoi:-} »"
export SHH_ALERTE_AUDIT='printf "enabled 2\nfailure 1\npid 42\n"'
SHH_ALERTE_MAINTENANT=$((NOW + 3 * 86400)) relance debut-muet
[ ! -e "$work/etat-debut-muet/audit-muet-depuis" ] && [ ! -e "$work/etat-debut-muet/audit-muet" ] || ko "audit_muet_depuis : gardé après le retour à la normale"
# Même chose pour la surveillance des pièges (pieges-muets-depuis).
sain
export SHH_ALERTE_PIEGES='echo inactive'
SHH_COURRIEL_ENVOI='cat >/dev/null; false' lance debut-pieges
[ "$(cat "$work/etat-debut-pieges/pieges-muets-depuis" 2>/dev/null)" = "$NOW" ] || ko "pieges_muets_depuis : drapeau absent quand l'e-mail échoue"
SHH_ALERTE_MAINTENANT=$((NOW + 86400 + 900)) relance debut-pieges
[ "$(cat "$work/etat-debut-pieges/pieges-muets-depuis" 2>/dev/null)" = "$NOW" ] || ko "pieges_muets_depuis : début déplacé par un rappel"
export SHH_ALERTE_PIEGES='echo active'
SHH_ALERTE_MAINTENANT=$((NOW + 2 * 86400)) relance debut-pieges
[ ! -e "$work/etat-debut-pieges/pieges-muets-depuis" ] || ko "pieges_muets_depuis : gardé après le retour à la normale"
sain
export SHH_ALERTE_AUDIT='printf "enabled 1\nfailure 1\npid 42\n"'
cp "$work/courriels" "$work/courriels-audit"
export SHH_ALERTE_AUDIT='printf "enabled 2\nfailure 1\npid 0\n"'
lance audit-arrete
grep -q "^ALERTE URGENT audit-muet : L'enregistrement des commandes (auditd) ne tourne plus" "$work/audit-arrete.out" || ko "audit_muet : auditd arrêté (pid 0) non signalé"
export SHH_ALERTE_AUDIT='true'
lance audit-absent
grep -q "^ALERTE URGENT audit-muet" "$work/audit-absent.out" || ko "audit_muet : auditctl muet non signalé"
# audit_volume_ferme : volume chiffré fermé (redémarrage, avant deverrouiller.sh) : règles non
# verrouillées, c'est normal (deverrouiller.sh les verrouille après le montage) : pas d'URGENT,
# dit dans le bilan.
sain
export SHH_ALERTE_AUDIT='printf "enabled 1\nfailure 1\npid 42\n"' SHH_ALERTE_MONTE='echo non'
courriel audit-volume-ferme
grep -q 'ALERTE URGENT audit-muet' "$work/audit-volume-ferme.out" && ko "audit_volume_ferme : URGENT alors que le volume est fermé"
grep -qF "verrouillées au déverrouillage du volume" "$work/audit-volume-ferme.mail" || ko "audit_volume_ferme : absent du bilan"
# audit_volume_ferme_inactif : volume fermé mais audit désactivé (enabled 0) : URGENT.
sain
export SHH_ALERTE_AUDIT='printf "enabled 0\nfailure 1\npid 42\n"' SHH_ALERTE_MONTE='echo non'
lance audit-inactif
grep -q 'ALERTE URGENT audit-muet' "$work/audit-inactif.out" || ko "audit_volume_ferme_inactif : enabled 0 accepté"
# audit_sans_volume : verrouillé SANS la surveillance des secrets du volume (marque de ce
# démarrage, deverrouiller.sh ou installer-surveillance.sh) : URGENT ; d'un démarrage précédent : rien.
sain
echo boot-1 >"$work/sans-volume"
SHH_ALERTE_AUDIT_SANS_VOLUME="$work/sans-volume" lance audit-sans-volume
grep -q "ALERTE URGENT audit-muet : .*sans la surveillance des secrets du volume" "$work/audit-sans-volume.out" || ko "audit_sans_volume : pas d'URGENT ($(grep ALERTE "$work/audit-sans-volume.out"))"
# deux_passages_sans_volume : passage suivant (15 min), même marque : un seul e-mail.
SHH_ALERTE_AUDIT_SANS_VOLUME="$work/sans-volume" SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance audit-sans-volume
grep -q 'ALERTE URGENT audit-muet' "$work/audit-sans-volume.out2" && ko "deux_passages_sans_volume : URGENT renvoyé 15 min après"
sain
echo boot-0 >"$work/sans-volume"
SHH_ALERTE_AUDIT_SANS_VOLUME="$work/sans-volume" lance audit-sans-volume-ancien
grep -q 'ALERTE URGENT audit-muet' "$work/audit-sans-volume-ancien.out" && ko "audit_sans_volume : marque d'un démarrage précédent signalée"
sain
rm -f "$work/audit-regles"
lance audit-non-pose
grep -q 'audit-muet' "$work/audit-non-pose.out" && ko "audit_muet : alerte alors qu'auditd n'est pas posé"
# Nouvelles règles en attente d'un redémarrage (installer-surveillance.sh, même démarrage) : dit
# dans le bilan ; d'un démarrage précédent : rien.
sain
echo boot-1 >"$work/audit-attente"
courriel audit-attente
grep -qF "nouvelles règles d'audit au prochain redémarrage" "$work/audit-attente.mail" || ko "audit_attente : absent du bilan"
grep -qF "Enregistrement des commandes (auditd, en mémoire) : actif, règles verrouillées" "$work/audit-attente.mail" || ko "audit : ligne du bilan absente"
echo boot-0 >"$work/audit-attente"
courriel audit-ancien
grep -qF "prochain redémarrage" "$work/audit-ancien.mail" && ko "audit_attente : attente d'un démarrage précédent dite"

# TRACES : dossiers de traces d'incident encore sur le serveur (volume chiffré et disque système),
# avec leur âge et la commande pour les effacer ; plus de 6 mois : à traiter. Effacées : plus rien.
sain
d1=$(date -u -d "@$((NOW - 10 * 86400))" +%Y%m%d)-101010
d2=$(date -u -d "@$((NOW - 200 * 86400))" +%Y%m%d)-090909
mkdir -p "$work/donnees/urgence/$d1" "$work/urgence-racine/traces-$d2" "$work/urgence-racine/autre"
date +%s >"$work/donnees/urgence/compromission"
courriel traces
grep -q "^⚠️ TRACES .*$work/donnees/urgence/$d1.*10 jour" "$work/traces.mail" || ko "traces : dossier du volume absent ou sans âge ($(grep -a TRACES "$work/traces.mail"))"
grep -q "^❌ TRACES .*$work/urgence-racine/traces-$d2.*200 jour" "$work/traces.mail" || ko "traces : dossier du disque système (plus de 6 mois) absent"
[ "$(grep -c 'TRACES' "$work/traces.mail")" -ge 2 ] || ko "traces : deux lignes attendues"
grep -a TRACES "$work/traces.mail" | grep -cF "urgence.sh traces effacer" >/dev/null || ko "traces : commande d'effacement absente"
grep -qF "6 mois" "$work/traces.mail" || ko "traces : durée de garde absente"
grep -qF "plainte : à la fin de la procédure" "$work/traces.mail" || ko "traces : garde en cas de plainte absente"
grep -qF "urgence-racine/autre" "$work/traces.mail" && ko "traces : dossier non daté compté"
rm -rf "$work/donnees/urgence" "$work/urgence-racine"
courriel traces-effacees
grep -q 'TRACES' "$work/traces-effacees.mail" && ko "traces : ligne TRACES après l'effacement"

# 9 bis. Salon signalé (décision du propriétaire du 6 décembre, campagne d'essais, n° 1) :
# « Signalement » ; catégorie grave : « URGENT », sans le message ordinaire en plus. Sans rappel
# (décision du 14 décembre) : un e-mail quand un salon de plus est signalé, puis « clos ».
sain
export SHH_ALERTE_SANTE='echo "{\"ok\":true,\"reports_alert\":false,\"salon_signale\":true,\"salon_signale_grave\":false,\"salons_signales\":2,\"salon_fin\":'$((NOW + 17 * 3600 + 45 * 60))',\"salon_categories\":[0,0,0,0,0,2,0,1,0,0]}"'
courriel salon
attendu salon "Bilan bilan,Signalement salon-signale"
# Détails et lien de la modération (demande du propriétaire du 14 décembre) ; plus de renvoi au
# README ; seul lien du HTML : la modération par le tunnel SSH, texte égal à la cible.
sed -n '/^Subject: Shhgone Signalement/,/^Subject: /p' "$work/courriels" >"$work/salon-sig.mail"
grep -qF "Constaté : lundi 16 novembre 2026, 11:06 UTC" "$work/salon-sig.mail" || ko "salon : jour et heure absents"
grep -qF "Rappel" "$work/salon-sig.mail" && ko "salon : rappel annoncé"
grep -qF "Salons signalés : 2" "$work/salon-sig.mail" || ko "salon : nombre absent"
grep -qF "Catégorie : Harcèlement (2), Arnaque (1)" "$work/salon-sig.mail" || ko "salon : catégories absentes"
grep -qF "Encore en ligne : 17 h 45 min, jusqu'au mardi 17 novembre 2026, 04:51 UTC" "$work/salon-sig.mail" || ko "salon : temps restant absent ($(grep 'Encore' "$work/salon-sig.mail" | head -1))"
grep -qF "README" "$work/salon-sig.mail" && ko "salon : renvoi au README"
h=$(html "$work/salon-sig.mail")
grep -qF '<a href="http://127.0.0.1:9191/#moderation" style="color:#d9480f;font-weight:600;">http://127.0.0.1:9191/#moderation</a>' <<<"$h" || ko "salon : lien de la modération absent"
[ "$(grep -o 'href=' <<<"$h" | wc -l)" = 1 ] || ko "salon : autre lien que la modération"
SHH_ALERTE_MAINTENANT=$((NOW + 23 * 3600)) relance salon
case $(sujets "$work/salon.out2" | paste -sd, -) in *salon-signale*) ko "salon : rappel" ;; esac
# Un salon de plus (2 → 3) : son propre e-mail ; puis un de moins (3 → 2) : rien.
# Un salon clos et un autre signalé entre deux passages (même nombre, autre fin) : son propre e-mail.
export SHH_ALERTE_SANTE='echo "{\"ok\":true,\"salon_signale\":true,\"salon_signale_grave\":false,\"salons_signales\":2,\"salon_fin\":'$((NOW + 20 * 3600))'}"'
SHH_ALERTE_MAINTENANT=$((NOW + 23 * 3600)) relance salon
case $(sujets "$work/salon.out2" | paste -sd, -) in *"Signalement salon-signale"*) ;; *) ko "salon : pas d'e-mail pour un salon qui en remplace un autre" ;; esac
salon_sante() { export SHH_ALERTE_SANTE='echo "{\"ok\":true,\"reports_alert\":false,\"salon_signale\":true,\"salon_signale_grave\":false,\"salons_signales\":'"$1"'}"'; }
salon_sante 3
SHH_ALERTE_MAINTENANT=$((NOW + 23 * 3600)) relance salon
case $(sujets "$work/salon.out2" | paste -sd, -) in *"Signalement salon-signale"*) ;; *) ko "salon : pas d'e-mail pour un salon de plus" ;; esac
salon_sante 2
SHH_ALERTE_MAINTENANT=$((NOW + 23 * 3600)) relance salon
case $(sujets "$work/salon.out2" | paste -sd, -) in *salon-signale*) ko "salon : e-mail pour un salon de moins" ;; esac
grep -q "^ALERTE Rétabli" "$work/salon.out2" && ko "salon : clos alors qu'il en reste"
SHH_ALERTE_MAINTENANT=$((NOW + 47 * 3600)) relance salon
case $(sujets "$work/salon.out2" | paste -sd, -) in *salon-signale*) ko "salon : rappel après un jour" ;; esac
# salons_dossiers : un salon signalé pendant que deux autres finissent (2 → 1, autre dossier) : son
# propre e-mail ; même dossier et un salon de moins : rien.
dossiers_sante() { export SHH_ALERTE_SANTE='echo "{\"ok\":true,\"salon_signale\":true,\"salon_signale_grave\":false,\"salons_signales\":'"$1"',\"salons_dossiers\":'"$2"'}"'; }
dossiers_sante 2 1700000002
lance salon-dossiers
dossiers_sante 1 1700000003
relance salon-dossiers
case $(sujets "$work/salon-dossiers.out2" | paste -sd, -) in *"Signalement salon-signale"*) ;; *) ko "salon-dossiers : pas d'e-mail pour un nouveau dossier" ;; esac
dossiers_sante 1 1700000003
relance salon-dossiers
case $(sujets "$work/salon-dossiers.out2" | paste -sd, -) in *salon-signale*) ko "salon-dossiers : e-mail sans nouveau dossier" ;; esac
export SHH_ALERTE_SANTE='echo "{\"ok\":true,\"reports_alert\":false,\"salon_signale\":true,\"salon_signale_grave\":true}"'
lance salon-grave
attendu salon-grave "Bilan bilan,URGENT salon-signale-grave"
grep -q "terrorisme ou abus sexuels sur mineurs" "$work/salon-grave.out" || ko "salon-grave : texte"
SHH_ALERTE_MAINTENANT=$((NOW + 2 * 3600)) relance salon-grave
case $(sujets "$work/salon-grave.out2" | paste -sd, -) in *salon-signale*) ko "salon-grave : rappel" ;; esac
# Plus de salon signalé : un « Rétabli » par dossier ouvert (grave, ordinaire), puis plus rien ;
# PHAROS rappelé pour le grave seulement. /healthz sans les champs ajoutés (ancien serveur) :
# l'e-mail part quand même, sans ces lignes.
export SHH_ALERTE_SANTE='echo "{\"ok\":true,\"reports_alert\":false,\"salon_signale\":false,\"salon_signale_grave\":false}"'
relance salon-grave
grep -q "^ALERTE Rétabli salon-signale-grave : " "$work/salon-grave.out2" || ko "salon clos : pas de Rétabli grave"
grep -q "^ALERTE Rétabli salon-signale : " "$work/salon-grave.out2" && ko "salon clos : Rétabli d'un dossier jamais ouvert"
SHH_ALERTE_ETAT="$work/etat-salon" relance salon
grep -q "^ALERTE Rétabli salon-signale : " "$work/salon.out2" || ko "salon clos : pas de Rétabli ordinaire"
grep -q "PHAROS" "$work/salon.out2" && ko "salon clos : PHAROS pour un salon ordinaire"
grep -q "PHAROS" "$work/salon-grave.out2" || ko "salon clos : PHAROS absent"
relance salon-grave
grep -q "^ALERTE Rétabli" "$work/salon-grave.out2" && ko "salon clos : Rétabli répété"
export SHH_ALERTE_SANTE='echo "{\"ok\":true,\"reports_alert\":false,\"salon_signale\":true,\"salon_signale_grave\":false}"'
: >"$work/courriels"
lance salon-ancien
grep -qF "Constaté : " "$work/courriels" || ko "salon-ancien : e-mail sans constat"
grep -qE "Catégorie|Encore en ligne|Salons signalés" "$work/courriels" && ko "salon-ancien : ligne inventée"

# 9 bis. Refus du serveur (refus_debit et refus_capacite de /healthz, compteurs depuis son
# démarrage) : URGENT « saturation » quand ils montent de 10 000 (débit) ou de 1 000 (capacité)
# entre deux passages de moins de 30 min ; rien au premier passage, sans les compteurs (ancien
# serveur), ni après un long arrêt de l'alerte ; serveur redémarré : compté depuis zéro.
refus() { export SHH_ALERTE_SANTE='echo "{\"ok\":true,\"reports_alert\":false,\"refus_debit\":'"$1"',\"refus_capacite\":'"$2"'}"'; }
sain
refus 500000 9000
lance refus
attendu refus "Bilan bilan"
[ "$(sed -n 1p "$work/etat-refus/refus-debit")" = "$NOW 500000" ] || ko "refus : compteur non retenu ($(cat "$work/etat-refus/refus-debit" 2>&1))"
refus 509999 9999
SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance refus
[ "$(nb_alertes "$work/refus.out2")" = 0 ] || ko "refus : alerte sous les seuils"
refus 519999 9999
SHH_ALERTE_MAINTENANT=$((NOW + 1800)) relance refus
[ "$(sujets "$work/refus.out2")" = "URGENT saturation" ] || ko "refus : 10 000 refus de débit muets ($(sujets "$work/refus.out2"))"
grep -q "10000 requêtes refusées par la limite de débit" "$work/refus.out2" || ko "refus : raison du débit"
refus 519999 9999
SHH_ALERTE_MAINTENANT=$((NOW + 2700)) relance refus
[ "$(nb_alertes "$work/refus.out2")" = 0 ] || ko "refus : rappel avant un jour"
sain
refus 0 5000
mkdir -p "$work/etat-refus-capacite"
echo "$((NOW - 900)) 4000" >"$work/etat-refus-capacite/refus-capacite"
lance refus-capacite
attendu refus-capacite "Bilan bilan,URGENT saturation"
grep -q "1000 requêtes refusées faute de place" "$work/refus-capacite.out" || ko "refus-capacite : raison"
refus 12000 0
mkdir -p "$work/etat-refus-neuf" "$work/etat-refus-vieux"
echo "$((NOW - 900)) 900000" >"$work/etat-refus-neuf/refus-debit"
lance refus-neuf
attendu refus-neuf "Bilan bilan,URGENT saturation"
echo "$((NOW - 7200)) 1" >"$work/etat-refus-vieux/refus-debit"
lance refus-vieux
attendu refus-vieux "Bilan bilan"

# 9 ter. « À prévoir » : dans le bilan du lundi seulement, aucun e-mail (décision du 8 décembre).
sain
export SHH_ALERTE_NTP='echo no'
courriel prevoir-mail
grep -q "^ALERTE À prévoir horloge" "$work/prevoir-mail.out" || ko "prevoir-mail : horloge non constatée"
grep -q '^Subject: Shhgone À prévoir' "$work/courriels" && ko "prevoir-mail : e-mail « À prévoir » envoyé"
grep -q "horloge non synchronisée" "$work/prevoir-mail.mail" || ko "prevoir-mail : absent du bilan"
grep -q "Message automatique\|! à voir · " "$work/courriels" && ko "prevoir-mail : pied ou légende encore là"

# 10. Envoi raté : la date n'est pas retenue, le prochain passage réessaie.
sain
export SHH_COURRIEL_ENVOI='cat >/dev/null; false'
lance courriel-rate
[ ! -f "$work/etat-courriel-rate/bilan" ] || ko "courriel-rate : date retenue malgré l'échec"
grep -q "impossible (SMTP)" "$work/courriel-rate.err" || ko "courriel-rate : constat absent"
unset SHH_COURRIEL_ENVOI

# 11. Modèle des e-mails de problème (conception 2026-12-08, §5, §6, §10).
CAS_ATTENDUS="hors-ligne volume redemarre integrite couper remettre disque sauvegarde certificat domaine materiel systeme signalements ssh-inconnue restauration phrase reglages pieges traces enquete"
depot=$(cd "$here/.." && pwd)
# La liste des cas est dans une seule variable de alerte.sh (comparée à « urgence.sh --cas »).
cas_script=$(sed -n 's/^CAS_URGENCE="\(.*\)"$/\1/p' "$here/alerte.sh")
[ "$cas_script" = "$CAS_ATTENDUS" ] || ko "cas : CAS_URGENCE de alerte.sh « $cas_script »"
# cas_de <clé> : la table du §6, y compris les clés futures des pièges.
eval "$(sed -n '/^cas_de() {/,/^}/p' "$here/alerte.sh")"
while read -r cle cas; do
	[ "$cas" != - ] || cas=""
	[ "$(cas_de "$cle")" = "$cas" ] || ko "cas_de : « $cle » donne « $(cas_de "$cle") », attendu « $cas »"
	[ -z "$cas" ] || case " $CAS_ATTENDUS " in *" $cas "*) ;; *) ko "cas_de : « $cas » absent de la liste des cas" ;; esac
done <<'FIN'
serveur hors-ligne
conteneur hors-ligne
volume volume
redemarre redemarre
integrite integrite
integrite-differences integrite
integrite-muette integrite
piege integrite
pieges-muets integrite
audit-muet integrite
salon-signale-grave signalements
salon-signale signalements
signalements signalements
disque-données disque
disque-système-inodes disque
disque-données-bientot disque
disque-système-bientot disque
disque-données-rythme-bientot disque
smart materiel
memoire materiel
maj-securite systeme
redemarrage systeme
horloge systeme
unites systeme
saturation hors-ligne
charge systeme
certificat certificat
certificat-inconnu certificat
certificat-bientot certificat
domaine domaine
dns domaine
hebergement domaine
hebergement-bientot domaine
domaine-bientot domaine
domaine-illisible domaine
sauvegarde sauvegarde
ssh ssh-inconnue
couper-volontaire remettre
traces traces
retabli -
bilan -
FIN

# Le réglage de la location vient de deploy/.env (il l'emporte sur l'environnement) : retiré
# pour les pannes, remis pour le bilan.
sed -i '/^SHH_SERVEUR_ECHEANCE=/d' "$work/env"

# Banc de plusieurs pannes, e-mails gardés : chaque passage ajoute à $work/courriels.
capture() { export SHH_COURRIEL_ENVOI=". '$here/courriel.sh'; courriel_lisible >>'$work/courriels'"; }
passages() { # <préfixe> : urgences, signalements, salon, redémarrage
	local n=$1
	sain
	urgences
	printf "resultat=alerte\ndate=%s\nbase=3f2a-91c0-77de-0b12\nimage=ok\npaquets=0\necarts=5\n" $((NOW - 40 * 3600)) >"$work/integrite-etat"
	lance "$n-urgent"
	sain
	export SHH_ALERTE_SANTE='echo "{\"ok\":true,\"reports_alert\":true,\"salon_signale\":true,\"salon_signale_grave\":true}"'
	lance "$n-grave"
	sain
	export SHH_ALERTE_SANTE='echo "{\"ok\":true,\"reports_alert\":false,\"salon_signale\":true,\"salon_signale_grave\":false}"'
	lance "$n-salon"
	sain
	lance "$n-boot"
	export SHH_ALERTE_BOOT_ID='echo boot-2' SHH_ALERTE_MONTE='echo non'
	SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance "$n-boot"
	# Volume toujours fermé un jour plus tard : rappel « volume » (seul).
	SHH_ALERTE_MAINTENANT=$((NOW + 900 + 86400)) relance "$n-boot"
}
cas_attendu() { # <objet> : le cas de urgence.sh que la table du §6 donne à cet objet
	case $1 in
	"Shhgone URGENT : site hors ligne (volume verrouillé)") echo volume ;;
	"Shhgone URGENT : site hors ligne" | "Shhgone URGENT : un service redémarre en boucle" | "Shhgone URGENT : site saturé ou attaqué") echo hors-ligne ;;
	"Shhgone URGENT : le serveur a redémarré") echo redemarre ;;
	"Shhgone URGENT intégrité : "* | "Shhgone URGENT : contrôle d'intégrité arrêté" | "Shhgone URGENT : un piège a été ouvert" | \
		"Shhgone URGENT : surveillance des pièges arrêtée" | "Shhgone URGENT : enregistrement des commandes arrêté") echo integrite ;;
	"Shhgone URGENT : salon signalé (contenu grave)" | "Shhgone Signalement : salon signalé" | "Shhgone URGENT : vague de signalements") echo signalements ;;
	"Shhgone URGENT : disque presque plein ("*) echo disque ;;
	"Shhgone URGENT : disque en panne annoncée" | "Shhgone URGENT : mémoire presque pleine") echo materiel ;;
	"Shhgone URGENT : certificat HTTPS") echo certificat ;;
	"Shhgone URGENT : nom de domaine" | "Shhgone URGENT : location du serveur") echo domaine ;;
	"Shhgone URGENT : sauvegarde en échec") echo sauvegarde ;;
	"Shhgone URGENT : connexion SSH non signalée") echo ssh-inconnue ;;
	esac
}
analyser() { # <nom> [<dépôt attendu>] : $work/courriels, un fichier par e-mail de problème
	local d=$work/mails-$1 f subj t cas c n=0 dep=${2:-$depot}
	rm -rf "$d"
	mkdir -p "$d"
	awk -v d="$d" '/^From: /{n++} {print > (d "/" n)}' "$work/courriels"
	for f in "$d"/*; do
		subj=$(sed -n 's/^Subject: //p' "$f" | sed -n 1p)
		case $subj in "Shhgone Bilan"* | "Shhgone : "*) continue ;; esac
		n=$((n + 1))
		# objets_clairs : aucun tiret entre deux lettres minuscules (un nom technique), sauf le domaine.
		c=${subj//"${SHH_DOMAIN:-exemple.test}"/}
		if [[ $c =~ [a-z]-[a-z] ]]; then ko "objets_clairs ($1) : « $subj »"; fi
		t=$(sed -n '/^Content-Type: text\/plain; charset=utf-8$/,/^--=_shhgone_/p' "$f" | sed '1,3d')
		# Modèle (courriel.sh) : gravité et titre, état du serveur, résumé (raison puis
		# explication), « Ce que tu dois faire » avec la commande, détails ; phrase tout en bas.
		case $(sed -n 1p <<<"$t") in URGENT | Signalement | Rappel) ;; *) ko "modele ($1) : « $subj » sans gravité seule en première ligne" ;; esac
		grep -q '^État du serveur : ' <<<"$t" || ko "modele ($1) : « $subj » sans état du serveur"
		# Règle contre les faux e-mails (M1) : aucune autre commande que urgence.sh.
		if grep -qE 'systemctl status|auditctl -l|integrite\.sh (verifier|refaire)' <<<"$t"; then ko "commandes ($1) : « $subj » demande une commande hors de urgence.sh"; fi
		grep -qx 'Ce que tu dois faire' <<<"$t" || ko "modele ($1) : « $subj » sans « Ce que tu dois faire »"
		# une raison et une explication dans le résumé
		[ "$(sed -n '/^Résumé$/,/^$/p' <<<"$t" | grep -vc '^Résumé$\|^$')" -ge 2 ] || ko "modele ($1) : « $subj » sans raison ni explication"
		# commande_par_cle : urgence.sh <cas>, cas connu, au vrai chemin du dépôt
		cas=$(grep -o 'urgence\.sh [a-z-]*' <<<"$t" | sed -n 1p | cut -d' ' -f2 || true)
		case " $CAS_ATTENDUS " in *" $cas "*) ;; *) ko "commande_par_cle ($1) : « $subj » : cas « $cas » inconnu" ;; esac
		[ "$cas" = "$(cas_attendu "$subj")" ] || ko "commande_par_cle ($1) : « $subj » : cas « $cas », attendu « $(cas_attendu "$subj") »"
		grep -qxF "  \$ sudo $dep/deploy/urgence.sh $cas" <<<"$t" || ko "chemin_reel ($1) : « $subj » : commande « $(grep 'urgence.sh' <<<"$t") »"
		if grep -qF '/opt/shhdrop' "$f"; then ko "chemin_reel ($1) : /opt/shhdrop en dur dans « $subj »"; fi
		if grep -q 'vous \|votre\|vos ' <<<"$t"; then ko "modele ($1) : vouvoiement dans « $subj »"; fi
	done
	[ "$n" -gt 0 ] || ko "analyser ($1) : aucun e-mail de problème"
	return 0
}
: >"$work/courriels"
capture
passages mod
analyser mod
for o in "Shhgone URGENT : site hors ligne" "Shhgone URGENT : un service redémarre en boucle" "Shhgone URGENT : disque presque plein (93 %)" \
	"Shhgone URGENT : disque presque plein (95 %)" "Shhgone URGENT : disque en panne annoncée" "Shhgone URGENT : mémoire presque pleine" \
	"Shhgone URGENT : certificat HTTPS" "Shhgone URGENT : nom de domaine" "Shhgone URGENT : location du serveur" \
	"Shhgone URGENT : sauvegarde en échec" "Shhgone URGENT intégrité : 5 différence(s)" "Shhgone URGENT : contrôle d'intégrité arrêté" \
	"Shhgone URGENT : vague de signalements" "Shhgone URGENT : salon signalé (contenu grave)" "Shhgone Signalement : salon signalé" \
	"Shhgone URGENT : le serveur a redémarré" "Shhgone URGENT : site hors ligne (volume verrouillé)"; do
	grep -qxF "Subject: $o" "$work/courriels" || ko "objets : « $o » jamais envoyé"
done
for r in "Raison : Le serveur ne répond plus à son contrôle de santé" "Raison : Le volume chiffré n'est pas déverrouillé" \
	"Raison : Démarrage à 2026-11-22 03:12:00" "Raison : Terrorisme ou abus sexuels sur mineurs, à traiter dans l'heure" \
	"Raison : Un salon attend ta décision" "Raison : 5 signalements ou plus dans l'heure" "Raison : Disque données à 93 %" \
	"Raison : Aucune sauvegarde réussie depuis plus de 26 h" "Raison : Le contrôle d'intégrité a trouvé un écart" \
	"Raison : Pas de contrôle depuis plus de 36 h"; do
	grep -qF -- "${r#Raison : }" "$work/courriels" || ko "raisons : « $r » absente"
done

# Pièges : même modèle (raison, explication, commande urgence.sh integrite au vrai chemin).
cp "$work/courriels-pieges" "$work/courriels"
analyser pieges
# Enregistrement des commandes arrêté : même modèle.
cp "$work/courriels-audit" "$work/courriels"
analyser audit

# chemin_reel : banc lancé depuis une copie hors de /opt/shhdrop : la commande porte le vrai chemin.
mkdir -p "$work/copie"
mkdir -p "$work/copie/deploy"
cp "$here"/{alerte,courriel,lire-env,annonce,entretien,dependances}.sh "$work/copie/deploy/"
: >"$work/courriels"
ALERTE_BIN="$work/copie/deploy/alerte.sh" passages copie
analyser copie "$work/copie"
if grep -E 'sudo deploy/' "$work/courriels"; then ko "chemin_reel : chemin relatif « sudo deploy/ » dans un e-mail"; fi
grep -qF "$work/copie/deploy/urgence.sh" "$work/courriels" || ko "chemin_reel : chemin de la copie absent"
if grep -qF '/opt/shhdrop' "$work/courriels" "$work"/copie-*.out; then ko "chemin_reel : /opt/shhdrop dans la sortie ou les e-mails"; fi

# Retour en ligne : même forme d'objet que « Shhgone : volume déverrouillé ».
sain
export SHH_ALERTE_SANTE='echo "{\"ok\":false}"'
: >"$work/courriels"
lance retour
export SHH_ALERTE_SANTE='echo "{\"ok\":true}"'
SHH_ALERTE_MAINTENANT=$((NOW + 3600)) relance retour
grep -qxF 'Subject: Shhgone : site de nouveau en ligne' "$work/courriels" || ko "retour : objet « $(grep '^Subject' "$work/courriels" | tr '\n' '|') »"

# Seuils du disque : URGENT à 90 %, « bientôt » à 75 % (inchangés) ; la projection vise 90 %.
for pct in 74 89 90; do
	sain
	export SHH_ALERTE_DF="printf 'Use%% IUse%%\n $pct%%  2%%\n'"
	lance "seuil$pct"
done
case $(sujets "$work/seuil89.out" | paste -sd, -) in *"URGENT disque"*) ko "seuil : URGENT à 89 %" ;; esac
case $(sujets "$work/seuil89.out" | paste -sd, -) in *"disque-données-bientot"*) ;; *) ko "seuil : « bientôt » absent à 89 %" ;; esac
case $(sujets "$work/seuil90.out" | paste -sd, -) in *"URGENT disque-données"*) ;; *) ko "seuil : pas d'URGENT à 90 %" ;; esac
case $(sujets "$work/seuil74.out" | paste -sd, -) in *bientot*) ko "seuil : « bientôt » à 74 %" ;; esac

# couper : avec le drapeau couper-volontaire (secondes Unix, écrit par urgence.sh couper), les
# alertes du certificat se taisent et le bilan dit « site coupé volontairement ».
sain
export SHH_ALERTE_CERT_DEBUT SHH_ALERTE_CERT_FIN
SHH_ALERTE_CERT_DEBUT="$(date -u -d "@$((NOW - 5 * 86400))" '+%Y-%m-%d %H:%M:%S GMT')"
SHH_ALERTE_CERT_FIN="$(date -u -d "@$((NOW + 20 * 3600))" '+%Y-%m-%d %H:%M:%S GMT')"
: >"$work/courriels"
lance couper-sans
grep -q "^ALERTE URGENT certificat " "$work/couper-sans.out" || ko "couper : sans drapeau, l'alerte du certificat devrait sortir"
sed -n '/^Subject: Shhgone Bilan du lundi/,$p' "$work/courriels" | grep -cF 'Version servie' >/dev/null || ko "couper : sans drapeau, « Version servie » attendue dans le bilan"
grep -q '^Subject: Shhgone URGENT : certificat HTTPS' "$work/courriels" || ko "couper : sans drapeau, e-mail du certificat absent"
: >"$work/courriels"
mkdir -p "$work/etat-couper"
echo $((NOW - 7200)) >"$work/etat-couper/couper-volontaire"
lance couper
if grep -qE '^ALERTE [^ ]+ certificat' "$work/couper.out"; then ko "couper : alerte du certificat malgré le drapeau"; fi
if grep '^Subject' "$work/courriels" | grep -ci 'certificat' >/dev/null; then ko "couper : e-mail du certificat malgré le drapeau"; fi
m=$(sed -n '/^Subject: Shhgone Bilan du lundi/,$p' "$work/courriels")
grep -qF 'site coupé volontairement depuis' <<<"$m" || ko "couper : « site coupé volontairement » absent du bilan"
if grep -qF 'Certificat HTTPS' <<<"$m"; then ko "couper : ligne du certificat dans le bilan d'un site coupé"; fi
grep -qF 'urgence.sh remettre' <<<"$m" || ko "couper : commande remettre absente du bilan"
if grep -qF 'Version servie' <<<"$m"; then ko "couper : « Version servie » (site arrêté exprès) dans le bilan"; fi
# Certificat de 90 jours à 15 jours de sa fin : « certificat-bientot » se tait aussi.
unset SHH_ALERTE_CERT_DEBUT
SHH_ALERTE_CERT_FIN="$(jour 15) 12:00:00 GMT"
mkdir -p "$work/etat-couper-bientot"
echo $((NOW - 7200)) >"$work/etat-couper-bientot/couper-volontaire"
lance couper-bientot
if grep -qE 'certificat-bientot' "$work/couper-bientot.out"; then ko "couper : certificat-bientot malgré le drapeau"; fi
lance bientot-sans
grep -qE 'certificat-bientot' "$work/bientot-sans.out" || ko "couper : sans drapeau, certificat-bientot attendu"
# Certificat illisible (Caddy arrêté) : aucune alerte du certificat avec le drapeau, une sans.
SHH_ALERTE_CERT_FIN="illisible"
mkdir -p "$work/etat-couper-illisible"
echo $((NOW - 7200)) >"$work/etat-couper-illisible/couper-volontaire"
: >"$work/courriels"
lance couper-illisible
if grep -qE 'ALERTE .* certificat' "$work/couper-illisible.out"; then ko "couper : alerte du certificat illisible malgré le drapeau"; fi
if grep '^Subject' "$work/courriels" | grep -ci 'certificat' >/dev/null; then ko "couper : e-mail du certificat illisible malgré le drapeau"; fi
lance illisible-sans
grep -qE 'ALERTE .* certificat-bientot' "$work/illisible-sans.out" || ko "couper : sans drapeau, certificat illisible attendu"
unset SHH_ALERTE_CERT_DEBUT

printf 'SHH_SERVEUR_ECHEANCE=%s\n' "$(jour 200)" >>"$work/env"
# bilan_premier : 2 points rouges et 5 orange montent dans « À traiter en premier » (avant la
# première section), chacun une seule fois dans l'e-mail, avec sa commande ; chaque section
# touchée dit « N à traiter, voir en haut ».
sain
export SHH_ALERTE_APT='printf "Inst openssl [3.0.15-1] (3.0.16-1~deb12u1 Debian-Security:12/stable-security [amd64])\n"'
export SHH_ALERTE_REBOOT="$work/redemarrage"
: >"$work/redemarrage"
: >"$work/sans-dkim"
export SHH_ALERTE_DF='printf "Use%% IUse%%\n 80%%  2%%\n"'
export SHH_ALERTE_MEMINFO='printf "MemTotal: 1000 kB\nMemAvailable: 50 kB\n"'
echo $((NOW - 30 * 3600)) >"$work/sauvegarde-ok"
courriel premier
m=$work/premier.mail
sed -n '/^Content-Type: text\/plain; charset=utf-8$/,/^--=_shhgone_/p' "$m" | sed '1,3d' >"$work/premier.txt"
t=$work/premier.txt
grep -q "^Subject: Shhgone Bilan du lundi : 2 à traiter, 5 à voir" "$m" || ko "premier : objet $(grep '^Subject' "$m")"
[ "$(grep -c '^Résumé$' "$t")" = 1 ] || ko "premier : résumé attendu une fois"
haut=$(awk '/^Résumé$/ {d = 1; next} /^Détails$/ {d = 0} d' "$t")
[ "$(grep -c '^❌ ' <<<"$haut")" = 2 ] || ko "premier : 2 points rouges attendus sous le titre"
[ "$(grep -c '^⚠️ ' <<<"$haut")" = 5 ] || ko "premier : 5 points orange attendus sous le titre"
[ "$(grep -E '^(❌|⚠️) ' <<<"$haut" | head -2 | grep -c '^❌')" = 2 ] || ko "premier : les points rouges ne sont pas en tête"
[ "$(grep -cE '^(❌|⚠️) ' "$t")" = 7 ] || ko "premier : 7 points seulement, chacun une fois, dans l'e-mail ($(grep -cE '^(❌|⚠️) ' "$t"))"
for frag in "Sauvegarde :" "Mémoire :" "mise(s) à jour de sécurité" "Redémarrage nécessaire" "DKIM : introuvable" "Disque des données :" "disque système à"; do
	[ "$(grep -c -- "$frag" "$t")" = 1 ] || ko "premier : « $frag » dit $(grep -c -- "$frag" "$t") fois dans le texte"
done
for cas in sauvegarde materiel reglages; do
	[ "$(grep -c "urgence\.sh $cas\$" <<<"$haut")" = 1 ] || ko "premier : commande « $cas » absente du bloc du haut"
done
# Une commande par cas, sans doublon (deux points systeme, deux points disque).
[ "$(grep -c 'urgence\.sh systeme$' <<<"$haut")" = 1 ] || ko "premier : une commande systeme attendue"
[ "$(grep -c 'urgence\.sh disque$' <<<"$haut")" = 1 ] || ko "premier : une commande disque attendue"
[ "$(grep -c 'urgence\.sh' "$t")" = 5 ] || ko "premier : commandes hors de « Ce que tu dois faire » ou en trop ($(grep -c 'urgence\.sh' "$t"))"
grep -q "^  \\$ sudo $depot/deploy/urgence.sh sauvegarde\$" "$t" || ko "premier : commande mal formée"
voir() { sed -n "/^$1\. /,/^\$/p" "$t"; }
grep -qx '   2 à voir, voir en haut' <(voir 2) || ko "premier : section 2 (points orange seulement) sans « 2 à voir, voir en haut »"
grep -qx '   4 à traiter, voir en haut' <(voir 3) || ko "premier : section 3 sans « 4 à traiter, voir en haut »"
grep -qx '   1 à voir, voir en haut' <(voir 5) || ko "premier : section 5 (orange seulement) sans « 1 à voir, voir en haut »"
if grep -q 'voir en haut' <(voir 1); then ko "premier : section 1 intacte mais renvoyée en haut"; fi
if grep -q 'voir en haut' <(voir 4); then ko "premier : section 4 renvoyée en haut sans point"; fi
verifier_html premier "#c4161c"
grep -qF 'class="faire"' <(html "$m") || ko "premier : « Ce que tu dois faire » absent du HTML"
grep -qE '>2 à voir( · [0-9]+ OK)?</td>' <(html "$m") || ko "premier : section 2 sans « voir en haut » dans le HTML"
grep -qE 'color:#9a6a00;white-space:nowrap;padding-left:8px;">2 à voir' <(html "$m") || ko "premier : résumé orange attendu pour la section 2"
grep -qE 'color:#c4161c;white-space:nowrap;padding-left:8px;">4 à traiter' <(html "$m") || ko "premier : résumé rouge attendu pour la section 3"
propre premier
repete premier
rm -f "$work/sans-dkim" "$work/redemarrage"
unset SHH_COURRIEL_ENVOI

# --- Vague finale (lot L) -----------------------------------------------------------------------
# Destinataire posé (deploy/.env des essais 7 et suivants) : envois simulés, recueillis.
capture

# A6. Dossier d'état non inscriptible (disque plein, simulé par /dev/full) : aucun arrêt, tous les
# contrôles suivants tournent, l'état va en mémoire (secours) ; un seul URGENT disque par jour.
sain
export SHH_ALERTE_DF='printf "Use%% IUse%%\n 100%%  2%%\n"' SHH_ALERTE_PIEGES='echo inactive'
export SHH_ALERTE_AUDIT='printf "enabled 1\nfailure 1\npid 42\n"'
plein() { # chaque écriture d'état (fichier.neuf puis mv) tombe sur /dev/full
	local e=$work/etat-plein n
	mkdir -p "$e"
	for n in disque-données disque-système pieges-muets audit-muet bilan restauration boot-id echantillon-données \
		echantillon-système domaine-echeance domaine-verrou ct series-servies maj-securite-nombre maj-total-nombre \
		maj-service-retard dependances vu-pieges vu-audit vu-integrite volume-monte grace maj-securite redemarrage \
		horloge unites charge audit-muet-depuis pieges-muets-depuis; do
		rm -f "$e/$n.neuf"
		ln -s /dev/full "$e/$n.neuf"
	done
}
plein
lance plein
for s in "URGENT disque-données" "URGENT pieges-muets" "URGENT audit-muet" "Bilan bilan"; do
	grep -q "^ALERTE ${s%% *} ${s#* } " "$work/plein.out" || ko "disque_plein : « $s » absent (contrôles suivants arrêtés ?)"
done
[ -f "$work/secours/disque-données" ] || ko "disque_plein : état de secours non écrit"
[ -z "$(find "$work/etat-plein" -type f ! -name verrou)" ] || ko "disque_plein : écrit sur le disque plein : $(find "$work/etat-plein" -type f)"
plein
SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance plein
grep -qE '^ALERTE URGENT (disque-données|pieges-muets|audit-muet|bilan) ' "$work/plein.out2" && ko "disque_plein : URGENT répété 15 min après ($(grep ALERTE "$work/plein.out2"))"

# A14. Contrôles de sécurité (intégrité, pièges, audit) AVANT les contrôles par le réseau ; limites
# de temps sur les commandes qui peuvent rester bloquées.
sain
: >"$work/ordre"
export SHH_ALERTE_PIEGES="echo pieges >>'$work/ordre'; echo active"
export SHH_ALERTE_AUDIT="echo audit >>'$work/ordre'; printf 'enabled 2\npid 42\n'"
export SHH_ALERTE_SANTE="echo sante >>'$work/ordre'; echo '{\"ok\":true}'"
export SHH_ALERTE_DNS="echo dns >>'$work/ordre'; echo '192.0.2.10 STREAM exemple.test'"
lance ordre
o=$(paste -sd' ' "$work/ordre")
case $o in "pieges audit "*sante*dns*) ;; *) ko "ordre : contrôles de sécurité après le réseau ($o)" ;; esac
for motif in 'uptime -s' 'nft -n' 'curl -sk' 'openssl s_client' '/deploy.sh" health' 'docker ps' 'getent ahosts' 'dig +short' 'auditctl -s' 'systemctl is-active' 'smartctl -H'; do
	lignes=$(grep -v '^[[:space:]]*#' "$here/alerte.sh" | grep -F -- "$motif") || ko "timeout : « $motif » introuvable dans alerte.sh"
	grep -vc 'timeout ' <<<"$lignes" >/dev/null && ko "timeout : « $motif » sans limite de temps"
done

# A15. Envoi raté : noté dans envoi-echec, date de l'alerte non retenue ; au premier envoi réussi,
# le bilan le dit en rouge avec la commande d'essai, puis la note est effacée.
sain
export SHH_COURRIEL_ENVOI='cat >/dev/null; false'
lance envoi-rate
[ -s "$work/etat-envoi-rate/envoi-echec" ] || ko "envoi_rate : envoi-echec non écrit"
[ ! -f "$work/etat-envoi-rate/bilan" ] || ko "envoi_rate : bilan noté envoyé"
capture
: >"$work/courriels"
SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance envoi-rate
grep -qF "❌ E-mails d'alerte : envoi en échec depuis" "$work/courriels" || ko "envoi_rate : bilan sans la panne d'envoi"
grep -qF "deploy/alerte.sh --essai" "$work/courriels" || ko "envoi_rate : commande d'essai absente du bilan"
[ ! -f "$work/etat-envoi-rate/envoi-echec" ] || ko "envoi_rate : envoi-echec gardé après un envoi réussi"
# alerte.sh --essai : un seul e-mail (phrase en tête), rien d'autre ; raté : code 1 ; usage : 64.
sain
capture
: >"$work/courriels"
export SHH_ALERTE_ETAT="$work/etat-essai"
c=0
"$here/alerte.sh" --essai >"$work/essai.out" 2>&1 || c=$?
[ "$c" = 0 ] || ko "essai : code $c ($(cat "$work/essai.out"))"
[ "$(grep -c '^Subject: ' "$work/courriels")" = 1 ] || ko "essai : $(grep -c '^Subject: ' "$work/courriels") e-mail(s) au lieu de 1"
grep -qxF "Subject: Shhgone : e-mail d'essai des alertes" "$work/courriels" || ko "essai : objet ($(grep '^Subject' "$work/courriels"))"
grep -qx 'Phrase : phrase-du-banc' "$work/courriels" || ko "essai : phrase absente"
grep -q 'envoyé' "$work/essai.out" || ko "essai : résultat non dit"
grep -qF 'phrase-du-banc' "$work/essai.out" && ko "essai : phrase affichée à l'écran"
c=0
SHH_COURRIEL_ENVOI='cat >/dev/null; false' "$here/alerte.sh" --essai >"$work/essai2.out" 2>&1 || c=$?
[ "$c" = 1 ] || ko "essai : envoi raté, code $c"
grep -q 'ÉCHEC' "$work/essai2.out" || ko "essai : échec non dit ($(cat "$work/essai2.out"))"
c=0
"$here/alerte.sh" --autre >/dev/null 2>&1 || c=$?
[ "$c" = 64 ] || ko "essai : argument inconnu, code $c"
printf 'SHH_DOMAIN=exemple.test\n' >"$work/env-sans-a"
c=0
SHH_ENV_FILE="$work/env-sans-a" "$here/alerte.sh" --essai >"$work/essai3.out" 2>&1 || c=$?
{ [ "$c" = 2 ] && grep -qF 'SHH_ALERTE_A' "$work/essai3.out"; } || ko "essai : sans destinataire, code $c ($(cat "$work/essai3.out"))"

# A15 (connexion SSH) : e-mail de connexion raté (non-envoye, à côté du registre) → URGENT au
# passage suivant, ligne retirée après l'envoi ; raté de nouveau : gardée ; une nouvelle
# connexion ratée plus tard repart tout de suite (pas un jour après).
sain
capture
: >"$work/courriels"
mkdir -p "$work/ssh-dir"
cp "$work/ssh" "$work/ssh-dir/connexions"
export SHH_ALERTE_SSH="$work/ssh-dir/connexions"
printf '%s debian SHA256:YyVEEg6JAlVene7LI/FZlR/WRtBxP+UbvCD83BdgZWQ\n' $((NOW - 600)) >"$work/ssh-dir/non-envoye"
SHH_COURRIEL_ENVOI='cat >/dev/null; false' lance ssh-rate
[ -s "$work/ssh-dir/non-envoye" ] || ko "ssh_non_envoye : ligne perdue après un nouvel échec"
SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance ssh-rate
grep -qxF 'Subject: Shhgone URGENT : connexion SSH non signalée' "$work/courriels" || ko "ssh_non_envoye : pas d'URGENT ($(grep '^Subject' "$work/courriels"))"
grep -qF 'compte debian' "$work/courriels" || ko "ssh_non_envoye : compte absent"
grep -qF "urgence.sh ssh-inconnue" "$work/courriels" || ko "ssh_non_envoye : commande absente"
[ ! -s "$work/ssh-dir/non-envoye" ] || ko "ssh_non_envoye : ligne gardée après l'envoi"
cp "$work/courriels" "$work/courriels-ssh"
: >"$work/courriels"
printf '%s debian SHA256:YyVEEg6JAlVene7LI/FZlR/WRtBxP+UbvCD83BdgZWQ\n' $((NOW + 1500)) >"$work/ssh-dir/non-envoye"
SHH_ALERTE_MAINTENANT=$((NOW + 2100)) relance ssh-rate
grep -qxF 'Subject: Shhgone URGENT : connexion SSH non signalée' "$work/courriels" || ko "ssh_non_envoye : nouvelle connexion ratée retenue un jour"
# M6 : ligne au compte hors motif (majuscule) : jamais bloquée ; dite dans l'URGENT (sans son
# contenu), puis retirée avec la ligne envoyée ; seule : envoyée et retirée aussi.
: >"$work/courriels"
printf '%s Admin SHA256:YyVEEg6JAlVene7LI/FZlR/WRtBxP+UbvCD83BdgZWQ\n%s debian SHA256:YyVEEg6JAlVene7LI/FZlR/WRtBxP+UbvCD83BdgZWQ\n' $((NOW + 2200)) $((NOW + 2300)) >"$work/ssh-dir/non-envoye"
SHH_ALERTE_MAINTENANT=$((NOW + 3100)) relance ssh-rate
grep -qF 'illisible' "$work/courriels" || ko "ssh_illisible : ligne hors motif non dite dans l'URGENT"
grep -qF 'Admin' "$work/courriels" && ko "ssh_illisible : contenu d'une ligne hors motif envoyé tel quel"
[ ! -s "$work/ssh-dir/non-envoye" ] || ko "ssh_illisible : ligne hors motif gardée ($(cat "$work/ssh-dir/non-envoye"))"
: >"$work/courriels"
printf '%s Admin SHA256:YyVEEg6JAlVene7LI/FZlR/WRtBxP+UbvCD83BdgZWQ\n' $((NOW + 2800)) >"$work/ssh-dir/non-envoye"
SHH_ALERTE_MAINTENANT=$((NOW + 4100)) relance ssh-rate
grep -qxF 'Subject: Shhgone URGENT : connexion SSH non signalée' "$work/courriels" || ko "ssh_illisible : seule ligne hors motif, aucun URGENT"
[ ! -s "$work/ssh-dir/non-envoye" ] || ko "ssh_illisible : seule ligne hors motif gardée"
cp "$work/courriels-ssh" "$work/courriels"
analyser ssh

# A16. Défenses retirées : la liste des pièges, le fichier des règles d'audit et l'état
# d'intégrité, vus une fois, puis effacés → URGENT (pas le silence).
sain
printf '/root/env.bak\n' >"$work/pieges-vu"
export SHH_PIEGES_LISTE="$work/pieges-vu"
lance vu
rm -f "$work/pieges-vu" "$work/audit-regles" "$work/integrite-etat"
SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance vu
grep -q "^ALERTE URGENT pieges-muets : La liste des pièges a disparu" "$work/vu.out2" || ko "vu : liste des pièges effacée sans alerte"
grep -q "^ALERTE URGENT audit-muet : Le fichier des règles d'audit a disparu" "$work/vu.out2" || ko "vu : règles d'audit effacées sans alerte"
grep -q "^ALERTE URGENT integrite-muette : L'état du contrôle d'intégrité a disparu" "$work/vu.out2" || ko "vu : état d'intégrité effacé sans alerte"
# Bilan : défenses absentes → « à voir », jamais « Tout est OK ».
sain
export SHH_PIEGES_LISTE="$work/pas-de-pieges"
unset SHH_ALERTE_PHRASE
courriel defenses
grep -qF "⚠️ Pièges : non posés" "$work/defenses.mail" || ko "defenses : pièges non posés non dits"
grep -qF "⚠️ Phrase de reconnaissance : non posée" "$work/defenses.mail" || ko "defenses : phrase non posée non dite"
grep -qF "urgence.sh pieges" "$work/defenses.mail" || ko "defenses : commande pieges absente"
grep -qF "urgence.sh phrase" "$work/defenses.mail" || ko "defenses : commande phrase absente"
grep -qF "Tout est OK." "$work/defenses.mail" && ko "defenses : « Tout est OK » sans pièges ni phrase"
# Phrase dans un deploy/.env lisible par d'autres comptes (0644) : avertissement avec chmod 0600 ;
# en 0600 : rien.
sain
cp "$work/env" "$work/env-phrase"
printf 'SHH_ALERTE_PHRASE=phrase-du-banc\n' >>"$work/env-phrase"
chmod 0644 "$work/env-phrase"
SHH_ENV_FILE="$work/env-phrase" courriel env-lisible
grep -qF "⚠️ deploy/.env lisible par d'autres comptes alors qu'il contient la phrase : sudo $depot/deploy/urgence.sh phrase (remet 0600" "$work/env-lisible.mail" || ko "env_lisible : avertissement absent"
chmod 0600 "$work/env-phrase"
SHH_ENV_FILE="$work/env-phrase" courriel env-prive
grep -qF "lisible par d'autres comptes" "$work/env-prive.mail" && ko "env_lisible : avertissement en 0600"
# A18 : pose en cours (drapeau pieges-pose de pieges.sh, moins de 15 min) : pas de pieges-muets ;
# drapeau trop vieux : URGENT.
sain
export SHH_ALERTE_PIEGES='echo inactive'
mkdir -p "$work/etat-pose"
echo $((NOW - 60)) >"$work/etat-pose/pieges-pose"
lance pose
grep -q 'pieges-muets' "$work/pose.out" && ko "pose : pieges-muets pendant la pose"
echo $((NOW - 1200)) >"$work/etat-pose/pieges-pose"
relance pose
grep -q '^ALERTE URGENT pieges-muets' "$work/pose.out2" || ko "pose : drapeau de pose périmé qui fait taire les pièges"
# verifier-site (A16, B4) : vieux de plus de 3 h → ⚠️ ; un échec → ⚠️ sans commande d'intégrité ;
# 3 échecs → ❌ ; sans jeton : « non vérifiable », jamais ✅.
for cas in "vieux|⚠️ Version servie : contrôle horaire de GitHub arrêté" "echec1|⚠️ Version servie : le dernier contrôle de GitHub a échoué" \
	"echec3|❌ Version servie : les 3 derniers contrôles de GitHub ont ÉCHOUÉ"; do
	sain
	echo "${cas%%|*}" >"$work/vs-mode"
	courriel "vs-${cas%%|*}"
	grep -qF -- "${cas#*|}" "$work/vs-${cas%%|*}.mail" || ko "verifier_site ${cas%%|*} : « ${cas#*|} » absent"
	grep -qF '✅ Version servie' "$work/vs-${cas%%|*}.mail" && ko "verifier_site ${cas%%|*} : ✅ quand même"
done
grep -qF 'urgence.sh integrite' "$work/vs-echec1.mail" && ko "verifier_site : un seul échec renvoie à urgence.sh integrite"
grep -qF 'urgence.sh integrite' "$work/vs-echec3.mail" || ko "verifier_site : 3 échecs sans urgence.sh integrite"
sain
unset SHH_ALERTE_GITHUB
export SHH_ALERTE_GITHUB_JETON="$work/pas-de-jeton"
courriel vs-sans
grep -qF '   Version servie : non vérifiable' "$work/vs-sans.mail" || ko "verifier_site : sans jeton, « non vérifiable » absent"
unset SHH_ALERTE_GITHUB_JETON

# A17. Redémarrage prévu : un seul URGENT (état du volume dedans), ni « volume » ni « serveur » en
# plus ; un seul « Rétabli » ; serveur lent à repartir juste après le déverrouillage : rien ; encore
# en panne 45 min après : URGENT.
sain
lance reboot
export SHH_ALERTE_BOOT_ID='echo boot-2' SHH_ALERTE_MONTE='echo non' SHH_ALERTE_SANTE='echo "{\"ok\":false}"'
SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance reboot
[ "$(sujets "$work/reboot.out2" | paste -sd, -)" = "URGENT redemarre" ] || ko "reboot : $(sujets "$work/reboot.out2" | paste -sd, -)"
grep -q 'Volume chiffré : fermé' "$work/reboot.out2" || ko "reboot : état du volume absent"
SHH_ALERTE_MAINTENANT=$((NOW + 1800)) relance reboot
[ "$(nb_alertes "$work/reboot.out2")" = 0 ] || ko "reboot : 15 min après : $(grep ALERTE "$work/reboot.out2")"
SHH_ALERTE_MAINTENANT=$((NOW + 4 * 3600)) relance reboot
[ "$(nb_alertes "$work/reboot.out2")" = 0 ] || ko "reboot : volume fermé, 4 h après : $(grep ALERTE "$work/reboot.out2")"
export SHH_ALERTE_MONTE='echo oui'
SHH_ALERTE_MAINTENANT=$((NOW + 5 * 3600)) relance reboot
[ "$(grep '^ALERTE' "$work/reboot.out2")" = "ALERTE Rétabli volume : Le volume chiffré est de nouveau déverrouillé." ] || ko "reboot : réouverture : $(grep ALERTE "$work/reboot.out2")"
SHH_ALERTE_MAINTENANT=$((NOW + 5 * 3600 + 900)) relance reboot
[ "$(nb_alertes "$work/reboot.out2")" = 0 ] || ko "reboot : serveur qui démarre signalé : $(grep ALERTE "$work/reboot.out2")"
SHH_ALERTE_MAINTENANT=$((NOW + 5 * 3600 + 2700)) relance reboot
grep -q '^ALERTE URGENT serveur' "$work/reboot.out2" || ko "reboot : serveur toujours en panne 45 min après, non signalé"
# B7 : site coupé volontairement : pas d'URGENT serveur. B6 : installation en cours (verrou de
# deploy.sh tenu) : pas d'URGENT serveur.
sain
export SHH_ALERTE_SANTE='echo "{\"ok\":false}"'
mkdir -p "$work/etat-coupe"
echo $((NOW - 600)) >"$work/etat-coupe/couper-volontaire"
lance coupe
grep -q 'URGENT serveur' "$work/coupe.out" && ko "coupe : URGENT serveur alors que le site est coupé exprès"
: >"$work/deploy.lock"
exec 7<"$work/deploy.lock"
flock 7
SHH_ALERTE_DEPLOY_VERROU="$work/deploy.lock" lance installation
flock -u 7
exec 7<&-
grep -q 'URGENT serveur' "$work/installation.out" && ko "installation : URGENT serveur pendant deploy.sh"
SHH_ALERTE_DEPLOY_VERROU="$work/deploy.lock" lance installation-finie
grep -q '^ALERTE URGENT serveur' "$work/installation-finie.out" || ko "installation : serveur en panne non signalé hors installation"
# Dans l'autre sens : alerte.sh tient ce verrou un instant ; deploy.sh et preprod.sh l'attendent.
for f in deploy.sh preprod.sh; do
	flock "$work/deploy.lock" sleep 1 &
	until ! flock -n "$work/deploy.lock" true; do sleep 0.05; done
	(
		# shellcheck disable=SC2317,SC2329 # appelée par eval
		die() { exit 1; }
		cd "$work"
		eval "$(sed -n 's/^\t*exec 9>\.deploy\.lock$/exec 9>deploy.lock/p; /^\t*flock .* 9 || die /p' "$here/$f")"
	) || ko "$f : « une autre installation est en cours » pendant un passage d'alerte.sh"
	wait
done

# I5 (exercice). État daté dans le futur (horloge avancée puis corrigée) : traité comme périmé.
sain
export SHH_ALERTE_SANTE='echo "{\"ok\":false}"'
mkdir -p "$work/etat-futur"
echo $((NOW + 5 * 86400)) >"$work/etat-futur/serveur"
lance futur
grep -q '^ALERTE URGENT serveur' "$work/futur.out" || ko "futur : état daté dans le futur qui fait taire l'URGENT"
echo $((NOW + 120)) >"$work/etat-futur/serveur"
relance futur
grep -q '^ALERTE URGENT serveur' "$work/futur.out2" && ko "futur : écart de 2 min (horloges) pris pour un retour en arrière"

# C1 (exercice). Journal d'audit : durée couverte dans le bilan ; tourné (plusieurs fichiers) et
# couvrant moins de 6 h → URGENT audit-muet, au plus une fois par jour ; jeune après un démarrage
# (un seul fichier) : rien.
sain
export SHH_ALERTE_AUDIT_JOURNAL="echo $((NOW - 3 * 3600)) 4"
courriel journal-court
grep -q "^ALERTE URGENT audit-muet : Le journal d'audit ne couvre que 3 h" "$work/journal-court.out" || ko "journal : couverture de 3 h non signalée"
SHH_ALERTE_MAINTENANT=$((NOW + 900)) relance journal-court
grep -q 'URGENT audit-muet' "$work/journal-court.out2" && ko "journal : URGENT répété 15 min après"
sain
export SHH_ALERTE_AUDIT_JOURNAL="echo $((NOW - 3 * 3600)) 1"
lance journal-jeune
grep -q 'audit-muet' "$work/journal-jeune.out" && ko "journal : journal jeune (après démarrage) signalé"

# M6 (exercice). Deux passages en même temps : le second sort sans rien faire.
sain
mkdir -p "$work/etat-double"
exec 7>"$work/etat-double/verrou"
flock 7
lance double
flock -u 7
exec 7>&-
[ "$(nb_alertes "$work/double.out")" = 0 ] || ko "double : second passage en même temps : $(grep ALERTE "$work/double.out" | head -3)"

# Rappel mensuel « essaie une restauration » retiré (décision du propriétaire, 8 décembre 2026) :
# ni au premier passage, ni 31 jours après.
sain
export SHH_ALERTE_MAINTENANT=$((NOW + 86400))
lance neuve
grep -q 'restauration' "$work/neuve.out" && ko "neuve : rappel de restauration"
SHH_ALERTE_MAINTENANT=$((NOW + 31 * 86400)) relance neuve
grep -q 'restauration' "$work/neuve.out2" && ko "neuve : rappel de restauration 30 jours après"
# Répétition d'un URGENT non traité : une fois par jour, plus toutes les heures (décision du
# propriétaire, 8 décembre 2026) : un volume fermé n'est pas rappelé 2 h après, il l'est 24 h après.
sain
export SHH_ALERTE_MAINTENANT=$NOW SHH_ALERTE_MONTE='echo non'
lance repete
grep -q '^ALERTE URGENT volume' "$work/repete.out" || ko "repete : URGENT volume absent"
SHH_ALERTE_MAINTENANT=$((NOW + 2 * 3600)) relance repete
grep -q '^ALERTE URGENT volume' "$work/repete.out2" && ko "repete : URGENT rappelé 2 h après (une fois par jour attendu)"
SHH_ALERTE_MAINTENANT=$((NOW + 86400)) relance repete
grep -q '^ALERTE URGENT volume' "$work/repete.out2" || ko "repete : URGENT non rappelé un jour après"
unset SHH_ALERTE_MONTE
# Un passage lent (OSV, contrôles externes) n'est pas tué avant 10 min.
grep -qxF 'TimeoutStartSec=10min' "$here/systemd/shhdrop-alerte.service" || ko "unité : TimeoutStartSec"

[ "$echec" = 0 ] && printf 'test-alerte : ok\n'
exit "$echec"
