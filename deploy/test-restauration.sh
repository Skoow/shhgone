#!/usr/bin/env bash
# Test de la sauvegarde et de la restauration de comptes.db et de stats.db, sur des données
# factices, en mémoire (/dev/shm), avec le vrai serveur Go.
#
# Ce qui est prouvé :
#   1. un compte de test est créé par le vrai parcours (ALTCHA, inscription/debut, passkey ES256
#      jouée par le test, inscription/fin), serveur lancé sous le compte 65532 comme en
#      production ;
#   2. sauvegarder.sh refuse de tourner sans clé publique, avec une autre version d'age, hors
#      d'un point de montage, ou si le clair temporaire serait hors du volume (autre système de
#      fichiers, lien symbolique) ; aucun refus ne laisse de fichier ;
#   3. sauvegarde serveur EN MARCHE : deux fichiers envoyés (comptes, totaux) ; celui des comptes commence par
#      « age-encryption.org/v1 » et ne contient ni « h » du compte, ni pseudo, ni en-tête
#      SQLite ; aucun clair laissé, ni écrit hors du volume ; des écritures sans arrêt ne l'empêchent pas de finir ;
#   4. effacement de la base, puis : mauvaise identité et fichier tronqué refusés sans rien
#      installer ; « verifier » ; « installer » (propriétaire 65532, 0600) ; réinstallation
#      refusée sans --remplacer, et refusée base ouverte même avec --remplacer ;
#   5. serveur relancé sur la base restaurée et la même clé : connexion par la passkey et
#      récupération par la clé du compte de test réussies, mêmes h, passkey, enveloppe et coffre
#      de profil ; avec une autre clé du serveur aussi (elle ne sert qu'à l'unicité des pseudos :
#      sa perte ne perd pas les comptes) ;
#   6. le pseudo n'est nulle part dans la base restaurée ni dans les sorties du serveur ;
#   7. une sauvegarde de schéma 23 ou moins (D42-221) est refusée ;
#   8. comptes supprimés depuis une sauvegarde (README §12.4, §12.5 ; D42-114) : le compte de
#      test, sauvegardé, est supprimé par le vrai serveur (POST /api/account/delete), qui le note
#      dans data/supprimes ; « sauvegarder.sh supprimes » l'envoie au stockage (objet
#      supprimes-<date>.txt.age chiffré par age, ni h ni pseudo en clair), l'ajoute à
#      comptes-supprimes/liste (root 0600) et vide la file ; un envoi raté garde la file ;
#      restaurer la copie d'avant la suppression l'efface de nouveau (passkeys et
#      enveloppes en cascade) avec la liste locale, avec les seuls objets
#      du stockage (volume perdu), et avec la seule file du serveur (pas encore envoyée) ; lignes de plus de 31 jours retirées ; liste mal formée,
#      lisible par tous, ou absente (sans --sans-liste, même après un passage du minuteur sur un
#      volume neuf) : refus sans rien installer ;
#   9. stats.db : copie cohérente pendant des écritures sans arrêt, que des nombres entiers ; restaurée
#      sans toucher aux comptes, elle est reprise par le tableau de bord ; une base qui contient autre
#      chose que des totaux ne part ni ne revient, sans priver les comptes de leur copie ;
#  10. sauvegarde envoyée depuis le tableau de bord (restaurer.sh recue ; docker et systemctl simulés) : refusée si l'app
#      est ouverte, si le fichier a été remplacé ou si la clé est fausse, serveur jamais arrêté ; installée, le serveur
#      repart et l'app reste fermée ; une installation refusée relance aussi le serveur.
#
# Ce qui n'est PAS prouvé ici : l'envoi https vers un vrai stockage objet (curl --aws-sigv4,
# droits en écriture seule, règle de cycle de vie : README §12), le minuteur systemd, le
# volume LUKS (ici : tmpfs).
#
# Usage (root : montage tmpfs, compte 65532) : deploy/test-restauration.sh
#   SHHDROP_BIN=…  binaire du serveur (défaut : construit depuis server/)
#   PORT_BASE=…    premier de deux ports locaux libres (défaut : 18470)
#   KEEP=1         garde le dossier de travail
# Outils : age et age-keygen, sqlite3, curl, jq, setpriv, python3, Go (chaîne de deploy/shhcheck/go.mod).
set -euo pipefail
export LC_ALL=C

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
repo=$(dirname "$here")
base=${PORT_BASE:-18470}
p_srv=$base
p_adm=$((base + 1))

fails=0
ok() { printf 'ok    %s\n' "$1"; }
ko() {
	printf 'ÉCHEC %s\n' "$1"
	fails=$((fails + 1))
}
check() { # check <description> <commande…>
	local d=$1
	shift
	if "$@" >/dev/null 2>&1; then ok "$d"; else ko "$d"; fi
}
refuse() { # refuse <description> <commande…> : la commande doit échouer
	local d=$1
	shift
	if "$@" >/dev/null 2>&1; then ko "$d"; else ok "$d"; fi
}
refuse_motif() { # refuse_motif <description> <motif> <commande…> : échec, et pour cette raison
	local d=$1 m=$2
	shift 2
	if "$@" >"$work/motif" 2>&1; then ko "$d"; elif grep -qF -- "$m" "$work/motif"; then ok "$d"; else ko "$d (autre raison : $(tail -n 1 "$work/motif"))"; fi
}
die() {
	printf 'erreur: %s\n' "$1" >&2
	exit 2
}

[ "$(id -u)" = 0 ] || die "à lancer en root (montage tmpfs de test, serveur sous le compte 65532)"
for c in age age-keygen sqlite3 curl jq setpriv python3 go mountpoint findmnt; do
	command -v "$c" >/dev/null || die "$c introuvable"
done
[ -d /dev/shm ] || die "/dev/shm absent"

work=$(mktemp -d /dev/shm/shh-restau.XXXXXX)
# État d'entretien (deploy/entretien.sh, D42-71) : jamais dans /var/lib pendant un essai.
export SHH_ENTRETIEN_DIR="$work/entretien"
chmod 0711 "$work"
racine=$work/racine  # « volume chiffré » de test : un tmpfs monté ici
depot=$work/depot    # « stockage objet » de test (file://), hors du volume
pid_srv=
arreter() {
	if [ -n "$pid_srv" ]; then
		kill "$pid_srv" 2>/dev/null || true
		wait "$pid_srv" 2>/dev/null || true
		pid_srv=
	fi
}
cleanup() {
	arreter
	for m in "$racine/sauvegarde" "$racine"; do
		if mountpoint -q "$m" 2>/dev/null; then umount "$m" || true; fi
	done
	if [ "${KEEP:-0}" = 1 ]; then echo "dossier gardé : $work"; else rm -rf -- "$work"; fi
}
trap cleanup EXIT

