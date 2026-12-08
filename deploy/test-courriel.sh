#!/usr/bin/env bash
# Banc d'essai de deploy/courriel.sh (make lint-deploy) : message MIME multipart/alternative
# (partie texte inchangée, partie HTML), échappement de tout texte inséré dans le HTML, état
# global selon le niveau ou les verdicts, problèmes en premier, frontière tirée au hasard et
# absente du contenu, objet sur une ligne et encodé (RFC 2047), lignes en CRLF de moins de 998
# octets, aucune ressource externe. Sans réseau : SHH_COURRIEL_ENVOI garde le message.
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
titre() { # <nom> <titre attendu>
	grep -qF ">$2</div>" "$w/$1.html" || ko "$1 : état global « $2 » absent ($(grep -o 'font-size:22px[^>]*>[^<]*' "$w/$1.html"))"
}

# 1. Texte piégé : échappé dans le HTML, intact dans la partie texte ; objet piégé : une ligne.
piege=$'le disque <script>alert(\'x\')</script> & "guillemets" <img src=x onerror=y>\nCompte : <b>moi</b>'
envoi piege URGENT disque "$piege" $'Shhgone URGENT : <script>\r\nBcc: espion@exemple.test'
grep -qF -- '&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; &amp; &quot;guillemets&quot; &lt;img src=x onerror=y&gt;' "$w/piege.html" ||
	ko "piege : texte non échappé dans le HTML ($(grep -o 'disque[^<]*' "$w/piege.html" | sed -n 1p))"
grep -qF '&lt;b&gt;moi&lt;/b&gt;' "$w/piege.html" || ko "piege : nom : valeur non échappé"
grep -qiE '<script|<img|<b>|onerror=y>' "$w/piege.html" && ko "piege : balise insérée telle quelle"
[ "$(cat "$w/piege.txt")" = "$piege" ] || ko "piege : partie texte modifiée ($(cat "$w/piege.txt"))"
grep -q '^Bcc:' "$w/piege.eml" && ko "piege : en-tête injecté par l'objet"
grep -qF '&lt;script&gt;' <(grep '<title>' "$w/piege.html") || ko "piege : objet non échappé dans <title>"
titre piege "Problème urgent"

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
titre objet "À prévoir"
grep -qF '>Échéance du nom de domaine' "$w/objet.html" && ko "objet : sous-titre en double"

