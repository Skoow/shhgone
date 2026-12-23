#!/usr/bin/env bash
# Banc d'essai de deploy/entretien-action.sh (make lint-deploy ; D42-72), sans réseau ni root :
# une copie du dossier deploy/ (scripts seulement), un faux volume chiffré, et les fonctions qui
# touchent la machine remplacées (lancer_sauvegarde, lancer_apt, etiquettes_site, verifier_site).
# On vérifie : demandes invalides ignorées et effacées (autre nom, lien, dossier ; contenu jamais
# lu) ; limite d'une fois par 15 min (refus noté, un seul e-mail de refus) ; verrou (une seule
# action à la fois, demandes laissées) ; e-mail à chaque action ; état écrit dans entretien.json et
# accepté par le serveur ; apt-get sans suppression ni nouveau paquet, sans redémarrage ; site :
# version identique ou plus ancienne refusée, la plus haute choisie, vérification exigée (sans
# cosign épinglé : refus), commit jamais donné.
# shellcheck disable=SC1091,SC2030,SC2031,SC2329 # copie chargée dans des sous-shells ; imitations
# appelées par le script chargé
set -euo pipefail
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
w=$(mktemp -d)
trap 'rm -rf -- "$w"' EXIT
echec=0
ko() {
	printf 'ÉCHEC : %s\n' "$*" >&2
	echec=1
}
command -v jq >/dev/null || {
	echo "test-entretien-action : jq introuvable" >&2
	exit 1
}

dep=$w/depot/deploy
mkdir -p "$dep" "$w/racine/demandes" "$w/courriels" "$w/alerte"
cp "$here"/entretien-action.sh "$here"/entretien.sh "$here"/courriel.sh "$here"/provenance.sh "$here"/lire-env.sh "$dep/"
printf '1.4.2\n' >"$dep/.release.version"
cat >"$dep/.env" <<EOF
SHH_DATA_ROOT=$w/racine
SHH_ALERTE_A=proprietaire@exemple.test
SHH_ALERTE_SMTP_HOST=smtp.exemple.test
SHH_ALERTE_SMTP_USER=alerte
SHH_ALERTE_FROM='Alerte <alerte@exemple.test>'
EOF
chmod 0600 "$dep/.env"
export SHH_ENTRETIEN_DIR=$w/entretien SHH_ACTIONS_ETAT=$w/etat SHH_ALERTE_ETAT=$w/alerte SHH_ACTIONS_REBOOT=$w/reboot
# Un fichier par e-mail, rendu lisible (objet décodé).
export SHH_COURRIEL_ENVOI=". '$dep/courriel.sh'; courriel_lisible >\"\$(mktemp -p '$w/courriels')\""

