#!/usr/bin/env bash
# Banc d'essai de deploy/ssh-connexion.sh (make lint-deploy) : une copie du script, à côté d'un
# faux courriel.sh qui écrit le message dans un fichier, est lancée comme le ferait pam_exec.
# On vérifie : e-mail avec l'heure, le compte et l'empreinte de la clé, SANS adresse IP même si
# PAM_RHOST et SSH_CONNECTION sont fournis ; registre de la semaine sans adresse ; rien à la
# fermeture de session ; un envoi qui échoue ou qui traîne ne retient pas la connexion ; aucune
# variable de l'environnement de PAM n'atteint l'envoi ; le vrai message (courriel.sh) a ses deux parties,
# texte et HTML, sans balise venue de PAM.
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
IP=198.51.100.23
d=$w/deploy
mkdir -p "$d"
cp "$here/lire-env.sh" "$d/"
# Registre de la copie : dans le dossier d'essai.
sed "s|^registre=/var/lib/shhdrop-ssh/connexions\$|registre=$w/registre/connexions|" "$here/ssh-connexion.sh" >"$d/ssh-connexion.sh"
grep -q "^registre=$w/registre/connexions\$" "$d/ssh-connexion.sh" || ko "registre : ligne introuvable dans ssh-connexion.sh"
printf 'SHH_ALERTE_A=alerte@exemple.test\n' >"$d/.env"
chmod 0644 "$d/.env"
# Faux envoi : écrit l'environnement reçu, puis le vrai message de courriel.sh (texte et HTML,
# rendu lisible) avec un faux SMTP ; sinon attend ou échoue.
cp "$here/courriel.sh" "$d/courriel-vrai.sh"
cat >"$d/courriel.sh" <<EOF
. "$d/courriel-vrai.sh"
eval "courriel_vrai() \$(declare -f courriel_envoyer | tail -n +2)"
courriel_envoyer() {
	case \$(cat "$w/mode" 2>/dev/null) in
	lent) sleep 20 ;;
	echec) return 1 ;;
	esac
	env >>"$w/courriel"
	SHH_ALERTE_SMTP_HOST=smtp.exemple.test SHH_ALERTE_SMTP_USER=u SHH_ALERTE_FROM=a@exemple.test \\
		SHH_COURRIEL_ENVOI=". '$d/courriel-vrai.sh'; courriel_lisible >>'$w/courriel'" courriel_vrai "\$@"
}
EOF
ssh-keygen -t ed25519 -N '' -q -f "$w/cle" -C proprietaire
empreinte=$(ssh-keygen -l -f "$w/cle.pub" | awk '{print $2}')
auth="publickey $(cut -d' ' -f1,2 "$w/cle.pub")"

# pam <type> : lance la copie comme pam_exec (environnement de PAM, avec l'adresse du client).
pam() {
	env -i PATH="$PATH" PAM_TYPE="$1" PAM_USER=debian PAM_SERVICE=sshd PAM_RHOST="$IP" \
		SSH_CONNECTION="$IP 51000 192.0.2.1 22" SSH_CLIENT="$IP 51000 22" SSH_AUTH_INFO_0="$auth" \
		BASH_ENV="$w/piege" SHH_COURRIEL_ENVOI="touch $w/piege-envoi" \
		/bin/bash -p "$d/ssh-connexion.sh"
}
printf 'touch %s/piege-lu\n' "$w" >"$w/piege"
attendre() { # <fichier> : jusqu'à 10 s

	for _ in $(seq 1 50); do
		[ -s "$1" ] && return 0
		sleep 0.2
	done
	return 1
}

# 1. Ouverture de session : e-mail, sans IP ; envoi réussi : rien de noté « non envoyé ».
pam open_session || ko "ouverture : code $?"
# Message entier (fin de la dernière partie MIME), pas seulement un fichier non vide.
for _ in $(seq 1 50); do
	grep -q "^--=_shhgone_[0-9a-f]*--$" "$w/courriel" 2>/dev/null && break
	sleep 0.2