# doublons <fichier HTML> <nom> : chaque information une seule fois (D42-72) ; échoue si une
# même ligne de texte (balises retirées) apparaît deux fois.
repetees() {
	sed -e 's/<[^>]*>//g; s/^[[:space:]]*//; s/[[:space:]]*$//' "$1" | grep -v '^$' |
		grep -vxE '[[:punct:][:space:]✓✕!i·]{0,6}|&[a-z#0-9]+;|[0-9]+|Tout est OK|[0-9]+ à (traiter|voir), voir en haut|[0-9]+ à (traiter|voir)( · [0-9]+ à voir)?' | sort | uniq -d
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
titre rouge "À traiter"
[ "$(cat "$w/rouge.txt")" = "$bilan" ] || ko "rouge : partie texte modifiée"
n=$(grep -n 'aria-label="Problème"\|aria-label="À voir"\|aria-label="Bon"' "$w/rouge.html" | sed -n 's/.*aria-label="\([^"]*\)".*/\1/p' | tr '\n' ' ')
# En-tête, puis chaque section, problèmes en premier : ❌, ⚠️, ✅ ; aucun bloc qui répète
# les points (D42-72) ; l'en-tête ne donne que l'état et les nombres.
[ "$n" = "Problème Problème À voir Bon À voir " ] || ko "rouge : ordre des pastilles « $n »"
grep -qF '>En premier<' "$w/rouge.html" && ko "rouge : bloc qui répète les points"
grep -qF '>Bilan du lundi : 1 à traiter, 2 à voir<' "$w/rouge.html" || ko "rouge : nombres absents de l'en-tête"
doublons "$w/rouge.html" "rouge"
grep -qF '✓ bon · ! à voir' "$w/rouge.html" && ko "rouge : légende encore là (retirée le 8 décembre)"
grep -qiE '<script|<img|<link|<iframe|<form|src=|href=|url\(|@import|https?:' "$w/rouge.html" && ko "rouge : ressource externe ou script"
grep -qF '>&middot;' "$w/rouge.html" && ko "rouge : entité inattendue"
grep -qF '>2026-11-28, compte debian<' "$w/rouge.html" || ko "rouge : détail de liste absent"
envoi jaune Bilan bilan "${bilan//❌/⚠️}"$'\n' ""
titre jaune "À voir"
envoi jaune2 Bilan bilan "Bilan.

1. Santé
✅ Mémoire : 60 %
⚠️ DKIM : introuvable"
titre jaune2 "À voir"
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
titre vert "Tout est OK"
[ "$(grep -c '>Tout est OK</td>' "$w/vert.html")" = 1 ] || ko "vert : « Tout est OK » à droite du titre de la section attendu"
grep -qF 'tout bon' "$w/vert.html" && ko "vert : ancien « ✓ tout bon »"
grep -q 'aria-label="Problème"\|aria-label="À voir"' "$w/vert.html" && ko "vert : pastille d'avertissement"

# 5. Autres niveaux.
envoi rappel Rappel restauration "essayer une restauration"
titre rappel "Rappel"
envoi info Info integrite-base $'Nouvelle base.\nBase d\'intégrité : 1234'
titre info "Pour information"
envoi ssh Connexion ssh $'Connexion SSH ouverte.\nCompte : debian'
titre ssh "Connexion au serveur"
grep -qF '>Compte</td>' "$w/ssh.html" || ko "ssh : tableau nom : valeur"

# 5 bis. Modèle d'e-mail de problème : encadré « raison », encadré « À faire », phrase de
# reconnaissance (SHH_ALERTE_PHRASE).
modele=$'Raison : le disque est presque plein.\nIl reste peu de place sur le disque système.\n\nÀ faire :\n  $ sudo /x/deploy/urgence.sh disque\n  $ sudo /x/deploy/integrite.sh verifier'
envoi raison_afaire URGENT disque "$modele" "Shhgone URGENT : disque presque plein"
[ "$(grep -c 'class="raison"' "$w/raison_afaire.html")" = 1 ] || ko "raison_afaire : un encadré raison attendu"
[ "$(grep -c 'class="afaire"' "$w/raison_afaire.html")" = 1 ] || ko "raison_afaire : un encadré À faire attendu"
grep -qF '<code' "$w/raison_afaire.html" || ko "raison_afaire : aucune balise code"
grep -qF '>sudo /x/deploy/urgence.sh disque</code>' "$w/raison_afaire.html" || ko "raison_afaire : commande absente"
grep -qF '>sudo /x/deploy/integrite.sh verifier</code>' "$w/raison_afaire.html" || ko "raison_afaire : seconde commande absente"
grep -qE '>\$ ' "$w/raison_afaire.html" && ko "raison_afaire : « \$ » devant une commande"
grep -qF 'Il reste peu de place sur le disque système.' "$w/raison_afaire.html" || ko "raison_afaire : explication absente"
grep -qF 'Une vraie alerte porte ta phrase et ne demande que urgence.sh ou alerte.sh --essai. Sinon, ne colle rien.' "$w/raison_afaire.html" ||
	ko "raison_afaire : ligne anti-faux absente"
[ "$(cat "$w/raison_afaire.txt")" = "$modele" ] || ko "raison_afaire : partie texte modifiée"
titre raison_afaire "Problème urgent"
doublons "$w/raison_afaire.html" raison_afaire
# Sans « À faire » : pas d'encadré, pas de ligne anti-faux.
envoi sans_afaire URGENT disque $'Raison : essai.\nSuite.'
grep -qF 'class="afaire"' "$w/sans_afaire.html" && ko "sans_afaire : encadré À faire sans commande"
grep -qF 'Une vraie alerte' "$w/sans_afaire.html" && ko "sans_afaire : ligne anti-faux sans commande"
[ "$(grep -c 'class="raison"' "$w/sans_afaire.html")" = 1 ] || ko "sans_afaire : encadré raison attendu"
# La raison n'est reconnue qu'en première ligne.
envoi raison_milieu URGENT disque $'Début.\nRaison : ailleurs.'
grep -qF 'class="raison"' "$w/raison_milieu.html" && ko "raison_milieu : raison hors première ligne"

# phrase : en tête du texte et du HTML si elle est posée, absente sinon.
envoi phrase URGENT disque "$modele" "Shhgone URGENT : disque presque plein" # sans phrase
grep -q 'Phrase :' "$w/phrase.txt" "$w/phrase.html" && ko "phrase : « Phrase : » sans la variable"
SHH_ALERTE_PHRASE=essai-phrase envoi phrase URGENT disque "$modele" "Shhgone URGENT : disque presque plein"
[ "$(head -n 1 "$w/phrase.txt")" = "Phrase : essai-phrase" ] || ko "phrase : texte, première ligne « $(head -n 1 "$w/phrase.txt") »"
grep -qF 'Phrase : essai-phrase' "$w/phrase.html" || ko "phrase : absente du HTML"
[ "$(grep -c 'class="raison"' "$w/phrase.html")" = 1 ] || ko "phrase : raison perdue avec la phrase"
[ "$(sed -n '3,$p' "$w/phrase.txt")" = "$modele" ] || ko "phrase : texte modifié après la phrase"
# Phrase piégée : échappée, sur une ligne.
SHH_ALERTE_PHRASE=$'<b>x</b>\r\nBcc: y' envoi phrase_piege URGENT disque "$modele"
grep -qF '<b>x</b>' "$w/phrase_piege.html" && ko "phrase_piege : non échappée"
grep -qF 'Phrase : &lt;b&gt;x&lt;/b&gt;' "$w/phrase_piege.html" || ko "phrase_piege : échappement absent"
# Bilan : la phrase ne casse pas la mise en forme.
SHH_ALERTE_PHRASE=essai-phrase envoi phrase_bilan Bilan bilan "$bilan" "Shhgone Bilan du lundi : 1 à traiter, 2 à voir"
titre phrase_bilan "À traiter"
grep -qF 'Phrase : essai-phrase' "$w/phrase_bilan.html" || ko "phrase_bilan : phrase absente"
n=$(sed -n 's/.*aria-label="\(Problème\|À voir\|Bon\)".*/\1/p' "$w/phrase_bilan.html" | tr '\n' ' ')
[ "$n" = "Problème Problème À voir Bon À voir " ] || ko "phrase_bilan : ordre des pastilles « $n »"

# « À faire : » sans aucune commande derrière : un paragraphe, ni encadré vide ni ligne anti-faux.
envoi afaire_vide URGENT disque $'Raison : essai.\nExplication.\n\nÀ faire :\nRegarde le tableau de bord.'
grep -qF 'class="afaire"' "$w/afaire_vide.html" && ko "afaire_vide : encadré À faire sans commande"
grep -qF 'Une vraie alerte' "$w/afaire_vide.html" && ko "afaire_vide : ligne anti-faux sans commande"
grep -qF '>À faire :</td>' "$w/afaire_vide.html" || ko "afaire_vide : « À faire : » perdu (paragraphe attendu)"
envoi afaire_fin URGENT disque $'Raison : essai.\n\nÀ faire :'
grep -qF 'class="afaire"' "$w/afaire_fin.html" && ko "afaire_fin : encadré À faire en fin de texte"

# phrase : reconnue par sa valeur (SHH_ALERTE_PHRASE), jamais par un texte qui commence par « Phrase : ».
envoi phrase_usurpee URGENT disque $'Phrase : usurpée\n\nRaison : essai.' "Shhgone URGENT : essai"
grep -qF 'class="phrase' "$w/phrase_usurpee.html" && ko "phrase_usurpee : un texte « Phrase : » pris pour la phrase de reconnaissance"
grep -qF 'Phrase : usurpée' "$w/phrase_usurpee.html" || ko "phrase_usurpee : texte perdu"
SHH_ALERTE_PHRASE=vraie envoi phrase_double URGENT disque $'Phrase : usurpée\n\nRaison : essai.' "Shhgone URGENT : essai"
[ "$(grep -c 'class="phrase' "$w/phrase_double.html")" = 1 ] || ko "phrase_double : une seule phrase de reconnaissance attendue"
grep -qF 'Phrase : vraie' "$w/phrase_double.html" || ko "phrase_double : vraie phrase absente"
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
titre premier "À traiter"
[ "$(cat "$w/premier.txt")" = "$premier" ] || ko "premier : partie texte modifiée"
n=$(sed -n 's/.*aria-label="\(Problème\|À voir\|Bon\)".*/\1/p' "$w/premier.html" | tr '\n' ' ')
[ "$n" = "Problème Problème À voir Bon " ] || ko "premier : ordre des pastilles « $n »"
grep -qF '>À traiter en premier</td>' "$w/premier.html" || ko "premier : titre du bloc absent"
grep -qF '>1 à traiter · 1 à voir</td>' "$w/premier.html" || ko "premier : résumé du bloc absent"
grep -qF '>2 à traiter, voir en haut</td>' "$w/premier.html" || ko "premier : « voir en haut » absent de la section"
[ "$(grep -c '>2 à traiter, voir en haut<' "$w/premier.html")" = 1 ] || ko "premier : « voir en haut » en double"
grep -qF '>sudo /x/deploy/urgence.sh sauvegarde</code>' "$w/premier.html" || ko "premier : commande du point rouge absente"
grep -qF '>sudo /x/deploy/urgence.sh domaine</code>' "$w/premier.html" || ko "premier : commande du point orange absente"
grep -qE '>\$ ' "$w/premier.html" && ko "premier : « \$ » devant une commande"
grep -qiE '<script' "$w/premier.html" && ko "premier : balise insérée par une commande"
[ "$(grep -c 'Une vraie alerte' "$w/premier.html")" = 1 ] || ko "premier : une seule ligne anti-faux attendue"
doublons "$w/premier.html" premier
# Résumé « voir en haut » : orange pour « à voir », rouge pour « à traiter ».
envoi premier_av Bilan bilan $'Bilan.\n\nÀ traiter en premier\n⚠️ DKIM : introuvable\n\n1. Santé\n✅ Mémoire : 60 %\n   1 à voir, voir en haut'
grep -qE 'color:#b45309;white-space:nowrap;">1 à voir, voir en haut' "$w/premier_av.html" || ko "premier_av : résumé orange attendu"
# Sans commande dans le bloc : pas de ligne anti-faux.
envoi premier_sans Bilan bilan $'Bilan.\n\nÀ traiter en premier\n⚠️ DKIM : introuvable\n\n1. Santé\n   1 à traiter, voir en haut'
grep -qF 'Une vraie alerte' "$w/premier_sans.html" && ko "premier_sans : ligne anti-faux sans commande"
grep -qF '>1 à traiter, voir en haut</td>' "$w/premier_sans.html" || ko "premier_sans : « voir en haut » absent"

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
