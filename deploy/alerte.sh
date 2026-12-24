#!/usr/bin/env bash
# Alerte de l'exploitant (spec §15.2 ; README §4, « Surveillance »), lancée toutes les 15 min par
# systemd/shhdrop-alerte.timer. Prévient par e-mail AVANT que le problème n'arrive, chaque sujet
# une urgence quand elle commence, puis au plus une fois par jour ; « À prévoir » sans e-mail
# (bilan du lundi) ; « de nouveau en ligne » une fois (décisions du propriétaire, 8 décembre) :
#
#   urgent (« URGENT ») :
#     redemarre      la machine a redémarré (accès possible : vérifier avant de déverrouiller)
#     volume         le volume chiffré n'est pas déverrouillé (site arrêté)
#     serveur        le contrôle de santé ne répond pas, ou Caddy ne répond pas en HTTPS
#     saturation     le serveur a refusé 10 000 requêtes par la limite de débit, ou 1 000 faute
#                    de place, depuis le passage précédent (refus_debit, refus_capacite de /healthz)
#     signalements   au moins 5 signalements dans l'heure, d'au moins 3 connexions (reports_alert
#                    de /healthz)
#     salon-signale-grave  un salon vivant signalé pour terrorisme ou abus sexuels sur mineurs
#                    (salon_signale_grave de /healthz ; décision du propriétaire du 6 décembre),
#                    sans rappel (décision du 14 décembre)
#     disque         données ou système à 90 % ou plus ; inodes à 90 % ou plus
#     memoire        moins de 10 % de mémoire disponible
#     conteneur      un conteneur « unhealthy » ou qui redémarre en boucle
#     certificat     certificat TLS du site à moins de 7 jours de sa fin (36 h pour un
#                    certificat de 6 jours, profil « shortlived »)
#     domaine        nom de domaine à moins de 7 jours de son échéance
#     hebergement    serveur loué à moins de 7 jours de son échéance (SHH_SERVEUR_ECHEANCE)
#     dns            le nom de domaine ne pointe plus vers cette machine, ou ne se résout plus
#     relais-pare-feu  règles nftables qui isolent le relais d'appel absentes
#     sauvegarde     aucune sauvegarde réussie depuis 26 h
#     smart          un disque annonce une panne (smartctl)
#     integrite-differences  le contrôle d'intégrité de la nuit a trouvé des différences (rappel ;
#                    la liste des chemins est dans l'e-mail « URGENT intégrité » d'integrite.sh)
#     integrite-muette  ce contrôle n'a pas tourné depuis 36 h (coupé ?)
#     piege          un piège a été ouvert (drapeau « piege » de pieges.sh, qui a déjà envoyé
#                    l'e-mail tout de suite) : rappel une fois par jour tant que le drapeau est là
#     pieges-muets   pièges posés (/etc/shhdrop/pieges) mais leur surveillance ne tourne pas
#                    (shhdrop-pieges.service), ou liste vide, ou liste disparue après avoir été
#                    vue (drapeau « pieges-pose » de pieges.sh poser, moins de 15 min : en pose)
#     audit-muet     enregistrement des commandes posé, mais auditd arrêté ou règles non
#                    verrouillées (auditctl -s), fichier des règles disparu après avoir été vu,
#                    ou journal d'audit tourné qui couvre moins de 6 h (vidé de force ?)
#     ssh-non-envoye e-mail d'une connexion SSH raté (ssh-connexion.sh l'a noté, sans adresse,
#                    dans <dossier du registre>/non-envoye) : envoyé à ce passage
#   signalement (« Signalement ») :
#     salon-signale  un salon vivant signalé (salon_signale de /healthz), sans rappel
#
#   L'état « integrite-muette » part aussi si l'état du contrôle d'intégrité disparaît après
#   avoir été vu (vu-integrite ; de même vu-pieges, vu-audit).
#   audit-muet et pieges-muets : leur début (heure Unix) est gardé dans <clé>-depuis, écrit dès
#   le premier constat même si l'e-mail ne part pas, jamais déplacé par un rappel, effacé au
#   retour à la normale ; urgence.sh et deverrouiller.sh le lisent comme drapeau du signal (A3,
#   A4) et comme début de la fenêtre de l'enquête (A10) (I5, I6).
#   et, en URGENT aussi, une fois par jour :
#     certificat-inconnu  un certificat émis pour le nom ou pour www.<nom> ces 3 derniers jours
#                    n'est pas l'un de ceux que sert le site (journaux publics Certificate
#                    Transparency, via crt.sh)
#   à prévoir (« À prévoir ») :
#     disque-bientot  75 % ou plus, ou plein (90 %) dans moins de 14 jours au rythme du jour
#     certificat-bientot  moins de 21 jours (Caddy renouvelle à 30 : le renouvellement échoue)
#     domaine-bientot / hebergement-bientot  moins de 45 jours avant l'échéance
#     domaine-illisible  l'échéance du domaine ne se lit plus (RDAP), ni SHH_DOMAINE_ECHEANCE
#     maj-securite   mises à jour de sécurité du système en attente
#     redemarrage    redémarrage demandé par une mise à jour (noyau, bibliothèques)
#     horloge        horloge non synchronisée (NTP) : échéances et codes à usage unique faussés
#     unites         une unité systemd en échec (sauvegarde, minuteur…)
#     charge         charge moyenne sur 15 min au-dessus de deux fois le nombre de cœurs
#   (plus de rappel mensuel « essaie une restauration » : retiré le 8 décembre 2026, décision du
#   propriétaire ; l'essai reste décrit au README §12.5 et par « urgence.sh restauration ».)
#   bilan            chaque lundi, même sans problème : un seul e-mail résumé, en sections
#                    (intégrité, mises à jour à faire dont résultats de securite.yml et Dependabot,
#                    santé avec dates et états réels, connexions SSH de la semaine), un verdict
#                    ✅ ⚠️ ❌ par ligne.
#                    S'il n'arrive pas le lundi, c'est l'alerte elle-même qui ne marche plus.
#                    Dit aussi l'état des défenses (pièges, phrase, audit, intégrité, journal
#                    d'audit) : « Tout est OK » seulement si elles sont en place.
#
#   alerte.sh --essai  un e-mail d'essai (phrase en tête), rien d'autre : code 0 envoyé, 1 raté,
#                    2 aucun destinataire (SHH_ALERTE_A absente).
# Un envoi raté (tout e-mail de courriel.sh) est noté dans <état>/envoi-echec : le bilan,
# deploy/etat.sh (et deploy.sh) l'affichent avec la commande d'essai ; effacé au premier envoi réussi.
# Rythme (bruit) : après un redémarrage, un seul URGENT « redemarre » (avec l'état du volume) ; ni
# « volume » ni « serveur » en plus (volume fermé : la cause est dite ; 30 min après un démarrage
# ou une réouverture du volume, le serveur démarre) ; « serveur » se tait aussi pendant une
# installation (verrou de deploy.sh) et un site coupé exprès. Un état daté de plus de 5 min dans
# le futur (horloge corrigée) est périmé. Contrôles de sécurité (intégrité, pièges, audit, SSH)
# AVANT ceux qui passent par le réseau, chaque commande qui peut bloquer sous « timeout ».
# Disque plein : un état qui ne s'écrit pas est gardé en mémoire (/run/shhdrop-alerte) ; jamais
# d'arrêt. Un seul passage à la fois (verrou dans l'état).
#
# Modèle des e-mails de problème (conception 2026-12-08, §5 et §6) : « Raison : <une phrase> »,
# une explication, puis « À faire : » et la commande « sudo <dépôt>/deploy/urgence.sh <cas> »
# (chemin réel du dépôt, calculé : jamais /opt/shhdrop en dur ; cas_de donne le cas de chaque
# clé, CAS_URGENCE la liste des cas). Objets clairs, sans nom technique.
# Drapeau « couper-volontaire » (dans SHH_ALERTE_ETAT, secondes Unix, écrit par
# urgence.sh couper) : site coupé exprès, les alertes du certificat se taisent et le bilan le dit.
#
# Aucune donnée d'utilisateur, aucune adresse IP : les e-mails ne contiennent que des sujets,
# des pourcentages, des nombres et des dates. L'état (dates d'envoi, un échantillon d'occupation
# du disque par jour) est dans SHH_ALERTE_ETAT (défaut /var/lib/shhdrop-alerte, StateDirectory).
#
# Réglages, dans deploy/.env :
#   SHH_ALERTE_A          adresse qui reçoit les alertes (par exemple contact@shhgone.com)
#   SHH_ALERTE_SMTP_HOST  fournisseur d'envoi des alertes (SMTP authentifié, TLS implicite sur 465)
#   SHH_ALERTE_SMTP_USER  identifiant SMTP réservé aux alertes ; son mot de passe dans
#                         /etc/shhdrop/alerte_smtp_mdp (root 0600, disque système : lisible après un
#                         redémarrage ; jamais une variable)
#   SHH_ALERTE_FROM       expéditeur (« Shhgone <alertes@shhgone.com> » ou une adresse)
#   Ces réglages ne servent qu'aux alertes de l'exploitant, envoyées depuis la machine : le
#   serveur Go et le compte (par passkey) n'envoient aucun e-mail, et
#   SHH_SMTP_* / SHH_MAIL_FROM (anciens réglages du compte) font refuser deploy.sh.
#   SHH_DOMAIN            nom du site (certificat, DNS, échéance du domaine)
#   SHH_DATA_ROOT         racine du volume chiffré (défaut /srv/shhdrop)
#   SHH_SERVEUR_ECHEANCE  (facultatif) date AAAA-MM-JJ de fin de la location du serveur
#   SHH_DOMAINE_ECHEANCE  (facultatif) date AAAA-MM-JJ de fin du domaine, si RDAP ne répond pas
#   SHH_SAUVEGARDE_URL    (de sauvegarder.sh) : sans elle, la sauvegarde n'est pas surveillée
# Sans SHH_ALERTE_A : rien n'est envoyé, le constat est écrit sur la sortie (journald en mémoire).
#
# Essais (deploy/test-alerte.sh) : SHH_ENV_FILE, SHH_ALERTE_ETAT, SHH_ALERTE_MAINTENANT (heure
# Unix), et une commande ou un fichier de remplacement par contrôle : SHH_ALERTE_SANTE,
# SHH_ALERTE_CADDY (code HTTP de l'accueil lu en local, 000 sans réponse), SHH_ALERTE_PARE_FEU,
# SHH_ALERTE_DF (sortie « pcent ipcent » d'un dossier), SHH_ALERTE_MEMINFO, SHH_ALERTE_LOADAVG,
# SHH_ALERTE_NPROC, SHH_ALERTE_DOCKER, SHH_ALERTE_CERT_FIN, SHH_ALERTE_CERT_DEBUT, SHH_ALERTE_CERT_SERIE, SHH_ALERTE_CERT_WWW (sortie « serial=… » du certificat de www), SHH_ALERTE_CT, SHH_ALERTE_CT_WWW, SHH_ALERTE_RDAP, SHH_ALERTE_DNS,
# SHH_ALERTE_IPS, SHH_ALERTE_SAUVEGARDE_OK, SHH_ALERTE_SMART, SHH_ALERTE_APT,
# SHH_ALERTE_REBOOT, SHH_ALERTE_RETARD, SHH_ALERTE_NTP, SHH_ALERTE_UNITES, SHH_ALERTE_BOOT_ID,
# SHH_ALERTE_DEMARRAGE, SHH_ALERTE_DEMARRAGE_SERVEUR (heure Unix du démarrage du serveur), SHH_ALERTE_MONTE (« oui » ou « non »), SHH_ALERTE_MDP_FICHIER,
# SHH_ALERTE_INTEGRITE, SHH_ALERTE_SSH, SHH_ALERTE_GITHUB (commande, chemin de l'API en $1),
# SHH_ALERTE_GITHUB_JETON, SHH_ALERTE_DIG (commande, arguments de dig), SHH_ALERTE_TEMPS,
# SHH_ALERTE_CERT_EMETTEUR ; SHH_PIEGES_LISTE (liste des pièges), SHH_ALERTE_PIEGES (sortie de
# « systemctl is-active shhdrop-pieges.service ») ; SHH_ALERTE_AUDIT (sortie de « auditctl -s »),
# SHH_ALERTE_AUDIT_REGLES, SHH_ALERTE_AUDIT_ATTENTE (fichiers), SHH_URGENCE_RACINE (traces sur le
# disque système, défaut /root/urgence) ; SHH_COURRIEL_ENVOI (courriel.sh) ; tableau de bord (D42-71) :
# SHH_ENTRETIEN_DIR (entretien.sh), SHH_ALERTE_RELEASE_COMMIT (fichier du commit en service),
# SHH_OSV_COMMANDE (dependances.sh) ; SHH_ALERTE_ETAT_SECOURS (état en mémoire, défaut
# /run/shhdrop-alerte), SHH_ALERTE_DEPLOY_VERROU (verrou de deploy.sh), SHH_ALERTE_AUDIT_JOURNAL
# (sortie « <heure Unix du plus ancien évènement> <nombre de fichiers> » du journal d'audit).
#
# Tableau de bord (D42-71, deploy/entretien.sh) : à chaque passage, la section « systeme » de
# entretien.json (mises à jour, redémarrage, retard) ; en dernier, une fois par jour, les failles
# connues des dépendances de la version en service (deploy/dependances.sh, base publique OSV).
set -euo pipefail
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
# Dossier réel du dépôt (commandes des e-mails) : jamais /opt/shhdrop en dur.
depot=$(cd "$here/.." && pwd)
die() { printf 'alerte : %s\n' "$*" >&2; exit 1; }
env_file=${SHH_ENV_FILE:-$here/.env}
[ -f "$env_file" ] || die "$env_file absent"
# Lu en NOM=valeur, jamais exécuté (lire-env.sh : refusé s'il n'est pas à root ou modifiable par
# d'autres).
# shellcheck source=deploy/lire-env.sh
. "$here/lire-env.sh"
lire_env "$env_file" 0 || die "$env_file refusé (voir ci-dessus)"
# shellcheck source=deploy/courriel.sh
. "$here/courriel.sh"
# shellcheck source=deploy/annonce.sh
. "$here/annonce.sh"
# shellcheck source=deploy/entretien.sh
. "$here/entretien.sh"
# shellcheck source=deploy/dependances.sh
. "$here/dependances.sh"
root=${SHH_DATA_ROOT:-/srv/shhdrop}
etat=${SHH_ALERTE_ETAT:-/var/lib/shhdrop-alerte}

# --- E-mail d'essai (sudo <dépôt>/deploy/alerte.sh --essai) -------------------------------------
case $# in
0) ;;
1) [ "$1" = --essai ] || {
	printf 'usage : alerte.sh [--essai]\n' >&2
	exit 64
} ;;
*)
	printf 'usage : alerte.sh [--essai]\n' >&2
	exit 64
	;;
esac
if [ "${1:-}" = --essai ]; then
	code=0
	courriel_envoyer Info essai "Raison : E-mail d'essai demandé le $(date -u '+%Y-%m-%d %H:%M UTC') (alerte.sh --essai).
