#!/usr/bin/env bash
# Banc d'essai de deploy/courriel.sh (make lint-deploy) : message MIME multipart/alternative,
# modèle unique en cinq rectangles (gravité et phrase, état du serveur, résumé, « Ce que tu dois
# faire » seulement s'il y a une action, détails), dans les deux parties ; le titre n'est que dans
# l'objet, jamais répété dans le corps ;
# échappement de tout texte inséré dans le HTML, couleur selon le niveau ou les verdicts,
# problèmes en premier, frontière tirée au hasard et absente du contenu, objet sur une ligne et
# encodé (RFC 2047), lignes en CRLF de moins de 998 octets, aucune ressource externe. Sans
# réseau : SHH_COURRIEL_ENVOI garde le message, SHH_COURRIEL_ETAT_SERVEUR donne l'état.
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
# shellcheck source=deploy/courriel.sh
. "$here/courriel.sh"
export SHH_ALERTE_A=alerte@exemple.test SHH_ALERTE_SMTP_HOST=smtp.exemple.test SHH_ALERTE_SMTP_USER=u
export SHH_ALERTE_FROM='Shhgone <a@exemple.test>'
# Le banc pose la phrase lui-même, quand il la veut : jamais celle de l'environnement de l'appelant.
unset SHH_ALERTE_PHRASE
# État des alertes (envoi-echec) : dans le banc, jamais /var/lib.
export SHH_ALERTE_ETAT=$w/alerte
# État du serveur (rectangle 2) : fixe dans le banc.
export SHH_DOMAIN=exemple.test
export SHH_COURRIEL_ETAT_SERVEUR="printf 'ok Site en ligne\nok Volume chiffré ouvert\n'"

# envoi <nom> <niveau> <clé> <texte> [<objet>] : message brut dans $w/<nom>.brut, lisible dans
# $w/<nom>.eml, partie HTML dans $w/<nom>.html, partie texte dans $w/<nom>.txt.
envoi() {
	local nom=$1
	shift
	SHH_COURRIEL_ENVOI="cat >'$w/$nom.brut'" courriel_envoyer "$@" || ko "$nom : code $?"
	courriel_lisible <"$w/$nom.brut" >"$w/$nom.eml"
	sed -n '/^Content-Type: text\/html; charset=utf-8$/,/^--=_shhgone_/p' "$w/$nom.eml" | sed '1,3d;$d' >"$w/$nom.html"
	sed -n '/^Content-Type: text\/plain; charset=utf-8$/,/^--=_shhgone_/p' "$w/$nom.eml" | sed '1,3d;$d' >"$w/$nom.txt"
}
# gravite <nom> <niveau> <couleur> [type] : bandeau du haut, niveau (Urgent, Important, Info) sur
# sa couleur, qui est aussi celle du cadre ; le type à droite, seulement s'il est donné.
gravite() {
	grep -F 'class="gravite"' "$w/$1.html" | grep -qF "\">$2" || ko "$1 : niveau « $2 » absent ($(grep -F 'class="gravite"' "$w/$1.html"))"
	grep -qF "class=\"gravite\" style=\"background:$3;" "$w/$1.html" || ko "$1 : couleur $3 absente"
	grep -qF "class=\"carte\" style=\"background:#ffffff;border:2px solid $3;" "$w/$1.html" || ko "$1 : cadre $3 absent"
	if [ -n "${4:-}" ]; then
		grep -F 'class="gravite"' "$w/$1.html" | grep -qF ">$4</span>" || ko "$1 : type « $4 » absent"
	else
		grep -F 'class="gravite"' "$w/$1.html" | grep -qF 'class="type"' && ko "$1 : type en trop"
	fi
	return 0
}
# corps <nom> : partie texte sans les lignes du modèle (gravité, état, titres des blocs), pour
# comparer au texte donné.
corps() {
	sed -e '1,/^État du serveur : /d' -e '/^Résumé$/d; /^Détails$/d; /^Ce que tu dois faire$/d; /^Serveur : /d; /^$/d' "$w/$1.txt"
}

# 1. Texte piégé : échappé dans le HTML, intact dans la partie texte ; objet piégé : une ligne.
piege=$'le disque <script>alert(\'x\')</script> & "guillemets" <img src=x onerror=y>\nCompte : <b>moi</b>'
envoi piege URGENT disque "$piege" $'Shhgone URGENT : <script>\r\nBcc: espion@exemple.test'
grep -qF -- '&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; &amp; &quot;guillemets&quot; &lt;img src=x onerror=y&gt;' "$w/piege.html" ||
	ko "piege : texte non échappé dans le HTML ($(grep -o 'disque[^<]*' "$w/piege.html" | sed -n 1p))"
