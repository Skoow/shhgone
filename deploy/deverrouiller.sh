#!/usr/bin/env bash
# Après un redémarrage de la machine : déverrouille le volume chiffré, le monte avec les bonnes
# options, remet la version en service, puis affiche l'état (README §5 ; décision du propriétaire
# du 6 décembre, campagne d'essais, n° 36 ; ADMIN-16).
#
#   sudo deploy/deverrouiller.sh [--force]
#
# Verrou de compromission (conception 2026-12-08, A3), avant d'ouvrir le volume : compromission
# présumée notée (urgence.sh integrite) ou piège ouvert (drapeaux piege, piege-ouvertures) :
# refus, code 2, suite « urgence.sh integrite » ; --force passe outre, avec un avertissement
# (seulement sur une machine neuve, réinstallée). Alerte « enregistrement des commandes arrêté »
# en cours (auditd toujours arrêté) : avertissement (Ctrl-C pour ne pas ouvrir ; aucune autre
# saisie que la phrase : test-outils.sh l'exige). Le site reste coupé pour tous ces signaux
# (urgence.sh remettre, qui a son propre verrou et sa question « oui »).
#
# À lancer dans TA propre fenêtre SSH, jamais dans une session partagée ni par un outil :
# la phrase de passe du volume est demandée par cryptsetup lui-même, au clavier, en saisie
# masquée. Ce script ne la lit pas, ne l'affiche pas, ne l'écrit nulle part et ne la passe à
# aucune commande. Sans terminal (tuyau, tâche planifiée), il refuse.
#
# Le volume est retrouvé par son UUID (un nom comme /dev/sdb peut changer d'un démarrage à
# l'autre) : SHH_VOLUME_UUID dans deploy/.env, sinon le seul volume LUKS de la machine (l'UUID
# trouvé est affiché, à recopier dans deploy/.env). Options de montage fixes :
# noatime,nodev,nosuid,noexec (une faute de frappe ne peut plus en oublier une).
# Idempotent : volume déjà ouvert ou déjà monté, l'étape est sautée.
set -euo pipefail
export LC_ALL=C.UTF-8

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "$here/.."
die() {
	printf 'erreur: %s\n' "$*" >&2
	exit 1
}
force=0
case "$*" in
"") ;;
--force) force=1 ;;
*) die "usage: sudo deploy/deverrouiller.sh [--force]" ;;
esac
[ "$(id -u)" = 0 ] || die "à lancer en root : sudo deploy/deverrouiller.sh"
{ [ -t 0 ] && [ -t 1 ]; } || die "à lancer dans ta propre fenêtre SSH (terminal exigé : la phrase de passe se tape au clavier)"

# shellcheck source=deploy/lire-env.sh
. deploy/lire-env.sh
lire_env deploy/.env 0 || die "deploy/.env refusé (voir ci-dessus)"
# shellcheck source=deploy/verrous.sh
. deploy/verrous.sh
racine=${SHH_DATA_ROOT:-/srv/shhdrop}
nom=shhdrop

