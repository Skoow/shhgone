#!/usr/bin/env bash
# shellcheck disable=SC2016 # motifs et valeurs littéraux (grep, valeurs de deploy/.env)
# Banc d'essai des outils du quotidien (README « Commandes du quotidien ») et de ce qu'ils
# partagent avec deploy.sh et preprod.sh, sans réseau ni Docker. Lancé par make lint-deploy.
#   1. lire-env.sh : deploy/.env lu en NOM=valeur, jamais exécuté ; propriétaire et droits.
#   2. fichiers-secrets.sh : formats refusés, droits exacts, aucun écrasement, aucune valeur dans
#      la sortie, tirage des secrets de la machine.
#   3. verrous.sh, contexte_du_commit : seuls les fichiers suivis du commit (preprod.sh).
#   4. Contrôles du texte des scripts (ordre, aucune exécution de deploy/.env).
#   5. En root seulement (sudo deploy/test-outils.sh), dans un espace de montage à part (volume
#      en mémoire, /etc recouvert : rien n'est écrit dans le vrai /etc) : secret.sh, --liste,
#      lien-acces.sh, admin-jeton.sh, etat.sh et secrets_auto (commun.sh), pour de vrai, avec un
#      terminal simulé (python3, pty). Sinon, sauté (dit).
set -uo pipefail
export LC_ALL=C.UTF-8

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d)
# État d'entretien (deploy/entretien.sh, D42-71) : jamais dans /var/lib pendant un essai.
export SHH_ENTRETIEN_DIR="$work/entretien"
trap 'rm -rf -- "$work"' EXIT
echec=0
ko() {
	printf 'ÉCHEC : %s\n' "$1" >&2
	echec=1
}
moi=$(id -u) groupe=$(id -g)

# shellcheck source=deploy/lire-env.sh
. "$here/lire-env.sh"
# shellcheck source=deploy/verrous.sh
. "$here/verrous.sh"
# shellcheck source=deploy/fichiers-secrets.sh
. "$here/fichiers-secrets.sh"

# --- 1. lire-env.sh -----------------------------------------------------------------------------
e=$work/env
cat >"$e" <<'EOF'
# commentaire
  # commentaire indenté

SHH_DOMAIN=shhgone.com
export SHH_DATA_ROOT=/srv/shhdrop
SHH_LISTE=plus-mois=P-1,plus-an=P-2 # commentaire de fin
SHH_A="deux mots"
SHH_B='a $b `c` ; d'
SHH_C=a#b
SHH_VIDE=
SHH_CR=fin
EOF
printf 'SHH_DERNIERE=sans-fin-de-ligne' >>"$e"
sed -i 's/^SHH_CR=fin$/SHH_CR=fin\r/' "$e"
chmod 0644 "$e"
(
	lire_env "$e" 1 || exit 1
	[ "$SHH_DOMAIN" = shhgone.com ] && [ "$SHH_DATA_ROOT" = /srv/shhdrop ] &&
		[ "$SHH_LISTE" = plus-mois=P-1,plus-an=P-2 ] && [ "$SHH_A" = "deux mots" ] &&
		[ "$SHH_B" = 'a $b `c` ; d' ] && [ "$SHH_C" = 'a#b' ] && [ -z "$SHH_VIDE" ] &&
		[ "$SHH_CR" = fin ] && [ "$SHH_DERNIERE" = sans-fin-de-ligne ] || exit 2
	[ "$(bash -c 'printf %s "$SHH_A"')" = "deux mots" ] || exit 3
) || ko "lire_env : fichier valable mal lu (code $?)"
# Même valeur qu'au shell d'avant (« . .env ») pour chaque forme acceptée.
(
	set -a
	# shellcheck disable=SC1090
	. "$e"
	set +a
	printf '%s|' "$SHH_LISTE" "$SHH_A" "$SHH_B" "$SHH_C" "$SHH_VIDE"
) >"$work/env-shell"
(
	lire_env "$e" 0
	printf '%s|' "$SHH_LISTE" "$SHH_A" "$SHH_B" "$SHH_C" "$SHH_VIDE"
) >"$work/env-lu"
cmp -s "$work/env-shell" "$work/env-lu" || ko "lire_env : valeurs différentes de celles du shell"
(
	lire_env "$e" 0
	[ -z "$(bash -c 'printf %s "${SHH_A-}"')" ]
) || ko "lire_env 0 : variables exportées"
# Refus : chaque ligne seule, aucune commande exécutée, aucune valeur dans le message.
refuse_env() { # <nom de l'essai> <ligne> <motif attendu>
	local f=$work/env-$1 sortie
	printf 'SHH_DOMAIN=ok\n%s\n' "$2" >"$f"
	chmod 0644 "$f"
	if sortie=$( (lire_env "$f" 1) 2>&1); then
		ko "lire_env $1 : accepté"
	else
		grep -qF -- "$3" <<<"$sortie" || ko "lire_env $1 : message « $sortie » (attendu : $3)"
		grep -qF -- "VALEUR-SECRETE" <<<"$sortie" && ko "lire_env $1 : valeur dans le message"
	fi
	[ ! -e "$work/execute" ] || ko "lire_env $1 : commande exécutée"
}
refuse_env subst "SHH_X=\$(touch $work/execute)VALEUR-SECRETE" "valeur refusée"
refuse_env backtick "SHH_X=\`touch $work/execute\`VALEUR-SECRETE" "valeur refusée"
refuse_env pointvirgule "SHH_X=VALEUR-SECRETE;touch $work/execute" "valeur refusée"
refuse_env espace "SHH_X=VALEUR-SECRETE touch $work/execute" "valeur refusée"
refuse_env dollar "SHH_X=\${HOME}VALEUR-SECRETE" "valeur refusée"
refuse_env guillemets "SHH_X=\"\$(touch $work/execute)VALEUR-SECRETE\"" "valeur refusée"
refuse_env commande "touch $work/execute" "forme NOM=valeur attendue"
refuse_env path "PATH=/tmp/VALEUR-SECRETE" "PATH refusée"
refuse_env ldpreload "LD_PRELOAD=/tmp/VALEUR-SECRETE.so" "LD_PRELOAD refusée"
refuse_env compose "COMPOSE_FILE=VALEUR-SECRETE.yaml" "COMPOSE_FILE refusée"
refuse_env minuscules "here=/tmp/VALEUR-SECRETE" "here refusée"
refuse_env fonction "SHH_F() { touch $work/execute; }" "forme NOM=valeur attendue"
# Variables des essais (commandes exécutées en root) : jamais lues dans .env (audit du 5 décembre).
refuse_env courriel "SHH_COURRIEL_ENVOI='touch VALEUR-SECRETE'" "SHH_COURRIEL_ENVOI refusée"
refuse_env courriel_etat "SHH_COURRIEL_ETAT_SERVEUR='touch VALEUR-SECRETE'" "SHH_COURRIEL_ETAT_SERVEUR refusée"
refuse_env osv "SHH_OSV_COMMANDE=/tmp/VALEUR-SECRETE" "SHH_OSV_COMMANDE refusée"
refuse_env ca "SHH_CHECK_CA=/tmp/VALEUR-SECRETE.pem" "SHH_CHECK_CA refusée"
refuse_env alerte "SHH_ALERTE_DOCKER='touch VALEUR-SECRETE'" "SHH_ALERTE_DOCKER refusée"
refuse_env audit_regles "SHH_ALERTE_AUDIT_REGLES=/tmp/VALEUR-SECRETE" "SHH_ALERTE_AUDIT_REGLES refusée"
# Liste blanche (8 décembre) : toute autre SHH_ALERTE_*, SHH_INTEGRITE_*, SHH_ENTRETIEN_DIR,
# SHH_ENV_FILE refusée (commande lancée en root, ou état et intégrité réduits au silence).
refuse_env alerte_github "SHH_ALERTE_GITHUB='touch VALEUR-SECRETE'" "SHH_ALERTE_GITHUB refusée"
refuse_env alerte_dig "SHH_ALERTE_DIG='touch VALEUR-SECRETE'" "SHH_ALERTE_DIG refusée"
refuse_env alerte_integrite "SHH_ALERTE_INTEGRITE=/tmp/VALEUR-SECRETE" "SHH_ALERTE_INTEGRITE refusée"
refuse_env alerte_etat "SHH_ALERTE_ETAT=/tmp/VALEUR-SECRETE" "SHH_ALERTE_ETAT refusée"
refuse_env alerte_monte "SHH_ALERTE_MONTE='echo VALEUR-SECRETE'" "SHH_ALERTE_MONTE refusée"
refuse_env integrite "SHH_INTEGRITE_ETAT=/tmp/VALEUR-SECRETE" "SHH_INTEGRITE_ETAT refusée"
refuse_env entretien "SHH_ENTRETIEN_DIR=/tmp/VALEUR-SECRETE" "SHH_ENTRETIEN_DIR refusée"
refuse_env env_file "SHH_ENV_FILE=/tmp/VALEUR-SECRETE" "SHH_ENV_FILE refusée"
# sauvegarde_acces : fichier d'accès au stockage (config curl -K, SHH_SAUVEGARDE_ACCES) : refusé
# s'il est un lien, n'est pas un fichier ordinaire, n'appartient pas à root (au compte qui lance)
# ou est lisible ou modifiable par d'autres que lui ; message clair.
fa=$(sed -n '/^verifier_acces() {/,/^}/p' "$here/sauvegarder.sh")
if [ -z "$fa" ]; then ko "sauvegarde_acces : verifier_acces absente de sauvegarder.sh"; else
	acces_essai() { # <attendu ok|refus> <motif du message> <fichier>
		local sortie c=0
		# shellcheck disable=SC2329 # die : appelée par verifier_acces (eval)
		sortie=$( (die() { printf 'erreur: %s\n' "$*" >&2; exit 1; }; eval "$fa"; verifier_acces "$3") 2>&1) || c=$?
		if [ "$1" = ok ]; then [ "$c" = 0 ] || ko "sauvegarde_acces : $3 refusé ($sortie)"; else
			[ "$c" != 0 ] || ko "sauvegarde_acces : $3 accepté ($2)"
			grep -qF -- "$2" <<<"$sortie" || ko "sauvegarde_acces : message « $sortie » (attendu : $2)"
		fi
	}
	printf 'user = "a:b"\n' >"$work/acces-bon" && chmod 0600 "$work/acces-bon"
	acces_essai ok "" "$work/acces-bon"
	ln -sf "$work/acces-bon" "$work/acces-lien"
	acces_essai refus "lien" "$work/acces-lien"
	cp "$work/acces-bon" "$work/acces-groupe" && chmod 0620 "$work/acces-groupe"
	acces_essai refus "droits" "$work/acces-groupe"
	# Changer le propriétaire demande root (la CI tourne sans root : essai fait en local et sur le serveur).
	if [ "$(id -u)" = 0 ]; then
		cp "$work/acces-bon" "$work/acces-autre" && chmod 0600 "$work/acces-autre" && chown 65534 "$work/acces-autre"
		acces_essai refus "propriétaire" "$work/acces-autre"
	fi
	mkdir -p "$work/acces-dossier"
	acces_essai refus "fichier ordinaire" "$work/acces-dossier"
	acces_essai refus "absent" "$work/acces-rien"