grep -qF '&lt;b&gt;moi&lt;/b&gt;' "$w/piege.html" || ko "piege : nom : valeur non échappé"
grep -qiE '<script|<img|<b>|onerror=y>' "$w/piege.html" && ko "piege : balise insérée telle quelle"
[ "$(corps piege)" = "${piege//$'\n\n'/$'\n'}" ] || ko "piege : partie texte modifiée ($(cat "$w/piege.txt"))"
grep -q '^Bcc:' "$w/piege.eml" && ko "piege : en-tête injecté par l'objet"
grep -qF '&lt;script&gt;' <(grep '<title>' "$w/piege.html") || ko "piege : objet non échappé dans <title>"
gravite piege Urgent "#c4161c"

# 2. Structure MIME, frontière, CRLF, longueur des lignes, aucune ressource externe.
f=$(sed -n 's/^Content-Type: multipart\/alternative; boundary="\(=_shhgone_[0-9a-f]\{48\}\)"$/\1/p' "$w/piege.eml")
[ -n "$f" ] || ko "mime : frontière absente ou mal formée"
[ "$(grep -c -- "^--$f\$" "$w/piege.eml")" = 2 ] || ko "mime : deux parties attendues"
[ "$(grep -c -- "^--$f--\$" "$w/piege.eml")" = 1 ] || ko "mime : fin absente"
[ "$(grep -c -- "$f" "$w/piege.eml")" = 4 ] || ko "mime : frontière ailleurs que dans les délimiteurs"
grep -q '^MIME-Version: 1.0$' "$w/piege.eml" || ko "mime : MIME-Version"
grep -q '^Date: ' "$w/piege.eml" || ko "mime : Date"
[ "$(grep -c '^Content-Transfer-Encoding: 8bit$' "$w/piege.eml")" = 2 ] || ko "mime : encodage des parties"
grep -q $'[^\r]$' "$w/piege.brut" && ko "mime : ligne sans CRLF"
awk 'length($0) > 998 {e = 1} END {exit !e}' "$w/piege.brut" && ko "mime : ligne de plus de 998 octets"
envoi piege2 URGENT disque "$piege"
f2=$(sed -n 's/^Content-Type: multipart\/alternative; boundary="\(.*\)"$/\1/p' "$w/piege2.eml")
[ "$f" != "$f2" ] || ko "mime : frontière identique d'un message à l'autre"
# (plus bas, sur un message sans texte piégé : rouge)
grep -q 'prefers-color-scheme: dark' "$w/piege.html" || ko "mime : mode sombre absent"
grep -q 'max-width:600px' "$w/piege.html" || ko "mime : largeur maximale absente"
# Ligne très longue (chemin sans espace) : coupée sous 998 octets.
long=$(printf 'a%.0s' $(seq 1 3000))
envoi long URGENT integrite "chemin : /$long"
awk 'length($0) > 998 {e = 1} END {exit !e}' "$w/long.brut" && ko "long : ligne de plus de 998 octets"

# 3. Objet non ASCII : encodé (RFC 2047), en ASCII sur le fil, relu à l'identique.
objet="Shhgone À prévoir : échéance du nom de domaine dans 30 jours, à renouveler — « vite »"
envoi objet "À prévoir" domaine-bientot "domaine à 30 jours" "$objet"
grep -q $'^Subject: =?UTF-8?B?' "$w/objet.brut" || ko "objet : non encodé"
sed -n '/^Subject:/,/^[^ ]/p' "$w/objet.brut" | sed '$d' | grep -c $'[^\t\r -~]' >/dev/null && ko "objet : octet non ASCII sur le fil"
awk '/^Subject:/ || /^ =\?UTF-8/ {if (length($0) > 78) e = 1} END {exit !e}' "$w/objet.brut" && ko "objet : mot encodé trop long"
grep -qxF "Subject: $objet" "$w/objet.eml" || ko "objet : relu « $(grep '^Subject' "$w/objet.eml") »"
grep -q '^Subject: Shhgone URGENT : &lt;script&gt;' "$w/piege.eml" && ko "objet : échappé à tort dans l'en-tête"
grep -q '^Subject: Shhgone URGENT : <script>  Bcc: espion@exemple.test$' "$w/piege.eml" || ko "objet ASCII : $(grep '^Subject' "$w/piege.eml")"
gravite objet Important "#d9480f" "À prévoir"
# Le titre n'est que dans l'objet : jamais répété dans le corps (demande du 11 décembre).
grep -qF '>Échéance du nom de domaine' "$w/objet.html" && ko "objet : titre répété dans le corps HTML"
grep -qF 'Échéance du nom de domaine' "$w/objet.txt" && ko "objet : titre répété dans la partie texte"
[ "$(sed -n 1p "$w/objet.txt")" = "À prévoir" ] || ko "objet : première ligne de la partie texte « $(sed -n 1p "$w/objet.txt") »"

