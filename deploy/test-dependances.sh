#!/usr/bin/env bash
# Banc d'essai de deploy/dependances.sh et deploy/entretien.sh (make lint-deploy ; D42-71), sans
# réseau : une fausse API OSV (SHH_OSV_COMMANDE) répond selon le cas. On vérifie : liste des
# paquets lue dans le commit (modules Go et stdlib, npm sans les dépendances de développement,
# crates de crates.io seulement) ; requête faite des seuls noms et versions ; failles par
# écosystème, gravité, exceptions (« acceptée jusqu'au ») ; réponse invalide, énorme, hors délai
# ou réseau en panne : « lu »: false, jamais une faille inventée ; exceptions identiques à
# engine/.cargo/audit.toml (avis et dates) ; un écosystème vide : « lu »: false ; écriture du fichier d'état (atomique, 0644, sections gardées, objet
# invalide refusé).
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
# shellcheck source=deploy/entretien.sh
. "$here/entretien.sh"
# shellcheck source=deploy/dependances.sh
. "$here/dependances.sh"

# --- Dépôt d'essai : un commit avec les fichiers de dépendances ----------------------------------
d=$w/depot
mkdir -p "$d/server" "$d/deploy/shhcheck" "$d/deploy/caddy" "$d/web" "$d/engine"
cat >"$d/server/go.mod" <<'EOF'
module github.com/skoow/shhdrop/server

go 1.26.0

toolchain go1.27.4

require (
	golang.org/x/net v0.30.0
	// commentaire
	modernc.org/sqlite v1.34.1 // indirect
)
EOF
cat >"$d/deploy/shhcheck/go.mod" <<'EOF'
module github.com/skoow/shhdrop/deploy/shhcheck

go 1.26.0

toolchain go1.27.4

require github.com/pion/turn/v4 v4.0.0
EOF
cat >"$d/deploy/caddy/go.mod" <<'EOF'
module github.com/skoow/shhdrop/deploy/caddy

require github.com/caddyserver/caddy/v2 v2.11.9
EOF
cat >"$d/web/package-lock.json" <<'EOF'
{"name":"w","lockfileVersion":3,"packages":{
 "":{"name":"w","version":"0.0.0"},
 "node_modules/pdfjs-dist":{"version":"6.5.438"},
 "node_modules/@scope/outil":{"version":"1.2.3"},
 "node_modules/vite":{"version":"7.0.0","dev":true},
 "node_modules/a/node_modules/b":{"version":"2.0.0"},
 "../lien":{"link":true}
}}
EOF
cat >"$d/engine/Cargo.lock" <<'EOF'
version = 4

[[package]]
name = "crypto-bigint"
version = "0.5.5"
source = "registry+https://github.com/rust-lang/crates.io-index"

[[package]]
name = "shhdrop-engine"
version = "0.1.0"

[[package]]
name = "serde"
version = "1.0.200"
source = "registry+https://github.com/rust-lang/crates.io-index"
EOF
git -C "$d" init -q
git -C "$d" add -A
git -C "$d" -c user.name=t -c user.email=t@exemple.test -c commit.gpgsign=false commit -qm essai
c=$(git -C "$d" rev-parse HEAD)

# 1. Liste des paquets.
_deps_liste "$d" "$c" | sort >"$w/liste"
attendu=$'crates\tcrypto-bigint\t0.5.5\ncrates\tserde\t1.0.200\ngo\tgithub.com/caddyserver/caddy/v2\tv2.11.9\ngo\tgithub.com/pion/turn/v4\tv4.0.0\ngo\tgolang.org/x/net\tv0.30.0\ngo\tmodernc.org/sqlite\tv1.34.1\ngo\tstdlib\t1.27.4\ngo\tstdlib\t1.27.4\nnpm\t@scope/outil\t1.2.3\nnpm\tb\t2.0.0\nnpm\tpdfjs-dist\t6.5.438'
[ "$(cat "$w/liste")" = "$attendu" ] || ko "liste des paquets :"$'\n'"$(cat "$w/liste")"

