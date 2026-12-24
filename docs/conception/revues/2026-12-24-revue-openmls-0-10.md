# Revue : OpenMLS 0.10.0 et openmls_rust_crypto 0.7.0 (24 décembre 2026)

**Pourquoi** : retirer les cinq exceptions de `cargo audit` (`engine/.cargo/audit.toml`, réexamen au
15 janvier 2027) en montant le salon d'OpenMLS 0.9.2 à 0.10.0, stable depuis le 22 décembre 2026.

## Verdict

**Montée non appliquée.** OpenMLS 0.10.0 change le format de notre suite post-quantique : rien de ce qui
existe (conversations, salons ouverts, KeyPackages publiés, clés de demandes, vecteurs communs) ne reste
lisible, et un client à jour ne parle plus à un ancien. Ce n'est pas une montée de dépendance mais un
changement de format, qui demande une conception, une migration et la décision du propriétaire.
Le dépôt reste en OpenMLS 0.9.2 ; les cinq exceptions restent, leurs raisons sont inchangées.

Côté chaîne d'approvisionnement, la revue ne trouve rien de bloquant (ci-dessous) : c'est le format qui bloque.

## Ce qui casse (mesuré)

Essai fait dans une copie de travail, puis annulé : versions montées, trois adaptations d'API, tests du salon.

| Gravité | Endroit | Problème |
|---|---|---|
| Bloquante | `openmls_traits` 0.7.0, `src/types.rs` | Le code de la suite `MLS_128_MLKEM768X25519_AES256GCM_SHA384_Ed25519` passe de **0x004E à 0x0011** (codes de `draft-ietf-mls-pq-ciphersuites-08`). Le code 0x004E n'existe plus dans OpenMLS 0.10. Il est écrit dans chaque KeyPackage, Welcome et contexte de groupe. |
| Bloquante | `hpke-rs` 0.8.3, `src/kem.rs` | `DeriveKeyPair` du KEM X-Wing change (`draft-ietf-hpke-pq` : la graine est étiquetée avant SHAKE256) et l'identifiant du KEM passe de 0x004D à 0x647a. Une même graine donne une autre paire de clés ; les clés HPKE qu'MLS tire des secrets de chemin diffèrent. |
| Bloquante | `engine/vectors/demande-v1.json` | Vecteur changé : 41 lignes (`cle_demandes`, `sig_cle_demandes`, `sig`). La clé de demandes d'un compte, tirée de sa graine d'identité (`engine/salon/src/demande.rs`), n'est plus la même. |
| Bloquante | `engine/vectors/salon-v3.json` | Vecteur changé : 10 lignes (`cle_retour`, `enonce_sha256`, un colis refusé), par la même dérivation (`engine/salon/src/description.rs`). |
| Information | tests du salon | 166 tests en échec sur 307 (141 au vert), la plupart en `MlsInterne` dès la création d'un groupe ou d'un KeyPackage. Cause non recherchée plus loin, l'essai s'arrêtant aux vecteurs ; piste : les capacités des feuilles n'ont plus de valeurs par défaut (#2205). |

Les vecteurs du dépôt n'ont pas été régénérés ni modifiés.

Les notes de version d'OpenMLS le disent elles-mêmes : les groupes d'une suite ML-KEM ou X-Wing ne peuvent pas
échanger avec OpenMLS 0.9.x, et les KeyPackages et l'état de groupe créés par ces versions ne sont pas
utilisables. Aucun outil de migration n'est fourni pour ce cas.

Conséquences chez nous si l'on montait tel quel :

