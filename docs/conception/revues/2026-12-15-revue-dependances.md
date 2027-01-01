# Revue des dépendances (chaîne d'approvisionnement) — 15 décembre 2026

> Demande du propriétaire : revoir toutes les bibliothèques, retirer celles qui ne servent pas, réduire la surface d'attaque. Les revues déjà faites ne sont pas refaites : `2026-11-22-revue-go-webauthn.md` (go-webauthn et ses dépendances), `2026-12-01-revue-mls-post-quantique.md` (OpenMLS, hpke-rs, libcrux-sha3), `2026-12-14-revue-altcha-v2.md` (ALTCHA, retiré depuis). Les versions épinglées par décision du propriétaire ne sont pas changées.

## 1. Méthode et couverture

| Écosystème | Fichiers | Avis (outil, résultat) | Autres critères |
|---|---|---|---|
| npm | `web/package.json` + `package-lock.json` (135 paquets), `web/tools/svelte-check` (28 paquets) | `npm audit --package-lock-only` : « found 0 vulnerabilities » (les deux) | usage (`grep` des imports), mainteneurs et date de dernière publication (`npm view`), scripts d'installation (`hasInstallScript` du verrou : aucun) |
| Go | `server/go.mod`, `deploy/shhcheck/go.mod` | `govulncheck` v1.10.0, go1.27.5, `-show verbose`, base `storage.googleapis.com/go-vulndb` : « No vulnerabilities found » (les deux, y compris au niveau paquet et module) | usage, dernière version (`proxy.golang.org/<module>/@latest`) |
| Rust | `engine/**/Cargo.toml`, `Cargo.lock` (242 crates, 237 de crates.io) | `cargo-audit` 0.23.0 (version de la CI), `--deny warnings` : sortie 0 ; seuls les 5 avis déjà exceptés dans `engine/.cargo/audit.toml` (réexamen au plus tard le 15 janvier 2027) | usage par crate, fonctions activées (`cargo tree -e features`), doublons (`cargo tree -d`) |

Non évaluable : OSV (`api.osv.dev`) est fermé depuis l'environnement de développement (le contrôle croisé n'a pas été fait) ; scripts de compilation `build.rs` des crates (cargo n'a pas d'équivalent de `hasInstallScript`) ; registres Go et crates.io ne publient pas de liste de mainteneurs comparable à npm.

## 2. Changements faits

| Endroit | Changement | Preuve |
|---|---|---|
| `engine/wasm/Cargo.toml` | `js-sys` sans ses fonctions par défaut, avec `std` seulement : la fonction `unsafe-eval` (liaisons de `eval` et du constructeur `Function`) n'est plus compilée dans le moteur des partages, chargé par toutes les pages de partage | `cargo tree -p shhdrop-wasm -e features -i js-sys` : plus de `unsafe-eval` ; `.wasm` de même taille (538 704 octets) |
| `engine/salon/Cargo.toml` | `unicode-script` et `unicode-security` passent en `[dev-dependencies]` : le code du salon ne les appelle plus (la règle du pseudo est dans `shhdrop-core`, `texte.rs`), seul `tests/vecteurs.rs` lit leur version Unicode | aucune ligne de `salon/src` ne les cite ; `Cargo.lock` inchangé |

Tests : `npm test` (250 fichiers, 2 806 tests), `npm run check` (0 erreur, 0 avertissement), `npm run build`, `cargo test` et `cargo clippy -D warnings` de `shhdrop-salon` et `shhdrop-wasm` (hôte et wasm32) : verts.

## 3. Site (npm)

| Dépendance | Usage | Mainteneurs npm | Risque | Décision |
|---|---|---|---|---|
| `svelte` 5.59.2 | interface | 3 | compilé dans le site | garder |
| `pdfjs-dist` 6.5.438 | aperçu PDF (`src/viewers/pdf-frame`, cadre isolé) | 5 | tire `@napi-rs/canvas` (binaire natif facultatif, Node seulement, jamais dans le site ; installé par `npm ci --ignore-scripts` sans rien exécuter) | garder ; voir §6, point 3 |
| `@sveltejs/vite-plugin-svelte`, `vite`, `vitest`, `typescript` 7.0.2 | build, tests, types | 3, 3, 5, 7 | outils de build, rien dans le site | garder |
| `@playwright/test`, `@axe-core/playwright` | tests navigateur, accessibilité | 5, 5 | tests seulement | garder |
| `happy-dom` | DOM des tests unitaires | **1** | un seul compte de publication ; tests seulement, jamais dans le site | garder, version exacte |
| `@types/node` | types des scripts et tests (`tsconfig` : `types: ["node"]`) | 1 (compte « types » de Microsoft, DefinitelyTyped) | types seulement | garder |
| `@fontsource-variable/mona-sans`, `@fontsource-variable/jetbrains-mono` | polices copiées en local (`scripts/copy-fonts.mjs`) | 2, 2 | servies par notre domaine (aucune ressource tierce) | garder |
| `svelte-check` 4.7.8 (+ `typescript` 6.0.3) | `npm run check` (outil à part : il lui faut l'API JavaScript de TypeScript 6) | 2 | outil seulement | garder |

Toutes les dépendances directes sont utilisées. Aucun script d'installation dans les deux verrous. Versions plus récentes publiées (non montées ici, Dependabot et la règle des 7 jours s'en chargent) : svelte 5.61.0, vite 8.4.3, @playwright/test 1.66.0, @sveltejs/vite-plugin-svelte 7.3.3, svelte-check 4.8.0.