# doublons <fichier HTML> <nom> : chaque information une seule fois (D42-72) ; échoue si une
# même ligne de texte (balises retirées) apparaît deux fois.
repetees() {
	sed -e 's/<[^>]*>//g; s/^[[:space:]]*//; s/[[:space:]]*$//' "$1" | grep -v '^$' |
		grep -vxE '[[:punct:][:space:]✓✗!i·]{0,6}|&[a-z#0-9]+;|[0-9]+|Tout est OK|[0-9]+ à (traiter|voir), voir en haut|[0-9]+ à (traiter|voir)( · [0-9]+ à voir)?( · [0-9]+ OK)?|[0-9]+ OK' | sort | uniq -d
}
doublons() {
	local d
	d=$(repetees "$1")
	[ -z "$d" ] || ko "$2 : lignes répétées dans l'e-mail : $d"
}

# 4. État global d'un bilan : verdicts du texte ; problèmes en premier.
bilan="Bilan du lundi. ✅ bon, ⚠️ à voir, ❌ à traiter.

1. Santé
✅ Mémoire : 60 % disponible
⚠️ DKIM : introuvable
❌ Sauvegarde : aucune réussie
   Dernier redémarrage : hier

2. Connexions
   1 connexion(s) :
     - 2026-11-28, compte debian

3. Autres alertes en cours (encore vraies à ce passage)
⚠️ disque système à 78 %"
envoi rouge Bilan bilan "$bilan" "Shhgone Bilan du lundi : 1 à traiter, 2 à voir"
gravite rouge Urgent "#c4161c" "Bilan du lundi"
grep -qxF '❌ Sauvegarde : aucune réussie' "$w/rouge.txt" || ko "rouge : point absent de la partie texte"
grep -qxF '⚠️ disque système à 78 %' "$w/rouge.txt" || ko "rouge : point de section absent de la partie texte"
n=$(grep -o 'aria-label="\(Problème\|À voir\|Bon\)"' "$w/rouge.html" | sed 's/.*="\(.*\)"/\1/' | tr '\n' ' ')
# État du serveur (Bon Bon), puis chaque famille, problèmes en premier : ❌, ⚠️ ; ses points bons
# comptés, jamais détaillés (14 décembre) ; aucun bloc qui répète les points (D42-72).
[ "$n" = "Bon Bon Problème À voir À voir " ] || ko "rouge : ordre des pastilles « $n »"
grep -qF 'Mémoire : 60 % disponible' "$w/rouge.html" && ko "rouge : point bon détaillé dans le HTML"
grep -qF '>1 à traiter · 1 à voir · 1 OK</td>' "$w/rouge.html" || ko "rouge : état de la famille Santé"
grep -qF '>En premier<' "$w/rouge.html" && ko "rouge : bloc qui répète les points"
grep -qF '>1 à traiter, 2 à voir</div>' "$w/rouge.html" && ko "rouge : titre de l'objet répété dans le corps"
doublons "$w/rouge.html" "rouge"
grep -qF '✓ bon · ! à voir' "$w/rouge.html" && ko "rouge : légende encore là (retirée le 8 décembre)"
grep -qiE '<script|<img|<link|<iframe|<form|src=|href=|url\(|@import|https?:' "$w/rouge.html" && ko "rouge : ressource externe ou script"
grep -qF '>&middot;' "$w/rouge.html" && ko "rouge : entité inattendue"
grep -qF '>2026-11-28, compte debian<' "$w/rouge.html" || ko "rouge : détail de liste absent"
envoi jaune Bilan bilan "${bilan//❌/⚠️}"$'\n' ""
gravite jaune Important "#d9480f" "Bilan du lundi"
envoi jaune2 Bilan bilan "Bilan.

1. Santé
✅ Mémoire : 60 %
⚠️ DKIM : introuvable"
gravite jaune2 Important "#d9480f" "Bilan du lundi"
# Le contrôle des doublons voit bien une ligne répétée.
envoi double Bilan bilan "Bilan.

1. Santé
⚠️ DKIM : introuvable

2. Courrier
⚠️ DKIM : introuvable"
[ -n "$(repetees "$w/double.html")" ] || ko "doublons : ligne répétée non vue"
envoi vert Bilan bilan "Bilan.

1. Santé
✅ Mémoire : 60 %
✅ Disque : 20 %

