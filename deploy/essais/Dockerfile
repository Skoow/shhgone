# Image de la série complète des tests (deploy/essais.sh), construite SUR LE SERVEUR depuis les
# fichiers suivis d'un commit signé (git archive), jamais depuis la copie de travail : mêmes
# tests que la CI de GitHub (Makefile : moteur, serveur, site, bout en bout, navigateurs), sur
# cette machine-là. Elle ne sert jamais le site et n'a aucun accès aux données, aux secrets ni
# au réseau à l'exécution (docker run --network none, essais.sh).
#
# Outils aux versions de la CI et de deploy/Dockerfile :
# - Rust : engine/rust-toolchain.toml (image rust épinglée par empreinte, la même que l'image
#   du serveur), rustfmt, clippy, cible wasm32 ; wasm-bindgen-cli 0.2.130 (verrou) ;
# - Go : celui de l'image golang épinglée de deploy/Dockerfile (binaires officiels, statiques) ;
# - Node : web/.node-version, archive officielle vérifiée par son SHA-256 (SHASUMS256.txt de
#   nodejs.org) ;
# - Chromium et WebKit de Playwright (version du package-lock), comme le job ui de la CI.
# Les dépendances sont téléchargées ici (npm ci --ignore-scripts : aucun script d'installation,
# cargo fetch --locked, go mod download) ; les tests tournent ensuite hors ligne.

FROM golang:1.27.5-alpine@sha256:373193bcdbf03ded14f4fce730caddd5fd877bebf719d7829c50a75589e45c8d AS go

FROM rust:1.100.1-slim-bookworm@sha256:47145dcd375f5f2a29b245a79009b5a341c6001cf42e9bff5f5e5ab9f4abf16a
ARG NODE_VERSION=26.15.1
ARG NODE_SHA256=382e7f8a496c242fcfa2063d23d7904cb5b0629a6cb059e26548f047511e41ae
ENV CARGO_HOME=/usr/local/cargo RUSTUP_HOME=/usr/local/rustup \
    GOROOT=/usr/local/go GOPATH=/go GOMODCACHE=/go/pkg/mod GOTOOLCHAIN=local GOFLAGS=-mod=readonly \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright CI=1 \
    PATH=/usr/local/go/bin:/usr/local/cargo/bin:/usr/local/node/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils make git gcc libc6-dev sqlite3 \
 && rm -rf /var/lib/apt/lists/*
COPY --from=go /usr/local/go /usr/local/go
RUN curl -fsSL -o /tmp/node.tar.xz "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" \
 && echo "${NODE_SHA256}  /tmp/node.tar.xz" | sha256sum -c - \
 && mkdir -p /usr/local/node && tar -xJf /tmp/node.tar.xz -C /usr/local/node --strip-components=1 && rm /tmp/node.tar.xz \
 && node --version && go version

WORKDIR /essais
# Chaîne Rust du dépôt et wasm-bindgen-cli (version exacte du verrou), compilé ici.
COPY engine/rust-toolchain.toml engine/rust-toolchain.toml
RUN cd engine && rustup component add rustfmt clippy && rustup target add wasm32-unknown-unknown \
 && rustc --version | grep -q "^rustc $(sed -n 's/^channel = "\(.*\)"$/\1/p' rust-toolchain.toml) " \
 && cargo install --locked --root /usr/local/cargo wasm-bindgen-cli --version 0.2.130 \
 && [ "$(wasm-bindgen --version)" = "wasm-bindgen 0.2.130" ]
# Dépendances (couches gardées en cache tant que les verrous ne changent pas).
COPY engine/ engine/
RUN cd engine && cargo fetch --locked
COPY server/go.mod server/go.sum server/
COPY deploy/shhcheck/go.mod deploy/shhcheck/go.sum deploy/shhcheck/
RUN cd server && go mod download && cd ../deploy/shhcheck && go mod download
COPY web/package.json web/package-lock.json web/
COPY web/tools/svelte-check/package.json web/tools/svelte-check/package-lock.json web/tools/svelte-check/
RUN cd web && npm ci --ignore-scripts && cd tools/svelte-check && npm ci --ignore-scripts
RUN cd web && npx playwright install --with-deps chromium webkit
# Sources du commit. Dépôt git local d'un seul commit (le contexte n'a pas de .git) : un test
# du site lit le commit courant ; les builds prennent le vrai (SHH_BUILD_ID, lancer.sh).
COPY . .
RUN git init -q && git add -A && git -c user.name=essais -c user.email=essais@localhost commit -q -m "essais $(cat .commit)"
RUN useradd --uid 10001 --create-home essais \
 && chown -R essais:essais /essais /usr/local/cargo /go \
 && chmod -R a+rX /usr/local/rustup /ms-playwright
USER essais
ENV CARGO_NET_OFFLINE=true GOPROXY=off GOSUMDB=off
ENTRYPOINT ["/essais/deploy/essais/lancer.sh"]