Si tu lis ce message, les alertes de la machine te parviennent. Vérifie que la phrase en tête est bien la tienne : une vraie alerte la porte toujours. Rien à faire." \
		"Shhgone : e-mail d'essai des alertes" || code=$?
	if [ -n "${SHH_ALERTE_PHRASE:-}" ]; then ph="posée (en tête de l'e-mail)"; else ph="NON posée : sudo $depot/deploy/urgence.sh phrase"; fi
	case $code in
	0) printf 'alerte : e-mail d%sessai envoyé (regarde aussi les indésirables) ; phrase de reconnaissance : %s\n' "'" "$ph" ;;
	2)
		printf 'alerte : SHH_ALERTE_A absente de deploy/.env : AUCUNE alerte n%sest envoyée\n' "'" >&2
		exit 2
		;;
	3)
		printf 'alerte : ÉCHEC : SHH_ALERTE_A sans SHH_ALERTE_SMTP_HOST, SHH_ALERTE_SMTP_USER et SHH_ALERTE_FROM (deploy/.env)\n' >&2
		exit 1
		;;
	*)
		printf 'alerte : ÉCHEC de l%senvoi (voir ci-dessus : mot de passe SMTP, fournisseur, réseau)\n' "'" >&2
		exit 1
		;;
	esac
	exit 0
fi

mkdir -p "$etat" && chmod 0700 "$etat"
# Un seul passage à la fois (minuteur et lancement à la main) : le second sort sans rien faire.
# (Dossier non inscriptible : verrou ouvert en lecture seule, le passage continue.)
{ exec 8>>"$etat/verrou"; } 2>/dev/null || exec 8</dev/null
if ! flock -n 8 2>/dev/null; then
	printf 'alerte : un autre passage est en cours : rien à faire\n' >&2
	exit 0
fi

# État (dates d'envoi, caches) : écrit d'un coup (<nom>.neuf puis mv). Disque plein ou dossier
# non inscriptible (A6) : l'état va en mémoire (SHH_ALERTE_ETAT_SECOURS, défaut /run/shhdrop-alerte,
# effacé au redémarrage), qui l'emporte tant qu'il est plus récent ; jamais d'arrêt.
secours=${SHH_ALERTE_ETAT_SECOURS:-/run/shhdrop-alerte}
secours_dit=0
etat_fichier() {
	if [ -f "$secours/$1" ] && { [ ! -f "$etat/$1" ] || [ "$secours/$1" -nt "$etat/$1" ]; }; then
		printf '%s' "$secours/$1"
	else
		printf '%s' "$etat/$1"
	fi
}
# etat_frais <nom> : l'état existe et a été écrit il y a moins d'un jour (ni dans le futur).
etat_frais() {
	local f m
	f=$(etat_fichier "$1")
	[ -f "$f" ] || return 1
	m=$(stat -c %Y -- "$f" 2>/dev/null) || return 1
	[ $((now - m)) -lt $JOUR ] && [ $((m - now)) -le 300 ]
}
etat_existe() { [ -f "$secours/$1" ] || [ -f "$etat/$1" ]; }
etat_lire() {
	local f
	f=$(etat_fichier "$1")
	if [ -f "$f" ]; then head -c 4096 -- "$f" 2>/dev/null || true; fi
	return 0
}
# etat_effacer <nom> : l'état, son début (<nom>-depuis, s'il en a un) et <nom>-absente (fini).
etat_effacer() { rm -f -- "$etat/$1" "$secours/$1" "$etat/$1-depuis" "$secours/$1-depuis" "$etat/$1-absente" "$secours/$1-absente" 2>/dev/null || true; }
etat_ecrire() { # <nom> <contenu>
	if { printf '%s\n' "$2" >"$etat/$1.neuf" && mv -f -- "$etat/$1.neuf" "$etat/$1"; } 2>/dev/null; then
		if [ -e "$secours/$1" ]; then rm -f -- "$secours/$1" 2>/dev/null || true; fi
		return 0
	fi
	rm -f -- "$etat/$1.neuf" 2>/dev/null || true
	if { mkdir -p -- "$secours" && chmod 0700 -- "$secours" && printf '%s\n' "$2" >"$secours/$1.neuf" && mv -f -- "$secours/$1.neuf" "$secours/$1"; } 2>/dev/null; then
		if [ "$secours_dit" = 0 ]; then
			printf 'alerte : %s non inscriptible (disque plein ?) : état gardé en mémoire (%s)\n' "$etat" "$secours" >&2
			secours_dit=1
		fi
		return 0
	fi
	rm -f -- "$secours/$1.neuf" 2>/dev/null || true
	printf 'alerte : état « %s » impossible à écrire (disque plein ?)\n' "$1" >&2
	return 1
}
# fini <clé> : le contrôle a été lu et l'urgence n'y est plus. Absente deux heures de suite : son
# état est effacé, sans e-mail, et la prochaine est envoyée tout de suite (une panne qui va et
# vient reste à un e-mail par jour ; envoyer retire <clé>-absente).
fini() {
	local t
	etat_existe "$1" || return 0
	t=$(etat_lire "$1-absente" | sed -n 1p)
	if ! [[ $t =~ ^[0-9]+$ ]] || [ "$t" -gt "$now" ]; then
		etat_ecrire "$1-absente" "$now" || true
	elif [ $((now - t)) -ge $((2 * HEURE)) ]; then
		etat_effacer "$1"
	fi
}
# Site coupé volontairement (urgence.sh couper) : date en secondes Unix dans le drapeau.
couper=0 couper_depuis=""
if [ -f "$etat/couper-volontaire" ]; then
	couper=1
	couper_depuis=$(head -c 20 "$etat/couper-volontaire" 2>/dev/null || true)
fi
now=${SHH_ALERTE_MAINTENANT:-$(date +%s)}
HEURE=3600
JOUR=86400
SEMAINE=604800
# Sans rappel (salons signalés) : un seul envoi tant que le dossier reste ouvert.
SANS_RAPPEL=$((3650 * JOUR))
constats=()

# Commande de remplacement (essais) ou commande réelle ; sortie vide si elle échoue.
lire() { # $1 : nom de la variable de remplacement, puis la commande réelle
	local var=$1
	shift
	if [ -n "${!var:-}" ]; then
		bash -c "${!var}" 2>/dev/null || true
	else
		"$@" 2>/dev/null || true
	fi
}

# Jours entiers jusqu'à une date (AAAA-MM-JJ ou toute date que « date -d » lit) ; vide sinon.
jours_jusqua() {
	local fin
	fin=$(date -u -d "$1" +%s 2>/dev/null) || return 0
	printf '%s' $(((fin - now) / JOUR))
}

# Les cas de urgence.sh (liste fixe, comparée par ses essais à « urgence.sh --cas »).
# shellcheck disable=SC2034 # lue par les essais (test-alerte.sh), qui la comparent à « urgence.sh --cas »
CAS_URGENCE="hors-ligne volume redemarre integrite couper remettre disque sauvegarde certificat domaine materiel systeme signalements ssh-inconnue restauration phrase reglages pieges traces enquete"

# cas_de <clé> : le cas de urgence.sh de cette clé d'alerte (table du §6) ; rien pour « retabli »
# et « bilan ». Les clés « bientot » prennent le cas de la clé sans ce suffixe.
cas_de() {
	case $1 in
	disque-*) echo disque ;;
	relais-pare-feu) echo systeme ;;
	*-bientot) cas_de "${1%-bientot}" ;;
	serveur | conteneur | saturation) echo hors-ligne ;;
	volume) echo volume ;;
	redemarre) echo redemarre ;;
	integrite | integrite-differences | integrite-muette | piege | pieges-muets | audit-muet) echo integrite ;;
	salon-signale-grave | salon-signale | signalements) echo signalements ;;
	smart | memoire) echo materiel ;;
	maj-securite | redemarrage | horloge | unites | charge) echo systeme ;;
	certificat | certificat-inconnu) echo certificat ;;
	domaine | domaine-illisible | dns | hebergement) echo domaine ;;
	sauvegarde) echo sauvegarde ;;
	ssh | ssh-non-envoye) echo ssh-inconnue ;;
	pieges-non-poses) echo pieges ;;
	phrase-absente) echo phrase ;;
	reglages) echo reglages ;;
	couper-volontaire) echo remettre ;;
	traces) echo traces ;;
	esac
}

# envoyer <clé> <période en s> <raison> [<objet>] [<explication>] : la raison tient en une phrase ;
# l'e-mail est « Raison : … », l'explication, puis « À faire : » et la commande du cas de la clé.
# Pour « bilan », la raison est le texte complet (composé plus bas).
envoyer() {
	local cle=$1 periode=$2 raison=$3 objet=${4:-} explication=${5:-} last=0 niveau="À prévoir" cas texte
	case $cle in
	*-bientot | maj-* | redemarrage | horloge | unites | charge | domaine-illisible) ;;
	salon-signale) niveau="Signalement" ;;
	bilan) niveau="Bilan" ;;
	*) niveau="URGENT" ;;
	esac
	# Site coupé volontairement : les contrôles du certificat le verraient, ils se taisent.
	if [ "$couper" = 1 ]; then case $cle in certificat | certificat-bientot) return 0 ;; esac; fi
	# Signal lu par urgence.sh et deverrouiller.sh : son début, écrit dès le premier constat,
	# avant l'envoi (même si l'e-mail échoue) et jamais déplacé par un rappel (I5, I6).
	case $cle in audit-muet | pieges-muets) etat_existe "$cle-depuis" || etat_ecrire "$cle-depuis" "$now" || true ;; esac
	# Constats en cours, pour le bilan du lundi : « niveau<TAB>sujet<TAB>raison ».
	case $niveau in Bilan) ;; *) constats+=("$niveau"$'\t'"$cle"$'\t'"$raison") ;; esac
	# Moins d'e-mails (décision du propriétaire, 8 décembre 2026) : une urgence est envoyée quand
	# elle commence, puis rappelée au plus une fois par jour tant qu'elle dure (<période>) ;
	# « À prévoir » n'envoie plus d'e-mail : c'est dans le bilan du lundi.
	# (redemarre : un nouveau démarrage est un nouvel évènement, envoyé tout de suite ;
	# ssh-non-envoye : chaque connexion non signalée est nouvelle, retirée une fois envoyée).
	rm -f -- "$etat/$cle-absente" "$secours/$cle-absente" 2>/dev/null || true
	# État : la date du dernier envoi en premier mot ; le reste de la ligne est gardé (drapeau
	# « piege » de pieges.sh : « <envoi> <n°> <heure de l'ouverture> »).
	local reste="" lu="" lu2="" reste2="" f
	f=$(etat_fichier "$cle")
	if [ -f "$f" ]; then read -r last reste <"$f" || true; fi
	lu=$last
	[[ $last =~ ^[0-9]+$ ]] || last=0
	# Date de plus de 5 min dans le futur (horloge avancée puis corrigée) : état périmé, sinon il
	# ferait taire l'alerte jusqu'à cette date.
	if [ "$last" -gt $((now + 300)) ]; then last=0; fi
	if [ $((now - last)) -lt "$periode" ]; then return 0; fi
	printf 'ALERTE %s %s : %s%s\n' "$niveau" "$cle" "$raison" "${explication:+ $explication}"
	if [ "$niveau" = "À prévoir" ]; then
		etat_ecrire "$cle" "$now" || true
		return 0
	fi
	# Texte de l'e-mail : modèle raison, explication, commande (le bilan est déjà composé).
	if [ "$niveau" = Bilan ]; then
		texte=$raison
	else
		texte="Raison : $raison"
		[ -z "$explication" ] || texte+=$'\n'"$explication"
		cas=$(cas_de "$cle")
		[ -z "$cas" ] || texte+=$'\n\nÀ faire :\n  $ sudo '"$depot/deploy/urgence.sh $cas"
	fi
	# Envoi (courriel.sh). Raté, ou mot de passe illisible : la date n'est pas écrite, l'essai
	# reprend au passage suivant (courriel.sh note l'échec dans envoi-echec). Sans SHH_ALERTE_A :
	# constat sur la sortie seulement.
	local code=0
	courriel_envoyer "$niveau" "$cle" "$texte" "$objet" || code=$?
	case $code in
	0 | 2)
		# Drapeau porteur (« piege ») : relu juste avant ; changé pendant l'envoi (nouvelle
		# ouverture : pieges.sh a envoyé son propre e-mail) ou effacé (pieges.sh poser) : gardé tel quel.
		if [ -n "$reste" ]; then
			f=$(etat_fichier "$cle")
			if [ -f "$f" ]; then read -r lu2 reste2 <"$f" || true; fi
			[ "$lu2 $reste2" = "$lu $reste" ] || return 0
		fi
		etat_ecrire "$cle" "$now${reste:+ $reste}" || true
		;;
	3) die "SHH_ALERTE_A sans SHH_ALERTE_SMTP_HOST, SHH_ALERTE_SMTP_USER et SHH_ALERTE_FROM" ;;
	esac
	return 0
}

# jour_heure <secondes> : « lundi 14 décembre 2026, 09:12 UTC » (sans dépendre des langues
# installées sur la machine) ; « ? » si illisible.
jour_heure() {
	local d j m n a h
	d=$(date -u -d "@$1" '+%u %-m %-d %Y %H:%M' 2>/dev/null) || { printf '?'; return 0; }
	read -r j m n a h <<<"$d"
	local -a J=(lundi mardi mercredi jeudi vendredi samedi dimanche)
	local -a M=(janvier février mars avril mai juin juillet août septembre octobre novembre décembre)
	printf '%s %s %s %s, %s UTC' "${J[j - 1]}" "$n" "${M[m - 1]}" "$a" "$h"
}

# salon_details <réponse de /healthz> : lignes « Clé : valeur » des salons signalés : nombre (s'il
# y en a plusieurs), catégories, temps encore en ligne, constat. Champ absent ou illisible : sa
# ligne est omise (l'e-mail part quand même).
salon_details() {
	local n fin cats i=0 c o="" reste
	local -a C=(Terrorisme "Abus sexuels sur mineurs" "Contenu sexuel non consenti" "Violence ou menaces"
		"Haine ou discrimination" Harcèlement "Piratage ou logiciel malveillant" Arnaque
		"Données personnelles exposées" Autre)
	n=$(grep -o '"salons_signales":[0-9]\{1,6\}' <<<"$1" | cut -d: -f2 | sed -n 1p) || n=""
	fin=$(grep -o '"salon_fin":[0-9]\{1,12\}' <<<"$1" | cut -d: -f2 | sed -n 1p) || fin=""
	cats=$(grep -o '"salon_categories":\[[0-9,]\{1,80\}\]' <<<"$1" | sed -n 1p | tr -dc '0-9,') || cats=""
	if [[ $n =~ ^[0-9]+$ ]] && [ "$n" -gt 1 ]; then printf 'Salons signalés : %s\n' "$n"; fi
	if [ -n "$cats" ]; then
		while IFS= read -r c; do
			if [[ $c =~ ^[0-9]{1,6}$ ]] && [ "$c" -gt 0 ] && [ "$i" -lt 10 ]; then o+="${o:+, }${C[i]} ($c)"; fi
			i=$((i + 1))
		done < <(tr ',' '\n' <<<"$cats")
		[ -z "$o" ] || printf 'Catégorie : %s\n' "$o"
	fi
	if [[ $fin =~ ^[0-9]+$ ]] && [ "$fin" -gt "$now" ]; then
		reste=$(((fin - now) / 60))
		printf 'Encore en ligne : %s h %02d min, jusqu'"'"'au %s\n' "$((reste / 60))" "$((reste % 60))" "$(jour_heure "$fin")"
	fi
	printf 'Constaté : %s\n' "$(jour_heure "$now")"
}

