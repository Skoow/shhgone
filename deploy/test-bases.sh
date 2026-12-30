#!/usr/bin/env bash
# Banc d'essai de deploy/bases.sh et du retour arrière de mettre_en_service (commun.sh) malgré
# une migration de schéma (D42-32 ; make lint-deploy). Sans réseau ni Docker : de vraies bases
# SQLite (sqlite3 exigé) dans un dossier temporaire ; mettre_en_service est extrait de commun.sh
# et lancé avec des imitations de dc et de check (rien d'autre n'est imité). En root, les bases
# appartiennent au compte 65532 comme sur le serveur (sqlite3 lancé sous ce compte, setpriv).
#
# Ce qui est prouvé :
#   1. copie : chaque base présente copiée (API de sauvegarde), intégrité vérifiée, 0600, dossier
#      0700 du propriétaire des données, versions des schémas notées, ancienne copie effacée ;
#      refus d'un dossier de copie mal réglé ou sur un autre système de fichiers ; base abîmée :
#      échec, rien de gardé ;
#   2. remise : la base dont le schéma a changé revient à la copie (ce qui a été écrit depuis est
#      perdu, -wal et -shm effacés), celle au même schéma est gardée telle quelle ; messagerie.db n'est
#      jamais copiée : elle repasse à l'ancien schéma avec ses lignes du moment ;
#   3. mettre_en_service, contrôle réussi : ancien serveur arrêté AVANT la copie, nouvelle image
#      démarrée après, copie effacée, état noté ;
#   4. contrôle raté après une migration : nouveau serveur arrêté, bases remises AVANT de relancer
#      l'ancienne image, copie effacée, état inchangé ;
#   5. copie impossible : mise à jour annulée, ancienne image relancée, nouvelle jamais démarrée ;
#   6. installation tuée avant chaque commande qui écrit (mv, ln, rm, sync, shred au milieu, et
#      pendant le contrôle) : relancée, réinstallée ou revenue en arrière, elle retrouve les comptes ;
#   7. état deploy/.release* : disque plein, rien n'est changé et l'échec est dit ;
#   8. site coupé exprès (couper-volontaire) : drapeau levé par une installation publique réussie
#      seulement, ce qui reste arrêté est dit ;
#   9. ports du relais (ports_turn) : une règle ufw refusée est dite et n'arrête rien ;
#  10. départ de la 1.0.7 : bases neuves, anciennes effacées après un contrôle réussi seulement, remises
#      telles quelles sinon ; coupé à chaque étape, il se finit ou se défait à la relance ; jamais une
#      seconde fois, ni devant une autre base.
set -euo pipefail
export LC_ALL=C.UTF-8
here=$(cd "$(dirname "$0")" && pwd)
command -v sqlite3 >/dev/null || {
	echo "test-bases : sqlite3 introuvable" >&2
	exit 1
}
# shellcheck source=deploy/bases.sh
. "$here/bases.sh"
# Une seconde base, dont le schéma monte pendant que celui de comptes.db reste.
BASES_NOMS=(temoin comptes)

work=$(mktemp -d)
[ -n "$work" ] && [ -d "$work" ] || exit 1
export SHH_ALERTE_ETAT="$work/alerte" # jamais /var/lib
# État d'entretien (deploy/entretien.sh, D42-71) : jamais dans /var/lib pendant un essai.
export SHH_ENTRETIEN_DIR="$work/entretien"
# Coupures (point 6) : en mémoire si possible, chaque étape efface et synchronise.
vite=$(mktemp -d /dev/shm/test-bases.XXXXXX 2>/dev/null) || vite=$work
[ -n "$vite" ] && [ -d "$vite" ] || exit 1
trap 'rm -rf -- "$work" "$vite"' EXIT
chmod 0755 "$vite"
chmod 0755 "$work"
echec=0
ko() {
	printf 'ÉCHEC : %s\n' "$*" >&2
	echec=1
}
ok() { printf 'ok    %s\n' "$*"; }
proprio=$(id -u):$(id -g)
[ "$(id -u)" != 0 ] || proprio=65532:65532

