# Tri des demandes Dependabot, 25 décembre 2026

7 demandes ouvertes (et non 17), lues par l'API de GitHub, sans fusion ni commentaire. Les montées retenues sont
refaites à la main sur `main`. Les alertes Dependabot sont désactivées sur le dépôt : aucune demande ne porte d'avis de
sécurité lié. `npm audit` : 0 faille (site et outil svelte-check).

| N° | Paquet | Actuelle → proposée | Écosystème | Sécurité | Publiée le | Décision |
|---|---|---|---|---|---|---|
| 40 | image `node` | 26.13.1 → 26.15.0 | Docker | oui : 26.15.0 est une version de sécurité de Node. Node ne sert qu'à construire et tester le site, jamais en production : ces failles ne touchent pas le site servi | 7 déc. | **Prise, en 26.15.1** (17 déc., 8 jours) : image, `web/.node-version`, `engines`, image d'essais. Site construit sous les deux versions : 178 fichiers identiques |
| 39 | `actions/upload-pages-artifact` | 5.0.0 → 5.0.1 | Actions | non | 16 déc. | **Prise** (empreinte de commit) |
| 17 | `actions/setup-node` | 7.1.0 → 7.2.0 | Actions | non | 1er déc. | **Prise** (empreinte de commit) ; aucun changement cassant |
| 37 | `@types/node` | 26.6.10 → 26.6.12 | npm | non | 10 déc. | Déjà faite le 24 décembre : demande périmée |
| 28 | `serde` | 1.0.228 → 1.0.230 | Cargo | non | | Déjà dans `Cargo.lock` : demande périmée |
| 30 | `unicode-segmentation` | =1.13.3 → 1.14.0 | Cargo | non | 8 déc. | **Prise** sur décision du propriétaire (25 décembre : tout mettre à jour avant le lancement de l'app) : changement de format (comptage des graphèmes en Unicode 18), deux cas ajoutés aux vecteurs, conséquence écrite dans la conception du salon |
| 16 | image `rust` | 1.99.1 → 1.100.1 | Docker | non (notes de version lues : 1.100.1 corrige une régression de la 1.100.0) | 27 nov. | **Prise** (même décision) : chaîne d'outils, deux images, CI ; tables `char` en Unicode 18, les trois `.wasm` changent d'octets. Rust 1.101.0 (24 décembre) : le 31 |

Une fois ces commits poussés, Dependabot ferme seul les sept demandes.

## Autres montées vues en passant

- **Prise** : Playwright 1.66.1 (17 déc. ; navigateurs plus récents, motifs d'URL des routes).
- **Prise** : Semgrep 1.190.0 (17 déc.) : mêmes 298 résultats que la 1.187.0, tous relus ; les 8 qui sortaient des
  exceptions sont des faux positifs sur des lignes changées depuis le 28 novembre (`web/src/app/router.svelte.ts`,
  `web/src/i18n/format.ts`, `web/src/storage/idb.ts`, deux tests), ajoutés sous leur motif dans
  `deploy/analyse/semgrep-acceptes.txt`, et les 5 exceptions qui ne servaient plus sont retirées.
- **Attendre, décision** : règles `semgrep/semgrep-rules`, laissées au commit du 10 novembre. Celles du 14 décembre ne
  changent qu'une règle pour nous (taille de clé RSA conseillée : 3072 bits au lieu de 2048) et donnent 2 résultats de
  plus : la clé RSA 2048 bits des jetons anonymes (`server/internal/paiement/jetons.go`), taille fixée par la RFC 9578
  type 2, et une clé de test (`server/internal/compte/webauthntest`). À accepter sous ce motif en montant les règles.

## Tout mettre à jour (décision du propriétaire, 25 décembre 2026)

Revue de chaîne d'approvisionnement : `docs/conception/revues/2026-12-25-revue-montees.md`. Garde-fou gardé : rien de
publié depuis moins de 7 jours (aucune de ces versions ne corrige une faille qui nous touche).

### Monté

| Partie | Montée |
|---|---|
| Rust | 1.99.1 → 1.100.1 (`rust-toolchain.toml`, `rust-version`, images de `deploy/Dockerfile` et `deploy/essais/Dockerfile`, action `engine-toolchain`) |
| Moteur, verrou | `ml-kem` 0.3.8, `ml-dsa` 0.1.3, `module-lattice` 0.2.7, `crypto-bigint` 0.7.12, `keccak` 0.2.4, `cpufeatures` 0.3.2, `ctutils` 0.4.9, `hybrid-array` 0.4.16, `block-buffer` 0.12.2, `rand` 0.10.5, `hmac-sha256` 1.1.17, `hmac-sha512` 1.1.15, `zerocopy` 0.8.66, `memchr` 2.8.4, `autocfg` 1.5.2 ; hors compilation : `cc` 1.15.0, `find-msvc-tools` 0.1.18, `prettyplease` 0.3.0, `rustc-hash` 2.1.5, `tokio` 1.54.2, `r-efi` 7.2.0 |
| Moteur, versions exactes | `getrandom` =0.4.4, `unicode-segmentation` =1.14.0 (changement de format) |
| Serveur | `cbor` 2.10.0, `go-webauthn/x` 0.4.1, `jwt` 5.4.0, `x/crypto` 0.62.0, `msgp` 1.6.5, `fwd` 1.2.1, `go-strftime` 1.2.1 |
| Relais TURN | `pion/transport/v5` 5.1.7, `x/crypto` 0.62.0, `x/sys` 0.51.0 |
| Caddy | `x/crypto` 0.62.0 |
| Site | module Svelte de Vite 7.3.3, `acorn` 8.19.2, `magic-string` 1.5.1, `tinyexec` 1.5.1, `ws` 8.23.3 (site construit identique) |
| CI | ShellCheck 0.12.0 (15 remarques corrigées), suivi par `deploy/outils-a-jour.sh` |

Déjà les dernières : OpenMLS 0.10.0, hpke-rs 0.8.3, libcrux-sha3 0.0.13, blind-rsa-signatures 0.19.0, circl 1.6.5,
go-webauthn 0.18.2, pion/turn, stun et dtls, sqlite 1.64.0, Caddy 2.11.9, Go 1.27.5, Node 26.15.1, les sept actions
GitHub, BuildKit, crane, govulncheck, cargo-audit, gitleaks.

### Laissé, et jusqu'à quand

| Quoi | Publiée le | Raison | À prendre |
|---|---|---|---|
| `block-buffer` 0.12.3, `go-strftime` 1.2.2, `ws` 8.23.4, `tinyexec` 1.6.0, Svelte 5.62.0 | 18 et 19 déc. | moins de 7 jours | 26 déc. |
| `go-viper/mapstructure` 2.6.0, `libc` 0.2.192, `rand_chacha` 0.10.1, `tokio` 1.55.0, Svelte 5.63.0 | 20 déc. | moins de 7 jours | 27 déc. |
| `cipher` 0.5.3, Vite 8.4.5, module Svelte de Vite 7.4.0, svelte-check 4.8.2, `magic-string` 1.5.2 | 21 déc. | moins de 7 jours | 28 déc. |
| gosec 2.31.0, `tinybench` 6.2.6 | 22 déc. | moins de 7 jours | 29 déc. |
| `thiserror` 2.0.24, `uuid` 1.30.0, `magic-string` 1.5.3 | 22 et 23 déc. | moins de 7 jours | 30 déc. |
| Rust 1.101.0, wasm-bindgen 0.2.131 (avec `js-sys` 0.3.108, `wasm-bindgen-futures` 0.4.81 et l'outil), Vite 8.4.6 | 24 déc. | moins de 7 jours | 31 déc. |
| `pastey` 0.2.4 | 25 déc. | moins de 7 jours | 1er janv. |
| TypeScript 7.1.2 | 17 déc. | avec elle, `svelte-check` 4.8.1 passe seul en mode expérimental et exige `@sveltejs/ts-content-mapper` (0.2.2, 21 décembre) : essayée puis retirée | décision du propriétaire |
| cosign 3.1.7 | 17 déc. | options de vérification changées ; ne se prouve pas sans vraie signature Sigstore ; installation à la main sur le serveur | avec la prochaine version, en préproduction |
| `modernc.org/libc` 1.83.5, `modernc.org/memory` 1.13.2 | 23 et 9 déc. | versions imposées par sqlite 1.64.0 (la dernière) | avec le prochain sqlite |
| 67 modules compilés dans Caddy | | versions choisies par Caddy 2.11.9 ; montée seulement pour une faille ou avec une nouvelle version de Caddy | nouvelle version de Caddy |

Non vérifié ici : `cargo audit` (non installé ; la CI le lance à chaque push). `govulncheck` : base lue sur
`storage.googleapis.com/go-vulndb` (même contenu que `vuln.go.dev`, refusé par le réseau de la session), mode binaire
sur le serveur construit, aucune faille ; la CI refait le contrôle.

## 31 décembre 2026

Revue : `docs/conception/revues/2026-12-31-revue-montees.md`. Même garde-fou : rien de publié après le 24 décembre.
Le tableau « Laissé » ci-dessus est remplacé par celui-ci.

**Monté** : tout ce que le tableau du 25 décembre donnait jusqu'au 31, soit Rust 1.101.0, wasm-bindgen 0.2.131 et
js-sys 0.3.108, `block-buffer` 0.12.3, `cipher` 0.5.3, `libc` 0.2.192, `rand_chacha` 0.10.1, `thiserror` 2.0.24, `uuid`
1.30.0, `tokio` 1.55.0 (hors compilation), `mapstructure` 2.6.0, `go-strftime` 1.2.2, Svelte 5.63.0 (`clsx` disparaît),
Vite 8.4.6, module Svelte de Vite 7.4.0, svelte-check 4.8.2, `tinyexec` 1.6.0, `tinybench` 6.2.6, `magic-string` 1.5.3,
gosec 2.31.0, règles Semgrep du 14 décembre.

**Contrôle hebdomadaire** (`securite.yml`) en échec le 28 décembre, sans vraie faille : outils en retard (gosec, cosign)
et listes d'exceptions en retard sur le code. Les nouveaux résultats sont relus un par un (faux positifs), et les
exceptions du code retiré sont enlevées : gosec 299 → 134, Semgrep 298 → 109. Le job `outils` reste rouge pour cosign.

**Laissé** :

| Quoi | À prendre |
|---|---|
| `pastey` 0.2.4, `cc` 1.16.0 | 1er janv. |
| `curve25519-dalek` 5.1.1 (correctif de compilation seulement) | 2 janv. |
| `go-strftime` 1.3.0, `tokio` 1.55.1, `proc-macro2` 1.0.113 | 3 janv. |
| `magic-string` 1.5.4 | 5 janv. |
| `serde_json` 1.0.158, `syn` 3.0.14, Svelte 5.64.0, image Go 1.27.5 reconstruite (30 déc.) | 6 janv. |
| `thiserror` 2.0.28, `uuid` 1.30.1, `bitflags` 2.13.4, wasm-bindgen 0.2.132 | 7 janv. |
| TypeScript 7.1.2 | quand svelte-check n'aura plus besoin d'un module expérimental |
| cosign 3.1.7 | avec la prochaine version, en préproduction |

Exception d'audit `RUSTSEC-2026-0173` réexaminée : `hpke-rs` 0.8.3, `libcrux-sha3` 0.0.13 et OpenMLS 0.10.0 sont encore
les dernières versions, aucune ne la lève. Elle reste.