# audit_muet_note : alerte audit-muet en cours (date d'envoi ou début audit-muet-depuis), dans
# l'état d'alerte.sh ou dans son dossier de secours en mémoire (SHH_ALERTE_ETAT_SECOURS, disque
# plein, A6).
audit_muet_note() {
	local d
	for d in "${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}" "${SHH_ALERTE_ETAT_SECOURS:-/run/shhdrop-alerte}"; do
		if [ -f "$d/audit-muet" ] || [ -f "$d/audit-muet-depuis" ]; then return 0; fi
	done
	return 1
}
# auditd_tourne : 0 si auditd tourne (pid non nul) : une alerte audit-muet qui attendait ce
# redémarrage est alors périmée (alerte.sh la réévalue à son passage).
auditd_tourne() { auditctl -s 2>/dev/null | awk '$1 == "pid" && $2 ~ /^[1-9][0-9]*$/ {ok = 1} END {exit !ok}'; }
# verrou_signaux : une ligne « dur <raison> » (compromission notée, piège ouvert) ou « doux
# <raison> » (audit-muet avec auditd arrêté ; drapeau d'envoi ou début audit-muet-depuis, écrit
# par alerte.sh même si l'e-mail n'est pas parti, I6) par signal en cours (A3).
verrou_signaux() {
	local etat_alerte=${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}
	# Le drapeau du disque système ($etat_alerte/compromission, écrit par urgence.sh à chaque
	# compromission notée) fait le verrou : ici, avant le montage, $racine/urgence/compromission
	# (sur le volume chiffré) n'est lisible que si le volume est déjà ouvert (M7).
	if [ -f "$etat_alerte/compromission" ] || [ -f "$racine/urgence/compromission" ]; then
		echo "dur compromission présumée notée (urgence.sh integrite)"
	fi
	if [ -f "$etat_alerte/piege" ] || [ -f "$etat_alerte/piege-ouvertures" ]; then echo "dur piège ouvert (alerte des pièges)"; fi
	if audit_muet_note && ! auditd_tourne; then echo "doux alerte « enregistrement des commandes arrêté » en cours"; fi
	return 0
}

# 0. Verrou de compromission, avant d'ouvrir quoi que ce soit. (Aucune saisie ici : la seule
#    saisie de ce script est la phrase, tapée dans cryptsetup ; taper la phrase vaut « oui » pour
#    une alerte en cours, le site restant coupé.)
signaux=$(verrou_signaux)
durs=$(printf '%s\n' "$signaux" | sed -n 's/^dur //p')
doux=$(printf '%s\n' "$signaux" | sed -n 's/^doux //p')
if [ -n "$durs" ]; then
	if [ "$force" = 1 ]; then
		printf '!! ATTENTION : %s\n' "$durs"
		echo "!! --force : déverrouillage quand même. Seulement sur une machine neuve, réinstallée (README §6), jamais sur la machine compromise."
	else
		printf 'Refusé : %s\n' "$durs"
		echo "La machine est à traiter comme compromise : le volume n'est pas ouvert."
		echo "Suite : sudo $PWD/deploy/urgence.sh integrite (puis README §6)."
		exit 2
	fi
fi
if [ -n "$doux" ]; then
	printf '!! ATTENTION : %s\n' "$doux"
	echo "!! Si ce n'est pas toi, ne tape pas la phrase (Ctrl-C) : sudo $PWD/deploy/urgence.sh integrite"
	echo "!! Le volume s'ouvrira, le site restera coupé (urgence.sh remettre, quand tu le décides)."
fi
uuid=${SHH_VOLUME_UUID:-}
if [ -z "$uuid" ]; then
	mapfile -t luks < <(blkid -t TYPE=crypto_LUKS -o value -s UUID 2>/dev/null || true)
	[ "${#luks[@]}" -eq 1 ] ||
		die "${#luks[@]} volumes LUKS trouvés : poser SHH_VOLUME_UUID=<UUID> dans deploy/.env (sudo blkid -t TYPE=crypto_LUKS)"
	uuid=${luks[0]}
	printf 'Volume LUKS trouvé : UUID %s. À noter dans deploy/.env : SHH_VOLUME_UUID=%s\n' "$uuid" "$uuid"
fi
[[ $uuid =~ ^[0-9a-fA-F-]{8,64}$ ]] || die "SHH_VOLUME_UUID invalide"
dev=/dev/disk/by-uuid/$uuid
[ -b "$dev" ] || die "aucun disque d'UUID $uuid (sudo blkid -t TYPE=crypto_LUKS)"

# 1. Ouvrir le volume (cryptsetup demande la phrase, saisie masquée).
if [ -b "/dev/mapper/$nom" ]; then
	echo "1. Volume déjà ouvert."