done
grep -q "^--=_shhgone_[0-9a-f]*--$" "$w/courriel" || ko "ouverture : aucun e-mail"
grep -qxE "Subject: Shhgone Connexion SSH : debian"$'\r?' "$w/courriel" || ko "ouverture : objet sans l'heure attendu ($(grep "^Subject" "$w/courriel"))"
grep -qF ">Connexion SSH</span>" "$w/courriel" || ko "ouverture : partie HTML absente ou sans type"
grep -q "^Content-Type: text/plain; charset=utf-8$" "$w/courriel" || ko "ouverture : partie texte absente"
grep -q "^Compte : debian$" "$w/courriel" || ko "ouverture : compte"
grep -qF "Clé utilisée : $empreinte" "$w/courriel" || ko "ouverture : empreinte de la clé ($empreinte)"
grep -q "^Heure : $(date -u +%Y-%m-%d)" "$w/courriel" || ko "ouverture : heure"
grep -qF "$IP" "$w/courriel" && ko "ouverture : adresse IP dans l'e-mail ou dans l'environnement de l'envoi"
grep -q '^PAM_\|^SSH_AUTH_INFO\|^BASH_ENV\|^SHH_COURRIEL' "$w/courriel" && ko "ouverture : environnement de PAM transmis à l'envoi"
# « Pas toi ? » : « Ce que tu dois faire » avec la commande d'urgence, au vrai chemin du dépôt.
grep -q '^- Pas toi ?' "$w/courriel" || ko "ouverture : consigne « Pas toi ? » absente"
grep -qxF '  $ sudo '"$w"'/deploy/urgence.sh ssh-inconnue' "$w/courriel" || ko "ouverture : commande ssh-inconnue absente ou au mauvais chemin"
grep -q '^Ce que tu dois faire$' "$w/courriel" || ko "ouverture : bloc « Ce que tu dois faire » absent"
grep -qF 'class="faire"' "$w/courriel" || ko "ouverture : rectangle « Ce que tu dois faire » absent du HTML"
grep -qF '/opt/shhdrop' "$w/courriel" && ko "ouverture : /opt/shhdrop en dur"
grep -q 'vous\|votre' "$w/courriel" && ko "ouverture : vouvoiement"
[ ! -e "$w/piege-lu" ] || ko "ouverture : BASH_ENV lu"
[ ! -e "$w/piege-envoi" ] || ko "ouverture : commande d'essai venue de PAM exécutée"
attendre "$w/registre/connexions" || ko "registre : vide"
grep -qE "^[0-9]+ debian SHA256:" "$w/registre/connexions" || ko "registre : $(cat "$w/registre/connexions")"
grep -qF "$IP" "$w/registre/connexions" && ko "registre : adresse IP"
[ "$(stat -c %a "$w/registre")" = 700 ] || ko "registre : droits du dossier"
sleep 0.5
[ ! -e "$w/registre/non-envoye" ] || ko "non_envoye : noté après un envoi réussi"

# 2. Fermeture de session : rien.
: >"$w/courriel"
pam close_session || ko "fermeture : code $?"
sleep 1
[ ! -s "$w/courriel" ] || ko "fermeture : e-mail envoyé"

# 3. Envoi qui traîne (20 s) : la connexion n'attend pas ; envoi qui échoue : code 0.
echo lent >"$w/mode"
debut=$(date +%s%N)
pam open_session || ko "lent : code $?"
duree=$((($(date +%s%N) - debut) / 1000000))
[ "$duree" -lt 2000 ] || ko "lent : la connexion a attendu ${duree} ms"
echo echec >"$w/mode"
pam open_session || ko "echec : code non nul"
# A15 : e-mail raté noté (heure, compte, empreinte ; jamais d'adresse) près du registre, pour
# alerte.sh qui le renvoie au passage suivant.
attendre "$w/registre/non-envoye" || ko "non_envoye : e-mail raté non noté"
grep -qE "^[0-9]+ debian SHA256:[A-Za-z0-9+/]{43}\$" "$w/registre/non-envoye" || ko "non_envoye : « $(cat "$w/registre/non-envoye" 2>/dev/null) »"
grep -qF "$IP" "$w/registre/non-envoye" && ko "non_envoye : adresse IP"
[ "$(stat -c %a "$w/registre/non-envoye" 2>/dev/null)" = 600 ] || ko "non_envoye : droits $(stat -c %a "$w/registre/non-envoye" 2>/dev/null)"
# Sans deploy/.env : rien n'est envoyé, code 0.
rm -f "$d/.env"
: >"$w/mode"
sleep 1
: >"$w/courriel"
pam open_session || ko "sans-env : code non nul"
sleep 2
[ ! -s "$w/courriel" ] || ko "sans-env : e-mail envoyé"

# 4. Connexion sans clé publique, compte bizarre : ni plantage ni injection.
printf 'SHH_ALERTE_A=alerte@exemple.test\n' >"$d/.env"
chmod 0644 "$d/.env"
: >"$w/courriel"
env -i PATH="$PATH" PAM_TYPE=open_session PAM_USER=$'<script>alert("x")</script>\nSubject: faux' PAM_RHOST="$IP" /bin/bash -p "$d/ssh-connexion.sh" || ko "sans-cle : code"
# Un envoi détaché des étapes précédentes peut arriver en retard dans le même fichier : on attend
# l'e-mail de cette connexion-ci, pas seulement un fichier non vide.
for _ in $(seq 1 50); do
	grep -q "^Compte : inconnu$" "$w/courriel" && break
	sleep 0.2
done
grep -q "^Compte : inconnu$" "$w/courriel" || ko "sans-cle : compte non nettoyé"
grep -q "Clé utilisée : inconnue" "$w/courriel" || ko "sans-cle : empreinte"
grep -q "^Subject: faux" "$w/courriel" && ko "sans-cle : en-tête injecté"
grep -q "<script" "$w/courriel" && ko "sans-cle : balise venue de PAM dans l'e-mail"
grep -qF "$IP" "$w/courriel" && ko "sans-cle : adresse IP"

[ "$echec" = 0 ] && printf 'test-ssh-connexion : ok\n'
exit "$echec"