Rien à signaler : Tout est OK." "Shhgone Bilan du lundi : Tout est OK"
gravite vert Info "#1c64d6" "Bilan du lundi"
grep -qF '>Tout est OK</div>' "$w/vert.html" && ko "vert : titre de l'objet répété dans le corps"
[ "$(grep -c '>2 OK</td>' "$w/vert.html")" = 1 ] || ko "vert : « 2 OK » à droite du nom de la famille attendu"
grep -qF 'Mémoire' "$w/vert.html" && ko "vert : point bon détaillé dans le HTML"
grep -qF 'Rien à signaler : tous les points vérifiés sont bons.' "$w/vert.html" || ko "vert : résumé absent"
grep -qF 'tout bon' "$w/vert.html" && ko "vert : ancien « ✓ tout bon »"
grep -qF 'Ce que tu dois faire' "$w/vert.html" "$w/vert.txt" && ko "vert : rectangle « Ce que tu dois faire » sans action"
grep -q 'aria-label="Problème"\|aria-label="À voir"' "$w/vert.html" && ko "vert : pastille d'avertissement"

# 5. Autres niveaux.
envoi rappel Rappel restauration "essayer une restauration"
gravite rappel Important "#d9480f" Rappel
envoi info Info integrite-base $'Nouvelle base.\nBase d\'intégrité : 1234'
gravite info Info "#1c64d6"
envoi ssh Connexion ssh $'Heure : 2026-12-11 10:24:42 UTC\nCompte : debian' "Shhgone Connexion SSH : debian"
gravite ssh Info "#1c64d6" "Connexion SSH"
grep -qF '>Compte</td>' "$w/ssh.html" || ko "ssh : tableau nom : valeur"
grep -qF '>Heure</td>' "$w/ssh.html" || ko "ssh : heure hors des détails"
# Connexion SSH : ni état du serveur (sans rapport), ni résumé, ni titre (demande du 11 décembre).
grep -qF 'class="gris etat"' "$w/ssh.html" && ko "ssh : rectangle de l'état du serveur"
grep -qF 'class="blanc"' "$w/ssh.html" && ko "ssh : rectangle du résumé"
grep -qE '^(État du serveur|Résumé)' "$w/ssh.txt" && ko "ssh : état ou résumé dans la partie texte"
[ "$(grep -c '2026-12-11 10:24:42' "$w/ssh.html")" = 1 ] || ko "ssh : heure absente ou répétée"
envoi retabli Rétabli serveur "Le site est de nouveau en ligne." "Shhgone : site de nouveau en ligne"
gravite retabli Info "#1c64d6" Rétabli
grep -qF '>Site de nouveau en ligne</div>' "$w/retabli.html" && ko "retabli : titre de l'objet répété dans le corps"
envoi signal Signalement salon-signale "Raison : Un salon attend ta décision." "Shhgone Signalement : salon signalé"
# Lien : seulement la modération par le tunnel SSH (127.0.0.1), texte égal à la cible ; toute
# autre adresse, ou une cible piégée, reste du texte.
envoi lien Signalement salon-signale $'Raison : Un salon.\nExplication.\n\nModération : http://127.0.0.1:9191/#moderation\nAutre : http://exemple.test:9191/#moderation\nPiège : http://127.0.0.1:9191/#a"onclick=x\nLocal : http://127.0.0.1:9191/x#moderation'
grep -qF '<a href="http://127.0.0.1:9191/#moderation" style="color:#d9480f;font-weight:600;">http://127.0.0.1:9191/#moderation</a>' "$w/lien.html" || ko "lien : modération sans lien"
[ "$(grep -o '<a ' "$w/lien.html" | wc -l)" = 1 ] || ko "lien : autre adresse en lien"
grep -qF 'onclick=x"' "$w/lien.html" && ko "lien : cible piégée"
gravite signal Important "#d9480f" Signalement
envoi action_ko Action Sauvegarde $'Sauvegarde, demandée :\n❌ Sauvegarde ratée' "Shhgone Action : Sauvegarde, ÉCHEC"
gravite action_ko Important "#d9480f" Action
grep -qF '>Sauvegarde, ÉCHEC</div>' "$w/action_ko.html" && ko "action_ko : titre de l'objet répété dans le corps"
envoi action_ok Action Sauvegarde $'Sauvegarde, demandée :\n✅ Sauvegarde envoyée' "Shhgone Action : Sauvegarde, réussie"
gravite action_ok Info "#1c64d6" Action
# État du serveur : rectangle 2, dans les deux parties, dans l'ordre donné ; échappé.
SHH_COURRIEL_ETAT_SERVEUR="printf 'ko Site hors ligne\nav <b>Disque</b> 80 %%\n'" envoi etat_srv URGENT volume "Raison : essai."
grep -qxF 'État du serveur : ✗ Site hors ligne · ! <b>Disque</b> 80 %' "$w/etat_srv.txt" || ko "etat_srv : partie texte ($(grep '^État' "$w/etat_srv.txt"))"
grep -qF '&lt;b&gt;Disque&lt;/b&gt; 80 %' "$w/etat_srv.html" || ko "etat_srv : non échappé"
grep -qF 'class="gris etat"' "$w/etat_srv.html" || ko "etat_srv : rectangle absent"