mkdir -p "$racine" "$depot" "$work/bin" "$work/autre"
# 1,1 Gio : le serveur exige SHH_STORAGE_MAX + 1 Gio libres (tmpfs : rien n'est réservé).
mount -t tmpfs -o size=1100m,mode=0755 tmpfs "$racine"
install -d -o 65532 -g 65532 -m 0700 "$racine/data" "$racine/sauvegarde"
install -d -o root -g 65532 -m 0750 "$racine/secrets"
head -c 32 /dev/urandom >"$racine/secrets/shh_comptes_cle"
chown 65532:65532 "$racine/secrets/shh_comptes_cle"
chmod 0400 "$racine/secrets/shh_comptes_cle"
head -c 32 /dev/urandom >"$work/autre-cle"
chown 65532:65532 "$work/autre-cle"
chmod 0400 "$work/autre-cle"

age-keygen -o "$work/identite.txt" 2>/dev/null
pub=$(age-keygen -y "$work/identite.txt")
age-keygen -o "$work/autre-identite.txt" 2>/dev/null
version=$(age --version)

shhdrop=${SHHDROP_BIN:-}
if [ -z "$shhdrop" ]; then
	shhdrop=$work/bin/shhdrop
	(cd "$repo/server" && CGO_ENABLED=0 go build -trimpath -o "$shhdrop" ./cmd/shhdrop)
fi
chmod 0755 "$work/bin" "$shhdrop"

# Tableau de bord : le serveur tient alors stats.db.
jeton='' # session du panneau, ouverte par un lien à chaque démarrage
# inscrits : comptes créés aujourd'hui et ce mois-ci, lus au tableau de bord.
inscrits() {
	curl -sS --fail --max-time 5 -H "Authorization: Bearer $jeton" "http://127.0.0.1:$p_adm/api/state" |
		jq -r '.historique | "\(.aujourdhui.inscriptions) \(.mois.inscriptions)"'
}

# entrer : comme le propriétaire, un lien échangé contre une session.
entrer() {
	local lien
	lien=$(env -i PATH="$PATH" SHH_DATA_DIR="$racine/data" \
		setpriv --reuid=65532 --regid=65532 --clear-groups -- "$shhdrop" admin panneau 7) || die "aucun lien"
	jeton=$(curl -sS --fail --max-time 5 -X POST -H "Authorization: Bearer ${lien##*#}" "http://127.0.0.1:$p_adm/api/session" | jq -r .session)
}

# demarrer <fichier de clé> : serveur Go, compte activé (origine http://localhost :
# rp.id des passkeys de test), sous le compte 65532 ; attend SHH_LISTENING.
demarrer() {
	: >"$work/srv.stdout"
	env -i PATH="$PATH" SHH_DATA_DIR="$racine/data" SHH_LISTEN="127.0.0.1:$p_srv" SHH_STORAGE_MAX=1048576 \
		SHH_ORIGIN="http://localhost:$p_srv" SHH_COMPTES=1 SHH_COMPTES_CLE_FILE="$1" \
		SHH_ADMIN_LISTEN="127.0.0.1:$p_adm" \
		setpriv --reuid=65532 --regid=65532 --clear-groups -- "$shhdrop" serve \
		>>"$work/srv.stdout" 2>>"$work/srv.stderr" &
	pid_srv=$!
	local _
	for _ in $(seq 1 100); do
		if grep -q '^SHH_ADMIN_LISTENING ' "$work/srv.stdout"; then
			entrer
			return 0
		fi
		kill -0 "$pid_srv" 2>/dev/null || break
		sleep 0.1
	done
	cat "$work/srv.stderr" >&2
	die "le serveur ne démarre pas"
}

# compte <étape> : go test du compte de test (deploy/shhcheck/compte_test.go).
compte() {
	(cd "$here/shhcheck" && SHH_COMPTE_URL="http://127.0.0.1:$p_srv" SHH_COMPTE_ETAPE="$1" \
		SHH_COMPTE_ETAT="$work/etat.json" SHH_COMPTE_ORIGINE="http://localhost:$p_srv" \
		go test -count=1 -run '^TestCompteRestauration$' -v . >"$work/compte-$1.txt" 2>&1) &&
		grep -q '^--- PASS: TestCompteRestauration' "$work/compte-$1.txt"
}

# env_sauvegarde <fichier> <racine> <destinataire> <version> : réglages de sauvegarder.sh.
env_sauvegarde() {
	printf 'SHH_DATA_ROOT=%s\nSHH_SAUVEGARDE_DESTINATAIRE=%s\nSHH_SAUVEGARDE_URL=file://%s/\nSHH_AGE_VERSION=%s\n' \
		"$2" "$3" "$depot" "$4" >"$1"
}
sauvegarder() { SHH_ENV_FILE=$1 SHH_SAUVEGARDE_OK="$work/sauvegarde-ok" "$here/sauvegarder.sh"; }
vides() { # vides <dossier…> : aucun fichier
	local d
	for d in "$@"; do [ -z "$(find "$d" -mindepth 1 -print -quit)" ] || return 1; done
}

# comptes_et_restes : fichiers de la base et restes de restauration du dossier de données
# (le reste n'est pas concerné).
comptes_et_restes() { find "$racine/data" -mindepth 1 -maxdepth 1 \( -name 'comptes*' -o -name '.restauration*' \) -printf '%f\n' | sort | tr '\n' ' '; }