# --- Fausse API OSV ------------------------------------------------------------------------------
# Mode dans $w/mode : vert, failles, compte (résultats en moins), enorme, lent, panne, pas-json.
cat >"$w/osv.sh" <<EOF
#!/usr/bin/env bash
mode=\$(cat "$w/mode")
if [ "\$1" = /v1/querybatch ]; then
	cat >"$w/requete"
	n=\$(jq '.queries | length' "$w/requete")
	case \$mode in
	panne) exit 7 ;;
	lent) sleep 5 ;;
	pas-json) echo '<html>erreur</html>'; exit 0 ;;
	enorme) head -c 6000000 /dev/zero | tr '\0' ' '; exit 0 ;;
	compte) n=\$((n - 1)) ;;
	esac
	jq -c --argjson n "\$n" --arg mode "\$mode" '[.queries[:\$n][] | if \$mode == "failles" or (\$mode | startswith("avis-")) then
		(if .package.name == "crypto-bigint" then {vulns: [{id: "RUSTSEC-2026-0387"}]}
		elif .package.name == "golang.org/x/net" then {vulns: [{id: "GO-2026-0001"}, {id: "<script>"}]}
		elif .package.name == "pdfjs-dist" then {vulns: [{id: "GHSA-aaaa-bbbb-cccc"}]}
		elif .package.name == "serde" then {vulns: [{id: "GHSA-alias-dddd-eeee"}]}
		else {} end) else {} end] | {results: .}' "$w/requete"
else
	printf '%s\n' "\$1" >>"$w/details"
	case \$mode in
	avis-panne) [ "\$1" != /v1/vulns/GO-2026-0001 ] || exit 22 ;;
	avis-autre) [ "\$1" != /v1/vulns/GO-2026-0001 ] || { echo '{"id":"autre"}'; exit 0; } ;;
	avis-lent) [ "\$1" != /v1/vulns/GO-2026-0001 ] || sleep 5 ;;
	esac
	case \$1 in
	/v1/vulns/GHSA-aaaa-bbbb-cccc) echo '{"id":"GHSA-aaaa-bbbb-cccc","database_specific":{"severity":"high"}}' ;;
	/v1/vulns/GHSA-alias-dddd-eeee) echo '{"id":"GHSA-alias-dddd-eeee","aliases":["RUSTSEC-2026-0173"],"database_specific":{"severity":"TERRIBLE"}}' ;;
	/v1/vulns/GO-2026-0001) echo '{"id":"GO-2026-0001","aliases":"pas une liste"}' ;;
	/v1/vulns/RUSTSEC-2026-0387) echo '{"id":"RUSTSEC-2026-0387","database_specific":{"severity":7}}' ;;
	*) exit 22 ;;
	esac
fi
EOF
chmod +x "$w/osv.sh"
export SHH_OSV_COMMANDE="$w/osv.sh" SHH_DEPENDANCES_MAINTENANT=1800000000
verifier() { # <mode> : section dans $w/<mode>.json
	echo "$1" >"$w/mode"
	: >"$w/details"
	dependances_verifier "$d" "$c" >"$w/$1.json"
	jq -e . "$w/$1.json" >/dev/null || ko "$1 : sortie non JSON ($(head -c 200 "$w/$1.json"))"
}

# 2. Aucune faille.
verifier vert
jq -e --arg c "$c" '.lu == true and .commit == $c and .date_controle == 1800000000 and .failles == [] and
	(.ecosystemes | map("\(.nom)=\(.paquets)/\(.failles)/\(.toutes)") | join(" ")) == "go=5/0/true npm=3/0/false crates=2/0/true"' \
	"$w/vert.json" >/dev/null || ko "vert : $(cat "$w/vert.json")"
# Requête : seulement des noms, des versions et des écosystèmes ; Go sans « v ».
jq -e '(.queries | length) == 10 and all(.queries[]; (keys == ["package", "version"]) and (.package | keys) == ["ecosystem", "name"])
	and any(.queries[]; .package == {name: "stdlib", ecosystem: "Go"} and .version == "1.27.4")
	and any(.queries[]; .package.name == "golang.org/x/net" and .version == "0.30.0")
	and any(.queries[]; .package == {name: "@scope/outil", ecosystem: "npm"})
	and any(.queries[]; .package == {name: "serde", ecosystem: "crates.io"})
	and all(.queries[]; .package.name != "vite" and .package.name != "shhdrop-engine")' "$w/requete" >/dev/null ||
	ko "requête : $(cat "$w/requete")"

# 3. Failles : par écosystème, gravité, exception (avis ou alias), identifiant piégé écarté.
printf 'RUSTSEC-2026-0387 2026-12-11 essai\n# commentaire\nRUSTSEC-2026-0173 2027-01-05 alias\nmauvaise ligne\n' >"$w/exceptions"
export SHH_OSV_EXCEPTIONS=$w/exceptions
verifier failles
f=$w/failles.json
jq -e '.lu and (.failles | length) == 4
	and (.ecosystemes | map("\(.nom)=\(.failles)") | join(" ")) == "go=1 npm=1 crates=2"' "$f" >/dev/null || ko "failles : $(cat "$f")"