else
	echo "1. Ouverture du volume : tape la phrase de passe (rien ne s'affiche), puis Entrée."
	cryptsetup open "$dev" "$nom" || die "volume non ouvert (phrase refusée ?) ; relancer sudo deploy/deverrouiller.sh"
fi

# 2. Monter avec les options exigées par deploy.sh (noatime) et le durcissement du README.
if mountpoint -q "$racine"; then
	echo "2. $racine déjà monté."
else
	install -d -m 0755 "$racine"
	mount -o noatime,nodev,nosuid,noexec "/dev/mapper/$nom" "$racine" || die "montage de $racine impossible"
	echo "2. $racine monté (noatime,nodev,nosuid,noexec)."
fi

# 2 bis. Enregistrement des commandes (auditd, conception 2026-12-08 §8 bis) : maintenant que le
#        volume est monté, surveillance de ses secrets puis verrou des règles (-e 2), depuis
#        /etc/audit/shhdrop-volume.rules (posé par installer-surveillance.sh). Déjà verrouillées :
#        rien. Échec : dit, sans arrêter la remise en service (alerte.sh envoie l'URGENT).
#        auditctl en échec (une règle refusée, « -c » continue) : chaque surveillance du volume est
#        cherchée dans « auditctl -l » ; absente : dit, et marque de ce démarrage (boot_id) pour
#        l'URGENT d'alerte.sh. Jamais d'arrêt du script (set -e) : la remise en service suit.
audit_volume=/etc/audit/shhdrop-volume.rules
audit_marque=/var/lib/shhdrop-audit/sans-volume
boot_id_fichier=/proc/sys/kernel/random/boot_id
verrouiller_audit() {
	local e rc=0 w manque=0 l ws=()
	[ -f "$audit_volume" ] || return 0
	e=$(auditctl -s 2>/dev/null | awk '$1 == "enabled" {print $2; exit}') || e=""
	if [ "$e" = 2 ]; then
		echo "2 bis. Enregistrement des commandes déjà verrouillé."
		return 0
	fi
	auditctl -R "$audit_volume" >/dev/null 2>&1 || rc=$?
	e=$(auditctl -s 2>/dev/null | awk '$1 == "enabled" {print $2; exit}') || e=""
	if [ "$e" != 2 ]; then
		echo "2 bis. ATTENTION : enregistrement des commandes NON verrouillé (sudo auditctl -s ; sudo deploy/installer-surveillance.sh)." >&2
		return 0
	fi
	if [ "$rc" != 0 ]; then
		l=$(auditctl -l 2>/dev/null) || l=""
		mapfile -t ws < <(awk '$1 == "-w" {print $2}' "$audit_volume" 2>/dev/null || true)
		for w in "${ws[@]}"; do
			grep -qE -- "(-w |dir=|path=)${w%/}/?( |$)" < <(printf '%s\n' "$l") || manque=1
		done
	fi
	if [ "$manque" = 1 ]; then
		echo "2 bis. ATTENTION : enregistrement des commandes verrouillé SANS la surveillance des secrets du volume (sudo auditctl -l) ; corrigé au prochain redémarrage. L'alerte le signale." >&2
		{ mkdir -p "${audit_marque%/*}" && cat "$boot_id_fichier" >"$audit_marque"; } 2>/dev/null || true
	else
		rm -f -- "$audit_marque"
		echo "2 bis. Enregistrement des commandes verrouillé (secrets du volume compris)."
	fi
}
verrouiller_audit

# site_garde_coupe : 0 si le site doit rester coupé : coupé volontairement (urgence.sh couper),
# compromission présumée notée (urgence.sh integrite), piège ouvert, alerte audit-muet en
# cours, auditd arrêté (même après un « oui » ou --force : le volume s'ouvre pour l'enquête, le
# site ne repart que par urgence.sh remettre, qui a son propre verrou).
site_garde_coupe() {
	local etat_alerte=${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte} f
	for f in couper-volontaire compromission piege piege-ouvertures; do
		[ ! -f "$etat_alerte/$f" ] || return 0
	done
	# audit-muet : périmé si auditd tourne de nouveau (ce redémarrage l'a relancé).
	if audit_muet_note && ! auditd_tourne; then return 0; fi
	[ -f "$racine/urgence/compromission" ]
}