# --- 1. Compte de test ------------------------------------------------------------------------
demarrer "$racine/secrets/shh_comptes_cle"
check "compte de test créé (ALTCHA, passkey, inscription/fin)" compte inscrire
[ -s "$work/etat.json" ] || {
	cat "$work/compte-inscrire.txt" >&2
	die "compte de test non créé"
}
h_hex=$(sed -nE 's/.*"h_hex":"([0-9a-f]{32})".*/\1/p' "$work/etat.json")
[ ${#h_hex} = 32 ] || die "h du compte de test illisible"
check "comptes.db sous le compte 65532, 0600" test "$(stat -c %u:%a "$racine/data/comptes.db")" = 65532:600

# contient <hex> <fichier…> : ces octets sont dans l'un des fichiers.
contient() {
	local x=$1
	shift
	cat -- "$@" | od -An -v -tx1 | tr -d ' \n' | grep -c "$x" >/dev/null
}
check "le h du compte est dans comptes.db ou son WAL (la recherche qui suit a un sens)" \
	contient "$h_hex" "$racine/data/comptes.db" "$racine/data/comptes.db-wal"

# --- 2. Refus de sauvegarder.sh -----------------------------------------------------------------
env_sauvegarde "$work/env.sans-cle" "$racine" "" "$version"
refuse "sauvegarde refusée sans clé publique" sauvegarder "$work/env.sans-cle"
env_sauvegarde "$work/env.mauvaise-cle" "$racine" "age1pasunecle" "$version"
refuse "sauvegarde refusée avec une clé publique mal formée" sauvegarder "$work/env.mauvaise-cle"
env_sauvegarde "$work/env.version" "$racine" "$pub" "0.0.1"
refuse "sauvegarde refusée avec une autre version d'age" sauvegarder "$work/env.version"
mkdir -p "$work/pas-monte/data" "$work/pas-monte/sauvegarde"
env_sauvegarde "$work/env.pas-monte" "$work/pas-monte" "$pub" "$version"
refuse "sauvegarde refusée hors d'un point de montage" sauvegarder "$work/env.pas-monte"
env_sauvegarde "$work/env" "$racine" "$pub" "$version"
mount -t tmpfs -o size=8m,mode=0700 tmpfs "$racine/sauvegarde"
refuse "sauvegarde refusée : clair temporaire sur un autre système de fichiers" sauvegarder "$work/env"
umount "$racine/sauvegarde"
mv "$racine/sauvegarde" "$racine/sauvegarde.vrai"
ln -s "$work/autre" "$racine/sauvegarde"
refuse "sauvegarde refusée : dossier temporaire en lien symbolique" sauvegarder "$work/env"
rm "$racine/sauvegarde"
mv "$racine/sauvegarde.vrai" "$racine/sauvegarde"
check "aucun refus n'a rien envoyé ni laissé" vides "$depot" "$racine/sauvegarde" "$work/autre"
# shellcheck disable=SC2016 # expression de jq ou du bash fils
check "tableau de bord : refus noté (échec, jamais réussie)" \
	jq -e '.sauvegarde | (.reussie | not) and .derniere_reussite == 0 and .tentative > 0' "$work/entretien/entretien.json"

comme=(setpriv --reuid=65532 --regid=65532 --clear-groups --) # le compte du serveur

# --- 3. Sauvegarde, serveur en marche -----------------------------------------------------------
# Clé de jetons de l'annuaire (octets c4) et demande de contact (octets c6) : jamais dans une
# copie (sqlite3 sans clés étrangères : la demande n'a pas besoin d'une entrée d'annuaire).
demande=$(printf 'c6%.0s' $(seq 1 16384))
signale=$(printf 'c8%.0s' $(seq 1 16384))
# Par l'entrée standard : un argument ne dépasse pas 128 Kio.
setpriv --reuid=65532 --regid=65532 --clear-groups -- sqlite3 -bail -cmd ".timeout 10000" "$racine/data/comptes.db" <<FIN
INSERT INTO annuaire_cles(jour, sorte, sk) VALUES(86400, 1, x'$(printf 'c4%.0s' $(seq 1 1190))');
INSERT INTO demandes(boite, n, blob, jour) VALUES(zeroblob(16), 1, x'$demande', 86400);
INSERT INTO attentes(h, geste, fin, par_cle) SELECT h, 4, 4102444800, 1 FROM comptes;
INSERT INTO blocages(n, id, rang, niveau, motif, debut_jour, fin, etat, conteste) SELECT 1, h, 1, 1, 1, 86400, 4102444800, 0, 1 FROM comptes LIMIT 1;
INSERT INTO contestations(n, texte) VALUES(1, x'$signale');
INSERT INTO signalements(lien, id, jour, motif, blocage, texte) SELECT zeroblob(32), h, 86400, 1, 1, x'$signale' FROM comptes LIMIT 1;
INSERT INTO moments(m, id, sorte, morceaux, jour, empreinte, sig, fin, dossier, texte) SELECT zeroblob(16), h, 1, 1, 1, zeroblob(32), zeroblob(64), 9999999, 1, x'$signale' FROM comptes LIMIT 1;
INSERT INTO signalements_moments(lien, m, motif, compte) VALUES(zeroblob(32), zeroblob(16), 5, 1);
INSERT INTO dossiers(h, numero, jour) SELECT h, zeroblob(5), 86400 FROM comptes LIMIT 1;
INSERT INTO messages_dossier(n, h, jour, scelle) SELECT 1, h, 86400, x'$signale' FROM comptes LIMIT 1;
INSERT INTO captures(p, jour, message) VALUES(zeroblob(16), 86400, 1);
INSERT INTO permis_rendus(boite, exercice, jetable) VALUES(zeroblob(16), 1, 1);
UPDATE comptes SET permis=1, permis_demandes=zeroblob(32);
FIN
# Espion : où SQLite met ses fichiers temporaires pendant la réécriture de la copie.
mkdir -m 0755 "$work/espion"
: >"$work/temporaires"
chmod 0666 "$work/temporaires"
# shellcheck disable=SC2016 # évalué par l'espion
printf '#!/bin/sh\ncase $* in *VACUUM*) echo "$SQLITE_TMPDIR" >>"%s" ;; esac\nexec "%s" "$@"\n' "$work/temporaires" "$(command -v sqlite3)" >"$work/espion/sqlite3"
chmod 0755 "$work/espion/sqlite3"
PATH="$work/espion:$PATH" check "sauvegarde faite serveur en marche" sauvegarder "$work/env"
check "aucun fichier temporaire de SQLite hors du volume chiffré" test "$(sort -u "$work/temporaires")" = "$racine/sauvegarde"
check "envoi bloqué : coupé au bout d'une minute" \
	grep -qF -- '--connect-timeout 15 --speed-limit 1 --speed-time 60' "$here/sauvegarder.sh"
# shellcheck disable=SC2016 # expression de jq ou du bash fils
check "tableau de bord : réussite notée, date de la réussite" \
	jq -e --argjson ok "$(cat "$work/sauvegarde-ok")" '.sauvegarde | .reussie and .derniere_reussite == $ok' "$work/entretien/entretien.json"
# shellcheck disable=SC2016 # expression de jq ou du bash fils
check "tableau de bord : fichier lisible par le serveur (0644), aucun nom de fichier ni chemin" \
	bash -c '[ "$(stat -c %a "$1")" = 644 ] && ! grep -q "comptes-\|/" "$1"' _ "$work/entretien/entretien.json"
check "deux fichiers envoyés : comptes et totaux" \
	test "$(find "$depot" -type f -printf '%f\n' | sed 's/-.*Z\././' | sort | tr '\n' ' ')" = "comptes.db.age stats.db.age "
copie=$(find "$depot" -type f -name 'comptes-*.db.age' | sed -n 1p)
[ -n "$copie" ] || die "aucune sauvegarde dans le dépôt de test"
# shellcheck disable=SC2016 # expression évaluée par le bash fils
check "nom daté, en UTC (comptes-AAAA-MM-JJTHHMMSSZ.db.age)" \
	bash -c '[[ ${1##*/} =~ ^comptes-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z\.db\.age$ ]]' _ "$copie"
check "le fichier commence par age-encryption.org/v1" test "$(head -c 22 "$copie")" = "age-encryption.org/v1"
refuse "le fichier ne contient pas le h du compte" contient "$h_hex" "$copie"
for r in "repererestauratlon" "SQLite format 3"; do
	refuse "le fichier ne contient pas « $r »" grep -qaF -- "$r" "$copie"
done
check "aucun clair laissé dans le dossier temporaire" vides "$racine/sauvegarde"
age -d -i "$work/identite.txt" -o "$work/cclair.db" "$copie"
check "comptes : la copie n'a aucune clé de jetons de l'annuaire" test "$(sqlite3 "$work/cclair.db" 'SELECT count(*) FROM annuaire_cles;')" = 0
refuse "comptes : aucun octet d'une clé de jetons dans la copie déchiffrée" grep -qaF -- "$(printf '\304%.0s' $(seq 1 64))" "$work/cclair.db"
check "comptes : la copie n'a aucune demande de contact" test "$(sqlite3 "$work/cclair.db" 'SELECT count(*) FROM demandes;')" = 0
check "comptes : la copie n'a aucun geste demandé" test "$(sqlite3 "$work/cclair.db" 'SELECT count(*) FROM attentes;')" = 0
check "comptes : la copie n'a ni signalement ni contestation, et garde les blocages" \
	test "$(sqlite3 "$work/cclair.db" 'SELECT (SELECT count(*) FROM signalements), (SELECT count(*) FROM contestations), (SELECT count(*) FROM blocages);')" = "0|0|1"
check "comptes : la copie n'a aucun permis d'identité" \
	test "$(sqlite3 "$work/cclair.db" 'SELECT (SELECT count(*) FROM permis_rendus) + (SELECT count(*) FROM comptes WHERE permis<>0 OR permis_demandes IS NOT NULL);')" = 0
check "comptes : la copie n'a aucun message « Nous contacter »" \
	test "$(sqlite3 "$work/cclair.db" 'SELECT (SELECT count(*) FROM dossiers) + (SELECT count(*) FROM messages_dossier) + (SELECT count(*) FROM captures);')" = 0
check "comptes : la copie n'a aucun Moment public" \
	test "$(sqlite3 "$work/cclair.db" 'SELECT (SELECT count(*) FROM moments) + (SELECT count(*) FROM signalements_moments);')" = 0
refuse "comptes : aucun octet d'un texte de signalement dans la copie déchiffrée" grep -qaF -- "$(printf '\310%.0s' $(seq 1 64))" "$work/cclair.db"
refuse "comptes : aucun octet d'une demande dans la copie déchiffrée" grep -qaF -- "$(printf '\306%.0s' $(seq 1 64))" "$work/cclair.db"
# Copie d'avant le retrait des demandes (elle en a une) et geste demandé, échu : la restauration les efface (section 4).
sqlite3 "$work/cclair.db" "INSERT INTO demandes(boite, n, blob, jour) VALUES(zeroblob(16), 1, x'$demande', 86400);
	INSERT INTO attentes(h, geste, fin, par_cle) SELECT h, 4, 60, 1 FROM comptes;"
age -r "$(age-keygen -y "$work/identite.txt")" -o "$work/ancienne.age" "$work/cclair.db"
rm -f -- "$work/cclair.db"
H_HEX=$(tr 'a-f' 'A-F' <<<"$h_hex")
sup=$racine/comptes-supprimes
check "comptes-supprimes : dossier root 0700, sans liste (aucun compte supprimé)" \
	test "$(stat -c %u:%a "$sup") $(find "$sup" -mindepth 1 | wc -l)" = "0:700 0"
check "dossier de données inchangé (base, -wal, -shm seulement)" \
	test "$(comptes_et_restes)" = "comptes.db comptes.db-shm comptes.db-wal "
check "base toujours sous le compte 65532 après la sauvegarde" \
	test "$(find "$racine/data" -maxdepth 1 -name 'comptes*' ! -user 65532 | wc -l)" = 0

# --- 4. Effacement, puis restauration -------------------------------------------------------------
arreter
rm -f -- "$racine/data/comptes.db" "$racine/data/comptes.db-wal" "$racine/data/comptes.db-shm"
refuse "mauvaise identité : refusée" "$here/restaurer.sh" installer --sans-liste "$copie" "$work/autre-identite.txt" "$racine/data"
head -c 1000 "$copie" >"$work/tronquee.age"
refuse "fichier tronqué : refusé" "$here/restaurer.sh" installer --sans-liste "$work/tronquee.age" "$work/identite.txt" "$racine/data"
sqlite3 "$work/v23.db" "CREATE TABLE comptes(h); CREATE TABLE sessions(h); CREATE TABLE bannis(h); PRAGMA user_version=23;"
age -r "$(age-keygen -y "$work/identite.txt")" -o "$work/v23.age" "$work/v23.db"
refuse_motif "7 : sauvegarde d'avant la remise à zéro : refusée" "remise à zéro" \
	"$here/restaurer.sh" installer --sans-liste "$work/v23.age" "$work/identite.txt" "$racine/data"
check "aucun refus n'a rien installé ni laissé" test -z "$(comptes_et_restes)"
check "verifier : intégrité, tables, sans rien installer" "$here/restaurer.sh" verifier "$copie" "$work/identite.txt"
check "verifier n'a rien laissé en mémoire" test -z "$(find /dev/shm -maxdepth 1 -name 'shh-verif.*' -print -quit)"
"$here/restaurer.sh" verifier "$copie" "$work/identite.txt" >"$work/verifier.txt" 2>&1 || true
check "verifier compte un compte" grep -q '^intégrité : ok ; schéma [0-9]* ; 1 comptes$' "$work/verifier.txt"
# Aucun compte supprimé encore : pas de liste ; refus sans --sans-liste (rien ne le prouve).
refuse "installer sans liste ni objet : refusé" "$here/restaurer.sh" installer "$copie" "$work/identite.txt" "$racine/data"
check "installer : base restaurée" "$here/restaurer.sh" installer --sans-liste "$copie" "$work/identite.txt" "$racine/data"
check "base restaurée : 65532, 0600, sans -wal, -shm ni reste" \
	test "$(stat -c %u:%a "$racine/data/comptes.db") $(comptes_et_restes)" = "65532:600 comptes.db "
check "base restaurée : integrity_check ok" test "$(sqlite3 "$racine/data/comptes.db" 'PRAGMA integrity_check;')" = ok
check "base restaurée : le h du compte y est" contient "$h_hex" "$racine/data/comptes.db"
check "base restaurée : aucune session (chacun se reconnecte)" \
	test "$(sqlite3 "$racine/data/comptes.db" 'SELECT count(*) FROM sessions;')" = 0
# shellcheck disable=SC2016 # expression évaluée par le bash fils
check "la sauvegarde, elle, avait la session de l'inscription" \
	bash -c '"$1" verifier "$2" "$3" >/dev/null && age -d -i "$3" "$2" >"$4" && test "$(sqlite3 "$4" "SELECT count(*) FROM sessions;")" = 1' \
	_ "$here/restaurer.sh" "$copie" "$work/identite.txt" "$work/clair-controle.db"
rm -f -- "$work/clair-controle.db"*
refuse "base restaurée : pas de « repererestauratlon »" grep -qaiF -- "repererestauratlon" "$racine/data/comptes.db"
refuse_motif "réinstallation refusée sans --remplacer" "existe : --remplacer" \
	"$here/restaurer.sh" installer --sans-liste "$copie" "$work/identite.txt" "$racine/data"
(
	exec 3<"$racine/data/comptes.db"
	sleep 30
) &
tient=$!
refuse "remplacement refusé : base ouverte par un processus" \
	"$here/restaurer.sh" installer --remplacer --sans-liste "$copie" "$work/identite.txt" "$racine/data"
kill "$tient" 2>/dev/null || true
wait "$tient" 2>/dev/null || true
check "remplacement accepté, ancienne base gardée à côté" \
	"$here/restaurer.sh" installer --remplacer --sans-liste "$copie" "$work/identite.txt" "$racine/data"
check "ancienne base : comptes.db.avant-restauration" test -f "$racine/data/comptes.db.avant-restauration"
refuse_motif "remplacement refusé tant qu'une ancienne base gardée est là" "avant-restauration existe déjà" \
	"$here/restaurer.sh" installer --remplacer --sans-liste "$copie" "$work/identite.txt" "$racine/data"
rm -f -- "$racine/data/comptes.db.avant-restauration"
# -wal orphelin d'une base perdue : mis de côté, jamais rejoué sur la base restaurée.
rm -f -- "$racine/data/comptes.db"
printf orphelin >"$racine/data/comptes.db-wal"
check "journal orphelin : installation faite" \
	"$here/restaurer.sh" installer --sans-liste "$copie" "$work/identite.txt" "$racine/data"
# shellcheck disable=SC2016
check "journal orphelin : mis de côté" bash -c '[ "$(cat "$1.avant-restauration")" = orphelin ] && [ ! -e "$1" ]' _ "$racine/data/comptes.db-wal"
rm -f -- "$racine/data/comptes.db-wal.avant-restauration"
# Identité protégée par une phrase : tapée une fois dans un terminal, rien de déchiffré laissé.
# terminal <phrase> <commande…> : commande dans un pseudo-terminal, la phrase tapée à chaque demande.
terminal() {
	python3 -I - "$@" <<'EOF'
import os, pty, sys, time
pid, fd = pty.fork()
if pid == 0:
    os.execvp(sys.argv[2], sys.argv[2:])
vu, fin = b"", time.time() + 60
while time.time() < fin:
    try:
        b = os.read(fd, 4096)
    except OSError:
        break
    vu += b
    if vu.rstrip().endswith(b":") and b"passphrase" in vu.rsplit(b"\n", 1)[-1]:
        vu = b""
        time.sleep(0.3)
        os.write(fd, sys.argv[1].encode() + b"\n")
else:
    os.kill(pid, 9)
sys.stdout.write(vu.decode(errors="replace"))
sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]) & 255)
EOF
}
terminal "phrase d'essai" age -p -o "$work/identite.age" "$work/identite.txt" >/dev/null || die "identité protégée d'essai impossible"
refuse "identité protégée, mauvaise phrase : refusée" terminal "autre phrase" \
	"$here/restaurer.sh" installer --remplacer --sans-liste "$copie" "$work/identite.age" "$racine/data"
