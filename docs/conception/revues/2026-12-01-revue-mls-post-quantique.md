# Revue : suite MLS post-quantique du salon (D42-48, 1er décembre 2026)

## Décision

Le salon passe de la suite MLS 0x0001 (X25519, AES-128-GCM, SHA-256, Ed25519) à la suite hybride
**MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519** (code provisoire 0x004E du brouillon IETF ; d’abord 0x004F, la même en AES-128, puis 0x004E le jour même, D42-49, pour AES-256 partout
`draft-ietf-mls-pq-ciphersuites`). But : qu'un enregistrement du trafic fait aujourd'hui ne puisse pas
être déchiffré plus tard avec un ordinateur quantique (« harvest now, decrypt later »).

## Chaîne d'approvisionnement

- **Aucune crate compilée nouvelle.** `openmls_rust_crypto` 0.6.0 active toujours la feature
  `experimental` de `hpke-rs` : `ml-kem` 0.3.4 et `x-wing` 0.1.1 (RustCrypto, dépôt `KEMs`) étaient déjà
  compilés. Vérifié le 1er décembre : la liste des crates de `cargo tree -p shhdrop-salon -e normal`
  est identique avant et après, en natif et pour `wasm32-unknown-unknown`.
- **Cargo.lock inchangé.** La feature `draft-ietf-mls-pq-ciphersuites` est activée sur
  `openmls_traits`, `openmls_rust_crypto` et `openmls_basic_credential`, **pas** sur `openmls` : sur
  `openmls`, elle ajoutait au Cargo.lock des dépendances facultatives jamais compilées
  (`openmls_libcrux_crypto` 0.4.0, `openmls_sqlite_storage`, `openmls_test`, SQLite, libcrux), donc
  examinées par `cargo audit` pour rien (dont `libcrux-kem` et l'avis RUSTSEC-2026-0331). Conséquence :
  la liste des suites par défaut d'OpenMLS ne nomme pas 0x004E ; nos feuilles déclarent donc
  elles-mêmes leurs capacités (`capacites()` dans `engine/salon/src/groupe.rs`).
- **libcrux non utilisé** : la suite X-Wing 0x004D d'OpenMLS passe par `openmls_libcrux_crypto` ; la
  suite 0x004E (comme 0x004F), elle, est servie par `openmls_rust_crypto` (RustCrypto), conforme à la règle du projet.
  **Correction du 14 décembre 2026** : c'était inexact. `hpke-rs` 0.7.0, tiré par `openmls_rust_crypto`,
  dépend obligatoirement de `libcrux-sha3` 0.0.10 et l'appelle (`src/kem.rs` l. 154 et 158 :
  `libcrux_sha3::shake256` sur la matière secrète `ikm`) pour dériver les paires de clés X-Wing, donc à
  chaque dérivation de clé HPKE de la suite 0x004E ; `cargo tree -i libcrux-sha3` le confirme
  (hpke-rs → openmls_rust_crypto → shhdrop-salon → shhdrop-salon-wasm). Aucune faille connue publiée sur
  cette crate ; hpke-rs 0.8 la garde (0.0.13). Décision du propriétaire (14 décembre) : exception écrite à la
  règle « jamais libcrux », limitée à `libcrux-sha3` (SHAKE256), à retirer dès qu'OpenMLS ou hpke-rs s'en
  passent ; réexaminée avec les exceptions de `cargo audit` (prochaine date : 15 janvier 2027).

## Risques

| Gravité | Risque | Décision |
|---|---|---|
| Moyenne | Code de suite **provisoire** (brouillon IETF) : il peut changer à la normalisation. | Accepté : les salons sont éphémères ; un nouveau code ne demandera que de changer `SUITE` pour les salons créés ensuite (site et apps partagent le moteur). **Correction du 24 décembre 2026** : c'était inexact. Le code est passé de 0x004E à 0x0011 avec OpenMLS 0.10.0, et `SUITE` ne suffit pas : la dérivation des clés X-Wing (`DeriveKeyPair`) change avec le brouillon HPKE, donc aussi la clé de demandes d'un compte et la clé de retour ; les états gardés sur l'appareil et les entrées d'annuaire de l'ancien format sont écartés. Depuis ce jour, l'état gardé et la clé de demandes portent un numéro de version, à monter au prochain changement (revue `docs/conception/revues/2026-12-24-revue-openmls-0-10.md`). |
| Basse | `ml-kem` 0.3 et `x-wing` 0.1 sont jeunes. | Hybride : la sécurité classique de X25519 reste entière si ML-KEM était cassé. Suivi par `cargo audit` à chaque envoi. |
| Basse | Signatures toujours Ed25519. | Elles ne protègent pas contre l'enregistrement ; ML-DSA (déjà dans `openmls_rust_crypto`) quand un ordinateur quantique deviendra une menace en direct. |
| Basse | Messages de contrôle 7 fois plus gros (jusqu'à 20 Ko). | Découpage en morceaux (`engine/salon/src/trame.rs`), serveur inchangé ; arrivées très rapprochées ralenties par la limite de 20 trames d'affilée par siège. |
| Information | Salons ouverts avant la mise à jour. | Ils ne peuvent plus accueillir d'arrivant (KeyPackage d'une autre suite refusé) : à recréer. Préproduction seulement. |

## Preuves

- `cargo test -p shhdrop-salon` : 161 tests (dont 4 nouveaux sur le découpage, et tous les scénarios
  de groupe, d'exclusion et de rotation rejoués avec des Commits et Welcomes découpés).
- `web/ui-e2e/salon-moteur.spec.ts` : 10 membres dans Chromium en 671 ms (limite 2 s) ; test croisé
  natif ↔ WebAssembly (Welcome, Commit, messages) au vert.
- `web/e2e/salon-flow.test.ts` : trois clients, vrai moteur, vrai serveur.
