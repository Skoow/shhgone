# Image du serveur : binaires Go statiques (serveur, shhcheck, Caddy) et site construit (web/dist).
# Contexte : la racine du dépôt.
#
#   docker build -f deploy/Dockerfile --build-arg SHH_BUILD_ID=$(git rev-parse --short=7 HEAD) -t shhdrop:local .
#
# SHH_VERSION (facultatif, x.y.z) : numéro publié affiché par le site, celui de l'étiquette pour une
# Release (deploy/construire-image.sh).
#
# SHH_BUILD_ID est obligatoire : le contexte n'a pas de .git et le numéro affiché par le site doit
# être celui du build public pour que dist/ ait les mêmes empreintes que la CI (spec §28).
#
# Images de base épinglées par empreinte (index multi-architecture), identiques sur
# registry-1.docker.io et mirror.gcr.io. À chaque montée de version : changer l'étiquette ET
# l'empreinte. Go = « toolchain » de server/go.mod (GOTOOLCHAIN=local), Node = web/.node-version,
# Rust = engine/rust-toolchain.toml.
#
# Reproductibilité (spec §28.1, §28.7) : -trimpath, -buildvcs=false, identifiant de build vide, CGO
# coupé, npm ci sur le verrou. L'image publiée est construite par construire-image.sh (dates figées,
# BuildKit épinglé, aucune attestation) : release.yml la construit sur deux machines et exige la même
# empreinte (deploy/README.md §3.2).

# --- Moteur WebAssembly -----------------------------------------------------------------
# Mêmes options que web/scripts/build-engine.mjs (pas de Node ici) : le .wasm est identique octet
# pour octet à celui de la CI (comparé par le job repro-docker). Image glibc et non Alpine : cargo
# mêle le triplet de l'hôte aux noms internes des crates, un hôte musl donne un autre .wasm.
FROM rust:1.101.0-slim-bookworm@sha256:caa025454039d15b7ee1b7b546feda744fd691614fb9a9299c92b33459e0d7de AS engine
ENV TZ=UTC LANG=C.UTF-8
# wasm-bindgen-cli : version exacte de la crate wasm-bindgen (engine/Cargo.lock), verrou compris.
RUN rustup target add wasm32-unknown-unknown \
 && cargo install --locked wasm-bindgen-cli --version 0.2.131
WORKDIR /src/engine
COPY engine/ ./
RUN CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$CARGO_HOME=/cargo" \
    cargo build --release --target wasm32-unknown-unknown -p shhdrop-wasm --locked \
 && wasm-bindgen --target web --remove-name-section --remove-producers-section --experimental-reset-state-function \
    --out-dir /out/pkg --out-name shhdrop_wasm target/wasm32-unknown-unknown/release/shhdrop_wasm.wasm

# Le pkg seul, pour la comparaison du job repro-docker ; n'entre pas dans l'image :
#   docker build -f deploy/Dockerfile --target engine-pkg --output type=local,dest=<dossier> .
FROM scratch AS engine-pkg
COPY --from=engine /out/pkg /pkg

# --- Site -------------------------------------------------------------------------------
FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS web
ENV TZ=UTC LANG=C.UTF-8 NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false
# Hash court du commit (7 à 40 chiffres hexadécimaux) : sans lui, le build s'arrête.
ARG SHH_BUILD_ID
RUN test -n "$SHH_BUILD_ID" || { echo "SHH_BUILD_ID manquant : --build-arg SHH_BUILD_ID=\$(git rev-parse --short=7 HEAD)" >&2; exit 1; } \
 && printf '%s' "$SHH_BUILD_ID" | grep -Eqx '[0-9a-f]{7,40}' || { echo "SHH_BUILD_ID invalide : 7 à 40 chiffres hexadécimaux minuscules" >&2; exit 1; }
# Numéro publié x.y.z, affiché à la place du commit ; vide hors Release. Il entre dans les octets du
# site, qui doivent rester ceux des builds de la Release.
ARG SHH_VERSION
RUN [ -z "$SHH_VERSION" ] || printf '%s' "$SHH_VERSION" | grep -Eqx '(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})' || { echo "SHH_VERSION invalide : x.y.z attendu (étiquette web-v<x.y.z>), ou vide" >&2; exit 1; }
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
# --ignore-scripts : aucun script d'installation d'une dépendance n'est exécuté.
RUN npm ci --ignore-scripts
COPY web/ ./
# Moteur construit à l'étape précédente ; build:engine vérifie seulement leur présence.
COPY --from=engine /out/pkg ./src/engine/pkg
# check-dist.mjs arrête le build si la production n'est pas conforme (variantes .br et .gz exactes,
# un seul module WebAssembly, aucune adresse externe) et, avec un numéro publié, si le site ne
# l'affiche pas.
RUN SHH_ENGINE_PREBUILT=1 npm run build && node scripts/check-dist.mjs ${SHH_VERSION:+--version "$SHH_VERSION"}

# Le site seul, pour le job repro-docker (même SHH_BUILD_ID) ; n'entre pas dans l'image :
#   docker build -f deploy/Dockerfile --build-arg SHH_BUILD_ID=… --target web-dist --output type=local,dest=<dossier> .
FROM scratch AS web-dist
COPY --from=web /src/web/dist /dist

# --- Serveur ----------------------------------------------------------------------------
FROM golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS server
ENV CGO_ENABLED=0 GOTOOLCHAIN=local GOFLAGS=-mod=readonly
WORKDIR /src/server
COPY server/go.mod server/go.sum ./
RUN go mod download && go mod verify
COPY server/ ./
# Commit gravé dans le binaire (main.buildID), affiché par le tableau de bord (pas de vcs avec
# -buildvcs=false). Forme revérifiée ici : la valeur ne peut rien injecter dans -ldflags.
ARG SHH_BUILD_ID
RUN printf '%s' "$SHH_BUILD_ID" | grep -Eqx '[0-9a-f]{7,40}' || { echo "SHH_BUILD_ID manquant ou invalide : 7 à 40 chiffres hexadécimaux minuscules" >&2; exit 1; } \
 && go build -trimpath -buildvcs=false -ldflags="-s -w -buildid= -X main.buildID=$SHH_BUILD_ID" -o /out/shhdrop ./cmd/shhdrop
# shhcheck : santé du conteneur, test TLS hybride, contrôle « joindre » et relais TURN des appels.
WORKDIR /src/shhcheck
COPY deploy/shhcheck/go.mod deploy/shhcheck/go.sum ./
RUN go mod download && go mod verify
COPY deploy/shhcheck/ ./
RUN go build -trimpath -buildvcs=false -ldflags="-s -w -buildid=" -o /out/shhcheck .
# Caddy compilé depuis deploy/caddy et non pris dans l'image officielle : les modules à failles
# connues sont montés et le binaire est signé avec l'image.
WORKDIR /src/caddy
COPY deploy/caddy/go.mod deploy/caddy/go.sum ./
RUN go mod download && go mod verify
COPY deploy/caddy/ ./
RUN go build -trimpath -buildvcs=false -ldflags="-s -w -buildid=" -o /out/caddy .
# Dossier de données vide (0700), pour un point de montage qui appartienne déjà au bon compte.
RUN mkdir -m 0700 /out/data

# --- Image finale : rien d'autre que trois binaires, le site et les certificats racine ----
# scratch : ni shell, ni bibliothèque, ni paquets. Le serveur n'a aucune connexion sortante. Les
# certificats racine servent à shhcheck (test TLS, « joindre ») et à Caddy (Let's Encrypt).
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