fi

# awk_intervalles : mawk de Debian 12 (1.3.4-20200120) ne connaît pas les intervalles {n} / {n,m}
# dans ses expressions régulières (motif simplement jamais trouvé, sans erreur) : jamais dans un
# programme awk des scripts (classes répétées à la place).
mapfile -t scripts_deploy < <(find "$here" -maxdepth 1 -name '*.sh' ! -name 'test-*' | sort)
awk_int=$(grep -nE '(~|match\(|sub\(|gsub\(|split\([^,]*,[^,]*,)[[:space:]]*/[^/]*[]a-zA-Z0-9)][{][0-9]+(,[0-9]*)?[}]|^[[:space:]]*/[^/]*[]a-zA-Z0-9)][{][0-9]+(,[0-9]*)?[}][^/]*/' \
	"${scripts_deploy[@]}" | grep -v '=~' || true)
[ -z "$awk_int" ] || ko "awk_intervalles : intervalle dans un programme awk : $awk_int"

# env_systematique : chaque variable SHH_… lue par deploy/*.sh (hors bancs d'essai) est SOIT refusée
# dans .env (SHH_ENV_ESSAIS : commande, fichier d'état, racine, horloge des essais), SOIT un réglage
# légitime de cette liste (env.example, README, compose.yaml, en-têtes des scripts). Une variable
# nouvelle non classée fait échouer l'essai : la classer ici ou dans lire-env.sh.
REGLAGES_LEGITIMES=" SHH_ADMIN_LISTEN SHH_ADMIN_TOKEN SHH_ADMIN_TOKEN_SHA256 SHH_AGE_VERSION SHH_ALERTE_A
 SHH_ALERTE_DKIM_SELECTEURS SHH_ALERTE_FROM SHH_ALERTE_GITHUB_DEPOT SHH_ALERTE_PHRASE SHH_ALERTE_SMTP_HOST
 SHH_ALERTE_SMTP_USER SHH_APPELS SHH_BUILD_ID SHH_CADDYFILE_SHA256 SHH_CADDY_CPUS SHH_CADDY_MEM SHH_COMPTES
 SHH_DATA_ROOT SHH_DOMAIN SHH_DOMAINE_ECHEANCE SHH_ESSAIS_CPUS SHH_ESSAIS_MEM SHH_HOTE_NOWPAYMENTS
 SHH_HOTE_PAYPAL SHH_HOTE_STRIPE SHH_IMAGE SHH_IMAGE_REPO SHH_MAIL_FROM SHH_NOWPAYMENTS_CLE_FILE
 SHH_NOWPAYMENTS_IPN_FILE SHH_ORIGIN SHH_PAIEMENT SHH_PAIEMENT_ESSAI
 SHH_PAIEMENT_ESSAI_SERVI SHH_PAIEMENT_SERVI SHH_PREPROD SHH_PREPROD_JETON SHH_PREPROD_PAIEMENT
 SHH_PREPROD_PAIEMENT_ESSAI SHH_SALONS SHH_SAUVEGARDE_ACCES SHH_SAUVEGARDE_DESTINATAIRE SHH_SAUVEGARDE_URL
 SHH_SERVEUR_CPUS SHH_SERVEUR_ECHEANCE SHH_SERVEUR_GOMEM SHH_SERVEUR_MEM SHH_STORAGE_MAX SHH_TURN_IP
 SHH_TURN_SECRET_FILE SHH_TURN_URLS SHH_TVA SHH_VERSION SHH_VOLUME_UUID "
non_classees=""
for v in $(find "$here" -maxdepth 1 -name '*.sh' ! -name 'test-*' -exec grep -ohE 'SHH_[A-Z0-9_]+' {} + | grep -v '_$' | sort -u); do
	if [[ $v =~ $SHH_ENV_ESSAIS ]] && ! [[ $v =~ $SHH_ENV_REGLAGES_ALERTE ]]; then continue; fi
	[[ $REGLAGES_LEGITIMES == *" $v "* || $REGLAGES_LEGITIMES == *" $v"$'\n'* || $REGLAGES_LEGITIMES == *$'\n'"$v "* ]] && continue
	non_classees+=" $v"
done
[ -z "$non_classees" ] || ko "env_systematique : variables ni refusées dans .env ni réglages légitimes :$non_classees"
# env_prefixes : un nom formé d'un préfixe (« SHH_X_$y », « SHH_X_* » dans un commentaire) : le
# préfixe est refusé en entier dans .env, ou fait partie des préfixes de réglages connus.
PREFIXES_LEGITIMES=" SHH_SMTP_ SHH_STRIPE_ SHH_PAYPAL_ SHH_NOWPAYMENTS_ SHH_ADMIN_ "
for p in $(find "$here" -maxdepth 1 -name '*.sh' ! -name 'test-*' -exec grep -ohE 'SHH_[A-Z0-9_]+_\b' {} + | sort -u); do
	if [[ ${p}NOUVEAU =~ $SHH_ENV_ESSAIS ]] && ! [[ ${p}NOUVEAU =~ $SHH_ENV_REGLAGES_ALERTE ]]; then continue; fi
	[[ $PREFIXES_LEGITIMES == *" $p "* ]] || ko "env_prefixes : préfixe $p ni refusé dans .env ni connu"
done
# env_noms_calcules : nom de variable SHH_ calculé (« SHH_${x} », « SHH_X_$y », « SHH_X_$1 ») : invisible pour
# l'essai ci-dessus ; seuls ceux-ci sont permis (préfixe refusé dans .env).
NOMS_CALCULES_CONNUS="urgence.sh:	local var=SHH_URGENCE_\$1"
while IFS= read -r l; do
	[ -n "$l" ] || continue
	[ "$l" = "$NOMS_CALCULES_CONNUS" ] || ko "env_noms_calcules : nom calculé non classé : $l"
done < <(grep -E 'SHH_([A-Z0-9_]*_)?\$\{?[A-Za-z_0-9@*]' "${scripts_deploy[@]}" | sed "s#^$here/##" || true)
for v in SHH_SURV_MOUNTPOINT SHH_PF_SYSTEMCTL SHH_ENV_ESSAIS SHH_ACTIONS_ETAT SHH_OSV_EXCEPTIONS SHH_SAUVEGARDE_OK SHH_SSH_CLE; do
	refuse_env "systematique_$v" "$v=/tmp/VALEUR-SECRETE" "$v refusée"
done
printf 'SHH_ALERTE_A=a@exemple.test\nSHH_ALERTE_FROM=a@exemple.test\nSHH_ALERTE_SMTP_HOST=smtp.exemple.test\nSHH_ALERTE_SMTP_USER=u@exemple.test\nSHH_ALERTE_DKIM_SELECTEURS=s1\nSHH_ALERTE_GITHUB_DEPOT=Skoow/shhgone\nSHH_ALERTE_PHRASE=phrase-essai\n' >"$work/env-reglages"
chmod 0600 "$work/env-reglages"
if ! (lire_env "$work/env-reglages" 0 && [ "$SHH_ALERTE_PHRASE" = phrase-essai ] && [ "$SHH_ALERTE_GITHUB_DEPOT" = Skoow/shhgone ]) 2>/dev/null; then
	ko "lire_env : réglage d'alerte documenté refusé"