# 5 bis. Modèle d'e-mail de problème : encadré « raison », encadré « À faire », phrase de
# reconnaissance (SHH_ALERTE_PHRASE).
modele=$'Raison : le disque est presque plein.\nIl reste peu de place sur le disque système.\n\nÀ faire :\n  $ sudo /x/deploy/urgence.sh disque\n  $ sudo /x/deploy/integrite.sh verifier'
envoi raison_afaire URGENT disque "$modele" "Shhgone URGENT : disque presque plein"
o=$(grep -o 'class="\(gravite\|gris etat\|blanc\|faire\|gris details\)"' "$w/raison_afaire.html" | tr '\n' ' ')
[ "$o" = 'class="gravite" class="blanc" class="gris etat" class="faire" class="gris details" ' ] || ko "raison_afaire : ordre des blocs « $o »"
o=$(grep -xE 'URGENT|État du serveur : .*|Résumé|Ce que tu dois faire|Détails' "$w/raison_afaire.txt" | sed 's/ : .*//' | tr '\n' '|')
[ "$o" = 'URGENT|État du serveur|Résumé|Ce que tu dois faire|Détails|' ] || ko "raison_afaire : ordre des blocs du texte « $o »"
grep -qxF 'le disque est presque plein.' "$w/raison_afaire.txt" || ko "raison_afaire : raison absente du résumé"
grep -qxF '  $ sudo /x/deploy/urgence.sh disque' "$w/raison_afaire.txt" || ko "raison_afaire : commande absente du texte"
grep -qF '<code' "$w/raison_afaire.html" || ko "raison_afaire : aucune balise code"
grep -qF '>sudo /x/deploy/urgence.sh disque</code>' "$w/raison_afaire.html" || ko "raison_afaire : commande absente"
grep -qF '>sudo /x/deploy/integrite.sh verifier</code>' "$w/raison_afaire.html" || ko "raison_afaire : seconde commande absente"
grep -qE '>\$ ' "$w/raison_afaire.html" && ko "raison_afaire : « \$ » devant une commande"
grep -qF 'Il reste peu de place sur le disque système.' "$w/raison_afaire.html" || ko "raison_afaire : explication absente"
grep -qF 'Une vraie alerte' "$w/raison_afaire.html" "$w/raison_afaire.txt" && ko "raison_afaire : ligne anti-faux retirée le 8 décembre"
gravite raison_afaire Urgent "#c4161c"
doublons "$w/raison_afaire.html" raison_afaire
# Sans « À faire » : pas d'encadré, pas de ligne anti-faux.
envoi sans_afaire URGENT disque $'Raison : essai.\nSuite.'
grep -qF 'class="faire"' "$w/sans_afaire.html" && ko "sans_afaire : rectangle « Ce que tu dois faire » sans action"
grep -qxF 'Ce que tu dois faire' "$w/sans_afaire.txt" && ko "sans_afaire : bloc « Ce que tu dois faire » sans action (texte)"
grep -qF '>Essai.</div>' "$w/sans_afaire.html" || ko "sans_afaire : raison absente du titre (majuscule)"
# La raison n'est reconnue qu'en première ligne.
envoi raison_milieu URGENT disque $'Début.\nRaison : ailleurs.'
grep -qF '>Raison : ailleurs.</div>' "$w/raison_milieu.html" || ko "raison_milieu : raison hors première ligne reconnue"