# envoye <clé> : 0 si l'alerte <clé> vient d'être notée envoyée à ce passage.
envoye() {
	local l=""
	read -r l _ <<<"$(etat_lire "$1")" || true
	[ "$l" = "$now" ]
}

# retabli <sujet> <texte> <objet> : l'urgence <sujet> a été envoyée et n'est plus là : un seul
# e-mail pour le dire, puis son état est effacé (la prochaine panne est envoyée tout de suite).
retabli() {
	etat_existe "$1" || return 0
	printf 'ALERTE Rétabli %s : %s\n' "$1" "$2"
	local code=0
	courriel_envoyer Rétabli "$1" "$2" "$3" || code=$?
	case $code in 0 | 2) etat_effacer "$1" ;; esac # 2 : sans destinataire, constat seulement
}

# --- Redémarrage, volume ------------------------------------------------------------------------
# Un redémarrage que personne n'a demandé peut cacher un accès à la machine (lecture du disque
# ou de la mémoire à froid, démarrage sur un autre système) : prévenir aussitôt. L'identifiant
# de démarrage du noyau change à chaque démarrage ; il n'est retenu qu'une fois l'alerte partie.
# Un seul URGENT par redémarrage (A17) : il dit l'état du volume ; volume fermé, l'alerte
# « volume » est notée envoyée en même temps (rappel un jour après) et « serveur » se tait (la
# cause est le volume), comme 30 min après le démarrage ou la réouverture du volume (le serveur
# démarre) : un seul « Rétabli » (volume) quand il est rouvert.
if [ -n "${SHH_ALERTE_MONTE:-}" ]; then
	monte=$(bash -c "$SHH_ALERTE_MONTE" 2>/dev/null || true)
elif mountpoint -q "$root" 2>/dev/null; then
	monte=oui
else
	monte=non
fi
monte_avant=$(etat_lire volume-monte | sed -n 1p)
if [ "$monte_avant" != "$monte" ]; then etat_ecrire volume-monte "$monte" || true; fi
if [ "$monte" = oui ] && [ "$monte_avant" = non ]; then etat_ecrire grace "$now" || true; fi
boot=$(lire SHH_ALERTE_BOOT_ID timeout 10 cat /proc/sys/kernel/random/boot_id)
if [ -n "$boot" ]; then
	boot_vu=$(etat_lire boot-id | sed -n 1p)
	if [ -n "$boot_vu" ] && [ "$boot_vu" != "$boot" ]; then
		depuis=$(lire SHH_ALERTE_DEMARRAGE timeout 10 uptime -s)
		if [ "$monte" = oui ]; then
			vol_txt="Volume chiffré : ouvert."
		else
			vol_txt="Volume chiffré : fermé, site hors ligne. La commande ci-dessous vérifie d'abord l'intégrité de la machine, puis propose de le déverrouiller : ne le déverrouille pas autrement."
		fi
		envoyer redemarre $HEURE "Démarrage à ${depuis:-?}." "Shhgone URGENT : le serveur a redémarré" \
			"La machine a redémarré. Si ce n'est ni toi ni une maintenance annoncée par l'hébergeur, quelqu'un a pu accéder à la machine (README, « Hébergeur et certificat »). $vol_txt"
		if envoye redemarre; then
			etat_ecrire boot-id "$boot" || true
			etat_ecrire grace "$now" || true
			if [ "$monte" != oui ]; then etat_ecrire volume "$now" || true; fi
		fi
	elif [ "$boot_vu" != "$boot" ]; then
		etat_ecrire boot-id "$boot" || true
	fi
fi
en_grace=0
grace_t=$(etat_lire grace | sed -n 1p)
if [[ $grace_t =~ ^[0-9]+$ ]] && [ "$grace_t" -le $((now + 300)) ] && [ $((now - grace_t)) -lt 1800 ]; then en_grace=1; fi
if [ "$monte" != oui ]; then
	envoyer volume $JOUR "Le volume chiffré n'est pas déverrouillé." "Shhgone URGENT : site hors ligne (volume verrouillé)" \
		"Le site est hors ligne : le volume ($root) attend ton déverrouillage. La commande ci-dessous vérifie d'abord l'intégrité de la machine (pourquoi a-t-elle redémarré ?), puis propose de le déverrouiller."
else
	retabli volume "Le volume chiffré est de nouveau déverrouillé." "Shhgone : volume déverrouillé"
fi

# --- Contrôles de sécurité (lecture locale, avant tout ce qui passe par le réseau, A14) --------

# --- Intégrité (deploy/integrite.sh, chaque nuit) -----------------------------------------------
# Son état (aucun chemin, aucune valeur : des résultats, des nombres, des dates et l'empreinte de
# la base) est lu ici. Installée (état présent) mais muette depuis 36 h : quelqu'un a pu couper le
# contrôle (minuteur arrêté, AIDE retiré) ; URGENT. État disparu après avoir été vu (vu-integrite) :
# URGENT aussi. Différences : rappel URGENT une fois par jour ; le premier rappel un jour après
# chaque e-mail « URGENT intégrité » d'integrite.sh (pas un second e-mail juste après, à chaque
# incident), sauf si son envoi a échoué (envoi-echec). « courriel=non » : contrôle lancé à la
# main (deploy.sh, pieges.sh poser, urgence.sh : liste affichée à l'écran), aucun e-mail n'est
# parti : ni URGENT ni rappel d'ici (pas de fausse alerte pendant une installation), le contrôle
# de la nuit envoie le sien. Résultat redevenu ok : integrite-differences effacé (I2).
integ_etat=${SHH_ALERTE_INTEGRITE:-/var/lib/shhdrop-integrite/etat}
integ_resultat="" integ_date="" integ_base="" integ_image="" integ_volume="" integ_paquets="" integ_ecarts="" integ_courriel=""
if [ -f "$integ_etat" ]; then
	while IFS='=' read -r k v; do
		case $k in
		resultat) integ_resultat=$v ;;
		date) integ_date=$v ;;
		base) integ_base=$v ;;
		image) integ_image=$v ;;
		volume) integ_volume=$v ;;
		paquets) integ_paquets=$v ;;
		ecarts) integ_ecarts=$v ;;
		courriel) integ_courriel=$v ;;
		esac
	done <"$integ_etat"
	etat_existe vu-integrite || etat_ecrire vu-integrite "$now" || true
fi
integ_dernier_ok=$(head -c 20 "${integ_etat%/*}/dernier-ok" 2>/dev/null | tr -dc '0-9' || true)
integ_muette=0
if [ ! -f "$integ_etat" ] && etat_existe vu-integrite; then
	integ_muette=1
	envoyer integrite-muette $JOUR "L'état du contrôle d'intégrité a disparu (effacé ?)." "Shhgone URGENT : contrôle d'intégrité arrêté" \
		"Le contrôle d'intégrité de la nuit a déjà tourné sur cette machine, mais son état a disparu : quelqu'un a pu l'effacer pour couper le contrôle. Suis README, « Que faire si une alerte d'intégrité arrive »."
elif [ -f "$integ_etat" ] && { ! [[ $integ_date =~ ^[0-9]+$ ]] || [ $((now - integ_date)) -gt $((36 * HEURE)) ]; }; then
	integ_muette=1
	envoyer integrite-muette $JOUR "Pas de contrôle depuis plus de 36 h." "Shhgone URGENT : contrôle d'intégrité arrêté" \
		"Le contrôle d'intégrité de la nuit n'a pas tourné : il a pu être coupé. La commande ci-dessous le relance. Suis README, « Que faire si une alerte d'intégrité arrive »."
fi
if [ "$integ_resultat" = ok ]; then
	etat_effacer integrite-differences
elif [ "$integ_resultat" = alerte ] && [ "$integ_courriel" != non ]; then
	if [[ $integ_ecarts =~ ^[0-9]+$ ]]; then objet_ecarts="$integ_ecarts différence(s)"; else objet_ecarts="différence(s) trouvée(s)"; fi
	# E-mail d'integrite.sh plus récent que le dernier envoi noté : noté envoyé à sa date.
	read -r integ_envoi _ <<<"$(etat_lire integrite-differences)" || true
	[[ ${integ_envoi:-} =~ ^[0-9]+$ ]] || integ_envoi=0
	if [[ $integ_date =~ ^[0-9]+$ ]] && [ "$integ_date" -le "$now" ] && [ "$integ_envoi" -lt "$integ_date" ] &&
		[ $((now - integ_date)) -lt $((20 * HEURE)) ] && [ ! -f "$etat/envoi-echec" ]; then
		etat_ecrire integrite-differences "$integ_date" || true
	fi
	envoyer integrite-differences $JOUR "Le contrôle d'intégrité a trouvé un écart." "Shhgone URGENT intégrité : $objet_ecarts" \
		"Le contrôle d'intégrité de la nuit a trouvé ${integ_ecarts:-des} différence(s) (liste dans l'e-mail « URGENT intégrité » ; la commande ci-dessous l'affiche aussi). Suis README, « Que faire si une alerte d'intégrité arrive »."
fi

# --- Pièges (deploy/pieges.sh ; conception 2026-12-08 §9) ---------------------------------------
# Jamais de chemin de piège ici : le numéro seulement. Drapeau « piege » : pieges.sh a envoyé
# l'URGENT tout de suite (date d'envoi 0 s'il a échoué : envoyé à ce passage), puis rappel une fois
# par jour tant qu'il est là (pieges.sh poser l'efface). Surveillance : liste présente mais
# service arrêté (ou liste vide), ou liste disparue après avoir été vue (vu-pieges) → URGENT ;
# service revenu : l'état est effacé sans e-mail (la prochaine coupure part tout de suite). Pose
# en cours (drapeau pieges-pose de pieges.sh poser, moins de 15 min) : rien n'est conclu.
if etat_existe piege; then
	read -r _ piege_n piege_t <"$(etat_fichier piege)" || true
	[[ ${piege_n:-} =~ ^[0-9]+$ ]] || piege_n="?"
	piege_h=$(date -u -d "@${piege_t:-x}" '+%Y-%m-%d %H:%M UTC' 2>/dev/null) || piege_h="?"
	# Toutes les ouvertures depuis la pose (piege-ouvertures de pieges.sh, I3).
	piege_tout=""
	read -r po_nb po_nums _ <<<"$(etat_lire piege-ouvertures)" || true
	if [[ ${po_nb:-} =~ ^[0-9]{1,9}$ ]] && [[ ${po_nums:-} =~ ^[0-9?]{1,4}(,[0-9?]{1,4}){0,49}$ ]]; then
		piege_tout=" En tout depuis la pose des pièges : $po_nb ouverture(s), piège(s) n°$po_nums."
	fi
	envoyer piege $JOUR "Le piège n°$piege_n a été ouvert à $piege_h." "Shhgone URGENT : un piège a été ouvert" \
		"Un faux fichier posé pour attraper un intrus a été ouvert, modifié, déplacé ou effacé (le programme en cause n'est pas connu). Si ce n'est pas toi, traite la machine comme compromise : ne redémarre pas, n'efface rien.$piege_tout"
fi
pieges_liste=${SHH_PIEGES_LISTE:-/etc/shhdrop/pieges}
pieges_etat=absent pieges_n=0 pieges_raison=""
pose_t=$(head -c 20 "$etat/pieges-pose" 2>/dev/null | tr -dc '0-9' || true)
if [[ $pose_t =~ ^[0-9]+$ ]] && [ "$pose_t" -le $((now + 300)) ] && [ $((now - pose_t)) -lt 900 ]; then
	pieges_etat=pose
elif [ -e "$pieges_liste" ]; then
	etat_existe vu-pieges || etat_ecrire vu-pieges "$now" || true
	pieges_n=$(grep -c . "$pieges_liste" 2>/dev/null || true)
	if [ ! -s "$pieges_liste" ]; then
		pieges_raison="La liste des pièges est vide."
	elif [ "$(lire SHH_ALERTE_PIEGES timeout 10 systemctl is-active shhdrop-pieges.service)" != active ]; then
		pieges_raison="Le service des pièges ne tourne plus."
	else
		pieges_etat=ok
	fi
elif etat_existe vu-pieges; then
	pieges_raison="La liste des pièges a disparu (effacée ?)."
fi
if [ -n "$pieges_raison" ]; then
	pieges_etat=muet
	envoyer pieges-muets $JOUR "$pieges_raison" "Shhgone URGENT : surveillance des pièges arrêtée" \
		"Les faux fichiers posés pour attraper un intrus ne sont plus surveillés : une ouverture ne serait pas signalée. Quelqu'un a pu couper la surveillance."
elif [ "$pieges_etat" = ok ]; then
	etat_effacer pieges-muets
fi

# --- Enregistrement des commandes (auditd en mémoire ; conception 2026-12-08 §8 bis) ------------
# Posé (règles de installer-surveillance.sh présentes) : auditd doit tourner (pid non nul) et, volume
# chiffré ouvert, ses règles être verrouillées (« enabled 2 », posé par deverrouiller.sh après le
# montage, avec les règles du volume) ; sinon URGENT, rappel chaque jour. Volume fermé (après un
# redémarrage) : non verrouillées, c'est normal, dit dans le bilan. Revenu : l'état est
# effacé sans e-mail. Nouvelles règles écrites mais verrouillées (installer-surveillance.sh, même
# démarrage) : dit dans le bilan (« au prochain redémarrage »). Fichier des règles disparu après
# avoir été vu (vu-audit) : URGENT. Journal (tmpfs /run/shhdrop-audit) déjà tourné et qui couvre
# moins de 6 h : vidé de force par une rafale de commandes ? URGENT ; sa durée est dans le bilan.
audit_regles=${SHH_ALERTE_AUDIT_REGLES:-/etc/audit/rules.d/shhdrop.rules}
audit_etat=absent
# Verrouillées SANS la surveillance des secrets du volume (marque de ce démarrage, posée par
# deverrouiller.sh ou installer-surveillance.sh) : URGENT aussi. Lue AVANT d'effacer l'état
# (sinon l'URGENT repartirait à chaque passage).
audit_sans_volume=0
if [ -n "$boot" ] && [ "$(head -c 100 "${SHH_ALERTE_AUDIT_SANS_VOLUME:-/var/lib/shhdrop-audit/sans-volume}" 2>/dev/null | tr -d '\n')" = "$boot" ]; then
	audit_sans_volume=1
