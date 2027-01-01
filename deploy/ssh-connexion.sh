#!/bin/bash -p
# Alerte à chaque connexion SSH (README, « Intégrité du serveur »), lancée par pam_exec, ligne posée
# dans /etc/pam.d/sshd par installer-surveillance.sh :
#
#   session optional pam_exec.so quiet type=open_session /bin/bash -p <dépôt>/deploy/ssh-connexion.sh
#
# E-mail : heure, compte, empreinte et commentaire de la clé (SSH_AUTH_INFO_0). JAMAIS l'adresse IP :
# PAM_RHOST, SSH_CONNECTION et SSH_CLIENT ne sont pas lus. La connexion est notée dans
# /var/lib/shhdrop-ssh/connexions (35 jours) pour le bilan ; e-mail raté : notée dans non-envoye,
# envoyée ensuite par alerte.sh.
# Ne bloque jamais la connexion (« optional », envoi détaché, 60 s au plus).
# « bash -p » : ni BASH_ENV, ni fonctions, ni SHELLOPTS hérités de PAM ; l'envoi repart avec un
# environnement vidé (env -i). Aucune variable d'essai n'est lue.
# d'un faux courriel.sh.
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd) || exit 0
# Dossier réel du dépôt (commande de l'e-mail) : jamais /opt/shhdrop en dur.
depot=$(cd "$here/.." && pwd) || exit 0

if [ "${1:-}" != --envoyer ]; then
	[ "${PAM_TYPE:-}" = open_session ] || exit 0
	# Compte : un nom de compte Unix, rien d'autre ; clé : la ligne « publickey <type> <clé> ».
	compte=${PAM_USER:-}
	[[ $compte =~ ^[a-z_][a-z0-9_.-]{0,31}$ ]] || compte=inconnu
	cle=""
	while IFS= read -r l; do
		if [ ${#l} -le 16384 ] && [[ $l =~ ^publickey\ ([a-z0-9@.-]+\ [A-Za-z0-9+/=]+)$ ]]; then
			cle=${BASH_REMATCH[1]}
			break
		fi
	done <<<"${SSH_AUTH_INFO_0:-}"
	env -i PATH="$PATH" LC_ALL=C SHH_SSH_COMPTE="$compte" SHH_SSH_CLE="$cle" \
		setsid /bin/bash -p "$here/ssh-connexion.sh" --envoyer </dev/null >/dev/null 2>&1 &
	exit 0
fi

# --- Envoi, détaché de la connexion -------------------------------------------------------------
set -u
umask 077
compte=${SHH_SSH_COMPTE:-inconnu}
cle=${SHH_SSH_CLE:-}
quand=$(date -u +%s)
heure=$(date -u -d "@$quand" '+%Y-%m-%d %H:%M:%S UTC')
empreinte="inconnue (connexion sans clé publique ?)"
nom_cle=""
if [ -n "$cle" ]; then
	e=$(printf '%s\n' "$cle" | ssh-keygen -l -f /dev/stdin 2>/dev/null | awk '{print $2}')
	[[ $e =~ ^SHA256:[A-Za-z0-9+/]{43}$ ]] && empreinte=$e
	# Commentaire de la clé dans authorized_keys du compte (nom donné par le propriétaire).
	maison=$(getent passwd "$compte" | cut -d: -f6)
	if [ -n "$maison" ] && [ -f "$maison/.ssh/authorized_keys" ]; then
		nom_cle=$(grep -F -- "${cle#* }" "$maison/.ssh/authorized_keys" 2>/dev/null | head -n 1 |
			awk -v k="${cle#* }" '{for (i = 1; i <= NF; i++) if ($i == k) {for (j = i + 1; j <= NF; j++) printf "%s%s", (j > i + 1 ? " " : ""), $j; exit}}' |
			tr -c '[:alnum:] @._-' '?' | cut -c1-64)
	fi
fi

# Registre de la semaine (aucune adresse) : 35 jours au plus.
registre=/var/lib/shhdrop-ssh/connexions
if mkdir -p "${registre%/*}" 2>/dev/null && chmod 0700 "${registre%/*}" 2>/dev/null; then
	(
		flock -w 10 9 || exit 0
		{
			awk -v lim=$((quand - 35 * 86400)) '$1 >= lim' "$registre" 2>/dev/null || true
			printf '%s %s %s\n' "$quand" "$compte" "${empreinte%% *}"
		} >"$registre.neuf" && mv -f "$registre.neuf" "$registre"
	) 9>"${registre%/*}/verrou" 2>/dev/null || true
fi

[ -f "$here/.env" ] || exit 0
# shellcheck source=deploy/lire-env.sh
. "$here/lire-env.sh" || exit 0
lire_env "$here/.env" 0 2>/dev/null || exit 0
# shellcheck source=deploy/courriel.sh
. "$here/courriel.sh" || exit 0
# Ni titre ni résumé : l'objet dit déjà « Connexion SSH ».
texte="Heure : $heure
Compte : $compte
Clé utilisée : $empreinte${nom_cle:+ ($nom_cle)}

Aucune adresse IP n'est lue, enregistrée ni envoyée.

À faire :
Pas toi ? Ne touche à rien, ne redémarre pas, et lance :
  \$ sudo $depot/deploy/urgence.sh ssh-inconnue"
code=0
courriel_envoyer Connexion ssh "$texte" "Shhgone Connexion SSH : $compte" >/dev/null 2>&1 || code=$?
# E-mail raté (1) ou réglages incomplets (3) : noté pour alerte.sh, 1000 lignes au plus (une rafale
# ne remplit pas le disque).
if [ "$code" = 1 ] || [ "$code" = 3 ]; then
	(
		flock -w 10 9 || exit 0
		n=$(wc -l <"${registre%/*}/non-envoye" 2>/dev/null || echo 0)
		[ "$n" -lt 1000 ] || exit 0
		printf '%s %s %s\n' "$quand" "$compte" "${empreinte%% *}" >>"${registre%/*}/non-envoye"
	) 9>"${registre%/*}/verrou" 2>/dev/null || true
fi
exit 0
