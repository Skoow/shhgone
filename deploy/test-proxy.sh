#!/usr/bin/env bash
# Test du proxy : le Caddyfile de production devant le vrai serveur Go, sur la boucle locale.
#
# Ce qui est prouvé (spec §28.7, §30, §36) :
#   1. « caddy validate » et « caddy fmt --diff » sur deploy/Caddyfile ;
#   2. X-Shh-Client-IP envoyé par le client est REMPLACÉ par l'adresse du pair TCP, et rien
#      d'autre ne porte l'adresse ni ne décrit le navigateur vers le serveur (des Sec-Fetch-*, seul
#      Sec-Fetch-Site passe : il dit seulement si la requête vient d'un autre site) ;
#   3. /api fonctionne à travers Caddy avec SHH_BEHIND_PROXY=1, et la limite de débit ne se
#      contourne pas en changeant l'en-tête ;
#   4. les en-têtes du serveur Go arrivent une seule fois, les octets ne changent pas ; aucune
#      réponse, même fabriquée par Caddy (308, 413, 502), ne porte « Server » ni « Via » ;
#   5. TLS 1.3, échange de clés X25519MLKEM768, redirection HTTP vers HTTPS ; www.<nom> : 308
#      vers le site (chemin et requête gardés), rien d'autre servi, mêmes réglages TLS ; HTTP/3 annoncé
#      (Alt-Svc) et écouté en UDP (la requête HTTP/3 elle-même n'est pas faite), 0-RTT refusé
#      dans la configuration adaptée (« allow_0rtt »:false ; aucune requête 0-RTT n'est faite) ;
#   6. aucune adresse de client dans ce que Caddy et le serveur écrivent (fichiers, sorties) ;
#   7. messagerie (SHH_COMPTES=1) : Caddy garde l'en-tête Origin et laisse passer la
#      mise à niveau WebSocket ; un WebSocket de /api/boxes/ws, ouvert depuis l'adresse repère
#      du client (couverte par la section 6), reste ouvert WS_GARDE secondes (75 par défaut,
#      au-delà de « idle 1m ») avec les pings du serveur, puis répond encore ; une origine
#      étrangère reçoit 403 à travers Caddy (deploy/shhcheck/boitesws_test.go, go test) ;
#   8. barrière de préproduction (SHH_PREPROD=1) : deploy/test-preprod.sh, lancé à la fin.
#
# Ce qui n'est PAS prouvé ici : Docker (pilote de journal, réseau), journald, le vrai
# certificat Let's Encrypt, un envoi complet de fichier à travers Caddy (voir README), un
# WebSocket par HTTP/2 (désactivé en production, contrôlé par test-preprod.sh) ; par défaut, un
# WebSocket au-delà de la première coupure possible de Caddy, à 5 min (« read_body 5m ») :
# WS_GARDE=660 pour l'essai long (README §9).
#
# Seules différences avec la production : deux lignes ajoutées au Caddyfile (certificat de
# l'autorité interne de Caddy, non installée dans le système), et les ports, par variables.
#
# Usage : deploy/test-proxy.sh
#   CADDY=…        binaire caddy (défaut : celui du PATH), 2.10 ou plus
#   SHHDROP_BIN=…  binaire du serveur (défaut : construit depuis server/)
#   SHHCHECK_BIN=… binaire shhcheck (défaut : construit depuis deploy/shhcheck/)
#   STATIC_DIR=…   site construit (défaut : web/dist, qui doit exister)
#   PORT_BASE=…    premier de 6 ports locaux libres (défaut : 18400)
#   KEEP=1         garde le dossier de travail après le test
#   WS_GARDE=…     secondes de garde du WebSocket de la messagerie (défaut : 75)
# Go (la chaîne de deploy/shhcheck/go.mod) doit être dans le PATH : l'essai du WebSocket est un go test.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
repo=$(dirname "$here")
caddy=${CADDY:-caddy}
static=${STATIC_DIR:-$repo/web/dist}
base=${PORT_BASE:-18400}
p_go=$base p_echo=$((base + 1))
p_http=$((base + 2)) p_https=$((base + 3))
p_http_e=$((base + 4)) p_https_e=$((base + 5))

name=shhdrop.test          # nom du site pour le test (aucune requête DNS : --resolve)
client=127.83.71.9         # adresse source du client de test : repère cherché dans les écrits
client2=127.83.71.10       # autre client, pour la limite de débit
spoof=198.51.100.77        # adresse que le client tente de faire croire

fails=0
ok() { printf 'ok    %s\n' "$1"; }
ko() {
	printf 'ÉCHEC %s\n' "$1"
	fails=$((fails + 1))
}
check() { # check <description> <commande…>
	local d=$1
	shift
	if "$@" >/dev/null 2>&1; then ok "$d"; else ko "$d"; fi
}
die() {
	printf 'erreur: %s\n' "$1" >&2
	exit 2
}

command -v "$caddy" >/dev/null || die "caddy introuvable (CADDY=…)"
command -v curl >/dev/null || die "curl introuvable"
[ -f "$static/index.html" ] || die "site absent : $static (cd web && npm ci --ignore-scripts && npm run build)"