check "identité protégée par une phrase : installation faite" terminal "phrase d'essai" \
	"$here/restaurer.sh" installer --remplacer --sans-liste "$copie" "$work/identite.age" "$racine/data"
check "identité protégée : aucune identité déchiffrée laissée en mémoire" \
	test -z "$(find /dev/shm -maxdepth 1 -name 'shh-identite.*' -print -quit)"
rm -f -- "$racine/data/comptes.db.avant-restauration"
check "copie avec une demande de contact : installée" \
	"$here/restaurer.sh" installer --remplacer --sans-liste "$work/ancienne.age" "$work/identite.txt" "$racine/data"
check "copie avec une demande : effacée, aucun lien orphelin" \
	test "$(sqlite3 "$racine/data/comptes.db" 'SELECT count(*) FROM demandes; PRAGMA foreign_key_check;')" = 0
check "copie avec une suppression demandée : effacée, le compte reste" \
	test "$(sqlite3 "$racine/data/comptes.db" 'SELECT (SELECT count(*) FROM attentes), (SELECT count(*) FROM comptes) > 0;')" = "0|1"
refuse "copie avec une demande : aucun octet de la demande dans la base" \
	grep -qaF -- "$(printf '\306%.0s' $(seq 1 64))" "$racine/data/comptes.db"
