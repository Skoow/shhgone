# Revue de chaîne d'approvisionnement : montées du 25 décembre 2026

> Décision du propriétaire (25 décembre 2026) : « Mets tout à jour, l'app n'est pas lancée, si des changements
> interviennent c'est le moment. » Tout ce qui est en retard est monté, y compris ce qui change un format ou les
> octets du moteur, et les versions exactes épinglées, avec la revue ci-dessous. Garde-fou gardé : une version publiée
> depuis moins de 7 jours n'est pas prise (aucune ne corrige une faille qui nous touche). Suivi et dates :
> `docs/suivi/2026-12-25-tri-dependabot.md`.

**Décision : acceptées**, sauf trois montées laissées (§7). Aucune bibliothèque de chiffrement nouvelle, aucune crate
libcrux nouvelle (seule `libcrux-sha3` 0.0.13, déjà autorisée, inchangée), aucun avis de sécurité sur une version
retenue.

## 1. Méthode

- Dates et éditeurs : API de crates.io (`created_at`, publication par un compte ou par « trusted publishing » depuis
  le dépôt GitHub du projet, avec le commit), `proxy.golang.org/<module>/@v/<version>.info`, `npm view <paquet> time`,
  `static.rust-lang.org` pour Rust. Heure de la revue : 25 décembre 2026, 9 h UTC ; une version est prise si elle a été
  publiée le 18 décembre à 9 h UTC au plus tard.
- Lecture : `diff -ruN` des sources de l'ancienne et de la nouvelle version (registre de Cargo, cache des modules Go),
  journal des modifications de chaque crate, manifestes (`Cargo.toml`, `go.mod`) pour les dépendances nouvelles,
  `build.rs`, lignes `unsafe` ajoutées, puis recherche dans les lignes ajoutées de : lancement de programme, réseau,
  fichiers, variables d'environnement, `include_bytes`, `extern "C"`, `asm!` (Rust) ; `os/exec`, `syscall`, `unsafe`,
  `func init()`, `go:linkname`, `net.Dial`, `net/http`, `os.Getenv`, adresses en dur (Go).
- Avis : base Go (`storage.googleapis.com/go-vulndb`, index du 16 décembre 2026) lue pour chaque module, et
  `govulncheck` v1.11.0 en mode binaire sur le serveur construit : « No vulnerabilities found ». `cargo audit` n'est
  pas installé sur le poste : la CI le lance au push (job `engine`). `npm audit` : 0 faille.
- Preuve : vecteurs communs relus par les tests du moteur, du site et du serveur (§6).

## 2. Rust 1.99.1 → 1.100.1

Publiée le 27 novembre 2026 par le projet Rust (1.100.0 : 12 novembre). Image `rust:1.100.1-slim-bookworm`, empreinte
`sha256:47145dcd375f5f2a29b245a79009b5a341c6001cf42e9bff5f5e5ab9f4abf16a` relevée sur `registry-1.docker.io`. Notes de
version lues (`RELEASES.md`) :