# phrase : en tête du texte et du HTML si elle est posée, absente sinon.
envoi phrase URGENT disque "$modele" "Shhgone URGENT : disque presque plein" # sans phrase
grep -q 'Phrase :' "$w/phrase.txt" "$w/phrase.html" && ko "phrase : « Phrase : » sans la variable"
SHH_ALERTE_PHRASE=essai-phrase envoi phrase URGENT disque "$modele" "Shhgone URGENT : disque presque plein"
# En haut, à droite de « Shhgone », avant la carte (demandes du propriétaire, 11 et 14 décembre) ;
# partie texte : juste sous la gravité.
[ "$(sed -n 2p "$w/phrase.txt")" = "Phrase : essai-phrase" ] || ko "phrase : texte, deuxième ligne « $(sed -n 2p "$w/phrase.txt") »"
grep -F 'class="marque"' "$w/phrase.html" | grep -qF 'class="phrase"' || ko "phrase : pas en tête, à côté de la marque"
grep -F 'class="phrase"' "$w/phrase.html" | grep -qF '>essai-phrase</td>' || ko "phrase : absente du HTML"
[ "$(grep -n 'class="phrase"' "$w/phrase.html" | cut -d: -f1)" -lt "$(grep -n 'class="gravite"' "$w/phrase.html" | cut -d: -f1)" ] || ko "phrase : pas avant la gravité"
[ "$(grep -c 'essai-phrase' "$w/phrase.html")" = 1 ] || ko "phrase : répétée dans le HTML"
grep -qxF 'le disque est presque plein.' "$w/phrase.txt" || ko "phrase : raison perdue avec la phrase"
# Phrase piégée : échappée, sur une ligne.
SHH_ALERTE_PHRASE=$'<b>x</b>\r\nBcc: y' envoi phrase_piege URGENT disque "$modele"
grep -qF '<b>x</b>' "$w/phrase_piege.html" && ko "phrase_piege : non échappée"
grep -qF '>&lt;b&gt;x&lt;/b&gt;  Bcc: y</td>' "$w/phrase_piege.html" || ko "phrase_piege : échappement absent"
# Bilan : la phrase ne casse pas la mise en forme.
SHH_ALERTE_PHRASE=essai-phrase envoi phrase_bilan Bilan bilan "$bilan" "Shhgone Bilan du lundi : 1 à traiter, 2 à voir"
gravite phrase_bilan Urgent "#c4161c" "Bilan du lundi"
grep -qF '>essai-phrase</td>' "$w/phrase_bilan.html" || ko "phrase_bilan : phrase absente"
n=$(grep -o 'aria-label="\(Problème\|À voir\|Bon\)"' "$w/phrase_bilan.html" | sed 's/.*="\(.*\)"/\1/' | tr '\n' ' ')
[ "$n" = "Bon Bon Problème À voir À voir " ] || ko "phrase_bilan : ordre des pastilles « $n »"

# « À faire : » avec une consigne sans commande : le rectangle 4 la donne, sans bloc de commande.
envoi afaire_vide URGENT disque $'Raison : essai.\nExplication.\n\nÀ faire :\nRegarde le tableau de bord.'
[ "$(grep -c 'class="faire"' "$w/afaire_vide.html")" = 1 ] || ko "afaire_vide : rectangle « Ce que tu dois faire » absent"
grep -qF '>Regarde le tableau de bord.</div>' "$w/afaire_vide.html" || ko "afaire_vide : consigne absente (une seule : sans numéro)"
grep -qF '<ol' "$w/afaire_vide.html" && ko "afaire_vide : liste numérotée pour une seule consigne"
grep -qF '<code' "$w/afaire_vide.html" && ko "afaire_vide : bloc de commande sans commande"
grep -qxF -- '- Regarde le tableau de bord.' "$w/afaire_vide.txt" || ko "afaire_vide : consigne absente du texte"
envoi afaire_fin URGENT disque $'Raison : essai.\n\nÀ faire :'
grep -qF 'class="faire"' "$w/afaire_fin.html" && ko "afaire_fin : rectangle « Ce que tu dois faire » vide"