rm -f -- "$racine/data/comptes.db.avant-restauration" "$work/ancienne.age"

# --- 5. Connexion sur la base restaurée ------------------------------------------------------------
demarrer "$racine/secrets/shh_comptes_cle"
check "connexion et récupération du compte de test sur la base restaurée (mêmes h, passkey, enveloppe, profil)" compte connecter
arreter
demarrer "$work/autre-cle"
check "avec une autre clé du serveur : connexion et récupération réussies (la clé ne sert qu'aux pseudos)" compte connecter
arreter

# --- 8. Comptes supprimés depuis la sauvegarde ----------------------------------------------------
# Une sauvegarde garde le compte de test (« ancienne ») ; il est ensuite supprimé par le vrai serveur, la file est envoyée, puis « ancienne » est restaurée. Une
# identité ajoutée (sans lien avec un compte) est dans « ancienne » aussi.
id_hex=$(printf 'd5%.0s' $(seq 1 16))
identites() { sqlite3 "$racine/data/comptes.db" "SELECT count(*) FROM annuaire WHERE id=x'$id_hex';"; }
setpriv --reuid=65532 --regid=65532 --clear-groups -- sqlite3 -bail "$racine/data/comptes.db" \
	"INSERT INTO annuaire(id, p_exact, jetable, fin_jour, ik, cle_demandes, cert_cle, boite, jour_cle)
		VALUES(x'$id_hex', zeroblob(32), 0, 86400 * 40000, zeroblob(32), zeroblob(1216), zeroblob(64), zeroblob(16), 0);"