- 1.100.1 corrige une régression de la 1.100.0 (types non reconnus comme `Iterator`).
- **Tables `char` de la bibliothèque standard en Unicode 18.0** (17.0 avant). Le moteur s'en sert pour
  `is_alphanumeric` et `to_lowercase` (clé d'unicité des pseudonymes, `engine/core/src/texte.rs`) ; `is_whitespace` et
  `is_control` ne changent pas d'une version d'Unicode à l'autre. Conséquence : un caractère attribué par Unicode 18
  compte désormais comme lettre ou chiffre. `engine/vectors/salon-v4.json` régénéré : seule la constante
  `rust_std_char` change (17 → 18), aucun cas `texte` ni `pseudo`. Les pseudonymes n'acceptent que des lettres
  latines, des chiffres, `-` et `_` (D42-47) : sans effet pour eux.
- Cargo : `cargo install` suit le verrou de l'archive par défaut (`--locked` devient sans effet, gardé) ; nouveau
  rangement des fichiers intermédiaires dans le dossier de sortie (les `.wasm` finaux restent au même endroit,
  `web/scripts/build-engine.mjs` inchangé).
- Rien d'autre ne nous touche (type `!` stabilisé, allocateurs, cibles).

Les trois `.wasm` changent d'octets (§6). Rust 1.101.0 (24 décembre) : pas avant le 31 décembre.

## 3. `engine/Cargo.lock`

### 3.1 Crates de chiffrement (compilées dans le moteur, site et apps)

| Crate | Avant → après | Publiée | Éditeur | Ce qui change (journal et diff lus) |
|---|---|---|---|---|
| `ml-kem` | 0.3.4 → 0.3.8 | 12 déc. | RustCrypto/KEMs (publication depuis le dépôt) | **Sécurité** : multiplications à durée fixe sur les coefficients secrets (Cortex-M3 en 0.3.5, RV32I en 0.3.7). NTT sur 16 bits ; AVX2 détecté à l'exécution (x86), NEON (AArch64) ; matrice publique gardée en mémoire (4,5 Kio par clé ML-KEM-768) ; états Keccak en parallèle. Encodage des textes chiffrés corrigé pour les jeux de paramètres **sur mesure** seulement (ML-KEM-768 inchangé). Dépendances ajoutées : `keccak` (feature `parallel`) et `cpufeatures`, toutes deux RustCrypto et déjà dans l'arbre. `unsafe` ajouté : intrinsèques AVX2 et NEON, conversions de vecteurs. |
| `module-lattice` | 0.2.4 → 0.2.7 | 12 déc. | RustCrypto/KEMs | **Sécurité** : arithmétique de Montgomery à durée fixe sur RV32I (0.2.6). Noyaux NTT partagés, encodages à largeur fixe. Aucun `unsafe` ajouté. |
| `ml-dsa` | 0.1.2 → 0.1.3 | 9 déc. | RustCrypto/signatures | **Sécurité** : plus de multiplication longue dépendant des opérandes sur les coefficients secrets (Cortex-M3). Compilée (tirée par `openmls_basic_credential`), non utilisée par nous (signatures Ed25519). |
| `keccak` | 0.2.2 → 0.2.4 | 16 déc. | RustCrypto/sponges | AVX2 et AVX-512 détectés à l'exécution sur x86-64, quatre états à la fois ; boucles déroulées en logiciel. `unsafe` ajouté : intrinsèques. Dépendance ajoutée : `hybrid-array` (déjà dans l'arbre). |
| `cpufeatures` | 0.3.1 → 0.3.2 | 9 déc. | RustCrypto/utils | Détection AVX-512 plus stricte (AVX2, FMA, F16C, état ZMM du système), bornes de CPUID vérifiées. **Script de build nouveau** (`build.rs`) : lance `rustc --print target-features` et écrit un fichier de macros dans `OUT_DIR` ; ni réseau, ni autre fichier. Natif seulement (absente du `.wasm`). |
| `crypto-bigint` | 0.7.11 → 0.7.12 | 7 déc. | RustCrypto/crypto-bigint | **Sécurité** : branche et allocation dépendant du module retirées de `BoxedMontyParams::new`. RSA aveugle des jetons. |
| `ctutils` | 0.4.8 → 0.4.9 | 6 déc. | RustCrypto/utils | Débordement d'indice empêché dans `CtLookup`. |
| `hybrid-array` | 0.4.15 → 0.4.16 | 9 déc. | RustCrypto/hybrid-array | Tailles LMS, `assume_init` en `const fn`. |
| `block-buffer` | 0.12.1 → 0.12.2 | 7 déc. | RustCrypto/utils | `Sealed::get_pos` marqué `unsafe` (interne). La 0.12.3 (18 décembre, 16 h UTC) a moins de 7 jours. |
| `rand` | 0.10.4 → 0.10.5 | 9 déc. | rust-random/rand | Corrections de `WeightedIndex` et `index::sample` (non utilisés par nous). |
| `hmac-sha256`, `hmac-sha512` | 1.1.15 → 1.1.17, 1.1.13 → 1.1.15 | 17 déc. | Frank Denis (`jedisct1`), auteur de `blind-rsa-signatures` | Longueur comptée sur 64 bits (juste au-delà de 4 Gio sur une cible 32 bits, dont wasm32). |
| `zerocopy`, `zerocopy-derive` | 0.8.65 → 0.8.66 | 25 nov. | google/zerocopy | Une ligne de `build.rs` (déclaration d'un `cfg`), macros. |
| `getrandom` | =0.4.3 → =0.4.4 | 7 déc. | rust-random/getrandom | **Source d'aléa.** Navigateur : `crypto.getRandomValues`, inchangé (une constante d'erreur déplacée). Linux et Android : inchangés. macOS : `CCRandomGenerateBytes` à la place de `getentropy` (iOS l'utilisait déjà). `r-efi` 6 → 7.2.0 (UEFI, jamais compilée chez nous). |

Les chemins AVX2 et AVX-512 sont exercés par les tests natifs (le poste et la CI ont AVX2), le chemin logiciel par les
tests du site (WebAssembly). **Limite** : le chemin NEON d'AArch64 (téléphones) n'est exercé par aucun de nos tests,
seulement par ceux de RustCrypto (signalement, §8).

### 3.2 Autres crates

`memchr` 2.8.4 (BurntSushi), `autocfg` 1.5.2 (cuviper, script de build), et, dans le verrou sans être compilées
(`cargo tree` ne les montre ni en natif ni en wasm32) : `cc` 1.15.0, `find-msvc-tools` 0.1.18, `prettyplease` 0.3.0
(passe à `syn` 3, déjà dans le verrou), `rustc-hash` 2.1.5, `tokio` 1.54.2. Rien trouvé à la recherche par motifs
(les lancements de programme ajoutés sont ceux de `rustc` dans `autocfg` et du compilateur C dans `cc`).

### 3.3 `unicode-segmentation` =1.13.3 → =1.14.0 (changement de format)

Publiée le 8 décembre 2026 par Manish Goregaokar (`Manishearth`, mainteneur de `unicode-rs`). Diff lu : tables
Unicode 18, règle GB9c d'Unicode 18 (`Linker Extend* × Consonant`, sans exiger de consonne avant), GB9b corrigée
(un contrôle après un caractère « Prepend » coupe), raccourci pour l'ASCII, un `assert!` remplacé par un retour.
Aucune dépendance, aucun `unsafe` ajouté.

Le comptage en graphèmes fait partie du format (limites de 2 000 graphèmes du texte, 2 à 24 du pseudonyme, 200 du
message de demande, « caractère visible »). Ce qui change :

- un virama et la consonne qui suit se collent à ce qui précède, même sans consonne avant : le texte témoin
  (`a` + U+094D + U+0915, 250 fois, puis 1 750 `a`) compte 2 000 graphèmes au lieu de 2 250, il est accepté ;
- les marques nouvelles d'Unicode 18 (U+05C8 par exemple) se lient au caractère précédent : seules, elles ne
  comptent plus comme caractère visible (`texte_invalide`).

Test `texte_graphemes_fixes` mis à jour, deux cas ajoutés aux vecteurs du salon
(`graphemes_2000_virama_sans_consonne_unicode_18`, `seulement_marque_unicode_18`), tous les autres cas inchangés. Le
site passe par le moteur (WebAssembly) pour ces règles : il compte pareil ; son compteur d'aide (`Intl.Segmenter`)
suit la version d'Unicode du navigateur. Conséquence écrite dans `docs/conception/specs/2026-11-11-salon-v3-design.md`.

## 4. Go

### 4.1 Serveur (`server/go.mod`) : dépendances de go-webauthn v0.18.2 (inchangé)

| Module | Avant → après | Publiée | Ce qui change (diff lu, hors tests) | Atteint chez nous |
|---|---|---|---|---|
| `github.com/fxamacker/cbor/v2` | v2.9.4 → v2.10.0 | 28 oct. | Décodage et encodage retravaillés (30 fichiers), `go 1.24`, v2.9.5 retirée par l'auteur. Aucune dépendance nouvelle. | oui (objet d'attestation, clés COSE) : tests du compte au vert |
| `github.com/go-webauthn/x` | v0.3.1 → v0.4.1 | 18 nov. | Paquet `revoke` réécrit (OCSP et CRL : cache, vérification de la portée) ; `x/crypto` 0.59.0 exigé. | non (`revoke` ne sert qu'aux métadonnées FIDO, `MDS` nil) ; `encoding/asn1` et secp256k1 inchangés |
| `github.com/golang-jwt/jwt/v5` | v5.3.1 → v5.4.0 | 30 nov. | 4 fichiers, 78 lignes (analyse, validation). | non (métadonnées FIDO) |
| `golang.org/x/crypto` | v0.59.0 → v0.62.0 | 15 déc. | `ssh` (ML-DSA, signatures composites), `nacl/box`. | non (seul `ocsp` est compilé, inchangé) |
| `github.com/tinylib/msgp` | v1.6.4 → v1.6.5 | 30 sept. | Générateur et limites de champs. | non (`SessionData` jamais sérialisée) |
| `github.com/philhofer/fwd` | v1.2.0 → v1.2.1 | 16 oct. | Lecture : octets lus rendus avant l'erreur ; `syscall.ESPIPE` reconnu ; `reflect` retiré. | non |
| `github.com/ncruces/go-strftime` | v1.1.0 → v1.2.1 | 10 déc. | 25 lignes. La v1.2.2 (18 décembre, 12 h UTC) a moins de 7 jours. | hors du binaire Linux |

Recherche par motifs : rien, sauf `net/http` dans `go-webauthn/x/revoke` (déjà présent, non atteint) et `syscall` dans
`fwd` (constante d'erreur). Base Go : aucun avis ouvert sur ces versions ; avis passés tous corrigés avant.
`go-viper/mapstructure/v2` v2.6.0 (20 décembre) attend ses 7 jours.

`modernc.org/sqlite` v1.64.0 est la dernière version ; son `go.mod` exige `modernc.org/libc` v1.80.1 et
`modernc.org/memory` v1.12.1 : les deux restent à ces versions (libc 1.83.5 et memory 1.13.2 existent, à ne monter
qu'avec un sqlite qui les demande).

### 4.2 Relais TURN (`deploy/shhcheck`) et Caddy (`deploy/caddy`)

- shhcheck : `github.com/pion/transport/v5` v5.1.6 → v5.1.7 (9 décembre ; 2 fichiers, `vnet` et utilitaires de test,
  29 lignes), `x/crypto` v0.62.0, `x/sys` v0.51.0. pion/turn, stun, dtls : déjà les dernières.
- Caddy : `x/crypto` v0.61.0 → v0.62.0. Les 67 autres modules compilés en retard restent ceux que Caddy 2.11.9
  choisit (§7).

## 5. Site et CI

- `@sveltejs/vite-plugin-svelte` 7.3.2 → 7.3.3 (3 décembre ; retire sa dépendance `deepmerge`), et, indirectes :
  `acorn` 8.19.2, `magic-string` 1.5.1, `tinyexec` 1.5.1, `ws` 8.23.3 (versions de plus de 7 jours, `npm update
  --before`). Outils de build et de test : les 178 fichiers du site construit sont identiques avant et après.
- ShellCheck 0.11.0 → 0.12.0 (3 décembre ; archive `sha256:28827970d4166f58329182a0593f506ea54b40e34f18414ff43392baff9dc754`).
  Quinze remarques nouvelles corrigées, dont une dans `deploy/urgence.sh` (un tube fini par `grep -q` sous
  `pipefail` : code de sortie soumis à une course).
- Actions GitHub : les sept actions épinglées sont à leur dernière étiquette, empreintes de commit vérifiées par
  `git ls-remote`. BuildKit, crane, govulncheck, cargo-audit, gitleaks : à jour.

## 6. Preuves

- Moteur (Rust 1.100.1, verrou final) : `cargo test --workspace --locked` 922 réussis, 0 échoué, 1 ignoré ;
  `cargo fmt --all --check` et `cargo clippy` (hôte et les quatre cibles wasm32 du Makefile) sans avertissement.
- Vecteurs communs : mêmes résultats avant et après pour tous les cas existants ; seuls changements de
  `salon-v4.json` : `rust_std_char` et `unicode_segmentation` (17 → 18), et les deux cas ajoutés.
- Site : `npm test` 276 fichiers, 3 316 tests ; `npm run check` 0 erreur ; `npm run build` et `check-dist` conformes ;
  e2e `compte-sees-nothing`, `contacts`, `transport` : 20 tests.
- Serveur : `go build`, `go vet`, `go test ./...` au vert (22 paquets) ; shhcheck : au vert ; Caddy :
  `deploy/test-proxy.sh` avec le binaire reconstruit, 89 contrôles, barrière de préproduction comprise.
- Vitesse, Argon2id natif (`cargo bench -p shhdrop-core`, médianes de 15 appels, poste partagé et bruyant) :
  151 et 160 ms en Rust 1.99.1 ; 125 et 168 ms juste après le passage à 1.100.1 ; 144, 159 et 173 ms avec le verrou
  final. Aucun écart qui sorte du bruit. La mesure dans le navigateur (`web/bench`) n'est pas refaite (§8).
- Octets des modules WebAssembly (bruts) : partages 543 650 → 544 759, salon 1 724 307 → 1 729 071, jetons
  178 395 → 178 564. Moteur des partages dans le site : 151 853 octets en brotli.

## 7. Montées laissées

| Quoi | Pourquoi | Quand |
|---|---|---|
| TypeScript 7.0.2 → 7.1.2 (17 déc.) | `tsc --noEmit` passe et le site construit est identique, mais avec TypeScript 7.1 dans `web/`, `svelte-check` 4.8.1 bascule seul sur son mode expérimental, qui exige `@sveltejs/ts-content-mapper` (0.2.2 du 21 décembre, 3 dépendances nouvelles) et une entrée `contentMappers` dans `tsconfig.json` : le contrôle des fichiers Svelte échoue sans cela. Notes de version de TypeScript illisibles d'ici (hôtes refusés). | Décision du propriétaire (§8) |
| cosign v3.1.6 → v3.1.7 (17 déc.) | Diff lu : les options de vérification changent (`--rekor-threshold`, `--timestamp-threshold`, anciennes options dépréciées), `pkg/cosign/verify.go` touché. Nos appels n'utilisent aucune option dépréciée, mais une vraie vérification Sigstore ne se prouve pas depuis ce poste, et la montée demande une installation à la main sur le serveur (`deploy/README.md`). | Avec la prochaine version, essai en préproduction |
| 67 modules compilés dans Caddy (quic-go 0.67, acmez 3.2, otel 1.48, cel-go…) | Ce sont les versions choisies et testées par Caddy 2.11.9 ; la règle écrite dans `deploy/caddy/go.mod` est de ne monter que pour une faille (govulncheck) ou avec une nouvelle version de Caddy. | Nouvelle version de Caddy, ou avis |
| Moins de 7 jours | Voir le suivi (dates) | 25 au 31 décembre, 1er janvier |

## 8. Signalements

| Gravité | Endroit | Problème | Correction proposée |
|---|---|---|---|
| Moyenne | `web/package.json`, `web/tools/svelte-check` | TypeScript 7.1 ne peut pas être pris sans changer la façon de contrôler les fichiers Svelte (mode expérimental, dépendance nouvelle et jeune). | Rester en 7.0.2 jusqu'à ce que `svelte-check` sorte ce mode de l'expérimental ; ou décider d'adopter `@sveltejs/ts-content-mapper` après sa propre revue. Dire à Dependabot d'ignorer `typescript` ≥ 7.1 d'ici là. |
| Moyenne | `deploy/provenance.sh`, `release.yml`, `verifier-site.yml`, `deploy/README.md` | cosign 3.1.7 a plus de 7 jours : `deploy/outils-a-jour.sh` le signalera chaque semaine. | Monter les cinq endroits ensemble (empreinte `51c91de4d1a42872db0067b48518175e8cb08f6c1d53c21bdc8cb1c552f53afe` du binaire linux-amd64, égale à `cosign_checksums.txt`), vérifier une version signée en préproduction, puis l'installation sur le serveur. |
| Basse | `THIRD_PARTY_LICENSES.md` | Aucun script ne le régénère ; il avait déjà dérivé (websocket v1.8.15, sqlite v1.63.0, x/sys v0.50.0 du serveur). Numéros corrigés à la main ici. | Un script qui écrit la liste depuis les trois verrous (`go list -deps`, `cargo tree`, `package-lock.json`) et un contrôle en CI. |
| Basse | CI | Le chemin NEON de `ml-kem` et `keccak` (téléphones) n'est exercé par aucun de nos tests. | Quand les apps arrivent, lancer `cargo test` du moteur sur un exécuteur AArch64. |
| Basse | `docs/conception/specs/2026-11-10-moteur-rust-1-chiffrement-design.md` §2 | La mesure de vitesse dans le navigateur citée date de Rust 1.99.1. | Refaire `web/bench/run.mjs` (3 tours) sur une machine calme ; mesure native au §6. |
| Basse | `.github/workflows/securite.yml` | Le commentaire du job `outils` ne cite pas ShellCheck, maintenant suivi par `deploy/outils-a-jour.sh` (fichier laissé : Semgrep y est en cours de montée). | Ajouter le nom au commentaire avec la montée de Semgrep. |
