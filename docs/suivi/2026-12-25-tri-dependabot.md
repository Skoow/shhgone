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
| 30 | `unicode-segmentation` | =1.13.3 → 1.14.0 | Cargo | non | 8 déc. | **Refusée sans décision du propriétaire** : version exacte, le découpage en graphèmes fait partie du format (deux clients qui ne comptent pas pareil se refusent des messages, `engine/salon/Cargo.toml`) |
| 16 | image `rust` | 1.99.1 → 1.100.0 | Docker | non (notes de version lues : 1.100.1 corrige une régression de la 1.100.0) | 12 nov. | **Attendre** : aucun correctif qui nous touche ; change tous les octets du moteur le lendemain du passage à OpenMLS 0.10, mesures de vitesse à refaire (conception du moteur) ; Rust 1.101.0 est sorti le 24 décembre : une seule montée, à part, après le 31 |

Une fois ces commits poussés, Dependabot ferme seul les demandes 40, 39, 37, 28 et 17. Restent la 30 et la 16.

## Autres montées vues en passant

- **Prise** : Playwright 1.66.1 (17 déc. ; navigateurs plus récents, motifs d'URL des routes).
- **Attendre, moins de 7 jours, aucune faille** : Svelte 5.63.0 (20 déc.), Vite 8.4.6 (24 déc.), module Svelte de Vite
  7.4.0 (21 déc.), svelte-check 4.8.2 (21 déc.), wasm-bindgen 0.2.131 (24 déc.), gosec 2.31.0 (22 déc.).
- **Attendre** : TypeScript 7.1.2 (17 déc.) : version mineure, notes de version illisibles depuis la session de
  développement (GitHub refusé pour ce dépôt).
- **Serveur, relais TURN, Caddy** : aucune dépendance directe en retard.
- **Prise** : Semgrep 1.190.0 (17 déc.) : mêmes 298 résultats que la 1.187.0, tous relus ; les 8 qui sortaient des
  exceptions sont des faux positifs sur des lignes changées depuis le 28 novembre (`web/src/app/router.svelte.ts`,
  `web/src/i18n/format.ts`, `web/src/storage/idb.ts`, deux tests), ajoutés sous leur motif dans
  `deploy/analyse/semgrep-acceptes.txt`, et les 5 exceptions qui ne servaient plus sont retirées.
- **Attendre, décision** : règles `semgrep/semgrep-rules`, laissées au commit du 10 novembre. Celles du 14 décembre ne
  changent qu'une règle pour nous (taille de clé RSA conseillée : 3072 bits au lieu de 2048) et donnent 2 résultats de
  plus : la clé RSA 2048 bits des jetons anonymes (`server/internal/paiement/jetons.go`), taille fixée par la RFC 9578
  type 2, et une clé de test (`server/internal/compte/webauthntest`). À accepter sous ce motif en montant les règles.

## Versions exactes, à ne pas bouger sans revue

Rien de proposé pour OpenMLS 0.10.0, hpke-rs 0.8.3, libcrux-sha3 0.0.13, blind-rsa-signatures 0.19.0, circl 1.6.5,
go-webauthn 0.18.2 ni pion/turn : aucune version plus récente, sauf ci-dessous.

- **Dépendances de go-webauthn** (revue du 22 novembre) : cbor 2.10.0, mapstructure 2.6.0, go-webauthn/x 0.4.1, jwt
  5.4.0, x/crypto 0.62.0. À relire : notes de version, avis de la base Go, et si le code touché est atteint
  (métadonnées FIDO et attestation TPM ne le sont pas).
- **`Cargo.lock` du moteur** (revue du 24 décembre, sommes de contrôle relevées) : 28 crates indirectes ont une version
  plus récente, dont ml-kem 0.3.8, ml-dsa 0.1.3, module-lattice 0.2.7, crypto-bigint 0.7.12, keccak 0.2.4, cipher 0.5.3,
  rand 0.10.5, rand_chacha 0.10.1 et zerocopy 0.8.66. À relire : différences de source des crates de chiffrement, puis
  vecteurs communs et `cargo audit`. `getrandom` =0.4.3 → 0.4.4 (7 déc.) : source d'aléa, même relecture.
- **modernc.org/libc et voisines** : versions imposées par sqlite 1.64.0, à ne monter qu'avec lui.

Non vérifié ici : `govulncheck` (base `vuln.go.dev` refusée par le réseau de la session) et `cargo audit` (non
installé) ; la CI les lance à chaque push.