jq -e 'any(.failles[]; . == {eco: "crates", paquet: "crypto-bigint", version: "0.5.5", avis: "RUSTSEC-2026-0387", gravite: "", accepte_jusqua: 1796947200})' "$f" >/dev/null ||
	ko "failles : exception de RUSTSEC-2026-0387 ($(jq -c '.failles' "$f"))"
jq -e 'any(.failles[]; .avis == "GHSA-alias-dddd-eeee" and .accepte_jusqua == 1799107200 and .gravite == "")' "$f" >/dev/null ||
	ko "failles : exception par alias, gravité inconnue écartée"
jq -e 'any(.failles[]; .avis == "GHSA-aaaa-bbbb-cccc" and .gravite == "HIGH" and .accepte_jusqua == 0 and .paquet == "pdfjs-dist")' "$f" >/dev/null ||
	ko "failles : gravité HIGH"
jq -e 'any(.failles[]; .avis == "GO-2026-0001" and .gravite == "" and .version == "v0.30.0")' "$f" >/dev/null || ko "failles : avis Go (alias mal formés ignorés)"
grep -q 'script' "$f" && ko "failles : identifiant piégé gardé"
[ "$(sort -u "$w/details" | wc -l)" = 4 ] || ko "détails : $(cat "$w/details")"

# 4. Pannes : jamais de faille inventée, « lu »: false.
export SHH_OSV_DELAI=2
for m in compte enorme lent panne pas-json avis-panne avis-autre avis-lent; do
	debut=$(date +%s)
	verifier "$m"
	jq -e --arg c "$c" '.lu == false and .failles == [] and .ecosystemes == [] and .commit == $c and .date_controle == 0' "$w/$m.json" >/dev/null ||
		ko "$m : $(head -c 300 "$w/$m.json")"
	[ $(($(date +%s) - debut)) -le 4 ] || ko "$m : délai non respecté"
done
unset SHH_OSV_DELAI
# Budget des détails épuisé : contrôle entier non lu (une exception par alias serait manquée).
SHH_OSV_BUDGET=-1 verifier failles
jq -e '.lu == false and .failles == []' "$w/failles.json" >/dev/null || ko "budget : $(cat "$w/failles.json")"
verifier failles
# Commit invalide : rien n'est demandé.
: >"$w/requete"
dependances_verifier "$d" "pas-un-commit" >"$w/commit.json"
jq -e '.lu == false and .commit == ""' "$w/commit.json" >/dev/null || ko "commit invalide : $(cat "$w/commit.json")"
[ ! -s "$w/requete" ] || ko "commit invalide : requête envoyée"

# 4 bis. Essai raté après un contrôle réussi de la même version : failles gardées, « lu »: false ;
# autre version ou rien de réussi avant : la section ratée telle quelle.
ok_prec=$(cat "$w/failles.json")
rate=$(cat "$w/panne.json")
fus=$(dependances_fusionner "$ok_prec" "$rate")
jq -e --argjson r "$rate" '.lu == false and .ecrit == $r.ecrit and .date_controle == 1800000000 and (.failles | length) == 4' <<<"$fus" >/dev/null ||
	ko "fusion : $fus"
autre=$(jq -c '.commit = ("f" * 40)' <<<"$ok_prec")
[ "$(dependances_fusionner "$autre" "$rate")" = "$(jq -c . <<<"$rate")" ] || ko "fusion : autre version gardée"
[ "$(dependances_fusionner "" "$rate")" = "$(jq -c . <<<"$rate")" ] || ko "fusion : sans précédent"
[ "$(dependances_fusionner 'abîmé' "$rate")" = "$(jq -c . <<<"$rate")" ] || ko "fusion : précédent abîmé"
[ "$(dependances_fusionner "$rate" "$ok_prec")" = "$(jq -c . <<<"$ok_prec")" ] || ko "fusion : contrôle réussi remplacé"

# 4 bis. Un fichier de dépendances absent du commit : contrôle non fait, jamais « rien à signaler ».
echo vert >"$w/mode"
for f in web/package-lock.json engine/Cargo.lock "server/go.mod deploy/shhcheck/go.mod deploy/caddy/go.mod"; do
	# shellcheck disable=SC2086 # liste de fichiers
	git -C "$d" rm -q --cached $f
	git -C "$d" -c user.name=t -c user.email=t@exemple.test -c commit.gpgsign=false commit -qm "sans $f"
	[ "$(dependances_verifier "$d" "$(git -C "$d" rev-parse HEAD)" | jq .lu)" = false ] || ko "sans $f : contrôle dit réussi"
	git -C "$d" reset -q "$c"