fi
# audit_journal : « <heure Unix du plus ancien évènement gardé> <nombre de fichiers> ».
audit_journal() {
	local d=/run/shhdrop-audit f n=0 vieux="" t
	for f in "$d"/audit.log*; do
		[ -f "$f" ] || continue
		n=$((n + 1))
		if [ -z "$vieux" ] || [ "$f" -ot "$vieux" ]; then vieux=$f; fi
	done
	[ -n "$vieux" ] || return 0
	t=$(head -c 400 -- "$vieux" | grep -o 'audit([0-9]*' | sed -n 1p | tr -dc '0-9')
	[ -z "$t" ] || printf '%s %s\n' "$t" "$n"
}
audit_couvre=""
if [ -e "$audit_regles" ]; then
	etat_existe vu-audit || etat_ecrire vu-audit "$now" || true
	audit_s=$(lire SHH_ALERTE_AUDIT timeout 10 auditctl -s)
	audit_en=$(awk '$1 == "enabled" {print $2; exit}' <<<"$audit_s")
	audit_pid=$(awk '$1 == "pid" {print $2; exit}' <<<"$audit_s")
	if [ -n "${SHH_ALERTE_AUDIT_JOURNAL:-}" ]; then aj=$(bash -c "$SHH_ALERTE_AUDIT_JOURNAL" 2>/dev/null || true); else aj=$(audit_journal 2>/dev/null || true); fi
	read -r aj_t aj_n <<<"$aj" || true
	if [[ ${aj_t:-} =~ ^[0-9]+$ ]] && [ "$aj_t" -le "$now" ]; then audit_couvre=$(((now - aj_t) / HEURE)); fi
	if [ "$audit_en" = 2 ] && [[ $audit_pid =~ ^[1-9][0-9]*$ ]] && [ "$audit_sans_volume" = 1 ]; then
		audit_etat=muet
		envoyer audit-muet $JOUR "Règles d'audit verrouillées sans la surveillance des secrets du volume." "Shhgone URGENT : enregistrement des commandes arrêté" \
			"Les ouvertures des secrets du volume chiffré ne sont pas enregistrées jusqu'au prochain redémarrage (règle refusée au déverrouillage). Si tu n'as rien changé, traite la machine comme compromise : ne redémarre pas, n'efface rien."
	elif [ -n "$audit_couvre" ] && [[ ${aj_n:-} =~ ^[0-9]+$ ]] && [ "$aj_n" -gt 1 ] && [ "$audit_couvre" -lt 6 ]; then
		audit_etat=muet
		envoyer audit-muet $JOUR "Le journal d'audit ne couvre que $audit_couvre h." "Shhgone URGENT : enregistrement des commandes arrêté" \
			"Le journal des commandes (en mémoire) a déjà tourné et ne garde que les $audit_couvre dernières heures : une rafale de commandes a pu le vider pour effacer des traces. Si ce n'est pas une grosse mise à jour de ta part, traite la machine comme compromise : ne redémarre pas, n'efface rien."
	elif [ "$audit_en" = 2 ] && [[ $audit_pid =~ ^[1-9][0-9]*$ ]]; then
		audit_etat=ok
		etat_effacer audit-muet
	elif [ "$audit_en" = 1 ] && [[ $audit_pid =~ ^[1-9][0-9]*$ ]] && [ "$monte" != oui ]; then
		audit_etat=volume
		etat_effacer audit-muet
	else
		audit_etat=muet
		if [[ $audit_pid =~ ^[1-9][0-9]*$ ]]; then audit_raison="Les règles d'audit ne sont pas verrouillées (volume ouvert : deverrouiller.sh les verrouille)."; else audit_raison="L'enregistrement des commandes (auditd) ne tourne plus."; fi
		envoyer audit-muet $JOUR "$audit_raison" "Shhgone URGENT : enregistrement des commandes arrêté" \
			"Les commandes lancées sur la machine et les ouvertures des fichiers sensibles ne sont plus enregistrées (ou un intrus root pourrait changer les règles) : quelqu'un a pu couper l'enregistrement. Sans redémarrage de ta part, traite la machine comme compromise : ne redémarre pas, n'efface rien."
	fi
elif etat_existe vu-audit; then
	audit_etat=muet
	envoyer audit-muet $JOUR "Le fichier des règles d'audit a disparu (effacé ?)." "Shhgone URGENT : enregistrement des commandes arrêté" \
		"L'enregistrement des commandes était posé sur cette machine, mais ses règles ont disparu : quelqu'un a pu le couper. Traite la machine comme compromise : ne redémarre pas, n'efface rien."
fi
audit_attente=0
if [ -n "$boot" ] && [ "$(head -c 100 "${SHH_ALERTE_AUDIT_ATTENTE:-/var/lib/shhdrop-audit/en-attente}" 2>/dev/null | tr -d '\n')" = "$boot" ]; then
	audit_attente=1
fi

