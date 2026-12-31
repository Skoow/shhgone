# Revue des montées du 31 décembre 2026

Règle : version publiée depuis 7 jours au moins, contenu comparé à la version précédente avant de la prendre.

| Partie | Ce qui a été lu | Constat |
|---|---|---|
| Crates (`block-buffer`, `cipher`, `libc`, `rand_chacha`, `thiserror`, `uuid`, `tokio`, wasm-bindgen, js-sys) | différences de code entre les deux paquets publiés | rien d'anormal ; ni réseau, ni nouveau script de construction suspect |
| Modules Go (`mapstructure`, `go-strftime`) | différences de code | rien d'anormal |
| Paquets npm (Svelte, Vite, son module Svelte, svelte-check, `tinyexec`, `magic-string`, `tinybench`) | manifestes, dépendances et liste des fichiers ; **pas** le code ligne à ligne | aucun script d'installation ajouté ; `clsx` disparaît du site |
| gosec 2.31.0 | sert seulement à analyser, dans la CI | nouvelle règle G409, 6 faux positifs relus |
| Règles Semgrep | données lues par Semgrep, rien d'exécuté | 2 résultats de plus, attendus (RSA 2048 de la RFC 9578, clé d'essai) |

Preuves : moteur (tests complets, essais contre le vrai serveur compris), serveur (`go vet`, `go test ./...`), site
(823 tests, 0 erreur de types, taille inchangée à 87 octets près), `npm audit` sans faille.

Limite : les signatures npm (`npm audit signatures`) n'ont pas pu être vérifiées ici, le réseau de la session refuse
Sigstore. Les empreintes du verrou, elles, sont vérifiées à chaque installation.