work=$(mktemp -d "${TMPDIR:-/tmp}/shh-proxy.XXXXXX")
srv=$work/serveur # tout ce que Caddy et le serveur Go écrivent : fouillé à la fin
cli=$work/client  # réponses reçues par le client de test : non fouillé
mkdir -p "$srv/data" "$srv/caddy-a" "$srv/caddy-b" "$srv/xdg-config" "$srv/home" "$cli" "$work/echo" "$work/bin"
pids=()
cleanup() {
	for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
	wait 2>/dev/null || true
	if [ "${KEEP:-0}" = 1 ]; then echo "dossier gardé : $work"; else rm -rf "$work"; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP PIPE

# Caddy écoute avec SO_REUSEPORT : un port déjà pris par un autre Caddy ne ferait pas
# échouer le démarrage, les connexions seraient réparties entre les deux. Refus net.
for port in $(seq "$base" $((base + 5))); do
	if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then die "port $port déjà pris (PORT_BASE=…)"; fi
done

# --- 1. Fichier de production : validation et mise en forme -------------------------------
echo "caddy : $("$caddy" version)"
check "caddy validate (Caddyfile de production)" \
	env SHH_DOMAIN=$name "$caddy" validate --config "$here/Caddyfile" --adapter caddyfile
check "caddy fmt --diff : aucune différence" "$caddy" fmt --diff "$here/Caddyfile"
check "SHH_DOMAIN vide : configuration refusée" \
	bash -c "! SHH_DOMAIN= '$caddy' validate --config '$here/Caddyfile' --adapter caddyfile"
# Structure : seuls ces gestionnaires. Tout autre (encode, templates, rewrite, file_server,
# metrics…) changerait des octets ou ouvrirait une surface que la spec exclut (§28.7, §35.1).
handlers=$(SHH_DOMAIN=$name "$caddy" adapt --config "$here/Caddyfile" --adapter caddyfile 2>/dev/null |
	grep -o '"handler":"[a-z_]*"' | sort -u | tr '\n' ' ')
check "gestionnaires du Caddyfile : headers, request_body, reverse_proxy, static_response, subroute ($handlers)" \
	test "$handlers" = '"handler":"headers" "handler":"request_body" "handler":"reverse_proxy" "handler":"static_response" "handler":"subroute" '
# WebSocket (§36 S2) : aucun en-tête retiré vers l'amont n'est Origin ni un en-tête
# de la mise à niveau WebSocket (le serveur Go refuse un WebSocket sans Origin exact : 403).
deleted=$(SHH_DOMAIN=$name "$caddy" adapt --config "$here/Caddyfile" --adapter caddyfile 2>/dev/null |
	grep -o '"delete":\[[^]]*\]' | tr '\n' ' ')
check "en-têtes retirés vers l'amont lus dans la configuration ($deleted)" grep -q 'User-Agent' <<<"$deleted"
check "Caddyfile : ni Origin, ni Upgrade, Connection, Sec-WebSocket-* parmi les en-têtes retirés" \
	bash -c "! grep -qiE '\"(origin|upgrade|connection|sec-websocket-[a-z]*)\"' <<<'$deleted'"

# --- Caddyfile de test : production + 2 lignes --------------------------------------------
sed -e 's/^\tadmin off$/&\n\tskip_install_trust/' \
	-e 's/^\ttls {$/&\n\t\tissuer internal/' "$here/Caddyfile" >"$work/Caddyfile"
added=$(diff "$here/Caddyfile" "$work/Caddyfile" | grep -c '^>' || true)
removed=$(diff "$here/Caddyfile" "$work/Caddyfile" | grep -c '^<' || true)
[ "$added" = 2 ] && [ "$removed" = 0 ] || die "le Caddyfile de test doit être celui de production plus 2 lignes"

# --- Binaires -------------------------------------------------------------------------------
shhdrop=${SHHDROP_BIN:-}
if [ -z "$shhdrop" ]; then
	shhdrop=$work/bin/shhdrop
	(cd "$repo/server" && CGO_ENABLED=0 go build -trimpath -o "$shhdrop" ./cmd/shhdrop)
fi
shhcheck=${SHHCHECK_BIN:-}
if [ -z "$shhcheck" ]; then
	shhcheck=$work/bin/shhcheck
	(cd "$here/shhcheck" && CGO_ENABLED=0 go build -trimpath -o "$shhcheck" .)
fi

# --- Démarrage ------------------------------------------------------------------------------
# Serveur Go, comme en production : derrière le proxy, échec fermé.
# Compte et messagerie ouverts (SHH_COMPTES=1) : SHH_ORIGIN est l'origine publique, telle que la
# voit le client ; clé du serveur tirée pour ce test.
head -c 32 /dev/urandom >"$work/cle-comptes"
chmod 0400 "$work/cle-comptes"
env -i PATH="$PATH" SHH_DATA_DIR="$srv/data" SHH_STATIC_DIR="$static" SHH_LISTEN="127.0.0.1:$p_go" \
	SHH_BEHIND_PROXY=1 SHH_STORAGE_MAX=4294967296 SHH_ORIGIN="https://$name:$p_https" \
	SHH_COMPTES=1 SHH_COMPTES_CLE_FILE="$work/cle-comptes" \
	"$shhdrop" serve >"$srv/shhdrop.stdout" 2>"$srv/shhdrop.stderr" &
pids+=($!)

# Amont « écho » : rend les en-têtes qu'il reçoit (pour voir ce que Caddy transmet).
# shellcheck disable=SC2016 # gabarit de Caddy, pas des variables du shell
printf '{{range $k, $v := .Req.Header}}{{$k}}:{{range $v}} [{{.}}]{{end}}\n{{end}}' >"$work/echo/echo.txt"
cat >"$work/echo.Caddyfile" <<EOF
{
	admin off
	persist_config off
	auto_https off
	log default {
		output discard
	}
}
http://:$p_echo {
	bind 127.0.0.1
	root * $work/echo
	method * GET
	rewrite * /echo.txt
	templates
	file_server
}
EOF
# GODEBUG du conteneur caddy (compose.yaml), une seule ligne attendue.
godebug=$(sed -n 's/^      GODEBUG: //p' "$here/compose.yaml")
[ "$(printf '%s\n' "$godebug" | wc -l)" = 1 ] && [ -n "$godebug" ] || die "GODEBUG de caddy illisible dans compose.yaml"
caddy_env=(env -i PATH="$PATH" HOME="$srv/home" XDG_CONFIG_HOME="$srv/xdg-config" GODEBUG="$godebug")
"${caddy_env[@]}" XDG_DATA_HOME="$work/echo-data" "$caddy" run --config "$work/echo.Caddyfile" --adapter caddyfile >"$work/echo.out" 2>&1 &
pids+=($!)

