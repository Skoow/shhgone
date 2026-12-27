# Revue de chaîne d'approvisionnement : `go-jose/v4` et racine App Attest (27 décembre 2026)

> Décision du propriétaire du 26 décembre 2026 (conception `../specs/2026-12-25-attestation-design.md` §13, point 4) :
> ajouter `go-jose` après revue, plutôt qu'ouvrir Internet au serveur. Rien d'autre ne l'utilise.

**Décision : acceptée**, `github.com/go-jose/go-jose/v4` = **v4.1.9**, version exacte. `fxamacker/cbor/v2` v2.10.0, déjà
compilée et revue pour les passkeys, devient une dépendance directe sans changer de version.

## 1. Fiche

| | |
|---|---|
| Publication | 5 novembre 2026, étiquette `v4.1.9`, commit `3c8a86c0b60170109f319d96b05da1e77cc8dbb4` (`proxy.golang.org`) |
| Somme | `h1:pKfeQkig1NmgK4hJrZYXLEYURXfoJB61Larw0uIW4gY=` |
| Licence | Apache-2.0 |
| Dépendances | **aucune** (`go.mod` sans `require`) ; Go 1.24 au moins |
| Avis (base Go) | GO-2024-2631, GO-2025-3485, GO-2026-4945, GO-2026-6810 à 6813 : tous corrigés en 4.1.6 au plus tard ; aucun sur 4.1.9 |
| Ses propres tests | `.`, `cipher` et `json` rejoués ici : verts |

## 2. Lecture

- Recherche dans les paquets compilés (`.`, `cipher`, `json`) : ni lancement de programme, ni réseau, ni fichier, ni variable
  d'environnement, ni `unsafe`, ni `init()`, ni `go:linkname`. L'outil `jose-util` lit des fichiers ; il n'est pas compilé.
- Chemin utilisé, lu en entier : `ParseEncryptedCompact` → `Decrypt` → `KeyUnwrap` → AES-GCM de Go ; `ParseSignedCompact` →
  `Verify` → ECDSA de Go.
  - Les algorithmes permis sont donnés à la lecture, et tout autre est refusé **avant** tout calcul.
  - `KeyUnwrap` (RFC 3394, sur l'AES de Go) compare la valeur de contrôle à durée fixe. Clé, AES-GCM et étiquette fausses
    rendent la même erreur.
  - La clé de vérification est toujours la nôtre : une clé glissée dans l'en-tête (`jwk`) n'est pas utilisée. ES256 exige P-256 et
    64 octets de signature. Un en-tête `crit` inconnu est refusé.
  - Décompression (`zip`) : après le déchiffrement seulement, 250 Ko ou 10 fois la taille au plus. Il faut déjà la clé AES pour
    l'atteindre.
- `mldsa.go` (signatures post-quantiques, `crypto/mldsa` de Go 1.27) est compilé, jamais appelé : ES256 est imposé.

## 3. Racine « Apple App Attestation Root CA »

Embarquée dans `server/internal/attestation/racine-apple.pem`, valable du 18 mars 2020 au 15 mars 2045, SHA-256 :
`1cb9823ba28ba6ad2d33a006941de2ae4f513ef1d4e831b9f7e0fa7b6242c932`.

- `www.apple.com` n'est pas joignable d'ici. Certificat pris dans trois projets publics sans lien (Signal-Server, Gumroad,
  Asuswrt-Merlin) : identiques à l'octet près.
- **Preuve** : le certificat intermédiaire de l'exemple officiel, lui publié sur `developer.apple.com`, est signé par cette racine
  (test `TestAppleExempleOfficiel`). Une fausse racine échouerait. La vérification à la main sur apple.com n'est plus nécessaire.

## 4. À surveiller

- `go-jose` a eu quatre avis en 2026 : à monter vite au prochain. La CI lance `govulncheck` à chaque push.
- Si Google permet un jour la vérification sur place sans JWE, ou si la bibliothèque standard de Go apprend A256KW, la retirer.
