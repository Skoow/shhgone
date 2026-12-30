# Shhgone

**Messagerie chiffrée de bout en bout, sans numéro de téléphone ni adresse e-mail : une app en cours de développement, pas encore disponible.**

L'ancien service (partages par lien, salons du site, offres Plus et Pro) est retiré du code depuis le 30 décembre 2026 (D42-216) ; il s'arrête en ligne à l'installation de la prochaine version. Le site ne garde que la présentation, les pages d'information et « Mon compte ».

- Site : [shhgone.com](https://shhgone.com)
- Licence : [GNU AGPL-3.0](LICENSE)

> Projet en développement actif. L'app n'existe pas encore ; aucune offre payante n'est en vente.

---

## Sommaire

1. [Où en est le projet](#où-en-est-le-projet)
2. [Ce que le serveur voit, et ce qu'il ne voit pas](#ce-que-le-serveur-voit-et-ce-quil-ne-voit-pas)
3. [Chiffrement](#chiffrement)
4. [Architecture](#architecture)
5. [Développer](#développer)
6. [Documentation](#documentation)
7. [Signaler une faille](#signaler-une-faille)
8. [Licence](#licence)

---

## Où en est le projet

- **Codé** : le moteur de l'app (discussions et appels à deux), le serveur (comptes, annuaire, demandes de contact, messages, fichiers) ; les fichiers de la messagerie sont encore fermés.
- **Pas encore fait** : les écrans de l'app iOS et Android, les groupes.
- **Sur le site** : « Mon compte », pour qui a déjà un compte. Connexion par passkey ou par clé de récupération, passkeys, pseudo, suppression du compte. On ne crée pas de compte sur le site.

## Ce que le serveur voit, et ce qu'il ne voit pas

| Le serveur **ne voit jamais** | Le serveur **voit** |
|---|---|
| le contenu des messages et des appels | des données chiffrées, leur taille et l'heure des demandes |
| les clés, la clé de récupération | des codes à sens unique, les clés publiques des passkeys et des appareils |
| le profil et les listes gardés dans le compte | des coffres chiffrés sur l'appareil |
| | le pseudo d'un compte « trouvable » dans l'annuaire, et les pseudos cherchés |
| | l'adresse IP, en mémoire seulement, jamais gardée sur disque par le service |

Exception : en cas de piratage présumé du serveur, les traces prises pour l'enquête peuvent contenir des adresses IP ; elles sont ensuite détruites ([règles du projet](docs/regles-projet.md)).

Aucune ressource tierce sur le site (ni CDN, ni police externe, ni statistiques, ni traceur), une politique de sécurité du contenu stricte, des empreintes d'intégrité (SRI) sur chaque script, et des tests automatiques « le serveur ne voit rien », qui bloquent toute mise en ligne.

Ces mesures réduisent fortement les risques ; aucune ne rend un service invulnérable. Les limites connues sont écrites dans la [conception de la messagerie](docs/conception/specs/2026-12-14-messagerie-design.md) (§11).

## Chiffrement

Aucune cryptographie maison : WebCrypto sur le site pour AES-GCM et l'aléa, bibliothèques reconnues de l'écosystème RustCrypto dans un moteur commun en Rust. Conversations : OpenMLS sur RustCrypto, suite hybride post-quantique X25519 + ML-KEM-768 (code 0x0011). Jetons anonymes de l'annuaire et des demandes de contact : RSA aveugle (RFC 9474), `blind-rsa-signatures` dans le moteur et `circl` dans le serveur. Des **vecteurs de test communs** (`engine/vectors/`) vérifient que le site et l'app donnent les mêmes résultats.

## Architecture

```
web/      site : Svelte 5, Vite, TypeScript ; présentation, pages d'information, « Mon compte »
engine/   moteur commun en Rust : core (chiffrement, compte), salon (MLS), messagerie (l'app),
          wasm (site), salon-wasm et jetons-wasm (essais seulement), vecteurs de test communs
server/   serveur en Go : comptes, annuaire, messagerie, stockage SQLite, limites, nettoyage
deploy/   Caddy (TLS 1.3), relais des appels, Docker, installation, sauvegarde et contrôle
docs/     conceptions, revues, suivi et documents juridiques
```

## Développer

Prérequis : Node (voir `web/.node-version`), Rust (voir `engine/rust-toolchain.toml`) avec la cible `wasm32-unknown-unknown` et `wasm-bindgen-cli`, Go (voir `server/go.mod`).

```bash
cd web && npm ci && npm run build:engine && npx vite
```

```bash
make test
```

`make test` lance le moteur Rust (format, clippy, tests), le serveur Go (tests avec détection de courses), le site (tests unitaires, build, `check-dist`) et les tests de bout en bout. Les tests d'interface complets (Playwright, Chromium et WebKit) se lancent avec `make test-ui`.

## Documentation

- [Conception de la messagerie](docs/conception/specs/2026-12-14-messagerie-design.md) et [décisions](docs/conception/specs/2026-12-24-messagerie-decisions-design.md) (les décisions priment)
- [Compte par passkey](docs/conception/specs/2026-11-22-compte-passkey-design.md), [identités](docs/conception/specs/2026-12-25-identites-design.md)
- [Spécification principale](docs/conception/specs/2026-11-03-shhdrop-design.md) : écrite pour l'ancien service ; reste la référence pour le site, le serveur et la mise en ligne
- [Moteur Rust](docs/conception/specs/2026-11-10-moteur-rust-1-chiffrement-design.md) et [vecteurs de test](engine/vectors/README.md)
- [Retrait de l'ancien service](docs/plans/2026-12-30-retrait-ancien-service.md), [reste à faire](docs/suivi/reste-a-faire.md)
- [Déploiement](deploy/README.md)

## Signaler une faille

Merci de ne pas ouvrir de ticket public pour une faille de sécurité : la marche à suivre est dans la page « Contact » du site. Un contenu illicite se signale depuis le site (page « Signaler »).

## Licence

Le code est publié sous licence [GNU AGPL-3.0](LICENSE) (`AGPL-3.0-only`) : vous pouvez l'étudier, le modifier et le redistribuer ; un service en ligne qui utilise une version modifiée doit en publier le code. Les composants tiers (liste de mots, polices, dépendances) gardent leur propre licence, détaillée dans [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
