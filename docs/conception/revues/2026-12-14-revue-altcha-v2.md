# Revue de chaîne d'approvisionnement — `github.com/altcha-org/altcha-lib-go/v2` v2.5.0

> Faite le 14 décembre 2026, **avant** toute modification de `server/go.mod`. Motif : l'avis GO-2026-7011 sur `altcha-lib-go` v1.0.0 (point de `docs/suivi/reste-a-faire.md`). Conception : spécification §22 (D4), §24 (« ALTCHA … version ≥ 1.0.0, sel au format strict terminé par « & » »).

**Décision : passage à la v2 refusé.** La v2 n'est pas une nouvelle version de la même bibliothèque : c'est un **autre protocole** (ALTCHA v2, dérivation de clé et préfixe), sans aucune fonction au format v1 qu'utilisent le serveur, le site et, plus tard, les apps. La faille de la v1 est dans une fonction que le serveur n'appelle pas (prouvé par `govulncheck`, §2). Recommandation au propriétaire : **retirer la dépendance** et écrire les deux calculs du format v1 avec la bibliothèque standard de Go (§6, option B), ou, à défaut, garder la v1.0.0 avec une exception datée (option A).

## 1. Méthode

- Usage chez nous : `grep -rn altcha` dans `server/`, `web/src/`, `deploy/`, `engine/`, `.github/`.
- Avis : `govulncheck` v1.10.0 (version épinglée en CI), toolchain go1.27.5, base `https://storage.googleapis.com/go-vulndb` (stockage public de `vuln.go.dev`, qui est fermé depuis l'environnement de développement), `-show verbose` ; fiche source `data/reports/GO-2026-7011.yaml` du dépôt `github.com/golang/vulndb`.
- Versions et dates : `go list -m -versions`, `https://proxy.golang.org/<module>/@v/<version>.info`.
- Code : modules lus dans le cache (`/root/go/pkg/mod`) : `altcha-lib-go@v1.0.0` et `altcha-lib-go/v2@v2.5.0`, en entier pour les fichiers compilés (`altcha.go`, `algorithms.go`, `canonical_json.go`, `server_signature.go`, `verify_server.go`).
- Équivalence du format v1 : programme jetable hors du dépôt qui compare `CreateChallenge` v1.0.0 à `crypto/sha256` + `crypto/hmac` de Go (§6).

## 2. L'avis GO-2026-7011 (CVE-2026-103033, GHSA-gfwj-45pc-w6r5)

- **Symboles touchés** : `parseServerSignature` (interne), atteint par `VerifyServerSignature` et `VerifyServerSignatureSafe`. Effet : panique (écriture dans une table nil) sur un `VerificationData` mal encodé, avant la vérification de la signature. Ces fonctions servent au service payant ALTCHA Sentinel (signature d'un serveur ALTCHA tiers) ; nous ne l'utilisons pas.
- **Corrigé seulement en v2** (v2.1.0) : la base Go indique « Fixed in: N/A » pour le module v1, qui ne recevra plus de correctif.
- **Appels chez nous** : `server/internal/captcha/captcha.go` n'utilise que `CreateChallenge`, `ChallengeOptions`, `Challenge`, `Payload` et la constante `SHA256` ; `server/internal/api/handlers_share.go` n'utilise que le type `Challenge` (réponse de `GET /api/captcha`) ; les tests, `Challenge`. Aucun appel à `VerifyServerSignature*`, `VerifySolution*`, `SolveChallenge*`.
- **`govulncheck` sur `server/` (14 décembre)** : « Symbol Results : No vulnerabilities found » ; « Your code is affected by 0 vulnerabilities » ; GO-2026-7011 listé seulement dans « Package Results » (paquet importé, fonction jamais appelée). Le job `govulncheck` de la CI reste donc vert.
- **Mais** le tableau de bord d'administration (`deploy/dependances.sh`, interrogation OSV au niveau du module, sans analyse des appels) l'affiche en rouge, ce qui a fait naître le point de suivi.

## 3. Le module v2

| Élément | Valeur |
|---|---|
| Chemin | `github.com/altcha-org/altcha-lib-go/v2` (sous-dossier `v2/` du même dépôt) |
| Versions publiées | v2.4.0 (2026-10-03), v2.4.1 (2026-10-18), **v2.5.0 (2026-11-17, dernière)** ; plus de 7 jours (règle §24) |
| Versions retirées | `retract [v2.0.0, v2.3.0]` dans son `go.mod` : « VerifySolution can accept unverified solutions (missing DeriveKey or HMACSignatureSecret) ». Une faille d'acceptation de solutions non vérifiées dans les premières v2 : signe d'une branche récente qui se stabilise encore |
| Licence | MIT, Copyright (c) 2023 Daniel Regeci (`LICENSE.txt` à la racine du dépôt, commit `884e792` de v2.5.0) ; **le zip du module v2 ne contient pas de fichier de licence** (à joindre à `THIRD_PARTY_LICENSES.md` à la main si on l'adoptait) |
| Mainteneur | organisation `altcha-org` (Daniel Regeci), le même que pour la v1 |
| `go` exigé | 1.25.0 (compatible avec `go 1.26.0` et go1.27.5) |
| Dépendances | `golang.org/x/crypto` v0.54.0, `golang.org/x/sys` v0.47.0 (indirect). Aucun module nouveau pour le serveur, qui a déjà x/crypto v0.59.0 et x/sys v0.50.0 (gardées par la sélection minimale de Go). **Mais** `algorithms.go` importe `x/crypto/argon2`, `pbkdf2` et `scrypt`, qui seraient compilés dans le binaire alors qu'aujourd'hui seul `x/crypto/ocsp` l'est (go-webauthn) |
| Réseau | `verify_server.go` (même paquet, donc compilé) contient un client HTTP sortant (`net/http`, `VerifyServer` vers ALTCHA Sentinel). Inatteignable si on ne l'appelle pas, mais `TestNoOutgoingHTTP` ne lit que nos sources : du code d'appel sortant entrerait dans le binaire sans garde-fou automatique |

## 4. Différences de format entre v1 et v2 (bloquant)

| | v1 (aujourd'hui, site et serveur) | v2 |
|---|---|---|
| Défi | `{algorithm, challenge, maxNumber, salt, signature}` | `{parameters: {algorithm, nonce, salt, cost, keyLength, keyPrefix, keySignature?, memoryCost?, parallelism?, expiresAt?, data?}, signature}` |
| Travail demandé | trouver `n ≤ maxNumber` tel que `hex(SHA-256(sel ‖ décimal(n))) = challenge` | trouver un compteur tel que `KDF(sel, nonce ‖ compteur)` commence par `keyPrefix` (KDF : SHA itéré, PBKDF2, scrypt ou Argon2id ; compteur en uint32 gros-boutiste par défaut, décimal en option) |
| Signature | `hex(HMAC-SHA-256(clé, challenge))` | `hex(HMAC-SHA-256(clé, JSON canonique des paramètres))` (tri des clés à la manière de JavaScript, `canonical_json.go`, 370 lignes) |
| Sel | chaîne libre : chez nous `<24 hex>.<16 hex de liaison>.<niveau>?expires=<10 chiffres>&` | **hexadécimal décodé en octets** : notre sel structuré (liaison à la connexion, niveau, expiration) n'y tient plus ; il faudrait le déplacer dans `data` |
| Expiration | dans le sel (`?expires=`), vérifiée par nous | champ `expiresAt` |
| Solution envoyée | `base64(JSON {algorithm, challenge, number, salt, signature, took})` | `{challenge, solution: {counter, derivedKey, time}}` |
| Difficulté | `maxNumber` (20 000 × 2^niveau, moyenne connue) | `cost` et longueur du préfixe (difficulté probabiliste, sans borne haute) |

Aucune fonction de la v2 ne produit ni ne vérifie le format v1. Passer à la v2 voudrait dire changer de protocole : réécrire `web/src/captcha/search.ts` et le Worker (et son empreinte vérifiée, `pow-source.verified.ts`), `server/internal/captcha` (sel, niveau, liaison, usage unique), tous les tests serveur qui résolvent un défi (`api_test.go`, `antirobot_test.go`, `captcha_test.go`…), `deploy/shhcheck` (`compte_test.go`, `salonws_test.go`), `deploy/test-restauration.sh`, la spécification §22 et §24, et, plus tard, le solveur du moteur Rust des apps. Un site resté ouvert pendant la mise à jour échouerait aussi. Tout cela pour une faille dans une fonction que nous n'appelons pas : **disproportionné**, et contraire à la priorité « simplicité ».

Algorithmes : la v2 garde SHA-256 et HMAC-SHA-256 par défaut, mais ajoute SHA-1, SHA-512, PBKDF2, scrypt et Argon2id, que la spécification ne demande pas.

## 5. Ce que fait vraiment la v1 pour nous

Dans `CreateChallenge` v1.0.0, avec `Salt` et `Number` fournis (vérification) ou `MaxNumber` (émission) :

1. sel ← sel + `?expires=<unix>` (si `Expires`), puis `&` final s'il manque (correctif GO-2025-4239) ;
2. `challenge = hex(SHA-256(sel ‖ décimal(n)))` (`n` tiré par `crypto/rand` à l'émission) ;
3. `signature = hex(HMAC-SHA-256(clé, challenge))`.

Le reste (format strict du sel, liaison, niveau, expiration, usage unique, comparaisons à temps constant `hmac.Equal`) est déjà dans notre code (`captcha.go`). Vecteur relevé avec la v1.0.0 (programme jetable) :

- clé `cle-d-essai`, sel `000102030405060708090a0b.0011223344556677.3`, `Expires` = 1800000000, `Number` = 12345 ;
- sel rendu `000102030405060708090a0b.0011223344556677.3?expires=1800000000&` ;
- `challenge` = `9df6d2e3ce909011a9bf77661c0d08ad8145a14e1a098f42688c8cce1e13fbc7` ;
- `signature` = `5808168c643d6810d1e18d1192b519b47cb210109341f58e59fb3ea3968ef75f` ;
- `crypto/sha256` + `crypto/hmac` de Go donnent exactement les mêmes valeurs (vérifié).

## 6. Recommandation (à décider par le propriétaire)

- **Option B, recommandée — retirer `altcha-lib-go`** (gravité du problème traité : faible ; gain : une dépendance en moins, l'alerte du tableau de bord disparaît, format inchangé pour le site et les apps). Remplacer, dans `server/internal/captcha`, l'appel à `CreateChallenge` par les deux lignes du §5 avec `crypto/sha256` et `crypto/hmac` (déjà importés par ce fichier pour la liaison) et `crypto/rand` pour `n` (`rand.Int` borné, comme la v1) ; définir nos propres types `Challenge` et `Payload` avec les mêmes noms JSON ; figer le vecteur du §5 dans `captcha_test.go` pour prouver que rien ne change. Ce n'est pas une crypto nouvelle : c'est le format ALTCHA v1 composé de deux primitives de la bibliothèque standard, comme le fait déjà le site avec `crypto.subtle` (`search.ts`). Comme la règle « aucune crypto maison » est stricte, **ce choix demande l'accord du propriétaire** ; il faudra alors aussi mettre à jour la spécification §24 (ligne « ALTCHA | `altcha-lib-go` ») et `THIRD_PARTY_LICENSES.md`.
- **Option A — garder la v1.0.0** : sans risque aujourd'hui (aucun appel), mais module abandonné (« Fixed in: N/A ») et ligne rouge permanente dans le tableau de bord. Une exception dans `deploy/osv-exceptions.txt` ne suffit pas telle quelle : `deploy/test-dependances.sh` (§5) exige que ce fichier ait **exactement** les mêmes avis que `engine/.cargo/audit.toml` (RustSec seulement) ; il faudrait d'abord y admettre des avis Go (`GO-…`), avec leur propre date de réexamen.
- **Option C — passer à la v2 : déconseillée** (§3, §4) : changement de protocole sur le site, le serveur, les tests de production et les futures apps ; code d'appel réseau et KDF inutiles compilés dans le binaire ; branche v2 dont les premières versions ont été retirées pour une faille de vérification.

## 7. Signalements

- **Faible, exploitation** (`deploy/dependances.sh`, tableau de bord) : l'analyse OSV au niveau du module ne distingue pas une fonction appelée d'une fonction présente ; GO-2026-7011 y reste rouge tant que l'option A ou B n'est pas tranchée. Correction : option B.
- **Faible, documentation** (spécification §24, ligne « ALTCHA ») : la règle « version ≥ 1.0.0 » ne dit pas que la v2 est un autre protocole ; à préciser (« v1 seulement, format v1 ») ou à remplacer si l'option B est retenue.
- **Faible, apps (D42-20)** : le moteur Rust devra résoudre le format v1 (SHA-256 de `sel ‖ décimal(n)`), pas celui de la v2 ; un vecteur commun (celui du §5 suffit) est à ajouter aux vecteurs de test partagés le moment venu.

## 8. Décision du 14 décembre : option B appliquée

Le propriétaire a retenu l'option B le jour même. `github.com/altcha-org/altcha-lib-go` est retiré de `server/go.mod` et `go.sum` ; `server/internal/captcha/captcha.go` fait les deux calculs du §5 avec `crypto/sha256`, `crypto/hmac` et `crypto/rand` (`rand.Int` borné à `maxNumber` compris, comme la v1), avec ses propres types `Challenge` (mêmes noms JSON) et `solution`. Avant le retrait, un test jetable a comparé le nouveau code à `CreateChallenge` v1.0.0 (sels, nombres de 0 à 2^62 et négatifs, expirations : sel rendu, défi, signature et JSON identiques) et fait vérifier 20 défis émis par `VerifySolution` v1.0.0 ; `TestVecteursV1` fige le vecteur du §5 et deux autres relevés avec la v1.0.0. Le site, `deploy/shhcheck` et les tests ne changent pas. Spécification §24 et `THIRD_PARTY_LICENSES.md` mis à jour. Reste le signalement « apps (D42-20) » du §7 (vecteur commun pour le moteur Rust).
