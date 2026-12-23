# Image du serveur Shhdrop : binaires Go statiques (serveur, shhcheck, Caddy) + site construit (web/dist).
# Contexte : la racine du dépôt.
#
#   docker build -f deploy/Dockerfile --build-arg SHH_BUILD_ID=$(git rev-parse --short=7 HEAD) -t shhdrop:local .
#
# SHH_VERSION (facultatif, x.y.z) : numéro publié affiché par le site ; l'image d'une Release est
# construite avec celui de son étiquette (deploy/construire-image.sh).
#
# SHH_BUILD_ID est obligatoire : le contexte n'a pas de dossier .git (.dockerignore), et le
# numéro de version du site (pied de page) doit être celui du build public pour que les
# empreintes de dist/ soient les mêmes que celles de la CI (spec §28).
#
# Images de base épinglées par empreinte (index multi-architecture), relevées le
# 10 novembre 2026 sur registry-1.docker.io et mirror.gcr.io (node 26.13.1 et golang 1.27.4,
# reconstruite le 16 novembre : relevées le 2 décembre 2026, identiques sur les deux ; golang 1.27.5,
# correctif de sécurité GO-2026-7052 : relevée le 11 décembre 2026, identique sur les deux). À chaque montée de version :
# changer l'étiquette ET l'empreinte, ensemble. La version de Go doit rester celle de
# « toolchain » dans server/go.mod (GOTOOLCHAIN=local : sinon le build échoue, il ne
# télécharge rien). Node : version exacte, celle de web/.node-version (26.13.1, la CI ; engines de web/package.json).
# Rust : la version de engine/rust-toolchain.toml (relevée le 11 novembre 2026).
#
# Reproductibilité (spec §28.1, §28.7) : -trimpath, -buildvcs=false, identifiant de build
# vide, CGO coupé (modernc.org/sqlite est en Go pur), npm ci sur le verrou. L'image publiée
# (ghcr.io/skoow/shhgone) est construite par deploy/construire-image.sh, qui fixe aussi les
# dates des fichiers (SOURCE_DATE_EPOCH, rewrite-timestamp), BuildKit épinglé et aucune
# attestation : release.yml la construit sur deux machines et exige la même empreinte
# (deploy/README.md §3.2).

# --- Moteur WebAssembly -----------------------------------------------------------------
# Mêmes commandes et mêmes options que web/scripts/build-engine.mjs (qui ne tourne pas ici :
# pas de Node dans cette étape) : le .wasm obtenu est identique, octet pour octet, à celui de la
# CI et du poste de développement (chemins de CARGO_HOME réécrits en /cargo ; comparé à chaque
# push par le job repro-docker de la CI, étape engine-pkg ci-dessous). Image glibc
# (Debian), pas Alpine : cargo mêle le triplet de l'hôte (…-linux-gnu / …-linux-musl) aux noms
# internes des crates, et un hôte musl donnerait un autre .wasm que la CI (vérifié).
FROM rust:1.99.1-slim-bookworm@sha256:f2c004e3d2d8b547e8cf7ffbc29205385f4e71d23e53e4e383065db5e9f822cd AS engine
ENV TZ=UTC LANG=C.UTF-8
# wasm-bindgen-cli : version exacte de la crate wasm-bindgen (engine/Cargo.lock), verrou compris.
RUN rustup target add wasm32-unknown-unknown \
 && cargo install --locked wasm-bindgen-cli --version 0.2.130
WORKDIR /src/engine
COPY engine/ ./
RUN CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$CARGO_HOME=/cargo" \
    cargo build --release --target wasm32-unknown-unknown -p shhdrop-wasm --locked \
 && wasm-bindgen --target web --remove-name-section --remove-producers-section --experimental-reset-state-function \
    --out-dir /out/pkg --out-name shhdrop_wasm target/wasm32-unknown-unknown/release/shhdrop_wasm.wasm
# Moteur du salon (crate shhdrop-salon-wasm, profil wasm-salon) : une commande cargo à part, comme
# build-engine.mjs (fonctionnalités non unifiées avec le moteur des partages). Importé par le site
# depuis l'ouverture des comptes (règles du pseudo) et par les écrans du salon.
RUN CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$CARGO_HOME=/cargo" \
    cargo build --profile wasm-salon --target wasm32-unknown-unknown -p shhdrop-salon-wasm --locked \
 && wasm-bindgen --target web --remove-name-section --remove-producers-section --experimental-reset-state-function \
    --out-dir /out/salon/pkg --out-name shhdrop_salon_wasm target/wasm32-unknown-unknown/wasm-salon/shhdrop_salon_wasm.wasm