fi
# phrase_lisible (A20, décision du contrôleur du 8 décembre) : .env lisible par d'autres comptes
# avec la phrase de reconnaissance : jamais refusé (toutes les alertes se tairaient), indiqué par
# env_phrase_lisible=1 ; deploy.sh le remet en 0600 après son contrôle d'intégrité.
for cas in "0644 phrase 1" "0640 phrase 1" "0600 phrase 0" "0644 sans 0"; do
	read -r m ph attendu <<<"$cas"
	if [ "$ph" = phrase ]; then printf 'SHH_ALERTE_PHRASE=une-phrase\n' >"$work/env-phrase"; else printf 'SHH_DOMAIN=ok\n' >"$work/env-phrase"; fi
	chmod "$m" "$work/env-phrase"
	vu=$( (lire_env "$work/env-phrase" 0 && echo "${env_phrase_lisible:-absente}") 2>/dev/null) || vu=refus
	[ "$vu" = "$attendu" ] || ko "phrase_lisible ($cas) : $vu"
done
p1=$(grep -n -m1 '^	integrite_avant_relance "$c" "$installe" || integrite_avant "$installe"$' "$here/commun.sh" | cut -d: -f1 || true)
p2=$(grep -n -m1 'env_phrase_lisible' "$here/commun.sh" | cut -d: -f1 || true)
p3=$(grep -n -m1 '^preflight() {' "$here/commun.sh" | cut -d: -f1 || true)
[ -n "$p2" ] && [ -n "$p3" ] && [ "$p2" -gt "$p3" ] || ko "phrase_lisible : deploy.sh ne remet pas deploy/.env en 0600 dans preflight (après le contrôle d'intégrité)"
[ -n "$p1" ] || ko "phrase_lisible : integrite_avant introuvable"
printf 'SHH_DOMAIN=ok\n' >"$work/env-droits"
chmod 0664 "$work/env-droits"
(lire_env "$work/env-droits" 1) 2>/dev/null && ko "lire_env : fichier modifiable par le groupe accepté"
chmod 0646 "$work/env-droits"
(lire_env "$work/env-droits" 1) 2>/dev/null && ko "lire_env : fichier modifiable par tous accepté"
chmod 0600 "$work/env-droits"
(lire_env "$work/env-droits" 1) 2>/dev/null || ko "lire_env : 0600 refusé"
ln -s "$work/env-droits" "$work/env-lien"
(lire_env "$work/env-lien" 1) 2>/dev/null && ko "lire_env : lien symbolique accepté"
if [ "$moi" = 0 ]; then
	chown 65532 "$work/env-droits"
	(lire_env "$work/env-droits" 1) 2>/dev/null && ko "lire_env : fichier d'un autre compte accepté"
	chown 0 "$work/env-droits"
fi

# --- 2. fichiers-secrets.sh ---------------------------------------------------------------------
format_ok() { # <nom> <valeur>
	verifier_format "$1" "$2" 2>/dev/null || ko "format $1 : valeur valable refusée"
}
format_ko() { # <nom> <valeur> <motif attendu>
	local m
	if m=$(verifier_format "$1" "$2" 2>&1); then
		ko "format $1 : valeur fausse acceptée"
	else
		grep -qF -- "$3" <<<"$m" || ko "format $1 : message « $m » (attendu : $3)"
		[ -z "$2" ] || ! grep -qF -- "$2" <<<"$m" || ko "format $1 : la valeur est dans le message"
	fi
}
format_ok alerte_smtp_mdp 'mot de passe: avec $ et ;'
format_ko alerte_smtp_mdp 'avec"guillemet' "guillemet"
format_ko alerte_smtp_mdp 'avec\barre' "barre oblique"
format_ko alerte_smtp_mdp 'accentué-é' "accents"
format_ko alerte_smtp_mdp "" "vide"
format_ok alerte_github_jeton github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ012345678901234
format_ko alerte_github_jeton ghp_abcdefghijklmnopqrstuvwxyzABCDEFGHIJ "classique"
format_ko alerte_github_jeton jeton_court "fine-grained"
format_ko alerte_github_jeton "github_pat_11ABCDEFG0123456789 abcdefghij" "espace"
format_ko shh_turn_secret abcdefabcdefabcdef "inconnu"
format_ko shh_stripe_cle valeur-essai-0123456789 "inconnu"
format_ko shh_paypal_secret EKx-0123456789_abcdefghijABCDEFGHIJ "inconnu"
format_ko shh_nowpayments_cle ABC1DEF-GHI2JKL-MNO3PQR-STU4VWX "inconnu"
format_ko shh_nowpayments_ipn AbCdEfGhIjKlMnOpQrStUvWx "inconnu"

# fiche_secret : emplacements et droits attendus (README §12.2, §14, §15, §4).
secrets=$work/vol/secrets
fiche_secret shh_comptes_cle && [ "$s_fichier $s_proprio $s_mode" = "$secrets/shh_comptes_cle 65532:65532 400" ] ||
	ko "fiche shh_comptes_cle : $s_fichier $s_proprio $s_mode"
fiche_secret alerte_smtp_mdp && [ "$s_fichier $s_proprio $s_mode" = "/etc/shhdrop/alerte_smtp_mdp 0:0 600" ] ||
	ko "fiche alerte_smtp_mdp : $s_fichier $s_proprio $s_mode"
fiche_secret preprod-jeton && [ "$s_fichier" = "$PREPROD_JETON_FICHIER" ] || ko "fiche preprod-jeton : $s_fichier"
grep -qF '/etc/shhdrop/alerte_smtp_mdp' "$here/alerte.sh" || ko "alerte.sh ne lit plus /etc/shhdrop/alerte_smtp_mdp"
fiche_secret inconnu && ko "fiche : nom inconnu accepté"

# Isolement du relais d'appel (commun.sh, controle_pare_feu_relais) : sortie de « nft -n list
# table inet shhdrop_relais » telle que nftables 1.0 l'écrit.
# Seule la fonction est chargée : sourcer commun.sh exige un deploy/.env (absent en CI).
pf() { bash -c 'eval "$(sed -n "/^controle_pare_feu_relais() {/,/^}/p" "$2")" && controle_pare_feu_relais "$1"' _ "$1" "$here/commun.sh" >/dev/null 2>&1; }
grep -q '^controle_pare_feu_relais() {' "$here/commun.sh" || ko "commun.sh : controle_pare_feu_relais introuvable"
pf_bon='table inet shhdrop_relais {
	chain sortie {
		type filter hook output priority filter; policy accept;
		meta skuid 65533 ip daddr { 127.0.0.0/8, 172.16.0.0/12 } drop
		meta skuid 65533 ip6 daddr ::1 drop
	}
}'
pf "$pf_bon" || ko "pare-feu du relais : règles posées non reconnues"
pf "${pf_bon//65533/65532}" && ko "pare-feu du relais : mauvais compte accepté"
pf "$(grep -v ip6 <<<"$pf_bon")" && ko "pare-feu du relais : IPv6 manquant accepté"
pf "" && ko "pare-feu du relais : table absente acceptée"
grep -qxF 'ExecStart=/usr/sbin/nft -f /opt/shhdrop/deploy/relais-pare-feu.nft' "$here/systemd/shhdrop-relais-pare-feu.service" || ko "unité du pare-feu du relais : ExecStart"
grep -qx '    user: "65533:65532"' "$here/compose.yaml" || ko "compose.yaml : relais-turn hors de son compte 65533"

# Plafonds réseau par adresse devant Caddy (debit-pare-feu.nft) : 443 en TCP et en UDP, par IPv4
# et par /64, connexions ouvertes et nouvelles connexions, au-dessus des 1 250 WebSocket que le
# serveur accepte d'une adresse ; aucune journalisation ni compteur ; unité posée par deploy.sh et
# preprod.sh, gardée par le contrôle d'intégrité. Syntaxe vérifiée par nft s'il est là.
dn=$here/debit-pare-feu.nft
[ -f "$dn" ] || ko "debit-pare-feu.nft absent"
regles=$(grep -v '^#' "$dn")
grep -qE 'meta l4proto \{ tcp, udp \} th dport 443 ct state new' <<<"$regles" || ko "debit-pare-feu.nft : 443 TCP et UDP, nouvelles connexions seulement"
for a in 'ip saddr' 'ip6 saddr & ffff:ffff:ffff:ffff::'; do
	n=$(sed -n "s/.*{ $a ct count over \([0-9]*\) } drop\$/\1/p" <<<"$regles")
	[[ $n =~ ^[0-9]+$ ]] && [ "$n" -ge 2500 ] || ko "debit-pare-feu.nft : connexions ouvertes par « $a » ($n) sous deux fois les 1 250 WebSocket d'une adresse"
	grep -qE "\{ $a limit rate over [0-9]+/second burst [0-9]+ packets \} drop\$" <<<"$regles" || ko "debit-pare-feu.nft : nouvelles connexions par « $a » sans plafond"