# copie_en_avance <dépôt> <fichier du commit installé> : code 0, et « <HEAD> <installé> », si la
# copie du dépôt n'est pas sur le commit installé (verrou V2 ; à défaut deploy/.release.commit).
# Remettre alors en service relancerait l'image installée avec la configuration (compose.yaml,
# deploy.sh, droits des secrets) d'une autre version : le 8 décembre, la copie avancée à la 1.0.4
# par un maj.sh arrêté a relancé l'image 1.0.2 en boucle, site coupé. Commit installé inconnu ou
# HEAD illisible : code 1, deploy.sh tranche (ses verrous).
copie_en_avance() {
	local depot=$1 f=$2 inst head
	inst=$(cat -- "$f" 2>/dev/null || true)
	commit_valide "$inst" || inst=$(cat -- "$depot/deploy/.release.commit" 2>/dev/null || true)
	commit_valide "$inst" || return 1
	head=$(git_sur "$depot" /dev/null rev-parse --verify --quiet HEAD 2>/dev/null) || return 1
	commit_valide "$head" && [ "$head" != "$inst" ] || return 1
	printf '%s %s\n' "$head" "$inst"
}

# 3. Remettre la version en service (provenance et verrous revérifiés par deploy.sh), sauf site
#    coupé exprès, compromission présumée notée ou alerte en cours.
if site_garde_coupe; then
	echo "3. Site NON remis en service : il a été coupé volontairement, ou une compromission présumée ou une alerte est notée (urgence.sh)."
	echo "   Pour le remettre, quand tu le décides : sudo $PWD/deploy/urgence.sh remettre"
	exit 0
fi
[ -f deploy/.release ] || die "deploy/.release absent : aucune version installée (README §2)"
if avance=$(copie_en_avance "$PWD" "$VERROUS_COMMIT_INSTALLE"); then
	tete=${avance% *} inst=${avance#* }
	etiquette=$(git_sur "$PWD" /dev/null describe --tags --exact-match "$tete" 2>/dev/null | sans_controle || true)
	echo "3. Site NON remis en service : la copie du dépôt est sur le commit $tete${etiquette:+ ($etiquette)}," >&2
	echo "   pas sur le commit installé $inst (version $(sans_controle <deploy/.release.version 2>/dev/null || echo '?'))." >&2
	echo "   Relancer l'image installée avec la configuration d'une autre version la casserait." >&2
	if [[ $(cat deploy/.release) == preprod:* ]]; then
		echo "   Installe la version de la copie : sudo $PWD/deploy/preprod.sh $tete (README §15)" >&2
	elif [[ $etiquette =~ ^web-v([0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
		echo "   Installe la version de la copie : sudo $PWD/deploy/maj.sh ${BASH_REMATCH[1]} $tete" >&2
	else
		echo "   Installe la version de la copie : sudo $PWD/deploy/maj.sh <x.y.z> $tete (README §3.6)" >&2
	fi
	echo "   ou remets la copie sur le commit installé, puis relance : sudo git -C $PWD reset --hard $inst && sudo $PWD/deploy/deverrouiller.sh" >&2
	exit 1
fi
rel=$(cat deploy/.release)
echo "3. Remise en service de la version installée."
if [[ $rel == preprod:* ]]; then
	[ -f deploy/.release.commit ] || die "deploy/.release.commit absent (préproduction, README §15)"
	deploy/preprod.sh "$(cat deploy/.release.commit)"
else
	deploy/deploy.sh "$rel"
fi

# 4. État : maintenance « faite », conteneurs en bonne santé, certificat.
echo "4. État de la machine :"
deploy/etat.sh