# Jetons anonymes des offres payantes (crate shhdrop-jetons-wasm, profil wasm-salon ; conception du
# paiement §7) : module à part, lu seulement pour obtenir des jetons.
RUN CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$CARGO_HOME=/cargo" \
    cargo build --profile wasm-salon --target wasm32-unknown-unknown -p shhdrop-jetons-wasm --locked \
 && wasm-bindgen --target web --remove-name-section --remove-producers-section \
    --out-dir /out/paiement/pkg --out-name shhdrop_jetons_wasm target/wasm32-unknown-unknown/wasm-salon/shhdrop_jetons_wasm.wasm

# Le pkg seul, pour la CI (job repro-docker de .github/workflows/ci.yml), qui le compare à celui
# de ses propres builds ; n'entre pas dans l'image :
#   docker build -f deploy/Dockerfile --target engine-pkg --output type=local,dest=<dossier> .
FROM scratch AS engine-pkg
COPY --from=engine /out/pkg /pkg
COPY --from=engine /out/salon/pkg /salon/pkg
COPY --from=engine /out/paiement/pkg /paiement/pkg

# --- Site -------------------------------------------------------------------------------
FROM node:26.15.0-alpine@sha256:df75aada7d777a1df91caffb68473c444bd6c9704280d878e6d66b4f638a58d3 AS web
ENV TZ=UTC LANG=C.UTF-8 NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false
# Hash court du commit construit, 7 à 40 chiffres hexadécimaux minuscules : sans lui, l'image
# s'arrête ici (vite.config.ts, buildId, refuse aussi un build sans identifiant).
ARG SHH_BUILD_ID
RUN test -n "$SHH_BUILD_ID" || { echo "SHH_BUILD_ID manquant : --build-arg SHH_BUILD_ID=\$(git rev-parse --short=7 HEAD)" >&2; exit 1; } \
 && printf '%s' "$SHH_BUILD_ID" | grep -Eqx '[0-9a-f]{7,40}' || { echo "SHH_BUILD_ID invalide : 7 à 40 chiffres hexadécimaux minuscules" >&2; exit 1; }
# Numéro publié x.y.z (étiquette web-v<x.y.z>), affiché par le site à la place du commit ; vide
# hors Release. Donné par deploy/construire-image.sh et par la CI (repro-docker) : il entre dans
# les octets du site, qui doivent rester ceux des builds de la Release (vite.config.ts,
# buildVersion, refuse aussi un numéro hors format).
ARG SHH_VERSION
RUN [ -z "$SHH_VERSION" ] || printf '%s' "$SHH_VERSION" | grep -Eqx '(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})' || { echo "SHH_VERSION invalide : x.y.z attendu (étiquette web-v<x.y.z>), ou vide" >&2; exit 1; }
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
# --ignore-scripts : aucun script d'installation d'une dépendance n'est exécuté.
RUN npm ci --ignore-scripts
COPY web/ ./
# Moteurs construits à l'étape précédente ; build:engine vérifie seulement leur présence.
COPY --from=engine /out/pkg ./src/engine/pkg
COPY --from=engine /out/salon/pkg ./src/salon/pkg
COPY --from=engine /out/paiement/pkg ./src/paiement/pkg
# check-dist.mjs : le build de production est conforme (variantes .br et .gz exactes,
# aucun code de démo, aucune adresse http(s):// externe dans index.html, le CSS et
# pdf-frame.html). Un écart arrête le build de l'image.
# Compte par passkey construit : --comptes exige alors le module de compte. Même valeur que
# web/scripts/repro.sh (images comparées en CI).
# Avec un numéro publié, check-dist --version exige aussi que le site l'affiche.
RUN SHH_SITE_COMPTES=1 SHH_ENGINE_PREBUILT=1 npm run build && node scripts/check-dist.mjs --comptes ${SHH_VERSION:+--version "$SHH_VERSION"}

# Le site seul, pour la CI (job repro-docker), qui compare chaque fichier aux empreintes de ses
# propres builds (même SHH_BUILD_ID) ; n'entre pas dans l'image :
#   docker build -f deploy/Dockerfile --build-arg SHH_BUILD_ID=… --target web-dist --output type=local,dest=<dossier> .
FROM scratch AS web-dist
COPY --from=web /src/web/dist /dist