done
grep -qwE 'log|counter|quota' <<<"$regles" && ko "debit-pare-feu.nft : journalisation ou compteur"
[ "$(grep -cE '^[[:space:]]*flags dynamic(,timeout)?$' <<<"$regles")" = 4 ] || ko "debit-pare-feu.nft : ensembles en mémoire attendus (4)"
grep -qxF 'ExecStart=/usr/sbin/nft -f /opt/shhdrop/deploy/debit-pare-feu.nft' "$here/systemd/shhdrop-debit-pare-feu.service" || ko "unité des plafonds réseau : ExecStart"
for f in deploy.sh preprod.sh; do grep -qx 'pare_feu_debit' <(sed 's/^[[:space:]]*//' "$here/$f") || ko "$f : pare_feu_debit non appelé"; done
if command -v nft >/dev/null 2>&1 && [ "$(id -u)" = 0 ]; then
	for f in "$dn" "$here/relais-pare-feu.nft"; do nft -c -f "$f" 2>/dev/null || ko "${f##*/} : refusé par nft -c"; done
else
	echo "  (nft absent, ou pas root : syntaxe des fichiers .nft non vérifiée)"
fi
for n in shh_stripe_cle shh_stripe_webhook shh_paypal_secret shh_nowpayments_cle shh_nowpayments_ipn shh_oxapay_cle; do
	fiche_secret "$n" && ko "fiche : $n (retiré) encore connu"
done
for n in $SECRETS_SAISIS $SECRETS_TIRES; do fiche_secret "$n" || ko "fiche $n absente"; done
(SECRETS_ETC=/tmp) 2>/dev/null && ko "SECRETS_ETC modifiable"

# tirer_secret : créé une fois, droits exacts, jamais la valeur, jamais retiré ensuite.
d=$work/tire
mkdir -m 0750 "$d"
moi_g="$moi:$groupe"
s1=$(tirer_secret "$d/hex" "$moi_g" 400 hex24 "essai hex") || ko "tirer_secret hex : refusé"
[ "$s1" = "essai hex : créé" ] || ko "tirer_secret hex : sortie « $s1 »"
[ "$(stat -c '%u %a %s' "$d/hex")" = "$moi 400 49" ] || ko "tirer_secret hex : $(stat -c '%u %a %s' "$d/hex")"
grep -qxE '[0-9a-f]{48}' "$d/hex" || ko "tirer_secret hex : contenu hors format"
v=$(cat "$d/hex")
grep -qF -- "$v" <<<"$s1" && ko "tirer_secret : valeur affichée"
s2=$(tirer_secret "$d/hex" "$moi_g" 400 hex24 "essai hex") || ko "tirer_secret hex (présent) : refusé"
[ "$s2" = "essai hex : présent" ] || ko "tirer_secret présent : sortie « $s2 »"
[ "$(cat "$d/hex")" = "$v" ] || ko "tirer_secret : secret présent écrasé"
tirer_secret "$d/brut" "$moi_g" 400 octets32 "essai brut" >/dev/null || ko "tirer_secret octets : refusé"
[ "$(stat -c '%a %s' "$d/brut")" = "400 32" ] || ko "tirer_secret octets : $(stat -c '%a %s' "$d/brut")"
tirer_secret "$d/jeton" "$moi_g" 600 hex32 "essai jeton" >/dev/null && [ "$(stat -c '%a %s' "$d/jeton")" = "600 65" ] ||
	ko "tirer_secret jeton : $(stat -c '%a %s' "$d/jeton" 2>&1)"
lire_jeton_preprod "$d/jeton" "$moi" >/dev/null 2>&1 || ko "tirer_secret : jeton refusé par lire_jeton_preprod"
chmod 0444 "$d/hex"
tirer_secret "$d/hex" "$moi_g" 400 hex24 "essai" >/dev/null 2>&1 && ko "tirer_secret : droits trop larges acceptés"
[ "$(cat "$d/hex")" = "$v" ] || ko "tirer_secret : secret mal réglé écrasé"
ln -s "$d/brut" "$d/lien"
tirer_secret "$d/lien" "$moi_g" 400 octets32 "essai" >/dev/null 2>&1 && ko "tirer_secret : lien symbolique accepté"
mkdir -m 0777 "$work/ouvert"
tirer_secret "$work/ouvert/x" "$moi_g" 400 hex24 "essai" >/dev/null 2>&1 && ko "tirer_secret : dossier ouvert à tous accepté"
[ ! -e "$work/ouvert/x" ] || ko "tirer_secret : écrit dans un dossier ouvert à tous"
tirer_secret "$work/absent/x" "$moi_g" 400 hex24 "essai" >/dev/null 2>&1 && ko "tirer_secret : dossier absent accepté"
[ -z "$(find "$d" -name '.*')" ] || ko "tirer_secret : fichier temporaire resté"

# ecrire_secret : atomique, droits exacts, jamais d'écrasement sans remplacer=1, lien non suivi.
d=$work/saisi
mkdir -m 0700 "$d"
ecrire_secret "$d/s" "$moi_g" 400 0 "valeur-essai-premier" || ko "ecrire_secret : refusé"
[ "$(stat -c '%u %a' "$d/s")" = "$moi 400" ] && [ "$(cat "$d/s")" = valeur-essai-premier ] || ko "ecrire_secret : fichier ou droits"
code=0
ecrire_secret "$d/s" "$moi_g" 400 0 "valeur-essai-second" || code=$?
[ "$code" = 3 ] || ko "ecrire_secret : écrasement sans remplacer (code $code)"
[ "$(cat "$d/s")" = valeur-essai-premier ] || ko "ecrire_secret : secret existant changé"
ecrire_secret "$d/s" "$moi_g" 400 1 "valeur-essai-second" && [ "$(cat "$d/s")" = valeur-essai-second ] || ko "ecrire_secret : remplacement refusé"
echo garde >"$work/cible"
ln -s "$work/cible" "$d/l"
code=0
ecrire_secret "$d/l" "$moi_g" 400 0 "x" || code=$?
[ "$code" = 3 ] && [ "$(cat "$work/cible")" = garde ] || ko "ecrire_secret : lien suivi (code $code)"
ecrire_secret "$d/l" "$moi_g" 400 1 "y" && [ ! -L "$d/l" ] && [ "$(cat "$work/cible")" = garde ] || ko "ecrire_secret --remplacer : lien suivi"
ecrire_secret "$work/ouvert/s" "$moi_g" 400 0 "x" 2>/dev/null && ko "ecrire_secret : dossier ouvert à tous accepté"
[ -z "$(find "$d" -name '.*')" ] || ko "ecrire_secret : fichier temporaire resté"

# etat_secret et liste_secrets : états, jamais la valeur.
[ "$(etat_secret "$d/s" "$moi_g" 400)" = présent ] || ko "etat_secret : présent"
[ "$(etat_secret "$d/rien" "$moi_g" 400)" = absent ] || ko "etat_secret : absent"
[[ "$(etat_secret "$d/s" "$moi_g" 600)" == "mal réglé"* ]] || ko "etat_secret : mauvais droits"
mkdir -p "$secrets"
printf 'VALEURLISTE0123456789\n' >"$secrets/shh_salons_cle"
chmod 0400 "$secrets/shh_salons_cle"
l=$(liste_secrets 1)
grep -qE '^  shh_comptes_cle +absent ' <<<"$l" || ko "liste : shh_comptes_cle absent"
grep -qE '^  shh_salons_cle +(présent|mal réglé)' <<<"$l" || ko "liste : shh_salons_cle"
grep -q VALEURLISTE <<<"$l" && ko "liste : valeur affichée"
grep -qE '^  shh_comptes_cle +inconnu' <<<"$(liste_secrets 0)" || ko "liste : volume fermé non dit"
for n in $SECRETS_SAISIS $SECRETS_TIRES; do grep -qE "^  $n " <<<"$l" || ko "liste : $n absent"; done
grep -qiE 'stripe|paypal|nowpayments|oxapay' <<<"$l" && ko "liste : ancien prestataire de paiement (retiré) encore listé"

# --- 3. contexte_du_commit : fichiers suivis du commit, rien d'autre ----------------------------
g=$work/depot
git init -q "$g"
mkdir -p "$g/server" "$g/deploy"
echo 'package main' >"$g/server/main.go"
echo 'FROM scratch' >"$g/deploy/Dockerfile"
echo '*.log' >"$g/.gitignore"
git -C "$g" add -A
git -C "$g" -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -q -m un
c=$(git -C "$g" rev-parse HEAD)
echo 'package main // piégé' >"$g/server/main.go"
echo 'package main' >"$g/server/porte.go"
echo x >"$g/server/ignore.log"
ctx=$work/ctx
mkdir "$ctx"
contexte_du_commit "$g" /dev/null "$c" "$ctx" || ko "contexte_du_commit : refusé"
[ "$(cat "$ctx/server/main.go" 2>/dev/null)" = 'package main' ] || ko "contexte_du_commit : modification de la copie de travail reprise"
[ ! -e "$ctx/server/porte.go" ] || ko "contexte_du_commit : fichier non suivi repris"
[ ! -e "$ctx/server/ignore.log" ] || ko "contexte_du_commit : fichier ignoré repris"
[ -f "$ctx/deploy/Dockerfile" ] && [ -f "$ctx/.gitignore" ] || ko "contexte_du_commit : fichier suivi manquant"
contexte_du_commit "$g" /dev/null "$c" "$ctx" 2>/dev/null && ko "contexte_du_commit : dossier non vide accepté"
mkdir "$work/ctx2"
contexte_du_commit "$g" /dev/null "$(printf '%040d' 7)" "$work/ctx2" 2>/dev/null && ko "contexte_du_commit : commit inconnu accepté"
# Le vrai dépôt : même liste de fichiers que git ls-files (contexte d'aujourd'hui, filtré ensuite
# par le même .dockerignore).
if git -C "$here/.." rev-parse --verify -q HEAD >/dev/null 2>&1; then
	mkdir "$work/vrai"
	if contexte_du_commit "$here/.." /dev/null HEAD "$work/vrai"; then
		diff <(git -C "$here/.." -c core.quotePath=false ls-tree -r --name-only HEAD | sort) <(cd "$work/vrai" && find . -type f -o -type l | sed 's|^\./||' | sort) >/dev/null ||
			ko "contexte_du_commit : fichiers différents de ceux du commit"
	else
		ko "contexte_du_commit : dépôt du kit refusé"
	fi
	rm -rf "$work/vrai"
