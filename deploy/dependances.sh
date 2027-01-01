#!/usr/bin/env bash
# Failles connues des dépendances de la version EN SERVICE (D42-71), vérifiées depuis la machine,
# sans jeton, auprès de la base publique OSV. Chargé par alerte.sh, qui écrit le résultat dans
# entretien.json (section « dependances »).
#
#   dependances_verifier <copie du dépôt> <commit en service>   JSON de la section sur la sortie
#
# Paquets lus dans le commit en service (git show, rien n'est exécuté) : modules Go (server, shhcheck,
# caddy, essais compris) et stdlib de « toolchain » ; npm sans les dépendances de développement ;
# crates de crates.io.
# Envoyé à OSV : des noms et versions de paquets publics seulement, aucune donnée de personne ni
# secret. Réponses bornées et validées ; panne ou réponse douteuse : « lu »: false (« injoignable »,
# orange, jamais rouge à tort).
#
# Exceptions (deploy/osv-exceptions.txt : « <avis> <date de réexamen> », même liste que
# engine/.cargo/audit.toml) : la faille porte « accepte_jusqua » et reste acceptée jusqu'à ce jour
# compris.
#
# Essais (deploy/test-dependances.sh) : SHH_OSV_COMMANDE (exécutable qui remplace curl : chemin de
# l'API en $1, corps de la requête sur l'entrée, réponse sur la sortie), SHH_OSV_EXCEPTIONS,
# SHH_OSV_DELAI (délai de chaque appel, en s), SHH_OSV_BUDGET, SHH_DEPENDANCES_MAINTENANT (heure
# Unix).

DEPENDANCES_OSV=https://api.osv.dev
DEPENDANCES_ICI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

# _osv <chemin> [délai en s, 30 par défaut] : appelle OSV (corps sur l'entrée pour un POST, entrée
# vide pour un GET).
_osv() {
	if [ -n "${SHH_OSV_COMMANDE:-}" ]; then
		timeout "${SHH_OSV_DELAI:-${2:-30}}" "$SHH_OSV_COMMANDE" "$1" | head -c 5000001
		return "${PIPESTATUS[0]}"
	fi
	local corps
	corps=$(cat)
	if [ -n "$corps" ]; then
		printf '%s' "$corps" | curl -sS --fail --max-time "${SHH_OSV_DELAI:-${2:-30}}" --proto '=https' --max-filesize 5000000 \
			-H 'Content-Type: application/json' --data-binary @- "$DEPENDANCES_OSV$1" | head -c 5000001
	else
		curl -sS --fail --max-time "${SHH_OSV_DELAI:-${2:-30}}" --proto '=https' --max-filesize 5000000 "$DEPENDANCES_OSV$1" | head -c 5000001
	fi
}

