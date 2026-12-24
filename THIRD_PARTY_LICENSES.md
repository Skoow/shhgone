# Licences tierces

Le code de Shhdrop est publié sous licence GNU AGPL-3.0 (voir `LICENSE`). Les composants ci-dessous ne sont pas couverts par cette licence : chacun garde la sienne, rappelée dans sa section.

## Dépendances npm de l'interface

Versions exactes dans `web/package-lock.json` et `web/tools/svelte-check/package-lock.json`. Licences lues dans le `package.json` de chaque paquet installé (`node_modules`).

Exécution (le bundle ne contient que le code d'exécution de Svelte ; le reste de la liste est installé comme dépendance de `svelte`) :

- `svelte` 5.61.1 : MIT, Copyright (c) Svelte contributors
- `pdfjs-dist` 6.5.438 : Apache-2.0, Copyright Mozilla Foundation et contributeurs de pdf.js (https://github.com/mozilla/pdf.js). Seulement dans le cadre PDF isolé (`pdf-frame.js`), non modifié ; texte de la licence : https://www.apache.org/licenses/LICENSE-2.0. Dépendance facultative `@napi-rs/canvas` (MIT) : pour Node seulement, jamais servie.
- Dépendances de `svelte` (fermeture complète, outils de compilation compris) :
  - MIT : `@jridgewell/remapping` 2.3.5, `@jridgewell/gen-mapping` 0.3.13, `@jridgewell/sourcemap-codec` 1.6.0, `@jridgewell/trace-mapping` 0.3.31, `@jridgewell/resolve-uri` 3.1.3, `@sveltejs/acorn-typescript` 1.0.13, `@types/estree` 1.0.10, `acorn` 8.19.0, `clsx` 2.1.1, `devalue` 5.9.4, `esm-env` 1.2.2, `esrap` 2.4.0, `is-reference` 3.0.3, `locate-character` 3.0.0, `magic-string` 0.30.21, `zimmerframe` 1.1.5
  - Apache-2.0 : `aria-query` 5.3.1, `axobject-query` 4.1.0

Construction et tests (hors bundle) :

- `@sveltejs/vite-plugin-svelte` 7.3.2, `vite` 8.3.8, `vitest` 5.1.2, `happy-dom` 21.0.4 : MIT
- `typescript` 7.0.2 (`web`) et 6.0.3 (`web/tools/svelte-check`), `@playwright/test` 1.65.1 : Apache-2.0
- `svelte-check` 4.8.1 : MIT
- `@fontsource-variable/mona-sans` 5.3.0 et `@fontsource-variable/jetbrains-mono` 5.3.0 : OFL-1.1 (sources des polices ci-dessous ; seuls les `.woff2` copiés sont servis)
- `@axe-core/playwright` 4.14.1 et `axe-core` 4.14.1 : MPL-2.0

## Moteur WebAssembly (crates Rust compilées dans `assets/engine-*.wasm`)

Versions exactes dans `engine/Cargo.lock` ; liste : `cargo tree -p shhdrop-wasm --target wasm32-unknown-unknown -e normal`. Seules les crates ci-dessous entrent dans le `.wasm` et sa colle JavaScript (les macros procédurales, `proc-macro2`, `quote`, `syn`, `unicode-ident`, `wasm-bindgen-macro*`, `wasm-bindgen-shared` et `bumpalo`, ne servent qu'à la compilation).

- MIT OR Apache-2.0 : `argon2` 0.6.0, `base64ct` 1.8.3, `base64` 0.23.1, `blake2` 0.11.0, `block-buffer` 0.12.1, `cfg-if` 1.0.5, `cmov` 0.5.4, `crypto-common` 0.2.2, `ctutils` 0.4.8, `digest` 0.11.3, `futures-core`, `futures-task` et `futures-util` 0.3.34, `hkdf` 0.13.0, `hmac` 0.13.0, `hybrid-array` 0.4.15, `itoa` 1.0.18, `js-sys` 0.3.107, `pin-project-lite` 0.2.17, `serde_core` 1.0.230, `serde_json` 1.0.154, `sha2` 0.11.3, `typenum` 1.20.1, `wasm-bindgen` 0.2.130, `wasm-bindgen-futures` 0.4.80, `zeroize` 1.9.2 (RustCrypto et projet wasm-bindgen ; textes : https://opensource.org/license/mit, https://www.apache.org/licenses/LICENSE-2.0)
- MIT : `slab` 0.4.12, `zmij` 1.0.23 ; Unlicense OR MIT : `memchr` 2.8.3 ; Zlib OR Apache-2.0 OR MIT : `tinyvec` 1.13.3
- (MIT OR Apache-2.0) AND Unicode-3.0 : `unicode-normalization` 0.1.26 (tables Unicode, licence Unicode : https://www.unicode.org/license.txt)
- BSD-3-Clause : `subtle` 2.6.1 (comparaisons en temps constant), texte de la licence :

```
Copyright (c) 2016-2017 Isis Agora Lovecruft, Henry de Valence. All rights reserved.
Copyright (c) 2016-2024 Isis Agora Lovecruft. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

1. Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright
notice, this list of conditions and the following disclaimer in the
documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS
IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED
TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A
PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED
TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Polices hébergées (SIL Open Font License 1.1)

Fichiers copiés de `web/node_modules/@fontsource-variable/*/files/` vers `web/src/assets/fonts/` par `web/scripts/copy-fonts.mjs` (empreintes SHA-256 vérifiées, voir `web/src/ui/tokens.test.ts`). Servies par le serveur lui-même, jamais depuis un CDN. Polices non modifiées.

- **Mona Sans** : `web/src/assets/fonts/mona-sans-latin-standard-normal.woff2`, extrait latin de `@fontsource-variable/mona-sans` 5.3.0. Copyright 2022 The Mona Sans Project Authors (https://github.com/github/mona-sans), with Reserved Font Name "Mona".
- **JetBrains Mono** : `web/src/assets/fonts/jetbrains-mono-latin-wght-normal.woff2`, extrait latin de `@fontsource-variable/jetbrains-mono` 5.3.0. Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono).

Texte de la licence (identique dans les deux paquets) :

```
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

## uqr 0.1.3 (recopié dans `web/src/qr/vendor/`)

- Source : archive npm `uqr-0.1.3.tgz` (https://github.com/unjs/uqr), intégrité sha512 `0rjE8iEJe4YmT9TOhwsZtqCMRLc5DXZUI2UEYUUg63ikBkqqE5EYWaI0etFe/5KUcmcYwLih2RND1kq+hrUJXA==` ; `dist/index.mjs`, `dist/index.d.mts` et `LICENSE` recopiés sans modification, empreintes SHA-256 vérifiées par `web/src/qr/qr.test.ts`. Portage du générateur de QR de Project Nayuki ; seule `encode` est utilisée (QR du lien, « Lien prêt »).
- Licence : MIT, Copyright (c) Project Nayuki, Copyright (c) 2023 Anthony Fu (texte complet : `web/src/qr/vendor/LICENSE`)
- Mise à jour : relire le diff (`npm diff --diff=uqr@0.1.3 --diff=uqr@<nouvelle>`), recopier, changer les empreintes du test (audit F3 du 7 novembre).

## Moteur du salon (crate `shhdrop-salon`, OpenMLS 0.9.2)

Versions exactes dans `engine/Cargo.lock` ; liste : `cargo tree -p shhdrop-salon-wasm --target wasm32-unknown-unknown -e normal` (module `assets/salon-*.wasm`, chargé seulement sur les pages du salon ; vérifiée le 11 novembre 2026, C-1). Les macros procédurales et leurs aides de compilation (`proc-macro2`, `quote`, `syn`, `unicode-ident`, `hax-lib-macros`, `serde_derive`, `thiserror-impl`, `tls_codec_derive`, `zeroize_derive`, `wasm-bindgen-macro*`) ne sont pas dans le `.wasm`. Les crates déjà listées pour le moteur des partages gardent leur licence indiquée plus haut.

- MIT : `openmls` 0.9.2, `openmls_rust_crypto` 0.6.0, `openmls_basic_credential` 0.6.0, `openmls_traits` 0.6.0, `openmls_memory_storage` 0.6.0, `openmls_serialization_helpers` 0.1.0, `generic-array` 0.14.7
- Code repris et adapté (MIT, Copyright (c) 2020 OpenMLS Authors ; texte complet : `engine/salon/LICENSE-openmls-memory-storage`) : `engine/salon/src/stockage.rs` dérive de `openmls_memory_storage` 0.6.0 (https://github.com/openmls/openmls, `memory_storage`) ; modifications : valeurs en postcard (longueur en tête) plutôt qu'en JSON, valeurs effacées à l'écrasement, à la suppression et à la destruction, erreurs typées à la place des `unwrap`, correction de `clear_proposal_queue`, fonctionnalités optionnelles retirées (mention en tête du fichier). `openmls_memory_storage` reste aussi une dépendance transitive d'`openmls_rust_crypto`, non utilisée par le salon.
- MPL-2.0 (copyleft au niveau du fichier ; code non modifié, source : https://github.com/cryspen/hpke-rs) : `hpke-rs` 0.7.0, `hpke-rs-crypto` 0.7.0, `hpke-rs-rust-crypto` 0.7.0
- Apache-2.0 : `libcrux-sha3` 0.0.10, `libcrux-intrinsics` 0.0.8, `libcrux-platform` 0.0.3, `libcrux-secrets` 0.0.6, `libcrux-traits` 0.0.8, `hax-lib` 0.3.7
- BSD-3-Clause (même licence que `subtle`, texte plus haut ; chaque crate garde son propre fichier de licence) : `curve25519-dalek` 4.1.3 et 5.0.0, `ed25519-dalek` 2.2.0, `x25519-dalek` 2.0.1 et 3.0.0
- Apache-2.0 OR MIT : `aes-gcm` 0.10.3, `chacha20` 0.9.1, `chacha20poly1305` 0.10.1 (aussi dépendance directe de `shhdrop-salon` pour les trames, sans fonctionnalité), `poly1305` 0.8.0, `ghash` 0.5.1, `polyval` 0.6.2, `crypto-bigint` 0.5.5, `ecdsa` 0.16.9, `elliptic-curve` 0.13.8, `p256` 0.13.2, `p384` 0.13.1, `k256` 0.13.4, `primeorder` 0.13.6, `ed25519` 2.2.3, `signature` 2.2.0 et 3.0.0, `rfc6979` 0.4.0, `sec1` 0.7.3, `der` 0.7.10 et 0.8.3, `spki` 0.7.3 et 0.8.1, `pkcs8` 0.10.2 et 0.11.0, `pem-rfc7468` 0.7.0, `const-oid` 0.9.6 et 0.10.2, `base16ct` 0.2.0, `kem` 0.3.0, `ml-kem` 0.3.4, `ml-dsa` 0.1.2, `module-lattice` 0.2.4, `x-wing` 0.1.1, `keccak` 0.2.2, `tls_codec` 0.5.0, `pin-project-lite` 0.2.17, `zeroize` 1.9.2, `zerocopy` 0.8.63 (BSD-2-Clause OR Apache-2.0 OR MIT)
- MIT OR Apache-2.0 : `aead` 0.5.2, `aes` 0.8.4, `cipher` 0.4.4, `ctr` 0.9.2, `universal-hash` 0.5.1, `opaque-debug` 0.3.1, `inout` 0.1.4, `digest` 0.10.7, `block-buffer` 0.10.4, `crypto-common` 0.1.7, `hkdf` 0.12.4, `hmac` 0.12.1, `sha2` 0.10.9, `sha3` 0.12.0, `shake` 0.1.0, `sponge-cursor` 0.1.0, `typenum` 1.20.1, `rand` 0.10.3, `rand_chacha` 0.3.1 et 0.10.0, `rand_core` 0.6.4 et 0.10.1, `ppv-lite86` 0.2.21, `getrandom` 0.2.17 et 0.4.3, `serde` et `serde_core` 1.0.230, `serde_bytes` 0.11.19, `serde_json` 1.0.154, `thiserror` 2.0.21, `log` 0.4.35, `num-traits` 0.2.19, `itoa` 1.0.18, `either` 1.19.0, `rayon` 1.12.0, `rayon-core` 1.13.0, `crossbeam-deque` 0.8.8, `crossbeam-epoch` 0.9.21, `crossbeam-utils` 0.8.23, `bumpalo` 3.20.3, `libc` 0.2.191, `web-time` 1.1.0 ; `ff` 0.13.1 et `group` 0.13.0 (MIT/Apache-2.0) ; `memchr` 2.8.3 (Unlicense OR MIT)
- MIT OR Apache-2.0 (règles de texte, de pseudonyme et de nom du salon) : `unicode-segmentation` 1.13.3 (graphèmes, UAX #29) et `unicode-script` 0.5.9 (écritures, UAX #24), `unicode-security` 0.1.3 (squelette des caractères confondables, UTS #39 ; dépend de `unicode-normalization` et `unicode-script`, déjà listés), dont les tables dérivent des données Unicode (licence Unicode-3.0, texte plus haut) ; `unicode-normalization` 0.1.26 est déjà listé plus haut (moteur des partages), maintenant aussi dépendance directe de `shhdrop-salon`.
- Données Unicode (licence Unicode-3.0, texte plus haut) : `engine/salon/data/emoji-test-15.0.txt` (https://unicode.org/Public/emoji/15.0/emoji-test.txt, SHA-256 `8445f23a…53db`, vérifié par un test) ; `build.rs` en tire la liste des 3 655 émojis « fully-qualified » acceptés comme réactions.
- MIT OR Apache-2.0 (stockage MLS à valeurs effacées, `engine/salon/src/stockage.rs` ; listées ici car absentes du `.wasm` des partages) : `postcard` 1.2.0 (format des valeurs, sans fonctions par défaut sauf `alloc`) et `cobs` 0.3.0 ; `embedded-io` 0.4.0 et 0.6.1 figurent dans `engine/Cargo.lock` comme dépendances facultatives de `postcard`, mais ne sont pas compilées (absentes de `cargo tree`).
- Navigateur seulement (cible wasm32) : `js-sys` 0.3.107 et `wasm-bindgen` 0.2.130 (MIT OR Apache-2.0).
- Crates déjà listées plus haut, en versions parfois différentes : `hkdf` 0.13.0, `hmac` 0.13.0, `sha2` 0.11.3, `digest` 0.11.3, `block-buffer` 0.12.1, `crypto-common` 0.2.2, `hybrid-array` 0.4.15, `cmov` 0.5.4, `ctutils` 0.4.8, `base64ct` 1.8.3, `cfg-if` 1.0.5, `slab` 0.4.12, `zmij` 1.0.23, `subtle` 2.6.1.

## Serveur Go (`server/`, binaire `shhdrop`)

Versions exactes dans `server/go.mod` et `server/go.sum` ; liste des modules compilés dans le binaire : `cd server && go list -deps -f '{{if .Module}}{{.Module.Path}}{{end}}' ./cmd/shhdrop | sort -u` (relevée le 12 novembre 2026, Linux amd64). Licences lues dans le fichier de licence de chaque module (`go env GOMODCACHE`). La bibliothèque standard de Go est sous licence BSD-3-Clause (The Go Authors).

- ISC : `github.com/coder/websocket` v1.8.15 (WebSocket du salon ; Copyright (c) 2025 Coder ; aucune dépendance transitive)
- MIT : `github.com/dustin/go-humanize` v1.1.0 (Copyright (c) 2005-2008 Dustin Sallings)
- BSD-3-Clause : `modernc.org/sqlite` v1.63.0 (SQLite traduit en Go ; SQLite lui-même est dans le domaine public), `modernc.org/libc` v1.80.1, `modernc.org/mathutil` v1.7.1, `modernc.org/memory` v1.12.1, `golang.org/x/sys` v0.50.0, `github.com/google/uuid` v1.6.0, `github.com/remyoudompheng/bigfft` v0.0.0-20230129092748-24d4a6f8daec
- Compte par passkey (vérification WebAuthn ; revue de chaîne d'approvisionnement du 22 novembre 2026, `docs/conception/revues/2026-11-22-revue-go-webauthn.md`, versions exactes) :
  - BSD-3-Clause : `github.com/go-webauthn/webauthn` v0.18.2 (Copyright (c) 2025 github.com/go-webauthn/webauthn authors), `github.com/go-webauthn/x` v0.3.1 (Copyright (c) 2021-2023 github.com/go-webauthn authors ; sous-paquets recopiés de Decred, ISC, de la bibliothèque standard de Go, BSD, et de cfssl, BSD-2-Clause), `golang.org/x/crypto` v0.59.0 (The Go Authors ; seul `ocsp` est compilé)
  - MIT : `github.com/fxamacker/cbor/v2` v2.9.4 (Copyright (c) 2019-present Faye Amacker), `github.com/x448/float16` v0.8.4 (Copyright (c) 2019 Montgomery Edwards⁴⁴⁸ and Faye Amacker), `github.com/golang-jwt/jwt/v5` v5.3.1 (Copyright (c) 2012 Dave Grijalva, (c) 2021 golang-jwt maintainers), `github.com/go-viper/mapstructure/v2` v2.5.0 (Copyright (c) 2013 Mitchell Hashimoto), `github.com/tinylib/msgp` v1.6.4 (Copyright (c) 2014 Philip Hofer), `github.com/philhofer/fwd` v1.2.0 (Copyright (c) 2014-2015 Philip Hofer)
  - Apache-2.0 : `github.com/google/go-tpm` v0.9.8 (Google ; texte : https://www.apache.org/licenses/LICENSE-2.0)
  - Compilés mais inatteignables depuis une requête (attestation « none » exigée, aucun fournisseur de métadonnées) : go-tpm, golang-jwt, mapstructure, `x/crypto/ocsp`, secp256k1 de go-webauthn/x.
- Indirectes de `go.mod` absentes du binaire Linux (compilées sur d'autres systèmes seulement) : `github.com/mattn/go-isatty` v0.0.24 (MIT), `github.com/ncruces/go-strftime` v1.1.0 (MIT)
- `deploy/shhcheck` (versions exactes dans `deploy/shhcheck/go.mod` et `go.sum` ; `go list -deps`, relevée le 2 décembre 2026) : MIT : `github.com/pion/turn/v4` v4.1.4, `github.com/pion/stun/v3` v3.1.7, `github.com/pion/dtls/v3` v3.1.16, `github.com/pion/transport/v4` v4.1.3 et `/v5` v5.1.6, `github.com/pion/logging` v0.2.4, `github.com/pion/randutil` v0.1.0 (The Pion community) ; BSD-3-Clause : `github.com/wlynxg/anet` v0.0.5, `golang.org/x/crypto` v0.59.0, `golang.org/x/sys` v0.50.0.

## Caddy (`deploy/caddy/`, binaire `caddy` de l'image)

Caddy v2.11.9 (Apache-2.0, Copyright 2015 Matthew Holt and The Caddy Authors), compilé par nous sans modification (`deploy/caddy/main.go` reprend `cmd/caddy/main.go`), avec les modules standard. Versions exactes dans `deploy/caddy/go.mod` et `go.sum` ; modules compilés : `cd deploy/caddy && go list -deps -f '{{if .Module}}{{.Module.Path}}{{end}}' . | sort -u` (relevée le 22 décembre 2026, Linux amd64, 160 modules). Licences lues dans le fichier de licence de chaque module (`go env GOMODCACHE`). Le code de `github.com/go-sql-driver/mysql` (MPL-2.0) n'est pas modifié ; sa source est celle du module publié.

- Apache-2.0 (71) : `cel.dev/cel-go` v0.32.0, `cel.dev/expr` v0.25.3, `cloud.google.com/go/auth` v0.24.5, `cloud.google.com/go/auth/oauth2adapt` v0.3.1, `cloud.google.com/go/compute/metadata` v0.10.0, `github.com/Masterminds/goutils` v1.1.1, `github.com/caddyserver/caddy/v2` v2.11.9, `github.com/caddyserver/certmagic` v0.25.6, `github.com/coreos/go-oidc/v3` v3.22.0, `github.com/dgraph-io/badger` v1.6.2, `github.com/dgraph-io/badger/v2` v2.2007.4, `github.com/dgraph-io/ristretto` v0.2.0, `github.com/go-jose/go-jose/v4` v4.1.9, `github.com/go-logr/logr` v1.4.4, `github.com/go-logr/stdr` v1.2.2, `github.com/google/certificate-transparency-go` v1.3.3, `github.com/google/go-tpm` v0.9.8, `github.com/google/go-tspi` v0.3.0, `github.com/google/s2a-go` v0.1.11, `github.com/googleapis/enterprise-certificate-proxy` v0.3.26, `github.com/klauspost/compress` v1.20.2, `github.com/mholt/acmez/v3` v3.1.7, `github.com/nlnwa/whatwg-url` v0.6.2, `github.com/pires/go-proxyproto` v0.15.0, `github.com/prometheus/client_golang` v1.25.0, `github.com/prometheus/client_model` v0.6.3, `github.com/prometheus/common` v0.72.0, `github.com/prometheus/otlptranslator` v1.0.0, `github.com/prometheus/procfs` v0.22.0, `github.com/smallstep/android-attestation` v0.0.0-20260722204520-a51b1564ebda, `github.com/smallstep/certificates` v0.31.0, `github.com/smallstep/cli-utils` v0.13.0, `github.com/smallstep/go-attestation` v0.4.4-0.20260814222900-a849f4e2cd68, `github.com/smallstep/linkedca` v0.26.0, `github.com/smallstep/nosql` v0.8.0, `github.com/smallstep/truststore` v0.13.0, `github.com/spf13/cobra` v1.10.2, `go.opentelemetry.io/auto/sdk` v1.2.1, `go.opentelemetry.io/contrib/bridges/prometheus` v0.71.0, `go.opentelemetry.io/contrib/exporters/autoexport` v0.71.0, `go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp` v0.72.0, `go.opentelemetry.io/contrib/propagators/autoprop` v0.71.0, `go.opentelemetry.io/contrib/propagators/aws` v1.46.0, `go.opentelemetry.io/contrib/propagators/b3` v1.46.0, `go.opentelemetry.io/contrib/propagators/jaeger` v1.46.0, `go.opentelemetry.io/contrib/propagators/ot` v1.46.0, `go.opentelemetry.io/otel` v1.47.0, `go.opentelemetry.io/otel/exporters/otlp/otlplog/otlploggrpc` v0.22.0, `go.opentelemetry.io/otel/exporters/otlp/otlplog/otlploghttp` v0.22.0, `go.opentelemetry.io/otel/exporters/otlp/otlpmetric/otlpmetricgrpc` v1.46.0, `go.opentelemetry.io/otel/exporters/otlp/otlpmetric/otlpmetrichttp` v1.46.0, `go.opentelemetry.io/otel/exporters/otlp/otlptrace` v1.46.0, `go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracegrpc` v1.46.0, `go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp` v1.46.0, `go.opentelemetry.io/otel/exporters/prometheus` v0.68.0, `go.opentelemetry.io/otel/exporters/stdout/stdoutlog` v0.22.0, `go.opentelemetry.io/otel/exporters/stdout/stdoutmetric` v1.46.0, `go.opentelemetry.io/otel/exporters/stdout/stdouttrace` v1.46.0, `go.opentelemetry.io/otel/log` v1.47.0, `go.opentelemetry.io/otel/metric` v1.47.0, `go.opentelemetry.io/otel/sdk` v1.47.0, `go.opentelemetry.io/otel/sdk/log` v1.47.0, `go.opentelemetry.io/otel/sdk/metric` v1.47.0, `go.opentelemetry.io/otel/trace` v1.47.0, `go.opentelemetry.io/proto/otlp` v1.11.0, `go.step.sm/crypto` v0.95.0, `go.yaml.in/yaml/v3` v3.0.6, `google.golang.org/genproto/googleapis/api` v0.0.0-20261123191846-1e707ab9fbc2, `google.golang.org/genproto/googleapis/rpc` v0.0.0-20261202194610-22e8acf14972, `google.golang.org/grpc` v1.86.0, `gopkg.in/yaml.v3` v3.0.1
- BSD-2-Clause (2) : `github.com/pkg/errors` v0.9.1, `github.com/russross/blackfriday/v2` v2.1.0
- BSD-3-Clause (31) : `dario.cat/mergo` v1.0.2, `filippo.io/bigmod` v0.1.0, `filippo.io/edwards25519` v1.2.0, `github.com/antlr4-go/antlr/v4` v4.13.1, `github.com/bits-and-blooms/bitset` v1.25.0, `github.com/cloudflare/circl` v1.6.5, `github.com/dunglas/go-urlpattern` v1.0.0, `github.com/dunglas/httpsfv` v1.1.1, `github.com/golang/protobuf` v1.5.4, `github.com/golang/snappy` v1.0.0, `github.com/google/uuid` v1.6.0, `github.com/googleapis/gax-go/v2` v2.27.1, `github.com/grpc-ecosystem/grpc-gateway/v2` v2.30.0, `github.com/manifoldco/promptui` v0.9.0, `github.com/miekg/dns` v1.1.73, `github.com/munnerz/goautoneg` v0.0.0-20191010083416-a7dc8b61c822, `github.com/pbnjay/memory` v0.0.0-20210728143218-7b4eea64cf58, `github.com/spf13/pflag` v1.0.10, `github.com/tailscale/tscert` v0.0.0-20251216020129-aea342f6d747, `golang.org/x/crypto` v0.61.0, `golang.org/x/crypto/x509roots/fallback` v0.0.0-20261030153154-30a33513ff6d, `golang.org/x/exp` v0.0.0-20260908205506-85c1c2202aba, `golang.org/x/net` v0.65.0, `golang.org/x/oauth2` v0.38.0, `golang.org/x/sync` v0.25.0, `golang.org/x/sys` v0.51.0, `golang.org/x/term` v0.49.0, `golang.org/x/text` v0.45.0, `golang.org/x/time` v0.16.0, `google.golang.org/api` v0.318.0, `google.golang.org/protobuf` v1.36.12
- CC0-1.0 (domaine public) (1) : `github.com/zeebo/blake3` v0.2.4
- MIT (54) : `github.com/AndreasBriese/bbloom` v0.0.0-20190825152654-46b345b51c96, `github.com/BurntSushi/toml` v1.6.0, `github.com/DeRuina/timberjack` v1.4.8, `github.com/KimMachineGun/automemlimit` v1.0.0, `github.com/Masterminds/semver/v3` v3.5.0, `github.com/Masterminds/sprig/v3` v3.3.0, `github.com/alecthomas/chroma/v2` v2.27.0, `github.com/aryann/difflib` v0.0.0-20210328193216-ff5ff6dc229b, `github.com/beorn7/perks` v1.0.1, `github.com/caddyserver/zerossl` v0.1.6, `github.com/ccoveille/go-safecast/v2` v2.1.2, `github.com/cenkalti/backoff/v5` v5.0.3, `github.com/cespare/xxhash` v1.1.0, `github.com/cespare/xxhash/v2` v2.3.0, `github.com/chzyer/readline` v1.5.1, `github.com/cpuguy83/go-md2man/v2` v2.0.7, `github.com/dgryski/go-farm` v0.0.0-20240924180020-3414d57e47da, `github.com/dlclark/regexp2/v2` v2.8.0, `github.com/dustin/go-humanize` v1.1.0, `github.com/felixge/httpsnoop` v1.1.0, `github.com/fxamacker/cbor/v2` v2.10.0, `github.com/go-chi/chi/v5` v5.5.0, `github.com/huandu/xstrings` v1.6.1, `github.com/jackc/pgpassfile` v1.0.0, `github.com/jackc/pgservicefile` v0.0.0-20240606120523-5a60cdf6a761, `github.com/jackc/pgx/v5` v5.12.0, `github.com/jackc/puddle/v2` v2.2.3, `github.com/klauspost/cpuid/v2` v2.4.0, `github.com/libdns/libdns` v1.1.1, `github.com/mattn/go-colorable` v0.1.15, `github.com/mattn/go-isatty` v0.0.24, `github.com/mgutz/ansi` v0.0.0-20200706080929-d51e80ef957d, `github.com/mitchellh/copystructure` v1.2.0, `github.com/mitchellh/go-ps` v1.0.0, `github.com/mitchellh/reflectwalk` v1.0.2, `github.com/quic-go/qpack` v0.6.0, `github.com/quic-go/quic-go` v0.63.0, `github.com/rs/xid` v1.6.0, `github.com/shopspring/decimal` v1.4.0, `github.com/shurcooL/sanitized_anchor_name` v1.0.0, `github.com/sirupsen/logrus` v1.10.2, `github.com/slackhq/nebula` v1.11.2, `github.com/smallstep/pkcs7` v0.3.0, `github.com/smallstep/scep` v0.2.0, `github.com/spf13/cast` v1.10.0, `github.com/urfave/cli` v1.22.17, `github.com/x448/float16` v0.8.4, `github.com/yuin/goldmark` v1.8.6, `github.com/yuin/goldmark-highlighting/v2` v2.0.0-20230729083705-37449abec8cc, `go.etcd.io/bbolt` v1.5.0, `go.uber.org/automaxprocs` v1.6.0, `go.uber.org/multierr` v1.11.0, `go.uber.org/zap` v1.28.0, `go.uber.org/zap/exp` v0.3.0
- MPL-2.0 (1) : `github.com/go-sql-driver/mysql` v1.10.1