fi

# --- 4. Texte des scripts -----------------------------------------------------------------------
for f in commun.sh alerte.sh sauvegarder.sh; do
	grep -qE '^[[:space:]]*(\.|source) .*(\.env|env_file)' "$here/$f" && ko "$f : deploy/.env encore exécuté"
	grep -q 'lire_env ' "$here/$f" || ko "$f : deploy/.env non lu par lire_env"
done
grep -q -- '-t "$image" "$depot"' "$here/preprod.sh" && ko "preprod.sh : construit depuis la copie de travail"
grep -q 'contexte_du_commit "$depot" "$VERROUS_SIGNATAIRES" "$c" "$ctx"' "$here/preprod.sh" || ko "preprod.sh : contexte du commit absent"
grep -q -- '-t "$image" "$ctx"' "$here/preprod.sh" || ko "preprod.sh : construction hors du contexte du commit"
grep -q -- '-f "$ctx/deploy/Dockerfile"' "$here/preprod.sh" || ko "preprod.sh : Dockerfile hors du contexte du commit"
grep -qx 'jeton_preprod=installer' "$here/preprod.sh" || ko "preprod.sh : jeton non tiré à l'installation"
grep -q 'sha256:\* | rollback) jeton_preprod=installer' "$here/deploy.sh" || ko "deploy.sh : jeton non tiré à l'installation"
for f in secret.sh etat.sh admin-jeton.sh; do grep -qx 'jeton_preprod=sans' "$here/$f" || ko "$f : lit le jeton de préproduction"; done
# secrets_auto : seulement dans preflight, après le contrôle de secrets/ et avant celui de la clé.
com=$here/commun.sh
a=$(grep -n -m1 'die "$secrets absent ou mal réglé' "$com" | cut -d: -f1)
b=$(grep -n '^	secrets_auto$' "$com" | cut -d: -f1)
k=$(grep -n -m1 '\[ -f "$secrets/shh_comptes_cle" \]' "$com" | cut -d: -f1)
[ -n "$a" ] && [ -n "$b" ] && [ -n "$k" ] && [ "$a" -lt "$b" ] && [ "$b" -lt "$k" ] || ko "commun.sh : secrets_auto mal placé"
[ "$(grep -c 'secrets_auto$' "$com")" = 1 ] || ko "commun.sh : secrets_auto appelé ailleurs"
# Le compte ne dépend plus des salons (24 décembre 2026) : aucun contrôle de SHH_SALONS au préalable.
grep -q 'SHH_SALONS' "$com" && ko "commun.sh : le compte exige encore SHH_SALONS"
# Aucune valeur de secret en argument d'une commande externe (echo et printf sont internes).
grep -nE '(cat|echo|printf)[^|]*\$(v1|v2)\b' "$here/secret.sh" | grep -v 'printf -v' && ko "secret.sh : valeur affichée"
grep -qE 'read -rs -p "Valeur' "$here/secret.sh" || ko "secret.sh : saisie non masquée"
grep -qE '^\[ -t 0 \] \|\|' "$here/secret.sh" || ko "secret.sh : terminal non exigé"
grep -q '\[ ! -t 1 \]' "$here/lien-acces.sh" || ko "lien-acces.sh : terminal non exigé"
grep -q '\[ ! -t 0 \] || \[ ! -t 1 \]' "$here/admin-jeton.sh" || ko "admin-jeton.sh : terminal non exigé"
# Décision du propriétaire du 6 décembre (n° 36) : deverrouiller.sh exige un terminal et laisse
# cryptsetup demander la phrase lui-même (jamais lue, passée ni écrite par le script) ; options
# de montage fixes ; volume par UUID. preparer-machine.sh demande « o/N » avant tout changement.
d=$here/deverrouiller.sh
grep -q '{ \[ -t 0 \] && \[ -t 1 \]; } || die' "$d" || ko "deverrouiller.sh : terminal non exigé"
grep -qx '	cryptsetup open "$dev" "$nom" || die .*' "$d" || ko "deverrouiller.sh : ouverture du volume changée"
grep -nE 'read |--key-file|--passphrase|<<<' "$d" && ko "deverrouiller.sh : lit ou passe la phrase"
grep -q 'mount -o noatime,nodev,nosuid,noexec "/dev/mapper/$nom"' "$d" || ko "deverrouiller.sh : options de montage"
grep -q '/dev/disk/by-uuid/' "$d" || ko "deverrouiller.sh : volume pas désigné par UUID"
grep -q "Appliquer ces %d réglages ? \[o/N\]" "$here/preparer-machine.sh" || ko "preparer-machine.sh : pas de confirmation"
# Sans aucune clé autorisée, les mots de passe SSH ne sont pas coupés (plus aucun accès sinon).
eval "$(sed -n '/^cle_presente() {/,/^}/p' "$here/preparer-machine.sh")"
mkdir -p "$work/cles/etc" "$work/cles/home/debian/.ssh"
printf 'root:x:0:0::/root:/bin/bash\ndebian:x:1000:1000::/home/debian:/bin/bash\n' >"$work/cles/etc/passwd"
printf '# ssh-ed25519 AAAAretiree\n' >"$work/cles/home/debian/.ssh/authorized_keys"
cle_presente "$work/cles" && ko "preparer-machine.sh : clé en commentaire prise pour une clé"
printf 'ssh-ed25519 AAAAessai moi\n' >>"$work/cles/home/debian/.ssh/authorized_keys"
cle_presente "$work/cles" || ko "preparer-machine.sh : clé autorisée non vue"
grep -qE 'secret\.sh|read -rs' "$here/preparer-machine.sh" && ko "preparer-machine.sh : demande un secret"

# --- 5. Pour de vrai, en root : espace de montage à part ----------------------------------------
if [ "$moi" != 0 ] || ! command -v unshare >/dev/null 2>&1 || ! command -v python3 >/dev/null 2>&1 ||
	! unshare -m sh -c "mount -t tmpfs none $work" 2>/dev/null; then
	echo "test-outils : outils sous root non essayés (root, unshare et python3 exigés : sudo deploy/test-outils.sh)" >&2
	sautes="${sautes:-} outils sous root,"
else
	etc_avant=$(find /etc/shhdrop -mindepth 1 -maxdepth 1 -printf '%f\n' 2>/dev/null | sort | tr '\n' ' ')
	k=$work/kit
	mkdir -p "$k/deploy" "$work/vol" "$work/ov-u" "$work/ov-w"
	cp -a "$here/." "$k/deploy/"
	rm -rf "$k/deploy/shhcheck" "$k/deploy/.env" "$k/deploy/.release"* "$k/deploy/.preprod" "$k/deploy/.provenance"
	# Terminal simulé : attend chaque invite, puis envoie la réponse (jamais d'écho du secret,
	# read -s coupe l'écho avant l'invite) ; écrit tout ce que le terminal a affiché.
	cat >"$work/pty.py" <<'EOF'
import os, pty, select, signal, sys, time
args = sys.argv[1:]
sep = args.index("--")
cmd, paires = args[:sep], args[sep + 1:]
pid, fd = pty.fork()
if pid == 0:
    os.execv(cmd[0], cmd)
out = b""
def lire(motif, t):
    global out
    fin = time.time() + t
    while (motif is None or motif not in out) and time.time() < fin:
        r, _, _ = select.select([fd], [], [], 0.1)
        if r:
            try:
                d = os.read(fd, 65536)
            except OSError:
                return True
            if not d:
                return True
            out += d
for i in range(0, len(paires), 2):
    motif = paires[i].encode()
    lire(motif, 20)
    out = out.replace(motif, motif.replace(b" ", b"\x01"), 1)
    os.write(fd, paires[i + 1].encode() + b"\r")
if not lire(None, 30):
    os.kill(pid, signal.SIGKILL)
_, st = os.waitpid(pid, 0)
sys.stdout.buffer.write(out.replace(b"\x01", b" "))
sys.exit(os.waitstatus_to_exitcode(st))
EOF
	cat >"$work/ns.sh" <<'EOF'