## 4. Serveur et relais (Go)

| Module | Usage | Dernière version | Risque | Décision |
|---|---|---|---|---|
| `github.com/cloudflare/circl` v1.6.5 | jetons anonymes (`blindsign/blindrsa`), épinglé | v1.6.5 | exception écrite des règles | garder |
| `github.com/coder/websocket` v1.8.15 | WebSocket du salon et des appels | v1.8.16 (4 décembre) | aucun avis | garder ; montée par Dependabot |
| `github.com/go-webauthn/webauthn` v0.18.2 | passkeys ; tire jwt, go-tpm, mapstructure, msgp, uuid, cbor | v0.18.2 | revu le 22 novembre | garder |
| `golang.org/x/sys` v0.50.0 | `Statfs`, `Fallocate`, `prctl`, terminal (5 fichiers) | v0.51.0 | projet Go ; le retirer ne retirerait pas le module (modernc, circl, go-webauthn le tirent) | garder |
| `modernc.org/sqlite` v1.63.0 | base (Go pur, sans cgo) ; tire libc, mathutil, memory, go-humanize, bigfft | v1.64.0 (1er décembre) | arbre transitif large, mais sans cgo ni code C à compiler | garder ; montée par Dependabot |
| `github.com/pion/turn/v4`, `pion/stun/v3`, `pion/logging` (shhcheck) | vérification du relais TURN | — | aucun avis | garder |

## 5. Moteur (Rust)

Toutes les dépendances directes sont utilisées, sauf les arêtes déclarées pour activer une fonction (`blake2` et `hmac` dans `shhdrop-core` pour `zeroize`, `getrandom` dans `shhdrop-jetons-wasm` et `getrandom02` dans `shhdrop-salon` pour l'aléa du navigateur), qui sont voulues et commentées. Les fonctions par défaut sont déjà coupées pour toutes les crates de crypto.

Doublons de `cargo tree -d` : deux générations de RustCrypto (aead, aes, aes-gcm, cipher, digest, hkdf, hmac, sha2, curve25519-dalek, x25519-dalek, rand_core…), l'ancienne tirée par OpenMLS 0.9.2 et openmls_rust_crypto 0.6.0 ; `syn` 2 et 3 (compilation seulement). Rien à faire tant qu'OpenMLS n'a pas de version stable plus récente (même réexamen que `audit.toml`).

## 6. Points pour le propriétaire

1. **Faible — `unsafe-eval` de js-sys reste dans les modules du salon et des jetons.** `getrandom` 0.2 (feature `js`, OpenMLS) et 0.4 (`wasm_js`) demandent `js-sys` avec ses fonctions par défaut ; Cargo les unifie. Les liaisons non appelées ne sont pas importées par le `.wasm` (wasm-bindgen n'importe que ce qui sert) et la CSP du site interdit `eval` : aucun effet aujourd'hui. Recommandation : ne rien changer ; revoir avec la prochaine version d'OpenMLS.
2. **Faible — cinq avis RustSec exceptés** (crypto-bigint 0.5.5, libcrux-kem 0.0.9 ×2, proc-macro-error2, curve25519-dalek 4.1.3) : inchangés, justifiés dans `engine/.cargo/audit.toml`, tous liés à OpenMLS 0.9.2. Recommandation : garder la date de réexamen du 15 janvier 2027.
3. **Faible — `@napi-rs/canvas`** (dépendance facultative de `pdfjs-dist`, binaire natif pour Node) est téléchargé par `npm ci` sur la CI et en local, sans jamais être exécuté ni livré. npm ne permet pas d'omettre une seule dépendance facultative (`--omit=optional` retirerait aussi les binaires nécessaires de rolldown et de TypeScript 7). Recommandation : garder `--ignore-scripts` partout (déjà le cas dans `ci.yml`) et ne rien changer.
4. **Faible — `happy-dom`, un seul compte de publication npm.** Outil de test seulement, version exacte, verrou avec empreintes. Recommandation : garder.
5. **Information — environnement de développement** : le Go installé par défaut est go1.24.7 ; `go run …govulncheck@v1.10.0` échoue tant que `GOTOOLCHAIN=go1.27.5` n'est pas donné (la CI, avec `setup-go` sur `go.mod`, n'est pas touchée). `api.osv.dev` est fermé ; `deploy/dependances.sh` l'interroge sur le serveur, pas ici.
