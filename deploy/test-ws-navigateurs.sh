#!/usr/bin/env bash
# Essai des WebSocket anonymes dans de vrais navigateurs à travers le Caddyfile de production (lot
# de corrections du 16 décembre, tâche 7) : les WebSocket des boîtes et de l'annuaire ne doivent
# jamais partager la connexion HTTP/2 ou HTTP/3 de la page (décision 14). Sur la boucle locale :
# le Caddyfile (plus les 2 lignes de l'autorité interne, comme test-preprod.sh) devant un amont
# python3 qui répond aux WebSocket par un écho et note le protocole reçu par Caddy (en-tête de banc
# ajouté à une copie). Navigateurs de Playwright (web/node_modules) :
#   CADDY=/chemin/vers/caddy deploy/test-ws-navigateurs.sh
#   NAVIGATEURS="chromium firefox" (défaut) ; CHROMIUM_BIN, FIREFOX_BIN : exécutables à prendre à la
#   place de ceux de Playwright ; PORT_BASE (défaut : 18480, 9 ports TCP, dont 3 aussi en UDP) ;
#   KEEP=1 garde le dossier.
# Exige caddy, node, python3 et openssl. Aucun navigateur ne manque en silence : absent, échec.
#
# Ce qui est prouvé, pour chaque navigateur :
#   1. page et fetch en HTTP/3 (QUIC forcé vers l'hôte de banc), GODEBUG de compose.yaml : les
#      WebSocket de /api/boxes/ws, /api/directory/ws et /api/rooms/ws s'ouvrent et répondent ;
#   2. même page sans la règle 421 du Caddyfile : les trois WebSocket arrivent quand même en
#      HTTP/1.1 (le navigateur ne les multiplexe pas en HTTP/3, que Caddy annonce pourtant) ;
#   3. page en HTTP/2 avec http2xconnect=1 (ce que GODEBUG coupe) : le navigateur multiplexe le
#      WebSocket, reçoit 421 et ne réessaie pas ailleurs (échec) ; le salon passe en HTTP/2. D'où
#      GODEBUG=http2xconnect=0 et la règle 421, qui ne doit servir qu'en dernier recours.
# Pas prouvé ici : Safari (WebKit de Playwright sous Linux sans HTTP/3), les navigateurs mobiles.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
caddy=${CADDY:-caddy}
base=${PORT_BASE:-18480}
navigateurs=${NAVIGATEURS:-chromium firefox}
name=shhdrop.test
pw=$here/../web/node_modules/playwright

fails=0
ok() { printf 'ok    %s\n' "$1"; }
ko() {
	printf 'ÉCHEC %s\n' "$1"
	fails=$((fails + 1))
}
die() {
	printf 'erreur: %s\n' "$1" >&2
	exit 2
}
for outil in "$caddy" node python3 openssl; do command -v "$outil" >/dev/null || die "$outil introuvable"; done
[ -d "$pw" ] || die "Playwright absent : $pw (cd web && npm ci)"

work=$(mktemp -d "${TMPDIR:-/tmp}/shh-wsnav.XXXXXX")
pids=()
cleanup() {
	for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
	wait 2>/dev/null || true
	if [ "${KEEP:-0}" = 1 ]; then echo "gardé : $work"; else rm -rf "$work"; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP PIPE
for port in $(seq "$base" $((base + 8))); do
	if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then die "port $port déjà pris (PORT_BASE=…)"; fi
done
# Ports UDP de HTTP/3 (ports HTTPS des trois instances).
python3 -I -c '
import socket, sys
for p in sys.argv[1:]:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.bind(("127.0.0.1", int(p)))
    except OSError:
        sys.exit("port UDP %s déjà pris (PORT_BASE=…)" % p)
    s.close()
' $((base + 2)) $((base + 5)) $((base + 8)) || exit 2

cat >"$work/amont.py" <<'EOF'
import base64, hashlib, http.server, socketserver, struct, sys
GUID = b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
journal = open(sys.argv[2], "a", buffering=1)
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a):
        pass
    def do_GET(self):
        journal.write("%s %s\n" % (self.path.split("?")[0], self.headers.get("X-Banc-Proto", "-")))
        if self.headers.get("Upgrade", "").lower() == "websocket":
            cle = self.headers["Sec-WebSocket-Key"].encode()
            self.send_response(101)
            self.send_header("Upgrade", "websocket")
            self.send_header("Connection", "Upgrade")
            self.send_header("Sec-WebSocket-Accept", base64.b64encode(hashlib.sha1(cle + GUID).digest()).decode())
            self.end_headers()
            self.wfile.flush()
            while True:
                t = self.rfile.read(2)
                if len(t) < 2:
                    return
                op, n = t[0] & 15, t[1] & 127
                if n == 126:
                    n = struct.unpack(">H", self.rfile.read(2))[0]
                m = self.rfile.read(4)
                d = bytes(b ^ m[i % 4] for i, b in enumerate(self.rfile.read(n)))
                if op == 8:
                    return
                r = b"echo:" + d
                self.wfile.write(bytes([0x80 | op, len(r)]) + r)
                self.wfile.flush()
        corps = b"<!doctype html><title>banc</title>"
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Security-Policy", "default-src 'self'")
        self.send_header("Content-Length", str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)