rm -f -- "${depot:?}"/*
check "8 : sauvegarde avec le compte" sauvegarder "$work/env"
ancienne=$work/$(find "$depot" -type f -name 'comptes-*.db.age' -printf '%f\n' | sed -n 1p)
cp -- "$depot/${ancienne##*/}" "$ancienne"
rm -f -- "${depot:?}"/*
envoyer_file() { SHH_ENV_FILE=$1 "$here/sauvegarder.sh" supprimes; }
check "8 : file vide : rien à envoyer" envoyer_file "$work/env"
check "8 : file vide : rien d'envoyé" test -z "$(ls -A "$depot")"
demarrer "$racine/secrets/shh_comptes_cle"
check "8 : compte supprimé par le serveur (connexion, POST /api/account/delete)" compte supprimer
arreter
q=$racine/data/supprimes/$h_hex
check "8 : file du serveur : fichier vide nommé par le h, 65532 0600, dossier 0700" \
	test "$(stat -c '%u:%a %s' "$q") $(stat -c %u:%a "$racine/data/supprimes")" = "65532:600 0 65532:700"
check "8 : le compte n'est plus dans comptes.db" \
	test "$(sqlite3 "$racine/data/comptes.db" "SELECT count(*) FROM comptes WHERE h=x'$h_hex';")" = 0
env_sauvegarde "$work/env.panne" "$racine" "$pub" "$version"
sed -i "s#^SHH_SAUVEGARDE_URL=.*#SHH_SAUVEGARDE_URL=file://$work/absent/#" "$work/env.panne"
refuse "8 : envoi impossible : échec dit" envoyer_file "$work/env.panne"
check "8 : envoi impossible : la file reste, rien dans la liste" test -f "$q" -a ! -s "$sup/liste"
check "8 : envoi de la file" envoyer_file "$work/env"
objet=$(find "$depot" -type f -name 'supprimes-*' | sed -n 1p)
check "8 : un objet supprimes-<date>.txt.age" grep -qE '/supprimes-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z\.txt\.age$' <<<"$objet"
check "8 : l'objet est chiffré par age" grep -qxF age-encryption.org/v1 <(head -n 1 "$objet")
# Le h est l'identifiant WebAuthn du compte (connu des appareils et des gestionnaires de passkeys) :
# jamais en clair au stockage, ni en texte ni en octets.
refuse "8 : l'objet ne contient pas le h (texte)" grep -qaiF -- "$h_hex" "$objet"
refuse "8 : l'objet ne contient pas le h (octets)" contient "$h_hex" "$objet"
refuse "8 : l'objet ne contient pas le pseudo" grep -qaiF -- "repererestauratlon" "$objet"
age -d -i "$work/identite.txt" -o "$work/objet.txt" "$objet"
# shellcheck disable=SC2016 # expression évaluée par le bash fils
check "8 : objet déchiffré : une ligne « date H »" \
	bash -c 'grep -xE "[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z $2" "$1" && [ "$(wc -l <"$1")" = 1 ]' _ "$work/objet.txt" "$H_HEX"
check "8 : liste locale : la même ligne, root 0600 ; file vidée" \
	test "$(stat -c %u:%a "$sup/liste") $(cat "$sup/liste") $(find "$racine/data/supprimes" -mindepth 1 | wc -l)" = "0:600 $(cat "$work/objet.txt") 0"
printf '2000-01-01T000000Z %s\n' "$(printf 'AB%.0s' $(seq 1 16))" >>"$sup/liste"
# Disque plein pendant l'ajout à la liste (cat coupé au milieu d'une ligne) : liste intacte, file
# gardée ; à la place revenue, tout y est.
cp -p -- "$sup/liste" "$work/liste.avant"
faux=$work/faux
mkdir "$faux"
printf '#!/bin/sh\ncase "$*" in *envoi*) /bin/cat "$@" | head -c -20; exit 1 ;; esac\nexec /bin/cat "$@"\n' >"$faux/cat"
chmod +x "$faux/cat"
q2=$racine/data/supprimes/$(printf 'cd%.0s' $(seq 1 16))
install -o 65532 -g 65532 -m 0600 /dev/null "$q2"
sleep 1 # objet nommé à la seconde : ne pas remplacer celui du compte
PATH=$faux:$PATH refuse "8 : disque plein pendant l'ajout à la liste : échec dit" envoyer_file "$work/env"
check "8 : disque plein : liste intacte, file gardée" cmp "$sup/liste" "$work/liste.avant"
check "8 : disque plein : file gardée" test -f "$q2"
check "8 : place revenue : envoi" envoyer_file "$work/env"
check "8 : place revenue : liste bien formée, une ligne de plus, file vidée" \
	test "$(grep -cE '^[0-9TZ-]{18} [0-9A-F]{32}$' "$sup/liste") $(wc -l <"$sup/liste") $(stat -c %u:%a "$sup/liste") $(find "$racine/data/supprimes" -mindepth 1 | wc -l)" = "3 3 0:600 0"
rm -f -- "$depot"/comptes-*
check "8 : sauvegarde quotidienne" sauvegarder "$work/env"
check "8 : liste : ligne de plus de 31 jours retirée, celle du compte gardée" \
	test "$(grep -c '^2000-' "$sup/liste" || true) $(grep -c " $H_HEX\$" "$sup/liste")" = "0 1"
cp -p -- "$sup/liste" "$work/liste.bonne"
echo "pas une ligne" >>"$sup/liste"
refuse "8 : liste mal formée : restauration refusée" \
	"$here/restaurer.sh" installer --remplacer "$ancienne" "$work/identite.txt" "$racine/data"
check "8 : refus : rien installé (base sans le compte, aucun reste)" \
	test "$(sqlite3 "$racine/data/comptes.db" 'SELECT count(*) FROM comptes;') $(comptes_et_restes)" = "0 comptes.db "
cp -p -- "$work/liste.bonne" "$sup/liste"
chmod 0644 "$sup/liste"
refuse "8 : liste lisible par tous : refusée" \
	"$here/restaurer.sh" installer --remplacer "$ancienne" "$work/identite.txt" "$racine/data"
chmod 0600 "$sup/liste"
# restaurer_ancienne <sortie> [option] [objets…] : copie d'avant la suppression, installée par-dessus.
restaurer_ancienne() {
	local o=$1
	shift
	local opt=()
	if [ "${1:-}" = --sans-liste ]; then opt=(--sans-liste) && shift; fi
	"$here/restaurer.sh" installer --remplacer "${opt[@]}" "$ancienne" "$work/identite.txt" "$racine/data" "$@" >"$work/$o" 2>&1 || true
	rm -f -- "$racine/data/comptes.db.avant-restauration"
}
verifier_rejeu() { # <sortie> <comment>
	check "8 ($2) : copie d'avant la suppression restaurée, compte effacé de nouveau" \
		grep -q '^comptes supprimés depuis la sauvegarde, effacés de nouveau : 1$' "$work/$1"
	check "8 ($2) : base restaurée : ni compte, ni passkey, ni enveloppe, ni session" \
		test "$(sqlite3 "$racine/data/comptes.db" 'SELECT (SELECT count(*) FROM comptes)+(SELECT count(*) FROM passkeys)+(SELECT count(*) FROM enveloppes)+(SELECT count(*) FROM sessions);')" = 0
	check "8 ($2) : base restaurée : integrity_check ok, aucun lien orphelin, 65532 0600, sans reste" \
		test "$(sqlite3 "$racine/data/comptes.db" 'PRAGMA integrity_check; PRAGMA foreign_key_check;') $(stat -c %u:%a "$racine/data/comptes.db") $(comptes_et_restes)" = "ok 65532:600 comptes.db "
	refuse "8 ($2) : base restaurée : plus le h du compte" contient "$h_hex" "$racine/data/comptes.db"
}
restaurer_ancienne rejeu.txt
verifier_rejeu rejeu.txt "liste locale"
check "8 : identité ajoutée hors de la liste : gardée" test "$(identites)" = 1
# Volume perdu : seuls les objets du stockage, déchiffrés par la même identité (README §12.5).
mv "$sup" "$work/sup.de-cote"
restaurer_ancienne rejeu-stockage.txt "$depot"/supprimes-*.txt.age
verifier_rejeu rejeu-stockage.txt "objets du stockage"
# Volume neuf, minuteur encore posé : son passage ne crée aucune liste, la restauration refuse
# toujours (rien d'installé).
check "8 : volume neuf : passage du minuteur" envoyer_file "$work/env"
check "8 : volume neuf : aucune liste créée" test ! -e "$sup/liste"
refuse "8 : volume neuf : restauration refusée" \
	"$here/restaurer.sh" installer --remplacer "$ancienne" "$work/identite.txt" "$racine/data"
check "8 : volume neuf : rien installé (base sans le compte, aucun reste)" \
	test "$(sqlite3 "$racine/data/comptes.db" 'SELECT count(*) FROM comptes;') $(comptes_et_restes)" = "0 comptes.db "
# Première suppression encore dans la file (jamais envoyée, donc sans liste) : refus sans
# --sans-liste ; avec, le compte de la file est effacé et la file reste.
install -o 65532 -g 65532 -m 0600 /dev/null "$q"
install -o 65532 -g 65532 -m 0600 /dev/null "$racine/data/supprimes/$id_hex"
refuse "8 (file du serveur) : sans liste : restauration refusée" \
	"$here/restaurer.sh" installer --remplacer "$ancienne" "$work/identite.txt" "$racine/data"
restaurer_ancienne rejeu-file.txt --sans-liste
verifier_rejeu rejeu-file.txt "file du serveur"
check "8 (file du serveur) : identité ajoutée effacée de nouveau" test "$(identites)" = 0
check "8 (file du serveur) : la file est gardée (encore à envoyer)" test -f "$q"
rm -f -- "$q" "$racine/data/supprimes/$id_hex"
# Ni liste ni objet ni file : --sans-liste : le compte revient, et c'est dit.
rm -rf -- "$sup"
restaurer_ancienne sans-liste.txt --sans-liste
check "8 : --sans-liste : restaurée telle quelle (le compte revient), et c'est dit" \
	test "$(grep -c '^comptes supprimés depuis la sauvegarde : sans liste' "$work/sans-liste.txt") $(sqlite3 "$racine/data/comptes.db" 'SELECT count(*) FROM comptes;')" = "1 1"

# Écritures sans arrêt dans une base de 60 Mo : SQLite recommence une copie que la base change en route.
"${comme[@]}" sqlite3 -bail "$racine/data/comptes.db" ".timeout 10000" "CREATE TABLE lest(n INTEGER PRIMARY KEY, b BLOB);
	WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < 20000) INSERT INTO lest SELECT i, zeroblob(3000) FROM c;"
"${comme[@]}" python3 -I - "$racine/data/comptes.db" <<'EOF' &
import sqlite3, sys
c = sqlite3.connect(sys.argv[1], timeout=10, isolation_level=None)
while True:
    c.execute("UPDATE lest SET b=randomblob(3000) WHERE n=abs(random())%20000")
EOF
ecrit=$!
check "3 : sauvegarde de comptes.db finie malgré des écritures sans arrêt" \
	env SHH_ENV_FILE="$work/env" SHH_SAUVEGARDE_OK="$work/sauvegarde-ok" timeout 60 "$here/sauvegarder.sh"
kill "$ecrit" 2>/dev/null || true
wait "$ecrit" 2>/dev/null || true
"${comme[@]}" sqlite3 -bail "$racine/data/comptes.db" ".timeout 10000" "DROP TABLE lest; VACUUM;"

# --- 9. Totaux du tableau de bord (stats.db) --------------------------------------------------------
stats=$racine/data/stats.db
sql_stats() { setpriv --reuid=65532 --regid=65532 --clear-groups -- sqlite3 -bail "$stats" ".timeout 10000" "$@"; }
sql_stats "UPDATE jours SET inscriptions=41; UPDATE mois SET inscriptions=42;"
# Copie pendant des écritures sans arrêt : les deux tables sont du même instant.
setpriv --reuid=65532 --regid=65532 --clear-groups -- python3 -I - "$stats" <<'EOF' &
import sqlite3, sys
c = sqlite3.connect(sys.argv[1], timeout=10, isolation_level=None)
while True:
    c.executescript("BEGIN IMMEDIATE; UPDATE jours SET inscriptions=inscriptions+1; UPDATE mois SET inscriptions=inscriptions+1; COMMIT;")
EOF
ecrit=$!
rm -f -- "${depot:?}"/*
check "9 : sauvegarde pendant des écritures" sauvegarder "$work/env"
kill "$ecrit" 2>/dev/null || true
wait "$ecrit" 2>/dev/null || true
totaux=$(find "$depot" -type f -name 'stats-*.db.age' | sed -n 1p)
[ -n "$totaux" ] || die "aucune sauvegarde de stats.db"
age -d -i "$work/identite.txt" -o "$work/stats.db" "$totaux"
cp -- "$totaux" "$work/totaux.age"
garde=$(sqlite3 "$work/stats.db" "SELECT max(inscriptions) FROM jours;")
check "9 : copie cohérente (jour et mois du même instant), en cours d'écriture" \
	test "$(sqlite3 "$work/stats.db" "PRAGMA integrity_check; SELECT (SELECT max(inscriptions) FROM mois) - $garde, $garde > 41;" | tr '\n' ' ')" = "ok 1|1 "
check "9 : que des nombres entiers dans la copie" test -z "$(sqlite3 "$work/stats.db" .dump | grep '^INSERT' | grep -vE '^INSERT INTO (jours|mois) VALUES\([0-9,]+\);$')"
refuse "9 : la copie ne contient pas le h du compte" contient "$h_hex" "$work/stats.db"
check "9 : aucun clair laissé" vides "$racine/sauvegarde"
check "9 : verifier : jours et mois" grep -qE '^intégrité : ok ; schéma [0-9]+ ; [0-9]+ jours, [0-9]+ mois$' \
	<("$here/restaurer.sh" verifier "$totaux" "$work/identite.txt" 2>&1)
refuse_motif "9 : remplacement refusé sans --remplacer" "existe : --remplacer" \
	"$here/restaurer.sh" installer "$totaux" "$work/identite.txt" "$racine/data"
avant=$(sha256sum "$racine/data/comptes.db")
rm -f -- "$stats" "$stats-wal" "$stats-shm"
check "9 : installer : totaux restaurés, sans liste des comptes supprimés" \
	"$here/restaurer.sh" installer "$totaux" "$work/identite.txt" "$racine/data"
check "9 : stats.db : 65532, 0600 ; comptes.db intacte" \
	test "$(stat -c %u:%a "$stats") $(sha256sum "$racine/data/comptes.db")" = "65532:600 $avant"
demarrer "$racine/secrets/shh_comptes_cle"
check "9 : tableau de bord : les totaux restaurés sont repris" test "$(inscrits)" = "$garde $((garde + 1))"
arreter
# Une base qui a autre chose que des totaux ne part pas et ne revient pas ; les comptes partent quand même.
cp -- "$work/stats.db" "$work/texte.db"
sqlite3 "$work/texte.db" "ALTER TABLE jours ADD COLUMN nom TEXT;"
age -r "$pub" -o "$work/texte.age" "$work/texte.db"
refuse_motif "9 : totaux avec du texte : restauration refusée" "ni les totaux" \
	"$here/restaurer.sh" installer --remplacer "$work/texte.age" "$work/identite.txt" "$racine/data"
sql_stats "ALTER TABLE jours ADD COLUMN nom TEXT;"
rm -f -- "${depot:?}"/*
refuse_motif "9 : totaux avec du texte : échec dit" "stats.db sans les tables attendues" sauvegarder "$work/env"
check "9 : seuls les comptes sont partis" test "$(find "$depot" -type f -printf '%f\n' | sed 's/-.*//')" = comptes