# Imitations : chaque appel est noté dans $w/appels.
cat >"$w/faux.sh" <<'EOF'
lancer_sauvegarde() { echo sauvegarde >>"$W/appels"; [ ! -e "$W/sauvegarde-ratee" ]; }
lancer_apt() {
	echo "apt $*" >>"$W/appels"
	if [[ " $* " == *" update "* ]]; then [ ! -e "$W/miroir-ko" ]; return; fi
	if [ -e "$W/upgrade-ko" ]; then
		printf '3 upgraded, 0 newly installed, 0 to remove and 1 not upgraded.\nSetting up a (1.2) ...\nE: Sub-process returned an error code\n'
		return 100
	fi
	printf 'Reading package lists...\nThe following packages will be upgraded:\n  a b c\n3 upgraded, 0 newly installed, 0 to remove and 1 not upgraded.\n'
}
etiquettes_site() { echo etiquettes >>"$W/appels"; cat "$W/etiquettes"; }
verifier_site() { echo "verifier $1" >>"$W/appels"; [ ! -e "$W/verif-ratee" ] && printf 'sha256:%064d\n' 7; }
EOF
# lancer [faux] : un passage du minuteur, la copie chargée puis principal (imitations : « faux »).
lancer() {
	(
		export W=$w
		# shellcheck source=deploy/entretien-action.sh
		. "$dep/entretien-action.sh"
		# shellcheck disable=SC1091
		if [ "${1:-faux}" = faux ]; then . "$w/faux.sh"; fi
		principal
	) 2>>"$w/journal" || ko "passage : code non nul"
}
demander() { printf '%s' "${2:-$1}" >"$w/racine/demandes/$1"; }
appels() { grep -c -- "$1" "$w/appels" 2>/dev/null || true; }
etat() { jq -r "$1" "$w/entretien/entretien.json" 2>/dev/null; }
courriels() { find "$w/courriels" -type f | wc -l; }
dernier_courriel() { find "$w/courriels" -type f -printf '%T@ %p\n' | sort -n | tail -n 1 | cut -d' ' -f2- | xargs cat; }
vider_courriels() { rm -f "$w/courriels"/*; }
oublier() { rm -f "$w/etat/$1.debut" "$w/etat/$1.refus"; }

# 1. Demandes invalides : ignorées, effacées, rien lancé ; le contenu d'une vraie demande n'est
# jamais lu (une commande dedans ne tourne pas).
demander reboot
demander SAUVEGARDE
demander .site
ln -s /etc/passwd "$w/racine/demandes/site"
mkdir "$w/racine/demandes/systeme" && touch "$w/racine/demandes/systeme/x"
mkfifo "$w/racine/demandes/tube"
lancer
[ -z "$(ls -A "$w/racine/demandes")" ] || ko "invalides : dossier non vidé : $(ls -A "$w/racine/demandes")"
[ ! -s "$w/appels" ] || ko "invalides : action lancée : $(cat "$w/appels")"
[ "$(courriels)" = 0 ] || ko "invalides : e-mail envoyé"
[ -e /etc/passwd ] || ko "invalides : cible du lien effacée"
demander sauvegarde "\$(touch $w/pwned)"
lancer
[ ! -e "$w/pwned" ] || ko "contenu de la demande exécuté"

# 2. Sauvegarde : lancée, état et e-mail.
[ "$(appels sauvegarde)" = 1 ] || ko "sauvegarde : $(appels sauvegarde) appel(s)"
[ ! -e "$w/racine/demandes/sauvegarde" ] || ko "sauvegarde : demande non effacée"
[ "$(etat .actions.sauvegarde.etat)" = reussie ] || ko "sauvegarde : état $(etat .actions.sauvegarde)"
[ "$(etat '.actions.sauvegarde.debut > 0 and .actions.sauvegarde.fin >= .actions.sauvegarde.debut')" = true ] || ko "sauvegarde : dates"
[ "$(courriels)" = 1 ] || ko "sauvegarde : $(courriels) e-mail(s)"
m=$(dernier_courriel)
grep -q '^Subject: Shhgone Action : Sauvegarde, réussie' <<<"$m" || ko "sauvegarde : objet $(grep '^Subject' <<<"$m")"
grep -q 'Si ce n.est pas toi' <<<"$m" || ko "sauvegarde : e-mail sans l'avertissement"

# 3. Limite : redemandée tout de suite, refusée (notée, un seul e-mail de refus).
vider_courriels
demander sauvegarde
lancer
demander sauvegarde
lancer
[ "$(appels sauvegarde)" = 1 ] || ko "limite : relancée ($(appels sauvegarde) appels)"
[ "$(etat .actions.sauvegarde.etat)" = reussie ] || ko "limite : état écrasé $(etat .actions.sauvegarde)"
[ "$(etat '.actions.sauvegarde.refus >= .actions.sauvegarde.debut')" = true ] || ko "limite : refus non noté"
[ "$(courriels)" = 1 ] || ko "limite : $(courriels) e-mail(s) de refus (1 attendu)"
grep -q 'refusée' <<<"$(dernier_courriel)" || ko "limite : e-mail de refus"
[ ! -e "$w/racine/demandes/sauvegarde" ] || ko "limite : demande refusée non effacée"
# 15 min plus tard : de nouveau possible (et un échec est dit).
printf '%s' $(($(date +%s) - 901)) >"$w/etat/sauvegarde.debut"
touch "$w/sauvegarde-ratee"
vider_courriels
demander sauvegarde
lancer
[ "$(appels sauvegarde)" = 2 ] || ko "après 15 min : non relancée"
[ "$(etat .actions.sauvegarde.etat)" = echec ] || ko "échec : état $(etat .actions.sauvegarde)"
grep -q '^Subject: Shhgone Action : Sauvegarde, ÉCHEC' <<<"$(dernier_courriel)" || ko "échec : objet"
rm -f "$w/sauvegarde-ratee"

# 4. Verrou : un passage en cours, le suivant ne prend rien et laisse la demande.
demander systeme
(
	flock 8
	sleep 3
) 8>"$w/etat/verrou" &
sleep 1
lancer
[ "$(appels apt)" = 0 ] || ko "verrou : action lancée pendant une autre"
[ -e "$w/racine/demandes/systeme" ] || ko "verrou : demande perdue"
wait

# 5. Système : update puis upgrade, sans suppression ni nouveau paquet, jamais de redémarrage.
touch "$w/reboot" "$w/alerte/maj-securite-nombre"
vider_courriels
lancer
[ "$(appels 'apt --error-on=any update')" = 1 ] && [ "$(appels 'apt -y')" = 1 ] || ko "système : appels $(cat "$w/appels")"
grep -E 'dist-upgrade|full-upgrade|autoremove|remove|purge|with-new-pkgs|reboot|shutdown' "$w/appels" && ko "système : commande interdite"
grep -q 'apt -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold upgrade$' "$w/appels" || ko "système : upgrade attendu"
[ "$(etat '.actions.systeme | .etat == "reussie" and .paquets == 3 and .redemarrage == true')" = true ] || ko "système : état $(etat .actions.systeme)"
[ ! -e "$w/alerte/maj-securite-nombre" ] || ko "système : compte d'alerte.sh gardé"
m=$(dernier_courriel)
grep -q '3 paquet(s), aucun supprimé' <<<"$m" || ko "système : e-mail sans le nombre de paquets"
grep -q 'Redémarrage demandé' <<<"$m" || ko "système : e-mail sans le redémarrage demandé"
grep -qiE '(^|[^0-9])([0-9]{1,3}\.){3}[0-9]{1,3}([^0-9]|$)' <<<"$m" && ko "système : adresse dans l'e-mail"

# Miroir injoignable : échec dit, rien d'installé ; échec en cours d'installation : seuls les
# paquets vraiment installés sont comptés.
: >"$w/appels"
touch "$w/miroir-ko"
oublier systeme
demander systeme
lancer
[ "$(etat .actions.systeme.etat)" = echec ] && [ "$(appels 'apt -y')" = 0 ] || ko "système : miroir injoignable, état $(etat .actions.systeme)"
rm "$w/miroir-ko"
touch "$w/upgrade-ko"
oublier systeme
demander systeme
lancer
[ "$(etat '.actions.systeme | .etat == "echec" and .paquets == 1')" = true ] || ko "système : échec en cours, état $(etat .actions.systeme)"
rm "$w/upgrade-ko"
# Le vrai apt-get rend un échec avec cette option quand le miroir ne répond pas.
mkdir -p "$w/apt/lists/partial" "$w/apt/cache/archives/partial"
echo 'deb [trusted=yes] http://127.0.0.1:9 x main' >"$w/apt/sources"
if (
	. "$dep/entretien-action.sh"
	lancer_apt() { apt-get -q -o Dir::Etc::sourcelist="$w/apt/sources" -o Dir::Etc::sourceparts=/dev/null -o Dir::State::lists="$w/apt/lists" \
		-o Dir::Cache="$w/apt/cache" -o APT::Sandbox::User="$(id -un)" -o Acquire::Retries=0 -o Acquire::http::Proxy=false "$@"; }
	action_systeme
	[ "$r_etat" = reussie ]
) >"$w/apt/sortie" 2>&1; then ko "système : miroir injoignable, vrai apt-get dit réussi"; fi
grep -q 'Failed to' "$w/apt/sortie" || ko "système : vrai apt-get non essayé ($(tail -n 3 "$w/apt/sortie"))"

# 6. Site : identique ou plus ancienne refusée ; la plus haute (ordre des versions) vérifiée.
printf '%s\trefs/tags/web-v1.4.2\n%s\trefs/tags/web-v1.3.0\n' "$(printf 'a%.0s' {1..40})" "$(printf 'b%.0s' {1..40})" >"$w/etiquettes"
demander site
lancer
[ "$(appels verifier)" = 0 ] || ko "site : même version vérifiée"
[ "$(etat '.actions.site | .etat == "a_jour" and .version == "1.4.2"')" = true ] || ko "site à jour : $(etat .actions.site)"
oublier site
printf '%s\trefs/tags/web-v1.3.9\n' "$(printf 'c%.0s' {1..40})" >"$w/etiquettes"
demander site
lancer
[ "$(appels verifier)" = 0 ] || ko "site : version plus ancienne vérifiée"
[ "$(etat .actions.site.etat)" = a_jour ] || ko "site plus ancien : $(etat .actions.site)"
oublier site
c40=$(printf 'd%.0s' {1..40})
{
	printf '%s\trefs/tags/web-v1.9.0\n%s\trefs/tags/web-v1.10.0\n' "$c40" "$c40"
	printf '%s\trefs/tags/web-v2.0.0^{}\n%s\trefs/tags/web-v01.2.3\n%s\trefs/tags/web-v9.9.9;reboot\n' "$c40" "$c40" "$c40"
	printf '%s\trefs/tags/web-v3.0.0-rc1\n%s\trefs/heads/web-v8.0.0\n' "$c40" "$c40"
} >"$w/etiquettes"
vider_courriels
demander site
lancer
[ "$(appels 'verifier 1.10.0')" = 1 ] && [ "$(appels verifier)" = 1 ] || ko "site : vérifiée $(grep verifier "$w/appels")"
[ "$(etat '.actions.site | .etat == "pret" and .version == "1.10.0" and (.empreinte | test("^sha256:0+7$"))')" = true ] || ko "site prêt : $(etat .actions.site)"
m=$(dernier_courriel)
grep -q "deploy/deploy.sh sha256:0*7 1.10.0 <commit complet donné par la conversation de développement>" <<<"$m" || ko "site : commande $m"
# Hors empreinte d'image et frontière MIME : aucune suite de 40 chiffres hexadécimaux (un commit).
sed -E 's/sha256:[0-9a-f]{64}//g; /=_shhgone_/d' <<<"$m" | grep -cE '[0-9a-f]{40}' >/dev/null && ko "site : un commit est donné dans l'e-mail"
grep -q '^Subject: Shhgone Action : Dernière version du site, vérifiée, à installer' <<<"$m" || ko "site : objet"
[ "$(cat "$dep/.release.version")" = 1.4.2 ] || ko "site : version en service changée"
# Vérification refusée : échec, jamais « prêt ».
oublier site
touch "$w/verif-ratee"
demander site
lancer
[ "$(etat .actions.site.etat)" = echec ] || ko "site refusé : $(etat .actions.site)"
grep -q 'REFUSÉE' <<<"$(dernier_courriel)" || ko "site refusé : e-mail"
rm -f "$w/verif-ratee"
# Sans imitation de la vérification : cosign épinglé absent ici, donc refus (aucun contournement).
oublier site
printf '%s\trefs/tags/web-v1.10.0\n' "$c40" >"$w/etiquettes"
demander site
(
	export W=$w PATH="$w/vide:/usr/bin:/bin"
	mkdir -p "$w/vide"
	. "$dep/entretien-action.sh"
	etiquettes_site() { cat "$W/etiquettes"; }
	curl() { echo "curl $*" >>"$W/appels"; return 1; }
	principal
) 2>>"$w/journal"
[ "$(etat .actions.site.etat)" = echec ] || ko "site sans cosign : $(etat .actions.site)"
grep -q 'curl' "$w/appels" && ko "site sans cosign : téléchargement avant le contrôle de cosign"
# La vérification n'écrit rien dans la copie du dépôt (écart d'intégrité la nuit suivante).
(
	. "$dep/entretien-action.sh"
	controle_cosign() { :; }
	verifier_signature() { :; }
	telecharger() { printf '{\n\n\n\n\n  "image": "ghcr.io/x/y@sha256:%064d",\n}\n' 7 >"$3"; }
	controle_description_image() { :; }
	verifier_signature_image() { :; }
	verifier_site 9.9.9
) >"$w/site.out" 2>>"$w/journal" || ko "site : vérification imitée refusée"
grep -qxE 'sha256:0+7' "$w/site.out" || ko "site : empreinte $(cat "$w/site.out")"
[ ! -e "$dep/.provenance" ] || ko "site : la vérification écrit dans deploy/.provenance"
# Version en service inconnue : rien de préparé.
oublier site
rm -f "$dep/.release.version"
demander site
lancer
[ "$(etat .actions.site.etat)" = echec ] || ko "site sans version en service : $(etat .actions.site)"
printf '1.4.2\n' >"$dep/.release.version"

# 7. Volume verrouillé (dossier absent) : rien, sans erreur.
mv "$w/racine/demandes" "$w/racine/demandes.x"
: >"$w/appels"
lancer || ko "volume verrouillé : code non nul"
[ ! -s "$w/appels" ] || ko "volume verrouillé : action lancée"
mv "$w/racine/demandes.x" "$w/racine/demandes"

# 8. L'état écrit a la forme que le serveur accepte (mêmes champs que entretien.go).
jq -e '.v == 1 and (.actions | keys - ["ecrit", "sauvegarde", "systeme", "site"] == [])
	and ([.actions.sauvegarde, .actions.systeme, .actions.site][] | keys - ["etat", "debut", "fin", "refus", "paquets", "redemarrage", "version", "empreinte"] == [])' \
	"$w/entretien/entretien.json" >/dev/null || ko "état : forme $(cat "$w/entretien/entretien.json")"
[ "$(stat -c %a "$w/entretien/entretien.json")" = 644 ] || ko "état : droits"

# 9. Le script installé, les unités et la liste fermée concordent.
grep -qxF 'ACTIONS=(sauvegarde systeme site)' "$here/entretien-action.sh" || ko "liste fermée du script"
grep -qF 'var Actions = [...]string{"sauvegarde", "systeme", "site"}' "$here/../server/internal/adminui/actions.go" || ko "liste fermée du serveur différente"
grep -qxF 'ExecStart=/opt/shhdrop/deploy/entretien-action.sh' "$here/systemd/shhdrop-action.service" || ko "unité : ExecStart"
grep -q 'shhdrop-action.service shhdrop-action.timer' "$here/installer-surveillance.sh" || ko "unités non posées par installer-surveillance.sh"

# 10. vide_sans_commande (A13, vague finale) : passage à vide (dossier des demandes vide ou
#     absent) : le script, lancé comme par systemd, sort en 0 sans lancer aucune commande (PATH
#     vide : la moindre commande échouerait) ; chaque commande lancée remplit le journal d'audit en
#     mémoire (1 440 passages par jour). Une demande présente : passage complet (nom inconnu effacé).
mkdir -p "$w/vide"
for cas in vide absent; do
	rm -rf "$w/racine/demandes"
	[ "$cas" = absent ] || mkdir -p "$w/racine/demandes"
	c=0
	env -i PATH="$w/vide" SHH_ENV_FILE="$dep/.env" /bin/bash "$dep/entretien-action.sh" >"$w/vide-$cas.out" 2>&1 || c=$?
	[ "$c" = 0 ] && [ ! -s "$w/vide-$cas.out" ] || ko "vide_sans_commande ($cas) : code $c, commande lancée ($(head -c 300 "$w/vide-$cas.out"))"
done
# « #!/usr/bin/env bash » : env cherche bash dans chaque dossier du PATH, et chaque essai raté
# est un execve de plus dans le journal d'audit (5 enregistrements par minute au lieu d'un,
# mesuré le 8 décembre) : lancé par systemd chaque minute, le script nomme /bin/bash.
[ "$(head -n 1 "$here/entretien-action.sh")" = '#!/bin/bash' ] || ko "vide_sans_commande : première ligne $(head -n 1 "$here/entretien-action.sh") (env : un execve par dossier du PATH)"
mkdir -p "$w/racine/demandes"
: >"$w/racine/demandes/inconnue"
env SHH_ENV_FILE="$dep/.env" /bin/bash "$dep/entretien-action.sh" >"$w/plein.out" 2>&1 || ko "vide_sans_commande : passage complet en échec ($(cat "$w/plein.out"))"
[ ! -e "$w/racine/demandes/inconnue" ] || ko "vide_sans_commande : demande présente non traitée (passage complet sauté)"

if [ "$echec" = 0 ]; then
	echo "test-entretien-action : ok"
else
	echo "--- journal ---" >&2
	tail -n 30 "$w/journal" >&2
	exit 1
fi