- **Conversations** (état gardé sur l'appareil depuis le 15 décembre) : illisibles, à recréer une à une.
- **Salons ouverts** : perdus (ils sont éphémères, c'est le moindre mal).
- **KeyPackages et clés de demandes publiés sur le serveur** : périmés ; chaque compte doit republier, et
  les certificats de clé de demandes sont à refaire.
- **Client à jour et client ancien** : aucun échange possible, dans aucun sens.
- **Règles et conception** : `docs/regles-projet.md` et les spécifications nomment la suite 0x004E ; les apps
  futures doivent produire les mêmes vecteurs.

Ce qui ne change pas : la version du format de stockage d'OpenMLS (`CURRENT_VERSION` = 1 dans les deux
versions), `tls_codec` (0.5.0), les tailles (même KEM, mêmes algorithmes), les suites sans KEM post-quantique.

## Chaîne d'approvisionnement

Méthode : résolution réelle dans `engine/` (`cargo update` sur les quatre crates OpenMLS, puis
`ed25519-dalek` = 3.0.0 et `chacha20poly1305` = 0.11.0 pour ne pas garder deux versions), comparaison des deux
`Cargo.lock` et des arbres compilés (`cargo tree -p shhdrop-salon -e normal,build`, natif et
`wasm32-unknown-unknown`), lecture des sources téléchargées, API de crates.io pour les dates, les auteurs de
publication, les propriétaires et les sommes de contrôle. La skill d'audit de chaîne d'approvisionnement ne
couvre pas Rust : ses règles (mesurer, ne rien estimer) ont été suivies à la main. Non évalué : nombre de
téléchargements, comptes GitHub des auteurs, attestation de provenance (crates.io n'en publie pas).

### Âge des versions

| Crate | Publiée le | Âge au 24 décembre |
|---|---|---|
| `openmls` 0.10.0, `openmls_traits`, `openmls_rust_crypto`, `openmls_basic_credential`, `openmls_memory_storage` 0.7.0, `openmls_serialization_helpers` 0.1.1 | 22 décembre | **2 jours** |
| `hpke-rs` 0.8.3 | 17 décembre | 7 jours |
| `hpke-rs-crypto`, `hpke-rs-rust-crypto` 0.8.1, `libcrux-sha3` 0.0.13, `libcrux-intrinsics` 0.0.11, `libcrux-secrets` 0.0.9, `libcrux-traits` 0.0.11, `ecdsa` 0.17.1 | 9 décembre | 15 jours |
| toutes les autres | 25 octobre ou avant | 60 jours ou plus |

**Risque d'une version de 2 jours** : une version piégée ou fautive se découvre le plus souvent dans les
premiers jours ; personne d'autre ne l'a encore éprouvée en production ; un 0.10.1 de correction est probable.
Faits relevés : la 0.10.0 est sortie 12 heures après sa dernière préversion (rc.4, le matin du 22) ; elle est
publiée par le compte `keks`, alors que les 0.9.x et les rc.1 à rc.3 l'étaient par `kkohbrok` (les deux sont de
l'équipe : la crate appartient à `franziskuskiefer`, `raphaelrobert`, `kkohbrok` et aux équipes GitHub
`openmls:core` et `openmls:maintainers`). Le commit publié (`b6ba93c4`, lu dans `.cargo_vcs_info.json` des
trois crates) est bien celui de l'étiquette `openmls-v0.10.0` et de la branche `v0.10` du dépôt amont.
La règle des 7 jours n'est pas tenue : il faudrait une décision du propriétaire, comme pour Caddy le 22 décembre.

### Crates compilées : avant, après

153 crates compilées avant, 124 après en natif (135 pour le navigateur). Sommes de contrôle du `Cargo.lock`
d'essai comparées à celles de crates.io pour les 54 versions nouvelles : toutes identiques.

| Crate | Avant | Après | Publiée le | Publiée par (à défaut : propriétaires) | Remarques |
|---|---|---|---|---|---|
| `openmls` | 0.9.2 | 0.10.0 | 22 déc. | keks | ni `build.rs` ni `unsafe` |
| `openmls_traits` | 0.6.0 | 0.7.0 | 22 déc. | keks | dépendance nouvelle : `maybe-async` |
| `openmls_rust_crypto` | 0.6.0 | 0.7.0 | 22 déc. | keks | fournisseur toujours RustCrypto (`HpkeRustCrypto`) |
| `openmls_basic_credential` | 0.6.0 | 0.7.0 | 22 déc. | keks | |
| `openmls_memory_storage` | 0.6.0 | 0.7.0 | 22 déc. | keks | transitive, non utilisée par le salon |
| `openmls_serialization_helpers` | 0.1.0 | 0.1.1 | 22 déc. | keks | macro procédurale |
| `hpke-rs` | 0.7.0 | 0.8.3 | 17 déc. | jschneider-bensch | dépôt déplacé de `cryspen/hpke-rs` à `celabshq/libcrux` |
| `hpke-rs-crypto`, `hpke-rs-rust-crypto` | 0.7.0 | 0.8.1 | 9 déc. | jschneider-bensch | |
| `libcrux-sha3` | 0.0.10 | 0.0.13 | 9 déc. | jschneider-bensch | `build.rs` (choix SIMD par cible, 5 lignes `rerun-if` ajoutées) ; aucun `unsafe` |
| `libcrux-intrinsics` | 0.0.8 | 0.0.11 | 9 déc. | jschneider-bensch | même `build.rs` ; 196 `unsafe` avant et après |
| `libcrux-secrets` | 0.0.6 | 0.0.9 | 9 déc. | jschneider-bensch | 22 → 32 lignes `unsafe` |
| `libcrux-traits` | 0.0.8 | 0.0.11 | 9 déc. | jschneider-bensch | 4 `unsafe` avant et après |
| `libcrux-platform`, `hax-lib`, `hax-lib-macros` | 0.0.3, 0.3.7 | plus compilées | | | restent dans `Cargo.lock` |
| `ed25519-dalek` | 2.2.0 | 3.0.0 | 6 juil. | rozbb | épinglée par nous aussi (`engine/salon/Cargo.toml`) |
| `ed25519`, `signature` | 2.2.3, 2.2.0 | 3.0.0 | 3 mai | propriétaires : équipe RustCrypto | |
| `x25519-dalek` | 2.0.1 | 3.0.0 | | | la 3.0.0 était déjà compilée |
| `curve25519-dalek` | 4.1.3 et 5.1.0 | 5.1.0 seule | | | la 4.1.3 disparaît |
| `crypto-bigint` | 0.5.5 et 0.7.11 | 0.7.11 seule | | | la 0.5.5 disparaît |
| `p256`, `p384`, `k256`, `primeorder` | 0.13.x | 0.14.0 | juil. | propriétaires : équipe RustCrypto | suites non utilisées |
| `elliptic-curve`, `ecdsa`, `ff`, `group`, `rfc6979`, `sec1` | 0.13.8, 0.16.9, 0.13.1, 0.13.0, 0.4.0, 0.7.3 | 0.14.3, 0.17.1, 0.14.0, 0.14.0, 0.6.0, 0.8.1 | mars à déc. | propriétaires : équipes RustCrypto ; `ff` et `group` : ebfull | |
| `chacha20poly1305`, `chacha20`, `poly1305` | 0.10.1, 0.9.1, 0.8.0 | 0.11.0, 0.10.2, 0.9.1 | juin, juil. | tarcieri ; propriétaires : équipes RustCrypto | notre AEAD des trames : API « en place » dépréciée (avertissements, pas d'erreur) |
| **`maybe-async`** | absente | 0.2.11 | 15 mai | fMeow | **nouvelle**, macro procédurale, un seul propriétaire ; compilation seulement |
| **`primefield`** | absente | 0.14.0 | 24 juin | propriétaire : tarcieri | **nouvelle**, ni `build.rs` ni `unsafe` |
| **`wnaf`** | absente | 0.14.1 | 3 sept. | propriétaire : tarcieri | **nouvelle**, ni `build.rs` ni `unsafe` |
| anciennes lignées RustCrypto (`aead` 0.5, `aes` 0.8, `aes-gcm` 0.10, `cipher` 0.4, `digest` 0.10, `sha2` 0.10, `hkdf` 0.12, `hmac` 0.12, `generic-array`, `rand_core` 0.6, `rand_chacha` 0.3, `der` 0.7, `pkcs8` 0.10, `spki` 0.7…) | en double | retirées | | | une seule lignée reste |

`getrandom` 0.2 ne serait plus tirée que par notre propre ligne `getrandom02` (navigateur) : à retirer avec la
montée, `rand_core` 0.6 ayant disparu.

Présentes dans `Cargo.lock` mais jamais compilées (dépendances facultatives de `hpke-rs`, vérifié par
`cargo tree -i … --target all`) : `hpke-rs-libcrux` 0.8.3 et 17 crates `libcrux-*` (dont deux nouvelles,
`libcrux-hmac-drbg` 0.0.4 et `libcrux-p384` 0.0.4), `hax-lib` 0.4.2 et ses macros, `bindgen` 0.73.2,
`crabgrind` 0.4.0, `once_cell` 1.21.4.

### Réponses aux points demandés

- **libcrux toujours limité à `libcrux-sha3` ?** Oui. Seules `libcrux-sha3` et ses trois dépendances
  (`-intrinsics`, `-secrets`, `-traits`) sont compilées, une de moins qu'avant (`libcrux-platform`).
  `hpke-rs` 0.8.3 n'appelle libcrux qu'à un endroit hors tests : `libcrux_sha3::shake256_ema`
  (`src/kem.rs` l. 233), SHAKE256 de la graine des KEM post-quantiques. L'exception écrite garderait son sens,
  avec la version 0.0.13.
- **Le fournisseur reste-t-il RustCrypto ?** Oui (`openmls_rust_crypto` 0.7.0, `provider.rs` : `aes-gcm`,
  `chacha20poly1305`, `ed25519-dalek`, `hkdf`, `sha2`, `p256`, `hpke-rs-rust-crypto`).
- **La suite 0x004E est-elle prise en charge à l'identique ?** Non : mêmes algorithmes, mais autre code
  (0x0011) et autre dérivation des clés X-Wing.
- **Messages, KeyPackages, état stocké compatibles ?** Non pour notre suite (voir « Ce qui casse »).

### Notes de version utiles

- Cassant pour notre code, corrigé pendant l'essai : `export_secret` rend un `ExportedSecret` effacé à la
  destruction (au lieu d'un `Vec<u8>`) ; le stockage doit fournir `delete_all_encryption_epoch_key_pairs`.
- Rust minimal 1.94 (le dépôt est en 1.99.1). Mode asynchrone du stockage, facultatif, non activé.
- La 0.10.0 apporte des corrections de validation et de nettoyage du stockage absentes de la 0.9.2 (notes
  amont, section « Fixed »). Les trois avis de sécurité publiés par OpenMLS à ce jour
  (GHSA-gc79-23g3-8g52, GHSA-p276-g3f3-wwgh, GHSA-94v4-rg25-x625) sont déjà corrigés dans la 0.9.2 : rester
  en 0.9.2 ne laisse aucun avis OpenMLS connu ouvert.

## cargo audit

cargo-audit 0.23.0, base du 24 décembre (1 691 avis), sans fichier d'exceptions.

| `Cargo.lock` | Crates | Résultat |
|---|---|---|
| actuel (OpenMLS 0.9.2) | 242 | 4 failles (RUSTSEC-2026-0387, -0620, -0330, -0331) et 1 avertissement (RUSTSEC-2026-0173) : les cinq exceptions connues, rien de nouveau |
| d'essai (OpenMLS 0.10.0) | 216 | 0 faille, 1 avertissement : RUSTSEC-2026-0173 (`proc-macro-error2` 2.0.1, non maintenue, aucune version corrigée) |

Dans l'essai, `proc-macro-error2` reste tirée par `hax-lib-macros` 0.3.7 (`core-models` 0.0.7, sous
`libcrux-intrinsics` 0.0.11), qui n'est plus compilée du tout pour nos cibles : l'exception resterait, avec une
raison plus forte. La montée retirerait donc quatre exceptions sur cinq.

## Recommandation

1. **Ne pas monter maintenant.** Les cinq exceptions gardent leurs raisons (aucun chemin atteignable chez
   nous) et leur date de réexamen du 15 janvier 2027.
2. **Traiter la montée comme un changement de format**, à concevoir : nouveau code de suite (0x0011, lui-même
   encore provisoire selon OpenMLS), nouveaux vecteurs communs sous de nouveaux noms (les anciens ne sont
   jamais réécrits), republication des KeyPackages et des clés de demandes, sort des conversations existantes
   (recréation), refus propre entre client ancien et client à jour, mise à jour des règles et des
   spécifications qui nomment 0x004E.
3. **Attendre** au moins les 7 jours de la règle, et de préférence une 0.10.1.
4. **Au réexamen du 15 janvier** : si la montée n'est pas faite, prolonger les exceptions en renvoyant à cette
   revue, ou demander à OpenMLS une 0.9.3 qui accepte `hpke-rs` 0.8 sans changer la suite (peu probable).

## Signalements

| Gravité | Endroit | Problème | Correction proposée |
|---|---|---|---|
| Haute | `docs/conception/revues/2026-12-01-revue-mls-post-quantique.md`, tableau des risques | « Un nouveau code ne demandera que de changer `SUITE` pour les salons créés ensuite » : inexact depuis que les conversations sont gardées (15 décembre) et que la clé de demandes est tirée par `DeriveKeyPair` ; le brouillon change aussi la dérivation, pas seulement le code. | Écrire le risque tel qu'il est : tant que la suite est un brouillon IETF, chaque révision peut imposer une migration des conversations et des clés publiées. Prévoir un numéro de version de suite dans ce qui est publié. |
| Moyenne | `engine/.cargo/audit.toml`, en-tête | Le commentaire présente la montée comme le moyen de retirer quatre exceptions, sans dire qu'elle casse le format. | Ajouter un renvoi à cette revue (non fait ici : décision du propriétaire). |
| Moyenne | `engine/salon/src/demande.rs`, `description.rs` | Des clés durables (clé de demandes d'un compte) dépendent d'une dérivation définie par un brouillon et par la version d'une bibliothèque. | À la migration, fixer la dérivation par un vecteur propre et un numéro de version publié avec la clé. |
| Basse | `engine/salon/Cargo.toml` | `getrandom02` deviendra inutile avec OpenMLS 0.10. | La retirer dans la montée. |