class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
S(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
EOF

cat >"$work/essai.cjs" <<'EOF'
const [pw, nav, origine, quic, spki, exe] = process.argv.slice(2);
const { chromium, firefox } = require(pw);
const hote = new URL(origine).host;
(async () => {
  const b = nav === "chromium"
    ? await chromium.launch({ executablePath: exe || undefined, args: ["--no-proxy-server", `--host-resolver-rules=MAP ${new URL(origine).hostname} 127.0.0.1`,
        ...(quic === "1" ? ["--enable-quic", `--origin-to-force-quic-on=${hote}`, `--ignore-certificate-errors-spki-list=${spki}`] : ["--disable-quic"])] })
    : await firefox.launch({ executablePath: exe || undefined, firefoxUserPrefs: {
        "network.proxy.type": 0, "network.dns.localDomains": new URL(origine).hostname, "network.http.http3.enable": quic === "1",
        ...(quic === "1" ? { "network.http.http3.alt-svc-mapping-for-testing": `${new URL(origine).hostname};h3=:${new URL(origine).port}`,
          "network.http.http3.force-use-alt-svc-mapping-for-testing": true, "network.http.http3.disable_when_third_party_roots_found": false } : {}) } });
  const p = await (await b.newContext({ ignoreHTTPSErrors: true })).newPage();
  await p.goto(origine + "/");
  await p.reload();
  const r = await p.evaluate(async () => {
    await (await fetch("/api/banc?" + Math.random())).text();
    const ws = (chemin) => new Promise((ok) => {
      const s = new WebSocket(`wss://${location.host}${chemin}`);
      const t = setTimeout(() => ok("délai"), 10000);
      s.onopen = () => s.send("salut");
      s.onmessage = (e) => { clearTimeout(t); ok(e.data === "echo:salut" ? "ouvert" : "réponse fausse"); s.close(); };
      s.onerror = () => { clearTimeout(t); ok("erreur"); };
    });
    return { page: performance.getEntriesByType("navigation")[0].nextHopProtocol, fetch: performance.getEntriesByType("resource").at(-1).nextHopProtocol,
      boites: await ws("/api/boxes/ws"), annuaire: await ws("/api/directory/ws"), salon: await ws("/api/rooms/ws") };
  });
  r.version = b.version();
  console.log(JSON.stringify(r));
  await b.close();
})().catch((e) => { console.error(String(e)); process.exit(1); });
EOF

godebug=$(sed -n 's/^      GODEBUG: //p' "$here/compose.yaml")
[ "$(printf '%s\n' "$godebug" | wc -l)" = 1 ] && [ -n "$godebug" ] || die "GODEBUG de caddy illisible dans compose.yaml"
# Copie de banc : autorité interne (comme test-preprod.sh), protocole reçu par Caddy noté pour l'amont.
sed -e 's/^\tadmin off$/&\n\tskip_install_trust/' -e 's/^\ttls {$/&\n\t\tissuer internal/' \
	-e 's/^\t\theader_up X-Shh-Client-IP {remote_host}$/&\n\t\theader_up X-Banc-Proto {http.request.proto}/' \
	"$here/Caddyfile" >"$work/Caddyfile"
[ "$(diff "$here/Caddyfile" "$work/Caddyfile" | grep -c '^>' || true)" = 3 ] || die "Caddyfile de banc : production plus 3 lignes attendu"
grep -vx $'\trespond @ws_multiplexe 421' "$work/Caddyfile" >"$work/Caddyfile-sans-421"
[ "$(diff "$work/Caddyfile" "$work/Caddyfile-sans-421" | grep -c '^<' || true)" = 1 ] || die "règle 421 introuvable dans le Caddyfile"

lance() { # lance <nom> <Caddyfile> <GODEBUG> <port amont> <port http> <port https>
	local n=$1 conf=$2 gd=$3 a=$4 h=$5 s=$6
	python3 -I "$work/amont.py" "$a" "$work/amont-$n.txt" 2>"$work/amont-$n.log" &
	pids+=($!)
	env -i PATH="$PATH" HOME="$work" XDG_CONFIG_HOME="$work/xdg" XDG_DATA_HOME="$work/d-$n" GODEBUG="$gd" SHH_DOMAIN=$name \
		SHH_UPSTREAM="127.0.0.1:$a" SHH_HTTP_PORT="$h" SHH_HTTPS_PORT="$s" SHH_MAINTENANCE="$here/maintenance.html" \
		"$caddy" run --config "$conf" --adapter caddyfile >"$work/c-$n.log" 2>&1 &
	pids+=($!)
}
lance prod "$work/Caddyfile" "$godebug" "$base" $((base + 1)) $((base + 2))
lance sans421 "$work/Caddyfile-sans-421" "$godebug" $((base + 3)) $((base + 4)) $((base + 5))
lance xconnect "$work/Caddyfile" http2xconnect=1 $((base + 6)) $((base + 7)) $((base + 8))
spki() { # empreinte SPKI du certificat servi sur le port $1 (QUIC de Chromium : pas d'autorité de banc)
	local cle
	cle=$(openssl s_client -connect "127.0.0.1:$1" -servername $name </dev/null 2>/dev/null | openssl x509 -pubkey -noout 2>/dev/null) || return 0
	[ -n "$cle" ] && printf '%s\n' "$cle" | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64
}
for s in $((base + 2)) $((base + 5)) $((base + 8)); do
	for _ in $(seq 1 100); do [ -n "$(spki "$s")" ] && break; sleep 0.1; done
	[ -n "$(spki "$s")" ] || die "Caddy ne répond pas sur $s (voir $work/c-*.log, KEEP=1)"
done

essai() { # essai <nav> <instance> <port https> <quic 0|1> : JSON du navigateur
	local exe=
	case $1 in chromium) exe=${CHROMIUM_BIN:-} ;; firefox) exe=${FIREFOX_BIN:-} ;; esac
	: >"$work/amont-$2.txt"
	timeout 120 node "$work/essai.cjs" "$pw" "$1" "https://$name:$3" "$4" "$(spki "$3")" "$exe"
}
recu() { # recu <instance> <chemin> : protocoles reçus par Caddy pour ce chemin, triés
	sed -n "s|^$2 ||p" "$work/amont-$1.txt" | sort -u | tr '\n' ' ' | sed 's/ $//'
}
egal() { # egal <obtenu> <attendu> <réussite> <échec>
	if [ "$1" = "$2" ]; then ok "$3"; else ko "$4"; fi
}
champ() { python3 -I -c 'import json,sys; print(json.loads(sys.argv[1])[sys.argv[2]])' "$1" "$2"; }