# donnees <dossier> : temoin.db (schéma 6, une ligne) et comptes.db (schéma 6, un compte).
donnees() {
	local d=$1
	mkdir -p "$d"
	sqlite3 "$d/temoin.db" "PRAGMA journal_mode=WAL; CREATE TABLE temoin(id TEXT PRIMARY KEY); INSERT INTO temoin VALUES('avant'); PRAGMA user_version=6;" >/dev/null
	sqlite3 "$d/comptes.db" "PRAGMA journal_mode=WAL; CREATE TABLE comptes(h BLOB PRIMARY KEY); INSERT INTO comptes VALUES(x'01'); PRAGMA user_version=6;" >/dev/null
	chmod 0700 "$d"
	chmod 0600 "$d"/*.db
	chown -R "$proprio" "$d"
}
compte() { sqlite3 -bail "$1" "SELECT count(*) FROM $2;"; }
version() { sqlite3 -bail "$1" "PRAGMA user_version;"; }
# migrer <dossier> : ce que ferait une image plus récente : schéma de temoin.db monté, lignes
# écrites dans les deux bases ; un -wal et un -shm restent (serveur arrêté brutalement).
migrer() {
	sqlite3 "$1/temoin.db" "INSERT INTO temoin VALUES('pendant'); PRAGMA user_version=7;"
	sqlite3 "$1/comptes.db" "INSERT INTO comptes VALUES(x'02');"
	: >"$1/temoin.db-shm"
	chown "$proprio" "$1"/temoin.db*
}

# --- 1. Copie ---------------------------------------------------------------------------------
d=$work/v1/data r=$work/v1/retour
donnees "$d"
sortie=$(copie_bases "$d" "$r") || ko "copie refusée"
[ "$(stat -c '%u:%g %a' "$r")" = "$proprio 700" ] || ko "dossier de copie : $(stat -c '%u:%g %a' "$r")"
for b in temoin comptes; do
	[ "$(stat -c %a "$r/$b.db")" = 600 ] || ko "$b.db : droits $(stat -c %a "$r/$b.db")"
	[ "$(sqlite3 -bail "$r/$b.db" 'PRAGMA integrity_check;')" = ok ] || ko "$b.db : copie abîmée"
done
[ "$(cat "$r/versions")" = "temoin 6
comptes 6" ] || ko "versions notées : $(cat "$r/versions")"
grep -q 'temoin.db (schéma 6)' <<<"$sortie" || ko "sortie de la copie : $sortie"
ok "copie cohérente, 0600, versions notées"
# Copie suivante : l'ancienne est effacée d'abord (une base disparue n'y reste pas).
mv "$d/comptes.db" "$work/comptes.db.de-cote"
copie_bases "$d" "$r" >/dev/null || ko "seconde copie refusée"
[ ! -e "$r/comptes.db" ] && [ "$(cat "$r/versions")" = "temoin 6" ] || ko "ancienne copie restée"
mv "$work/comptes.db.de-cote" "$d/comptes.db"
copie_bases "$d" "$r" >/dev/null
ok "ancienne copie effacée avant la nouvelle"
# Dossier de copie mal réglé, ou sur un autre système de fichiers : refus.
chmod 0755 "$r"
if copie_bases "$d" "$r" >/dev/null 2>&1; then ko "dossier de copie en 0755 accepté"; else ok "dossier de copie mal réglé : refus"; fi
chmod 0700 "$r"
if [ -d /dev/shm ] && [ "$(stat -c %d /dev/shm)" != "$(stat -c %d "$d")" ]; then
	ailleurs=$(mktemp -d /dev/shm/test-bases.XXXXXX)
	chown "$proprio" "$ailleurs"
	if copie_bases "$d" "$ailleurs" >/dev/null 2>&1; then ko "copie hors du volume des données acceptée"; else ok "copie hors du volume des données : refus"; fi
	rm -rf -- "$ailleurs"
fi
# Base abîmée : échec, rien de gardé.
d2=$work/v2/data r2=$work/v2/retour
donnees "$d2"
printf 'pas une base SQLite, mais assez long pour en avoir lair...........................' >"$d2/comptes.db"
chown "$proprio" "$d2/comptes.db"
if copie_bases "$d2" "$r2" >/dev/null 2>&1; then ko "base abîmée copiée"; fi
[ -z "$(ls -A "$r2")" ] || ko "copie partielle gardée : $(ls -A "$r2")"
ok "base abîmée : échec, rien de gardé"

# Installation interrompue après la montée d'un schéma : la copie d'avant est gardée si elle vient
# de l'image toujours en service ; d'une autre image, ou au même schéma : refaite.
d3=$work/v3/data r3=$work/v3/retour
donnees "$d3"
copie_bases "$d3" "$r3" sha256:ancienne >/dev/null || ko "copie (image) refusée"
sqlite3 "$d3/comptes.db" "INSERT INTO comptes VALUES(x'03');"
copie_bases "$d3" "$r3" sha256:ancienne >/dev/null || ko "copie au même schéma refusée"
[ "$(compte "$r3/comptes.db" comptes)" = 2 ] || ko "copie au même schéma pas refaite"
migrer "$d3"
copie_bases "$d3" "$r3" sha256:ancienne >/dev/null || ko "copie gardée : refus"
[ "$(version "$r3/temoin.db")" = 6 ] || ko "installation interrompue : bonne copie écrasée par la base déjà montée"
copie_bases "$d3" "$r3" sha256:autre >/dev/null || ko "copie d'une autre image refusée"
[ "$(version "$r3/temoin.db")" = 7 ] || ko "copie d'une autre image gardée"
ok "installation interrompue : la copie d'avant la montée de schéma est gardée"

# --- 2. Remise --------------------------------------------------------------------------------
migrer "$d"
sortie=$(restaurer_bases "$d" "$r") || ko "remise refusée"
[ "$(version "$d/temoin.db")" = 6 ] && [ "$(compte "$d/temoin.db" temoin)" = 1 ] || ko "temoin.db non remise"
[ ! -e "$d/temoin.db-shm" ] && [ ! -e "$d/temoin.db-wal" ] || ko "fichiers du WAL restés"
[ "$(compte "$d/comptes.db" comptes)" = 2 ] || ko "comptes.db (schéma inchangé) remise : $(compte "$d/comptes.db" comptes) comptes"
[ "$(stat -c '%u:%g %a' "$d/temoin.db")" = "$proprio 600" ] || ko "temoin.db remise : $(stat -c '%u:%g %a' "$d/temoin.db")"
if ! grep -q 'temoin.db : remise à la copie' <<<"$sortie" || ! grep -q 'comptes.db : schéma inchangé' <<<"$sortie"; then ko "sortie de la remise : $sortie"; fi
ok "remise : base migrée revenue à la copie, base au même schéma gardée"
effacer_copie "$r"
# Lien posé d'avance par un serveur compromis : remplacé, jamais suivi hors du volume.
copie_bases "$d" "$r" >/dev/null
_base_sql "$d/temoin.db" "PRAGMA user_version=7;"
mkdir "$work/hote"
ln -s "$work/hote" "$d/temoin.db.ancienne"
restaurer_bases "$d" "$r" >/dev/null || ko "remise refusée (lien posé)"
[ -z "$(ls -A "$work/hote")" ] && [ -f "$d/temoin.db" ] && [ ! -L "$d/temoin.db" ] && [ "$(version "$d/temoin.db")" = 6 ] ||
	ko "remise : lien du serveur suivi"
ok "remise : un lien posé par le serveur n'est pas suivi"
effacer_copie "$r"
[ -z "$(ls -A "$r")" ] || ko "copie non effacée : $(ls -A "$r")"
if restaurer_bases "$d" "$r" >/dev/null 2>&1; then ko "remise sans copie acceptée"; fi
ok "copie effacée ; remise sans copie : refus"

# comptes.db remise : un compte ou une identité supprimés depuis la copie (file du serveur, ou liste après une sauvegarde)
# ne reviennent pas ; un nom étranger dans la file est ignoré.
d=$work/v6/data r=$work/v6/retour
mkdir -p "$d/supprimes" "$work/v6/comptes-supprimes"
A=$(printf 'aa%.0s' {1..16}) B=$(printf 'bb%.0s' {1..16}) C=$(printf 'cc%.0s' {1..16}) I=$(printf 'dd%.0s' {1..16})
sqlite3 "$d/comptes.db" "CREATE TABLE comptes(h BLOB PRIMARY KEY); CREATE TABLE passkeys(h BLOB REFERENCES comptes(h) ON DELETE CASCADE);
	CREATE TABLE annuaire(id BLOB PRIMARY KEY); INSERT INTO comptes VALUES(x'$A'), (x'$B'), (x'$C'); INSERT INTO passkeys VALUES(x'$A'), (x'$B');
	INSERT INTO annuaire VALUES(x'$I'), (x'$B'); PRAGMA user_version=6;"
chown -R "$proprio" "$d"
BASES_NOMS=(comptes)
copie_bases "$d" "$r" sha256:ancienne >/dev/null || ko "comptes supprimés : copie refusée"
: >"$d/supprimes/$A"
: >"$d/supprimes/$I"
: >"$d/supprimes/x'); DROP TABLE comptes;"
printf '2026-12-30T120000Z %s\n' "${C^^}" >"$work/v6/comptes-supprimes/liste"
sqlite3 "$d/comptes.db" "PRAGMA user_version=7;"
restaurer_bases "$d" "$r" >/dev/null || ko "comptes supprimés : remise refusée"
[ "$(sqlite3 "$d/comptes.db" "SELECT hex(h) FROM comptes; SELECT hex(h) FROM passkeys; SELECT hex(id) FROM annuaire; PRAGMA user_version;" | tr '\n' ' ')" = "${B^^} ${B^^} ${B^^} 6 " ] ||
	ko "comptes supprimés revenus : $(sqlite3 "$d/comptes.db" "SELECT hex(h) FROM comptes;")"
[ "$(stat -c '%u:%g %a' "$d/comptes.db")" = "$proprio 600" ] || ko "comptes supprimés : droits de la base"
ok "remise : un compte supprimé depuis la copie ne revient pas"

# messagerie.db : jamais copiée. Après une montée de schéma, la base en place repasse à l'ancien
# schéma avec ses lignes du moment : un message effacé depuis la copie ne revient pas, aucun rang ne recule.
d=$work/v4/data r=$work/v4/retour
donnees "$d"
sqlite3 "$d/messagerie.db" "PRAGMA journal_mode=WAL; CREATE TABLE boites(boite BLOB PRIMARY KEY, rang INTEGER NOT NULL, fermee INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
	CREATE TABLE trames(boite BLOB NOT NULL REFERENCES boites(boite) ON DELETE CASCADE, rang INTEGER NOT NULL, trame BLOB NOT NULL CHECK(length(trame) <= 12), PRIMARY KEY(boite, rang)) WITHOUT ROWID;
	CREATE INDEX trames_rang ON trames(rang);
	INSERT INTO boites VALUES(x'01', 2, 0), (x'02', 1, 0);
	INSERT INTO trames VALUES(x'01', 1, 'MSG-LIVRE'), (x'01', 2, 'MSG-EFFACE'), (x'02', 1, 'MSG-GARDE'); PRAGMA user_version=4;" >/dev/null
chown "$proprio" "$d"/messagerie.db*
schema4=$(sqlite3 "$d/messagerie.db" .schema)
BASES_NOMS=(temoin messagerie comptes)
copie_bases "$d" "$r" sha256:ancienne >/dev/null || ko "messagerie.db : copie refusée"
[ "$(cat "$r/versions")" = "temoin 6
messagerie 4
comptes 6" ] || ko "messagerie.db : versions notées : $(cat "$r/versions")"
if grep -aq 'MSG-' "$r"/*; then ko "messagerie.db : un message est dans la copie"; fi
[ "$(stat -c '%u:%g %a' "$r/messagerie.db" 2>/dev/null)" = "$proprio 600" ] || ko "messagerie.db : droits de la copie"
# La nouvelle version monte le schéma, livre, efface, ferme et reçoit ; arrêt brutal (tout dans le WAL).
python3 -I - "$d/messagerie.db" <<'EOF'
import os, sqlite3, sys
c = sqlite3.connect(sys.argv[1], isolation_level=None)
c.executescript("""PRAGMA wal_autocheckpoint=0;
ALTER TABLE boites ADD COLUMN neuve INTEGER NOT NULL DEFAULT 7; CREATE TABLE ajoutee(x);
ALTER TABLE trames RENAME TO t4;
CREATE TABLE trames(boite BLOB NOT NULL, rang INTEGER NOT NULL, trame BLOB NOT NULL, PRIMARY KEY(boite, rang)) WITHOUT ROWID;
INSERT INTO trames SELECT * FROM t4; DROP TABLE t4;
DELETE FROM trames WHERE boite=x'01'; UPDATE boites SET rang=3 WHERE boite=x'02'; UPDATE boites SET fermee=1 WHERE boite=x'01';
INSERT INTO trames VALUES(x'02', 2, 'MSG-NOUVEAU'), (x'02', 3, 'MSG-TROP-LONG-POUR-LA-4');
PRAGMA user_version=5;""")
os._exit(0)
EOF
chown "$proprio" "$d"/messagerie.db*
cp -a "$work/v4" "$work/v5"
sortie=$(restaurer_bases "$d" "$r" 2>&1) || ko "messagerie.db : remise refusée : $sortie"
[ "$(version "$d/messagerie.db")" = 4 ] && [ "$(sqlite3 "$d/messagerie.db" .schema)" = "$schema4" ] || ko "messagerie.db : ancien schéma pas retrouvé"
[ "$(sqlite3 "$d/messagerie.db" "SELECT hex(boite), rang, fermee FROM boites; SELECT hex(boite), rang, trame FROM trames;" | tr '\n' ' ')" = \
	"01|2|1 02|3|0 02|1|MSG-GARDE 02|2|MSG-NOUVEAU " ] || ko "messagerie.db remise : $(sqlite3 "$d/messagerie.db" "SELECT hex(boite), rang, fermee FROM boites; SELECT hex(boite), rang, trame FROM trames;")"
[ "$(sqlite3 "$d/messagerie.db" 'PRAGMA integrity_check; PRAGMA foreign_key_check;')" = ok ] || ko "messagerie.db remise : abîmée"
[ "$(stat -c '%u:%g %a' "$d/messagerie.db")" = "$proprio 600" ] || ko "messagerie.db remise : droits"
grep -q 'messagerie.db : ramenée à son ancien schéma (5 → 4).*1 ligne' <<<"$sortie" || ko "messagerie.db : sortie de la remise : $sortie"
effacer_copie "$r"
[ -z "$(ls -A "$r")" ] || ko "messagerie.db : reste : $(ls -A "$r")"
ok "messagerie.db : ancien schéma, lignes du moment ; rien ne revient, aucun rang ne recule"
# Coupée juste avant le renommage, puis base en place perdue : la base déjà remplie sert telle quelle.
d=$work/v5/data r=$work/v5/retour
(
	# shellcheck disable=SC2317,SC2329 # appelée par restaurer_bases
	mv() { kill -9 "$BASHPID"; }
	restaurer_bases "$d" "$r"
) >/dev/null 2>&1 || true
[ "$(cat "$r/remise")" = messagerie ] && [ -f "$r/messagerie.db" ] || ko "messagerie.db : coupure mal placée"
sqlite3 "$d/messagerie.db" "DELETE FROM trames;"
restaurer_bases "$d" "$r" >/dev/null 2>&1 || ko "messagerie.db : reprise refusée"
[ "$(sqlite3 "$d/messagerie.db" "SELECT rang, trame FROM trames;" | tr '\n' ' ')" = "1|MSG-GARDE 2|MSG-NOUVEAU " ] || ko "messagerie.db : reprise après coupure"
ok "messagerie.db : remise coupée puis reprise, rien de perdu"
# --- 2 ter. stats.db (liste réelle de bases.sh) : remise si son schéma a changé, gardée sinon ----------
# shellcheck source=deploy/bases.sh
. "$here/bases.sh"
d=$work/totaux/data r=$work/totaux/retour
donnees "$d"
sqlite3 "$d/stats.db" "PRAGMA journal_mode=WAL; CREATE TABLE jours(jour INTEGER PRIMARY KEY, inscriptions INTEGER); INSERT INTO jours VALUES(86400, 3); PRAGMA user_version=2;" >/dev/null
chown "$proprio" "$d"/stats.db*
for v in 2 3; do
	copie_bases "$d" "$r" sha256:ancienne >/dev/null || ko "stats.db : copie refusée"
	grep -qx 'stats 2' "$r/versions" || ko "stats.db absente de la copie : $(cat "$r/versions")"
	sqlite3 "$d/stats.db" "INSERT INTO jours VALUES($((v * 86400)), 5); PRAGMA user_version=$v;"
	restaurer_bases "$d" "$r" >/dev/null 2>&1 || ko "stats.db : remise refusée"
	[ "$(sqlite3 "$d/stats.db" "PRAGMA user_version; SELECT count(*) FROM jours;" | tr '\n' ' ')" = "2 2 " ] || ko "stats.db (schéma $v) : lignes"
	[ "$(stat -c '%u:%g %a' "$r")" = "$proprio 700" ] || ko "stats.db : droits du dossier"
done
effacer_copie "$r"
ok "stats.db : gardée au même schéma, remise à la copie sinon"
BASES_NOMS=(temoin comptes)

# --- 3 à 5. mettre_en_service (commun.sh), avec dc et check imités ----------------------------
eval "$(sed -n '/^mettre_en_service() {$/,/^}$/p;/^noter_release() {$/,/^}$/p;/^lever_coupure() {$/,/^}$/p;/^ports_turn() {$/,/^}$/p' "$here/commun.sh")"
# Cause du refus et bilan encadré (commun.sh), pour vérifier que la vraie cause y est écrite.
eval "$(sed -n '/^refus_controle() {$/,/^}$/p;/^afficher_bilan() {$/,/^}$/p;/^sortie_sure() {$/,/^}$/p;/^sortie_finir() {$/,/^}$/p' "$here/commun.sh")"
# shellcheck disable=SC2034 # lues par les fonctions chargées par eval
bilan_titre="" bilan_lignes=() cause_controle="" sortie_pid=""
# Résultat noté pour le tableau de bord (D42-71) : noter_deploiement, comme commun.sh.
# shellcheck source=deploy/entretien.sh
. "$here/entretien.sh"
declare -F mettre_en_service >/dev/null || {
	echo "test-bases : mettre_en_service introuvable dans commun.sh" >&2
	exit 1
}
# lancer <dossier> <issue du contrôle de la nouvelle image : ok|ko> <migrer : 0|1> [suite|retour] :
# rend la liste des appels à dc et l'état noté (entretien.json dans <dossier>/entretien).
lancer() {
	local racine=$1
	# shellcheck disable=SC2034,SC2329 # variables et fonctions lues par mettre_en_service (eval)
	(
		cd "$racine"
		# shellcheck disable=SC2030 # propre à ce sous-shell
		export SHH_ENTRETIEN_DIR=$racine/entretien
		SHH_DATA_ROOT=$racine secrets=$racine/secrets depot=$racine cur=sha256:ancienne cur_v=1.0.0 cur_c=$(printf 'a%.0s' {1..40}) VERROUS_COMMIT_INSTALLE=$racine/commit
		appels=1 issue=$2 migre=$3
		printf '%s\n' "$cur" >.release
		etat_valide() { [ -n "$1" ]; }
		commit_valide() { [ ${#1} = 40 ]; }
		ecrire_commit_installe() { printf '%s\n' "$2" >"$1"; }
		die() {
			printf 'erreur: %s\n' "$1" >&2
			exit "${2:-1}"
		}
		dc() {
			printf '%s\n' "$*" >>"$racine/dc.log"
			if [ "$1 $2" = "sha256:nouvelle up" ] && [ "$migre" = 1 ]; then migrer "$racine/data"; fi
			if [ "$1 $2 $3" = "sha256:ancienne stop shhdrop" ]; then
				[ -z "$(ls -A "$racine/retour" 2>/dev/null)" ] || echo "COPIE DÉJÀ LÀ AVANT L'ARRÊT" >>"$racine/dc.log"
			fi
			if [ "$1 $2" = "sha256:ancienne up" ] && [ "$(version "$racine/data/temoin.db")" != 6 ]; then
				echo "ANCIENNE IMAGE SUR UNE BASE PLUS RÉCENTE" >>"$racine/dc.log"
			fi
		}
		check() {
			printf 'check %s\n' "$1" >>"$racine/dc.log"
			if [ -n "${COUPER:-}" ]; then
				echo "contrôle" # le terminal est fermé après cette ligne
				until [ -e "$COUPER" ]; do sleep 0.1; done
			fi
			[ "$1" = sha256:ancienne ] || [ "$issue" = ok ] || {
				refus_controle "verify-site : /v/release.json illisible (EACCES)"
				return 1
			}
		}
		trap 'afficher_bilan; sortie_finir' EXIT
		mettre_en_service sha256:nouvelle 2.0.0 "$(printf 'b%.0s' {1..40})" "${4:-suite}"
	)
}
appels() { grep -v '^rm -sf' "$1/dc.log" | tr '\n' '|'; }
# deploiement <dossier> <reussi> <retour_arriere> <retour_auto> : section notée pour le tableau
# de bord, version et commit de la nouvelle image.
deploiement() {
	jq -e --argjson r "$2" --argjson a "$3" --argjson x "$4" --arg c "$(printf 'b%.0s' {1..40})" \
		'.deploiement | .reussi == $r and .retour_arriere == $a and .retour_auto == $x and .version == "2.0.0" and .commit == $c and .date > 0' \
		"$1/entretien/entretien.json" >/dev/null 2>&1
}

# 3. Contrôle réussi.
racine=$work/ms-ok
donnees "$racine/data"
lancer "$racine" ok 1 >/dev/null 2>&1 || ko "mise en service réussie : échec"
[ "$(appels "$racine")" = "sha256:ancienne stop shhdrop|sha256:nouvelle up -d --remove-orphans|check sha256:nouvelle|" ] ||
	ko "mise en service réussie, appels : $(appels "$racine")"
[ "$(cat "$racine/.release")" = sha256:nouvelle ] && [ "$(cat "$racine/.release.prev")" = sha256:ancienne ] || ko "état non noté"
[ -z "$(ls -A "$racine/retour")" ] || ko "copie gardée après une mise à jour réussie"
[ "$(version "$racine/data/temoin.db")" = 7 ] || ko "base migrée remise après une mise à jour réussie"
deploiement "$racine" true false false || ko "mise en service réussie non notée : $(cat "$racine/entretien/entretien.json" 2>&1)"
ok "contrôle réussi : arrêt, copie, nouvelle image ; copie effacée ; réussite notée"
# 3 bis. Retour arrière voulu (deploy.sh --rollback : mode retour, autre version) : noté comme tel.
racine=$work/ms-retour
donnees "$racine/data"
lancer "$racine" ok 0 retour >/dev/null 2>&1 || ko "retour arrière voulu : échec"
deploiement "$racine" true true false || ko "retour arrière voulu non noté : $(cat "$racine/entretien/entretien.json" 2>&1)"
[ ! -e "$racine/commit" ] || ko "retour arrière voulu : commit installé avancé"
ok "retour arrière voulu : noté comme tel, commit installé inchangé"

# 4. Contrôle raté après une migration.
racine=$work/ms-ko
donnees "$racine/data"
if lancer "$racine" ko 1 >"$racine/sortie" 2>&1; then ko "contrôle raté : succès rendu"; fi
[ "$(appels "$racine")" = "sha256:ancienne stop shhdrop|sha256:nouvelle up -d --remove-orphans|check sha256:nouvelle|sha256:nouvelle stop shhdrop|sha256:ancienne up -d --remove-orphans|check sha256:ancienne|" ] ||
	ko "retour arrière, appels : $(appels "$racine")"
[ "$(version "$racine/data/temoin.db")" = 6 ] && [ "$(compte "$racine/data/temoin.db" temoin)" = 1 ] || ko "temoin.db non remise avant l'ancienne image"
[ "$(compte "$racine/data/comptes.db" comptes)" = 2 ] || ko "comptes.db (même schéma) remise"
[ "$(cat "$racine/.release")" = sha256:ancienne ] || ko "état changé par un retour arrière"
[ -z "$(ls -A "$racine/retour")" ] || ko "copie gardée après le retour arrière"
grep -q 'temoin.db : remise à la copie' "$racine/sortie" || ko "perte non dite : $(cat "$racine/sortie")"
grep -q '^  Cause             : verify-site : /v/release.json illisible (EACCES)$' "$racine/sortie" || ko "bilan sans la cause réelle : $(cat "$racine/sortie")"
grep -q 'ÉCHEC du contrôle (verify-site : /v/release.json illisible (EACCES)) : retour à sha256:ancienne' "$racine/sortie" || ko "message d'échec sans la cause"
deploiement "$racine" false false true || ko "échec avec retour fait non noté : $(cat "$racine/entretien/entretien.json" 2>&1)"
ok "contrôle raté : nouveau serveur arrêté, base migrée remise, ancienne image relancée ; échec noté, cause réelle dans le bilan"
# 4 bis. Fenêtre SSH coupée pendant le contrôle de la nouvelle image : le script va au bout.
racine=$work/ms-coupe
donnees "$racine/data"
export proprio racine here COUPER="$racine/coupe"
export -f lancer migrer version mettre_en_service refus_controle afficher_bilan sortie_sure sortie_finir \
	noter_release lever_coupure copie_bases copie_a_garder restaurer_bases reprendre_bases effacer_copie _sous _base_sql _base_vide _remplir _effacer base_107 ecarter_107 remettre_107 reprendre_107 effacer_107 noter_deploiement entretien_ecrire
python3 -I - "$racine" <<'EOF'
import os, pty, sys, time
r = sys.argv[1]
pid, fd = pty.fork()
if pid == 0:
    os.execvp("bash", ["bash", "-c", 'set -euo pipefail; source "$here/bases.sh"; BASES_NOMS=(temoin comptes); bilan_titre="" bilan_lignes=() cause_controle="" sortie_pid=""; trap : HUP; lancer "$racine" ko 1'])
vu = b""
while "contrôle\r\n".encode() not in vu:
    try:
        vu += os.read(fd, 4096)
    except OSError:
        sys.exit("arrêt avant le contrôle : " + vu.decode(errors="replace"))
os.close(fd)
time.sleep(0.3)
open(r + "/coupe", "w").close()
os.waitpid(pid, 0)
EOF
unset COUPER; export -n proprio
[ "$(appels "$racine")" = "sha256:ancienne stop shhdrop|sha256:nouvelle up -d --remove-orphans|check sha256:nouvelle|sha256:nouvelle stop shhdrop|sha256:ancienne up -d --remove-orphans|check sha256:ancienne|" ] ||
	ko "fenêtre coupée : retour arrière incomplet : $(appels "$racine")"
[ "$(version "$racine/data/temoin.db")" = 6 ] || ko "fenêtre coupée : base non remise"
ok "fenêtre SSH coupée pendant le contrôle : retour arrière fait quand même"
# Sans migration : rien n'est remis (rien de perdu).
racine=$work/ms-ko-sans
donnees "$racine/data"
sqlite3 "$racine/data/temoin.db" "INSERT INTO temoin VALUES('apres-copie');" # écrit par la nouvelle image
if lancer "$racine" ko 0 >"$racine/sortie" 2>&1; then ko "contrôle raté (sans migration) : succès rendu"; fi
[ "$(compte "$racine/data/temoin.db" temoin)" = 2 ] || ko "base au même schéma remise (perte inutile)"
ok "contrôle raté sans migration : bases gardées telles quelles"
# Réinstallation de la version en service (même image) ratée : rien n'est arrêté, échec dit.
racine=$work/ms-meme
donnees "$racine/data"
# shellcheck disable=SC2030,SC2031 # SHH_ENTRETIEN_DIR propre à chaque sous-shell, comme lancer
(
	cd "$racine"
	export SHH_ENTRETIEN_DIR=$racine/entretien
	# shellcheck disable=SC2034,SC2329 # lues par mettre_en_service (eval)
	{
		SHH_DATA_ROOT=$racine secrets=$racine/secrets depot=$racine cur=sha256:ancienne cur_v=1.0.0 cur_c=$(printf 'a%.0s' {1..40}) VERROUS_COMMIT_INSTALLE=$racine/commit
		appels=1
		etat_valide() { [ -n "$1" ]; }
		commit_valide() { [ ${#1} = 40 ]; }
		die() { exit 1; }
		dc() { printf '%s\n' "$*" >>"$racine/dc.log"; }
		check() {
			printf 'check %s\n' "$1" >>"$racine/dc.log"
			refus_controle "relais d'appel arrêté"
			return 1
		}
	}
	printf '%s\n' "$cur" >.release
	trap 'afficher_bilan; sortie_finir' EXIT
	mettre_en_service sha256:ancienne 1.0.0 "$cur_c" retour
) >"$racine/sortie" 2>&1 && ko "réinstallation ratée : succès rendu"
grep -q ' down' "$racine/dc.log" && ko "réinstallation ratée : pile arrêtée (site hors ligne) : $(tr '\n' '|' <"$racine/dc.log")"
grep -qx 'sha256:ancienne up -d shhdrop caddy' "$racine/dc.log" || ko "réinstallation ratée : serveur et Caddy non relancés : $(tr '\n' '|' <"$racine/dc.log")"
if ! grep -q 'VERSION EN SERVICE LAISSÉE DÉMARRÉE' "$racine/sortie" || ! grep -q "Cause             : relais d'appel arrêté" "$racine/sortie"; then
	ko "réinstallation ratée : bilan : $(cat "$racine/sortie")"
fi
ok "réinstallation ratée de la version en service : rien d'arrêté, cause dans le bilan"

# 5. Copie impossible : mise à jour annulée.
racine=$work/ms-copie
donnees "$racine/data"
install -d -m 0755 "$racine/retour" # mal réglé : la copie est refusée
if lancer "$racine" ok 1 >"$racine/sortie" 2>&1; then ko "copie impossible : mise à jour faite"; fi
[ "$(appels "$racine")" = "sha256:ancienne stop shhdrop|sha256:ancienne up -d --remove-orphans|" ] || ko "copie impossible, appels : $(appels "$racine")"
grep -q 'mise à jour annulée' "$racine/sortie" || ko "copie impossible : message $(cat "$racine/sortie")"
ok "copie impossible : mise à jour annulée, ancienne image relancée"

# --- 6. Installation coupée à chaque étape -----------------------------------------------------
# tuer_a <n> : mv, ln, rm, sync, shred et le contrôle deviennent des étapes ; le script est tué
# (kill -9) juste avant la n-ième, un shred après avoir abîmé le fichier. 0 : jamais.
eval "$(declare -f _sous | sed '1s/_sous/_sous_vrai/')"
# shellcheck disable=SC2317,SC2329 # appelées par le code chargé par eval
tuer_a() {
	couper_a=$1 etape=0
	pas() {
		etape=$((etape + 1))
		[ "$etape" != "$couper_a" ] || { [ "$1" != shred ] || printf 'XXXXXXXXXXXXXXXXXXXX' | dd of="${!#}" conv=notrunc status=none; kill -9 "$BASHPID"; }
	}
	mv() { pas mv "$@" && command mv "$@"; }
	ln() { pas ln "$@" && command ln "$@"; }
	rm() { pas rm "$@" && command rm "$@"; }
	sync() { pas sync "$@" && command sync "$@"; }
	shred() { pas shred "$@" && command shred "$@"; }
	# Commandes lancées sous le compte du serveur : des étapes aussi.
	_sous() {
		case $2 in mv | rm | shred) pas "${@:2}" ;; esac
		_sous_vrai "$@"
	}
}
schema_ancien=6 schema_neuf=7
schema_image() { if [ "$1" = sha256:ancienne ]; then echo "$schema_ancien"; else echo "$schema_neuf"; fi; }
# installer <dossier> <image> <contrôle : ok|ko> <étape coupée> : un serveur imité ouvre la base comme
# le vrai (créée vide si elle manque, montée si elle est plus vieille, le tout laissé dans le WAL,
# refusée si elle est plus récente).
# shellcheck disable=SC2034,SC2317,SC2329 # lues et appelées par mettre_en_service (eval)
installer() (
	set -euo pipefail
	cd "$1"
	dossier=$1 issue=$3 sain=0
	SHH_DATA_ROOT=$dossier secrets=$dossier/secrets depot=$dossier cur=$(cat .release) cur_v=$(cat .release.version) cur_c=$(printf 'a%.0s' {1..40}) VERROUS_COMMIT_INSTALLE=$dossier/commit appels=1
	etat_valide() { [ -n "$1" ]; }
	commit_valide() { [ ${#1} = 40 ]; }
	ecrire_commit_installe() { :; }
	noter_deploiement() { :; }
	sortie_sure() { :; }
	die() {
		echo "erreur: $1"
		exit 1
	}
	dc() {
		[ "$2" = up ] || return 0
		sain=0
		if python3 -I - "$dossier/data/comptes.db" "$(schema_image "$1")" <<'EOF'; then sain=1; fi
import os, sqlite3, sys
c = sqlite3.connect(sys.argv[1], isolation_level=None)
voulu = int(sys.argv[2])
v = c.execute("PRAGMA user_version").fetchone()[0]
if v > voulu or voulu == 24 and v not in (0, 24): # la version neuve n'ouvre rien de la 1.0.7
    sys.exit(1)
c.execute("PRAGMA journal_mode=WAL").fetchone()
c.execute("PRAGMA wal_autocheckpoint=0").fetchone()
c.execute("CREATE TABLE IF NOT EXISTS comptes(h BLOB PRIMARY KEY)")
if v < voulu:
    c.execute("CREATE TABLE IF NOT EXISTS neuve(x)")
    c.execute("PRAGMA user_version=%d" % voulu)
os._exit(0)
EOF
		chown "$proprio" "$dossier/data"/*.db*
	}
	tuer_a "$4"
	check() {
		pas controle
		[ "$sain" = 1 ] && { [ "$issue" = ok ] || [ "$1" = sha256:ancienne ]; }
	}
	v=2.0.0
	if [ "$2" = sha256:ancienne ]; then v=1.0.0; fi
	mettre_en_service "$2" "$v" "$(printf 'b%.0s' {1..40})" suite
)
contenu() { find "$1" -mindepth 1 -printf '%f '; }
# etat_sain <nom> <image attendue> : trois comptes, schéma de l'image, rien qui traîne.
etat_sain() {
	local d=$racine/data
	[ "$(cat "$racine/.release" "$racine/.release.version" | tr '\n' ' ')" = "$2 $([ "$2" = sha256:ancienne ] && echo 1.0.0 || echo 2.0.0) " ] ||
		ko "$1 : état $(cat "$racine/.release" "$racine/.release.version" | tr '\n' ' ')"
	[ "$(compte "$d/comptes.db" comptes)" = 3 ] || ko "$1 : $(compte "$d/comptes.db" comptes) comptes au lieu de 3"
	[ "$(version "$d/comptes.db")" = "$(schema_image "$2")" ] || ko "$1 : schéma $(version "$d/comptes.db")"
	[ -z "$(ls -A "$racine/retour")" ] || ko "$1 : copie restée : $(contenu "$racine/retour")"
	[ -z "$(find "$d" -mindepth 1 ! -name '*.db' ! -name '*.db-wal' ! -name '*.db-shm')" ] || ko "$1 : reste dans les données : $(contenu "$d")"
}
racine=$vite/coupe
neuf() {
	rm -rf -- "${vite:?}/coupe"
	donnees "$racine/data"
	sqlite3 "$racine/data/comptes.db" "INSERT INTO comptes VALUES(x'02'), (x'03');"
	printf 'sha256:ancienne\n' >"$racine/.release"
	printf '1.0.0\n' >"$racine/.release.version"
	printf 'a%.0s' {1..40} >"$racine/.release.commit"
}
for issue in ok ko; do
	n=1
	while :; do
		for suite in relance reinstallation retour; do
			neuf
			c=0
			installer "$racine" sha256:nouvelle "$issue" "$n" >"$racine/sortie" 2>&1 || c=$?
			[ "$c" = 137 ] || break 2
			nom="coupure n°$n (contrôle $issue), $suite"
			servie=$(cat "$racine/.release")
			case $suite in
			relance)
				# Entre les renommages de l'état : la même commande le complète.
				installer "$racine" sha256:nouvelle ok 0 >"$racine/sortie2" 2>&1 || ko "$nom : $(cat "$racine/sortie2")"
				etat_sain "$nom" sha256:nouvelle
				;;
			reinstallation)
				[ "$servie" = sha256:ancienne ] || continue
				installer "$racine" sha256:ancienne ok 0 >"$racine/sortie2" 2>&1 || ko "$nom : $(cat "$racine/sortie2")"
				etat_sain "$nom" sha256:ancienne
				;;
			retour)
				[ "$servie" = sha256:ancienne ] || continue
				if installer "$racine" sha256:nouvelle ko 0 >"$racine/sortie2" 2>&1; then ko "$nom : succès rendu"; fi
				etat_sain "$nom" sha256:ancienne
				;;
			esac
		done
		n=$((n + 1))
	done
	[ "$n" -gt 10 ] || ko "coupures (contrôle $issue) : seulement $((n - 1)) étapes"
	ok "installation coupée à chacune de ses $((n - 1)) étapes (contrôle $issue) : les 3 comptes retrouvés"
done
# Reprise elle-même coupée : installation tuée pendant le contrôle, puis réinstallation tuée à
# chaque étape, puis réinstallation.
n=1
while :; do
	neuf
	installer "$racine" sha256:nouvelle ko 0 >/dev/null 2>&1 || true
	k=1
	until grep -q pendant "$racine/sortie3" 2>/dev/null; do # étape du contrôle
		neuf
		c=0
		installer "$racine" sha256:nouvelle ok "$k" >/dev/null 2>&1 || c=$?
		if [ "$(version "$racine/data/comptes.db")" = 7 ]; then echo pendant >"$racine/sortie3"; fi
		k=$((k + 1))
	done
	c=0
	installer "$racine" sha256:ancienne ok "$n" >"$racine/sortie" 2>&1 || c=$?
	[ "$c" = 137 ] || break
	installer "$racine" sha256:ancienne ok 0 >"$racine/sortie2" 2>&1 || ko "reprise coupée n°$n : $(cat "$racine/sortie2")"
	etat_sain "reprise coupée n°$n" sha256:ancienne
	n=$((n + 1))
done
if [ "$c" != 0 ] || [ "$n" -le 5 ]; then ko "reprise : code $c après $((n - 1)) étapes"; fi
ok "reprise coupée à chacune de ses $((n - 1)) étapes : les 3 comptes retrouvés"

# --- 7. État deploy/.release* : disque plein ---------------------------------------------------
racine=$work/plein
mkdir "$racine"
(
	cd "$racine"
	printf 'sha256:ancienne\n' >.release
	printf '1.0.0\n' >.release.version
	trap '' XFSZ
	ulimit -f 0
	noter_release "" sha256:nouvelle .version 2.0.0
) 2>/dev/null && ko "disque plein : état dit écrit"
[ "$(cat "$racine/.release" "$racine/.release.version" | tr '\n' ' ')$(contenu "$racine" | wc -w)" = "sha256:ancienne 1.0.0 2" ] ||
	ko "disque plein : état changé ($(contenu "$racine"))"
ok "état : disque plein, rien de changé, échec rendu"

# --- 8. Site coupé exprès ----------------------------------------------------------------------
# shellcheck disable=SC2034 # lue par lever_coupure
depot=/depot
drapeau=$SHH_ALERTE_ETAT/couper-volontaire
mkdir -p "$SHH_ALERTE_ETAT"
for cas in ok ko; do
	racine=$work/voulu-$cas
	donnees "$racine/data"
	echo 1 >"$drapeau"
	lancer "$racine" "$cas" 0 >"$racine/sortie" 2>&1 || [ "$cas" = ko ] || ko "coupure voulue : installation en échec : $(cat "$racine/sortie")"
	if [ "$cas" = ok ]; then
		[ ! -e "$drapeau" ] || ko "coupure voulue : drapeau gardé après une installation réussie (panne jamais signalée)"
		grep -q 'Encore arrêtés .*créations gelées.*urgence.sh remettre' "$racine/sortie" || ko "coupure voulue : ce qui reste arrêté n'est pas dit"
	else
		[ -e "$drapeau" ] || ko "coupure voulue : drapeau effacé après une installation ratée"
		grep -q 'Coupure volontaire : toujours notée' "$racine/sortie" || ko "coupure voulue : drapeau gardé sans le dire"
	fi
done
bilan_lignes=()
lever_coupure preprod
if [ ! -e "$drapeau" ] || [ ${#bilan_lignes[@]} != 0 ]; then ko "coupure voulue : levée par une préproduction"; fi
ok "site coupé exprès : drapeau levé par une installation publique réussie seulement"

# --- 9. Pare-feu : règle refusée ---------------------------------------------------------------
# shellcheck disable=SC2317,SC2329 # appelées par ports_turn (eval)
sortie=$(
	# shellcheck disable=SC2034 # lue par ports_turn
	appels=1
	sysctl() { echo 49160-49999; }
	ufw() { if [ "$1" = status ]; then echo "Status: active"; else [ "$2" != 49160:49999/udp ]; fi; }
	ports_turn 2>&1
	echo suite
) || ko "ports_turn : une règle refusée arrête l'installation sans rien dire"
grep -q "n'a pas ouvert 49160:49999/udp" <<<"$sortie" || ko "ports_turn : refus non dit : $sortie"
ok "pare-feu : règle refusée dite, installation poursuivie"

# --- 10. Départ de la 1.0.7 : remise à zéro (D42-221) --------------------------------------------
racine=$vite/depart
schema_ancien=11 schema_neuf=24
# depart_neuf : données d'une 1.0.7 (trois comptes), créations gelées, maintenance annoncée.
depart_neuf() {
	local f
	rm -rf -- "$racine"
	donnees "$racine/data"
	sqlite3 "$racine/data/comptes.db" "INSERT INTO comptes VALUES(x'02'), (x'03'); PRAGMA user_version=11;"
	for f in shares paiements stats; do sqlite3 "$racine/data/$f.db" "PRAGMA journal_mode=WAL; CREATE TABLE a(x); PRAGMA user_version=6;" >/dev/null; done
	rm -f -- "$racine/data"/temoin.db*
	mkdir -p "$racine/secrets" "$racine/data"/{kill,salons,salon-pieces,blobs/ab}
	for f in kill.key kill/1 salons/1 salon-pieces/1 blobs/ab/1 ventes-suspendues frozen maintenance paiements.db.avant-restauration; do
		echo "$f" >"$racine/data/$f"
	done
	for f in shh_salons_cle shh_oxapay_cle shh_comptes_cle shh_turn_secret; do echo "$f" >"$racine/secrets/$f"; done
	chown -R "$proprio" "$racine/data"
	printf 'sha256:ancienne\n' >"$racine/.release"
	printf 'sha256:encore-avant\n' >"$racine/.release.prev"
	printf '1.0.0\n' >"$racine/.release.version"
	printf 'a%.0s' {1..40} >"$racine/.release.commit"
}
somme() { (cd "$racine" && find data secrets -type f ! -name '*-wal' ! -name '*-shm' -exec sha256sum {} + | sort -k2); }
# depart_fait <nom> : bases neuves, vides ; gel et maintenance gardés ; plus rien de la 1.0.7.
depart_fait() {
	local d=$racine/data
	[ "$(find "$d" -mindepth 1 ! -name 'comptes.db-*' -printf '%f\n' | sort | tr '\n' ' ')" = "comptes.db gel-comptes gel-fichiers maintenance " ] || ko "$1 : données : $(contenu "$d")"
	[ "$(version "$d/comptes.db")" = 24 ] && [ "$(compte "$d/comptes.db" comptes)" = 0 ] || ko "$1 : comptes.db pas neuve"
	[ "$(stat -c '%u:%g %a' "$d")" = "$proprio 700" ] || ko "$1 : dossier des données $(stat -c '%u:%g %a' "$d")"
	[ "$(find "$racine/secrets" -type f -printf '%f\n' | sort | tr '\n' ' ')" = "shh_comptes_cle shh_turn_secret " ] || ko "$1 : secrets : $(contenu "$racine/secrets")"
	[ ! -e "$racine/remise-107" ] || ko "$1 : données de la 1.0.7 restées"
	[ "$(cat "$racine/.release")" = sha256:nouvelle ] && [ ! -e "$racine/.release.prev" ] || ko "$1 : état, ou 1.0.7 encore proposée au retour"
}
# depart_defait <nom> <somme d'avant> : la 1.0.7 telle quelle (le serveur imité a pu rouvrir comptes.db).
depart_defait() {
	[ "$(somme)" = "$2" ] || ko "$1 : données de la 1.0.7 changées"
	[ "$(compte "$racine/data/comptes.db" comptes) $(version "$racine/data/comptes.db")" = "3 11" ] || ko "$1 : comptes de la 1.0.7 perdus"
	[ ! -e "$racine/remise-107" ] || ko "$1 : reste $(contenu "$racine/remise-107")"
	[ "$(cat "$racine/.release" "$racine/.release.prev" | tr '\n' ' ')" = "sha256:ancienne sha256:encore-avant " ] || ko "$1 : état changé"
}
depart_neuf
installer "$racine" sha256:nouvelle ok 0 >"$racine/sortie" 2>&1 || ko "départ : $(cat "$racine/sortie")"
depart_fait "départ"
ok "départ de la 1.0.7 : bases neuves, anciennes effacées après un contrôle réussi, gel gardé"
# Jamais deux fois : l'installation suivante garde les comptes, même avec une shares.db traînant là.
_base_sql "$racine/data/comptes.db" "INSERT INTO comptes VALUES(x'09');"
echo reste >"$racine/data/shares.db"
chown "$proprio" "$racine/data/shares.db"
printf 'sha256:ancienne\n' >"$racine/.release"
schema_ancien=24
for issue in ko ok; do installer "$racine" sha256:nouvelle "$issue" 0 >"$racine/sortie" 2>&1 || [ "$issue" = ko ] || ko "installation suivante : $(cat "$racine/sortie")"; done
[ "$(compte "$racine/data/comptes.db" comptes)" = 1 ] && [ -e "$racine/data/shares.db" ] && [ ! -e "$racine/remise-107" ] || ko "installation suivante : comptes effacés"
schema_ancien=11
# Ni devant autre chose qu'une base de la 1.0.7.
sans_remise() { # <nom>
	if base_107 "$racine/data"; then ko "$1 : prise pour la 1.0.7"; fi
}
for v in 0 10 12 23 24 25; do
	depart_neuf
	_base_sql "$racine/data/comptes.db" "PRAGMA user_version=$v;"
	sans_remise "schéma $v"
done
depart_neuf
base_107 "$racine/data" || ko "1.0.7 non reconnue"
mv "$racine/data/shares.db" "$racine/data/autre"
sans_remise "sans shares.db"
ln -s autre "$racine/data/shares.db"
sans_remise "shares.db : lien"
depart_neuf
rm -f -- "$racine/data"/comptes.db*
sans_remise "comptes.db absente"
printf 'pas une base SQLite, mais assez long pour en avoir lair...........................' >"$racine/data/comptes.db"
sans_remise "comptes.db illisible"
ok "remise à zéro : jamais à l'installation suivante, ni devant une autre base"
# Contrôle raté : la 1.0.7 telle quelle.
depart_neuf
avant=$(somme)
installer "$racine" sha256:nouvelle ko 0 >"$racine/sortie" 2>&1 && ko "départ, contrôle raté : succès rendu"
depart_defait "départ, contrôle raté" "$avant"
ok "contrôle raté : données de la 1.0.7 remises telles quelles"
# Coupé à chaque étape, puis : même commande ; la 1.0.7 réinstallée ; même commande, contrôle raté.
for issue in ok ko; do
	n=1 pendant=0
	while :; do
		for suite in relance reinstallation retour; do
			depart_neuf
			avant=$(somme)
			c=0
			installer "$racine" sha256:nouvelle "$issue" "$n" >"$racine/sortie" 2>&1 || c=$?
			[ "$c" = 137 ] || break 2
			nom="départ, coupure n°$n (contrôle $issue), $suite"
			if [ "$(cat "$racine/.release")" = sha256:nouvelle ]; then
				[ "$suite" = relance ] || continue
				pendant=$((pendant + 1))
			fi
			case $suite in
			relance) installer "$racine" sha256:nouvelle ok 0 >"$racine/sortie2" 2>&1 || ko "$nom : $(cat "$racine/sortie2")"; depart_fait "$nom" ;;
			reinstallation) installer "$racine" sha256:ancienne ok 0 >"$racine/sortie2" 2>&1 || ko "$nom : $(cat "$racine/sortie2")"; depart_defait "$nom" "$avant" ;;
			retour) installer "$racine" sha256:nouvelle ko 0 >"$racine/sortie2" 2>&1 && ko "$nom : succès rendu"; depart_defait "$nom" "$avant" ;;
			esac
		done
		n=$((n + 1))
	done
	if [ "$n" -le 10 ] || { [ "$issue" = ok ] && [ "$pendant" -le 10 ]; }; then ko "départ (contrôle $issue) : $((n - 1)) étapes, dont $pendant d'effacement"; fi
	ok "départ coupé à chacune de ses $((n - 1)) étapes (contrôle $issue), dont $pendant pendant l'effacement : fini ou défait à la relance"
done
# Écart impossible (nom pris par un fichier) : mise à jour annulée, 1.0.7 relancée.
depart_neuf
avant=$(somme)
echo x >"$racine/remise-107"
installer "$racine" sha256:nouvelle ok 0 >"$racine/sortie" 2>&1 && ko "écart impossible : installation faite"
grep -q 'mise à jour annulée' "$racine/sortie" || ko "écart impossible : $(cat "$racine/sortie")"
depart_defait "écart impossible" "$avant"
# Lien posé par le serveur : ôté, pas suivi. Nom inconnu : gardé, dit, et l'état reste bon.
depart_neuf
mkdir "$racine/hote"
echo dehors >"$racine/hote/1"
chown -R "$proprio" "$racine/hote"
rm -rf -- "$racine/data/blobs" "$racine/data/kill.key"
ln -s "$racine/hote" "$racine/data/blobs"
ln -s "$racine/hote/1" "$racine/data/kill.key"
echo x >"$racine/data/inconnu"
installer "$racine" sha256:nouvelle ok 0 >"$racine/sortie" 2>&1 || ko "nom inconnu : $(cat "$racine/sortie")"
[ "$(cat "$racine/hote/1")" = dehors ] || ko "lien suivi : fichier du dehors effacé"
[ "$(ls -A "$racine/remise-107/data")" = inconnu ] || ko "nom inconnu : reste $(contenu "$racine/remise-107")"
grep -q 'effacement incomplet' "$racine/sortie" || ko "nom inconnu : non dit"
# État perdu : rien n'est effacé ni remis au hasard.
depart_neuf
ecarter_107 "$racine" sha256:ancienne || ko "écart refusé"
if reprendre_107 "$racine" "" 2>/dev/null; then ko "état perdu : reprise acceptée"; fi
[ -f "$racine/remise-107/data/comptes.db" ] || ko "état perdu : données de la 1.0.7 touchées"
ok "écart impossible, lien, nom inconnu, état perdu : rien de perdu"

if [ "$echec" != 0 ]; then
	echo "test-bases : ÉCHEC" >&2
	exit 1
fi
echo "test-bases : tout passe"
