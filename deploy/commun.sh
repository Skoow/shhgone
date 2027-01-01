#!/usr/bin/env bash
# shellcheck disable=SC2154,SC2034 # here, args, relance : posées par deploy.sh et preprod.sh ; prev* : lues par deploy.sh
# Partie commune de deploy.sh (Release signée) et de preprod.sh (préproduction, README §15) :
# réglages de deploy/.env, verrous V1 et V2, contrôles de la machine, démarrage, contrôle de santé,
# retour arrière. Chargé par ces deux scripts, depuis leur dossier, après qu'ils ont posé :
#   here     dossier du script (deploy/ de la copie du dépôt ; le script s'y est placé)
#   args     ses arguments, pour relancer le script du commit vérifié (verrous)
#   relance  nom du script à relancer (deploy.sh ou preprod.sh)
# Aucune option, variable ni commande ici ne saute un verrou ou un contrôle.
#
# État (deploy/.release et voisins, README §3) : « sha256:<64> » pour une image de Release
# (ghcr.io/skoow/shhgone@sha256:…, provenance vérifiée par deploy.sh), « preprod:<commit> » pour
# une image construite sur le serveur par preprod.sh (étiquette locale shhdrop-preprod:<commit>,
# sans signature : compromis de la préproduction, README §15).

# shellcheck source=deploy/journaux.sh
. ./journaux.sh
# Résultat de chaque mise en service noté dans entretien.json (D42-71).
# shellcheck source=deploy/entretien.sh
. ./entretien.sh

die() {
	printf 'erreur: %s\n' "$1" >&2
	exit "${2:-1}"
}

# jeton_preprod (posée par l'appelant, lue avant deploy/.env) : « lire » (défaut) : jeton exigé dès
# maintenant ; « installer » (deploy.sh, preprod.sh) : s'il manque, preflight le tire, après les
# verrous ; « sans » (outils qui ne joignent pas le site : secret.sh, etat.sh, admin-lien.sh).
mode_jeton=${jeton_preprod:-lire}
case $mode_jeton in lire | installer | sans) ;; *) die "jeton_preprod : « $mode_jeton » inconnu" ;; esac

[ -f .env ] || die "deploy/.env absent (copier deploy/env.example et l'adapter)"
# Lu en NOM=valeur, jamais exécuté ; refusé s'il n'est pas à root ou modifiable par d'autres
# (lire-env.sh). Toutes ses variables sont exportées.
# shellcheck source=deploy/lire-env.sh
. ./lire-env.sh
lire_env ./.env 1 || die "deploy/.env refusé (voir ci-dessus)"
: "${SHH_DOMAIN:?SHH_DOMAIN manquant dans deploy/.env}"
: "${SHH_DATA_ROOT:?SHH_DATA_ROOT manquant dans deploy/.env}"
# Après deploy/.env : ces constantes (dépôt, identité, image, cosign épinglé) sont en lecture seule
# et l'emportent sur toute variable du même nom venue de deploy/.env.
# shellcheck source=deploy/provenance.sh
. ./provenance.sh
# Image : ghcr.io/skoow/shhgone seulement (publiée et signée par release.yml, README §3.2) ;
# SHH_IMAGE_REPO, s'il reste dans deploy/.env, doit valoir exactement cela.
SHH_IMAGE_REPO=${SHH_IMAGE_REPO:-$PROVENANCE_IMAGE}
depot_image_valide "$SHH_IMAGE_REPO" || exit 1
# shellcheck source=deploy/verrous.sh
. ./verrous.sh
# shellcheck source=deploy/fichiers-secrets.sh
. ./fichiers-secrets.sh
# shellcheck source=deploy/bases.sh
. ./bases.sh
# Copie du dépôt vérifiée par les verrous : celle de ce script (Caddyfile, compose.yaml et
# verify-site.mjs utilisés par l'installation), jamais une autre.
depot=$(cd "$here/.." && pwd)
# Autorités pour le contrôle TLS. Changé seulement par les essais (autorité interne de Caddy).
ca=${SHH_CHECK_CA:-/etc/ssl/certs/ca-certificates.crt}

cur=$(cat .release 2>/dev/null || true)
prev=$(cat .release.prev 2>/dev/null || true)
cur_v=$(cat .release.version 2>/dev/null || true)
prev_v=$(cat .release.prev.version 2>/dev/null || true)
cur_c=$(cat .release.commit 2>/dev/null || true)
prev_c=$(cat .release.prev.commit 2>/dev/null || true)
# valid : image de Release (empreinte). etat_valide : Release ou préproduction.
valid() { [[ $1 =~ ^sha256:[0-9a-f]{64}$ ]]; }
etat_valide() { valid "$1" || [[ $1 =~ ^preprod:[0-9a-f]{40}$ ]]; }
secrets=$SHH_DATA_ROOT/secrets
# fichiers_de <état> : dossier de compose.yaml, Caddyfile et maintenance.html de l'image de cet état.
# Version en service ou précédente dont le commit n'est pas celui de la copie (mise à jour ratée,
# retour arrière) : ses propres fichiers, tirés de son commit, car ceux d'une version plus récente ne
# la démarrent pas toujours. neuf : état en cours d'installation, toujours avec les fichiers de la
# copie.
neuf=""
fichiers_de() {
	local c="" d f
	case $1 in
	"$neuf") ;;
	"$cur") c=$cur_c ;;
	"$prev") c=$prev_c ;;
	esac
	if ! commit_valide "$c" || [ "$c" = "$(git_sur "$depot" "$VERROUS_SIGNATAIRES" rev-parse HEAD 2>/dev/null)" ]; then
		printf '%s' "$here"
		return 0
	fi
	d=$here/.retour/$c
	if [ ! -d "$d" ]; then
		rm -rf -- "$d.tmp" && mkdir -p -- "$d.tmp" || return 1
		for f in compose.yaml Caddyfile maintenance.html; do
			git_sur "$depot" "$VERROUS_SIGNATAIRES" show "$c:deploy/$f" >"$d.tmp/$f" || return 1
		done
		mv -T -- "$d.tmp" "$d" || return 1
	fi
	printf '%s' "$d"
}
# ref_image <état> : référence Docker de l'image d'un état.
ref_image() {
	case $1 in
	sha256:*) printf '%s@%s' "$SHH_IMAGE_REPO" "$1" ;;
	preprod:*) printf 'shhdrop-preprod:%s' "${1#preprod:}" ;;
	*) return 1 ;;
	esac
}

# Préproduction (README §15) : SHH_PREPROD=1 met la barrière du Caddyfile (le public ne voit que la
# maintenance). Échec fermé : sans jeton bien réglé, rien ne démarre. Le jeton ne vient jamais de
# deploy/.env : seulement du fichier root 0600 de /etc/shhdrop, donné à Caddy par son environnement.
preprod=${SHH_PREPROD:-0}
[ "$preprod" = 0 ] || [ "$preprod" = 1 ] || die "SHH_PREPROD doit valoir 0 ou 1 (deploy/.env, README §15)"
[ -z "${SHH_PREPROD_JETON+x}" ] || die "deploy/.env : SHH_PREPROD_JETON n'a rien à y faire (le jeton est dans $PREPROD_JETON_FICHIER, README §15) : l'ôter"
SHH_PREPROD_JETON=""
if [ "$preprod" = 1 ] && [ "$mode_jeton" != sans ]; then
	if [ "$mode_jeton" = installer ] && [ ! -e "$PREPROD_JETON_FICHIER" ] && [ ! -L "$PREPROD_JETON_FICHIER" ]; then
		: # absent : tiré par preflight (secrets_auto), après les verrous ; rien ne démarre avant
	else
		SHH_PREPROD_JETON=$(lire_jeton_preprod "$PREPROD_JETON_FICHIER" 0) ||
			die "SHH_PREPROD=1 : jeton de préproduction illisible ($PREPROD_JETON_FICHIER, README §15) : rien ne démarre sans lui"
	fi
fi
SHH_PREPROD=$preprod
export SHH_PREPROD SHH_PREPROD_JETON

# Compte par passkey (README §12) : activé seulement par compose.yaml (SHH_COMPTES: "1", fichier
# relu et commité), jamais par deploy/.env. Aucun relais : le compte n'a aucune sortie.
[ "$(grep -cE '^ +SHH_COMPTES:' compose.yaml)" = 1 ] ||
	die "compose.yaml : une seule ligne SHH_COMPTES attendue"