for nav in $navigateurs; do
	r=$(essai "$nav" prod $((base + 2)) 1) || { ko "$nav : navigateur absent ou en échec"; continue; }
	echo "$nav $(champ "$r" version)"
	egal "$(champ "$r" page) $(champ "$r" fetch)" "h3 h3" "$nav : page et fetch en HTTP/3" "$nav : page et fetch en HTTP/3 ($r)"
	for w in boites annuaire salon; do
		egal "$(champ "$r" $w)" ouvert "$nav : WebSocket $w ouvert, écho reçu (configuration de production)" "$nav : WebSocket $w ($r)"
	done
	r=$(essai "$nav" sans421 $((base + 5)) 1) || { ko "$nav : essai sans la règle 421"; continue; }
	if [ "$(champ "$r" page)" != h3 ]; then
		ko "$nav : sans la règle 421, page pas en HTTP/3 ($r) : rien de prouvé"
		continue
	fi
	for c in /api/boxes/ws /api/directory/ws /api/rooms/ws; do
		egal "$(recu sans421 $c)" HTTP/1.1 "$nav : sans la règle 421, page en HTTP/3, $c arrive en HTTP/1.1" \
			"$nav : sans la règle 421, $c reçu en « $(recu sans421 $c) » ($r)"
	done
	r=$(essai "$nav" xconnect $((base + 8)) 0) || { ko "$nav : essai http2xconnect=1"; continue; }
	egal "$(champ "$r" page) $(champ "$r" boites) $(champ "$r" annuaire) $(champ "$r" salon)" "h2 erreur erreur ouvert" \
		"$nav : http2xconnect=1 : WebSocket multiplexé en HTTP/2, 421 non réessayé (boîtes et annuaire en échec), salon ouvert en $(recu xconnect /api/rooms/ws)" \
		"$nav : http2xconnect=1 ($r ; salon reçu en $(recu xconnect /api/rooms/ws))"
done

if [ "$fails" = 0 ]; then echo "RÉUSSI : tous les contrôles passent."; else
	echo "ÉCHEC : $fails contrôle(s)."
	exit 1
fi
