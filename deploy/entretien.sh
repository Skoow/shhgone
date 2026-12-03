#!/usr/bin/env bash
# État d'entretien pour le tableau de bord d'administration (D42-71 ; README §4, « Tableau de
# bord d'administration ») : dernière sauvegarde, dernière mise en ligne, mises à jour du système
# et des dépendances. Chargé (« . entretien.sh ») par sauvegarder.sh, commun.sh (mise en ligne)
# et alerte.sh, sur la machine, en root.
#
#   entretien_ecrire <section> <objet JSON>     sections : sauvegarde, deploiement, systeme, dependances,
#                                               actions (entretien-action.sh, D42-72)
#
# Écrit <SHH_ENTRETIEN_DIR>/entretien.json (défaut /var/lib/shhdrop-entretien), monté EN LECTURE
# SEULE dans le conteneur (compose.yaml : /run/entretien), que le serveur relit et valide
# strictement (server/internal/adminui/entretien.go). Que des dates (secondes Unix), des
# booléens, des nombres, un numéro de version, un commit et des noms, versions et avis de paquets publics :
# jamais de secret, d'adresse IP, de nom de compte ni de contenu. Les objets sont construits par
# jq (--argjson, --arg) à partir de valeurs déjà vérifiées par l'appelant ; jq refuse un nombre
# mal formé, et rien n'est alors écrit.
# Écriture atomique (fichier temporaire du même dossier, puis mv), sous verrou (flock) : chaque
# script ne remplace que sa section. Dossier root 0755, fichier 0644 (lisible par le compte du
# serveur, 65532 ; rien de secret). jq absent, dossier impossible : code 1, rien d'écrit, constat
# sur la sortie d'erreur ; l'appelant continue (le tableau de bord dira « inconnu »).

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
		# Fichier précédent repris s'il est valide (objet de version 1), sinon on repart de zéro.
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

# noter_deploiement <reussi> <retour_arriere> <retour_auto> <version> <commit> : résultat d'une
# mise en service (commun.sh, mettre_en_service ; deploy.sh et preprod.sh). Booléens « true » ou
# « false » ; version x.y.z ou « preprod » ; commit de 40 chiffres hexadécimaux. Valeur mal
# formée : rien d'écrit. Ne fait jamais échouer l'appelant.
noter_deploiement() {
	local t
	[[ $1 =~ ^(true|false)$ && $2 =~ ^(true|false)$ && $3 =~ ^(true|false)$ ]] || return 0
	[[ $4 =~ ^(preprod|[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4})$ && $5 =~ ^[0-9a-f]{40}$ ]] || return 0
	t=$(date +%s)
	entretien_ecrire deploiement "{\"ecrit\":$t,\"date\":$t,\"version\":\"$4\",\"commit\":\"$5\",\"reussi\":$1,\"retour_arriere\":$2,\"retour_auto\":$3}" || true
	return 0
}