comptes=$(sed -nE 's/^ +SHH_COMPTES: "([01])"$/\1/p' compose.yaml)
[ "$comptes" = 0 ] || [ "$comptes" = 1 ] || die "compose.yaml : SHH_COMPTES doit valoir \"0\" ou \"1\""
# rp.id des passkeys = hôte de SHH_ORIGIN (https://SHH_DOMAIN) : définitif, le changer rend
# toutes les passkeys inutilisables (conception du compte par passkey).
if [ "$comptes" = 1 ] && [ "$SHH_DOMAIN" != shhgone.com ]; then
	die "compte activé : SHH_DOMAIN doit valoir shhgone.com (identifiant des passkeys, définitif ; README §12)"
fi
profils=

# Appels (README §14) : activés par défaut. Le relais TURN est dans notre image (profil « appels ») ;
# son secret, partagé avec le serveur, est tiré ici à la première installation et gardé sur le
# volume chiffré. SHH_APPELS=0 : relais arrêté, aucune route d'appel.
appels=${SHH_APPELS:-1}
[ "$appels" = 0 ] || [ "$appels" = 1 ] || die "SHH_APPELS doit valoir 0 ou 1 (deploy/.env)"
SHH_TURN_URLS="" SHH_TURN_SECRET_FILE=""
if [ "$appels" = 1 ]; then
	profils=${profils:+$profils,}appels
	SHH_TURN_URLS="turn:$SHH_DOMAIN:3478?transport=udp,turn:$SHH_DOMAIN:3478?transport=tcp"
	SHH_TURN_SECRET_FILE=/run/secrets/shh_turn_secret
fi
export SHH_TURN_URLS SHH_TURN_SECRET_FILE

# secrets_auto : tire les secrets manquants que la machine peut tirer seule (jamais affichés ni
# écrasés, droits exacts). Appelé par preflight seulement : volume monté, secrets/ contrôlé, après
# les verrous.
secrets_auto() {
	local cle=$secrets/shh_comptes_cle
	if [ "$comptes" = 1 ]; then
				# Clé du serveur du compte (README §12.2) : tirée seulement sans aucun compte. Une base
				# sans sa clé est une restauration incomplète : en tirer une autre perdrait l'unicité des
				# pseudos sans rien dire.
		if [ ! -e "$cle" ] && [ ! -L "$cle" ] && [ -e "$SHH_DATA_ROOT/data/comptes.db" ]; then
			die "$cle absente, mais $SHH_DATA_ROOT/data/comptes.db existe : remettre la clé depuis sa copie hors ligne (base64 -d, README §12.2), jamais en tirer une autre"
		fi
		tirer_secret "$cle" 65532:65532 400 octets32 "compte : clé du serveur" ||
			die "$cle absent ou mal réglé : fichier du compte 65532, droits 0400 (README §12)"
		if [ "$secret_cree" = 1 ]; then
			echo "  à faire une fois : une copie hors ligne de cette clé, dans votre propre fenêtre SSH (README §12.2)"
		fi
	fi
	if [ "$appels" = 1 ]; then
				# Lu par le serveur (65532) et par le relais (65533, groupe 65532) : 0440. Un fichier en
				# 0400 est ouvert au groupe sans toucher à sa valeur.
		if [ -f "$secrets/shh_turn_secret" ] && [ ! -L "$secrets/shh_turn_secret" ] &&
			[ "$(stat -c '%u:%g %a' -- "$secrets/shh_turn_secret")" = "65532:65532 400" ]; then
			chmod 0440 -- "$secrets/shh_turn_secret" || die "$secrets/shh_turn_secret : chmod 0440 impossible"
		fi
		tirer_secret "$secrets/shh_turn_secret" 65532:65532 440 hex24 "appels : secret du relais" ||
			die "$secrets/shh_turn_secret mal réglé : fichier du compte 65532, groupe 65532, droits 0440 (README §14)"
	fi
	if [ "$preprod" = 1 ]; then
		if [ -n "$SHH_PREPROD_JETON" ]; then
			# Déjà lu et contrôlé au chargement (lire_jeton_preprod : 0600 ou 0400).
			secret_cree=0
			echo "préproduction : jeton d'accès : présent"
		else
			tirer_secret "$PREPROD_JETON_FICHIER" 0:0 600 hex32 "préproduction : jeton d'accès" ||
				die "jeton de préproduction : $PREPROD_JETON_FICHIER mal réglé (README §15)"
			SHH_PREPROD_JETON=$(lire_jeton_preprod "$PREPROD_JETON_FICHIER" 0) ||
				die "SHH_PREPROD=1 : jeton de préproduction illisible ($PREPROD_JETON_FICHIER, README §15) : rien ne démarre sans lui"
			export SHH_PREPROD_JETON
		fi
		if [ "$secret_cree" = 1 ]; then
			echo "  lien d'accès : sudo deploy/lien-acces.sh, dans votre propre fenêtre SSH (README §15)"
		fi
	fi
}

# commande_reinstallation : la commande qui réinstalle la version en service (prise en compte
# d'un secret ou d'un réglage) ; vide si aucune version n'est installée.
commande_reinstallation() {
	case $cur in
	preprod:*) printf 'sudo deploy/preprod.sh %s' "${cur#preprod:}" ;;
	sha256:*) printf 'sudo deploy/deploy.sh %s' "$cur" ;;
	esac
}