# --- Serveur ----------------------------------------------------------------------------
FROM golang:1.27.5-alpine@sha256:373193bcdbf03ded14f4fce730caddd5fd877bebf719d7829c50a75589e45c8d AS server
ENV CGO_ENABLED=0 GOTOOLCHAIN=local GOFLAGS=-mod=readonly
WORKDIR /src/server
COPY server/go.mod server/go.sum ./
RUN go mod download && go mod verify
COPY server/ ./
# Empreinte du commit gravée dans le binaire (main.buildID), affichée par le tableau de bord
# d'administration : sans .git ni empreinte vcs (-buildvcs=false), la page ne pouvait pas dire
# quel code tourne. Même SHH_BUILD_ID, même binaire : la reproductibilité tient. Forme
# revérifiée ici (ARG propre à cette étape : la valeur ne peut rien injecter dans -ldflags).
ARG SHH_BUILD_ID
RUN printf '%s' "$SHH_BUILD_ID" | grep -Eqx '[0-9a-f]{7,40}' || { echo "SHH_BUILD_ID manquant ou invalide : 7 à 40 chiffres hexadécimaux minuscules" >&2; exit 1; } \
 && go build -trimpath -buildvcs=false -ldflags="-s -w -buildid= -X main.buildID=$SHH_BUILD_ID" -o /out/shhdrop ./cmd/shhdrop
# shhcheck : contrôle de santé du conteneur, test TLS hybride, contrôle « joindre », relais de
# sortie vers l'API d'OxaPay et relais TURN
# des appels (deploy/shhcheck ; dépendances épinglées par go.sum, vérifiées comme celles du serveur).
WORKDIR /src/shhcheck
COPY deploy/shhcheck/go.mod deploy/shhcheck/go.sum ./
RUN go mod download && go mod verify
COPY deploy/shhcheck/ ./
RUN go build -trimpath -buildvcs=false -ldflags="-s -w -buildid=" -o /out/shhcheck .
# Caddy (proxy TLS de compose.yaml), compilé ici depuis deploy/caddy plutôt que pris dans l'image
# officielle : ses modules à failles connues y sont montés (deploy/caddy/go.mod) et il est signé
# avec le reste de l'image (21 décembre 2026).
WORKDIR /src/caddy
COPY deploy/caddy/go.mod deploy/caddy/go.sum ./
RUN go mod download && go mod verify
COPY deploy/caddy/ ./
RUN go build -trimpath -buildvcs=false -ldflags="-s -w -buildid=" -o /out/caddy .
# Dossier de données vide (0700), pour un point de montage qui appartienne déjà au bon compte.
RUN mkdir -m 0700 /out/data

# --- Image finale : rien d'autre que trois binaires, le site et les certificats racine ----
# scratch : ni shell, ni bibliothèque, ni gestionnaire de paquets. Le serveur n'a aucune
# connexion sortante que l'API d'OxaPay, à travers son relais (D42-54 ; le compte par passkey n'a
# aucune sortie). Certificats racine (serveur : API d'OxaPay ; shhcheck : test TLS, contrôle
# « joindre » de test-sortie.sh ; Caddy : Let's Encrypt), copiés de l'étape
# server (paquet ca-certificates de l'image golang épinglée ci-dessus), au chemin que lit
# crypto/x509 sous Linux.
FROM scratch
# Relie le paquet ghcr.io/skoow/shhgone à son dépôt (page du paquet sur GitHub).
LABEL org.opencontainers.image.source=https://github.com/Skoow/shhgone
COPY --from=server /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=server /out/shhdrop /out/shhcheck /out/caddy /
COPY --from=web /src/web/dist /site
COPY --from=server --chown=65532:65532 /out/data /data
# Compte sans privilège, numérique (pas de /etc/passwd dans l'image).
USER 65532:65532
# Chemins propres à l'image. Tout le reste (SHH_LISTEN, SHH_BEHIND_PROXY,
# SHH_TRUSTED_PROXY, SHH_STORAGE_MAX) est donné par compose.yaml.
# Pas de « VOLUME /data » : sans montage explicite, Docker créerait un volume anonyme sur
# le disque système, hors du volume chiffré (spec §22).
ENV SHH_DATA_DIR=/data SHH_STATIC_DIR=/site
EXPOSE 8080
ENTRYPOINT ["/shhdrop"]
CMD ["serve"]