# Caddy A devant le serveur Go ; Caddy B (même fichier) devant l'écho. Un dossier de données
# chacun : chacun crée sa propre autorité interne.
"${caddy_env[@]}" XDG_DATA_HOME="$srv/caddy-a" SHH_DOMAIN=$name SHH_UPSTREAM="127.0.0.1:$p_go" SHH_HTTP_PORT="$p_http" SHH_HTTPS_PORT="$p_https" \
	"$caddy" run --config "$work/Caddyfile" --adapter caddyfile >"$srv/caddy-a.stdout" 2>"$srv/caddy-a.stderr" &
pids+=($!)
"${caddy_env[@]}" XDG_DATA_HOME="$srv/caddy-b" SHH_DOMAIN=$name SHH_UPSTREAM="127.0.0.1:$p_echo" SHH_HTTP_PORT="$p_http_e" SHH_HTTPS_PORT="$p_https_e" \
	"$caddy" run --config "$work/Caddyfile" --adapter caddyfile >"$srv/caddy-b.stdout" 2>"$srv/caddy-b.stderr" &
pids+=($!)

ca_a=$srv/caddy-a/caddy/pki/authorities/local/root.crt
ca_b=$srv/caddy-b/caddy/pki/authorities/local/root.crt
ca=$cli/autorites.pem # les deux autorités internes du test
# c : client de test, à travers Caddy (TLS vérifié contre l'autorité interne du test).
c() { curl -sS --noproxy '*' --max-time 20 --cacert "$ca" --interface "$client" \
	--resolve "$name:$p_https:127.0.0.1" --resolve "$name:$p_https_e:127.0.0.1" "$@"; }
# d : accès direct au serveur Go, sans Caddy (témoin).
d() { curl -sS --noproxy '*' --max-time 20 "$@"; }
A=https://$name:$p_https
E=https://$name:$p_https_e
G=http://127.0.0.1:$p_go

ready=0
for _ in $(seq 1 100); do
	if [ -s "$ca_a" ] && [ -s "$ca_b" ] && cat "$ca_a" "$ca_b" >"$ca" &&
		c -o /dev/null "$A/" 2>/dev/null && c -o /dev/null "$E/" 2>/dev/null; then
		ready=1
		break
	fi
	sleep 0.2