# adresse_relais : IPv4 où interroger le relais (STUN) : SHH_TURN_IP, sinon l'adresse source de la
# route par défaut (celle qu'annonce le relais, deploy/shhcheck/turn.go). Jamais 127.0.0.1 : le
# pare-feu du relais interdit au compte 65533 tout envoi vers la boucle locale, le contrôle
# échouerait toujours. Rien trouvé : vide.
adresse_relais() {
	local a=${SHH_TURN_IP:-} l
	if [[ $a =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; then
		l=$(ip -4 -o addr show 2>/dev/null || true)
		if [[ $'\n'$l =~ [[:space:]]inet[[:space:]]${a//./\\.}/ ]]; then
			printf '%s\n' "$a"
			return 0
		fi
	fi
	a=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | sed -n 1p) || a=
	[[ $a =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] && [[ $a != 127.* ]] || return 0
	printf '%s\n' "$a"
}

# ports_turn : ports du relais ouverts dans le pare-feu de la machine. ufw actif : les règles
# manquantes sont ajoutées (et dites) ; autre pare-feu : un avertissement avec les ports.
ports_turn() {
	[ "$appels" = 1 ] || return 0
	local r res
		# Plage relayée réservée (gardée par /etc/sysctl.d) : sinon Linux y prendrait des ports
		# éphémères et le relais ne pourrait pas les allouer.
	res=$(sysctl -n net.ipv4.ip_local_reserved_ports 2>/dev/null) || res=
	if [[ ",$res," != *,49160-49999,* ]]; then
		r=49160-49999
		[ -z "$res" ] || r="$res,49160-49999"
		if printf '# Shhdrop (deploy/commun.sh, ports_turn) : plage du relais d'"'"'appel.\nnet.ipv4.ip_local_reserved_ports = %s\n' "$r" \
			>/etc/sysctl.d/60-shhdrop-relais.conf && sysctl -q -p /etc/sysctl.d/60-shhdrop-relais.conf; then
			echo "appels : ports 49160 à 49999 réservés au relais (net.ipv4.ip_local_reserved_ports)"
		else
			echo "AVERTISSEMENT : net.ipv4.ip_local_reserved_ports non posé ; le relais peut manquer de ports (README §14)" >&2
		fi
	fi
	if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q '^Status: active'; then
		for r in 3478/udp 3478/tcp 49160:49999/udp; do
			if ! ufw status 2>/dev/null | grep -qE "^${r}[[:space:]]+ALLOW"; then
				if ufw allow "$r" >/dev/null; then
					echo "appels : pare-feu ouvert pour $r (relais TURN)"
				else
					echo "AVERTISSEMENT : ufw n'a pas ouvert $r : le relais d'appel peut être injoignable (sudo ufw allow $r)" >&2
				fi
			fi
		done
	else
		echo "appels : si un pare-feu filtre la machine, ouvrir 3478 (UDP et TCP) et 49160 à 49999 (UDP) pour le relais (README §14)."
	fi
}

# pare_feu_relais : le relais d'appel (compte 65533, réseau de la machine) ne joint ni la boucle
# locale ni les réseaux de Docker (172.16.0.0/12) : compromis, il ne peut pas parler au serveur comme
# Caddy et choisir l'adresse IP vue. Règles nftables (relais-pare-feu.nft) posées avant Docker à
# chaque démarrage. Bloquant : sans elles, le relais ne démarre pas.
pare_feu_relais() {
	[ "$appels" = 1 ] || return 0
	local nft=${SHH_PF_NFT:-nft}
	command -v "$nft" >/dev/null 2>&1 ||
		die "appels : nft absent (paquet nftables) ; il isole le relais d'appel (README §14)"
	poser_pare_feu shhdrop-relais-pare-feu.service
	controle_pare_feu_relais "$("$nft" -n list table inet shhdrop_relais 2>/dev/null)" ||
		die "appels : règles nftables du relais absentes après shhdrop-relais-pare-feu.service (README §14)"
	echo "appels : relais isolé (compte 65533, ni boucle locale ni réseaux de Docker)"
}

# pare_feu_debit : plafonds réseau par adresse devant Caddy (debit-pare-feu.nft, README §1), posés
# à chaque démarrage. Bloquant.
pare_feu_debit() {
	local nft=${SHH_PF_NFT:-nft}
	command -v "$nft" >/dev/null 2>&1 ||
		die "nft absent (paquet nftables) ; il pose les plafonds réseau par adresse (README §1)"
	poser_pare_feu shhdrop-debit-pare-feu.service
	"$nft" list table inet shhdrop_debit >/dev/null 2>&1 ||
		die "plafonds réseau par adresse absents après shhdrop-debit-pare-feu.service (README §1)"
	echo "pare-feu : plafonds réseau par adresse posés (443, connexions ouvertes et nouvelles)"
}

# poser_pare_feu <unité> : unité de deploy/systemd posée dans /etc/systemd/system (chemin de la
# copie du dépôt), activée et relancée.
poser_pare_feu() {
	local u=$1 f neuf r=${SHH_PF_RACINE:-} sc=${SHH_PF_SYSTEMCTL:-systemctl}
	neuf=$(sed "s#/opt/shhdrop/#$(cd "$here/.." && pwd)/#g" "$here/systemd/$u") || die "deploy/systemd/$u illisible"
	f=$r/etc/systemd/system/$u
	if [ "$(cat "$f" 2>/dev/null)" != "$neuf" ]; then
		if ! { mkdir -p "${f%/*}" && printf '%s\n' "$neuf" >"$f.neuf" && chmod 0644 "$f.neuf" && mv -f "$f.neuf" "$f"; }; then
			die "$f : écriture impossible"
		fi
		"$sc" daemon-reload || die "systemctl daemon-reload"
	fi
	"$sc" enable "$u" >/dev/null 2>&1 || die "$u ne s'active pas"
	"$sc" restart "$u" || die "$u a échoué (règles nftables)"
}

# controle_pare_feu_relais <sortie de « nft -n list table inet shhdrop_relais »> : vrai si les deux
# refus du compte 65533 y sont (IPv4 et IPv6).
controle_pare_feu_relais() {
	grep -qE 'skuid 65533 ip daddr \{ 127\.0\.0\.0/8, 172\.16\.0\.0/12 \} drop' <<<"$1" &&
		grep -qE 'skuid 65533 ip6 daddr ::1 drop' <<<"$1"
}

# dc <état> <arguments de docker compose…>
# « -f compose.yaml » explicite et COMPOSE_PROFILES posé ici : sinon un compose.override.yaml,
# COMPOSE_FILE ou COMPOSE_PROFILES (deploy/.env) changeraient le serveur sans rien dire. Les
# empreintes du Caddyfile et de la page de maintenance, en étiquette, font recréer Caddy si l'un
# change (un fichier monté seul garde l'ancien contenu après un git merge).
# ressources_machine : limites des conteneurs tirées de la machine (D42-51), relues à chaque
# lancement de docker compose ; Docker les garde aux redémarrages.
#   serveur : mémoire = 1/4 de la machine (1 Gio à 16 Gio), GOMEMLIMIT = 90 % de cette mémoire
#             (le serveur en tire ses places, README §11), processeurs = tous sauf un ;
#   Caddy   : mémoire = 384 Mio + 3/8 de celle du serveur (3 Gio au plus), de quoi porter tous les
#             téléphones que le serveur accepte (≈ 100 Ko chacun), processeurs = la moitié (1 au moins).
# Le reste (sshd, déverrouillage du volume, cache disque, relais des appels) garde de la marge.
ressources_machine() {
	local kio n mem caddy
	kio=$(awk '/^MemTotal:/ {print $2}' /proc/meminfo)
	n=$(nproc)
	if ! [[ $kio =~ ^[0-9]+$ && $n =~ ^[0-9]+$ ]]; then
		die "mémoire ou processeurs de la machine illisibles"
	fi
	mem=$((kio / 1024 / 4))
	mem=$((mem < 1024 ? 1024 : mem > 16384 ? 16384 : mem))
	caddy=$((384 + mem * 3 / 8))
	caddy=$((caddy > 3072 ? 3072 : caddy))
	SHH_SERVEUR_MEM=${mem}m
	SHH_SERVEUR_GOMEM=$((mem * 9 / 10))MiB
	SHH_SERVEUR_CPUS=$((n > 1 ? n - 1 : 1))
	SHH_CADDY_MEM=${caddy}m
	SHH_CADDY_CPUS=$((n >= 2 ? n / 2 : 1))
	export SHH_SERVEUR_MEM SHH_SERVEUR_GOMEM SHH_SERVEUR_CPUS SHH_CADDY_MEM SHH_CADDY_CPUS
}

dc() {
	local image d
	image=$(ref_image "$1") || die "état d'image illisible : « $1 »"
	d=$(fichiers_de "$1") || die "compose.yaml et Caddyfile de « $1 » illisibles dans la copie du dépôt"
	shift
	ressources_machine
	SHH_CADDYFILE_SHA256=$(cat "$d/Caddyfile" "$d/maintenance.html" | sha256sum | cut -d' ' -f1) \
		COMPOSE_PROFILES="$profils" SHH_IMAGE="$image" docker compose -f "$d/compose.yaml" "$@"
}
need_current() { etat_valide "$cur" || die "aucune version installée (deploy/.release absent)"; }

# heure_exigee <image> <suite|retour> : les apps se fient à l'heure du serveur (D42-218). Horloge non
# synchronisée une minute de suite : nouvelle version refusée. Réinstallation ou retour arrière :
# dit seulement, un redémarrage d'urgence n'attend pas.
heure_exigee() {
	local s
	for s in 5 5 5 5 5 5 5 5 5 5 5 5 fin; do
		[ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" != yes ] || return 0
		if [ "$2" = retour ] || [ "$1" = "$cur" ]; then
			echo "AVERTISSEMENT : horloge du serveur non synchronisée (NTP) : les apps se fient à son heure ; sudo deploy/urgence.sh systeme" >&2
			return 0
		fi
		[ "$s" = fin ] || sleep "$s"
	done
	die "horloge du serveur non synchronisée (NTP) : les apps se fient à son heure ; sudo deploy/urgence.sh systeme, puis relance la même commande"
}

# Contrôles de la machine, bloquants (spec §15.1, §22).
preflight() {
	local opts src
	docker compose version >/dev/null 2>&1 || die "docker compose introuvable"
		# Copie des bases avant une mise à jour (bases.sh) : sqlite3 et setpriv, exigés avant
		# d'arrêter quoi que ce soit.
	if ! command -v sqlite3 >/dev/null 2>&1 || ! command -v setpriv >/dev/null 2>&1; then
		die "sqlite3 et setpriv exigés (copie des bases avant une mise à jour) : apt install sqlite3 util-linux (README §1)"
	fi
	mountpoint -q "$SHH_DATA_ROOT" ||
		die "$SHH_DATA_ROOT n'est pas un point de montage : volume chiffré non déverrouillé ?"
	opts=$(findmnt -no OPTIONS -T "$SHH_DATA_ROOT")
	[[ ",$opts," == *,noatime,* ]] ||
		die "$SHH_DATA_ROOT n'est pas monté avec noatime (options : $opts)"
	[ -d "$SHH_DATA_ROOT/data" ] && [ -d "$SHH_DATA_ROOT/caddy" ] ||
		die "$SHH_DATA_ROOT doit contenir data/ et caddy/ (compte 65532) : voir le README"
		# Caddy non root : son dossier lui appartient et la machine le laisse écouter sur 80 et 443.
	[ "$(stat -c '%u:%g %a' "$SHH_DATA_ROOT/caddy")" = "65532:65532 700" ] ||
		die "$SHH_DATA_ROOT/caddy doit appartenir à 65532:65532, mode 0700 (Caddy non root) : chown -R 65532:65532 $SHH_DATA_ROOT/caddy && chmod 0700 $SHH_DATA_ROOT/caddy"
	port=$(sysctl -n net.ipv4.ip_unprivileged_port_start 2>/dev/null || echo 1024)
	[ "$port" -le 80 ] ||
		die "net.ipv4.ip_unprivileged_port_start vaut $port : le poser à 80 (README §1, Caddy non root)"
	[ "$(wc -l </proc/swaps)" -le 1 ] ||
		die "mémoire d'échange active (swapon --show) : la désactiver (spec §22)"
	# Avertissements seulement (rien n'est refusé) : petite machine, tampons UDP de HTTP/3.
	local kio rmem
	kio=$(awk '/^MemTotal:/ {print $2}' /proc/meminfo)
	if [[ $kio =~ ^[0-9]+$ ]] && { [ "$kio" -lt 3800000 ] || [ "$(nproc)" -lt 2 ]; }; then
		printf 'attention : machine petite (%s Mio, %s processeurs) ; 4 Gio et 2 processeurs au moins conseillés\n' "$((kio / 1024))" "$(nproc)" >&2
	fi
	rmem=$(sysctl -n net.core.rmem_max 2>/dev/null || echo 0)
	if [[ $rmem =~ ^[0-9]+$ ]] && [ "$rmem" -lt 7500000 ]; then
		printf 'attention : net.core.rmem_max vaut %s : HTTP/3 bridé ; poser net.core.rmem_max et net.core.wmem_max à 7500000 (README §1)\n' "$rmem" >&2
	fi
		# Secrets du compte (README §12) : dossier exigé même compte désactivé, jamais créé par Docker.
	[ -d "$secrets" ] && [ ! -L "$secrets" ] && [ "$(stat -c '%u:%g %a' "$secrets")" = "0:65532 750" ] ||
		die "$secrets absent ou mal réglé : install -d -o root -g 65532 -m 0750 $secrets (README §12)"
	secrets_auto
		# deploy/.env avec la phrase, lisible par d'autres : remis en 0600 ici, après le contrôle
		# d'intégrité des verrous ; la base refaite à la fin prend ce changement.
	if [ "${env_phrase_lisible:-0}" = 1 ]; then
		chmod go-rwx .env && echo "deploy/.env remis en 0600 (il contient la phrase de reconnaissance)"
	fi
		# Dossier de l'état d'entretien (D42-71), monté en lecture seule : créé ici, pas par Docker.
	local ent=${SHH_ENTRETIEN_DIR:-/var/lib/shhdrop-entretien}
	if [ -L "$ent" ] || ! install -d -o root -g root -m 0755 "$ent"; then
		die "$ent : dossier impossible (install -d -o root -g root -m 0755 $ent)"
	fi
		# Demandes des boutons du tableau de bord (D42-72) : dossier du volume chiffré, monté en
		# écriture ; entretien-action.sh n'en lit que les noms. Lien ou autre propriétaire : refus.
	local dem=$SHH_DATA_ROOT/demandes
	if [ -L "$dem" ] || ! install -d -o root -g 65532 -m 0770 "$dem"; then
		die "$dem : dossier impossible (install -d -o root -g 65532 -m 0770 $dem)"
	fi
	if [ "$comptes" = 1 ]; then
		[ -f "$secrets/shh_comptes_cle" ] && [ ! -L "$secrets/shh_comptes_cle" ] &&
			[ "$(stat -c '%u %a' "$secrets/shh_comptes_cle")" = "65532 400" ] ||
			die "$secrets/shh_comptes_cle absent ou mal réglé : fichier du compte 65532, droits 0400 (README §12)"
		[ "$(stat -c %s "$secrets/shh_comptes_cle")" = 32 ] ||
			die "$secrets/shh_comptes_cle : 32 octets attendus (README §12)"
	fi
		# Surveillance de la machine (README, « Intégrité du serveur »), avant le contrôle des journaux
		# qui exige le minuteur de purge. Un échec est dit sans bloquer l'installation.
	"$here/installer-surveillance.sh" ||
		echo "AVERTISSEMENT : surveillance incomplète (ci-dessus) ; l'intégrité de la nuit et le bilan du lundi le diront." >&2
		# Journaux de la machine (README §1, journaux.sh) : rien sur le disque, journald en mémoire une
		# heure au plus, registres de connexions vers /dev/null. Bloquant.
	local sshd_t=absent pbs
	if command -v sshd >/dev/null 2>&1 || [ -x /usr/sbin/sshd ]; then
		sshd_t=$(PATH=$PATH:/usr/sbin sshd -T 2>/dev/null) || sshd_t=
	fi
	pbs=$(controle_journaux "" "$sshd_t") ||
		die "journaux de la machine (adresses IP), à corriger avant d'installer (README §1) :
$pbs"
		# Simple avertissement : seul dm-crypt (LUKS) est reconnu.
	src=$(findmnt -no SOURCE -T "$SHH_DATA_ROOT")
	if ! grep -qx crypt <<<"$(lsblk -s -n -o TYPE "$src" 2>/dev/null)"; then
		printf 'AVERTISSEMENT : %s (%s) ne semble pas être sur un volume LUKS (spec §22).\n' "$SHH_DATA_ROOT" "$src" >&2
	fi
}

# manifeste_etat <état> <version> : manifeste du site : celui de la Release signée
# (.provenance/<x.y.z>/), ou, en préproduction, celui du /site de l'image (.preprod/<commit>/, non
# signé).
manifeste_etat() {
	case $1 in
	sha256:*) version_valide "$2" && printf '%s' "$here/.provenance/$2/release.json" ;;
	preprod:*) printf '%s' "$here/.preprod/${1#preprod:}/release.json" ;;
	*) return 1 ;;
	esac
}

# site <arguments de curl…> : curl vers https://SHH_DOMAIN résolu en 127.0.0.1, sans proxy. En
# préproduction, avec le jeton lu depuis un descripteur (jamais sur la ligne de commande).
site() {
	if [ "$preprod" = 1 ]; then
		curl -sS --noproxy '*' --max-time 10 --cacert "$ca" --resolve "$SHH_DOMAIN:443:127.0.0.1" \
			-H @<(printf 'X-Shh-Preprod: %s\n' "$SHH_PREPROD_JETON") "$@"
	else
		curl -sS --noproxy '*' --max-time 10 --cacert "$ca" --resolve "$SHH_DOMAIN:443:127.0.0.1" "$@"
	fi
}

# check <état> <version> : contrôle de santé, 0 si tout passe.
# refus_controle <cause> : écrit la cause et la garde pour le bilan (cause_controle).
cause_controle=""
refus_controle() {
	cause_controle=$1
	echo "contrôle : $1" >&2
}
check() {
	local i code node image manifeste sortie
	cause_controle=""
	image=$(ref_image "$1") || return 1
		# 1. Santé du serveur et de Caddy (/healthz via shhcheck). Eux seuls décident : un relais des
		#    appels en panne ne coupe jamais le site.
	dc "$1" up -d --wait --wait-timeout 120 shhdrop caddy >/dev/null 2>&1 || {
		refus_controle "conteneurs shhdrop et caddy pas en bonne santé (attente : 120 s au plus)"
		return 1
	}
	# Relais des appels : démarré à part ; arrêté ou en boucle de redémarrage, un avertissement.
	if [ "$appels" = 1 ] &&
		[ "$(docker inspect -f '{{.State.Running}} {{.State.Restarting}}' shhdrop-relais-turn-1 2>/dev/null)" != "true false" ]; then
		echo "AVERTISSEMENT : relais-turn ne tourne pas (le site reste en service ; sa cause : deploy/deploy.sh diagnose)." >&2
	fi
		# 2. De bout en bout à travers Caddy, sans DNS : /api ne répond 200 que si Caddy pose
		#    X-Shh-Client-IP et que le serveur lui fait confiance. Jusqu'à 2 min, le temps du premier
		#    certificat.
	code=000
	for i in $(seq 1 40); do
		code=$(site -o /dev/null -w '%{http_code}' "https://$SHH_DOMAIN/api/captcha" 2>/dev/null) || true
		[ "$code" = 200 ] && break
		sleep 3
	done
	[ "$code" = 200 ] || {
		refus_controle "https://$SHH_DOMAIN/api/captcha répond $code après $i essais (attendu : 200)"
		return 1
	}
	# 3. La page d'accueil arrive avec les en-têtes du serveur Go.
	grep -qi '^strict-transport-security:' <<<"$(site -o /dev/null -D - "https://$SHH_DOMAIN/")" || {
		refus_controle "page d'accueil sans Strict-Transport-Security"
		return 1
	}
		# 3 bis. Préproduction : sans le jeton, l'accueil et l'API ne rendent que la maintenance (503).
	if [ "$preprod" = 1 ]; then
		for i in / /api/captcha; do
			grep -qix 'x-shhdrop-etat: maintenance' <<<"$(curl -sS --noproxy '*' --max-time 10 --cacert "$ca" \
				--resolve "$SHH_DOMAIN:443:127.0.0.1" -o /dev/null -D - "https://$SHH_DOMAIN$i" | tr -d '\r')" || {
				refus_controle "préproduction, mais https://$SHH_DOMAIN$i ne rend pas la page de maintenance au public"
				return 1
			}
		done
	fi
	# 4. Test bloquant de la spec §30 : échange de clés hybride X25519MLKEM768.
	docker run --rm --network host --read-only --cap-drop ALL --security-opt no-new-privileges:true \
		--log-driver none -v "$ca:/ca.pem:ro" -e SSL_CERT_FILE=/ca.pem --entrypoint /shhcheck \
		"$image" tls 127.0.0.1:443 "$SHH_DOMAIN" || {
		refus_controle "pas d'échange de clés X25519MLKEM768 en TLS 1.3"
		return 1
	}
		# 5. Appels : le relais TURN répond à une requête STUN sur l'adresse de la machine. Simple
		#    avertissement.
	if [ "$appels" = 1 ]; then
		local ip_relais
		ip_relais=$(adresse_relais)
		if [ -z "$ip_relais" ]; then
			echo "AVERTISSEMENT : adresse de la machine introuvable, relais des appels non vérifié (README §14 : SHH_TURN_IP)." >&2
		elif ! docker run --rm --network host --read-only --cap-drop ALL --security-opt no-new-privileges:true \
			--log-driver none --entrypoint /shhcheck "$image" stun "$ip_relais:3478"; then
			echo "AVERTISSEMENT : le relais des appels ne répond pas sur $ip_relais:3478 (README §14) : les appels ne marcheront pas." >&2
		fi
				# Le site doit aussi annoncer les appels ouverts (/api/status).
		site "https://$SHH_DOMAIN/api/status" 2>/dev/null | grep -q '"appels":"ok"' ||
			echo "AVERTISSEMENT : le site annonce les appels fermés (/api/status) alors que SHH_APPELS=1 : les appels ne marcheront pas." >&2
	fi
		# 6. Le site servi par Caddy est celui du manifeste (spec §28.7) : chaque fichier, ses variantes
		#    compressées et le repli monopage (verify-site.mjs, Node épinglé du Dockerfile).
	if ! manifeste=$(manifeste_etat "$1" "$2") || [ ! -f "$manifeste" ]; then
		refus_controle "aucun manifeste vérifié pour « $1 » (version « $2 » ; installée avant la vérification de provenance ?)"
		return 1
	fi
	node=$(image_node Dockerfile) || return 1
	# Le contrôle tourne sous 65532 : le manifeste (public) doit lui être lisible.
	chmod a+r -- "$manifeste" || true
	if ! sortie=$(verifier_site_servi docker "$node" "$here/../web/scripts/verify-site.mjs" "$manifeste" "$SHH_DOMAIN" "$ca" 2>&1); then
		printf '%s\n' "$sortie" >&2
		refus_controle "site servi par https://$SHH_DOMAIN différent du manifeste $manifeste ($(printf '%s\n' "$sortie" | grep -v '^[[:space:]]*$' | tail -n 1))"
		return 1
	fi
	printf '%s\n' "$sortie"
}

# verrous <commit> <suite|retour> : V1 et V2 (verrous.sh, README §3.5), puis la copie au bon commit.
# suite : la copie est avancée, puis le script de ce commit vérifié est relancé avec les mêmes
# arguments. retour : la copie doit être sur le commit installé ou un descendant qui passe V1 et V2.
verrous() {
	local c=$1 mode=$2 installe
	if ! command -v git >/dev/null 2>&1 || ! command -v ssh-keygen >/dev/null 2>&1; then
		die "git et ssh-keygen exigés par les verrous (paquets git et openssh-client, README §3.5)"
	fi
	controle_signataires "$VERROUS_SIGNATAIRES" 0 || die "installation refusée : signataires autorisés (V1, README §3.5)"
	installe=$(lire_commit_installe "$VERROUS_COMMIT_INSTALLE" 0) || die "installation refusée : commit installé illisible (V2, README §3.5)"
	verifier_commit "$depot" "$VERROUS_SIGNATAIRES" "$installe" "$c" "$mode" ||
		die "installation refusée : commit $c non vérifié (README §3.5)"
		# Base d'intégrité jamais refaite en aveugle : contrôle AVANT tout changement. Après la relance
		# en mode « suite », le contrôle du premier passage est repris.
	integrite_avant_relance "$c" "$installe" || integrite_avant "$installe"
	if [ "$mode" = retour ]; then
		copie_verifiee "$depot" "$VERROUS_SIGNATAIRES" "$installe" ||
			die "refusé : la copie du dépôt doit être sur le commit installé $installe (ou un descendant vérifié), sans modification (README §3.5)"
		integrite_apres "$relance $c (réinstallation)"
		return 0
	fi
	if ! copie_au_commit "$depot" "$VERROUS_SIGNATAIRES" "$c" 2>/dev/null; then
		avancer_copie "$depot" "$VERROUS_SIGNATAIRES" "$installe" "$c" ||
			die "installation refusée : copie du dépôt à remettre sur le commit installé (README §3.5)"
		echo "copie du dépôt avancée au commit $c (signé, vérifié) : relance du $relance de ce commit"
		integrite_avant_garder "$c"
		# Toute la commande « case » en cours a été lue avant de s'exécuter : rien de plus n'est
		# lu de l'ancien fichier. Le verrou est rendu, le nouveau script le reprend.
		exec 9>&-
				# Sans SHH_PREPROD_JETON : le script relancé la croirait venue de deploy/.env et
				# refuserait.
		exec env -u SHH_PREPROD_JETON "$here/$relance" "${args[@]}"
	fi
	resume_changements "$depot" "$VERROUS_SIGNATAIRES" "$installe" "$c"
	integrite_apres "$relance $c"
}

# --- Base d'intégrité (README, « Intégrité du serveur ») --------------------------------------
# Jamais refaite en aveugle : integrite_avant contrôle AVANT tout changement et arrête
# l'installation sur des différences ; integrite_apres refait la base à la sortie, liste affichée.
# Seules différences acceptées avant : les fichiers suivis changés depuis le commit installé (commits
# signés vérifiés) et la liste triée par urgence.sh (deploy.sh --apres-tri <fichier>, lignes
# « quoi : chemin »). Première installation : rien à contrôler, la base est posée à la fin.
integrite_etat=${SHH_INTEGRITE_ETAT:-/var/lib/shhdrop-integrite}
# integrite_jamais_posee : même règle que jamais_posee d'integrite.sh.
integrite_jamais_posee() {
	[ ! -e "$integrite_etat/systeme.db" ] && [ ! -e "$integrite_etat/journal-base" ] &&
		[ ! -e "${SHH_INTEGRITE_RACINE:-}/etc/shhdrop/integrite-systeme.conf" ]
}
# integrite_permis [commit installé] : lignes « quoi : chemin » acceptées au contrôle d'avant. Pour
# chaque fichier suivi changé : changé, ajouté, retiré, et changé-droits si son mode git change ou
# si ses droits sur le disque sont ceux du commit (0644 ou 0755, à root).
integrite_permis() {
	local installe=${1:-} reel l meta p m1 m2 d
	if [ -n "${apres_tri:-}" ]; then sed 's/^- //' "$apres_tri"; fi
	[ -n "$installe" ] || return 0
	reel=$(cd "$depot" && pwd -P)
	while IFS= read -r l; do
		meta=${l%%$'\t'*} p=${l#*$'\t'}
				# Nom cité par git (caractère spécial) : jamais accepté, le contrôle s'arrête.
		[[ $p != \"* ]] && [ -n "$p" ] && [ "$p" != "$l" ] || continue
		read -r m1 m2 _ <<<"${meta#:}"
		printf 'changé : %s/%s\najouté : %s/%s\nretiré : %s/%s\n' "$reel" "$p" "$reel" "$p" "$reel" "$p"
		if [ "$m1" != "$m2" ]; then
			printf 'changé-droits : %s/%s\n' "$reel" "$p"
		elif [[ $m2 =~ ^100(644|755)$ ]] && [ -f "$reel/$p" ] && [ ! -L "$reel/$p" ] &&
			[ "$(stat -c '%a %u' -- "$reel/$p" 2>/dev/null)" = "${m2: -3} 0" ]; then
			printf 'changé-droits : %s/%s\n' "$reel" "$p"
		fi
		d=$p
		while [[ $d == */* ]]; do
			d=${d%/*}
			printf 'ajouté : %s/%s\nretiré : %s/%s\n' "$reel" "$d" "$reel" "$d"
		done
	done < <(git_sur "$depot" "$VERROUS_SIGNATAIRES" diff --raw --no-renames --no-abbrev "$installe" HEAD 2>/dev/null || true)
}
# integrite_acceptes : lignes acceptées par integrite_avant, gardées pour integrite_refaire si la
# base n'est pas refaite.
integrite_acceptes=""
integrite_avant() { # [commit installé]
	local sortie c=0 diffs permis l reste=""
	if integrite_jamais_posee; then
		echo "intégrité : première base (aucune base encore sur cette machine) : posée à la fin"
		return 0
	fi
	echo "intégrité : contrôle avant tout changement (quelques minutes)"
	sortie=$("$here/integrite.sh" verifier --sans-courriel 2>&1) || c=$?
	if [ "$c" = 0 ] && grep -q "^intégrité : rien de changé" <<<"$sortie"; then
		echo "intégrité : rien de changé depuis la dernière base"
		return 0
	fi
	if [ "$c" != 0 ] || ! grep -q '^En cause' <<<"$sortie"; then
		printf '%s\n' "$sortie" | tail -n 5 >&2
		die "ARRÊT : contrôle d'intégrité impossible (un autre contrôle en cours, ou erreur d'AIDE ci-dessus) : rien n'a été changé, la base n'est pas refaite.
Relance dans quelques minutes ; si cela continue : sudo $depot/deploy/urgence.sh integrite"
	fi
	diffs=$(awk '/^En cause/ {e = 1; next} e && /^$/ {exit} e && /^- / {sub(/^- /, ""); print}' <<<"$sortie")
	permis=$(integrite_permis "${1:-}")
	while IFS= read -r l; do
		[ -n "$l" ] || continue
		grep -qxF -- "$l" <<<"$permis" && continue
		reste+="- $l"$'\n'
	done <<<"$diffs"
	if [ -z "$reste" ]; then
		integrite_acceptes=$(printf '%s\n%s\n' "$diffs" "$permis" | sed '/^$/d' | sort -u)
		echo "intégrité : seulement des différences attendues (copie du dépôt avancée, ou liste triée par urgence.sh)"
		return 0
	fi
	printf '%s' "$reste" >&2
	die "ARRÊT : des fichiers ont changé depuis la dernière base d'intégrité (liste ci-dessus). Rien n'a été changé : continuer referait la base et accepterait ces changements sans tri.
Trie-les d'abord : sudo $depot/deploy/urgence.sh integrite
puis relance cette commande."
}

# integrite_avant_garder <commit> : avant la relance (exec, même processus), garde la liste acceptée
# (root, 0600), liée à ce processus et à ce commit.
integrite_avant_garder() {
	local f=$integrite_etat/avant-relance t
	! integrite_jamais_posee || return 0
	t=$(mkdir -p -- "$integrite_etat" && umask 077 && mktemp -- "$f.XXXXXX") || return 0
	if ! { { printf 'pid %s commit %s\n' "$$" "$1"; if [ -n "$integrite_acceptes" ]; then printf '%s\n' "$integrite_acceptes"; fi; } >"$t" &&
		chmod 0600 -- "$t" && mv -f -- "$t" "$f"; }; then
		rm -f -- "$t"
	fi
}
# integrite_avant_relance <commit> <installé> : 0 si le premier passage de ce processus a contrôlé ce
# commit depuis moins de 30 min : sa liste est reprise, avec les fichiers changés depuis, puis le
# fichier est effacé. Sinon 1.
integrite_avant_relance() {
	local f=$integrite_etat/avant-relance permis
	[ -f "$f" ] && [ ! -L "$f" ] || return 1
	if [ "$(sed -n 1p "$f")" != "pid $$ commit $1" ] || [ "$(stat -c '%u %a' -- "$f")" != "$(id -u) 600" ] ||
		[ -z "$(find "$f" -mmin -30 2>/dev/null)" ]; then
		rm -f -- "$f"
		return 1
	fi
	permis=$(integrite_permis "$2")
	integrite_acceptes=$({ sed 1d "$f"; printf '%s\n' "$permis"; } | sed '/^$/d' | sort -u)
	rm -f -- "$f"
	echo "intégrité : contrôle d'avant déjà fait par le premier passage (avant l'avance de la copie du dépôt)"
}

# integrite_apres <raison> : à la sortie, réussie ou non, refait la base : la copie, les unités,
# sshd et les secrets ont pu changer légitimement. La liste acceptée est affichée, sans e-mail.
# preprod.sh, qui pose son propre « trap EXIT », y rappelle integrite_fin.
integrite_raison=""
# Bilan affiché tout à la fin, rempli par mettre_en_service.
bilan_titre="" bilan_lignes=()
afficher_bilan() {
	[ -n "$bilan_titre" ] || return 0
	local barre="======================================================================" l
	printf '\n%s\n' "$barre"
	printf '%*s\n' $(((${#barre} + ${#bilan_titre}) / 2)) "$bilan_titre"
	printf '%s\n' "$barre"
	for l in "${bilan_lignes[@]}"; do printf '  %s\n' "$l"; done
	printf '%s\n\n' "$barre"
}
integrite_apres() {
	integrite_raison=$1
	trap integrite_fin EXIT
}
# integrite_ecrits_deploy : ce que deploy.sh ou preprod.sh écrit après le contrôle d'avant (états
# .release*, manifestes, fichiers de .retour, commit V2, ports réservés, unités du pare-feu). Ajouté
# à la liste de « refaire --attendu », qui refuserait sinon. Chemins fixes écrits par ce script.
integrite_ecrits_deploy() {
	local reel p u r=${SHH_PF_RACINE:-}
	reel=$(cd "$depot" && pwd -P)
	{
		for p in .release .release.prev .release.version .release.prev.version .release.commit .release.prev.commit; do
			printf '%s\n' "$reel/deploy/$p"
		done
		if [ -d "$reel/deploy/.provenance" ]; then
			printf '%s\n' "$reel/deploy/.provenance"
			find "$reel/deploy/.provenance" -mindepth 1 2>/dev/null || true
		fi
		for p in .preprod .retour; do
			if [ -d "$reel/deploy/$p" ]; then find "$reel/deploy/$p" 2>/dev/null || true; fi
		done
		printf '%s\n' "$VERROUS_COMMIT_INSTALLE" "$r/etc/sysctl.d/60-shhdrop-relais.conf"
		for u in shhdrop-relais-pare-feu.service shhdrop-debit-pare-feu.service; do
			printf '%s\n' "$r/etc/systemd/system/$u" "$r/etc/systemd/system/multi-user.target.wants/$u"
		done
	} | while IFS= read -r p; do
		printf 'changé : %s\najouté : %s\nretiré : %s\nchangé-droits : %s\n' "$p" "$p" "$p" "$p"
	done
}
# integrite_refaire <raison> : integrite.sh refaire, toute sa sortie affichée (masquée par
# integrite.sh) ; pose integrite_ligne (ligne du bilan). Rend 1 si la base n'est pas refaite.
integrite_ligne=""
integrite_refaire() {
	local sortie b n
	if sortie=$("$here/integrite.sh" refaire "$1" 2>&1); then
		printf '%s\n' "$sortie" | sed 's/^/intégrité : /'
		b=$(sed -nE "s/^Base d.intégrité : ([^ ]+).*/\1/p" <<<"$sortie" | head -n 1)
		n=$(sed -nE 's/^Changements acceptés .* : ([0-9]+)$/\1/p' <<<"$sortie" | head -n 1)
		integrite_ligne="Base d'intégrité  : ${b:-?} (${n:-?} changement(s) accepté(s), liste ci-dessus)"
		return 0
	fi
	printf '%s\n' "$sortie" | tail -n 5 | sed 's/^/intégrité : /' >&2
		# La liste acceptée avant est gardée (root, 0600, jamais /tmp) pour « refaire --attendu », qui
		# refuse toute autre différence.
	local f="$integrite_etat/attendu-installation" t
	if t=$(mkdir -p -- "$integrite_etat" && umask 077 && mktemp -- "$f.XXXXXX") &&
		{ if [ -n "$integrite_acceptes" ]; then printf '%s\n' "$integrite_acceptes"; fi; integrite_ecrits_deploy; } | sed '/^$/d' | sort -u >"$t" &&
		chmod 0600 -- "$t" && mv -f -- "$t" "$f"; then
		printf 'AVERTISSEMENT : base d'"'"'intégrité NON refaite. Liste acceptée par le contrôle d'"'"'avant (%s) :\n' "$f" >&2
		if [ -n "$integrite_acceptes" ]; then printf '%s\n' "$integrite_acceptes" | sed 's/^/- /' >&2; else echo "(aucune différence : base propre avant l'installation)" >&2; fi
		echo "plus ce que deploy.sh écrit lui-même (deploy/.release*, deploy/.provenance, deploy/.preprod, deploy/.retour, commit installé, ports et pare-feu du relais)" >&2
		printf 'Tout de suite (rien d'"'"'autre lancé depuis) : sudo %s/deploy/integrite.sh refaire --attendu %s "%s"\nIl refuse toute autre différence ; s'"'"'il refuse : sudo %s/deploy/urgence.sh integrite\n' \
			"$depot" "$f" "$1" "$depot" >&2
	else
		rm -f -- "${t:-}" 2>/dev/null || true
		printf 'AVERTISSEMENT : base d'"'"'intégrité NON refaite (liste acceptée impossible à garder dans %s : disque plein ?). Suite : sudo %s/deploy/urgence.sh integrite\n' \
			"$integrite_etat" "$depot" >&2
	fi
	integrite_ligne="Base d'intégrité  : NON REFAITE (voir l'avertissement ci-dessus)"
	return 1
}
# alertes_etat : lignes du bilan sur les alertes par e-mail : non réglées ou envoi raté.
alertes_etat() {
	local ea=${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}
	if [ -z "${SHH_ALERTE_A:-}" ] || [ ! -e "${SHH_ALERTE_MDP_FICHIER:-/etc/shhdrop/alerte_smtp_mdp}" ]; then
		bilan_lignes+=("ALERTES           : NON RÉGLÉES (SHH_ALERTE_A dans deploy/.env, puis sudo $depot/deploy/secret.sh alerte_smtp_mdp) : aucun e-mail ne partira")
	elif [ -e "$ea/envoi-echec" ]; then
		bilan_lignes+=("ALERTES           : UN ENVOI A ÉCHOUÉ ; essai : sudo $depot/deploy/alerte.sh --essai")
	fi
}
integrite_fin() {
	if [ -n "$integrite_raison" ]; then
		integrite_refaire "$integrite_raison" || true
		[ -z "$bilan_titre" ] || bilan_lignes+=("$integrite_ligne")
	fi
	[ -z "$bilan_titre" ] || alertes_etat
	afficher_bilan
	sortie_finir
}
# sortie_sure : désormais une coupure SSH n'arrête plus le script (les bases ont pu changer de
# schéma : il va au bout, retour arrière compris). SIGHUP est ignoré et l'affichage passe par un cat,
# sinon écrire sur le terminal perdu arrêterait le script (set -e). sortie_finir : tout est affiché
# avant la fin.
sortie_pid=""
sortie_sure() {
	trap '' HUP
	exec 3>&1 4>&2 > >(cat 2>/dev/null || cat >/dev/null) 2>&1
	sortie_pid=$!
}
sortie_finir() {
	[ -n "$sortie_pid" ] || return 0
	exec >&3 2>&4 3>&- 4>&-
	wait "$sortie_pid" || true
	sortie_pid=""
}

# noter_release <suffixe> <contenu>… : fichiers deploy/.release<suffixe>, écrits à part puis
# renommés d'une traite (disque plein : rien n'est changé, rend 1).
noter_release() {
	local f noms=()
	while [ $# -gt 1 ]; do
		noms+=(".release$1")
		printf '%s\n' "$2" >".release$1.tmp" || break
		shift 2
	done
	if [ $# -gt 0 ] || ! sync -- "${noms[@]/%/.tmp}"; then
		rm -f -- "${noms[@]/%/.tmp}"
		return 1
	fi
	for f in "${noms[@]}"; do mv -f -- "$f.tmp" "$f" || return 1; done
	sync -- .
}

# lever_coupure <version> : installation réussie d'un site coupé exprès : le drapeau est effacé,
# sinon alerte.sh tairait une vraie panne. Ce qui reste arrêté est dit.
lever_coupure() {
	local f=${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}/couper-volontaire
	[ "$1" != preprod ] && [ -f "$f" ] || return 0
	if rm -f -- "$f"; then
		bilan_lignes+=("Coupure volontaire : levée, le site est EN LIGNE et surveillé de nouveau")
	else
		bilan_lignes+=("Coupure volontaire : drapeau NON effacé ($f) : une panne ne serait pas signalée, efface-le")
	fi
	bilan_lignes+=("Encore arrêtés    : créations gelées, actions du tableau de bord ; pour les rouvrir : sudo $depot/deploy/urgence.sh remettre")
}

# mettre_en_service <état> <version> <commit> <suite|retour> : démarre l'image, la contrôle (check),
# note l'état ; en cas d'échec, remet la version en service. Appelé après les verrous et les
# vérifications de chaque chemin. Bases (D42-32, bases.sh) : serveur arrêté et bases copiées avant de
# changer d'image ; après un échec, les bases dont le schéma a changé sont remises (l'ancienne image
# refuserait une base plus récente). Depuis la 1.0.7 : bases neuves (D42-221).
mettre_en_service() {
	local new=$1 new_v=$2 new_c=$3 mode=$4 copie=0 depart=0 meme="" donnees=$SHH_DATA_ROOT/data retour=$SHH_DATA_ROOT/retour
	local etats=(.version "$2" .commit "$3")
	if [ "$mode" = suite ]; then neuf=$new; fi
	sortie_sure
	# Installation précédente coupée (courant, kill) : ses bases d'abord.
	[ "$new" != "$cur" ] || meme=$cur
	if [ -f "$retour/versions" ] || [ -d "$SHH_DATA_ROOT/remise-107" ]; then dc "$new" stop shhdrop || true; fi
	reprendre_107 "$SHH_DATA_ROOT" "$cur" ||
		die "données de la 1.0.7 non remises : serveur laissé arrêté ; corrige la cause ci-dessus, puis relance la même commande"
	reprendre_bases "$donnees" "$retour" "$meme" ||
		die "bases non remises (copie gardée dans $retour) : serveur laissé arrêté ; corrige la cause ci-dessus (disque plein ?), puis relance la même commande"
	if [ "$new" != "$cur" ] && etat_valide "$cur"; then
		echo "arrêt de $cur et copie des bases (retour arrière possible même après une migration de schéma)"
		dc "$cur" stop shhdrop || true
		if [ "$mode" = suite ] && base_107 "$donnees"; then
			echo "départ de la 1.0.7 : bases neuves, les anciennes gardées jusqu'au contrôle"
			ecarter_107 "$SHH_DATA_ROOT" "$cur" || {
				remettre_107 "$SHH_DATA_ROOT" || die "données de la 1.0.7 non remises ($SHH_DATA_ROOT/remise-107) : corrige la cause ci-dessus, puis relance la même commande"
				dc "$cur" up -d --remove-orphans || true
				die "données de la 1.0.7 impossibles à écarter : mise à jour annulée, $cur relancée"
			}
			depart=1
		elif copie_bases "$donnees" "$retour" "$cur"; then
			copie=1
		else
			dc "$cur" up -d --remove-orphans || true
			die "copie des bases impossible : mise à jour annulée, $cur relancée"
		fi
	fi
	echo "installation de $new"
	dc "$new" up -d --remove-orphans || true # l'échec éventuel est constaté par check
		# Appels coupés : un ancien relais hors profil n'est pas un « orphelin » pour --remove-orphans.
	if [ "$appels" = 0 ]; then dc "$new" rm -sf relais-turn >/dev/null 2>&1 || true; fi
	if check "$new" "$new_v"; then
		if [ "$new" != "$cur" ]; then
			etats=("" "$new" "${etats[@]}")
			if etat_valide "$cur"; then
				etats+=(.prev "$cur" .prev.version "$cur_v")
				if commit_valide "$cur_c"; then etats+=(.prev.commit "$cur_c"); else rm -f .release.prev.commit; fi
			fi
		fi
				# Avant d'effacer la copie des bases : inutile une fois cet état écrit sur le disque.
		noter_release "${etats[@]}" ||
			die "en service, mais son état (deploy/.release*) n'a pas pu être écrit (disque plein ?) : libère de la place, puis relance la même commande"
				# V2 : le commit installé n'avance qu'après une réussite, jamais en arrière.
		if [ "$mode" = suite ]; then
			ecrire_commit_installe "$VERROUS_COMMIT_INSTALLE" "$new_c" ||
				die "en service, mais $VERROUS_COMMIT_INSTALLE n'a pas pu être écrit : le corriger avant la prochaine installation (README §3.5)"
		fi
		if [ "$new_v" = preprod ]; then
			echo "en service : $new (préproduction, commit $new_c)"
		else
			echo "en service : $new (web-v$new_v, commit $new_c)"
		fi
		bilan_titre="MISE À JOUR RÉUSSIE : web-v$new_v EN LIGNE"
		bilan_lignes=("Version en ligne  : web-v$new_v" "Commit            : $new_c" "Empreinte image   : $new" "Site en ligne     : conforme au manifeste signé (vérifié)")
		if [ "$new_v" = preprod ]; then
			bilan_titre="PRÉPRODUCTION EN SERVICE"
			bilan_lignes=("Commit            : $new_c" "Site              : conforme à l'image construite ici (non signée) ; le public voit la page de maintenance")
		fi
		lever_coupure "$new_v"
		if [ "$copie" = 1 ]; then effacer_copie "$retour"; fi
		if [ "$mode" = suite ]; then
			rm -rf -- .retour
			if [ -d "$SHH_DATA_ROOT/remise-107" ]; then
				# La 1.0.7 et celles d'avant n'ouvriraient pas les bases neuves : plus proposées au retour.
				if [ -e "$SHH_DATA_ROOT/remise-107/data/comptes.db" ]; then
					rm -f -- .release.prev .release.prev.version .release.prev.commit
				fi
				_effacer "$secrets/shh_salons_cle" "$secrets/shh_oxapay_cle"
				if effacer_107 "$SHH_DATA_ROOT"; then
					bilan_lignes+=("Départ neuf       : données de la 1.0.7 effacées ; retour vers elle impossible")
				else
					bilan_lignes+=("Départ neuf       : données de la 1.0.7 NON EFFACÉES (cause plus haut)")
				fi
			fi
		fi
		local q
		for q in comptes contacts messages appels fichiers position; do
			if [ -e "$donnees/gel-$q" ]; then
				bilan_lignes+=("En pause : $q ; pour rétablir : sudo $depot/deploy/deploy.sh admin unfreeze $q")
			fi
		done
		# Retour arrière voulu (deploy.sh --rollback) : une autre version remise en service.
		local arriere=false
		if [ "$mode" = retour ] && [ "$new" != "$cur" ]; then arriere=true; fi
		noter_deploiement true "$arriere" false "$new_v" "$new_c"
		return 0
	fi

	local cause=${cause_controle:-inconnue (voir les messages plus haut)}
	if etat_valide "$cur" && [ "$cur" != "$new" ]; then
		echo "ÉCHEC du contrôle ($cause) : retour à $cur" >&2
		if [ "$copie" = 1 ]; then
			# Serveur de la nouvelle image arrêté, puis bases remises si leur schéma a changé.
			dc "$new" stop shhdrop || true
			if restaurer_bases "$donnees" "$retour" >&2; then
				effacer_copie "$retour"
			else
				echo "ATTENTION : une base n'a pas pu être remise (copie gardée dans $retour) : l'ancienne image peut refuser de démarrer." >&2
			fi
		elif [ "$depart" = 1 ]; then
			dc "$new" stop shhdrop || true
			remettre_107 "$SHH_DATA_ROOT" ||
				echo "ATTENTION : données de la 1.0.7 non remises ($SHH_DATA_ROOT/remise-107)." >&2
		fi
		dc "$cur" up -d --remove-orphans || true
		if check "$cur" "$cur_v"; then
			echo "retour arrière fait : $cur est en service" >&2
			bilan_titre="ÉCHEC : NOUVELLE VERSION REFUSÉE, ANCIENNE REMISE"
			bilan_lignes=("Version en ligne  : web-v${cur_v:-?} (inchangée)" "Empreinte image   : $cur" "Refusée           : web-v$new_v ($new)" "Cause             : $cause")
			if [ -f "${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}/couper-volontaire" ]; then
				bilan_lignes+=("Coupure volontaire : toujours notée, une panne ne serait pas signalée ; sudo $depot/deploy/urgence.sh couper ou remettre")
			fi
			noter_deploiement false false true "$new_v" "$new_c"
		else
			echo "ATTENTION : le retour arrière échoue aussi au contrôle. Site à vérifier à la main." >&2
			bilan_titre="ÉCHEC : NOUVELLE VERSION REFUSÉE, RETOUR ARRIÈRE EN ÉCHEC"
			bilan_lignes=("Refusée           : web-v$new_v ($new)" "Cause             : $cause" "Retour arrière    : web-v${cur_v:-?} ($cur) échoue aussi : ${cause_controle:-?}" "À faire           : vérifier le site à la main (deploy/deploy.sh diagnose)")
			noter_deploiement false false false "$new_v" "$new_c"
		fi
	elif [ "$new" = "$cur" ]; then
		# Réinstallation de la version en service (même image) : il n'y a rien d'autre à remettre,
		# et l'arrêter mettrait le site hors ligne pour rien. Elle reste démarrée, l'échec est dit.
		echo "ÉCHEC du contrôle ($cause) en réinstallant la version en service : elle reste démarrée (rien d'arrêté)." >&2
		dc "$new" up -d shhdrop caddy || true
		bilan_titre="ÉCHEC DU CONTRÔLE : VERSION EN SERVICE LAISSÉE DÉMARRÉE"
		bilan_lignes=("Version           : web-v$new_v ($new), inchangée" "Cause             : $cause" "À faire           : deploy/etat.sh, puis deploy/deploy.sh diagnose")
		noter_deploiement false false false "$new_v" "$new_c"
	else
		echo "ÉCHEC du contrôle ($cause), et aucune autre version à remettre : pile arrêtée." >&2
		bilan_titre="ÉCHEC : AUCUNE VERSION EN LIGNE"
		bilan_lignes=("Refusée           : web-v$new_v ($new)" "Cause             : $cause" "État              : pile arrêtée, aucune autre version à remettre")
		dc "$new" down || true
		noter_deploiement false false false "$new_v" "$new_c"
	fi
	exit 1
}