done

# 5. Exceptions identiques à engine/.cargo/audit.toml.
a=$(grep -oE '"RUSTSEC-[0-9]{4}-[0-9]{4}"' "$here/../engine/.cargo/audit.toml" | tr -d '"' | sort)
b=$(grep -v '^#' "$here/osv-exceptions.txt" | awk 'NF {print $1}' | sort)
[ -n "$a" ] && [ "$a" = "$b" ] || ko "osv-exceptions.txt et engine/.cargo/audit.toml diffèrent :"$'\n'"$a"$'\n---\n'"$b"
mois=(janvier février mars avril mai juin juillet août septembre octobre novembre décembre)
while read -r _ jour _; do
	date -u -d "$jour" +%s >/dev/null 2>&1 && [[ $jour =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || ko "osv-exceptions.txt : date « $jour »"
	IFS=- read -r an mm jj <<<"$jour"
	grep -qE "^ *# .*$((10#$jj)) ${mois[10#$mm - 1]} $an" "$here/../engine/.cargo/audit.toml" || ko "osv-exceptions.txt : date $jour absente d'audit.toml"
done < <(grep -v '^#' "$here/osv-exceptions.txt" | awk 'NF')

# 6. Fichier d'état : atomique, 0644, sections gardées, objet invalide refusé.
export SHH_ENTRETIEN_DIR=$w/etat
umask 077
entretien_ecrire dependances "$(cat "$w/failles.json")" || ko "écriture : code"
entretien_ecrire systeme '{"ecrit":1,"maj":0,"maj_securite":0,"redemarrage":false,"retard":0}' || ko "écriture systeme : code"
[ "$(stat -c %a "$w/etat")" = 755 ] && [ "$(stat -c %a "$w/etat/entretien.json")" = 644 ] || ko "droits : $(stat -c %a "$w/etat" "$w/etat/entretien.json")"
jq -e '.v == 1 and .systeme.ecrit == 1 and (.dependances.failles | length) == 4' "$w/etat/entretien.json" >/dev/null || ko "sections : $(cat "$w/etat/entretien.json")"
avant=$(cat "$w/etat/entretien.json")
if entretien_ecrire systeme 'pas du json' 2>/dev/null; then ko "objet invalide accepté"; fi
if entretien_ecrire systeme '[1]' 2>/dev/null; then ko "tableau accepté"; fi
if entretien_ecrire inconnue '{}' 2>/dev/null; then ko "section inconnue acceptée"; fi
if entretien_ecrire systeme "{\"x\":\"$(head -c 70000 /dev/zero | tr '\0' a)\"}" 2>/dev/null; then ko "fichier trop gros accepté"; fi
[ "$(cat "$w/etat/entretien.json")" = "$avant" ] || ko "fichier changé par un refus"
[ -z "$(find "$w/etat" -name '.entretien.*')" ] || ko "fichier temporaire laissé"
# Fichier abîmé : repris de zéro, sans échouer.
echo 'abîmé' >"$w/etat/entretien.json"
entretien_ecrire systeme '{"ecrit":2,"maj":0,"maj_securite":0,"redemarrage":false,"retard":0}' || ko "reprise : code"
jq -e '. == {v: 1, systeme: {ecrit: 2, maj: 0, maj_securite: 0, redemarrage: false, retard: 0}}' "$w/etat/entretien.json" >/dev/null ||
	ko "reprise : $(cat "$w/etat/entretien.json")"
# Mise en service notée (commun.sh) : valeurs mal formées ignorées.
noter_deploiement true false false 1.4.2 "$c"
jq -e --arg c "$c" '.deploiement | .reussi and (.retour_arriere | not) and .version == "1.4.2" and .commit == $c' "$w/etat/entretien.json" >/dev/null ||
	ko "noter_deploiement : $(jq -c .deploiement "$w/etat/entretien.json")"
noter_deploiement true false false '1.4.2"' "$c"
noter_deploiement oui false false 1.4.2 "$c"
jq -e '.deploiement.version == "1.4.2"' "$w/etat/entretien.json" >/dev/null || ko "noter_deploiement : valeur piégée écrite"

[ "$echec" = 0 ] && printf 'test-dependances : ok\n'
exit "$echec"