done
[ "$ready" = 1 ] || {
	cat "$srv"/*.stderr >&2 || true
	die "démarrage raté (ports $base à $((base + 5)) libres ?)"
}

# --- 2. Ce que Caddy transmet au serveur (amont écho) --------------------------------------
hostile=(-H "X-Shh-Client-IP: $spoof" -H "X-Shh-Client-IP: 203.0.113.5" -H "X-Forwarded-For: $spoof"
	-H "X-Forwarded-Host: evil.example" -H "X-Forwarded-Proto: http" -H "Forwarded: for=$spoof"
	-H "X-Real-IP: $spoof" -H "Via: 1.1 $spoof" -H "User-Agent: UA-REPERE" -H "Referer: https://ref.example/REPERE"
	-H "Accept-Language: fr-REPERE" -H "Cookie: c=REPERE" -H 'Sec-CH-UA: "REPERE"' -H "Sec-CH-UA-Platform: REPERE"
	-H "Sec-Fetch-Site: cross-site" -H "Sec-Fetch-Mode: REPERE" -H "Sec-Fetch-Dest: REPERE" -H "Sec-Fetch-User: REPERE"
	-H "Sec-Fetch-Storage-Access: REPERE" -H "DNT: 1" -H "Sec-GPC: 1" -H "Priority: u=1" -H "Accept-Encoding: br, gzip"
	-H "Origin: https://$name")
for proto in --http1.1 --http2; do
	out=$cli/echo$proto.txt
	check "$proto écho : l'amont répond" test "$(c $proto "${hostile[@]}" -o "$out" -w '%{http_code}' "$E/api/x")" = 200
	check "$proto écho : la liste des en-têtes reçus n'est pas vide" grep -qi '^Accept:' "$out"
	check "$proto écho : X-Shh-Client-IP vaut exactement [$client], une seule valeur" \
		grep -qixF "X-Shh-Client-Ip: [$client]" "$out"
	check "$proto écho : aucune adresse usurpée ($spoof, 203.0.113.5)" \
		bash -c "! grep -qE '198\.51\.100\.77|203\.0\.113\.5' '$out'"
	check "$proto écho : ni X-Forwarded-*, Forwarded, X-Real-IP, Via" \
		bash -c "! grep -qiE '^(X-Forwarded-[a-z]+|Forwarded|X-Real-Ip|Via):' '$out'"
	check "$proto écho : ni User-Agent du client, Referer, Accept-Language, Cookie, Sec-CH-UA*, Sec-Fetch-* (hors Site), DNT, Sec-GPC, Priority" \
		bash -c "! grep -qiE 'REPERE|^(Referer|Accept-Language|Cookie|Sec-Ch-Ua[a-z-]*|Sec-Fetch-(Mode|Dest|User|Storage-Access)|Dnt|Sec-Gpc|Priority):' '$out'"
	check "$proto écho : Sec-Fetch-Site transmis tel quel, seul des Sec-Fetch-* (refus intersite du serveur)" \
		bash -c "grep -qixF 'Sec-Fetch-Site: [cross-site]' '$out' && test \"\$(grep -ciE '^Sec-Fetch-' '$out')\" = 1"
	check "$proto écho : Accept-Encoding transmis tel quel" grep -qixF "Accept-Encoding: [br, gzip]" "$out"
	check "$proto écho : Origin transmis tel quel (WebSocket de la messagerie, §36 S2)" grep -qixF "Origin: [https://$name]" "$out"
done
c --http1.1 -o "$cli/echo-noae.txt" "$E/"
check "écho sans Accept-Encoding : la liste des en-têtes reçus n'est pas vide" grep -qi '^Accept:' "$cli/echo-noae.txt"
check "écho : sans Accept-Encoding du client, Caddy n'en ajoute pas" \
	bash -c "! grep -qi '^Accept-Encoding:' '$cli/echo-noae.txt'"
echo "--- en-têtes reçus par l'amont (requête hostile, HTTP/2) :"
sed 's/^/    /' "$cli/echo--http2.txt"

# --- 3. /api de bout en bout, serveur Go réel, SHH_BEHIND_PROXY=1 --------------------------
code() { "$@" -o /dev/null -w '%{http_code}'; }
check "témoin : direct, sans X-Shh-Client-IP → 500 (échec fermé)" \
	test "$(code d "$G/api/captcha")" = 500
check "témoin : direct, X-Shh-Client-IP invalide → 500" \
	test "$(code d -H 'X-Shh-Client-IP: pas-une-adresse' "$G/api/captcha")" = 500
check "via Caddy : GET /api/captcha → 200" test "$(code c "$A/api/captcha")" = 200
check "via Caddy : X-Shh-Client-IP invalide envoyé par le client → 200 (remplacé)" \
	test "$(code c -H 'X-Shh-Client-IP: pas-une-adresse' "$A/api/captcha")" = 200
check "via Caddy : deux X-Shh-Client-IP envoyés par le client → 200 (remplacés par un seul)" \
	test "$(code c -H "X-Shh-Client-IP: $spoof" -H 'X-Shh-Client-IP: 203.0.113.5' "$A/api/captcha")" = 200
c -o "$cli/captcha.json" "$A/api/captcha"
check "via Caddy : /api/captcha rend du JSON" grep -q '^{.*}$' "$cli/captcha.json"
check "via Caddy : POST /api/account/signup/begin, corps invalide → 400 du serveur Go" \
	test "$(code c -X POST -H 'Content-Type: application/json' -d '{}' "$A/api/account/signup/begin")" = 400
check "via Caddy : /healthz → 404 (réservé à la boucle locale sans proxy)" test "$(code c "$A/healthz")" = 404
check "direct : shhcheck health → ok" "$shhcheck" health "127.0.0.1:$p_go"
head -c 4195376 /dev/zero >"$cli/segment.bin"
head -c 6291456 /dev/zero >"$cli/trop.bin"
seg=$(code c -X PUT --data-binary "@$cli/segment.bin" "$A/api/boxes/files/segments/0")
check "via Caddy : PUT d'un segment entier (4 195 376 octets) sans jeton → refus du serveur Go, pas 413 (reçu $seg)" \
	bash -c "[ '$seg' != 413 ] && [ '$seg' -ge 400 ] && [ '$seg' -lt 500 ]"
check "via Caddy : PUT de 6 Mio → 413" \
	test "$(c -X PUT --data-binary "@$cli/trop.bin" -D "$cli/h-413" -o "$cli/b-413" -w '%{http_code}' "$A/api/boxes/files/segments/0")" = 413
check "413 de Caddy : ni Server, ni Via, corps vide" bash -c "! grep -qiE '^(server|via):' '$cli/h-413' && test ! -s '$cli/b-413'"
check "413 de Caddy : CSP, X-Frame-Options, nosniff, HSTS" bash -c "grep -qi '^content-security-policy: default-src .none.' '$cli/h-413' && grep -qi '^x-frame-options: deny' '$cli/h-413' && grep -qi '^x-content-type-options: nosniff' '$cli/h-413' && grep -qi '^strict-transport-security:' '$cli/h-413'"
# En-têtes trop grands (audit du 12 décembre) : Caddy coupe lui-même la requête (aucune réponse,
# code 000), ou net/http la refuse (431, ou 502 de Caddy si la connexion est fermée tôt) ; une
# réponse, s'il y en a une, porte les en-têtes stricts, une seule fois.
grand=$(head -c 22000 /dev/zero | tr '\0' a)
grandc=$(c -H "X-Grand: $grand" -D "$cli/h-431" -o /dev/null -w '%{http_code}' "$A/" || true)
check "via Caddy : en-têtes de 22 000 octets → coupée, 431 ou 502 (reçu $grandc), en-têtes stricts si réponse" bash -c "
	case '$grandc' in
	000) exit 0 ;;
	431|502) for h in content-security-policy x-frame-options x-content-type-options strict-transport-security referrer-policy; do [ \$(grep -ci \"^\$h:\" '$cli/h-431') = 1 ] || exit 1; done ;;
	*) exit 1 ;;
	esac"

# Limite de débit (6 000 requêtes par minute pour une adresse IPv4, D42-120, fenêtre fixe) :
# 12 200 requêtes d'un même client, 20 connexions à la fois, qui change X-Shh-Client-IP à chaque
# fois ; sur deux fenêtres au plus, l'une en reçoit plus de 6 000. Si l'en-tête du client passait,
# aucune ne serait refusée.
for k in $(seq 1 20); do
	awk -v k="$k" -v u="$A/api/account" -v ca="$ca" -v ip="$client2" -v r="$name:$p_https:127.0.0.1" 'BEGIN {
		for (i = 1; i <= 610; i++) {
			if (i > 1) print "next"
			printf "url = \"%s\"\ncacert = \"%s\"\ninterface = \"%s\"\nresolve = \"%s\"\nnoproxy = \"*\"\nmax-time = 20\n", u, ca, ip, r
			printf "header = \"X-Shh-Client-IP: 2001:db8:%x:%x::1\"\noutput = \"/dev/null\"\nwrite-out = \"%%{http_code}\\n\"\n", k, i
		}
	}' >"$cli/debit-$k"
done
seq 1 20 | xargs -P 20 -I{} curl -sS -K "$cli/debit-{}" >"$cli/codes-debit" || true
limited=$(grep -c '^429$' "$cli/codes-debit" || true)
check "limite de débit : 12 200 requêtes avec 12 200 X-Shh-Client-IP différents → des 429 ($limited reçus)" test "$limited" -ge 1

# --- 4. En-têtes de réponse et octets ---------------------------------------------------------
asset=$(cd "$static" && find assets -name '*.js' | sort | sed -n 1p)
[ -n "$asset" ] || die "aucun fichier .js dans $static/assets"
# Alt-Svc (annonce HTTP/3, posée par Caddy seul) : hors comparaison, vérifié à part ci-dessous.
hdrs() { tr -d '\r' <"$1" | tail -n +2 | grep -v -i -e '^date:' -e '^alt-svc:' | grep -v '^$' | tr '[:upper:]' '[:lower:]' | sort; }
for path in / "/$asset" /api/captcha /x.js; do
	n=$(printf '%s' "$path" | tr -c 'a-zA-Z0-9' _)
	d --http1.1 -H "X-Shh-Client-IP: $client" -H 'Accept-Encoding: br' -D "$cli/h-direct$n" -o /dev/null "$G$path"
	c --http1.1 -H 'Accept-Encoding: br' -D "$cli/h-caddy$n" -o /dev/null "$A$path"
	if [ "$path" = /api/captcha ]; then # corps aléatoire : la longueur peut varier
		check "$path : mêmes en-têtes qu'en direct (hors Date, Content-Length)" \
			diff <(hdrs "$cli/h-direct$n" | grep -v '^content-length:') <(hdrs "$cli/h-caddy$n" | grep -v '^content-length:')
	else
		check "$path : en-têtes identiques à ceux du serveur Go (hors Date)" \
			diff <(hdrs "$cli/h-direct$n") <(hdrs "$cli/h-caddy$n")
	fi
	for h in content-security-policy strict-transport-security referrer-policy x-content-type-options \
		permissions-policy cross-origin-opener-policy cross-origin-resource-policy cache-control; do
		got=$(hdrs "$cli/h-caddy$n" | grep -c "^$h:" || true)
		[ "$got" = 1 ] || ko "$path : $h présent $got fois (attendu : 1)"
	done
	check "$path : ni Server, ni Via" bash -c "! grep -qiE '^(server|via):' '$cli/h-caddy$n'"
	# HTTP/3 : un seul Alt-Svc, qui annonce h3 sur le port HTTPS et rien d'autre.
	check "$path : Alt-Svc annonce h3 sur le port $p_https, une fois" \
		test "$(tr -d '\r' <"$cli/h-caddy$n" | grep -i '^alt-svc:')" = "Alt-Svc: h3=\":$p_https\"; ma=2592000"
done
ok "8 en-têtes de sécurité présents une seule fois sur /, /$asset, /api/captcha, /x.js (sauf ÉCHEC ci-dessus)"

for enc in br gzip identity; do
	for path in / "/$asset"; do
		a=$(d -H "X-Shh-Client-IP: $client" -H "Accept-Encoding: $enc" "$G$path" | sha256sum)
		b=$(c -H "Accept-Encoding: $enc" "$A$path" | sha256sum)
		check "$path ($enc) : octets identiques en direct et via Caddy" test "$a" = "$b"
	done
done
# Tous les fichiers du site, avec « Accept-Encoding: gzip, br » : même encodage et mêmes
# octets qu'en direct (un « encode » dans Caddy compresserait ceux que le build n'a pas compressés).
nfiles=0
ndiff=0
while IFS= read -r f; do
	nfiles=$((nfiles + 1))
	a=$(d -H "X-Shh-Client-IP: $client" -H 'Accept-Encoding: gzip, br' -w '%header{content-encoding}' "$G/$f" | sha256sum)
	b=$(c -H 'Accept-Encoding: gzip, br' -w '%header{content-encoding}' "$A/$f" | sha256sum)
	[ "$a" = "$b" ] || {
		ndiff=$((ndiff + 1))
		ko "/$f : réponse différente en direct et via Caddy"
	}
done < <(cd "$static" && find . -type f ! -name '*.br' ! -name '*.gz' | sed 's|^\./||' | sort)
check "$nfiles fichiers du site : encodage et octets identiques en direct et via Caddy" test "$ndiff" = 0
a=$(c "$A/$asset" | sha256sum | cut -d' ' -f1)
b=$(sha256sum <"$static/$asset" | cut -d' ' -f1)
check "/$asset sans Accept-Encoding : octets du fichier de dist" test "$a" = "$b"

# --- 5. TLS ---------------------------------------------------------------------------------
tlsout=$(SSL_CERT_FILE=$ca "$shhcheck" tls "127.0.0.1:$p_https" "$name" 2>&1) || true
check "TLS 1.3 avec X25519MLKEM768 seul proposé (spec §30) : « $tlsout »" test "$tlsout" = "TLS 1.3, X25519MLKEM768"
# tls12_refuse <nom> : refus du serveur (alerte de version, code 35 de curl), pas une autre panne.
tls12_refuse() {
	local r=0
	curl -sS --noproxy '*' --max-time 10 --cacert "$ca" --tls-max 1.2 --resolve "$1:$p_https:127.0.0.1" \
		-o /dev/null "https://$1:$p_https/" 2>"$cli/tls12" || r=$?
	[ "$r" = 35 ] && grep -qi 'protocol version' "$cli/tls12"
}
check "TLS 1.2 refusé" tls12_refuse "$name"
loc=$(curl -sS --noproxy '*' --max-time 10 --interface "$client" -o /dev/null -w '%{http_code} %{redirect_url}' \
	-H "Host: $name" "http://127.0.0.1:$p_http/abc")
check "HTTP → HTTPS : « $loc »" test "$loc" = "308 https://$name/abc"
curl -sS --noproxy '*' --max-time 10 --interface "$client" -o /dev/null -D "$cli/h-308" \
	-H "Host: $name" "http://127.0.0.1:$p_http/abc"
check "308 de Caddy : ni Server, ni Via" bash -c "! grep -qiE '^(server|via):' '$cli/h-308'"
# www.<nom> : HTTP vers HTTPS sur www d'abord (préchargement HSTS), puis 308 vers
# le site, chemin et requête gardés ; rien d'autre servi (ni le serveur Go ni l'écho : Caddy B,
# devant l'écho, répond de même) ; mêmes réglages TLS que le site (bloc tls commun).
www=www.$name
loc=$(curl -sS --noproxy '*' --max-time 10 --interface "$client" -o /dev/null -w '%{http_code} %{redirect_url}' \
	-H "Host: $www" "http://127.0.0.1:$p_http/abc?x=1&y=%2F")
check "www, HTTP → HTTPS sur www : « $loc »" test "$loc" = "308 https://$www/abc?x=1&y=%2F"
for port in "$p_https" "$p_https_e"; do
	got=$(curl -sS --noproxy '*' --max-time 10 --cacert "$ca" --interface "$client" --resolve "$www:$port:127.0.0.1" \
		-D "$cli/h-www-$port" -o "$cli/b-www-$port" -w '%{http_code} %{redirect_url}' "https://$www:$port/abc?x=1&y=%2F")
	check "www (port $port) → site, 308, chemin et requête gardés : « $got »" test "$got" = "308 https://$name/abc?x=1&y=%2F"
	check "www (port $port) : corps vide, ni Server, ni Via, rien du serveur Go" \
		bash -c "test ! -s '$cli/b-www-$port' && ! grep -qiE '^(server|via|content-security-policy|x-shh-[a-z-]*):' '$cli/h-www-$port'"
done
code_www=$(curl -sS --noproxy '*' --max-time 10 --cacert "$ca" --interface "$client" --resolve "$www:$p_https:127.0.0.1" \
	-X POST -d x -o /dev/null -w '%{http_code}' "https://$www:$p_https/api/account/signup/begin")
check "www : POST /api/account/signup/begin redirigé aussi (308), jamais relayé ($code_www)" test "$code_www" = 308
tlswww=$(SSL_CERT_FILE=$ca "$shhcheck" tls "127.0.0.1:$p_https" "$www" 2>&1) || true
check "www : TLS 1.3 avec X25519MLKEM768 : « $tlswww »" test "$tlswww" = "TLS 1.3, X25519MLKEM768"
check "www : TLS 1.2 refusé" tls12_refuse "$www"
# HTTP/3 : h1, h2 et h3 dans la configuration, et Caddy écoute en UDP
# sur le port HTTPS (QUIC). La requête HTTP/3 elle-même n'est pas faite : le curl de la CI n'a
# pas HTTP/3 ; l'annonce Alt-Svc est vérifiée en section 4.
protos=$(SHH_DOMAIN=$name "$caddy" adapt --config "$here/Caddyfile" --adapter caddyfile 2>/dev/null |
	grep -o '"protocols":\["h1","h2","h3"\]' | sort -u)
check "Caddyfile : protocoles h1, h2 et h3" test "$protos" = '"protocols":["h1","h2","h3"]'
# 0-RTT refusé sur chaque serveur (Caddy 2.11.9 l'accepte par défaut en HTTP/3 ; une requête
# anticipée arrive sans adresse de client vérifiée et /api répond 500). Autant de
# « allow_0rtt »:false que de serveurs, aucun « true ».
adapte=$(SHH_DOMAIN=$name "$caddy" adapt --config "$here/Caddyfile" --adapter caddyfile 2>/dev/null)
n_srv=$(grep -o '"protocols":\[' <<<"$adapte" | wc -l)
n_0rtt=$(grep -o '"allow_0rtt":false' <<<"$adapte" | wc -l)
zrtt=refusé
if [ "$n_srv" -lt 1 ] || [ "$n_0rtt" != "$n_srv" ] || grep -q '"allow_0rtt":true' <<<"$adapte"; then zrtt=accepté; fi
check "Caddyfile : 0-RTT refusé sur les $n_srv serveurs ($n_0rtt « allow_0rtt »:false)" test "$zrtt" = refusé
check "Caddyfile : en-têtes bornés à 16 Kio sur les $n_srv serveurs" test "$(grep -o '"max_header_bytes":16384' <<<"$adapte" | wc -l)" = "$n_srv"
udp_hex=$(printf '%04X' "$p_https")
check "Caddy écoute en UDP sur $p_https (QUIC)" \
	bash -c "cat /proc/net/udp /proc/net/udp6 2>/dev/null | awk '{print \$2}' | grep -q ':$udp_hex\$'"

# --- 7. Messagerie : WebSocket à travers Caddy (avant l'arrêt du serveur Go, section 6) -----------
garde=${WS_GARDE:-75}
echo "messagerie : WebSocket gardé $garde s à travers Caddy…"
if (cd "$here/shhcheck" && SHH_PROXY_URL="$A" SHH_PROXY_ADDR="127.0.0.1:$p_https" SHH_PROXY_CA="$ca" \
	SHH_PROXY_SOURCE="$client" SHH_PROXY_BASE="$srv/data/comptes.db" SHH_PROXY_GARDE="$garde" go test -timeout "$((garde + 300))s" -count=1 -v -run '^TestBoitesWSDerriereCaddy$' . >"$cli/ws.txt" 2>&1) &&
	grep -q -- '--- PASS: TestBoitesWSDerriereCaddy' "$cli/ws.txt"; then
	ok "messagerie : mise à niveau, Origin gardé, WebSocket ouvert $garde s avec pings puis réponse ; origine étrangère → 403"
else
	ko "messagerie : WebSocket à travers Caddy"
	sed 's/^/    /' "$cli/ws.txt"
fi
grep -h 'WebSocket à travers Caddy' "$cli/ws.txt" | sed 's/^ */    /' || true

# --- 6. Rien d'écrit avec l'adresse du client -----------------------------------------------
# Erreurs provoquées depuis l'adresse repère : HTTP en clair sur le port TLS, TLS 1.2, nom
# inconnu, connexion coupée. Par défaut, Caddy les écrirait avec l'adresse.
curl -sS --noproxy '*' --max-time 5 --interface "$client" -o /dev/null "http://127.0.0.1:$p_https/" 2>/dev/null || true
curl -sS --noproxy '*' --max-time 5 --interface "$client" --cacert "$ca" --tls-max 1.2 \
	--resolve "$name:$p_https:127.0.0.1" -o /dev/null "$A/" 2>/dev/null || true
curl -sS --noproxy '*' --max-time 5 --interface "$client" -k -o /dev/null "https://127.0.0.1:$p_https/" 2>/dev/null || true
c --max-time 1 --limit-rate 1k -o /dev/null "$A/$asset" 2>/dev/null || true
# Serveur Go arrêté : Caddy répond 502. Par défaut, il écrirait cette erreur avec l'adresse
# et tous les en-têtes de la requête.
kill "${pids[0]}" && wait "${pids[0]}" 2>/dev/null || true
check "serveur Go arrêté : 502 de Caddy" \
	test "$(c -H 'User-Agent: UA-REPERE' -H 'Cookie: c=REPERE' -D "$cli/h-502" -o "$cli/b-502" -w '%{http_code}' "$A/api/captcha")" = 502
check "502 de Caddy : ni Server, ni Via, corps vide" bash -c "! grep -qiE '^(server|via):' '$cli/h-502' && test ! -s '$cli/b-502'"
# Heure du serveur (D42-218) : les apps s'y fient, donc un seul en-tête Date, juste, sur chaque réponse, celles
# de Caddy comprises (h-* écrits plus haut ; le 101 du WebSocket : section 7), et rien de /api en cache.
dates_fausses=""
for f in "$cli"/h-caddy* "$cli"/h-413 "$cli"/h-308 "$cli"/h-www-* "$cli"/h-502; do
	n=$(grep -ci '^date:' "$f" || true)
	d=$(tr -d '\r' <"$f" | sed -n 's/^[Dd]ate: //p')
	e=$(($(stat -c %Y "$f") - $(date -d "$d" +%s 2>/dev/null || echo 0)))
	[ "$n" = 1 ] && [ "$e" -ge -2 ] && [ "$e" -le 2 ] || dates_fausses+=" ${f##*/}($n, écart $e s)"
done
check "en-tête Date : une fois et juste sur chaque réponse, celles de Caddy comprises (fausses :${dates_fausses:- aucune})" test -z "$dates_fausses"
for f in "$cli"/h-caddy_api_captcha "$cli"/h-413 "$cli"/h-502; do
	check "${f##*/h-} : Cache-Control no-store" grep -qiE '^cache-control: no-store.?$' "$f"
done
sleep 1
for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
wait 2>/dev/null || true
pids=()

echo "--- fichiers écrits par Caddy et le serveur Go :"
(cd "$srv" && find . -type f -printf '    %s octets  %p\n' | sort -k3)
raw=$(printf '\x7f\x53\x47\x09') # 127.83.71.9 en 4 octets
hits_txt=$(LC_ALL=C grep -rlaF -e "$client" -e "$client2" -e "$spoof" "$srv" || true)
hits_raw=$(LC_ALL=C grep -rlaF -e "$raw" "$srv" || true)
check "aucune adresse de client en texte ($client, $client2, $spoof) dans les écrits" test -z "$hits_txt"
check "aucune adresse de client en 4 octets dans les écrits" test -z "$hits_raw"
check "aucun repère d'en-tête (REPERE) dans les écrits" bash -c "! LC_ALL=C grep -rqaF REPERE '$srv'"
check "sortie standard du serveur Go : la seule ligne SHH_LISTENING" \
	test "$(cat "$srv/shhdrop.stdout")" = "SHH_LISTENING 127.0.0.1:$p_go"
check "sortie d'erreur du serveur Go : vide" test ! -s "$srv/shhdrop.stderr"
check "sortie standard de Caddy : vide" test ! -s "$srv/caddy-a.stdout"
check "sortie d'erreur de Caddy : vide" test ! -s "$srv/caddy-a.stderr"
[ -s "$srv/caddy-a.stderr" ] && { echo "sortie d'erreur de Caddy :"; cat "$srv/caddy-a.stderr"; }
[ -n "$hits_txt$hits_raw" ] && printf 'fichiers en cause :\n%s\n' "$hits_txt$hits_raw"

# --- 8. Barrière de préproduction (README §15) : banc à part, même Caddy ------------------------
echo "--- barrière de préproduction (deploy/test-preprod.sh) :"
if CADDY=$caddy PORT_BASE=$((base + 60)) "$here/test-preprod.sh" >"$cli/preprod.txt" 2>&1; then
	ok "barrière de préproduction ($(grep -c '^ok' "$cli/preprod.txt") contrôles)"
else
	ko "barrière de préproduction"
	grep -v '^ok' "$cli/preprod.txt" | sed 's/^/    /'
fi

echo
if [ "$fails" -eq 0 ]; then
	echo "RÉUSSI : tous les contrôles passent."
else
	echo "ÉCHEC : $fails contrôle(s) en échec."
	exit 1
fi