# --- Connexions SSH non signalées (ssh-connexion.sh, A15) ---------------------------------------
# E-mail de connexion raté : ssh-connexion.sh l'a noté dans <dossier du registre>/non-envoye
# (heure, compte, empreinte ; jamais d'adresse). Envoyé ici ; les lignes envoyées sont retirées
# (sous le verrou du registre) ; raté : gardées pour le passage suivant. Ligne hors motif (compte
# avec une majuscule, par exemple) : jamais bloquée ni envoyée telle quelle ; son nombre est dit
# dans l'URGENT (une connexion a pu avoir lieu), puis elle est retirée avec les autres (M6).
registre_ssh=${SHH_ALERTE_SSH:-/var/lib/shhdrop-ssh/connexions}
ssh_attente=${registre_ssh%/*}/non-envoye
ssh_motif='^[0-9]{1,12} [a-z_][a-z0-9_.-]{0,31} [A-Za-z0-9:+/=]{1,64}$'
if [ -s "$ssh_attente" ]; then
	ssh_lignes=$(grep -E "$ssh_motif" "$ssh_attente" | head -n 50 || true)
	ssh_illisibles=$(grep -vE "$ssh_motif" "$ssh_attente" | grep -c . || true)
	[[ $ssh_illisibles =~ ^[0-9]+$ ]] || ssh_illisibles=0
	if [ -n "$ssh_lignes" ] || [ "$ssh_illisibles" -gt 0 ]; then
		ssh_texte="" ssh_n=0
		if [ -n "$ssh_lignes" ]; then
			ssh_n=$(grep -c . <<<"$ssh_lignes" || true)
			while read -r t c k; do
				ssh_texte+=$'\n'"- $(date -u -d "@$t" '+%Y-%m-%d %H:%M:%S UTC' 2>/dev/null || echo "?"), compte $c, clé $k"
			done <<<"$ssh_lignes"
		fi
		if [ "$ssh_illisibles" -gt 0 ]; then
			ssh_texte+=$'\n'"- et $ssh_illisibles ligne(s) illisible(s) (compte au format inattendu, non affichée(s)) : retirée(s) ; une connexion a pu avoir lieu, la commande ci-dessous lit le registre"
			printf 'alerte : %s ligne(s) illisible(s) dans %s : dite(s) dans l%sURGENT, puis retirée(s)\n' "$ssh_illisibles" "$ssh_attente" "'" >&2
		fi
		envoyer ssh-non-envoye 900 "$((ssh_n + ssh_illisibles)) connexion(s) SSH n'ont pas été signalées à temps (e-mail raté)." \
			"Shhgone URGENT : connexion SSH non signalée" \
			"Aucune adresse IP n'est lue, enregistrée ni envoyée. Pas toi ? Ne touche à rien et ne redémarre pas.$ssh_texte"
		if envoye ssh-non-envoye; then
			(
				flock -w 10 9 || exit 0
				# Gardées : les lignes lisibles pas encore envoyées (au-delà des 50 premières).
				{ grep -E "$ssh_motif" "$ssh_attente" | grep -vxF -f <(printf '%s\n' "$ssh_lignes") || true; } >"$ssh_attente.neuf"
				if [ -s "$ssh_attente.neuf" ]; then mv -f -- "$ssh_attente.neuf" "$ssh_attente"; else rm -f -- "$ssh_attente.neuf" "$ssh_attente"; fi
			) 9>"${registre_ssh%/*}/verrou" 2>/dev/null || true
		fi
	fi
fi

# --- Service ------------------------------------------------------------------------------------
# « serveur » se tait quand la cause est déjà dite ou attendue : volume fermé (alerte « volume »),
# 30 min après un démarrage ou la réouverture du volume (le serveur démarre), site coupé exprès
# (urgence.sh couper ; dit dans le bilan), installation en cours (verrou de deploy.sh tenu).
installation=0
deploy_verrou=${SHH_ALERTE_DEPLOY_VERROU:-$here/.deploy.lock}
if [ -f "$deploy_verrou" ]; then
	c=0
	flock -n -E 75 "$deploy_verrou" true 2>/dev/null || c=$?
	[ "$c" != 75 ] || installation=1
fi
sante=$(lire SHH_ALERTE_SANTE timeout 60 "$here/deploy.sh" health)
panne=""
if ! grep -q '"ok":true' <<<"$sante"; then
	panne="Le serveur ne répond plus à son contrôle de santé."
elif [ -n "${SHH_DOMAIN:-}" ]; then
	# Le contrôle de santé interroge le serveur dans son conteneur : Caddy arrêté ne s'y voit pas.
	# (-k : un certificat expiré a sa propre alerte.)
	code_caddy=$(lire SHH_ALERTE_CADDY timeout 60 curl -sk -o /dev/null --noproxy '*' --max-time 10 --retry 2 --retry-delay 5 --retry-all-errors \
		--resolve "$SHH_DOMAIN:443:127.0.0.1" -w '%{http_code}' "https://$SHH_DOMAIN/")
	[[ $code_caddy =~ ^[1-5][0-9][0-9]$ ]] || panne="Caddy ne répond plus en HTTPS (le serveur, lui, répond)."
fi
if [ -n "$panne" ]; then
	if [ "$monte" = oui ] && [ "$en_grace" = 0 ] && [ "$couper" = 0 ] && [ "$installation" = 0 ]; then
		envoyer serveur $JOUR "$panne" "Shhgone URGENT : site hors ligne" \
			"Le site est hors ligne pour tout le monde. La commande ci-dessous cherche d'où vient la panne."
	fi
else
	retabli serveur "Le site est de nouveau en ligne : le serveur répond à son contrôle de santé." "Shhgone : site de nouveau en ligne"
fi
if grep -q '"ok":true' <<<"$sante"; then
	if grep -q '"reports_alert":true' <<<"$sante"; then
		envoyer signalements $JOUR "5 signalements ou plus dans l'heure." "Shhgone URGENT : vague de signalements" \
			"Ils viennent d'au moins 3 connexions différentes : regarde le tableau de bord ou contact@."
	else
		fini signalements
	fi
	# Refus du serveur (24 décembre 2026) : refus_debit (requêtes au-delà d'une limite par
	# adresse) et refus_capacite (réponses « serveur plein », maintenance ou gel compris) de
	# /healthz, deux compteurs depuis le démarrage du serveur, sans adresse. Montés de 10 000 ou
	# de 1 000 depuis le passage précédent (moins de 30 min) : une attaque ou une saturation est en
	# cours. Compteur plus petit qu'avant : serveur redémarré, compté depuis zéro.
	sature=""
	for c in "debit 10000 par la limite de débit" "capacite 1000 faute de place"; do
		read -r c_nom c_seuil c_texte <<<"$c"
		v=$(grep -o "\"refus_$c_nom\":[0-9]\{1,18\}" <<<"$sante" | cut -d: -f2 | sed -n 1p) || v=""
		[[ $v =~ ^[0-9]+$ ]] || continue
		read -r t_avant v_avant <<<"$(etat_lire "refus-$c_nom" | sed -n 1p)" || true
		etat_ecrire "refus-$c_nom" "$now $v" || true
		[[ $t_avant =~ ^[0-9]+$ ]] && [[ $v_avant =~ ^[0-9]+$ ]] && [ "$t_avant" -le "$now" ] && [ $((now - t_avant)) -le 1800 ] || continue
		[ "$v" -ge "$v_avant" ] || v_avant=0
		[ $((v - v_avant)) -lt "$c_seuil" ] || sature+="${sature:+ ; }$((v - v_avant)) requêtes refusées $c_texte"
	done
	if [ -n "$sature" ]; then
		envoyer saturation $JOUR "En un quart d'heure : $sature." "Shhgone URGENT : site saturé ou attaqué" \
			"Le serveur refuse beaucoup de requêtes : une attaque, un afflux de visiteurs, ou une maintenance annoncée. Le tableau de bord montre les refus et les places prises ; si le site ne répond plus, la protection contre les attaques de l'hébergeur s'active depuis sa console."
	else
		fini saturation
	fi
	# Salon signalé (décision du propriétaire du 6 décembre, campagne d'essais, n° 1) : un salon
	# vit 24 h au plus ; non traité avant, il disparaît et son créateur n'est jamais banni.
	# Catégorie 1 (terrorisme) ou 2 (mineurs) : URGENT ; les autres : « Signalement ».
	# Pas de rappel (décision du propriétaire du 14 décembre) : un e-mail quand un salon signalé
	# apparaît (le nombre de salons signalés monte), puis un seul « clos » quand il n'y en a plus.
	# Détails (même jour) : nombre de salons, catégories, temps encore en ligne (fin la plus
	# proche), jour et heure du constat, et le lien de la modération, qui ne s'ouvre que par le
	# tunnel SSH du tableau de bord (port local 9191 du bloc d'admin-jeton.sh). Ni identifiant ni
	# lien du salon (sa clé n'est jamais au serveur).
	salons_n=$(grep -o '"salons_signales":[0-9]\{1,6\}' <<<"$sante" | cut -d: -f2 | sed -n 1p) || salons_n=0
	[[ $salons_n =~ ^[0-9]+$ ]] || salons_n=0
	salons_avant=$(etat_lire salons-signales | sed -n 1p) || salons_avant=0
	[[ $salons_avant =~ ^[0-9]+$ ]] || salons_avant=0
	fin_n=$(grep -o '"salon_fin":[0-9]\{1,12\}' <<<"$sante" | cut -d: -f2 | sed -n 1p) || fin_n=""
	fin_avant=$(etat_lire salon-fin | sed -n 1p)
	dossiers=$(grep -o '"salons_dossiers":[0-9]\{1,12\}' <<<"$sante" | cut -d: -f2 | sed -n 1p) || dossiers=""
	dossiers_avant=$(etat_lire salons-dossiers | sed -n 1p)
	# Un dossier de plus, même si un autre salon signalé a fini entre deux passages, ou devenu grave :
	# son propre e-mail. Serveur sans salons_dossiers : nombre qui monte, ou même nombre et autre fin.
	if if [ -n "$dossiers" ] && [ -n "$dossiers_avant" ]; then
		[ "$dossiers" != "$dossiers_avant" ]
	else
		[ "$salons_avant" -gt 0 ] && { [ "$salons_n" -gt "$salons_avant" ] ||
			{ [ "$salons_n" = "$salons_avant" ] && [ -n "$fin_avant" ] && [ -n "$fin_n" ] && [ "$fin_n" != "$fin_avant" ]; }; }
	fi; then
		etat_effacer salon-signale-grave
		etat_effacer salon-signale
	fi
	[ "$salons_n" = "$salons_avant" ] || etat_ecrire salons-signales "$salons_n" || true
	[ "$fin_n" = "$fin_avant" ] || etat_ecrire salon-fin "$fin_n" || true
	[ -z "$dossiers" ] || [ "$dossiers" = "$dossiers_avant" ] || etat_ecrire salons-dossiers "$dossiers" || true
	if grep -q '"salon_signale_grave":true' <<<"$sante"; then
		envoyer salon-signale-grave $SANS_RAPPEL "Terrorisme ou abus sexuels sur mineurs, à traiter dans l'heure." "Shhgone URGENT : salon signalé (contenu grave)" \
			"Un salon est signalé pour terrorisme ou abus sexuels sur mineurs : ouvre la modération du tableau de bord (tunnel SSH ouvert).

$(salon_details "$sante")
Modération : http://127.0.0.1:9191/#moderation"
	elif grep -q '"salon_signale":true' <<<"$sante"; then
		envoyer salon-signale $SANS_RAPPEL "Un salon attend ta décision." "Shhgone Signalement : salon signalé" \
			"Au moins un salon signalé est en attente : ouvre la modération du tableau de bord (tunnel SSH ouvert).

$(salon_details "$sante")
Modération : http://127.0.0.1:9191/#moderation"
	fi
	# Plus de salon signalé (traité, ou effacé à sa fin) : un seul e-mail « Rétabli » qui clôt le
	# dossier (demande du propriétaire du 14 décembre).
	if ! grep -q '"salon_signale_grave":true' <<<"$sante"; then
		retabli salon-signale-grave "Plus aucun salon signalé pour contenu grave : traité depuis le tableau de bord, ou effacé à sa fin.
Si tu as eu connaissance du contenu (capture transmise par un membre, par exemple), signale-le sur PHAROS : internet-signalement.gouv.fr." "Shhgone : salon signalé (contenu grave) clos"
	fi
	if ! grep -q '"salon_signale":true' <<<"$sante"; then
		retabli salon-signale "Plus aucun salon signalé en attente : traité depuis le tableau de bord, ou effacé à sa fin." "Shhgone : salon signalé clos"
	fi
fi
# (Deux filtres de noms différents dans un même « docker ps » se cumulent : un appel chacun.)
conteneurs_malades() {
	timeout 30 docker ps -aq --filter health=unhealthy
	timeout 30 docker ps -aq --filter status=restarting
}
docker_ko=$(lire SHH_ALERTE_DOCKER conteneurs_malades | sort -u | grep -c . || true)
if [ "${docker_ko:-0}" -gt 0 ]; then
	envoyer conteneur $JOUR "$docker_ko conteneur(s) en mauvaise santé." "Shhgone URGENT : un service redémarre en boucle" \
		"Un conteneur du site ne passe plus son contrôle de santé ou redémarre en boucle : le site peut tomber d'un moment à l'autre."
else
	fini conteneur
fi
# Isolement du relais d'appel (relais-pare-feu.nft, posé par deploy.sh) : un « flush ruleset »
# l'efface sans arrêter son unité.
if [ "${SHH_APPELS:-1}" != 0 ]; then
	pf=$(lire SHH_ALERTE_PARE_FEU timeout 10 nft -n list table inet shhdrop_relais | grep -c 'skuid 65533 .*drop' || true)
	if [ "$pf" = 2 ]; then
		fini relais-pare-feu
	else
		envoyer relais-pare-feu $JOUR "Les règles qui isolent le relais d'appel ont disparu du pare-feu." "Shhgone URGENT : relais d'appel non isolé" \
			"Le relais pourrait joindre la boucle locale et les réseaux de Docker. Pour les reposer : sudo systemctl restart shhdrop-relais-pare-feu.service"
	fi
fi

# --- Disques ------------------------------------------------------------------------------------
pct_donnees=""
for d in "$root" /; do
	[ -n "${SHH_ALERTE_DF:-}" ] || [ -d "$d" ] || continue
	nom=$([ "$d" = / ] && echo système || echo données)
	read -r pct ipct < <(lire SHH_ALERTE_DF timeout 10 df --output=pcent,ipcent "$d" | tail -1 | tr -d '%') || true
	[[ ${pct:-} =~ ^[0-9]+$ ]] || continue
	[ "$nom" = données ] && pct_donnees=$pct
	if [ "$pct" -ge 90 ]; then
		envoyer "disque-$nom" $JOUR "Disque $nom à $pct %." "Shhgone URGENT : disque presque plein ($pct %)" \
			"Le disque $nom est presque plein : libère de la place maintenant, avant qu'il ne le soit tout à fait."
	else
		fini "disque-$nom"
	fi
	if [ "$pct" -ge 75 ] && [ "$pct" -lt 90 ]; then
		if [ "$nom" = données ]; then pl=" (ou SHH_STORAGE_MAX)"; else pl=""; fi
		envoyer "disque-$nom-bientot" $JOUR "disque $nom à $pct % : prévoir de la place$pl"
	fi
	if [[ ${ipct:-} =~ ^[0-9]+$ ]] && [ "$ipct" -lt 90 ]; then
		fini "disque-$nom-inodes"
	elif [[ ${ipct:-} =~ ^[0-9]+$ ]]; then
		envoyer "disque-$nom-inodes" $JOUR "Inodes du disque $nom à $ipct %." "Shhgone URGENT : disque presque plein ($ipct %)" \
			"Il ne reste presque plus de numéros de fichiers (inodes) sur le disque $nom : supprime des fichiers inutiles."
	fi
	# Rythme : un échantillon par jour ; plein (90 %, le seuil de l'URGENT) dans moins de 14 jours
	# → à prévoir.
	ech=$(etat_fichier "echantillon-$nom")
	if [ -f "$ech" ]; then
		read -r t0 p0 <"$ech" || true
		# Échantillon daté dans le futur (horloge corrigée) : repris à zéro.
		if [[ ${t0:-} =~ ^[0-9]+$ ]] && [ "$t0" -gt $((now + 300)) ]; then t0=$now p0=$pct; etat_ecrire "echantillon-$nom" "$now $pct" || true; fi
		if [[ ${t0:-} =~ ^[0-9]+$ ]] && [[ ${p0:-} =~ ^[0-9]+$ ]] && [ $((now - t0)) -ge $JOUR ]; then
			jours=$(((now - t0) / JOUR))
			hausse=$(((pct - p0 + jours - 1) / jours)) # points par jour, arrondi au-dessus
			if [ "$hausse" -gt 0 ] && [ "$pct" -lt 90 ] && [ $(((90 - pct) / hausse)) -lt 14 ]; then
				envoyer "disque-$nom-rythme-bientot" $JOUR "disque $nom à $pct %, +$hausse point(s) par jour : plein dans environ $(((90 - pct) / hausse)) jour(s)"
			fi
			etat_ecrire "echantillon-$nom" "$now $pct" || true
		fi
	else
		etat_ecrire "echantillon-$nom" "$now $pct" || true
	fi
done
for disque in $(lire SHH_ALERTE_SMART_DISQUES lsblk -dno NAME,TYPE | awk '$2=="disk"{print $1}'); do
	command -v smartctl >/dev/null 2>&1 || [ -n "${SHH_ALERTE_SMART:-}" ] || break
	r=$(SHH_DISQUE=$disque lire SHH_ALERTE_SMART timeout 30 smartctl -H "/dev/$disque")
	if grep -Eq 'FAILED|FAILING' <<<"$r"; then
		envoyer smart $JOUR "Le disque $disque annonce une panne (contrôle SMART en échec)." "Shhgone URGENT : disque en panne annoncée" \
			"Fais une sauvegarde et demande son remplacement à l'hébergeur."
	elif grep -Eq 'PASSED|OK' <<<"$r"; then
		fini smart
	fi
done

# --- Mémoire, charge ----------------------------------------------------------------------------
meminfo=$(lire SHH_ALERTE_MEMINFO cat /proc/meminfo)
total=$(printf '%s\n' "$meminfo" | awk '/^MemTotal:/{print $2}')
dispo=$(printf '%s\n' "$meminfo" | awk '/^MemAvailable:/{print $2}')
mem_pct=""
if [[ ${total:-} =~ ^[0-9]+$ ]] && [[ ${dispo:-} =~ ^[0-9]+$ ]] && [ "$total" -gt 0 ]; then mem_pct=$((dispo * 100 / total)); fi
if [ -n "$mem_pct" ] && [ "$mem_pct" -ge 10 ]; then
	fini memoire
elif [ -n "$mem_pct" ]; then
	envoyer memoire $JOUR "$mem_pct % de mémoire disponible seulement." "Shhgone URGENT : mémoire presque pleine" \
		"Le système peut arrêter un service faute de mémoire."
fi
charge=$(lire SHH_ALERTE_LOADAVG cat /proc/loadavg | awk '{print int($3)}')
coeurs=$(lire SHH_ALERTE_NPROC nproc)
if [[ ${charge:-} =~ ^[0-9]+$ ]] && [[ ${coeurs:-} =~ ^[0-9]+$ ]] && [ "$charge" -gt $((2 * coeurs)) ]; then
	envoyer charge $JOUR "charge moyenne sur 15 min : $charge pour $coeurs cœur(s)"
fi

# --- Certificat, domaine, DNS, hébergement ------------------------------------------------------
jours_cert="" jours_dom="" jours_serv=""
if [ -n "${SHH_DOMAIN:-}" ]; then
	cert_servi=""
	if [ -z "${SHH_ALERTE_CERT_FIN:-}" ] || [ -z "${SHH_ALERTE_CERT_SERIE:-}" ]; then
		cert_servi=$(timeout 15 openssl s_client -connect "$SHH_DOMAIN:443" -servername "$SHH_DOMAIN" </dev/null 2>/dev/null |
			openssl x509 -noout -startdate -enddate -serial -issuer 2>/dev/null || true)
	fi
	fin_cert=${SHH_ALERTE_CERT_FIN:-$(printf '%s\n' "$cert_servi" | sed -n 's/^notAfter=//p')}
	debut_cert=${SHH_ALERTE_CERT_DEBUT:-$(printf '%s\n' "$cert_servi" | sed -n 's/^notBefore=//p')}
	serie_servie=${SHH_ALERTE_CERT_SERIE:-$(printf '%s\n' "$cert_servi" | sed -n 's/^serial=//p')}
	# Émetteur (bilan du lundi) : organisation de l'autorité, sinon son nom commun.
	emetteur=${SHH_ALERTE_CERT_EMETTEUR:-$(printf '%s\n' "$cert_servi" | sed -n 's/^issuer=//p' | sed -nE 's/(^|.*, )O ?= ?([^,]+).*/\2/p; t; s/(^|.*, )CN ?= ?([^,]+).*/\2/p')}
	# www.<nom> (redirection 308 vers le site, Caddyfile) : son propre certificat, demandé par
	# le même Caddy avec le même compte ACME ; sa série est connue comme celle du site. Lu sur
	# la même adresse (le nom du site) : aucun enregistrement www n'est nécessaire pour le lire.
	# shellcheck disable=SC2016 # $1 est développé par le bash -c, pas ici
	serie_www=$(lire SHH_ALERTE_CERT_WWW bash -c 'timeout 15 openssl s_client -connect "$1:443" -servername "www.$1" </dev/null 2>/dev/null |
		openssl x509 -noout -serial' _ "$SHH_DOMAIN" | sed -n 's/^serial=//p')
	jours_cert="" heures_cert="" court=0
	if [ -n "$fin_cert" ]; then
		jours_cert=$(jours_jusqua "$fin_cert")
		t_fin=$(date -u -d "$fin_cert" +%s 2>/dev/null || true)
		[ -n "$t_fin" ] && heures_cert=$(((t_fin - now) / HEURE))
		# Certificat court (profil « shortlived », 6 jours, Caddyfile) : Caddy le renouvelle
		# quand il lui reste environ 2 jours ; moins de 36 h, c'est que le renouvellement échoue.
		t_debut=""
		# Date vide : « date -d "" » rendrait minuit du jour, jamais l'utiliser.
		if [ -n "${debut_cert:-}" ]; then t_debut=$(date -u -d "$debut_cert" +%s 2>/dev/null || true); fi
		if [ -n "$t_fin" ] && [ -n "$t_debut" ] && [ $((t_fin - t_debut)) -le $((10 * JOUR)) ]; then court=1; fi
	fi
	if [ -z "$jours_cert" ]; then
		if [ -n "$sante" ]; then envoyer certificat-bientot $JOUR "certificat TLS illisible sur $SHH_DOMAIN:443"; fi
	elif [ "$court" = 1 ]; then
		if [ "$heures_cert" -lt 36 ]; then
			envoyer certificat $JOUR "Certificat de 6 jours expiré ou à $heures_cert h de sa fin." "Shhgone URGENT : certificat HTTPS" \
				"Caddy ne le renouvelle pas (Let's Encrypt en panne ? DNS, port 80). En cas de panne longue : retire le bloc « issuer acme » du Caddyfile pour revenir aux certificats de 90 jours."
		else
			fini certificat
		fi
	elif [ "$jours_cert" -lt 7 ]; then
		envoyer certificat $JOUR "Certificat expiré ou à $jours_cert jour(s) de sa fin." "Shhgone URGENT : certificat HTTPS" \
			"Caddy ne le renouvelle pas : regarde le journal de Caddy, le DNS et le port 80."
	elif [ "$jours_cert" -lt 21 ]; then
		envoyer certificat-bientot $JOUR "certificat TLS à $jours_cert jours de sa fin : le renouvellement automatique échoue"
	fi
	if [ -n "$jours_cert" ] && [ "$court" = 0 ] && [ "$jours_cert" -ge 7 ]; then fini certificat; fi

	# Échéance du domaine : RDAP (registre du domaine, une fois par jour au plus), sinon la date notée.
	fin_dom=""
	if etat_frais domaine-echeance && [ -z "${SHH_ALERTE_RDAP:-}" ]; then
		fin_dom=$(etat_lire domaine-echeance)
	else
		rdap=$(lire SHH_ALERTE_RDAP curl -sS --fail -L --max-time 20 --proto '=https' --proto-redir '=https' \
			-H 'Accept: application/rdap+json' "https://rdap.org/domain/$SHH_DOMAIN")
		fin_dom=$(printf '%s' "$rdap" | tr '{' '\n' | tr '}' '\n' | grep '"eventAction" *: *"expiration"' |
			sed -n 's/.*"eventDate" *: *"\([^"]*\)".*/\1/p' | sed -n 1p || true)
		if [ -n "$fin_dom" ]; then etat_ecrire domaine-echeance "$fin_dom" || true; fi
		# Verrou de transfert chez le registraire (statut RDAP « client transfer prohibited »),
		# pour le bilan du lundi : oui, non, ou rien si RDAP n'a pas répondu.
		if [ -n "$rdap" ]; then
			if grep -qi '"client transfer prohibited"' <<<"$rdap"; then dom_v=oui; else dom_v=non; fi
			etat_ecrire domaine-verrou "$dom_v" || true
		fi
	fi
	dom_verrou=$(etat_lire domaine-verrou)
	# RDAP muet : la plus tardive de la dernière date lue et de la date notée (dates ISO, triées en texte).
	[ -n "$fin_dom" ] || fin_dom=$(printf '%s\n' "$(etat_lire domaine-echeance)" "${SHH_DOMAINE_ECHEANCE:-}" | sort | tail -n 1)
	jours_dom=""
	if [ -n "$fin_dom" ]; then jours_dom=$(jours_jusqua "$fin_dom"); fi
	if [ -z "$jours_dom" ]; then
		envoyer domaine-illisible $SEMAINE "échéance du domaine $SHH_DOMAIN illisible (RDAP) : la noter dans SHH_DOMAINE_ECHEANCE et vérifier le renouvellement automatique chez le registraire"
	elif [ "$jours_dom" -lt 7 ]; then
		envoyer domaine $JOUR "Le domaine $SHH_DOMAIN expire dans $jours_dom jour(s)." "Shhgone URGENT : nom de domaine" \
			"Renouvelle-le maintenant chez le registraire."
	elif [ "$jours_dom" -lt 45 ]; then
		envoyer domaine-bientot $SEMAINE "le domaine $SHH_DOMAIN expire dans $jours_dom jours : vérifier le renouvellement automatique et le moyen de paiement"
	fi
	if [ -n "$jours_dom" ] && [ "$jours_dom" -ge 7 ]; then fini domaine; fi

	# Certificats émis pour le nom (journaux publics Certificate Transparency, via crt.sh, une
	# fois par jour) : tout certificat émis ces 3 derniers jours qui n'est pas celui que sert
	# Caddy est suspect (DNS détourné, autorité trompée, clé du serveur volée qui sert ailleurs).
	# Une erreur de renouvellement suivie d'un nouvel essai le même jour peut aussi le déclencher.
	ct_cache=$(etat_fichier ct)
	if etat_frais ct && [ -z "${SHH_ALERTE_CT:-}" ]; then
		ct=$(cat "$ct_cache" 2>/dev/null || true)
	else
		# Le nom, puis www.<nom> (crt.sh ne rend que les certificats du nom exact demandé).
		ct=$(lire SHH_ALERTE_CT curl -sS --fail --max-time 60 --proto '=https' \
			"https://crt.sh/?q=$SHH_DOMAIN&output=json&exclude=expired")
		ct=$ct$(lire SHH_ALERTE_CT_WWW curl -sS --fail --max-time 60 --proto '=https' \
			"https://crt.sh/?q=www.$SHH_DOMAIN&output=json&exclude=expired")
		etat_ecrire ct "$ct" || true
	fi
	norm() { tr 'A-F' 'a-f' | tr -d ':' | sed 's/^0*//'; }
	serie_ok=$(printf '%s' "$serie_servie" | norm)
	# Numéros de série servis ces 10 derniers jours (vus toutes les 15 min) : avec des
	# certificats de 6 jours, deux certificats légitimes peuvent tomber dans la fenêtre.
	# Calculés en mémoire (disque plein : les séries vues ce passage comptent quand même).
	series=$(etat_lire series-servies)
	for vue in "$serie_ok" "$(printf '%s' "$serie_www" | norm)"; do
		if [ -n "$vue" ] && ! grep -q " $vue\$" <<<"$series"; then series+=$'\n'"$now $vue"; fi
	done
	series=$(printf '%s\n' "$series" | awk -v lim=$((now - 10 * JOUR)) -v fut=$((now + 300)) 'NF == 2 && $1 >= lim && $1 <= fut')
	etat_ecrire series-servies "$series" || true
	if [ -n "$ct" ] && [ -n "$serie_ok" ]; then
		inconnus=0
		while IFS='|' read -r debut serie; do
			if [ -z "$debut" ] || [ -z "$serie" ]; then continue; fi
			t=$(date -u -d "$debut" +%s 2>/dev/null) || continue
			[ $((now - t)) -le $((3 * JOUR)) ] || continue
			grep -q " $(printf '%s' "$serie" | norm)\$" <<<"$series" || inconnus=$((inconnus + 1))
		done < <(printf '%s' "$ct" | tr '{' '\n' | tr '}' '\n' | grep '"serial_number"' |
			sed -n 's/.*"not_before" *: *"\([^"]*\)".*"serial_number" *: *"\([^"]*\)".*/\1|\2/p; t; s/.*"serial_number" *: *"\([^"]*\)".*"not_before" *: *"\([^"]*\)".*/\2|\1/p' || true)
		if [ "$inconnus" -gt 0 ]; then
			envoyer certificat-inconnu $JOUR "$inconnus certificat(s) émis pour $SHH_DOMAIN ou www.$SHH_DOMAIN ces 3 derniers jours, autre(s) que ceux que sert le site." "Shhgone URGENT : certificat HTTPS" \
				"Vérifie sur crt.sh : si ce n'est pas un renouvellement de Caddy, le DNS ou la clé est compromis (README, « Hébergeur et certificat »)."
		fi
	fi

	# DNS : le nom pointe-t-il vers une adresse de cette machine ? (Rien n'est écrit ni envoyé.)
	dns=$(lire SHH_ALERTE_DNS timeout 10 getent ahosts "$SHH_DOMAIN" | awk '{print $1}' | sort -u)
	ips=$(lire SHH_ALERTE_IPS ip -o addr show | awk '{sub(/\/.*/, "", $4); print $4}' | sort -u)
	if [ -n "$dns" ] && [ -n "$ips" ] && [ -z "$(comm -12 <(printf '%s\n' "$dns") <(printf '%s\n' "$ips"))" ]; then
		envoyer dns $JOUR "Le nom $SHH_DOMAIN ne pointe vers aucune adresse de cette machine." "Shhgone URGENT : nom de domaine" \
			"Vérifie les enregistrements DNS chez le registraire (détournement ? expiration ?)."
	elif [ -n "$dns" ]; then
		if [ -n "$ips" ]; then fini dns; fi
	elif etat_existe dns-vide; then
		envoyer dns $JOUR "Le nom $SHH_DOMAIN ne se résout plus." "Shhgone URGENT : nom de domaine" \
			"Personne ne peut ouvrir le site : vérifie les enregistrements DNS et l'échéance du domaine chez le registraire."
	fi
	# Vide deux passages de suite : pas une simple absence de réponse du DNS.
	if [ -n "$dns" ]; then etat_effacer dns-vide; else etat_ecrire dns-vide "$now" || true; fi
fi
if [ -n "${SHH_SERVEUR_ECHEANCE:-}" ]; then
	jours_serv=$(jours_jusqua "$SHH_SERVEUR_ECHEANCE")
	if [ -z "$jours_serv" ]; then
		envoyer hebergement-bientot $SEMAINE "SHH_SERVEUR_ECHEANCE illisible (attendu : AAAA-MM-JJ)"
	elif [ "$jours_serv" -lt 7 ]; then
		envoyer hebergement $JOUR "La location du serveur se termine dans $jours_serv jour(s)." "Shhgone URGENT : location du serveur" \
			"Renouvelle-la maintenant : sinon tout est effacé."
	elif [ "$jours_serv" -lt 45 ]; then
		envoyer hebergement-bientot $SEMAINE "la location du serveur se termine dans $jours_serv jours : renouvellement automatique et moyen de paiement à vérifier, puis la nouvelle fin à noter (urgence.sh reglages)"
	fi
	if [ -n "$jours_serv" ] && [ "$jours_serv" -ge 7 ]; then fini hebergement; fi
fi

# --- Sauvegarde ---------------------------------------------------------------------------------
if [ -n "${SHH_SAUVEGARDE_URL:-}" ]; then
	ok_fichier=${SHH_ALERTE_SAUVEGARDE_OK:-/var/lib/shhdrop-sauvegarde/ok}
	derniere=$(cat "$ok_fichier" 2>/dev/null || true)
	if ! [[ $derniere =~ ^[0-9]+$ ]] || [ $((now - derniere)) -gt $((26 * HEURE)) ]; then
		envoyer sauvegarde $JOUR "Aucune sauvegarde réussie depuis plus de 26 h." "Shhgone URGENT : sauvegarde en échec" \
			"Regarde le bilan de la sauvegarde dans le tableau de bord (deploy/etat.sh), puis le README, « Sauvegarde »."
	else
		fini sauvegarde
	fi
fi

# --- Mises à jour, horloge, unités --------------------------------------------------------------
# Système : au plus une simulation par jour (« apt-get -s » ne change rien).
if etat_frais maj-securite-nombre && [ -z "${SHH_ALERTE_APT:-}" ]; then
	n_secu=$(etat_lire maj-securite-nombre)
else
	n_secu="" n_maj=""
	if simu=$(if [ -n "${SHH_ALERTE_APT:-}" ]; then bash -c "$SHH_ALERTE_APT"; else timeout 120 apt-get -s -o Debug::NoLocking=1 upgrade; fi 2>/dev/null); then
		n_secu=$(grep '^Inst ' <<<"$simu" | grep -ci 'security' || true)
		n_maj=$(grep -c '^Inst ' <<<"$simu" || true)
	fi
	etat_ecrire maj-total-nombre "$n_maj" || true
	etat_ecrire maj-securite-nombre "$n_secu" || true
fi
n_maj=$(etat_lire maj-total-nombre)
n_maj=${n_maj:-?}
redemarrage_demande=non
if [ -e "${SHH_ALERTE_REBOOT:-/var/run/reboot-required}" ]; then redemarrage_demande=oui; fi
if [[ ${n_secu:-} =~ ^[0-9]+$ ]] && [ "$n_secu" -gt 0 ]; then
	envoyer maj-securite $JOUR "$n_secu mise(s) à jour de sécurité du système en attente (apt upgrade, ou vérifier unattended-upgrades)"
fi
if [ -e "${SHH_ALERTE_REBOOT:-/var/run/reboot-required}" ]; then
	envoyer redemarrage $JOUR "une mise à jour demande un redémarrage (noyau ou bibliothèques) : le prévoir, puis déverrouiller le volume chiffré"
fi
# Service : retard de la copie du dépôt sur GitHub (une vérification par jour).
if etat_frais maj-service-retard && [ -z "${SHH_ALERTE_RETARD:-}" ]; then
	retard=$(etat_lire maj-service-retard)
elif [ -n "${SHH_ALERTE_RETARD:-}" ]; then
	retard=$(bash -c "$SHH_ALERTE_RETARD" 2>/dev/null || true)
else
	retard=""
	if git -C "$here/.." rev-parse --git-dir >/dev/null 2>&1 &&
		timeout 60 git -C "$here/.." fetch -q origin main 2>/dev/null; then
		retard=$(git -C "$here/.." rev-list --count HEAD..FETCH_HEAD 2>/dev/null || true)
	fi
	etat_ecrire maj-service-retard "$retard" || true
fi
# Aucun e-mail pour ce retard (décision du propriétaire, 8 décembre 2026) : des commits sur main
# ne sont pas une version finie ; c'est le propriétaire qui publie et installe. Le nombre reste
# dans le tableau de bord (section Entretien), à titre d'information.

# --- Tableau de bord, section « Entretien » (D42-71, deploy/entretien.sh) -----------------------
# Système : réécrit à chaque passage (le serveur le dit « inconnu » s'il a plus de 2 h). Que des
# nombres vérifiés ; nombre de mises à jour inconnu (simulation d'apt ratée) : rien d'écrit (la
# section vieillit, puis « inconnu » ; jamais « à jour » à tort) ; -1 : retard inconnu.
if [[ ${n_maj:-} =~ ^[0-9]{1,6}$ && ${n_secu:-} =~ ^[0-9]{1,6}$ ]]; then
	ent_maj=$n_maj ent_retard=-1 ent_reboot=false
	if [ "$n_secu" -gt "$ent_maj" ]; then ent_maj=$n_secu; fi
	if [[ ${retard:-} =~ ^[0-9]{1,6}$ ]]; then ent_retard=$retard; fi
	if [ "$redemarrage_demande" = oui ]; then ent_reboot=true; fi
	entretien_ecrire systeme "{\"ecrit\":$now,\"maj\":$ent_maj,\"maj_securite\":$n_secu,\"redemarrage\":$ent_reboot,\"retard\":$ent_retard}" || true
fi
ntp=$(lire SHH_ALERTE_NTP timeout 10 timedatectl show -p NTPSynchronized --value)
if [ -n "$ntp" ] && [ "$ntp" != yes ]; then
	envoyer horloge $JOUR "horloge non synchronisée (timedatectl) : échéances des liens et codes à usage unique faussés"
fi
unites=$(lire SHH_ALERTE_UNITES timeout 10 systemctl --failed --no-legend --plain | awk '{print $1}' | grep -c . || true)
if [ "${unites:-0}" -gt 0 ]; then
	envoyer unites $JOUR "$unites unité(s) systemd en échec (systemctl --failed)"
fi

# --- Bilan du lundi (un seul e-mail, résumé ; preuve que l'alerte fonctionne) -------------------
# Chaque lundi (heure UTC), même sans problème, en sections, une ligne par point, avec un verdict :
# ✅ bon, ⚠️ à voir, ❌ à traiter. Pas d'e-mail le lundi = l'alerte, ou la machine, ne marche plus
# (README §4). La partie GitHub (dernier passage de securite.yml, propositions Dependabot) est
# lue par l'API de GitHub avec un jeton en LECTURE SEULE (/etc/shhdrop/alerte_github_jeton,
# deploy/secret.sh) ; sans lui : « non configuré ». Connexions SSH de la semaine : registre de
# ssh-connexion.sh (heure, compte, clé ; jamais d'adresse).
v() { # <ok|av|ko> <texte> [<clé d'alerte>] : une ligne et son verdict (comptés ensuite dans le texte) ;
	# un point à voir ou à traiter, avec une clé, est suivi de sa commande « urgence.sh <cas> »
	# (cas_de) : il montera avec elle dans « À traiter en premier ».
	local cas=""
	case $1 in
	ok) printf '✅ %s\n' "$2" ;;
	av) printf '⚠️ %s\n' "$2" ;;
	ko) printf '❌ %s\n' "$2" ;;
	esac
	if [ "$1" != ok ] && [ -n "${3:-}" ]; then
		cas=$(cas_de "$3")
		[ -z "$cas" ] || printf '     $ sudo %s/deploy/urgence.sh %s\n' "$depot" "$cas"
	fi
}
# deplacer <variable> : retire d'une section ses points ❌ et ⚠️ (avec leurs lignes de suite, plus
# en retrait : commandes, propositions) et les range dans haut_ko et haut_av ; la section dit
# « N à traiter, voir en haut » (« N à voir, … » si aucun n'était ❌ ; chaque information une seule
# fois, D42-72).
haut_ko="" haut_av=""
_bloc="" _etat="" _n=0 _rouge=0
_vider() {
	[ -n "$_etat" ] || return 0
	if [ "$_etat" = ko ]; then _rouge=1; haut_ko+="${haut_ko:+$'\n'}$_bloc"; else haut_av+="${haut_av:+$'\n'}$_bloc"; fi
	_n=$((_n + 1)) _etat="" _bloc=""
}
deplacer() {
	local -n _sec=$1
	local l reste=""
	_etat="" _bloc="" _n=0 _rouge=0
	while IFS= read -r l; do
		case $l in
		"❌ "*) _vider; _etat=ko _bloc=$l ;;
		"⚠️ "*) _vider; _etat=av _bloc=$l ;;
		"     "*)
			if [ -n "$_etat" ]; then _bloc+=$'\n'"$l"; else reste+="${reste:+$'\n'}$l"; fi
			;;
		*) _vider; reste+="${reste:+$'\n'}$l" ;;
		esac
	done <<<"$_sec"
	_vider
	# Rouge (« à traiter ») si la section a perdu au moins un point ❌, orange (« à voir ») sinon.
	if [ "$_n" -gt 0 ]; then
		if [ "$_rouge" = 1 ]; then reste+="${reste:+$'\n'}   $_n à traiter, voir en haut"; else reste+="${reste:+$'\n'}   $_n à voir, voir en haut"; fi
	fi
	_sec=$reste
}
quand() { date -u -d "@$1" '+%Y-%m-%d %H:%M UTC'; }
# Texte venu de GitHub (titres) : une ligne imprimable, 120 caractères au plus.
net() { sed 's/[^[:print:]]/ /g' | cut -c1-120; }

