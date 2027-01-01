#!/usr/bin/env bash
# État d'entretien du tableau de bord (D42-71 ; README §4) : sauvegarde, mise en ligne, mises à jour.
# Chargé par sauvegarder.sh, commun.sh et alerte.sh, en root.
#
#   entretien_ecrire <section> <objet JSON>     sections : sauvegarde, deploiement, systeme, dependances,
#                                               actions (entretien-action.sh, D42-72)
#
# Écrit <SHH_ENTRETIEN_DIR>/entretien.json, monté en lecture seule dans le conteneur et validé par le
# serveur (adminui/entretien.go). Dates, booléens, nombres, versions et noms publics seulement,
# jamais de secret, d'adresse ni de contenu. Objets construits par jq depuis des valeurs vérifiées.
# Écriture atomique sous flock, chaque script ne remplace que sa section. Dossier 0755, fichier 0644.
# jq absent ou dossier impossible : code 1, l'appelant continue.

entretien_ecrire() {
	local section=$1 objet=$2 d=${SHH_ENTRETIEN_DIR:-/var/lib/shhdrop-entretien}
	case $section in sauvegarde | deploiement | systeme | dependances | actions) ;; *) return 1 ;; esac
	if ! command -v jq >/dev/null 2>&1; then
		echo "entretien : jq absent, état non écrit (installer-surveillance.sh l'installe, à chaque deploy.sh)" >&2
		return 1
	fi
	if ! { [ -d "$d" ] || mkdir -p "$d"; } || [ -L "$d" ] || ! chmod 0755 "$d"; then
		echo "entretien : dossier $d impossible, état non écrit" >&2
		return 1
	fi
	(
		flock -w 10 9 || exit 1
		# Fichier précédent repris s'il est valide, sinon on repart de zéro.
		base=$(jq -ce 'select(type == "object" and .v == 1)' "$d/entretien.json" 2>/dev/null) || base='{"v":1}'
		t=$(mktemp "$d/.entretien.XXXXXX") || exit 1
		if jq -cn --argjson b "$base" --arg s "$section" --argjson o "$objet" 'if ($o | type) == "object" then $b | .[$s] = $o else error("objet attendu") end' >"$t" 2>/dev/null &&
			[ "$(wc -c <"$t")" -le 65536 ] && chmod 0644 "$t" && mv -f "$t" "$d/entretien.json"; then
			exit 0
		fi
		rm -f "$t"
		exit 1
	) 9>"$d/.verrou" || {
		echo "entretien : section $section non écrite" >&2
		return 1
	}
}

# noter_deploiement <reussi> <retour_arriere> <retour_auto> <version> <commit> : version x.y.z ou
# « preprod », commit de 40 chiffres ; valeur mal formée : rien d'écrit. Ne fait jamais échouer
# l'appelant.
noter_deploiement() {
	local t
	[[ $1 =~ ^(true|false)$ && $2 =~ ^(true|false)$ && $3 =~ ^(true|false)$ ]] || return 0
	[[ $4 =~ ^(preprod|[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4})$ && $5 =~ ^[0-9a-f]{40}$ ]] || return 0
	t=$(date +%s)
	entretien_ecrire deploiement "{\"ecrit\":$t,\"date\":$t,\"version\":\"$4\",\"commit\":\"$5\",\"reussi\":$1,\"retour_arriere\":$2,\"retour_auto\":$3}" || true
	return 0
}