set -u
mount -t tmpfs -o mode=0755 none "$W/vol"
mount -t overlay overlay -o "lowerdir=/etc,upperdir=$W/ov-u,workdir=$W/ov-w" /etc
rm -rf /etc/shhdrop
install -d -o root -g root -m 0755 /etc/shhdrop
install -d -o root -g 65532 -m 0750 "$W/vol/secrets"
install -d -o 65532 -g 65532 -m 0700 "$W/vol/data"
D=$K/deploy
cat >"$D/.env" <<FIN
SHH_DOMAIN=shhgone.com
SHH_DATA_ROOT=$W/vol
SHH_PREPROD=1
SHH_PREPROD_PAIEMENT=1
SHH_PREPROD_PAIEMENT_ESSAI=1
FIN
chmod 0644 "$D/.env"
pty() { python3 -I "$W/pty.py" "$@"; }
o=$W/o
# secret.sh
GH=github_pat_11ABCDEFG0123456789_VALEURTEST_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTU
GH2=github_pat_11ABCDEFG0123456789_VALEURREMPL_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRS
pty "$D/secret.sh" alerte_github_jeton -- "Valeur : " VALEURFORME0123456789 "confirmer : " VALEURFORME0123456789 >"$o-forme" 2>&1; echo $? >"$o-forme.code"
pty "$D/secret.sh" shh_stripe_cle -- >"$o-retire" 2>&1; echo $? >"$o-retire.code"
pty "$D/secret.sh" shh_nowpayments_cle -- >"$o-retire2" 2>&1; echo $? >"$o-retire2.code"
pty "$D/secret.sh" alerte_github_jeton -- "Valeur : " "$GH" "confirmer : " "${GH}x" >"$o-diff" 2>&1; echo $? >"$o-diff.code"
pty "$D/secret.sh" alerte_github_jeton -- "Valeur : " " $GH " "confirmer : " "$GH" >"$o-bon" 2>&1; echo $? >"$o-bon.code"
stat -c '%u:%g %a' /etc/shhdrop/alerte_github_jeton >"$o-bon.stat" 2>&1
cat /etc/shhdrop/alerte_github_jeton >"$o-bon.contenu" 2>&1
pty "$D/secret.sh" alerte_github_jeton -- >"$o-encore" 2>&1; echo $? >"$o-encore.code"
cat /etc/shhdrop/alerte_github_jeton >"$o-encore.contenu" 2>&1
pty "$D/secret.sh" --remplacer alerte_github_jeton -- "Valeur : " "$GH2" "confirmer : " "$GH2" >"$o-rempl" 2>&1; echo $? >"$o-rempl.code"
cat /etc/shhdrop/alerte_github_jeton >"$o-rempl.contenu" 2>&1
pty "$D/secret.sh" alerte_smtp_mdp -- "Valeur : " "VALEURSMTP mdp" "confirmer : " "VALEURSMTP mdp" >"$o-smtp" 2>&1; echo $? >"$o-smtp.code"
stat -c '%u:%g %a' /etc/shhdrop/alerte_smtp_mdp >"$o-smtp.stat" 2>&1
cat /etc/shhdrop/alerte_smtp_mdp >"$o-smtp.contenu" 2>&1
printf 'VALEURTUYAU0123456789\nVALEURTUYAU0123456789\n' | "$D/secret.sh" alerte_smtp_mdp >"$o-tuyau" 2>&1; echo $? >"$o-tuyau.code"
pty "$D/secret.sh" shh_turn_secret -- >"$o-tire" 2>&1; echo $? >"$o-tire.code"
pty "$D/secret.sh" --liste -- >"$o-liste" 2>&1; echo $? >"$o-liste.code"
# secrets_auto (commun.sh, comme preflight l'appelle) : tout tiré, puis tout présent.
auto() { (cd "$D" && here=$PWD jeton_preprod=installer bash -c '. ./commun.sh && secrets_auto && printf "%s" "$SHH_PREPROD_JETON" >"$1"' _ "$1"); }
auto "$o-auto1.jeton" >"$o-auto1" 2>&1; echo $? >"$o-auto1.code"
for f in shh_comptes_cle shh_salons_cle shh_turn_secret; do stat -c "$f %u:%g %a %s" "$W/vol/secrets/$f"; done >"$o-auto1.stat" 2>&1
stat -c 'preprod-jeton %u:%g %a %s' /etc/shhdrop/preprod-jeton >>"$o-auto1.stat" 2>&1
cat "$W/vol/secrets/shh_comptes_cle" "$W/vol/secrets/shh_salons_cle" "$W/vol/secrets/shh_turn_secret" /etc/shhdrop/preprod-jeton | sha256sum >"$o-auto1.somme"
auto "$o-auto2.jeton" >"$o-auto2" 2>&1; echo $? >"$o-auto2.code"
cat "$W/vol/secrets/shh_comptes_cle" "$W/vol/secrets/shh_salons_cle" "$W/vol/secrets/shh_turn_secret" /etc/shhdrop/preprod-jeton | sha256sum >"$o-auto2.somme"
# Secret du relais tiré avant l'isolement du relais (0400) : ouvert au groupe (0440), même valeur.
chmod 0400 "$W/vol/secrets/shh_turn_secret"
auto "$o-auto4.jeton" >"$o-auto4" 2>&1; echo $? >"$o-auto4.code"
stat -c '%u:%g %a' "$W/vol/secrets/shh_turn_secret" >"$o-auto4.stat" 2>&1
cat "$W/vol/secrets/shh_comptes_cle" "$W/vol/secrets/shh_salons_cle" "$W/vol/secrets/shh_turn_secret" /etc/shhdrop/preprod-jeton | sha256sum >"$o-auto4.somme"
# Base de comptes sans sa clé (restauration incomplète) : refus, rien n'est tiré.
mv "$W/vol/secrets/shh_comptes_cle" "$W/cle-de-cote"
touch "$W/vol/data/comptes.db"
auto "$o-auto3.jeton" >"$o-auto3" 2>&1; echo $? >"$o-auto3.code"
[ ! -e "$W/vol/secrets/shh_comptes_cle" ]; echo $? >"$o-auto3.absente"
mv "$W/cle-de-cote" "$W/vol/secrets/shh_comptes_cle"
# Anciens prestataires (Stripe et PayPal, D42-44 ; NOWPayments, D42-52) : un ancien secret ou une
# ancienne variable fait refuser (commun.sh).
retire() { (cd "$D" && here=$PWD jeton_preprod=sans bash -c '. ./commun.sh && refuser_secrets_retires'); }
retire >"$o-ret0" 2>&1; echo $? >"$o-ret0.code"
printf 'VALEURANCIEN0123456789\n' >"$W/vol/secrets/shh_paypal_secret"
retire >"$o-ret1" 2>&1; echo $? >"$o-ret1.code"
rm -f "$W/vol/secrets/shh_paypal_secret"
ln -s /dev/null "$W/vol/secrets/shh_stripe_cle"
retire >"$o-ret2" 2>&1; echo $? >"$o-ret2.code"
rm -f "$W/vol/secrets/shh_stripe_cle"
printf 'SHH_PAYPAL_PLANS=plus-mois=P-VALEURPLAN\n' >>"$D/.env"
retire >"$o-ret3" 2>&1; echo $? >"$o-ret3.code"
sed -i '/^SHH_PAYPAL_PLANS=/d' "$D/.env"
printf 'SHH_STRIPE_TAXE=1\n' >>"$D/.env"
retire >"$o-ret4" 2>&1; echo $? >"$o-ret4.code"
sed -i '/^SHH_STRIPE_TAXE=/d' "$D/.env"
printf 'VALEURANCIEN0123456789\n' >"$W/vol/secrets/shh_nowpayments_ipn"
retire >"$o-ret7" 2>&1; echo $? >"$o-ret7.code"
rm -f "$W/vol/secrets/shh_nowpayments_ipn"
ln -s /dev/null "$W/vol/secrets/shh_nowpayments_cle"
retire >"$o-ret8" 2>&1; echo $? >"$o-ret8.code"
rm -f "$W/vol/secrets/shh_nowpayments_cle"
# OxaPay (retiré, D42-121) : son ancien secret est dit, sans bloquer.
printf 'VALEURANCIEN0123456789\n' >"$W/vol/secrets/shh_oxapay_cle"
retire >"$o-ret11" 2>&1; echo $? >"$o-ret11.code"
rm -f "$W/vol/secrets/shh_oxapay_cle"
printf 'SHH_NOWPAYMENTS_CLE_FILE=/run/secrets/shh_nowpayments_cle\n' >>"$D/.env"
retire >"$o-ret9" 2>&1; echo $? >"$o-ret9.code"
sed -i '/^SHH_NOWPAYMENTS_CLE_FILE=/d' "$D/.env"
# D42-53 : SHH_TVA retiré (franchise en base de TVA) ; une ancienne ligne fait refuser.
printf 'SHH_TVA=france\n' >>"$D/.env"
retire >"$o-ret10" 2>&1; echo $? >"$o-ret10.code"
sed -i '/^SHH_TVA=/d' "$D/.env"
# Mise à jour depuis une version d'avant D42-44 : l'ancien script exportait SHH_HOTE_STRIPE et
# SHH_HOTE_PAYPAL avant de relancer celui du commit vérifié. Hérités de l'environnement, ils ne
# font pas refuser (constaté sur le serveur le 1er décembre) ; posés dans deploy/.env, si.
SHH_HOTE_STRIPE=api.stripe.com SHH_HOTE_PAYPAL=api-m.paypal.com SHH_HOTE_NOWPAYMENTS=api.nowpayments.io \
	SHH_NOWPAYMENTS_CLE_FILE=/run/secrets/shh_nowpayments_cle SHH_NOWPAYMENTS_IPN_FILE=/run/secrets/shh_nowpayments_ipn \
	retire >"$o-ret5" 2>&1; echo $? >"$o-ret5.code"