# _deps_liste <copie> <commit> : « eco<TAB>nom<TAB>version », une ligne par paquet, sans doublon.
_deps_liste() {
	local depot=$1 c=$2 f
	# deploy/caddy/go.mod : absent des versions d'avant le 21 décembre 2026.
	for f in server/go.mod deploy/shhcheck/go.mod deploy/caddy/go.mod; do
		{ git -C "$depot" show "$c:$f" 2>/dev/null || true; } | awk '
			$1 == "require" && $2 == "(" { b = 1; next }
			b && $1 == ")" { b = 0; next }
			b && $1 !~ /^\/\// && NF >= 2 { print "go\t" $1 "\t" $2; next }
			$1 == "require" && NF >= 3 { print "go\t" $2 "\t" $3 }
			$1 == "toolchain" { v = $2; sub(/^go/, "", v); print "go\tstdlib\t" v }'
	done
	git -C "$depot" show "$c:web/package-lock.json" 2>/dev/null | jq -r '
		.packages // {} | to_entries[]
		| select(.key != "" and (.value.dev // false) == false and (.value.link // false) == false and (.value.version // "") != "")
		| "npm\t\(.key | sub("^.*node_modules/"; ""))\t\(.value.version)"' 2>/dev/null
	git -C "$depot" show "$c:engine/Cargo.lock" 2>/dev/null | awk '
		/^\[\[package\]\]/ { if (n != "" && s ~ /^registry\+/) print "crates\t" n "\t" v; n = ""; v = ""; s = ""; next }
		$1 == "name" { n = $3; gsub(/"/, "", n) }
		$1 == "version" { v = $3; gsub(/"/, "", v) }
		$1 == "source" { s = $3; gsub(/"/, "", s) }
		END { if (n != "" && s ~ /^registry\+/) print "crates\t" n "\t" v }'
}

# dependances_verifier <copie du dépôt> <commit> : JSON de la section « dependances ».
dependances_verifier() {
	local depot=$1 c=$2 now liste requete reponse n ids ex details echec='{"lu":false}' t
	now=${SHH_DEPENDANCES_MAINTENANT:-$(date +%s)}
	t=$(date +%s)
	[[ $c =~ ^[0-9a-f]{40}$ ]] || {
		jq -cn --argjson e "$t" '{ecrit: $e, lu: false, date_controle: 0, commit: "", ecosystemes: [], failles: []}'
		return 0
	}
	echec=$(jq -cn --argjson e "$t" --arg c "$c" '{ecrit: $e, lu: false, date_controle: 0, commit: $c, ecosystemes: [], failles: []}')
	# Seuls des noms et versions de forme sûre partent (et reviennent dans le fichier d'état).
	liste=$(_deps_liste "$depot" "$c" | LC_ALL=C sort -u |
		grep -E $'^(go|npm|crates)\t[A-Za-z0-9@][A-Za-z0-9@/._+~-]{0,213}\tv?[0-9A-Za-z][0-9A-Za-z.+_~-]{0,63}$' || true)
	n=$(printf '%s' "$liste" | grep -c . || true)
	# Un écosystème vide : fichier de dépendances déplacé ou illisible, pas « rien à signaler ».
	if [ "$(cut -f1 <<<"$liste" | sort -u | paste -sd,)" != crates,go,npm ] || [ "$n" -gt 1000 ]; then
		printf '%s\n' "$echec"
		return 0
	fi
	requete=$(printf '%s\n' "$liste" | jq -cRn '[inputs | split("\t") | {
		package: {name: .[1], ecosystem: ({go: "Go", npm: "npm", crates: "crates.io"}[.[0]])},
		version: (if .[0] == "go" then (.[2] | ltrimstr("v")) else .[2] end)}] | {queries: .}')
	# Réponse : exactement un résultat par paquet, dans l'ordre ; sinon, rien de sûr.
	reponse=$(printf '%s' "$requete" | _osv /v1/querybatch 2>/dev/null) || reponse=
	if [ ${#reponse} -gt 5000000 ] || ! printf '%s' "$reponse" |
		jq -e --argjson n "$n" '(.results | type) == "array" and (.results | length) == $n and
			all(.results[]; type == "object" and ((.vulns // []) | type) == "array")' >/dev/null 2>&1; then
		printf '%s\n' "$echec"
		return 0
	fi
	# Avis trouvés : « eco<TAB>nom<TAB>version<TAB>avis », 100 au plus.
	ids=$(paste <(printf '%s\n' "$liste") <(printf '%s' "$reponse" | jq -c '.results[] | [(.vulns // [])[] | .id]') |
		jq -rR 'split("\t") as $l | ($l[3] | fromjson)[] | select(type == "string" and test("^[A-Za-z0-9][A-Za-z0-9._:-]{1,63}$"))
			| "\($l[0])\t\($l[1])\t\($l[2])\t\(.)"' 2>/dev/null | head -n 100) || ids=
	# Gravité et alias. Un avis illisible ou hors délai rend tout le contrôle « lu »: false : sans les
	# alias, une exception serait manquée (rouge à tort).
	details='{}'
	local id d
	while IFS= read -r id; do
		[ -n "$id" ] || continue
		d=
		if [ $(($(date +%s) - t)) -le "${SHH_OSV_BUDGET:-90}" ]; then
			d=$(_osv "/v1/vulns/$id" 10 </dev/null 2>/dev/null | jq -c --arg id "$id" 'select(.id == $id) | {
				g: ((.database_specific.severity // "") | if type == "string" then ascii_upcase else "" end),
				a: [.aliases | if type == "array" then .[] else empty end | select(type == "string")][:20]}' 2>/dev/null) || d=
		fi
		if [ -z "$d" ]; then
			printf '%s\n' "$echec"
			return 0
		fi
		details=$(jq -cn --argjson x "$details" --arg id "$id" --argjson d "$d" '$x + {($id): $d}')
	done < <(printf '%s\n' "$ids" | cut -f4 | grep . | LC_ALL=C sort -u | head -n 40)
	# Exceptions : « avis AAAA-MM-JJ » → minuit UTC de ce jour.
	ex='{}'
	local a jour s
	while read -r a jour _; do
		[[ $a =~ ^[A-Za-z0-9][A-Za-z0-9._:-]{1,63}$ && $jour =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || continue
		s=$(date -u -d "$jour" +%s 2>/dev/null) || continue
		ex=$(jq -cn --argjson x "$ex" --arg a "$a" --argjson s "$s" '$x + {($a): $s}')
	done < <(grep -v '^[[:space:]]*#' "${SHH_OSV_EXCEPTIONS:-$DEPENDANCES_ICI/osv-exceptions.txt}" 2>/dev/null || true)
	printf '%s\n' "$ids" | jq -cRn --argjson e "$t" --argjson ctl "$now" --arg c "$c" --argjson det "$details" --argjson ex "$ex" \
		--argjson tot "$(printf '%s\n' "$liste" | cut -f1 | LC_ALL=C sort | uniq -c | jq -cRn '[inputs | capture("^ *(?<n>[0-9]+) (?<e>.*)$") | {(.e): (.n | tonumber)}] | add // {}')" '
		[inputs | select(length > 0) | split("\t") | {eco: .[0], paquet: .[1], version: .[2], avis: .[3]}] as $f
		| ($f | map(. as $x | ($det[$x.avis] // {g: "", a: []}) as $d
			| ([$x.avis] + $d.a | map($ex[.] // empty) | max // 0) as $j
			| $x + {gravite: (if ($d.g | test("^(LOW|MODERATE|MEDIUM|HIGH|CRITICAL)$")) then $d.g else "" end), accepte_jusqua: $j})) as $failles
		| {ecrit: $e, lu: true, date_controle: $ctl, commit: $c,
			ecosystemes: [("go", "npm", "crates") as $k | {nom: $k, paquets: ($tot[$k] // 0),
				failles: ([$failles[] | select(.eco == $k)] | length), toutes: ($k != "npm")}],
			failles: $failles}'
}

# dependances_fusionner <précédente> <nouvelle> : un essai raté garde le dernier contrôle réussi de
# la MÊME version, pour qu'une faille connue reste rouge pendant une panne d'OSV.
dependances_fusionner() {
	jq -cn --argjson n "$2" --arg p "$1" '($p | try fromjson catch null) as $p
		| if ($n.lu | not) and ($p | type) == "object" and ($p.date_controle // 0) > 0 and $p.commit == $n.commit and $n.commit != ""
		then $p + {ecrit: $n.ecrit, lu: false} else $n end'
}
