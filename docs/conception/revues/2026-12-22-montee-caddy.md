# Montée de Caddy : smallstep/certificates v0.31.0 (22 décembre 2026)

**Pourquoi** : retirer `github.com/go-jose/go-jose/v3` v3.0.5 (avis GO-2026-6810 à 6813, aucune version corrigée
en v3), tiré par `smallstep/certificates` v0.30.2 dans le Caddy compilé par nous (`deploy/caddy`). Seule
correction : `smallstep/certificates` v0.31.0, publiée le 16 décembre.

**Décision du propriétaire (22 décembre)** : monter tout de suite, sans attendre les 7 jours de la règle des
dépendances (spec §24), avec une relecture des écarts à la recherche d'un code piégé.

## Versions de moins de 7 jours

| Module | Avant | Après | Publiée le |
|---|---|---|---|
| `github.com/smallstep/certificates` | v0.30.2 | v0.31.0 | 16 décembre |
| `github.com/smallstep/scep` | pseudo-version du 31 mars | v0.2.0 | 15 décembre |
| `github.com/smallstep/pkcs7` | v0.2.3 | v0.3.0 | 15 décembre |

Les autres montées entraînées (dont `go.step.sm/crypto` v0.95.0 du 14 décembre, `golang.org/x/*`, `grpc`,
`google.golang.org/api`) ont 7 jours ou plus.

## Relecture des écarts

Diff du code (hors tests, données de test et documentation) entre les deux versions de chaque module, puis
recherche dans les lignes ajoutées de : `os/exec`, `syscall`, `unsafe`, `func init()`, `go:linkname`,
`plugin.Open`, chaînes base64 décodées, adresses `http(s)://` en dur, `net.Dial`, `os.Getenv`, et liste des
imports nouveaux.

- `smallstep/certificates` (103 fichiers, ≈ 2 000 lignes) : seul `syscall` nouveau, dans `checkDialAddress`
  (refus de joindre des adresses privées ou locales, contre la falsification de requêtes côté serveur) : une
  protection, pas un piège. Imports nouveaux ordinaires (`singleflight`, `sync/atomic`, `unicode`).
- `smallstep/scep` (3 fichiers, 86 lignes) et `smallstep/pkcs7` (3 fichiers, 205 lignes) : rien trouvé.
- `go.step.sm/crypto` v0.91.0 → v0.95.0 : `unsafe` seulement dans `kms/capi` (Windows, jamais compilé ici). Imports
  nouveaux `github.com/eclipse-keypont/crypto11/v2` et `eclipse-keypont/pkcs11-go` dans `kms/pkcs11` (clés
  matérielles, cgo) : **ni dans notre `go.mod`, ni compilés** (`CGO_ENABLED=0 go list -deps` ne les liste pas).
  Nom à surveiller si un jour ce paquet entrait dans le binaire.

Aucun signe de porte dérobée trouvé. Limite : relecture par motifs, pas ligne à ligne de 3 500 lignes ; le reste
repose sur les sommes de `go.sum` (proxy et base de sommes de Go) et sur govulncheck.

## Vérifications

- `go build` (mêmes options que l'image), `go vet`, `go mod verify` : ok ; `caddy version` : v2.11.9.
- `deploy/test-proxy.sh` avec ce binaire (barrière de préproduction comprise) : réussi.
- govulncheck : job `go` de `ci.yml` (ajouté pour `deploy/caddy`) et job `caddy` de `securite.yml`.