# phrase : reconnue par sa valeur (SHH_ALERTE_PHRASE), jamais par un texte qui commence par « Phrase : ».
envoi phrase_usurpee URGENT disque $'Phrase : usurpée\n\nRaison : essai.' "Shhgone URGENT : essai"
grep -qF 'class="phrase' "$w/phrase_usurpee.html" && ko "phrase_usurpee : un texte « Phrase : » pris pour la phrase de reconnaissance"
[ "$(sed -n 2p "$w/phrase_usurpee.txt")" != "Phrase : usurpée" ] || ko "phrase_usurpee : texte usurpé à la place de la phrase"
grep -qF 'Phrase : usurpée' "$w/phrase_usurpee.html" || ko "phrase_usurpee : texte perdu"
SHH_ALERTE_PHRASE=vraie envoi phrase_double URGENT disque $'Phrase : usurpée\n\nRaison : essai.' "Shhgone URGENT : essai"
[ "$(grep -c 'class="phrase' "$w/phrase_double.html")" = 1 ] || ko "phrase_double : une seule phrase de reconnaissance attendue"
grep -qF '>vraie</td>' "$w/phrase_double.html" || ko "phrase_double : vraie phrase absente"
grep -qF 'Phrase : usurpée' "$w/phrase_double.html" || ko "phrase_double : texte usurpé perdu"

# Bilan : bloc « À traiter en premier » (points rouges puis orange, chacun avec sa commande),
# sections touchées : « N à traiter, voir en haut ».
premier="Bilan du lundi. ✅ bon, ⚠️ à voir, ❌ à traiter.

À traiter en premier
❌ Sauvegarde : aucune réussie
     \$ sudo /x/deploy/urgence.sh sauvegarde
     \$ echo <script>\$(id)</script>
⚠️ DKIM : introuvable
     \$ sudo /x/deploy/urgence.sh domaine

1. Santé
✅ Mémoire : 60 % disponible
   2 à traiter, voir en haut

2. Connexions
   Rien."
envoi premier Bilan bilan "$premier" "Shhgone Bilan du lundi : 1 à traiter, 1 à voir"
gravite premier Urgent "#c4161c" "Bilan du lundi"
n=$(grep -o 'aria-label="\(Problème\|À voir\|Bon\)"' "$w/premier.html" | sed 's/.*="\(.*\)"/\1/' | tr '\n' ' ')
# Résumé (points à traiter : ❌ puis ⚠️), état (Bon Bon) ; le point bon de la famille, compté.
[ "$n" = "Problème À voir Bon Bon " ] || ko "premier : ordre des pastilles « $n »"
o=$(grep -xE '❌ .*|⚠️ .*|  \$ .*|Résumé|Ce que tu dois faire|Détails' "$w/premier.txt" | tr '\n' '|')
# shellcheck disable=SC2016 # « $ » et « $(id) » littéraux voulus
[ "$o" = 'Résumé|❌ Sauvegarde : aucune réussie|⚠️ DKIM : introuvable|Ce que tu dois faire|  $ sudo /x/deploy/urgence.sh sauvegarde|  $ echo <script>$(id)</script>|  $ sudo /x/deploy/urgence.sh domaine|Détails|' ] ||
	ko "premier : partie texte « $o »"
grep -qE '>2 à traiter( · [0-9]+ OK)?</td>' "$w/premier.html" || ko "premier : « voir en haut » absent de la section"
[ "$(grep -c '>2 à traiter' "$w/premier.html")" = 1 ] || ko "premier : « voir en haut » en double"
grep -qF '>sudo /x/deploy/urgence.sh sauvegarde</code>' "$w/premier.html" || ko "premier : commande du point rouge absente"
grep -qF '>sudo /x/deploy/urgence.sh domaine</code>' "$w/premier.html" || ko "premier : commande du point orange absente"
grep -qE '>\$ ' "$w/premier.html" && ko "premier : « \$ » devant une commande"
grep -qiE '<script' "$w/premier.html" && ko "premier : balise insérée par une commande"
[ "$(grep -c '<code' "$w/premier.html")" = 3 ] || ko "premier : trois commandes attendues dans « Ce que tu dois faire »"
doublons "$w/premier.html" premier
# Résumé « voir en haut » : orange pour « à voir », rouge pour « à traiter ».
envoi premier_av Bilan bilan $'Bilan.\n\nÀ traiter en premier\n⚠️ DKIM : introuvable\n\n1. Santé\n✅ Mémoire : 60 %\n   1 à voir, voir en haut'
grep -qE 'color:#9a6a00;white-space:nowrap;padding-left:8px;">1 à voir · 1 OK<' "$w/premier_av.html" || ko "premier_av : résumé orange attendu"
# Sans commande dans le bloc : pas de rectangle « Ce que tu dois faire ».
envoi premier_sans Bilan bilan $'Bilan.\n\nÀ traiter en premier\n⚠️ DKIM : introuvable\n\n1. Santé\n   1 à traiter, voir en haut'
grep -qF 'class="faire"' "$w/premier_sans.html" && ko "premier_sans : rectangle « Ce que tu dois faire » sans commande"
# Commandes en double (plusieurs points du même cas) : une seule fois.
envoi premier_double Bilan bilan $'Bilan.\n\nÀ traiter en premier\n⚠️ DKIM : introuvable\n     $ sudo /x/deploy/urgence.sh domaine\n⚠️ CAA : absent\n     $ sudo /x/deploy/urgence.sh domaine'
[ "$(grep -c '<code' "$w/premier_double.html")" = 1 ] || ko "premier_double : commande en double"
grep -qF '>1 à traiter</td>' "$w/premier_sans.html" || ko "premier_sans : « voir en haut » absent"

# injection : une commande ou une raison piégée est échappée, jamais exécutée.
envoi injection URGENT disque $'Raison : <script>$(id)</script>\n\nÀ faire :\n  $ echo <script>$(id)</script>'
grep -qF '&lt;script&gt;' "$w/injection.html" || ko "injection : échappement absent"
grep -qiE '<script' "$w/injection.html" && ko "injection : balise script insérée"
# shellcheck disable=SC2016 # « $(id) » littéral voulu
grep -qF '$(id)' "$w/injection.html" || ko "injection : texte altéré"

# 6. Codes : sans destinataire 2, réglages incomplets 3, envoi raté 1.
rc=0
(unset SHH_ALERTE_A; courriel_envoyer URGENT x y) || rc=$?
[ "$rc" = 2 ] || ko "code sans destinataire : $rc"
rc=0
(unset SHH_ALERTE_FROM; courriel_envoyer URGENT x y) || rc=$?
[ "$rc" = 3 ] || ko "code réglages incomplets : $rc"
rc=0
SHH_COURRIEL_ENVOI='cat >/dev/null; false' courriel_envoyer URGENT x y 2>/dev/null || rc=$?
[ "$rc" = 1 ] || ko "code envoi raté : $rc"

# 7. Envoi raté noté (A15) : envoi-echec seulement si le dossier d'état existe ; premier échec
# gardé ; effacé au premier envoi réussi ; courriel_etat le dit avec la commande d'essai.
SHH_COURRIEL_ENVOI='cat >/dev/null; false' courriel_envoyer URGENT x y 2>/dev/null || true
[ ! -e "$w/alerte" ] || ko "envoi_echec : dossier d'état créé"
mkdir "$w/alerte"
SHH_COURRIEL_ENVOI='cat >/dev/null; false' courriel_envoyer URGENT disque y 2>/dev/null || true
read -r p1 d1 c1 <"$w/alerte/envoi-echec" 2>/dev/null || ko "envoi_echec : non noté"
[ "${c1:-}" = disque ] || ko "envoi_echec : sujet « ${c1:-} »"
printf '1000 1000 disque\n' >"$w/alerte/envoi-echec"
SHH_COURRIEL_ENVOI='cat >/dev/null; false' courriel_envoyer URGENT piege y 2>/dev/null || true
read -r p1 d1 c1 <"$w/alerte/envoi-echec"
[ "$p1" = 1000 ] && [ "$d1" != 1000 ] && [ "$c1" = piege ] || ko "envoi_echec : premier échec perdu ($p1 $d1 $c1)"
rc=0
courriel_etat "$w/alerte" /depot >"$w/etat.txt" || rc=$?
[ "$rc" = 1 ] || ko "courriel_etat : code $rc en échec"
grep -qF "❌ E-mails d'alerte : envoi en échec depuis 1970-01-01 00:16 UTC" "$w/etat.txt" || ko "courriel_etat : $(cat "$w/etat.txt")"
grep -qxF '     $ sudo /depot/deploy/alerte.sh --essai' "$w/etat.txt" || ko "courriel_etat : commande d'essai absente"
SHH_COURRIEL_ENVOI='cat >/dev/null' courriel_envoyer URGENT x y || ko "envoi_echec : envoi simulé raté"
[ ! -e "$w/alerte/envoi-echec" ] || ko "envoi_echec : gardé après un envoi réussi"
rc=0
[ -z "$(courriel_etat "$w/alerte" /depot)" ] || ko "courriel_etat : texte sans échec"
# Disque plein : le code d'envoi reste celui de l'envoi.
rm -rf "$w/alerte" && mkdir "$w/alerte" && ln -s /dev/full "$w/alerte/envoi-echec.neuf"
rc=0
SHH_COURRIEL_ENVOI='cat >/dev/null; false' courriel_envoyer URGENT x y 2>/dev/null || rc=$?
[ "$rc" = 1 ] || ko "envoi_echec : disque plein, code $rc"
rm -rf "$w/alerte"
# deploy/etat.sh (banc : test-outils.sh, lot de l'installation) dit l'état des envois par
# courriel_etat, et l'absence de destinataire ; tutoiement.
grep -q 'courriel_etat ' "$here/etat.sh" || ko "etat.sh : envoi en échec non affiché (courriel_etat)"
grep -q 'SHH_ALERTE_A absente' "$here/etat.sh" || ko "etat.sh : destinataire absent non dit"
grep -qE 'votre|vous' "$here/etat.sh" && ko "etat.sh : vouvoiement"

# Aucun e-mail produit ici ne répète une ligne (sauf celui fait exprès).
for f in "$w"/*.html; do
	case ${f##*/} in double.html | long.html) continue ;; esac # répétitions voulues (doublons, lignes longues)
	doublons "$f" "${f##*/}"
done

[ "$echec" = 0 ] && printf 'test-courriel : ok\n'
exit "$echec"
