#!/usr/bin/env bash
# Après un redémarrage : déverrouille le volume chiffré, le monte avec les bonnes options, remet la
# version en service et affiche l'état (README §5).
#
#   sudo deploy/deverrouiller.sh [--force]
#
# Verrou de compromission (conception 2026-12-08), avant d'ouvrir le volume : compromission notée ou
# piège ouvert : refus, code 2, suite « urgence.sh integrite » ; --force passe avec un avertissement
# (machine réinstallée seulement). Alerte audit-muet en cours : avertissement, sans saisie en plus
# (test-outils.sh l'exige). Le site reste coupé pour tous ces signaux (urgence.sh remettre).
#
# À lancer dans TA fenêtre SSH, jamais dans une session partagée ni par un outil : cryptsetup demande
# lui-même la phrase, en saisie masquée ; ce script ne la lit ni ne la passe à personne. Sans
# terminal, il refuse.
#
# Volume retrouvé par son UUID (/dev/sdb peut changer) : SHH_VOLUME_UUID, sinon le seul volume LUKS
# (UUID affiché, à noter dans deploy/.env). Montage : noatime,nodev,nosuid,noexec. Idempotent.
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

# audit_muet_note : alerte audit-muet en cours, dans l'état d'alerte.sh ou son dossier de secours
# (disque plein).
audit_muet_note() {
	local d
	for d in "${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}" "${SHH_ALERTE_ETAT_SECOURS:-/run/shhdrop-alerte}"; do
		if [ -f "$d/audit-muet" ] || [ -f "$d/audit-muet-depuis" ]; then return 0; fi
	done
	return 1
}
# auditd_tourne : 0 si auditd tourne : une alerte audit-muet en attente de redémarrage est périmée.
auditd_tourne() { auditctl -s 2>/dev/null | awk '$1 == "pid" && $2 ~ /^[1-9][0-9]*$/ {ok = 1} END {exit !ok}'; }
# verrou_signaux : « dur <raison> » (compromission, piège) ou « doux <raison> » (audit-muet avec
# auditd arrêté) par signal en cours.
verrou_signaux() {
	local etat_alerte=${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}
	# Le drapeau du disque système fait le verrou : $racine/urgence n'est lisible que volume ouvert.
	if [ -f "$etat_alerte/compromission" ] || [ -f "$racine/urgence/compromission" ]; then
		echo "dur compromission présumée notée (urgence.sh integrite)"
	fi
	if [ -f "$etat_alerte/piege" ] || [ -f "$etat_alerte/piege-ouvertures" ]; then echo "dur piège ouvert (alerte des pièges)"; fi
	if audit_muet_note && ! auditd_tourne; then echo "doux alerte « enregistrement des commandes arrêté » en cours"; fi
	return 0
}

# 0. Verrou de compromission, avant d'ouvrir. La seule saisie du script est la phrase, qui vaut
#    « oui » pour une alerte en cours, le site restant coupé.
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

# 2 bis. auditd (conception 2026-12-08 §8 bis) : surveillance des secrets du volume puis verrou des
#        règles (-e 2), depuis shhdrop-volume.rules. Échec ou surveillance absente de « auditctl -l » :
#        dit, marque du démarrage (boot_id) pour l'URGENT d'alerte.sh, sans arrêter le script.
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

# site_garde_coupe : 0 si le site doit rester coupé : coupé exprès, compromission notée, piège
# ouvert, audit-muet ou auditd arrêté (même après « oui » ou --force : seul urgence.sh remettre
# relance).
site_garde_coupe() {
	local etat_alerte=${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte} f
	for f in couper-volontaire compromission piege piege-ouvertures; do
		[ ! -f "$etat_alerte/$f" ] || return 0
	done
	# audit-muet : périmé si auditd tourne de nouveau.
	if audit_muet_note && ! auditd_tourne; then return 0; fi
	[ -f "$racine/urgence/compromission" ]
}

# copie_en_avance <dépôt> <fichier du commit installé> : 0 et « <HEAD> <installé> » si la copie n'est
# pas sur le commit installé : remettre en service lancerait l'image installée avec la configuration
# d'une autre version (boucle de redémarrage). Commit inconnu : 1, deploy.sh tranche.
copie_en_avance() {
	local depot=$1 f=$2 inst head
	inst=$(cat -- "$f" 2>/dev/null || true)
	commit_valide "$inst" || inst=$(cat -- "$depot/deploy/.release.commit" 2>/dev/null || true)
	commit_valide "$inst" || return 1
	head=$(git_sur "$depot" /dev/null rev-parse --verify --quiet HEAD 2>/dev/null) || return 1
	commit_valide "$head" && [ "$head" != "$inst" ] || return 1
	printf '%s %s\n' "$head" "$inst"
}

# 3. Remettre en service (deploy.sh revérifie), sauf si le site doit rester coupé.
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