# --- 10. Sauvegarde envoyée depuis le tableau de bord (restaurer.sh recue) ---------------------------
# docker et systemctl simulés : chaque appel noté. La clé arrive par l'entrée, comme tapée.
rm -f -- "$stats" "$stats-wal" "$stats-shm" "$racine/data"/*.avant-restauration
faux2=$work/faux2
mkdir "$faux2"
for c in docker systemctl; do
	printf '#!/bin/sh\necho "%s $*" >>"%s"\n' "$c" "$work/appels" >"$faux2/$c"
	chmod +x "$faux2/$c"
done
recue=$racine/data/recue.age
deposer() { install -o 65532 -g 65532 -m 0600 "$1" "$recue"; : >"$work/appels"; }
installer_recue() { # <empreinte> <clé>
	printf '%s\n' "$2" | PATH=$faux2:$PATH SHH_ENV_FILE=$work/env "$here/restaurer.sh" recue "$1"
}
appels() { cat "$work/appels" 2>/dev/null; }
cle_age=$(grep '^AGE-SECRET-KEY-' "$work/identite.txt")
emp=$(sha256sum <"$work/totaux.age" | cut -c1-64)
rm -f -- "$recue" "$racine/data/ferme"
refuse_motif "10 : aucune sauvegarde reçue" "aucune sauvegarde reçue" installer_recue "$emp" "$cle_age"
deposer "$work/totaux.age"
refuse_motif "10 : app ouverte : refus" "les fermer d'abord" installer_recue "$emp" "$cle_age"
: >"$racine/data/ferme"
refuse_motif "10 : fichier remplacé depuis : refus" "empreinte différente" installer_recue "${emp//[0-9]/0}" "$cle_age"
refuse_motif "10 : pas une clé : refus" "pas une clé de sauvegarde" installer_recue "$emp" "secret"
refuse_motif "10 : autre clé : refus" "déchiffrement impossible" installer_recue "$emp" "$(age-keygen 2>/dev/null | grep '^AGE-SECRET-KEY-')"
check "10 : refus : serveur jamais arrêté, rien installé" test -z "$(appels)" -a ! -e "$stats"
check "10 : refus : ni clair ni copie laissés" test -z "$(find "$racine" -maxdepth 1 -name '.recue.*'; find /dev/shm -maxdepth 1 -name 'shh-identite.*')"
check "10 : restauration" installer_recue "$emp" "$cle_age"
check "10 : installée, 65532 0600, reçue effacée, app toujours fermée" \
	test "$(stat -c %u:%a "$stats")" = 65532:600 -a ! -e "$recue" -a -e "$racine/data/ferme"
check "10 : serveur arrêté puis relancé" test "$(appels | tr '\n' ';')" = \
	"systemctl stop shhdrop-supprimes.timer;docker stop shhdrop-shhdrop-1;docker start shhdrop-shhdrop-1;systemctl start shhdrop-supprimes.timer;"
# Comptes sans la liste des comptes supprimés : refusés une fois le serveur arrêté, qui repart.
deposer "$ancienne"
avant=$(sha256sum "$racine/data/comptes.db")
refuse_motif "10 : comptes sans liste des supprimés : refus" "aucune liste des comptes supprimés" \
	installer_recue "$(sha256sum <"$ancienne" | cut -c1-64)" "$cle_age"
check "10 : base intacte, serveur relancé, sauvegarde gardée" \
	test "$(sha256sum "$racine/data/comptes.db") $(appels | grep -c start)" = "$avant 2" -a -e "$recue"
rm -f -- "$recue" "$racine/data/ferme"

# --- 6. Pseudo absent des sorties ----------------------------------------------------------------
for f in "$work/srv.stdout" "$work/srv.stderr"; do
	refuse "${f##*/} : pas de pseudo" grep -qaiF -- "repererestauratlon" "$f"
done

if [ "$fails" -ne 0 ]; then
	for f in "$work"/compte-*.txt; do
		printf -- '--- %s\n' "${f##*/}"
		tail -n 20 "$f"
	done
	echo "$fails échec(s)"
	exit 1
fi
echo "tous les contrôles passent"