printf 'SHH_HOTE_PAYPAL=api-m.paypal.com\n' >>"$D/.env"
retire >"$o-ret6" 2>&1; echo $? >"$o-ret6.code"
sed -i '/^SHH_HOTE_PAYPAL=/d' "$D/.env"
# lien-acces.sh
"$D/lien-acces.sh" >"$o-lien-tuyau" 2>&1; echo $? >"$o-lien-tuyau.code"
pty "$D/lien-acces.sh" -- "effacer l'écran. " "" >"$o-lien" 2>&1; echo $? >"$o-lien.code"
# admin-jeton.sh (aucune version installée : rien à réinstaller)
"$D/admin-jeton.sh" </dev/null >"$o-admin-tuyau" 2>&1; echo $? >"$o-admin-tuyau.code"
printf 'SHH_ADMIN_TOKEN=ancien\n' >>"$D/.env"
# Jeton tapé deux fois, sans écho (audit du 5 décembre 2026) : différent, trop court, puis bon.
JA=VALEURADMIN-0123456789abcdefghijKLMNOP
pty "$D/admin-jeton.sh" -- "Jeton : " "$JA" "confirmer : " "${JA}x" >"$o-admin-diff" 2>&1; echo $? >"$o-admin-diff.code"
pty "$D/admin-jeton.sh" -- "Jeton : " VALEURADMIN-court "confirmer : " VALEURADMIN-court >"$o-admin-court" 2>&1; echo $? >"$o-admin-court.code"
pty "$D/admin-jeton.sh" -- "Jeton : " "$JA" "confirmer : " "$JA" >"$o-admin" 2>&1; echo $? >"$o-admin.code"
cp "$D/.env" "$o-admin.env"
stat -c '%u %a' "$D/.env" >"$o-admin.stat"
pty "$D/admin-jeton.sh" -- >"$o-admin2" 2>&1; echo $? >"$o-admin2.code"
cmp -s "$D/.env" "$o-admin.env"; echo $? >"$o-admin2.inchange"
# etat.sh
pty "$D/etat.sh" -- >"$o-etat" 2>&1; echo $? >"$o-etat.code"
cat /etc/shhdrop/preprod-jeton >"$o-jeton-final"
EOF
	W=$work K=$k unshare -m bash "$work/ns.sh" || ko "outils sous root : banc interrompu"
	o=$work/o
	code() { cat "$o-$1.code" 2>/dev/null; }
	attendu() { # <cas> <code> <motif>
		[ "$(code "$1")" = "$2" ] || ko "$1 : code $(code "$1") (attendu $2) : $(tr -d '\r' <"$o-$1")"
		grep -qF -- "$3" "$o-$1" || ko "$1 : « $3 » absent de : $(tr -d '\r' <"$o-$1")"
	}
	GH=github_pat_11ABCDEFG0123456789_VALEURTEST_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTU
	GH2=github_pat_11ABCDEFG0123456789_VALEURREMPL_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRS
	attendu forme 1 "jeton GitHub « fine-grained » attendu"
	attendu retire 2 "nom inconnu"
	attendu retire2 2 "nom inconnu"
	attendu diff 1 "les deux saisies diffèrent"
	attendu bon 0 "Enregistré : alerte_github_jeton"
	[ "$(cat "$o-bon.stat")" = "0:0 600" ] || ko "secret.sh : droits $(cat "$o-bon.stat")"
	[ "$(cat "$o-bon.contenu")" = "$GH" ] || ko "secret.sh : contenu écrit faux"
	attendu encore 1 "existe déjà"
	[ "$(cat "$o-encore.contenu")" = "$GH" ] || ko "secret.sh : secret existant écrasé"
	attendu rempl 0 "Enregistré : alerte_github_jeton"
	[ "$(cat "$o-rempl.contenu")" = "$GH2" ] || ko "secret.sh --remplacer : non remplacé"
	attendu smtp 0 "Enregistré : alerte_smtp_mdp"
	[ "$(cat "$o-smtp.stat")" = "0:0 600" ] || ko "secret.sh smtp : droits $(cat "$o-smtp.stat")"
	[ "$(cat "$o-smtp.contenu")" = "VALEURSMTP mdp" ] || ko "secret.sh smtp : contenu faux"
	attendu tuyau 1 "saisie au clavier exigée"
	attendu tire 1 "tiré par la machine"
	attendu liste 0 "Secrets (valeurs jamais affichées)"
	grep -qE '^  alerte_github_jeton +présent' "$o-liste" || ko "--liste : alerte_github_jeton non présent"
	grep -qE '^  shh_comptes_cle +absent' "$o-liste" || ko "--liste : shh_comptes_cle non absent"
	grep -q "aucun prestataire, aucune vente" "$o-liste" || ko "--liste : prestataire du paiement non dit"
	grep -qE '^  alerte_smtp_mdp +présent' "$o-liste" || ko "--liste : alerte_smtp_mdp non présent"
	attendu auto1 0 "compte : clé du serveur : créé"
	grep -qx "appels : secret du relais : créé" "$o-auto1" || ko "secrets_auto : relais non créé ($(cat "$o-auto1"))"
	grep -qx "salons : clé maîtresse : créé" "$o-auto1" || ko "secrets_auto : clé des salons non créée ($(cat "$o-auto1"))"
	grep -qx "préproduction : jeton d'accès : créé" "$o-auto1" || ko "secrets_auto : jeton non créé"
	printf 'shh_comptes_cle 65532:65532 400 32\nshh_salons_cle 65532:65532 400 32\nshh_turn_secret 65532:65532 440 49\npreprod-jeton 0:0 600 65\n' |
		cmp -s - "$o-auto1.stat" || ko "secrets_auto : droits $(cat "$o-auto1.stat")"
	[ "$(cat "$o-auto1.jeton")" = "$(cat "$o-jeton-final")" ] || ko "secrets_auto : jeton tiré non donné à Caddy"
	attendu auto2 0 "compte : clé du serveur : présent"
	if ! grep -qx "appels : secret du relais : présent" "$o-auto2" || ! grep -qx "salons : clé maîtresse : présent" "$o-auto2" || ! grep -qx "préproduction : jeton d'accès : présent" "$o-auto2"; then
		ko "secrets_auto (2e fois) : $(cat "$o-auto2")"
	fi
	grep -q créé "$o-auto2" && ko "secrets_auto : recréé"
	cmp -s "$o-auto1.somme" "$o-auto2.somme" || ko "secrets_auto : secret existant écrasé"
	attendu auto4 0 "appels : secret du relais : présent"
	[ "$(cat "$o-auto4.stat")" = "65532:65532 440" ] || ko "secret du relais 0400 non ouvert au groupe : $(cat "$o-auto4.stat")"
	cmp -s "$o-auto1.somme" "$o-auto4.somme" || ko "secret du relais changé en l'ouvrant au groupe"
	attendu auto3 1 "remettre la clé depuis sa copie hors ligne"
	[ "$(cat "$o-auto3.absente")" = 0 ] || ko "secrets_auto : clé tirée alors qu'une base de comptes existe"
	attendu lien-tuyau 1 "le lien est un secret"
	attendu lien 0 "https://shhgone.com/acces/$(cat "$o-jeton-final")"
	[ "$(code ret0)" = 0 ] || ko "secrets retirés : refus sans ancien secret ($(cat "$o-ret0"))"
	attendu ret1 1 "shh_paypal_secret ne sert plus"
	attendu ret2 1 "shh_stripe_cle ne sert plus"
	attendu ret3 1 "SHH_PAYPAL_PLANS ne sert plus"
	attendu ret4 1 "SHH_STRIPE_TAXE ne sert plus"
	[ "$(code ret5)" = 0 ] || ko "variables héritées d'une ancienne version : refus à tort ($(cat "$o-ret5"))"
	attendu ret6 1 "SHH_HOTE_PAYPAL ne sert plus"
	attendu ret7 1 "shh_nowpayments_ipn ne sert plus (NOWPayments est retiré"
	attendu ret8 1 "shh_nowpayments_cle ne sert plus"
	attendu ret9 1 "SHH_NOWPAYMENTS_CLE_FILE ne sert plus"
	attendu ret10 1 "SHH_TVA ne sert plus (franchise en base de TVA, aucun réglage, D42-53) : effacer la ligne SHH_TVA"
	attendu ret11 0 "shh_oxapay_cle ne sert plus"
	attendu admin-tuyau 1 "le jeton est un secret"
	attendu admin 0 "ssh -N -L 127.0.0.1:9191:172.30.53.2:9191"
	# Décision du propriétaire du 6 décembre (n° 36) : bloc ~/.ssh/config du tunnel, sans secret.
	attendu admin 0 "LocalForward 127.0.0.1:9191 172.30.53.2:9191"
	attendu admin 0 "ssh -N shhgone-admin"
	attendu admin-diff 1 "les deux saisies diffèrent"
	attendu admin-court 1 "32 caractères au moins"
	jt=VALEURADMIN-0123456789abcdefghijKLMNOP # même valeur que JA du banc (ns.sh, autre shell)
	grep -qx "SHH_ADMIN_TOKEN_SHA256=$(printf '%s' "$jt" | sha256sum | cut -c1-64)" "$o-admin.env" || ko "admin-jeton.sh : empreinte fausse"
	grep -qF "$jt" "$o-admin.env" && ko "admin-jeton.sh : jeton écrit dans deploy/.env"
	grep -qx 'SHH_ADMIN_LISTEN=172.30.53.2:9191' "$o-admin.env" || ko "admin-jeton.sh : SHH_ADMIN_LISTEN absent"
	grep -q 'SHH_ADMIN_TOKEN=' "$o-admin.env" && ko "admin-jeton.sh : jeton en clair gardé"
	grep -qx 'SHH_PREPROD_PAIEMENT_ESSAI=1' "$o-admin.env" || ko "admin-jeton.sh : autres réglages perdus"
	[ "$(cat "$o-admin.stat")" = "0 644" ] || ko "admin-jeton.sh : droits de deploy/.env changés"
	attendu admin2 1 "un jeton existe déjà"
	[ "$(cat "$o-admin2.inchange")" = 0 ] || ko "admin-jeton.sh : deploy/.env changé sans --remplacer"
	attendu etat 0 "Mode : PRÉPRODUCTION"
	for m in "Volume chiffré" "Certificat HTTPS" "Disque" "Secrets" "paiement : activé, ESSAI" "aucun prestataire, aucune vente" "Mises à jour du système"; do
		grep -qF "$m" "$o-etat" || ko "etat.sh : « $m » absent"
	done
	grep -qE '^  shh_comptes_cle +présent' <(tr -d '\r' <"$o-etat") || ko "etat.sh : secrets non listés"
	# Aucune valeur de secret dans aucune sortie (sauf le lien, affiché exprès, sur un terminal
	# seulement ; le jeton du tableau de bord ne l'est plus).
	for v in VALEURADMIN VALEURANCIEN VALEURPLAN VALEURFORME VALEURTEST VALEURREMPL VALEURSMTP VALEURTUYAU; do
		grep -l "$v" "$o"-* 2>/dev/null | grep -vE 'contenu$' && ko "secret « $v » affiché"
	done
	j=$(cat "$o-jeton-final")
	grep -l "$j" "$o"-* 2>/dev/null | grep -vE '/o-(lien|jeton-final|auto[124]\.jeton)$' && ko "jeton de préproduction affiché ailleurs que par lien-acces.sh"
	[ "$(find /etc/shhdrop -mindepth 1 -maxdepth 1 -printf '%f\n' 2>/dev/null | sort | tr '\n' ' ')" = "$etc_avant" ] || ko "vrai /etc/shhdrop touché"