github() { # <chemin sous /repos/<dépôt>> : JSON sur la sortie ; code non nul si illisible
	if [ -n "${SHH_ALERTE_GITHUB:-}" ]; then
		bash -c "$SHH_ALERTE_GITHUB" _ "$1"
		return
	fi
	# Jeton lu par curl depuis un fichier de configuration (jamais sur la ligne de commande).
	curl -sS --fail --max-time 30 --proto '=https' -H 'Accept: application/vnd.github+json' \
		-H 'X-GitHub-Api-Version: 2022-11-28' \
		-K <(printf 'header = "Authorization: Bearer %s"\n' "$(cat "$jeton_gh")") \
		"https://api.github.com/repos/${SHH_ALERTE_GITHUB_DEPOT:-Skoow/shhgone}$1"
}
# Noms lisibles des jobs de .github/workflows/securite.yml.
nom_job() {
	case $1 in
	go) echo "failles des dépendances Go (govulncheck : serveur, relais TURN)" ;;
	caddy) echo "failles de Caddy et de ses dépendances (govulncheck)" ;;
	outils) echo "outils épinglés à jour (deploy/outils-a-jour.sh)" ;;
	fuzz) echo "fuzzing des analyseurs" ;;
	web) echo "failles des dépendances du site (npm audit)" ;;
	engine) echo "failles du moteur Rust (cargo audit)" ;;
	gosec) echo "analyse de notre code Go (gosec)" ;;
	semgrep) echo "analyse de notre code Go et TypeScript (Semgrep)" ;;
	secrets) echo "secrets oubliés dans l'historique (gitleaks)" ;;
	site) echo "contrôle externe du site (ports, TLS, en-têtes)" ;;
	*) printf '%s\n' "$1" | net ;;
	esac
}