fi

# adresse_relais (commun.sh, 8 décembre) : jamais 127.0.0.1 (le pare-feu du relais y jette la
# réponse) ; SHH_TURN_IP si elle est sur la machine, sinon la source de la route par défaut.
ar=$(sed -n '/^adresse_relais() {/,/^}/p' "$here/commun.sh")
if [ -z "$ar" ]; then ko "commun.sh : adresse_relais absente"; else
	(
		eval "$ar"
		# shellcheck disable=SC2329 # appelée par adresse_relais (eval)
		ip() {
			case "$*" in
			"-4 -o addr show") printf '1: lo    inet 127.0.0.1/8 scope host lo\n2: eth0    inet 203.0.113.7/24 brd 203.0.113.255 scope global eth0\n' ;;
			"-4 route get 1.1.1.1") printf '1.1.1.1 via 203.0.113.1 dev eth0 src %s uid 0\n    cache\n' "${SOURCE_ROUTE:-203.0.113.7}" ;;
			esac
		}
		[ "$(SHH_TURN_IP='' adresse_relais)" = 203.0.113.7 ] || echo "sans SHH_TURN_IP : pas la route par défaut"
		[ "$(SHH_TURN_IP=203.0.113.7 adresse_relais)" = 203.0.113.7 ] || echo "SHH_TURN_IP de la machine : ignorée"
		[ "$(SHH_TURN_IP=198.51.100.9 adresse_relais)" = 203.0.113.7 ] || echo "SHH_TURN_IP hors machine (routeur) : prise telle quelle"
		[ "$(SHH_TURN_IP=203.0.113.70 SOURCE_ROUTE=203.0.113.7 adresse_relais)" = 203.0.113.7 ] || echo "SHH_TURN_IP préfixe d'une adresse de la machine : prise"
		[ -z "$(SHH_TURN_IP='' SOURCE_ROUTE=127.0.0.1 adresse_relais)" ] || echo "127.0.0.1 rendue"
	) >"$work/adresse-relais.txt" 2>&1
	[ ! -s "$work/adresse-relais.txt" ] || ko "adresse_relais : $(cat "$work/adresse-relais.txt")"
fi
# ressources_machine (commun.sh) : Caddy porte tous les téléphones que le serveur accepte (20 % de
# GOMEMLIMIT à 64 Kio, 20 000 au plus : config/capacity.go), à 128 Kio chacun, et 256 Mio de plus.
rm_f=$(sed -n '/^ressources_machine() {/,/^}/p' "$here/commun.sh")
if [ -z "$rm_f" ]; then ko "commun.sh : ressources_machine absente"; else
	for gio in 4 8 16 64 256; do
		# shellcheck disable=SC2329 # appelées par ressources_machine (eval)
		(
			die() { echo "$*"; exit 1; }
			awk() { echo $((gio * 1024 * 1024)); }
			nproc() { echo 4; }
			eval "$rm_f"
			ressources_machine
			tel=$((${SHH_SERVEUR_GOMEM%MiB} * 1024 / 5 / 64))
			tel=$((tel > 20000 ? 20000 : tel))
			[ "${SHH_CADDY_MEM%m}" -ge $((tel / 8 + 256)) ] || echo "$gio Gio : $SHH_CADDY_MEM pour $tel téléphones"
			[ $((${SHH_CADDY_MEM%m} + ${SHH_SERVEUR_MEM%m})) -le $((gio * 512)) ] || echo "$gio Gio : plus de la moitié de la machine"
		)
	done >"$work/ressources.txt" 2>&1
	[ ! -s "$work/ressources.txt" ] || ko "ressources_machine : $(cat "$work/ressources.txt")"
fi
# sauvegarder.sh : « ok » (fichier de la dernière réussite) jamais masqué par une variable locale.
grep -nE 'local .*\bok\b' "$here/sauvegarder.sh" && ko "sauvegarder.sh : « local ok » masque le fichier de la dernière réussite"
# integrite_permis (commun.sh, 8 décembre) : « changé-droits » d'un fichier suivi et changé
# accepté si ses droits sur le disque sont exactement ceux du commit (0644 ou 0755, root) ;
# jamais pour d'autres droits.
ip_f=$(sed -n '/^integrite_permis() {/,/^}/p' "$here/commun.sh")
if [ -z "$ip_f" ]; then ko "commun.sh : integrite_permis absente"; elif [ "$(id -u)" = 0 ]; then
	(
		# shellcheck source=deploy/verrous.sh
		declare -F git_sur >/dev/null || . "$here/verrous.sh"
		eval "$ip_f"
		depot=$work/permis
		mkdir -p "$depot/d"
		git -C "$depot" init -q
		printf 'a\n' >"$depot/d/a.sh" && chmod 0755 "$depot/d/a.sh"
		printf 'b\n' >"$depot/b.txt" && chmod 0644 "$depot/b.txt"
		git -C "$depot" add -A
		git -C "$depot" -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -q -m un
		c1=$(git -C "$depot" rev-parse HEAD)
		printf 'a2\n' >"$depot/d/a.sh" && printf 'b2\n' >"$depot/b.txt" && printf 'c\n' >"$depot/c.txt"
		git -C "$depot" add -A
		git -C "$depot" -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -q -m deux
		chmod 0755 "$depot/d/a.sh"
		chmod 0600 "$depot/b.txt"
		chmod 0644 "$depot/c.txt"
		r=$(apres_tri='' integrite_permis "$c1")
		grep -cx "changé-droits : $depot/d/a.sh" <<<"$r" >/dev/null || echo "0755 du commit : refusé"
		grep -cx "changé-droits : $depot/c.txt" <<<"$r" >/dev/null || echo "0644 du commit (fichier ajouté) : refusé"
		grep -cx "changé-droits : $depot/b.txt" <<<"$r" >/dev/null && echo "0600 (pas celui du commit) : accepté"
		grep -cx "changé : $depot/b.txt" <<<"$r" >/dev/null || echo "changé : refusé"
		chmod 0664 "$depot/b.txt"
		r=$(apres_tri='' integrite_permis "$c1")
		grep -cx "changé-droits : $depot/b.txt" <<<"$r" >/dev/null && echo "0664 : accepté"
		true
	) >"$work/permis.txt" 2>&1
	[ ! -s "$work/permis.txt" ] || ko "integrite_permis : $(cat "$work/permis.txt")"
else
	sautes="${sautes:-} integrite_permis,"
fi
grep -c 'stun 127\.0\.0\.1' "$here/commun.sh" "$here/etat.sh" | grep -v ':0$' && ko "relais encore interrogé sur 127.0.0.1"

if [ "$echec" = 0 ]; then
	echo "test-outils : tous les essais passent${sautes:+ ; SAUTÉS :${sautes%,}}"
else
	exit 1
fi