jeton_gh=${SHH_ALERTE_GITHUB_JETON:-/etc/shhdrop/alerte_github_jeton}
gh_pret() { { [ -n "${SHH_ALERTE_GITHUB:-}" ] || [ -r "$jeton_gh" ]; } && command -v jq >/dev/null 2>&1; }
bilan_dernier=$(etat_lire bilan)
[[ $bilan_dernier =~ ^[0-9]+$ ]] || bilan_dernier=0
if [ "$(date -u -d "@$now" +%u)" = 1 ] && [ $((now - bilan_dernier)) -ge $((3 * JOUR)) ]; then
	# 1. Intégrité.
	s1=$(
		# Muet (état effacé ou trop vieux) avant « non installé » : un état effacé n'est pas une
		# machine neuve (vu-integrite).
		if [ "$integ_muette" = 1 ]; then
			v ko "Empreinte du serveur : contrôle muet depuis plus de 36 h, ou état effacé (coupé ?)" integrite-muette
		elif [ -z "$integ_resultat" ]; then
			v av "Empreinte du serveur : contrôle non installé (deploy.sh l'installe)" integrite
		elif [ "$integ_resultat" = ok ]; then
			v ok "Empreinte du serveur : rien de changé (dernière vérification le $(quand "$integ_date"))"
		else
			if [[ $integ_dernier_ok =~ ^[0-9]{1,12}$ ]]; then io=" ; dernier contrôle propre le $(quand "$integ_dernier_ok")"; else io=""; fi
			v ko "Empreinte du serveur : ${integ_ecarts:-des} différence(s) (e-mail « URGENT intégrité »$io)" integrite-differences
		fi
		case $integ_paquets in
		0) v ok "Fichiers des paquets Debian conformes aux paquets officiels (dpkg --verify)" ;;
		"") v av "Fichiers des paquets Debian : pas encore vérifiés" integrite ;;
		*) v ko "Fichiers des paquets Debian : $integ_paquets fichier(s) différent(s) des paquets officiels" integrite ;;
		esac
		version=$(cat "$here/.release.version" 2>/dev/null || true)
		case $integ_image in
		ok) v ok "Image en cours${version:+ (web-v$version)} = image signée vérifiée par deploy.sh (et Caddy épinglé)" ;;
		"serveur arrêté" | "aucune version installée") v av "Image${version:+ (web-v$version)} : $integ_image" integrite ;;
		"") v av "Image${version:+ (web-v$version)} : pas encore vérifiée" integrite ;;
		*) v ko "Image${version:+ (web-v$version)} : $integ_image" integrite ;;
		esac
		# Enregistrement des commandes (muet : dans « Autres alertes », une seule fois).
		case $audit_etat in
		ok) v ok "Enregistrement des commandes (auditd, en mémoire) : actif, règles verrouillées" ;;
		absent) v av "Enregistrement des commandes (auditd) : non posé (deploy.sh le pose)" ;;
		volume) v av "Enregistrement des commandes (auditd, en mémoire) : actif ; règles verrouillées au déverrouillage du volume (fermé)" ;;
		esac
		if [ "$audit_attente" = 1 ]; then
			v av "Enregistrement des commandes : nouvelles règles d'audit au prochain redémarrage (règles en service verrouillées)"
		fi
		# Durée couverte par le journal d'audit (C1) ; trop courte : constat audit-muet (section 5).
		if [ -n "$audit_couvre" ] && ! { [[ ${aj_n:-} =~ ^[0-9]+$ ]] && [ "$aj_n" -gt 1 ] && [ "$audit_couvre" -lt 6 ]; }; then
			v ok "Journal d'audit : couvre les $audit_couvre dernières heures"
		fi
		# Défenses (A16) : absentes → « à voir », jamais « Tout est OK » ; arrêtées : section 5.
		case $pieges_etat in
		ok) v ok "Pièges : $pieges_n posé(s), surveillance active" ;;
		pose) v av "Pièges : pose en cours (pieges.sh poser)" ;;
		absent) v av "Pièges : non posés" pieges-non-poses ;;
		esac
		if [ -n "${SHH_ALERTE_PHRASE:-}" ]; then
			v ok "Phrase de reconnaissance : posée"
		else
			v av "Phrase de reconnaissance : non posée (sans elle, un faux e-mail d'alerte ne se reconnaît pas)" phrase-absente
		fi
		# deploy/.env lisible par d'autres comptes alors qu'il contient la phrase (lot I ne le
		# refuse pas) : n'importe quel compte de la machine pourrait imiter une alerte.
		env_mode=$(stat -c %a -- "$env_file" 2>/dev/null || echo 0)
		if [[ $env_mode =~ ^[0-7]+$ ]] && (((8#$env_mode & 8#044) != 0)) && grep -q '^SHH_ALERTE_PHRASE=.' "$env_file" 2>/dev/null; then
			v av "deploy/.env lisible par d'autres comptes alors qu'il contient la phrase : sudo $depot/deploy/urgence.sh phrase (remet 0600 et refait la base d'intégrité avec cette seule différence ; un simple chmod serait signalé la nuit)"
		fi
		# TRACES d'incident encore sur le serveur (urgence.sh, D42-107) : volume chiffré et disque
		# système ; à copier hors du serveur puis effacer, la copie détruite 6 mois au plus après
		# l'incident (en cas de plainte : à la fin de la procédure ; sur le serveur, jamais plus de
		# 6 mois : DÉPASSÉ).
		for td in "$root"/urgence/* "${SHH_URGENCE_RACINE:-/root/urgence}"/traces-*; do
			[ -d "$td" ] && [ ! -L "$td" ] || continue
			tn=${td##*/}
			[[ ${tn#traces-} =~ ^([0-9]{4})([0-9]{2})([0-9]{2})-[0-9]{6}$ ]] || continue
			tt=$(date -u -d "${BASH_REMATCH[1]}-${BASH_REMATCH[2]}-${BASH_REMATCH[3]}" +%s 2>/dev/null) || continue
			tj=$(((now - tt) / JOUR))
			tx="TRACES d'incident sur le serveur : $td (prises le ${BASH_REMATCH[1]}-${BASH_REMATCH[2]}-${BASH_REMATCH[3]}, il y a $tj jour(s)) : copie-les hors du serveur, puis sudo $depot/deploy/urgence.sh traces effacer ; détruis ta copie à la fin de l'enquête, 6 mois au plus (plainte : à la fin de la procédure)"
			if [ "$tj" -ge 183 ]; then v ko "$tx (DÉPASSÉ)" traces; else v av "$tx" traces; fi
		done
		printf '   Base d%sintégrité : %s%s (doit être la dernière ci-dessous, ou celle de ta dernière installation)\n' "'" "${integ_base:-?}" "${integ_volume:+ ; volume : $integ_volume}"
		# Bases refaites ces 7 derniers jours (journal-base d'integrite.sh ; plus d'e-mail à
		# chacune depuis le 8 décembre 2026) : date, nouvelle base, raison.
		jb=${integ_etat%/*}/journal-base
		if [ -r "$jb" ]; then
			tail -n 200 -- "$jb" | while read -r t _ nb r; do
				[[ $t =~ ^[0-9]+$ ]] && [ "$t" -ge $((now - 7 * JOUR)) ] || continue
				printf '   Base refaite le %s : %s (%s)\n' "$(quand "$t")" "$nb" "$(printf '%s' "$r" | tr -d '\000-\037\177' | cut -c1-120)"
			done
		fi
	)
	# 2. Mises à jour à faire.
	s2=$(
		if [[ ${n_secu:-} =~ ^[0-9]+$ ]] && [ "$n_secu" -gt 0 ]; then
			v av "Système : $n_secu mise(s) à jour de sécurité en attente (sur ${n_maj:-?}) : vérifier unattended-upgrades" maj-securite
		elif [[ ${n_maj:-} =~ ^[0-9]+$ ]] && [ "$n_maj" -gt 0 ]; then
			v av "Système : $n_maj mise(s) à jour en attente, aucune de sécurité" maj-securite
		elif [ -z "$n_secu" ]; then
			v av "Système : mises à jour en attente illisibles (apt en échec)" maj-securite
		else
			v ok "Système à jour"
		fi
		if [ "$redemarrage_demande" = oui ]; then
			v av "Redémarrage nécessaire (noyau ou bibliothèques) : le prévoir, puis déverrouiller le volume" redemarrage
		else
			v ok "Aucun redémarrage nécessaire"
		fi
		if [ -z "${SHH_ALERTE_GITHUB:-}" ] && [ ! -r "$jeton_gh" ]; then
			v ok "GitHub : facultatif, non configuré (les failles des dépendances sont vérifiées sans GitHub, section Entretien du tableau de bord)"
		elif ! command -v jq >/dev/null 2>&1; then
			v av "GitHub : jq absent (deploy.sh l'installe)"
		else
			runs=$(github "/actions/workflows/securite.yml/runs?per_page=1&status=completed" 2>/dev/null) || runs=
			run_id=$(printf '%s' "$runs" | jq -r '.workflow_runs[0].id // empty' 2>/dev/null) || run_id=
			if [[ ! $run_id =~ ^[0-9]+$ ]]; then
				v av "GitHub : vérification de sécurité illisible (réseau, jeton expiré ou sans droit Actions)"
			else
				run_date=$(printf '%s' "$runs" | jq -r '.workflow_runs[0].created_at // empty' | net)
				t_run=$(date -u -d "$run_date" +%s 2>/dev/null || echo 0)
				if [ $((now - t_run)) -gt $((8 * JOUR)) ]; then
					v av "Vérification de sécurité : aucun passage depuis le ${run_date%%T*} (workflows planifiés désactivés par GitHub ? les réactiver dans l'onglet Actions)"
				fi
				jobs=$(github "/actions/runs/$run_id/jobs?per_page=50" 2>/dev/null | jq -r '.jobs[] | "\(.conclusion // "en cours") \(.name)"' 2>/dev/null) || jobs=
				if [ -z "$jobs" ]; then
					v av "Vérification de sécurité du ${run_date%%T*} : jobs illisibles"
				fi
				while read -r c j; do
					[ -n "$j" ] || continue
					case $c in
					success) v ok "$(nom_job "$j") : rien trouvé (${run_date%%T*})" ;;
					skipped) v av "$(nom_job "$j") : sauté (${run_date%%T*})" ;;
					*) v ko "$(nom_job "$j") : $(printf '%s' "$c" | net) (${run_date%%T*}) : lire le journal du job (onglet Actions)" ;;
					esac
				done <<<"$jobs"
			fi
			prs=$(github "/pulls?state=open&per_page=100" 2>/dev/null | jq -r '.[] | select(.user.login == "dependabot[bot]") | .title' 2>/dev/null) || prs="?"
			if [ "$prs" = "?" ]; then
				v av "Dependabot : propositions illisibles (jeton sans droit Pull requests ?)"
			elif [ -z "$prs" ]; then
				v ok "Dependabot : aucune proposition ouverte (dont Caddy)"
			else
				n=$(printf '%s\n' "$prs" | grep -c .)
				v av "Dependabot : $n proposition(s) ouverte(s), à relire puis fusionner :"
				printf '%s\n' "$prs" | net | head -n 15 | sed 's/^/     - /'
			fi
		fi
	)
	# 3. Santé : dates et état réels (ce que ce script a déjà lu plus haut ; DNS par dig).
	s3=$(
		# E-mails d'alerte en échec (envoi-echec de courriel.sh, A15).
		courriel_etat "$etat" "$depot" || true
		# Certificat HTTPS.
		fin_txt=""
		if [ -n "${fin_cert:-}" ]; then fin_txt=$(date -u -d "$fin_cert" '+%Y-%m-%d %H:%M UTC' 2>/dev/null || true); fi
		emet=$(printf '%s' "${emetteur:-?}" | net)
		if [ "$couper" = 1 ]; then
			# Site coupé exprès (urgence.sh couper) : ni certificat ni réponse du site à contrôler.
			if [[ $couper_depuis =~ ^[0-9]+$ ]]; then c_date=$(quand "$couper_depuis"); else c_date="une date inconnue"; fi
			v av "Mise à l'abri : site coupé volontairement depuis $c_date (certificat et réponse du site non contrôlés)" couper-volontaire
		elif ! [[ ${jours_cert:-} =~ ^-?[0-9]+$ ]]; then
			v ko "Certificat HTTPS : illisible sur ${SHH_DOMAIN:-?}:443" certificat
		elif [ "${court:-0}" = 1 ]; then
			if [ "${heures_cert:-0}" -lt 36 ]; then
				v ko "Certificat HTTPS ($emet, 6 jours) : fin le $fin_txt, renouvellement automatique EN ÉCHEC" certificat
			else
				v ok "Certificat HTTPS ($emet, 6 jours) : fin le $fin_txt, renouvellement automatique OK"
			fi
		elif [ "$jours_cert" -lt 7 ]; then
			v ko "Certificat HTTPS ($emet) : fin le $fin_txt, renouvellement automatique EN ÉCHEC" certificat
		elif [ "$jours_cert" -lt 21 ]; then
			v av "Certificat HTTPS ($emet) : fin le $fin_txt, renouvellement automatique en retard" certificat
		else
			v ok "Certificat HTTPS ($emet) : fin le $fin_txt, renouvellement automatique OK"
		fi
		# Domaine, hébergement.
		if ! [[ ${jours_dom:-} =~ ^-?[0-9]+$ ]]; then
			v av "Nom de domaine : échéance illisible (RDAP) et non notée (SHH_DOMAINE_ECHEANCE)" domaine-illisible
		else
			t="Nom de domaine : échéance le ${fin_dom%%T*} ($jours_dom jours)"
			if [ "$jours_dom" -lt 7 ]; then v ko "$t" domaine; elif [ "$jours_dom" -lt 45 ]; then v av "$t" domaine-bientot; else v ok "$t"; fi
		fi
		case ${dom_verrou:-} in
		oui) v ok "Nom de domaine : verrou de transfert actif chez le registraire" ;;
		non) v av "Nom de domaine : verrou de transfert NON actif (l'activer chez le registraire, §15.4)" domaine ;;
		*) v av "Nom de domaine : verrou de transfert illisible (RDAP)" domaine ;;
		esac
		if ! [[ ${jours_serv:-} =~ ^-?[0-9]+$ ]]; then
			v av "Hébergement : échéance non renseignée (fin de la location)" reglages
		else
			t="Hébergement : fin de la location le $SHH_SERVEUR_ECHEANCE ($jours_serv jours)"
			if [ "$jours_serv" -lt 7 ]; then v ko "$t" hebergement; elif [ "$jours_serv" -lt 45 ]; then v av "$t" hebergement-bientot; else v ok "$t"; fi
		fi
		# DNS : DNSSEC (délégation signée : enregistrement DS chez le parent), CAA, SPF, DKIM, DMARC.
		if [ -n "${SHH_DOMAIN:-}" ] && { [ -n "${SHH_ALERTE_DIG:-}" ] || command -v dig >/dev/null 2>&1; }; then
			dg() {
				if [ -n "${SHH_ALERTE_DIG:-}" ]; then bash -c "$SHH_ALERTE_DIG" _ "$@" 2>/dev/null || true; else timeout 12 dig +short +time=5 +tries=2 "$@" 2>/dev/null || true; fi
			}
			if [ -n "$(dg DS "$SHH_DOMAIN")" ]; then v ok "DNSSEC : actif (délégation signée)"; else v ko "DNSSEC : absent (aucun enregistrement DS)" dns; fi
			caa=$(dg CAA "$SHH_DOMAIN")
			if grep -q 'accounturi=' <<<"$caa"; then
				v ok "CAA : présent, lié au compte ACME"
			elif [ -n "$caa" ]; then
				v av "CAA : présent, pas encore lié au compte ACME (enregistrement à poser chez le registraire)" reglages
			else
				v ko "CAA : absent" dns
			fi
			if grep -q 'v=spf1' <<<"$(dg TXT "$SHH_DOMAIN")"; then v ok "SPF : présent"; else v av "SPF : absent" dns; fi
			if grep -q 'v=DMARC1' <<<"$(dg TXT "_dmarc.$SHH_DOMAIN")"; then v ok "DMARC : présent"; else v av "DMARC : absent" dns; fi
			dkim=""
			for sel in ${SHH_ALERTE_DKIM_SELECTEURS:-default google selector1 selector2 k1 mail dkim protonmail s1 s2}; do
				[[ $sel =~ ^[A-Za-z0-9._-]+$ ]] || continue
				if grep -q 'p=' <<<"$(dg TXT "$sel._domainkey.$SHH_DOMAIN")"; then dkim=$sel && break; fi
			done
			if [ -n "$dkim" ]; then v ok "DKIM : présent (sélecteur $dkim)"; else v av "DKIM : introuvable (à activer chez ton fournisseur d'e-mail, puis noter son sélecteur)" reglages; fi
		else
			v av "DNS (DNSSEC, CAA, SPF, DKIM, DMARC) : non vérifié (dig absent ; deploy.sh l'installe)"
		fi
		# Site joignable, version servie (site coupé exprès : dit plus haut).
		if [ -n "${SHH_DOMAIN:-}" ] && [ "$couper" != 1 ]; then
			rep=$(lire SHH_ALERTE_TEMPS curl -sS -o /dev/null --max-time 20 --proto '=https' -w '%{http_code} %{time_total}' "https://$SHH_DOMAIN/")
			read -r code_site temps <<<"$rep"
			if [ "${code_site:-}" = 200 ] || { [ "${code_site:-}" = 503 ] && [ "${SHH_PREPROD:-0}" = 1 ]; }; then
				ms=$(awk -v t="${temps:-0}" 'BEGIN{printf "%d", t * 1000}')
				t="Site joignable : https://$SHH_DOMAIN/ répond $code_site en $ms ms"
				[ "$code_site" = 503 ] && t+=" (préproduction : page de maintenance)"
				if [ "$ms" -gt 3000 ]; then v av "$t (lent)" serveur; else v ok "$t"; fi
			else
				v ko "Site : https://$SHH_DOMAIN/ ne répond pas normalement (${code_site:-aucune réponse})" serveur
			fi
		fi
		# Contrôle horaire de GitHub (verifier-site.yml) : site en ligne = une Release signée.
		# Contrôle de moins de 3 h seulement ; un échec seul peut être une panne passagère (⚠️) ;
		# 3 de suite : ❌. Sans jeton : « non vérifiable », jamais ✅ (A16).
		if [ "$couper" != 1 ] && gh_pret; then
			vs=$(github "/actions/workflows/verifier-site.yml/runs?per_page=3&status=completed" 2>/dev/null |
				jq -r '.workflow_runs[:3][] | "\(.conclusion) \(.created_at)"' 2>/dev/null | net) || vs=
			vs_c=${vs%%$'\n'*} vs_d=""
			vs_d=${vs_c#* } vs_c=${vs_c%% *}
			vs_t=$(date -u -d "$vs_d" +%s 2>/dev/null || echo 0)
			vs_ech=$(grep -c '^failure ' <<<"$vs" || true)
			if [ -z "$vs" ]; then
				v av "Version servie : contrôle de GitHub illisible ou pas encore lancé (verifier-site.yml)"
			elif [ "$vs_ech" -ge 3 ]; then
				v ko "Version servie : les 3 derniers contrôles de GitHub ont ÉCHOUÉ (dernier le $vs_d, verifier-site.yml)" integrite
			elif [ $((now - vs_t)) -gt $((3 * HEURE)) ]; then
				v av "Version servie : contrôle horaire de GitHub arrêté (dernier le $vs_d ; workflow désactivé ? le réactiver dans l'onglet Actions)"
			elif [ "$vs_c" != success ]; then
				v av "Version servie : le dernier contrôle de GitHub a échoué ($vs_d ; panne passagère ? regarder le suivant)"
			else
				v ok "Version servie = Release signée (contrôle de GitHub du $vs_d)"
			fi
		elif [ "$couper" != 1 ]; then
			printf '   Version servie : non vérifiable (contrôle de GitHub non configuré : jeton ou jq absent)\n'
		fi
		# Machine.
		if ! [[ ${pct_donnees:-} =~ ^[0-9]+$ ]]; then
			v av "Disque des données : illisible" disque-données
		elif [ "$pct_donnees" -ge 90 ]; then
			v ko "Disque des données : $pct_donnees % occupé" disque-données
		elif [ "$pct_donnees" -ge 75 ]; then
			v av "Disque des données : $pct_donnees % occupé" disque-données-bientot
		else
			v ok "Disque des données : $pct_donnees % occupé"
		fi
		if ! [[ ${mem_pct:-} =~ ^[0-9]+$ ]]; then
			v av "Mémoire : illisible" memoire
		elif [ "$mem_pct" -lt 10 ]; then
			v ko "Mémoire : $mem_pct % disponible" memoire
		else
			v ok "Mémoire : $mem_pct % disponible"
		fi
		if [ -z "${SHH_SAUVEGARDE_URL:-}" ]; then
			v av "Sauvegarde : non surveillée (SHH_SAUVEGARDE_URL absente)"
		elif [[ ${derniere:-} =~ ^[0-9]+$ ]] && [ $((now - derniere)) -le $((26 * HEURE)) ]; then
			v ok "Sauvegarde : dernière réussie le $(quand "$derniere")"
		elif [[ ${derniere:-} =~ ^[0-9]+$ ]]; then
			v ko "Sauvegarde : dernière réussie le $(quand "$derniere") (plus de 26 h)" sauvegarde
		else
			v ko "Sauvegarde : aucune réussie" sauvegarde
		fi
		# Maintenance programmée (deploy/maintenance.sh, D42-32).
		if [ -n "${SHH_ALERTE_DEMARRAGE_SERVEUR+x}" ]; then dem_serveur=$SHH_ALERTE_DEMARRAGE_SERVEUR; else dem_serveur=$(annonce_demarrage); fi
		m_code=0
		m_texte=$(annonce_etat "$root/data/maintenance" "$now" "$dem_serveur") || m_code=$?
		case $m_code in
		0 | 1 | 3) v ok "Maintenance programmée : $m_texte" ;;
		*) v av "Maintenance programmée : $m_texte" ;;
		esac
		demarrage=$(lire SHH_ALERTE_DEMARRAGE timeout 10 uptime -s)
		printf '   Dernier redémarrage de la machine : %s\n' "$(printf '%s' "${demarrage:-?}" | net)"
	)
	# 4. Connexions SSH de la semaine (registre de ssh-connexion.sh).
	registre_ssh=${SHH_ALERTE_SSH:-/var/lib/shhdrop-ssh/connexions}
	semaine=$(awk -v lim=$((now - 7 * JOUR)) '$1 ~ /^[0-9]+$/ && $1 >= lim' "$registre_ssh" 2>/dev/null || true)
	s4=$(
		if [ -z "$semaine" ]; then
			printf '   Aucune connexion SSH ces 7 derniers jours.\n'
		else
			printf '   %s connexion(s) ces 7 derniers jours (vérifier que ce sont bien les tiennes) :\n' "$(printf '%s\n' "$semaine" | grep -c .)"
			printf '%s\n' "$semaine" | tail -n 30 | while read -r t c k; do
				printf '     - %s, compte %s, clé %s\n' "$(quand "$t")" "$(printf '%s' "$c" | net)" "$(printf '%s' "$k" | net)"
			done
		fi
	)
	# 5. Autres alertes en cours : seulement les constats que les sections 1 à 3 ne disent pas
	# déjà (chaque information une seule fois dans le bilan, D42-72).
	s5=$(
		for c in "${constats[@]}"; do
			IFS=$'\t' read -r c_niv c_cle c_txt <<<"$c"
			case $c_cle in
			sauvegarde | memoire | redemarrage | maj-securite | integrite-* | \
				certificat | certificat-bientot | domaine | domaine-bientot | domaine-illisible | \
				hebergement | hebergement-bientot | disque-données | disque-données-bientot) continue ;;
			esac
			if [ "$c_niv" = URGENT ]; then v ko "$c_txt" "$c_cle"; else v av "$c_txt" "$c_cle"; fi
		done
	)
	n_ko=$(printf '%s\n%s\n%s\n%s\n' "$s1" "$s2" "$s3" "$s5" | grep -c '^❌' || true)
	n_av=$(printf '%s\n%s\n%s\n%s\n' "$s1" "$s2" "$s3" "$s5" | grep -c '^⚠️' || true)
	# « À traiter en premier » : chaque point ❌ puis ⚠️ avec sa commande, juste sous l'intro ; il
	# n'est plus répété dans sa section (D42-72).
	haut=""
	if [ "$n_ko" != 0 ] || [ "$n_av" != 0 ]; then
		deplacer s1
		deplacer s2
		deplacer s3
		deplacer s5
		haut="À traiter en premier
$haut_ko${haut_ko:+${haut_av:+$'\n'}}$haut_av

"
	fi
	bilan="Bilan du lundi de la machine (deploy/alerte.sh). ✅ bon, ⚠️ à voir, ❌ à traiter.

${haut}1. Intégrité du serveur
$s1

2. Mises à jour à faire
$s2

3. Santé
$s3

4. Connexions SSH de la semaine (jamais d'adresse IP)
$s4"
	if [ -n "$s5" ]; then
		bilan+=$'\n\n5. Autres alertes en cours (encore vraies à ce passage)\n'"$s5"
	fi
	if [ "$n_ko" = 0 ] && [ "$n_av" = 0 ]; then
		bilan+=$'\n\nRien à signaler : Tout est OK.'
		objet_bilan="Shhgone Bilan du lundi : Tout est OK"
	else
		objet_bilan="Shhgone Bilan du lundi : $n_ko à traiter, $n_av à voir"
	fi
	bilan+=$'\n\nPas d\'e-mail un lundi = alerte : la machine ou son alerte ne marche plus (README §4).'
	envoyer bilan $((3 * JOUR)) "$bilan" "$objet_bilan"
fi

# --- Tableau de bord : failles connues des dépendances (D42-71, deploy/dependances.sh) ----------
# Base publique OSV, sans jeton ; en dernier, après les alertes (un OSV lent ne les retarde
# jamais). Une fois par jour, une fois par heure après un essai raté, et dès que la version en
# service change. Ne fait jamais échouer l'alerte.
deps_commit=$(cat "${SHH_ALERTE_RELEASE_COMMIT:-$here/.release.commit}" 2>/dev/null || true)
if [[ $deps_commit =~ ^[0-9a-f]{40}$ ]] && command -v jq >/dev/null 2>&1; then
	deps_prec=$(jq -c '.dependances // empty' "${SHH_ENTRETIEN_DIR:-/var/lib/shhdrop-entretien}/entretien.json" 2>/dev/null || true)
	deps_dernier=$(etat_lire dependances)
	[[ $deps_dernier =~ ^[0-9]+$ ]] || deps_dernier=0
	deps_attente=$JOUR
	if [ "$(printf '%s' "$deps_prec" | jq -r '.lu' 2>/dev/null || true)" != true ]; then deps_attente=$HEURE; fi
	if [ "$(printf '%s' "$deps_prec" | jq -r '.commit // ""' 2>/dev/null || true)" != "$deps_commit" ] ||
		[ $((now - deps_dernier)) -ge "$deps_attente" ]; then
		etat_ecrire dependances "$now" || true
		if deps_nouv=$(SHH_DEPENDANCES_MAINTENANT=$now dependances_verifier "$here/.." "$deps_commit") &&
			deps_nouv=$(dependances_fusionner "$deps_prec" "$deps_nouv"); then
			entretien_ecrire dependances "$deps_nouv" || true
		fi
	fi
fi
